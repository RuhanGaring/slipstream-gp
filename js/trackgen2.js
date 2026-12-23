// Procedural circuits, second generation: real elevation, and street circuits laid through a
// hillside city in the manner of Monaco. The Circuit generator screen builds these on the worker
// pool (js/gen2pool.js); the track lab (lab/trackgen.html) reviews them.
//
// Order of work for every candidate:
//   1. The site: a natural height field rolled from the seed. Real circuits sit on mostly even
//      ground with one or two big landforms (Spa's valley, the hill at COTA's first corner, the
//      Red Bull Ring's slope), not on uniform noise, so a site is a gentle tilt and a little
//      undulation plus one or two landforms (a hill, a hollow, an escarpment, a valley) placed
//      where the lap crosses them. City sites are a harbour town on a hill rising from the sea.
//      The sizes are fitted to the measured elevation of 40 real F1 circuits (see REAL below).
//   2. The layout. Open circuits reuse the first generator's outlines. A city circuit is the
//      outline of a random set of city blocks on a warped street grid (a polyomino): the outline
//      of a connected set of cells with no holes and no corner-only contacts is a single simple
//      loop, so the lap can never cross itself by construction. Narrow terrace strips between
//      streets give hairpins; chicanes go on the long straights; a covered stretch becomes a
//      tunnel.
//   3. The road is graded like a real one: the height field sampled along the lap, smoothed,
//      then held to a gradient limit that is lower through corners, on the grid and in the pit
//      lane (an exact Lipschitz projection around the loop, so the limit always holds and the
//      lap always closes), and smoothed until no crest unloads the car and no dip bottoms it.
//   4. The ground is cut and filled to meet the road: banks at a fixed slope rise or fall from
//      just past the barriers to the natural ground. Where two stretches pass close at
//      different heights the banks meet; in a city that is a retaining wall, elsewhere the
//      candidate is rejected.
//   5. verify() checks the finished circuit independently of how it was made, and only a
//      circuit that passes every check is returned. One of the checks is realism: the lap's
//      climb, steepest 100 m, share of the lap steeper than 4 %, ascent per metre of climb,
//      number of separate climbs and sharpest crest, measured exactly as tools/f1elev_prep.py
//      measures the real circuits, must fall inside the envelope of the real circuits its style
//      is matched to.
(function simModule(G) {
  'use strict';
  (G.F1simMods = G.F1simMods || []).push(simModule);
  const F1 = G.F1;
  const U = F1.U;

  // per style: width, lap length, gradient limits (straight / corner / hairpin / grid and pit),
  // minimum radius, clearance between unrelated parts of the lap, total climb range, bank slope
  const STYLES = {
    city: { width: [9, 10], len: [2700, 5200], gMax: 0.14, gCorner: 0.09, gHair: 0.055, gGrid: 0.03, minR: 7.4, sep: 16, range: [4, 120], slope: 6, corners: [7, 32], looks: ['lucerne'] },
    park: { width: [14, 15], len: [4300, 5800], gMax: 0.11, gCorner: 0.08, gHair: 0.05, gGrid: 0.02, minR: 10, sep: 58, range: [8, 60], slope: 0.55, corners: [8, 22], looks: ['kestrel', 'varenna', 'hakone'] },
    mountain: { width: [13, 14], len: [4300, 6200], gMax: 0.17, gCorner: 0.12, gHair: 0.06, gGrid: 0.025, minR: 10, sep: 58, range: [35, 170], slope: 1.3, walls: 0.02, corners: [8, 22], looks: ['sierra', 'hakone'] },
    modern: { width: [15, 15], len: [4400, 5900], gMax: 0.11, gCorner: 0.08, gHair: 0.05, gGrid: 0.015, minR: 10, sep: 62, range: [3, 35], slope: 0.45, corners: [8, 22], looks: ['rimal', 'lonestar'] },
    // (the classic permanent circuit, laid out by the third layout only: Silverstone, Zandvoort,
    // Barcelona; ground and elevation as a parkland circuit's)
    classic: { width: [14, 15], len: [4300, 5900], gMax: 0.11, gCorner: 0.08, gHair: 0.05, gGrid: 0.02, minR: 10, sep: 58, range: [8, 60], slope: 0.55, corners: [8, 22], looks: ['kestrel', 'varenna'] },
  };
  const STYLE_LIST = ['city', 'park', 'mountain', 'modern'];
  // <layout> (written by tools/f1layout_prep.js from the real centrelines; do not edit by hand)
  const LAYOUT = {"city":{"from":"Circuit de Monaco","cpk":[3.62,6.27],"square":[0,0.56],"hairpins":[1,3],"sweep":[0.22,0.59],"bendy":[0.18,0.44],"grid":[0,0.88],"aspect":[1.89,5.83]}};
  // </layout>
  // <real> (written by tools/f1elev_fit.py from tools/data/f1_elevation.json; do not edit by hand)
  const REAL = {"city": {"from": ["Circuit de Monaco", "Baku City Circuit", "Circuito de Madring"], "range": [26.95, 47.04], "g100": [4.05, 14.69], "share4": [7.86, 62.45], "ratio": [1.48, 2.69], "climbs": [2, 5], "crestR": 444}, "park": {"from": ["Circuit de Barcelona-Catalunya", "Silverstone Circuit", "Hockenheimring", "Hungaroring", "Autodromo Nazionale Monza", "Autodromo Enzo e Dino Ferrari", "Aut\u00f3dromo Internacional do Algarve", "Circuit Zandvoort", "Circuit de Nevers Magny-Cours", "Aut\u00f3dromo do Estoril", "Aut\u00f3dromo Internacional Nelson Piquet", "Indianapolis Motor Speedway"], "range": [2.89, 42.9], "g100": [0.5, 11.88], "share4": [0.0, 33.82], "ratio": [1.17, 3.79], "climbs": [1, 7], "crestR": 972}, "mountain": {"from": ["Red Bull Ring", "Circuit de Spa-Francorchamps", "Suzuka International Racing Course", "Aut\u00f3dromo Jos\u00e9 Carlos Pace - Interlagos", "N\u00fcrburgring", "Autodromo Internazionale del Mugello", "Kyalami Grand Prix Circuit", "Watkins Glen International"], "range": [36.38, 117.49], "g100": [4.25, 20.3], "share4": [11.34, 62.57], "ratio": [1.03, 2.7], "climbs": [1, 7], "crestR": 529}, "modern": {"from": ["Bahrain International Circuit", "Shanghai International Circuit", "Circuit Paul Ricard", "Circuit of the Americas", "Yas Marina Circuit", "Sepang International Circuit", "Intercity Istanbul Park", "Losail International Circuit"], "range": [4.17, 45.47], "g100": [1.75, 11.56], "share4": [0.0, 49.8], "ratio": [1.33, 6.13], "climbs": [1, 7], "crestR": 798}};
  // </real>
  const GRAV = 9.81;
  // the widest the road gets round a lap (js/tracks.js: tr.hwA, a half width at every sample)
  const hwMax = tr => { let m = 0; for (let i = 0; i < tr.N; i++) if (tr.hwA[i] > m) m = tr.hwA[i]; return m; };

  // ---------- noise ----------
  function hash2(ix, iy, s) {
    let h = Math.imul(ix, 374761393) ^ Math.imul(iy, 668265263) ^ Math.imul(s, 1442695041);
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
  }
  function vnoise2(x, y, s) {
    const ix = Math.floor(x), iy = Math.floor(y), fx = x - ix, fy = y - iy;
    const sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy);
    const a = hash2(ix, iy, s), b = hash2(ix + 1, iy, s), c = hash2(ix, iy + 1, s), d = hash2(ix + 1, iy + 1, s);
    return (a + (b - a) * sx) * (1 - sy) + (c + (d - c) * sx) * sy - 0.5;
  }
  function fbm(x, y, s, oct) {
    let v = 0, a = 1, f = 1, n = 0;
    for (let k = 0; k < oct; k++) { v += vnoise2(x * f, y * f, s + k * 31) * a; n += a; a *= 0.5; f *= 2.03; }
    return v / n * 2; // about -1 to 1
  }
  function ridged(x, y, s, oct) {
    let v = 0, a = 1, f = 1, n = 0;
    for (let k = 0; k < oct; k++) { v += (1 - Math.abs(vnoise2(x * f, y * f, s + k * 17) * 2)) * a; n += a; a *= 0.5; f *= 2.1; }
    return v / n; // 0 to 1
  }

  // ---------- loops of samples ----------
  function smoothLoop(a, sig) {
    const n = a.length;
    if (sig < 0.5) return Float64Array.from(a);
    const R = Math.ceil(sig * 3), w = [];
    let ws = 0;
    for (let k = -R; k <= R; k++) { const v = Math.exp(-0.5 * (k / sig) ** 2); w.push(v); ws += v; }
    const out = new Float64Array(n), wf = Float64Array.from(w), R2 = 2 * R;
    // (the same products summed in the same order as the wrapped loop, so the result is the same
    // to the last bit; away from the ends the indices need no wrapping, which is most of the cost)
    for (let i = 0; i < n; i++) {
      let s = 0;
      if (i >= R && i + R < n) { const b = i - R; for (let k = 0; k <= R2; k++) s += a[b + k] * wf[k]; }
      else for (let k = -R; k <= R; k++) s += a[((i + k) % n + n) % n] * w[k + R];
      out[i] = s / ws;
    }
    return out;
  }
  function minFilter(a, r) {
    const n = a.length, out = new Float64Array(n);
    for (let i = 0; i < n; i++) { let m = Infinity; for (let k = -r; k <= r; k++) m = Math.min(m, a[((i + k) % n + n) % n]); out[i] = m; }
    return out;
  }
  function maxFilter(a, r) {
    const n = a.length, out = new Float64Array(n);
    for (let i = 0; i < n; i++) { let m = -Infinity; for (let k = -r; k <= r; k++) m = Math.max(m, a[((i + k) % n + n) % n]); out[i] = m; }
    return out;
  }
  // The nearest profile to z that climbs no faster than g[i] per metre anywhere around the loop:
  // the mean of the tightest upper and lower envelopes (each is g-Lipschitz along the loop, so
  // their mean is too). Two sweeps each way round the loop make the envelopes exact.
  function gradeLimit(z, g, ds) {
    const n = z.length, up = Float64Array.from(z), lo = Float64Array.from(z);
    const w = i => (g[i] + g[(i + 1) % n]) * 0.5 * ds; // allowed climb from i to i+1
    for (let pass = 0; pass < 2; pass++) {
      for (let k = 1; k <= n; k++) {
        const i = k % n, h = (k - 1) % n;
        up[i] = Math.min(up[i], up[h] + w(h)); lo[i] = Math.max(lo[i], lo[h] - w(h));
      }
      for (let k = n - 1; k >= 0; k--) {
        const i = k, j = (k + 1) % n;
        up[i] = Math.min(up[i], up[j] + w(i)); lo[i] = Math.max(lo[i], lo[j] - w(i));
      }
    }
    const out = new Float64Array(n);
    for (let i = 0; i < n; i++) out[i] = (up[i] + lo[i]) / 2;
    return out;
  }

  // ---------- sites ----------
  // natural ground height (m) for a style; city sites also return the coastline
  function site(r, style, box, lv) {
    const s = 1 + Math.floor(r() * 1e6);
    const cx = (box[0] + box[2]) / 2, cy = (box[1] + box[3]) / 2, wx = box[2] - box[0], wy = box[3] - box[1];
    const L = (a, b) => a + (b - a) * r();
    // somewhere the lap will cross: inside the middle 70 % of the layout's box
    const spot = () => [cx + (r() - 0.5) * 0.7 * wx, cy + (r() - 0.5) * 0.7 * wy];
    const forms = [];
    // landforms: a round hill (or hollow), an escarpment (a long sustained climb from one level to
    // another) and a valley (a trough the road dips into and climbs out of)
    const hill = (h, R) => { const [px, py] = spot(); forms.push((x, y) => h * Math.exp(-((x - px) ** 2 + (y - py) ** 2) / (R * R))); };
    const scarp = (h, W) => {
      const [px, py] = spot(), a = r() * 6.283, c = Math.cos(a), sn = Math.sin(a);
      forms.push((x, y) => h * (0.5 + 0.5 * Math.tanh(((x - px) * c + (y - py) * sn) / W)));
    };
    const valley = (d, W) => {
      const [px, py] = spot(), a = r() * 6.283, c = Math.cos(a), sn = Math.sin(a);
      forms.push((x, y) => -d * Math.exp(-((((x - px) * -sn + (y - py) * c)) ** 2) / (W * W)));
    };
    let tilt, small, swl;
    if (style === 'mountain') {
      // Spa, the Red Bull Ring, Suzuka, Interlagos: a hillside with one or two big landforms
      tilt = L(0.012, 0.035); small = L(1.8, 3.8); swl = L(170, 320);
      const n = r() < 0.55 ? 2 : 1;
      // (layout 4 folds its laps tighter, and the profile is levelled where two parts pass close,
      // so its landforms stand a quarter higher or most laps climb less than a real mountain lap)
      const up = lv >= 4 ? 1.25 : 1;
      for (let k = 0; k < n; k++) { const t = r(); if (t < 0.45) scarp(L(22, 62) * up * (r() < 0.5 ? -1 : 1), L(160, 420)); else if (t < 0.75) valley(L(18, 48) * up, L(110, 260)); else hill(L(18, 45) * up, L(300, 650)); }
    } else if (style === 'modern') {
      // Bahrain, Shanghai, Abu Dhabi, Qatar are near flat; COTA and Istanbul have one big hill
      tilt = L(0, 0.006); small = L(1.0, 2.6); swl = L(150, 300);
      if (r() < 0.45) { if (r() < 0.5) hill(L(10, 30), L(220, 520)); else scarp(L(10, 30) * (r() < 0.5 ? -1 : 1), L(140, 360)); }
    } else {
      // Silverstone, Monza, Barcelona, Imola, the Hungaroring: gentle ground, one or two landforms
      tilt = L(0, 0.012); small = L(1.0, 2.8); swl = L(150, 320);
      const n = r() < 0.4 ? 2 : 1;
      for (let k = 0; k < n; k++) { const t = r(); if (t < 0.4) hill(L(4, 24) * (r() < 0.75 ? 1 : -1), L(380, 1100)); else if (t < 0.75) scarp(L(4, 26) * (r() < 0.5 ? -1 : 1), L(180, 520)); else valley(L(4, 18), L(150, 380)); }
    }
    const a = r() * 6.283, tc = Math.cos(a) * tilt, ts = Math.sin(a) * tilt;
    // (fbm's typical value is about 0.4 of its nominal amplitude: `small` is the typical size of the
    // undulation, as the real profiles' small-scale spread measures it)
    return { H: (x, y) => { let h = (x - cx) * tc + (y - cy) * ts + fbm(x / swl, y / swl, s, 2) * small * 2.5; for (const f of forms) h += f(x, y); return h; } };
  }

  // ---------- layout 9: a mountain circuit on a valley side ----------
  // Measured on Spa's surveyed land (E:/f1/kit/mountain/TARGETS.md): the lap sits on one side of a
  // deep valley, on a hillside shelf or with the hill rising on one side over two thirds of its
  // length; the ground within 300 m of the lap spans 70 to 105 m, within 1.5 km 170 to 195 m and
  // within 3 km about 250 m; the slopes are long ones of 5 to 13 degrees, steeper (20 to 30) only
  // in the cuttings and banks the road makes and in the side valleys. So the land is made first,
  // as land is: a main valley with a meandering floor falling downstream, its two sides rising
  // over one to two and a half kilometres to rounded crests, side valleys cut into them toward the
  // floor (deepest where the hillside is highest, so the water has somewhere to go), ridged rock
  // on the upper slopes and the ranges beyond. The lap is laid onto its side: the stretch of land
  // it covers is eased to the shelf a circuit is built on (the land's own tilt and forms kept, in
  // proportion, so the lap climbs a chosen height), and a creek crosses one of the straights that
  // runs up the hill, near its lower end, so the road drops to the creek and climbs out of it up
  // the valley side (Eau Rouge and Raidillon). Past the lap's edge the land returns to its own
  // height over a few hundred metres: the hill goes on up above the track, or falls away under it
  // to the valley floor. The pit straight stands on a level shelf.
  const MTN9 = Object.assign({}, STYLES.mountain, { gMax: 0.19, gCorner: 0.13, gHair: 0.07, slope: 1.25, fill: 0.72, walls: 0.03 });
  function site9(r, box, lay) {
    const s = 1 + Math.floor(r() * 1e6);
    const L = (a, b) => a + (b - a) * r(), sm = U.smooth, cl = U.clamp;
    const v = lay.v, n = v.length;
    // the lap's middle and long axis (principal axis of its outline)
    let mx = 0, my = 0; for (const p of v) { mx += p[0]; my += p[1]; } mx /= n; my /= n;
    let sxx = 0, syy = 0, sxy = 0; for (const p of v) { const dx = p[0] - mx, dy = p[1] - my; sxx += dx * dx; syy += dy * dy; sxy += dx * dy; }
    const ax = 0.5 * Math.atan2(2 * sxy, sxx - syy);
    // the valley runs along the lap's long axis, give or take (as Spa's does)
    const va = ax + L(-0.4, 0.4), ux = Math.cos(va), uy = Math.sin(va);
    const toU = (x, y) => (x - mx) * ux + (y - my) * uy, toV = (x, y) => -(x - mx) * uy + (y - my) * ux;
    let hA = 0, uLo = Infinity, uHi = -Infinity; for (const p of v) { hA = Math.max(hA, Math.abs(toV(p[0], p[1]))); const u = toU(p[0], p[1]); uLo = Math.min(uLo, u); uHi = Math.max(uHi, u); }
    // which side of the floor the lap stands on, how wide the floor is and how far below the lap
    const sd = r() < 0.5 ? 1 : -1, fw = L(60, 170), straddle = r() < 0.25;
    const vF = -sd * (straddle ? hA * L(0.35, 0.8) : hA * L(0.75, 1.15) + fw + L(0, 220));
    const Am = L(70, 240), lm = L(700, 1500), ph1 = L(0, 6.283), ph2 = L(0, 6.283);
    const vf = u => vF + Am * Math.sin(u / lm + ph1) + 0.35 * Am * Math.sin(u / (0.41 * lm) + ph2);
    // the floor falls downstream, 0.5 to 1.6 %
    const fall = L(0.005, 0.016) * (r() < 0.5 ? 1 : -1);
    // the two sides: the lap's own rises higher and further (a valley side to drive up), the far one
    const side = [{ H: L(135, 215), W: L(1200, 2200) }, { H: L(115, 200), W: L(1100, 2100) }];
    const prof = t => (t <= 0 ? 0 : t < 1 ? t * t * (3 - 2 * t) : 1 + Math.min(0.25, 0.12 * (t - 1)));
    // side valleys into each side, every 0.7 to 1.6 km along it
    const tribs = [];
    for (const sg of [1, -1]) for (let u = -6500 + L(0, 900); u < 6500; u += L(700, 1600)) tribs.push({ sg, u, c: L(0.22, 0.5), w: L(110, 260), head: L(0.55, 1.35), wa: L(60, 200), wl: L(300, 600), wp: L(0, 6.283) });
    const swl = L(170, 320), small = L(1.6, 3.4), med = L(6, 14), lr = L(520, 900), Ar = L(16, 36);
    // the ranges beyond the valley (what the backdrop ring shows): heights to the horizon
    const Hfar = L(220, 520), rho0 = 3000 + Math.max(uHi - uLo, 2 * hA) * 0.5, rho1 = rho0 + L(4500, 7000);
    // the land itself, less the creek: { h, t (0 at the floor, 1 at the crest), floor }
    const land = (x, y) => {
      const u = toU(x, y), vv = toV(x, y), dv = vv - vf(u), sgn = dv * sd >= 0 ? 1 : -1, S = side[sgn > 0 ? 0 : 1], ad = Math.abs(dv);
      const t = (ad - fw) / S.W, pf = prof(t);
      let h = -fall * u + S.H * pf;
      // side valleys: troughs down the hillside, deepest where the hill is highest, ending at a head
      for (const q of tribs) {
        if (q.sg !== sgn) continue;
        const du = u - q.u - q.wa * Math.sin(ad / q.wl + q.wp);
        if (Math.abs(du) > q.w * 3.2) continue;
        const wt = q.w * (0.55 + 0.45 * cl(ad / S.W, 0, 1.5)), head = 1 - sm((ad / S.W - q.head) / 0.3);
        h -= q.c * S.H * pf * head * Math.exp(-(du * du) / (wt * wt));
      }
      // rock and spurs higher up, rolling ground everywhere
      h += Ar * (ridged(x / lr, y / lr, s + 3, 4) - 0.55) * (0.25 + Math.min(1, pf));
      h += fbm(x / 520, y / 520, s + 9, 3) * med + fbm(x / swl, y / swl, s, 2) * small * 2.5;
      // the ranges past the valley's crests
      const rho = Math.hypot(x - mx, y - my);
      if (rho > rho0) h += Hfar * sm((rho - rho0) / (rho1 - rho0)) * (0.35 + 0.65 * ridged(x / 2300, y / 2300, s + 11, 4)) * (0.45 + 0.55 * Math.min(1, pf));
      return h;
    };
    // the lap's outline every 20 m (a polyline through the corners' vertices)
    const P = [];
    for (let i = 0; i < n; i++) { const a = v[i], b = v[(i + 1) % n], l = Math.hypot(b[0] - a[0], b[1] - a[1]), m = Math.max(1, Math.round(l / 20)); for (let k = 0; k < m; k++) P.push([a[0] + (b[0] - a[0]) * k / m, a[1] + (b[1] - a[1]) * k / m, i]); }
    // the creek: across a straight that runs up the hill, near its lower end (Eau Rouge)
    let creek = null;
    {
      let best = null;
      for (let i = 0; i < n - 1; i++) {   // (not the main straight, v[n-1] to v[0]: the grid and the pits)
        const a = v[i], b = v[i + 1], l = Math.hypot(b[0] - a[0], b[1] - a[1]);
        if (l < 180) continue;
        const dx = (b[0] - a[0]) / l, dy = (b[1] - a[1]) / l, up = (-dx * uy + dy * ux) * sd;   // + where it climbs away from the floor
        const sc = Math.abs(up) * Math.min(1, l / 400) * (0.6 + 0.4 * r());
        if (!best || sc > best.sc) best = { sc, a, b, l, dx, dy, up };
      }
      if (best && best.sc > 0.25) {
        const f = best.up > 0 ? L(0.18, 0.4) : L(0.6, 0.82), cx = best.a[0] + (best.b[0] - best.a[0]) * f, cy = best.a[1] + (best.b[1] - best.a[1]) * f;
        // (it runs across the straight, the way that falls toward the valley floor along the valley)
        let ex = -best.dy, ey = best.dx; if ((ex * ux + ey * uy) * fall > 0) { ex = -ex; ey = -ey; }
        creek = { x: cx, y: cy, ex, ey, D: L(12, 26), w: L(45, 80), A: L(10, 40), l: L(250, 500), p: L(0, 6.283), head: L(500, 1100) };
      }
    }
    const creekH = (x, y) => {
      if (!creek) return 0;
      const c = creek, a = (x - c.x) * c.ex + (y - c.y) * c.ey, b = -(x - c.x) * c.ey + (y - c.y) * c.ex - c.A * Math.sin(a / c.l + c.p);
      if (Math.abs(b) > c.w * 3.5) return 0;
      return -c.D * sm((a + c.head) / 300) * Math.exp(-(b * b) / (c.w * c.w));
    };
    // the shelf the lap is built on: the land's plane over the lap (least squares), its departures
    // from the plane kept in part, the whole scaled to the height the lap is to climb
    let n0 = P.length, sx = 0, sy = 0, sz = 0, Sxx = 0, Syy = 0, Sxy = 0, Sxz = 0, Syz = 0;
    const z0 = P.map(p => land(p[0], p[1]));
    for (let k = 0; k < n0; k++) { const x = P[k][0] - mx, y = P[k][1] - my, z = z0[k]; sx += x; sy += y; sz += z; Sxx += x * x; Syy += y * y; Sxy += x * y; Sxz += x * z; Syz += y * z; }
    sx /= n0; sy /= n0; sz /= n0;
    const cxx = Sxx / n0 - sx * sx, cyy = Syy / n0 - sy * sy, cxy = Sxy / n0 - sx * sy, cxz = Sxz / n0 - sx * sz, cyz = Syz / n0 - sy * sz, det = cxx * cyy - cxy * cxy || 1;
    const pa = (cxz * cyy - cyz * cxy) / det, pb = (cyz * cxx - cxz * cxy) / det;
    const plane = (x, y) => sz + pa * (x - mx - sx) + pb * (y - my - sy);
    const keep = L(0.35, 0.65), want = L(62, 118);
    const nearAt = (x, y, z, sc) => sz + sc * ((plane(x, y) - sz) + keep * (z - plane(x, y)));
    let lo = 0.03, hi = 2.5;
    for (let it = 0; it < 40; it++) {
      const sc = (lo + hi) / 2;
      let a = Infinity, b = -Infinity;
      for (let k = 0; k < n0; k++) { const h = nearAt(P[k][0], P[k][1], z0[k], sc) + creekH(P[k][0], P[k][1]); a = Math.min(a, h); b = Math.max(b, h); }
      if (b - a > want) hi = sc; else lo = sc;
    }
    const scl = (lo + hi) / 2;
    // On a 20 m grid round the lap: the distance from it, and the hillside's fall across it. A real
    // lap runs along the hillside for long stretches with the ground rising on one side and falling
    // on the other (Spa: two thirds of the lap within 60 m of its line); a lap on a plane would have
    // to climb the whole of that tilt, so the tilt is laid across the road instead: off the lap the
    // ground rises uphill of it and falls downhill of it by `tilt` a metre (the offset from its
    // nearest point, taken along the valley side's fall line), nothing on the line itself. Where
    // another part of the lap is nearly as close (a hairpin's legs, the infield's middle) the tilt
    // fades out, so two stretches side by side share one shelf.
    const d0 = L(30, 70), d1 = d0 + L(300, 520), pad = d1 + 80, G = 20, tilt = L(0.15, 0.27), lift = L(24, 42);
    const upx = -uy * sd, upy = ux * sd;
    const Q = [];
    for (let i = 0; i < n; i++) { const a = v[i], b = v[(i + 1) % n], l = Math.hypot(b[0] - a[0], b[1] - a[1]), m = Math.max(1, Math.round(l / 10)); for (let k = 0; k < m; k++) Q.push(a[0] + (b[0] - a[0]) * k / m, a[1] + (b[1] - a[1]) * k / m); }
    const nq = Q.length / 2, sQ = new Float64Array(nq);
    for (let k = 1; k < nq; k++) sQ[k] = sQ[k - 1] + Math.hypot(Q[2 * k] - Q[2 * k - 2], Q[2 * k + 1] - Q[2 * k - 1]);
    const LQ = sQ[nq - 1] + Math.hypot(Q[0] - Q[2 * nq - 2], Q[1] - Q[2 * nq - 1]);
    const gx0 = box[0] - pad, gy0 = box[1] - pad, gnx = Math.ceil((box[2] - box[0] + 2 * pad) / G) + 1, gny = Math.ceil((box[3] - box[1] + 2 * pad) / G) + 1;
    const dg = new Float32Array(gnx * gny), tg = new Float32Array(gnx * gny);
    for (let j = 0; j < gny; j++) for (let i = 0; i < gnx; i++) {
      const x = gx0 + i * G, y = gy0 + j * G;
      let d2 = Infinity, kb = 0;
      for (let k = 0; k < nq; k++) { const dx = x - Q[2 * k], dy = y - Q[2 * k + 1], e = dx * dx + dy * dy; if (e < d2) { d2 = e; kb = k; } }
      // the nearest point of any other part of the lap (more than 300 m along it from this one)
      let o2 = Infinity;
      for (let k = 0; k < nq; k++) { let al = Math.abs(sQ[k] - sQ[kb]); al = Math.min(al, LQ - al); if (al < 300) continue; const dx = x - Q[2 * k], dy = y - Q[2 * k + 1], e = dx * dx + dy * dy; if (e < o2) o2 = e; }
      const d = Math.sqrt(d2), o = Math.sqrt(o2), kk = j * gnx + i;
      dg[kk] = d;
      tg[kk] = ((x - Q[2 * kb]) * upx + (y - Q[2 * kb + 1]) * upy) * sm((o - d - 30) / 160);
    }
    // (softened over 60 m: the tilt changes direction where the lap turns)
    for (let pass = 0; pass < 3; pass++) {
      const t2 = Float32Array.from(tg);
      for (let j = 1; j < gny - 1; j++) for (let i = 1; i < gnx - 1; i++) { const k = j * gnx + i; tg[k] = (t2[k] * 4 + t2[k - 1] + t2[k + 1] + t2[k - gnx] + t2[k + gnx]) / 8; }
    }
    const look = (g, x, y, out) => {
      const fx = (x - gx0) / G, fy = (y - gy0) / G, i = Math.floor(fx), j = Math.floor(fy);
      if (i < 0 || j < 0 || i >= gnx - 1 || j >= gny - 1) return out;
      const tx = fx - i, ty = fy - j, k = j * gnx + i;
      return (g[k] * (1 - tx) + g[k + 1] * tx) * (1 - ty) + (g[k + gnx] * (1 - tx) + g[k + gnx + 1] * tx) * ty;
    };
    const dist = (x, y) => look(dg, x, y, pad), across = (x, y) => look(tg, x, y, 0);
    // the pit straight's shelf: level across, 170 m either side of the line from its last corner to its first
    const pa0 = v[n - 1], pb0 = v[0], pl = Math.hypot(pb0[0] - pa0[0], pb0[1] - pa0[1]), ptx = (pb0[0] - pa0[0]) / pl, pty = (pb0[1] - pa0[1]) / pl;
    const H = (x, y) => {
      const z = land(x, y), d = dist(x, y), w = sm((d - d0) / (d1 - d0));
      let hn = nearAt(x, y, z, scl) + creekH(x, y) + tilt * across(x, y);
      if (w < 1) {
        const al = (x - pa0[0]) * ptx + (y - pa0[1]) * pty, ac = Math.abs(-(x - pa0[0]) * pty + (y - pa0[1]) * ptx);
        if (al > -60 && al < pl + 60 && ac < 260) {
          const qx = pa0[0] + ptx * cl(al, 0, pl), qy = pa0[1] + pty * cl(al, 0, pl), ws = (1 - sm((ac - 90) / 170)) * (1 - sm(-al / 60)) * (1 - sm((al - pl) / 60));
          if (ws > 0) hn += (nearAt(qx, qy, land(qx, qy), scl) + creekH(qx, qy) - hn) * ws;
        }
      }
      // (a road follows the land's low lines: measured on Spa the ground 100 to 300 m from the lap stands a
      // median 14 m above it and 300 m to 1 km out 27 m above, so the land rises away from the lap by `lift`)
      return hn + (z + creekH(x, y) - hn) * w + lift * sm(d / 320);
    };
    // what grows where, for the trees (README in E:/f1/kit/mountain): the hillside's slope, height
    // over the valley floor, and a forest mask
    const info = { kind: 'valley', axis: [ux, uy], centre: [mx, my], side: sd, floor: (x, y) => { const u = toU(x, y); return -fall * u; }, creek, H };
    return { H, info, land: (x, y) => land(x, y) + creekH(x, y), dist };
  }

  // ---------- open circuits ----------
  // Layout version 2 (ids ending -2). Real circuits are not blobs: measured on 40 real centrelines
  // they turn 250 to 340 degrees a kilometre (twice what the first outlines did), with two or
  // three hairpins, three to five long straights, and no two alike. A real lap reads as a chain
  // of sections: a long straight into a heavy stop at a hairpin (Bahrain, Shanghai, Abu Dhabi),
  // a winding infield of short straights and slow corners (the Hungaroring, Marina Bay), a fast
  // sweeper or a run of esses (Suzuka, Silverstone, COTA), a corner that goes on round in two or
  // three bites (Istanbul's 8, COTA's 16 to 18, Sepang's last), a chicane at the end of a straight
  // (Monza). So the lap is walked as such a chain, each section drawn with its own lengths,
  // angles and radii, and closed by stretching or shrinking its straights (the least change that
  // brings the walk back to where it started, longer straights giving more). Walks that cross
  // themselves or run too close to another part of the lap are thrown away and another walked;
  // the style sets the mix of sections.
  const WALK = {
    park: { n: [15, 23], mix: { brake: 0.2, tech: 0.18, sweep: 0.2, esses: 0.14, multi: 0.1, chicane: 0.06, medium: 0.12 } },
    mountain: { n: [14, 21], mix: { brake: 0.17, tech: 0.1, sweep: 0.3, esses: 0.18, multi: 0.1, chicane: 0.04, medium: 0.11 } },
    modern: { n: [16, 25], mix: { brake: 0.27, tech: 0.25, sweep: 0.1, esses: 0.1, multi: 0.1, chicane: 0.08, medium: 0.1 } },
  };
  function segsCross(v) {
    const n = v.length;
    const cr = (a, b, c) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
    for (let i = 0; i < n; i++) for (let j = i + 2; j < n; j++) {
      if (i === 0 && j === n - 1) continue;
      const a = v[i], b = v[(i + 1) % n], c = v[j], d = v[(j + 1) % n];
      if (cr(a, b, c) * cr(a, b, d) < 0 && cr(c, d, a) * cr(c, d, b) < 0) return true;
    }
    return false;
  }
  // nearest approach of two segments
  function segGap(a, b, c, d) {
    const pt = (p, q, s) => { const vx = s[0] - q[0], vy = s[1] - q[1], l2 = vx * vx + vy * vy || 1, t = U.clamp(((p[0] - q[0]) * vx + (p[1] - q[1]) * vy) / l2, 0, 1); return Math.hypot(p[0] - q[0] - vx * t, p[1] - q[1] - vy * t); };
    return Math.min(pt(a, c, d), pt(b, c, d), pt(c, a, b), pt(d, a, b));
  }
  function walkLayout(r, style, st) {
    const W = WALK[style], R = (a, b) => a + (b - a) * r(), D2R = Math.PI / 180;
    const pickPhrase = () => { let x = r(); for (const [k, p] of Object.entries(W.mix)) { if (x < p) return k; x -= p; } return 'medium'; };
    for (let tries = 0; tries < 300; tries++) {
      // the chain: a list of [straight before the corner, turn (radians, signed), radius, least straight]
      const cs = [], want = Math.round(R(W.n[0], W.n[1]));
      const sgn = () => (r() < 0.5 ? -1 : 1);
      const C = (l, deg, rad, lmin) => cs.push({ l, th: deg * D2R, rad, lmin: lmin || 30 });
      let guard = 0;
      while (cs.length < want && guard++ < 60) {
        const ph = pickPhrase();
        if (ph === 'brake') {
          // a long straight into a hairpin or a slow square corner
          const hp = r() < 0.75, s = sgn();
          // (and out of it a short run to the next corner, which takes the lap away from the
          // straight it came down, as at Bahrain's first corner or Shanghai's last)
          if (hp) { const rad = R(11, 22), d = R(135, 180), lh = 2 * rad * Math.tan(d / 4 * D2R) + 1; C(R(450, 1100), s * d / 2, rad, 300); cs[cs.length - 1].fix = 1; C(lh, s * d / 2, rad, lh); cs[cs.length - 1].fix = 1; C(R(90, 260), (r() < 0.6 ? -s : s) * R(35, 95), R(28, 90), 70); }
          else { C(R(400, 1000), s * R(80, 125), R(14, 32), 300); if (r() < 0.5) C(R(80, 220), sgn() * R(30, 80), R(30, 100), 60); }
        } else if (ph === 'tech') {
          // a winding infield: three to five slow corners on short straights
          const m = 3 + Math.floor(r() * 3);
          let s = sgn();
          for (let j = 0; j < m; j++) { C(j ? R(70, 200) : R(120, 400), s * R(45, 120), R(16, 45), j ? 55 : 100); if (r() < 0.7) s = -s; }
        } else if (ph === 'sweep') {
          C(R(200, 600), sgn() * R(20, 75), R(110, 320), 120);
        } else if (ph === 'esses') {
          const m = 3 + Math.floor(r() * 2);
          let s = sgn();
          for (let j = 0; j < m; j++) { C(j ? R(50, 130) : R(150, 450), s * R(22, 60), R(50, 140), j ? 40 : 100); s = -s; }
        } else if (ph === 'multi') {
          // one corner taken in two or three bites, or a long carousel
          const m = 2 + Math.floor(r() * 2), s = sgn(), tot = R(100, 220);
          for (let j = 0; j < m; j++) C(j ? R(30, 110) : R(250, 650), s * tot / m * R(0.8, 1.2), R(35, 120), j ? 25 : 150);
        } else if (ph === 'chicane') {
          const s = sgn(), a = R(45, 85);
          C(R(400, 900), s * a, R(13, 22), 250); C(R(25, 50), -s * a * R(0.85, 1.1), R(13, 22), 20);
        } else {
          C(R(150, 550), sgn() * R(55, 125), R(28, 110), 100);
        }
      }
      const n = cs.length;
      // the turns add up to one full turn round (the way the lap goes is the way it mostly turns)
      const S = cs.reduce((a, c) => a + c.th, 0), tgt = (Math.abs(S) > 0.3 ? Math.sign(S) : sgn()) * 2 * Math.PI, need = tgt - S;
      // (taken from every corner in proportion, the hairpins excepted)
      const wsum = cs.reduce((a, c) => a + (c.fix ? 0 : Math.abs(c.th)), 0);
      if (Math.abs(need) > 0.6 * wsum) continue;
      for (const c of cs) if (!c.fix) c.th += need * Math.abs(c.th) / wsum;
      if (cs.some(c => Math.abs(c.th) > 1.65 * Math.PI / 2 * 1.2)) continue;
      // headings and the straights' directions
      let h = R(0, 2 * Math.PI);
      const ux = [], uy = [];
      // (straight i leads into corner i, on the heading left by corner i - 1)
      for (let i = 0; i < n; i++) { ux.push(Math.cos(h)); uy.push(Math.sin(h)); h += cs[i].th; }
      // close the walk: the least weighted change of straight lengths that brings it home, with no
      // straight shorter than it may be (those held fixed and the rest solved again)
      const len = cs.map(c => c.l), fixed = new Array(n).fill(false);
      let okc = false;
      for (let it = 0; it < 6; it++) {
        let ex = 0, ey = 0;
        for (let i = 0; i < n; i++) { ex += len[i] * ux[i]; ey += len[i] * uy[i]; }
        if (Math.hypot(ex, ey) < 0.5) { okc = true; break; }
        let a11 = 0, a12 = 0, a22 = 0;
        for (let i = 0; i < n; i++) if (!fixed[i]) { const w = len[i]; a11 += w * ux[i] * ux[i]; a12 += w * ux[i] * uy[i]; a22 += w * uy[i] * uy[i]; }
        const det = a11 * a22 - a12 * a12;
        if (Math.abs(det) < 1e-6) break;
        const lx = (a22 * ex - a12 * ey) / det, ly = (a11 * ey - a12 * ex) / det;
        for (let i = 0; i < n; i++) if (!fixed[i]) {
          len[i] -= len[i] * (ux[i] * lx + uy[i] * ly);
          if (len[i] < cs[i].lmin) { len[i] = cs[i].lmin; fixed[i] = true; }
        }
      }
      if (!okc || len.some((l, i) => l > Math.max(1300, cs[i].l * 2.2))) continue;
      const L = len.reduce((a, b) => a + b, 0);
      if (L < st.len[0] * 1.0 || L > st.len[1] * 1.03) continue;
      // the corners: corner i sits at the end of straight i
      const v = [];
      let x = 0, y = 0;
      for (let i = 0; i < n; i++) { x += len[i] * ux[i]; y += len[i] * uy[i]; v.push([x, y, cs[i].rad]); }
      if (segsCross(v)) continue;
      // no two parts of the lap that are far apart along it may come close
      let near = false;
      const cum = [0];
      for (let i = 0; i < n; i++) cum.push(cum[i] + Math.hypot(v[(i + 1) % n][0] - v[i][0], v[(i + 1) % n][1] - v[i][1]));
      for (let i = 0; i < n && !near; i++) for (let j = i + 2; j < n && !near; j++) {
        if (i === 0 && j === n - 1) continue;
        const along = Math.min(Math.abs(cum[j] - cum[i + 1]), L - Math.abs(cum[j + 1] - cum[i]));
        if (along < 260) continue;
        if (segGap(v[i], v[(i + 1) % n], v[j], v[(j + 1) % n]) < st.sep + 50) near = true;
      }
      if (near) continue;
      // the longest straight is the start straight (the last segment)
      let best = 0, bl = 0;
      for (let k = 0; k < n; k++) { const l = Math.hypot(v[(k + 1) % n][0] - v[k][0], v[(k + 1) % n][1] - v[k][1]); if (l > bl) { bl = l; best = k; } }
      if (bl < 450) continue;
      const vv = v.map(p => [Math.round(p[0]), Math.round(p[1]), Math.round(p[2])]);
      return { v: vv.slice(best + 1).concat(vv.slice(0, best + 1)), pitSides: [1, -1], features: [] };
    }
    return { fail: 'no closed walk' };
  }
  // ---------- layout version 3 (ids ending -3) ----------
  // Held against the real circuits of each type (the 24 of the 2026 season drawn as plain
  // outlines), the second layout's laps read as rings: irregular polygons with ripples along
  // their edges and five or six straights of much the same length. A real lap is a ribbon folded
  // on itself round one or two set pieces, with one main straight. So a version 3 lap is walked
  // from a recipe for its type, a short list of sections in the order a real circuit of that
  // kind has them:
  //   Modern Autodrome  a straight of a kilometre into a hairpin and a second straight leaving
  //                     it at an acute angle (the wedge of Sakhir and Yas Marina), the rest
  //                     folded past the open end of the wedge: an infield of slow corners and a
  //                     finger, a long corner that tightens, or a row of U turn legs;
  //   Mountain Pass     out along one side of a valley and back along the other, a hairpin at
  //                     one end and long corners at the other (Spa), the same the other way
  //                     round, or a ring with a loop folded into its middle (the Red Bull Ring,
  //                     Interlagos); its runs bend at 260 to 440 m radius, as a road along a
  //                     hillside does;
  //   Parkland          a thin band round a lake or an island: two long sides of straights ended
  //                     by chicanes and a tight end (Montreal, Monza, Albert Park);
  //   Classic Layout    one main straight, long constant radius corners, U turns of 40 to 50 m,
  //                     fast esses and a loop inside the outline (Silverstone, Zandvoort), or a
  //                     long band with its fold on one side (Barcelona).
  // The sections are the second layout's, with three more: a long corner held at one radius
  // through 110 to 190 degrees (drawn as two or three vertices whose arcs meet, the way its
  // hairpin is), a U turn wide enough for its two legs to run side by side, and a finger: the
  // lap turns in, runs to a U turn and comes back beside itself. Lengths here are the clear
  // straight between two corners' arcs, so a corner keeps the radius it is given. The walk is
  // closed as before, now to a lap length drawn for it as well, the main straight kept within
  // its own range and every other straight under the style's limit, so one straight is the
  // main one. Then the lap is sampled as it will be driven and thrown away unless it is folded
  // enough for its type (its length over the perimeter of its convex hull, its area over the
  // hull's, the share of it that runs beside another part of itself, its box's aspect) and no
  // two parts of it come closer than the style's clearance. All of it is geometry on a few
  // dozen points, before anything is built.
  // (per style: lap length, main straight, second straights, the longest any other straight may
  // be, the share of laps that run clockwise, the gates, the S bend that breaks a middle length
  // run (how often, then its kinds: weight, angle, radius, and 1 when it is a single kink), the
  // radius a long run curves at and how often it does, the chicane: its angle and how often it
  // has three parts, and a square corner's radius)
  const WALK3 = {
    mountain: { len: [4300, 5600], main: [620, 900], second: [380, 540], rest: 480, cw: 0.66, fold: 1.23, solid: 0.76, near: 0.1, aspect: [1.15, 3.4], s: [0.5, [0.3, 20, 40, 90, 160, 1], [0.35, 55, 85, 30, 50], [0.35, 60, 95, 18, 28]], bow: [300, 600, 0.55], chic: [42, 68, 0], sq: [14, 30] },
    park: { len: [4400, 5800], main: [820, 1150], second: [450, 800], rest: 800, dom: 0.95, cw: 0.8, fold: 1.02, solid: 1, near: 0, aspect: [2.25, 4.0], s: [0.3, [0.5, 55, 85, 14, 24], [0.5, 40, 70, 35, 70]], bow: [600, 1400, 0.7], chic: [55, 85, 0.33], sq: [18, 45] },
    modern: { len: [5400, 5680], main: [1000, 1200], second: [550, 750], rest: 400, cw: 0.5, fold: 1.32, solid: 0.74, near: 0.16, aspect: [1.2, 3.6], s: [0.5, [0.35, 60, 90, 16, 26], [0.35, 45, 75, 50, 80], [0.3, 30, 50, 80, 130]], bow: [330, 560, 0.75], chic: [42, 68, 0], sq: [14, 30] },
    classic: { len: [4400, 5900], main: [680, 1150], second: [400, 620], rest: 430, cw: 0.8, fold: 1.22, solid: 0.78, near: 0.08, aspect: [1.0, 3.6], s: [0.45, [1, 45, 80, 14, 30]], bow: [350, 900, 0.6], chic: [42, 68, 0], sq: [14, 30] },
  };
  const MAIN3 = [0, 0];
  // (q: the sections; a sign of 1 turns the way the lap goes round, -1 against it; W: the style.
  // q.b(i) is a coin tossed once for the candidate, so a recipe's alternative sections hold
  // while it is walked and two seeds of one recipe are not the same skeleton)
  const RECIPES3 = {
    modern: {
      wedge(q, W) {
        q.open(W); q.tech([100, 220], 1, 3, 16, 26); q.fing([150, 300], q.s()); q.fast([180, 380], -1); q.ess([60, 140], 1, 2);
        q.car([150, 330], 1, 120, 175, 80, 120); q.med([200, 420], 1); q.sq([180, 400], 1);
      },
      // (Shanghai: the main straight runs into a corner that goes on round and tightens)
      snail(q, W) {
        q.snail(MAIN3, 1); if (q.b(1)) q.med(W.second, -1, 45, 75, 30, 60); else q.fast(W.second, -1);
        q.tech([100, 220], 1, 2, 16, 26); q.car([150, 330], 1, 110, 150, 80, 120); q.fast([180, 380], -1); q.ess([60, 140], 1, 2);
        q.fing([150, 300], q.s()); q.med([200, 420], 1); q.sq([180, 400], 1);
      },
      stadium(q, W) {
        q.open(W); q.u([150, 300], 1); q.u([200, 360], -1); q.fast([150, 300], q.s()); q.ess([60, 140], q.s(), 2);
        q.car([200, 380], 1, 120, 170, 80, 120); q.tech([120, 260], 1, 3, 16, 26); q.med([200, 420], 1, 40, 65);
      },
      // (Yas Marina, Miami: a long strip, its straights side by side)
      marina(q, W) {
        if (q.b(2)) q.hair(MAIN3, 1, 148, 162, 18, 30); else q.u2(MAIN3, 1);
        q.chic(W.second, -1); q.u([60, 150], -1); q.fast(W.second, 1); q.car([150, 330], 1, 150, 185, 80, 120);
        q.tech([150, 330], q.s(), 3, 16, 26); q.ess([120, 260], q.s(), 2); q.sq([200, 380], 1); q.med([200, 380], 1, 60, 100);
      },
    },
    mountain: {
      valley(q, W) {
        // (the hairpin stands against the main straight on one lap in two, else inside the lap)
        const hp = q.b(0);
        if (hp) q.hair(MAIN3, 1, 146, 164, 14, 24); else q.med(MAIN3, 1, 90, 130, 20, 35);
        q.bend([200, 380], -1); q.ess([180, 380], q.s(), 3); q.fast([280, 470], q.s()); q.med([220, 430], 1, 60, 100, 60, 110);
        q.car([150, 320], 1, 150, 188); q.med([150, 320], -1, 50, 85);
        if (hp) q.car([200, 400], -1, 110, 150); else q.hair([200, 400], -1, 125, 150, 14, 24);
        q.bend([250, 450], q.s());
        q.car([200, 420], 1, 120, 160, 60, 100); q.bend([280, 460], -1); q.bend([280, 460], -1); q.chic([280, 470], 1);
        // (a kink between the chicane and the start straight: the pit lane leaves the road 400 m
        // before the line, and must not leave it inside the chicane)
        q.fast([170, 320], 1);
      },
      infield(q, W) {
        if (q.b(0)) { q.hair(MAIN3, 1, 125, 150, 14, 24); q.bend([260, 450], q.s()); q.med(W.second, 1, 60, 100, 35, 60); }
        else { q.sq(MAIN3, 1, 85, 115); q.bend([260, 450], q.s()); q.car(W.second, 1, 105, 140, 35, 60); }
        q.bend([240, 420], q.s());
        q.fing([120, 260], 1, 2, 360, 540); q.car([140, 300], 1, 110, 160); q.ess([120, 260], -1, 2); q.fast([220, 400], q.s()); q.med([200, 400], 1, 70, 105);
      },
      spoon(q, W) {
        const hp = q.b(0);
        q.chic(MAIN3, 1); q.bend([280, 460], -1); q.bend([280, 460], -1); q.car([200, 420], 1, 120, 160, 60, 100); q.bend([250, 450], q.s());
        if (hp) q.car([200, 400], -1, 110, 150); else q.hair([200, 400], -1, 125, 150, 14, 24);
        q.med([150, 320], -1, 50, 85); q.car([150, 320], 1, 150, 188); q.med([220, 430], 1, 60, 100, 60, 110);
        q.fast([280, 470], q.s()); q.ess([180, 380], q.s(), 3); q.bend([200, 380], -1);
        if (hp) q.hair([200, 380], 1, 146, 164, 14, 24); else q.med([200, 380], 1, 90, 130, 20, 35);
      },
      // (the Red Bull Ring: nine or ten corners round a hillside, no fold in the middle)
      ring(q, W) {
        q.sq(MAIN3, 1, 90, 115, 18, 30); q.bend(W.second, -1); q.hair(W.second, 1, 125, 150, 14, 24); q.med(W.second, 1, 85, 115, 25, 45);
        q.car([180, 380], -1, 100, 140, 50, 80); q.med([100, 240], -1, 40, 70, 35, 60); q.fast([200, 400], 1);
        q.med([200, 400], 1, 75, 105, 30, 50); q.med([120, 260], 1, 75, 105, 30, 48);
      },
    },
    park: {
      island(q, W) {
        q.chic(MAIN3, -1); q.bend(W.second, 1); q.chic(W.second, 1);
        if (q.b(0)) q.hair(W.second, 1, 142, 162, 14, 24); else q.car(W.second, 1, 140, 175, 35, 60);
        q.fast(W.second, q.s()); if (q.b(1)) q.chic(W.second, q.s()); else q.ess(W.second, q.s(), 2, 1);
        q.sq(W.second, 1); q.med([150, 320], 1, 60, 95, 60, 110);
      },
      royal(q, W) {
        if (q.b(0)) q.chic(MAIN3, 1); else { q.sq(MAIN3, 1, 70, 100); q.med([40, 90], -1, 35, 60, 30, 60); }
        q.bend([300, 600], 1, 45, 80);
        if (q.b(1)) q.chic([250, 500], -1); else q.fast([250, 500], -1);
        if (q.b(2)) { q.med([300, 600], 1, 55, 80, 55, 90); q.med([150, 280], 1, 55, 80, 55, 90); } else q.car([300, 600], 1, 110, 150, 60, 100);
        q.bend(W.second, -1);
        if (q.b(3)) q.ess(W.second, -1, 3, 1); else q.chic(W.second, -1);
        if (q.b(4)) q.car(W.second, 1, 150, 185, 70, 110); else { q.med(W.second, 1, 75, 100, 40, 70); q.med([120, 260], 1, 75, 100, 50, 90); }
      },
      lake(q, W) {
        q.sq(MAIN3, 1); q.med([60, 150], -1, 40, 70); q.sq([200, 420], 1); q.bend(W.second, 1); q.fast(W.second, -1); q.chic(W.second, 1); q.bend(W.second, 1);
        q.sq([300, 600], 1); q.sq([200, 420], 1); q.med([150, 320], -1, 40, 70); q.fast([300, 600], 1);
      },
      // (Albert Park: a rounded loop with a waist, round a lake; no straight over 760 m)
      lakeside(q, W) {
        q.sq(MAIN3, 1, 75, 100); q.fast([50, 120], -1); q.sq([280, 480], 1, 75, 100); q.med([60, 140], -1, 45, 70, 30, 60);
        q.car([150, 320], 1, 60, 110, 90, 160); q.sq([200, 380], 1, 70, 100); q.bend(W.second, 1, 30, 60);
        if (q.b(0)) q.chic(W.second, -1); else q.ess(W.second, -1, 2, 1);
        q.sq([150, 320], 1, 75, 100); q.med([150, 300], 1, 55, 80, 35, 60); q.sq([150, 300], -1, 75, 100); q.sq([60, 140], 1, 75, 100);
      },
    },
    classic: {
      airfield(q, W) {
        if (q.b(0)) q.med(MAIN3, 1, 70, 100, 55, 85); else q.sq(MAIN3, 1, 75, 105, 16, 30);
        q.sq([120, 260], -1, 70, 100); q.car([100, 220], 1, 130, 170, 45, 70); q.med([200, 400], 1, 30, 55, 16, 30); q.med([120, 260], 1, 90, 110, 18, 30);
        q.u([80, 180], -1); q.med([120, 260], -1, 30, 55, 16, 30); q.med(W.second, -1, 80, 110, 45, 70); q.u([60, 150], 1); q.fast([150, 300], 1);
        q.med([250, 430], 1, 70, 90, 90, 110); q.ess([100, 220], -1, 3 + q.b(1), q.b(2));
      },
      dunes(q, W) {
        q.u(MAIN3, 1); q.med([150, 320], -1, 50, 80, 25, 60); q.u([120, 260], -1); q.fast([150, 320], 1); q.med([200, 400], 1, 80, 105, 45, 75); q.med([150, 320], 1, 80, 100, 20, 32);
        q.med([150, 320], -1, 90, 110, 22, 38); q.car([150, 300], 1, 110, 150, 45, 60); q.chic(W.second, 1); q.car([200, 400], 1, 100, 140, 70, 100);
      },
      catalunya(q, W) {
        if (q.b(0)) q.med(MAIN3, 1, 70, 90, 50, 70); else q.sq(MAIN3, 1, 75, 100, 20, 32);
        q.med([30, 70], -1, 40, 60, 50, 80); q.car([60, 160], 1, 150, 185, 75, 105); q.fast([200, 380], -1); q.med([150, 300], 1, 50, 80, 45, 60);
        q.med([150, 300], -1, 60, 95, 45, 70); q.med(W.second, 1, 60, 90, 90, 110); q.sq([200, 400], -1, 70, 100, 16, 28);
        if (q.b(1)) q.u([120, 260], 1); else q.car([120, 260], 1, 150, 180, 80, 110);
        q.fast([150, 300], q.s()); q.med([150, 300], 1, 70, 100, 40, 70);
      },
    },
  };
  // (Barcelona is a long band, its fold on one side only; Albert Park is a loop round a lake;
  // the Red Bull Ring a plain ring; a marina circuit a strip of straights side by side)
  RECIPES3.classic.catalunya.gate = { fold: 1.1, solid: 0.8, near: 0.05, aspect: [1.9, 3.6] };
  RECIPES3.park.lakeside.gate = { fold: 1.04, solid: 0.8, near: 0, aspect: [1.7, 2.8] };
  RECIPES3.park.lakeside.main = [640, 760];
  RECIPES3.mountain.ring.gate = { fold: 1.05, solid: 0.9, near: 0, aspect: [1.3, 3.2] };
  RECIPES3.modern.marina.gate = { fold: 1.3, solid: 0.74, near: 0.16, aspect: [2.1, 3.2] };
  function walkLayout3(r, style, st) {
    const W = WALK3[style], D2R = Math.PI / 180, R = (a, b) => a + (b - a) * r();
    const names = Object.keys(RECIPES3[style]);
    const dir = r() < W.cw ? 1 : -1;   // (on the map y points down, so a positive turn is clockwise)
    // (the recipe from the draw's low bits: its top bits lean to one side on seeds a step apart)
    const h0 = R(0, 2 * Math.PI), pick = Math.floor(r() * 4096) % names.length, coins = Math.floor(r() * 4096), open = r();
    for (let tries = 0; tries < 2700; tries++) {
      // the lap's corners in order: clear straight before it (and its limits), turn in degrees
      // (positive the way the lap goes round), radius
      const ks = [], name = names[(pick + Math.floor(tries / 900)) % names.length], RC = RECIPES3[style][name], mainR = RC.main || W.main;
      const K = (lead, a, rad, o) => {
        let k;
        // (the main straight keeps the length drawn for it, within 4 percent, so the closing
        // solve cannot push every lap's to one end of the range)
        if (lead === MAIN3) { const l = R(mainR[0], mainR[1]); k = { l, lmin: l * 0.96, lmax: l * 1.04, main: true }; }
        else k = { l: R(lead[0], lead[1]), lmin: lead[0] * 0.4, lmax: lead === W.second ? lead[1] : Math.min(lead[1] * 2.2, W.rest) };
        k.a = a; k.rad = rad;
        if (o) Object.assign(k, o);
        ks.push(k);
      };
      const q = {
        s: () => (r() < 0.5 ? -1 : 1), n: m => Math.floor(r() * m), b: i => (coins >> i) & 1,
        // a tight hairpin; a slow square corner; a medium corner; a flat out kink; a bend in a run
        hair: (lead, s, lo = 142, hi = 162, r0 = 12, r1 = 20) => K(lead, s * R(lo, hi), R(r0, r1), { fixA: 1 }),
        sq: (lead, s, lo = 78, hi = 112, r0 = W.sq[0], r1 = W.sq[1]) => K(lead, s * R(lo, hi), R(r0, r1)),
        med: (lead, s, lo = 55, hi = 110, r0 = 35, r1 = 100) => K(lead, s * R(lo, hi), R(r0, r1)),
        fast: (lead, s) => K(lead, s * R(22, 44), R(110, 190)),
        bend: (lead, s, lo = 10, hi = 28) => K(lead, s * R(lo, hi), R(260, 440)),
        // a long corner held at one radius; a U turn whose legs run side by side; a long corner
        // that tightens or opens; one that goes on round for two thirds of a circle and more,
        // tightening, with a slow corner the other way straight after it (Shanghai's first four)
        car: (lead, s, lo = 115, hi = 185, r0 = 45, r1 = 90) => K(lead, s * R(lo, hi), R(r0, r1), { fixA: 1 }),
        u: (lead, s) => K(lead, s * R(168, 186), R(38, 54), { fixA: 1 }),
        u2: (lead, s) => K(lead, s * R(166, 184), R(41, 47), { fixA: 1 }),
        multi: (lead, s) => { const a = R(55, 85), b = a * R(0.45, 0.7), t = r() < 0.7; K(lead, s * R(165, 250), t ? a : b, { fixA: 1, rad2: t ? b : a }); },
        snail: (lead, s) => { K(lead, s * R(235, 285), R(105, 140), { fixA: 1, rad2: R(30, 38), sig: 'snail' }); K([20, 50], -s * R(80, 120), R(20, 30), { lmin: 20, lmax: 60, fixA: 1 }); },
        // esses (fast ones swing less at a wider radius); a chicane, of two parts or of three;
        // a winding infield
        ess: (lead, s, m, fst) => { for (let j = 0; j < m; j++) { K(j ? [45, 100] : lead, s * (fst ? R(40, 65) : R(48, 78)), fst ? R(80, 130) : R(50, 105), m > 2 && !j ? { sig: 'esses' } : null); s = -s; } },
        chic: (lead, s) => {
          const C = W.chic, a = R(C[0], C[1]);
          if (r() < C[2]) { K(lead, s * R(60, 75), R(13, 20), { sig: 'three part chicane' }); K([20, 40], -s * R(80, 95), R(13, 20), { lmin: 20, lmax: 45 }); K([20, 40], s * R(40, 52), R(13, 20), { lmin: 20, lmax: 45 }); }
          else { K(lead, s * a, R(13, 22), { sig: 'chicane' }); K([25, 48], -s * a * R(0.9, 1.1), R(13, 22), { lmin: 20, lmax: 55 }); }
        },
        tech: (lead, s, m, r0 = 16, r1 = 42) => { for (let j = 0; j < m; j++) { K(j ? [70, 180] : lead, s * R(50, 115), R(r0, r1)); if (r() < 0.7) s = -s; } },
        // a finger toward the inside of the lap (s = 1) or out of it: in, a U turn, back out
        fing: (lead, s, wide, d0 = 180, d1 = 400) => {
          const d = R(d0, d1);
          K(lead, s * R(68, 100), R(25, 55));
          // (its end a U turn, a hairpin or, wide, a loop of 190 to 220 degrees the legs close in from)
          if (wide === 2) K([d * 0.8, d], -s * R(190, 220), R(52, 78), { fixA: 1, lmax: d * 1.2 });
          else if (wide || r() < 0.5) K([d * 0.8, d], -s * R(168, 186), R(38, 54), { fixA: 1 });
          else K([d * 0.8, d], -s * R(142, 160), R(12, 20), { fixA: 1 });
          K([d * 0.6, d * 0.95], s * R(55, 95), R(28, 70), wide === 2 ? { lmax: d * 1.1 } : null);
        },
        // how a modern lap's main straight ends: the needle of Yas Marina's hairpin one time in
        // four; else Sakhir's first three corners, a U turn wide enough for the straight out of
        // it to run beside the one into it (Shanghai's last) or one medium corner (Lusail's first)
        open: W => {
          if (open < 0.25) { q.hair(MAIN3, 1, 140, 158, 18, 30); q.med(W.second, -1, 45, 75, 30, 60); }
          else if (open < 0.55) { q.sq(MAIN3, 1, 95, 120, 16, 24); K([40, 80], -R(40, 60), R(35, 60), { lmin: 30, lmax: 110 }); K([60, 100], R(30, 50), R(45, 80), { lmin: 40, lmax: 140 }); q.fast(W.second, -1); }
          else if (open < 0.7) { q.u2(MAIN3, 1); q.med(W.second, -1, 45, 75, 30, 60); }
          else { q.med(MAIN3, 1, 80, 110, 45, 70); q.fast(W.second, q.s()); }
        },
      };
      RC(q, W);
      // Real corners come in groups with short runs between them, not one at the end of every
      // straight: a run of 260 m or more (the main and second straights apart) is as often as
      // not broken by an S bend, the way a real lap fills its middle length straights. Its
      // kind is drawn for each run: a tight S, a faster one, or a single kink
      {
        const all = ks.splice(0), S3 = W.s;
        for (const k of all) {
          if (k.main || k.l < 260 || k.lmax > W.rest || r() > S3[0]) { ks.push(k); continue; }
          let x = r(), kd = S3[1];
          for (let j = 1; j < S3.length; j++) { kd = S3[j]; if (x < kd[0]) break; x -= kd[0]; }
          const a = R(kd[1], kd[2]), rad = R(kd[3], kd[4]), s = r() < 0.5 ? -1 : 1, l1 = k.l * R(0.3, 0.6);
          ks.push({ l: l1, lmin: 30, lmax: k.lmax, a: s * a, rad });
          if (!kd[5]) ks.push({ l: R(35, 80), lmin: 25, lmax: 110, a: -s * a * R(0.9, 1.1), rad });
          k.l -= l1; k.lmin = Math.min(k.lmin, 40);
          ks.push(k);
        }
      }
      // A road is seldom dead straight for long. Most runs of 200 m or more but the main
      // straight get a bend of 8 to 22 degrees part way along it, two times in three bulging
      // outward (the way a road goes round a lake or a hill); its radius is set once the walk
      // has closed, so that its arc fills most of the run however long that came out
      {
        const all = ks.splice(0);
        for (const k of all) {
          if (k.main || k.l < 200 || r() > W.bow[2]) { ks.push(k); continue; }
          const f = R(0.4, 0.6), a = R(8, 22) * (r() < 0.67 ? 1 : -1);
          ks.push({ l: k.l * f, lmin: Math.max(45, k.lmin * f), lmax: Math.max(70, k.lmax * f), a, rad: W.bow[0], bow: 1 });
          k.l *= 1 - f; k.lmin = Math.max(45, k.lmin * (1 - f)); k.lmax = Math.max(70, k.lmax * (1 - f));
          ks.push(k);
        }
      }
      // the turns add up to one full turn round, the difference taken from every corner but the
      // long ones in proportion
      let S = 0, wsum = 0;
      for (const k of ks) { S += k.a; if (!k.fixA) wsum += Math.abs(k.a); }
      const need = 360 - S;
      if (Math.abs(need) > 0.5 * wsum) continue;
      for (const k of ks) if (!k.fixA) k.a += need * Math.abs(k.a) / wsum;
      // the vertices: a corner of more than 78 degrees is two or more, their arcs meeting
      const cs = [];
      for (const k of ks) {
        const m = Math.max(1, Math.ceil(Math.abs(k.a) / 78));
        for (let j = 0; j < m; j++) {
          const rad = k.rad2 && m > 1 ? k.rad + (k.rad2 - k.rad) * j / (m - 1) : k.rad, th = dir * k.a / m * D2R;
          // (a run's bend takes no room until its radius is known)
          const t = k.bow ? 0 : rad * Math.tan(Math.abs(th) / 2);
          cs.push(j ? { th, rad, t, link: true } : { th, rad, t, l: k.l, lmin: k.lmin, lmax: k.lmax, main: k.main, bow: k.bow });
        }
      }
      const n = cs.length, ux = [], uy = [], len = [], lo = [], hi = [], fixed = [];
      let h = h0;
      for (let i = 0; i < n; i++) {
        const c = cs[i], T = cs[(i - 1 + n) % n].t + c.t;
        ux.push(Math.cos(h)); uy.push(Math.sin(h)); h += c.th;
        if (c.link) { len.push(T * 1.022 + 1); lo.push(0); hi.push(0); fixed.push(true); }
        else { len.push(c.l + T); lo.push(Math.max(c.lmin, 25) + T); hi.push(c.lmax + T); fixed.push(false); }
      }
      // close the walk at a length drawn for it: the least weighted change of the straights that
      // brings it home and to that length (longer straights give more), each kept within its
      // limits (one that reaches a limit is held there and the rest solved again)
      const want = R(W.len[0], W.len[1]);
      let okc = false;
      for (let it = 0; it < 24; it++) {
        let ex = 0, ey = 0, el = -want;
        for (let i = 0; i < n; i++) { ex += len[i] * ux[i]; ey += len[i] * uy[i]; el += len[i]; }
        if (Math.hypot(ex, ey) < 0.5 && Math.abs(el) < 40) { okc = true; break; }
        let a = 0, b = 0, c = 0, d = 0, f = 0, g = 0;
        for (let i = 0; i < n; i++) if (!fixed[i]) { const w = len[i]; a += w * ux[i] * ux[i]; b += w * ux[i] * uy[i]; c += w * ux[i]; d += w * uy[i] * uy[i]; f += w * uy[i]; g += w; }
        // (the three by three system [a b c; b d f; c f g] by its cofactors)
        const A = d * g - f * f, B = c * f - b * g, C = b * f - c * d, det = a * A + b * B + c * C;
        if (Math.abs(det) < 1e-3) break;
        const lx = (A * ex + B * ey + C * el) / det, ly = (B * ex + (a * g - c * c) * ey + (b * c - a * f) * el) / det, ll = (C * ex + (b * c - a * f) * ey + (a * d - b * b) * el) / det;
        for (let i = 0; i < n; i++) if (!fixed[i]) {
          len[i] -= len[i] * (ux[i] * lx + uy[i] * ly + ll);
          if (len[i] < lo[i]) { len[i] = lo[i]; fixed[i] = true; } else if (len[i] > hi[i]) { len[i] = hi[i]; fixed[i] = true; }
        }
      }
      if (!okc) continue;
      let L = 0;
      for (let i = 0; i < n; i++) L += len[i];
      if (L < W.len[0] || L > W.len[1]) continue;
      // the curve of each long run, now its length is known: an arc over three quarters of the
      // shorter of its two halves, at a radius inside the style's range where that fits
      for (let i = 0; i < n; i++) {
        const c = cs[i];
        if (!c.bow) continue;
        const room = Math.min(len[i] - cs[(i - 1 + n) % n].t, len[(i + 1) % n] - cs[(i + 1) % n].t), tn = Math.tan(Math.abs(c.th) / 2);
        c.rad = Math.max(Math.min(0.76 * room / tn, W.bow[1]), Math.min(W.bow[0], (room - 8) / tn));
        c.t = c.rad * tn;
      }
      // the main straight is the longest by a clear margin (a run whose bend is wide enough to
      // count as straight is measured whole)
      let second = 0, run = 0;
      for (let i = 1; i < n; i++) {
        const p = cs[i - 1];
        run = p.bow && p.rad >= 480 ? run + len[i] : len[i] - p.t;
        if (!(cs[i].bow && cs[i].rad >= 480)) second = Math.max(second, run - cs[i].t);
      }
      if (second > (len[0] - cs[n - 1].t - cs[0].t) * (W.dom || 0.85)) continue;
      const v = [];
      let x = 0, y = 0;
      for (let i = 0; i < n; i++) { x += len[i] * ux[i]; y += len[i] * uy[i]; v.push([x, y, cs[i].rad]); }
      if (segsCross(v)) continue;
      const sh = lapShape(v, cs, ux, uy, st.sep + 3), G = RC.gate || W;
      if (!sh || sh.fold < G.fold || sh.solid > G.solid || sh.near < G.near || sh.aspect < G.aspect[0] || sh.aspect > G.aspect[1]) continue;
      // what marks the lap: its recipe, then its set pieces
      const feat = [name];
      for (const k of ks) if (k.sig && !feat.includes(k.sig)) feat.push(k.sig);
      for (const k of ks) { if (k.rad2) feat.push('tightening corner'); else if (k.fixA && k.rad > 30 && Math.abs(k.a) > 165) feat.push('u turn'); else if (k.fixA && k.rad > 30) feat.push('long corner'); }
      const rd = p => Math.round(p * 10) / 10;
      return { v: v.map(p => [rd(p[0]), rd(p[1]), rd(p[2])]), pitSides: [1, -1], features: feat, shape: sh, tries: tries + 1 };
    }
    return { fail: 'no closed walk' };
  }
  // ---------- layout version 4 (ids ending -4) ----------
  // Version 3 is frozen as it was (circuits saved with -3 ids must rebuild bit for bit), so the
  // fourth layout is its own copy of the walk, tuned against the real circuits by measurement
  // (E:/f1/env/layoutloop: 200 laps a style against the 24 real centrelines of the 2026 season).
  const WALK4 = {
    mountain: { len: [4300, 5800], main: [660, 950], second: [320, 480], rest: 430, cw: 0.66, fold: 1.27, solid: 0.72, near: 0.1, aspect: [1.15, 3.4], s: [0.45, [0.45, 20, 40, 160, 300, 1], [0.45, 65, 95, 28, 48], [0.1, 60, 95, 16, 24]], bow: [300, 600, 0.55], chic: [55, 80, 0], sq: [10, 17], fast: [30, 50, 100, 170], bendR: [380, 650] },
    park: { len: [4200, 5500], main: [780, 1150], second: [330, 560], rest: 480, dom: 0.95, cw: 0.8, fold: 1.06, solid: 0.88, near: 0.02, aspect: [1.5, 3.6], s: [0.7, [0.35, 55, 85, 14, 24], [0.65, 50, 80, 35, 70]], bow: [280, 470, 0.65], bowA: [12, 30], chic: [55, 85, 0.33], sq: [16, 40], fast: [25, 45, 85, 140] },
    modern: { len: [5430, 5680], main: [1000, 1200], second: [420, 600], rest: 320, cw: 0.5, fold: 1.33, solid: 0.65, near: 0.16, aspect: [1.4, 3.4], s: [0.5, [0.4, 70, 100, 14, 24], [0.3, 60, 90, 40, 70], [0.3, 40, 70, 40, 80, 0, 1]], bow: [330, 560, 0.75], chic: [42, 68, 0], sq: [11, 22], fast: [28, 48, 85, 140] },
    classic: { len: [4400, 5900], main: [680, 1150], second: [400, 620], rest: 430, cw: 0.8, fold: 1.22, solid: 0.78, near: 0.08, aspect: [1.0, 3.6], s: [0.45, [1, 45, 80, 14, 30]], bow: [300, 520, 0.6], chic: [42, 68, 0], sq: [14, 30], fast: [25, 45, 85, 140] },
  };
  const MAIN4 = [0, 0];
  // ---------- layout version 6: a circuit's character ----------
  // Real circuits differ from one another far more than one style's laps did. Measured over the
  // 40 real centrelines (tools/data/f1_layout.json) against 40 laps a style of the fifth layout
  // (E:/f1/env/variation/genvar.js): the real calendar runs 3.3 to 7.0 km (ours 4.4 to 5.6, a
  // modern lap always 5.3 to 5.5), its longest straight 375 m at the tenth shortest to 1105 m at the
  // tenth longest (ours never past about 830, a modern one always about 580). What spreads them is
  // character: power circuits (Monza, Baku, Jeddah, Mexico City, Spa) are long laps of few corners
  // and very long straights; technical ones (Hungaroring, Monaco, Zandvoort, Singapore) are short
  // laps of short straights and many slow corners; flowing ones (Suzuka, Silverstone, COTA's first
  // sector) run on fast sweeping corners. From the sixth layout each lap draws one, which scales its
  // style's walk: the main and second straights, the longest the other runs may stretch to, the
  // lap's length, and how often a long run is broken by a bend.
  const CHARS6 = {
    // weights per style: power, technical, flowing, balanced (as the fifth layout)
    w: { park: [0.22, 0.26, 0.28, 0.24], mountain: [0.16, 0.3, 0.3, 0.24], modern: [0.3, 0.3, 0.14, 0.26], classic: [0.22, 0.26, 0.28, 0.24] },
    names: ['power', 'technical', 'flowing', 'balanced'],
    power: { main: 1.28, second: 1.35, rest: 1.4, len: [1.06, 1.2], sK: 0.5, bowK: 0.6 },
    technical: { main: 0.74, second: 0.74, rest: 0.72, len: [0.76, 0.88], sK: 1.3, bowK: 1 },
    flowing: { main: 1, second: 1, rest: 1.1, len: [1.0, 1.08], sK: 0.8, bowK: 1.2, fastR: 1.25 },
    balanced: null,
  };
  function pickChar6(r, style) {
    const w = CHARS6.w[style] || CHARS6.w.park;
    let x = r() * w.reduce((a, b) => a + b, 0), k = 0;
    while (k < w.length - 1 && x >= w[k]) { x -= w[k]; k++; }
    return CHARS6.names[k];
  }
  // a style's walk scaled to a character (a copy; the style's own table is never changed)
  function charWalk(W, name, lenF) {
    const C = CHARS6[name];
    if (!C) return W;
    const sc = (a, f) => [a[0] * f, a[1] * f];
    const o = Object.assign({}, W, { main: sc(W.main, C.main), second: sc(W.second, C.second), rest: W.rest * C.rest, len: sc(W.len, lenF) });
    o.s = [Math.min(0.95, W.s[0] * C.sK)].concat(W.s.slice(1));
    o.bow = [W.bow[0], W.bow[1], Math.min(0.95, W.bow[2] * C.bowK)];
    if (C.fastR) { const F = W.fast || [22, 44, 110, 190]; o.fast = [F[0], F[1], F[2] * C.fastR, F[3] * C.fastR]; }
    return o;
  }
  // (q: the sections; a sign of 1 turns the way the lap goes round, -1 against it; W: the style.
  // q.b(i) is a coin tossed once for the candidate, so a recipe's alternative sections hold
  // while it is walked and two seeds of one recipe are not the same skeleton)
  const RECIPES4 = {
    modern: {
      wedge(q, W) {
        q.open(W); q.tech([100, 220], 1, 3, 13, 22); q.fing([150, 300], q.s()); q.fast([180, 380], -1); q.ess([60, 140], 1, 2);
        q.car([150, 330], 1, 120, 175, 80, 120); q.med([200, 420], 1); q.sq([180, 400], 1);
      },
      // (Shanghai: the main straight runs into a corner that goes on round and tightens)
      snail(q, W) {
        q.snail(MAIN4, 1); if (q.b(1)) q.med(W.second, -1, 60, 95, 18, 40); else q.fast(W.second, -1);
        q.tech([100, 220], 1, 2, 13, 22); q.car([150, 330], 1, 110, 150, 80, 120); q.fast([180, 380], -1); q.ess([60, 140], 1, 2);
        q.fing([150, 300], q.s()); q.med([200, 420], 1); q.sq([180, 400], 1);
      },
      stadium(q, W) {
        q.open(W); q.u([150, 300], 1); q.u([200, 360], -1); q.fast([150, 300], q.s()); q.ess([60, 140], q.s(), 2);
        q.car([200, 380], 1, 120, 170, 80, 120); q.tech([120, 260], 1, 3, 16, 26); q.med([200, 420], 1, 40, 65);
      },
      // (Yas Marina, Miami: a long strip, its straights side by side)
      marina(q, W) {
        if (q.b(2)) q.hair(MAIN4, 1, 148, 162, 18, 30); else q.u2(MAIN4, 1);
        q.chic(W.second, -1); q.u([60, 150], -1); q.fast(W.second, 1); q.car([150, 330], 1, 150, 185, 80, 120);
        q.tech([150, 330], q.s(), 3, 16, 26); q.ess([120, 260], q.s(), 2); q.sq([200, 380], 1); q.med([200, 380], 1, 60, 100);
      },
    },
    mountain: {
      valley(q, W) {
        // (the hairpin stands against the main straight on one lap in two, else inside the lap)
        const hp = q.b(0);
        if (hp) q.hair(MAIN4, 1, 150, 166, 14, 24); else q.med(MAIN4, 1, 90, 130, 15, 26);
        q.bend([200, 380], -1); q.ess([180, 380], q.s(), 3); q.fast([280, 470], q.s()); q.med([220, 430], 1, 60, 100, 60, 110);
        q.car([150, 320], 1, 150, 188); q.sq([150, 320], -1, 75, 110);
        if (hp) q.car([200, 400], -1, 110, 150); else q.hair([200, 400], -1, 148, 165, 14, 22);
        q.bend([250, 450], q.s());
        q.car([200, 420], 1, 120, 160, 60, 100); q.bend([280, 460], -1); q.bend([280, 460], -1); q.chic([280, 470], 1);
        // (a kink between the chicane and the start straight: the pit lane leaves the road 400 m
        // before the line, and must not leave it inside the chicane)
        q.fast([170, 320], 1);
      },
      infield(q, W) {
        if (q.b(0)) { q.hair(MAIN4, 1, 148, 165, 14, 24); q.bend([260, 450], q.s()); q.med(W.second, 1, 60, 100, 35, 60); }
        else { q.sq(MAIN4, 1, 85, 115); q.bend([260, 450], q.s()); q.car(W.second, 1, 105, 140, 35, 60); }
        q.bend([240, 420], q.s());
        q.fing([120, 260], 1, 2, 360, 540); q.car([140, 300], 1, 110, 160); q.ess([120, 260], -1, 2); q.fast([220, 400], q.s()); q.med([200, 400], 1, 70, 105);
      },
      spoon(q, W) {
        const hp = q.b(0);
        q.chic(MAIN4, 1); q.bend([280, 460], -1); q.bend([280, 460], -1); q.car([200, 420], 1, 120, 160, 60, 100); q.bend([250, 450], q.s());
        if (hp) q.car([200, 400], -1, 110, 150); else q.hair([200, 400], -1, 148, 165, 14, 22);
        q.sq([150, 320], -1, 75, 110); q.car([150, 320], 1, 150, 188); q.med([220, 430], 1, 60, 100, 60, 110);
        q.fast([280, 470], q.s()); q.ess([180, 380], q.s(), 3); q.bend([200, 380], -1);
        if (hp) q.hair([200, 380], 1, 146, 164, 14, 24); else q.med([200, 380], 1, 90, 130, 20, 35);
      },
      // (the Red Bull Ring: nine or ten corners round a hillside, no fold in the middle)
      ring(q, W) {
        q.sq(MAIN4, 1, 90, 115, 14, 24); q.bend(W.second, -1); q.hair(W.second, 1, 150, 165, 14, 24); q.med(W.second, 1, 85, 115, 18, 34);
        q.car([180, 380], -1, 100, 140, 50, 80); q.med([100, 240], -1, 40, 70, 35, 60); q.fast([200, 400], 1);
        q.med([200, 400], 1, 75, 105, 20, 40); q.med([120, 260], 1, 75, 105, 22, 44);
      },
    },
    park: {
      island(q, W) {
        q.chic(MAIN4, -1); q.bend(W.second, 1); q.chic(W.second, 1);
        q.hair(W.second, 1, 150, 168, 14, 24);
        q.fast(W.second, q.s()); if (q.b(1)) q.chic(W.second, q.s()); else q.ess(W.second, q.s(), 2, 1);
        q.sq(W.second, 1); q.med([150, 320], 1, 60, 95, 60, 110);
      },
      royal(q, W) {
        // (from the fifth layout the square corner's opposite partner comes a run later, not as a
        // second chicane corner straight after it)
        if (q.b(0)) q.chic(MAIN4, 1); else { q.sq(MAIN4, 1, 70, 100); q.med(q.lv >= 5 ? [140, 260] : [40, 90], -1, 35, 60, 30, 60); }
        q.bend([300, 600], 1, 45, 80);
        if (q.b(1)) q.chic([250, 500], -1); else q.fast([250, 500], -1);
        if (q.b(2)) { q.med([300, 600], 1, 55, 80, 55, 90); q.med([150, 280], 1, 55, 80, 55, 90); } else q.car([300, 600], 1, 110, 150, 60, 100);
        q.bend(W.second, -1);
        if (q.b(3)) q.ess(W.second, -1, 3, 1); else q.chic(W.second, -1);
        if (q.b(4)) q.car(W.second, 1, 150, 185, 70, 110); else { q.med(W.second, 1, 75, 100, 40, 70); q.med([120, 260], 1, 75, 100, 50, 90); }
      },
      lake(q, W) {
        q.sq(MAIN4, 1); q.med([60, 150], -1, 40, 70); q.sq([200, 420], 1); q.bend(W.second, 1); q.fast(W.second, -1); q.chic(W.second, 1); q.bend(W.second, 1);
        q.fing([120, 260], 1); q.sq([200, 420], 1); q.med([150, 320], -1, 40, 70); q.fast([300, 600], 1);
      },
      // (Albert Park: a rounded loop with a waist, round a lake; no straight over 760 m)
      lakeside(q, W) {
        q.sq(MAIN4, 1, 75, 100); q.fast([50, 120], -1); q.sq([280, 480], 1, 75, 100); q.med([60, 140], -1, 45, 70, 30, 60);
        q.car([150, 320], 1, 60, 110, 90, 160); q.sq([200, 380], 1, 70, 100); q.bend(W.second, 1, 30, 60);
        if (q.b(0)) q.chic(W.second, -1); else q.ess(W.second, -1, 2, 1);
        q.sq([150, 320], 1, 75, 100); q.med([150, 300], 1, 55, 80, 35, 60); q.sq([150, 300], -1, 75, 100); q.sq([60, 140], 1, 75, 100);
      },
    },
    classic: {
      airfield(q, W) {
        if (q.b(0)) q.med(MAIN4, 1, 70, 100, 55, 85); else q.sq(MAIN4, 1, 75, 105, 16, 30);
        q.sq([120, 260], -1, 70, 100); q.car([100, 220], 1, 130, 170, 45, 70); q.med([200, 400], 1, 30, 55, 16, 30); q.med([120, 260], 1, 90, 110, 18, 30);
        q.u([80, 180], -1); q.med([120, 260], -1, 30, 55, 16, 30); q.med(W.second, -1, 80, 110, 45, 70); q.u([60, 150], 1); q.fast([150, 300], 1);
        q.med([250, 430], 1, 70, 90, 90, 110); q.ess([100, 220], -1, 3 + q.b(1), q.b(2));
      },
      dunes(q, W) {
        q.u(MAIN4, 1); q.med([150, 320], -1, 50, 80, 25, 60); q.u([120, 260], -1); q.fast([150, 320], 1); q.med([200, 400], 1, 80, 105, 45, 75); q.med([150, 320], 1, 80, 100, 20, 32);
        q.med([150, 320], -1, 90, 110, 22, 38); q.car([150, 300], 1, 110, 150, 45, 60); q.chic(W.second, 1); q.car([200, 400], 1, 100, 140, 70, 100);
      },
      catalunya(q, W) {
        if (q.b(0)) q.med(MAIN4, 1, 70, 90, 50, 70); else q.sq(MAIN4, 1, 75, 100, 20, 32);
        q.med([30, 70], -1, 40, 60, 50, 80); q.car([60, 160], 1, 150, 185, 75, 105); q.fast([200, 380], -1); q.med([150, 300], 1, 50, 80, 45, 60);
        q.med([150, 300], -1, 60, 95, 45, 70); q.med(W.second, 1, 60, 90, 90, 110); q.sq([200, 400], -1, 70, 100, 16, 28);
        if (q.b(1)) q.u([120, 260], 1); else q.car([120, 260], 1, 150, 180, 80, 110);
        q.fast([150, 300], q.s()); q.med([150, 300], 1, 70, 100, 40, 70);
      },
    },
  };
  // (Barcelona is a long band, its fold on one side only; Albert Park is a loop round a lake;
  // the Red Bull Ring a plain ring; a marina circuit a strip of straights side by side)
  RECIPES4.classic.catalunya.gate = { fold: 1.18, solid: 0.8, near: 0.05, aspect: [1.9, 3.6] };
  RECIPES4.classic.airfield.gate = { fold: 1.32, solid: 0.78, near: 0.08, aspect: [1.0, 3.6] };
  RECIPES4.park.lakeside.gate = { fold: 1.04, solid: 0.8, near: 0, aspect: [1.7, 2.8] };
  RECIPES4.park.lakeside.main = [640, 760];
  RECIPES4.mountain.ring.gate = { fold: 1.05, solid: 0.9, near: 0, aspect: [1.3, 3.2] };
  // (layout 4: the ring's runs curve round the hillside, so its sides are not ruler lines)
  RECIPES4.mountain.ring.walk = { bow: [220, 380, 0.9], bendR: [220, 380] };
  RECIPES4.mountain.ring.weight = 1;
  RECIPES4.modern.marina.gate = { fold: 1.3, solid: 0.74, near: 0.16, aspect: [2.1, 3.2] };
  // (the classic layouts are parkland circuits too: Silverstone, Zandvoort and Barcelona sit in
  // farmland and dunes; in version 4 the park style walks them with their own parameters)
  for (const k of ['airfield', 'dunes', 'catalunya']) { const f = RECIPES4.classic[k], g = (q, W) => f(q, W); g.walk = WALK4.classic; if (f.gate) g.gate = f.gate; RECIPES4.park[k] = g; }
  function walkLayout4(r, style, st, lv = 4) {
    const D2R = Math.PI / 180, R = (a, b) => a + (b - a) * r();
    // (from the sixth layout the lap's character first, and the share of its style's length it runs)
    const ch = lv >= 6 ? pickChar6(r, style) : null, chC = ch && CHARS6[ch], lenF = chC ? R(chC.len[0], chC.len[1]) : 1;
    const W0 = WALK4[style];
    // (a recipe with a weight is drawn that many times as often as one without: the plain ring
    // of the Red Bull Ring is one mountain lap in seven, not one in four)
    const names = Object.keys(RECIPES4[style]).flatMap(k => Array(RECIPES4[style][k].weight || 2).fill(k));
    const dir = r() < W0.cw ? 1 : -1;   // (on the map y points down, so a positive turn is clockwise)
    // (the recipe from the draw's low bits: its top bits lean to one side on seeds a step apart)
    const h0 = R(0, 2 * Math.PI), pick = Math.floor(r() * 4096) % names.length, coins = Math.floor(r() * 4096), open = r();
    for (let tries = 0; tries < 2700; tries++) {
      // the lap's corners in order: clear straight before it (and its limits), turn in degrees
      // (positive the way the lap goes round), radius
      const ks = [], name = names[(pick + Math.floor(tries / 900)) % names.length], RC = RECIPES4[style][name];
      const W = ch ? charWalk(RC.walk ? Object.assign({}, W0, RC.walk) : W0, ch, lenF) : RC.walk ? Object.assign({}, W0, RC.walk) : W0;
      const mainR = RC.main ? (chC ? [RC.main[0] * chC.main, RC.main[1] * chC.main] : RC.main) : W.main;
      const K = (lead, a, rad, o) => {
        let k;
        // (the main straight keeps the length drawn for it, within 4 percent, so the closing
        // solve cannot push every lap's to one end of the range)
        // (from the eighth layout no main straight runs past 1.2 km: Monza's, Sakhir's and Shanghai's
        // back straight are the longest dead straight runs on the calendar, 1.1 to 1.2 km)
        if (lead === MAIN4) { let l = R(mainR[0], mainR[1]); if (lv >= 8) l = Math.min(l, R(1080, 1200)); k = { l, lmin: l * 0.96, lmax: l * 1.04, main: true }; }
        else k = { l: R(lead[0], lead[1]), lmin: lead[0] * 0.4, lmax: lead === W.second ? lead[1] : Math.min(lead[1] * 2.2, W.rest) };
        k.a = a; k.rad = rad;
        if (o) Object.assign(k, o);
        ks.push(k);
      };
      // (eighth layout: esses and technical runs packed closer, 28 to 65 m and 40 to 140 m between
      // their corners, as real ones are; one needle hairpin and one U turn a lap at most, as the judge of the seventh
      // layout's maps found and the calendar bears out; later ones open out)
      const one8 = { needle: 0, u: 0 }, late = kind => lv >= 8 && one8[kind]++ >= 1;
      const q = { lv,
        s: () => (r() < 0.5 ? -1 : 1), n: m => Math.floor(r() * m), b: i => (coins >> i) & 1,
        // a tight hairpin; a slow square corner; a medium corner; a flat out kink; a bend in a run
        hair: (lead, s, lo = 150, hi = 168, r0 = 12, r1 = 20) => (lo >= 135 && late('needle')) ? K(lead, s * R(115, 135), R(16, 28), { fixA: 1 }) : K(lead, s * R(lo, hi), R(r0, r1), { fixA: 1 }),
        sq: (lead, s, lo = 82, hi = 118, r0 = W.sq[0], r1 = W.sq[1]) => K(lead, s * R(lo, hi), R(r0, r1)),
        med: (lead, s, lo = 65, hi = 115, r0 = 35, r1 = 100) => K(lead, s * R(lo, hi), R(r0, r1)),
        fast: (lead, s) => { const F = W.fast || [22, 44, 110, 190]; K(lead, s * R(F[0], F[1]), R(F[2], F[3])); },
        bend: (lead, s, lo = 10, hi = 28) => K(lead, s * R(lo, hi), R(W.bendR ? W.bendR[0] : 260, W.bendR ? W.bendR[1] : 440)),
        // a long corner held at one radius; a U turn whose legs run side by side; a long corner
        // that tightens or opens; one that goes on round for two thirds of a circle and more,
        // tightening, with a slow corner the other way straight after it (Shanghai's first four)
        car: (lead, s, lo = 115, hi = 185, r0 = 45, r1 = 90) => { const a = R(lo, hi); K(lead, s * (a > 160 && late('u') ? R(125, 155) : a), R(r0, r1), { fixA: 1 }); },
        u: (lead, s) => late('u') ? K(lead, s * R(125, 150), R(40, 58), { fixA: 1 }) : K(lead, s * R(168, 186), R(38, 54), { fixA: 1 }),
        u2: (lead, s) => late('u') ? K(lead, s * R(125, 150), R(40, 58), { fixA: 1 }) : K(lead, s * R(166, 184), R(41, 47), { fixA: 1 }),
        multi: (lead, s) => { const a = R(55, 85), b = a * R(0.45, 0.7), t = r() < 0.7; K(lead, s * R(165, 250), t ? a : b, { fixA: 1, rad2: t ? b : a }); },
        snail: (lead, s) => { K(lead, s * R(235, 285), R(105, 140), { fixA: 1, rad2: R(30, 38), sig: 'snail' }); K([20, 50], -s * R(80, 120), R(20, 30), { lmin: 20, lmax: 60, fixA: 1 }); },
        // esses (fast ones swing less at a wider radius); a chicane, of two parts or of three;
        // a winding infield
        ess: (lead, s, m, fst) => { for (let j = 0; j < m; j++) { K(j ? (lv >= 8 ? [28, 65] : [45, 100]) : lead, s * (fst ? R(40, 65) : R(48, 78)), fst ? R(80, 130) : R(50, 105), m > 2 && !j ? { sig: 'esses' } : null); s = -s; } },
        chic: (lead, s) => {
          // (from the fifth layout a chicane at the end of a long straight, Monza's first two
          // corners, is kept one time in four and is otherwise a pair of fast esses, which turn
          // the lap the same net nothing: it had come on a third of the park and mountain laps)
          if (lv >= 5 && (lead === MAIN4 || lead === W.second || lead[1] >= 300) && r() > 0.25) { q.ess(lead, s, 2, true); return; }
          const C = W.chic, a = R(C[0], C[1]);
          if (r() < C[2]) { K(lead, s * R(60, 75), R(13, 20), { sig: 'three part chicane' }); K([20, 40], -s * R(80, 95), R(13, 20), { lmin: 20, lmax: 45 }); K([20, 40], s * R(40, 52), R(13, 20), { lmin: 20, lmax: 45 }); }
          else { K(lead, s * a, R(13, 22), { sig: 'chicane' }); K([25, 48], -s * a * R(0.9, 1.1), R(13, 22), { lmin: 20, lmax: 55 }); }
        },
        tech: (lead, s, m, r0 = 16, r1 = 42) => { for (let j = 0; j < m; j++) { K(j ? (lv >= 8 ? [40, 140] : [70, 180]) : lead, s * R(65, 125), R(r0, r1)); if (r() < 0.5) s = -s; } },
        // a finger toward the inside of the lap (s = 1) or out of it: in, a U turn, back out
        fing: (lead, s, wide, d0 = 180, d1 = 400) => {
          const d = R(d0, d1);
          K(lead, s * R(68, 100), R(25, 55));
          // (its end a U turn, a hairpin or, wide, a loop of 190 to 220 degrees the legs close in from)
          if (wide === 2) K([d * 0.8, d], -s * R(190, 220), R(52, 78), { fixA: 1, lmax: d * 1.2 });
          else if (wide || r() < 0.5) { if (late('u')) K([d * 0.8, d], -s * R(140, 158), R(38, 54), { fixA: 1 }); else K([d * 0.8, d], -s * R(168, 186), R(38, 54), { fixA: 1 }); }
          else { if (late('needle')) K([d * 0.8, d], -s * R(120, 138), R(16, 26), { fixA: 1 }); else K([d * 0.8, d], -s * R(142, 160), R(12, 20), { fixA: 1 }); }
          K([d * 0.6, d * 0.95], s * R(55, 95), R(28, 70), wide === 2 ? { lmax: d * 1.1 } : null);
        },
        // how a modern lap's main straight ends: the needle of Yas Marina's hairpin one time in
        // four; else Sakhir's first three corners, a U turn wide enough for the straight out of
        // it to run beside the one into it (Shanghai's last) or one medium corner (Lusail's first)
        open: W => {
          if (open < 0.25) { q.hair(MAIN4, 1, 140, 158, 18, 30); q.med(W.second, -1, 60, 95, 18, 40); }
          else if (open < 0.55) { q.sq(MAIN4, 1, 95, 120, 16, 24); K([40, 80], -R(40, 60), R(35, 60), { lmin: 30, lmax: 110 }); K([60, 100], R(30, 50), R(45, 80), { lmin: 40, lmax: 140 }); q.fast(W.second, -1); }
          else if (open < 0.7) { q.u2(MAIN4, 1); q.med(W.second, -1, 60, 95, 18, 40); }
          else { q.med(MAIN4, 1, 80, 110, 45, 70); q.fast(W.second, q.s()); }
        },
      };
      RC(q, W);
      // Real corners come in groups with short runs between them, not one at the end of every
      // straight: a run of 260 m or more (the main and second straights apart) is as often as
      // not broken by an S bend, the way a real lap fills its middle length straights. Its
      // kind is drawn for each run: a tight S, a faster one, or a single kink
      {
        const all = ks.splice(0), S3 = W.s;
        for (const k of all) {
          if (k.main || k.l < 260 || k.lmax > W.rest || r() > S3[0]) { ks.push(k); continue; }
          let x = r(), kd = S3[1];
          for (let j = 1; j < S3.length; j++) { kd = S3[j]; if (x < kd[0]) break; x -= kd[0]; }
          const a = R(kd[1], kd[2]), rad = R(kd[3], kd[4]), s = r() < 0.5 ? -1 : 1, l1 = k.l * R(0.3, 0.6);
          ks.push({ l: l1, lmin: 30, lmax: k.lmax, a: s * a, rad });
          // (a kind with a seventh entry turns the same way twice: a corner in two bites)
          // (eighth layout: the two bends 22 to 50 m apart, held under 70, as a real S is)
          if (!kd[5]) ks.push(lv >= 8 ? { l: R(22, 50), lmin: 20, lmax: 70, a: (kd[6] ? s : -s) * a * R(0.9, 1.1), rad } : { l: R(35, 80), lmin: 25, lmax: 110, a: (kd[6] ? s : -s) * a * R(0.9, 1.1), rad });
          k.l -= l1; k.lmin = Math.min(k.lmin, 40);
          ks.push(k);
        }
      }
      // A road is seldom dead straight for long. Most runs of 200 m or more but the main
      // straight get a bend of 8 to 22 degrees part way along it, two times in three bulging
      // outward (the way a road goes round a lake or a hill); its radius is set once the walk
      // has closed, so that its arc fills most of the run however long that came out
      {
        const all = ks.splice(0);
        for (const k of all) {
          if (k.main || k.l < 200 || r() > W.bow[2]) { ks.push(k); continue; }
          const f = R(0.4, 0.6), a = R(W.bowA ? W.bowA[0] : 8, W.bowA ? W.bowA[1] : 22) * (r() < 0.67 ? 1 : -1);
          ks.push({ l: k.l * f, lmin: Math.max(45, k.lmin * f), lmax: Math.max(70, k.lmax * f), a, rad: W.bow[0], bow: 1 });
          k.l *= 1 - f; k.lmin = Math.max(45, k.lmin * (1 - f)); k.lmax = Math.max(70, k.lmax * (1 - f));
          ks.push(k);
        }
      }
      // the turns add up to one full turn round, the difference taken from every corner but the
      // long ones in proportion
      let S = 0, wsum = 0;
      for (const k of ks) { S += k.a; if (!k.fixA) wsum += Math.abs(k.a); }
      const need = 360 - S;
      if (Math.abs(need) > 0.5 * wsum) continue;
      for (const k of ks) if (!k.fixA) k.a += need * Math.abs(k.a) / wsum;
      // the vertices: a corner of more than 78 degrees is two or more, their arcs meeting
      const cs = [];
      for (const k of ks) {
        const m = Math.max(1, Math.ceil(Math.abs(k.a) / 78));
        for (let j = 0; j < m; j++) {
          const rad = k.rad2 && m > 1 ? k.rad + (k.rad2 - k.rad) * j / (m - 1) : k.rad, th = dir * k.a / m * D2R;
          // (a run's bend takes no room until its radius is known)
          const t = k.bow ? 0 : rad * Math.tan(Math.abs(th) / 2);
          cs.push(j ? { th, rad, t, link: true } : { th, rad, t, l: k.l, lmin: k.lmin, lmax: k.lmax, main: k.main, bow: k.bow });
        }
      }
      // (a walk of more than 30 corner vertices builds into more corners than the style allows:
      // measured, every one of them over 32 fails the corner count after the costly build)
      if (cs.reduce((a, c) => a + (!c.bow && c.rad < 200 ? 1 : 0), 0) > 30) continue;
      const n = cs.length, ux = [], uy = [], len = [], lo = [], hi = [], fixed = [];
      let h = h0;
      for (let i = 0; i < n; i++) {
        const c = cs[i], T = cs[(i - 1 + n) % n].t + c.t;
        ux.push(Math.cos(h)); uy.push(Math.sin(h)); h += c.th;
        if (c.link) { len.push(T * 1.022 + 1); lo.push(0); hi.push(0); fixed.push(true); }
        else { len.push(c.l + T); lo.push(Math.max(c.lmin, 25) + T); hi.push(c.lmax + T); fixed.push(false); }
      }
      // close the walk at a length drawn for it: the least weighted change of the straights that
      // brings it home and to that length (longer straights give more), each kept within its
      // limits (one that reaches a limit is held there and the rest solved again)
      const want = R(W.len[0], W.len[1]);
      let okc = false;
      for (let it = 0; it < 24; it++) {
        let ex = 0, ey = 0, el = -want;
        for (let i = 0; i < n; i++) { ex += len[i] * ux[i]; ey += len[i] * uy[i]; el += len[i]; }
        if (Math.hypot(ex, ey) < 0.5 && Math.abs(el) < 40) { okc = true; break; }
        let a = 0, b = 0, c = 0, d = 0, f = 0, g = 0;
        for (let i = 0; i < n; i++) if (!fixed[i]) { const w = len[i]; a += w * ux[i] * ux[i]; b += w * ux[i] * uy[i]; c += w * ux[i]; d += w * uy[i] * uy[i]; f += w * uy[i]; g += w; }
        // (the three by three system [a b c; b d f; c f g] by its cofactors)
        const A = d * g - f * f, B = c * f - b * g, C = b * f - c * d, det = a * A + b * B + c * C;
        if (Math.abs(det) < 1e-3) break;
        const lx = (A * ex + B * ey + C * el) / det, ly = (B * ex + (a * g - c * c) * ey + (b * c - a * f) * el) / det, ll = (C * ex + (b * c - a * f) * ey + (a * d - b * b) * el) / det;
        for (let i = 0; i < n; i++) if (!fixed[i]) {
          len[i] -= len[i] * (ux[i] * lx + uy[i] * ly + ll);
          if (len[i] < lo[i]) { len[i] = lo[i]; fixed[i] = true; } else if (len[i] > hi[i]) { len[i] = hi[i]; fixed[i] = true; }
        }
      }
      if (!okc) continue;
      let L = 0;
      for (let i = 0; i < n; i++) L += len[i];
      if (L < W.len[0] || L > W.len[1]) continue;
      // the curve of each long run, now its length is known: an arc over three quarters of the
      // shorter of its two halves, at a radius inside the style's range where that fits
      for (let i = 0; i < n; i++) {
        const c = cs[i];
        if (!c.bow) continue;
        const room = Math.min(len[i] - cs[(i - 1 + n) % n].t, len[(i + 1) % n] - cs[(i + 1) % n].t), tn = Math.tan(Math.abs(c.th) / 2);
        c.rad = Math.max(Math.min(0.76 * room / tn, W.bow[1]), Math.min(W.bow[0], (room - 8) / tn));
        c.t = c.rad * tn;
      }
      // the main straight is the longest by a clear margin (a run whose bend is wide enough to
      // count as straight is measured whole)
      let second = 0, run = 0;
      for (let i = 1; i < n; i++) {
        const p = cs[i - 1];
        run = p.bow && p.rad >= 480 ? run + len[i] : len[i] - p.t;
        if (!(cs[i].bow && cs[i].rad >= 480)) second = Math.max(second, run - cs[i].t);
      }
      if (second > (len[0] - cs[n - 1].t - cs[0].t) * (W.dom || 0.85)) continue;
      const v = [];
      let x = 0, y = 0;
      for (let i = 0; i < n; i++) { x += len[i] * ux[i]; y += len[i] * uy[i]; v.push([x, y, cs[i].rad]); }
      if (segsCross(v)) continue;
      const sh = lapShape(v, cs, ux, uy, st.sep + 3), G = RC.gate || W;
      if (!sh || sh.fold < G.fold || sh.solid > G.solid || sh.near < G.near || sh.aspect < G.aspect[0] || sh.aspect > G.aspect[1]) continue;
      // what marks the lap: its recipe, then its set pieces
      const feat = [name];
      for (const k of ks) if (k.sig && !feat.includes(k.sig)) feat.push(k.sig);
      for (const k of ks) { if (k.rad2) feat.push('tightening corner'); else if (k.fixA && k.rad > 30 && Math.abs(k.a) > 165) feat.push('u turn'); else if (k.fixA && k.rad > 30) feat.push('long corner'); }
      const rd = p => Math.round(p * 10) / 10;
      return { v: v.map(p => [rd(p[0]), rd(p[1]), rd(p[2])]), pitSides: [1, -1], features: feat, shape: sh, tries: tries + 1, character: ch };
    }
    return { fail: 'no closed walk' };
  }
  // The lap a vertex list will be built into (straights and the arcs between them), sampled about
  // every 20 m, and its shape: null when two parts of it more than 300 m apart along the lap
  // come within `sep`; otherwise its length over the perimeter of its convex hull (fold), its
  // area over the hull's (solid), the share of it with another part of the lap (more than 400 m
  // away along it) within 150 m (near) and the aspect of the smallest box round it.
  function lapShape(v, cs, ux, uy, sep) {
    const n = v.length, px = [], py = [], ps = [];
    let s = 0;
    const put = (x, y) => { const m = px.length; if (m) s += Math.hypot(x - px[m - 1], y - py[m - 1]); px.push(x); py.push(y); ps.push(s); };
    for (let i = 0; i < n; i++) {
      const p = v[(i - 1 + n) % n], c = cs[i], tp = cs[(i - 1 + n) % n].t;
      const ax = p[0] + ux[i] * tp, ay = p[1] + uy[i] * tp, bx = v[i][0] - ux[i] * c.t, by = v[i][1] - uy[i] * c.t;
      const d = Math.hypot(bx - ax, by - ay), m = Math.max(1, Math.round(d / 20));
      for (let k = 0; k < m; k++) put(ax + (bx - ax) * k / m, ay + (by - ay) * k / m);
      const sg = Math.sign(c.th) || 1, hh = Math.atan2(uy[i], ux[i]), cx = bx - Math.sin(hh) * c.rad * sg, cy = by + Math.cos(hh) * c.rad * sg;
      const ma = Math.max(1, Math.round(Math.abs(c.th) * c.rad / 20));
      for (let k = 0; k < ma; k++) { const a = hh + c.th * k / ma; put(cx + Math.sin(a) * c.rad * sg, cy - Math.cos(a) * c.rad * sg); }
    }
    const m = px.length, L = s + Math.hypot(px[0] - px[m - 1], py[0] - py[m - 1]);
    // clearance, and the share of the lap that runs beside another part of it
    const s2 = sep * sep, beside = new Uint8Array(m);
    for (let i = 0; i < m; i++) for (let j = i + 1; j < m; j++) {
      let al = ps[j] - ps[i]; al = Math.min(al, L - al);
      if (al < 300) continue;
      const dx = px[i] - px[j], dy = py[i] - py[j], d2 = dx * dx + dy * dy;
      if (d2 < s2) return null;
      if (d2 < 22500 && al > 400) beside[i] = beside[j] = 1;
    }
    let near = 0, area = 0;
    for (let i = 0; i < m; i++) { near += beside[i]; const j = (i + 1) % m; area += px[i] * py[j] - px[j] * py[i]; }
    // the convex hull (monotone chain)
    const id = Array.from({ length: m }, (_, k) => k).sort((a, b) => px[a] - px[b] || py[a] - py[b]), hull = [];
    const cr = (o, a, b) => (px[a] - px[o]) * (py[b] - py[o]) - (py[a] - py[o]) * (px[b] - px[o]);
    for (let pass = 0; pass < 2; pass++) {
      const base = hull.length;
      for (let k = 0; k < m; k++) {
        const p = id[pass ? m - 1 - k : k];
        while (hull.length >= base + 2 && cr(hull[hull.length - 2], hull[hull.length - 1], p) <= 0) hull.pop();
        hull.push(p);
      }
      hull.pop();
    }
    let hp = 0, ha = 0, box = Infinity, aspect = 1;
    const hn = hull.length;
    for (let k = 0; k < hn; k++) {
      const a = hull[k], b = hull[(k + 1) % hn], ex = px[b] - px[a], ey = py[b] - py[a], el = Math.hypot(ex, ey) || 1;
      hp += el; ha += px[a] * py[b] - px[b] * py[a];
      // the box with a side along this edge of the hull
      let u0 = Infinity, u1 = -Infinity, w0 = Infinity, w1 = -Infinity;
      for (const p of hull) { const u = (px[p] * ex + py[p] * ey) / el, w = (py[p] * ex - px[p] * ey) / el; u0 = Math.min(u0, u); u1 = Math.max(u1, u); w0 = Math.min(w0, w); w1 = Math.max(w1, w); }
      const A = (u1 - u0) * (w1 - w0);
      if (A < box) { box = A; aspect = Math.max(u1 - u0, w1 - w0) / Math.max(1, Math.min(u1 - u0, w1 - w0)); }
    }
    return { L, fold: L / hp, solid: Math.abs(area) / Math.abs(ha), near: near / m, aspect };
  }
  function openLayout(r, style, st, lv) {
    if (lv >= 4) return walkLayout4(r, style, st, lv);
    if (lv >= 3) return walkLayout3(r, style, st);
    if (lv >= 2) return walkLayout(r, style, st);
    const TG = F1.TrackGen;
    const vs = TG._layout(r, { len: st.len, clear: st.sep, street: false });
    let v = TG._radii(r, vs, { street: false });
    let best = 0, bl = 0;
    for (let k = 0; k < v.length; k++) {
      const a = v[k], b = v[(k + 1) % v.length], l = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (l > bl) { bl = l; best = k; }
    }
    v = v.slice(best + 1).concat(v.slice(0, best + 1));
    return { v, pitSides: [1, -1], features: [] };
  }

  // ---------- city circuits ----------
  // A harbour town laid out the way Monaco's real streets are (measured on its OpenStreetMap map
  // and terrain): a deep harbour basin with a flat valley district behind its side quay, a steep
  // amphitheatre hillside above its head and along the open coast, and a rocky headland across
  // its mouth. Its streets, as there:
  //   the quay roads round the basin and the coast road beyond it, through a tunnel where a
  //   promontory juts into the sea;
  //   a boulevard a block behind the side quay, and a grid of small blocks on the valley floor;
  //   on the hillside, terrace roads that hold to the contours (three quarters of the real
  //   town's road length runs within 30 degrees of them), stacked every 7 to 11 m of height,
  //   tied together by diagonal streets at 8 to 15 % and by switchbacks, meeting at T-junctions
  //   and sharp forks about equally;
  //   every hill road traced over the ground at its grade, the way real ones are engineered.
  // The lap uses the town's main streets: the start straight on the boulevard, a square corner at
  // the basin's head into a street that climbs the hillside diagonally at a steady grade, along
  // the top past a square, down a chain of streets with a sharp corner and a hairpin, onto the
  // coast road and through the tunnel, a chicane, the head quay and the side quay (the pool
  // section) and a U-turn round the end of the boulevard's block. Laid out with the coast along x
  // (the basin's side quay at x = 0, its head quay at y = 0, the hill inland at +y), then mirrored
  // half the time so the lap runs either way round.
  const pseg = (x, y, a, b) => { const vx = b[0] - a[0], vy = b[1] - a[1], l2 = vx * vx + vy * vy || 1, t = U.clamp(((x - a[0]) * vx + (y - a[1]) * vy) / l2, 0, 1); return Math.hypot(x - a[0] - vx * t, y - a[1] - vy * t); };
  // the steepest a street climbs over any 40 m of it
  // the site: the coastline, distance inland and the ground, on a 5 m raster
  function cityTerrain(r, lv) {
    const L = (a, b) => a + (b - a) * r(), s = 1 + Math.floor(r() * 1e6);
    const D = L(500, 600), Wb = L(330, 470), th = L(0.25, 0.6), Wr = L(180, 520), Hr = r() < 0.6 ? L(120, 320) : 0, hTilt = L(-0.45, 0.45);   // a rocky headland across the basin's mouth, or open sea
    // the side quay leans off square to the head quay, as real basins' quays do
    const sx = Math.tan(L(8, 22) * Math.PI / 180);
    const pr = { x: Wb + L(10, 60), w: L(80, 120), d: L(40, 60) };
    // (version 3, ids ending -3: the town stands on a coastal plain a few blocks deep before the
    // hill begins, as Baku, Jeddah and Miami do, so its avenues and cross streets can be level)
    const flat = lv >= 3 ? L(260, 380) : L(30, 55), slope = L(0.17, 0.27), xv = -L(260, 420), vs = L(0.06, 0.1), rockH = L(48, 62);
    // ravines down the hillside to the sea, 20 to 60 m deep: the contours, and the roads on
    // them, bend deep into them and out round the spurs between
    const rav = [];
    for (let k = 0, n = 2 + Math.floor(r() * 3); k < 40 && rav.length < n; k++) { const x = L(-800, 1600); if (rav.every(q => Math.abs(q.x - x) > 320)) rav.push({ x, d: L(20, 60), w: L(50, 125), k: L(-0.3, 0.3), m: L(10, 35), l: L(120, 220) }); }
    // (and gullies between them, 6 to 18 m deep)
    for (let k = 0, n = 4 + Math.floor(r() * 5); k < 80 && rav.length < n + 4; k++) { const x = L(-900, 1700); if (rav.every(q => Math.abs(q.x - x) > 130)) rav.push({ x, d: L(6, 18), w: L(22, 45), k: L(-0.4, 0.4), m: L(8, 25), l: L(80, 160) }); }
    const soft = z => 40 * Math.log1p(Math.exp(U.clamp(z / 40, -30, 30)));
    // the open coast beyond the basin, and the promontory on it
    // (round the promontory the coast swings further inland: the coast road's long bend, through
    // the tunnel)
    const th2 = L(0.25, 0.6), bend = x => th2 * 90 * Math.log1p(Math.exp(U.clamp((x - pr.x) / 90, -30, 30)));
    // (the head quay bows out into the basin or back from it; the open coast bends every few
    // hundred metres)
    const bow = L(28, 45) * (r() < 0.5 ? 1 : -1);
    const cl = x => th * soft(x - Wb) + bend(x) + bow * Math.sin(Math.PI * U.clamp(x / Wb, 0, 1)) + (30 * Math.sin(x / 115 + s) + 7 * Math.sin(x / 70 + 2 * s)) * U.smooth((x - Wb - 100) / 200);
    const prom = x => pr.d * Math.exp(-(((x - pr.x) / (pr.w / 2)) ** 4));
    // the headland's tip is rounded, its far shore and the coast beyond wander
    const tipX = y => Wr * (0.5 + 0.5 * Math.sqrt(Math.max(0, 1 - ((y + D + Hr / 2) / (Hr / 2)) ** 2)));
    const seaRaw0 = (x, y) => {
      // (the headland's frame is turned about its root on the side quay's foot)
      const hy = -D + (y + D) * Math.cos(hTilt) - x * Math.sin(hTilt);
      if (hy < -D - Hr + 25 * Math.sin(x / 260 + s) + 15 * Math.sin(x / 97 + 2 * s)) return true;
      if (x > sx * y && y < cl(x) - prom(x)) return hy > -D || x > tipX(hy);
      return false;
    };
    // natural shores wander; the basin's quays are built straight
    const seaRaw = (x, y) => {
      // (the coast road's seawall too: the open coast keeps its line)
      const dq = Math.min(pseg(x, y, [-sx * D, -D], [0, 0]), pseg(x, y, [0, 0], [Wb, 0]), x > 0 ? Math.abs(y - cl(x)) : Infinity);
      const a = 48 * U.clamp((dq - 40) / 160, 0, 1);
      return seaRaw0(x + a * fbm(x / 230, y / 230, s + 5, 3) + a * 0.45 * fbm(x / 45, y / 45, s + 21, 2), y + a * fbm(x / 230, y / 230, s + 11, 3) + a * 0.45 * fbm(x / 45, y / 45, s + 23, 2));
    };
    const C = 5, X0 = -1100, X1 = 2000, Y0 = -1250, Y1 = 1150, nx = Math.round((X1 - X0) / C) + 1, ny = Math.round((Y1 - Y0) / C) + 1;
    const n = nx * ny, sea = new Uint8Array(n);
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) sea[j * nx + i] = seaRaw(X0 + i * C, Y0 + j * C) ? 1 : 0;
    // distance to the shore both ways (two-pass chamfer), signed: + inland, - out to sea
    const dist = (inside) => {
      const d = new Float32Array(n);
      for (let k = 0; k < n; k++) d[k] = inside(k) ? 1e9 : 0;
      const a = C, b = C * Math.SQRT2;
      for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
        const k = j * nx + i; if (!d[k]) continue;
        let v = d[k];
        if (i > 0) v = Math.min(v, d[k - 1] + a);
        if (j > 0) { v = Math.min(v, d[k - nx] + a); if (i > 0) v = Math.min(v, d[k - nx - 1] + b); if (i < nx - 1) v = Math.min(v, d[k - nx + 1] + b); }
        d[k] = v;
      }
      for (let j = ny - 1; j >= 0; j--) for (let i = nx - 1; i >= 0; i--) {
        const k = j * nx + i; if (!d[k]) continue;
        let v = d[k];
        if (i < nx - 1) v = Math.min(v, d[k + 1] + a);
        if (j < ny - 1) { v = Math.min(v, d[k + nx] + a); if (i < nx - 1) v = Math.min(v, d[k + nx + 1] + b); if (i > 0) v = Math.min(v, d[k + nx - 1] + b); }
        d[k] = v;
      }
      return d;
    };
    const dl = dist(k => !sea[k]), ds = dist(k => sea[k]);
    const u = new Float32Array(n);
    for (let k = 0; k < n; k++) u[k] = sea[k] ? -ds[k] + C / 2 : dl[k] - C / 2;
    // rounded off a little, as a real shore is
    const u2 = new Float32Array(n);
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
      let t = 0, w = 0;
      for (let b = -2; b <= 2; b++) for (let a = -2; a <= 2; a++) { const ii = U.clamp(i + a, 0, nx - 1), jj = U.clamp(j + b, 0, ny - 1); t += u[jj * nx + ii]; w++; }
      u2[j * nx + i] = t / w;
    }
    // a far smoother distance inland for the hillside (separable box blur, about 60 m): contours
    // that follow the coast's every bend at a fixed offset crease like folded paper
    const ub = new Float32Array(u2), tmp = new Float32Array(n), R = 12;
    for (let pass = 0; pass < 2; pass++) {
      for (let j = 0; j < ny; j++) { let acc = 0; for (let i = -R; i <= R; i++) acc += ub[j * nx + U.clamp(i, 0, nx - 1)]; for (let i = 0; i < nx; i++) { tmp[j * nx + i] = acc / (2 * R + 1); acc += ub[j * nx + U.clamp(i + R + 1, 0, nx - 1)] - ub[j * nx + U.clamp(i - R, 0, nx - 1)]; } }
      for (let i = 0; i < nx; i++) { let acc = 0; for (let j = -R; j <= R; j++) acc += tmp[U.clamp(j, 0, ny - 1) * nx + i]; for (let j = 0; j < ny; j++) { ub[j * nx + i] = acc / (2 * R + 1); acc += tmp[U.clamp(j + R + 1, 0, ny - 1) * nx + i] - tmp[U.clamp(j - R, 0, ny - 1) * nx + i]; } }
    }
    // the ground: valley floor, hillside, headland
    const h = new Float32Array(n);
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
      const k = j * nx + i, x = X0 + i * C, y = Y0 + j * C, uu = u2[k], us = Math.max(ub[k], 0) * U.smooth(uu / 60) + uu * (1 - U.smooth(uu / 60));
      if (uu < 0) { h[k] = Math.max(-14, uu * 0.08) - 1; continue; }
      // (the headland rises gently from the land behind it, in cliffs from the sea)
      const hy = -D + (y + D) * Math.cos(hTilt) - x * Math.sin(hTilt);
      const wr = Hr > 0 ? U.smooth((x + 200) / 230) * U.smooth((Wr + 20 - x) / 50) * U.smooth((-D + 10 - hy) / 40) * U.smooth((hy + D + Hr + 30) / 40) : 0;
      const wv = U.smooth((sx * y - x - 10) / 70) * U.smooth((140 - y) / 140) * U.smooth((y + D + Hr) / 60);
      const det = fbm(x / 420, y / 420, s, 2);
      const hill = 2 + 0.03 * Math.min(uu, flat) + slope * Math.max(0, us - flat) * (1 + 0.12 * det) + (170 + 90 * ridged(x / 520, y / 520, s + 9, 3)) * U.smooth((us - 900) / 800) + 6 * fbm(x / 130, y / 130, s + 13, 3) * U.smooth((us - flat) / 120);
      const valley = 2 + 0.012 * uu + vs * Math.max(0, xv - x) * (1 + 0.3 * det) + 1.5 * det;
      const rock = 2 + rockH * (0.8 + 0.2 * fbm(x / 140, y / 140, s + 3, 2)) * U.smooth((uu - 1) / 14) + 6 * fbm(x / 70, y / 70, s + 7, 2) * U.smooth(uu / 30);   // cliffs to the water, an uneven top
      let hh = wr * rock + (1 - wr) * (wv * valley + (1 - wv) * hill);
      for (const q of rav) hh -= q.d * Math.exp(-(((x - q.x - q.k * y - q.m * Math.sin(y / q.l + q.x)) / q.w) ** 2)) * U.smooth((uu - flat - 20) / 160) * (1 - wr);
      h[k] = Math.max(hh, 2 + 0.02 * uu);
    }
    const bil = (f, x, y) => {
      const fx = U.clamp((x - X0) / C, 0, nx - 1.001), fy = U.clamp((y - Y0) / C, 0, ny - 1.001), i = Math.floor(fx), j = Math.floor(fy), a = fx - i, b = fy - j, k = j * nx + i;
      return (f[k] * (1 - a) + f[k + 1] * a) * (1 - b) + (f[k + nx] * (1 - a) + f[k + nx + 1] * a) * b;
    };
    const H = (x, y) => bil(h, x, y), inland = (x, y) => bil(u2, x, y);
    const grad = (x, y) => [(H(x + 6, y) - H(x - 6, y)) / 12, (H(x, y + 6) - H(x, y - 6)) / 12];
    return { L, s, D, Wb, th, Wr, Hr, hTilt, sx, rav, pr, flat, slope, xv, rockH, cl, prom, H, inland, grad, X0, X1, Y0, Y1, C, u: u2, h, nx, ny };
  }
  const polyLen = pl => { let l = 0; for (let i = 1; i < pl.length; i++) l += Math.hypot(pl[i][0] - pl[i - 1][0], pl[i][1] - pl[i - 1][1]); return l; };
  // the polyline again with its points every step metres
  function resample(pl, step) {
    const out = [pl[0].slice()];
    let carry = 0;
    for (let i = 1; i < pl.length; i++) {
      const a = pl[i - 1], b = pl[i], l = Math.hypot(b[0] - a[0], b[1] - a[1]);
      let t = step - carry;
      for (; t <= l; t += step) out.push([a[0] + (b[0] - a[0]) * t / l, a[1] + (b[1] - a[1]) * t / l]);
      carry = l - (t - step);
    }
    const z = pl[pl.length - 1], q = out[out.length - 1];
    if (Math.hypot(z[0] - q[0], z[1] - q[1]) > step * 0.4) out.push(z.slice()); else out[out.length - 1] = z.slice();
    return out;
  }
  function citySite(r, town, xf) {
    const { T, S } = town, W = xf.toWorld, Lc = xf.toLocal;
    const mirror = pts => pts.map(W);
    // the breakwaters: one from the head quay's far corner out across the basin's mouth, one
    // from the headland's tip
    const L = T.L, pierW = L(18, 32);
    const pa = [T.Wb + 20, T.cl(T.Wb + 20) - 4], kind = r();
    let armA;
    if (kind < 0.3) { const pa1 = [pa[0] + L(-30, 10), pa[1] - T.D * L(0.45, 0.6)]; armA = [pa, pa1, [pa1[0] - L(60, 110), pa1[1] - L(20, 50)]]; }
    else if (kind < 0.55) armA = [pa, [pa[0] + L(-60, 40), pa[1] - T.D * L(0.5, 0.75)]];
    else { const a0 = L(-0.3, 0.2), bendA = L(0.5, 1.0), len = T.D * L(0.5, 0.8); armA = [pa]; for (let k = 1; k <= 4; k++) { const ang = -Math.PI / 2 + a0 - bendA * k / 4, q = armA[armA.length - 1]; armA.push([q[0] + Math.cos(ang) * len / 4, q[1] + Math.sin(ang) * len / 4]); } }
    let pb = T.Hr > 0 ? [T.Wr * 0.5, -T.D + (-T.Hr * 0.5 + T.Wr * 0.5 * Math.sin(T.hTilt)) / Math.cos(T.hTilt)] : [T.sx * -T.D + 6, -T.D - 4];
    { const a = L(15, 45) * Math.PI / 180; for (let k = 0; k < 200 && T.inland(pb[0], pb[1]) > 3; k++) pb = [pb[0] + Math.cos(a) * 4, pb[1] + Math.sin(a) * 4]; }
    const pbA = L(20, 50) * Math.PI / 180, pbL = L(90, 150), pb1 = [pb[0] + Math.cos(pbA) * pbL, pb[1] + Math.sin(pbA) * pbL];
    let piers = [armA];
    {
      // the second mole runs out to leave a narrow mouth at the first one's head
      const E = armA[armA.length - 1], dx = pb[0] - E[0], dy = pb[1] - E[1], dl = Math.hypot(dx, dy), mouth = L(60, 120);
      if (dl > mouth + 60 && dl < 700) piers = [armA, [pb, [E[0] + dx / dl * mouth, E[1] + dy / dl * mouth]]];
      else piers = [armA, [pb, pb1]];
    }
    // pontoons off the quays into the basin
    const pontoons = [];
    const fingers = [];
    const crossesP = (a, b) => pontoons.some(([c, d]) => segDist(a, b, c, d) < 25);
    for (let k = 0, n = 6 + Math.floor(r() * 6), t = 0; pontoons.length < n && t < 60; t++) {
      const onSide = r() < 0.5;
      let a, b;
      if (onSide) { const y = -T.D * L(0.12, 0.88), x = T.sx * y; a = [x + 1, y]; b = [x + L(60, 140), y + L(-10, 10)]; }
      else { const x = T.Wb * L(0.1, 0.9), yq = T.cl(x) - T.prom(x); a = [x, yq - 1]; b = [x + L(-10, 10), yq - L(70, 170)]; }
      if (crossesP(a, b) || T.inland(b[0], b[1]) > -8) continue;
      pontoons.push([a, b]);
      // berths either side every 12 to 16 m
      const l = Math.hypot(b[0] - a[0], b[1] - a[1]), ux = (b[0] - a[0]) / l, uy = (b[1] - a[1]) / l, fl = L(9, 14);
      for (let t = 18; t < l - 4; t += L(12, 16)) for (const sd of [-1, 1]) { const q = [a[0] + ux * t, a[1] + uy * t]; fingers.push([q, [q[0] - uy * sd * fl, q[1] + ux * sd * fl]]); }
    }
    const pierDist = (x, y) => { let best = Infinity; for (const pl of piers) for (let k = 0; k < pl.length - 1; k++) best = Math.min(best, pseg(x, y, pl[k], pl[k + 1])); return best; };
    const H = (x, y) => { const q = Lc(x, y); let h = T.H(q[0], q[1]); if (h < 2.6 && pierDist(q[0], q[1]) < pierW / 2) h = 2.6; return h; };
    const inland = (x, y) => { const q = Lc(x, y); return T.inland(q[0], q[1]); };
    const roads = S.roads.filter(rd => !rd.dead).map(rd => ({ pts: mirror(rd.pts), w: rd.w, kind: rd.kind, lap: !!rd.lap, cls: rd.cls }));
    return {
      H, inland, roads, piers: piers.map(mirror), pierW, pontoons: pontoons.map(mirror), fingers: fingers.map(mirror), plaza: W(town.plaza), townEdge: 900,
      rail: (town.rail || []).map(q => ({ pts: mirror(q.pts), tunnel: q.tunnel })),
      park: (x, y) => { const q = Lc(x, y); return fbm(q[0] / 230, q[1] / 230, T.s + 21, 2) < -0.42 && T.inland(q[0], q[1]) > 60; },
      sea: (x, y) => inland(x, y) < 0, xf,
      squares: (town.squares || []).map(q => { const w = W(q); return [w[0], w[1], q[2]]; }),
    };
  }
  // the route as corner vertices for the track builder: the polyline simplified (within 0.8 m),
  // each vertex given the radius the street turns at there, no wider than a street corner of
  // that angle is. Corners whose arcs would overlap (their tangent lengths adding up to more than
  // the straight between them) are one corner of the street, merged at the meeting point of the
  // straights either side; a hairpin's corners, too sharp to merge, and a chicane's, turning
  // opposite ways, are tightened to fit.
  function routeVertices(pts) {
    const keep = new Uint8Array(pts.length); keep[0] = keep[pts.length - 1] = 1;
    const dp = (a, b) => {
      let best = -1, bd = 0.8;
      const ax = pts[a][0], ay = pts[a][1], bx = pts[b][0], by = pts[b][1], l = Math.hypot(bx - ax, by - ay) || 1;
      for (let i = a + 1; i < b; i++) { const d = Math.abs((pts[i][0] - ax) * (by - ay) - (pts[i][1] - ay) * (bx - ax)) / l; if (d > bd) { bd = d; best = i; } }
      if (best > 0) { keep[best] = 1; dp(a, best); dp(best, b); }
    };
    // a closed loop is simplified as two halves, split at its point farthest from the start
    let far = 0, fd = -1;
    pts.forEach((p, i) => { const d = Math.hypot(p[0] - pts[0][0], p[1] - pts[0][1]); if (d > fd) { fd = d; far = i; } });
    keep[far] = 1; dp(0, far); dp(far, pts.length - 1);
    const v = pts.filter((_, i) => keep[i]).map(p => [p[0], p[1], 0, 0, 0]);
    if (Math.hypot(v[0][0] - v[v.length - 1][0], v[0][1] - v[v.length - 1][1]) < 1) v.pop();
    const n = () => v.length, at = k => v[(k + n()) % n()], len = (p, q) => Math.hypot(q[0] - p[0], q[1] - p[1]);
    const shape = k => {
      const a = at(k - 1), p = at(k), c = at(k + 1);
      const sturn = U.wrapAngle(Math.atan2(c[1] - p[1], c[0] - p[0]) - Math.atan2(p[1] - a[1], p[0] - a[0])), turn = Math.abs(sturn), t = turn * 180 / Math.PI;
      p[4] = Math.sign(sturn);
      const geo = Math.min(len(a, p), len(p, c)) / Math.max(turn, 1e-3);   // a smooth bend's own radius; its arcs then never overlap
      p[2] = Math.max(10, Math.min(t > 70 ? 15 : t > 35 ? 17 : t > 12 ? 60 : 250, geo)); p[3] = turn;
    };
    const tl = p => p[2] * Math.tan(Math.min(p[3], 3) / 2);
    for (let k = 0; k < n(); k++) shape(k);
    for (let pass = 0; pass < 400; pass++) {
      let worst = -1, wo = 0.6;
      for (let k = 0; k < n(); k++) { const o = tl(at(k)) + tl(at(k + 1)) - len(at(k), at(k + 1)); if (o > wo) { wo = o; worst = k; } }
      if (worst < 0) break;
      const k = worst, a = at(k - 1), p = at(k), q = at(k + 1), b = at(k + 2), l = len(p, q);
      // where the straights before and after meet
      const dx1 = p[0] - a[0], dy1 = p[1] - a[1], dx2 = q[0] - b[0], dy2 = q[1] - b[1], den = dx1 * dy2 - dy1 * dx2;
      const tt = Math.abs(den) > 1e-6 ? ((b[0] - a[0]) * dy2 - (b[1] - a[1]) * dx2) / den : NaN;
      const X = [a[0] + dx1 * tt, a[1] + dy1 * tt, 0, 0, 0];
      const merged = Math.abs(U.wrapAngle(Math.atan2(b[1] - q[1], b[0] - q[0]) - Math.atan2(p[1] - a[1], p[0] - a[0])));
      if (p[4] === q[4] && isFinite(tt) && tt > 0.2 && merged < 2.2 && len(X, p) < l * 2 + 20 && len(X, q) < l * 2 + 20) {
        v.splice((k + n()) % n(), 1, X);
        v.splice((k + 1 + n()) % n(), 1);
        const j = v.indexOf(X);
        shape(j - 1); shape(j); shape(j + 1);
      } else {
        // too sharp to merge (a hairpin), or turning opposite ways (a chicane): both corners
        // tightened until they fit
        const f = Math.max(0.5, (l - 0.2) / (tl(p) + tl(q)));
        p[2] = Math.max(8.5, p[2] * f); q[2] = Math.max(8.5, q[2] * f);
        if (tl(p) + tl(q) > l + 1.5) { v.splice(v.indexOf(p[3] < q[3] ? p : q), 1); for (let j = k - 1; j <= k + 1; j++) shape(j); }
      }
    }
    return v.map(p => [Math.round(p[0] * 10) / 10, Math.round(p[1] * 10) / 10, Math.round(p[2] * 10) / 10, p[3]]);
  }

  function segDist(p, q, s, t) {
    const d = (a, b, c) => { const vx = c[0] - b[0], vy = c[1] - b[1], l2 = vx * vx + vy * vy || 1, u = U.clamp(((a[0] - b[0]) * vx + (a[1] - b[1]) * vy) / l2, 0, 1); return Math.hypot(a[0] - b[0] - vx * u, a[1] - b[1] - vy * u); };
    const cross = (a, b, c) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
    if (Math.sign(cross(p, q, s)) !== Math.sign(cross(p, q, t)) && Math.sign(cross(s, t, p)) !== Math.sign(cross(s, t, q))) return 0;
    return Math.min(d(p, s, t), d(q, s, t), d(s, p, q), d(t, p, q));
  }

  // ---------- buildings (city) ----------
  // As on Monaco's map: the streets are walled with buildings, their long sides along the street
  // a pavement's width back from it, frontages 12 to 30 m, most four to twelve storeys, the odd
  // tower; a second row behind where the block is deep enough. None stands on a slope too steep
  // for its plinth, in the sea, in the square or within reach of the circuit or its pit lane.
  function distToTrack(tr, x, y, R) {
    let best = R;
    tr.hash.near(x, y, R, i => { const d = Math.hypot(x - tr.x[i], y - tr.y[i]); if (d < best) best = d; });
    return best;
  }
  function polyClear(tr, poly, need) {
    // corners, edge midpoints and the centre must all be clear of the track
    const pts = poly.slice();
    for (let k = 0; k < poly.length; k++) { const a = poly[k], b = poly[(k + 1) % poly.length]; for (const t of [0.25, 0.5, 0.75]) pts.push([U.lerp(a[0], b[0], t), U.lerp(a[1], b[1], t)]); }
    pts.push([poly.reduce((s, p) => s + p[0], 0) / poly.length, poly.reduce((s, p) => s + p[1], 0) / poly.length]);
    return pts.every(p => distToTrack(tr, p[0], p[1], need + 1) >= need);
  }
  function cityBuildings(r, tr, site) {
    const out = cityBlocks(r, tr, site), cell = 12, g = new Map();
    for (const rd of site.roads) {
      if (rd.kind === 'steps' || rd.kind === 'rail') continue;
      for (let k = 0; k < rd.pts.length - 1; k++) {
        const a = rd.pts[k], b = rd.pts[k + 1], l = Math.hypot(b[0] - a[0], b[1] - a[1]);
        for (let t = 0; t <= l; t += 2.5) { const x = a[0] + (b[0] - a[0]) * t / (l || 1), y = a[1] + (b[1] - a[1]) * t / (l || 1), c = Math.floor(x / cell) + ',' + Math.floor(y / cell); if (!g.has(c)) g.set(c, []); g.get(c).push([x, y, rd.w / 2 + 0.3]); }
      }
    }
    const inPoly = (pl, x, y) => { let c = false; for (let i = 0, j = pl.length - 1; i < pl.length; j = i++) if ((pl[i][1] > y) !== (pl[j][1] > y) && x < (pl[j][0] - pl[i][0]) * (y - pl[i][1]) / (pl[j][1] - pl[i][1]) + pl[i][0]) c = !c; return c; };
    const lapClear = pl => {
      for (let k = 0; k < pl.length; k++) {
        const a = pl[k], c = pl[(k + 1) % pl.length], l = Math.hypot(c[0] - a[0], c[1] - a[1]);
        for (let t = 0; t <= l; t += 3) {
          const x = a[0] + (c[0] - a[0]) * t / (l || 1), y = a[1] + (c[1] - a[1]) * t / (l || 1);
          let bi = -1, bd = 1e18;
          tr.hash.near(x, y, 30, i => { const q = (x - tr.x[i]) ** 2 + (y - tr.y[i]) ** 2; if (q < bd) { bd = q; bi = i; } });
          if (bi >= 0) { const dl = (x - tr.x[bi]) * tr.nx[bi] + (y - tr.y[bi]) * tr.ny[bi]; if (Math.abs(dl) < (tr.barrG || tr.barr)[dl > 0 ? 1 : 0][bi] + 1.6) return false; }
        }
      }
      return true;
    };
    return out.filter(b => {
      for (const pl of b.parts || [b.poly]) {
        if (!lapClear(pl)) return false;
        let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9;
        for (const p of pl) { x0 = Math.min(x0, p[0]); x1 = Math.max(x1, p[0]); y0 = Math.min(y0, p[1]); y1 = Math.max(y1, p[1]); }
        for (let i = Math.floor(x0 / cell) - 1; i <= Math.floor(x1 / cell) + 1; i++) for (let j = Math.floor(y0 / cell) - 1; j <= Math.floor(y1 / cell) + 1; j++) for (const q of g.get(i + ',' + j) || []) {
          if (q[0] < x0 - q[2] || q[0] > x1 + q[2] || q[1] < y0 - q[2] || q[1] > y1 + q[2]) continue;
          if (inPoly(pl, q[0], q[1])) return false;
        }
      }
      return true;
    });
  }
  function cityBlocks(r, tr, site) {
    const L = (a, b) => a + (b - a) * r();
    // the streets and the pit lane, as points with the half width to keep clear of
    const cell = 16, grid = new Map(), key = (x, y) => Math.floor(x / cell) + ',' + Math.floor(y / cell);
    const put = (x, y, hw) => { const k = key(x, y); if (!grid.has(k)) grid.set(k, []); grid.get(k).push([x, y, hw]); };
    for (const rd of site.roads) for (let k = 0; k < rd.pts.length - 1; k++) {
      const a = rd.pts[k], b = rd.pts[k + 1], l = Math.hypot(b[0] - a[0], b[1] - a[1]);
      for (let t = 0; t < l; t += 3) put(a[0] + (b[0] - a[0]) * t / l, a[1] + (b[1] - a[1]) * t / l, rd.w / 2);
    }
    for (let i = 0; i < tr.N; i += 2) {
      put(tr.x[i], tr.y[i], tr.hwA[i] + 2);
      if (!isNaN(tr.pit.off[i])) put(tr.x[i] + tr.nx[i] * tr.pit.off[i], tr.y[i] + tr.ny[i] * tr.pit.off[i], tr.pit.lane / 2 + 5);
    }
    // (only ever asked whether a street is within a metre or two: the search reaches 12 m, past the
    // widest street's half width)
    const street = (x, y) => {
      let best = 1e9;
      const c0 = Math.floor((x - 12) / cell), c1 = Math.floor((x + 12) / cell), r0 = Math.floor((y - 12) / cell), r1 = Math.floor((y + 12) / cell);
      for (let cx = c0; cx <= c1; cx++) for (let cy = r0; cy <= r1; cy++) { const a = grid.get(cx + ',' + cy); if (a) for (const q of a) best = Math.min(best, Math.hypot(x - q[0], y - q[1]) - q[2]); }
      return best;
    };
    // placed footprints, for overlap tests (separating axes)
    const bgrid = new Map(), bkey = (x, y) => Math.floor(x / 40) + ',' + Math.floor(y / 40);
    const axes = q => q.map((a, k) => { const b = q[(k + 1) % q.length]; return [b[1] - a[1], a[0] - b[0]]; });
    const overlap = (a, b) => {
      for (const ax of axes(a).concat(axes(b))) {
        let a0 = Infinity, a1 = -Infinity, b0 = Infinity, b1 = -Infinity;
        for (const p of a) { const d = p[0] * ax[0] + p[1] * ax[1]; a0 = Math.min(a0, d); a1 = Math.max(a1, d); }
        for (const p of b) { const d = p[0] * ax[0] + p[1] * ax[1]; b0 = Math.min(b0, d); b1 = Math.max(b1, d); }
        const l = Math.hypot(ax[0], ax[1]) || 1;
        if (a1 <= b0 + 0.15 * l || b1 <= a0 + 0.15 * l) return false;
      }
      return true;
    };
    const out = [], segs = [];
    // (site.own, js/trackharbour.js: houses that already stand, ground to be left open, and the storeys a plot gets)
    const own = site.own || null;
    if (own) for (const b of own.first) { out.push(b); const k = bkey(b.c[0], b.c[1]); if (!bgrid.has(k)) bgrid.set(k, []); bgrid.get(k).push(b); }
    for (const rd of site.roads) for (let k = 0; k < rd.pts.length - 1; k += 2) { const a = rd.pts[k], b = rd.pts[Math.min(k + 2, rd.pts.length - 1)], l = Math.hypot(b[0] - a[0], b[1] - a[1]); if (l > 1) segs.push([(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (b[0] - a[0]) / l, (b[1] - a[1]) / l]); }
    const sgrid = new Map();
    for (const q of segs) { const k = Math.floor(q[0] / 60) + ',' + Math.floor(q[1] / 60); if (!sgrid.has(k)) sgrid.set(k, []); sgrid.get(k).push(q); }
    const facing = (x, y) => { let best = null, bd = 90; for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (const q of sgrid.get((Math.floor(x / 60) + a) + ',' + (Math.floor(y / 60) + b)) || []) { const d = Math.hypot(q[0] - x, q[1] - y); if (d < bd) { bd = d; best = q; } } return best; };
    // a lot's footprint (any convex quad), if it is clear of the streets, the sea, the circuit and
    // every building already standing
    const placePoly = (poly, lv) => {
      const cx = poly.reduce((a, q) => a + q[0], 0) / poly.length, cy = poly.reduce((a, q) => a + q[1], 0) / poly.length;
      const probe = [[cx, cy]];
      poly.forEach((a, k) => { const b = poly[(k + 1) % poly.length], l = Math.hypot(b[0] - a[0], b[1] - a[1]); for (let t = 0; t < l; t += 3) probe.push([a[0] + (b[0] - a[0]) * t / l, a[1] + (b[1] - a[1]) * t / l]); });
      for (const q of probe) if (street(q[0], q[1]) < 0.4 || site.inland(q[0], q[1]) < 3) return null;
      let rad = 0; for (const q of poly) rad = Math.max(rad, Math.hypot(q[0] - cx, q[1] - cy));
      if (Math.hypot(cx - site.plaza[0], cy - site.plaza[1]) < 30 + rad) return null;
      if (site.squares && site.squares.some(q => Math.hypot(cx - q[0], cy - q[1]) < q[2] + rad * 0.7)) return null;
      const hs = poly.map(q => site.H(q[0], q[1]));
      const nearT = distToTrack(tr, cx, cy, 90) < 90;
      if (Math.max(...hs) - Math.min(...hs) > (nearT ? 24 : rad > 25 ? 18 : 13)) return null;   // (a block steps down its slope)
      const k0 = Math.floor(cx / 40), k1 = Math.floor(cy / 40);
      for (let a = -2; a <= 2; a++) for (let b = -2; b <= 2; b++) for (const o of bgrid.get((k0 + a) + ',' + (k1 + b)) || []) if (Math.hypot(o.c[0] - cx, o.c[1] - cy) < o.rad + rad && overlap(o.poly, poly)) return null;
      if (!polyClear(tr, poly, hwMax(tr) + 4.5)) return null;
      if (own && own.shut(poly, cx, cy)) return null;
      // (the blocks on the circuit are four to eight storeys; a tower needs a broad plot set back from it)
      if (own) lv = own.levels(poly, cx, cy, lv, r);
      else if (lv > 8) {
        let mn = Infinity; poly.forEach((a, k) => { const b = poly[(k + 1) % poly.length]; mn = Math.min(mn, Math.hypot(b[0] - a[0], b[1] - a[1])); });
        const dt = distToTrack(tr, cx, cy, 60);
        if (dt < 30 || (lv >= 13 && (mn < 16 || dt < 60))) lv = 5 + Math.floor(r() * 4);
      }
      const bd = { poly, h: Math.round(lv * 3.1 + 1.5), tone: r(), c: [cx, cy], rad, tower: lv >= 16, levels: lv };
      out.push(bd);
      const kk = bkey(cx, cy);
      if (!bgrid.has(kk)) bgrid.set(kk, []);
      bgrid.get(kk).push(bd);
      return bd;
    };
    const tryPlace = (cx, cy, ax, ay, f, d, lv) => {
      const bx = -ay, by = ax;
      const poly = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([p, q]) => [cx + ax * p * f / 2 + bx * q * d / 2, cy + ay * p * f / 2 + by * q * d / 2]);
      const probe = poly.concat([[cx, cy], [(poly[0][0] + poly[1][0]) / 2, (poly[0][1] + poly[1][1]) / 2], [(poly[2][0] + poly[3][0]) / 2, (poly[2][1] + poly[3][1]) / 2]]);
      for (const p of probe) if (street(p[0], p[1]) < 1.5 || site.inland(p[0], p[1]) < 10) return false;
      if (Math.hypot(cx - site.plaza[0], cy - site.plaza[1]) < 30 + Math.max(f, d) / 2) return false;
      const hs = poly.map(p => site.H(p[0], p[1]));
      if (Math.max(...hs) - Math.min(...hs) > (f * d > 1200 ? 14 : 10)) return false;   // (a big block steps down its slope)
      const k0 = Math.floor(cx / 40), k1 = Math.floor(cy / 40), sh = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([p, q]) => [cx + ax * p * (f / 2 - 0.9) + bx * q * (d / 2 - 0.9), cy + ay * p * (f / 2 - 0.9) + by * q * (d / 2 - 0.9)]);
      for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (const o of bgrid.get((k0 + a) + ',' + (k1 + b)) || []) if (overlap(o.poly, sh)) return false;
      if (!polyClear(tr, poly, hwMax(tr) + 4.5)) return false;
      if (own && own.shut(poly, cx, cy)) return false;
      const bd = { poly, h: Math.round(lv * 3.1 + 1.5), tone: r(), c: [cx, cy], rad: Math.hypot(f, d) / 2, tower: lv >= 16, levels: lv };
      out.push(bd);
      const kk = bkey(cx, cy);
      if (!bgrid.has(kk)) bgrid.set(kk, []);
      bgrid.get(kk).push(bd);
      return true;
    };
    // the old town by the harbour and on the lower slopes is a continuous street wall; higher up
    // the slopes are villas in gardens; the steepest ground (ravine walls) and a few parks stay green
    const gauss = () => Math.sqrt(-2 * Math.log(1 - r() * 0.999)) * Math.cos(6.2832 * r());
    const villa = (x, y) => site.H(x, y) > 210 || site.inland(x, y) > 1100;
    const green = (x, y) => { const e = 3, g = Math.hypot(site.H(x + e, y) - site.H(x - e, y), site.H(x, y + e) - site.H(x, y - e)) / (2 * e); return g > 0.42 || (site.park && site.park(x, y)); };
    const storeys = (x, y) => {
      if (villa(x, y)) return 2 + Math.floor(r() * 3);
      const q = r(), u = site.inland(x, y);
      return q < 0.6 ? 4 + Math.floor(r() * 5) : q < 0.9 ? 8 + Math.floor(r() * 6) : q < 0.97 || u < 120 ? 12 + Math.floor(r() * 8) : 18 + Math.floor(r() * 18);
    };
    // the landmarks first: a casino and a grand hotel by the square, hotels on the seafront, sheds
    // on the quays, a station on the valley floor, a school
    const landmark = (cx, cy, f, d, lv) => { const q = facing(cx, cy); return q ? tryPlace(cx, cy, q[2], q[3], f, d, lv) : false; };
    {
      const P = site.plaza, spots = [[50, 34, 3], [70, 34, 9], [90, 30, 8], [64, 40, 7]];
      for (const [f, d, lv] of spots) for (let t = 0; t < 30; t++) { const a = r() * 6.283, R = 50 + r() * 70; if (landmark(P[0] + Math.cos(a) * R, P[1] + Math.sin(a) * R, f, d, lv)) break; }
      for (let n = 0, t = 0; n < 5 && t < 600; t++) {
        const rd = site.roads[Math.floor(r() * site.roads.length)]; if (!rd || !rd.lap) continue;
        const q = rd.pts[Math.floor(r() * rd.pts.length)], a = r() * 6.283, x = q[0] + Math.cos(a) * 35, y = q[1] + Math.sin(a) * 35, u = site.inland(x, y);
        if (u > 12 && u < 60 && landmark(x, y, L(50, 90), L(14, 20), 2)) n++;            // a shed on the quay
        else if (u > 40 && u < 300 && r() < 0.4 && landmark(x, y, L(70, 140), L(30, 60), L(5, 12) | 0)) n++;   // a hotel, a garage, a hall
      }
    }
    // The blocks, as on a real town's map: each street's frontage cut into lots (frontage
    // lognormal about 14 m), each lot running back to the middle of its block (or 35 m), the lots
    // on either side of a corner meeting at the same point so neighbours share their walls. In the
    // old town every lot is built over, wall to wall, a third of them merged into longer slabs and
    // big blocks; on the villa slopes each lot keeps a garden round its house. Main streets first.
    const order = site.roads.filter(rd => rd.kind !== 'steps' && rd.kind !== 'rail' && rd.cls !== 'service' && rd.pts.length > 1)
      .sort((a, b) => (b.lap ? 2 : 0) + (b.cls === 'primary' || b.cls === 'secondary' ? 1 : 0) - (a.lap ? 2 : 0) - (a.cls === 'primary' || a.cls === 'secondary' ? 1 : 0));
    for (const rd of order) {
      const pl = resample(rd.pts, 2), n = pl.length;
      if (n < 4) continue;
      const cum = [0];
      for (let i = 1; i < n; i++) cum.push(cum[i - 1] + Math.hypot(pl[i][0] - pl[i - 1][0], pl[i][1] - pl[i - 1][1]));
      const total = cum[n - 1];
      const at = s => { let i = 1; while (i < n - 1 && cum[i] < s) i++; const a = pl[i - 1], b = pl[i], l = cum[i] - cum[i - 1] || 1, t = (s - cum[i - 1]) / l; return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, (b[0] - a[0]) / l, (b[1] - a[1]) / l]; };
      for (const side of [-1, 1]) {
        // how deep the block is behind the street at s: to the middle of the way to the next street
        // (or the shore, or ground too steep to build on), at most 35 m (16 m for a villa plot)
        const back = rd.lap ? Math.max(rd.w * 0.65, hwMax(tr) + 4.6) + L(1.5, 3) : rd.w / 2 + L(0.6, 1.6);   // (at the back of the pavement)
        const depthAt = s => {
          const p = at(s), nx = -p[3] * side, ny = p[2] * side, vil = villa(p[0], p[1]), dmax = vil ? 30 : L(34, 48);
          for (let d = 2; d <= dmax * 2; d += 2) {
            const x = p[0] + nx * (back + d), y = p[1] + ny * (back + d);
            if (d >= 4 && street(x, y) < 1) return Math.min(dmax, d / 2 - 0.5);
            if (site.inland(x, y) < 9 || (green(x, y) && distToTrack(tr, x, y, 90) >= 90)) return Math.min(dmax, d - 2);
          }
          return dmax;
        };
        const corner = (s, dep) => { const p = at(s), nx = -p[3] * side, ny = p[2] * side; return [[p[0] + nx * back, p[1] + ny * back], [p[0] + nx * (back + dep), p[1] + ny * (back + dep)]]; };
        let s0 = r() * 2, noSlab = -1;
        while (s0 < total - 6) {
          const p0 = at(s0), vil = villa(p0[0], p0[1]);
          // (districts differ: fine-grained old quarters, broad blocks of flats and hotels)
          const dist = fbm(p0[0] / 320, p0[1] / 320, 77, 2);
          const slab = !vil && dist > 0.2 && s0 > noSlab && r() < 0.7;   // (a big block that would not fit gives way to ordinary plots for 40 m)
          let f = vil ? L(14, 26) : slab ? L(30, 80) : U.clamp(16 * Math.exp(0.7 * dist + 0.6 * gauss()), 4, 46);
          // a run of lots merged into one long block on the old town's streets
          if (!vil && !slab && r() < 0.4 + 0.25 * dist) f = Math.min(f * L(2, 5), 110);
          let s1 = Math.min(total - 1, s0 + f);
          let d0 = depthAt(s0);
          const whole = d0 > 26 && (slab || r() < 0.35), dc = d0 > 26 && !whole ? 18 : d0;
          if (s1 - s0 > 3 * dc) s1 = s0 + 3 * Math.max(dc, 6);   // no range longer than three times its depth (a deep lot's front range is under 18 m)
          let d1 = depthAt(s1);
          if (Math.min(d0, d1) < (vil ? 9 : 6)) { s0 += 3; continue; }
          let [a0, b0] = corner(s0, d0), [a1, b1] = corner(s1, d1);
          if (!vil && r() < 0.75) {
            const ux = a1[0] - a0[0], uy = a1[1] - a0[1], ul = Math.hypot(ux, uy) || 1, mx = (b0[0] - a0[0]) + (b1[0] - a1[0]), my = (b0[1] - a0[1]) + (b1[1] - a1[1]);
            let nx = mx - (mx * ux + my * uy) / ul * ux / ul, ny = my - (mx * ux + my * uy) / ul * uy / ul;
            const nl = Math.hypot(nx, ny) || 1, dd = Math.min(d0, d1); nx /= nl; ny /= nl;
            b0 = [a0[0] + nx * dd, a0[1] + ny * dd]; b1 = [a1[0] + nx * dd, a1[1] + ny * dd]; d0 = d1 = dd;
          }
          let poly = side > 0 ? [a0, a1, b1, b0] : [a1, a0, b0, b1];
          if (vil) {
            // the house in its garden: set back from the street, clear of its neighbours, its own
            // size and anywhere on its plot; a plot in four is garden only
            if (r() < 0.25) { s0 = s1 + L(0, 6); continue; }
            const ox = L(-0.15, 0.15), oy = L(-0.1, 0.2), cx = (a0[0] + a1[0] + b0[0] + b1[0]) / 4 + (a1[0] - a0[0]) * ox + (b0[0] - a0[0]) * oy, cy = (a0[1] + a1[1] + b0[1] + b1[1]) / 4 + (a1[1] - a0[1]) * ox + (b0[1] - a0[1]) * oy, k0 = L(0.35, 0.72), k1 = k0 * L(0.75, 1.3);
            const ca = (a0[0] + a1[0] + b0[0] + b1[0]) / 4, cb = (a0[1] + a1[1] + b0[1] + b1[1]) / 4, uf = [(a1[0] - a0[0]), (a1[1] - a0[1])], ud = [(b0[0] - a0[0]), (b0[1] - a0[1])];
            poly = poly.map(q => { const dx = q[0] - ca, dy = q[1] - cb, lf = (dx * uf[0] + dy * uf[1]) / (uf[0] * uf[0] + uf[1] * uf[1]), ld = (dx * ud[0] + dy * ud[1]) / (ud[0] * ud[0] + ud[1] * ud[1]); return [cx + uf[0] * lf * k0 + ud[0] * ld * k1, cy + uf[1] * lf * k0 + ud[1] * ld * k1]; });
          }
          // the inside of a bend pinches the back of a lot: then it is shallower
          const crossed = Math.hypot(b1[0] - b0[0], b1[1] - b0[1]) < 0.55 * Math.hypot(a1[0] - a0[0], a1[1] - a0[1]);
          if (!crossed) {
            const area = Math.abs(poly.reduce((acc, q, k) => { const o = poly[(k + 1) % 4]; return acc + q[0] * o[1] - o[0] * q[1]; }, 0)) / 2;
            const cxy = [(a0[0] + b1[0]) / 2, (a0[1] + b1[1]) / 2];
            const lv = area > 2000 && !vil ? 5 + Math.floor(r() * 7) : storeys(cxy[0], cxy[1]);
            // a deep old-town lot: the range on the street, a yard, a lower range behind
            const dmin = Math.min(d0, d1);
            if (!vil && dmin > 26 && !whole) {
              const fr = L(12, 18), yard = L(4, 9), cut = (q0, q1, a, b) => [q0[0] + (q1[0] - q0[0]) * a / b, q0[1] + (q1[1] - q0[1]) * a / b];
              const f0 = cut(a0, b0, fr, d0), f1 = cut(a1, b1, fr, d1), r0 = cut(a0, b0, fr + yard, d0), r1 = cut(a1, b1, fr + yard, d1);
              const front = side > 0 ? [a0, a1, f1, f0] : [a1, a0, f0, f1], rear = side > 0 ? [r0, r1, b1, b0] : [r1, r0, b0, b1];
              const ok1 = placePoly(front, lv);
              if (ok1) {
                placePoly(rear, Math.max(2, lv - 1 - Math.floor(r() * 3)));
                // a shed or a kiosk in the yard
                if (r() < 0.6) { const c = cut(cut(a0, b0, fr + yard / 2, d0), cut(a1, b1, fr + yard / 2, d1), 1, 2), e = L(2, 3.5); placePoly([[c[0] - e, c[1] - e], [c[0] + e, c[1] - e], [c[0] + e, c[1] + e], [c[0] - e, c[1] + e]], 1); }
                s0 = s1; continue;
              }
            }
            if (placePoly(poly, lv)) { s0 = s1 + (vil ? L(0, 4) : 0); continue; }
          }
          if (slab) { noSlab = s0 + 40; continue; }
          s0 += 3;
        }
      }
    }
    // block interiors: whatever the street ranges leave open inside a block (more than 9 m from
    // any building, within 45 m of a street) is built over by back buildings, workshops and
    // garages, turned square to their nearest neighbour
    {
      const nearSt = new Set(), C = 10, ck = (x, y) => Math.floor(x / C) + ',' + Math.floor(y / C);
      for (const rd of site.roads) for (let k = 0; k < rd.pts.length - 1; k++) {
        const a = rd.pts[k], b = rd.pts[k + 1], l = Math.hypot(b[0] - a[0], b[1] - a[1]);
        for (let t = 0; t < l; t += 8) { const x = a[0] + (b[0] - a[0]) * t / l, y = a[1] + (b[1] - a[1]) * t / l; for (let i = -4; i <= 4; i++) for (let j = -4; j <= 4; j++) if (i * i + j * j <= 20) nearSt.add((Math.floor(x / C) + i) + ',' + (Math.floor(y / C) + j)); }
      }
      const pts = [];
      for (const kk of nearSt) { const [i, j] = kk.split(',').map(Number); pts.push([(i + r()) * C, (j + r()) * C]); }
      for (let i = pts.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)), t = pts[i]; pts[i] = pts[j]; pts[j] = t; }
      for (const [x, y] of pts) {
        if (site.inland(x, y) < 10 || green(x, y) || street(x, y) < 6) continue;
        let nb = null, nd = 1e9;
        const k0 = Math.floor(x / 40), k1 = Math.floor(y / 40);
        for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (const o of bgrid.get((k0 + a) + ',' + (k1 + b)) || []) { const d = Math.hypot(o.c[0] - x, o.c[1] - y) - o.rad; if (d < nd) { nd = d; nb = o; } }
        if (!nb || nd < 6 || nd > 40) continue;
        const e = nb.poly, ux = e[1][0] - e[0][0], uy = e[1][1] - e[0][1], ul = Math.hypot(ux, uy) || 1, ax = ux / ul, ay = uy / ul, bx = -ay, by = ax;
        const shed = r() < 0.3, f = shed ? L(4, 7.5) : L(10, 26), d = shed ? L(3.5, 6) : L(9, 18), poly = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([p, q]) => [x + ax * p * f / 2 + bx * q * d / 2, y + ay * p * f / 2 + by * q * d / 2]);
        placePoly(poly, shed ? 1 : Math.max(2, storeys(x, y) - 2 - Math.floor(r() * 3)));
      }
    }
    // not every building a box: two in five of the larger ones notched at the back into a T, a U
    // round a light well, a stepped block or an L (their parts kept as boxes for the 3D town)
    for (const b of out) {
      const p = b.poly;
      if (p.length !== 4 || b.tower || b.whole) continue;
      const fw = Math.hypot(p[1][0] - p[0][0], p[1][1] - p[0][1]), dp = Math.hypot(p[3][0] - p[0][0], p[3][1] - p[0][1]);
      if (fw < 12 || dp < 10 || r() > 0.7) continue;
      const B = (s, v) => { const f = [p[0][0] + (p[1][0] - p[0][0]) * s, p[0][1] + (p[1][1] - p[0][1]) * s], k = [p[3][0] + (p[2][0] - p[3][0]) * s, p[3][1] + (p[2][1] - p[3][1]) * s]; return [f[0] + (k[0] - f[0]) * v, f[1] + (k[1] - f[1]) * v]; };
      const Q = (s0, s1, v0, v1) => [B(s0, v0), B(s1, v0), B(s1, v1), B(s0, v1)];
      const u = L(0.4, 0.62), kind = r() * 0.92, t1 = L(0.22, 0.38), t2 = L(0.62, 0.78);
      if (kind < 0.3) { b.poly = [B(0, 0), B(1, 0), B(1, u), B(t2, u), B(t2, 1), B(t1, 1), B(t1, u), B(0, u)]; b.parts = [Q(0, 1, 0, u), Q(t1, t2, u, 1)]; }
      else if (kind < 0.6) { b.poly = [B(0, 0), B(1, 0), B(1, 1), B(t2, 1), B(t2, u), B(t1, u), B(t1, 1), B(0, 1)]; b.parts = [Q(0, 1, 0, u), Q(0, t1, u, 1), Q(t2, 1, u, 1)]; }
      else if (kind < 0.8) { const u2 = Math.min(0.92, u + L(0.2, 0.35)); b.poly = [B(0, 0), B(1, 0), B(1, u), B(t2, u), B(t2, u2), B(t1, u2), B(t1, 1), B(0, 1)]; b.parts = [Q(0, 1, 0, u), Q(0, t2, u, u2), Q(0, t1, u2, 1)]; }
      else { const lf = r() < 0.5; b.poly = lf ? [B(0, 0), B(1, 0), B(1, 1), B(t1, 1), B(t1, u), B(0, u)] : [B(0, 0), B(1, 0), B(1, u), B(t2, u), B(t2, 1), B(0, 1)]; b.parts = lf ? [Q(0, 1, 0, u), Q(t1, 1, u, 1)] : [Q(0, 1, 0, u), Q(0, t2, u, 1)]; }
    }
    return out;
  }
  // the tunnel: where the lap runs under the promontory
  function speedProfile(tr) {
    const N = tr.N, ds = tr.ds, v = new Float64Array(N);
    for (let i = 0; i < N; i++) v[i] = Math.min(92, Math.sqrt(32 / Math.max(1e-5, Math.abs(tr.kap[i]))));
    for (let pass = 0; pass < 2; pass++) {
      for (let k = 1; k <= N; k++) { const i = k % N, h = k - 1; v[i] = Math.min(v[i], Math.sqrt(v[h] * v[h] + 2 * 11 * ds)); }
      for (let k = N - 1; k >= 0; k--) { const j = (k + 1) % N; v[k] = Math.min(v[k], Math.sqrt(v[j] * v[j] + 2 * 38 * ds)); }
    }
    return v;
  }
  function localGrade(tr, st) {
    const N = tr.N, ds = tr.ds, g = new Float64Array(N);
    for (let i = 0; i < N; i++) {
      const R = 1 / Math.max(1e-6, Math.abs(tr.kap[i]));
      g[i] = R < 25 ? st.gHair : R < 70 ? st.gCorner : st.gMax;
      const s = i * ds;
      if (s > tr.L - 280 || s < 90 || !isNaN(tr.pit.off[i])) g[i] = Math.min(g[i], st.gGrid);
    }
    // the limit changes gradually: the tightest value within 30 m, softened over 20 m
    return smoothLoop(minFilter(g, Math.round(30 / ds)), 20 / ds / 2);
  }
  // Where two parts of the lap pass close to each other (much closer across the ground than along
  // the lap: the legs of a hairpin, a straight beside the infield), the earthworks between them
  // must meet in one bank; a road graded only along its own length can leave them at heights no
  // bank can join, and a wall would stand in a parkland infield. Real builders level such ground,
  // so the profile is drawn together there: each such pair may differ by no more than the banks
  // between them can make up, and the excess is split between them and spread along the road.
  function levelPairs(tr, slope) {
    const N = tr.N, ds = tr.ds, edge = new Float64Array(N), pairs = [];
    for (let i = 0; i < N; i++) edge[i] = Math.max((tr.barrG || tr.barr)[0][i], (tr.barrG || tr.barr)[1][i], isNaN(tr.pit.off[i]) ? 0 : Math.abs(tr.pit.off[i]) + tr.pit.lane / 2 + 1) + 4;
    for (let i = 0; i < N; i += 2) {
      tr.hash.near(tr.x[i], tr.y[i], REACH, j => {
        if (j <= i || j % 2) return;
        const d = Math.hypot(tr.x[j] - tr.x[i], tr.y[j] - tr.y[i]);
        let a = Math.abs(i - j); a = Math.min(a, N - a) * ds;
        if (d > REACH || a < 1.15 * d + 15) return;
        pairs.push(i, j, slope * Math.max(0, d - edge[i] - edge[j]) * 0.8);
      });
    }
    return pairs;
  }
  function level(z, pairs, ds) {
    const N = z.length;
    for (let it = 0; it < 40; it++) {
      const c = new Float64Array(N), w = new Float64Array(N);
      let worst = 0;
      for (let p = 0; p < pairs.length; p += 3) {
        const i = pairs[p], j = pairs[p + 1], diff = z[i] - z[j], ex = Math.abs(diff) - pairs[p + 2];
        if (ex <= 0) continue;
        worst = Math.max(worst, ex);
        const m = Math.sign(diff) * ex / 2;
        c[i] -= m; w[i]++; c[j] += m; w[j]++;
      }
      if (worst < 0.05) break;
      for (let i = 0; i < N; i++) if (w[i]) c[i] /= w[i];
      // (spread over 30 m either way, so the road eases into the level stretch, not steps)
      const cs = smoothLoop(c, 30 / ds);
      for (let i = 0; i < N; i++) z[i] += cs[i] * 5;
    }
    return z;
  }
  // (ninth layout: where a crest or a dip loads the car too much or too little at racing speed the
  // profile is eased there only. The earlier layouts smoothed the whole lap a little more each time,
  // which on a mountain lap with one sharp crest flattened every climb round it: a lap whose land
  // climbs 45 m in 700 m drove it at 2 %)
  function grade9(tr, raw, st) {
    const ds = tr.ds, N = tr.N, gl = localGrade(tr, st), v = speedProfile(tr), pairs = levelPairs(tr, (st.slope + (st.fill || st.slope)) / 2);
    let z = smoothLoop(raw, 30 / ds);
    for (let it = 0; it < 3; it++) { z = level(z, pairs, ds); z = gradeLimit(z, gl, ds); z = smoothLoop(z, 10 / ds); }
    z = level(z, pairs, ds); z = gradeLimit(z, gl, ds);
    const gl2 = gl.map(x => x * 0.985);
    z = gradeLimit(z, gl2, ds); z = smoothLoop(z, 3 / ds);
    let n = loads(z, v, ds), sig = 25;
    for (let tries = 0; tries < 14 && !(n.min >= 0.34 && n.max <= 2.85); tries++) {
      // where the load is out of bounds, widened by a second at that speed and feathered over 40 m
      const w = new Float64Array(N);
      for (let i = 0; i < N; i++) { const q = 1 + v[i] * v[i] * n.ddz[i] / GRAV; if (q < 0.4 || q > 2.75) w[i] = 1; }
      let wf = maxFilter(w, Math.round(70 / ds));
      wf = smoothLoop(wf, 40 / ds);
      const zs = smoothLoop(z, sig / ds);
      for (let i = 0; i < N; i++) { const t = Math.min(1, wf[i] * 1.5); z[i] += (zs[i] - z[i]) * t; }
      z = gradeLimit(z, gl2, ds);
      n = loads(z, v, ds);
      sig = Math.min(160, sig * 1.25);
    }
    return { z, gl, v, n };
  }
  function grade(tr, raw, st, lv) {
    if (lv >= 9) return grade9(tr, raw, st);
    const ds = tr.ds, gl = localGrade(tr, st), v = speedProfile(tr);
    const pairs = lv >= 2 ? levelPairs(tr, st.slope) : null;
    let z = smoothLoop(raw, 30 / ds), sig = 10, ok = false, n = null;
    for (let tries = 0; tries < 9 && !ok; tries++) {
      for (let it = 0; it < 3; it++) { if (pairs) z = level(z, pairs, ds); z = gradeLimit(z, gl, ds); z = smoothLoop(z, sig / ds); }
      if (pairs) { z = level(z, pairs, ds); z = gradeLimit(z, gl, ds); }
      z = gradeLimit(z, gl.map(x => x * 0.985), ds);
      z = smoothLoop(z, 3 / ds);
      n = loads(z, v, ds);
      ok = n.min >= 0.3 && n.max <= 3.0;
      sig *= 1.6;
    }
    return { z, gl, v, n };
  }
  // vertical load factor from the profile's curvature at speed (1 = level road)
  function loads(z, v, ds) {
    const N = z.length, dd = new Float64Array(N);
    for (let i = 0; i < N; i++) dd[i] = (z[(i + 1) % N] - 2 * z[i] + z[(i - 1 + N) % N]) / (ds * ds);
    const ddz = smoothLoop(dd, 4 / ds);
    let mn = Infinity, mx = -Infinity, at = 0;
    for (let i = 0; i < N; i++) { const n = 1 + v[i] * v[i] * ddz[i] / GRAV; if (n < mn) { mn = n; at = i; } mx = Math.max(mx, n); }
    return { min: mn, max: mx, at, ddz };
  }

  // ---------- layout realism ----------
  // The shape of a lap, measured the same way for a generated circuit and for the real ones
  // (tools/f1layout_prep.js runs this on the real centrelines): the line resampled every 5 m and
  // smoothed over 12 m (the real lines are traced every 20 to 70 m), corners as stretches tighter
  // than 120 m radius (same-way stretches less than 20 m apart are one corner), straights as
  // stretches gentler than 500 m radius.
  //   cpk       corners of more than 25 degrees per km
  //   square    share of those corners between 65 and 115 degrees (city-block turns)
  //   hairpins  corners of 140 degrees or more
  //   longest   the longest straight (m); long: straights of 250 m or more
  //   sweep     share of the lap in sweeping curves (120 to 600 m radius)
  //   bendy     share of the lap in corners (under 120 m radius)
  //   grid      share of the straight length within 10 degrees of one pair of perpendicular
  //             directions (a street grid scores high, a coast road low)
  //   aspect    the lap's length against its width (principal axes)
  function layoutStats(xs, ys) {
    const n0 = xs.length;
    let L = 0;
    const cum = [0];
    for (let i = 1; i <= n0; i++) { L += Math.hypot(xs[i % n0] - xs[i - 1], ys[i % n0] - ys[i - 1]); cum.push(L); }
    const n = Math.max(40, Math.round(L / 5)), X = new Float64Array(n), Yv = new Float64Array(n);
    for (let k = 0, j = 0; k < n; k++) {
      const s = k * L / n;
      while (cum[j + 1] < s) j++;
      const t = (s - cum[j]) / Math.max(1e-9, cum[j + 1] - cum[j]), a = j, b = (j + 1) % n0;
      X[k] = xs[a] + (xs[b] - xs[a]) * t; Yv[k] = ys[a] + (ys[b] - ys[a]) * t;
    }
    const sx = smoothLoop(X, 12 / 5), sy = smoothLoop(Yv, 12 / 5), ds = L / n;
    const hd = new Float64Array(n), k = new Float64Array(n);
    for (let i = 0; i < n; i++) hd[i] = Math.atan2(sy[(i + 1) % n] - sy[(i - 1 + n) % n], sx[(i + 1) % n] - sx[(i - 1 + n) % n]);
    for (let i = 0; i < n; i++) k[i] = U.wrapAngle(hd[(i + 1) % n] - hd[(i - 1 + n) % n]) / (2 * ds);
    // corners: runs tighter than 120 m, starting the walk on a straight so none is split
    let st = 0;
    for (let i = 0; i < n; i++) if (Math.abs(k[i]) < 1 / 500) { st = i; break; }
    const runs = [];
    let cur = null;
    for (let q = 0; q < n; q++) {
      const i = (st + q) % n, c = Math.abs(k[i]) > 1 / 120;
      if (c) {
        const sg = Math.sign(k[i]);
        if (cur && cur.sg === sg && q - cur.end <= 20 / ds) { cur.end = q; cur.ang += k[i] * ds; }
        else { if (cur) runs.push(cur); cur = { sg, start: q, end: q, ang: k[i] * ds }; }
      } else if (cur) cur.ang += k[i] * ds * (q - cur.end <= 20 / ds ? 1 : 0);
    }
    if (cur) runs.push(cur);
    const corners = runs.map(r => Math.abs(r.ang) * 180 / Math.PI).filter(a => a > 25);
    let bendy = 0, sweep = 0, longest = 0, long = 0, run = 0, stLen = 0;
    const hist = new Float64Array(18); // straight length by heading, 5-degree bins over 90 degrees
    for (let q = 0; q <= n; q++) {
      const i = (st + q) % n, a = Math.abs(k[i]);
      if (q < n) { if (a > 1 / 120) bendy++; else if (a > 1 / 600) sweep++; }
      if (a < 1 / 500 && q < n) {
        run += ds; stLen += ds;
        const h = ((hd[i] * 180 / Math.PI) % 90 + 90) % 90;
        hist[Math.floor(h / 5) % 18] += ds;
      } else { if (run >= 250) long++; longest = Math.max(longest, run); run = 0; }
    }
    let gbest = 0;
    for (let b = 0; b < 18; b++) { let g = 0; for (const o of [-2, -1, 0, 1, 2]) g += hist[(b + o + 18) % 18]; gbest = Math.max(gbest, g); }
    // principal axes of the line
    let mx = 0, my = 0;
    for (let i = 0; i < n; i++) { mx += sx[i]; my += sy[i]; }
    mx /= n; my /= n;
    let cxx = 0, cyy = 0, cxy = 0;
    for (let i = 0; i < n; i++) { const dx = sx[i] - mx, dy = sy[i] - my; cxx += dx * dx; cyy += dy * dy; cxy += dx * dy; }
    const tr0 = cxx + cyy, det = cxx * cyy - cxy * cxy, l1 = tr0 / 2 + Math.sqrt(Math.max(0, tr0 * tr0 / 4 - det)), l2 = tr0 / 2 - Math.sqrt(Math.max(0, tr0 * tr0 / 4 - det));
    return {
      L, cpk: corners.length / (L / 1000), square: corners.length ? corners.filter(a => a >= 65 && a <= 115).length / corners.length : 0,
      hairpins: corners.filter(a => a >= 140).length, longest, long, sweep: sweep / n, bendy: bendy / n,
      grid: stLen ? gbest / stLen : 0, aspect: Math.sqrt(l1 / Math.max(1e-9, l2)),
    };
  }

  // ---------- realism ----------
  // The lap's elevation statistics, measured as tools/f1elev_prep.py measures the real circuits:
  // the profile every 5 m, smoothed over 30 m, gradients over 100 m, climbs counted with 4 m of
  // hysteresis, the sharpest crest's vertical radius over 100 m
  function realStats(tr) {
    const n = Math.round(tr.L / 5), z0 = new Float64Array(n);
    for (let k = 0; k < n; k++) {
      const f = (k * tr.L / n) / tr.ds, i = Math.floor(f) % tr.N, j = (i + 1) % tr.N, t = f - Math.floor(f);
      z0[k] = tr.z[i] + (tr.z[j] - tr.z[i]) * t;
    }
    const z = smoothLoop(z0, 6), z100 = smoothLoop(z0, 10);
    let lo = Infinity, hi = -Infinity, ascent = 0, g100 = 0, steep = 0, zpp = 0;
    for (let k = 0; k < n; k++) {
      lo = Math.min(lo, z[k]); hi = Math.max(hi, z[k]);
      const d = z[(k + 1) % n] - z[k]; if (d > 0) ascent += d;
      const g = (z[(k + 10) % n] - z[(k - 10 + n) % n]) / 100;
      g100 = Math.max(g100, Math.abs(g)); if (Math.abs(g) > 0.04) steep++;
      zpp = Math.min(zpp, (z100[(k + 10) % n] - 2 * z100[k] + z100[(k - 10 + n) % n]) / 2500);
    }
    let climbs = 0, state = 'down', a = z[0], b = z[0];
    for (let k = 0; k < 2 * n; k++) {
      const v = z[k % n];
      if (state === 'down') { a = Math.min(a, v); if (v - a > 4) { state = 'up'; b = v; climbs++; } }
      else { b = Math.max(b, v); if (b - v > 4) { state = 'down'; a = v; } }
    }
    const range = hi - lo;
    return { range, ascent, ratio: ascent / Math.max(1, range), g100: g100 * 100, share4: steep / n * 100, climbs: Math.max(1, Math.round(climbs / 2)), crestR: 1 / Math.max(1e-6, -zpp) };
  }
  function realism(tr, style) {
    const R = REAL[style] || REAL.park, m = realStats(tr), out = [];
    if (m.range < R.range[0] || m.range > R.range[1]) out.push('climb ' + m.range.toFixed(0) + ' m');
    if (m.g100 > R.g100[1] || m.g100 < R.g100[0]) out.push('steepest ' + m.g100.toFixed(1) + ' %');
    if (m.share4 < R.share4[0] || m.share4 > R.share4[1]) out.push('steep share ' + m.share4.toFixed(0) + ' %');
    // (in a dense town the terrain model reads the buildings and the ground over tunnels as
    // climbs, which inflates the measured ascent: Monaco's surveyed profile climbs about 1.2
    // times its range, against the 1.74 measured; a town's lower bound allows for it)
    const ratioLo = style === 'city' ? Math.min(R.ratio[0], 1.15) : R.ratio[0];
    if (m.ratio < ratioLo || m.ratio > R.ratio[1]) out.push('ascent ratio ' + m.ratio.toFixed(2));
    if (m.climbs < R.climbs[0] || m.climbs > R.climbs[1]) out.push(m.climbs + ' climbs');
    if (m.crestR < R.crestR) out.push('crest radius ' + m.crestR.toFixed(0) + ' m');
    return { m, out };
  }

  // ---------- ground ----------
  // The natural ground cut and filled to meet the road: from just past each barrier the ground
  // may sit no higher than road + slope * e and no lower than road - slope * e (e = distance past
  // the barrier), taken over every stretch of road within reach, so the banks are continuous.
  // Where the banks of two stretches cross the higher one wins (a retaining wall) and the point
  // is reported.
  const REACH = 170;
  // (fill: the slope of the banks below the road where it differs from the cuttings', layout 9: rock
  // cuttings stand at 1.25, grass embankments at 0.72)
  function groundFn(tr, H, slope, fill = slope) {
    const N = tr.N, edge = new Float64Array(N);
    for (let i = 0; i < N; i++) {
      edge[i] = Math.max((tr.barrG || tr.barr)[0][i], (tr.barrG || tr.barr)[1][i], isNaN(tr.pit.off[i]) ? 0 : Math.abs(tr.pit.off[i]) + tr.pit.lane / 2 + 1) + 4;
    }
    tr.edge2 = edge;
    const fn = (x, y, info) => {
      const nat = H(x, y);
      let lo = -Infinity, hi = Infinity, onRoad = null, best = Infinity;
      tr.hash.near(x, y, REACH, i => {
        const dx = x - tr.x[i], dy = y - tr.y[i], dist = Math.hypot(dx, dy);
        if (dist > REACH) return;
        const d = dx * tr.nx[i] + dy * tr.ny[i];
        const road = tr.z[i] + tr.bank[i] * U.clamp(d, -edge[i], edge[i]);
        const e = Math.max(0, dist - edge[i]);
        if (dist < best) { best = dist; onRoad = e === 0 ? road : null; }
        lo = Math.max(lo, road - e * fill); hi = Math.min(hi, road + e * slope);
      });
      if (onRoad != null) { if (info) info.road = true; return onRoad; }
      if (lo > hi) { if (info) info.wall = lo - hi; return lo; }
      return U.clamp(nat, lo, hi);
    };
    return fn;
  }

  // ---------- the town's road system ----------
  // A town has its roads before anyone races on them, so they are made first and for their own
  // reasons, and the circuit is only a loop through them, closed off by barriers. Roads run the
  // way a hillside town's do: along the contours and the shore, tied together by streets that
  // climb across the slope as steeply as a road may, with smaller streets filling the blocks.
  // Each new street ends where it meets another, so the result is a graph of real junctions:
  // nodes { x, y, e: edges }, edges { a, b, pts, w, cls } (cls 0 arterial, 1 collector, 2 local).
  // (own: a town whose lap is laid before its streets, js/trackharbour.js: it puts its own first roads in place of the
  // shore road. An edge marked shut takes no side street, a node marked fix keeps its place)
  function roadSystem(T, r, lv, own) {
    const L = (a, b) => a + (b - a) * r(), s = 1 + Math.floor(r() * 1e5);
    const cx = T.Wb * 0.5, cy = -T.D * 0.3, reach = 1250;
    const nodes = [], edges = [], CELL = 24, grid = new Map(), STEP = 8;
    const ck = (x, y) => (Math.floor(x / CELL) + 4096) * 8192 + Math.floor(y / CELL) + 4096;
    const index = e => e.pts.forEach((p, i) => { const k = ck(p[0], p[1]); let a = grid.get(k); if (!a) grid.set(k, a = []); a.push(e, i); });
    const nearest = (x, y, R, skip) => {
      let best = null, bd = R * R;
      const c0 = Math.floor((x - R) / CELL), c1 = Math.floor((x + R) / CELL), r0 = Math.floor((y - R) / CELL), r1 = Math.floor((y + R) / CELL);
      for (let a = c0; a <= c1; a++) for (let b = r0; b <= r1; b++) {
        const A = grid.get((a + 4096) * 8192 + b + 4096);
        if (A) for (let k = 0; k < A.length; k += 2) {
          const e = A[k]; if (e.dead || e === skip) continue;
          const p = e.pts[A[k + 1]], d = (p[0] - x) ** 2 + (p[1] - y) ** 2;
          if (d < bd) { bd = d; best = { e, i: A[k + 1], d: Math.sqrt(d) }; }
        }
      }
      return best;
    };
    const addNode = (x, y) => { const n = { x, y, e: [] }; nodes.push(n); return n; };
    const addEdge = (a, b, pts, w, cls, kind) => { const e = { a, b, pts, w, cls, kind }; a.e.push(e); b.e.push(e); edges.push(e); index(e); return e; };
    const unlink = e => { e.dead = true; e.a.e.splice(e.a.e.indexOf(e), 1); e.b.e.splice(e.b.e.indexOf(e), 1); };
    // the junction at a point of an edge: the edge cut in two there
    const nodeAt = (e, i) => {
      if (i <= 2) return e.a;
      if (i >= e.pts.length - 3) return e.b;
      const p = e.pts[i], n = addNode(p[0], p[1]);
      unlink(e);
      const h0 = addEdge(e.a, n, e.pts.slice(0, i + 1), e.w, e.cls, e.kind), h1 = addEdge(n, e.b, e.pts.slice(i), e.w, e.cls, e.kind);
      if (own && e.lap) { h0.lap = h1.lap = true; h0.shut = h1.shut = e.shut; n.fix = 1; }
      return n;
    };
    const land = (x, y, m) => T.inland(x, y) > m && Math.hypot(x - cx, y - cy) < reach && x > T.X0 + 60 && x < T.X1 - 60 && y > T.Y0 + 60 && y < T.Y1 - 60;
    const unit = (x, y) => { const l = Math.sqrt(x * x + y * y) || 1; return [x / l, y / l]; };
    // Engines differ in the last bit of sin and cos, and a street tracer turns that into a different
    // town, so a seed would build one town in the browser and another in a worker or in Node. Every
    // heading and position is rounded as it is made, far above that noise.
    const QD = v => Math.round(v * 1e6) / 1e6, QP = v => Math.round(v * 256) / 256;
    const shoreN = (x, y) => unit(T.inland(x + 10, y) - T.inland(x - 10, y), T.inland(x, y + 10) - T.inland(x, y - 10));
    // the two directions streets take: along the slope, and across it at the steepest a street may
    // climb. Flat ground has no contours, so there the shore gives the grain, and every district
    // leans a little its own way.
    const along = (x, y, d) => {
      const g = T.grad(x, y), gl = Math.hypot(g[0], g[1]), n = shoreN(x, y), k = U.smooth((gl - 0.02) / 0.05);
      let c = gl > 1e-4 ? [-g[1] / gl, g[0] / gl] : [-n[1], n[0]], t = [-n[1], n[0]];
      if (c[0] * d[0] + c[1] * d[1] < 0) c = [-c[0], -c[1]];
      if (t[0] * d[0] + t[1] * d[1] < 0) t = [-t[0], -t[1]];
      const a = (vnoise2(x / 380, y / 380, s) - 0.5) * 0.7, q = unit(c[0] * k + t[0] * (1 - k), c[1] * k + t[1] * (1 - k));
      return [q[0] * Math.cos(a) - q[1] * Math.sin(a), q[0] * Math.sin(a) + q[1] * Math.cos(a)];
    };
    const across = gmax => (x, y, d) => {
      const q = along(x, y, d), g = T.grad(x, y), gl = Math.hypot(g[0], g[1]), th = gl <= gmax ? Math.PI / 2 : Math.asin(gmax / gl);
      const pick = sd => [q[0] * Math.cos(sd * th) - q[1] * Math.sin(sd * th), q[0] * Math.sin(sd * th) + q[1] * Math.cos(sd * th)];
      const p = pick(1), m = pick(-1);
      return p[0] * d[0] + p[1] * d[1] > m[0] * d[0] + m[1] * d[1] ? p : m;
    };
    // a street from a point, turning no faster than a street turns, until it meets another or runs
    // out of ground: { pts, hit, why }
    const crossing = (ax, ay, bx, by, skip) => {
      const c0 = Math.floor((Math.min(ax, bx) - 10) / CELL), c1 = Math.floor((Math.max(ax, bx) + 10) / CELL), r0 = Math.floor((Math.min(ay, by) - 10) / CELL), r1 = Math.floor((Math.max(ay, by) + 10) / CELL);
      for (let a = c0; a <= c1; a++) for (let b = r0; b <= r1; b++) {
        const A = grid.get((a + 4096) * 8192 + b + 4096);
        if (A) for (let k = 0; k < A.length; k += 2) {
          const e = A[k], i = A[k + 1];
          if (e.dead || e === skip || i >= e.pts.length - 1) continue;
          const p = e.pts[i], q = e.pts[i + 1], d1 = (bx - ax) * (p[1] - ay) - (by - ay) * (p[0] - ax), d2 = (bx - ax) * (q[1] - ay) - (by - ay) * (q[0] - ax), d3 = (q[0] - p[0]) * (ay - p[1]) - (q[1] - p[1]) * (ax - p[0]), d4 = (q[0] - p[0]) * (by - p[1]) - (q[1] - p[1]) * (bx - p[0]);
          if (d1 * d2 < 0 && d3 * d4 < 0) return { e, i: d1 * d1 < d2 * d2 ? i : i + 1, d: 0 };
        }
      }
      return null;
    };
    const trace = (p0, h0, field, o) => {
      const pts = [p0.slice()], mt = o.turn || 0.17;
      let x = p0[0], y = p0[1], d = [QD(Math.cos(h0)), QD(Math.sin(h0))], len = 0, hit = null, why = 'length', bent = 0;
      while (len < o.max) {
        const q = field(x, y, d), a = U.clamp(Math.atan2(d[0] * q[1] - d[1] * q[0], d[0] * q[0] + d[1] * q[1]), -mt, mt), ca = Math.cos(a), sa = Math.sin(a);
        d = [QD(d[0] * ca - d[1] * sa), QD(d[0] * sa + d[1] * ca)];
        // (a street does not hook round to rejoin where it came from)
        bent += QD(a);
        if (o.bend && Math.abs(bent) > o.bend) { why = 'hook'; break; }
        const nx = QP(x + d[0] * STEP), ny = QP(y + d[1] * STEP);
        if (!land(nx, ny, o.shore || 12)) { why = 'edge'; break; }
        if (Math.abs(T.H(nx, ny) - T.H(x, y)) / STEP > o.gmax) { why = 'steep'; break; }
        if (len > (o.clear || 20)) {
          const cr = crossing(x, y, nx, ny, null);
          if (cr && cr.e.shut) { why = 'parallel'; break; }
          if (cr) { hit = cr; why = 'hit'; break; }
          const n = nearest(nx, ny, o.hit, null);
          if (n) {
            const pv = n.e.pts[Math.max(0, n.i - 1)], nv = n.e.pts[Math.min(n.e.pts.length - 1, n.i + 1)], tn = unit(nv[0] - pv[0], nv[1] - pv[1]);
            if (!n.e.shut && Math.abs(d[0] * tn[1] - d[1] * tn[0]) > 0.26) { hit = n; why = 'hit'; } else why = 'parallel';
            break;
          }
        }
        for (let k = pts.length - 8; k >= 0; k -= 2) if (Math.hypot(pts[k][0] - nx, pts[k][1] - ny) < 16) { why = 'self'; break; }
        if (why === 'self') break;
        x = nx; y = ny; pts.push([x, y]); len += STEP;
      }
      return { pts, hit, why, len };
    };
    const lay = (from, t, w, cls, kind) => {
      const end = t.hit ? nodeAt(t.hit.e, t.hit.i) : addNode(t.pts[t.pts.length - 1][0], t.pts[t.pts.length - 1][1]);
      const pts = t.pts.slice();
      if (t.hit) pts.push([end.x, end.y]); else pts[pts.length - 1] = [end.x, end.y];
      return addEdge(from, end, pts, w, cls, kind);
    };

    // the shore road: a steady distance inland all the way round the basin
    const off = L(34, 44);
    if (own) own({ addNode, addEdge }); else {
      const follow = (x, y, d) => {
        const n = shoreN(x, y); let t = [-n[1], n[0]];
        if (t[0] * d[0] + t[1] * d[1] < 0) t = [-t[0], -t[1]];
        const e = U.clamp((off - T.inland(x, y)) * 0.06, -0.8, 0.8);
        return unit(t[0] + n[0] * e, t[1] + n[1] * e);
      };
      const x0 = QP(T.Wb * 0.5), y0 = QP(T.cl(x0) + off), w = Math.round(L(11, 14) * 2) / 2, o = { max: 3200, gmax: 0.17, hit: 0, shore: 14, clear: 1e9, turn: 0.22 };
      let a;
      if (lv >= 3) {
        // Version 3 (ids ending -3): east of the basin the seafront is a boulevard, not a road
        // that keeps to every turn of the shore. It is the line of the open coast a little
        // further back, eased over a quarter of a kilometre, so it bends no tighter than a
        // boulevard does and passes behind the promontory, as Baku's and Jeddah's do
        const ys = [];
        for (let k = 0; x0 + k * 4 < T.X1; k++) ys.push(T.cl(x0 + k * 4) + off + 34 * U.smooth(k * 4 / 150));
        for (let pass = 0; pass < 2; pass++) {
          const src = ys.slice();
          for (let i = 1; i < src.length - 1; i++) { const h = Math.min(30, i, src.length - 1 - i); let t = 0; for (let q = -h; q <= h; q++) t += src[i + q]; ys[i] = t / (2 * h + 1); }
        }
        // (and a boulevard is straight between its bends: the eased line is drawn again as a few
        // straights that keep within 14 m of it, joined by curves of about 620 m radius)
        const pl = ys.map((y, k) => [x0 + k * 4, y]), keep = [0, pl.length - 1];
        const dp = (i0, i1) => {
          let best = -1, bd = 14;
          const ax = pl[i0][0], ay = pl[i0][1], bx = pl[i1][0], by = pl[i1][1], l = Math.hypot(bx - ax, by - ay) || 1;
          for (let i = i0 + 1; i < i1; i++) { const d = Math.abs((pl[i][0] - ax) * (by - ay) - (pl[i][1] - ay) * (bx - ax)) / l; if (d > bd) { bd = d; best = i; } }
          if (best > 0) { keep.push(best); dp(i0, best); dp(best, i1); }
        };
        dp(0, pl.length - 1);
        const vs = keep.sort((p, q) => p - q).map(i => pl[i]), eased = [vs[0]];
        for (let j = 1; j < vs.length - 1; j++) {
          const p = vs[j - 1], c = vs[j], n = vs[j + 1], l1 = Math.hypot(c[0] - p[0], c[1] - p[1]), l2 = Math.hypot(n[0] - c[0], n[1] - c[1]);
          const th = Math.abs(U.wrapAngle(Math.atan2(n[1] - c[1], n[0] - c[0]) - Math.atan2(c[1] - p[1], c[0] - p[0])));
          const t = Math.min(620 * Math.tan(th / 2), 0.45 * Math.min(l1, l2)), m = Math.max(2, Math.ceil(2 * t / STEP));
          const a = [c[0] - (c[0] - p[0]) / l1 * t, c[1] - (c[1] - p[1]) / l1 * t], b2 = [c[0] + (n[0] - c[0]) / l2 * t, c[1] + (n[1] - c[1]) / l2 * t];
          for (let q = 0; q <= m; q++) { const s = q / m; eased.push([(1 - s) * (1 - s) * a[0] + 2 * s * (1 - s) * c[0] + s * s * b2[0], (1 - s) * (1 - s) * a[1] + 2 * s * (1 - s) * c[1] + s * s * b2[1]]); }
        }
        eased.push(vs[vs.length - 1]);
        const line = resample(eased, STEP), pts = [[x0, y0]];
        for (let k = 1; k < line.length; k++) { const x = QP(line[k][0]), y = QP(line[k][1]); if (!land(x, y, 20)) break; pts.push([x, y]); }
        a = { pts };
      } else a = trace([x0, y0], 0, follow, o);
      const b = trace([x0, y0], Math.PI, follow, o);
      const pts = b.pts.slice().reverse().concat(a.pts.slice(1));
      if (pts.length < 40) return null;
      const na = addNode(pts[0][0], pts[0][1]), nb = addNode(pts[pts.length - 1][0], pts[pts.length - 1][1]);
      addEdge(na, nb, pts, lv >= 3 ? Math.max(w, 12) : w, 0, 'coast');
    }
    // long roads along the slope, in rows up the hill: every road offers a place for the next row
    // a street's distance to each side of it, so the town grows outward until the ground runs out
    const rows = (gap, budget, w0, w1, cls, kind, gmax) => {
      if (own) gmax *= 1.6;   // (a town built up a hillside has steeper streets, or it stops at the first terrace)
      const ceiling = 240;
      let laid = 0;
      for (let q = 0; q < edges.length && laid < budget; q++) {
        const e = edges[q];
        if (e.dead || e.pts.length < 8) continue;
        for (let i = 4 + Math.floor(r() * 10); i < e.pts.length - 4 && laid < budget; i += Math.round(L(90, 170) / STEP)) {
          if (e.dead) break;
          const p = e.pts[i], o = e.pts[i + 1], u = unit(o[0] - p[0], o[1] - p[1]);
          for (const sd of [-1, 1]) {
            const g = gap * L(0.85, 1.2), x = QP(p[0] - u[1] * sd * g), y = QP(p[1] + u[0] * sd * g);
            if (!land(x, y, 40) || T.H(x, y) > ceiling || nearest(x, y, gap * 0.72, null)) continue;
            const d0 = along(x, y, u), h0 = QD(Math.atan2(d0[1], d0[0])), oo = { max: L(450, 1300), gmax, hit: gap * 0.5, shore: 28, clear: 0 };
            const fw = trace([x, y], h0, along, oo), bk = trace([x, y], h0 + Math.PI, along, oo);
            if (fw.len + bk.len < 120) continue;
            const pts = bk.pts.slice().reverse().concat(fw.pts.slice(1)), w = Math.round(L(w0, w1) * 2) / 2;
            const ns = bk.hit ? nodeAt(bk.hit.e, bk.hit.i) : addNode(pts[0][0], pts[0][1]);
            if (bk.hit) pts.unshift([ns.x, ns.y]);
            lay(ns, { pts, hit: fw.hit && !fw.hit.e.dead ? fw.hit : null }, w, cls, kind);
            laid += fw.len + bk.len;
          }
        }
      }
    };
    // streets off every road every so often, up and down the slope to the next one
    const links = (every, w0, w1, cls, gmax, hitAt, maxLen, keepDead, fromCls) => {
      if (own) gmax *= 1.35;
      for (const e of edges.slice()) {
        if (e.dead || e.shut || e.cls > fromCls || e.pts.length < 6) continue;
        const pts = e.pts, cuts = [];
        for (let i = 3 + Math.floor(r() * (every / STEP)); i < pts.length - 3; i += Math.round(L(every * 0.8, every * 1.25) / STEP)) cuts.push(i);
        for (const i of cuts) for (const sd of [-1, 1]) {
          if (r() < 0.25) continue;
          const p = pts[i], q = pts[i + 1], h = QD(Math.atan2(q[1] - p[1], q[0] - p[0]) + sd * Math.PI / 2);
          if (!land(p[0] + Math.cos(h) * 16, p[1] + Math.sin(h) * 16, 12)) continue;
          const t = trace(p, h, across(gmax), { max: maxLen, gmax: gmax * 1.25, hit: hitAt, shore: 12, clear: 14, turn: 0.2, bend: 1.05 });
          if (t.len < 24 || t.why === 'parallel' || t.why === 'hook' || (!t.hit && !keepDead)) continue;
          if (e.dead) break;
          if (t.hit && t.hit.e === e) continue;
          const pe = e.pts[Math.min(i, e.pts.length - 1)], m = nearest(pe[0], pe[1], 3, null);
          if (!m) continue;
          lay(nodeAt(m.e, m.i), t, Math.round(L(w0, w1) * 2) / 2, cls, 'street');
        }
      }
    };
    // a road that stopped short goes on to the nearest road it can reach
    const close = maxCls => {
      for (const e of edges.slice()) {
        if (e.dead || e.cls > maxCls) continue;
        for (const n of [e.a, e.b]) {
          if (n.e.length !== 1) continue;
          const pts = n === e.a ? e.pts : e.pts.slice().reverse(), p = pts[0], q = pts[Math.min(3, pts.length - 1)];
          const h = QD(Math.atan2(p[1] - q[1], p[0] - q[0])), o = nearest(QP(p[0] + Math.cos(h) * 40), QP(p[1] + Math.sin(h) * 40), 150, e);
          if (!o) continue;
          const tgt = o.e.pts[o.i], to = (x, y, d) => unit(tgt[0] - x, tgt[1] - y);
          const t = trace(p, h, to, { max: 260, gmax: 0.14, hit: 11, shore: 12, clear: 10, turn: 0.26 });
          if (t.hit && t.hit.e !== e) lay(n, t, e.w, e.cls, 'street');
        }
      }
    };
    rows(L(140, 190), 9000, 9.5, 12, 0, 'boulevard', 0.09);
    links(L(150, 210), 8, 9.5, 1, 0.1, 10, 900, false, 0);
    rows(L(78, 96), 16000, 8, 9.5, 1, 'street', 0.1);
    links(L(100, 140), 8, 9, 1, 0.11, 10, 500, false, 1);
    close(1);
    links(L(70, 100), 5.5, 7, 2, 0.12, 9, 300, false, 1);
    rows(L(44, 54), 22000, 5.5, 6.5, 2, 'street', 0.12);
    links(L(60, 85), 5, 6.5, 2, 0.13, 8, 180, true, 2);
    links(L(130, 170), 5.5, 6.5, 2, 0.14, 8, 260, false, 2);
    // lanes: short, narrow, ending inside the blocks
    for (const e of edges.slice()) {
      if (e.dead || e.cls < 1 || e.pts.length < 7) continue;
      for (let i = 3 + Math.floor(r() * 5); i < e.pts.length - 3; i += Math.round(L(50, 95) / STEP)) {
        if (e.dead || r() < 0.35) continue;
        const p = e.pts[i], q = e.pts[i + 1], sd = r() < 0.5 ? -1 : 1, h = QD(Math.atan2(q[1] - p[1], q[0] - p[0]) + sd * (Math.PI / 2 + L(-0.25, 0.25)));
        const t = trace(p, h, (x, y, d) => d, { max: L(40, 80), gmax: 0.16, hit: 9, shore: 12, clear: 10 });
        if (t.len < 30 || t.hit || t.why === 'parallel') continue;
        lay(nodeAt(e, i), t, Math.round(L(3.5, 4.5) * 2) / 2, 3, 'street');
      }
    }
    close(2);
    // one network: a district cut off from the rest gets a road to it, or goes
    for (let pass = 0; pass < 6; pass++) {
      const comp = new Map(); let nc = 0; const size = [];
      for (const n of nodes) {
        if (comp.has(n) || !n.e.length) continue;
        const st = [n]; comp.set(n, nc); size[nc] = 0;
        while (st.length) { const q = st.pop(); for (const e of q.e) { size[nc] += e.pts.length; for (const o of [e.a, e.b]) if (!comp.has(o)) { comp.set(o, nc); st.push(o); } } }
        nc++;
      }
      if (nc < 2) break;
      const main = size.indexOf(Math.max(...size));
      for (let c = 0; c < nc; c++) {
        if (c === main) continue;
        const own = edges.filter(e => !e.dead && comp.get(e.a) === c);
        let best = null;
        for (const e of own) for (let k = 0; k < e.pts.length; k += 3) {
          const p = e.pts[k], o = nearest(p[0], p[1], 240, null);
          // (the search returns the nearest of all, so it is walked out from the road a little)
          for (const a of [0, 1, 2, 3, 4, 5, 6, 7]) {
            const ax = QP(p[0] + Math.cos(a * 0.785) * 60), ay = QP(p[1] + Math.sin(a * 0.785) * 60), q = nearest(ax, ay, 90, null);
            if (q && comp.get(q.e.a) === main) { const d = Math.hypot(q.e.pts[q.i][0] - p[0], q.e.pts[q.i][1] - p[1]); if (!best || d < best.d) best = { d, e, k, q }; }
          }
          void o;
        }
        if (best && !best.e.dead) {
          const p = best.e.pts[best.k], tgt = best.q.e.pts[best.q.i], to = (x, y) => unit(tgt[0] - x, tgt[1] - y);
          const t = trace(p, QD(Math.atan2(tgt[1] - p[1], tgt[0] - p[0])), to, { max: 320, gmax: 0.16, hit: 11, shore: 12, clear: 12, turn: 0.3 });
          if (t.hit && comp.get(t.hit.e.a) === main) { lay(nodeAt(best.e, best.k), t, 8, 1, 'street'); continue; }
        }
        if (pass === 5) for (const e of own) unlink(e);
      }
    }
    // short dead stubs are tidied away; the graph is what is left
    for (let pass = 0; pass < 3; pass++) for (const e of edges) {
      if (e.dead || e.cls !== 2) continue;
      if ((e.a.e.length === 1 || e.b.e.length === 1) && polyLen(e.pts) < 34) unlink(e);
    }
    // two junctions a few metres apart are one junction
    for (const e of edges) {
      if (e.dead || e.a === e.b || e.a.e.length < 3 || e.b.e.length < 3 || polyLen(e.pts) > 24 || e.cls === 0) continue;
      if (e.a.fix && e.b.fix) continue;
      const fx = e.a.fix ? e.a : e.b.fix ? e.b : null, m = fx ? { x: fx.x, y: fx.y } : { x: QP((e.a.x + e.b.x) / 2), y: QP((e.a.y + e.b.y) / 2) }, keep = fx || e.a, gone = keep === e.a ? e.b : e.a;
      unlink(e);
      keep.x = m.x; keep.y = m.y;
      for (const q of gone.e.slice()) { if (q.a === gone) q.a = keep; if (q.b === gone) q.b = keep; keep.e.push(q); }
      gone.e.length = 0;
      for (const q of keep.e) {
        if (q.a === keep) q.pts[0] = [m.x, m.y];
        if (q.b === keep) q.pts[q.pts.length - 1] = [m.x, m.y];
      }
    }
    // some of the side streets that join two bigger roads carry traffic between them, and are
    // built wider for it
    for (const e of edges) {
      if (e.dead || e.cls !== 2) continue;
      const big = n => n.e.some(q => q.cls < 2);
      if (big(e.a) && big(e.b) && polyLen(e.pts) > 40 && r() < 0.5) { e.w = Math.round(L(8, 9) * 2) / 2; e.cls = 1; }
    }
    return { nodes: nodes.filter(n => n.e.length), edges: edges.filter(e => !e.dead) };
  }

  // The town's road markings, part of the town. Streets that carry straight on through a junction
  // are one road and share one paint; that road has priority there, its lines run on across the
  // junction, and the streets that meet it stop at a line. Crossings go where a town needs them.
  // None of this knows where any lap goes: a race drives over the paint the town already has.
  function roadMarks(net, seed) {
    const r = U.rng(seed);
    const up = new Map(), find = e => { let q = e; while (up.get(q) !== q) q = up.get(q); return q; };
    for (const e of net.edges) up.set(e, e);
    const heading = (n, e) => { const P = e.a === n ? e.pts : e.pts.slice().reverse(), q = P[Math.min(2, P.length - 1)]; return Math.atan2(q[1] - n.y, q[0] - n.x); };
    for (const n of net.nodes) {
      n.through = n.e.length === 2 && n.e[0] !== n.e[1] ? [n.e[0], n.e[1]] : null;
      let best = n.through ? Infinity : -1;
      for (let i = 0; i < n.e.length; i++) for (let j = i + 1; j < n.e.length; j++) {
        const a = n.e[i], b = n.e[j];
        if (a === b || Math.abs(U.wrapAngle(heading(n, a) - heading(n, b))) < 2.65 || Math.abs(a.w - b.w) > 2.2) continue;
        const sc = (4 - Math.max(a.cls, b.cls)) * 100 + a.w + b.w;
        if (sc > best) { best = sc; n.through = [a, b]; }
      }
      if (n.through) { const a = find(n.through[0]), b = find(n.through[1]); if (a !== b) up.set(a, b); }
    }
    const marks = new Map();
    for (const e of net.edges) {
      const k = find(e);
      if (!marks.has(k)) marks.set(k, { type: r(), mid: (r() - 0.5) * (e.w >= 9 ? 1.5 : 0.35), edge: r() < 0.42, bays: r() < 0.45 ? (r() < 0.5 ? -1 : 1) : 0 });
      e.mark = marks.get(k); e.zeb = [false, false];
    }
    for (const n of net.nodes) {
      if (n.e.length < 3) continue;
      for (const e of n.e) {
        const main = n.through && n.through.includes(e), end = e.a === n ? 0 : 1;
        if (e.w >= 6 && r() < (main ? 0.14 : 0.4)) e.zeb[end] = true;
      }
    }
  }

  // The roads wide enough to race on, as a planar map: its faces are the big blocks between them,
  // and the boundary of any solid group of faces is a loop along streets that never crosses or
  // touches itself. That is what a lap of a town is. Half edges keep their face on the left.
  function raceMap(net, minW = 7.9) {
    const alive = new Set(net.edges.filter(e => e.w >= minW));
    for (let again = true; again;) {
      again = false;
      for (const e of alive) {
        const deg = n => n.e.filter(q => alive.has(q)).length;
        if (deg(e.a) < 2 || deg(e.b) < 2) { alive.delete(e); again = true; }
      }
    }
    const hs = [], out = new Map();
    for (const e of alive) {
      const f = { e, from: e.a, to: e.b, pts: e.pts }, b = { e, from: e.b, to: e.a, pts: e.pts.slice().reverse() };
      f.twin = b; b.twin = f; hs.push(f, b);
      for (const h of [f, b]) {
        const p = h.pts[Math.min(2, h.pts.length - 1)];
        h.ang = Math.atan2(p[1] - h.from.y, p[0] - h.from.x);
        if (!out.has(h.from)) out.set(h.from, []);
        out.get(h.from).push(h);
      }
    }
    for (const a of out.values()) a.sort((p, q) => p.ang - q.ang);
    for (const h of hs) { const a = out.get(h.to), k = a.indexOf(h.twin); h.next = a[(k - 1 + a.length) % a.length]; }
    const faces = [];
    for (const h0 of hs) {
      if (h0.face != null) continue;
      const f = { hs: [], area: 0 };
      let h = h0, guard = 0;
      do {
        h.face = faces.length; f.hs.push(h);
        for (let k = 0; k < h.pts.length - 1; k++) f.area += h.pts[k][0] * h.pts[k + 1][1] - h.pts[k + 1][0] * h.pts[k][1];
        h = h.next;
      } while (h !== h0 && ++guard < 5000);
      f.area /= 2; faces.push(f);
    }
    return { hs, faces, ok: f => faces[f].area > 2000 && faces[f].area < 900000 };
  }
  // the loop round a set of faces, if it is one simple loop: { hs, pts, len }
  function loopOf(M, set) {
    const bd = [], from = new Map();
    for (const f of set) for (const h of M.faces[f].hs) if (!set.has(h.twin.face)) { if (from.has(h.from)) return null; from.set(h.from, h); bd.push(h); }
    if (!bd.length) return null;
    const hs = []; let h = bd[0], guard = 0;
    do { hs.push(h); h = from.get(h.to); } while (h && h !== bd[0] && ++guard < 2000);
    if (!h || hs.length !== bd.length) return null;
    const pts = [];
    for (const q of hs) for (let k = 0; k < q.pts.length - 1; k++) pts.push(q.pts[k]);
    pts.push(pts[0]);
    return { hs, pts, len: polyLen(pts) };
  }
  // Laps worth racing: a block grown outward from a long road. The loop is judged only as what it
  // is, a drive round some streets: long enough, with a straight to start on, and no corner a car
  // could not get round; a good one has plenty of corners and climbs the hill.
  function lapsOf(net, T, r, st) {
    const M = raceMap(net), found = [], usable = M.faces.map((f, k) => k).filter(M.ok);
    if (!usable.length) return found;
    const neigh = f => { const o = new Set(); for (const h of M.faces[f].hs) if (h.twin.face !== f && M.ok(h.twin.face)) o.add(h.twin.face); return [...o]; };
    const judge = lp => {
      if (lp.len < st.len[0] || lp.len > st.len[1]) return -1;
      let sharp = 0, turns = 0, zmin = Infinity, zmax = -Infinity;
      const n = lp.hs.length;
      for (let k = 0; k < n; k++) {
        const a = lp.hs[k], b = lp.hs[(k + 1) % n], p = a.pts[Math.max(0, a.pts.length - 3)], q = a.pts[a.pts.length - 1], c = b.pts[Math.min(2, b.pts.length - 1)];
        const t = Math.abs(U.wrapAngle(Math.atan2(c[1] - q[1], c[0] - q[0]) - Math.atan2(q[1] - p[1], q[0] - p[0])));
        if (t > 2.6) return -1;
        if (t > 0.5) turns++;
        if (t > 1.2) sharp++;
        zmin = Math.min(zmin, T.H(q[0], q[1])); zmax = Math.max(zmax, T.H(q[0], q[1]));
      }
      if (turns < 7) return -1;
      const hill = Math.min(1, (zmax - zmin) / 40);
      const area = Math.abs(lp.pts.reduce((s, p, k) => { const q = lp.pts[(k + 1) % lp.pts.length]; return s + p[0] * q[1] - q[0] * p[1]; }, 0)) / 2;
      const fill = area / (lp.len * lp.len / (4 * Math.PI));   // a thin, winding shape over a plain ring
      let main = 0; for (const h of lp.hs) if (h.e.cls === 0) main += polyLen(h.pts);
      const perKm = turns / (lp.len / 1000);
      return 2 * hill + 3 * main / lp.len - Math.abs(perKm - 6) * 0.4 + Math.min(sharp, 8) / 8 - Math.abs(fill - 0.4) * 3 + 4;
    };
    for (let run = 0; run < 90; run++) {
      const set = new Set([usable[Math.floor(r() * usable.length)]]);
      for (let g = 0; g < 40; g++) {
        const lp = loopOf(M, set);
        if (lp) {
          if (lp.len > st.len[1]) break;
          const sc = judge(lp);
          if (sc > 0) found.push({ lp, sc: sc + r() * 0.3 });
        }
        const edge = []; for (const f of set) for (const q of neigh(f)) if (!set.has(q)) edge.push(q);
        if (!edge.length) break;
        const add = edge[Math.floor(r() * edge.length)];
        set.add(add);
        if (!loopOf(M, set)) { set.delete(add); if (r() < 0.3) break; }
      }
    }
    found.sort((p, q) => q.sc - p.sc);
    const seen = new Set(), best = [];
for (const f of found) { const k = Math.round(f.lp.len); if (seen.has(k)) continue; seen.add(k); best.push(f.lp); if (best.length >= 6) break; }
    return best;
  }
  // Version 3 of the town's lap (ids ending -3). Held against the real street circuits (Baku,
  // Jeddah, Marina Bay, Miami, Las Vegas, Madrid, Monaco) the first choice's laps were half
  // their length and ringed a few blocks, out and back like the teeth of a comb. Organisers
  // string a seafront and an avenue together instead. So this lap is laid, not searched for: it
  // takes the seafront for a kilometre and a half or more (the quays round the basin and the
  // boulevard along the open coast) and comes back the cheapest way through the streets behind,
  // where a metre of narrow or winding street costs more than a metre of avenue, a turn at a
  // junction costs as much as a block, and the streets right behind the seafront are left
  // alone. Some laps are sent up through a point in the old streets on the hill on the way
  // back, which gives the cluster of tight corners every real one has. The laps found are
  // scored as drives: length, a long unbroken run, about three and a half corners a kilometre,
  // few U turns.
  // (sixth layout: a town lap's character. Street circuits split into slow old-town laps, Monaco and
  // Marina Bay, and fast boulevard ones, Baku, Jeddah, Las Vegas, whose longest flat-out run is 1.9 to
  // 2.2 km: 'boulevard' prices narrow and winding streets up and wants fewer corners and longer
  // straights of the lap, 'oldtown' the reverse; none is the third layout's balance)
  const TOWN6 = {
    boulevard: { n7: 1.6, n9: 0.8, cls0: 0.35, tw: 140, hill: 1, perKm: 2.6, longK: 1200 },
    oldtown: { n7: 0.3, n9: 0, cls0: 0.2, tw: 45, hill: 0.5, perKm: 4.3, longK: 800 },
  };
  function lapsOf3(net, T, r, st, mode) {
    const TM = (mode && TOWN6[mode]) || { n7: 0.9, n9: 0.3, cls0: 0.2, tw: 70, hill: 1, perKm: 3.5, longK: 800 };
    // (the streets a lap takes are widened for it, so every street but a lane may carry it: the
    // wide ones behind the seafront are often not joined to each other except by narrower ones)
    const M = raceMap(net, 5), out = new Map(), found = [];
    for (const h of M.hs) { let a = out.get(h.from); if (!a) out.set(h.from, a = []); a.push(h); }
    // the seafront in order, west to east (the coast road was laid that way and only cut since)
    const fw = new Map(), tos = new Set();
    for (const h of M.hs) if (h.e.kind === 'coast' && h.pts === h.e.pts && h.from !== h.to) { fw.set(h.from, h); tos.add(h.to); }
    let chain = [];
    for (const [n0, h0] of fw) {
      if (tos.has(n0)) continue;
      const c = [];
      for (let h = h0, guard = 0; h && guard < 600; h = fw.get(h.to), guard++) c.push(h);
      if (c.length > chain.length) chain = c;
    }
    if (chain.length < 3) return found;
    const hd = (p, q) => Math.atan2(q[1] - p[1], q[0] - p[0]);
    const cost = new Map();
    for (const h of M.hs) {
      if (cost.has(h.e)) continue;
      const P = h.e.pts, l = polyLen(P), mid = P[P.length >> 1], inl = T.inland(mid[0], mid[1]);
      let tw = 0;
      for (let k = 2; k < P.length; k++) tw += Math.abs(U.wrapAngle(hd(P[k - 1], P[k]) - hd(P[k - 2], P[k - 1])));
      cost.set(h.e, l * (1 + (h.e.w < 7.9 ? TM.n7 : h.e.w < 9 ? TM.n9 : 0) - (h.e.cls === 0 ? TM.cls0 : 0) + (inl < 120 ? 2 : 0) + (inl > 460 ? TM.hill : 0)) + TM.tw * tw);
    }
    const turn = (a, b) => { const p = a.pts[Math.max(0, a.pts.length - 3)], q = a.pts[a.pts.length - 1], c = b.pts[Math.min(2, b.pts.length - 1)]; return Math.abs(U.wrapAngle(hd(q, c) - hd(p, q))); };
    const tc = t => (t < 0.3 ? 0 : 80 + 180 * Math.min(1, t / 1.6));
    // the cheapest way from the end of `first` to `dst`, entering no node of `ban`, such that
    // the lap can turn onto `after` there (Dijkstra over the streets as driven, so turns count)
    const route = (first, dst, ban, after) => {
      const dist = new Map(), prev = new Map(), heap = [];
      const push = (d, h) => { heap.push([d, h]); for (let i = heap.length - 1; i > 0;) { const p = (i - 1) >> 1; if (heap[p][0] <= heap[i][0]) break; const t = heap[p]; heap[p] = heap[i]; heap[i] = t; i = p; } };
      const pop = () => {
        const top = heap[0], last = heap.pop();
        if (heap.length) { heap[0] = last; for (let i = 0; ;) { const l = 2 * i + 1, q = l + 1; let m = i; if (l < heap.length && heap[l][0] < heap[m][0]) m = l; if (q < heap.length && heap[q][0] < heap[m][0]) m = q; if (m === i) break; const t = heap[m]; heap[m] = heap[i]; heap[i] = t; i = m; } }
        return top;
      };
      const step = (d, h) => {
        for (const g of out.get(h.to) || []) {
          if (g === h.twin || ban.has(g.to) || g.to === h.to) continue;
          const t = turn(h, g);
          if (t > 2.6) continue;
          const nd = d + cost.get(g.e) + tc(t);
          if (!(nd >= dist.get(g))) { dist.set(g, nd); prev.set(g, h); push(nd, g); }
        }
      };
      step(0, first);
      while (heap.length) {
        const top = pop(), d = top[0], h = top[1];
        if (d > dist.get(h)) continue;
        if (h.to === dst) {
          if (after && turn(h, after) > 2.6) continue;
          const path = [];
          for (let q = h; q && q !== first; q = prev.get(q)) path.push(q);
          return path.reverse();
        }
        step(d, h);
      }
      return null;
    };
    // the score of a lap as a drive (its heading read every 16 m, so a bend inside a street
    // counts as much as a turn at a junction)
    const judge = lp => {
      if (lp.len < Math.max(st.len[0], 3400) || lp.len > st.len[1]) return -1;
      let zmin = Infinity, zmax = -Infinity;
      for (const h of lp.hs) { const q = h.pts[h.pts.length - 1], z = T.H(q[0], q[1]); zmin = Math.min(zmin, z); zmax = Math.max(zmax, z); }
      const P = lp.pts, sx = [], sy = [];
      let left = 0;
      for (let i = 1; i < P.length; i++) {
        const dx = P[i][0] - P[i - 1][0], dy = P[i][1] - P[i - 1][1], l = Math.hypot(dx, dy);
        for (; left < l; left += 16) { sx.push(P[i - 1][0] + dx * left / l); sy.push(P[i - 1][1] + dy * left / l); }
        left -= l;
      }
      const m = sx.length, tn = new Float64Array(m);
      let ph = Math.atan2(sy[0] - sy[m - 1], sx[0] - sx[m - 1]);
      for (let i = 0; i < m; i++) { const j = (i + 1) % m, h = Math.atan2(sy[j] - sy[i], sx[j] - sx[i]); tn[i] = U.wrapAngle(h - ph); ph = h; }
      // corners: runs of samples turning the same way, the walk started where the road is straight
      let st0 = 0;
      for (let i = 0; i < m; i++) if (Math.abs(tn[i]) < 0.05) { st0 = i; break; }
      const cor = [];
      let cur = null;
      for (let q = 0; q <= m; q++) {
        const t = q < m ? tn[(st0 + q) % m] : 0;
        if (Math.abs(t) > 0.1 && cur && Math.sign(t) === cur.sg) { cur.a += t; cur.e = q; }
        else { if (cur) cor.push(cur); cur = Math.abs(t) > 0.1 ? { sg: Math.sign(t), a: t, s: q, e: q } : null; }
      }
      let turns = 0, uturns = 0, longest = 0, last = null, first = null, prev = null;
      for (const c of cor) {
        const a = Math.abs(c.a);
        if (a > 0.5) turns++;
        if (a > 0.52) { if (last != null) longest = Math.max(longest, (c.s - last) * 16); else first = c.s; last = c.e; }
        if (a > 2.6) uturns++;
        else if (a > 1.22) { if (prev && prev.sg === c.sg && (c.s - prev.e) * 16 < 150) { uturns++; prev = null; } else prev = c; }
        else if (a > 0.5) prev = null;
      }
      if (last != null) longest = Math.max(longest, (first + m - last) * 16);
      if (turns < 7 || uturns > 3) return -1;
      const perKm = turns / (lp.len / 1000);
      return 2 * Math.min(1, (zmax - zmin) / 40) - Math.abs(perKm - TM.perKm) * 0.5 - Math.max(0, uturns - 2) * 1.2 + 2.5 * Math.min(1, longest / TM.longK) + 2 * U.clamp((lp.len - 3400) / 1200, 0, 1) + 4;
    };
    const nodes = [chain[0].from].concat(chain.map(h => h.to)), cum = [0];
    for (const h of chain) cum.push(cum[cum.length - 1] + polyLen(h.pts));
    const m = chain.length, inl = n => T.inland(n.x, n.y);
    // points in the old streets on the hill a lap may be sent through
    const vias = [...out.keys()].filter(n => { const u = inl(n); return u > 240 && u < 470; });
    // the seafront from its east end, or a junction or two short of it, back to each junction
    // west of there in turn that leaves 1200 m of it or more: the longest first, and once one
    // has a way back the next is taken 350 m shorter, three for each east end
    for (const jb of [m, m - 1, m - 2]) for (let ia = 0, got = 0, next = Infinity; ia < jb && got < 3; ia++) {
      const fl = cum[jb] - cum[ia];
      if (fl < 1200) break;
      if (fl > 2800 || fl > next) continue;
      const A = nodes[ia], B = nodes[jb], front = chain.slice(ia, jb), ban = new Set(nodes.slice(ia, jb + 1));
      ban.delete(A);
      const back = [];
      { const p = route(front[front.length - 1], A, ban, front[0]); if (!p) continue; back.push(p); got++; next = fl - 350; }
      // (through the old streets: up to a point well away from both ends, then down again by
      // streets the way up did not use)
      const far = vias.filter(n => Math.hypot(n.x - A.x, n.y - A.y) > 350 && Math.hypot(n.x - B.x, n.y - B.y) > 350);
      for (let k = 0; k < 1 && far.length; k++) {
        const V = far[Math.floor(r() * far.length)], ban1 = new Set(ban);
        ban1.add(A);
        const up = route(front[front.length - 1], V, ban1, null);
        if (!up || !up.length) continue;
        const ban2 = new Set(ban);
        for (const h of up) ban2.add(h.from);
        const down = route(up[up.length - 1], A, ban2, front[0]);
        if (down) back.push(up.concat(down));
      }
      for (const p of back) {
        // one simple loop: no junction met twice
        const hs = front.concat(p), at = new Set();
        let simple = true;
        for (const h of hs) { if (at.has(h.to)) { simple = false; break; } at.add(h.to); }
        if (!simple) continue;
        const pts = [];
        for (const q of hs) for (let k = 0; k < q.pts.length - 1; k++) pts.push(q.pts[k]);
        pts.push(pts[0]);
        const lp = { hs, pts, len: polyLen(pts) }, sc = judge(lp);
        if (sc > 0) found.push({ lp, sc });
      }
    }
    found.sort((p, q) => q.sc - p.sc);
    const lens = new Set(), best = [];
    for (const f of found) { const k = Math.round(f.lp.len); if (lens.has(k)) continue; lens.add(k); best.push(f.lp); if (best.length >= 6) break; }
    return best;
  }
  // A lap's corners, for the track builder: each junction's radius is what fits inside the
  // streets that meet there, so the racing road stays on the road.
  function lapVertices(lp) {
    const v = routeVertices(lp.pts), ends = lp.hs.map((h, k) => ({ x: h.to.x, y: h.to.y, w: Math.min(h.e.w, lp.hs[(k + 1) % lp.hs.length].e.w) }));
    for (const p of v) {
      if (p[3] < 0.5) continue;
      let w = 0, bd = 40;
      for (const q of ends) { const d = Math.hypot(q.x - p[0], q.y - p[1]); if (d < bd) { bd = d; w = q.w; } }
      if (w) p[2] = Math.min(p[2], Math.max(9, w / 2 + 6));
    }
    return v;
  }
  // The circuit's limits are the kerbs of the streets it runs on: every sample looks out to each
  // side until it leaves those streets. Past a junction that is the line of the kerb carried across
  // the mouth of the side road, where the barrier runs.
  function streetLimits(tr, lp, xf) {
    const N = tr.N, CELL = 16, grid = new Map(), segs = [];
    let s = 0;
    for (const h of lp.hs) for (let k = 0; k < h.pts.length - 1; k++) {
      const a = xf.toWorld(h.pts[k]), b = xf.toWorld(h.pts[k + 1]), l = Math.hypot(b[0] - a[0], b[1] - a[1]);
      const q = { a, b, l, ux: (b[0] - a[0]) / (l || 1), uy: (b[1] - a[1]) / (l || 1), R: h.e.w / 2, s };
      s += l; segs.push(q);
      for (let t = 0; t <= l; t += 8) { const c = Math.floor((a[0] + q.ux * t) / CELL) + ',' + Math.floor((a[1] + q.uy * t) / CELL); if (!grid.has(c)) grid.set(c, []); grid.get(c).push(q); }
    }
    const total = s;
    const inside = (x, y) => {
      const c0 = Math.floor(x / CELL), c1 = Math.floor(y / CELL);
      for (let i = -2; i <= 2; i++) for (let j = -2; j <= 2; j++) for (const q of grid.get((c0 + i) + ',' + (c1 + j)) || []) {
        const dx = x - q.a[0], dy = y - q.a[1], t = U.clamp(dx * q.ux + dy * q.uy, 0, q.l);
        if (Math.hypot(dx - q.ux * t, dy - q.uy * t) < q.R) return true;
      }
      return false;
    };
    void total;
    for (const side of [0, 1]) {
      const sg = side ? 1 : -1, b = new Float64Array(N);
      for (let i = 0; i < N; i++) {
        let d = tr.hwA[i] - 0.4;
        while (d < 40 && inside(tr.x[i] + tr.nx[i] * sg * d, tr.y[i] + tr.ny[i] * sg * d)) d += 0.3;
        b[i] = Math.max(tr.hwA[i] + 0.3, d - 0.7);
      }
      // on the inside of a tight bend the wall may not stand out past two thirds of the bend's
      // radius: beyond its centre the offset line folds back on itself, and the wall, its kerb and
      // the pavement behind it would be drawn as a crumpled loop (a junction's mouth at a hairpin)
      const fold = i => { let c = 0; for (let q = -3; q <= 3; q++) c = Math.max(c, tr.kap[(i + q + N) % N] * sg); return c > 1e-4 ? Math.max(tr.hwA[i] + 0.3, 0.65 / c) : 1e9; };
      const lim = new Float64Array(N); for (let i = 0; i < N; i++) { lim[i] = fold(i); b[i] = Math.min(b[i], lim[i]); }
      // the wall has no steps: it closes in on the road no faster than it can bend, both ways round
      for (let pass = 0; pass < 2; pass++) {
        for (let i = 0; i < N; i++) b[(i + 1) % N] = Math.min(b[(i + 1) % N], b[i] + 0.45 * tr.ds);
        for (let i = N - 1; i >= 0; i--) b[i] = Math.min(b[i], b[(i + 1) % N] + 0.45 * tr.ds);
      }
      for (let i = 0; i < N; i++) b[i] = Math.max(b[i], tr.hwA[i] + 0.3);
      // a light smoothing; the pit lane's opening is left as built
      for (let i = 0; i < N; i++) {
        let m = 0; for (let q = -2; q <= 2; q++) m += b[(i + q + N) % N];
        const v = Math.min(m / 5, lim[i]);
        if (isNaN(tr.pit.off[i])) { tr.barr[side][i] = v; if (tr.barrG) tr.barrG[side][i] = v; tr.runT[side][i] = F1.SURF.TARMAC; tr.runW[side][i] = Math.max(0, v - tr.hwA[i]); }
      }
    }
  }

  // ---------- one candidate ----------
  const CITY3_MAX = 1650;
  // ---------- the road's width round the lap (sixth layout) ----------
  // Measured on the surveys of Sakhir, Monza and Monaco (E:/f1/env/variation/widths.js, the asphalt
  // between the white lines every 100 m): a real circuit is widest on its start straight and into
  // its first corner (Sakhir 16 to 23 m there, 12 to 14 elsewhere; COTA's first corner is wider
  // still; across the calendar the heaviest braking zones run 30 to 60 % over the lap's width), often narrower on its oldest stretches (Monza's back of the lap 8.3 m against 11 to 12 on
  // the straights), and a street circuit is as wide as each street it uses (Monaco 8.3 m up the hill,
  // 12 to 13 on the harbour front). Base widths: FIA grade one asks 12 m of a new circuit; older ones
  // run 10 to 12 (Monza, Imola, Spa), modern ones 13 to 16 (Yas Marina, Shanghai, Lusail).
  const WID6 = { park: [12, 15], mountain: [11, 14], modern: [13, 16], classic: [12, 15] };
  // (seventh layout, 2026-12-15: the grassland styles narrower, as the old circuits they stand for
  // are. The FIA's licensed widths: Monza, Spa, Suzuka, Imola, Zandvoort 10 m, Silverstone and the
  // Red Bull Ring 12; Tilke's circuits 12 to 15, kept. Everything else as the sixth)
  const WID7 = { park: [11, 13], mountain: [10, 12.5], modern: [13, 16], classic: [10.5, 12] };
  function widthPlan6(r, tr, style, character, town, xf) {
    const N = tr.N, ds = tr.ds, L = tr.L, base = tr.w, R = (a, b) => a + (b - a) * r();
    const tw = new Float64Array(N).fill(base), idx = s => ((Math.round(s / ds) % N) + N) % N;
    const span = (s0, s1, f) => { for (let s = s0; s <= s1; s += ds) { const i = idx(s); tw[i] = f(tw[i]); } };
    if (town) {
      // each sample takes the width of the street it runs on, less a little room at the walls
      const segs = [];
      for (const h of town.lp.hs) for (let k = 0; k < h.pts.length - 1; k++) segs.push({ a: xf.toWorld(h.pts[k]), b: xf.toWorld(h.pts[k + 1]), h });
      const owner = new Array(N);
      for (let i = 0; i < N; i++) {
        let best = Infinity, who = null;
        for (const q of segs) {
          const ex = q.b[0] - q.a[0], ey = q.b[1] - q.a[1], l2 = ex * ex + ey * ey || 1, t = U.clamp(((tr.x[i] - q.a[0]) * ex + (tr.y[i] - q.a[1]) * ey) / l2, 0, 1);
          const d = Math.hypot(tr.x[i] - q.a[0] - ex * t, tr.y[i] - q.a[1] - ey * t);
          if (d < best) { best = d; who = q.h; }
        }
        owner[i] = who;
      }
      // (the grid and the pit straight: the street they stand on is at least 10.6 m, as before)
      for (let s = L - 300; s <= L + 140; s += ds) { const h = owner[idx(s)]; if (h) h.e.w = Math.max(h.e.w, 10.6); }
      for (let i = 0; i < N; i++) tw[i] = owner[i] ? U.clamp(owner[i].e.w - 0.6, 9, 13.5) : base;
    } else {
      const kap = tr.kap, bendAt = i => Math.abs(kap[i]) > 1 / 160;
      // the pit straight, wider most of the time
      if (r() < 0.75) { const w = base + R(1, 4); span(L - 320, L + 160, v => Math.max(v, w)); }
      // the first corner: the widest braking zone on the lap, one time in two
      let i1 = idx(170); for (let n = 0; n < N && !bendAt(i1); n++) i1 = (i1 + 1) % N;
      if (r() < 0.6) { const w = Math.min(21, base * R(1.25, 1.55)), s1 = i1 * ds; span(s1 - 150, s1 + 50, v => Math.max(v, w)); }
      // the other corners at the end of a long straight: a little wider, now and then
      for (let i = 0, run = 0; i < N; i++) {
        if (!bendAt(i)) { run += ds; continue; }
        if (run >= 450 && i !== i1 && r() < 0.35) { const w = Math.min(20, base * R(1.12, 1.35)), s1 = i * ds; span(s1 - 120, s1 + 30, v => Math.max(v, w)); }
        run = 0;
      }
      // an old, narrower stretch, away from the start and the first corner (parkland and hills)
      if (style !== 'modern' && r() < (character === 'technical' ? 0.7 : 0.5)) {
        const len = R(350, 900), s0 = R(300 + i1 * ds, L - 450 - len), w = Math.max(10, base - R(1, 2.2));
        if (s0 > i1 * ds + 100) span(s0, s0 + len, v => Math.min(v, w));
      }
    }
    // the widths as points round the lap: each run of one width held between two points, eased
    // into the next over up to 30 m (less on a short run)
    for (let i = 0; i < N; i++) tw[i] = Math.round(tw[i] * 2) / 2;
    let start = 0; while (start < N - 1 && tw[start] === tw[(start - 1 + N) % N]) start++;
    if (start === N - 1 && tw.every(v => v === tw[0])) return null;
    const runs = [];
    for (let q = 0; q < N;) {
      const i0 = (start + q) % N; let n = 1;
      while (q + n < N && tw[(start + q + n) % N] === tw[i0]) n++;
      runs.push({ i0, n, w: tw[i0] }); q += n;
    }
    // (runs under 20 m join the run before them: a street's mouth is not a width of its own)
    for (let k = runs.length - 1; k > 0; k--) if (runs[k].n * ds < 20) { runs[k - 1].n += runs[k].n; runs.splice(k, 1); }
    const pts = [];
    for (const u of runs) {
      const e = Math.min(30, u.n * ds / 4) / ds;
      pts.push([+(((u.i0 + e) % N) / N).toFixed(5), u.w], [+(((u.i0 + u.n - e) % N) / N).toFixed(5), u.w]);
    }
    pts.sort((a, b) => a[0] - b[0]);
    return pts;
  }
  function candidate(r, seed, style, lv) {
    // (ninth layout, mountain only: the lap on a valley side, site9, with its own grades and banks)
    const v9 = style === 'mountain' && lv >= 9, st = v9 ? MTN9 : STYLES[style];
    // (the classic style is laid out as the third layout always; from the seventh only its width differs)
    const w7 = lv >= 7;
    if (style === 'classic' && lv > 3) lv = 3;
    let lay, s0, town = null, m = 1, xf = null, townMode = null;
    if (style === 'city') {
      const T = cityTerrain(r, lv), net = roadSystem(T, r, lv);
      if (!net) return { fail: 'shore road' };
      roadMarks(net, T.s + 77);
      if (lv >= 6) { const x = r(); townMode = x < 0.35 ? 'boulevard' : x < 0.7 ? 'oldtown' : null; }
      const laps = lv >= 3 ? lapsOf3(net, T, r, st, townMode) : lapsOf(net, T, r, st);
      if (!laps.length) return { fail: 'no lap in the streets' };
      m = r() < 0.5 ? 1 : -1;
      const ang = r() * 2 * Math.PI, ca = Math.cos(ang), sa = Math.sin(ang);
      xf = { toWorld: p => [ca * m * p[0] - sa * p[1], sa * m * p[0] + ca * p[1]], toLocal: (x, y) => [(ca * x + sa * y) * m, -sa * x + ca * y] };
      // the first lap with a long enough easy stretch to line a grid up on: 240 m behind the line
      // and 90 ahead of it with no real corner
      for (const lp of laps) {
        // (a town races on the streets wide enough for it: the ones a lap uses are its broad ones)
        const was = lp.hs.map(h => h.e.w);
        // (from the sixth layout the lap keeps its narrower streets, 9.6 m and up, as Monaco runs
        // 8 to 13 m between its kerbs; the grid's stretch is widened once it is known: widthPlan6)
        for (const h of lp.hs) h.e.w = Math.max(h.e.w, lv >= 6 ? 9.6 : 10.6);
        const vt0 = lapVertices(lp), n = vt0.length, ls = [];
        let tot = 0;
        for (let k = 0; k < n; k++) { const l = Math.hypot(vt0[(k + 1) % n][0] - vt0[k][0], vt0[(k + 1) % n][1] - vt0[k][1]); ls.push(l); tot += l; }
        // from every vertex, the turning met within the window round a point part way along it
        let best = null;
        for (let k = 0; k < n; k++) {
          let s0 = 0, turn = 0;
          for (let q = 1; q < n && s0 < 330; q++) { s0 += ls[(k + q - 1) % n]; if (s0 < 330) turn += Math.abs(vt0[(k + q) % n][3] * 1) * (vt0[(k + q) % n][3] > 0.35 ? 3 : 1); }
          if (!best || turn < best.turn) best = { k, turn };
        }
        if (!best || best.turn > 0.42) { lp.hs.forEach((h, k) => { h.e.w = was[k]; }); continue; }
        // the line 240 m on from the start of that stretch
        let i = best.k, left = 240;
        while (left > ls[i % n]) { left -= ls[i % n]; i++; }
        const j = i % n, vt = vt0.slice(j).concat(vt0.slice(0, j));
        lay = { v: vt.slice(1).concat([vt[0]]).map(q => { const w = xf.toWorld(q); return [Math.round(w[0] * 10) / 10, Math.round(w[1] * 10) / 10, q[2]]; }), startAt: Math.max(0.02, Math.min(0.95, left / ls[j])), pitSides: [1, -1], lp };
        void tot;
        break;
      }
      if (!lay) return { fail: 'no straight' };
      if (lv >= 6) lay.character = townMode === 'boulevard' ? 'power' : townMode === 'oldtown' ? 'technical' : 'balanced';
      town = { T, net, lp: lay.lp };
      {
        const lapE = new Set(lay.lp.hs.map(h => h.e)), mouths = [];
        let s = 0;
        lay.lp.hs.forEach(h => {
          const n = h.to, a = h.pts[Math.max(0, h.pts.length - 3)], b = h.pts[h.pts.length - 1];
          s += polyLen(h.pts);
          for (const e of n.e) {
            if (lapE.has(e)) continue;
            const q = e.a === n ? e.pts[Math.min(2, e.pts.length - 1)] : e.pts[Math.max(0, e.pts.length - 3)];
            mouths.push({ s, e, side: Math.sign((b[0] - a[0]) * (q[1] - b[1]) - (b[1] - a[1]) * (q[0] - b[0])) });
          }
        });
        mouths.sort((p, q) => p.s - q.s);
        const last = {};
        for (const m0 of mouths) {
          const o = last[m0.side];
          if (o != null && m0.s - o < 30 && m0.e.cls >= 2) { m0.e.drop = true; continue; }
          last[m0.side] = m0.s;
        }
        for (const e of net.edges) if (e.drop) { e.a.e.splice(e.a.e.indexOf(e), 1); e.b.e.splice(e.b.e.indexOf(e), 1); }
        net.edges = net.edges.filter(e => !e.drop);
      }
    } else {
      lay = openLayout(r, style, st, lv);
      if (lay.fail) return { fail: lay.fail };
      let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
      for (const p of lay.v) { x0 = Math.min(x0, p[0]); y0 = Math.min(y0, p[1]); x1 = Math.max(x1, p[0]); y1 = Math.max(y1, p[1]); }
      s0 = v9 ? site9(r, [x0, y0, x1, y1], lay) : site(r, style, [x0, y0, x1, y1], lv);
    }
    let width = Math.round(U.lerp(st.width[0], st.width[1], r()));
    // (sixth layout: an open circuit's width from its style and character, measured on real ones)
    if ((lv >= 6 || w7) && !town) { const WD = w7 ? WID7 : WID6, Wd = WD[style] || WD.park, t = lay.character === 'technical' ? -1 : 0; width = Math.round((Wd[0] + t + (Wd[1] - Wd[0]) * r()) * 2) / 2; }
    if (town) width = Math.min(width, Math.max(7.8, Math.min(...town.lp.hs.map(h => h.e.w)) - 0.6));
    const look = st.looks[Math.floor(r() * st.looks.length)];
    const city = style === 'city';
    const def = {
      id: 'gen2-' + style + '-' + seed, gen2: true, seed: seed % 100000 + 101, gen: seed, style: city ? 'street' : style === 'mountain' || style === 'classic' ? 'park' : style,
      style2: style, name: F1.TrackGen._word(r) + ' ' + (city ? 'Harbour Circuit' : style === 'mountain' ? 'Mountain Circuit' : style === 'modern' ? 'Grand Prix Circuit' : 'Park'),
      width, look, startAt: city ? +lay.startAt.toFixed(3) : 0.55, v: lay.v,
      pit: city ? { side: 1, entry: -200, exit: 140, offset: 15, lane: 9 } : { side: 1, entry: -400, exit: 240, offset: 22, lane: 12 },
      terrain: { amp: 0, wl: 1000, bank: city ? 0.012 : 0.03 },
    };
    // (sixth layout, open circuits: how its run-off is surfaced and how much room it has, js/tracks.js)
    if (lv >= 6 && !city) {
      const x = r(), ch = lay.character, R = (a, b) => a + (b - a) * r();
      def.runoff = style === 'modern' ? (x < 0.55 ? 'tarmac' : 'mixed') : x < 0.45 ? 'gravel' : x < 0.85 ? 'mixed' : 'tarmac';
      def.room = +(ch === 'technical' ? R(0.7, 0.95) : ch === 'power' ? R(1.05, 1.4) : R(0.85, 1.2)).toFixed(2);
      const y = r();
      def.crowd = style === 'modern' || ch === 'power' ? (y < 0.45 ? 'big' : y < 0.85 ? 'normal' : 'sparse') : ch === 'technical' || style === 'mountain' ? (y < 0.4 ? 'sparse' : y < 0.85 ? 'normal' : 'big') : (y < 0.25 ? 'sparse' : y < 0.75 ? 'normal' : 'big');
    }
    // (eighth layout, open circuits: no two pit lanes alike. Measured on nine surveyed circuits the lane
    // leaves 40 to 360 m before the line and rejoins 140 to 500 m after it, runs 520 to 860 m, puts the
    // boxes 12 to 31 m out, and splits off and merges back over anything from a few metres to over a
    // hundred. Drawn from its own stream so the rest of the circuit is the one layout 8 gave before;
    // a lane that is not clear falls back to the standard one)
    const pits = [def.pit]; let pq = null;
    if (lv >= 8 && !city) {
      let h = (seed * 2654435761 + 977 + style.length * 40503 + style.charCodeAt(0) * 7919) >>> 0; const q = () => { h = (h + 0x6D2B79F5) >>> 0; let t = h; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
      const Q = (a, b) => a + (b - a) * q(), entry = -Math.round(Q(60, 380)), exit = Math.round(Math.max(Q(140, 500), 540 + entry + Q(0, 260)));
      const pp = { side: 1, entry, exit, offset: Math.round(Q(13, 26) * 2) / 2, lane: 12, bIn: Math.round(Q(55, 150)), bOut: Math.round(Q(60, 170)) };
      // (the boxes take the last 200 m before the line, so the speed limit has to start well before them:
      // a lane that left the track 190 m out had cars braking from race speed into the first box)
      pp.entry = Math.min(pp.entry, -Math.round(260 + 0.7 * pp.bIn)); pp.exit = Math.max(pp.exit, 540 + pp.entry + 200);
      pits.unshift(pp); pq = q;
    }
    // build with each pit side and keep the one whose lane is clear
    let tr = null, why = 'build';
    found: for (const pp of pits) for (const side of lay.pitSides) {
      def.pit = Object.assign({}, pp, { side });
      try { tr = F1.Tracks.build(def); } catch (e) { tr = null; why = 'build: ' + e.message; continue; }
      if (pitClear(tr, city ? 12 : 30)) break found;
      tr = null; why = 'pit lane';
    }
    if (!tr) return { fail: why };
    // (about four lanes in nine swing out past their boxes for a stretch, each for a reason the map
    // shows: pitSwing; decided on the circuit as first built, in place for the build to the width plan)
    if (pq && def.pit.bIn && pq() < 0.45) { const sw = pitSwing(tr, def.pit, pq, s0 && s0.H); if (sw) { if (sw.entry != null) def.pit.entry = sw.entry; if (sw.exit != null) def.pit.exit = sw.exit; delete sw.entry; delete sw.exit; def.pit.swing = sw; } }
    // the road's width round the lap (sixth layout): built once at one width to find where its
    // straights, corners and streets are, then again to the plan
    if (lv >= 6) {
      def.widths = widthPlan6(r, tr, style, lay.character, town, xf);
      try { tr = F1.Tracks.build(def); } catch (e) { return { fail: 'build: ' + e.message }; }
      // (a swing whose lane is not clear is dropped: the lane it came from was)
      if (!pitClear(tr, city ? 12 : 30) && def.pit.swing) { const p0 = pits[0]; def.pit = Object.assign({}, p0, { side: def.pit.side }); delete def.pit.swing; try { tr = F1.Tracks.build(def); } catch (e) { return { fail: 'build: ' + e.message }; } }
      if (!pitClear(tr, city ? 12 : 30)) return { fail: 'pit lane' };
    }
    {
      const g = verify({ tr, st, style, lv, geomOnly: true });
      if (!g.ok) return { fail: g.fails[0].split(':')[0], detail: g.fails.join(' | ') };
    }
    // the circuit is the streets it runs on: the town's kerbs are its limits
    let role = null;
    if (city) {
      streetLimits(tr, town.lp, xf);
      for (const h of town.lp.hs) h.e.lap = true;
      const lapPt = town.lp.pts, kinds = e => (e.kind === 'coast' ? 'coast' : e.kind === 'boulevard' ? 'boulevard' : 'street');
      const S = { roads: town.net.edges.map(e => ({ pts: e.pts, w: e.w, kind: kinds(e), lap: !!e.lap, cls: e.cls === 0 ? 'primary' : e.cls === 1 ? 'secondary' : 'tertiary' })) };
      s0 = citySite(r, { T: town.T, S, plaza: lapPt[Math.floor(lapPt.length * 0.4)], rail: [], squares: [] }, xf);
      // (the graph itself, in the world, for the renderer's road mesh)
      const ids = new Map(); town.net.nodes.forEach((n, k) => ids.set(n, k));
      const eid = new Map(); town.net.edges.forEach((e, k) => eid.set(e, k));
      s0.net = { nodes: town.net.nodes.map(n => { const w = xf.toWorld([n.x, n.y]), th = n.through && eid.has(n.through[0]) && eid.has(n.through[1]) ? [eid.get(n.through[0]), eid.get(n.through[1])] : null; return { x: w[0], y: w[1], through: th }; }), edges: town.net.edges.map(e => ({ a: ids.get(e.a), b: ids.get(e.b), pts: e.pts.map(xf.toWorld), w: e.w, cls: e.cls, lap: !!e.lap, mark: e.mark, zeb: e.zeb })) };
      role = new Array(tr.N).fill('street');
    }
    // grade the road over the natural ground
    const raw = new Float64Array(tr.N);
    for (let i = 0; i < tr.N; i++) raw[i] = s0.H(tr.x[i], tr.y[i]);
    // a harbour town's quays and seafront stand a couple of metres above the water
    if (city) for (let i = 0; i < tr.N; i++) raw[i] = Math.max(raw[i], 2.5);
    const gr = grade(tr, raw, st, city ? 1 : lv);
    applyProfile(tr, gr.z, s0.H, st);
    tr.H2 = groundFn(tr, s0.H, st.slope, st.fill);
    tr.H = s0.H;          // the natural ground (the renderer's outer terrain)
    tr.waterY = null;     // a town's sea comes from its coastline, not the first generator's harbour
    const res = { def, tr, style, st, site: s0, raw, gl: gr.gl, speed: gr.v, seed, lv, features: lay.features || [], character: lay.character || null };
    // (the valley's land and what grows on it, for the renderer and the trees: see terrainInfo)
    if (v9) tr.mtn9 = s0.info;
    if (city) {
      res.city = { buildings: F1.roadOnly ? [] : cityBuildings(r, tr, s0), roads: s0.roads };
      // (version 3: no more buildings than the towns of the first version ever had; the ones
      // farthest from the lap go)
      if (lv >= 3 && res.city.buildings.length > CITY3_MAX) {
        const far = b => { let d = Infinity; for (let i = 0; i < tr.N; i += 8) d = Math.min(d, (tr.x[i] - b.poly[0][0]) ** 2 + (tr.y[i] - b.poly[0][1]) ** 2); return d; };
        res.city.buildings = res.city.buildings.map(b => [far(b), b]).sort((p, q) => p[0] - q[0]).slice(0, CITY3_MAX).map(p => p[1]);
      }
      // (after the buildings: the tunnel draws no dice, so a circuit's town stays as it was)
      const tunnel = cityTunnel(tr, s0);
      if (tunnel) for (let i = tunnel.i0; i <= tunnel.i1; i++) role[((i % tr.N) + tr.N) % tr.N] = 'tunnel';
      res.role = role;
      res.tunnel = tunnel;
    }
    tr.gen2 = res; // the town, the harbour and the tunnel, for the renderer
    return res;
  }
  // the profile replaces the first generator's topography (kept field names, so physics and
  // renderer read it unchanged)
  function applyProfile(tr, z, H, st) {
    const N = tr.N, ds = tr.ds, dz = new Float64Array(N), dd = new Float64Array(N), bank0 = new Float64Array(N);
    for (let i = 0; i < N; i++) {
      const a = z[(i - 1 + N) % N], b = z[(i + 1) % N];
      dz[i] = (b - a) / (2 * ds); dd[i] = (b - 2 * z[i] + a) / (ds * ds);
      // banking toward the inside of real corners, plus the hillside's own camber (off-camber
      // corners happen), kept within 6 %
      const k = tr.kap[i], gk = U.smooth((Math.abs(k) - 1 / 450) / (1 / 130 - 1 / 450));
      const side = (H(tr.x[i] + tr.nx[i] * 8, tr.y[i] + tr.ny[i] * 8) - H(tr.x[i] - tr.nx[i] * 8, tr.y[i] - tr.ny[i] * 8)) / 16;
      bank0[i] = U.clamp(-Math.sign(k) * (tr.def.terrain.bank) * gk + U.clamp(side, -1, 1) * 0.25, -0.06, 0.06);
    }
    tr.z = z; tr.dz = dz; tr.ddz = smoothLoop(dd, 8 / ds); tr.bank = smoothLoop(bank0, 25 / ds);
  }
  // A harbour town's tunnel, as at Monaco's under the hotel on the seafront: the lap runs under a
  // building for 100 to 220 m where no side street meets it (a street would end at the tunnel's
  // wall), the road bends gently at most, and it is well clear of the grid and the pit lane.
  // Of those stretches the one nearest the water. Picked from the circuit alone, with no dice.
  function cityTunnel(tr, s0) {
    const N = tr.N, ds = tr.ds, L = tr.L, ok = new Uint8Array(N).fill(1), net = s0.net;
    // side streets: every street off the lap that ends within 14 m of it blocks 16 m either side
    if (net) {
      const deg = new Map(), lapNode = new Set();
      for (const e of net.edges) for (const n of [e.a, e.b]) { deg.set(n, (deg.get(n) || 0) + 1); if (e.lap) lapNode.add(n); }
      const loc = { i: -1 };
      for (const e of net.edges) {
        if (e.lap) continue;
        for (const n of [e.a, e.b]) {
          if (!lapNode.has(n)) continue;
          const nd = net.nodes[n];
          F1.Tracks.locate(tr, nd.x, nd.y, null, loc);
          if (Math.abs(loc.d) > tr.hwA[loc.i] + 14) continue;
          for (let q = -Math.round(16 / ds); q <= Math.round(16 / ds); q++) ok[(loc.i + q + N) % N] = 0;
        }
      }
    }
    for (let i = 0; i < N; i++) {
      const s = i * ds;
      if (s < 350 || s > L - 350 || !isNaN(tr.pit.off[i]) || Math.abs(tr.kap[i]) > 1 / 70) ok[i] = 0;
    }
    let best = null;
    for (let i = 0; i < N;) {
      if (!ok[i]) { i++; continue; }
      let j = i; while (j + 1 < N && ok[j + 1]) j++;
      const len = (j - i + 1) * ds;
      if (len >= 100) {
        // at most 220 m, from the middle of the run
        const n = Math.round(Math.min(len, 220) / ds), a = i + Math.floor((j - i + 1 - n) / 2), b = a + n - 1;
        let wet = 0; for (let k = a; k <= b; k += 4) wet += s0.inland ? s0.inland(tr.x[k], tr.y[k]) : 0;
        const score = wet / Math.ceil(n / 4) - n * ds * 0.05;
        if (!best || score < best.score) best = { i0: a, i1: b, score };
      }
      i = j + 1;
    }
    return best ? { i0: best.i0, i1: best.i1 } : null;
  }
  // Why a pit lane swings out past its boxes (eighth layout), one of four reasons a real lane has, tried
  // in a random order until one fits the circuit; null when none does. s0 and s1 are metres from the
  // line (signed), extra the metres beyond the box offset at the full swing (50 m to ease in and out);
  // the lane's peak stays 19 to 44 m from the track, as measured on nine surveyed circuits.
  //   around   it bends round a group of the circuit's own buildings or stands set between the track
  //            and the lane (obj: their stretch, units, depth and track-side edge; js/render.js builds
  //            them with its usual sizes), off-centre in the pocket with room on each side
  //   terrain  on a slope beside the track it moves out to where the natural ground is flatter
  //   corner   it cuts across the inside of a sweeping last corner instead of keeping its distance
  //   runoff   it swings out to leave the run-off the first corner after the line needs on its side
  function pitSwing(tr, pit, q, H) {
    const N = tr.N, ds = tr.ds, L = tr.L, sg = pit.side, base = pit.offset, lane = pit.lane || 12;
    const Q = (a, b) => a + (b - a) * q(), at = s => Math.floor(((s % L) + L) % L / ds) % N;
    // (the lane eases out and back over 3.5 m a metre of swing, at least 50 m: steeper, cars on the
    // limiter ran wide of it into the walls)
    const easeOf = e => Math.max(50, Math.round(3.5 * e));
    const hwMax = (a, b) => { let m = 0; for (let s = a; s <= b; s += ds) m = Math.max(m, tr.hwA[at(s)]); return m; };
    const kAt = s => tr.kap[at(s)] * sg;   // > 0: the bend turns towards the lane's side (its inside)
    // (after the line the lane may run on further for its swing, to 760 m at most, and runs straight
    // for 100 m between the swing and its merge back: with the two back to back, cars on the limiter
    // cut across the second bend and collided)
    const top = 44 - base, zA = [30, 760 - (pit.bOut || 140) - 100], zB = [pit.entry + (pit.bIn || 140) + 10, -230];
    const zones = [zA, zB].filter(z => z[1] - z[0] >= 150);
    const ord = ['around', 'terrain', 'corner', 'runoff'];
    for (let i = ord.length - 1; i > 0; i--) { const j = Math.floor(q() * (i + 1)); [ord[i], ord[j]] = [ord[j], ord[i]]; }
    for (const why of ord) {
      if (why === 'around' && zones.length) {
        const z = zones[Math.floor(q() * zones.length)], n = q() < 0.65 ? 2 : 3, u = Q(40, 55), depth = Q(12, 16);
        const mA = Q(12, 35), mB = Q(12, 35), inner = hwMax(z[0], z[1]) + 6.5, need = inner + depth + Q(3, 6) + lane / 2 - base;
        if (need > top) continue;
        const extra = Math.max(6, Math.max(19 - base, need)), ease = easeOf(extra), len = n * u + mA + mB + 2 * ease;
        if (len > z[1] - z[0]) continue;
        const s0 = z[0] + q() * (z[1] - z[0] - len), s1 = s0 + len, g0 = s0 + ease + mA;
        const kind = Math.abs(g0) < 350 ? (q() < 0.55 ? 'stands' : q() < 0.7 ? 'hospitality' : 'media') : (q() < 0.6 ? 'paddock' : 'stands');
        const exit = z === zA ? Math.max(pit.exit, Math.round(s1 + (pit.bOut || 140) + 100)) : pit.exit;
        return { s0: Math.round(s0), s1: Math.round(s1), extra: +extra.toFixed(1), ease, cause: why, exit, obj: { kind, s0: Math.round(g0), s1: Math.round(g0 + n * u), units: n, depth: +depth.toFixed(1), d0: +inner.toFixed(1) } };
      }
      if (why === 'terrain' && H && zones.length) {
        const slope = (s, o) => { const i = at(s), x = tr.x[i] + tr.nx[i] * sg * o, y = tr.y[i] + tr.ny[i] * sg * o, x2 = tr.x[i] + tr.nx[i] * sg * (o + 8), y2 = tr.y[i] + tr.ny[i] * sg * (o + 8); return Math.abs(H(x2, y2) - H(x, y)) / 8; };
        let best = null;
        for (const z of zones) for (let a = z[0]; a + 180 <= z[1]; a += 40) {
          const b = a + 180, mean = o => { let m = 0, c = 0; for (let s = a + 50; s <= b - 50; s += 10) { m += slope(s, o); c++; } return m / c; };
          const m0 = mean(base - 4); if (m0 < 0.05) continue;
          for (let e = Math.max(6, 19 - base); e <= top; e += 2) { const m = mean(base + e - 4); if (m < m0 * 0.65 && (!best || m / m0 < best.r)) best = { r: m / m0, s0: a, s1: b, e }; }
        }
        if (best) return { s0: Math.round(best.s0 + 50 - easeOf(best.e)), s1: Math.round(best.s1 - 50 + easeOf(best.e)), extra: best.e, ease: easeOf(best.e), cause: why };
        continue;
      }
      if (why === 'corner') {
        // the last bend before the line, turning towards the lane's side, between 230 and 650 m out
        let apex = null;
        for (let s = -260; s > -650; s -= ds) if (kAt(s) > 1 / 200 && (!apex || kAt(s) > kAt(apex))) apex = s;
        if (apex == null) continue;
        const R = 1 / kAt(apex); let a = apex, b = apex;
        while (a > -700 && kAt(a) > 1 / 500) a -= ds;
        while (b < -200 && kAt(b) > 1 / 500) b += ds;
        const extra = Math.min(top, 0.7 * R - lane / 2 - base);
        if (extra < Math.max(6, 19 - base) || b > -200) continue;
        const ease = easeOf(extra), s0 = a + 30 - ease, s1 = Math.min(-200, b - 30 + ease), entry = Math.min(pit.entry, Math.round(s0 - (pit.bIn || 140) - 10));
        if (entry < -720 || s1 - s0 < 2 * ease) continue;
        return { s0: Math.round(s0), s1: Math.round(s1), extra: +extra.toFixed(1), ease, cause: why, entry };
      }
      if (why === 'runoff') {
        // the first bend after the line turning away from the lane's side: its run-off is on the lane's side
        let apex = null;
        for (let s = 60; s < 520; s += ds) if (-kAt(s) > 1 / 260 && (!apex || -kAt(s) > -kAt(apex))) { apex = s; if (-kAt(s + ds) < -kAt(s)) break; }
        if (apex == null) continue;
        const k = -kAt(apex), want = tr.hwA[at(apex)] + 12 + Math.min(26, k * 900);
        const need = want + 2 + lane / 2 - base;
        if (need > top) continue;
        const extra = Math.max(6, 19 - base, need), ease = easeOf(extra), s0 = apex - 40 - ease, s1 = apex + 10 + ease;
        if (s0 < 20) continue;
        const exit = Math.max(pit.exit, Math.round(s1 + (pit.bOut || 140) + 100));
        if (exit > 760) continue;
        return { s0: Math.round(s0), s1: Math.round(s1), extra: +extra.toFixed(1), ease, cause: why, exit };
      }
    }
    return null;
  }
  function pitClear(tr, need) {
    const N = tr.N, ds = tr.ds, p = tr.pit;
    for (let i = 0; i < N; i += 2) {
      if (isNaN(p.off[i])) continue;
      const x = tr.x[i] + tr.nx[i] * p.off[i], y = tr.y[i] + tr.ny[i] * p.off[i];
      let bad = false;
      tr.hash.near(x, y, need + p.lane, j => {
        let sep = Math.abs(i - j); sep = Math.min(sep, N - sep);
        if (sep * ds > 150 && Math.hypot(tr.x[j] - x, tr.y[j] - y) < need + p.lane / 2) bad = true;
      });
      if (bad) return false;
    }
    return true;
  }
  // ---------- verification ----------
  // Independent checks of a finished circuit. Every failure names itself.
  function verify(res) {
    const { tr, st, style } = res, N = tr.N, ds = tr.ds, fails = [], info = {};
    const fail = (k, msg) => fails.push(k + (msg ? ': ' + msg : ''));
    // finite geometry and profile
    for (let i = 0; i < N; i++) if (!isFinite(tr.x[i] + tr.y[i] + tr.z[i] + tr.dz[i] + tr.bank[i])) { fail('nan', 'sample ' + i); break; }
    if (tr.L < st.len[0] * 0.92 || tr.L > st.len[1] * 1.08) fail('length', Math.round(tr.L) + ' m');
    // curvature: no corner tighter than the minimum, no kinks
    let kmax = 0, dk = 0;
    for (let i = 0; i < N; i++) { kmax = Math.max(kmax, Math.abs(tr.kap[i])); dk = Math.max(dk, Math.abs(tr.kap[(i + 1) % N] - tr.kap[i])); }
    info.minR = 1 / kmax;
    if (1 / kmax < st.minR - 0.01) fail('radius', (1 / kmax).toFixed(1) + ' m');
    if (dk > (style === 'city' ? 0.05 : 0.035)) fail('kink', dk.toFixed(3));   // a street corner turns in more abruptly
    // separation: no two unrelated parts of the lap within reach of each other
    let minSep = Infinity;
    const far = Math.round((style === 'city' ? 90 : 300) / ds);
    for (let i = 0; i < N; i += 2) {
      tr.hash.near(tr.x[i], tr.y[i], st.sep + 2, j => {
        let sep = Math.abs(i - j); sep = Math.min(sep, N - sep);
        if (sep < far) return;
        const d = Math.hypot(tr.x[j] - tr.x[i], tr.y[j] - tr.y[i]);
        if (d < minSep) minSep = d;
      });
    }
    info.minSep = minSep;
    if (minSep < st.sep) fail('separation', minSep.toFixed(1) + ' m');
    // grid straight and pit lane
    for (let s = tr.L - 210; s < tr.L + 60; s += ds) {
      const i = Math.floor(((s % tr.L) + tr.L) % tr.L / ds) % N;
      if (Math.abs(tr.kap[i]) > (style === 'city' ? 1 / 200 : 1 / 900)) { fail('grid', 'start straight bends'); break; }
    }
    if (!pitClear(tr, style === 'city' ? 12 : 30)) fail('pit lane');
    if (tr.drs.length < 1) fail('no straight');
    // corners and variety
    const nc = tr.apexes.length;
    const geomOnly = res.geomOnly;
    info.corners = nc;
    // (a version 3 town's lap is half as long again as the first version's, so it may have more)
    if (nc < st.corners[0] || nc > st.corners[1] + (style === 'city' && res.lv >= 3 ? 8 : 0)) fail('corners', String(nc));
    let slow = 0, fast = 0;
    for (const a of tr.apexes) { const R = 1 / Math.abs(a.k); if (R < 35) slow++; else if (R > (style === 'city' ? 45 : 90)) fast++; }
    if (style !== 'city' && (!slow || !fast)) fail('variety');
    if (fails.length || geomOnly) return { ok: !fails.length, fails, info };
    // gradients against the local limit (the limit itself, a little loose for rounding)
    const glx = maxFilter(res.gl, Math.round(6 / ds));
    let gmax = 0, gworst = 0, zmin = Infinity, zmax = -Infinity;
    for (let i = 0; i < N; i++) {
      const g = Math.abs(tr.z[(i + 1) % N] - tr.z[i]) / ds;
      gmax = Math.max(gmax, g); gworst = Math.max(gworst, g / glx[i]);
      zmin = Math.min(zmin, tr.z[i]); zmax = Math.max(zmax, tr.z[i]);
    }
    info.gMax = gmax; info.range = zmax - zmin;
    if (gworst > 1.03) fail('gradient', (gmax * 100).toFixed(1) + ' %');
    // like the real circuits of its kind (see REAL)
    if (style !== 'city') {
      const rl = realism(tr, style);
      info.real = rl.m;
      if (rl.out.length) fail('realism', rl.out.join(', '));
    }
    // the lap closes on itself in height (the loop is continuous by construction; check anyway)
    if (Math.abs(tr.z[0] - tr.z[N - 1]) > glx[0] * ds * 1.05) fail('closure');
    // crests and dips at racing speed
    const ld = loads(tr.z, res.speed, ds);
    info.nMin = ld.min; info.nMax = ld.max;
    if (ld.min < 0.3) fail('crest', 'load ' + ld.min.toFixed(2) + ' g at ' + Math.round(ld.at * ds) + ' m');
    if (ld.max > 3.0) fail('dip', 'load ' + ld.max.toFixed(2) + ' g');
    // banking within limits
    let bmax = 0;
    for (let i = 0; i < N; i++) bmax = Math.max(bmax, Math.abs(tr.bank[i]));
    if (bmax > 0.065) fail('banking', (bmax * 100).toFixed(1) + ' %');
    // ground: banks meet the road everywhere around the lap; walls only in a city
    let walls = 0, probes = 0, edgeJump = 0;
    const gi = {};
    for (let i = 0; i < N; i += 5) {
      for (const sgn of [-1, 1]) {
        for (let e = 6; e <= REACH - 30; e += 12) {
          const d = sgn * (tr.edge2[i] + e), x = tr.x[i] + tr.nx[i] * d, y = tr.y[i] + tr.ny[i] * d;
          gi.wall = 0; gi.road = false;
          const h = tr.H2(x, y, gi);
          probes++;
          if (!isFinite(h)) { fail('ground', 'not finite'); break; }
          if (gi.wall > 0.6) walls++;
        }
        // where the banks give way to the natural ground there must be no step
        const d = sgn * (tr.edge2[i] + REACH - 8), x = tr.x[i] + tr.nx[i] * d, y = tr.y[i] + tr.ny[i] * d;
        const a = tr.H2(x, y), b = tr.H2(x + tr.nx[i] * sgn * 14, y + tr.ny[i] * sgn * 14);
        edgeJump = Math.max(edgeJump, Math.abs(a - b) - 14 * st.slope);
      }
    }
    info.walls = walls / probes;
    // (the second layout's laps fold back on themselves, and where two parts meet a short wall may
    // stand between their banks, as a real circuit has here and there)
    if (style !== 'city' && walls / probes > (st.walls || (res.lv >= 2 ? 0.012 : 0))) fail('retaining walls', walls + ' probes');
    if (edgeJump > 0.5) fail('bank reach', 'a cut deeper than the banks reach (' + edgeJump.toFixed(1) + ' m)');
    // city: above the sea, buildings clear of the road and of each other, tunnel sound
    if (style === 'city') {
      // the road on land: the seafront and quays at least a promenade from the water, the rest
      // well inland
      const site = res.site;
      for (let i = 0; i < N; i += 2) {
        const u = site.inland(tr.x[i], tr.y[i]);
        if (u < tr.hwA[i] + 8) { fail('in the sea', 'sample ' + i + ' only ' + u.toFixed(0) + ' m inland'); break; }
        if (tr.z[i] < 1.0) { fail('below sea level', tr.z[i].toFixed(1) + ' m'); break; }
      }
      const B = res.city.buildings;
      for (const b of B) if (!polyClear(tr, b.poly, hwMax(tr) + 4) || b.poly.some(p => site.inland(p[0], p[1]) < 2.5)) { fail('building on the road'); break; }
      info.buildings = B.length;
      if (B.length < 150 && !F1.roadOnly) fail('too few buildings', String(B.length));
    }
    return { ok: !fails.length, fails, info };
  }

  // ---------- seed to circuit ----------
  // Candidate k of a seed draws from its own random stream, so candidates can be tried in any
  // order and on any number of threads (js/gen2pool.js, tools/gen2batch.js): the circuit for a
  // seed is always its lowest-numbered candidate that passes every check.
  const MAX_TRIES = 800;
  const LV = 8;   // the layout new circuits are made with (7: narrower grassland, WID7) (see walkLayout4 and CHARS6, and lapsOf3 for a town)
  const LV_MTN = 9;   // new mountain circuits: the eighth layout's walk on a valley side (site9)
  const normSeed = seed => Math.max(1, Math.floor(Math.abs(seed)) % 1000000);
  function stream(seed, k) {
    const r = U.rng(((Math.imul(seed, 2654435761) ^ Math.imul(k + 7, 0x9e3779b1)) >>> 0) || 1);
    for (let i = 0; i < 8; i++) r();
    return r;
  }
  const styleOf = (seed, style) => style || STYLE_LIST[Math.floor(stream(normSeed(seed), -1)() * STYLE_LIST.length)];
  // one candidate, built and verified: { ok, res, rep } or { ok: false, why: [reasons] }
  function attempt(seed, style, k, lv) {
    seed = normSeed(seed); style = styleOf(seed, style);
    if (lv == null) lv = style === 'mountain' ? LV_MTN : LV;
    if (style === 'classic' && lv < 3) lv = 3;   // (the style came with the third layout)
    // (the ninth layout is the mountain style's only: the others build as the eighth)
    if (style !== 'mountain' && lv > 8) lv = 8;
    // (the fourth layout is the open styles' walk only: a town and the classic style stay on the third)
    // (a town's lap is the third layout's, lapsOf3; from the sixth its road takes each street's width)
    if (style === 'city' && lv > 3 && lv < 6) lv = 3;
    if (style === 'classic' && lv > 3 && lv < 7) lv = 3;
    let res;
    try { res = candidate(stream(seed, k), seed, style, lv); } catch (e) { res = { fail: 'exception: ' + e.message }; }
    if (res.fail) return { ok: false, why: [res.fail], detail: res.detail };
    const rep = verify(res);
    if (!rep.ok) return { ok: false, why: rep.fails.map(f => f.split(':')[0]), res, rep };
    res.report = rep; res.cand = k; res.lv = lv;
    return { ok: true, res, rep };
  }
  // the circuit for a seed, on this thread (opt.from: first candidate to try, when the lowest
  // passing one is already known)
  function make(seed, style, opt = {}) {
    seed = normSeed(seed); style = styleOf(seed, style);
    const reasons = {}, t0 = Date.now();
    for (let k = opt.from || 0; k < (opt.maxTries || MAX_TRIES); k++) {
      const a = attempt(seed, style, k, opt.lv);
      if (a.ok) { a.res.tries = k + 1; a.res.reasons = opt.reasons || reasons; a.res.ms = Date.now() - t0; return a.res; }
      for (const w of a.why) reasons[w] = (reasons[w] || 0) + 1;
      if (opt.onReject && a.res) opt.onReject(a.res, a.rep);
    }
    const e = new Error('no valid circuit for seed ' + seed + ' (' + style + ')');
    e.reasons = reasons;
    throw e;
  }

  // ---------- in the game ----------
  // A circuit's id carries its style, seed and winning candidate (gen2-city-1234-57), so any
  // thread, the AI learning workers included, rebuilds it from that one candidate, not a search.
  const NAMES = {
    city: { suf: ['Harbour Circuit', 'Street Circuit', 'Riviera Circuit', 'Marina Circuit'], regions: ['Riviera Coast', 'Harbour Coast', 'Corniche', 'Bay Province'], kind: 'Street circuit through a harbour town' },
    park: { suf: ['Park', 'Ring', 'Circuit', 'Raceway'], regions: ['Northern Isles', 'Midland Downs', 'Lakeland', 'Upper Plains'], kind: 'Parkland circuit' },
    mountain: { suf: ['Mountain Circuit', 'Ring', 'Hill Circuit'], regions: ['Highland Pass', 'Cedar Valley', 'Mountain Province'], kind: 'Mountain circuit' },
    modern: { suf: ['International Circuit', 'Autodrome', 'Grand Prix Circuit'], regions: ['Desert Gulf', 'Salt Plains', 'Coastal Plain'], kind: 'Modern circuit' },
    classic: { suf: ['Circuit', 'Ring', 'Raceway', 'Motor Circuit'], regions: ['Midland Downs', 'Northern Isles', 'Low Country', 'Upper Plains'], kind: 'Classic circuit' },
  };
  // (an open circuit laid out by the second layout, walkLayout, carries -2 on the end, one by the
  // third, walkLayout3, carries -3, and so does a town with the boulevard lap, lapsOf3; one by
  // the fourth, walkLayout4 (open styles only), carries -4; ids
  // without a number rebuild with the first, so circuits saved before a layout came stay as
  // they were)
  const idOf = (style, seed, cand, lv) => 'gen2-' + style + '-' + seed + '-' + cand + (lv >= 2 ? '-' + lv : '');
  const parseId = id => { const m = /^gen2-(city|park|mountain|modern|classic)-(\d+)-(\d+)(?:-(\d+))?$/.exec(id || ''); return m ? { style: m[1], seed: +m[2], cand: +m[3], lv: m[4] ? +m[4] : 1 } : null; };
  const defs = new Map(), fresh = new Map();
  // the game's definition for a finished circuit: name, country, flag and blurb, its id, and the
  // fields the track list and the AI learning look for
  function present(res) {
    const d = res.def, style = res.style, seed = res.seed, cand = res.cand, nm = NAMES[style];
    const r = U.rng(seed * 7919 + cand * 31 + 3);
    const word = F1.TrackGen._word(r), suf = nm.suf[Math.floor(r() * nm.suf.length)];
    const info = res.report.info, km = (res.tr.L / 1000).toFixed(2);
    Object.assign(d, {
      id: idOf(style, seed, cand, res.lv), gen: seed, gen2: { style, seed, cand, lv: res.lv },
      name: word + ' ' + suf, country: nm.regions[Math.floor(r() * nm.regions.length)], flag: word.slice(0, 2).toUpperCase(),
      blurb: `${res.character ? 'A ' + res.character + ' ' + nm.kind.toLowerCase() : nm.kind} built from seed ${seed}. ${km} km, ${info.corners} corners, climbing ${Math.round(info.range)} m with ${(info.gMax * 100).toFixed(0)} % at its steepest.`,
    });
    res.tr.id = d.id; res.tr.name = d.name;
    defs.set(d.id, d);
    return d;
  }
  // a candidate rebuilt from an id
  function rebuild(id) {
    const p = parseId(id);
    if (!p) return null;
    const a = attempt(p.seed, p.style, p.cand, p.lv);
    if (!a.ok) throw new Error('circuit ' + id + ' does not rebuild: ' + a.why.join(', '));
    a.res.tries = p.cand + 1;
    present(a.res);
    return a.res;
  }
  // a circuit just made (on the worker pool): its definition is known now and its built track is
  // handed over once, to save building it again
  function adopt(res) { const d = present(res); fresh.set(d.id, res.tr); return d; }
  function defById(id) { return defs.get(id) || (parseId(id) ? rebuild(id).def : null); }
  function trackById(id) {
    const t = fresh.get(id);
    if (t) { fresh.delete(id); return t; }
    return rebuild(id).tr;
  }

  F1.TrackGen2 = { noise: { fbm, ridged }, _city: { cityTerrain, citySite, cityBuildings, routeVertices, roadSystem, roadMarks, raceMap, lapsOf, lapsOf3 }, _walk3: walkLayout3, _walk4: walkLayout4, _stream: stream, _openLayout: openLayout, LV, idOf, parseId, adopt, defById, trackById, present, layoutStats, make, attempt, styleOf, MAX_TRIES, verify, STYLES, STYLE_LIST, REAL: () => REAL, realStats, gradeLimit, smoothLoop, loads };
})(typeof window !== 'undefined' ? window : globalThis);
