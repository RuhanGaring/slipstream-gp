// Trees grown by tools/eztree/gen3.mjs (2026-12-22, owner: "I want full AAA level trees") into assets/trees3.bin, with
// their atlas assets/trees3_c.webp and assets/trees3_n.webp (tools/eztree/atlas8.py). Sixteen variants: oak (large,
// young), beech, ash, lime, a tall narrow hornbeam; Norway spruce (large, young), fir, Scots pine; three bushes; three date palms.
// A tree is a trunk with root flare, limbs, clump branches and twigs, and its leaves are cards that each hold a whole
// small branch: hundreds of scanned leaves (CC0) of their real 6 to 11 cm, grown in three dimensions and seen at every
// slant, cut to the picture's outline. Each vertex knows how much sky it sees through the crown's own leaves (its
// colour), each texel how deep it lies in its branch (the detail map), so a crown has a dark heart and lit clumps.
// Each variant (unit height, base at the origin) has two models sharing one vertex set, and a picture:
//   full  the whole tree (7 to 16 thousand triangles; a bush about 1100), within R1 of the camera
//   mid   half the cards, a little larger, and the main limbs (700 to 1500; a bush about 110), out to R2
//   cast  the mid model with a thinner trunk, only ever drawn into the shadow maps
//   the impostor (impBuild) beyond R2, in the circuit's tiles
// The near and mid models are two rings that follow the camera, their instances refilled from a 50 m grid of all the
// circuit's trees whenever the camera has moved a few metres (ringUpdate).
//
// Edges (ezCover): a leaf's coverage of a pixel is written as that share of the pixel's MSAA samples (gl_SampleMask,
// OES_sample_variables), so crowns are lacy and soft against the sky instead of cut paper or dots, and the scene's
// alpha stays free for the sun share (js/r3-shaders.js). The hand-over between two models shares the samples out the
// same way, each sample drawn by exactly one of them. Without the extension, or without MSAA, whole pixels are cut.
//
// Cost: the rings are drawn twice. First only their depth and coverage (material 'pre', one texture read a layer),
// then the lit leaves, which write no depth: the depth test turns the layers behind the seen one away before they are
// shaded, so the light, the shadow map's taps and the sky probe are worked out about once a pixel. (Not with an EQUAL
// test: the two programs' depths differ in the last bits, invariant or not, and the sky showed through a crown in
// pinholes. The lit pass cuts its own holes again and stands a few of the depth's smallest steps nearer.)
// If the bake cannot be loaded (file://, a failed request) the game keeps js/r3-modeltree.js.
(function (G) {
  'use strict';
  const F1 = G.F1, THREE = G.THREE;
  // (R1 45 to 32, 2026-12-22: the mid model is the full one's own cards, half of them, and holds the look from 25 m; the
  // full models' triangles were most of the trees' cost in a wood beside the track. The bands are wide enough that a
  // car at 80 m/s crosses one in a tenth of a second or more)
  const E = { ok: false, R1: 32, B1: 8, R2: 125, B2: 20 };
  // (new file names with new contents: the BC7 copies are kept in the browser by name)
  const FILES = ['assets/trees3.bin', 'assets/trees3_c.webp', 'assets/trees3_n.webp'];
  // (the leaf detail map also comes ready packed: its four channels have nothing to do with each other, which took a
  // browser some six minutes to pack. Only one of the two copies is downloaded)
  const PACKN = 'assets/trees3_n.bc7z', ships = () => !!(F1.BC7 && F1.BC7.ships());
  if (F1.Offline && F1.Offline.unused) F1.Offline.unused(p => (p === PACKN || p === FILES[2]) && p !== (ships() ? PACKN : FILES[2]));
  let data = null, atlas = null, loadP = null;
  const U = { uEzR: { value: new THREE.Vector4(E.R1, E.B1, E.R2, E.B2) }, uEzT: { value: 0 }, uEzF: { value: 0 }, uEzCam: { value: new THREE.Vector4(0, 0, 0, 56) }, uEzTrans: { value: 0.15 }, uEzFog: { value: new THREE.Vector2(3000, 0.5) } };
  // (uEzFog: the woods' own extra fade toward the haze, over the scene's fog: distance scale and most of
  // it. At 1400 m and 0.75 a TV camera's woods a couple of hundred metres off came out milky behind a
  // crisp fence; the far ring still melts into the backdrop)
  // (uEzTrans: sunlight through the leaves toward the sun. A leaf passes some 10 to 20 per cent; at
  // 0.45, on every leaf of the crown, the inner ones too, a tree against a low sun glowed lime from
  // edge to edge where a photograph shows it dark with a lit rim)
  E.U = U;
  // Low and below (js/r3-shaders.js LITE): the same trees, drawn once instead of twice, the mid model from the camera on
  // (the full one is ten times its triangles) and the pictures from 80 m, where a frame of them is as fine as the screen;
  // the leaves lit at their corners and shaded in the pixel by their own detail map.
  const RING = { full: [32, 8, 125, 20], lite: [-1, 1, 80, 14] };
  E.lite = false;
  E.setLite = on => {
    on = !!on; if (E.lite === on) return; E.lite = on;
    [E.R1, E.B1, E.R2, E.B2] = on ? RING.lite : RING.full; U.uEzR.value.set(E.R1, E.B1, E.R2, E.B2);
    for (const k in mats) { const m = mats[k]; m.needsUpdate = true; if (k === 'near' || k === 'mid') { m.depthWrite = on; m.polygonOffset = !on; } }
    const S = E.S; if (S) S.last = null;
  };

  async function unpack(blob) {
    const head = new Uint8Array(await blob.slice(0, 2).arrayBuffer());
    if (head[0] !== 0x1f || head[1] !== 0x8b) return blob.arrayBuffer();
    return new Response(blob.stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
  }
  function parse(buf) {
    const dv = new DataView(buf), hl = dv.getUint32(0, true), head = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 4, hl)));
    const base = 4 + hl, out = { broad: [], fir: [], bush: [], palm: [] };
    for (const e of head) {
      const view = (T, k) => new T(buf, base + e[k][0], e[k][1]);
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(view(Float32Array, 'p'), 3));
      g.setAttribute('normal', new THREE.BufferAttribute(view(Int8Array, 'n'), 3, true));
      g.setAttribute('uv', new THREE.BufferAttribute(view(Uint16Array, 'u'), 2, true));
      g.setAttribute('color', new THREE.BufferAttribute(view(Uint8Array, 'c'), 3, true));
      g.setAttribute('aW', new THREE.BufferAttribute(view(Uint8Array, 'w'), 1, true));
      const with_ = idx => { const s = new THREE.BufferGeometry(); for (const n in g.attributes) s.setAttribute(n, g.attributes[n]); s.setIndex(new THREE.BufferAttribute(idx, 1)); s.computeBoundingSphere(); return s; };
      (out[e.kind] || (out[e.kind] = [])).push({ name: e.name, aspect: e.aspect, h: e.h, full: with_(view(Uint16Array, 'i')), mid: with_(view(Uint16Array, 'mid')), cast: with_(view(Uint16Array, 'cast')) }); { const l = out[e.kind], v = l[l.length - 1]; v.far = v.mid; }
    }
    return out;
  }
  // fetched (and kept for offline play) while the game boots; never throws
  E.load = () => loadP || (loadP = (async () => {
    try {
      if (!/^https?:$/.test(location.protocol) || typeof DecompressionStream !== 'function' || !(F1.Offline && F1.Offline.get)) return;
      const plainN = () => F1.Offline.get(FILES[2]).then(async b => { const t = await texOf(b, false); if (F1.BC7) F1.BC7.upgrade(t, FILES[2], b, false); return t; });
      const [bin, img, leafN] = await Promise.all([F1.Offline.get(FILES[0]).then(unpack), F1.Offline.get(FILES[1]),
        ships() ? F1.BC7.shipped(dressed(new THREE.Texture(), false), FILES[2], PACKN).catch(e => { console.warn('leaf map', e); return plainN(); }) : plainN()]);
      data = parse(bin);
      atlas = await texOf(img, true); LF.uLeafN.value = leafN;
      // (a quarter of the video memory: BC7, js/bc7.js, made in the background the first time and kept in the browser)
      if (F1.BC7) F1.BC7.upgrade(atlas, FILES[1], img, true);
      E.ok = !!(data.broad.length && data.fir.length);
    } catch (e) { console.warn('Slipstream: EZ trees unavailable, using the modelled ones', e); E.ok = false; }
  })());
  // (rows as they are in the file, v down: a compressed copy cannot be flipped. The alpha is averaged down the mips as
  // it is: a small leaf's true share of the pixel, which ezCover turns into samples)
  async function texOf(blob, srgb) {
    const bm = await createImageBitmap(blob, { premultiplyAlpha: 'none', colorSpaceConversion: 'none' }), t = dressed(new THREE.Texture(bm), srgb);
    t.generateMipmaps = true; t.needsUpdate = true; return t;
  }
  function dressed(t, srgb) {
    t.flipY = false; t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace; t.anisotropy = srgb ? 4 : 2;
    t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; return t;
  }
  // (the studio's tree lab, E:/f1/env/studio/treelab.py: a new bake swapped into the running game,
  // the same geometry objects given the new attributes and indices, so every ring and tile mesh
  // draws it at once, with no reload. Never called by the game itself.)
  // (a bake with another number of variants replaces the set whole: it shows from the next track build,
  // sc load TRACK TOD force. imgN: the leaf detail map, optional)
  E.swap = async (bin, img, imgN) => {
    if (!data) return 'no trees';
    let same = true;
    if (bin) {
      const nd = parse(await unpack(new Blob([bin]))), KS = ['broad', 'fir', 'bush', 'palm'];
      same = KS.every(k => (nd[k] || []).length === (data[k] || []).length);
      if (same) for (const kind of KS) nd[kind].forEach((v, i) => { const o = data[kind][i];
        for (const key of ['full', 'mid', 'cast']) { const a = o[key], b = v[key]; a.dispose(); for (const n in a.attributes) a.deleteAttribute(n); for (const n in b.attributes) a.setAttribute(n, b.attributes[n]); a.setIndex(b.index); a.boundingSphere = b.boundingSphere; }
        o.aspect = v.aspect; });
      // (a drawn mesh has a geometry of its own on the model's buffers, js/render3d.js ownGeometry)
      if (same) F1.R3.scene.traverse(m => { const w = m.geometry, g = w && w.r3base; if (g && g.attributes.aW && w.index !== g.index) { w.dispose(); w.index = g.index; w.attributes = Object.assign({}, g.attributes); } });
      if (!same) { data = nd; IMP.built = 0; }
    }
    if (img) { atlas = await texOf(new Blob([img]), true); for (const k in mats) if (mats[k].map) mats[k].map = atlas; for (const k in deps) deps[k].map = atlas; }
    if (imgN) LF.uLeafN.value = await texOf(new Blob([imgN]), false);
    if (E._r && IMP.built > 0) E.impBuild(E._r);
    return same ? 'swapped' : 'replaced (reload the track)';
  };
  E.variants = kind => (data && data[kind] || data.broad) || [];

  // ---- materials, one per ring: 'near' (full, inside R1), 'mid' (R1 to R2), each with its 'pre' pass; 'cast' (the
  // shadow maps, 0 to R2); 'far' (beyond R2, only if the impostors could not be made). vEzS: the two bands' blends
  // (0 inside, 1 outside)
  const VERT_PARS = 'invariant gl_Position; attribute float aW; uniform vec4 uEzCam; uniform vec4 uEzR; uniform float uEzT; varying vec2 vEzS; varying vec3 vEzV; flat varying float vEzH;';
  // each ring holds the trees of its span; in a hand-over band each of a pixel's samples goes to one of the two, by its
  // threshold q: the outer model takes those under the blend, the inner one the rest
  const CUT = {
    near: 'if (d > uEzR.x) transformed = vec3(0.0);',
    mid: 'if (d < uEzR.x - uEzR.y || d > uEzR.z) transformed = vec3(0.0);',
    // (measured from the view's camera, uEzCam: in the shadow pass cameraPosition is the shadow's own camera, up to 260 m
    // off toward the sun, and by it nearly every tree was cut: with a low sun none threw a shadow, on the road or on its
    // own crown, which glowed lime from edge to edge against the light. The casters thin out to nothing at uEzCam.w: a
    // crown between a low sun and the camera fills the near map with its cards, and with every tree to R2 that cost
    // 2 to 3 ms at 17:00, against a half for these)
    cast: 'vEzS.y = 1.0 - smoothstep(uEzCam.w * 0.68, uEzCam.w, length(tc.xz - uEzCam.xz)); if (vEzS.y <= 0.0) transformed = vec3(0.0);',
    far: 'if (d < uEzR.z - uEzR.w) transformed = vec3(0.0);',
  };
  const SPAN = { near: 'vEzS.x, 1.01', mid: 'vEzS.y, vEzS.x', cast: '0.0, 1.01', far: '-0.01, vEzS.y', imp: '-0.01, vEzS.y' };
  // (vEzH: a number of its own for each triangle and tree, so that two leaves one behind the other cover different
  // samples of a pixel: with the same ones, a crown's layers never closed and the sky came through as white grain)
  const PROJ = '#include <project_vertex>\n  vEzV = mvPosition.xyz; vEzH = fract(float(gl_VertexID) * 0.618034 + float(gl_InstanceID) * 0.381966);';
  const vert = (kind, flutter) => [
    '#include <begin_vertex>',
    '#ifdef USE_INSTANCING',
    '  {',
    '    vec3 tc = (modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz;',
    '    float d = length(tc.xz - cameraPosition.xz);',
    '    vEzS = vec2(smoothstep(uEzR.x - uEzR.y, uEzR.x, d), smoothstep(uEzR.z - uEzR.w, uEzR.z, d));',
    '    ' + CUT[kind],
    // wind: the whole crown leans and comes back in slow gusts, each leaf card flutters a little;
    // trunk vertices (aW 0) stay put. In the model's unit-height space (the instance scales it).
    // (the far ring keeps only the slow lean: its cards are too few and too far for a flutter to read)
    '    float ph = tc.x * 0.071 + tc.z * 0.053, w = aW * 1.5 * position.y;',
    '    float g = 0.6 + 0.4 * sin(uEzT * 0.37 + ph * 0.5);',
    '    transformed.x += w * 0.011 * g * sin(uEzT * 1.3 + ph);',
    '    transformed.z += w * 0.008 * g * sin(uEzT * 1.07 + ph * 1.3);',
    // (each limb its own sway on top, 2026-12-18: the bake's wind weight grows from the trunk out along the
    // limbs to the twig tips, and a field a limb long in the model's space moves each limb and its twigs
    // together, out of step with the next, as a crown does in a breeze)
    '    { float wb = aW * aW * g; vec3 q = position * 9.0;',
    '      transformed.x += wb * 0.0045 * sin(uEzT * 2.1 + q.x + q.y * 0.7 + ph);',
    '      transformed.z += wb * 0.0045 * sin(uEzT * 1.8 + q.z + q.y * 0.6 + ph * 1.7);',
    '      transformed.y += wb * 0.002 * sin(uEzT * 2.5 + q.x * 0.8 + q.z + ph); }',
    flutter && kind !== 'far' ? '    transformed += normal * aW * 0.0035 * sin(uEzT * 6.3 + position.x * 41.0 + position.z * 37.0 + ph);' : '',
    '  }',
    '#endif',
  ].join('\n');
  const FRAG_PARS = 'uniform vec4 uEzCam; varying vec2 vEzS; varying vec3 vEzV; flat varying float vEzH; uniform float uEzF; uniform float uEzTrans; uniform vec2 uEzFog; uniform vec2 uTNight; uniform vec4 uTHue;';
  // ezCover(a, lo, hi): a the leaf's share of the pixel, lo..hi the share of the samples this model may draw (SPAN)
  const COVER = [
    // (a plain hash: the woven pattern of the usual dither showed as a halftone over a thin card against the sky)
    'float ezDither(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031 + uEzF * 0.618034); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }',
    'void ezCover(float a, float lo, float hi, float seed) {',
    '  float q = ezDither(gl_FragCoord.xy);',
    '#ifdef EZ_SMASK',
    '  int N = gl_NumSamples;',
    '  if (N > 1) {',
    '    float fn = float(N), h = ezDither(gl_FragCoord.xy + seed * 97.0); int k = int(floor(a * fn + 0.5 + (h - 0.5) * 0.5)), o = int(fract(h * 7.0 + seed) * fn), m = 0;',
    '    for (int s = 0; s < 8; s++) { if (s >= N) break; float t = fract(q + float(s) / fn); if (((s + o) % N) < k && t >= lo && t < hi) m |= 1 << s; }',
    '    if (m == 0) discard;',
    '    gl_SampleMask[0] = m; return;',
    '  }',
    '#endif',
    // (no MSAA: whole pixels, their number the leaf's share, so a far crown neither closes up nor thins out)
    '  if (a < 0.2 + 0.4 * ezDither(gl_FragCoord.xy + seed * 97.0) || q < lo || q >= hi) discard;',
    '}'].join('\n');
  // a texel's true share of the pixel, from the atlas at its size on screen (read a little sharper than the mips would
  // have it: the samples average it again); up close, where a texel covers pixels, the leaf's edge is drawn a pixel wide.
  // A card seen edge on shows its picture smeared to streaks and fades (never the bark: the lower right of the atlas, the dead palm leaf's strip there left out)
  const ALPHA = [
    'bool ezBark(vec2 uv) { return uv.x > 0.5 && uv.y > 0.4 && abs(uv.y - 0.85) > 0.05; }',
    'float ezAlpha(float a, vec2 uv) {',
    '  if (ezBark(uv)) return 1.0;',
    '#ifdef R3_LITE',
    '  return clamp(a * 1.12, 0.0, 1.0);',
    '#else',
    '  vec2 tx = uv * vec2(2048.0, 2560.0), dx = dFdx(tx), dy = dFdy(tx); float lod = 0.5 * log2(max(max(dot(dx, dx), dot(dy, dy)), 1e-6));',
    '  float s = clamp((a - 0.45) / max(fwidth(a), 0.05) + 0.5, 0.0, 1.0);',
    '  a = mix(s, clamp(a * 1.12, 0.0, 1.0), smoothstep(-0.5, 1.5, lod));',
    '  vec3 g = normalize(cross(dFdx(vEzV), dFdy(vEzV)));',
    '  return a * smoothstep(0.12, 0.42, abs(dot(g, normalize(vEzV))));',
    '#endif',
    '}'].join('\n');
  // ---- the leaves' own light (2026-12-17, owner: "flawlessly reacts to lighting"), one model for every ring
  // and the impostors, so a tree looks the same at 20 m and at 400 m:
  //  - the crown's bent normal is kept on both faces of a card (three turns it over on a card's back, which lit
  //    half of every crown from inside out: the near-black patches);
  //  - sun: wrapped diffuse on the crown's rounded normal (light creeps round a crown, it is not a hard ball),
  //    times the cascades' shadow, which also holds the crown's shade on its own inner leaves;
  //  - the hot spot: a crown seen with the sun behind the camera brightens (its leaves hide their own shadows);
  //  - light through the leaves, toward the sun: yellow-green, and only where sunlight reaches the leaf (the
  //    shadow), so a crown against a low sun gets a glowing rim and a dark heart, as in a photograph;
  //  - sky and bounce light on the rounded normal, held back by the crown's depth (the bake's occlusion, which
  //    no longer darkens the sun's share as well);
  //  - past the cascades (and on every impostor) the crown's own shade is estimated from the same occlusion;
  //  - rain: darker, glossier leaves.
  // (light through a leaf is gold more than green: at 1.25, 1.3, 0.55 of the leaf's own colour, the sun of the last hours, orange itself, came out lime)
  // uLf: x wrap, y light through the leaves (a leaf passes a little over half of what it reflects; at 0.85 every wood
  // against a low sun stood lime yellow), z its focus, w the hot spot. uLf2: x sky gain, y sun on the
  // occluded leaves (estimate), z direct occlusion share, w wet.
  // (uLf2.x 1.9, 2026-12-21: the scene's shade light scale (F7 ambK, 0.53) multiplies the leaves' sky light too, on
  // top of their own occlusion (lfAO), and under overcast, where the sky is all the light there is, crowns stood as
  // black cut-outs at 0.01 to 0.03 of the sky's brightness: F1 26 at Spa shows 0.09 to 0.16, and a crown of leaves
  // of albedo 0.2 seeing about half the sky works out near 0.08. 1.9 undoes the 0.53 on the leaves alone; now set every frame as 1 / ambK, see below.)
  // (z 0.65 to 0.25, 2026-12-22: the crown's own shade comes from the shadow map now that its casters are drawn
  // (CUT.cast); what is left is the shade leaves throw on each other inside one card)
  const LF = { uLf: { value: new THREE.Vector4(0.25, 0.55, 3.0, 0.22) }, uLf2: { value: new THREE.Vector4(1, 0.8, 0.25, 0) },
    uLeafN: { value: flatN() }, uLfN: { value: new THREE.Vector2(1, 0) }, uLfEnv: { value: null }, uLfEnvK: { value: 0 }, uLfCube: { value: new THREE.Vector3(1 / 768, 1 / 512, 7) } };
  // (uLeafN: the atlas's leaf detail, assets/eztrees_n.webp: each leaf's own normal in rgb, how much light its blade
  // lets through in a; a flat stand-in until it loads. uLfN.x how far a leaf's normal turns the crown's (0: no detail map read), uLfN.y the mip alpha keep)
  function flatN() { const t = new THREE.DataTexture(new Uint8Array([128, 128, 255, 196]), 1, 1); t.needsUpdate = true; return t; }
  E.LF = LF; E.ENVK = 0.6;
  // (the sky's light from the scene's own probe (scene.environment, three's PMREM cube in a 2D layout), its
  // roughest level, as the near ring's old Standard material had it: under cloud the sky is most of the light, and
  // the hemisphere light alone left a fir in the rain black.)
  // The sky probe's layout (texel width, height, top mip) as uniforms, set from the live environment each frame
  // (ringUpdate). (2026-12-20: it was baked into the shader as defines at the first compile, and the trees' sky light
  // switched off (uLfEnvK 0) whenever the next circuit's probe had another size, 512 against 1024: every crown then
  // had no sky light at all, its shade side black and whole trees near black under overcast, where F1 26 at Spa
  // shows crowns at 0.09 to 0.16 of the sky's brightness and ours measured 0.007 to 0.09.)
  const cubeOf = h => { const mm = Math.log2(h) - 2; return [1 / (3 * Math.max(Math.pow(2, mm), 112)), 1 / h, mm]; };
  const ENV_PARS = () => [
    '#ifndef ENVMAP_TYPE_CUBE_UV',
    '#define ENVMAP_TYPE_CUBE_UV',
    'uniform vec3 uLfCube;',
    '#define CUBEUV_TEXEL_WIDTH uLfCube.x',
    '#define CUBEUV_TEXEL_HEIGHT uLfCube.y',
    '#define CUBEUV_MAX_MIP uLfCube.z',
    '#include <cube_uv_reflection_fragment>',
    '#endif',
    'uniform sampler2D uLfEnv; uniform float uLfEnvK;'].join('\n');
  const LF_PARS = [
    'uniform vec4 uLf; uniform vec4 uLf2; uniform sampler2D uLeafN; uniform vec2 uLfN; float lfAO = 1.0; float lfEst = 0.0; float lfTh = 0.77;',
    '#define R3_LEAF_AO lfAO', // (the floodlights' fill, js/r3-shaders.js, is held back by it too)
    'void RE_Direct_Leaf( const in IncidentLight directLight, const in vec3 geometryPosition, const in vec3 geometryNormal, const in vec3 geometryViewDir, const in vec3 geometryClearcoatNormal, const in LambertMaterial material, inout ReflectedLight reflectedLight ) {',
    '  float ndl = dot( geometryNormal, directLight.direction );',
    '  float wrap = max( ( ndl + uLf.x ) / ( 1.0 + uLf.x ), 0.0 );',
    '  float vl = dot( geometryViewDir, directLight.direction );',
    '  float hv3 = max( vl, 0.0 ); hv3 *= hv3 * hv3; float hot = 1.0 + uLf.w * hv3 * hv3;',
    // (the crown's own shade where no shadow map holds it: leaves deep in the crown and on its far side)
    // (uLf2.y: what reaches a crown's outer leaves with no shadow map, the neighbours' shade included; matched to the
    // mid ring's mean at 120 and 300 m, E:/f1/env/studio/lvl.py)
    // (at night the key is the floodlights, whose shadow the cascades soften to half: a crown would light evenly
    // through, so its own depth darkens the key fully and the shade estimate holds most of its inside)
    '  float est = max( lfEst, uFloodOn * 0.75 );',
    // (sharp: a crown's outer clumps stand in full sun with the hollows between them dark, as the shadow map draws them
    // nearer by; an even two fifths everywhere left the far trees flat)
    '  float self = mix( 1.0, uLf2.y * mix( 0.1, 1.0, smoothstep( 0.4, 0.95, lfAO ) ) * smoothstep( -0.35, 0.45, ndl ), est );',
    '  float dirAO = mix( 1.0, lfAO, mix( uLf2.z, 1.0, uFloodOn ) );',
    '  float th = pow( max( -vl, 0.0 ), uLf.z ) * uLf.y * smoothstep( 0.2, 0.8, lfAO ) * ( 0.35 + 0.65 * smoothstep( -0.6, 0.2, -ndl ) ) * lfTh * 1.3;',
    '  vec3 irr = directLight.color * self;',
    '  reflectedLight.directDiffuse += irr * ( wrap * hot * dirAO * BRDF_Lambert( material.diffuseColor ) + th * BRDF_Lambert( material.diffuseColor * vec3( 1.32, 1.18, 0.6 ) ) );',
    // (rain: a thin water film's glint, broad on the crown's rounded normal)
    '  if ( uLf2.w > 0.0 ) { vec3 hv = normalize( directLight.direction + geometryViewDir );',
    '    reflectedLight.directSpecular += irr * uLf2.w * 0.12 * pow( max( dot( geometryNormal, hv ), 0.0 ), 24.0 ) * wrap; }',
    '}',
    'void RE_IndirectDiffuse_Leaf( const in vec3 irradiance, const in vec3 geometryPosition, const in vec3 geometryNormal, const in vec3 geometryViewDir, const in vec3 geometryClearcoatNormal, const in LambertMaterial material, inout ReflectedLight reflectedLight ) {',
    '  vec3 sky = uLfEnvK > 0.0 ? PI * textureCubeUV( uLfEnv, normalize( ( vec4( geometryNormal, 0.0 ) * viewMatrix ).xyz ), 1.0 ).rgb * uLfEnvK : vec3( 0.0 );',
    '  reflectedLight.indirectDiffuse += ( irradiance + sky ) * BRDF_Lambert( material.diffuseColor ) * lfAO * uLf2.x',
    // (an impostor's normals are its picture's front layer, turned a little more to the sky than the leaves behind:
    // its sky light matched to the models' by uImpK.y, lvl.py)
    '#ifdef EZ_IMP',
    '    * uImpK.y',
    '#endif',
    '  ;',
    '}',
    '#undef RE_Direct',
    '#undef RE_IndirectDiffuse',
    '#define RE_Direct RE_Direct_Leaf',
    '#define RE_IndirectDiffuse RE_IndirectDiffuse_Leaf',
  ].join('\n');
  // ---- impostors (2026-12-13, owner: "i want a full tree overhaul"): beyond the mid ring every tree is
  // one card facing the camera, showing the full model as seen from that side: pictures of each variant
  // from 16 directions round it at two heights (level and 35 degrees down), baked on the GPU at load
  // from the same models and atlas (impBuild), colour (as its square root, for 8 bits in the darks) in
  // one texture and the crown's bent normals in another, so the card is lit by the scene's own sun, sky
  // and floodlights like the near trees. Neighbouring directions cross-fade; the two heights trade by
  // dither. The old far model (a few grown cards, about 118 triangles) read as a spray of loose leaf
  // blobs from the track.
  const IMPU = { uImpA: { value: null }, uImpN: { value: null }, uImpG: { value: new THREE.Vector3(16, 1, 35 * Math.PI / 180) }, uImpK: { value: new THREE.Vector4(0.38, 0.85, 0.68, 0) } };
  // (uImpK: the card's direct light with a high sun (x) and a low one (z), and its sky light (y). A crown shades most of its own leaves from the sun, which
  // the near and mid models get from the shadow map and a flat card cannot: matched to them by eye and
  // by mean brightness at the hand-over, E:/f1/env/studio/lvl.py)
  E.IMPU = IMPU;
  const IMP_VPARS = 'attribute vec4 aImp; uniform vec3 uImpG; varying vec2 vImpUv; varying vec4 vImpF; varying vec3 vImpX; varying vec3 vImpY; varying vec3 vImpZ; varying float vImpRow;';
  const IMP_VERT = [
    '#include <begin_vertex>',
    '#ifdef USE_INSTANCING',
    '  {',
    '    mat4 IM = modelMatrix * instanceMatrix;',
    '    float sx = length(IM[0].xyz), sy = length(IM[1].xyz), sz = length(IM[2].xyz);',
    '    vec3 C = (IM * vec4(0.0, 0.5, 0.0, 1.0)).xyz, V = normalize(cameraPosition - C);',
    '    float d = length(C.xz - cameraPosition.xz);',
    '    vEzS = vec2(smoothstep(uEzR.x - uEzR.y, uEzR.x, d), smoothstep(uEzR.z - uEzR.w, uEzR.z, d));',
    '    vec3 R = normalize(cross(vec3(0.0, 1.0, 0.0), V)), Up = cross(V, R);',
    '    vec3 P = C + R * position.x * aImp.y * sx + Up * position.y * aImp.z * sy;',
    '    transformed = d < uEzR.z - uEzR.w ? vec3(0.0) : (inverse(IM) * vec4(P, 1.0)).xyz;',
    '    vImpX = IM[0].xyz / sx; vImpY = IM[1].xyz / sy; vImpZ = IM[2].xyz / sz;',
    '    float az = atan(dot(V, vImpZ), dot(V, vImpX)), el = asin(clamp(dot(V, vImpY), -1.0, 1.0));',
    '    float fa = fract(az / 6.2831853) * uImpG.x, i0 = floor(fa);',
    // (two pictures only over the middle of the turn between them: blended all the way, a crown's leaves lost half their contrast)
    '    vImpF = vec4(i0, mod(i0 + 1.0, uImpG.x), smoothstep(0.3, 0.7, fa - i0), clamp(el / uImpG.z, 0.0, 1.0));',
    '    vImpUv = position.xy * 0.5 + 0.5; vImpRow = aImp.x;',
    '  }',
    '#endif',
  ].join('\n');
  const IMP_FPARS = 'uniform vec4 uImpK; uniform sampler2D uImpA; uniform sampler2D uImpN; uniform vec3 uImpG; varying vec2 vImpUv; varying vec4 vImpF; varying vec3 vImpX; varying vec3 vImpY; varying vec3 vImpZ; varying float vImpRow;';
  const IMP_MAP = [
    // (the frame cells: a column per direction, a row per height; the alpha kept up as the mips
    // shrink, or a distant tree would thin to nothing)
    '  float impRow = vImpRow + (ezDither(gl_FragCoord.yx) < vImpF.w ? 1.0 : 0.0);',
    '  vec2 impU0 = vec2((vImpF.x + vImpUv.x) / uImpG.x, (impRow + vImpUv.y) / uImpG.y), impU1 = vec2((vImpF.y + vImpUv.x) / uImpG.x, impU0.y);',
    // (the mip level read no further than 3, a frame 16 px across, and the alpha kept up by at most a half: past that a
    // frame's whole square averages to a faint alpha the boost turned solid, and a far tree (seen from above, the far
    // forests on the ranges, js/r3-forest.js) drew as a grey-brown box, 2026-12-18)
    '  float impLod; { vec2 tsz = vec2(textureSize(uImpA, 0)), dx = dFdx(impU0 * tsz), dy = dFdy(impU0 * tsz); impLod = max(0.0, 0.5 * log2(max(dot(dx, dx), dot(dy, dy)))); }',
    '  impLod = clamp(impLod - 0.5, 0.0, 3.0); vec4 impA0 = textureLod(uImpA, impU0, impLod), impA1 = textureLod(uImpA, impU1, impLod);',
    // (premultiplied: the frames are cleared to nothing, so a mip's colour at the edge is the leaves' own, not a grey fringe)
    '  float impW0 = impA0.a * (1.0 - vImpF.z), impW1 = impA1.a * vImpF.z, impWs = max(impW0 + impW1, 1e-4);',
    '  { vec3 ic = (impA0.rgb * (1.0 - vImpF.z) + impA1.rgb * vImpF.z) / impWs; diffuseColor.rgb *= ic * ic; diffuseColor.a = clamp((impW0 + impW1) * 1.15, 0.0, 1.0); }',
  ].join('\n');
  const IMP_NORM = [
    // (stored round a half grey, weighted by coverage: the direction holds at any mip. In alpha the occlusion)
    '  { vec4 n0 = textureLod(uImpN, impU0, max(impLod - 1.0, 0.0)), n1 = textureLod(uImpN, impU1, max(impLod - 1.0, 0.0)); vec3 nl = mix(n0.xyz, n1.xyz, vImpF.z) * 2.0 - 1.0; lfAO = clamp(mix(n0.a, n1.a, vImpF.z), 0.1, 1.0);',
    '    vec3 nw = vImpX * nl.x + vImpY * nl.y + vImpZ * nl.z; normal = normalize((viewMatrix * vec4(nw, 0.0)).xyz + vec3(0.0, 1e-5, 0.0)); }',
  ].join('\n');
  // each leaf's own normal (the atlas's detail map) turns the crown's rounded one in the card's plane, by a frame
  // from the screen derivatives (three's getTangentFrame); lit and shaded leaf faces then break up a cluster's
  // flat tone. Its alpha, how thin the blade is, weights the light through it.
  // (light version: the leaf's tilt taken as it lies on the screen, not in the card's own plane: the cards stand every way
  // round, so it is as good a scatter of lit and shaded leaves, without the frame's four derivatives and crosses)
  const LEAFN = [
    '#ifdef R3_LITE',
    '  { vec4 ln = texture(uLeafN, vMapUv, -0.6); lfTh = ezBark(vMapUv) ? 0.0 : ln.a; lfAO *= ln.b; normal = normalize(normal + vec3((ln.xy * 2.0 - 1.0) * uLfN.x * 0.8, 0.0)); }',
    '#else',
    '  { vec4 ln = texture(uLeafN, vMapUv, -0.6); lfTh = ezBark(vMapUv) ? 0.0 : ln.a; lfAO *= ln.b;',
    '    vec3 q0 = dFdx(-vViewPosition), q1 = dFdy(-vViewPosition); vec2 s0 = dFdx(vMapUv) * vec2(1.0, -1.0), s1 = dFdy(vMapUv) * vec2(1.0, -1.0);', // (v runs down the atlas, the picture's up is -v)
    '    vec3 q1p = cross(q1, normal), q0p = cross(normal, q0), T = q1p * s0.x + q0p * s1.x, B = q1p * s0.y + q0p * s1.y;',
    '    float det = max(dot(T, T), dot(B, B)); vec2 d = (ln.xy * 2.0 - 1.0) * uLfN.x * faceDirection;',
    '    if (det > 0.0) normal = normalize(normal + (T * d.x + B * d.y) * inversesqrt(det)); }',
    '#endif',
    ''].join('\n');
  function patch(kind) {
    const imp = kind === 'imp';
    return sh => {
      Object.assign(sh.uniforms, U, LF, { uLfEnd: F1.R3Shadow ? F1.R3Shadow.U.r3ShadowEnd : { value: 0.001 } }); if (imp) Object.assign(sh.uniforms, IMPU);
      // (the vertex colour, tint and occlusion, is read inside the triangle (centroid). At a pixel's middle, which MSAA lets
      // lie outside a card seen nearly edge on, it ran on past the card's edge to many times its range, and a leaf came out
      // as a white speck in a dark crown)
      sh.fragmentShader = sh.fragmentShader.replace('#include <color_pars_fragment>', '#if defined( USE_COLOR )\ncentroid varying vec3 vColor;\n#endif');
      sh.vertexShader = '#define R3_LH 0.35\n' + VERT_PARS + (imp ? IMP_VPARS : '') + '\n' + sh.vertexShader.replace('#include <color_pars_vertex>', '#if defined( USE_COLOR ) || defined( USE_INSTANCING_COLOR )\ncentroid varying vec3 vColor;\n#endif').replace('#include <begin_vertex>', imp ? IMP_VERT : vert(kind, true)).replace('#include <project_vertex>', PROJ);
      const fs0 = imp ? sh.fragmentShader.replace('#include <map_fragment>', IMP_MAP).replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\n' + IMP_NORM) : sh.fragmentShader.replace('#include <map_fragment>', '  vec4 ezT = texture(map, vMapUv, -0.6); diffuseColor.rgb *= ezT.rgb;');
      const COV = imp ? '  ezCover(diffuseColor.a, ' + SPAN.imp + ', vEzH);\n  diffuseColor.a = 1.0;' : '  ezCover(ezAlpha(ezT.a, vMapUv), ' + SPAN[kind] + ', vEzH);';
      sh.fragmentShader = (imp ? '#define EZ_IMP\n' : '') + (SMASK ? '#define EZ_SMASK\n' : '') + FRAG_PARS + '\n' + COVER + '\n' + ALPHA + '\n' + (imp ? IMP_FPARS : '') + '\nuniform float uLfEnd;\n' + fs0
        .replace('#include <lights_lambert_pars_fragment>', '#include <lights_lambert_pars_fragment>\n' + ENV_PARS() + '\n' + LF_PARS)
        .replace('#include <alphatest_fragment>', COV)
        // (the bent normal on both faces; past the cascades, and on the impostors and the far tiles, which take no
        // shadow, the crown's shade is estimated)
        .replace('#include <normal_fragment_begin>', '#include <normal_fragment_begin>\n#ifdef DOUBLE_SIDED\n  normal *= faceDirection;\n#endif\n' + (imp ? '' : LEAFN) + (imp || kind === 'far' ? '  lfEst = 1.0;' : '  lfEst = max(smoothstep(uLfEnd * 0.8, uLfEnd, vViewPosition.z), smoothstep(uEzCam.w * 0.68, uEzCam.w, length(vEzV)));'))
        // (the bake's occlusion out of the leaf colour: it holds back the sky's light (lfAO) and only a share of the sun's;
        // the impostors keep theirs in a picture of its own. Wet leaves darker.)
        .replace('#include <color_fragment>', '#include <color_fragment>\n' + (imp ? '' : '#ifdef USE_COLOR\n  lfAO = clamp(dot(vColor, vec3(0.2126, 0.7152, 0.0722)) * 1.08, 0.1, 1.0); diffuseColor.rgb /= lfAO;\n#endif\n') + '  diffuseColor.rgb *= 1.0 - 0.18 * uLf2.w;')
        // (under floodlights: darker and greyer, as the grass, js/render3d.js applyTod; leaves lit by lamps at night
        // photograph as dark olive, not the day's green)
        // (the day's colour first, F7 Tree colour: warmth, hue turn in YIQ, saturation and brightness, as the
        // grass's lawnTune in js/r3-shaders.js; the atlas alone read as a saturated toy green)
        .replace('#include <color_fragment>', '#include <color_fragment>\n  { const vec3 LW = vec3(0.2126, 0.7152, 0.0722); vec3 c = diffuseColor.rgb; float l = dot(c, LW); vec3 cw = c * vec3(1.0 + 0.18 * uTHue.w, 1.0 + 0.02 * uTHue.w, 1.0 - 0.45 * uTHue.w); c = max(cw * l / max(dot(cw, LW), 1e-5), 0.0);\n    float a = radians(uTHue.x), cs = cos(a), sn = sin(a); vec3 q = mat3(0.299, 0.596, 0.211, 0.587, -0.274, -0.523, 0.114, -0.322, 0.312) * c; q.yz = vec2(q.y * cs - q.z * sn, q.y * sn + q.z * cs) * uTHue.y; diffuseColor.rgb = max(mat3(1.0, 1.0, 1.0, 0.956, -0.272, -1.106, 0.621, -0.647, 1.703) * q, 0.0) * uTHue.z; }\n  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(dot(diffuseColor.rgb, vec3(0.2126, 0.7152, 0.0722))), uTNight.y) * uTNight.x;')
        // a little light into the shade side (sky and grass bounce), light through the leaves toward
        // the sun, and distant woods fading toward the haze (as js/r3-modeltree.js leafPatch)
        .replace('#include <opaque_fragment>', '  outgoingLight += diffuseColor.rgb * 0.06 * lfAO * (uLiftK + uLiftF * r3FloodM());\n#include <opaque_fragment>')
        .replace('#include <dithering_fragment>', '#ifdef USE_FOG\n  gl_FragColor.rgb = mix(gl_FragColor.rgb, uFogCol, (1.0 - exp(-distance(vFogWorld, cameraPosition) / uEzFog.x)) * uEzFog.y * (1.0 - 0.6 * pow(max(dot(normalize(vFogWorld - cameraPosition), uSunDir), 0.0), 4.0)));\n#endif\n#include <dithering_fragment>');
    };
  }
  const mats = {};
  E.material = (kind, std) => {
    if (mats[kind]) return mats[kind];
    sampleMask(F1.R3 && F1.R3.renderer);
    // (alphaTest is left off: ezCover cuts the leaves.)
    if (kind === 'imp') { const m = new THREE.MeshLambertMaterial({}); m.userData.patchExtra = patch('imp'); m.userData.patchKey = 'eztree_imp'; return (mats[kind] = m); }
    if (kind === 'pre_near' || kind === 'pre_mid') {
      const r = kind.slice(4), m = new THREE.MeshBasicMaterial({ map: atlas, side: THREE.DoubleSide, colorWrite: false, fog: false, toneMapped: false });
      m.onBeforeCompile = sh => { Object.assign(sh.uniforms, U);
        sh.vertexShader = VERT_PARS + '\n' + sh.vertexShader.replace('#include <begin_vertex>', vert(r, true)).replace('#include <project_vertex>', PROJ);
        sh.fragmentShader = (SMASK ? '#define EZ_SMASK\n' : '') + 'varying vec2 vEzS; varying vec3 vEzV; flat varying float vEzH; uniform float uEzF;\n' + COVER + '\n' + ALPHA + '\n' + sh.fragmentShader.replace('#include <map_fragment>', '  ezCover(ezAlpha(texture(map, vMapUv, -0.6).a, vMapUv), ' + SPAN[r] + ', vEzH);'); };
      m.userData.patchKey = 'eztree_' + kind;
      m.customProgramCacheKey = () => 'ezPre_' + r + (SMASK ? 's' : '');
      return (mats[kind] = m);
    }
    // (every ring on the Lambert model since the leaves' own light, 2026-12-17: the same light near and far)
    const m = new THREE.MeshLambertMaterial({ map: atlas, side: THREE.DoubleSide, vertexColors: true });
    if (kind !== 'far') { m.depthWrite = E.lite; m.polygonOffset = !E.lite; m.polygonOffsetFactor = 0; m.polygonOffsetUnits = -16; }
    m.userData.patchExtra = patch(kind); m.userData.patchKey = 'eztree_' + kind;
    return (mats[kind] = m);
  };
  // The leaves' coverage goes to the GPU as a sample mask where the browser has it. The extension's line must stand
  // straight after #version, before what three.js puts there, so it is set in as the source goes to the compiler
  let SMASK = false, smGl = null;
  function sampleMask(renderer) {
    const gl = renderer && renderer.getContext(); if (!gl || smGl === gl) return;
    smGl = gl; SMASK = !G.__noSMask && !!gl.getExtension('OES_sample_variables');
    if (!SMASK) return;
    const src = gl.shaderSource.bind(gl);
    gl.shaderSource = (o, t) => src(o, t.includes('#define EZ_SMASK') ? t.replace(/^\s*#version 300 es\s*\n/, '#version 300 es\n#extension GL_OES_sample_variables : require\n') : t);
  }
  E.sampleMask = sampleMask;
  E.sampled = () => SMASK;
  // (shadows: no dissolve and no flutter; a leaf's true coverage is thinned out by a fixed pattern on the map's own
  // texels, which the filter averages to the crown's dappled shade)
  const deps = {};
  E.depth = () => {
    if (deps.cast) return deps.cast;
    const d = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, map: atlas, side: THREE.DoubleSide });
    d.onBeforeCompile = sh => { Object.assign(sh.uniforms, U); sh.vertexShader = VERT_PARS + '\n' + sh.vertexShader.replace('#include <begin_vertex>', vert('cast', false));
      sh.fragmentShader = 'varying vec2 vEzS;\n' + sh.fragmentShader.replace('#include <map_fragment>', '  { float a = texture2D(map, vMapUv).a * vEzS.y, q = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))); if (a < 0.25 + 0.4 * q) discard; }'); };
    d.customProgramCacheKey = () => 'ezDepth_cast';
    return (deps.cast = d);
  };

  // the impostor pictures, from the models now loaded (again after E.swap). Each variant's frame is an
  // orthographic view of its unit-height model, centred half way up, wide enough for its widest
  // branch and tall enough for the steeper height's view.
  // Each view is drawn four times finer than its frame, colour and normal at once, its leaves thinned to their true
  // coverage, then averaged down: a frame's edge pixels hold the share of them the crown covers, as ezCover wants it.
  const IMP = { F: 160, SS: 4, AZ: 16, EL: [0, 35], rt: null, rtN: null, built: 0, list: null };
  E.IMP = IMP;
  E.impBuild = renderer => {
    const it = E.impBuildG(renderer);
    for (;;) {
      const r = it.next();
      if (r.done) return r.value;
    }
  };
  function impTargets(W, H) {
    if (IMP.rt && IMP.rt.width === W && IMP.rt.height === H) return;
    if (IMP.rt) for (const old of [IMP.rt, IMP.rtN]) old.dispose();
    const mk = (w, h) => new THREE.WebGLRenderTarget(w, h, { depthBuffer: false, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, anisotropy: 1 });
    IMP.rt = mk(W, H);
    IMP.rtN = mk(W / 2, H / 2);
  }
  // the leaves' pictures on the card before the first drawing, each on its own
  function* sendLeavesG(renderer) {
    for (const t of [atlas, LF.uLeafN.value]) {
      if (t && t.image) renderer.initTexture(t);
      yield 'tree pictures';
    }
  }
  // (a kind of tree at a time, the renderer between two of them as it was found)
  E.impBuildG = function* (renderer) {
    if (!data || !atlas || !renderer) return false;
    const list = ['broad', 'fir', 'bush', 'palm'].flatMap(k => data[k]), F = IMP.F, W = F * IMP.AZ, H = F * IMP.EL.length * list.length, T = F * IMP.SS;
    impTargets(W, H);
    const big = new THREE.WebGLMultipleRenderTargets(T, T, 2, { depthBuffer: true, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter });
    const mB = new THREE.ShaderMaterial({ glslVersion: THREE.GLSL3, uniforms: { map: { value: atlas }, nmap: LF.uLeafN, uLfN: LF.uLfN }, vertexColors: true, side: THREE.DoubleSide,
      vertexShader: 'out vec2 vUv; out vec3 vC; out vec3 vN; out vec3 vP; void main() { vUv = uv; vC = color; vN = normal; vP = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: ['uniform sampler2D map; uniform sampler2D nmap; uniform vec2 uLfN; in vec2 vUv; in vec3 vC; in vec3 vN; in vec3 vP; layout(location = 0) out vec4 oC; layout(location = 1) out vec4 oN;',
        'float h12(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }',
        'void main() { vec4 t = texture(map, vUv, -0.5), ln = texture(nmap, vUv, -0.5); if (t.a < 0.3 + 0.4 * h12(gl_FragCoord.xy)) discard;',
        '  float ao = clamp(dot(vC, vec3(0.2126, 0.7152, 0.0722)) * 1.08, 0.1, 1.0); vec3 N = normalize(vN), q0 = dFdx(vP), q1 = dFdy(vP); vec2 s0 = dFdx(vUv) * vec2(1.0, -1.0), s1 = dFdy(vUv) * vec2(1.0, -1.0);',
        '  vec3 a = cross(q1, N), b = cross(N, q0), Tn = a * s0.x + b * s1.x, B = a * s0.y + b * s1.y; float det = max(dot(Tn, Tn), dot(B, B)); vec2 d = (ln.xy * 2.0 - 1.0) * uLfN.x * (gl_FrontFacing ? 1.0 : -1.0);',
        '  if (det > 0.0) N = normalize(N + (Tn * d.x + B * d.y) * inversesqrt(det));',
        '  oC = vec4(sqrt(max(t.rgb * vC / ao, 0.0)), 1.0); oN = vec4(N * 0.5 + 0.5, ao * ln.b); }'].join('\n') });
    // the averaging: n x n of the big view a pixel (colour: premultiplied, squared back while it is summed; normal
    // and occlusion round what an empty texel holds)
    const mD = new THREE.ShaderMaterial({ glslVersion: THREE.GLSL3, uniforms: { t: { value: null }, n: { value: 4 }, sq: { value: 1 }, o: { value: new THREE.Vector2() } }, depthTest: false, depthWrite: false,
      vertexShader: 'void main() { gl_Position = vec4(position.xy, 0.0, 1.0); }',
// (the coverage is the whole pixel's; its colour and normal are mostly its middle's, so leaves keep their contrast)
      fragmentShader: ['uniform sampler2D t; uniform int n; uniform float sq; uniform vec2 o; out vec4 c;',
        'void main() { ivec2 p = ivec2(gl_FragCoord.xy - o) * n; vec4 s = vec4(0.0); float w = 0.0, a = 0.0, hn = 0.5 * float(n - 1);',
        '  for (int y = 0; y < n; y++) for (int x = 0; x < n; x++) { vec4 v = texelFetch(t, p + ivec2(x, y), 0); vec2 e = abs(vec2(float(x), float(y)) - hn) / float(n); float k = max(e.x, e.y) < 0.26 ? 1.0 : 0.12;',
        '    if (sq > 0.5) { a += v.a; k *= v.a; s.rgb += v.rgb * v.rgb * k; } else s += v * k; w += k; }',
        '  if (sq > 0.5) { a /= float(n * n); c = vec4(w > 0.0 ? sqrt(s.rgb / w) * a : vec3(0.0), a); } else c = s / w; }'].join('\n') });
    const sc = new THREE.Scene(), cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.01, 10), mesh = new THREE.Mesh(list[0].full, mB); mesh.frustumCulled = false; sc.add(mesh);
    const scD = new THREE.Scene(), quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), mD); quad.frustumCulled = false; scD.add(quad);
    yield* sendLeavesG(renderer);
    const C = new THREE.Vector3(0, 0.5, 0), gl = renderer.getContext(), c0 = new Float32Array([0, 0, 0, 0]), c1 = new Float32Array([0.5, 0.5, 0.5, 0.6]);
    const drawKind = (v, vi) => {
      const prev = { rt: renderer.getRenderTarget(), ac: renderer.autoClear, cc: renderer.getClearColor(new THREE.Color()), ca: renderer.getClearAlpha(), sh: renderer.shadowMap.autoUpdate };
      renderer.autoClear = false; renderer.shadowMap.autoUpdate = false;
      const p = v.full.attributes.position; let r = 0; for (let k = 0; k < p.count; k++) r = Math.max(r, Math.hypot(p.getX(k), p.getZ(k)));
      const hw = r * 1.03, e1 = IMP.EL[IMP.EL.length - 1] * Math.PI / 180, hh = Math.max(0.5, 0.5 * Math.cos(e1) + hw * Math.sin(e1)) * 1.03;
      v.imp = { row: vi * IMP.EL.length, hw, hh };
      mesh.geometry = v.full; Object.assign(cam, { left: -hw, right: hw, top: hh, bottom: -hh }); cam.updateProjectionMatrix();
      IMP.EL.forEach((eD, ei) => { const e = eD * Math.PI / 180;
        for (let a = 0; a < IMP.AZ; a++) { const az = a / IMP.AZ * Math.PI * 2;
          cam.position.set(Math.cos(az) * Math.cos(e), Math.sin(e), Math.sin(az) * Math.cos(e)).multiplyScalar(4).add(C); cam.up.set(0, 1, 0); cam.lookAt(C); cam.updateMatrixWorld();
          renderer.setRenderTarget(big); renderer.clearDepth(); gl.clearBufferfv(gl.COLOR, 0, c0); gl.clearBufferfv(gl.COLOR, 1, c1); renderer.render(sc, cam);
          for (const [rt, k, f, n] of [[IMP.rt, 0, F, IMP.SS], [IMP.rtN, 1, F / 2, IMP.SS * 2]]) {
            rt.viewport.set(a * f, (v.imp.row + ei) * f, f, f); rt.scissor.copy(rt.viewport); rt.scissorTest = true;
            mD.uniforms.t.value = big.texture[k]; mD.uniforms.n.value = n; mD.uniforms.sq.value = k ? 0 : 1; mD.uniforms.o.value.set(rt.viewport.x, rt.viewport.y);
            renderer.setRenderTarget(rt); renderer.render(scD, cam);
          } } });
      renderer.setRenderTarget(prev.rt); renderer.autoClear = prev.ac; renderer.setClearColor(prev.cc, prev.ca); renderer.shadowMap.autoUpdate = prev.sh;
    };
    try {
      for (let vi = 0; vi < list.length; vi++) {
        drawKind(list[vi], vi);
        yield 'tree pictures';
      }
    } finally { // (given up half way too: they are all made again then)
      for (const made of [mB, mD, big, quad.geometry]) made.dispose();
    }
    IMPU.uImpA.value = IMP.rt.texture; IMPU.uImpN.value = IMP.rtN.texture; IMPU.uImpG.value.set(IMP.AZ, list.length * IMP.EL.length, e1of());
    for (const v of list) { const g = v.impGeo || (v.impGeo = impQuad()); const a = g.attributes.aImp; for (let k = 0; k < 4; k++) a.setXYZW(k, v.imp.row, v.imp.hw, v.imp.hh, 0); a.needsUpdate = true;
      g.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0.5, 0), Math.hypot(v.imp.hw, v.imp.hh)); }
    IMP.built++; E._r = renderer; return true;
  };
  const e1of = () => IMP.EL[IMP.EL.length - 1] * Math.PI / 180;
  function impQuad() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute([0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1], 3));
    g.setAttribute('aImp', new THREE.Float32BufferAttribute(new Float32Array(16), 4)); g.setIndex([0, 1, 2, 0, 2, 3]);
    return g;
  }
  // the pictures made ahead in steps, for a circuit built in steps (E.impOf makes them in one go otherwise)
  E.impReadyG = function* (renderer) {
    if (IMP.built) return;
    try { yield* E.impBuildG(renderer); } catch (e) {
      console.warn('Slipstream: tree impostors failed', e);
      IMP.built = -1;
    }
  };
  // the impostor card of a variant (null if the pictures could not be made: the old far model then)
  E.impOf = (v, renderer) => { if (!IMP.built) { try { E.impBuild(renderer); } catch (e) { console.warn('Slipstream: tree impostors failed', e); IMP.built = -1; } } return IMP.built > 0 ? v.impGeo : null; };
  // ---- the rings: every tree as (variant, position, matrix, colour, shrub) on a 50 m grid
  // (behind: and the trees at the camera's back, which the rear-view mirror shows, js/r3-rearview.js: its angle and the
  // same 15 degrees more)
  const COS_BEHIND = Math.cos(46 * Math.PI / 180);
  const VIEW = new THREE.Vector3(), CELL = 50, CAP = { near: 128, mid: 1024, cast: 1024 };
  // For each variant and ring a mesh of depth and coverage, drawn before the scene, and the lit one over it on the same
  // instances; and one that is only in the shadow maps (F1.R3Shadow.SHADOW_ONLY), the mid model at every range: a
  // leaf's shade a few metres off is a blur, and the full model's cards were most of what the near slice drew
  E.ringSet = (root, variants, std) => {
    const mk = (geo, mat, cap, share) => { const m = new THREE.InstancedMesh(geo, mat, 1); m.count = 0; m.frustumCulled = false; m.castShadow = false; m.receiveShadow = false;
      m.instanceMatrix = share ? share.instanceMatrix : new THREE.InstancedBufferAttribute(new Float32Array(cap * 16), 16); m.instanceMatrix.usage = THREE.DynamicDrawUsage; root.add(m); return m; };
    const ring = (kind, geo) => variants.map(v => {
      const m = mk(v[geo], E.material(kind, std), CAP[kind]); m.receiveShadow = true;
      m.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(CAP[kind] * 3), 3); m.instanceColor.usage = THREE.DynamicDrawUsage;
      m.userData.pre = mk(v[geo], E.material('pre_' + kind, std), 0, m); m.userData.pre.renderOrder = -1;
      return m;
    });
    const S = { grid: new Map(), near: ring('near', 'full'), mid: ring('mid', 'mid'), last: null, dens: 1 };
    S.cast = variants.map(v => { const m = mk(v.cast, E.material('pre_mid', std), CAP.cast); m.castShadow = true; m.customDepthMaterial = E.depth(); m.layers.set(F1.R3Shadow ? F1.R3Shadow.SHADOW_ONLY : 0); m.userData.shadowProxy = m.userData.noSplit = true; return m; });
    root.userData.ezRings = S;
    return S;
  };
  // (k, n0: the tree's place in its tile mesh and that mesh's full count, so the scenery setting's
  // thinning, which draws the first share of a tile's trees, thins the rings the same way)
  E.addTree = (S, vi, x, z, matrix, color, k, n0, shrub) => {
    const key = Math.floor(x / CELL) + ',' + Math.floor(z / CELL);
    let l = S.grid.get(key); if (!l) S.grid.set(key, l = []);
    l.push({ vi, x, z, m: matrix.elements.slice(), c: [color.r, color.g, color.b], k, n0, shrub: !!shrub });
  };
  // the rings' instances, again whenever the camera has moved 4 m (or the density changed): each
  // tree within reach goes into the ring or rings whose span (with its band) holds it
  E.ringUpdate = (root, cam, t, dens, behind) => {
    U.uEzT.value = t;
    { const env = F1.R3 && F1.R3.scene && F1.R3.scene.environment, h = env && env.image && env.image.height; LF.uLfEnv.value = env || null; LF.uLfEnvK.value = h ? E.ENVK : 0; if (h && h !== LF.uLfCube.value.__h) { LF.uLfCube.value.set(...cubeOf(h)); LF.uLfCube.value.__h = h; } }
    // (the dissolves' dither turns each frame where the TAA averages it into a smooth cross-fade; held still without)
    U.uEzF.value = F1.R3Post && F1.R3Post.Q && F1.R3Post.Q.taa ? (U.uEzF.value + 1) % 64 : 0;
    { const R = F1.R3S && F1.R3S.U; if (R && R.uWet) LF.uLf2.value.w = R.uWet.value; }
    LF.uLf2.value.x = 1; // (the shade light scale holds the sky's light at its real level now, render3d.js lightLevels: nothing to undo)
    // (a circuit of layout 12 in dense woods hands over to the pictures nearer, by how many trees stand along its lap)
    const R2 = Math.min(E.R2, (root && root.userData.ezR2) || E.R2); U.uEzR.value.z = R2; U.uEzR.value.w = R2 < E.R2 ? E.B2 * R2 / E.R2 : E.B2;
    const S = root && root.userData.ezRings; if (!S || !cam) return; E.S = S;
    const p = cam.position; U.uEzCam.value.set(p.x, p.y, p.z, U.uEzCam.value.w);
    // (and there only the trees in front of the camera: a wood on both sides of the road is some hundreds of models, and more
    // than half of them stand behind the lens. The cone is 15 degrees wider than the picture to each side and filled anew
    // when the view has turned 8, so no tree is ever missing from a frame; looking steeply down, all of them)
    let vx = 0, vz = 0, cosV = -2; if (root.userData.ezR2) { const v = VIEW.set(0, 0, -1).applyQuaternion(cam.quaternion), h = Math.hypot(v.x, v.z); if (h > 0.9 && cam.isPerspectiveCamera) { const half = Math.atan(Math.tan(cam.fov * Math.PI / 360) * Math.hypot(cam.aspect, 0.35)) + 0.26; if (half < 1.5) { vx = v.x / h; vz = v.z / h; cosV = Math.cos(half); } } }
    const turned = S.last && (behind !== S.last.behind || (cosV > -2) !== (S.last.c > -2) || (cosV > -2 && (vx * S.last.vx + vz * S.last.vz < 0.99 || cosV < S.last.c - 0.02)));
    if (S.last && !turned && Math.abs(p.x - S.last.x) + Math.abs(p.z - S.last.z) < 4 && S.dens === dens) return;
    S.last = { x: p.x, z: p.z, vx, vz, c: cosV, behind }; S.dens = dens;
    const M = 6, r1 = E.lite ? 0 : E.R1 + M, r1i = Math.max(0, E.R1 - E.B1 - M), r2 = R2 + M, gx = Math.floor(p.x / CELL), gz = Math.floor(p.z / CELL), rc = Math.ceil(r2 / CELL);
    const nN = S.near.map(() => 0), nM = S.mid.map(() => 0), nC = S.cast.map(() => 0);
    const put = (list, n, cap, it) => { const m = list[it.vi], j = n[it.vi]; if (j >= cap) return; m.instanceMatrix.array.set(it.m, j * 16); if (m.instanceColor) m.instanceColor.array.set(it.c, j * 3); n[it.vi] = j + 1; };
    // (nearest first: every ring is drawn front to back, so the depth test turns away the leaf
    // layers hidden behind a near crown)
    const cand = S.cand || (S.cand = []); cand.length = 0;
    for (let a = -rc; a <= rc; a++) for (let b = -rc; b <= rc; b++) {
      const l = S.grid.get((gx + a) + ',' + (gz + b)); if (!l) continue;
      for (const it of l) {
        const d2 = (it.x - p.x) ** 2 + (it.z - p.z) ** 2;
        if (d2 > r2 * r2 || it.k >= Math.round(it.n0 * dens)) continue;
        it.d2 = d2; cand.push(it);
      }
    }
    cand.sort((u, v) => u.d2 - v.d2);
    for (const it of cand) {
      // (its crown may reach 12 m into the picture; its shadow may fall into it from anywhere, so the casters are all kept)
      const ahead = (it.x - p.x) * vx + (it.z - p.z) * vz, far = Math.sqrt(it.d2);
      if (cosV > -2 && ahead < cosV * far - 14 && !(behind && -ahead > COS_BEHIND * far - 14)) { if (it.d2 < (U.uEzCam.value.w + M) ** 2) put(S.cast, nC, CAP.cast, it); continue; }
      if (it.d2 < r1 * r1) put(S.near, nN, CAP.near, it);
      if (it.d2 > r1i * r1i) put(S.mid, nM, CAP.mid, it);
      if (it.d2 < (U.uEzCam.value.w + M) ** 2) put(S.cast, nC, CAP.cast, it);
    }
    // (an empty instanced mesh draws nothing but still costs the page its set-up each frame, and there are some sixty of
    // them. While a race loads and over its first refills they all stay visible, so the loading screen's warm-up builds
    // their shaders and buffers and the first tree to come near makes nothing mid-race; after that the empty ones are hidden.
    // Only the instances in use go to the GPU: whole buffers every 4 m were megabytes a second)
    const warm = (S.fills = (S.fills || 0) + 1) > 40;
    const fin = (list, n) => list.forEach((m, i) => { const pre = m.userData.pre, on = n[i] > 0 || !warm; m.count = n[i]; m.visible = on; if (pre) { pre.count = n[i]; pre.visible = on && !E.lite; } if (!n[i]) return;
      m.instanceMatrix.updateRange.count = n[i] * 16; m.instanceMatrix.needsUpdate = true; if (m.instanceColor) { m.instanceColor.updateRange.count = n[i] * 3; m.instanceColor.needsUpdate = true; } });
    fin(S.near, nN); fin(S.mid, nM); fin(S.cast, nC);
  };
  F1.R3EzTree = E;
})(window);
