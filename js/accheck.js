// The check every imported track goes through before anyone races on it (js/acimport.js): what a mod may have wrong, or
// the survey may have read wrong, is looked for all round the lap, put right where it can be, and written down.
// Along the map's own racing line, which its maker's cars drive:
//   a wall standing across it (the gate of another layout, a start gantry's foot) is taken out: cars go through there
//   a hole in its road is bridged, a ledge of over 20 cm ramped; too many of either, and the track is driven on the
//     lap's own tables instead of the mod's meshes (flat)
//   the white lines leave a road at least 5.5 m wide, and none of them is a number that is no number
//   a place on the grid with a wall in it is moved toward the road's middle
// Nothing is changed in the files: the repairs are kept with the survey (open, fill, flat) and made as it is loaded (mended).
// Runs in the import's worker, with js/acmesh.js. After it an AI car drives a lap (js/learnjob.js trial).
(function acCheck(G) {
  'use strict';
  const AC = G.F1AC = G.F1AC || {};
  AC.checkSrc = acCheck;

  // the repairs made on the meshes as they were read: D.open, the walls taken out; D.fill, road put in, four points a piece
  function mended(D) {
    const M = D.mesh; if (!M) return D;
    if (D.flat) { delete D.mesh; return D; }
    if (D.open && D.open.length) {
      const out = new Set(D.open), n = M.w.length / 8, w = new Float32Array((n - D.open.length) * 8); let o = 0;
      for (let k = 0; k < n; k++) if (!out.has(k)) { w.set(M.w.subarray(k * 8, k * 8 + 8), o); o += 8; }
      M.w = w;
    }
    if (D.fill && D.fill.length) {
      const n = D.fill.length / 12, p0 = M.p.length / 3, p = new Float32Array(M.p.length + n * 12), i = new Uint32Array(M.i.length + n * 6), s = new Uint8Array(M.s.length + n * 2);
      p.set(M.p); p.set(D.fill, M.p.length); i.set(M.i); s.set(M.s);
      for (let k = 0; k < n; k++) { const a = p0 + k * 4; i.set([a, a + 1, a + 2, a + 2, a + 1, a + 3], M.i.length + k * 6); }
      M.p = p; M.i = i; M.s = s;
    }
    return D;
  }

  // D: a survey with its meshes as they were read; L: its white lines, { e, how }. Both are put right in place.
  // Gives what was found: { gates, holes, ledges, flat, grid, narrow, paint }, or { fatal } for a lap no car can follow
  function check(D, L) {
    const N = D.N, r = { gates: 0, holes: 0, ledges: 0, flat: false, grid: 0, narrow: 0, paint: 0 }, w = i => ((i % N) + N) % N, bad = a => { for (let i = 0; i < a.length; i++) if (!Number.isFinite(a[i])) return true; return false; };
    delete D.open; delete D.fill; delete D.flat;
    if (bad(D.x) || bad(D.y) || bad(D.z)) return Object.assign(r, { fatal: 'The lap could not be measured: its road has no place somewhere.' });
    let fold = 0; const tx = new Float64Array(N), ty = new Float64Array(N);
    for (let i = 0; i < N; i++) {
      const a = w(i - 1), b = w(i + 1), dx = D.x[b] - D.x[a], dy = D.y[b] - D.y[a], l = Math.hypot(dx, dy) || 1; tx[i] = dx / l; ty[i] = dy / l;
      if ((D.x[b] - D.x[i]) * (D.x[i] - D.x[a]) + (D.y[b] - D.y[i]) * (D.y[i] - D.y[a]) <= 0) fold++;
    }
    if (fold > N * 0.005) return Object.assign(r, { fatal: 'The lap folds back on itself, so the game cannot follow it.' });
    if (D.line && (!D.line.length || bad(D.line))) D.line = null;
    const line = i => { const S = D.line; if (!S) return 0; const f = i / 2, k = Math.floor(f) % S.length; return S[k] + (S[(k + 1) % S.length] - S[k]) * (f - Math.floor(f)); };
    const at = (i, d) => [D.x[i] - ty[i] * d, D.y[i] + tx[i] * d];

    // ---- the white lines ----
    if (L) for (let i = 0; i < N; i++) {
      const o = line(i), hw = D.hw > 0 ? D.hw : 5;
      for (let sd = 0; sd < 2; sd++) {
        const own = sd ? o : -o; let e = L.e[sd][i];
        if (!Number.isFinite(e)) { e = Math.max(hw, own + 0.5); L.how[sd][i] = 0; }
        if (L.how[sd][i] !== 1 && e > hw + 8) e = Math.max(hw + 2, own + 0.5); // (guessed, and far out over a run-off)
        L.e[sd][i] = e; if (L.how[sd][i] === 1) r.paint++;
      }
      const less = 5.5 - L.e[0][i] - L.e[1][i]; if (less > 0) { L.e[0][i] += less / 2; L.e[1][i] += less / 2; r.narrow++; }
    }
    r.paint = +(r.paint / (2 * N)).toFixed(3);

    // ---- the road and the walls, as the cars will meet them ----
    const M = D.mesh && D.mesh.i && D.mesh.i.length && G.F1 && G.F1.ACMesh ? G.F1.ACMesh.of({ p: D.mesh.p, i: D.mesh.i, w: D.mesh.w, s: D.mesh.s }) : null;
    if (!M || !D.line) return r;
    const H = { z: 0, s: 0 }, z = new Float64Array(N).fill(NaN), X = new Float64Array(N), Y = new Float64Array(N), hop = 0.2;
    for (let i = 0; i < N; i++) { const q = at(i, line(i)); X[i] = q[0]; Y[i] = q[1]; if (M.ground(q[0], q[1], D.z[i], 1.5, H)) z[i] = H.z; }
    const fill = [], put = (i, j, zi, zj) => { // (a piece of road 6 m wide along the line from station i to j)
      for (const [k, h] of [[w(i), zi], [w(j), zj]]) for (const s of [-3, 3]) { const q = at(k, line(k) + s); fill.push(+q[0].toFixed(3), +q[1].toFixed(3), +h.toFixed(3)); }
    };
    let i0 = 0; while (i0 < N && z[i0] !== z[i0]) i0++;
    if (i0 === N) { r.flat = true; D.flat = true; return r; }
    let miss = 0, long = 0;
    for (let q = i0 + 1, a = i0; q <= i0 + N; q++) {
      const k = w(q); if (z[k] !== z[k]) continue;
      const n = q - a - 1;
      if (n > 0) { miss += n; long = Math.max(long, n); r.holes++; if (n <= 40) for (let u = 0; u < n + 1; u += 3) { const v = Math.min(n + 1, u + 3), h = t => z[w(a)] + (z[k] - z[w(a)]) * t / (n + 1); put(a + u, a + v, h(u), h(v)); } }
      else {
        // (a ledge: a step beyond the slope of the road before it and after it, however steep that is. A ramp of 16 m on its lower side)
        const d = z[k] - z[w(a)], s0 = z[w(a)] - z[w(a - 1)], s1 = z[w(q + 1)] - z[k];
        if (!(Math.abs(d - s0) <= hop || Math.abs(d - s1) <= hop)) {
          r.ledges++;
          const up = d > 0, from = up ? q : a, dir = up ? -1 : 1, far = z[w(from + dir * 8)];
          if (far === far) for (let u = 0; u < 8; u += 2) { const h = t => z[w(from)] + (far - z[w(from)]) * t / 8, s = from + dir * u, e = from + dir * (u + 2); if (dir < 0) put(e, s, h(u + 2), h(u)); else put(s, e, h(u), h(u + 2)); }
        }
      }
      a = q;
    }
    // (the walls across the line, at the height of a car's body)
    const open = new Set(), W = D.mesh.w, g = M.wg, cut = (ax, ay, bx, by, o) => {
      const dx = bx - ax, dy = by - ay, ex = W[o + 2] - W[o], ey = W[o + 3] - W[o + 1], q = dx * ey - dy * ex; if (Math.abs(q) < 1e-9) return false;
      const t = ((W[o] - ax) * ey - (W[o + 1] - ay) * ex) / q, s = ((W[o] - ax) * dy - (W[o + 1] - ay) * dx) / q; return t >= 0 && t <= 1 && s >= 0 && s <= 1 ? s : false;
    };
    if (g && W.length) for (let i = 0; i < N; i++) {
      const j = w(i + 1), h = z[i] === z[i] ? z[i] : D.z[i];
      for (let a = Math.floor((Math.min(X[i], X[j]) - g.x0) / g.c); a <= Math.floor((Math.max(X[i], X[j]) - g.x0) / g.c); a++) for (let b = Math.floor((Math.min(Y[i], Y[j]) - g.y0) / g.c); b <= Math.floor((Math.max(Y[i], Y[j]) - g.y0) / g.c); b++) {
        if (a < 0 || b < 0 || a >= g.nx || b >= g.ny) continue;
        for (let e = g.at[b * g.nx + a]; e < g.at[b * g.nx + a + 1]; e++) {
          const k = g.id[e], o = k * 8; if (open.has(k)) continue; const s = cut(X[i], Y[i], X[j], Y[j], o); if (s === false) continue;
          const lo = W[o + 4] + (W[o + 6] - W[o + 4]) * s, hi = W[o + 5] + (W[o + 7] - W[o + 5]) * s; if (lo > h + 0.6 || hi < h + 0.25) continue;
          open.add(k);
        }
      }
    }
    r.gates = open.size;
    if (miss > N * 0.03 || long > 40 || r.ledges > 25) { r.flat = true; D.flat = true; return r; }
    if (open.size) D.open = [...open];
    if (fill.length) D.fill = fill;

    // ---- the grid ----
    if (D.grid) for (const c of D.grid) {
      const i = w(Math.round(c[0] / (D.L / N))), hit = d => { const q = at(i, d); return !M.ground(q[0], q[1], D.z[i], 1.5, H) || M.walls(q[0], q[1], 1.1, H.z, 0, 0) > 0; };
      if (!hit(c[1])) continue;
      for (let k = 1; k <= 12; k++) { const d = c[1] - Math.sign(c[1] || 1) * k * 0.5; if (!hit(d)) { c[1] = +d.toFixed(2); r.grid++; break; } }
    }
    return r;
  }
  AC.check = check; AC.mended = mended;
  // how much a wheel may be past where the line is only thought to be: none for one read off the road, a little by a kerb, half a metre else
  AC.slack = how => how.map(h => Float32Array.from(h, v => (v === 1 ? 0 : v === 2 ? 0.15 : 0.5)));
})(typeof self !== 'undefined' ? self : globalThis);
