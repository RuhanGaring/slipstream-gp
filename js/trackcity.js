// The two big cities (2026-12-23, owner: "i want a city map that isnt monaco but feels like vegas or singapore"),
// places of the generator's front door (js/trackgen3.js):
//   boulevard  a flat desert city: a boulevard of six lanes with a central reservation, big blocks, few corners
//   bay        a tropical downtown on a bay: small blocks, square corners, a river with bridges, a waterfront
//
// The city comes first. Its streets are a grid of uneven blocks that bends with its avenues (Grid below), each street
// with a width and a rank of its own. The lap is then found in it: a set of blocks grown and trimmed until the streets
// round it make a lap of the kind wanted (length, corners, the long run, the waterfront), measured against real city
// circuits, never against their shape. Then the race organisers' work: a junction cut across, a chicane before the end
// of the longest run, one sweep round a landmark, run-off where the approach is fast, the pit lane along one block.
// What stands on the blocks (plots) is plain data for js/r3-bigcity.js; js/r3-cityfloor.js lays the streets.
(function simModule(G) {
  'use strict';
  (G.F1simMods = G.F1simMods || []).push(simModule);
  const F1 = G.F1, U = F1.U;
  if (!F1.TrackGen3) return;
  const clamp = U.clamp, lerp = U.lerp;
  // (flat ground for the circuit's builder. Made here, not beside the circuit: its entry in the list of circuits stays for the whole
  // session, and a function made in there kept the lap and its town in memory with it: tools/lettest.js)
  const FLAT = () => () => 0;

  const KIND = {
    boulevard: {
      len: [5900, 6900], corners: [12, 21], long: [1880, 2420], start: 640, cols: [255, 400], rows: [230, 430], width: 13.5,
      looks: ['rimal'], lapTime: [78, 112],
    },
    bay: {
      len: [4300, 5150], corners: [14, 25], long: [720, 1240], start: 430, cols: [115, 205], rows: [120, 215], width: 13,
      looks: ['bahia'], lapTime: [84, 116],
    },
  };
  // street ranks: half the carriageway, the pavement on a side
  const RANK = {
    strip: { hw: 21, pw: 13, med: 5.5, lanes: 3 },      // the boulevard: three lanes each way and a planted reservation
    front: { hw: 15, pw: 11, med: 3, lanes: 3 },        // a waterfront drive
    avenue: { hw: 13, pw: 7, med: 0, lanes: 3 },
    street: { hw: 9.5, pw: 5, med: 0, lanes: 2 },
  };

  // ---------- the street grid ----------
  // u across, v along, in metres; the world (before the last turn) is x = m(u) + f(v), y = g(v) + h(u): avenues bend at
  // some cross streets, and one side of town lies at an angle to the other.
  function Grid(kind, r) {
    const K = KIND[kind], bay = kind === 'bay', nc = bay ? 13 : 8, nr = bay ? 19 : 12, R = (a, b) => a + (b - a) * r();
    const us = [0], vs = [0];
    const main = bay ? 0 : 2, river = bay ? 7 + Math.floor(r() * 5) : -1;
    // (blocks of uneven length, as streets are laid: a short one now and then between long ones)
    for (let i = 0; i < nc; i++) us.push(us[i] + (r() < 0.22 ? R(K.cols[0] * 0.72, K.cols[0]) : R(K.cols[0], K.cols[1])));
    for (let j = 0; j < nr; j++) vs.push(vs[j] + (j === river ? R(74, 104) : r() < 0.22 ? R(K.rows[0] * 0.68, K.rows[0]) : R(K.rows[0], K.rows[1])));
    const u0 = us[main]; for (let i = 0; i <= nc; i++) us[i] -= u0;
    const v0 = vs[nr >> 1]; for (let j = 0; j <= nr; j++) vs[j] -= v0;
    // bends of the avenues: at two or three cross streets, 3 to 9 degrees, not all one way
    const bends = [], tilts = []; let sg = r() < 0.5 ? 1 : -1;
    for (const q of (bay ? [0.3, 0.55, 0.78] : [0.17, 0.84])) { bends.push([vs[clamp(Math.round(q * nr + (r() - 0.5) * 2), 1, nr - 1)], sg * R(bay ? 5 : 3, bay ? 13 : 8) * Math.PI / 180]); if (r() < 0.7) sg = -sg; }
    if (bay || r() < 0.85) tilts.push([us[clamp(main + (bay ? 2 + Math.floor(r() * (nc - main - 3)) : 1 + Math.floor(r() * 2)), 1, nc - 1)], (r() < 0.5 ? 1 : -1) * R(bay ? 5 : 6, bay ? 17 : 14) * Math.PI / 180]);
    const lin = (list, t, f0) => { let s = t; for (const [at, a] of list) if (t > at) s += (t - at) * f0(a); return s; };
    const slope = (list, t) => { let s = 0; for (const [at, a] of list) if (t > at) s += (t - at) * Math.sin(a); return s; };
    const c1 = a => Math.cos(a) - 1;
    const to = (u, v) => [lin(tilts, u, c1) + slope(bends, v), lin(bends, v, c1) + slope(tilts, u)];
    const from = (x, y) => { let u = x, v = y; for (let k = 0; k < 7; k++) { const p = to(u, v); u += x - p[0]; v += y - p[1]; } return [u, v]; };
    // ranks: the boulevard or the waterfront, an avenue every second or third street
    const colR = us.map((_, i) => (i === main ? (bay ? 'front' : 'strip') : r() < (bay ? 0.3 : 0.55) ? 'avenue' : 'street'));
    const rowR = vs.map(() => (r() < (bay ? 0.3 : 0.6) ? 'avenue' : 'street'));
    const node = []; for (let j = 0; j <= nr; j++) for (let i = 0; i <= nc; i++) node.push(to(us[i], vs[j]));
    const g = { kind, nc, nr, us, vs, main, river, to, from, colR, rowR, node, at: (i, j) => node[j * (nc + 1) + i] };
    // the bay: open water before the waterfront, wider here and narrower there, a far shore, and the river to it
    if (bay) {
      const a1 = R(0, 6.28), a2 = R(0, 6.28), wide = R(560, 820), rv = (vs[river] + vs[river + 1]) / 2, rh = (vs[river + 1] - vs[river]) / 2 - RANK.avenue.hw - 9;
      const shore = v => us[main] - RANK.front.hw - 12.5 - 4.5 * Math.sin(v / 410 + a1) - 2.5 * Math.sin(v / 173 + a2);
      const far = v => shore(v) - wide - 120 * Math.sin(v / 640 + a2);
      g.water = { shore, far, rv, rh, wide };
      g.bank = (u, sg) => rv + 6 * Math.sin(u / 160 + a1) + sg * rh;
      g.inland = (u, v) => {
        const b = Math.max(u - shore(v), far(v) - u), q = Math.abs(v - rv - 6 * Math.sin(u / 160 + a1)) - rh;   // (metres from the bay, from the river: + on land)
        let d = Math.min(b, u > shore(v) - 40 ? q : 1e9);
        // (a street over the river: a bridge, its deck on piers with solid sides)
        if (d < 14 && u > shore(v) - 10) for (let i = main; i <= nc; i++) d = Math.max(d, Math.min(14, RANK[colR[i]].hw + (i === main ? 5 : 4) - Math.abs(u - us[i])));
        return d;
      };
    } else g.inland = () => 400;
    return g;
  }

  // ---------- the lap in the streets ----------
  // The streets round a set of blocks, as one loop of grid nodes; null when they are not one loop.
  function ringOf(g, S) {
    const { nc, nr } = g, w = nc + 1, next = new Map();
    const inS = (i, j) => i >= 0 && j >= 0 && i < nc && j < nr && S[j * nc + i];
    const put = (a, b) => { if (next.has(a)) return false; next.set(a, b); return true; };
    for (let j = 0; j < nr; j++) for (let i = 0; i < nc; i++) {
      if (!S[j * nc + i]) continue;
      const a = j * w + i, b = a + 1, c = a + w + 1, d = a + w;
      if (!inS(i, j - 1) && !put(a, b)) return null;
      if (!inS(i + 1, j) && !put(b, c)) return null;
      if (!inS(i, j + 1) && !put(c, d)) return null;
      if (!inS(i - 1, j) && !put(d, a)) return null;
    }
    if (!next.size) return null;
    const s = next.keys().next().value, out = []; let n = s;
    do { out.push(n); n = next.get(n); } while (n !== s && out.length <= next.size);
    return out.length === next.size ? out : null;
  }
  // the loop as runs between square corners: { nodes, len, vert, line }
  function runsOf(g, ring) {
    const w = g.nc + 1, n = ring.length, dir = k => { const a = ring[k % n], b = ring[(k + 1) % n]; return b - a; };
    let s = 0; while (s < n && dir(s) === dir(s + n - 1)) s++;
    const out = [];
    for (let k = 0; k < n;) {
      const d = dir(s + k), nodes = [ring[(s + k) % n]]; let len = 0;
      while (k < n && dir(s + k) === d) { const a = g.node[ring[(s + k) % n]], b = g.node[ring[(s + k + 1) % n]]; len += Math.hypot(b[0] - a[0], b[1] - a[1]); nodes.push(ring[(s + k + 1) % n]); k++; }
      const vert = Math.abs(d) === w;
      out.push({ nodes, len, vert, line: vert ? nodes[0] % w : Math.floor(nodes[0] / w) });
    }
    return out;
  }
  function score(g, S, want) {
    const ring = ringOf(g, S); if (!ring) return { e: 1e9 };
    const runs = runsOf(g, ring), L = runs.reduce((s, q) => s + q.len, 0), bay = g.kind === 'bay';
    let e = Math.abs(L - want.len) / 160 + 1.1 * Math.abs(runs.length - want.corners);
    const main = runs.filter(q => q.vert && q.line === g.main).reduce((s, q) => Math.max(s, q.len), 0);
    e += Math.abs(main - want.long) / (bay ? 90 : 110);
    // a second straight, for the grid and the pits, away from the first; no run longer than the kind has
    const other = runs.filter(q => !(q.vert && q.line === g.main)).map(q => q.len).sort((a, b) => b - a), s1 = other[0] || 0;
    if (s1 < want.start) e += (want.start - s1) / 40;
    for (const q of other) if (q > want.top) e += (q - want.top) / 80;
    // short runs one after another read as a zigzag: a few, not a string of them
    let zig = 0; for (let k = 0; k < runs.length; k++) { const a = runs[k].len, b = runs[(k + 1) % runs.length].len; if (a < 150 && b < 150) zig++; if (a < 88) e += 3; }
    e += Math.max(0, zig - (bay ? 3 : 0)) * 1.6;
    // the lap's own shape: long against wide
    let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9; for (const q of ring) { const p = g.node[q]; x0 = Math.min(x0, p[0]); x1 = Math.max(x1, p[0]); y0 = Math.min(y0, p[1]); y1 = Math.max(y1, p[1]); }
    e += 1.5 * Math.abs(Math.log(((y1 - y0) / (x1 - x0)) / want.aspect));
    if (bay) {
      // two halves of town joined over the river by one or two streets of blocks
      let c = 0, up = 0, dn = 0; for (let i = 0; i < g.nc; i++) { if (S[g.river * g.nc + i]) c++; for (let j = 0; j < g.nr; j++) if (S[j * g.nc + i]) { if (j < g.river) dn++; else if (j > g.river) up++; } }
      e += c === 0 ? 12 : Math.max(0, c - 2) * 2.5; if (up < 3) e += 5; if (dn < 3) e += 5;
      let on = 0; for (let k = 0; k < ring.length; k++) { const j = Math.floor(ring[k] / (g.nc + 1)); if (runs.length && (j === g.river || j === g.river + 1) && ring[(k + 1) % ring.length] - ring[k] === (ring[(k + 1) % ring.length] - ring[k] > 0 ? 1 : -1)) on++; } e += Math.max(0, on - 3) * 0.8;   // (the lap crosses the river, it does not run along both its banks)
    }
    return { e, ring, runs, L };
  }
  function findLap(g, r, want) {
    const { nc, nr } = g, bay = g.kind === 'bay', S = new Uint8Array(nc * nr);
    // seed: a block of blocks on the main street
    const h = bay ? 9 : Math.max(3, Math.round(want.long / 330)), j0 = clamp(bay ? g.river - 2 - Math.floor(r() * 4) : Math.floor((nr - h) / 2 + (r() - 0.5) * 2), 1, nr - h - 1), wd = bay ? 2 : 2 + (r() < 0.4 ? 1 : 0);
    for (let j = j0; j < j0 + h; j++) for (let i = g.main; i < g.main + wd; i++) S[j * nc + i] = 1;
    let cur = score(g, S, want), best = { e: 1e9 };
    const steps = bay ? 5200 : 2600;
    for (let k = 0; k < steps; k++) {
      const T = 2.6 * Math.pow(1 - k / steps, 2) + 0.02;
      const i = g.main + Math.floor(r() * (nc - g.main - 1)), j = 1 + Math.floor(r() * (nr - 2)), q = j * nc + i;
      const nb = (i > 0 ? S[q - 1] : 0) + (i < nc - 1 ? S[q + 1] : 0) + (j > 0 ? S[q - nc] : 0) + (j < nr - 1 ? S[q + nc] : 0);
      if (nb === 0 || nb === 4) continue;
      S[q] ^= 1;
      const s = score(g, S, want);
      if (s.e < cur.e || r() < Math.exp((cur.e - s.e) / T)) { cur = s; if (s.e < best.e) best = Object.assign({ S: S.slice() }, s); } else S[q] ^= 1;
    }
    return best;
  }

  // ---------- from streets to a race track ----------
  const sub = (a, b) => [a[0] - b[0], a[1] - b[1]], len2 = a => Math.hypot(a[0], a[1]);
  function meet(p, d, q, e) { const c = d[0] * e[1] - d[1] * e[0]; if (Math.abs(c) < 0.02) return null; const t = ((q[0] - p[0]) * e[1] - (q[1] - p[1]) * e[0]) / c; return [p[0] + d[0] * t, p[1] + d[1] * t]; }
  // The corner points of the lap, with what the organisers made of each junction.
  function layLap(g, r, best, want) {
    const R = (a, b) => a + (b - a) * r(), bay = g.kind === 'bay', runs = best.runs, legs = [], w = g.nc + 1;
    for (const q of runs) {
      const P = [g.node[q.nodes[0]]];   // (the run's own bends, where the avenue bends)
      for (let k = 1; k < q.nodes.length; k++) {
        const b = g.node[q.nodes[k]];
        if (k < q.nodes.length - 1) { const a = g.node[q.nodes[k - 1]], c = g.node[q.nodes[k + 1]], d1 = sub(b, a), d2 = sub(c, b), t = Math.abs(Math.atan2(d1[0] * d2[1] - d1[1] * d2[0], d1[0] * d2[0] + d1[1] * d2[1])); if (t < 0.012) continue; }
        P.push(b);
      }
      const rank = q.vert ? g.colR[q.line] : g.rowR[q.line], med = RANK[rank].med;
      // (a street with a reservation is raced on one of its carriageways: the one nearer the blocks inside the lap)
      const off = med ? med / 2 + (RANK[rank].hw - med / 2) / 2 : 0;
      legs.push({ P, rank, off: -off * (want.outer ? 1 : -1), run: q, main: q.vert && q.line === g.main });
    }
    // each leg as lines moved to its carriageway; the lap runs with the blocks on its right (rows down, y down)
    const lines = [];
    legs.forEach((l, li) => { for (let k = 0; k < l.P.length - 1; k++) { const a = l.P[k], d = sub(l.P[k + 1], a), m = len2(d); lines.push({ p: [a[0] - d[1] / m * l.off, a[1] + d[0] / m * l.off], d: [d[0] / m, d[1] / m], li, last: k === l.P.length - 2 }); } });
    let V = [];
    for (let k = 0; k < lines.length; k++) {
      const a = lines[k], b = lines[(k + 1) % lines.length], x = meet(a.p, a.d, b.p, b.d); if (!x) return null;
      V.push({ p: x, din: a.d, dout: b.d, li: a.li, square: a.li !== b.li, th: Math.atan2(a.d[0] * b.d[1] - a.d[1] * b.d[0], a.d[0] * b.d[0] + a.d[1] * b.d[1]) });
    }
    const n0 = V.length, seg = k => len2(sub(V[(k + 1) % V.length].p, V[k].p));
    for (let k = 0; k < n0; k++) { V[k].a = seg((k - 1 + n0) % n0); V[k].b = seg(k); }
    // the grid's straight: the longest leg off the main street without a bend in it
    let st = -1; for (let k = 0; k < n0; k++) { const l = legs[V[(k + 1) % n0].li]; if (V[k].square && V[(k + 1) % n0].square && !l.main && (st < 0 || V[k].b > V[st].b)) st = k; }
    if (st < 0 || V[st].b < want.start * 0.93) return null;
    V = V.slice(st + 1).concat(V.slice(0, st + 1));
    const startLen = V[V.length - 1].b;
    // the sweep: one square corner with room on both sides becomes a long bend round a landmark
    const roomy = V.map((q, k) => [k, Math.min(q.a, q.b)]).filter(([k]) => V[k].square && k !== 0 && k !== V.length - 1).sort((a, b) => b[1] - a[1]);
    const landmarks = [];
    const nSweep = bay ? (r() < 0.75 ? 1 : 0) : 1 + (r() < 0.45 ? 1 : 0);
    for (let q = 0; q < roomy.length && landmarks.length < nSweep; q++) {
      const [k, m] = roomy[q === 0 && roomy.length > 2 && r() < 0.4 ? 1 : q], v = V[k]; if (v.sweep || m < (bay ? 190 : 260)) continue;
      const t = Math.min(m * 0.44, bay ? 118 : 235) / Math.tan(Math.abs(v.th) / 2);
      v.sweep = t * R(0.72, 0.86); landmarks.push(v);
    }
    // a hairpin: past the junction, round on the open ground at the corner of the block behind it, and back into the side
    // street further along; where a long run ends, never at the first corner or where the grid stands
    if (want.hairpin && !(want.chicane && !bay)) {
      const c = V.map((q, k) => [k, q.a]).filter(([k, a]) => { const q = V[k]; return q.square && !q.sweep && k > 0 && k < V.length - 1 && a > (bay ? 230 : 380) && q.b > (bay ? 215 : 300) && Math.abs(Math.abs(q.th) - Math.PI / 2) < 0.3; }).sort((a, b) => b[1] - a[1]);
      if (c.length) V[c[c.length > 1 && r() < 0.45 ? 1 : 0][0]].hair = bay ? R(36, 50) : R(50, 74);
    }
    // junctions cut across: the corner becomes two of about 45 degrees with a short link
    for (const v of V) {
      if (!v.square || v.sweep || v.hair || v === V[0] && r() < 0.7) continue;
      const m = Math.min(v.a, v.b); if (m < 135 || r() > (bay ? 0.26 : 0.34)) continue;
      v.cut = Math.min(m * R(0.24, 0.36), bay ? 58 : 105);
    }
    // the chicane before the end of the longest run: over the reservation to the other carriageway
    const out = [], name = i => 'c' + i;
    const strip = lines.length && V.findIndex(v => v.square && legs[v.li].main && v.a > 330);
    V.forEach((v, k) => {
      const D = v.din, E = v.dout, P = v.p, deg = Math.abs(v.th) * 180 / Math.PI;
      if (!v.square) { out.push([P[0], P[1], clamp(0.36 * Math.min(v.a, v.b) / Math.tan(Math.abs(v.th) / 2), 120, 900), name(out.length), { ease: [0.12, 0.1, 0.12], soft: 1 }]); return; }
      if (k === strip && !bay && want.chicane) {
        const l = legs[v.li], sh = 2 * l.off, back = R(150, 230), a = R(27, 36) * Math.PI / 180, nx = -D[1], ny = D[0];   // (from one carriageway to the other, metres to the right)
        const q1 = [P[0] - D[0] * back, P[1] - D[1] * back], q2 = [q1[0] + D[0] * Math.abs(sh) / Math.tan(a) - nx * sh, q1[1] + D[1] * Math.abs(sh) / Math.tan(a) - ny * sh];
        out.push([q1[0], q1[1], R(34, 50), name(out.length), {}], [q2[0], q2[1], R(38, 60), name(out.length), {}]);
        const x = meet(q2, D, P, E); P[0] = x[0]; P[1] = x[1];
      }
      if (v.sweep) { const s = v.sweep, y = r(); out.push([P[0], P[1], y < 0.4 ? [s * 0.8, s * 1.25, s * 0.86] : y < 0.7 ? [s * 1.2, s * 0.82] : [s * 0.85, s * 1.2], name(out.length), { ease: [0.4, 0.3, 0.5], sweep: 1 }]); return; }
      if (v.hair) { const h = v.hair, w = h * R(1.5, 1.8), e = R(0.5, 0.8); out.push([P[0] + D[0] * h, P[1] + D[1] * h, [R(13.5, 17), R(17, 23)], name(out.length), { ease: [0.5, 0.3, 0.7] }], [P[0] + E[0] * w, P[1] + E[1] * w, R(48, 90) * (0.7 + 0.6 * e), name(out.length), {}]); return; }
      if (v.cut) {
        const c = v.cut, t = c * 0.32 / Math.tan(Math.abs(v.th) / 4), f = R(0.85, 1.2);
        out.push([P[0] - D[0] * c * f, P[1] - D[1] * c * f, clamp(t * R(0.5, 0.95), 15, 120), name(out.length), {}], [P[0] + E[0] * c / f, P[1] + E[1] * c / f, r() < 0.5 ? [clamp(t * R(0.6, 0.9), 15, 90), clamp(t * R(0.9, 1.3), 20, 130)] : clamp(t * R(0.5, 1), 15, 120), name(out.length), {}]);
        return;
      }
      // a junction of two streets: tight, and seldom one plain arc
      const m = bay ? R(17, 36) : R(17, 34), y = r(), rr = deg > 100 ? m * 0.8 : m;
      out.push([P[0], P[1], y < 0.42 ? rr : y < 0.62 ? [rr * 1.45, rr] : y < 0.87 ? [rr, rr * 1.7] : [rr * 1.05, rr * 1.9, rr * 1.2], name(out.length), {}]);
    });
    return { v: out, startLen, landmarks, legs, lines };
  }

  // how fast the lap is at every sample (for the run-off and the lap time)
  function speeds(tr) {
    const N = tr.N, ds = tr.ds, v = new Float64Array(N); for (let i = 0; i < N; i++) v[i] = Math.min(94, Math.sqrt(34 / Math.max(1e-5, Math.abs(tr.kap[i]))));
    for (let p = 0; p < 2; p++) { for (let k = 1; k <= N; k++) { const i = k % N; v[i] = Math.min(v[i], Math.sqrt(v[k - 1] ** 2 + 2 * Math.max(1.5, 13 - v[k - 1] * 0.12) * ds)); } for (let k = N - 1; k >= 0; k--) v[k] = Math.min(v[k], Math.sqrt(v[(k + 1) % N] ** 2 + 2 * 36 * ds)); }
    let t = 0; for (let i = 0; i < N; i++) t += ds / v[i];
    return { v, t };
  }
  // The walls: a metre or two beyond the road; where the approach is fast, the street ahead stays open as run-off and
  // the wall stands across it.
  function walls(tr, lap, v, r, inland) {
    const N = tr.N, ds = tr.ds, W = q => ((q % N) + N) % N;
    for (const side of [0, 1]) {
      const sg = side ? 1 : -1, b = new Float64Array(N), ph = r() * 6.28;
      for (let i = 0; i < N; i++) b[i] = tr.hwA[i] + 1.35 + 0.35 * Math.sin(i * ds / 97 + ph) + 0.25 * Math.sin(i * ds / 41 + ph * 2);
      for (const c of lap.corners) {
        const th = Math.abs(c.th); if (th < 0.35 || (c.th > 0 ? 0 : 1) !== side) continue;   // (its outside)
        const a = Math.round(c.in * N), z = Math.round(c.apex * N), e = Math.round(c.out * N), nz = W(z - a), ne = W(e - a);
        let top = 0; for (let q = 0; q < 70; q++) top = Math.max(top, v[W(a - q)]);
        const drop = top - v[W(z)], deep = clamp((drop - 12) * 0.36, 1.5, 19) * Math.min(1, th / 1.2);
        const q0 = -Math.round(6 / ds), q1 = nz + Math.round((ne - nz) * 0.55), pk = Math.round(nz * 0.55);
        for (let q = q0; q <= q1; q++) { const t = q < pk ? (q - q0) / Math.max(1, pk - q0) : 1 - (q - pk) / Math.max(1, q1 - pk); b[W(a + q)] += deep * U.smooth(clamp(t * 1.5, 0, 1)); }
        // (and where the car runs wide on the way out, the wall stands most of a metre further off)
        { const e0 = nz, e1 = ne + Math.round(34 / ds), up = Math.max(1, Math.round(16 / ds)); for (let q = e0 - up; q <= e1 + up; q++) b[W(a + q)] += 0.85 * U.smooth(clamp(Math.min((q - e0 + up) / up, (e1 + up - q) / up), 0, 1)); }
      }
      const lim = i => { let c = 0; for (let q = -3; q <= 3; q++) c = Math.max(c, tr.kap[W(i + q)] * sg); return c > 1e-4 ? Math.max(tr.hwA[i] + 0.5, 0.65 / c) : 1e9; };
      const L = new Float64Array(N); for (let i = 0; i < N; i++) { L[i] = lim(i); b[i] = Math.min(b[i], L[i]); }
      // (the eleventh layout: before the pit lane and after it the wall comes in to the street's at 1 in 7. It stood 4 to 5 m
      // further out along the lane and jumped back in a single step at its end, a blunt face on to the cars leaving the pits)
      if (tr.pit.ease && side === (tr.pit.side > 0 ? 1 : 0)) for (let i = 0; i < N; i++) {
        if (isNaN(tr.pit.off[i])) continue;
        b[i] = Math.max(b[i], tr.barr[side][i]);
        for (const dir of [-1, 1]) if (isNaN(tr.pit.off[W(i + dir)])) for (let q = 1; q * ds < 60; q++) { const j = W(i + dir * q); b[j] = Math.min(L[j], Math.max(b[j], tr.barr[side][i] - q * ds / 7)); }
      }
      // (no nearer to another part of the lap than half way)
      for (let i = 0; i < N; i++) tr.hash.near(tr.x[i], tr.y[i], 60, j => { let s = Math.abs(i - j); s = Math.min(s, N - s) * ds; if (s < 130) return; const dx = tr.x[j] - tr.x[i], dy = tr.y[j] - tr.y[i], l = (dx * tr.nx[i] + dy * tr.ny[i]) * sg; if (l > 0) b[i] = Math.min(b[i], Math.max(tr.hwA[i] + 0.6, Math.hypot(dx, dy) / 2 - 2)); });
      // (on dry land: 2 m short of the quay)
      if (inland) for (let i = 0; i < N; i++) { const lo = tr.hwA[i] + 0.6; if (inland(tr.x[i] + tr.nx[i] * sg * b[i], tr.y[i] + tr.ny[i] * sg * b[i]) >= 2) continue; let q = lo; while (q < b[i] && inland(tr.x[i] + tr.nx[i] * sg * (q + 0.5), tr.y[i] + tr.ny[i] * sg * (q + 0.5)) >= 2) q += 0.5; b[i] = Math.min(b[i], q); }
      for (let p = 0; p < 2; p++) { for (let i = 0; i < N; i++) b[W(i + 1)] = Math.min(b[W(i + 1)], b[i] + 0.5 * ds); for (let i = N - 1; i >= 0; i--) b[i] = Math.min(b[i], b[W(i + 1)] + 0.5 * ds); }
      for (let i = 0; i < N; i++) {
        let m = 0; for (let q = -3; q <= 3; q++) m += b[W(i + q)]; const w = Math.max(tr.hwA[i] + 0.5, Math.min(m / 7, L[i]));
        if (isNaN(tr.pit.off[i]) || side !== (tr.pit.side > 0 ? 1 : 0)) { tr.barr[side][i] = w; if (tr.barrG) tr.barrG[side][i] = w; tr.runT[side][i] = F1.SURF.TARMAC; tr.runW[side][i] = Math.max(0, w - tr.hwA[i]); }
      }
    }
  }
  function pitClear(tr, need) {
    const N = tr.N, ds = tr.ds, p = tr.pit; let ok = true;
    for (let i = 0; i < N && ok; i += 2) { if (isNaN(p.off[i])) continue; const x = tr.x[i] + tr.nx[i] * p.off[i], y = tr.y[i] + tr.ny[i] * p.off[i]; tr.hash.near(x, y, need + p.lane, j => { let s = Math.abs(i - j); s = Math.min(s, N - s); if (s * ds > 150 && Math.hypot(tr.x[j] - x, tr.y[j] - y) < need + p.lane / 2) ok = false; }); }
    return ok;
  }

  // ---------- what stands on the blocks ----------
  // Plots along every street of every block near the lap, back to back, as plain data (js/r3-bigcity.js buildG).
  function plotsOf(tr, g, xf, r, extra) {
    const out = [], parks = [], lots = [], built = new Set(), bay = g.kind === 'bay', N = tr.N, R = (a, b) => a + (b - a) * r();
    const near = (x, y, reach) => { let d = 1e9; tr.hash.near(x, y, reach, i => { const dx = x - tr.x[i], dy = y - tr.y[i], h = Math.hypot(dx, dy); if (h - 30 > d) return; const l = dx * tr.nx[i] + dy * tr.ny[i], q = h - tr.barr[l > 0 ? 1 : 0][i]; if (q < d) d = q; }); return d; };
    const pitAt = (x, y) => { let hit = false; tr.hash.near(x, y, 96, i => { if (hit || isNaN(tr.pit.off[i])) return; const dx = x - tr.x[i], dy = y - tr.y[i], l = (dx * tr.nx[i] + dy * tr.ny[i]) * tr.pit.side; if (Math.abs(dx * tr.tx[i] + dy * tr.ty[i]) < 6 && l > 0 && l < Math.abs(tr.pit.off[i]) + 47) hit = true; }); return hit; };
    let bx = [1e9, 1e9, -1e9, -1e9]; for (let i = 0; i < N; i += 4) { const p = xf.toLocal(tr.x[i], tr.y[i]); bx = [Math.min(bx[0], p[0]), Math.min(bx[1], p[1]), Math.max(bx[2], p[0]), Math.max(bx[3], p[1])]; }
    // where downtown is: the tallest stand together and it falls off to the edges of town
    const cu = bay ? g.us[g.main] + R(180, 420) : g.us[g.main], cv = R(-350, 350), cu2 = bay ? cu + R(300, 700) : cu + R(500, 900), cv2 = cv + (r() < 0.5 ? -1 : 1) * R(600, 1000);
    const tall = (u, v) => { const a = Math.hypot((u - cu) / (bay ? 420 : 420), (v - cv) / (bay ? 620 : 1500)), b = Math.hypot((u - cu2) / 300, (v - cv2) / 380); return Math.max(Math.exp(-a * a), 0.75 * Math.exp(-b * b)); };
    const add = (P, dirA, w, d, front, right, back, left, u, v, blockSeed) => {   // P: the centre, dirA: along the front (local)
      const c = xf.toWorld(P), e = xf.toWorld([P[0] + dirA[0], P[1] + dirA[1]]); let ax = e[0] - c[0], ay = e[1] - c[1]; const vx0 = xf.toWorld([P[0] + front[0], P[1] + front[1]]);
      // (the depth axis (-sin a, cos a) points to the front)
      if (-ay * (vx0[0] - c[0]) + ax * (vx0[1] - c[1]) < 0) { ax = -ax; ay = -ay; const t = right; right = left; left = t; }
      const a = Math.atan2(ay, ax), ca = Math.cos(a), sa = Math.sin(a);
      // (0: on the water; 1: too near the walls or the pits; else how far from the walls)
      const fits = (cx, cy, w, d, reach) => {
        let clear = 1e9;
        for (let q = 0; q <= 4; q++) for (let k = 0; k <= 4; k++) { if (q % 4 && k % 4) continue; const x = cx + ca * (q / 4 - 0.5) * w - sa * (k / 4 - 0.5) * d, y = cy + sa * (q / 4 - 0.5) * w + ca * (k / 4 - 0.5) * d, L = xf.toLocal(x, y), uv = g.from(L[0], L[1]); if (g.inland(uv[0], uv[1]) < 5) return 0; clear = Math.min(clear, near(x, y, reach)); if (clear < 4.5 || pitAt(x, y)) return 1; }
        return clear;
      };
      let clear = fits(c[0], c[1], w, d, 140);
      // (where the race takes a corner of the ground, the largest piece that is left on one side, if one can build on it)
      if (clear === 1 && Math.min(w, d) > 24) {
        const T = []; for (const f of [0.18, 0.34, 0.5, 0.66]) for (const [i, j] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]]) { const w2 = i ? w * (1 - f) : w, d2 = j ? d * (1 - f) : d; if (Math.min(w2, d2) >= 15) T.push([w2 * d2, i, j, w2, d2]); }
        T.sort((p, q) => q[0] - p[0]);
        for (const [, i, j, w2, d2] of T) { const ox = i * (w - w2) / 2, oy = j * (d - d2) / 2, x = c[0] + ca * ox - sa * oy, y = c[1] + sa * ox + ca * oy, f = fits(x, y, w2, d2, 46); if (f > 1) { clear = fits(x, y, w2, d2, 140); c[0] = x; c[1] = y; w = w2; d = d2; break; } }
      }
      if (clear <= 1) return null;
      const T = tall(u, v), x = r(), y = r(); let use, h, era = r() < 0.2 ? 0 : r() < 0.45 ? 1 : 2;
      if (extra.park(u, v, blockSeed)) return null;
      if (bay) {
        if (T > 0.55) { use = x < 0.62 ? 'office' : x < 0.8 ? 'hotel' : x < 0.9 ? 'mall' : 'flats'; h = lerp(80, 250, T * (0.35 + 0.65 * y)); if (era === 0) h *= 0.7; }
        else if (T > 0.2) { use = x < 0.34 ? 'office' : x < 0.56 ? 'flats' : x < 0.72 ? 'hotel' : x < 0.84 ? 'retail' : x < 0.92 ? 'carpark' : 'civic'; h = lerp(38, 125, 0.4 * T + 0.75 * y * y); }
        else { use = x < 0.42 ? 'flats' : x < 0.62 ? 'retail' : x < 0.76 ? 'lowrise' : x < 0.86 ? 'carpark' : x < 0.95 ? 'office' : 'site'; h = lerp(22, 80, y * y); }
      } else {
        if (T > 0.6 && Math.min(w, d) > 40) { use = x < 0.42 ? 'casino' : x < 0.86 ? 'hotel' : 'mall'; h = lerp(62, 190, 0.25 * T + 0.75 * y); }
        else if (T > 0.3) { use = x < 0.3 ? 'hotel' : x < 0.48 ? 'mall' : x < 0.66 ? 'carpark' : x < 0.86 ? 'retail' : x < 0.92 ? 'casino' : 'site'; h = lerp(28, 120, y * y); }
        else { use = x < 0.33 ? 'lowrise' : x < 0.56 ? 'retail' : x < 0.7 ? 'carpark' : x < 0.83 ? 'flats' : x < 0.93 ? 'office' : 'site'; h = lerp(12, 74, y * y); }
      }
      if (use === 'retail' || use === 'lowrise') h = R(7, 17); if (use === 'mall') h = R(14, 24); if (use === 'carpark') h = R(13, 27); if (use === 'civic') h = R(18, 42);
      if (Math.min(w, d) < 20) h = Math.min(h, 70);
      const q = { x: +c[0].toFixed(2), z: +c[1].toFixed(2), a: +a.toFixed(4), w: +w.toFixed(1), d: +d.toFixed(1), base: 3, h: Math.round(h), use, era, seed: 1 + Math.floor(r() * 1e6), near: +clear.toFixed(1), road: [true, right, back, left] };
      out.push(q); return q;
    };
    const reach = bay ? 620 : 760;
    for (let j = 0; j < g.nr; j++) for (let i = 0; i < g.nc; i++) {
      if (j === g.river) continue;
      const u0 = g.us[i] + RANK[g.colR[i]].hw + RANK[g.colR[i]].pw, u1 = g.us[i + 1] - RANK[g.colR[i + 1]].hw - RANK[g.colR[i + 1]].pw, v0 = g.vs[j] + RANK[g.rowR[j]].hw + RANK[g.rowR[j]].pw, v1 = g.vs[j + 1] - RANK[g.rowR[j + 1]].hw - RANK[g.rowR[j + 1]].pw, bs = r();
      const mid = g.to((u0 + u1) / 2, (v0 + v1) / 2);
      if (mid[0] < bx[0] - reach || mid[0] > bx[2] + reach || mid[1] < bx[1] - reach || mid[1] > bx[3] + reach) continue;
      built.add(j * g.nc + i); const W0 = u1 - u0, H0 = v1 - v0; if (W0 < 16 || H0 < 16) continue;
      if (extra.park((u0 + u1) / 2, (v0 + v1) / 2, bs)) { parks.push([[u0, v0], [u1, v0], [u1, v1], [u0, v1]].map(q => xf.toWorld(g.to(q[0], q[1])))); continue; }
      // rows of plots: along the more important of the two pairs of streets, two rows deep, a third in the big blocks
      const vert = RANK[g.colR[i]].hw + RANK[g.colR[i + 1]].hw >= RANK[g.rowR[j]].hw + RANK[g.rowR[j + 1]].hw + (r() < 0.3 ? 8 : 0);
      const A = vert ? H0 : W0, B = vert ? W0 : H0, target = bay ? [26, 58] : [62, 150];
      const nRow = B < 46 ? 1 : 2, gapB = nRow > 1 ? (B > 150 ? R(14, 0.24 * B) : R(5, 9)) : 0, dep = (B - gapB) / nRow;
      for (let q = 0; q < nRow; q++) {
        const cross = q === 0 ? 0 : dep + gapB;
        let t = 0; const ws = []; while (t < A - 12) { let wd = R(target[0], target[1]) * (r() < 0.2 ? 0.6 : 1); if (A - t - wd < target[0] * 0.8) wd = A - t; ws.push(wd); t += wd; }
        t = 0;
        ws.forEach((wd, k) => {
          const g0 = k ? R(0, bay ? 3 : 9) / 2 : 0, g1 = k < ws.length - 1 ? R(0, bay ? 3 : 9) / 2 : 0, w = wd - g0 - g1 - 1, dd = dep * (r() < 0.35 ? R(0.78, 0.96) : 1) - 1;
          const ac = t + g0 + w / 2, bc = q === 0 ? cross + dd / 2 : cross + dep - dd / 2; t += wd; if (w < 12 || dd < 12) return;
          const uv = vert ? [u0 + bc, v0 + ac] : [u0 + ac, v0 + bc], e = vert ? [0, 6] : [6, 0], f = vert ? [q === 0 ? -6 : 6, 0] : [0, q === 0 ? -6 : 6];
          const P = g.to(uv[0], uv[1]), Pa = g.to(uv[0] + e[0], uv[1] + e[1]), Pf = g.to(uv[0] + f[0], uv[1] + f[1]), l = Math.hypot(Pa[0] - P[0], Pa[1] - P[1]);
          const s = Math.min(1, 1 - 0.9 * Math.abs(((Pa[0] - P[0]) * (Pf[0] - P[0]) + (Pa[1] - P[1]) * (Pf[1] - P[1])) / 36) * Math.min(1, Math.min(w, dd) / Math.max(w, dd)));   // (a skewed block: the rectangle inside it)
          // (an open car park or a square now and then, where a plot is left empty)
          if (r() < (bay ? 0.03 : 0.07)) { const A = xf.toWorld(P), B = xf.toWorld(Pa); lots.push({ x: +A[0].toFixed(1), z: +A[1].toFixed(1), a: +Math.atan2(B[1] - A[1], B[0] - A[0]).toFixed(4), w: +(w * s).toFixed(1), d: +(dd * s).toFixed(1) }); return; }
          add(P, [(Pa[0] - P[0]) / l, (Pa[1] - P[1]) / l], w * s, dd * s, [Pf[0] - P[0], Pf[1] - P[1]], k === ws.length - 1, B > 150 || nRow === 1, k === 0, uv[0], uv[1], bs);
        });
      }
    }
    // across the bay: the far shore's own towers
    if (bay) for (let v = g.vs[0] + 100; v < g.vs[g.nr] - 100; v += R(48, 84)) for (const back of [0, 1]) {
      const u = g.water.far(v) - 60 - back * R(80, 120), P = g.to(u, v), Pa = g.to(u, v + 6), l = Math.hypot(Pa[0] - P[0], Pa[1] - P[1]), q = add(P, [(Pa[0] - P[0]) / l, (Pa[1] - P[1]) / l], R(30, 56), R(28, 48), [6, 0], true, false, true, u, v, 0.5);
      if (q) { q.use = r() < 0.7 ? 'office' : 'flats'; q.h = Math.round(R(60, 130) + 120 * Math.exp(-(((v - cv) / 420) ** 2)) * r()); }
    }
    return { plots: out, parks, lots, built };
  }

  // the edges of the water, as lines: the quays, the river's banks and the sides of its bridges (out: which side of the
  // line the water is on, +1 or -1 for the renderer)
  function quaysOf(g, xf) {
    const out = [], W = g.water, v0 = g.vs[0], v1 = g.vs[g.nr], u1 = g.us[g.nc];
    const add = (P, water, bridge) => {   // P in street coordinates, water: a step from the line to the water
      if (P.length < 2) return; const pts = P.map(q => xf.toWorld(g.to(q[0], q[1]))), a = pts[0], b = pts[1], c = xf.toWorld(g.to(P[0][0] + water[0], P[0][1] + water[1]));
      out.push({ pts, bridge: !!bridge, out: (b[1] - a[1]) * (c[0] - a[0]) - (b[0] - a[0]) * (c[1] - a[1]) > 0 ? 1 : -1 });
    };
    const line = (n, f) => Array.from({ length: n + 1 }, (_, k) => f(k / n));
    const lo = g.bank(W.shore(W.rv), -1), hi = g.bank(W.shore(W.rv), 1);
    add(line(Math.ceil((lo - v0) / 7), t => { const v = lerp(v0, lo, t); return [W.shore(v), v]; }), [-3, 0]); add(line(Math.ceil((v1 - hi) / 7), t => { const v = lerp(hi, v1, t); return [W.shore(v), v]; }), [-3, 0]);
    add(line(Math.ceil((v1 - v0) / 12), t => { const v = lerp(v0, v1, t); return [W.far(v), v]; }), [3, 0]);
    const D = g.us.map((u, i) => [u - RANK[g.colR[i]].hw - (i === g.main ? 5 : 4), u + RANK[g.colR[i]].hw + (i === g.main ? 5 : 4)]);
    for (const sg of [-1, 1]) { let u = W.shore(sg < 0 ? lo : hi); for (const d of D.concat([[u1 + 200, 0]])) { if (d[0] > u + 1) { const a = u; add(line(Math.ceil((d[0] - a) / 8), t => { const x = lerp(a, d[0], t); return [x, g.bank(x, sg)]; }), [0, -3 * sg]); } u = d[1]; } }
    for (const d of D) for (const k of [0, 1]) add(line(8, t => [d[k], lerp(g.bank(d[k], -1), g.bank(d[k], 1), t)]), [k ? 3 : -3, 0], true);
    return out;
  }

  // ---------- one candidate ----------
  function attempt(kind, seed, k, opt, r, lv) {
    const K = KIND[kind], T3 = F1.TrackGen3, R = (a, b) => a + (b - a) * r(), bay = kind === 'bay', o = key => T3.option(kind, seed, opt, key);
    const g = Grid(kind, r), lk = [0.12, 0.5, 0.88][o('l')], ck = [-1.4, 0, 1.6][o('c')], sk = [0.15, 0.5, 0.9][o('s')];
    const want = {
      len: lerp(K.len[0], K.len[1], lk) + R(-120, 120), corners: Math.round((bay ? 14 : 8.5) + ck * (bay ? 2 : 1) + R(-1, 1)) & ~1, long: lerp(K.long[0], K.long[1], sk), start: K.start + (sk - 0.5) * 160,
      top: bay ? 620 : 1150, aspect: bay ? R(1.5, 2.6) : R(1.35, 2.1), outer: bay || r() < 0.5, chicane: r() < 0.4, hairpin: r() < 0.7,
    };
    const best = findLap(g, r, want);
    if (best.e > (bay ? 10 : 8)) return { fail: 'no lap in the streets', detail: best.e.toFixed(1) };
    const LL = layLap(g, r, best, want); if (!LL) return { fail: 'no straight' };
    // turned and mirrored into the world
    const m = r() < 0.5 ? 1 : -1, ang = r() * 2 * Math.PI, ca = Math.cos(ang), sa = Math.sin(ang), xf = { m, toWorld: p => [ca * m * p[0] - sa * p[1], sa * m * p[0] + ca * p[1]], toLocal: (x, y) => [(ca * x + sa * y) * m, -sa * x + ca * y] };
    const start = clamp(LL.startLen - (bay ? 335 : 440), 95, bay ? 210 : 330);
    const design = { v: LL.v.map(q => { const w = xf.toWorld(q); return [w[0], w[1], q[2], q[3], q[4]]; }), start };
    const lap = F1.CircuitKit.centreline(design);
    if (lap.warn.length) return { fail: 'corners do not fit', detail: lap.warn[0] };
    const c1 = lap.corners[0], c9 = lap.corners[lap.corners.length - 1], ahead = c1.in * lap.L, behind = (1 - c9.out) * lap.L;
    if (behind < 232 || ahead < 60) return { fail: 'grid', detail: Math.round(behind) + ' ' + Math.round(ahead) };
    // widths: each street's own, a little more on the straights, eased through the corners
    const widths = []; const wBase = K.width + [-1, 0, 1.2][o('w')];
    lap.corners.forEach((c, i) => { const nx = lap.corners[(i + 1) % lap.corners.length], l = ((nx.in - c.out + 1) % 1) * lap.L, w = wBase + clamp((l - 220) / 500, -0.4, 1.4) + (i * 0.618 % 1 - 0.5) * 0.8; if (l > 30) { widths.push([c.out % 1, w]); widths.push([nx.in % 1, w]); } });
    widths.sort((a, b) => a[0] - b[0]);
    const def = {
      id: 'gen2-' + kind + '-' + seed, gen2: true, seed: seed % 100000 + 101, gen: seed, style: 'street', style2: 'city', name: 'City', width: wBase, look: K.looks[0], big: kind,
      pts: lap.pts, smooth: 2, Hof: FLAT, terrain: { amp: 0, wl: 1000, bank: 0.015 }, widths, crowd: 'big',
      pit: bay ? { side: 1, entry: -Math.round(Math.min(behind - 6, 268)), exit: Math.round(clamp(ahead + 20, 120, 190)), offset: 16, lane: 10, bIn: 62, bOut: 62 } : { side: 1, entry: -Math.round(Math.min(behind - 8, 380)), exit: Math.round(clamp(ahead + 10, 170, 270)), offset: 20, lane: 12, bIn: 90, bOut: 90 },
    };
    // (the eleventh layout: the lane is back on the street before the first corner, not 20 m into it where it had to turn
    // on a 13 m radius beside the cars on the lap, and the wall eases in at both its ends, walls())
    if (lv >= 11) { if (bay) def.pit.exit = Math.round(clamp(ahead - 4, 66, 190)); def.pit.ease = 1; }
    let tr = null, why = 'pit lane';
    for (const side of r() < 0.5 ? [1, -1] : [-1, 1]) { def.pit = Object.assign({}, def.pit, { side }); try { tr = F1.Tracks.build(def); } catch (e) { tr = null; why = 'build: ' + e.message; continue; } if (pitClear(tr, 34)) break; tr = null; why = 'pit lane'; }
    if (!tr) return { fail: why };
    let th = 0; for (const c of lap.corners) th += c.th; tr.dir = Math.sign(th);
    const N = tr.N, ds = tr.ds, sp = speeds(tr);
    // checks of the line itself
    let kmax = 0; for (let i = 0; i < N; i++) kmax = Math.max(kmax, Math.abs(tr.kap[i])); if (1 / kmax < 8.5) return { fail: 'radius', detail: (1 / kmax).toFixed(1) };
    let sep = 1e9; const far = Math.round(130 / ds); for (let i = 0; i < N; i += 2) tr.hash.near(tr.x[i], tr.y[i], 44, j => { let s = Math.abs(i - j); s = Math.min(s, N - s); if (s > far) sep = Math.min(sep, Math.hypot(tr.x[i] - tr.x[j], tr.y[i] - tr.y[j])); }); if (sep < 34) return { fail: 'separation', detail: sep.toFixed(0) };
    if (tr.L < K.len[0] * 0.95 || tr.L > K.len[1] * 1.06) return { fail: 'length', detail: Math.round(tr.L) };
    if (tr.apexes.length < K.corners[0] || tr.apexes.length > K.corners[1]) return { fail: 'corners', detail: tr.apexes.length };
    if (!tr.drs.length) return { fail: 'no straight' };
    for (let s = tr.L - 212; s < tr.L + 40; s += ds) if (Math.abs(tr.kap[Math.floor(s % tr.L / ds) % N]) > 1 / 600) return { fail: 'grid' };
    if (bay) for (let i = 0; i < N; i += 2) { const p = xf.toLocal(tr.x[i], tr.y[i]), q = g.from(p[0], p[1]); if (g.inland(q[0], q[1]) < tr.hwA[i] + 2.2) return { fail: 'in the water' }; }
    // the ground: level, with the slow swell a flat city has; the bridges a little higher
    const h1 = r() * 6.28, h2 = r() * 6.28, land = (x, y) => 3 + 0.42 * Math.sin(x / 310 + h1) * Math.sin(y / 270 + h2) + 0.2 * Math.sin((x + y) / 190 + h2);
    const inlandW = (x, y) => { const p = xf.toLocal(x, y), q = g.from(p[0], p[1]); return g.inland(q[0], q[1]); };
    walls(tr, lap, sp.v, r, bay ? inlandW : null);
    // (the terrain falls away under the quays and the bridges: what one sees there is js/r3-cityfloor.js)
    const H = bay ? (x, y) => { const d = inlandW(x, y); return lerp(-4, land(x, y), clamp((d - 6) / 8, 0, 1)); } : land;
    const raw = new Float64Array(N); for (let i = 0; i < N; i++) raw[i] = land(tr.x[i], tr.y[i]);
    const sm = F1.CircuitKit.smoothLoop, z = sm(raw, 14 / ds), dz = new Float64Array(N), dd = new Float64Array(N); for (let i = 0; i < N; i++) { const a = z[(i - 1 + N) % N], b = z[(i + 1) % N]; dz[i] = (b - a) / (2 * ds); dd[i] = (b - 2 * z[i] + a) / (ds * ds); }
    tr.z = z; tr.dz = dz; tr.ddz = sm(dd, 8 / ds); tr.H = H; tr.waterY = null; tr.zline = null;
    for (const c of lap.corners) { const R0 = c.R; c.o = Object.assign({}, c.o, { bank: R0 < 40 ? 1.2 : 2.4 }); if ((c.apex * 977 % 1) < 0.18) c.o.bank = -0.8; }
    tr.bank = F1.CircuitKit.camber(tr, lap, null); tr.H2 = F1.CircuitKit.ground(tr, H, 0.5, 0.5); tr.lap = lap;
    // the city round it
    const pr = F1.TrackGen3.stream(seed, k + 100003), extra = { park: (u, v, bs) => (bay ? bs < 0.09 : bs < 0.03) || (bay && u < g.us[g.main] + 1 && u > g.water.shore(v)) };
    const city = F1.roadOnly ? { plots: [], parks: [], lots: [] } : plotsOf(tr, g, xf, pr, extra);
    const quayRun = !bay || F1.roadOnly ? null : [0, 1].map(sd => {
      const sg = sd ? 1 : -1, q = new Uint8Array(N), n = Math.round(24 / ds), pitS = sd === (tr.pit.side > 0 ? 1 : 0);
      for (let i = 0; i < N; i++) { if (pitS && !isNaN(tr.pit.off[i])) continue; const at = e => inlandW(tr.x[i] + tr.nx[i] * sg * (tr.barr[sd][i] + e), tr.y[i] + tr.ny[i] * sg * (tr.barr[sd][i] + e)); q[i] = at(26) < 0 || at(14) < 0 ? 1 : 0; }
      // (whole stretches: short gaps closed, short pieces dropped)
      for (const on of [0, 1]) { let i0 = 0; while (i0 < N && q[i0] === on) i0++; if (i0 >= N) continue; for (let a = 0; a < N;) { const k = (i0 + a) % N; if (q[k] !== on) { a++; continue; } let e = a; while (e < N && q[(i0 + e) % N] === on) e++; if (e - a < n) for (let j = a; j < e; j++) q[(i0 + j) % N] = 1 - on; a = e; } }
      return q;
    });
    const big = {
      kind, land, quays: bay && !F1.roadOnly ? quaysOf(g, xf) : [], plots: city.plots, parks: city.parks, lots: city.lots, inland: inlandW, streets: [], nodes: [], quayRun, blocks: city.built, landmarks: LL.landmarks.map(q => ({ p: xf.toWorld(q.p), din: q.din, dout: q.dout, R: q.sweep })),
      RANK, rect: [g.us[0], g.vs[0], g.us[g.nc], g.vs[g.nr]], river: bay ? { v: g.water.rv, h: g.water.rh } : null,
      field: { us: g.us, vs: g.vs, colR: g.colR, rowR: g.rowR, riverRow: g.river, inland: g.inland, from: (x, y) => { const p = xf.toLocal(x, y); return g.from(p[0], p[1]); }, to: (u, v) => xf.toWorld(g.to(u, v)) },
    };
    // the streets, node to node, and which of them the race uses
    const ring = best.ring, used = new Set(); for (let q = 0; q < ring.length; q++) { const a = ring[q], b = ring[(q + 1) % ring.length]; used.add(Math.min(a, b) + ',' + Math.max(a, b)); }
    const w = g.nc + 1; big.nodes = g.node.map(p => xf.toWorld(p));
    for (let j = 0; j <= g.nr; j++) for (let i = 0; i <= g.nc; i++) { const a = j * w + i; if (i < g.nc) big.streets.push({ a, b: a + 1, rank: g.rowR[j], lap: used.has(a + ',' + (a + 1)) }); if (j < g.nr) big.streets.push({ a, b: a + w, rank: g.colR[i], lap: used.has(a + ',' + (a + w)), bridge: j === g.river }); }
    const site = { H, inland: inlandW, roads: big.streets.map(s => ({ pts: [big.nodes[s.a], big.nodes[s.b]], w: 2 * RANK[s.rank].hw, kind: s.rank === 'strip' ? 'boulevard' : 'street', lap: s.lap, cls: 'primary' })), net: null, piers: [], pierW: 0, pontoons: [], fingers: [], plaza: [0, 0], townEdge: 900, rail: [], park: () => false, sea: (x, y) => inlandW(x, y) < 0, squares: [], xf };
    const res = { def, tr, site, big, city: { buildings: [], roads: site.roads }, role: new Array(N).fill('street'), tunnel: null, features: [], character: null };
    tr.gen2 = res;
    let zr = [1e9, -1e9], gm = 0; for (let i = 0; i < N; i++) { zr = [Math.min(zr[0], z[i]), Math.max(zr[1], z[i])]; gm = Math.max(gm, Math.abs(dz[i])); }
    res.info = { corners: tr.apexes.length, range: zr[1] - zr[0], gMax: gm, t: sp.t, plots: city.plots.length, score: best.e };
    res.note = bay ? 'Night race round the bay of a tropical city' : 'Night race down the boulevard of a desert city';
    return res;
  }

  const OPT = [
    { key: 'l', name: 'Length', values: [{ id: 'short', name: 'Short' }, { id: 'medium', name: 'Medium' }, { id: 'long', name: 'Long' }] },
    { key: 'c', name: 'Corners', values: [{ id: 'few', name: 'Few' }, { id: 'some', name: 'Some' }, { id: 'many', name: 'Many' }] },
    { key: 's', name: 'Straights', values: [{ id: 'short', name: 'Shorter' }, { id: 'balanced', name: 'Balanced' }, { id: 'long', name: 'Longest' }] },
    { key: 'w', name: 'Width', values: [{ id: 'narrow', name: 'Narrow' }, { id: 'normal', name: 'Normal' }, { id: 'wide', name: 'Wide' }] },
  ];
  // (a lap of each for the generator's list: points in a 999 by 999 field)
  const ART = {
    boulevard: [725, 706, 835, 704, 876, 703, 882, 697, 906, 629, 943, 526, 978, 427, 993, 353, 999, 298, 995, 292, 988, 289, 889, 291, 778, 293, 668, 295, 557, 296, 446, 298, 336, 300, 225, 302, 127, 303, 29, 292, 14, 292, 8, 296, 2, 343, 0, 372, 15, 389, 33, 404, 91, 411, 96, 415, 106, 436, 97, 465, 91, 487, 96, 493, 104, 496, 188, 495, 216, 496, 230, 511, 235, 520, 227, 546, 223, 564, 227, 570, 254, 571, 365, 569, 442, 569, 461, 577, 472, 591, 474, 605, 453, 669, 445, 696, 449, 704, 456, 710, 503, 710, 614, 708],
    bay: [983, 513, 999, 664, 995, 675, 985, 682, 866, 697, 720, 710, 555, 702, 375, 692, 231, 689, 135, 698, 125, 692, 115, 619, 108, 584, 97, 578, 50, 582, 37, 577, 26, 563, 14, 468, 0, 335, 6, 317, 17, 309, 63, 303, 76, 308, 83, 318, 95, 429, 101, 441, 113, 448, 187, 442, 223, 441, 232, 448, 239, 481, 248, 552, 256, 559, 313, 565, 455, 573, 467, 568, 477, 554, 477, 511, 476, 482, 502, 456, 515, 453, 677, 462, 808, 453, 831, 443, 846, 422, 849, 382, 843, 307, 850, 297, 900, 289, 923, 289, 958, 317, 964, 335],
  };
  F1.TrackGen3.register('boulevard', { art: ART.boulevard,  title: 'Boulevard City', about: 'A desert city at night: a six-lane boulevard, big hotels, long straights.', options: OPT, night: true, hour: 22, lv: 11, attempt: (seed, k, opt, r, lv) => attempt('boulevard', seed, k, opt, r, lv),
    names: { suf: ['Boulevard Circuit', 'Strip Circuit', 'City Circuit'], regions: ['Silver Desert', 'Salt Basin', 'Red Mesa'], kind: 'Street circuit in a desert city' } });
  F1.TrackGen3.register('bay', { art: ART.bay,  title: 'Marina City', about: 'A tropical downtown at night: towers round a bay, bridges, square corners.', options: OPT, night: true, hour: 22, lv: 11, attempt: (seed, k, opt, r, lv) => attempt('bay', seed, k, opt, r, lv),
    names: { suf: ['Marina Circuit', 'Bay Street Circuit', 'Downtown Circuit'], regions: ['Straits Bay', 'Coral Strait', 'Lion Harbour'], kind: 'Street circuit round a tropical bay' } });
  F1.TrackCity = { KIND, RANK, Grid, findLap, attempt };
})(typeof window !== 'undefined' ? window : globalThis);
