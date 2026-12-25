// Multiplayer inside the race simulation (docs/multiplayer.md).
// Every machine in a session steps the same race from the same settings, seed and car list. Each car has one owner:
// a player's machine owns that player's car, the host owns its own and every AI car. An owner simulates its cars in
// full and is the truth for them; every other machine only moves them here, from the compact states the owner sends.
// Nothing in this file runs in a race without a session: js/race.js asks for race.net first.
//
// A car owned elsewhere is shown at the race time of now, not in the past, so a car beside you is where it is. Its
// newest state is carried forward (Body.adv): speed and yaw rate held, the course following the yaw rate as tyres
// take up a turn, and from about a fifth of a second on it steers along the road and keeps to the speed plan. What
// a newer state shows to have been wrong is taken out by a damped spring on the difference (Body.step), with its
// speed and its acceleration limited to what a car could do. The place and the speed the car is drawn at are
// continuous whatever the network does: a new state changes only where the spring is heading.
(function simModule(G) {
  'use strict';
  (G.F1simMods = G.F1simMods || []).push(simModule);
  const F1 = G.F1, U = F1.U, Tracks = F1.Tracks;
  const HZ = 240, DT = 1 / HZ;
  const P = {
    vTau: 0.15,              // s, how long the course takes to take up the yaw rate
    roadT0: 0.18, roadT1: 0.35, // s of age, where steering along the road begins and how long it takes to be all of it
    planT0: 0.22, planT1: 0.35, // the same for the speed plan
    wLat: 12, wLong: 12, wHead: 12, // 1/s, the springs
    vLat: 2, vLatK: 3, vLatMax: 6,        // m/s sideways: at least, per metre of error, at most
    vLong: 4, vLongK: 3, vLongMax: 0.25,  // m/s lengthways: at least, per metre, at most (share of the speed, and 6 m/s)
    aLat: 30, aLong: 40,     // m/s2 (what a car's tyres can do)
    vHead: 0.5, vHeadK: 4, aHead: 16, // rad/s, per rad, rad/s2
    usL: 3.3, usK: 0.00048, usG: 0.5, usT: 0.2, usD: 0.05, // the yaw rate the steering leads to: v steer / (usL + usK v2), usG of the way there in usT s, the steering taken usD s on
    gLat: 46,                // m/s2, the most it is carried round a bend with
    stale: 0.35,             // s without a state: no contact with this car
    back: 1.5,               // s, how long the AI helps on after a player has the wheel back (see blend)
    lost: 2.5,               // s without a state: its owner is taken for gone (the host's AI takes the car over)
    kickTau: 0.35,           // s, how long the speed of a hit lasts in a car whose owner has not answered yet
    yieldV: 3, yieldK: 14, yieldA: 70, // m/s, 1/s, m/s2: how fast a car owned elsewhere gives way to one it overlaps (at most, per metre, how soon)
    wayMax: 1,               // m from its owner's truth beyond which a car is only on its way there: solid only where both places are on the same side of the other car
    airMax: 0.15,            // m of air as shown on this machine beyond which nobody is hit, whatever is said elsewhere
    hitV: 8, evenV: 6, evenN: 18, // m/s: the most one bump gives a car here (forgotten over partN steps, so that several in a row count as one), and the most it is put right by afterwards, over so many steps
    joinN: 48, restN: 12, partN: 120, // steps: hits this close are one bump; a bump is over after so many without a touch; a long rub is told in parts
    settle: 1,               // s from the last car home to the end of the race: what its player tells of it comes after the lap itself
    dimN: 480,               // steps after the AI had the wheel in which its hits are held against nobody
    ownN: 480,               // steps of the AI's driving a player still answers for who gave the wheel away himself (LetGo)
    offD: 0.5, offS: 2,      // m: unless the AI has brought the car so much nearer to the other one, sideways or along the road
    sameN: 72, caseN: 930, // steps: so far apart may the two owners' first touch of one hit be for the stewards, and so long can more be said of it (just under their four seconds)
    accN: 6,                 // steps the measured acceleration and course rate are taken over
  };

  // ---------- one car's state as bytes ----------
  const CAR_BYTES = 38, HEAD = 8, TAU = 2 * Math.PI;
  const F_PIT = 1, F_LIM = 2, F_OT = 4, F_X = 8, F_GHOST = 16, F_RET = 32, F_FIN = 64, F_INC = 128, F_SERVED = 256, F_HELD = 512, F_KERB = 1024, F_HARV = 2048;
  const clampI = (v, lo, hi) => (v > lo ? (v < hi ? Math.round(v) : hi) : v <= lo ? lo : 0); // (NaN gives 0)
  // o: byte offset; q: { a, w, tp } what the owner measured; returns the next offset
  function putCar(dv, o, c, q, L) {
    const b = c.brain, pit = b && b.pit;
    let f = 0;
    if (c.inPit) f |= F_PIT; if (c.limiter) f |= F_LIM; if (c.overtake) f |= F_OT; if (c.aeroX) f |= F_X; if (c.ghostT > 0) f |= F_GHOST;
    if (c.retired) f |= F_RET; if (c.finished) f |= F_FIN; if (c.incident) f |= F_INC; if (pit && pit.served) f |= F_SERVED; if (q.held) f |= F_HELD;
    if (c.onKerb) f |= F_KERB; if (c.harvest) f |= F_HARV;
    f |= (pit ? (pit.phase === 'approach' ? 1 : pit.phase === 'in' ? 2 : pit.phase === 'stop' ? 3 : 4) : 0) << 12;
    dv.setUint8(o, c.id); dv.setUint16(o + 1, f); dv.setUint8(o + 3, q.tp & 255);
    dv.setInt32(o + 4, clampI(c.x * 1000, -2e9, 2e9)); dv.setInt32(o + 8, clampI(c.y * 1000, -2e9, 2e9));
    dv.setUint16(o + 12, Math.round(((c.h % TAU) + TAU) % TAU / TAU * 65536) & 65535);
    dv.setInt16(o + 14, clampI(c.vx * 100, -32767, 32767)); dv.setInt16(o + 16, clampI(c.vy * 100, -32767, 32767));
    dv.setInt16(o + 18, clampI(c.r * 2000, -32767, 32767)); dv.setInt16(o + 20, clampI(q.a * 100, -32767, 32767)); dv.setInt16(o + 22, clampI(q.w * 2000, -32767, 32767));
    dv.setInt8(o + 24, clampI(c.steer * 200, -127, 127)); dv.setUint8(o + 25, clampI(c.ctl.throttle * 255, 0, 255)); dv.setUint8(o + 26, clampI(c.ctl.brake * 255, 0, 255));
    dv.setUint8(o + 27, clampI(c.rpm / 64, 0, 255)); dv.setInt8(o + 28, clampI(c.gear, -1, 12));
    const W = c.wheels; let sl = 0, sp = 0, lk = 0;
    for (let k = 0; k < 4; k++) { sl = Math.max(sl, W[k].slide || 0); sp = Math.max(sp, W[k].spin || 0); lk = Math.max(lk, W[k].lock || 0); }
    dv.setUint8(o + 29, clampI(Math.max(sl, sp, lk) * 63, 0, 63) | (lk > 0.2 && lk >= sl ? 64 : sp > 0.2 && sp >= sl ? 128 : 0));
    dv.setInt8(o + 30, clampI(c.zh * 500, -127, 127)); dv.setInt8(o + 31, clampI(c.pitch * 1000, -127, 127)); dv.setInt8(o + 32, clampI(c.roll * 1000, -127, 127));
    dv.setUint8(o + 33, clampI(c.soc * 255, 0, 255));
    dv.setInt16(o + 34, clampI(Math.round((c.dist - c.loc.s) / L), -2, 9999));
    dv.setInt8(o + 36, clampI(q.sd * 40, -127, 127)); // (how fast the steering is moving, rad/s)
    dv.setUint8(o + 37, 0); // (how many steps older than its packet: a state passed on by the host)
    return o + CAR_BYTES;
  }

  // ---------- a car owned by another machine ----------
  const VT_K = Math.exp(-DT / P.vTau), US_K = Math.exp(-DT / P.usT), KICKS = 24, NEAR = 5, _loc = { i: 0, s: 0, d: 0, along: 0 };
  class Body {
    constructor(c, tr) {
      this.c = c; this.tr = tr;
      this.t = -1; this.has = false; // the race step its newest state is from
      // the state as it came
      this.f = 0; this.tp = -1; this.px = 0.5; this.py = 0.5; this.ph = 0.5; this.pvx = 0.5; this.pvy = 0.5; this.pr = 0.5; this.pa = 0.5; this.pw = 0.5;
      this.steer = 0.5; this.thr = 0.5; this.brk = 0.5; this.rpm = 0.5; this.gear = 1; this.slip = 0.5; this.slipK = 0; this.zh = 0.5; this.pitch = 0.5; this.roll = 0.5; this.soc = 0.5; this.sd = 0.5; this.dr = 0.5;
      this.ps = 0.5; this.pdist = 0.5;
      // carried forward to now
      this.x = 0.5; this.y = 0.5; this.v = 0.5; this.v0 = 0.5; this.th = 0.5; this.h = 0.5; this.r = 0.5; this.dw = 0.5; this.age = 0.5; this.i = 0;
      // the car as shown, less that: place, speed, heading
      this.ex = 0.5; this.ey = 0.5; this.evx = 0.5; this.evy = 0.5; this.eh = 0.5; this.ehv = 0.5;
      this.ex = this.ey = this.evx = this.evy = this.eh = this.ehv = 0;
      // the hits it took here, by when (step), each until its owner's states show what came of it
      this.kt = new Int32Array(KICKS).fill(-1); this.kv = new Float64Array(KICKS * 3); this.kn = 0;
      this.kx = 0; this.ky = 0; this.kvx = 0; this.kvy = 0; this.kr = 0; this.kh = 0;
      this.back0 = 0; // the race step it was heard of again at, after its last silence
      this.apart = true; // (free of overlap since its states last ran dry: contact is on)
    }
    // the kick's place and speed at step n
    kicks(n) {
      let x = 0, y = 0, vx = 0, vy = 0, r = 0, h = 0;
      for (let k = 0; k < KICKS; k++) {
        const t = this.kt[k]; if (t < 0 || t <= this.t) continue;
        const e = Math.exp(-(n - t) * DT / P.kickTau), g = P.kickTau * (1 - e), q = k * 3;
        vx += this.kv[q] * e; vy += this.kv[q + 1] * e; r += this.kv[q + 2] * e; x += this.kv[q] * g; y += this.kv[q + 1] * g; h += this.kv[q + 2] * g;
      }
      this.kx = x; this.ky = y; this.kvx = vx; this.kvy = vy; this.kr = r; this.kh = h;
    }
    kick(n, dvx, dvy, dr) {
      let k = this.kn;
      // (rubbing hits every step: kept in slots of five steps)
      if (this.kt[k] < 0 || n - this.kt[k] > 5) { k = this.kn = (k + 1) % KICKS; this.kt[k] = n; this.kv[k * 3] = this.kv[k * 3 + 1] = this.kv[k * 3 + 2] = 0; }
      this.kv[k * 3] += dvx; this.kv[k * 3 + 1] += dvy; this.kv[k * 3 + 2] += dr;
    }
    // a state has come in (the p.. fields hold it): carry it forward to step n; the car as shown stays where it is
    take(n, stamp) {
      const tr = this.tr;
      this.kicks(n);
      const X = this.x + this.kx + this.ex, Y = this.y + this.ky + this.ey, VX = this.v * Math.cos(this.th) + this.kvx + this.evx, VY = this.v * Math.sin(this.th) + this.kvy + this.evy;
      const H = this.h + this.kh + this.eh, R = this.r + this.kr + this.ehv;
      this.t = stamp; this.has = true;
      this.x = this.px; this.y = this.py; this.v0 = this.v = Math.hypot(this.pvx, this.pvy);
      this.h = this.ph; this.r = this.pr;
      // (nearly standing, its course is where it points)
      const rev = Math.cos(this.ph) * this.pvx + Math.sin(this.ph) * this.pvy < 0;
      this.th = this.v > 2 ? Math.atan2(this.pvy, this.pvx) : this.ph + (rev ? Math.PI : 0);
      this.dw = this.v > 4 ? this.pw - this.pr : 0; this.age = 0;
      this.dr = this.v > 8 ? P.usG * (this.v * (this.steer + P.usD * this.sd) / (P.usL + P.usK * this.v * this.v) - this.pr) : 0;
      Tracks.locate(tr, this.px, this.py, this.i, _loc);
      this.i = _loc.i; this.ps = _loc.s; this.pdist = this.pk * tr.L + _loc.s;
      for (let k = Math.min(n - stamp, CARRY); k > 0; k--) this.adv(tr);
      // (from a machine whose clock is a little ahead: a few steps back instead)
      if (stamp > n) { const d = Math.min(stamp - n, 60) * DT; this.v = Math.max(0, this.v - this.pa * d); this.x -= this.pvx * d; this.y -= this.pvy * d; this.h -= this.pr * d; }
      this.kicks(n);
      return { X, Y, VX, VY, H, R };
    }
    // what is shown stays as it was across a new state
    rebase(o) {
      this.ex = o.X - this.x - this.kx; this.ey = o.Y - this.y - this.ky;
      this.evx = o.VX - this.v * Math.cos(this.th) - this.kvx; this.evy = o.VY - this.v * Math.sin(this.th) - this.kvy;
      this.eh = U.wrapAngle(o.H - this.h - this.kh); this.ehv = o.R - this.r - this.kr;
    }
    snap() { this.ex = this.ey = this.evx = this.evy = this.eh = this.ehv = 0; this.kt.fill(-1); this.kicks(0); }
    // the newest state one step further on
    adv(tr) {
      const tm = this.age + DT / 2;
      let w = this.r + this.dw, a = this.pa;
      this.dw *= VT_K;
      { const q = this.dr * (1 - US_K); this.r += q; this.dr -= q; }
      // (braking fades as the downforce goes)
      if (a < -8) { const k = this.v / Math.max(1, this.v0); a *= 0.3 + 0.7 * k * k; }
      if (tm > P.roadT0 && this.v > 6) {
        // it steers for the racing line ahead of it, from where it is across the road
        const g = Math.min(1, (tm - P.roadT0) / P.roadT1), N = tr.N, look = Math.max(12, this.v * 0.45);
        Tracks.locate(tr, this.x, this.y, this.i, _loc); this.i = _loc.i;
        const j = (this.i + Math.round(look / tr.ds)) % N, ln = tr.line ? tr.line.off : null, keep = ln ? (_loc.d - ln[this.i]) * Math.exp(-tm * 0.8) : _loc.d, off = (ln ? ln[j] : 0) + keep;
        const dx = tr.x[j] + tr.nx[j] * off - this.x, dy = tr.y[j] + tr.ny[j] * off - this.y, al = U.wrapAngle(Math.atan2(dy, dx) - this.th);
        const wr = Math.abs(al) < 1.2 ? 2 * this.v * Math.sin(al) / Math.hypot(dx, dy) : 0;
        w += (wr - w) * g; this.r += (wr - this.r) * g * 0.05; this.dw *= 1 - g * 0.05;
        // (and swings its nose to the way it is going)
        if (g >= 1) this.h += U.wrapAngle(this.th - this.h) * 0.01;
        const pr = this.c.brain && this.c.brain.prof;
        if (pr && tm > P.planT0) {
          const q = Math.min(1, (tm - P.planT0) / P.planT1), vp = pr[(this.i + Math.round(this.v * 0.05 / tr.ds)) % N] * 0.97;
          if (this.v > vp || a < 0) a += (U.clamp((vp - this.v) * 5, -45, 9) - a) * q; else a *= 1 - 0.3 * q;
        }
      }
      // (no more than tyres can hold)
      if (this.v > 6) w = U.clamp(w, -P.gLat / this.v, P.gLat / this.v);
      this.v = Math.max(0, this.v + a * DT); if (this.v > 115) this.v = 115;
      this.th += w * DT / 2; this.x += Math.cos(this.th) * this.v * DT; this.y += Math.sin(this.th) * this.v * DT; this.th += w * DT / 2;
      this.h += this.r * DT;
      this.age += DT;
    }
    // the car as shown, one step on (n: the race step now)
    step(n) {
      const tr = this.tr;
      this.adv(tr); this.kicks(n);
      const ch = Math.cos(this.th), sh = Math.sin(this.th);
      let el = this.ex * ch + this.ey * sh, ec = -this.ex * sh + this.ey * ch, vl = this.evx * ch + this.evy * sh, vc = -this.evx * sh + this.evy * ch;
      const ml = Math.min(P.vLong + P.vLongK * Math.abs(el), Math.max(6, this.v * P.vLongMax)), mc = Math.min(P.vLat + P.vLatK * Math.abs(ec), P.vLatMax);
      // toward the speed the spring asks for (within the limit), at no more than the acceleration's limit
      const go = (v, e, w, m, am) => { const want = U.clamp(v + (-2 * w * v - w * w * e) * DT, -m, m); return v + U.clamp(want - v, -am * DT, am * DT); };
      vl = go(vl, el, P.wLong, ml, P.aLong); vc = go(vc, ec, P.wLat, mc, P.aLat);
      if (vl < -this.v) vl = -this.v; // (it may slow to a stop to let its place come to it, never go back)
      el += vl * DT; ec += vc * DT;
      this.ex = el * ch - ec * sh; this.ey = el * sh + ec * ch; this.evx = vl * ch - vc * sh; this.evy = vl * sh + vc * ch;
      this.ehv = go(this.ehv, this.eh, P.wHead, P.vHead + P.vHeadK * Math.abs(this.eh), P.aHead); this.eh += this.ehv * DT;
    }
  }
  // a state's bytes into a body's p.. fields; false when they make no sense
  function getCar(dv, o, b) {
    b.f = dv.getUint16(o + 1); b.tpN = dv.getUint8(o + 3);
    b.px = dv.getInt32(o + 4) / 1000; b.py = dv.getInt32(o + 8) / 1000; b.ph = dv.getUint16(o + 12) / 65536 * TAU;
    b.pvx = dv.getInt16(o + 14) / 100; b.pvy = dv.getInt16(o + 16) / 100; b.pr = U.clamp(dv.getInt16(o + 18) / 2000, -8, 8);
    b.pa = U.clamp(dv.getInt16(o + 20) / 100, -80, 40); b.pw = U.clamp(dv.getInt16(o + 22) / 2000, -8, 8);
    b.steer = dv.getInt8(o + 24) / 200; b.thr = dv.getUint8(o + 25) / 255; b.brk = dv.getUint8(o + 26) / 255; b.rpm = dv.getUint8(o + 27) * 64; b.gear = U.clamp(dv.getInt8(o + 28), -1, 8);
    const s = dv.getUint8(o + 29); b.slip = (s & 63) / 63; b.slipK = s >> 6;
    b.zh = dv.getInt8(o + 30) / 500; b.pitch = dv.getInt8(o + 31) / 1000; b.roll = dv.getInt8(o + 32) / 1000; b.soc = dv.getUint8(o + 33) / 255;
    b.pk = dv.getInt16(o + 34); b.sd = dv.getInt8(o + 36) / 40;
    const v = Math.hypot(b.pvx, b.pvy); if (v > 115) { b.pvx *= 115 / v; b.pvy *= 115 / v; }
  }


  // ---------- the session's side of one race ----------
  // cfg.net, the same on every machine but for `me` (plain JSON, it goes to the race thread with the race's settings):
  //  me: this machine's number (0 the host), cars: [[team, driver], ...] the field in car order,
  //  who: { car: machine } the players' cars, names: { car: text }, grid: [car, ...] front to back, hold: s, the lights,
  //  wait: 1, the lights wait for the host's word
  const TEXT = {
    jump: 'JUMP START  +5 SEC PENALTY', limits: 'TRACK LIMITS  +5 SEC PENALTY', stop: 'MANDATORY STOP NOT SERVED  +30 SEC', sc: 'OVERTAKING UNDER SAFETY CAR  +5 SEC',
  };
  const PARTS = ['fwL', 'fwR', 'nose', 'sFL', 'sFR', 'sRL', 'sRR', 'podL', 'podR', 'floor', 'rw', 'gbox', 'wheel0', 'wheel1', 'wheel2', 'wheel3'];
  const FAILS = ['', 'ENGINE', 'GEARBOX', 'WHEEL'], LEGS = ['wait', 'out', 'lead', 'in'], SCST = ['none', 'pending', 'deployed', 'ending'];
  const num = (x, lo, hi) => typeof x === 'number' && x >= lo && x <= hi, int = (x, lo, hi) => Number.isInteger(x) && x >= lo && x <= hi;
  // events waiting to go out, at most: any, those passed on for others; and the host's word that always goes
  const EV_CAP = 400, FWD_CAP = 200, KEEP = new Set(['res', 'own', 'chq', 'was', 'pen', 'rul', 'lit']);
  const AHEAD = 6; // steps: a state further ahead of this race than this waits for its step
  const NEAR2 = 60 * 60; // m2: a car this near to a player's own is told of in every packet
  const WAIT = 6000; // steps: so far ahead of this race a state may be and waits for its step (this machine stood still, and makes up for it)
  const LIT = 96; // steps from the host's word to the first moment the lights may begin: by then it has reached everybody
  const GRID = 481; // the step before which no race's lights begin (2 s, js/race.js)
  const OLD = 960, CARRY = 360; // steps: a state older than this is of no use; and how far at most one is carried forward when it comes
  // What a message may look like, item by item: checked once, before anything is read from it (here and in js/net.js)
  const is = {
    any: () => true, int: (lo, hi) => x => int(x, lo, hi), num: (lo, hi) => x => num(x, lo, hi), bit: x => x === 0 || x === 1, bool: x => x === true || x === false, nil: x => x == null,
    one: (...v) => x => v.includes(x), text: (max, re) => x => typeof x === 'string' && x.length <= max && (!re || re.test(x)), or: (...f) => x => f.some(g => g(x)),
    list: (lo, hi, f) => x => { if (!Array.isArray(x) || x.length < lo || x.length > hi) return false; for (let i = 0; i < x.length; i++) if (!f(x[i])) return false; return true; },
    row: (...f) => x => { if (!Array.isArray(x) || x.length !== f.length) return false; for (let i = 0; i < f.length; i++) if (!f[i](x[i])) return false; return true; },
    obj: f => x => { if (!x || typeof x !== 'object' || Array.isArray(x)) return false; for (const k in f) if (!f[k](Object.prototype.hasOwnProperty.call(x, k) ? x[k] : undefined)) return false; return true; },
  };
  // (is this message one of the table's, and right in every item? T: { kind: row })
  const fits = (T, m) => Array.isArray(m) && typeof m[0] === 'string' && Object.prototype.hasOwnProperty.call(T, m[0]) && T[m[0]](m);
  const CAR = is.int(0, 19), STEP = is.int(0, 1e8), TIME = is.num(0, 1e6), SECS = is.num(0, 1e5), DENT = is.num(-200, 200);
  const EVENTS = {
    lap: is.row(is.any, CAR, is.int(1, 999), TIME, SECS, is.bit, SECS, SECS, SECS, is.num(0, 5)),
    car: is.row(is.any, CAR, is.text(1, /^[SMHIW]$/), is.int(0, 99), is.num(0, 999), is.int(0, 999), is.int(0, 65535), is.int(0, 15), is.int(0, 3), is.num(0, 1), is.list(4, 4, is.num(0, 300)), is.num(0, 300), is.text(24, /^[SMHIW]+$/), is.int(-9, 999), is.num(0, 60)),
    hit: is.row(is.any, CAR, DENT, DENT, DENT, DENT, DENT, DENT, DENT, DENT),
    imp: is.row(is.any, CAR, CAR, STEP, STEP, is.num(-2e4, 2e4), is.num(-2e4, 2e4), is.int(-1, 19)),
    was: is.row(is.any, CAR, is.int(0, 999), TIME, is.num(0, 1e6), is.num(-1, 1e6), is.list(3, 3, is.num(-1, 1e4)), is.int(0, 99), is.bit, TIME), best: is.row(is.any, CAR, is.num(0, 1e6), is.int(0, 999)),
    ret: is.row(is.any, CAR), pen: is.row(is.any, CAR, is.num(0, 999)), rul: is.row(is.any, CAR, CAR, is.int(-2, 19), is.num(0, 60)),
    chq: is.row(is.any, TIME), lit: is.row(is.any, STEP), own: is.row(is.any, CAR, is.int(0, 15)),
    flags: is.row(is.any, is.list(0, 20, is.row(CAR, is.num(0, 1e5), is.bit)), is.list(0, 20, CAR), is.int(0, 999)),
    res: is.row(is.any, is.list(1, 20, is.row(CAR, is.int(0, 999), is.num(-1, 1e6), is.num(0, 9999), is.num(-1, 1e6), is.int(0, 99), is.bit, is.int(0, 99)))),
  };

  // the field of a session, for create(): the roster's entries in car order, and which is this machine's own
  function field(net, roster) {
    const list = (net.cars || []).map(q => roster.find(r => r.team.idx === q[0] && r.di === q[1])).filter(Boolean);
    let mine = 0;
    for (const k in net.who) if (net.who[k] === net.me) mine = +k;
    return { list, mine: list[mine] };
  }

  // How a car was going when its player gave the wheel away himself (the menu, another window). Whoever does that just before a hit
  // must not get out of it that way: the car is still on the way he gave it, and for P.ownN steps of the AI's driving it stays his
  class LetGo {
    // m/s along and across the road, m/s2 along it, m from the middle
    constructor(along, across, gain, d) {
      this.v = Math.max(0, along);
      this.w = across;
      this.a = U.clamp(gain, -60, 20);
      this.d = d;
      // steps the AI has had it, and m driven since
      this.steps = 0;
      this.driven = 0;
      // m from where the car would have come by itself
      this.ahead = 0;
      this.aside = 0;
    }
    get over() { return this.steps > P.ownN; }
    step(v, d) {
      this.steps++;
      this.driven += v * DT;
      const t = this.steps * DT, moves = this.a < 0 ? Math.min(t, -this.v / this.a) : t; // (a braking car stands at last)
      this.ahead = this.driven - (this.v * moves + this.a * moves * moves / 2);
      this.aside = d - (this.d + this.w * t);
    }
    // has the AI brought it nearer to a car so many m along and across the road from it?
    led(along, across) { return this.aside * Math.sign(across) > P.offD || this.ahead * Math.sign(along) > P.offS; }
  }
  class Net {
    constructor(race, cfg) {
      const N = race.cars.length;
      this.race = race; this.me = cfg.me | 0; this.host = this.me === 0; this.n = 0;
      // (autoN: the last step the AI had the wheel at)
      this.hold = num(cfg.hold, 0.2, 5) ? cfg.hold : 1.5;
      this.lit = cfg.wait ? null : 0;
      this.auto = false;
      this.backT = 0;
      this.autoN = -1e9;
      this.letGo = null;
      this.gain = 0;
      this.lastV = 0;
      this.who = new Int8Array(N); // which machine owns each car
      this.humans = [];
      for (const k in cfg.who || {}) { const i = +k; if (race.cars[i]) { this.who[i] = cfg.who[k]; this.humans.push(race.cars[i]); race.cars[i].isPlayer = true; } }
      this.peers = [...new Set(Object.values(cfg.who || {}))].filter(m => m !== this.me); // (the machines this one may hear of)
      const names = cfg.names || {};
      for (const k in names) { const c = race.cars[k]; if (!c) continue; const t = cleanName(names[k]); if (t) { c.driver = Object.assign({}, c.driver, { first: '', last: t }); } }
      // (every player has a code of their own, never an AI driver's: the host has given them out, js/net.js)
      const used = new Set(), given = cfg.codes || {};
      for (const c of this.humans) { const g = given[c.id], code = isCode(g) && !used.has(g) ? g : codeFor(c.driver.last, used); used.add(code); c.driver = Object.assign({}, c.driver, { code }); }
      this.seat = Object.values(cfg.who || {}).includes(this.me); // (false: this machine only watches)
      this.body = race.cars.map((c, i) => (this.who[i] === this.me ? null : new Body(c, race.track)));
      // what this machine measures on its own cars: speed, course and steering some steps back, and jumps
      const H = this.H = P.accN + 1; this.hv = new Float64Array(N * H); this.hw = new Float64Array(N * H); this.hs = new Float64Array(N * H); this.lastX = new Float64Array(N); this.lastY = new Float64Array(N); this.tp = new Uint8Array(N);
      this.q = { a: 0, w: 0, sd: 0, tp: 0, held: false };
      this.rec = new Array(N).fill(''); this.recT = 0;
      this.ev = []; // events to send: [to (-1 everybody), message]
      this.rn = cfg.rn & 255; this.lastOut = -99; this.turn = 0;
      this.raw = new Uint8Array(N * CAR_BYTES); // (players' states as they came, for the host to pass on)
      this.hit = { own: null, slack: 0, dt: DT, test: false };
      this.penHost = new Float64Array(N); // (the part of each penalty the host gave)
      this.ruled = new Float64Array(N); this.accounts = new Map(); // (seconds a ruling has told of, still to come with 'pen'; the host: who told of which hit)
      this.penSent = new Float64Array(N); this.homeT = 0; this.lapAt = race.cars.map(() => []); this.replay = false; this.flagSig = ''; this.sent = 0; this.got = 0; this.bad = 0; this.contacts = 0;
      this.dents = new Float64Array(N).fill(6); this.dentN = new Float64Array(N); this.pkN = 0; this.pkOf = new Float64Array(N); this.threw = 0; this.thin = 0;
      this.dead = false; this.finN = 0; this.early = []; this.earlyAt = 0; this.taken = new Set(); this.books = new Map(); // (what each pair of cars has given each other: book)
      race.physLod = false;
      // (somebody who only watches: no car here is theirs, and nothing of a car goes out)
      this.eyes = !this.host && !Object.values(cfg.who || {}).includes(this.me);
      if (cfg.grid && cfg.grid.length === N) this.grid(cfg.grid);
      this.rules = cfg.rules && games ? games(this, cfg.rules) : null; // (games within the race, js/netrules.js)
      this.fair = cfg.fair && F1.NetFair && !this.eyes ? F1.NetFair.make(this, cfg.fair) : null; // (an open race among strangers: is what the others' cars do possible? js/netfair.js)
    }
    mine(c) { return this.who[c.id] === this.me; }
    grid(g) {
      const race = this.race, tr = race.track;
      g.forEach((id, k) => {
        const c = race.cars[id], p = tr.grid[k]; if (!c || !p) return;
        const [x, y, h] = Tracks.pointAt(tr, p.s, p.d);
        F1.Car.place(c, x, y, h); Tracks.locate(tr, x, y, -1, c.loc);
        c.prevS = c.loc.s; c.dist = -(tr.L - c.loc.s); c.gridPos = k + 1; c.brain.desired = c.loc.d; c.gridD = p.d; c.pos = k + 1;
      });
      race.order = race.cars.slice().sort((a, b) => a.pos - b.pos);
    }
    send(to, m) { if (this.ev.length < EV_CAP || KEEP.has(m[0])) this.ev.push([to, m]); }

    // ----- in the race's step -----
    // (states that waited are taken in before the step is counted, as if they had come between two steps: every car is moved on in
    // this step too, and counted first, it was a step too far on: 28 cm at 250 km/h)
    pre() {
      if (this.early.length) this.due();
      this.n++;
      this.hands();
      if (this.books.size) this.even();
      this.race.physLod = false;
      for (const b of this.body) if (b) {
        if (!b.over && !b.apart) b.apart = true;
        b.over = false;
      }
      if (this.rules) this.rules.pre();
    }
    // a car owned elsewhere: moved, and true; one of this machine's own: false
    move(c, dt) {
      const b = this.body[c.id]; if (!b) return false;
      if (b.has) {
        b.step(this.n);
        this.show(c, b);
        Tracks.locate(this.race.track, c.x, c.y, c.loc.i, c.loc);
        this.fence(c, b);
        F1.Car.follow(c, this.race.track, dt);
        this.times(c, b);
      } else F1.Car.follow(c, this.race.track, dt);
      if (c.dm && c.dm.soft && c.dm.soft.awake) { F1.Soft.step(c.dm.soft, dt); F1.Damage.update(this.race, c, false); }
      if (c.contactT > 0) c.contactT -= dt;
      // (in the pit lane or on the road, as js/race.js has it for a car of one's own: without it the AI drivers do not see
      // this car anywhere beside the pit wall)
      { const tr = this.race.track, po = tr.pit.off[c.loc.i]; c.inLane = !isNaN(po) && Math.abs(c.loc.d - po) < tr.pit.lane / 2 + 0.3 && Math.abs(c.loc.d) > tr.hwA[c.loc.i] + 0.8; }
      return true;
    }
    show(c, b) {
      c.x = b.x + b.kx + b.ex; c.y = b.y + b.ky + b.ey; c.h = U.wrapAngle(b.h + b.kh + b.eh); c.r = b.r + b.kr + b.ehv;
      // (its speed is its owner's, without the correction: contacts must not feel a correction as a push)
      c.vx = b.v * Math.cos(b.th) + b.kvx; c.vy = b.v * Math.sin(b.th) + b.kvy; c.speed = Math.hypot(c.vx, c.vy);
      const ch = Math.cos(c.h), sh = Math.sin(c.h); c.u = c.vx * ch + c.vy * sh; c.v = -c.vx * sh + c.vy * ch;
      const k = 1 - Math.exp(-DT * 14), f = b.f;
      c.steer += (b.steer - c.steer) * k; c.rpm += (b.rpm - c.rpm) * k * 1.5; c.gear = b.gear;
      c.ctl.throttle = b.thr; c.ctl.brake = b.brk; c.throttleOut = b.thr; c.ctl.steerDirect = b.steer;
      c.zh += (b.zh - c.zh) * k; c.pitch += (b.pitch - c.pitch) * k; c.roll += (b.roll - c.roll) * k; c.soc += (b.soc - c.soc) * k;
      const old = b.age > P.stale;
      c.ax += ((old ? 0 : b.pa) - c.ax) * k; c.ay += ((old ? 0 : b.v * b.pw) - c.ay) * k;
      c.inPit = !!(f & F_PIT); c.limiter = !!(f & F_LIM); c.overtake = c.drsOpen = !!(f & F_OT); c.aeroX = !!(f & F_X); c.harvest = f & F_HARV ? 1 : 0; c.deploy = c.harvest ? 0 : b.thr > 0.6 ? 0.8 : 0;
      c.xm = c.aeroX ? Math.min(1, c.xm + DT / 0.3) : Math.max(0, c.xm - DT / 0.3);
      c.ghostT = f & F_GHOST ? Math.max(c.ghostT, 0.1) : 0; c.incident = !!(f & F_INC);
      const ph = f >> 12 & 7, B = c.brain;
      if (!ph) { if (B.pit) B.pit = null; } else {
        const q = B.pit || (B.pit = { phase: 'approach', service: 2.6, served: false, serviceT: 0 }), was = q.phase;
        q.phase = ph === 1 ? 'approach' : ph === 2 ? 'in' : ph === 3 ? 'stop' : 'out'; q.served = !!(f & F_SERVED);
        if (q.phase === 'stop') { if (was !== 'stop') q.serviceT = q.service; q.serviceT = Math.max(0, q.serviceT - DT); }
      }
      const sl = old ? 0 : b.slip, W = c.wheels, om = c.u / c.spec.R;
      for (let i = 0; i < 4; i++) { const w = W[i]; w.omega = b.slipK === 1 && i < 2 ? om * (1 - sl) : b.slipK === 2 && i > 1 ? om * (1 + sl) : om; w.slide = b.slipK === 0 ? sl : sl * 0.3; w.lock = b.slipK === 1 && i < 2 ? sl : 0; w.spin = b.slipK === 2 && i > 1 ? sl : 0; }
    }
    // carried forward blind, it must not be shown in a wall its owner is not in
    fence(c, b) {
      const tr = this.race.track, i = c.loc.i, sd = c.loc.d > 0 ? 1 : 0, face = tr.barr && tr.barr[sd] ? tr.barr[sd][i] : 1e9, over = Math.abs(c.loc.d) + 0.95 - face;
      if (!(over > 0) || !(face > 2) || Math.abs(b.pd || 0) + 0.95 > face) return;
      const m = Math.min(over, 4 * DT) * (sd ? -1 : 1);
      b.ex += tr.nx[i] * m; b.ey += tr.ny[i] * m; c.x += tr.nx[i] * m; c.y += tr.ny[i] * m; c.loc.d += m;
    }
    // its laps and its times at the timing points (js/race.js timing does this for a car of one's own)
    times(c, b) {
      const race = this.race, L = race.track.L, prev = c.dist;
      const on = s => { const d = s - b.ps; return d > L / 2 ? d - L : d < -L / 2 ? d + L : d; };
      let d = on(c.loc.s);
      // (after a silence it is drawn far from where its owner has it and comes back in a straight line, past other stretches of
      // road. How far it has come, and with that the order, is its owner's word carried on, and the picture's to a few metres)
      if (b.ex * b.ex + b.ey * b.ey > NEAR * NEAR) { Tracks.locate(race.track, b.x + b.kx, b.y + b.ky, b.i, _loc); const e = on(_loc.s); d = e + U.clamp(d - e, -NEAR, NEAR); }
      c.dist = b.pdist + d; c.prevS = c.loc.s;
      if (!race.green) return;
      const k0 = Math.floor(prev / 25), k1 = Math.floor(c.dist / 25);
      if (k1 > k0 && c.dist > 0 && k1 - k0 < 60) for (let k = k0 + 1; k <= k1; k++) {
        if (!race.firstPass.has(k)) race.firstPass.set(k, race.time);
        c.passRec.set(k, race.time); if (c.passRec.size > 400) c.passRec.delete(c.passRec.keys().next().value);
        c.gapLeader = race.time - race.firstPass.get(k); c.lapsDown = 0;
      }
      if (c.dist > 0) { const lap = Math.floor(c.dist / L) + 1; if (lap > c.lap) { c.lap = lap; c.lapStart = lap === 1 ? race.startTime : race.time; } }
      if (c.speed > c.topSpeed) c.topSpeed = c.speed;
    }
    // ----- contact -----
    // Two cars of this machine: false (the race's own contact). Two of others: nothing here, their owners see to it.
    // One of each: this machine's car feels the hit in full, from where the other is shown and how fast its owner
    // says it goes; the other gives way here and now, and goes where its owner has it as soon as that is known.
    pair(A, B, collide) {
      const a = this.body[A.id], b = this.body[B.id];
      if (!a && !b) return false;
      if (a && b) return true;
      const own = a ? B : A, rem = a ? A : B, q = a || b, race = this.race, S = this.hit;
      if (!q.has || own.inPit || rem.inPit || rem.speed > 115) return true;
      const px = rem.x - own.x, py = rem.y - own.y; if (px * px + py * py > 64) return true;
      const x = rem.x, y = rem.y, B1 = this.book(own, rem), near = air(own, rem); if (near >= P.airMax) return true;
      // (shown in this car, but what its owner last said puts it well clear: it is on its way there, and this is no hit)
      // (drawn further off than wayMax, it is no hit either where the two do touch but on another side of this car: it slides
      // through it to get there. It is solid again once the two are free of each other, and what its owner's machine felt
      // meanwhile is nothing this car has touched)
      let clear = false, way = false;
      if (q.ex || q.ey) {
        rem.x = x - q.ex; rem.y = y - q.ey; clear = air(own, rem) > P.airMax; const tx = rem.x - own.x, ty = rem.y - own.y; rem.x = x; rem.y = y;
        way = q.ex * q.ex + q.ey * q.ey > P.wayMax * P.wayMax && (clear || !q.apart || px * tx + py * ty < 0.7 * Math.hypot(px, py) * Math.hypot(tx, ty));
      }
      if (!way) { const w = B1.near, l = w[w.length - 1]; if (l && l[1] >= this.n - 2) l[1] = this.n; else { w.push([this.n, this.n]); if (w.length > 12) w.shift(); } }
      if (near > 0) return true;
      if (clear || way) { q.over = true; if (way) q.apart = false; return true; }
      S.own = own; S.test = q.age > P.stale || !q.apart; S.slack = Math.min(0.2, 0.015 + q.age * 0.6);
      const vx = rem.vx, vy = rem.vy, r = rem.r, ox = own.vx, oy = own.vy, or = own.r;
      const pen = collide(race, A, B, S);
      if (pen > 0) { q.over = true; if (S.test) { q.apart = false; return true; } } else return true;
      // It gives way by its speed, not by its place, and that speed comes and goes no faster than a car's could: the
      // spring that holds it to its owner's truth (Body.step) is turned round for as long as the two are in each other.
      const dx = rem.x - x, dy = rem.y - y, dv = Math.hypot(rem.vx - vx, rem.vy - vy), l = Math.hypot(dx, dy); rem.x = x; rem.y = y;
      if (l > 1e-9) {
        const nx = dx / l, ny = dy / l, vn = q.evx * nx + q.evy * ny, want = Math.min(P.yieldV, pen * P.yieldK);
        if (vn < want) { const g = Math.min(want - vn, P.yieldA * DT); q.evx += g * nx; q.evy += g * ny; }
      }
      if (dv > 1e-6 || rem.r !== r) {
        q.kick(this.n, rem.vx - vx, rem.vy - vy, U.clamp(rem.r - r, -4, 4)); this.contacts++;
        const m = own.spec.mass + own.fuel, O = B1.open || (B1.open = {
          k0: this.n, k1: this.n, x: 0, y: 0, dim: this.dim(own, rem) || !this.known(rem) || q.ex * q.ex + q.ey * q.ey > P.wayMax * P.wayMax
        });
        let ax = own.vx - ox, ay = own.vy - oy; const f0 = Math.exp((B1.ut - this.n) / P.partN); B1.ux *= f0; B1.uy *= f0; B1.ut = this.n; const all = Math.hypot(B1.ux + ax, B1.uy + ay);
        if (all > P.hitV) { const f = Math.max(0, 1 - (all - P.hitV) / Math.max(1e-6, Math.hypot(ax, ay))); ax *= f; ay *= f; own.vx = ox + ax; own.vy = oy + ay; own.r = or + (own.r - or) * f; }
        O.k1 = this.n; O.x += ax * m; O.y += ay * m; B1.ux += ax; B1.uy += ay;
      }
      return true;
    }
    // ----- the two sides of a bump -----
    // Each machine works out a hit for its own car, at once, against the other as shown there; no two see quite the same,
    // so no two give quite the same. Each therefore keeps a book: what this pair of cars has given its own car (momentum,
    // N s), bump by bump, and tells the other machine when a bump is over. Both then go to the mean of the two, each its
    // own car, as a push spread over evenN steps. A bump only the other side felt is taken over whole, but only if the two
    // were within airMax of each other as shown here: from further off nobody is hit. Which bumps are one is told by their
    // times on the race's clock, which come out the same on both sides in whatever order they are heard of.
    book(own, rem) { const k = own.id * 32 + rem.id; let b = this.books.get(k); if (!b) this.books.set(k, b = { own, rem, open: null, list: [], near: [], push: [], ux: 0, uy: 0, ut: this.n }); return b; }
    even() {
      for (const b of this.books.values()) {
        const O = b.open;
        if (O && (this.n - O.k1 > P.restN || this.n - O.k0 >= P.partN)) { b.open = null; const m = ['imp', b.own.id, b.rem.id, O.k0, O.k1, Math.round(O.x), Math.round(O.y), this.blame(b, O)]; this.send(-1, m); if (this.host) this.account(b.own, b.rem, ...m.slice(3)); this.settle(b, true, O.k0, O.k1, O.x, O.y); }
        for (let i = 0; i < b.push.length; i++) { const p = b.push[i]; if (!b.own.inPit && !b.own.retired) { b.own.vx += p.x; b.own.vy += p.y; } if (--p.n <= 0) b.push.splice(i--, 1); }
      }
    }
    settle(b, mine, k0, k1, x, y) {
      const c = { k0, k1, ox: mine ? x : 0, oy: mine ? y : 0, tx: mine ? 0 : x, ty: mine ? 0 : y, no: mine ? 1 : 0, nt: mine ? 0 : 1, cx: 0, cy: 0 };
      for (let i = b.list.length - 1; i >= 0; i--) {
        const q = b.list[i]; if (q.k0 > c.k1 + P.joinN || q.k1 < c.k0 - P.joinN) continue;
        c.k0 = Math.min(c.k0, q.k0); c.k1 = Math.max(c.k1, q.k1); for (const k of ['ox', 'oy', 'tx', 'ty', 'no', 'nt', 'cx', 'cy']) c[k] += q[k]; b.list.splice(i, 1); i = b.list.length;
      }
      b.list.push(c); if (b.list.length > 20) b.list.shift();
      const m = b.own.spec.mass + b.own.fuel, h = c.no ? -0.5 : -1, part = Math.max(1, (c.k1 - c.k0) / P.partN); /* (two cars leaning on each other for seconds are one entry here, and many bumps: each has its own measure) */ let gx = c.nt ? h * (c.ox + c.tx) : 0, gy = c.nt ? h * (c.oy + c.ty) : 0; const all = Math.hypot(c.ox + gx, c.oy + gy) / m; if (c.nt && all > P.hitV * part) { const f = P.hitV * part / all; gx = (c.ox + gx) * f - c.ox; gy = (c.oy + gy) * f - c.oy; } /* (the two of them no more than one bump may give) */ const g = Math.hypot(gx, gy) / m; if (g > P.evenV * part) { gx *= P.evenV * part / g; gy *= P.evenV * part / g; }
      const dx = gx - c.cx, dy = gy - c.cy; c.cx = gx; c.cy = gy;
      if (Math.hypot(dx, dy) > 10 && b.push.length < 40) b.push.push({ x: dx / m / P.evenN, y: dy / m / P.evenN, n: P.evenN });
    }
    // another machine's side of a bump with a car of this one
    told(m) {
      const own = this.race.cars[m[2]], b = own && !this.body[own.id] && this.books.get(own.id * 32 + m[1]); if (!b) return;
      if (b.near.some(w => w[0] <= m[4] + P.joinN && w[1] >= m[3] - P.joinN)) this.settle(b, false, m[3], m[4], m[5], m[6]);
    }
    // Did the AI have the wheel of this machine's own car just now (a menu, a page nobody looks at, time to make up)? Then its
    // hits are held against nobody. o: the car it hit, for a player who opened the menu just before (LetGo)
    dim(c, o) {
      if (c !== this.race.player || this.who[c.id] !== this.me) return false;
      if (this.n - this.autoN < P.dimN) return true;
      if (!this.letGo) return false;
      return !o || this.letGo.led(this.gap(c, o), o.loc.d - c.loc.d);
    }
    // m along the road from c to o
    gap(c, o) {
      const L = this.race.track.L;
      return ((o.loc.s - c.loc.s) % L + L * 1.5) % L - L / 2;
    }
    // m/s
    along(c) {
      const T = this.race.track, i = c.loc.i;
      return c.vx * T.tx[i] + c.vy * T.ty[i];
    }
    across(c) {
      const T = this.race.track, i = c.loc.i;
      return c.vx * T.nx[i] + c.vy * T.ny[i];
    }
    release(own) {
      const c = this.race.player;
      if (!own) this.letGo = null;
      // (again while the AI still helps from the last time: that goes on, or a second click would make a new start of it)
      else if (!(this.backT > 0 && this.letGo)) this.letGo = new LetGo(this.along(c), this.across(c), this.gain, c.loc.d);
    }
    // every step: who drives this machine's car
    hands() {
      const c = this.race.player;
      if (!c) return;
      const v = this.along(c), G = this.letGo;
      if (!this.auto && !(this.backT > 0)) {
        this.letGo = null;
        this.gain += ((v - this.lastV) / DT - this.gain) * 0.1;
        this.lastV = v;
        return;
      }
      if (G && this.auto && !G.over) G.step(v, c.loc.d);
      if (!G || G.over) this.autoN = this.n;
    }
    // Whose fault a hit was, as this machine saw it (js/stewards.js view): the car's number, or -1. -1 as well when nobody can
    // tell from here: the AI had the wheel, or the other car was not where its owner has it
    blame(b, O) {
      if (!this.race.cfg.collisions || this.race.cfg.collisions === 'off') return -1;
      const c = F1.Stewards.view(this.race, b.own, b.rem, Math.hypot(O.x, O.y) / (b.own.spec.mass + b.own.fuel) * 2 / 1.15, this.race.time - (this.n - O.k0) * DT);
      return O.dim || !c ? -1 : c.id;
    }
    // The host, for the stewards (js/stewards.js): nobody is punished on one machine's word. A hit is a matter only once the
    // owners of both cars have told of it, for the same moment. How hard it was is the mean of the two, as in settle, but no
    // more than twice what the smaller one says, so that nobody can talk a touch up into a crash. After the ruling neither
    // can bring it up again. What each owner says of its own car's speed is made into the speed the two came together at, as
    // in a race alone (two equal cars, js/race.js carCollide)
    account(own, rem, k0, k1, x, y, seen) {
      if (own === rem || !this.race.cfg.collisions || this.race.cfg.collisions === 'off') return;
      const side = own.id < rem.id ? 0 : 1, key = Math.min(own.id, rem.id) * 32 + Math.max(own.id, rem.id), v = Math.hypot(x, y) / (own.spec.mass + own.fuel) * 2 / 1.15;
      let L = this.accounts.get(key); if (!L) this.accounts.set(key, L = []);
      let g = L.find(q => q.k0 <= k1 + P.joinN && q.k1 >= k0 - P.joinN && k0 - q.k0 < P.caseN);
      if (!g) { L.push(g = { k0, k1, from: [-1, -1], v: [0, 0], seen: [-1, -1], t: -1 }); if (L.length > 20) L.shift(); }
      g.k0 = Math.min(g.k0, k0); g.k1 = Math.max(g.k1, k1); if (!g.v[side] || g.v[side] < 2.5 && v >= 2 * g.v[side]) g.seen[side] = seen; g.v[side] = Math.max(g.v[side], v); if (g.from[side] < 0 || k0 < g.from[side]) g.from[side] = k0;
      const [f0, f1] = g.from; if (f0 < 0 || f1 < 0 || Math.abs(f0 - f1) > P.sameN) return;
      if (g.t < 0) g.t = this.n; else if (this.n - g.t > P.caseN) return;
      const [v0, v1] = g.v, p = Math.min((v0 + v1) / 2, 2 * v0, 2 * v1), at = this.race.time - (this.n - Math.max(f0, f1)) * DT;
      const by = s => this.race.cars[g.seen[s]] || null;
      F1.Stewards.report(this.race, own, rem, this.who[own.id], p, at, by(side)); F1.Stewards.report(this.race, rem, own, this.who[rem.id], p, at, by(1 - side));
    }
    // (js/stewards.js has ruled: told to everybody. The seconds go with 'pen', which is sent after it)
    ruling(x, open) { if (this.host && !this.replay) this.send(-1, ['rul', x.a.id, x.b.id, open ? -2 : x.fault ? x.fault.id : -1, open ? 0 : U.clamp(+x.sec || 0, 0, 60)]); }
    // a hit that damaged a car of this machine (js/damage.js impact, in the car's own frame): the others show it too
    onImpact(c, a) {
      if (this.replay || this.body[c.id] || !(a[4] > 2.5)) return;
      this.send(-1, ['hit', c.id].concat(a.map(v => +(v || 0).toFixed(2))));
    }

    // ----- after the race's step -----
    post() {
      const race = this.race, H = this.H, h = this.n % H;
      for (let i = 0; i < race.cars.length; i++) {
        if (this.body[i]) continue;
        const c = race.cars[i], k = i * H + h, dx = c.x - this.lastX[i], dy = c.y - this.lastY[i];
        // (put somewhere else, by a reset or into a garage: told, so that nobody draws it sliding there)
        if (this.n > 1 && dx * dx + dy * dy > (c.speed * DT * 2 + 1) ** 2) this.tp[i]++;
        this.lastX[i] = c.x; this.lastY[i] = c.y;
        this.hv[k] = c.speed; this.hw[k] = c.speed > 3 ? Math.atan2(c.vy, c.vx) : NaN; this.hs[k] = c.steer;
      }
      this.recT -= DT; if (this.recT <= 0) { this.recT = 0.25; this.records(); }
      if (this.rules) this.rules.post();
      if (race.events.length) this.watch();
      if (race.finishOrder.length !== this.finN) { race.finishOrder.sort(F1.Race.ahead); this.finN = race.finishOrder.length; }
      if (!this.host) return;
      const F = race.flags;
      if (F) { const sig = F.yellow.map(y => y.car + ':' + (y.dbl ? 1 : 0) + ':' + Math.round(y.s / 5)).join() + '|' + F.blue.join() + '|' + F.restartLap; if (sig !== this.flagSig) { this.flagSig = sig; this.send(-1, this.flagMsg()); } }
      if (race.chequered && !race.done) {
        // over when everybody is home; the last players get a minute and a half after the winner, and once the
        // players are done the AI's places are worked out as in a race alone. (P.settle: the 30 s for a stop that was
        // not made came too late for the result otherwise, and not every machine had them)
        const all = race.cars.every(c => c.finished || c.retired), hum = this.humans.every(c => c.finished || c.retired), t = race.time - race.chequerT;
        this.homeT = hum ? this.homeT + DT : 0;
        if (all && t > 1.5 && this.homeT > P.settle || this.homeT > 6 || t > 90) this.end();
      } else if (!race.done && race.green && race.cars.every(c => c.finished || c.retired)) this.end();
    }
    // (the race's own finish is not used in a session: js/race.js step)
    flagMsg() { const F = this.race.flags; return ['flags', F.yellow.slice(0, 20).map(y => [y.car, +y.s.toFixed(1), y.dbl ? 1 : 0]), F.blue.slice(0, 20), F.restartLap | 0]; }
    end() { const race = this.race, had = race.cars.map(c => c.lapTimes.length); if (race.done) return; F1.Race.classifyRest(race); race.cars.forEach((c, i) => this.rest(c, had[i])); this.score(); this.results(); }
    // the laps a car still had to drive when the race was closed: together the time it was given for them, on every machine the same
    rest(c, had) {
      const L = c.lapTimes, n = L.length - had, t = n > 0 && c.finished ? Math.round((c.finishTime - L.slice(0, had).reduce((a, l) => a + l.t, 0)) / n * 1e3) / 1e3 : 0;
      if (t > 0) for (let i = had; i < L.length; i++) L[i].t = t;
    }
    // points by place, for those who came home (one more for the fastest lap is not given here)
    score() { this.race.result.forEach((c, k) => { c.points = c.finished && !c.retired ? F1.Data.POINTS[k] || 0 : 0; }); }
    results() {
      this.send(-1, this.resMsg());
    }
    resMsg() {
      return ['res', this.race.result.map(c => [c.id, c.lapTimes.length, c.finished ? +c.finishTime.toFixed(4) : -1, c.penalty, c.bestLap == null ? -1 : +c.bestLap.toFixed(3), c.pitStops, c.retired ? 1 : 0, c.points || 0])];
    }
    // the race's own messages about this machine's cars: what the others need of them goes out
    watch() {
      const race = this.race;
      for (const e of race.events) {
        if (e.net || !e.type) continue; e.net = 1;
        const c = e.car; if (!c || this.body[c.id]) continue;
        if (e.type === 'lap') { const l = c.lapTimes[c.lapTimes.length - 1]; if (l) this.send(-1, ['lap', c.id, c.lapTimes.length, +c.lapStart.toFixed(4), +l.t.toFixed(4), l.valid ? 1 : 0].concat(l.secs.map(v => +(v || 0).toFixed(4)), c.lineOver || 0)); }
        else if (e.type === 'penalty') this.records(c);
        else if (e.type === 'retire') this.send(-1, ['ret', c.id]);
        else if (e.type === 'pitdone') this.records(c);
        else if (e.type === 'chequered') { if (this.host) this.send(-1, ['chq', +race.chequerT.toFixed(4)]); this.sweep(); }
      }
    }
    // what changes rarely about each of its cars, sent whole when any of it changes
    record(c) {
      const dm = c.dm, off = dm ? PARTS.reduce((m, k, i) => m | (dm.off[k] ? 1 << i : 0), 0) : 0, pun = dm ? dm.puncture.reduce((m, v, i) => m | (v ? 1 << i : 0), 0) : 0;
      return ['car', c.id, c.compound.id, c.pitStops, c.penalty - this.penHost[c.id], c.warnings, off, pun, dm ? FAILS.indexOf(dm.failed || '') : 0, +(c.wingDmg || 0).toFixed(2),
        c.wheels.map(w => Math.round(w.wear * 50) * 2), Math.round(c.fuel), c.tyreHist.join('').slice(0, 24), c.lastPitLap, c.brain && c.brain.pit ? +(+c.brain.pit.service || 2.6).toFixed(2) : 2.6];
    }
    records(only) {
      for (const c of this.race.cars) {
        if (this.body[c.id] || (only && c !== only)) continue;
        const m = this.record(c), s = JSON.stringify(m);
        if (s !== this.rec[c.id]) { this.rec[c.id] = s; this.send(-1, m); }
      }
      if (this.host) for (const c of this.humans) if (this.penHost[c.id] !== this.penSent[c.id]) { this.penSent[c.id] = this.penHost[c.id]; this.send(-1, ['pen', c.id, this.penHost[c.id]]); }
    }
    // the host's penalties on a player's car
    // is it known where this car has been in the last second? Not if its owner was silent: then it was carried on by guesswork,
    // and may have been put before or behind another car without anybody having passed
    known(c) { const b = this.body[c.id]; return !b || b.has && b.age < P.stale && this.n - b.back0 > HZ; }
    penalty(c, secs) { this.penHost[c.id] += secs; }

    // ----- what comes in -----
    // from the page (js/net.js): m.s a packet of states, m.e an event (both m.from a machine), m.auto the AI at this
    // machine's wheel or not, m.drop a machine that has gone
    mail(m) {
      // (whatever goes wrong with what another player sent stays with that message: the race goes on)
      try { if (m.s) this.states(m.from, m.s); if (m.e) this.hear(m.from, m.e); } catch (e) { this.bad++; if (++this.threw < 6) console.warn('net: a message could not be used', e); }
      if (m.auto != null) this.wheel(m.auto, m.own);
      if (m.drop != null) this.drop(m.drop);
      if (m.join != null) this.join(m.join);
      if (m.lit && this.host && this.lit == null) {
        this.lit = Math.max(this.n + LIT, GRID);
        this.send(-1, ['lit', this.lit]);
      }
      if (m.grid && !this.race.time && m.grid.length === this.race.cars.length) this.grid(m.grid); // (somebody has to start from the back after all, js/net.js behind)
    }
    // may the lights not begin yet? (the host says at which step, once every computer keeps up: js/net.js lights)
    dark() { return this.lit == null || this.n < this.lit; }
    // the host's word: at this step the lights may begin. It may have come too late for that
    litAt(step) {
      this.lit = step;
      if (this.n >= step && !this.race.green) F1.Race.lightsLate(this.race, this.n - step + 1, DT);
    }
    // the AI takes this machine's car (a menu is open, the window is not in front), or gives it back
    // (own: the player gave it away himself, by the menu or by leaving the window)
    wheel(auto, own) {
      if (this.auto === !!auto) return;
      if (auto) this.release(own);
      this.auto = !!auto;
      const c = this.race.player, B = c && c.brain; if (!B || this.body[c.id]) return;
      this.gears = auto ? c.assist.autoGear : this.gears;
      c.assist.autoGear = auto ? true : this.gears;
      this.backT = 0;
      if (auto) { B.senseT = 0; B.stuckT = 0; const L = this.race.track.line; B.bias = L ? c.loc.d - L.off[c.loc.i] : 0; } else { c.ctl.steerDirect = null; this.backT = P.back; }
    }
    // The player has the wheel back, perhaps in the middle of a corner at speed: for a moment the AI still steers and works the
    // pedals too, less and less (js/race.js calls this while backT runs, after the player's controls are read)
    blend(c, dt) {
      this.backT -= dt;
      const race = this.race, u = c.ctl, thr = u.throttle, brk = u.brake, st = u.steer, drs = u.drs, k0 = U.clamp(this.backT / P.back, 0, 1), k = k0 * k0 * (3 - 2 * k0);
      if (!race.green || c.startSt === 'held' || c.inPit || c.finished || c.retired || !(k > 0)) { this.backT = 0; return; }
      const mine = u.steerDirect != null ? u.steerDirect : st * F1.Car.steerLimit(c);
      c.brain.helpOnly = true; F1.AI.drive(race, c, dt); c.brain.helpOnly = false;
      const ai = u.steerDirect, at = u.throttle, ab = u.brake;
      u.steer = st; u.drs = drs; u.throttle = thr + (at - thr) * k; u.brake = brk + (ab - brk) * k;
      u.steerDirect = ai == null ? mine : mine + (ai - mine) * k;
    }
    // a packet of states from machine `from` (buf: an ArrayBuffer or a view)
    due() {
      if (this.n < this.earlyAt) return; const L = this.early; let k = 0, at = Infinity;
      for (let i = 0; i < L.length; i++) { const e = L[i]; if (e.at > this.n) { L[k++] = e; if (e.at < at) at = e.at; continue; } try { this.states(e.from, e.u); } catch (x) { this.bad++; } }
      L.length = k; this.earlyAt = at;
    }
    states(from, buf) {
      const u8 = buf instanceof Uint8Array ? buf : new Uint8Array(buf), L = u8.length;
      if (L < HEAD || L > 1400) { this.bad++; return false; }
      const dv = this.dvIn && this.dvBuf === u8.buffer && this.dvOff === u8.byteOffset && this.dvLen === L ? this.dvIn : (this.dvBuf = u8.buffer, this.dvOff = u8.byteOffset, this.dvLen = L, this.dvIn = new DataView(u8.buffer, u8.byteOffset, L));
      if (dv.getUint8(0) !== 0x53) { this.bad++; return false; }
      if (dv.getUint8(1) !== this.rn) return false; // (a race before this one)
      const stamp0 = dv.getUint32(2), n = dv.getUint8(6), sc = dv.getUint8(7);
      if (L !== HEAD + n * CAR_BYTES + (sc ? 16 : 0) || stamp0 > this.n + WAIT) { this.bad++; return false; }
      // (this machine stood still for a moment and is about to catch up: each state waits for the step it is of. Taken in at
      // once, a car was put back over up to a third of a second in a straight line, and jumped by metres)
      if (stamp0 > this.n + AHEAD) { const E = this.early; if (E.length >= 1600 * Math.max(1, this.peers.length)) E.shift(); if (!E.length || stamp0 < this.earlyAt) this.earlyAt = stamp0; E.push({ from, at: stamp0, u: u8.slice() }); return true; }
      let o = HEAD; this.pkN++;
      for (let k = 0; k < n; k++, o += CAR_BYTES) {
        const id = dv.getUint8(o), b = this.body[id], stamp = stamp0 - dv.getUint8(o + 37);
        // (a car's states come from its owner, or from the host for all others)
        if (!b || (from !== 0 && this.who[id] !== from) || stamp <= b.t || this.n - stamp > OLD) continue;
        if (this.pkOf[id] === this.pkN) { this.bad++; continue; } // (one state of a car in a packet: each is carried forward, which costs time)
        this.pkOf[id] = this.pkN;
        this.take(id, b, dv, o, stamp);
        if (this.host) this.raw.set(u8.subarray(o, o + CAR_BYTES), id * CAR_BYTES);
      }
      if (sc && from === 0) this.scIn(dv, o, stamp0);
      this.got++;
      return true;
    }
    take(id, b, dv, o, stamp) {
      const c = this.race.cars[id], was = b.has, tp = b.tpN;
      getCar(dv, o, b);
      // (far off the circuit is no place for a car: the state is not used)
      // (its place on the road is looked for on from the last one, downhill to the nearest point. After a long silence, or put
      // somewhere else, that can end on a stretch of road beside its own, and stay there: then all of the circuit is looked at)
      const far = !was || b.tpN !== tp || stamp - b.t > 144; Tracks.locate(this.race.track, b.px, b.py, far ? -1 : b.i, _loc);
      if (!far && Math.abs(_loc.d) > 25) Tracks.locate(this.race.track, b.px, b.py, -1, _loc);
      if (Math.abs(_loc.d) > 400) { this.bad++; b.tpN = tp; return; }
      b.pd = _loc.d;
      // (the car as shown goes along with it when it has lost its own way: it is within a few metres, and never that far along the road)
      { const N = this.race.track.N, j = Math.abs(_loc.i - b.c.loc.i), off = Math.hypot(c.x - b.px, c.y - b.py) + b.v * Math.max(0, this.n - stamp) * DT; if (!was || b.tpN !== tp || Math.min(j, N - j) * this.race.track.ds > off + 60) b.c.loc.i = _loc.i; }
      b.i = _loc.i;
      // (and where the road turns back on itself, whichever of the two ways of looking for the car as shown ends nearer to it)
      { const T = this.race.track, L = b.c.loc, gap = i => (T.x[i] - c.x) ** 2 + (T.y[i] - c.y) ** 2; Tracks.locate(T, c.x, c.y, b.i, _loc); if (gap(_loc.i) < gap(L.i) - 1) L.i = _loc.i; if (b.ex * b.ex + b.ey * b.ey > 625) { Tracks.locate(T, c.x, c.y, -1, _loc); if (gap(_loc.i) < gap(L.i) - 1) L.i = _loc.i; } }
      if (!was || stamp - b.t > P.stale * HZ) b.back0 = this.n; // (not heard of for a while: see known)
      const k = b.take(this.n, stamp);
      if (!was || b.tpN !== tp) { b.snap(); b.apart = false; } else b.rebase(k);
    }
    // an event that has come in: taken in, and what a guest tells goes on from the host to the other guests
    hear(from, m) {
      const ok = this.event(from, m);
      if (ok && this.host && from !== 0) for (const p of this.peers) if (p !== from && this.ev.length < FWD_CAP) this.ev.push([p, m]);
      return ok;
    }
    // an event from machine `from`: a list whose first item says what it is. Everything is checked; what does not fit is dropped
    event(from, m) {
      // (kinds of its own: the rules measure and judge those themselves, js/netrules.js)
      if (this.rules && Array.isArray(m) && typeof m[0] === 'string' && !Object.prototype.hasOwnProperty.call(EVENTS, m[0])) { const ok = !!this.rules.hear(from, m); if (!ok) this.bad++; return ok; }
      if (!fits(EVENTS, m)) { this.bad++; return false; }
      const race = this.race, k = m[0], c = race.cars[m[1]] || null, theirs = c && this.body[c.id] && (from === 0 || this.who[c.id] === from);
      let ok = false;
      switch (k) {
        case 'lap': if (theirs && (from === 0 || this.driven(c, m))) { ok = true; this.lap(c, m); } break;
        case 'car': if (theirs) { ok = true; this.car(c, m); } break;
        case 'hit': if (theirs) { if (!this.dent(c, m)) { this.thin++; return false; } ok = true; } break; // (one too many, not a wrong one)
        case 'imp': if (theirs && race.cars[m[2]] && m[4] >= m[3] && m[4] <= m[3] + 2 * P.partN && Math.abs(m[4] - this.n) < 4 * HZ && (m[7] < 0 || m[7] === m[1] || m[7] === m[2])) { ok = true; if (this.host) this.account(c, race.cars[m[2]], ...m.slice(3)); this.told(m); } break;
        case 'ret': if (theirs) { ok = true; if (!c.retired) { c.retired = true; this.say('retire', c, 'RETIRED'); } } break;
        // from the host only
        case 'pen': if (from === 0 && c) { ok = true; const d = m[2] - this.penHost[c.id]; this.penHost[c.id] = m[2]; c.penalty += d; const known = Math.min(Math.max(0, d), this.ruled[c.id]); this.ruled[c.id] -= known; if (d - known > 0) this.say('penalty', c, TEXT.sc); } break;
        // (a collision the host has ruled on: the car at fault, -1 nobody; -2: it only looks into it. The seconds themselves come with 'pen', right after)
        case 'rul': {
          const o = race.cars[m[2]], f = m[3] < 0 ? null : race.cars[m[3]]; if (from !== 0 || !c || !o || o === c || (m[3] >= 0 && f !== c && f !== o) || (m[3] < 0 && m[4])) break; ok = true;
          if (f && m[4] > 0) { if (this.humans.includes(f)) this.ruled[f.id] += m[4]; this.say('penalty', f, 'CAUSING A COLLISION, +' + m[4] + ' SEC', { other: f === c ? o : c, sec: m[4] }); }
          else this.say('steward', c, m[3] === -2 ? 'UNDER INVESTIGATION' : 'RACING INCIDENT, NO ACTION', { other: o, names: this.label(c) + ' AND ' + this.label(o) });
        } break;
        case 'chq': if (from === 0) { ok = true; this.flag(m[1]); } break;
        case 'flags': if (from === 0) ok = this.flags(m); break;
        case 'lit': if (from === 0 && !this.host && this.lit == null) {
          ok = true;
          this.litAt(m[1]);
        } break;
        case 'own': if (from === 0 && c) { ok = true; this.own(c, m[2]); } break;
        case 'res': if (from === 0) ok = this.table(m[1]); break;
        case 'was': if (from === 0 && c && this.eyes) ok = this.was(c, m); break;
        case 'best': if (from === 0 && c && this.eyes) { ok = true; race.fastest = { car: c, t: m[2], lap: m[3] }; } break;
      }
      if (!ok) this.bad++;
      return ok;
    }
    // A player's lap as that player tells it: the next one, just now, half a lap's usual time after the one before at the
    // least, and the lap time is the time in between
    driven(c, m) {
      const race = this.race, q = this.lapAt[c.id], at = m[3], gap = at - (q.length ? q[q.length - 1][1] : race.startTime);
      return !!race.green && m[2] === c.lapTimes.length + 1 && Math.abs(m[3] * HZ - this.n) < 30 * HZ && gap >= (race.track.refLap || 40) * 0.5 && Math.abs(m[4] - gap) < 0.5;
    }
    say(type, c, text, extra) { this.race.events.push(Object.assign({ t: this.race.time, type, car: c, text, net: 1 }, extra || {})); }
    lap(c, m) {
      const race = this.race, t = m[4], valid = !!m[5], sum = Math.abs(m[6] + m[7] + m[8] - t) < 0.5, secs = sum ? [m[6], m[7], m[8]] : [null, null, null], at = m[3]; c.lineOver = m[9];
      if (c.lapTimes.length >= m[2]) return;
      while (c.lapTimes.length < m[2] - 1) c.lapTimes.push({ t, valid: false, secs: [null, null, null], comp: c.compound.id });
      c.lapTimes.push({ t, valid, secs, comp: c.compound.id }); c.lastLap = t; c.lapStart = at; if (c.lap < m[2] + 1) c.lap = m[2] + 1;
      secs.forEach((v, i) => { if (v > 0) { if (v < race.bestSec[i]) race.bestSec[i] = v; if (valid && v < c.bestSecs[i]) c.bestSecs[i] = v; } });
      if (valid && (c.bestLap == null || t < c.bestLap)) c.bestLap = t;
      if (valid && (!race.fastest || t < race.fastest.t)) { race.fastest = { car: c, t, lap: m[2] }; this.say('fastest', c, 'FASTEST LAP'); }
      this.say('lap', c, '', { lapTime: t, valid });
      this.cross(c, m[2], at);
    }
    // a car owned elsewhere has crossed the line after `laps` laps at time at: is that its race?
    cross(c, laps, at) {
      const race = this.race;
      this.lapAt[c.id].push([laps, at]);
      if (c.finished) return;
      if (laps >= race.laps && (!race.chequered || at < race.chequerT - 1e-9)) this.flag(at, c);
      else if (race.chequered && at >= race.chequerT - 1e-9) this.home(c, at);
    }
    // the chequered flag, at a time that may be past: every car that has crossed the line since is home
    flag(at) {
      const race = this.race;
      if (race.chequered && at >= race.chequerT - 1e-9) return;
      const first = !race.chequered;
      race.chequered = true; race.chequerT = at;
      if (this.host) this.send(-1, ['chq', +at.toFixed(4)]);
      if (first) this.say('chequered', null, 'CHEQUERED FLAG');
      this.sweep();
    }
    // (whoever is over the line since the flag fell is home)
    sweep() {
      const race = this.race, at = race.chequerT;
      for (const c of race.cars) {
        if (c.finished) continue;
        const own = !this.body[c.id];
        if (own) { if (c.lapTimes.length >= 1 && c.lapStart >= at - 1e-9) this.home(c, c.lapStart); } else for (const q of this.lapAt[c.id]) if (q[0] >= 1 && q[1] >= at - 1e-9) { this.home(c, q[1]); break; }
      }
    }
    home(c, at) {
      const race = this.race;
      if (c.finished) return;
      c.finished = true; c.finishTime = F1.Race.tenth(at - race.startTime); c.ghostT = 9999;
      if (!this.body[c.id] && race.mandatory && !race.wetRace && new Set(c.tyreHist).size < 2) { c.penalty += 30; race.events.push({ t: race.time, type: 'penalty', car: c, text: TEXT.stop }); }
      race.finishOrder.push(c);
      this.say('finish', c, '');
    }
    car(c, m) {
      const comp = F1.Car.COMPOUNDS[m[2]], dm = c.dm, race = this.race;
      const pits = m[3] - c.pitStops;
      c.compound = comp; c.pitStops = m[3]; c.warnings = m[5]; c.lastPitLap = m[13];
      const pen = m[4] + this.penHost[c.id]; if (pen > c.penalty) c.penalty = pen; else c.penalty = pen;
      c.wheels.forEach((w, i) => { const v = m[10][i] / 100; if (w.wz) { const k = w.wear > 1e-6 && v > 0 ? v / w.wear : 0; for (let q = 0; q < 3; q++) w.wz[q] = k ? w.wz[q] * k : v; } w.wear = v; });
      c.fuel = m[11]; c.tyreHist = m[12].split(''); c.wingDmg = m[9];
      if (c.brain && c.brain.pit) c.brain.pit.service = m[14]; 
      if (pits > 0 && race.green) { if (dm) F1.Damage.repair(c); this.say('pitdone', c, 'PIT STOP'); }
      if (dm) {
        for (let i = 0; i < PARTS.length; i++) if (m[6] >> i & 1 && !dm.off[PARTS[i]]) { dm.off[PARTS[i]] = true; if (i >= 12) dm.wheelOff[i - 12] = true; }
        for (let i = 0; i < 4; i++) dm.puncture[i] = m[7] >> i & 1;
        const f = FAILS[m[8]] || null; if (f && !dm.failed) { dm.failed = f; if (f === 'ENGINE') { dm.engH = 0; dm.power = 0; this.say('failure', c, 'ENGINE FAILURE'); } }
      }
    }
    // (so many a second and no more than a few at once: each one is worked out in the car's structure, step by step)
    dent(c, m) {
      if (!c.dm) return true;
      const id = c.id, soft = c.dm.soft; this.dents[id] = Math.min(6, this.dents[id] + (this.n - this.dentN[id]) / 30); this.dentN[id] = this.n;
      if (this.dents[id] < 1 || soft && (soft.planes && soft.planes.length >= 4 || soft.wops && soft.wops.length >= 8)) return false;
      this.dents[id]--;
      const ch = Math.cos(c.h), sh = Math.sin(c.h), w = (x, y) => [x * ch - y * sh, x * sh + y * ch];
      const p = w(m[2], m[3]), n = w(m[4], m[5]), t = w(m[8], m[9]);
      this.replay = true;
      try { F1.Damage.impact(this.race, c, c.x + p[0], c.y + p[1], n[0], n[1], U.clamp(m[6], 0, 60), U.clamp(m[7], 0, 3), t[0], t[1]); } finally { this.replay = false; }
      return true;
    }
    flags(m) {
      const race = this.race, L = race.track.L, n = race.cars.length;
      if (!m[1].every(y => y[0] < n && y[1] <= L + 1) || !m[2].every(i => i < n)) return false;
      const F = race.flags || (race.flags = { yellow: [], blue: [], sc: 'none', restartLap: 0, acc: 0 });
      F.yellow = m[1].map(y => ({ s: y[1], s0: (y[1] - 400 + L) % L, s1: (y[1] + 60) % L, dbl: !!y[2], car: y[0] })); F.blue = m[2].slice(); F.restartLap = m[3];
      return true;
    }
    table(t) {
      const race = this.race, N = race.cars.length;
      if (t.length !== N || t.some(r => r[0] >= N) || new Set(t.map(r => r[0])).size !== N) return false;
      if (race.done) return true;
      race.result = t.map(r => {
        const c = race.cars[r[0]];
        const had = c.lapTimes.length; while (c.lapTimes.length < r[1]) c.lapTimes.push({ t: c.lastLap || race.track.refLap, valid: false, secs: [null, null, null], comp: c.compound.id });
        if (r[2] >= 0) { c.finished = true; c.finishTime = r[2]; } else c.finished = false; this.rest(c, had);
        c.penalty = r[3]; c.total = (r[2] >= 0 ? r[2] : 0) + r[3]; if (r[4] >= 0) c.bestLap = r[4]; c.pitStops = r[5]; c.retired = !!r[6]; c.points = r[7];
        return c;
      });
      race.result.forEach((c, k) => { c.resultPos = k + 1; c.pos = k + 1; });
      race.order = race.result.slice(); race.chequered = true; race.done = true;
      this.say('done', null, '');
      return true;
    }
    // for the screens. man: a person drives this car now; label: their name, or an AI driver's three letters
    man(c) { return !!c.isPlayer && (this.seat || c !== this.race.player); }
    label(c) { return this.man(c) ? c.driver.last.toUpperCase() : c.driver.code; }
    // a car changes hands: to this machine (the host takes a lost player's car, its AI drives on), or to another
    own(c, who) {
      const b = this.body[c.id], i = c.id;
      if (this.who[i] === who) return;
      this.who[i] = who; this.taken.add(i);
      if (this.humans.includes(c)) { this.humans = this.humans.filter(o => o !== c); if (c !== this.race.player) c.isPlayer = false; }
      if (who === this.me && b) {
        const x = c.x, y = c.y, h = c.h, vx = c.vx, vy = c.vy, r = c.r, d = c.dist, gear = c.gear, rpm = c.rpm, B = c.brain, ph = B.pit ? B.pit.phase : null, served = !!(B.pit && B.pit.served), steer = c.steer;
        this.body[i] = null;
        if (b.has) {
          F1.Car.place(c, x, y, h); Tracks.locate(this.race.track, x, y, b.i, c.loc);
          c.vx = vx; c.vy = vy; c.r = r; { const L = this.race.track.L; c.dist = d + (((c.loc.s - d) % L + 1.5 * L) % L - L / 2); } c.prevS = c.loc.s; c.gear = Math.max(1, gear); c.rpm = rpm; c.steer = steer; c.speed = Math.hypot(vx, vy); c.ssLock = c.speed > 15 ? 0 : 1;
          F1.Car.syncWheels(c);
        }
        c.assist = Object.assign({}, c.assist, { abs: true, tc: 1, autoGear: true }); c.startSt = 'gone'; c.ctl.steerDirect = null; c.isPlayer = false; c.stuckT = 0;
        B.pit = ph ? { phase: ph === 'stop' ? 'in' : ph, service: 2.6, served, serviceT: 0 } : null; B.senseT = 0; B.stuckT = 0; B.bias = c.loc.d - (this.race.track.line ? this.race.track.line.off[c.loc.i] : 0);
        for (let k = 0; k < this.H; k++) { this.hv[i * this.H + k] = c.speed; this.hw[i * this.H + k] = Math.atan2(vy, vx); this.hs[i * this.H + k] = c.steer; }
        this.lastX[i] = c.x; this.lastY[i] = c.y; this.tp[i] = b.tpN === undefined ? 0 : b.tpN; this.rec[i] = '';
      }
      if (b && who !== this.me) b.t = -1 + Math.max(0, b.t); // (states from the new owner count from here)
      if (this.host) this.send(-1, ['own', i, who]);
    }
    // the host has lost a machine: its cars go on with AI drivers
    // somebody comes to watch a race that is on: from now they get what every guest gets, and once what went before
    join(machine) {
      if (!this.host || this.dead || !is.int(1, 126)(machine) || this.who.includes(machine)) return;
      if (!this.peers.includes(machine)) { if (this.peers.length >= 8) return; this.peers.push(machine); }
      const race = this.race, to = m => this.send(machine, m), st = t => +t.toFixed(4);
      if (this.lit) to(['lit', this.lit]);
      for (const c of race.cars) {
        const i = c.id, L = c.lapTimes, l = L[L.length - 1], sec = v => (v > 0 && v < 1e4 ? +v.toFixed(3) : -1);
        if (c.isPlayer || this.who[i] || this.taken.has(i)) to(['own', i, this.who[i]]);
        if (this.penHost[i]) to(['pen', i, this.penHost[i]]);
        to(['was', i, L.length, L.length ? st(c.lapStart) : 0, l ? +l.t.toFixed(4) : 0, c.bestLap == null ? -1 : +c.bestLap.toFixed(4), c.bestSecs.map(sec), c.pitStops, c.retired ? 1 : 0, c.finished ? st(c.finishTime + race.startTime) : 0]);
        to(this.record(c));
      }
      if (race.fastest) to(['best', race.fastest.car.id, +race.fastest.t.toFixed(4), race.fastest.lap]);
      if (race.chequered) to(['chq', st(race.chequerT)]);
      if (this.flagSig) to(this.flagMsg());
      if (race.done) to(this.resMsg());
      if (this.rules) this.rules.past(machine);
    }
    // (on the watcher's machine: how far each car had come)
    was(c, m) {
      const race = this.race, laps = m[2], at = m[3];
      if (laps > race.laps + 1) return false;
      const more = laps > c.lapTimes.length; if (c.finished) return true; // (known already: it was here before)
      while (c.lapTimes.length < laps) c.lapTimes.push({ t: m[4], valid: false, secs: [null, null, null], comp: c.compound.id });
      if (more) { c.lastLap = m[4]; c.lapStart = at; c.lap = Math.max(c.lap, laps + 1); this.lapAt[c.id].push([laps, at]); }
      if (m[5] >= 0) c.bestLap = m[5];
      m[6].forEach((v, i) => { if (v > 0) { c.bestSecs[i] = v; if (v < race.bestSec[i]) race.bestSec[i] = v; } });
      c.pitStops = m[7]; c.retired = !!m[8];
      if (m[9]) { c.finished = true; c.finishTime = F1.Race.tenth(m[9] - race.startTime); c.ghostT = 9999; race.finishOrder.push(c); }
      return true;
    }
    drop(machine) { for (const c of this.race.cars) if (this.who[c.id] === machine && machine !== 0) this.own(c, 0); this.peers = this.peers.filter(m => m !== machine); }

    // ----- the safety car on a guest's machine: moved from the host's word, the queue's speeds worked out here -----
    scOut(dv, o) {
      const s = this.race.sc;
      dv.setUint8(o, LEGS.indexOf(s.leg) << 4 | SCST.indexOf(s.state)); dv.setUint8(o + 1, (s.vis ? 1 : 0) | (s.gone ? 2 : 0));
      dv.setFloat32(o + 2, s.dist); dv.setFloat32(o + 6, s.u || 0); dv.setUint16(o + 10, clampI((s.v || 0) * 100, 0, 65535)); dv.setFloat32(o + 12, s.join || 0);
      return o + 16;
    }
    scIn(dv, o, stamp) {
      const race = this.race, s = race.sc; if (!s) return;
      const a = dv.getUint8(o), leg = LEGS[a >> 4], st = SCST[a & 15], f = dv.getUint8(o + 1), dist = dv.getFloat32(o + 2), u = dv.getFloat32(o + 6), v = dv.getUint16(o + 10) / 100, join = dv.getFloat32(o + 12);
      if (!leg || !st || !num(dist, -1e6, 1e7) || !num(u, -100, 1e5) || !num(join, -1e6, 1e7) || v > 90 || stamp <= (this.scT || -1)) return;
      this.scT = stamp;
      const on = U.clamp(this.n - stamp, 0, 240) * DT * v, turn = s.leg !== leg || s.state === 'none' && st === 'none' && leg === 'wait';
      if (st !== s.state) {
        if (st === 'deployed') this.say('sc', null, 'SAFETY CAR DEPLOYED'); else if (st === 'ending') this.say('scin', null, 'SAFETY CAR IN THIS LAP');
        else if (st === 'none' && (s.state === 'ending' || s.state === 'deployed')) { this.say('green', null, 'GREEN FLAG'); for (const c of race.cars) c.scCap = null; }
      }
      s.leg = leg; s.state = st; s.vis = !!(f & 1); s.gone = !!(f & 2); s.join = join; s.v = v;
      const D = dist + on, Un = u + on;
      if (turn || Math.abs(D - s.dist) > 60 || Math.abs(Un - s.u) > 60) { s.dist = D; s.u = Un; this.scE = 0; } else this.scE = leg === 'lead' ? D - s.dist : Un - s.u;
    }
    scStep(dt) {
      const race = this.race, s = race.sc; if (!s || (s.state === 'none' && s.leg !== 'in' && s.leg !== 'out')) return;
      const e = this.scE || 0, k = U.clamp(e * 3, -Math.min(4, s.v), 4) * dt; this.scE = e - k;
      const m = s.v * dt + k;
      if (s.leg !== 'wait') { s.dist += m; if (s.leg !== 'lead') s.u += m; }
      F1.Race.scShow(race);
      if (race.flags) race.flags.sc = s.state;
      if (s.state === 'deployed' || s.state === 'ending') F1.Race.scCaps(race);
    }

    // ----- what goes out -----
    // Everything due since the last call, as one block of bytes for the page to send: [machine, length (2 bytes), packet]...
    // (and events beside it). Called once after a batch of steps, so a packet is as fresh as it can be.
    flush(spare) {
      const race = this.race, n = this.n, due = n - this.lastOut >= 4;
      let buf = null, len = 0;
      if (due && this.peers.length && !this.dead && !this.eyes) {
        this.lastOut = n; this.turn++;
        buf = spare && spare.byteLength >= 9000 ? spare : new ArrayBuffer(9216);
        if (this.outB !== buf) { this.outB = buf; this.outV = new DataView(buf); this.outU = new Uint8Array(buf); }
        const dv = this.outV; let o = 0;
        // (each own car once, then copied to every packet it goes in)
        const own = this.enc || (this.enc = new Uint8Array(race.cars.length * CAR_BYTES)), ed = this.encV || (this.encV = new DataView(own.buffer));
        for (let i = 0; i < race.cars.length; i++) if (!this.body[i]) this.put(ed, i * CAR_BYTES, race.cars[i]);
        const sc = this.host && race.sc && (race.sc.state !== 'none' || race.sc.leg === 'in' || this.scWas) ? 1 : 0; this.scWas = sc && race.sc.state !== 'none' || race.sc && race.sc.leg === 'in' ? 1 : 0;
        for (const to of this.host ? this.peers : ZERO) {
          let his = -1; if (this.host) for (let i = 0; i < race.cars.length; i++) if (this.who[i] === to) his = i;
          if (this.host && his < 0 && this.turn & 1) continue; // (somebody who only watches: thirty times a second)
          const at = o; let k = 0; o += 3 + HEAD;
          for (let i = 0; i < race.cars.length; i++) {
            if (this.who[i] === to) continue;
            const b = this.body[i]; if (b && (!this.host || !b.has)) continue;
            // (sixty times a second what is near his own car, half as often the rest, one time in six what is a long way off)
            if (his >= 0) { const q = race.cars[his], e = race.cars[i], dx = q.x - e.x, dy = q.y - e.y; if (dx * dx + dy * dy > NEAR2 && (this.turn + i) % (far(race, q, e) ? 6 : 2)) continue; }
            this.outU.set(b ? this.raw.subarray(i * CAR_BYTES, (i + 1) * CAR_BYTES) : own.subarray(i * CAR_BYTES, (i + 1) * CAR_BYTES), o);
            const late = b ? n - b.t : 0; if (late > 250) continue;
            dv.setUint8(o + 37, Math.max(0, late)); o += CAR_BYTES; k++;
          }
          if (sc) o = this.scOut(dv, o);
          dv.setUint8(at, to); dv.setUint16(at + 1, o - at - 3);
          dv.setUint8(at + 3, 0x53); dv.setUint8(at + 4, this.rn); dv.setUint32(at + 5, n); dv.setUint8(at + 9, k); dv.setUint8(at + 10, sc);
          this.sent++;
        }
        len = o;
      }
      const ev = this.ev.length ? this.ev.splice(0) : null;
      if (!buf && !ev) return null;
      return { buf, len, ev };
    }
    put(dv, o, c) {
      const H = this.H, n = this.n, i = c.id, a = i * H + n % H, k = Math.min(H - 1, Math.max(1, n - 1)), b = i * H + ((n - k) % H + H) % H, t = k * DT, q = this.q;
      q.a = (this.hv[a] - this.hv[b]) / t; const w = U.wrapAngle(this.hw[a] - this.hw[b]) / t; q.w = w === w ? w : c.r; q.sd = (this.hs[a] - this.hs[b]) / t; q.tp = this.tp[i];
      q.held = !this.race.green || c.startSt === 'held';
      if (q.held) q.a = q.w = 0;
      putCar(dv, o, c, q, this.race.track.L);
    }
    // seconds since each player's car was last heard of (the page's lobby and HUD)
    ages() { const o = {}; for (const c of this.humans) { const b = this.body[c.id]; if (b) o[c.id] = b.has ? (this.n - b.t) * DT : -1; } return o; }
  }
  const ZERO = [0];
  // the air between two cars as they stand here, m (0: touching or in each other; 9: not near)
  let _a = null;
  function air(A, B) {
    const R = F1.Race, n = R.NC; if (!_a) _a = [0, 1, 2, 3, 4, 5].map(() => new Float64Array(n));
    R.circles(A, _a[0], _a[1], _a[2]); R.circles(B, _a[3], _a[4], _a[5]);
    let g = 9; for (let i = 0; i < n; i++) if (_a[2][i]) for (let j = 0; j < n; j++) if (_a[5][j]) { const d = Math.hypot(_a[3][j] - _a[0][i], _a[4][j] - _a[1][i]) - _a[2][i] - _a[5][j]; if (d < g) g = d; }
    return g > 0 ? g : 0;
  }
  function far(race, a, b) { const L = race.track.L; let d = Math.abs(a.loc.s - b.loc.s); if (d > L / 2) d = L - d; return d > 220; }
  // a player's name as it may be shown: letters, digits and a few signs, 16 at most (nothing that could be markup)
  // A player's three letters on the timing board: the first of the name, else its first two and another one of it (that of
  // the second word before the others), else a digit. Never one in use, never one of the game's own drivers
  let ours = null;
  const isCode = t => typeof t === 'string' && /^[A-Z0-9]{2,3}$/.test(t) && !(ours || (ours = new Set(F1.Data.TEAMS.flatMap(q => q.drivers.map(d => d[2]))))).has(t);
  function codeFor(name, used) {
    const w = name.normalize('NFD').replace(/[^A-Za-z0-9 ]/g, '').toUpperCase().split(' ').filter(Boolean), t = w.join(''), a = t.slice(0, 2), ok = c => isCode(c) && !used.has(c);
    if (ok(t.slice(0, 3))) return t.slice(0, 3);
    if (t.length > 2) for (const x of w.slice(1).map(v => v[0]).join('') + t.slice(3)) if (ok(a + x)) return a + x;
    for (let n = t ? 2 : 1; ; n++) { const c = (n < 10 ? a || 'P' : 'P') + n; if (ok(c)) return c; }
  }
  function cleanName(t, n = 16) { return typeof t === 'string' ? t.slice(0, 200).normalize('NFC').replace(/[^\p{L}\p{N} ._'-]/gu, '').replace(/'/g, '\u2019').replace(/\s+/g, ' ').trim().slice(0, n).trim() : ''; }

  // Where a car is drawn, for the page (js/game.js blendPoses): between its poses before (q) and after (c) the last step, a
  // from 0 to 1; and past the last step (a over 1: the race thread's answer is on its way) not straight on but as it was
  // speeding up, braking or turning. k: the step c stands at; m: this car's own memory. Into out: x, y, h
  function drawn(out, q, c, m, a, k) {
    const vx = c.x - q.x, vy = c.y - q.y, vh = U.wrapAngle(c.h - q.h);
    if (m.k !== k) { const n = k - m.k, f = n > 0 && n < 40 && Math.hypot(vx - m.vx, vy - m.vy) < 0.004 * n ? 1 / n : 0; m.ax = (vx - m.vx) * f || 0; m.ay = (vy - m.vy) * f || 0; m.ah = U.clamp((vh - m.vh) * f || 0, -2e-4, 2e-4); m.vx = vx; m.vy = vy; m.vh = vh; m.k = k; }
    const e = a > 1 ? (a - 1) * a / 2 : 0; // (so many steps' worth of speed gained by then)
    out.x = q.x + vx * a + m.ax * e; out.y = q.y + vy * a + m.ay * e; out.h = q.h + vh * a + m.ah * e;
    return out;
  }

  function attach(race, cfg) {
    const net = new Net(race, cfg);
    // (not listed among the race's own fields: the race thread's copies to the page leave it out, js/simworker.js)
    Object.defineProperty(race, 'net', { value: net, enumerable: false, configurable: true });
    return net;
  }
  let games = null; // (js/netrules.js, when it is there: makes what `rules` is made of)
  F1.NetSim = { games: f => { games = f; }, WATCH: true, drawn, is, fits, P, HZ, CAR_BYTES, HEAD, putCar, getCar, Body, Net, attach, field, cleanName, isCode, codeFor, air };
})(typeof window !== 'undefined' ? window : globalThis);
