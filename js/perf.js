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
// F1.Perf.snapshot() returns the same averages, for test tools.
(function (G) {
  'use strict';
  const F1 = G.F1 || (G.F1 = {});
  const now = () => performance.now();
  const KEYS = ['sim', 'game', 'scene', 'shadow', 'main', 'post'];
  const COL = { sim: '#ff5a4e', game: '#ffb347', scene: '#ffe066', shadow: '#7fd6a0', main: '#5ab0ff', post: '#b58cff' };
  const N = 240; // frames of history

  const P = { on: false, cur: null, hist: [], el: null, cv: null, txt: null, t: 0 };
  const blank = () => ({ sim: 0, game: 0, scene: 0, shadow: 0, main: 0, post: 0, steps: 0, frame: 0, cpu: 0, gpu: -1, calls: 0, shCalls: 0, tris: 0, parts: {} });
  P.cur = blank();

  // ---- hooks the game calls (each a no-op while the readout is off) ----
  let tFrame = 0, tPrev = 0, tR3 = 0, subT = 0, depth = 0;
  P.frameBegin = () => {
    if (!P.on) return;
    hook();
    const t = now();
    P.cur = blank();
    P.cur.frame = tPrev ? t - tPrev : 0; tPrev = t; tFrame = t;
    subT = 0;
    gpuBegin();
  };
  P.frameEnd = () => {
    if (!P.on || !tFrame) return;
    gpuEnd();
    const c = P.cur;
    c.cpu = now() - tFrame;
    c.game = Math.max(0, c.cpu - c.sim - tR3);
    P.hist.push(c); if (P.hist.length > N) P.hist.shift();
    if (P.rec) P.rec.push(c); // (test tools: every frame, set P.rec = [])
    tR3 = 0; tFrame = 0;
    draw();
  };
  // time spent in one bucket: const t = P.t0(); ... P.add('sim', t)
  P.t0 = () => (P.on ? now() : 0);
  P.add = (k, t) => { if (P.on && t) P.cur[k] += now() - t; };
  P.step = () => { if (P.on) P.cur.steps++; };
  // a part of the game bucket, from t to now; returns now for the next part (0 while off)
  P.part = (k, t) => { if (!P.on || !t) return 0; const n = now(), q = P.cur.parts; q[k] = (q[k] || 0) + n - t; return n; };
  // the main thread's long tasks (over 50 ms, the browser's own measure), whatever ran them
  const LT = [];
  try { new PerformanceObserver(l => { for (const e of l.getEntries()) { LT.push([e.startTime, e.duration]); if (LT.length > 200) LT.shift(); } }).observe({ entryTypes: ['longtask'] }); } catch (e) { /* not offered */ }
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
  P.r3 = t => { if (!P.on || !t) return; tR3 = now() - t; P.cur.scene = Math.max(0, tR3 - subT); };

  const R = () => F1.R3 && F1.R3.renderer;
  // three.js's render and shadow-map entry points, timed by wrapping them (installed once, the
  // first time the readout is on; the wrappers already in place in js/render3d.js stay inside)
  let hooked = null;
  function hook() {
    const r = R();
    if (!r || hooked === r) return;
    hooked = r;
    const rr = r.render, sm = r.shadowMap, sr = sm.render;
    let inShadow = 0;
    r.render = function (sc, cam) {
      if (!P.on || depth) return rr.call(this, sc, cam);
      depth++;
      const t = now(), c0 = P.cur, sh0 = c0.shadow;
      try { return rr.call(this, sc, cam); } finally {
        depth--;
        const d = now() - t, c = P.cur;
        subT += d;
        const main = F1.R3 && sc === F1.R3.scene;
        // (the shadow maps are drawn from inside the scene's render: theirs is taken out)
        if (main) c.main += d - (c.shadow - sh0); else c.post += d;
        c.calls += r.info.render.calls; c.tris += r.info.render.triangles;
      }
    };
    sm.render = function (l, sc, cam) {
      if (!P.on || inShadow) return sr.call(this, l, sc, cam);
      inShadow++;
      const t = now(), k0 = r.info.render.calls;
      try { return sr.call(this, l, sc, cam); } finally {
        inShadow--;
        P.cur.shadow += now() - t;
        P.cur.shCalls += r.info.render.calls - k0;
      }
    };
  }

  // ---- GPU time: one query per frame, read back when ready ----
  let gl = null, ext = null, q = null, pend = [], gpuLast = -1;
  function gpuBegin() {
    if (G.__perfNoGpu) return; // (timer queries can stall the pipeline: off for stall hunts)
    const r = R();
    if (!r) return;
    if (!gl) { gl = r.getContext(); ext = gl.getExtension('EXT_disjoint_timer_query_webgl2'); }
    if (!ext) return;
    // results come back a few frames late
    while (pend.length && gl.getQueryParameter(pend[0], gl.QUERY_RESULT_AVAILABLE)) {
      const pq = pend.shift();
      if (!gl.getParameter(ext.GPU_DISJOINT_EXT)) gpuLast = gl.getQueryParameter(pq, gl.QUERY_RESULT) / 1e6;
      gl.deleteQuery(pq);
    }
    P.cur.gpu = gpuLast;
    if (pend.length > 6) return; // (a stuck query: skip rather than pile up)
    q = gl.createQuery();
    gl.beginQuery(ext.TIME_ELAPSED_EXT, q);
  }
  function gpuEnd() {
    if (G.__perfNoGpu) return; // (timer queries can stall the pipeline: off for stall hunts)
    if (!q) return;
    gl.endQuery(ext.TIME_ELAPSED_EXT);
    pend.push(q); q = null;
  }

  // ---- averages ----
  function stats(frames) {
    const h = P.hist.slice(-frames), n = h.length || 1, o = { n: h.length };
    for (const k of KEYS.concat(['steps', 'frame', 'cpu', 'calls', 'shCalls', 'tris'])) o[k] = h.reduce((s, c) => s + c[k], 0) / n;
    const g = h.filter(c => c.gpu >= 0); o.gpu = g.length ? g.reduce((s, c) => s + c.gpu, 0) / g.length : -1;
    const ft = h.map(c => c.frame).sort((a, b) => a - b);
    o.p95 = ft.length ? ft[Math.floor(ft.length * 0.95)] : 0;
    o.max = {}; for (const k of KEYS.concat(['cpu'])) o.max[k] = h.reduce((s, c) => Math.max(s, c[k]), 0);
    o.submit = o.shadow + o.main + o.post;
    o.parts = {}; for (const c of h) for (const k in c.parts) o.parts[k] = (o.parts[k] || 0) + c.parts[k] / n;
    o.fps = o.frame ? 1000 / o.frame : 0;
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
  function draw() {
    if (!P.el) build();
    const t = now();
    if (t - P.t < 250) return; // text 4 times a second
    P.t = t;
    const s = stats(60);
    const sw = k => '<span style="color:' + COL[k] + '">■</span> ';
    P.txt.innerHTML =
      'FRAME ' + f(s.frame) + ' ms ' + f(s.fps, 0) + ' fps  p95 ' + f(s.p95) + '\n' +
      'CPU   ' + f(s.cpu) + ' ms   GPU ' + f(s.gpu) + ' ms\n' +
      sw('sim') + 'sim    ' + f(s.sim, 2) + '  max ' + f(s.max.sim) + '  (' + s.steps.toFixed(1) + ' steps)\n' +
      sw('game') + 'game   ' + f(s.game, 2) + '  max ' + f(s.max.game) + '\n' +
      sw('scene') + 'scene  ' + f(s.scene, 2) + '  max ' + f(s.max.scene) + '\n' +
      sw('shadow') + 'shadow ' + f(s.shadow, 2) + '  max ' + f(s.max.shadow) + '\n' +
      sw('main') + 'main   ' + f(s.main, 2) + '  max ' + f(s.max.main) + '\n' +
      sw('post') + 'post   ' + f(s.post, 2) + '  max ' + f(s.max.post) + '\n' +
      'draws ' + Math.round(s.calls) + ' (shadow ' + Math.round(s.shCalls) + ')  tris ' + (s.tris / 1e6).toFixed(2) + ' M\n' +
      'game: ' + Object.entries(s.parts).sort((a, b) => b[1] - a[1]).slice(0, 6).map(([k, v]) => k + ' ' + v.toFixed(2)).join('  ') + '\n' +
      context(s);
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
    if (!P.on) { if (P.el) P.el.style.display = 'none'; tPrev = 0; P.hist.length = 0; }
    else if (P.el) P.el.style.display = '';
  };
  P.toggle = () => P.set(!P.on);
  if (typeof window !== 'undefined') {
    let want = false;
    try { want = /[?&]perf\b/.test(location.search) || localStorage.getItem('slip_perf') === '1'; } catch (e) { /* none */ }
    if (want) P.on = true;
    window.addEventListener('keydown', e => { if (e.code === 'F8' && !e.repeat) { e.preventDefault(); P.toggle(); } });
  }
  F1.Perf = P;
})(typeof window !== 'undefined' ? window : globalThis);
