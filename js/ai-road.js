// What a driver reads off the road: how far it is to things, where the edges and the next corners are, the bend of the way
// he has, and what holding a lane beside the line costs.
(function simModule(G) {
  'use strict';
  (G.F1simMods = G.F1simMods || []).push(simModule);
  const F1 = G.F1;
  const U = F1.U;
  const Tracks = F1.Tracks;
  const { P } = F1.AITune;

  // The straight before the pit entry, where a car crosses to the pit side. Only the straight: a
  // car that headed for the pit side a fixed 120 m out went across the grass when those 120 m
  // began in a fast chicane (gen-777: nearly every in-lap reset there).
  const PIT_RUN_MIN = 40;
  function pitRun(tr) {
    if (tr.pit.run == null) {
      let run = 0, kk = Math.floor(tr.pit.sIn / tr.ds);
      while (run < 260 && Math.abs(tr.line.kap[((kk % tr.N) + tr.N) % tr.N]) < 1 / 200) { run += tr.ds; kk--; }
      tr.pit.run = Math.max(PIT_RUN_MIN, run);
    }
    return tr.pit.run;
  }

  // overheated rear tyres are eased in curves the plan takes above this share of its grip
  // (Nordwald's spins came at 0.67 to 0.94; most of Varenna's flat curves run under 0.6)
  const HOT_LOAD = 0.35;
  const loadAt = (prof, i) => (prof && prof.load ? prof.load[i] : 1);

  // forward distance along the lap from car a to car b (centre to centre)
  function relS(tr, a, b) {
    let d = b.loc.s - a.loc.s;
    if (d > tr.L / 2) d -= tr.L; else if (d < -tr.L / 2) d += tr.L;
    return d;
  }

  // which way is the inside of the bend at each point (+1 left, -1 right, 0 straight): the racing line's
  // curvature over the next 80 m and the last 20, weighted toward here
  function insideOf(tr) {
    if (tr.insideSgn) return tr.insideSgn;
    const N = tr.N, o = new Float32Array(N), a = Math.round(20 / tr.ds), f = Math.round(80 / tr.ds);
    for (let i = 0; i < N; i++) {
      let acc = 0;
      for (let k = -a; k <= f; k++) acc += tr.line.kap[(i + k + N) % N] * (1 - Math.abs(k) / (f + 1));
      o[i] = U.clamp(acc / 0.02, -1, 1);
    }
    return (tr.insideSgn = o);
  }
  // the 10 m learning bucket of each sample (js/race.js THINK), worked out once per circuit
  function bucket10(tr, n) {
    if (tr.bk10 && tr.bk10.n === n) return tr.bk10;
    const o = new Int32Array(tr.N); for (let j = 0; j < tr.N; j++) o[j] = Math.floor(j * tr.ds / 10) % n;
    o.n = n; return (tr.bk10 = o);
  }
  // the flat run after a braking zone: from its end to the next braking point (worked out once per zone)
  function runAfter(tr, z) {
    if (z.runAfter != null) return z.runAfter;
    const n = upcomingZone(tr, (z.s1 + 1) % tr.L, tr.L);
    return (z.runAfter = n && n !== z ? Tracks.fwd(tr, z.s1, n.s0) : tr.L);
  }
  function nextCornerSign(tr, i, range) {
    const n = Math.round(range / tr.ds);
    let acc = 0;
    for (let k = 4; k < n; k++) acc += tr.line.kap[(i + k) % tr.N] * (1 - k / n);
    return Math.abs(acc) < 0.02 ? 0 : Math.sign(acc);
  }
  // How bent a way beside the racing line is, as the car feels it. The plan reads the bends of the line smoothed (Raceline.feltKap),
  // and a way beside it is that bend and what moving about beside the line adds to it (turnOf: over the stretch the plan's own bend
  // is a mean of, P.feltM metres to either side). The bend of the bare road was read before, at its sharpest point: a car with the
  // whole road to itself, 2 m off the line, was held to 123 km/h in a fast S where the plan does 215. sgn: which way a bend grows as
  // the place across the road does
  function lineBend(tr) {
    const L = tr.line; if (L.felt) return L.felt; let sgn = 0; for (let i = 0; i < tr.N; i += 7) sgn += tr.tx[i] * tr.ny[i] - tr.ty[i] * tr.nx[i];
    return (L.felt = { k: F1.Raceline.feltKap(tr, L, {}), sgn: Math.sign(sgn) });
  }
  const turnOf = (e, c, from, n, h) => { const W = Math.max(1, Math.round(P.feltM / h)), a = Math.max(from, c - W), z = Math.min(n - 2, c + W); return ((e[z + 1] - e[z - 1]) - (e[a + 1] - e[a - 1])) / (2 * h * Math.max(1, z - a) * h); };
  // the speed the tyres allow in a bend of k at place j with downforce kA; any speed where the downforce alone holds the car
  const gripV = (prof, j, k, kA) => {
    const mu = prof.mu * (prof.muAt ? prof.muAt[j] : 1), den = k - mu * kA;
    return den > 1e-6 ? Math.sqrt(9.81 * mu / den) : Infinity;
  };
  // the same on the way he has, no more than the plan's there; F: the plan's own bend
  const bendV = (prof, j, k, F) => (k > F + 2e-5 ? Math.min(prof[j], gripV(prof, j, k, prof.kA)) : prof[j]);
  // Within the room there is, the way that turns least: e, metres beside the line at n places h apart, between lo and hi, from place a to z.
  // A car kept to one side of the road does not copy the road's shape there, it sweeps from edge to edge of its own lane as the line
  // does over the whole road. What counts is the tightest place and not the sum of all turning, so each place weighs by how tight it is:
  // the way comes out as one even arc, not as two gentle ones with a sharp bend between them. Coarse places first, the finer ones
  // only round it off (k: the line's bend, sgn: lineBend)
  const swK = new Float64Array(600), swW = new Float64Array(600), swC = new Float64Array(600);
  function sweepIn(n, e, lo, hi, k, sgn, h, a, z, its) {
    const big = Math.ceil(n) + 4, K = big > 600 ? new Float64Array(big) : swK, W = big > 600 ? new Float64Array(big) : swW, C = big > 600 ? new Float64Array(big) : swC;
    for (let s = 4; s >= 1; s >>= 1) {
      const H = sgn * h * h * s * s, m = Math.floor((z - a) / s) - 2; if (m < 3) continue;
      for (let c = 0; c <= m + 1; c++) { const p = a + c * s; let g = 0, u = 0; for (let w = -s; w <= s; w++) if (p + w >= 0 && p + w < n) { g += k[p + w]; u++; } K[c] = g / u; }
      const turn = c => { const p = a + c * s; return K[c] + (e[p - s] - 2 * e[p] + e[p + s]) / H; };
      W.fill(1, 0, m + 2);
      for (let u = 0; u < (s === 4 ? its * 4 : 8); u++) {
        const even = s === 4 && u >= its * 2, step = even ? 0.7 : 1.3;
        if (even) for (let c = 0; c <= m + 1; c++) { const t = turn(c) * 100, w = (t * t + 0.04) ** 2; W[c] += (w - W[c]) * (u === its * 2 ? 1 : 0.3); }
        for (let c = 0; c <= m + 1; c++) C[c] = turn(c);
        for (let c = 1; c <= m; c++) {
          const p = a + c * s, A = W[c - 1], B = W[c], D = W[c + 1], y = Math.max(lo[p], Math.min(hi[p], e[p] - step * H * (A * C[c - 1] - 2 * B * C[c] + D * C[c + 1]) / (A + 4 * B + D))), d = (y - e[p]) / H;
          e[p] = y; C[c - 1] += d; C[c] -= 2 * d; C[c + 1] += d;
        }
      }
      if (s > 1) for (let c = 0; c <= m; c++) { const p = a + c * s; for (let w = 1; w < s; w++) { const y = e[p] + (e[p + s] - e[p]) * w / s; e[p + w] = Math.max(lo[p + w], Math.min(hi[p + w], y)); } }
    }
  }

  // Distance until we must start braking for the next corner.
  function brakeRoom(tr, car) {
    const z = upcomingZone(tr, car.loc.s, 600);
    if (!z) return { room: 1e9, z: null };
    const d = Tracks.fwd(tr, car.loc.s, z.s0);
    return { room: d, z };
  }

  // how far place s is past place s0, the short way round (m, less than none before it)
  function relTo(tr, s, s0) { const d = Tracks.fwd(tr, s0, s); return d > tr.L / 2 ? d - tr.L : d; }
  // Where the car may be across the road at each point: over a kerb in the corners, all four
  // wheels on the asphalt everywhere else (Raceline.lineLimits). A stored line that strays
  // past it is pulled back in as it is driven. A kerb is worth its reach only at a kerb-worthy
  // speed: through a chicane taken fast (the road's radius is tight, the line's is not) the car
  // drifts half a metre to a metre wide of its line, and from the kerb's outer edge that is all four
  // wheels off and the lap deleted (two fast chicanes on a generated circuit did it every lap). So
  // the reach onto a kerb shrinks from all of it at 150 km/h until, by 230, the car aims 0.4 m
  // inside the white line: a full metre of drift still leaves the inner wheels on the asphalt.
  // (Not on the hand-made circuits: their coached lines already keep a wheel on at speed, and
  // trimming them only cost time.)
  function edgeOf(tr) {
    if (tr.aiEdge && tr.aiEdge.line === tr.line) return tr.aiEdge;
    const E = F1.Raceline.lineLimits(tr), coached = F1.Limits && F1.Limits[tr.id] && F1.Limits[tr.id].simB;
    let v = null;
    // (speeds from the Arcade plan, the quicker of the two, with its extra grip)
    if (!coached) try { v = F1.Raceline.speedProfile(tr, tr.line, F1.Car.SPEC, F1.Race.planOpts(tr, false, 1.12)); } catch (e) { v = tr.prof || null; }
    if (v) for (let i = 0; i < tr.N; i++) {
      const kmh = v[i] * 3.6;
      if (kmh <= KERB_V0) continue;
      const cap = 0.45 - KERB_TRIM * Math.min(1, (kmh - KERB_V0) / (KERB_V1 - KERB_V0)), cl = halfOf(tr, 0, i) + cap, cr = halfOf(tr, 1, i) + cap;
      if (E.L[i] > cl) E.L[i] = cl;
      if (E.R[i] > cr) E.R[i] = cr;
    }
    E.line = tr.line;
    // (off the line, beside another car, a third of a metre more from a wall than the line itself may leave: no driver threads a
    // gap at the wall as finely with a car next to it as alone. E.lane is E.clamp for them)
    const M = 0.35, WF = tr.wallFace, LL = Float32Array.from(E.L), RL = Float32Array.from(E.R), O = tr.line.off;
    if (WF) for (let i = 0; i < tr.N; i++) {
      // (a map's own line may brush a wall that stands closer to the road there than half a car and a hand: nobody else does)
      if (WF[0]) LL[i] = Math.min(LL[i], Math.max(-O[i], WF[0][i] - 1.25));
      if (WF[1]) RL[i] = Math.min(RL[i], Math.max(O[i], WF[1][i] - 1.25));
      if (WF[0] && WF[0][i] - LL[i] < 1.6) LL[i] = Math.max(-O[i], LL[i] - M);
      if (WF[1] && WF[1][i] - RL[i] < 1.6) RL[i] = Math.max(O[i], RL[i] - M);
    }
    // (where a wall sticks out into the road, a metre and more within a dozen metres, the room beside the line closes in ahead of
    // it, a metre in 25: steering for a point past the end of it takes the car through it, and a pass down that side is seen to
    // have no room before it is begun. Only there: held to that before every corner the line cuts, no two cars had room for one)
    const n = tr.N, w12 = Math.round(12 / tr.ds), w30 = Math.round(30 / tr.ds);
    if (WF) for (const [A, s, F] of [[LL, -1, WF[0]], [RL, 1, WF[1]]]) if (F) {
      const tip = []; for (let i = 0; i < n; i++) if (F[i] - 1.25 <= A[i] + 0.36 && F[(i + n - w12) % n] - F[i] > 1.2 && F[i] <= F[(i + n - 1) % n]) tip.push(i);
      for (const p of tip) { const r = Math.max(0, A[p] - s * O[p]); for (let q = 1; q <= w30; q++) { const i = (p + n - q) % n; A[i] = Math.min(A[i], s * O[i] + r + 0.04 * q * tr.ds); } }
    }
    E.LL = LL; E.RL = RL; E.WF = WF;
    E.lane = (j, y) => E.clamp(j, U.clamp(y, -LL[j], RL[j]));
    return (tr.aiEdge = E);
  }
  const KERB_V0 = 150, KERB_V1 = 230; // km/h
  const KERB_TRIM = 0.85; // m taken off the kerb reach by KERB_V1 (0.5 still lost laps at 1 m of drift)

  // Weighing the ways on. In traffic a driver has a handful of ways to go on: his own line, in behind a car, down either side of
  // one, each on the brakes at his mark or a little late. A few times a second he runs each of them on over the next seconds
  // against where the cars round him will be, and takes the one worth most to him, all of it in seconds: the road covered and
  // the speed at the end of it, the places he has at the next turn-in, and the risk of a touch by his nerve. Side by side, a
  // tow, a dive, backing out and single file are none of them rules here: they are what comes out.
  // What the road gives to a car kept to one side of it: the way round to the right (0) or the left (1) of a car at one of LANES
  // places across the road is laid out for the lap, the best one in that room as in ownWay, and driven at the plan's grip and brakes. k: share of the
  // plan's speed. A narrow road, a tight inside or a long way round the outside is all in there
  const LANES = 6, LANE_M = 4;
  // (made with the plan of the driver who asks first, and shared by all of a race: another race takes it over only where its own
  // first one has the very same plan, or it would not be the same race as in a page just opened)
  const sameNumbers = (a, b) => a === b || !!a && !!b && a.length === b.length && a.every((v, i) => v === b[i]);
  const samePlan = (a, b) => a.mu === b.mu && a.kA === b.kA && sameNumbers(a, b) && sameNumbers(a.muAt, b.muAt)
    && sameNumbers(a.load, b.load);
  const forgetLanes = tr => { if (tr.aiLanes) tr.aiLanes.checked = false; };
  function laneTable(tr, prof) {
    const known = tr.aiLanes;
    if (known && known.line === tr.line && (known.checked || (known.checked = samePlan(known.prof, prof)))) return known;
    const st = Math.max(1, Math.round(LANE_M / tr.ds)), n = Math.floor(tr.N / st), h = tr.L / n, O = tr.line.off, K = tr.line.kap, T = { line: tr.line, prof, checked: true, st, n, k: [] };
    // (G: the lap runs on over its start for that many places, to have it closed)
    const FB = lineBend(tr), E = edgeOf(tr), G = 64, R = n + 2 * G, [e, B, lo, hi, F] = [0, 1, 2, 3, 4].map(() => new Float64Array(R)), V = new Float64Array(n);
    for (let sd = 0; sd < 2; sd++) for (let q = 0; q < LANES; q++) {
      for (let p = 0; p < R; p++) {
        const j = ((p - G + n) % n) * st, l = 1.25 - halfOf(tr, 0, j), m = l + (halfOf(tr, 1, j) - 1.25 - l) * q / (LANES - 1); let x = (sd ? -E.LL[j] : Math.min(m, E.RL[j])) - O[j], y = (sd ? Math.max(m, -E.LL[j]) : E.RL[j]) - O[j];
        if (x > y) x = y = (x + y) / 2; lo[p] = x; hi[p] = y; e[p] = Math.max(x, Math.min(y, 0)); F[p] = FB.k[j];
      }
      sweepIn(R, e, lo, hi, F, FB.sgn, h, 4, R - 4, 60);
      for (let p = 1; p < R - 1; p++) B[p] = (e[p - 1] + e[p] + e[p + 1]) / 3; e.set(B);
      for (let p = 0; p < n; p++) { const j = p * st; V[p] = Math.abs(e[p + G]) > 0.05 ? bendV(prof, j, Math.abs(F[p + G] + FB.sgn * turnOf(e, p + G, 1, R, h)), Math.abs(F[p + G])) : prof[j]; }
      for (let p = 2 * n - 1; p >= 0; p--) { const c = p % n, w = V[(p + 1) % n]; V[c] = Math.min(V[c], Math.sqrt(w * w + 2 * h * (20 + 0.005 * w * w))); }
      const k = new Float32Array(n); for (let p = 0; p < n; p++) k[p] = Math.min(1, V[p] / prof[p * st]); T.k.push(k);
    }
    // (whose corner it will be, for two cars level: which side the next one's inside is, where it is one the cars slow for or lean
    // on their tyres in, and whether the turn-in is within 25 m: drive)
    T.cs = new Int8Array(n); T.ti = new Uint8Array(n);
    for (let p = 0; p < n; p++) {
      const j = p * st; let real = false; for (let q = 0, m = Math.round(80 / tr.ds); q <= m && !real; q += 3) { const u = (j + q) % tr.N; real = !!tr.brk[u] || Math.abs(K[u]) > 1 / 500 && loadAt(prof, u) > 0.5; }
      if (real) T.cs[p] = nextCornerSign(tr, j, 120);
      for (let q = 0, m = Math.round(25 / tr.ds); q <= m && !T.ti[p]; q += 2) if (Math.abs(K[(j + q) % tr.N]) > 1 / 250) T.ti[p] = 1;
    }
    return (tr.aiLanes = T);
  }
  const laneK = (tr, T, sd, m, j) => {
    const l = 1.25 - halfOf(tr, 0, j), r = halfOf(tr, 1, j) - 1.25, f = U.clamp((m - l) / Math.max(0.5, r - l), 0, 1) * (LANES - 1), q = Math.min(LANES - 2, Math.floor(f)), p = Math.min(T.n - 1, Math.floor(j / T.st)), a = T.k[sd * LANES + q][p];
    return a + (T.k[sd * LANES + q + 1][p] - a) * (f - q);
  };
  // Behind another car: the braking it takes, from step t on, not to be into the back of car q at any of the next moments,
  // where the two will be in the same tracks by then (bY: where this one will be across the road, after bT seconds). A driver
  // brakes for where the car ahead will be, not for its brake lights
  // (Where this one will be is the same for every car ahead: ownTrack works it out once a step, before the first of them. i, s:
  // where it is on the road, at least so many places on; e: its place beside the line, turn: how far it means to move from that)
  // Where a car is across the road a moment on, on its way to its place w beside the line (O, w at the new place; f: the share of the way it
  // makes by then). It moves over by most at the most, from the place it has on the road (y) or from the one it has beside the line (e),
  // whichever is the shorter way. Beside the line only, a car 8 m to the right of it was carried along as the line swept across the road
  // ahead of a corner, and out over the edge: every way on was reckoned on the grass, and the whole field braked for it
  const across = (y, e, w, O, f, most) => {
    const a = O + e + U.clamp((w - O - e) * f, -most, most), c = y + U.clamp((w - y) * f, -most, most);
    return (a - w) * (c - w) <= 0 ? w : Math.abs(a - w) < Math.abs(c - w) ? a : c;
  };
  const slopeOf = (tr, o) => { const i = o.loc.i, u = o.vx * tr.tx[i] + o.vy * tr.ty[i]; return u > 3 ? U.clamp((o.vx * tr.nx[i] + o.vy * tr.ny[i]) / u, -0.6, 0.6) : 0; };
  // the next turn-in: how far ahead, how far to its braking zone, and which side is the inside
  function turnIn(tr, s) {
    let z = null, d = 500; for (const q of tr.brakeZones) { const u = Tracks.fwd(tr, s, (q.s1 - 10 + tr.L) % tr.L); if (u < d) { d = u; z = q; } }
    if (z && z.ins == null) { const a = Math.floor(((z.s1 + 10) % tr.L) / tr.ds); let k = 0; for (let q = -15; q <= 15; q++) k += tr.line.kap[(a + q + tr.N) % tr.N]; z.ins = Math.abs(k) > 0.002 ? Math.sign(k) : 0; }
    return z ? { d, ins: z.ins, brk: relTo(tr, z.s0, s) } : null;
  }

  // Between two looks he still has his eyes on the cars within reach, as they are at this moment: the braking it takes now not to
  // be into the back of one of them, which is what that car is braking with itself (or has to, for the one ahead of it: it
  // comes down the row at once) and the speed between them lost over what is left of the gap
  const latV = (tr, o) => o.vx * tr.nx[o.loc.i] + o.vy * tr.ny[o.loc.i];

  // whether a person drives that car: nobody knows what it is going to do
  const isPerson = (race, o) => o.isPlayer && !race.autoPlayer;

  // The road's edge either side (sd 0 the driver's left, 1 the right), metres from its middle: an imported track's painted line,
  // each side for itself, on our own circuits half the width. outBy: how far a place across the road is past it (under 0: on it)
  const halfOf = (tr, sd, i) => (tr.edge ? tr.edge[sd][i] : tr.hwA[i]);
  const outBy = (tr, i, d) => (tr.edge ? Math.max(d - tr.edge[1][i], -d - tr.edge[0][i]) : Math.abs(d) - tr.hwA[i]);

  function upcomingZone(tr, s, range) {
    let best = null, bd = 1e9;
    for (const z of tr.brakeZones) {
      const d = Tracks.fwd(tr, s, z.s0);
      if (d < range && d < bd) { bd = d; best = z; }
    }
    return best;
  }

  function profAt(b, tr, s) {
    const f = ((s % tr.L) + tr.L) % tr.L / tr.ds;
    const i = Math.floor(f) % tr.N;
    return b.prof[i];
  }

  F1.AIRoad = {
    pitRun, HOT_LOAD, loadAt, relS, insideOf, bucket10, runAfter, nextCornerSign, lineBend, turnOf, gripV, bendV, sweepIn, brakeRoom, relTo,
    edgeOf, laneTable, forgetLanes, laneK, across, slopeOf, turnIn, latV, isPerson, halfOf, outBy, upcomingZone, profAt,
  };
})(typeof window !== 'undefined' ? window : globalThis);
