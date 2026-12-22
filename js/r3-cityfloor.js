// The ground of the two big cities (js/trackcity.js: tr.gen2.big): carriageways with their markings, the central
// reservation, kerbs, pavements, the blocks between, the bay with its quays and bridges, and what stands along the
// streets (lamps, signals, gantries, footbridges, palms). js/r3-bigcity.js puts the buildings on the plots.
//   F1.CityFloor.dressG(W, town)   the scenery list's share (js/render.js): room for the stands, street trees
//   F1.CityFloor.buildG(o)         the meshes (js/render3d.js buildTownG); returns the water's mesh or null
// Everything is laid out in the city's own street coordinates (u across, v along) and cut to size: large tiles where
// nothing changes, small ones by the circuit and round the corners, each clipped to the line it ends at.
(function (G) {
  'use strict';
  const F1 = G.F1, THREE = G.THREE, U = F1.U, C = {};

  // the nearest point of the lap, from a table: the sample nearest to each 6 m cell within 84 m of the lap, and beyond
  // it the distance alone in 30 m cells (searching the lap anew for every corner of every tile took 40 s)
  function lapField(tr) {
    if (tr.__lapField) return tr.__lapField;
    const N = tr.N, X = tr.x, Z = tr.y, A = 6, B = 30, R = 84, R2 = 420; let x0 = 1e9, z0 = 1e9, x1 = -1e9, z1 = -1e9;
    for (let i = 0; i < N; i++) { x0 = Math.min(x0, X[i]); x1 = Math.max(x1, X[i]); z0 = Math.min(z0, Z[i]); z1 = Math.max(z1, Z[i]); }
    const grid = (C, pad, step, rad) => {
      const gx = x0 - pad, gz = z0 - pad, nx = Math.ceil((x1 - x0 + 2 * pad) / C) + 1, nz = Math.ceil((z1 - z0 + 2 * pad) / C) + 1, D = new Float32Array(nx * nz).fill(1e18), I = new Int32Array(nx * nz).fill(-1), q = Math.ceil(rad / C);
      for (let i = 0; i < N; i += step) { const ci = Math.floor((X[i] - gx) / C), cj = Math.floor((Z[i] - gz) / C); for (let j = Math.max(0, cj - q); j <= Math.min(nz - 1, cj + q); j++) { const dz = gz + (j + 0.5) * C - Z[i]; for (let a = Math.max(0, ci - q); a <= Math.min(nx - 1, ci + q); a++) { const dx = gx + (a + 0.5) * C - X[i], d = dx * dx + dz * dz, k = j * nx + a; if (d < D[k]) { D[k] = d; I[k] = i; } } } }
      return (x, z) => { const a = Math.floor((x - gx) / C), j = Math.floor((z - gz) / C); return a < 0 || j < 0 || a >= nx || j >= nz ? -1 : I[j * nx + a]; };
    };
    const fine = grid(A, R, 1, R), wide = grid(B, R2, 6, R2), near = { i: -1, d: 1e9 };
    // (near: the sample and its distance, or null past max metres; the object is used again by the next call)
    const at = (x, z, max) => {
      const k = fine(x, z); if (k < 0) return null; let bi = k, bd = 1e18;
      for (let q = -4; q <= 4; q++) { const i = (k + q + N) % N, d = (x - X[i]) ** 2 + (z - Z[i]) ** 2; if (d < bd) { bd = d; bi = i; } }
      near.i = bi; near.d = Math.sqrt(bd); return near.d > max ? null : near;
    };
    const dist = (x, z) => { const m = at(x, z, 80); if (m) return m.d; const k = wide(x, z); return k < 0 ? 500 : Math.hypot(x - X[k], z - Z[k]); };
    return (tr.__lapField = { at, dist });
  }
  // how far a point lies beyond the race's own ground (its walls, pit lane and garages): negative inside
  function wallOf(tr) {
    const LF = lapField(tr), N = tr.N, L = tr.L, pit = tr.pit, ps = pit.side > 0 ? 1 : 0, bx = new Uint8Array(N);
    { const s0 = pit.boxS[9] - 22, s1 = pit.boxS[0] + 22 + (pit.boxS[0] < pit.boxS[9] ? L : 0); for (let s = s0; s <= s1; s += tr.ds) bx[Math.floor(((s % L) + L) % L / tr.ds) % N] = 1; }
    return (x, z) => {
      const m = LF.at(x, z, 76); if (!m) return 60;
      const bi = m.i, dl = (x - tr.x[bi]) * tr.nx[bi] + (z - tr.y[bi]) * tr.ny[bi], sd = dl > 0 ? 1 : 0;
      let lim = tr.barr[sd][bi] + 0.35;
      if (sd === ps && !isNaN(pit.off[bi])) lim = Math.max(lim, Math.abs(pit.off[bi]) + pit.lane / 2 + (bx[bi] ? 33 : 1.6));
      return Math.min(60, m.d - lim);
    };
  }
  C.wallOf = wallOf;

  // ---------- the scenery list ----------
  C.dressG = function* (W, town) {
    const tr = W.tr, big = town.big, F = big.field, RANK = big.RANK, dry = big.kind === 'boulevard', wall = wallOf(tr), r = U.rng(6121 + (tr.def.seed || 1));
    W.town = town;
    // room for the stands: a plot behind one gives up the ground it needs, or is left empty
    const st = W.decor.filter(it => it.type === 'stand'), foot = [];
    for (const s of st) { const h = s.h || 0, c = Math.cos(h), n = Math.sin(h), w = (s.w || 9) / 2 + 1, d = (s.d || 14) / 2 + 3; for (const [i, j] of [[-1, -1], [1, -1], [1, 1], [-1, 1], [0, 1], [0, -1]]) foot.push([s.x + c * i * w - n * j * d, s.y + n * i * w + c * j * d]); }
    const keep = [];
    for (const p of big.plots) {
      const c = Math.cos(p.a), s = Math.sin(p.a), R = Math.hypot(p.w, p.d) / 2; let q = p, gone = false;
      const hit = foot.filter(f => Math.hypot(f[0] - p.x, f[1] - p.z) < R + 1).map(f => { const x = f[0] - p.x, y = f[1] - p.z; return [x * c + y * s, -x * s + y * c]; }).filter(f => Math.abs(f[0]) < p.w / 2 + 1 && Math.abs(f[1]) < p.d / 2 + 1);
      if (hit.length) {
        // (the least that is cut off, from one side)
        const cut = [[1, 0], [-1, 0], [0, 1], [0, -1]].map(([i, j]) => { let m = 0; for (const f of hit) m = Math.max(m, i ? p.w / 2 - i * f[0] : p.d / 2 - j * f[1]); return { i, j, m: m + 1.5 }; }).sort((a, b) => a.m / (a.i ? p.w : p.d) - b.m / (b.i ? p.w : p.d))[0];
        const w = p.w - (cut.i ? cut.m : 0), d = p.d - (cut.j ? cut.m : 0);
        if (Math.min(w, d) < 14) gone = true;
        else { const ox = -cut.i * cut.m / 2, oy = -cut.j * cut.m / 2; q = Object.assign({}, p, { w, d, x: p.x + c * ox - s * oy, z: p.z + s * ox + c * oy, h: Math.min(w, d) < 20 ? Math.min(p.h, 60) : p.h }); }
      }
      if (!gone) keep.push(q);
    }
    big.standing = keep;
    yield 'big city dress';
    const pg = new Map(); for (const p of keep) { const R = Math.hypot(p.w, p.d) / 2, q = { p, c: Math.cos(p.a), s: Math.sin(p.a) }; for (let i = Math.floor((p.x - R) / 60); i <= Math.floor((p.x + R) / 60); i++) for (let j = Math.floor((p.z - R) / 60); j <= Math.floor((p.z + R) / 60); j++) { const k = i + ',' + j; if (!pg.has(k)) pg.set(k, []); pg.get(k).push(q); } }
    const built = big.built = (x, z, m) => { for (const q of pg.get(Math.floor(x / 60) + ',' + Math.floor(z / 60)) || []) { const a = x - q.p.x, b = z - q.p.z; if (Math.abs(a * q.c + b * q.s) < q.p.w / 2 + m && Math.abs(-a * q.s + b * q.c) < q.p.d / 2 + m) return true; } return false; };
    const stand = big.stand = (x, z, m) => { for (const s of st) if (Math.hypot(s.x - x, s.y - z) < 9 + m) return true; return false; };
    const LF = lapField(tr), seen = (x, z) => { const d = LF.dist(x, z); return d < 150 ? 2 : d < 300 ? 1 : 0; };
    const put = (type, u, v, rad, m = 1.4) => { const [x, z] = F.to(u, v), s = seen(x, z); if (!s || (s === 1 && r() < 0.35) || big.inland(x, z) < 3 || wall(x, z) < m || built(x, z, 1.5) || stand(x, z, 2)) return; const it = { type, x, y: z, r: rad, a: r() * 6 }; if (type === 'tree') it.c = W.theme.tree[Math.floor(r() * W.theme.tree.length)]; W.decor.push(it); };
    // palms on the reservations, palms or shade trees along the pavements
    for (let i = 0; i < F.us.length; i++) {
      yield 'big city dress';
      const K = RANK[F.colR[i]], v0 = F.vs[0], v1 = F.vs[F.vs.length - 1];
      for (let v = v0 + 6; v < v1; v += 11 + r() * 3) {
        const j = F.vs.findIndex(q => Math.abs(q - v) < 24); if (j >= 0) continue;
        if (K.med && Math.round((v - v0) / 12.5) % 3) put('palm', F.us[i], v, 3.6 + r() * 1.2, 1);
        for (const s of [-1, 1]) if (r() < (dry ? 0.62 : 0.8)) put(dry || (F.colR[i] === 'front' && r() < 0.7) ? 'palm' : 'tree', F.us[i] + s * (K.hw + 2.6), v, dry ? 3.4 + r() * 1.4 : 3 + r() * 2);
        if (F.colR[i] === 'front' && !dry) put('palm', F.us[i] - K.hw - 12, v, 3.8 + r());
      }
    }
    for (let j = 0; j < F.vs.length; j++) {
      yield 'big city dress';
      const K = RANK[F.rowR[j]], u0 = F.us[0], u1 = F.us[F.us.length - 1];
      for (let u = u0 + 8; u < u1; u += 13 + r() * 5) { if (F.us.some(q => Math.abs(q - u) < 30)) continue; for (const s of [-1, 1]) if (r() < (dry ? 0.4 : 0.7)) put(dry ? 'palm' : r() < 0.15 ? 'palm' : 'tree', u, F.vs[j] + s * (K.hw + 2.4), dry ? 3.2 + r() * 1.3 : 3 + r() * 1.8); }
    }
    // parks: shade trees in groups
    for (const P of big.parks) { yield 'big city dress'; const n = 60; for (let k = 0; k < n; k++) { const a = r(), b = r(), x = (P[0][0] * (1 - a) + P[1][0] * a) * (1 - b) + (P[3][0] * (1 - a) + P[2][0] * a) * b, z = (P[0][1] * (1 - a) + P[1][1] * a) * (1 - b) + (P[3][1] * (1 - a) + P[2][1] * a) * b, q = F.from(x, z); put(r() < 0.2 || dry ? 'palm' : 'tree', q[0], q[1], 3.4 + r() * 3, 3); } }
  };

  // ---------- the meshes ----------
  C.buildG = function* (o) {
    const { tr, W2, root, add, M, GFX, Acc, geoOf, col, std, pbr, T, offLine, ribbon, stoneKerb } = o;
    const N = tr.N, big = tr.gen2.big, F = big.field, RANK = big.RANK, dry = big.kind === 'boulevard', wall = wallOf(tr), nu = F.us.length - 1, nv = F.vs.length - 1, r = U.rng(8111 + (tr.def.seed || 1));
    const t0 = performance.now(), land = (x, z) => big.land(x, z);
    W2.townGates = tr.townGates = { side: [new Uint8Array(N), new Uint8Array(N)], list: [] };
    const LF = lapField(tr), nearI = LF.at, dist = LF.dist;
    // the street's height: the land's, easing on to the lap's own surface by its walls
    const Y = (x, z) => {
      const y0 = land(x, z) + 0.1, m = nearI(x, z, 40); if (!m) return y0;
      const i = m.i, dx = x - tr.x[i], dz = z - tr.y[i], dl = dx * tr.nx[i] + dz * tr.ny[i], lim = tr.barr[dl > 0 ? 1 : 0][i] + 0.6, on = F1.Tracks.surfS(tr, i * tr.ds + dx * tr.tx[i] + dz * tr.ty[i], U.clamp(dl, -lim, lim)) - 0.05;
      return y0 + (on - y0) * (1 - U.smooth(U.clamp((Math.abs(dl) - lim) / 14, 0, 1)));
    };

    // a tile in street coordinates, halved until it is small enough, then cut along each field's zero line
    const lift = { v: 0 }, uvS = { v: 9 }; let acc = null, fine = 5;
    const emit = P => {   // P: [x, z, u, v] in order
      if (P.length < 3) return;
      const id = P.map(p => acc.v(p[0], Y(p[0], p[1]) + lift.v, p[1], 0, 1, 0, p[0] / uvS.v, p[1] / uvS.v));
      for (let k = 1; k < P.length - 1; k++) { const a = P[0], b = P[k], c = P[k + 1], q = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]); if (Math.abs(q) < 1e-4) continue; if (q < 0) acc.t(id[0], id[k], id[k + 1]); else acc.t(id[0], id[k + 1], id[k]); }
    };
    const tile = function* (u0, v0, u1, v1, fields, corner) {
      const stack = [[u0, v0, u1, v1]]; let n = 0;
      while (stack.length) {
        if ((++n & 255) === 0) yield 'big city floor';
        const [a, b, c, d] = stack.pop(), w = c - a, h = d - b; if (w < 0.02 || h < 0.02) continue;
        const cu = (a + c) / 2, cv = (b + d) / 2, m = F.to(cu, cv), R = Math.hypot(w, h) / 2, far = dist(m[0], m[1]);
        let out = false, cut = false; for (const f of fields) { const q = f(m[0], m[1], cu, cv); if (q < -R * 1.15) { out = true; break; } if (q < R * 1.15) cut = true; } if (out) continue;
        let need = far > 70 + R ? 60 : far > 30 + R ? 14 : fine;
        if (cut && far < 70 + R) need = Math.min(need, 4); if (cut && corner && corner(cu, cv) < R + 9) need = Math.min(need, 3); if (cut) need = Math.min(need, 30);
        if (Math.max(w, h) > need * 1.3) { if (w > h * 1.6) { stack.push([a, b, cu, d], [cu, b, c, d]); } else if (h > w * 1.6) { stack.push([a, b, c, cv], [a, cv, c, d]); } else stack.push([a, b, cu, cv], [cu, b, c, cv], [a, cv, cu, d], [cu, cv, c, d]); continue; }
        let P = [[a, b], [c, b], [c, d], [a, d]].map(q => { const p = F.to(q[0], q[1]); return [p[0], p[1], q[0], q[1]]; });
        if (cut) for (const f of fields) {
          const s = P.map(p => f(p[0], p[1], p[2], p[3])); if (s.every(q => q >= 0)) continue; const O = [];
          for (let k = 0; k < P.length; k++) { const p = P[k], q = P[(k + 1) % P.length], x = s[k], y = s[(k + 1) % P.length]; if (x >= 0) O.push(p); if ((x >= 0) !== (y >= 0)) { const t = x / (x - y); O.push([0, 1, 2, 3].map(e => p[e] + (q[e] - p[e]) * t)); } }
          P = O; if (P.length < 3) break;
        }
        emit(P);
      }
    };
    // a rounded rectangle: metres inside its edge
    const rrect = (u0, v0, u1, v1, R) => { const cu = (u0 + u1) / 2, cv = (v0 + v1) / 2, hu = (u1 - u0) / 2 - R, hv = (v1 - v0) / 2 - R; return (x, z, u, v) => { const a = Math.abs(u - cu) - hu, b = Math.abs(v - cv) - hv; return R - Math.hypot(Math.max(a, 0), Math.max(b, 0)) - Math.min(Math.max(a, b), 0); }; };
    const cornerOf = (u0, v0, u1, v1) => (u, v) => Math.hypot(Math.min(Math.abs(u - u0), Math.abs(u - u1)), Math.min(Math.abs(v - v0), Math.abs(v - v1)));
    const wl = (x, z) => wall(x, z), dryLand = m => (x, z, u, v) => F.inland(u, v) - m, wet = !dry;

    // the kerb round an island: its face and a stone 30 cm wide
    const kerb = new Acc(), kerbRound = (u0, v0, u1, v1, R, extra) => {
      const P = [], side = (a, b) => { const l = Math.hypot(b[0] - a[0], b[1] - a[1]); let q = 0; while (q < l) { const u = a[0] + (b[0] - a[0]) * q / l, v = a[1] + (b[1] - a[1]) * q / l, p = F.to(u, v); P.push([u, v]); q += dist(p[0], p[1]) < 90 ? 5 : 30; } }, arc = (cu, cv, a0) => { for (let k = 0; k < 6; k++) { const t = a0 + k / 6 * Math.PI / 2; P.push([cu + Math.cos(t) * R, cv + Math.sin(t) * R]); } };
      side([u0 + R, v0], [u1 - R, v0]); arc(u1 - R, v0 + R, -Math.PI / 2); side([u1, v0 + R], [u1, v1 - R]); arc(u1 - R, v1 - R, 0); side([u1 - R, v1], [u0 + R, v1]); arc(u0 + R, v1 - R, Math.PI / 2); side([u0, v1 - R], [u0, v0 + R]); arc(u0 + R, v0 + R, Math.PI);
      const W = P.map(q => F.to(q[0], q[1])), mid = F.to((u0 + u1) / 2, (v0 + v1) / 2), n = W.length; let area = 0; for (let k = 0; k < n; k++) { const a = W[k], b = W[(k + 1) % n]; area += a[0] * b[1] - a[1] * b[0]; } void mid; const sg = area > 0 ? 1 : -1;
      let prev = null, along = 0;
      for (let k = 0; k <= n; k++) {
        const p = W[k % n], a = W[(k - 1 + n) % n], b = W[(k + 1) % n], l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, nx = (b[1] - a[1]) / l * sg, nz = -(b[0] - a[0]) / l * sg; if (k) along += Math.hypot(p[0] - W[k - 1][0], p[1] - W[k - 1][1]);
        if (wall(p[0], p[1]) < 0 || (wet && big.inland(p[0], p[1]) < 0.4) || (extra && !extra(p[0], p[1]))) { prev = null; continue; }
        const y = Y(p[0], p[1]), fx = p[0] - nx * 0.3, fz = p[1] - nz * 0.3, q = [kerb.v(p[0], y - 0.03, p[1], nx, 0, nz, along / 3, 0), kerb.v(p[0], y + 0.15, p[1], nx, 0, nz, along / 3, 0.35), kerb.v(p[0], y + 0.15, p[1], 0, 1, 0, along / 3, 0.35), kerb.v(fx, y + 0.15, fz, 0, 1, 0, along / 3, 1)];
        if (prev) for (const [i, j] of [[0, 1], [2, 3]]) { kerb.t(prev[i], q[i], prev[j]); kerb.t(prev[j], q[i], q[j]); }
        prev = q;
      }
    };

    // ---- carriageways ----
    const road = new Acc(), pave = new Acc(), lot = new Acc(), green = new Acc(), med = new Acc(), clipW = wet ? [dryLand(0.2)] : [];
    acc = road; uvS.v = 9; lift.v = 0;
    const U0 = F.us[0], U1 = F.us[nu], V0 = F.vs[0], V1 = F.vs[nv];
    for (let i = 0; i <= nu; i++) { const h = RANK[F.colR[i]].hw + 0.25; yield* tile(F.us[i] - h, V0, F.us[i] + h, V1, clipW); }
    for (let j = 0; j <= nv; j++) { const h = RANK[F.rowR[j]].hw + 0.25; for (let i = 0; i < nu; i++) yield* tile(F.us[i] + RANK[F.colR[i]].hw + 0.25, F.vs[j] - h, F.us[i + 1] - RANK[F.colR[i + 1]].hw - 0.25, F.vs[j] + h, clipW); }
    // ---- blocks: a ring of pavement, inside it paving, asphalt (a car park) or grass ----
    lift.v = 0.14; const parkAt = new Set(big.parks.map(P => { const q = F.from((P[0][0] + P[2][0]) / 2, (P[0][1] + P[2][1]) / 2); return Math.round(q[0] / 30) + ',' + Math.round(q[1] / 30); }));
    const block = function* (u0, v0, u1, v1, R, pw, kind) {
      const sd = rrect(u0, v0, u1, v1, R), co = cornerOf(u0, v0, u1, v1), W = [wl].concat(wet ? [dryLand(0.1)] : []);
      acc = pave; uvS.v = 4.8;
      const ring = [sd, (x, z, u, v) => pw - sd(x, z, u, v)].concat(W), k = Math.min(pw + 1, (u1 - u0) / 2, (v1 - v0) / 2);
      yield* tile(u0, v0, u1, v0 + k, ring, co); yield* tile(u0, v1 - k, u1, v1, ring, co); yield* tile(u0, v0 + k, u0 + k, v1 - k, ring, co); yield* tile(u1 - k, v0 + k, u1, v1 - k, ring, co);
      if (kind === 'lot') { acc = lot; uvS.v = 9; } else if (kind === 'green') { acc = green; uvS.v = 3.2; }
      yield* tile(u0 + pw * 0.7, v0 + pw * 0.7, u1 - pw * 0.7, v1 - pw * 0.7, [(x, z, u, v) => sd(x, z, u, v) - pw].concat(W), co);
      kerbRound(u0, v0, u1, v1, R);
    };
    for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) {
      const a = RANK[F.colR[i]], b = RANK[F.colR[i + 1]], c = RANK[F.rowR[j]], d = RANK[F.rowR[j + 1]], u0 = F.us[i] + a.hw, u1 = F.us[i + 1] - b.hw, v0 = F.vs[j] + c.hw, v1 = F.vs[j + 1] - d.hw, m = Math.round((u0 + a.pw + u1 - b.pw) / 60) + ',' + Math.round((v0 + c.pw + v1 - d.pw) / 60);
      if (u1 - u0 < 12 || v1 - v0 < 12) continue;
      const pk = parkAt.has(m), kind = pk ? 'green' : j === F.riverRow ? 'pave' : dry ? (r() < 0.6 ? 'lot' : 'pave') : r() < 0.12 ? 'lot' : 'pave';
      yield* block(u0, v0, u1, v1, Math.min(7, (u1 - u0) / 3, (v1 - v0) / 3), Math.min(a.pw, b.pw, c.pw, d.pw) + 1.5, kind);
    }
    // the promenade between the waterfront drive and the bay
    if (wet) { const h = RANK[F.colR[0]].hw; yield* block(U0 - h - 64, V0, U0 - h, V1, 0.5, 9, 'pave'); }
    // ---- reservations ----
    lift.v = 0.15; uvS.v = 3.2;
    const meds = []; for (let i = 0; i <= nu; i++) { const K = RANK[F.colR[i]]; if (K.med) for (let j = 0; j < nv; j++) meds.push([F.us[i] - K.med / 2, F.vs[j] + RANK[F.rowR[j]].hw + 6, F.us[i] + K.med / 2, F.vs[j + 1] - RANK[F.rowR[j + 1]].hw - 6]); }
    for (const [a, b, c, d] of meds) { const R = (c - a) / 2 - 0.1, sd = rrect(a, b, c, d, R); acc = dry ? med : green; yield* tile(a, b, c, d, [sd, (x, z) => wall(x, z) - 0.2].concat(wet ? [dryLand(0.2)] : []), cornerOf(a, b, c, d)); kerbRound(a, b, c, d, R, (x, z) => wall(x, z) > 0.2); }
    yield 'big city floor';
    // ---- markings: lane lines, edge lines, stop lines and crossings, beyond the race's walls only ----
    const mark = new Acc(true), white = col('#e9e8e2'), yellow = col('#d6a932'), WP = (u, v) => F.to(u, v);
    const quad = (u0, v0, u1, v1, c) => { const p = [WP(u0, v0), WP(u1, v0), WP(u1, v1), WP(u0, v1)], m = WP((u0 + u1) / 2, (v0 + v1) / 2); if (wall(m[0], m[1]) < 0.4 || (wet && big.inland(m[0], m[1]) < 1)) return; const id = p.map(q => mark.v(q[0], Y(q[0], q[1]) + 0.016, q[1], 0, 1, 0, q[0] / 9, q[1] / 9, c)), s = (p[1][0] - p[0][0]) * (p[2][1] - p[0][1]) - (p[1][1] - p[0][1]) * (p[2][0] - p[0][0]); if (s < 0) { mark.t(id[0], id[1], id[2]); mark.t(id[0], id[2], id[3]); } else { mark.t(id[0], id[2], id[1]); mark.t(id[0], id[3], id[2]); } };
    // (vert: along v at cross u; else along u at cross v)
    const line = (vert, at, w, s0, s1, dash, gap, c) => { for (let s = s0; s < s1; s += dash + gap) { const e = Math.min(s1, s + dash), m = vert ? WP(at, (s + e) / 2) : WP((s + e) / 2, at); if (dist(m[0], m[1]) > 190) continue; if (vert) quad(at - w / 2, s, at + w / 2, e, c); else quad(s, at - w / 2, e, at + w / 2, c); } };
    const street = function* (vert, at, K, s0, s1) {
      yield 'big city lines'; if (s1 - s0 < 14) return; const g = K.med ? K.med / 2 + 0.5 : 0, lw = (K.hw - 0.5 - g) / K.lanes;
      for (const sd of [-1, 1]) {
        for (let k = 1; k < K.lanes; k++) line(vert, at + sd * (g + k * lw), 0.12, s0 + 5, s1 - 5, 3, 6, white);
        line(vert, at + sd * (K.hw - 0.45), 0.12, s0 + 5, s1 - 5, 12, 0, white); line(vert, at + sd * (K.med ? g : 0.17), 0.12, s0 + 5, s1 - 5, 12, 0, yellow);
        const end = sd > 0 ? s1 - 4.6 : s0 + 4.6, q0 = at + (sd > 0) * 0 + 0, m = vert ? WP(at, end) : WP(end, at); void q0;
        if (dist(m[0], m[1]) < 130) {
          // (it drives on the right: the stop line lies across the half that comes to the junction)
          const rt = vert ? -sd : sd, a = at + rt * g, b = at + rt * (K.hw - 0.5); if (vert) quad(Math.min(a, b), end - 0.2, Math.max(a, b), end + 0.2, white); else quad(end - 0.2, Math.min(a, b), end + 0.2, Math.max(a, b), white);
          for (let c = -K.hw + 0.8; c < K.hw - 0.8; c += 1.1) { if (K.med && Math.abs(c) < g) continue; const z0 = sd > 0 ? s1 - 3.6 : s0 + 0.6; if (vert) quad(at + c, z0, at + c + 0.5, z0 + 3, white); else quad(z0, at + c, z0 + 3, at + c + 0.5, white); }
        }
      }
    };
    for (let i = 0; i <= nu; i++) for (let j = 0; j < nv; j++) yield* street(true, F.us[i], RANK[F.colR[i]], F.vs[j] + RANK[F.rowR[j]].hw, F.vs[j + 1] - RANK[F.rowR[j + 1]].hw);
    for (let j = 0; j <= nv; j++) for (let i = 0; i < nu; i++) yield* street(false, F.vs[j], RANK[F.rowR[j]], F.us[i] + RANK[F.colR[i]].hw, F.us[i + 1] - RANK[F.colR[i + 1]].hw);
    // ---- the race's own floor between the road and its walls ----
    {
      const ap = new Acc(), pS = tr.pit.side > 0 ? 1 : 0, wd = (sd, k) => (sd === pS && !isNaN(tr.pit.off[k]) ? tr.hwA[k] + 0.3 : tr.barr[sd][k] + 0.6), eo = k => tr.hwA[k] + 0.4;
      ribbon(ap, tr, 0, N, k => -Math.max(wd(0, k), eo(k)), k => -eo(k), -0.02, 9); ribbon(ap, tr, 0, N, k => -eo(k), k => -tr.hwA[k] + 0.2, -0.02, 9);
      ribbon(ap, tr, 0, N, k => tr.hwA[k] - 0.2, k => eo(k), -0.02, 9); ribbon(ap, tr, 0, N, k => eo(k), k => Math.max(wd(1, k), eo(k)), -0.02, 9);
      for (const a of [road, ap, lot]) { yield 'big city geo'; const g = yield* geoOf(a); if (g) { g.setAttribute('trk', offLine(g)); add(g, M.asphalt); } }
    }
    // (the lap's own gutter, drawn after this by js/render3d.js, which leaves the material to whoever lays the streets)
    if (!M.gutter) M.gutter = std({ color: '#8f8c84', roughness: 0.95, side: THREE.DoubleSide, envMapIntensity: 0.3 });
    const matte = (m, tone) => { if (m.roughnessMap) { m.roughnessMap = null; m.metalnessMap = null; m.metalness = 0; } m.roughness = tone; F1.R3S.noTile(m); return m; };
    const pk = dry ? 'bigPaveD' : 'bigPaveB';
    if (!M[pk]) M[pk] = T.has('city_tile') ? matte(pbr('city_tile', 1, { color: dry ? '#b3a48c' : '#8e8d88', envMapIntensity: 0.25 }), 0.92) : M.concrete;
    if (!M.bigGreen) M.bigGreen = T.has('grass') ? matte(pbr('grass', 1, { color: '#8fa860', envMapIntensity: 0.25 }), 0.95) : std({ color: '#4f6a34', roughness: 0.95 });
    if (!M.bigMed) M.bigMed = T.has('sand') ? matte(pbr('sand', 1, { color: '#c9b08c', envMapIntensity: 0.25 }), 0.96) : std({ color: '#a58c68', roughness: 0.96 });
    yield 'big city geo'; add(yield* geoOf(pave), M[pk]); yield 'big city geo'; if (green.k) add(yield* geoOf(green), M.bigGreen); if (med.k) add(yield* geoOf(med), M.bigMed);
    add(yield* geoOf(kerb), M.kerbStone || (M.kerbStone = std({ map: stoneKerb(), roughness: 0.9, side: THREE.DoubleSide, envMapIntensity: 0.4 })), { far: 480 });
    if (mark.k) add(yield* geoOf(mark), M.paint, { receive: true, order: 1, far: 320 });
    // ---- the bay: one sheet of water, the quays and the bridges' sides with their parapet ----
    let water = null;
    if (wet) {
      const b = W2.bounds, sg = new THREE.PlaneGeometry(9000, 9000); sg.rotateX(-Math.PI / 2); sg.translate((b.x0 + b.x1) / 2, 0.15, (b.y0 + b.y1) / 2); water = add(sg, M.water);
      const q = new Acc();
      for (const Q of big.quays) {
        yield 'big city quay'; let prev = null, along = 0;
        for (let k = 0; k < Q.pts.length; k++) {
          const p = Q.pts[k], a = Q.pts[Math.max(0, k - 1)], c = Q.pts[Math.min(Q.pts.length - 1, k + 1)], l = Math.hypot(c[0] - a[0], c[1] - a[1]) || 1, nx = (c[1] - a[1]) / l * Q.out, nz = -(c[0] - a[0]) / l * Q.out; if (k) along += Math.hypot(p[0] - Q.pts[k - 1][0], p[1] - Q.pts[k - 1][1]);
          const near = nearI(p[0], p[1], 60), y = near ? Y(p[0] - nx * 0.6, p[1] - nz * 0.6) + 0.14 : land(p[0], p[1]) + 0.24, ix = p[0] - nx * 0.4, iz = p[1] - nz * 0.4, top = y + (Q.bridge ? 1.05 : 0.55), id = [];
          id.push(q.v(p[0], -4, p[1], nx, 0, nz, along / 4, 0), q.v(p[0], top, p[1], nx, 0, nz, along / 4, (top + 4) / 4), q.v(p[0], top, p[1], 0, 1, 0, along / 4, 0), q.v(ix, top, iz, 0, 1, 0, along / 4, 0.1), q.v(ix, top, iz, -nx, 0, -nz, along / 4, 0.4), q.v(ix, y - 0.2, iz, -nx, 0, -nz, along / 4, 0));
          if (prev) for (const e of [0, 2, 4]) { q.t(prev[e], id[e], prev[e + 1]); q.t(prev[e + 1], id[e], id[e + 1]); q.t(prev[e], prev[e + 1], id[e]); q.t(prev[e + 1], id[e + 1], id[e]); }
          prev = id;
        }
      }
      add(yield* geoOf(q), M.concrete, { cast: true });
    }
    yield* pieces(o, { Y, wall, dist, F, RANK, dry, big, nu, nv, nearI });
    C.stats = { ms: Math.round(performance.now() - t0), tris: Math.round([road, pave, lot, green, med, kerb, mark].reduce((s, a) => s + a.ix.length / 3, 0)) };
    return water;
  };

  // ---------- what stands along the streets (js/r3-kit.js pieces of the big cities) ----------
  function* pieces(o, q) {
    const { tr, root, GFX } = o, { Y, wall, dist, F, RANK, dry, big, nu, nv } = q, K = F1.Kit, N = tr.N, ds = tr.ds, r = U.rng(9311 + (tr.def.seed || 1));
    if (!K || !K.ok || !F1.BigCity || !F1.BigCity.signMat) return;
    const opt = { adMat: F1.BigCity.signMat(GFX), adCast: false }, wide = Object.assign({ lod: [110, 300], far: 1400 }, opt);
    const L = { bc_lamp_double: [], bc_lamp_single: [], bc_signal: [], bc_gantry: [], bc_footbridge: [], bc_pylon: [], bc_planter: [], bc_busstop: [] };
    const dirOf = (u, v, du, dv) => { const a = F.to(u, v), b = F.to(u + du, v + dv), l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1; return [(b[0] - a[0]) / l, (b[1] - a[1]) / l]; };
    const headZ = (x, z) => K.heading(z, -x);   // (the piece's +Z to a direction)
    const free = (x, z, m) => wall(x, z) > m && (dry || big.inland(x, z) > 2) && !big.stand(x, z, 1);
    const put = (n, x, z, h, v = 0) => L[n].push({ x, y: Y(x, z) + (n === 'bc_gantry' || n === 'bc_footbridge' ? -0.05 : 0.13), z, h, v });
    // lamps: pairs on a reservation, single ones along the kerbs
    const lamps = function* (vert, at, kk, s0, s1) {
      yield 'big city lamps'; const st = 34;
      for (let s = s0 + 9; s < s1 - 6; s += st) {
        const u = vert ? at : s, v = vert ? s : at, [x, z] = F.to(u, v); if (dist(x, z) > 260) continue; const al = dirOf(u, v, vert ? 0 : 4, vert ? 4 : 0);
        if (kk.med && free(x, z, 0.7)) put('bc_lamp_double', x, z, K.heading(al[0], al[1]));
        for (const sd of [-1, 1]) { if (kk.med && !free(x, z, 0.7) && 0) continue; const cu = u + (vert ? sd * (kk.hw + 0.8) : 0), cv = v + (vert ? 0 : sd * (kk.hw + 0.8)), [px, pz] = F.to(cu, cv); if (!free(px, pz, 0.7)) continue; const to = dirOf(cu, cv, vert ? -sd : 0, vert ? 0 : -sd); put('bc_lamp_single', px, pz, headZ(to[0], to[1])); }
      }
    };
    for (let i = 0; i <= nu; i++) for (let j = 0; j < nv; j++) yield* lamps(true, F.us[i], RANK[F.colR[i]], F.vs[j] + RANK[F.rowR[j]].hw, F.vs[j + 1] - RANK[F.rowR[j + 1]].hw);
    for (let j = 0; j <= nv; j++) for (let i = 0; i < nu; i++) yield* lamps(false, F.vs[j], RANK[F.rowR[j]], F.us[i] + RANK[F.colR[i]].hw, F.us[i + 1] - RANK[F.colR[i + 1]].hw);
    // signals at the junctions by the circuit: at the kerb on the driver's left, the arm out over the road
    for (let i = 0; i <= nu; i++) for (let j = 0; j <= nv; j++) {
      const m = F.to(F.us[i], F.vs[j]); if (dist(m[0], m[1]) > 170) continue; const a = RANK[F.colR[i]], b = RANK[F.rowR[j]];
      for (const [du, dv] of [[0, 1], [0, -1], [1, 0], [-1, 0]]) {
        const back = (dv ? b : a).hw + 2.2, wd = (dv ? a : b).hw + 0.9, D = dirOf(F.us[i], F.vs[j], du * 4, dv * 4), base = F.to(F.us[i] - du * back, F.vs[j] - dv * back), n = [-D[1], D[0]], x = base[0] - n[0] * wd, z = base[1] - n[1] * wd;
        if (free(x, z, 0.7) && wall(x + n[0] * 7, z + n[1] * 7) > 0.4) put('bc_signal', x, z, K.heading(D[0], D[1]));
      }
    }
    // over the lap: gantries and footbridges on its straights, clear of the pits
    { let last = -1e9, nG = 0, nB = 0; const step = Math.round(20 / ds), room = (i, w) => { for (let k = -4; k <= 4; k++) { const j = (i + k + N) % N; if (tr.barr[0][j] > w || tr.barr[1][j] > w || Math.abs(tr.kap[j]) > 1 / 900 || !isNaN(tr.pit.off[j])) return false; } return true; };
      for (let i = Math.round(150 / ds); i < N - Math.round(120 / ds); i += step) {
        if (i * ds - last < (dry ? 330 : 250)) continue; const x = tr.x[i], z = tr.y[i], P = (d, a) => [x + tr.nx[i] * d + tr.tx[i] * a, z + tr.ny[i] * d + tr.ty[i] * a];
        if (nB < 3 && (nG + nB) % 3 === 1 && room(i, 18.5) && [-1, 1].every(s => [20, 24, 28].every(d => [-3, 3].every(a => { const p = P(s * d, a); return free(p[0], p[1], 0.6) && !big.built(p[0], p[1], 0.5); })))) { put('bc_footbridge', x, z, K.heading(tr.nx[i], tr.ny[i])); last = i * ds; nB++; }
        else if (nG < 7 && room(i, 10) && (nG + nB) % 3 !== 1 | nB >= 3) { put('bc_gantry', x, z, headZ(-tr.tx[i], -tr.ty[i]), nG); last = i * ds; nG++; }
        else if ((nG + nB) % 3 === 1 && i * ds - last > 700) nB++;
      } }
    // tall signs, bus stops and planters on the pavements
    for (let i = 0; i <= nu; i++) { const kk = RANK[F.colR[i]]; yield 'big city signs';
      for (let j = 0; j < nv; j++) for (const sd of [-1, 1]) for (let v = F.vs[j] + RANK[F.rowR[j]].hw + 24, k = 0; v < F.vs[j + 1] - RANK[F.rowR[j + 1]].hw - 20; v += 26 + r() * 14, k++) {
        const u = F.us[i] + sd * (kk.hw + 5.4), [x, z] = F.to(u, v); if (dist(x, z) > 130 || !free(x, z, 3.4) || big.built(x, z, 3)) continue; const al = dirOf(u, v, 0, 4), t = r();
        if (dry && kk.med && t < 0.22) put('bc_pylon', x, z, K.heading(al[0], al[1]), Math.floor(r() * 3)); else if (t < 0.34) { const to = dirOf(u, v, -sd, 0); put('bc_busstop', x - to[0] * -2.6, z - to[1] * -2.6, headZ(to[0], to[1])); } else if (t < 0.8) put('bc_planter', x, z, K.heading(al[0], al[1]), dry ? 1 : Math.floor(r() * 3));
      } }
    for (const n of Object.keys(L)) { yield 'big city pieces'; if (L[n].length) K.instances(root, n, L[n], /gantry|footbridge|pylon/.test(n) ? wide : opt); }
    C.pieces = Object.fromEntries(Object.entries(L).map(([k, v]) => [k, v.length]));
  }
  F1.CityFloor = C;
})(typeof window !== 'undefined' ? window : globalThis);
