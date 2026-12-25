// Frame-time readout: where each frame's time goes. F8 shows or hides it (so does ?perf in the
// address); the choice is kept. Off, it costs one test of a flag per hook.
//
// Buckets, in ms per frame (averaged over the last second, with the worst frame beside):
//   sim     the fixed physics steps (F1.Race.step with the player's input), and how many ran
//   game    the rest of the game's frame outside the renderer: effects, HUD, audio, replay
//           recorder, minimap
//   scene   the renderer's own work before it hands anything to WebGL: cars, camera, weather,
//           culling of far scenery, shadow fitting
//   shadow  three.js drawing the shadow maps (their draw calls)
//   main    three.js drawing the scene itself (culling, sorting, state, draw calls)
//   post    the post stack's passes (velocity, TAA, AO, bloom, composite)
//   gpu     the GPU's own time for the whole frame (EXT_disjoint_timer_query_webgl2, when the
//           browser offers it; a few frames late)
// Under the buckets: game's own parts (input, recorder, effects, events, camera, hud, hints,
// minimap, audio, poses, other; js/game.js tick, P.part), the main thread's long tasks outside the
// frames (garbage collection, worker messages), and what the frame runs on: the build, the graphics
// chip the browser draws with, the picture size, the cars at each detail level, the automatic
// quality (processor level, render scale, ladder step) and the JS heap. One screenshot says it all.
// At the top, the verdict: what holds the frame back, in words (the GPU and which of its passes, or
// the main thread and which bucket, or spikes and what caused them). The GPU's time is split by pass
// (shadow maps, the scene, the post stack) with one timer query per pass. Spikes (frames over twice
// the median) are logged with what grew in them: a bucket, a shader compiled mid-race, the browser's
// own pause (garbage collection), or the GPU.
// F1.Perf.snapshot() returns the same averages, for test tools.
//
// The flight recorder (P.log, on unless slip_perflog is '0'): the same frame buckets are kept with
// the readout off, at the cost of a few clock reads a frame (the per-draw timing and the GPU timer
// queries stay with the readout), for the last ten minutes, with a line a second on what the game
// was doing (circuit, camera, cars at each detail level, quality, picture size, weather, heap,
// battery, tab hidden) and the events (spikes and their cause, long tasks, the browser's slow-frame
// reports with the scripts in them, shaders compiled, errors, quality changes). The F7 panel's
// "Perf log" button saves it all as one file (tools/perflog.py reads it).
(function (G) {
  'use strict';
  const F1 = G.F1 || (G.F1 = {});
  const now = () => performance.now();
  const KEYS = ['sim', 'game', 'scene', 'shadow', 'main', 'post'];
  const COL = { sim: '#ff5a4e', game: '#ffb347', scene: '#ffe066', shadow: '#7fd6a0', main: '#5ab0ff', post: '#b58cff' };
  const N = 240; // frames of history

  const P = { on: false, log: true, cur: null, hist: [], el: null, cv: null, txt: null, t: 0 };
  const live = () => P.on || P.log;
  const blank = () => ({ sim: 0, game: 0, scene: 0, shadow: 0, main: 0, post: 0, steps: 0, frame: 0, cpu: 0, gpu: -1, gp: null, calls: 0, shCalls: 0, tris: 0, progs: 0, parts: {} });
  // (a frame's record: the oldest one in the history, cleared and used again, so keeping the
  // history makes no garbage of its own; a new one while a test tool holds every frame in P.rec)
  function nextCur() {
    if (P.hist.length < N || P.rec) return blank();
    const c = P.hist.shift();
    c.sim = c.game = c.scene = c.shadow = c.main = c.post = c.steps = c.frame = c.cpu = c.calls = c.shCalls = c.tris = c.progs = 0;
    c.gpu = -1; c.gp = null; c.drawT = 0; c.walk = 0; c.draws = undefined; c.drawN = undefined;
    for (const k in c.parts) c.parts[k] = 0;
    return c;
  }
  P.cur = blank();

  // ---- the flight recorder ----
  // Frames: one row each in a ring of typed arrays (ten minutes at 60 fps, 2.3 MB, written in place).
  // Seconds: what the game was doing, a line a second for fifteen minutes. Events: as they happen.
  const LF = ['t', 'frame', 'cpu', 'sim', 'game', 'scene', 'shadow', 'main', 'post', 'steps', 'calls', 'shCalls', 'tris', 'gpu', 'progs', 'heap'];
  const LN = 36000, NSEC = 900, NEV = 4000;
  const LOG = { buf: new Float32Array(LN * LF.length), n: 0, w: 0, sec: [], ev: [], tSec: 0, tHeap: 0, heap: 0, last: null, bat: null, t0: now() };
  LOG.event = (k, o, t) => {
    if (!P.log) return;
    o = o || {}; o.k = k; o.t = +(((t == null ? now() : t) - LOG.t0) / 1000).toFixed(3);
    LOG.ev.push(o); if (LOG.ev.length > NEV) LOG.ev.splice(0, LOG.ev.length - NEV);
  };
  LOG.frame = c => {
    const t = now();
    // (the heap, four times a second: reading it makes a small object of its own)
    if (t - LOG.tHeap > 250 && performance.memory) { LOG.tHeap = t; LOG.heap = performance.memory.usedJSHeapSize / 1048576; }
    const b = LOG.buf, o = LOG.w * LF.length;
    b[o] = (t - LOG.t0) / 1000; b[o + 1] = c.frame; b[o + 2] = c.cpu; b[o + 3] = c.sim; b[o + 4] = c.game; b[o + 5] = c.scene;
    b[o + 6] = c.shadow; b[o + 7] = c.main; b[o + 8] = c.post; b[o + 9] = c.steps; b[o + 10] = c.calls; b[o + 11] = c.shCalls;
    b[o + 12] = c.tris / 1e6; b[o + 13] = c.gpu; b[o + 14] = c.progs; b[o + 15] = LOG.heap;
    LOG.w = (LOG.w + 1) % LN; if (LOG.n < LN) LOG.n++;
    if (c.progs) LOG.event('shaders', { n: c.progs, d: +c.frame.toFixed(1) });
    if (t - LOG.tSec >= 1000) { LOG.tSec = t; try { LOG.second(); } catch (e) { /* never let the recorder break a frame */ } }
  };
  // what the game is doing right now (also the recorder's line a second)
  function situation() {
    const Gm = G.__game && G.__game.Game, g = F1.R3 && F1.R3.GFX, r = R(), o = {};
    if (Gm) {
      o.state = Gm.state; o.paused = !!Gm.paused; o.cam = Gm.settings.camera; o.spect = !!Gm.spectate;
      o.autoQ = Gm.settings.autoQ !== false; o.autoStep = Gm.settings.autoStep || 0; o.cpuLvl = Gm.cpu ? Gm.cpu.level : null;
      o.fpsCap = (Gm.settings.gfx && Gm.settings.gfx.fpsCap) || 0;
      const Rc = Gm.race;
      if (Rc) {
        o.track = Rc.track && Rc.track.id; o.field = Rc.cars.length; o.wet = Rc.wet != null ? +(+Rc.wet).toFixed(2) : null;
        o.lap = Rc.player ? Rc.player.lap : null; o.green = !!Rc.green;
        if (Rc.tod != null) o.tod = typeof Rc.tod === 'number' ? +Rc.tod.toFixed(2) : Rc.tod;
      }
    }
    if (g) { o.preset = g.preset || 'custom'; o.scale = g.scale; o.refl = g.liveRefl; }
    if (r) { const v = r.getDrawingBufferSize(V2 || (V2 = new G.THREE.Vector2())); o.pic = [v.x, v.y]; const m = r.info.memory || {}; o.tex = m.textures; o.geo = m.geometries; o.progs = r.info.programs ? r.info.programs.length : 0; }
    if (F1.R3 && F1.R3.carModels) {
      const L = [0, 0, 0, 0];
      for (const m of F1.R3.carModels.values()) { const bd = m.userData.body || m, u = bd.userData; if (!m.parent || !m.visible || !bd.visible) { L[3]++; continue; } L[u.lod === 0 ? 0 : u.lod === 2 ? 2 : 1]++; }
      o.cars = L;
    }
    if (F1.R3 && F1.R3.todState) { const st = F1.R3.todState(); if (st && st.todOn) o.night = +(st.nightK || 0).toFixed(2); }
    o.dpr = +(G.devicePixelRatio || 1).toFixed(2); o.win = [G.innerWidth, G.innerHeight];
    o.hidden = document.hidden; o.focus = document.hasFocus();
    if (performance.memory) { o.heap = Math.round(performance.memory.usedJSHeapSize / 1048576); o.heapTot = Math.round(performance.memory.totalJSHeapSize / 1048576); }
    if (LOG.bat) { o.bat = Math.round(LOG.bat.level * 100); o.chg = LOG.bat.charging; }
    return o;
  }
  let V2 = null;
  LOG.second = () => {
    const o = situation(), t = +((now() - LOG.t0) / 1000).toFixed(1);
    // (changes worth an event of their own: the game's state, the camera, quality, picture size)
    const L = LOG.last;
    if (L) for (const k of ['state', 'track', 'cam', 'preset', 'scale', 'autoStep', 'cpuLvl', 'refl', 'hidden', 'focus', 'chg']) {
      if (JSON.stringify(L[k]) !== JSON.stringify(o[k])) LOG.event('change', { what: k, from: L[k], to: o[k] });
    }
    if (L && o.pic && L.pic && (o.pic[0] !== L.pic[0] || o.pic[1] !== L.pic[1])) LOG.event('change', { what: 'pic', from: L.pic, to: o.pic });
    LOG.last = o; o.t = t;
    LOG.sec.push(o); if (LOG.sec.length > NSEC) LOG.sec.shift();
  };
  if (typeof window !== 'undefined') {
    try { if (localStorage.getItem('slip_perflog') === '0') P.log = false; } catch (e) { /* private window */ }
    window.addEventListener('error', e => LOG.event('error', { msg: String(e.message).slice(0, 200), at: ((e.filename || '').split('/').pop().split('?')[0]) + ':' + e.lineno }));
    window.addEventListener('unhandledrejection', e => LOG.event('error', { msg: String(e.reason && (e.reason.message || e.reason)).slice(0, 200), at: 'promise' }));
    try { navigator.getBattery && navigator.getBattery().then(b => { LOG.bat = b; b.addEventListener('chargingchange', () => LOG.event('battery', { charging: b.charging, level: Math.round(b.level * 100) })); }); } catch (e) { /* none */ }
  }
  // the whole recording, as one object (the frames oldest first, two decimals)
  P.logData = () => {
    const nf = LF.length, rows = [], start = LOG.n < LN ? 0 : LOG.w;
    for (let i = 0; i < LOG.n; i++) { const o = ((start + i) % LN) * nf; for (let j = 0; j < nf; j++) rows.push(Math.round(LOG.buf[o + j] * 100) / 100); }
    const Gm = G.__game && G.__game.Game, src = (document.querySelector('script[src*="game.js"]') || {}).src || '';
    const clone = x => { try { return JSON.parse(JSON.stringify(x)); } catch (e) { return null; } };
    let caps = null;
    try { const r = R(), gl = r && r.getContext(); if (gl) caps = { maxTex: gl.getParameter(gl.MAX_TEXTURE_SIZE), timer: !!gl.getExtension('EXT_disjoint_timer_query_webgl2'), webgl: gl.getParameter(gl.VERSION) }; } catch (e) { /* none */ }
    return {
      kind: 'slipstream-perf-log', version: 1, saved: new Date().toISOString(), uptime: +((now() - LOG.t0) / 1000).toFixed(1),
      build: (src.match(/v=(\d+)/) || [])[1] || 'dev', chip: chipName(), ua: navigator.userAgent, cores: navigator.hardwareConcurrency || null,
      memGB: navigator.deviceMemory || null, screen: [screen.width, screen.height], dpr: G.devicePixelRatio || 1, caps,
      readout: P.on, settings: Gm ? clone(Gm.settings) : null, gfx: clone(F1.R3 && F1.R3.GFX), now: situation(),
      fields: LF, frames: rows, seconds: LOG.sec, events: LOG.ev, spikes: HITCH.map(e => ({ t: +((e.t - LOG.t0) / 1000).toFixed(2), d: Math.round(e.d), why: e.why })),
      detail: P.on && P.hist.length ? P.snapshot(Math.min(240, P.hist.length)) : null,
    };
  };
  // saved to the downloads folder, gzipped where the browser can (a ten-minute file: about 1 MB)
  P.logDownload = async say => {
    const name = 'slipstream-perf-' + new Date().toISOString().slice(0, 16).replace(/[-:T]/g, '') + '.json';
    let blob = new Blob([JSON.stringify(P.logData())], { type: 'application/json' }), file = name;
    try { if (typeof CompressionStream !== 'undefined') { blob = await new Response(blob.stream().pipeThrough(new CompressionStream('gzip'))).blob(); file = name + '.gz'; } } catch (e) { /* plain JSON then */ }
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = file; document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 4000);
    if (say) say('Saved ' + file + ' (' + Math.round(LOG.n / 60) + ' s of frames) to your downloads.');
    return file;
  };
  P.setLog = on => { P.log = !!on; try { localStorage.setItem('slip_perflog', P.log ? '1' : '0'); } catch (e) { /* private window */ } };

  // ---- hooks the game calls (each a no-op while the readout is off) ----
  let tFrame = 0, tPrev = 0, tR3 = 0, subT = 0, depth = 0, progN = -1, firstDraw = -1;
  // a draw's name: its object's (or its nearest named parent's) and its material's
  // (named by what it belongs to: a car, the circuit's scenery, the sky, the effects; then its own or its
  // nearest named parent's name, its geometry's, or what its material draws)
  const KEYC = new WeakMap();
  function drawKey(o, m, sh) {
    let base = o && KEYC.get(o);
    if (!base) {
      let n = o && (o.name || (o.geometry && o.geometry.name)), p = o, owner = '';
      for (let i = 0; p && i < 12; i++) {
        const u = p.userData || {};
        if (!owner && (u.car || u.body || u.wheels || u.lod != null)) owner = 'car';
        if (!n && p.name) n = p.name;
        if (F1.R3 && p.parent === F1.R3.scene) { if (!owner) owner = p.name || (p.isMesh ? '' : 'world'); break; }
        p = p.parent;
      }
      if (!n && m) { const mp = m.map || m.uniforms && (m.uniforms.map || m.uniforms.tDiffuse); const img = mp && (mp.value || mp).image; n = img && img.src ? img.src.split('/').pop().split('?')[0] : ''; }
      base = ((owner ? owner + ': ' : '') + (n || (o && (o.isInstancedMesh ? 'instanced ' + o.count : o.type)) || '?')).slice(0, 30);
      if (o) KEYC.set(o, base);
    }
    const mn = (m && (m.name || (m.userData && m.userData.tag) || m.type)) || '?';
    return (sh ? '[shadow] ' : '') + base + ' / ' + String(mn).replace('Material', '').slice(0, 18);
  }
  // spikes: a frame over twice the recent median (and over 25 ms), with what grew in it
  const HITCH = [];
  // (the median frame of the last 60, worked out every 30 frames into one reused array: the
  // recorder runs all the time and must not make garbage of its own)
  const MED = new Float64Array(60); let medV = 0, medN = 0;
  function median() {
    const h = P.hist, n = Math.min(60, h.length);
    if (--medN > 0 && medV) return medV;
    medN = 30;
    for (let i = 0; i < n; i++) MED[i] = h[h.length - n + i].frame;
    const v = MED.subarray(0, n); v.sort(); medV = v[n >> 1];
    return medV;
  }
  function hitch(c) {
    const h = P.hist; if (h.length < 30) return;
    const med = median();
    if (!(c.frame > Math.max(25, 2 * med))) return;
    const avg = k => h.slice(-60).reduce((s, x) => s + x[k], 0) / Math.min(60, h.length);
    const grew = KEYS.map(k => [k, c[k] - avg(k)]).sort((a, b) => b[1] - a[1]);
    const t = now(), lt = LT.filter(e => t - e[0] < 400 && e[1] > 30), why = [];
    if (c.progs) why.push(c.progs + ' shader' + (c.progs > 1 ? 's' : '') + ' compiled');
    if (grew[0][1] > 8) why.push(grew[0][0] + ' +' + Math.round(grew[0][1]) + ' ms' + (grew[0][0] === 'sim' ? ' (' + c.steps + ' steps)' : ''));
    const unacc = c.frame - c.cpu - med;
    if (unacc > 15) why.push('browser pause ' + Math.round(unacc) + ' ms (garbage collection, the GPU waiting, or the tab)');
    if (lt.length) why.push('long task ' + Math.round(Math.max(...lt.map(e => e[1]))) + ' ms');
    HITCH.push({ t, d: c.frame, why: why.length ? why.join(', ') : 'spread over everything' });
    if (HITCH.length > 40) HITCH.shift();
    LOG.event('spike', { d: +c.frame.toFixed(1), why: HITCH[HITCH.length - 1].why, med: +med.toFixed(1) });
  }
  P.frameBegin = () => {
    if (!live()) return;
    hook();
    const t = now();
    P.cur = nextCur();
    P.cur.frame = tPrev ? t - tPrev : 0; tPrev = t; tFrame = t;
    subT = 0;
    if (P.on) gpuBegin();
  };
  P.frameEnd = () => {
    if (!live() || !tFrame) return;
    if (P.on) gpuEnd();
    const c = P.cur;
    c.cpu = now() - tFrame;
    c.game = Math.max(0, c.cpu - c.sim - tR3);
    { const r = R(); const np = r && r.info.programs ? r.info.programs.length : 0; c.progs = progN >= 0 && np > progN ? np - progN : 0; progN = np; }
    hitch(c);
    P.hist.push(c); if (P.hist.length > N) P.hist.shift();
    if (P.rec) P.rec.push(c); // (test tools: every frame, set P.rec = [])
    tR3 = 0; tFrame = 0;
    if (P.log) LOG.frame(c);
    if (P.on) draw();
  };
  // time spent in one bucket: const t = P.t0(); ... P.add('sim', t)
  P.t0 = () => (live() ? now() : 0);
  P.add = (k, t) => { if (live() && t) P.cur[k] += now() - t; };
  P.step = () => { if (live()) P.cur.steps++; };
  // a part of the game bucket, from t to now; returns now for the next part (0 while off)
  P.part = (k, t) => { if (!live() || !t) return 0; const n = now(), q = P.cur.parts; q[k] = (q[k] || 0) + n - t; return n; };
  // the main thread's long tasks (over 50 ms, the browser's own measure), whatever ran them
  const LT = [];
  try { new PerformanceObserver(l => { for (const e of l.getEntries()) { LT.push([e.startTime, e.duration]); if (LT.length > 200) LT.shift(); LOG.event('longtask', { d: Math.round(e.duration) }, e.startTime); } }).observe({ entryTypes: ['longtask'] }); } catch (e) { /* not offered */ }
  // the browser's own account of each slow frame (Long Animation Frames, Chrome 123 on): which scripts
  // ran in it (file, function, what called them), and its style, layout and drawing; time no script
  // accounts for is the browser's (garbage collection, the compositor). The worst of the last 15 s.
  const LOAF = [], NL = String.fromCharCode(10);
  try {
    new PerformanceObserver(l => {
      for (const e of l.getEntries()) {
        const sc = (e.scripts || []).map(x => ({ d: x.duration, f: ((x.sourceURL || '').split('/').pop().split('?')[0] || '?') + (x.sourceFunctionName ? ' ' + x.sourceFunctionName : '') + (x.sourceCharPosition >= 0 ? '@' + x.sourceCharPosition : ''), inv: x.invokerType || x.invoker || '', lay: x.forcedStyleAndLayoutDuration || 0 }));
        LOAF.push({ t: e.startTime, d: e.duration, block: e.blockingDuration || 0, render: e.renderStart ? e.startTime + e.duration - e.renderStart : 0, style: e.styleAndLayoutStart ? e.startTime + e.duration - e.styleAndLayoutStart : 0, sc });
        if (LOAF.length > 300) LOAF.shift();
        // (the recorder keeps the slow ones, over 60 ms, with their three longest scripts)
        if (e.duration > 60) { const L = LOAF[LOAF.length - 1], inS = sc.reduce((a, x) => a + x.d, 0); LOG.event('slowframe', { d: Math.round(e.duration), block: Math.round(L.block), render: Math.round(L.render), style: Math.round(L.style), unacc: Math.max(0, Math.round(e.duration - inS - L.render)), sc: sc.slice().sort((a, b) => b.d - a.d).slice(0, 3).map(x => [Math.round(x.d), x.f.slice(0, 60), String(x.inv).slice(0, 24), Math.round(x.lay)]) }, e.startTime); }
      }
    }).observe({ type: 'long-animation-frame', buffered: false });
  } catch (e) { /* not offered */ }
  function worstLoaf() {
    const t = now(), L = LOAF.filter(e => t - e.t < 15000);
    if (!L.length) return 'slow frames 15 s: none';
    const w = L.reduce((a, e) => (e.d > a.d ? e : a)), ss = w.sc.slice().sort((a, b) => b.d - a.d), inS = ss.reduce((a, x) => a + x.d, 0);
    return ['slow frames 15 s: ' + L.length + '  worst ' + Math.round(w.d) + ' ms',
      '  scripts ' + Math.round(inS) + '  render ' + Math.round(w.render) + '  style/layout ' + Math.round(w.style) + '  unaccounted ' + Math.max(0, Math.round(w.d - inS - w.render))]
      .concat(ss.slice(0, 3).map(x => '  ' + Math.round(x.d) + ' ms ' + x.f.slice(0, 40) + ' (' + String(x.inv).slice(0, 18) + ')' + (x.lay > 1 ? ' forced layout ' + Math.round(x.lay) : ''))).join(NL);
  }
  // the renderer's whole frame (scene = this minus what three.js spent submitting)
  P.r3 = t => { if (!live() || !t) return; tR3 = now() - t; P.cur.scene = Math.max(0, tR3 - subT); };

  const R = () => F1.R3 && F1.R3.renderer;
  // three.js's render and shadow-map entry points, timed by wrapping them (installed once, the
  // first time the readout is on; the wrappers already in place in js/render3d.js stay inside)
  let hooked = null, smW = null;
  function hook() {
    const r = R();
    if (!r) return;
    // (the recorder hooks in on the first frame, before js/render3d.js puts its own wrapper on the
    // shadow maps' render; should that replace ours, it is wrapped again, around theirs)
    if (hooked === r) { if (smW && r.shadowMap.render !== smW) hookShadow(r); return; }
    hooked = r;
    const rr = r.render, rbd = r.renderBufferDirect;
    // every draw call timed on the CPU, and put to its object and material: the slowest of them are
    // listed (a draw that takes a millisecond is a new shader, a big upload or a costly uniform set)
    r.renderBufferDirect = function (camera, scene, geometry, material, object, group) {
      if (!P.on) return rbd.apply(this, arguments);
      const t = now();
      if (firstDraw === 0) firstDraw = t;
      try { return rbd.apply(this, arguments); } finally {
        const d = now() - t, c = P.cur;
        c.drawT = (c.drawT || 0) + d;
        const k = drawKey(object, material, inShadow);
        const a = c.draws || (c.draws = {}); a[k] = (a[k] || 0) + d;
        const an = c.drawN || (c.drawN = {}); an[k] = (an[k] || 0) + 1;
      }
    };
    r.render = function (sc, cam) {
      if (!live() || depth) return rr.call(this, sc, cam);
      depth++;
      const t = now(), c0 = P.cur, sh0 = c0.shadow, main0 = F1.R3 && sc === F1.R3.scene;
      gpuSeg(main0 ? 'main' : 'post');
      if (main0) firstDraw = 0;
      try { return rr.call(this, sc, cam); } finally {
        gpuSeg('other');
        depth--;
        const d = now() - t, c = P.cur;
        subT += d;
        const main = F1.R3 && sc === F1.R3.scene;
        // (the shadow maps are drawn from inside the scene's render: theirs is taken out)
        if (main) { c.main += d - (c.shadow - sh0); if (firstDraw > 0) c.walk = (c.walk || 0) + Math.max(0, firstDraw - t - (c.shadow - sh0)); firstDraw = -1; } else c.post += d;
        c.calls += r.info.render.calls; c.tris += r.info.render.triangles;
      }
    };
    hookShadow(r);
  }

  // the shadow maps' render, timed (a function of its own: hooked again when replaced)
  let inShadow = 0;
  function hookShadow(r) {
    const sm = r.shadowMap, sr = sm.render;
    smW = sm.render = function (l, sc, cam) {
      if (!live() || inShadow) return sr.call(this, l, sc, cam);
      inShadow++;
      const t = now(), k0 = r.info.render.calls, was = seg;
      gpuSeg('shadow');
      try { return sr.call(this, l, sc, cam); } finally {
        gpuSeg(was || 'other');
        inShadow--;
        P.cur.shadow += now() - t;
        P.cur.shCalls += r.info.render.calls - k0;
      }
    };
  }

  // ---- GPU time: a query per pass (shadow, main, post, other), read back when ready ----
  let gl = null, ext = null, q = null, pend = [], gpuLast = -1, gpLast = null, seg = null, fq = null;
  // start timing a new pass on the GPU (ends the one running): only one timer query may run at a time
  function gpuSeg(name) {
    if (!ext || !fq || G.__perfNoGpu) return;
    if (q) { gl.endQuery(ext.TIME_ELAPSED_EXT); fq.qs.push([seg, q]); q = null; }
    seg = name;
    if (name) { q = gl.createQuery(); gl.beginQuery(ext.TIME_ELAPSED_EXT, q); }
  }
  function gpuBegin() {
    if (G.__perfNoGpu) return; // (timer queries can stall the pipeline: off for stall hunts)
    const r = R();
    if (!r) return;
    if (!gl) { gl = r.getContext(); ext = gl.getExtension('EXT_disjoint_timer_query_webgl2'); }
    if (!ext) return;
    // results come back a few frames late (a frame's passes all at once)
    while (pend.length && pend[0].qs.every(([, x]) => gl.getQueryParameter(x, gl.QUERY_RESULT_AVAILABLE))) {
      const F = pend.shift(), dis = gl.getParameter(ext.GPU_DISJOINT_EXT), gp = { shadow: 0, main: 0, post: 0, other: 0 };
      let tot = 0;
      for (const [k, x] of F.qs) { const v = gl.getQueryParameter(x, gl.QUERY_RESULT) / 1e6; gp[k] = (gp[k] || 0) + v; tot += v; gl.deleteQuery(x); }
      if (!dis) { gpuLast = tot; gpLast = gp; }
    }
    P.cur.gpu = gpuLast; P.cur.gp = gpLast;
    if (pend.length > 6) { fq = null; return; } // (a stuck query: skip rather than pile up)
    fq = { qs: [] };
    gpuSeg('other');
  }
  function gpuEnd() {
    if (G.__perfNoGpu) return; // (timer queries can stall the pipeline: off for stall hunts)
    if (!fq) return;
    gpuSeg(null);
    if (fq.qs.length) pend.push(fq);
    fq = null;
  }

  // ---- averages ----
  function stats(frames) {
    const h = P.hist.slice(-frames), n = h.length || 1, o = { n: h.length };
    for (const k of KEYS.concat(['steps', 'frame', 'cpu', 'calls', 'shCalls', 'tris'])) o[k] = h.reduce((s, c) => s + c[k], 0) / n;
    const g = h.filter(c => c.gpu >= 0); o.gpu = g.length ? g.reduce((s, c) => s + c.gpu, 0) / g.length : -1;
    const gq = h.filter(c => c.gp); o.gp = null;
    if (gq.length) { o.gp = { shadow: 0, main: 0, post: 0, other: 0 }; for (const c of gq) for (const k in o.gp) o.gp[k] += (c.gp[k] || 0) / gq.length; }
    const ft = h.map(c => c.frame).sort((a, b) => a - b);
    o.p95 = ft.length ? ft[Math.floor(ft.length * 0.95)] : 0;
    o.max = {}; for (const k of KEYS.concat(['cpu'])) o.max[k] = h.reduce((s, c) => Math.max(s, c[k]), 0);
    o.submit = o.shadow + o.main + o.post;
    o.parts = {}; for (const c of h) for (const k in c.parts) o.parts[k] = (o.parts[k] || 0) + c.parts[k] / n;
    o.fps = o.frame ? 1000 / o.frame : 0;
    o.walk = h.reduce((s, c) => s + (c.walk || 0), 0) / n; o.drawT = h.reduce((s, c) => s + (c.drawT || 0), 0) / n;
    o.draws = {}; o.drawN = {}; for (const c of h) if (c.draws) for (const k in c.draws) { o.draws[k] = (o.draws[k] || 0) + c.draws[k] / n; o.drawN[k] = (o.drawN[k] || 0) + (c.drawN[k] || 0) / n; }
    return o;
  }
  P.snapshot = (frames = 60) => {
    const s = stats(frames), r = R(), g = F1.R3 && F1.R3.GFX;
    if (r) { const v = r.getDrawingBufferSize(new G.THREE.Vector2()); s.res = v.x + 'x' + v.y; }
    if (g) s.preset = g.preset;
    return s;
  };
  P.reset = () => { P.hist.length = 0; };

  // ---- the readout ----
  function build() {
    const el = document.createElement('div');
    el.id = 'perf-hud';
    el.style.cssText = 'position:fixed;right:12px;top:12px;z-index:95;padding:8px 10px 6px;background:rgba(8,10,13,.86);color:#e8e8ee;font:11px/1.45 Consolas,monospace;pointer-events:none;border-top:2px solid #e10600;white-space:pre';
    const txt = document.createElement('div');
    const cv = document.createElement('canvas'); cv.width = N; cv.height = 70;
    cv.style.cssText = 'display:block;margin-top:5px;width:' + N + 'px;height:70px';
    el.append(txt, cv);
    document.body.appendChild(el);
    P.el = el; P.txt = txt; P.cv = cv;
  }
  const f = (x, d = 1) => (x < 0 ? ' -- ' : x.toFixed(d).padStart(5));
  // what the frame runs on (worked out once, or each readout for what changes)
  let chip = null;
  function chipName() {
    if (chip != null) return chip;
    const r = R(); if (!r) return '?';
    try { const gl = r.getContext(), x = gl.getExtension('WEBGL_debug_renderer_info'); chip = x ? String(gl.getParameter(x.UNMASKED_RENDERER_WEBGL)) : 'hidden'; } catch (e) { chip = '?'; }
    chip = chip.replace(/^ANGLE \(/, '').replace(/Direct3D11.*$/, '').replace(/\(0x[0-9A-F]+\)/gi, '').replace(/, *$/, '').replace(/^[^,]*, */, '').replace(/\s+/g, ' ').trim();
    return chip;
  }
  function context(s) {
    const g = F1.R3 && F1.R3.GFX, Gm = G.__game && G.__game.Game, r = R(), out = [];
    const src = (document.querySelector('script[src*="game.js"]') || {}).src || '', v = (src.match(/v=(\d+)/) || [])[1] || 'dev';
    out.push('build ' + v + (location.protocol === 'file:' ? ' (file)' : '') + '  ' + chipName().slice(0, 40));
    if (r) { const b = r.getDrawingBufferSize(new G.THREE.Vector2()); out.push('picture ' + b.x + 'x' + b.y + '  scale ' + (g ? g.scale : '?') + '  dpr ' + (G.devicePixelRatio || 1).toFixed(2)); }
    if (F1.R3 && F1.R3.carModels) {
      const L = [0, 0, 0, 0];
      for (const m of F1.R3.carModels.values()) { const b = m.userData.body || m, u = b.userData; if (!m.parent || !m.visible || !b.visible) { L[3]++; continue; } L[u.lod === 0 ? 0 : u.lod === 2 ? 2 : 1]++; }
      out.push('cars ' + (L[0] + L[1] + L[2] + L[3]) + ': near ' + L[0] + ' mid ' + L[1] + ' far ' + L[2] + ' off ' + L[3]);
    }
    if (Gm) {
      const st = Gm.settings, cpu = Gm.cpu;
      out.push('auto ' + (st.autoQ === false ? 'off' : 'on step ' + (st.autoStep || 0)) + '  cpu lvl ' + (cpu ? cpu.level : '-') + '  ' + (g ? g.preset || 'custom' : '') + '  refl ' + (g ? g.liveRefl : '-'));
      out.push('cam ' + st.camera + '  engine ' + (st.engineSound || 'synth') + '  field ' + (Gm.race ? Gm.race.cars.length : 0));
    }
    const t = now(), lt = LT.filter(e => t - e[0] < 5000);
    out.push('long tasks 5 s: ' + lt.length + (lt.length ? ' (' + Math.round(lt.reduce((a, e) => a + e[1], 0)) + ' ms, max ' + Math.round(Math.max(...lt.map(e => e[1]))) + ')' : '') +
      (performance.memory ? '  heap ' + Math.round(performance.memory.usedJSHeapSize / 1048576) + ' MB' : ''));
    out.push('idle per frame ' + f(Math.max(0, s.frame - s.cpu)) + ' ms (waiting for the screen)');
    out.push(worstLoaf());
    return out.join('\n');
  }
  // the verdict: what holds the frame back, in words (the budget a 60 Hz screen gives is 16.7 ms)
  const NAME = { sim: 'the physics (sim)', game: 'the game logic (effects, HUD, audio)', scene: 'the renderer preparing the frame (cars, culling)', shadow: 'drawing the shadow maps', main: 'drawing the scene (draw calls)', post: 'the post effects (TAA, AO, bloom)' };
  const GNAME = { shadow: 'the shadow maps', main: 'the scene (pixels and geometry)', post: 'the post effects (TAA, AO, bloom, SSR)', other: 'other passes (reflections, probes)' };
  function verdict(s) {
    const bad = s.frame > 18 || s.p95 > 26, col = c => '<b style="color:' + c + '">';
    const t = now(), hs = HITCH.filter(e => t - e.t < 5000);
    if (!bad && hs.length < 3) return col('#7fd6a0') + 'SMOOTH: ' + Math.round(s.fps) + ' fps, nothing is holding the frame back</b>';
    const out = [];
    const cpuTop = KEYS.map(k => [k, s[k]]).sort((a, b) => b[1] - a[1])[0];
    if (s.gpu > 0 && s.gpu > s.cpu * 0.9 && s.gpu > 14) {
      const gt = s.gp ? Object.entries(s.gp).sort((a, b) => b[1] - a[1])[0] : null;
      out.push(col('#ff5a4e') + 'GPU-BOUND: the graphics chip takes ' + s.gpu.toFixed(1) + ' ms a frame' + (gt ? ', most on ' + GNAME[gt[0]] + ' (' + gt[1].toFixed(1) + ' ms)' : '') + '</b>');
      out.push('  try: lower render scale, shadows, post effects or the preset (Settings > Graphics)');
    } else if (s.cpu > 14) {
      out.push(col('#ff5a4e') + 'CPU-BOUND: the main thread takes ' + s.cpu.toFixed(1) + ' ms a frame, most on ' + NAME[cpuTop[0]] + ' (' + cpuTop[1].toFixed(1) + ' ms)</b>');
      if (s.calls > 900) out.push('  ' + Math.round(s.calls) + ' draw calls a frame: fewer cars in detail, shadows or scenery would help');
    } else if (s.frame > 18 && s.frame - s.cpu > 6) {
      out.push(col('#ffb347') + 'WAITING: the frame\'s own work is ' + s.cpu.toFixed(1) + ' ms but frames take ' + s.frame.toFixed(1) + ' ms: the browser, the GPU queue or another tab/program is holding it</b>');
    }
    if (hs.length >= 3 || s.p95 > 26) {
      const by = {}; for (const e of hs) { const k = e.why.split(',')[0].replace(/[0-9.]+ ?ms|\+|\(.*\)/g, '').trim(); by[k] = (by[k] || 0) + 1; }
      const top = Object.entries(by).sort((a, b) => b[1] - a[1])[0];
      out.push(col('#ffb347') + 'STUTTER: ' + hs.length + ' spikes in 5 s' + (top ? ', mostly ' + esc(top[0]) : '') + '</b>');
    }
    return out.length ? out.join('\n') : col('#ffe066') + 'SLOW: ' + s.frame.toFixed(1) + ' ms a frame, spread over everything</b>';
  }
  function hitches() {
    const t = now(), hs = HITCH.filter(e => t - e.t < 15000).slice(-6);
    if (!hs.length) return 'spikes 15 s: none';
    return ['spikes 15 s: ' + HITCH.filter(e => t - e.t < 15000).length].concat(hs.reverse().map(e => '  ' + ((t - e.t) / 1000).toFixed(1) + ' s ago ' + Math.round(e.d) + ' ms: ' + e.why.slice(0, 70))).join(NL);
  }
  function memory() {
    const r = R(); if (!r) return '';
    const m = r.info.memory || {}, pr = r.info.programs ? r.info.programs.length : 0;
    return 'gpu memory: textures ' + (m.textures || 0) + '  geometries ' + (m.geometries || 0) + '  shaders ' + pr;
  }
  // (names of meshes and materials come out of an imported track's own files: texts, never markup)
  const esc = t => String(t).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
  function draw() {
    if (!P.el) build();
    const t = now();
    if (t - P.t < 250) return; // text 4 times a second
    P.t = t;
    const s = stats(60);
    const sw = k => '<span style="color:' + COL[k] + '">■</span> ';
    P.txt.innerHTML =
      verdict(s) + '\n' +
      'FRAME ' + f(s.frame) + ' ms ' + f(s.fps, 0) + ' fps  p95 ' + f(s.p95) + '\n' +
      'CPU   ' + f(s.cpu) + ' ms   GPU ' + f(s.gpu) + ' ms' + (s.gp ? '  (shadow ' + s.gp.shadow.toFixed(1) + '  scene ' + s.gp.main.toFixed(1) + '  post ' + s.gp.post.toFixed(1) + '  other ' + s.gp.other.toFixed(1) + ')' : '') + '\n' +
      sw('sim') + 'sim    ' + f(s.sim, 2) + '  max ' + f(s.max.sim) + '  (' + s.steps.toFixed(1) + ' steps)\n' +
      sw('game') + 'game   ' + f(s.game, 2) + '  max ' + f(s.max.game) + '\n' +
      sw('scene') + 'scene  ' + f(s.scene, 2) + '  max ' + f(s.max.scene) + '\n' +
      sw('shadow') + 'shadow ' + f(s.shadow, 2) + '  max ' + f(s.max.shadow) + '\n' +
      sw('main') + 'main   ' + f(s.main, 2) + '  max ' + f(s.max.main) + '\n' +
      sw('post') + 'post   ' + f(s.post, 2) + '  max ' + f(s.max.post) + '\n' +
      'draws ' + Math.round(s.calls) + ' (shadow ' + Math.round(s.shCalls) + ')  tris ' + (s.tris / 1e6).toFixed(2) + ' M\n' +
      'main split: scene walk + culling ' + s.walk.toFixed(1) + '  draw calls ' + s.drawT.toFixed(1) + ' ms (all passes)\n' +
      'slowest draws (ms a frame):\n' + Object.entries(s.draws).sort((a, b) => b[1] - a[1]).slice(0, 10).map(([k, v]) => '  ' + v.toFixed(2).padStart(5) + '  ' + String(Math.round(s.drawN[k])).padStart(3) + 'x  ' + esc(k)).join(NL) + '\n' +
      'game: ' + Object.entries(s.parts).sort((a, b) => b[1] - a[1]).slice(0, 6).map(([k, v]) => k + ' ' + v.toFixed(2)).join('  ') + '\n' +
      esc(context(s) + '\n' + memory() + '\n' + hitches());
    // stacked bars, one per frame; the line is 16.7 ms, the dots are the GPU time
    const c = P.cv.getContext('2d'), H = P.cv.height, k = H / 25;
    c.clearRect(0, 0, N, H);
    const h = P.hist, x0 = N - h.length;
    for (let i = 0; i < h.length; i++) {
      let y = H;
      for (const key of KEYS) { const v = h[i][key] * k; if (v > 0) { c.fillStyle = COL[key]; c.fillRect(x0 + i, y - v, 1, v); y -= v; } }
      if (h[i].gpu >= 0) { c.fillStyle = '#fff'; c.fillRect(x0 + i, H - h[i].gpu * k, 1, 1); }
    }
    c.fillStyle = 'rgba(255,255,255,.35)'; c.fillRect(0, Math.round(H - 16.7 * k), N, 1);
  }

  P.set = on => {
    P.on = !!on;
    try { localStorage.setItem('slip_perf', P.on ? '1' : '0'); } catch (e) { /* private window */ }
    if (!P.on) { if (P.el) P.el.style.display = 'none'; if (!P.log) { tPrev = 0; P.hist.length = 0; } }
    else if (P.el) P.el.style.display = '';
  };
  P.toggle = () => P.set(!P.on);
  if (typeof window !== 'undefined') {
    let want = false;
    try { want = /[?&]perf\b/.test(location.search) || localStorage.getItem('slip_perf') === '1'; } catch (e) { /* none */ }
    if (want) P.on = true;
    window.addEventListener('keydown', e => { if (e.code === 'F8' && !e.repeat) { e.preventDefault(); P.toggle(); } });
  }
  P.hitchLog = HITCH; P.loafLog = LOAF; // (test tools)
  F1.Perf = P;
})(typeof window !== 'undefined' ? window : globalThis);
