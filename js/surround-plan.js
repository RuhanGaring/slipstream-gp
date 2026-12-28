// What stands on the ground js/surround.js laid out round a circuit of layout 12: the paddock, the stands, the yards and
// what is parked on them, the buildings, the lanes, poles and boards, and last of all what grows. Plain data on tr.s12,
// made once when the scenery is (js/render.js), drawn by js/r3-surround.js, js/r3-siteplan.js and js/render3d.js.
//
// Why each thing stands where it does is the point of it: lorries are parked in a row by whoever parked first, not every
// so many metres; a hall stands square to the road it was built from, not to the lap; a wood is one kind of tree planted
// in one year up to a line where the neighbour's begins (E:/f1/env/realenv/REPORT.md, rules 3 to 6, 8 and 11).
(function (G) {
  'use strict';
  const F1 = G.F1, U = F1.U, SR = F1.Surround, { stream, clear, inside } = SR, PI = Math.PI, D2R = PI / 180, mod = (k, N) => ((k % N) + N) % N;
  const SOLID = 1, ROAD = 2, PAVE = 4, TREE = 8;

  // ---------- what is taken ----------
  // Boxes { x, y, w, h, a } (w along the angle a), each once in a grid; asked whether another would touch them.
  function register() {
    const C = 32, cells = new Map(), all = []; let stamp = 0;
    const span = (b, m) => { const c = Math.abs(Math.cos(b.a || 0)), s = Math.abs(Math.sin(b.a || 0)), rx = (b.w * c + b.h * s) / 2 + m, ry = (b.w * s + b.h * c) / 2 + m; return [Math.floor((b.x - rx) / C), Math.floor((b.x + rx) / C), Math.floor((b.y - ry) / C), Math.floor((b.y + ry) / C)]; };
    const put = (b, t) => { const o = { x: b.x, y: b.y, w: b.w, h: b.h, a: b.a || 0, t, s: 0 }, [x0, x1, y0, y1] = span(o, 0); all.push(o); for (let i = x0; i <= x1; i++) for (let j = y0; j <= y1; j++) { const k = i * 65536 + j, l = cells.get(k); if (l) l.push(o); else cells.set(k, [o]); } return o; };
    const apart = (A, B, m) => { const dx = B.x - A.x, dy = B.y - A.y; for (const a of [A.a, A.a + PI / 2, B.a, B.a + PI / 2]) { const c = Math.cos(a), s = Math.sin(a), q = (o, r) => Math.abs(Math.cos(o.a) * c + Math.sin(o.a) * s) * o.w / 2 + Math.abs(-Math.sin(o.a) * c + Math.cos(o.a) * s) * o.h / 2 + r; if (Math.abs(dx * c + dy * s) > q(A, m) + q(B, 0)) return true; } return false; };
    const hit = (b, m, mask) => { const o = { x: b.x, y: b.y, w: b.w, h: b.h, a: b.a || 0 }, [x0, x1, y0, y1] = span(o, m); stamp++; for (let i = x0; i <= x1; i++) for (let j = y0; j <= y1; j++) { const l = cells.get(i * 65536 + j); if (l) for (const q of l) { if (!(q.t & mask) || q.s === stamp) continue; q.s = stamp; if (!apart(o, q, m)) return true; } } return false; };
    const on = (x, y, m, mask) => { const l0 = Math.floor((x - m) / C), l1 = Math.floor((x + m) / C), k0 = Math.floor((y - m) / C), k1 = Math.floor((y + m) / C); for (let i = l0; i <= l1; i++) for (let j = k0; j <= k1; j++) { const l = cells.get(i * 65536 + j); if (l) for (const q of l) { if (!(q.t & mask)) continue; const c = Math.cos(q.a), s = Math.sin(q.a), dx = x - q.x, dy = y - q.y, u = Math.max(0, Math.abs(dx * c + dy * s) - q.w / 2), v = Math.max(0, Math.abs(-dx * s + dy * c) - q.h / 2); if (u * u + v * v <= m * m) return true; } } return false; };
    return { put, hit, on, all };
  }
  const corners = (b, m) => { const c = Math.cos(b.a || 0), s = Math.sin(b.a || 0), u = b.w / 2 + (m || 0), v = b.h / 2 + (m || 0); return [[-u, -v], [u, -v], [u, v], [-u, v]].map(p => [b.x + p[0] * c - p[1] * s, b.y + p[0] * s + p[1] * c]); };

  // the sizes of the kit's things as they stand (m, along their own x and z): js/r3-kit.js
  const SIZE = { team_truck: [16.4, 3], motorhome: [12.3, 3], cabin: [6.5, 3.1], cabin_stack: [6.5, 3.6], marquee: [16.3, 10.5], medical_unit: [9.7, 5], recovery_truck: [8.1, 2.9], service_van: [6.1, 2.7], toilet_row: [4.8, 1.4], gazebo: [3.3, 3.3], generator: [2.1, 1.1], skip: [3.7, 2.1], wheelie_bin: [0.7, 0.9], concrete_block: [1.6, 0.9], water_barrier: [2.2, 0.6] };

  // (a generator, so that the loading screen goes on between its parts: half a second in all)
  function* planG(tr) {
    const S = tr.s12, P = tr.plan; if (!P || S.done) return S; S.done = 1;
    const q = S.q, ch = S.ch, Z = S.zones, sv = S.sv, N = tr.N, ds = tr.ds, L = tr.L, km = L / 1000, ps = S.ps, ms = m => Math.round(m / ds), O = register(), T = F1.Tracks;
    const old = ch.old, modern = q.place === 'modern' || q.place === 'airfield', desert = q.place === 'modern';
    S.pave = []; S.houses = []; S.props = []; S.poles = []; S.wires = []; S.boards = []; S.trees = []; S.stands = []; S.units = []; S.lanes = []; S.control = null; S.occ = O;
    const at = (sd, i, g) => { const k = mod(i, N), sg = sd ? 1 : -1, d = tr.barr[sd][k] + g; return [tr.x[k] + tr.nx[k] * sg * d, tr.y[k] + tr.ny[k] * sg * d]; };
    const head = i => { const k = mod(i, N); return Math.atan2(tr.ty[k], tr.tx[k]); };
    const waters = q.water.concat(P.water.filter(w => w.poly && w.z != null)), wet = (x, y, m) => waters.some(w => inside(w.poly, x, y) || (m && [[m, 0], [-m, 0], [0, m], [0, -m]].some(e => inside(w.poly, x + e[0], y + e[1]))));
    // (metres beyond the nearest barrier, kept by cells of 4 m: thousands of trees ask)
    const gapC = new Map(), gap = (x, y) => { const k = Math.floor(x / 4) * 65536 + Math.floor(y / 4); let v = gapC.get(k); if (v === undefined) gapC.set(k, v = clear(tr, (Math.floor(x / 4) + 0.5) * 4, (Math.floor(y / 4) + 0.5) * 4, 64)); return v; };
    // a box stands free: of every part of the lap by m metres, of water, of what is there already; on ground within lev
    const fits = (b, m, o) => {
      o = o || {}; const c = corners(b), pts = c.concat(o.big || Math.max(b.w, b.h) > 18 ? c.flatMap((p, k) => { const e = c[(k + 1) % 4], n = Math.ceil(Math.hypot(e[0] - p[0], e[1] - p[1]) / 9); return Array.from({ length: n - 1 }, (_, t) => [p[0] + (e[0] - p[0]) * (t + 1) / n, p[1] + (e[1] - p[1]) * (t + 1) / n]); }) : []); pts.push([b.x, b.y]);
      let lo = 1e9, hi = -1e9; for (const p of pts) { if (clear(tr, p[0], p[1], m + 3) < m || wet(p[0], p[1], 2)) return false; if (o.lev) { const h = tr.H2(p[0], p[1]); lo = Math.min(lo, h); hi = Math.max(hi, h); if (hi - lo > o.lev) return false; } }
      return !O.hit(b, o.g == null ? 0.8 : o.g, o.mask || SOLID | ROAD);
    };
    const ribbon = (pts, w, t) => { for (let k = 0; k + 1 < pts.length; k++) { const a = pts[k], b = pts[k + 1], l = Math.hypot(b[0] - a[0], b[1] - a[1]); if (l > 0.1) O.put({ x: (a[0] + b[0]) / 2, y: (a[1] + b[1]) / 2, w: l, h: w, a: Math.atan2(b[1] - a[1], b[0] - a[0]) }, t); } };
    const thin = (pts, m) => { const o = [pts[0]]; for (const p of pts) if (Math.hypot(p[0] - o[o.length - 1][0], p[1] - o[o.length - 1][1]) >= m) o.push(p); o.push(pts[pts.length - 1]); return o; };

    // ---- what the site plan has already ----
    for (const o of P.roads) ribbon(thin(o.pts, 12), (o.w || 6) + 1, ROAD); for (const [a, b] of P.runways) ribbon([a, b], 50, PAVE);
    for (const s of S.service) ribbon(thin(s.pts, 6), s.w + 0.8, ROAD);
    { const Y = P.yard, inY = b => Y && inside(Y.poly, b.xy[0], b.xy[1]); P.blocks = P.blocks.filter(b => { if (b.kind === 'rigs' || b.kind === 'marquee' || inY(b)) return false; const o = { x: b.xy[0], y: b.xy[1], w: b.w || 12, h: b.h || 9, a: (b.a || 0) * D2R }; if (!fits(o, 3, { mask: SOLID })) return false; O.put(o, SOLID); return true; });
      if (Y) P.clear = P.clear.filter(c => c.poly !== Y.poly); P.yard = null; }
    P.lots = P.lots.filter(b => { const o = { x: b.xy[0], y: b.xy[1], w: b.w, h: b.h, a: (b.a || 0) * D2R }; if (!fits(o, 5, { mask: SOLID })) return false; O.put(o, SOLID | PAVE); return true; });
    // (the older circuits' village, two streets crossing in a field: here one grows along the country road, below)
    P.marks.hamlet = 0;
    for (const [k, m] of Object.entries(P.marks)) if (m) O.put({ x: m.x, y: m.y, w: k === 'hamlet' ? 180 : k === 'wheel' ? 50 : 130, h: k === 'hamlet' ? 130 : k === 'wheel' ? 26 : 80, a: m.a || 0 }, SOLID);
    for (const s of P.spans) { const i = ms(s.s); for (const sd of [0, 1]) { const p = at(sd, i, 7); O.put({ x: p[0], y: p[1], w: 6, h: 18, a: head(i) }, SOLID); } }
    // the second lines, as things nothing may stand on
    for (const s of S.second) { const sg = s.side ? 1 : -1, pts = []; for (let e = 0; e <= s.n; e += 4) { const k = mod(s.i0 + e, N); pts.push([tr.x[k] + tr.nx[k] * sg * s.d[e], tr.y[k] + tr.ny[k] * sg * s.d[e]]); } if (pts.length > 1) ribbon(pts, 1, SOLID); }
    const publics = P.roads.filter(o => o.kind === 'public' || o.kind === 'service');
    const nearRoad = (x, y, R) => { let b = null; for (const o of publics) for (let k = 0; k + 1 < o.pts.length; k += 2) { const p = o.pts[k], d = Math.hypot(p[0] - x, p[1] - y); if (d < R && (!b || d < b.d)) { const e = o.pts[k + 1]; b = { d, p, a: Math.atan2(e[1] - p[1], e[0] - p[0]) }; } } return b; };
    // the way a thing stands: with the lap, with the road or the field it was built from, or as its own ground allowed
    const turn = (r, a0, x, y) => { const k = r.r(); if (k < 0.3) return a0 + r.R(-3, 3) * D2R; if (k < 0.6) { const n = nearRoad(x, y, 420); return (n ? n.a : a0 + r.sign() * r.R(8, 30) * D2R) + r.R(-4, 4) * D2R; } return a0 + r.sign() * r.R(16, 74) * D2R; };
    const paveKind = r => r.pick(q.place === 'modern' ? { asphalt: 6, concrete: 3, gravel: 1 } : q.place === 'airfield' ? { concrete: 6, asphalt: 3, gravel: 1 } : old ? { asphalt: 2, worn: 5, gravel: 3, concrete: 1 } : { asphalt: 5, worn: 3, gravel: 1.4, concrete: 1 });
    // a paved piece: two edges of as many points each, from one to the other
    const pave = (A, B, kind, a) => { const o = { L: A, R: B, poly: A.concat(B.slice().reverse()), kind, a: a || 0 }; S.pave.push(o); for (let k = 0; k + 1 < A.length; k++) { const x = (A[k][0] + A[k + 1][0] + B[k][0] + B[k + 1][0]) / 4, y = (A[k][1] + A[k + 1][1] + B[k][1] + B[k + 1][1]) / 4, l = Math.hypot(A[k + 1][0] - A[k][0], A[k + 1][1] - A[k][1]), v = Math.hypot(B[k][0] - A[k][0], B[k][1] - A[k][1]); O.put({ x, y, w: v, h: l, a: Math.atan2(B[k][1] - A[k][1], B[k][0] - A[k][0]) }, PAVE); } return o; };
    const paveBox = (b, kind) => { const c = corners(b), n = Math.max(1, Math.ceil(b.w / 25)), l = (p, e) => Array.from({ length: n + 1 }, (_, t) => [p[0] + (e[0] - p[0]) * t / n, p[1] + (e[1] - p[1]) * t / n]); return pave(l(c[0], c[1]), l(c[3], c[2]), kind, b.a); };
    // a lane from a to b, straight or with one bend, kept only where a car could drive it
    const lane = (pts, w, kind, o) => {
      o = o || {}; const C = []; for (let k = 0; k + 1 < pts.length; k++) { const a = pts[k], b = pts[k + 1], l = Math.hypot(b[0] - a[0], b[1] - a[1]), n = Math.max(1, Math.round(l / 5)); for (let t = k ? 1 : 0; t <= n; t++) C.push([a[0] + (b[0] - a[0]) * t / n, a[1] + (b[1] - a[1]) * t / n]); }
      let len = 0; for (let k = 0; k < C.length; k++) { const p = C[k]; if (k) len += Math.hypot(p[0] - C[k - 1][0], p[1] - C[k - 1][1]); if (len > (o.from || 0) && clear(tr, p[0], p[1], w / 2 + 4) < w / 2 + 1.4) return null; if (wet(p[0], p[1], w / 2 + 1) || O.on(p[0], p[1], w / 2 + 0.6, SOLID)) return null; }
      // (its corners rounded, as a lorry takes them)
      const Q = C.map((p, k) => { let x = 0, y = 0, n = 0; for (let e = -2; e <= 2; e++) { const v = C[U.clamp(k + (k && k < C.length - 1 ? e : 0), 0, C.length - 1)]; x += v[0]; y += v[1]; n++; } return [x / n, y / n]; });
      const A = [], B = []; Q.forEach((p, k) => { const a = Q[Math.max(0, k - 1)], b = Q[Math.min(Q.length - 1, k + 1)], l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, nx = -(b[1] - a[1]) / l, ny = (b[0] - a[0]) / l, e = k === 0 || k === Q.length - 1 ? 1.5 : k === 1 || k === Q.length - 2 ? 0.5 : 0; A.push([p[0] - nx * (w / 2 + e), p[1] - ny * (w / 2 + e)]); B.push([p[0] + nx * (w / 2 + e), p[1] + ny * (w / 2 + e)]); });
      const s = pave(A, B, kind, Math.atan2(Q[Q.length - 1][1] - Q[0][1], Q[Q.length - 1][0] - Q[0][0])); s.lane = 1; ribbon(Q, w + 0.6, ROAD); S.lanes.push({ pts: Q, w }); return s;
    };
    // from a point, a way out to the nearest road it can reach; else a stub of its own to a field gate
    const wayOut = (r, p, dir, kind, stub) => {
      const w = r.R(4.8, 7.6), c = []; for (const o of publics) for (let k = 0; k < o.pts.length; k += 3) { const e = o.pts[k], d = Math.hypot(e[0] - p[0], e[1] - p[1]); if (d > 14 && d < 330) c.push([d * (1 + 0.3 * r.r()), e]); } c.sort((a, b) => a[0] - b[0]);
      for (let k = 0; k < Math.min(c.length, 40); k += 5) { const e = c[k][1], bend = r.R(-0.16, 0.16), m = [(p[0] + e[0]) / 2 - (e[1] - p[1]) * bend, (p[1] + e[1]) / 2 + (e[0] - p[0]) * bend], s = lane([p, m, e], w, kind); if (s) return s; }
      for (let t = 0; t < 4 && stub; t++) { const a = dir + r.sign() * r.R(0, 45) * D2R, l = r.R(35, 110), s = lane([p, [p[0] + Math.cos(a) * l, p[1] + Math.sin(a) * l]], w, kind); if (s) return s; }
      return null;
    };
    const prop = (a, x, y, h, o) => { S.props.push(Object.assign({ a, x, y, h }, o || {})); };
    const house = (kind, b, hgt, r, o) => { const e = Object.assign({ kind, x: b.x, y: b.y, w: b.w, h: b.h, a: b.a, hgt, seed: Math.floor(r.r() * 1e6) }, o || {}); S.houses.push(e); O.put(b, SOLID); return e; };

    // ---- groups of things, as they are parked ----
    // Each gives its things in its own frame: u along, v across, a the turn of the thing.
    const GROUP = {
      lorries(r) { const n = Math.round(r.ln(4, 0.45, 2, 9)), pitch = r.R(3.7, 5.4), slant = r.yes(0.3) ? r.sign() * r.R(20, 50) * D2R : 0, main = r.pick({ team_truck: 6, motorhome: 2.4, recovery_truck: 1 }), o = []; for (let k = 0; k < n; k++) { if (r.yes(0.1)) continue; const a = r.yes(0.72) ? main : r.of(['team_truck', 'motorhome', 'recovery_truck', 'service_van']); o.push({ a, u: (k - (n - 1) / 2) * pitch / Math.cos(slant), v: r.R(-0.9, 0.9), t: PI / 2 + slant + r.R(-1.6, 1.6) * D2R + (r.yes(0.12) ? PI : 0), s: [r.R(0.78, 1.05), r.R(0.96, 1.05), 1] }); } return o; },
      cabins(r) { const n = Math.round(r.ln(4, 0.5, 2, 10)), o = [], side = r.yes(0.4), arm = r.yes(0.5) ? Math.ceil(n * r.R(0.4, 0.7)) : n; let u = 0, v = 0; for (let k = 0; k < n; k++) { const s = r.of([0.52, 0.78, 1, 1.16, 1.32]) * r.R(0.93, 1.07), a = r.yes(0.2) ? 'cabin_stack' : 'cabin', l = SIZE[a][0] * s; if (k === arm) { u += side ? 1.6 : 2; v = 4.4; } if (k < arm) { if (side) { o.push({ a, u, v: (1 - s) * 3 * r.sign() * 0.5, t: PI / 2 + r.R(-1.5, 1.5) * D2R, s: [s, r.R(0.94, 1.06), r.R(0.94, 1.06)] }); u += r.R(3.5, 4.6); } else { o.push({ a, u: u + l / 2, v: r.R(-0.3, 0.3), t: r.R(-1.5, 1.5) * D2R, s: [s, r.R(0.94, 1.06), r.R(0.94, 1.06)] }); u += l + r.R(0.3, 2.4); } } else { o.push({ a, u, v: v + l / 2, t: PI / 2 + r.R(-2, 2) * D2R, s: [s, r.R(0.94, 1.06), 1] }); v += l + r.R(0.3, 1.6); } } o.push({ a: 'generator', u: -2.4, v: r.R(-1, 1), t: r.R(0, 3), s: 1 }); if (r.yes(0.5)) o.push({ a: 'skip', u: u + 5, v: 3, t: r.R(-0.5, 0.5), s: 1 }); return o; },
      tents(r) { const n = 1 + (r.yes(0.35) ? 1 : 0), o = []; for (let k = 0; k < n; k++) o.push({ a: 'marquee', u: k * r.R(18, 22), v: r.R(-2, 2), t: r.R(-2, 2) * D2R, s: [r.R(0.6, 1.15), r.R(0.85, 1.05), r.R(0.7, 1.05)] }); for (let k = 0, m = Math.floor(r.R(1, 4)); k < m; k++) o.push({ a: 'gazebo', u: -9 + k * r.R(3.8, 5), v: 8.5 + r.R(-0.8, 0.8), t: r.R(-8, 8) * D2R, s: r.R(0.9, 1.3) }); o.push({ a: 'generator', u: -11, v: r.R(-3, 3), t: r.R(0, 1.6), s: 1 }); return o; },
      stores(r) { const o = [], n = Math.round(r.R(2, 6)); let u = 0; for (let k = 0; k < n; k++) { const l = r.of([6.06, 6.06, 12.19, 3.0, 9.1]); o.push({ a: '#box', u: u + 1.3, v: r.R(-0.7, 0.7), t: PI / 2 + r.R(-3, 3) * D2R, w: l, h: 2.44, hgt: 2.6 }); u += r.yes(0.3) ? r.R(4, 7) : r.R(2.6, 3.1); } const m = Math.round(r.R(3, 9)); for (let k = 0; k < m; k++) o.push({ a: r.yes(0.75) ? 'concrete_block' : 'water_barrier', u: k * 1.95, v: 8.5 + r.R(-0.2, 0.2), t: r.R(-6, 6) * D2R, s: 1 }); if (r.yes(0.6)) o.push({ a: '#tyres', u: u + 3, v: 2, t: r.R(-0.2, 0.2), w: r.R(3, 8), h: 2.2, hgt: r.R(1.3, 2.2) }); return o; },
      vans(r) { const n = Math.round(r.R(3, 8)), p = r.R(2.9, 3.6), o = []; for (let k = 0; k < n; k++) if (!r.yes(0.15)) o.push({ a: r.pick({ service_van: 6, medical_unit: 0.6, recovery_truck: 1.2 }), u: (k - n / 2) * p * 1.15, v: r.R(-0.5, 0.5), t: PI / 2 + r.R(-3, 3) * D2R + (r.yes(0.3) ? PI : 0), s: [r.R(0.82, 1.12), r.R(0.88, 1.12), r.R(0.95, 1.05)] }); return o; },
    };
    // lays a group at x, y turned by a if every one of its things finds room inside the paved piece (or on open ground)
    const setGroup = (r, kind, x, y, a, poly, m) => {
      const l = GROUP[kind](r), c = Math.cos(a), s = Math.sin(a), out = []; if (!l.length) return 0; let u0 = 0, v0 = 0; for (const e of l) { u0 += e.u / l.length; v0 += e.v / l.length; }
      for (const e of l) { const z = SIZE[e.a] || [e.w, e.h], sc = e.s == null ? [1, 1, 1] : Array.isArray(e.s) ? e.s : [e.s, e.s, e.s], u = e.u - u0, v = e.v - v0; out.push({ e, b: { x: x + u * c - v * s, y: y + u * s + v * c, w: z[0] * sc[0], h: z[1] * sc[2], a: a + e.t } }); }
      let ok = 0; for (const o of out) { o.ok = (!poly || corners(o.b).every(p => inside(poly, p[0], p[1]))) && fits(o.b, m == null ? 3 : m, { g: 0.35, lev: 1.6 }); ok += o.ok ? 1 : 0; } if (ok < Math.max(1, out.length * 0.6)) return 0;
      for (const o of out) { if (!o.ok) continue; O.put(o.b, SOLID); if (o.e.a[0] === '#') S.houses.push({ kind: o.e.a === '#box' ? 'container' : 'tyres', x: o.b.x, y: o.b.y, w: o.b.w, h: o.b.h, a: o.b.a, hgt: o.e.hgt, seed: Math.floor(r.r() * 1e6) }); else prop(o.e.a, o.b.x, o.b.y, o.b.a, { s: o.e.s, v: Math.floor(r.r() * 4), c: o.e.a === 'team_truck' ? r.of(['#d9d9d4', '#1c2430', '#8f1d22', '#23406f', '#3b4146', '#c9cdd0', '#1f5a45', '#b8a24a']) : null }); }
      return ok;
    };
    const fill = (r, poly, a0, share, kinds) => { let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9, A = 0; poly.forEach((p, k) => { const e = poly[(k + 1) % poly.length]; A += p[0] * e[1] - e[0] * p[1]; x0 = Math.min(x0, p[0]); x1 = Math.max(x1, p[0]); y0 = Math.min(y0, p[1]); y1 = Math.max(y1, p[1]); }); A = Math.abs(A) / 2; let want = Math.max(1, Math.round(A / 1000 * share)), n = 0; const aG = turn(r, a0, (x0 + x1) / 2, (y0 + y1) / 2); for (let t = 0, T = Math.max(46, Math.min(260, want * 5)); t < T && want > 0; t++) { const x = r.R(x0, x1), y = r.R(y0, y1); if (!inside(poly, x, y)) continue; const m = setGroup(r, r.pick(kinds), x, y, r.yes(0.55) ? aG + (r.yes(0.4) ? PI / 2 : 0) : turn(r, a0, x, y), poly); if (m) { n += m; want--; } } return n; };

    for (const f of [paddock, stands, yards, village, buildings, outer, neighbours, widen, lanesOut, waysIn, oldTrack, loose, furniture]) { const g = f(); if (g) yield* g; yield 'surroundings'; } yield* grow();
    // (the site plan's own lists now hold what is left of them: js/render.js reads those)
    // (how far off a tree is still a model and not its picture: 125 m, less where the lap runs through thick woods, so that
    // some 230 trees at most are models at four places out of five; js/r3-eztree.js draws those in front of the camera)
    { const n = []; for (let q = 0; q < 60; q++) { const i = Math.floor(q * N / 60), x = tr.x[i], y = tr.y[i]; let c = 0; for (const t of S.trees) if (!t.shrub && Math.abs(t.x - x) < 125 && Math.abs(t.y - y) < 125 && Math.hypot(t.x - x, t.y - y) < 125) c++; n.push(c); } n.sort((a, b) => a - b); S.treeR = Math.round(U.clamp(125 * Math.sqrt(230 / Math.max(1, n[48])), 85, 125)); }
    P.stands = []; P.belt = 0; P.woods = P.woods; for (const o of S.pave) P.clear.push({ poly: o.poly, only: 'fields' });
    return S;

    // ---------- the paddock ----------
    // Five ways a paddock has grown: a rectangle laid out in one go, a small town in the infield, one squeezed between two
    // parts of the lap, one in a wood, an old one with a new half.
    function* paddock() {
      const r = stream(tr.id, 'paddock'), sg = ps ? 1 : -1, off = tr.pit.off, back = tr.pit.lane / 2 + 17, bs = tr.pit.boxS, i0 = ms(L + Math.min(...bs.map(s => (s > L / 2 ? s - L : s)))), i1 = ms(L + Math.max(...bs.map(s => (s > L / 2 ? s - L : s))));
      const lat = (s, d) => { const k = mod(ms(s), N), o = isNaN(off[k]) ? tr.barr[ps][k] + 10 : Math.abs(off[k]) + back; return T.pointAt(tr, mod(s, L), sg * (o + d)).slice(0, 2); };
      // how deep it may be, every 15 m
      const deep = s => { let d = 6; for (; d < 170; d += 6) { const p = lat(s, d); if (clear(tr, p[0], p[1], 14) < 9 || wet(p[0], p[1], 6)) break; } return d - 6; };
      const sA = i0 * ds - L, sB = i1 * ds - L, room = []; for (let s = sA - 130; s <= sB + 130; s += 15) room.push([s, deep(s)]); const med = room.map(o => o[1]).sort((a, b) => a - b)[room.length >> 1];
      const type = S.paddock = med < 70 ? 'squeezed' : (Z.wood[ps][Z.nb - 8] || q.place === 'forest') && r.yes(0.6) ? 'wood' : q.place === 'modern' ? 'rectangle' : q.place === 'airfield' ? r.pick({ rectangle: 2, oldnew: 1 }) : old ? r.pick({ oldnew: 3, town: 2 }) : r.pick({ rectangle: 1.4, town: 3, oldnew: 1.4 });
      const D = Math.min(med, { rectangle: r.R(90, 150), squeezed: r.R(28, 62), wood: r.R(60, 110), town: r.R(70, 130), oldnew: r.R(70, 120) }[type]);
      let a = sA - r.R(10, type === 'rectangle' ? 130 : 80), b = sB + r.R(4, type === 'rectangle' ? 110 : 60); const lim = s => { let m = 170; for (const o of room) if (Math.abs(o[0] - s) < 12) m = Math.min(m, o[1]); return m; };
      // the paved ground: straight at the garages, its back a line of its own (never past the room there is)
      const kind = q.place === 'airfield' ? 'concrete' : old && type !== 'oldnew' ? 'worn' : 'asphalt', tilt = type === 'rectangle' ? 0 : r.R(-0.22, 0.22), A = [], B = [], n = Math.max(4, Math.round((b - a) / 14));
      for (let k = 0; k <= n; k++) { const s = a + (b - a) * k / n, d = Math.max(10, Math.min(lim(s) - 1, D * (1 + tilt * (k / n - 0.5) * 2) + (type === 'town' || type === 'wood' ? 9 * Math.sin(k * 1.7 + D) : 0))); A.push(lat(s, -14)); B.push(lat(s, d)); }
      const yard = pave(A, B, kind, head(i0)), poly = yard.poly; S.pads = [yard];
      // the teams' units, each the size its team built it
      const h0 = head(ms((sA + sB) / 2 + L)), teams = F1.Data.TEAMS, want = type === 'squeezed' ? 10 : Math.round(r.R(7, 10)), rows = type === 'rectangle' || (type === 'oldnew' && r.yes(0.5)) ? 2 : 1, laneW = r.R(8, 12), order = teams.map((_, k) => k); if (r.yes(0.4)) order.reverse();
      const free = [], per = Math.ceil(want / rows), step = (sB - sA + 16) / Math.max(1, per - (rows > 1 ? 0 : 1)); let made = 0;
      for (let k = 0; k < want; k++) {
        yield 'paddock';
        const row = rows > 1 ? Math.floor(k / per) : 0, w = r.R(9.5, 14.5), d = r.R(8.5, 13), fl = r.pick({ 1: old ? 3 : 1, 2: 4, 3: old ? 0.4 : 2 }) * 1, L0 = type === 'town' && k >= per * 0.62; // (a town's row turns the corner)
        let p, h; const u = sA - 8 + step * (k % per + 0.5) + r.R(-1.2, 1.2);
        if (L0) { const e = k - Math.ceil(per * 0.62); p = lat(sA + step * per * 0.62 + 10, 16 + e * (w + 4.5)); h = h0 + PI / 2; } else { p = lat(u, 10 + d / 2 + row * (laneW + 13) + (type === 'oldnew' ? 5 * Math.sin(k) : r.R(-0.7, 0.7))); h = h0 + (row ? PI : 0); }
        const box = { x: p[0], y: p[1], w, h: d, a: h }; if (!corners(box).every(c => inside(poly, c[0], c[1])) || !fits(box, 5, { g: 1.1, mask: SOLID })) continue;
        S.units.push({ x: p[0], y: p[1], h, w, d, floors: fl, team: order[k % teams.length], kind: r.pick({ pit: 5, glass: 2, brick: old ? 1.5 : 0 }) }); O.put(box, SOLID); made++; free.push(p);
      }
      yield 'paddock';
      // race control: at the head of the garages, in their middle or behind them
      { const w = r.pick({ head: 3, tail: 2, mid: 2 }), c = w === 'mid' ? [[(sA + sB) / 2 + r.R(-20, 20), 8 + 13 + laneW + 14]] : w === 'head' ? [[sB + 26, 0], [sB + 34, 14], [sA - 26, 4]] : [[sA - 26, 0], [sA - 34, 14], [sB + 26, 4]]; for (const [s, d] of c.concat([[sB + 28, 26], [sA - 28, 26]])) { const p = lat(s, d), b2 = { x: p[0], y: p[1], w: 19.4, h: 17.4, a: h0 }; if (fits(b2, 5, { g: 1 })) { S.control = { x: p[0], y: p[1], h: h0 }; O.put(b2, SOLID); break; } } }
      // (a drive the site plan ran through here is part of the yard now: it ends at its edge)
      P.roads = P.roads.flatMap(o => { if (o.kind === 'public') return [o]; const out = []; let cur = []; for (const p of o.pts) { if (!inside(poly, p[0], p[1])) cur.push(p); else { if (cur.length > 2) out.push(Object.assign({}, o, { pts: cur })); cur = []; } } if (cur.length === o.pts.length) return [o]; if (cur.length > 2) out.push(Object.assign({}, o, { pts: cur })); return out; });
      // the old race office, a press building, a garage for the ambulances: at the ends, not in line
      const extra = type === 'squeezed' ? 1 : type === 'rectangle' ? 3 : 4, mix = old ? { house: 3, block: 2, shed: 2, hall: 1 } : { block: 4, hall: 2, shed: 1 };
      for (let k = 0, got = 0; k < 40 && got < extra; k++) { const s = r.yes(0.6) ? (r.yes(0.5) ? a - r.R(0, 40) : b + r.R(0, 40)) : r.R(a, b), d = r.R(6, D + 14), p = lat(s, d), kd = r.pick(mix), w = kd === 'hall' ? r.R(26, 52) : kd === 'block' ? r.R(16, 40) : r.R(10, 22), h = kd === 'hall' ? r.R(16, 30) : r.R(8, 14), bx = { x: p[0], y: p[1], w, h, a: turn(r, h0, p[0], p[1]) }; if (!fits(bx, 6, { g: 3, lev: 2.2, mask: SOLID | ROAD })) continue; house(kd, bx, kd === 'hall' ? r.R(6, 9.5) : kd === 'block' ? r.of([3.6, 6.9, 6.9, 10.2]) : kd === 'house' ? r.of([5.6, 8.4]) : 3, r); got++; }
      yield 'paddock';
      // each team's lorries side by side in one rank behind the units, tails to them, with the gaps the teams left
      if (type !== 'squeezed' && D > 48) {
        const d0 = 10 + 13 + (rows - 1) * (laneW + 13) + laneW + r.R(1, 5), slant = r.yes(0.25) ? r.sign() * r.R(12, 32) * D2R : 0; let u = sA - r.R(0, 14);
        for (let k = 0; k < teams.length && u < sB + 16; k++) { const n = r.of([1, 2, 2, 2, 3]), col = r.of(['#d9d9d4', '#1c2430', '#8f1d22', '#23406f', '#3b4146', '#c9cdd0', '#1f5a45', '#b8a24a']); for (let e = 0; e < n; e++) { const p = lat(u, d0 + 8.6 + r.R(-0.5, 0.5)), bx = { x: p[0], y: p[1], w: SIZE.team_truck[0], h: SIZE.team_truck[1], a: h0 + PI / 2 + slant + r.R(-1, 1) * D2R + (r.yes(0.08) ? PI : 0) }; u += r.R(3.7, 4.5) / Math.cos(slant); if (!corners(bx).every(c => inside(poly, c[0], c[1])) || !fits(bx, 3, { g: 0.35, lev: 1.6, mask: SOLID })) continue; prop('team_truck', p[0], p[1], bx.a, { s: [r.R(0.86, 1.03), 1, 1], v: Math.floor(r.r() * 4), c: col }); O.put(bx, SOLID); } u += r.R(2, 11); }
      }
      yield 'paddock';
      // the rest of them by groups; where there is no room they stand outside, on the next yard
      fill(r, poly, h0, type === 'squeezed' ? 0.9 : 1.15 * U.clamp(ch.trucks / 6, 1, 1.6), { lorries: 3.2, cabins: 1.8, tents: 1.9, vans: 1.8, stores: 0.5 });
      yield 'paddock';
      if (type === 'wood' || type === 'town') for (let k = 0; k < (type === 'wood' ? 22 : 9); k++) { const p = lat(r.R(a, b), r.R(D * 0.7, D)); if (inside(poly, p[0], p[1]) && !O.on(p[0], p[1], 3.2, SOLID | ROAD)) { (S.court = S.court || []).push(p); O.put({ x: p[0], y: p[1], w: 1.2, h: 1.2 }, TREE); } }
      // (its road out)
      const e = lat(r.yes(0.5) ? a + 12 : b - 12, D * 0.8); wayOut(r, e, h0 + sg * PI / 2, 'asphalt', 0);
    }

    // ---------- the stands ----------
    // Straight, as they are built, one or a few to a zone, each its own distance back and turned a little to what it looks
    // at; behind it a paved strip with the stalls, the toilets and the way in.
    function stands() {
      const r = stream(tr.id, 'stands'), SEG = 8; let run = 0;
      for (const sd of [0, 1]) for (const z of Z.list[sd]) {
        if (z.k !== 'stand') continue; const sg = sd ? 1 : -1, kd = r.yes(0.7) ? ch.standKind : r.of(['roof', 'open', 'canopy']); let s = z.s0 + r.R(0, 10); const end = z.s0 + z.len;
        while (end - s >= 17) {
          let l = z.main ? r.R(62, 120) : r.ln(46, 0.42, 18, 140); l = Math.min(l, end - s); if (end - s - l < 24) l = end - s; const n = Math.max(2, Math.floor(l / SEG)); l = n * SEG;
          const rows = z.main ? 0 : r.of(kd === 'roof' ? [8, 10, 10, 12, 14] : kd === 'open' ? [6, 8, 8, 10, 12] : [6, 8, 10]), dep = z.main ? 19 : rows * 0.82 + 4.4, a = at(sd, ms(s), 0), b = at(sd, ms(s + l), 0), g = z.main ? r.R(7.5, 12) : r.yes(0.16) ? r.R(24, 38) : r.R(9, 20), an = Math.atan2(b[1] - a[1], b[0] - a[0]) + (r.yes(0.45) ? 0 : r.R(-11, 11) * D2R), c = Math.cos(an), e = Math.sin(an), ox = -e * sg, oy = c * sg, mx = (a[0] + b[0]) / 2, my = (a[1] + b[1]) / 2; let done = 0;
          for (const more of [0, 3, 7, 12, 18, 26]) {
            // (out until its whole front is far enough behind the barrier and the marshals' road)
            let push = g + more; for (let t = 0; t < 4; t++) { let need = 0; for (let u = -l / 2; u <= l / 2 + 0.1; u += l / Math.ceil(l / 7)) { const x = mx + c * u + ox * push, y = my + e * u + oy * push; need = Math.max(need, Math.min(g, 7) - clear(tr, x, y, 12)); } if (need < 0.1) break; push += need; }
            const cx = mx + ox * (push + dep / 2), cy = my + oy * (push + dep / 2), bx = { x: cx, y: cy, w: l + 2, h: dep + 1.5, a: an }; if (push > 60 || !fits(bx, 4.5, { g: 1.2, big: 1 })) continue;
            run++; const seed = Math.floor(r.r() * 1e6), segs = []; for (let k = 0; k < n; k++) { const u = (k + 0.5) * SEG - l / 2; segs.push({ x: mx + c * u + ox * (push + 6.3), y: my + e * u + oy * (push + 6.3), h: an }); }
            S.stands.push({ side: sg, segs, n, seed, main: !!z.main && !S.stands.some(o => o.main), kind: kd, rows, run }); O.put(bx, SOLID); done = 1; behindStand(r, cx, cy, an, ox, oy, l, dep, sd, s, z); break;
          }
          s += done ? l + (r.yes(0.35) ? r.R(4, 9) : r.R(12, 34)) : 16;
        }
      }
    }
    function behindStand(r, cx, cy, an, ox, oy, l, dep, sd, s, z) {
      const w = r.R(8, 19), kl = l * r.R(0.75, 1.15), v0 = dep / 2 + 1.4, b = { x: cx + ox * (v0 + w / 2), y: cy + oy * (v0 + w / 2), w: kl, h: w, a: an }; if (!fits(b, 4, { mask: SOLID, g: 0.3, big: 1 })) return;
      if (r.yes(0.82)) paveBox(b, old && r.yes(0.5) ? 'gravel' : paveKind(r)); const c = Math.cos(an), e = Math.sin(an);
      let u = -kl / 2 + r.R(2, 8); const m = Math.round(r.ln(4, 0.4, 2, 8)); for (let k = 0; k < m && u < kl / 2 - 3; k++) { const t = r.pick({ stall: 5, gazebo: 2.4, toilet_row: 1.8, cabin: 0.8, wheelie_bin: 1 }), z2 = t === 'stall' ? [r.R(3.2, 6.4), 2.3] : SIZE[t], v = v0 + w - z2[1] / 2 - r.R(0.2, 1.4), p = { x: cx + c * (u + z2[0] / 2) + ox * v, y: cy + e * (u + z2[0] / 2) + oy * v, w: z2[0], h: z2[1], a: an + (sd ? PI : 0) + r.R(-3, 3) * D2R }; if (fits(p, 3, { g: 0.3 })) { if (t === 'stall') house('stall', p, r.R(2.4, 2.9), r); else { O.put(p, SOLID); prop(t, p.x, p.y, p.a + PI, { v: Math.floor(r.r() * 4) }); } } u += z2[0] + (r.yes(0.6) ? r.R(0.4, 2.2) : r.R(5, 14)); }
      // (and the way people came: to the road, or off across the grass to where they parked)
      if (r.yes(0.7)) wayOut(r, [cx + ox * (v0 + w - 1) + c * kl * r.R(-0.4, 0.4), cy + oy * (v0 + w - 1) + e * kl * r.R(-0.4, 0.4)], Math.atan2(oy, ox), old ? 'gravel' : 'worn', r.yes(0.4));
    }

    // ---------- the yards ----------
    function* yards() {
      const r = stream(tr.id, 'yards');
      for (const sd of [0, 1]) for (const z of Z.list[sd]) { if (z.k === 'yard' || z.k === 'build') yield 'surroundings';
        if (z.k !== 'yard') continue; const i0 = ms(z.s0), n = ms(z.len), m = Math.max(3, Math.round(z.len / 9)), fr = Math.min(...Array.from({ length: z.n }, (_, e) => Z.free[sd][mod(z.a + e, Z.nb)]));
        const cut = [r.R(0, 0.12), r.R(0, 0.12)], g0 = r.R(3.4, 9.5), d0 = Math.min(fr - 7, r.ln(58, 0.42, 28, 135)), d1 = Math.min(fr - 7, d0 * r.R(0.62, 1.45)), F = [];
        for (let k = 0; k <= m; k++) { const i = i0 + Math.round(n * (cut[0] + (1 - cut[0] - cut[1]) * k / m)), j = mod(i, N), o = sv.off[sd][j]; F.push(at(sd, i, isNaN(o) ? g0 : Math.max(3, o - sv.wd[sd][j] / 2 + 0.4))); }
        // (as deep as it wants to be, or less where a bend, a stand or the next part of the lap is in the way)
        let a, b, B, ok = 0; const o3 = (p, q2, e) => (q2[0] - p[0]) * (e[1] - p[1]) - (q2[1] - p[1]) * (e[0] - p[0]), s2 = sd ? 1 : -1;
        for (const f of [1, 0.68, 0.45, 0.3]) { a = at(sd, i0 + Math.round(n * cut[0]), Math.max(16, d0 * f)); b = at(sd, i0 + Math.round(n * (1 - cut[1])), Math.max(16, d1 * f)); B = F.map((_, k) => [a[0] + (b[0] - a[0]) * k / m, a[1] + (b[1] - a[1]) * k / m]);
          if (B.some((p, k) => clear(tr, p[0], p[1], 8) < 5 || wet(p[0], p[1], 3) || Math.hypot(p[0] - F[k][0], p[1] - F[k][1]) < 9 || O.on((p[0] + F[k][0]) / 2, (p[1] + F[k][1]) / 2, 3, SOLID) || (k < m && (o3(F[k], F[k + 1], B[k + 1]) * s2 <= 1 || o3(F[k], B[k + 1], p) * s2 <= 1)))) continue; ok = 1; break; }
        if (!ok) continue;
        const kind = paveKind(r), Y = pave(F, B, kind, Math.atan2(b[1] - a[1], b[0] - a[0])); z.yard = Y; const h = head(i0 + (n >> 1));
        const mix = { lorries: 2.2, cabins: 2.6 * U.clamp(ch.cabins / 10, 0.5, 2), stores: 2.2, vans: 1.6, tents: 1 };
        // (a yard with a building of its own on one edge, as often as not; what is stored there, by groups; or left empty)
        if (r.yes(0.42)) for (let t = 0; t < 14; t++) { const k = r.r(), big = r.yes(0.6), w = big ? r.R(20, 44) : r.R(7, 16), hh = big ? r.R(13, 24) : r.R(4.5, 9), p = [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k], c = Y.poly.reduce((s, e) => [s[0] + e[0] / Y.poly.length, s[1] + e[1] / Y.poly.length], [0, 0]), an = r.yes(0.7) ? Y.a + r.R(-2, 2) * D2R : turn(r, h, p[0], p[1]), f = r.R(-0.1, 0.3), bx = { x: p[0] + (c[0] - p[0]) * f, y: p[1] + (c[1] - p[1]) * f, w, h: hh, a: an }; if (!fits(bx, 6, { g: 1.5, lev: 2.5 })) continue; house(big ? r.pick({ hall: 4, barn: old ? 2 : 0.5, block: 1 }) : r.pick({ shed: 3, hut: 3, block: 1 }), bx, big ? r.R(5.5, 9.5) : r.R(2.7, 4.4), r); break; }
        if (r.yes(0.86)) fill(r, Y.poly, h, r.R(0.55, 1.5), mix);
        const e = B[Math.floor(r.r() * B.length)]; if (r.yes(0.75)) wayOut(r, e, Math.atan2(B[m >> 1][1] - F[m >> 1][1], B[m >> 1][0] - F[m >> 1][0]), kind === 'gravel' ? 'gravel' : 'worn', r.yes(0.5));
      }
    }

    // ---------- the village ----------
    // On the country road, where it passes the circuit: houses along both sides, each as far back as its owner liked, closer
    // together in the middle than at the ends, a green with old trees and a church, a lane or two off the road with a few
    // more, gardens, hedges and sheds behind them, a farm at one end. Where no road passes near enough there is none.
    function* village() {
      const r = stream(tr.id, 'village'), C = [], T3 = S.garden = []; S.village = 0; if (desert) return; const woods = P.woods.filter(w => w.grid == null).map(w => w.poly), inW = (x, y) => woods.some(w => inside(w, x, y));
      for (const o of publics) { if (o.kind !== 'public' || o.pts.length < 60) continue; const S0 = [0]; for (let k = 1; k < o.pts.length; k++) S0.push(S0[k - 1] + Math.hypot(o.pts[k][0] - o.pts[k - 1][0], o.pts[k][1] - o.pts[k - 1][1])); const l = S0[S0.length - 1]; for (let k = 0; k < o.pts.length; k += 8) { if (S0[k] < 150 || l - S0[k] < 150) continue; const p = o.pts[k], d = clear(tr, p[0], p[1], 330); if (d < 55 || d >= 325) continue; C.push({ o, S0, k, w: Math.exp(-(((d - 140) / 80) ** 2)) * (0.35 + 0.65 * r.r()) }); } }
      C.sort((a, b) => b.w - a.w); yield 'surroundings'; let V = null, on;
      // (a point of the road u metres from the middle, and the way it runs there)
      const road = (pts, S0, c) => u => { let k = c; const s = S0[c] + u; while (k > 0 && S0[k] > s) k--; while (k < pts.length - 2 && S0[k + 1] < s) k++; const a = pts[k], b = pts[k + 1], t = U.clamp((s - S0[k]) / (S0[k + 1] - S0[k] || 1), 0, 1); return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, Math.atan2(b[1] - a[1], b[0] - a[0])]; };
      for (const c of C.slice(0, 24)) { on = road(c.o.pts, c.S0, c.k); let free = 0, lo = 1e9, hi = -1e9; for (let u = -100; u <= 100; u += 20) { const p = on(u), h = tr.H2(p[0], p[1]); lo = Math.min(lo, h); hi = Math.max(hi, h); for (const s of [-1, 1]) { const x = p[0] - Math.sin(p[2]) * s * 15, y = p[1] + Math.cos(p[2]) * s * 15; if (!inW(x, y) && fits({ x, y, w: 12, h: 10, a: p[2] }, 24, { lev: 3.2, mask: SOLID | ROAD | PAVE })) free++; } } if (free >= 15 && hi - lo < 13) { V = c; break; } }
      if (!V) return; const W0 = (V.o.w || 6) / 2, half = r.R(75, 135), tw = ch.wood.filter(k => !/spruce|fir|pine|palm/.test(k)), big = () => (tw.length ? r.of(tw) : 'lime'), green = [], P3 = (p, s, g) => [p[0] - Math.sin(p[2]) * s * g, p[1] + Math.cos(p[2]) * s * g]; let houses = 0;
      // the green, beside the road near the middle; the church at the back of it, its door on the green
      const gs = r.sign(), gu = r.R(-30, 30), gw = r.R(34, 56), gd = r.R(20, 34), gp = on(gu), gc = P3(gp, gs, W0 + 2 + gd / 2);
      { const b = { x: gc[0], y: gc[1], w: gw, h: gd, a: gp[2] }; if (fits(b, 24, { g: 0.5, lev: 4, mask: SOLID | ROAD | PAVE })) { green.push(corners(b, 1)); const e = P3(gp, gs, W0 + 2 + gd + 8), cb = { x: e[0], y: e[1], w: 25, h: 11, a: gp[2] + (r.yes(0.5) ? PI : 0) + r.R(-0.12, 0.12) }; if (tr.def.look !== 'hakone' && fits(cb, 26, { g: 1.5, lev: 4, mask: SOLID | ROAD | PAVE })) house('church', cb, r.R(5.4, 7), r); for (let k = 0, m = 6 + Math.floor(r.r() * 6); k < m; k++) { const u = r.R(-0.46, 0.46) * gw, v = (r.yes(0.6) ? r.sign() * 0.4 : r.R(-0.4, 0.4)) * gd, q2 = Math.cos(gp[2]), e2 = Math.sin(gp[2]); T3.push([gc[0] + u * q2 - v * e2, gc[1] + u * e2 + v * q2, r.R(9, 16), big()]); } } }
      // the lanes off it, bent, one of them back to the road further on if it can
      const ways2 = [[on, W0, half, 1]]; const side = (s, u0, back) => { const p = on(u0), a = p[2] + s * PI / 2 + r.R(-0.45, 0.45), l = r.R(34, 62), m = [p[0] + Math.cos(a) * l, p[1] + Math.sin(a) * l], a2 = a + r.sign() * r.R(0.35, 1), l2 = r.R(38, 90), q2 = back ? on(u0 + back) : null, w = r.R(4.4, 5.4), e = q2 ? [m, P3(q2, s, l * r.R(0.8, 1.1)), q2] : [m, [m[0] + Math.cos(a2) * l2, m[1] + Math.sin(a2) * l2]], s2 = lane([p].concat(e), w, r.yes(0.7) ? 'worn' : 'asphalt'); if (!s2) return 0; const Q = S.lanes[S.lanes.length - 1].pts, c = [0]; for (let k = 1; k < Q.length; k++) c.push(c[k - 1] + Math.hypot(Q[k][0] - Q[k - 1][0], Q[k][1] - Q[k - 1][1])); const mid = Q.length >> 1; ways2.push([road(Q, c, mid), w / 2, c[c.length - 1] / 2 - 4, 0.72]); return 1; };
      if (!(r.yes(0.6) && side(-gs, r.R(-50, 10), r.R(55, 95)))) side(-gs, r.R(-45, 45), 0); if (r.yes(0.6)) side(gs, gu + r.sign() * (gw / 2 + r.R(9, 24)), 0); yield 'surroundings';
      // the houses: a lot after the other on both sides of each
      for (const [at2, hw, hf, dens] of ways2) for (const s of [-1, 1]) { let set = r.R(3, 9); const a0 = -hf * r.R(0.8, 1.05), a1 = hf * r.R(0.8, 1.05); for (let u = a0; u < a1;) {
        const t = Math.abs(u) / hf, l = r.ln(17.5, 0.3, 12, 34); if (!r.yes(dens * (0.94 - 0.5 * t * t))) { if (r.yes(0.6)) { const p = at2(u + l / 2), e = P3(p, s, hw + r.R(4, 12)); T3.push([e[0], e[1], r.R(6, 13), big()]); } u += l * r.R(0.7, 1.5); continue; }
        set = r.yes(0.55) ? U.clamp(set + r.R(-1.6, 1.6), 1.6, 20) : r.ln(5.5, 0.6, 1.6, 20); const p = at2(u + l / 2), gable = r.yes(0.24), long = Math.min(l - 3, r.R(8.2, 14)), deep = r.R(6.8, 9.2), dp = gable ? long : deep, e = P3(p, s, hw + 0.8 + set + dp / 2), b = { x: e[0], y: e[1], w: long, h: deep, a: p[2] + (s > 0 ? PI : 0) + (gable ? PI / 2 : 0) + r.R(-0.07, 0.07) };
        if (green.some(g => corners(b, 1).some(x => inside(g, x[0], x[1]))) || inW(e[0], e[1]) || !fits(b, 24, { g: 1.6, lev: 3.2, mask: SOLID | ROAD | PAVE })) { u += l * 0.5; continue; }
        house('house', b, r.pick({ 3.1: 3, 5.6: 6, 7.9: t < 0.4 ? 1.2 : 0.2 }) * r.R(0.95, 1.06), r); houses++;
        const q2 = (du, g) => P3(at2(u + l / 2 + du), s, hw + 0.8 + g), fr = (gable ? deep : long) / 2; for (let k = r.of([0, 1, 2, 2, 3, 4]); k > 0; k--) { const x = q2(r.R(-0.5, 0.5) * l, set + dp + r.R(4, 15)); T3.push([x[0], x[1], r.R(4.5, 10), big()]); }
        if (r.yes(0.34)) { const x = q2(r.sign() * r.R(0, fr), set + dp + r.R(4, 8)), z = { x: x[0], y: x[1], w: r.R(2.6, 6), h: r.R(2.4, 3.6), a: b.a + r.R(-0.2, 0.2) }; if (fits(z, 24, { g: 0.8, lev: 2, mask: SOLID | ROAD | PAVE })) house('shed', z, r.R(2.1, 2.7), r); }
        if (set > 4 && r.yes(0.5)) { const du = r.sign() * (fr + 2.1), x = q2(du, (set + 4) / 2 - 0.6), z = { x: x[0], y: x[1], w: 3.1, h: set + 4, a: p[2] }; if (fits(z, 24, { g: 0.2, lev: 2, mask: SOLID })) { paveBox(z, r.of(['gravel', 'gravel', 'worn'])); if (r.yes(0.4)) prop('service_van', x[0], x[1], p[2] + PI / 2, { s: [r.R(0.72, 0.85), r.R(0.66, 0.8), 0.86], v: Math.floor(r.r() * 4) }); } }
        if (set > 2.6 && r.yes(0.42)) for (let v = -l / 2 + 1; v < l / 2 - 1; v += 1.9) { if (Math.abs(v) < 1.3) continue; const x = q2(v, 0.9); T3.push([x[0], x[1], r.R(1.1, 1.7), 'bush_thorn', 1]); }
        u += l; } yield 'surroundings'; }
      // the farm at one end of it
      { const s = r.sign(), u = r.sign() * (half + r.R(16, 34)), p = on(u), e = P3(p, s, W0 + r.R(22, 34)), b = { x: e[0], y: e[1], w: r.R(38, 54), h: r.R(26, 36), a: p[2] + r.R(-0.15, 0.15) }; if (!inW(e[0], e[1]) && fits(b, 26, { g: 1, big: 1, lev: 4, mask: SOLID | ROAD | PAVE })) { paveBox(b, r.of(['gravel', 'worn', 'concrete'])); const c = Math.cos(b.a), n = Math.sin(b.a), pt = (x, y) => [b.x + x * c - y * n, b.y + x * n + y * c]; let q2 = pt(-b.w * 0.2, s * b.h * 0.42); house('barn', { x: q2[0], y: q2[1], w: r.R(20, 28), h: r.R(11, 15), a: b.a }, r.R(5, 7), r); q2 = pt(b.w * 0.4, s * b.h * 0.1); house('barn', { x: q2[0], y: q2[1], w: r.R(12, 18), h: r.R(8, 10), a: b.a + PI / 2 }, r.R(3.6, 5), r); const g = P3(p, s, W0 - 0.5), z = pt(-b.w * 0.25, -s * b.h * 0.4); lane([g, z], r.R(4, 5), 'gravel'); } }
      const L2 = [], R2 = []; for (let u = -half - 10; u <= half + 10; u += 15) { const p = on(u); L2.push(P3(p, -1, 42)); R2.push(P3(p, 1, 42)); } P.clear.push({ poly: L2.concat(R2.reverse()), only: 'fields' }); S.village = houses; S.villageAt = on(0);
    }

    // ---------- the buildings ----------
    function* buildings() {
      const r = stream(tr.id, 'buildings'), mixB = q.place === 'airfield' ? { hall: 3, nissen: 2.5, block: 2, shed: 1 } : desert ? { hall: 3, block: 4, shed: 1 } : old ? { barn: 2, house: 3, hall: 1.2, shed: 1.6, block: 1.4 } : { hall: 2.4, block: 3, house: 1.4, shed: 1.4, barn: 1 };
      const size = (k, big) => { const w = k === 'hall' || k === 'barn' ? (big ? r.R(34, 72) : r.R(14, 30)) : k === 'block' ? r.R(14, 36) : k === 'nissen' ? r.R(12, 20) : k === 'house' ? r.R(9, 17) : r.R(6, 13), h = k === 'hall' ? (big ? r.R(22, 42) : r.R(10, 18)) : k === 'barn' ? (big ? r.R(16, 24) : r.R(9, 14)) : k === 'block' ? r.R(9, 15) : k === 'nissen' ? 7.5 : k === 'house' ? r.R(7.5, 10) : r.R(4, 7); return [w, h, k === 'hall' ? r.R(big ? 7 : 4.6, big ? 11 : 6.4) : k === 'barn' ? r.R(4.6, 7) : k === 'block' ? r.of([3.6, 3.6, 6.9, 10.2]) : k === 'nissen' ? 3.8 : k === 'house' ? r.of([3.2, 5.6, 5.8]) : r.R(2.6, 3.4)]; };
      for (const sd of [0, 1]) for (const z of Z.list[sd]) { if (z.k === 'yard' || z.k === 'build') yield 'surroundings';
        if (z.k !== 'build') continue; const i0 = ms(z.s0), n = ms(z.len), im = i0 + (n >> 1), h = head(im), an = turn(r, h, ...at(sd, im, 30)), m = Math.round(r.R(2, 6.4)), sg = sd ? 1 : -1; let got = 0;
        // (the first to stand is the biggest; the others beside it, their fronts a few metres in or out of its line)
        const c = Math.cos(an), e = Math.sin(an), big0 = r.yes(0.8); let base = null, u = 0;
        for (let k = 0; k < m; k++) for (let t = 0; t < 26; t++) {
          const kd = r.pick(mixB), [w, hh, H] = size(k ? kd : big0 ? r.pick({ hall: 3, barn: old ? 2 : 0.4 }) : kd, !k && big0), kind = k ? kd : big0 ? (hh > 24 || !old ? 'hall' : 'barn') : kd; let p, a = an + r.R(-2, 2) * D2R + (r.yes(0.25) ? PI / 2 : 0);
          if (!base) { const o = sv.off[sd][mod(im, N)], g = Math.max(isNaN(o) ? 5 : o + 5, r.R(6, 26)) + (Math.abs(Math.sin(an - h)) * w + Math.abs(Math.cos(an - h)) * hh) / 2; p = at(sd, i0 + Math.round(n * r.R(0.3, 0.7)), g); } else { const s = r.sign(), row = r.yes(0.7); p = row ? [base.x + c * s * (base.w / 2 + w / 2 + r.R(2.5, 14) + u) - e * r.R(-6, 6), base.y + e * s * (base.w / 2 + w / 2 + r.R(2.5, 14) + u) + c * r.R(-6, 6)] : [base.x + c * r.R(-20, 20) - e * s * (base.h / 2 + hh / 2 + r.R(5, 18)), base.y + e * r.R(-20, 20) + c * s * (base.h / 2 + hh / 2 + r.R(5, 18))]; u += t > 12 ? 2 : 0; }
          const bx = { x: p[0], y: p[1], w, h: hh, a }; if (!fits(bx, k && kd !== 'hall' ? 3.2 : 5, { g: 1.6, lev: 3 })) continue; house(kind, bx, H, r); if (!base) base = bx; got++; break;
        }
        if (!base) continue;
        // the ground before them paved, and something always parked there
        if (r.yes(0.8)) { const w = base.w + r.R(8, 36), d = base.h + r.R(14, 34), v = r.R(-6, 6), b = { x: base.x - e * v, y: base.y + c * v, w, h: d, a: an }; for (const f of [1, 0.85, 0.7]) { const b2 = Object.assign({}, b, { w: w * f, h: Math.max(base.h + 6, d * f) }); if (corners(b2).every(p => clear(tr, p[0], p[1], 6) > 3.4 && !wet(p[0], p[1], 2))) { const Y = paveBox(b2, paveKind(r)); fill(r, Y.poly, h, r.R(0.5, 1.3), { vans: 3, cabins: 1.6, stores: 2, lorries: 1 }); break; } } }
        if (r.yes(0.7)) wayOut(r, [base.x - e * sg * (base.h / 2 + 5), base.y + c * sg * (base.h / 2 + 5)], Math.atan2(c * sg, -e * sg), 'worn', r.yes(0.6));
      }
      // The small old ones right behind the rail, from when that was where one watched from: the marshals' hut, the timing
      // box, a commentator's room on legs, the pump house. Where the rail stands near the road.
      const rh = stream(tr.id, 'huts'), want = Math.round(rh.R(1.3, 2.7) * km * (old ? 1.25 : 0.9)); let got = 0;
      for (let t = 0; t < 700 && got < want; t++) { if ((t & 31) === 31) yield 'surroundings';
        const sd = rh.yes(0.5) ? 1 : 0, i = Math.floor(rh.r() * N), k = mod(i, N); if (tr.barr[sd][k] - tr.hwA[k] > (got < want * 0.62 && t < 380 ? 4.6 : rh.R(4, 11)) || (sd === ps && !isNaN(tr.pit.off[k]))) continue; const kd = rh.pick({ hut: 5, perch: 1.6, shed: 1.6, block: 0.8 }), w = kd === 'perch' ? rh.R(3, 5) : kd === 'block' ? rh.R(8, 13) : rh.R(3, 9), h = kd === 'perch' ? 3 : kd === 'block' ? rh.R(5, 7) : rh.R(2.6, 5), g = tr.barr[sd][k] - tr.hwA[k] < 4.7 ? rh.R(1.95, 3) : rh.R(2.1, 5.5);
        const p = at(sd, i, g + h / 2), b = { x: p[0], y: p[1], w, h, a: head(i) + (sd ? PI : 0) + (rh.yes(0.7) ? rh.R(-2, 2) : rh.R(-24, 24)) * D2R }; if (!fits(b, 1.9, { g: 0.7, lev: 1.5 })) continue; house(kd, b, kd === 'perch' ? rh.R(5.2, 7.5) : kd === 'block' ? rh.of([3.3, 6.4]) : rh.R(2.5, 3.4), rh); got++;
      }
    }

    // The hard ground further out: where the coaches stand, the club's trailers, the spare barriers, what was a dispersal or a
    // lorry park before; by a road or at the end of a lane of its own.
    function* outer() {
      const r = stream(tr.id, 'outer yards'), want = Math.round(r.R(1.0, 1.7) * km), done = []; let got = 0;
      for (let t = 0; t < 900 && got < want; t++) { if ((t & 15) === 15) yield 'surroundings';
        const sd = r.yes(0.5) ? 1 : 0, i = Math.floor(r.r() * N), g = r.R(62, 150), p = at(sd, i, g), w = r.R(48, 128), h = r.R(34, 78), n = nearRoad(p[0], p[1], 300), a = r.yes(0.6) && n ? n.a + r.R(-3, 3) * D2R : head(i) + r.sign() * r.R(0, 40) * D2R, b = { x: p[0], y: p[1], w, h, a }; if (done.some(o => Math.hypot(o[0] - p[0], o[1] - p[1]) < 130) || !fits(b, 24, { g: 1, big: 1, lev: t < 600 ? 6 : 9, mask: SOLID | ROAD | PAVE })) continue;
        // (its edges not square: laid along what was there)
        const c = corners(b), k1 = r.R(-0.14, 0.14), k2 = r.R(-0.14, 0.14), m = 6, L = (p2, q2) => Array.from({ length: m + 1 }, (_, e) => [p2[0] + (q2[0] - p2[0]) * e / m, p2[1] + (q2[1] - p2[1]) * e / m]), mv = (p2, q2, k) => [p2[0] + (q2[0] - p2[0]) * Math.max(0, k), p2[1] + (q2[1] - p2[1]) * Math.max(0, k)];
        const Y = pave(L(mv(c[0], c[3], k1), mv(c[1], c[2], k2)), L(mv(c[3], c[0], -k1), mv(c[2], c[1], -k2)), paveKind(r), a); done.push(p); got++;
        fill(r, Y.poly, a, r.yes(0.12) ? 0.12 : r.R(0.35, 1.2), { lorries: 2, vans: 2.4, cabins: 1.4, stores: 1.6, tents: 0.7 }); const e = c[Math.floor(r.r() * 4)], q2 = [e[0] + (b.x - e[0]) * 0.2, e[1] + (b.y - e[1]) * 0.2]; wayOut(r, q2, a, Y.kind === 'gravel' ? 'gravel' : 'worn', 1);
      }
    }

    // Who lives next door: what one sees over the rail that has nothing to do with racing, and that no other circuit has in
    // the same place. One to three of them, each on ground of its own 90 to 240 m out.
    function* neighbours() {
      const r = stream(tr.id, 'neighbours'), mix = { park: { caravans: 3, glass: 2, solar: 2, works: 1.5, kart: 1.5 }, classic: { caravans: 2, glass: 2, works: 2, kart: 1.5 }, mountain: { sawmill: 4, caravans: 1.5, works: 1 }, modern: { solar: 4, camp: 3, kart: 3, works: 2 }, airfield: { solar: 3, works: 4, kart: 2, caravans: 1 }, dunes: { caravans: 5, kart: 1.5, glass: 1 }, forest: { sawmill: 4, kart: 2, works: 1 }, lakeside: { caravans: 4, glass: 1, kart: 1.5, works: 1 } }[q.place] || { works: 1, kart: 1, solar: 1 }, want = 1 + (r.yes(0.7) ? 1 : 0) + (r.yes(0.35) ? 1 : 0), had = new Set(); let got = 0;
      const SZ = { caravans: [130, 80], glass: [95, 60], solar: [150, 90], works: [130, 70], kart: [125, 82], sawmill: [105, 70], camp: [90, 56] };
      for (let t = 0; t < 700 && got < want; t++) { if ((t & 15) === 15) yield 'surroundings';
        const kd = r.pick(mix); if (had.has(kd)) continue; const k = r.R(0.8, 1.2), w = SZ[kd][0] * k, h = SZ[kd][1] * k * r.R(0.85, 1.15), sd = r.yes(0.5) ? 1 : 0, i = Math.floor(r.r() * N), p = at(sd, i, r.R(88, 235)), n = nearRoad(p[0], p[1], 300), a = kd === 'solar' ? r.R(-0.12, 0.12) : n && r.yes(0.6) ? n.a + r.R(-3, 3) * D2R : head(i) + r.sign() * r.R(5, 60) * D2R, b = { x: p[0], y: p[1], w, h, a };
        if (!fits(b, 36, { g: 2, big: 1, lev: t < 400 ? 7 : 11, mask: SOLID | ROAD | PAVE })) continue; had.add(kd); got++; const c = Math.cos(a), s = Math.sin(a), P2 = (u, v) => [p[0] + u * c - v * s, p[1] + u * s + v * c], cs = corners(b); P.clear.push({ poly: cs, only: 'fields' }); S.next = (S.next || []).concat({ kind: kd, x: p[0], y: p[1], w, h, a });
        const add = (kind, u, v, w2, h2, hg, da, sm) => { const o = P2(u, v), x = { x: o[0], y: o[1], w: w2, h: h2, a: a + (da || 0) }; if (!sm && O.hit(x, 0.3, SOLID)) return; house(kind, x, hg, r); };
        if (kd === 'caravans') { const rows = Math.floor(h / 17); for (let q2 = 0; q2 < rows; q2++) { const v = (q2 - (rows - 1) / 2) * 17, tl = r.R(-0.35, 0.35); for (let u = -w / 2 + 6; u < w / 2 - 5; u += r.R(6.2, 8)) if (!r.yes(0.1)) add('caravan', u, v + r.R(-0.5, 0.5), r.R(8.4, 11), 3.3, 3, PI / 2 + tl + r.R(-0.04, 0.04)); if (q2 % 2 === 0 && q2 + 1 < rows) lane([P2(-w / 2 + 2, v + 8.5), P2(w / 2 + 6, v + 8.5)], 3.6, 'gravel'); } }
        else if (kd === 'glass') { const m = Math.floor(w / 13), l = h * r.R(0.62, 0.85); for (let q2 = 0; q2 < m; q2++) add('glasshouse', (q2 - (m - 1) / 2) * 12.4, r.yes(0.2) ? -4 : 0, l, 9, 4.2, PI / 2); add('hall', -w / 2 + 4, -h / 2 + 5, 15, 9, 4.8); }
        else if (kd === 'solar') { const m = Math.floor(h / 7); for (let q2 = 0; q2 < m; q2++) for (let u = -w / 2; u < w / 2 - 12; u += 25.5) { const l = Math.min(24, w / 2 - u); if (!(q2 === m - 1 && u > w * 0.2)) add('solar', u + l / 2, (q2 - (m - 1) / 2) * 7, l, 3.4, 2.4, 0, 1); } }
        else if (kd === 'works') { const Y = paveBox({ x: p[0], y: p[1], w, h, a }, paveKind(r)); let u = -w / 2 + 4; while (u < w / 2 - 14) { const l = Math.min(r.R(18, 46), w / 2 - u - 2), d = r.R(16, 30); if (l < 12) break; add(r.yes(0.75) ? 'hall' : 'block', u + l / 2, -h / 2 + d / 2 + r.R(2, 7), l, d, r.R(5.5, 10)); u += l + r.R(3, 12); } fill(r, Y.poly, a, 0.6, { vans: 3, lorries: 2, stores: 2 }); }
        else if (kd === 'sawmill') { const Y = paveBox({ x: p[0], y: p[1], w, h, a }, 'gravel'); add('hall', -w * 0.2, -h * 0.25, r.R(28, 40), r.R(15, 20), 7); for (let v = h * 0.1; v < h / 2 - 4; v += 9) for (let u = -w / 2 + 6; u < w / 2 - 6; u += r.R(9, 13)) if (!r.yes(0.2)) add('logs', u, v, r.R(5, 9), 5, r.R(1.4, 3)); fill(r, Y.poly, a, 0.3, { vans: 1, lorries: 2 }); }
        else if (kd === 'camp') { for (let v = -h / 2 + 5; v < h / 2 - 3; v += 9.5) for (let u = -w / 2 + 5; u < w / 2 - 4; u += 8.4) { const o = P2(u, v), x = { x: o[0], y: o[1], w: 6.5, h: 3.2, a }; if (r.yes(0.08) || O.hit(x, 0.3, SOLID)) continue; O.put(x, SOLID); prop(r.yes(0.12) ? 'cabin_stack' : 'cabin', o[0], o[1], a, { v: 1, s: [r.R(0.97, 1.03), 1, 1] }); } }
        else { // a kart track: a small lap of its own, its paddock a hut and a few vans
          const m = 9, R = Array.from({ length: m }, (_, e) => { const an = e / m * 2 * PI, k2 = e % 2 ? r.R(0.42, 0.62) : r.R(0.78, 0.94); return [Math.cos(an) * w / 2 * k2, Math.sin(an) * h / 2 * k2]; }), Q = []; for (let e = 0; e < m; e++) { const g = [-1, 0, 1, 2].map(x => R[(e + x + m) % m]); for (let u = 0; u < 7; u++) { const t2 = u / 7, f2 = x => 0.5 * (2 * g[1][x] + (g[2][x] - g[0][x]) * t2 + (2 * g[0][x] - 5 * g[1][x] + 4 * g[2][x] - g[3][x]) * t2 * t2 + (3 * g[1][x] - g[0][x] - 3 * g[2][x] + g[3][x]) * t2 * t2 * t2); Q.push(P2(f2(0), f2(1))); } }
          const A = [], B = []; for (let e = 0; e <= Q.length; e++) { const x = Q[e % Q.length], a2 = Q[(e + Q.length - 1) % Q.length], b2 = Q[(e + 1) % Q.length], l = Math.hypot(b2[0] - a2[0], b2[1] - a2[1]) || 1, nx = -(b2[1] - a2[1]) / l, ny = (b2[0] - a2[0]) / l; A.push([x[0] - nx * 3.6, x[1] - ny * 3.6]); B.push([x[0] + nx * 3.6, x[1] + ny * 3.6]); if (e % 7 === 3 && r.yes(0.8)) { const o = 6 + r.r() * 2; const z = { x: x[0] + nx * o, y: x[1] + ny * o, w: r.R(5, 11), h: 0.7, a: Math.atan2(ny, nx) + PI / 2 }; if (!O.hit(z, 1, SOLID | PAVE)) S.houses.push({ kind: 'tyres', x: z.x, y: z.y, w: z.w, h: z.h, a: z.a, hgt: 1, seed: e }); } }
          for (let e = 0; e + 7 <= Q.length; e += 7) pave(A.slice(e, e + 8), B.slice(e, e + 8), 'asphalt', a).lane = 1; add('block', -w / 2 + 6, -h / 2 + 5, 15, 7, 3.4); add('hut', w / 2 - 6, h / 2 - 5, 6, 3.5, 2.8);
        }
        const e = cs[Math.floor(r.r() * 4)]; wayOut(r, [e[0] + (p[0] - e[0]) * 0.1, e[1] + (p[1] - e[1]) * 0.1], a, 'worn', 1); O.put(b, TREE);
      }
    }

    // ---------- the marshals' road made wide ----------
    // Lay-bys where a recovery lorry waits, passing places, a turning place at an end.
    function widen() {
      const r = stream(tr.id, 'widen');
      for (const s of S.service) for (let c = r.R(20, 120), l = s.n * ds; c < l - 24; c += r.ln(150, 0.5, 60, 420)) {
        const n = ms(r.R(22, 62)), i = s.i0 + ms(c), w = r.R(6.5, 19), A = [], B = []; let ok = 1; const m = Math.max(3, Math.round(n * ds / 8)); if (c + n * ds > l) continue;
        for (let k = 0; k <= m; k++) { const j = i + Math.round(n * k / m), o = sv.off[s.side][mod(j, N)]; if (isNaN(o)) { ok = 0; break; } const e = o + s.w / 2 - 0.4, f = k === 0 || k === m ? 0.12 : 1, b = at(s.side, j, e + w * f); A.push(at(s.side, j, e)); B.push(b); if (clear(tr, b[0], b[1], 6) < 3 || wet(b[0], b[1], 2) || O.on(b[0], b[1], 1, SOLID | ROAD)) ok = 0; }
        if (!ok) continue; const Y = pave(A, B, r.pick({ worn: 3, gravel: 2, asphalt: 2 }), head(i)); if (r.yes(0.62)) setGroup(r, r.pick({ vans: 2, stores: 2, cabins: 2, lorries: 1.6 }), (A[m >> 1][0] + B[m >> 1][0]) / 2, (A[m >> 1][1] + B[m >> 1][1]) / 2, head(i + (n >> 1)) + (r.yes(0.5) ? 0 : r.R(-40, 40) * D2R), Y.poly, 2.4);
      }
    }
    // ways out: a lane from each place the rail overlaps, from the marshals' road, at an angle to the lap
    function lanesOut() {
      const r = stream(tr.id, 'lanes');
      for (const o of S.openings) { const sg = o.side ? 1 : -1, h = head(o.i) + sg * PI / 2, p = at(o.side, o.i - Math.round(o.lead / 2), 1.1), off = sv.off[o.side][mod(o.i, N)], a = h + r.sign() * r.R(0, 42) * D2R - 0; if (!isNaN(off)) { const e = at(o.side, o.i + ms(r.R(3, 9)), off); lane([p, e], r.R(4.4, 5.6), 'worn', { from: 6 }); if (r.yes(0.55)) wayOut(r, e, a, 'worn', 1); } else { const l = r.R(26, 90); if (!lane([p, [p[0] + Math.cos(h) * 7, p[1] + Math.sin(h) * 7], [p[0] + Math.cos(a) * l, p[1] + Math.sin(a) * l]], r.R(4.6, 6.8), old ? 'gravel' : 'worn', { from: 7 })) lane([p, [p[0] + Math.cos(h) * 16, p[1] + Math.sin(h) * 16]], 5, 'gravel', { from: 7 }); } }
      for (const s of S.service) for (const e of [0, s.pts.length - 1]) if (r.yes(0.55)) { const p = s.pts[e]; wayOut(r, [p[0], p[1]], head(p[2]) + (s.side ? 1 : -1) * PI / 2 + (e ? -0.7 : 0.7) * (s.side ? 1 : -1), 'worn', 1); }
    }

    // No yard without a way to drive onto it: one that no lane, no road and no other yard touches gets its own, to the nearest
    // place of the marshals' road, of another lane or of the public road that can be reached.
    function* waysIn() {
      const r = stream(tr.id, 'ways in'), near = (P2, x, y, d) => { for (let k = 0, f = P2.length - 1; k < P2.length; f = k++) { const a = P2[f], b = P2[k], ux = b[0] - a[0], uy = b[1] - a[1], t = U.clamp(((x - a[0]) * ux + (y - a[1]) * uy) / (ux * ux + uy * uy || 1e-9), 0, 1); if (Math.hypot(x - a[0] - ux * t, y - a[1] - uy * t) < d) return true; } return inside(P2, x, y); };
      const yards2 = S.pave.filter(o => !o.lane); let got = 0, left = 0;
      for (const Y of yards2) {
        yield 'surroundings'; const Q = Y.poly; let A = 0; Q.forEach((p, k) => { const e = Q[(k + 1) % Q.length]; A += p[0] * e[1] - e[0] * p[1]; }); if (Math.abs(A) / 2 < 260) continue; let cx = 0, cy = 0; for (const p of Q) { cx += p[0] / Q.length; cy += p[1] / Q.length; }
        const reach = Math.max(...Q.map(p => Math.hypot(p[0] - cx, p[1] - cy))) + 8;
        if (S.service.some(s => s.pts.some(p => Math.hypot(p[0] - cx, p[1] - cy) < reach && near(Q, p[0], p[1], s.w / 2 + 1.5))) || S.lanes.some(l => [l.pts[0], l.pts[l.pts.length - 1], l.pts[l.pts.length >> 1]].some(p => near(Q, p[0], p[1], 2.5))) || publics.some(o => o.pts.some(p => near(Q, p[0], p[1], 5)))) continue;
        const T2 = []; for (const s of S.service) for (let k = 0; k < s.pts.length; k += 4) T2.push(s.pts[k]); for (const l of S.lanes) for (let k = 0; k < l.pts.length; k += 3) T2.push(l.pts[k]); for (const o of publics) for (let k = 0; k < o.pts.length; k += 3) T2.push(o.pts[k]);
        const c = T2.map(p => [Math.hypot(p[0] - cx, p[1] - cy) * (1 + 0.15 * r.r()), p]).filter(e => e[0] < reach + 190).sort((a, b) => a[0] - b[0]), w = r.R(4, 6.2), kd = Y.kind === 'gravel' ? 'gravel' : r.of(['worn', 'worn', 'gravel', 'asphalt']); let ok = null;
        for (let k = 0; k < Math.min(c.length, 90) && !ok; k += 3) { const e = c[k][1], S2 = Q.map((p, q3) => { const b = Q[(q3 + 1) % Q.length]; return [(p[0] + b[0]) / 2, (p[1] + b[1]) / 2]; }).sort((a, b) => Math.hypot(a[0] - e[0], a[1] - e[1]) - Math.hypot(b[0] - e[0], b[1] - e[1])); for (const m of S2.slice(0, 2)) { const l = Math.hypot(cx - m[0], cy - m[1]) || 1, p = [m[0] + (cx - m[0]) / l * 2.2, m[1] + (cy - m[1]) / l * 2.2], bd = r.R(-0.14, 0.14), h = [(p[0] + e[0]) / 2 - (e[1] - p[1]) * bd, (p[1] + e[1]) / 2 + (e[0] - p[0]) * bd]; ok = lane([p, h, [e[0], e[1]]], w, kd); if (ok) break; } }
        if (ok) got++; else left++;
      }
      S.ways = [got, left];
    }

    // ---------- where the lap once went ----------
    // The road before a corner was moved: on past it, round a wider or a narrower bend and back, cut by today's barriers.
    function oldTrack() {
      const r = stream(tr.id, 'old track'); if (!r.yes(modern ? 0.3 : 0.75)) return; const C = q.lap.corners; let made = 0;
      for (const c of C.slice().sort(() => r.r() - 0.5)) {
        if (made >= (r.yes(0.4) ? 2 : 1)) break; if (Math.abs(c.th) < 0.7) continue; const sd = c.th > 0 ? 0 : 1, s0 = c.in * L - r.R(20, 70), s1 = (c.out < c.in ? c.out + 1 : c.out) * L + r.R(20, 70); if (s0 < 260 || s1 > L - 420) continue;
        const p = T.pointAt(tr, mod(s0, L), 0), e = T.pointAt(tr, mod(s1, L), 0), l = Math.hypot(e[0] - p[0], e[1] - p[1]), w = r.R(8.5, 11.5), k1 = r.R(1.25, 1.9), pts = []; if (l < 70 || l > 420) continue;
        for (let k = 0; k <= 40; k++) { const t = k / 40, t2 = t * t, t3 = t2 * t, m = l * k1; pts.push([0, 1].map(x => { const a = x ? Math.sin(p[2]) : Math.cos(p[2]), b = x ? Math.sin(e[2]) : Math.cos(e[2]); return (2 * t3 - 3 * t2 + 1) * p[x] + (t3 - 2 * t2 + t) * m * a + (3 * t2 - 2 * t3) * e[x] + (t3 - t2) * m * b; })); }
        // the stretches of it that lie behind a barrier, off what was built since
        let cur = [], far = 0; const parts = []; for (const x of pts) { const g = clear(tr, x[0], x[1], 40); far = Math.max(far, g); if (g > w / 2 + 1.2 && !wet(x[0], x[1], 4) && !O.on(x[0], x[1], w / 2 + 0.5, SOLID)) cur.push(x); else { if (cur.length > 3) parts.push(cur); cur = []; } } if (cur.length > 3) parts.push(cur); if (far < 16 || !parts.length) continue;
        for (const Q of parts) { const A = [], B = []; Q.forEach((x, k) => { const a = Q[Math.max(0, k - 1)], b = Q[Math.min(Q.length - 1, k + 1)], d = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, nx = -(b[1] - a[1]) / d, ny = (b[0] - a[0]) / d; A.push([x[0] - nx * w / 2, x[1] - ny * w / 2]); B.push([x[0] + nx * w / 2, x[1] + ny * w / 2]); }); pave(A, B, 'old', 0); } made++; void sd;
      }
    }

    // ---------- what stands about ----------
    // The cabins and vehicles that belong to no yard: by a marshals' post, at a gate, at the end of a lane, in twos and
    // threes, most of a circuit's in a few places.
    function loose() {
      const r = stream(tr.id, 'loose'), spots = 4 + Math.floor(r.r() * 4), have = S.props.filter(o => /cabin/.test(o.a)).length; let want = Math.max(6, Math.round(ch.cabins * km * 0.75 - have));
      const C = Array.from({ length: spots }, () => r.r() * L);
      for (let t = 0; t < 260 && want > 0; t++) { const s = r.yes(0.68) ? r.of(C) + r.R(-90, 90) : r.r() * L, sd = r.yes(0.5) ? 1 : 0, i = ms(s), g = r.pick({ 4: 3, 9: 3, 18: 2, 34: 1.4 }) * r.R(0.8, 1.4), p = at(sd, i, g + 1.6); if (sd === ps && !isNaN(tr.pit.off[mod(i, N)])) continue; const n = setGroup(r, r.pick({ cabins: 3, vans: 1, stores: 1.4, lorries: 0.5 }), p[0], p[1], turn(r, head(i), p[0], p[1]), null, 2.2); want -= n; }
    }

    // ---------- poles, wires and boards ----------
    function furniture() {
      const r = stream(tr.id, 'poles'); let want = Math.round(ch.poles * km);
      // lamp posts by runs: along a stretch of the marshals' road, round a yard, behind a stand
      const runs = []; for (const s of S.service) for (let a = r.R(0, 60); a < s.n * ds - 60; a += r.R(160, 420)) runs.push([s.side, s.i0 + ms(a), ms(Math.min(s.n * ds - a, r.R(90, 300))), 'road', r.r()]);
      for (const sd of [0, 1]) for (const z of Z.list[sd]) if (z.k === 'yard' || z.k === 'build' || z.k === 'stand') runs.push([sd, ms(z.s0), ms(z.len), z.k, r.r() * 0.7]); for (let k = 0; k < 14; k++) runs.push([r.yes(0.5) ? 1 : 0, Math.floor(r.r() * N), ms(r.R(120, 320)), 'free', 0.6 + r.r()]); runs.sort((a, b) => a[4] - b[4]);
      for (const [sd, i0, n, kd] of runs) { if (want <= 0) break; const pitch = r.R(25, 44), H = r.R(8.8, 13), g = r.R(3, 12), v = r.pick({ steel: 4, wood: old ? 3 : 1, conc: 1 }), arm = kd === 'free' ? 0 : r.pick({ 1: 3, 2: 1 }) * 1; for (let s = r.R(0, 10); s < n * ds; s += pitch) { const i = i0 + ms(s), k = mod(i, N), o = sv.off[sd][k]; if (sd === ps && !isNaN(tr.pit.off[k])) continue; const p = at(sd, i, isNaN(o) ? g : o + sv.wd[sd][k] / 2 + 0.9); if (!fits({ x: p[0], y: p[1], w: 0.6, h: 0.6, a: 0 }, 1.6, { g: 0.2 })) continue; O.put({ x: p[0], y: p[1], w: 0.6, h: 0.6 }, SOLID); S.poles.push({ x: p[0], y: p[1], H: H + r.R(-0.15, 0.15), kind: v, a: head(i) + (sd ? -1 : 1) * PI / 2 + r.R(-0.05, 0.05), arm }); want--; } }
      // the line that brings the current: wooden poles straight across country, their wires hanging between
      if (r.yes(desert ? 0.55 : 0.85)) for (let t = 0; t < 30; t++) {
        const sd = r.yes(0.5) ? 1 : 0, i = Math.floor(r.r() * N), a = head(i) + r.sign() * r.R(8, 50) * D2R, p0 = at(sd, i, r.R(18, 60)), pitch = r.R(42, 58), H = r.R(8.5, 10.5), c = Math.cos(a), s = Math.sin(a), row = []; for (const dir of [1, -1]) for (let k = dir > 0 ? 0 : 1; k < 12; k++) { const x = p0[0] + c * pitch * k * dir, y = p0[1] + s * pitch * k * dir; if (clear(tr, x, y, 12) < 7 || wet(x, y, 3) || O.on(x, y, 1.2, SOLID | ROAD | PAVE)) break; row[dir > 0 ? 'push' : 'unshift']([x, y]); } if (row.length < 6) continue;
        const b0 = S.poles.length; row.forEach(p => { O.put({ x: p[0], y: p[1], w: 0.6, h: 0.6 }, SOLID); S.poles.push({ x: p[0], y: p[1], H, kind: 'wood', a: a + PI / 2, arm: 0, cross: 1 }); }); for (let k = 0; k + 1 < row.length; k++) S.wires.push([b0 + k, b0 + k + 1]); break;
      }
      // boards on scaffolds: at a few corners, two to six together, each group its own height and turn; none anywhere else
      const rb = stream(tr.id, 'boards'); let nb = Math.round(Math.min(ch.boards * 0.85, 10) * km); const C = q.lap.corners.slice().sort((a, b) => (b.R < 90 ? 1 : 0) - (a.R < 90 ? 1 : 0) + (rb.r() - 0.5) * 1.4), groups = Math.round(rb.R(4, 7)); nb = Math.min(nb, groups * 9);
      for (let k = 0; k < C.length && nb > 0; k++) { const c = C[k], os = c.th > 0 ? 0 : 1, n = Math.min(nb, Math.max(2, Math.round(rb.R(0.6, 1.5) * nb / Math.max(1, groups - k)))), m = Math.min(6, n); const yb = rb.pick({ 1.1: 2, 2.6: 2, 4.6: 2.4 }) * rb.R(0.9, 1.15), off = rb.R(4, 9), lean = rb.R(0.05, 0.9), sd = rb.yes(0.75) ? os : 1 - os; let back = -rb.R(-30, 40), left = m; while (left > 0) { const n2 = Math.min(left, rb.pick({ 1: 3, 2: 3, 3: 1.4 }) * 1); S.boards.push({ i: mod(ms(c.in * L - back), N), side: rb.yes(0.85) ? sd : 1 - sd, n: n2, off: off + rb.R(-1, 2), yb, lean, gap: rb.yes(0.7) ? 6.2 : rb.R(7, 12) }); left -= n2; back += rb.R(26, 95); } nb -= m; }
    }

    // ---------- what grows ----------
    // Woods in stands of one kind and one age, with a sharp edge where the next begins; a rim of shrubs and young trees on
    // the light side; rows and hedges at an even pitch; single trees on the open land. The grain of it is the circuit's own.
    function* grow() {
      const r = stream(tr.id, 'woods'), R = ch.wood, palm = R[0] === 'palm', fir = k => /spruce|fir|pine/.test(k), CELL = r.R(62, 108), seedOf = new Map(), px = r.R(0, 500), py = r.R(0, 500), share = r.R(0.6, 0.82), bushes = ['bush_hazel', 'bush_elder', 'bush_thorn'], hx = r.R(0, PI);
      const hash = (i, j, k) => { const s = Math.sin(i * 127.1 + j * 311.7 + k * 74.7 + px) * 43758.5453; return s - Math.floor(s); };
      // the stand a point lies in: the nearest of the seeds, one to a cell of 60 to 110 m
      const cellSeed = (i, j) => { const k = i * 65536 + j; let s = seedOf.get(k); if (s) return s; const u = hash(i, j, 1), kd = u < share ? R[0] : u < share + (1 - share) * 0.72 ? R[1] || R[0] : R[2] || R[0], f = fir(kd), age = hash(i, j, 2), H = hash(i, j, 12) < 0.13 ? 4.2 + 2.6 * age : f ? 11 + 19 * Math.pow(age, 0.8) : 8.5 + 14 * age, row = f ? hash(i, j, 3) < 0.55 : hash(i, j, 3) < 0.22, p = U.clamp((f ? 0.25 : 0.36) * H * (0.9 + 0.3 * hash(i, j, 4)), f ? 4.6 : 5.4, 9.5); s = { x: (i + 0.5 + (hash(i, j, 5) - 0.5) * 0.8) * CELL + px, y: (j + 0.5 + (hash(i, j, 6) - 0.5) * 0.8) * CELL + py, kd, H, row, p, a: row ? hx + (hash(i, j, 7) < 0.3 ? PI / 2 : 0) + hash(i, j, 8) * 0.2 : 0, i, j, f }; seedOf.set(k, s); return s; };
      const standAt = (x, y) => { const i0 = Math.floor((x - px) / CELL), j0 = Math.floor((y - py) / CELL); let b = null, bd = 1e12; for (let i = i0 - 1; i <= i0 + 1; i++) for (let j = j0 - 1; j <= j0 + 1; j++) { const s = cellSeed(i, j), d = (s.x - x) ** 2 + (s.y - y) ** 2; if (d < bd) { bd = d; b = s; } } return b; };
      // the ground that is wood: a raster of 4 m cells, then how deep in it each cell lies
      const M = 4, W0 = Math.floor((Math.min(...tr.x) - 420) / M), X1 = Math.ceil((Math.max(...tr.x) + 420) / M), V0 = Math.floor((Math.min(...tr.y) - 420) / M), Y1 = Math.ceil((Math.max(...tr.y) + 420) / M), GW = X1 - W0 + 1, GH = Y1 - V0 + 1, mask = new Uint8Array(GW * GH), dep = new Uint8Array(GW * GH);
      const mark = (poly, m) => { let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9; for (const p of poly) { x0 = Math.min(x0, p[0]); x1 = Math.max(x1, p[0]); y0 = Math.min(y0, p[1]); y1 = Math.max(y1, p[1]); } for (let i = Math.max(W0, Math.floor(x0 / M)); i <= Math.min(X1, x1 / M); i++) for (let j = Math.max(V0, Math.floor(y0 / M)); j <= Math.min(Y1, y1 / M); j++) if (inside(poly, (i + 0.5) * M, (j + 0.5) * M)) mask[(i - W0) * GH + j - V0] = m; };
      // the woods the site plan has, and one in every wood zone: its front its own distance behind the barrier, its ends cut
      // where the owner's land ended
      if (!palm) for (const w of P.woods) if (w.grid == null) mark(w.poly, 1);
      if (!palm) for (const sd of [0, 1]) for (const z of Z.list[sd]) if (z.k === 'wood') { const i0 = ms(z.s0), n = ms(z.len), A = [], B = [], m = Math.max(3, Math.round(z.len / 14)); let g = r.ln(16, 0.55, 5, 42); const d = r.R(34, 105); for (let k = 0; k <= m; k++) { if (r.yes(0.24)) g = r.ln(17, 0.55, 5, 44); const i = i0 + Math.round(n * k / m), j = mod(i, N), o = sv.off[sd][j], f = Z.free[sd][Math.min(Z.nb - 1, Math.floor(j * ds / 10))], e = Math.max(g, isNaN(o) ? 0 : o + sv.wd[sd][j] / 2 + 2.4); A.push(at(sd, i, e)); B.push(at(sd, i, Math.max(e + 6, Math.min(f + 6, e + d * (0.85 + 0.3 * r.r()))))); } mark(A.concat(B.reverse()), 1); }
      yield 'surroundings'; for (let p = 1; p <= 5; p++) for (let i = 1; i < GW - 1; i++) for (let j = 1; j < GH - 1; j++) { const k = i * GH + j; if (!mask[k] || dep[k] !== p - 1) continue; const e = p === 1 ? 1 : 0; if (e || (dep[k - 1] >= p - 1 && dep[k + 1] >= p - 1 && dep[k - GH] >= p - 1 && dep[k + GH] >= p - 1 && mask[k - 1] && mask[k + 1] && mask[k - GH] && mask[k + GH])) dep[k] = p; }
      const deepAt = (x, y) => { const i = Math.floor(x / M) - W0, j = Math.floor(y / M) - V0; return i < 0 || j < 0 || i >= GW || j >= GH ? 0 : dep[i * GH + j]; };
      // (how far from the lap, by squares of 40 m: what stands behind two hundred metres of others is a crown on a skyline, and
      // is planted wider; its shrubs nobody sees)
      const farC = new Map(), farAt = (x, y) => { const i = Math.floor(x / 40), j = Math.floor(y / 40), k = i * 65536 + j; let v = farC.get(k); if (v !== undefined) return v; v = 1e12; const cx = i * 40 + 20, cy = j * 40 + 20; for (let e = 0; e < N; e += 14) { const d = (tr.x[e] - cx) ** 2 + (tr.y[e] - cy) ** 2; if (d < v) v = d; } farC.set(k, v = Math.sqrt(v)); return v; };
      const water = P.water.map(w => w.poly), fields = (P.fields || []).map(f => f.poly), taken = new Set(); let n = 0;
      const plant = (x, y, H, v, o) => {
        o = o || {}; const m = o.shrub ? 1.2 : U.clamp(H * 0.13, 1.4, 3.4), c = o.shrub ? 1.6 : 2.4, k = Math.floor(x / c) * 131072 + Math.floor(y / c); if (taken.has(k)) return false; if (gap(x, y) < (o.min || m + 1.6)) return false; if (O.on(x, y, m, SOLID | ROAD | PAVE | TREE) || water.some(w => inside(w, x, y)) || (!o.edge && fields.some(f => inside(f, x, y)))) return false;
        taken.add(k); S.trees.push({ x, y, H, v, shrub: o.shrub ? 1 : 0 }); n++; return true;
      };
      // (the gardens of the village first, and its green)
      for (const [x, y, H, v, s] of S.garden || []) plant(x, y, H, v, s ? { shrub: 1, min: 3, edge: 1 } : { edge: 1 });
      // each stand its own grid, as far as it reaches: rows for what was planted, thrown for what grew
      const shrub = (x, y, s) => { const d = farAt(x, y); return d < 230 && (d < 110 || r.yes(0.4)) && plant(x, y, r.R(1.1, 3.2), bushes[Math.floor(hash(s.i, s.j, 9) * 2.999 + (r.yes(0.2) ? 1 : 0)) % 3], { shrub: 1, min: 3 }); };
      if (!palm) {
        const S1 = new Set(); for (let i = 0; i < GW; i += 6) for (let j = 0; j < GH; j += 6) if (mask[i * GH + j]) { const s = standAt((i + W0 + 0.5) * M, (j + V0 + 0.5) * M); S1.add(s); }
        let sn = 0; for (const s of S1) { if ((++sn & 3) === 0) yield 'surroundings'; const m = Math.ceil(CELL * 1.25 / s.p), c = Math.cos(s.a), e = Math.sin(s.a), jit = s.row ? 0.1 : 0.42; for (let i = -m; i <= m; i++) for (let j = -m; j <= m; j++) { const u = (i + (s.row ? 0 : (j & 1) * 0.5) + r.R(-jit, jit)) * s.p, v = (j + r.R(-jit, jit)) * s.p * (s.row ? 1 : 0.9), x = s.x + u * c - v * e, y = s.y + u * e + v * c, d = deepAt(x, y); if (!d || standAt(x, y) !== s) continue; const fr = farAt(x, y); if (fr > 170 && r.yes(fr > 260 ? (d > 3 ? 0.86 : 0.7) : d > 3 ? 0.6 : 0.3)) continue;
          // (its rim: shrubs, then the young ones, then the wood itself; a tree fallen or felled here and there)
          if (d === 1) { if (r.yes(0.8)) shrub(x, y, s); if (r.yes(0.5)) shrub(x + r.R(-2.6, 2.6), y + r.R(-2.6, 2.6), s); if (r.yes(0.2)) plant(x, y, s.H * r.R(0.85, 1), s.kd); } else if (d === 2) { plant(x, y, r.yes(0.6) ? r.R(4, 8) : s.H * r.R(0.8, 1), s.kd); if (r.yes(0.25)) shrub(x + 2, y - 1.5, s); } else if (r.yes(0.94)) plant(x, y, r.yes(0.07) ? r.R(3.2, 6.4) : s.H * r.R(0.88, 1.12), r.yes(0.965) ? s.kd : R[1] || R[0]); } }
      }
      yield 'surroundings';
      // rows along the roads and hedges between the fields, one kind and one age each
      const alongs = P.rows.map(w => [w.pts, r.R(8, 13), 'row']).concat((P.hedges || []).map(h => [h.pts, r.R(2.6, 4), 'hedge'])), lapD = (x, y) => gap(x, y);
      for (const [pts, g0, kd] of alongs) { const v = r.yes(0.75) ? r.of(R) : r.of(['lime', 'ash', 'oak_young', 'plane']), H = fir(v) ? r.R(10, 20) : r.R(8, 17), b = r.of(bushes), hb = r.R(1.3, 2.6); let left = 0, tree = r.R(10, 50); if (palm && kd === 'hedge') continue; for (let k = 0; k + 1 < pts.length; k++) { const a = pts[k], e = pts[k + 1], l = Math.hypot(e[0] - a[0], e[1] - a[1]); if (l < 0.05) continue; const near = lapD((a[0] + e[0]) / 2, (a[1] + e[1]) / 2) < 60, g = kd === 'hedge' && !near ? g0 * (farAt((a[0] + e[0]) / 2, (a[1] + e[1]) / 2) > 200 ? 4.2 : 2) : g0; for (left -= l; left < 0; left += g) { const t = 1 + left / l; if (t < 0) continue; const x = a[0] + (e[0] - a[0]) * t, y = a[1] + (e[1] - a[1]) * t; if (kd === 'row') { if (!r.yes(0.06)) plant(x + r.R(-0.4, 0.4), y + r.R(-0.4, 0.4), palm ? H * 0.8 : H * r.R(0.9, 1.1), palm ? 'palm' : v, { edge: 1 }); } else { tree -= g; if (r.yes(0.07)) continue; plant(x + r.R(-0.5, 0.5), y + r.R(-0.5, 0.5), hb * r.R(0.8, 1.25), b, { shrub: 1, edge: 1, min: 6 }); if (tree < 0) { tree = r.R(16, 90); plant(x + 0.8, y + 0.8, H * r.R(0.7, 1.1), v, { edge: 1, min: 7 }); } } } } }
      // the tree zones: a row along the road, a clump, a few old ones standing alone
      for (const sd of [0, 1]) for (const z of Z.list[sd]) {
        const some = z.k === 'trees' ? 1 : z.k === 'open' ? 0.2 : z.k === 'stand' || z.k === 'yard' || z.k === 'build' ? 0.45 : 0; if (!some) continue; const i0 = ms(z.s0), n2 = ms(z.len), s = standAt(...at(sd, i0 + (n2 >> 1), 24)), how = z.k === 'trees' ? r.pick({ row: 3, clump: 4, single: 2 }) : r.pick({ clump: 2, single: 3 }), kd = palm ? 'palm' : r.yes(0.7) ? s.kd : r.of(R), H = palm ? r.R(5.6, 14) : r.yes(0.16) ? r.R(3.4, 6.5) : s.H * r.R(0.8, 1.1), g = r.ln(20, 0.5, 6, 52);
        if (palm && z.k === 'open' && !r.yes(0.12)) continue;
        if (how === 'row') { const p = palm ? r.R(7, 12) : r.R(6.5, 11), rows = r.yes(0.3) ? 2 : 1; for (let v = 0; v < rows; v++) for (let u = 0; u < z.len; u += p) if (!r.yes(0.05)) { const e = at(sd, i0 + ms(u), g + v * p); plant(e[0] + r.R(-0.3, 0.3), e[1] + r.R(-0.3, 0.3), H * r.R(0.9, 1.1), kd); } }
        else if (how === 'clump') for (let c = 0, m = Math.max(1, Math.round(z.len / 60 * some * r.R(0.7, 1.6))); c < m; c++) { const e = at(sd, i0 + Math.floor(r.r() * n2), g + r.R(0, 26)), k = 3 + Math.floor(r.r() * 7), w = r.R(5, 13), v = palm || r.yes(0.7) ? kd : r.of(R), h2 = H * r.R(0.7, 1.15); for (let q2 = 0; q2 < k; q2++) plant(e[0] + r.R(-w, w), e[1] + r.R(-w, w), h2 * r.R(0.85, 1.12), v); if (!palm) for (let q2 = 0; q2 < k * 0.8; q2++) plant(e[0] + r.R(-w - 4, w + 4), e[1] + r.R(-w - 4, w + 4), r.R(1.2, 3), r.of(bushes), { shrub: 1 }); }
        else for (let c = 0, m = Math.max(1, Math.round(z.len / 55 * some)); c < m; c++) { const e = at(sd, i0 + Math.floor(r.r() * n2), g + r.R(0, 60)); plant(e[0], e[1], H * r.R(0.8, 1.25), kd); if (!palm && r.yes(0.4)) plant(e[0] + r.R(-5, 5), e[1] + r.R(-5, 5), r.R(1.2, 2.8), r.of(bushes), { shrub: 1 }); }
        // (what seeds itself where nobody mows: along a fence, round the foot of a pole)
        if (!palm && (z.k === 'open' || z.k === 'trees') && r.yes(0.6)) { const b = r.of(bushes), c0 = Math.floor(r.r() * n2), e0 = r.R(5, 26); for (let q2 = 0, m = Math.round(r.R(3, 12)); q2 < m; q2++) { const e = at(sd, i0 + c0 + ms(r.R(-16, 16)), e0 + r.R(-3, 3)); plant(e[0], e[1], r.R(0.9, 2.6), b, { shrub: 1 }); } }
      }
      // (a few groves of date palms are left of the farm that was here: rows both ways, a palm missing here and there)
      if (palm) {
        const g2 = stream(tr.id, 'groves'); let want = 3 + Math.floor(g2.r() * 3);
        for (let t = 0; t < 90 && want > 0; t++) { const sd = g2.yes(0.5) ? 1 : 0, i = Math.floor(g2.r() * N), w = g2.R(28, 86), h = g2.R(18, 54), c = at(sd, i, g2.R(12, 60) + h / 2), a = head(i) + g2.R(-0.5, 0.5); if (gap(c[0], c[1]) < h / 2 + 5 || O.on(c[0], c[1], h * 0.45, SOLID | ROAD | PAVE)) continue; const p = g2.R(6.6, 8.8), H = g2.R(7, 12), ca = Math.cos(a), sa = Math.sin(a), n0 = S.trees.length; for (let u = -w / 2; u <= w / 2; u += p) for (let v = -h / 2; v <= h / 2; v += p) { if (g2.yes(0.13) || (2 * u / w) ** 4 + (2 * v / h) ** 4 > 1.1) continue; const x = u + g2.R(-0.6, 0.6), y = v + g2.R(-0.6, 0.6); plant(c[0] + x * ca - y * sa, c[1] + x * sa + y * ca, H * g2.R(0.82, 1.12), 'palm'); } if (S.trees.length - n0 > 8) want--; }
      }
      // (in the desert nothing grows by itself: what palms there are were planted in rows, of one age and one spacing to a row,
      // along the ways in, behind the stands and round the paddock)
      if (palm) {
        const q2 = stream(tr.id, 'avenues'), avenue = (pts, off, a, b) => { const p = q2.R(7.5, 11.5), H = q2.R(6.5, 12.5); let left = p / 2, run = 0; for (let k = 0; k + 1 < pts.length; k++) { const u = pts[k], v = pts[k + 1], l = Math.hypot(v[0] - u[0], v[1] - u[1]); if (l < 0.01) continue; for (left -= l; left < 0; left += p) { const t = 1 + left / l, s = run + l * t; if (t < 0 || s < a || s > b || q2.yes(0.05)) continue; plant(u[0] + (v[0] - u[0]) * t - (v[1] - u[1]) / l * off, u[1] + (v[1] - u[1]) * t + (v[0] - u[0]) / l * off, H * q2.R(0.93, 1.07), 'palm'); } run += l; } };
        for (const l of S.lanes) if (q2.yes(0.5)) { avenue(l.pts, l.w / 2 + 3.4, 0, 1e9); if (q2.yes(0.4)) avenue(l.pts, -l.w / 2 - 3.4, 0, 1e9); }
        for (const o of publics) for (let k = 0, s = q2.R(0, 200); k < 3; k++) { const e = s + q2.R(120, 340), sd = q2.sign(); avenue(o.pts, sd * 8, s, e); if (q2.yes(0.5)) avenue(o.pts, -sd * 8, s, e); s = e + q2.R(150, 500); }
        for (const s of S.stands) if (q2.yes(0.45)) { const a = s.segs[0], b = s.segs[s.n - 1], d = (s.rows ? s.rows * 0.82 + 4.4 : 19) - 6.3 + q2.R(3.5, 6), nx = -Math.sin(a.h) * s.side, ny = Math.cos(a.h) * s.side; avenue([[a.x + nx * d, a.y + ny * d], [b.x + nx * d, b.y + ny * d]], 0, 0, 1e9); }
        if (S.pads && S.pads[0]) { const e = S.pads[0], sg = ps ? 1 : -1; avenue(e.R, 4 * sg, 0, 1e9); avenue(e.L.length ? [e.L[0], e.R[0]] : [], -4 * sg, 0, 1e9); }
      }
      for (const p of S.court || []) { const k = palm ? 'palm' : R[fir(R[0]) && r.yes(0.5) ? 0 : 1] || R[0]; S.trees.push({ x: p[0], y: p[1], H: r.R(8, 15), v: k, shrub: 0 }); }
      // the open land to the edge of the ground: woods of the same kinds, larger and rarer the further out, single trees
      const B = [Math.min(...tr.x), Math.max(...tr.x), Math.min(...tr.y), Math.max(...tr.y)], area = (B[1] - B[0] + 600) * (B[3] - B[2] + 600) / 1e6, far = P.rim > 0 && !palm;
      for (let k = 0; k < P.scatter * area; k++) { const x = r.R(B[0] - 300, B[1] + 300), y = r.R(B[2] - 300, B[3] + 300); if (gap(x, y) < 12) continue; const s = standAt(x, y); plant(x, y, palm ? r.R(6, 14) : s.H * r.R(0.8, 1.2), palm ? 'palm' : s.kd); if (r.yes(0.4)) for (let c = 0; c < 3; c++) plant(x + r.R(-11, 11), y + r.R(-11, 11), palm ? r.R(6, 14) : s.H * r.R(0.8, 1.1), palm ? 'palm' : s.kd); }
      yield 'surroundings'; if (far) for (let y = B[2] - 420; y <= B[3] + 420; y += 25) for (let x = B[0] - 420; x <= B[1] + 420; x += 25) { const d = Math.max(B[0] - 130 - x, x - B[1] - 130, B[2] - 130 - y, y - B[3] - 130); if (d < 0) continue; const s = standAt(x, y); if (hash(s.i, s.j, 11) > P.rim * 0.9 + Math.min(0.3, d / 900)) continue; plant(x + r.R(-10, 10), y + r.R(-10, 10), s.H * r.R(0.95, 1.2), s.kd); }
    }
  }

  // is this place taken by something of the plan (js/render3d.js: the marshals' posts and what stands by them keep off)
  SR.taken = (tr, x, y, r) => { const S = tr.s12; return !!(S && S.occ && S.occ.on(x, y, r, SOLID | ROAD)); };
  SR.planG = planG; SR.plan = tr => { for (const _ of planG(tr)); return tr.s12; }; SR.corners = corners;
})(typeof window !== 'undefined' ? window : globalThis);
