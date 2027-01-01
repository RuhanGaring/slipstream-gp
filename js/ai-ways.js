// The ways on: each one tried, driven a few seconds ahead between the other cars, and what it is worth.
(function simModule(G) {
  'use strict';
  (G.F1simMods = G.F1simMods || []).push(simModule);
  const F1 = G.F1;
  const U = F1.U;
  const { P, DRIVERS, WN, WF, WH, WR, WL, WQ } = F1.AITune;
  const { lineBend, bendV, edgeOf, laneTable, laneK, across, slopeOf, turnIn, isPerson } = F1.AIRoad;
  const { paceOf } = F1.AIDriver;
  const { brakesOf, brakesAt, engineOf, pull, liftOf, lift, towOf, envOf } = F1.AIPedals;
  const { aimAt, shallow } = F1.AIWheel;
  const { ways } = F1.AIOwn;
  const { yieldsTo, hazard } = F1.AILook;
  const { careFor, moreGap } = F1.AICare;

  // (a car on the inside of a hairpin is 7 m long measured along the middle of the road, and the gap to the next one that much shorter)
  const along = (tr, i, y) => Math.max(0.55, Math.min(1.5, 1 - tr.kap[i] * y));
  const SEP = 3.35; // a car's width and a margin, middle to middle (m)
  const wT = new Float64Array(WN + 1);
  // (the care around each of them and the longer gap behind it, s: none but for a person's car, js/ai-care.js)
  const wCare = new Float64Array(WR);
  const wMore = new Float64Array(WR);
  const wS = new Float64Array(WR * (WN + 1)), wY = new Float64Array(WR * (WN + 1)), wV = new Float64Array(WR * (WN + 1)), wO = new Array(WR).fill(null), wW = new Float64Array(WR), wLag = new Float64Array(WR), wGap = new Float64Array(WR), wCut = new Float64Array(WR), wDy = new Float64Array(WR), wK = new Int32Array(WR);
  // (the way being tried, the best so far, and what each driver last decided: the others see him set off on it and count on it,
  // and his own pedals follow it. Place, side, speed and the braking a car ahead asks for, at each step)
  let wNow = new Float64Array(4 * (WN + 1)), wBest = new Float64Array(4 * (WN + 1)), wMine = new Float64Array(4 * (WN + 1)), wRisk = 0;
  // The lane beside other cars, the same for the car on the road (plan) and for the rollouts: a car's width and a margin to
  // each. The cars that are level now come first, then those that are about to be, then where he would like to be: a wish to be
  // to the right of the car ahead never moves him over into the one beside him. Between two that leave too little he keeps to the middle
  const LN = { a: 0, b: 0, c: 0, d: 0, lo: 0, hi: 0, sq: false };
  const laneNew = () => { LN.a = LN.c = -1e9; LN.b = LN.d = 1e9; };
  // (another car at y, g metres ahead, on the driver's left or right, closing at cl; room: what it is left)
  function laneCar(g, y, right, cl, len, room) {
    // (cl: how fast the two come together. One going away is not arriving beside him: a leader still flat out at 275 km/h had his lane closed by a car 15 m
    // behind that was braking already, turned back across the road, slid and missed the corner)
    if (Math.abs(g) > 7.5 + P.sepLook * Math.max(0, cl)) return;
    if (Math.abs(g) < len + 0.6) { if (right) LN.b = Math.min(LN.b, y - room); else LN.a = Math.max(LN.a, y + room); }
    else if (right) LN.d = Math.min(LN.d, y - room); else LN.c = Math.max(LN.c, y + room);
  }
  function laneSet(lo, hi) {
    let { a, b, c, d } = LN; LN.sq = false;
    if (a > b) { a = b = (a + b) / 2; LN.sq = true; }
    c = Math.max(a, Math.min(c, b)); d = Math.min(b, Math.max(d, a)); if (c > d) { c = d = (c + d) / 2; LN.sq = true; }
    lo = Math.max(c, Math.min(lo, d)); hi = Math.min(d, Math.max(hi, c)); if (lo > hi) lo = hi = (lo + hi) / 2;
    LN.a = c; LN.b = d; LN.lo = lo; LN.hi = hi;
  }
  // The same way across the road for a forecast: h seconds on from y, sloping p across the road, at v, in the lane lo to hi; at: the place on the road.
  // He steers a circle to the place he aims at (aimAt), which in the road's own terms is a spring and a damper: y'' = 2 (A - y - L y') / L^2, solved as it stands,
  // plus what the road ahead bends more or less than here, and never more of a turn than the tyres hold (P.sameA of the plan's)
  const SW = { y: 0, p: 0 }; let wSince = 1e9; // (wSince: how long ago the race started, for the shallow way off the grid)
  function sideStep(tr, prof, at, y, p, v, h, lo, hi, beside, T) {
    const N = tr.N, off = tr.line.off, K = tr.kap, E = edgeOf(tr), L = P.look0 + P.lookV * v; let D = v * h; const m = Math.min(4, Math.ceil(D / (0.7 * L))) || 1; D /= m;
    for (let q = 0; q < m; q++, at += D / tr.ds) {
      const a0 = Math.max(0, Math.round(at)), n = L / tr.ds, i = a0 % N, j = (a0 + Math.round(n)) % N, want = U.clamp(U.clamp(off[j], lo, hi), -E.LL[j], E.RL[j]); let A = aimAt(tr, want, i, j, y, L, v, beside, shallow(wSince + T)); const free = A === want;
      const k0 = K[i], kr = 0.4375 * K[(a0 + Math.round(n / 8)) % N] + 0.3125 * K[(a0 + Math.round(n * 3 / 8)) % N] + 0.1875 * K[(a0 + Math.round(n * 5 / 8)) % N] + 0.0625 * K[(a0 + Math.round(n * 7 / 8)) % N];
      const k = 2 * (A - y - L * p) / (L * L) + kr, km = P.sameA * prof.mu * (prof.muAt ? prof.muAt[i] : 1) * (9.81 + prof.kA * v * v) / Math.max(25, v * v);
      if (k > km || k < -km) { const a = (k > 0 ? km : -km) - k0; y += p * D + a * D * D / 2; p += a * D; continue; }
      A += (kr - k0) * L * L / 2; const x = D / L;
      if (free) { const e = Math.exp(-x), c = Math.cos(x) * e, d = Math.sin(x) * e, w = y - A, u = L * p; y = A + w * c + (w + u) * d; p = (u * c - (2 * w + u) * d) / L; }
      else { const c = (A - y) / L, e = Math.exp(-2 * x); y += c * D + (p - c) * (1 - e) * L / 2; p = c + (p - c) * e; } // (as far over as he goes at a time: the place moves on with him)
    }
    SW.y = y; SW.p = p;
  }
  const bT = new Float64Array(WQ.length), bY = new Float64Array(WQ.length); let bY0 = 0;
  function ownTrack(t, off, N, ds, i, least, s, v, e, turn) {
    const t0 = wT[t], y = off[(i + Math.max(least, Math.round(s / ds))) % N] + e;
    for (let k = 0; k < WQ.length; k++) { const u = t + WQ[k]; if (u > WN) break; const T = bT[k] = wT[u] - t0, O = off[(i + Math.max(least, Math.round((s + v * T) / ds))) % N]; bY[k] = across(y, e, O + e + turn, O, 1, 3.5 * T); }
    bY0 = off[(i + Math.max(least, Math.round(s / ds))) % N] + e + U.clamp(turn, 0, 0);
  }
  function brakeFor(q, t, s, v, len, margin, brk) {
    const x = q * (WN + 1), t0 = wT[t]; let a = 0;
    for (let k = 0; k < WQ.length; k++) {
      const u = t + WQ[k]; if (u > WN) break;
      const T = bT[k]; if (Math.abs(bY[k] - wY[x + u]) > 2.1) continue;
      const D = Math.max(0.2, wS[x + u] - wLag[q] - s - len - Math.min(margin, 2 + 0.05 * wV[x + u])); let n = 2 * (v * T - D) / (T * T);
      if (n * T > v) n = v * v / (2 * D); if (n > a) a = n;
    }
    // (still in his tracks: whatever he means to do, he goes no nearer than he could brake for if the way past does not open)
    if (Math.abs(bY0 - wY[x + t]) < 2.1) {
      const c = v - wV[x + t], D = wS[x + t] - wLag[q] - s - len - 0.5; let n = c > 0 ? Math.max(0, wV[x + t] - wV[x + t + 2]) / (wT[t + 2] - t0) + c * c / (2 * Math.max(0.3, D)) : 0; if (c > 0 && wV[x + t] > wV[x + t + 2]) {
        // (not as hard as he does and at the same moment, a row of cars doing that stops a car's length earlier with each: hard enough not to be on him where he is at his slowest)
        const aq = (wV[x + t] - wV[x + t + 2]) / (wT[t + 2] - t0); let w = wV[x + t + 2]; for (let u = t + 3; u <= WN && wV[x + u] < w; u++) w = wV[x + u];
        n = Math.min(n, (v * v - w * w) / (2 * Math.max(0.3, D - P.rowT * v + (wV[x + t] * wV[x + t] - w * w) / (2 * aq))));
      } if (n > P.wayOut * brk && n > a) a = n;
    }
    return a;
  }
  // where the cars round this one will be: as each has decided, or else on its own plan, in the room it keeps now, behind
  // whoever is ahead of it in its lane
  function reckon(race, car, b, T, nerve) {
    const tr = race.track, N = tr.N, off = tr.line.off, E = edgeOf(tr), R = WN + 1, near = d => (d < 0 ? -1.5 * d : d); let n = 0;
    // (the nearest, front to back)
    for (let q = 0; q < b.near.length; q++) {
      const d = b.nds[q]; if (d > 90 || d < -28 || b.near[q].inPit) continue;
      let p = n < WR ? n++ : WR; for (; p > 0 && near(b.nds[wK[p - 1]]) > near(d); p--) if (p < WR) wK[p] = wK[p - 1];
      if (p < WR) wK[p] = q;
    }
    wK.subarray(0, n).sort((x, y) => b.nds[y] - b.nds[x]);
    for (let r = 0; r < n; r++) wO[r] = b.near[wK[r]];
    for (let r = 0; r < n; r++) {
      const o = wO[r], c = o.brain, g = b.nds[wK[r]], row = r * R, human = isPerson(race, o), i = o.loc.i, stop = hazard(b, o), pr = c && c.prof || b.prof, kO = stop ? 1 : human ? 0.95 : c.kCor; let len = o.spec.len / along(tr, i, o.loc.d);
      let s = g, y = o.loc.d, v = Math.max(0, o.speed); wLag[r] = 0; wCare[r] = careFor(race, o); wMore[r] = moreGap(race, o); wS[row] = s; wY[row] = y; wV[row] = v;
      // (what being ahead of it is worth: the place, and the time a slower car would cost from behind it. Nothing for a car on another
      // lap, one that waves this one by or one that is stopped)
      wW[r] = stop || Math.abs(o.dist - car.dist) > tr.L * 0.5 || yieldsTo(race, o, car) ? 0 : DRIVERS.attack * P.wayPos * (0.6 + 0.8 * nerve) + (P.wayPos ? P.wayPace * U.clamp(paceOf(car) / Math.max(1, paceOf(o)) - 1, 0, 0.04) : 0);
      const W = !human && !stop && ways.get(o), age = W ? race.time - W.t : 9;
      if (age >= 0 && age < 2.5 * P.wayT) {
        const M = W.p, A = W.T; let q = 0; while (q < WN - 1 && A[q + 1] < age) q++;
        const w0 = (age - A[q]) / (A[q + 1] - A[q]), s0 = M[q] + (M[q + 1] - M[q]) * w0, dy = y - M[R + q] - (M[R + q + 1] - M[R + q]) * w0, dv = v - M[2 * R + q] - (M[2 * R + q + 1] - M[2 * R + q]) * w0; let back = 0;
        for (let t = 1; t <= WN; t++) {
          const f = age + wT[t]; while (q < WN - 1 && A[q + 1] < f) q++;
          const w = Math.min(1, (f - A[q]) / (A[q + 1] - A[q])), x = row + t;
          wS[x] = g - s0 + M[q] + (M[q + 1] - M[q]) * w + Math.max(0, f - A[WN]) * M[2 * R + WN]; wY[x] = M[R + q] + (M[R + q + 1] - M[R + q]) * w + dy * Math.max(0, 1 - wT[t]); wV[x] = M[2 * R + q] + (M[2 * R + q + 1] - M[2 * R + q]) * w;
          // (it is a little quicker or slower than it meant to be; and what the cars ahead of it have done since it last looked
          // comes down the row at once: nobody is where the car in front of him still is)
          { const k = Math.exp(-wT[t]); wS[x] += dv * (1 - k) - back; wV[x] = Math.max(0, wV[x] + dv * k); }
          for (let p = 0; p < r; p++) { const z = p * R + t; if (wS[p * R] > g && Math.abs(wY[z] - wY[x]) < 2) { const over = wS[x] - wS[z] + len + Math.min(1, 0.5 * Math.max(0, wS[p * R] - g - len)); if (over > 0) { back += over; wS[x] -= over; wV[x] = Math.min(wV[x], wV[z]); } } }
        }
        continue;
      }
      // (a driver sees the side another car keeps to; of one that nobody drives for him, only where it is)
      const lo = !human && c.lo != null ? c.lo : -99, hi = !human && c.hi != null ? c.hi : 99, EV = envOf(tr, o, pr), same = !human && !stop; let e = y - off[i], p1 = same ? slopeOf(tr, o) : 0;
      const eng = engineOf(o), coast = liftOf(o);
      for (let t = 1; t <= WN; t++) {
        const h = wT[t] - wT[t - 1], j = (i + Math.max(0, Math.round((s - g + v * h) / tr.ds))) % N, O = off[j], slow = tr.brk[j] || Math.abs(tr.line.kap[j]) > 1 / 500, aB = brakesAt(o, v, pr, j); len = o.spec.len / along(tr, j, y);
        let cp = stop ? v : Math.min(EV[(j + Math.round(P.wayLead * v / tr.ds)) % N], slow ? pr[j] * kO : 99), w = v;
        if (!stop) { if (lo > O) cp *= laneK(tr, T, 0, lo, j); if (hi < O) cp *= laneK(tr, T, 1, hi, j); }
        const eT = stop ? e : human ? e * Math.max(0, 1 - h / 2) : U.clamp(U.clamp(O, lo, hi), -E.LL[j], E.RL[j]) - O;
        w = pull(v, cp, 1, h, aB, eng); let own = false;
        for (let p = 0; p < r; p++) {
          const x = p * R + t - 1, gp = wS[x] - s, dy = Math.abs(wY[x] - y); if (gp <= 0 || gp > 90) continue;
          if (!own) { own = true; ownTrack(t - 1, off, N, tr.ds, i, 0, s - g, v, e, eT - e); }
          const a = brakeFor(p, t - 1, s, v, len, Math.max(0.3, 0.8 * (gp - len)), aB);
          if (a > P.wayBrk * aB) w = Math.min(w, Math.max(0, v - h * Math.min(aB, a))); else if (a > lift(v, coast)) w = Math.min(w, Math.max(0, v - h * lift(v, coast)));
          if (gp < 25 && dy < 2.2) { const vs = wV[x + 1] + (gp - len - 1.5 - P.wayHead * v) / 0.8; if (w > vs) w = Math.min(w, Math.max(vs, v - h * lift(v, coast), 0)); }
        }
        if (same) { const s0 = s; s += (v + w) / 2 * h / Math.max(0.6, 1 - tr.kap[j] * y); sideStep(tr, pr, i + (s0 - g) / tr.ds, y, p1, (v + w) / 2, h, lo, hi, c.sepIn, wT[t - 1]); y = SW.y; p1 = SW.p; v = w; e = y - off[(i + Math.max(0, Math.round((s - g) / tr.ds))) % N]; }
        else { s += (v + w) / 2 * h / Math.max(0.6, 1 - tr.kap[j] * y); v = w; const O2 = off[(i + Math.max(0, Math.round((s - g) / tr.ds))) % N]; y = across(y, e, O2 + eT, O2, 1 - Math.exp(-h * v / (P.look0 + P.lookV * v + 0.01)), 5 * h); e = y - O2; }
        wS[row + t] = s; wY[row + t] = y; wV[row + t] = v;
      }
    }
    return n;
  }
  // whether a car g behind another it means to go by, closing at cl, is out of its tracks yet: from as far back as the move
  // across takes, and always before the brakes go on (brk m ahead): nobody moves across under braking
  const pulledOut = (g, cl, brk, v) => g < 9 + 1.3 * Math.max(0, cl) || brk < v;
  // What a lane beside another car costs: that lane goes where the car goes. Two cars level through a bend sweep across the road together,
  // each beside the other's own way, and lose what the road's width does not leave them; a lane held where it is now, all the way
  // round (laneTable), is another and far slower thing. For every car round this one and either side of it (0 to its right, 1 to its
  // left), at each step: the share of the plan's speed there
  const shK = new Float64Array(WR * 2 * (WN + 1)), shE = new Float64Array(WN + 1), shV = new Float64Array(WN + 1);
  function besideK(tr, prof, i, n) {
    const FB = lineBend(tr), N = tr.N, off = tr.line.off, E = edgeOf(tr), R = WN + 1;
    for (let q = 0; q < n; q++) for (let sd = 0; sd < 2; sd++) {
      const x = q * R, o = (q * 2 + sd) * R, at = t => (i + Math.round(wS[x + t] / tr.ds) + N) % N;
      for (let t = 0; t <= WN; t++) { const j = at(t), y = U.clamp(wY[x + t] + (sd ? -SEP : SEP), -E.LL[j], E.RL[j]) - off[j]; shE[t] = sd ? Math.min(0, y) : Math.max(0, y); }
      for (let t = 0; t <= WN; t++) {
        const s = wS[x + t], j = at(t); let a = Math.max(0, t - 1), z = Math.min(WN, t + 1); while (a > 0 && s - wS[x + a] < P.feltM) a--; while (z < WN && wS[x + z] - s < P.feltM) z++;
        const d1 = wS[x + a + 1] - wS[x + a], d2 = wS[x + z] - wS[x + z - 1]; let c = 0;
        if (z - a > 1 && d1 > 0.5 && d2 > 0.5) c = ((shE[z] - shE[z - 1]) / d2 - (shE[a + 1] - shE[a]) / d1) / Math.max(1, (wS[x + z] + wS[x + z - 1] - wS[x + a] - wS[x + a + 1]) / 2);
        shV[t] = bendV(prof, j, Math.abs(FB.k[j] + FB.sgn * c), Math.abs(FB.k[j]));
      }
      for (let t = WN; t >= 0; t--) { if (t < WN) { const w = shV[t + 1] ** 2; shV[t] = Math.min(shV[t], Math.sqrt(w + 2 * Math.max(0, wS[x + t + 1] - wS[x + t]) * (20 + 0.005 * w))); } shK[o + t] = Math.min(1, shV[t] / prof[at(t)]); }
    }
  }
  // one way on, driven for WN steps: what it is worth (s). way 0 the line, 1 in behind car r, 2 past it on side sg,
  // 4 covering the inside. (Straight on beside the line to the turn-in used to be one too: its forecast put the car through the bend from
  // out there at 190 km/h where it managed 95 to 140, and cars with nobody near went in 8 m off the line)
  function worth(tr, b, car, T, n, way, r, sg, late, z, v0, care, vE) {
    const N = tr.N, off = tr.line.off, K = tr.line.kap, FB = lineBend(tr), E = tr.aiEdge, prof = b.prof, EV = envOf(tr, car, prof), i = car.loc.i, kMe = b.kCor, R = WN + 1, L0 = car.spec.len; let len = L0 / along(tr, i, car.loc.d);
    let s = 0, y = car.loc.d, e = y - off[i], v = v0, fade = 1, done = false, safe = 1, moved = 0, p1 = slopeOf(tr, car);
    let val = late ? -P.wayLate / DRIVERS.dive * (1 + DRIVERS.youLate * wCare[r]) : 0;
    for (let q = 0; q < n; q++) { wLag[q] = wCut[q] = 0; wGap[q] = wS[q * R]; wDy[q] = y - wY[q * R]; }
    wNow[0] = 0; wNow[R] = y; wNow[2 * R] = v; wNow[3 * R] = 0;
    const place = turn => { done = true; for (let q = 0; q < n; q++) { if (!wW[q]) continue; let rel = -wGap[q]; if (turn && z.ins && Math.abs(rel) < WL && Math.abs(wDy[q]) > 1.6) rel += wDy[q] * z.ins > 0 ? 2.8 : -2.8; val += wW[q] * U.clamp(0.5 + rel / 11, 0, 1); } };
    const eng = engineOf(car), coast = liftOf(car);
    const head = P.wayHead * DRIVERS.gap;
    const risk = (q, x) => Math.min(1, x * (1 + wCare[q])); // (what may go wrong with car q)
    for (let t = 1; t <= WN; t++) {
      const h = wT[t] - wT[t - 1], j = (i + Math.round((s + v * h) / tr.ds)) % N, O = off[j], bend = Math.abs(K[j]), slow = bend > 1 / 500 || tr.brk[j], aB = brakesAt(car, v, prof, j); len = L0 / along(tr, j, y);
      let lo = -99, hi = 99, first = -1, stack = 0, cap = Math.min(EV[(j + Math.round(P.wayLead * v / tr.ds)) % N] * (late ? 1.02 : 1), slow ? prof[j] * kMe * (late && tr.brk[j] ? 1.03 : 1) : 99), tow = 1, ask = 0;
      // the lane this way keeps to
      if (way === 4) { if (!z || s < z.d) { lo = b.defL; hi = b.defR; } }
      else if (way) {
        const g = wGap[r], yr = y - wDy[r];
        if (way === 2 && g > -7 && pulledOut(g, v - wV[r * R + t - 1], z ? z.brk - s : 1e3, v)) { if (sg > 0) lo = yr + SEP; else hi = yr - SEP; }
        else if (way === 2 && g > -7 && sg * wDy[r] > 2) { lo = y - 0.4; hi = y + 0.4; }
        else if (g > len + 1 && bend < 1 / 300) { lo = yr - 0.8; hi = yr + 0.8; }
        else if (way === 1 && g > -len) cap = Math.min(cap, Math.max(P.giveMin * cap, wV[r * R + t] - 1.5));
      }
      const put = way === 2 && (lo > -99 || hi < 99); let beside = 1; // (put: out of the tracks of the car he is going by)
      laneNew();
      for (let q = 0; q < n; q++) {
        const g = wGap[q], dy = wDy[q], a = Math.abs(dy), cl = g > 0 ? v - wV[q * R + t - 1] : wV[q * R + t - 1] - v;
        if (a < 4.8 && (Math.abs(g) < len + 0.4 || a > 1.6)) laneCar(g, y - dy, dy < 0, cl, len, SEP);
        if (a < 4.8 && a > 1.6 && Math.abs(g) <= 7.5 + P.sepLook * Math.max(0, cl) || q === r && put) beside = Math.min(beside, shK[(q * 2 + (a > 1.6 ? dy < 0 : sg < 0)) * R + t]);
        if (g > 0 && g < 40 && a < 2.2) { tow = Math.min(tow, towOf(g, a)); stack++; first = q; if (slow) cap *= 1 - 0.045 * Math.exp(-g / 15); }
      }
      laneSet(lo, hi); lo = LN.lo; hi = LN.hi;
      // (what keeps him off the line costs its speed: another car, or, defending, a lane held where it is. A car free to go
      // back to the line has only the bend of the way back on top of the line's own, and not a lane held out there all the way round)
      if (way !== 4) cap *= beside; else { if (lo > O) cap *= laneK(tr, T, 0, lo, j); if (hi < O) cap *= laneK(tr, T, 1, hi, j); }
      if (lo <= O && hi >= O) { const u = P.backK * (P.look0 + P.lookV * v), k = Math.abs(FB.k[j] + FB.sgn * e / (u * u)), mu = prof.mu * (prof.muAt ? prof.muAt[j] : 1), den = k - mu * prof.kA; if (k > Math.abs(FB.k[j]) && den > 1e-6) cap = Math.min(cap, Math.sqrt(9.81 * mu / den)); }
      let want = U.clamp(O, lo, hi); want = U.clamp(want, -E.LL[j], E.RL[j]);
      // (level with a car into a corner: the one whose corner it is not gives way, as drive has it)
      { const p = Math.min(T.n - 1, Math.floor(j / T.st)), ins = T.cs[p]; if (ins) {
        let al = -1, ag = 7.5; for (let q = 0; q < n; q++) if (Math.abs(wGap[q]) < ag && Math.abs(wDy[q]) < 4.8 && (Math.abs(wDy[q]) > 1.6 || wGap[q] < 0)) { al = q; ag = Math.abs(wGap[q]); }
        if (al >= 0) { const g = wGap[al], onIn = wDy[al] * ins > 0; if (!(onIn ? g <= len / 2 : g < -len / 2) && (g > -len / 2 || LN.sq) && (!onIn || T.ti[p])) cap = Math.min(cap, Math.max(P.giveMin * cap, wV[al * R + t - 1] - 0.5)); }
      } }
      const eT = want - O; let w = pull(v, cap, tow, h, aB, eng), own = false;
      // behind a car: on the brakes in time for where it will be, and easing off to open a gap that is tighter than he likes.
      // (The risk is there until it is: with the square of the speed, and with every car stacked up ahead in the same tracks,
      // whose braking comes down the row)
      for (let q = 0; q < n; q++) {
        const g = wGap[q], a0 = Math.abs(wDy[q]); if (g <= 0 || g > 90 || g < WL && a0 > 1.6) continue;
        if (!own) { own = true; ownTrack(t - 1, off, N, tr.ds, i, -Infinity, s, v, e, eT - e); }
        const a = brakeFor(q, t - 1, s, v, len, Math.max(0.3, 0.8 * (g - len)), aB);
        if (a > P.wayBrk * aB) { const u = Math.max(0, v - h * Math.min(aB, a)); if (u < w) { w = u; ask = Math.min(aB, a); } } else if (a > lift(v, coast)) { const u = Math.max(0, v - h * lift(v, coast)); if (u < w) { w = u; ask = Math.max(ask, 0.01); } }
        // (on his way past it he keeps his foot in and takes the tow: the gap he likes is for a car he means to stay behind. What would run into it
        // is braked for above all the same)
        if (g < 25 && a0 < 2.2 && !(way === 2 && q === r && g > len + P.passOn)) { const vs = wV[q * R + t] + (g - len - 1.5 - (head + wMore[q]) * v) / 0.8; if (w > vs) { w = Math.min(w, Math.max(vs, v - h * lift(v, coast), 0)); ask = Math.max(ask, 0.01); } }
      }
      if (first >= 0) safe *= 1 - Math.min(0.9, (1 + wCare[first]) * P.wayStop * h * stack * (v / 80) ** 2 * U.clamp(1 - (wGap[first] - len) / Math.max(1, P.wayGap * v), 0, 1));
      const s0 = s, v1 = (v + w) / 2; s += v1 * h / Math.max(0.6, 1 - tr.kap[j] * y); v = w;
      { const O2 = off[(i + Math.round(s / tr.ds)) % N], f = 1 - Math.exp(-h * v / (P.look0 + P.lookV * v + 0.01)); if (Math.abs(eT) >= Math.abs(e)) moved += Math.min(5 * h, Math.abs(eT - e) * f); // (going back to the line is no move to pay for)
        sideStep(tr, prof, i + s0 / tr.ds, y, p1, v1, h, lo, hi, LN.a > -1e8 || LN.b < 1e8, wT[t - 1]); y = SW.y; p1 = SW.p; e = y - O2; }
      const turn = 2.6 * Math.abs(y - wNow[R + t - 1]) / Math.max(1, s - wNow[t - 1]);
      fade *= Math.exp(-0.2 * h); wNow[t] = s; wNow[R + t] = y; wNow[2 * R + t] = v; wNow[3 * R + t] = ask;
      for (let q = 0; q < n; q++) {
        const x = q * R + t, g0 = wGap[q], dy0 = wDy[q]; let g = wS[x] - wLag[q] - s, yq = wY[x];
        if (g < WL && g > -WL) {
          // (level already: the other car leaves its room as well. A person need not)
          if (!wCare[q] && Math.abs(dy0) > 1.6 && Math.abs(g0) < WL + 2) { const m = dy0 > 0 ? Math.min(yq, y - SEP) : Math.max(yq, y + SEP); if (m !== yq) yq = U.clamp(m, -E.LL[j], E.RL[j]); }
          // (a car crossing the road is turned across it, and wider by that)
          const a = Math.abs(y - yq) - (Math.abs(dy0) > 1.6 ? Math.min(1.2, turn + 2.6 * Math.abs(wY[x] - wY[x - 1]) / Math.max(1, wS[x] - wS[x - 1])) : 0);
          if (a < 2.1) { if (g0 < -WL + 1) {
            // (it has to get its speed down to this one's by then, with what brakes it is not using already: a way across the nose
            // of a car that cannot is a crash like any other)
            const c = wV[x] - v; if (c > 0) wCut[q] = Math.max(wCut[q], U.clamp(c / (Math.max(4, brakesOf(car, wV[x]) - Math.max(0, wV[x - 1] - wV[x]) / h) * Math.max(0.1, wT[t] - 0.25)) - 0.6, 0, 1));
            wLag[q] += g + WL; g = -WL;
          } else if (Math.abs(g) < len + 0.3) safe *= 1 - risk(q, fade * (0.4 + 0.6 * Math.min(1, (2.1 - a) / 2.1))); } // (one coming up from behind stays there)
          else if (a < 3) safe *= 1 - risk(q, P.wayNear * fade * Math.min(1, h * 4) * (3 - a) / 0.9);
        }
        wGap[q] = g; wDy[q] = y - yq;
      }
      if (!done && z && s >= z.d) place(true);
    }
    if (!done) place(false);
    for (let q = 0; q < n; q++) safe *= 1 - risk(q, wCut[q]);
    wRisk = 1 - safe;
    return val + (s + 0.8 * v) / vE - P.wayHit * care * (1 - safe) - P.wayMove * moved;
  }
  function weigh(race, car, b, v, br) {
    const tr = race.track, st = b.style, nerve = st ? U.clamp(st.nerve, 0, 1) : 0.5, T = laneTable(tr, b.prof), z = turnIn(tr, car.loc.s), care = DRIVERS.others * (1.3 - 0.6 * nerve) * (b.cautionT > 0 ? 2 : 1);
    const far = z ? U.clamp(z.d / Math.max(8, v, 0.5 * (v + Math.min(85, Math.sqrt(v * v + 16 * z.d)))) + P.wayOn, 3.6, P.wayFar) : 4.5, h2 = Math.max(WH, (far - WF * WH) / (WN - WF));
    for (let t = 1; t <= WN; t++) wT[t] = wT[t - 1] + (t <= WF ? WH : h2);
    b.turnD = z ? z.d : 1e3; b.turnB = z ? (car.loc.s + z.brk + tr.L) % tr.L : null;
    wSince = race.time - race.startTime; const n = reckon(race, car, b, T, nerve); besideK(tr, b.prof, car.loc.i, n); const vE = U.clamp(b.prof[(car.loc.i + Math.round(v * far * 0.8 / tr.ds)) % tr.N], 15, 90), brake = br.room < v * far * 0.6, old = b.way, oldO = b.target, oldS = b.side; let best = -1e9, bestR = 0, mine = -1e9, mineR = 0, mineL = 0;
    const judge = (way, r, sg) => { for (let late = 0; late <= (brake && way === 2 && DRIVERS.dive > 0 ? 1 : 0); late++) {
      const w = worth(tr, b, car, T, n, way, r, sg, late, z, v, care, vE), o = r < 0 ? null : wO[r];
      if (way === old && sg === oldS && (o === oldO || way === 0)) { if (w > mine) { mine = w; mineR = wRisk; mineL = late; const x = wMine; wMine = wNow; wNow = x; } }
      else if (w > best) { best = w; bestR = wRisk; b.way = way; b.target = o; b.side = sg; b.late = late; const x = wBest; wBest = wNow; wNow = x; }
    } };
    for (let q = 0; q < n; q++) wGap[q] = wS[q * (WN + 1)];
    const g0 = Array.from(wGap.subarray(0, n)); b.way = 0;
    if (b.mode === 'defend') judge(4, -1, 0); else judge(0, -1, 0);
    // (the cars level with this one and the nearest ahead)
    for (let q = n - 1, m = b.mode === 'defend' ? 3 : 0; q >= 0 && m < 3; q--) {
      const g = g0[q]; if (g < -WL || g > 60) continue; m++;
      const o = wO[q], dy = car.loc.d - o.loc.d, lev = g < WL && Math.abs(dy) > 1.6;
      judge(1, q, 0);
      // (flags: no move that is not alongside already)
      if (b.noPass || b.yellow != null) { if (g > 1.5 && !yieldsTo(race, o, car) && !hazard(b, o)) continue; }
      // (nor across the road under braking: a car not on that side of it by now stays where it is)
      for (const sg of [1, -1]) if (lev ? dy * sg > 0 : !(z && z.brk < 0) || dy * sg > SEP - 1.5) judge(2, q, sg);
    }
    // (the cars round him count on the way he is on: he leaves it for one that is worth clearly more and clear of all of them as they
    // are going now, or for one that is half the risk. Otherwise he stays on it, and brakes on it)
    if (mine > -1e9 && (best < mine + P.wayKeep || bestR > P.wayClear && bestR > 0.5 * mineR)) { b.way = old; b.target = oldO; b.side = oldS; b.late = mineL; const x = wBest; wBest = wMine; wMine = x; best = mine; }
    for (let q = 0; q < n; q++) wO[q] = null;
    let W = ways.get(car); if (!W) ways.set(car, W = { p: new Float64Array(4 * (WN + 1)), T: new Float64Array(WN + 1) }); W.t = race.time; W.T.set(wT); W.p.set(wBest);
  }
  // what the way it has chosen asks of the pedals now, for the car ahead: the speed a moment on, and the braking, held to the
  // way's own speed and place. Null when it has not weighed anything lately (alone, defending, in a queue behind the safety car)
  const PED = { v: 0, a: 0 };
  function pedalsOf(race, car, v) {
    const W = ways.get(car), age = W ? race.time - W.t : 9; if (!(age >= 0 && age < 1.5 * P.wayT)) return null;
    const M = W.p, A = W.T, R = WN + 1;
    let k = 1; while (k < WN - 1 && A[k] < age) k++;
    const ask = Math.max(M[3 * R + k], M[3 * R + k + 1]); PED.v = 1e3; PED.a = 0;
    if (ask > 0) { PED.v = wayV(M, A, k - 1, age + 0.15); if (ask > 0.01) PED.a = Math.max(0, ask + 3 * (v - wayV(M, A, k - 1, age))); }
    return PED;
  }
  // (the way's own speed at f seconds on, looked for from its step q)
  function wayV(M, A, q, f) { while (q < WN - 1 && A[q + 1] < f) q++; const w = Math.min(1, (f - A[q]) / (A[q + 1] - A[q])), x = 2 * (WN + 1) + q; return M[x] + (M[x + 1] - M[x]) * w; }

  F1.AIWays = { SEP, LN, laneNew, laneCar, laneSet, pulledOut, weigh, pedalsOf };
})(typeof window !== 'undefined' ? window : globalThis);
