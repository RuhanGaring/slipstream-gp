// Circuit kit (2026-12-23): the tools a circuit is designed with, on plain data. js/circuits.js holds the
// eleven circuits written by hand on top of it; a generator can call the same tools with data of its own.
//
// Why: measured on 17 real circuits against ours (E:/f1/env/look/maps), what gave our laps away was the corner. 87 %
// of ours were one plain arc (real 44 %), none had two apexes (real 15 %), and the same few came back from map to
// map. A real corner is laid out with an entry, a middle and an exit of their own, joined by easing curves; a real
// lap has its heights, widths and cambers set place by place, for a reason; and round it lies a site with a public
// road, a gate, a paddock and woods that were there first.
//
// All coordinates are metres, x to the right and y down (as js/tracks.js), headings clockwise.
//
// A design (all the inputs):
//   v       the lap's corners in order, first the first corner after the start line: [x, y, shape, name, opts]
//           (x, y): where the straights either side would meet. shape: how the corner turns between them:
//             60                 one radius
//             [90, 45]           radii in order (tightens); [[90, 1], [45, 2]] with each one's share of the turning
//             [40, 95, 48]       two apexes with an open middle
//           opts: { join: 1 }    this corner and the next are one (a hairpin or a horseshoe drawn with two points):
//                                the radii then give the proportions, the points the size
//                 { ease: [in, mid, out] }  length of the easing curves, in radii (0.45, 0.35, 0.6)
//                 { bank: 6 }    camber in per cent towards the inside (negative: off camber)
//                 { run: ['gravel', 34, 5] }  run-off outside it: surface, depth, room behind it (m)
//                 { runIn: ['grass', 6, 3] }  the same on the inside
//   start   metres from the start line to where the first corner begins
//   z       heights round the lap: [[place, metres], ...]
//   w       widths round the lap: [[place, metres], ...] (eased between two places)
//   runs    more run-off stretches: [[from, to, 'L' or 'R' or 'LR', surface, depth, room], ...]
//   land    the ground away from the road: { spots: [[x, y, metres], ...], rim, rough, wave, cut, fill }
//   place   'Name' (its apex), 'Name<' (where it begins), 'Name>' (where it ends), each with '+40' or '-40' metres;
//           a number: metres from the start line (negative: before it)
(function simModule(G) {
  'use strict';
  (G.F1simMods = G.F1simMods || []).push(simModule);
  const F1 = G.F1;
  const U = F1.U;
  const GRAV = 9.81;

  // ---------- one corner ----------
  // The corner as a curve from (0, 0) heading along x, turning by th (radians, clockwise positive), its radii held in
  // turn and joined by straight ramps of curvature (easing curves, as roads are set out). scale stretches it.
  function cornerCurve(shape, ease, th, step = 0.5) {
    const R = (Array.isArray(shape) ? shape : [shape]).map(q => (Array.isArray(q) ? q : [q, 1]));
    const E = ease || [0.45, 0.35, 0.6], A = Math.abs(th), sg = Math.sign(th) || 1, sum = R.reduce((s, q) => s + q[1], 0);
    // (knots: [distance, curvature], each piece straight between two)
    const K = [[0, 0]]; let s = 0;
    const to = (len, k) => { s += len; K.push([s, k]); };
    to(E[0] * R[0][0], 1 / R[0][0]);
    R.forEach((q, i) => { to(q[1] / sum * A * q[0], 1 / q[0]); if (i < R.length - 1) to(E[1] * (q[0] + R[i + 1][0]) / 2, 1 / R[i + 1][0]); });
    to(E[2] * R[R.length - 1][0], 0);
    let area = 0; for (let i = 1; i < K.length; i++) area += (K[i][0] - K[i - 1][0]) * (K[i][1] + K[i - 1][1]) / 2;
    const m = A / area; for (const q of K) q[0] *= m;
    const L = s * m, n = Math.max(6, Math.round(L / step)), pts = [[0, 0]], kap = [0], hd = [0];
    let x = 0, y = 0, h = 0, j = 1, kPrev = 0, top = 0, iTop = 0;
    for (let i = 1; i <= n; i++) {
      const d = i * L / n; while (j < K.length - 1 && K[j][0] < d) j++;
      const a = K[j - 1], b = K[j], k = a[1] + (b[1] - a[1]) * Math.min(1, (d - a[0]) / Math.max(1e-9, b[0] - a[0]));
      const h2 = h + (k + kPrev) / 2 * L / n, hm = (h + h2) / 2;
      x += Math.cos(hm) * L / n; y += Math.sin(hm) * L / n * sg; h = h2; kPrev = k;
      if (k > top) { top = k; iTop = i; }
      pts.push([x, y]); kap.push(k); hd.push(h * sg);
    }
    // (the apex: the middle of the tightest radius' stretch)
    let e = iTop; while (e < n && kap[e + 1] > top * 0.97) e++;
    return { pts, kap, hd, L, x, y, apex: Math.round((iTop + e) / 2), minR: 1 / top };
  }

  // ---------- the lap's centre line ----------
  // From the corner points to a closed line, a point every half metre from the start line on, with the places on it.
  function centreline(def) {
    const V = def.v, n = V.length, warn = [];
    const dir = i => { const a = V[(i + n) % n], b = V[(i + 1) % n], l = Math.hypot(b[0] - a[0], b[1] - a[1]); return [(b[0] - a[0]) / l, (b[1] - a[1]) / l, l]; };
    const D = V.map((_, i) => dir(i)), cross = (a, b) => a[0] * b[1] - a[1] * b[0], dot = (a, b) => a[0] * b[0] + a[1] * b[1];
    const turn = i => Math.atan2(cross(D[(i - 1 + n) % n], D[i]), dot(D[(i - 1 + n) % n], D[i]));
    // the corners: single points, or two joined
    const C = [];
    for (let i = 0; i < n; i++) {
      const o = V[i][4] || {}, name = V[i][3] || null;
      if (o.join) { C.push({ i, j: (i + 1) % n, o, name, shape: V[i][2], th: turn(i) + turn((i + 1) % n), joined: 1 }); i++; } else C.push({ i, j: i, o, name, shape: V[i][2], th: turn(i) });
    }
    for (const c of C) {
      const din = D[(c.i - 1 + n) % n], dout = D[c.j], rot = (p, d) => [p[0] * d[0] - p[1] * d[1], p[0] * d[1] + p[1] * d[0]];
      c.din = din; c.dout = dout;
      const q = cornerCurve(c.shape, c.o.ease, c.th);
      c.q = q; c.scale = 1;
      if (c.joined) {
        // fitted against its three lines: the straight in, the line between the two points, the straight out
        const cap = D[c.i], nc = [-cap[1], cap[0]], no = [-dout[1], dout[0]], tC = turn(c.i);
        let k = 0; while (k < q.hd.length - 1 && Math.abs(q.hd[k]) < Math.abs(tC)) k++;
        const p = rot(q.pts[k], din), e = rot([q.x, q.y], din), A = dot(p, nc) / dot(din, nc), dV = [V[c.j][0] - V[c.i][0], V[c.j][1] - V[c.i][1]];
        c.scale = dot(dV, no) / (dot(e, no) - A * dot(din, no));
        if (!(c.scale > 0)) { warn.push('corner ' + (c.name || c.i) + ' does not fit its points'); c.scale = 1; }
        c.t1 = c.scale * A;
        const S = [V[c.i][0] - din[0] * c.t1, V[c.i][1] - din[1] * c.t1], Ex = S[0] + e[0] * c.scale, Ey = S[1] + e[1] * c.scale;
        c.t2 = (Ex - V[c.j][0]) * dout[0] + (Ey - V[c.j][1]) * dout[1];
      } else {
        const sn = Math.sin(c.th);
        if (Math.abs(sn) < 0.02) { c.t2 = q.x / 2; c.t1 = q.x / 2; } else { const y = q.y / sn; c.t2 = y; c.t1 = q.x - y * Math.cos(c.th); }
      }
    }
    // two corners that want more of the straight between them than there is: both tighten
    const m = C.length;
    for (let it = 0; it < 60; it++) {
      let worst = 0;
      for (let a = 0; a < m; a++) {
        const p = C[a], q = C[(a + 1) % m], len = D[p.j][2], need = p.t2 + q.t1;
        if (need <= len * 0.999) continue;
        const free = (p.joined ? 0 : p.t2) + (q.joined ? 0 : q.t1), over = need - len * 0.998;
        if (free <= over) { if (it === 0) warn.push('no room between ' + (p.name || p.i) + ' and ' + (q.name || q.i)); continue; }
        const k = 1 - over / free; worst = Math.max(worst, 1 - k);
        for (const c of [p, q]) if (!c.joined) { c.t1 *= k; c.t2 *= k; c.scale *= k; }
      }
      if (worst < 1e-4) break;
    }
    // the line
    const pts = [], marks = {}, list = [];
    let s = 0;
    const put = (x, y) => { const l = pts.length; if (l) { const d = Math.hypot(x - pts[l - 1][0], y - pts[l - 1][1]); if (d < 1e-6) return; s += d; } pts.push([x, y, s]); };
    for (let a = 0; a < m; a++) {
      const c = C[a], nx = C[(a + 1) % m], d = c.din, S = [V[c.i][0] - d[0] * c.t1, V[c.i][1] - d[1] * c.t1], q = c.scale === 1 ? c.q : cornerCurve((Array.isArray(c.shape) ? c.shape : [c.shape]).map(r => (Array.isArray(r) ? [r[0] * c.scale, r[1]] : r * c.scale)), c.o.ease, c.th);
      put(S[0], S[1]); const s0 = s;
      let sA = s;
      q.pts.forEach((p, k) => { put(S[0] + p[0] * d[0] - p[1] * d[1], S[1] + p[0] * d[1] + p[1] * d[0]); if (k === q.apex) sA = s; });
      list.push({ name: c.name, in: s0, apex: sA, out: s, th: c.th, R: q.minR, o: c.o, scale: c.scale });
      const e = pts[pts.length - 1], S2 = [V[nx.i][0] - nx.din[0] * nx.t1, V[nx.i][1] - nx.din[1] * nx.t1], l = Math.hypot(S2[0] - e[0], S2[1] - e[1]), k = Math.floor(l / 0.5);
      for (let q2 = 1; q2 < k; q2++) put(e[0] + (S2[0] - e[0]) * q2 / k, e[1] + (S2[1] - e[1]) * q2 / k);
    }
    const L = s + Math.hypot(pts[0][0] - pts[pts.length - 1][0], pts[0][1] - pts[pts.length - 1][1]);
    // from the start line on
    const off = ((list[0].in - (def.start || 300)) % L + L) % L;
    let i0 = 0; while (i0 < pts.length - 1 && pts[i0][2] < off) i0++;
    const P = pts.slice(i0).concat(pts.slice(0, i0)).map(p => [p[0], p[1]]);
    for (const c of list) for (const k of ['in', 'apex', 'out']) c[k] = ((c[k] - off) % L + L) % L / L; // (as fractions of the lap)
    list.sort((a, b) => a.apex - b.apex);
    for (const c of list) if (c.name) marks[c.name] = c;
    return { pts: P, L, corners: list, marks, warn };
  }
  // a place on the lap as a fraction of it
  function placeOf(lap, p) {
    const w = f => ((f % 1) + 1) % 1;
    if (typeof p === 'number') return w(p / lap.L);
    const m = /^(.*?)([<>]?)([+-]\d+(?:\.\d+)?)?$/.exec(p), c = m && lap.marks[m[1]];
    if (!c) throw new Error('no place called ' + p);
    return w((m[2] === '<' ? c.in : m[2] === '>' ? c.out : c.apex) + (m[3] ? +m[3] / lap.L : 0));
  }
  // values set at places, joined by a smooth curve that never overshoots them (monotone cubic, round the lap)
  function around(lap, list, N) {
    const q = list.map(e => [placeOf(lap, e[0]), e[1]]).sort((a, b) => a[0] - b[0]), n = q.length, out = new Float64Array(N);
    if (n === 1) return out.fill(q[0][1]);
    const h = q.map((e, i) => ((q[(i + 1) % n][0] - e[0]) + 1) % 1 || 1), d = q.map((e, i) => (q[(i + 1) % n][1] - e[1]) / h[i]);
    const t = q.map((_, i) => { const a = d[(i - 1 + n) % n], b = d[i]; if (a * b <= 0) return 0; const ha = h[(i - 1 + n) % n], hb = h[i]; return 3 * (ha + hb) / ((2 * hb + ha) / a + (hb + 2 * ha) / b); });
    for (let i = 0; i < N; i++) {
      const f = i / N; let k = n - 1; for (let j = 0; j < n; j++) if (q[j][0] <= f) k = j;
      const u = ((f - q[k][0] + 1) % 1) / h[k], u2 = u * u, u3 = u2 * u, k2 = (k + 1) % n;
      out[i] = q[k][1] * (2 * u3 - 3 * u2 + 1) + q[k2][1] * (3 * u2 - 2 * u3) + h[k] * (t[k] * (u3 - 2 * u2 + u) + t[k2] * (u3 - u2));
    }
    return out;
  }
  function smoothLoop(a, sig) {
    const n = a.length, R = Math.ceil(sig * 3), w = []; let ws = 0;
    for (let k = -R; k <= R; k++) { const v = Math.exp(-0.5 * (k / sig) ** 2); w.push(v); ws += v; }
    const out = new Float64Array(n);
    for (let i = 0; i < n; i++) { let s = 0; for (let k = -R; k <= R; k++) s += a[(((i + k) % n) + n) % n] * w[k + R]; out[i] = s / ws; }
    return out;
  }

  // ---------- heights ----------
  // The road's profile from the heights set at places: smoothed as a road is graded (vertical curves of about 60 m),
  // and eased where a crest would lift the car or a dip bottom it at the speed it gets there.
  function profile(tr, lap, list) {
    const N = tr.N, ds = tr.ds, v = new Float64Array(N);
    for (let i = 0; i < N; i++) v[i] = Math.min(92, Math.sqrt(34 / Math.max(1e-5, Math.abs(tr.kap[i]))));
    for (let q = 0; q < 2; q++) {
      for (let k = 1; k <= N; k++) { const i = k % N; v[i] = Math.min(v[i], Math.sqrt(v[k - 1] ** 2 + 22 * ds)); }
      for (let k = N - 1; k >= 0; k--) v[k] = Math.min(v[k], Math.sqrt(v[(k + 1) % N] ** 2 + 76 * ds));
    }
    let z = smoothLoop(around(lap, list, N), 24 / ds);
    const load = () => { const dd = new Float64Array(N); for (let i = 0; i < N; i++) dd[i] = (z[(i + 1) % N] - 2 * z[i] + z[(i - 1 + N) % N]) / (ds * ds); const s = smoothLoop(dd, 4 / ds); let lo = 9, hi = -9; for (let i = 0; i < N; i++) { s[i] = 1 + v[i] * v[i] * s[i] / GRAV; lo = Math.min(lo, s[i]); hi = Math.max(hi, s[i]); } return { q: s, lo, hi }; };
    let n = load(), sig = 28;
    for (let it = 0; it < 14 && (n.lo < 0.36 || n.hi > 2.7); it++) {
      const w = new Float64Array(N), r = Math.round(60 / ds);
      for (let i = 0; i < N; i++) if (n.q[i] < 0.42 || n.q[i] > 2.6) for (let k = -r; k <= r; k++) w[(i + k + N) % N] = 1;
      const f = smoothLoop(w, 35 / ds), s = smoothLoop(z, sig / ds);
      for (let i = 0; i < N; i++) z[i] += (s[i] - z[i]) * Math.min(1, f[i] * 1.5);
      n = load(); sig = Math.min(150, sig * 1.2);
    }
    return { z, lo: n.lo, hi: n.hi, v };
  }

  // ---------- the land ----------
  // The ground the road lies on: a smooth surface through the road's own heights and the spot heights given (a hill
  // top, a river, the valley's far side), so cuttings and banks stay small unless the design asks for them. rim: the
  // height far out (the lap's mean if not given). rough: gentle relief of its own away from the road, over wave metres.
  // far: the land as it lies (x, y) => metres, all of it, before any road. The road's ground is then that land, eased to
  // the road's own heights near it and left alone from reach metres on; it stands lift metres higher away from the road
  // than along it (a road follows the low lines: round Spa the ground 300 m out stands a median 27 m above the lap).
  function landFar(tr, L) {
    const N = tr.N, P = [], st = Math.max(1, Math.round(40 / tr.ds)), far = L.far, reach = L.reach || 420, lift = L.lift || 0, sm = U.smooth;
    for (let i = 0; i < N; i += st) P.push([tr.x[i], tr.y[i], tr.z[i] - far(tr.x[i], tr.y[i])]);
    let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9, off = 0; for (const p of P) { x0 = Math.min(x0, p[0]); y0 = Math.min(y0, p[1]); x1 = Math.max(x1, p[0]); y1 = Math.max(y1, p[1]); off += p[2] / P.length; }
    const Q = []; for (const p of P) { const o = Q.find(q => Math.hypot(q[0] - p[0], q[1] - p[1]) < 30); if (o) o[2] = (o[2] + p[2]) / 2; else Q.push(p.slice()); }
    for (let k = 0; k < 14; k++) { const a = k / 14 * 2 * Math.PI; Q.push([(x0 + x1) / 2 + Math.cos(a) * ((x1 - x0) / 2 + 900), (y0 + y1) / 2 + Math.sin(a) * ((y1 - y0) / 2 + 900), off]); }
    const n = Q.length, c2 = 110 * 110, phi = (dx, dy) => Math.sqrt(dx * dx + dy * dy + c2), W = solve(Q, phi, off);
    const g = 20, pad = Math.max(reach, 340) + 40, gx = x0 - pad, gy = y0 - pad, nx = Math.ceil((x1 - x0 + 2 * pad) / g) + 1, ny = Math.ceil((y1 - y0 + 2 * pad) / g) + 1, A = new Float32Array(nx * ny).fill(lift);
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
      const x = gx + i * g, y = gy + j * g; let d2 = 1e18; for (const p of P) { const a = x - p[0], b = y - p[1], e = a * a + b * b; if (e < d2) d2 = e; }
      const d = Math.max(0, Math.sqrt(d2) - 12); let h = lift * sm(d / 320); const w = 1 - sm((d - 40) / (reach - 40)); if (w > 0) { let q = 0; for (let k = 0; k < n; k++) q += W[k] * phi(x - Q[k][0], y - Q[k][1]); h += w * q; }
      A[j * nx + i] = h;
    }
    const w3 = t => [0.5 * (0.5 - t) * (0.5 - t), 0.75 - t * t, 0.5 * (0.5 + t) * (0.5 + t)];
    return (x, y) => {
      const u = (x - gx) / g, v = (y - gy) / g, z = far(x, y) + off; if (u < 1 || v < 1 || u > nx - 2 || v > ny - 2) return z + lift;
      const i = Math.min(nx - 2, Math.round(u)), j = Math.min(ny - 2, Math.round(v)), a = w3(u - i), b = w3(v - j); let h = 0;
      for (let q = -1; q <= 1; q++) { const r = (j + q) * nx + i; h += b[q + 1] * (a[0] * A[r - 1] + a[1] * A[r] + a[2] * A[r + 1]); }
      return z + h;
    };
  }
  // (one weight a point, by elimination)
  function solve(Q, phi, mean) {
    const n = Q.length, M = [];
    for (let i = 0; i < n; i++) { const r = new Float64Array(n + 1); for (let j = 0; j < n; j++) r[j] = phi(Q[i][0] - Q[j][0], Q[i][1] - Q[j][1]); r[i] -= 6; r[n] = Q[i][2] - mean; M.push(r); }
    for (let i = 0; i < n; i++) {
      let p = i; for (let k = i + 1; k < n; k++) if (Math.abs(M[k][i]) > Math.abs(M[p][i])) p = k;
      const t = M[i]; M[i] = M[p]; M[p] = t;
      for (let k = i + 1; k < n; k++) { const f = M[k][i] / M[i][i]; if (f) for (let j = i; j <= n; j++) M[k][j] -= f * M[i][j]; }
    }
    const W = new Float64Array(n); for (let i = n - 1; i >= 0; i--) { let s = M[i][n]; for (let j = i + 1; j < n; j++) s -= M[i][j] * W[j]; W[i] = s / M[i][i]; }
    return W;
  }
  function land(tr, L) {
    L = L || {}; if (L.far) return landFar(tr, L);
    const N = tr.N, P = [], st = Math.max(1, Math.round(75 / tr.ds));
    for (let i = 0; i < N; i += st) P.push([tr.x[i], tr.y[i], tr.z[i]]);
    let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9, mean = 0;
    for (const p of P) { x0 = Math.min(x0, p[0]); y0 = Math.min(y0, p[1]); x1 = Math.max(x1, p[0]); y1 = Math.max(y1, p[1]); mean += p[2] / P.length; }
    // (two parts of the lap side by side at different heights: one point for both, or the surface folds)
    const Q = []; for (const p of P) { const o = Q.find(q => Math.hypot(q[0] - p[0], q[1] - p[1]) < 45); if (o) { o[2] = (o[2] + p[2]) / 2; } else Q.push(p.slice()); }
    for (const s of L.spots || []) { for (let k = Q.length - 1; k >= 0; k--) if (Math.hypot(Q[k][0] - s[0], Q[k][1] - s[1]) < 30) Q.splice(k, 1); Q.push(s.slice(0, 3)); }
    const rim = L.rim == null ? mean : L.rim, far = 950, cx = (x0 + x1) / 2, cy = (y0 + y1) / 2, rx = (x1 - x0) / 2 + far, ry = (y1 - y0) / 2 + far;
    for (let k = 0; k < 14; k++) { const a = k / 14 * 2 * Math.PI, x = cx + Math.cos(a) * rx, y = cy + Math.sin(a) * ry; if (!(L.spots || []).some(s => Math.hypot(s[0] - x, s[1] - y) < 500)) Q.push([x, y, rim]); }
    // (multiquadrics: one weight a point, solved once)
    const n = Q.length, c2 = 140 * 140, phi = (dx, dy) => Math.sqrt(dx * dx + dy * dy + c2), W = solve(Q, phi, mean);
    // on a grid of 24 m, read with a quadratic spline (no creases)
    const g = 24, pad = 1500, gx = x0 - pad, gy = y0 - pad, nx = Math.ceil((x1 - x0 + 2 * pad) / g) + 1, ny = Math.ceil((y1 - y0 + 2 * pad) / g) + 1, A = new Float32Array(nx * ny);
    const rough = L.rough || 0, wl = 1 / (L.wave || 320), sd = (tr.def.seed || 1) * 0.317;
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
      const x = gx + i * g, y = gy + j * g; let h = mean;
      for (let k = 0; k < n; k++) h += W[k] * phi(x - Q[k][0], y - Q[k][1]);
      if (rough) h += rough * (Math.sin(x * wl * 6.28 + sd + 1.7 * Math.sin(y * wl * 3.1 + sd)) * Math.sin(y * wl * 5.6 - sd * 1.7 + 1.3 * Math.sin(x * wl * 2.7)) + 0.4 * Math.sin((x + y) * wl * 11 + sd * 3) * Math.sin((x - y) * wl * 9.1 + sd));
      A[j * nx + i] = h;
    }
    const w3 = t => [0.5 * (0.5 - t) * (0.5 - t), 0.75 - t * t, 0.5 * (0.5 + t) * (0.5 + t)];
    return (x, y) => {
      const u = U.clamp((x - gx) / g, 1, nx - 2), v = U.clamp((y - gy) / g, 1, ny - 2), i = Math.round(u), j = Math.round(v), a = w3(u - i), b = w3(v - j);
      const i1 = Math.min(nx - 2, Math.max(1, i)), j1 = Math.min(ny - 2, Math.max(1, j)); let h = 0;
      for (let q = -1; q <= 1; q++) { const r = (j1 + q) * nx + i1; h += b[q + 1] * (a[0] * A[r - 1] + a[1] * A[r] + a[2] * A[r + 1]); }
      return h;
    };
  }
  const REACH = 170;
  // The samples that can lift, lower or carry the ground in a square: the least the banks may reach down to (lo) and the
  // most they may rise to (hi) are set by one sample each, the road itself by the nearest
  function decidingGround(tr, eS, half, cut, fill) {
    const N = tr.N, { byTile, TILE_R } = F1.Tracks;
    const seen = new Int32Array(N), away = new Float64Array(N), lowest = new Float64Array(N), highest = new Float64Array(N);
    return byTile((x, y) => {
      let n = 0, lo = -Infinity, hi = Infinity, nearest = Infinity;
      tr.hash.near(x, y, REACH + TILE_R, i => {
        const dx = x - tr.x[i], dy = y - tr.y[i], dist = Math.hypot(dx, dy);
        if (dist > REACH + TILE_R) return;
        const d = dx * tr.nx[i] + dy * tr.ny[i], ed = eS[d > 0 ? 1 : 0][i], road = tr.z[i] + tr.bank[i] * U.clamp(d, -ed, ed);
        const a = Math.max(0, Math.abs(d) - ed), b = Math.max(0, Math.abs(dx * tr.tx[i] + dy * tr.ty[i]) - half);
        const e = Math.sqrt(a * a + b * b), low = road - e * fill, high = road + e * cut;
        const lean = Math.abs(tr.bank[i]), lowBy = (lean + fill) * TILE_R, highBy = (lean + cut) * TILE_R; // (the most each changes within the square)
        seen[n] = i;
        away[n] = dist;
        highest[n] = low + lowBy;
        lowest[n] = high - highBy;
        n++;
        if (dist < nearest) nearest = dist;
        if (dist > REACH - TILE_R) return; // (out of reach of some points of the square)
        lo = Math.max(lo, low - lowBy);
        hi = Math.min(hi, high + highBy);
      });
      return seen.slice(0, n).filter((i, k) => highest[k] >= lo || lowest[k] <= hi || away[k] <= nearest + 2 * TILE_R);
    });
  }

  // The land cut and filled to meet the road: past the barriers it may rise by cut and fall by fill metres a metre
  // until it meets the land as it lay (the same banks as js/trackgen2.js groundFn builds).
  function ground(tr, H, cut, fill, mounds) {
    const N = tr.N, edge = new Float64Array(N), B = tr.barrG || tr.barr;
    // (each side by its own barrier: inside a hairpin the wall is close, and the bank between its legs starts there; SG: a
    // layout 12 circuit's own reach of level ground behind it and its banks, js/surround.js)
    const eS = [new Float64Array(N), new Float64Array(N)], pS = tr.pit.side > 0 ? 1 : 0, SG = tr.s12 && tr.s12.ground;
    for (let i = 0; i < N; i++) { for (const sd of [0, 1]) eS[sd][i] = Math.max(B[sd][i], sd !== pS || isNaN(tr.pit.off[i]) ? 0 : Math.abs(tr.pit.off[i]) + tr.pit.lane / 2 + 1) + (SG ? SG.shelf[sd][i] : 4); edge[i] = Math.max(eS[0][i], eS[1][i]); }
    tr.edge2 = edge; tr.edgeS = eS;
    // (mounds: grass banks thrown up behind the barrier, [from, to, side 0 | 1, height, metres behind it, width]: kept
    // per sample of the lap, the ends sloping down over 30 m)
    const MD = (mounds || []).length ? [0, 1].map(() => [new Float32Array(N), new Float32Array(N), new Float32Array(N)]) : null;
    if (MD) for (const [a, b, sd, h, back, w] of mounds) {
      const i0 = Math.round(a * N), n = Math.round((((b - a) % 1) + 1) % 1 * N), e = Math.min(n / 2, 30 / tr.ds); if (n > N / 3) continue; // (its end lies before its start: two corners closer than was thought)
      for (let q = 0; q <= n; q++) { const k = (i0 + q) % N, v = h * U.smooth(Math.min(1, Math.min(q, n - q) / e)); if (v > MD[sd][0][k]) { MD[sd][0][k] = v; MD[sd][1][k] = back; MD[sd][2][k] = w; } }
    }
    // (only the 16 m squares a bank reaches are looked at any closer)
    const near = new Set(), sq = (x, y) => Math.floor(x / 16) * 65536 + Math.floor(y / 16);
    if (MD) for (const sd of [0, 1]) for (let i = 0; i < N; i++) if (MD[sd][0][i]) { const sg = sd ? 1 : -1, d0 = B[sd][i] + MD[sd][1][i]; for (let e = -8; e <= MD[sd][2][i] + 8; e += 8) for (const a of [-8, 0, 8]) near.add(sq(tr.x[i] + tr.nx[i] * sg * (d0 + e) + tr.tx[i] * a, tr.y[i] + tr.ny[i] * sg * (d0 + e) + tr.ty[i] * a)); }
    const half = tr.ds * 0.5 + 0.01;
    const mound = (x, y) => {
      if (!near.has(sq(x, y))) return 0;
      // (free: how far the point lies from what the barriers of every part of the lap enclose, not only the nearest: where
      // the barrier steps out for a run-off the bank ends before it)
      let bi = -1, bd = 95 * 95, free = Infinity; tr.hash.near(x, y, 95, i => {
        const dx = x - tr.x[i], dy = y - tr.y[i], d2 = dx * dx + dy * dy; if (d2 < bd) { bd = d2; bi = i; }
        const d = dx * tr.nx[i] + dy * tr.ny[i], a = Math.abs(d) - B[d > 0 ? 1 : 0][i], b = Math.abs(dx * tr.tx[i] + dy * tr.ty[i]) - half; free = Math.min(free, a > 0 && b > 0 ? Math.sqrt(a * a + b * b) : Math.max(a, b));
      });
      if (bi < 0) return 0;
      const d = (x - tr.x[bi]) * tr.nx[bi] + (y - tr.y[bi]) * tr.ny[bi], sd = d > 0 ? 1 : 0, h = MD[sd][0][bi]; if (!h) return 0;
      const e = Math.min(Math.abs(d) - B[sd][bi], free) - MD[sd][1][bi], w = MD[sd][2][bi], f = Math.min(7, w * 0.4);
      return e <= 0 || e >= w ? 0 : h * U.smooth(e / f) * U.smooth((w - e) / (w * 0.5));
    };
    const deciding = decidingGround(tr, eS, half, cut, fill);
    const G0 = (x, y, info) => {
      const nat = H(x, y); let lo = -Infinity, hi = Infinity, el = 0, eh = 0, on = null, best = Infinity;
      const X = tr.x, Y = tr.y, NX = tr.nx, NY = tr.ny, TX = tr.tx, TY = tr.ty, Z = tr.z, BK = tr.bank;
      for (const i of deciding(x, y)) {
        const dx = x - X[i], dy = y - Y[i], dist = Math.hypot(dx, dy);
        if (dist > REACH) continue;
        const d = dx * NX[i] + dy * NY[i], ed = eS[d > 0 ? 1 : 0][i], road = Z[i] + BK[i] * U.clamp(d, -ed, ed);
        // (how far the point lies from this sample's strip across the road. A circle of that width instead let a deep run-off
        // up the hill lift the ground at a barrier 50 m before it: mounds through the rail)
        const a = Math.max(0, Math.abs(d) - ed), b = Math.max(0, Math.abs(dx * TX[i] + dy * TY[i]) - half), e = Math.sqrt(a * a + b * b);
        if (dist < best) { best = dist; on = a === 0 ? road : null; }
        if (road - e * fill > lo) { lo = road - e * fill; el = e; } if (road + e * cut < hi) { hi = road + e * cut; eh = e; }
      }
      if (on != null) { if (info) info.road = true; return on; }
      // (two parts of the lap closer than their heights allow: from the one's level to the other's between them)
      if (lo > hi) { if (info) info.wall = lo - hi; return hi + (lo - hi) * (el + eh > 1e-6 ? eh / (el + eh) : 1); }
      return U.clamp(nat, lo, hi);
    };
    if (SG) return (x, y, info) => G0(x, y, info) + (MD ? mound(x, y) : 0) + SG.relief(x, y);
    return MD ? (x, y, info) => G0(x, y, info) + mound(x, y) : G0;
  }
  // Two parts of the lap side by side: how far apart in height the land between them can carry them, with banks of
  // this slope. Pairs that ask for more are named (a design is corrected by hand, not by the tool).
  function sideBySide(tr, slope) {
    const N = tr.N, bad = [];
    for (let i = 0; i < N; i += 5) tr.hash.near(tr.x[i], tr.y[i], REACH, j => {
      if (j <= i || j % 5) return;
      let a = Math.abs(i - j); a = Math.min(a, N - a) * tr.ds; const d = Math.hypot(tr.x[j] - tr.x[i], tr.y[j] - tr.y[i]);
      if (a < 1.15 * d + 15) return;
      const sI = (tr.x[j] - tr.x[i]) * tr.nx[i] + (tr.y[j] - tr.y[i]) * tr.ny[i] > 0 ? 1 : 0, sJ = (tr.x[i] - tr.x[j]) * tr.nx[j] + (tr.y[i] - tr.y[j]) * tr.ny[j] > 0 ? 1 : 0, ES = tr.edgeS || [tr.edge2, tr.edge2];
      const over = Math.abs(tr.z[i] - tr.z[j]) - slope * Math.max(0, d - ES[sI][i] - ES[sJ][j]);
      if (over > 0.6) bad.push([i, j, over]);
    });
    return bad;
  }

  // ---------- camber ----------
  // Each corner leans as its opts.bank says; without one a slow corner gets 2 %, a medium one 3, a fast one 2.5. The
  // hillside's own cross fall shows through a little.
  function camber(tr, lap, H) {
    const N = tr.N, ds = tr.ds, want = new Float64Array(N), T = 1 / 450, F = 1 / 130;
    const own = new Float64Array(N).fill(NaN);
    for (const c of lap.corners) if (c.o.bank != null) { const a = Math.round(c.in * N), n = Math.round((((c.out - c.in) % 1) + 1) % 1 * N); for (let q = -4; q <= n + 4; q++) own[(a + q + N) % N] = c.o.bank / 100; }
    let top = 0.06;
    for (let i = 0; i < N; i++) {
      const k = tr.kap[i], a = Math.abs(k), g = U.smooth((a - T) / (F - T)), R = 1 / Math.max(a, 1e-6), b = isNaN(own[i]) ? (R < 40 ? 0.02 : R < 110 ? 0.03 : 0.025) : own[i];
      const side = H ? (H(tr.x[i] + tr.nx[i] * 9, tr.y[i] + tr.ny[i] * 9) - H(tr.x[i] - tr.nx[i] * 9, tr.y[i] - tr.ny[i] * 9)) / 18 : 0;
      top = Math.max(top, Math.abs(b) + 0.01);
      want[i] = -Math.sign(k) * b * g + U.clamp(U.clamp(side, -0.2, 0.2) * 0.2, -0.02, 0.02);
    }
    return smoothLoop(want.map(v => U.clamp(v, -top, top)), 22 / ds);
  }

  // ---------- a designed circuit ----------
  const SURFN = { gravel: 4, tarmac: 2, grass: 3 };
  // run-off stretches for js/tracks.js build (def.runs): from, to as fractions, side 0 left 1 right, surface, depth, room
  function runsOf(def, lap) {
    const out = [], C = lap.corners, L = lap.L, frac = v => ((v % 1) + 1) % 1, runs = [];
    // (a stop at the end of a long straight has up to twice the depth, deepest straight on from the braking zone and thin
    // by the exit; a bend taken at one speed keeps an even strip. slow: how much is left to stop at the corner)
    C.forEach((c, k) => {
      const os = c.th > 0 ? 0 : 1, back = Math.min(40, 0.5 * frac(c.out - c.in) * L); if (!c.o.run) return;
      const g = frac(c.in - C[(k + C.length - 1) % C.length].out) * L, hard = SURFN[c.o.run[0]] === 3 ? 0 : U.clamp((g - 160) / 480, 0, 1) * U.clamp((95 - c.R) / 45, 0, 1);
      runs.push([c.in - (8 + 34 * hard) / L, c.out + back / L, os, SURFN[c.o.run[0]], c.o.run[1] * (1 + 0.95 * hard), c.o.run[2] == null ? 5 : c.o.run[2], 0.3 + 0.55 * hard]);
    });
    // (two traps on the same side with little between them are one)
    runs.forEach((a, k) => { const b = runs[(k + 1) % runs.length], g = frac(b[0] - a[1]) * L; if (runs.length > 1 && a[2] === b[2] && a[3] === b[3] && a[3] !== 3 && g < 75) out.push([a[1] - 24 / L, b[0] + 24 / L, a[2], a[3], 0.6 * Math.min(a[4], b[4]), Math.min(a[5], b[5])]); });
    out.push(...runs);
    for (const c of C) {
      const os = c.th > 0 ? 0 : 1;
      if (c.o.runIn) out.push([c.in, c.out, 1 - os, SURFN[c.o.runIn[0]], c.o.runIn[1], c.o.runIn[2] == null ? 5 : c.o.runIn[2]]);
    }
    for (const r of def.runs || []) for (const s of r[2] === 'LR' ? [0, 1] : [r[2] === 'R' ? 1 : 0]) out.push([placeOf(lap, r[0]), placeOf(lap, r[1]), s, SURFN[r[3]], r[4], r[5] == null ? 5 : r[5]]);
    return out;
  }
  // builds a finished circuit from a design and the entry it has in the circuit list
  function build(design, entry) {
    const lap = centreline(design), e = entry || {}, st = design.style || e.style || 'park';
    const def = Object.assign({}, e, {
      id: e.id || design.id, gen2: true, style: st === 'mountain' ? 'park' : st, style2: st, seed: design.seed || e.seed || 1,
      width: design.width || e.width || 13, pts: lap.pts, smooth: design.smooth || 2.5, terrain: { amp: 0, wl: 1000, bank: 0.03 },
      Hof: () => () => 0, runoff: design.runoff || null, room: design.room || 1, crowd: design.crowd || 'normal', pit: design.pit, runs: runsOf(design, lap),
    });
    delete def.kit; delete def.fixed; delete def.v; delete def.startAt;
    if (design.s1) { def.s1 = placeOf(lap, design.s1); def.s2 = placeOf(lap, design.s2); }
    if (design.w) def.widths = design.w.map(q => [placeOf(lap, q[0]), q[1]]).sort((a, b) => a[0] - b[0]);
    const tr = F1.Tracks.build(def), N = tr.N, ds = tr.ds;
    let T = 0; for (const c of lap.corners) T += c.th; tr.dir = Math.sign(T);
    if (e.gen2) def.gen2 = e.gen2; else delete def.gen2; // (true only while it was built: its ground is cut to its walls, barrG)
    const p = profile(tr, lap, design.z || [[0, 0]]), z = p.z, dz = new Float64Array(N), dd = new Float64Array(N);
    for (let i = 0; i < N; i++) { const a = z[(i - 1 + N) % N], b = z[(i + 1) % N]; dz[i] = (b - a) / (2 * ds); dd[i] = (b - 2 * z[i] + a) / (ds * ds); }
    tr.z = z; tr.dz = dz; tr.ddz = smoothLoop(dd, 8 / ds);
    const LD = design.land || {}, H = land(tr, LD);
    tr.bank = camber(tr, lap, H); tr.H = H; tr.waterY = null; tr.zline = null;
    // (layout 12: the barrier in pieces, the zones behind it, before the ground is cut to it)
    if (design.surround && F1.Surround) F1.Surround.begin(tr, lap, Object.assign({ plan: design.plan }, design.surround));
    const sdOf = c => (c === 'R' ? [1] : c === 'LR' ? [0, 1] : [0]);
    tr.H2 = ground(tr, H, LD.cut || 0.55, LD.fill || LD.cut || 0.5, (LD.mounds || []).flatMap(m => sdOf(m[2]).map(sd => [placeOf(lap, m[0]), placeOf(lap, m[1]), sd, m[3], m[4] == null ? 9 : m[4], m[5] || 24])));
    tr.lap = lap; tr.loads = [p.lo, p.hi];
    tr.named = lap.corners.filter(c => c.name).map(c => ({ name: c.name, s: c.apex * tr.L, i: Math.round(c.apex * N) % N }));
    tr.plan = design.plan ? plan(tr, lap, design.plan) : null;
    return tr;
  }

  // The farm land between everything else: a wide field cut again and again across its longer side, as inheritance cut the
  // real ones, until each piece is of a farmer's size. A cut is a hedge, a ditch or a track shared by both its fields.
  // F: { a: the way the old boundaries run, degrees; size: hectares; kinds: { crop: weight }; margin: metres beyond the
  // lap; wide: 1 larger fields further out, to the margin's end; hedge: the share of the cuts with a hedge on them; slope: rise over run past which
  // the land is left alone; a crop '-' leaves rough ground }
  function farmland(tr, F, seed) {
    const r = U.rng(seed), a = (F.a || 0) * Math.PI / 180, ca = Math.cos(a), sa = Math.sin(a), M = F.margin || 620, K = Object.entries(F.kinds || { wheat: 3, green: 3, barley: 2, plough: 1, hay: 1 }), sum = K.reduce((s, k) => s + k[1], 0), leaves = [], hedges = [];
    let u0 = 1e9, u1 = -1e9, v0 = 1e9, v1 = -1e9; for (let i = 0; i < tr.N; i += 4) { const u = tr.x[i] * ca + tr.y[i] * sa, v = -tr.x[i] * sa + tr.y[i] * ca; u0 = Math.min(u0, u); u1 = Math.max(u1, u); v0 = Math.min(v0, v); v1 = Math.max(v1, v); }
    const at = (u, v) => [u * ca - v * sa, u * sa + v * ca], area = Q => { let s = 0; for (let i = 0, j = Q.length - 1; i < Q.length; j = i++) s += Q[j][0] * Q[i][1] - Q[i][0] * Q[j][1]; return Math.abs(s) / 2; };
    const cut = (Q, px, py, nx, ny) => { const A = [], B = [], H = []; for (let i = 0; i < Q.length; i++) { const p = Q[i], q = Q[(i + 1) % Q.length], d = (p[0] - px) * nx + (p[1] - py) * ny, e = (q[0] - px) * nx + (q[1] - py) * ny; (d >= 0 ? A : B).push(p); if (d >= 0 !== e >= 0) { const t = d / (d - e), h = [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t]; A.push(h); B.push(h); H.push(h); } } return [A, B, H]; };
    const go = (Q, depth) => {
      const cx = Q.reduce((s, p) => s + p[0], 0) / Q.length, cy = Q.reduce((s, p) => s + p[1], 0) / Q.length, u = cx * ca + cy * sa, v = -cx * sa + cy * ca, off = Math.hypot(Math.max(u0 - u, u - u1, 0), Math.max(v0 - v, v - v1, 0));
      // (wide: the land runs on to the edge of what a high camera sees, in pieces that grow with the distance)
      const S = area(Q); if (S < (F.size || 5) * 1e4 * (0.55 + 1.1 * r()) * (F.wide ? 1 + off / 260 : 1) || depth > 12) {
        const out = off + M * (F.wide ? 0.1 : 0.22) * Math.sin(u * 0.0043 + 1.3) * Math.cos(v * 0.0051), in0 = F.wide ? 0.55 : 0.22;
        if (r() < U.smooth(Math.max(0, out - M * in0) / (M * (F.wide ? 0.4 : 0.62)))) return; // (the outermost give way to open country)
        // (too steep to plough: left as it is)
        if (F.slope) { let lo = 1e9, hi = -1e9; for (const p of Q) { const h = tr.H(p[0], p[1]); lo = Math.min(lo, h); hi = Math.max(hi, h); } if (hi - lo > F.slope * Math.sqrt(S) * 1.4) return; }
        let w = r() * sum, kind = K[0][0]; for (const [k, x] of K) { if (w < x) { kind = k; break; } w -= x; } if (kind !== '-') leaves.push({ poly: Q, kind }); return;
      }
      // (across the longer side, a little askew)
      let bu = [1e9, -1e9], bv = [1e9, -1e9]; for (const p of Q) { const u = p[0] * ca + p[1] * sa, v = -p[0] * sa + p[1] * ca; bu = [Math.min(bu[0], u), Math.max(bu[1], u)]; bv = [Math.min(bv[0], v), Math.max(bv[1], v)]; }
      const long = bu[1] - bu[0] > (bv[1] - bv[0]) * (0.8 + 0.5 * r()), f = 0.36 + 0.28 * r(), k = a + (long ? 0 : Math.PI / 2) + (r() - 0.5) * 0.26, p = at(long ? bu[0] + (bu[1] - bu[0]) * f : (bu[0] + bu[1]) / 2, long ? (bv[0] + bv[1]) / 2 : bv[0] + (bv[1] - bv[0]) * f);
      const [A, B, H] = cut(Q, p[0], p[1], Math.cos(k), Math.sin(k)); if (A.length < 3 || B.length < 3) { leaves.push({ poly: Q, kind: K[0][0] }); return; }
      if (H.length === 2) { const q = r(); if (q < (F.hedge == null ? 0.65 : F.hedge)) hedges.push({ pts: H, gap: 6.5 + 3 * r(), r: 2.4 + r(), own: 0 }); }
      go(A, depth + 1); go(B, depth + 1);
    };
    go([at(u0 - M, v0 - M), at(u1 + M, v0 - M), at(u1 + M, v1 + M), at(u0 - M, v1 + M)], 0);
    return { leaves, hedges };
  }

  // The paddock's yard: one paved whole behind the garages, the team units and their transporters (js/render3d.js puts those
  // 45 to 90 m from the lap), as deep again beyond them: the suppliers' and broadcasters' trailers in rows, marquees, a road
  // along its back. o: { s0, s1: metres from the line, d0, d1: metres out from the lap }
  function yardOf(tr, o) {
    const T = F1.Tracks, L = tr.L, sd = tr.pit.side, s0 = o.s0 == null ? -218 : o.s0, s1 = o.s1 == null ? 26 : o.s1, d0 = o.d0 || 50, d1 = o.d1 || 134;
    const at = (s, d) => T.pointAt(tr, ((s % L) + L) % L, sd * d).slice(0, 2), poly = [], blocks = [];
    for (let s = s0; s <= s1 + 1; s += (s1 - s0) / 6) poly.push(at(s, d0)); for (let s = s1; s >= s0 - 1; s -= (s1 - s0) / 6) poly.push(at(s, d1));
    const put = (s, d, w, h, hgt, kind) => { const i = Math.round((((s % L) + L) % L) / tr.ds) % tr.N; blocks.push({ xy: at(s, d), w, h, hgt, kind, a: Math.atan2(tr.ty[i], tr.tx[i]) * 180 / Math.PI + (sd > 0 ? 180 : 0) }); };
    put(s0 + 34, 108, 46, 15, 4, 'rigs'); put(s0 + 92, 108, 52, 15, 4, 'rigs'); put(s0 + 156, 108, 40, 15, 4, 'rigs'); put(s0 + 42, 126, 60, 9, 5, 'marquee'); put(s0 + 112, 126, 50, 9, 5, 'marquee'); put(s1 - 40, 112, 20, 12, 7, 'office'); put(s1 - 9, 129, 6, 4, 3, 'shed');
    const back = []; for (let s = s0 - 14; s <= s1 + 14; s += 4) back.push(at(s, d1 + 5));
    return { s0, s1, d0, d1, poly, blocks, road: { kind: 'service', w: 6.5, pts: back } };
  }
  // No road ends in a field and no car park lies without one: the yard's road joins in, the planned service roads give
  // way to the yard, and every loose end and every car park gets a lane to the nearest road it can reach without crossing
  // the lap (150 m at most).
  function lanes(tr, roads, lots, Y) {
    const inside = U.inside;
    let R = roads;
    if (Y) {
      R = []; for (const o of roads) { if (o.kind !== 'service' || o.close) { R.push(o); continue; } let run = []; const end = () => { if (run.length > 5) R.push(Object.assign({}, o, { pts: run })); run = []; }; for (const p of o.pts) { if (inside(Y.poly, p[0], p[1])) end(); else run.push(p); } end(); }
      R.push(Y.road);
    }
    const lapD = (x, y) => { let m = 1e9; tr.hash.near(x, y, 110, i => { const dx = x - tr.x[i], dy = y - tr.y[i]; if (Math.abs(dx * tr.tx[i] + dy * tr.ty[i]) > 4) return; const d = dx * tr.nx[i] + dy * tr.ny[i]; m = Math.min(m, Math.abs(d) - tr.barr[d > 0 ? 1 : 0][i]); }); return m; };
    const lotD = (l, x, y) => { const c = Math.cos((l.a || 0) * Math.PI / 180), n = Math.sin((l.a || 0) * Math.PI / 180), dx = x - l.xy[0], dy = y - l.xy[1]; return Math.max(Math.abs(dx * c + dy * n) - l.w / 2, Math.abs(-dx * n + dy * c) - l.h / 2); };
    const free = (a, b, own) => { const l = Math.hypot(b[0] - a[0], b[1] - a[1]), n = Math.ceil(l / 5); for (let q = 0; q <= n; q++) { const x = a[0] + (b[0] - a[0]) * q / n, y = a[1] + (b[1] - a[1]) * q / n; if (lapD(x, y) < 5) return false; for (const o of lots) if (o !== own && lotD(o, x, y) < 2) return false; } return true; };
    const N0 = R.filter(o => o.kind === 'public' || o.kind === 'service'), out = [];
    const link = (p, skip, own, max) => { const c = []; for (const o of N0) if (o !== skip) for (const q of o.pts) { const l = Math.hypot(q[0] - p[0], q[1] - p[1]); if (l < max) c.push([l, q]); } c.sort((a, b) => a[0] - b[0]); for (let k = 0; k < c.length; k += 6) if (c[k][0] < 5 || free(p, c[k][1], own)) return c[k]; return null; };
    const lay = (a, b) => { const l = Math.hypot(b[0] - a[0], b[1] - a[1]), n = Math.max(1, Math.round(l / 4)), pts = []; for (let q = 0; q <= n; q++) pts.push([a[0] + (b[0] - a[0]) * q / n, a[1] + (b[1] - a[1]) * q / n]); out.push({ kind: 'service', w: 5, pts, lane: 1 }); };
    for (const l of lots) {
      const c = Math.cos((l.a || 0) * Math.PI / 180), n = Math.sin((l.a || 0) * Math.PI / 180), E = [[0, 1], [0, -1], [1, 0], [-1, 0]].flatMap(([u, v]) => (v ? [-0.3, 0, 0.3] : [0]).map(f => { const du = u * l.w / 2 + f * l.w, dv = v * l.h / 2; return [l.xy[0] + du * c - dv * n, l.xy[1] + du * n + dv * c]; }));
      let best = null; for (const e of E) { const k = link(e, null, l, 170); if (k && (!best || k[0] < best[0])) best = [k[0], e, k[1]]; } if (best && best[0] > 3) lay(best[1], best[2]);
    }
    for (const o of N0) if (o.kind === 'service' && !o.close) for (const p of [o.pts[0], o.pts[o.pts.length - 1]]) {
      if (lapD(p[0], p[1]) < 16 || lots.some(l => lotD(l, p[0], p[1]) < 6) || (Y && o !== Y.road && inside(Y.poly, p[0], p[1]))) continue;
      const k = link(p, o, null, 150); if (k && k[0] > 6) lay(p, k[1]);
    }
    return R.concat(out);
  }

  // ---------- the site plan ----------
  // What stands round the lap, by hand; js/render.js draws it in place of the rows it throws by dice when a circuit
  // has one. Places are world points [x, y], or ['Name+20', d]: a place on the lap and metres out from the centre
  // line (positive right, negative left), or ['Name<-70', ahead, off]: what a driver there has in front of them, ahead
  // metres straight on along the road's heading and off metres to the right of it. Angles a in degrees, clockwise, 0
  // along x; a building or mark placed by what the driver sees faces them, a then turns it from there.
  //   roads    { kind, w, pts, close }: kind 'public' (a country road past the site, with its white line), 'service'
  //            (gate, paddock and marshal roads), 'old' (a part of the circuit no longer raced, or old concrete), 'rail' (one railway line, w 4.4). Where
  //            one meets the lap it stops at the barrier
  //   stands   { at, len, side: 'L' | 'R', back, kind: 'roof' | 'open' | 'canopy', rows: 6 to 14 }: a stand along the barrier (back: extra metres behind it); the first
  //            is the main one
  //   lots     { at: point, w, h, a }: car parks, full on a race day
  //   woods    { poly, gap, r }: trees inside an outline, one every gap metres (8), crowns of r metres (6);
  //            grid: a degrees, planted in straight rows at that angle (an orchard, an olive grove)
  //   clear    { poly, only }: an outline without any trees or fields, whatever else grows there; only 'fields': trees may
  //   water    { poly, z }: still water at that height wherever the ground inside the outline lies lower
  //   fields   { poly: four points, kind: 'wheat' | 'straw' | 'barley' | 'green' | 'rape' | 'plough' | 'hay' | 'fallow' | 'sand' | 'salt' | 'wadi' | 'tea' | 'rice' | 'cotton' | 'scrub' |
  //            'vine', hedge }: farm land, its rows running along its second side; hedge: 1 a hedge round it; u, v, kinds: cut into
  //            several at these fractions of its sides, a crop for each ('-' none)
  //   farm     { a, size, kinds: { crop: weight }, margin, hedge }: all the land left over cut into fields (farmland() above)
  //   rows     { pts, gap, r }: an avenue, a hedge line, the trees along a brook
  //   scatter  single trees and small clumps on open land, a square kilometre; rim: share of woodland beyond the site
  //   belt     share of the lap with trees close behind the barrier on open ground (0 to 1), where no crowd stands
  //   blocks   { at, w, h, a, hgt, kind, kit }: buildings: 'house' | 'barn' | 'office' | 'shed', and the things a driver
  //            knows a corner by: 'watch' (an airfield's watch office), 'beacon' (a lattice mast with its lamp), 'water'
  //            (a water tower), 'tank' (white storage tanks), 'pillbox', 'nissen' (a round-roofed hut), 'windsock',
  //            'plane' (an old four-engined aircraft on its pan), 'silo', 'chapel', 'ruin', 'windmill', 'tower' (a stone
  //            watch tower), 'era' (a threshing floor), 'fort' (mud brick), 'barjeel' (a house with its wind tower), 'solar',
  //            'tent', 'temple', 'palace', 'torii', 'minka', 'pagoda', 'windpump', 'derrick', 'skijump', 'rigs' (a row of trailers), 'marquee' (js/r3-siteplan.js); kit: a
  //            modelled one (js/r3-kit.js asset name)
  //   dry      { pts, h }: dry stone walls: terraces, field walls, an old road's parapet
  //   spans    { at, kind: 'foot' | 'arch' | 'road', ad }: a footbridge, a sponsor's arch or a bridge for cars over the lap
  //   paint    [from, to, 'L' | 'R' | 'LR', [colour, colour]]: the barrier's belts painted in blocks of two colours
  //   names    1: a board with its name before every named corner
  //   marks    { hangar, hangar1, hamlet, villa, wheel, tower ...: { at, a } or 0 }: where a landmark js/render3d.js
  //            builds stands (0: none of it here); one not named is placed by rule as before
  //   runways  [[point, point], ...]: an airfield's runways, end to end
  //   far      the grass past 110 m, [red, green, blue, share]: the country's own colour (else that of the look)
  //   wild     metres from the lap where the unplanned forest of the country round begins (380)
  //   service  0: no road behind the barrier all round the lap
  //   yard     0 or { s0, s1, d0, d1 }: the paddock's paved yard (yardOf() above), there unless it is 0
  function plan(tr, lap, P) {
    const pt = p => {
      if (typeof p[0] === 'number') return [p[0], p[1]];
      if (p.length === 3) { const q = F1.Tracks.pointAt(tr, placeOf(lap, p[0]) * tr.L, 0), i = Math.round(placeOf(lap, p[0]) * tr.N) % tr.N; return [q[0] + tr.tx[i] * p[1] + tr.nx[i] * p[2], q[1] + tr.ty[i] * p[1] + tr.ny[i] * p[2]]; }
      return F1.Tracks.pointAt(tr, placeOf(lap, p[0]) * tr.L, p[1]).slice(0, 2);
    };
    // (a road drawn through points: a smooth curve, a point every 4 m)
    const curve = (pts, close) => {
      const q = pts.map(pt), n = q.length, out = []; if (n < 3) { for (let k = 0; k < n - 1; k++) { const l = Math.hypot(q[k + 1][0] - q[k][0], q[k + 1][1] - q[k][1]), m = Math.max(1, Math.round(l / 4)); for (let u = 0; u < m; u++) out.push([q[k][0] + (q[k + 1][0] - q[k][0]) * u / m, q[k][1] + (q[k + 1][1] - q[k][1]) * u / m]); } out.push(q[n - 1]); return out; }
      const at = k => (close ? q[((k % n) + n) % n] : q[Math.min(n - 1, Math.max(0, k))]);
      for (let k = 0; k < (close ? n : n - 1); k++) {
        const a = at(k - 1), b = at(k), c = at(k + 1), d = at(k + 2), l = Math.hypot(c[0] - b[0], c[1] - b[1]), m = Math.max(1, Math.round(l / 4));
        // (centripetal, so a tight corner next to a long leg does not loop)
        const t1 = Math.sqrt(Math.max(1, Math.hypot(b[0] - a[0], b[1] - a[1]))), t2 = Math.sqrt(Math.max(1, l)), t3 = Math.sqrt(Math.max(1, Math.hypot(d[0] - c[0], d[1] - c[1])));
        for (let u = 0; u < m; u++) {
          const t = u / m, o = [0, 1].map(x => { const m1 = (c[x] - b[x]) + t2 * ((b[x] - a[x]) / t1 - (c[x] - a[x]) / (t1 + t2)), m2 = (c[x] - b[x]) + t2 * ((d[x] - c[x]) / t3 - (d[x] - b[x]) / (t2 + t3)); return (2 * t ** 3 - 3 * t * t + 1) * b[x] + (t ** 3 - 2 * t * t + t) * m1 + (3 * t * t - 2 * t ** 3) * c[x] + (t ** 3 - t * t) * m2; });
          out.push(o);
        }
      }
      if (!close) out.push(q[n - 1]);
      return out;
    };
    // (a stretch of farm land cut into fields: across at u, down at v, fractions of its sides, a crop for each in turn; the
    // inner corners sit a little off the grid, as old boundaries do)
    const split = L => L.flatMap((f, q) => {
      if (!f.u) return [f];
      const U0 = [0, ...f.u, 1], V0 = [0, ...(f.v || []), 1], [a, b, c, d] = f.poly, jig = k => { const s = Math.sin(k * 91.7 + q * 37.3) * 4375.85; return (s - Math.floor(s) - 0.5) * 0.09; }, out = [];
      const at = (i, j) => { const u = U0[i] + (i && i < U0.length - 1 && j && j < V0.length - 1 ? jig(i * 7 + j) : 0), v = V0[j] + (i && i < U0.length - 1 && j && j < V0.length - 1 ? jig(i * 7 + j + 50) : 0); return [0, 1].map(k => (a[k] * (1 - u) + b[k] * u) * (1 - v) + (d[k] * (1 - u) + c[k] * u) * v); };
      for (let j = 0; j + 1 < V0.length; j++) for (let i = 0; i + 1 < U0.length; i++) { const kind = f.kinds[out.length % f.kinds.length], turned = (out.length * 7 + q) % 3 === 0, P4 = [at(i, j), at(i + 1, j), at(i + 1, j + 1), at(i, j + 1)]; out.push({ kind, hedge: f.hedge, poly: turned ? [P4[1], P4[2], P4[3], P4[0]] : P4 }); }
      return out.filter(o => o.kind !== '-');
    });
    const land = P.farm ? farmland(tr, P.farm, (tr.def && tr.def.seed || 1) * 17 + 5) : { leaves: [], hedges: [] };
    const Y = P.yard === 0 || !tr.pit ? null : yardOf(tr, P.yard || {});
    const turn = o => (o.at && o.at.length === 3 ? (() => { const i = Math.round(placeOf(lap, o.at[0]) * tr.N) % tr.N; return { a: Math.atan2(tr.ty[i], tr.tx[i]) * 180 / Math.PI + 90 + (o.a || 0) }; })() : {});
    const ln = a => (a || []).map(o => Object.assign({}, o, o.pts ? { pts: curve(o.pts, o.close) } : {}, o.poly ? { poly: o.poly.map(pt) } : {}, o.at ? { xy: pt(o.at) } : {}, turn(o)));
    const lots = ln(P.lots), blocks = ln(P.blocks), clear = ln(P.clear);
    if (Y) { clear.push({ poly: Y.poly }); blocks.push(...Y.blocks); }
    return {
      yard: Y, roads: lanes(tr, ln(P.roads), lots, Y), lots, woods: ln(P.woods), clear, fields: split(ln(P.fields)), farm: land.leaves, hedges: land.hedges, dry: ln(P.dry), rows: ln(P.rows), blocks, water: ln(P.water),
      far: P.far || null, scatter: P.scatter || 0, rim: P.rim == null ? 0.35 : P.rim, belt: P.belt || 0, service: P.service == null ? 1 : P.service, wild: P.wild == null ? 380 : P.wild,
      marks: Object.fromEntries(Object.entries(P.marks || {}).map(([k, m]) => [k, m ? { x: pt(m.at)[0], y: pt(m.at)[1], a: (Object.assign({ a: 0 }, m, turn(m)).a || 0) * Math.PI / 180 } : 0])), runways: (P.runways || []).map(r => r.map(pt)),
      paint: (P.paint || []).flatMap(q => (q[2] === 'LR' ? [0, 1] : [q[2] === 'R' ? 1 : 0]).map(sd => ({ a: placeOf(lap, q[0]), b: placeOf(lap, q[1]), sd, c: q[3] }))), names: P.names || 0,
      spans: (P.spans || []).map(o => ({ s: placeOf(lap, o.at) * tr.L, kind: o.kind || 'foot', ad: o.ad || 0 })),
      stands: (P.stands || []).map(o => ({ s: placeOf(lap, o.at) * tr.L, len: o.len || 90, side: o.side === 'R' ? 1 : -1, back: o.back || 0, kind: o.kind || null, rows: o.rows || 0 })),
    };
  }

  F1.CircuitKit = { cornerCurve, centreline, placeOf, around, profile, land, ground, camber, sideBySide, plan, build, smoothLoop };
})(typeof window !== 'undefined' ? window : globalThis);
