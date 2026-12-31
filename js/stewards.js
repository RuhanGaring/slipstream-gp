// The stewards: who caused a contact between two cars, and what it costs (2026-12-24, owner's order).
//
// The measure is the FIA's driving standards, in our words. A car that comes up on the inside has a right to room once its
// front axle is level with the other's mirror before the apex, one on the outside once its front axle is ahead; on a straight
// a front wing beside the other's rear wheel is enough. Whoever has a right to room must be left a car's width to the edge.
// Whoever is behind must not hit what is in front of him, nor arrive so late that he takes the corner away from a car that
// has already turned in. Whoever is in front must leave him a chance: he is at fault when he crosses into the other's path
// so late that full braking could not have helped, moves over a second time or while braking, comes back onto the road like
// that, or brakes hard where nobody brakes and nothing is in his way. A car that spins or crawls is only held against the one
// who hits it if he saw it for two seconds and could easily have stopped; one that a third car pushed is held against nobody.
// Where it is not clear, it is a racing incident: a wrong penalty is worse than a missing one.
//
// It only watches: twenty times a second where every car is, kept for nine seconds, outside the race and its cars, so no
// driver and no physics can read it. All it ever writes is the penalty of the one at fault. What it knows carries the race's
// own clock, so when a flashback turns that back, everything after it is gone here too.
//
// cfg.collisions: 'off' (as well when it is not given), 'normal' or 'strict'; the menu's default is normal. Simulation races
// only: not in Arcade, which has no penalties, nor in time trial, qualifying or practice (their mode is 'tt').
// In a session with other players only the host judges (report; race.net.ruling, if there is one, passes it on).
(function simModule(G) {
  'use strict';
  const F1 = G.F1 = G.F1 || {};
  (G.F1simMods = G.F1simMods || []).push(simModule); // the race worker rebuilds the sim from these

  const HZ = 20, N = 180, SEEN = 100; // samples a second, how many are kept, how many a case looks back over
  const S = 0, D = 1, V = 2, W = 3, B = 4, BRK = 5, OFF = 6, POS = 7, HURT = 8, WHY = 9, NF = 10;
  const LV = 10, LD = 11, NX = 12; // (worked out when somebody asks)
  // S along the lap (m), D across it (m), V and W the speeds along and across (m/s), B the slip angle (9: turned round,
  // standing or out of the race), BRK the brake, OFF all wheels over the white line, POS the place, HURT the damage (0 to 1), WHY 1 when there is a reason
  // to go slowly: a yellow flag, the safety car, the way into the pits, damage, and in a case a slower car ahead.
  // LV the speed of the racing line there, LD its place across the road, NX the speed at which even a careful driver need not
  // brake yet for what is coming
  const P = {
    normal: {
      light: 3, // m/s: a touch slower than this, with nothing coming of it, is nothing
      band: 0.6, // m either way of a line that decides: in between nobody is blamed
      share: 0.7, // of the way the two came together sideways: this much of it is one car's doing
      room: 2.8, spare: 0.7, // m between a car and the edge, and of that beyond the other car: less left him nowhere to go (a car is 2 m wide)
      lap1: true, // milder in the first lap's pack
      free: true, // the one who was hit lost nothing by it: no penalty
    },
    strict: { light: 2, band: 0.35, share: 0.62, room: 3.1, spare: 1, lap1: false, free: false },
  };
  const ASK = 1, RULE = 4; // s after the contact: when it is looked at, and when it is ruled on
  const LATE = 1.5; // s more in a race with other players, for every contact: so long may the word of another hit in those 4 s be on its way
  const HURRY = 0.35, EASY = 0.8, WARY = 1.2; // s from seeing something to the brakes biting: nobody is faster; anybody manages; with time to spare
  const LEN = 5.6, WID = 2, MIRROR = 1.1; // a car's length and width; how far its mirrors are behind its front axle (m)

  const watch = new WeakMap(); // race -> what is known of it
  function of(race) {
    let w = watch.get(race);
    if (!w) watch.set(race, w = { k: 0, t: new Float64Array(N).fill(-1), rec: race.cars.map(() => new Float32Array(N * NF)), hits: [], cases: [] });
    return w;
  }
  const level = race => {
    const v = race.cfg && race.cfg.collisions;
    return race.mode === 'tt' || !race.sim || !v || v === 'off' || race.net && !race.net.host ? null : v === 'strict' ? P.strict : P.normal;
  };
  // (a guest keeps the record too: it says what the hit of its own car looked like there, see view)
  const kept = race => race.net ? race.mode !== 'tt' && race.sim && race.cfg && race.cfg.collisions && race.cfg.collisions !== 'off' : level(race);
  const wrapUp = (tr, s) => ((s % tr.L) + tr.L) % tr.L;
  const wrap = (tr, d) => { d = ((d % tr.L) + tr.L) % tr.L; return d > tr.L / 2 ? d - tr.L : d; };

  // ---------- watching ----------
  function step(race, yellowAt) {
    if (!race.green || !kept(race)) return;
    const p = level(race), w = of(race), last = w.k ? w.t[(w.k - 1) % N] : -1;
    if (race.time < last) back(race, w);
    else if (race.time - last < 1 / HZ - 1e-6) return;
    const q = w.k % N; w.t[q] = race.time; w.k++;
    for (let n = 0; n < race.cars.length; n++) {
      const c = race.cars[n], r = w.rec[n], o = q * NF, tr = race.track, i = c.loc.i, out = c.retired || c.incident || c.finished;
      r[o + S] = c.loc.s; r[o + D] = c.loc.d;
      r[o + V] = c.vx * tr.tx[i] + c.vy * tr.ty[i]; r[o + W] = c.vx * tr.nx[i] + c.vy * tr.ny[i];
      const cos = Math.cos(c.h) * tr.tx[i] + Math.sin(c.h) * tr.ty[i];
      r[o + B] = out || cos < 0.5 || c.speed < 4 ? 9 : c.speed > 5 ? Math.atan2(-Math.sin(c.h) * c.vx + Math.cos(c.h) * c.vy, Math.cos(c.h) * c.vx + Math.sin(c.h) * c.vy) : 0;
      r[o + BRK] = c.ctl.brake; r[o + OFF] = c.wheels.every(x => x.outside) ? 1 : 0; r[o + POS] = c.pos; r[o + HURT] = hurt(c);
      r[o + WHY] = r[o + HURT] > 0.1 || race.sc && (race.sc.state === 'deployed' || race.sc.state === 'ending') || c.scCap != null || yellowAt(race, c.loc.s) || (c.pitRequest || c.brain && c.brain.pit) && (((tr.pit.sIn - c.loc.s) % tr.L) + tr.L) % tr.L < 500 ? 1 : 0;
    }
    if (p) for (const x of w.cases) if (!x.done) ask(race, x, p);
  }
  const hurt = c => Math.max(c.wingDmg || 0, c.dm ? c.dm.failed ? 1 : 1 - (c.dm.paceK == null ? 1 : c.dm.paceK) : 0);
  // the race's clock went back: what came after has not happened (the penalty itself went back with the car)
  function back(race, w) {
    const t = race.time;
    while (w.k && w.t[(w.k - 1) % N] > t) { w.k--; w.t[w.k % N] = -1; }
    w.hits = w.hits.filter(h => h.t <= t); w.cases = w.cases.filter(x => x.t <= t);
    for (const x of w.cases) { if (x.askedAt > t) x.askedAt = Infinity; if (x.done && x.doneAt > t) { x.done = false; x.doneAt = Infinity; x.sec = 0; } for (const f of [x.spun, x.off, x.out]) if (f) f.forEach((v, k) => { if (v > t) f[k] = false; }); }
  }
  const row = (w, n, j) => { const o = ((w.k - 1 - j) % N) * NF; return w.rec[n].subarray(o, o + NF); };
  // a car's last samples, the newest first (as it was before the contact: at most a twentieth of a second old), with what the
  // road there asks for and whether a slower car was in his way (but: the other one of the case does not count)
  const CARE = 12; // m/s2: a third of what the brakes can do
  function past(race, w, n, but) {
    const out = [], tr = race.track, c = race.cars[n], line = c.brain && c.brain.prof || tr.prof, M = Math.round(420 / tr.ds), skip = Math.max(1, Math.round(6 / tr.ds));
    for (let j = 0; j < SEEN && j < w.k; j++) {
      if (w.t[(w.k - 1 - j) % N] < 0) break;
      const q = Array.from(row(w, n, j)), i = Math.floor(wrapUp(tr, q[S]) / tr.ds) % tr.N;
      q[LV] = line ? line[i] : 90; q[LD] = tr.line.off[i]; let nx = q[LV] * q[LV];
      if (line) for (let k = 0; k < M; k += skip) { const v = line[(i + k) % tr.N]; nx = Math.min(nx, v * v + 2 * CARE * k * tr.ds); }
      q[NX] = Math.sqrt(nx);
      if (!q[WHY]) for (let k = 0; k < race.cars.length; k++) if (k !== n && k !== but) { const h = row(w, k, j), g = wrap(tr, h[S] - q[S]); if (g > 0 && g < Math.max(15, q[V] * 1.2) && Math.abs(h[D] - q[D]) < 2.6 && h[V] < q[V] + 1) { q[WHY] = 1; break; } }
      out.push(q);
    }
    return out;
  }
  // for how many samples up to now the one behind saw the car in front as an obstacle: out of hand or much slower than
  // himself, not behind a bend and not behind a third car
  function inSight(race, w, front, back) {
    const tr = race.track; let j = 0;
    for (; j < SEEN && j < w.k && w.t[(w.k - 1 - j) % N] >= 0; j++) {
      const f = row(w, front, j), b = row(w, back, j), g = wrap(tr, f[S] - b[S]);
      if (!(Math.abs(f[B]) > 0.35 || f[V] < 0.7 * b[V]) || f[OFF] || g < 0 && j > 6) break;
      let turn = 0; for (let m = 0; m < g; m += tr.ds) turn += tr.kap[Math.floor(wrapUp(tr, b[S] + m) / tr.ds) % tr.N] * tr.ds;
      if (Math.abs(turn) > 0.6 || race.cars.some((c, k) => { if (k === front || k === back) return false; const h = row(w, k, j), q = wrap(tr, h[S] - b[S]); return q > 0 && q < g && Math.abs(h[D] - f[D]) < 2; })) break;
    }
    return j;
  }

  // ---------- a contact (js/race.js carCollide; power: the closing speed, m/s) ----------
  function contact(race, a, b, power) {
    const p = level(race); if (!p || !race.green) return;
    // (several players: nobody answers for what the AI did with his car, js/netsim.js)
    const x = open(race, a, b, power, p, 0), N = race.net; if (x && N && N.dim && (N.dim(a, b) || N.dim(b, a))) { x.fault = null; x.why = AI_DROVE; }
  }
  const AI_DROVE = 'the AI held the wheel of a player\'s car';
  function open(race, a, b, power, p, far, at) { // (at: when they touched, if that was a while ago)
    if (a.inPit || b.inPit || a.finished || b.finished) return null;
    const w = of(race), t = race.time, when = at == null ? t : at;
    const old = w.cases.find(x => !x.done && (x.a === a && x.b === b || x.a === b && x.b === a));
    const mark = () => { w.hits = w.hits.filter(h => t - h.t < 8); w.hits.push({ t: when, a, b, power }); }; // (doubt asks for those up to 2 s before a touch, 5.5 s after it)
    // (the same two again: one matter. What was only a touch before the hit does not decide who caused the hit)
    if (old && (old.power >= 2.5 || power < 2 * old.power)) { old.power = Math.max(old.power, power); mark(); return old; }
    if (old) w.cases.splice(w.cases.indexOf(old), 1);
    const { A, Z, r } = look(race, w, a, b, p, far, when);
    const x = { a, b, t, at: when, power, far, lap: Math.max(a.lap, b.lap), askedAt: Infinity, done: false, doneAt: Infinity, sec: 0, fault: null, why: '', pack: 0, spun: [false, false], off: [false, false] };
    x.pack = race.cars.filter(c => !c.retired && Math.abs(wrap(race.track, c.loc.s - a.loc.s)) < 30).length;
    x.why = r.why; x.fault = r.fault === 0 ? a : r.fault === 1 ? b : null; x.meant = !!r.meant;
    x.was = { a: A[0] || null, b: Z[0] || null }; x.out = [false, false];
    mark(); if (w.cases.length > 200) w.cases = w.cases.filter(q => !q.done || q.fault);
    w.cases.push(x); return x;
  }

  // was this car hit by a third one in the two seconds before
  const pushed = (w, c, o, when) => w.hits.some(h => h.t <= when && when - h.t < 2 && h.power >= 2.5 && (h.a === c && h.b !== o || h.b === c && h.a !== o));
  // the last seconds of the two up to the newest sample, and what the judgement makes of them
  function look(race, w, a, b, p, far, when) {
    const ia = race.cars.indexOf(a), ib = race.cars.indexOf(b), A = past(race, w, ia, ib), Z = past(race, w, ib, ia), first = A.length && wrap(race.track, A[0][S] - Z[0][S]) >= 0;
    return { A, Z, r: F1.Stewards.judge(race.track, A, Z, { p, far, pushedA: pushed(w, a, b, when), pushedB: pushed(w, b, a, when), pace: F1.Car.paceKey(a.spec), grip: Math.max(a.wetness || 0, b.wetness || 0) > 0.05 ? 0.7 : 1, sight: first ? inSight(race, w, ia, ib) : inSight(race, w, ib, ia) }) };
  }

  // ---------- the judgement: two cars' last seconds, the newest sample first -> { fault: 0, 1 or null, why } ----------
  function judge(tr, A, Z, o) {
    const p = o.p, band = p.band + (o.far || 0), no = why => ({ fault: null, why });
    if (A.length < 20 || Z.length < 20) return no('too soon after the start to tell');
    const cars = [A, Z], a = A[0], z = Z[0];
    const lost = X => { for (let j = 0; j < 14; j++) if (Math.abs(X[j][B]) > (X[j][V] < 12 ? 0.6 : 0.35)) return true; return false; }; // (round a hairpin a car stands across its way a little)
    if (o.pushedA || o.pushedB) return no('one of them had just been hit by a third car');
    // (put back on the road, or a jump in what another computer said of it)
    let n = Math.min(A.length, Z.length);
    for (const X of cars) for (let j = 0; j + 1 < n; j++) if (Math.abs(wrap(tr, X[j][S] - X[j + 1][S])) > 8 || Math.abs(X[j][D] - X[j + 1][D]) > 1.5) n = j + 1;
    if (n < 20) return no('one of them was put back on the road'); // (further back: what was before that does not count)
    const ds = j => wrap(tr, A[j][S] - Z[j][S]); // (how far the first is ahead of the second)
    const lead = ds(0) >= 0 ? 0 : 1, rear = 1 - lead, gap = Math.abs(ds(0)), side = Math.abs(a[D] - z[D]);
    const e = Math.sign(z[D] - a[D]) || 1, T = 14; // (which side the second is on; the way sideways is taken over 0.7 s)
    const to = [(a[D] - A[T][D]) * e, (Z[T][D] - z[D]) * e]; // (how far each moved towards the other)
    const F = cars[lead], R = cars[rear], behind = j => (lead === 0 ? ds(j) : -ds(j)); // (how far the rear one was behind, j samples ago)
    const fromBack = gap > 0.72 * LEN && side < WID - 0.2;
    // Could he have braked? Had the rear one begun to brake as hard as the car can, react seconds after the moment j: how close
    // he would have come (m; below 0: they touch all the same; 0.88: what drivers get out of the brakes on a real road). After the contact the front one is taken to slow as he did
    const spared = (j, react) => {
      const dt = 1 / HZ, aF = Math.max(0, (F[Math.min(6, n - 1)][V] - F[0][V]) / (Math.min(6, n - 1) * dt)); let v = R[j][V], g = behind(j) - LEN, low = g, vF = F[j][V];
      for (let k = 0; k < j + 60; k++) {
        const i = j - k; vF = i >= 0 ? F[i][V] : Math.max(0, vF - aF * dt);
        if (k * dt < react) v = i >= 0 ? R[i][V] : v; else v = Math.max(0, v - 0.88 * o.grip * (F1.GGV ? F1.GGV.brkZone(o.pace, v) : 18 + 0.0045 * v * v) * dt);
        g += (vF - v) * dt; low = Math.min(low, g); if (i <= 0 && v <= vF) break;
      }
      return low;
    };
    // --- a car out of hand or far too slow: whoever saw it for two seconds and hits it is at fault, nobody else ---
    if (lost(R)) return no('one of them was already out of control');
    // (not slow of himself, but braking like the other should have: from the same speed, in his sight. Then it is a matter of
    // whether that one had the time, or the later somebody braked the sooner he would be excused)
    let from = -1; for (let j = 0; j < 60 && j < n && behind(j) < 90; j++) if (F[j][BRK] > 0.3) from = j; else if (from >= 0 && j > from + 8) break; // (on and off the brakes is one braking)
    const together = from >= 0 && !lost(F) && F[from][V] > 0.75 * R[from][V], crawl = F[Math.min(20, n - 1)][V] < 0.5 * R[Math.min(20, n - 1)][V];
    // (far below what the road there allows: he had to stop. Nobody is blamed who had kept his distance and yet could not)
    if (together && fromBack && F[0][V] < 0.6 * F[0][LV] && behind(from) - LEN > 0.4 * R[from][V] && spared(from, EASY) < 0.5) return no('the car in front had to stop, the other could just not');
    if (lost(F) || crawl && !together) {
      return o.sight >= 40 && n > 40 && R[0][V] > F[0][V] && spared(40, EASY) > 3 ? { fault: rear, why: 'ran into a slow car he had seen for seconds' } : no(lost(F) ? 'one of them was already out of control' : 'the car in front was much too slow');
    }
    // the moment the front one came into the path of the one behind (or the other way round), -1: they were in one line all along
    let into = -1; for (let j = 0; j < n; j++) if (Math.abs(F[j][D] - R[j][D]) >= WID - 0.2) { into = Math.max(0, j - 1); break; }
    const back = i => cars[i].some((q, j) => j < 40 && q[OFF]); // (off the road in the last two seconds)
    for (const i of [0, 1]) if (back(i)) {
      const k = 1 - i, late = !fromBack || into >= 0 && spared(into, HURRY) < 0, clear = !back(k) && (lead === i || !fromBack) && late && (to[i] > 1.2 || fromBack) && Math.abs(to[k]) < 0.5 && !cars[i][0][OFF];
      return clear ? { fault: i, why: 'came back onto the road into the other' } : no('one of them was coming back onto the road');
    }
    if (a[OFF] || z[OFF]) return no('off the road');
    // the road there: bends (1/m, the sharpest between 30 m back and 40 m on, apex: how far ahead it is), and what comes in the next 200 m
    const i0 = Math.floor((((a[S] % tr.L) + tr.L) % tr.L) / tr.ds), at = m => (((i0 + Math.round(m / tr.ds)) % tr.N) + tr.N) % tr.N;
    let K = 0, apex = 0, next = 0; for (let m = -30; m <= 200; m += tr.ds) { const k = tr.kap[at(m)]; if (m <= 40 && Math.abs(k) > Math.abs(K)) { K = k; apex = m; } next = Math.max(next, Math.abs(k)); }
    const bend = Math.abs(K) > 1 / 350 && Math.min(a[LV], z[LV], A[T][LV], Z[T][LV]) < 80, inside = Math.sign(K); // (one taken flat out is no corner)

    // --- into the back of the car in front ---
    if (fromBack) {
      const hit = R[0][V] > F[0][V] || R[4][V] > F[4][V] + 1 ? { fault: rear, why: 'ran into the back of the car in front' } : no(Math.abs(K) > 1 / 25 ? 'they touched at a crawl in the hairpin' : 'no closing speed');
      // the brake test: brakes on for a fifth of a second or longer, no corner ahead that asks for it, nothing in his way
      // (and none that asked for it when he began: to end up slower than the corner needs is no brake test)
      const odd = q => q[BRK] > 0.3 && q[V] > 8 && q[NX] > 1.15 * q[V] && !q[WHY];
      let j = 0; while (j < 10 && !odd(F[j])) j++;
      let test = j; while (test < n && odd(F[test])) test++;
      let began = test - 1; while (began >= 0 && began + 1 < n && F[began + 1][BRK] > 0.3) began++;
      // (the other one on the brakes sooner than he can have seen it: there was something for both to brake for)
      let both = false; for (let q = began; q >= 0 && q > began - 7; q--) if (R[q][BRK] > 0.3) both = true;
      if (test - j >= 4 && odd(F[began]) && !both) {
        if (spared(test - 1, HURRY) < 0) return { fault: lead, why: 'braked hard where nobody brakes, right in front of the other' };
        return spared(test - 1, EASY) > 1 ? hit : no('the car in front braked where there is no corner');
      }
      if (into < 0) return hit;
      // (they came into one line only on the way: by whose doing?)
      const u = Math.min(into + 14, n - 1), v = Math.max(into - 6, 0), g = Math.sign(R[u][D] - F[u][D]) || 1;
      const mF = Math.max(0, (F[v][D] - F[u][D]) * g), mR = Math.max(0, (R[u][D] - R[v][D]) * g), sum = mF + mR;
      if (mR >= p.share * sum) return { fault: rear, why: 'pulled in behind too close and ran into the car in front' };
      if (mF < p.share * sum) return no('both changed their line');
      const fair = spared(into, EASY) > 0.5, wide = spared(into, WARY) > 0.5; // (one clean move with time enough is his good right)
      const off = q => F[q][D] - F[q][LD], own = (q, w) => (F[q][D] - F[w][D]) * g > 1 && (off(q) - off(w)) * g > 0.7; // (a move of his own from w to q, not the racing line's)
      let on = -1; for (let q = v; q < n && F[q][BRK] > 0.3; q++) on = q; // (where he began to brake)
      if (!wide && on > v && own(v, on)) return { fault: lead, why: 'moved over while braking' };
      // (moves count on the way to the braking point only: to go wide before a corner and to turn in is one line through it)
      let m = v; for (let q = 0, l = 0; q < n && q - l <= HZ; q++) if (F[q][BRK] > 0.3 || F[q][LV] < 80 && Math.abs(tr.kap[Math.floor(wrapUp(tr, F[q][S]) / tr.ds) % tr.N]) > 1 / 350) { l = q; m = Math.max(m, q); }
      let turn = m; for (let q = m; q < n; q++) if (F[q][D] * g < F[turn][D] * g) turn = q; // (where the last move began)
      if (!wide) for (let q = turn; q < n; q++) if (own(q, turn) && behind(turn) < 45 && own(m, turn)) return { fault: lead, why: 'moved a second time to defend' };
      if (fair) return hit;
      // (in a corner the one in front may take his line. Whoever was behind him when he braked for it, and had the time, must be able to follow)
      if (bend && !own(v, u) && from >= 0 && behind(from) > LEN && spared(from, EASY) > 0.5) return { fault: rear, why: 'came too late and ran into the car in front in the corner' };
      if (!bend && spared(into, HURRY) < 0) return { fault: lead, why: 'crossed right in front of the other, who could not have braked in time' };
      return no(bend ? 'the car in front took his line into the corner' : 'the car in front moved across, the other could just have braked');
    }

    // --- side by side ---
    // late: a car length back a second ago, much faster, and now beside the other
    const late = i => { const back1 = (i === 0 ? -1 : 1) * ds(24); return back1 > 0.9 * LEN && cars[i][T][V] > cars[1 - i][T][V] + 2; };
    const sum = Math.max(0, to[0]) + Math.max(0, to[1]); if (sum < 0.25) return no('nobody moved over');
    const m = to[0] >= to[1] ? 0 : 1, q = 1 - m, M = cars[m], O = cars[q], sg = m === 0 ? e : -e; // (m moved over towards q, on the side sg)
    const ahead = j => (q === 0 ? ds(j) : -ds(j)); // (how far the other one's axle was in front of the mover's)
    // the late one on the inside goes wide into the other before the corner's sharpest point: he did not make it
    const missed = i => bend && late(i) && Math.sign(cars[1 - i][0][D] - cars[i][0][D]) === -inside && apex > -12 && to[i] > 0.5;
    if (to[m] < p.share * sum) return missed(m) && !missed(q) ? { fault: m, why: 'came too late and did not make the corner' } : missed(q) && !missed(m) ? { fault: q, why: 'came too late and did not make the corner' } : no('both moved towards each other');
    const need = !bend ? -0.62 * LEN : sg === inside ? -MIRROR : 0; // (the other is on the inside: to the mirror; outside: level)
    const right = ahead(4) > need + band && ahead(8) > need - 0.3 ? 1 : ahead(4) < need - band ? -1 : 0;
    const edge = sd => { const h = tr.edge ? tr.edge[sd > 0 ? 1 : 0][i0] : tr.hwA[i0], wall = tr.barr ? tr.barr[sd > 0 ? 1 : 0][i0] : 1e9; return Math.min(h, wall); };
    // what the mover left between himself and the edge on the other's side, and what of it the other still had beyond him
    const room = edge(sg) - (M[0][D] * sg + WID / 2), spare = edge(sg) - (O[0][D] * sg + WID / 2), none = room < p.room || spare < p.spare;
    if (missed(m)) return { fault: m, why: 'came too late and did not make the corner' };
    if (right > 0) {
      const cut = !bend && M[0][W] * sg > 2.5 && Math.abs(to[q]) < 0.4;
      if (cut) return { fault: m, why: 'swerved into the car beside him', meant: Math.abs(ahead(4)) < 0.6 * LEN && none };
      if (none) return { fault: m, why: ahead(0) > 0.6 * LEN ? 'moved over into the car ahead of him' : bend ? sg === inside ? 'turned in on a car beside him' : 'left no room at the exit of the corner' : 'pushed the car beside him off the road' };
      return no('there was room left');
    }
    // (nobody beside him with a right to be there: he may take his line. The other put his nose where the door was closing)
    if (right < 0 && bend && late(q)) return { fault: q, why: 'came too late and put his nose where there was no room' };
    return no(right < 0 ? 'the other was not far enough alongside' : 'too close to call who had the corner');
  }

  // ---------- the ruling ----------
  const names = (race, x) => [x.a, x.b].map(c => (race.net && race.net.label ? race.net.label(c) : c.driver.code)).join(' AND ');
  const say = (race, type, car, text, extra) => race.events.push(Object.assign({ t: race.time, type, car, text }, extra));
  // (a contact in a race with other players: their machines may still tell of another hit)
  const room = (race, x) => !!(race.net || x.told);
  // what it did to one of the two (0 or 1), from just before the contact to now, or to the moment a third car hits him: what
  // comes of that is a matter of its own. (By the record at the moment of that touch, however late it is told)
  function harm(race, x, k) {
    const c = k ? x.b : x.a, o = k ? x.a : x.b, was = k ? x.was.b : x.was.a; if (!was) return { places: 0, dmg: 0 };
    const w = of(race), from = x.at == null ? x.t : x.at; let end = room(race, x) ? from + RULE : Infinity, j = 0; // (from: when they touched, js/netsim.js may tell it later)
    for (const h of w.hits) if (h.t > from && h.power >= 2.5 && (h.a === c && h.b !== o || h.b === c && h.a !== o)) end = Math.min(end, h.t);
    while (j < N - 1 && j < w.k - 1 && w.t[(w.k - 1 - j) % N] > end) j++;
    const q = end < Infinity ? row(w, race.cars.indexOf(c), j) : null, by = t => !!t && t <= end;
    return { places: Math.max(0, (q ? q[POS] : c.pos) - was[POS]), dmg: (q ? q[HURT] : hurt(c)) - was[HURT], spun: by(x.spun[k]), off: by(x.off[k]), out: !!(c.retired || c.incident) && by(x.out[k]) };
  }
  function ask(race, x, p) {
    const age = race.time - x.t, tr = race.track;
    const mark = (f, k, is) => { if (is && !f[k]) f[k] = race.time; }; // (when it was first so)
    [x.a, x.b].forEach((c, k) => { mark(x.spun, k, Math.cos(c.h) * tr.tx[c.loc.i] + Math.sin(c.h) * tr.ty[c.loc.i] < 0.2); mark(x.off, k, c.wheels.every(w => w.outside)); mark(x.out, k, c.retired || c.incident); });
    const worth = () => x.power >= p.light || [0, 1].some(k => { const h = harm(race, x, k); return h.spun || h.out || h.dmg > 0.05 || h.places >= 2; });
    if (age >= ASK && x.askedAt === Infinity && !unsure(x) && worth()) { x.askedAt = race.time; say(race, 'steward', x.a, 'UNDER INVESTIGATION', { other: x.b, names: names(race, x) }); if (race.net && race.net.ruling) race.net.ruling(x, true); }
    // (what another player's machine tells comes late: a hit by a third car within the 4 s must be known by then, also when
    // both cars of this contact run on the host's machine. What came of it is counted up to the 4 s all the same, see harm)
    if (age >= RULE && (!room(race, x) || race.time >= x.at + RULE + LATE)) rule(race, x, p);
  }
  // what it costs: [seconds, why]
  function price(x, h, p, again) {
    const heavy = h.spun || h.out || h.dmg > 0.12 || h.places >= 3, any = heavy || h.off || h.dmg > 0.03 || h.places >= 1 || x.power >= 6;
    let sec = heavy ? 10 : any || !p.free ? 5 : 0; if (!sec) return [0, x.why + ', and nothing came of it'];
    if (heavy && (x.meant || again)) sec = 20; // (on purpose, or the second heavy one by the same driver)
    if (p.lap1 && x.lap <= 1 && x.pack >= 5) sec = sec === 20 ? 10 : sec === 10 ? 5 : 0;
    return [sec, sec ? x.why : x.why + ', in the first lap\'s pack'];
  }
  function rule(race, x, p) {
    x.done = true; x.doneAt = race.time;
    if (x.askedAt === Infinity) return; // (a light touch: nobody heard of it)
    const w = of(race); if (room(race, x) && x.fault) doubt(w, x);
    const H = [harm(race, x, 0), harm(race, x, 1)], h = H[x.fault === x.a ? 1 : 0];
    let sec = 0;
    if (x.fault && !unsure(x)) {
      const again = w.cases.some(q => q !== x && q.done && q.fault === x.fault && q.sec >= 10);
      [sec, x.why] = price(x, h, p, again);
    }
    x.sec = sec; x.harm = H;
    if (sec) {
      x.fault.penalty += sec;
      if (race.net && race.net.humans.includes(x.fault)) race.net.penalty(x.fault, sec); // (a player's car keeps the host's share apart)
      say(race, 'penalty', x.fault, 'CAUSING A COLLISION, +' + sec + ' SEC', { other: x.fault === x.a ? x.b : x.a, sec });
    } else say(race, 'steward', x.a, 'RACING INCIDENT, NO ACTION', { other: x.b, names: names(race, x) });
    if (race.net && race.net.ruling) race.net.ruling(x);
  }
  // the race is over: what is still open is ruled on before the result is made
  function close(race) { const p = level(race), w = p && watch.get(race); if (w) for (const x of w.cases) if (!x.done) { ask(race, x, p); if (!x.done) { if (x.askedAt === Infinity && !unsure(x) && x.power >= p.light) x.askedAt = race.time; rule(race, x, p); } } }

  // Multiplayer, on the host only: one machine's own account of a hit between its car and another's (js/netsim.js 'imp').
  // power: what it changed its car's speed by, m/s. The matter is opened by the first account, but nobody hears of it before
  // the owners of both cars have told theirs. An account can be made up: it counts only from the machine that drives the car,
  // for two cars that are near each other here as well, and of two accounts the milder one says how hard it was.
  // Positions come over the line, so what decides needs 0.4 m more.
  // at: when they touched, on the race's clock. An account is told when the hit is over and takes its time to come, and what
  // is judged is how the two drove before it, not where they flew after it
  const NEAR = LEN + 8; // m between the middles of the two cars: so far out may another machine's car stand here
  function report(race, own, rem, by, power, at, seen) {
    const p = level(race); if (!p || !race.green || !race.net || !own || !rem || own === rem || race.net.who[own.id] !== by || !(power >= 0 && power < 150)) return;
    const x = then(race, of(race), own, rem, at, () => open(race, own, rem, power, p, 0.4, at)); if (!x) return;
    x.told = x.told || new Map(); x.seen = x.seen || new Map(); if (!x.seen.has(own)) x.seen.set(own, seen); // (what they saw of the touch it began with)
    x.told.set(own, Math.max(power, x.told.get(own) || 0)); x.far = x.far || 0.4; x.power = Math.min(...x.told.values());
  }
  // And nobody is punished unless both owners' pictures of it, and the host's, blame the same one. seen: the car at fault as
  // this owner's machine has it (view), null for nobody, or when that machine cannot tell; none where both cars run on the host's
  function doubt(w, x) {
    let why = x.seen && [...x.seen.values()].some(c => c !== x.fault) ? 'the two machines did not see it the same way' : '';
    // (the word of a third car's hit may have come after the matter was opened)
    if (pushed(w, x.a, x.b, x.at) || pushed(w, x.b, x.a, x.at)) why = 'one of them had just been hit by a third car';
    if (why) { x.fault = null; x.why = why; }
  }
  // Runs f with the record as it was at the time at; null when that is no longer known, or the two were not near each other
  function then(race, w, a, b, at, f) {
    const k = w.k; while (w.k && w.t[(w.k - 1) % N] >= at) w.k--;
    const ok = w.k && k - w.k < N - SEEN, p = ok && row(w, race.cars.indexOf(a), 0), q = ok && row(w, race.cars.indexOf(b), 0);
    try { return ok && Math.hypot(wrap(race.track, p[S] - q[S]), p[D] - q[D]) < NEAR ? f() : null; } finally { w.k = k; }
  }
  // On every machine, for a hit of its own car: who caused it, by this machine's picture alone? The car, or null. Nothing is
  // opened or punished by it. power as above; it is kept, for the next hit of the same car (see pushed)
  function view(race, own, rem, power, at) {
    if (!race.green || !kept(race)) return null;
    const w = of(race), p = race.cfg.collisions === 'strict' ? P.strict : P.normal, r = then(race, w, own, rem, at, () => look(race, w, own, rem, p, 0.4, at).r);
    if (!level(race)) { w.hits = w.hits.filter(h => race.time - h.t < 6); w.hits.push({ t: at, a: own, b: rem, power }); }
    return !r || r.fault == null ? null : r.fault ? rem : own;
  }
  const unsure = x => x.far && !(x.told && x.told.size > 1); // (only one of the two felt it)

  F1.Stewards = { step, contact, report, view, close, judge, price, P, log: race => (watch.get(race) || { cases: [] }).cases };
})(typeof window !== 'undefined' ? window : globalThis);
