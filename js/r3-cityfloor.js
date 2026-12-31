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
    { const s0 = pit.boxEnds[0] - 22, s1 = pit.boxEnds[1] + 22 + (pit.boxEnds[1] < pit.boxEnds[0] ? L : 0); for (let s = s0; s <= s1; s += tr.ds) bx[Math.floor(((s % L) + L) % L / tr.ds) % N] = 1; }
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
    const put = (type, u, v, rad, m = 1.4) => { const [x, z] = F.to(u, v), s = seen(x, z); if (!s || (s === 1 && r() < 0.35) || big.inland(x, z) < 3 || wall(x, z) < m || built(x, z, 1.5) || stand(x, z, 10) || (big.view && big.view(x, z))) return; const it = { type, x, y: z, r: rad, a: r() * 6 }; if (type === 'tree') it.c = W.theme.tree[Math.floor(r() * W.theme.tree.length)]; W.decor.push(it); };
    // what a street race puts up for the weekend on the free ground beside the lap: guests' suites, rows of tents, screens
    // (js: suites, below). Laid out here, so that no tree or lamp is set where one of them stands
    {
      const N = tr.N, L = big.suites = [], other = W.decor.filter(it => it.type !== 'stand' && it.type !== 'tree' && it.type !== 'palm' && it.x != null), ps = tr.pit && tr.pit.side > 0 ? 1 : -1, q = U.rng(9311 + (tr.def.seed || 1));
      const onSt = (x, z) => { const p = F.from(x, z); for (let i = 0; i < F.us.length; i++) if (Math.abs(p[0] - F.us[i]) < RANK[F.colR[i]].hw + 0.6) return true; for (let j = 0; j < F.vs.length; j++) if (Math.abs(p[1] - F.vs[j]) < RANK[F.rowR[j]].hw + 0.6) return true; return false; };
      const ok = (x, z) => wall(x, z) > 4.4 && big.inland(x, z) > 4 && !built(x, z, 1) && !stand(x, z, 2) && !onSt(x, z);
      for (const sd of [-1, 1]) {
        yield 'big city dress'; let since = 260 * q();
        for (let i = 0; i < N;) {
          const step = m => { i += Math.max(1, Math.round(m / tr.ds)); since += m; }, b = tr.barr[sd > 0 ? 1 : 0][i], x0 = tr.x[i] + tr.nx[i] * sd * (b + 5.4), z0 = tr.y[i] + tr.ny[i] * sd * (b + 5.4);
          if (!ok(x0, z0)) { step(4); continue; }
          const x = q(), kind = since > 420 ? 'screen' : x < (dry ? 0.72 : 0.5) ? 'suite' : x < (dry ? 0.9 : 0.78) ? 'tents' : 'gap'; if (kind === 'gap') { step(18 + q() * 26); continue; }
          let done = false;
          for (const len of kind === 'screen' ? [14] : kind === 'tents' ? [40, 30, 20] : q() < 0.5 ? [48, 36, 24, 18] : [36, 30, 24, 18]) {
            // (its front along the line between the wall's two ends, far enough off that it clears the wall between them)
            const e = i + Math.round(len / tr.ds); if (e >= N) continue; const be = tr.barr[sd > 0 ? 1 : 0][e], x1 = tr.x[e] + tr.nx[e] * sd * (be + 5.4), z1 = tr.y[e] + tr.ny[e] * sd * (be + 5.4), l = Math.hypot(x1 - x0, z1 - z0); if (l < len * 0.8 || l > len * 1.3) continue;
            const tx = (x1 - x0) / l, tz = (z1 - z0) / l, m = Math.floor((i + e) / 2), nx = -tr.nx[m] * sd, nz = -tr.ny[m] * sd, s = -tz * nx + tx * nz > 0 ? 1 : -1, fx = -tz * s, fz = tx * s, d = kind === 'suite' ? 9 : kind === 'tents' ? 6 : 3; let good = true;
            for (let a = 0; good && a <= len; a += 3) for (const n of [0, d / 2, d + 0.5]) if (!ok(x0 + tx * a - fx * n, z0 + tz * a - fz * n)) { good = false; break; }
            if (good) for (const it of other) { const ax = it.x - x0, az = (it.y != null ? it.y : it.z) - z0, a = ax * tx + az * tz, n = -(ax * fx + az * fz); if (a > -3 && a < len + 3 && n > -2 && n < d + 3) { good = false; break; } }
            if (!good) continue;
            const p = { kind, x: x0 + tx * len / 2 - fx * d / 2, z: z0 + tz * len / 2 - fz * d / 2, a: Math.atan2(tz, tx), w: len, d, tx, tz, fx, fz, fl: dry ? (q() < 0.6 ? 3 : 2) : q() < 0.75 ? 2 : 3, seed: Math.floor(q() * 1e6), i, up: sd };
            L.push(p); const Q = { p, c: Math.cos(p.a), s: Math.sin(p.a) }, R2 = Math.hypot(len, d) / 2; for (let a = Math.floor((p.x - R2) / 60); a <= Math.floor((p.x + R2) / 60); a++) for (let j = Math.floor((p.z - R2) / 60); j <= Math.floor((p.z + R2) / 60); j++) { const k = a + ',' + j; if (!pg.has(k)) pg.set(k, []); pg.get(k).push(Q); }
            if (kind === 'screen') since = 0; done = true; step(len + 3 + q() * q() * 34); break;
          }
          if (!done) step(6);
        }
      }
      void ps;
    }
    const quayS = !dry;   // (the marina's waterfront: open to the water)
    // (what a guest looks over and what the cars look at is kept clear: the ground before a suite or a screen, out to the wall)
    big.view = (x, z) => { for (const p of big.suites) { const ax = x - p.x, az = z - p.z; if (Math.abs(ax) + Math.abs(az) > 90) continue; const a = ax * p.tx + az * p.tz, n = ax * p.fx + az * p.fz; if (n > -p.d && n < 22 && Math.abs(a) < p.w / 2 + 3 + Math.max(0, n) * (p.kind === 'screen' ? 0.9 : 0.35)) return true; } return false; };
    // palms on the reservations, palms or shade trees along the pavements
    for (let i = 0; i < F.us.length; i++) {
      yield 'big city dress';
      const K = RANK[F.colR[i]], v0 = F.vs[0], v1 = F.vs[F.vs.length - 1];
      for (let v = v0 + 6; v < v1; v += 11 + r() * 3) {
        const j = F.vs.findIndex(q => Math.abs(q - v) < 24); if (j >= 0) continue;
        if (K.med && Math.round((v - v0) / 12.5) % 3) put('palm', F.us[i], v, 3.6 + r() * 1.2, 1);
        for (const s of [-1, 1]) if (r() < (dry ? 0.62 : 0.8) && !(quayS && s < 0 && F.colR[i] === 'front')) put(dry || (F.colR[i] === 'front' && r() < 0.7) ? 'palm' : 'tree', F.us[i] + s * (K.hw + 2.6), v, dry ? 3.4 + r() * 1.4 : 3 + r() * 2);
      }
    }
    for (let j = 0; j < F.vs.length; j++) {
      yield 'big city dress';
      const K = RANK[F.rowR[j]], u0 = F.us[0], u1 = F.us[F.us.length - 1];
      for (let u = u0 + 8; u < u1; u += 13 + r() * 5) { if (F.us.some(q => Math.abs(q - u) < 30)) continue; for (const s of [-1, 1]) if (r() < (dry ? 0.4 : 0.7)) put(dry ? 'palm' : r() < 0.15 ? 'palm' : 'tree', u, F.vs[j] + s * (K.hw + 2.4), dry ? 3.2 + r() * 1.3 : 3 + r() * 1.8); }
    }
    // the marina's open lots: small squares under trees
    if (!dry) for (const q of big.lots) { yield 'big city dress'; const c = Math.cos(q.a), s = Math.sin(q.a); for (let k = 0; k < 7; k++) { const a = (r() - 0.5) * (q.w - 6), b = (r() - 0.5) * (q.d - 6), p = F.from(q.x + a * c - b * s, q.z + a * s + b * c); put(r() < 0.3 ? 'palm' : 'tree', p[0], p[1], 3.2 + r() * 2, 2.4); } }
    // parks: shade trees in groups
    for (const P of big.parks) { yield 'big city dress'; const n = 60; for (let k = 0; k < n; k++) { const a = r(), b = r(), x = (P[0][0] * (1 - a) + P[1][0] * a) * (1 - b) + (P[3][0] * (1 - a) + P[2][0] * a) * b, z = (P[0][1] * (1 - a) + P[1][1] * a) * (1 - b) + (P[3][1] * (1 - a) + P[2][1] * a) * b, q = F.from(x, z); put(r() < 0.2 || dry ? 'palm' : 'tree', q[0], q[1], 3.4 + r() * 3, 3); } }
  };

  // ---------- the meshes ----------
  C.buildG = function* (o) {
    const { tr, W2, add, M, GFX, Acc, geoOf, col, std, pbr, T, offLine, ribbon, stoneKerb } = o;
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
    const U0 = F.us[0], V0 = F.vs[0], V1 = F.vs[nv];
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
      // (the city's own streets and car parks: the lap's asphalt, with the city's light read pixel by pixel)
      if (!M.bigRoad) { M.bigRoad = M.asphalt.clone(); M.bigRoad.userData = Object.assign({}, M.asphalt.userData, { cityPx: true }); delete M.bigRoad.userData.r3s; delete M.bigRoad.userData.c0; }
      for (const a of [road, ap, lot]) { yield 'big city geo'; const g = yield* geoOf(a); if (g) { g.setAttribute('trk', offLine(g)); add(g, a === ap ? M.asphalt : M.bigRoad); } }
    }
    // the paint of the escape ground outside the slower bends: a field of the city's colour from the kerb to the wall, a white line
    // along its inner edge and a yellow one along its outer
    {
      const ms = m => Math.round(m / tr.ds), Rk = col(dry ? '#7a1f2b' : '#1b3f8c'), WH = col('#dcdcd6'), YE = col('#d9b21a'), pa = [new Acc(true), new Acc(true)], done = [new Uint8Array(N), new Uint8Array(N)], pS = tr.pit.side > 0 ? 1 : 0; let n = 0;
      for (const c of tr.apexes || []) {
        if (Math.abs(c.k) < 1 / 140) continue; const R = 1 / Math.abs(c.k), out = c.k > 0 ? 0 : 1; let ti = c.i, te = c.i; const same = i => { const v = tr.kap[((i % N) + N) % N]; return Math.abs(v) > 1 / 300 && Math.sign(v) === Math.sign(c.k); }; for (let q = 0; q < ms(200) && same(ti - 1); q++) ti--; for (let q = 0; q < ms(200) && same(te + 1); q++) te++;
        for (const [sd, i0, i1] of [[out, ti - ms(22), te + ms(U.clamp(R * 0.4, 18, 45))], [1 - out, ti - ms(6), te + ms(10)]]) {
          const g = sd ? 1 : -1, off = tr.hwA, a0 = k => off[k] + (tr.kerbW || 1.2) + 0.25, room = k => (sd === pS && !isNaN(tr.pit.off[k])) || done[sd][k] ? 0 : tr.barr[sd][k] - a0(k) - 0.55; let run = null; const flush = j => { if (run != null && (j - run) * tr.ds > 12) { const s0 = run, s1 = j - 1, wd = (i, k) => Math.max(0, Math.min(room(k), 14)) * U.smooth(Math.min(1, Math.min(i - s0, s1 - i) * tr.ds / 9)), put = (acc, f0, f1, cl) => { let idx = s0; for (; idx < s1; idx += 60) { const e = Math.min(s1, idx + 60), base = idx, fi = (f, k) => { let i = k; while (i < base) i += N; return f(wd(i, k)); }; const A = k => g * (a0(k) + fi(f0, k)), Z = k => g * (a0(k) + fi(f1, k)); if (g > 0) ribbon(acc, tr, idx, e, A, Z, -0.012, 9, cl); else ribbon(acc, tr, idx, e, Z, A, -0.012, 9, cl); } };
            put(pa[0], () => 0, w => w, Rk); put(pa[1], () => 0, w => Math.min(w, 0.3), WH); put(pa[1], w => Math.max(0, w - 0.32), w => w, YE); for (let i = s0; i <= s1; i++) done[sd][((i % N) + N) % N] = 1; n++; } run = null; };
          for (let i = i0; i <= i1 + 1; i++) { const k = ((i % N) + N) % N; if (i <= i1 && room(k) > 2) { if (run == null) run = i; } else flush(i); }
        }
      }
      if (!M.cityRunoff) { const ph = T.has('asphalt'), mk = () => { const m = std({ vertexColors: true, roughness: 0.9, normalMap: ph ? T.photo('asphalt_n', 9 / 2, false) : null }); if (ph) m.normalScale.set(0.6, 0.6); m.depthWrite = false; m.userData.wetK = [0.4, 1]; if (ph) F1.R3S.noTile(m); return m; }; M.cityRunoff = mk(); }
      pa.forEach((q, j) => { if (q.k) add(q.geo(), M.cityRunoff, { receive: true, order: 1 + j, far: 420 }); }); C.runoffs = n;
    }
    // (the lap's own gutter, drawn after this by js/render3d.js, which leaves the material to whoever lays the streets)
    if (!M.gutter) M.gutter = std({ color: '#8f8c84', roughness: 0.95, side: THREE.DoubleSide, envMapIntensity: 0.3 });
    const matte = (m, tone) => { if (m.roughnessMap) { m.roughnessMap = null; m.metalnessMap = null; m.metalness = 0; } m.roughness = tone; F1.R3S.noTile(m); return m; };
    const pk = dry ? 'bigPaveD' : 'bigPaveB';
    if (!M[pk]) M[pk] = T.has('city_tile') ? matte(pbr('city_tile', 1, { color: dry ? '#827f78' : '#84837f', envMapIntensity: 0.25 }), 0.92) : M.concrete;
    if (!M.bigGreen) M.bigGreen = T.has('grass') ? matte(pbr('grass', 1, { color: '#8fa860', envMapIntensity: 0.25 }), 0.95) : std({ color: '#4f6a34', roughness: 0.95 });
    if (!M.bigMed) M.bigMed = T.has('sand') ? matte(pbr('sand', 1, { color: '#8f8272', envMapIntensity: 0.25 }), 0.96) : std({ color: '#a58c68', roughness: 0.96 });
    M[pk].userData.cityPx = M.bigGreen.userData.cityPx = M.bigMed.userData.cityPx = true;
    yield 'big city geo'; add(yield* geoOf(pave), M[pk]); yield 'big city geo'; if (green.k) add(yield* geoOf(green), M.bigGreen); if (med.k) add(yield* geoOf(med), M.bigMed);
    add(yield* geoOf(kerb), M.kerbStone || (M.kerbStone = std({ map: stoneKerb(), roughness: 0.9, side: THREE.DoubleSide, envMapIntensity: 0.4 })), { far: 480 });
    if (mark.k) add(yield* geoOf(mark), M.paint, { receive: true, order: 1, far: 320 });
    // ---- the bay: one sheet of water, the quays and the bridges' sides with their parapet ----
    let water = null;
    if (wet) {
      const b = W2.bounds, sg = C.sea(9000, 9000, GFX.materials === 'simple'); sg.translate((b.x0 + b.x1) / 2, 0.15, (b.y0 + b.y1) / 2); water = add(sg, M.water, { sea: true });
      const q = new Acc(), rl = new Acc(), rail = (a, b, y0, y1) => { const dx = b[0] - a[0], dz = b[2] - a[2], l = Math.hypot(dx, dz) || 1, id = [rl.v(a[0], a[1] + y0, a[2], -dz / l, 0, dx / l, 0, 0), rl.v(b[0], b[1] + y0, b[2], -dz / l, 0, dx / l, 1, 0), rl.v(b[0], b[1] + y1, b[2], -dz / l, 0, dx / l, 1, 1), rl.v(a[0], a[1] + y1, a[2], -dz / l, 0, dx / l, 0, 1)]; rl.t(id[0], id[1], id[2]); rl.t(id[0], id[2], id[3]); };
      for (const Q of big.quays) {
        yield 'big city quay'; let prev = null, along = 0, lastT = null;
        for (let k = 0; k < Q.pts.length; k++) {
          const p = Q.pts[k], a = Q.pts[Math.max(0, k - 1)], c = Q.pts[Math.min(Q.pts.length - 1, k + 1)], l = Math.hypot(c[0] - a[0], c[1] - a[1]) || 1, nx = (c[1] - a[1]) / l * Q.out, nz = -(c[0] - a[0]) / l * Q.out; if (k) along += Math.hypot(p[0] - Q.pts[k - 1][0], p[1] - Q.pts[k - 1][1]);
          const near = nearI(p[0], p[1], 60), y = near ? Y(p[0] - nx * 0.6, p[1] - nz * 0.6) + 0.14 : land(p[0], p[1]) + 0.24, ix = p[0] - nx * 0.4, iz = p[1] - nz * 0.4, top = y + (Q.bridge ? 1.05 : 0.55), id = [];
          id.push(q.v(p[0], -4, p[1], nx, 0, nz, along / 4, 0), q.v(p[0], top, p[1], nx, 0, nz, along / 4, (top + 4) / 4), q.v(p[0], top, p[1], 0, 1, 0, along / 4, 0), q.v(ix, top, iz, 0, 1, 0, along / 4, 0.1), q.v(ix, top, iz, -nx, 0, -nz, along / 4, 0.4), q.v(ix, y - 0.2, iz, -nx, 0, -nz, along / 4, 0));
          if (prev) for (const e of [0, 2, 4]) { q.t(prev[e], id[e], prev[e + 1]); q.t(prev[e + 1], id[e], id[e + 1]); q.t(prev[e], prev[e + 1], id[e]); q.t(prev[e + 1], id[e + 1], id[e]); }
          prev = id;
          // (a steel rail along the wall where the circuit is near: two bars and a post every two metres)
          { const T = [p[0] - nx * 0.2, top, p[1] - nz * 0.2]; if (lastT && !Q.bridge && dist(p[0], p[1]) < 220) { rail(lastT, T, 0.48, 0.54); if (!F1.GfxDetail.plainCity(GFX)) rail(lastT, T, 0.22, 0.26); const L = Math.hypot(T[0] - lastT[0], T[2] - lastT[2]), n = Math.max(1, Math.round(L / 2)), ux = (T[0] - lastT[0]) / L, uz = (T[2] - lastT[2]) / L; for (let j = 0; j < n; j++) { const f = j / n, c = [lastT[0] + (T[0] - lastT[0]) * f, lastT[1] + (T[1] - lastT[1]) * f, lastT[2] + (T[2] - lastT[2]) * f]; rail([c[0] - ux * 0.025, c[1], c[2] - uz * 0.025], [c[0] + ux * 0.025, c[1], c[2] + uz * 0.025], 0, 0.52); } } lastT = T; }
          // (the wall's open ends closed)
          if (k === 0 || k === Q.pts.length - 1) { const e = [q.v(p[0], -4, p[1], nz, 0, -nx, 0, 0), q.v(p[0], top, p[1], nz, 0, -nx, 0, 1), q.v(ix, top, iz, nz, 0, -nx, 0.1, 1), q.v(ix, -4, iz, nz, 0, -nx, 0.1, 0)]; q.t(e[0], e[1], e[2]); q.t(e[0], e[2], e[3]); q.t(e[0], e[2], e[1]); q.t(e[0], e[3], e[2]); }
        }
      }
      add(yield* geoOf(q), M.concrete, { cast: true });
      if (rl.k) { if (!M.quayRail) M.quayRail = std({ color: '#6b7075', roughness: 0.5, metalness: 0.4, side: THREE.DoubleSide }); add(yield* geoOf(rl), M.quayRail, { far: 260 }); }
    }
    yield* pieces(o, { Y, wall, dist, F, RANK, dry, big, nu, nv, nearI });
    yield* cars(o, { Y, wall, dist, F, RANK, dry, big, nu, nv });
    // people on the closed streets and pavements behind the fence, in small groups, facing the track
    {
      const L = big.people = [], q = U.rng(6203 + (tr.def.seed || 1)), onS = (x, z) => { for (const s of big.suites || []) { const a = x - s.x, b = z - s.z; if (Math.abs(a * s.tx + b * s.tz) < s.w / 2 + 0.8 && Math.abs(a * s.fx + b * s.fz) < s.d / 2 + 0.8) return true; } return false; };
      for (const sd of [0, 1]) for (let i = 0; i < N && L.length < (F1.GfxDetail.plainCity(GFX) ? 260 : 900);) {
        i += Math.max(1, Math.round((5 + q() * q() * 30) / tr.ds)); const k = i % N, g = sd ? 1 : -1, n = 2 + Math.floor(q() * q() * 7), d0 = tr.barr[sd][k] + 1.5 + q() * 1.2;
        for (let e = 0; e < n; e++) { const j = (k + Math.round((e * 0.62 + q() * 0.25) / tr.ds)) % N, d = d0 + (e % 3 === 2 ? 0.9 : 0) + q() * 0.4, x = tr.x[j] + tr.nx[j] * g * d, z = tr.y[j] + tr.ny[j] * g * d; if (wall(x, z) < 0.9 || big.inland(x, z) < 2 || big.built(x, z, 0.4) || big.stand(x, z, -5) || onS(x, z)) break; L.push([x, z, Math.atan2(-tr.nx[j] * g, -tr.ny[j] * g) + (q() - 0.5) * 1.1]); }
      }
      yield 'big city people';
    }
    yield* suites(o, { land, dry, big });
    yield* traffic(o, { Y, land, wall, dist, F, RANK, dry, big, nu, nv });
    if (wet) { mirror(water, tr, big, M); yield* boats(o, { F, big, dist }); }
    glow(o, dry); dots(o, dry);
    C.stats = { ms: Math.round(performance.now() - t0), tris: Math.round([road, pave, lot, green, med, kerb, mark].reduce((s, a) => s + a.ix.length / 3, 0)) };
    return water;
  };

  // ---------- what stands along the streets (js/r3-kit.js pieces of the big cities) ----------
  function* pieces(o, q) {
    const { tr, root, GFX } = o, { Y, wall, dist, F, RANK, dry, big, nu, nv } = q, K = F1.Kit, N = tr.N, ds = tr.ds, r = U.rng(9311 + (tr.def.seed || 1));
    if (!K || !K.ok || !F1.BigCity || !F1.BigCity.signMat) return;
    const lite = F1.GfxDetail.plainCity(GFX), opt = { adMat: F1.BigCity.signMat(GFX), adCast: false }, wide = Object.assign({ lod: [110, 300], far: 1400, farLite: 900, cell: lite ? 420 : 260 }, opt),
      // (a draw is a kind in a cell: at the kit's 80 m a thousand lamps were 130 to 170 draws in one view. Large cells for
      // what is slim, and what stands on the pavement is let go where it is a few pixels high)
      posts = Object.assign({ lod: [30, 130], cell: lite ? 340 : 260, far: 900, farLite: 560 }, opt), low = Object.assign({ lod: [30, 110], cell: lite ? 260 : 220, far: 340, farLite: 170 }, opt);
    const L = { bc_lamp_double: [], bc_lamp_single: [], bc_signal: [], bc_gantry: [], bc_footbridge: [], bc_pylon: [], bc_planter: [], bc_busstop: [] };
    const dirOf = (u, v, du, dv) => { const a = F.to(u, v), b = F.to(u + du, v + dv), l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1; return [(b[0] - a[0]) / l, (b[1] - a[1]) / l]; };
    const headZ = (x, z) => K.heading(z, -x);   // (the piece's +Z to a direction)
    const free = (x, z, m) => wall(x, z) > m && (dry || big.inland(x, z) > 2) && !big.stand(x, z, 1) && !big.built(x, z, 0.4);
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
    // lamps along the water's edge, their heads over the promenade
    for (const Q of big.quays || []) { if (Q.bridge) continue; yield 'big city lamps'; let run = 12; for (let k = 1; k < Q.pts.length; k++) { const a = Q.pts[k - 1], b = Q.pts[k], l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1; run += l; if (run < 26) continue; const ix = -(b[1] - a[1]) / l * Q.out, iz = (b[0] - a[0]) / l * Q.out, x = b[0] + ix * 1.6, z = b[1] + iz * 1.6; if (dist(x, z) > 300 || !free(x, z, 0.8)) continue; run = 0; put('bc_lamp_single', x, z, headZ(ix, iz)); } }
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
        if (i * ds - last < (dry ? 185 : 140)) continue; const x = tr.x[i], z = tr.y[i], P = (d, a) => [x + tr.nx[i] * d + tr.tx[i] * a, z + tr.ny[i] * d + tr.ty[i] * a];
        if (nB < 7 && (nG + nB) % 2 === 1 && room(i, 18.5) && [-1, 1].every(s => [20, 24, 28].every(d => [-3, 3].every(a => { const p = P(s * d, a); return free(p[0], p[1], 0.6) && !big.built(p[0], p[1], 0.5); })))) { put('bc_footbridge', x, z, K.heading(tr.nx[i], tr.ny[i])); last = i * ds; nB++; }
        else if (nG < 12 && room(i, 10) && ((nG + nB) % 2 !== 1 || nB >= 7 || i * ds - last > (dry ? 340 : 230))) { put('bc_gantry', x, z, headZ(-tr.tx[i], -tr.ty[i]), nG); last = i * ds; nG++; }
      } }
    big.lamps = L.bc_lamp_double.map(p => [p.x, p.z, 1.5]).concat(L.bc_lamp_single.map(p => { return [p.x + Math.sin(p.h) * 1.4, p.z + Math.cos(p.h) * 1.4, 1]; }));
    big.over = L.bc_gantry.concat(L.bc_footbridge).map(p => [p.x, p.z]); // (the lamps' truss stops short of them, js/render3d.js lampTruss)
    // tall signs, bus stops and planters on the pavements
    for (let i = 0; i <= nu; i++) { const kk = RANK[F.colR[i]]; yield 'big city signs';
      for (let j = 0; j < nv; j++) for (const sd of [-1, 1]) for (let v = F.vs[j] + RANK[F.rowR[j]].hw + 24, k = 0; v < F.vs[j + 1] - RANK[F.rowR[j + 1]].hw - 20; v += 26 + r() * 14, k++) {
        const u = F.us[i] + sd * (kk.hw + 5.4), [x, z] = F.to(u, v); if (dist(x, z) > 130 || !free(x, z, 3.4) || big.built(x, z, 3)) continue; const al = dirOf(u, v, 0, 4), t = r();
        if (dry && kk.med && t < 0.22) put('bc_pylon', x, z, K.heading(al[0], al[1]), Math.floor(r() * 3)); else if (t < 0.34) { const to = dirOf(u, v, -sd, 0), bx = x + to[0] * 2.6, bz = z + to[1] * 2.6; if (free(bx, bz, 2.4) && free(bx + to[1] * 2.2, bz - to[0] * 2.2, 0.8) && free(bx - to[1] * 2.2, bz + to[0] * 2.2, 0.8)) put('bc_busstop', bx, bz, headZ(to[0], to[1])); } /* (room for it where it stands, 2.6 m nearer the kerb: one of Tanjara Bay's stood half inside the circuit's wall) */ else if (t < 0.8) put('bc_planter', x, z, K.heading(al[0], al[1]), dry ? 1 : Math.floor(r() * 3));
      } }
    for (const n of Object.keys(L)) { yield 'big city pieces'; if (L[n].length) K.instances(root, n, L[n], /gantry|footbridge|pylon/.test(n) ? wide : /lamp|signal/.test(n) ? posts : low); }
    C.pieces = Object.fromEntries(Object.entries(L).map(([k, v]) => [k, v.length]));
  }

  // each street between two junctions, once: vert along v at us[i], else along u at vs[j]
  function* spans(q) {
    const { F, RANK, nu, nv } = q;
    for (let i = 0; i <= nu; i++) for (let j = 0; j < nv; j++) yield [true, F.us[i], RANK[F.colR[i]], F.vs[j] + RANK[F.rowR[j]].hw, F.vs[j + 1] - RANK[F.rowR[j + 1]].hw];
    for (let j = 0; j <= nv; j++) for (let i = 0; i < nu; i++) yield [false, F.vs[j], RANK[F.rowR[j]], F.us[i] + RANK[F.colR[i]].hw, F.us[i + 1] - RANK[F.colR[i + 1]].hw];
  }

  // ---------- parked cars: at the kerbs of the side streets and in rows on the open car parks ----------
  const carGs = {}; let carM = null;
  // (lit: the same car with its lamps on, for the traffic: aE, what each corner gives out)
  function carGeo(lit) {
    const key = lit ? 'lit' : 'dark'; if (carGs[key]) return carGs[key];
    const P = [], N = [], C = [], I = [], prof = (pts, w, c) => {   // a side view drawn out to its width
      const n = pts.length, k0 = P.length / 3, tri = THREE.ShapeUtils.triangulateShape(pts.map(p => new THREE.Vector2(p[0], p[1])), []);
      for (const s of [-1, 1]) for (const p of pts) { P.push(p[0], p[1], s * w / 2); N.push(0, 0, s); C.push(c, c, c); }
      for (const t of tri) { I.push(k0 + t[0], k0 + t[2], k0 + t[1], k0 + n + t[0], k0 + n + t[1], k0 + n + t[2]); }
      for (let i = 0; i < n; i++) { const a = pts[i], b = pts[(i + 1) % n], l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, nx = -(b[1] - a[1]) / l, ny = (b[0] - a[0]) / l, k = P.length / 3; for (const [q, s] of [[a, -1], [b, -1], [b, 1], [a, 1]]) { P.push(q[0], q[1], s * w / 2); N.push(nx, ny, 0); C.push(c, c, c); } I.push(k, k + 1, k + 2, k, k + 2, k + 3); }
    };
    prof([[-2.14, 0.3], [-2.18, 0.74], [-1.35, 0.86], [-0.66, 1.38], [0.74, 1.42], [1.44, 0.92], [2.12, 0.82], [2.16, 0.3]], 1.78, 1);
    prof([[-1.12, 0.92], [-0.58, 1.33], [0.68, 1.36], [1.2, 0.97]], 1.81, 0.03);
    prof([[-1.75, 0.02], [-1.75, 0.34], [-1.05, 0.34], [-1.05, 0.02]], 1.7, 0.02); prof([[1.05, 0.02], [1.05, 0.34], [1.75, 0.34], [1.75, 0.02]], 1.7, 0.02);
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(C, 3)); g.setIndex(I);
    if (lit) {
      const E = new Float32Array(P.length); let k = P.length / 3;
      // (a lamp: a small face proud of the body at either end; the headlamps point down the road, seen from behind there is none)
      const face = (x, y, z, w, h, e) => { const s = Math.sign(x); for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) { P.push(x, y + b * h / 2, z + a * w / 2); N.push(s, 0, 0); C.push(0.4, 0.4, 0.4); } I.push(k, k + 1, k + 2, k, k + 2, k + 3); k += 4; return e; };
      const L = [[2.19, 0.66, -0.62, 0.36, 0.13, [3.2, 3.1, 2.8]], [2.19, 0.66, 0.62, 0.36, 0.13, [3.2, 3.1, 2.8]], [-2.21, 0.72, -0.62, 0.42, 0.12, [4.5, 0.12, 0.07]], [-2.21, 0.72, 0.62, 0.42, 0.12, [4.5, 0.12, 0.07]], [-2.2, 0.5, 0, 0.5, 0.1, [0.35, 0.35, 0.33]]], e2 = [...E]; for (const l of L) { face(...l); for (let i = 0; i < 4; i++) e2.push(...l[5]); }
      g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(C, 3)); g.setIndex(I); g.setAttribute('aE', new THREE.Float32BufferAttribute(e2, 3));
    }
    return (carGs[key] = g);
  }
  function* cars(o, q) {
    const { tr, root, col, std } = o, { Y, wall, dist, F, dry, big } = q, r = U.rng(5519 + (tr.def.seed || 1)), L = [], tones = ['#e6e6e2', '#e6e6e2', '#1e2124', '#8a8f96', '#8a8f96', '#4a5866', '#7a2a26', '#c9c4b6', '#30465e', '#b9bcc0'].map(c => col(c)), cap = F1.GfxDetail.plainCity(o.GFX) ? 420 : 1100;
    const put = (x, z, h, y0) => { if (L.length < cap) L.push([x, Y(x, z) + y0, z, h + (r() < 0.2 ? Math.PI : 0), 0.93 + r() * 0.12, tones[Math.floor(r() * tones.length)]]); };
    // (the car parks first: they are the open ground beside the lap)
    if (dry) for (const p of big.lots.map(p => [dist(p.x, p.z) - Math.max(p.w, p.d) / 2, p]).filter(p => p[0] < 210).sort((a, b) => a[0] - b[0])) {
      yield 'big city cars'; const b = p[1], c = Math.cos(b.a), s = Math.sin(b.a), full = 0.45 + r() * 0.5;
      for (let v = -b.d / 2 + 6, k = 0; v < b.d / 2 - 4; v += k++ % 2 ? 11.4 : 5.4) for (let u = -b.w / 2 + 5; u < b.w / 2 - 4; u += 2.7) { if (r() > full) continue; const x = b.x + u * c - v * s, z = b.z + u * s + v * c; if (wall(x, z) < 6 || big.stand(x, z, 5) || big.built(x, z, 2)) continue; put(x, z, -b.a + Math.PI / 2, 0.15); }
    }
    for (const [vert, at, kk, s0, s1] of spans(q)) {
      const m = vert ? F.to(at, (s0 + s1) / 2) : F.to((s0 + s1) / 2, at); if (dist(m[0], m[1]) > 200 || kk.med) continue; yield 'big city cars';
      for (const sd of [-1, 1]) for (let s = s0 + 13; s < s1 - 13; s += 6.1) { if (r() < 0.42) continue; const e = at + sd * (kk.hw - 1.25), p = vert ? F.to(e, s) : F.to(s, e), a = vert ? F.to(e, s + 3) : F.to(s + 3, e); if (wall(p[0], p[1]) < 7 || (!dry && big.inland(p[0], p[1]) < 3) || big.stand(p[0], p[1], 6)) continue; put(p[0], p[1], Math.atan2(-(a[1] - p[1]), a[0] - p[0]), 0.02); }
    }
    C.cars = L.length; C.carList = L; if (!L.length || !root.add) return;
    if (!carM) carM = std({ vertexColors: true, roughness: 0.38, metalness: 0.25, side: THREE.DoubleSide });
    const g = carGeo(), cells = new Map(); for (const c of L) { const k = Math.floor(c[0] / 420) + ',' + Math.floor(c[2] / 420); (cells.get(k) || cells.set(k, []).get(k)).push(c); }
    const m4 = new THREE.Matrix4(), Q = new THREE.Quaternion(), P = new THREE.Vector3(), S = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0);
    for (const l of cells.values()) { const im = new THREE.InstancedMesh(g, carM, l.length); l.forEach((c, i) => { im.setMatrixAt(i, m4.compose(P.set(c[0], c[1], c[2]), Q.setFromAxisAngle(up, c[3]), S.set(c[4], c[4], c[4]))); im.setColorAt(i, c[5]); }); im.computeBoundingSphere(); im.castShadow = false; im.receiveShadow = true; im.matrixAutoUpdate = false; im.name = 'bigCars'; root.add(im); }
  }

  // ---------- the side streets' traffic ----------
  // Cars that drive (one draw a cell, moved along their lane in the vertex shader), and beyond them their lamps alone as points.
  const LOGV = '#include <common>\n#include <logdepthbuf_pars_vertex>\n', LOGF = '#include <common>\n#include <logdepthbuf_pars_fragment>\n', NIGHT = '(1.0 - smoothstep(0.03, 0.45, uSelfK))';
  let liveM = null;
  function* traffic(o, q) {
    const { root, std, col, GFX } = o, { Y, land, wall, dist, F, dry, big } = q, S3 = F1.R3S.U; if (!S3 || !root.add) return; const r = U.rng(4177 + (o.tr.def.seed || 1)), lite = F1.GfxDetail.plainCity(GFX);
    const cp = [], cd = [], ck = [], near = [], far = big.farLamps = [], st = 34, W = (vert, a, s) => (vert ? F.to(a, s) : F.to(s, a)), tones = ['#e6e6e2', '#e6e6e2', '#17191c', '#17191c', '#8a8f96', '#4a5866', '#7a2a26', '#c9c4b6', '#30465e'].concat(dry ? ['#d9a520', '#e6e6e2'] : ['#c8372c', '#1f5fae']).map(c => col(c));
    for (const [vert, at, kk, s0, s1] of spans(q)) {
      // (a street with a median is two roads: the race may have one of them, the other keeps its traffic)
      for (const hv of kk.med ? [-1, 1] : [0]) {
      yield 'big city night'; let from = null; const open = [], w = kk.hw + 1.5, at3 = hv ? [hv * (kk.med / 2 + 0.6) / kk.hw, hv * 0.6, hv] : [-1, 0, 1], sds = hv ? [hv] : [-1, 1];
      for (let s = s0 - 2; s < s1; s += st / 2) {
        const e = Math.min(s + st / 2, s1 + 2), ok = [s, (s + e) / 2, e].every(t => at3.every(k => { const m = W(vert, at + k * kk.hw, t); return wall(m[0], m[1]) > 2 && (dry || big.inland(m[0], m[1]) > w * 0.2 + 3) && !big.stand(m[0], m[1], 3); }));
        if (ok && from == null) from = s; if (!ok && from != null) { open.push([from, s]); from = null; }
      }
      if (from != null) open.push([from, s1]);
      // (the lamps of every street as points of light, which is all one sees of them from afar)
      for (const [a, b] of open) for (let s = a + 11; s < b - 6; s += lite ? 68 : 34) for (const sd of sds) { const m = W(vert, at + sd * (kk.hw - 0.6), s); if (dist(m[0], m[1]) > 260) far.push([m[0], m[1], 1]); cp.push(m[0], land(m[0], m[1]) + 8.9, m[1]); cd.push(0, -1, 0); ck.push(0, 0, -1); }
      for (const [a, b] of open) if (b - a > 40) for (const sd of sds) for (let k = 0; k < kk.lanes; k++) {
        const e = at + sd * ((kk.med ? kk.med / 2 : 0) + (k + 0.5) * (kk.hw - 0.5 - (kk.med ? kk.med / 2 : 0)) / kk.lanes), fw = vert ? -sd : sd, A = W(vert, e, fw > 0 ? a : b), B = W(vert, e, fw > 0 ? b : a), l = Math.hypot(B[0] - A[0], B[1] - A[1]) || 1, v = 7 + r() * 6, dx = (B[0] - A[0]) / l, dz = (B[1] - A[1]) / l;
        for (let s = r() * 40; s < l; s += 16 + r() * r() * 74) {
          const ya = land(A[0], A[1]) + 0.75, yb = land(B[0], B[1]) + 0.75, d = dist(A[0] + dx * s, A[1] + dz * s);
          // (its street has no end where it is cut off: it comes out of the dark over 6 m, and goes the same way)
          if (d < 240) near.push([d, A[0], Y(A[0], A[1]), A[1], dx, dz, s, v, l, (Y(B[0], B[1]) - Y(A[0], A[1])) / l, 0.93 + r() * 0.14, Math.floor(r() * tones.length)]);
          for (const h of [-0.66, 0.66]) { cp.push(A[0] - dz * h, ya, A[1] + dx * h); cd.push(dx, (yb - ya) / l, dz); ck.push(s, v, l); }
        }
      }
      }
    }
    yield 'big city night'; C.traffic = cp.length / 3; C.drivers = 0;
    if (near.length) {
      near.sort((a, b) => a[0] - b[0]); near.length = Math.min(near.length, lite ? 90 : 320);
      if (!liveM) {
        liveM = std({ vertexColors: true, roughness: 0.32, metalness: 0.3, side: THREE.DoubleSide }); liveM.userData = { patchKey: 'cityDrive', patchExtra: sh => {
          sh.uniforms.uWvT = S3.uWindT; sh.uniforms.uSelfK = S3.uSelfK;
          sh.vertexShader = 'attribute vec4 aA; attribute vec4 aB; attribute vec4 aC; attribute vec3 aE; varying vec3 vE; uniform float uWvT;\n' + sh.vertexShader.replace('#include <beginnormal_vertex>', '#include <beginnormal_vertex>\n  objectNormal = vec3(aA.w * normal.x - aB.x * normal.z, normal.y, aB.x * normal.x + aA.w * normal.z);')
            .replace('#include <color_vertex>', '#include <color_vertex>\n  vColor.rgb *= mix(vec3(1.0), aC.rgb, step(0.5, color.r));')
            .replace('#include <begin_vertex>', '#include <begin_vertex>\n  { float s = mod(aB.y + aB.z * uWvT, aB.w), k = aC.w * smoothstep(0.0, 6.0, s) * smoothstep(0.0, 6.0, aB.w - s); vec3 p = position * k; transformed = vec3(aA.x + aA.w * (s + p.x) - aB.x * p.z, aA.y + p.y, aA.z + aB.x * (s + p.x) + aA.w * p.z); vE = aE; }');
          sh.fragmentShader = (/uniform float uSelfK/.test(sh.fragmentShader) ? '' : 'uniform float uSelfK;\n') + 'varying vec3 vE;\n' + sh.fragmentShader.replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n  totalEmissiveRadiance += vE * ' + NIGHT + ';');
        } };
      }
      const base = carGeo(true), cells = new Map(); for (const c of near) { const k = Math.floor((c[1] + c[4] * c[8] / 2) / 520) + ',' + Math.floor((c[3] + c[5] * c[8] / 2) / 520); (cells.get(k) || cells.set(k, []).get(k)).push(c); }
      for (const l of cells.values()) {
        const g = new THREE.InstancedBufferGeometry(); g.index = base.index; for (const n of ['position', 'normal', 'color', 'aE']) g.setAttribute(n, base.attributes[n]);
        const a = new Float32Array(l.length * 4), b = new Float32Array(l.length * 4), c4 = new Float32Array(l.length * 4), bb = new THREE.Box3();
        l.forEach((c, i) => { a.set([c[1], c[2] + 0.02, c[3], c[4]], i * 4); b.set([c[5], c[6], c[7], c[8]], i * 4); const t = tones[c[11]]; c4.set([t[0] != null ? t[0] : t.r, t[1] != null ? t[1] : t.g, t[2] != null ? t[2] : t.b, c[10]], i * 4); bb.expandByPoint(new THREE.Vector3(c[1], c[2], c[3])); bb.expandByPoint(new THREE.Vector3(c[1] + c[4] * c[8], c[2] + 2, c[3] + c[5] * c[8])); });
        g.setAttribute('aA', new THREE.InstancedBufferAttribute(a, 4)); g.setAttribute('aB', new THREE.InstancedBufferAttribute(b, 4)); g.setAttribute('aC', new THREE.InstancedBufferAttribute(c4, 4)); g.instanceCount = l.length;
        bb.expandByScalar(3); g.boundingBox = bb; g.boundingSphere = bb.getBoundingSphere(new THREE.Sphere());
        const m = new THREE.Mesh(g, liveM); m.name = 'bigDrive'; m.castShadow = false; m.receiveShadow = true; m.matrixAutoUpdate = false; root.add(m); C.drivers += l.length;
      }
    }
    const h = new THREE.BufferGeometry(); h.setAttribute('position', new THREE.Float32BufferAttribute(cp, 3)); h.setAttribute('aD', new THREE.Float32BufferAttribute(cd, 3)); h.setAttribute('aK', new THREE.Float32BufferAttribute(ck, 3));
    const tm = new THREE.ShaderMaterial({ uniforms: { uSelfK: S3.uSelfK, uT: S3.uWindT, uL: { value: new THREE.Vector3(...(dry ? [1.5, 1.05, 0.62] : [1.5, 1.32, 1.05])) } }, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false,
      vertexShader: LOGV + 'attribute vec3 aD; attribute vec3 aK; varying vec3 vC; uniform float uT; uniform float uSelfK; uniform vec3 uL;\nvoid main(){ bool lamp = aK.z < 0.0; float s = lamp ? 99.0 : mod(aK.x + aK.y * uT, aK.z); vec3 p = lamp ? position : position + aD * s; vec4 mv = viewMatrix * vec4(p, 1.0); float d = max(1.0, -mv.z), to = dot(aD, normalize(cameraPosition - p)); vC = to > 0.0 ? vec3(1.0, 0.93, 0.8) * (0.35 + 1.5 * to * to)  : vec3(0.9, 0.05, 0.03) * 0.75; float px = 420.0 / d; if (lamp) { px *= 1.3; vC = uL * smoothstep(50.0, 160.0, d); } vC *= min(1.0, px / 1.6) * (1.0 - smoothstep(1500.0, 3200.0, d)) * (lamp ? 1.0 : smoothstep(0.0, 6.0, s) * smoothstep(0.0, 6.0, aK.z - s) * smoothstep(35.0, 110.0, d)); gl_Position = projectionMatrix * mv; if (uSelfK > 0.45) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);\n#include <logdepthbuf_vertex>\n  gl_PointSize = clamp(px, 1.6, 7.0); }',
      fragmentShader: LOGF + 'uniform float uSelfK; varying vec3 vC;\nvoid main(){\n#include <logdepthbuf_fragment>\n  vec2 q = gl_PointCoord * 2.0 - 1.0; float d = dot(q, q); if (d > 1.0) discard; gl_FragColor = vec4(vC * (1.0 - d) * 1.4 * uSelfK * ' + NIGHT + ', 1.0);\n  #include <tonemapping_fragment>\n  #include <colorspace_fragment>\n}' });
    const tp = new THREE.Points(h, tm); tp.name = 'bigTraffic'; tp.frustumCulled = false; tp.matrixAutoUpdate = false; tp.renderOrder = 4; root.add(tp);
  }

  // ---------- guests' suites, tents and screens beside the lap ----------
  // Steel frames of two or three floors with glass fronts, a balcony on each floor and an awning over the top deck; rows of
  // white peaked tents lit from within; screens on scaffolds. All of one texture (what one sees inside is painted on it),
  // in six pieces round the lap. aE: how much of the painted light a face gives out by night.
  const BRAND = [['AUREX', '#0d5a3c', '#ffffff'], ['VANTA', '#f2c319', '#15171a'], ['KODIAK', '#17307f', '#ffd23e'], ['MERIDIAN', '#f3f5f4', '#0f7f74'], ['HALCYON', '#1f86d6', '#ffffff'], ['SLIPSTREAM', '#f4f5f7', '#c51f2f'], ['FERRO CORSA', '#a81428', '#ffffff'], ['ZIPPLE', '#d11f86', '#ffffff']];
  let suiteM = null, suiteLite = null;
  function suiteTex(lite) {
    const S = lite ? 0.5 : 1, c = document.createElement('canvas'); c.width = 2048 * S; c.height = 1024 * S; const x = c.getContext('2d'), r = U.rng(411); x.scale(S, S);
    // (a guest: legs, a jacket that falls from the shoulders, arms, sometimes one raised with a glass, head and hair; standing in no row)
    const people = (x0, y0, w, feet, tall, n, tone) => { for (let k = 0; k < n; k++) {
      const h = tall * (0.88 + r() * 0.2), px = x0 + 14 + (k - 0.1 + r() * 1.2) / n * (w - 28), Y = q => feet - h * q, sh = h * (0.105 + r() * 0.02) * (r() < 0.34 ? 0.66 : 1), col = tone[Math.floor(r() * tone.length)], skin = ['#7d5642', '#b98d70', '#4f3428', '#c9a186'][Math.floor(r() * 4)], turn = (r() - 0.5) * h * 0.03;
      x.fillStyle = r() < 0.7 ? '#15161a' : '#2b2f3a'; x.fillRect(px - sh * 0.62, Y(0.48), sh * 0.56, h * 0.48); x.fillRect(px + sh * 0.06, Y(0.48), sh * 0.56, h * 0.48);
      x.fillStyle = col; x.beginPath(); x.moveTo(px - sh * 0.35, Y(0.845)); x.quadraticCurveTo(px - sh * 1.05, Y(0.83), px - sh * 1.05, Y(0.76)); x.lineTo(px - sh * 0.78, Y(0.44)); x.lineTo(px + sh * 0.78, Y(0.44)); x.lineTo(px + sh * 1.05, Y(0.76)); x.quadraticCurveTo(px + sh * 1.05, Y(0.83), px + sh * 0.35, Y(0.845)); x.closePath(); x.fill();
      x.strokeStyle = col; x.lineCap = 'round'; x.lineWidth = Math.max(2, sh * 0.42); const up = r() < 0.35 ? (r() < 0.5 ? -1 : 1) : 0; for (const s of [-1, 1]) { x.beginPath(); x.moveTo(px + s * sh * 0.95, Y(0.785)); if (s === up) { x.lineTo(px + s * sh * 1.35, Y(0.63)); x.lineTo(px + s * sh * 0.7, Y(0.71)); } else { x.lineTo(px + s * sh * 1.18, Y(0.62)); x.lineTo(px + s * sh * 0.98, Y(0.48)); } x.stroke(); }
      const g = x.createLinearGradient(px - sh, 0, px + sh, 0); g.addColorStop(0, 'rgba(0,0,0,0.38)'); g.addColorStop(0.45, 'rgba(0,0,0,0)'); g.addColorStop(1, 'rgba(0,0,0,0.3)'); x.fillStyle = g; x.beginPath(); x.moveTo(px - sh, Y(0.8)); x.lineTo(px - sh * 0.78, Y(0.44)); x.lineTo(px + sh * 0.78, Y(0.44)); x.lineTo(px + sh, Y(0.8)); x.closePath(); x.fill();
      x.fillStyle = skin; x.fillRect(px - h * 0.02 + turn * 0.5, Y(0.88), h * 0.04, h * 0.05); x.beginPath(); x.ellipse(px + turn, Y(0.925), h * 0.043, h * 0.058, 0, 0, 7); x.fill();
      x.fillStyle = ['#17120f', '#33241a', '#17120f', '#6a553d', '#8d8a86'][Math.floor(r() * 5)]; x.beginPath(); x.ellipse(px + turn * 0.6, Y(0.945), h * 0.047, h * 0.046, 0, Math.PI * 0.95, Math.PI * 2.05); x.fill(); if (r() < 0.35) x.fillRect(px - h * 0.047, Y(0.945), h * 0.022, h * 0.075);
    } };
    // eight rooms, six metres by three: dim, the light under the ceiling, a bar or a screen on the back wall; the guests in three
    // rows, the front one dark against the room
    for (let k = 0; k < 8; k++) {
      const X = (k % 4) * 512, Yy = Math.floor(k / 4) * 256, warm = k % 3 !== 1; x.save(); x.beginPath(); x.rect(X, Yy, 512, 256); x.clip();
      const g = x.createLinearGradient(0, Yy, 0, Yy + 256); if (warm) { g.addColorStop(0, '#a88a66'); g.addColorStop(0.2, '#7d5f43'); g.addColorStop(0.7, '#4a3627'); g.addColorStop(1, '#1d1511'); } else { g.addColorStop(0, '#99a2af'); g.addColorStop(0.2, '#69727f'); g.addColorStop(0.7, '#3b424c'); g.addColorStop(1, '#15181d'); } x.fillStyle = g; x.fillRect(X, Yy, 512, 256);
      // (panels of the back wall, each a little lighter or darker)
      for (let q = 0; q < 6; q++) { x.fillStyle = 'rgba(' + (r() < 0.5 ? '0,0,0' : '255,236,210') + ',' + (0.03 + r() * 0.07).toFixed(3) + ')'; x.fillRect(X + q * 86, Yy + 30, 84, 226); }
      if (k % 2) { const bx = X + 40 + r() * 200; x.fillStyle = '#20150f'; x.fillRect(bx, Yy + 62, 190, 62); for (let row = 0; row < 2; row++) { x.fillStyle = 'rgba(255,214,150,0.55)'; x.fillRect(bx, Yy + 90 + row * 30, 190, 2); for (let q = 0; q < 17; q++) { x.fillStyle = ['#d9a24f', '#7fb4d8', '#c9744a', '#dfe3e6', '#5f8f5a'][Math.floor(r() * 5)]; x.globalAlpha = 0.5 + r() * 0.5; x.fillRect(bx + 6 + q * 10.8, Yy + 76 + row * 30 - r() * 4, 4, 14); } x.globalAlpha = 1; } }
      else { const bx = X + 60 + r() * 260, a = x.createLinearGradient(bx, 0, bx + 116, 0); a.addColorStop(0, '#355f86'); a.addColorStop(0.5, '#a9bccb'); a.addColorStop(1, '#4c5563'); x.fillStyle = '#0c0e11'; x.fillRect(bx - 4, Yy + 50, 124, 72); x.fillStyle = a; x.fillRect(bx, Yy + 54, 116, 64); x.fillStyle = '#6d7075'; x.fillRect(bx, Yy + 92, 116, 26); x.fillStyle = '#c2352b'; x.fillRect(bx + 50, Yy + 90, 22, 9); }
      { const B = BRAND[(k * 3 + 1) % 8], bx = X + (k % 2 ? 330 : 20) + r() * 40; x.globalAlpha = 0.62; x.fillStyle = B[1]; x.fillRect(bx, Yy + 44, 92, 30); x.fillStyle = B[2]; x.font = 'italic 900 17px "Exo 2", Arial, sans-serif'; x.textAlign = 'center'; x.fillText(B[0], bx + 46, Yy + 65, 84); x.globalAlpha = 1; }
      const veil = (c, a) => { x.fillStyle = 'rgba(' + c + ',' + a + ')'; x.fillRect(X, Yy + 20, 512, 236); }, room = warm ? '70,48,32' : '56,64,76';
      people(X, Yy, 512, Yy + 208, 112, 9, ['#4a4d55', '#8d8577', '#38435a', '#6a3a3c', '#2c2e34', '#7b8087']); veil(room, 0.42);
      people(X, Yy, 512, Yy + 232, 134, 7, ['#2c2f38', '#a39c8f', '#2a3448', '#5a2a2e', '#1c1d22', '#5d6168', '#d0cbc2']); veil(room, 0.22);
      { const a = x.createLinearGradient(0, Yy + 90, 0, Yy + 256); a.addColorStop(0, 'rgba(0,0,0,0)'); a.addColorStop(1, 'rgba(0,0,0,0.5)'); x.fillStyle = a; x.fillRect(X, Yy + 90, 512, 166); }
      people(X, Yy, 512, Yy + 268, 166, 4 + Math.floor(r() * 3), ['#14161b', '#1a2030', '#241417', '#0f1013', '#2a2c31', '#4b4740']);
      for (let q = 0; q < 3; q++) if (r() < 0.6) { x.fillStyle = 'rgba(190,220,255,0.95)'; x.fillRect(X + 30 + r() * 450, Yy + 140 + r() * 40, 5, 8); } // (a phone)
      { const a = x.createLinearGradient(0, Yy, 0, Yy + 74); a.addColorStop(0, warm ? 'rgba(255,232,194,0.95)' : 'rgba(236,243,255,0.95)'); a.addColorStop(0.16, warm ? 'rgba(255,226,180,0.5)' : 'rgba(224,234,250,0.5)'); a.addColorStop(1, 'rgba(255,235,205,0)'); x.fillStyle = a; x.fillRect(X, Yy, 512, 74); }
      x.fillStyle = '#ffffff'; for (let q = 0; q < 9; q++) x.fillRect(X + 16 + q * 57, Yy + 6, 26, 6); // (the ceiling's lamps)
      x.fillStyle = 'rgba(12,14,17,0.96)'; for (const q of [0, 170, 341, 508]) x.fillRect(X + q - 3, Yy, 7, 256); x.fillRect(X, Yy, 512, 4); x.fillRect(X, Yy + 249, 512, 7); x.restore();
    }
    // the bands: eight names
    BRAND.forEach((B, k) => { const X = (k % 4) * 512, Yy = 512 + Math.floor(k / 4) * 64; x.fillStyle = B[1]; x.fillRect(X, Yy, 512, 64); x.fillStyle = B[2]; x.font = 'italic 900 44px "Exo 2", Arial, sans-serif'; x.textAlign = 'center'; x.fillText(B[0], X + 256, Yy + 48, 440); });
    // four pictures for the screens: the order, the lap, a car's onboard at speed, a sponsor
    for (let k = 0; k < 4; k++) {
      const X = k * 512, Yy = 640; x.save(); x.beginPath(); x.rect(X, Yy, 512, 288); x.clip(); x.fillStyle = '#0b0e14'; x.fillRect(X, Yy, 512, 288);
      if (k < 3) {
        const g = x.createLinearGradient(0, Yy, 0, Yy + 288); g.addColorStop(0, ['#0c1430', '#17213c', '#0f1826'][k]); g.addColorStop(0.45, ['#2c3b6e', '#52608a', '#3a4a66'][k]); g.addColorStop(0.46, '#4c4f55'); g.addColorStop(1, '#2b2d31'); x.fillStyle = g; x.fillRect(X, Yy, 512, 288);
        for (let q = 0; q < 46; q++) { x.fillStyle = ['#ffd58a', '#9fc4ff', '#ffffff', '#ff8f6a'][q % 4]; x.fillRect(X + 150 + r() * 362, Yy + 40 + r() * 80, 3 + r() * 5, 3 + r() * 6); }
        x.fillStyle = '#e9ecef'; x.beginPath(); x.moveTo(X + 200, Yy + 288); x.lineTo(X + 338, Yy + 134); x.lineTo(X + 342, Yy + 134); x.lineTo(X + 222, Yy + 288); x.fill();
        const cx = X + 350 - k * 20, cy = Yy + 212; x.fillStyle = ['#d3202f', '#0f8f7f', '#f0a21a'][k]; x.beginPath(); x.moveTo(cx - 66, cy + 6); x.lineTo(cx - 20, cy - 30); x.lineTo(cx + 24, cy - 30); x.lineTo(cx + 70, cy + 6); x.closePath(); x.fill(); x.fillStyle = '#101114'; x.fillRect(cx - 92, cy - 12, 34, 44); x.fillRect(cx + 62, cy - 12, 34, 44); x.fillRect(cx - 78, cy + 20, 160, 9); x.fillStyle = '#17181c'; x.fillRect(cx - 12, cy - 46, 28, 18);
        x.fillStyle = 'rgba(8,10,14,0.88)'; x.fillRect(X + 12, Yy + 12, 122, 264); x.font = '700 17px Arial, sans-serif'; x.textAlign = 'left'; const NM = ['LAU', 'RUI', 'SHA', 'MAR', 'WHI', 'HAR', 'MOR', 'LIN', 'COS', 'BRA', 'DOH']; NM.forEach((n, q) => { x.fillStyle = ['#d3202f', '#0f8f7f', '#f0a21a', '#2f6fe0'][(q + k) % 4]; x.fillRect(X + 40, Yy + 24 + q * 23, 4, 15); x.fillStyle = '#fff'; x.fillText(String(q + 1), X + 18, Yy + 38 + q * 23); x.fillText(NM[(q * (k + 1)) % 11], X + 50, Yy + 38 + q * 23); });
      } else { x.fillStyle = '#c51f2f'; x.fillRect(X, Yy, 512, 288); x.fillStyle = '#ffffff'; x.font = 'italic 900 78px "Exo 2", Arial, sans-serif'; x.textAlign = 'center'; x.fillText('SLIPSTREAM', X + 256, Yy + 148, 470); x.font = '700 34px Arial, sans-serif'; x.fillText('NIGHT GRAND PRIX', X + 256, Yy + 204, 420); }
      x.fillStyle = 'rgba(0,0,0,0.16)'; for (let q = 0; q < 288; q += 4) x.fillRect(X, Yy + q, 512, 1); x.restore();
    }
    // plain white, tent cloth with the lamps behind it, a scaffold's face, and the guests at the rail (cut out)
    x.fillStyle = '#fff'; x.fillRect(0, 928, 124, 96);
    // (a ceiling seen from below: dark boards, two small lamps to a bay)
    x.fillStyle = '#1d1916'; x.fillRect(124, 928, 132, 96); for (const q of [157, 223]) { const g = x.createRadialGradient(q, 976, 2, q, 976, 34); g.addColorStop(0, 'rgba(255,214,160,0.5)'); g.addColorStop(1, 'rgba(255,214,160,0)'); x.fillStyle = g; x.fillRect(q - 33, 930, 66, 92); x.fillStyle = '#fff4e0'; x.beginPath(); x.ellipse(q, 976, 5, 7, 0, 0, 7); x.fill(); }
    { const g = x.createLinearGradient(0, 928, 0, 1024); g.addColorStop(0, '#6d6050'); g.addColorStop(0.55, '#a8987c'); g.addColorStop(1, '#fff0d6'); x.fillStyle = g; x.fillRect(256, 928, 512, 96); x.fillStyle = 'rgba(90,70,50,0.25)'; for (const q of [256, 382, 510, 638, 764]) x.fillRect(q, 928, 4, 96); }
    x.fillStyle = '#17191c'; x.fillRect(768, 928, 512, 96); x.strokeStyle = '#6a7076'; x.lineWidth = 4; for (let q = 0; q <= 8; q++) { x.beginPath(); x.moveTo(768 + q * 64, 928); x.lineTo(768 + q * 64, 1024); x.stroke(); if (q < 8) { x.lineWidth = 2; x.beginPath(); x.moveTo(768 + q * 64, 928 + (q % 2) * 96); x.lineTo(832 + q * 64, 1024 - (q % 2) * 96); x.stroke(); x.lineWidth = 4; } }
    x.clearRect(1280, 928, 768, 96); people(1280, 928, 512, 1112, 176, 11, ['#d8d5ce', '#7c2f30', '#26344f', '#8c7a58', '#20242b', '#4a5a50', '#9aa0a8', '#16181c']); people(1792, 928, 256, 1112, 172, 4, ['#d8d5ce', '#26344f', '#5c2630', '#20242b']);
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = lite ? 2 : 8;
    // (the first three show the race: stills from the game's own cameras, assets/city/screens.webp, the order down their left)
    F1.Offline.get('assets/city/screens.webp').then(createImageBitmap).then(im => { for (let k = 0; k < 3; k++) { const X = k * 512, Yy = 640; x.save(); x.beginPath(); x.rect(X + 134, Yy, 378, 288); x.clip(); x.drawImage(im, k * 512, 0, 512, 288, X, Yy, 512, 288); x.fillStyle = 'rgba(0,0,0,0.1)'; for (let q = 0; q < 288; q += 4) x.fillRect(X, Yy + q, 512, 1); x.restore(); x.drawImage(im, k * 512, 0, 134, 12, X, Yy, 134, 12); x.drawImage(im, k * 512, 276, 134, 12, X, Yy + 276, 134, 12); x.drawImage(im, k * 512, 12, 12, 264, X, Yy + 12, 12, 264); } im.close(); t.needsUpdate = true; }).catch(e => console.warn('screens', e));
    return t;
  }
  function* suites(o, q) {
    const { tr, root, std, GFX } = o, { land, big } = q, L = big.suites || [], S3 = F1.R3S.U; if (!L.length || !S3 || !root.add) return; const lite = F1.GfxDetail.plainCity(GFX), lights = big.suiteLights = [];
    if (!suiteM || suiteLite !== lite) {
      suiteLite = lite; const m = suiteM = std({ map: suiteTex(lite), alphaTest: 0.4, vertexColors: true, roughness: 0.5, metalness: 0 }); m.userData = { patchKey: 'citySuite', patchExtra: sh => {
        sh.uniforms.uSelfK = S3.uSelfK; sh.vertexShader = 'attribute float aE; varying float vE;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n  vE = aE;');
        sh.fragmentShader = (/uniform float uSelfK/.test(sh.fragmentShader) ? '' : 'uniform float uSelfK;\n') + 'varying float vE;\n' + sh.fragmentShader.replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n  totalEmissiveRadiance += diffuseColor.rgb * vE * ' + NIGHT + '; diffuseColor.rgb *= 1.0 - 0.6 * step(0.3, vE);');
      } };
    }
    const cells = Array.from({ length: 6 }, () => ({ P: [], N: [], C: [], T: [], E: [], I: [] })), WHITE = [20, 940, 90, 60], CEIL = [128, 930, 124, 92];
    for (const p of L) {
      yield 'big city suites'; const A = cells[Math.min(5, Math.floor(p.i / tr.N * 6))], r = U.rng(p.seed), cx = p.x + p.fx * p.d / 2, cz = p.z + p.fz * p.d / 2; let y0 = 1e9; for (const a of [-0.5, 0, 0.5]) for (const n of [0, p.d]) y0 = Math.min(y0, land(cx + p.tx * a * p.w - p.fx * n, cz + p.tz * a * p.w - p.fz * n)); y0 += 0.06;
      const at = (t, y, n) => [cx + p.tx * t + p.fx * n, y0 + y, cz + p.tz * t + p.fz * n];
      // (a face from its lower left, lower right, upper right, upper left as seen from outside; nr: its normal along, up, out; u: its piece of the texture)
      const face = (a, b, c, d, nr, u, col, e) => { const k = A.P.length / 3, n = [p.tx * nr[0] + p.fx * nr[2], nr[1], p.tz * nr[0] + p.fz * nr[2]], V = [a, b, c, d].map(v => at(...v)); for (const v of V) { A.P.push(...v); A.N.push(...n); A.C.push(...col); A.E.push(e); } const [ux, uy, uw, uh] = u, l = ux / 2048, h = (ux + uw) / 2048, lo = 1 - (uy + uh) / 1024, hi = 1 - uy / 1024; A.T.push(l, lo, h, lo, h, hi, l, hi);
        const e1 = [V[1][0] - V[0][0], V[1][1] - V[0][1], V[1][2] - V[0][2]], e2 = [V[2][0] - V[0][0], V[2][1] - V[0][1], V[2][2] - V[0][2]], cr = (e1[1] * e2[2] - e1[2] * e2[1]) * n[0] + (e1[2] * e2[0] - e1[0] * e2[2]) * n[1] + (e1[0] * e2[1] - e1[1] * e2[0]) * n[2]; if (cr > 0) A.I.push(k, k + 1, k + 2, k, k + 2, k + 3); else A.I.push(k, k + 2, k + 1, k, k + 3, k + 2); };
      // (seen from the track, left is where t runs down if the frame is turned the other way)
      const sg = p.tx * p.fz - p.tz * p.fx > 0 ? 1 : -1, front = (t0, t1, y1, y2, n, u, col, e) => (sg > 0 ? face([t0, y1, n], [t1, y1, n], [t1, y2, n], [t0, y2, n], [0, 0, 1], u, col, e) : face([t1, y1, n], [t0, y1, n], [t0, y2, n], [t1, y2, n], [0, 0, 1], u, col, e));
      const box = (t0, t1, y1, y2, n0, n1, col, e, sideU, under) => { face([t0, y1, n0], [t0, y1, n1], [t0, y2, n1], [t0, y2, n0], [-1, 0, 0], sideU || WHITE, col, e); face([t1, y1, n1], [t1, y1, n0], [t1, y2, n0], [t1, y2, n1], [1, 0, 0], sideU || WHITE, col, e); face([t0, y2, n0], [t1, y2, n0], [t1, y2, n1], [t0, y2, n1], [0, 1, 0], WHITE, col, 0); face([t0, y1, n1], [t1, y1, n1], [t1, y1, n0], [t0, y1, n0], [0, -1, 0], under ? CEIL : WHITE, under ? [1, 1, 1] : col, under || 0); face([t1, y1, n0], [t0, y1, n0], [t0, y2, n0], [t1, y2, n0], [0, 0, -1], WHITE, col, 0); };
      const brand = Math.floor(r() * 8), band = k => [(k % 4) * 512, 512 + Math.floor(k / 4) * 64, 512, 64], h2 = p.w / 2, light = (y, h, c, w) => lights.push({ x: cx, y: y0 + y, z: cz, nx: p.fx, nz: p.fz, w: w || p.w, h, r: c[0], g: c[1], b: c[2], k: 1 });
      if (p.kind === 'suite') {
        const nb = Math.round(p.w / 6), bw = p.w / nb, base = 1, fh = 3.35, H = base + p.fl * fh, frame = r() < 0.5 ? [0.72, 0.73, 0.74] : [0.035, 0.037, 0.042], clad = r() < 0.5 ? [0.62, 0.63, 0.64] : [0.05, 0.053, 0.06];
        for (let b = 0; b < nb; b++) front(-h2 + b * bw, -h2 + (b + 1) * bw, -0.6, base, 0, band(b % 2 ? brand : (brand + 3) % 8), [0.8, 0.8, 0.8], 0.22); // (the skirt round the scaffold it stands on)
        for (let f = 0; f < p.fl; f++) {
          const y = base + f * fh, inn = f ? -1.5 : -0.35;
          for (let b = 0; b < nb; b++) {
            const t0 = -h2 + b * bw, t1 = t0 + bw, k = Math.floor(r() * 8);
            front(t0, t1, y, y + fh - 0.3, inn, [(k % 4) * 512, Math.floor(k / 4) * 256, 512, 256], [1, 1, 1], 0.5 + r() * 0.25);
            if (f) { const own = (b + f) % 3 === 0; front(t0, t1, y, y + 0.95, 0, own ? band(brand) : WHITE, own ? [1, 1, 1] : clad, own ? 0.35 : 0); if (!lite && r() < 0.8) { const w = r() * 180; front(t0 + 0.2, t1 - 0.2, y + 0.93, y + 1.72, -0.35, [1284 + w, 928, 330, 96], [0.8, 0.8, 0.8], 0.1); } }
            if (!lite) front(t0 - 0.06, t0 + 0.06, y, y + fh, 0.03, WHITE, frame, 0);
          }
          // (the floor above: its edge, and its underside with the downlights in it)
          front(-h2, h2, y + fh - 0.3, y + fh, 0.02, WHITE, frame, 0); for (let b = 0; b < nb; b++) { const t0 = -h2 + b * bw, t1 = t0 + bw; face([t0, y + fh - 0.3, 0.02], [t1, y + fh - 0.3, 0.02], [t1, y + fh - 0.3, inn], [t0, y + fh - 0.3, inn], [0, -1, 0], CEIL, [1, 1, 1], 0.9); }
          if (f) face([-h2, y, inn], [h2, y, inn], [h2, y, 0], [-h2, y, 0], [0, 1, 0], WHITE, [0.2, 0.2, 0.21], 0);
        }
        const side = [brand % 4 * 512, 512 + Math.floor(brand / 4) * 64, 512, 64]; for (const s of [-1, 1]) { const t = s * h2, f0 = s < 0 ? [t, -0.6, -p.d] : [t, -0.6, 0], f1 = s < 0 ? [t, -0.6, 0] : [t, -0.6, -p.d]; face(f0, f1, [t, H, f1[2]], [t, H, f0[2]], [s, 0, 0], [780, 936, 480, 80], [0.5, 0.5, 0.5], 0); { const q0 = s * sg < 0 ? -8.2 : -0.8, q1 = s * sg < 0 ? -0.8 : -8.2; for (let f = 0; f < p.fl; f++) { const y = base + f * fh; face([t + s * 0.02, y + 0.15, q0], [t + s * 0.02, y + 0.15, q1], [t + s * 0.02, y + fh - 0.45, q1], [t + s * 0.02, y + fh - 0.45, q0], [s, 0, 0], f === p.fl - 1 ? [340, 940, 340, 70] : [((f + brand) % 4) * 512, 0, 512, 256], f === p.fl - 1 ? [0.16, 0.165, 0.18] : [0.75, 0.75, 0.75], f === p.fl - 1 ? 0 : 0.4); } } const n0 = s * sg < 0 ? -7.6 : -1.4, n1 = s * sg < 0 ? -1.4 : -7.6; face([t + s * 0.03, H - 1.5, n0], [t + s * 0.03, H - 1.5, n1], [t + s * 0.03, H - 0.7, n1], [t + s * 0.03, H - 0.7, n0], [s, 0, 0], side, [1, 1, 1], 0.5); }
        face([h2, -0.6, -p.d], [-h2, -0.6, -p.d], [-h2, H, -p.d], [h2, H, -p.d], [0, 0, -1], WHITE, clad, 0); face([-h2, H, 0], [h2, H, 0], [h2, H, -p.d], [-h2, H, -p.d], [0, 1, 0], WHITE, [0.3, 0.3, 0.31], 0);
        // the top deck: its rail, its guests, and over half of it an awning lit from below
        const deck = r() < 0.7; for (let b = 0; b < nb; b++) { const t0 = -h2 + b * bw, t1 = t0 + bw; front(t0, t1, H, H + 0.95, 0, b % 2 ? WHITE : band(brand), b % 2 ? clad : [1, 1, 1], b % 2 ? 0 : 0.6); if (deck && !lite && r() < 0.85) front(t0 + 0.2, t1 - 0.2, H + 0.6, H + 1.72, -0.06, [1284 + r() * 180, 928, 330, 96], [0.8, 0.8, 0.8], 0.26); }
        if (deck) { const aw = r() < 0.5 ? [0.3, 0.3, 0.3] : [0.05, 0.053, 0.06], a0 = -h2 + 0.2, a1 = h2 - 0.2, n0 = -p.d + 1; for (const s of [-1, 1]) { const t = s < 0 ? a0 : a1; face(s < 0 ? [t, H + 2.75, n0] : [t, H + 2.75, 0.35], s < 0 ? [t, H + 2.75, 0.35] : [t, H + 2.75, n0], s < 0 ? [t, H + 3, 0.35] : [t, H + 3, n0], s < 0 ? [t, H + 3, n0] : [t, H + 3, 0.35], [s, 0, 0], WHITE, aw, 0); } face([a0, H + 3, n0], [a1, H + 3, n0], [a1, H + 3, 0.35], [a0, H + 3, 0.35], [0, 1, 0], WHITE, aw, 0); front(a0, a1, H + 2.75, H + 3, 0.36, WHITE, aw, 0); for (let b = 0; b < nb; b++) { const t0 = Math.max(a0, -h2 + b * bw), t1 = Math.min(a1, -h2 + (b + 1) * bw); face([t0, H + 2.75, 0.35], [t1, H + 2.75, 0.35], [t1, H + 2.75, n0], [t0, H + 2.75, n0], [0, -1, 0], CEIL, [1, 1, 1], 0.9); } for (let b = 0; b <= nb; b += 1) { const t = Math.max(-h2 + 0.3, Math.min(h2 - 0.3, -h2 + b * bw)); front(t - 0.05, t + 0.05, H, H + 2.75, 0.02, WHITE, frame, 0); } }
        light(base + p.fl * fh / 2, p.fl * 1.7, [0.62, 0.5, 0.36]);
      } else if (p.kind === 'tents') {
        const nt = Math.round(p.w / 5), w = p.w / nt, D = 5.2;
        for (let b = 0; b < nt; b++) {
          const t0 = -h2 + b * w + 0.12, t1 = t0 + w - 0.24, tm = (t0 + t1) / 2, k = Math.floor(r() * 8), e = 0.15 + r() * 0.06, cl = [256 + r() * 120, 928, 380, 96], C1 = [0.6, 0.57, 0.52];
          front(t0, t1, 0, 2.5, -0.02, [(k % 4) * 512 + 4, Math.floor(k / 4) * 256, 504, 256], [1, 1, 1], 0.6); front(t0, t1, 2.45, 2.85, 0.02, band((brand + b) % 8), [1, 1, 1], 0.45);
          for (const s of [-1, 1]) { const t = s < 0 ? t0 : t1; face(s < 0 ? [t, 0, -D] : [t, 0, 0], s < 0 ? [t, 0, 0] : [t, 0, -D], s < 0 ? [t, 2.6, 0] : [t, 2.6, -D], s < 0 ? [t, 2.6, -D] : [t, 2.6, 0], [s, 0, 0], cl, C1, e * 1.2); }
          // (the roof: two steps, steeper to the peak)
          const R0 = [[t0, 2.8, 0.05], [t1, 2.8, 0.05], [t1, 2.8, -D], [t0, 2.8, -D]], g = 0.42, R1 = R0.map(v => [tm + (v[0] - tm) * g, 3.7, -D / 2 + (v[2] + D / 2) * g]), R2 = R0.map(v => [tm + (v[0] - tm) * 0.05, 5.1, -D / 2 + (v[2] + D / 2) * 0.05]), nn = [[0, 0.8, 0.6], [0.6, 0.8, 0], [0, 0.8, -0.6], [-0.6, 0.8, 0]];
          for (let s = 0; s < 4; s++) { const j = (s + 1) % 4; face(R0[s], R0[j], R1[j], R1[s], nn[s], cl, C1, e); face(R1[s], R1[j], R2[j], R2[s], nn[s], cl, C1, e * 0.45); }
        }
        light(1.8, 1.8, [0.6, 0.5, 0.38]);
      } else {
        // a screen, turned a little to the cars that come
        const k = Math.floor(r() * 4), w = 6.4, u = [k * 512 + 1, 641, 510, 286]; box(-w - 0.25, w + 0.25, 3.5, 11.2, -1, -0.15, [0.03, 0.032, 0.036], 0); front(-w, w, 3.75, 10.95, -0.12, u, [1, 1, 1], k < 3 ? 0.5 : 1.9); // (a filmed race is far lighter than the drawn frame it stands in for: at 1.9 its road was white)
        for (const t of [-w, -w / 3, w / 3, w]) box(t - 0.12, t + 0.12, 0, 3.5, -0.9, -0.66, [0.4, 0.41, 0.42], 0); front(-w, w, -0.3, 2.2, -0.3, [780, 936, 480, 80], [0.7, 0.7, 0.7], 0);
        light(7.2, 7, k === 3 ? [0.36, 0.06, 0.08] : [0.5, 0.52, 0.56], 12.6);
      }
    }
    C.suiteN = [L.length, 0];
    for (const A of cells) {
      if (!A.I.length) continue; yield 'big city suites'; const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(A.P, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(A.N, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(A.T, 2)); g.setAttribute('color', new THREE.Float32BufferAttribute(A.C, 3)); g.setAttribute('aE', new THREE.Float32BufferAttribute(A.E, 1)); g.setIndex(A.I);
      const m = new THREE.Mesh(g, suiteM); m.name = 'bigSuites'; m.castShadow = true; m.receiveShadow = true; m.matrixAutoUpdate = false; root.add(m); C.suiteN[1] += A.I.length / 3;
    }
  }

  // ---------- what the city's own lights throw on the ground ----------
  // Every sign, lit shop front, washed front (js/r3-bigcity.js: big.lights) and street lamp as the light source it is, summed
  // over a map seen from above, 480 m wider than the flood map: E = L A cos cos / d2, in the picture's own light (a white sign shows
  // as 1.5, where the picture clips: it gives 4.5 times that. A street lamp's pool: a third of the race's own light).
  // Read by every lit thing in the scene (js/r3-shaders.js uCityMap), by the street pixel by pixel. rgb: the root of the light,
  // alpha: how high its sources stand, over 45 m.
  // How much of the race's own light reaches a place: all of it between the walls; the lamps are aimed at the track, so past the
  // wall it falls to a third within nine metres and dies out over the next forty (aerial photographs of night races: the road
  // beside the track a quarter to a third as bright).
  C.raceLight = tr => { const w = wallOf(tr); return (x, z) => { const d = w(x, z); if (d <= 0.5) return 1; const t = U.clamp((d - 0.5) / 8.5, 0, 1); return d < 9 ? 1 - 0.7 * t * (2 - t) : 0.3 * Math.exp((9 - d) / 14); }; };
  // (own: a town that is no big city but has lamps of its own, js/r3-harbour.js. It climbs a hill, and the floodlight map knows the
  // ground only near the lap: there alpha holds the ground's height instead, over the range handed on as a negative g.)
  C.lightMap = (tr, fb, lite, race, own) => {
    const pad = 480, box = [fb[0] - pad, fb[1] - pad, fb[2] + 2 * pad, fb[3] + 2 * pad], big = own || tr.gen2.big, t0 = performance.now(), dry = big.kind === 'boulevard', S = (lite ? 768 : 1536) / Math.max(box[2], box[3]), W = Math.max(1, Math.round(box[2] * S)), H = Math.max(1, Math.round(box[3] * S)), D = new Float32Array(W * H * 4), LF = lapField(tr);
    const put = (x, z, h, R, f) => { // f(dx, dz) -> how much of the source reaches the ground there
      const i0 = Math.max(0, Math.floor((x - R - box[0]) * S)), i1 = Math.min(W - 1, Math.ceil((x + R - box[0]) * S)), j0 = Math.max(0, Math.floor((z - R - box[1]) * S)), j1 = Math.min(H - 1, Math.ceil((z + R - box[1]) * S));
      for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) { const dx = box[0] + (i + 0.5) / S - x, dz = box[1] + (j + 0.5) / S - z, e = f(dx, dz) * U.clamp(3 - 3 * Math.hypot(dx, dz) / R, 0, 1); if (!(e > 1e-5)) continue; const o = (j * W + i) * 4; D[o] += e * h[0]; D[o + 1] += e * h[1]; D[o + 2] += e * h[2]; D[o + 3] += e * h[3]; }
    };
    // (everywhere a little: the sky over a city and the walls round a street give its light back)
    const am = big.sky ? big.sky : dry ? [0.024, 0.0217, 0.019] : [0.048, 0.048, 0.049]; for (let i = 0; i < D.length; i += 4) { D[i] = am[0]; D[i + 1] = am[1]; D[i + 2] = am[2]; D[i + 3] = am[1] * 45; }
    // (street lamps: 9 m up, their light down and out, 27 m to the next)
    const lc = dry ? [1, 0.84, 0.63] : [1, 0.89, 0.72];
    // (beside the lap the race's own lamps drown them)
    const lots = []; for (const q of big.lots || []) { const c = Math.cos(q.a), s = Math.sin(q.a), nu = Math.max(1, Math.round(q.w / 30)), nv = Math.max(1, Math.round(q.d / 30)); for (let i = 0; i < nu; i++) for (let j = 0; j < nv; j++) { const a = ((i + 0.5) / nu - 0.5) * q.w, b = ((j + 0.5) / nv - 0.5) * q.d; lots.push([q.x + c * a - s * b, q.z + s * a + c * b, 0.9]); } }
    for (const [x, z, k] of (big.lamps || []).concat(big.farLamps || [], lots)) { const e = U.clamp((LF.dist(x, z) - 11) / 20, 0, 1), a = (dry ? 0.32 : 0.5) * k * (0.2 + 0.8 * e); put(x, z, [lc[0], lc[1], lc[2], 6 * 0.85], 22, (dx, dz) => { const q = 1 + (dx * dx + dz * dz) / 64; return a / (q * Math.sqrt(q)); }); }
    for (const s of (big.lights || []).concat(big.suiteLights || [])) {
      const gy = big.land(s.x, s.z), n = Math.max(1, Math.min(12, Math.round(s.w / Math.max(6, s.h)))), w = s.w / n, A = w * s.h, y = Math.max(1.2, s.y - gy), k = (s.k === 2 ? 1 : 4.5) * A / Math.PI, L = [s.r, s.g, s.b, (s.r + s.g + s.b) / 3 * y], mx = Math.max(s.r, s.g, s.b); if (!(mx > 0) || y > 60) continue;
      // (a coloured sign's pool on the ground is seen against the race's white light, which is why the photographs show it: 1.1 to 1.5 of red to green beside lit boards)
      const sat = (mx - Math.min(s.r, s.g, s.b)) / mx, kc = s.k === 2 ? 1 : 1 + (dry ? 6 : 3) * U.smooth(U.clamp((sat - 0.35) / 0.4, 0, 1));
      const R = Math.min(60, 6 + Math.sqrt(k * mx / 0.004));
      for (let q = 0; q < n; q++) { const o = (q + 0.5) * w - s.w / 2; put(s.x - s.nz * o, s.z + s.nx * o, L, R, (dx, dz) => { const c = dx * s.nx + dz * s.nz; if (c <= 0) return 0; const d2 = dx * dx + dz * dz + y * y, m = Math.max(d2, A * 0.5 + 4), d = Math.sqrt(d2); return k * kc * (c / d) * (0.35 + 0.65 * y / d) / m; }); }
    }
    const B = new Uint8Array(W * H * 8), n4 = W * H * 4; let hi = 0; // (two maps in one: above, the same light with the race's own in the alpha, for the ground, js/r3-shaders.js cityPx)
    for (let i = 0; i < D.length; i += 4) { const m = (D[i] + D[i + 1] + D[i + 2]) / 3; hi = Math.max(hi, m); for (let q = 0; q < 3; q++) B[i + q] = Math.min(255, Math.round(255 * Math.sqrt(Math.max(0, D[i + q] / (1 + 0.5 * m))))); B[i + 3] = m > 1e-5 ? Math.min(255, Math.round(255 * D[i + 3] / m / 45)) : 0; B[n4 + i] = B[i]; B[n4 + i + 1] = B[i + 1]; B[n4 + i + 2] = B[i + 2]; }
    if (race) { const { D: RD, w: rw, h: rh, k: rk, x0, z0 } = race; for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) { const x = (box[0] + (i + 0.5) / S - x0) * rk - 0.5, z = (box[1] + (j + 0.5) / S - z0) * rk - 0.5; if (x < 0 || z < 0 || x >= rw - 1 || z >= rh - 1) continue; const a = Math.floor(x), b = Math.floor(z), u = x - a, v = z - b, o = (b * rw + a) * 4; B[n4 + (j * W + i) * 4 + 3] = Math.round((RD[o] * (1 - u) + RD[o + 4] * u) * (1 - v) + (RD[o + rw * 4] * (1 - u) + RD[o + rw * 4 + 4] * u) * v); } }
    let rise = 0; if (big.slope) { const q = 8, w = Math.ceil(W / q) + 1, h = Math.ceil(H / q) + 1, Z = new Float32Array(w * h); for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) rise = Math.max(rise, Z[j * w + i] = big.land(box[0] + i * q / S, box[1] + j * q / S)); rise = Math.max(60, rise); for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) { const x = i / q, y = j / q, a = Math.floor(x), b = Math.floor(y), u = x - a, v = y - b, o = b * w + a; B[(j * W + i) * 4 + 3] = Math.round(255 * ((Z[o] * (1 - u) + Z[o + 1] * u) * (1 - v) + (Z[o + w] * (1 - u) + Z[o + w + 1] * u) * v) / rise); } }
    const t = new THREE.DataTexture(B, W, H * 2, THREE.RGBAFormat, THREE.UnsignedByteType); t.magFilter = t.minFilter = THREE.LinearFilter; t.needsUpdate = true;
    let g = 0; for (let i = 0; i < tr.N; i += 16) g += big.land(tr.x[i], tr.y[i]) * 16 / tr.N;
    C.light = { W, H, ms: Math.round(performance.now() - t0), hi: +hi.toFixed(3), lamps: (big.lamps || []).length, far: (big.farLamps || []).length, lights: (big.lights || []).length };
    return { tex: t, box: new THREE.Vector4(box[0], box[1], 1 / box[2], 0.5 / box[3]), g: rise ? -rise : g };
  };

  // ---------- the city's light in the air low over the horizon, by night ----------
  // A band round the city behind everything it holds, up to 15 degrees; a few levels of warm grey, more of it over the middle.
  function glow(o, dry) {
    const { tr, root } = o, S3 = F1.R3S.U; if (!S3 || !root.add) return; const b = tr.gen2.big, R = 5200, n = 48, P = [], I = []; let cx = 0, cz = 0, sw = 0;
    for (const p of b.standing || b.plots) { const w = p.h * p.h; cx += p.x * w; cz += p.z * w; sw += w; } cx /= sw || 1; cz /= sw || 1;
    for (let i = 0; i <= n; i++) { const a = i / n * Math.PI * 2; for (const h of [-0.02, 0.27]) P.push(cx + Math.cos(a) * R, h * R, cz + Math.sin(a) * R); if (i < n) { const k = i * 2; I.push(k, k + 1, k + 2, k + 2, k + 1, k + 3); } }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setIndex(I);
    const m = new THREE.ShaderMaterial({ uniforms: { uSelfK: S3.uSelfK, uC: { value: new THREE.Vector3(...(dry ? [1, 0.8, 0.6] : [1, 0.9, 0.78])) }, uM: { value: new THREE.Vector2(cx, cz) } }, transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, fog: false,
      vertexShader: LOGV + 'varying vec3 vP; uniform float uSelfK;\nvoid main(){ vP = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); if (uSelfK > 0.45) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);\n#include <logdepthbuf_vertex>\n}',
      fragmentShader: LOGF + 'uniform float uSelfK; uniform vec3 uC; uniform vec2 uM; varying vec3 vP;\nvoid main(){\n#include <logdepthbuf_fragment>\n  vec3 d = vP - cameraPosition; float e = atan(d.y, length(d.xz)) * 57.2958, k = exp(-max(e, 0.0) / 4.5) * (1.0 - smoothstep(8.0, 15.0, e)) * smoothstep(-1.0, 0.5, e); vec2 c = uM - cameraPosition.xz; k *= 0.6 + 0.4 * dot(normalize(d.xz), c / max(1.0, length(c))) * smoothstep(100.0, 700.0, length(c));\n  gl_FragColor = vec4(uC * 0.011 * k * uSelfK * ' + NIGHT + ', 1.0);\n  #include <tonemapping_fragment>\n  #include <colorspace_fragment>\n}' });
    const q = new THREE.Mesh(g, m); q.name = 'bigGlow'; q.renderOrder = 2; q.frustumCulled = false; q.matrixAutoUpdate = false; root.add(q);
  }

  // ---------- the city's lamps from afar: a carpet of points out to the horizon, by night ----------
  // Every street has its row of lamps, kilometres past the plots that are built: each a point that never draws smaller than a
  // little over a pixel and grows dimmer instead. Close by the street's own lamps take over. One draw.
  function dots(o, dry) {
    const { tr, root } = o, S3 = F1.R3S.U, big = tr.gen2.big, F = big.field; if (!S3 || !root.add || !F) return; const lite = F1.GfxDetail.plainCity(o.GFX), r = U.rng(4127 + (tr.def.seed || 1)), P = [], A = [], LF = lapField(tr);
    const amber = [1, 0.66, 0.34], white = [0.92, 0.95, 1], tone = [[1, 0.2, 0.45], [0.25, 0.75, 1], [0.35, 1, 0.6]], put = (x, z, y, c, k) => { P.push(x, big.land(x, z) + y, z); A.push(c[0], c[1], c[2], k); };
    const u0 = F.us[0], u1 = F.us[F.us.length - 1], v0 = F.vs[0], v1 = F.vs[F.vs.length - 1], cu = (u0 + u1) / 2, cv = (v0 + v1) / 2, RX = 3600, st = lite ? 150 : 84, blk = 128;
    for (let q = 0; q < 2; q++) for (let a = -RX; a <= RX; a += blk) { const main = Math.round(a / blk) % 4 === 0, jit = (r() - 0.5) * 12; for (let s = -RX + r() * st; s < RX; s += st * (main ? 0.7 : 1) * (0.8 + r() * 0.4)) {
      const d = Math.hypot(a, s); if (d > RX || r() < d / RX * 0.45) continue; const u = q ? cu + s : cu + a + jit, v = q ? cv + a + jit : cv + s; if (u > u0 - 60 && u < u1 + 60 && v > v0 - 60 && v < v1 + 60) continue;
      const [x, z] = F.to(u, v); if (big.inland && big.inland(x, z) < 6 || LF.dist(x, z) < 160) continue;
      const w = r(); put(x, z, 8, w < 0.05 ? tone[Math.floor(r() * 3)] : w < (dry ? 0.72 : 0.6) ? amber : white, (main ? 1.1 : 0.7) * (0.6 + 0.8 * r())); } }
    // (along the water, where a city is brightest: the promenade's lamps and, behind them, the lit fronts of low houses)
    for (const Q of big.quays || []) { if (Q.bridge) continue; let run = 0; for (let k = 1; k < Q.pts.length; k++) { const a0 = Q.pts[k - 1], b0 = Q.pts[k], l = Math.hypot(b0[0] - a0[0], b0[1] - a0[1]) || 1, ix = -(b0[1] - a0[1]) / l * Q.out, iz = (b0[0] - a0[0]) / l * Q.out; for (run += l; run > 0; run -= lite ? 26 : 13) { const x = b0[0] - (b0[0] - a0[0]) * Math.min(1, run / l) , z = b0[1] - (b0[1] - a0[1]) * Math.min(1, run / l); if (LF.dist(x, z) < 170) continue; put(x + ix * 3, z + iz * 3, 5.5, r() < 0.75 ? [1, 0.78, 0.5] : white, 1.5); for (let j = 0; j < 2; j++) { const w = r(), t = 12 + r() * 22; put(x + ix * t, z + iz * t, 1.5 + r() * 8, w < 0.12 ? tone[Math.floor(r() * 3)] : w < 0.8 ? [1, 0.72, 0.42] : white, 0.5 + r() * 0.9); } } } }
    if (!P.length) return; const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('aC', new THREE.Float32BufferAttribute(A, 4));
    const m = new THREE.ShaderMaterial({ uniforms: { uSelfK: S3.uSelfK, uH: { value: 900 } }, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false,
      vertexShader: LOGV + `attribute vec4 aC; varying vec4 vC; uniform float uSelfK, uH;
void main(){ vec4 e = modelViewMatrix * vec4(position, 1.0); float d = length(e.xyz), s = 1.5 * uH / d, m = 1.6; vC = vec4(aC.rgb, aC.a * smoothstep(170.0, 420.0, d) * exp(-d / 3400.0) * min(1.0, s * s / (m * m) + 0.12)); gl_PointSize = clamp(s, m, 5.0); gl_Position = projectionMatrix * e; if (uSelfK > 0.45) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
#include <logdepthbuf_vertex>
}`,
      fragmentShader: LOGF + 'uniform float uSelfK; varying vec4 vC;\nvoid main(){\n#include <logdepthbuf_fragment>\n  vec2 q = gl_PointCoord - 0.5; float k = 1.0 - smoothstep(0.18, 0.5, length(q)); gl_FragColor = vec4(vC.rgb * (vC.a * k * 1.5 * uSelfK * ' + NIGHT + '), 1.0);\n  #include <tonemapping_fragment>\n  #include <colorspace_fragment>\n}' });
    const q = new THREE.Points(g, m); q.name = 'bigDots'; q.renderOrder = 2; q.frustumCulled = false; q.matrixAutoUpdate = false; q.onBeforeRender = rd => { const h = rd.getDrawingBufferSize(DV2); m.uniforms.uH.value = h.y; }; root.add(q); C.dots = P.length / 3;
  }
  const DV2 = new THREE.Vector2();

  // ---------- the bay: both shores mirrored in the water ----------
  // Once the circuit stands, each shore is photographed straight on from the middle of the bay, sky left out, and the picture
  // smeared upwards a little; again only when the light has changed. The water then follows the line of sight off a few of
  // its ripples to the shore and reads the picture there: the windows, signs and lit trees that really stand there, drawn out
  // towards the eye by the waves. (Not a second drawing of the city in every frame.) How far off the shore stands at each
  // place along the bay is kept every 8 m.
  const SHORE_H = 300, SHORE_Y = 0.15;
  // rip: the harbour's water by its own ripples (js/r3-harbour.js ripples), read at three sizes, each turned a little against the
  // others and drifting its own way. They lean the surface, for the sky, the sun and the shore alike; what is too far off to be told
  // apart comes in as roughness, and as a lean towards the eye, because of a wave seen along the water only its near side shows.
  // Out in the basin the water is a dark green-blue; over the last few metres to the shore the light comes back up off the bottom.
  const RIPPLES = `
  vec2 hbQ = vFogWorld.xz, hbA = vec2(dot(hbQ, vec2(0.83, 0.56)), dot(hbQ, vec2(-0.56, 0.83))), hbB = vec2(dot(hbQ, vec2(0.35, 0.937)), dot(hbQ, vec2(-0.937, 0.35))); float hbPx = max(length(dFdx(hbQ)), length(dFdy(hbQ)));
  vec4 hb0 = texture2D(uRip, hbA / vec2(61.0, 97.0) + uWvT * vec2(0.012, 0.003)); vec2 hb1 = texture2D(uRip, hbA / vec2(12.7, 20.3) + uWvT * vec2(0.045, 0.006)).rg - 0.5, hb2 = texture2D(uRip, hbB / vec2(4.3, 6.1) + uWvT * vec2(-0.05, 0.085)).rg - 0.5; 
  // (outside, from the harbour's mouth on: bluer, a long low swell comes in off the open sea, and the wind lies on it in broad
  // patches, so that towards the skyline smooth bright bands change with dull ones)
  vec2 hbC = vec2(dot(uShX, vec3(hbQ, 1.0)), dot(uShZ, vec3(hbQ, 1.0))); float hbO = smoothstep(110.0, 330.0, length(hbC)); vec4 hb3 = texture2D(uRip, hbB / vec2(420.0, 230.0) + uWvT * vec2(0.0012, 0.0008));
  float hbG = (0.45 + 1.1 * smoothstep(0.3, 0.72, hb0.a)) * mix(1.0, 0.5 + 0.95 * smoothstep(0.34, 0.66, hb3.a), hbO), hbP = dot(hbQ, vec2(0.83, 0.56)) * 0.131 + 5.0 * (hb3.r - 0.5) - 1.13 * uWvT, hbP2 = dot(hbQ, vec2(0.6, 0.8)) * 0.236 + 6.0 * (hb3.g - 0.5) - 1.52 * uWvT;
  vec2 hbW = (vec2(0.83, 0.56) * cos(hbP) * 0.03 * (0.4 + 1.2 * hb3.b) + vec2(0.6, 0.8) * cos(hbP2) * 0.02 * (1.5 - hb3.b)) * mix(0.12, 1.0, hbO) * (1.0 - smoothstep(4.0, 16.0, hbPx));
  vec2 hbS = (vec2(0.83, 0.56) * (hb0.r - 0.5) + vec2(-0.56, 0.83) * (hb0.g - 0.5)) * 0.05 + (vec2(0.83, 0.56) * hb1.x + vec2(-0.56, 0.83) * hb1.y * 0.6) * 0.17 * hbG + (vec2(0.35, 0.937) * hb2.x + vec2(-0.937, 0.35) * hb2.y * 0.7) * 0.15 * hbG + hbW;
  float hbR = 0.05 * hbG * (0.5 * smoothstep(0.03, 0.35, hbPx) + 0.5 * smoothstep(0.15, 1.4, hbPx)); vec3 hbV = normalize(cameraPosition - vFogWorld); vec2 hbE = normalize(hbV.xz + 1e-5); hbS -= hbE * hbR * 1.3 * (1.0 - smoothstep(0.0, 0.35, hbV.y));
  roughnessFactor = clamp(0.055 + 2.2 * hbR, 0.055, 0.2); { float d = max(bmR(hbC) - length(hbC), 0.0); diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.0065, 0.046, 0.074), hbO) * (1.0 + 5.0 * dot(hbW, hbE)); diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.020, 0.062, 0.052), 0.75 * exp(-d / 7.0)); }
`;
  function mirrorFS(sh, u, pano, rip) {
    Object.assign(sh.uniforms, u, { uWvT: F1.R3S.U.uWindT });
    if (rip) {
      sh.uniforms.uRip = { value: rip }; sh.fragmentShader = sh.fragmentShader.replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>' + RIPPLES).replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\n  normal = normalize((viewMatrix * vec4(normalize(vec3(-hbS.x, 1.0, -hbS.y)), 0.0)).xyz);');
    }
    sh.fragmentShader = `#define SH_PANO ${pano ? 1 : 0}
#define SH_RIP ${rip ? 1 : 0}
#define SKY_U ${pano ? '((atan(h.y, h.x) - uShS) * 0.1591549 + 0.125)' : '0.5'}
${rip ? 'uniform sampler2D uRip;' : ''}
uniform sampler2D uShT, uShA, uShB, uShC; uniform vec2 uShY; uniform vec3 uShX, uShZ; uniform float uShS;
float bmR(vec2 p) { return texture2D(uShT, vec2(atan(p.y, p.x) * 0.1591549 + 0.5, 0.5)).r; }
 uniform float uWvT, uShK;
${pano ? F1.ShoreTable.GLSL : ''}
float bmH(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
float bmN(vec2 p){ vec2 i = floor(p), f = p - i; f *= f * (3.0 - 2.0 * f); i = mod(i, 289.0); return mix(mix(bmH(i), bmH(i + vec2(1.0, 0.0)), f.x), mix(bmH(i + vec2(0.0, 1.0)), bmH(i + 1.0), f.x), f.y); }
float bmS(vec2 p){ return smoothstep(0.15, 0.85, bmN(p)) - 0.5; }
` + sh.fragmentShader.replace('vec3 totalDiffuse = ', `if (uShK > 0.0) {
    vec3 V = normalize(vFogWorld - cameraPosition); vec2 L = vec2(dot(uShX, vec3(vFogWorld.xz, 1.0)), dot(uShZ, vec3(vFogWorld.xz, 1.0))), h = vec2(dot(uShX.xy, V.xz), dot(uShZ.xy, V.xz)); float px = max(fwidth(L.x), fwidth(L.y)), hl = max(length(h), 1e-4); h /= hl;
    {
      // (each shore goes on past the picture's ends, as the town does: the picture again, turned round, fainter with the haze)
      #if SH_PANO
      // (round the harbour's middle: how far off the land stands in each direction, and the picture by direction and slope)
      float D = shoreDistance(L, h, 14.0);
      vec2 e = L + h * D; float ty = atan(e.y, e.x) * 0.1591549 + 0.5, HT = max(length(e), 30.0) * 0.7, YS = 0.1591549 / max(length(e), 30.0);
#else
      float HT = ${SHORE_H.toFixed(1)}, YS = uShY.y;
      float w = h.x < 0.0 ? 0.25 : 0.75, y = L.y, D = 400.0; vec2 y0 = vec2(0.5, w); y = L.y + h.y * clamp((texture2D(uShT, y0).r - L.x) / (abs(h.x) < 1e-4 ? 1e-4 : h.x), 3.0, 4500.0); for (int k = 0; k < 7; k++) { D = clamp((texture2D(uShT, vec2((y - uShY.x) * uShY.y, w)).r - L.x) / (abs(h.x) < 1e-4 ? 1e-4 : h.x), 3.0, 4500.0); y = mix(y, L.y + h.y * D, 0.65); }
      float ty = 1.0 - abs(1.0 - mod((y - uShY.x) * uShY.y, 2.0));
#endif
      float far = exp(-D / 5200.0), nt = 1.0 - smoothstep(0.03, 0.45, uSelfK), ns = nt;
#if SH_RIP
      // (all of it out of the pictures, by day too: where the shore's picture ended the sky map took over, darker, along a hard line)
      far = 0.92; ns = 1.0;
#endif
      // (the slope of the wave under this pixel, as far as the pixel can tell waves apart; the finer ones as a spread about it.
      // A facet that leans away from the eye is hidden by the one before it: each counts by how much of it is seen. The crests
      // lie across the wind, three times as long as they are wide)
      vec2 q = vec2(dot(L, vec2(0.83, 0.56)), dot(L, vec2(-0.56, 0.83)) * 0.55); float a0 = 1.0 - smoothstep(4.0, 16.0, px), a1 = 1.0 - smoothstep(1.0, 5.0, px), a2 = 1.0 - smoothstep(0.35, 1.6, px), a3 = 1.0 - smoothstep(0.1, 0.5, px), eA = asin(clamp(-V.y, 0.0, 1.0)), S = 0.05 + 0.055 * smoothstep(0.05, 0.35, eA), T0 = uWvT; // (seen along the water the steeper faces hide each other; looking down one sees them all)
      float s = S * 2.6 * (bmS(q * 0.13 + T0 * vec2(0.09, 0.02)) * 0.4 * a0 + bmS(q * 0.5 + 7.3 + T0 * vec2(0.24, 0.05)) * 0.6 * a1 + bmS(q * 1.6 + 3.1 + T0 * vec2(0.55, -0.1)) * 0.75 * a2 + bmS(q * 4.7 + T0 * vec2(1.1, 0.2)) * 0.7 * a3), r = S * sqrt(1.0 - 0.32 * a1 - 0.35 * a2 - 0.3 * a3), sx = (bmN(q * 1.1 + 31.0 - T0 * vec2(0.4, 0.3)) - 0.5) * a2 * 0.3, W = 1e-4, Fs = 1e-5; vec3 C = vec3(0.0); float A = 0.0;
#if SH_RIP
      s = dot(hbS, h); sx = dot(hbS, vec2(-h.y, h.x)) * 2.0; r = 0.012 + 1.6 * hbR;
#endif
      for (int k = 0; k < 5; k++) {
        float q = float(k) - 2.0, sl = s + r * 0.75 * q, gw = exp(-0.28 * q * q), c = sin(eA + sl); if (c <= 0.0) continue; float f = 0.02 + 0.98 * pow(1.0 - c, 5.0), wt = gw * c, th = min(abs(eA + 2.0 * sl), 1.5);
        vec2 uv = vec2(ty + sx * (eA + 0.02) * D * YS, (D * tan(min(th, 1.3)) + 0.3) / HT);
#if SH_PANO
        vec4 T = uv.y > 1.0 ? vec4(0.0) : texture2D(uShA, uv);
#else
        vec4 T = uv.y > 1.0 ? vec4(0.0) : w < 0.5 ? texture2D(uShA, uv) : texture2D(uShB, uv);
#endif
        T *= far; C += (T.rgb + (1.0 - T.a) * ns * texture2D(uShC, vec2(SKY_U, 0.5 + 0.5 * tan(th - 0.7854))).rgb) * f * wt; A += T.a * f * wt; Fs += f * wt; W += wt;
      }
      // (by night the sky comes from its own picture too: the sky map the scene is lit by holds no town glow)
      reflectedLight.indirectSpecular *= 1.0 - mix(A / Fs, 1.0, ns); totalEmissiveRadiance += C / W * uShK * (1.0 + 0.8 * nt * A / Fs) + vec3(0.0028, 0.0046, 0.0064) * nt * uSelfK * clamp(1.0 + s * 5.0, 0.6, 1.7); // (lamps and signs are drawn no brighter than white; in the water's dark their true strength shows)
    }
  }
  vec3 totalDiffuse = `);
  }
  function mirror(water, tr, big, M) {
    if (!water || !THREE.DataTexture || !M.water.clone || !F1.R3S.U) return;
    const xf = tr.gen2.site.xf, F = big.field, H = 512, d = new Float32Array(H * 2 * 4), y0 = big.rect[1] - 200, y1 = big.rect[3] + 200, st = (y1 - y0) / H;
    const O = xf.toLocal(0, 0), X = xf.toLocal(1, 0), Z = xf.toLocal(0, 1), quay = F.vs.map(v => { const p = F.to(F.us[0], v); return xf.toLocal(p[0], p[1])[0]; }), qx = Math.min(...quay);
    for (let k = 0; k < H; k++) { d[k * 4] = -900; d[(H + k) * 4] = qx + 25; }
    for (const p of big.standing || big.plots) {
      const q = F.from(p.x, p.z), sh = big.inland(p.x, p.z); if (sh > 170) continue; const w = q[0] > F.us[0] - 60 ? 1 : 0; if (w && q[0] > F.us[0] + 230) continue;
      const l = xf.toLocal(p.x, p.z), h = Math.max(p.w, p.d) / 2;
      for (let k = Math.max(0, Math.floor((l[1] - h - y0) / st)); k <= Math.min(H - 1, Math.floor((l[1] + h - y0) / st)); k++) { const i = (w * H + k) * 4; if (p.h <= d[i + 1]) continue; d[i] = l[0]; d[i + 1] = p.h; }
    }
    for (const w of [0, 1]) { let last = w ? qx + 25 : -900; for (let k = 0; k < H; k++) { const i = (w * H + k) * 4; if (d[i + 1] > 0) last = d[i]; else d[i] = last; } }
    // (evened out over 90 m, so that the picture does not jump from one tower to the next)
    for (const w of [0, 1]) { const a = Array.from({ length: H }, (_, k) => d[(w * H + k) * 4]); for (let k = 0; k < H; k++) { let q = 0, n = 0; for (let e = Math.max(0, k - 6); e <= Math.min(H - 1, k + 6); e++) { q += a[e]; n++; } d[(w * H + k) * 4] = q / n; } }
    const t = new THREE.DataTexture(d, H, 2, THREE.RGBAFormat, THREE.FloatType); t.magFilter = t.minFilter = THREE.NearestFilter; t.needsUpdate = true;
    const none = new THREE.DataTexture(new Uint8Array(4), 1, 1); none.needsUpdate = true;
    const m = M.water.clone(); m.userData = {}; const u = { uShT: { value: t }, uShY: { value: new THREE.Vector2(y0, 1 / (y1 - y0)) }, uShX: { value: new THREE.Vector3(X[0] - O[0], Z[0] - O[0], O[0]) }, uShZ: { value: new THREE.Vector3(X[1] - O[1], Z[1] - O[1], O[1]) }, uShA: { value: none }, uShB: { value: none }, uShC: { value: none }, uShK: { value: 0 } };
    m.userData.patchKey = 'bayMirror'; m.userData.patchExtra = sh => mirrorFS(sh, u, false);
    water.name = 'bigWater'; water.material = m; F1.R3S.patch && F1.R3S.patch(m);
    water.userData.shore = { u, y0, y1, qx, xf, at: -1e9, n: 0, key: 0, big };
    freeWithWater(water);
  }
  // the shore's tables and pictures go with their water, when its circuit is let go (dropBuilt disposes the material, and does not
  // see what only the shader's uniforms hold)
  function freeWithWater(water) {
    const shore = water.userData.shore;
    water.material.addEventListener('dispose', () => {
      for (const { value } of Object.values(shore.u)) if (value && value.isTexture) value.dispose();
      for (const picture of [shore.uShA, shore.uShB, shore.uShC]) if (picture) picture.dispose();
    });
  }
  // a harbour's water as a ring round its middle. table: how far off the land stands in each of count directions (every fourth number)
  function harbourRing(table, count) {
    const ring = [];
    for (let k = 0; k < count; k++) {
      const angle = ((k + 0.5) / count - 0.5) * 2 * Math.PI, off = table[k * 4];
      ring.push(off * Math.cos(angle), off * Math.sin(angle));
    }
    return ring;
  }
  // A harbour in a bay of any shape (Harbour City): the same, seen all the way round from its middle.
  C.harbour = (water, tr, site, M, lite) => {
    if (!water || !THREE.DataTexture || !M.water.clone || !F1.R3S.U || !site.inland) return; let n = 0, mx = 0, mz = 0; for (let i = 0; i < tr.N; i += 8) if (site.inland(tr.x[i], tr.y[i]) < 70) { mx += tr.x[i]; mz += tr.y[i]; n++; } if (!n) return; mx /= n; mz /= n;
    let c = null, best = 1e9; for (let z = -600; z <= 600; z += 25) for (let x = -600; x <= 600; x += 25) { const d = Math.hypot(x, z), q = site.inland(mx + x, mz + z); if (q > -30) continue; const e = d + Math.max(0, 90 + q) * 3; if (e < best) { best = e; c = [mx + x, mz + z]; } } if (!c) return;
    const H = 1024, a = new Float32Array(H), d = new Float32Array(H * 4); for (let k = 0; k < H; k++) { const p = ((k + 0.5) / H - 0.5) * 2 * Math.PI, X = Math.cos(p), Z = Math.sin(p); let s = 15; while (s < 2400 && site.inland(c[0] + X * s, c[1] + Z * s) < 6) s += s < 600 ? 6 : 25; a[k] = s; }
    // (known and left: where a headland ends, its image can break off in the water a little before it does, along an upright line that
    // rain shows most: the evening out below shortens the near shore there. Seen from few places, hundreds of metres off. Five other
    // tables were tried on 2026-12-24: no evening out, a third of it, the middle value of its neighbours, and the near shore held on for
    // two or for five degrees past its end first. Measured on five sea circuits from the driver's eye and the TV gantries, as the height
    // of the land in the water against what the mirrored ray really meets, the first three were as good as this one and no better, and
    // both that held the near shore were worse on all five, though the longer one cured the view it was made for)
    for (let k = 0; k < H; k++) { let q = 0, w = 0; for (let e = -14; e <= 14; e++) { const v = 15 - Math.abs(e); q += v * Math.log(a[(k + e + H) % H]); w += v; } d[k * 4] = Math.exp(q / w); } // (over five degrees to each side: where a headland ends the shore jumps from near to far, and the water showed that as a line)
    const t = new THREE.DataTexture(d, H, 1, THREE.RGBAFormat, THREE.FloatType); t.magFilter = t.minFilter = THREE.NearestFilter; t.wrapS = THREE.RepeatWrapping; t.needsUpdate = true; const none = new THREE.DataTexture(new Uint8Array(4), 1, 1); none.needsUpdate = true;
    const shore = lite ? F1.ShoreTable.unused() : F1.ShoreTable.uniforms(harbourRing(d, H)); // (simple water shows no shore)
    const m = M.water.clone(), u = { ...shore, uShT: { value: t }, uShY: { value: new THREE.Vector2(0, 1) }, uShX: { value: new THREE.Vector3(1, 0, -c[0]) }, uShZ: { value: new THREE.Vector3(0, 1, -c[1]) }, uShA: { value: none }, uShB: { value: none }, uShC: { value: none }, uShS: { value: 0 }, uShK: { value: 0 } };
    const rip = !lite && F1.R3Harbour && F1.R3Harbour.ripples ? F1.R3Harbour.ripples() : null; m.color.set('#13302f'); if (rip) m.normalMap = null; // (deep, clear harbour water, dark green-blue: it had the flat blue of the open sea)
    m.userData = { patchKey: rip ? 'harbourMirrorR' : 'harbourMirror', patchExtra: sh => mirrorFS(sh, u, true, rip) }; water.name = 'bigWater'; water.material = m; F1.R3S.patch && F1.R3S.patch(m); C.blue = rip ? new THREE.Vector3(c[0], c[1], 1) : null; water.userData.shore = { u, pano: c, at: -1e9, n: 0, key: 0 };
    freeWithWater(water);
  };
  // the two pictures; called before a frame is drawn, does nothing while they still fit the light
  // The sea's sheet, lying flat. Simple materials work the haze out at the corners of the triangles and blend it across (js/r3-shaders.js
  // liteFog), and with a corner nine kilometres off all of the harbour's water was the haze's flat pale grey: there the sheet is a net,
  // its cells thirty metres wide in the middle and wider and wider outwards.
  C.sea = (w, d, lite, z0 = 0) => {
    const n = lite ? 20 : 1, g = new THREE.PlaneGeometry(w, d, n, n); g.rotateX(-Math.PI / 2); if (!lite) return g; const p = g.attributes.position, k = (v, h, c) => { const t = v / h; return c + Math.sign(t) * Math.pow(Math.abs(t), 2.2) * (h - c * Math.sign(t)); };
    const uv = g.attributes.uv;
    for (let i = 0; i < p.count; i++) {
      p.setX(i, k(p.getX(i), w / 2, 0));
      p.setZ(i, k(p.getZ(i), d / 2, z0));
      // (the waves' picture lies evenly on the sheet, whatever a cell's size: stretched with the cells, each tilted the water its own
      // way, and the mirrored clouds broke off along straight lines at their borders)
      uv.setXY(i, 0.5 + p.getX(i) / w, 0.5 - p.getZ(i) / d);
    }
    return g;
  };
  let shoreKit = null; const NOTHING = THREE ? new THREE.Color().setRGB(-1, -1, -1) : null;
  // (without the picture post, as on Low, a second view of the city would need every shader built twice: the shores are painted from
  // the list of what stands there instead, a column of light for each tower and a spot for each sign)
  function shorePainted(s) {
    const W = 1024, H = 64, r = U.rng(77), D = [0, 1].map(() => new Float32Array(W * H * 4)), F = s.big.field, px = y => (y - s.y0) / (s.y1 - s.y0) * W, dot = (w, a, b, h0, h1, c, k) => { for (let i = Math.max(0, Math.floor(a)); i <= Math.min(W - 1, Math.ceil(b)); i++) for (let j = Math.max(0, Math.floor(h0 / SHORE_H * H)); j <= Math.min(H - 1, Math.floor(h1 / SHORE_H * H)); j++) { const o = (j * W + i) * 4; for (let q = 0; q < 3; q++) D[w][o + q] = Math.max(D[w][o + q], c[q] * k); D[w][o + 3] = 1; } };
    const side = (x, z) => { const q = F.from(x, z), sh = s.big.inland(x, z); return sh > 260 ? -1 : q[0] > F.us[0] - 60 ? (q[0] > F.us[0] + 260 ? -1 : 1) : 0; };
    for (const p of s.big.standing || s.big.plots) { const w = side(p.x, p.z); if (w < 0) continue; const l = s.xf.toLocal(p.x, p.z), h = Math.max(p.w, p.d) / 2, warm = p.use === 'office' ? r() * 0.4 : 0.5 + r() * 0.5; dot(w, px(l[1] - h), px(l[1] + h), 0, p.h, [0.75 + 0.25 * warm, 0.84 - 0.12 * warm, 1 - 0.55 * warm], 0.05 + 0.13 * r()); }
    for (const q of s.big.lights || []) { const w = side(q.x, q.z), y = q.y - s.big.land(q.x, q.z); if (w < 0 || !(y < SHORE_H)) continue; const l = s.xf.toLocal(q.x, q.z), h = q.w / 2; dot(w, px(l[1] - h), px(l[1] + h), Math.max(0, y - q.h / 2), y + q.h / 2, [q.r, q.g, q.b], 0.8); }
    D.forEach((d, w) => { const t = new THREE.DataTexture(d, W, H, THREE.RGBAFormat, THREE.FloatType); t.minFilter = t.magFilter = THREE.LinearFilter; t.needsUpdate = true; s.u[w ? 'uShB' : 'uShA'].value = t; }); s.painted = true;
  }
  C.shore = (renderer, scene, water, now, lite) => {
    const s = water && water.userData.shore, S3 = F1.R3S.U; if (!s) return; const k = S3.uSelfK.value; if (lite) { if (s.pano) return; if (!s.painted) shorePainted(s); s.u.uShK.value = k * (1 - U.clamp((k - 0.03) / 0.42, 0, 1)); return; } const stale = Math.abs(Math.log(k / (s.key || 1e-9))) > 0.1;
    // (as light comes and goes the picture follows it by its strength, and is taken again once that is not enough; a second
    // time soon after the start, when every texture has arrived)
    if (s.key) s.u.uShK.value = k < 0.03 ? k / s.key : 1; if (!(s.n === 0 || (s.n === 1 && now - s.at > 3) || (stale && now - s.at > 2.5))) return; const t0 = performance.now();
    const W = 2048, HH = 256; if (!shoreKit) { const q = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({ uniforms: { t: { value: null }, d: { value: 0 }, m: { value: 1 }, pn: { value: 0 } }, depthTest: false, depthWrite: false, blending: THREE.NoBlending, toneMapped: false, vertexShader: 'varying vec2 u; void main(){ u = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }', fragmentShader: 'uniform sampler2D t; uniform float d, m, pn; varying vec2 u; void main(){ vec4 c = vec4(0.0); float w = 0.0, a = (u.x - 0.5) * 1.5707963, X = mix(u.x, 0.5 + 0.5 * tan(a), pn), Y = mix(1.0, 0.7 / cos(a), pn); for (int i = -10; i <= 10; i++) { float q = float(i), g = exp(-q * q / 24.0), y = u.y + q * d; if (y < 0.0) y = -y; vec4 x = texture2D(t, vec2(X, y * Y)); x = min(x.r, min(x.g, x.b)) < -0.001 ? vec4(0.0) : vec4(x.rgb, 1.0); float l = max(x.r, max(x.g, x.b)); x.rgb *= 1.0 + 9.0 * smoothstep(0.3, 1.1, l / m); l *= 1.0 + 9.0 * smoothstep(0.3, 1.1, l / m); x.rgb *= min(1.0, 24.0 * m / max(l, 1e-9)); c += x * g; w += g; } gl_FragColor = c / w; }' })); q.frustumCulled = false; const sc = new THREE.Scene(); sc.add(q); shoreKit = { q, sc, cam: new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1), eye: new THREE.OrthographicCamera(-1, 1, 1, -1, 1, 2600) }; }
    const K = shoreKit, prev = renderer.getRenderTarget(), tm = renderer.toneMapping, au = renderer.shadowMap.autoUpdate, ac = renderer.autoClear, col = renderer.getClearColor(new THREE.Color()), al = renderer.getClearAlpha(), bg = scene.background, hid = [];
    const raw = new THREE.WebGLRenderTarget(s.pano ? 1024 : W * 2, s.pano ? 512 : HH, { type: THREE.HalfFloatType, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter });
    scene.traverse(o => { if (o.visible && (o === water || /^(boats|boatsMirrored|boatGlitter|bigGlow|bigDots|bigBoat)/.test(o.name) || (o.material && (o.material.blending === THREE.AdditiveBlending || (o.material.side === THREE.BackSide && o.material.isShaderMaterial))))) { o.visible = false; hid.push(o); } });
    try {
      scene.background = null; renderer.toneMapping = THREE.NoToneMapping; renderer.shadowMap.autoUpdate = false; renderer.autoClear = true;
      // (where nothing stands the picture is cleared to less than black, and that is how the sky is told from the land. Its alpha does
      // not say so: by day it holds the sun's share of the light, on a wet track the mark for the reflections, js/r3-shaders.js. The
      // shaded side of the town let the sky through, and in rain the land lay in the water pitch black)
      renderer.setClearColor(NOTHING, 1);
      const pos = new THREE.Vector3(), Qu = K.q.material.uniforms; Qu.m.value = k < 0.4 ? k : 1e3; Qu.pn.value = s.pano ? 1 : 0;
      if (s.pano) {
        // (four quarters of the way round, each laid into its quarter of the picture)
        const cam = K.per || (K.per = new THREE.PerspectiveCamera(90, 1, 1, 9000)), rt = s.uShA || (s.uShA = new THREE.WebGLRenderTarget(W, HH / 2, { type: THREE.HalfFloatType, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, wrapS: THREE.RepeatWrapping, depthBuffer: false })), uvA = K.q.geometry.attributes.uv; for (let i = 0; i < 4; i++) uvA.setX(i, i % 2); uvA.needsUpdate = true;
        pos.set(s.pano[0], 0, s.pano[1]); cam.position.set(pos.x, SHORE_Y, pos.z); cam.updateProjectionMatrix(); cam.projectionMatrix.makePerspective(-1, 1, 1, 0, 1, 9000); cam.projectionMatrixInverse.copy(cam.projectionMatrix).invert(); Qu.t.value = raw.texture; Qu.d.value = 1 / HH;
        for (let q = 0; q < 4; q++) {
          const p = ((q + 0.5) / 4 - 0.5) * 2 * Math.PI; cam.lookAt(pos.x + Math.cos(p), SHORE_Y, pos.z + Math.sin(p)); cam.updateMatrixWorld(true); renderer.autoClear = true; renderer.setRenderTarget(raw); renderer.clear(); renderer.render(scene, cam);
          renderer.autoClear = false; rt.viewport.set(q * W / 4, 0, W / 4, HH / 2); renderer.setRenderTarget(rt); renderer.render(K.sc, K.cam);
        }
        renderer.autoClear = true; rt.viewport.set(0, 0, W, HH / 2); s.u.uShA.value = rt.texture;
      } else {
      const ex = new THREE.Vector3(s.u.uShX.value.x, 0, s.u.uShX.value.y).normalize(), ey = new THREE.Vector3(s.u.uShZ.value.x, 0, s.u.uShZ.value.y).normalize(), ym = (s.y0 + s.y1) / 2, at = s.xf.toWorld([s.qx - 45, ym]), half = (s.y1 - s.y0) / 2;
      pos.set(at[0], 0, at[1]);
      for (const [far, U1] of [[1, 'uShA'], [0, 'uShB']]) {
        const cam = K.eye, dir = ex.clone().multiplyScalar(far ? -1 : 1), right = new THREE.Vector3().crossVectors(dir, new THREE.Vector3(0, 1, 0)), sg = right.dot(ey) > 0 ? 1 : -1;
        cam.left = -half; cam.right = half; cam.top = SHORE_H; cam.bottom = 0; cam.near = 1; cam.far = far ? 2600 : 900; cam.position.set(pos.x, SHORE_Y, pos.z); cam.up.set(0, 1, 0); cam.lookAt(pos.x + dir.x, SHORE_Y, pos.z + dir.z); cam.updateProjectionMatrix(); cam.updateMatrixWorld(true);
        renderer.setRenderTarget(raw); renderer.clear(); renderer.render(scene, cam);
        // (stored from y0 to y1, whichever way the camera saw it. What is drawn white is a lamp, a sign, a floodlit wall: many
        // times brighter than the screen's white, which the picture keeps for the water: m)
        const rt = s[U1] || (s[U1] = new THREE.WebGLRenderTarget(W, HH / 2, { type: THREE.HalfFloatType, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, depthBuffer: false })); K.q.material.uniforms.t.value = raw.texture; K.q.material.uniforms.d.value = 1 / HH; const uvA = K.q.geometry.attributes.uv; for (let i = 0; i < 4; i++) uvA.setX(i, (i % 2 ? 1 : 0) === (sg > 0 ? 1 : 0) ? 1 : 0); uvA.needsUpdate = true;
        renderer.setRenderTarget(rt); renderer.render(K.sc, K.cam); s.u[U1].value = rt.texture;
      }
      }
      // (the sky by itself, from the horizon up to the zenith)
      for (const o of hid) if (o.material && o.material.side === THREE.BackSide) o.visible = true;
      const rest = scene.children.filter(o => o.visible && !(o.material && o.material.side === THREE.BackSide)); for (const o of rest) { o.visible = false; hid.push(o); }
      const up = K.up || (K.up = new THREE.PerspectiveCamera(90, 0.25, 1, 60000)); up.position.set(pos.x, 6, pos.z); { const e = s.pano ? [1, 0] : [s.u.uShZ.value.x, s.u.uShZ.value.y]; up.lookAt(pos.x + e[0], 6, pos.z + e[1]); } up.rotateX(Math.PI / 4); up.updateMatrixWorld(true);
      const nq = s.pano ? 4 : 1, sk = s.uShC || (s.uShC = new THREE.WebGLRenderTarget(8 * nq, 64, { type: THREE.HalfFloatType, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, wrapS: s.pano ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping })); scene.background = bg; renderer.setClearColor(0x000000, 0);
      // (round a harbour four of them, halfway between the sun's side and its left and right, so that none holds the sun itself: its glint is the sun lamp's work)
      const az = Math.atan2(S3.uSunDir.value.z, S3.uSunDir.value.x) + Math.PI / 4; for (let q = 0; q < nq; q++) { if (s.pano) { const a = az + q * Math.PI / 2; up.up.set(0, 1, 0); up.lookAt(pos.x + Math.cos(a), 6, pos.z + Math.sin(a)); up.rotateX(Math.PI / 4); up.updateMatrixWorld(true); sk.viewport.set(q * 8, 0, 8, 64); sk.scissor.set(q * 8, 0, 8, 64); sk.scissorTest = true; s.u.uShS.value = az; } renderer.setRenderTarget(sk); renderer.render(scene, up); } s.u.uShC.value = sk.texture;
      if (F1.R3FirstUse.partial()) return; // (half a picture: it is taken again with the next whole one)
      s.key = k; s.u.uShK.value = 1; s.n++; s.at = now;
    } catch (e) { s.n = 9; s.at = 1e9; console.warn('shore picture', e.message); } finally {
      raw.dispose(); for (const o of hid) o.visible = true; scene.background = bg; renderer.toneMapping = tm; renderer.shadowMap.autoUpdate = au; renderer.autoClear = ac; renderer.setClearColor(col, al); renderer.setRenderTarget(prev);
    }
    C.shoreMs = Math.round(performance.now() - t0);
  };

  // ---------- boats on the bay ----------
  // Along the quay motor yachts and tour boats, alongside; further out boats at anchor, all swung into the same wind.
  function* boats(o, q) {
    const { tr, root, std, GFX } = o, { F, big, dist } = q; if (!root.add || !F1.Boats || !F1.Boats.build) return; const r = U.rng(2903 + (tr.def.seed || 1)), L = [], f = big.field, v0 = f.vs[0] + 60, v1 = f.vs[f.vs.length - 1] - 60, wind = r() * 6.28, lite = GFX.water === 'simple';
    const HULL = [[1, 1, 1], [1, 1, 1], [1, 1, 1], [0.97, 0.95, 0.9], [0.13, 0.18, 0.3], [0.2, 0.21, 0.23], [0.4, 0.1, 0.09]];
    for (let k = 0; k < 1200 && L.length < (lite ? 34 : 58); k++) {
      const moored = L.length < (lite ? 12 : 18), v = v0 + r() * (v1 - v0), x0 = r(), kind = moored ? (x0 < 0.68 ? 'yacht' : 'tour') : x0 < 0.46 ? 'sail' : x0 < 0.9 ? 'yacht' : 'tour', len = kind === 'yacht' ? (moored ? 20 + r() * 18 : 22 + r() * r() * 38) : kind === 'sail' ? 11 + r() * 8 : 17 + r() * 7;
      const off = moored ? 15.5 + len * 0.13 + r() * 2 : 46 + r() * 330, [x, z] = F.to(f.us[0] - 27 - (off - 15), v), d = dist(x, z); if (big.inland(x, z) > -7 || d > 480 || L.some(b => Math.hypot(b.x - x, b.z - z) < (b.len + len) * 0.5 + (moored ? 5 : 12))) continue;
      const a = F.to(f.us[0] - 27 - (off - 15), v + 4); L.push({ x, z, big: len > 38, h: moored ? Math.atan2(-(a[1] - z), a[0] - x) + (r() < 0.5 ? Math.PI : 0) + (r() - 0.5) * 0.03 : wind + (r() - 0.5) * 0.35, kind: kind === 'yacht' && len > 38 ? 'mega' : kind, len, col: kind === 'tour' ? HULL[[0, 4, 6][Math.floor(r() * 3)]] : HULL[Math.floor(r() * HULL.length)], lit: kind === 'tour' ? 1 : moored ? 0.6 + r() * 0.6 : 0.42 + r() * 0.6 });
    }
    yield 'big city boats'; C.boats = L.length; C.boatN = yield* F1.Boats.build({ root, std, lite }, L, SHORE_Y);
  }
  F1.CityFloor = C;
})(typeof window !== 'undefined' ? window : globalThis);
