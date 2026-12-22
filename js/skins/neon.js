// neon: a race at night, seen from a helicopter. The next event's own circuit is drawn in light over a dark city,
// tilted into the distance, with small flags standing on it; beams of violet and magenta fall across the city.
// Everything one chooses from stands in one strip along the bottom, what is chosen speaks large at the top left.
// (SKINS.md says what a skin is; the parts here: the scene, the drawings, the screens, the HUD.)
(function (G) {
  'use strict';
  const F1 = G.F1, SK = F1.Skin, doc = document;
  if (!SK) return;
  const h = SK.h, icon = SK.icon, esc = SK.esc, U = () => F1.U;
  const FONT = "'Saira', 'Segoe UI', sans-serif";
  const C = { ground: '#0a0712', ink: '#ffffff', go: '#c8ff2e', light: '#ff2f9e', you: '#5b1fc4', loss: '#d81e3c' };
  const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

  // ================= the scene =================
  // A view of the ground from the air: x across, y away, z up, the circuit's half length 1.
  const SP = 0.6, CP = 0.8, PK = 0.27;
  // one number from two, 0 to 1, always the same for the same two
  const hash = (a, b) => { let n = Math.imul(a | 0, 374761393) ^ Math.imul(b | 0, 668265263); n = Math.imul(n ^ (n >>> 13), 1274126177); return ((n ^ (n >>> 16)) >>> 0) / 4294967296; };
  const seedOf = s => { let n = 7; for (const c of String(s)) n = Math.imul(n, 31) + c.charCodeAt(0) | 0; return n; };

  // a circuit made ready for drawing: about 420 points, turned so that it lies across the picture
  const shapes = new WeakMap();
  function shape(tr) {
    let q = shapes.get(tr);
    if (q) return q;
    const n = Math.min(460, tr.N), st = tr.N / n;
    let mx = 0, my = 0;
    for (let i = 0; i < tr.N; i++) { mx += tr.x[i]; my += tr.y[i]; }
    mx /= tr.N; my /= tr.N;
    let xx = 0, yy = 0, xy = 0;
    for (let i = 0; i < tr.N; i++) { const a = tr.x[i] - mx, b = my - tr.y[i]; xx += a * a; yy += b * b; xy += a * b; }
    const yaw = -0.5 * Math.atan2(2 * xy, xx - yy) - 0.2, c = Math.cos(yaw), s = Math.sin(yaw);
    q = { n, x: new Float32Array(n), y: new Float32Array(n), z: new Float32Array(n), nx: new Float32Array(n), ny: new Float32Array(n), go: new Uint8Array(n), at: new Float32Array(n + 1), marks: [], id: seedOf(tr.L) };
    let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9, z0 = 1e9, z1 = -1e9;
    const ix = k => Math.min(tr.N - 1, Math.round(k * st));
    for (let k = 0; k < n; k++) {
      const i = ix(k), a = tr.x[i] - mx, b = my - tr.y[i];
      q.x[k] = a * c - b * s; q.y[k] = a * s + b * c; q.z[k] = tr.z ? tr.z[i] : 0;
      x0 = Math.min(x0, q.x[k]); x1 = Math.max(x1, q.x[k]); y0 = Math.min(y0, q.y[k]); y1 = Math.max(y1, q.y[k]); z0 = Math.min(z0, q.z[k]); z1 = Math.max(z1, q.z[k]);
    }
    const R = Math.max((x1 - x0) / 2, (y1 - y0) / 2.4), ox = (x0 + x1) / 2, oy = (y0 + y1) / 2, ex = z1 - z0 > 4 ? Math.min(5, 0.07 * R / (z1 - z0)) : 0;
    for (let k = 0; k < n; k++) { q.x[k] = (q.x[k] - ox) / R; q.y[k] = (q.y[k] - oy) / R; q.z[k] = ex ? (q.z[k] - z0) * ex / R : 0; }
    q.flat = !ex;
    for (let k = 0; k < n; k++) {
      const a = (k + n - 1) % n, b = (k + 1) % n, dx = q.x[b] - q.x[a], dy = q.y[b] - q.y[a], l = Math.hypot(dx, dy) || 1;
      q.nx[k] = -dy / l; q.ny[k] = dx / l;
      const m = k * tr.L / n;
      for (const z of tr.drs || []) if (z.end >= z.act ? m >= z.act && m <= z.end : m >= z.act || m <= z.end) q.go[k] = 1;
    }
    // the light that runs the lap slows for the corners
    for (let k = 0; k < n; k++) {
      const a = (k + n - 3) % n, b = (k + 3) % n; let t = Math.atan2(q.ny[b], q.nx[b]) - Math.atan2(q.ny[a], q.nx[a]);
      t = Math.abs(Math.atan2(Math.sin(t), Math.cos(t))); q.at[k + 1] = q.at[k] + 1 + Math.min(3, t * 3.2);
    }
    // what stands on it
    const K = m => Math.round(((m % tr.L) + tr.L) % tr.L / tr.L * n) % n, M = q.marks;
    M.push({ k: 0, text: 'START', kind: 'start' });
    (tr.drs || []).forEach((z, i) => M.push({ k: K(z.act), text: tr.drs.length > 1 ? 'OVERTAKE ' + (i + 1) : 'OVERTAKE', kind: 'go' }));
    if (tr.sectors) for (const i of [1, 2]) M.push({ k: K(tr.sectors[i]), text: 'SECTOR ' + (i + 1), kind: 'sec' });
    if (tr.apexes && tr.apexes.length > 2) {
      let f = 0; tr.apexes.forEach((a, i) => { if (Math.abs(a.k) < Math.abs(tr.apexes[f].k)) f = i; });
      M.push({ k: Math.round(tr.apexes[f].i / tr.N * n) % n, text: 'FASTEST CORNER', kind: 'cor' });
    }
    shapes.set(tr, q);
    return q;
  }

  // the camera that puts the circuit into a rectangle of the page
  function camera(q, x, y, w, hh) {
    let a = 1e9, b = -1e9, c = 1e9, d = -1e9;
    for (let k = 0; k < q.n; k++) { const m = 1 / (1 + q.y[k] * CP * PK), sx = q.x[k] * m, sy = -(q.y[k] * SP + q.z[k] * CP) * m; a = Math.min(a, sx); b = Math.max(b, sx); c = Math.min(c, sy); d = Math.max(d, sy); }
    const S = Math.min(w / (b - a), hh / (d - c));
    return { S, cx: x + w / 2 - (a + b) / 2 * S, cy: y + hh / 2 - (c + d) / 2 * S };
  }
  const put = (V, x, y, z, o) => { const m = 1 / (1 + y * CP * PK); o[0] = V.cx + x * V.S * m; o[1] = V.cy - (y * SP + z * CP) * V.S * m; return m; };

  // ---------- the beams ----------
  // Light through a grid of masts: broad bands from the upper right to the lower left, each with one hard side.
  // [where its middle is, half its width, how soft its two sides are, how strong, violet 0 to magenta 1]
  const BEAMS = [[0.62, 0.05, 0.10, 0.03, 0.22, 0.1], [0.98, 0.10, 0.03, 0.16, 0.55, 0.25], [1.36, 0.045, 0.10, 0.025, 0.4, 0.05], [1.62, 0.13, 0.025, 0.20, 1.0, 0.85], [2.02, 0.06, 0.12, 0.03, 0.6, 0.35], [2.30, 0.11, 0.03, 0.14, 0.9, 1.0], [2.66, 0.05, 0.08, 0.03, 0.5, 0.15], [2.95, 0.14, 0.03, 0.2, 0.75, 0.6]];
  const LUT = (() => {
    const n = 1024, a = new Float32Array(n * 2), e = (x, s) => { x = clamp(x / s, 0, 1); return x * x * (3 - 2 * x); };
    for (let i = 0; i < n; i++) { const s = i / n * 3.4; for (const [c, w, l, r, k, m] of BEAMS) { const v = k * e(s - (c - w - l), l) * e(c + w + r - s, r); a[i * 2] += v * (1 - m); a[i * 2 + 1] += v * m; } }
    return a;
  })();
  // (as numbers first, at a third of the size; what is left of the steps between two shades the grain hides)
  const kept = new Map();
  function beams(w, hh, amb, k) {
    const key = [w, hh, amb, k].join(); let b = kept.get(key);
    if (!b) { if (kept.size > 4) kept.clear(); kept.set(key, b = beamsAnew(w, hh, amb, k)); }
    const c = doc.createElement('canvas'); c.width = b.width; c.height = b.height; c.getContext('2d').drawImage(b, 0, 0);
    return c;
  }
  function beamsAnew(w, hh, amb, k) {
    const W = Math.max(2, Math.round(w / 3)), H = Math.max(2, Math.round(hh / 3)), c = doc.createElement('canvas'); c.width = W; c.height = H;
    const g = c.getContext('2d'), im = g.createImageData(W, H), D = im.data;
    for (let y = 0, o = 0; y < H; y++) for (let x = 0; x < W; x++, o += 4) {
      // (measured from the right edge, in heights, so the bands keep their place on any screen)
      const fx = 1.7778 - (W - x) / H, fy = y / H, s = fx * 1.12 + fy * 0.92, i = clamp(Math.floor(s / 3.4 * 1024), 0, 1023) * 2;
      const far = clamp(1.18 - fy * 0.75 - (1.7778 - fx) * 0.36, 0, 1.2) * k, v = LUT[i] * far, m = LUT[i + 1] * far;
      D[o] = (amb + 0.36 * v + 0.86 * m) * 255; D[o + 1] = (amb * 0.86 + 0.13 * v + 0.10 * m) * 255; D[o + 2] = (amb * 1.35 + 0.92 * v + 0.58 * m) * 255; D[o + 3] = 255;
    }
    g.putImageData(im, 0, 0);
    return c;
  }
  let GRAIN = null;
  function grain(g, w, hh, a) {
    if (!GRAIN) {
      GRAIN = doc.createElement('canvas'); GRAIN.width = GRAIN.height = 160;
      const x = GRAIN.getContext('2d'), im = x.createImageData(160, 160);
      for (let i = 0; i < im.data.length; i += 4) { const v = hash(i, 91) < 0.5 ? 0 : 255; im.data[i] = im.data[i + 1] = im.data[i + 2] = v; im.data[i + 3] = 255 * hash(i, 17); }
      x.putImageData(im, 0, 0);
    }
    g.save(); g.globalAlpha = a; g.fillStyle = g.createPattern(GRAIN, 'repeat'); g.fillRect(0, 0, w, hh); g.restore();
  }

  // ---------- the city ----------
  // Blocks between crooked rows of streets, turned against the circuit, the ground round the circuit left free.
  // Painted once in greys, then lit: by the beams, and by the circuit's own floodlights.
  function city(cv, q, V, W, H, o) {
    const w = cv.width, hh = cv.height, k = w / W, g = cv.getContext('2d'), p = [0, 0];
    g.setTransform(1, 0, 0, 1, 0, 0); g.globalAlpha = 1; g.globalCompositeOperation = 'source-over';
    g.fillStyle = '#26232e'; g.fillRect(0, 0, w, hh);
    g.setTransform(k, 0, 0, k, 0, 0);
    const lights = [], cars = [];
    if (q) {
      // how much ground the picture shows
      const back = (sx, sy) => { const e = Math.min((V.cy - sy) / V.S, SP / (CP * PK) * 0.8), y = e / (SP - e * CP * PK); return [(sx - V.cx) / V.S * (1 + y * CP * PK), y]; };
      // The town: a river, a boulevard and what they part, each district with its own direction and its own streets;
      // a park; squares; every fourth street an avenue. The ground round the circuit stays free.
      const id = q.id, rnd = k => hash(id, k), side = rnd(1) > 0.5 ? 1 : -1;
      const corner = [[0, 0], [W, 0], [0, H + 60], [W, H + 60]].map(c => back(c[0], c[1]));
      // the distance to the circuit, on a coarse grid
      const GN = 96, GS = 3.4 / GN, near = new Float32Array(GN * GN).fill(9);
      for (let j = 0; j < GN; j++) for (let i = 0; i < GN; i++) { const x = (i + 0.5) * GS - 1.7, y = (j + 0.5) * GS - 1.7; let d = 9; for (let t = 0; t < q.n; t += 3) { const e = (q.x[t] - x) ** 2 + (q.y[t] - y) ** 2; if (e < d) d = e; } near[j * GN + i] = Math.sqrt(d); }
      const dist = (x, y) => { const i = Math.floor((x + 1.7) / GS), j = Math.floor((y + 1.7) / GS); return i < 0 || j < 0 || i >= GN || j >= GN ? 9 : near[j * GN + i]; };
      const w3 = (x, y, z) => { const o2 = [0, 0]; put(V, x, y, z, o2); return o2; };
      const way = (P, wide, f) => { // a band along points on the ground
        const l = [], r = []; for (let i = 0; i < P.length; i++) { const m = P[Math.max(0, i - 1)], n = P[Math.min(P.length - 1, i + 1)], dx = n[0] - m[0], dy = n[1] - m[1], e = Math.hypot(dx, dy) || 1; l.push(w3(P[i][0] - dy / e * wide, P[i][1] + dx / e * wide, 0)); r.push(w3(P[i][0] + dy / e * wide, P[i][1] - dx / e * wide, 0)); }
        g.fillStyle = f; g.beginPath(); l.concat(r.reverse()).forEach((p, i) => (i ? g.lineTo(p[0], p[1]) : g.moveTo(p[0], p[1]))); g.fill();
      };
      // the river: y of its middle at x, from the lower left to the right, in long bends
      const RW = 0.075, ry0 = -0.62 - 0.14 * rnd(2), rs = 0.34 + 0.16 * rnd(3), rp = rnd(4) * 6.3, riverY = x => ry0 + rs * x + 0.13 * Math.sin(x * 2.3 + rp) + 0.05 * Math.sin(x * 5.1 + rp * 2);
      const river = []; for (let x = -3.4; x <= 3.4; x += 0.06) river.push([x, riverY(x)]);
      const toRiver = (x, y) => (y - riverY(x)) * 0.9;
      way(river, RW + 0.012, '#5d586a'); way(river, RW, '#0c0b11');
      // the boulevard: a straight line across the grid of everything else
      const ba = side * (0.95 + 0.3 * rnd(5)), bx = -side * (0.25 + 0.3 * rnd(6)), bn = [-Math.sin(ba), Math.cos(ba)], toBoul = (x, y) => (x - bx) * bn[0] + (y - 0.1) * bn[1];
      const boul = [[bx - Math.cos(ba) * 3.2, 0.1 - Math.sin(ba) * 3.2], [bx + Math.cos(ba) * 3.2, 0.1 + Math.sin(ba) * 3.2]];
      way(boul, 0.02, '#4a4556');
      for (let e = 0; e < 150; e++) { const t = hash(e, id) * 6.4 - 3.2, o = (e % 2 ? 1 : -1) * 0.007, x = bx + Math.cos(ba) * t + bn[0] * o, y = 0.1 + Math.sin(ba) * t + bn[1] * o; if (dist(x, y) > 0.05) cars.push(w3(x, y, 0)); }
      // lamps along the banks, and their light on the water
      for (let e = 0; e < river.length * 3; e++) { const x = -3.4 + e * 0.02, y = riverY(x); for (const o of [-1, 1]) if (dist(x, y) > 0.05) cars.push(w3(x, y + o * (RW + 0.004) / 0.9, 0)); }
      // the park: trees, two paths, a pond
      const pk = [(rnd(7) - 0.5) * 1.3 - side * 0.35, 0.62 + 0.3 * rnd(8), 0.26 + 0.08 * rnd(9), 0.2 + 0.05 * rnd(10)], inPark = (x, y, m = 0) => ((x - pk[0]) / (pk[2] + m)) ** 2 + ((y - pk[1]) / (pk[3] + m)) ** 2 < 1;
      { g.fillStyle = '#2f3132'; g.beginPath(); for (let t = 0; t < 40; t++) { const p = w3(pk[0] + pk[2] * Math.cos(t * 0.157), pk[1] + pk[3] * Math.sin(t * 0.157), 0); t ? g.lineTo(p[0], p[1]) : g.moveTo(p[0], p[1]); } g.fill(); way([[pk[0] - pk[2], pk[1] - 0.06], [pk[0], pk[1] + 0.05], [pk[0] + pk[2], pk[1] - 0.04]], 0.004, '#6a6577'); way([[pk[0] - 0.05, pk[1] - pk[3]], [pk[0] + 0.04, pk[1]], [pk[0], pk[1] + pk[3]]], 0.004, '#6a6577'); }
      const L = [];
      for (let e = 0; e < 260; e++) { const t = hash(e, 3) * 6.283, r = Math.sqrt(hash(e, 5)), x = pk[0] + pk[2] * r * Math.cos(t), y = pk[1] + pk[3] * r * Math.sin(t); if (dist(x, y) > 0.05 && hash(e, 9) > 0.2) L.push({ tree: 1, x, y, s: hash(e, 7) }); }
      // the districts: [direction, size of a block, how built up]
      const D = [[0.46, 0.19, 1], [0.46 + side * (0.42 + 0.3 * rnd(11)), 0.145, 0.55], [-0.12 + 0.3 * rnd(12), 0.225, 1.5]], where = (x, y) => (toRiver(x, y) < 0 ? 2 : toBoul(x, y) * side > 0 ? 1 : 0);
      D.forEach(([A, cell, up], dn) => {
        const ca = Math.cos(A), sa = Math.sin(A), sd = id + dn * 977;
        let u0 = 1e9, u1 = -1e9, v0 = 1e9, v1 = -1e9;
        for (const [x, y] of corner) { const u = x * ca + y * sa, v = -x * sa + y * ca; u0 = Math.min(u0, u); u1 = Math.max(u1, u); v0 = Math.min(v0, v); v1 = Math.max(v1, v); }
        // (a street every cell, each off its place; every fourth is an avenue, now and then a street is left out)
        const line = (n, r) => (n + 0.42 * (hash(n, r) - 0.5)) * cell, street = n => (((n % 4) + 4) % 4 === 0 ? 0.021 : 0.008);
        const at = (u, v, z) => w3(u * ca - v * sa, u * sa + v * ca, z);
        for (let j = Math.floor(v0 / cell) - 1; j <= v1 / cell + 1; j++) for (let i = Math.floor(u0 / cell) - 1; i <= u1 / cell + 1; i++) {
          const a = line(i, sd) + street(i), b = line(i + 1, sd) - street(i + 1), c = line(j, sd + 5) + street(j), d = line(j + 1, sd + 5) - street(j + 1), r = hash(i * 7 + sd, j * 13);
          if (r < 0.08) continue; // (a square)
          const nx = r > 0.62 ? 3 : r > 0.36 ? 2 : 1, ny = r > 0.78 || r < 0.28 ? 2 : 1;
          for (let m = 0; m < nx; m++) for (let e = 0; e < ny; e++) {
            const s = hash(i * 31 + m, j * 17 + e + sd); if (s < 0.07) continue;
            const g0 = 0.005, a1 = a + (b - a) * m / nx + (m ? g0 : 0), b1 = a + (b - a) * (m + 1) / nx - (m < nx - 1 ? g0 : 0), c1 = c + (d - c) * e / ny + (e ? g0 : 0) + (s > 0.8 ? 0.018 : 0), d1 = c + (d - c) * (e + 1) / ny - (e < ny - 1 ? g0 : 0) - (s < 0.24 ? 0.02 : 0);
            const mu = (a1 + b1) / 2, mv = (c1 + d1) / 2, x = mu * ca - mv * sa, y = mu * sa + mv * ca, rad = Math.hypot(b1 - a1, d1 - c1) / 2;
            if (where(x, y) !== dn || Math.abs(toRiver(x, y)) < RW + 0.02 + rad * 0.8 || Math.abs(toBoul(x, y)) < 0.024 + rad * 0.75 || inPark(x, y, rad * 0.7)) continue;
            const F = dist(x, y); if (F < rad + 0.035) continue;
            const tall = clamp((F - 0.26) * 1.1, 0, 1), z = 0.01 + 0.034 * s * s * up + tall * up * 0.16 * Math.max(0, hash(i, j + sd) - 0.7) / 0.3 * (0.4 + s * 0.6);
            L.push({ at, a: a1, b: b1, c: c1, d: d1, z, y, s });
          }
        }
        // the avenues' own lights
        g.strokeStyle = '#4a4556'; g.lineWidth = 1.4;
        for (const [lo, hi, lo2, hi2, r, turn] of [[u0, u1, v0, v1, sd, false], [v0, v1, u0, u1, sd + 5, true]]) for (let n = Math.floor(lo / cell / 4) * 4; n <= hi / cell + 1; n += 4) {
          const t = line(n, r); let on = false;
          for (let f = lo2; f <= hi2; f += 0.03) { const x = turn ? f * ca - t * sa : t * ca - f * sa, y = turn ? f * sa + t * ca : t * sa + f * ca, ok = where(x, y) === dn && !inPark(x, y) && dist(x, y) > 0.03 && Math.abs(toRiver(x, y)) > RW; if (ok) { const p = w3(x, y, 0); if (on) { g.lineTo(p[0], p[1]); } else { g.beginPath(); g.moveTo(p[0], p[1]); } if (hash(f * 1e3 | 0, n + r) > 0.5) cars.push(w3(x + 0.004, y, 0)); } if (on && (!ok || f + 0.03 > hi2)) g.stroke(); on = ok; }
        }
      });
      L.sort((m, n) => n.y - m.y);
      const quad = (m, n, r, s, f) => { g.fillStyle = f; g.beginPath(); g.moveTo(m[0], m[1]); g.lineTo(n[0], n[1]); g.lineTo(r[0], r[1]); g.lineTo(s[0], s[1]); g.fill(); };
      for (const B of L) {
        if (B.tree) { const p = w3(B.x, B.y, 0.012), r = (0.007 + 0.006 * B.s) * V.S / (1 + B.y * CP * PK); if (p[0] < -9 || p[0] > W + 9 || p[1] > H) continue; g.fillStyle = '#232626'; g.beginPath(); g.arc(p[0], p[1] + r * 0.5, r, 0, 7); g.fill(); const v = 62 + 40 * B.s | 0; g.fillStyle = `rgb(${v},${v + 6},${v + 4})`; g.beginPath(); g.arc(p[0] - r * 0.15, p[1] - r * 0.2, r * 0.85, 0, 7); g.fill(); continue; }
        const at = B.at, e = at(B.a, B.c, 0), f = at(B.b, B.c, 0), l = at(B.a, B.d, 0), E = at(B.a, B.c, B.z), F = at(B.b, B.c, B.z), J = at(B.b, B.d, B.z), Q = at(B.a, B.d, B.z);
        if (f[0] < -20 || l[0] > W + 20 || E[1] > H + 40 || J[1] < -60) continue;
        const v = 92 + 44 * B.s | 0;
        // (seen from the front: the two sides that face the camera, and the roof)
        quad(e, f, F, E, `rgb(${v * 0.62 | 0},${v * 0.6 | 0},${v * 0.68 | 0})`);
        quad(l, e, E, Q, `rgb(${v * 0.36 | 0},${v * 0.35 | 0},${v * 0.42 | 0})`);
        quad(E, F, J, Q, `rgb(${v},${v - 3},${v + 8})`);
        // windows, where a side is large enough to have any
        const fh = e[1] - E[1], fw = Math.hypot(f[0] - e[0], f[1] - e[1]);
        if (fh > 7) {
          const rows = Math.min(16, fh / 4.6 | 0), cols = Math.min(18, fw / 5.2 | 0);
          for (let r = 0; r < rows; r++) for (let n = 0; n < cols; n++) if (hash(r * 57 + (B.s * 1e4 | 0), n * 11) > 0.72) { const t = (n + 0.6) / cols, z = (r + 0.55) / rows; lights.push(e[0] + (f[0] - e[0]) * t, e[1] + (f[1] - e[1]) * t - fh * z, hash(n, r + (B.s * 999 | 0))); }
        }
      }
    }
    // the light: the beams, and what the floodlights throw off the circuit
    const lit = beams(w, hh, o.amb == null ? 0.07 : o.amb, o.beam == null ? 0.78 : o.beam), lg = lit.getContext('2d');
    if (q) {
      const kk = lit.width / W; lg.setTransform(kk, 0, 0, kk, 0, 0); lg.globalCompositeOperation = 'lighter'; lg.lineJoin = 'round';
      const path = new Path2D(); for (let t = 0; t <= q.n; t++) { put(V, q.x[t % q.n], q.y[t % q.n], q.z[t % q.n], p); t ? path.lineTo(p[0], p[1]) : path.moveTo(p[0], p[1]); }
      for (let r = 1; r <= 9; r++) { lg.strokeStyle = 'rgba(255,60,170,.034)'; lg.lineWidth = V.S * 0.045 * r; lg.stroke(path); }
    }
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.imageSmoothingQuality = 'high';
    if (q) {
      g.globalCompositeOperation = 'multiply'; g.drawImage(lit, 0, 0, w, hh);
      g.globalCompositeOperation = 'lighter'; g.globalAlpha = 0.34; g.drawImage(lit, 0, 0, w, hh);
      g.setTransform(k, 0, 0, k, 0, 0); g.globalAlpha = 1;
      for (let i = 0; i < lights.length; i += 3) { const s = lights[i + 2]; g.fillStyle = s > 0.8 ? 'rgba(255,214,236,.36)' : 'rgba(190,170,255,.2)'; g.fillRect(lights[i], lights[i + 1], 1.7, 1.5); }
      for (let i = 0; i < cars.length; i++) { g.fillStyle = i % 3 ? 'rgba(255,90,170,.34)' : 'rgba(240,230,255,.42)'; g.fillRect(cars[i][0], cars[i][1], 2, 1.4); }
      g.setTransform(1, 0, 0, 1, 0, 0);
    } else { g.globalCompositeOperation = 'source-over'; g.drawImage(lit, 0, 0, w, hh); }
    // haze toward the far end, night toward the words and the strip
    g.globalCompositeOperation = 'source-over';
    const fall = (x0, y0, x1, y1, st) => { const f = g.createLinearGradient(x0 * w, y0 * hh, x1 * w, y1 * hh); for (const [t, a] of st) f.addColorStop(t, `rgba(10,7,18,${a})`); g.fillStyle = f; g.fillRect(0, 0, w, hh); };
    for (const f of o.falls || []) fall(...f);
    grain(g, w, hh, 0.028);
  }

  // ---------- the wall behind a car ----------
  // The same beams on a dark hall's wall and, fainter, on its floor; the team's mark is what they light brightest.
  // (cx, cy, size: the mark, in shares of the picture's height; the floor begins at `low`)
  function wall(g, w, hh, team, o = {}) {
    const b = beams(w, hh, 0.045, 0.62), low = Math.round(hh * (o.low || 0.6)), cx = (o.cx || 0.66) * w, cy = (o.cy || 0.31) * hh, s = (o.size || 0.5) * hh / 48;
    g.save(); g.setTransform(1, 0, 0, 1, 0, 0); g.imageSmoothingQuality = 'high'; g.globalCompositeOperation = 'source-over'; g.globalAlpha = 1;
    g.fillStyle = C.ground; g.fillRect(0, 0, w, hh);
    g.save(); g.beginPath(); g.rect(0, 0, w, low); g.clip(); g.globalAlpha = 0.72; g.drawImage(b, 0, 0, w, hh);
    if (team && TM[team.id]) {
      // the team's mark, painted on the wall in its own colour: seen where the light falls on it
      const m = doc.createElement('canvas'); m.width = Math.round(w / 2); m.height = Math.round(hh / 2);
      const x = m.getContext('2d'); x.drawImage(b, 0, 0, m.width, m.height); x.globalCompositeOperation = 'saturation'; x.fillStyle = '#808080'; x.fillRect(0, 0, m.width, m.height);
      x.globalCompositeOperation = 'lighter'; for (let k = 0; k < 2; k++) x.drawImage(m, 0, 0); x.fillStyle = '#1e1e1e'; x.fillRect(0, 0, m.width, m.height);
      x.globalCompositeOperation = 'multiply'; x.fillStyle = onDark(team); x.fillRect(0, 0, m.width, m.height);
      g.save(); g.translate(cx, cy); g.scale(s, s); g.translate(-24, -24); const p = new Path2D(); for (const e of TM[team.id].match(/ d="[^"]+"/g)) p.addPath(new Path2D(e.slice(4, -1)));
      g.clip(p, 'evenodd'); g.setTransform(1, 0, 0, 1, 0, 0); g.globalAlpha = 1; g.drawImage(m, 0, 0, w, hh); g.restore();
    }
    g.restore();
    // the floor: the wall again, upside down and pressed flat, with the light running out toward us
    g.save(); g.beginPath(); g.rect(0, low, w, hh - low); g.clip(); g.globalAlpha = 0.4; g.translate(0, low * 1.55); g.scale(1, -0.55); g.drawImage(b, 0, 0, w, hh); g.restore();
    const f = g.createLinearGradient(0, low, 0, hh); f.addColorStop(0, 'rgba(10,7,18,.35)'); f.addColorStop(0.75, 'rgba(10,7,18,.9)'); f.addColorStop(1, 'rgba(10,7,18,.97)'); g.fillStyle = f; g.fillRect(0, low, w, hh - low);
    const l = g.createLinearGradient(0, 0, w * 0.46, 0); l.addColorStop(0, 'rgba(10,7,18,.9)'); l.addColorStop(0.55, 'rgba(10,7,18,.66)'); l.addColorStop(1, 'rgba(10,7,18,0)'); g.fillStyle = l; g.fillRect(0, 0, w, hh);
    grain(g, w, hh, 0.022); g.restore();
  }

  // ---------- the line ----------
  // Its body is the road itself, a band as wide as it looks from up here: white, yellow-green where one may
  // overtake, with a halo in a few wider and fainter bands (never a blur)
  const XY = new Float32Array(4096), px = [0, 0];
  function band(g, q, V, a, b, wide) {
    // from point a to point b (fractions of a point allowed at the end), both sides of the road, one shape
    const n = q.n, m = Math.ceil(b - a); let c = 0;
    for (let i = 0; i <= m; i++) {
      const t = Math.min(b, a + i), k = Math.floor(t) % n, k2 = (k + 1) % n, f = t - Math.floor(t);
      const s = put(V, q.x[k] + (q.x[k2] - q.x[k]) * f, q.y[k] + (q.y[k2] - q.y[k]) * f, q.z[k] + (q.z[k2] - q.z[k]) * f, px);
      // (the road's own normal seen from the camera, so the band is thinner where it runs into the distance)
      const ux = q.nx[k], uy = -q.ny[k] * SP, r = wide * s * 0.5 / Math.max(0.62, Math.hypot(ux, uy));
      XY[c++] = px[0] + ux * r; XY[c++] = px[1] + uy * r; XY[c++] = px[0] - ux * r; XY[c++] = px[1] - uy * r;
    }
    g.beginPath(); g.moveTo(XY[0], XY[1]);
    for (let i = 4; i < c; i += 4) g.lineTo(XY[i], XY[i + 1]);
    for (let i = c - 4; i >= 0; i -= 4) g.lineTo(XY[i + 2], XY[i + 3]);
    g.closePath(); g.fill();
  }
  function line(g, q, V, to, o) {
    const e = to * q.n, w = o.w || 5;
    if (e <= 0.01) return;
    // the pillars and the shade under it where it climbs
    if (!q.flat && o.post !== false) { g.fillStyle = 'rgba(255,47,158,.16)'; const b = [0, 0]; for (let k = 0; k < e; k += 6) if (q.z[k] > 0.012) { put(V, q.x[k], q.y[k], q.z[k], px); put(V, q.x[k], q.y[k], 0, b); g.fillRect(px[0] - 0.5, px[1], 1, b[1] - px[1]); } }
    // (runs of one colour)
    const runs = []; let s = 0;
    for (let k = 1; k <= q.n; k++) if (k === q.n || q.go[k] !== q.go[s]) { runs.push([s, k, q.go[s]]); s = k; }
    if (!o.bare) for (const [m, al] of [[8.5, 0.05], [5.4, 0.08], [3.2, 0.16], [1.9, 0.42]]) for (const [a, b, go] of runs) { if (a >= e) break; g.fillStyle = go ? `rgba(150,255,30,${al * 0.7})` : `rgba(255,40,158,${al})`; band(g, q, V, a, Math.min(b, e), w * m); }
    for (const [a, b, go] of runs) { if (a >= e) break; g.fillStyle = go ? C.go : '#fff'; band(g, q, V, a, Math.min(b, e), w); }
  }

  // ---------- the flags on it ----------
  function flags(g, q, V, rem, o) {
    const placed = [], P = [0, 0], fs = Math.max(11.5, 0.8125 * rem), ph = fs * 1.75, box = o.box;
    g.textBaseline = 'middle'; g.textAlign = 'left'; g.lineWidth = 1.5;
    try { g.fontStretch = 'normal'; g.letterSpacing = '0px'; } catch (e) { /* an older canvas */ }
    const L = q.marks.map(m => { const s = put(V, q.x[m.k], q.y[m.k], q.z[m.k], P); return { m, x: P[0], y: P[1], s }; }).sort((a, b) => a.y - b.y);
    for (const f of L) {
      const go = f.m.kind === 'go', start = f.m.kind === 'start', r = V.S * 0.026 * f.s;
      // where it stands: a ring on the ground
      g.strokeStyle = go ? C.go : '#fff'; g.beginPath(); g.ellipse(f.x, f.y, r, r * SP, 0, 0, 7); g.stroke();
      g.font = `600 ${fs}px ${FONT}`;
      const tw = g.measureText(f.m.text).width + (start ? ph * 0.86 : 0), w = tw + fs * 1.3;
      // the shortest pole on which its cloth hits no other's; to the left where the right has no room
      let best = null;
      for (const up of [2.6, 4.4, 6.2, 8, 9.8]) for (const side of [1, -1]) {
        const y = f.y - up * fs * 1.12, x = side > 0 ? f.x : f.x - w, bad = placed.some(z => x < z[0] + z[2] + 6 && x + w + 6 > z[0] && y < z[1] + z[3] + 5 && y + ph + 5 > z[1]) || x + w > box[2] || x < box[0] || y < box[1];
        if (!bad) { best = { x, y, side }; break; }
        if (best) break;
      }
      if (!best) best = { x: Math.min(f.x, box[2] - w), y: Math.max(box[1], f.y - 3 * fs), side: 1 };
      let { x, y } = best;
      placed.push([x, y, w, ph]); placed.push([f.x - 3, y, 6, f.y - y]);
      g.beginPath(); g.moveTo(f.x, f.y); g.lineTo(f.x, y); g.strokeStyle = go ? C.go : 'rgba(255,255,255,.85)'; g.stroke();
      const cut = ph * 0.34; g.beginPath();
      if (best.side > 0) { g.moveTo(x, y); g.lineTo(x + w, y); g.lineTo(x + w, y + ph - cut); g.lineTo(x + w - cut, y + ph); g.lineTo(x, y + ph); } else { g.moveTo(x, y); g.lineTo(x + w, y); g.lineTo(x + w, y + ph); g.lineTo(x + cut, y + ph); g.lineTo(x, y + ph - cut); }
      g.closePath(); g.fillStyle = go ? C.go : 'rgba(10,7,18,.92)'; g.fill();
      let tx = x + fs * 0.65;
      if (start) { const u = ph * 0.2; for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) { g.fillStyle = (i + j) % 2 ? 'rgba(255,255,255,.18)' : '#fff'; g.fillRect(tx + i * u, y + ph * 0.2 + j * u, u, u); } tx += ph * 0.86; }
      g.fillStyle = go ? C.ground : '#fff'; g.fillText(f.m.text, tx, y + ph * 0.54);
    }
  }

  // ---------- the stage: #skinbg ----------
  // Two city canvases (one shown, one being painted), the line, the flags, and the light that runs the lap.
  // A city is painted once per circuit and view; the line once per circuit and screen, drawing itself in 350 ms.
  // After that nothing is painted: the running light is a small element that is only moved.
  const compact = () => doc.body.classList.contains('compact');
  const OWN = {}; // (saved circuits, known by their outline)
  const peek = id => { if (OWN[id]) return OWN[id]; try { return (F1.Premade && F1.Premade[id]) || F1.Race.getTrack(id); } catch (e) { return null; } };
  const NIGHT = [[0, 0, 0, 0.42, [[0, 0.8], [1, 0]]], [0, 0, 0.52, 0, [[0, 0.93], [0.55, 0.7], [1, 0]]], [0, 1, 0, 0.6, [[0, 0.95], [0.5, 0.72], [1, 0]]]];
  const VIEWS = {
    // box: where the circuit lies, in shares of the page; night: how far the picture steps back behind rows
    title: { box: [0.46, 0.2, 0.49, 0.58], falls: [[0, 0, 0.5, 0, [[0, 0.86], [0.5, 0.5], [1, 0]]], [0, 1, 0, 0.72, [[0, 0.92], [1, 0]]]], amb: 0.1, beam: 1, id: 't' },
    hero: { box: [0.415, 0.15, 0.545, 0.5], falls: NIGHT, amb: 0.085, beam: 0.8, id: 'h' },
    load: { box: [0.42, 0.12, 0.53, 0.62], falls: NIGHT, amb: 0.085, beam: 0.8, id: 'l' },
    // behind rows and tables: the whole town, its circuit unlit, the light at the left and night where the words are
    far: { box: [0.12, 0.2, 0.76, 0.62], falls: [[0.28, 0, 0.46, 0, [[0, 0], [1, 0.86]]], [0, 0, 0, 0.4, [[0, 0.6], [1, 0.12]]], [0, 1, 0, 0.62, [[0, 0.9], [0.6, 0.55], [1, 0]]]], amb: 0.12, beam: 0.95, id: 'f' },
    // the same behind the steering wheel, which stands in the light
    open: { box: [0.12, 0.2, 0.76, 0.62], falls: [[0, 0, 0.5, 0, [[0, 0.9], [0.6, 0.6], [1, 0.25]]], [0, 1, 0, 0.6, [[0, 0.92], [0.5, 0.6], [1, 0]]]], amb: 0.1, beam: 0.85, id: 'o' },
    // a phone: upright the circuit has the top of the page, on its side the right half
    tall: { box: [0.08, 0.1, 0.84, 0.25], falls: [[0, 0.52, 0, 0.26, [[0, 0.94], [1, 0]]], [0, 0, 0, 0.1, [[0, 0.8], [1, 0]]]], amb: 0.085, beam: 0.8, id: 'p' },
    wide: { box: [0.5, 0.14, 0.46, 0.5], falls: NIGHT, amb: 0.085, beam: 0.8, id: 'w' },
  };
  const FAR = new Set(['profile', 'settings', 'gfxadv', 'controls', 'keys', 'wheel', 'wheelmap', 'wheelcal', 'setup', 'carsetup', 'results', 'standings', 'quali']);
  const B = { host: null, has: ['', ''], c: [], top: 0, line: null, flag: null, dot: null, night: null, W: 0, H: 0, id: null, q: null, V: null, view: null, key: '', to: 0, goal: 1, raf: 0, bake: 0, run: 0, kind: null, screen: null, stop: null };

  // the circuit the player is on the way to: the one chosen, else the last raced, else today's
  function nextTrack() {
    const G2 = F1.Game, f = G2.flow || {};
    if (f.track && F1.Tracks.byId(f.track)) return f.track;
    const l = G2.lastRun && G2.lastRun(); if (l && !/^gen/.test(l.track)) return l.track;
    const d = G2.daily && G2.daily(); return d ? d.track : F1.Tracks.DEFS[0].id;
  }
  const viewOf = () => {
    if (compact()) return innerWidth > innerHeight ? VIEWS.wide : VIEWS.tall;
    if (B.kind !== 'load' && (B.away || FAR.has(B.screen))) return B.screen === 'wheelcal' || (B.screen === 'wheel' && !hands()) ? VIEWS.open : VIEWS.far;
    return B.kind === 'load' ? VIEWS.load : B.screen === 'title' || !B.screen ? VIEWS.title : VIEWS.hero;
  };
  function sizeStage() {
    B.W = innerWidth; B.H = innerHeight;
    const d = Math.min(2, G.devicePixelRatio || 1), k = Math.min(d, 2560 / B.W);
    for (const c of [B.line, B.flag]) { c.width = Math.round(B.W * k); c.height = Math.round(B.H * k); }
    const m = Math.min(d, 1920 / B.W); for (const c of B.c) { c.width = Math.round(B.W * m); c.height = Math.round(B.H * m); }
    B.k = k; B.key = ''; B.has = ['', ''];
  }
  function paintCity(now) {
    clearTimeout(B.bake);
    const f = () => {
      if (!B.host || !B.view) return;
      const n = 1 - B.top, c = B.c[n]; if (B.has[B.top] === B.key) return;
      // (the other canvas still holds the picture one came from: going back costs nothing)
      if (B.has[n] !== B.key) { city(c, B.q, B.V, B.W, B.H, B.view); B.has[n] = B.key; }
      c.classList.add('on'); B.c[B.top].classList.remove('on'); B.top = n;
    };
    if (now) f(); else B.bake = setTimeout(f, 230);
  }
  // the circuit `id` in the view of this screen; anew: the line draws itself again
  function stage(id, anew) {
    if (!B.host || !B.kind) return;
    if (B.W !== innerWidth || B.H !== innerHeight) sizeStage();
    id = id || B.id || nextTrack();
    const v = viewOf(), key = id + v.id;
    if (key !== B.key) {
      const tr = peek(id), other = B.key === '' || v !== B.view; if (!tr) return;
      B.key = key; B.id = id; B.view = v; B.q = shape(tr);
      const b = v.box; B.V = camera(B.q, b[0] * B.W, b[1] * B.H, b[2] * B.W, b[3] * B.H);
      paintCity(other);
      const g = B.flag.getContext('2d'); g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, B.flag.width, B.flag.height); g.setTransform(B.k, 0, 0, B.k, 0, 0);
      const rem = parseFloat(getComputedStyle(doc.documentElement).fontSize);
      if (v !== VIEWS.tall && v !== VIEWS.wide && v !== VIEWS.far && v !== VIEWS.open) flags(g, B.q, B.V, rem, { box: [B.W * (b[0] - 0.03), 6.25 * rem, B.W * 0.985, B.H] });
      anew = true;
    }
    if (anew) draw();
  }
  // behind a car (team and driver select): the wall with the team's mark in the beams, and no circuit
  function hall(t) {
    if (!B.host || B.kind !== 'menu') return;
    if (B.W !== innerWidth || B.H !== innerHeight) sizeStage();
    B.host.dataset.plain = ''; B.key = 'hall' + t.id; clearTimeout(B.bake); cancelAnimationFrame(B.raf); B.raf = 0;
    const n = 1 - B.top, c = B.c[n], small = compact(); B.has[n] = ''; const up = small && B.H > B.W;
    wall(c.getContext('2d'), c.width, c.height, t, up ? { low: 0.36, cx: 0.62, cy: 0.2, size: 0.26 } : small ? { low: 0.62, cx: 0.7, cy: 0.33, size: 0.5 } : {});
    c.classList.add('on'); B.c[B.top].classList.remove('on'); B.top = n;
  }
  function draw() {
    if (B.kind === 'load') { B.to = 0; cancelAnimationFrame(B.raf); B.raf = 0; toward(); return; }
    cancelAnimationFrame(B.raf); B.raf = 0;
    if (SK.still()) { B.to = 1; paint(); return; }
    let t0 = 0; B.host.classList.remove('drawn');
    const f = now => {
      if (!t0) t0 = now;
      const u = Math.min(1, (now - t0) / 350); B.to = 1 - (1 - u) ** 2.2; paint();
      B.raf = u < 1 && B.host ? requestAnimationFrame(f) : 0;
    };
    B.to = 0; paint(); B.raf = requestAnimationFrame(f);
  }
  // loading: the lap is the progress
  function toward() {
    if (B.raf || !B.host || B.kind !== 'load') return;
    let last = 0;
    const f = now => {
      if (!B.host || B.kind !== 'load') { B.raf = 0; return; }
      if (now - last > 30) { last = now; const d = B.goal - B.to; if (Math.abs(d) > 0.0005) { B.to = SK.still() ? B.goal : B.to + Math.max(Math.min(d, 0.004), d * 0.16); paint(); } else if (B.goal >= 1) { B.to = 1; paint(); B.raf = 0; return; } }
      B.raf = requestAnimationFrame(f);
    };
    paint(); B.raf = requestAnimationFrame(f);
  }
  function paint() {
    const g = B.line.getContext('2d'); g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, B.line.width, B.line.height);
    if (!B.q) return;
    g.setTransform(B.k, 0, 0, B.k, 0, 0);
    const load = B.kind === 'load', w = clamp(B.V.S * 0.0105, 2.6, 7.5) * (load ? 1.35 : 1);
    if (load) { g.fillStyle = 'rgba(10,7,18,.7)'; band(g, B.q, B.V, 0, B.q.n, w * 2.2); g.fillStyle = 'rgba(255,255,255,.34)'; band(g, B.q, B.V, 0, B.q.n, w * 0.8); }
    line(g, B.q, B.V, B.to, { w });
    // (the pen, while it draws)
    if (B.to < 1 && B.to > 0) { const e = B.to * B.q.n, k = Math.floor(e) % B.q.n; put(B.V, B.q.x[k], B.q.y[k], B.q.z[k], px); g.fillStyle = 'rgba(255,255,255,.28)'; g.beginPath(); g.arc(px[0], px[1], w * 2.2, 0, 7); g.fill(); g.fillStyle = '#fff'; g.beginPath(); g.arc(px[0], px[1], w * 1.05, 0, 7); g.fill(); }
    B.host.classList.toggle('drawn', B.to >= 1 || B.kind === 'load');
  }
  // the light on its lap
  function lap(dt) {
    const q = B.q; if (!q || B.to < 1) return;
    B.run = (B.run + dt * q.at[q.n] / 26) % q.at[q.n];
    let a = 0, b = q.n; while (a < b) { const m = (a + b) >> 1; if (q.at[m] <= B.run) a = m + 1; else b = m; }
    const k = (a - 1 + q.n) % q.n, k2 = (k + 1) % q.n, f = (B.run - q.at[k]) / (q.at[k + 1] - q.at[k] || 1);
    const s = put(B.V, q.x[k] + (q.x[k2] - q.x[k]) * f, q.y[k] + (q.y[k2] - q.y[k]) * f, q.z[k], px);
    B.dot.style.transform = `translate(${px[0].toFixed(1)}px,${px[1].toFixed(1)}px) scale(${s.toFixed(2)})`;
  }
  const bg = {
    mount(el) {
      B.host = el; B.kind = null; B.key = ''; B.view = null; B.q = null;
      const cv = c => { const e = h('canvas', c); el.appendChild(e); return e; };
      B.c = [cv('nc'), cv('nc')]; B.top = 0; B.night = h('i', 'nn'); el.appendChild(B.night); B.line = cv('nl'); B.flag = cv('nf'); B.dot = h('i', 'nd'); el.appendChild(B.dot);
      B.stop = SK.loop(lap, 30, () => B.kind && B.host && B.host.dataset.far == null);
      sizeStage();
      G.addEventListener('resize', bg.size);
    },
    unmount() { cancelAnimationFrame(B.raf); clearTimeout(B.bake); B.raf = 0; G.removeEventListener('resize', bg.size); if (B.stop) B.stop(); B.host = null; B.c = []; B.q = null; },
    size() { clearTimeout(B.rs); B.rs = setTimeout(() => { if (B.host && B.kind) { sizeStage(); if (B.host.dataset.plain != null) { const f = F1.Game.flow || {}; hall(F1.Data.TEAMS[f.teamFocus != null && B.screen === 'team' ? f.teamFocus : f.team || 0]); } else stage(B.id); } }, 160); },
    screen(name) {
      const was = B.screen; B.screen = name;
      if (!B.host) return;
      const f = FAR.has(name), car = name === 'team' || name === 'driver';
      // (a screen that wants the town darker says so after this; the generator, as soon as it is at work)
      B.away = false; if (name !== 'gen') night(0);
      if (!car) delete B.host.dataset.plain; if (f) B.host.dataset.far = ''; else delete B.host.dataset.far;
      if (B.kind === 'menu' && was !== name && !car) stage(B.next || null, true);
      B.next = null;
    },
    set(kind) { const was = B.kind; B.kind = kind; if (kind === was) return; if (kind === 'show') { cancelAnimationFrame(B.raf); B.raf = 0; return; } if (kind === 'load') { B.goal = 0; B.to = 0; night(0); } if (kind && !(kind === 'menu' && B.host && B.host.dataset.plain != null)) stage(kind === 'load' ? null : B.next || B.id, true); else { cancelAnimationFrame(B.raf); B.raf = 0; } },
    progress(p) { B.goal = p; toward(); },
  };
  // a screen says which circuit it is about
  const show = id => { if (!id) return; if (!B.host || !B.kind) { B.id = id; B.next = id; return; } if (id !== B.id) stage(id, true); };

  // ================= drawings =================
  // The name, drawn for this skin: one stroke, corners cut at 45 degrees as the tiles are, the E three lines of air.
  const LET = {
    S: [96, 'M96 11H28L11 28V34L27 50H69L85 66V72L68 89H0'], L: [90, 'M11 0V72L28 89H90'], I: [22, 'M11 0V100'], P: [96, 'M11 100V11H68L85 28V44L68 61H22'],
    T: [98, 'M0 11H98M49 22V100'], R: [98, 'M11 100V11H68L85 28V42L68 59H22M55 59L83 100'], E: [90, 'M0 11H90M0 50H78M0 89H90'], A: [100, 'M11 100V28L28 11H72L89 28V100M22 65H78'], M: [126, 'M11 100V28L28 11H98L115 28V100M63 22V100'],
  };
  const word = (s, x, y) => { let o = ''; for (const c of s) { const [w, d] = LET[c]; o += `<path transform="translate(${x} ${y})" d="${d}"/>`; x += w + (c === 'T' || c === 'L' ? 10 : 15); } return [o, x - 15]; };
  function mark(two) {
    const [a, wa] = word('SLIP', 0, 0), [b, wb] = two ? word('STREAM', 0, 124) : word('STREAM', wa + 15, 0), W = Math.max(wa, wb), H = two ? 224 : 100, k = 0.2126;
    return `<svg class="nx-mark" viewBox="0 0 ${Math.ceil(W + H * k)} ${H}" role="img" aria-label="Slipstream"><g transform="matrix(1 0 ${-k} 1 ${H * k} 0)" fill="none" stroke="currentColor" stroke-width="22" stroke-miterlimit="8">${a}${b}</g></svg>`;
  }

  // icons: 24 square, one line of 1.75, square ends and mitred corners (css); what the game's own set has none for
  const IC = {
    career: '<path d="M2.5 20.5H8v-5h5.5v-5H19V5h2.5"/>', champ: '<path d="M7 3.5h10v7l-3 4h-4l-3-4zM7 5.5H3.5V9L7 11.5M17 5.5h3.5V9L17 11.5M12 14.5v4.5M7.5 20.5h9"/>',
    quick: '<path d="M2 7.5h20v9H2zM7 16.5v4M17 16.5v4"/><g class="fl"><circle cx="5.6" cy="12" r="1.5"/><circle cx="9.9" cy="12" r="1.5"/><circle cx="14.1" cy="12" r="1.5"/><circle cx="18.4" cy="12" r="1.5"/></g>',
    weekend: '<path d="M3.5 5.5h17v15h-17zM3.5 10h17M8 2.8v5M16 2.8v5M7 13.7h3M7 17h3M14 13.7h3M14 17h3"/>', tt: '<circle cx="12" cy="13.5" r="7.5"/><path d="M12 9.5v4l3 2M9.5 2.6h5M12 2.6V6M18.3 5.5l1.9 1.9"/>',
    spectate: '<path d="M2.5 8.5h12v9h-12zM14.5 11.5l7-3.5v10l-7-3.5M5.5 8.5v-4h6v4"/>', daily: '<path d="M3.5 5.5h17v15h-17zM3.5 10h17M8 2.8v5M16 2.8v5"/><path class="fl" d="M10 13h4v4h-4z"/>',
    last: '<path d="M19.5 12.5A7.5 7.5 0 1 1 17 6.9L19.5 9M19.5 3.5V9H14"/>', gen: '<path d="M12.5 19.5H6.5L3 16v-5l3.5-3.5H12L15.5 4H18l3 3v4M18.5 14.5v7M15 18h7"/>', profile: '<path d="M3.5 16.5V13a8.5 8.5 0 0 1 17 0v6h-11zM20.5 11.5h-8.3l-1.7 3.5h10"/>',
    sound: '<path d="M3.5 9.5H8L13 5v14l-5-4.5H3.5zM16.5 9v6M20 6.5v11"/>', graphics: '<path d="M2.5 4h19v12.5h-19zM8 20.5h8M12 16.5v4M6 13l4-4.5 3 3 2-2 3 3.5"/>', display: '<path d="M3 17.5a9.300 9.300 0 0 1 18 0M12 17.500l4.500-6"/><path d="M3 20.500h18"/>',
    aids: '<path d="M5.500 21.500V12l6-6h8M15.500 2l4 4-4 4"/><path d="M12 21.500V16M18 21.500V13"/>', controls: '<path d="M4.500 6h15l2.500 6-2.500 6.500H15L13.500 15h-3L9 18.500H4.500L2 12z"/><path d="M8.500 8.800h7V12h-7z"/>', wheel: '<path d="M4.500 6h15l2.500 6-2.500 6.500H15L13.500 15h-3L9 18.500H4.500L2 12z"/><path d="M8.500 8.800h7V12h-7z"/>',
    fresh: '<path d="M12 4v16M4 12h16"/>', car: '<path d="M1.500 8.500v4.500M1.500 8.500h3.500M3.500 13l4.500-3.500 2.500 1.500M10.500 12.500q1.500-2.500 4-.5l4.500 1M9 16h7M20.500 16.500h2.500"/><circle cx="6" cy="15.500" r="2.500"/><circle cx="18.500" cy="15.500" r="2.500"/>', assist: '<path d="M12 2.500l8 3v6.500c0 4.500-3 7.700-8 9.500-5-1.800-8-5-8-9.500V5.500z"/><path d="M8.500 12l2.500 2.500 4.500-5"/>',
    tyre: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="4"/>', wing: '<path d="M2.500 7h19M2.500 11.500h19M4.500 7v10M19.500 7v10M12 11.500V20"/>', diff: '<path d="M3 12h5M16 12h5M12 8V3M8 8h8v8H8zM5 9v6M19 9v6"/>', geo: '<path d="M4 20.500L20 4.500M4 20.500h16.500M10 20.500a7 7 0 0 0-1.700-4.300"/>', susp: '<path d="M12 2.500V6M7.500 6h9M7.500 9.200l9-3.200M7.500 12.400l9-3.200M7.500 15.600l9-3.200M7.500 18h9l0-2.400M12 18v3.5"/>', brake: '<circle cx="11" cy="12" r="8"/><circle cx="11" cy="12" r="2.500"/><path d="M17 5.500l3.500 1.500V17L17 18.500"/>',
    sky: '<circle cx="9" cy="9" r="4"/><path d="M9 1.800v1.700M1.800 9h1.700M3.900 3.900l1.200 1.200M14.100 3.900l-1.200 1.200"/><path d="M9.500 20.500h9l3-3-3-3.500h-1.500l-3-2.500-4 3h-.5l-3 3z"/>', help: '<path d="M8 21.500V13L5 10M8 13V3.500h2.500V11M10.500 10V2.500H13V11M13 10V3.500h2.500V12M15.500 11V6H18v9l-3 6.500"/>',
    pedals: '<path d="M6 3h6l1.500 14H4.500zM15.500 6H20l1 11h-6M3 21h18M6 7h5M5.700 11h6"/>', force: '<path d="M4 9a9 9 0 0 1 16 0M4 9V4.500M4 9h4.500M20 15a9 9 0 0 1-16 0M20 15v4.500M20 15h-4.500"/>', link: '<path d="M9 3v5M15 3v5M6 8h12v4a6 6 0 0 1-12 0zM12 18v3.5"/>',
    lens: '<circle cx="12" cy="12" r="9"/><path d="M12 3l4.500 7.800M20.800 10h-9M20 16.500l-4.500-7.700M12 21l-4.500-7.800M3.200 14h9M4 7.500l4.500 7.700"/>', spark: '<path d="M12 2.500v5M12 16.500v5M2.500 12h5M16.500 12h5M5.300 5.300l3.500 3.500M15.200 15.200l3.500 3.500M18.700 5.300l-3.500 3.500M8.800 15.200l-3.500 3.5"/>',
    chip: '<path d="M6 6h12v12H6zM9.500 9.500h5v5h-5zM9 2.500V6M15 2.500V6M9 18v3.500M15 18v3.500M2.500 9H6M2.500 15H6M18 9h3.500M18 15h3.5"/>', keyboard: '<path d="M2 6h20v12H2zM8 14.500h8M5.500 9.500h1.500M9 9.500h1.500M12.500 9.500H14M16 9.500h2.500M5.500 14.500h.5M18 14.500h.5"/>',
    moon: '<path d="M10 3.500A8.500 8.500 0 1 0 20.500 14 7 7 0 0 1 10 3.500z"/>',
    trophy: '<path d="M7 3.500h10v7l-3 4h-4l-3-4zM7 5.500H3.500V9L7 11.500M17 5.500h3.500V9L17 11.500M12 14.500v4.500M7.500 20.500h9"/>', reroll: '<path d="M4 9.500A8.500 8.500 0 0 1 19.500 8M20 14.500A8.500 8.500 0 0 1 4.500 16M19.500 3.500V8H15M4.500 20.500V16H9M10 10h4v4h-4z"/>', sector: '<path d="M10.500 4.500H7L3.500 8v8L7 19.500h3.500" opacity=".5"/><path d="M13.500 4.500H17L20.500 8v8L17 19.500h-3.500" stroke-width="3"/>', restart: '<path d="M4.500 12.500A7.500 7.500 0 1 0 7 6.900L4.500 9M4.500 3.500V9H10"/>', replay: '<path d="M2.500 5h19v14h-19zM10 9l5 3-5 3z"/>', save: '<path d="M12 3v11.500M7 10l5 5 5-5M4 20.500h16"/>', quit: '<path d="M13 3.500H4.500v17H13M10 12h11M17 7.500l4.500 4.500-4.500 4.500"/>', home: '<path d="M3 11.500L12 4l9 7.500M5.500 9.500v11h13v-11"/>', dice: '<path d="M4 4h16v16H4z"/><g class="fl"><circle cx="8.500" cy="8.500" r="1.500"/><circle cx="15.500" cy="8.500" r="1.500"/><circle cx="12" cy="12" r="1.500"/><circle cx="8.500" cy="15.500" r="1.500"/><circle cx="15.500" cy="15.500" r="1.500"/></g>',
    city: '<path d="M3 20.500h18M5 20.500V9h5v11.500M10 20.500V4h5v16.500M15 20.500V11h4.500v9.500M12 7.500h1M12 11h1M12 14.500h1"/>', hill: '<path d="M2 20l7-12 4 6.500 2.500-3.500L22 20zM6.500 12.300l2.500 1.500 2-1.800"/>', park: '<path d="M8 21v-6M8 15c-3 0-5-1.800-5-4.500S5 3.500 8 3.500s5 4.300 5 7S11 15 8 15zM17.500 21v-4M17.500 17c-2 0-3.500-1.200-3.500-3s1.500-4.500 3.500-4.500S21 12 21 14s-1.500 3-3.500 3z"/>', modern: '<path d="M3 20.500V13l9-7 9 7v7.500M3 13h18M8 13v7.500M16 13v7.500M12 6V2.500h4"/>', bolt: '<path d="M13.500 2.500L5 13.500h6L9.500 21.500 19 10h-6.500z"/>', brain: '<circle cx="6" cy="6" r="2.500"/><circle cx="6" cy="18" r="2.500"/><circle cx="18" cy="12" r="2.500"/><path d="M8.500 7l7 4M8.500 17l7-4M6 8.500v7"/>', lock: '<path d="M5.500 11h13v9.500h-13zM8.500 11V7.500a3.500 3.500 0 0 1 7 0V11"/>', unlock: '<path d="M5.500 11h13v9.500h-13zM8.500 11V6.500a3.500 3.500 0 0 1 6.800-1"/>',
    chL: '<path d="M14.500 5.500L8 12l6.500 6.500"/>', chR: '<path d="M9.500 5.500L16 12l-6.500 6.500"/>',
  };
  const ic = (n, c) => (IC[n] ? `<svg class="ic ic-${n}${c ? ' ' + c : ''}" viewBox="0 0 24 24" aria-hidden="true">${IC[n]}</svg>` : icon(n, c));

  // the ten teams' marks, 48 square, one colour
  const TM = {
    vanta: '<path d="M4 8h13l9 26-4 8h-2z"/><path d="M31 8h13L31 42h-4l-1.500-3.500z"/>',
    ferro: '<path d="M9 41V7h32l-6 9H20v5h15l-6 9h-9v11z"/>',
    meridian: '<path fill-rule="evenodd" d="M24 4a20 20 0 1 0 0 40 20 20 0 0 0 0-40zm-3 5.300v29.400C12.700 37.200 8.600 31 8.600 24S12.700 10.800 21 9.300zm6 0c4.300 3.400 6.600 8.700 6.600 14.700S31.300 35.300 27 38.700z"/>',
    halcyon: '<path d="M3 21L25 9l20-2-13 11 6 3-10 5-6 15-4-12L6 34l7-10z"/>',
    norrland: '<path d="M2 41l15-24 7 11 4-6 18 19h-9l-9-9-4 5-7-11-6 15z"/><path d="M34 4l1.800 5.200L41 11l-5.200 1.800L34 18l-1.800-5.200L27 11l5.200-1.800z"/>',
    solenne: '<path d="M11 33a13 13 0 0 1 26 0zM22 5h4v10h-4zM6.500 12.300l2.800-2.800 7 7-2.800 2.800zM38.700 9.500l2.800 2.800-7 7-2.800-2.800zM3 37h42v5H3z"/>',
    kodiak: '<path d="M6 13l6-5 3 33-5-8zM16.500 9L23 5l1.500 37-5-8zM28 7l6.500-2L33 41l-4-8zM39 11l5-2-4 29-3-7z"/>',
    tessera: '<path d="M24 3l9.500 9.500L24 22l-9.500-9.500zM12.500 14.500L22 24l-9.500 9.500L3 24zM35.500 14.500L45 24l-9.500 9.500L26 24zM24 26l9.500 9.500L24 45l-9.500-9.500z"/>',
    brightwater: '<path d="M3 17l10.500-8L24 17l10.500-8L45 17v8l-10.500-8L24 25l-10.500-8L3 25zM3 32l10.500-8L24 32l10.500-8L45 32v8l-10.500-8L24 40l-10.500-8L3 40z"/>',
    aurex: '<path d="M24 5l21 37H34L24 24 14 42H3z"/><path d="M24 31l6 11H18z"/>',
  };
  const badge = (t, c) => `<svg class="tmk${c ? ' ' + c : ''}" viewBox="0 0 48 48" aria-hidden="true">${TM[t.id] || TM.vanta}</svg>`;
  // a team's colour that reads on the dark, and one that reads on white (some liveries are black, some white)
  const lum = x => { const n = parseInt(x.slice(1), 16), c = [n >> 16, (n >> 8) & 255, n & 255].map(v => { v /= 255; return v <= 0.04 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }); return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]; };
  const grey = x => { const n = parseInt(x.slice(1), 16), c = [n >> 16, (n >> 8) & 255, n & 255]; return Math.max(...c) - Math.min(...c) < 40; };
  // (a colour made lighter or darker until it reads: the hue stays)
  const tone = (x, lo, hi) => { const n = parseInt(x.slice(1), 16); let c = [n >> 16, (n >> 8) & 255, n & 255]; const hex = () => '#' + c.map(v => Math.round(v).toString(16).padStart(2, '0')).join(''); for (let k = 0; k < 40; k++) { const l = lum(hex()); if (l < lo) c = c.map(v => Math.min(255, v + (255 - v) * 0.05 + v * 0.05)); else if (l > hi) c = c.map(v => v * 0.95); else break; } return hex(); };
  const onDark = t => tone([t.base, t.accent, t.third].find(c => !grey(c) && lum(c) > 0.09) && lum(t.base) > 0.09 ? t.base : lum(t.accent) > 0.09 ? t.accent : t.third, 0.17, 1);
  const onLight = t => (grey(t.base) ? (lum(t.base) < 0.2 ? t.base : lum(t.accent) < 0.3 ? t.accent : C.ground) : tone(t.base, 0, 0.27));
  const colours = (e, t) => { e.style.setProperty('--tk', onDark(t)); e.style.setProperty('--tw', onLight(t)); };
  // a circuit as a plain line, for a tile
  const minis = new Map();
  function mini(id, cls) {
    let d = minis.get(id);
    if (!d) {
      const tr = peek(id); if (!tr) return '';
      const n = 150, st = tr.N / n; let a = 1e9, b = -1e9, c = 1e9, e = -1e9; const P = [];
      for (let k = 0; k < n; k++) { const i = Math.floor(k * st), x = tr.x[i], y = tr.y[i]; P.push(x, y); a = Math.min(a, x); b = Math.max(b, x); c = Math.min(c, y); e = Math.max(e, y); }
      const s = 88 / Math.max(b - a, e - c), ox = 50 - (a + b) / 2 * s, oy = 50 - (c + e) / 2 * s;
      d = 'M'; for (let k = 0; k < n; k++) d += (k ? 'L' : '') + (ox + P[k * 2] * s).toFixed(1) + ' ' + (oy + P[k * 2 + 1] * s).toFixed(1); d += 'z'; minis.set(id, d);
    }
    return `<svg class="mini${cls ? ' ' + cls : ''}" viewBox="0 0 100 100" aria-hidden="true"><path d="${d}"/></svg>`;
  }
  function miniPts(pts) {
    let mx = 1, my = 1; const Q = []; const flat = Array.isArray(pts[0]) ? pts.flat() : pts;
    let a = 1e9, b = 1e9; for (let i = 0; i < flat.length; i += 2) { a = Math.min(a, flat[i]); b = Math.min(b, flat[i + 1]); } for (let i = 0; i < flat.length; i += 2) { mx = Math.max(mx, flat[i] - a); my = Math.max(my, flat[i + 1] - b); }
    const s = 88 / Math.max(mx, my), ox = 50 - mx * s / 2, oy = 50 - my * s / 2; for (let i = 0; i < flat.length; i += 2) Q.push((ox + (flat[i] - a) * s).toFixed(1) + ' ' + (oy + (flat[i + 1] - b) * s).toFixed(1));
    return `<svg class="mini" viewBox="0 0 100 100" aria-hidden="true"><path d="M${Q.join('L')}z"/></svg>`;
  }

  // ================= the screens =================
  const q = (e, s) => e.querySelector(s), qa = (e, s) => [...e.querySelectorAll(s)];
  const time = t => (t ? U().fmtTime(t) : null);
  const plain = s => { const e = h('i'); e.innerHTML = s; return e.textContent; };
  // the game writes its race messages like a display: 'A > B  /  C' is read here as a sentence
  // (a driver's three letters stay capitals)
  const codes = () => { let c = codes.c; if (!c) { c = codes.c = new Set(); for (const t of F1.Data.TEAMS) for (const d of t.drivers) c.add(d[2]); } return c; };
  const tidy = s => (plain(s).match(/\b[A-Z]{3}\b/g) || []).filter(x => codes().has(x)).reduce((r, x) => r.replace(new RegExp('\\b' + x + '\\b', 'i'), x), nice(s)).replace(/\s+>\s+/g, ', then ').replace(/\s+\/\s+(?!\d)/g, ', ');
  const nice = s => { s = plain(s); return s === s.toUpperCase() ? (s.charAt(0) + s.slice(1).toLowerCase()).replace(/\bq([1-3])\b/g, 'Q$1').replace(/\b[aA]i\b/g, 'AI').replace(/\bgrand prix\b/i, 'Grand Prix') : s; };
  // figures: [value, unit, what it is, class]
  const facts = L => `<div class="facts">${L.filter(Boolean).map(f => `<div${f[3] ? ` class="${f[3]}"` : ''}><b>${f[0]}${f[1] ? `<small>${f[1]}</small>` : ''}</b><span>${f[2]}</span></div>`).join('')}</div>`;
  const about = (id, mode) => { const tr = peek(id); if (!tr) return []; const b = F1.Game.bestLap && F1.Game.bestLap(id, mode || 'arcade'); return [[(tr.L / 1000).toFixed(3), 'km', 'Length'], [tr.apexes.length, '', 'Corners'], [tr.drs.length, '', tr.drs.length === 1 ? 'Overtake zone' : 'Overtake zones'], b ? [time(b), '', 'Your best lap'] : null]; };
  // the title as large as it goes: up to three lines, no word broken
  const fits = new Map();
  function fit(t, max = 6, lines = 3) {
    if (!t || !t.isConnected || compact()) { if (t) t.style.fontSize = ''; return; }
    if (innerHeight < 864) max *= 0.84; // (a laptop's low screen)
    const w = t.clientWidth, key = t.textContent + '|' + w + '|' + max; let s = fits.get(key);
    if (!s) {
      const words = t.textContent.split(/\s+/), r = parseFloat(getComputedStyle(doc.documentElement).fontSize), probe = h('span'); probe.style.cssText = 'position:absolute;visibility:hidden;white-space:nowrap'; t.appendChild(probe);
      t.style.fontSize = max + 'rem'; let widest = 0; for (const x of words) { probe.textContent = x; widest = Math.max(widest, probe.offsetWidth); } probe.remove();
      s = Math.min(max, max * (w - 2) / Math.max(1, widest));
      for (let n = 0; n < 8; n++) { t.style.fontSize = s.toFixed(3) + 'rem'; if (t.offsetHeight <= s * r * 0.95 * lines + 4) break; s *= 0.92; }
      if (doc.fonts && doc.fonts.status === 'loaded') fits.set(key, s);
    }
    t.style.fontSize = s.toFixed(3) + 'rem';
  }
  const sayHTML = o => `<h1 class="say-t">${o.title}</h1>${o.text ? `<p class="say-x">${o.text}</p>` : ''}${o.facts && o.facts.length ? facts(o.facts) : ''}${o.more || ''}`;
  function say(host, o) { let e = q(host, ':scope > .say'); if (!e) { e = h('div', 'say'); host.prepend(e); } e.innerHTML = sayHTML(o); const t = q(e, '.say-t'); if (t.isConnected) fit(t, o.max, o.lines); else G.requestAnimationFrame(() => fit(t, o.max, o.lines)); return e; }
  function cap(host, id, text) {
    let e = q(host, ':scope > .cap'); if (!id) { if (e) e.remove(); return; }
    const d = F1.Tracks.byId(id); if (!d) return; if (!e) { e = h('div', 'cap'); host.appendChild(e); }
    e.innerHTML = `<span>${d.name}</span><span>${text || d.country}</span>`;
  }
  // a tile's face
  const face = (el, pic, name, sub, cls) => { el.className = 'nt' + (cls ? ' ' + cls : ''); el.innerHTML = `<div class="tf">${pic}<div class="tn">${name}${sub ? `<span class="ts">${sub}</span>` : ''}</div></div>`; return el; };
  // behind a tab of tables (seasons, options): the town as behind rows, its circuit unlit; on a phone only darker
  const away = on => { if (!B.host || compact()) { night(on ? 0.76 : 0); return; } night(0); if (on) B.host.dataset.far = ''; if (B.away !== on) { B.away = on; stage(B.id, !on); } };
  const night = v => { if (!B.host) return; if (v) { B.host.dataset.far = ''; B.host.style.setProperty('--night', v); } else { delete B.host.dataset.far; B.host.style.setProperty('--night', 0); } };
  // the prompts, for the way this skin's screens are driven
  const PAD = { ENTER: 'A', ESC: 'B', UD: 'D-PAD', LR: 'D-PAD', QE: 'LB RB' }, KEYS = { UD: () => ic('up') + ic('down'), LR: () => ic('left') + ic('right'), QE: () => 'Q E' };
  const prompt = (k, t) => { const pad = F1.Game.usingPad; return `<span><span class="key">${pad ? PAD[k] || k : KEYS[k] ? KEYS[k]() : k}</span>${t}</span>`; };
  function prompts(scr, L) { const f = q(scr.el, '.foot'); if (f) f.innerHTML = L.map(p => prompt(p[0], p[1])).join(''); }

  // ---------- home ----------
  const NAME = { career: 'Career', champ: 'Championship', quick: 'Quick race', last: 'Race again', daily: 'Daily race', weekend: 'Grand Prix weekend', tt: 'Time trial', gen: 'Circuit generator', spectate: 'Spectate', profile: 'Driver profile', 'career-new': 'New career', 'champ-new': 'New championship', settings: 'All settings', 'o-gfx': 'Graphics', 'o-snd': 'Sound', 'o-dsp': 'Display', 'o-aid': 'Race aids', controls: 'Controls' };
  const PIC = { 'career-new': 'fresh', 'champ-new': 'fresh', 'o-gfx': 'graphics', 'o-snd': 'sound', 'o-dsp': 'display', 'o-aid': 'aids', settings: 'settings' };
  function mainScreen(scr) {
    const el = scr.el, G2 = F1.Game, T = scr.tabs, small = compact();
    q(el, '.hub-brand').outerHTML = `<div class="hd-mark">${mark(false)}</div>`;
    const D = G2.daily && G2.daily(), career = G2.champSaved('career'), saved = G2.champSaved('champ'), last = G2.lastRun && G2.lastRun(), mode0 = (() => { try { return JSON.parse(localStorage.getItem('slip_mode')) === 'sim' ? 'sim' : 'arcade'; } catch (e) { return 'arcade'; } })();
    const roundOf = s => (s && !s.offers && F1.Tracks.DEFS[s.round] ? F1.Tracks.DEFS[s.round].id : null);
    const trackOf = b => (b === 'daily' ? D && D.track : b === 'career' ? roundOf(career) : b === 'champ' ? roundOf(saved) : b === 'last' && last && !/^gen/.test(last.track) ? last.track : null);
    T.panes.forEach((pane, k) => {
      const band = q(pane, '.band'), mine = scr.items.filter(i => i.tab === k), strip = h('div', 'strip'), cd = band && q(band, '.bd-cd');
      let old = q(pane, '.tiles'), circuits = false;
      for (const it of mine) {
        const e = it.el, trk = /^trk-(?!gen)/.test(it.id) ? it.id.slice(4) : null, base = it.id.replace(/-[rs]$/, ''), get = s => { const x = q(e, s); return x ? x.innerHTML : ''; };
        const n = { title: get('.t-title'), text: get('.t-text'), facts: [], track: null };
        if (trk) {
          const d = F1.Tracks.byId(trk), b = G2.bestLap(trk, mode0);
          Object.assign(n, { title: d.name, text: d.blurb, facts: about(trk, mode0), track: trk });
          face(e, mini(trk), d.name, b ? time(b) : d.country, 'ctr');
        } else if (it.id === 'trk-gen') {
          Object.assign(n, { title: 'New circuit', text: 'Roll a circuit of your own from any seed.' });
          face(e, ic('fresh'), 'New circuit', '');
        } else {
          n.track = trackOf(base);
          if (base === 'daily' && D) { Object.assign(n, { title: 'Daily race', text: `${F1.Tracks.byId(D.track).name} in the ${D.teamName}. ${D.laps} laps from P${D.grid}.` }); const P = F1.Profile.get(), done = P.daily[D.key]; n.live = () => [[done ? 'P' + done : 'Not raced', '', 'Best today'], cd ? [cd.textContent.replace(/^NEW RACE IN /, '').toLowerCase().replace(/(\d+)([hm])/g, '$1<small>$2</small>'), '', 'Until the next one'] : null, P.streak > 1 ? [P.streak, '', 'Days in a row'] : null, ...about(D.track, mode0).slice(0, 1)]; } else if (base === 'profile') { const P = F1.Profile.get(), A = F1.Profile.TROPHIES, nx = A.find(x => !P.trophies[x[0]]); Object.assign(n, { text: nx ? `Next trophy: ${nx[1]}. ${nx[2]}` : 'Every trophy won.', facts: [[P.races, '', 'Races'], [P.wins, '', 'Wins'], [P.podiums, '', 'Podiums'], [A.filter(t => P.trophies[t[0]]).length, 'of ' + A.length, 'Trophies']] }); } else if (n.track) n.facts = about(n.track, mode0).slice(0, 3);
          face(e, ic(PIC[base] || base), NAME[base] || nice(n.title), '');
        }
        it.onFocus = () => {
          say(pane, { title: n.title, text: n.text, facts: n.live ? n.live() : n.facts });
          if (k < 2) { away(false); show(n.track || (k === 1 && B.id) || nextTrack()); cap(pane, small ? null : B.id); } else away(true);
        };
        if (trk && !circuits) { strip.appendChild(h('i', 'gap')); circuits = true; }
        strip.appendChild(e);
      }
      // HOME: today's race stands second (it was the band above the tiles)
      if (k === 0) { const d = mine.find(i => i.id === 'daily'), a = mine.find(i => i.id !== 'daily'); if (d && a) { a.el.after(d.el); } }
      pane.textContent = ''; void old;
      if (k > 1 && band) { band.classList.remove('band'); band.classList.add('beside'); pane.appendChild(band); }
      pane.appendChild(strip);
    });
    prompts(scr, [['QE', 'Tabs'], ['LR', 'Select'], ['ENTER', 'Confirm'], ['M', 'Sound']].slice(0, F1.Game.usingPad ? 3 : 4));
  }

  // ---------- the way to a race: each choice in the strip ----------
  function header(el, d) {
    const kind = { race: 'Quick race', weekend: 'Grand Prix weekend', champ: 'Championship', tt: 'Time trial', spectate: 'Spectate', career: 'Career' }[d.kind] || 'Quick race';
    const ev = q(el, '.hdr-ev'); ev.className = 'hd-l';
    ev.innerHTML = `<div class="hd-mark">${mark(false)}</div><div class="hd-ev"><b>${kind}</b>${d.mode && d.step !== 'mode' ? `<span>${d.mode === 'sim' ? 'Simulation' : 'Arcade'}</span>` : ''}</div>`;
    qa(el, '.steps li').forEach((li, k) => { li.lastChild.textContent = nice(d.steps[k]); });
  }
  // the items of a screen, in one strip
  function toStrip(scr, dress) { const s = h('div', 'strip'); scr.items.forEach((it, k) => { dress(it, k); s.appendChild(it.el); }); const b = q(scr.el, '.wk-body'); if (b) b.remove(); scr.el.appendChild(s); scr.nav = 'h'; return s; }
  // the car's parts by name, as the damage list has them short
  const PART = [[/^SUSP (F|R)(L|R)/, (m, a, b) => `Suspension ${a === 'F' ? 'front' : 'rear'} ${b === 'L' ? 'left' : 'right'}`], [/^(FRONT WING|SIDEPOD) (L|R)\b/, (m, a, b) => `${b === 'L' ? 'Left' : 'Right'} ${a.toLowerCase()}`]];
  const part = s => { for (const [r, f] of PART) if (r.test(s)) return s.replace(r, f).replace(' LOST', ' lost'); return nice(s); };
  const after = (it, f) => { const o = it.onFocus; it.onFocus = () => { if (o) o(); f(); }; };

  function trackScreen(scr) {
    const el = scr.el, flow = F1.Game.flow, ALL = F1.Tracks.DEFS.concat(F1.Tracks.REAL || []), rail = q(el, '.rail');
    const s = h('div', 'strip');
    scr.items.forEach((it, k) => {
      const d = ALL[k], b = d && F1.Game.bestLap(d.id, flow.mode);
      if (k === F1.Tracks.DEFS.length) s.appendChild(h('i', 'gap'));
      if (d) face(it.el, mini(d.id), d.name, b ? time(b) : d.country, 'ctr'); else face(it.el, ic('gen'), 'Circuit generator', '');
      // (the game would draw its own small map in each: it finds a canvas that is not on the page)
      const c = h('canvas'); c.hidden = true; Object.defineProperty(c, 'isConnected', { value: false }); it.el.appendChild(c);
      s.appendChild(it.el);
      it.onFocus = () => {
        if (d) { say(el, { title: d.name, text: d.blurb, facts: about(d.id, flow.mode) }); show(d.id); cap(el, d.id, d.real ? d.country : flow.kind === 'champ' ? `Round ${k + 1} of ${F1.Tracks.DEFS.length}` : d.country); } else { say(el, { title: 'Circuit generator', text: 'A new Grand Prix circuit from any seed: parkland, streets, a mountain pass or a modern venue. The same seed always builds the same circuit, so seeds can be shared.' }); cap(el, null); }
      };
    });
    rail.remove(); q(el, '.wk-body').remove(); el.appendChild(s);
    scr.nav = 'h';
    prompts(scr, [['LR', 'Circuit'], ['ENTER', 'Confirm'], ['ESC', 'Back']]);
  }

  // ---------- team, driver ----------
  const bars = (t, w) => { const T = F1.Data.TEAMS, sp = k => { const v = T.map(x => x[k]); return (t[k] - Math.min(...v)) / Math.max(1e-6, Math.max(...v) - Math.min(...v)) * 0.7 + 0.3; }; void w; return `<div class="mtrs">${[['Power unit', 'power'], ['Aerodynamics', 'aero'], ['Overall', 'rating']].map(([n, k]) => `<div><span>${n}</span><i><u style="width:${(sp(k) * 100).toFixed(0)}%"></u></i></div>`).join('')}</div>`; };
  const drivers = (t, sel) => `<div class="drv">${t.drivers.map((d, i) => `<div class="${sel === i ? 'on' : ''}"><b>${d[3]}</b><span>${d[0]}<br><strong>${d[1]}</strong></span></div>`).join('')}</div>`;
  // where the car stands, live or as a photograph: its middle and its width in shares of the screen
  function standAt() {
    const W = innerWidth, H = innerHeight, small = compact(), up = small && H > W, rem = 16 * Math.max(0.8, Math.min(W / 1920, H / 1080));
    const s = up ? 1 : small ? 0.58 : Math.min(0.67, 82 * rem / W), tall = s * W / 2.158 / H;
    return { s, x: up ? 0.5 : small ? 1 - s / 2 : 0.99 - s / 2, y: up ? 0.13 + tall / 2 : small ? 0.15 + tall / 2 : 1 - 18.25 * rem / H - tall / 2, a: W / H };
  }
  // the live car on its turntable stands where the photograph would, seen from the same place, in front of the same wall
  function live(name) {
    if (name !== 'team' && name !== 'driver') return null;
    const p = standAt(), small = compact(), up = small && p.a < 1;
    return { pos: [6.9, 1.75, 7.6], at: [0.3, 0.38, 0.1], fov: Math.atan(0.3535 / p.s / p.a) * 114.592, ang: -0.3, spin: 0.07, shift: [p.x - 0.5, p.y - 0.5], glow: 0, ring: 0, exp: 1.2, vignette: 0, mirror: 0.14, shade: 0.9,
      paint: (g, w, hh, team) => wall(g, w, hh, team, up ? { low: 0.36, cx: 0.62, cy: 0.2, size: 0.26 } : small ? { low: 0.62, cx: 0.7, cy: 0.33, size: 0.5 } : {}) };
  }
  function photo(scr, t) {
    if (B.kind === 'show' || (/team|driver/.test(scr.name || scr.id || scr.el.id) && doc.body.classList.contains('three') && F1.R3Show)) return;
    hall(t);
    let i = q(scr.el, '.carpic'); if (!i) { i = h('img', 'carpic'); i.alt = ''; scr.el.prepend(i); }
    const src = SK.car(t, 'front34'); if (i.getAttribute('src') !== src) i.src = src;
  }
  function teamScreen(scr) {
    const T = F1.Data.TEAMS;
    toStrip(scr, (it, k) => {
      const t = T[k]; face(it.el, badge(t), t.name.split(' ')[0], '', 'team'); colours(it.el, t);
      after(it, () => { photo(scr, t); colours(scr.el, t); fit(q(scr.el, '.say-t')); });
    });
    scr.el.classList.add('cars');
    prompts(scr, [['LR', 'Team'], ['ENTER', 'Confirm'], ['ESC', 'Back']]);
  }
  function teamCard(el, d) {
    const t = d.team; el.className = 'say tm'; colours(el, t);
    el.innerHTML = sayHTML({ title: t.name, more: `<div class="tm-pu"><b>${t.engine}</b><span>Power unit</span></div>${bars(t)}${drivers(t)}` });
  }
  function driverScreen(scr) {
    const t = F1.Data.TEAMS[F1.Game.flow.team], card = q(scr.el, '.say'); if (card) { card.className = 'tm-card'; card.hidden = true; card.textContent = ''; }
    colours(scr.el, t);
    toStrip(scr, (it, k) => {
      const d = t.drivers[k]; face(it.el, `<b class="num">${d[3]}</b>`, d[1], d[0], 'drvr');
      after(it, () => { photo(scr, t); say(scr.el, { title: `${d[0]} ${d[1]}`, facts: [[d[3], '', 'Number'], [d[2], '', 'On the timing screen']], more: `<div class="tm-of">${badge(t)}<div><b>${t.name}</b><span>${t.engine} power unit</span></div></div>` }); });
    });
    scr.el.classList.add('cars');
    prompts(scr, [['LR', 'Driver'], ['ENTER', 'Confirm'], ['ESC', 'Back']]);
  }

  // ================= what a setting does, drawn =================
  // Beside the rows of options stands one picture of the row in focus: where the camera is on the car, how the steering
  // answers, what the edges of the picture look like. It is drawn in the circuit's own line of light, from the value
  // the row shows, and only when the row or its value changes.
  const LIGHT = [[8.5, 0.05], [5.4, 0.08], [3.2, 0.16], [1.9, 0.42]];
  // a line of light through points [x, y, x, y, ...], in the units the context has
  function glow(g, P, o = {}) {
    const w = o.w || 4, go = o.color === C.go, col = o.color || '#fff', path = () => { g.beginPath(); g.moveTo(P[0], P[1]); for (let i = 2; i < P.length; i += 2) g.lineTo(P[i], P[i + 1]); if (o.close) g.closePath(); };
    g.save(); g.lineJoin = 'round'; g.lineCap = o.cap || 'butt';
    if (o.light !== false) for (const [m, a] of LIGHT) { g.lineWidth = w * m; g.strokeStyle = go ? `rgba(150,255,30,${a * 0.7})` : `rgba(255,40,158,${a})`; path(); g.stroke(); }
    g.lineWidth = w; g.strokeStyle = col; path(); g.stroke(); g.restore();
  }
  const thin = (g, P, a = 0.22, w = 1.5) => { g.beginPath(); g.moveTo(P[0], P[1]); for (let i = 2; i < P.length; i += 2) g.lineTo(P[i], P[i + 1]); g.lineWidth = w; g.strokeStyle = `rgba(255,255,255,${a})`; g.stroke(); };
  const lettering = (g, t, x, y, o = {}) => { g.font = `${o.b || 500} ${o.s || 17}px ${FONT}`; g.textAlign = o.al || 'left'; g.textBaseline = 'alphabetic'; g.fillStyle = o.c || '#c9c3d8'; g.fillText(t, x, y); };
  const arcs = (x, y, r, a, b, n = 40) => { const P = []; for (let i = 0; i <= n; i++) { const t = a + (b - a) * i / n; P.push(x + Math.cos(t) * r, y + Math.sin(t) * r); } return P; };
  const num = s => { const m = /-?\d+(\.\d+)?/.exec((s || '').replace(',', '')); return m ? +m[0] : null; };
  const isOn = s => !/^(off|gone|hidden|none)$/i.test((s || '').trim());

  // ---- the car from the side: nose to the right, the ground at 0, up is minus, 100 to a metre
  const SIDE = {
    body: 'M34 -36L62 -46L112 -56L168 -74L222 -90L262 -100L284 -100L292 -84L300 -66L352 -58L404 -50L470 -36L526 -20L546 -13L540 -8L500 -10L436 -18L352 -15L336 -7H118L96 -14L62 -26Z',
    pod: 'M128 -28C170 -48 232 -56 296 -46L312 -34L300 -15', halo: 'M288 -88C312 -101 340 -96 356 -58', wing: 'M4 -94L44 -98L42 -90L6 -84ZM8 -84L12 -40L30 -30M38 -90L30 -58', nose: 'M462 -8H556L552 -17L506 -21M498 -13L550 -14',
  };
  function sideCar(g, o = {}) {
    const st = (d, w, a, fill) => { const p = new Path2D(d); if (fill) { g.fillStyle = fill; g.fill(p); } g.lineWidth = w; g.strokeStyle = `rgba(255,255,255,${a})`; g.stroke(p); };
    g.save(); g.lineJoin = 'round'; thin(g, [-260, 0, 700, 0], 0.18);
    for (const x of [78, 428]) { g.beginPath(); g.arc(x, -36, 36, 0, 7); g.fillStyle = '#0a0712'; g.fill(); g.lineWidth = 2.5; g.strokeStyle = 'rgba(255,255,255,.8)'; g.stroke(); g.beginPath(); g.arc(x, -36, 21, 0, 7); g.lineWidth = 1.5; g.strokeStyle = 'rgba(255,255,255,.45)'; g.stroke(); }
    st(SIDE.body, 2.5, 0.92, 'rgba(27,24,38,.96)'); st(SIDE.pod, 1.5, 0.5); st(SIDE.wing, 2.5, 0.92, 'rgba(27,24,38,.96)'); st(SIDE.nose, 2.5, 0.92);
    for (const x of [78, 428]) { g.beginPath(); g.arc(x, -36, 36, -0.6, 3.7); g.lineWidth = 2.5; g.strokeStyle = 'rgba(255,255,255,.8)'; g.stroke(); }
    g.beginPath(); g.arc(318, -74, 11, 0, 7); g.fillStyle = 'rgba(255,255,255,.85)'; g.fill();
    if (o.halo === 'lit') { const P = []; for (let i = 0; i <= 20; i++) { const t = i / 20, u = 1 - t; P.push(u * u * u * 288 + 3 * u * u * t * 312 + 3 * u * t * t * 340 + t * t * t * 356, -(u * u * u * 88 + 3 * u * u * t * 101 + 3 * u * t * t * 96 + t * t * t * 58)); } glow(g, P, { w: 5 }); }
    else if (o.halo === 'off') { g.setLineDash([5, 6]); st(SIDE.halo, 2, 0.45); g.setLineDash([]); } else st(SIDE.halo, 4, 0.92);
    g.restore();
  }
  // a camera at x, y that looks along `a`, its field `f` either side
  function eye(g, x, y, a, f, len, al = 1) {
    g.save(); const G2 = g.createRadialGradient(x, y, 0, x, y, len); G2.addColorStop(0, `rgba(255,47,158,${0.55 * al})`); G2.addColorStop(0.5, `rgba(120,50,230,${0.26 * al})`); G2.addColorStop(1, 'rgba(91,31,196,0)');
    g.fillStyle = G2; g.beginPath(); g.moveTo(x, y); g.arc(x, y, len, a - f, a + f); g.closePath(); g.fill();
    if (al >= 1) { for (const s of [-1, 1]) { const e = a + f * s, l = g.createLinearGradient(x, y, x + Math.cos(e) * len, y + Math.sin(e) * len); l.addColorStop(0, '#fff'); l.addColorStop(1, 'rgba(255,255,255,0)'); g.strokeStyle = l; g.lineWidth = 2; g.beginPath(); g.moveTo(x, y); g.lineTo(x + Math.cos(e) * len, y + Math.sin(e) * len); g.stroke(); }
      g.translate(x, y); g.rotate(a); g.fillStyle = '#fff'; g.fillRect(-19, -7, 17, 14); g.beginPath(); g.moveTo(-3, 0); g.lineTo(5, -6); g.lineTo(5, 6); g.fill(); }
    g.restore();
  }
  // ---- the drawings: d(g, W, H, v, r): v the value in words, r the row (label, others: another row's value)
  const camPic = (cam, o = {}) => (g, W, H, v, r) => {
    const k = Math.min(W / 840, H / 330); let c = cam === 'row' ? (v || '').toLowerCase() : cam || (r.of('Camera') || 'chase').toLowerCase(); g.translate(W * 0.5 - (/chase|tv/.test(c) ? 150 : 330) * k, H - 24 * k); g.scale(k, k);
    const z = (o.zoom ? num(v) : num(r.of('Camera zoom'))) || 100, off = o.move ? (num(v) || 0) * 2 : 0;
    const AT = { chase: [-235, -205, 0.24, 640], 'far chase': [-262, -262, 0.3, 720], 't-cam': [262, -116, 0.09, 330], cockpit: [322, -80, 0.05, 330], helmet: [312, -78, 0.05, 330], tv: [585, -92, Math.PI - 0.12, 640] }, A = AT[c] || AT.chase;
    const x = A[0] + (o.move === 'x' ? off : 0), y = A[1] - (o.move === 'y' ? off : 0), f = 0.3 * 100 / z;
    if (o.shake) { const s = o.shake(v); for (const m of [-1, -0.5, 0.5, 1]) if (s) eye(g, x, y + m * 10 * s, A[2] + m * 0.13 * s, f, A[3], 0.4); }
    if (c === 'cockpit' || c === 'helmet' || c === 't-cam') { sideCar(g, o.halo ? { halo: isOn(v) ? 'lit' : 'off' } : {}); if (!o.halo) eye(g, x, y, A[2], f, A[3]); else eye(g, x, y, A[2], f, A[3], 0.5); } else { eye(g, x, y, A[2], f, A[3]); sideCar(g); }
    if (c === 'tv') { g.strokeStyle = '#fff'; g.lineWidth = 2.5; g.beginPath(); g.moveTo(592, -84); g.lineTo(592, 0); g.stroke(); }
    if (o.move) { const m = o.move === 'x'; g.strokeStyle = 'rgba(255,255,255,.4)'; g.lineWidth = 2; g.beginPath(); if (m) { g.moveTo(A[0] - 50, -150); g.lineTo(A[0] + 50, -150); g.moveTo(A[0], -156); g.lineTo(A[0], -144); } else { g.moveTo(A[0] - 52, A[1] - 50); g.lineTo(A[0] - 52, A[1] + 50); g.moveTo(A[0] - 58, A[1]); g.lineTo(A[0] - 46, A[1]); } g.stroke(); g.fillStyle = C.go; if (m) g.fillRect(x - 4, -160, 8, 20); else g.fillRect(A[0] - 62, y - 4, 20, 8); }
  };
  // how the car answers: input across, answer up; f(x) from 0 to 1
  const answer = (names, f) => (g, W, H, v, r) => {
    const m = 30, w = Math.min(W - 60, (H - m - 20) * 1.55), hh = H - m - 16, x0 = 34, y0 = H - m;
    for (let i = 1; i <= 4; i++) { thin(g, [x0, y0 - hh * i / 4, x0 + w, y0 - hh * i / 4], 0.1); thin(g, [x0 + w * i / 4, y0, x0 + w * i / 4, y0 - hh], 0.1); }
    thin(g, [x0, y0 - hh, x0, y0, x0 + w, y0], 0.6, 2); if (!/Time|held/.test(names[0])) thin(g, [x0, y0, x0 + w, y0 - hh], 0.28);
    const P = [], F = f(v, r); for (let i = 0; i <= 90; i++) { const x = i / 90; P.push(x0 + w * x, y0 - hh * clamp(F(x), 0, 1)); } g.save(); g.beginPath(); g.rect(0, 0, W, y0 + 14); g.clip(); glow(g, P, { w: 4.5 }); g.restore();
    lettering(g, names[0], x0 + w, H - 6, { al: 'right' }); g.save(); g.translate(20, y0 - hh); g.rotate(-Math.PI / 2); lettering(g, names[1], 0, 0, { al: 'right' }); g.restore();
  };
  const bent = (dead, sat, lin) => x => { const s = 1 - sat; let o = s - dead > 0.01 ? (x - dead) / (s - dead) : x > dead ? 1 : 0; o = clamp(o, 0, 1); return lin > 0 ? o ** (1 + lin / 0.4) : o; };
  const wheelCurve = n => answer([n === 'Steering' ? 'Wheel' : 'Pedal', n], (v, r) => bent((num(r.of(n + ' deadzone')) || 0) / 100, (num(r.of(n + ' saturation')) || 0) / 100, (num(r.of(n + ' linearity')) || 0) / 100));
  const mouseCurve = answer(['Mouse', 'Steering'], (v, r) => { const d = (num(r.of('Deadzone')) || 0) / 100, e = { linear: 1, progressive: 1.6, aggressive: 2.3 }[(r.of('Steering curve') || '').toLowerCase()] || 1, s = num(r.of('Sensitivity')) || 1; return x => clamp((x * s - d) / (1 - d), 0, 1) ** e; });
  const stickCurve = answer(['Stick', 'Steering'], (v, r) => { const d = (num(r.of('Stick deadzone')) || 0) / 100, c = r.of('Stick curve') || '', e = /lin/i.test(c) ? 1 : /strong|very|2/i.test(c) ? 2.2 : num(c) || 1.5, s = (num(r.of('Stick sensitivity')) || 100) / 100; return x => clamp((x - d) / (1 - d), 0, 1) ** e * s; });
  const slide = n => answer([n, 'Steering'], v => { const s = (num(v) || 100) / 100; return x => x * s; });
  const wind = answer(['Time', 'Steering'], v => { const s = (num(v) || 100) / 100; return x => 1 - Math.exp(-x * 3.4 * s) * (1 + x * 0.6 * s); });
  const late = answer(['Time', 'Steering'], (v, r) => { const t = (num(v) || 0) / (/ms/i.test(v || '') ? 200 : 2); return x => (x < 0.14 ? 0 : 1 - Math.exp(-(x - 0.14) / Math.max(0.004, 0.24 * t))); });
  const pedal = answer(['Pedal held', 'Brake'], v => (/full/i.test(v || '') ? x => (x < 0.06 ? x / 0.06 : 1) : x => (x < 0.06 ? x / 0.06 : 1 - 0.62 * (x - 0.06) ** 1.2)));
  const pulse = answer(['Time', 'Brake'], v => { const a = isOn(v) ? 0.06 + (num(v) || 5) * 0.02 : 0; return x => (x < 0.1 ? x * 9 : a ? 0.9 - a * (0.5 + 0.5 * Math.sin(x * 90)) : 0.9); });
  // the engine heard: as loud as it is set, smooth or as recorded
  const sound = rough => (g, W, H, v, r) => {
    const a = rough ? 0.62 : (num(v) || 0) / 100, y = H * 0.54, P = [], raw = rough && /rec|real|file/i.test(v || '');
    thin(g, [0, y, W, y], 0.2); for (let x = 0; x <= W; x += 2) { const t = x / W * 34, e = Math.sin(x / W * Math.PI) ** 0.6; P.push(x, y - e * a * H * 0.44 * (0.55 * Math.sin(t * 1.5) + 0.3 * Math.sin(t * 3 + 0.6) + 0.15 * Math.sin(t * 6.1) + (raw ? (hash(x, 5) - 0.5) * 0.8 : 0))); }
    glow(g, P, { w: 3.5 });
  };
  // the race's screen in small, its pieces as large as they are set
  const screen = mode => (g, W, H, v) => {
    const w = Math.min(W - 4, (H - 6) * 16 / 9), hh = w * 9 / 16, s = mode === 'size' ? (num(v) || 100) / 100 : 1, u = w / 100; g.translate(2, H - hh - 3);
    g.fillStyle = '#14101f'; g.fillRect(0, 0, w, hh); const L = (P, a) => { g.beginPath(); g.moveTo(P[0], P[1]); for (let i = 2; i < P.length; i += 2) g.lineTo(P[i], P[i + 1]); g.closePath(); g.fillStyle = `rgba(255,255,255,${a})`; g.fill(); };
    L([w * 0.47, hh * 0.4, w * 0.53, hh * 0.4, w * 0.96, hh, w * 0.04, hh], 0.07); thin(g, [0, hh * 0.4, w, hh * 0.4], 0.2);
    g.save(); g.beginPath(); g.rect(0, 0, w, hh); g.clip(); const dim = mode !== 'size', box = (x, y, a, b, c) => { g.fillStyle = c; g.fillRect(x, y, a, b); }, B2 = '#0a0712', q1 = dim && mode !== 'gaps' ? 0.35 : 1;
    g.globalAlpha = q1; box(2 * u, 2 * u, 16 * u * s, 3 * u * s, B2); for (let i = 0; i < 9; i++) { const y = 2 * u + (3 + i * 1.8) * u * s; box(2 * u, y, 16 * u * s, 1.7 * u * s, i === 4 ? C.you : B2); box(3 * u, y + 0.5 * u * s, 4 * u * s, 0.8 * u * s, '#c9c3d8'); const far = mode === 'gaps' ? (/lead/i.test(v || '') ? 1.2 + i * 0.62 : [0, 2.6, 1.6, 3, 2, 1.4, 2.8, 1.8, 2.4][i]) : 3; if (i) box(17.2 * u * s - far * u * s + 0.8 * u, y + 0.5 * u * s, far * u * s, 0.8 * u * s, mode === 'gaps' ? C.go : '#c9c3d8'); }
    g.globalAlpha = dim ? 0.35 : 1; const R = w - 2 * u; box(R - 17 * u * s, 2 * u, 5 * u * s, 6 * u * s, C.you); box(R - 12 * u * s, 2 * u, 12 * u * s, 6 * u * s, B2); box(R - 17 * u * s, hh - 2 * u - 9 * u * s, 17 * u * s, 9 * u * s, B2);
    const c = w / 2; box(c - 14 * u * s, hh - 1.6 * u - 9 * u * s, 28 * u * s, 9 * u * s, B2); box(c - 12.6 * u * s, hh - 1.6 * u - 8 * u * s, 25 * u * s, 1 * u * s, '#fff'); box(c - 1.6 * u * s, hh - 1.6 * u - 5.6 * u * s, 3.2 * u * s, 4.6 * u * s, '#fff'); box(c - 10 * u * s, hh - 1.6 * u - 5.6 * u * s, 6 * u * s, 2.6 * u * s, '#c9c3d8');
    g.globalAlpha = 1; if (mode === 'tags') { const on = isOn(v); for (const [x, y, k, n] of [[0.49, 0.47, 0.6, 'BRA'], [0.555, 0.56, 1, 'RUI']]) { box(w * x - 2.4 * u * k, hh * y, 4.8 * u * k, 1.8 * u * k, '#8d86a3'); if (on) { box(w * x - 3.4 * u, hh * y - 5 * u, 6.8 * u, 3 * u, '#fff'); lettering(g, n, w * x, hh * y - 2.7 * u, { al: 'center', s: 2.2 * u, b: 700, c: C.ground }); } } }
    g.restore(); g.strokeStyle = 'rgba(255,255,255,.7)'; g.lineWidth = 2; g.strokeRect(0, 0, w, hh);
  };
  const speed = (g, W, H, v) => { const k = /mph/i.test(v || ''), s = Math.min(H * 0.62, W * 0.26); lettering(g, k ? '186' : '300', 0, H * 0.72, { s, b: 750, c: '#fff' }); const w = g.measureText(k ? '186' : '300').width; lettering(g, k ? 'mph' : 'km/h', w + s * 0.14, H * 0.72, { s: s * 0.4 }); };
  // a corner with the coloured line through it
  const corner = (g, W, H, v) => {
    const k = Math.min(W / 590, H / 340); g.translate(0, H - 312 * k); g.scale(k, k); const safe = isOn(v), P = []; for (let i = 0; i <= 60; i++) { const t = i / 60, u = 1 - t; P.push(u * u * 20 + 2 * u * t * 330 + t * t * 540, u * u * 262 + 2 * u * t * 250 + t * t * 18); }
    g.lineJoin = 'round'; g.beginPath(); for (let i = 0; i < P.length; i += 2) g.lineTo(P[i], P[i + 1]); g.lineWidth = 92; g.strokeStyle = 'rgba(255,255,255,.6)'; g.stroke(); g.lineWidth = 88; g.strokeStyle = '#1b1826'; g.stroke();
    const cut = (a, b, c) => { g.save(); g.lineCap = 'butt'; g.beginPath(); for (let i = a; i <= b; i++) g.lineTo(P[i * 2], P[i * 2 + 1]); g.lineWidth = 7; g.strokeStyle = c; g.stroke(); g.restore(); };
    const K = safe ? ['#3f8cff', '#ffd21f', '#ff8a1f'] : ['#2bd66b', '#ffd21f', '#ff3b57']; cut(0, 14, K[0]); cut(14, 22, K[1]); cut(22, 34, K[2]); cut(34, 40, K[1]); cut(40, 60, K[0]);
  };
  const coach = (g, W, H, v) => { corner(g, W, H, 'off'); const on = isOn(v); g.globalAlpha = on ? 1 : 0.3; g.fillStyle = '#fff'; g.beginPath(); g.moveTo(0, 6); g.lineTo(252, 6); g.lineTo(252, 50); g.lineTo(240, 62); g.lineTo(0, 62); g.fill(); lettering(g, 'Brake before the turn', 18, 41, { s: 21, b: 600, c: C.ground }); };
  const spotter = (g, W, H, v) => {
    const k = H / 260; g.scale(k, k); const w = W / k, on = isOn(v), car = (x, c) => { g.save(); g.translate(x - 46, 34); g.scale(1.54, 1.54); g.fillStyle = c; for (const d of CAR.match(/ d="[^"]+"/g)) g.fill(new Path2D(d.slice(4, -1))); g.fillRect(2, 22, 10, 22); g.fillRect(48, 22, 10, 22); g.fillRect(0, 82, 12, 26); g.fillRect(48, 82, 12, 26); g.restore(); };
    car(w * 0.42, '#fff'); car(w * 0.42 - 128, '#8d86a3'); if (on) { g.fillStyle = '#ffd21f'; g.beginPath(); g.moveTo(0, 20); g.lineTo(18, 20); g.lineTo(32, 130); g.lineTo(18, 240); g.lineTo(0, 240); g.fill(); }
  };
  // the picture's edges: the same line, on as many points as the setting gives it
  const pixels = mode => (g, W, H, v, r) => {
    const scale = mode === 'scale' ? (num(v) || 100) / (/x$/i.test(v) ? 1 : 100) : 1, smooth = mode === 'aa' ? isOn(v) && num(v) !== 0 : false, px = mode === 'scale' ? 6 / clamp(scale, 0.35, 2) : 9, w = Math.ceil(W / px), hh = Math.ceil(H / px), c = doc.createElement('canvas'); c.width = w; c.height = hh;
    const x = c.getContext('2d'), P = []; for (let i = 0; i <= 70; i++) { const t = i / 70, u = 1 - t; P.push((u * u * u * 0.02 + 3 * u * u * t * 0.62 + 3 * u * t * t * 0.28 + t * t * t * 0.98) * w, (u * u * u * 0.92 + 3 * u * u * t * 0.98 + 3 * u * t * t * 0.05 + t * t * t * 0.14) * hh); }
    const T = (lw, col) => { x.lineWidth = lw; x.strokeStyle = col; x.beginPath(); for (let i = 0; i < P.length; i += 2) x.lineTo(P[i], P[i + 1]); x.stroke(); }; const u = 11 / px; T(5.2 * u, '#4a1257'); T(3.6 * u, '#ff2f9e'); T(2 * u, '#fff');
    if (!smooth && mode !== 'scale') { const d = x.getImageData(0, 0, w, hh), D = d.data; for (let i = 0; i < D.length; i += 4) { if (D[i + 3] < 128) { D[i + 3] = 0; continue; } D[i + 3] = 255; const l = D[i + 1]; const q2 = l > 140 ? [255, 255, 255] : D[i] > 165 ? [255, 47, 158] : [74, 18, 87]; D[i] = q2[0]; D[i + 1] = q2[1]; D[i + 2] = q2[2]; } x.putImageData(d, 0, 0); }
    g.imageSmoothingEnabled = false; g.drawImage(c, 0, 0, w * px, hh * px); void r;
  };
  // two houses of the town, and the light of the masts on them
  const block = mode => (g, W, H, v) => {
    const lv = ['off', 'low', 'medium', 'high', 'ultra'].indexOf((v || '').toLowerCase()), on = isOn(v), k = Math.min(W / 560, H / 290); g.translate(0, H - 290 * k); g.scale(k, k);
    if (mode === 'shafts' && on) { g.save(); for (const [x, w, a] of [[200, 90, 0.5], [350, 40, 0.35], [450, 120, 0.42]]) { const l = g.createLinearGradient(0, 0, 0, 280); l.addColorStop(0, `rgba(190,70,230,${a})`); l.addColorStop(1, 'rgba(190,70,230,0)'); g.fillStyle = l; g.beginPath(); g.moveTo(x, 0); g.lineTo(x + w, 0); g.lineTo(x + w - 150, 280); g.lineTo(x - 150, 280); g.fill(); } g.restore(); }
    g.fillStyle = '#1b1826'; g.beginPath(); g.moveTo(0, 240); g.lineTo(150, 130); g.lineTo(560, 130); g.lineTo(470, 282); g.lineTo(0, 282); g.fill();
    const house = (x, y, w, d, z) => { if (mode === 'shadows' && lv > 0) { g.save(); g.filter = lv > 3 ? 'none' : `blur(${[0, 9, 5, 2, 0][lv] * k}px)`; g.fillStyle = 'rgba(0,0,0,.75)'; g.beginPath(); g.moveTo(x, y); g.lineTo(x + w, y); g.lineTo(x + w + z * 0.9, y + z * 0.42); g.lineTo(x + z * 0.9, y + z * 0.42); g.fill(); g.restore(); } if (mode === 'ao' && on) { g.save(); g.filter = `blur(${7 * k}px)`; g.fillStyle = 'rgba(0,0,0,.95)'; g.fillRect(x - 12, y - 14, w + 26, 26); g.restore(); }
      g.fillStyle = '#6a2a86'; g.fillRect(x, y - z, w, z); g.fillStyle = '#b32a8a'; g.beginPath(); g.moveTo(x, y - z); g.lineTo(x + d, y - z - d * 0.6); g.lineTo(x + w + d, y - z - d * 0.6); g.lineTo(x + w, y - z); g.fill(); g.fillStyle = '#3a1160'; g.beginPath(); g.moveTo(x + w, y - z); g.lineTo(x + w + d, y - z - d * 0.6); g.lineTo(x + w + d, y - d * 0.6); g.lineTo(x + w, y); g.fill(); };
    house(238, 182, 92, 34, 128); house(96, 244, 120, 46, 84);
  };
  const lamp = (g, W, H, v) => { const P = [], on = isOn(v); for (let i = 0; i <= 60; i++) { const t = i / 60; P.push(W * (0.03 + 0.94 * t), H * (0.78 - 0.56 * (t * t * (3 - 2 * t)) + 0.1 * Math.sin(t * 9))); } glow(g, P, { w: 6, light: on }); };
  const streak = (g, W, H, v) => { const on = isOn(v), y = H * 0.55; thin(g, [0, y + 22, W, y + 22], 0.3); if (on) for (let i = 0; i < 16; i++) { g.fillStyle = `rgba(255,47,158,${0.03 + 0.012 * i})`; g.fillRect(W * 0.06 + i * W * 0.034, y - 12 + (hash(i, 2) - 0.5) * 6, W * 0.62 - i * W * 0.034 + 60, 3 + hash(i, 3) * 6); } g.save(); g.translate(W * 0.5, y + 20); const k = Math.min(0.46, W / 1300); g.scale(k, k); sideCar(g); g.restore(); };
  // anything else with a few steps: the ladder, and the rung one stands on
  const ladder = (g, W, H, v, r) => {
    const n = r.n || 2, at = Math.max(0, r.at), gap = 8, w = Math.min(78, (W - gap * (n - 1)) / n), y = H - 34;
    if (r.bar != null) { thin(g, [0, y, W * 0.9, y - H * 0.62], 0.25, 2); glow(g, [0, y, W * 0.9 * r.bar, y - H * 0.62 * r.bar], { w: 5 }); return; }
    for (let i = 0; i < n; i++) { const hh = (H - 60) * (0.2 + 0.8 * (n > 1 ? i / (n - 1) : 1)), x = i * (w + gap), c = Math.min(14, w * 0.3); g.beginPath(); g.moveTo(x, y - hh); g.lineTo(x + w, y - hh); g.lineTo(x + w, y - c); g.lineTo(x + w - c, y); g.lineTo(x, y); g.fillStyle = i === at ? '#fff' : i < at ? 'rgba(255,47,158,.55)' : 'rgba(255,255,255,.12)'; g.fill(); }
    lettering(g, nice(v || ''), Math.min(at * (w + gap), W - 90), H - 8, { c: '#fff', b: 600 });
  };
  // a telephone on its side, with what the thumbs find on it
  const phone = mode => (g, W, H, v) => {
    const tilt = mode === 'tilt' && /tilt/i.test(v || ''), k = Math.min(W / 560, H / (tilt ? 390 : 290)), off = mode === 'touch' && !isOn(v); g.translate(W * 0.46, H * 0.5); g.scale(k, k); if (tilt) { glow(g, arcs(0, 60, 236, -Math.PI / 2 - 0.5, -Math.PI / 2 + 0.5), { w: 4.5 }); g.rotate(-0.26); }
    const box = (x, y, w, h2, f, s) => { const c = 14; g.beginPath(); g.moveTo(x, y); g.lineTo(x + w, y); g.lineTo(x + w, y + h2 - c); g.lineTo(x + w - c, y + h2); g.lineTo(x, y + h2); g.closePath(); if (f) { g.fillStyle = f; g.fill(); } if (s) { g.strokeStyle = s; g.lineWidth = 2.5; g.stroke(); } };
    g.beginPath(); g.roundRect(-224, -104, 448, 208, 22); g.fillStyle = '#14101f'; g.fill(); g.lineWidth = 3; g.strokeStyle = '#fff'; g.stroke(); g.fillStyle = 'rgba(255,255,255,.07)'; g.beginPath(); g.moveTo(-14, -20); g.lineTo(14, -20); g.lineTo(150, 100); g.lineTo(-150, 100); g.fill(); thin(g, [-206, -20, 206, -20], 0.2);
    if (off) return; const on = mode === 'touch' && /auto/i.test(v || '') ? 'rgba(255,255,255,.3)' : '#fff';
    box(148, -6, 52, 94, on); box(88, 28, 52, 60, null, on); if (!tilt) { box(-202, 34, 132, 54, null, on); box(-128, 40, 40, 42, mode === 'tilt' ? C.go : on); }
  };
  // how many pictures a tenth of a second holds
  const frames = (g, W, H, v) => { const n = Math.max(2, Math.round((num(v) || 60) / 10)), y = H * 0.55, w = W * 0.9; glow(g, [0, y, w, y], { w: 4 }); for (let i = 0; i <= n; i++) { g.fillStyle = '#fff'; g.fillRect(w * i / n - 1.5, y - 34, 3, 68); } lettering(g, '0.1 s', w, y + 66, { al: 'right' }); };
  // the trees along the road
  const wood = (g, W, H, v) => {
    const n = { full: 26, reduced: 15, sparse: 7, minimal: 2 }[(v || '').toLowerCase()] || 26, y0 = H - 24; thin(g, [0, y0, W, y0], 0.4, 2);
    for (let i = 0; i < n; i++) { const x = W * (0.04 + 0.9 * (hash(i, 8) * 0.5 + i / n * 0.95) % 0.94), s = H * (0.24 + 0.34 * hash(i, 4)); g.fillStyle = '#8d86a3'; g.fillRect(x - 2, y0 - s * 0.4, 4, s * 0.4); g.fillStyle = i % 3 ? '#4a1257' : '#6a2a86'; g.beginPath(); g.ellipse(x, y0 - s * 0.72, s * 0.3, s * 0.4, 0, 0, 7); g.fill(); g.lineWidth = 2; g.strokeStyle = 'rgba(255,255,255,.75)'; g.stroke(); }
  };
  // how the light of the scene becomes the light of the screen
  const filmic = answer(['Scene', 'Screen'], (v, r) => { const ev = num(r.of('Exposure')) || 0, c = (num(r.of('AgX contrast')) || 0) / 100, aces = /aces/i.test(r.of('Tone mapping') || ''); return x => { const e = x * 2 ** ev * 1.6; let y = aces ? clamp(e * (2.51 * e + 0.03) / (e * (2.43 * e + 0.59) + 0.14), 0, 1) : 1 - Math.exp(-e * 1.5); return clamp(0.5 + (y - 0.5) * (1 + c), 0, 1); }; });
  // the keys of a keyboard, the ones in use lit
  const KB = [['ESC:1.4', '1', '2', '3', '4', '5', '6', '7', '8', '9', '0', '-', '+', 'BACKSPACE:2'], ['TAB:1.6', 'Q', 'W', 'E', 'R', 'T', 'Y', 'U', 'I', 'O', 'P', '[', ']', '\\:1.8'], ['CAPS:1.9', 'A', 'S', 'D', 'F', 'G', 'H', 'J', 'K', 'L', ';', "'", 'ENTER:2.6'], ['SHIFT:2.4', 'Z', 'X', 'C', 'V', 'B', 'N', 'M', ',', '.', '/', '↑:1', 'SHIFT:2.1'], ['CTRL:1.6', ':1.2', ':1.2', 'SPACE:6.4', ':1.2', '←:1', '↓:1', '→:1', ':1']];
  const keyboard = (g, W, H, v, r) => {
    const u = Math.min(W / 15.6, H / 5.2), used = r.used || new Set(); let y = H - 5 * u;
    for (const row of KB) { let x = 0; for (const k of row) { const m = /^(.*?)(?::([\d.]+))?$/.exec(k), n = m[1], w = (+m[2] || 1) * u, on = n && n === v, lit = n && used.has(n), p = u * 0.05; g.beginPath(); const X = x + p, Y = y + p, a = w - 2 * p, b = u - 2 * p, c = u * 0.2; g.moveTo(X, Y); g.lineTo(X + a, Y); g.lineTo(X + a, Y + b - c); g.lineTo(X + a - c, Y + b); g.lineTo(X, Y + b); g.closePath(); if (on) { g.save(); g.shadowColor = '#ff2f9e'; g.shadowBlur = u * 0.7; g.fillStyle = '#fff'; g.fill(); g.restore(); } else { g.fillStyle = lit ? '#5b1fc4' : 'rgba(255,255,255,.1)'; g.fill(); }
      if ((on || lit) && n) lettering(g, n.length > 1 ? n[0] + n.slice(1).toLowerCase() : n, X + a / 2, Y + b * 0.66, { al: 'center', s: n.length > 1 ? u * 0.28 : u * 0.42, b: 650, c: on ? C.ground : '#fff' }); x += w; } y += u; }
  };
  const KEYOF = { '&#8593;': '↑', ARROWUP: '↑', ARROWDOWN: '↓', ARROWLEFT: '←', ARROWRIGHT: '→', UP: '↑', DOWN: '↓', LEFT: '←', RIGHT: '→' };

  // ---- a racing wheel: o { deg, lock, thr, brk, clu, steer, show: 'left' | 'right' | 'centre' | 'thr' | 'brk' | 'clu', lit: 'up' | 'down', dead }
  const RIM = 'M-78 -60H78Q106 -60 113 -36L121 12Q123 50 104 62Q88 68 81 50L73 24L52 36L40 60H-40L-52 36L-73 24L-81 50Q-88 68 -104 62Q-123 50 -121 12L-113 -36Q-106 -60 -78 -60Z';
  function wheel(g, W, H, o) {
    const pw = o.pedals === false ? 0 : 118, k = Math.min((W - (pw ? pw + 40 : 0)) / 330, H / 318), rad = a => (a - 90) * Math.PI / 180, dead = o.dead; g.save(); g.translate(165 * k + 2, H / 2 + 8 * k); g.scale(k, k);
    // the range either way, and how far it is turned now
    const lock = Math.min(180, o.lock || 180), full = (o.lock || 180) > 180, R = 148; thin(g, arcs(0, 0, R, rad(-lock), rad(lock), 90), dead ? 0.16 : 0.3, 3);
    for (const a of full ? [0] : [-lock, 0, lock]) { const c = Math.cos(rad(a)), s = Math.sin(rad(a)); thin(g, [c * (R - 9), s * (R - 9), c * (R + 9), s * (R + 9)], dead ? 0.3 : 0.8, 2.5); }
    const want = o.show === 'left' ? -lock : o.show === 'right' ? lock : 0, deg = o.deg == null ? (want ? want * 0.5 : 0) : o.deg, turn = want && Math.abs(deg) < 2 ? want : clamp(deg, -180, 180);
    if (want && o.show) { glow(g, arcs(0, 0, R, rad(0), rad(want), 80), { w: 5, color: C.go }); const e = rad(want), d = Math.sign(want), x = Math.cos(e) * R, y = Math.sin(e) * R; g.save(); g.translate(x, y); g.rotate(e + (d > 0 ? Math.PI / 2 : -Math.PI / 2)); g.fillStyle = C.go; g.beginPath(); g.moveTo(20, 0); g.lineTo(-4, -13); g.lineTo(-4, 13); g.fill(); g.restore(); } else if (!dead && Math.abs(turn) > 0.6) glow(g, arcs(0, 0, R, rad(0), rad(turn), 80), { w: 5 });
    g.rotate((want && o.deg == null ? 0 : deg) * Math.PI / 180); g.lineJoin = 'round';
    const pad = (s, on) => { const p = new Path2D(`M${s * 88} -52L${s * 126} -46L${s * 122} -4L${s * 90} -2Z`); g.fillStyle = on ? C.go : '#14101f'; g.fill(p); g.lineWidth = 2; g.strokeStyle = on ? C.go : `rgba(255,255,255,${dead ? 0.3 : 0.6})`; g.stroke(p); }; pad(-1, o.lit === 'down'); pad(1, o.lit === 'up');
    const rim = new Path2D(RIM); if (!dead) for (const [m, a] of LIGHT) { g.lineWidth = 2.6 * m; g.strokeStyle = `rgba(255,40,158,${a * 0.8})`; g.stroke(rim); } g.fillStyle = '#14101f'; g.fill(rim); g.lineWidth = 3; g.strokeStyle = dead ? 'rgba(255,255,255,.55)' : '#fff'; g.stroke(rim);
    const a1 = dead ? 0.35 : 0.8; g.lineWidth = 2; g.strokeStyle = `rgba(255,255,255,${a1})`; for (const s of [-1, 1]) { g.stroke(new Path2D(`M${s * 100} -30L${s * 108} 12Q${s * 110} 40 ${s * 98} 50`)); for (const [x, y] of [[58, -42], [58, -22], [58, -2], [84, -40], [82, -18]]) { g.beginPath(); g.arc(s * x, y, 6, 0, 7); g.stroke(); } }
    for (const [x, y, a] of [[-30, 24, -0.9], [0, 32, 0.4], [30, 24, 1.3]]) { g.beginPath(); g.arc(x, y, 10, 0, 7); g.stroke(); g.beginPath(); g.moveTo(x, y); g.lineTo(x + Math.sin(a) * 10, y - Math.cos(a) * 10); g.stroke(); }
    for (let i = 0; i < 11; i++) { g.fillStyle = dead ? 'rgba(255,255,255,.2)' : i < Math.round((o.thr || 0) * 11) ? (i > 8 ? '#ff3b57' : i > 5 ? '#fff' : C.go) : 'rgba(255,255,255,.22)'; g.fillRect(-38.500 + i * 7, -55, 5.500, 5); }
    g.fillStyle = '#0a0712'; g.fillRect(-42, -45, 84, 54); g.strokeRect(-42, -45, 84, 54);
    if (!dead) { lettering(g, Math.round(o.deg || 0) + '°', 0, -10, { al: 'center', s: 27, b: 700, c: '#fff' }); if (o.steer != null) lettering(g, Math.round(o.steer * 100) + '%', 0, 4, { al: 'center', s: 11 }); }
    g.restore();
    if (!pw) return;
    const L = [['Clutch', o.clu, '#3f8cff', 'clu'], ['Brake', o.brk, '#ff3b57', 'brk'], ['Throttle', o.thr, '#fff', 'thr']], hh = Math.min(H - 64, 230 * k), y0 = H / 2 - hh / 2 - 6, x1 = Math.min(W - pw, 330 * k + 64);
    L.forEach(([n, v, c, id], i) => { const x = x1 + i * 42, on = o.show === id; g.fillStyle = 'rgba(255,255,255,.14)'; g.fillRect(x, y0, 28, hh); if (v > 0.005) { g.fillStyle = c; g.fillRect(x, y0 + hh * (1 - v), 28, hh * v); } if (on) { g.strokeStyle = C.go; g.lineWidth = 4; g.strokeRect(x - 5, y0 - 5, 38, hh + 10); } lettering(g, v == null || dead ? '' : String(Math.round(v * 100)), x + 14, y0 + hh + 24, { al: 'center', s: 16, b: 650, c: '#fff' }); g.save(); g.translate(x + 20, y0 + hh - 10); g.rotate(-Math.PI / 2); lettering(g, n, 0, 0, { s: 16, b: 600, c: v > 0.4 ? (i === 2 ? C.ground : '#fff') : on ? C.go : '#c9c3d8' }); g.restore(); });
  }
  // the connected wheel as it is held now, or null
  function hands() {
    const Wh = F1.Wheel; if (!Wh) return null;
    try { const d = (F1.Game.wheelDev && F1.Wheel.find(Wh.pads()) && F1.Game.wheelDev) || Wh.find(Wh.pads()); if (!d) return null; const r = Wh.read(d); return { deg: r.deg, lock: r.lock, steer: r.steer, thr: r.thr, brk: r.brk, clu: r.clu }; } catch (e) { return null; }
  }
  // a wheel drawn again while it moves; `more()` adds what the page wants shown
  function liveWheel(host, more) {
    const cv = h('canvas', 'art-c'); host.appendChild(cv); let key = '', g = null, w = 0, hh = 0;
    const draw = () => {
      const r = host.getBoundingClientRect(); if (r.width < 60 || r.height < 60) return;
      const o = Object.assign({ dead: true, lock: 180 }, hands() || {}, more ? more() : {}); if (o.deg != null) o.dead = false;
      const k = [Math.round(r.width), Math.round(r.height), Math.round(o.deg || 0), Math.round((o.thr || 0) * 60), Math.round((o.brk || 0) * 60), Math.round((o.clu || 0) * 60), o.show, o.lit, o.dead, o.lock].join(); if (k === key) return; key = k;
      if (Math.round(r.width) !== w || Math.round(r.height) !== hh) { w = Math.round(r.width); hh = Math.round(r.height); g = F1.HUD.canvas(cv, w, hh); }
      g.clearRect(0, 0, w, hh); wheel(g, w, hh, o);
    };
    let begun = false; const stop = SK.loop(() => { if (!host.isConnected) { if (begun) stop(); return; } begun = true; draw(); }, 30);
  }

  // ---- which picture belongs to which row
  const shakes = f => ({ shake: f });
  const PICS = [
    [/^t-cam.*(forward|back)/, camPic('t-cam', { move: 'x' })], [/^t-cam.*(up|down)/, camPic('t-cam', { move: 'y' })], [/^t-cam/, camPic('t-cam')], [/^cockpit camera.*(forward|back)/, camPic('cockpit', { move: 'x' })], [/^cockpit camera.*(up|down)/, camPic('cockpit', { move: 'y' })], [/^helmet camera.*(forward|back)/, camPic('helmet', { move: 'x' })], [/^helmet camera.*(up|down)/, camPic('helmet', { move: 'y' })],
    [/^camera$/, camPic('row')], [/^camera zoom/, camPic(null, { zoom: true })], [/^road feel/, camPic('cockpit', shakes(v => (isOn(v) ? { low: 0.6, normal: 1, medium: 1, high: 1.5, strong: 1.5 }[(v || '').toLowerCase()] || (num(v) || 100) / 100 : 0)))], [/^helmet vib/, camPic('helmet', shakes(v => (num(v) || 0) / 100))], [/^cockpit head/, camPic('cockpit', shakes(v => (isOn(v) ? 1 : 0)))], [/^camera shake/, camPic(null, shakes(v => (isOn(v) ? 1 : 0)))], [/^halo/, camPic('helmet', { halo: true })],
    [/^speed unit/, speed], [/^timing tower/, screen('gaps')], [/^name tag/, screen('tags')], [/^hud size/, screen('size')],
    [/^race coach/, coach], [/^spotter/, spotter], [/^colour-safe/, corner], [/^(abs|traction)/, pulse],
    [/volume$/, sound(false)], [/^engine sound/, sound(true)],
    [/^(sensitivity|deadzone|steering curve|invert)$/, mouseCurve], [/^(self-centring|smoothing)$/, late], [/^stick smoothing/, late], [/^stick/, stickCurve], [/^pad sens/, slide('Thumb')], [/^tilt sens/, slide('Phone')], [/^key steering|^steering assist/, wind], [/^brake key/, pedal],
    [/^steering (deadzone|linearity|saturation)/, wheelCurve('Steering')], [/^throttle/, wheelCurve('Throttle')], [/^brake (deadzone|linearity|saturation)/, wheelCurve('Brake')],
    [/^(render scale|pixel density)/, pixels('scale')], [/^(anti-aliasing|temporal anti|fxaa|smaa)/, pixels('aa')], [/^shadows$/, block('shadows')], [/^ambient occ/, block('ao')], [/^sun shaft/, block('shafts')], [/^(bloom|post-proc|lens eff)/, lamp], [/^(tone map|agx|exposure)/, filmic], [/^frame rate/, frames], [/^scenery|^trees/, wood], [/^mobile mode/, phone('touch')], [/^touch steering/, phone('tilt')], [/^motion blur/, streak],
  ];
  // the picture beside the rows; show(it) for a row of options, null for none
  function artOf(host, col) {
    const box = h('div', 'art'), cv = h('canvas', 'art-c'); box.appendChild(cv); host.appendChild(box);
    let cur = null, raf = 0;
    const text = it => { const v = q(it.el, '.v') || q(it.el, '.km-k') || q(it.el, '.wm-b'); return v ? v.textContent.trim() : ''; }, label = it => { const n = q(it.el, '.on'); return n ? n.firstChild.textContent.trim() : ''; };
    const rowBy = n => qa(col, '.opt').find(e => { const o = q(e, '.on'); return o && o.firstChild.textContent.trim().toLowerCase() === n.toLowerCase(); });
    const draw = () => {
      raf = 0; if (!box.isConnected) return; const r = box.getBoundingClientRect(), l = cur ? label(cur).toLowerCase() : '', keys = cur && q(cur.el, '.km-k');
      const pips = cur && qa(cur.el, '.pips i'), fill = cur && q(cur.el, '.pips .fill'), pic = keys ? keyboard : cur && q(cur.el, '.v') && (PICS.find(p => p[0].test(l)) || [0, (pips && pips.length > 2) || fill ? ladder : null])[1];
      const show = !!pic && r.height > 90 && r.width > 200; box.classList.toggle('on', show); if (!show) return;
      const g = F1.HUD.canvas(cv, Math.round(r.width), Math.round(r.height)); g.clearRect(0, 0, r.width, r.height); g.save();
      const fixKey = s => { s = s.trim().toUpperCase(); return KEYOF[s] || s; };
      const o = { of: n => { const e = rowBy(n); return e ? q(e, '.v').textContent.trim() : null; }, n: pips ? pips.length : 0, at: pips ? pips.findIndex(x => x.classList.contains('on')) : 0, bar: fill ? parseFloat(fill.style.width) / 100 || 0 : null, used: keys ? new Set(qa(col, '.km-k').map(x => fixKey(x.textContent))) : null };
      try { pic(g, Math.round(r.width), Math.round(r.height), keys ? fixKey(keys.textContent) : text(cur), o); } catch (e) { console.error('picture of a setting', l, e); } g.restore();
    };
    const soon = () => { if (!raf) raf = G.requestAnimationFrame(draw); };
    new MutationObserver(soon).observe(col, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ['style'] });
    if (doc.fonts && doc.fonts.ready) doc.fonts.ready.then(soon);
    return { box, show(it) { cur = it || null; soon(); } };
  }

  // ================= the screens one sets things on =================
  // Rows stand at the right, over the darkened circuit; at the left the title, and what the row in focus means; in the
  // strip the groups, and what one does with it all (start, apply, back). The groups are one item of their own: left and
  // right move along them, up goes into the rows, and Q and E change group from anywhere.
  const CAT = { sound: 'sound', display: 'display', 'race aids': 'aids', controls: 'controls', graphics: 'graphics', race: 'quick', car: 'car', conditions: 'sky', assists: 'assist', 'driving help': 'help', steering: 'controls', pedals: 'pedals', 'vibration & force feedback': 'force', device: 'link',
    aerodynamics: 'wing', transmission: 'diff', 'suspension geometry': 'geo', suspension: 'susp', brakes: 'brake', tyres: 'tyre', 'resolution and frame rate': 'display', 'lighting and shadows': 'sky', 'post-processing': 'lens', world: 'park', cars: 'car', effects: 'spark', simulation: 'chip', driving: 'controls', menus: 'display', 'this race': 'aids' };
  const SHORT = { 'vibration & force feedback': 'Force feedback', 'resolution and frame rate': 'Resolution', 'lighting and shadows': 'Light and shadow', 'suspension geometry': 'Geometry' };
  // a button as a tile: its own first span stays, for the game writes into it
  function toTile(e, pic, cls, sub) {
    const s = q(e, 'span'), t = h('div', 'tf', pic), n = h('div', 'tn'); s.dataset.label = ''; if (s.textContent === s.textContent.toUpperCase()) s.textContent = nice(s.textContent);
    n.appendChild(s); if (sub) n.appendChild(h('span', 'ts', sub)); t.appendChild(n);
    const keep = [...e.classList].filter(c => c === 'dim'); e.className = ['nt', cls || '', ...keep].join(' ').trim(); e.textContent = ''; e.appendChild(t); return e;
  }
  let inRows = false; // (Q and E on settings make a new screen: the focus stays among the rows)
  /* o: title, max; groups [{ name, items }] in the order of the rows; heads (a title above each group's rows);
     tail items at the end of the strip; below (what stands under the help); help(it) -> html */
  function rowsScreen(scr, o) {
    const el = scr.el, col = h('div', 'rows'), strip = h('div', 'strip'), S = scr.sections, G2 = o.groups, small = compact();
    const tail = o.tail || [], focus0 = scr.items[scr.focus || 0];
    G2.forEach((g, k) => { g.head = o.heads ? h('div', 'rw-h', g.title || g.name) : null; if (g.head) col.appendChild(g.head); (g.els || g.items.map(i => i.el)).forEach(e => col.appendChild(e)); g.items.forEach(i => { i.g = k; }); });
    // (a long value is set narrower instead of on two lines)
    const lean = L => L.forEach(v => v.classList.toggle('long', v.textContent.length > (small ? 8 : 15)));
    lean(qa(col, '.v')); new MutationObserver(M => lean(M.map(m => m.target).filter(v => v.classList && v.classList.contains('v')))).observe(col, { childList: true, subtree: true });
    // the groups, one item
    const names = S ? S.names : G2.map(g => g.name), n = names.length;
    let at = S ? S.at : 0, cats = null;
    if (n > 1) {
      const e = S ? scr.items[0].el : h('div'); e.className = 'cats'; e.textContent = '';
      const T = names.map((x, k) => { const t = h('div', 'nt'), l = x.toLowerCase(); t.innerHTML = `<div class="tf">${ic(CAT[l] || 'settings')}<div class="tn">${SHORT[l] || nice(x)}</div></div>`; t.addEventListener('click', ev => { ev.stopPropagation(); if (S) { if (k !== S.at) { inRows = false; S.set(k); } } else go(k, true); }); e.appendChild(t); return t; });
      const mark = k => { at = k; T.forEach((t, i) => t.classList.toggle('sel', i === k)); if (T[k].isConnected && small) T[k].scrollIntoView({ block: 'nearest', inline: 'center' }); };
      // to a group: its first row comes to the top
      const go = (k, into) => { k = clamp(k, 0, n - 1); mark(k); const g = G2[k], first = g.items[0]; if (small) { const y = (g.head || first.el).getBoundingClientRect().top - 120; (scr.el.scrollHeight > scr.el.clientHeight + 4 ? scr.el : doc.scrollingElement).scrollBy({ top: y, behavior: 'smooth' }); } else col.scrollTo({ top: (g.head || first.el).offsetTop, behavior: SK.still() ? 'auto' : 'smooth' }); if (into) UI2().setFocus(scr.items.indexOf(first)); else helpGroup(k); };
      cats = S ? scr.items[0] : { el: e };
      Object.assign(cats, { el: e, cats: true, left: () => { if (S) { if (S.at > 0) S.set(S.at - 1); } else go(at - 1); }, right: () => { if (S) { if (S.at < n - 1) S.set(S.at + 1); else step(tail[0]); } else if (at < n - 1) go(at + 1); else step(tail[0]); }, activate: () => enter() });
      cats.onFocus = () => { inRows = false; mark(at); helpGroup(at); };
      if (!S) scr.items.unshift(cats);
      strip.appendChild(e); mark(at); cats.mark = mark; cats.go = go;
    }
    const step = it => { if (it) UI2().setFocus(scr.items.indexOf(it)); };
    const rows = scr.items.filter(i => i.g != null);
    let memo = null; const enter = () => { inRows = true; step(memo && memo.g === at ? memo : S ? rows[0] : G2[at].items[0]); };
    // the tail
    if (tail.length) { const t = h('div', 'tail'); tail.forEach(i => (small && i.el.classList.contains('reset') ? col : t).appendChild(i.el)); strip.appendChild(t); }
    [...el.children].forEach(c => { if (/(^| )(wk-body|menu-wrap)( |$)/.test(c.className)) c.remove(); });
    const left = say(el, { title: o.title, lines: o.lines }), help = h('div', 'hlp'); q(left, '.say-t').after(help); if (o.below) left.appendChild(o.below);
    el.classList.add('rw'); el.appendChild(col); el.appendChild(strip);
    const art = o.art && !small ? artOf(left, col) : null; if (o.wheel && !small) { const w = h('div', 'art on whl'); left.appendChild(w); liveWheel(w, o.wheel); }
    const helpGroup = k => { help.innerHTML = o.groupHelp ? o.groupHelp(k) : ''; if (art) art.show(rows[0] && S ? rows[0] : G2[k] && G2[k].items[0]); };
    const say2 = it => { const r = it.row; help.innerHTML = o.help ? o.help(it) : r ? `<b>${r.label}</b>${r.sub ? `<p>${r.sub}</p>` : ''}` : it.el.dataset.sub ? `<b>${it.el.dataset.name}</b><p>${it.el.dataset.sub}</p>` : ''; };
    rows.forEach(it => { const r = it.el._d; if (r) it.row = r; after(it, () => { memo = it; inRows = true; if (cats && !S && at !== it.g) cats.mark(it.g); say2(it); if (art) art.show(it); }); });
    tail.forEach(it => after(it, () => { inRows = false; if (o.tailHelp) help.innerHTML = o.tailHelp(it) || ''; else help.innerHTML = ''; }));
    scr.focus = Math.max(0, scr.items.indexOf(S ? (inRows ? rows[0] : cats) : focus0)); if (!S) inRows = false;
    scr.nav = 'v';
    const old = scr.onKey;
    scr.onKey = c => {
      if (old && old(c)) return true;
      const it = scr.items[UI2().UI.focus]; if (!it) return false;
      const up = c === 'ArrowUp' || c === 'KeyW', down = c === 'ArrowDown' || c === 'KeyS', lt = c === 'ArrowLeft' || c === 'KeyA', rt = c === 'ArrowRight' || c === 'KeyD';
      if (cats && (c === 'KeyQ' || c === 'PageUp')) { if (S) { if (S.at > 0) S.set(S.at - 1); } else { cats.go(at - 1, it.g != null); F1.Audio.ui.move(); } return true; }
      if (cats && (c === 'KeyE' || c === 'PageDown' || c === 'Tab')) { if (S) { if (S.at < n - 1) S.set(S.at + 1); } else { cats.go(at + 1, it.g != null); F1.Audio.ui.move(); } return true; }
      const t = tail.indexOf(it);
      if (it === cats) { if (up) { enter(); return true; } return down; }
      if (t >= 0) {
        if (up) { inRows = true; step(memo || rows[0]); return true; } if (down) return true;
        if (lt) { step(t ? tail[t - 1] : cats || null); return true; } if (rt) { step(tail[t + 1]); return true; }
        return false;
      }
      const r = rows.indexOf(it);
      if (r === 0 && up) return true;
      if (r === rows.length - 1 && down) { inRows = false; step(cats || tail[0]); return true; }
      if (r >= 0 && up) { step(rows[r - 1]); return true; } if (r >= 0 && down) { step(rows[r + 1]); return true; }
      return false;
    };
    prompts(scr, o.keys || [cats ? ['QE', 'Group'] : null, ['UD', 'Select'], ['LR', 'Change'], ['ENTER', 'Confirm'], ['ESC', 'Back']].filter(Boolean));
    return { col, strip, left, help, cats };
  }
  const UI2 = () => F1.UI;
  // an option row: what it means goes to the left column, and stays in the row on a phone
  function optPart(e, d) { e._d = d; e.classList.add('rowx'); }
  // rows between headings (.opt.sec), as groups
  function grouped(scr, list, first) {
    const G2 = []; let g = null; const by = new Map(scr.items.map(i => [i.el, i]));
    for (const e of [...list.children]) {
      if (e.classList.contains('sec')) { if (g && g.name === e.textContent.trim()) continue; g = { name: e.textContent.trim(), items: [], els: [] }; G2.push(g); continue; }
      if (!g) { g = { name: first || '', items: [], els: [] }; G2.push(g); }
      g.els.push(e); if (by.has(e)) g.items.push(by.get(e));
    }
    return G2;
  }
  // a way on among the rows (WHEEL SETTINGS, ADVANCED GRAPHICS)
  const asRow = (e, sub) => { const s = q(e, 'span'); if (s.textContent === s.textContent.toUpperCase()) s.textContent = nice(s.textContent); s.dataset.label = ''; e.className = 'opt way' + (e.classList.contains('dim') ? ' dim' : ''); { const w = q(e, '.arrow'); if (w && w.textContent.trim() === '\u2194') { w.innerHTML = ic('chL') + ic('chR'); w.classList.add('lr'); } } e.dataset.name = s.textContent; e.dataset.sub = sub || ''; return e; };

  function settingsScreen(scr) {
    const list = q(scr.el, '.opts'), last = scr.items.slice(-2), S = scr.sections, was = F1.UI.UI.cur; if (!was || was.id !== 'settings') inRows = false;
    const SUB = { audio: 'How loud the race and the menus are, and which voice the engines have.', display: 'What you see from the car, and how much it moves.', aids: 'What helps you while a race is running.', controls: 'Keyboard, mouse, pad, touch and wheel.', graphics: 'Looks against speed. A preset sets everything, and each option can be changed after it.' };
    qa(list, '.btn.gap').forEach(b => asRow(b, /WHEEL/i.test(b.textContent) ? 'Calibrate a racing wheel, map its buttons and set its force feedback.' : 'Every setting that trades looks for speed, one by one.'));
    const els = [...list.children].filter(e => e !== scr.items[0].el && !last.some(i => i.el === e) && !e.classList.contains('sec'));
    const items = scr.items.slice(1, -2);
    toTile(last[0].el, ic('check'), 'go apply'); toTile(last[1].el, icon('back'), 'back');
    rowsScreen(scr, { title: 'Settings', lines: 1, art: true, groups: [{ name: S.names[S.at], items, els }], tail: last, groupHelp: () => `<b>${nice(S.names[S.at])}</b><p>${SUB[S.ids[S.at]] || ''}</p>`, tailHelp: it => (it === last[0] ? '<b>Apply</b><p>Changes wait here until you apply them.</p>' : '') });
  }
  function advScreen(scr) {
    const L = qa(scr.el, '.opts'), last = scr.items.slice(-2), pre = q(scr.el, '.adv-pre'), G2 = [];
    pre.closest('.opt').remove(); L.forEach(l => G2.push(...grouped(scr, l)));
    G2.forEach(g => { g.items = g.items.filter(i => !last.includes(i)); g.els = g.els.filter(e => !last.some(i => i.el === e)); });
    toTile(last[0].el, ic('check'), 'go apply'); toTile(last[1].el, icon('back'), 'back');
    const b = h('div', 'below', '<span>Preset</span>'); b.appendChild(pre);
    G2.forEach(g => { const l = g.name.toLowerCase(); g.title = nice(g.name); g.name = SHORT[l] ? g.name : nice(g.name); });
    rowsScreen(scr, { title: 'Advanced graphics', art: true, groups: G2, heads: true, tail: last, below: b, groupHelp: k => `<b>${G2[k].title}</b>` });
  }
  function setupScreen(scr) {
    const go = scr.items[scr.items.length - 1], info = q(scr.el, '.wk-info'), list = q(scr.el, '.opts'), G2 = grouped(scr, list);
    const open = q(list, '.cs-open'); if (open) { open.dataset.name = 'Edit car setup'; open.dataset.sub = q(open, 'small').textContent; open.className = 'opt way'; open.innerHTML = '<span data-label>Edit car setup</span>' + ic('chR', 'arrow'); }
    toTile(go.el, ic('quick'), 'go start');
    rowsScreen(scr, { title: 'Race setup', lines: 1, groups: G2, heads: true, tail: [go], below: info, groupHelp: k => `<b>${G2[k].name}</b>` });
  }
  // the race that waits: the driver, and what has been set
  function raceInfo(e, d) {
    const t = d.team, dr = t.drivers[d.driver]; colours(e, t);
    const g = qa(e, '.wk-grid > div').map(x => `<div><span>${q(x, 'span').textContent}</span><b>${nice(q(x, 'b').textContent)}</b></div>`).join('');
    const tr = d.track;
    e.innerHTML = `<div class="ri-a">${tr ? `<div class="ri-m">${mini(tr.id)}</div><div><b>${tr.name}</b><span>${tr.country}</span></div>` : `<div class="ri-m">${ic('champ')}</div><div><b>${F1.Tracks.DEFS.length} rounds</b><span>The whole calendar</span></div>`}</div>`
      + (d.kind === 'spectate' ? `<div class="ri-a"><div class="ri-m">${ic('spectate')}</div><div><b>Spectating</b><span>Every car, every camera</span></div></div>` : `<div class="ri-a"><div class="ri-m">${badge(t)}</div><div><b>${dr[0]} ${dr[1]}</b><span>${t.name}, number ${dr[3]}</span></div></div>`) + `<div class="ri-g">${g}</div>`;
  }
  function carSetupScreen(scr) {
    const last = scr.items.slice(-2), panel = q(scr.el, '.cs-panel'), G2 = grouped(scr, q(scr.el, '.opts'), 'Preset'), pre = G2.shift(), forWhat = q(scr.el, '.cs-for');
    G2[0].els.unshift(...pre.els); G2[0].items.unshift(...pre.items);
    toTile(last[0].el, icon('undo'), 'reset'); toTile(last[1].el, ic('check'), 'go start');
    G2.forEach(g => { g.title = g.name; });
    const r = rowsScreen(scr, { title: 'Car setup', lines: 1, groups: G2, heads: true, tail: last, below: panel, help: () => '', groupHelp: () => '' });
    r.help.remove(); if (forWhat) r.left.insertBefore(h('div', 'for', forWhat.textContent), panel);
  }
  function keysScreen(scr) {
    const last = scr.items.slice(-2), rows = scr.items.slice(0, -2);
    toTile(last[0].el, icon('undo'), 'reset'); toTile(last[1].el, icon('back'), 'back');
    rows.forEach(i => { i.el.classList.add('kmr'); });
    rowsScreen(scr, { title: 'Keyboard', lines: 1, art: true, groups: [{ name: 'Keys', items: rows }], tail: last, help: () => '<p>Choose an action and press the key you want for it. Esc leaves it as it was.</p>', keys: [['UD', 'Select'], ['ENTER', 'Change'], ['ESC', 'Back']] });
  }
  function controlsScreen(scr) {
    const el = scr.el, g = q(el, '.ctl-grid'), S2 = [];
    // the lists by what one drives with: the keyboard's, the pad's, the finger's
    for (const c of g.children) { let cur = null; for (const e of [...c.children]) { if (e.classList.contains('crumbs')) { cur = { t: nice(e.textContent), rows: [] }; S2.push(cur); } else if (cur) cur.rows.push(e); } }
    const col = h('div', 'rows rd'), wheel = S2.findIndex(s => /wheel/i.test(s.t)); if (wheel >= 0) S2.splice(wheel, 1);
    S2.forEach(s => { const d = h('section', '', `<div class="rw-h">${s.t}</div>`); s.rows.forEach(r => d.appendChild(r)); col.appendChild(d); });
    const strip = h('div', 'strip'); [['keyboard', ''], ['controls', ''], [null, 'back']].forEach(([i, c], k) => { toTile(scr.items[k].el, i ? ic(i) : icon('back'), c); strip.appendChild(scr.items[k].el); });
    q(el, '.menu-wrap').remove(); say(el, { title: 'Controls', text: 'Every key can be changed. A gamepad or a racing wheel works as soon as it is used.' });
    el.classList.add('rw'); el.appendChild(col); el.appendChild(strip); scr.nav = 'h'; scr.top = false;
    if (!q(el, '.foot')) el.appendChild(h('div', 'foot')); prompts(scr, [['LR', 'Select'], ['ENTER', 'Confirm'], ['ESC', 'Back']]);
    const old = scr.onKey; scr.onKey = c => { if (old && old(c)) return true; const d = c === 'ArrowUp' || c === 'KeyW' ? -1 : c === 'ArrowDown' || c === 'KeyS' ? 1 : 0; if (d) col.scrollBy(0, d * 80); return !!d; };
  }
  function wheelScreen(scr) {
    const L = qa(scr.el, '.opts'), dev = q(scr.el, '.wh-dev'), last = scr.items[scr.items.length - 1], G2 = [{ name: 'Device', items: [], els: [] }, ...grouped(scr, L[1])].filter(Boolean);
    const HELP = { calibrate: 'Centre, both locks and each pedal, one after the other.', 'button mapping': 'Which button on the wheel does what.', 'test force direction': 'A pull to the right, then to the left, at a quarter of the force. If it goes left first, turn Invert on.', 'reset to defaults': 'Every value below as it came. The calibration and the buttons stay.' };
    for (const i of scr.items.slice(0, -1)) if (L[0].contains(i.el)) { const t = q(i.el, 'span'); if (i.el.classList.contains('btn')) asRow(i.el, HELP[t.textContent.toLowerCase()] || (/force/i.test(t.textContent) ? 'Needs Chrome or Edge. The browser asks which device to use.' : '')); G2[0].items.push(i); G2[0].els.push(i.el); }
    const G3 = G2.filter(g => g.items.length); G3.forEach(g => { g.title = nice(g.name); });
    toTile(last.el, icon('back'), 'back');
    const none = dev.classList.contains('none');
    if (!G3.length) { // nothing to set: no wheel
      say(scr.el, { title: 'Wheel' }).appendChild(dev); q(scr.el, '.menu-wrap').remove(); { const w = h('div', 'art on big'); scr.el.appendChild(w); liveWheel(w, () => ({})); } const s = h('div', 'strip'); s.appendChild(last.el); scr.el.appendChild(s); scr.el.classList.add('rw'); scr.nav = 'h'; prompts(scr, [['ENTER', 'Back']]); return;
    }
    rowsScreen(scr, { title: 'Wheel', wheel: () => ({}), groups: G3, heads: true, tail: [last], below: dev, groupHelp: () => '' });
  }
  function wheelMapScreen(scr) {
    const L = qa(scr.el, '.opts'), last = scr.items[scr.items.length - 1], c = q(scr.el, '.wm-cap'), G2 = [...grouped(scr, L[0]), ...grouped(scr, L[1])];
    G2.forEach(g => { g.items = g.items.filter(i => i !== last); g.els = g.els.filter(e => e !== last.el); g.title = nice(g.name); });
    toTile(last.el, ic('check'), 'back');
    rowsScreen(scr, { title: 'Button mapping', lines: 1, wheel: () => { const it = scr.items[UI2().UI.focus], n = it && it.act; return { pedals: false, lit: n === 'gearUp' ? 'up' : n === 'gearDown' ? 'down' : null }; }, groups: G2, heads: true, tail: [last], below: c, help: () => '<p>Choose an action, then press the button on the wheel for it.</p>', groupHelp: () => '<p>Choose an action, then press the button on the wheel for it.</p>', keys: [['QE', 'Group'], ['UD', 'Select'], ['ENTER', 'Map'], ['BKSP', 'Clear'], ['ESC', 'Back']] });
  }
  function wheelCalScreen(scr) {
    const el = scr.el, w = q(el, '.wc'), st = q(w, '.wc-steps'), s = say(el, { title: 'Calibrate' });
    const box = h('div', 'wc'); ['.wc-t', '.wc-s', '.wc-hold'].forEach(x => box.appendChild(q(w, x))); s.appendChild(box); const live = q(w, '.wc-live');
    q(el, '.menu-wrap').remove(); const b = h('div', 'rows rd'); b.appendChild(live); el.appendChild(b); const p = h('div', 'strip wcs'); p.appendChild(st); el.appendChild(p); el.classList.add('rw');
    [...st.children].forEach((x, k) => { x.textContent = nice(x.textContent); x.dataset.k = k; });
    if (!compact()) { const a = h('div', 'art on big'); el.appendChild(a); liveWheel(a, () => { const k = [...st.children].findIndex(x => x.classList.contains('on')); return { dead: false, show: [null, 'left', 'right', 'thr', 'brk', 'clu', null][k] }; }); }
    prompts(scr, [['ENTER', 'Confirm or skip'], ['ESC', 'Cancel']]);
  }

  // ================= the other screens =================
  // a screen without the race's header still carries the name, and where one is
  const PLACE = { settings: 'Options', gfxadv: 'Options', controls: 'Options', keys: 'Options', wheel: 'Options', wheelcal: 'Options', wheelmap: 'Options' };
  function every(scr) {
    const el = scr.el; qa(el, '.m-bar .m-btn').forEach(b => { for (const n of b.childNodes) if (n.nodeType === 3) n.textContent = nice(n.textContent); });
    if (q(el, '.hdr') || q(el, '.hub-top') || /^(title|loading)$/.test(scr.id)) return;
    const c = q(el, '.crumbs'), t = PLACE[scr.id] || (c && !/standings|results|quali/.test(scr.id) ? '' : c ? c.textContent.split('/').map(x => place(x.trim())) : '');
    el.prepend(h('div', 'hdr', `<div class="hd-l"><div class="hd-mark">${mark(false)}</div>${t ? `<div class="hd-ev"><b>${[].concat(t)[0]}</b>${Array.isArray(t) && t[1] ? `<span>${t.slice(1).join(', ')}</span>` : ''}</div>` : ''}</div>`));
  }
  // names come in capitals from the game: a circuit gets its own spelling back
  const place = s => { const d = F1.Tracks.DEFS.concat(F1.Tracks.REAL || []).find(x => x.name.toUpperCase() === s.toUpperCase()); return d ? d.name : nice(s); };
  const ask = (scr, t) => scr.el.appendChild(h('div', 'ask', t));
  const drop = scr => ['.wk-body', '.menu-wrap', '.stage:not(.keep)'].forEach(s => { const e = q(scr.el, ':scope > ' + s); if (e) e.remove(); });
  const listed = u => (u ? `<ul class="say-l">${qa(u, 'li').map(x => `<li>${x.innerHTML}</li>`).join('')}</ul>` : '');
  // actions of a finished screen, as tiles
  const ACT = [[/^(race again|restart|watch another)/i, 'restart', 'go'], [/^(continue|next round|keep driving|resume|contract offers|start|go to|next)/i, 'quick', 'go'], [/replay/i, 'replay'], [/save race/i, 'save'], [/^(main menu|quit|save and quit|stop|end)/i, 'quit'], [/settings/i, 'settings2'], [/controls/i, 'controls']];
  function actions(scr, L) {
    const s = h('div', 'strip'); let gone = false;
    (L || scr.items).forEach(it => { const t = it.el.textContent.trim(), a = ACT.find(x => x[0].test(t)) || [0, 'quick']; const first = !gone && a[2]; if (first) gone = true; toTile(it.el, a[1] === 'settings2' ? ic('aids') : ic(a[1]), first ? 'go' : ''); s.appendChild(it.el); });
    scr.el.appendChild(s); scr.nav = 'h'; return s;
  }

  function titleScreen(scr) {
    const s = q(scr.el, '.stage'), p = q(s, '.press'), b = q(s, '.brand'); s.classList.add('keep');
    b.innerHTML = mark(true); p.textContent = nice(p.textContent).replace(/enter/, 'Enter').replace(/ a$/, ' A');
  }
  // two or three ways, each a wide tile; what it means stands at the top left
  function choices(scr, o) {
    const s = h('div', 'strip');
    scr.items.forEach((it, k) => {
      const c = it.el, t = q(c, 'h3');
      if (!t) { toTileText(c, icon('forward'), 'Skip'); c.classList.add('skip'); s.appendChild(c); after(it, () => { say(scr.el, { title: 'Skip', text: 'Go to the main menu and set things up yourself.' }); }); return; }
      const d = { title: t.textContent, tag: q(c, '.tag').textContent, text: q(c, 'p').innerHTML, more: (q(c, '.keys-big') ? `<div class="kb">${qa(q(c, '.keys-big'), 'span').map(x => `<span class="key">${x.textContent}</span>`).join('')}</div>` : '') + listed(q(c, 'ul')) };
      face(c, o.pic(k), d.title, d.tag, 'wide' + (o.cls ? ' ' + o.cls(k) : '')); if (o.dress) o.dress(c, k);
      after(it, () => { say(scr.el, d); if (o.focus) o.focus(k); }); s.appendChild(c);
    });
    drop(scr); scr.el.appendChild(s); ask(scr, o.ask); scr.nav = 'h'; scr.el.classList.add('ch');
  }
  const toTileText = (c, pic, name) => { c.className = 'nt'; c.innerHTML = `<div class="tf">${pic}<div class="tn"><span data-label>${name}</span></div></div>`; };
  const modeScreen = scr => { choices(scr, { ask: 'How should the car drive?', pic: k => ic(k ? 'controls' : 'bolt') }); prompts(scr, [['LR', 'Select'], ['ENTER', 'Confirm'], ['ESC', 'Back']]); };
  const welcomeScreen = scr => { choices(scr, { ask: 'Welcome. How do you like to race?', pic: k => ic(['help', 'bolt', 'controls'][k]) }); prompts(scr, [['LR', 'Select'], ['ENTER', 'Start']]); };
  function offersScreen(scr) {
    const T = F1.Data.TEAMS, of = c => T.find(t => t.name === c), names = scr.items.map(i => q(i.el, 'h3').textContent);
    choices(scr, { ask: plain(q(scr.el, '.pg-t').textContent), pic: k => badge(of(names[k]) || T[0]), cls: () => 'offer', dress: (c, k) => colours(c, of(names[k]) || T[0]), focus: k => { const t = of(names[k]); if (t) photo(scr, t); } });
    scr.el.classList.add('cars'); prompts(scr, [['LR', 'Select'], ['ENTER', 'Sign'], ['ESC', 'Save and quit']]);
  }

  // ---------- the generator: the circuit in the picture is the one being made ----------
  const STY = { 'Harbour City': 'city', Parkland: 'park', 'Mountain Pass': 'hill', 'Modern Autodrome': 'modern', 'Classic Layout': 'gen' };
  function genTabs2(scr, L) { const g = q(scr.el, '.gx-tabs'); g.classList.add('gt'); L.appendChild(g); }
  function genScreen(scr) {
    const el = scr.el, st = q(el, '.gx-stage'), rail = q(el, '.gx-rail'), L = h('div', 'say gen'), strip = h('div', 'strip'), rows = h('div', 'gx-rows'), flow = F1.Game.flow;
    const name = q(st, 'h2'), sub = q(st, '.country'), stats = q(st, '.stats'), ai = q(st, '.gen-ai'), cv = q(st, '.gx-map canvas'), map = q(st, '.gx-map'), recent = q(st, '.gx-recent');
    name.className = 'say-t'; genTabs2(scr, L); L.appendChild(name); L.appendChild(sub); L.appendChild(stats); L.appendChild(rows); L.appendChild(ai);
    Object.defineProperty(cv, 'isConnected', { value: false });
    const items = scr.items, by = c => items.find(i => i.el.classList.contains(c)), tile = (it, pic, cls) => { const nm = q(it.el, '.nm'); it.el.className = 'nt' + (cls ? ' ' + cls : ''); const keep = q(it.el, '.sub'); const t = h('div', 'tf', pic), n = h('div', 'tn'); n.appendChild(nm); if (keep) { keep.className = 'sub ts'; n.appendChild(keep); } t.appendChild(n); it.el.textContent = ''; it.el.appendChild(t); };
    let gap = false;
    for (const it of items) {
      const e = it.el;
      if (e.classList.contains('gx-style')) { const n = q(e, 'b').textContent, s = q(e, 'small').textContent; e.classList.add('nt'); e.innerHTML = `<div class="tf">${ic(STY[n] || 'gen')}<div class="tn">${n}</div></div>`; it.left = it.right = undefined; e.dataset.sub = s; strip.appendChild(e); } else if (e.classList.contains('gx-seed')) {
        if (!gap) { strip.appendChild(h('i', 'gap')); gap = true; }
        const lt = it.left, rt = it.right, a = q(e, '.ar-l'), b = q(e, '.ar-r'), lab = q(e, 'label'); it.step = d => { (d < 0 ? lt : rt)(); F1.Audio.ui.tick(); }; it.left = it.right = undefined;
        e.classList.add('nt'); a.innerHTML = ic('chL'); b.innerHTML = ic('chR'); const t = h('div', 'tf'); t.appendChild(a); t.appendChild(lab); t.appendChild(b); e.appendChild(t);
        a.addEventListener('click', x => { x.stopPropagation(); it.step(-1); }); b.addEventListener('click', x => { x.stopPropagation(); it.step(1); }); strip.appendChild(e);
      } else if (e.classList.contains('li')) {
        const f = q(e, '.flag').textContent, go = e.classList.contains('gx-go'); if (!go) qa(e, '.sub').forEach(x => x.remove()); tile(it, ic({ NEW: 'dice', KEEP: 'save', AI: 'brain', MIX: /sector/i.test(e.textContent) ? 'sector' : 'reroll', GO: 'quick' }[f] || 'gen'), go ? 'gx-go go' : ''); if (!gap) { strip.appendChild(h('i', 'gap')); gap = true; } strip.appendChild(e);
      } else { rows.appendChild(e); it.row = e._d; const lk = e.children[2]; if (lk && e.classList.contains('opt')) { lk.classList.add('lk'); lk.setAttribute('aria-label', 'Lock'); lk.innerHTML = ic('unlock') + ic('lock'); } }
    }
    // (rows still to come may bring more than items: headings, a lock beside each, buttons)
    [...rail.children].forEach(c => rows.appendChild(c)); if (!rows.children.length) rows.remove(); else el.classList.add('has-rows');
    strip.style.setProperty('--n', strip.querySelectorAll('.nt').length - 1);
    drop(scr); el.appendChild(L); el.appendChild(strip); if (recent) { recent.classList.add('rc'); el.appendChild(recent); }
    st.className = 'gx-off'; el.appendChild(st);
    const words = s => (s === s.toUpperCase() ? s.toLowerCase().replace(/(^|[\s(-])(\p{L})/gu, (m, a, b) => a + b.toUpperCase()).replace(/ Seed (\d)/, ' seed $1').split('  /  ').join(', ').replace(/ \/ /g, ', ') : s), aiS = q(ai, 'span');
    const plainly = (e, f) => { const v = f(e.textContent); if (v !== e.textContent) e.textContent = v; }, calm = () => { plainly(aiS, nice); plainly(sub, words); qa(stats, 'b').forEach(b => { const m = /^([\d.]+) ?(km|m)$/i.exec(b.textContent); if (m && !b.children.length) b.innerHTML = `${m[1]}<small>${m[2].toLowerCase()}</small>`; }); }; calm(); [aiS, sub, stats].forEach(e => new MutationObserver(calm).observe(e, { childList: true, characterData: true, subtree: true }));
    const seen = () => {
      el.classList.contains('has-rows') ? fit(name, 3.5, 1) : fit(name, 5, 2);
      const busy = map.classList.contains('busy'); el.classList.toggle('busy', busy);
      if (busy) night(0.45); else if (flow.track) { night(0); show(flow.track); }
    };
    new MutationObserver(seen).observe(name, { childList: true, characterData: true, subtree: true }); new MutationObserver(seen).observe(map, { attributes: true, attributeFilter: ['class'] });
    G.requestAnimationFrame(seen);
    scr.nav = 'spatial';
    const old = scr.onKey, seed = by('gx-seed');
    scr.onKey = c => { if (old && old(c)) return true; if (items[UI2().UI.focus] === seed) { const d = c === 'ArrowUp' || c === 'KeyW' ? 1 : c === 'ArrowDown' || c === 'KeyS' ? -1 : 0; if (d) { seed.step(d); return true; } } return false; };
    prompts(scr, [['LR', 'Select'], ['0-9', 'Seed'], ['R', 'New'], ['F', 'Save'], ['TAB', 'Saved'], ['ENTER', 'Confirm'], ['ESC', 'Back']].filter(p => !F1.Game.usingPad || !/^(0-9|R|F|TAB)$/.test(p[0])));
  }
  // a saved circuit's outline as a circuit the stage can draw
  function outline(m) {
    if (OWN[m.id]) return; const P = Array.isArray(m.pts[0]) ? [].concat(...m.pts) : m.pts, n = P.length / 2, tr = { N: n, x: [], y: [], z: [], ds: m.km * 1000 / n, L: m.km * 1000, sectors: null, drs: [], apexes: [], plain: true };
    for (let i = 0; i < n; i++) { tr.x.push(P[i * 2]); tr.y.push(P[i * 2 + 1]); tr.z.push(0); } OWN[m.id] = tr;
  }
  const savedMaps = () => { try { const L = JSON.parse(localStorage.getItem('slip_maps') || '[]'); return Array.isArray(L) ? L.filter(m => m && m.id && Array.isArray(m.pts)) : []; } catch (e) { return []; } };
  function genSavedScreen(scr) {
    const el = scr.el, act = q(el, '.gx-act'), empty = q(el, '.gx-empty'), F = F1.Profile, tabs = q(el, '.gx-tabs'); void F;
    if (empty) {
      const it = scr.items[0]; toTileText(it.el, ic('gen'), 'Open the generator'); const s = h('div', 'strip'); s.appendChild(it.el); drop(scr);
      const L = say(el, { title: 'No saved circuits', text: q(empty, 'p').textContent }); L.prepend(tabs); tabs.classList.add('gt'); el.appendChild(s); scr.nav = 'h'; prompts(scr, [['ENTER', 'Open'], ['TAB', 'Create'], ['ESC', 'Back']]); return;
    }
    const maps = savedMaps(), s = h('div', 'strip'); act.classList.add('ga');
    qa(act, '.m-btn').forEach((b, k) => { const t = b.textContent; b.className = b.className.replace('m-btn', 'gb'); b.innerHTML = `<span class="key">${['T', 'N', 'X'][k]}</span><span data-label>${t}</span>`; });
    scr.items.forEach((it, k) => {
      const e = it.el, m = maps[k] || {}, b = q(e, 'b'), sm = qa(e, 'small').map(x => x.textContent), c = q(e, 'canvas'), n = h('div', 'tn'), t = h('div', 'tf', m.pts ? miniPts(m.pts) : ic('gen'));
      n.appendChild(b); t.appendChild(n); if (m.pts) outline(m); e.className = 'nt ctr'; e.textContent = ''; e.appendChild(t); c.hidden = true; e.appendChild(c);
      after(it, () => { const p = (sm[1] || '').split('/').map(x => x.trim()); const L = say(el, { title: b.textContent || m.name, max: 5, text: nice(sm[0].split('/')[0].trim()) + ', seed ' + m.seed, facts: [[parseFloat(p[0]).toFixed(2), 'km', 'Length'], [parseInt(p[1], 10), '', 'Corners'], /\d:\d/.test(p[2]) ? [p[2], '', 'Your best lap'] : null], more: `<p class="gx-k">${nice((sm[2] || '').replace(/^AI: /, 'AI '))}</p>` }); L.prepend(tabs); L.appendChild(act); if (m.pts) show(m.id); });
      s.appendChild(e);
    });
    tabs.classList.add('gt'); drop(scr); el.appendChild(s); scr.nav = 'h';
    prompts(scr, [['LR', 'Select'], ['ENTER', 'Race'], ['TAB', 'Create'], ['ESC', 'Back']]);
  }

  // ---------- the player's record ----------
  function profileScreen(scr) {
    const el = scr.el, t = q(el, '.pf-tbl'), tro = q(el, '.pf-tro'), st = qa(el, '.pf-stats > div').map(d => [q(d, 'b').textContent, '', q(d, 'span').textContent]), F = st.map(f => (/\//.test(f[0]) ? [f[0].split('/')[0].trim(), 'of ' + f[0].split('/')[1].trim(), f[2]] : /km/i.test(f[2]) ? [f[0], 'km', 'Driven'] : f));
    const strip = h('div', 'strip pfs'), b = scr.items[0]; toTile(b.el, icon('back'), 'back'); strip.appendChild(b.el);
    qa(tro, ':scope > div').sort((x, y) => y.classList.contains('got') - x.classList.contains('got')).forEach(d => { const w = d.classList.contains('got'), e = h('div', 'nt tro' + (w ? ' got' : ''), `<div class="tf">${ic('trophy')}<div class="tn">${q(d, 'b').innerHTML}<span class="ts">${q(d, 'span').innerHTML}</span></div></div>`); strip.appendChild(e); });
    qa(t, 'th').forEach(x => { x.textContent = nice(x.textContent); });
    drop(scr); say(el, { title: 'Driver profile', facts: F }); t.className = 'beside tbl'; el.appendChild(t); el.appendChild(strip); scr.nav = 'h'; scr.top = false; el.classList.add('pfl');
    const keys = c => { const u = c === 'ArrowUp' || c === 'KeyW' ? -1 : c === 'ArrowDown' || c === 'KeyS' ? 1 : 0, l = c === 'ArrowLeft' || c === 'KeyA' ? -1 : c === 'ArrowRight' || c === 'KeyD' ? 1 : 0; if (u) t.scrollBy({ top: u * 120, behavior: 'smooth' }); if (l) strip.scrollBy({ left: l * 400, behavior: 'smooth' }); return !!(u || l); }; scr.onKey = keys;
    if (!q(el, '.foot')) el.appendChild(h('div', 'foot')); prompts(scr, [['UD', 'Circuits'], ['LR', 'Trophies'], ['ENTER', 'Back']]);
  }

  // ---------- loading ----------
  function loadScreen(scr) {
    const el = scr.el, L = q(el, '.ld-left'), k = q(el, '.ld-3d'), F = q(el, '.ld-foot'), s = q(L, '.ld-session'), c = q(L, '.ld-country'), g = q(L, '.ld-track'), d = q(L, '.ld-driver');
    if (k) k.remove(); q(el, '.ld-num').remove(); const f = q(el, '.ld-fade'); if (f) f.remove();
    const [a, b] = qa(s, 'span').map(x => nice(x.textContent).replace(/\bq(\d)/i, 'Q$1')); s.innerHTML = `<div class="hd-mark">${mark(false)}</div><div class="hd-ev"><b>${a}</b><span>${b || ''}</span></div>`; s.className = 'ld-session hdr';
    const fl = q(c, '.flag'); if (fl) fl.remove(); { const id = F1.Game.flow && F1.Game.flow.track, def = F1.Tracks.DEFS.concat(F1.Tracks.REAL || []).find(x => x.name === g.textContent) || (id && F1.Tracks.byId(id)); if (def) { c.textContent = def.country; show(def.id); } else c.textContent = nice(c.textContent); }
    qa(L, '.ld-stats > div').forEach(x => { const b = q(x, 'b'), s = q(x, 'span'); if (/--:/.test(b.textContent)) { x.remove(); return; } /* (no lap driven here yet) */ s.textContent = nice(s.textContent); if (b.classList.contains('ld-km')) { const n = h('span', 'ld-km', b.textContent); b.className = ''; b.textContent = ''; b.appendChild(n); b.appendChild(h('small', '', 'km')); s.textContent = 'Length'; } });
    const T = F1.Data.TEAMS, dn = q(d, 'b').textContent, of = T.find(t => t.drivers.some(x => (x[0] + ' ' + x[1]).toUpperCase() === dn.toUpperCase())), me = of && of.drivers.find(x => (x[0] + ' ' + x[1]).toUpperCase() === dn.toUpperCase());
    if (of) { colours(d, of); d.innerHTML = `${badge(of)}<span><b>${me[0]} ${me[1]}</b><small>${of.name}, number ${me[3]}</small></span>`; }
    const tip = q(F, '.ld-tip'), lbl = tip && q(tip, '.lbl'); if (lbl) lbl.remove();
    el.prepend(s); g.classList.add('say-t'); L.classList.add('say'); G.requestAnimationFrame(() => fit(g, 6.5, 3));
  }

  // ---------- pause, and what stands after a session ----------
  const infoFacts = e => qa(e, '.sm-r').map(r => { const l = q(r, 'span').textContent, v = q(r, 'b').textContent.trim(), m = /^(\S+) \/ (\S+)$/.exec(v); return m ? [m[1], 'of ' + m[2], l] : [nice(v).replace(/^p(?=\d)/i, 'P'), '', l]; }).filter(f => !/^--:/.test(f[0])); // (no lap driven yet: nothing to say about it)
  function pauseScreen(scr) {
    const info = q(scr.el, '.pause-info'), t = q(info, '.sm-t').textContent; const F = infoFacts(info), where = q(scr.el, '.crumbs').textContent;
    info.remove(); const its = scr.items; its.forEach(i => { i.el.innerHTML = `<span>${i.el.textContent}</span>`; }); drop(scr);
    say(scr.el, { title: 'Paused', text: /^WATCHING/.test(t) ? 'Watching ' + nice(t.slice(8).trim()) : place(where), facts: F }); actions(scr); scr.el.classList.add('over');
    if (!q(scr.el, '.foot')) scr.el.appendChild(h('div', 'foot')); prompts(scr, [['LR', 'Select'], ['ENTER', 'Confirm'], ['ESC', 'Resume']]);
  }
  function ttendScreen(scr) {
    const F = qa(scr.el, '.pf-stats > div').map(d => [q(d, 'b').textContent, '', q(d, 'span').textContent]), tip = q(scr.el, '.db-tip'), where = q(scr.el, '.crumbs').textContent; drop(scr);
    const best = F.find(f => /today/i.test(f[2])); say(scr.el, { title: 'Session complete', text: place(where), facts: F.map(f => (f === best && /\d/.test(f[0]) ? [f[0], '', f[2], 'go'] : f)), more: tip ? `<p class="tip">${tip.innerHTML}</p>` : '' });
    actions(scr); scr.el.classList.add('over'); if (!q(scr.el, '.foot')) scr.el.appendChild(h('div', 'foot')); prompts(scr, [['LR', 'Select'], ['ENTER', 'Confirm'], ['ESC', 'Back']]);
  }
  function table(scr) {
    const t = q(scr.el, '.res-scroll'); qa(t, 'th').forEach(x => { x.textContent = nice(x.textContent); });
    qa(t, 'tr').forEach(r => { const c = r.children[1]; if (!c || c.tagName !== 'TD') return; const s = q(c, '.sw'), n = c.textContent.trim(), m = n.split(' '); if (r.classList.contains('cutline')) return; const last = m.length > 1 ? m.pop() : m[0]; c.innerHTML = `<i class="sw" style="${s ? s.getAttribute('style') : ''}"></i>${m.length && m[0] !== last ? m.map(w => (w === w.toUpperCase() && w.length > 2 ? nice(w) : w)).join(' ') + ' ' : ''}<b>${last === last.toUpperCase() ? nameCase(last) : last}</b>`; });
    const H = qa(t, 'th').map(x => x.textContent.toLowerCase().replace(/\W+/g, '')); qa(t, 'tr').forEach(r => { if (r.children.length === H.length) [...r.children].forEach((c, k) => c.classList.add('c-' + H[k])); });
    qa(t, 'td').forEach(c => { if (!c.children.length && /^(FASTEST|NO TIME|\+\d+ LAPS?)$/.test(c.textContent.trim())) c.textContent = nice(c.textContent.trim()); else if (/^--:/.test(c.textContent.trim())) c.textContent = '-'; });
    t.style.setProperty('--n', qa(t, 'tbody tr').length || qa(t, 'tr').length - 1); t.classList.add('beside', 'tbl'); return t;
  }
  const nameCase = s => { for (const t of F1.Data.TEAMS) for (const d of t.drivers) if (d[1].toUpperCase() === s) return d[1]; return nice(s); };
  const debrief = d => { if (!d) return ''; const L = qa(d, '.db-l > span').map(x => `<li>${x.innerHTML}</li>`).join(''), pb = q(d, '.db-pb'), tip = q(d, '.db-tip'), tr = qa(d, '.db-tro'); return (L ? `<ul class="say-l">${L}</ul>` : '') + (pb ? '<p class="pb">Best result at this circuit</p>' : '') + tr.map(x => `<div class="won">${ic('trophy')}<div><b>${[...x.childNodes].filter(n => n.nodeType === 3).map(n => n.textContent).join('')}</b><span>${q(x, 'span').innerHTML}</span></div></div>`).join('') + (tip ? `<p class="tip">${tip.innerHTML.replace(/^Tip: ([a-z])?/, (all, x) => (x || '').toUpperCase())}</p>` : ''); };
  function finish(scr, o) {
    const t = table(scr), its = scr.items; drop(scr); const e = say(scr.el, o); if (o.cls) e.classList.add(o.cls); scr.el.appendChild(t); actions(scr, its); scr.el.classList.add('over', 'fin'); scr.top = false;
    if (!q(scr.el, '.foot')) scr.el.appendChild(h('div', 'foot')); prompts(scr, [['UD', 'Scroll'], ['LR', 'Select'], ['ENTER', 'Confirm']]);
  }
  function resultsScreen(scr) {
    const el = scr.el, d = q(el, '.debrief'), me = q(el, 'tr.me'), pods = [1, 2, 3].map(k => q(el, '.pod.p' + k)).filter(Boolean);
    const pod = `<ol class="pod3">${pods.map((p, k) => `<li class="${p.classList.contains('me') ? 'me' : ''}"><b>${k + 1}</b><i style="background:${p.style.getPropertyValue('--tc')}"></i><span>${q(p, '.pd').textContent}</span></li>`).join('')}</ol>`;
    const first = d && q(d, '.db-l > span'); let title = 'Race result', text = '', big = '';
    if (first && me) { const s = first.textContent, m = /^P(\d+) from P(\d+)(?:, (.*))?/.exec(s); if (m) { title = 'P' + m[1]; text = `From P${m[2]} on the grid${m[3] ? ', ' + m[3] : ''}`; big = 'pos'; } else { title = 'Did not finish'; text = s.replace(/^Did not finish f/, 'F'); } first.remove(); }
    finish(scr, { title, text, cls: big, max: big ? 10 : 6, more: pod + debrief(d) });
  }
  function qualiScreen(scr) {
    const t = q(scr.el, '.h1').textContent.replace(/\s+/g, ' '), me = q(scr.el, 'tr.me'), out = me && me.classList.contains('out'), cut = q(scr.el, 'tr.cutline'), name = /Q\d/.exec(t);
    const p = me ? me.children[0].textContent.trim() : '', best = me ? me.children[3].textContent.trim() : '', gap = me ? me.children[4].textContent.trim() : '';
    finish(scr, { title: me ? 'P' + p : nice(t), cls: me ? 'pos' : '', max: me ? 10 : 6, text: `${name ? 'Qualifying ' + name[0] : 'Free practice'}${me && cut ? (out ? '. You are out: this is where you start.' : '. You go through.') : ''}`, facts: me && /\d/.test(best) ? [[best, '', 'Best lap'], /^\+/.test(gap) ? [gap, 's', 'To the fastest'] : null] : [] });
  }
  function standingsScreen(scr) {
    const ch = q(scr.el, '.summary.champ'), ds = qa(scr.el, '.debrief'), me = q(scr.el, 'tr.me'); let o;
    if (ch) { const w = q(ch, '.ch-nm').textContent, tm = q(ch, '.ch-tm').textContent.split('/').map(x => x.trim()); o = { title: w, text: `World Champion, ${nice(tm[1] || '')}`, more: ds.map(debrief).join('') }; } else o = { title: me ? 'P' + me.children[0].textContent.trim() : 'Standings', cls: me ? 'pos' : '', max: me ? 10 : 6, text: 'In the drivers’ standings', facts: me ? [[me.lastElementChild.textContent.trim(), '', 'Points']] : [], more: ds.map(debrief).join('') };
    finish(scr, o);
    // the next round, by its circuit
    const it = scr.items[0], s = q(it.el, '[data-label]'), m = s && /^next round\s+(.*)$/i.exec(s.textContent); if (m) { const d = F1.Tracks.DEFS.find(x => x.name.toUpperCase() === m[1].toUpperCase()); if (d) { it.el.classList.add('wide'); const f = q(it.el, '.tf'); q(f, '.ic').outerHTML = mini(d.id); s.textContent = d.name; q(it.el, '.tn').appendChild(h('span', 'ts', 'Next round')); } }
  }

  // ---------- the generator, its places as pictures: js/genmenu.js says what there is ----------
  const mixC = (a, b, t) => { const v = s => [1, 3, 5].map(i => parseInt((s.length === 4 ? s.replace(/[0-9a-f]/gi, '$&$&') : s).slice(i, i + 2), 16)), p = v(a), r = v(b); return `rgb(${p.map((x, i) => Math.round(x + (r[i] - x) * t)).join(',')})`; };
  const isNight = p => p.hour != null && (p.hour >= 20 || p.hour < 5);
  // One place, seen over its circuit to the horizon: what stands there against the sky, and one lap of such a map on
  // the ground. By day in quiet colours; a city at night is lit, and so is its circuit.
  function placePic(cv, p) {
    const W = cv.clientWidth, H = cv.clientHeight, d = Math.min(2, G.devicePixelRatio || 1); if (!W || !H) return;
    cv.width = Math.round(W * d); cv.height = Math.round(H * d);
    const g = cv.getContext('2d'); g.setTransform(d, 0, 0, d, 0, 0);
    let s = 7; for (const c of p.id) s = (s * 31 + c.charCodeAt(0)) % 99991; const rnd = () => (s = (s * 48271) % 2147483647) / 2147483647;
    const B = p.back, lit = isNight(p), hz = H * (lit ? 0.48 : 0.4), u = H / 100;
    const poly = (f, ...P) => { g.fillStyle = f; g.beginPath(); P.forEach((q, i) => g[i ? 'lineTo' : 'moveTo'](q[0], q[1])); g.fill(); }, box = (f, x, y, w, hh) => { g.fillStyle = f; g.fillRect(x, y, w, hh); };
    const down = (y0, y1, a, b) => { const l = g.createLinearGradient(0, y0, 0, y1); l.addColorStop(0, a); l.addColorStop(1, b); return l; };
    if (p.id === 'any') { // (every place at once, in slices)
      ['#3d5a31', '#8a7350', '#2f5f7a', '#4a5240', '#5b1fc4', '#93845b', '#24391f'].forEach((c, i, L) => { const w = (W + H * 0.4) / L.length, x = i * w - H * 0.4; poly(mixC(c, '#2a2340', 0.42), [x + H * 0.4, 0], [x + H * 0.4 + w + 1, 0], [x + w + 1, H], [x, H]); });
      return;
    }
    box(lit ? down(0, hz, '#120b24', p.id === 'bay' ? '#4b2a8c' : '#8a1f63') : down(0, hz, '#544d6c', '#9c93ad'), 0, 0, W, hz + 1);
    const ground = lit ? '#1c1328' : mixC(B.ground, '#2a2340', 0.3); box(down(hz, H, lit ? '#2b1a3a' : mixC(B.ground, '#a79fbb', 0.22), ground), 0, hz, W, H - hz);
    const far = mixC(B.ground, '#544d6c', 0.55), dark = mixC(B.ground, '#1b1430', 0.55), round = (x, y, r, f) => { g.fillStyle = f; g.beginPath(); g.arc(x, y, r, 0, 6.3); g.fill(); };
    const wavy = (y, a, l, f) => { g.fillStyle = f; g.beginPath(); g.moveTo(0, hz + 1); const o = rnd() * 6; for (let x = 0; x <= W + 2; x += 2) g.lineTo(x, y - a * (0.5 + 0.5 * Math.sin(x / (l * u) + o)) - a * 0.35 * Math.sin(x / (l * 0.37 * u) + o * 2)); g.lineTo(W + 2, hz + 1); g.fill(); };
    if (B.rest === 'towers') {
      // two rows of towers, the far one darker; windows lit, and what they light on the ground before them
      for (const row of [0, 1]) for (let x = -4 * u; x < W;) {
        const w = (row ? 9 + rnd() * 9 : 7 + rnd() * 6) * u, t = (row ? 0.3 + rnd() * 0.56 : 0.42 + rnd() * 0.45) * hz, y = hz - t;
        box(row ? '#191126' : lit ? '#33204f' : far, x, y, w - u, t + 1);
        if (row) {
          box(p.id === 'bay' ? '#3b2f78' : '#5d1e55', x + w - u - 2 * u, y, 2 * u, t); if (rnd() < 0.35) box('#191126', x + w * 0.4, y - 7 * u, u * 0.8, 7 * u);
          const c = p.id === 'bay' ? ['#9fd4ff', '#ffe2ad', '#c9b3ff'] : ['#ffc75e', '#ff6fb8', '#ffe2ad'], st = 3.1 * u;
          for (let yy = y + 2 * u; yy < hz - 2 * u; yy += st) for (let xx = x + 1.4 * u; xx < x + w - 4 * u; xx += st) if (rnd() < 0.5) box(c[Math.floor(rnd() * 3)], xx, yy, 1.5 * u, 1.5 * u);
        }
        x += w + (row && rnd() < 0.3 ? 5 * u : 0);
      }
    } else if (B.rest === 'peaks') {
      for (let i = 0; i < 5; i++) { const x = W * (i + 0.2 + rnd() * 0.5) / 5, t = hz * (0.45 + rnd() * 0.42), w = t * 0.95; poly(mixC(B.ground, '#c9c3d8', 0.25), [x - w, hz + 1], [x, hz - t], [x + w, hz + 1]); poly(dark, [x, hz - t], [x + w, hz + 1], [x + w * 0.15, hz + 1], [x - w * 0.1, hz - t * 0.45]); }
    } else if (B.rest === 'forest') {
      for (const row of [0, 1]) for (let x = -3 * u; x < W + 3 * u; x += (row ? 6 : 5) * u) { const t = (row ? 17 : 23) * u * (0.75 + rnd() * 0.5); poly(row ? dark : mixC(B.ground, '#544d6c', 0.35), [x - 4.4 * u, hz + (row ? 5 : 0) * u], [x, hz - t + (row ? 5 : 0) * u], [x + 4.4 * u, hz + (row ? 5 : 0) * u]); }
    } else if (B.rest === 'trees') {
      wavy(hz - 3 * u, 5 * u, 15, far); for (let x = 0; x < W + 4 * u; x += (5 + rnd() * 5) * u) round(x, hz - 2 * u, (3.4 + rnd() * 3.4) * u, rnd() < 0.5 ? dark : mixC(B.ground, '#1b1430', 0.32));
    } else if (B.rest === 'houses') {
      for (const row of [0, 1]) for (let x = -3 * u; x < W;) { const w = (9 + rnd() * 6) * u, t = (row ? 9 + rnd() * 9 : 17 + rnd() * 12) * u, y = hz - t; box(row ? mixC('#c9a98a', '#2a2340', 0.3) : mixC('#c9a98a', '#544d6c', 0.6), x, y, w, t + 1); poly(row ? mixC('#a4533c', '#2a2340', 0.25) : mixC('#a4533c', '#544d6c', 0.6), [x - u, y], [x + w * 0.5, y - 5 * u], [x + w + u, y]); if (row) for (let xx = x + 2 * u; xx < x + w - 2 * u; xx += 3.4 * u) box('#3a2c3c', xx, y + 3 * u, 1.5 * u, 2.6 * u); x += w + 0.4 * u; }
    } else if (B.rest === 'runways') {
      wavy(hz - u, 3 * u, 22, far); box(dark, W * 0.12, hz - 9 * u, 25 * u, 9.5 * u); g.fillStyle = dark; g.beginPath(); g.ellipse(W * 0.12 + 12.5 * u, hz - 9 * u, 12.5 * u, 5 * u, 0, Math.PI, 0); g.fill(); box(dark, W * 0.74, hz - 21 * u, 3 * u, 22 * u); box('#e8e3f2', W * 0.74 - 2.5 * u, hz - 25 * u, 8 * u, 4 * u);
      poly('rgba(200,195,214,.3)', [W * 0.56, hz], [W * 0.61, hz], [W * 0.42, H], [W * 0.12, H]);
    } else if (p.id === 'dunes') { wavy(hz - 3 * u, 14 * u, 17, mixC(B.ground, '#544d6c', 0.3)); wavy(hz, 7 * u, 11, mixC(B.ground, '#ffffff', 0.12)); } else if (B.water === 'round') { wavy(hz - 2 * u, 16 * u, 14, far); wavy(hz, 6 * u, 9, dark); } else {
      // (a circuit built as one: its grandstand under a roof, and masts)
      wavy(hz - u, 5 * u, 25, far); poly('#e8e3f2', [W * 0.16, hz - 19 * u], [W * 0.8, hz - 15 * u], [W * 0.8, hz - 12.5 * u], [W * 0.16, hz - 16 * u]); poly(dark, [W * 0.2, hz - 12 * u], [W * 0.78, hz - 9 * u], [W * 0.78, hz + 1], [W * 0.2, hz + 1]); for (let i = 0; i < 8; i++) box('#544d6c', W * (0.22 + i * 0.07), hz - 15 * u, u * 0.8, 15 * u);
    }
    const lapAt = B.water === 'side' ? 0.8 : 1;
    if (B.water === 'round') { g.fillStyle = mixC('#2f7396', '#2a2340', 0.2); g.beginPath(); g.ellipse(W * 0.5, hz + (H - hz) * 0.5, W * 0.3, (H - hz) * 0.27, 0, 0, 6.3); g.fill(); }
    if (B.water === 'side') {
      const y = H - (H - hz) * 0.24, w = lit ? '#141c3f' : mixC('#2f7396', '#2a2340', 0.2); g.fillStyle = w; g.beginPath(); g.moveTo(0, H); for (let x = 0; x <= W + 3; x += 3) g.lineTo(x, y - 2.2 * u * Math.sin(x / (15 * u))); g.lineTo(W, H); g.fill();
      if (lit) for (let i = 0; i < W / (3.4 * u); i++) box(['rgba(159,212,255,.55)', 'rgba(255,47,158,.6)', 'rgba(255,226,173,.5)'][i % 3], rnd() * W, y + 3 * u + rnd() * (H - y), (3 + rnd() * 7) * u, 0.9 * u);
    }
    if (lit) for (let i = 0; i < W / (3 * u); i++) box(p.id === 'bay' ? 'rgba(159,212,255,.35)' : 'rgba(255,199,94,.4)', rnd() * W, hz + 2 * u + rnd() * 5 * u, 1.4 * u, 1 * u);
    // the lap, lying on the ground
    const A = p.art; if (!A) return; let mx = 1, my = 1; for (let i = 0; i < A.length; i += 2) { mx = Math.max(mx, A[i]); my = Math.max(my, A[i + 1]); }
    const turn = my > mx * 1.15, ax = turn ? my : mx, ay = turn ? mx : my, y0 = hz + (lit ? 9 : 7) * u, hh = (H * (lit ? 0.93 : 0.92) - y0) * lapAt, w = Math.min(W * (lit ? 0.8 : 0.84), hh * (lit ? 4.6 : 3.4) * ax / ay);
    const P = []; for (let i = 0; i < A.length; i += 2) { const a = (turn ? my - A[i + 1] : A[i]) / ax - 0.5, v = (turn ? A[i] : A[i + 1]) / ay; P.push([W / 2 + a * w * (0.72 + 0.28 * v), y0 + hh * v * (0.72 + 0.28 * v)]); }
    g.beginPath(); P.forEach((q, i) => g[i ? 'lineTo' : 'moveTo'](q[0], q[1])); g.closePath(); g.lineJoin = 'round';
    const line = (c, l) => { g.strokeStyle = c; g.lineWidth = l * u; g.stroke(); };
    if (lit) { g.shadowColor = C.light; g.shadowBlur = 9 * u * d; line('rgba(255,47,158,.75)', 6); g.shadowBlur = 0; line('#fff', 2.6); } else { line('rgba(16,10,26,.6)', 5.4); line('#fff', 2.4); }
  }

  function placesScreen(scr) {
    const el = scr.el, st = q(el, '.gx-stage'), rail = q(el, '.gx-rail'), flow = F1.Game.flow, M = F1.GenMenu, details = rail.classList.contains('gx-more'), items = scr.items;
    const L = h('div', 'say gen'), strip = h('div', 'strip gs'), tiles = h('div', 'gs-p'), acts = h('div', 'gs-a'), rows = h('div', 'gx-rows');
    const name = q(st, 'h2'), sub = q(st, '.country'), stats = q(st, '.stats'), ai = q(st, '.gen-ai'), map = q(st, '.gx-map'), recent = q(st, '.gx-recent'), about = q(rail, '.gx-about');
    const T = s => (s === s.toUpperCase() ? s.toLowerCase() : s).replace(/(^|[\s-])(\p{L})/gu, (m, a, b) => a + b.toUpperCase());
    el.classList.add('g2', details ? 'g2-d' : 'g2-p'); name.className = 'say-t'; genTabs2(scr, L); [name, sub, stats, details ? rows : null, ai].forEach(e => e && L.appendChild(e));
    Object.defineProperty(q(map, 'canvas'), 'isConnected', { value: false }); // (the map is the picture behind: nothing to draw here)
    const known = [{ id: 'any', name: 'Anywhere', back: {} }].concat(M.places()), seen1 = new G.ResizeObserver(E => E.forEach(e => placePic(e.target, e.target._p)));
    let n = 0;
    for (const it of items) {
      const e = it.el;
      if (e.classList.contains('gx-style')) {
        const p = known[n++], night1 = isNight(p), cv = doc.createElement('canvas'), f = h('div', 'tf'), t = h('div', 'tn', `<b>${T(p.name)}</b>${night1 ? `<span class="ts">${ic('moon')}Night race</span>` : ''}`);
        Object.defineProperty(cv, 'isConnected', { value: false }); cv._p = p; e._a = q(e, 'small').textContent; e.textContent = ''; e.classList.remove('gx-pic'); e.classList.add('nt', 'pl'); if (night1) e.classList.add('lit'); if (p.id === 'any') e.classList.add('any'); e.setAttribute('aria-label', T(p.name));
        f.appendChild(cv); if (p.id === 'any') f.insertAdjacentHTML('beforeend', ic('dice')); f.appendChild(t); e.appendChild(f); tiles.appendChild(e); seen1.observe(cv); it.left = it.right = undefined;
      } else if (e.classList.contains('opt')) {
        rows.appendChild(e); it.row = e._d; const lk = q(e, '.gx-lock'); if (lk) { lk.className = 'lk' + (lk.classList.contains('on') ? ' on' : ''); lk.innerHTML = ic('unlock') + ic('lock'); } else e.classList.add('nolk');
      } else if (e.classList.contains('gx-seed')) {
        const lt = it.left, rt = it.right, a = q(e, '.ar-l'), b = q(e, '.ar-r'), inp = q(e, 'input'), f = h('div', 'tf'); it.step = k => { (k < 0 ? lt : rt)(); F1.Audio.ui.tick(); inp.value = String(flow.genSeed); };
        a.innerHTML = ic('chL'); b.innerHTML = ic('chR'); [a, q(e, 'label'), b].forEach(x => f.appendChild(x)); e.classList.add('nt', 'ac'); e.appendChild(f); acts.appendChild(e);
        [[a, -1], [b, 1]].forEach(([x, k]) => x.addEventListener('click', v => { v.stopPropagation(); it.step(k); }));
        // Enter opens it: the number can be typed then, and left and right (a pad has no number keys) count it
        const open = it.activate; it.left = it.right = undefined; it.open = on => { e.classList.toggle('open', on); it.left = on ? () => it.step(-1) : undefined; it.right = on ? () => it.step(1) : undefined; };
        it.activate = () => { if (F1.Game.usingPad) it.open(!it.left); else open(); };
        inp.addEventListener('keydown', v => { const k = v.key === 'ArrowUp' ? 1 : v.key === 'ArrowDown' ? -1 : 0; if (k) { v.preventDefault(); it.step(k); } });
      } else if (e.classList.contains('gx-id')) {
        const f = h('div', 'tf'), b = q(e, 'button'); [...e.children].forEach(x => f.appendChild(x)); e.classList.add('nt', 'ac'); e.appendChild(f); b.classList.add('cp'); q(f, 'input').addEventListener('keydown', v => { if (v.key === 'Escape') e.classList.remove('bad'); }); acts.appendChild(e);
      } else {
        const f0 = q(e, '.flag').textContent, go = e.classList.contains('gx-go'), nm = q(e, '.nm'), sb = q(e, '.sub'), off = e.classList.contains('off'), f = h('div', 'tf', ic({ NEW: 'dice', KEEP: 'save', AI: 'brain', AUTO: 'reroll', GO: 'quick', SET: details ? 'back' : 'controls' }[f0] || 'gen')), t = h('div', 'tn');
        t.appendChild(nm); if (go) sb.className = 'sub ts'; else sb.className = 'sub gs-h'; t.appendChild(sb); f.appendChild(t); e.textContent = ''; e.appendChild(f); e.className = 'nt ac' + (go ? ' gx-go go' : '') + (off ? ' off' : ''); acts.appendChild(e);
      }
    }
    // (the sentence is on the place in focus; away from the places, on the one chosen)
    if (about) items.filter(i => !i.el._a).forEach(i => { i.onFocus = () => { const c = q(tiles, '.sel'); if (c) about.textContent = c._a; }; });
    drop(scr); el.appendChild(L); if (about) (compact() ? L : el).appendChild(about); if (!details) strip.appendChild(tiles); strip.appendChild(acts); el.appendChild(strip); if (recent) { recent.classList.add('rc'); el.appendChild(recent); }
    st.className = 'gx-off'; el.appendChild(st);
    const words = s => (s === s.toUpperCase() ? T(s).replace(/ Seed (\d)/, ' seed $1').replace(/Night Race/, 'night race').split('  /  ').join(', ').replace(/ \/ /g, ', ') : s), aiS = q(ai, 'span'), plainly = (e, f) => { const v = f(e.textContent); if (v !== e.textContent) e.textContent = v; };
    const calm = () => { plainly(aiS, nice); plainly(sub, words); qa(stats, 'b').forEach(b => { const m = /^([\d.]+) ?(km|m)$/i.exec(b.textContent); if (m && !b.children.length) b.innerHTML = `${m[1]}<small>${m[2].toLowerCase()}</small>`; }); };
    calm(); [aiS, sub, stats].forEach(e => new MutationObserver(calm).observe(e, { childList: true, characterData: true, subtree: true }));
    const look = () => { fit(name, details ? 3.5 : 4.5, details ? 1 : 2); const busy = map.classList.contains('busy'); el.classList.toggle('making', busy); if (busy) night(0.45); else if (flow.track) { night(0); show(flow.track); } };
    new MutationObserver(look).observe(name, { childList: true, characterData: true, subtree: true }); new MutationObserver(look).observe(map, { attributes: true, attributeFilter: ['class'] }); G.requestAnimationFrame(look);
    scr.nav = 'spatial';
    const old = scr.onKey, seed = items.find(i => i.step);
    // (the seed closes as soon as one goes up or down from it)
    scr.onKey = c => { if (seed.left && !/^(ArrowLeft|ArrowRight|KeyA|KeyD|Enter|Space)$/.test(c)) { seed.open(false); if (c === 'Escape' || c === 'Backspace') return true; } return old ? old(c) : false; };
    prompts(scr, [[details ? 'UD' : 'LR', 'Select'], ['0-9', 'Seed'], ['R', 'New'], ['F', 'Save'], ['E', details ? 'Places' : 'Details'], ...(details ? [['L', 'Hold']] : []), ['C', 'Copy id'], ['TAB', 'Saved'], ['ENTER', 'Confirm'], ['ESC', 'Back']].filter(p => !F1.Game.usingPad || !/^(0-9|R|F|E|L|C|TAB)$/.test(p[0])));
  }

  // ================= in the race =================
  // Sizes are in em of #hud-skin: 1em is 16 px of a 1080 line screen, times the player's HUD size.
  const N = { e: null, rows: [], g: null, map: null, f: 16, key: '' };
  const TY = { S: '#ff4b41', M: '#ffcc1f', H: '#e9edf2', I: '#2bd66b', W: '#3aa0ff' }, TNAME = { S: 'Soft', M: 'Medium', H: 'Hard', I: 'Inter', W: 'Wet' };
  const WHERE = ['Front left', 'Front right', 'Rear left', 'Rear right'];
  const W0 = 35, H0 = 11.75, WT = 13, HT = 5.25, WP = 20.5, HP = 4.75; // the centre piece, em; on a phone; on an upright one a flat strip across the car's rear
  // the car from above, its nose up: the parts the damage list names, each a shape of its own
  const CAR = '<svg class="hy-v" viewBox="0 0 60 124" aria-hidden="true"><path data-p="fwL" d="M4 6L27 3v9L4 16z"/><path data-p="fwR" d="M56 6L33 3v9l23 4z"/><path data-p="nose" d="M28.500 3h3L35 40H25z"/><path data-p="podL" d="M23 50l-9 9v26l8 13h2z"/><path data-p="podR" d="M37 50l9 9v26l-8 13h-2z"/><path data-p="gbox" d="M25 42h10l3 34-5 32h-6l-5-32z"/><path data-p="rw" d="M12 110h36v9H12z"/></svg>';
  const HUD = {
    build(box) {
      box.innerHTML = `
        <div class="ht"><div class="ht-h"><b data-k="lap"></b><span data-k="laps"></span><em data-k="short"></em></div><div class="ht-r"></div></div>
        <div class="hz"><div class="hc"><div class="hc-p"><b data-k="pos"></b><span data-k="cars"></span></div>
          <div class="hc-t"><b data-k="cur"></b><span><i>Last</i><u data-k="last"></u></span><span><i>Best</i><u data-k="best"></u></span></div>
          <div class="hc-s"><i></i><i></i><i></i></div><div class="hc-d" data-k="delta"></div><div class="hc-w" data-k="warn"></div></div><div class="hk"></div></div>
        <div class="hm"><div class="hm-f" data-k="flag"></div><div class="hm-l"><i></i><i></i><i></i><i></i><i></i></div><div class="hm-b"><b data-k="big"></b></div><div class="hm-m"></div></div>
        <canvas class="hv"></canvas><canvas class="hv hv2"></canvas>
        <div class="hd-o"><b data-k="ot"></b><b data-k="tell"></b></div>
        <div class="hd"><canvas></canvas><div class="hd-s"><b data-k="speed"></b><span data-k="unit"></span></div><div class="hd-g"><b data-k="gear"></b></div><div class="hd-r"><b data-k="rpm"></b><span data-k="xm"></span></div><div class="hd-e"><b data-k="soc"></b><span data-k="mode"></span></div></div>
        <div class="hy"><div class="hy-c">${[0, 1, 2, 3].map(k => `<div class="w${k}"><i><u></u></i><b></b></div>`).join('')}${CAR}<div class="hy-t"><b data-k="tyre"></b><span data-k="tlaps"></span><span data-k="ttemp"></span><span data-k="fuel"></span></div></div><div class="hy-d" data-k="dmg"></div><div class="hy-p" data-k="open"></div></div>
        <div class="hp"><h3>Pit stop</h3><p data-k="advice"></p><div class="hp-t"></div><small data-k="pithint"></small></div>
        <div class="hu"><i class="hu-z"></i><i class="hu-r"></i><i class="hu-o"></i><span data-k="mm"></span></div>
        <div class="hs l"><i></i></div><div class="hs r"><i></i></div>`;
      const s = x => q(box, x), t = {};
      for (const x of qa(box, '[data-k]')) t[x.dataset.k] = x;
      N.e = { box, t, tower: s('.ht'), head: s('.ht-h'), list: s('.ht-r'), card: s('.hc'), sec: qa(box, '.hc-s i'), lights: s('.hm-l'), lamp: qa(box, '.hm-l i'), bigBox: s('.hm-b'), msgs: s('.hm-m'), line: s('.hv'), dots: s('.hv2'), dash: s('.hd'), cv: s('.hd canvas'), tyres: s('.hy'), soc: s('.hd-e'), parts: qa(box, '.hy-v [data-p]'), wheel: qa(box, '.hy-c > div').map(e => ({ e, v: q(e, 'b'), u: q(e, 'u'), k: '' })), pit: s('.hp'), row: s('.hp-t'), ms: s('.hu'), msZ: s('.hu-z'), msR: s('.hu-r'), msO: s('.hu-o'), sl: s('.hs.l'), sr: s('.hs.r'), hints: s('.hk') };
      N.key = ''; N.rows = []; HUD.fit();
      G.addEventListener('resize', HUD.fit);
    },
    // the canvases, for the size the HUD has now
    fit() {
      if (!N.e) return;
      const f = parseFloat(getComputedStyle(N.e.box).fontSize), touch = N.e.box.classList.contains('touch'); N.f = f;
      const up = touch && G.innerHeight > G.innerWidth, at = up ? q(N.e.box, '.hz') : N.e.box;
      if (N.e.line.parentNode !== at) { at.appendChild(N.e.line); at.appendChild(N.e.dots); } // (upright: the map follows the times, away from the hand that steers)
      N.touch = touch; N.w = up ? WP : touch ? WT : W0; N.h = up ? HP : touch ? HT : H0; N.g = F1.HUD.canvas(N.e.cv, N.w * f, N.h * f); N.bar = '';
      const w = Math.round((touch ? 8 : 17) * f), h = Math.round((up ? 4.25 : touch ? 5.25 : 12) * f); N.mw = w; N.mh = h;
      N.lg = F1.HUD.canvas(N.e.line, w, h); N.dg = F1.HUD.canvas(N.e.dots, w, h); N.track = null;
    },
    setup(m) {
      const S = F1.HUD.set, e = N.e, t = e.t;
      e.box.classList.toggle('touch', m.touch); e.box.classList.toggle('tt', m.tt); e.box.classList.toggle('sim', m.sim);
      // (on a phone the tyres follow the lap card, so that a penalty or a missing delta moves them)
      { const to = m.touch ? q(e.box, '.hz') : e.box; if (e.tyres.parentNode !== to) to.appendChild(e.tyres); }
      e.list.textContent = '';
      N.rows = Array.from({ length: m.tt ? 0 : m.cars }, () => { const r = h('div', 'hr', '<b></b><i></i><strong></strong><span></span><em></em>'); e.list.appendChild(r); const c = r.children; return { el: r, p: c[0], c: c[1], n: c[2], g: c[3], t: c[4], key: '' }; });
      S.text(t.unit, m.units.toLowerCase()); e.msgs.textContent = '';
      N.rpm = -1; e.hints.innerHTML = m.hints.map(([k, what]) => `<div><span>${what}</span><b>${k}</b></div>`).join('');
      e.bigBox.classList.remove('on'); HUD.fit();
    },
    update(m) {
      const { text, html, on, style, cls } = F1.HUD.set, e = N.e, t = e.t, Ux = F1.U;
      // the centre piece
      text(t.speed, m.speed); text(t.gear, m.gear); on(e.dash, 'shift', m.shift); on(e.dash, 'blink', m.blink);
      // the clock
      text(t.cur, Ux.fmtTime(m.time.cur));
      const d = m.time.delta; on(t.delta, 'on', d != null); if (d != null) { text(t.delta, Ux.fmtGap(d)); on(t.delta, 'up', d > 0); }
      m.sectors.forEach((s, k) => cls(e.sec[k], s));
      on(e.lights, 'on', m.lights.show); e.lamp.forEach((x, k) => on(x, 'on', k < m.lights.on));
      style(e.sl, 'opacity', m.spot.l.toFixed(2)); style(e.sr, 'opacity', m.spot.r.toFixed(2));
      if (m.fast) { gauges(m); const n = Math.round(m.rpm / 50) * 50; if (n !== N.rpm) { N.rpm = n; text(t.rpm, n < 1000 ? '' + n : (n / 1000 | 0) + ',' + ('' + (1000 + n % 1000)).slice(1)); } }
      if (m.slow) {
        text(t.lap, 'Lap ' + m.lap); text(t.laps, m.tt ? '' : '/' + m.laps);
        text(t.pos, m.tt ? m.lap : m.pos); text(t.cars, m.tt ? 'Lap' : '/' + m.cars); on(t.pos, 'dig2', (m.tt ? m.lap : m.pos) > 9);
        text(t.last, m.time.last ? Ux.fmtTime(m.time.last) : '-'); text(t.best, m.time.best ? Ux.fmtTime(m.time.best) : '-');
        text(t.short, m.tower.full ? 'Full' : ''); on(e.box, 'busy', !!(m.penalty || m.warnings) + !!m.damage.any + !!(m.sim && m.pitOpen) > 1);
        // flags stand at the top, and colour the tower's head
        const f = m.flag, F = { yellow: `Yellow flag<span>${f.dist} m</span>`, blue: 'Blue flag<span>Let the leader by</span>', sc: 'Safety car<span>Hold position</span>' };
        html(t.flag, F[f.kind] || ''); cls(t.flag, 'hm-f ' + f.kind); cls(e.head, 'ht-h ' + f.kind);
        // energy
        const soc = m.soc == null ? '' : Math.round(m.soc * 100) + '%'; text(t.soc, soc); on(e.soc, 'none', !soc);
        text(t.mode, m.soc == null ? '' : m.harvLimit ? 'Charge limit' : m.deploying ? 'Boost' : m.harvesting ? 'Charging' : ['Battery', 'Hotlap', 'Charge'][m.ersMode] || 'Battery');
        text(t.xm, m.xmode ? 'X-mode' : 'rpm'); on(t.xm, 'on', m.xmode);
        text(t.ot, m.overtake === 'on' ? 'Overtake on' : m.overtake ? 'Overtake ready' : ''); cls(t.ot, m.overtake);
        text(t.tell, m.boxing ? 'Box this lap' : m.limiter ? 'Pit limiter' : m.manual && !m.touch ? 'Manual' : ''); cls(t.tell, m.boxing || m.limiter ? 'box' : '');
        html(t.warn, [m.penalty ? `<b>+${m.penalty} s penalty</b>` : '', m.warnings ? `<span>${m.warnings} ${m.warnings === 1 ? 'warning' : 'warnings'}</span>` : ''].join('')); on(t.warn, 'on', m.penalty || m.warnings);
        on(e.hints, 'on', m.hintsOn && !m.touch);
        if (m.sim) {
          const y = m.tyre; html(t.tyre, `<i style="--c:${TY[y.id]}">${y.id}</i>${TNAME[y.id] || y.name}`); text(t.tlaps, y.laps + (y.laps === 1 ? ' lap' : ' laps')); text(t.ttemp, y.note ? nice(y.note) : Math.round(y.temp) + '°C'); on(t.ttemp, 'hot', y.note);
          text(t.fuel, m.fuel.toFixed(m.fuel < 99.95 ? 1 : 0) + ' kg fuel'); for (const x of e.parts) { const v = m.damage.parts[x.dataset.p] || 0; const c = v > 0.6 ? 'd2' : v > 0.1 ? 'd1' : ''; if (x._c !== c) { x._c = c; x.setAttribute('class', c); } }
          y.wheels.forEach((w, k) => { const o = e.wheel[k], key = w.off ? 'off' : w.puncture ? 'puncture' : Math.round((1 - w.wear) * 100) + '|' + w.state; if (o.k === key) return; o.k = key; const left = Math.max(0, Math.round((1 - w.wear) * 100)); o.v.textContent = w.off ? 'Lost' : w.puncture ? 'Flat' : left; o.u.style.transform = `scaleY(${w.off || w.puncture ? 0 : left / 100})`; o.e.className = `w${k} ` + (w.off || w.puncture ? 'gone' : 't' + w.state + (left < 35 ? ' worn' : '')); });
          html(t.dmg, m.damage.any ? m.damage.list.slice(0, 2).map(x => `<div>${part(x)}</div>`).join('') : ''); on(t.dmg, 'on', m.damage.any);
          on(e.tyres, 'both', m.damage.any && m.pitOpen); html(t.open, m.pitOpen ? `Pit window open<span>Fit ${(TNAME[m.pitTyre] || '').toLowerCase()}</span>` : ''); on(t.open, 'on', m.pitOpen);
        } else { html(t.dmg, m.damage.any ? m.damage.list.map(x => `<div>${part(x)}</div>`).join('') : ''); on(t.dmg, 'on', m.damage.any); }
      }
      if (m.tower.fresh) {
        let was = -1;
        for (let k = 0; k < m.tower.n; k++) {
          const r = N.rows[k], c = m.tower.rows[k]; if (!r) break;
          style(r.el, 'display', c.shown ? '' : 'none');
          if (!c.shown) continue;
          on(r.el, 'sep', was >= 0 && k - was > 1); was = k;
          const key = c.key + (c.pit ? 'p' : ''); if (r.key === key) continue; r.key = key;
          r.p.textContent = c.pos; r.c.style.background = c.color; r.n.textContent = c.code; r.g.textContent = c.out ? 'Out' : c.pit ? 'In pit' : c.kind === 'lead' ? (c.gap === 'FINISH' ? 'Finished' : 'Leader') : nice(c.gap);
          r.t.textContent = m.sim ? c.tyre : ''; r.t.style.color = c.me ? '#fff' : TY[c.tyre];
          r.el.className = 'hr' + (c.me ? ' me' : '') + (c.fastest ? ' fl' : '') + (c.out ? ' out' : '') + (c.pit ? ' pit' : '') + (r.el.classList.contains('sep') ? ' sep' : '');
        }
      }
    },
    message(o) {
      if (/^SAFETY CAR DEPLOYED/i.test(o.text)) return; // (the flag at the top already says it, for as long as it lasts)
      const d = h('div', o.kind, `<b>${tidy(o.text)}</b>${o.sub ? `<span>${tidy(o.sub)}</span>` : ''}`), m = N.e.msgs;
      m.appendChild(d); while (m.children.length > 3) m.firstChild.remove();
      setTimeout(() => { d.classList.add('out'); setTimeout(() => d.remove(), 160); }, o.dur * 1000);
    },
    big(s) {
      const b = N.e.bigBox; N.e.t.big.textContent = nice(s); b.className = 'hm-b' + (/GO|GREEN/.test(s) ? ' go' : /SAFETY/.test(s) ? ' sc' : ''); void b.offsetWidth; b.classList.add('on');
      clearTimeout(N.bt); N.bt = setTimeout(() => b.classList.remove('on'), 1700);
    },
    // the circuit in the menus' own line, and the cars on it
    map(m) {
      const tr = m.race && m.race.track; if (!tr || !N.lg) return;
      const Q = shape(tr), g = N.dg, p = [0, 0];
      if (N.track !== tr) { N.track = tr; N.V = camera(Q, 8 + N.f * 0.4, 8 + N.f * 0.4, N.mw - 16 - N.f * 0.8, N.mh - 16 - N.f * 0.8); const l = N.lg; l.clearRect(0, 0, N.mw, N.mh); const R = N.f / 16 * (N.touch ? 0.7 : 1); l.fillStyle = 'rgba(10,7,18,.4)'; band(l, Q, N.V, 0, Q.n, 17 * R); l.fillStyle = C.ground; band(l, Q, N.V, 0, Q.n, 11.5 * R); line(l, Q, N.V, 1, { w: 3.6 * R, bare: true, post: false }); }
      g.clearRect(0, 0, N.mw, N.mh);
      const at = c => { const k = (((c.loc.s % tr.L) + tr.L) % tr.L) / tr.L * Q.n | 0; put(N.V, Q.x[k], Q.y[k], Q.z[k], p); };
      const dot = (r, f, o) => { g.fillStyle = o; g.beginPath(); g.arc(p[0], p[1], r + 1.6, 0, 7); g.fill(); g.fillStyle = f; g.beginPath(); g.arc(p[0], p[1], r, 0, 7); g.fill(); };
      const R = N.f / 16 * (N.touch ? 0.75 : 1); for (const c of m.race.cars) { if (c === m.car || c.retired || c.hidden) continue; at(c); dot(3.4 * R, F1.HUD.teamColor(c.team), C.ground); }
      if (m.car && m.car.loc) { at(m.car); dot(6 * R, C.you, '#fff'); }
    },
    pit(o) {
      const e = N.e, S = F1.HUD.set; S.on(e.pit, 'on', !!o); S.on(e.box, 'pitting', !!o); if (!o) return;
      S.html(e.t.advice, o.advice.replace('ENGINEER: ', 'Engineer: ')); S.text(e.t.pithint, nice(o.hint));
      S.html(e.row, o.tyres.map(c => `<div data-c="${c}" class="${c === o.sel ? 'f' : ''}"><i style="--c:${TY[c]}">${c}</i>${TNAME[c]}</div>`).join(''));
    },
    mouse(o) {
      const e = N.e, S = F1.HUD.set; S.on(e.ms, 'on', !!o); if (!o) return;
      S.style(e.msZ, 'width', (o.dead * 100).toFixed(1) + '%'); S.style(e.msR, 'left', (50 + o.raw * 50).toFixed(1) + '%');
      S.style(e.msO, 'left', (o.out < 0 ? 50 + o.out * 50 : 50).toFixed(1) + '%'); S.style(e.msO, 'width', (Math.abs(o.out) * 50).toFixed(1) + '%');
      S.text(e.t.mm, o.locked ? 'Mouse steering' : 'Mouse steering, cursor free');
    },
    remove() { G.removeEventListener('resize', HUD.fit); N.e = null; N.rows = []; N.g = N.lg = N.dg = null; N.track = null; },
  };
  // the revs over the battery, throttle and brake beside the gear: one small canvas, redrawn when a bar moved a pixel
  function gauges(m) {
    const f = N.f, g = N.g, T = N.touch, W = N.w * f, a = f * (T ? 0.625 : 1.5), w = W - a * 2, y0 = (T ? 0.5 : 1.125) * f, h0 = (T ? 0.5 : 1) * f, y1 = (T ? 1.3125 : 2.875) * f, h1 = (T ? 0.3125 : 0.625) * f, x1 = T ? a : a + 4 * f, w1 = T ? w : w - 9.75 * f;
    const R = m.rpmMax, lo = 4000, r = clamp((m.rpm - lo) / (R - lo), 0, 1), red = (m.rpmRed - lo) / (R - lo), s = m.soc == null ? 0 : m.soc, bh = 5.9 * f, by = 4.6 * f;
    const key = [Math.round(r * w), Math.round(s * w1), Math.round(m.thr * bh), Math.round(m.brk * bh), m.blink, m.shift, m.harvesting, m.deploying].join();
    if (key === N.bar) return; N.bar = key;
    g.clearRect(0, 0, W, N.h * f);
    // (every bar ends in the cut corner)
    const bar = (x, y, ww, hh, v, base, fill) => { const c = hh * 0.7, sh = u => { g.beginPath(); g.moveTo(x, y); g.lineTo(x + u, y); g.lineTo(x + u, y + hh - (u >= ww - c ? c : 0)); if (u >= ww - c) g.lineTo(x + u - c, y + hh); g.lineTo(x, y + hh); g.closePath(); }; g.fillStyle = base; sh(ww); g.fill(); if (v > 0.5) { g.fillStyle = fill; sh(Math.min(ww, v)); g.fill(); } };
    bar(a, y0, w, h0, r * w, 'rgba(255,255,255,.2)', m.shift ? (m.blink ? C.go : '#fff') : '#fff');
    g.fillStyle = r > red ? '#ff3b57' : 'rgba(255,59,87,.55)'; g.fillRect(a + red * w, y0, Math.max(0, (Math.max(r, 1) - red) * w - h0 * 0.7), 0.1875 * f);
    if (r > red && !m.shift) { g.fillStyle = '#ff3b57'; g.fillRect(a + red * w, y0, (r - red) * w, h0); }
    g.fillStyle = 'rgba(10,7,18,.95)'; for (let k = 5000; k < R; k += 1000) g.fillRect(a + (k - lo) / (R - lo) * w - 1, y0, 2, h0);
    if (m.soc != null) { bar(x1, y1, w1, h1, s * w1, 'rgba(255,255,255,.2)', m.harvesting ? '#e6ff9c' : C.go); g.fillStyle = 'rgba(10,7,18,.95)'; for (let k = 1; k < 4; k++) g.fillRect(x1 + w1 * k / 4 - 1, y1, 2, h1); }
    if (T) return; // (on a phone the thumbs are on the pedals)
    const v = (x, k, c) => { const ww = 0.625 * f; g.fillStyle = 'rgba(255,255,255,.2)'; g.fillRect(x, by, ww, bh); g.fillStyle = c; g.fillRect(x, by + bh * (1 - k), ww, bh * k); };
    v(W / 2 - 4.75 * f, clamp(m.brk, 0, 1), '#ff3b57'); v(W / 2 + 4.125 * f, clamp(m.thr, 0, 1), '#fff');
  }

  // ================= the skin =================
  let bodyEye = null; const small = () => doc.documentElement.classList.toggle('nx-small', compact());
  SK.register({
    id: 'neon', name: 'Neon', hud: typeof HUD === 'undefined' ? undefined : HUD, bg, icons: {},
    screens: { '*': every, title: titleScreen, welcome: welcomeScreen, mode: modeScreen, offers: offersScreen, gen: s => (F1.GenMenu && q(s.el, '.gx-rail') ? placesScreen : genScreen)(s), genSaved: genSavedScreen, profile: profileScreen, loading: loadScreen, pause: pauseScreen, ttend: ttendScreen, results: resultsScreen, quali: qualiScreen, standings: standingsScreen, main: mainScreen, track: trackScreen, team: teamScreen, driver: driverScreen, setup: setupScreen, carsetup: carSetupScreen, settings: settingsScreen, gfxadv: advScreen, keys: keysScreen, controls: controlsScreen, wheel: wheelScreen, wheelmap: wheelMapScreen, wheelcal: wheelCalScreen },
    mount() { small(); bodyEye = new MutationObserver(small); bodyEye.observe(doc.body, { attributes: true, attributeFilter: ['class'] }); },
    unmount() { if (bodyEye) bodyEye.disconnect(); bodyEye = null; doc.documentElement.classList.remove('nx-small'); },
    showroom: live,
    parts: { header, teamcard: teamCard, opt: optPart, raceinfo: raceInfo },
    draw: { trackmap: { edge: null, s1: '#fff', s2: '#fff', s3: '#fff', mono: '#fff', overtake: C.go, num: '#c9c3d8', font: "600 13px Saira" } },
  });
})(window);
