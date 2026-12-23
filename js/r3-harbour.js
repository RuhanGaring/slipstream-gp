// What Harbour City has from layout 13 on (js/trackharbour.js: tr.gen2.harbour) besides the houses, streets and boats that
// every harbour town gets (js/render3d.js buildTownG):
//   piers     the breakwater: a paved walk with a low wall on the sea's side, lamps, small mixed rock on the outside only
//   slopes    the hill beside the lap in terraces, one low wall above the other along the contour, planted, with stairs
//   pool      the open-air pool the quay's esses go round, where they go round one on land
//   lamps     the town's street lamps from afar, by night: one draw of points
//   hill      the roads up the hill behind it, by night: their lamps as one more draw of points (its houses: js/r3-skyline.js)
//   decks     the pontoons and fingers of the marina: planks, an edge beam, bollards
//   night     what those lamps throw on the streets and the houses (js/r3-cityfloor.js lightMap reads this list)
// Walls, rocks, stairs and planting go into the meshes the town builder makes anyway, so none of them costs a draw of its own.
// On Low and below only the breakwater is drawn, with fewer rocks than before.
(function (G) {
  'use strict';
  const F1 = G.F1, THREE = G.THREE, U = F1.U, C = {};
  C.of = tr => (tr && tr.gen2 && tr.gen2.harbour && tr.gen2.site && tr.gen2.site.stands ? tr.gen2 : null);
  const LIT = new WeakMap(), kept = g => LIT.get(g) || (LIT.set(g, {}), LIT.get(g)); // (beside the circuit, not in it: a circuit can be sent to another thread)
  const rgb = h => new THREE.Color(h);
  // four broken stones: a twenty-sided one with every corner pushed in or out, so that no two sides of it are alike
  function stones() {
    const r = U.rng(41), out = []; for (let q = 0; q < 4; q++) {
      const g = new THREE.IcosahedronGeometry(1, 0), P = g.attributes.position, at = new Map(); for (let k = 0; k < P.count; k++) { const key = [P.getX(k), P.getY(k), P.getZ(k)].map(v => v.toFixed(3)).join(); let s = at.get(key); if (!s) at.set(key, s = 0.72 + 0.5 * r()); P.setXYZ(k, P.getX(k) * s, P.getY(k) * s, P.getZ(k) * s); }
      g.computeVertexNormals(); out.push(g);
    } return out;
  }
  let box = null, ico = null, pole = null; const shapes = () => { if (!box) { box = new THREE.BoxGeometry(1, 1, 1); ico = stones(); pole = new THREE.CylinderGeometry(0.06, 0.1, 1, 6); } };

  // the middle of the harbour's water: what a breakwater turns its back on
  function basin(site) { let x = 0, y = 0, n = 0; for (const p of site.pontoons || []) { x += p[1][0]; y += p[1][1]; n++; } if (!n) for (const l of site.piers) for (const p of l) { x += p[0]; y += p[1]; n++; } return n ? [x / n, y / n] : [0, 0]; }

  // dk: the plain concrete batch, rock: the coloured one
  C.piers = (tr, dk, rock, mat, lite) => {
    const g = C.of(tr); if (!g) return false; shapes(); const site = g.site, r = U.rng(6113 + (tr.def.seed || 1)), w = site.pierW, mid = basin(site), TOP = 2.6;
    for (const pl of site.piers) {
      let left = 0; for (let k = 0; k < pl.length - 1; k++) {
        const a = pl[k], c = pl[k + 1], l = Math.hypot(c[0] - a[0], c[1] - a[1]); if (l < 0.5) continue; const ux = (c[0] - a[0]) / l, uz = (c[1] - a[1]) / l, ry = -Math.atan2(uz, ux), mx = (a[0] + c[0]) / 2, mz = (a[1] + c[1]) / 2, out = (mid[0] - mx) * -uz + (mid[1] - mz) * ux > 0 ? -1 : 1;
        const at = (t, o) => [a[0] + ux * t - uz * out * o, a[1] + uz * t + ux * out * o];
        dk.add(box, mat(mx, (TOP - 6.05) / 2, mz, ry, l + w * 0.5, TOP + 5.95, w));
        // (the walk: slabs of pale stone, and a kerb along the harbour's side)
        const n = Math.max(1, Math.round(l / (lite ? 40 : 7))); for (let q = 0; q < n; q++) { const p = at((q + 0.5) * l / n, -0.3), v = 0.1 + r() * 0.075; rock.add(box, mat(p[0], TOP + 0.02, p[1], ry, l / n - (lite ? 0 : 0.07) + (q === 0 || q === n - 1 ? w * 0.12 : 0), 0.14, w - 1.5), new THREE.Color(v, v * 0.96, v * 0.89)); }
        { const p = at(l / 2, -w / 2 + 0.25); rock.add(box, mat(p[0], TOP + 0.12, p[1], ry, l + 0.5, 0.36, 0.5), rgb('#6d6860')); }
        // (its face to the harbour in courses of grey stone, and iron bollards along the edge)
        if (!lite) { for (let y = 0; y < 3; y++) { const p = at(l / 2, -w / 2 - 0.06 + y * 0.02), v = 0.115 + y * 0.014; rock.add(box, mat(p[0], y * 0.86 + 0.42, p[1], ry, l + w * 0.4, 0.82, 0.24), new THREE.Color(v, v * 0.97, v * 0.9)); } for (let t = 5; t < l - 2; t += 13) { const p = at(t, -w / 2 + 0.85); rock.add(pole, mat(p[0], TOP + 0.38, p[1], 0, 3.2, 0.62, 3.2), rgb('#1d1f20')); rock.add(box, mat(p[0], TOP + 0.7, p[1], ry, 0.62, 0.12, 0.34), rgb('#1d1f20')); } }
        // (the wall that keeps the sea off it, and its coping)
        { const p = at(l / 2, w / 2 - 0.4); rock.add(box, mat(p[0], TOP + 0.6, p[1], ry, l + 0.7, 1.2, 0.5), rgb('#7f796d')); rock.add(box, mat(p[0], TOP + 1.24, p[1], ry, l + 0.8, 0.12, 0.7), rgb('#938c7f')); }
        // (rubble, thrown down outside and nowhere else: large at the foot, small and mixed above)
        const rows = lite ? [[1.5, 0.3, 1.4, 2.6]] : [[0.4, 1.45, 0.6, 1.25], [1.4, 0.75, 0.8, 1.45], [2.5, 0.05, 1.05, 1.8]];
        for (const [o, y, s, st] of rows) for (let t = r() * st; t < l; t += st * (0.75 + r() * 0.5)) { const p = at(t, w / 2 + o + r() * 0.8), q = s * (0.5 + 0.95 * r() * r() + 0.2 * r()), v = (0.12 + r() * 0.13) * (y < 0.4 ? 0.7 : 1); rock.add(ico[Math.floor(r() * 4)], mat(p[0], y + r() * 0.35, p[1], r() * 6.28, q, q * (0.55 + r() * 0.3), q * (0.7 + r() * 0.5), r() * 3, r() * 3), new THREE.Color(v, v * 0.96, v * 0.88)); }
        if (!lite) for (; left < l; left += 24) { const p = at(left, w / 2 - 1.5); rock.add(pole, mat(p[0], TOP + 2.3, p[1], 0, 1, 4.6, 1), rgb('#2e3a3a')); rock.add(box, mat(p[0], TOP + 4.7, p[1], ry, 0.34, 0.42, 0.34), rgb('#e9e4d6')); } left -= l;
      }
      // (a light at the head: a small round tower, white below and green or red above)
      if (!lite) { const e = pl[pl.length - 1], f = pl[pl.length - 2], l = Math.hypot(e[0] - f[0], e[1] - f[1]) || 1, x = e[0] - (e[0] - f[0]) / l, z = e[1] - (e[1] - f[1]) / l, c = pl === site.piers[0] ? '#1f7a4c' : '#b3282d'; rock.add(pole, mat(x, TOP + 2.4, z, 0, 14, 4.8, 14), rgb('#efece4')); rock.add(pole, mat(x, TOP + 5.6, z, 0, 9, 1.6, 9), rgb(c)); rock.add(box, mat(x, TOP + 4.85, z, 0.4, 2.5, 0.16, 2.5), rgb('#efece4')); }
    }
    return true;
  };

  // The marina's pontoons and the fingers between the boats: grey weathered planks a metre and a quarter wide with a dark gap
  // between them, a beam along either edge, bollards. (On Low and below a plank as long as the pontoon.)
  C.decks = (tr, rock, mat, lite) => {
    const g = C.of(tr); if (!g) return false; shapes(); const r = U.rng(6221 + (tr.def.seed || 1));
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
  C.slopes = function* (tr, wl, cap, hedge, mat, gy) {
    const g = C.of(tr); if (!g || !F1.CityFloor) return; shapes(); const site = g.site, gap = F1.CityFloor.wallOf(tr), ok = room(tr, g, gap), r = U.rng(7121 + (tr.def.seed || 1)), S = 4, STEP = 5.5, WH = 1.55, FAR = 90;
    const near = new Set(), N = tr.N; for (let i = 0; i < N; i += 3) { const a = Math.round(tr.x[i] / S), b = Math.round(tr.y[i] / S), q = Math.ceil(FAR / S); for (let u = -q; u <= q; u += 1) for (let v = -q; v <= q; v += 1) if (u * u + v * v < q * q) near.add((a + u) * 65536 + (b + v)); }
    // (and the face of the rock across the harbour, which stands in full view from the whole quay)
    const rk = site.rock; if (rk) { const x0 = Math.min(rk.a[0], rk.b[0]) - rk.w, x1 = Math.max(rk.a[0], rk.b[0]) + rk.w, y0 = Math.min(rk.a[1], rk.b[1]) - rk.w, y1 = Math.max(rk.a[1], rk.b[1]) + rk.w; for (let x = x0; x < x1; x += S) for (let y = y0; y < y1; y += S) { const e = rockOff(rk, x, y) / rk.w; if (e > 0.26 && e < 0.72) near.add(Math.round(x / S) * 65536 + Math.round(y / S)); } }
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
  };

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
    for (const rd of site.roads) { if (rd.lap) continue; let left = r() * 20, sd = r() < 0.5 ? -1 : 1; for (let k = 0; k < rd.pts.length - 1; k++) { const a = rd.pts[k], b = rd.pts[k + 1], l = Math.hypot(b[0] - a[0], b[1] - a[1]); if (l < 0.1) continue; for (; left < l; left += rd.kind === 'boulevard' || rd.kind === 'coast' ? 26 : 32) { const o = (rd.w / 2 + 0.9) * sd, x = a[0] + (b[0] - a[0]) * left / l - (b[1] - a[1]) / l * o, y = a[1] + (b[1] - a[1]) * left / l + (b[0] - a[0]) / l * o; sd = -sd; if (LF(x, y) > 3 && site.inland(x, y) > 2) out.push([x, y, 1, 7.4, r()]); } left -= l; } }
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
    C.nLamps = draw(root, 'harbourLamps', P, A, Z);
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
