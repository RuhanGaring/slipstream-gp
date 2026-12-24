// Multiplayer, open races only (docs/multiplayer.md): is that car within what a car can do?
// Strangers race there, and each machine is the truth for its own car: a changed game could drive it faster than it
// goes. The host therefore holds each guest's car, and every guest the host's, against the same car model, the same rules
// and the same circuit. Whatever is found is only written down, for a person to look at (js/netmod.js, the admin site):
// nobody is stopped, slowed or shown out by it.
//
// It must never write down somebody who only had a bad line. So everything here is counted on the owner's own clock (a
// state says which step of the race it is of: how late, in what order or how thinly states come changes nothing), every
// limit is the most the car could do in the best case, whatever may have been a push, a wall, a reset or a pit stop is left
// out with the seconds after it, and one case is none: several, apart from each other, make a row.
//
//  a  gained speed the engine and the battery cannot give: the energy is added up, straight by straight
//  c  cornered or braked harder than the tyres hold
//  m  moved further than its own speed says (a clock that runs too fast)
//  l  a lap quicker than the circuit allows
//  x  went through a barrier, or cut a corner that its own game said nothing of
//  j  was somewhere else further on from one moment to the next
(function simModule(G) {
  'use strict';
  (G.F1simMods = G.F1simMods || []).push(simModule);
  const F1 = G.F1, U = F1.U, NS = F1.NetSim, Tracks = F1.Tracks; if (!NS) return;
  const HZ = NS.HZ, g = 9.81, RHO = 1.225;
  const P = {
    gap: 0.6, calm: 2.5,       // s without a state after which all begins anew; s left out after anything that may have moved the car
    near: 8, wall: 1.2,        // m: another car this close (middle to middle), a barrier this close to its side
    drive: 0.93, k: 0.97, ice: 0.533, // the shares of its power that reach the road (js/car.js E2)
    help: 1.06,                // the catch-up help's most (js/netrules.js)
    quant: 32e3,               // J the battery's charge may be off by, as it is told in 255 steps
    aM: 0.3, aCase: 1.5,       // m/s2 to spare; m/s too much on one straight that make a case
    cT: 0.15, cM: 0.03, cCase: 0.05, // s over which the pull is measured; share to spare; share x s that make a case
    grip: 1,                   // the hardest an honest car was ever seen to pull, as a share of gripMax below (tools/cheattest.js)
    mM: 0.008, mCase: 4,       // share to spare, m
    lap: 0.9,                  // of the circuit's reference lap
    cut: 15, through: 3,       // m gained beside the road; m beyond a barrier
    apart: 4,                  // s between two cases of one kind
    need: { a: 3, c: 3, m: 3, l: 2, x: 3, j: 2 },
  };
  const PIT = 1, OT = 4, GHOST = 16, RET = 32, FIN = 64, INC = 128, HELD = 512; // (the flags of a state, js/netsim.js putCar)
  const r1 = v => Math.round(v * 10) / 10;

  class Fair {
    constructor(net, o) {
      this.net = net; this.race = net.race; this.decl = new Map(); this.q = new Map(); this.rows = new Map(); this.fresh = false; this.told = 0; this.seen = 0;
      const { take, event, mail, flush } = net, F = this, safe = (f, ...a) => { try { f.apply(F, a); } catch (e) { if (!F.broke) console.error('netfair:', e); F.broke = true; } };
      net.take = function (id, b, dv, at, stamp) { const tp = b.has ? b.tpN : -1; take.call(net, id, b, dv, at, stamp); if (b.t === stamp && F.mine(id)) safe(F.state, id, b, stamp, tp); };
      net.event = function (from, m) { const c = Array.isArray(m) && net.race.cars[m[1]], was = c ? [c.lapTimes.length, c.warnings] : null, ok = event.call(net, from, m); if (ok && c && F.mine(c.id)) safe(F.said, c, m, was); return ok; };
      net.mail = function (m) { if (m.fair) safe(F.declare, m.fair); mail.call(net, m); };
      net.flush = function (spare) { let f = flush.call(net, spare); if (F.fresh && net.n - F.told > HZ) { F.told = net.n; F.fresh = false; f = f || { buf: null, len: 0, ev: null }; f.fair = F.list(); } return f; };
    }
    // whose cars this machine looks at: the players' that it hears of from their owner itself
    mine(id) { const net = this.net, c = this.race.cars[id]; return !!net.body[id] && net.humans.includes(c) && !net.taken.has(id) && (net.host ? net.who[id] !== 0 : net.who[id] === 0); }
    // A player's setup, as far as it matters here: [car, downforce, drag], each as a share of the car's own. Whoever says
    // less drag than they have has less downforce to corner with: no setup gives both
    declare(m) { if (!Array.isArray(m) || !m.slice(0, 3).every(Number.isFinite)) return; const cd = U.clamp(m[2], 0.76, 1.35); this.decl.set(m[0], { cd, cl: U.clamp(m[1], 0.7, Math.min(1.35, 1 + 1.13 * (cd - 1) + 0.06)) }); }

    // ----- what the car can do -----
    // the pull its tyres have at most, m/s2, with the load the same on all four (which no car ever has): js/car.js latAccMax
    gripMax(c, v, d, bank, ddz) {
      const sp = c.spec, m = sp.mass + c.fuel, cp = F1.Car.COMPOUNDS[c.compound.id] || c.compound, load = m * (g + Math.max(0, ddz) * v * v) + 0.5 * RHO * sp.ClA * d.cl * v * v, k = load / 4000, A = sp.muYF, B = sp.muYR;
      const mu = A ? (A[0] + A[1] * k + A[2] * k * k + B[0] + B[1] * k + B[2] * k * k) / 2 / 0.972 : sp.mu * 1.04;
      return mu * cp.mu * (this.race.sim ? 1 : 1.12) * load / m + Math.abs(bank) * g;
    }
    // the most the MGU-K may give at a speed (W; js/car.js kCurve, FIA C5.2.8)
    kMax(v, ot) { const h = v * 3.6; return U.clamp(ot ? (h >= 355 ? 0 : 7100 - 20 * h) : h >= 345 ? 0 : h >= 340 ? 6900 - 20 * h : 1800 - 5 * h, 0, 350) * 1000; }

    // ----- a state has come in -----
    state(id, b, n, tp) {
      const race = this.race, tr = race.track, c = race.cars[id], f = b.f, t = n / HZ, v = Math.hypot(b.pvx, b.pvy), i = Math.min(tr.N - 1, Math.max(0, Math.floor(b.ps / tr.ds))), q = this.q.get(id), now = { n, x: b.px, y: b.py, vx: b.pvx, vy: b.pvy, v, soc: b.soc, i, d: b.pd, dist: b.pdist };
      this.seen++;
      if (!q) { this.q.set(id, { last: now, till: n + P.calm * HZ, S: { a: 0, c: 0, m: 0 }, top: { a: 0, c: 0, m: 0 }, tow: 1, x: 0, credit: P.quant, ring: [], out: null }); return; }
      const p = q.last, dt = (n - p.n) / HZ; if (!(dt > 0)) return; q.last = now;
      // (nothing explains this but a changed place: further on by more than the fastest car could have gone. Being set back on the road goes 20 m back)
      const on = now.dist - p.dist, far = 115 * dt + 60; if (race.green && on > far && !(f & (PIT | HELD))) this.case(c, 'j', t, on, 115 * dt);
      if (dt > P.gap || b.tpN !== tp || !race.green || f & (PIT | RET | FIN | INC | HELD) || f & GHOST && !race.byLap || race.sc && race.sc.state !== 'none' || c.contactT > 0) { this.calm(q, n); return; }
      // the other cars, as they stand here
      if (!race.byLap) for (const o of race.cars) if (o !== c && !o.retired && (o.x - c.x) ** 2 + (o.y - c.y) ** 2 < P.near * P.near) { this.calm(q, n); return; }
      // the barriers: beside one, nothing counts; beyond one, that does
      const side = now.d > 0 ? 1 : 0, face = tr.barr && tr.barr[side] ? tr.barr[side][i] : 1e9, ad = Math.abs(now.d), pit = Math.abs(tr.pit && !isNaN(tr.pit.off[i]) ? tr.pit.off[i] : 0) + (tr.pit && tr.pit.lane || 0);
      if (ad > Math.max(face, pit) + P.through && face > 2) { if (n >= q.till && !q.beyond) this.case(c, 'x', t, ad - face, 0); q.beyond = true; this.calm(q, n); return; }
      q.beyond = false; if (face - ad - 1 < P.wall) { this.calm(q, n); return; }
      const d = this.decl.get(id) || { cl: 1, cd: 1 }, vm = (v + p.v) / 2, dz = tr.dz ? tr.dz[i] : 0, sp = c.spec, m = sp.mass + c.fuel;
      // (the tow and the flaps: the best of the last second)
      q.tow = Math.min(q.tow + dt * 0.3, c.dragMul == null ? 1 : c.dragMul); q.x = tr.xzone && tr.xzone[i] ? 0.5 : Math.max(0, q.x - dt);
      const steady = n >= q.till; if (!steady) { q.credit = P.quant; return; }

      // m: the way against the speed. (Between two states the car may have been quicker than at either)
      const way = Math.hypot(now.x - p.x, now.y - p.y), told = vm * dt + 6 * dt * dt; this.add(c, q, 'm', t, way - told - P.mM * told, P.mCase, way, told, n);

      // a: speed gained against what the engine, the battery (as far as its charge went down) and the road down give
      q.credit = Math.min(120e3, q.credit + Math.max(0, p.soc - now.soc) * sp.battery); const kS = this.power(c) / F1.Car.SPEC.power, kJ = Math.min(q.credit, this.kMax(vm, f & OT) * kS * dt); q.credit -= kJ;
      const G0 = this.gripMax(c, vm, d, tr.bank ? tr.bank[i] : 0, tr.ddz ? tr.ddz[i] : 0), W = P.drive * (this.power(c) * (sp.iceShare || P.ice) + P.k * kJ / dt) * (this.net.rules && this.net.rules.help ? P.help : 1);
      const drag = 0.5 * RHO * sp.CdA * d.cd * (q.x > 0 ? sp.xModeCd || 0.68 : 1) * q.tow * 0.96 * vm * vm / m, most = Math.min(W / m / Math.max(8, vm), G0) - drag - g * dz;
      this.add(c, q, 'a', t, v - p.v - (most + P.aM) * dt, P.aCase, (v - p.v) / dt, most, n);

      // c: the pull across and in braking, over a moment
      const R = q.ring; R.push(now); while (R.length > 2 && (n - R[1].n) / HZ >= P.cT) R.shift(); const o = R[0], T = (n - o.n) / HZ;
      if (T >= P.cT * 0.7 && T < P.cT * 2.5 && v > 12) {
        const ax = (now.vx - o.vx) / T, ay = (now.vy - o.vy) / T, ux = (now.vx + o.vx) / 2, uy = (now.vy + o.vy) / 2, u = Math.hypot(ux, uy) || 1, along = (ax * ux + ay * uy) / u, across = Math.abs(ax * uy - ay * ux) / u, brake = Math.max(0, -along - g * dz - 0.5 * RHO * sp.CdA * d.cd * u * u / m), pull = Math.hypot(across, brake), lim = this.gripMax(c, Math.max(u, o.v), d, tr.bank ? tr.bank[i] : 0, tr.ddz ? tr.ddz[i] : 0) * P.grip;
        if (this.probe) this.probe('c', c, pull / lim, u, race.time); this.add(c, q, 'c', t, (pull / lim - 1 - P.cM) * dt, P.cCase, pull, lim, n);
      }
      if (this.probe) this.probe('a', c, v - p.v - most * dt, vm, race.time, dt);

      // x: beside the road, all of the car: how much further on it comes back than it has driven. In a simulation race its own
      // game counts that (a warning, a penalty, a lap that does not count); in arcade races the rules allow it
      const off = ad > tr.hwA[i] + 1.6; if (off && !q.out) q.out = { n, dist: p.dist, way: 0, warn: c.warnings };
      if (q.out) { q.out.way += way; if (!off) { const gain = now.dist - q.out.dist - q.out.way, o = q.out; q.out = null; if (race.sim && gain > P.cut) q.owe = { n, gain, warn: o.warn }; } }
      if (q.owe && n - q.owe.n > 4 * HZ) { const o = q.owe; q.owe = null; if (c.warnings <= o.warn) this.case(c, 'x', t, o.gain, 0); }
    }
    // the car's full power as its team has it (js/race.js gives the cars of others the AI's share of it)
    power(c) { const k = c !== this.race.player && this.race.diff && this.race.diff.power || 1; return c.spec.power / k; }
    calm(q, n) { q.till = n + P.calm * HZ; q.S.a = q.S.c = q.S.m = 0; q.ring.length = 0; q.credit = P.quant; q.out = q.owe = null; }
    // too much of something adds up, less takes it away again; past the mark it is a case
    add(c, q, k, t, over, mark, got, most, n) {
      const S = q.S; S[k] = Math.max(0, S[k] + over); if (!S[k]) q.top[k] = 0; else if (got - most > q.top[k]) { q.top[k] = got - most; q['w' + k] = [got, most]; }
      if (this.probe) this.probe('S' + k, c, S[k] / mark, Math.hypot(q.last.vx, q.last.vy), t);
      if (S[k] < mark) return; const w = q['w' + k] || [got, most]; if (k === 'a') this.case(c, k, t, S[k], 0); else if (k === 'm') this.case(c, k, t, S[k], 0); else this.case(c, k, t, w[0], w[1]); S[k] = 0; q.top[k] = 0;
    }
    case(c, k, t, got, most) {
      const id = c.id + k; let r = this.rows.get(id); if (!r) this.rows.set(id, r = { c: c.id, k, n: 0, at: -1e9, t: 0, got: 0, most: 0, lap: 0 }); if (t - r.at < P.apart) return;
      r.at = t; r.n = Math.min(999, r.n + 1); if (got - most > r.got - r.most || r.n === 1) { r.t = t; r.got = got; r.most = most; r.lap = U.clamp(c.lap | 0, 0, 999); } if (this.probe) this.probe('case', c, k, got, most, t); if (r.n >= P.need[k]) this.fresh = true;
    }
    // what its owner says of it: its laps, its warnings
    said(c, m, was) {
      if (m[0] !== 'lap' || c.lapTimes.length === was[0]) return; const tr = this.race.track, ref = (tr.refLap || 0) / (this.race.sim ? 1 : Math.sqrt(1.12)); if (this.probe) this.probe('l', c, m[4] / ref, 0, this.race.time);
      if (m[2] > 1 && ref > 20 && m[4] < ref * P.lap) this.case(c, 'l', m[3] / HZ, ref * P.lap, m[4]);
    }
    // [time, car, what, got, most, lap, how many cases]: only what has happened often enough
    list() { const N = v => r1(U.clamp(v, 0, 1e4)); return [...this.rows.values()].filter(r => r.n >= P.need[r.k]).slice(0, 20).map(r => [r1(U.clamp(r.t, 0, 2e4)), r.c, r.k, N(r.k === 'l' ? r.most : r.got), N(r.k === 'l' ? r.got : r.most), r.lap, r.n]); }
  }
  // (called by js/netsim.js for a race that has cfg.net.fair)
  F1.NetFair = { P, make: (net, o) => new Fair(net, o) };
})(typeof window !== 'undefined' ? window : globalThis);
