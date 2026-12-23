// The harbour towns' tunnel (js/trackgen2.js cityTunnel), after the one under Monaco's seafront hotel: tiled walls
// behind a walkway, a smooth dark slab, a row of lamps along the top of each wall, and a stone base over it that
// carries the hotel. Where the lap runs beside the water the seaward wall is a row of columns with the daylight
// coming in between them; anywhere else both sides are closed.
// Everything else reads the tunnel through these, never the generator's own record (F1.TrackGen2, the frozen ones):
//   F1.R3Tunnel.of(tr)         the lap's tunnel { i0, i1, style } or null. The one place that knows how a generator
//                              hands it over (tr.gen2.tunnel: { i0, i1 }, samples of the lap, across the start line or
//                              not; an optional `style`, a name in STYLES; an optional `open`, the stretches
//                              [from, to], in samples after i0, that may be open to the sea, anything else staying
//                              closed; an optional `low`: the lower, beamed ceiling of a long road tunnel). What it cannot use it refuses, with a
//                              warning, and the circuit is raced without a tunnel.
//   F1.R3Tunnel.inside(tr, k, m)   is sample k in it, or within m samples of a mouth
//   F1.R3Tunnel.STYLES         the variations: a new one is one more entry (a new wall finish: one more in WALLS)
//   F1.R3Tunnel.mask(tr, T)    the tunnel seen from above, for the light inside it (js/r3-shaders.js vTunK, vTunX)
//   F1.R3Tunnel.buildG(ctx)    its meshes, in steps
(function (G) {
  'use strict';
  const F1 = G.F1 = G.F1 || {}, U = F1.U, K = {};
  // The cross-section, metres: the wall stands WALL behind the barrier's face, the base's outer face OUT behind it; the
  // slab at CEIL, the base's top at TOP (js/render.js stands the hotel on it). NW: the half width that the shader's
  // sideways coordinate calls the wall (js/r3-shaders.js r3TunE has the lamps' place in it).
  const WALL = K.WALL = 1.5, OUT = K.OUT = 3.4, CEIL = K.CEIL = 5.6, TOP = K.TOP = 10.6, NW = K.NW = 7.2, BAND = 4.75, PLINTH = 0.95;
  const md = (i, n) => ((i % n) + n) % n;

  // ---- the variations. wall: a finish in WALLS; lamp: the light's colour; every, long: a fitting's spacing and length,
  // metres; door: how far apart the emergency exits; sign: the two directions; name, stucco: the hotel on top.
  // (The cross-section is the same for all: the light in it is worked out for these measures.)
  K.STYLES = {
    riviera: { wall: 'tile', lamp: '#fff4e6', every: 1.55, long: 1.2, door: 36, sign: ['PORT', 'CENTRE'], name: 'GRAND HOTEL DU PORT', stucco: '#d8cfc2' },
    corniche: { wall: 'panel', lamp: '#f4f6ff', every: 2.6, long: 1.9, door: 45, sign: ['PLAGES', 'GARE'], name: 'HOTEL BELLE RIVE', stucco: '#e6dcc4' },
    vieuxport: { wall: 'concrete', lamp: '#fff0dc', every: 3.0, long: 1.2, door: 30, sign: ['VIEUX PORT', 'GARE'], name: 'HOTEL DE LA MARINE', stucco: '#d9b9a0' },
  };
  // Harbour City's from layout 13 on (own: only for a tunnel that names them, so no older circuit changes its finish)
  Object.assign(K.STYLES, {
    promenade: { own: 1, wall: 'plate', lamp: '#fffaf4', every: 1.55, long: 1.2, door: 42, sign: ['PORT', 'PLAGE'], name: 'RESIDENCE DU QUAI', stucco: '#e2d3b8' },
    cape: { own: 1, wall: 'plate', lamp: '#fbfaf8', every: 1.9, long: 1.4, door: 48, sign: ['LE CAP', 'PORT'], name: 'PALAIS DU CAP', stucco: '#e9e1d0' },
  });
  // (a circuit's own if it names one; the premade circuits the first; a generated city by its id, the same every time)
  K.styleOf = (tr, raw) => {
    const names = Object.keys(K.STYLES).filter(n => !K.STYLES[n].own), want = (raw && raw.style) || (tr.def && tr.def.tunnelStyle), id = String(tr.id || (tr.def && tr.def.id) || '');
    if (K.STYLES[want]) return want;
    if (!/^gen/.test(id)) return names[0];
    let h = 7; for (const c of id) h = Math.imul(h ^ c.charCodeAt(0), 16777619) >>> 0;
    return names[(h >>> 8) % names.length];
  };
  const seen = new WeakMap();
  K.of = tr => {
    const raw = tr && tr.gen2 && tr.gen2.tunnel;
    if (!raw) return null;
    const c = seen.get(tr); if (c && c.raw === raw && c.i0 === raw.i0 && c.i1 === raw.i1) return c.T;
    let T = null, why = '';
    const N = tr.N, a = Math.round(raw.i0), n = md(Math.round(raw.i1) - a, N);
    if (!(N > 0) || !(tr.ds > 0) || !Number.isFinite(a) || !Number.isFinite(n)) why = 'no usable ends';
    else if (n * tr.ds < 30 || n > N * 0.6) why = 'length ' + Math.round(n * tr.ds) + ' m';
    else {
      T = { i0: md(a, N), i1: md(a, N) + n, style: K.styleOf(tr, raw), open: Array.isArray(raw.open) ? raw.open : null, low: !!raw.low };
      for (let q = -8; q <= n + 8 && !why; q++) { const k = md(T.i0 + q, N); for (const A of [tr.x, tr.y, tr.z, tr.nx, tr.ny, tr.tx, tr.ty]) if (!A || !Number.isFinite(A[k])) why = 'the lap has no place at ' + k; for (const s of [0, 1]) if (!(tr.barr && tr.barr[s] && tr.barr[s][k] > 2 && tr.barr[s][k] < 40)) why = 'no wall at ' + k; }
      if (why) T = null;
    }
    if (why) console.warn('tunnel left out of ' + (tr.id || '?') + ': ' + why);
    seen.set(tr, { raw, i0: raw.i0, i1: raw.i1, T });
    return T;
  };
  K.refuse = (tr, why) => { const c = seen.get(tr); if (c) c.T = null; console.warn('tunnel left out of ' + (tr.id || '?') + ': ' + why); };
  K.inside = (tr, k, m = 0) => { const T = K.of(tr); return !!T && md(k - T.i0 + m, tr.N) <= T.i1 - T.i0 + 2 * m; };
  // (called when a circuit is shown: its lamps' colour, read by all that they light)
  K.use = T => { if (T) K.LAMP.set(K.STYLES[T.style].lamp); };

  // How far the slab, the band and the lamps hang below CEIL, metres, f of the way through: nothing in the short tunnels; a
  // long one's ceiling comes down from 5.1 m at the way in to 4.85 at the way out. Its beams (BEAM deep) leave 4.55 m.
  const BEAM = 0.3;
  K.drop = (T, f) => (T.low ? 0.5 + 0.25 * Math.max(0, Math.min(1, f)) : 0);

  // which side is open to the sea, by station: [left, right], 0 to 1 (eased over 6 m, for the light); a stretch of 24 m
  // or more, never the last 10 m at either mouth
  K.openings = (tr, T) => {
    if (T._open && T._open.n === T.i1 - T.i0) return T._open;
    const site = tr.gen2.site, n = T.i1 - T.i0 + 1, keep = Math.ceil(10 / tr.ds), out = [new Uint8Array(n), new Uint8Array(n)];
    if (site && typeof site.inland === 'function') for (const s of [0, 1]) {
      const sd = s ? 1 : -1, o = out[s];
      for (let q = keep; q < n - keep; q++) {
        if (T.open && !T.open.some(w => q >= w[0] && q <= w[1])) continue;
        const k = md(T.i0 + q, tr.N), d = sd * (tr.barr[s][k] + 25);
        o[q] = site.inland(tr.x[k] + tr.nx[k] * d, tr.y[k] + tr.ny[k] * d) < 12 ? 1 : 0;
      }
      for (let q = 0; q < n;) { if (!o[q]) { q++; continue; } let j = q; while (j + 1 < n && o[j + 1]) j++; if ((j - q + 1) * tr.ds < 24) o.fill(0, q, j + 1); q = j + 1; }
    }
    out.n = T.i1 - T.i0;
    return (T._open = out);
  };

  // nothing built or planted between an open side and the water: the 2D scenery's items there taken out again (js/render.js)
  K.seaView = (W, tr, T) => {
    if (!W.buckets || !W.decor) return;
    const op = K.openings(tr, T), gone = new Set();
    for (const s of [0, 1]) for (let q = 0; q < op[s].length; q += 2) {
      if (!op[s][q]) continue;
      const k = md(T.i0 + q, tr.N), sd = s ? 1 : -1, b = tr.barr[s][k] + 1;
      for (let d = b; d < b + 70; d += 3) { const x = tr.x[k] + tr.nx[k] * sd * d, y = tr.y[k] + tr.ny[k] * sd * d;
        for (const it of W.buckets.get(Math.floor(x / 200) + ',' + Math.floor(y / 200)) || []) {
          if (gone.has(it)) continue;
          if (it.type === 'building') { const c = Math.cos(it.a), n = Math.sin(it.a), dx = x - it.x, dy = y - it.y; if (Math.abs(dx * c + dy * n) < it.w / 2 + 1 && Math.abs(dy * c - dx * n) < it.h / 2 + 1) gone.add(it); }
          else if ((it.type === 'tree' || it.type === 'palm') && Math.hypot(it.x - x, it.y - y) < it.r + 1.5) gone.add(it);
        } }
    }
    if (!gone.size) return;
    W.decor = W.decor.filter(it => !gone.has(it)); for (const [k, a] of W.buckets) if (a.some(it => gone.has(it))) W.buckets.set(k, a.filter(it => !gone.has(it)));
  };

  // r: the lamps' light, full between the mouths and fading over the 10 m outside each; g: the road's height along it;
  // b: how much of the sky the roof hides; a: how far across (0.5 the centre line, 0.1 and 0.9 the walls), carried on past
  // the walls so its slope gives the way across.
  K.mask = (tr, T) => {
    const N = tr.N, ds = tr.ds, ext = Math.ceil(10 / ds), idx = [], wide = Math.max(...Array.from({ length: T.i1 - T.i0 + 1 }, (_, q) => Math.max(tr.barr[0][md(T.i0 + q, N)], tr.barr[1][md(T.i0 + q, N)]))) + WALL, op = K.openings(tr, T);
    for (let i = T.i0 - ext - 2; i <= T.i1 + ext + 2; i++) idx.push(i);
    let x0 = 1e9, z0 = 1e9, x1 = -1e9, z1 = -1e9, h0 = 1e9, h1 = -1e9;
    for (const i of idx) { const k = md(i, N); x0 = Math.min(x0, tr.x[k]); x1 = Math.max(x1, tr.x[k]); z0 = Math.min(z0, tr.y[k]); z1 = Math.max(z1, tr.y[k]); h0 = Math.min(h0, tr.z[k]); h1 = Math.max(h1, tr.z[k]); }
    const mg = wide + 14; x0 -= mg; z0 -= mg; x1 += mg; z1 += mg;
    const sc = Math.min(2, 1800 / Math.max(x1 - x0, z1 - z0)), cw = Math.ceil((x1 - x0) * sc), ch = Math.ceil((z1 - z0) * sc), hr = Math.max(1, h1 - h0);
    const D = new Uint8Array(cw * ch * 4), near = new Float32Array(cw * ch).fill(1e9), sm = s => { s = Math.max(0, Math.min(1, s)); return s * s * (3 - 2 * s); };
    // (how far in: the lamps' share from 10 m outside a mouth to 30 m in, the threshold zone of a real tunnel; the sky's from 2 m outside to 20 m in)
    const mi = f => Math.min((f - T.i0) * ds, (T.i1 - f) * ds);
    for (let n = 0; n < idx.length - 1; n++) {
      const ka = md(idx[n], N), kb = md(idx[n + 1], N), ax = tr.x[ka], az = tr.y[ka], ex = tr.x[kb] - ax, ez = tr.y[kb] - az, L2 = ex * ex + ez * ez || 1e-6, R = wide + 5;
      const u0 = Math.max(0, Math.floor((Math.min(ax, tr.x[kb]) - R - x0) * sc)), u1 = Math.min(cw - 1, Math.ceil((Math.max(ax, tr.x[kb]) + R - x0) * sc)), v0 = Math.max(0, Math.floor((Math.min(az, tr.y[kb]) - R - z0) * sc)), v1 = Math.min(ch - 1, Math.ceil((Math.max(az, tr.y[kb]) + R - z0) * sc));
      for (let v = v0; v <= v1; v++) for (let u = u0; u <= u1; u++) {
        const px = x0 + (u + 0.5) / sc - ax, pz = z0 + (v + 0.5) / sc - az, t = Math.max(0, Math.min(1, (px * ex + pz * ez) / L2)), qx = px - ex * t, qz = pz - ez * t, d2 = qx * qx + qz * qz, o = v * cw + u;
        if (d2 >= near[o] || d2 > R * R) continue;
        near[o] = d2;
        const nx = tr.nx[ka] + (tr.nx[kb] - tr.nx[ka]) * t, nz = tr.ny[ka] + (tr.ny[kb] - tr.ny[ka]) * t, s = qx * nx + qz * nz, S = s > 0 ? 1 : 0, W = tr.barr[S][ka] + (tr.barr[S][kb] - tr.barr[S][ka]) * t + WALL;
        const f = idx[n] + t, side = 1 - sm((Math.abs(s) - W - 0.6) / 0.9), m = mi(f), c = s / W;
        // (the open side lets the sky in, less of it the further from the columns)
        let sky = 0; for (const q of [0, 1]) { let w = 0; for (let j = -3; j <= 3; j++) w += op[q][Math.round(f) - T.i0 + j] || 0; if (w) sky = Math.max(sky, w / 7 * (0.5 - 0.42 * Math.min(1, Math.abs((q ? 1 : -1) - c) / 2))); }
        // (a long tunnel is brightest near its mouths, where the eye comes in from the sun)
        D[o * 4] = 255 * sm((m + 10) / 40) * side * (T.low ? 1 - 0.34 * sm((m - 45) / 50) : 1); D[o * 4 + 1] = 255 * (tr.z[ka] + (tr.z[kb] - tr.z[ka]) * t - h0) / hr; D[o * 4 + 2] = 255 * sm((m + 2) / 22) * (1 - sky) * side;
        D[o * 4 + 3] = 255 * Math.max(0, Math.min(1, 0.5 + 0.4 * c));
      }
    }
    const tex = new THREE.DataTexture(D, cw, ch, THREE.RGBAFormat);
    tex.colorSpace = THREE.NoColorSpace; tex.minFilter = tex.magFilter = THREE.LinearFilter; tex.generateMipmaps = false; tex.needsUpdate = true;
    return { tex, box: new THREE.Vector4(x0, z0, 1 / (cw / sc), 1 / (ch / sc)), h0, hr };
  };

  // ---- surfaces, drawn once: colour with roughness in a second map, and a normal map from a height field
  const hash = (x, y, s) => { let h = Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(s, 1274126177) | 0; h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
  // value noise that repeats every (px, py) cells
  const noise = (x, y, px, py, s) => {
    const i = Math.floor(x), j = Math.floor(y), a = x - i, b = y - j, u = a * a * (3 - 2 * a), v = b * b * (3 - 2 * b), h = (p, q) => hash(md(p, px), md(q, py), s);
    return (h(i, j) * (1 - u) + h(i + 1, j) * u) * (1 - v) + (h(i, j + 1) * (1 - u) + h(i + 1, j + 1) * u) * v;
  };
  // W x H texels; at(x, y, o) fills o: r, g, b (albedo, linear), rough, h (height in texels), tx, ty (a tilt of the surface)
  function* surface(W, H, at) {
    const C = new Uint8Array(W * H * 4), R = new Uint8Array(W * H * 4), Nm = new Uint8Array(W * H * 4), hh = new Float32Array(W * H), tl = new Float32Array(W * H * 2), o = { r: 0, g: 0, b: 0, rough: 0, h: 0, tx: 0, ty: 0 };
    const s8 = v => { v = Math.max(0, Math.min(1, v)); return 255 * (v <= 0.0031308 ? v * 12.92 : 1.055 * Math.pow(v, 1 / 2.4) - 0.055); };
    for (let y = 0; y < H; y++) {
      if ((y & 31) === 31) yield 'tunnel surface';
      for (let x = 0; x < W; x++) {
        at(x, y, o); const q = y * W + x, p = q * 4;
        C[p] = s8(o.r); C[p + 1] = s8(o.g); C[p + 2] = s8(o.b); C[p + 3] = 255; R[p] = 255; R[p + 1] = 255 * Math.max(0, Math.min(1, o.rough)); R[p + 2] = 0; R[p + 3] = 255; hh[q] = o.h; tl[q * 2] = o.tx; tl[q * 2 + 1] = o.ty;
      }
    }
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const q = y * W + x, dx = (hh[y * W + (x + W - 1) % W] - hh[y * W + (x + 1) % W]) / 2 + tl[q * 2], dy = (hh[((y + H - 1) % H) * W + x] - hh[((y + 1) % H) * W + x]) / 2 + tl[q * 2 + 1], l = 1 / Math.hypot(dx, dy, 1);
      Nm[q * 4] = 127.5 + 127.5 * dx * l; Nm[q * 4 + 1] = 127.5 + 127.5 * dy * l; Nm[q * 4 + 2] = 127.5 + 127.5 * l; Nm[q * 4 + 3] = 255;
    }
    const mk = (d, srgb) => { const t = new THREE.DataTexture(d, W, H, THREE.RGBAFormat); t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.anisotropy = 8; t.needsUpdate = true; return t; };
    return { map: mk(C, true), roughnessMap: mk(R), normalMap: mk(Nm) };
  }
  // the wall's glazed tiles, 6 m of wall by its 3.8 m: 30 cm tiles in 1.5 m panels, each set a hair out of true (so
  // the lamps' reflection breaks up over them), dirt washed down from the joints and thrown up from the road
  const tileTex = function* (W, H) {
    const NX = 20, NY = 12, pw = W / NX, ph = H / NY, gw = W / 1024;
    return yield* surface(W, H, (x, y, o) => {
      const i = Math.floor(x / pw), j = Math.floor(y / ph), a = x - i * pw, b = y - j * ph, e = Math.min(a, pw - a, b, ph - b), pj = Math.min(md(x, pw * 5), pw * 5 - md(x, pw * 5)), up = y / H;
      const g = Math.max(0, 1 - e / (1.3 * gw)), pg = Math.max(0, Math.min(1, 2.4 - pj / (1.6 * gw))), n = noise(x / W * 24, y / H * 14, 24, 14, 3), n2 = noise(x / W * 90, y / H * 5, 90, 5, 5), n3 = noise(x / W * 220, y / H * 130, 220, 130, 7);
      const run = Math.pow(n2, 3) * (0.35 + 0.65 * up), foot = Math.pow(Math.max(0, 1 - up * 2.1), 2) * (0.55 + 0.6 * n), dirt = Math.min(0.85, 0.12 + 0.34 * run + 0.5 * foot + 0.16 * n * n);
      let v = 0.60 * (0.93 + 0.1 * hash(i, j, 11)) * (1 - 0.62 * dirt); if (hash(i, j, 23) < 0.012) v *= 0.72;   // (a replaced tile, a shade off)
      v *= 1 - 0.5 * g; v *= 1 - 0.8 * pg;
      o.r = v * (1 - 0.02 * dirt); o.g = v * (0.995 - 0.04 * dirt); o.b = v * (0.97 - 0.13 * dirt);
      o.rough = Math.min(0.95, 0.24 + 0.45 * dirt + 0.05 * n3 + 0.55 * Math.max(g, pg)); o.h = -2.2 * g - 4 * pg;
      o.tx = (hash(i, j, 31) - 0.5) * 0.045 + (noise(x / pw * 1.3, y / ph * 1.3, 26, 16, 41) - 0.5) * 0.02; o.ty = (hash(i, j, 37) - 0.5) * 0.035;
    });
  };
  // white enamelled steel panels, 6 m by the wall's height: 1.5 m wide, a joint with its shadow and a row of fixings,
  // a blue band along them at the height of a car's roof
  const panelTex = function* (W, H) {
    const pw = W / 4, gw = W / 1024;
    return yield* surface(W, H, (x, y, o) => {
      const i = Math.floor(x / pw), a = x - i * pw, e = Math.min(a, pw - a) / gw, up = y / H, ey = Math.min(Math.abs(y - H * 0.5), y, H - y) / gw, g = Math.max(0, Math.min(1, 1.6 - Math.min(e, ey) / 2.2)), fy = Math.abs(md(y, H / 8) - H / 16) / gw, fx = Math.abs(Math.min(a, pw - a) / gw - 14), fix = fx * fx + fy * fy < 9 ? 1 : 0;
      const n = noise(x / W * 20, y / H * 12, 20, 12, 3), n2 = noise(x / W * 110, y / H * 4, 110, 4, 5), run = Math.pow(n2, 4) * (0.3 + 0.7 * up), foot = Math.pow(Math.max(0, 1 - up * 2.4), 2) * (0.5 + 0.6 * n), dirt = Math.min(0.85, 0.08 + 0.35 * run + 0.5 * foot + 0.12 * n * n), blue = up > 0.17 && up < 0.27 ? 1 : 0;
      const v = (0.68 + 0.05 * hash(i, 1, 3)) * (1 - 0.6 * dirt) * (1 - 0.85 * g) * (1 - 0.45 * fix);
      o.r = v * (blue ? 0.09 : 0.98); o.g = v * (blue ? 0.24 : 1 - 0.03 * dirt); o.b = v * (blue ? 0.62 : 0.98 - 0.12 * dirt);
      o.rough = Math.min(0.95, 0.27 + 0.5 * dirt + 0.6 * g); o.h = -3 * g + 0.8 * fix; o.tx = (hash(i, y > H * 0.5 ? 2 : 1, 31) - 0.5) * 0.03 + (noise(x / W * 7, y / H * 4, 7, 4, 41) - 0.5) * 0.05; o.ty = (noise(x / W * 6, y / H * 4, 6, 4, 43) - 0.5) * 0.05;
    });
  };
  // cast concrete painted white long ago: shutter joints every 3 m and at half height, tie holes, the paint worn low down
  const castTex = function* (W, H) {
    const pw = W / 2, gw = W / 1024;
    return yield* surface(W, H, (x, y, o) => {
      const a = md(x, pw), e = Math.min(a, pw - a, Math.abs(y - H * 0.52)) / gw, g = Math.max(0, Math.min(1, 1.5 - e / 1.8)), up = y / H, n = noise(x / W * 9, y / H * 6, 9, 6, 3), n2 = noise(x / W * 80, y / H * 4, 80, 4, 5), n3 = noise(x / W * 256, y / H * 160, 256, 160, 9);
      const hx = Math.abs(md(a, pw / 2) - pw / 4) / gw, hy = Math.min(Math.abs(y - H * 0.26), Math.abs(y - H * 0.78)) / gw, hole = hx * hx + hy * hy < 26 ? 1 : 0, worn = Math.max(0, Math.min(1, (n * 0.7 + n3 * 0.5 - 0.35 - up * 1.1) * 5)), run = Math.pow(n2, 3) * (0.4 + 0.6 * up), dirt = Math.min(0.9, 0.16 + 0.45 * run + 0.35 * n * n + 0.35 * Math.pow(1 - up, 3));
      const v = (0.56 * (1 - worn) + 0.30 * worn) * (0.92 + 0.12 * n3) * (1 - 0.6 * dirt) * (1 - 0.6 * g) * (1 - 0.75 * hole);
      o.r = v; o.g = v * (0.985 - 0.04 * dirt); o.b = v * (0.94 - 0.14 * dirt); o.rough = Math.min(0.95, 0.62 + 0.3 * worn + 0.2 * dirt); o.h = -2 * g - 3 * hole - 0.8 * worn + 0.4 * n3; o.tx = o.ty = 0;
    });
  };
  // Light concrete panels, 6 m of wall by its height: a joint every 3 m with its shadow and a drip under it, one level
  // joint below the lamps; the lowest metre washed paler each year, the grey of exhaust thickening from the lamps down.
  const plateTex = function* (W, H) {
    const pw = W / 2, gw = W / 1024;
    return yield* surface(W, H, (x, y, o) => {
      const i = Math.floor(x / pw), a = x - i * pw, up = y / H, e = Math.min(a, pw - a) / gw, ey = Math.abs(up - 0.27) * H / gw, g = Math.max(0, Math.min(1, 1.7 - Math.min(e, ey) / 2.4)), n = noise(x / W * 8, y / H * 5, 8, 5, 3), n2 = noise(x / W * 70, y / H * 3, 70, 3, 5), n3 = noise(x / W * 256, y / H * 160, 256, 160, 9);
      const drip = Math.pow(Math.max(0, 1 - e / 26), 2) * (0.35 + 0.65 * n2) * Math.min(1, up * 1.6), low = up < 0.27 ? 1 : 0, soot = Math.pow(Math.max(0, (up - 0.42) / 0.58), 1.7) * (0.62 + 0.38 * n) + 0.12 * Math.pow(n2, 3) * up, foot = Math.pow(Math.max(0, 1 - up * 9), 2) * 0.55, dirt = Math.min(0.8, 0.05 + 0.6 * soot + 0.22 * drip + foot + 0.1 * n * n);
      const v = (low ? 0.66 : 0.5) * (0.95 + 0.06 * hash(i, low, 11) + 0.05 * n3) * (1 - 0.72 * dirt) * (1 - 0.7 * g);
      o.r = v; o.g = v * (0.992 - 0.02 * dirt); o.b = v * (0.965 - 0.05 * dirt); o.rough = Math.min(0.95, (low ? 0.5 : 0.7) + 0.2 * dirt + 0.3 * g); o.h = -3 * g + 0.35 * n3; o.tx = (hash(i, low, 31) - 0.5) * 0.02; o.ty = 0;
    });
  };
  const WALLS = { tile: tileTex, panel: panelTex, concrete: castTex, plate: plateTex };
  // the slab: cast concrete darkened by years of exhaust, 10 m across by 12 m along, a pour joint every 4 m, faint board lines
  const slabTex = function* (W, H) {
    return yield* surface(W, H, (x, y, o) => {
      const n = noise(x / W * 7, y / H * 9, 7, 9, 3), n2 = noise(x / W * 30, y / H * 12, 30, 12, 5), n3 = noise(x / W * 256, y / H * 256, 256, 256, 9), jy = Math.min(md(y, H / 3), H / 3 - md(y, H / 3)) / (H / 512), b = md(x, W / 8) / (W / 512), line = Math.max(0, 1 - b / 1.2), jt = Math.max(0, 1 - jy / 1.4);
      // (pale lime weeping from the joints in places)
      const seep = Math.max(0, 1 - jy / 26) * Math.pow(n2, 3) * 0.7, v = 0.10 * (0.72 + 0.42 * n + 0.18 * n2 + 0.12 * n3) * (1 - 0.18 * line) * (1 - 0.65 * jt) + 0.07 * seep;
      o.r = v; o.g = v * 0.985; o.b = v * 0.96; o.rough = 0.92; o.h = -0.12 * line - 0.4 * jt + 0.3 * n3; o.tx = o.ty = 0;
    });
  };
  // the base's dressed stone, 4.8 m by 2.4: courses of 0.6 m, blocks of 1.2, the joints cut back
  const stoneTex = function* (W, H) {
    const NX = 4, NY = 4, pw = W / NX, ph = H / NY;
    return yield* surface(W, H, (x, y, o) => {
      const j = Math.floor(y / ph), xs = md(x + (j & 1) * pw / 2, W), i = Math.floor(xs / pw), a = xs - i * pw, b = y - j * ph, e = Math.min(a, pw - a, b, ph - b) / (W / 512), g = Math.max(0, Math.min(1, 1.5 - e / 3)), n = noise(x / W * 9, y / H * 5, 9, 5, 3), n3 = noise(x / W * 200, y / H * 100, 200, 100, 7), run = Math.pow(noise(x / W * 60, y / H * 3, 60, 3, 5), 3);
      const v = 0.47 * (0.88 + 0.16 * hash(i, j, 3)) * (0.86 + 0.18 * n + 0.1 * n3) * (1 - 0.5 * g) * (1 - 0.3 * run);
      o.r = v; o.g = v * 0.90; o.b = v * 0.75; o.rough = 0.88; o.h = -3.2 * g + 0.5 * n3; o.tx = o.ty = 0;
    });
  };
  // signs: the lit exit sign, two direction signs and the emergency telephone's (512 by 256)
  function signTex(S) {
    const c = document.createElement('canvas'); c.width = 512; c.height = 256; const g = c.getContext('2d');
    const arrow = (x, y, s, a) => { g.save(); g.translate(x, y); g.rotate(a); g.beginPath(); g.moveTo(0, -s); g.lineTo(s * 0.72, -s * 0.1); g.lineTo(s * 0.26, -s * 0.1); g.lineTo(s * 0.26, s); g.lineTo(-s * 0.26, s); g.lineTo(-s * 0.26, -s * 0.1); g.lineTo(-s * 0.72, -s * 0.1); g.closePath(); g.fill(); g.restore(); };
    const plate = (x, y, w, h, bg) => { g.fillStyle = '#f2f3f0'; g.fillRect(x, y, w, h); g.fillStyle = bg; g.fillRect(x + 4, y + 4, w - 8, h - 8); g.fillStyle = '#f4f6f2'; };
    g.textBaseline = 'middle'; g.textAlign = 'left';
    plate(0, 0, 512, 110, '#1d4f9c'); g.font = '600 50px Arial, sans-serif'; g.fillText(S.sign[0], 100, 57, 146); g.fillText(S.sign[1], 282, 57, 146); arrow(52, 55, 30, 0); arrow(462, 55, 0, 0); g.fillRect(256, 14, 3, 82);
    plate(0, 116, 128, 64, '#0b7a43'); g.beginPath(); g.arc(44, 130, 6, 0, 7); g.fill(); g.lineWidth = 7; g.strokeStyle = '#f4f6f2'; g.lineCap = 'round'; g.beginPath(); g.moveTo(43, 139); g.lineTo(38, 153); g.lineTo(26, 164); g.moveTo(38, 153); g.lineTo(50, 158); g.lineTo(48, 169); g.moveTo(43, 142); g.lineTo(58, 146); g.moveTo(43, 142); g.lineTo(28, 145); g.stroke(); arrow(92, 148, 20, Math.PI / 2);
    plate(134, 116, 64, 64, '#c4451c'); g.font = '700 24px Arial, sans-serif'; g.textAlign = 'center'; g.fillText('SOS', 166, 150);
    g.clearRect(0, 184, 512, 72); g.font = '500 44px Georgia, serif'; g.textAlign = 'center'; g.fillStyle = '#2e261b'; g.fillText(S.name, 256, 222, 496);
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t;
  }

  // Materials. What faces the tunnel takes no sun where the roof hides the sky (the few shadow-map texels that leak on
  // to a wall stood out under the open iris) and tells the post stack that its light is mostly direct, so the
  // screen-space occlusion takes little of it (it drew its pattern across the ceiling).
  const inside = (m, key, spec) => {
    m.userData.noSky = true; m.userData.patchKey = 'tun' + key;
    m.userData.patchExtra = sh => {
      sh.fragmentShader = (spec ? '#define R3_TSPEC\n' : '') + sh.fragmentShader.replace('#include <lights_fragment_end>', '#include <lights_fragment_end>\n  { float tnS = 1.0 - smoothstep(0.55, 0.9, vRoofK); reflectedLight.directDiffuse *= tnS; reflectedLight.directSpecular *= tnS; }');
      if (sh.fragmentShader.includes('r3SunA')) sh.fragmentShader = sh.fragmentShader.replace('#include <dithering_fragment>', '#include <dithering_fragment>\n  gl_FragColor.a = mix(gl_FragColor.a, 0.8, r3SunA * vRoofK);');
    };
    return m;
  };
  // (kept with the game's own by name, one of each finish: a circuit held ready keeps the ones it was built with)
  function* materials(M, lite, style) {
    const S = K.STYLES[style], L = lite ? '_l' : '', kw = 'tunWall_' + S.wall + L, ks = 'tunSign_' + style, kb = 'tunSlab' + L, kt = 'tunStone' + L, q = lite ? 0.5 : 1, std = o => new THREE.MeshStandardMaterial(Object.assign({ metalness: 0, vertexColors: true }, o));
    if (!M[kw]) M[kw] = inside(std(Object.assign({ roughness: 1 }, yield* (WALLS[S.wall] || tileTex)(1024 * q, 640 * q))), 'Wall', true);
    if (!M[kb]) M[kb] = inside(std(Object.assign({ roughness: 1 }, yield* slabTex(512 * q, 512 * q))), 'Slab');
    if (!M.tunPlain) M.tunPlain = inside(std({ roughness: 0.86 }), 'Plain');
    if (!M.tunPaint) M.tunPaint = inside(std({ roughness: 0.42 }), 'Paint', true);
    if (!M[kt]) M[kt] = std(Object.assign({ roughness: 1 }, yield* stoneTex(512 * q, 256 * q)));
    if (!M[ks]) { const st = signTex(S);
    M[ks] = inside(new THREE.MeshStandardMaterial({ map: st, roughness: 0.5, metalness: 0 }), 'Sign');
    M['tunName_' + style] = new THREE.MeshStandardMaterial({ map: st, alphaTest: 0.4, roughness: 0.45, metalness: 0 });
    M['tunExit_' + style] = new THREE.MeshStandardMaterial({ map: st, emissiveMap: st, emissive: '#ffffff', emissiveIntensity: 0.16, roughness: 0.5, metalness: 0 }); }
    // (the diffuser: neutral white, about 5,500 K)
    if (!M.tunnelLamp) M.tunnelLamp = new THREE.MeshStandardMaterial({ color: '#d8d4cc', emissive: K.LAMP, emissiveIntensity: 1.5, roughness: 0.5 });
    return { wall: M[kw], slab: M[kb], stone: M[kt], sign: M[ks], name: M['tunName_' + style], exit: M['tunExit_' + style] };
  }
  K.LAMP = new THREE.Color('#fff4e6');

  // (a fault in here costs the circuit its tunnel, not the race: its meshes are only added at the end)
  K.buildG = function* (cx) { try { yield* build(cx); } catch (e) { K.refuse(cx.tr, e && e.message); } };
  const build = function* (cx) {
    const { tr, T, add, M, Acc, Batch, geoOf, mat, lite } = cx, N = tr.N, ds = tr.ds, op = K.openings(tr, T);
    yield 'tunnel surfaces';
    const S = K.STYLES[T.style], MT = yield* materials(M, lite, T.style);
    // the stations: every sample from two before the first to two past the last, the end ones 1.2 m further out (the hotel's end walls stand 0.6 m past them)
    const st = [], a0 = T.i0 - 2, a1 = T.i1 + 2; let run = 0;
    // (a finely sampled lap: one station every 1.5 m is enough)
    // (and of a long tunnel's gentle bends the light version needs one every 4 m)
    const every0 = Math.max(1, Math.floor((T.low && lite ? 4 : 1.5) / ds));
    for (let i = a0; i <= a1; i = i < a1 ? Math.min(a1, i + every0) : i + 1) {
      const k = md(i, N), e = i === a0 ? -1.2 : i === a1 ? 1.2 : 0, s = { i, k, x: tr.x[k] + tr.tx[k] * e, z: tr.y[k] + tr.ty[k] * e, y: tr.z[k], nx: tr.nx[k], nz: tr.ny[k], tx: tr.tx[k], tz: tr.ty[k], b: [tr.barr[0][k], tr.barr[1][k]], open: [op[0][i - T.i0] || 0, op[1][i - T.i0] || 0] };
      if (st.length) { const p = st[st.length - 1]; run += Math.hypot(s.x - p.x, s.z - p.z); }
      s.dr = K.drop(T, (i - T.i0) / Math.max(1, T.i1 - T.i0)); s.u = run; s.ry = -Math.atan2(s.tz, s.tx) + Math.PI / 2; st.push(s);
    }
    const tg = new THREE.Color(), g3 = (r, g, b) => tg.setRGB(r, g == null ? r : g, b == null ? r : b);
    const at = (s, off, h) => [s.x + s.nx * off, s.y + h, s.z + s.nz * off];
    // a quad facing n, whatever the order its corners come in
    const quad = (A, a, b, c, d, pa, pb, pc, n) => {
      const ux = pb[0] - pa[0], uy = pb[1] - pa[1], uz = pb[2] - pa[2], vx = pc[0] - pa[0], vy = pc[1] - pa[1], vz = pc[2] - pa[2];
      if ((uy * vz - uz * vy) * n[0] + (uz * vx - ux * vz) * n[1] + (ux * vy - uy * vx) * n[2] > 0) { A.t(a, b, c); A.t(a, c, d); } else { A.t(a, c, b); A.t(a, d, c); }
    };
    // a profile drawn along the stations: P(s) gives [across, up, normal across, normal up, v, shade] row by row (null: nothing here)
    const sweep = (A, P, uK) => {
      let prev = null, ps = null;
      for (const s of st) {
        const R = P(s), row = R && R.map(r => { const p = at(s, r[0], r[1]), l = 1 / Math.hypot(r[2], r[3]), n = [s.nx * r[2] * l, r[3] * l, s.nz * r[2] * l]; return { p, n, k: A.v(p[0], p[1], p[2], n[0], n[1], n[2], s.u * uK, r[4], Array.isArray(r[5]) ? g3(...r[5]) : g3(r[5])) }; });
        if (row && prev && row.length === prev.length) for (let q = 0; q < row.length - 1; q++) { if (R[q][6]) continue; quad(A, prev[q].k, row[q].k, row[q + 1].k, prev[q + 1].k, prev[q].p, row[q].p, row[q + 1].p, prev[q].n.map((v, j) => v + row[q + 1].n[j])); }
        prev = row; ps = s;
      }
      return ps;
    };
    const wall = new Acc(true), slab = new Acc(true), plain = new Acc(true), paint = new Acc(true), stone = new Acc(true), bits = new Batch(true), blocks = new Batch(true), lamps = new Batch(false), signs = new Batch(false), names = new Batch(false), exits = new Batch(false), box = new THREE.BoxGeometry(1, 1, 1);
    const W = (s, q) => s.b[q] + WALL, sg = q => (q ? 1 : -1), G1 = (i, q) => 0.93 + 0.14 * noise(i * 0.21, q * 7 + 0.5, 4096, 64, 51);
    for (const q of [0, 1]) {
      const d = sg(q);
      yield 'tunnel wall';
      // the walkway: a kerb behind the barrier and a slab to the wall
      sweep(plain, s => { const b = s.b[q], w = W(s, q); return [[d * (b + 0.34), -0.05, -d, 0, 0, 0.16], [d * (b + 0.34), 0.15, -d, 0, 0, 0.22], [d * (b + 0.34), 0.15, 0, 1, 0, 0.26], [d * w, 0.15, 0, 1, 0, 0.17]]; }, 0.2);
      // the wall: a dark plinth with a step on it, the tiles, and the shadow gap under the lamps
      sweep(plain, s => { if (s.open[q]) return null; const w = W(s, q), g = G1(s.i, q); return [[d * (w - 0.06), 0.1, -d, 0, 0, 0.06 * g], [d * (w - 0.06), PLINTH, -d, 0, 0, 0.13 * g], [d * (w - 0.06), PLINTH, 0, 1, 0, 0.16], [d * w, PLINTH, 0, 1, 0, 0.12]]; }, 0.2);
      sweep(wall, s => { if (s.open[q]) return null; const w = W(s, q), g = G1(s.i, q); return [[d * w, PLINTH, -d, 0, 0, 0.8 * g], [d * w, PLINTH + 1, -d, 0, 0.263, 0.95 * g], [d * w, BAND - s.dr, -d, 0, 1, g]]; }, 1 / 6);
      // (open to the sea: a parapet with a coping between the columns)
      sweep(plain, s => { if (!s.open[q]) return null; const w = W(s, q); return [[d * w, 0.1, -d, 0, 0, 0.26], [d * w, 1.0, -d, 0, 0, 0.40], [d * (w - 0.05), 1.0, -d, 0, 0, 0.46], [d * (w - 0.05), 1.1, -d, 0, 0, 0.46], [d * (w - 0.05), 1.1, 0, 1, 0, 0.46], [d * (w + 0.4), 1.1, 0, 1, 0, 0.46], [d * (w + 0.4), 1.1, d, 0, 0, 0.44], [d * (w + 0.4), -1.5, d, 0, 0, 0.38]]; }, 0.2);
      // the splayed band between wall and slab that carries the lamps, near black
      sweep(plain, s => { const w = W(s, q); const h = BAND - s.dr; return [[d * w, h, -d, 0, 0, 0.035], [d * w, h + 0.08, -d, 0, 0, 0.035], [d * (w - 0.12), h + 0.08, 0, -1, 0, 0.05], [d * (w - 0.12), h + 0.12, -d * 0.7, -0.7, 0, 0.055], [d * (w - 0.8), CEIL - s.dr, -d * 0.7, -0.7, 0, 0.05]]; }, 0.2);
      // the slab, out over the openings on the open side
      sweep(slab, s => { const w = W(s, q), o = s.open[q] ? s.b[q] + OUT : w - 0.8; const g = G1(s.i, 5) * (T.low ? 2.1 : 1); return [[0, CEIL - s.dr, 0, -1, 0, g], [d * o, CEIL - s.dr, 0, -1, o / 10, g]]; }, 1 / 12);
      // the base's outer face, and its cornice under the hotel
      sweep(stone, s => { const o = d * (s.b[q] + OUT), f = s.open[q] ? CEIL - s.dr : -2.5; return [[o, f, d, 0, f / 2.4, 0.86], [o, TOP - 0.35, d, 0, (TOP - 0.35) / 2.4, 1]]; }, 1 / 4.8);
      sweep(stone, s => { const o = s.b[q] + OUT; return [[d * o, TOP - 0.35, 0, -1, 0, 0.6], [d * (o + 0.28), TOP - 0.3, 0, -1, 0, 0.6], [d * (o + 0.28), TOP - 0.3, d, 0, 0.02, 1.05], [d * (o + 0.28), TOP, d, 0, 0.12, 1.05], [d * (o + 0.28), TOP, 0, 1, 0, 1], [0, TOP, 0, 1, 1, 0.9]]; }, 1 / 4.8);
      // The barrier. On one side steel, three beams on posts, painted cream and rubbed by tyres; on the other (the sea
      // side, where there is one) a painted concrete wall with two beams along its top, as at Monaco.
      const steel = q === (op[0].some(v => v) ? 1 : 0), beams = steel ? [0.12, 0.45, 0.78] : [0.98, 1.24], bh = steel ? 0.31 : 0.24, dp = [0, 0.028, 0.075, 0.075, 0.028, 0.028, 0.075, 0.075, 0.028, 0], hf = [0, 0.1, 0.2, 0.32, 0.44, 0.56, 0.68, 0.8, 0.9, 1];
      for (const h0 of beams) sweep(paint, s => { const b = s.b[q], rub = 1 - (h0 < 0.9 ? 0.4 : 0.12) * Math.pow(noise(s.i * 0.33, h0 * 9, 4096, 64, 71), 2); return dp.map((p, j) => { const u = Math.max(0, j - 1), v = Math.min(9, j + 1), dh = (hf[v] - hf[u]) * bh, dd = dp[v] - dp[u]; return [d * (b + 0.08 - p), h0 + hf[j] * bh, -d * dh, -dd, 0, [0.50 * rub, 0.492 * rub, 0.465 * rub]]; }); }, 1);
      if (!steel) sweep(paint, s => { const b = s.b[q], g = G1(s.i, 9), rub = 1 - 0.35 * Math.pow(noise(s.i * 0.27, 3, 4096, 64, 77), 2); return [[d * b, -0.05, -d, 0, 0, [0.2 * g, 0.18 * g, 0.15 * g]], [d * b, 0.22, -d, 0, 0, [0.36 * rub, 0.352 * rub, 0.325 * rub]], [d * b, 0.95, -d, 0, 0, [0.52 * g, 0.512 * g, 0.485 * g]], [d * b, 0.95, 0, 1, 0, [0.5, 0.47, 0.4]], [d * (b + 0.3), 0.95, 0, 1, 0, [0.5, 0.47, 0.4]], [d * (b + 0.3), 0.95, d, 0, 0, [0.3, 0.28, 0.24]], [d * (b + 0.3), 0.1, d, 0, 0, [0.2, 0.18, 0.15]]]; }, 1);
      const every = (m, from, f) => { let next = from; for (let j = 0; j < st.length - 1; j++) { const s = st[j], e = st[j + 1], L = e.u - s.u; while (next < e.u) { const t = (next - s.u) / L, l = (a, b) => a + (b - a) * t; f({ i: s.i + t, x: l(s.x, e.x), z: l(s.z, e.z), y: l(s.y, e.y), nx: s.nx, nz: s.nz, ry: s.ry, rx: -Math.atan2(e.y - s.y, L), b: [l(s.b[0], e.b[0]), l(s.b[1], e.b[1])], open: s.open, dr: l(s.dr, e.dr), u: next }); next += m; } } };
      const put = (B, geo, s, off, h, sx, sy, sz, c, rz) => { const p = at(s, off, h); B.add(geo, mat(p[0], p[1], p[2], s.ry, sx, sy, sz, s.rx || 0, rz || 0), c); };
      const C = (r, g, b) => new THREE.Color(r, g == null ? r : g, b == null ? r : b);
      yield 'tunnel fittings';
      every(2, 1, s => { if (steel) put(bits, box, s, d * (s.b[q] + 0.18), 0.55, 0.1, 1.12, 0.12, C(0.2, 0.19, 0.17)); else put(bits, box, s, d * (s.b[q] + 0.14), 1.2, 0.08, 0.56, 0.1, C(0.24, 0.23, 0.2)); });
      // the lamps: fittings 1.25 m long, 30 cm apart, on the splayed band and square to it
      { const lg = new THREE.BoxGeometry(1, 1, 1), fr = C(0.09), inner = s => s.u > 1.4 && s.u < run - 1.4;
        every(S.every, 1.6, s => { if (!inner(s)) return; if (T.low && Math.min(s.u, run - s.u) > 70 && Math.round(s.u / S.every) % 2) return; const w = W(s, q), o = d * (w - 0.45), h = 5.17 - s.dr; put(bits, box, s, o, h, 0.5, 0.1, S.long + 0.13, fr, d * 0.83); put(lamps, lg, s, o - d * 0.045, h - 0.05, 0.36, 0.04, S.long, null, d * 0.83); }); }
      // (a cast block at each mouth takes the barriers' ends, the circuit's and the tunnel's)
      for (const e of [0, 1]) { const s = st[e ? st.length - 1 : 0], p = at(s, d * (s.b[q] + 0.2), 0.72), o = e ? 0.1 : -0.1; blocks.add(box, mat(p[0] + s.tx * o, p[1], p[2] + s.tz * o, s.ry, 0.46, 1.6, 0.5), C(0.46, 0.45, 0.42)); }
      // a cable tray in the shadow gap, clipped every 1.5 m
      sweep(plain, s => { if (s.open[q]) return null; const w = W(s, q); const h = BAND - s.dr; return [[d * (w - 0.12), h - 0.13, 0, -1, 0, 0.1], [d * (w - 0.12), h - 0.13, -d, 0, 0, 0.12], [d * (w - 0.12), h - 0.05, -d, 0, 0, 0.12]]; }, 1);
      // columns, every 5 m along the opening, and one at each of its ends
      let was = 0; for (const s of st) { if (s.open[q] !== was) { put(bits, box, s, d * (W(s, q) + 0.45), CEIL / 2 - 0.7, 0.92, CEIL + 1.4, 1.1, C(0.36, 0.34, 0.31)); was = s.open[q]; } }
      every(5, 2.5, s => { if (s.open[q]) put(bits, box, s, d * (W(s, q) + 0.45), CEIL / 2 - 0.7, 0.9, CEIL + 1.4, 0.7, C(0.40, 0.38, 0.35)); });
      // Every 36 m of closed wall a way out: a steel door in its frame, a lit sign over it, the emergency telephone and
      // a hose cabinet beside it
      every(S.door, 20 + q * 17, s => {
        if (s.open[q] || s.u > run - 9) return; const w = W(s, q), f = d * (w - 0.03);
        put(bits, box, s, f, 1.32, 0.08, 2.36, 1.3, C(0.12)); put(bits, box, s, d * (w - 0.05), 1.27, 0.08, 2.2, 1.08, C(0.16, 0.24, 0.2)); put(bits, box, s, d * (w - 0.1), 1.2, 0.05, 0.05, 0.6, C(0.4));
        const fwd = (m, o) => Object.assign({}, s, { x: s.x + (Math.cos(-(s.ry - Math.PI / 2))) * m, z: s.z + Math.sin(-(s.ry - Math.PI / 2)) * m }), s1 = fwd(1.7), s2 = fwd(2.7);
        put(bits, box, s1, d * (w - 0.1), 1.45, 0.2, 0.75, 0.55, C(0.42, 0.1, 0.03)); put(bits, box, s2, d * (w - 0.09), 1.3, 0.18, 0.9, 0.75, C(0.36, 0.03, 0.025));
        const face = (B, S, off, h, hh, ww, u0, v0, u1, v1) => { const g = new THREE.PlaneGeometry(ww, hh), uv = g.attributes.uv; for (let k = 0; k < 4; k++) uv.setXY(k, u0 + (u1 - u0) * uv.getX(k), v0 + (v1 - v0) * uv.getY(k)); const p = at(S, off, h); B.add(g, mat(p[0], p[1], p[2], S.ry + (d > 0 ? -Math.PI / 2 : Math.PI / 2))); };
        put(bits, box, s, d * (w - 0.08), 2.78, 0.14, 0.42, 0.8, C(0.1)); face(exits, s, d * (w - 0.16), 2.78, 0.37, 0.74, 0, 1 - 180 / 256, 0.25, 1 - 116 / 256); face(signs, s1, d * (w - 0.205), 1.62, 0.36, 0.36, 134 / 512, 1 - 180 / 256, 198 / 512, 1 - 116 / 256);
      });
      // cameras under the band
      every(48, 30, s => { put(bits, box, s, d * (W(s, q) - 0.75), 4.9 - s.dr, 0.12, 0.12, 0.3, C(0.55)); });
    }
    // the beams that carry what stands on a long tunnel: one every three metres from wall to wall, and the ducts between them
    if (T.low && !lite) { let n = 0; const bc = new THREE.Color(0.46, 0.45, 0.43), dc = new THREE.Color(0.38, 0.385, 0.39); for (let i = 1, next = 2.2; i < st.length - 1; i++) { const s = st[i]; if (s.u < next || s.u > run - 1.5) continue; next = s.u + 3; const l = W(s, 0) - 0.7, r = W(s, 1) - 0.7, p = at(s, (r - l) / 2, CEIL - s.dr - BEAM / 2 + 0.01); bits.add(box, mat(p[0], p[1], p[2], s.ry, l + r, BEAM, 0.42), bc); if (n++ % 2 === 0) { const e = at(s, W(s, 1) - 2.1, CEIL - s.dr - 0.13); bits.add(box, mat(e[0], e[1], e[2], s.ry, 0.4, 0.16, 5.6), dc); } } }
    // direction signs hung from the slab, read by the traffic on the days with no race (a low ceiling has no room for them)
    if (!T.low) { const s = st[Math.min(st.length - 1, Math.round(st.length * 0.42))], pg = new THREE.PlaneGeometry(3.7, 0.8), uv = pg.attributes.uv; for (let k = 0; k < 4; k++) uv.setXY(k, uv.getX(k), 1 - 110 / 256 + uv.getY(k) * 110 / 256);
      const p = at(s, -1.4, 4.98), C = v => new THREE.Color(v, v, v); signs.add(pg, mat(p[0] - s.tx * 0.06, p[1], p[2] - s.tz * 0.06, -Math.atan2(s.tz, s.tx) - Math.PI / 2));
      bits.add(box, mat(p[0], p[1], p[2], s.ry, 3.76, 0.86, 0.08), C(0.16)); for (const o of [-1.3, 1.3]) { const r = at(s, -1.4 + o, 5.5); bits.add(box, mat(r[0], r[1], r[2], s.ry, 0.06, 0.3, 0.06), C(0.2)); } }
    yield 'tunnel mouths';
    // The mouths: the base's end wall round the opening, a raised frame with a keystone course, and the wall's thickness
    for (const e of [0, 1]) {
      const s = st[e ? st.length - 1 : 0], o = e ? 1 : -1, n = [s.tx * o, 0, s.tz * o], wl = W(s, 0), wr = W(s, 1), ol = s.b[0] + OUT, or = s.b[1] + OUT;
      const rect = (A, x0, x1, h0, h1, out, shade) => { const c = [[x0, h0], [x1, h0], [x1, h1], [x0, h1]].map(([a, h]) => { const p = at(s, a, h); p[0] += n[0] * out; p[2] += n[2] * out; return [p, A.v(p[0], p[1], p[2], n[0], n[1], n[2], a / 4.8, h / 2.4, g3(shade))]; }); quad(A, c[0][1], c[1][1], c[2][1], c[3][1], c[0][0], c[1][0], c[2][0], n); };
      rect(stone, -ol, -wl, -2.5, TOP, 0, 0.95); rect(stone, wr, or, -2.5, TOP, 0, 0.95); rect(stone, -wl, wr, CEIL - s.dr, TOP, 0, 0.95);
      // (and the corners the lamps' band cuts off the opening)
      for (const d of [-1, 1]) { const w = d < 0 ? wl : wr, c = [[d * w, BAND + 0.1 - s.dr], [d * w, CEIL - s.dr], [d * (w - 0.8), CEIL - s.dr]].map(([a, h]) => { const p = at(s, a, h); return [p, stone.v(p[0], p[1], p[2], n[0], n[1], n[2], a / 4.8, h / 2.4, g3(0.8))]; });
        const [p, q, r] = c.map(v => v[0]), f = ((q[1] - p[1]) * (r[2] - p[2]) - (q[2] - p[2]) * (r[1] - p[1])) * n[0] + ((q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0])) * n[2]; if (f > 0) stone.t(c[0][1], c[1][1], c[2][1]); else stone.t(c[0][1], c[2][1], c[1][1]); }
      const blk = (a, h, w, t, dep, c) => { const p = at(s, a, h); bits2.add(box, mat(p[0] + n[0] * dep / 2, p[1], p[2] + n[2] * dep / 2, s.ry, w, t, dep), c); };
      const bits2 = K._stoneBits || (K._stoneBits = new Batch(true)), F = new THREE.Color(0.52, 0.47, 0.39), F2 = new THREE.Color(0.44, 0.40, 0.33);
      blk(-wl - 0.3, CEIL / 2 - 0.6, 0.6, CEIL + 1.2, 0.22, F); blk(wr + 0.3, CEIL / 2 - 0.6, 0.6, CEIL + 1.2, 0.22, F); blk((wr - wl) / 2, CEIL + 0.35 - s.dr / 2, wl + wr + 1.2, 0.7 + s.dr, 0.22, F);
      blk((wr - wl) / 2, CEIL + 0.78, wl + wr + 1.5, 0.16, 0.36, F2); blk((or - ol) / 2, TOP - 0.17, ol + or + 0.56, 0.35, 0.3, F);
    }
    for (const e of [0, 1]) { const s = st[e ? st.length - 1 : 0], o = e ? 1 : -1, g = new THREE.PlaneGeometry(9.6, 1.35), uv = g.attributes.uv; for (let k = 0; k < 4; k++) uv.setY(k, uv.getY(k) * 70 / 256);
      const p = at(s, (W(s, 1) - W(s, 0)) / 2, 8.55); names.add(g, mat(p[0] + s.tx * o * 0.06, p[1], p[2] + s.tz * o * 0.06, Math.atan2(s.tx * o, s.tz * o))); }
    add(yield* geoOf(names), MT.name, {});
    const o = { cast: true };
    // (kept out of the merged shadow casters: merged, its roof stopped casting and the sun lit the road under it)
    const keep = (m, flag) => { if (m) { m.userData.noProxy = true; if (flag) m.userData[flag] = true; } return m; };
    keep(add(yield* geoOf(wall), MT.wall, o), 'tunWalls'); keep(add(yield* geoOf(slab), MT.slab, o)); keep(add(yield* geoOf(plain), M.tunPlain, o)); keep(add(yield* geoOf(stone), MT.stone, o));
    add(yield* geoOf(paint), M.tunPaint, { cast: false }); add(yield* geoOf(blocks), M.tunPlain, o); keep(add(yield* geoOf(bits), M.tunPlain, o));
    const sb = K._stoneBits; K._stoneBits = null; if (sb) add(yield* geoOf(sb), M.tunTrim || (M.tunTrim = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.88, metalness: 0 })), o);
    add(yield* geoOf(signs), MT.sign, {}); add(yield* geoOf(exits), MT.exit, {});
    const lm = add(yield* geoOf(lamps), M.tunnelLamp, { cast: false, receive: false }); if (lm) lm.userData.tunLamps = true;
  };
  F1.R3Tunnel = K;
})(typeof window !== 'undefined' ? window : globalThis);
