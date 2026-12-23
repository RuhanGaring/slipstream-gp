/* r3-boats.js: boats on open water, each with its own mirror image.
 *
 * Three hulls, all made up: a motor yacht, a sailing yacht and a covered tour boat. The hull is lofted through its frames
 * (flared bow, sheer rising forward, a flat stern), the cabins stand on it as rounded houses with one band of glass and a
 * roof that sticks out over it. By night the glass is lit, the decks catch some of it, and lamps burn at mast and stern.
 *
 * The mirror image: the same mesh drawn once more, turned over at the water line. The water is one opaque sheet, so each
 * mirrored corner keeps its place on the screen but takes the depth of the water it is seen on; then nothing has to be cut
 * out of the water and a boat, a quay or a car in front still hides it. Ripples break it up, more so the higher the part
 * of the boat it shows, and it fades as water does when one looks down on it. */
(function (root) {
  'use strict';
  const F1 = root.F1 = root.F1 || {}, THREE = root.THREE, U = F1.U, B = {};
  if (!THREE) { F1.Boats = B; return; }
  const NIGHT = '(1.0 - smoothstep(0.03, 0.45, uSelfK))';
  const WHITE = [0.6, 0.6, 0.585], BRIGHT = [0.8, 0.8, 0.785], GREY = [0.36, 0.37, 0.38], GLASS = [0.02, 0.024, 0.03], TEAK = [0.27, 0.185, 0.12], DARK = [0.05, 0.055, 0.06], CREAM = [0.72, 0.68, 0.6], OFF = [0, 0, 0], WARM = [1, 0.76, 0.5], ALU = [0.86, 0.87, 0.88];
  const mul = (c, k) => [c[0] * k, c[1] * k, c[2] * k];

  // a mesh being written: x forward, y up from the water, z to starboard. E: light given out by night; its fourth number marks the hull's paint
  // (white: a boat of the big harbours, more white paint than glass; its white is new and bright)
  function Pen(lite, white) { this.lite = lite; this.white = !!white; this.P = []; this.N = []; this.C = []; this.E = []; this.I = []; }
  Pen.prototype = {
    v(p, n, c, e, hull) { if (this.white && c === WHITE) c = BRIGHT; this.P.push(p[0], p[1], p[2]); this.N.push(n[0], n[1], n[2]); this.C.push(c[0], c[1], c[2]); this.E.push(e[0], e[1], e[2], hull ? 1 : 0); return this.P.length / 3 - 1; },
    // a flat face, corners in order, its normal away from the point `from`
    face(V, c, e, from, top, hull) {
      const a = V[0], b = V[1], d = V[2], u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], w = [d[0] - a[0], d[1] - a[1], d[2] - a[2]]; let n = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]]; const l = Math.hypot(n[0], n[1], n[2]) || 1; n = n.map(q => q / l);
      const out = (a[0] - from[0]) * n[0] + (a[1] - from[1]) * n[1] + (a[2] - from[2]) * n[2] >= 0; if (!out) n = n.map(q => -q);
      const k = V.map((p, i) => this.v(p, n, c, top == null ? e : mul(e, i < 2 ? 2 - top : top), hull)); for (let i = 1; i + 1 < k.length; i++) out ? this.I.push(k[0], k[i], k[i + 1]) : this.I.push(k[0], k[i + 1], k[i]);
    },
    box(x0, x1, y0, y1, z0, z1, c, e = OFF, under = null) {
      const m = [(x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2], q = (V, ee) => this.face(V, c, ee || e, m);
      q([[x0, y0, z0], [x1, y0, z0], [x1, y1, z0], [x0, y1, z0]]); q([[x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]]); q([[x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0]]); q([[x1, y0, z0], [x1, y0, z1], [x1, y1, z1], [x1, y1, z0]]);
      q([[x0, y1, z0], [x1, y1, z0], [x1, y1, z1], [x0, y1, z1]]); q([[x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1]], under);
    },
    // the hull: frames from stern to bow, each from below the water up to the deck's edge
    hull(L, W, H, o) {
      const nx = this.lite ? 9 : 15, lev = [-0.5, 0.02, 0.14, 0.45, 0.78, 1], K = [], S = [];
      const half = s => W / 2 * (1 - Math.pow(Math.max(0, (s - 0.42) / 0.58), o.sharp || 2.3)) * (0.86 + 0.14 * Math.min(1, s / 0.3)) * (s < 0.02 ? 0.86 : s < 0.09 ? 0.975 : 1), sheer = s => H * (1 + (o.sheer || 0.34) * Math.pow(s, 2.2));
      const at = (i, j, sd) => { const s = i / (nx - 1), b = half(s), t = Math.max(0, lev[j]), foot = 0.88 - 0.6 * Math.pow(s, 2.6), w = b * (foot + (1 - foot) * Math.pow(t, 0.75)) * (lev[j] < 0 ? 0.8 : 1), h = lev[j] < 0 ? -0.5 : sheer(s) * lev[j]; return [-L / 2 + L * s - (1 - t) * Math.pow(s, 7) * L * 0.085 + (1 - s) * 0, h, sd * Math.max(0.03, w)]; };
      this.at = (s, t, sd) => { const i = s * (nx - 1), i0 = Math.min(nx - 2, Math.floor(i)), f = i - i0; let j = 1; while (j < lev.length - 2 && lev[j + 1] < t) j++; const g = U.clamp((t - lev[j]) / (lev[j + 1] - lev[j]), 0, 1), a = at(i0, j, sd), b = at(i0 + 1, j, sd), c = at(i0, j + 1, sd), d = at(i0 + 1, j + 1, sd); return [0, 1, 2].map(k => (a[k] * (1 - f) + b[k] * f) * (1 - g) + (c[k] * (1 - f) + d[k] * f) * g); };
      this.half = x => half(U.clamp((x + L / 2) / L, 0, 1)); this.sheer = x => sheer(U.clamp((x + L / 2) / L, 0, 1));
      for (const sd of [-1, 1]) {
        for (let i = 0; i < nx; i++) { K[i] = []; for (let j = 0; j < lev.length; j++) {
          const p = at(i, j, sd), a = at(Math.max(0, i - 1), j, sd), b = at(Math.min(nx - 1, i + 1), j, sd), c = at(i, Math.max(0, j - 1), sd), d = at(i, Math.min(lev.length - 1, j + 1), sd), u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], w = [d[0] - c[0], d[1] - c[1], d[2] - c[2]];
          let n = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]]; const l = Math.hypot(...n) || 1, f = n[2] * sd < 0 ? -1 / l : 1 / l; n = n.map(q => q * f);
          // (paint from top to bottom; what is under water, the stripe over it and the shade are the shader's: SKIN)
          K[i][j] = this.v(p, n, this.white ? BRIGHT : WHITE, j < 2 ? OFF : mul([0.02, 0.022, 0.026], 1), true);
        } }
        for (let i = 0; i + 1 < nx; i++) for (let j = 0; j + 1 < lev.length; j++) { const a = K[i][j], b = K[i + 1][j], c = K[i + 1][j + 1], d = K[i][j + 1]; sd > 0 ? this.I.push(a, b, c, a, c, d) : this.I.push(a, c, b, a, d, c); }
        S.push(K.map(k => k.slice()));
      }
      // the stern's flat face, the deck, and a low bulwark round it
      const g = (i, j, sd) => at(i, j, sd), mid = [0, H * 0.4, 0];
      for (let j = 0; j + 1 < lev.length; j++) this.face([g(0, j, -1), g(0, j, 1), g(0, j + 1, 1), g(0, j + 1, -1)], WHITE, OFF, mid, null, true);
      const dk = o.deck == null ? 0.1 : o.deck;
      for (let i = 0; i + 1 < nx; i++) { const a = g(i, 5, -1), b = g(i + 1, 5, -1), c = g(i + 1, 5, 1), d = g(i, 5, 1), q = v => [v[0], v[1] - dk, v[2] * 0.97]; this.face([q(a), q(b), q(c), q(d)], TEAK, i < 5 ? mul(WARM, (o.aft || 0.12) * 0.3) : OFF, mid); }
      for (const sd of [-1, 1]) for (let i = 0; i < (this.lite ? 0 : 24); i++) { const a = i / 24, b = (i + 1) / 24, t = o.rub || 0.8, V = [this.at(a, t, sd), this.at(b, t, sd), this.at(b, t + 0.055, sd), this.at(a, t + 0.055, sd)].map(p => [p[0], p[1], p[2] + sd * 0.045]); this.face(V, o.rubC || [0.3, 0.31, 0.32], OFF, mid); }
      return this;
    },
    // a strip of the hull's side: portlights
    ports(s0, s1, t0, t1, n, lit, r) { for (const sd of [-1, 1]) for (let k = 0; k < n; k++) { const a = s0 + (s1 - s0) * (k + 0.12) / n, b = s0 + (s1 - s0) * (k + 0.88) / n, V = [this.at(a, t0, sd), this.at(b, t0, sd), this.at(b, t1, sd), this.at(a, t1, sd)].map(p => [p[0], p[1], p[2] + sd * 0.03]); this.face(V, GLASS, r() < lit ? mul(WARM, 0.55) : OFF, [0, 0.5, 0]); } },
    // a house on deck: rounded at the front, a low wall, a band of glass in panes, and a roof that stands out over it
    house(x0, x1, W, y, h, o) {
      const n = this.lite ? 4 : 7, rk = o.rake == null ? 0.9 : o.rake, ring = (g, yy, back) => { const V = [], t = (yy - y) / h, xf = x1 + g - rk * t * h, w = W / 2 + g; V.push([x0 - (back == null ? g : back), yy, -w]); for (let k = 0; k <= n; k++) { const a = -Math.PI / 2 + Math.PI * k / n, R = Math.min(w, (o.nose || 1.7)); V.push([xf - R + Math.cos(a) * R, yy, Math.sin(a) * w]); } V.push([x0 - (back == null ? g : back), yy, w]); return V; };
      const y1 = y + h * (this.white ? 0.4 : o.sill == null ? 0.26 : o.sill), y2 = y + h - (this.white ? 0.17 * h : o.roof || 0.17), A = ring(0, y), Bb = ring(0, y1), G0 = ring(-0.05, y1), G1 = ring(-0.05, y2), T0 = ring(0.02, y2), c = [(x0 + x1) / 2, y + h / 2, 0], m = A.length, glow = mul(WARM, 0.045);
      const wall = (P0, P1, col, e) => { for (let k = 0; k < m; k++) { const j = (k + 1) % m; this.face([P0[k], P0[j], P1[j], P1[k]], col, typeof e === 'function' ? e(k) : e, c); } };
      wall(A, Bb, WHITE, glow);
      // (the frames: a dark band behind the panes, or one looks through between them and out on the other side)
      if (!this.lite) wall(ring(-0.1, y1), ring(-0.1, y2), [0.085, 0.088, 0.094], mul(WARM, 0.015));
      // (the panes: the long sides split up, some rooms lit bright, some low, a few dark)
      const r = o.r, lit = o.lit == null ? 0.75 : o.lit, pane = () => r() < lit ? mul(r() < 0.25 ? [1, 0.86, 0.68] : WARM, 0.35 + r() * 0.75) : mul(WARM, 0.04);
      for (let k = 0; k < m; k++) {
        const j = (k + 1) % m, a = G0[k], b = G0[j], d = G1[k], e = G1[j], l = Math.hypot(b[0] - a[0], b[2] - a[2]), q = Math.max(1, Math.round(l / (o.pane || 1.9) / (this.lite ? 2 : 1))), one = pane(), front = k > 0 && k < m - 2;
        // (seen from the quay it is the stern that shows: white, with a pair of glass doors in the middle down to the deck)
        if (this.white && k === m - 1) { const f = (u, v, w) => [0, 1, 2].map(i => u[i] + (v[i] - u[i]) * w), a0 = A[k], b0 = A[j]; this.face([a, f(a, b, 0.27), f(d, e, 0.27), d], WHITE, glow, c); this.face([f(a, b, 0.73), b, e, f(d, e, 0.73)], WHITE, glow, c); this.face([f(a0, b0, 0.29), f(a0, b0, 0.71), f(d, e, 0.71), f(d, e, 0.29)].map(p => [p[0] - 0.04, p[1], p[2]]), GLASS, mul(WARM, 0.5), c, 1.4); continue; }
        for (let z = 0; z < q; z++) { const f = (u, v, w) => [0, 1, 2].map(i => u[i] + (v[i] - u[i]) * w), g0 = (z + 0.04) / q, g1 = (z + 0.96) / q; const L = front ? mul(one, 0.45) : pane();
          if (this.lite || L[0] < 0.1) { this.face([f(a, b, g0), f(a, b, g1), f(d, e, g1), f(d, e, g0)], GLASS, L, c, 1.45); continue; }
          // (a room, not a lit panel: the lamps' line under its ceiling, the back wall, the dim lower part; here and there a curtain)
          const at = (g, t) => f(f(a, b, g), f(d, e, g), t), W0 = g0, W1 = r() < 0.3 ? g0 + (g1 - g0) * 0.72 : g1; if (W1 < g1) this.face([at(W1, 0), at(g1, 0), at(g1, 1), at(W1, 1)], GLASS, mul([1, 0.82, 0.62], L[0] * 0.3), c, 1.2);
          this.face([at(W0, 0), at(W1, 0), at(W1, 0.42), at(W0, 0.42)], GLASS, mul(L, 0.34), c, 1.25); this.face([at(W0, 0.42), at(W1, 0.42), at(W1, 0.86), at(W0, 0.86)], GLASS, mul(L, 0.8), c, 1.3); this.face([at(W0, 0.86), at(W1, 0.86), at(W1, 1), at(W0, 1)], GLASS, mul([1, 0.9, 0.74], L[0] * 2.1), c, 1); }
      }
      const R0 = ring(o.eave || 0.3, y2, o.aft || 0.3), R1 = ring(o.eave || 0.3, y + h, o.aft || 0.3); wall(R0, R1, WHITE, OFF); void T0;
      const cap = (V, up, e) => { const k = V.map(p => this.v(p, [0, up, 0], up > 0 ? WHITE : CREAM, e)); for (let i = 1; i + 1 < m; i++) up > 0 ? this.I.push(k[0], k[i + 1], k[i]) : this.I.push(k[0], k[i], k[i + 1]); }; // (they were wound the wrong way round: from the quay one saw a roof's sunlit top from below, white, and from above its shaded underside)
      cap(R1, 1, OFF); cap(R0, -1, mul(WARM, 0.32));
      // (behind the glass: a low line of sofas and tables, dark against the light)
      if (!this.lite) for (const s of [-1, 1]) for (let x = x0 + 0.5; x < x1 - (o.nose || 1.7) - rk * h - 0.8; x += 1.1 + r() * 1.5) this.face([[x, y1, s * (W / 2 + 0.012)], [x + 0.5 + r() * 0.6, y1, s * (W / 2 + 0.012)], [x + 0.5 + r() * 0.5, y1 + (y2 - y1) * (0.2 + r() * 0.3), s * (W / 2 + 0.012)], [x + 0.05, y1 + (y2 - y1) * (0.2 + r() * 0.25), s * (W / 2 + 0.012)]], [0.021, 0.018, 0.016], mul(WARM, 0.05), c);
      if ((o.aft || 0) > 1.5) for (const s of [-1, 1]) this.box(x0 - o.aft + 0.25, x0 - o.aft + 0.4, y, y2, s * (W / 2 - 0.1) - 0.045, s * (W / 2 - 0.1) + 0.045, WHITE, glow);
      return y + h;
    },
    rail(x0, x1, y, step, c = GREY) { if (this.lite) return; for (const sd of [-1, 1]) { for (let x = x0; x < x1 - 0.01; x += step) { const e = Math.min(x1, x + step), a = this.half(x) * 0.96, b = this.half(e) * 0.96, ya = this.sheer(x) + y, yb = this.sheer(e) + y; this.face([[x, ya, sd * a], [e, yb, sd * b], [e, yb + 0.045, sd * b], [x, ya + 0.045, sd * a]], c, OFF, [0, 0, 0]); this.face([[x, this.sheer(x), sd * a], [x + 0.05, this.sheer(x), sd * a], [x + 0.05, ya, sd * a], [x, ya, sd * a]], c, OFF, [0, 0, 0]); } } },
    ball(x, y, z, R, c, e = OFF) { const n = this.lite ? 5 : 8, m = this.lite ? 3 : 5, K = []; for (let j = 0; j <= m; j++) { K[j] = []; for (let i = 0; i <= n; i++) { const a = -Math.PI / 2 + Math.PI * j / m, b = i / n * Math.PI * 2, q = [Math.cos(a) * Math.cos(b), Math.sin(a), Math.cos(a) * Math.sin(b)]; K[j][i] = this.v([x + q[0] * R, y + q[1] * R, z + q[2] * R], q, c, e); } } for (let j = 0; j < m; j++) for (let i = 0; i < n; i++) { const a = K[j][i], b = K[j][i + 1], d = K[j + 1][i + 1], g = K[j + 1][i]; this.I.push(a, d, b, a, g, d); } },
    // a slanted bar between two points of the boat's side view, at side z, its thickness t along the boat
    bar(x0, y0, x1, y1, t, z, w, c) { const m = [(x0 + x1) / 2, (y0 + y1) / 2, z], A = [[x0, y0], [x0 + t, y0], [x1 + t, y1], [x1, y1]]; for (const s of [-1, 1]) this.face(A.map(q => [q[0], q[1], z + s * w / 2]), c, OFF, m); for (let k = 0; k < 4; k++) { const a = A[k], b = A[(k + 1) % 4]; this.face([[a[0], a[1], z - w / 2], [a[0], a[1], z + w / 2], [b[0], b[1], z + w / 2], [b[0], b[1], z - w / 2]], c, OFF, m); } },
    geo(flip) {
      const g = new THREE.BufferGeometry(), I = flip ? this.I.slice() : this.I; if (flip) for (let i = 0; i < I.length; i += 3) { const q = I[i + 1]; I[i + 1] = I[i + 2]; I[i + 2] = q; }
      g.setAttribute('position', new THREE.Float32BufferAttribute(this.P, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(this.N, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(this.C, 3)); g.setAttribute('aE', new THREE.Float32BufferAttribute(this.E, 4)); g.setIndex(I); return g;
    }
  };

  // the three of them; len: their own length, which a boat's scale is counted from. lamps: x, height, side, colour, strength
  const KIND = {
    yacht(lite, white) {
      const p = new Pen(lite, white), r = U.rng(31); p.hull(30, 6.8, 2.5, { sheer: 0.42, aft: 0.2 }); p.ports(0.34, 0.7, 0.46, 0.64, 9, 0.45, r);
      let y = p.house(-8.5, 6.2, 5.3, 2.55, 2.35, { r, aft: 3.6, eave: 0.3, nose: 2.4, rake: 1.25, pane: 1.7 }); y = p.house(-6.4, 2.0, 4.1, y, 2.05, { r, aft: 2.4, eave: 0.32, nose: 1.9, rake: 1.15, lit: 0.85, pane: 1.5 });
      // the flybridge: a windscreen, seats, a leaning arch that carries a hard top, domes and a light
      p.box(-1.1, -0.95, y, y + 0.55, -1.6, 1.6, GLASS); p.box(-3.4, -2.2, y, y + 0.5, -1.5, 1.5, CREAM); for (const s of [-1, 1]) { p.bar(-5.6, y, -4.2, y + 1.7, 0.55, s * 1.7, 0.1, WHITE); p.bar(-1.4, y + 0.5, -2, y + 1.7, 0.09, s * 1.55, 0.07, WHITE); }
      p.box(-5, -1.7, y + 1.7, y + 1.8, -1.85, 1.85, WHITE, OFF, mul(WARM, 0.3)); p.ball(-4.1, y + 2.15, 1, 0.38, WHITE); p.ball(-4.1, y + 2.15, -1, 0.38, WHITE); p.bar(-3.7, y + 1.8, -4.1, y + 3.5, 0.09, 0, 0.09, WHITE); p.box(-4.05, -3.85, y + 2.7, y + 2.78, -0.75, 0.75, WHITE);
      // decks: a sunbed forward, sofas and a table aft, the bathing platform with its lights
      p.rail(3, 14.4, 0.8, 1.3); p.box(7.6, 10.4, 2.95, 3.2, -1.25, 1.25, CREAM); p.box(-13.6, -12.9, 2.42, 2.95, -2, 2, CREAM); p.box(-12.1, -11.1, 2.42, 2.9, -0.8, 0.8, TEAK); p.box(-15.9, -14.6, 0.4, 0.52, -2.35, 2.35, TEAK, mul([0.4, 0.75, 1], 0.1)); for (const s of [-1, 1]) p.bar(-15, 0.5, -13.9, 2.4, 0.5, s * 1.8, 0.5, WHITE);
      return { pen: p, len: 30, lamps: [[-4.05, y + 3.6, 0, [1, 0.95, 0.86], 0.8], [-11.6, 4.3, 0, WARM, 0.9], [0.5, 4.2, 2.7, WARM, 0.8], [0.5, 4.2, -2.7, WARM, 0.8], [-15.6, 0.7, 0, [0.35, 0.72, 1], 0.7]] };
    },
    sail(lite, white) {
      const p = new Pen(lite, white), r = U.rng(57); p.hull(14, 4, 1.25, { sheer: 0.3, sharp: 1.9, aft: 0.12 }); p.ports(0.35, 0.62, 0.55, 0.72, 3, 0.5, r); p.house(-1.8, 2.9, 2.2, 1.25, 0.85, { r, sill: 0.4, eave: 0.06, aft: 0.1, nose: 1, rake: 1.4, lit: 0.6, pane: 1.1 });
      p.box(0.565, 0.675, 1.3, 19, -0.05, 0.05, ALU); p.box(-4.9, 0.56, 3.09, 3.2, -0.04, 0.04, ALU); p.box(-4.7, 0.4, 3.2, 3.62, -0.17, 0.17, [0.12, 0.17, 0.27]); p.box(0.585, 0.655, 11.52, 11.58, -1.2, 1.2, ALU);
      const stay = (a, b) => { const d = 0.03; for (const [i, j] of [[d, 0], [0, d]]) p.face([[a[0] - i, a[1], a[2] - j], [a[0] + i, a[1], a[2] + j], [b[0] + i, b[1], b[2] + j], [b[0] - i, b[1], b[2] - j]], GREY, OFF, [0, 0, 9]); };
      stay([6.9, 1.7, 0], [0.7, 18.6, 0]); stay([-6.9, 1.4, 0], [0.5, 18.9, 0]); for (const s of [-1, 1]) { stay([0.5, 1.4, s * 1.8], [0.6, 11.5, s * 1.2]); stay([0.6, 11.6, s * 1.2], [0.6, 18.7, 0]); } p.rail(-6.6, 6.4, 0.6, 1.6);
      return { pen: p, len: 14, lamps: [[0.62, 19.2, 0, [1, 0.96, 0.9], 0.9], [-3.4, 1.9, 0, WARM, 0.55]] };
    },
    // the big ones, from 38 m: three decks, balconies along them, a radar arch with domes
    mega(lite, white) {
      const p = new Pen(lite, white), r = U.rng(13); p.hull(52, 9.4, 4, { sheer: 0.3, sharp: 2.6, aft: 0.2, rub: 0.86 }); p.ports(0.22, 0.78, 0.4, 0.54, 18, 0.5, r);
      let y = p.house(-15, 13, 7.9, 4.1, 2.6, { r, aft: 5.6, eave: 0.35, nose: 3.4, rake: 1.2, pane: 2.1, roof: 0.2 }); y = p.house(-13, 8, 6.8, y, 2.5, { r, aft: 5, eave: 0.6, nose: 3, rake: 1.1, pane: 1.9, lit: 0.8, roof: 0.2 }); y = p.house(-9, 2.5, 5.2, y, 2.3, { r, aft: 4, eave: 0.5, nose: 2.3, rake: 1.1, pane: 1.7, lit: 0.85, roof: 0.18 });
      for (const s of [-1, 1]) p.bar(-8.6, y, -6.6, y + 2.6, 1, s * 1.9, 0.16, WHITE); p.box(-7.9, -4.2, y + 2.6, y + 2.74, -2.2, 2.2, WHITE, OFF, mul(WARM, 0.3)); p.ball(-6.4, y + 3.35, 1.3, 0.62, WHITE); p.ball(-6.4, y + 3.35, -1.3, 0.62, WHITE); p.bar(-5.6, y + 2.74, -6.2, y + 5.6, 0.16, 0, 0.16, WHITE); p.box(-6.2, -5.9, y + 4.4, y + 4.5, -1.2, 1.2, WHITE); p.box(-2.4, -2.2, y, y + 0.6, -2, 2, GLASS);
      p.rail(9, 25, 0.95, 1.7); p.box(15, 18.5, 4.6, 4.9, -1.6, 1.6, CREAM); p.box(-24, -22.8, 3.95, 4.6, -3, 3, CREAM); p.box(-21, -19.4, 3.95, 4.5, -1.2, 1.2, TEAK); p.box(-27.6, -25.6, 0.5, 0.68, -3.4, 3.4, TEAK, mul([0.4, 0.75, 1], 0.1)); for (const s of [-1, 1]) p.bar(-26, 0.6, -24.2, 3.9, 0.8, s * 2.5, 0.8, WHITE);
      return { pen: p, len: 52, lamps: [[-6.1, y + 5.8, 0, [1, 0.95, 0.86], 0.9], [-19, 6.6, 0, WARM, 1], [-17, 9.1, 0, WARM, 0.8], [0, 6.6, 4, WARM, 0.9], [0, 6.6, -4, WARM, 0.9], [-27, 0.9, 0, [0.35, 0.72, 1], 0.9]] };
    },
    // a small open motorboat: a raked windscreen, seats, a sunbed over the engine
    launch(lite, white) {
      const p = new Pen(lite, white), r = U.rng(71); p.hull(9, 2.9, 0.95, { sheer: 0.4, sharp: 2.1, aft: 0.06, rub: 0.84 }); void r;
      const W = [[1.7, -1.05], [2.35, -0.5], [2.35, 0.5], [1.7, 1.05]]; for (let k = 0; k < 3; k++) { const a = W[k], b = W[k + 1]; p.face([[a[0], 1, a[1]], [b[0], 1, b[1]], [b[0] - 0.75, 1.62, b[1] * 0.92], [a[0] - 0.75, 1.62, a[1] * 0.92]], GLASS, OFF, [0, 1, 0]); }
      for (const s of [-1, 1]) { p.face([[1.7, 1, s * 1.05], [0.95, 1.62, s * 0.97], [-0.1, 1.05, s * 1.12]], GLASS, OFF, [0, 1, 0]); p.box(-0.5, 0.2, 0.9, 1.4, s * 0.6 - 0.3, s * 0.6 + 0.3, CREAM); }
      p.box(-3.9, -2.2, 0.9, 1.22, -1.05, 1.05, CREAM); p.box(-1.9, -1.4, 0.9, 1.35, -1, 1, CREAM); p.box(2.7, 3.9, 1.05, 1.16, -0.55, 0.55, CREAM); if (!lite) for (const s of [-1, 1]) p.bar(-1.9, 1.05, -1.4, 2.05, 0.1, s * 1.1, 0.07, GREY); if (!lite) p.box(-1.55, -1.3, 2, 2.1, -1.15, 1.15, GREY); p.rail(2.4, 4.2, 0.35, 0.9);
      return { pen: p, len: 9, lamps: [[-1.4, 2.2, 0, [1, 0.95, 0.88], 0.45]] };
    },
    tour(lite) {
      const p = new Pen(lite), r = U.rng(83); p.hull(22, 5.2, 1.35, { sheer: 0.55, sharp: 2.8, aft: 0.3 }); p.house(-1.2, 6.2, 3.9, 1.35, 2.15, { r, aft: 7.6, eave: 0.45, nose: 1.4, rake: 0.5, lit: 1, sill: 0.34, pane: 1.3 });
      for (const s of [-1, 1]) { for (let x = -8; x < -1.6; x += 1.6) p.box(x - 0.05, x + 0.05, 1.35, 3.16, s * 1.9 - 0.05, s * 1.9 + 0.05, WHITE, mul(WARM, 0.1)); p.box(-8.6, -1.2, 1.35, 1.95, s * 2 - 0.05, s * 2 + 0.05, [0.5, 0.09, 0.08], mul(WARM, 0.05)); p.box(-9, 6, 3.42, 3.5, s * 2.42 - 0.04, s * 2.42 + 0.04, WHITE, mul([1, 0.78, 0.48], 1.3)); }
      for (let x = -7.6; x < -1.8; x += 1.5) p.box(x, x + 0.5, 1.35, 1.8, -1.4, 1.4, TEAK, mul(WARM, 0.12)); p.box(3.2, 3.35, 3.5, 5.4, -0.06, 0.06, WHITE); p.rail(6.4, 10.4, 0.7, 1.2);
      return { pen: p, len: 22, lamps: [[3.28, 5.5, 0, [1, 0.95, 0.86], 0.8], [-5.5, 3.1, 2.2, WARM, 1], [-5.5, 3.1, -2.2, WARM, 1], [1.5, 3, 2.2, WARM, 0.9], [1.5, 3, -2.2, WARM, 0.9], [-9, 3, 0, WARM, 0.8]] };
    }
  };

  // (a name may carry W, the white ones, and L, the plain ones for boats far from the lap: 'megaWL')
  const make = (name, lite) => { const [, k, w, l] = /^([a-z]+)(W?)(L?)$/.exec(name); return KIND[k](lite || !!l, !!w); };

  // A point's mirror image: turned over at the water line (drawn out by a third, as ripples do). Its place on the water and
  // the depth there are worked out for each pixel: along the line of sight, as far as the water. Parts of one boat all lie
  // on the same spot of water then, so a trace of their own distance is left in, for the near side to hide the far one.
  const PROJ = 'varying float uMbY; varying vec3 vMbW; varying float vMbC; varying vec2 vMbZ;\nvec4 mbClip(vec3 w, float s) { vMbW = vec3(w.x, uMbY - (w.y - uMbY) * s, w.z); vec4 c = projectionMatrix * viewMatrix * vec4(vMbW, 1.0); vMbC = c.w; vMbZ = vec2(projectionMatrix[2][2], projectionMatrix[3][2]); return c; }\n';
  const SEEN = 'varying float uMbY; varying vec3 vMbW; varying float vMbC; varying vec2 vMbZ; float mbK() { float e = max(cameraPosition.y - uMbY, 0.05); return e / max(cameraPosition.y - vMbW.y, e); }\nvec3 mbP() { return cameraPosition + (vMbW - cameraPosition) * mbK(); }\nfloat mbDepth(float near) { float d = vMbC * mbK() * (near + 0.004 * vMbC / (vMbC + 1000.0));\n#if defined( MB_REV )\n  return MB_REV / d;\n#elif defined( USE_LOGDEPTHBUF ) && defined( USE_LOGDEPTHBUF_EXT )\n  return log2(1.0 + d) * logDepthBufFC * 0.5;\n#else\n  return 0.5 - 0.5 * vMbZ.x + 0.5 * vMbZ.y / d;\n#endif\n}\n';
  const NOISE = 'float mbH1(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }\nfloat mbN(vec2 p){ vec2 i = floor(p), f = p - i; f *= f * (3.0 - 2.0 * f); i = mod(i, 289.0); return mix(mix(mbH1(i), mbH1(i + vec2(1.0, 0.0)), f.x), mix(mbH1(i + vec2(0.0, 1.0)), mbH1(i + 1.0), f.x), f.y); }\n';
  // (broken up in thin lines across the line of sight, finer near, drawn together with the height it shows; past a few hundred metres evenly)
  const RIPPLE = 'float mbRip(vec3 P, float h) { vec2 vd = normalize(P.xz - cameraPosition.xz), e = vec2(dot(P.xz, vd), dot(P.xz, vec2(-vd.y, vd.x))); float px = fwidth(e.x), k = clamp(h / 9.0, 0.0, 1.0), n = mbN(vec2(e.x * 2.3 - uMbT * 0.6, e.y * 0.42)) * 0.55 + mbN(vec2(e.x * 5.9 + uMbT * 1.2, e.y * 1.1)) * 0.45; return mix(mix(1.0, smoothstep(0.24 + 0.16 * k, 0.6, n), 0.25 + 0.6 * k), 0.8 - 0.25 * k, smoothstep(0.12, 0.6, px)); }\nfloat mbF(vec3 P) { float c = clamp(-normalize(P - cameraPosition).y + 0.05, 0.0, 1.0); return 0.02 + 0.98 * pow(1.0 - c, 5.0); }\n';
  // (the same by the harbour's own ripples, js/r3-harbour.js: a wave that leans to or from the eye shows something else than the
  // boat, the more so the higher up the boat the image is; soft at its edges, and no more in dashes)
  const RIPPLE2 = 'uniform sampler2D uRip; float mbSl = 0.0;\nfloat mbRip(vec3 P, float h) { vec2 q = P.xz, vd = normalize(q - cameraPosition.xz), A = vec2(dot(q, vec2(0.83, 0.56)), dot(q, vec2(-0.56, 0.83))), B = vec2(dot(q, vec2(0.35, 0.937)), dot(q, vec2(-0.937, 0.35))); vec2 a = texture2D(uRip, A / vec2(12.7, 20.3) + uMbT * vec2(0.045, 0.006)).rg - 0.5, b = texture2D(uRip, B / vec2(4.3, 6.1) + uMbT * vec2(-0.05, 0.085)).rg - 0.5; float px = length(fwidth(q)), k = clamp(h / 9.0, 0.0, 1.0); mbSl = dot(vec2(0.83, 0.56) * a.x + vec2(-0.56, 0.83) * a.y * 0.6, vd) + 0.8 * dot(vec2(0.35, 0.937) * b.x + vec2(-0.937, 0.35) * b.y * 0.7, vd); return mix(1.0 - (0.35 + 0.6 * k) * smoothstep(-0.02, 0.2 - 0.06 * k, abs(mbSl + 0.03) * (0.55 + 1.5 * k) - 0.02), 0.8 - 0.3 * k, smoothstep(0.15, 0.8, px)); }\nfloat mbF(vec3 P) { float c = clamp(-normalize(P - cameraPosition).y + 0.05, 0.0, 1.0); return 0.02 + 0.98 * pow(1.0 - c, 5.0); }\n';
  // What a boat is made of, told apart by the colours it is drawn in: vBm.x teak, .y glass, vBh the hull's paint. The hull is dark
  // under water, with a stripe of colour a hand above it; the paint is glossy; teak lies in planks of nine centimetres with black
  // seams, their joints staggered; glass takes a tenth of what it faces.
  const SKIN = `
  { float y = vBp.y * vBs, e = fwidth(y) + 0.004, z = 0.75 + 0.25 * min(vBs * 1.2, 2.0); vec3 st = max(vColor.r, vColor.b) < 0.3 ? vec3(0.6, 0.6, 0.58) : vBk < 0.55 ? vec3(0.018, 0.03, 0.075) : vBk < 0.8 ? vec3(0.02) : vec3(0.23, 0.016, 0.018);
    if (vBh > 0.5) { diffuseColor.rgb = mix(diffuseColor.rgb, st, smoothstep(0.24 * z - e, 0.24 * z + e, y) * (1.0 - smoothstep(0.42 * z - e, 0.42 * z + e, y))); diffuseColor.rgb = mix(vec3(0.02, 0.026, 0.026), diffuseColor.rgb, smoothstep(0.12 * z - e, 0.12 * z + e, y)); }
  }
`, PLANKS = `
  if (vBm.x > 0.5) { vec2 p = vBp.xz * vBs / vec2(2.6, 0.09); float f = max(fwidth(p.y), 1e-4), r = floor(p.y), h = fract(sin(r * 91.7) * 4375.5), x = p.x + h * 7.0, h2 = fract(sin(r * 37.1 + floor(x) * 113.3) * 9631.3), g = abs(fract(p.y) - 0.5) * 2.0, m = 1.0 - smoothstep(0.35, 1.1, f), j = abs(fract(x) - 0.5) * 2.0, up = smoothstep(0.4, 0.7, abs(vBn.y));
    float seam = max(smoothstep(0.84 - f, 0.92 + f, g), smoothstep(0.994, 0.998, j) * 0.8) * up; diffuseColor.rgb = vec3(0.262, 0.182, 0.122) * mix(1.0, 0.78 + 0.44 * h2, m); diffuseColor.rgb *= mix(0.88, 1.0 - 0.86 * seam, m); }
`;
  // A boat's own shade: which parts of the room round it are taken up, as a small picture in three dimensions, once more blurred
  // (r) and once hardly (g). The shader looks a hand's breadth off the surface how closed in it is, and along the way to the sun
  // whether something stands in it: the corners go dark, the roofs throw shade on the decks. No mesh, no shadow pass. The thin
  // parts (rails, stays, masts) are left out, they would show as beams.
  const CELL = 0.4;
  function volume(p, len) {
    if (!THREE.Data3DTexture) return null; const k = CELL * Math.max(0.55, len / 34), P = p.P, lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9], T = [];
    for (let i = 0; i < p.I.length; i += 3) { const V = [0, 1, 2].map(e => { const q = p.I[i + e] * 3; return [P[q], P[q + 1], P[q + 2]]; }), L = [[0, 1], [1, 2], [2, 0]].map(([a, b]) => Math.hypot(V[a][0] - V[b][0], V[a][1] - V[b][1], V[a][2] - V[b][2])), s = (L[0] + L[1] + L[2]) / 2, A = Math.sqrt(Math.max(0, s * (s - L[0]) * (s - L[1]) * (s - L[2]))); if (2 * A / Math.max(...L) < 0.26) continue; T.push([V, L]); for (const v of V) for (let e = 0; e < 3; e++) { lo[e] = Math.min(lo[e], v[e]); hi[e] = Math.max(hi[e], v[e]); } }
    if (!T.length) return null; for (let e = 0; e < 3; e++) { lo[e] -= 3 * k; hi[e] += 3 * k; } const n = [0, 1, 2].map(e => Math.ceil((hi[e] - lo[e]) / k)), N = n[0] * n[1] * n[2]; let a = new Float32Array(N); const at = (x, y, z) => (z * n[1] + y) * n[0] + x;
    for (const [V, L] of T) { const m = Math.max(1, Math.ceil(Math.max(...L) / (k * 0.6))); for (let i = 0; i <= m; i++) for (let j = 0; j <= m - i; j++) { const u = i / m, v = j / m, q = [0, 1, 2].map(e => Math.floor((V[0][e] + (V[1][e] - V[0][e]) * u + (V[2][e] - V[0][e]) * v - lo[e]) / k)); a[at(q[0], q[1], q[2])] = 1; } }
    const blur = s => { for (const d of [1, n[0], n[0] * n[1]]) { const o = new Float32Array(N); for (let i = d; i < N - d; i++) o[i] = (s[i - d] + 2 * s[i] + s[i + d]) / 4; s = o; } return s; }, g = blur(a); a = blur(blur(g)); const o = new Uint8Array(N * 2); for (let i = 0; i < N; i++) { o[i * 2] = Math.min(255, a[i] * 255); o[i * 2 + 1] = Math.min(255, g[i] * 255); }
    const t = new THREE.Data3DTexture(o, n[0], n[1], n[2]); t.format = THREE.RGFormat; t.type = THREE.UnsignedByteType; t.minFilter = t.magFilter = THREE.LinearFilter; t.unpackAlignment = 1; t.needsUpdate = true;
    return { t, o: new THREE.Vector3(...lo), d: new THREE.Vector3(1 / (n[0] * k), 1 / (n[1] * k), 1 / (n[2] * k)), k };
  }
  let bodyM = null, imgM = null, glM = null, KG = null, plainM = false;
  const shaded = new Map();
  function materials(std, lite) {
    const S3 = F1.R3S.U; if (bodyM && plainM === lite) return; plainM = lite; shaded.clear(); B.std = std;
    const base = (sh, S) => {
      if (!/uniform float uSelfK/.test(sh.fragmentShader)) { sh.uniforms.uSelfK = S3.uSelfK; sh.fragmentShader = 'uniform float uSelfK;\n' + sh.fragmentShader; }
      const has = (t, n) => new RegExp('uniform[^;]*\\b' + n + '\\b').test(t), V = 'varying vec3 vBp, vBn, vBl; varying vec2 vBm; varying float vBs, vBh, vBk;\n'; if (!has(sh.vertexShader, 'uSunDir')) sh.vertexShader = 'uniform vec3 uSunDir;\n' + sh.vertexShader; for (const n of ['uSunDir', 'uSunCol']) { sh.uniforms[n] = S3[n]; if (!has(sh.fragmentShader, n)) sh.fragmentShader = 'uniform vec3 ' + n + ';\n' + sh.fragmentShader; }
      sh.vertexShader = V + 'attribute vec4 aE; attribute vec4 iB; varying vec3 vBe;\n' + sh.vertexShader.replace('#include <color_vertex>', '#include <color_vertex>\n  vBp = position; vBn = normal; vBs = length(instanceMatrix[0].xyz); vBh = aE.w; vBk = fract(abs(instanceMatrix[3].x) * 0.317 + abs(instanceMatrix[3].z) * 0.713); vBl = normalize(vec3(dot(instanceMatrix[0].xyz, uSunDir), dot(instanceMatrix[1].xyz, uSunDir), dot(instanceMatrix[2].xyz, uSunDir))); vBm = vec2(step(abs(color.r - 0.27) + abs(color.g - 0.185) + abs(color.b - 0.12), 0.01), step(max(color.r, max(color.g, color.b)), 0.031));\n  vColor.rgb *= mix(vec3(1.0), iB.rgb, aE.w); vBe = aE.rgb * iB.w + vColor.rgb * vec3(0.036, 0.038, 0.044) + vec3(0.003, 0.0033, 0.004);'); void S; // (the glow of a lit town on both shores: without it a dark hull at anchor was a black slab)
      sh.fragmentShader = V + 'varying vec3 vBe;\n' + sh.fragmentShader.replace('#include <color_fragment>', '#include <color_fragment>' + SKIN).replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n  totalEmissiveRadiance += vBe * ' + NIGHT + ';');
    };
    // (vol: the boat's shade. The light that comes back up off the water reaches what faces down and out, by day)
    const skin = vol => { const m = std({ vertexColors: true, roughness: 0.3, metalness: 0 }); m.userData = { patchKey: lite ? 'boat' : vol ? 'boatV' : 'boatF', patchExtra: sh => { base(sh); if (lite) return; if (vol) Object.assign(sh.uniforms, { uBv: { value: vol.t }, uBo: { value: vol.o }, uBd: { value: vol.d }, uBk: { value: vol.k } });
      sh.fragmentShader = (vol ? 'uniform highp sampler3D uBv; uniform vec3 uBo, uBd; uniform float uBk;\n' : '') + sh.fragmentShader.replace('#include <roughnessmap_fragment>', PLANKS + '#include <roughnessmap_fragment>\n  roughnessFactor = vBm.y > 0.5 ? 0.06 : vBm.x > 0.5 ? 0.72 : vBh > 0.5 ? 0.11 : 0.3;')
        .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\n  if (vBm.y > 0.5) { vec2 p = floor(vec2(vBp.x * vBs / 1.7, vBp.y * vBs / 2.3) + 0.5 * vBp.y * vBs); normal = normalize(normal + (vec3(fract(sin(dot(p, vec2(12.9, 78.2))) * 4375.5), fract(sin(dot(p, vec2(39.3, 11.1))) * 9631.3), 0.5) - 0.5) * 0.09); } // (each pane set a little its own way: no two show the same piece of sky)').replace('#include <lights_physical_fragment>', '#include <lights_physical_fragment>\n  material.specularColor = mix(material.specularColor, vec3(0.17, 0.176, 0.182), vBm.y);')
        .replace('#include <lights_fragment_end>', '#include <lights_fragment_end>\n  { float day = smoothstep(0.03, 0.45, uSelfK), ao = 1.0; vec3 bn = normalize(vBn);' + (vol ? `
    vec3 p0 = vBp + bn * uBk * 1.5; ao = 1.0 - 0.68 * smoothstep(0.18, 0.62, texture(uBv, (p0 - uBo) * uBd).r); float sh = 0.0, t = uBk * 1.3; for (int i = 0; i < 7; i++) { sh = max(sh, texture(uBv, (vBp + bn * uBk * 1.6 + vBl * t - uBo) * uBd).g * (1.0 - 0.05 * float(i))); t *= 1.42; } float lit = mix(1.0, 1.0 - smoothstep(0.2, 0.46, sh), day);
    reflectedLight.directDiffuse *= lit; reflectedLight.directSpecular *= lit; reflectedLight.indirectDiffuse *= ao; reflectedLight.indirectSpecular *= mix(0.35, 1.0, ao);` : '') + `
    reflectedLight.indirectDiffuse += uSunCol * max(uSunDir.y, 0.0) * diffuseColor.rgb * (0.085 * day * ao) * (0.5 - 0.5 * bn.y); }`); } }; F1.R3S.patch(m); return m; };
    bodyM = skin(null); B.skin = skin;
    // (vol: with the boat's room to look into the image has no edge of its own. From the water the line of sight goes up, steeper or
    // flatter as the wave leans, through that room: where it meets boat the image is there, where it meets none it is water. One answer
    // for the whole boat: asked of each of its parts by itself, a near part all but gone still hid the far one, in hard dashes)
    const rev = F1.R3S.reversed ? { MB_REV: F1.R3S.reversed.toFixed(4) } : {}, image = vol => { const m = std({ vertexColors: true, roughness: 0.6, metalness: 0 }); m.transparent = true;
    m.userData = { patchKey: lite ? 'boatImg' : vol ? 'boatImgV' : 'boatImgR', patchExtra: sh => { // (what comes up out of the water itself stays where the boat's image keeps the sky off it)
      base(sh); sh.uniforms.uMbT = S3.uWindT; sh.uniforms.uHbC = { value: !lite && F1.CityFloor && F1.CityFloor.blue || new THREE.Vector3() }; const rip = !lite && F1.R3Harbour && F1.R3Harbour.ripples ? F1.R3Harbour.ripples() : null; if (rip) sh.uniforms.uRip = { value: rip }; if (vol) Object.assign(sh.uniforms, { uBv: { value: vol.t }, uBo: { value: vol.o }, uBd: { value: vol.d } });
      sh.vertexShader = sh.vertexShader.replace('void main() {', PROJ + (vol && rip ? 'varying vec3 vMbL;\n' : '') + 'void main() {').replace('#include <logdepthbuf_vertex>', (vol && rip ? '  { vec3 d = cameraPosition - instanceMatrix[3].xyz; vMbL = vec3(dot(d, instanceMatrix[0].xyz) / dot(instanceMatrix[0].xyz, instanceMatrix[0].xyz), dot(d, instanceMatrix[1].xyz) / dot(instanceMatrix[1].xyz, instanceMatrix[1].xyz), dot(d, instanceMatrix[2].xyz) / dot(instanceMatrix[2].xyz, instanceMatrix[2].xyz)); }\n' : '') + '  uMbY = instanceMatrix[3].y; gl_Position = mbClip((modelMatrix * instanceMatrix * vec4(transformed, 1.0)).xyz, 1.35);\n#include <logdepthbuf_vertex>');
      sh.fragmentShader = sh.fragmentShader.replace('void main() {', 'uniform float uMbT;\n' + SEEN + NOISE + (rip ? RIPPLE2 : RIPPLE) + (vol && rip ? 'uniform highp sampler3D uBv; uniform vec3 uBo, uBd; varying vec3 vMbL;\n' : '') + 'uniform vec3 uHbC;\nvoid main() {\n  if (vMbW.y > uMbY) discard;').replace('#include <logdepthbuf_fragment>', '#include <logdepthbuf_fragment>\n  gl_FragDepth = mbDepth(0.993);').replace('#include <opaque_fragment>', '  { vec3 mp = mbP(); outgoingLight *= mbF(mp); outgoingLight += mix(vec3(0.0026, 0.0118, 0.0113), vec3(0.0026, 0.0184, 0.0296), uHbC.z * smoothstep(110.0, 330.0, length(mp.xz - uHbC.xy))) * uSunCol * max(uSunDir.y, 0.0); diffuseColor.a = 0.94 * mbRip(mp, (uMbY - vMbW.y) / 1.35);' + (vol && rip ? ` vec3 q0 = vMbL + (vec3(vBp.x, -1.35 * vBp.y, vBp.z) - vMbL) * vMbL.y / (vMbL.y + 1.35 * vBp.y), rd = q0 - vMbL; float hl = max(length(rd.xz), 1e-3), e = atan(-rd.y, hl), up = tan(clamp(e + 2.2 * mbSl, 0.02, 1.45)) / 1.35, cv = 0.0; vec2 di = rd.xz / hl, lo = uBo.xz, hi = uBo.xz + 1.0 / uBd.xz, g = 1.0 / (di + vec2(1e-5)), ta = (lo - q0.xz) * g, tb = (hi - q0.xz) * g; float t0 = max(max(min(ta.x, tb.x), min(ta.y, tb.y)), 0.0), t1 = min(max(ta.x, tb.x), max(ta.y, tb.y));
    for (int i = 0; i < 9; i++) { float t = mix(t0, t1, (float(i) + 0.5) / 9.0); cv = max(cv, texture(uBv, (vec3(q0.x + di.x * t, max(t * up, 0.3), q0.z + di.y * t) - uBo) * uBd).r); } diffuseColor.a *= smoothstep(0.08, 0.34, cv);` : '') + ' }\n#include <opaque_fragment>');
    } };
    m.defines = Object.assign(m.defines || {}, rev); F1.R3S.patch(m); return m; };
    imgM = image(null); B.image = image;
    // the lamps' own light on the water: a line of glitter from each towards the eye
    glM = new THREE.ShaderMaterial({ defines: rev, uniforms: { uSelfK: S3.uSelfK, uMbT: S3.uWindT }, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false,
      vertexShader: '#include <common>\n#include <logdepthbuf_pars_vertex>\nattribute vec4 iL; attribute vec3 iC; varying vec3 vC; varying vec2 vQ; uniform float uSelfK;\n' + PROJ + 'void main(){ vQ = position.xy; vC = iC; uMbY = iL.w; float h = max(iL.y - uMbY, 0.3); vec3 w = vec3(iL.x, uMbY + h * mix(0.12, 3.4, position.y) + 1.2 * position.y, iL.z); gl_Position = mbClip(w, 1.0); gl_Position.x += position.x * max((0.34 + 0.04 * h) * projectionMatrix[0][0], 0.0013 * gl_Position.w) * 2.0;\n#include <logdepthbuf_vertex>\n  if (uSelfK > 0.45) gl_Position = vec4(2.0, 2.0, 2.0, 1.0); }',
      fragmentShader: '#include <common>\n#include <logdepthbuf_pars_fragment>\nuniform float uSelfK, uMbT; varying vec3 vC; varying vec2 vQ;\n' + SEEN + NOISE + RIPPLE + 'void main(){\n#include <logdepthbuf_fragment>\n  gl_FragDepth = mbDepth(0.985); vec3 vP = mbP();\n  vec2 vd = normalize(vP.xz - cameraPosition.xz), e = vec2(dot(vP.xz, vd), dot(vP.xz, vec2(-vd.y, vd.x))); float px = fwidth(e.x), n = mbN(vec2(e.x * 1.9 - uMbT * 0.7, e.y * 0.6)) * 0.6 + mbN(vec2(e.x * 4.6 + uMbT * 1.3, e.y * 1.5)) * 0.4, sw = mbN(vec2(e.x * 1.3 + 9.0 - uMbT * 0.7, 3.0)) - 0.5, dash = mix(smoothstep(0.42, 0.68, n) * 1.9, 0.8, smoothstep(0.15, 0.7, px)); float wx = clamp(vQ.x * 2.0 * (1.35 + sw) + sw * 0.9 * vQ.y, -1.0, 1.0), a = (1.0 - wx * wx) * smoothstep(0.0, 0.12, vQ.y) * exp(-2.4 * vQ.y); gl_FragColor = vec4(vC * a * dash * mbF(vP) * 1.7 * uSelfK * ' + NIGHT + ', 1.0);\n}' });
  }

  /* o: { root, std, lite }, L: [{ x, z, h (heading, about y), kind, len, col, lit }], y: the water's height. Returns what was drawn. */
  B.build = function* (o, L, y) {
    if (!o.root.add || !F1.R3S || !F1.R3S.U || !L.length) return null; materials(o.std, !!o.lite); const out = { boats: L.length, tris: 0, lamps: [] };
    const lite = !!o.lite; if (!KG || KG.lite !== lite) { KG = {}; Object.defineProperty(KG, 'lite', { value: lite }); }
    const names = new Set(); for (const b of L) { if (b.far && !lite) b.kind += 'L'; names.add(b.kind); }
    for (const k of names) if (!KG[k]) { yield 'boats'; const d = make(k, lite); KG[k] = { d, body: d.pen.geo(false), img: d.pen.geo(true), vol: lite || /L$/.test(k) ? null : volume(d.pen, d.len) }; d.pen = null; }
    const m4 = new THREE.Matrix4(), Q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), gl = [], gc = [];
    for (const k in KG) {
      const A = L.filter(b => b.kind === k); if (!A.length) continue; const G = KG[k], iB = new THREE.InstancedBufferAttribute(new Float32Array(A.length * 4), 4);
      const put = (src, m, name) => { const g = src.clone(); g.setAttribute('iB', iB); const im = new THREE.InstancedMesh(g, m, A.length); im.name = name; im.matrixAutoUpdate = false; return im; };
      let bm = bodyM; if (G.vol && !(bm = shaded.get(k))) shaded.set(k, bm = [B.skin(G.vol), B.image(G.vol)]); const im = put(G.body, G.vol ? bm[0] : bm, 'boats'), mi = put(G.img, G.vol ? bm[1] : imgM, 'boatsMirrored');
      A.forEach((b, i) => {
        const s = b.len / G.d.len, c = Math.cos(b.h), n = Math.sin(b.h); m4.compose(new THREE.Vector3(b.x, y, b.z), Q.setFromAxisAngle(up, b.h), new THREE.Vector3(s, s * (b.tall || 1), s)); im.setMatrixAt(i, m4); mi.setMatrixAt(i, m4); iB.setXYZW(i, b.col[0], b.col[1], b.col[2], b.lit);
        for (const [a, h, z, q, e] of G.d.lamps) { const X = b.x + (c * a + n * z) * s, Z = b.z + (-n * a + c * z) * s, l = e * Math.min(1, 0.4 + b.lit); out.lamps.push([X, y + h * s, Z, q, l]); gl.push(X, y + h * s, Z, y); gc.push(q[0] * l, q[1] * l, q[2] * l); }
      });
      im.computeBoundingSphere(); mi.boundingSphere = im.boundingSphere.clone(); mi.boundingSphere.radius += 60; im.castShadow = false; im.receiveShadow = false; mi.renderOrder = 1; o.root.add(im); o.root.add(mi); out.tris += G.body.index.count / 3 * A.length * 2; yield 'boats';
    }
    const g = new THREE.InstancedBufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute([-0.5, 0, 0, 0.5, 0, 0, 0.5, 1, 0, -0.5, 1, 0], 3)); g.setIndex([0, 1, 2, 0, 2, 3, 0, 2, 1, 0, 3, 2]); g.setAttribute('iL', new THREE.InstancedBufferAttribute(new Float32Array(gl), 4)); g.setAttribute('iC', new THREE.InstancedBufferAttribute(new Float32Array(gc), 3)); g.instanceCount = gl.length / 4;
    const q = new THREE.Mesh(g, glM); q.name = 'boatGlitter'; q.frustumCulled = false; q.matrixAutoUpdate = false; q.renderOrder = 3; o.root.add(q);
    return out;
  };
  F1.Boats = B;
})(typeof window !== 'undefined' ? window : globalThis);
