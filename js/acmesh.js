// The ground and walls of a track the player imported, as Assetto Corsa itself has them: the driving
// meshes' own triangles (js/accore.js keeps them), looked up under each wheel, and the walls' faces a car's
// body can touch. The lap's tables (js/realtracks.js) say where on the lap a car is and what is drawn of it on
// the map; what it stands on and what stops it is this.
//   p  points, x y height (metres; height up)     i  three points to a triangle     s  its surface (js/data.js SURF)
//   w  walls seen from above, eight numbers each: from x y to x y, then foot and top at either end
(function simModule(G) {
  'use strict';
  const F1 = G.F1 = G.F1 || {};
  (G.F1simMods = G.F1simMods || []).push(simModule); // the race worker rebuilds the sim from these
  const GC = 2.5, WC = 4; // (the two grids' cells, m)

  // cells of a grid that things with boxes lie in: { x0, y0, nx, ny, c, at, id }, cell k's things id[at[k]] to id[at[k + 1]]
  function gridOf(n, box, c, touch) {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity; const b = [0, 0, 0, 0];
    for (let k = 0; k < n; k++) { box(k, b); if (b[0] < x0) x0 = b[0]; if (b[1] < y0) y0 = b[1]; if (b[2] > x1) x1 = b[2]; if (b[3] > y1) y1 = b[3]; }
    if (!n) { x0 = y0 = x1 = y1 = 0; }
    const nx = Math.floor((x1 - x0) / c) + 1, ny = Math.floor((y1 - y0) / c) + 1, at = new Uint32Array(nx * ny + 1);
    const each = fn => { for (let k = 0; k < n; k++) { box(k, b); const i1 = Math.floor((b[2] - x0) / c), j1 = Math.floor((b[3] - y0) / c); for (let j = Math.floor((b[1] - y0) / c); j <= j1; j++) for (let i = Math.floor((b[0] - x0) / c); i <= i1; i++) if (!touch || touch(k, x0 + i * c, y0 + j * c, c)) fn(j * nx + i, k); } };
    each(q => { at[q + 1]++; });
    for (let q = 0; q < nx * ny; q++) at[q + 1] += at[q];
    const id = new Uint32Array(at[nx * ny]), fill = at.slice();
    each((q, k) => { id[fill[q]++] = k; });
    return { x0, y0, nx, ny, c, at, id };
  }

  class Mesh {
    constructor(D) {
      const p = this.p = D.p, I = this.i = D.i, w = this.w = D.w; this.s = D.s;
      this.g = gridOf(I.length / 3, (k, b) => {
        const a = I[k * 3] * 3, c = I[k * 3 + 1] * 3, d = I[k * 3 + 2] * 3;
        b[0] = Math.min(p[a], p[c], p[d]); b[1] = Math.min(p[a + 1], p[c + 1], p[d + 1]); b[2] = Math.max(p[a], p[c], p[d]); b[3] = Math.max(p[a + 1], p[c + 1], p[d + 1]);
      }, GC, (k, x, y, c) => { // (a long thin triangle lies in few of the cells of its box: one wholly past an edge is left out)
        const a = I[k * 3] * 3, b = I[k * 3 + 1] * 3, d = I[k * 3 + 2] * 3, h = c / 2 + 1e-3, X = x + c / 2, Y = y + c / 2;
        for (const [q, r, o] of [[a, b, d], [b, d, a], [d, a, b]]) {
          let nx = p[r + 1] - p[q + 1], ny = p[q] - p[r]; const s = nx * (p[o] - p[q]) + ny * (p[o + 1] - p[q + 1]); if (s < 0) { nx = -nx; ny = -ny; }
          if (nx * (X - p[q]) + ny * (Y - p[q + 1]) + (Math.abs(nx) + Math.abs(ny)) * h < 0) return false;
        }
        return true;
      });
      this.wg = gridOf(w.length / 8, (k, b) => { const o = k * 8; b[0] = Math.min(w[o], w[o + 2]); b[1] = Math.min(w[o + 1], w[o + 3]); b[2] = Math.max(w[o], w[o + 2]); b[3] = Math.max(w[o + 1], w[o + 3]); }, WC);
      this.near = new Uint32Array(4096); this.mark = new Uint32Array(w.length / 8); this.turn = 0;
    }
    // the ground under a point: the highest face no more than up over the height z and none far under it.
    // out: z, its surface s, its slopes gx and gy. False where the track has no driving surface there.
    ground(x, y, z, up, out) {
      const g = this.g, i = Math.floor((x - g.x0) / g.c), j = Math.floor((y - g.y0) / g.c);
      if (i < 0 || j < 0 || i >= g.nx || j >= g.ny) return false;
      const p = this.p, I = this.i, id = g.id, q = j * g.nx + i; let best = z - 4, hit = -1;
      for (let e = g.at[q], n = g.at[q + 1]; e < n; e++) {
        const k = id[e] * 3, a = I[k] * 3, b = I[k + 1] * 3, c = I[k + 2] * 3, cx = p[c], cy = p[c + 1];
        const ax = p[a] - cx, ay = p[a + 1] - cy, bx = p[b] - cx, by = p[b + 1] - cy, D = ax * by - bx * ay, px = x - cx, py = y - cy;
        const u = (px * by - bx * py) / D, v = (ax * py - px * ay) / D;
        if (!(u >= -1e-4 && v >= -1e-4 && u + v <= 1.0001)) continue;
        const h = p[c + 2] + u * (p[a + 2] - p[c + 2]) + v * (p[b + 2] - p[c + 2]);
        if (h > best && h <= z + up) { best = h; hit = k; }
      }
      if (hit < 0) return false;
      out.z = best; out.s = this.s[hit / 3];
      return true;
    }
    // the walls within r of a point, at the height of a car's body on the ground there (z, sloping by gx and gy: on
    // a banking the outer kerb is higher than the car's middle, and no wall): their number, and which in near
    walls(x, y, r, z, gx, gy) {
      const g = this.wg, w = this.w, c = g.c, i1 = Math.min(g.nx - 1, Math.floor((x + r - g.x0) / c)), j1 = Math.min(g.ny - 1, Math.floor((y + r - g.y0) / c)); let n = 0;
      const t = ++this.turn;
      for (let j = Math.max(0, Math.floor((y - r - g.y0) / c)); j <= j1; j++) for (let i = Math.max(0, Math.floor((x - r - g.x0) / c)); i <= i1; i++) {
        const q = j * g.nx + i;
        for (let e = g.at[q], m = g.at[q + 1]; e < m; e++) {
          const k = g.id[e]; if (this.mark[k] === t) continue; this.mark[k] = t;
          const o = k * 8, dx = w[o + 2] - w[o], dy = w[o + 3] - w[o + 1], f = Math.max(0, Math.min(1, ((x - w[o]) * dx + (y - w[o + 1]) * dy) / (dx * dx + dy * dy || 1)));
          const X = w[o] + dx * f - x, Y = w[o + 1] + dy * f - y; if (X * X + Y * Y > r * r) continue;
          // (a kerb's side or the ground's own edge is no wall: it must stand between 25 and 60 cm over the road)
          const h = z + (gx || 0) * X + (gy || 0) * Y;
          if (w[o + 4] + (w[o + 6] - w[o + 4]) * f > h + 0.6 || w[o + 5] + (w[o + 7] - w[o + 5]) * f < h + 0.25) continue;
          if (n < 4096) this.near[n++] = k;
        }
      }
      return n;
    }
    // how far a circle is into the n walls just found, for a body whose middle is at (mx, my): pushed back to
    // the side its middle is on where the wall stands between the two (a nose that is past a wall's corner before
    // the car's middle is has gone by it, not through it). out: pen, nx, ny (away from the wall)
    push(px, py, rad, mx, my, n, out) {
      const w = this.w; out.pen = 0;
      for (let e = 0; e < n; e++) {
        const o = this.near[e] * 8, ax = w[o], ay = w[o + 1], dx = w[o + 2] - ax, dy = w[o + 3] - ay, l2 = dx * dx + dy * dy; if (l2 < 1e-8) continue;
        const f = ((px - ax) * dx + (py - ay) * dy) / l2; let pen, nx, ny;
        if (f >= 0 && f <= 1) {
          const l = Math.sqrt(l2); nx = -dy / l; ny = dx / l; let d = (px - ax) * nx + (py - ay) * ny; const m = (mx - ax) * nx + (my - ay) * ny;
          let thru = false;
          if (m * d < 0) { const t = m / (m - d), q = ((mx + (px - mx) * t - ax) * dx + (my + (py - my) * t - ay) * dy) / l2; thru = q >= 0 && q <= 1; }
          if (d < 0) { nx = -nx; ny = -ny; d = -d; }
          if (thru) { if (d > 1.5) continue; nx = -nx; ny = -ny; d = -d; }
          pen = rad - d;
        } else {
          const g = f < 0 ? 0 : 1, ex = px - ax - dx * g, ey = py - ay - dy * g, d = Math.hypot(ex, ey); if (d < 1e-6) continue; pen = rad - d; nx = ex / d; ny = ey / d;
        }
        if (pen > out.pen) { out.pen = pen; out.nx = nx; out.ny = ny; }
      }
      return out.pen > 0;
    }
  }
  // (one for each circuit's data: a circuit built twice shares it)
  const made = new WeakMap();
  function of(D) { if (!D || !D.i || !D.i.length) return null; let m = made.get(D); if (!m) made.set(D, m = new Mesh(D)); return m; }

  // ---------- the plane a car stands on ----------
  // Each wheel finds its own ground; the plane through the four, followed over the length of a car, is what the
  // body's heave, pitch and roll are measured from (js/car.js), and what the car is drawn on (js/render3d.js).
  const H = { z: 0, s: 0 }, FOLLOW = 2.5;
  // the heights under the four wheels, at (wx, wy)[k], into h[k] and s[k] (-1: no driving surface there: h left as it is)
  function under(M, z, wx, wy, h, s) { for (let k = 0; k < 4; k++) if (M.ground(wx[k], wy[k], z[k], 0.6, H)) { h[k] = H.z; s[k] = H.s; } else s[k] = -1; }

  // the ground as drawn things need it where no car's own plane is at hand (a replay): the plane through four
  // spots a car's length and width apart, along the lap. o has z, dz, bank, tx and ty from the lap's tables
  function level(M, x, y, o) {
    const a = 1.7, b = 0.8, q = [0, 0, 0, 0];
    for (let k = 0; k < 4; k++) { const f = k < 2 ? a : -a, r = k & 1 ? b : -b, z = o.z + o.dz * f + o.bank * r; q[k] = M.ground(x + o.tx * f - o.ty * r, y + o.ty * f + o.tx * r, z, 0.4, H) && Math.abs(H.z - z) < 0.6 ? H.z : z; }
    o.z = (q[0] + q[1] + q[2] + q[3]) / 4; o.dz = (q[0] + q[1] - q[2] - q[3]) / (4 * a); o.bank = (q[1] + q[3] - q[0] - q[2]) / (4 * b);
    return o;
  }
  F1.ACMesh = { of, under, level, FOLLOW, src: simModule };
})(typeof window !== 'undefined' ? window : globalThis);
