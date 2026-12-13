// Force feedback over WebHID: any wheel base that speaks USB HID PID (the standard force feedback protocol behind
// DirectInput: MOZA, Simucube, VRS, Simagic, Cammus, Asetek, OpenFFBoard, PXN, Fanatec in PC mode where the browser
// shows its PID collection) and the classic Logitech protocol (G29, G27, G25, Driving Force GT, G923 for
// PlayStation). The Gamepad API cannot drive a motor, so the browser talks to the wheel directly: Chrome and Edge on
// desktop, from a secure page (https or localhost), after the player picks the wheel once (Settings > Wheel).
//
// What is played: the car's own steering column torque (js/car.js c.steerT, N m at the rim: the front tyres'
// aligning moment through pneumatic and mechanical trail, the scrub radius, the kingpin's weight centring, through
// the steering ratio and the power steering), sampled every physics step, then shaped here (strength, full-scale
// torque, minimum force for geared and belted wheels, a soft knee instead of a hard clip, optional smoothing), plus a
// soft lock at the end of the rotation, a speed-scaled damper and real-time vibrations (kerbs, grass and gravel,
// front lock and slides, ABS). A 2 ms clock plays the latest due sample; a writer keeps one report in flight at a
// time, drops stale values and repeats the last one every 200 ms so a lost write cannot leave the wheel pulling.
//
// The HID PID side reads every report's layout from the wheel's own descriptor (device.collections): no report ids
// or offsets are assumed. Two traps a wheel shows no sign of: Chrome on Windows hands back the effect-type and
// operation lists of a descriptor out of order (a request for a constant force then quietly makes a friction
// effect and the rim stays still), so on Windows they are put back in the PID standard's order; and some bases
// (MOZA) declare their one-bit flags with a 0..0 range, which taken literally could never be set.
// (Clean-room: written from a description of the techniques in LibreCorsa, AGPL, and the USB PID 1.0 spec; none
// of its code. Notes: side-session-notes librecorsa-ffb-notes.md.)
(function (G) {
  'use strict';
  const F1 = G.F1, U = F1.U;

  // ---------- state ----------
  const S = {
    dev: null, kind: '', name: '', ok: false, err: '', note: '',
    pid: null, lg: false,
    // writer
    want: 0, sent: null, lastSend: 0, busy: false, fails: 0,
    // playback
    q: [], qT: [], hold: 0, timer: 0, lastUpd: 0, t: 0, out: 0,
    // per-frame terms and effect levels
    frame: 0, kerb: 0, kerbHz: 40, rough: 0, slide: 0, abs: 0, noise: 0, phase: 0,
    lastN: -1, lp: 0, vel: 0, prevDeg: null, fzF: [0, 0], fzM: [0, 0],
    test: 0, peak: 0, clip: false, kmh: 0, inv: false, testF: null, keyV: '',
  };
  const hidOK = () => !!(typeof navigator !== 'undefined' && navigator.hid && navigator.hid.requestDevice);
  const WIN = typeof navigator !== 'undefined' && /Windows/.test(navigator.userAgent || '');
  const sleep = ms => new Promise(r => setTimeout(r, ms));

  // ---------- HID PID: the descriptor ----------
  const P = 0x0f0000, GD = 0x010000, ORD = 0x0a0000;
  const u = id => P | id;
  const PID_ORDER = [0x26, 0x27, 0x30, 0x31, 0x32, 0x33, 0x34, 0x40, 0x41, 0x42, 0x43, 0x28, 0x79, 0x7a, 0x7b, 0x8c, 0x8d, 0x8e, 0x97, 0x98, 0x99, 0x9a, 0x9b, 0x9c].map(u);
  // every report of a direction (outputReports / featureReports) by id, from the whole collection tree
  function gather(cols, key, into) {
    for (const c of cols || []) {
      for (const r of c[key] || []) {
        const prev = into.get(r.reportId), bits = (r.items || []).reduce((s, it) => s + it.reportSize * it.reportCount, 0);
        if (!prev || bits > prev.bits) into.set(r.reportId, { id: r.reportId, items: r.items || [], bits });
      }
      gather(c.children, key, into);
    }
    return into;
  }
  // a report's fields: { usage, off, bits, min, max, signed, sel (an array item's selectable usages) }
  function fieldsOf(rep) {
    const out = []; let off = 0;
    for (const it of rep.items) {
      const size = it.reportSize, n = it.reportCount;
      let us = it.isRange ? [] : (it.usages || []).slice();
      if (it.isRange) for (let x = it.usageMinimum; x <= it.usageMaximum && us.length < 512; x++) us.push(x);
      let min = it.logicalMinimum, max = it.logicalMaximum;
      if (max < min && min >= 0) max = Math.pow(2, size) - 1; // (an unsigned maximum read back sign-extended)
      if (min === 0 && max === 0) max = Math.pow(2, size) - 1; // (one-bit flags declared 0..0)
      if (it.isConstant) { off += size * n; continue; }
      if (it.isArray) {
        if (WIN) us.sort((a, b) => { const ia = PID_ORDER.indexOf(a), ib = PID_ORDER.indexOf(b); return (ia < 0 ? 1e6 + a : ia) - (ib < 0 ? 1e6 + b : ib); });
        for (let k = 0; k < n; k++) out.push({ usage: 0, sel: us, off: off + k * size, bits: size, min, max, signed: min < 0 });
      } else {
        for (let k = 0; k < n; k++) out.push({ usage: us.length ? us[Math.min(k, us.length - 1)] : 0, off: off + k * size, bits: size, min, max, signed: min < 0 });
      }
      off += size * n;
    }
    return { id: rep.id, fields: out, bytes: Math.ceil(off / 8) };
  }
  const has = (r, us) => r.fields.some(f => f.usage === us);
  const hasSel = (r, us) => r.fields.some(f => f.sel && f.sel.includes(us));
  const field = (r, us) => r.fields.find(f => f.usage === us);
  const selField = (r, us) => r.fields.find(f => f.sel && f.sel.includes(us));
  const selVal = (f, us) => f.min + f.sel.indexOf(us);
  function layout(dev) {
    const outs = [...gather(dev.collections, 'outputReports', new Map()).values()].map(fieldsOf);
    const feats = [...gather(dev.collections, 'featureReports', new Map()).values()].map(fieldsOf);
    const L = {
      effect: outs.find(r => hasSel(r, u(0x26))),
      constant: outs.filter(r => has(r, u(0x70)) && has(r, u(0x22)) && !has(r, u(0x6f)) && !has(r, u(0x71)) && !has(r, u(0x72))).sort((a, b) => a.fields.length - b.fields.length)[0],
      op: outs.find(r => hasSel(r, u(0x79)) && has(r, u(0x22))),
      ctl: outs.find(r => hasSel(r, u(0x97)) || has(r, u(0x97))),
      gain: outs.find(r => has(r, u(0x7e))),
      cond: outs.find(r => has(r, u(0x60)) && has(r, u(0x61))),
      free: outs.find(r => r.fields.length === 1 && r.fields[0].usage === u(0x22)),
      create: feats.find(r => hasSel(r, u(0x26))),
      load: feats.find(r => hasSel(r, u(0x8c))),
      pool: feats.find(r => has(r, u(0x80)) || has(r, u(0x83))),
    };
    L.score = (L.effect ? 4 : 0) + (L.create ? 2 : 0) + (L.load ? 2 : 0) + (L.ctl ? 2 : 0) + (L.gain ? 1 : 0) + (L.cond ? 1 : 0);
    L.usable = !!(L.constant && L.op && L.effect);
    return L;
  }
  function put(buf, f, v, raw) {
    let x = Math.round(raw ? v : U.clamp(v, f.min, f.max));
    if (x < 0) x += Math.pow(2, f.bits); // two's complement in the field's width
    for (let i = 0; i < f.bits; i++) { const p = f.off + i, b = p >> 3; if (b >= buf.length) break; if (Math.floor(x / Math.pow(2, i)) & 1) buf[b] |= 1 << (p & 7); else buf[b] &= ~(1 << (p & 7)); }
  }
  function get(view, f) {
    let x = 0;
    for (let i = 0; i < f.bits; i++) { const p = f.off + i, b = p >> 3; if (b < view.byteLength && (view.getUint8(b) >> (p & 7)) & 1) x += Math.pow(2, i); }
    if (f.signed && x >= Math.pow(2, f.bits - 1)) x -= Math.pow(2, f.bits);
    return x;
  }
  const mkBuf = r => new Uint8Array(r.bytes);
  // the force (-1 to 1) as the magnitude field's raw value
  function magRaw(f, x) {
    if (f.signed) return x >= 0 ? Math.round(x * f.max) : Math.round(x * -f.min);
    return Math.round((f.min + f.max) / 2 + x * (f.max - f.min) / 2);
  }
  async function out(r, fill) { const b = mkBuf(r); fill(b); await S.dev.sendReport(r.id, b); }
  async function devCtl(L, us) {
    if (!L.ctl) return;
    await out(L.ctl, b => { const sf = selField(L.ctl, us); if (sf) put(b, sf, selVal(sf, us)); else { const f = field(L.ctl, us); if (f) put(b, f, 1, true); } });
  }
  // a block for a new effect: the wheel allocates it (Create New Effect, then PID Block Load) or, without those, 1
  async function alloc(L, type) {
    if (!L.create || !L.load) return 1;
    await S.dev.sendFeatureReport(L.create.id, (() => { const b = mkBuf(L.create); const sf = selField(L.create, u(0x26)), tf = L.create.fields.find(f => f.sel && f.sel.includes(type)) || sf; if (tf) put(b, tf, selVal(tf, type)); const bc = field(L.create, u(0xac)); if (bc) put(b, bc, 0); return b; })());
    for (let tries = 0; tries < 4; tries++) {
      if (tries) await sleep(20);
      let v = await S.dev.receiveFeatureReport(L.load.id);
      // (Chrome hands a numbered feature report back with its id in front)
      if (L.load.id && v.byteLength > L.load.bytes && v.getUint8(0) === L.load.id) v = new DataView(v.buffer, v.byteOffset + 1, v.byteLength - 1);
      const bf = field(L.load, u(0x22)), sf = selField(L.load, u(0x8c));
      const blk = bf ? get(v, bf) : 0, st = sf ? sf.sel[get(v, sf) - sf.min] : u(0x8c);
      if (st === u(0x8d)) throw new Error('the wheel has no free effect memory');
      if (st === u(0x8e)) throw new Error('the wheel refused the effect');
      if (st === u(0x8c) && blk > 0) return blk;
      if (st === u(0x8c) && blk === 0 && bf && bf.min <= 0 && tries > 0) return 0;
    }
    return 1;
  }
  async function setEffect(L, blk, type) {
    const r = L.effect;
    await out(r, b => {
      let dir = 0, ord = 0;
      for (const f of r.fields) {
        if (f.sel) { if (f.sel.includes(type)) put(b, f, selVal(f, type)); continue; }
        const us = f.usage;
        if (us === u(0x22)) put(b, f, blk);
        else if (us === u(0x50)) put(b, f, f.bits >= 16 ? 0xffff : f.max, true); // duration: infinite
        else if (us === u(0x52)) put(b, f, f.max); // the effect's own gain: full
        else if (us === u(0x53)) put(b, f, 0, true); // no trigger button (written past a 1..n range on purpose)
        else if (us === u(0x55) || us === u(0x56)) put(b, f, 1, true); // axes / direction enable
        else if (us === u(0x57) && dir++ === 0) put(b, f, f.min + 0.25 * (f.max - f.min)); // direction 90 degrees: along X
        else if ((us & 0xffff0000) === ORD && (us & 0xffff) === 1 && ord++ === 0) put(b, f, f.min + 0.25 * (f.max - f.min));
        else if ((us & 0xffff0000) === GD && f.bits === 1) put(b, f, 0, true); // per-axis flags: none (the direction says X)
      }
    });
  }
  async function setConstant(L, blk, x) { await out(L.constant, b => { put(b, field(L.constant, u(0x22)), blk); put(b, field(L.constant, u(0x70)), magRaw(field(L.constant, u(0x70)), x), true); }); }
  async function opStart(L, blk) {
    await out(L.op, b => { put(b, field(L.op, u(0x22)), blk); const sf = selField(L.op, u(0x79)); put(b, sf, selVal(sf, u(0x79))); const lc = field(L.op, u(0x7c)); if (lc) put(b, lc, Math.min(255, lc.max)); });
  }
  async function pidSetup() {
    const L = layout(S.dev);
    if (!L.usable) throw new Error('no force feedback (HID PID) reports on this device');
    if (L.ctl) { await devCtl(L, u(0x9a)); await sleep(60); await devCtl(L, u(0x99)); await devCtl(L, u(0x97)); }
    if (L.pool) { try { await S.dev.receiveFeatureReport(L.pool.id); } catch (e) { /* optional */ } }
    if (L.gain) await out(L.gain, b => { const f = field(L.gain, u(0x7e)); put(b, f, f.max); });
    const blk = await alloc(L, u(0x26));
    await setEffect(L, blk, u(0x26));
    await setConstant(L, blk, 0);
    await opStart(L, blk);
    S.pid = { L, blk, magF: field(L.constant, u(0x70)) };
  }
  // the reports that stop everything, handed over at once (pagehide gives no later chance)
  function pidStopNow() {
    const p = S.pid; if (!p || !S.dev) return;
    try {
      const b = mkBuf(p.L.constant); put(b, field(p.L.constant, u(0x22)), p.blk); put(b, p.magF, magRaw(p.magF, 0), true); S.dev.sendReport(p.L.constant.id, b);
      if (p.L.ctl) { const c = mkBuf(p.L.ctl), sf = selField(p.L.ctl, u(0x99)); if (sf) put(c, sf, selVal(sf, u(0x99))); else { const f = field(p.L.ctl, u(0x99)); if (f) put(c, f, 1, true); } S.dev.sendReport(p.L.ctl.id, c); }
    } catch (e) { /* closing anyway */ }
  }

  // ---------- Logitech classic ----------
  const LG_IDS = ['c24f', 'c260', 'c29b', 'c299', 'c29a', 'c298', 'c294', 'c295', 'c29c', 'ca03', 'c266', 'c267'];
  const hex = n => n.toString(16).padStart(4, '0');
  const isLgClassic = d => d.vendorId === 0x046d && LG_IDS.includes(hex(d.productId));
  async function lgSetup() { S.lg = true; await S.dev.sendReport(0, new Uint8Array([0xf5, 0, 0, 0, 0, 0, 0])); } // (the driver's centring spring off)
  const lgRaw = x => Math.round(0x80 - U.clamp(x, -1, 1) * 127);

  // ---------- the writer: one report in flight, latest value wins ----------
  function rawOf(x) { return S.pid ? magRaw(S.pid.magF, x) : lgRaw(x); }
  function pump(urgent) {
    if (!S.dev || !S.ok || S.busy) return;
    const now = performance.now();
    const raw = rawOf(S.want), thr = S.pid ? Math.max(1, (S.pid.magF.max - S.pid.magF.min) / 1000) : 1;
    const zero = rawOf(0);
    const changed = S.sent === null || (Math.abs(raw - S.sent) >= thr) || (raw === zero && S.sent !== zero);
    if (!changed && now - S.lastSend < 200) return; // (otherwise a keepalive: a dropped write cannot leave it pulling)
    if (!urgent && now - S.lastSend < 2) return;
    S.busy = true; S.lastSend = now;
    const p = S.pid;
    let job;
    if (p) { const b = mkBuf(p.L.constant); put(b, field(p.L.constant, u(0x22)), p.blk); put(b, p.magF, raw, true); job = S.dev.sendReport(p.L.constant.id, b); }
    else job = S.dev.sendReport(0, new Uint8Array([0x11, 0x08, raw, 0x80, 0, 0, 0]));
    const to = setTimeout(() => { S.busy = false; }, 1000);
    // (a finished write sends the newest value at once: on a busy main thread the 2 ms clock runs late, and a zero
    // asked for while a write was in flight must still go out after the clock has stopped)
    job.then(() => { clearTimeout(to); S.busy = false; S.sent = raw; S.fails = 0; if (S.timer || rawOf(S.want) !== raw) pump(rawOf(S.want) === rawOf(0)); }, e => {
      clearTimeout(to); S.busy = false; S.sent = null;
      if (++S.fails >= 3) { S.err = String(e && e.message || e); S.ok = false; drop(); }
    });
  }
  function send(x, urgent) { S.want = U.clamp(x, -1, 1); pump(urgent); }

  // ---------- connect ----------
  function pick(list) {
    let best = null, bestScore = 0;
    for (const d of list) {
      let L = null; try { L = layout(d); } catch (e) { /* no layout */ }
      if (L && L.usable && L.score > bestScore) { best = { d, kind: 'pid' }; bestScore = L.score; }
    }
    if (best) return best;
    const lg = list.find(isLgClassic);
    return lg ? { d: lg, kind: 'lg' } : null;
  }
  const FILTERS = [{ usagePage: 0x01, usage: 0x04 }, { usagePage: 0x01, usage: 0x05 }, { usagePage: 0x01, usage: 0x08 }, { usagePage: 0x0f }, { vendorId: 0x046d }];
  async function open(choice) {
    const d = choice.d;
    if (!d.opened) await d.open();
    S.dev = d; S.kind = choice.kind; S.name = d.productName || 'wheel'; S.pid = null; S.lg = false; S.sent = null; S.fails = 0;
    if (choice.kind === 'pid') await pidSetup(); else await lgSetup();
    S.ok = true; S.err = ''; S.keyV = hex(d.vendorId) + ':' + hex(d.productId);
    try { localStorage.setItem('slip_ffb_dev', S.keyV); } catch (e) { /* private mode */ }
    return true;
  }
  async function trySetup(choice) {
    let last = null;
    for (let i = 0; i < 3; i++) {
      try { return await open(choice); } catch (e) { last = e; if (/no force feedback/.test(e.message)) break; await sleep(800); }
    }
    S.err = String(last && last.message || last); S.ok = false; S.dev = null; S.pid = null;
    return false;
  }
  // asks the player for the wheel (from a click: requestDevice must come before any await)
  async function connect() {
    if (typeof isSecureContext !== 'undefined' && !isSecureContext) { S.err = 'Force feedback needs a secure page (https)'; return false; }
    if (!hidOK()) { S.err = 'This browser cannot drive a wheel motor (use Chrome or Edge on a computer)'; return false; }
    const req = navigator.hid.requestDevice({ filters: FILTERS });
    try {
      const list = await req;
      if (!list || !list.length) { S.err = 'No wheel chosen'; return false; }
      const c = pick(list);
      if (!c) { S.err = 'That device has no force feedback the browser can drive'; return false; }
      await close();
      return await trySetup(c);
    } catch (e) { S.err = String(e && e.message || e); S.ok = false; return false; }
  }
  // a wheel allowed before reconnects by itself
  async function reconnect() {
    if (!hidOK() || S.dev) return;
    try {
      const list = await navigator.hid.getDevices();
      let want = ''; try { want = localStorage.getItem('slip_ffb_dev') || ''; } catch (e) { /* none */ }
      const mine = want ? list.filter(d => hex(d.vendorId) + ':' + hex(d.productId) === want) : list;
      const c = pick(mine.length ? mine : list);
      if (c) await trySetup(c);
    } catch (e) { /* not allowed yet */ }
  }
  function drop() { stopTimer(); S.dev = null; S.pid = null; S.lg = false; S.ok = false; }
  async function close() {
    if (!S.dev) return;
    try { send(0, true); await sleep(10); pidStopNow(); } catch (e) { /* gone */ }
    drop();
  }
  if (typeof navigator !== 'undefined' && navigator.hid) {
    navigator.hid.addEventListener('disconnect', e => { if (e.device === S.dev) { drop(); S.err = 'Wheel disconnected'; } });
    navigator.hid.addEventListener('connect', () => { if (!S.dev) setTimeout(reconnect, 1500); });
  }
  if (typeof window !== 'undefined') {
    window.addEventListener('pagehide', () => { stopTimer(); if (S.dev) { if (S.pid) pidStopNow(); else try { S.dev.sendReport(0, new Uint8Array([0x11, 0x08, 0x80, 0x80, 0, 0, 0])); } catch (e) { /* closing */ } } });
    document.addEventListener('visibilitychange', () => { if (document.hidden) idle(true); });
    window.addEventListener('blur', () => idle(true));
  }

  // ---------- shaping and playback ----------
  // p: the wheel's profile (js/wheel.js DEFAULTS): ffbK strength %, ffbTrack road torque %, ffbFull the column torque
  // (N m) that plays at full force, ffbMin minimum force %, ffbSmooth smoothing (ms), ffbDamp damper %, ffbKerb,
  // ffbOff, ffbSlip, ffbAbs effect strengths %, ffbLock soft lock on, ffbInv invert
  function shape(x, p) {
    const g = (p.ffbK / 100) * (p.ffbTrack / 50);
    let a = Math.abs(x * g);
    // minimum force: geared and belted wheels do nothing below a few per cent; eased in over the first 2 per cent
    const m = (p.ffbMin || 0) / 100 * U.clamp((S.kmh - 1) * 0.2, 0, 1);
    if (m > 0) { const t = Math.min(1, a / 0.02); a = m * t * t * (3 - 2 * t) + (1 - m) * a; }
    // a soft knee instead of a hard clip once the strength goes past 100 per cent
    // (it starts at full force at 100 per cent, at 70 per cent of full force from 150 per cent up)
    const K = g > 1 ? 1 - 0.3 * Math.min(1, (g - 1) / 0.5) : 1;
    if (a > K && K < 1) a = K + (1 - K) * Math.tanh((a - K) / (1 - K));
    else a = Math.min(1, a);
    return Math.sign(x) * a;
  }
  function vib(t) {
    // (real time, so the rates do not follow the frame rate)
    S.phase += 2 * Math.PI * S.kerbHz * Math.min(0.05, t - S.t); S.t = t;
    S.noise += ((Math.random() * 2 - 1) - S.noise) * 0.18;
    return 0.12 * S.kerb * Math.sin(S.phase)
      + 0.10 * S.abs * Math.sign(Math.sin(2 * Math.PI * 25 * t))
      + 0.08 * S.slide * Math.sin(2 * Math.PI * 27 * t)
      + 0.12 * S.rough * (0.65 * Math.sin(2 * Math.PI * 18 * t) + 0.35 * S.noise);
  }
  function tick() {
    const now = performance.now();
    if (now - S.lastUpd > 150) { idle(true); return; } // (a stalled game or hidden tab: let go)
    // the latest sample that is due
    while (S.q.length > 1 && S.qT[1] <= now) { S.q.shift(); S.qT.shift(); }
    if (S.q.length && S.qT[0] <= now) S.hold = S.q[0];
    let x = S.hold + S.frame + vib(now / 1000);
    if (S.test) x = S.testF(now);
    S.out = x = U.clamp(S.inv ? -x : x, -1, 1);
    send(x);
  }
  function startTimer() { if (!S.timer) S.timer = setInterval(tick, 2); }
  function stopTimer() { if (S.timer) { clearInterval(S.timer); S.timer = 0; } }
  // (the game calls this every frame outside a race: a running direction test is left alone unless forced)
  function idle(force) { if (S.test && !force && S.lastUpd > performance.now()) return; S.test = 0; stopTimer(); S.q.length = S.qT.length = 0; S.hold = S.frame = 0; S.lastN = -1; if (S.dev && S.ok) send(0, true); }

  // each frame, while driving: the new physics samples, the per-frame terms and the vibration levels
  function update(p, car, dt, r) {
    if (!S.dev || !S.ok) return;
    if (!p.ffb || !car) { idle(); return; }
    const now = performance.now();
    S.lastUpd = now; S.inv = !!p.ffbInv;
    S.kmh = car.speed * 3.6;
    const full = Math.max(1, p.ffbFull || 22);
    // the physics' samples since last frame (js/car.js ring c.ffbBuf, count c.ffbN), spread over this frame
    const buf = car.ffbBuf, n = car.ffbN || 0;
    const fresh = [];
    if (buf && S.lastN >= 0 && n > S.lastN) for (let i = Math.max(S.lastN + 1, n - buf.length + 1); i <= n; i++) fresh.push(buf[i % buf.length]);
    else fresh.push(car.steerT || 0);
    S.lastN = n;
    const tau = (p.ffbSmooth || 0) / 1000, span = Math.max(4, Math.min(50, dt * 1000));
    S.q.length = S.qT.length = 0;
    fresh.forEach((T, i) => {
      let x = shape(T / full, p);
      if (tau > 0) { S.lp += (x - S.lp) * (1 - Math.exp(-(span / fresh.length / 1000) / tau)); x = S.lp; } else S.lp = x;
      S.q.push(x); S.qT.push(now + span * i / fresh.length);
    });
    S.peak = Math.max(S.peak * Math.exp(-dt / 1.5), Math.abs(S.q[S.q.length - 1] || 0));
    S.clip = Math.abs(fresh[fresh.length - 1] || 0) / full * (p.ffbK / 100) * (p.ffbTrack / 50) > 1;
    // soft lock past the rotation the steering uses, and a damper that grows with speed (the wheels' gyroscopic
    // stiffness), stiffer moving into the lock
    let fr = 0;
    if (r && r.deg != null) {
      if (S.prevDeg != null && dt > 0) S.vel = U.expDamp(S.vel, (r.deg - S.prevDeg) / dt, 30, dt);
      S.prevDeg = r.deg;
      const over = Math.abs(r.deg) - r.lock;
      const inLock = p.ffbLock !== false && over > 0;
      if (inLock) fr -= Math.sign(r.deg) * Math.min(1, over / 12);
      const gyro = U.clamp((S.kmh - 10) / 180, 0, 1), d = (p.ffbDamp || 0) / 100;
      const base = d * 0.35 + 0.12 * gyro * Math.min(1, 1.5 * d) + (inLock && S.vel * r.deg > 0 ? 0.45 : 0);
      fr -= base * U.clamp(S.vel / 600, -1, 1);
    }
    S.frame = fr;
    // vibrations: kerb strikes from the front tyres' load (a fast load swing about its mean), grass and gravel,
    // the fronts past their peak or locked, ABS working
    const W = car.wheels, v = S.kmh;
    let hit = 0;
    for (let k = 0; k < 2; k++) {
      const fz = W[k].Fz || 0;
      S.fzM[k] += (fz - S.fzM[k]) * Math.min(1, dt / 0.08);
      hit = Math.max(hit, Math.abs(fz - S.fzM[k]) / Math.max(800, S.fzM[k]));
    }
    const kerbOn = car.onKerb && v > 15;
    S.kerb = kerbOn ? (p.ffbKerb / 100) * U.clamp(0.4 + hit * 2, 0, 1) : S.kerb * Math.exp(-dt / 0.05);
    S.kerbHz = U.clamp(12 + v / 4.5, 12, 70);
    const SF = F1.SURF || {}, offM = (1 << (SF.GRASS != null ? SF.GRASS : 30)) | (1 << (SF.GRAVEL != null ? SF.GRAVEL : 30));
    S.rough = (car.surfMask & offM) && v > 10 ? (p.ffbOff / 100) * Math.min(1, (v - 10) / 80) : 0;
    const prog = (x, a, b) => { if (x <= a) return 0; const t = Math.min(1, (x - a) / (b - a)), s = Math.min(1, t / 0.1); return 0.3 * s * s * (3 - 2 * s) + 0.7 * t * t; };
    const front = Math.max(prog(Math.max(W[0].use || 0, W[1].use || 0), 0.95, 1.5), Math.max(W[0].lock || 0, W[1].lock || 0));
    const rear = (car.ctl && car.ctl.throttle > 0.05) ? prog(Math.max(W[2].use || 0, W[3].use || 0), 1.0, 1.6) : 0;
    S.slide = v > 15 ? (p.ffbSlip != null ? p.ffbSlip : 50) / 50 * Math.max(front, rear) : 0;
    const absOn = car.assist && car.assist.abs && car.ctl && car.ctl.brake > 0.05 && v > 5 && Math.min(W[0].bmod, W[1].bmod, W[2].bmod, W[3].bmod) < 0.97;
    S.abs = absOn ? (p.ffbAbs != null ? p.ffbAbs : 30) / 100 : 0;
    startTimer();
    tick(); // (and one straight away, so every frame reaches the wheel however late the clock is)
  }
  // a pull right then left at a quarter force, so the player can check the direction (Settings > Wheel)
  function testDirection(p) {
    if (!S.dev || !S.ok) return false;
    const t0 = performance.now(); S.inv = !!(p && p.ffbInv);
    S.testF = now => {
      const x = (now - t0) / 1000, env = q => { const a = U.clamp(q / 0.2, 0, 1), b = U.clamp((1 - q) / 0.2, 0, 1); return a * a * (3 - 2 * a) * b * b * (3 - 2 * b); };
      if (x < 1) return 0.25 * env(x); if (x < 1.3) return 0; if (x < 2.3) return -0.25 * env(x - 1.3);
      S.test = 0; return 0;
    };
    S.test = 1; S.lastUpd = performance.now() + 2400; startTimer();
    return true;
  }
  // the Logitech range command (G25, G27, G29, DFGT)
  function setRange(deg) { if (S.dev && S.lg) S.dev.sendReport(0, new Uint8Array([0xf8, 0x81, deg & 0xff, (deg >> 8) & 0xff, 0, 0, 0])).catch(() => {}); }
  function status() { return S.ok && S.dev ? 'CONNECTED: ' + (S.kind === 'pid' ? 'HID PID ' : 'LOGITECH ') + S.name : S.err ? S.err : 'NOT CONNECTED'; }

  if (typeof navigator !== 'undefined') setTimeout(reconnect, 0);
  // (use: set up a device already in hand, for tests and the reconnect path)
  F1.FFB = { S, hidOK, connect, reconnect, close, update, idle, testDirection, setRange, status, layout, fieldsOf, put, get, magRaw, use: d => { const c = pick([d]); return c ? trySetup(c) : Promise.resolve(false); } };
})(typeof window !== 'undefined' ? window : globalThis);
