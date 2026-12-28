// Draws what js/surround.js sets out round a circuit of layout 12: the barrier in its pieces, the lines behind it, the
// paved ground, the things that stand on it, the poles and their wires. Called from js/render3d.js buildTrackG.
//
// Everything here is instanced or merged by squares of the map, one material a square where it can be: some 300 barrier
// pieces and a few hundred things cost fewer draws than the ribbons of the layouts before.
(function (G) {
  'use strict';
  const F1 = G.F1, U = F1.U, Tracks = F1.Tracks, mod = (k, n) => ((k % n) + n) % n;

  // ---------- the barrier ----------
  // (metres behind the barrier's line: the concrete wall's back, and a fence post's own back behind the fence's line)
  const WALL_BACK = 1, POST_BACK = 0.25;
  // How far behind the barrier's line its debris fence stands: on a plain wall's top, else behind the piece.
  function fenceGap(kind, onWall) {
    if (onWall) return 0.6;
    return { tecpro: 2.4, tyre: 2.7 }[kind] || 1.5;
  }
  // How far behind the barrier's line, tr.barr, the barrier and its fence reach at sample k: from there on the ground is free.
  // Known once walls() has run, which chooses the circuit's kind of concrete.
  function backAt(tr, side, k) {
    const S = tr.s12, from = p => mod(k - p.i0, tr.N);
    const p = S.walls[side].find(q => from(q) <= q.i1 - q.i0);
    if (!p) return WALL_BACK;
    const line = (p.lap || p.d)[from(p) + (p.lead || 0)] - tr.barr[side][k];
    return line + Math.max(WALL_BACK, fenceGap(p.kind, p.kind === 'concrete' && S.fenceOnWall) + POST_BACK);
  }
  // X: js/render3d.js's own tools (KB: is this kit asset there; its materials; its drawn walls for when it is not)
  function* walls(root, tr, W2, GFX, X) {
    const S = tr.s12, N = tr.N, K = F1.Kit, GRAVEL = F1.SURF.GRAVEL, jobs = new Map(), r = F1.Surround.stream(tr.id, 'barrier looks'), ends = [], blocks = [];
    // (runs of one asset and one print go to the kit together: a draw a square of the map, not one a piece)
    const run = (asset, pts, o) => { const key = asset + '|' + (o && o.slot != null ? o.slot : '') + '|' + (o && o.belt ? 'b' : ''); (jobs.get(key) || jobs.set(key, { asset, o: o || {}, list: [] }).get(key)).list.push(pts); };
    // (points along the lap at the distances of `d` from sample i0; lift: on top of a wall. Past the level ground: on the ground)
    const line = (sd, i0, n, dOf, lift, free) => { const sg = sd ? 1 : -1, out = []; for (let e = 0; e <= n; e++) { const k = mod(i0 + e, N), d = dOf(e, k), x = tr.x[k] + tr.nx[k] * sg * d, z = tr.y[k] + tr.ny[k] * sg * d; out.push({ x, z, y: (free ? Tracks.groundAt(tr, x, z) : Tracks.surfZ(tr, k, sg * d)) + (lift || 0), fx: -tr.nx[k] * sg, fz: -tr.ny[k] * sg }); } return out; };
    // the kinds a circuit uses: two or three beams, plain or stepped concrete, belted tyres or bare ones
    const beam = r.yes(0.7) ? 'armco_double' : 'armco_triple', beam2 = beam === 'armco_double' ? 'armco_triple' : 'armco_double', conc = r.yes(0.75) ? 'concrete_vertical' : 'concrete_jersey', band = r.yes(0.4);
    const wallH = 1.1, pieces = [];
    S.fenceOnWall = conc === 'concrete_vertical'; // (the stepped kind has no room for it on its top)
    for (const sd of [0, 1]) {
      const sg = sd ? 1 : -1, W = S.walls[sd], FN = S.fences[sd]; let sponsor = 0;
      for (const p of W) {
        yield 'walls';
        // the stretches of the piece that are not the garages' own walls
        const d = p.lap || p.d, lead = p.lead || 0, n = p.i1 - p.i0 + lead, a0 = p.i0 - lead; let a = -1;
        for (let e = 0; e <= n + 1; e++) {
          const on = e <= n && !X.skip(sd, mod(a0 + e, N)); if (on && a < 0) a = e; if (on || a < 0) continue; const b = Math.min(n, e - 1), f = a; a = -1; if (b - f < 1) continue;
          const slow = X.slowNear[mod(a0 + ((f + b) >> 1), N)], gravel = tr.runT[sd][mod(a0 + ((f + b) >> 1), N)] === GRAVEL, L = (g, lift) => line(sd, a0 + f, b - f, (q, k) => d[f + q] + g, lift);
          pieces.push({ sd, i0: a0 + f, n: b - f, d: d.slice ? Array.from(d).slice(f, b + 1) : d, kind: p.kind });
          if (p.kind === 'concrete') {
            const s = mod(a0 + f, N) * tr.ds, main = s < 230 || s > tr.L - 300, ad = X.KB('concrete_vertical_ad') && (main ? (sponsor++ % 3 < 2) : X.branded && slow && r.yes(0.4));
            if (ad) run('concrete_vertical_ad', L(0.45), { slot: X.adPal[Math.floor(r.r() * X.adPal.length)] });
            else if (X.KB(conc)) run(conc === 'concrete_vertical' && slow ? 'concrete_vertical_scuff' : conc, L(0.45));
            else X.wallRun(X.conc, tr, a0 + f, a0 + b, k => sg * (d[f + mod(k - a0 - f, N)] + 0.45), -0.07, 1.05, 8, 1.12, 0.55);
          } else if (p.kind === 'tecpro') {
            if (X.KB('tecpro')) run(p.hit && X.KB('tecpro_2row') ? 'tecpro_2row' : 'tecpro', L(0.45)); else X.wallRun(X.tp, tr, a0 + f, a0 + b, k => sg * (d[f + mod(k - a0 - f, N)] + 0.45), -0.07, 1.2, 3, 1.27, 0.6, undefined, true);
          } else {
            // tyres stand in front of a rail; their face where the race has the barrier's (js/race.js barrierFace)
            const ty = p.kind === 'tyre', back = ty ? (gravel ? 0.75 : 1.6) : 0.45, name = !ty && p.alt ? beam2 : beam;
            if (ty) { const t = p.hit ? (band ? 'tyre_wall_belted_ad' : 'tyre_wall_belted') : 'tyre_wall', g = gravel ? -0.5 : 0.4; if (X.KB(t)) run(t, L(g), t === 'tyre_wall_belted_ad' ? { belt: 1 } : null); else { X.wallRun(X.tyr, tr, a0 + f, a0 + b, k => sg * (d[f + mod(k - a0 - f, N)] + g), -0.05, 1.6, 4, 1, 0.9); X.wallRun(X.belt, tr, a0 + f, a0 + b, k => sg * (d[f + mod(k - a0 - f, N)] + g - 0.03), -0.02, 1.55, 3, 1.9, 0); } }
            if (X.KB(name)) { if (!ty && X.branded && slow && X.KB('armco_double_ad') && r.yes(0.35)) run('armco_double_ad', L(back), { slot: X.adPal[Math.floor(r.r() * X.adPal.length)] }); else run(name, L(back)); }
            else X.wallRun(X.arm, tr, a0 + f, a0 + b, k => sg * (d[f + mod(k - a0 - f, N)] + back), 0.42, 0.95, 4, 0.53, 0);
            // (a rail that stops short of the next one ends in a rounded end piece)
            const last = b === n && p.step > 1, first = f === 0 && lead; for (const q of [first ? 0 : -1, last ? b - f : -1]) if (q >= 0) { const P = L(back), v = P[q], w = P[q ? q - 1 : 1]; ends.push({ x: v.x, y: v.y, z: v.z, h: K && K.heading ? K.heading(v.x - w.x, v.z - w.z) : 0, s: 1, right: (v.x - w.x) * v.fz - (v.z - w.z) * v.fx > 0 }); }
          }
          // the debris fence, on a wall's top or behind a rail
          let c = -1; const at = q => FN.F[mod(a0 + q, N)];
          for (let q = f; q <= b + 1; q++) {
            const o = q <= b && (q >= lead ? at(q) : 0); if (o && c < 0) c = q; if (o || c < 0) continue; const z = Math.min(b, q), c0 = c; c = -1; if ((z - c0) * tr.ds < 5) continue;
            const tall = FN.tall[mod(a0 + ((c0 + z) >> 1), N)], top = p.kind === 'concrete' && S.fenceOnWall, g = fenceGap(p.kind, top), P = line(sd, a0 + c0, z - c0, (e2, k) => d[c0 + e2] + g, top ? wallH : 0), name = top ? 'debris_fence_25' : tall ? 'debris_fence_37' : 'debris_fence_33';
            if (X.KB(name)) run(name, P, { fence: 1 }); else X.wallRun(X.fen, tr, a0 + c0, a0 + z, k => sg * (d[c0 + mod(k - a0 - c0, N)] + g), top ? 1.1 : 0, top ? 3.6 : 3.3, 1.6, 1.6, 0);
          }
        }
      }
    }
    // the lines behind the first
    for (const q of S.second) {
      const P = line(q.side, q.i0, q.n, e => q.d[e], 0, true);
      if (q.kind === 'armco') { const nm = q.old ? 'armco_double' : beam; if (X.KB(nm)) run(nm, P); for (const e of [0, P.length - 1]) { const v = P[e], w = P[e ? e - 1 : 1]; ends.push({ x: v.x, y: v.y, z: v.z, h: K && K.heading ? K.heading(v.x - w.x, v.z - w.z) : 0, s: 1, right: (v.x - w.x) * v.fz - (v.z - w.z) * v.fx > 0 }); } }
      else if (q.kind === 'concrete') { if (X.KB('concrete_jersey')) run('concrete_jersey', P); }
      else if (q.kind === 'fence') { if (X.KB('debris_fence_25')) run('debris_fence_25', P, { fence: 1 }); }
      else if (q.kind === 'tyre') { if (X.KB('tyre_wall')) run('tyre_wall', P); }
      else { let left = 0; for (let e = 0; e + 1 < P.length; e++) { const a = P[e], b = P[e + 1], l = Math.hypot(b.x - a.x, b.z - a.z); left -= l; if (left > 0) continue; const w = q.kind === 'water'; left = w ? 2.15 : 1.9 + r.r() * 0.5; blocks.push({ a: w ? 'water_barrier' : 'concrete_block', x: a.x, y: a.y, z: a.z, h: K && K.heading ? K.heading(b.x - a.x, b.z - a.z) + (w ? 0 : (r.r() - 0.5) * 0.12) : 0, v: Math.floor(r.r() * 2) }); } }
    }
    if (!K) return;
    for (const { asset, o, list } of jobs.values()) {
      // (these circuits have twice the rows of the older ones, so each kind takes its lighter models sooner: tyres and foam
      // blocks, four to seven thousand triangles for four metres, soonest; a concrete wall is light at any distance)
      const opt = { seed: 17, cell: GFX.trackside !== 'full' ? 260 : 190, lod: /^(tyre|tecpro)/.test(asset) ? [30, 105] : /^concrete/.test(asset) ? [70, 220] : [46, 150] };
      if (o.slot != null) opt.adMat = X.slotMat(o.slot); if (o.belt) opt.adMat = X.beltMat(); if (o.fence) { opt.adMat = X.fence(); opt.adCast = false; }
      yield* K.runsG(root, asset, list, opt);
    }
    if (ends.length && X.KB('armco_end')) K.instances(root, 'armco_end', ends.map(e => (e.right ? e : Object.assign({}, e, { s: [1, 1, -1] }))), { cell: 240, far: 260, cast: false });
    if (blocks.length && X.KB('concrete_block')) yield* K.mergeG(root, blocks, { cell: 300, far: 420 });
  }

  // ---------- the paved ground ----------
  // Every yard, lane, lay-by and stretch of the marshals' road as one surface: on a 3 m grid the distance to the edge of
  // each kind of paving (metres, inside +), and the surface drawn where any of them is above nothing. The shader finds each
  // kind's own edge from its distance, so asphalt meets gravel on a clean line whatever the grid, and lanes and yards join
  // without a seam. The lap's ground lies under it (X.gy: the height js/render3d.js draws there).
  const KINDS = { asphalt: 0, worn: 1, concrete: 2, old: 3, gravel: 4 }, CLIP = 7, SQ = 3, TILE = 480;
  // (CUT: how far past its edge the surface is still drawn, for the worn strip of stones and thin grass along it)
  const sandy = tr => tr.def.style === 'modern' && tr.def.look !== 'lonestar';
  function* pavedGeo(tr, X) {
    const S = tr.s12, { THREE } = X, CUT = sandy(tr) ? 0 : -1.6, V = new Map(), at = (i, j) => { const k = (i + 4096) * 16384 + j + 4096; let v = V.get(k); if (!v) V.set(k, v = { i, j, s: [-CLIP, -CLIP, -CLIP, -CLIP, -CLIP], a: 0, m: -CLIP, lat: 99, y: NaN, n: 0 }); return v; };
    const seg = (x, y, a, b) => { const ux = b[0] - a[0], uy = b[1] - a[1], l2 = ux * ux + uy * uy || 1e-9, t = U.clamp(((x - a[0]) * ux + (y - a[1]) * uy) / l2, 0, 1), dx = x - a[0] - ux * t, dy = y - a[1] - uy * t; return [Math.hypot(dx, dy), ux * dy - uy * dx > 0 ? 1 : -1]; };
    const mark = (v, k, d, a, id) => { if (d > v.s[k]) v.s[k] = d; if (d > v.m) { v.m = d; v.a = a; v.n = id; } };
    let id = 0;
    for (const o of S.pave) {
      const Q = o.poly, k = KINDS[o.kind] || 0; id++; let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9; for (const p of Q) { x0 = Math.min(x0, p[0]); x1 = Math.max(x1, p[0]); y0 = Math.min(y0, p[1]); y1 = Math.max(y1, p[1]); }
      // (a corner cut into a very sharp point would run out of the grid: held to half its neighbours' depth by the clip)
      for (let i = Math.floor((x0 - 6) / SQ); i <= (x1 + 6) / SQ; i++) {
        yield 'paved ground';
        for (let j = Math.floor((y0 - 6) / SQ); j <= (y1 + 6) / SQ; j++) {
          const x = i * SQ, y = j * SQ; let d = CLIP * CLIP * 4, c = false; for (let e = 0, f = Q.length - 1; e < Q.length; f = e++) { const a = Q[f], b = Q[e], ux = b[0] - a[0], uy = b[1] - a[1], l2 = ux * ux + uy * uy; if (l2 > 1e-6) { const t = U.clamp(((x - a[0]) * ux + (y - a[1]) * uy) / l2, 0, 1), dx = x - a[0] - ux * t, dy = y - a[1] - uy * t; d = Math.min(d, dx * dx + dy * dy); } if ((a[1] > y) !== (b[1] > y) && x < (b[0] - a[0]) * (y - a[1]) / (b[1] - a[1]) + a[0]) c = !c; }
          d = Math.min(CLIP, Math.sqrt(d)); if (!c) d = -d; if (d > -6) { const v = at(i, j); mark(v, k, d, o.a, id); if (o.lane && d > -3 && v.lat > 8.9) v.lat = 8.9; }
        }
      }
      yield 'paved ground';
    }
    for (const r of S.service) {
      const P = r.pts, hw = r.w / 2; id++;
      for (let q = 0; q + 1 < P.length; q++) {
        const a = P[q], b = P[q + 1], R = hw + 6, an = Math.atan2(b[1] - a[1], b[0] - a[0]);
        for (let i = Math.floor((Math.min(a[0], b[0]) - R) / SQ); i <= (Math.max(a[0], b[0]) + R) / SQ; i++) for (let j = Math.floor((Math.min(a[1], b[1]) - R) / SQ); j <= (Math.max(a[1], b[1]) + R) / SQ; j++) { const [d, sg] = seg(i * SQ, j * SQ, a, b); if (d > R) continue; const v = at(i, j); mark(v, 1, hw - d, an, id); if (d < Math.abs(v.lat)) v.lat = d * sg; }
      }
      yield 'paved roads';
    }
    yield 'paved ground';
    // how deep each point lies in the whole of it (where a yard meets a road each has its edge, but the ground has none)
    { const nb = [[1, 0], [0, 1], [-1, 0], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]], L = [...V.values()].filter(v => v.m > 0), get = (i, j) => V.get((i + 4096) * 16384 + j + 4096);
      for (const v of L) v.u = 9; for (const v of L) for (const [a, b] of nb) { const o = get(v.i + a, v.j + b); if (!o || o.m <= 0) { v.u = Math.min(v.m, 3); break; } }
      for (let t = 0; t < 3; t++) { yield 'paved ground'; for (const v of L) for (const [a, b] of nb) { const o = get(v.i + a, v.j + b); if (o && o.m > 0) v.u = Math.min(v.u, o.u + SQ * (a && b ? 1.41 : 1)); } } }
    // the squares: cut along the outer edge (marching squares), every square its own copy of its corners, so a square has
    // one frame for its slabs and seams
    const T = new Map(), get = (i, j) => V.get((i + 4096) * 16384 + j + 4096), hgt = v => { if (v.y !== v.y) v.y = X.gy(v.i * SQ, v.j * SQ) + 0.055; return v.y; }; let nq = 0;
    for (const v of V.values()) {
      if ((++nq & 127) === 0) yield 'paved squares';
      const c = [v, get(v.i + 1, v.j), get(v.i + 1, v.j + 1), get(v.i, v.j + 1)]; if (!c[1] || !c[2] || !c[3] || c.every(o => o.m <= CUT)) continue;
      const lead = c.reduce((a, b) => (b.m > a.m ? b : a)), ca = Math.cos(lead.a), sa = Math.sin(lead.a), road = c.every(o => Math.abs(o.lat) < 9) && Math.max(...c.map(o => o.lat)) - Math.min(...c.map(o => o.lat)) < 5 ? 1 : 0;
      const poly = []; for (let e = 0; e < 4; e++) { const a = c[e], b = c[(e + 1) % 4]; if (a.m > CUT) poly.push([a, a, 0]); if ((a.m > CUT) !== (b.m > CUT)) poly.push([a, b, (a.m - CUT) / (a.m - b.m)]); }
      const key = Math.floor(v.i * SQ / TILE) + ',' + Math.floor(v.j * SQ / TILE); let t = T.get(key); if (!t) T.set(key, t = { p: [], s: [], g: [], f: [], ix: [], n: 0 });
      for (const [a, b, u] of poly) {
        const w = 1 - u, L = (p, q) => p * w + q * u; t.p.push(L(a.i, b.i) * SQ, L(hgt(a), hgt(b)), L(a.j, b.j) * SQ);
        t.s.push(L(a.s[0], b.s[0]), L(a.s[1], b.s[1]), L(a.s[2], b.s[2]), L(a.s[3], b.s[3])); t.g.push(L(a.s[4], b.s[4]), road ? L(a.lat, b.lat) : 99, (lead.n * 0.61803) % 1); t.f.push(ca, sa, L(a.m > 0 ? a.u : a.m, b.m > 0 ? b.u : b.m));
      }
      for (let e = 1; e + 1 < poly.length; e++) t.ix.push(t.n, t.n + e + 1, t.n + e); t.n += poly.length;
    }
    const out = [];
    for (const t of T.values()) { yield 'paved squares'; const g = new THREE.BufferGeometry(), n = new Float32Array(t.n * 3), uv = new Float32Array(t.n * 2); for (let k = 0; k < t.n; k++) { n[k * 3 + 1] = 1; uv[k * 2] = t.p[k * 3] / 3.5; uv[k * 2 + 1] = t.p[k * 3 + 2] / 3.5; } g.setAttribute('position', new THREE.Float32BufferAttribute(t.p, 3)); g.setAttribute('normal', new THREE.BufferAttribute(n, 3)); g.setAttribute('uv', new THREE.BufferAttribute(uv, 2)); g.setAttribute('aPvS', new THREE.Float32BufferAttribute(t.s, 4)); g.setAttribute('aPvG', new THREE.Float32BufferAttribute(t.g, 3)); g.setAttribute('aPvF', new THREE.Float32BufferAttribute(t.f, 3)); g.setIndex(t.ix); g.computeBoundingSphere(); out.push(g); }
    return out;
  }
  const PNOISE = 'float pvH(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }\nfloat pvN(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(pvH(i), pvH(i + vec2(1.0, 0.0)), f.x), mix(pvH(i + vec2(0.0, 1.0)), pvH(i + vec2(1.0, 1.0)), f.x), f.y); }\n';
  // (in the desert the sand lies over its edges in tongues and thinly on top: a material of its own, sand set)
  const pavedM = {};
  function pavedMat(X, sand) {
    const key = sand + (X.lite ? 'l' : ''); if (pavedM[key]) return pavedM[key]; const ph = X.T.has('asphalt'), m = X.std({ color: '#ffffff', map: ph ? X.T.photo('asphalt', 1) : null, roughness: 0.95, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 }); m.userData.wetK = [0.7, 0.6]; if (ph) { X.noTile(m); m.color.setRGB(2.1, 2.1, 2.0); }
    const prev = m.userData.patchExtra || null, far = (X.lite ? '#define PV_LITE\n' : '') + (sand ? '#define PV_SAND\n' : ''); m.userData.patchKey = (m.userData.patchKey || '') + '_paved' + (X.lite ? 'l' : '') + (sand ? 's' : '');
    m.userData.patchExtra = sh => {
      sh.vertexShader = 'attribute vec4 aPvS; attribute vec3 aPvG; attribute vec3 aPvF; varying vec4 vPvS; varying vec3 vPvG; varying vec3 vPvF; varying vec2 vPvW;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n  vPvS = aPvS; vPvG = aPvG; vPvF = aPvF; vPvW = position.xz;');
      sh.fragmentShader = far + 'varying vec4 vPvS; varying vec3 vPvG; varying vec3 vPvF; varying vec2 vPvW;\n' + PNOISE + sh.fragmentShader.replace('#include <color_fragment>', `#include <color_fragment>
  { vec2 W = vPvW, F = vec2(dot(W, vPvF.xy), dot(W, vec2(-vPvF.y, vPvF.x))); float sd = vPvG.z * 91.0;
    // (big: tone over tens of metres; mid: over two; fine: gravel; rel: the photo's own light and dark about its mean)
    float big = pvN(W * 0.055 + sd), mid = pvN(W * 0.6), fine = pvN(W * 4.3), rel = clamp(dot(diffuseColor.rgb, vec3(0.333)) / 0.13, 0.4, 1.8), fw = length(fwidth(W)) * 0.7;
#ifdef PV_SAND
    vec3 soil = vec3(0.4, 0.28, 0.205) * (0.85 + 0.25 * fine), c = vec3(0.0); float drift = (1.7 * smoothstep(0.38, 0.85, pvN(W * 0.085 + 4.0)) + 0.8 * smoothstep(0.3, 0.9, pvN(W * 0.31)) + 0.3 * mid) * (abs(vPvG.y) < 9.0 ? 0.35 : 1.0);
#else
    vec3 soil = vec3(0.125, 0.105, 0.075) * (0.75 + 0.5 * fine), c = vec3(0.0); float drift = (3.4 * smoothstep(0.25, 0.8, pvN(W * 0.075 + 4.0)) + 1.0 * pvN(W * 0.37) - 1.35) * (abs(vPvG.y) < 9.0 ? 0.3 : 1.0);
#endif
    // (none of it where two pieces meet: there the edge of each is only a seam)
    float in0 = max(max(vPvS.x, vPvS.y), max(max(vPvS.z, vPvS.w), vPvG.x)), join = smoothstep(1.2, 3.2, vPvF.z - in0); drift *= 1.0 - join;
    float on = 0.0;
    // gravel: stones, two worn tracks of finer stuff, grass coming in from the edge
    float g = vPvG.x - drift + (mid - 0.5) * 1.5 + (fine - 0.5) * 0.5;
    if (g > 0.05) { c = mix(vec3(0.235, 0.21, 0.168), vec3(0.3, 0.275, 0.23), big) * (0.72 + 0.4 * fine) * mix(1.0, rel, 0.55); c = mix(c, vec3(0.085, 0.1, 0.045) * (0.7 + 0.6 * fine), smoothstep(1.5, 0.1, g) * 0.75 * smoothstep(0.3, 0.6, mid)); on = 1.0; }
    // old road: bleached, cracked across, weeds in the cracks and over the edges
    float o = vPvS.w - drift + (mid - 0.5) * 0.9 + (fine - 0.5) * 0.3;
    if (o > 0.05) { c = vec3(0.185, 0.18, 0.165) * (0.78 + 0.4 * big) * mix(1.0, rel, 0.8); float ck = min(abs(fract(F.x / 6.3 + mid * 0.08) - 0.5) * 6.3, abs(fract(F.y / 4.1 + big * 0.1) - 0.5) * 4.1); float weed = max((1.0 - smoothstep(0.03, 0.11 + fw, ck)) * smoothstep(0.35, 0.6, fine), smoothstep(1.3, 0.1, o)); weed = max(weed, smoothstep(0.7, 0.78, pvN(W * 0.19 + 7.0)) * 0.8); c = mix(c, vec3(0.08, 0.1, 0.04) * (0.7 + 0.6 * fine), weed * 0.85); on = 1.0; }
    // concrete: slabs in the frame it was laid in, each its own tone, dark joints, stains
    float k = vPvS.z - drift + (fine - 0.5) * 0.12;
    if (k > 0.04) { vec2 q = F / vec2(6.0, 4.5), iq = floor(q), e = (0.5 - abs(fract(q) - 0.5)) * vec2(6.0, 4.5); c = vec3(0.285, 0.275, 0.25) * (0.86 + 0.2 * pvH(iq + sd)) * (0.84 + 0.26 * big) * mix(1.0, rel, 0.42); c *= 1.0 - 0.2 * smoothstep(0.62, 0.9, mid) * big; float jn = 1.0 - smoothstep(0.02, 0.05 + fw, min(e.x, e.y)); c = mix(c, vec3(0.085, 0.085, 0.065), jn * 0.75 / (1.0 + fw * 6.0)); c = mix(c, soil, smoothstep(0.5, 0.05, k) * 0.6); on = 1.0; }
    // asphalt, new or worn: laid in lanes, patched, oil where lorries stand, its edge crumbling into the soil
    float a = max(vPvS.x + (fine - 0.5) * 0.14, vPvS.y + (mid - 0.5) * 0.42 + (fine - 0.5) * 0.2) - drift, wn = smoothstep(-0.5, 0.5, vPvS.y - vPvS.x);
    if (a > 0.03) {
      vec3 n = mix(vec3(0.098, 0.1, 0.103), vec3(0.142, 0.138, 0.13), wn) * (0.84 + 0.32 * big) * mix(1.0, rel, 0.85);
      float ln = floor(F.y / 4.0), sm = 1.0 - smoothstep(0.02, 0.05 + fw, (0.5 - abs(fract(F.y / 4.0) - 0.5)) * 4.0); n *= 0.95 + 0.1 * pvH(vec2(ln, sd)); n *= 1.0 - 0.22 * sm / (1.0 + fw * 7.0);
      vec2 pq = F / vec2(8.5, 5.2) + vec2(pvH(vec2(floor(F.y / 5.2), 3.0)), 0.0), pi = floor(pq); float ph = pvH(pi + sd); vec2 pf = fract(pq); if (ph > 0.84 - 0.06 * wn) { vec2 z = 0.14 + 0.3 * vec2(pvH(pi + 5.0), pvH(pi + 9.0)); float b = min(min(pf.x - z.x * 0.6, 1.0 - z.y * 0.6 - pf.x) * 8.5, min(pf.y - z.y * 0.6, 1.0 - z.x * 0.6 - pf.y) * 5.2); n *= mix(1.0, ph > 0.92 ? 0.74 : 1.17, smoothstep(0.0, 0.05 + fw, b)); }
#ifndef PV_LITE
      n *= 1.0 - 0.3 * smoothstep(0.76, 0.9, pvN(W * 0.95 + 31.0)) * smoothstep(0.35, 0.7, pvN(W * 0.08 + 13.0));
#endif
      if (abs(vPvG.y) < 9.0) { float s = abs(abs(vPvG.y) - 0.95); n *= 1.0 - 0.15 * (1.0 - smoothstep(0.18, 0.5, s)) * (0.6 + 0.4 * mid); n = mix(n, n * vec3(1.18, 1.14, 1.04), (1.0 - smoothstep(0.1, 0.5, abs(vPvG.y))) * 0.5 * smoothstep(0.35, 0.7, big)); }
      n = mix(n, soil, smoothstep(mix(0.28, 0.75, wn), 0.03, a) * 0.8); c = mix(c, n, on > 0.5 ? smoothstep(0.03, 0.12, a) : 1.0); on = 1.0; }
    float in1 = in0 - drift + 3.0 * join;
#ifndef PV_SAND
    // (past the edge: stones and bare soil trodden and driven out of it, thinning into the grass; inside it, grass in tongues)
    if (on < 0.5) { float w = 1.0 + in1 / (abs(vPvG.y) < 9.0 ? 0.7 : 1.3); if (w < 0.0 || (fw > 0.7 ? 0.5 : mid * 0.55 + fine * 0.45) > w * 0.85 + 0.08) discard; c = mix(mix(soil, vec3(0.2, 0.185, 0.15), fine), vec3(0.08, 0.095, 0.045), 0.55 - 0.45 * w) * (0.8 + 0.4 * fine); on = 1.0; }
    else c = mix(c, vec3(0.08, 0.097, 0.044) * (0.7 + 0.6 * fine), 0.75 * smoothstep(1.9, 0.1, in1) * smoothstep(0.46, 0.72, pvN(W * 0.95 + 3.0)));
#endif
    if (on < 0.5) discard;
#ifdef PV_SAND
    { c = mix(c, soil, clamp(0.75 * smoothstep(1.1, 0.0, in1) + 0.42 * smoothstep(0.52, 0.86, pvN(W * vec2(0.05, 0.13) + 9.0)) * (0.4 + 0.6 * mid) + 0.07, 0.0, 0.9)); }
#endif
    diffuseColor.rgb = c; }`);
      if (prev) prev(sh);
    };
    return (pavedM[key] = m);
  }

  // ---------- what stands about ----------
  // Buildings and small things in the site plan's own batches (js/r3-siteplan.js THING): each in its own frame, u along its
  // front, y up from the ground at its lowest, v to the side it looks at. Plain, as such buildings are: it is their number,
  // size and the way they stand that a place is known by.
  const of = (r, l) => l[Math.floor(r() * l.length)], DK = '#2f3437';
  const THINGS = {
    // a workshop or a store of steel sheet: a low gable, roller doors, a band of lighter sheet along the roof
    hall(d, r, o) {
      const W = o.w, D = o.h, H = o.hgt, w = of(r, ['#a9aeae', '#8f9a94', '#b9b6aa', '#6f7f88', '#8b8f86', '#c2c3bd', '#7c8a78', '#97877a']), two = r() < 0.45 ? of(r, ['#7d7468', '#9a9890', '#6c6f70']) : null, rf = of(r, ['#7f8483', '#6e7475', '#8c8f8a', '#5f6866']), rh = Math.max(1.1, D * 0.085), pitch = d.lite ? 12 : 6;
      d.box(0, H / 2 - 0.6, 0, W, H + 1.2, D, w); if (two) d.box(0, 0.2, 0, W + 0.1, 2.8, D + 0.1, two); d.gab(0, H, 0, W + 0.5, rh, D + 0.7, rf);
      for (const s of [-1, 1]) { d.box(0, H - 0.08, s * (D / 2 + 0.28), W + 0.4, 0.2, 0.18, '#5b6162'); for (let u = -W / 2 + pitch; u < W / 2 - 1; u += pitch) d.box(u, H / 2 - 0.1, s * (D / 2 + 0.05), 0.22, H, 0.14, two || '#838987'); }
      // (its roof from above, as the cameras in the air see it: the seams of the sheets, rooflights gone milky, a ridge cap, and
      // here and there sheets that were put on later)
      { const st = d.lite ? 14 : of(r, [6, 7.5, 9]), pale = of(r, ['#b9c3c0', '#aab6b4', '#c6cbc4']), seam = '#5c6263', sl = (u, w2, c, a, b) => { for (const s of [-1, 1]) d.bar([u, H + rh * a + 0.05, s * (D / 2 + 0.3) * (1 - a)], [u, H + rh * b + 0.05, s * (D / 2 + 0.3) * (1 - b)], 0.05, c, 4, 0.05, w2); };
        if (r() < 0.75) for (let u = -W / 2 + st / 2; u < W / 2 - 1; u += st) if (r() < 0.93) sl(u, 1.05, pale, 0.12, 0.86); if (!d.lite) for (let u = -W / 2 + st; u < W / 2 - 1; u += st) sl(u, 0.1, seam, 0, 1);
        for (let k = Math.floor(r() * 4); k > 0; k--) { const u = (r() - 0.5) * (W - 6), s = r() < 0.5 ? -1 : 1, a = r() * 0.5, b = a + 0.25 + r() * 0.25; d.bar([u, H + rh * a + 0.04, s * (D / 2 + 0.3) * (1 - a)], [u, H + rh * b + 0.04, s * (D / 2 + 0.3) * (1 - b)], 0.05, of(r, ['#8d8f8b', '#6a6f6f', '#7d6a58', '#9aa09d']), 4, 0.04, 1.8 + r() * 3.6); }
        d.box(0, H + rh + 0.04, 0, W + 0.5, 0.14, 0.7, seam); if (W > 20 && r() < 0.6) d.box((r() - 0.5) * W * 0.6, H + rh * 0.55 + 0.6, D * 0.2, 2.2, 1.3, 1.6, '#a7abaa'); }
      // (its doors: as many as it needs, not in the middle)
      const n = Math.max(1, Math.min(6, Math.round(W / (9 + r() * 7)))), dw = 3.6 + r() * 1.4, dh = Math.min(H - 0.7, 3.8 + r() * 1.2), u0 = -W / 2 + dw * 0.5 + 1.5 + r() * 3, st = (W - dw - 5) / Math.max(1, n), dc = of(r, ['#d5d6d1', '#5d6b78', '#8b2b26', '#3f5d4a', '#c7c4b5']);
      for (let k = 0; k < n; k++) { const u = u0 + k * st; if (u > W / 2 - dw / 2 - 0.5) break; const open = r() < 0.18; d.box(u, dh / 2, D / 2 + 0.06, dw + 0.35, dh + 0.3, 0.1, '#4b5153'); d.box(u, dh / 2, D / 2 + 0.1, dw, dh, 0.1, open ? '#17191b' : dc); if (!open && !d.lite) for (let y = 0.6; y < dh; y += 0.75) d.box(u, y, D / 2 + 0.16, dw, 0.05, 0.03, '#8f9391'); }
      d.box(W / 2 - 1.6, 1.05, D / 2 + 0.08, 1, 2.1, 0.12, DK); if (r() < 0.6) { const l = W * (0.25 + 0.4 * r()); d.glass(-W * 0.08, H - 1.15, D / 2 + 0.05, l, 0.9, 0.1); d.glass(0, H - 1.15, -D / 2 - 0.05, l, 0.9, 0.1); }
      if (r() < 0.5) d.box(W * 0.3 * (r() < 0.5 ? -1 : 1), 1.5, -D / 2 - 1.7, 5 + r() * 5, 3 + 1, 3.4, w); if (W > 28) for (let k = 0; k < 3; k++) d.cyl(-W * 0.3 + k * W * 0.3, H + rh + 0.15, 0, 0.35, 0.7, '#a5a9a7', 8);
    },
    // an office or a race club's block: rendered or brick, flat roof, bands of windows, what stands on its roof
    block(d, r, o) {
      const W = o.w, D = o.h, fl = Math.max(1, Math.round(o.hgt / 3.4)), fh = o.hgt / fl, H = o.hgt, w = of(r, ['#cfcabd', '#d9d7d0', '#b7a48c', '#8f5f4a', '#a56e52', '#c4c6c4', '#e0dccf', '#9b958a']), t = of(r, ['#5a5f62', '#e4e1d8', '#3c4850', '#7a6a58']), strip = r() < 0.45, bal = fl > 1 && r() < 0.35;
      d.box(0, H / 2 - 0.6, 0, W, H + 1.2, D, w); d.box(0, H + 0.18, 0, W + 0.45, 0.42, D + 0.45, t); d.box(W * (r() - 0.5) * 0.5, H + 1.1, 0, 2.6 + r() * 3, 1.5, 2.4, '#9da2a2'); if (r() < 0.5) d.cyl(W * 0.4, H + 2.4, -D * 0.3, 0.05, 4.4, '#c5c8c6', 5);
      for (let q = 0; q < fl; q++) { const y = q * fh + fh * 0.56; for (const s of [-1, 1]) {
        if (strip) { d.glass(0, y, s * (D / 2 + 0.03), W - 1.6, 1.35, 0.1); for (let u = -W / 2 + 2.4; u < W / 2 - 1.2; u += d.lite ? 6 : 2.4) d.box(u, y, s * (D / 2 + 0.08), 0.12, 1.4, 0.08, t); }
        else for (let u = -W / 2 + 1.8, k = 0; u < W / 2 - 1; u += 2.9, k++) { if (q === 0 && s > 0 && k === 1) continue; d.glass(u, y, s * (D / 2 + 0.03), 1.55, 1.3, 0.1); if (!d.lite) d.box(u, y - 0.72, s * (D / 2 + 0.07), 1.75, 0.1, 0.18, t); } }
        for (const s of [-1, 1]) d.glass(s * (W / 2 + 0.03), y, 0, 0.1, 1.2, D * 0.3); if (bal && q) { d.box(0, q * fh - 0.1, D / 2 + 0.9, W, 0.2, 1.8, '#a8a69d'); for (const y2 of [0.5, 1.0]) d.box(0, q * fh + y2, D / 2 + 1.75, W, 0.06, 0.06, '#d8d9d4'); for (let u = -W / 2; u <= W / 2; u += W / Math.round(W / 4)) d.box(u, q * fh / 2, D / 2 + 1.7, 0.14, q * fh, 0.14, '#a8a69d'); } }
      { const u = -W / 2 + 4.7; d.box(u, 1.1, D / 2 + 0.06, 1.7, 2.2, 0.12, DK); d.box(u, 2.55, D / 2 + 0.8, 3, 0.14, 1.6, t); }
    },
    // a village church: a plain nave under a steep roof, its tower at one end, some with a spire and some with a saddle roof
    church(d, r, o) {
      const W = o.w, D = o.h * 0.78, H = o.hgt, w = of(r, ['#cfc8b8', '#b7ac98', '#e4dfd2', '#a89c8a']), rf = of(r, ['#4a4d52', '#6a4334', '#55504c', '#3f4a48']), T = H * (1.9 + 0.7 * r()), tw = 4.6 + r() * 1.2, x = -W / 2 + tw / 2, n = W - tw + 0.4, u = tw / 2;
      d.box(u, H / 2 - 0.6, 0, n, H + 1.2, D, w); d.gab(u, H, 0, n + 0.5, D * 0.62, D + 0.7, rf); d.box(x, T / 2 - 0.6, 0, tw, T + 1.2, tw, w); d.box(x, T + 0.1, 0, tw + 0.35, 0.3, tw + 0.35, '#8d8778');
      if (r() < 0.6) d.cone(x, T + 0.2, 0, tw * 0.56, T * (0.45 + 0.4 * r()), rf, 8); else d.gab(x, T + 0.2, 0, tw + 0.5, tw * 0.7, tw + 0.6, rf);
      for (const s of [-1, 1]) { for (let k = u - n / 2 + 3; k < u + n / 2 - 1.5; k += 3.4) { d.glass(k, H * 0.55, s * (D / 2 + 0.02), 0.95, H * 0.5, 0.1); d.box(k + 1.7, H * 0.4, s * (D / 2 + 0.25), 0.5, H * 0.8, 0.55, w); } d.box(x, T - 1.6, s * (tw / 2 + 0.02), 1.1, 1.8, 0.1, '#33302b'); d.box(x + s * (tw / 2 + 0.02), T - 1.6, 0, 0.1, 1.8, 1.1, '#33302b'); }
      d.box(x - tw / 2 - 0.03, 1.25, 0, 0.12, 2.5, 1.5, '#4a3324');
    },
    // a marshals' or timing hut: timber or block, a roof of one slope, a window on the road
    hut(d, r, o) {
      const W = o.w, D = o.h, H = o.hgt, w = of(r, ['#e3dfd2', '#5f7058', '#8a7a62', '#b5b0a2', '#7d3f35', '#39505c', '#9a968a', '#d6cfa8']), t = of(r, ['#e9e6dc', '#3a4246', '#a33028']);
      d.box(0, H / 2 - 0.5, 0, W, H + 1, D, w); d.bar([0, H + 0.05, -D / 2 - 0.3], [0, H + 0.42, D / 2 + 0.55], 0.12, '#6b6f6c', 4, 0.12, W + 0.6); d.box(0, H + 0.12, D / 2 - 0.05, W, 0.3, 0.1, w);
      if (W > 4.2) { d.box(-W * 0.12, 1.65, D / 2 + 0.03, W * 0.55 + 0.2, 1.05, 0.08, t); d.glass(-W * 0.12, 1.65, D / 2 + 0.06, W * 0.55, 0.85, 0.08); d.box(W / 2 - 0.75, 1.02, D / 2 + 0.05, 0.9, 2.05, 0.08, t); } else { d.glass(0, 1.65, D / 2 + 0.04, W * 0.6, 0.8, 0.08); d.box(W / 2 + 0.04, 1.02, 0, 0.08, 2.05, 0.9, t); }
      if (r() < 0.35) d.cyl(-W / 2 + 0.4, H + 0.7, -D / 4, 0.09, 1.5, '#4a4f50', 6); if (r() < 0.3) d.box(-W / 2 - 0.7, 0.6, 0, 1.1, 1.2, 1.6, '#5f6d55');
    },
    // a commentator's or a judge's room on legs, its glass on the road
    perch(d, r, o) {
      const W = o.w, D = o.h, H = o.hgt, y0 = H - 2.7, w = of(r, ['#e6e2d6', '#4f6272', '#8d3a30', '#6f7a66']), k = of(r, ['#8b9194', '#6d5a45']);
      for (const a of [-1, 1]) for (const b of [-1, 1]) d.bar([a * (W / 2 - 0.15), -0.6, b * (D / 2 - 0.15)], [a * (W / 2 - 0.2), y0, b * (D / 2 - 0.2)], 0.17, k); for (const s of [-1, 1]) { d.bar([-W / 2 + 0.2, 0.2, s * (D / 2 - 0.2)], [W / 2 - 0.2, y0 - 0.2, s * (D / 2 - 0.2)], 0.08, k); d.bar([s * (W / 2 - 0.2), 0.2, -D / 2 + 0.2], [s * (W / 2 - 0.2), y0 - 0.2, D / 2 - 0.2], 0.08, k); }
      d.box(0, y0, 0, W + 0.9, 0.16, D + 0.9, '#7c6d58'); d.box(0, y0 + 0.55, 0, W, 1.0, D, w); d.glass(0, y0 + 1.5, 0, W - 0.1, 0.95, D - 0.1); for (const a of [-1, 1]) for (const b of [-1, 1]) d.box(a * (W / 2 - 0.05), y0 + 1.5, b * (D / 2 - 0.05), 0.12, 1, 0.12, w); d.box(0, y0 + 2.15, 0, W + 0.8, 0.2, D + 0.9, '#565c5d');
      for (let q = 0; q < 8; q++) d.box(W / 2 + 0.9, (q + 0.5) * y0 / 8, -D / 2 + q * D / 8, 0.8, 0.07, 0.3, k); for (const s of [0.5, 1.3]) d.bar([W / 2 + s, 0.9, -D / 2], [W / 2 + s, y0 + 0.9, D / 2], 0.05, k);
    },
    // a food stall: its hatch up on the side people come from, a striped or plain awning, a counter
    stall(d, r, o) {
      const W = o.w, D = o.h, H = o.hgt, w = of(r, ['#f0eee6', '#c9372c', '#2f6d8c', '#e2b33c', '#e8e4d6', '#3f7a58', '#1f2a33', '#d9773a']), a = of(r, ['#c9372c', '#f0eee6', '#2f6d8c', '#e2b33c', '#3f7a58']);
      d.box(0, H / 2 + 0.1, 0, W, H - 0.2, D, w); d.box(0, H + 0.04, 0, W + 0.2, 0.12, D + 0.2, '#d9d8d2'); d.box(0, 1.6, D / 2 + 0.02, W * 0.8, 1.15, 0.06, '#1b1e20'); d.box(0, 1.0, D / 2 + 0.22, W * 0.84, 0.08, 0.45, '#c9ccca'); const n = d.lite ? 1 : 6, sw = W * 0.88 / n;
      for (let k = 0; k < n; k++) d.bar([(k - (n - 1) / 2) * sw, 2.32, D / 2 + 0.02], [(k - (n - 1) / 2) * sw, 2.12, D / 2 + 1.25], 0.05, k % 2 ? '#f2f0ea' : a, 4, 0.05, sw); d.box(0, H + 0.36, D / 2 - 0.1, W * 0.7, 0.55, 0.08, a); for (const s of [-1, 1]) d.box(s * W * 0.32, 0.1, 0, 0.6, 0.45, D * 0.9, '#33383a');
    },
    // a shipping container, ribbed, its doors at one end
    container(d, r, o) {
      const L = o.w, D = o.h, H = o.hgt, c = of(r, ['#7a3a2c', '#2f5474', '#51664f', '#8a8d8b', '#c8c6bd', '#93542f', '#3d4448', '#6d2b2b']), e = '#3c4142', two = r() < 0.12 ? 1 : 0;
      for (let q = 0; q <= two; q++) { const y = q * H; d.box(0, y + H / 2, 0, L - 0.1, H - 0.12, D - 0.1, q ? of(r, ['#2f5474', '#8a8d8b', '#7a3a2c']) : c); for (const s of [-1, 1]) { d.box(0, y + H - 0.08, s * (D / 2 - 0.04), L, 0.16, 0.1, c); d.box(0, y + 0.1, s * (D / 2 - 0.04), L, 0.18, 0.1, c); if (!d.lite) for (let u = -L / 2 + 0.6; u < L / 2 - 0.3; u += 0.56) d.box(u, y + H / 2, s * (D / 2 - 0.02), 0.22, H - 0.4, 0.07, c); for (const v of [-1, 1]) d.box(s * (L / 2 - 0.06), y + H / 2, v * (D / 2 - 0.06), 0.14, H, 0.14, c); } for (const v of [-0.7, -0.35, 0.35, 0.7]) d.box(L / 2 + 0.02, y + H / 2, v * D / 2 * 0.8, 0.05, H - 0.35, 0.05, e); }
    },
    // old tyres in stacks, waiting to be tied into a wall
    tyres(d, r, o) {
      const nx = Math.max(2, Math.floor(o.w / 0.68)), nz = Math.max(1, Math.floor(o.h / 0.68)); for (let i = 0; i < nx; i++) for (let j = 0; j < nz; j++) { const h = o.hgt * (0.45 + 0.6 * r()); if (r() < 0.12) continue; const n = Math.max(1, Math.round(h / 0.24)); d.cyl((i - (nx - 1) / 2) * 0.68, n * 0.12, (j - (nz - 1) / 2) * 0.68, 0.33, n * 0.24, r() < 0.12 ? '#b9b7ae' : r() < 0.5 ? '#1d1e20' : '#282a2c', 9); }
    },
    // a caravan that has not moved in years: cream or pale green, a bay window, steps
    caravan(d, r, o) {
      const W = o.w, D = o.h, c = of(r, ['#e2dcc8', '#d5d9cc', '#cfd6d6', '#dccfb4', '#e6e3da', '#b9c4b0']), t = of(r, ['#8a9a7c', '#a08f74', '#7f8f98', '#93746a']); d.box(0, 1.55, 0, W, 2.1, D, c); d.box(0, 0.35, 0, W - 0.3, 0.8, D - 0.3, t); d.gab(0, 2.6, 0, W + 0.2, 0.5, D + 0.25, '#8f9490'); for (const s of [-1, 1]) for (let u = -W / 2 + 1.4; u < W / 2 - 0.6; u += 2.6) d.glass(u, 1.75, s * (D / 2 + 0.02), 1.3, 0.85, 0.06); d.glass(W / 2 + 0.02, 1.75, 0, 0.06, 0.95, D * 0.7); d.box(-W * 0.1, 0.35, D / 2 + 0.6, 1.4, 0.35, 0.9, '#8b7a62');
      if (r() < 0.4) d.box(W * 0.12, 0.65, D / 2 + 2.6, 4.2, 0.75, 1.75, of(r, ['#2a2f3a', '#c7ccd1', '#8e1b1b', '#e6e6e2', '#4a4f55']));
    },
    // a row of solar panels, tilted to the south
    solar(d, r, o) { const W = o.w; d.bar([0, 2.35, -1.75], [0, 0.75, 1.75], 0.08, '#1c2638', 4, 0.07, W); d.bar([0, 2.29, -1.75], [0, 0.69, 1.75], 0.05, '#a9adb0', 4, 0.05, W + 0.1); for (let u = -W / 2 + 1.5; u < W / 2; u += d.lite ? 12 : 4.5) { d.box(u, 0.7, -1, 0.12, 2.2, 0.12, '#9a9ea0'); d.box(u, 0.35, 1.1, 0.12, 1.2, 0.12, '#9a9ea0'); } },
    // a glasshouse
    glasshouse(d, r, o) { const W = o.w, D = o.h; d.box(0, 0.3, 0, W, 0.9, D, '#b9b4a6'); d.glass(0, 1.7, 0, W - 0.1, 2.1, D - 0.1); d.gab(0, 2.75, 0, W, 1.5, D, '#a9b8b6'); for (let u = -W / 2; u <= W / 2 + 0.1; u += d.lite ? 8 : 4) for (const s of [-1, 1]) d.box(u, 1.6, s * D / 2, 0.1, 2.4, 0.1, '#dfe3df'); for (const s of [-1, 1]) d.box(0, 2.76, s * D / 2, W, 0.12, 0.12, '#dfe3df'); },
    // logs in a stack, cut to one length
    logs(d, r, o) { const n = Math.max(3, Math.floor(o.w / 0.5)), rows = Math.max(2, Math.floor(o.hgt / 0.42)); for (let q = 0; q < rows; q++) for (let k = 0; k < n - q; k++) { const u = (k - (n - q - 1) / 2) * 0.5, e = (r() - 0.5) * 0.4; d.bar([u, 0.22 + q * 0.42, -o.h / 2 + e], [u, 0.22 + q * 0.42, o.h / 2 + e], 0.44 + r() * 0.1, of(r, ['#8a6f50', '#7b6248', '#9a7f5c', '#6d5a45']), d.lite ? 5 : 7); } },
    // a lamp post, one arm or two; a wooden pole with its cross arm; a square one of concrete
    pole(d, r, o) {
      const H = o.hgt, c = o.pk === 'wood' ? '#6a5641' : o.pk === 'conc' ? '#a7a59b' : '#8f9698'; if (o.pk === 'conc') { d.box(0, H * 0.3 - 0.3, 0, 0.3, H * 0.6 + 0.6, 0.3, c); d.box(0, H * 0.8, 0, 0.22, H * 0.4, 0.22, c); } else { d.cyl(0, H * 0.25 - 0.3, 0, o.pk === 'wood' ? 0.15 : 0.11, H * 0.5 + 0.6, c, 7); d.cyl(0, H * 0.75, 0, o.pk === 'wood' ? 0.12 : 0.075, H * 0.5, c, 7); }
      if (o.cross) { d.box(0, H - 0.45, 0, 2.2, 0.13, 0.13, c); for (const u of [-0.95, 0, 0.95]) d.cyl(u, H - 0.26, 0, 0.06, 0.24, '#c9d2cf', 6); if (o.trafo) { d.cyl(0.55, H - 1.9, 0, 0.34, 0.95, '#8d9492', 9); d.box(0, H - 1.5, 0, 1.3, 0.1, 0.1, '#6e7474'); } }
      else if (o.arm) for (let q = 0; q < o.arm; q++) { const s = q ? -1 : 1; d.bar([0, H - 0.25, 0], [s * 1.7, H + 0.2, 0], 0.07, c); d.box(s * 1.95, H + 0.2, 0, 0.75, 0.13, 0.3, '#c9ccc9'); } else { d.box(0, H - 0.1, 0, 0.7, 0.35, 0.25, '#596063'); d.box(0, H - 0.75, 0, 0.45, 0.3, 0.3, '#c5c8c6'); }
    },
  };
  // the wires between the poles, hanging: three to a line, as three-sided threads
  function wires(tr, X, add) {
    const S = tr.s12; if (!S.wires.length || X.lite) return; const { THREE } = X, p = [], n = [], ix = [], q = new THREE.Vector3(), u = new THREE.Vector3(), v = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0); let k = 0;
    for (const [a, b] of S.wires) { const A = S.poles[a], B = S.poles[b], ya = Tracks.groundAt(tr, A.x, A.y) + A.H - 0.15, yb = Tracks.groundAt(tr, B.x, B.y) + B.H - 0.15, l = Math.hypot(B.x - A.x, B.y - A.y), nx = -(B.y - A.y) / l, nz = (B.x - A.x) / l; for (const o of [-0.95, 0, 0.95]) for (let e = 0; e <= 7; e++) { const t = e / 7, y = ya + (yb - ya) * t - l * 0.024 * 4 * t * (1 - t); q.set(A.x + (B.x - A.x) * t + nx * o, y, A.y + (B.y - A.y) * t + nz * o); u.set(nx, 0, nz); v.copy(up); for (let c = 0; c < 3; c++) { const an = c * 2.0944, cu = Math.cos(an), cv = Math.sin(an); p.push(q.x + (u.x * cu) * 0.022, q.y + cv * 0.022, q.z + (u.z * cu) * 0.022); n.push(u.x * cu, cv, u.z * cu); } if (e) for (let c = 0; c < 3; c++) { const i0 = k - 3 + c, i1 = k - 3 + (c + 1) % 3; ix.push(i0, i1, i0 + 3, i1, i1 + 3, i0 + 3); } k += 3; } }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(n, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(k * 2), 2)); g.setIndex(ix); g.computeBoundingSphere();
    add(g, X.dark, { cast: false, far: 420 });
  }
  function* ground(tr, X, add) {
    if (F1.R3Site && !F1.R3Site.THING.hall) Object.assign(F1.R3Site.THING, THINGS);
    const L = yield* pavedGeo(tr, X), m = pavedMat(X, sandy(tr) ? 1 : 0); for (const g of L) add(g, m, { receive: true, cast: false, far: 1500 });
    wires(tr, X, add);
  }
  // what js/r3-siteplan.js houses() draws for this layout: buildings, containers, stalls, poles
  function decor(tr) {
    const S = tr.s12, out = S.houses.map(h => ({ type: 'house', x: h.x, y: h.y, w: h.w, h: h.h, a: h.a, hgt: h.hgt, kind: h.kind, seed: h.seed, r: Math.hypot(h.w, h.h) / 2 }));
    S.poles.forEach((p, k) => out.push({ type: 'house', x: p.x, y: p.y, w: 0.5, h: 0.5, a: p.a, hgt: p.H, kind: 'pole', pk: p.kind, arm: p.arm, cross: p.cross, trafo: p.cross && k % 5 === 2, seed: k, r: 0.6 })); return out;
  }
  // the kit's things: cabins, lorries, tents, blocks, merged by squares of 240 m
  function* propsG(root, tr, GFX, X) {
    const K = F1.Kit, S = tr.s12; if (!K) return []; const L = [];
    for (const o of S.props) { if (!K.use(GFX, o.a, tr)) continue; const z = o.a === 'marquee' ? 6 : 2.4, c = Math.cos(o.h), s = Math.sin(o.h); let y = 1e9; for (const [u, v] of [[0, 0], [z, 1], [-z, 1], [z, -1], [-z, -1]]) y = Math.min(y, Tracks.groundAt(tr, o.x + u * c - v * s, o.y + u * s + v * c)); L.push({ a: o.a, x: o.x, y: y + 0.01, z: o.y, h: K.heading(c, s), s: o.s, v: o.v, c: o.c ? new X.THREE.Color(o.c) : undefined }); }
    return yield* K.mergeG(root, L, { cell: 240, lod: [45, 140], far: GFX.countryside === 'simple' ? 420 : 900, ad: X.ad });
  }

  F1.R3Surround = { walls, backAt, ground, propsG, decor };
})(typeof window !== 'undefined' ? window : globalThis);
