// Sound is synthesised with WebAudio, so it works offline; the one exception is the optional
// recorded engines (Settings: Engine sound), loops cut from real F1 engine recordings (see below).
// Engines: a physically inspired voice on the audio thread (js/audio-engine-worklet.js):
// cylinder firings through a tuned exhaust pipe, turbo, MGU-K and gear whine, overrun pops.
// The player's car has the full voice; the five nearest cars get lighter ones, placed by
// distance (level and air absorption), bearing (pan) and closing speed (Doppler).
// The rest of the car: tyre squeal and scrub, lock-up judder, road roar by surface, kerb
// thumps timed to the kerb blocks, gravel and grass crunch, wind and helmet buffeting,
// plank and wall scraping, rain and spray, shifts, the pit limiter, impacts and breakages.
// Every car has the one engine sound (or, recorded, its power unit's), at every camera. A camera changes only what a microphone
// there would change: its EQ, level, distance, Doppler and how much of the track's reverb it hears.
// If the AudioWorklet is not available, a simpler oscillator engine stands in.
(function (G) {
  'use strict';
  const F1 = G.F1;
  const U = F1.U;

  const A = { ctx: null, on: false, vol: { master: 0.8, sfx: 0.9, music: 0.5 }, worklet: false };

  function init() {
    if (A.ctx) { if (A.ctx.state !== 'running' && !document.hidden) A.ctx.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    const ctx = A.ctx = new AC();
    // a hidden page gets no frames, so everything would hold its last value and drone on
    document.addEventListener('visibilitychange', () => { if (document.hidden) ctx.suspend(); else ctx.resume(); });
    window.addEventListener('pagehide', () => ctx.suspend());
    A.master = ctx.createGain(); A.master.gain.value = A.vol.master;
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -12; comp.ratio.value = 3.5; comp.attack.value = 0.003; comp.release.value = 0.18;
    A.master.connect(comp); comp.connect(ctx.destination);
    A.sfx = ctx.createGain(); A.sfx.gain.value = A.vol.sfx; A.sfx.connect(A.master);
    A.musicBus = ctx.createGain(); A.musicBus.gain.value = A.vol.music * 0.5; A.musicBus.connect(A.master);
    // shared noise buffers: white, and a brown (integrated) one for rumble
    const len = ctx.sampleRate * 6;
    const nb = ctx.createBuffer(1, len, ctx.sampleRate), d = nb.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    A.noise = nb;
    const bb = ctx.createBuffer(1, len, ctx.sampleRate), b = bb.getChannelData(0);
    let last = 0;
    for (let i = 0; i < len; i++) { last = (last + 0.02 * (Math.random() * 2 - 1)) / 1.02; b[i] = last * 3.5; }
    A.brown = bb;
    const curve = new Float32Array(1024);
    for (let i = 0; i < 1024; i++) { const x = i / 512 - 1; curve[i] = Math.tanh(x * 2.4); }
    A.curve = curve;
    // a short room: an exponentially decaying noise impulse
    A.verb = ctx.createConvolver();
    {
      const L = Math.floor(ctx.sampleRate * 1.4), ir = ctx.createBuffer(2, L, ctx.sampleRate);
      for (let ch = 0; ch < 2; ch++) { const a = ir.getChannelData(ch); for (let i = 0; i < L; i++) a[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / L, 3.2); }
      A.verb.buffer = ir;
    }
    A.verbIn = ctx.createGain(); A.verbIn.gain.value = 0.12;
    // The place (js/audio-space.js): the room above stands in only without it. Three rooms run at
    // once, open air, one big face close by, a street between buildings, and the race turns their
    // levels as the car moves (updateRace). A phone gets the open air alone.
    A.space = null;
    if (F1.AudioSpace) {
      const ir = F1.AudioSpace.irs(ctx), phone = F1.Game && F1.Game.mobile && F1.Game.mobile();
      A.space = {};
      for (const k of phone ? ['open'] : ['open', 'semi', 'street', 'tunnel']) {
        const cv = ctx.createConvolver(), g = ctx.createGain();
        cv.buffer = ir[k]; g.gain.value = k === 'open' ? 1 : 0;
        A.verbIn.connect(cv); cv.connect(g); g.connect(A.sfx);
        g.echo = cv; A.space[k] = g; // (echo: what restUnheard takes off while this room is not heard)
      }
    } else { A.verbIn.connect(A.verb); A.verb.connect(A.sfx); }
    // A very small, dark space for the engines: about a third of a second of decorrelated,
    // low-passed decay. Mixed in faintly it moves the low end out of the head (dry bass sounds
    // as if it were inside the ears) without being heard as reverb.
    A.room = ctx.createConvolver();
    {
      const L = Math.floor(ctx.sampleRate * 0.35), ir = ctx.createBuffer(2, L, ctx.sampleRate);
      for (let ch = 0; ch < 2; ch++) {
        const a = ir.getChannelData(ch); let lp = 0;
        for (let i = 0; i < L; i++) { lp += ((Math.random() * 2 - 1) - lp) * 0.18; a[i] = lp * Math.exp(-i / (ctx.sampleRate * 0.07)) * (i < ctx.sampleRate * 0.004 ? 0 : 1); }
      }
      A.room.buffer = ir;
    }
    A.roomIn = ctx.createGain(); A.roomIn.gain.value = 1;
    A.roomIn.connect(A.room); A.room.connect(A.sfx);
    // The open air of a circuit: nothing for the first moments, then a few separate slaps off
    // grandstands and pit buildings, then a long tail that gets darker as it dies away. A camera
    // away from the car hears this; the further away, the more of it against the direct sound.
    A.air = ctx.createConvolver();
    {
      const sr = ctx.sampleRate, phone = F1.Game && F1.Game.mobile && F1.Game.mobile(), L = Math.floor(sr * (phone ? 1.1 : 2.2)), ir = ctx.createBuffer(2, L, sr);
      for (let ch = 0; ch < 2; ch++) {
        const a = ir.getChannelData(ch); let lp = 0;
        for (let i = Math.floor(sr * 0.03); i < L; i++) { const u = i / L; lp += ((Math.random() * 2 - 1) - lp) * (0.34 - 0.29 * u); a[i] = lp * Math.exp(-i / (sr * 0.5)); }
        for (let k = 0; k < 9; k++) { const at = Math.floor(sr * (0.045 + 0.2 * Math.random())), g = (0.5 + Math.random()) * (1 - k * 0.07) * 0.2, wd = Math.floor(sr * 0.004); for (let i = 0; i < wd; i++) a[at + i] += g * (Math.random() * 2 - 1) * (1 - i / wd); }
      }
      A.air.buffer = ir;
    }
    A.airIn = ctx.createGain(); A.airIn.gain.value = 0.14;
    A.airIn.connect(A.air); A.air.connect(A.sfx);
    A.on = true;
    // The engine worklet. Three ways in, as browsers differ: the file itself from the site
    // (Safari and some mobile browsers refuse in-memory modules), then a blob URL, then a
    // data: URL (opened from file://, an opaque origin, Chrome refuses blob worklets). Which
    // one worked, or why none did, is kept in A.engineInfo (shown in Settings).
    A.engineInfo = 'basic (no AudioWorklet in this browser)';
    if (ctx.audioWorklet && F1.EngineWorklet) {
      const src = '(' + F1.EngineWorklet.toString() + ')();';
      const tag = document.querySelector('script[src*="audio-engine-worklet.js"]');
      const fileUrl = tag ? tag.src : null;
      const tries = [];
      if (fileUrl && /^https?:/.test(fileUrl)) tries.push(['file', () => fileUrl]);
      tries.push(['blob', () => URL.createObjectURL(new Blob([src], { type: 'application/javascript' }))]);
      tries.push(['data', () => 'data:application/javascript;base64,' + btoa(unescape(encodeURIComponent(src)))]);
      let errs = [];
      A.workletReady = tries.reduce((p, [name, url]) => p.then(done => done || ctx.audioWorklet.addModule(url()).then(() => name, e => { errs.push(name + ': ' + (e && e.message || e)); return null; })), Promise.resolve(null))
        .then(name => {
          if (name) { A.worklet = true; A.engineInfo = 'realistic (' + name + ')'; }
          else { A.engineInfo = 'basic (engine worklet refused: ' + errs.join('; ') + ')'; console.warn('engine worklet unavailable', errs); }
        });
    } else A.workletReady = Promise.resolve();
    if (A.engineMode === 'recorded') loadRecorded();
  }

  function noiseSrc(brown) {
    const s = A.ctx.createBufferSource(); s.buffer = brown ? A.brown : A.noise; s.loop = true;
    // (every bed its own length and rate: the same 0.9 s loop everywhere can be heard repeating)
    s.loopStart = Math.random(); s.loopEnd = s.loopStart + 3.3 + Math.random() * 0.7; s.playbackRate.value = 0.94 + Math.random() * 0.12;
    return s;
  }
  // Every AudioParam target goes through tgt. A call that repeats the param's last target and time
  // constant is skipped: setTargetAtTime's approach is memoryless, so restarting it toward the same
  // value from where it stands is the same curve. Most of the race's sound settings (a camera's EQ,
  // its sends, a silent loop's zero) repeat every frame; the browser had to queue and process each
  // as a new automation event. Only valid while nothing else schedules these params: every other
  // automation call in this file is on a node made for that one sound (blip, noiseBurst, music).
  const LAST = new WeakMap();
  function tgt(param, v, t, tc) {
    const o = LAST.get(param);
    if (o) { if (o[0] === v && o[1] === tc) return; o[0] = v; o[1] = tc; } else LAST.set(param, [v, tc]);
    param.setTargetAtTime(v, t, tc);
  }
  const at = (param, v, tc) => tgt(param, v, A.ctx.currentTime, tc || 0.04);
  // What nobody can hear is not computed. The browser works out every sound that leads to the
  // speakers, at volume 0 as at full volume, all of it on one thread, and a race's nine engines alone
  // could fill that thread. So a part whose volume has been at nothing long enough to have faded out
  // is taken off the graph (cut), and put back (join) before its volume rises again.
  function rest(o, heard, t, wait, cut, join) {
    if (heard) { o.quietAt = null; if (o.resting) { o.resting = false; join(o); } return; }
    if (o.resting) return;
    if (o.quietAt == null) o.quietAt = t; else if (t - o.quietAt > wait) { o.resting = true; cut(o); }
  }
  const aim = param => { const o = LAST.get(param); return o ? o[0] : 0; }; // (where tgt last sent it)
  const cutVoice = v => { if (v.node.port) v.node.port.postMessage({ rest: 1 }); v.node.disconnect(); };
  const joinVoice = v => { v.node.connect(v.shelf); if (v.node.port) v.node.port.postMessage({ rest: 0 }); };
  const cutLoop = l => l.end.disconnect(l.g), joinLoop = l => l.end.connect(l.g);
  // (called at the end of every updateRace, when all the volumes have been set)
  function restUnheard(t) {
    rest(R.engine, aim(R.engine.out.gain) > 1e-5, t, 1.5, cutVoice, joinVoice);
    for (const e of R.others) rest(e, aim(e.out.gain) > 1e-5, t, 1.5, cutVoice, joinVoice);
    for (const k in R.loops) { const l = R.loops[k]; rest(l, aim(l.g.gain) > 1e-5 || k === 'hum' && R.wheelLfo && aim(R.wheelLfo.dep.gain) > 1e-5, t, 1.5, cutLoop, joinLoop); }
    // (the rooms' echoes: each fades over a quarter of a second, and rings on by itself after its last sound)
    if (A.space) for (const k in A.space) { const r = A.space[k]; rest(r, k === 'open' && !LAST.has(r.gain) || aim(r.gain) > 1e-5, t, 3.5, cutRoom, joinRoom); }
  }
  const cutRoom = r => A.verbIn.disconnect(r.echo), joinRoom = r => A.verbIn.connect(r.echo);

  // ---------- engine voices ----------
  function makeVoice(cheap, dest, recorded) {
    const ctx = A.ctx;
    const out = ctx.createGain(); out.gain.value = 0;
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 16000; lp.Q.value = 0.5;
    const eq = ctx.createBiquadFilter(); eq.type = 'peaking'; eq.frequency.value = 1800; eq.Q.value = 0.8; eq.gain.value = 0;
    // a little less bass than a studio microphone would give: onboard cameras carry small
    // capsules that are lighter in the low end (a gentle shelf, nothing removed)
    const shelf = ctx.createBiquadFilter(); shelf.type = 'lowshelf'; shelf.frequency.value = cheap ? MIC.out.shelfF : 240; shelf.gain.value = cheap ? MIC.out.shelf : -2;
    // and a notch for the boom around 100 Hz, used only by the cameras on the car's outside
    const boom = ctx.createBiquadFilter(); boom.type = 'peaking'; boom.frequency.value = 105; boom.Q.value = 0.9; boom.gain.value = cheap ? MIC.out.boom : 0;
    if (cheap) { eq.frequency.value = MIC.out.eqF; eq.gain.value = MIC.out.eq; } // another car is always heard from outside it
    const pan = ctx.createStereoPanner ? ctx.createStereoPanner() : null;
    let node, legacy = null;
    if (recorded) node = ctx.createGain(); // (the recordings mix in here: recordedVoice)
    else if (A.worklet) {
      try {
        node = new AudioWorkletNode(ctx, 'engine-voice', { numberOfInputs: 0, numberOfOutputs: 1, outputChannelCount: [1] });
        node.port.postMessage({ cheap: cheap ? 1 : 0 });
        // a voice whose processor fails (an exception on the audio thread) falls silent: say so
        node.onprocessorerror = () => { A.engineInfo = 'basic (engine worklet crashed on this device)'; A.worklet = false; };
      } catch (e) { node = null; A.worklet = false; A.engineInfo = 'basic (engine voice refused: ' + (e && e.message || e) + ')'; }
    }
    if (!node) {
      legacy = legacyEngine(cheap); node = legacy.out;
    }
    node.connect(shelf); shelf.connect(boom); boom.connect(eq); eq.connect(lp); lp.connect(out);
    if (pan) { out.connect(pan); pan.connect(dest || A.sfx); } else out.connect(dest || A.sfx);
    const verbSend = ctx.createGain(); verbSend.gain.value = cheap ? MIC.out.verb : 1;
    out.connect(verbSend); verbSend.connect(A.verbIn);
    const airSend = ctx.createGain(); airSend.gain.value = 0;
    out.connect(airSend); airSend.connect(A.airIn);
    const roomSend = ctx.createGain(); roomSend.gain.value = 0.1;
    out.connect(roomSend); roomSend.connect(A.roomIn);
    return { node, legacy, out, lp, eq, shelf, boom, pan, roomSend, verbSend, airSend, last: {} };
  }
  // send parameters (only when they change enough)
  function setVoice(v, o) {
    if (v.rec) { recSet(v, o); return; }
    if (v.legacy) { legacySet(v.legacy, o.rpm * (o.dop || 1), o.thr); return; }
    const L = v.last;
    if (Math.abs((L.rpm || 0) - o.rpm) > 15 || Math.abs((L.thr || 0) - o.thr) > 0.02 || Math.abs((L.speed || 0) - o.speed) > 0.5 || L.dop !== o.dop || L.on !== o.on || Math.abs((L.kers || 0) - o.kers) > 0.05 || Math.abs((L.harv || 0) - (o.harv || 0)) > 0.05 || L.gear !== o.gear || L.view !== o.view || L.shift !== o.shift) {
      v.node.port.postMessage(o); Object.assign(L, o);
    }
  }
  function stopVoice(v) {
    if (!v) return;
    try { tgt(v.out.gain, 0, A.ctx.currentTime, 0.05); } catch (x) { /* already stopped */ }
    if (v.rec) recStop(v.rec, 0.3);
    setTimeout(() => { try { if (v.legacy) legacyStop(v.legacy); else if (v.node.port) v.node.port.postMessage({ stop: 1 }); v.node.disconnect(); v.out.disconnect(); v.roomSend.disconnect(); v.verbSend.disconnect(); v.airSend.disconnect(); } catch (x) { /* ignore */ } }, 300);
  }
  // the fallback: oscillators through a waveshaper (the original engine sound)
  function legacyEngine(cheap) {
    const ctx = A.ctx, out = ctx.createGain(); out.gain.value = 1;
    const o1 = ctx.createOscillator(); o1.type = 'sawtooth';
    const o2 = ctx.createOscillator(); o2.type = 'square';
    const g1 = ctx.createGain(), g2 = ctx.createGain(); g1.gain.value = 0.5; g2.gain.value = 0.22;
    const shaper = ctx.createWaveShaper(); shaper.curve = A.curve;
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.Q.value = 2.2;
    o1.connect(g1); o2.connect(g2); g1.connect(shaper); g2.connect(shaper); shaper.connect(lp); lp.connect(out);
    o1.start(); o2.start();
    return { out, o1, o2, lp, cheap };
  }
  function legacySet(e, rpm, thr) {
    const f = Math.max(40, rpm / 20);
    at(e.o1.frequency, f, 0.012); at(e.o2.frequency, f * 0.5, 0.012);
    at(e.lp.frequency, 500 + rpm * 0.32 * (0.35 + 0.65 * thr), 0.03);
    at(e.out.gain, 0.25 + 0.5 * thr, 0.03);
  }
  function legacyStop(e) { e.o1.stop(); e.o2.stop(); }

  // ---------- recorded engines (Settings: Engine sound, RECORDED) ----------
  // Engine recordings from the BeamNG 2023 F1 car mods (js/engine-sounds.js, tools/engine_samples.py):
  // one set per power unit, each recording a steady RPM, in two rows (off load, on load). A voice
  // plays every recording of its set at once, looped, each pitched by RPM over the RPM it was
  // recorded at, and mixes the two either side of the RPM (equal power) and the two rows by the
  // throttle: what BeamNG's 2D blend does. The game's engine makers map onto the four units; the
  // one Alfa Romeo variant goes to the other Ferro customer.
  const SET_BY_ENGINE = { 'Ferro 066': 'ferrari', 'Meridian EQ': 'mercedes', 'Halcyon H1': 'honda', 'Vanta V6': 'renault' };
  const SET_BY_TEAM = { solenne: 'ferrari_b' };
  const REC = { bufs: null, loading: null, failed: false };
  // (as loud as the synthesised engine in the same race: measured on the master bus, 0.145 against 0.08 RMS)
  const REC_LEVEL = 0.55;
  function setOf(car) {
    const ES = F1.EngineSounds, tm = car && car.team;
    const s = tm && (SET_BY_TEAM[tm.id] || SET_BY_ENGINE[tm.engine]);
    return ES && ES.sets[s] ? s : (ES && Object.keys(ES.sets)[0]);
  }
  // the recordings, loaded and decoded once (2.6 MB); resolves false when they cannot be had
  function loadRecorded() {
    const ES = F1.EngineSounds;
    if (REC.bufs) return Promise.resolve(true);
    if (REC.failed || !ES || !A.ctx) return Promise.resolve(false);
    if (REC.loading) return REC.loading;
    const keys = Object.keys(ES.files), bufs = {};
    // (the loops come as a script, js/assets/engine_audio.js: a page opened from a file may not
    // fetch files, but it may load scripts)
    const script = () => (F1.EngineAudio ? Promise.resolve() : new Promise((ok, no) => {
      const me = document.querySelector('script[src*="js/audio.js"]'), m = me && /[?&]v=(\w+)/.exec(me.src);
      const el = document.createElement('script'); el.src = ES.script + (m ? '?v=' + m[1] : '');
      el.onload = () => (F1.EngineAudio ? ok() : no(new Error('no recordings in ' + ES.script)));
      el.onerror = () => no(new Error(ES.script + ' did not load'));
      document.head.appendChild(el);
    }));
    const bytes = b64 => { const s = atob(b64), u = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) u[i] = s.charCodeAt(i); return u.buffer; };
    REC.loading = script().then(() => Promise.all(keys.map(k => new Promise((ok, no) => A.ctx.decodeAudioData(bytes(F1.EngineAudio[k]), ok, no))
      .then(buf => { bufs[k] = buf; }))))
      .then(() => { REC.bufs = bufs; return true; },
        e => { REC.failed = true; REC.loading = null; console.warn('recorded engines unavailable, using the synthesised one', e); A.engineInfo = 'realistic (recordings would not load: ' + (e && e.message || e) + ')'; return false; });
    return REC.loading;
  }
  // the sources of one set, into mix (one per recording and RPM: a recording in both rows plays once)
  function recSources(set, mix) {
    const ES = F1.EngineSounds, ctx = A.ctx, rows = ES.sets[set], items = [], byKey = {};
    rows.forEach((row, ri) => row.forEach(([key, rpm], i) => {
      const id = key + '@' + rpm;
      let it = byKey[id];
      if (!it) {
        const f = ES.files[key], src = ctx.createBufferSource(), g = ctx.createGain();
        src.buffer = REC.bufs[key]; src.loop = true; src.loopStart = f.len / 2; src.loopEnd = f.len * 1.5;
        g.gain.value = 0; src.connect(g); g.connect(mix);
        // (each voice starts somewhere else in the loop, or cars of one team would phase together)
        src.start(0, f.len / 2 + Math.random() * f.len);
        it = byKey[id] = { key, rpm, src, g, w: [0, 0] };
        items.push(it);
      }
      (it.rows || (it.rows = [])).push([ri, i]);
    }));
    return { set, items, rows: rows.map(r => r.map(([key, rpm]) => byKey[key + '@' + rpm])) };
  }
  function recStop(r, when) {
    if (!r) return;
    const t = A.ctx.currentTime;
    r.items.forEach(it => { tgt(it.g.gain, 0, t, 0.03); try { it.src.stop(t + (when || 0.2)); } catch (x) { /* ignore */ } });
    setTimeout(() => r.items.forEach(it => { try { it.g.disconnect(); } catch (x) { /* ignore */ } }), ((when || 0.2) + 0.1) * 1000);
  }
  // The recordings are onboard microphone recordings already: most of their sound sits around 1 to
  // 2 kHz with little under 250 Hz. The camera EQ (MIC) was voiced for the synthesised engine, which
  // is all body, and takes bass out; on the recordings that left them thin. So a recorded voice
  // keeps its own tone instead: the body lifted, the honk around 1.6 kHz taken down a little.
  // (sized against the synthesised engine in the same race: the recordings were 10 dB short around
  // 250 Hz, where an engine's body is, and 4 to 6 dB over at 1 to 2 kHz)
  const REC_TONE = { low: 1.5, lowF: 160, body: 8, bodyF: 260, bodyQ: 0.9, mid: -2.5, midF: 1600, midQ: 0.7 };
  function recTone(v) {
    v.shelf.frequency.value = REC_TONE.lowF; v.shelf.gain.value = REC_TONE.low;
    v.eq.frequency.value = REC_TONE.bodyF; v.eq.Q.value = REC_TONE.bodyQ; v.eq.gain.value = REC_TONE.body;
    v.boom.frequency.value = REC_TONE.midF; v.boom.Q.value = REC_TONE.midQ; v.boom.gain.value = REC_TONE.mid;
  }
  function recordedVoice(cheap, set, dest) {
    const v = makeVoice(cheap, dest, true);
    recTone(v);
    v.rec = recSources(set, v.node);
    return v;
  }
  // a voice now on a car of another power unit takes that unit's recordings
  function recRetune(v, set) {
    if (!v.rec || v.rec.set === set) return;
    recStop(v.rec); v.rec = recSources(set, v.node); v.last = {};
  }
  function recSet(v, o) {
    const ES = F1.EngineSounds, L = v.last, r = v.rec;
    const rpm = Math.max(500, o.rpm), dop = o.dop || 1;
    const load = U.clamp(o.thr, 0, 1) * (o.on == null ? 1 : o.on);
    if (Math.abs((L.rpm || 0) - rpm) < 12 && Math.abs((L.thr || 0) - load) < 0.02 && L.dop === dop) return;
    L.rpm = rpm; L.thr = load; L.dop = dop;
    const t = A.ctx.currentTime, k = (ES.gain[r.set] || 1) * REC_LEVEL;
    r.items.forEach(it => { it.w[0] = 0; it.w[1] = 0; });
    r.rows.forEach((row, ri) => {
      const n = row.length;
      if (rpm <= row[0].rpm) { row[0].w[ri] += 1; return; }
      if (rpm >= row[n - 1].rpm) { row[n - 1].w[ri] += 1; return; }
      let i = 0; while (i < n - 2 && rpm > row[i + 1].rpm) i++;
      const f = (rpm - row[i].rpm) / (row[i + 1].rpm - row[i].rpm);
      row[i].w[ri] += Math.cos(f * Math.PI / 2); row[i + 1].w[ri] += Math.sin(f * Math.PI / 2);
    });
    for (const it of r.items) {
      const g = k * (it.w[0] * (1 - load) * ES.offLoadGain + it.w[1] * load * ES.onLoadGain);
      tgt(it.g.gain, g, t, 0.025);
      // (a silent one keeps its last pitch: nothing to hear, no need to move it)
      if (g > 1e-4 || !it.rate) { it.rate = U.clamp(rpm / it.rpm * dop, 0.25, 4); tgt(it.src.playbackRate, it.rate, t, 0.02); }
    }
  }

  // ---------- one-shots ----------
  function blip(freq, dur, type = 'sine', vol = 0.15, slide = 0, bus) {
    if (!A.on) return;
    const ctx = A.ctx, t = ctx.currentTime;
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.type = type; o.frequency.setValueAtTime(freq, t);
    if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(30, freq * slide), t + dur);
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + 0.006);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g); g.connect(bus || A.sfx); o.start(t); o.stop(t + dur + 0.02);
  }
  function noiseBurst(dur, freq, q, vol, type = 'bandpass', when = 0, verb = 0) {
    if (!A.on) return;
    const ctx = A.ctx, t = ctx.currentTime + when;
    const s = noiseSrc(), f = ctx.createBiquadFilter(), g = ctx.createGain();
    f.type = type; f.frequency.value = freq; f.Q.value = q;
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + 0.003);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    s.connect(f); f.connect(g); g.connect(A.sfx); if (verb) { const vg = ctx.createGain(); vg.gain.value = verb; g.connect(vg); vg.connect(A.verbIn); }
    s.start(t); s.stop(t + dur + 0.05);
  }

  const ui = {
    move() { blip(1250, 0.05, 'triangle', 0.05); },
    select() { blip(880, 0.07, 'triangle', 0.08); setTimeout(() => blip(1320, 0.09, 'triangle', 0.07), 55); },
    back() { blip(660, 0.08, 'triangle', 0.07, 0.7); },
    tick() { blip(2000, 0.025, 'square', 0.025); },
  };

  // An impact: the thump of the chassis, the crunch of carbon and the rattle of bits,
  // scaled by how hard it was.
  function impact(power) {
    if (!A.on) return;
    const v = U.clamp(power / 25, 0.05, 1);
    blip(55 + Math.random() * 25, 0.18 + v * 0.25, 'sine', 0.55 * v, 0.45);
    noiseBurst(0.12 + v * 0.35, 700 + Math.random() * 400, 0.8, 0.45 * v, 'lowpass', 0, 0.6);
    if (v > 0.25) for (let k = 0; k < 3 + v * 8; k++) noiseBurst(0.03 + Math.random() * 0.05, 2500 + Math.random() * 4000, 3, 0.12 * v, 'bandpass', 0.02 + Math.random() * 0.35 * v, 0.3);
    R.scrape = Math.max(R.scrape, v * 0.6);
  }
  // a part breaking: a sharp carbon crack and its pieces skittering away
  function crack(power) {
    if (!A.on) return;
    const v = U.clamp(power / 25, 0.3, 1);
    noiseBurst(0.06, 3200, 1.2, 0.5 * v, 'highpass', 0, 0.8);
    blip(140, 0.12, 'triangle', 0.3 * v, 0.5);
    for (let k = 0; k < 10; k++) noiseBurst(0.02 + Math.random() * 0.04, 1800 + Math.random() * 5000, 4, 0.08 * v, 'bandpass', 0.08 + Math.random() * 0.9, 0.4);
  }
  function engineBlow() {
    if (!A.on) return;
    blip(48, 0.6, 'sawtooth', 0.4, 0.4);
    noiseBurst(0.5, 500, 0.7, 0.5, 'lowpass', 0, 0.9);
    for (let k = 0; k < 6; k++) noiseBurst(0.04, 900 + Math.random() * 1500, 3, 0.25, 'bandpass', 0.1 + k * 0.07 + Math.random() * 0.05, 0.5);
  }
  // a contact that is not the listener's own: as loud as it is near
  function impactAt(x, y, lx, ly, power) {
    if (!A.on) return;
    const d = Math.hypot(x - lx, y - ly), k = 0.75 / (1 + (d / 9) ** 1.6), v = U.clamp(power / 25, 0.05, 1) * k;
    if (v < 0.02) return;
    blip(60 + Math.random() * 25, 0.15 + v * 0.2, 'sine', 0.5 * v, 0.45);
    noiseBurst(0.1 + v * 0.3, 800 + Math.random() * 400, 0.8, 0.45 * v, 'lowpass', 0, 0.6);
  }
  // the moments a grandstand gets up for
  function crowdRoar(k) { R.crowdUp = Math.max(R.crowdUp || 0, k); }
  // a stop: the guns on all four corners
  function pitGuns() { if (!A.on) return; for (let k = 0; k < 4; k++) noiseBurst(0.09, 2200, 2.5, 0.16, 'bandpass', 0.05 + k * 0.28, 0.3); }
  function light(n) { blip(n === 5 ? 520 : 440, 0.16, 'square', 0.05); }
  function go() { blip(880, 0.35, 'square', 0.06); }
  // a seamless-shift gearbox: the engine voice makes the ignition cut (up) or the rev-matching
  // blip (down); here only the dog rings engaging, a dull clunk through the chassis and the
  // driver's seat (louder on board)
  function shiftClack(dir) {
    R.shiftN = (R.shiftN || 0) + 1; R.shiftDir = dir || 1;
    const k = R.onboard ? 1 : 0.45;
    blip(dir < 0 ? 120 : 95, 0.05, 'sine', 0.14 * k, 0.6); noiseBurst(0.025, 2600, 2, 0.045 * k);
  }
  function chime(ok) { blip(ok ? 988 : 523, 0.12, 'sine', 0.08); setTimeout(() => blip(ok ? 1319 : 392, 0.18, 'sine', 0.07), 90); }

  // ---------- the race layer ----------
  const R = { engine: null, others: [], loops: null, scrape: 0, shiftT: 0, kerbT: 0, gravelT: 0, limT: 0, failed: false, pending: false };
  const N_OTHERS = 8;

  function loop(chain) {
    // a looping noise through a chain of filters into a gain (level 0 to start)
    const ctx = A.ctx, s = noiseSrc(chain.brown), g = ctx.createGain(); g.gain.value = 0;
    let n = s; const fs = [];
    for (const [type, f, q] of chain.f) { const b = ctx.createBiquadFilter(); b.type = type; b.frequency.value = f; b.Q.value = q || 0.7; n.connect(b); n = b; fs.push(b); }
    n.connect(g); g.connect(chain.world ? A.sfx : R.carBus || A.sfx); if (chain.verb) { const vg = ctx.createGain(); vg.gain.value = chain.verb; g.connect(vg); vg.connect(A.verbIn); }
    s.start();
    return { s, g, f: fs, end: n };
  }

  function startRace() {
    if (!A.on) return;
    stopRace();
    R.pending = true;
    A.workletReady.then(() => (A.engineMode === 'recorded' ? loadRecorded() : false)).then(rec => {
      if (!R.pending) return;
      R.pending = false;
      // (recorded engines: every voice starts on the first set and takes its car's own on the first update)
      const set0 = rec ? setOf(null) : null, voice = cheap => (rec ? recordedVoice(cheap, set0) : makeVoice(cheap));
      R.recorded = !!rec;
      // the player's car's own sounds (tyres, road, wind...) share one bus, so a camera away
      // from the car hears them at the right distance and side
      const ctx0 = A.ctx;
      R.carBus = ctx0.createGain(); R.carLp = ctx0.createBiquadFilter(); R.carLp.type = 'lowpass'; R.carLp.frequency.value = 16000;
      R.carPan = ctx0.createStereoPanner ? ctx0.createStereoPanner() : null;
      R.carBus.connect(R.carLp); if (R.carPan) { R.carLp.connect(R.carPan); R.carPan.connect(A.sfx); } else R.carLp.connect(A.sfx);
      R.engine = voice(false);
      // Reflections: the engine bounced back off the barrier on each side, delayed by the trip
      // there and back (2 x distance / 343 m/s), darker and quieter the further away the wall
      // (taps 0 and 1: the barriers; 2 and 3: the nearest grandstand, pit building or house front
      // on each side, a hard, bright slap: js/audio-space.js)
      R.refl = [0, 1, 2, 3].map(k => {
        const dl = ctx0.createDelay(0.5), f = ctx0.createBiquadFilter(), g = ctx0.createGain();
        const pn = ctx0.createStereoPanner ? ctx0.createStereoPanner() : null;
        f.type = 'lowpass'; f.frequency.value = 2800; g.gain.value = 0; dl.delayTime.value = 0.05;
        R.engine.out.connect(dl); dl.connect(f); f.connect(g);
        if (pn) { pn.pan.value = k % 2 ? 0.75 : -0.75; g.connect(pn); pn.connect(A.sfx); } else g.connect(A.sfx);
        return { dl, f, g };
      });
      // phones and tablets: fewer cars' engines on the audio thread, which a phone's CPU may not
      // keep up with (it would break up or fall silent); the two nearest still carry the race
      const mobile = F1.Game && F1.Game.mobile && F1.Game.mobile();
      for (let k = 0; k < (mobile ? Math.min(2, N_OTHERS) : N_OTHERS); k++) R.others.push(voice(true));
      R.loops = {
        squeal: loop({ f: [['bandpass', 1500, 4]] }),
        squeal2: loop({ f: [['bandpass', 2400, 5]] }),
        scrub: loop({ f: [['bandpass', 700, 1.2]] }),
        judder: loop({ brown: true, f: [['lowpass', 180, 1]] }),
        road: loop({ brown: true, f: [['lowpass', 300, 0.7]] }),
        // tyre on asphalt: the tread and the road texture (a band around 1 kHz) and the hum of the carcass
        tread: loop({ f: [['bandpass', 900, 0.8], ['lowpass', 2600, 0.7]] }),
        hum: loop({ brown: true, f: [['bandpass', 95, 1.4]] }),
        wind: loop({ f: [['lowpass', 700, 0.5]] }),
        buffet: loop({ brown: true, f: [['bandpass', 120, 0.8]] }),
        gravel: loop({ f: [['bandpass', 1600, 0.9]] }),
        grass: loop({ f: [['lowpass', 500, 0.7]] }),
        scrape: loop({ f: [['bandpass', 3200, 2], ['highpass', 1200, 0.7]], verb: 0.4 }),
        plank: loop({ f: [['bandpass', 4800, 3]] }),
        rain: loop({ world: true, f: [['highpass', 3000, 0.6]] }),
        spray: loop({ f: [['bandpass', 1100, 0.6]] }),
        crowd: loop({ world: true, brown: false, f: [['bandpass', 600, 0.4], ['lowpass', 1400, 0.6]], verb: 0.8 }),
      };
      // each turn of the wheels thumps a little through the rumble (a tyre is never perfectly round)
      const ctx = A.ctx, lfo = ctx.createOscillator(), dep = ctx.createGain();
      lfo.frequency.value = 1; dep.gain.value = 0; lfo.connect(dep); dep.connect(R.loops.hum.g.gain); lfo.start();
      R.wheelLfo = { lfo, dep };
    });
  }

  function stopRace() {
    R.pending = false;
    if (!A.ctx) return;
    stopVoice(R.engine); R.engine = null;
    R.others.forEach(stopVoice); R.others = [];
    if (R.loops) {
      const t = A.ctx.currentTime;
      for (const k in R.loops) { const l = R.loops[k]; tgt(l.g.gain, 0, t, 0.05); setTimeout(() => { try { l.s.stop(); l.g.disconnect(); } catch (x) { /* ignore */ } }, 300); }
      R.loops = null;
    }
    if (R.wheelLfo) { try { R.wheelLfo.lfo.stop(); R.wheelLfo.dep.disconnect(); } catch (x) { /* ignore */ } R.wheelLfo = null; }
    if (R.refl) { R.refl.forEach(r => { try { r.g.disconnect(); r.dl.disconnect(); } catch (x) { /* ignore */ } }); R.refl = null; }
    if (R.carBus) { const b = R.carBus; setTimeout(() => { try { b.disconnect(); } catch (x) { /* ignore */ } }, 300); R.carBus = null; }
    R.dist = new Map();
    R.failed = false;
  }

  let lastT = 0;
  // What the microphone at each camera does to the engine. In the driver's ears the low end is
  // full and the top dull. The small capsules on the car (T-cam, nose, sidepod) lose the bass
  // and the boom around 100 Hz. Off the car the seat and chassis no longer carry the low end, the
  // exhaust's presence comes up, and the open air adds its reverb. lp 0: set by distance instead.
  // air: send to the circuit's reverb; verb: send to the short room; level: to keep the loudness.
  const MIC = {
    cockpit: { level: 0.95, shelf: -3, shelfF: 240, boom: 0, eq: 1.5, eqF: 1800, lp: 9000, room: 0.14, verb: 1, air: 0 },
    helmet: { level: 0.95, shelf: -3, shelfF: 240, boom: 0, eq: 1.5, eqF: 1800, lp: 9000, room: 0.14, verb: 1, air: 0 },
    tcam: { level: 0.95, shelf: -13, shelfF: 340, boom: -10, eq: 1.5, eqF: 1800, lp: 15000, room: 0.14, verb: 1, air: 0 },
    nose: { level: 0.95, shelf: -13, shelfF: 340, boom: -10, eq: 1, eqF: 2200, lp: 0, room: 0.1, verb: 0.7, air: 0.35 },
    side: { level: 0.95, shelf: -13, shelfF: 340, boom: -10, eq: 1, eqF: 2200, lp: 0, room: 0.1, verb: 0.7, air: 0.35 },
    out: { level: 1, shelf: -6, shelfF: 260, boom: -3, eq: 2.5, eqF: 2400, lp: 0, room: 0.06, verb: 0.5, air: 0.85 },
  };
  const SRC_ME = { d: 0, dop: 1, lat: 0, fwd: 0 }, SRC_O = { d: 0, dop: 1, lat: 0, fwd: 0 }; // (src's answers, reused)
  // listener = the player's car; cam = the game camera ({ mode, ... })
  function updateRace(race, p, cam, paused) {
    if (!A.on || !R.engine || !R.loops) return;
    const t = A.ctx.currentTime, dt = Math.min(0.1, Math.max(0, t - lastT)); lastT = t;
    const L = R.loops;
    if (paused) {
      tgt(R.engine.out.gain, 0, t, 0.05);
      R.others.forEach(e => tgt(e.out.gain, 0, t, 0.05));
      for (const k in L) tgt(L[k].g.gain, 0, t, 0.05);
      if (R.wheelLfo) at(R.wheelLfo.dep.gain, 0, 0.05); restUnheard(t);
      return;
    }
    const mode = cam && cam.mode || 'chase', onboard = mode === 'cockpit' || mode === 'helmet' || mode === 'tcam';
    const v = p.speed || 0;
    const thr0 = p.throttleOut != null ? p.throttleOut : p.ctl.throttle;
    const dm = p.dm, dead = dm && dm.failed === 'ENGINE';
    if (dead && !R.failed) { R.failed = true; engineBlow(); }
    // pit limiter: the ignition cuts in and out against the speed limit
    let on = 1;
    if (p.limiter && p.u > p.limitSpeed - 1) { R.limT += dt; on = Math.sin(R.limT * 2 * Math.PI * 9) > -0.2 ? 1 : 0.15; }
    // the rev limiter: a manual driver hears it bounce
    else if (p.spec && p.rpm >= p.spec.rpmLimit - 30 && thr0 > 0.5) { R.limT += dt; on = Math.sin(R.limT * 2 * Math.PI * 30) > 0 ? 1 : 0.15; }
    R.onboard = onboard;
    // The listener: on board, the driver; outside, the camera itself, so a trackside camera hears
    // the car arrive, pass with the Doppler drop in pitch and fade away, and a chase camera hears
    // it just ahead. Each source's closing speed comes from how fast its distance to the
    // listener changes (camera and car motion both count); a camera cut resets it.
    const C3 = F1.R3 && F1.R3.camera;
    let lx = p.x, ly = p.y, fx = Math.cos(p.h), fy = Math.sin(p.h), rx = -fy, ry = fx;
    if (!onboard && C3) {
      // the camera's own axes (the sim's y is the scene's z): forward is -Z, right is +X
      lx = C3.position.x; ly = C3.position.z;
      const e = C3.matrixWorld.elements, l = Math.hypot(e[8], e[10]) || 1, lr = Math.hypot(e[0], e[2]) || 1;
      fx = -e[8] / l; fy = -e[10] / l; rx = e[0] / lr; ry = e[2] / lr;
    }
    if (R.lastMode !== mode) { R.dist = new Map(); R.lastMode = mode; }
    // (each source's distance kept per car (or 'me') and updated in place, the answer written into the
    // caller's object: a new record and a new answer per car a frame, and a 'c' + id name to find it by)
    const src = (key, sx, sy, out) => {
      const dx = sx - lx, dy = sy - ly, d = Math.max(0.5, Math.hypot(dx, dy)), D = R.dist || (R.dist = new Map());
      const prev = D.get(key);
      let vr = prev ? (d - prev.d) / Math.max(1e-3, dt) : 0;
      if (Math.abs(vr) > 160) vr = 0; // a cut or a teleport, not motion
      const vs = prev ? prev.v + (vr - prev.v) * Math.min(1, dt * 8) : 0;
      if (prev) { prev.d = d; prev.v = vs; } else D.set(key, { d, v: vs });
      out.d = d; out.dop = U.clamp(343 / (343 + vs), 0.7, 1.4); out.lat = (dx * rx + dy * ry) / d; out.fwd = (dx * fx + dy * fy) / d;
      return out;
    };
    const me = src('me', p.x, p.y, SRC_ME);
    if (F1.AudioSpace && race.track && (!R.space || R.space.tr !== race.track) && F1.Game && F1.Game.world && F1.Game.world.tr === race.track) {
      R.space = { tr: race.track, map: F1.AudioSpace.build(race.track, F1.Game.world) };
    }
    // --- the player's engine ---
    // the voicing fitted to a T-cam microphone recording (js/audio-engine-worklet.js), at every
    // camera; MIC above does the rest
    const view = 1, mic = MIC[mode] || MIC.out, airK = race.track && race.track.def && race.track.def.style === 'street' ? 1.4 : 1;
    const harv = (p.harvest || 0) * Math.min(1, v / 30);
    const dopMe = onboard ? 1 : +me.dop.toFixed(3);
    if (R.engine.rec) recRetune(R.engine, setOf(p));
    setVoice(R.engine, { rpm: dead ? Math.max(600, (p.rpm || 4000) * 0.2) : p.rpm, thr: dead ? 0 : thr0, speed: v, gear: p.gear, dop: dopMe, kers: p.deploy || 0, harv: +harv.toFixed(2), view, shift: R.shiftN || 0, shiftDir: R.shiftDir || 1, on: dead ? 0.05 : on, gain: 1 });
    // outside: the level falls past 10 m, the air takes the top end off, and the car sits where it is
    const far = onboard ? 1 : Math.min(1, Math.pow(10 / me.d, 1.25));
    const engLvl = mic.level * far;
    tgt(R.engine.out.gain, dead ? 0 : engLvl, t, 0.03);
    if (!R.engine.rec) { // (a recorded engine keeps its own tone: recTone)
      tgt(R.engine.eq.gain, mic.eq, t, 0.2);
      tgt(R.engine.eq.frequency, mic.eqF, t, 0.2);
      tgt(R.engine.shelf.gain, mic.shelf, t, 0.2);
      tgt(R.engine.boom.gain, mic.boom, t, 0.2);
      tgt(R.engine.shelf.frequency, mic.shelfF, t, 0.2);
    }
    tgt(R.engine.roomSend.gain, mic.room, t, 0.3);
    tgt(R.engine.verbSend.gain, mic.verb, t, 0.3);
    // the direct sound falls with distance faster than the reverb does
    tgt(R.engine.airSend.gain, mic.air * airK * Math.min(2.5, Math.pow(far, -0.6)), t, 0.2);
    const air = mic.lp || Math.max(1500, 15000 / (1 + me.d / 60)) * (me.fwd < -0.3 ? 0.75 : 1);
    tgt(R.engine.lp.frequency, air, t, 0.1);
    if (R.engine.pan) at(R.engine.pan.pan, onboard ? 0 : U.clamp(me.lat * 0.85, -1, 1), 0.05);
    if (R.carBus) {
      at(R.carBus.gain, onboard ? 1 : far, 0.05);
      at(R.carLp.frequency, onboard ? 16000 : air, 0.1);
      if (R.carPan) at(R.carPan.pan, onboard ? 0 : U.clamp(me.lat * 0.85, -1, 1), 0.05);
    }
    // reflections off the barriers either side of the car
    if (R.refl && race.track && p.loc && p.loc.i >= 0) {
      const tr = race.track, i = p.loc.i, dd = p.loc.d || 0;
      [Math.max(1, tr.barr[0][i] + dd), Math.max(1, tr.barr[1][i] - dd)].forEach((w, k) => {
        const r = R.refl[k];
        at(r.dl.delayTime, U.clamp(2 * w / 343, 0.004, 0.45), 0.08);
        at(r.g.gain, (onboard ? 0.16 : 0.11) * Math.exp(-w / 22) * far, 0.08);
        at(r.f.frequency, 3500 / (1 + w / 30), 0.1);
      });
      // the place: which rooms are heard here, and the slap off the nearest big face each side
      const sp = R.space && R.space.tr === tr ? R.space.map : null;
      if (sp) {
        const st = sp.street[i], se = sp.semi[i], fo = sp.forest[i], tn = sp.tunnel ? sp.tunnel[i] : 0, out = 1 - tn;
        if (A.space) {
          at(A.space.open.gain, Math.max(0.15, 1 - 0.7 * Math.max(st, se)) * (1 + 0.6 * fo) * out, 0.25);
          if (A.space.semi) at(A.space.semi.gain, 1.5 * se * out, 0.25);
          if (A.space.street) at(A.space.street.gain, 2.2 * st * out, 0.25);
          // (in the tunnel its own ring takes over, quickly: the mouth is a hard edge)
          if (A.space.tunnel) at(A.space.tunnel.gain, 2.8 * tn, 0.15);
        }
        // (in a street the open air's long tail gives way to the street's own ringing; in the tunnel, gone)
        at(A.airIn.gain, 0.14 * (1 - 0.6 * st) * (1 - 0.9 * tn), 0.3);
        [0, 1].forEach(s => {
          const r = R.refl[2 + s], D = sp.slapD[s][i], h = sp.slapH[s][i];
          const w = D > 0 ? Math.max(2, s ? D - dd : D + dd) : 0;
          if (!w || w > 75) { at(r.g.gain, 0, 0.15); return; }
          at(r.dl.delayTime, U.clamp(2 * w / 343, 0.004, 0.45), 0.08);
          at(r.g.gain, (onboard ? 0.24 : 0.17) * Math.min(1, h / 10) * Math.exp(-w / 40) * far, 0.1);
          at(r.f.frequency, 5000 / (1 + w / 50), 0.1);
        });
      }
    }
    // --- tyres ---
    const W = p.wheels || [];
    const lock = W.reduce((a, w) => Math.max(a, w.lock || 0), 0), spin = W.reduce((a, w) => Math.max(a, w.spin || 0), 0);
    const slideL = Math.max(0, (p.slipLat || 0) - 1.2) * 0.05, slip = slideL + (p.slipLong || 0) * 0.04;
    const tarmac = (p.surfMask & 0b100111) !== 0, wet = race.wet || 0;
    // how near the tyres are to their limit is what a driver hears, at any speed
    const sat = U.clamp((Math.max(p.satF || 0, p.satR || 0) - 0.85) * 0.9, 0, 0.45);
    const sq = tarmac ? U.clamp(Math.max(slip, sat), 0, 0.6) * (1 - 0.7 * wet) : 0;
    at(L.squeal.g.gain, sq, 0.04); at(L.squeal2.g.gain, sq * 0.6, 0.05);
    at(L.squeal.f[0].frequency, 1200 + Math.min(900, v * 7) + (Math.random() - 0.5) * 160, 0.05);
    // the front tyres scrubbing as they reach their peak: a low, dry rasp that starts a little before
    // the limit and grows past it, so a driver without force feedback hears the front going
    const push = U.clamp(((p.satF || 0) - 0.8) * 0.55, 0, 0.11) * Math.min(1, v / 15);
    at(L.scrub.g.gain, tarmac ? U.clamp(slip * 0.6 + spin * 0.06 + push, 0, 0.16) : 0, 0.05);
    at(L.judder.g.gain, lock * Math.min(1, v / 20) * 0.35, 0.03); // a locked tyre flat-spotting
    // --- road and surfaces ---
    const SURF = F1.SURF, gravel = (p.surfMask & (1 << SURF.GRAVEL)) ? 1 : 0, grass = (p.surfMask & (1 << SURF.GRASS)) ? 1 : 0;
    at(L.road.g.gain, Math.min(0.4, v / 210) * (onboard ? 1.3 : 0.7), 0.1);
    at(L.road.f[0].frequency, 120 + v * 3.2, 0.1);
    // rolling: tread noise grows a little faster than speed and brightens with it; on board the
    // tyres are an arm's length from the helmet
    const roll = tarmac ? Math.min(1, Math.pow(v / 85, 1.3)) * (1 - 0.5 * wet) : 0;
    at(L.tread.g.gain, roll * (onboard ? 0.135 : 0.063), 0.08);
    at(L.tread.f[0].frequency, 600 + v * 6, 0.1);
    at(L.hum.g.gain, Math.min(0.25, v / 280) * (onboard ? 1.4 : 0.6), 0.1);
    if (R.wheelLfo) { at(R.wheelLfo.lfo.frequency, Math.max(0.5, v / 2.262), 0.05); at(R.wheelLfo.dep.gain, Math.min(0.09, v / 900) * (onboard ? 1 : 0.4), 0.1); }
    // seams and patches in the asphalt: a tick and a thud through the stiff suspension now and then
    if (tarmac && v > 12) {
      R.seamT = (R.seamT == null ? 1 : R.seamT) - dt;
      if (R.seamT <= 0) {
        R.seamT = (18 + Math.random() * 60) / v;
        const k = Math.min(1, v / 70) * (onboard ? 1 : 0.35);
        blip(85 + Math.random() * 40, 0.045, 'sine', 0.07 * k, 0.6); noiseBurst(0.018, 1400 + Math.random() * 900, 1.2, 0.025 * k);
      }
    }
    // the DRS flap opening and closing: a pneumatic clack behind the driver
    if (p.drsOpen !== R.drs) { if (R.drs != null && v > 20) { noiseBurst(0.04, 1900, 1.5, (onboard ? 0.09 : 0.05)); blip(160, 0.05, 'triangle', onboard ? 0.06 : 0.03, 0.7); } R.drs = p.drsOpen; }
    at(L.gravel.g.gain, gravel * Math.min(0.45, v / 60) * (0.6 + 0.4 * Math.random()), 0.03);
    at(L.grass.g.gain, grass * Math.min(0.3, v / 80), 0.05);
    // kerbs: a thump each time a tyre crosses a kerb block (about 1 m apart)
    if (p.onKerb > 0 && v > 6) {
      R.kerbT -= dt;
      if (R.kerbT <= 0) { R.kerbT = Math.max(0.025, 1.0 / v); blip(70 + Math.random() * 15, 0.05, 'sine', Math.min(0.32, v / 160) * (onboard ? 1.2 : 0.8), 0.7); noiseBurst(0.03, 900, 1, Math.min(0.08, v / 600)); }
    }
    // --- air ---
    at(L.wind.g.gain, Math.min(0.16, v * v / 50000) * (onboard ? 1.3 : 0.75), 0.1);
    at(L.wind.f[0].frequency, 300 + v * 14, 0.1);
    at(L.buffet.g.gain, onboard ? Math.min(0.2, v * v / 70000) * (0.75 + 0.25 * Math.sin(t * 7.3)) : 0, 0.05);
    // --- contact: walls, the plank, a corner with no wheel ---
    R.scrape *= Math.pow(0.02, dt);
    if (p.rubT > 0) R.scrape = Math.max(R.scrape, Math.min(1, v / 40) * 0.3); // grinding along a barrier
    const wheelGone = dm && dm.wheelOff.some(x => x) ? 1 : 0;
    at(L.scrape.g.gain, Math.min(0.4, R.scrape * Math.min(1, v / 15) + wheelGone * Math.min(0.35, v / 30)), 0.03);
    at(L.plank.g.gain, Math.min(0.18, (p.bottoming || 0) * Math.min(1, v / 40) * 0.3), 0.02);
    // --- weather and the crowd ---
    const rain = race.rain || 0;
    at(L.rain.g.gain, rain * (onboard ? 0.16 : 0.1), 0.3);
    at(L.spray.g.gain, wet * Math.min(0.2, v / 250), 0.1);
    R.crowdUp = (R.crowdUp || 0) * Math.pow(0.25, dt);
    at(L.crowd.g.gain, 0.025 + 0.015 * Math.max(0, Math.sin(t * 0.13)) + 0.1 * R.crowdUp, 0.3);

    // --- the nearest cars ---
    // (each voice stays with its car while that car is among the nearest: a voice handed from car to
    // car as two of them swap places would jump in pitch and level, and a recorded one in sound)
    const near = race.cars.filter(c => c !== p && !c.retired).map(c => ({ c, d: Math.hypot(c.x - lx, c.y - ly) })).filter(n => n.d <= 400).sort((a, b) => a.d - b.d).slice(0, R.others.length);
    const dOf = new Map(near.map(n => [n.c, n.d]));
    R.others.forEach(e => { if (e.car && !dOf.has(e.car)) e.car = null; });
    for (const n of near) {
      if (R.others.some(e => e.car === n.c)) continue;
      const e = R.others.find(x => !x.car);
      if (e) { e.car = n.c; if (e.rec) recRetune(e, setOf(n.c)); }
    }
    R.others.forEach(e => {
      const c = e.car, n = c && { c, d: dOf.get(c) };
      if (!n) { tgt(e.out.gain, 0, t, 0.1); return; }
      const s0 = src(c, c.x, c.y, SRC_O), dop = s0.dop, lat = s0.lat, fwd = s0.fwd;
      const cdead = c.dm && c.dm.failed === 'ENGINE';
      setVoice(e, { rpm: cdead ? 700 : c.rpm, thr: cdead ? 0 : (c.throttleOut != null ? c.throttleOut : 0.5), speed: c.speed, gear: c.gear, dop: +dop.toFixed(3), kers: 0, view: 1, on: cdead ? 0 : 1, gain: 1 });
      // level falls with distance; the air takes the top end off far-away cars; behind is duller
      const lvl = 0.95 / (1 + (n.d / 9) ** 1.6); // (0.75 by the old voice, about 2 dB louder)
      at(e.out.gain, lvl, 0.06);
      at(e.lp.frequency, Math.max(900, 15000 / (1 + n.d / 25) * (fwd < 0 ? 0.7 : 1)), 0.08);
      if (e.pan) at(e.pan.pan, U.clamp(lat * 0.9, -1, 1), 0.06);
      at(e.airSend.gain, (onboard ? 0.3 : 0.7) * airK * Math.min(2.5, 1 + n.d / 40), 0.2);
    }); restUnheard(t);
  }

  // ---------- menu music: slow generative synth pad ----------
  const M = { nodes: null, step: 0, timer: null };
  const CHORDS = [[45, 52, 57, 60, 64], [41, 48, 53, 57, 60], [43, 50, 55, 59, 62], [40, 47, 52, 55, 59]];
  const mtof = n => 440 * Math.pow(2, (n - 69) / 12);
  function musicStart() {
    if (!A.on || M.timer) return;
    const ctx = A.ctx;
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 1200; lp.Q.value = 0.7;
    const dly = ctx.createDelay(1.2); dly.delayTime.value = 0.42;
    const fb = ctx.createGain(); fb.gain.value = 0.38;
    lp.connect(A.musicBus); lp.connect(dly); dly.connect(fb); fb.connect(dly); dly.connect(A.musicBus);
    M.nodes = { lp, dly, fb };
    const bar = () => {
      // (a stopped clock: chords scheduled now would all stack up on the moment it resumes)
      if (ctx.state !== 'running') return;
      const ch = CHORDS[M.step % CHORDS.length];
      const t = ctx.currentTime;
      ch.forEach((n, k) => {
        const o = ctx.createOscillator(), g = ctx.createGain();
        o.type = k === 0 ? 'triangle' : 'sawtooth';
        o.frequency.value = mtof(n) * (k === 0 ? 0.5 : 1);
        o.detune.value = (Math.random() - 0.5) * 12;
        const v = k === 0 ? 0.09 : 0.022;
        g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(v, t + 1.2);
        g.gain.setValueAtTime(v, t + 3.2); g.gain.exponentialRampToValueAtTime(0.0001, t + 4.6);
        o.connect(g); g.connect(lp); o.start(t); o.stop(t + 4.8);
      });
      for (let q = 0; q < 8; q++) {
        const n = ch[1 + (q * 3) % 4] + 12;
        const tt = t + q * 0.5;
        const o = ctx.createOscillator(), g = ctx.createGain();
        o.type = 'triangle'; o.frequency.value = mtof(n);
        g.gain.setValueAtTime(0.0001, tt); g.gain.exponentialRampToValueAtTime(0.035, tt + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, tt + 0.4);
        o.connect(g); g.connect(lp); o.start(tt); o.stop(tt + 0.45);
      }
      M.step++;
    };
    bar();
    M.timer = setInterval(bar, 4000);
  }
  function musicStop() {
    if (M.timer) { clearInterval(M.timer); M.timer = null; }
    if (M.nodes) { const n = M.nodes; setTimeout(() => { try { n.lp.disconnect(); n.dly.disconnect(); } catch (x) { /* ignore */ } }, 5000); M.nodes = null; }
  }

  function setVolumes(v) {
    Object.assign(A.vol, v);
    if (!A.ctx) return;
    A.master.gain.value = A.vol.master;
    A.sfx.gain.value = A.vol.sfx;
    A.musicBus.gain.value = A.vol.music * 0.5;
  }

  // Settings, Engine sound: 'synth' (the worklet voice) or 'recorded' (the car mods' recordings, one
  // set per power unit). A race already running swaps its sounds at once.
  function setEngineMode(mode) {
    const m = mode === 'recorded' ? 'recorded' : 'synth';
    if (A.engineMode === m) return;
    A.engineMode = m;
    if (m === 'recorded' && A.ctx) loadRecorded(); // (fetched ahead of the race)
    if (A.on && (R.loops || R.pending)) startRace();
  }
  A.engineMode = 'synth';

  F1.Audio = { setEngineMode, loadRecorded, impactAt, crowdRoar, pitGuns, A, init, ui, impact, crack, engineBlow, light, go, shiftClack, chime, startRace, stopRace, updateRace, musicStart, musicStop, setVolumes, blip, _race: R };
})(typeof window !== 'undefined' ? window : globalThis);
