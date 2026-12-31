// Real circuits, built from surveyed track data (2026-12-15, from the local real-circuits fork).
//
// Each circuit's data (js/real/<id>.js, made from its survey by the import tools) gives the centreline
// at 2 m, its height, and two tables across the track at every sample: the surface underfoot (asphalt,
// kerb, run-off, grass, gravel, pit, wall) and the height of the ground, 40 m either side at 0.5 m
// steps; with the walls, the pit lane, the grid slots and the pit boxes. The physics reads the heights
// straight from the table (camber, crests, dips, the kerbs' rise). The road's width, its kerbs, run-off
// and walls are read off the surface table into the same per-sample fields every other circuit has
// (hwA, kerbL/kerbR, runT/runW/runS, barr), so the game's own builders draw them and the physics takes
// its surfaces from them: what is drawn is what is driven on, where the survey has it.
// One circuit (the Hungaroring) is known only by its centreline: the game builds its own kerbs, run-off,
// walls and venue round it (js/tracks.js, def.pts).
// The data files are large (1 to 2 MB each) and load only when a race there is about to be built
// (load); the menus draw the circuits from a small index (js/real/index.js). The race's worker threads
// are made from the sim modules alone, so the page hands them a circuit's data (payload, adopt).
(function simModule(G) {
  'use strict';
  (G.F1simMods = G.F1simMods || []).push(simModule); // the race and learning workers rebuild the sim from these
  const F1 = G.F1;
  const U = F1.U;
  const RD = F1.RealData = F1.RealData || {};
  const Tracks = () => F1.Tracks;

  function b64(s, Type) {
    const bin = (typeof atob === 'function') ? atob(s) : Buffer.from(s, 'base64').toString('binary');
    const u8 = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
    return Type === Uint8Array ? u8 : new Type(u8.buffer);
  }
  function smoothLoop(a, sig) {
    const n = a.length, R = Math.ceil(sig * 3), w = [];
    let ws = 0;
    for (let k = -R; k <= R; k++) { const v = Math.exp(-0.5 * (k / sig) ** 2); w.push(v); ws += v; }
    const out = new Float64Array(n);
    for (let i = 0; i < n; i++) { let s = 0; for (let k = -R; k <= R; k++) s += a[(i + k + n) % n] * w[k + R]; out[i] = s / ws; }
    return out;
  }
  // An imported circuit's pit lane: the track's own, whatever its shape. Ours is a distance out from the lap at every
  // sample, which cannot say all that a real lane does: Monaco's swings in round the inside of the last corner, Spa's
  // cuts across behind La Source. So the lane is kept as a line in the world (pit.path: points a metre apart, with where
  // each is on the lap), the cars steer along that (js/ai.js pitDrive), and the distance out is only read off it. The
  // teams' places are the track's own marked pit spots, on whichever side of the lane its garages are (Monaco's stand
  // between the lane and the track), and the walls either side of the lane are where they were measured.
  function ownLane(D, g, pit, pitOff, pitWall) {
    const { N, ds, L, x, y, tx, ty, nx, ny, hwA, barr } = g, P = D.pit, side = P.side || 1, ps = side > 0 ? 1 : 0, n0 = P.x.length;
    const mod = i => ((i % N) + N) % N, X = P.x, Y = P.y, at = new Int32Array(n0), lat = new Float64Array(n0);
    // where on the lap a point is: the nearest sample, looked for ahead of the last one's only, 80 m, or 500 where the lane
    // has left the lap behind it (Silverstone's cuts off three hundred metres of it)
    const d2 = (i, k) => (x[i] - X[k]) ** 2 + (y[i] - Y[k]) ** 2, ahead = Math.round(80 / ds);
    const onLap = (i0, a, b) => { let r = i0, rd = Infinity; const look = m => { for (let q = -2; q <= m; q++) { const i = mod(i0 + q), d = (x[i] - a) ** 2 + (y[i] - b) ** 2; if (d < rd) { rd = d; r = i; } } }; look(ahead); if (rd > 1200) look(Math.round(500 / ds)); return r; };
    let i0 = 0; for (let i = 1; i < N; i++) if (d2(i, 0) < d2(i0, 0)) i0 = i;
    for (let k = 0; k < n0; k++) {
      const b = onLap(i0, X[k], Y[k]);
      at[k] = i0 = b; lat[k] = ((X[k] - x[b]) * nx[b] + (Y[k] - y[b]) * ny[b]) * side;
    }
    // the lane proper: the run clear of the road with the most pit spots beside it, then the longest, across breaks of
    // up to 30 m; and on from both its ends to where it meets the road's edge
    const spots = P.spots || [], clear = k => lat[k] > hwA[at[k]] + 2, runs = [];
    for (let k = 0; k < n0; k++) if (clear(k)) { const r = runs[runs.length - 1]; if (r && k - r.b <= 30) r.b = k; else runs.push({ a: k, b: k }); }
    for (const r of runs) { r.m = spots.filter(s => s[2] >= r.a && s[2] <= r.b).length; r.v = r.m * 1e4 + r.b - r.a; }
    const R = runs.sort((a, b) => b.v - a.v)[0];
    if (!R || R.b - R.a < 60) return false;
    let a = R.a, b = R.b;
    while (a > 0 && R.a - a < 200 && lat[a - 1] > hwA[at[a - 1]] - 1) a--;
    while (b < n0 - 1 && b - R.b < 200 && lat[b + 1] > hwA[at[b + 1]] - 1) b++;
    // (40 m along the road's edge before and after, easing from the lane's own place there)
    // (on the track's own line where that goes on over the road; where it ends short, eased to the road's edge)
    const EASE = 40, a1 = a, b1 = b; while (a > 0 && a1 - a < EASE && lat[a - 1] > 0) a--; while (b < n0 - 1 && b - b1 < EASE && lat[b + 1] > 0) b++;
    const eA = EASE - (a1 - a), eB = EASE - (b - b1), px = [], py = [], src = [], J = [], edge = (i, k, t) => { const e = hwA[i] - 1.8, o = (e + (lat[k] - e) * U.smooth(t)) * side; px.push(x[i] + nx[i] * o); py.push(y[i] + ny[i] * o); src.push(k); };
    for (let q = Math.round(eA / ds); q > 0; q--) edge(mod(at[a] - q), a, 1 - q * ds / eA);
    for (let k = a; k <= b; k++) { px.push(X[k]); py.push(Y[k]); src.push(k); }
    for (let q = 1; q <= Math.round(eB / ds); q++) edge(mod(at[b] + q), b, 1 - q * ds / eB);
    const cum = [0]; for (let k = 1; k < px.length; k++) cum.push(cum[k - 1] + Math.hypot(px[k] - px[k - 1], py[k] - py[k - 1]));
    const n = Math.floor(cum[cum.length - 1]) + 1, wx = new Float64Array(n), wy = new Float64Array(n);
    for (let k = 0, j = 0; k < n; k++) { while (j < cum.length - 2 && cum[j + 1] < k) j++; const t = Math.min(1, (k - cum[j]) / Math.max(1e-6, cum[j + 1] - cum[j])); wx[k] = px[j] + (px[j + 1] - px[j]) * t; wy[k] = py[j] + (py[j + 1] - py[j]) * t; J.push(src[j]); }
    const ease = A => { const o = Float64Array.from(A); for (let k = 0; k < n; k++) { const r = Math.min(4, k, n - 1 - k); let s = 0; for (let q = -r; q <= r; q++) s += A[k + q]; o[k] = s / (2 * r + 1); } return o; };
    const W = { n, x: ease(ease(wx)), y: ease(ease(wy)), tx: new Float64Array(n), ty: new Float64Array(n), kap: new Float64Array(n), i: new Int32Array(n), lat: new Float64Array(n) };
    for (let k = 0; k < n; k++) { const p = Math.max(0, k - 1), q = Math.min(n - 1, k + 1), dx = W.x[q] - W.x[p], dy = W.y[q] - W.y[p], l = Math.hypot(dx, dy) || 1; W.tx[k] = dx / l; W.ty[k] = dy / l; }
    for (let k = 0; k < n; k++) { const p = Math.max(0, k - 4), q = Math.min(n - 1, k + 4); W.kap[k] = U.wrapAngle(Math.atan2(W.ty[q], W.tx[q]) - Math.atan2(W.ty[p], W.tx[p])) / Math.max(1, q - p); }
    let i1 = mod(at[a] - Math.round(eA / ds) - 2);
    for (let k = 0; k < n; k++) {
      const bi = onLap(i1, W.x[k], W.y[k]);
      W.i[k] = i1 = bi; W.lat[k] = ((W.x[k] - x[bi]) * nx[bi] + (W.y[k] - y[bi]) * ny[bi]) * side;
    }
    // its ground: the lap's own tables carry it wherever they reach; past them, and where the lap has no sample beside it
    // (behind a bend) or where the lane runs across the lap's samples more than along them (round the inside of Monaco's last
    // corner), the heights and the walls measured along the lane itself (Tracks.laneAt)
    W.z = new Float64Array(n); W.b = new Float64Array(n); W.far = new Uint8Array(n); W.wl = new Float64Array(n); W.wr = new Float64Array(n);
    for (let k = 0; k < n; k++) {
      const j = J[k], bd = (X[j] - W.x[k]) ** 2 + (Y[j] - W.y[k]) ** 2;
      W.z[k] = P.z[j]; W.b[k] = P.b[j]; W.wl[k] = P.wl[j] || 12; W.wr[k] = P.wr[j] || 12;
      const i = W.i[k], al = (W.x[k] - x[i]) * tx[i] + (W.y[k] - y[i]) * ty[i];
      const c0 = Math.max(0, k - 5), c1 = Math.min(n - 1, k + 5);
      // (or the tables' ground there is another level's: Silverstone's lane comes out 3 m under the ground beside the road)
      const nl = D.nl, tb = D.z[i] + D.hA[i * nl + Math.max(0, Math.min(nl - 1, Math.round((W.lat[k] * side - D.lat0) / D.latStep)))] * 0.001;
      if (bd < 9 && W.lat[k] > hwA[i] + 2 && (W.lat[k] > 34 || Math.abs(tb - W.z[k]) > 0.2 || Math.abs(al) > 3 || Math.abs(W.lat[c1] - W.lat[c0]) > 0.6 * (c1 - c0))) W.far[k] = 1;
    }
    { const F = W.far.slice(); for (let k = 0; k < n; k++) if (F[k]) for (let q = Math.max(0, k - 6); q <= Math.min(n - 1, k + 6); q++) if (W.lat[q] > hwA[W.i[q]] + 2) W.far[q] = 1; }
    // (by lap sample: the first and last of the lane's far points there, one more than each, 0 for none)
    if (W.far.some(v => v)) { const f = pit.farI = new Int32Array(N), g = pit.farE = new Int32Array(N); for (let k = 0; k < n; k++) if (W.far[k]) for (let q = -3; q <= 3; q++) { const i = mod(W.i[k] + q); if (!f[i]) f[i] = k + 1; g[i] = k + 1; } }
    // the distance out, read off it (where the lane cuts across behind a bend, the samples of the bend stand between the two sides')
    const sA = W.i[0], span = (W.i[n - 1] - sA + N) % N, sum = new Float64Array(span + 1), cnt = new Uint16Array(span + 1);
    for (let k = 0; k < n; k++) { const q = (W.i[k] - sA + N) % N; if (q <= span) { sum[q] += W.lat[k]; cnt[q]++; } }
    for (let q = 0, l = 0; q <= span; q++) { if (cnt[q]) { sum[q] /= cnt[q]; l = q; continue; } let m = q; while (!cnt[m]) m++; sum[q] = sum[l] + (sum[m] / cnt[m] - sum[l]) * (q - l) / (m - l); }
    let far = 0; for (let q = 0; q <= span; q++) { pitOff[mod(sA + q)] = sum[q] * side; far = Math.max(far, sum[q]); }
    // the teams' places
    const hand = [], own = spots.map(s => { let b2 = -1, bd = 400; for (let k = 0; k < n; k++) { const d = (W.x[k] - s[0]) ** 2 + (W.y[k] - s[1]) ** 2; if (d < bd) { bd = d; b2 = k; } } return b2 < 0 ? null : { k: b2, e: -(s[0] - W.x[b2]) * W.ty[b2] + (s[1] - W.y[b2]) * W.tx[b2] }; })
      .filter(s => s && s.k > EASE + 10 && s.k < n - EASE - 10 && Math.abs(s.e) > 1.8 && Math.abs(s.e) < 16);
    const room = (k, sg) => { const v = (sg === side ? P.wo : P.wi)[W.i[k]]; return v > 0 ? v : 12; }; // (metres from the lane's line to the first wall on that hand)
    let vote = 0; for (const s of own) vote += Math.sign(s.e);
    // (no marked spots: the side with more room between the lane and its wall)
    if (!own.length) for (let k = EASE; k < n - EASE; k++) vote += Math.sign(room(k, 1) - room(k, -1)) || side * 0.01;
    const ws = vote >= 0 ? 1 : -1, mine = own.filter(s => Math.sign(s.e) === ws).sort((p, q) => p.k - q.k);
    // (where the spots stand in two rows, the row at the garages; one to every 8 m)
    const es = mine.map(s => Math.abs(s.e)).sort((p, q) => p - q), eT = es.length ? es[Math.floor(es.length * 0.9)] : Math.min(4.5, 0), row = [];
    for (const s of mine) if (Math.abs(s.e) > eT - 1.2 && (!row.length || s.k - row[row.length - 1].k >= 8)) row.push(s);
    const teams = Tracks().TEAM_PLACES, gaps = teams - 1;
    if (row.length >= teams) for (let q = 0; q < teams; q++) hand.push(row[Math.round((row.length - 1) * (1 - q / gaps))]);
    else {
      // (fewer: all evenly along the row, made longer about its middle where they would stand closer than 8 m)
      const lo = EASE + 12, hi = n - EASE - 12, m = mine.length ? (mine[0].k + mine[mine.length - 1].k) / 2 : (lo + hi) / 2, len = Math.min(hi - lo, Math.max(mine.length ? mine[mine.length - 1].k - mine[0].k : 126, gaps * 8.5)), c = U.clamp(m, lo + len / 2, hi - len / 2);
      for (let q = 0; q < teams; q++) { const k = Math.round(c + len * (0.5 - q / gaps)), e = eT || U.clamp(room(k, ws) - 3.6, 2.6, 4.5); hand.push({ k, e: e * ws }); }
    }
    pit.spots = hand.map(({ k, e }) => ({ u: k, e, x: W.x[k] - W.ty[k] * e, y: W.y[k] + W.tx[k] * e, h: Math.atan2(W.ty[k], W.tx[k]) }));
    pit.boxS = hand.map(({ k }) => ((((W.i[k] * ds + (W.x[k] - x[W.i[k]]) * tx[W.i[k]] + (W.y[k] - y[W.i[k]]) * ty[W.i[k]]) % L) + L) % L));
    pit.workSide = ws; pit.path = W; pit.side = side;
    // the speed limit: the stretch clear of the road, the teams' places well inside it
    let c0 = EASE, c1 = n - 1 - EASE; while (c0 < n && W.lat[c0] < hwA[W.i[c0]] + 3) c0++; while (c1 > 0 && W.lat[c1] < hwA[W.i[c1]] + 3) c1--;
    c0 = Math.min(c0, hand[9].k - 20); c1 = Math.max(c1, hand[0].k + 20);
    pit.sIn = W.i[0] * ds; pit.sOut = W.i[n - 1] * ds; pit.len = span * ds; pit.offset = far;
    pit.limU = [Math.max(0, c0), Math.min(n - 1, c1)]; pit.limitIn = W.i[Math.max(0, c0)] * ds; pit.limitOut = W.i[Math.min(n - 1, c1)] * ds;
    // the walls: between the road and the lane (its face on either side), and beyond the lane
    const lane = pit.wallL = new Float64Array(N).fill(NaN), out = new Float64Array(N).fill(NaN), k0 = hand[9].k - 12, k1 = hand[0].k + 12, eM = Math.max(...hand.map(h => Math.abs(h.e))), box = new Uint8Array(N);
    for (let k = Math.max(0, k0); k <= Math.min(n - 1, k1); k++) box[W.i[k]] = 1;
    // (and by lap sample, where the lane itself sees its walls: the nearer edge of the inner one, the outer one's face)
    const see = new Float64Array(N).fill(-99), seeO = new Float64Array(N).fill(99);
    for (let k = 0; k < n; k++) {
      const i = W.i[k], c = Math.abs(W.tx[k] * tx[i] + W.ty[k] * ty[i]), g = W.lat[k] - (side > 0 ? W.wl[k] : W.wr[k]) * c, f = side > 0 ? W.wr[k] : W.wl[k];
      for (let r = -1; r <= 1; r++) { const j = mod(i + r); see[j] = Math.max(see[j], g); if (f < 11.9) seeO[j] = Math.min(seeO[j], f * c); }
    }
    for (let q = 0; q <= span; q++) {
      const i = mod(sA + q), o = sum[q], po = P.off[i] * side, true1 = P.near[i] && Math.abs(po - o) < 2.5; // (the walls stand where they were found, not eased as the barriers are: the wall's end is where cars turn in or out; measured from the survey's line)
      const wi = true1 && P.wi[i] > 0 ? o - po + P.wi[i] : NaN, wo = true1 && P.wo[i] > 0 ? po - o + P.wo[i] : NaN;
      const need = (sg, v) => Math.max(v, box[i] && ws === sg * side ? eM + 2.4 : 1.6);
      out[i] = o + need(1, wo === wo ? wo : seeO[i] < 99 ? seeO[i] : D.barr[ps][i] > o + 1.4 ? D.barr[ps][i] - o : 6.5); // (the lap's own barrier where nothing stands between)
      if (o < hwA[i] + 2.4) continue;
      const w0 = D.barr[ps][i], t1 = w0 < o - 1.4 ? w0 : NaN, t2 = wi === wi ? o - need(-1, wi) : NaN;
      if (t1 !== t1 && t2 !== t2) continue;
      const w = Math.max(hwA[i] + 0.3, t1 === t1 ? t1 : t2 - 0.3); pitWall[i] = Math.min(w, o - 1.6); lane[i] = Math.max(pitWall[i], t2 === t2 ? t2 : t1 + 0.3);
    }
    // (the lap's barrier is never inside the road's width, which spreads where the lane joins it: no wall for the lane where it sees none itself)
    for (let q = 0; q <= span; q++) { const i = mod(sA + q); if (see[i] > -99 && lane[i] > see[i] + 0.4) lane[i] = see[i] > 1 ? see[i] + 0.1 : NaN; }
    for (let q = 0; q <= span; q++) { const i = mod(sA + q); let v = out[i]; for (let r = -2; r <= 2; r++) { const u = out[mod(i + r)]; if (u > v) v = Math.max(v, u - Math.abs(r) * 1.5); } barr[ps][i] = v; }
    pit.eM = eM;
    // (and as the lane itself has them, clear of the cars in it and at the teams' places)
    for (let k = 0; k < n; k++) { const at = k >= k0 && k <= k1; W.wl[k] = Math.max(W.wl[k], at && ws < 0 ? eM + 2.4 : 1.6); W.wr[k] = Math.max(W.wr[k], at && ws > 0 ? eM + 2.4 : 1.6); }
    return true;
  }
  // running median round the lap, r samples either side
  function medLoop(a, r) {
    const n = a.length, out = new Float64Array(n), w = [];
    for (let i = 0; i < n; i++) {
      w.length = 0; for (let q = -r; q <= r; q++) w.push(a[(i + q + n) % n]);
      w.sort((p, q) => p - q); out[i] = w[r];
    }
    return out;
  }

  // ---- the tables: surface class and height across the track ----
  // class codes are the game's SURF (0 asphalt .. 6 wall), 255 where the survey found no surface
  function profC(tr, i, d) {
    const P = tr.survey, k = Math.round((d - P.lat0) / P.step);
    if (k < 0 || k >= P.nl) return 255;
    return P.cls[i * P.nl + k];
  }
  function profH(tr, i, d) {
    const P = tr.survey, f = (d - P.lat0) / P.step;
    const k = Math.max(0, Math.min(P.nl - 2, Math.floor(f))), t = Math.max(0, Math.min(1, f - k));
    const a = P.h[i * P.nl + k], b = P.h[i * P.nl + k + 1];
    return (a + (b - a) * t) * 0.001;
  }

  function build(def) {
    // (in Node the tools read a circuit's data here, tools/load.js loadSync; the page loads it first, load)
    if (!RD[def.id] && F1.RealTracks.loadSync) F1.RealTracks.loadSync(def.id);
    const D = RD[def.id];
    if (!D) throw new Error('real circuit data not loaded: ' + def.id);
    // (only a centreline: it goes into the def, and js/tracks.js builds the rest as for our own circuits)
    if (D.proc) {
      Object.assign(def, { pts: D.pts, width: D.width, pit: Object.assign({}, D.pit), Hof: centreTerrain, smooth: 12 });
      return null;
    }
    const SURF = F1.SURF;
    const N = D.N;
    const x = new Float64Array(D.x), y = new Float64Array(D.y);
    let L = 0;
    for (let i = 0; i < N; i++) { const j = (i + 1) % N; L += Math.hypot(x[j] - x[i], y[j] - y[i]); }
    const ds = L / N;
    const tx = new Float64Array(N), ty = new Float64Array(N), nx = new Float64Array(N), ny = new Float64Array(N), kap = new Float64Array(N);
    for (let i = 0; i < N; i++) {
      const a = (i - 1 + N) % N, b = (i + 1) % N;
      let dx = x[b] - x[a], dy = y[b] - y[a];
      const l = Math.hypot(dx, dy); dx /= l; dy /= l;
      tx[i] = dx; ty[i] = dy; nx[i] = -dy; ny[i] = dx; // n points to the driver's right
    }
    for (let i = 0; i < N; i++) {
      const a = (i - 1 + N) % N, b = (i + 1) % N;
      kap[i] = U.wrapAngle(Math.atan2(ty[b], tx[b]) - Math.atan2(ty[a], tx[a])) / (2 * ds);
    }
    const kapS = smoothLoop(kap, 2);
    for (let i = 0; i < N; i++) kap[i] = kapS[i];
    const street = def.style === 'street';
    const P = { lat0: D.lat0, step: D.latStep, nl: D.nl, cls: D.clsA || (D.clsA = b64(D.cls, Uint8Array)), h: D.hA || (D.hA = b64(D.hrel, Int16Array)) };
    const nl = P.nl, st = P.step, mid = Math.round(-P.lat0 / st), C = P.cls;
    const cell = (i, k) => (k < 0 || k >= nl ? 255 : C[i * nl + k]);

    // ---- the road's width: the surveyed asphalt either side of the centreline ----
    // (out from the centre over asphalt, a painted line or seam up to a metre wide counted as road, to the
    // first kerb or the end of the asphalt. Where asphalt run-off carries straight on from the road on
    // one side (the survey does not tell the two apart) that side reads far too wide: the narrower side
    // stands for both there. Both sides near alike, their mean.)
    const eOf = (i, sg) => {
      let e = 0, gap = 0;
      for (let k = 0; k < mid; k++) {
        const c = cell(i, mid + sg * k);
        if (c === SURF.ASPHALT) { e = k * st; gap = 0; } else if (c === SURF.KERB || (gap += st) > 1.0) break;
      }
      return e + st / 2;
    };
    const raw = new Float64Array(N);
    for (let i = 0; i < N; i++) {
      const a = eOf(i, -1), b = eOf(i, 1);
      raw[i] = Math.abs(a - b) <= 1.5 ? (a + b) / 2 : Math.min(a, b) + 0.75;
    }
    // (a run-off's mouth, tens of metres of asphalt beside the road both sides, is no wider road: the
    // median over 100 m takes those out, a wide stretch of real road such as a start straight stays;
    // then eased over some 10 m, as the builder's widths ease)
    // (def.roadW: a survey whose road and run-off are one surface, Jeddah's, has its width given)
    // (and where paved run-off lies beside the road on both sides, Raidillon's or Pouhon's at Spa, the
    // survey cannot tell road from run-off at all: no stretch is drawn more than 1.3 times the
    // circuit's usual width, the widest real stretches, the start straights, being about that)
    const med = medLoop(raw, 25), srt = Array.from(raw).sort((p, q) => p - q), cap = srt[N >> 1] * 1.3;
    for (let i = 0; i < N; i++) med[i] = Math.min(med[i], cap);
    const hwA = smoothLoop(med, 4);
    // (an imported circuit's given width is the most it is drawn: its narrow places stay narrow)
    for (let i = 0; i < N; i++) hwA[i] = Math.max(3.6, def.roadW ? (def.imported ? Math.min(def.roadW / 2, hwA[i]) : def.roadW / 2) : hwA[i]);
    // the surveyed walls, cleaned (a gap of a few metres in a wall, a seam in the survey, is closed by the wall
    // either side, a running median over 18 m, and no wall steps out or in faster than 1.2 m a metre, so a car meets
    // a wall's face and never the corner of a sudden step)
    const barr = [new Float64Array(D.barr[0]), new Float64Array(D.barr[1])], wall = barr.map(b => {
      const m = medLoop(b, 4), k = 1.2 * ds;
      for (let i = 0; i < N; i++) m[i] = Math.min(b[i], m[i]);
      for (let pass = 0; pass < 2; pass++) {
        for (let i = 0; i < N; i++) { const j = (i + 1) % N; if (m[j] > m[i] + k) m[j] = m[i] + k; }
        for (let i = N - 1; i >= 0; i--) { const j = (i + 1) % N; if (m[i] > m[j] + k) m[i] = m[j] + k; }
      }
      return m;
    });
    // (an imported circuit is drawn with its own walls, so the road is fitted between them: its drawn width eases in
    // at 1 in 10 to leave a metre to the nearer one. On ours the walls are drawn where we put them, and give way below)
    if (def.imported) {
      for (let i = 0; i < N; i++) hwA[i] = Math.min(hwA[i], Math.max(3, Math.min(wall[0][i], wall[1][i]) - 1));
      for (let q = 1; q < 2 * N; q++) hwA[q % N] = Math.min(hwA[q % N], hwA[(q - 1) % N] + 0.1 * ds);
      for (let q = 2 * N - 1; q > 0; q--) hwA[(q - 1) % N] = Math.min(hwA[(q - 1) % N], hwA[q % N] + 0.1 * ds);
    }
    let hwS = 0; for (let i = 0; i < N; i++) hwS += hwA[i];
    const hw = hwS / N, w = hw * 2;

    // ---- kerbs: where the survey has kerb just beyond the road's edge ----
    const kerbL = new Uint8Array(N), kerbR = new Uint8Array(N), kws = [];
    for (let i = 0; i < N; i++) for (let side = 0; side < 2; side++) {
      const sg = side ? 1 : -1, k0 = Math.round((hwA[i] - 0.75) / st), k1 = Math.round((hwA[i] + 2.5) / st);
      let n = 0; for (let k = k0; k <= k1; k++) if (cell(i, mid + sg * k) === SURF.KERB) n++;
      if (n * st >= 0.75) { (side ? kerbR : kerbL)[i] = 1; kws.push(n * st); }
    }
    // (gaps of a few metres closed, pieces shorter than 8 m dropped: the survey's kerbs are meshes with
    // seams, ours are drawn in runs)
    for (const K of [kerbL, kerbR]) {
      for (let pass = 0; pass < 2; pass++) {
        let s0 = 0; while (s0 < N && K[s0] === pass) s0++;
        if (s0 >= N) continue;
        for (let q = 0; q < N; q++) {
          const i0 = (s0 + q) % N;
          if (K[i0] !== pass || K[(i0 - 1 + N) % N] === pass) continue;
          let n = 0; while (n < N && K[(i0 + n) % N] === pass) n++;
          if (pass === 0 ? n <= 3 : n < 4) for (let k = 0; k < n; k++) K[(i0 + k) % N] = 1 - pass;
        }
      }
    }
    kws.sort((a, b) => a - b);
    const kerbW = kws.length ? U.clamp(kws[kws.length >> 1], 0.9, 2.0) : (street ? 0.9 : 1.3);

    // ---- the walls, clear of the road and its kerbs ----
    for (let side = 0; side < 2; side++) {
      const b = barr[side], m = wall[side], K = side ? kerbR : kerbL;
      // (an imported circuit's kerb hard against its wall is one to look at, not to ride: the line and the wall leave it out)
      if (def.imported) for (let i = 0; i < N; i++) if (K[i] && m[i] < hwA[i] + kerbW + 0.6) K[i] = 0;
      for (let i = 0; i < N; i++) b[i] = Math.max(hwA[i] + (K[i] ? kerbW : 0) + 0.6, m[i]);
    }

    // ---- pit lane: the surveyed lane, as an offset from the centreline ----
    const pit = { side: 1, offset: 20, lane: def.pitLane || 11, entry: 0, exit: 0 };
    const pitOff = new Float64Array(N).fill(NaN), pitWall = new Float64Array(N).fill(NaN);
    const lane = !!(def.imported && D.pit && D.pit.wl && ownLane(D, { N, ds, L, x, y, tx, ty, nx, ny, hwA, barr, wall }, pit, pitOff, pitWall));
    if (D.pit && !lane) {
      let off = D.pit.off, near = D.pit.near;
      const side = D.pit.side || 1;
      pit.side = side;
      // the lane proper: where the surveyed lane runs clear of the track on the pit side, across
      // breaks of up to 30 m where it is still apart from it. (The survey also follows service roads
      // that run beside the track elsewhere, Jeddah's Corniche: the lane is the run with the most of
      // the surveyed pit boxes beside it, then the longest.)
      const boxAt = new Uint16Array(N); for (const pb of D.pits || []) boxAt[Math.floor((((pb[0] % L) + L) % L) / ds) % N]++;
      const nBox = (D.pits || []).length;
      const pick = () => {
        const clear = new Uint8Array(N), gap = Math.round(30 / ds);
        for (let i = 0; i < N; i++) clear[i] = near[i] && off[i] * side > hwA[i] + 2 ? 1 : 0;
        for (let i = 0; i < N; i++) if (clear[i] && !clear[(i + 1) % N]) {
          let k = 1; while (k <= gap && !clear[(i + k) % N] && near[(i + k) % N] && off[(i + k) % N] * side > hwA[(i + k) % N] - 1) k++;
          if (k <= gap && clear[(i + k) % N]) for (let q = 1; q < k; q++) clear[(i + q) % N] = 1;
        }
        let bst = null;
        for (let i = 0; i < N; i++) if (clear[i] && !clear[(i - 1 + N) % N]) {
          let j = i, n = 0, nb = boxAt[i]; while (clear[(j + 1) % N] && n < N) { j = (j + 1) % N; n++; nb += boxAt[j]; }
          if (!bst || nb > bst.nb || (nb === bst.nb && n > bst.n)) bst = { a: i, b: j, n, nb };
        }
        return bst;
      };
      let best = pick();
      // Where the surveyed lane line misses most of the surveyed boxes (Jeddah's wanders across the
      // track), the lane is laid along the boxes instead: their own distance out, carried 150 m on
      // past the first and last of them before it eases in.
      if (nBox >= 4 && (!best || best.nb < nBox / 4)) {
        // (the boxes in order along the lap, the first of them the one after the widest gap between two)
        const T = Tracks(), bs = D.pits.map(pb => [(((pb[0] % L) + L) % L), Math.abs(pb[1])]).sort((p1, p2) => p1[0] - p2[0]);
        let g0 = 0, gw = -1;
        for (let q = 0; q < bs.length; q++) { const w = T.fwd({ L }, bs[q][0], bs[(q + 1) % bs.length][0]); if (w > gw) { gw = w; g0 = (q + 1) % bs.length; } }
        for (let q = 0; q < g0; q++) bs.push(bs.shift());
        const first = bs[0][0], spanB = T.fwd({ L }, first, bs[bs.length - 1][0]), ext = 150;
        off = new Float64Array(N); near = new Uint8Array(N);
        for (let u = -ext; u <= spanB + ext; u += ds) {
          const i = Math.floor((((first + u) % L) + L) % L / ds) % N;
          let q = 0; while (q < bs.length - 1 && T.fwd({ L }, first, bs[q + 1][0]) < u) q++;
          off[i] = bs[Math.max(0, Math.min(bs.length - 1, q))][1] * side; near[i] = 1;
        }
        best = pick();
      }
      if (best) {
        // (either side of the lane proper the surveyed lane is followed in as long as it is still
        // apart from the track on the pit side, up to 150 m: how far out and how sharply a real lane
        // leaves and rejoins; then 40 m easing onto the road's edge)
        const ext = Math.round(150 / ds), ease = Math.round(40 / ds);
        const apart = i => near[i] && off[i] * side > hwA[i] - 1;
        let a = best.a, b = best.b;
        for (let k = 0; k < ext && apart((a - 1 + N) % N); k++) a = (a - 1 + N) % N;
        for (let k = 0; k < ext && apart((b + 1) % N); k++) b = (b + 1) % N;
        const a0 = (a - ease + N) % N, span = (b - a + N) % N, len0 = span + 2 * ease;
        const o = new Float64Array(len0 + 1);
        for (let k = 0; k <= len0; k++) {
          const i = (a0 + k) % N, edge = hwA[i] - 1;
          const raw = k < ease ? Math.max(edge, off[a] * side) : k > ease + span ? Math.max(edge, off[b] * side) : Math.max(edge, apart(i) ? off[i] * side : edge);
          const t = k < ease ? U.smooth(k / ease) : k > ease + span ? U.smooth((len0 - k) / ease) : 1;
          o[k] = edge + (raw - edge) * t;
        }
        // (the line smoothed over some 22 m, three times; then nowhere moving out from the track faster than
        // 0.3 m a metre, which only ever brings it in: a car at the pit limit takes the swing without
        // running wide into the lane's outer wall)
        for (let pass = 0; pass < 3; pass++) {
          const tmp = Float64Array.from(o);
          for (let k = 5; k <= len0 - 5; k++) { let sm = 0; for (let q = -5; q <= 5; q++) sm += tmp[k + q]; o[k] = sm / 11; }
        }
        const step = 0.3 * ds;
        for (let pass = 0; pass < 2; pass++) {
          for (let k = 1; k <= len0; k++) o[k] = Math.min(o[k], o[k - 1] + step);
          for (let k = len0 - 1; k >= 0; k--) o[k] = Math.min(o[k], o[k + 1] + step);
        }
        // A lane can only be drawn and driven as an offset from the lap where it stays outside the
        // centre of any bend it runs on the inside of (as js/tracks.js keeps ours): past that its offset
        // line folds over itself. Where a surveyed lane cuts across the inside of a hairpin instead
        // (Spa's exit beyond La Source), it joins the track before the bend: from the lane's middle
        // outwards, the lane ends at the first sample it would fold at, and leaves and rejoins the road's
        // edge there no faster than 0.3 m a metre as before.
        const foldAt = k => {
          const i = (a0 + k) % N;
          let c = 0; for (let q = -3; q <= 3; q++) c = Math.max(c, kap[(i + q + N) % N] * side);
          return c > 1e-4 && o[k] > Math.max(hwA[i] - 1, 0.8 / c - pit.lane / 2 - 1) + 0.3;
        };
        const mid = ease + Math.round(((best.a - a + N) % N + (best.b - a + N) % N) / 2);
        let k0 = 0, k1 = len0;
        for (let k = mid; k <= len0; k++) if (foldAt(k)) { k1 = k; break; }
        for (let k = mid; k >= 0; k--) if (foldAt(k)) { k0 = k; break; }
        const edgeAt = k => hwA[(a0 + k) % N] - 1;
        o[k0] = Math.min(o[k0], edgeAt(k0)); o[k1] = Math.min(o[k1], edgeAt(k1));
        for (let pass = 0; pass < 2; pass++) {
          for (let k = k0 + 1; k <= k1; k++) o[k] = Math.min(o[k], o[k - 1] + step);
          for (let k = k1 - 1; k >= k0; k--) o[k] = Math.min(o[k], o[k + 1] + step);
          if (pass === 0) { const tmp = Float64Array.from(o); for (let k = k0 + 2; k <= k1 - 2; k++) o[k] = (tmp[k - 2] + tmp[k - 1] + tmp[k] + tmp[k + 1] + tmp[k + 2]) / 5; }
        }
        for (let k = k0; k <= k1; k++) o[k] = Math.max(o[k], edgeAt(k));
        for (let k = k0; k <= k1; k++) pitOff[(a0 + k) % N] = o[k] * side;
        const sA = (a0 + k0) % N, sB = (a0 + k1) % N, len = k1 - k0;
        pit.sIn = sA * ds; pit.sOut = sB * ds; pit.len = len * ds;
        let m = 0; for (let k = k0; k <= k1; k++) m = Math.max(m, o[k]); pit.offset = m;
        // the speed limit: from where the lane runs clear of the track (its walls begin) to where it
        // comes back, and no nearer its ends than 40 m
        // (a pit wall wherever there is room for one between the road's edge and the lane: the real lanes
        // run closer to the track than ours, 22 m out, Baku's 13 m from its middle behind a wall)
        const clr = k => o[k] - pit.lane / 2 - 0.4 >= hwA[(a0 + k) % N] + 0.6;
        let c0 = k0 + ease, c1 = k1 - ease;
        for (let k = k0; k <= k1; k++) if (clr(k)) { c0 = Math.max(k, k0 + ease); break; }
        for (let k = k1; k >= k0; k--) if (clr(k)) { c1 = Math.min(k, k1 - ease); break; }
        pit.limitIn = ((a0 + c0) % N) * ds; pit.limitOut = ((a0 + c1) % N) * ds;
        for (let k = k0; k <= k1; k++) {
          const i = (a0 + k) % N, ok = o[k], ps = side > 0 ? 1 : 0;
          // (the lane's outer wall clear of its widest over 8 m either side, so a swing out has room)
          let ow = ok; for (let q = -4; q <= 4; q++) if (k + q >= k0 && k + q <= k1) ow = Math.max(ow, o[k + q]);
          barr[ps][i] = Math.max(barr[ps][i], ow + pit.lane / 2 + 1.0);
          // (the pit wall no further out than the lane's nearest over 12 m either side: a car on the
          // fast lane where the lane swings in toward the track keeps its room)
          let iw = ok; for (let q = -6; q <= 6; q++) if (k + q >= k0 && k + q <= k1) iw = Math.min(iw, o[k + q]);
          if (clr(k) && iw - pit.lane / 2 - 0.4 >= hwA[i] + 0.6) pitWall[i] = Math.min(iw - pit.lane / 2 - 0.4, hwA[i] + 4.5);
        }
      }
    }
    if (pit.sIn == null) { // (no surveyed lane: a token one on the right of the start straight)
      pit.sIn = L - 400; pit.sOut = 200; pit.len = 600; pit.limitIn = L - 300; pit.limitOut = 100;
    }
    pit.entry = pit.sIn - L; pit.exit = pit.sOut;
    pit.off = pitOff; pit.wall = pitWall; pit.limit = 80 / 3.6;
    // the teams' boxes: the surveyed pit boxes inside the speed limit, spread down the lane
    if (!pit.boxS) {
      const T = Tracks(), teams = T.TEAM_PLACES, gaps = teams - 1, inLim = s => T.inRange({ L }, s, pit.limitIn, pit.limitOut);
      // (one box to every 8 m at the most: some surveys list a garage twice)
      const cand = [];
      for (const s of (D.pits || []).map(p => (((p[0] % L) + L) % L)).filter(inLim).sort((a, b) => T.fwd({ L }, pit.limitIn, a) - T.fwd({ L }, pit.limitIn, b)))
        if (!cand.length || T.fwd({ L }, cand[cand.length - 1], s) >= 8) cand.push(s);
      const boxS = [];
      if (cand.length >= teams) for (let b = 0; b < teams; b++) boxS.push(cand[Math.round((cand.length - 1) * (1 - b / gaps))]);
      else {
        const room = T.fwd({ L }, pit.limitIn, pit.limitOut) - 20, gap = Math.min(16, room / gaps);
        for (let b = 0; b < teams; b++) boxS.push((pit.limitOut - 10 - b * gap + L) % L);
      }
      pit.boxS = boxS;
    }
    pit.boxEnds = Tracks().rowEnds(pit.boxS, L);

    // keep neighbouring parts of the lap apart, and walls inside a tight bend from folding over
    const hash = Tracks().makeHash(x, y, 40);
    for (let i = 0; i < N; i++) for (let side = 0; side < 2; side++) {
      const sgn = side ? 1 : -1;
      let lim = barr[side][i];
      hash.near(x[i], y[i], 160, j => {
        let sep = Math.abs(i - j); sep = Math.min(sep, N - sep) * ds;
        if (sep < 120) return;
        const dx = x[j] - x[i], dy = y[j] - y[i];
        if (Math.abs(dx * tx[i] + dy * ty[i]) > 25) return;
        const lat = (dx * nx[i] + dy * ny[i]) * sgn;
        if (lat <= 0) return;
        // (never further out than an imported circuit's own wall, which is drawn where it is)
        if (lat / 2 < lim) lim = def.imported ? Math.min(lim, Math.max(hwA[i] + 0.6, lat / 2)) : Math.max(hwA[i] + 1.2, lat / 2);
      });
      // (the pit lane keeps its room, whatever runs beyond it)
      if (!isNaN(pitOff[i]) && sgn === pit.side) { if (lane) continue; lim = Math.max(lim, Math.abs(pitOff[i]) + pit.lane / 2 + 1.0); }
      let c = 0; for (let q = -3; q <= 3; q++) c = Math.max(c, kap[(i + q + N) % N] * sgn);
      if (c > 1e-4) {
        const need = !isNaN(pitOff[i]) && sgn === pit.side ? Math.abs(pitOff[i]) + pit.lane / 2 + 0.3 : hwA[i] + 0.3;
        lim = Math.min(lim, Math.max(need, 0.65 / c));
      }
      barr[side][i] = lim;
    }

    // ---- run-off: what the survey has beyond the kerb, out to the wall ----
    // (one surface a side at every sample, as our builder lays it: the first that runs on for more than
    // a metre, and how far. A strip of tarmac up to 3.5 m wide in front of a gravel trap is the trap's
    // runS; anything paved is TARMAC, the road's own asphalt included, as the run-off of a modern
    // circuit is; where the survey found nothing, the venue's ground beyond)
    const runT = [new Uint8Array(N), new Uint8Array(N)], runW = [new Float64Array(N), new Float64Array(N)], runS = [new Float64Array(N), new Float64Array(N)];
    const offC = street ? SURF.TARMAC : def.style === 'modern' ? SURF.GRAVEL : SURF.GRASS;
    const kind = c => (c === SURF.ASPHALT || c === SURF.TARMAC || c === SURF.PIT || c === SURF.KERB ? SURF.TARMAC : c === SURF.GRASS || c === SURF.GRAVEL ? c : c === SURF.WALL ? -1 : offC);
    for (let i = 0; i < N; i++) for (let side = 0; side < 2; side++) {
      const sg = side ? 1 : -1, kb = (side ? kerbR : kerbL)[i] ? kerbW : 0, wall = barr[side][i] - 0.5;
      const segs = [];
      for (let d = hwA[i] + kb + 0.25; d < Math.min(wall, -P.lat0 - 0.5); d += st) {
        const t = kind(cell(i, mid + sg * Math.round(d / st)));
        if (t < 0) break;
        const s = segs[segs.length - 1];
        if (s && s.t === t) s.d1 = d + st / 2; else segs.push({ t, d0: d - st / 2, d1: d + st / 2 });
      }
      // (a change of surface for under a metre is a seam: it joins what is either side)
      for (let k = 1; k < segs.length - 1; k++) if (segs[k].d1 - segs[k].d0 < 1.0 && segs[k - 1].t === segs[k + 1].t) { segs[k - 1].d1 = segs[k + 1].d1; segs.splice(k, 2); k--; }
      const e = d => Math.max(0, Math.min(d, wall) - hwA[i]);
      let t = offC, rw = kb + 0.5, rs = 0;
      if (segs.length) {
        const a = segs[0], b = segs[1];
        if (a.t === SURF.TARMAC && b && b.t === SURF.GRAVEL && a.d1 - a.d0 <= 3.5) { t = SURF.GRAVEL; rs = e(a.d1); rw = e(b.d1); }
        else { t = a.t; rw = e(a.d1); }
      }
      runT[side][i] = t; runW[side][i] = Math.max(kb + 0.3, Math.min(rw, barr[side][i] - hwA[i] - 0.5)); runS[side][i] = rs > kb + 0.05 ? rs : 0;
    }
    // (the run-off's reach smoothed over 10 m within one surface, so its drawn edge runs in lines)
    for (let side = 0; side < 2; side++) {
      const W = runW[side], T = runT[side], m = medLoop(W, 2);
      for (let i = 0; i < N; i++) if (T[(i - 1 + N) % N] === T[i] && T[(i + 1) % N] === T[i]) W[i] = m[i];
    }
    // (beside the pit lane the run-off is the venue's own, as our builder has it)
    const ps = pit.side > 0 ? 1 : 0;
    for (let i = 0; i < N; i++) if (!isNaN(pitOff[i])) { runT[ps][i] = street ? SURF.TARMAC : SURF.GRASS; runS[ps][i] = 0; }

    // ---- the survey's ground, made fit to drive on ----
    // between the road's edge and the barrier no raised pavement or gutter inside a wall (a town's
    // kerbstones stand beyond its barriers; a car that runs wide meets the barrier, not a 15 cm step
    // that throws it into a spin)
    // (an imported circuit is drawn with the ground it has, so it is driven on as it is, slopes and all: only a step, a
    // kerbstone's or a seam's, is made a ramp a car can roll over, 6 cm in half a metre, 2.5 cm right beside the road, or
    // half as steep again as the ground is there over 2 m. A wall's top, or a ledge of over 25 cm, is no ground: what
    // is before it goes on under it, and the car meets the wall)
    if (def.imported && !D.flatDone) {
      D.flatDone = D.laneDone = true;
      const H = P.h, road = c => c === 0 || c === 1 || c === 5, sgnPit = sg => sg === pit.side;
      const cell = d => Math.max(0, Math.min(nl - 1, mid + Math.round(d / st)));
      const walk = (i, from, to) => {
        const sg = to > from ? 1 : -1;
        for (let k = from + sg; (to - k) * sg >= 0; k += sg) {
          const q = i * nl + k, was = H[q - sg]; if (road(C[q]) && Math.abs(k - mid) * st < hwA[i] + 3) continue;
          const q4 = i * nl + Math.max(0, Math.min(nl - 1, k + 3 * sg)), dh = Math.abs(H[q] - was);
          if ((C[q] === 6 && dh > 60) || (dh > 250 && Math.abs(H[q4] - was) < 2 * dh)) { H[q] = was; continue; }
          const r = Math.max(C[q] === 2 && Math.abs(k - mid) * st < hwA[i] + 3 ? 25 : 60, Math.abs(H[q4] - was) * 0.375);
          H[q] = Math.max(was - r, Math.min(was + r, H[q]));
        }
      };
      // (out from the road to its barriers; past a pit wall the lane has a height of its own, and it goes out from that)
      for (let i = 0; i < N; i++) for (let side = 0; side < 2; side++) {
        const sg = side ? 1 : -1, end = mid + sg * Math.ceil((barr[side][i] + 1) / st), o = pitOff[i], w = pitWall[i], c = cell(o);
        if (sgnPit(sg) && o === o && w === w && Math.abs(c - mid) * st > w + 0.5) { const m = cell(sg * w); walk(i, mid, m); walk(i, c, m + sg); walk(i, c, Math.max(0, Math.min(nl - 1, end))); }
        else walk(i, mid, Math.max(0, Math.min(nl - 1, end)));
      }
    }
    if (!D.flatDone) {
      D.flatDone = true;
      const H = P.h, road = c => c === 0 || c === 1 || c === 5;
      for (let i = 0; i < N; i++) for (let side = 0; side < 2; side++) {
        const sg = side ? 1 : -1, lim = Math.min(nl - 1, Math.max(0, mid + sg * Math.ceil(barr[side][i] / st)));
        let edgeH = H[i * nl + mid];
        for (let k = mid; side ? k <= lim : k >= lim; k += sg) {
          const q = i * nl + k;
          if (road(C[q])) { edgeH = H[q]; continue; }
          // (paved ground beside the road, within 3 m of its edge, is the same road under another
          // surface: Monaco's line runs two wheels on it a fifth of the time, and dropping up to 6 cm
          // into it shook the car like a gutter; it is level with the edge, give or take 1 cm)
          const near = C[q] === 2 && Math.abs(k - mid) * st < hwA[i] + 3;
          if (H[q] > edgeH + (near ? 10 : 20)) H[q] = edgeH + (near ? 10 : 20);
          if (H[q] < edgeH - (near ? 10 : 60)) H[q] = edgeH - (near ? 10 : 60);
        }
      }
    }
    // The pit lane at one height across, its survey's own (the mean of its pit cells), and the ground
    // between the road's edge and the lane a ramp from one to the other: the survey leaves a strip of
    // unclassed ground there at the road's height, a step of up to 1.4 m to Spa's lane that a car on
    // the lane's inner side stuck on. Where the lane meets the road, entry and exit, it comes to the
    // road edge's height. (Once per circuit's data, as the levelling.)
    if (!D.laneDone) {
      D.laneDone = true;
      const H = P.h, sg = pit.side > 0 ? 1 : -1, hl = pit.lane / 2;
      const kOf = dd => mid + sg * Math.round(dd / st), inK = k => k >= 0 && k < nl;
      const raw = new Float64Array(N).fill(NaN);
      for (let i = 0; i < N; i++) if (!isNaN(pitOff[i])) {
        const o = Math.abs(pitOff[i]); let sm = 0, n = 0;
        for (let dd = Math.max(0, o - hl); dd <= o + hl; dd += st) { const k = kOf(dd); if (inK(k) && C[i * nl + k] === SURF.PIT) { sm += H[i * nl + k]; n++; } }
        const k0 = kOf(o); raw[i] = n ? sm / n : inK(k0) ? H[i * nl + k0] : H[i * nl + mid];
      }
      const laneH = Float64Array.from(raw);
      for (let i = 0; i < N; i++) if (!isNaN(raw[i])) {
        let sm = 0, n = 0; for (let q = -5; q <= 5; q++) { const v = raw[(i + q + N) % N]; if (!isNaN(v)) { sm += v; n++; } }
        laneH[i] = sm / n;
      }
      for (let i = 0; i < N; i++) if (!isNaN(pitOff[i])) {
        const o = Math.abs(pitOff[i]), kb = (sg > 0 ? kerbR[i] : kerbL[i]) ? kerbW : 0;
        const e = hwA[i] + kb + 0.25, li = Math.max(e, o - hl), lo = o + hl + 1;
        const kE = kOf(hwA[i]), he = inK(kE) ? H[i * nl + kE] : H[i * nl + mid];
        const w = U.smooth(U.clamp((o - hwA[i]) / (hl + 2), 0, 1)), lh = he + (laneH[i] - he) * w;
        for (let dd = e; dd <= lo; dd += st) {
          const k = kOf(dd); if (!inK(k)) break;
          H[i * nl + k] = Math.round(dd < li ? he + (lh - he) * (dd - e) / Math.max(st, li - e) : lh);
        }
      }
    }
    // (after the levelling above) The road's surveyed heights, smoothed: read off the track mesh they
    // carry its triangle seams and the raster's steps, some 10 mm of wiggle every 2 m, which the car felt
    // as a constant rattle and Monaco as a cobbled street. Each driving-surface cell becomes a weighted
    // mean over about 12 m along the track and 1.5 m across, taken only from driving-surface cells, so
    // kerbs, walls and verges keep their shapes and the real undulation (crests, dips, camber) stays;
    // kerbs along the kerb only, 6 m, so a kerb keeps its rise but loses the survey's steps.
    if (!D.hSmoothed) {
      D.hSmoothed = true;
      const H = P.h, src = Int16Array.from(H);
      const drive = c => c === SURF.ASPHALT || c === SURF.TARMAC || c === SURF.PIT;
      const WA = [1, 2, 4, 6, 8, 9, 8, 6, 4, 2, 1], WC = [1, 3, 4, 3, 1], WK = [1, 3, 6, 8, 6, 3, 1];
      for (let i = 0; i < N; i++) for (let k = 0; k < nl; k++) {
        const q = i * nl + k, c = C[q];
        let s = 0, ww = 0;
        if (drive(c)) {
          for (let a = -5; a <= 5; a++) {
            const r = ((i + a + N) % N) * nl;
            for (let b = -2; b <= 2; b++) {
              const kk = k + b; if (kk < 0 || kk >= nl) continue;
              const qq = r + kk; if (!drive(C[qq])) continue;
              const wq = WA[a + 5] * WC[b + 2]; s += src[qq] * wq; ww += wq;
            }
          }
        } else if (c === SURF.KERB) {
          for (let a = -3; a <= 3; a++) { const qq = ((i + a + N) % N) * nl + k; if (C[qq] !== SURF.KERB) continue; s += src[qq] * WK[a + 3]; ww += WK[a + 3]; }
        } else continue;
        // (an imported circuit is drawn as it was measured: noise is taken out, 6 mm at most, never the shape)
        H[q] = def.imported ? Math.max(src[q] - 6, Math.min(src[q] + 6, Math.round(s / ww))) : Math.round(s / ww);
      }
    }

    // ---- sectors, overtaking zones, grid ----
    const sectors = [0, L * (def.s1 || 0.33), L * (def.s2 || 0.68)];
    let drs;
    if (def.drs) drs = def.drs.map(([act, end, det]) => ({ act: act % L, end: end % L, det: ((det != null ? det : act - 230) + L) % L }));
    else {
      const runs = [];
      // (counted from the tightest bend: a surveyed line has kinks of its own, and one at the start line
      // cut the start straight in two)
      let start = 0; for (let i = 0; i < N; i++) if (Math.abs(kap[i]) > Math.abs(kap[start])) start = i;
      // (straights as our builder finds them; a street circuit's or a dune circuit's bend a little,
      // so where that finds fewer than two, a street's measure as well, bends gentler than 250 m over
      // 300 m, then a banked or sweeping run onto a straight, gentler than 150 m)
      for (const [kq, lq] of [[1 / 700, 380], [1 / 250, 300], [1 / 150, 300]]) {
        if (runs.length >= 2) break;
        let i0 = -1;
        for (let k = 0; k <= N; k++) {
          const i = (start + k) % N, s = Math.abs(kap[i]) < kq;
          if (s && i0 < 0) i0 = k;
          if ((!s || k === N) && i0 >= 0) {
            const len = (k - i0) * ds, s0 = ((start + i0) % N) * ds;
            if (len > lq && !runs.some(r => Tracks().fwd({ L }, r.s0, s0) < r.len || Tracks().fwd({ L }, s0, r.s0) < len)) runs.push({ s0, len });
            i0 = -1;
          }
        }
      }
      runs.sort((a, b) => b.len - a.len);
      drs = runs.slice(0, 2).map(r => ({ act: (r.s0 + 90) % L, end: (r.s0 + r.len - 60) % L, det: (r.s0 - 140 + L) % L }));
    }
    // the surveyed slots (s behind the line, d across), on the road
    const grid = [];
    const gs = (D.grid || []).filter(g => Tracks().fwd({ L }, g[0], 0) < 600);
    // (where the road's width is given, its middle is the centreline's and not the surveyed asphalt's:
    // the two columns of slots are centred on it)
    let gm = 0; if (def.roadW && gs.length) { for (const g of gs) gm += g[1]; gm /= gs.length; }
    for (let k = 0; k < 22; k++) {
      if (k < gs.length) { const i = Math.floor(gs[k][0] / ds) % N; grid.push({ s: gs[k][0] % L, d: U.clamp(gs[k][1] - gm, -hwA[i] + 1.5, hwA[i] - 1.5) }); }
      else { const back = 14 + k * 8; grid.push({ s: L - back, d: (k % 2 === 0 ? -1 : 1) * 3.2 * -pit.side }); }
    }

    // (without its meshes, as in the learning workers, an imported track's walls stand where the meshes' own faces do)
    if (D.face && !D.mesh && D.face[0].length === N) for (let sd = 0; sd < 2; sd++) for (let i = 0; i < N; i++) barr[sd][i] = Math.min(34, D.face[sd][i]);
    const tr = {
      def, id: def.id, name: def.name, N, L, ds, x, y, tx, ty, nx, ny, kap,
      w, hw, hwA, kerbL, kerbR, kerbW, kerbH: new Float32Array(N).fill(0.015), runT, runW, runS, barr,
      barrG: [Float64Array.from(barr[0]), Float64Array.from(barr[1])], pit, sectors, drs, grid,
      filletWarn: 0, dir: 1, corners: 0, survey: P, real: true, mapLine: D.line || null, mesh: D.mesh && F1.ACMesh ? F1.ACMesh.of(D.mesh) : null, // (an imported circuit's own driving meshes)
      slack: D.slack && D.slack[0].length === N ? D.slack : null, edge: D.edge && D.edge[0].length === N ? D.edge : null, // (and its painted edge lines, js/acedge.js: [left, right], metres from the centre to each one's outer edge)
      esc: [], escI: new Int16Array(N), escStreet: [], hash,
    };
    // apexes for corner numbering: local curvature peaks, merged when close
    {
      const ap = [], r = Math.round(30 / ds);
      for (let i = 0; i < N; i++) {
        const k = Math.abs(kap[i]);
        if (k < 1 / 260) continue;
        let peak = true;
        for (let q = -r; q <= r && peak; q++) if (q && Math.abs(kap[(i + q + N) % N]) > k) peak = false;
        if (peak) ap.push({ i, k: kap[i] });
      }
      const merged = [];
      for (const a of ap) {
        const last = merged[merged.length - 1];
        if (last && (a.i - last.i) * ds < 70 && Math.sign(a.k) === Math.sign(last.k)) { if (Math.abs(a.k) > Math.abs(last.k)) merged[merged.length - 1] = a; }
        else merged.push(a);
      }
      tr.apexes = merged; tr.corners = merged.length;
    }

    // ---- height: the surveyed centre height, banking fitted across the road ----
    // (the centreline height smoothed over some 6 m: the survey read it off mesh triangles, a few mm
    // of step every sample; crests, dips and climbs are all far longer than that)
    const z = smoothLoop(Float64Array.from(D.z), 3.0);
    if (def.imported) { for (let i = 0; i < N; i++) z[i] = Math.max(D.z[i] - 0.006, Math.min(D.z[i] + 0.006, z[i])); P.exact = true; }
    const bank0 = new Float64Array(N);
    for (let i = 0; i < N; i++) {
      let sdh = 0, sdd = 0;
      for (let d = -hwA[i]; d <= hwA[i]; d += st) { const h = profH(tr, i, d); sdh += d * h; sdd += d * d; }
      bank0[i] = sdd ? sdh / sdd : 0;
    }
    const dz = new Float64Array(N), ddz0 = new Float64Array(N);
    for (let i = 0; i < N; i++) {
      const a = z[(i - 1 + N) % N], b = z[(i + 1) % N];
      dz[i] = (b - a) / (2 * ds); ddz0[i] = (b - 2 * z[i] + a) / (ds * ds);
    }
    tr.z = z; tr.dz = dz; tr.ddz = smoothLoop(ddz0, 8 / ds); tr.bank = smoothLoop(bank0, 4);
    tr.rough = street ? 0.007 : 0.004;
    let minY = 1e9; for (let i = 0; i < N; i++) minY = Math.min(minY, y[i]);
    tr.waterY = street ? minY - 34 : null;
    tr.xzone = new Uint8Array(N);
    const look = Math.round(120 / ds);
    for (let i = 0; i < N; i++) { let ok = 1; for (let k = 0; k <= look && ok; k++) if (Math.abs(kap[(i + k) % N]) > 1 / 600) ok = 0; tr.xzone[i] = ok; }
    tr.rubber = new Float32Array(N).fill(0.3);

    // ---- the ground ----
    // The land: the lap's own heights spread out (centreTerrain). Near the lap, up to its walls, the
    // surveyed ground (H2, what js/tracks.js groundAt reads); past a wall it eases into the land over
    // 25 m (beyond the walls the survey has stands, buildings and wall tops, not ground).
    // (a circuit with the real land round it, js/real/<id>_dem.js: that land, made to meet the surveyed
    // lap within some 150 m of it, and eased into from the walls over 40 m, as the real slopes rise
    // straight from the barriers at Spa)
    tr.zline = z;
    const DM = demOf(def.id);
    const land = DM ? DM.H : centreTerrain(tr);
    tr.H = land;
    if (DM) tr.dem = demTr(tr, DM);
    const ease = DM ? 40 : 25, reach = DM ? 100 : 60; // (reach: past the wall and the whole easing)
    tr.H2 = (px, py) => {
      let best = -1, bd = 1e18;
      hash.near(px, py, reach, i => { const dd = (px - x[i]) ** 2 + (py - y[i]) ** 2; if (dd < bd) { bd = dd; best = i; } });
      if (best < 0) return land(px, py);
      const d = (px - x[best]) * nx[best] + (py - y[best]) * ny[best], side = d > 0 ? 1 : 0;
      const lim = Math.min(barr[side][best] - 0.3, -P.lat0 - 0.5), ad = Math.abs(d);
      const hs = z[best] + profH(tr, best, Math.min(ad, lim) * (side ? 1 : -1));
      if (ad <= lim) return hs;
      const f = U.smooth(Math.min(1, (ad - lim) / ease));
      return hs + (land(px, py) - hs) * f;
    };
    // (on real land the easing reaches 80 m out, where two parts of the lap at different heights come
    // that close, the ground stepped metres where the nearer part changed over: between the nearest
    // part and the nearest other part (80 m or more of lap away) it is shared, half each where they are
    // equally near, all the nearer's 15 m nearer)
    if (DM) {
      const one = tr.H2, gap = Math.round(80 / ds);
      const at = (i, px, py) => {
        const d = (px - x[i]) * nx[i] + (py - y[i]) * ny[i], side = d > 0 ? 1 : 0;
        const lim = Math.min(barr[side][i] - 0.3, -P.lat0 - 0.5), ad = Math.abs(d);
        const hs = z[i] + profH(tr, i, Math.min(ad, lim) * (side ? 1 : -1));
        return ad <= lim ? hs : hs + (land(px, py) - hs) * U.smooth(Math.min(1, (ad - lim) / ease));
      };
      tr.H2 = (px, py) => {
        let b1 = -1, d1 = 1e18;
        hash.near(px, py, reach, i => { const dd = (px - x[i]) ** 2 + (py - y[i]) ** 2; if (dd < d1) { d1 = dd; b1 = i; } });
        if (b1 < 0) return land(px, py);
        let b2 = -1, d2 = 1e18;
        hash.near(px, py, reach, i => { const k = Math.abs(i - b1); if (Math.min(k, N - k) < gap) return; const dd = (px - x[i]) ** 2 + (py - y[i]) ** 2; if (dd < d2) { d2 = dd; b2 = i; } });
        const h1 = at(b1, px, py);
        if (b2 < 0) return h1;
        const w2 = 0.5 * (1 - U.smooth(Math.min(1, (Math.sqrt(d2) - Math.sqrt(d1)) / 15)));
        return w2 > 0 ? h1 + (at(b2, px, py) - h1) * w2 : h1;
      };
      tr.H2one = one;
    }
    return tr;
  }

  // ---- the real land round a circuit (js/real/<id>_dem.js) ----
  // Open elevation data (Copernicus DEM GLO-30), its forest canopy taken out, registered to the surveyed
  // lap: a fine grid (25 m over 8 km) and a far one (200 m over 28 km), heights in decimetres of game
  // metres, with forest cover (OpenStreetMap) at 50 and 200 m. H(x, z): the fine grid, easing into the
  // far one over its last 400 m, the far one's edge held beyond.
  function demOf(id) {
    const R = F1.RealDem && F1.RealDem[id];
    if (!R || !R.fine) return null;
    if (R.H) return R;
    const grid = (g, key, Type, k) => ({ x0: g.x0, z0: g.z0, cell: g.cell, n: g.n, a: b64(g[key], Type), k });
    const F = grid(R.fine, 'h', Int16Array, 0.1), A = grid(R.far, 'h', Int16Array, 0.1);
    const FF = R.forest ? grid(R.forest, 'd', Uint8Array, 1 / 255) : null, AF = R.farForest ? grid(R.farForest, 'd', Uint8Array, 1 / 255) : null;
    const bil = (g, px, py) => {
      const fx = Math.max(0, Math.min(g.n - 1.001, (px - g.x0) / g.cell)), fy = Math.max(0, Math.min(g.n - 1.001, (py - g.z0) / g.cell));
      const i = Math.floor(fx), j = Math.floor(fy), u = fx - i, v = fy - j, n = g.n, a = g.a, q = j * n + i;
      return ((a[q] * (1 - u) + a[q + 1] * u) * (1 - v) + (a[q + n] * (1 - u) + a[q + n + 1] * u) * v) * g.k;
    };
    // (how far inside the fine grid, m: 0 at its edge)
    const inF = (g, px, py) => Math.min(px - g.x0, g.x0 + (g.n - 1) * g.cell - px, py - g.z0, g.z0 + (g.n - 1) * g.cell - py);
    const two = (f, a) => (px, py) => {
      const e = inF(f, px, py);
      if (e >= 400) return bil(f, px, py);
      if (e <= 0) return bil(a, px, py);
      const t = U.smooth(e / 400);
      return bil(a, px, py) * (1 - t) + bil(f, px, py) * t;
    };
    R.H = two(F, A);
    R.forestAt = FF && AF ? two(FF, AF) : () => 0;
    const span = (A.n - 1) * A.cell;
    R.extent = { x0: A.x0, z0: A.z0, x1: A.x0 + span, z1: A.z0 + span, fx0: F.x0, fz0: F.z0, fx1: F.x0 + (F.n - 1) * F.cell, fz1: F.z0 + (F.n - 1) * F.cell };
    return R;
  }
  // what the renderer reads off a circuit's real land: its heights, and where the forest stands
  // (OpenStreetMap's woods, cleared within 30 to 60 m of the lap and the pit lane)
  function demTr(tr, R) {
    const X = tr.x, Y = tr.y, hash = tr.hash;
    const density = (px, py) => {
      const f = R.forestAt(px, py);
      if (f <= 0.01) return 0;
      let bd = 1e18;
      hash.near(px, py, 70, i => { const dd = (px - X[i]) ** 2 + (py - Y[i]) ** 2; if (dd < bd) bd = dd; });
      return f * U.smooth(Math.min(1, Math.max(0, (Math.sqrt(bd) - 30) / 30)));
    };
    return { H: R.H, forest: R.forestAt, density, extent: R.extent, src: R.src, fit: R.fit };
  }

  // the ground of a venue known by its lap: the lap's own heights spread out across the land, each
  // place taking the heights of the lap near it (Gaussian weights, 90 m), the lap's mean far away
  function centreTerrain(tr) {
    const z = tr.zline, N = tr.N, X = tr.x, Y = tr.y;
    let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9, zm = 0;
    for (let i = 0; i < N; i++) { x0 = Math.min(x0, X[i]); x1 = Math.max(x1, X[i]); y0 = Math.min(y0, Y[i]); y1 = Math.max(y1, Y[i]); zm += z[i]; }
    zm /= N; x0 -= 1500; y0 -= 1500; x1 += 1500; y1 += 1500;
    const Cs = 25, gx = Math.ceil((x1 - x0) / Cs) + 1, gy = Math.ceil((y1 - y0) / Cs) + 1, g = new Float32Array(gx * gy);
    const S = 90, R = 3 * S;
    // (every third sample, found through a coarse hash: the grid is some 40 000 points)
    const xs = [], ys = [], zs = [];
    for (let k = 0; k < N; k += 3) { xs.push(X[k]); ys.push(Y[k]); zs.push(z[k]); }
    const h = Tracks().makeHash(xs, ys, 100);
    for (let j = 0; j < gy; j++) for (let i = 0; i < gx; i++) {
      const px = x0 + i * Cs, py = y0 + j * Cs;
      let sw = 0, sz = 0;
      h.near(px, py, R, k => { const d2 = (xs[k] - px) ** 2 + (ys[k] - py) ** 2; if (d2 < R * R) { const wk = Math.exp(-d2 / (2 * S * S)); sw += wk; sz += wk * zs[k]; } });
      const far = Math.min(1, sw / 0.6);
      g[j * gx + i] = sw > 1e-6 ? (sz / sw) * far + zm * (1 - far) : zm;
    }
    return (px, py) => {
      const fx = Math.max(0, Math.min(gx - 1.001, (px - x0) / Cs)), fy = Math.max(0, Math.min(gy - 1.001, (py - y0) / Cs));
      const i = Math.floor(fx), j = Math.floor(fy), u = fx - i, v = fy - j;
      const a = g[j * gx + i], b = g[j * gx + i + 1], c = g[(j + 1) * gx + i], d = g[(j + 1) * gx + i + 1];
      return (a * (1 - u) + b * u) * (1 - v) + (c * (1 - u) + d * u) * v;
    };
  }

  // ---- the circuits ----
  // In the season's order. look: the venue whose sky, light and scenery it borrows; laps: its race
  // distance in laps (for reference: the game's races are as long as the player sets them).
  const META = [
    { id: 'bahrain', name: 'Bahrain International Circuit', country: 'Bahrain', flag: 'BH', style: 'modern', look: 'rimal', laps: 57,
      blurb: 'Sakhir, under the lights in the desert. Four long straights joined by heavy stops, run-off everywhere, and a rear tyre to look after.' },
    { id: 'jeddah', name: 'Jeddah Corniche Circuit', country: 'Saudi Arabia', flag: 'SA', style: 'street', look: 'rimal', laps: 50, roadW: 13,
      blurb: 'The fastest street circuit there is. Walls close on both sides through a string of blind, flat-out sweepers along the Red Sea shore.' },
    { id: 'monaco', name: 'Circuit de Monaco', country: 'Monaco', flag: 'MC', style: 'street', look: 'lucerne', laps: 78,
      blurb: 'The harbour, the casino, the tunnel. From Sainte Devote up the hill and back down to La Rascasse, barriers on both sides and no room for a single mistake.' },
    { id: 'barcelona', name: 'Circuit de Barcelona-Catalunya', country: 'Spain', flag: 'ES', style: 'park', look: 'sierra', laps: 66,
      blurb: 'Montmelo. A long start straight into the first corner, fast sweepers that work the front tyres, and a slow final sector.' },
    { id: 'silverstone', name: 'Silverstone Circuit', country: 'United Kingdom', flag: 'GB', style: 'park', look: 'kestrel', laps: 52, crowd: 'big',
      blurb: 'The old airfield. Copse, then Maggotts, Becketts and Chapel at full commitment, and the long Hangar Straight into Stowe.' },
    { id: 'hungaroring', name: 'Hungaroring', country: 'Hungary', flag: 'HU', style: 'park', look: 'bahia', laps: 70,
      blurb: 'Mogyorod. A twisting bowl of a circuit, hot, dusty and hard to pass on; qualifying decides most of it.' },
    { id: 'spa', name: 'Circuit de Spa-Francorchamps', country: 'Belgium', flag: 'BE', style: 'park', look: 'nordwald', laps: 44, trees: 'fir', crowd: 'sparse', dem: true,
      blurb: 'Seven kilometres through the Ardennes. La Source, the climb through Eau Rouge and Raidillon, the Kemmel straight, Pouhon and Blanchimont.' },
    { id: 'zandvoort', name: 'Circuit Zandvoort', country: 'Netherlands', flag: 'NL', style: 'park', look: 'kestrel', laps: 72, crowd: 'big',
      blurb: 'In the dunes by the North Sea. Narrow and quick, up and down over the sand, with banked turns at Hugenholtz and the last corner.' },
    { id: 'monza', name: 'Autodromo Nazionale Monza', country: 'Italy', flag: 'IT', style: 'park', look: 'varenna', laps: 53,
      blurb: 'The temple of speed. Flat out through the royal park, three chicanes, the Lesmos, Ascari and the Parabolica.' },
    { id: 'baku', name: 'Baku City Circuit', country: 'Azerbaijan', flag: 'AZ', style: 'street', look: 'lucerne', laps: 51,
      blurb: 'Two kilometres flat out along the seafront, and the narrow climb past the old city walls at the castle section.' },
  ];
  const T0 = F1.Tracks;
  if (T0 && T0.REAL && !T0.REAL.length) for (const m of META) T0.REAL.push(Object.assign({ real: true, seed: 7, startAt: 0.5, pit: { side: 1, entry: -300, exit: 200, offset: 20, lane: 11 } }, m));

  // ---- loading a circuit's data ----
  const has = id => !!RD[id];
  const isReal = id => !!(T0 && T0.REAL.find(d => d.id === id));
  // the data file for a circuit, by a script tag (works from disk too), with the build's version
  const loading = new Map();
  function load(id) {
    if (!isReal(id) || has(id)) return Promise.resolve();
    if (loading.has(id)) return loading.get(id);
    // (one the player imported: its survey is in this browser's own storage, js/acimport.js)
    if (T0.REAL.find(d => d.id === id).imported) { const p = F1.ACImport.load(id).finally(() => loading.delete(id)); loading.set(id, p); return p; }
    if (typeof document === 'undefined') return Promise.reject(new Error('real circuit data not loaded: ' + id));
    const t = document.querySelector('script[src*="realtracks.js"]'), m = t && t.src.match(/\?v=\w+/);
    const tag = (src, ok) => new Promise((res, rej) => {
      const el = document.createElement('script');
      el.src = src + (m ? m[0] : '');
      el.onload = () => (ok() ? res() : rej(new Error('real circuit data empty: ' + id)));
      el.onerror = () => rej(new Error('could not load ' + src));
      document.head.appendChild(el);
    });
    // (and the real land round it, where the circuit has it: without it the circuit still races, on the
    // land spread from its lap)
    const def = T0.REAL.find(d => d.id === id);
    const land = def && def.dem ? tag('js/real/' + id + '_dem.js', () => !!(F1.RealDem && F1.RealDem[id])).catch(e => console.warn(e)) : null;
    const p = Promise.all([tag('js/real/' + id + '.js', () => has(id)), land]).catch(e => { loading.delete(id); throw e; });
    loading.set(id, p);
    return p;
  }
  // What a worker needs to build the circuit: its data as the page holds it (the tables decoded, and
  // levelled and smoothed already when the page has built it, so the worker builds the same circuit).
  // (whole: with an imported circuit's driving meshes, some 10 MB: for the race itself and for the cars that learn its pace)
  function payload(id, whole) {
    const D = RD[id];
    if (!D) return null;
    const o = Object.assign({}, D);
    if (!whole) delete o.mesh;
    if (o.clsA) delete o.cls;
    if (o.hA) delete o.hrel;
    // (an imported circuit is in no worker's own list: its card goes with it)
    const d = T0.REAL.find(q => q.id === id); if (d && d.imported) o.def = d;
    return o;
  }
  function adopt(id, data) {
    if (!data) return;
    if (RD[id]) { lines(id, data.edge, data.slack); return; }
    RD[id] = data;
    if (data.def && !T0.REAL.some(d => d.id === id)) T0.REAL.push(data.def);
  }
  // an imported circuit's edge lines (js/acedge.js), where they were found only after it was loaded, or even built
  function lines(id, edge, slack) {
    const D = RD[id]; if (!D || D.edge || !edge || edge[0].length !== D.N) return;
    D.edge = edge; D.slack = slack;
    if (F1.Race && F1.Race.hasTrack(id)) { const tr = F1.Race.getTrack(id); if (edge[0].length === tr.N) { tr.edge = edge; tr.slack = slack; } }
  }
  F1.RealTracks = { build, profC, profH, centreTerrain, demOf, META, load, has, isReal, payload, adopt, lines };
})(typeof window !== 'undefined' ? window : globalThis);
