// What a circuit's own site plan (tr.plan, js/circuitkit.js) adds to the 3D scenery: the public road past the site, the
// old road no longer raced, and the houses, barns and offices. Called from js/render3d.js buildTrackG, which hands
// over its own tools as X = { THREE, T, std, Batch, mat, col, geoOf, noTile, pal }. Each kind of road is one mesh and
// one draw, all the buildings together another two (walls and roofs in vertex colours, window glass).
(function (G) {
  'use strict';
  const F1 = G.F1, U = F1.U, Tracks = F1.Tracks;

  // ---- roads ----
  // A strip wider than a service road: cut across every 5 m at most, every corner on the ground under it, so it lies
  // on a slope as laid tarmac does. u: metres along / 3.5, v: 0 to 1.32 across (as the service roads' strips).
  function road(sr, r, gy) {
    const P = r.pts, hw = r.w / 2, n = Math.max(2, Math.ceil(r.w / 4)); let len = 0, prev = -1;
    for (let q = 0; q < P.length; q++) {
      const [x, z] = P[q], a = P[Math.max(0, q - 1)], b = P[Math.min(P.length - 1, q + 1)];
      let tx = b[0] - a[0], tz = b[1] - a[1]; const l = Math.hypot(tx, tz) || 1; tx /= l; tz /= l;
      if (q) len += Math.hypot(x - P[q - 1][0], z - P[q - 1][1]);
      const base = sr.k, hc = gy(x, z, P[q][2]);
      for (let c = 0; c <= n; c++) {
        const o = (c / n * 2 - 1) * hw, vx = x - tz * o, vz = z + tx * o, g = gy(vx, vz, P[q][2]);
        sr.v(vx, Math.max(g, hc + U.clamp(g - hc, -0.25, 0.25)) + 0.07 - (c === 0 || c === n ? 0.03 : 0), vz, 0, 1, 0, len / 3.5, c / n * 1.32);
      }
      // (x east, z south, y up: along the road then to its right is clockwise from above, a face that looks up)
      if (prev >= 0) for (let c = 0; c < n; c++) { sr.t(prev + c, prev + c + 1, base + c); sr.t(prev + c + 1, base + c + 1, base + c); }
      prev = base;
    }
  }
  const NOISE = 'float spH(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }\nfloat spN(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(spH(i), spH(i + vec2(1.0, 0.0)), f.x), mix(spH(i + vec2(0.0, 1.0)), spH(i + vec2(1.0, 1.0)), f.x), f.y); }\n';
  const LOOK = {
    // a country road: a broken white line down the middle, a worn edge line, darker wheel tracks
    public: { gain: [1.9, 1.9, 1.86], fs: `
      float wt = 1.0 - smoothstep(0.08, 0.2, abs(abs(sa) - 0.45)); c *= 1.0 - 0.1 * wt;
      float mid = (1.0 - smoothstep(0.018, 0.03, abs(sa))) * step(fract(sl / 9.0), 0.36);
      float edg = 1.0 - smoothstep(0.012, 0.024, abs(abs(sa) - 0.9));
      c = mix(c, vec3(0.62, 0.62, 0.58), max(mid, edg * 0.8) * (0.55 + 0.45 * spN(vec2(sl * 2.0, sa * 9.0))));
      float ed = smoothstep(0.93, 1.0, abs(sa) + (spN(vec2(sl * 1.1, sa * 3.0)) - 0.5) * 0.1); c = mix(c, vec3(0.17, 0.15, 0.1), ed * 0.7);` },
    // the old road: bleached and patched, cracks across it every few metres with grass in them, its edges grown over
    old: { gain: [2.5, 2.46, 2.32], fs: `
      float big = spN(vec2(sl * 0.05, 2.0 + sa * 0.7)), fine = spN(vec2(sl * 0.6, sa * 5.0));
      c *= 0.82 + 0.3 * big; c *= 1.0 - 0.14 * step(0.72, spH(vec2(floor(sl / 7.0), floor((sa + 1.0) * 1.5))));
      float jn = 1.0 - smoothstep(0.03, 0.1, abs(fract(sl / 6.1 + 0.5) - 0.5) * 6.1), jl = 1.0 - smoothstep(0.004, 0.014, abs(sa));
      float weed = max(max(jn, jl) * smoothstep(0.35, 0.6, fine), smoothstep(0.74, 1.0, abs(sa) + (fine - 0.5) * 0.4));
      weed = max(weed, smoothstep(0.72, 0.8, spN(vec2(sl * 0.22, 9.0 + sa * 1.6))) * 0.8);
      c = mix(c, vec3(0.075, 0.1, 0.035) * (0.8 + 0.5 * fine), clamp(weed, 0.0, 1.0) * 0.9);` },
  };
  // a single railway line: brown ballast, sleepers, two bright rails (r.w 4.4: sa is metres / 2.2)
  LOOK.rail = { gain: [1.9, 1.8, 1.65], fs: `
      float m = sa * 2.2, fw = fwidth(sl) + fwidth(m), g = spN(vec2(sl * 7.0, m * 7.0)); c *= 0.7 + 0.5 * g;
      float sl1 = 1.0 - smoothstep(0.11, 0.11 + 0.05 + fw, abs(fract(sl / 0.62) - 0.5) * 0.62); c = mix(c, vec3(0.2, 0.17, 0.14), sl1 * step(abs(m), 1.3) * 0.8 / (1.0 + fw * 3.0));
      float rl = 1.0 - smoothstep(0.045, 0.06 + fw * 0.6, abs(abs(m) - 0.75)); c = mix(c, vec3(0.34, 0.32, 0.3), rl);
      c = mix(c, vec3(0.13, 0.13, 0.07), smoothstep(0.8, 1.0, abs(sa) + (g - 0.5) * 0.3) * 0.8);` };
  const mats = {};
  function roadMat(kind, X) {
    if (mats[kind]) return mats[kind];
    const L = LOOK[kind] || LOOK.public, ph = X.T.has('asphalt');
    const m = X.std({ color: ph ? '#9b9b97' : '#5c5e60', map: ph ? X.T.photo('asphalt', 1) : null, roughness: 0.95, side: X.THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 });
    m.userData.wetK = [0.7, 0.6];
    if (ph) { X.noTile(m); m.color.setRGB(...L.gain); }
    const prev = m.userData.patchExtra || null;
    m.userData.patchKey = (m.userData.patchKey || '') + '_plan_' + kind;
    m.userData.patchExtra = sh => {
      sh.vertexShader = 'varying vec2 vSpUv;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n  vSpUv = uv;');
      sh.fragmentShader = 'varying vec2 vSpUv;\n' + NOISE + sh.fragmentShader.replace('#include <color_fragment>', '#include <color_fragment>\n  { vec3 c = diffuseColor.rgb; float sa = vSpUv.y / 0.66 - 1.0, sl = vSpUv.x * 3.5;' + L.fs + '\n    diffuseColor.rgb = c; }');
      if (prev) prev(sh);
    };
    return (mats[kind] = m);
  }

  // ---- the things a corner is known by ----
  // Each drawn in its own frame: u along its front, y up, v toward the driver it faces (x, z: where it stands; the
  // ground there is y = 0). G: the geometries, one of each, unit sized.
  // (new tiles are orange for a year: a roof that has stood is half way to grey brown)
  // (a colour drawn towards another: walls limewashed long ago, roofs with moss and soot on them)
  const drawn = (h, to, k) => { const v = parseInt(h.slice(1), 16), m = s => Math.round(((v >> s) & 255) * (1 - k) + ((to >> s) & 255) * k) << s; return '#' + ((1 << 24) + m(16) + m(8) + m(0)).toString(16).slice(1); };
  const weathered = h => { const v = parseInt(h.slice(1), 16), m = (a, b) => Math.round(a * 0.5 + b * 0.5); return '#' + ((1 << 24) + (m(v >> 16, 0x74) << 16) + (m((v >> 8) & 255, 0x64) << 8) + m(v & 255, 0x5a)).toString(16).slice(1); };
  const THING = {
    // an airfield's watch office of 1942: two rendered storeys, a balcony all round, the glass cab the club added on top
    watch(d, r) {
      const w = '#dfdcd0', g = '#2c3f3a', t = '#8f8f88';
      d.box(0, 3.6, 0, 13, 7.6, 11, w); d.box(0, 7.5, 0, 13.4, 0.5, 11.4, t); d.box(0, 3.9, 0, 16, 0.3, 14, t);
      for (const s of [-1, 1]) { d.box(0, 4.95, s * 7, 16, 0.07, 0.07, g); d.box(s * 8, 4.95, 0, 0.07, 0.07, 14, g); d.box(0, 4.5, s * 7, 16, 0.05, 0.05, g); d.box(s * 8, 4.5, 0, 0.05, 0.05, 14, g); for (let k = -4; k <= 4; k++) { d.box(k * 2, 4.5, s * 7, 0.07, 1, 0.07, g); if (Math.abs(k) < 4) d.box(s * 8, 4.5, k * 1.75, 0.07, 1, 0.07, g); } }
      for (const s of [-1, 1]) for (let k = -1; k <= 1; k++) for (const y of [2, 5.9]) { d.box(k * 4, y, s * 5.5, 2.7, 1.7, 0.16, g); d.glass(k * 4, y, s * 5.53, 2.4, 1.4, 0.16); d.box(s * 6.5, y, k * 3.4, 0.16, 1.7, 2.2, g); d.glass(s * 6.53, y, k * 3.4, 0.16, 1.4, 1.9); }
      d.box(0, 8.2, 0, 7.4, 1.0, 6.4, w); d.glass(0, 9.7, 0, 7.2, 2.1, 6.2); d.box(0, 10.95, 0, 8.6, 0.35, 7.6, '#e9e7df'); for (const a of [-1, 1]) for (const b of [-1, 1]) d.box(a * 3.6, 9.7, b * 3.1, 0.16, 2.2, 0.16, g);
      d.cyl(2.4, 14, -1.6, 0.05, 6, '#c9ccca'); d.cyl(-2.6, 12.6, 1.4, 0.03, 3.2, '#c9ccca'); d.box(0, 11.3, 0, 0.5, 0.4, 0.5, '#c8102e');
      for (let k = 0; k < 6; k++) d.box(-5.6 + k * 2.24, 7.55, 5.76, 1.12, 0.5, 0.05, k % 2 ? '#17181b' : '#f0c419');
      void r;
    },
    // a lattice mast, red and white, its lamp and gallery at the top
    beacon(d, r, it) {
      const H = it.hgt > 10 ? it.hgt : 24, n = 6;
      for (let q = 0; q < n; q++) {
        const y0 = H * q / n, y1 = H * (q + 1) / n, w0 = 2.1 - 1.5 * q / n, w1 = 2.1 - 1.5 * (q + 1) / n, c = q % 2 ? '#e8e6df' : '#b8322a';
        const L = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
        for (let k = 0; k < 4; k++) { const a = L[k], b = L[(k + 1) % 4]; d.bar([a[0] * w0, y0, a[1] * w0], [a[0] * w1, y1, a[1] * w1], 0.17, c); d.bar([a[0] * w0, y0, a[1] * w0], [b[0] * w1, y1, b[1] * w1], 0.09, c); d.bar([a[0] * w1, y1, a[1] * w1], [b[0] * w1, y1, b[1] * w1], 0.1, c); }
      }
      d.box(0, H + 0.1, 0, 2.6, 0.14, 2.6, '#5c6164'); for (const s of [-1, 1]) { d.box(0, H + 1.1, s * 1.3, 2.6, 0.06, 0.06, '#d8d6cf'); d.box(s * 1.3, H + 1.1, 0, 0.06, 0.06, 2.6, '#d8d6cf'); }
      d.cyl(0, H + 0.9, 0, 0.55, 1.5, '#3b4144'); d.glass(0, H + 1.95, 0, 0.9, 0.7, 0.9); d.cone(0, H + 2.3, 0, 0.8, 0.6, '#b8322a');
      d.box(2.8, 1.2, 1.5, 2.6, 2.4, 2.2, '#cfccc0');
    },
    // a steel water tower on six legs
    water(d, r, it) {
      const H = it.hgt > 10 ? it.hgt : 20, R = 4.3;
      for (let k = 0; k < 6; k++) { const a = k / 6 * 6.2832, b = (k + 1) / 6 * 6.2832, p = (q, w, y) => [Math.cos(q) * w, y, Math.sin(q) * w]; d.bar(p(a, 4.6, 0), p(a, 3.7, H), 0.34, '#b9bdb8'); for (const [y0, y1] of [[0, 0.5], [0.5, 1]]) { d.bar(p(a, 4.6 - 0.9 * y0, H * y0), p(b, 4.6 - 0.9 * y1, H * y1), 0.09, '#a4a9a5'); d.bar(p(a, 4.6 - 0.9 * y1, H * y1), p(b, 4.6 - 0.9 * y1, H * y1), 0.16, '#a4a9a5'); } }
      d.cyl(0, H / 2, 0, 0.45, H, '#a4a9a5'); d.cyl(0, H + 2.6, 0, R, 5.2, '#d9dcd6'); d.cone(0, H + 5.2, 0, R + 0.25, 1.9, '#9aa39c'); d.cyl(0, H + 0.1, 0, R + 0.7, 0.2, '#7e8683'); d.cyl(0, H + 3.4, 0, R + 0.04, 1.3, '#1f3f7a'); d.cone(0, H + 0.02, 0, R, -1.3, '#c3c7c1');
    },
    // storage tanks in their bund, a stair round each, pipes to a pump house
    tank(d, r, it) {
      const n = Math.max(1, Math.round(it.w / 15));
      for (let k = 0; k < n; k++) { const u = (k - (n - 1) / 2) * 14.5, H = 8.5 + 1.2 * (k % 2), c = k % 3 === 1 ? '#c9ccc5' : '#e6e5de'; d.cyl(u, H / 2, 0, 5.4, H, c, 20); d.cone(u, H, 0, 5.5, 0.9, '#d3d4cd', 20); for (const y of [H * 0.34, H * 0.67]) d.cyl(u, y, 0, 5.46, 0.12, '#a5a89f', 20); d.cyl(u, H - 1.4, 0, 5.43, 0.9, '#b8322a', 20); for (let q = 0; q < 16; q++) { const a = 0.6 + q * 0.12; d.box(u + Math.cos(a) * 5.75, 0.4 + q * H / 16, Math.sin(a) * 5.75, 0.8, 0.07, 0.8, '#7b807c'); } }
      for (const s of [-1, 1]) { d.box(0, 0.45, s * 9, it.w + 6, 0.9, 0.35, '#a7a59b'); d.box(s * (it.w / 2 + 3), 0.45, 0, 0.35, 0.9, 18, '#a7a59b'); }
      d.box(it.w / 2 - 1, 1.4, 7, 4, 2.8, 2.6, '#8d6a55');
    },
    // a hexagonal concrete pillbox, its slits dark, half grown over
    pillbox(d) { d.cyl(0, 1.1, 0, 3.4, 2.6, '#9b978a', 6); d.cyl(0, 2.45, 0, 3.6, 0.35, '#8a877b', 6); for (let k = 0; k < 6; k++) { const a = (k + 0.5) / 6 * 6.2832; d.turned(Math.cos(a) * 2.95, 1.5, Math.sin(a) * 2.95, 1.0, 0.3, 0.16, -a + Math.PI / 2, '#15171a'); } d.cyl(0, 0.2, 0, 4.4, 0.7, '#5d6b3c', 9); },
    // a round-roofed hut of corrugated iron, brick ends
    nissen(d, r, it) {
      const L = it.w, R = it.h / 2, c = ['#7f8a80', '#8d8f89', '#71786e', '#86725c'][Math.floor(r() * 4)];
      d.arch(0, 0, 0, L, R, c); for (const s of [-1, 1]) { d.half(s * (L / 2 - 0.1), 0, 0, R * 0.98, 0.3, '#96705a'); d.box(s * (L / 2 + 0.08), 1.05, 0, 0.12, 2.1, 1.1, '#2c4a3a'); for (const q of [-1, 1]) d.glass(s * (L / 2 + 0.08), 1.6, q * R * 0.5, 0.12, 0.9, 0.9); }
      for (let u = -L / 2 + 4; u < L / 2 - 2; u += 5.5) d.box(u, R * 0.7, 0, 1.3, R * 0.62, it.h * 0.86, '#5e6660');
    },
    // the windsock, on its white mast
    windsock(d) { d.cyl(0, 4.5, 0, 0.09, 9, '#f0eee6'); for (let k = 0; k < 5; k++) d.bar([0.15 + k * 0.85, 8.6 - k * 0.12, 0.1 * k], [0.15 + (k + 1) * 0.85, 8.6 - (k + 1) * 0.13, 0.1 * (k + 1)], 1.0 - k * 0.13, k % 2 ? '#f1efe8' : '#e2571c'); d.box(0, 0.2, 0, 1.4, 0.6, 1.4, '#cfcdc4'); },
    // the gate guardian: a four-engined aircraft of the war parked on its pan, tail down, 30 m of wing
    plane(d) {
      const c = '#4d5238', u2 = '#23262a', n = 11, len = 21; let pv = null;
      for (let q = 0; q <= n; q++) { const t = q / n, z = 7 - t * len, rr = t < 0.12 ? 0.75 + t * 5 : t > 0.45 ? 1.35 - (t - 0.45) * 1.75 : 1.35, y = 3.6 - t * 2.1, p = [0, y, z]; if (pv) d.bar(pv[0], p, (pv[1] + rr) * 0.98, q % 5 === 4 ? '#454a33' : c, 10); pv = [p, rr]; }
      for (const s of [-1, 1]) {
        d.bar([s * 1.0, 3.1, 2.2], [s * 9, 3.6, 1.7], 1.0, c, 4, 3.6, 0.42); d.bar([s * 9, 3.6, 1.7], [s * 15.3, 4.1, 1.2], 1.0, c, 4, 2.4, 0.28);
        for (const e of [4.2, 8.6]) { d.bar([s * e, 3.35, 1.2], [s * e, 3.45, 5.4], 1.15, c, 9); d.cone2(s * e, 3.45, 5.4, 0.5, 0.7, u2); for (let b = 0; b < 3; b++) { const a = b * 2.094 + e; d.bar([s * e, 3.45, 5.7], [s * e + Math.cos(a) * 1.9, 3.45 + Math.sin(a) * 1.9, 5.7], 0.16, u2); } }
        d.bar([s * 4.2, 3, 2.8], [s * 4.2, 1, 3.2], 0.22, '#8a8d8a'); d.wheel(s * 4.2, 0.85, 3.2, 0.85, 0.5, '#17181b');
        d.bar([s * 0.3, 1.9, -12.6], [s * 4.4, 2.0, -12.9], 0.9, c, 4, 2.0, 0.2); d.box(s * 4.4, 2.6, -13.2, 0.18, 2.7, 1.9, c);
      }
      d.glass(0, 4.75, 4.2, 1.1, 0.8, 3.0); d.glass(0, 3.4, 7.2, 1.2, 1.2, 0.9); d.glass(0, 3.15, -3.5, 1.0, 0.9, 1.4); d.wheel(0, 0.35, -11.8, 0.35, 0.25, '#17181b');
      for (const s of [-1, 1]) { d.wheelX(s * 1.3, 2.75, -5.2, 0.85, 0.1, '#1f3f7a'); d.wheelX(s * 1.34, 2.75, -5.2, 0.42, 0.1, '#b8322a'); }
    },
    // grain silos and an elevator beside a barn
    silo(d, r, it) { const n = Math.max(2, Math.round(it.w / 7)); for (let k = 0; k < n; k++) { const u = (k - (n - 1) / 2) * 6.6, H = it.hgt > 8 ? it.hgt : 11; d.cyl(u, H / 2, 0, 2.9, H, k % 2 ? '#b3b8b6' : '#c3c7c4', 16); d.cone(u, H, 0, 3.05, 1.7, '#9aa09d', 16); for (let y = 1.6; y < H; y += 1.8) d.cyl(u, y, 0, 2.95, 0.09, '#8f9593', 16); } d.box(n * 3.3 + 1.2, 7.5, 0, 1.4, 15, 1.4, '#7c8481'); d.bar([n * 3.3 + 1.2, 14.6, 0], [0, 12.9, 0], 0.4, '#7c8481'); },
    // a small whitewashed chapel, an open belfry over its door
    chapel(d, r, it) { const W = it.h, L = it.w, H = it.hgt; d.box(0, H / 2, 0, L, H, W, '#ece6d8'); d.gab(0, H, 0, L + 0.5, W * 0.34, W + 0.7, '#84594a'); d.box(L / 2 + 0.1, H * 0.75, 0, 0.7, H * 1.5, W * 0.92, '#ece6d8'); for (const s of [-1, 1]) d.box(L / 2 + 0.1, H * 1.5 + 0.8, s * 0.95, 0.7, 1.7, 0.45, '#ece6d8'); d.gab(L / 2 + 0.1, H * 1.5 + 1.6, 0, 1.1, 0.7, 2.7, '#84594a'); d.cone(L / 2 + 0.1, H * 1.5 + 1.35, 0, 0.36, -0.7, '#7a6a3a'); d.box(L / 2 + 0.48, 1.4, 0, 0.08, 2.8, 1.5, '#5b3a22'); for (const s of [-1, 1]) for (let u = -L / 2 + 2; u < L / 2 - 1; u += 3) d.box(u, H * 0.6, s * (W / 2 + 0.02), 0.6, 1.2, 0.06, '#2b343b'); d.box(-L * 0.2, H * 0.4, -W / 2 - 1.3, L * 0.4, H * 0.8, 2.6, '#e2dbca'); },
    // a whitewashed windmill of the plain: a round tower, a dark cap, four lattice sails standing still
    windmill(d, r) {
      const w = '#ebe5d8', k = '#4a3a2c', t = 0.35 + r() * 0.8; d.cyl(0, 4.1, 0, 3.7, 8.2, w, 18); d.cyl(0, 0.45, 0, 3.9, 0.9, '#5f7f9e', 18); d.cone(0, 8.2, 0, 4.1, 3.6, k, 18);
      d.box(0, 1.2, 3.65, 1.3, 2.4, 0.3, k); for (const a of [-0.9, 0.9]) d.box(Math.sin(a) * 3.62, 6.2, Math.cos(a) * 3.62, 0.6, 0.6, 0.3, k); d.bar([0, 8.9, 2.6], [0, 9.1, 5.2], 0.3, k);
      for (let q = 0; q < 4; q++) { const a = t + q * Math.PI / 2, c = Math.cos(a), n = Math.sin(a), P = (l, o) => [c * l - n * o, 9.05 + n * l + c * o, 5.0]; d.bar(P(0, 0), P(7.6, 0), 0.2, k); d.bar(P(1.6, 1.5), P(7.6, 1.5), 0.09, k); d.bar(P(1.6, -0.7), P(7.6, -0.7), 0.09, k); for (let l = 1.6; l < 7.7; l += 0.86) d.bar(P(l, -0.7), P(l, 1.5), 0.07, k); }
      d.bar([0, 8.6, -3], [0, 0.4, -9], 0.18, k);
    },
    // a round watch tower of rough stone, seven centuries old, one side of its crown fallen
    tower(d, r, it) { const H = it.hgt > 8 ? it.hgt : 13, R = 3.4, c = ['#a8977a', '#9b8a6e', '#b3a386']; d.cyl(0, H * 0.4, 0, R, H * 0.8, c[0], 14); d.cyl(0, 0.6, 0, R + 0.35, 1.2, c[1], 14); for (let k = 0; k < 14; k++) { const a = k / 14 * 6.2832, h = H * (k > 3 && k < 8 ? 0.02 + 0.05 * r() : 0.14 + 0.07 * r()); d.turned(Math.cos(a) * (R - 0.4), H * 0.8 + h / 2, Math.sin(a) * (R - 0.4), 1.6, h, 0.8, -a + Math.PI / 2, c[k % 3]); } d.box(0, H * 0.45, R, 0.9, 1.7, 0.2, '#2b2620'); d.box(R, H * 0.62, 0, 0.2, 1.0, 0.5, '#2b2620'); for (let k = 0; k < 9; k++) d.turned((r() - 0.5) * 9, 0.3, 4 + r() * 3, 0.6 + r(), 0.6 + r() * 0.5, 0.7, r() * 3, c[k % 3]); },
    // a fort of mud brick: four round towers, crenellated walls, a keep over the gate
    fort(d, r, it) {
      const c = ['#b08d62', '#a5835a', '#b99669'], L = it.w / 2, D = it.h / 2, H = it.hgt > 6 ? it.hgt : 9;
      for (const s of [-1, 1]) { d.box(0, H / 2 - 1.5, s * D, it.w, H + 3, 1.6, c[0]); d.box(s * L, H / 2 - 1.5, 0, 1.6, H + 3, it.h, c[1]); for (let u = -L + 1.5; u < L - 1; u += 2.4) d.box(u, H + 0.45, s * D, 1.3, 0.9, 1.0, c[2]); for (let v = -D + 1.5; v < D - 1; v += 2.4) d.box(s * L, H + 0.45, v, 1.0, 0.9, 1.3, c[2]); }
      for (const a of [-1, 1]) for (const b of [-1, 1]) { const T = H * (1.28 + 0.12 * a * b); d.cyl(a * L, T / 2 - 1.5, b * D, 3.9, T + 3, c[a > 0 ? 0 : 2], 14); d.cyl(a * L, T - 0.9, b * D, 4.15, 0.5, c[1], 14); for (let k = 0; k < 9; k++) { const q = k / 9 * 6.2832; d.turned(a * L + Math.cos(q) * 3.6, T + 0.45, b * D + Math.sin(q) * 3.6, 1.3, 0.9, 0.7, -q + Math.PI / 2, c[k % 3]); } for (let k = 0; k < 4; k++) { const q = k * 1.571 + 0.6; d.turned(a * L + Math.cos(q) * 3.85, T * 0.7, b * D + Math.sin(q) * 3.85, 0.35, 1.1, 0.2, -q + Math.PI / 2, '#3a2c1f'); } }
      d.box(0, H * 0.72, D - 5, 13, H * 1.45, 11, c[2]); for (let u = -5.5; u < 6; u += 2.2) for (const v of [D - 10.3, D + 0.3]) d.box(u, H * 1.45 + 0.45, v, 1.2, 0.9, 0.7, c[0]); d.box(0, 2.0, D + 0.9, 3.6, 4.6, 0.4, '#4a3323'); for (const u of [-3.6, 0, 3.6]) d.box(u, H * 0.98, D + 0.62, 0.8, 1.6, 0.2, '#3a2c1f'); d.cyl(0, H * 1.45 + 4, D - 5, 0.09, 8, '#e8e6df'); d.box(1.5, H * 1.45 + 7.1, D - 5, 3, 1.6, 0.06, '#b8202c'); void r;
    },
    // a house of the old gulf towns: flat roof, a parapet, its wind tower standing over it
    barjeel(d, r, it) {
      const c = ['#cdb48c', '#d8c4a0', '#c4a77d'][Math.floor(r() * 3)], k = '#4b3a2a', W = it.w, D = it.h, H = it.hgt > 3 ? it.hgt : 6; d.box(0, H / 2 - 0.5, 0, W, H + 1, D, c); for (const s of [-1, 1]) { d.box(0, H + 0.4, s * (D / 2 - 0.15), W, 0.9, 0.3, c); d.box(s * (W / 2 - 0.15), H + 0.4, 0, 0.3, 0.9, D, c); for (let u = -W / 2 + 2; u < W / 2 - 1; u += 2.7) d.box(u, H * 0.6, s * (D / 2 + 0.02), 0.8, 1.4, 0.1, k); }
      const x = W * 0.28 * (r() < 0.5 ? -1 : 1), T = H + 6.5; d.box(x, T / 2, 0, 3.4, T, 3.4, c); for (const s of [-1, 1]) for (const u of [-0.95, 0, 0.95]) { d.box(x + u, T - 2.3, s * 1.72, 0.5, 3.4, 0.08, k); d.box(x + s * 1.72, T - 2.3, u, 0.08, 3.4, 0.5, k); } d.box(x, T + 0.15, 0, 3.9, 0.35, 3.9, c); for (const s of [-1, 1]) for (const y of [T - 0.6, T - 4.2]) d.bar([x - 2.4, y, s * 0.8], [x + 2.4, y, s * 0.8], 0.12, k);
    },
    // rows of solar panels on their racks, tilted to the south
    solar(d, r, it) { for (let v = -it.h / 2 + 3; v < it.h / 2; v += 7.5) for (let u = -it.w / 2; u < it.w / 2 - 5; u += 30) { const L = Math.min(29, it.w / 2 - u); d.bar([u + 0.5, 1.7, v], [u + L, 1.7, v], 1, '#1d2b45', 4, 0.09, 3.6); for (let q = 3; q < L; q += 8) d.bar([u + q, 0, v], [u + q, 1.6, v], 0.12, '#8d9193'); } void r; },
    // the long black tents of a camel market, their pens beside them
    // the paddock's own: a row of articulated trailers side by side, backs to the lap, tractors under some of them, an
    // awning between a pair here and there
    rigs(d, r, it) {
      const n = Math.max(1, Math.floor(it.w / 4.6)), C = ['#e9eaea', '#dfe2e4', '#c9ced2', '#28313c', '#1d3f73', '#a3242b', '#e6e2d4', '#2f3336', '#d8dadb'];
      for (let k = 0; k < n; k++) {
        if (r() < 0.1) continue; const u = (k - (n - 1) / 2) * 4.6, c = C[Math.floor(r() * C.length)], cab = r() < 0.6;
        d.box(u, 2.55, -1, 2.55, 2.9, 12.6, c); if (!d.lite) { d.box(u, 0.75, -4.6, 2.3, 0.9, 3.2, '#17181a'); d.box(u, 0.95, 1, 1.2, 0.5, 9, '#2a2c2e'); }
        if (cab) { d.box(u, 1.95, 7.2, 2.45, 2.9, 2.2, r() < 0.5 ? c : '#d9dcde'); d.glass(u, 2.5, 8.33, 2.1, 1.0, 0.06); d.box(u, 0.5, 7.0, 2.4, 0.8, 2.9, '#17181a'); }
        else if (!d.lite && r() < 0.3) d.box(u + 2.3, 3.3, -2, 2.0, 0.08, 7, '#eceae4');
      }
    },
    // white marquees: 10 m bays with a peaked roof, glass to the front, flags between
    marquee(d, r, it) {
      const n = Math.max(1, Math.floor(it.w / 11)), c = r() < 0.6 ? '#f0efea' : '#e3e6e8';
      for (let k = 0; k < n; k++) { const u = (k - (n - 1) / 2) * 11; d.box(u, 1.5, 0, 9.8, 3, it.h - 1, c); d.gab(u, 3, 0, 10.2, 1.9, it.h - 0.6, '#f6f5f1'); d.glass(u, 1.45, (it.h - 1) / 2 + 0.03, 8.6, 2.2, 0.08); if (!d.lite && k) { d.cyl(u - 5.5, 3.6, it.h / 2, 0.05, 7.2, '#c9ccca', 5); d.box(u - 4.9, 6.6, it.h / 2, 1.1, 0.75, 0.04, ['#b8202c', '#1d3f73', '#2f6b45', '#e3b416'][Math.floor(r() * 4)]); } }
    },
    tent(d, r, it) { const n = Math.max(1, Math.round(it.w / 14)); for (let k = 0; k < n; k++) { const u = (k - (n - 1) / 2) * 14, c = k % 3 === 1 ? '#5b4536' : '#2f2925'; d.gab(u, 1.5, 0, 12, 1.7, 7, c); d.box(u, 0.8, -3.3, 11.6, 1.6, 0.1, c); for (const s of [-1, 1]) d.box(u + s * 5.8, 0.8, 0, 0.1, 1.6, 6.6, '#7a2f28'); } for (let u = -it.w / 2; u < it.w / 2; u += 3) d.box(u, 0.7, 10, 0.14, 1.4, 0.14, '#7a6448'); d.box(0, 1.2, 10, it.w, 0.1, 0.1, '#7a6448'); d.box(0, 0.6, 10, it.w, 0.1, 0.1, '#7a6448'); void r; },
    // a round temple on its steps: eight columns, a low dome
    temple(d, r, it) { const c = '#d9d2c1', H = it.hgt > 4 ? it.hgt : 8; for (let k = 0; k < 3; k++) d.cyl(0, 0.2 + k * 0.35, 0, 6.6 - k * 0.6, 0.45, c, 24); for (let k = 0; k < 8; k++) { const a = k / 8 * 6.2832; d.cyl(Math.cos(a) * 4.4, H * 0.5 + 0.6, Math.sin(a) * 4.4, 0.42, H - 1.6, '#e3dccb', 10); } d.cyl(0, H * 0.5, 0, 2.5, H - 1.4, '#cdbf9f', 16); d.cyl(0, H + 0.2, 0, 5.2, 0.9, c, 24); d.cone(0, H + 0.6, 0, 5.0, 2.2, '#7d8f86', 20); void r; },
    // a palace's garden front: three storeys, two wings, a pediment over the middle, a row of tall windows on each floor
    palace(d, r, it) {
      const W = it.w, D = it.h, H = it.hgt, c = '#e0c795', t = '#efe7d6', g = '#8a4b35'; d.box(0, H / 2, 0, W * 0.62, H, D, c); for (const s of [-1, 1]) { d.box(s * W * 0.405, H * 0.47, 1.5, W * 0.19, H * 0.94, D + 3, c); d.gab(s * W * 0.405, H * 0.94, 1.5, W * 0.2, 2.8, D + 4.2, g); }
      d.gab(0, H, 0, W * 0.63, 3.4, D + 1.4, g); d.box(0, H * 0.54, D / 2 + 0.7, W * 0.17, H * 1.08, 1.6, t); d.gab2(0, H * 1.08, D / 2 + 0.7, W * 0.18, 3.2, t); for (const y of [0.35, 0.68, 0.99]) d.box(0, H * y, D / 2 + 0.1, W * 0.62, 0.4, 0.4, t);
      for (let f = 0; f < 3; f++) for (let k = -9; k <= 9; k++) { const u = k * W * 0.052, wing = Math.abs(u) > W * 0.315; if (Math.abs(Math.abs(u) - W * 0.315) < 1.4) continue; const z = wing ? D / 2 + 3.05 : Math.abs(u) < W * 0.085 ? D / 2 + 1.55 : D / 2 + 0.05, y = H * (0.18 + f * 0.31), h = f === 1 ? 3.0 : 2.2; d.glass(u, y, z, 1.3, h, 0.12); d.box(u, y + h / 2 + 0.2, z, 1.8, 0.25, 0.2, t); }
      for (const s of [-1, 1]) for (const u of [0.12, 0.26]) d.box(s * W * u, H + 3.4, 0, 1.1, 2.4, 1.1, '#b98f6a'); void r;
    },
    // the red gate of a shrine: two posts leaning in, two beams, the upper one curved at its ends
    torii(d, r, it) { const H = it.hgt > 5 ? it.hgt : 10, W = H * 0.42, c = '#b8371f', k = '#22201f'; for (const s of [-1, 1]) { d.bar([s * W, 0, 0], [s * W * 0.9, H * 0.9, 0], H * 0.062, c, 14); d.cyl(s * W, 0.5, 0, H * 0.05, 1.0, k, 14); } d.box(0, H * 0.7, 0, W * 2.35, H * 0.06, H * 0.045, c); d.box(0, H * 0.92, 0, W * 2.6, H * 0.055, H * 0.07, c); d.box(0, H * 0.965, 0, W * 2.75, H * 0.035, H * 0.09, k); for (const s of [-1, 1]) d.bar([s * W * 1.25, H * 0.95, 0], [s * W * 1.55, H * 1.02, 0], H * 0.07, k, 4, H * 0.09, H * 0.06); d.box(0, H * 0.81, 0, H * 0.09, H * 0.16, H * 0.05, k); void r; },
    // a farmhouse or an inn: dark timber, white plaster, a steep roof with deep eaves
    minka(d, r, it) { const W = it.w, D = it.h, H = it.hgt > 2.4 ? it.hgt : 3.4, k = '#3d2f24', w = '#ddd6c6', t = r() < 0.5 ? '#5a5048' : '#4a5257'; d.box(0, H / 2, 0, W, H, D, w); for (let u = -W / 2; u <= W / 2 + 0.1; u += W / Math.round(W / 2.2)) for (const s of [-1, 1]) d.box(u, H / 2, s * (D / 2 + 0.04), 0.22, H, 0.12, k); for (const s of [-1, 1]) { d.box(0, H * 0.32, s * (D / 2 + 0.05), W, 0.9, 0.08, k); d.box(0, 0.25, s * (D / 2 + 0.7), W, 0.3, 1.4, '#6e5a45'); } d.box(0, H + 0.1, 0, W + 2.6, 0.24, D + 2.8, t); d.gab(0, H + 0.2, 0, W + 1.6, D * 0.52, D + 2.0, t); d.box(0, H + D * 0.52 + 0.2, 0, W + 1.9, 0.5, 0.9, k); },
    // a pagoda of three or five roofs, a bronze spire
    pagoda(d, r, it) { const n = it.hgt > 18 ? 5 : 3, h = 4.1, k = '#3a2a21', c = '#a8402a'; let y = 0; d.box(0, 0.5, 0, 11, 1, 11, '#a39d90'); y = 1; for (let q = 0; q < n; q++) { const w = 6.6 - q * 0.62; d.box(0, y + h * 0.36, 0, w, h * 0.72, w, q % 2 ? c : '#8f3826'); for (const s of [-1, 1]) { d.box(0, y + h * 0.4, s * (w / 2 + 0.04), w * 0.3, h * 0.5, 0.1, k); d.box(s * (w / 2 + 0.04), y + h * 0.4, 0, 0.1, h * 0.5, w * 0.3, k); } d.box(0, y + h * 0.75, 0, w + 3.4, 0.22, w + 3.4, k); d.cone(0, y + h * 0.78, 0, (w + 3.2) * 0.7, 1.5, '#4d5552', 4); y += h; } d.cyl(0, y + 2.4, 0, 0.16, 5.4, '#6d6a52'); for (let q = 0; q < 6; q++) d.cyl(0, y + 1 + q * 0.6, 0, 0.55 - q * 0.05, 0.12, '#6d6a52'); void r; },
    // a steel wind pump over its stock tank: a lattice tower, a wheel of many blades, a tail vane
    windpump(d, r, it) { const H = it.hgt > 8 ? it.hgt : 12, c = '#a9aca8', a0 = 0.5; for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) d.bar([a * 1.5, 0, b * 1.5], [a * 0.2, H, b * 0.2], 0.12, c); for (let q = 1; q < 5; q++) { const w = 1.5 - 1.3 * q / 5, y = H * q / 5; for (const s of [-1, 1]) { d.box(0, y, s * w, w * 2, 0.07, 0.07, c); d.box(s * w, y, 0, 0.07, 0.07, w * 2, c); } } for (let k = 0; k < 16; k++) { const a = k / 16 * 6.2832 + a0; d.bar([Math.cos(a) * 0.5, H + 0.3 + Math.sin(a) * 0.5, 0.7], [Math.cos(a) * 2.1, H + 0.3 + Math.sin(a) * 2.1, 0.7], 0.5, k % 4 ? '#c9ccc7' : '#b8322a', 4, 0.5, 0.05); } d.bar([0, H + 0.3, 0.8], [0, H + 0.3, -2.6], 0.12, c); d.box(0, H + 0.4, -3.2, 0.06, 1.3, 1.9, '#c9ccc7'); d.cyl(4, 0.4, 1, 2.4, 0.8, '#8f9593', 18); d.cyl(4, 0.76, 1, 2.2, 0.1, '#31424a', 18); void r; },
    // a pump jack nodding over its well, and the lattice derrick kept from the first strike
    derrick(d, r, it) { const H = it.hgt > 14 ? it.hgt : 26, k = '#6d5a48', n = 7; for (let q = 0; q < n; q++) { const y0 = H * q / n, y1 = H * (q + 1) / n, w0 = 3.4 - 2.6 * q / n, w1 = 3.4 - 2.6 * (q + 1) / n, L = [[-1, -1], [1, -1], [1, 1], [-1, 1]]; for (let j = 0; j < 4; j++) { const a = L[j], b = L[(j + 1) % 4]; d.bar([a[0] * w0, y0, a[1] * w0], [a[0] * w1, y1, a[1] * w1], 0.24, k); d.bar([a[0] * w0, y0, a[1] * w0], [b[0] * w1, y1, b[1] * w1], 0.12, k); d.bar([a[0] * w1, y1, a[1] * w1], [b[0] * w1, y1, b[1] * w1], 0.14, k); } } d.box(0, H + 0.4, 0, 2.2, 0.8, 2.2, k); d.box(0, 0.5, 0, 8.4, 1.0, 8.4, '#8f7a62');
      const o = 12, c = '#c8762c'; d.box(o, 0.3, 0, 9, 0.6, 2.4, '#8b8f8c'); for (const s of [-1, 1]) { d.bar([o - 1.4, 0.5, s * 0.9], [o, 5.0, 0], 0.26, c); d.bar([o + 1.4, 0.5, s * 0.9], [o, 5.0, 0], 0.26, c); } d.bar([o - 4.4, 5.9, 0], [o + 3.8, 4.3, 0], 0.5, c); d.box(o - 4.5, 5.2, 0, 0.7, 2.6, 0.6, c); d.bar([o - 4.7, 4.4, 0], [o - 4.7, 0.3, 0], 0.08, '#9a9d99'); d.box(o + 3.4, 1.8, 0, 1.4, 1.9, 1.5, '#3b4144'); void r; },
    // a ski jump: the inrun on its trestle, the judges' tower beside it
    skijump(d, r, it) { const H = it.hgt > 20 ? it.hgt : 34, c = '#c9ccc6', k = '#5b4a3a', n = 9, P = []; for (let q = 0; q <= n; q++) { const t = q / n; P.push([0, 3 + (H - 3) * Math.pow(1 - t, 1.55), -14 + 46 * t]); } for (let q = 0; q < n; q++) { const a = P[q], b = P[q + 1]; for (const s of [-1, 1]) { d.bar([s * 2.4, a[1], a[2]], [s * 2.4, b[1], b[2]], 0.35, k); d.bar([s * 2.6, a[1] + 1.1, a[2]], [s * 2.6, b[1] + 1.1, b[2]], 0.12, c); d.bar([s * 2.4, a[1], a[2]], [s * 2.9, -2, a[2]], 0.28, k); if (a[1] > 8) d.bar([s * 2.4, a[1] - 1, a[2]], [-s * 2.8, a[1] * 0.45, a[2]], 0.16, k); } d.bar([0, a[1], a[2]], [0, b[1], b[2]], 4.6, '#e4e6e2', 4, 4.6, 0.25); } d.box(0, H + 1.8, -15.6, 6.4, 3.6, 3.6, '#b9423a'); d.glass(0, H + 2.2, -13.75, 5.4, 1.4, 0.1); d.gab(0, H + 3.6, -15.6, 7.2, 1.4, 4.4, '#42474a'); d.box(9, 7, 24, 4, 14, 4, '#d8d2c2'); d.glass(6.95, 11.6, 24, 0.1, 2.2, 3.4); d.gab(9, 14, 24, 5, 1.6, 5, '#42474a'); void r; },
    // an old threshing floor: a paved circle on the open slope, its stone rim, straw stacked beside it
    era(d, r) { d.cyl(0, 0, 0, 8.6, 1.0, '#b5a98f', 26); d.cyl(0, 0.02, 0, 9.2, 0.7, '#8f836b', 26); for (let k = 0; k < 7; k++) { const u = (k % 4) * 2.5 - 4 + (k > 3 ? 1.2 : 0), y = k > 3 ? 2.6 : 1.1; d.box(u, y, 11.6, 2.4, 1.5, 1.5, k % 2 ? '#b89a5c' : '#c4a767'); } void r; },
    // a roofless stone building: broken walls, a gable still up
    ruin(d, r, it) { const c = ['#a99a7e', '#9c8d73', '#b3a588'], W = it.w, D = it.h; for (const s of [-1, 1]) { for (let u = -W / 2; u < W / 2; u += 1.6) { const h = it.hgt * (0.35 + 0.65 * r()); d.box(u + 0.8, h / 2, s * D / 2, 1.7, h, 0.6, c[Math.floor(r() * 3)]); } d.box(s * W / 2, it.hgt * 0.45, 0, 0.6, it.hgt * 0.9, D, c[1]); } d.gab2(-W / 2, it.hgt * 0.9, 0, D, it.hgt * 0.5, c[0]); },
  };
  let GEO = null;
  function thing(tr, it, B, GL, X, box, gab) {
    const { THREE, mat, col } = X, ry = -it.a, ca = Math.cos(it.a), sa = Math.sin(it.a);
    let y0 = Infinity; for (const u of [-1, 0, 1]) for (const v of [-1, 0, 1]) { const du = u * it.w * 0.4, dv = v * it.h * 0.4; y0 = Math.min(y0, Tracks.groundAt(tr, it.x + du * ca - dv * sa, it.y + du * sa + dv * ca)); }
    GEO = GEO || {}; const cylG = n => GEO['c' + n] || (GEO['c' + n] = new THREE.CylinderGeometry(1, 1, 1, n, 1, false)), coneG = n => GEO['k' + n] || (GEO['k' + n] = new THREE.ConeGeometry(1, 1, n, 1, true).translate(0, 0.5, 0));
    const M0 = new THREE.Matrix4().compose(new THREE.Vector3(it.x, y0, it.y), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), ry), new THREE.Vector3(1, 1, 1));
    const put = (bt, g, m, c) => bt.add(g, new THREE.Matrix4().multiplyMatrices(M0, m), col(c)), up = new THREE.Vector3(0, 1, 0);
    const d = {
      lite: X.lite,
      box: (u, y, v, sx, sy, sz, c) => put(B, box, mat(u, y, v, 0, sx, sy, sz), c), glass: (u, y, v, sx, sy, sz) => put(GL, box, mat(u, y, v, 0, sx, sy, sz), '#2b343b'),
      turned: (u, y, v, sx, sy, sz, a, c) => put(B, box, mat(u, y, v, a, sx, sy, sz), c),
      cyl: (u, y, v, r, h, c, n) => put(B, cylG(n || 10), mat(u, y, v, 0, r, h, r), c), cone: (u, y, v, r, h, c, n) => put(B, coneG(n || 10), mat(u, y, v, 0, r, h, r, h < 0 ? 0 : 0), c),
      cone2: (u, y, v, r, h, c) => put(B, coneG(9), mat(u, y, v, 0, r, h, r, Math.PI / 2), c), wheel: (u, y, v, r, w, c) => put(B, cylG(14), mat(u, y, v, 0, r, w, r, 0, Math.PI / 2), c), wheelX: (u, y, v, r, w, c) => put(B, cylG(18), mat(u, y, v, 0, r, w, r, 0, Math.PI / 2), c),
      gab: (u, y, v, sx, sy, sz, c) => put(B, gab, mat(u, y, v, 0, sx, sy, sz), c), gab2: (u, y, v, w, h, c) => put(B, gab, mat(u, y, v, 0, 0.6, h, w), c),
      // (a straight member from a to b: round of thickness t, or w wide and h deep with n = 4)
      bar: (a, b, t, c, n, w, h) => { const A = new THREE.Vector3(...a), D = new THREE.Vector3(...b).sub(A), l = D.length(), q = new THREE.Quaternion().setFromUnitVectors(up, D.normalize()), mid = A.addScaledVector(D, l / 2); if (w) put(B, box, new THREE.Matrix4().compose(mid, q, new THREE.Vector3(h, l, w)), c); else if (n) put(B, cylG(n), new THREE.Matrix4().compose(mid, q, new THREE.Vector3(t / 2, l * 1.02, t / 2)), c); else put(B, t > 0.5 ? cylG(9) : box, new THREE.Matrix4().compose(mid, q, new THREE.Vector3(t > 0.5 ? t / 2 : t, l, t > 0.5 ? t / 2 : t)), c); },
      arch: (u, y, v, L, R, c) => { const g = GEO.arch || (GEO.arch = new THREE.CylinderGeometry(1, 1, 1, 14, 1, true, 0, Math.PI).rotateZ(Math.PI / 2)); put(B, g, mat(u, y, v, 0, L, R, R), c); },
      half: (u, y, v, R, t, c) => { const g = GEO.half || (GEO.half = new THREE.CylinderGeometry(1, 1, 1, 14, 1, false, 0, Math.PI).rotateZ(Math.PI / 2)); put(B, g, mat(u, y, v, 0, t, R, R), c); },
    };
    THING[it.kind](d, U.rng(it.seed * 7 + 3), it);
  }

  // Over the lap: a footbridge (stair towers behind the barriers, a deck with mesh sides and a sponsor's banner on both
  // faces) or a sponsor's arch. The deck's foot is 6 m over the road, its towers 3 m behind the barriers.
  // kind 'road': a bridge for cars, a concrete deck on two walls and a ramp of 9 per cent down either side.
  function* spans(tr, add, X) {
    const L = (tr.plan && tr.plan.spans) || []; if (!L.length) return;
    const { THREE, Batch, mat, col } = X, box = new THREE.BoxGeometry(1, 1, 1), B = new Batch(true), ads = new Map();
    for (const o of L) {
      const i = Math.round(o.s / tr.ds) % tr.N, h = Math.atan2(tr.ty[i], tr.tx[i]), a = -(tr.barr[0][i] + 3.2), b = tr.barr[1][i] + 3.2, y0 = tr.z[i], road = o.kind === 'road', foot = o.kind !== 'arch' && !road, H = foot ? 6.1 : 6.6;
      const P = (bt, geo, u, y, v, sx, sy, sz, cl, r) => bt.add(geo, mat(tr.x[i] + tr.tx[i] * u + tr.nx[i] * v, y0 + y, tr.y[i] + tr.ty[i] * u + tr.ny[i] * v, -h + (r || 0), sx, sy, sz), cl ? col(cl) : undefined), mid = (a + b) / 2, w = b - a;
      const g = v => Tracks.groundAt(tr, tr.x[i] + tr.nx[i] * v, tr.y[i] + tr.ny[i] * v) - y0 - 0.4;
      if (foot) {
        P(B, box, 0, H + 0.2, mid, 2.7, 0.4, w + 2.4, '#8d9193'); for (const s of [-1, 1]) { P(B, box, s * 1.32, H + 1.55, mid, 0.07, 0.09, w + 2.4, '#d7d9d6'); P(B, box, s * 1.32, H + 2.75, mid, 0.07, 0.09, w + 2.4, '#d7d9d6'); }
        for (let v = a; v <= b + 0.1; v += w / Math.round(w / 3)) for (const s of [-1, 1]) P(B, box, s * 1.32, H + 1.6, v, 0.09, 2.5, 0.09, '#d7d9d6');
        for (const [v, sg] of [[a, -1], [b, 1]]) { const f = g(v + sg); for (const p of [-1.2, 1.2]) for (const q of [-0.9, 0.9]) P(B, box, p, (H + f) / 2, v + sg * 1 + q, 0.24, H - f, 0.24, '#7a7f82'); for (let k = 0; k < 14; k++) { const t = (k + 0.5) / 14; P(B, box, 0, H + (f - H) * t, v + sg * (2.2 + 8 * t), 2.2, 0.08, 0.62, '#a3a7a8'); } for (const s of [-1, 1]) { const n = 6; for (let k = 0; k < n; k++) { const t = (k + 0.5) / n; P(B, box, s * 1.15, H + (f - H) * t + 0.55, v + sg * (2.2 + 8 * t), 0.06, 1.1, 0.06, '#d7d9d6'); } } P(B, box, 0, (H * 0.5 + f) / 2, v + sg * 6.2, 1.6, H * 0.5 - f, 0.3, '#7a7f82'); }
      } else if (road) {
        const c = '#b3aea3', bar = (u, y, v0, y1, v1, sx, sy, cl) => { const l = Math.hypot(v1 - v0, y1 - y), t = Math.atan2(y1 - y, v1 - v0), m = new THREE.Matrix4().makeRotationX(-t).setPosition(u, (y + y1) / 2, (v0 + v1) / 2).scale(new THREE.Vector3(sx, sy, l)); B.add(box, mat(tr.x[i], y0, tr.y[i], -h, 1, 1, 1).multiply(m), col(cl)); };
        P(B, box, 0, H + 0.55, mid, 9.4, 1.1, w + 1, c); P(B, box, 0, H + 1.13, mid, 7, 0.08, w + 1, '#4a4b4d'); for (const s of [-1, 1]) P(B, box, s * 4.5, H + 1.6, mid, 0.4, 1.0, w + 1, '#d8d5cc');
        for (const [v, sg] of [[a, -1], [b, 1]]) {
          const f = g(v + sg), R = (H + 1.1 - g(v + sg * 70)) / 0.09, e = v + sg * Math.min(110, Math.max(40, R)), ge = g(e); P(B, box, 0, (H + f) / 2, v, 9.4, H - f, 1.2, c);
          bar(0, H + 0.95, v, ge + 0.15, e, 7, 0.4, '#4a4b4d'); for (const s of [-1, 1]) bar(s * 4.1, H + 1.5, v, ge + 0.5, e, 0.4, 1.4, '#d8d5cc');
          // (the walls of the ramp, in steps under it)
          for (let k = 0; k < 10; k++) { const t0 = k / 10, y = H + 0.8 + (ge - H - 0.8) * (t0 + 0.05), vv = v + (e - v) * (t0 + 0.05), gg = g(vv); if (y > gg + 0.1) P(B, box, 0, (y + gg) / 2, vv, 8.4, y - gg, Math.abs(e - v) / 10, c); }
        }
      } else {
        P(B, box, 0, H + 1.3, mid, 1.5, 2.6, w + 1.6, '#1b1d20'); for (const [v, sg] of [[a, -1], [b, 1]]) { const f = g(v + sg * 0.4); P(B, box, 0, (H + 1 + f) / 2, v, 1.5, H + 1 - f, 1.6, '#1b1d20'); }
      }
      // (the banner: the sponsor's print, 6 m a time, readable on both faces)
      const bh = foot || road ? 1.05 : 2.1, yb = foot ? H + 0.95 : road ? H + 0.55 : H + 1.3, n = Math.max(1, Math.floor((foot ? w * 0.7 : w) / (bh * 4))), bw = Math.min((foot ? w * 0.7 : w) / n, bh * 4.4);
      const pl = new THREE.PlaneGeometry(1, 1), uv = pl.attributes.uv; for (let k = 0; k < uv.count; k++) uv.setX(k, uv.getX(k) * 0.98 + 0.01);
      const bt = ads.get(o.ad) || ads.set(o.ad, new Batch(false)).get(o.ad);
      for (let k = 0; k < n; k++) for (const s of [-1, 1]) P(bt, pl, s * (foot ? 1.38 : road ? 4.74 : 0.78), yb, mid + (k - (n - 1) / 2) * bw, bw, bh, 1, null, s * Math.PI / 2);
    }
    add((yield* X.geoOf(B)), X.vcol, { cast: !X.lite, far: 1400 });
    for (const [k, bt] of ads) if (bt.parts.length) add((yield* X.geoOf(bt)), X.ad(k), { cast: false, far: 1400 });
  }

  // The corners' names on boards, as Silverstone and Suzuka hang them: behind the barrier on the outside, 25 m before the
  // turn, facing the cars that come. One texture for the lap's names, one draw, the posts another.
  function* names(tr, W2, add, X) {
    if (!tr.plan || !tr.plan.names || !tr.lap) return;
    const L = tr.lap.corners.filter(c => c.name), { THREE, Batch, mat, col } = X; if (!L.length) return;
    const c = document.createElement('canvas'), rows = Math.ceil(L.length / 2); c.width = 1024; c.height = 96 * rows; const g = c.getContext('2d'), st = tr.plan.names === 1 ? ['#f3f1ea', '#1b2a4a'] : tr.plan.names;
    g.textAlign = 'center'; g.textBaseline = 'middle';
    L.forEach((q, k) => { const x = (k % 2) * 512, y = (k >> 1) * 96; g.fillStyle = st[0]; g.fillRect(x, y, 512, 96); g.fillStyle = st[1]; g.fillRect(x, y + 84, 512, 12); g.font = '700 58px Titillium Web, Segoe UI, sans-serif'; g.fillText(q.name.toUpperCase(), x + 256, y + 45, 480); });
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
    const m = X.std({ map: t, roughness: 0.6, side: THREE.FrontSide }), B = new Batch(false), P = new Batch(true), box = new THREE.BoxGeometry(1, 1, 1);
    L.forEach((q, k) => {
      const os = q.th > 0 ? 0 : 1, sg = os ? 1 : -1; let i = -1;
      for (const back of [25, 45, 10, 65, 0]) { const j = ((Math.round((q.in * tr.L - back) / tr.ds) % tr.N) + tr.N) % tr.N; if (!(sg === tr.pit.side && !isNaN(tr.pit.off[j]))) { i = j; break; } }
      if (i < 0) return;
      const dd = sg * (tr.barr[os][i] + 2.6), x = tr.x[i] + tr.nx[i] * dd, z = tr.y[i] + tr.ny[i] * dd, y = Math.max(tr.z[i] + 1.9, Tracks.groundAt(tr, x, z) + 1.6);
      // (its face to a car 90 m back up the road)
      const j = ((i - Math.round(90 / tr.ds)) % tr.N + tr.N) % tr.N, ry = Math.atan2(tr.x[j] - x, tr.y[j] - z), pg = new THREE.PlaneGeometry(1, 1), uv = pg.attributes.uv;
      for (let e = 0; e < uv.count; e++) { uv.setX(e, ((k % 2) + uv.getX(e)) / 2); uv.setY(e, 1 - ((k >> 1) + 1 - uv.getY(e)) / rows); }
      B.add(pg, mat(x + Math.sin(ry) * 0.09, y + 0.65, z + Math.cos(ry) * 0.09, ry, 6.4, 1.2, 1)); P.add(box, mat(x, y + 0.65, z, ry, 6.5, 1.3, 0.1), col('#8d9193'));
      for (const u of [-2.4, 2.4]) { const px = x + Math.cos(ry) * u, pz = z - Math.sin(ry) * u, gy = Tracks.groundAt(tr, px, pz) - 0.3; P.add(box, mat(px - Math.sin(ry) * 0.1, (y + gy) / 2, pz - Math.cos(ry) * 0.1, ry, 0.12, y - gy, 0.12), col('#8d9193')); }
    });
    add((yield* X.geoOf(B)), m, { cast: false, far: 500 }); add((yield* X.geoOf(P)), X.vcol, { cast: !X.lite, far: 500 });
  }

  // ---- fields ----
  // Farm land round the site, as every aerial picture of a country circuit shows it: the plan's own fields and the
  // patchwork js/circuitkit.js cuts between them (plan.farm), draped on the ground in cells of 22 m at most, the crop's
  // colour in the vertices, rows and the tractor's tramlines every 24 m drawn by the shader (uv in metres along and across
  // the rows). aK: metres to the nearest edge, hedge, road, wood or barrier; past it nothing is drawn, so a field ends on
  // a clean line wherever it meets something. One mesh, one draw.
  const CROP = { straw: ['#a8986e', 0.2], wheat: ['#857a5e', 0.5], barley: ['#706f50', 0.5], green: ['#414f31', 0.35], rape: ['#8a8240', 0.6], plough: ['#544940', 0.12], hay: ['#59603f', 0.12], fallow: ['#5f5b45', 0.15], sand: ['#8f8064', 0.1], vine: ['#4d5a35', 0.9], salt: ['#b9b2a2', 0.08], wadi: ['#a48f78', 0.06], tea: ['#3a4f2a', 0.95], rice: ['#66703f', 0.45], cotton: ['#8f8c78', 0.6], scrub: ['#6b6a4c', 0.2] };
  const segD = (x, y, a, b) => { const ux = b[0] - a[0], uy = b[1] - a[1], t = U.clamp(((x - a[0]) * ux + (y - a[1]) * uy) / (ux * ux + uy * uy || 1), 0, 1); return Math.hypot(a[0] + ux * t - x, a[1] + uy * t - y); };
  const inPoly = (Q, x, y) => { let c = false; for (let i = 0, j = Q.length - 1; i < Q.length; j = i++) if ((Q[i][1] > y) !== (Q[j][1] > y) && x < (Q[j][0] - Q[i][0]) * (y - Q[i][1]) / (Q[j][1] - Q[i][1]) + Q[i][0]) c = !c; return c; };
  // (distance to a polygon: outside +, inside -)
  const polyD = (Q, x, y) => { let d = 1e9; for (let i = 0, j = Q.length - 1; i < Q.length; j = i++) d = Math.min(d, segD(x, y, Q[j], Q[i])); return inPoly(Q, x, y) ? -d : d; };
  const NAT = { sand: 1, salt: 1, wadi: 1, scrub: 1 }; // (nobody's work: no rows, no headland, an edge that frays out; told to the shader by 1e5 on u)
  function* fieldGeo(tr, coarse) {
    const P = tr.plan, own = P.fields || [], farm = P.farm || [], G = coarse ? 32 : 22, pos = [], cl = [], uv = [], ak = [], ix = [];
    // what a field stops at, each with its box (a test only where the box is near)
    const stops = [], box = (pts, r, f) => { let a = 1e9, b = -1e9, c = 1e9, d = -1e9; for (const p of pts) { a = Math.min(a, p[0]); b = Math.max(b, p[0]); c = Math.min(c, p[1]); d = Math.max(d, p[1]); } stops.push({ x0: a - r, x1: b + r, y0: c - r, y1: d + r, f }); }, CAP = 30;
    for (const o of P.roads) for (let k = 0; k + 1 < o.pts.length; k++) { const a = o.pts[k], b = o.pts[k + 1], w = (o.w || 6) / 2 + 3; box([a, b], w + CAP, (x, y) => segD(x, y, a, b) - w); }
    for (const [a, b] of P.runways) box([a, b], 30 + CAP, (x, y) => segD(x, y, a, b) - 30);
    for (const w of P.woods.concat(P.clear, P.water)) box(w.poly, CAP, (x, y) => polyD(w.poly, x, y) - 3); // (clear: no fields; with only: 'fields' trees still grow there)
    for (const l of P.lots) { const c = Math.cos((l.a || 0) * Math.PI / 180), n = Math.sin((l.a || 0) * Math.PI / 180); box([l.xy], Math.hypot(l.w, l.h) / 2 + CAP + 6, (x, y) => { const dx = x - l.xy[0], dy = y - l.xy[1]; return Math.max(Math.abs(dx * c + dy * n) - l.w / 2, Math.abs(-dx * n + dy * c) - l.h / 2) - 6; }); }
    for (const [k, m] of Object.entries(P.marks)) if (m) { const r = k === 'hamlet' ? 105 : 60; box([[m.x, m.y]], r + CAP, (x, y) => Math.hypot(x - m.x, y - m.y) - r); }
    for (const b of P.blocks) { const r = Math.hypot(b.w || 12, b.h || 9) / 2 + 6; box([b.xy], r + CAP, (x, y) => Math.hypot(x - b.xy[0], y - b.xy[1]) - r); }
    for (const f of own) box(f.poly, CAP + 2, Object.assign((x, y) => polyD(f.poly, x, y) - 2, { own: 1 }));
    const SC = new Map(); for (const o of stops) for (let a = Math.floor(o.x0 / 64); a <= Math.floor(o.x1 / 64); a++) for (let b = Math.floor(o.y0 / 64); b <= Math.floor(o.y1 / 64); b++) { const k = a * 65536 + b, l = SC.get(k); if (l) l.push(o); else SC.set(k, [o]); }
    const lap = []; let lx0 = 1e9, lx1 = -1e9, ly0 = 1e9, ly1 = -1e9; for (let i = 0; i < tr.N; i += Math.round(30 / tr.ds)) { lap.push([tr.x[i], tr.y[i]]); lx0 = Math.min(lx0, tr.x[i]); lx1 = Math.max(lx1, tr.x[i]); ly0 = Math.min(ly0, tr.y[i]); ly1 = Math.max(ly1, tr.y[i]); }
    // (the lap every 12 m, listed by squares of 64 m it comes within 130 m of)
    const step = Math.max(1, Math.round(12 / tr.ds)), LC = new Map(); for (let i = 0; i < tr.N; i += step) for (let a = Math.floor((tr.x[i] - 130) / 64); a <= Math.floor((tr.x[i] + 130) / 64); a++) for (let b = Math.floor((tr.y[i] - 130) / 64); b <= Math.floor((tr.y[i] + 130) / 64); b++) { const k = a * 65536 + b, l = LC.get(k); if (l) l.push(i); else LC.set(k, [i]); }
    const clear = (x, y, mine) => {
      let d = CAP; const key = Math.floor(x / 64) * 65536 + Math.floor(y / 64), near = LC.get(key), S = SC.get(key);
      if (near) for (const i of near) { const dx = x - tr.x[i], dy = y - tr.y[i], q = dx * tr.nx[i] + dy * tr.ny[i]; if (Math.abs(dx * tr.tx[i] + dy * tr.ty[i]) < 8 + Math.abs(q) * 0.12) d = Math.min(d, Math.abs(q) - tr.barr[q > 0 ? 1 : 0][i] - 16); }
      if (S) for (const s of S) if (d > -CAP && !(mine && s.f.own) && x > s.x0 && x < s.x1 && y > s.y0 && y < s.y1) d = Math.min(d, s.f(x, y));
      if (!mine && d > 0 && x > lx0 && x < lx1 && y > ly0 && y < ly1 && inPoly(lap, x, y)) d = -CAP;
      return Math.max(-CAP, d);
    };
    let n0 = 0;
    for (const f of own.concat(farm)) {
      const mine = n0++ < own.length, Q = f.poly, [hex, lift] = CROP[f.kind] || CROP.green, C = X0.col(hex), r = U.rng(n0 * 131 + 7), g0 = 0.9 + 0.2 * r();
      // the rows run along the longest side
      let bl = 0, ex = 1, ey = 0; for (let k = 0; k < Q.length; k++) { const a = Q[k], b = Q[(k + 1) % Q.length], l = Math.hypot(b[0] - a[0], b[1] - a[1]); if (l > bl) { bl = l; ex = (b[0] - a[0]) / l; ey = (b[1] - a[1]) / l; } }
      let u0 = 1e9, u1 = -1e9, v0 = 1e9, v1 = -1e9; for (const p of Q) { const u = p[0] * -ey + p[1] * ex, v = p[0] * ex + p[1] * ey; u0 = Math.min(u0, u); u1 = Math.max(u1, u); v0 = Math.min(v0, v); v1 = Math.max(v1, v); }
      const g1 = (u1 - u0) * (v1 - v0) > 14e4 ? G * 1.6 : G, n = Math.max(1, Math.ceil((u1 - u0) / g1)), m = Math.max(1, Math.ceil((v1 - v0) / g1)), du = (u1 - u0) / n, dv = (v1 - v0) / m, at = [], tmp = []; // (the wide fields of the far country in wider cells)
      // (a cell a road runs through is cut up finer, or the road would pass between its corners unseen and lie under the crop)
      const fine = new Set(); for (const o of P.roads) for (const pt of o.pts) { const u = (pt[0] * -ey + pt[1] * ex - u0) / du, v = (pt[0] * ex + pt[1] * ey - v0) / dv; if (u > -1 && v > -1 && u < n + 1 && v < m + 1) for (const a of [-9 / du, 9 / du]) for (const b of [-9 / dv, 9 / dv]) { const p = Math.floor(u + a), q = Math.floor(v + b); if (p >= 0 && q >= 0 && p < n && q < m) fine.add(q * n + p); } }
      const look = (u, v) => { const x = -ey * u + ex * v, y = ex * u + ey * v; let e = -polyD(Q, x, y) - (f.hedge === 0 ? 0.6 : 2.2); if (e > -CAP) e = Math.min(e, clear(x, y, mine)); return [x, y, u - u0, v - v0, Math.max(-CAP, e)]; };
      for (let q = 0; q <= m; q++) for (let p = 0; p <= n; p++) tmp.push(look(u0 + du * p, v0 + dv * q));
      const lay = t => { const y = Tracks.groundAt(tr, t[0], t[1]) + 0.05 + 0.5 * U.clamp(Math.max(lx0 - t[0], t[0] - lx1, ly0 - t[1], t[1] - ly1) / 20 - 22, 0, 1) + lift * U.clamp(t[4] / 5, 0, 1); pos.push(t[0], isFinite(y) ? y : -50, t[1]); cl.push(C.r * g0, C.g * g0, C.b * g0); uv.push(t[2] + (NAT[f.kind] ? 1e5 : 0), t[3]); ak.push(t[4]); return pos.length / 3 - 1; };
      const put = k => (at[k] != null ? at[k] : (at[k] = lay(tmp[k])));
      for (let q = 0; q < m; q++) for (let p = 0; p < n; p++) {
        const a = q * (n + 1) + p, b = a + 1, c = a + n + 1, d = c + 1;
        if (fine.has(q * n + p)) {
          const k = Math.ceil(Math.max(du, dv) / 11), T = [], I = []; for (let y = 0; y <= k; y++) for (let x = 0; x <= k; x++) T.push(look(u0 + du * (p + x / k), v0 + dv * (q + y / k)));
          const get = z => (I[z] != null ? I[z] : (I[z] = lay(T[z])));
          for (let y = 0; y < k; y++) for (let x = 0; x < k; x++) { const e = y * (k + 1) + x, g = e + 1, h = e + k + 1, l = h + 1; if (T[e][4] < 0 && T[g][4] < 0 && T[h][4] < 0 && T[l][4] < 0) continue; ix.push(get(e), get(g), get(h), get(g), get(l), get(h)); }
          continue;
        }
        if (tmp[a][4] < 0 && tmp[b][4] < 0 && tmp[c][4] < 0 && tmp[d][4] < 0) continue; const A = put(a), B = put(b), E = put(c), D = put(d); ix.push(A, B, E, B, D, E);
      }
      if ((n0 & 7) === 0) yield 'fields';
    }
    return { pos, cl, uv, ak, ix };
  }
  let X0 = null;
  function* fields(tr, add, X) {
    if (!tr.plan || !((tr.plan.fields || []).length + (tr.plan.farm || []).length)) return;
    X0 = X; const { THREE } = X, o = yield* fieldGeo(tr, X.lite); if (!o.ix.length) return;
    // (which way round: the triangles must face up)
    { const p = o.pos, [a, b, c] = o.ix, y = (p[c * 3] - p[a * 3]) * (p[b * 3 + 2] - p[a * 3 + 2]) - (p[c * 3 + 2] - p[a * 3 + 2]) * (p[b * 3] - p[a * 3]); if (y < 0) for (let k = 0; k < o.ix.length; k += 3) { const t = o.ix[k]; o.ix[k] = o.ix[k + 1]; o.ix[k + 1] = t; } }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(o.pos, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(o.cl, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(o.uv, 2)); g.setAttribute('aK', new THREE.Float32BufferAttribute(o.ak, 1)); g.setIndex(o.ix); g.computeVertexNormals();
    // (drawn before the ground, which fails the depth test under them: every pixel is shaded once. On the light presets the
    // crop's colour and one noise are all there is)
    const mk = X.lite ? 'fieldL' : 'field'; let m = mats[mk];
    if (!m) {
      m = mats[mk] = X.std({ vertexColors: true, roughness: 1, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2 }); m.userData.wetK = [0.7, 0.9];
      const prev = m.userData.patchExtra || null; m.userData.patchKey = (m.userData.patchKey || '') + '_plan_' + mk;
      m.userData.patchExtra = sh => {
        sh.vertexShader = 'attribute float aK; varying vec3 vSpUv;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n  vSpUv = vec3(uv, aK);');
        if (X.lite) {
          sh.fragmentShader = 'varying vec3 vSpUv;\n' + NOISE + sh.fragmentShader.replace('#include <color_fragment>', `#include <color_fragment>
  { bool nat = vSpUv.x > 5e4; vec2 q = vSpUv.xy - vec2(nat ? 1e5 : 0.0, 0.0); float n1 = spN(q * 0.05 + 3.0); if (vSpUv.z < (nat ? 30.0 * n1 - 6.0 : 0.0)) discard;
    vec3 c = diffuseColor.rgb * (0.82 + 0.4 * n1); if (!nat) c = mix(vec3(0.075, 0.095, 0.04), c, smoothstep(1.5, 3.5, vSpUv.z)); diffuseColor.rgb = c; }`);
          if (prev) prev(sh); return;
        }
        sh.fragmentShader = 'varying vec3 vSpUv;\n' + NOISE + sh.fragmentShader.replace('#include <color_fragment>', `#include <color_fragment>
  { bool nat = vSpUv.x > 5e4; vec2 q = vSpUv.xy - vec2(nat ? 1e5 : 0.0, 0.0); if (vSpUv.z < (nat ? 26.0 * spN(q * 0.028) + 7.0 * spN(q * 0.17) - 6.0 + 3.0 * spN(q * 1.3) : 0.0)) discard; float fw = min(fwidth(q.x), 40.0) + 1e-3, n1 = spN(q * 0.021 + 3.0), n2 = spN(q * vec2(0.5, 0.06)), n3 = spN(q * 2.3);
    float t = abs(fract(q.x / 24.0) - 0.5) * 24.0, tl = 1.0 - smoothstep(0.35, 0.35 + max(0.3, fw), abs(t - 1.0));
    float rows = nat ? 0.0 : 1.0 - smoothstep(0.15, 0.6, fw), rw = 0.5 + 0.5 * sin(q.x * 6.2832 / 0.75);
    if (nat) { tl = 0.0; n2 = spN(q * 0.09); } vec3 c = diffuseColor.rgb * (0.74 + 0.38 * n1 + 0.16 * n2) * (0.9 + 0.2 * n3) * (1.0 - 0.22 * rows * rw);
    c = mix(c, vec3(0.16, 0.13, 0.085), tl * 0.5 / max(1.0, fw));
    // (the headland: rough grass a few metres wide where the plough turns)
    if (!nat) c = mix(vec3(0.075, 0.095, 0.04) * (0.8 + 0.5 * n3), c, smoothstep(1.0 + 2.0 * n3, 3.0 + 2.0 * n3, vSpUv.z));
    diffuseColor.rgb = clamp(c, 0.003, 1.0); }`);
        if (prev) prev(sh);
      };
    }
    add(g, m, { receive: true, order: -1 });
  }

  // ---- still water ----
  // A lake or a pond: one flat sheet at its level; the shore is where the ground comes up through it.
  function* lakes(tr, add, X) {
    const L = ((tr.plan && tr.plan.water) || []).filter(w => w.z != null); if (!L.length) return;
    const { THREE } = X, pos = [], nr = [], ix = [];
    for (const w of L) { const o = pos.length / 3, P = w.poly.map(p => new THREE.Vector2(p[0], p[1])); for (const p of P) { pos.push(p.x, w.z, p.y); nr.push(0, 1, 0); } for (const f of THREE.ShapeUtils.triangulateShape(P, [])) { const [a, b, c] = f, up = (P[b].x - P[a].x) * (P[c].y - P[a].y) - (P[b].y - P[a].y) * (P[c].x - P[a].x) < 0; if (up) ix.push(o + a, o + b, o + c); else ix.push(o + a, o + c, o + b); } yield 'water'; }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nr, 3)); g.setIndex(ix);
    add(g, mats.water || (mats.water = X.std({ color: '#26383c', roughness: 0.12, metalness: 0 })), { receive: true });
  }

  // ---- dry stone walls ----
  // Terraces, field walls, the parapet of an old pass road: runs of rough stone draped on the ground, 0.55 m thick. One draw.
  function* dry(tr, add, X) {
    const L = (tr.plan && tr.plan.dry) || []; if (!L.length) return;
    const { THREE, col } = X, pos = [], cl = [], nr = [], ix = [], C = ['#a3967c', '#94876d', '#b1a58c'].map(c => col(c)), r = U.rng(77);
    for (const w of L) {
      const H = w.h || 1.1, P = w.pts; let gone = 0;
      for (let k = 0; k + 1 < P.length; k++) {
        const a = P[k], b = P[k + 1], l = Math.hypot(b[0] - a[0], b[1] - a[1]), n = Math.max(1, Math.round(l / 5)), tx = (b[0] - a[0]) / l, tz = (b[1] - a[1]) / l, nx = -tz * 0.28, nz = tx * 0.28;
        for (let q = 0; q < n; q++) {
          // (a stretch fallen here and there)
          if (gone > 0) { gone--; continue; } if (r() < 0.02) { gone = 1; continue; }
          const p = [q / n, (q + 1) / n].map(t => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]); if (p.some(o => near(tr, o[0], o[1]))) continue;
          const g = p.map(o => Tracks.groundAt(tr, o[0], o[1]) - 0.25), h = p.map(() => H * (0.86 + 0.28 * r()) + 0.25), c = C[Math.floor(r() * 3)], f = 0.82 + 0.3 * r();
          const quad = (A, B2, C2, D, N) => { const o = pos.length / 3; for (const v of [A, B2, C2, D]) { pos.push(v[0], v[1], v[2]); nr.push(N[0], N[1], N[2]); cl.push(c.r * f, c.g * f, c.b * f); } ix.push(o, o + 1, o + 2, o, o + 2, o + 3); };
          const V = (e, s, up) => [p[e][0] + nx * s, g[e] + (up ? h[e] : 0), p[e][1] + nz * s], U1 = nx / 0.28, W1 = nz / 0.28;
          quad(V(0, 1, 0), V(1, 1, 0), V(1, 1, 1), V(0, 1, 1), [U1, 0, W1]); quad(V(1, -1, 0), V(0, -1, 0), V(0, -1, 1), V(1, -1, 1), [-U1, 0, -W1]); quad(V(0, 1, 1), V(1, 1, 1), V(1, -1, 1), V(0, -1, 1), [0, 1, 0]);
        }
      }
      yield 'walls';
    }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nr, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(cl, 3)); g.setIndex(ix);
    add(g, X.vcol, { cast: !X.lite, far: X.lite ? 350 : 700 });
  }
  // (is this place on the lap, its run-off or a planned road?)
  function near(tr, x, y) {
    let hit = false; tr.hash.near(x, y, 60, i => { if (hit) return; const dx = x - tr.x[i], dy = y - tr.y[i]; if (Math.abs(dx * tr.tx[i] + dy * tr.ty[i]) > 4) return; const d = dx * tr.nx[i] + dy * tr.ny[i]; if (Math.abs(d) < tr.barr[d > 0 ? 1 : 0][i] + 5) hit = true; });
    if (!hit) for (const o of (tr.plan && tr.plan.roads) || []) { for (let k = 0; k + 1 < o.pts.length && !hit; k++) { const a = o.pts[k], b = o.pts[k + 1], ux = b[0] - a[0], uy = b[1] - a[1], t = U.clamp(((x - a[0]) * ux + (y - a[1]) * uy) / (ux * ux + uy * uy || 1), 0, 1); if (Math.hypot(a[0] + ux * t - x, a[1] + uy * t - y) < (o.w || 6) / 2 + 1.5) hit = true; } }
    return hit;
  }

  // Is a place on farm land, a car park, a village or a road of the plan? (for js/render3d.js's distant woods)
  function open(tr) {
    const P = tr.plan, polys = P.fields.concat(P.clear, P.farm, P.water).map(f => { const X = f.poly.map(p => p[0]), Y = f.poly.map(p => p[1]); return { p: f.poly, x0: Math.min(...X) - 12, x1: Math.max(...X) + 12, y0: Math.min(...Y) - 12, y1: Math.max(...Y) + 12 }; }), cells = new Set();
    for (const o of P.roads) for (let k = 0; k + 1 < o.pts.length; k++) { const a = o.pts[k], b = o.pts[k + 1], n = Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 10); for (let q = 0; q <= n; q++) { const x = a[0] + (b[0] - a[0]) * q / n, y = a[1] + (b[1] - a[1]) * q / n; for (const u of [-14, 0, 14]) for (const v of [-14, 0, 14]) cells.add(Math.floor((x + u) / 10) * 65536 + Math.floor((y + v) / 10)); } }
    const near = Object.entries(P.marks).filter(m => m[1]).map(m => [m[1].x, m[1].y, m[0] === 'hamlet' ? 150 : 70]).concat(P.lots.map(l => [l.xy[0], l.xy[1], Math.hypot(l.w, l.h) / 2 + 10]));
    const inside = (Q, x, y) => { let c = false; for (let i = 0, j = Q.length - 1; i < Q.length; j = i++) if ((Q[i][1] > y) !== (Q[j][1] > y) && x < (Q[j][0] - Q[i][0]) * (y - Q[i][1]) / (Q[j][1] - Q[i][1]) + Q[i][0]) c = !c; return c; };
    return (x, y) => { if (cells.has(Math.floor(x / 10) * 65536 + Math.floor(y / 10))) return true; for (const n of near) { const dx = x - n[0], dy = y - n[1], q = Math.atan2(dy, dx); if (Math.hypot(dx, dy) < n[2] * (1 + 0.28 * Math.sin(3 * q + n[0]) + 0.17 * Math.sin(5 * q + n[1]) + 0.1 * Math.sin(11 * q))) return true; } for (const f of polys) if (x > f.x0 && x < f.x1 && y > f.y0 && y < f.y1 && inside(f.p, x, y)) return true; return false; };
  }

  // ---- the paddock's yard ----
  // The paved ground behind the team units (tr.plan.yard, js/circuitkit.js yardOf), draped, one draw.
  function* yard(tr, add, X) {
    const Y = tr.plan && tr.plan.yard; if (!Y || !X.pave) return;
    const { THREE } = X, L = tr.L, sd = tr.pit.side, nu = Math.ceil((Y.s1 - Y.s0) / 12), nv = Math.ceil((Y.d1 - Y.d0) / 8), pos = [], uv = [], ix = [];
    for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) { const s = Y.s0 + (Y.s1 - Y.s0) * i / nu, d = Y.d0 + (Y.d1 - Y.d0) * j / nv, p = Tracks.pointAt(tr, ((s % L) + L) % L, sd * d); pos.push(p[0], Tracks.groundAt(tr, p[0], p[1]) + 0.045, p[1]); uv.push(p[0] / 9, p[1] / 9); }
    for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) { const a = j * (nu + 1) + i, b = a + 1, c = a + nu + 1, e = c + 1; if (sd > 0) ix.push(a, b, c, b, e, c); else ix.push(a, c, b, b, c, e); }
    const up = (pos[ix[2] * 3] - pos[ix[0] * 3]) * (pos[ix[1] * 3 + 2] - pos[ix[0] * 3 + 2]) - (pos[ix[2] * 3 + 2] - pos[ix[0] * 3 + 2]) * (pos[ix[1] * 3] - pos[ix[0] * 3]); if (up < 0) for (let k = 0; k < ix.length; k += 3) { const t = ix[k]; ix[k] = ix[k + 1]; ix[k + 1] = t; }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(ix); g.computeVertexNormals();
    let m = mats.yard; if (!m || m.userData.of !== X.pave) { m = mats.yard = X.pave.clone(); m.userData = Object.assign({}, X.pave.userData, { of: X.pave }); m.polygonOffset = true; m.polygonOffsetFactor = -1; m.polygonOffsetUnits = -1; }
    add(g, m, { receive: true, far: 1200 }); yield 'yard';
  }

  // ---- buildings ----
  function* houses(tr, W2, add, X) {
    const { THREE, Batch, mat, col } = X, cells = new Map(), box = new THREE.BoxGeometry(1, 1, 1); let B, GL;
    // a gable: ridge along x, one unit wide, deep and high, its foot at 0
    const gab = new THREE.BufferGeometry(), a = [-0.5, 0, 0.5], b = [0.5, 0, 0.5], c = [0.5, 0, -0.5], d = [-0.5, 0, -0.5], e = [-0.5, 1, 0], f = [0.5, 1, 0];
    gab.setAttribute('position', new THREE.Float32BufferAttribute([].concat(a, b, f, a, f, e, c, d, e, c, e, f, d, a, e, b, c, f), 3)); gab.computeVertexNormals(); gab.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(36), 2));
    const pick = (r, l) => l[Math.floor(r() * l.length)];
    for (const it of W2.decor) {
      if (it.type !== 'house' || (it.kit && X.kit && X.kit(it.kit))) continue;
      // (in blocks of 500 m: only those in sight and near enough are drawn)
      { const k = Math.floor(it.x / 500) + ',' + Math.floor(it.y / 500), c = cells.get(k) || [new Batch(true), new Batch(true)]; cells.set(k, c); B = c[0]; GL = c[1]; }
      if (THING[it.kind]) { thing(tr, it, B, GL, X, box, gab); continue; }
      const r = U.rng(it.seed * 7 + 3), ca = Math.cos(it.a), sa = Math.sin(it.a), ry = -it.a, W = (u, v) => [it.x + u * ca - v * sa, it.y + u * sa + v * ca];
      let lo = Infinity, hi = -Infinity; for (const u of [-1, 0, 1]) for (const v of [-1, 0, 1]) { const g = Tracks.groundAt(tr, ...W(u * it.w / 2, v * it.h / 2)); lo = Math.min(lo, g); hi = Math.max(hi, g); }
      const y0 = hi - 0.05, H = it.hgt, P = (bt, geo, u, y, v, sx, sy, sz, cl, rot) => { const [x, z] = W(u, v); bt.add(geo, mat(x, y0 + y, z, ry + (rot || 0), sx, sy, sz), col(cl)); };
      const foot = hi - lo + 0.6, C = X.pal; let wall = it.kind === 'barn' ? pick(r, ['#6d6f62', '#77806f', '#8a7f6c', '#5f6a5c']) : it.kind === 'office' ? pick(r, ['#d8d6cf', '#c9ccce', '#b9aa93']) : it.kind === 'shed' ? '#d6d4cb' : pick(r, C.wall);
      const old12 = tr.s12 && it.kind === 'house'; // (layout 12: a whole village of them side by side, so no two alike and none as bright)
      if (old12) wall = drawn(wall, [0xc4beb2, 0xb3aca0, 0xd2cec4][Math.floor(r() * 3)], 0.5 + 0.3 * r());
      const roof = old12 ? drawn(weathered(pick(r, C.roof)), [0x4c4844, 0x5d5148, 0x45484a][Math.floor(r() * 3)], 0.25 + 0.5 * r()) : it.kind === 'barn' ? pick(r, ['#8b8d8a', '#74593f', '#7b8078']) : it.kind === 'office' ? '#7c7f82' : weathered(pick(r, C.roof));
      P(B, box, 0, (H - foot) / 2, 0, it.w, H + foot, it.h, wall);
      const glass = '#2b343b', trim = '#ece9e1';
      if (it.kind === 'office') {
        P(B, box, 0, H + 0.2, 0, it.w + 0.5, 0.4, it.h + 0.5, roof); P(B, box, it.w * 0.2, H + 0.9, 0, 3, 1.1, 2.2, '#a9adb0');
        for (let y = 1.7; y < H - 0.8; y += 3.3) for (const s of [-1, 1]) for (let u = -it.w / 2 + 2; u < it.w / 2 - 1.2; u += 3) { P(GL, box, u, y, s * (it.h / 2 + 0.02), 2.2, 1.3, 0.1, glass); P(B, box, u, y - 0.72, s * (it.h / 2 + 0.05), 2.4, 0.1, 0.16, trim); }
        P(B, box, 0, 2.7, it.h / 2 + 0.9, 4.4, 0.18, 1.8, '#5b6066');
      } else if (it.kind === 'barn') {
        P(B, gab, 0, H, 0, it.w + 0.5, it.h * 0.24, it.h + 0.7, roof);
        for (const s of [-1, 1]) P(B, box, s * (it.w / 2 + 0.03), H * 0.42, 0, 0.12, H * 0.84, it.h * 0.42, '#3f423b');
        for (let u = -it.w / 2 + 3; u < it.w / 2 - 1; u += 5) for (const s of [-1, 1]) P(B, box, u, (H - foot) / 2, s * (it.h / 2 + 0.05), 0.28, H + foot, 0.16, '#585b52');
      } else if (it.kind === 'shed') {
        P(B, box, 0, H + 0.1, 0, it.w + 0.7, 0.2, it.h + 0.7, '#4d5358'); for (const s of [-1, 1]) P(GL, box, 0, 1.75, s * (it.h / 2 + 0.02), it.w * 0.7, 1.1, 0.1, glass);
      } else {
        // a house: gabled, some with a wing across the back, a chimney at an end wall, sash windows on every floor
        const hr = it.h * (0.36 + 0.1 * r()), fl = Math.max(1, Math.round(H / 2.8)), fh = H / fl;
        P(B, gab, 0, H, 0, it.w + 0.6, hr, it.h + 0.8, roof);
        P(B, box, (r() < 0.5 ? -1 : 1) * (it.w / 2 - 0.5), H + hr * 0.75, 0, 0.9, hr * 0.9 + 1.2, 0.7, '#8d6a55');
        if (r() < 0.45) { const sd = r() < 0.5 ? -1 : 1, w2 = it.w * 0.42, u = sd * (it.w / 2 - w2 / 2); P(B, box, u, (H * 0.92 - foot) / 2, -it.h / 2 - 1.8, w2, H * 0.92 + foot, 3.8, wall); P(B, gab, u, H * 0.92, -it.h / 2 - 1.6, 4.6, hr * 0.8, w2 + 0.6, roof, Math.PI / 2); }
        const nW = Math.max(2, Math.floor(it.w / 3.1));
        for (let q = 0; q < fl; q++) for (let k = 0; k < nW; k++) for (const s of [-1, 1]) {
          const u = ((k + 0.5) / nW - 0.5) * it.w, y = q * fh + fh * 0.56;
          if (q === 0 && s > 0 && k === (nW >> 1)) { P(B, box, u, 1.05, s * (it.h / 2 + 0.03), 1.0, 2.1, 0.1, pick(r, ['#2c4a3a', '#5a2a26', '#2f3d57', '#6b5138'])); continue; }
          P(B, box, u, y, s * (it.h / 2 + 0.02), 1.2, 1.4, 0.08, trim); P(GL, box, u, y, s * (it.h / 2 + 0.05), 1.0, 1.2, 0.08, glass);
        }
        for (const s of [-1, 1]) P(GL, box, s * (it.w / 2 + 0.03), H * 0.7, 0, 0.08, 1.2, 0.9, glass);
      }
    }
    for (const [b2, g2] of cells.values()) { if (b2.parts.length) add((yield* X.geoOf(b2)), X.vcol, { cast: !X.lite, far: X.lite ? 650 : 1400 }); if (g2.parts.length) add((yield* X.geoOf(g2)), X.glass, { cast: false, far: X.lite ? 200 : 420 }); }
    if (!tr.s12) yield* yard(tr, add, X); yield* spans(tr, add, X); yield* names(tr, W2, add, X); yield* fields(tr, add, X); yield* lakes(tr, add, X); yield* dry(tr, add, X);
  }
  F1.R3Site = { THING, road, roadMat, houses, open, fieldGeo: (tr, c, X) => { X0 = X; return fieldGeo(tr, c); } };
})(typeof window !== 'undefined' ? window : globalThis);
