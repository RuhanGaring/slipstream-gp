// Forests on the hills and mountains round a circuit (2026-12-18, owner: "a lightweight bulk tree renderer
// for mountains filled with trees"): tens of thousands to a few hundred thousand trees, each one camera-facing
// card showing the EZ-Tree impostor pictures (js/r3-eztree.js impBuild), lit by the same leaf light as every
// other tree (the impostor material's own patch, the same uniforms), so a slope's trees look like the ones by
// the track.
//   F1.R3Forest.build(root, tr, opts) -> { group, count, ms, ringed } (or null when the EZ trees are not loaded)
//   opts.height(x, z)   the ground's height (world y) at game x, z (z = the track plane's y)
//   opts.density(x, z, dt)  0..1 (dt: the track distance below), the share of the full stand that grows there: 0 keeps clear (road, run-off,
//                       buildings, water, rock, above the tree line, the near forests already modelled)
//   opts.extent         { cx, cz, r, r0 }: trees within r (and beyond r0, default 0) of cx, cz
//   (when the circuit has its real land, tr.dem { H, density, extent }, any of these three left out come from it)
//   optional: renderer (for the impostor pictures if not yet baked), kind ('fir' | 'broad' | 'mixed', default
//   the circuit's), mix (the other kind's share where mixed, 0.35), seed, spacing (m between trees in a full
//   stand, 9), d0 (m from the track within which every tree is kept; past it a share (d0 / d)^2, the kept
//   cards grown a little, so the canopy holds while the count stays bounded; 600), size ([h0, h1] tree heights),
//   trackDist(x, z) (m from where cameras go; default from tr's centreline), shade(x, z) (0..1, the terrain's own
//   shade on the trees from the sun, as the caller's ground has it), or else sunDir (a THREE.Vector3: each tree
//   then checks the ground toward the sun once, so trees on a slope in the ridge's shade stay dark), max (cap,
//   400000), chunk (m, 1500), air ({ d, h, base, tint }: the caller's aerial perspective on far ground, matched).
// Trees within the mid ring's reach of the track (E.R2) are also handed to the EZ rings (E.addTree), which draw
// the full and mid models near the camera; their cards give way inside R2 by the same dissolve as the far tiles.
// Stored as 16 bytes a tree (x, y, z floats and four bytes: variant | ringed | terrain shade, height, rank,
// heading) in one instanced quad per chunk, the chunks drawn nearest first (three sorts opaque meshes so) and the
// trees in a chunk nearest the track first. The preset's share (setQuality) thins by rank, a progressive blue
// noise order, so a thinned forest stays even; far out the trees dissolve by rank into the painted forest under them.
(function (G) {
  'use strict';
  const F1 = G.F1, THREE = G.THREE;
  const R = { U: { uFoK: { value: new THREE.Vector4(1, 4200, 6500, 1.25) }, uFoV: { value: Array.from({ length: 16 }, () => new THREE.Vector4()) },
    uFoAir: { value: new THREE.Vector4(7800, 600, 0, 0) }, uFoTint: { value: new THREE.Color(0.6, 0.74, 1) } } };
  // (uFoAir: the caller's own aerial perspective (opts.air), so the trees on a range fade as the range under them
  // does: x its distance scale, y the height over which it thins, z the base height, w on; uFoTint its far blue)
  // (uFoK: x the preset's share of the trees, y/z the far dissolve's start and end (m), w the kept cards' growth
  // far out when thinned)
  const SHARE = { ultra: 1, high: 1, medium: 0.7, low: 0.45, potato: 0.15, rock: 0 };
  R.SHARE = SHARE;
  let mat = null;
  const VPARS = 'attribute vec3 aFP; attribute vec4 aFQ; uniform vec4 uFoV[16]; uniform vec4 uFoK; varying vec3 vFoC; varying float vFoSh;\n';
  const VERT = [
    'vec3 transformed = vec3(0.0);',
    '{',
    // (the first byte: the variant (4 bits, up to 16: the tree set has 10 since 2026-12-18), in the ring or not, the ridge's shade (3 bits))
    '  float b0 = aFQ.x, vi = mod(b0, 16.0), rg = mod(floor(b0 / 16.0), 2.0);',
    '  vFoSh = mix(0.2, 1.0, floor(b0 / 32.0) / 7.0);',
    '  float H = 4.0 + aFQ.y * 0.2, q = (aFQ.z + 0.5) / 256.0, yw = aFQ.w * 0.024543693;',
    // (the tint and the crown's width from the rank and heading bytes: the same numbers the rings' copies get, js below)
    '  float r1 = fract(aFQ.w * 0.381966 + aFQ.z * 0.0517), r2 = fract(aFQ.z * 0.618034 + aFQ.w * 0.2113), wk = 0.9 + 0.25 * fract(aFQ.w * 0.618034 + aFQ.z * 0.137);',
    '  { float l = 0.82 + r1 * 0.3, w = (r2 - 0.5) * 0.14; vFoC = vec3(l * (1.0 + w), l, l * (1.0 - w * 1.2)); }',
    '  vec4 Vt = uFoV[int(vi)];',
    '  vec3 C = aFP + vec3(0.0, 0.5 * H - 0.15, 0.0), Vd = cameraPosition - C;',
    '  float d = length(Vd.xz);',
    // (kept while its rank is under the share, which falls to nothing over the far dissolve; the last kept ones dissolve)
    '  float keep = uFoK.x * (1.0 - smoothstep(uFoK.y, uFoK.z, d)) - q;',
    '  float inr = rg > 0.5 ? smoothstep(uEzR.z - uEzR.w, uEzR.z, d) : 1.0;',
    '  vEzS = vec2(1.0, inr * smoothstep(0.0, 0.04, keep));',
    '  if (keep > 0.0 && inr > 0.0) {',
    '    float gw = mix(1.0, uFoK.w, smoothstep(uEzR.z, uEzR.z * 4.0, d));',
    '    vec3 V = normalize(Vd), Rt = normalize(cross(vec3(0.0, 1.0, 0.0), V)), Up = cross(V, Rt);',
    '    transformed = C + vec3(0.0, 0.5 * H * (gw - 1.0), 0.0) + Rt * position.x * Vt.y * H * wk * gw + Up * position.y * Vt.z * H * gw;',
    '    float cs = cos(yw), sn = sin(yw);',
    '    vImpX = vec3(cs, 0.0, -sn); vImpY = vec3(0.0, 1.0, 0.0); vImpZ = vec3(sn, 0.0, cs);',
    '    float az = atan(dot(V, vImpZ), dot(V, vImpX)), el = asin(clamp(V.y, -1.0, 1.0));',
    '    float fa = fract(az / 6.2831853) * uImpG.x, i0 = floor(fa);',
    '    vImpF = vec4(i0, mod(i0 + 1.0, uImpG.x), smoothstep(0.3, 0.7, fa - i0), clamp(el / uImpG.z, 0.0, 1.0));',
    '    vImpUv = position.xy * 0.5 + 0.5; vImpRow = Vt.x;',
    '  }',
    '}'].join('\n');
  function material() {
    if (mat) return mat;
    const E = F1.R3EzTree, base = E.material('imp').userData.patchExtra;
    mat = new THREE.MeshLambertMaterial({ alphaTest: 0.5 });
    mat.userData.patchKey = 'forest';
    mat.userData.patchExtra = sh => {
      Object.assign(sh.uniforms, R.U);
      // (our own card in place of the impostor tiles' one: the begin_vertex hook is taken first, so the
      // impostor patch's own (instanced) one finds nothing to replace)
      sh.vertexShader = VPARS + sh.vertexShader.replace('#include <begin_vertex>', VERT);
      base(sh);
      sh.fragmentShader = 'varying vec3 vFoC; varying float vFoSh; uniform vec4 uFoAir; uniform vec3 uFoTint;\n' + sh.fragmentShader
        .replace('vec3 irr = directLight.color * self;', 'vec3 irr = directLight.color * self * vFoSh;')
        // (the range's air, as js/render3d.js backdropFor: blue scattered first, thinner higher up; in the scene fog's
        // own block (js/r3-shaders.js FOG_FRAG, put in before this patch runs), just before it)
        .replace('  vec3 fRay = vFogWorld - cameraPosition;', '  if (uFoAir.w > 0.0) { float fd = length(vFogWorld - cameraPosition), hk = pow(fd / uFoAir.x, 1.45) * mix(1.1, 0.7, clamp((vFogWorld.y - uFoAir.z) / uFoAir.y, 0.0, 1.0)); vec3 fT = exp(-hk * vec3(0.62, 0.86, 1.34));\n    gl_FragColor.rgb = gl_FragColor.rgb * fT + uFogCol * mix(vec3(1.0), uFoTint, smoothstep(2000.0, 8000.0, fd)) * (1.0 - fT); }\n  vec3 fRay = vFogWorld - cameraPosition;')
        // (and its fog: half as thick over the high ground, as the range's own (backdropFor fHi); without it a tree on a
        // slope two kilometres off stood pale against the slope behind it. The woods' own extra fade (uEzFog) is left out
        // when the air is matched: it was a second haze over the first)
        .replace('float fAmt = 1.0 - exp(-uFogDensity * exp(-uFogFalloff * cameraPosition.y) * r3FogD(fDist) * fLine);', 'float fAmt = 1.0 - exp(-uFogDensity * exp(-uFogFalloff * cameraPosition.y) * r3FogD(fDist) * fLine * mix(1.0, mix(1.0, 0.5, smoothstep(20.0, 260.0, vFogWorld.y - uFoAir.z)), uFoAir.w));')
        .replace('* uEzFog.y *', '* uEzFog.y * (1.0 - uFoAir.w) *')
        .replace('#include <color_fragment>', '#include <color_fragment>\n  diffuseColor.rgb *= vFoC;');
    };
    if (F1.R3S && F1.R3S.patch) F1.R3S.patch(mat);
    return mat;
  }
  // (the same tint and width as the shader works out, for a tree handed to the rings)
  const fr = v => v - Math.floor(v);
  const tintOf = (bq, by, c) => { const r1 = fr(by * 0.381966 + bq * 0.0517), r2 = fr(bq * 0.618034 + by * 0.2113), l = 0.82 + r1 * 0.3, w = (r2 - 0.5) * 0.14; return c.setRGB(l * (1 + w), l, l * (1 - w * 1.2)); };
  const wkOf = (bq, by) => 0.9 + 0.25 * fr(by * 0.618034 + bq * 0.137);

  // a tile of N points in a T x T square (toroidal), each the best of many candidates (Mitchell): any first n
  // of them are spread evenly, which is what lets the distance and the presets thin by rank
  function blueTile(N, seed) {
    const rnd = rng(seed), P = [];
    for (let i = 0; i < N; i++) {
      let best = null, bd = -1;
      for (let c = 0; c < 6 + i * 2; c++) {
        const x = rnd(), z = rnd(); let m = 9;
        for (const p of P) { let dx = Math.abs(p[0] - x), dz = Math.abs(p[1] - z); dx = Math.min(dx, 1 - dx); dz = Math.min(dz, 1 - dz); m = Math.min(m, dx * dx + dz * dz); }
        if (m > bd) { bd = m; best = [x, z]; }
      }
      P.push(best);
    }
    return P;
  }
  function rng(s) { let a = s >>> 0 || 1; return () => { a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
  const hash2 = (x, z, s) => { let h = (Math.imul(Math.floor(x * 7.31) | 0, 374761393) + Math.imul(Math.floor(z * 7.31) | 0, 668265263) + Math.imul(s, 982451653)) | 0; h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
  // value noise for the conifer and broadleaf stands of a mixed forest
  const vnoise = (x, z, s) => { const ix = Math.floor(x), iz = Math.floor(z), fx = x - ix, fz = z - iz, u = fx * fx * (3 - 2 * fx), v = fz * fz * (3 - 2 * fz);
    const h = (a, b) => hash2(a / 7.31 + 0.01, b / 7.31 + 0.01, s), A = h(ix, iz), B = h(ix + 1, iz), Cc = h(ix, iz + 1), D = h(ix + 1, iz + 1);
    return A + (B - A) * u + (Cc - A) * v + (A - B - Cc + D) * u * v; };

  // the distance to the track's centreline on a coarse grid (a chamfer transform), less its half width
  function trackGrid(tr, x0, z0, W, Hh, cell) {
    const D = new Float32Array(W * Hh).fill(1e9);
    for (let j = 0; j < tr.N; j++) {
      const gx = Math.floor((tr.x[j] - x0) / cell), gz = Math.floor((tr.y[j] - z0) / cell);
      if (gx < 0 || gz < 0 || gx >= W || gz >= Hh) continue;
      const c = gz * W + gx, d = Math.hypot((gx + 0.5) * cell + x0 - tr.x[j], (gz + 0.5) * cell + z0 - tr.y[j]) - (tr.hwA ? tr.hwA[j] : 7);
      if (d < D[c]) D[c] = Math.max(0, d);
    }
    const a = cell, b = cell * Math.SQRT2;
    for (let z = 0; z < Hh; z++) for (let x = 0; x < W; x++) { const c = z * W + x; let v = D[c];
      if (x > 0) v = Math.min(v, D[c - 1] + a); if (z > 0) { v = Math.min(v, D[c - W] + a); if (x > 0) v = Math.min(v, D[c - W - 1] + b); if (x < W - 1) v = Math.min(v, D[c - W + 1] + b); } D[c] = v; }
    for (let z = Hh - 1; z >= 0; z--) for (let x = W - 1; x >= 0; x--) { const c = z * W + x; let v = D[c];
      if (x < W - 1) v = Math.min(v, D[c + 1] + a); if (z < Hh - 1) { v = Math.min(v, D[c + W] + a); if (x < W - 1) v = Math.min(v, D[c + W + 1] + b); if (x > 0) v = Math.min(v, D[c + W - 1] + b); } D[c] = v; }
    return (x, z) => { const fx = (x - x0) / cell - 0.5, fz = (z - z0) / cell - 0.5, i = Math.max(0, Math.min(W - 2, Math.floor(fx))), k = Math.max(0, Math.min(Hh - 2, Math.floor(fz))), u = Math.min(1, Math.max(0, fx - i)), v = Math.min(1, Math.max(0, fz - k));
      const c = k * W + i; return (D[c] * (1 - u) + D[c + 1] * u) * (1 - v) + (D[c + W] * (1 - u) + D[c + W + 1] * u) * v; };
  }

  R.buildG = function* (root, tr, o) {
    const E = F1.R3EzTree;
    // (a circuit with its real land, tr.dem { H, density, extent: x0 z0 x1 z1 }: what the caller leaves out comes from it)
    const D = tr && tr.dem;
    if (D && o) {
      o = Object.assign({}, o);
      if (!o.height && D.H) o.height = (x, z) => D.H(x, z);
      if (!o.density && D.density) o.density = (x, z) => D.density(x, z);
      if (!o.extent && D.extent) { const e = D.extent; o.extent = { cx: (e.x0 + e.x1) / 2, cz: (e.z0 + e.z1) / 2, r: Math.min(7000, Math.max(e.x1 - e.x0, e.z1 - e.z0) / 2) }; }
    }
    if (!E || !E.ok || !o || !o.height || !o.density || !o.extent) return null;
    const t0 = performance.now();
    const all = E.variants('broad').concat(E.variants('fir')), nB = E.variants('broad').length;
    for (const v of all) if (!E.impOf(v, o.renderer || E._r)) return null;
    if (all.length > 16) return null;
    all.forEach((v, i) => R.U.uFoV.value[i].set(v.imp.row, v.imp.hw, v.imp.hh, 0));
    const fir0 = F1.Tracks && F1.Tracks.treesOf ? F1.Tracks.treesOf(tr) === 'fir' : false;
    const kind = o.kind || (fir0 ? 'fir' : 'broad'), mixK = o.mix == null ? 0.35 : o.mix, seed = (o.seed | 0) || 7;
    const spacing = o.spacing || 9, d0 = o.d0 || 600, MAX = o.max || 400000;
    const sizeF = o.size || (kind === 'broad' ? [11, 21] : [12, 25]), sizeB = o.size || [11, 21];
    const { cx, cz, r: rOut } = o.extent, r0 = o.extent.r0 || 0;
    // the rings this circuit has (one kind of tree): trees near the track go to them as well
    const S = root.userData.ezRings || null, ringFir = S && S.near.length && E.variants('fir').some(v => v.full === S.near[0].geometry);
    const R2 = E.R2 + 40;
    // the track distance, from the caller or from the centreline
    let tdist = o.trackDist;
    if (!tdist) { const cell = 40, x0 = cx - rOut - cell, z0 = cz - rOut - cell, W = Math.ceil((2 * rOut) / cell) + 3; tdist = trackGrid(tr, x0, z0, W, W, cell); }
    yield 'forest grid';
    // a blue noise tile of 64 trees, T metres square
    const NT = 64, T = spacing * 8, tile = R.tile || (R.tile = blueTile(NT, 911));
    const P = new Float32Array(Math.min(MAX, 65536) * 3), Q = new Uint8Array(Math.min(MAX, 65536) * 4), DT = new Float32Array(Math.min(MAX, 65536));
    let cap = P.length / 3, n = 0, ringed = 0, dens = 0;
    const grow = (nn) => { const p2 = new Float32Array(nn * 3), q2 = new Uint8Array(nn * 4), d2 = new Float32Array(nn); p2.set(P2); q2.set(Q2); d2.set(DT2); P2 = p2; Q2 = q2; DT2 = d2; cap = nn; };
    let P2 = P, Q2 = Q, DT2 = DT;
    const sd = o.sunDir ? o.sunDir.clone().normalize() : null, sh = sd ? Math.hypot(sd.x, sd.z) || 1 : 1;
    const tmp = new THREE.Object3D(), col = new THREE.Color();
    const ix0 = Math.floor((cx - rOut) / T), ix1 = Math.floor((cx + rOut) / T), iz0 = Math.floor((cz - rOut) / T), iz1 = Math.floor((cz + rOut) / T);
    for (let iz = iz0; iz <= iz1 && n < MAX; iz++) {
      yield 'forest rows';
      for (let ix = ix0; ix <= ix1 && n < MAX; ix++) {
        const ox = ix * T, oz = iz * T, mx = ox + T / 2 - cx, mz = oz + T / 2 - cz, rc = Math.sqrt(mx * mx + mz * mz);
        if (rc - T > rOut || rc + T < r0) continue;
        const dc = tdist(ox + T / 2, oz + T / 2), sq = d0 / Math.max(1, dc - T), sc = Math.min(1, sq * sq), nMax = Math.min(NT, Math.ceil(NT * sc) + 1);
        for (let i = 0; i < nMax; i++) {
          const jx = (hash2(ox + i, oz, seed) - 0.5) * spacing * 0.5, jz = (hash2(ox, oz + i, seed + 1) - 0.5) * spacing * 0.5;
          const x = ox + tile[i][0] * T + jx, z = oz + tile[i][1] * T + jz, ex = x - cx, ez = z - cz, rr = Math.sqrt(ex * ex + ez * ez);
          if (rr > rOut || rr < r0) continue;
          const dt = tdist(x, z), sr = d0 / Math.max(1, dt), s = Math.min(1, sr * sr), rank = (i + 0.5) / NT;
          if (rank >= s) continue;
          dens++;
          const dv = o.density(x, z, dt);
          if (!(dv > 0) || hash2(x, z, seed + 2) >= dv) continue;
          const y = o.height(x, z);
          if (!(y === y)) continue;
          // the kind: one, or stands of each in a mixed forest
          let fir = kind === 'fir' ? true : kind === 'broad' ? false : vnoise(x / 260, z / 260, seed + 3) > 1 - (fir0 ? 1 - mixK : mixK);
          const ring = !!S && dt < R2;
          if (ring) fir = !!ringFir;
          const list = fir ? E.variants('fir') : E.variants('broad'), vl = Math.floor(hash2(x, z, seed + 4) * list.length) % list.length, vi = (fir ? nB : 0) + vl;
          const sz = fir ? sizeF : sizeB, g = Math.min(2, Math.pow(s, -0.25));
          const H = (sz[0] + (sz[1] - sz[0]) * hash2(z, x, seed + 5)) * g;
          // the ground toward the sun: the ridge's shade on the trees, as the backdrop's own (render3d backdropFor)
          let vis = o.shade ? o.shade(x, z) : 1;
          if (!o.shade && sd && sd.y < 0.995) for (let k = 0, dd = 60; k < 10 && vis > 0; k++, dd *= 1.45) {
            const hy = o.height(x + sd.x / sh * dd, z + sd.z / sh * dd); if (!(hy === hy)) break;
            vis = Math.min(vis, Math.max(0, Math.min(1, 0.5 + (y + H * 0.5 + sd.y / sh * dd - hy) / (dd * 0.14))));
          }
          if (n >= cap) grow(Math.min(MAX, cap * 2));
          const bq = Math.min(255, Math.floor(rank / s * 256)), by = Math.floor(hash2(x, z, seed + 6) * 256) & 255;
          P2[n * 3] = x; P2[n * 3 + 1] = y; P2[n * 3 + 2] = z; DT2[n] = dt;
          Q2[n * 4] = vi | (ring ? 16 : 0) | (Math.round(vis * 7) << 5); Q2[n * 4 + 1] = Math.max(0, Math.min(255, Math.round((H - 4) / 0.2))); Q2[n * 4 + 2] = bq; Q2[n * 4 + 3] = by;
          if (ring) {
            const Hq = 4 + Q2[n * 4 + 1] * 0.2, wk = wkOf(bq, by);
            tmp.position.set(x, y - 0.15, z); tmp.rotation.set(0, by * 0.024543693, 0); tmp.scale.set(Hq * wk, Hq, Hq * wk); tmp.updateMatrix();
            E.addTree(S, vl, x, z, tmp.matrix, tintOf(bq, by, col), bq, 256, false);
            ringed++;
          }
          n++;
        }
      }
    }
    const tPlace = Math.round(performance.now() - t0);
    // chunks: one draw each, the trees in each nearest the track first
    const CS = o.chunk || 1500, chunks = new Map();
    for (let k = 0; k < n; k++) { const key = Math.floor(P2[k * 3] / CS) + ',' + Math.floor(P2[k * 3 + 2] / CS); let l = chunks.get(key); if (!l) chunks.set(key, l = []); l.push(k); }
    yield 'forest chunks';
    const group = new THREE.Group(); group.name = 'forest'; group.userData.forest = true;
    const m = material(), quad = new THREE.BufferGeometry();
    quad.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3));
    quad.setAttribute('normal', new THREE.Float32BufferAttribute([0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1], 3));
    quad.setIndex([0, 1, 2, 0, 2, 3]);
    for (const l of chunks.values()) {
      l.sort((a, b) => DT2[a] - DT2[b]);
      const c = l.length, fp = new Float32Array(c * 3), fq = new Uint8Array(c * 4);
      let bx0 = 1e9, bx1 = -1e9, by0 = 1e9, by1 = -1e9, bz0 = 1e9, bz1 = -1e9;
      l.forEach((k, j) => { fp[j * 3] = P2[k * 3]; fp[j * 3 + 1] = P2[k * 3 + 1]; fp[j * 3 + 2] = P2[k * 3 + 2]; fq.set(Q2.subarray(k * 4, k * 4 + 4), j * 4);
        bx0 = Math.min(bx0, fp[j * 3]); bx1 = Math.max(bx1, fp[j * 3]); by0 = Math.min(by0, fp[j * 3 + 1]); by1 = Math.max(by1, fp[j * 3 + 1]); bz0 = Math.min(bz0, fp[j * 3 + 2]); bz1 = Math.max(bz1, fp[j * 3 + 2]); });
      const g = new THREE.InstancedBufferGeometry();
      g.index = quad.index; g.setAttribute('position', quad.attributes.position); g.setAttribute('normal', quad.attributes.normal);
      g.setAttribute('aFP', new THREE.InstancedBufferAttribute(fp, 3));
      g.setAttribute('aFQ', new THREE.InstancedBufferAttribute(fq, 4));
      g.instanceCount = c;
      const ctr = new THREE.Vector3((bx0 + bx1) / 2, (by0 + by1) / 2 + 30, (bz0 + bz1) / 2);
      g.boundingSphere = new THREE.Sphere(ctr, Math.hypot(bx1 - bx0, by1 - by0 + 120, bz1 - bz0) / 2 + 40);
      g.boundingBox = new THREE.Box3(new THREE.Vector3(bx0 - 40, by0 - 5, bz0 - 40), new THREE.Vector3(bx1 + 40, by1 + 90, bz1 + 40));
      const mesh = new THREE.Mesh(g, m);
      mesh.castShadow = false; mesh.receiveShadow = false; mesh.userData.cat = 'forest';
      group.add(mesh);
    }
    root.add(group);
    if (o.air) { R.U.uFoAir.value.set(o.air.d || 7800, o.air.h || 600, o.air.base || 0, 1); if (o.air.tint) R.U.uFoTint.value.copy(o.air.tint); } else R.U.uFoAir.value.w = 0;
    if (S) S.last = null; // (the rings fill again with the new trees)
    const ms = Math.round(performance.now() - t0);
    root.userData.forest = { group, count: n, ringed, tried: dens, ms, tPlace, chunks: chunks.size, ext: rOut };
    return root.userData.forest;
  };
  R.build = (root, tr, o) => { const it = R.buildG(root, tr, o); for (;;) { const r = it.next(); if (r.done) return r.value; } };
  // the preset's share (0 hides the forest) and how far it reaches (m)
  R.setQuality = (root, share, far) => {
    const f = root && root.userData.forest; if (!f) return;
    const k = Math.max(0, Math.min(1, share));
    R.U.uFoK.value.x = k; R.U.uFoK.value.w = k < 1 ? Math.min(1.6, Math.pow(Math.max(k, 0.1), -0.3)) * 1.05 : 1.05;
    if (far) { R.U.uFoK.value.y = far * 0.62; R.U.uFoK.value.z = far; }
    f.group.visible = k > 0.001;
  };
  F1.R3Forest = R;
})(window);
