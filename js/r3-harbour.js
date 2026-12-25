// What Harbour City has from layout 13 on (js/trackharbour.js: tr.gen2.harbour) besides the houses, streets and boats that
// every harbour town gets (js/render3d.js buildTownG):
//   piers     the breakwater: a paved walk with a low wall on the sea's side, lamps, small mixed rock on the outside only
//   slopes    the hill beside the lap in terraces, one low wall above the other along the contour, planted, with stairs
//   pool      the open-air pool the quay's esses go round, where they go round one on land
//   lamps     the town's street lamps from afar, by night: one draw of points
//   hill      the roads up the hill behind it, by night: their lamps as one more draw of points (its houses: js/r3-skyline.js)
//   quay      the edge of the land: a wall of dressed stone with a coping, paving behind it, bollards, rings, ladders
//   decks     the pontoons and fingers of the marina: planks, an edge beam, bollards
//   headland  the rock across the harbour's mouth: a face of broken limestone, umbrella pines along its edge, scrub on its ledges
//   night     what those lamps throw on the streets and the houses (js/r3-cityfloor.js lightMap reads this list)
// Walls, rocks, stairs and planting go into the meshes the town builder makes anyway, so none of them costs a draw of its own
// (the headland is three: the face, the pines, the scrub, each only where it is in view).
// On Low and below only the breakwater is drawn, with fewer rocks than before.
(function (G) {
  'use strict';
  const F1 = G.F1, THREE = G.THREE, U = F1.U, C = {};
  C.of = tr => (tr && tr.gen2 && tr.gen2.harbour && tr.gen2.site && tr.gen2.site.stands ? tr.gen2 : null);
  const LIT = new WeakMap(), kept = g => LIT.get(g) || (LIT.set(g, {}), LIT.get(g)); // (beside the circuit, not in it: a circuit can be sent to another thread)
  const rgb = h => new THREE.Color(h);
  // Six quarried blocks: a box with its corners and edges broken off by flat planes, so that each has a few large faces and
  // sharp edges, as stone from a quarry has. (A ball with its corners pushed about, as before, has twenty faces all of a size.)
  function stones() {
    const r = U.rng(41), out = [], dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
    for (let q = 0; q < 6; q++) {
      const h = [1, 0.62 + 0.2 * r(), 0.74 + 0.22 * r()], V = (x, y, z) => [x * h[0], y * h[1], z * h[2]]; let F = [[V(1, -1, -1), V(1, 1, -1), V(1, 1, 1), V(1, -1, 1)], [V(-1, -1, 1), V(-1, 1, 1), V(-1, 1, -1), V(-1, -1, -1)], [V(-1, 1, -1), V(-1, 1, 1), V(1, 1, 1), V(1, 1, -1)], [V(-1, -1, 1), V(-1, -1, -1), V(1, -1, -1), V(1, -1, 1)], [V(-1, -1, 1), V(1, -1, 1), V(1, 1, 1), V(-1, 1, 1)], [V(1, -1, -1), V(-1, -1, -1), V(-1, 1, -1), V(1, 1, -1)]];
      for (let c = 0; c < 6; c++) {
        // (one plane for each of six corners, turned a little, deep enough to take the corner and some of the edges)
        const s = [c & 1 ? 1 : -1, c & 2 ? 1 : -1, c & 4 ? 1 : -1], n = [s[0] * (0.35 + r()), s[1] * (0.35 + r()), s[2] * (0.35 + r())], l = Math.hypot(...n); for (let k = 0; k < 3; k++) n[k] /= l; const d = dot(n, V(...s)) * (0.62 + 0.24 * r()), cap = [], G2 = [];
        for (const f of F) { const g = []; for (let k = 0; k < f.length; k++) { const a = f[k], b = f[(k + 1) % f.length], da = dot(a, n) - d, db = dot(b, n) - d; if (da <= 0) g.push(a); if ((da < 0) !== (db < 0)) { const t = da / (da - db), p = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]; g.push(p); cap.push(p); } } if (g.length > 2) G2.push(g); }
        if (cap.length > 2) { const m = [0, 1, 2].map(k => cap.reduce((x, p) => x + p[k], 0) / cap.length), e = [cap[0][0] - m[0], cap[0][1] - m[1], cap[0][2] - m[2]], w = [n[1] * e[2] - n[2] * e[1], n[2] * e[0] - n[0] * e[2], n[0] * e[1] - n[1] * e[0]], ang = p => { const o = [p[0] - m[0], p[1] - m[1], p[2] - m[2]]; return Math.atan2(dot(o, w), dot(o, e)); }, L = cap.map(p => [ang(p), p]).sort((a, b) => a[0] - b[0]), g = []; for (const [a, p] of L) if (!g.length || a - g[g.length - 1][0] > 1e-4) g.push([a, p]); if (g.length > 2) G2.push(g.map(x => x[1])); }
        F = G2;
      }
      const P = [], N = []; for (const f of F) for (let k = 1; k < f.length - 1; k++) { const [a, b, c] = [f[0], f[k], f[k + 1]], u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], v = [c[0] - a[0], c[1] - a[1], c[2] - a[2]], n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]], l = Math.hypot(...n); if (l < 1e-6) continue; for (const p of [a, b, c]) { const m = Math.hypot(...p), w = [0, 1, 2].map(e => n[e] / l * 0.86 + p[e] / m * 0.14), i = Math.hypot(...w); P.push(...p); N.push(w[0] / i, w[1] / i, w[2] / i); } }
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(P.length / 3 * 2), 2)); out.push(g);
    } return out;
  }
  // (and four plain ones, a box with its corners pushed about, for the breakwater on Low and below: twelve faces each)
  function plain() {
    const r = U.rng(41), out = []; for (let q = 0; q < 4; q++) {
      const g = new THREE.BoxGeometry(2, 1.5, 1.7).toNonIndexed(), P = g.attributes.position, at = new Map(); for (let k = 0; k < P.count; k++) { const key = [P.getX(k), P.getY(k), P.getZ(k)].map(v => (v > 0 ? 1 : 0)).join(''); let s = at.get(key); if (!s) at.set(key, s = [0.62 + 0.45 * r(), 0.62 + 0.45 * r(), 0.62 + 0.45 * r()]); P.setXYZ(k, P.getX(k) * s[0], P.getY(k) * s[1], P.getZ(k) * s[2]); }
      g.computeVertexNormals(); out.push(g);
    } return out;
  }
  let box = null, ico = null, block = null, pole = null; const shapes = () => { if (!box) { box = new THREE.BoxGeometry(1, 1, 1); ico = stones(); block = plain(); pole = new THREE.CylinderGeometry(0.06, 0.1, 1, 6); } };

  // the middle of the harbour's water: what a breakwater turns its back on
  function basin(site) { let x = 0, y = 0, n = 0; for (const p of site.pontoons || []) { x += p[1][0]; y += p[1][1]; n++; } if (!n) for (const l of site.piers) for (const p of l) { x += p[0]; y += p[1]; n++; } return n ? [x / n, y / n] : [0, 0]; }

  // The ground as it is drawn: flat triangles on a grid of eight metres (js/render3d.js), which where a slope runs out at its foot
  // lie above the slope itself. What is laid over the land (the headland's face, the quay's paving) keeps outside both: behind
  // them it stood there, and they showed as smooth grey patches. (b: the town's bounds, where that grid starts.)
  function ground(gy, b) {
    if (!b) return () => -99; const c = 8, x0 = b.x0 - 900, z0 = b.y0 - 900, m = new Map(), v = (i, j) => { const q = i * 65536 + j; let y = m.get(q); if (y === undefined) m.set(q, y = gy(x0 + i * c, z0 + j * c) - 0.07); return y; };
    return (x, z) => { const u = (x - x0) / c, w = (z - z0) / c, i = Math.floor(u), j = Math.floor(w), a = u - i, e = w - j; if (i < 0 || j < 0) return -99; return a + e <= 1 ? v(i, j) * (1 - a - e) + v(i + 1, j) * a + v(i, j + 1) * e : v(i + 1, j + 1) * (a + e - 1) + v(i, j + 1) * (1 - a) + v(i + 1, j) * (1 - e); };
  }

  // A street that climbs into the woods and ends there, a hundred metres from the last house, was a pale bar with a round end on the
  // hillside. Such an end is drawn no further than its last house: how much of each street is left out, from its beginning and from its
  // end. (Drawing only: the street itself stays in the plan, and nothing is built in its place.)
  function bare(tr) {
    const g = C.of(tr); if (!g || !g.site.net) return null; if (kept(g).bare) return kept(g).bare; const net = g.site.net, deg = net.nodes.map(() => 0); for (const e of net.edges) { deg[e.a]++; deg[e.b]++; }
    const homes = g.city.buildings.map(b => { let x = 0, z = 0; for (const p of b.poly) { x += p[0]; z += p[1]; } x /= b.poly.length; z /= b.poly.length; return [x, z, 32 + Math.max(...b.poly.map(p => Math.hypot(p[0] - x, p[1] - z)))]; }), lone = (x, z) => !homes.some(h => (h[0] - x) ** 2 + (h[1] - z) ** 2 < h[2] * h[2]) && !(tr.hash && (() => { let q = false; tr.hash.near(x, z, 60, () => { q = true; }); return q; })());
    return (kept(g).bare = net.edges.map(e => [0, 1].map(end => {
      if (e.lap || deg[end ? e.b : e.a] !== 1) return 0; const P = end ? e.pts.slice().reverse() : e.pts; let L = 0, all = 0, on = true; for (let k = 0; k < P.length - 1; k++) { const l = Math.hypot(P[k + 1][0] - P[k][0], P[k + 1][1] - P[k][1]); if (on && !lone(P[k][0], P[k][1])) on = false; if (on) L += l; all += l; } return L < 24 ? 0 : Math.min(L, all - 14);
    })));
  }
  const less = (P, c) => { if (!(c > 0)) return P; let k = 0; for (; k < P.length - 2; k++) { const l = Math.hypot(P[k + 1][0] - P[k][0], P[k + 1][1] - P[k][1]); if (c < l) break; c -= l; } const a = P[k], b = P[k + 1], l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, t = Math.min(0.9, c / l); return [[a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t], ...P.slice(k + 1)]; };
  const both = (P, c) => less(less(P, c[0]).slice().reverse(), c[1]).slice().reverse();
  // the streets as they are drawn, one by one and as their graph
  C.roads = tr => { const g = C.of(tr), c = bare(tr); return !g ? null : !c ? g.site.roads : g.site.roads.map((r, k) => (c[k] && (c[k][0] || c[k][1]) ? Object.assign({}, r, { pts: both(r.pts, c[k]) }) : r)); };
  C.net = tr => {
    const g = C.of(tr), c = bare(tr); if (!c) return null; const nodes = g.site.net.nodes.slice(), edges = g.site.net.edges.map((e, k) => { if (!c[k][0] && !c[k][1]) return e; const pts = both(e.pts, c[k]); if (c[k][0]) nodes[e.a] = Object.assign({}, nodes[e.a], { x: pts[0][0], y: pts[0][1] }); if (c[k][1]) nodes[e.b] = Object.assign({}, nodes[e.b], { x: pts[pts.length - 1][0], y: pts[pts.length - 1][1] }); return Object.assign({}, e, { pts }); }); return { nodes, edges };
  };

  // The quay. The ground does not stop at the shore line, it slopes down through it and is under water only four metres further
  // out: a wall on the line itself stood in it, with a strip of ground on its wrong side. So the quay's edge runs OFF metres outside
  // the line, taken out of the grid of distances in one piece and evened out, as a quay is built in straight lengths. From the water
  // up: a wall of dressed stone, black and green where the water stands, a coping of long pale stones, paving back to the ground
  // behind; iron bollards, rings and ladders where the lap is near. Where the land behind is steep there is no quay but the old wall
  // under heaped blocks. (u: the distance inland on a grid of S metres from X0, Z0. wall: coloured, plain: the old wall, pave.)
  // On Low the same edge and the same paving with half the steps along it, the wall one plain face and nothing standing on it: the old
  // wall on the line itself had the ground's eight metre triangles sticking out over the water beyond it, and through its flat paving,
  // as two rows of saw teeth (seen on Cap Sirenne, 2026-12-24). It goes on past steep land too, where High has its heaped blocks.
  C.quay = function* (tr, { u, nx, nz, S, X0, Z0, b, gy, wall, plain, pave, lite }) {
    const g = C.of(tr); if (!g || !F1.CityFloor) return false; shapes(); const site = g.site, OFF = 4.2, drawn = ground(gy, b), LF = F1.CityFloor.wallOf(tr), r = U.rng(6421 + (tr.def.seed || 1)), next = new Map(), into = new Set(), at = new Map(), W = nx + 1;
    // (the edge, cell by cell, each piece leading on to the next with the water on the same side)
    for (let j = 0; j < nz; j++) { if ((j & 15) === 15) yield 'quay line'; for (let i = 0; i < nx; i++) {
      const c = [[i, j], [i + 1, j], [i + 1, j + 1], [i, j + 1]], v = c.map(q => u[q[1] * W + q[0]] + OFF), e = [j * W * 2 + i * 2, j * W * 2 + (i + 1) * 2 + 1, (j + 1) * W * 2 + i * 2, j * W * 2 + i * 2 + 1]; if ((v[0] > 0) === (v[1] > 0) && (v[1] > 0) === (v[2] > 0) && (v[2] > 0) === (v[3] > 0)) continue;
      const out = [], back = []; for (let q = 0; q < 4; q++) { const w = (q + 1) % 4; if ((v[q] > 0) === (v[w] > 0)) continue; const t = v[q] / (v[q] - v[w]); at.set(e[q], [X0 + (c[q][0] + (c[w][0] - c[q][0]) * t) * S, Z0 + (c[q][1] + (c[w][1] - c[q][1]) * t) * S]); (v[q] > 0 ? out : back).push(q); }
      for (const a of out) { let q = back[0]; for (const w of back) if (((w - a + 4) % 4) < ((q - a + 4) % 4)) q = w; next.set(e[a], e[q]); into.add(e[q]); }
    } }
    const lines = [], seen = new Set(), walk = k => { const L = []; while (k !== undefined && !seen.has(k)) { seen.add(k); L.push(at.get(k)); k = next.get(k); } if (L.length > 5) lines.push([L, k !== undefined && at.get(k) === L[0]]); }; for (const k of next.keys()) if (!into.has(k)) walk(k); for (const k of next.keys()) if (!seen.has(k)) walk(k);
    const iron = kept(g).iron = lite ? null : [], RB = lite ? null : kept(g).rubble || (kept(g).rubble = { P: [], N: [], Q: [] }), tone = (y, k) => { const w = U.smooth((y - 0.3) / 0.75); return { r: k * (0.13 + 0.87 * w), g: k * (0.145 + 0.835 * w), b: k * (0.105 + 0.835 * w) }; }; C.nQuay = { quay: 0, rough: 0 };
    for (const [L, ring] of lines) {
      yield 'quay stones'; let P = [], left = 0; for (let k = 0; k + 1 < L.length + (ring ? 1 : 0); k++) { const a = L[k], c = L[(k + 1) % L.length], l = Math.hypot(c[0] - a[0], c[1] - a[1]); for (; left < l; left += 3) P.push([a[0] + (c[0] - a[0]) * left / l, a[1] + (c[1] - a[1]) * left / l]); left -= l; } const n = P.length; if (n < 6) continue; const I = ring ? k => (k + n) % n : k => U.clamp(k, 0, n - 1);
      const even = t => { for (let q = 0; q < t; q++) { const O = P; P = O.map((p, k) => { const a = O[I(k - 1)], c = O[I(k + 1)]; return ring || (k && k < n - 1) ? [p[0] * 0.5 + (a[0] + c[0]) * 0.25, p[1] * 0.5 + (a[1] + c[1]) * 0.25] : p; }); } };
      let D = []; const side = () => { let v = 0; D = P.map((p, k) => { const a = P[I(k - 1)], c = P[I(k + 1)], l = Math.hypot(c[0] - a[0], c[1] - a[1]) || 1; return [(c[1] - a[1]) / l, -(c[0] - a[0]) / l]; }); for (let k = 0; k < n; k += 5) v += site.inland(P[k][0] + D[k][0] * 3, P[k][1] + D[k][1] * 3) < site.inland(P[k][0] - D[k][0] * 3, P[k][1] - D[k][1] * 3) ? 1 : -1; if (v < 0) for (const d of D) { d[0] = -d[0]; d[1] = -d[1]; } return v < 0; };
      even(16);
      side();
      for (let q = 0; q < 2; q++) {
        P = P.map((p, k) => {
          const v = site.inland(p[0], p[1]), m = v > 0.7 - OFF ? v - 0.7 + OFF : v < -OFF - 1.4 ? v + OFF + 1.4 : 0;
          return m ? [p[0] + D[k][0] * m, p[1] + D[k][1] * m] : p;
        });
        even(3);
      }
      // (close by the lap the ground keeps the road's height, and its triangles reached a metre or two past the edge for a few metres of
      // Vieux Mole: let out there, and only there)
      side();
      for (let q = 0; q < 2; q++) {
        const need = P.map((p, k) => {
          if (site.rock && rockOff(site.rock, p[0], p[1]) < site.rock.w * 1.02) return 0;
          let far = 0;
          for (let e = 0.3; e <= 2.4; e += 0.3) if (drawn(p[0] + D[k][0] * e, p[1] + D[k][1] * e) > 0.12) far = e + 0.25;
          return far;
        });
        if (!need.some(v => v > 0)) break;
        P = P.map((p, k) => {
          let m = 0;
          for (let e = -4; e <= 4; e++) m = Math.max(m, need[I(k + e)] * (1 - Math.max(0, Math.abs(e) - 1) * 0.3));
          return m > 0 ? [p[0] + D[k][0] * m, p[1] + D[k][1] * m] : p;
        });
      }
      const flip = side();
      const In = (k, d) => [P[k][0] - D[k][0] * d, P[k][1] - D[k][1] * d], steep = P.map((p, k) => { const q = In(k, 18); return (!lite && Math.max(0, site.H(q[0], q[1])) > 10) || (site.rock && rockOff(site.rock, p[0], p[1]) < site.rock.w * 1.02) ? 1 : 0; }), rough = steep.map((v, k) => { let m = 0; for (let e = -4; e <= 4; e++) m += steep[I(k + e)]; return m > 4; }), near = P.map(p => { let d = 1e9; tr.hash.near(p[0], p[1], 170, i => { d = Math.min(d, (p[0] - tr.x[i]) ** 2 + (p[1] - tr.y[i]) ** 2); }); return Math.sqrt(d); });
      let Y = P.map((p, k) => { const q = In(k, OFF + 3.5); return U.clamp(gy(q[0], q[1]), 1.9, 3); }); for (let t = 0; t < 14; t++) { const O = Y; Y = O.map((y, k) => y * 0.5 + (O[I(k - 1)] + O[I(k + 1)]) * 0.25); }
      // (where quay and old wall meet, the step between the two closed by a cross wall)
      const shut = (i, o) => { const p = P[i], [dx, dz] = D[i], v = [plain.v(p[0], -3, p[1], -dz, 0, dx, 0, 0), plain.v(p[0], Y[i], p[1], -dz, 0, dx, 0, 2)]; for (const t of [[o[0], v[0], v[1]], [o[0], v[1], o[1]], [o[0], v[1], v[0]], [o[0], o[1], v[1]]]) plain.t(...t); };
      const ROW = [-3, 0.1, 0.55, 1.05], PV = lite ? [0, 2.4, 4.4, 6.4, 8.6, 10.7, 10.8] : [0.64, 2.4, 4.4, 6.4, 8.6, 10.7, 10.8], end = n + (ring ? 1 : 0); let A = null, s = 0, tick = 0, was = 0;
      for (let k = 0; k < end; k = lite && k < end - 1 ? Math.min(k + 2, end - 1) : k + 1) {
        if ((k & 63) === (lite ? 62 : 63)) yield 'quay stones'; const i = I(k % n), p = P[i], [dx, dz] = D[i], y = Y[i], i0 = was; if (k) s += Math.hypot(p[0] - P[i0][0], p[1] - P[i0][1]); was = i; const us = s / 3;
        if (rough[i]) {
          const q = In(i, OFF), h = Math.max(1.8, gy(q[0], q[1])),
            v = [plain.v(q[0], -3, q[1], dx, 0, dz, us, 0), plain.v(q[0], h, q[1], dx, 0, dz, us, (h + 3) / 3)];
          if (A && A.rough) {
            const [a, c] = A.rough;
            for (const t of [[a, v[0], v[1]], [a, v[1], c], [a, v[1], v[0]], [a, c, v[1]]]) plain.t(...t);
          } else if (A) shut(i0, v);
          // (Low: a low foot along the quay's line, just over the ground that reaches out there: at the headland's ends the rock does not
          // hide it)
          let led = null;
          if (lite) {
            let t = -0.4;
            for (let e = -4; e <= 4; e += 2) for (let o = -0.6; o <= OFF; o += 0.6) {
              const c = In(I(k + e), o);
              t = Math.max(t, drawn(c[0], c[1]) + 0.12);
            }
            t = Math.min(t, h);
            // (of the face's own stone, its line and height uneven, dark where the water wets it, and rising to the face behind: smooth and
            // in the quay's concrete it lay round the rock as a yellow ledge)
            const e = m => {
              const v = Math.sin((i + 1) * m) * 43758.5453;
              return v - Math.floor(v);
            },
              out = 1.1 * e(12.9898), v = 0.17 + 0.13 * e(78.233), y1 = t + 0.45 * e(39.425),
              y2 = Math.max(y1, Math.min(t + 0.6 + 1.5 * e(94.673), h + 0.4)), o = In(i, -out), z = [v * 0.72, v * 0.6, v * 0.44];
            // (it faces the sky and so takes the full sun: in the lighter stones' grey it was a pale slab)
            led = [[o[0], -3, o[1], [0.03, 0.03, 0.026]], [o[0], y1, o[1], z.map(c => c * 0.3)], [q[0], y2, q[1], z]];
            if (A && A.led) {
              const F = kept(g).foot || (kept(g).foot = { P: [], N: [], Q: [] });
              for (const e of [0, 1]) {
                const a0 = A.led[e], a1 = A.led[e + 1], b0 = led[e], b1 = led[e + 1];
                for (const T of flip ? [[a0, b0, a1], [b0, b1, a1]] : [[a0, a1, b0], [b0, a1, b1]]) {
                  const [a, b, c] = T, u = [0, 1, 2].map(k => b[k] - a[k]), w = [0, 1, 2].map(k => c[k] - a[k]),
                    m = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]], l = Math.hypot(...m) || 1;
                  for (const p of T) {
                    F.P.push(p[0], p[1], p[2]);
                    F.N.push(m[0] / l, m[1] / l, m[2] / l);
                    F.Q.push(...p[3]);
                  }
                }
              }
            }
          }
          A = { rough: v, led };
          C.nQuay.rough += 3;
          if (!lite && near[i] < 170 && !(site.rock && rockOff(site.rock, p[0], p[1]) < site.rock.w * 1.02)) for (const [o, h1, sz] of [[0.4, -0.1, 1.25], [2.6, 0.75, 1.05]]) for (let e = 0; e < 2; e++) { const c = In(i, o + (r() - 0.5) * 1.2), t = (e - 0.5) * 1.5 + (r() - 0.5) * 0.8, z = sz * (0.7 + 0.6 * r() * r()), v = 0.17 + 0.16 * r(); stone(RB.P, RB.N, RB.Q, Math.floor(r() * 6), c[0] - dz * t, h1 + 0.4 * (r() - 0.5), c[1] + dx * t, z, r, [v, v * 0.95, v * 0.86], Y0 => 0.32 + 0.68 * U.smooth((Y0 - h1 + 0.5 * z) / (1.1 * z))); }
          continue;
        }
        if (A && A.rough) shut(i, A.rough); C.nQuay.quay += 3; const w = [], c = [], g1 = [], k0 = 0.6 + 0.05 * Math.sin(s * 0.7) * Math.sin(s * 0.19), cv = (o, h, a, b1, v) => { const q = In(i, o); c.push(wall.v(q[0], h, q[1], dx * a, b1, dz * a, us, v, { r: 0.5, g: 0.485, b: 0.455 })); };
        if (lite) w.push(plain.v(p[0], -3, p[1], dx, 0, dz, us, 0), plain.v(p[0], y, p[1], dx, 0, dz, us, (y + 3) / 3)); else { for (const h of ROW) w.push(wall.v(p[0], h, p[1], dx, 0, dz, us, (h + 3) / 3, tone(h, k0))); w.push(wall.v(p[0], y - 0.24, p[1], dx, 0, dz, us, (y + 2.76) / 3, tone(y, k0)));
        cv(0, y - 0.24, 0.3, -0.95, 0.02); cv(-0.14, y - 0.24, 0.3, -0.95, 0.03); cv(-0.14, y - 0.24, 1, 0, 0.035); cv(-0.14, y + 0.02, 1, 0.1, 0.075); cv(-0.1, y + 0.06, 0.1, 1, 0.08); cv(0.72, y, 0, 1, 0.155); }
        for (let q = 0; q < PV.length; q++) { const f = In(i, PV[q]), d = drawn(f[0], f[1]); let h = q ? Math.max(y, d + 0.12) : y; if (q === PV.length - 2) h = Math.min(h, d + 0.17); if (q === PV.length - 1) h = Math.min(h, d - 0.25); if (LF(f[0], f[1]) < 0.35) h = Math.min(h, d - 0.6); g1.push(pave.v(f[0], h, f[1], 0, 1, 0, f[0] / 4.8, f[1] / 4.8)); }
        if (A && A.w) { const F2 = (B, a0, b0) => { if (flip) { B.t(a0[0], b0[0], a0[1]); B.t(b0[0], b0[1], a0[1]); } else { B.t(a0[0], a0[1], b0[0]); B.t(b0[0], a0[1], b0[1]); } }; for (let q = 0; q < w.length - 1; q++) F2(lite ? plain : wall, [A.w[q], A.w[q + 1]], [w[q], w[q + 1]]); if (!lite) for (const q of [0, 2, 3, 4]) F2(wall, [A.c[q], A.c[q + 1]], [c[q], c[q + 1]]); for (let q = 0; q < PV.length - 1; q++) F2(pave, [A.g[q], A.g[q + 1]], [g1[q], g1[q + 1]]); }
        A = { w, c, g: g1 };
        if (iron && near[i] < 170) { tick++; const ry = Math.atan2(dx, dz); if (tick % 4 === 1) { const q = In(i, 0.5); iron.push([0, q[0], y + 0.06, q[1], ry]); } if (tick % 6 === 0) iron.push([1, p[0] + dx * 0.07, y - 0.72, p[1] + dz * 0.07, ry]); if (tick % 17 === 9) iron.push([2, p[0] + dx * 0.16, y, p[1] + dz * 0.16, ry]); }
      }
    }
    return true;
  };
  // (what is iron on it, into the coloured batch: bollards with a wide head, rings hanging from the wall, ladders)
  function quayIron(g, rock, mat) {
    const L = kept(g).iron; if (!L) return; kept(g).iron = null; const ring = new THREE.TorusGeometry(0.17, 0.028, 3, 7), rust = rgb('#4a3427'), black = rgb('#1b1d1f');
    for (const [k, x, y, z, a] of L) {
      if (k === 0) { rock.add(pole, mat(x, y + 0.24, z, a, 2, 0.48, 2), black); rock.add(pole, mat(x, y + 0.5, z, a, 3.1, 0.14, 3.1), black); }
      else if (k === 1) rock.add(ring, mat(x, y, z, a, 1, 1, 1), rust);
      else { for (const e of [-0.22, 0.22]) rock.add(box, mat(x + Math.cos(a) * e, y - 1.05, z - Math.sin(a) * e, a, 0.05, 2.7, 0.05), rust); for (let q = 0; q < 7; q++) rock.add(box, mat(x, y - 0.1 - q * 0.33, z, a, 0.44, 0.035, 0.035), rust); }
    }
  }

  // dk: the plain concrete batch, rock: the coloured one
  C.piers = (tr, dk, rock, mat, lite) => {
    const g = C.of(tr); if (!g) return false; shapes(); const site = g.site, r = U.rng(6113 + (tr.def.seed || 1)), w = site.pierW, mid = basin(site), TOP = 2.6;
    // (A mole's first point lies on the shore, and where the lap runs along it that was inside the circuit's wall: on Cap Sirenne its kerb
    // reached 1.5 m out on the run-off. It is taken back along its own line until all of its width is behind the wall)
    const LF = F1.CityFloor.wallOf(tr), back = pl => {
      let p = pl;
      for (let t = 0; t < 40; t++) {
        const a = p[0], c = p[1], l = Math.hypot(c[0] - a[0], c[1] - a[1]);
        if (l < 3) break;
        const x = (c[0] - a[0]) / l, z = (c[1] - a[1]) / l;
        let m = 60;
        for (const e of [-w * 0.3, 0])
          for (const o of [-0.55 * w, 0, 0.55 * w]) m = Math.min(m, LF(a[0] + x * e - z * o, a[1] + z * e + x * o));
        if (m > 0.2) break;
        p = [[a[0] + x, a[1] + z], ...p.slice(1)];
      }
      return p;
    };
    for (const pl0 of site.piers) {
      const pl = back(pl0);
      // (High: one body along the whole line, mitred where it bends: made of a box a stretch, its walls stood apart at every corner)
      const kn = pl.length - 1, sd = lite ? 0 : pl.slice(0, kn).reduce((v, a, k) => { const c = pl[k + 1]; return v + (mid[0] - (a[0] + c[0]) / 2) * (a[1] - c[1]) + (mid[1] - (a[1] + c[1]) / 2) * (c[0] - a[0]); }, 0) > 0 ? -1 : 1;
      const nor = lite ? null : pl.slice(0, kn).map((a, k) => { const c = pl[k + 1], l = Math.hypot(c[0] - a[0], c[1] - a[1]) || 1; return [-(c[1] - a[1]) / l * sd, (c[0] - a[0]) / l * sd, (c[0] - a[0]) / l, (c[1] - a[1]) / l]; });
      const knee = (k, o) => { const a = nor[Math.max(0, k - 1)], c = nor[Math.min(kn - 1, k)], q = o / Math.max(0.35, 1 + a[0] * c[0] + a[1] * c[1]), e = k === 0 ? -w * 0.25 : k === kn ? w * 0.25 : 0; return [pl[k][0] + (a[0] + c[0]) * q + a[2] * e, pl[k][1] + (a[1] + c[1]) * q + a[3] * e]; };
      const lie = (k, f, o) => { const a = knee(k, o), c = knee(k + 1, o); return [a[0] + (c[0] - a[0]) * f, a[1] + (c[1] - a[1]) * f]; };
      const bar = (k, f0, f1, o0, o1, y0, y1, c, ends, flat) => {
        const A = lie(k, f0, o0), B2 = lie(k, f1, o0), C2 = lie(k, f1, o1), D2 = lie(k, f0, o1), P = [], N = [], m = [(A[0] + C2[0]) / 2, (A[1] + C2[1]) / 2], up = (p, q, s, t) => { const e = (q[0] - p[0]) * (s[1] - p[1]) - (q[1] - p[1]) * (s[0] - p[0]) > 0 ? [p, s, q, p, t, s] : [p, q, s, p, s, t]; for (const v of e) { P.push(v[0], y1, v[1]); N.push(0, 1, 0); } };
        up(A, B2, C2, D2); if (!flat) for (const [p, q] of ends ? [[A, B2], [B2, C2], [C2, D2], [D2, A]] : [[A, B2], [C2, D2]]) { let nx = -(q[1] - p[1]), nz = q[0] - p[0]; const l = Math.hypot(nx, nz) || 1, s = nx * ((p[0] + q[0]) / 2 - m[0]) + nz * ((p[1] + q[1]) / 2 - m[1]) > 0; nx /= s ? l : -l; nz /= s ? l : -l; for (const [v, y] of s ? [[p, y0], [q, y0], [q, y1], [p, y0], [q, y1], [p, y1]] : [[p, y0], [q, y1], [q, y0], [p, y0], [p, y1], [q, y1]]) { P.push(v[0], y, v[1]); N.push(nx, 0, nz); } }
        const g2 = new THREE.BufferGeometry(); g2.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g2.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3)); rock.add(g2, null, c);
      };
      let left = 0; for (let k = 0; k < pl.length - 1; k++) {
        const a = pl[k], c = pl[k + 1], l = Math.hypot(c[0] - a[0], c[1] - a[1]); if (l < 0.5) continue; const ux = (c[0] - a[0]) / l, uz = (c[1] - a[1]) / l, ry = -Math.atan2(uz, ux), mx = (a[0] + c[0]) / 2, mz = (a[1] + c[1]) / 2, out = lite ? ((mid[0] - mx) * -uz + (mid[1] - mz) * ux > 0 ? -1 : 1) : sd;
        const at = (t, o) => [a[0] + ux * t - uz * out * o, a[1] + uz * t + ux * out * o];
        if (!lite) {
          const e = k === 0 || k === kn - 1, G = (v, d = 1) => new THREE.Color(v, v * 0.965, v * (0.965 - 0.055 * d));
          bar(k, 0, 1, -w / 2, w / 2, -6, TOP + 0.02, G(0.075), e);
          // (the walk: two rows of slabs, their joints the body's dark stone, and a kerb along the harbour's side)
          const n = Math.max(1, Math.round(l / 3.4)), j = 0.035 / Math.max(1, l), kb = -w / 2 + 0.5, pw = w / 2 - 0.66, cut = kb + (pw - kb) * 0.5; for (const [q0, q1, sh] of [[kb, cut - 0.035, 0], [cut + 0.035, pw, 0.5]]) for (let q = 0; q <= n; q++) { const f0 = U.clamp((q - sh) / n, 0, 1), f1 = U.clamp((q + 1 - sh) / n, 0, 1); if (f1 - f0 < 1e-4) continue; bar(k, f0 + j, f1 - j, q0, q1, 0, TOP + 0.05, G(0.125 + r() * 0.03), false, true); }
          bar(k, 0, 1, -w / 2 - 0.03, kb, TOP - 0.06, TOP + 0.24, G(0.15), e);
          // (its face to the harbour in courses of grey stone, the lowest wet)
          for (let y = 0; y < 3; y++) bar(k, 0, 1, -w / 2 - 0.14 + y * 0.025, -w / 2 + 0.06, y * 0.86 + 0.01, y * 0.86 + 0.83, G(y ? 0.115 + y * 0.012 : 0.06), e);
          // (the wall that keeps the sea off it, and its coping)
          bar(k, 0, 1, w / 2 - 0.65, w / 2 + 0.02, -1, TOP + 1.2, G(0.115), e);
          // (cast in lengths of five or six metres, no two quite of one grey, an open joint between them; the coping's stones half as long)
          { const m = Math.max(1, Math.round(l / 5.5)), jj = 0.02 / l; for (let q = 0; q < m; q++) bar(k, q / m + jj, (q + 1) / m - jj, w / 2 - 0.68, w / 2 + 0.05, -1, TOP + 1.17, G(0.15 + r() * 0.03, 0.8 + r()), true); for (let q = 0; q < m * 2; q++) bar(k, q / m / 2 + jj * 0.6, (q + 1) / m / 2 - jj * 0.6, w / 2 - 0.76, w / 2 + 0.12, TOP + 1.19, TOP + 1.33, G(0.19 + r() * 0.035), true); }
          for (let t = 5; t < l - 2; t += 13) { const p = at(t, -w / 2 + 0.95); rock.add(pole, mat(p[0], TOP + 0.3, p[1], 0, 2.1, 0.5, 2.1), rgb('#1d1f20')); rock.add(pole, mat(p[0], TOP + 0.58, p[1], 0, 3.2, 0.13, 3.2), rgb('#1d1f20')); }
        } else {
        rock.add(box, mat(mx, (TOP - 6.05) / 2, mz, ry, l + w * 0.5, TOP + 5.95, w), new THREE.Color(0.115, 0.111, 0.102)); // (the same grey stone as above Low: in the town's concrete it was yellow)
        // (the walk: slabs of pale stone, and a kerb along the harbour's side)
        const n = Math.max(1, Math.round(l / (lite ? 40 : 7))); for (let q = 0; q < n; q++) { const p = at((q + 0.5) * l / n, -0.3), v = 0.1 + r() * 0.075; rock.add(box, mat(p[0], TOP + 0.02, p[1], ry, l / n - (lite ? 0 : 0.07) + (q === 0 || q === n - 1 ? w * 0.12 : 0), 0.14, w - 1.5), new THREE.Color(v, v * 0.96, v * 0.89)); }
        { const p = at(l / 2, -w / 2 + 0.25); rock.add(box, mat(p[0], TOP + 0.12, p[1], ry, l + 0.5, 0.36, 0.5), new THREE.Color(0.15, 0.145, 0.134)); }
        // (its face to the harbour in courses of grey stone, and iron bollards along the edge)
        if (!lite) { for (let y = 0; y < 3; y++) { const p = at(l / 2, -w / 2 - 0.06 + y * 0.02), v = 0.115 + y * 0.014; rock.add(box, mat(p[0], y * 0.86 + 0.42, p[1], ry, l + w * 0.4, 0.82, 0.24), new THREE.Color(v, v * 0.97, v * 0.9)); } for (let t = 5; t < l - 2; t += 13) { const p = at(t, -w / 2 + 0.85); rock.add(pole, mat(p[0], TOP + 0.38, p[1], 0, 3.2, 0.62, 3.2), rgb('#1d1f20')); rock.add(box, mat(p[0], TOP + 0.7, p[1], ry, 0.62, 0.12, 0.34), rgb('#1d1f20')); } }
        // (the wall that keeps the sea off it, and its coping)
        { const p = at(l / 2, w / 2 - 0.4); rock.add(box, mat(p[0], TOP + 0.6, p[1], ry, l + 0.7, 1.2, 0.5), new THREE.Color(0.15, 0.145, 0.134)); rock.add(box, mat(p[0], TOP + 1.24, p[1], ry, l + 0.8, 0.12, 0.7), new THREE.Color(0.2, 0.194, 0.18)); }
        }
        // (rubble, thrown down outside and nowhere else. On Low plain blocks in two rows, the lower half in the water, dark at its line)
        if (lite) { for (const [o, y, s, st, v0] of [[2.5, 0.05, 1.3, 2.9, 0.075], [0.9, 1.05, 1.15, 2.9, 0.13]]) for (let t = r() * st; t < l; t += st * (0.75 + r() * 0.5)) { const p = at(t, w / 2 + o + (r() - 0.5) * 0.7), q = s * (0.8 + 0.5 * r()), v = v0 * (0.8 + 0.5 * r()); rock.add(block[Math.floor(r() * 4)], mat(p[0], y + (r() - 0.5) * 0.4, p[1], r() * 6.28, q, q, q, (r() - 0.5) * 0.9, (r() - 0.5) * 0.9), new THREE.Color(v, v * 0.96, v * 0.88)); } continue; }
        // Quarried blocks heaped against the wall from two metres under water to a metre below its coping, in rows that lie on each
        // other like tiles, the largest at the foot. Behind them a slope of dark rock: where two blocks leave a gap one looks at
        // that, and not through to the water. (Own mesh, in the headland's stone: drawRock.)
        const RB = kept(g).rubble || (kept(g).rubble = { P: [], N: [], Q: [] }), q0 = 0.022, e0 = k ? 0 : -w * 0.3, e1 = l, S0 = [at(e0, w / 2 - 0.1), at(e1, w / 2 - 0.1), at(e1, w / 2 + 5.6), at(e0, w / 2 + 5.6)], sy = [2.1, 2.1, -1.9, -1.9], sn = [-uz * out * 0.58, 0.81, ux * out * 0.58]; for (const e of out > 0 ? [0, 2, 1, 0, 3, 2] : [0, 1, 2, 0, 2, 3]) { RB.P.push(S0[e][0], sy[e], S0[e][1]); RB.N.push(...sn); RB.Q.push(q0, q0, q0); }
        // (and round the mole's head, to the harbour's side of it)
        const head = k === pl.length - 2 ? 2.5 : 0, turn = (R, f) => at(l + R * Math.sin(f), R * Math.cos(f)), N = 6; for (let q = 0; q < (head ? N : 0); q++) { const f0 = head * q / N, f1 = head * (q + 1) / N, c = [turn(w / 2 - 0.1, f0), turn(w / 2 - 0.1, f1), turn(w / 2 + 5.6, f1), turn(w / 2 + 5.6, f0)], m = turn(1, (f0 + f1) / 2), z = at(l, 0); for (const e of out > 0 ? [0, 2, 1, 0, 3, 2] : [0, 1, 2, 0, 2, 3]) { RB.P.push(c[e][0], sy[e], c[e][1]); RB.N.push((m[0] - z[0]) * 0.58, 0.81, (m[1] - z[1]) * 0.58); RB.Q.push(q0, q0, q0); } }
        for (const [o, y, s, st] of [[4.3, -0.62, 1.25, 1.9], [3.0, 0.22, 1.15, 1.7], [1.75, 1.0, 1.0, 1.5], [0.55, 1.72, 0.82, 1.3]]) for (let t = e0 + r() * st, R = w / 2 + o; t < e1 + head * R; t += st * (0.7 + r() * 0.55)) { const j = (r() - 0.5) * 0.9, p = t < e1 ? at(t, R + j) : turn(R + j, (t - e1) / R), q = s * (0.68 + 0.62 * r() * r() + 0.2 * r()), v = 0.17 + r() * 0.17, h = r(); stone(RB.P, RB.N, RB.Q, Math.floor(r() * 6), p[0], y + (r() - 0.45) * 0.5, p[1], q, r, [v, v * (0.95 - 0.03 * h), v * (0.88 - 0.09 * h)], Y => 0.3 + 0.7 * U.smooth((Y - y + 0.55 * q) / (1.15 * q)), t < e1 ? [uz * out, -ux * out] : null); }
        for (; left < l; left += 24) { const p = at(left, w / 2 - 1.5); rock.add(pole, mat(p[0], TOP + 2.3, p[1], 0, 1, 4.6, 1), rgb('#2e3a3a')); rock.add(box, mat(p[0], TOP + 4.7, p[1], ry, 0.34, 0.42, 0.34), rgb('#e9e4d6')); } left -= l;
      }
      // (a light at the head: a small round tower, white below and green or red above)
      if (!lite) {
        const e = pl[pl.length - 1], f = pl[pl.length - 2], l = Math.hypot(e[0] - f[0], e[1] - f[1]) || 1, x = e[0] - (e[0] - f[0]) / l,
          z = e[1] - (e[1] - f[1]) / l, c = pl0 === site.piers[0] ? '#1f7a4c' : '#b3282d';
        rock.add(pole, mat(x, TOP + 2.4, z, 0, 14, 4.8, 14), rgb('#efece4'));
        rock.add(pole, mat(x, TOP + 5.6, z, 0, 9, 1.6, 9), rgb(c));
        rock.add(box, mat(x, TOP + 4.85, z, 0.4, 2.5, 0.16, 2.5), rgb('#efece4'));
      }
    }
    return true;
  };

  // The marina's pontoons and the fingers between the boats: grey weathered planks a metre and a quarter wide with a dark gap
  // between them, a beam along either edge, bollards. (On Low and below a plank as long as the pontoon.)
  C.decks = (tr, rock, mat, lite) => {
    const g = C.of(tr); if (!g) return false; shapes(); quayIron(g, rock, mat); const r = U.rng(6221 + (tr.def.seed || 1));
    for (const [list, w, y0, y1] of [[g.site.pontoons || [], 2.6, 0.2, 0.75], [g.site.fingers || [], 1.1, 0.25, 0.65]]) for (const [a, c] of list) {
      const l = Math.hypot(c[0] - a[0], c[1] - a[1]); if (l < 1) continue; const ux = (c[0] - a[0]) / l, uz = (c[1] - a[1]) / l, ry = -Math.atan2(uz, ux), wide = w > 2, L = l + w * 0.5, at = (t, o) => [a[0] + ux * t - uz * o, a[1] + uz * t + ux * o];
      const wood = v => new THREE.Color(v, v * 0.93, v * 0.83), st = lite ? L : wide ? 1.25 : 5, n = Math.max(1, Math.round(L / st));
      { const p = at(l / 2, 0); rock.add(box, mat(p[0], (y0 + y1) / 2 - 0.05, p[1], ry, L, y1 - y0 - 0.1, w - 0.1), wood(0.05)); }
      for (let q = 0; q < n; q++) { const p = at(-w * 0.25 + (q + 0.5) * L / n, 0), v = 0.12 + 0.055 * r(); rock.add(box, mat(p[0], y1 - 0.04, p[1], ry, L / n - (lite ? 0 : 0.07), 0.08, w - (wide ? 0.36 : 0.06)), wood(v)); }
      if (lite || !wide) continue; for (const sd of [-1, 1]) { const p = at(l / 2, sd * (w / 2 - 0.08)); rock.add(box, mat(p[0], y1 - 0.06, p[1], ry, L, 0.26, 0.2), wood(0.085)); for (let t = 4 + sd; t < l; t += 11) { const b = at(t, sd * (w / 2 - 0.34)); rock.add(pole, mat(b[0], y1 + 0.2, b[1], 0, 1.9, 0.4, 1.9), rgb('#1d1f20')); } }
    }
    return true;
  };

  // how far a point is from the rock's spine
  const rockOff = (k, x, y) => { const vx = k.b[0] - k.a[0], vy = k.b[1] - k.a[1], t = U.clamp(((x - k.a[0]) * vx + (y - k.a[1]) * vy) / (vx * vx + vy * vy), 0, 1); return Math.hypot(x - k.a[0] - vx * t, y - k.a[1] - vy * t); };

  // may something low stand here: how far beyond the lap's wall, and clear of every house and street
  function room(tr, g, gap) {
    const site = g.site, cell = 24, H = new Map(), S = new Map(), key = (i, j) => i + ',' + j, put = (M, x, y, v) => { const k = key(Math.floor(x / cell), Math.floor(y / cell)); if (!M.has(k)) M.set(k, []); M.get(k).push(v); };
    for (const b of g.city.buildings) { const x0 = Math.min(...b.poly.map(p => p[0])) - 1, x1 = Math.max(...b.poly.map(p => p[0])) + 1, y0 = Math.min(...b.poly.map(p => p[1])) - 1, y1 = Math.max(...b.poly.map(p => p[1])) + 1; for (let i = Math.floor(x0 / cell); i <= Math.floor(x1 / cell); i++) for (let j = Math.floor(y0 / cell); j <= Math.floor(y1 / cell); j++) { const k = key(i, j); if (!H.has(k)) H.set(k, []); H.get(k).push(b.poly); } }
    for (const rd of site.roads) for (let k = 0; k < rd.pts.length - 1; k++) { const a = rd.pts[k], c = rd.pts[k + 1], l = Math.hypot(c[0] - a[0], c[1] - a[1]); for (let t = 0; t <= l; t += 4) put(S, a[0] + (c[0] - a[0]) * t / (l || 1), a[1] + (c[1] - a[1]) * t / (l || 1), [a[0] + (c[0] - a[0]) * t / (l || 1), a[1] + (c[1] - a[1]) * t / (l || 1), rd.w / 2 + 2.2]); }
    const inPoly = (p, x, y) => { let s = false; for (let i = 0, j = p.length - 1; i < p.length; j = i++) { const a = p[i], b = p[j]; if ((a[1] > y) !== (b[1] > y) && x < (b[0] - a[0]) * (y - a[1]) / (b[1] - a[1]) + a[0]) s = !s; } return s; };
    return (x, y) => {
      if (gap(x, y) < 3.4 || site.inland(x, y) < 8) return false; const i = Math.floor(x / cell), j = Math.floor(y / cell);
      for (let p = -1; p <= 1; p++) for (let q = -1; q <= 1; q++) for (const s of S.get(key(i + p, j + q)) || []) if ((x - s[0]) ** 2 + (y - s[1]) ** 2 < s[2] * s[2]) return false;
      for (const h of H.get(key(i, j)) || []) for (const [dx, dy] of [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]]) if (inPoly(h, x + dx, y + dy)) return false;
      return true;
    };
  }

  // The hill in terraces: along the contour every five and a half metres of height, within ninety metres of the lap and on
  // ground too steep to build on, a dressed wall a man high with a planted ledge behind it, as every steep Riviera slope is
  // held. Stairs climb it here and there. (wl, cap: the retaining walls' own geometry; hedge: the coloured boxes.)
  C.slopes = function* (tr, wl, cap, hedge, mat, gy, b) {
    const g = C.of(tr); if (!g || !F1.CityFloor) return; shapes(); const site = g.site, gap = F1.CityFloor.wallOf(tr), ok = room(tr, g, gap), r = U.rng(7121 + (tr.def.seed || 1)), S = 4, STEP = 5.5, WH = 1.55, FAR = 90;
    const near = new Set(), N = tr.N; for (let i = 0; i < N; i += 3) { const a = Math.round(tr.x[i] / S), b = Math.round(tr.y[i] / S), q = Math.ceil(FAR / S); for (let u = -q; u <= q; u += 1) for (let v = -q; v <= q; v += 1) if (u * u + v * v < q * q) near.add((a + u) * 65536 + (b + v)); }
    yield 'terraces';
    const hc = new Map(), h = (a, b) => { const k = a * 65536 + b; let v = hc.get(k); if (v === undefined) { v = gy(a * S, b * S); hc.set(k, v); } return v; };
    let n = 0, made = 0; const greens = ['#55703a', '#48642f', '#5f7844', '#6b7f4c', '#3f5a30'], bloom = ['#b84a6e', '#d9c9cf', '#c25a86'];
    for (const k of near) {
      if ((++n & 1023) === 0) yield 'terraces'; const b = ((k + 32768) % 65536 + 65536) % 65536 - 32768, a = Math.round((k - b) / 65536);
      // (the hill's own height first, which costs next to nothing: the finished ground is asked only where a wall may stand)
      { const q = [site.H(a * S, b * S), site.H(a * S + S, b * S), site.H(a * S + S, b * S + S), site.H(a * S, b * S + S)], l0 = Math.min(...q), h0 = Math.max(...q); if (h0 - l0 < 0.8 || Math.ceil((l0 - 2.6) / STEP) * STEP + 1 > h0 + 1.6 || !ok((a + 0.5) * S, (b + 0.5) * S)) continue; }
      const z = [h(a, b), h(a + 1, b), h(a + 1, b + 1), h(a, b + 1)], lo = Math.min(...z), hi = Math.max(...z), lv = Math.ceil((lo - 1) / STEP) * STEP + 1; if (lv >= hi || lv < 5 || hi - lo > 6.5) continue;
      const cx = (a + 0.5) * S, cy = (b + 0.5) * S, gx = (z[1] + z[2] - z[0] - z[3]) / (2 * S), gz = (z[2] + z[3] - z[0] - z[1]) / (2 * S), sl = Math.hypot(gx, gz); if (sl < 0.3) continue;
      const P = [[a, b], [a + 1, b], [a + 1, b + 1], [a, b + 1]], e = []; for (let q = 0; q < 4; q++) { const z0 = z[q], z1 = z[(q + 1) % 4]; if ((z0 < lv) === (z1 < lv)) continue; const t = (lv - z0) / (z1 - z0), p = P[q], o = P[(q + 1) % 4]; e.push([(p[0] + (o[0] - p[0]) * t) * S, (p[1] + (o[1] - p[1]) * t) * S]); } if (e.length !== 2) continue;
      let [A, B] = e; const dx = -gx / sl, dz = -gz / sl; if (-(B[1] - A[1]) * dx + (B[0] - A[0]) * dz < 0) [A, B] = [B, A]; const l = Math.hypot(B[0] - A[0], B[1] - A[1]); if (l < 0.4) continue; const u0 = (A[0] * -dz + A[1] * dx) / 3, u1 = u0 + l / 3, back = Math.min(5.5, WH / sl + 0.5);
      // (its corners must have room as well as its middle: at a hairpin's lower leg a ledge reached 2.5 m out over the barrier and the
      // road)
      if (![A, B, [A[0] - dx * back, A[1] - dz * back], [B[0] - dx * back, B[1] - dz * back]].every(p => ok(p[0], p[1]))) continue;
      const y0 = lv - 0.7, y1 = lv + WH, w = [wl.v(A[0], y0, A[1], dx, 0, dz, u0, 0), wl.v(B[0], y0, B[1], dx, 0, dz, u1, 0), wl.v(B[0], y1, B[1], dx, 0, dz, u1, (WH + 0.7) / 3), wl.v(A[0], y1, A[1], dx, 0, dz, u0, (WH + 0.7) / 3)]; wl.t(w[0], w[1], w[2]); wl.t(w[0], w[2], w[3]);
      const c = [cap.v(A[0] + dx * 0.1, y1, A[1] + dz * 0.1, 0, 1, 0, u0 * 2, 0), cap.v(B[0] + dx * 0.1, y1, B[1] + dz * 0.1, 0, 1, 0, u1 * 2, 0), cap.v(B[0] - dx * back, y1 - 0.02, B[1] - dz * back, 0, 1, 0, u1 * 2, back / 1.5), cap.v(A[0] - dx * back, y1 - 0.02, A[1] - dz * back, 0, 1, 0, u0 * 2, back / 1.5)]; cap.t(c[0], c[1], c[2]); cap.t(c[0], c[2], c[3]);
      made += l; const f = F1.TrackGen2.noise.fbm(cx / 26, cy / 26, 5, 2); if (f > -0.12) { const hh = 0.5 + 0.9 * r(), mx = (A[0] + B[0]) / 2 - dx * 1.1, mz = (A[1] + B[1]) / 2 - dz * 1.1; hedge.add(box, mat(mx, y1 + hh / 2 - 0.05, mz, -Math.atan2(B[1] - A[1], B[0] - A[0]), l + 0.25, hh, 0.8 + 0.7 * r()), rgb(f > 0.2 && r() < 0.3 ? bloom[Math.floor(r() * 3)] : greens[Math.floor(r() * 5)])); }
    }
    // stairs, straight up or down the slope from behind the wall: at most one every sixty metres
    let stairs = 0; for (const sd of [-1, 1]) for (let i = 0, next = 0; i < N; i += 3) {
      const s = i * tr.ds; if (s < next) continue; const o = (sd > 0 ? tr.barr[1][i] : tr.barr[0][i]) + 5, at = d => [tr.x[i] + tr.nx[i] * sd * (o + d), tr.y[i] + tr.ny[i] * sd * (o + d)], p0 = at(0), p1 = at(20); if (Math.abs(gy(p1[0], p1[1]) - gy(p0[0], p0[1])) < 5.5) continue;
      let len = 0; while (len < 46) { const p = at(len + 1.5); if (!ok(p[0], p[1])) break; len += 1.5; } if (len < 13) continue; yield 'stairs'; const ry = -Math.atan2(tr.ny[i] * sd, tr.nx[i] * sd), st = 0.75; let y = gy(p0[0], p0[1]);
      for (let d = 0; d < len; d += st) { const p = at(d + st / 2), t = gy(p[0], p[1]) + 0.22, v = 0.33 + 0.05 * r(); y = t; hedge.add(box, mat(p[0], t - 0.35, p[1], ry, st + 0.02, 0.7, 2.3), new THREE.Color(v, v * 0.95, v * 0.86)); if (Math.round(d / st) % 4 === 0) for (const e of [-1.35, 1.35]) hedge.add(box, mat(p[0] - tr.ny[i] * e, t + 0.15, p[1] + tr.nx[i] * e, ry, st * 4, 1.1, 0.28), rgb('#cfc5b1')); } void y; stairs++; next = s + 60 + 50 * r();
    }
    C.made = { terrace: Math.round(made), stairs };
    // (a harbour without a headland has its breakwater's blocks all the same)
    yield* headland(tr, g, gy, b);
    if (kept(g).rubble && !kept(g).tex) kept(g).tex = yield* rockMap();
  };

  // The same for Low and below: the headland's face alone, as one geometry.
  C.face = function* (tr, gy, b) {
    const g = C.of(tr), D = g && g.site.rock ? yield* headland(tr, g, gy, b, true) : null;
    if (!D) return null;
    const F = kept(g).foot;
    if (F) {
      kept(g).foot = null;
      for (const k of ['P', 'N', 'Q']) for (const v of F[k]) D[k].push(v);
    }
    const o = new THREE.BufferGeometry(), n = D.P.length / 3;
    C.nFace = n / 3;
    for (const [k, a, w] of [['position', D.P, 3], ['normal', D.N, 3], ['color', D.Q, 3], ['uv', new Float32Array(n * 2), 2]]) o.setAttribute(k, new THREE.Float32BufferAttribute(a, w)); return o;
  };

  // The rock across the harbour's mouth. The land there is a smooth hill with a steep edge, and from the whole quay one looks at
  // that edge: so a face of limestone is hung on it. Straight out from the rock's spine, every metre and three quarters round it,
  // the slope is followed from the water to where the top begins, and the face stands off it by what weather leaves. The stone lies
  // in beds, three to eight metres thick and a little tilted, and the rows of the face follow the beds and not the height, so a
  // ledge is one clean line however it runs. Each bed stands steeper than the slope, is undercut at its foot and split by upright
  // joints into slabs, every slab a little further out or in and turned a little; over all of it go buttresses and gullies from
  // top to bottom. What lies back under a ledge or in a gully is dark, and rust red where no rain gets to it.
  // Where the slope carries a street or a house it stays bare.
  // The pines stand along the edge and lean on the top, scrub sits on the ledges. They are drawn here and not as trees of the
  // circuit: those are kept by how near the lap they stand, and nearly all of these went.
  // (lite: on Low and below the same face with a fifth of its columns, its colours and shade in its corners and no picture, in one draw
  // with nothing growing on it. Without it the headland was a smooth grey hill there)
  function* headland(tr, g, gy, b, lite) {
    const site = g.site, k = site.rock, F = F1.TrackGen2 && F1.TrackGen2.noise; if (!k || !F) return; const sd = (tr.def.seed || 1) & 1023, r = U.rng(9311 + (tr.def.seed || 1)), sm = U.smooth, cl = U.clamp;
    const lx = k.b[0] - k.a[0], lz = k.b[1] - k.a[1], len = Math.hypot(lx, lz), ex = lx / len, ez = lz / len, R = k.w * 0.62, round = Math.PI * R, all = 2 * (len + round), n = lite ? Math.round(all / 9) : Math.round(all / 3.5) * 2, wide5 = lite ? 1 : 5, OUT = Math.round(k.w);
    const drawn = ground(gy, b);
    // what stands or runs on it
    const cx = (k.a[0] + k.b[0]) / 2, cz = (k.a[1] + k.b[1]) / 2, far = len / 2 + k.w * 1.2, ways = [], homes = g.city.buildings.filter(b => Math.hypot(b.poly[0][0] - cx, b.poly[0][1] - cz) < far + 40).map(b => { let x = 0, z = 0; for (const p of b.poly) { x += p[0]; z += p[1]; } x /= b.poly.length; z /= b.poly.length; return [x, z, Math.max(...b.poly.map(p => Math.hypot(p[0] - x, p[1] - z))), b.poly]; });
    for (const rd of site.roads) for (let q = 0; q < rd.pts.length - 1; q++) { const a = rd.pts[q], b = rd.pts[q + 1], l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1; for (let t = 0; t <= l; t += 3) { const x = a[0] + (b[0] - a[0]) * t / l, z = a[1] + (b[1] - a[1]) * t / l; if (Math.hypot(x - cx, z - cz) < far + 20) ways.push([x, z, rd.w / 2]); } }
    const taken = (x, z, m) => ways.some(q => (x - q[0]) ** 2 + (z - q[1]) ** 2 < (q[2] + m) ** 2) || homes.some(([hx, hz, hr, o]) => { if ((x - hx) ** 2 + (z - hz) ** 2 > (hr + m) ** 2) return false; let s = false; for (let i = 0, j = o.length - 1; i < o.length; j = i++) { const a = o[i], b = o[j], vx = b[0] - a[0], vz = b[1] - a[1], u = U.clamp(((x - a[0]) * vx + (z - a[1]) * vz) / (vx * vx + vz * vz || 1), 0, 1); if (Math.hypot(x - a[0] - vx * u, z - a[1] - vz * u) < m * 0.5) return true; if ((a[1] > z) !== (b[1] > z) && x < vx * (z - a[1]) / vz + a[0]) s = !s; } return s; });
    // the beds: their upper edges one above the other, how hard each is, and the rows of the face in each (part of its thickness)
    const h1 = (a, c) => { const v = Math.sin(a * 127.1 + c * 311.7 + sd * 7.3) * 43758.5453; return v - Math.floor(v); }, BED = [], FR = [0, 0.16, 0.5, 0.88]; for (let y = -42, q = 0; y < 110; q++) { const t = 3 + 5 * h1(q, 1) * h1(q, 2) + (h1(q, 3) < 0.22 ? 3 : 0); const wide = !q || h1(q, 5) < 0.36; BED.push([y, t, h1(q, 4), wide ? y : BED[q - 1][3], wide]); y += t; }
    const col = [], rim = [], beds = (x, z, s) => 0.05 * ((x - cx) * ex + (z - cz) * ez) + 0.025 * ((z - cz) * ex - (x - cx) * ez) + 5 * F.fbm(s / 120, 2.5, sd + 3, 2); yield 'headland';
    for (let i = 0; i < n; i++) {
      if ((i & 15) === 15) yield 'headland'; let s = i / n * all, x, z, a0; const s0 = s, A0 = Math.atan2(ez, ex);
      if (s < len) { x = k.a[0] + ex * s; z = k.a[1] + ez * s; a0 = A0 - Math.PI / 2; } else if ((s -= len) < round) { x = k.b[0]; z = k.b[1]; a0 = A0 - Math.PI / 2 + s / R; } else if ((s -= round) < len) { x = k.b[0] - ex * s; z = k.b[1] - ez * s; a0 = A0 + Math.PI / 2; } else { s -= len; x = k.a[0]; z = k.a[1]; a0 = A0 + Math.PI / 2 + s / R; }
      const nx = Math.cos(a0), nz = Math.sin(a0), at = t => [x + nx * t, z + nz * t], h = []; for (let t = 0; t <= OUT; t++) { const p = at(t); h.push(Math.max(site.H(p[0], p[1]), drawn(p[0], p[1]))); }
      let foot = OUT; while (foot > 0 && h[foot] < Math.max(1.2, h[OUT] + 1.5)) foot--; const sea = h[OUT] < 0.5, high = Math.max(...h.slice(0, foot + 1)); if (foot < 8 || high - h[foot] < 12 || h[OUT] > 9) { col.push(null); continue; }
      let top = foot; while (top > 3 && !(h[top] > h[foot] + (high - h[foot]) * 0.55 && h[top - 4 < 0 ? 0 : top - 4] - h[top] < 1.3)) top--;
      // (a house or a street on the slope: the face ends below it)
      for (let e = foot; e >= top; e--) { const p = at(e); if (taken(p[0], p[1], 3)) { top = e + 1; break; } }
      const yT = h[Math.min(top, foot)], y0 = h[foot]; if (!(i & 1)) rim.push([x, z, nx, nz, top, yT, s0]); col.push(yT - y0 < 7 ? null : { x, z, nx, nz, top, foot, sea, yT, y0, h, s: s0 });
    }
    // (towards a stretch without a face it sinks back into the slope over a few columns, instead of ending in an open edge)
    const end = col.map(() => 1); for (let i = 0; i < n; i++) if (!col[i]) for (let q = -wide5; q <= wide5; q++) { const e = (i + q + n) % n; end[e] = Math.min(end[e], sm(Math.abs(q) / (wide5 + 0.5))); }
    const K = BED.length * 4, G0 = col.map(() => null); yield 'headland';
    for (let i = 0; i < n; i++) {
      const c = col[i]; if (!c) continue; if ((i & 15) === 15) yield 'headland'; const { x, z, nx, nz, h, top, foot, s, y0, yT, sea } = c, low = sea ? -2 : y0 - 1.2, kb = Math.floor(s / 27), dip = beds(x + nx * foot, z + nz * foot, s) + 4.6 * (h1(s / 27 - kb > 0.15 + 0.7 * h1(kb, 33) ? kb : kb - 1, 41) - 0.5), C0 = new Array(K), rise = cl((foot - top) / Math.max(yT - y0, 1), 0.15, 1.6); let t = foot;
      for (let q = 0; q < BED.length; q++) for (let e = 0; e < 4; e++) {
        const [Y, T, hard0, Y0, wide] = BED[q], f = FR[e], y = cl(Y + f * T - dip, low, yT), v = cl((y - y0) / (yT - y0), 0, 1); while (t > top && h[t] < y) t--;
        // the slabs of this bed: joints every five to thirteen metres, half of them running on through the bed above it
        const qq = h1(q, 9) < 0.5 ? q : q + 1, w = 5 + 8 * h1(qq, 6), u = s / w + 9 * h1(qq, 7) + 0.35 * Math.sin(s / w * 2.3 + qq), cI = Math.floor(u), fu = u - cI - 0.5, slab = 2.1 * (h1(cI, qq * 3.1) - 0.45) + (h1(cI, qq * 5.7) - 0.5) * 2.4 * fu;
        const rib = F.ridged(s / 58 + y / 160, y / 130, sd + 7, 3), hard = 0.35 + 0.65 * hard0 + 0.5 * F.fbm(q * 7.3, s / 45, sd + 5, 1), lump = F.fbm(s / 9, y / 7, sd + 9, 3);
        // (three or four beds in a row stand as one wall, here and there parted by a ledge that runs out again after fifty metres;
        // and clefts, narrow and deep, from top to bottom, leaning a little. The beds on one side of a cleft lie higher than on the other)
        const part = sm((F.fbm(q * 3.7, s / 40, sd + 21, 2) + 0.12) / 0.36), wall = 1 - 0.8 * part, ledge = wide ? 0.55 + 0.45 * part : 0.12 + 0.75 * part, top0 = BED[q + 1] && BED[q + 1][4] ? 1 : ledge, ss = s + 0.22 * y + 3 * F.fbm(y / 14, s / 60, sd + 23, 2), k0 = Math.floor(ss / 27); let cleft = 0; for (let o = -1; o < 2; o++) { const c1 = h1(k0 + o, 31), d = ss - (k0 + o + 0.15 + 0.7 * h1(k0 + o, 33)) * 27; cleft += (1.6 + 9 * c1 * c1) * Math.exp(-((d / (1.7 + 2 * c1)) ** 2)) + 5 * c1 * c1 * Math.exp(-((d / 8) ** 2)); }
        const steep = ((Y - Y0) * wall + f * T) * rise * (0.42 + 0.3 * hard0), lip = e === 0 ? (-0.9 - 0.9 * hard) * ledge : e === 1 ? 0.35 * ledge : e === 2 ? 0.45 : 0.45 - 0.35 * top0, env = (1 - sm((v - 0.86) / 0.14)) * end[i];
        const d0 = 2.4 + 24 * (rib - 0.52) + steep - cleft + (lip + 1.3 * slab) * cl(0.45 + 0.8 * hard, 0.3, 1.25) + 2.2 * lump, D = 0.4 + env * 1.6 * Math.log(1 + Math.exp(d0 / 1.6)) - 1.6 * (1 - end[i]) + (y < 1 && sea ? 0.9 : 0), p = [x + nx * (t + D), z + nz * (t + D)];
        C0[q * 4 + e] = { p: [p[0], y >= yT ? yT - 0.25 : y + env * 0.55 * lump, p[1]], D, y, on: Y + f * T - dip > low - 0.01 && Y + f * T - dip < yT + T, f: e, hard, slab, s, nx, nz, n: [0, 0, 0], ao: 1, roof: 0 };
      }
      G0[i] = C0;
    }
    yield 'headland stones';
    const quad = (i, j) => { const A = G0[i], B = G0[(i + 1) % n]; if (!A || !B) return null; const a = A[j], c = A[j + 1], e = B[j], f = B[j + 1]; if (Math.abs(a.y - c.y) < 0.02 && Math.abs(e.y - f.y) < 0.02) return null; return [a, c, e, f]; };
    const nrm = (a, b, d) => { a = a.p; b = b.p; d = d.p; const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = d[0] - a[0], vy = d[1] - a[1], vz = d[2] - a[2]; return [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx]; }, tris = [];
    for (let i = 0; i < n; i++) for (let j = 0; j < K - 1; j++) { const q = quad(i, j); if (!q) continue; const [a, c, e, f] = q, T = a.D + f.D > c.D + e.D ? [[a, c, f], [a, f, e]] : [[a, c, e], [e, c, f]]; for (const t of T) { const m = nrm(...t), l = Math.hypot(...m); if (l < 1e-3) continue; tris.push([t, m, l]); for (const v of t) for (let w = 0; w < 3; w++) v.n[w] += m[w]; } }
    if (!tris.length) return;
    // how deep each corner lies: behind what is round it (near and wide), and under what stands out over it
    for (let i = 0; i < n; i++) {
      if ((i & 31) === 31) yield 'headland shade'; const A = G0[i]; if (!A) continue;
      for (let j = 0; j < K; j++) {
        const v = A[j]; if (!v.on) continue; let a = 0, wa = 0, b2 = 0, wb = 0;
        for (let u = lite ? -2 : -9; u <= (lite ? 2 : 9); u += lite ? 1 : 3) { const B = G0[(i + u + n) % n]; if (!B) continue; for (let w = -8; w <= 8; w += 2) { const o = B[j + w]; if (!o || !o.on) continue; b2 += o.D; wb++; } }
        for (let u = lite ? 0 : -2; u <= (lite ? 0 : 2); u++) { const B = G0[(i + u + n) % n]; if (!B) continue; for (let w = -3; w <= 3; w++) { const o = B[j + w]; if (!o || !o.on) continue; a += o.D; wa++; } }
        let roof = 0; for (let w = 1; w < 8; w++) { const o = A[j + w]; if (!o || !o.on) break; roof = Math.max(roof, (o.D - v.D) / (0.9 + o.y - v.y)); }
        v.roof = cl(roof - 0.12, 0, 1); v.ao = cl(0.88 + 0.14 * (v.D - a / wa) + 0.075 * (v.D - b2 / wb), 0.24, 1.12) * (1 - 0.62 * v.roof);
      }
    }
    // the stone: pale grey, warmer in some beds than in others, rust where it lies dry under a ledge, dark with lichen on the crowns
    // and where water runs down the gullies, black at the waterline
    const P = [], N = [], Q = [], ledges = [], pale = rgb('#aea799'), warm = rgb('#a48a68'), rust = rgb('#96613a'), dark = rgb('#66635d'), wet = rgb('#3a3934'), c = new THREE.Color();
    const tint = v => { if (v.c) return v.c; const [x, y, z] = v.p, o = F.fbm(v.s / 24, y / 15, sd + 11, 3), w = F.fbm(v.s / 6, y / 55, sd + 13, 2); void x; void z; c.copy(pale).lerp(warm, cl(0.28 + 0.8 * o + 0.35 * (v.hard - 0.7), 0, 0.8)).lerp(rust, cl(0.75 * v.roof + 0.55 * (o - 0.22), 0, 0.72)).lerp(dark, cl(0.16 + 0.9 * w + 0.5 * (0.8 - v.ao), 0, 0.7)); if (y < 3) c.lerp(wet, 0.9 * (1 - sm((y - 0.7) / 1.9))); c.multiplyScalar(v.ao); return (v.c = [c.r, c.g, c.b]); };
    for (const [t, m, l] of tris) {
      for (const v of t) { const e = v.n, q = Math.hypot(...e) || 1, w = [0, 1, 2].map(o => m[o] / l * 0.62 + e[o] / q * 0.5), i = Math.hypot(...w) || 1, a = tint(v); P.push(v.p[0], v.p[1], v.p[2]); N.push(w[0] / i, w[1] / i, w[2] / i); if (lite && v.p[1] > 4) { const k = 0.8 * sm((w[1] / i - 0.5) / 0.3); Q.push(a[0] + (0.062 - a[0]) * k, a[1] + (0.076 - a[1]) * k, a[2] + (0.034 - a[2]) * k); } else Q.push(a[0], a[1], a[2]); }
      if (m[1] / l > 0.5 && t[0].p[1] > 5 && l > 1.6) ledges.push([0, 1, 2].map(o => (t[0].p[o] + t[1].p[o] + t[2].p[o]) / 3));
    }
    if (lite) return { P, N, Q };
    yield 'headland stones';
    // fallen blocks at its foot, half in the water, a heap here and none there
    shapes(); for (let i = 0; i < n; i++) { const A = col[i]; if (!A || !A.sea || end[i] < 0.6) continue; const m = F.fbm(A.s / 22, 5.5, sd + 19, 2); for (let q = 0; q < 2; q++) { if (r() > 0.32 + 1.3 * m) continue; const a = G0[i].find(v => v.on && v.y > -0.5) || G0[i][0], s = 0.8 + 2.4 * r() * r() * r(), o = 0.2 + 2.6 * r() * r(), sh = 0.72 + 0.4 * r(); stone(P, N, Q, Math.floor(r() * 6), a.p[0] + A.nx * o + (r() - 0.5) * 1.6, 0.1 + 0.25 * s * (r() - 0.3), a.p[2] + A.nz * o + (r() - 0.5) * 1.6, s, r, [pale.r * sh, pale.g * sh * 0.98, pale.b * sh * 0.95], y => 0.45 + 0.55 * sm((y + 0.2) / 1.6)); } }
    // the pines: along the edge most of all, in groups, a few back on the top, small ones on the ledges
    const pines = [], scrub = [], put = (L0, x, y, z, s, e) => L0.push([x, y, z, s, e, r() * 6.28, r()]);
    for (const [x, z, nx, nz, top, , s0] of rim) for (let q = 0; q < 3; q++) { if (r() > 0.42 + 0.9 * F.fbm(s0 / 30, q * 3.1, sd + 17, 2)) continue; const t = top + 2.5 - (q ? 5 + r() * 16 : r() * 4), px = x + nx * t + (r() - 0.5) * 3, pz = z + nz * t + (r() - 0.5) * 3; if (t < 2 || taken(px, pz, 2.2) || pines.some(p => (p[0] - px) ** 2 + (p[2] - pz) ** 2 < 14)) continue; put(pines, px, gy(px, pz) - 0.3, pz, 5.5 + 6 * r(), 0.9 + 0.3 * r()); }
    for (const [x, z, nx, nz, top] of rim) for (let q = 0; q < 2; q++) { const t = top + 3 - r() * 9, px = x + nx * t, pz = z + nz * t; if (r() < 0.75 && !taken(px, pz, 1.4)) put(scrub, px, gy(px, pz) + 0.1, pz, 0.9 + 1.3 * r(), 0.7); }
    const most = Math.min(1, 700 / Math.max(1, ledges.length)); for (const p of ledges) { const q = r(); if (q < most) put(scrub, p[0], p[1] + 0.1, p[2], 0.45 + 1.1 * r() * r(), 0.75); else if (q < most * 1.12 && p[1] > 9) put(pines, p[0], p[1] - 0.4, p[2], 2.8 + 2.4 * r(), 1); }
    kept(g).rock = { P, N, Q, pines, scrub }; kept(g).tex = yield* rockMap();
  }
  // One block set down at x, y, z in any position, s its half length: its corners are added to P, N and Q. (shade: how light it is at
  // a height, because the lower part of a heap lies in the dark between the others.)
  // (away: which way lies the wall they lean on. Their undersides and their backs to it are not drawn, four in ten of their faces)
  function stone(P, N, Q, kind, x, y, z, s, r, c, shade, away) {
    const g0 = ico[kind], p = g0.attributes.position, m = g0.attributes.normal, M4 = new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler((r() - 0.5) * 1.5, r() * 6.28, (r() - 0.5) * 1.5)), v = new THREE.Vector3();
    for (let e = 0; e < p.count; e++) { if (e % 3 === 0) { v.fromBufferAttribute(m, e).applyMatrix4(M4); if (v.y < -0.5 || (away && v.y < 0.4 && v.x * away[0] + v.z * away[1] > 0.6)) { e += 2; continue; } } v.fromBufferAttribute(p, e).applyMatrix4(M4); const h = y + v.y * s, k = shade(h) * (0.94 + 0.06 * v.y); P.push(x + v.x * s, h, z + v.z * s); const w = h < 1 ? 0.7 + 0.3 * U.smooth((h - 0.25) / 0.7) : 1; Q.push(c[0] * k * w, c[1] * k * w, c[2] * k * w); v.fromBufferAttribute(m, e).applyMatrix4(M4); N.push(v.x, v.y, v.z); }
  }
  // Broken stone as a picture that joins on itself, 512 by 512, worked out once: flat facets of three sizes, each tilted its own way
  // and parted from the next by a crack, and grain. r: how light, g and b: which way it leans, a: slow streaks and stains.
  // (noise on a lattice that closes on itself, with slopes and not values at its corners: no squares in it)
  const layer = (nx, ny, seed) => { const R2 = U.rng(seed), g = []; for (let q = 0; q < nx * ny; q++) { const a = R2() * 6.2832; g.push([Math.cos(a), Math.sin(a)]); } const f = t => t * t * t * (t * (t * 6 - 15) + 10); return (x, y) => { x *= nx; y *= ny; const i = Math.floor(x), j = Math.floor(y), u = x - i, v = y - j, D = (a, b) => { const q = g[((j + b) % ny) * nx + (i + a) % nx]; return q[0] * (u - a) + q[1] * (v - b); }, s = f(u), t = f(v); return (D(0, 0) * (1 - s) + D(1, 0) * s) * (1 - t) + (D(0, 1) * (1 - s) + D(1, 1) * s) * t; }; };
  // Ripples as a picture that joins on itself, 256 by 256: r, g how steep the water is each way, b its height, a where the wind
  // touches it down (js/r3-cityfloor.js reads it at three sizes for the harbour's water)
  let WMAP = null;
  C.ripples = () => {
    if (WMAP) return WMAP; const S = 256, H = new Float32Array(S * S), L = [[5, 5, 1], [11, 9, 0.62], [23, 19, 0.34], [46, 40, 0.17]].map(([a, b, k], q) => [layer(a, b, 301 + q), k]), P = layer(3, 3, 311), P2 = layer(7, 7, 312), o = new Uint8Array(S * S * 4), at = (i, j) => H[((j + S) % S) * S + (i + S) % S], b8 = v => Math.max(0, Math.min(255, Math.round(v * 255)));
    for (let j = 0; j < S; j++) for (let i = 0; i < S; i++) { let h = 0; for (const [f, k] of L) h += k * f(i / S, j / S); H[j * S + i] = h; }
    for (let j = 0; j < S; j++) for (let i = 0; i < S; i++) { const q = (j * S + i) * 4; o[q] = b8(0.5 + 3.2 * (at(i + 1, j) - at(i - 1, j))); o[q + 1] = b8(0.5 + 3.2 * (at(i, j + 1) - at(i, j - 1))); o[q + 2] = b8(0.5 + 0.6 * at(i, j)); o[q + 3] = b8(0.5 + 0.7 * P(i / S, j / S) + 0.35 * P2(i / S, j / S)); }
    const t = new THREE.DataTexture(o, S, S, THREE.RGBAFormat); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.anisotropy = 8; t.needsUpdate = true; return (WMAP = t);
  };
  let RMAP = null;
  function* rockMap() {
    if (RMAP) return RMAP; const S = 512, H = new Float32Array(S * S), A = new Float32Array(S * S), r = U.rng(733);
    for (const [nx, ny, off, tilt, crack] of [[5, 3, 0.5, 0.95, 0.42], [11, 7, 0.24, 0.5, 0.2], [26, 18, 0.085, 0.2, 0.06]]) {
      const C0 = []; for (let q = 0; q < nx * ny; q++) C0.push([r(), r(), (r() - 0.5) * 2 * off, (r() - 0.5) * 2 * tilt, (r() - 0.5) * 2 * tilt]);
      for (let j = 0; j < S; j++) { if ((j & 31) === 31) yield 'rock picture'; const v = j / S * ny, jc = Math.floor(v); for (let i = 0; i < S; i++) { const u = i / S * nx, ic = Math.floor(u); let d1 = 9, d2 = 9, b = null, bu = 0, bv = 0; for (let b1 = -1; b1 <= 1; b1++) for (let a1 = -1; a1 <= 1; a1++) { const q = C0[((jc + b1 + ny) % ny) * nx + (ic + a1 + nx) % nx], x = u - (ic + a1 + q[0]), y = v - (jc + b1 + q[1]), d = Math.max(Math.abs(x + 0.35 * y), Math.abs(y - 0.2 * x)) * 0.6 + 0.4 * Math.sqrt(x * x + y * y); if (d < d1) { d2 = d1; d1 = d; b = q; bu = x; bv = y; } else if (d < d2) d2 = d; } H[j * S + i] += b[2] + b[3] * bu + b[4] * bv - crack * Math.exp(-(d2 - d1) * 13); } }
    }
    const n1 = layer(4, 4, 11), n2 = layer(9, 9, 12), n3 = layer(23, 23, 13), n4 = layer(57, 57, 14), n5 = layer(120, 120, 15), a1 = layer(5, 3, 21), a2 = layer(13, 5, 22), a3 = layer(37, 9, 23);
    for (let j = 0; j < S; j++) { if ((j & 31) === 31) yield 'rock picture'; for (let i = 0; i < S; i++) { const x = i / S, y = j / S; H[j * S + i] += 0.5 * n1(x, y) + 0.32 * n2(x, y) + 0.2 * n3(x, y) + 0.12 * n4(x, y) + 0.07 * n5(x, y); A[j * S + i] = 0.5 + 0.55 * a1(x, y) + 0.4 * a2(x, y) + 0.22 * a3(x, y); } }
    const o = new Uint8Array(S * S * 4), at = (i, j) => H[((j + S) % S) * S + (i + S) % S], b8 = v => Math.max(0, Math.min(255, Math.round(v * 255)));
    // (light on what stands out of its surroundings, dark in the cracks)
    for (let j = 0; j < S; j++) { if ((j & 31) === 31) yield 'rock picture'; for (let i = 0; i < S; i++) { const q = j * S + i, h = H[q], m = (at(i - 7, j) + at(i + 7, j) + at(i, j - 7) + at(i, j + 7)) / 4, gx = (at(i + 1, j) - at(i - 1, j)) * 6, gy = (at(i, j + 1) - at(i, j - 1)) * 6; o[q * 4] = b8(0.52 + 0.16 * h + 0.55 * (h - m)); o[q * 4 + 1] = b8(0.5 + 0.5 * gx); o[q * 4 + 2] = b8(0.5 + 0.5 * gy); o[q * 4 + 3] = b8(A[q]); } }
    const t = new THREE.DataTexture(o, S, S, THREE.RGBAFormat); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.anisotropy = 8; t.needsUpdate = true; return (RMAP = t);
  }
  // (one blob of leaves: a ball of eighty sides with its corners pushed about, light above and dark below)
  function blob(r, d, hx, hy, y, G0) { const g = new THREE.IcosahedronGeometry(1, d), p = g.attributes.position, at = new Map(); for (let e = 0; e < p.count; e++) { const key = [p.getX(e), p.getY(e), p.getZ(e)].map(v => v.toFixed(3)).join(); let s = at.get(key); if (!s) at.set(key, s = 0.78 + 0.44 * r()); G0.push([p.getX(e) * s * hx + G0.dx, y + p.getY(e) * s * hy, p.getZ(e) * s * hx + G0.dz, 0.42 + 0.58 * U.smooth((p.getY(e) * s + 0.8) / 1.5), p.getX(e), p.getY(e) + 0.35, p.getZ(e)]); } g.dispose(); }
  function drawRock(tr, root) {
    const g = C.of(tr), D = g && kept(g).rock, RB = g && kept(g).rubble;
    if (!(D || RB) || !root.add) return;
    kept(g).rock = kept(g).rubble = null;
    const S = F1.R3S, grp = new THREE.Group();
    grp.name = 'harbourRock';
    C.nRock = D ? { face: D.P.length / 9, pines: D.pines.length, scrub: D.scrub.length } : { face: 0, pines: 0, scrub: 0 };
    const geo = (P, N, Q) => { const o = new THREE.BufferGeometry(); o.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); o.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3)); o.setAttribute('color', new THREE.Float32BufferAttribute(Q, 3)); return o; };
    // (what is smaller than the mesh: the rock picture laid on from the side it is seen from and from above, at nine metres, at two
    // and a half and, for what is far off, at forty; streaks drawn out downwards; grass where it is flat enough to hold earth)
    const tex = kept(g).tex, stoneM = rub => { const mR = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.94, metalness: 0 }); mR.userData.patchKey = 'hbRock'; mR.userData.patchExtra = sh => {
      sh.uniforms.uRk = { value: tex }; sh.uniforms.uRb = { value: rub };
      sh.vertexShader = 'varying vec3 vRk, vRn;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n  vRk = position; vRn = normal;');
      sh.fragmentShader = 'varying vec3 vRk, vRn; uniform sampler2D uRk; uniform float uRb;\n' + sh.fragmentShader.replace('#include <color_fragment>', `#include <color_fragment>
  vec3 rkN = normalize(vRn), rkB = pow(abs(rkN), vec3(4.0)); rkB /= rkB.x + rkB.y + rkB.z; vec3 rkQ = vRk + vec3(0.0, 0.6 * sin(vRk.x * 0.11) + 0.6 * sin(vRk.z * 0.13), 0.0);
  vec4 rX = texture2D(uRk, rkQ.zy / 9.0), rZ = texture2D(uRk, rkQ.xy / 9.0 + 0.37), rY = texture2D(uRk, rkQ.xz / 9.0), sX = texture2D(uRk, rkQ.zy / 2.5 + 0.21), sZ = texture2D(uRk, rkQ.xy / 2.5 + 0.53), sY = texture2D(uRk, rkQ.xz / 2.5);
  vec4 rFx = texture2D(uRk, rkQ.zy / 41.0 + 0.11), rFz = texture2D(uRk, rkQ.xy / 41.0 + 0.71); float rS1 = mix(texture2D(uRk, vec2(vRk.x / 26.0, vRk.y / 120.0)).a, texture2D(uRk, vec2(vRk.z / 26.0, vRk.y / 120.0)).a, rkB.x / max(rkB.x + rkB.z, 1e-3));
  float rkT = dot(rkB, vec3(rX.r, rY.r, rZ.r)), rkU = dot(rkB, vec3(sX.r, sY.r, sZ.r)), rkF = mix(rFz.r, rFx.r, rkB.x / max(rkB.x + rkB.z, 1e-3)), rkA = dot(rkB, vec3(rX.a, rY.a, rZ.a));
  vec2 gX = (rX.gb - 0.5) * 0.9 + (sX.gb - 0.5) * 0.65 + (rFx.gb - 0.5) * 0.5, gZ = (rZ.gb - 0.5) * 0.9 + (sZ.gb - 0.5) * 0.65 + (rFz.gb - 0.5) * 0.5, gY = (rY.gb - 0.5) * 0.9 + (sY.gb - 0.5) * 0.65;
  vec3 rkG = rkB.x * vec3(0.0, gX.y, gX.x) + rkB.z * vec3(gZ.x, gZ.y, 0.0) + rkB.y * vec3(gY.x, 0.0, gY.y); rkG -= rkN * dot(rkG, rkN); vec3 rkM = normalize(rkN - (2.0 - 0.9 * uRb) * rkG);
  float rkL = clamp(-0.12 + 0.95 * rkT + 0.62 * rkU + 0.6 * rkF, 0.2, 1.7); diffuseColor.rgb *= mix(rkL, 0.6 + 0.3 * rkL, uRb);
  // (dark streaks where water runs down, rust beside them, both only on what stands upright)
  float rkV = (1.0 - rkB.y) * smoothstep(1.5, 5.0, vRk.y); diffuseColor.rgb *= mix(vec3(1.0), vec3(0.56, 0.57, 0.6), rkV * smoothstep(0.56, 0.74, rS1) * 0.8); diffuseColor.rgb *= mix(vec3(1.0), vec3(1.12, 0.86, 0.62), rkV * smoothstep(0.56, 0.75, rkA) * 0.7);
  float rkE = smoothstep(0.6, 0.82, rkN.y + 0.45 * (rkA - 0.5) + 0.3 * (rkT - 0.5)) * smoothstep(3.0, 6.0, vRk.y); diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.075, 0.088, 0.036) * (0.55 + 0.9 * rkU) * mix(vec3(1.0), vec3(1.5, 1.25, 1.0), smoothstep(0.45, 0.62, rkF)), rkE * 0.85);
  // (wet to a hand or two over the water, and green-brown with weed at its line)
  float rkY = vRk.y + 0.5 * (rkT - 0.5) + 0.25 * (rkU - 0.5); diffuseColor.rgb *= mix(vec3(0.27, 0.275, 0.21), vec3(1.0), smoothstep(0.42, 0.85, rkY));`)
        .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\n  roughnessFactor = mix(0.52, roughnessFactor, smoothstep(0.45, 1.0, rkY));')
        .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\n  normal = normalize((viewMatrix * vec4(rkM, 0.0)).xyz);');
    }; return S && S.patch ? S.patch(mR) : mR; };
    if (D) {
      const mesh = new THREE.Mesh(geo(D.P, D.N, D.Q), stoneM(0));
      mesh.receiveShadow = true;
      grp.add(mesh);
    }
    if (RB) {
      const m = new THREE.Mesh(geo(RB.P, RB.N, RB.Q), stoneM(1));
      m.receiveShadow = true;
      grp.add(m);
      C.nRock.rubble = RB.P.length / 9;
    }
    const r = U.rng(77), mL = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, metalness: 0 }); if (S && S.patch) S.patch(mL);
    const inst = (list, make, tones) => {
      if (!list.length) return; const G0 = []; G0.dx = G0.dz = 0; make(G0); const P = [], N = [], Q = []; for (const v of G0) { P.push(v[0], v[1], v[2]); const l = Math.hypot(v[4], v[5], v[6]) || 1; N.push(v[4] / l, v[5] / l, v[6] / l); if (v[7]) Q.push(v[7] * 1.15, v[7] * 0.85, v[7] * 0.62); else Q.push(v[3], v[3], v[3]); }
      const m = new THREE.InstancedMesh(geo(P, N, Q), mL, list.length), o = new THREE.Object3D(), c = new THREE.Color(); list.forEach(([x, y, z, s, e, a, t], i) => { o.position.set(x, y, z); o.rotation.set(0.06 * Math.sin(a * 3), a, 0.06 * Math.cos(a * 5)); o.scale.set(s * e, s, s * e); o.updateMatrix(); m.setMatrixAt(i, o.matrix); c.set(tones[Math.floor(t * tones.length)]).multiplyScalar(0.8 + 0.4 * (t * 7 % 1)); m.setColorAt(i, c); });
      m.computeBoundingSphere(); m.receiveShadow = false; grp.add(m);
    };
    if (D) inst(D.pines, G0 => {
      for (let q = 0; q < 5; q++) { const a = q / 5 * 6.283, b = (q + 1) / 5 * 6.283, T = [[a, 0.045, 0], [b, 0.045, 0], [b, 0.028, 0.72], [a, 0.045, 0], [b, 0.028, 0.72], [a, 0.028, 0.72]]; for (const [w, w1, y] of [T[0], T[2], T[1], T[3], T[5], T[4]]) G0.push([Math.cos(w) * w1 + 0.05 * y, y, Math.sin(w) * w1, 1, Math.cos(w), 0, Math.sin(w), 0.9]); }
      G0.dx = 0.05; blob(r, 1, 0.38, 0.17, 0.8, G0); G0.dx = 0.24; G0.dz = 0.1; blob(r, 0, 0.22, 0.12, 0.68, G0); G0.dx = -0.18; G0.dz = -0.14; blob(r, 0, 0.23, 0.12, 0.7, G0);
    }, ['#3f5230', '#4a5a33', '#38492c', '#55613a']);
    if (D) inst(D.scrub, G0 => { blob(r, 0, 1, 0.62, 0.3, G0); }, ['#5d6640', '#6d6f48', '#4d5a36', '#77704e', '#566238']);
    grp.traverse(q => { if (q.isMesh) { q.castShadow = false; q.matrixAutoUpdate = false; q.updateMatrix(); q.userData.noSplit = true; } }); root.add(grp);
  }

  // the pool: pale paving, the water, loungers and parasols, a diving stage at its end
  C.pool = function* (tr, add, hedge, mat, std, M) {
    const g = C.of(tr); if (!g || !(g.site.pools || []).length) return; shapes(); const r = U.rng(8219), P = [], N = [], I = [];
    for (const q of g.site.pools) {
      const c = Math.cos(q.a), s = Math.sin(q.a), y = q.z, at = (u, v) => [q.x + c * u - s * v, q.y + s * u + c * v], B = (u, v, h, l, H, w, col) => { const p = at(u, v); hedge.add(box, mat(p[0], y + h, p[1], -q.a, l, H, w), rgb(col)); }, L = q.l - 9, W = Math.min(q.w - 6, 21);
      // (the paving in four strips round the basin, the basin's rim a little proud of it)
      const eu = (q.l - L) / 2, ev = (q.w - W) / 2; for (const e of [-1, 1]) { B(e * (L / 2 + eu / 2), 0, 0.02, eu, 0.36, q.w, '#d6cdbb'); B(0, e * (W / 2 + ev / 2), 0.02, L, 0.36, ev, '#dbd3c2'); B(e * (L / 2 + 0.2), 0, 0.2, 0.5, 0.14, W + 0.9, '#f0ece2'); B(0, e * (W / 2 + 0.2), 0.2, L, 0.14, 0.5, '#f0ece2'); }
      const k = P.length / 3; for (const [u, v] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) { const p = at(u * L / 2, v * W / 2); P.push(p[0], y + 0.12, p[1]); N.push(0, 1, 0); } I.push(k, k + 2, k + 1, k, k + 3, k + 2);
      for (let v = -W / 2 + 2.5; v < W / 2 - 1; v += 2.5) B(0, v, 0.14, L - 1.5, 0.02, 0.12, '#1c5f8f');
      for (let u = -L / 2; u < L / 2; u += 2.1) for (const e of [-1, 1]) if (r() < 0.66) { const v = e * (W / 2 + ev * 0.55); B(u, v, 0.45, 0.7, 0.14, 1.9, r() < 0.7 ? '#f4f1ea' : '#2f6f8f'); if (r() < 0.24) { const p = at(u + 1, v); hedge.add(pole, mat(p[0], y + 1.4, p[1], 0, 0.7, 2.6, 0.7), rgb('#d9d6cf')); hedge.add(box, mat(p[0], y + 2.6, p[1], -q.a + 0.6, 2.1, 0.12, 2.1), rgb(r() < 0.5 ? '#f3efe6' : '#20324f')); } }
      B(L / 2 + 2.2, 0, 2.6, 0.7, 5.2, 2.4, '#ece8df'); B(L / 2 + 0.4, 0.7, 5.1, 4.2, 0.16, 0.9, '#ece8df'); B(L / 2 + 0.6, -0.7, 3.1, 3.8, 0.14, 0.8, '#ece8df');
    }
    const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); geo.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3)); geo.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(P.length / 3 * 2), 2)); geo.setIndex(I);
    add(geo, M.harbourPool || (M.harbourPool = std({ color: '#2aa9bf', roughness: 0.08, metalness: 0 })), { cast: false });
  };

  // The street lamps of the town: one every thirty metres on every street but the lap (which has its own), along the
  // pontoons and the breakwaters. Kept with the circuit; what lights the ground and what is drawn are the same list.
  C.lamps = tr => {
    const g = C.of(tr); if (!g) return []; if (kept(g).lamps) return kept(g).lamps; const site = g.site, out = [], r = U.rng(3307 + (tr.def.seed || 1)), LF = F1.CityFloor.wallOf(tr);
    for (const rd of C.roads(tr)) { if (rd.lap) continue; let left = r() * 20, sd = r() < 0.5 ? -1 : 1; for (let k = 0; k < rd.pts.length - 1; k++) { const a = rd.pts[k], b = rd.pts[k + 1], l = Math.hypot(b[0] - a[0], b[1] - a[1]); if (l < 0.1) continue; for (; left < l; left += rd.kind === 'boulevard' || rd.kind === 'coast' ? 26 : 32) { const o = (rd.w / 2 + 0.9) * sd, x = a[0] + (b[0] - a[0]) * left / l - (b[1] - a[1]) / l * o, y = a[1] + (b[1] - a[1]) * left / l + (b[0] - a[0]) / l * o; sd = -sd; if (LF(x, y) > 3 && site.inland(x, y) > 2) out.push([x, y, 1, 7.4, r()]); } left -= l; } }
    for (const pl of site.piers) for (let k = 0, left = 8; k < pl.length - 1; k++) { const a = pl[k], b = pl[k + 1], l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1; for (; left < l; left += 24) out.push([a[0] + (b[0] - a[0]) * left / l, a[1] + (b[1] - a[1]) * left / l, 0.7, 4.7, 0.4, 2.6]); left -= l; }
    for (const p of site.pontoons || []) { const l = Math.hypot(p[1][0] - p[0][0], p[1][1] - p[0][1]); for (let t = 6; t < l; t += 18) out.push([p[0][0] + (p[1][0] - p[0][0]) * t / l, p[0][1] + (p[1][1] - p[0][1]) * t / l, 0.35, 2.6, 0.9, 0.7]); }
    return (kept(g).lamps = out);
  };
  // (what js/r3-cityfloor.js lightMap asks a town for; slope: the ground rises by tens of metres, so the map says how high it lies)
  C.night = tr => { const g = C.of(tr); if (!g || !F1.CityFloor) return null; return kept(g).night || (kept(g).night = { kind: 'harbour', slope: true, lamps: C.lamps(tr).map(q => [q[0], q[1], g.site.rock && rockOff(g.site.rock, q[0], q[1]) < g.site.rock.w * 0.7 ? q[2] * 0.35 : q[2]]), sky: [0.07, 0.061, 0.05], land: (x, z) => Math.max(0, g.site.H(x, z)) }); };

  const LOGV = '#include <common>\n#include <logdepthbuf_pars_vertex>\n', LOGF = '#include <common>\n#include <logdepthbuf_pars_fragment>\n';
  C.points = (tr, root, gy) => {
    const P = [], A = [], Z = [];
    for (const [x, y, k, h, w, base] of C.lamps(tr)) { P.push(x, (base != null ? base : Math.max(0, gy(x, y))) + h, y); const c = w < 0.7 ? [1, 0.74, 0.44] : w < 0.94 ? [1, 0.88, 0.7] : [0.86, 0.93, 1]; A.push(c[0], c[1], c[2], k); Z.push(0); }
    C.nLamps = draw(root, 'harbourLamps', P, A, Z); drawRock(tr, root);
  };
  // The roads up the hill: from the back of the town they climb at six or seven in the hundred along the slope, turn back on
  // themselves and climb on, as every road above a Riviera town does, a lamp every thirty metres. By night they are lines of light
  // across the dark slope. Over the roofs beside them hangs a little of their light: a few wide, very faint discs.
  C.hill = function* (tr, root, L, base, far) {
    const r = U.rng(4409 + (tr.def.seed || 1)), site = C.of(tr).site, x0 = Math.min(...tr.x) - 900, x1 = Math.max(...tr.x) + 900, z0 = Math.min(...tr.y) - 900, z1 = Math.max(...tr.y) + 900, P = [], A = [], Z = [], seen = new Set(), key = (x, z) => Math.round(x / 40) * 4096 + Math.round(z / 40); let n = 0;
    for (let t = 0; t < 700 && n < 16; t++) {
      if ((t & 15) === 15) yield 'hill roads'; let x = x0 + (x1 - x0) * r(), z = z0 + (z1 - z0) * r(), y = L.top(x, z); const lift = y - base; if (lift < 26 || lift > 120 || far(x, z) < 170 || L.wet(x, z, 20) || seen.has(key(x, z))) continue;
      const pts = [], top = base + 160 + 190 * r(), own = new Set(); let dir = r() < 0.5 ? 1 : -1, px = 0, pz = 0, want = y, run = 0, turn = 260 + 380 * r();
      for (let s = 0; s < 150; s++) {
        const gx = (L.top(x + 7, z) - L.top(x - 7, z)) / 14, gz = (L.top(x, z + 7) - L.top(x, z - 7)) / 14, gl = Math.hypot(gx, gz); if (gl < 0.05 || gl > 1.5) break; let tx = -gz / gl * dir, tz = gx / gl * dir;
        if (s && run > 24 && tx * px + tz * pz < -0.2) break; if (s && run > 24) { tx = tx * 0.5 + px * 0.5; tz = tz * 0.5 + pz * 0.5; } const l = Math.hypot(tx, tz) || 1; tx /= l; tz /= l;
        want += 0.065 * 15; const e = U.clamp((want - L.top(x, z)) / (gl * gl + 0.02), -40, 40) * gl; x += tx * 15 + gx / gl * U.clamp(e * 0.35, -9, 9); z += tz * 15 + gz / gl * U.clamp(e * 0.35, -9, 9); px = tx; pz = tz; run += 15;
        if (want > top || far(x, z) < 120 || L.wet(x, z, 10) || (seen.has(key(x, z)) && !own.has(key(x, z)))) break; pts.push([x, z]); own.add(key(x, z));
        if (run > turn) { dir = -dir; run = 0; turn = 220 + 420 * r(); want += 5; }
      }
      if (pts.length < 14) continue; n++; for (const k of own) seen.add(k); const w = r();
      pts.forEach(([a, b], k) => { if (k & 1 || r() < 0.06) return; const y = L.top(a, b), c = w < 0.75 ? [1, 0.72, 0.42] : [1, 0.86, 0.68]; P.push(a, y + 15, b); A.push(c[0], c[1], c[2], 1.3 + 0.7 * r()); Z.push(0); if (k % 20 === 8) { P.push(a, y + 26, b); A.push(1, 0.7, 0.42, 1); Z.push(170 + 70 * r()); } });
    }
    C.lamps(tr).forEach(([a, b, k, h, , q], i) => { if (q != null || i % 13) return; P.push(a, Math.max(0, site.H(a, b)) + 34, b); A.push(1, 0.74, 0.46, 1); Z.push(150 + 70 * r()); });
    C.nHill = draw(root, 'harbourHill', P, A, Z);
  };
  // (points of light. aS: 0 a lamp, else the size in metres of a disc of lit air, which is not there from close by)
  function draw(root, name, P, A, Z) {
    const S3 = F1.R3S && F1.R3S.U, DV = new THREE.Vector2(); if (!P.length || !S3 || !root.add) return 0;
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('aC', new THREE.Float32BufferAttribute(A, 4)); g.setAttribute('aS', new THREE.Float32BufferAttribute(Z, 1));
    // (added to the picture, but not by the additive mode: the pictures of the shore that the water mirrors leave that out,
    // js/r3-cityfloor.js shore, and these belong in it)
    const m = new THREE.ShaderMaterial({ uniforms: { uSelfK: S3.uSelfK, uH: { value: 900 } }, transparent: true, depthWrite: false, blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, fog: false,
      vertexShader: LOGV + `attribute vec4 aC; attribute float aS; varying vec4 vC; varying float vS; uniform float uSelfK, uH;
void main(){ vec4 e = modelViewMatrix * vec4(position, 1.0); float d = length(e.xyz), s = (aS > 0.0 ? aS : 0.95) * uH / d, m = 1.7; vS = aS; vC = vec4(aC.rgb, aC.a * exp(-d / 2600.0) * (aS > 0.0 ? smoothstep(260.0, 520.0, d) : smoothstep(10.0, 34.0, d) * min(1.0, s * s / (m * m) + 0.1))); gl_PointSize = clamp(s, m, aS > 0.0 ? 320.0 : 26.0); gl_Position = projectionMatrix * e; if (uSelfK > 0.45) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
#include <logdepthbuf_vertex>
}`,
      fragmentShader: LOGF + 'uniform float uSelfK; varying vec4 vC; varying float vS;\nvoid main(){\n#include <logdepthbuf_fragment>\n  float r2 = length(gl_PointCoord - 0.5) * 2.0; if (r2 > 1.0) discard; float k = vS > 0.0 ? 0.0045 * (1.0 - r2) * (1.0 - r2) : exp(-r2 * r2 * 9.0) + 0.12 * (1.0 - r2); gl_FragColor = vec4(vC.rgb * (vC.a * k * 2.2 * uSelfK * (1.0 - smoothstep(0.03, 0.45, uSelfK))), 1.0);\n  #include <tonemapping_fragment>\n  #include <colorspace_fragment>\n}' });
    const q = new THREE.Points(g, m); q.name = name; q.renderOrder = 2; q.frustumCulled = false; q.matrixAutoUpdate = false; q.onBeforeRender = rd => { m.uniforms.uH.value = rd.getDrawingBufferSize(DV).y; }; root.add(q); return P.length / 3;
  }
  F1.R3Harbour = C;
})(typeof window !== 'undefined' ? window : globalThis);
