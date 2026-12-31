// The track's own painted edge lines on a circuit the player imported (js/acimport.js), read off its scenery:
// the drawn ground is cut across every 2 m, the pictures on it are read along the cut, and the white line either
// side is followed round the lap. What a wheel is judged against for track limits is that line (js/car.js outside),
// and not half the road's usual width. Runs in the import's worker and, once, for tracks brought in before it was there.
//
//   findEdges(scene, geo, tex, D): scene.json; geo and tex, (offset, length) to the bytes there; the survey
//   gives { e: [left, right], how: [left, right] }: at each station the metres from the centre to the line's outer
//   edge, and what that rests on (1 a painted line, 2 where the kerb begins, 3 the end of the asphalt, 0 its neighbours)
(function acEdge(G) {
  'use strict';
  const AC = G.F1AC = G.F1AC || {};
  AC.edgeSrc = acEdge;
  const REACH = 20, ST = 0.04, W = Math.round(2 * REACH / ST) + 1; // (m either side, m a sample, samples across)
  const SKIP = /skid|groove|tyre[-_ ]?mark|tire[-_ ]?mark|shadow|fence|tree|leaf|glass/i, PAINT = /line|white|paint/i, ONROAD = /kerb|curb|rmbl|rumble|line|paint|mark|decal/i;

  // one point of a picture held in S3TC blocks: r g b a into C
  const C = new Float64Array(4);
  function texel(b, off, w, fmt, x, y) {
    const bs = fmt === 'DXT1' ? 8 : 16, q = off + ((y >> 2) * ((w + 3) >> 2) + (x >> 2)) * bs, o = bs === 8 ? q : q + 8, i = (y & 3) * 4 + (x & 3);
    const c0 = b[o] | b[o + 1] << 8, c1 = b[o + 2] | b[o + 3] << 8, s = b[o + 4 + (y & 3)] >> ((x & 3) * 2) & 3, four = bs === 16 || c0 > c1;
    const k = s === 0 ? 0 : s === 1 ? 1 : four ? (s === 2 ? 1 / 3 : 2 / 3) : 0.5, black = !four && s === 3;
    if (black) C[0] = C[1] = C[2] = 0; else {
      C[0] = ((c0 >> 11 & 31) * (1 - k) + (c1 >> 11 & 31) * k) * 8.226; C[1] = ((c0 >> 5 & 63) * (1 - k) + (c1 >> 5 & 63) * k) * 4.048; C[2] = ((c0 & 31) * (1 - k) + (c1 & 31) * k) * 8.226;
    }
    C[3] = 1;
    if (bs === 8) { if (black) C[3] = 0; } else if (fmt === 'DXT3') C[3] = (b[q + (i >> 1)] >> ((i & 1) * 4) & 15) / 15;
    else {
      const a0 = b[q], a1 = b[q + 1], bit = i * 3, by = q + 2 + (bit >> 3), v = (b[by] | (by + 1 < q + 8 ? b[by + 1] << 8 : 0)) >> (bit & 7) & 7;
      C[3] = (v === 0 ? a0 : v === 1 ? a1 : a0 > a1 ? ((8 - v) * a0 + (v - 1) * a1) / 7 : v === 6 ? 0 : v === 7 ? 255 : ((6 - v) * a0 + (v - 1) * a1) / 5) / 255;
    }
  }

  // where on each station's cut the map's own racing line runs (metres right of the centre): on the road for sure, where the
  // lap's centreline can leave it (Jeddah's cuts its chicanes by 20 m). The strips are laid about it.
  function lineOf(D) {
    const N = D.N, o = new Float64Array(N), l = D.line, m = l ? l.length : 0;
    if (m) for (let i = 0; i < N; i++) { const f = i / 2, k = Math.floor(f) % m; o[i] = l[k] + (l[(k + 1) % m] - l[k]) * (f - Math.floor(f)); }
    return o;
  }

  // That line where the road is: a map's own runs over a kerb in places, or past it (Spa's before the last chicane, onto the green
  // strip behind, for 45 m), and what lay round about it there was taken for the road. There it is moved back in, past the kerb.
  const BACK = 5; // (m: how far back in the road is looked for)
  function roadLine(D) {
    const O = lineOf(D), clip = clips(D, O);
    return O.map((d, i) => {
      if (clip[i]) for (let m = 0; m <= BACK; m += D.latStep) if (paved(D, i, d - clip[i] * m)) return d - clip[i] * m;
      return d;
    });
  }

  // The ground across the lap at every station, as drawn: how light it is where it is white or yellow (V, 0 to 255) and how much
  // blue there is to that (B, low where it is yellow), and of which material it is (K, 0 for none), W samples a station from REACH left of the racing line to REACH right of it.
  // rgb: the colours too (the test tools' pictures).
  async function strips(scene, geo, tex, D, rgb) {
    const N = D.N, X = D.x, Y = D.y, nl = D.nl, mid = Math.round(-D.lat0 / D.latStep), CELL = 8, O = roadLine(D);
    const high = (i, d) => D.z[i] + D.hA[i * nl + Math.max(0, Math.min(nl - 1, mid + Math.round(d / D.latStep)))] * 0.001;
    const tx = new Float64Array(N), ty = new Float64Array(N);
    for (let i = 0; i < N; i++) { const a = (i - 1 + N) % N, b = (i + 1) % N, dx = X[b] - X[a], dy = Y[b] - Y[a], l = Math.hypot(dx, dy) || 1; tx[i] = dx / l; ty[i] = dy / l; }
    let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9; for (let i = 0; i < N; i++) { x0 = Math.min(x0, X[i]); x1 = Math.max(x1, X[i]); y0 = Math.min(y0, Y[i]); y1 = Math.max(y1, Y[i]); }
    const far = REACH + CELL + Math.max(...O.map(Math.abs)); x0 -= far; y0 -= far; const nx = Math.ceil((x1 + far - x0) / CELL) + 1, ny = Math.ceil((y1 + far - y0) / CELL) + 1;
    // which stations' cuts pass through each cell, and between what heights the ground lies there
    const cell = new Map(), zLo = new Float32Array(nx * ny).fill(1e9), zHi = new Float32Array(nx * ny).fill(-1e9);
    for (let i = 0; i < N; i++) for (let e = -REACH; e <= REACH; e += 2) {
      const d = O[i] + e;
      const cx = Math.floor((X[i] - ty[i] * d - x0) / CELL), cy = Math.floor((Y[i] + tx[i] * d - y0) / CELL), q = cy * nx + cx; let l = cell.get(q); if (!l) cell.set(q, l = []);
      if (l[l.length - 1] !== i) l.push(i);
      const z = high(i, d); if (z < zLo[q]) zLo[q] = z; if (z > zHi[q]) zHi[q] = z;
    }
    const V = new Uint8Array(N * W), B = new Uint8Array(N * W).fill(255), K = new Uint16Array(N * W), top = new Float32Array(N * W).fill(-1e9), RGB = rgb ? new Uint8Array(N * W * 3) : null, mark = new Uint32Array(N), late = []; let turn = 0;
    const pics = new Map();
    const pic = async (name) => {
      if (!name || !scene.tex[name]) return null; if (pics.has(name)) return pics.get(name);
      const t = scene.tex[name]; let p = null;
      if (t.fmt !== 'BC7') { const a = t.lv[0][0], e = t.lv[t.lv.length - 1]; p = { b: await tex(a, e[0] + e[1] - a), a, lv: t.lv, w: t.w, h: t.h, fmt: t.fmt }; }
      pics.set(name, p); return p;
    };
    const mats = scene.mats.map((m, id) => {
      const P = m.props || {}, kd = P.ksDiffuse != null ? P.ksDiffuse : 0.6, ka = P.ksAmbient != null ? P.ksAmbient : 0.6, sh = m.shader || '', cut = /AT|Tree|Grass/.test(sh) || !!m.alphaTest;
      return { id: id + 1, skip: SKIP.test(m.name) || SKIP.test(m.tex.txDiffuse || ''), cut, blend: !cut && (m.blend === 1 || /Alpha|Glass/i.test(sh)), k: Math.min(1.4, Math.max(0.4, (0.6 * kd + 0.4 * ka) / 0.3)) ** 0.45, paint: PAINT.test(m.name) };
    });
    // one cut through one triangle, laid into its station's strip (d: metres right of the racing line)
    const lay = (i, d0, z0, u0, v0, d1, z1, u1, v1, M, T, over) => {
      if (d0 > d1) { let t = d0; d0 = d1; d1 = t; t = z0; z0 = z1; z1 = t; t = u0; u0 = u1; u1 = t; t = v0; v0 = v1; v1 = t; }
      const k0 = Math.max(0, Math.ceil((d0 + REACH) / ST - 1e-6)), k1 = Math.min(W - 1, Math.floor((d1 + REACH) / ST + 1e-6)); if (k1 < k0) return;
      const l = d1 - d0; if (l < 1e-6 || Math.abs(z1 - z0) > l) return;
      const gu = (u1 - u0) / l, gv = (v1 - v0) / l, gz = (z1 - z0) / l; let lv = 0, w = 0, h = 0;
      if (T) { w = T.w; h = T.h; const n = Math.max(Math.abs(gu) * w, Math.abs(gv) * h); while (n / (1 << lv) > 28 && lv < T.lv.length - 1) lv++; w = Math.max(1, w >> lv); h = Math.max(1, h >> lv); }
      const o = T ? T.lv[lv][0] - T.a : 0, base = i * W;
      for (let k = k0; k <= k1; k++) {
        const d = k * ST - REACH, f = d - d0, z = z0 + gz * f, road = high(i, d + O[i]), q = base + k;
        if (z > road + 0.22 || z < road - 0.3 || z < top[q] - (over ? 0.004 : 0)) continue;
        if (T) {
          let u = u0 + gu * f, v = v0 + gv * f; u -= Math.floor(u); v -= Math.floor(v);
          texel(T.b, o, w, T.fmt, Math.min(w - 1, u * w | 0), Math.min(h - 1, v * h | 0));
          if (M.cut && C[3] < 0.5) continue;
          for (let c = 0; c < 3; c++) C[c] = Math.min(255, C[c] * M.k);
        } else { const g = M.paint ? 225 : 95; C[0] = C[1] = C[2] = g; C[3] = 1; }
        const a = over ? C[3] : 1, m = Math.min(C[0], C[1]), y = Math.max(Math.min(m, C[2]), 0.85 * m);
        V[q] += (y - V[q]) * a; B[q] += (Math.min(255, 255 * C[2] / Math.max(1, m)) - B[q]) * a; if (!over) { top[q] = z; K[q] = M.id; }
        if (RGB) for (let c = 0; c < 3; c++) RGB[q * 3 + c] += (C[c] - RGB[q * 3 + c]) * a;
      }
    };
    const hit = new Float64Array(8);
    for (const g of scene.groups) {
      const M = mats[g.m]; if (M.skip) continue;
      // (a group none of whose cells the lap's cuts pass through, or all of it above or below the road)
      const a0 = Math.max(0, Math.floor((g.lo[0] - x0) / CELL)), a1 = Math.min(nx - 1, Math.floor((g.hi[0] - x0) / CELL)), b0 = Math.max(0, Math.floor((g.lo[2] - y0) / CELL)), b1 = Math.min(ny - 1, Math.floor((g.hi[2] - y0) / CELL)); let on = false;
      for (let b = b0; b <= b1 && !on; b++) for (let a = a0; a <= a1; a++) { const q = b * nx + a; if (zHi[q] >= g.lo[1] - 0.3 && zLo[q] <= g.hi[1] + 0.3) { on = true; break; } }
      if (!on) continue;
      const nb = g.nv * 24 + ((g.ni * (g.i32 ? 4 : 2) + 3) & ~3), buf = await geo(g.off, nb), by = buf.byteOffset & 3 ? buf.slice() : buf;
      const p = new Float32Array(by.buffer, by.byteOffset, g.nv * 3), uv = new Float32Array(by.buffer, by.byteOffset + g.nv * 16, g.nv * 2), ix = new (g.i32 ? Uint32Array : Uint16Array)(by.buffer, by.byteOffset + g.nv * 24, g.ni);
      const T = await pic(scene.mats[g.m].tex.txDiffuse);
      for (let t = 0; t < g.ni; t += 3) {
        const a = ix[t] * 3, b = ix[t + 1] * 3, c = ix[t + 2] * 3, ax = p[a], bx = p[b], cx = p[c], ay = p[a + 2], bY = p[b + 2], cy = p[c + 2];
        const i0 = Math.floor((Math.min(ax, bx, cx) - x0) / CELL), i1 = Math.floor((Math.max(ax, bx, cx) - x0) / CELL), j0 = Math.floor((Math.min(ay, bY, cy) - y0) / CELL), j1 = Math.floor((Math.max(ay, bY, cy) - y0) / CELL);
        if (i1 < 0 || j1 < 0 || i0 >= nx || j0 >= ny) continue;
        const lo = Math.min(p[a + 1], p[b + 1], p[c + 1]) - 0.3, hi = Math.max(p[a + 1], p[b + 1], p[c + 1]) + 0.3; turn++;
        for (let j = Math.max(0, j0); j <= j1 && j < ny; j++) for (let i = Math.max(0, i0); i <= i1 && i < nx; i++) {
          const q = j * nx + i; if (zHi[q] < lo || zLo[q] > hi) continue;
          for (const s of cell.get(q)) {
            if (mark[s] === turn) continue; mark[s] = turn;
            const ux = tx[s], uy = ty[s], sa = (ax - X[s]) * ux + (ay - Y[s]) * uy, sb = (bx - X[s]) * ux + (bY - Y[s]) * uy, sc = (cx - X[s]) * ux + (cy - Y[s]) * uy;
            if ((sa > 0) === (sb > 0) && (sb > 0) === (sc > 0)) continue;
            let n = 0;
            for (let e = 0; e < 3; e++) {
              const m = e === 0 ? a : e === 1 ? b : c, r = e === 0 ? b : e === 1 ? c : a, sm = e === 0 ? sa : e === 1 ? sb : sc, sr = e === 0 ? sb : e === 1 ? sc : sa;
              if ((sm > 0) === (sr > 0)) continue;
              const f = sm / (sm - sr), px = p[m] + (p[r] - p[m]) * f, py = p[m + 2] + (p[r + 2] - p[m + 2]) * f, m2 = m / 3 * 2, r2 = r / 3 * 2;
              hit[n++] = (py - Y[s]) * ux - (px - X[s]) * uy - O[s]; hit[n++] = p[m + 1] + (p[r + 1] - p[m + 1]) * f; hit[n++] = uv[m2] + (uv[r2] - uv[m2]) * f; hit[n++] = uv[m2 + 1] + (uv[r2 + 1] - uv[m2 + 1]) * f;
              if (n === 8) break;
            }
            if (n < 8 || Math.min(hit[0], hit[4]) > REACH || Math.max(hit[0], hit[4]) < -REACH) continue;
            if (M.blend) late.push([s, hit.slice(), M, T]); else lay(s, hit[0], hit[1], hit[2], hit[3], hit[4], hit[5], hit[6], hit[7], M, T, false);
          }
        }
      }
    }
    // (see-through paint goes over what lies under it)
    for (const [s, h, M, T] of late) lay(s, h[0], h[1], h[2], h[3], h[4], h[5], h[6], h[7], M, T, true);
    return { V, B, K, top, RGB, O, W, ST, REACH, names: scene.mats.map(m => m.name) };
  }
  AC.edgeStrips = strips;

  // ---------- the lines ----------
  const ASPH = c => c === 0 || c === 2 || c === 5; // (road, run-off and pit lane: js/data.js SURF)
  const med = a => { const b = Array.from(a).sort((p, q) => p - q); return b.length ? b[b.length >> 1] : NaN; };

  // Is there road at d metres from the centre: asphalt for a metre either side of it? (A kerb's white blocks can be asphalt in the tables)
  function paved(D, i, d) {
    const { nl, latStep: st } = D, at = m => Math.max(0, Math.min(nl - 1, Math.round((m - D.lat0) / st)));
    for (let k = at(d - 1); k <= at(d + 1); k++) if (!ASPH(D.clsA[i * nl + k])) return false;
    return true;
  }

  // On which side of the road (-1 left, 1 right) the racing line has gone over the kerb, 0 where it is on the road: the side the kerb
  // was on, within 3 m, at the last place before it or the first after it where the line was on the road.
  function clips(D, O) {
    const N = D.N, nl = D.nl, st = D.latStep, mid = Math.round(-D.lat0 / st), at = (i, d) => D.clsA[i * nl + Math.max(0, Math.min(nl - 1, mid + Math.round(d / st)))], out = new Int8Array(N);
    const side = i => { for (let d = st; d <= 3; d += st) { const a = !ASPH(at(i, O[i] - d)), b = !ASPH(at(i, O[i] + d)); if (a !== b) return a ? -1 : 1; if (a) return 0; } return 0; };
    for (let i = 0; i < N; i++) if (!paved(D, i, O[i])) for (const g of [-1, 1]) {
      let k = 1; while (k < 60 && !paved(D, (i + g * k + N) % N, O[(i + g * k + N) % N])) k++;
      if (k < 60 && (out[i] = side((i + g * k + N) % N))) break;
    }
    return out;
  }

  // Where the road ends, going out from the racing line: metres from that line. By the drawn ground, where what the road is made of
  // (the materials the racing line runs on, but for paint and the kerbs it clips) gives way to anything else for more than 0.8 m; and by the survey's tables, where the
  // kerb begins (kerb 1) or the asphalt ends, which is all there is of a track kept without its scenery.
  // Where the racing line itself runs over a kerb or the grass, the road is looked for from up to a metre and a half back inside.
  function ends(D, O, sg, S, clip) {
    const N = D.N, nl = D.nl, st = D.latStep, mid = Math.round(-D.lat0 / st), at = new Float64Array(N), kerb = new Uint8Array(N), mat = new Float64Array(N).fill(NaN), cls = (i, q) => (q < 0 || q >= nl ? 255 : D.clsA[i * nl + q]);
    for (let i = 0; i < N; i++) {
      const k0 = mid + Math.round(O[i] / st), kI = clip[i] === sg ? -Math.round(1.5 / st) : 0; let e = NaN, gap = 0;
      for (let k = kI; k * st < REACH; k++) {
        const c = cls(i, k0 + sg * k);
        if (ASPH(c)) { e = k * st; gap = 0; } else if (e === e && c === 1) { kerb[i] = 1; e = (k - 1) * st; break; } else if ((gap += st) > (e !== e && clip[i] === -sg ? 3 : 1) && k > 0) break; // (over the kerb of the other side: the road begins beyond it)
      }
      if (e !== e) e = 0;
      at[i] = e + st / 2;
    }
    if (S) {
      const m0 = (W - 1) / 2, n = new Map(), F = Math.round(0.8 / ST), JB = Math.round(1.5 / ST); let all = 0;
      for (let i = 0; i < N; i++) for (let j = -25; j <= 25; j += 5) { const k = S.K[i * W + m0 + j]; if (k) { n.set(k, (n.get(k) || 0) + 1); all++; } }
      const l = [...n].sort((a, b) => b[1] - a[1]), road = new Set(l.filter((e, k) => !k || (e[1] > 0.03 * all && !ONROAD.test(S.names[e[0] - 1]))).map(e => e[0]));
      for (let i = 0; i < N; i++) {
        // (something else under the racing line itself ends the road only where the tables say it is no asphalt: paint is)
        // (no road at all out from there: a kerb the tables have as asphalt, and the road is back inside)
        let e = NaN, gap = 0;
        for (let j = clip[i] === sg ? -JB : 0, turn = j < 0; j < m0; j++) {
          if (j === m0 - 1 && e !== e && !turn) { turn = true; gap = 0; clip[i] = sg; j = -JB; }
          if (road.has(S.K[i * W + m0 + sg * j])) { e = j; gap = 0; } else if (++gap > F && ((j > F && (e === e || turn)) || (e === e && !ASPH(cls(i, mid + Math.round((O[i] + sg * (j - F / 2) * ST) / st)))))) break;
        }
        if (e === e) mat[i] = e * ST;
      }
    }
    return { at, kerb, mat };
  }

  // What could be the line at each station: light bands 6 to 40 cm wide on darker ground, going out from the racing line on side sg.
  // Each { u: its outer edge, metres out from the racing line, r: how much it looks like the road's edge line }
  function bands(S, D, sg, E, clip) {
    const N = D.N, { V, B } = S, mid = (W - 1) / 2, P = new Float64Array(W + 1), Q = new Float64Array(W + 1), out = [], IN = 20, wide = [];
    const n1 = Math.round((REACH - 0.8) / ST), lo = Math.round(-1.4 / ST), row = new Float64Array(W), blu = new Float64Array(W);
    for (let i = 0; i < N; i++) {
      // (read outward: sample j lies j * ST metres out from the racing line, offset by 60)
      const base = i * W, n = n1 - lo + 60, L = []; let k0 = lo - 30;
      for (let j = 0; j < n; j++) { const q = base + mid + sg * (k0 + j), ok = q >= base && q < base + W; row[j] = ok ? V[q] : 0; blu[j] = ok ? B[q] : 255; P[j + 1] = P[j] + row[j]; Q[j + 1] = Q[j] + blu[j]; }
      const mean = (T, a, b) => (T[b] - T[a]) / (b - a);
      for (let j = 26; j < n - 30; j++) {
        const inn = mean(P, j - IN, j - 2), thr = Math.max(11, inn * 0.13);
        if (!(inn > 12) || mean(P, j, j + 2) - inn < thr) continue;
        // (up to its lightest within 16 cm, and out to where it has fallen half way back)
        let top = 0; for (let k = j; k < j + 4; k++) top = Math.max(top, mean(P, k, k + 2));
        const half = inn + (top - inn) * 0.5; let a = j; while (row[a] < half && a < j + 4) a++;
        let b = a; while (b < n - 3 && b - a < 26 && (row[b] >= half || row[b + 1] >= half)) b++;
        const w = (b - a) * ST, slope = Math.min(1, (top - inn) / (0.3 * inn + 14)); let r, u;
        const ou = mean(P, Math.min(n - 14, b + 2), Math.min(n, b + 16)), step = Math.min(1, Math.abs(ou - inn) / (0.12 * inn + 6));
        if (w > 0.95) { r = 0.55 * slope; u = -1; } // (light ground or a kerb's white block straight behind it: a line's width in)
        else { r = slope * (w < 0.06 ? 0.4 : w <= 0.36 ? 1 : 0.6); u = (k0 + b - 0.5) * ST; if (w >= 0.08 && w <= 0.36 && slope > 0.6) wide.push(w); }
        if (r > 0.12) {
          r += 0.3 * step; if (mean(Q, a, Math.max(a + 1, b)) < 170) r -= 0.35; // (yellow)
          L.push({ u, a: (k0 + a - 0.5) * ST, r }); 
        }
        j = Math.max(j, Math.min(b, j + 25));
      }
      out.push(L);
    }
    const usual = wide.length > 60 ? med(wide) : 0.16;
    for (let i = 0; i < N; i++) {
      for (const c of out[i]) {
        if (c.u < 0 && c.a > -1.4) c.u = c.a + usual;
        const e = E.mat[i] === E.mat[i] && !(E.kerb[i] && E.at[i] < E.mat[i]) ? E.mat[i] : E.at[i], g = Math.abs(c.u - e), t = Math.abs(c.u - E.at[i]);
        if (g < 1.2) c.r += 0.5 * Math.min(1, (1.2 - g) / 0.6); else if (c.u > e) c.r -= Math.min(1.2, 0.4 + 0.2 * (g - 1.2)); // (beyond the road's own surface)
        if (t < 1.2) c.r += 0.15 * Math.min(1, (1.2 - t) / 0.6);
        c.r -= Math.max(0, (clip[i] === sg ? 0 : 0.5) - c.u) * 0.7 + Math.max(0, c.u - 9) * 0.03;
      }
      out[i] = out[i].filter(c => c.r > 0.1).sort((p, q) => q.r - p.r).slice(0, 10);
    }
    return out;
  }

  // The line followed round the lap: the chain of bands with the most of the look of one, less what it moves sideways and what it skips.
  // want: about how far out it should be (the other side's line and the road's usual width), where that is known. Too near counts for more
  // than too far: a line across the road, a pit lane's, would have cars off the track that are on it
  function follow(cand, O, sg, N, want) {
    const G = 14, M = 2 * N, score = [], from = []; let bs = -1e9, bp = null;
    for (let i = 0; i < M; i++) {
      const C1 = cand[i % N], s = new Float64Array(C1.length), f = new Array(C1.length).fill(null);
      if (i >= G) { const j = i - G; for (let c = 0; c < score[j].length; c++) if (score[j][c] > bs) { bs = score[j][c]; bp = [j, c]; } }
      for (let c = 0; c < C1.length; c++) {
        const y = C1[c].u + sg * O[i % N]; let b = 0, p = null; if (bp && bs - 2.5 > b) { b = bs - 2.5; p = bp; }
        for (let g = 1; g < G && g <= i; g++) {
          const j = i - g, C0 = cand[j % N], s0 = score[j];
          for (let q = 0; q < C0.length; q++) { const dy = Math.abs(y - C0[q].u - sg * O[j % N]), v = s0[q] - Math.min(4, 0.45 * Math.max(0, dy - 0.03 * g)) - 0.12 * (g - 1); if (v > b) { b = v; p = [j, q]; } }
        }
        const w = want ? C1[c].u - want[i % N] : NaN; s[c] = b + C1[c].r - (w > 0 ? Math.min(0.9, 0.15 * Math.max(0, w - 2.5)) : w < 0 ? Math.min(1, 0.3 * Math.max(0, -w - 1.5)) : 0); f[c] = p;
      }
      score.push(s); from.push(f);
    }
    let p = null, b = -1e9; for (let i = M - G; i < M; i++) for (let c = 0; c < score[i].length; c++) if (score[i][c] > b) { b = score[i][c]; p = [i, c]; }
    // (read back from the end of the second lap; the middle lap's length of it is clear of both ends)
    const u = new Float64Array(N).fill(NaN); while (p) { const i = p[0]; if (i >= N / 2 && i < N * 1.5) u[i % N] = cand[i % N][p[1]].u; p = from[i][p[1]]; }
    return u;
  }

  async function findEdges(scene, geo, tex, D, keep) {
    const N = D.N, S = scene ? await strips(scene, geo, tex, D, keep) : null, O = S ? S.O : roadLine(D), own = lineOf(D), e = [], how = [], none = () => new Float64Array(N).fill(NaN);
    const clip = clips(D, O), E = [ends(D, O, -1, S, clip), ends(D, O, 1, S, clip)], C = S ? E.map((x, k) => bands(S, D, k ? 1 : -1, x, clip)) : null;
    // (each side alone, then once more with the width between them held to the usual where there is a choice of lines)
    let U = S ? C.map((c, k) => follow(c, O, k ? 1 : -1, N)) : [none(), none()];
    if (S) {
      const all = Float64Array.from(U[0], (v, i) => v + U[1][i]), w = new Float64Array(N), usual = med(all.filter(v => v === v)), R = Math.round(200 / (D.L / N));
      for (let i = 0; i < N; i += 10) { const l = []; for (let k = -R; k <= R; k += 3) { const v = all[(i + k + N) % N]; if (v === v) l.push(v); } const m = l.length > R / 4 ? med(l) : usual; for (let k = i; k < i + 10 && k < N; k++) w[k] = m; }
      if (usual === usual) U = C.map((c, k) => follow(c, O, k ? 1 : -1, N, U[1 - k].map((v, i) => w[i] - v)));
    }
    for (let side = 0; side < 2; side++) {
      const sg = side ? 1 : -1, F = E[side], u = U[side], h = new Uint8Array(N), y = new Float64Array(N);
      for (let i = 0; i < N; i++) { h[i] = u[i] === u[i] ? 1 : 0; y[i] = u[i] + sg * O[i]; }
      // (a gap of up to 30 m in the line is bridged; past that the kerb stands for it, or the asphalt's end where that makes a road of
      // a believable width, and what is left is eased between its neighbours)
      const G = Math.round(15 / (D.L / N)) * 2, near = new Uint8Array(N); let last = -1;
      for (let q = 0; q < 2 * N; q++) if (h[q % N]) { if (last >= 0 && q - last <= G) for (let k = last + 1; k < q; k++) near[k % N] = 1; last = q; }
      const usual = med(Array.from(u).filter(v => v === v)), top = Math.max(9, (usual || 5) + 5);
      for (let i = 0; i < N; i++) if (!h[i] && !near[i]) { const a = F.at[i], v = F.mat[i] < a ? F.mat[i] : a, k = F.kerb[i] && v > a - 1; if (v > -1.2 && v < top && (k || v < top - 2)) { h[i] = k ? 2 : 3; y[i] = v + sg * O[i]; } }
      ease(y, h, N, sg === 1 ? O : O.map(v => -v), usual || 5);
      // (a single station out of line with both its neighbours is a speck of paint, not the line)
      for (let i = 0; i < N; i++) { const a = y[(i - 1 + N) % N], b = y[(i + 1) % N]; if (Math.abs(a - b) < 0.5 && Math.abs(y[i] - (a + b) / 2) > 0.5) y[i] = (a + b) / 2; }
      // (the map's own racing line is on the road, whatever was read: a car on it is never off the track. Where no paint was found
      // the edge lies half a metre beyond it at least, and where some was the line may run over it by no more than a kerb's worth)
      for (let i = 0; i < N; i++) y[i] = Math.max(y[i], (sg === 1 ? own[i] : -own[i]) + (h[i] === 1 ? -0.4 : 0.5));
      e.push(Float32Array.from(y)); how.push(h);
    }
    return keep ? { e, how, S } : { e, how };
  }
  // what no line, kerb or edge was found for: straight between the nearest that were
  function ease(y, h, N, o, usual) {
    let first = -1; for (let i = 0; i < N && first < 0; i++) if (h[i]) first = i;
    if (first < 0) { for (let i = 0; i < N; i++) y[i] = Math.max(usual, o[i] + 1); return; }
    for (let q = first, a = first; q <= first + N; q++) if (h[q % N]) { for (let k = a + 1; k < q; k++) y[k % N] = y[a % N] + (y[q % N] - y[a % N]) * (k - a) / (q - a); a = q; }
  }
  AC.findEdges = findEdges; AC.edgeLine = lineOf; AC.EDGE = 2; // (EDGE: edge.bin's version; a newer one here has the lines found and the track checked again, js/accheck.js)
})(typeof self !== 'undefined' ? self : globalThis);
