// Open-country circuits of the tenth layout (2026-12-23): park, mountain, modern (desert) and classic.
//
// Why: the layouts before (js/trackgen2.js walkLayout4) drew one of fifteen fixed corner lists and rolled the land to
// fit it afterwards. Measured on 17 real laps (E:/f1/env/look/maps/stats.js), 82 % of the corners it made were one plain
// arc (real 44 %), none had two apexes (real 15 %), and 39 % had a near twin on another lap (real 17 %).
//
// Order of work here, each part from its own random stream:
//   1. The place: a piece of country with hills, water, a public road and the edges of the ground that could be had.
//   2. Its history: what was there first (an airfield's perimeter road, public roads, nothing at all) and gave the lap
//      its first lines, which the route may follow; on some maps a later change.
//   3. The route: found in that place by a beam search that lays the lap down phrase by phrase (a phrase is what a
//      driver takes as one thing: a hairpin, a chicane, a run of esses), angles, radii and gaps drawn as the real laps
//      have them, steered by the land, kept clear of itself, and brought home on to the start straight.
//   4. The design: that lap written as js/circuitkit.js reads it, with widths, cambers, heights and run-off corner by
//      corner and the site round it, built by the kit, and checked.
//
// Coordinates as everywhere in the generators: metres, x right, y down, headings clockwise.
(function simModule(G) {
  'use strict';
  (G.F1simMods = G.F1simMods || []).push(simModule);
  const F1 = G.F1, U = F1.U, PI = Math.PI, D2R = PI / 180;
  if (!F1.TrackGen3 || !F1.CircuitKit) return;   // (nothing to register with: js/trackgen3.js comes first)

  // ---------- dice ----------
  // Every part of a candidate draws from its own stream, so one part can be drawn again without moving the others.
  const PARTS = ['place', 'history', 'main', 'route', 'width', 'height', 'edge', 'pit', 'site', 'change'];
  function dice(r) {
    const g = () => (r() + r() + r() + r() - 2) * 1.732;   // (near enough a normal draw)
    return {
      r, R: (a, b) => a + (b - a) * r(), I: n => Math.floor(r() * n), yes: p => r() < p, sg: () => (r() < 0.5 ? -1 : 1), g,
      ln: (m, s, lo, hi) => U.clamp(m * Math.exp(s * g()), lo, hi),
      pick: W => { let t = 0; for (const k in W) t += W[k]; t *= r(); let last = null; for (const k in W) { last = k; if (t < W[k]) return k; t -= W[k]; } return last; },
    };
  }
  const part = (seed, k, name) => dice(F1.TrackGen3.stream(seed, k * 16 + 1000 + PARTS.indexOf(name)));
  // A trait dealt to the seeds in turn instead of drawn: seeds side by side get different ones, a run of seeds gets
  // them all in proportion (the additive recurrence of an irrational number, one for each trait).
  const PRIMES = [2, 3, 5, 7, 11, 13, 17, 19, 23, 29, 31, 37, 137, 331, 263, 113, 389, 107, 211];   // (the last seven: the options)
  function deal(seed, place, n) {
    let h = 7; for (const c of place) h = (h * 31 + c.charCodeAt(0)) % 9973;
    return (seed * (Math.sqrt(PRIMES[n]) % 1) + h / 9973 + n * 0.137) % 1;
  }
  function dealt(t, W) { let s = 0; for (const k in W) s += W[k]; t *= s; let last = null; for (const k in W) { last = k; if (t < W[k]) return k; t -= W[k]; } return last; }

  // ---------- the kinds of country ----------
  // range: metres between the lap's lowest and highest point for the climb setting (flat, rolling, hilly), from the
  // surveyed elevation of the real circuits of each kind; g: the steepest the road may be, on a straight and in a corner
  const KIND = {
    park: { style: 'park', looks: ['kestrel', 'varenna', 'hakone'], range: [[4, 10], [13, 25], [28, 44]], g: [0.095, 0.07], cut: 0.55, fill: 0.5, w: [11.5, 13.5], forms: { valley: 3, scarp: 2, hill: 3, bowl: 2 }, water: { lake: 4, river: 3, none: 4 }, origin: { built: 4, roads: 3, field: 1 }, site: { woods: 15, scatter: [24, 48], rim: [0.3, 0.6], belt: [0.12, 0.34], fields: 0.5, farm: [0.9, { arable: 2, dairy: 3, rape: 1, dry: 1 }, 2.6, 6, 0.08, 0.6] } },
    classic: { style: 'park', looks: ['kestrel', 'varenna'], range: [[3, 8], [11, 22], [26, 42]], g: [0.095, 0.07], cut: 0.55, fill: 0.5, w: [10.5, 12.5], forms: { hill: 3, scarp: 3, valley: 2, plateau: 3 }, water: { lake: 1, river: 2, none: 6 }, origin: { roads: 4, field: 4, built: 2 }, site: { woods: 9, scatter: [10, 26], rim: [0.12, 0.32], belt: [0.03, 0.18], fields: 0.85, farm: [1, { arable: 3, rape: 2, dry: 1.5, dairy: 1 }, 3.5, 8, 0.08, 0.55] } },
    mountain: { style: 'park', looks: ['sierra', 'hakone'], range: [[36, 46], [48, 68], [72, 108]], g: [0.155, 0.11], cut: 1.15, fill: 0.72, w: [10.5, 13], forms: { side: 5, valley: 3, spur: 3 }, water: { lake: 1, river: 3, none: 4 }, origin: { roads: 4, built: 4 }, site: { woods: 22, scatter: [30, 60], rim: [0.55, 0.8], belt: [0.25, 0.5], fields: 0, farm: [0.75, { meadow: 1 }, 1.8, 3.4, 0.1, 0.05] } },
    modern: { style: 'modern', looks: ['rimal', 'lonestar'], range: [[3, 8], [11, 21], [27, 42]], g: [0.09, 0.07], cut: 0.45, fill: 0.45, w: [13, 15.5], forms: { hill: 4, scarp: 2, dunes: 4 }, water: { lake: 1, none: 7 }, origin: { built: 1 }, site: { woods: 3, scatter: [0, 5], rim: [0, 0], belt: [0, 0], fields: 0, farm: [1, { desert: 1 }, 14, 34, 0.09, 0] } },
    // (the mountain of the eleventh layout, 2026-12-23: the route found as in the tenth, on the land of the ninth, a main
    // valley at its true size measured from Spa's, valleyLand() below. The tenth rolled a hillside of its own and stretched
    // it to the climb: six laps climbed 45 m on average where the ninth's climbed 79, one of them 14)
    mtnv: { like: 'mountain', place: 'mountain', lv: 11, valley: 1, style: 'park', looks: ['sierra', 'hakone'], range: [[62, 74], [76, 92], [94, 118]], g: [0.18, 0.125], cut: 1.25, fill: 0.72, w: [10.5, 13], forms: { side: 5, valley: 3, spur: 3 }, water: { river: 4, none: 4 }, origin: { roads: 4, built: 4 }, site: { woods: 22, scatter: [30, 60], rim: [0.55, 0.8], belt: [0.25, 0.5], fields: 0, farm: [0.6, { meadow: 1 }, 1.8, 3.4, 0.1, 0.05], wild: [55, 80] } },
    // (places of their own that the game draws as one of the four: like)
    airfield: { like: 'classic', style: 'park', looks: ['kestrel', 'varenna'], range: [[2, 5], [6, 11], [12, 19]], g: [0.08, 0.06], cut: 0.55, fill: 0.5, w: [12.5, 15], forms: { plateau: 1 }, water: { none: 1 }, origin: { field: 1 }, site: { woods: 4, scatter: [4, 12], rim: [0.05, 0.18], belt: [0, 0.06], fields: 0.9, farm: [1, { arable: 3, rape: 2 }, 7, 14, 0.08, 0.3] } },
    dunes: { like: 'park', style: 'park', looks: ['kestrel', 'varenna'], range: [[6, 11], [13, 24], [26, 40]], g: [0.11, 0.08], cut: 0.6, fill: 0.5, w: [10.5, 12.5], forms: { dunes: 1 }, water: { none: 1 }, origin: { built: 3, roads: 2 }, keep: { rock: 1, village: 1, farm: 1 }, site: { woods: 3, scatter: [2, 9], rim: [0, 0.08], belt: [0, 0.04], fields: 0, farm: [0.5, { links: 1 }, 3, 7, 0.06, 0.03] } },
    forest: { like: 'mountain', style: 'park', looks: ['hakone', 'sierra'], range: [[16, 26], [28, 44], [46, 64]], g: [0.12, 0.09], cut: 0.9, fill: 0.62, w: [10.5, 12.5], forms: { valley: 4, side: 2, spur: 1 }, water: { river: 5, none: 2 }, origin: { roads: 4, built: 3 }, keep: { wood: 4, rock: 1, farm: 1 }, site: { woods: 26, scatter: [45, 70], rim: [0.8, 0.95], belt: [0.5, 0.75], fields: 0, farm: [0.6, { glade: 1 }, 1.4, 2.6, 0.09, 0.02] } },
    lakeside: { like: 'park', style: 'park', looks: ['varenna', 'hakone', 'kestrel'], range: [[4, 9], [11, 20], [23, 36]], g: [0.095, 0.07], cut: 0.6, fill: 0.5, w: [11, 13], forms: { hill: 2, scarp: 1, valley: 1 }, water: { shore: 1 }, origin: { built: 3, roads: 3 }, keep: { wood: 3, village: 2, farm: 1 }, site: { woods: 14, scatter: [18, 40], rim: [0.4, 0.7], belt: [0.15, 0.4], fields: 0.3, farm: [0.8, { dairy: 3, dry: 2, arable: 1 }, 2, 4.5, 0.08, 0.4] } },
  };
  const likeOf = kind => KIND[kind].like || kind;

  // ---------- 1. the place ----------
  // (heights as a sum of long waves: cheap enough to ask for tens of thousands of times)
  function waves(d, n, wl0, wl1, amp) {
    const W = []; for (let i = 0; i < n; i++) { const a = d.R(0, 2 * PI), wl = wl0 * Math.pow(wl1 / wl0, (i + d.r()) / n), k = 2 * PI / wl; W.push([Math.cos(a) * k, Math.sin(a) * k, d.R(0, 2 * PI), amp * wl / wl1]); }
    return (x, y) => { let h = 0; for (const w of W) h += w[3] * Math.sin(x * w[0] + y * w[1] + w[2] + 0.8 * Math.sin(y * w[0] * 0.7 - x * w[1] * 0.7 + w[2] * 2)); return h; };
  }
  function clipPoly(P, a, b, c) { // keeps a x + b y <= c
    const out = [], n = P.length;
    for (let i = 0; i < n; i++) { const p = P[i], q = P[(i + 1) % n], u = a * p[0] + b * p[1] - c, v = a * q[0] + b * q[1] - c; if (u <= 0) out.push(p); if (u * v < 0) { const t = u / (u - v); out.push([p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t]); } }
    return out;
  }
  const polyArea = P => { let a = 0; for (let i = 0; i < P.length; i++) { const p = P[i], q = P[(i + 1) % P.length]; a += p[0] * q[1] - q[0] * p[1]; } return Math.abs(a) / 2; };

  // ---------- a mountain valley ----------
  // The country of js/trackgen2.js site9 (the ninth layout, measured from the land round Spa), here before the lap is: a
  // main valley with a wandering, falling floor, two sides that climb 115 to 215 m over one to two kilometres, side valleys
  // cut into them, rock and spurs higher up, ranges beyond. The ground that could be had (its middle, its long axis, its
  // half width across the valley) lies on one side of it; form: 'valley' astride the floor, 'spur' round a shoulder.
  function valleyLand(d, seed, cx, cy, size, ang, wide, form) {
    const N = F1.TrackGen2.noise, L = d.R, sm = U.smooth, cl = U.clamp, s = 1 + (seed * 7919 + Math.floor(d.r() * 1e5)) % 1000003;
    const va = ang + L(-0.4, 0.4), ux = Math.cos(va), uy = Math.sin(va), toU = (x, y) => (x - cx) * ux + (y - cy) * uy, toV = (x, y) => -(x - cx) * uy + (y - cy) * ux;
    const hA = wide(-uy, ux), sd = d.sg(), fw = L(60, 170), vF = -sd * (form === 'valley' ? hA * L(0.35, 0.75) : hA * L(0.75, 1.15) + fw + L(0, 200));
    const Am = L(70, 240), lm = L(700, 1500), p1 = L(0, 6.283), p2 = L(0, 6.283), vf = u => vF + Am * Math.sin(u / lm + p1) + 0.35 * Am * Math.sin(u / (0.41 * lm) + p2);
    const fall = L(0.005, 0.016) * d.sg(), side = [{ H: L(140, 215), W: L(1150, 1950) }, { H: L(115, 200), W: L(1100, 2100) }];
    const prof = t => (t <= 0 ? 0 : t < 1 ? t * t * (3 - 2 * t) : 1 + Math.min(0.25, 0.12 * (t - 1)));
    const tribs = []; for (const sg of [1, -1]) for (let u = -6500 + L(0, 900); u < 6500; u += L(700, 1600)) tribs.push({ sg, u, c: L(0.22, 0.5), w: L(110, 260), head: L(0.55, 1.35), wa: L(60, 200), wl: L(300, 600), wp: L(0, 6.283) });
    const swl = L(170, 320), small = L(1.6, 3.4), med = L(6, 14), lr = L(520, 900), Ar = L(16, 36), Hfar = L(220, 520), rho0 = 3000 + size * 0.6, rho1 = rho0 + L(4500, 7000);
    const sp = form === 'spur' ? { u: L(-0.25, 0.25) * size, h: L(26, 46), w: L(240, 420), lean: L(-0.35, 0.35) } : null;
    const land = (x, y) => {
      const u = toU(x, y), dv = toV(x, y) - vf(u), sgn = dv * sd >= 0 ? 1 : -1, S = side[sgn > 0 ? 0 : 1], ad = Math.abs(dv), pf = prof((ad - fw) / S.W); let h = -fall * u + S.H * pf;
      for (const q of tribs) {
        if (q.sg !== sgn) continue; const du = u - q.u - q.wa * Math.sin(ad / q.wl + q.wp); if (Math.abs(du) > q.w * 3.2) continue;
        const wt = q.w * (0.55 + 0.45 * cl(ad / S.W, 0, 1.5)), head = 1 - sm((ad / S.W - q.head) / 0.3); h -= q.c * S.H * pf * head * Math.exp(-(du * du) / (wt * wt));
      }
      if (sp && sgn > 0) { const e = (u - sp.u - sp.lean * ad) / sp.w; if (Math.abs(e) < 3) h += sp.h * Math.exp(-e * e) * sm((ad - fw * 0.6) / 420); }
      h += Ar * (N.ridged(x / lr, y / lr, s + 3, 4) - 0.55) * (0.25 + Math.min(1, pf)) + N.fbm(x / 520, y / 520, s + 9, 3) * med + N.fbm(x / swl, y / swl, s, 2) * small * 2.5;
      const rho = Math.hypot(x - cx, y - cy); if (rho > rho0) h += Hfar * sm((rho - rho0) / (rho1 - rho0)) * (0.35 + 0.65 * N.ridged(x / 2300, y / 2300, s + 11, 4)) * (0.45 + 0.55 * Math.min(1, pf));
      return h;
    };
    return { land, axis: [ux, uy], up: [-uy * sd, ux * sd], side: sd, fall, centre: [cx, cy], floorAt: u => vf(u) };
  }
  // The stream the lap crosses at the foot of a climb (Eau Rouge): where the lap comes down the land as it lies and goes up
  // again, on a stretch taken flat out or nearly (turning less than 25 degrees over 150 m), clear of the grid and the pits. It
  // comes down from a head a few hundred metres off and runs on down the hill. Null where the lap has no such place.
  function creekOf(d, V, lap) {
    const m = lap.pts.length, st = 12, n = Math.round(lap.L / st), L = d.R, X = [], Y = [], Z = []; let best = null;
    for (let i = 0; i < n; i++) { const p = lap.pts[Math.round(i * m / n) % m]; X.push(p[0]); Y.push(p[1]); Z.push(V.land(p[0], p[1])); }
    const w = i => ((i % n) + n) % n, hd = i => Math.atan2(Y[w(i + 1)] - Y[w(i - 1)], X[w(i + 1)] - X[w(i - 1)]);
    for (let i = Math.round(260 / st); i < n - Math.round(560 / st); i += 2) {
      let t = 0; for (let q = -6; q < 6; q++) t += Math.abs(U.wrapAngle(hd(i + q + 1) - hd(i + q))); if (t > 0.44) continue;
      let a = 0, b = 0; for (let q = 3; q <= 24; q++) { a = Math.max(a, Z[w(i - q)] - Z[i]); b = Math.max(b, Z[w(i + q)] - Z[i]); }
      const sc = 2.2 * Math.min(a, b, 14) + Math.min(38, Math.max(a, b)) + d.R(0, 9); if (!best || sc > best.sc) best = { sc, i };
    }
    if (!best || best.sc < 16) return null;
    const x = X[best.i], y = Y[best.i], h = hd(best.i); let ex = -Math.sin(h), ey = Math.cos(h); if (V.land(x + ex * 260, y + ey * 260) > V.land(x - ex * 260, y - ey * 260)) { ex = -ex; ey = -ey; }
    const c = { x, y, ex, ey, D: L(17, 30), w: L(58, 92), A: L(10, 40), l: L(250, 500), p: 0, head: L(500, 1100) };
    c.depth = (x, y) => { const a = (x - c.x) * c.ex + (y - c.y) * c.ey, b = -(x - c.x) * c.ey + (y - c.y) * c.ex - c.A * Math.sin(a / c.l + c.p); return Math.abs(b) > c.w * 3.5 ? 0 : -c.D * U.smooth((a + c.head) / 300) * Math.exp(-(b * b) / (c.w * c.w)); };
    return c;
  }

  function makePlace(d, own, seed, spec) {
    const K = KIND[own], kind = likeOf(own), asp = spec.aspect, area = spec.area, turn = d.R(0, 2 * PI), ca = Math.cos(turn), sa = Math.sin(turn);
    // the ground that could be had: a few straight edges (a road, a river, a neighbour's fence), its size from the lap's length
    const n = spec.edges, ph = d.R(0, 2 * PI), E = [], a0 = Math.sqrt(asp), b0 = 1 / a0;
    for (let i = 0; i < n; i++) {
      const a = ph + (i + d.R(-0.3, 0.3)) * 2 * PI / n, u = Math.cos(a), v = Math.sin(a), c = Math.hypot(a0 * u, b0 * v) * d.R(0.86, 1.14), l = 1;
      E.push({ a: (u * ca - v * sa) / l, b: (u * sa + v * ca) / l, c });
    }
    let P = [[-9, -9], [9, -9], [9, 9], [-9, 9]]; for (const e of E) P = clipPoly(P, e.a, e.b, e.c);
    const f = Math.sqrt(area / polyArea(P)); for (const e of E) e.c *= f; P = P.map(p => [p[0] * f, p[1] * f]);
    const cx = P.reduce((s, p) => s + p[0], 0) / P.length, cy = P.reduce((s, p) => s + p[1], 0) / P.length, size = Math.sqrt(area);
    // (which edges are which: the longest first; a shore lies away from the public road, and the land rises from it)
    const len = E.map((e, i) => { let l = 0; for (let k = 0; k < P.length; k++) { const p = P[k], q = P[(k + 1) % P.length]; if (Math.abs(e.a * p[0] + e.b * p[1] - e.c) < 1 && Math.abs(e.a * q[0] + e.b * q[1] - e.c) < 1) l = Math.hypot(p[0] - q[0], p[1] - q[1]); } return [l, i]; }).sort((p, q) => q[0] - p[0]);
    let shore = null, roadS = -1; if (spec.water === 'shore') { roadS = len[d.I(2)][1]; const o = E[roadS]; shore = len.filter(q => q[0] > 120 && E[q[1]].a * o.a + E[q[1]].b * o.b < 0.12).map(q => q[1]).slice(0, 3); }
    // the land's own form
    const forms = [], spot = q => [cx + (d.r() - 0.5) * size * q, cy + (d.r() - 0.5) * size * q];
    const axis = () => { const p = spot(0.6), a = d.R(0, 2 * PI), c = Math.cos(a), s = Math.sin(a), A = d.R(20, 90), l = d.R(180, 420), q = d.R(0, 6.28); return (x, y) => { const u = (x - p[0]) * c + (y - p[1]) * s; return -(x - p[0]) * s + (y - p[1]) * c + A * Math.sin(u / l + q); }; };
    const form = spec.form; let V = null;
    if (K.valley) V = valleyLand(d, seed, cx, cy, size, turn, (a, b) => { let w = 0; for (const p of P) w = Math.max(w, Math.abs((p[0] - cx) * a + (p[1] - cy) * b)); return w; }, form);
    else {
    if (form === 'valley') { const D = axis(), w = d.R(0.22, 0.4) * size, h = d.R(16, 26); forms.push((x, y) => { const q = D(x, y) / w; return h * (1 - Math.exp(-q * q)); }); }
    if (form === 'scarp' || form === 'plateau') { const D = axis(), w = d.R(0.1, 0.24) * size, h = d.R(14, 24); forms.push((x, y) => h * 0.5 * (1 + Math.tanh(D(x, y) / w))); }
    if (form === 'hill' || form === 'bowl' || form === 'spur') { const m = form === 'spur' ? 1 : d.yes(0.4) ? 2 : 1; for (let q = 0; q < m; q++) { const p = spot(0.9), a = d.R(0, PI), c = Math.cos(a), s = Math.sin(a), rx = d.R(0.25, 0.5) * size, ry = rx * d.R(0.45, 0.9), h = d.R(14, 26) * (form === 'bowl' ? -1 : 1); forms.push((x, y) => { const u = ((x - p[0]) * c + (y - p[1]) * s) / rx, v = (-(x - p[0]) * s + (y - p[1]) * c) / ry; return h * Math.exp(-u * u - v * v); }); } }
    if (form === 'dunes') { const a = d.R(0, 2 * PI), c = Math.cos(a), s = Math.sin(a), wl = own === 'dunes' ? d.R(230, 430) : d.R(420, 800), q = d.R(0, 6.28), w2 = waves(d, 2, 500, 900, 1); forms.push((x, y) => 5 * Math.pow(0.5 + 0.5 * Math.sin((x * c + y * s) / wl * 6.283 + q + w2(x, y)), 1.6)); }
    if (form === 'side' || form === 'spur' || form === 'valley' && kind === 'mountain') { const D = axis(), w = d.R(0.5, 0.8) * size, h = d.R(38, 60); forms.push((x, y) => { const q = D(x, y) / w; return h * (q > 0 ? q * q / (0.35 + q) : 0.15 * q * q); }); }
    }
    if (shore) { const h = d.R(12, 22), w = d.R(200, 420); forms.push((x, y) => { let m = 1e9; for (const i of shore) m = Math.min(m, E[i].c - E[i].a * x - E[i].b * y); return h * (1 - Math.exp(-Math.max(0, m) / w)); }); }
    const ta = d.R(0, 2 * PI), tl = kind === 'mountain' ? d.R(0.006, 0.02) : d.R(0.001, 0.007), tx = Math.cos(ta) * tl, ty = Math.sin(ta) * tl;
    const W = waves(d, 5, 240, 900, kind === 'mountain' ? 4 : 2.2);
    const H0 = V ? V.land : (x, y) => { let h = (x - cx) * tx + (y - cy) * ty + W(x, y); for (const q of forms) h += q(x, y); return h; };
    // read from a grid while the route is looked for
    const g = 25, pad = 150, x0 = Math.min(...P.map(p => p[0])) - pad, y0 = Math.min(...P.map(p => p[1])) - pad, x1 = Math.max(...P.map(p => p[0])) + pad, y1 = Math.max(...P.map(p => p[1])) + pad;
    const nx = Math.ceil((x1 - x0) / g) + 2, ny = Math.ceil((y1 - y0) / g) + 2, A = new Float32Array(nx * ny);
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) A[j * nx + i] = H0(x0 + i * g, y0 + j * g);
    const H = (x, y) => { const u = U.clamp((x - x0) / g, 0, nx - 1.001), v = U.clamp((y - y0) / g, 0, ny - 1.001), i = u | 0, j = v | 0, a = u - i, b = v - j, k = j * nx + i; return (A[k] * (1 - a) + A[k + 1] * a) * (1 - b) + (A[k + nx] * (1 - a) + A[k + nx + 1] * a) * b; };
    // what stands in the way: a lake, a village, a wood nobody may fell, a farm
    const keep = [], nk = spec.keep;
    const want = []; if (spec.water === 'lake') want.push('lake'); for (let i = 0; i < nk; i++) want.push(d.pick(K.keep || (kind === 'modern' ? { rock: 2, basin: 1 } : kind === 'mountain' ? { wood: 3, rock: 2, farm: 1 } : { wood: 3, village: 2, farm: 2 })));
    for (const w of want) {
      const s = w === 'lake' ? d.R(0.1, 0.19) * size : w === 'village' ? d.R(70, 130) : w === 'farm' ? d.R(45, 70) : d.R(60, 150);
      for (let t = 0; t < 8; t++) { const p = spot(0.95); if (keep.some(k => Math.hypot(k.x - p[0], k.y - p[1]) < k.rx + s + 160)) continue; const a = d.R(0, PI), q = d.R(0.5, 0.95); keep.push({ kind: w, x: p[0], y: p[1], rx: s, ry: s * q, c: Math.cos(a), s: Math.sin(a) }); break; }
    }
    // the edge a public road runs along, and the edge the river makes
    let roadEdge = shore ? roadS : len[d.yes(0.7) ? 0 : 1][1], riverEdge = spec.water === 'river' ? len.map(q => q[1]).filter(i => i !== roadEdge)[d.I(2)] : -1;
    // (in a valley the river is the lowest edge, and the road runs along the hill, not up it)
    if (V) {
      const lie = len.filter(q => q[0] > size * 0.35).map(([, i]) => { const e = E[i], q = P.filter(p => Math.abs(e.a * p[0] + e.b * p[1] - e.c) < 1), z = [0, 0.25, 0.5, 0.75, 1].map(t => H(q[0][0] + (q[q.length - 1][0] - q[0][0]) * t, q[0][1] + (q[q.length - 1][1] - q[0][1]) * t)); return { i, low: z.reduce((a, b) => a + b, 0) / 5, rise: Math.max(...z) - Math.min(...z) }; });
      if (riverEdge >= 0) riverEdge = lie.slice().sort((a, b) => a.low - b.low)[0].i;
      const r = lie.filter(q => q.i !== riverEdge).sort((a, b) => a.rise - b.rise); if (r.length) roadEdge = r[0].i;
    }
    return { valley: V, kind: own, E, P, cx, cy, size, H, H0, keep, roadEdge, riverEdge, shore, edgeLen: len, inside: (x, y, m) => { for (const e of E) if (e.a * x + e.b * y > e.c - m) return false; for (const k of keep) { const u = (x - k.x) * k.c + (y - k.y) * k.s, v = -(x - k.x) * k.s + (y - k.y) * k.c, a = k.rx + m * 0.6, b = k.ry + m * 0.6; if (u * u / (a * a) + v * v / (b * b) < 1) return false; } return true; } };
  }

  // ---------- the corner ----------
  // How a corner turns between its two straights: of the real laps' corners 44 % hold one radius, 19 % tighten, 24 %
  // open, 15 % have two apexes (mostly the long ones).
  function shapeOf(d, R, deg, lean) {
    const a = Math.abs(deg);
    if (a < 24) return { shape: R, ease: [d.R(0.3, 0.6), 0.3, d.R(0.3, 0.8)] };
    const W = lean || (a > 125 ? { one: 2, tight: 1.6, open: 1.8, two: 4.4, three: 1.2 } : a > 75 ? { one: 4, tight: 1.8, open: 2.2, two: 2 } : { one: 5, tight: 1.8, open: 2 });
    const k = d.R(1.6, 2.9), e = [d.R(0.3, 0.75), d.R(0.2, 0.45), d.R(0.35, 0.95)];
    switch (d.pick(W)) {
      case 'tight': return { shape: [[R * k, d.R(0.9, 1.9)], [R, 1]], ease: e };
      case 'open': return { shape: [[R, 1], [R * k, d.R(0.8, 1.7)]], ease: e };
      case 'two': return { shape: [[R * d.R(1, 1.35), 1], [R * d.R(2.6, 5), d.R(0.35, 0.8)], [R * d.R(1, 1.5), d.R(0.7, 1.5)]], ease: e };
      case 'three': return { shape: [[R * d.R(1.6, 2.4), 1], [R, d.R(0.8, 1.4)], [R * d.R(1.5, 2.6), d.R(0.7, 1.3)]], ease: e };
      default: return { shape: R, ease: e };
    }
  }
  // (its curve, drawn when first asked for: most corners tried are never reached)
  const curveOf = c => c.q || (c.q = F1.CircuitKit.cornerCurve(c.shape, c.ease, c.th, Math.max(7, Math.min(16, c.R * 0.33))));
  // one corner: turning (degrees, clockwise positive), tightest radius, the straight before it
  function corner(d, deg, R, gap, o) {
    const s = shapeOf(d, R, deg, o && o.lean), th = deg * D2R;
    return Object.assign({ deg, th, R, gap, shape: s.shape, ease: s.ease, q: null }, o && o.tag ? { tag: o.tag } : null);
  }

  // ---------- the phrases ----------
  // What a driver takes as one thing. Angles, radii and the gaps inside a phrase as measured on the real laps: after a
  // corner less than 60 m away the next turns the other way five times in six; those gaps have a median of 16 m.
  // s: the way it turns first; c: the lap's own scales (radii, gaps)
  const LINK = d => d.ln(15, 0.8, 5, 58);
  const PHRASE = {
    hair: (d, s, g, c) => (d.yes(0.4)
      ? [corner(d, s * d.R(138, 186), d.ln(34, 0.25, 26, 60) * c.rk, g)]
      : [corner(d, s * d.R(122, 176), d.ln(16.5, 0.22, 12, 26), g)]),
    sq: (d, s, g, c) => [corner(d, s * d.ln(87, 0.18, 62, 120), d.ln(21.5, 0.4, 13, 58) * c.rk, g)],
    med: (d, s, g, c) => [corner(d, s * d.ln(68, 0.3, 36, 118), d.ln(74, 0.33, 42, 150) * c.rk, g)],
    kink: (d, s, g, c) => [corner(d, s * d.ln(27, 0.35, 13, 48), d.ln(170, 0.35, 90, 320) * c.rk, g)],
    chic: (d, s, g) => {
      const a = d.R(44, 92), R = d.ln(18.5, 0.25, 16, 31), out = [corner(d, s * a, R, g, { lean: { one: 1, tight: 1 } }), corner(d, -s * a * d.R(0.62, 1.25), R * d.R(0.9, 1.9), d.ln(10, 0.6, 4, 34), { lean: { one: 1, open: 2 } })];
      if (d.yes(0.3)) out.push(corner(d, s * d.R(22, 62), R * d.R(1.2, 3), d.ln(12, 0.6, 4, 40)));
      return out;
    },
    fchic: (d, s, g, c) => { const a = d.R(26, 58), R = d.ln(62, 0.3, 36, 115) * c.rk; return [corner(d, s * a, R, g), corner(d, -s * a * d.R(0.6, 1.4), R * d.R(0.7, 1.7), LINK(d))]; },
    ess: (d, s, g, c) => {
      const n = 3 + d.I(3), out = [], tr = d.R(0.78, 1.24); let R = d.ln(tr < 1 ? 105 : 58, 0.25, 38, 170) * c.rk, a = d.R(36, 76);
      for (let i = 0; i < n; i++) { out.push(corner(d, s * U.clamp(a * d.R(0.68, 1.35), 24, 112), U.clamp(R * d.R(0.8, 1.25), 24, 190), i ? LINK(d) : g)); s = -s; R *= tr; }
      return out;
    },
    dbl: (d, s, g, c) => { const f = d.yes(0.5), a = d.R(38, 90), b = d.R(38, 96), R1 = d.ln(f ? 62 : 32, 0.3, 18, 130) * c.rk, R2 = d.ln(f ? 30 : 58, 0.3, 16, 120) * c.rk; return [corner(d, s * a, R1, g), corner(d, s * b, R2, d.R(24, 120))]; },
    sweep: (d, s, g, c) => [corner(d, s * d.R(112, 222), d.ln(62, 0.35, 34, 135) * c.rk, g, { lean: { one: 0.8, tight: 1.6, open: 1.4, two: 3.4, three: 1.6 } })],
    comp: (d, s, g, c) => { const a = d.R(60, 150), out = [corner(d, s * a, d.ln(62, 0.35, 34, 130) * c.rk, g), corner(d, -s * d.R(86, 172), d.ln(24, 0.35, 13, 48), LINK(d))]; return d.yes(0.35) ? out.reverse().map((q, i) => corner(d, q.deg, q.R, i ? LINK(d) : g)) : out; },
    tech: (d, s, g, c) => {
      const n = 3 + d.I(2), out = [];
      for (let i = 0; i < n; i++) { out.push(corner(d, s * d.ln(78, 0.38, 34, 168), d.ln(27, 0.4, 16, 70) * c.rk, i ? (d.yes(0.6) ? LINK(d) : d.R(50, 150)) : g)); if (d.yes(0.78)) s = -s; }
      return out;
    },
  };
  // what each stretch of a lap is made of
  const ROLE = {
    power: { hair: 2.4, sq: 2.6, chic: 2, kink: 2.5, med: 1.4, sweep: 0.8, fchic: 0.8 },
    flow: { ess: 3, sweep: 1.7, med: 2, kink: 2.7, fchic: 1.6, comp: 1, dbl: 0.8 },
    tech: { sq: 1.8, hair: 1.5, tech: 2.6, dbl: 1.4, chic: 0.9, comp: 1.6, sweep: 1 },
  };
  // (one corner in three is followed at once by another the other way: the flick out of a hairpin, the kink before the
  // next straight)
  function tail(d, items, c) {
    const l = items[items.length - 1]; if (items.length > 2 || !d.yes(0.27)) return items;
    return items.concat([corner(d, -Math.sign(l.deg) * d.ln(56, 0.42, 18, 118), d.ln(48, 0.58, 20, 190) * c.rk, LINK(d))]);
  }
  // A run between two phrases. Of a real lap's straights only two thirds of the length is dead straight: a road bends
  // round a wood or along a slope, a few degrees over a hundred metres and more.
  function withBend(d, items) {
    const g = items[0].gap;
    if (g < 110 || !d.yes(g > 300 ? 0.88 : 0.68)) return items;
    const two = g > 380 && d.yes(0.4), n = two ? 2 : 1, out = []; let left = g, s = d.sg();
    for (let i = 0; i < n; i++) {
      const deg = s * d.ln(10, 0.5, 3, 27), f = d.R(0.45, 0.95) / n, R = U.clamp(f * g / Math.abs(deg * D2R) * 0.8, 455, 1700); let b = corner(d, deg, R, 0, { tag: 'bend' });
      if (curveOf(b).L > g * 0.94 / n) b = corner(d, deg * g * 0.85 / n / curveOf(b).L, R, 0, { tag: 'bend' }); if (curveOf(b).L > g * 0.94 / n || Math.abs(b.deg) < 2) return items;
      b.gap = Math.max(4, (g / n - curveOf(b).L) * d.R(0.15, 0.85)); left -= b.gap + curveOf(b).L; out.push(b); s = -s;
    }
    if (left < 4) return items;
    return out.concat([Object.assign({}, items[0], { gap: left })], items.slice(1));
  }

  // ---------- 3. the route ----------
  const SEP = 48;   // metres between the centre lines of two parts of the lap (they may come closer round a hairpin)
  const limAt = a => Math.min(SEP, 14 + 0.14 * a);
  // lays items down from a state; null when it leaves the ground, the water or its own way
  function lay(P, st, items, S0) {
    let x = st.x, y = st.y, h = st.h, L = st.L, T = st.T, up = st.up;
    const X = [], Y = [], S = [], Z = [], at = []; let steep = 0, hz = P.H(x, y), lx = x, ly = y, bx0 = 1e9, by0 = 1e9, bx1 = -1e9, by1 = -1e9;
    const put = (px, py, s, k) => {
      if (!P.inside(px, py, 34)) return false;
      const hh = P.H(px, py), l = Math.hypot(px - lx, py - ly);
      if (l > 0.5) { const g = Math.abs(hh - hz) * P.zk / l, m = k ? P.gC : P.gS; if (g > m) steep += (g / m - 1) * l; if (hh > hz) up += (hh - hz) * P.zk; }
      hz = hh; lx = px; ly = py; X.push(px); Y.push(py); S.push(s); Z.push(hh * P.zk);
      if (px < bx0) bx0 = px; if (px > bx1) bx1 = px; if (py < by0) by0 = py; if (py > by1) by1 = py;
      return true;
    };
    for (const it of items) {
      const c = Math.cos(h), s = Math.sin(h), m = Math.max(1, Math.ceil(it.gap / 24)), q = curveOf(it), n = q.pts.length - 1;
      for (let k = 1; k <= m; k++) if (!put(x + c * it.gap * k / m, y + s * it.gap * k / m, L + it.gap * k / m, 0)) return null;
      x += c * it.gap; y += s * it.gap; L += it.gap; at.push([x, y, h, L]);
      for (let k = 1; k <= n; k++) { const p = q.pts[k]; if (!put(x + p[0] * c - p[1] * s, y + p[0] * s + p[1] * c, L + q.L * k / n, 1)) return null; }
      x += q.x * c - q.y * s; y += q.x * s + q.y * c; h += it.th; L += q.L; T += it.th;
    }
    const ch = { X, Y, S, Z, bx0, by0, bx1, by1 };
    if (!selfClear(ch)) return null; if (!clear(ch, st, S0, null)) return null;
    return { x, y, h, L, T, up, ch, par: st, items, at, steep, apart: apart(P, ch, st) };
  }
  // Two parts side by side at different heights: metres of height no bank between them could make up, over the length
  // it lasts. A road is not laid like that where the land lets it go elsewhere.
  function apart(P, c, st) {
    let sum = 0; const n = c.X.length, R = 125;
    for (let q = st; q; q = q.par) {
      const o = q.ch; if (!o || o.bx0 > c.bx1 + R || o.bx1 < c.bx0 - R || o.by0 > c.by1 + R || o.by1 < c.by0 - R) continue;
      for (let i = 0; i < n; i += 2) { let w = 0; for (let j = 0; j < o.X.length; j += 2) { const dx = c.X[i] - o.X[j], dy = c.Y[i] - o.Y[j], d2 = dx * dx + dy * dy; if (d2 > R * R) continue; const d = Math.sqrt(d2); if (c.S[i] - o.S[j] < 1.4 * d + 60) continue; w = Math.max(w, Math.abs(c.Z[i] - o.Z[j]) - P.fill * Math.max(0, d - 80) - 1.5); } sum += w; }
    }
    return sum;
  }
  function selfClear(c) {
    const n = c.X.length;
    for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) { const a = c.S[j] - c.S[i]; if (a < 100) continue; const m = limAt(a), dx = c.X[i] - c.X[j], dy = c.Y[i] - c.Y[j]; if (dx * dx + dy * dy < m * m) return false; }
    return true;
  }
  // clear of what was laid before and of the start straight; Lt: the finished lap's length, when it is known
  function clear(c, st, S0, Lt) {
    const n = c.X.length;
    for (let q = st; q; q = q.par) {
      const o = q.ch; if (!o) continue;
      if (o.bx0 > c.bx1 + SEP || o.bx1 < c.bx0 - SEP || o.by0 > c.by1 + SEP || o.by1 < c.by0 - SEP) continue;
      for (let i = 0; i < n; i++) for (let j = o.X.length - 1; j >= 0; j--) { const dx = c.X[i] - o.X[j], dy = c.Y[i] - o.Y[j], d2 = dx * dx + dy * dy; if (d2 > SEP * SEP) continue; const a = c.S[i] - o.S[j]; if (a < 100) continue; const m = limAt(a); if (d2 < m * m) return false; }
    }
    // (the start straight, with room on its pit side for the lane, the garages and the ground behind them)
    for (let i = 0; i < n; i++) {
      const dx = c.X[i] - S0.x, dy = c.Y[i] - S0.y, u = dx * S0.c + dy * S0.s, v = -dx * S0.s + dy * S0.c;
      if (u > S0.start + 60 || u < -S0.back - 60) continue;
      const near = Math.max(0, u - S0.start, -S0.back - u), a = Lt ? Math.min(c.S[i] - u, Lt - c.S[i] + u) : c.S[i] - u, m = Math.min(a < 420 ? 14 + 0.14 * a : 999, v * S0.pit > 0 ? 68 : 52);
      if (a > 100 && v * v + near * near < m * m) return false;
    }
    return true;
  }
  // The last corner, on to the start straight's line, heading home: its size is drawn and the straight before it
  // solved, or the other way about. It must be done `back` metres before the line, or the grid would stand in a bend.
  function home(P, d, st, S0, spec) {
    let th = U.wrapAngle(S0.h - st.h); const need = S0.dir * 2 * PI - st.T;
    if (Math.abs(need - th) > 0.01) { if (Math.abs(need - th - 2 * PI * Math.sign(need - th)) > 0.01 || Math.abs(need) > 4.2) return null; th = need; }
    const deg = th / D2R, a = Math.abs(deg); if (a < 14 || a > 225) return null;
    const c = Math.cos(st.h), s = Math.sin(st.h), v0 = -(st.x - S0.x) * S0.s + (st.y - S0.y) * S0.c, vh = -c * S0.s + s * S0.c;   // (sideways of the line, and per metre on)
    if (a < 150 && v0 * vh >= 0) return null;
    for (let t = 0; t < 4; t++) {
      let R = a < 45 ? d.ln(120, 0.4, 50, 260) : a < 110 ? d.ln(44, 0.5, 15, 120) : d.ln(30, 0.45, 13, 80);
      let it = corner(d, deg, R * (a > 45 && a < 120 ? spec.rk : 1), 0);
      const lat = q => { const k = curveOf(q); return (k.x * c - k.y * s) * -S0.s + (k.x * s + k.y * c) * S0.c; };
      let g = -(v0 + lat(it)) / vh;
      if (!(g >= 6 && g <= spec.gapMax)) {
        // (the straight drawn, the corner stretched to fit)
        g = d.ln(120, 0.7, 12, 500); const k = -(v0 + g * vh) / lat(it); if (!(k > 0.5 && k < 2.6) || R * k < 12.5 || R * k > 260) continue;
        const sc = q => (Array.isArray(q) ? q.map(r => [r[0] * k, r[1]]) : q * k), shape = sc(it.shape);
        it = Object.assign({}, it, { R: R * k, shape, q: F1.CircuitKit.cornerCurve(shape, it.ease, th, Math.max(6, Math.min(14, R * k * 0.3))) });
        g = -(v0 + lat(it)) / vh; if (!(g >= 6 && g <= spec.gapMax)) continue;
      }
      it.gap = g;
      const ex = st.x + c * g + curveOf(it).x * c - it.q.y * s, ey = st.y + s * g + it.q.x * s + it.q.y * c, u = (ex - S0.x) * S0.c + (ey - S0.y) * S0.s;
      if (u > -S0.back || u < -spec.backMax) continue;
      const Lt = st.L + g + it.q.L - u; if (Lt < spec.len[0] || Lt > spec.len[1]) continue;
      const items = g > 260 ? null : [it], e = layHome(P, st, items || [it], S0, Lt); if (!e) continue;
      e.Lt = Lt; e.back = -u; return e;
    }
    return null;
  }
  function layHome(P, st, items, S0, Lt) {
    const it = items[0], X = [], Y = [], S = [], Z = [], c = Math.cos(st.h), s = Math.sin(st.h), m = Math.max(1, Math.ceil(it.gap / 20)), q = curveOf(it), n = q.pts.length - 1; let steep = 0, hz = P.H(st.x, st.y);
    let bx0 = 1e9, by0 = 1e9, bx1 = -1e9, by1 = -1e9;
    const put = (x, y, l) => { if (!P.inside(x, y, 34)) return false; const h = P.H(x, y), k = X.length, dl = k ? Math.hypot(x - X[k - 1], y - Y[k - 1]) : 20; steep += Math.max(0, Math.abs(h - hz) * P.zk / Math.max(4, dl) / P.gS - 1) * dl; hz = h; X.push(x); Y.push(y); S.push(l); Z.push(h * P.zk); bx0 = Math.min(bx0, x); bx1 = Math.max(bx1, x); by0 = Math.min(by0, y); by1 = Math.max(by1, y); return true; };
    for (let k = 1; k <= m; k++) if (!put(st.x + c * it.gap * k / m, st.y + s * it.gap * k / m, st.L + it.gap * k / m)) return null;
    const x = st.x + c * it.gap, y = st.y + s * it.gap, L = st.L + it.gap;
    for (let k = 1; k <= n; k++) { const p = q.pts[k]; if (!put(x + p[0] * c - p[1] * s, y + p[0] * s + p[1] * c, L + q.L * k / n)) return null; }
    // (and the rest of the straight, from the corner to where the pits' own stretch begins)
    const ex = X[X.length - 1], ey = Y[Y.length - 1], r = Lt - (L + q.L) - S0.back, mm = Math.floor(r / 20);
    for (let k = 1; k <= mm; k++) if (!put(ex + S0.c * r * k / mm, ey + S0.s * r * k / mm, L + q.L + r * k / mm)) return null;
    const ch = { X, Y, S, Z, bx0, by0, bx1, by1 };
    if (!selfClear(ch) || !clear(ch, st, S0, Lt)) return null;
    return { st, items, ch, at: [[x, y, st.h, L]], steep, apart: apart(P, ch, st) };
  }

  // metres of open ground straight ahead
  function reach(P, st) { const c = Math.cos(st.h), s = Math.sin(st.h); let t = 2000; for (const e of P.E) { const q = e.a * c + e.b * s; if (q > 0.01) t = Math.min(t, (e.c - 40 - e.a * st.x - e.b * st.y) / q); } return Math.max(0, t); }

  // the lap's outline and what it says about it
  function outline(e, S0) {
    const C = []; for (let q = e.st; q; q = q.par) if (q.ch) C.push(q.ch); C.reverse(); C.push(e.ch);
    const X = [], Y = []; for (let k = 0; k <= 8; k++) { const u = -S0.back + (S0.back + S0.start) * k / 8; X.push(S0.x + S0.c * u); Y.push(S0.y + S0.s * u); }
    for (const c of C) for (let i = 0; i < c.X.length; i++) { X.push(c.X[i]); Y.push(c.Y[i]); }
    return { X, Y };
  }
  // the same line as points that stand evenly along it
  function evenly(O, n = 384) {
    const m = O.X.length, S = [0]; for (let i = 1; i <= m; i++) S.push(S[i - 1] + Math.hypot(O.X[i % m] - O.X[i - 1], O.Y[i % m] - O.Y[i - 1]));
    const out = []; for (let i = 0, k = 0; i < n; i++) { const s = S[m] * i / n; while (k < m - 1 && S[k + 1] < s) k++; const t = (s - S[k]) / Math.max(1e-6, S[k + 1] - S[k]), a = k, b = (k + 1) % m; out.push([O.X[a] + (O.X[b] - O.X[a]) * t, O.Y[a] + (O.Y[b] - O.Y[a]) * t]); }
    return out;
  }
  function shape(X, Y) {
    const n = X.length, id = Array.from({ length: n }, (_, k) => k).sort((a, b) => X[a] - X[b] || Y[a] - Y[b]), H = [], cr = (o, a, b) => (X[a] - X[o]) * (Y[b] - Y[o]) - (Y[a] - Y[o]) * (X[b] - X[o]);
    for (let p = 0; p < 2; p++) { const base = H.length; for (let k = 0; k < n; k++) { const i = id[p ? n - 1 - k : k]; while (H.length >= base + 2 && cr(H[H.length - 2], H[H.length - 1], i) <= 0) H.pop(); H.push(i); } H.pop(); }
    let per = 0, ha = 0, L = 0, A = 0, box = 1e18, asp = 1;
    for (let k = 0; k < H.length; k++) {
      const a = H[k], b = H[(k + 1) % H.length], ex = X[b] - X[a], ey = Y[b] - Y[a], l = Math.hypot(ex, ey) || 1; per += l; ha += X[a] * Y[b] - X[b] * Y[a];
      let u0 = 1e9, u1 = -1e9, v0 = 1e9, v1 = -1e9; for (const i of H) { const u = (X[i] * ex + Y[i] * ey) / l, v = (Y[i] * ex - X[i] * ey) / l; u0 = Math.min(u0, u); u1 = Math.max(u1, u); v0 = Math.min(v0, v); v1 = Math.max(v1, v); }
      const ar = (u1 - u0) * (v1 - v0); if (ar < box) { box = ar; asp = Math.max(u1 - u0, v1 - v0) / Math.max(1, Math.min(u1 - u0, v1 - v0)); }
    }
    for (let i = 0; i < n; i++) { const j = (i + 1) % n; L += Math.hypot(X[j] - X[i], Y[j] - Y[i]); A += X[i] * Y[j] - X[j] * Y[i]; }
    return { L, fold: L / per, fill: Math.abs(A) / Math.abs(ha), hull: Math.abs(ha) / 2, asp };
  }

  // where the start straight lies: along the lie of the land and, more often than not, beside one of the ground's edges
  function mainStraight(P, d, spec) {
    let best = null;
    for (let t = 0; t < 140; t++) {
      const main = d.R(spec.main[0], spec.main[1]) * (t > 80 ? 0.86 : 1), start = U.clamp(main * d.R(0.3, 0.62), 165, Math.max(166, main - 310)), dir = spec.dir;
      let h, x, y, edge = -1;
      const pitIn = spec.pitIn, side = pitIn ? dir : -dir;
      if (d.yes(0.75)) {
        const w = P.edgeLen[Math.min(P.edgeLen.length - 1, Math.floor(d.r() * d.r() * P.edgeLen.length))], e = P.E[edge = w[1]], off = d.R(pitIn ? 48 : 105, pitIn ? 130 : 190);
        // (the edge's outward normal is on the lap's outside: left for a clockwise lap)
        h = Math.atan2(e.b, e.a) + dir * PI / 2 + d.R(-0.1, 0.1); const q = d.R(-0.35, 0.35) * w[0], m = P.P.reduce((a, p) => (Math.abs(e.a * p[0] + e.b * p[1] - e.c) < 1 ? [a[0] + p[0] / 2, a[1] + p[1] / 2] : a), [0, 0]);
        x = m[0] - e.a * off - e.b * q; y = m[1] - e.b * off + e.a * q;
      } else { h = d.R(0, 2 * PI); x = P.cx + d.R(-0.4, 0.4) * P.size; y = P.cy + d.R(-0.4, 0.4) * P.size; }
      const c = Math.cos(h), s = Math.sin(h), back = 300; let cost = d.R(0, 1.2), ok = true, z0 = null, zl = 1e9, zh = -1e9;
      for (let u = -main + start - 30; u <= start + 40 && ok; u += 30) { const px = x + c * u, py = y + s * u; if (!P.inside(px, py, 40)) ok = false; const z = P.H(px, py) * P.zk; if (z0 != null) cost += Math.max(0, Math.abs(z - z0) / 30 - 0.018) * 16; z0 = z; zl = Math.min(zl, z); zh = Math.max(zh, z); cost += Math.abs(P.H(px - s * 20 * side, py + c * 20 * side) - P.H(px, py)) * P.zk * 0.012; }
      for (const [u, v] of [[start + 95, 0], [start + 60, dir * 150], [-main + start - 60, dir * 110]]) if (!P.inside(x + c * u - s * v, y + s * u + c * v, 36)) ok = false;
      if (!ok) continue;
      // (the middle of the ground on the lap's inside, or the straight cuts it in two)
      const inn = ((P.cx - x) * -s + (P.cy - y) * c) * dir / P.size; if (inn < -0.05) cost += 4; cost -= Math.min(0.45, inn) * 2;
      if (!best || cost < best.cost) best = { x, y, h, c, s, start, back, main, dir, pit: side, cost, edge };
    }
    return best;
  }

  // How far it is home from here by a way that is still open: the ground in squares of 40 m, those the lap has taken
  // shut. Without it most searches walled themselves in. Infinity when no way is left.
  const CELL = 40;
  function wayHome(P, S0, tx, ty) {
    const x0 = Math.min(...P.P.map(p => p[0])), y0 = Math.min(...P.P.map(p => p[1])), nx = Math.ceil((Math.max(...P.P.map(p => p[0])) - x0) / CELL) + 1, ny = Math.ceil((Math.max(...P.P.map(p => p[1])) - y0) / CELL) + 1;
    const base = new Uint8Array(nx * ny), shut = new Uint8Array(nx * ny), dist = new Float32Array(nx * ny), qu = new Int32Array(nx * ny * 9);
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) if (!P.inside(x0 + (i + 0.5) * CELL, y0 + (j + 0.5) * CELL, 30)) base[j * nx + i] = 1;
    const mark = (A, x, y, m) => { const i0 = Math.max(0, Math.floor((x - m - x0) / CELL)), i1 = Math.min(nx - 1, Math.floor((x + m - x0) / CELL)), j0 = Math.max(0, Math.floor((y - m - y0) / CELL)), j1 = Math.min(ny - 1, Math.floor((y + m - y0) / CELL)); for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) { const dx = x0 + (i + 0.5) * CELL - x, dy = y0 + (j + 0.5) * CELL - y; if (dx * dx + dy * dy < m * m) A[j * nx + i] = 1; } };
    for (let u = -S0.back; u <= S0.start; u += 20) mark(base, S0.x + S0.c * u, S0.y + S0.s * u, 46);
    const at = (x, y) => { const i = Math.floor((x - x0) / CELL), j = Math.floor((y - y0) / CELL); return i < 0 || j < 0 || i >= nx || j >= ny ? -1 : j * nx + i; };
    // (the squares each laid piece shuts, worked out once, with how far along the lap; the rim of the ground is shut, so
    // no step needs to look whether it leaves the grid)
    for (let i = 0; i < nx; i++) base[i] = base[(ny - 1) * nx + i] = 1; for (let j = 0; j < ny; j++) base[j * nx] = base[j * nx + nx - 1] = 1;
    const cells = ch => {
      if (ch.cells) return ch.cells; const C = [], m = 42;
      for (let p = 0; p < ch.X.length; p++) { const x = ch.X[p], y = ch.Y[p], i0 = Math.max(0, Math.floor((x - m - x0) / CELL)), i1 = Math.min(nx - 1, Math.floor((x + m - x0) / CELL)), j0 = Math.max(0, Math.floor((y - m - y0) / CELL)), j1 = Math.min(ny - 1, Math.floor((y + m - y0) / CELL)); for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) { const dx = x0 + (i + 0.5) * CELL - x, dy = y0 + (j + 0.5) * CELL - y; if (dx * dx + dy * dy < m * m) C.push(j * nx + i, ch.S[p]); } }
      return (ch.cells = C);
    };
    const NB = [-1, 1, -nx, nx, -nx - 1, -nx + 1, nx - 1, nx + 1];
    return st => {
      shut.set(base); const lim = st.L - 70; for (let q = st; q; q = q.par) if (q.ch) { const C = cells(q.ch); for (let i = 0; i < C.length; i += 2) if (C[i + 1] < lim) shut[C[i]] = 1; }
      dist.fill(1e9); const goal = at(st.x, st.y); let a = 0, b = 0;
      for (const o of [0, 1, -1, nx, -nx]) { const t = at(tx, ty) + o; if (t >= 0 && t < shut.length && !shut[t]) { dist[t] = 0; qu[b++] = t; } }
      if (goal < 0) return Infinity;
      const gi = goal % nx, gj = (goal / nx) | 0; let m = 1e9;
      while (a < b) {
        const k = qu[a++], i = k % nx, j = (k / nx) | 0, v = dist[k];
        if (v > m + 1) break; if (i >= gi - 1 && i <= gi + 1 && j >= gj - 1 && j <= gj + 1 && v < m) m = v;
        for (let e = 0; e < 8; e++) { const t = k + NB[e]; if (shut[t]) continue; const w = v + (e > 3 ? 1.41 : 1); if (w < dist[t] - 0.01 && b < qu.length) { dist[t] = w; qu[b++] = t; } }
      }
      return m > 1e8 ? Infinity : m * CELL * 0.96;
    };
  }

  function search(P, d, S0, spec) {
    const B = 250, nb = Math.ceil(spec.len[1] / B) + 1, bucket = Array.from({ length: nb + 1 }, () => []), done = [];
    // the first corner after the line begins `start` metres on
    const x0 = S0.x + S0.c * S0.start, y0 = S0.y + S0.s * S0.start;
    const s0 = { x: x0, y: y0, h: S0.h, L: S0.start, T: 0, up: 0, c: 0, n: 0, types: '', par: null, first: 1 };
    bucket[0].push(s0);
    const hx = S0.x - S0.c * (S0.back + 60), hy = S0.y - S0.s * (S0.back + 60), Lm = (spec.len[0] + spec.len[1]) / 2, way = wayHome(P, S0, hx, hy);
    for (let b = 0; b < nb; b++) {
      const Q = bucket[b]; if (!Q.length) continue;
      Q.sort((p, q) => p.c - q.c);
      // (of the best few, those with an easy way home before those that would have to squeeze)
      const T = []; for (let i = 0; i < Q.length && T.length < spec.beam * 2.2; i++) { const st = Q[i], rem = Lm - st.L, w = st.first ? 0 : way(st); if (w > rem * 1.02 + 40) continue; st.w = st.c + Math.max(0, w / Math.max(60, rem) - 0.5) * 7; T.push(st); }
      T.sort((p, q) => p.w - q.w);
      for (let i = 0; i < T.length && i < spec.beam; i++) {
        const st = T[i];
        // (near the end: one corner more on the way home)
        if (st.L > spec.len[0] - spec.gapMax - 900) for (let t = 0; t < 16; t++) {
          const want = U.wrapAngle(S0.h - st.h) / D2R, deg = d.yes(0.6) ? want + d.sg() * d.R(35, 130) : d.sg() * d.R(25, 170); if (Math.abs(deg) < 16 || Math.abs(deg) > 200) continue;
          const R = Math.abs(deg) < 48 ? d.ln(120, 0.35, 55, 250) : Math.abs(deg) > 120 ? d.ln(26, 0.35, 14, 60) : d.ln(46, 0.5, 15, 120);
          const e = lay(P, st, [corner(d, deg, R * spec.rk, d.yes(0.3) ? LINK(d) : Math.min(reach(P, st) * d.R(0.2, 0.95), d.ln(spec.gap, 0.6, 62, spec.gapMax)))], S0); if (!e) continue;
          e.n = st.n + 1; e.types = st.types + 'z'; e.type = 'z'; e.c = st.c + e.steep * 0.012 + e.apart * 0.06; const z = home(P, d, e, S0, spec); if (z) { z.c = e.c; done.push(z); }
        }
        const far = st.first ? 0 : reach(P, st), role = spec.roles[Math.min(spec.roles.length - 1, Math.floor(st.L / Lm * spec.roles.length))], W = spec.mix[role];
        for (let t = 0; t < (st.first ? 90 : spec.tries); t++) {
          const type = d.pick(st.first && spec.t1 ? spec.t1 : W); let g = st.first ? 0 : d.yes(spec.longP) ? d.R(spec.long[0], spec.long[1]) : d.ln(spec.gap, 0.62, 62, spec.gapMax);
          if (!st.first && !d.yes(0.9)) g = d.R(28, 62);
          if (g > far - 25 && !st.first) g = Math.max(20, (far - 25) * d.R(0.45, 1));
          // (turned towards the inside of the lap more often the more turning is still owed)
          const owed = (S0.dir * 2 * PI - st.T) * S0.dir / (2 * PI), left = Math.max(0.08, 1 - st.L / Lm), sgn = d.yes(U.clamp(0.5 + 0.55 * (owed - left) + 0.16, 0.12, 0.92)) ? S0.dir : -S0.dir;
          let items = tail(d, PHRASE[type](d, sgn, g, spec), spec); if (!st.first) items = withBend(d, items);
          const e = lay(P, st, items, S0);
          if (!e) continue;
          const Td = e.T * S0.dir / D2R; if (Td < -230 || Td > 520 || e.L > spec.len[1] - 60) continue;
          const rem = Lm - e.L, dh = Math.hypot(e.x - hx, e.y - hy); if (dh > rem * 0.94 + 60) continue;
          e.n = st.n + 1; e.types = st.types + type[0]; e.type = type; e.m = (st.m || 0) + items.reduce((a, q) => a + (q.tag ? 0 : 1), 0);
          let c = st.c + e.steep * 0.012 + e.apart * 0.06 + d.R(0, 1.5);
          c += Math.max(0, dh / Math.max(80, rem) - 0.62) * 7;
          if (type === st.type) c += 0.9; const again = e.types.split(type[0]).length - 2; if (again > 1) c += 0.5 * (again - 1);
          // (no more corners a kilometre than real laps have)
          if (e.L > 1200) c += Math.max(0, e.m / e.L * 1000 - 3.7) * 1.1;
          c += Math.max(0, Td - 400) / 60 + Math.max(0, -90 - Td) / 60;
          e.c = c;
          if (e.L > spec.len[0] - spec.gapMax - 700) { const z = home(P, d, e, S0, spec); if (z) { z.c = c; done.push(z); } }
          bucket[Math.min(nb, Math.max(b + 1, Math.floor(e.L / B)))].push(e);
        }
      }
      bucket[b] = null;
      if (done.length > 260) break;
    }
    return done;
  }
  // about how long a lap takes (as verify() does it on the finished road, from the corners' own radii in steps of 10 m)
  function lapTime(C, first, L) {
    const n = Math.max(20, Math.round(L / 10)), v = new Float64Array(n).fill(90); let s = 0;
    C.forEach((q, i) => { s += i ? q.gap : first; const l = curveOf(q).L, a = Math.sqrt(31 * q.R); for (let u = s + l * 0.12; u < s + l * 0.9; u += 5) { const k = Math.floor(u / L * n) % n, m = Math.abs((u - s) / l - 0.5) < 0.26 ? a : a * 1.18; if (m < v[k]) v[k] = m; } s += l; });
    for (let p = 0; p < 2; p++) { for (let k = 1; k <= n; k++) v[k % n] = Math.min(v[k % n], Math.sqrt(v[k - 1] ** 2 + 210)); for (let k = n - 1; k >= 0; k--) v[k] = Math.min(v[k], Math.sqrt(v[(k + 1) % n] ** 2 + 720)); }
    let t = 0; for (const q of v) t += L / n / q; return t;
  }
  // the finished laps of one search against what was asked for and what real laps are like
  function judge(e, S0, spec) {
    const O = outline(e, S0), sh = shape(O.X, O.Y), C = corners(e), km = e.Lt / 1000; let c = e.c * 0.12 + (e.steep * 0.012 + e.apart * 0.06) * 0.6;
    const real = C.filter(q => !q.tag), turn = real.reduce((a, q) => a + Math.abs(q.deg), 0) / km, slow = real.filter(q => q.R < 32).length, fast = real.filter(q => q.R > (spec.rk < 1 ? 86 : 95)).length;
    e.sh = sh; e.C = C; e.turn = turn;
    if (!slow || !fast || real.length < 8 || real.length > Math.max(21, 4.3 * km)) return 99;
    c += 6 * Math.abs(sh.fold - spec.fold) + 1.4 * Math.abs(Math.log(sh.asp / spec.aspect)) + Math.abs(turn - spec.turn) / 24 + 0.9 * Math.abs(real.length / km - spec.turn / 74);
    // straights: the longest, and how many of 400 m and more, as asked
    const run = []; let acc = 0; for (const q of C) { acc += q.gap; if (q.tag === 'bend') acc += curveOf(q).L; else { run.push(acc); acc = 0; } }
    run[0] = S0.start + e.back; e.time = lapTime(C, run[0], e.Lt) * 0.94; if (e.time < 57 || e.time > 101) return 99; c += 0.35 * (Math.max(0, e.time - 94) + Math.max(0, 64 - e.time)); const long = run.filter(v => v > 400).length; c += 1.2 * Math.abs(long - spec.nLong); e.runs = run;
    // no comb of hairpins, and no start straight shut in on both sides: the crowd and the road come up to it from outside
    c += 0.8 * Math.max(0, real.filter(q => Math.abs(q.deg) > 138).length - 1 - 0.45 * km);
    { const shut = new Uint8Array(12), w = S0.back + S0.start; for (let i = 0; i < O.X.length; i++) { const dx = O.X[i] - S0.x, dy = O.Y[i] - S0.y, u = dx * S0.c + dy * S0.s, v = (-dx * S0.s + dy * S0.c) * -S0.dir; if (v > 30 && v < 420 && u > -S0.back && u < S0.start) shut[Math.floor((u + S0.back) / w * 11.99)] = 1; } c += shut.reduce((a, b) => a + b, 0) / 12 * 3.5; }
    // the same gap or the same corner again and again is what gives a drawn lap away
    for (let i = 0; i < real.length; i++) for (let j = i + 1; j < real.length; j++) { const p = real[i], q = real[j], k = Math.abs(Math.abs(p.deg) - Math.abs(q.deg)) / 12 + Math.abs(Math.log(p.R / q.R)) / 0.18; if (k < 1) c += (1 - k) * 0.5; }
    return c;
  }
  function corners(e) { const L = []; for (let q = e.st; q; q = q.par) if (q.items) for (let i = q.items.length - 1; i >= 0; i--) L.push(Object.assign({ at: q.at[i] }, q.items[i])); L.reverse(); L.push(Object.assign({ at: e.at[0] }, e.items[0])); return L; }

  // ---------- 4. the design ----------
  // the corners as the points js/circuitkit.js reads: where the straights either side meet, two points for one that
  // turns so far that they do not
  function vertices(C) {
    const v = [];
    for (const q of C) {
      const [x, y, h] = q.at, c = Math.cos(h), s = Math.sin(h), Q = F1.CircuitKit.cornerCurve(q.shape, q.ease, q.th), o = Object.assign({ ease: q.ease }, q.o), rd = (a, b) => [Math.round(a * 100) / 100, Math.round(b * 100) / 100];
      const W = p => [x + p[0] * c - p[1] * s, y + p[0] * s + p[1] * c];
      if (Math.abs(q.deg) < 126) { const sn = Math.sin(q.th), t1 = Q.x - Q.y / sn * Math.cos(q.th); v.push(rd(x + c * t1, y + s * t1).concat([q.shape, q.name || null, o])); continue; }
      // (the line between the two points touches the corner half way round)
      let k = 0; while (k < Q.hd.length - 1 && Math.abs(Q.hd[k]) < Math.abs(q.th) / 2) k++;
      const p = W(Q.pts[k]), a = h + q.th / 2, ca = Math.cos(a), sa = Math.sin(a), e = W([Q.x, Q.y]), b = h + q.th, cb = Math.cos(b), sb = Math.sin(b);
      const meet = (p0, d0, p1, d1) => { const D = d0[0] * d1[1] - d0[1] * d1[0], t = ((p1[0] - p0[0]) * d1[1] - (p1[1] - p0[1]) * d1[0]) / D; return [p0[0] + d0[0] * t, p0[1] + d0[1] * t]; };
      const A = meet([x, y], [c, s], p, [ca, sa]), Z = meet(p, [ca, sa], e, [cb, sb]);
      v.push(rd(A[0], A[1]).concat([q.shape, q.name || null, Object.assign({ join: 1 }, o)]), rd(Z[0], Z[1]).concat([q.R, null, {}]));
    }
    return v;
  }

  // ---------- known shapes ----------
  // How the road turns along the lap (its heading less an even turn, at 48 places, ten degrees a letter), for the real
  // circuits and the ones the game comes with: kept only so that nothing like them is ever made. A fixed table, so that
  // an id builds the same circuit whatever else the game holds.
  const SIGN = 48, KNOWN = (
    'hgffefbbcdfggfebcbejjnonmkkjihdebaZZYXWWbgjkjjii UWhiiigigfgffedeffhhtwppokeYWWdXVbfjklljgeaZacWV nnrqmmvidYXWWVQIRZacdcbdhiihehdgjgfeddcfllkghmpo ' +
    'eddcbhggffeecaaelllkkjhhksuvvunhfcVUVWVUTTYZcfff poonqw31z2w04xsolmpwvwsfgjklnngYRPNMLKKIEBBECGHG edcccmhiihggqrospns0zxofedccaRLJNQSabaZYYXfhhgff ' +
    'fffgfefhijkrttx1xlhjtohdXSRQPRUWcbbaZYYZbebbihhg hgfeedcbbhcehlnnnnv020pljgbXYYdeedcbQKKTWZZbdiih ddcdnsqpulbbcbYWYYaehgglntzxohfedbbdSQQTYZcfggfe ' +
    'gfeddclqrrqmbZdccbbXUXehhkigafhfcfihggnniWSVdihg cknntsnicYeoiVUfedcbaaZYXfkjjmnlhmhbebdbVTdgffed aaYWhijjmigjkhafggfffeidcbaYWanlkkjjiihgffefccba ' +
    'gfedcaZYcinlkjjkjmkjiidXVVXcdbaZZhmlfggfeggghhgh hhhmmlljijfZUZaaekWWdkkkllllmljkjjeaWWWXSPZghihh ehmmmojjihjjhXWVUTdefcjiihnqhejlljhgfeXSRSbchgff ' +
    'USOOTffeedcbaaZYaglhciiihhijigfeeenswpstsqmghXWV dffeddcgjjihgffeeeeedccilmjgddhilprlgffedcaSPYdc giYYdeglkkllmnjifdaZWYZZcebgffgjhaijjjjgcgffedcc ' +
    'edWVWilkjjihggfegmt0srrqiXagfZUSSagghgdRMXeihhgf 58899852100yxvqhaYZbcegXPQQUYaYUQJKQLLMIMUYYXWWV eddknmlkkjouv00wnjihhgcQLKLXXRVUTZeddcccbjihhgfe ' +
    'lkjmfgfhebfbVYXYXWdnolihfjkigihecgcYYaaabbcnnmml ooffaWSRRVQQVegfgfcbcddcccghYfhmllkjihhgfeouxtqp qkebcaZZXZdddddcdgourmopmjebaZbYZYYZaaabkskZhkjl ' +
    'iklq1xqponmjeSVZWTWXWWXbgaZYdihhgffccidfedccgjih miklkfeaZZabglpkjonkfYWVUNVdchehhgfeeeddeccdfqpp fnsqgYWcedddihddjhcZddekqpkjjihklcUTTUWhihgffedc ' +
    'ikkrnhhknigkkhbadZTSTWaglkeijfhheccddddccfkgfeed YcgflmllkjjppggjgfeVTUXZYabcchghomkmlihfedccbaZZ bflpogjmllkhgchgacWUTUfjkfeedccdgdkjiihggfedccba ' +
    'hswpihggfedUTXdYghgeZYadihggggggfedccbbgihggffii hmmlicbehkmqrpnkdWXaXdkkjWSTZfhggjhXVZhihgffedcc UTYbcfbWWWVWijihggfeddcjefgfeeeejrvurngelrqliZVV ' +
    'dccbabhihedffeipomlfZahhfcgfmooprsocaZYSRQTfgffe hgffittsnmlkdRSWWVabbgjjjbYXWXgihggfhfcbbbilkjii edccbdikkmjajoskrpgmjVbflcdXQTTWWeeiljbalibdhgff ' +
    'feddcelnnmlggfaXXWZjihhgfcbcdccffgjgcegecgjjihgg edcbbdkvonmllkeYacgihmrpkmfeWQPRUWWjiaaceiihhgfe cbbaZYagjjieiiihfdcckonhdemmnsqvvjcbZSRSRTegfeed ' +
    'ddcckohgggffegopnmlkorrldWUUUTXXXYhjgjgebYZgggfe hgfegqvusrnihhfVNPRXXefffdVTXffeffffiiedcdjkkjih dcbbjqqplilhgebabcfjipvrnfXWUTSWdedhgffgfeeabfed ' +
    'feedcbfhlorpggqwvtjicXYTSVaeehihllkaWWVTPZfiihhg dccbidbcfdgeYfejmllkjkvyxxwohbabiUTXXWVUTTYdgffe hhgijgiotsrrqpookcWWcURPMRSbedcccbdffefeafhgkkji ' +
    'edcbedbdghhggmkddjkhhpoomgZXWWcdcbaXbedjkjihhgfe gfeddceikklnnnooljgcaTRQSeeedcbcddddgkggifeijihg dcbblgeffedceqqpkjdeginpkdaVZaZYXWYfeggijihggfed ' +
    'ffedcZaaaigaekjhedejjihikffgdfqrpopnaXVWWTVchihg dcbbaaimlkklkkgedeedcefaXXbefkjecdiiihjjigeddfee ggfeddccfkppjfmmebZXWYhhgfeedcbbbjkieegfcaajjjih').split(' ').map(s => Array.from(s, c => ('ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789'.indexOf(c) - 31) * 10));
  function signature(p) {
    const n = p.length, M = SIGN * 8, f = new Array(SIGN).fill(0); let A = 0, h = 0, o = null; for (let i = 0; i < n; i++) { const a = p[i], b = p[(i + 1) % n]; A += a[0] * b[1] - b[0] * a[1]; }
    const at = i => p[Math.floor((A < 0 ? M - i : i) * n / M) % n];   // (the points stand evenly along the lap)
    for (let i = 0; i < M; i++) { const a = at(i), b = at((i + 1) % M), t = Math.atan2(b[1] - a[1], b[0] - a[0]); if (o != null) h += U.wrapAngle(t - o); o = t; f[i >> 3] += (h / D2R - 360 * i / M) / 8; }
    const m = f.reduce((a, b) => a + b) / SIGN; return f.map(v => v - m);
  }
  // degrees between two shapes at their best fit, turned, mirrored or run the other way; the same circuit surveyed twice
  // is 2 to 22 apart, no two different ones less than 27
  function apartFrom(a, b) { let best = 1e9; for (let w = 0; w < 2; w++) for (let s = 0; s < SIGN; s++) { let d = 0; for (let i = 0; i < SIGN && d < best; i++) { const k = (i + s) % SIGN, v = a[i] - (w ? -b[(SIGN - k) % SIGN] : b[k]); d += v * v; } if (d < best) best = d; } return Math.sqrt(best / SIGN); }
  const alike = p => { const s = signature(p); let m = 1e9; for (const k of KNOWN) m = Math.min(m, apartFrom(s, k)); return m; };

  // ---------- one candidate ----------
  // The value of an option: the player's, or the one dealt to the seed. (each option has a step of its own: dealt in
  // step with each other, a historic circuit was always a short one)
  function chosen(kind, seed, opt, key) {
    const n = OPT.findIndex(q => q.key === key), V = OPT[n].values; if (key === 'e' && kind === 'modern') return 2;
    if (opt && opt[key] != null) return U.clamp(opt[key] | 0, 0, V.length - 1);
    const W = {}; V.forEach((v, i) => { W[i] = v.weight == null ? 1 : v.weight; }); return dealt(deal(seed, kind, 12 + n), W) | 0;
  }
  const LEN = [[3500, 4300], [4400, 5250], [5350, 6150]];
  function specOf(seed, k, kind, opt, d) {
    const O = key => chosen(kind, seed, opt, key), K = KIND[kind], D = n => deal(seed, kind, n);
    const era = O('e'), l = O('l'), c = O('c'), s = O('s'), h = O('h'), w = O('w'), r = O('r');
    const len0 = U.lerp(LEN[l][0], LEN[l][1], D(0)) * (l === 2 ? [0.92, 1, 1.07] : [0.95, 1, 1.03])[c], spec = { era, l, c, s, h, w, r, len: [len0 * 0.92, len0 * 1.09], beam: 14, tries: 13 };
    spec.form = dealt(D(1), K.forms); spec.origin = dealt(D(2), K.origin); spec.water = dealt(D(3), K.water);
    if (spec.origin === 'field' && spec.water === 'river') spec.water = 'none'; spec.dir = D(4) < 0.72 ? 1 : -1; spec.aspect = Math.exp(U.lerp(Math.log(1.3), Math.log(5), D(5)));
    spec.fold = U.lerp(1.08, 1.5, Math.pow(D(6), 1.3)); spec.pitIn = D(7) < 0.6;
    spec.keep = d.pick(k < 6 ? { 0: 3, 1: 4, 2: 2 } : { 0: 1 }) | 0; spec.edges = +d.pick({ 3: 1, 4: 2, 5: 3, 6: 3, 7: 1 });
    // (a place that gave nothing in two tries gives way to another, and what the seed was dealt to less extreme wishes)
    const ease = Math.min(1, Math.floor(k / 2) * 0.16); spec.aspect = Math.pow(spec.aspect, 1 - 0.55 * ease); spec.fold = U.lerp(spec.fold, 1.2, 0.8 * ease); spec.ease = ease;
    spec.main = [[510, 740], [690, 1030], [960, 1290]][s]; { const m = [0.25 * len0, 0.27 * len0]; spec.main = spec.main.map((v, i) => Math.min(v, m[i])); } spec.gap = [128, 165, 205][s]; spec.gapMax = [520, 760, 1080][s]; spec.long = [[260, 480], [380, 720], [560, 1050]][s]; spec.longP = [0.05, 0.15, 0.28][s]; spec.nLong = [1.3, 3, 4.6][s]; spec.backMax = Math.max(480, spec.main[1] * 0.72);
    spec.rk = [0.82, 1, 1.42][c]; spec.turn = [284, 236, 166][c] * [1.06, 1, 0.9][s];
    const M = [{ hair: 1.5, sq: 1.5, chic: 1.4, tech: 1.4, ess: 0.7, kink: 0.6, med: 0.6, sweep: 0.8 }, {}, { hair: 0.55, sq: 0.6, chic: 0.5, tech: 0.4, ess: 1.5, kink: 1.7, med: 1.7, sweep: 1.4, fchic: 1.4 }][c];
    // (what was there first: public roads bend and rarely double back, an airfield's perimeter is straights and square
    // corners on level ground, only ground bought for the purpose is folded at will)
    const N = { roads: { kink: 1.7, med: 1.4, fchic: 1.3, tech: 0.5, dbl: 0.6, hair: 0.85 }, field: { sq: 1.7, kink: 1.2, chic: 1.3, hair: 1.2, ess: 0.6, tech: 0.7, sweep: 0.8 }, built: { tech: 1.1, ess: 1.1, comp: 1.1 } }[spec.origin];
    if (spec.origin === 'field') { spec.form = 'plateau'; spec.edges = 3 + spec.edges % 2; spec.aspect = Math.pow(spec.aspect, 0.65); spec.main = spec.main.map(v => v * 1.08); spec.nLong += 0.7; spec.turn *= 0.95; }
    if (spec.origin === 'roads') { spec.fold = 1.02 + (spec.fold - 1.02) * 0.75; spec.turn *= 0.94; spec.gap *= 1.06; }
    // (chicanes and hairpins came with the slower, safer circuits; before that a lap was sweeps and kinks)
    const Y = [{ chic: 0.35, fchic: 0.7, kink: 1.4, sweep: 1.25, tech: 0.7 }, {}, kind === 'modern' ? {} : { chic: 1.25, hair: 1.2, tech: 1.2, kink: 0.85 }][era];
    spec.mix = {}; for (const q2 in ROLE) { spec.mix[q2] = {}; for (const t in ROLE[q2]) spec.mix[q2][t] = ROLE[q2][t] * (M[t] || 1) * (N[t] || 1) * (Y[t] || 1); }
    // the hull a lap of this length and fold fills, and the ground a third larger
    const per = len0 / spec.fold, q = spec.aspect; spec.area = (1.72 + 0.45 * ease) * Math.pow(per / (2 * (Math.sqrt(q) + 1 / Math.sqrt(q))), 2);
    const RO = [['power', 'tech', 'flow', 'power'], ['flow', 'power', 'tech'], ['tech', 'flow', 'power'], ['power', 'flow', 'tech'], ['flow', 'tech', 'power', 'flow'], ['power', 'flow', 'power', 'tech']]; spec.roles = RO[Math.floor(D(8) * RO.length)];
    spec.t1 = [{ hair: 1, sq: 1 }, { chic: 1, fchic: 1 }, { med: 1, comp: 1, dbl: 1 }, { sweep: 1, sq: 1 }, { ess: 1, kink: 0.6 }][Math.floor(D(9) * 5)];
    return spec;
  }

  const routeKey = (kind, seed, k, opt) => kind + ' ' + F1.TrackGen3.idOf(KIND[kind].place || kind, seed, k, opt, 12);
  function route(kind, seed, k, opt) {
    const K = KIND[kind], dp = part(seed, Math.floor(k / 2), 'place'), spec = specOf(seed, k, kind, opt, dp), P = makePlace(dp, kind, seed, spec);
    // (the land's own relief against what the lap is to climb: its heights are stretched once the lap is known)
    let lo = 1e9, hi = -1e9; for (const p of P.P) for (let t = 0; t <= 1; t += 0.25) { const z = P.H(P.cx + (p[0] - P.cx) * t, P.cy + (p[1] - P.cy) * t); lo = Math.min(lo, z); hi = Math.max(hi, z); }
    const dm = part(seed, k, 'main'), dh = part(seed, k, 'height'); spec.climb = dh.R(K.range[spec.h][0], K.range[spec.h][1]);
    P.zk = spec.climb / Math.max(4, (hi - lo) * 0.8); P.gS = K.g[0]; P.gC = K.g[1]; P.fill = K.fill;
    // (a default circuit's lap is written down, js/default-routes.js: only the search for it is spared, a quarter to a
    // third of the work, all else is made as ever and comes out the same)
    const kept = F1.Routes && F1.Routes[routeKey(kind, seed, k, opt)]; if (kept) return { P, spec, S0: Object.assign({}, kept.S0), lap: { back: kept.back, C: kept.C.map(q => Object.assign({}, q, { th: q.deg * D2R })) }, found: 1, kept: true };
    const S0 = mainStraight(P, dm, spec); if (!S0) return { fail: 'no straight', P, spec };
    const done = search(P, part(seed, k, 'route'), S0, spec); if (!done.length) return { fail: 'no lap', P, spec, S0 };
    for (const e of done) e.j = judge(e, S0, spec); done.sort((a, b) => a.j - b.j);
    if (done[0].j >= 99) return { fail: 'variety', P, spec, S0 };
    // (the best one that is not the outline of a circuit everybody knows)
    let best = null; for (let i = 0; i < done.length && i < 6 && done[i].j < 99 && !best; i++) if (alike(evenly(outline(done[i], S0))) >= 30) best = done[i];
    if (!best) return { fail: 'known shape', P, spec, S0 };
    return { P, spec, S0, lap: best, found: done.length };
  }

  // Its heights. The land's own along the lap, its relief stretched so the lap climbs what it was asked to, then graded
  // as a road is: no steeper than a limit that is lower in corners, on the grid and in the pit lane, and drawn together
  // where two parts pass side by side, so that a bank can join them.
  function limitGrade(z, g, ds) {
    const n = z.length, a = Float64Array.from(z), b = Float64Array.from(z), st = i => (g[i] + g[(i + 1) % n]) / 2 * ds;
    for (let p = 0; p < 2; p++) {
      for (let i = 0; i < n; i++) { const j = (i + 1) % n; a[j] = Math.min(a[j], a[i] + st(i)); b[j] = Math.max(b[j], b[i] - st(i)); }
      for (let i = n - 1; i >= 0; i--) { const j = (i + 1) % n; a[i] = Math.min(a[i], a[j] + st(i)); b[i] = Math.max(b[i], b[j] - st(i)); }
    }
    return a.map((v, i) => (v + b[i]) / 2);
  }
  const span = z => { let a = 1e9, b = -1e9; for (const v of z) { if (v < a) a = v; if (v > b) b = v; } return [a, b]; };
  function heights(P, spec, kind, lap, pit, room, width, fr) {
    const K = KIND[kind], sm = F1.CircuitKit.smoothLoop, M = Math.round(lap.L / 10), ds = lap.L / M, X = [], Y = [], raw = new Float64Array(M), n = lap.pts.length;
    for (let i = 0; i < M; i++) { const p = lap.pts[Math.min(n - 1, Math.round(i * n / M))]; X.push(p[0]); Y.push(p[1]); raw[i] = P.H0(p[0], p[1]); }
    let g = new Float64Array(M).fill(K.g[0]);
    for (const c of lap.corners) { const a = Math.round(c.in * M), m = Math.round((((c.out - c.in) % 1) + 1) % 1 * M), v = c.R < 26 ? Math.min(0.065, K.g[1]) : c.R < 80 ? K.g[1] : K.g[0]; for (let q = -2; q <= m + 2; q++) { const i = (a + q + M) % M; g[i] = Math.min(g[i], v); } }
    for (let i = 0; i < M; i++) { const s = i * ds, r = s > lap.L / 2 ? s - lap.L : s; if (r > -250 && r < 70) g[i] = 0.018; else if (r > pit.entry - 20 && r < pit.exit + 20) g[i] = Math.min(g[i], 0.035); }
    g = sm(g.map((_, i) => { let m = 9; for (let q = -3; q <= 3; q++) m = Math.min(m, g[(i + q + M) % M]); return m; }), 2);
    // (the ground each part takes to its barriers, by the rules of js/tracks.js build0, near enough: the bank between
    // two parts has only what they leave)
    const kap = new Float64Array(M), hd = i => { const a = lap.pts[((Math.round((i - 0.6) * n / M)) % n + n) % n], b = lap.pts[Math.round((i + 0.6) * n / M) % n]; return Math.atan2(b[1] - a[1], b[0] - a[0]); };
    for (let i = 0; i < M; i++) kap[i] = U.wrapAngle(hd(i + 0.5) - hd(i - 0.5)) / ds;
    let E = new Float64Array(M); const modern = kind === 'modern', half = width / 2 + 1.6;
    for (const sd of [1, -1]) {
      let b = new Float64Array(M);
      for (let i = 0; i < M; i++) { let kk = 0; for (let q = -2; q <= 7; q++) { const v = kap[(i - q + M) % M]; if (Math.abs(v) > Math.abs(kk)) kk = v; } let a = 0; for (let q = -7; q <= 4; q++) a = Math.max(a, Math.abs(kap[(i + q + M) % M])); const out = Math.abs(kk) > 1 / 500 && Math.sign(kk) !== sd; b[i] = half + (modern ? (out ? 14 + Math.min(26, a * 900) * room + 6 * room : 14) : out && a > 1 / 260 ? 13.5 + Math.min(26, a * 900) * room + 5 * room : 12); }
      for (const c of lap.corners) { const o = c.o.run; if (!o || Math.sign(c.th) === sd) continue; const l = (((c.out - c.in) % 1) + 1) % 1 * M, a = Math.floor(c.in * M - 0.8 - 3.4 * c.hard), m = Math.ceil(l + 0.8 + 3.4 * c.hard + Math.min(4, l / 2)); for (let q = 0; q <= m; q++) b[(a + q + M) % M] = half + c.deep + o[2]; }
      for (const f of fr) if ((f[2] ? 1 : -1) === sd) for (let i = Math.floor(f[0] / ds); i <= f[1] / ds + 0.5; i++) { const q = i * ds; if (q > f[0] + 9 && q < f[1] - 9) b[((i % M) + M) % M] = half + f[4] + f[5]; }
      b = b.map((_, i) => { let m = 0; for (let q = -3; q <= 3; q++) m = Math.max(m, b[(i + q + M) % M]); return m; });
      for (let i = 0; i < M; i++) { let m = 0; for (let q = -3; q <= 3; q++) m += b[(i + q + M) % M] / 7; E[i] = Math.max(E[i], m + 4); }
    }
    for (let i = Math.floor(pit.entry / ds); i <= pit.exit / ds + 1; i++) E[(i + M) % M] = Math.max(E[(i + M) % M], pit.offset + 11);
    const pairs = [], slope = K.fill;
    for (let i = 0; i < M; i++) for (let j = i + 1; j < M; j++) { const dx = X[i] - X[j], dy = Y[i] - Y[j], d2 = dx * dx + dy * dy; if (d2 > 28900) continue; const d = Math.sqrt(d2), a = Math.min(j - i, M - j + i) * ds; if (a < 1.15 * d + 15) continue; pairs.push(i, j, Math.max(0, slope * (d - 2.5 - Math.min(E[i], d / 2 + 4) - Math.min(E[j], d / 2 + 4)) * 0.92 - 0.3)); }
    const level = (z, laid) => { const src = laid || z; for (let it = 0; it < (laid ? 1 : 40); it++) { const c = new Float64Array(M), w = new Float64Array(M); let top = 0; for (let p = 0; p < pairs.length; p += 3) { const i = pairs[p], j = pairs[p + 1], q = src[i] - src[j], x = Math.abs(q) - pairs[p + 2]; if (x <= 0) continue; top = Math.max(top, x); const m = Math.sign(q) * x / 2; c[i] -= m; w[i]++; c[j] += m; w[j]++; } if (top < 0.1) break; for (let i = 0; i < M; i++) if (w[i]) c[i] /= w[i]; const cs = sm(c, 2); for (let i = 0; i < M; i++) z[i] += cs[i] * (laid ? 1.6 : 1.25); } return z; };
    const r0 = span(raw), over = z => { let m = 0; for (let p = 0; p < pairs.length; p += 3) m = Math.max(m, Math.abs(z[pairs[p]] - z[pairs[p + 1]]) - pairs[p + 2]); return m; };
    let k = spec.climb / Math.max(1, r0[1] - r0[0]), z = null, best = null;
    for (let t = 0; t < 5; t++) {
      k = U.clamp(k, 0.15, 4); z = sm(raw.map(v => v * k), 3.2);
      for (let it = 0; it < 7; it++) { z = level(z); z = limitGrade(z, g, ds); if (it < 5) z = sm(z, 1.4); }
      const r = span(z), have = r[1] - r[0], x = over(z), c = Math.abs(have - spec.climb) / spec.climb + Math.max(0, x - 0.35) * 1.5;
      if (!best || c < best.c) best = { c, z, k, x }; if (c < 0.09) break;
      if (x > 0.35) k *= 0.75; else k *= U.clamp(spec.climb / Math.max(1, have), 0.6, 1.4);
    }
    z = best.z; k = best.k;
    // (the kit rounds every crest and dip off as a road is laid: what counts is the profile after that)
    const list = z => { const o = []; for (let i = 0; i < M; i += 3) o.push([i * ds, z[i]]); return o; };
    let laid = null; for (let it = 0; it < 18; it++) { laid = F1.CircuitKit.profile({ N: M, ds, kap }, lap, list(z)).z; best.x = over(laid); if (best.x < 0.3) break; level(z, laid); }
    if (best.x > 0.75) return { fail: 'heights', detail: best.x.toFixed(1) };
    // the whole site then stands so that the lap's lowest point is a few metres above the water
    let off = 0; for (let i = 0; i < M; i++) off += (z[i] - raw[i] * k) / M; const low = span(laid)[0], up = 4 - low;
    const at = (x, y) => P.H0(x, y) * k + off + up, out = []; for (let i = 0; i < M; i += 3) out.push([Math.round(i * ds), Math.round((z[i] + up) * 100) / 100]);
    return { z: out, X, Y, Z: laid.map(v => v + up), at, k, E, ds, x: best.x };
  }
  // the ground away from the road, as heights at places: the kit draws its land through them and the road
  // the water along a shore: from just outside each of its edges on, past both ends
  function shoreOf(P) {
    return P.shore.map(i => { const e = P.E[i], t = [-e.b, e.a], q = P.P.filter(p => Math.abs(e.a * p[0] + e.b * p[1] - e.c) < 1), m = [q.reduce((a, p) => a + p[0], 0) / q.length, q.reduce((a, p) => a + p[1], 0) / q.length], w = q.length > 1 ? Math.hypot(q[0][0] - q[1][0], q[0][1] - q[1][1]) / 2 : 100;
      return { w, at: (u, v) => [m[0] + t[0] * u + e.a * v, m[1] + t[1] * u + e.b * v], has: (x, y, r) => { const a = (x - m[0]) * t[0] + (y - m[1]) * t[1], v = (x - m[0]) * e.a + (y - m[1]) * e.b; return v > 8 - r && v < 760 + r && Math.abs(a) < w + 300 + r; } }; });
  }
  const shoreLevel = (P, h) => { let z = 1e9; for (const v of h.Z) z = Math.min(z, v); return Math.round((z - 2.4) * 10) / 10; };
  function spotsOf(P, h, kind) {
    const S = [], x0 = Math.min(...h.X), x1 = Math.max(...h.X), y0 = Math.min(...h.Y), y1 = Math.max(...h.Y), pad = 420, cl = kind === 'mountain' ? 1 : 0.8;
    let st = 170; while ((x1 - x0 + 2 * pad) * (y1 - y0 + 2 * pad) / (st * st * 0.87) > 72) st *= 1.08;
    const near = (x, y) => { let d = 1e9, k = 0; for (let i = 0; i < h.X.length; i += 2) { const q = (h.X[i] - x) ** 2 + (h.Y[i] - y) ** 2; if (q < d) { d = q; k = i; } } return [Math.sqrt(d), h.Z[k]]; };
    // (no steeper away from the road than a bank could stand)
    const put = (x, y) => { const n = near(x, y); if (n[0] < 90) return; const m = (n[0] - 45) * (kind === 'mountain' ? 0.5 : 0.22) * cl; S.push([Math.round(x), Math.round(y), Math.round(U.clamp(h.at(x, y), n[1] - m, n[1] + m) * 10) / 10]); };
    let r = 0; for (let y = y0 - pad; y <= y1 + pad; y += st * 0.87, r++) for (let x = x0 - pad + (r % 2) * st / 2; x <= x1 + pad; x += st) put(x, y);
    const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2; for (let k = 0; k < 14; k++) { const a = k / 14 * 2 * PI; put(cx + Math.cos(a) * ((x1 - x0) / 2 + 950), cy + Math.sin(a) * ((y1 - y0) / 2 + 950)); }
    // (a shore: the beach just outside the ground, the bed of the lake beyond, the other side)
    if (P.shore) {
      const lvl = shoreLevel(P, h), W = shoreOf(P); for (let i = S.length - 1; i >= 0; i--) if (W.some(w => w.has(S[i][0], S[i][1], 0))) S.splice(i, 1);
      for (const w of W) for (let u = -w.w - 260; u <= w.w + 260; u += Math.max(150, (w.w + 260) / 3)) for (const [v, dz] of [[16, 0.7], [90, -4], [330, -7], [640, -6], [830, 6]]) { const p = w.at(u, v); if (P.inside(p[0], p[1], -8) || near(p[0], p[1])[0] < 55 || v < 640 && W.some(o => o !== w && o.has(p[0], p[1], 40)) && v < 60) continue; S.push([Math.round(p[0]), Math.round(p[1]), Math.round((lvl + dz) * 10) / 10]); }
    }
    // (a lake lies in a hollow of its own; how high the water stands is seen once the land is built: waterLevels)
    for (const k of P.keep) if (k.kind === 'lake') {
      const u = s => [(s[0] - k.x) * k.c + (s[1] - k.y) * k.s, -(s[0] - k.x) * k.s + (s[1] - k.y) * k.c]; let low = 1e9;
      for (let i = S.length - 1; i >= 0; i--) { const q = u(S[i]), e = (q[0] / k.rx) ** 2 + (q[1] / k.ry) ** 2; if (e < 2.6) low = Math.min(low, S[i][2]); if (e < 1.1) S.splice(i, 1); }
      if (low > 1e8) low = near(k.x, k.y)[1];
      for (const [a, b, dz] of [[0, 0, -6], [0.5, 0, -4.5], [-0.5, 0, -4.5], [0, 0.5, -4.5], [0, -0.5, -4.5]]) S.push([Math.round(k.x + a * k.rx * k.c - b * k.ry * k.s), Math.round(k.y + a * k.rx * k.s + b * k.ry * k.c), Math.round((low + dz) * 10) / 10]);
    }
    return S;
  }

  // Each corner's own character: its camber, the room and the surface outside it, the road's width through it.
  // era 0: grass and gravel close by, as before 1980; 1: gravel; 2: paved where the braking is, gravel at the fast ones
  function edgeOf(d, C, lap, spec, kind, S0) {
    const era = spec.era, RM = [0.7, 1, 1.35][spec.r], n = C.length;
    for (let i = 0; i < n; i++) {
      const c = C[i], a = Math.abs(c.deg), o = c.o = {}; if (c.tag === 'bend') continue;
      const run = c.gap + (C[(i - 1 + n) % n].tag === 'bend' ? 200 : 0), v = Math.min(88, Math.sqrt(30 * c.R) + (run > 250 ? 14 : 0));
      // (most lean in 1.5 to 4 %, a few not at all or the wrong way, one in a dozen is banked)
      const x = d.r(); o.bank = Math.round((x < 0.1 ? -d.R(0.6, 2.4) : x < 0.19 ? d.R(0, 1) : x > 0.93 && c.R > 28 && a > 60 ? d.R(5.2, 6.6) : d.R(1.6, 4.2) * (c.R > 100 ? 0.8 : 1)) * 10) / 10;
      // (a slow corner never leans the wrong way: a car on its own ran wide out of those)
      if (c.R < 42) o.bank = Math.max(o.bank, 0.4);
      let dep = (v > 62 ? d.R(24, 40) : v > 40 ? d.R(18, 32) : d.R(11, 21)) + (run > 380 ? d.R(5, 12) : 0); if (a < 30) dep *= d.R(0.45, 0.8); dep = U.clamp(dep * RM * [0.72, 1, 1.05][era], 7, 52);
      const hard = v < 48 && run > 200, y = d.r(), T = era === 0 ? (y < 0.45 ? 'grass' : 'gravel') : era === 1 ? (hard && y < 0.3 ? 'tarmac' : y > 0.88 ? 'grass' : 'gravel') : kind === 'modern' ? (c.R > 85 && y < 0.5 ? 'gravel' : 'tarmac') : (hard ? (y < 0.8 ? 'tarmac' : 'gravel') : y < 0.72 ? 'gravel' : 'tarmac');
      if (a > 19 || c.R < 200) o.run = [T, Math.round(dep), Math.round(d.R(3, 8) * RM)];
    }
  }
  // The kit makes a paved or gravel run-off up to twice as deep where a slow corner ends a long straight, and lets it
  // begin earlier (js/circuitkit.js runsOf). The depths above are the ones meant, so what is written down for the kit is
  // less by as much. c.hard: how much is left to stop there, 0 to 1; c.deep: the depth as it will be built.
  function depths(lap) {
    const C = lap.corners, n = C.length, fr = v => ((v % 1) + 1) % 1;
    C.forEach((c, k) => {
      const r = c.o.run; c.hard = 0; if (!r) return;
      if (r[0] !== 'grass') c.hard = U.clamp((fr(c.in - C[(k + n - 1) % n].out) * lap.L - 160) / 480, 0, 1) * U.clamp((95 - c.R) / 45, 0, 1);
      const f = 1 + 0.95 * c.hard; r[1] = Math.max(6, Math.round(r[1] / f)); c.deep = r[1] * f;
    });
  }
  // Before and after a corner the ground outside it narrows to the straight's: [from, to, side, surface, depth, behind],
  // metres from the line. (the corner's own run-off reaches from 8 m before it, 42 m where the braking is hardest, to
  // 40 m after, js/circuitkit.js runsOf; each piece laps 16 m over it, so one eases into the other)
  function fringes(lap, kind) {
    const L = lap.L, out = [], own = [[], []];
    for (const c of lap.corners) if (c.o.run) { const l = (((c.out - c.in) % 1) + 1) % 1 * L; own[c.th > 0 ? 0 : 1].push([c.in * L - 8 - 34 * c.hard, c.in * L + l + Math.min(40, l / 2), c]); }
    for (const sd of [0, 1]) own[sd].forEach((q, i) => {
      const n = own[sd].length, r = q[2].o.run, nx = own[sd][(i + 1) % n], pv = own[sd][(i + n - 1) % n], wide = kind === 'modern' ? 5 : 4;
      const a0 = q[0] - 34, a1 = Math.max(a0, n > 1 ? pv[1] - (i ? 0 : L) - 16 : -1e9), b0 = q[1] + 62, b1 = Math.min(b0, n > 1 ? nx[0] + (i === n - 1 ? L : 0) + 16 : 1e9);
      if (q[0] - a1 > 16) out.push([a1, q[0] + 16, sd, kind === 'modern' ? 'tarmac' : 'grass', Math.max(wide, Math.round(q[2].deep * 0.45)), r[2]]);
      if (b1 - q[1] > 16) out.push([q[1] - 16, b1, sd, r[0], Math.max(wide, Math.round(q[2].deep * 0.5)), r[2]]);
    });
    return out;
  }
  function widthsOf(d, lap, spec, kind, S0) {
    const K = KIND[kind], f = [0.9, 1, 1.13][spec.w] * (kind === 'modern' ? 1 : [0.94, 1, 1.03][spec.era]), r2 = v => Math.round(U.clamp(v, 9.5, 17.5) * 2) / 2, base = r2(d.R(K.w[0], K.w[1]) * f), W = [], L = lap.L, C = lap.corners, n = C.length;
    const grid = r2(Math.max(12, base + d.R(0.8, 3))); W.push([-235, grid], [60, grid]);
    let old = kind !== 'modern' && d.yes(0.55) ? d.R(0.2, 0.6) : -1; const oldTo = old + d.R(0.12, 0.3);
    for (let i = 0; i < n; i++) {
      const c = C[i], p = C[(i - 1 + n) % n], gap = (((c.in - p.out) % 1) + 1) % 1 * L, nx = C[(i + 1) % n], gn = (((nx.in - c.out) % 1) + 1) % 1 * L, deg = Math.abs(c.th) / D2R; if (deg < 14) continue;
      const slow = c.R < 40, narrow = c.apex > old && c.apex < oldTo;
      let w = base + d.R(-0.7, 0.8) + (slow && gap > 300 ? d.R(1, 3.6) : 0) + (slow && deg > 120 ? d.R(0.3, 1.8) : 0) - (gap < 50 && gn < 50 ? d.R(0, 0.8) : 0) - (narrow ? d.R(0.7, 1.7) : 0);
      const a = c.in * L - Math.min(60, gap * 0.4), b = c.out * L + Math.min(40, gn * 0.4);
      if (a < 90 || b > L - 260) { if (c.in * L > 65 && c.apex * L > 80 && c.apex * L < L - 260) W.push([Math.max(70, c.apex * L), r2(Math.max(w, i ? 0 : grid))]); continue; }
      w = r2(w); W.push([a, w], [b, w]);
      if (gn > 330) W.push([(b + gn * 0.5 + c.out * L) / 2, r2(base + d.R(-0.5, 0.5) - (narrow ? 1 : 0))]);
    }
    // (no road narrows by more than a metre in twenty-five)
    W.sort((a, b) => a[0] - b[0]); for (let p = 0; p < 2; p++) { for (let i = 1; i < W.length; i++) W[i][1] = Math.min(W[i][1], W[i - 1][1] + Math.max(0.5, (W[i][0] - W[i - 1][0]) * 0.04)); for (let i = W.length - 2; i >= 0; i--) W[i][1] = Math.min(W[i][1], W[i + 1][1] + Math.max(0.5, (W[i + 1][0] - W[i][0]) * 0.04)); }
    return { base, w: W.map(q => [Math.round(q[0]), Math.round(q[1] * 10) / 10]) };
  }

  // The pit lane: no two alike (js/trackgen2.js, eighth layout, from nine surveyed circuits), and never across the
  // first corner: it rejoins before the braking, or runs on where the straight is short
  function pitOf(d, S0, back) {
    const bIn = Math.round(d.R(55, 135)), lo = Math.round(260 + 0.7 * bIn), hi = Math.min(400, back - 8), entry = -Math.round(hi > lo ? d.R(lo, hi) : Math.max(280, Math.min(lo, back - 4)));
    const room = S0.start - 12, exit = Math.round(U.clamp(d.R(170, 460), 136, Math.max(138, room))), bOut = Math.round(U.clamp(d.R(60, 160), 45, exit - 55));
    return { side: S0.pit, entry, exit, offset: Math.round(d.R(14, 25) * 2) / 2, lane: 12, bIn: Math.min(bIn, Math.max(50, Math.round((-entry - 255) / 0.7))), bOut };
  }
  function pitClear(tr, need) {
    const N = tr.N, ds = tr.ds, p = tr.pit;
    for (let i = 0; i < N; i += 2) {
      if (isNaN(p.off[i])) continue;
      const x = tr.x[i] + tr.nx[i] * p.off[i], y = tr.y[i] + tr.ny[i] * p.off[i]; let bad = false;
      tr.hash.near(x, y, need + p.lane, j => { let s = Math.abs(i - j); s = Math.min(s, N - s); if (s * ds > 150 && Math.hypot(tr.x[j] - x, tr.y[j] - y) < need + p.lane / 2) bad = true; });
      if (bad) return false;
    }
    return true;
  }

  // ---------- 5. the site ----------
  // What stands round the lap and why it stands there: the public road along one edge of the ground, the gate where it
  // passes closest to the paddock, the car parks between the two, stands where the braking is, woods on the slopes nobody
  // ploughs, fields beyond the fence. As js/circuitkit.js plan() reads it (world points; metres from the line on the lap).
  const NAMED = {
    lake: ['Mere', 'Boathouse', 'Reeds', 'Sluice'], village: ['Church', 'Smithy', 'Green Lane', 'School'], farm: ['Barn', 'Orchard', 'Dairy', 'Granary'], wood: ['Rookery', 'Coppice', 'Sawpit', 'Charcoal'], rock: ['Quarry', 'Ledge', 'Boulder', 'Shelf'], basin: ['Basin', 'Wadi', 'Salt Pan'],
    field: ['Hangar', 'Watch Office', 'Dispersal', 'Windsock', 'Perimeter', 'Fuel Store', 'Guardroom', 'Range'],
    park: ['Kiln', 'Furze', 'Long Acre', 'Drover', 'Millstone', 'Sheepfold', 'Beech Hanger', 'Lodge', 'Paddock Hill', 'Old Gate', 'Heron', 'Bracken', 'Keeper', 'Whitethorn'],
    classic: ['Turnpike', 'Milestone', 'Gorse', 'Hollow', 'Tollhouse', 'Shepherd', 'Ash Tree', 'Cutting', 'Brickyard', 'Signal', 'Weighbridge', 'Haystack', 'Beacon', 'Dyke'],
    mountain: ['Chapel', 'Sawmill', 'Saddle', 'Gorge', 'Larch', 'Refuge', 'Scree', 'Waterfall', 'Goat Track', 'Watershed', 'Terrace', 'Bridge', 'Overlook', 'Spring'],
    lakeside: ['Jetty', 'Boatyard', 'Heron', 'Shingle', 'Headland', 'Ferry', 'Willow', 'Bathing Place', 'Net Loft', 'Pike', 'Lido', 'Cove', 'Lantern', 'Alder'],
    airfield: ['Threshold', 'Taxiway', 'Control', 'Barrack', 'Bomb Store', 'Ropewalk', 'Hardstand', 'Beacon', 'Long Mile', 'Crosswind', 'Flare Path', 'Mess Hall', 'Fence', 'Loop'],
    dunes: ['Lighthouse', 'Marram', 'Driftwood', 'Tern', 'Sandpiper', 'Links', 'Wreck', 'Buckthorn', 'Slipway', 'Gull', 'Groyne', 'Spindrift', 'Lookout', 'Ferryman'],
    forest: ['Forester', 'Fir Tree', 'Woodpecker', 'Log Pile', 'Clearing', 'Fern', 'Hunter', 'Mill Race', 'Badger', 'Moss', 'Resin', 'Old Oak', 'Footbridge', 'Ember Hill'],
    modern: ['Falcon', 'Mirage', 'Dune', 'Caravan', 'Oryx', 'Compass', 'Lantern', 'Anvil', 'Horizon', 'Acacia', 'Sandglass', 'Meridian', 'Ember', 'Well'],
  };
  // corners named after what lies beside them; the small ones have none
  function nameCorners(d, C, P, spec, kind) {
    const used = {}, take = l => { const f = l.filter(n => !used[n]); if (!f.length) return null; const n = f[d.I(f.length)]; used[n] = 1; return n; };
    for (const c of C) { if (c.tag || Math.abs(c.deg) < 24) continue; const k = P.keep.find(q => Math.hypot(q.x - c.at[0], q.y - c.at[1]) < q.rx + 170); c.name = (k && d.yes(0.7) && take(NAMED[k.kind])) || (spec.origin === 'field' && d.yes(0.5) && take(NAMED.field)) || (d.yes(0.8) && take(NAMED[kind] || NAMED[likeOf(kind)])) || null; }
  }
  const CROPS = {
    arable: { wheat: 3, green: 3, barley: 2, plough: 1.4, hay: 1.6 }, rape: { wheat: 3, rape: 2, green: 2.5, barley: 1.5, plough: 1 }, dairy: { hay: 4, green: 4, barley: 0.8, fallow: 0.8, '-': 1.6 },
    dry: { wheat: 4, straw: 4, vine: 1.4, fallow: 3, plough: 0.7, '-': 2.5 }, meadow: { hay: 4, green: 2, '-': 6 }, glade: { hay: 3, green: 1, '-': 6 }, desert: { salt: 1, sand: 2, scrub: 2.4, '-': 8 }, links: { hay: 2, scrub: 1.5, '-': 7 },
  };
  function siteOf(d, q, own) {
    const kind = likeOf(own), KS = KIND[own].site;
    const { P, spec, S0, lap, h, D } = q, M = h.X.length, ds = h.ds, L = lap.L, r1 = v => Math.round(v * 10) / 10, boxes = [];
    const near = (x, y) => { let b = 1e12, k = 0; for (let i = 0; i < M; i += 2) { const u = h.X[i] - x, v = h.Y[i] - y, w = u * u + v * v; if (w < b) { b = w; k = i; } } return [Math.sqrt(b), k]; };
    const room = (x, y) => { const n = near(x, y); return n[0] - h.E[n[1]]; };   // metres beyond the nearest barrier's bank
    const on = (s, off) => { const i = ((Math.round(s / ds) % M) + M) % M, j = (i + 1) % M, a = (i + M - 1) % M, l = Math.hypot(h.X[j] - h.X[a], h.Y[j] - h.Y[a]), tx = (h.X[j] - h.X[a]) / l, ty = (h.Y[j] - h.Y[a]) / l; return [r1(h.X[i] - ty * off), r1(h.Y[i] + tx * off)]; };
    const lakeW = P.shore ? shoreOf(P) : []; const clash = (x, y, r) => lakeW.some(w => w.has(x, y, r)) || boxes.some(b => Math.hypot(b[0] - x, b[1] - y) < b[2] + r), hold = (x, y, r) => boxes.push([x, y, r]);
    const inLake = (x, y, m) => P.keep.some(k => { if (k.kind !== 'lake') return false; const u = (x - k.x) * k.c + (y - k.y) * k.s, v = -(x - k.x) * k.s + (y - k.y) * k.c; return u * u / ((k.rx + m) ** 2) + v * v / ((k.ry + m) ** 2) < 1; });
    const out = { roads: [], stands: [], lots: [], woods: [], clear: [], fields: [], rows: [], blocks: [], water: [], marks: { hangar: 0, hangar1: 0 }, runways: [], paint: [], spans: [], names: 1 };
    const edge = i => { const e = P.E[i], pts = P.P.filter(p => Math.abs(e.a * p[0] + e.b * p[1] - e.c) < 1), t = [-e.b, e.a], m = pts.length ? [pts.reduce((a, p) => a + p[0], 0) / pts.length, pts.reduce((a, p) => a + p[1], 0) / pts.length] : [e.a * e.c, e.b * e.c], w = pts.length > 1 ? Math.hypot(pts[0][0] - pts[1][0], pts[0][1] - pts[1][1]) / 2 : 200; return { e, t, m, w, at: (u, v) => [m[0] + t[0] * u + e.a * v, m[1] + t[1] * u + e.b * v] }; };
    const push = p => { for (let k = 0; k < 6; k++) { const n = near(p[0], p[1]), need = h.E[n[1]] + 12 - n[0]; if (need <= 0) break; const u = (p[0] - h.X[n[1]]) / n[0], v = (p[1] - h.Y[n[1]]) / n[0]; p = [p[0] + u * (need + 2), p[1] + v * (need + 2)]; } return [r1(p[0]), r1(p[1])]; };
    // the public road: along its edge and on past both ends of the ground
    const A = edge(P.roadEdge), road = [], w1 = d.R(300, 620), ph = d.R(0, 6), am = d.R(6, 22), bend = [d.R(-0.25, 0.4), d.R(-0.25, 0.4)];
    for (let u = -A.w - 1150; u <= A.w + 1150; u += 150) { const o = Math.max(0, Math.abs(u) - A.w - 60); road.push(push(A.at(u, 26 + am * (1 + Math.sin(u / w1 * 6.28 + ph)) + o * o / 1500 * bend[u < 0 ? 0 : 1]))); }
    // (it follows the shore round and never runs into the lake)
    while (road.length > 4 && lakeW.some(w => w.has(road[0][0], road[0][1], 30))) road.shift(); while (road.length > 4 && lakeW.some(w => w.has(road[road.length - 1][0], road[road.length - 1][1], 30))) road.pop();
    for (const w of lakeW) out.water.push({ kind: 'shore', z: shoreLevel(P, h), poly: [w.at(-w.w - 300, 8), w.at(w.w + 300, 8), w.at(w.w + 300, 760), w.at(-w.w - 300, 760)].map(p => p.map(r1)) });
    out.roads.push({ kind: 'public', w: kind === 'modern' ? 9 : d.R(5.8, 7.4), pts: road });
    // (and one that leaves it, or passes behind another edge)
    if (d.yes(0.65)) { const j = 2 + d.I(road.length - 4), a = road[j], g = d.R(-0.5, 0.5), n = [A.e.a * Math.cos(g) - A.e.b * Math.sin(g), A.e.a * Math.sin(g) + A.e.b * Math.cos(g)], l = d.R(500, 1000), s = d.R(-60, 60); out.roads.push({ kind: 'public', w: 5.6, pts: [a, [a[0] + n[0] * l * 0.45 - n[1] * s, a[1] + n[1] * l * 0.45 + n[0] * s], [a[0] + n[0] * l, a[1] + n[1] * l]].map(p => p.map(r1)) }); }
    // the paddock behind the pits, the gate where the road passes nearest to it, the drive between
    const pd = S0.pit * (D.pit.offset + 58), pad = on(-140, pd), gateI = road.reduce((b, p, i) => (Math.hypot(p[0] - pad[0], p[1] - pad[1]) < Math.hypot(road[b][0] - pad[0], road[b][1] - pad[1]) ? i : b), 0), gate = road[gateI];
    hold(pad[0], pad[1], 60); hold(...on(-30, pd), 50); hold(...on(-230, pd), 50);
    { const mid = [(gate[0] + pad[0]) / 2, (gate[1] + pad[1]) / 2], l = Math.hypot(gate[0] - pad[0], gate[1] - pad[1]) || 1, s = d.R(-0.12, 0.12); out.roads.push({ kind: 'service', w: 7, pts: [gate, [r1(mid[0] - (pad[1] - gate[1]) * s), r1(mid[1] + (pad[0] - gate[0]) * s)], pad] }); if (l > 30) for (let k = 1; k < 6; k++) hold(gate[0] + (pad[0] - gate[0]) * k / 6, gate[1] + (pad[1] - gate[1]) * k / 6, 9); }
    const off = S0.pit * (D.pit.offset + 40); out.roads.push({ kind: 'service', w: 6, pts: [on(D.pit.entry + 130, off), on(-140, off + S0.pit * 6), on(-20, off), on(Math.max(30, D.pit.exit - 90), off)] });
    // stands: opposite the pits, at the first corner, then where cars brake hardest or are longest in sight
    const st = (s, len, side) => { const o = on(s, side * (h.E[((Math.round(s / ds) % M) + M) % M] + 22)); if (room(o[0], o[1]) < 14 || clash(o[0], o[1], 24)) return false; out.stands.push({ at: Math.round(s), len: Math.round(len), side: side > 0 ? 'R' : 'L', back: d.I(5) }); hold(o[0], o[1], len / 2 + 8); return true; };
    const crowd = { sparse: 0, normal: 1, big: 2 }[D.crowd]; st(-70, [110, 180, 260][crowd] * d.R(0.85, 1.2), -S0.pit);
    const R = lap.corners.map((c, i) => { const p = lap.corners[(i + lap.corners.length - 1) % lap.corners.length], gap = (((c.in - p.out) % 1) + 1) % 1 * L, a = Math.abs(c.th) / D2R; return { c, i, a, v: (gap > 250 ? 1.4 : 0) + (c.R < 34 ? 0.9 : 0) + (a > 110 ? 0.9 : 0) + (i === 0 ? 1.6 : 0) + d.R(0, 1.3) - (a < 25 ? 3 : 0) }; }).sort((a, b) => b.v - a.v);
    for (let k = 0, n = [2, 4, 6][crowd] + d.I(3); k < R.length && out.stands.length < n + 1; k++) { const c = R[k].c, o = -Math.sign(c.th), s = R[k].a > 60 ? c.apex * L + d.R(-20, 40) : c.out * L + 30; st(s, d.R(50, 95) * [0.7, 1, 1.35][crowd], o); }
    // grass banks for those without a seat, outside a corner that has no stand (the earth out of the cuttings)
    const banks = []; for (let k = 0, n = spec.era === 2 ? 1 : 2 + d.I(2); k < R.length && banks.length < n; k++) {
      const c = R[k].c, o = -Math.sign(c.th), len = (((c.out - c.in) % 1) + 1) % 1 * L, s0 = c.in * L + Math.min(20, len * 0.2), s1 = c.in * L + Math.max(len, 70) + 15, w = d.R(20, 30); if (R[k].a < 40 || s0 < 120 || s1 > L - 460) continue;
      let ok = true; for (let q2 = 0; q2 <= 6 && ok; q2++) { const s = s0 + (s1 - s0) * q2 / 6, e = h.E[((Math.round(s / ds) % M) + M) % M]; for (const v of [12, 24, 14 + w]) { const p = on(s, o * (e + v)); if (room(p[0], p[1]) < v * 0.8 || clash(p[0], p[1], 6)) ok = false; } } if (!ok) continue;
      banks.push([Math.round(s0), Math.round(s1), o > 0 ? 'R' : 'L', r1(d.R(2.6, 5)), Math.round(d.R(8, 12)), Math.round(w)]); for (let q2 = 0; q2 <= 6; q2++) hold(...on(s0 + (s1 - s0) * q2 / 6, o * (h.E[((Math.round((s0 + (s1 - s0) * q2 / 6) / ds) % M) + M) % M] + 8 + w / 2)), 16);
    }
    D.land.mounds = banks;
    // car parks: by the gate, along the road, behind the stands
    const want = [2, 4, 6][crowd] + d.I(2), ang = Math.atan2(A.t[1], A.t[0]) / D2R;
    for (let t = 0; t < 90 && out.lots.length < want; t++) {
      const w = d.R(80, 200), hh = d.R(46, 92), r = Math.hypot(w, hh) / 2; let p, a = ang;
      if (t % 3 < 2) { const g = road[U.clamp(gateI + d.I(7) - 3, 0, road.length - 1)], v = (d.yes(0.55) ? 1 : -1) * (hh / 2 + 10 + d.R(0, 30)); p = [g[0] + A.t[0] * d.R(-80, 80) + A.e.a * v, g[1] + A.t[1] * d.R(-80, 80) + A.e.b * v]; } else { const g = out.stands[d.I(out.stands.length)]; if (!g) continue; const s = g.side === 'R' ? 1 : -1, i = ((Math.round(g.at / ds) % M) + M) % M; p = on(g.at, s * (h.E[i] + 60 + hh / 2)); const u = on(g.at + 20, 0), v = on(g.at - 20, 0); a = Math.atan2(u[1] - v[1], u[0] - v[0]) / D2R; }
      if (room(p[0], p[1]) < r * 0.8 + 6 || clash(p[0], p[1], r * 0.85) || inLake(p[0], p[1], r)) continue; const ca = Math.cos(a * D2R), sa = Math.sin(a * D2R); if ([[1, 1], [1, -1], [-1, 1], [-1, -1]].some(q => room(p[0] + q[0] * w / 2 * ca - q[1] * hh / 2 * sa, p[1] + q[0] * w / 2 * sa + q[1] * hh / 2 * ca) < 6)) continue;
      out.lots.push({ at: p.map(r1), w: Math.round(w), h: Math.round(hh), a: Math.round(a) }); hold(p[0], p[1], r * 0.9);
    }
    const block = (x, y, w, hh, a, kind2, hgt, r) => { if (room(x, y) < Math.hypot(w, hh) / 2 + 5 || clash(x, y, r || Math.hypot(w, hh) / 2 + 2)) return false; out.blocks.push({ at: [r1(x), r1(y)], w: Math.round(w), h: Math.round(hh), a: Math.round(a), kind: kind2, hgt }); hold(x, y, Math.hypot(w, hh) / 2); return true; };
    // what was there before the circuit: the village and its street, the farm, the airfield
    for (const k of P.keep) {
      const a = Math.atan2(k.s, k.c) / D2R, at = (u, v) => [k.x + u * k.c - v * k.s, k.y + u * k.s + v * k.c];
      if (k.kind === 'village') { out.roads.push({ kind: 'public', w: 5, pts: [at(-k.rx * 1.05, 4), at(0, -5), at(k.rx * 1.05, 6)].map(p => p.map(r1)) }); if (!out.marks.hamlet && d.yes(0.5)) out.marks.hamlet = { at: at(0, k.ry * 0.5).map(r1), a: Math.round(a) }; for (let u = -k.rx * 0.9; u < k.rx * 0.9; u += d.R(17, 27)) for (const s of [-1, 1]) if (d.yes(0.8)) block(...at(u, s * d.R(12, 17)), d.R(8, 13), d.R(7, 9), a + d.R(-6, 6), 'house', d.R(4.6, 6.6), 6); if (d.yes(0.6)) block(...at(k.rx * 0.2, -k.ry * 0.7), 12, 22, a, 'chapel', 8); }
      if (k.kind === 'farm') { block(...at(0, 0), d.R(24, 40), d.R(11, 15), a, 'barn', d.R(6, 8)); block(...at(d.R(-6, 6), 24), d.R(18, 28), 11, a + 90, 'barn', 6); block(...at(-34, 12), 12, 9, a, 'house', 5.6); if (d.yes(0.6)) block(...at(26, 14), 6, 6, 0, 'silo', 11); const p = at(0, 34); let g = road[0]; for (const q of road) if (Math.hypot(q[0] - p[0], q[1] - p[1]) < Math.hypot(g[0] - p[0], g[1] - p[1])) g = q; if (Math.hypot(g[0] - p[0], g[1] - p[1]) < 420) out.roads.push({ kind: 'service', w: 4, pts: [g, [r1((g[0] + p[0]) / 2 + d.R(-20, 20)), r1((g[1] + p[1]) / 2 + d.R(-20, 20))], p.map(r1)] }); }
      if (k.kind === 'lake') out.water.push({ kind: 'lake', poly: Array.from({ length: 18 }, (_, i) => { const t = i / 18 * 2 * PI, w = 0.9 + 0.07 * Math.sin(t * 2 + k.x) + 0.05 * Math.sin(t * 3 + k.y); return at(Math.cos(t) * k.rx * w, Math.sin(t) * k.ry * w).map(r1); }) });
    }
    if (P.riverEdge >= 0) { const B = edge(P.riverEdge), a = [], b = [], w = d.R(11, 20), wl = d.R(380, 700), f = d.R(0, 6); for (let u = -B.w - 900; u <= B.w + 900; u += 60) { const c = 62 + 24 * Math.sin(u / wl * 6.28 + f) + 9 * Math.sin(u / 170 + f), p = push(B.at(u, c)); a.push(p); b.push([r1(p[0] + B.e.a * w * 2), r1(p[1] + B.e.b * w * 2)]); } out.water.push({ kind: 'river', poly: a.concat(b.reverse()) }); out.rows.push({ pts: a.filter((_, i) => i % 3 === 0), gap: 11, r: 5 }); }
    if (spec.origin === 'field') {
      const c = [P.cx, P.cy], l0 = 0.62 * P.size, th = Math.atan2(S0.s, S0.c), run = (p, a, l) => out.runways.push([[r1(p[0] - Math.cos(a) * l), r1(p[1] - Math.sin(a) * l)], [r1(p[0] + Math.cos(a) * l), r1(p[1] + Math.sin(a) * l)]]);
      run([S0.x + S0.c * (S0.start - S0.back) / 2, S0.y + S0.s * (S0.start - S0.back) / 2], th, (S0.start + S0.back) / 2 + d.R(60, 220)); const a2 = th + d.sg() * d.R(0.8, 1.25); run([c[0] + d.R(-80, 80), c[1] + d.R(-80, 80)], a2, l0 * d.R(0.75, 1)); if (d.yes(0.6)) run([c[0] + d.R(-120, 120), c[1] + d.R(-120, 120)], a2 + d.R(0.7, 1.1), l0 * d.R(0.6, 0.9));
      for (let t = 0, n = 0; t < 40 && n < 8; t++) { const p = on(d.R(-420, 300), S0.pit * d.R(95, 190)); if (block(p[0], p[1], n ? 14 : 10, n ? 7 : 9, th / D2R + (n % 2) * 90, n === 0 ? 'watch' : n === 6 ? 'windsock' : n === 7 ? 'plane' : n === 5 ? 'pillbox' : 'nissen', n ? 4 : 8, n === 7 ? 24 : 0)) n++; }
      const g = on(-330, S0.pit * 150); if (room(g[0], g[1]) > 70 && !clash(g[0], g[1], 50)) { out.marks.hangar = { at: g, a: Math.round(th / D2R) }; hold(g[0], g[1], 70); }
    }
    if (kind === 'modern') { out.marks.hamlet = 0; for (let n = 0; n < 3; n++) { const p = on(-210 + n * 85, S0.pit * (D.pit.offset + 92 + d.R(0, 12))); block(p[0], p[1], d.R(34, 60), d.R(14, 20), Math.atan2(S0.s, S0.c) / D2R, 'office', d.R(7, 13), 6); } const p = A.at(d.R(-300, 300), 130); block(p[0], p[1], 9, 9, 0, 'water', 22); }
    // (no wood on a road or a runway)
    for (const o of out.roads) for (let k = 0; k + 1 < o.pts.length; k++) { const [a, b] = [o.pts[k], o.pts[k + 1]], m = Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 26); for (let t = 0; t < m; t++) hold(a[0] + (b[0] - a[0]) * t / m, a[1] + (b[1] - a[1]) * t / m, 11); }
    for (const [a, b] of out.runways) { const m = Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 40); for (let t = 0; t <= m; t++) hold(a[0] + (b[0] - a[0]) * t / m, a[1] + (b[1] - a[1]) * t / m, 34); }
    // woods: on the steeper ground, round the corners of the site, in the hollows of the lap; longer along the slope
    const slope = (x, y) => { const a = P.H0(x + 25, y) - P.H0(x - 25, y), b = P.H0(x, y + 25) - P.H0(x, y - 25); return [a / 50 * h.k, b / 50 * h.k]; };
    const nw = KS.woods, woods = P.keep.filter(k => k.kind === 'wood').map(k => [k.x, k.y, k.rx]);
    for (let t = 0; t < 260 && out.woods.length < nw; t++) {
      let x, y, r = d.R(45, 190); if (woods.length) [x, y, r] = woods.pop(); else { const a = d.R(0, 2 * PI), q2 = Math.sqrt(d.r()) * P.size * 0.95; x = P.cx + Math.cos(a) * q2; y = P.cy + Math.sin(a) * q2; const g = slope(x, y), s = Math.hypot(g[0], g[1]); if (!d.yes(U.clamp(0.25 + s * 7, 0.2, 1))) continue; }
      const f = room(x, y); if (f < 30 || inLake(x, y, 20) || clash(x, y, 25)) continue;
      const g = slope(x, y), a = Math.atan2(g[0], -g[1]), ca = Math.cos(a), sa = Math.sin(a), n = 9 + d.I(5), poly = []; for (let i = 0; i < n; i++) { const b = i / n * 2 * PI, w = r * d.R(0.68, 1.12), u = Math.cos(b) * w * 1.35, v = Math.sin(b) * w * 0.75; let e = 1; while (e > 0.12 && (room(x + (u * ca - v * sa) * e, y + (u * sa + v * ca) * e) < 9 || clash(x + (u * ca - v * sa) * e, y + (u * sa + v * ca) * e, 7) || inLake(x + (u * ca - v * sa) * e, y + (u * sa + v * ca) * e, 6))) e -= 0.08; poly.push([r1(x + (u * ca - v * sa) * e), r1(y + (u * sa + v * ca) * e)]); }
      out.woods.push({ poly, gap: kind === 'mountain' ? 8 : d.pick({ 8: 2, 10: 1 }) | 0, r: kind === 'modern' ? 4 : Math.round(d.R(4.6, 6.8) * 10) / 10 }); hold(x, y, r * 0.55);
    }
    // the farmer's side of the fence (js/circuitkit.js cuts all the land left over into fields: along the old road, of the
    // region's own size, with the region's own crops), and what is left of his land inside the lap
    if (KS.farm && d.yes(KS.farm[0])) {
      const [, crops, lo, hi, slope, hedge] = KS.farm, mix = CROPS[d.pick(crops)]; out.farm = { a: Math.round(ang + d.R(-14, 14)), size: r1(d.R(lo, hi)), kinds: Object.fromEntries(Object.entries(mix).map(([k, w]) => [k, r1(w * d.R(0.6, 1.4))])), margin: Math.round(d.R(520, 700)), hedge: Math.round(hedge * d.R(0.6, 1.3) * 100) / 100, slope };
    }
    if (KS.fields) {
      let best = null; for (let t = 0; t < 160; t++) { const x = P.cx + d.R(-0.5, 0.5) * P.size, y = P.cy + d.R(-0.5, 0.5) * P.size, f = room(x, y); if (f > 75 && P.inside(x, y, f * 0.5) && !clash(x, y, f * 0.6) && !inLake(x, y, f) && (!best || f > best[2])) best = [x, y, f]; }
      if (best && spec.origin !== 'field') { const a = d.R(0, PI), r = best[2] * 0.88, w = d.R(0.5, 0.9); out.fields.push({ poly: [w, PI - w, PI + w, 2 * PI - w].map(t => [r1(best[0] + Math.cos(a + t) * r), r1(best[1] + Math.sin(a + t) * r)]), kind: d.pick({ hay: 3, green: 2, fallow: 1 }) }); }
      if (d.yes(0.7)) out.rows.push({ pts: road.slice(2, 2 + Math.floor(road.length * d.R(0.4, 0.7))).map(p => [r1(p[0] + A.e.a * 9), r1(p[1] + A.e.b * 9)]), gap: d.R(10, 15) | 0, r: 5.5 });
    }
    // a bridge over a straight, an arch, the blocks painted on the walls at the big stops
    const G = lap.corners.map((c, i) => { const n = lap.corners[(i + 1) % lap.corners.length]; return [c.out * L, (((n.in - c.out) % 1) + 1) % 1 * L]; }).filter(g => g[1] > 190 && g[0] % L > 250 && g[0] % L + g[1] < L - 420).sort((a, b) => b[1] - a[1]);
    if (G[0]) out.spans.push({ at: Math.round(G[0][0] + G[0][1] * d.R(0.35, 0.65)), kind: 'foot', ad: d.I(6) }); if (G[1] && spec.era) out.spans.push({ at: Math.round(G[1][0] + G[1][1] * d.R(0.35, 0.65)), kind: d.yes(0.5) ? 'arch' : 'foot', ad: d.I(6) });
    const col = [['#b8202c', '#e8e6df'], ['#24407e', '#e8e6df'], ['#e3b416', '#1b1c1f'], ['#1f6b43', '#e8e6df']], c0 = d.I(4);
    if (spec.era) for (let k = 0; k < Math.min(R.length, 5); k++) { const c = R[k].c; if (R[k].a > 40) out.paint.push([Math.round(c.in * L - 30), Math.round(c.out * L + 30), c.th > 0 ? 'L' : 'R', col[(c0 + (k > 1 ? 1 : 0)) % 4]]); }
    if (KS.wild) out.wild = Math.round(d.R(KS.wild[0], KS.wild[1]));
    out.scatter = d.R(KS.scatter[0], KS.scatter[1]) | 0; out.rim = Math.round(d.R(KS.rim[0], KS.rim[1]) * 100) / 100; out.belt = Math.round(d.R(KS.belt[0], KS.belt[1]) * 100) / 100;
    if (kind === 'classic' || !d.yes(0.35)) out.marks.wheel = 0;
    return out;
  }
  // The level of a lake: a little under the lowest point of its shore. (still water in a hollow; ground without one: none)
  function waterLevels(tr) {
    for (const w of (tr.plan && tr.plan.water) || []) if (w.kind === 'lake' && w.z == null && tr.H2) {
      const P = w.poly, cx = P.reduce((a, p) => a + p[0], 0) / P.length, cy = P.reduce((a, p) => a + p[1], 0) / P.length, z = Math.min(...P.map(p => tr.H2(p[0], p[1]))) - 0.35;
      let wet = 0, n = 0; for (const p of P) for (const f of [0.25, 0.5, 0.75]) { n++; if (tr.H2(cx + (p[0] - cx) * f, cy + (p[1] - cy) * f) < z) wet++; } if (wet > n * 0.4) w.z = Math.round(z * 100) / 100;
    }
  }
  // A later change: where the lap flicks one way and back through a slow chicane, the road once ran straight on. What is
  // left of it is still there, from where it is left to where it is joined again.
  function oldRoads(d, q, plan) {
    const { h, lap, spec } = q, L = lap.L, M = h.X.length, ds = h.ds, C = lap.corners, n = C.length, at = s => { const i = ((Math.round(s / ds) % M) + M) % M, j = (i + 2) % M, l = Math.hypot(h.X[j] - h.X[i], h.Y[j] - h.Y[i]); return [h.X[i], h.Y[i], (h.X[j] - h.X[i]) / l, (h.Y[j] - h.Y[i]) / l]; };
    let made = 0; const lim = spec.era === 0 ? 1 : 2;
    for (let i = 0; i < n && made < lim; i++) {
      const a = C[i], b = C[(i + 1) % n], gap = (((b.in - a.out) % 1) + 1) % 1 * L; if (Math.sign(a.th) === Math.sign(b.th) || gap > 70 || Math.min(a.R, b.R) > 55 || Math.abs(a.th) < 0.5 || Math.abs(b.th) < 0.4) continue;
      const net = a.th + b.th; if (Math.abs(net) > 1.15 || !d.yes(0.6)) continue;
      const s0 = a.in * L - 25, s1 = b.out * L + 25 + (b.out < a.in ? L : 0), p = at(s0), e = at(s1), l = Math.hypot(e[0] - p[0], e[1] - p[1]); if (l < 60 || l > 420 || s0 < 150 || s1 > L - 420) continue;
      const pts = []; let far = 0; for (let k = 0; k <= 8; k++) { const t = k / 8, t2 = t * t, t3 = t2 * t, m = l * 0.95, x = (2 * t3 - 3 * t2 + 1) * p[0] + (t3 - 2 * t2 + t) * m * p[2] + (3 * t2 - 2 * t3) * e[0] + (t3 - t2) * m * e[2], y = (2 * t3 - 3 * t2 + 1) * p[1] + (t3 - 2 * t2 + t) * m * p[3] + (3 * t2 - 2 * t3) * e[1] + (t3 - t2) * m * e[3]; let c = 1e9; for (let i = 0; i < M; i += 2) c = Math.min(c, Math.hypot(h.X[i] - x, h.Y[i] - y)); far = Math.max(far, c); pts.push([Math.round(x * 10) / 10, Math.round(y * 10) / 10]); }
      if (far < 12) continue; plan.roads.push({ kind: 'old', w: Math.round(d.R(8.5, 11)), pts }); made++; i++;
    }
    return made;
  }

  // ---------- the checks ----------
  // Independent of how the circuit was made; every failure names itself.
  function verify(tr, kind) {
    const K = KIND[kind], N = tr.N, ds = tr.ds, fails = [], info = {}, fail = (k, m) => fails.push(k + (m ? ': ' + m : ''));
    for (let i = 0; i < N; i++) if (!isFinite(tr.x[i] + tr.y[i] + tr.z[i] + tr.dz[i] + tr.bank[i])) { fail('nan', 'sample ' + i); break; }
    if (tr.L < 3280 || tr.L > 7050) fail('length', Math.round(tr.L) + ' m');
    if (tr.lap.warn.length) fail('corner fit', tr.lap.warn[0]);
    let km = 0, dk = 0; for (let i = 0; i < N; i++) { km = Math.max(km, Math.abs(tr.kap[i])); dk = Math.max(dk, Math.abs(tr.kap[(i + 1) % N] - tr.kap[i])); }
    info.minR = 1 / km; if (1 / km < 9.8) fail('radius', (1 / km).toFixed(1) + ' m'); if (dk > 0.035) fail('kink', dk.toFixed(3));
    let sep = 1e9; for (let i = 0; i < N; i += 2) tr.hash.near(tr.x[i], tr.y[i], SEP + 2, j => { let s = Math.abs(i - j); s = Math.min(s, N - s) * ds; const d = Math.hypot(tr.x[j] - tr.x[i], tr.y[j] - tr.y[i]); if (s > 260 && d < sep) sep = d; if (s > 90 && d < 25) sep = Math.min(sep, d); });
    info.minSep = sep; if (sep < SEP - 5) fail('separation', sep.toFixed(1) + ' m');
    for (let s = tr.L - 210; s < tr.L + 60; s += ds) if (Math.abs(tr.kap[Math.floor((s % tr.L) / ds) % N]) > 1 / 900) { fail('grid', 'start straight bends'); break; }
    if (!pitClear(tr, 26)) fail('pit lane');
    for (let i = 0; i < N; i++) if (!isNaN(tr.pit.off[i])) { const c = tr.kap[i] * tr.pit.side; if (c > 0 && c * (Math.abs(tr.pit.off[i]) + tr.pit.lane / 2 + 1) > 0.9) { fail('pit lane', 'folds'); break; } }
    if (tr.drs.length < 1) fail('no straight');
    info.corners = tr.apexes.length; if (info.corners < 7 || info.corners > 24) fail('corners', String(info.corners));
    let slow = 0, fast = 0; for (const a of tr.apexes) { const R = 1 / Math.abs(a.k); if (R < 42) slow++; else if (R > 80) fast++; } if (!slow || !fast) fail('variety');
    // the road never inside a wall, and the walls clear of the other parts of the lap
    for (let i = 0; i < N; i++) if (!(tr.barr[0][i] >= tr.hwA[i] + 0.25 && tr.barr[1][i] >= tr.hwA[i] + 0.25)) { fail('wall in the road'); break; }
    let g = 0, step = 0, bs = 0, bm = 0, lo = 1e9, hi = -1e9;
    for (let i = 0; i < N; i++) { const j = (i + 1) % N, q = (tr.z[j] - tr.z[i]) / ds; g = Math.max(g, Math.abs(q)); step = Math.max(step, Math.abs(tr.dz[j] - tr.dz[i])); bs = Math.max(bs, Math.abs(tr.bank[j] - tr.bank[i]) / ds); bm = Math.max(bm, Math.abs(tr.bank[i])); lo = Math.min(lo, tr.z[i]); hi = Math.max(hi, tr.z[i]); }
    info.gMax = g; info.range = hi - lo; info.bank = bm;
    if (K.lv >= 11 && hi - lo < K.range[0][0] * 0.95) fail('climb', Math.round(hi - lo) + ' m');
    if (g > K.g[0] * 1.12) fail('gradient', (g * 100).toFixed(1) + ' %'); if (step > 0.012) fail('step in height'); if (bs > 0.0035) fail('step in camber', bs.toFixed(4)); if (bm > 0.078) fail('banking');
    if (tr.loads[0] < 0.32 || tr.loads[1] > 2.95) fail('crest', tr.loads.map(v => v.toFixed(2)).join());
    const sb = F1.CircuitKit.sideBySide(tr, K.fill); if (sb.length) fail('side by side', sb.length + ' pairs, ' + Math.max(...sb.map(q => q[2])).toFixed(1) + ' m');
    // the banks reach the natural ground
    let jump = 0; for (let i = 0; i < N; i += 6) for (const s of [-1, 1]) { const d = s * (tr.edge2[i] + 162), x = tr.x[i] + tr.nx[i] * d, y = tr.y[i] + tr.ny[i] * d; jump = Math.max(jump, Math.abs(tr.H2(x, y) - tr.H2(x + tr.nx[i] * s * 14, y + tr.ny[i] * s * 14)) - 14 * K.cut); }
    if (jump > 0.8) fail('bank reach', jump.toFixed(1) + ' m');
    // a lap time by the corners' speeds alone
    { const v = new Float64Array(N); for (let i = 0; i < N; i++) v[i] = Math.min(90, Math.sqrt(31 / Math.max(1e-5, Math.abs(tr.kap[i])))); for (let p = 0; p < 2; p++) { for (let k = 1; k <= N; k++) v[k % N] = Math.min(v[k % N], Math.sqrt(v[k - 1] ** 2 + 21 * ds)); for (let k = N - 1; k >= 0; k--) v[k] = Math.min(v[k], Math.sqrt(v[(k + 1) % N] ** 2 + 72 * ds)); } let t = 0; for (let i = 0; i < N; i++) t += ds / v[i]; info.time = t; if (t < 61 || t > 97) fail('lap time', t.toFixed(0) + ' s'); }
    return { ok: !fails.length, fails, info };
  }

  // ---------- a circuit from its seed ----------
  const NOTE = { built: 'Purpose-built circuit', roads: 'Circuit on old public roads', field: 'Old airfield circuit' };
  function design(kind, seed, k, opt) {
    const A = route(kind, seed, k, opt); if (A.fail) return A;
    const { P, spec, S0, lap: e } = A, K = KIND[kind], CK = F1.CircuitKit, dw = part(seed, k, 'width'), de = part(seed, k, 'edge'), dp = part(seed, k, 'pit');
    const like0 = likeOf(kind); edgeOf(de, e.C, null, spec, like0, S0); const dl = part(seed, k, 'site'); nameCorners(dl, e.C, P, spec, kind);
    const D = { style: K.style, seed: seed % 100000 + 101, start: S0.start, v: vertices(e.C) }, lap = CK.centreline(D); if (lap.warn.length) return { fail: 'corner fit', detail: lap.warn[0], A };
    const like = alike(lap.pts); if (like < 30) return { fail: 'known shape', detail: like.toFixed(0), A };
    depths(lap);
    D.pit = pitOf(dp, S0, e.back);
    const era = spec.era; D.runoff = era === 0 ? 'gravel' : era === 1 ? (de.yes(0.75) ? 'gravel' : 'mixed') : de.yes(0.6) ? 'mixed' : 'tarmac'; D.room = Math.round([0.72, 1, 1.25][spec.r] * de.R(0.9, 1.12) * 100) / 100;
    // (the stream is cut where the lap climbs, and the road graded over it with the rest)
    if (P.valley) { const V = P.valley, c = V.creek = creekOf(part(seed, k, 'history'), V, lap); if (c) P.H0 = (x, y) => V.land(x, y) + c.depth(x, y); }
    const w = widthsOf(dw, lap, spec, kind, S0), fr = fringes(lap, like0), h = heights(P, spec, kind, lap, D.pit, D.room, w.base, fr); if (h.fail) return { fail: h.fail, detail: h.detail, A }; if (P.valley) h.k = 1; // (the land is as it lies)
    D.runs = fr.map(f => [f[0], f[1], f[2] ? 'R' : 'L', f[3], f[4], f[5]]); D.z = h.z; D.w = w.w; D.width = w.base;
    D.land = P.valley ? { far: P.H0, reach: de.R(340, 520), lift: de.R(20, 36), cut: K.cut, fill: K.fill } : { spots: spotsOf(P, h, like0), rough: de.R(0.3, 1), wave: de.R(260, 420), cut: K.cut, fill: K.fill };
    D.crowd = de.pick(kind === 'modern' ? { big: 2, normal: 3 } : { sparse: 2, normal: 3, big: 1 });
    const q = { D, A, h, P, spec, S0, lap }; D.plan = siteOf(dl, q, kind); q.changed = kind === 'modern' ? 0 : oldRoads(part(seed, k, 'change'), q, D.plan);
    return q;
  }
  // (from layout 12 on the lap itself is the same, all that stands round it is js/surround.js's)
  function attempt(kind, seed, k, opt, ask) {
    const q = design(kind, seed, k, opt); if (q.fail) return { fail: q.fail, detail: q.detail };
    const K = KIND[kind], lv = ask >= 12 ? 12 : K.lv || 10; if (lv >= 12) q.D.surround = { place: K.place || kind, era: q.spec.era, slope: K.fill };
    const look = K.looks[Math.floor(deal(seed, kind, 10) * K.looks.length)];
    const tr = F1.CircuitKit.build(q.D, { id: F1.TrackGen3.idOf(K.place || kind, seed, k, opt, lv), look, gen2: { style: K.place || kind, seed, cand: k, lv, opt } }), def = tr.def;
    def.style2 = likeOf(kind); delete def.pts; delete def.Hof; tr.dir = q.S0.dir; waterLevels(tr);
    if (q.P.valley) { const V = q.P.valley; tr.mtn9 = { kind: 'valley', axis: V.axis, centre: V.centre, side: V.side, creek: V.creek, H: tr.H }; } // (js/render3d.js: rock faces, the valley's own forest, its ranges to the horizon)
    // (a circuit whose lap is written down passed when that was done)
    const rep = q.A.kept ? { ok: true, fails: [], info: { corners: tr.apexes.length } } : verify(tr, kind); if (!rep.ok) return { fail: rep.fails[0].split(':')[0], detail: rep.fails.join(' | '), tr, q };
    return { def, tr, info: rep.info, note: NOTE[q.spec.origin], report: rep, design: q.D, spec: q.spec };
  }

  // What a player may set. (what is left open: chosen())
  const V = l => l.map(([id, name, weight]) => ({ id, name, weight }));
  const OPT = [
    { key: 'e', name: 'Era', values: V([['old', 'Historic'], ['mid', 'Nineties'], ['new', 'Modern']]) },
    { key: 'l', name: 'Length', values: V([['short', 'Short', 2], ['medium', 'Medium', 4], ['long', 'Long', 3]]) },
    { key: 'c', name: 'Corners', values: V([['slow', 'Slow', 2], ['mixed', 'Mixed', 4], ['fast', 'Fast', 2]]) },
    { key: 's', name: 'Straights', values: V([['few', 'Few', 2], ['balanced', 'Balanced', 4], ['long', 'Long', 2]]) },
    { key: 'h', name: 'Climb', values: V([['flat', 'Flat'], ['rolling', 'Rolling'], ['hilly', 'Hilly']]) },
    { key: 'w', name: 'Width', values: V([['narrow', 'Narrow', 1], ['normal', 'Normal', 2], ['wide', 'Wide', 1]]) },
    { key: 'r', name: 'Run-off', values: V([['tight', 'Tight', 1], ['normal', 'Normal', 2], ['deep', 'Deep', 1]]) },
  ];
  const NAMES = {
    park: { title: 'Parkland', about: 'Meadow, woods and water, a road past the gate.', names: { suf: ['Park', 'Ring', 'Circuit', 'Raceway'], regions: ['Northern Isles', 'Midland Downs', 'Lakeland', 'Upper Plains'], kind: 'Parkland circuit' } },
    mountain: { title: 'Mountain', about: 'A valley side, long climbs and a fast way down.', names: { suf: ['Mountain Circuit', 'Ring', 'Hill Circuit'], regions: ['Highland Pass', 'Cedar Valley', 'Mountain Province'], kind: 'Mountain circuit' } },
    modern: { title: 'Desert', about: 'Built from nothing on open desert: wide, paved, long straights.', names: { suf: ['International Circuit', 'Autodrome', 'Grand Prix Circuit'], regions: ['Desert Gulf', 'Salt Plains', 'Coastal Plain'], kind: 'Modern circuit' } },
    lakeside: { title: 'Lakeside', about: 'A headland in a wide lake, the lap down to the water and back up.', names: { suf: ['Lake Circuit', 'Ring', 'Lakeside'], regions: ['Lakeland', 'Upper Lakes', 'Cedar Lakes'], kind: 'Lakeside circuit' } },
    airfield: { title: 'Airfield', about: 'Runways, perimeter road and hangars: flat, wide and open to the wind.', names: { suf: ['Airfield Circuit', 'Aerodrome', 'Circuit'], regions: ['Low Country', 'Eastern Fens', 'Upper Plains'], kind: 'Airfield circuit' } },
    dunes: { title: 'Dunes', about: 'Sand hills by the sea, narrow and never level.', names: { suf: ['Dunes', 'Links Circuit', 'Ring'], regions: ['North Coast', 'Sand Coast', 'Western Shore'], kind: 'Coastal circuit' } },
    forest: { title: 'Forest', about: 'A wooded valley, the road between the trees and the river.', names: { suf: ['Forest Circuit', 'Ring', 'Valley Circuit'], regions: ['Black Hills', 'Upper Valley', 'Timberland'], kind: 'Forest circuit' } },
    classic: { title: 'Classic', about: 'Old airfields and public roads, gravel and grass.', names: { suf: ['Circuit', 'Ring', 'Raceway', 'Motor Circuit'], regions: ['Midland Downs', 'Northern Isles', 'Low Country', 'Upper Plains'], kind: 'Classic circuit' } },
  };
  for (const kind in KIND) {
    if (KIND[kind].place) continue; const now = Object.keys(KIND).find(q => KIND[q].place === kind) || kind; // (the place's latest layout)
    const o = OPT.map(q => (q.key === 'e' && kind === 'modern' ? Object.assign({}, q, { values: V([['new', 'Modern']]) }) : q)).filter(q => q.values.length > 1);
    F1.TrackGen3.register(kind, Object.assign({ options: o, lv: 12, attempt: (seed, k, opt, r, lv) => attempt(lv >= (KIND[now].lv || 11) ? now : kind, seed, k, opt, lv), chosen: (seed, opt, key) => chosen(now, seed, opt, key) }, NAMES[kind]));
  }

  F1.TrackOpen = { KIND, OPT, chosen, route, routeKey, design, attempt, verify, vertices, outline, shape, part, deal, alike, signature, apartFrom };
})(typeof window !== 'undefined' ? window : globalThis);
