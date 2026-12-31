// A driver's own way: the path beside the line he is on, and the speed each place of it allows.
(function simModule(G) {
  'use strict';
  (G.F1simMods = G.F1simMods || []).push(simModule);
  const F1 = G.F1;
  const U = F1.U;
  const { P, WN } = F1.AITune;
  const { lineBend, turnOf, bendV, sweepIn, edgeOf } = F1.AIRoad;
  const { stopsAt } = F1.AIPedals;

  // what each driver last decided (js/ai-ways.js): the others count on it, and his own pedals follow it
  const ways = new WeakMap();
  // Where the car beside this one will be across the road T seconds on, at place j: where it means to go, if it has decided so just now, or on
  // its way to the line. The room beside it is not what it is this moment: it moves out to the edge for the bend as well
  function besideAt(tr, now, o, T, j) {
    const d = o.loc.d, W = o.isPlayer ? null : ways.get(o), age = W ? now - W.t : 9;
    if (age >= 0 && age < 0.5) { const R = WN + 1, A = W.T, f = age + T; let q = 0; while (q < WN - 1 && A[q + 1] < f) q++; const w = Math.min(1, (f - A[q]) / (A[q + 1] - A[q])); return W.p[R + q] + (W.p[R + q + 1] - W.p[R + q]) * w; }
    return d + U.clamp(tr.line.off[j] - d, -3.5 * T, 3.5 * T);
  }
  const owL = new Float64Array(100), owR = new Float64Array(100), owK = new Float64Array(100), owD = new Float64Array(100);
  function ownWay(tr, b, car, v, now) {
    const i = car.loc.i, d0 = car.loc.d, line = tr.line.off, N = tr.N, lo = b.lo == null ? -99 : b.lo, hi = b.hi == null ? 99 : b.hi, gone = b.own ? (i - b.own.i + N) % N : 0;
    // (and, with a car beside him, the line stays in his lane over the next second: where it is about to cross to the other side of the car beside him he
    // has his own bend to drive, a tighter one on the inside, and the speed to come down for it before it starts)
    let in1 = true; if (b.sepIn) for (let q = 1; in1 && q <= 5; q++) { const L = line[(i + Math.round(v * 0.2 * q / tr.ds)) % N]; in1 = L > lo - 0.5 && L < hi + 0.5; }
    if (in1 && Math.abs(d0 - line[i]) < P.ownOff && line[i] > lo - P.ownOff && line[i] < hi + P.ownOff) return (b.own = null);
    if (b.own && gone * tr.ds < P.ownEvery) return b.own;
    const st = Math.max(1, Math.round(4 / tr.ds)), h = st * tr.ds, n = Math.min(80, Math.ceil((v * v / 24 + 40) / h)), E = edgeOf(tr), r = 5 * h / Math.max(8, v), prof = b.prof, FB = lineBend(tr);
    const o = b.own && b.own.k ? b.own : { v: new Float32Array(84), k: new Float32Array(84), d: new Float64Array(100), s: new Float64Array(101), y: new Float64Array(100) }, D = o.d, S = o.s, M = n + 12; o.i = i; o.st = st; o.n = n;
    // (from behind the car, along the way it has come: no kink where it is now)
    const ch = Math.cos(car.h), sh = Math.sin(car.h), sl = U.clamp((ch * tr.nx[i] + sh * tr.ny[i]) / Math.max(0.3, ch * tr.tx[i] + sh * tr.ty[i]), -0.3, 0.3);
    // (the cars level with him, the nearer one on either side: the room goes where they go)
    let sA = null, sB = null; if (b.sepIn && b.near) for (let k = 0; k < b.near.length; k++) {
      const c = b.near[k], g = Math.abs(b.nds[k]), dd = c.loc ? c.loc.d - d0 : 0; if (g > 15 || Math.abs(dd) > 4.8 || g > car.spec.len + 0.4 && Math.abs(dd) < 1.6) continue;
      if (dd > 0) { if (!sB || c.loc.d < sB.loc.d) sB = c; } else if (!sA || c.loc.d > sA.loc.d) sA = c;
    }
    let y = d0, w = line[i];
    for (let q = -6; q <= 0; q++) { D[q + 6] = d0 + sl * q * h; owL[q + 6] = lo; owR[q + 6] = hi; }
    for (let q = 1; q < n + 6; q++) {
      const j = (i + q * st) % N, L = line[j];
      const t = q * h / Math.max(8, v), l = owL[q + 6] = sA ? Math.min(lo, lo + besideAt(tr, now, sA, t, j) - sA.loc.d) : lo, m = owR[q + 6] = sB ? Math.max(hi, Math.min(hi + 9, hi + besideAt(tr, now, sB, t, j) - sB.loc.d)) : hi;
      // (over from where he is on the road or from where he is beside the line, whichever is the shorter way)
      const a = E.clamp(j, y + L - w), T = E.lane(j, U.clamp(E.clamp(j, L), l, m)); D[q + 6] = y = U.clamp(T, Math.min(a, y) - r, Math.max(a, y) + r); w = L;
    }
    // (from here on by how far it is from the line. A car moves across in a curve, not in corners: the mean over 28 m, twice, and then the best way
    // there is in the room he has)
    for (let q = 0; q < M; q++) D[q] -= line[(i + (q - 6) * st + N) % N];
    for (let u = 0; u < 2; u++) { S[0] = 0; for (let q = 0; q < M; q++) S[q + 1] = S[q] + D[q]; for (let q = 3 * (u + 1); q < M - 3 * (u + 1); q++) D[q] = (S[q + 4] - S[q - 3]) / 7; }
    // (it starts where he is and the way he is moving: the mean had it begin up to 2.5 m beside him, already past the turn he still had to make)
    { const vx = car.u * ch - car.v * sh, vy = car.u * sh + car.v * ch, sm = v > 5 ? U.clamp((vx * tr.nx[i] + vy * tr.ny[i]) / Math.max(1, vx * tr.tx[i] + vy * tr.ty[i]), -0.5, 0.5) : sl; for (let q = 0; q <= 6; q++) D[q] = d0 + sm * (q - 6) * h - line[(i + (q - 6) * st + N) % N]; }
    for (let q = 0; q < M; q++) { const j = (i + (q - 6) * st + N) % N, L = line[j]; owL[q] = Math.min(D[q], Math.max(owL[q], -E.LL[j]) - L); owR[q] = Math.max(D[q], Math.min(owR[q], E.RL[j]) - L); owK[q] = FB.k[j]; }
    sweepIn(M, D, owL, owR, owK, FB.sgn, h, 6, M - 5, 6);
    for (let q = 0; q < n; q++) { const j = (i + q * st) % N, k = o.k[q] = Math.abs(FB.k[j] + FB.sgn * turnOf(D, q + 6, 6, M, h)); o.v[q] = bendV(prof, j, k, Math.abs(FB.k[j])); }
    // (the line's felt bend is a mean over 40 m: true for a car with the road's whole width to straighten a quick left and right in. One kept to the
    // edge has not, so the way through the road as it lies, as even as his room lets it be, counts as well)
    if (P.trueK) {
      for (let q = 0; q < M; q++) {
        const p = i + (q - 6) * st + N, L = line[p % N], y = owD[q] = D[q] + L; owL[q] += L; owR[q] += L;
        let g = 0; for (let w = 0; w < st; w++) g += tr.kap[(p + w - (st >> 1)) % N]; owK[q] = g / st / Math.max(0.4, 1 - g / st * y);
      }
      sweepIn(M, owD, owL, owR, owK, FB.sgn, h, 6, M - 5, 6);
      // (nobody reads past the end of the way, but what an earlier one left there would tell two equal races apart: tools/racehash.js)
      owD.fill(0, M);
      o.y.set(owD);
      for (let q = 0; q < n; q++) {
        const j = (i + q * st) % N, c = q + 6, a = Math.max(6, c - P.trueW), z = Math.min(M - 2, c + P.trueW); let g = 0; for (let w = a; w <= z; w++) g += owK[w];
        const k = P.trueK * Math.abs(g / (z - a + 1) + FB.sgn * ((owD[z + 1] - owD[z - 1]) - (owD[a + 1] - owD[a - 1])) / (2 * h * Math.max(1, z - a) * h));
        if (k > o.k[q]) { o.k[q] = k; o.v[q] = Math.min(o.v[q], bendV(prof, j, k, Math.abs(FB.k[j]))); }
      }
    }
    // (and he can only come down to a tighter part ahead with the grip the bend he is in leaves for the brakes: held out of the line in a
    // bend that tightens, he has to slow for the end of it before it starts. Only back from where his way is slower than the line: the plan
    // for the line has its own braking in it)
    for (let q = n - 2; q >= 0 && P.ownBrk; q--) {
      const j = (i + q * st) % N, w1 = o.v[q + 1] * o.v[q + 1]; if (o.v[q + 1] >= prof[(j + st) % N] - 0.01 || o.v[q] * o.v[q] <= w1) continue;
      const use = Math.min(1, o.k[q] * w1 / ((prof.mu * (prof.muAt ? prof.muAt[j] : 1)) * (9.81 + prof.kA * w1)));
      o.v[q] = Math.min(o.v[q], Math.sqrt(w1 + 2 * h * P.ownBrk * stopsAt(car, o.v[q + 1], P.aCapV * w1) * Math.sqrt(1 - use * use)));
    }
    return (b.own = o);
  }
  // where that way is across the road at place j
  const ownD = (o, N, j) => { const x = Math.min(o.n + 1, ((j - o.i + N) % N) / o.st) + 6, q = Math.floor(x); return o.y[q] + (o.y[q + 1] - o.y[q]) * (x - q); };
  const ownAt = (o, N, j) => { const q = ((j - o.i + N) % N) / o.st; return q < o.n ? o.v[Math.round(q)] : 1e3; };

  F1.AIOwn = { besideAt, ownWay, ownD, ownAt, ways };
})(typeof window !== 'undefined' ? window : globalThis);
