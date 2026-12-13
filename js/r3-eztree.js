// Trees from EZ-Tree (github.com/dgreenheck/ez-tree, MIT), baked offline by E:/f1/tools/eztree
// (bake.html / bake.py) into assets/eztrees.bin with their atlas assets/eztrees.webp, and made
// more lifelike in the bake: denser crowns, normals bent to the crown's rounded volume, occlusion
// and a per-cluster tint in the vertex colour, lighter twigs.
// Each variant (unit height, base at the origin) has three models sharing one vertex set:
//   full  the whole tree (10 to 18 thousand triangles), for trees (not shrubs) within R1 of the camera
//   mid   a spread-out share of the leaf cards, grown to keep the crown's mass, with the trunk and
//         main limbs (about 600 to 1100), for trees out to R2
//   far   fewer cards on a three-sided stand-in trunk (about 90 to 110), for everything beyond R2
//         and for shrubs at every range
// The near and mid models are two rings that follow the camera: one instanced mesh per variant each
// (and one for shrubs, which have no full model), their instances refilled from a 50 m grid of all
// the circuit's trees whenever the camera has moved a few metres (ringUpdate). The far models are
// the circuit's tiles, always drawn, each tree vanishing from them inside R2. Neighbouring rings trade
// places over a band by a complementary screen-door dissolve (every pixel drawn by exactly one), so no
// tree pops. Leaves and bark share the atlas: one draw per variant and ring or tile. Leaves sway.
// (The rings exist because the cost of thousands of trees is their vertices: the old per-tile switch
// drew every tree of a nearby 450 m tile with its mid model, some of them 600 m away.)
// If the bake cannot be loaded (file://, a failed request) the game keeps js/r3-modeltree.js.
(function (G) {
  'use strict';
  const F1 = G.F1, THREE = G.THREE;
  const E = { ok: false, R1: 55, B1: 3.5, R2: 125, B2: 15 }; // (R2 170 to 125 with the impostors, 2026-12-13: they hold up from there, and the mid ring was half the trees' cost)
  let data = null, atlas = null, loadP = null;
  const U = { uEzR: { value: new THREE.Vector4(E.R1, E.B1, E.R2, E.B2) }, uEzT: { value: 0 }, uEzTrans: { value: 0.15 }, uEzFog: { value: new THREE.Vector2(3000, 0.5) } };
  // (uEzFog: the woods' own extra fade toward the haze, over the scene's fog: distance scale and most of
  // it. At 1400 m and 0.75 a TV camera's woods a couple of hundred metres off came out milky behind a
  // crisp fence; the far ring still melts into the backdrop)
  // (uEzTrans: sunlight through the leaves toward the sun. A leaf passes some 10 to 20 per cent; at
  // 0.45, on every leaf of the crown, the inner ones too, a tree against a low sun glowed lime from
  // edge to edge where a photograph shows it dark with a lit rim)
  E.U = U;

  async function unpack(blob) {
    const head = new Uint8Array(await blob.slice(0, 2).arrayBuffer());
    if (head[0] !== 0x1f || head[1] !== 0x8b) return blob.arrayBuffer();
    return new Response(blob.stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
  }
  function parse(buf) {
    const dv = new DataView(buf), hl = dv.getUint32(0, true), head = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 4, hl)));
    const base = 4 + hl, out = { broad: [], fir: [] };
    for (const e of head) {
      const view = (T, k) => new T(buf, base + e[k][0], e[k][1]);
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(view(Float32Array, 'p'), 3));
      g.setAttribute('normal', new THREE.BufferAttribute(view(Int8Array, 'n'), 3, true));
      g.setAttribute('uv', new THREE.BufferAttribute(view(Uint16Array, 'u'), 2, true));
      g.setAttribute('color', new THREE.BufferAttribute(view(Uint8Array, 'c'), 3, true));
      g.setAttribute('aW', new THREE.BufferAttribute(view(Uint8Array, 'w'), 1, true));
      const with_ = idx => { const s = new THREE.BufferGeometry(); for (const n in g.attributes) s.setAttribute(n, g.attributes[n]); s.setIndex(new THREE.BufferAttribute(idx, 1)); s.computeBoundingSphere(); return s; };
      (out[e.kind] || (out[e.kind] = [])).push({ name: e.name, aspect: e.aspect, full: with_(view(Uint16Array, 'i')), mid: with_(view(Uint16Array, 'mid')), far: with_(view(Uint16Array, 'far')) });
    }
    return out;
  }
  // fetched (and kept for offline play) while the game boots; never throws
  E.load = () => loadP || (loadP = (async () => {
    try {
      if (!/^https?:$/.test(location.protocol) || typeof DecompressionStream !== 'function' || !(F1.Offline && F1.Offline.get)) return;
      const [bin, img] = await Promise.all([F1.Offline.get('assets/eztrees.bin').then(unpack), F1.Offline.get('assets/eztrees.webp')]);
      const bmp = await createImageBitmap(img, { imageOrientation: 'flipY' });
      data = parse(bin);
      atlas = new THREE.Texture(bmp); atlas.flipY = false; atlas.colorSpace = THREE.SRGBColorSpace; atlas.anisotropy = 8;
      atlas.generateMipmaps = true; atlas.minFilter = THREE.LinearMipmapLinearFilter; atlas.magFilter = THREE.LinearFilter; atlas.needsUpdate = true;
      E.ok = !!(data.broad.length && data.fir.length);
    } catch (e) { console.warn('Slipstream: EZ trees unavailable, using the modelled ones', e); E.ok = false; }
  })());
  // (the studio's tree lab, E:/f1/env/studio/treelab.py: a new bake swapped into the running game,
  // the same geometry objects given the new attributes and indices, so every ring and tile mesh
  // draws it at once, with no reload. Never called by the game itself.)
  E.swap = async (bin, img) => {
    if (!data) return 'no trees';
    const nd = parse(await unpack(new Blob([bin])));
    for (const kind of ['broad', 'fir']) (nd[kind] || []).forEach((v, i) => { const o = data[kind][i]; if (!o) return;
      for (const key of ['full', 'mid', 'far']) { const a = o[key], b = v[key]; a.dispose(); for (const n in a.attributes) a.deleteAttribute(n); for (const n in b.attributes) a.setAttribute(n, b.attributes[n]); a.setIndex(b.index); a.boundingSphere = b.boundingSphere; }
      o.aspect = v.aspect; });
    if (img) { atlas.image = await createImageBitmap(new Blob([img]), { imageOrientation: 'flipY' }); atlas.needsUpdate = true; }
    if (E._r && IMP.built > 0) E.impBuild(E._r);
    return 'swapped';
  };
  E.variants = kind => (data && (data[kind === 'fir' ? 'fir' : 'broad'])) || [];

  // ---- materials, one per ring: 'near' (full, inside R1), 'mid' (R1 to R2), 'mid0' (shrubs: 0 to
  // R2), 'far' (beyond R2). sA and sB are the two bands' blends (0 inside, 1 outside); a pixel of a
  // tree in a band is drawn by the inner ring when its dither is at or above the blend, else the outer.
  const VERT_PARS = 'attribute float aW; uniform vec4 uEzR; uniform float uEzT; varying vec2 vEzS;';
  const CUT = {
    near: 'if (d > uEzR.x) transformed = vec3(0.0);',
    mid: 'if (d < uEzR.x - uEzR.y || d > uEzR.z) transformed = vec3(0.0);',
    mid0: 'if (d > uEzR.z) transformed = vec3(0.0);',
    far: 'if (d < uEzR.z - uEzR.w) transformed = vec3(0.0);',
  };
  const DROP = {
    near: 'if (ezDither(gl_FragCoord.xy) < vEzS.x) discard;',
    mid: '{ float q = ezDither(gl_FragCoord.xy); if (q >= vEzS.x || q < vEzS.y) discard; }',
    mid0: 'if (ezDither(gl_FragCoord.xy) < vEzS.y) discard;',
    far: 'if (ezDither(gl_FragCoord.xy) >= vEzS.y) discard;',
  };
  DROP.imp = DROP.far;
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
    flutter && kind !== 'far' ? '    transformed += normal * aW * 0.0035 * sin(uEzT * 6.3 + position.x * 41.0 + position.z * 37.0 + ph);' : '',
    '  }',
    '#endif',
  ].join('\n');
  const FRAG_PARS = 'varying vec2 vEzS; uniform float uEzTrans; uniform vec2 uEzFog; uniform vec2 uTNight; uniform vec4 uTHue;\nfloat ezDither(vec2 p) { return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715)))); }';
  // ---- impostors (2026-12-13, owner: "i want a full tree overhaul"): beyond the mid ring every tree is
  // one card facing the camera, showing the full model as seen from that side: pictures of each variant
  // from 16 directions round it at two heights (level and 35 degrees down), baked on the GPU at load
  // from the same models and atlas (impBuild), colour (as its square root, for 8 bits in the darks) in
  // one texture and the crown's bent normals in another, so the card is lit by the scene's own sun, sky
  // and floodlights like the near trees. Neighbouring directions cross-fade; the two heights trade by
  // dither. The old far model (a few grown cards, about 118 triangles) read as a spray of loose leaf
  // blobs from the track.
  const IMPU = { uImpA: { value: null }, uImpN: { value: null }, uImpG: { value: new THREE.Vector3(16, 1, 35 * Math.PI / 180) }, uImpK: { value: new THREE.Vector4(0.38, 1.3, 0.68, 0) } };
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
    '    vImpF = vec4(i0, mod(i0 + 1.0, uImpG.x), fa - i0, clamp(el / uImpG.z, 0.0, 1.0));',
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
    '  vec4 impA0 = texture2D(uImpA, impU0), impA1 = texture2D(uImpA, impU1);',
    // (premultiplied: the frames are cleared to nothing, so a mip's colour at the edge is the leaves' own, not a grey fringe)
    '  float impW0 = impA0.a * (1.0 - vImpF.z), impW1 = impA1.a * vImpF.z, impWs = max(impW0 + impW1, 1e-4);',
    '  { vec2 tsz = vec2(textureSize(uImpA, 0)), dx = dFdx(impU0 * tsz), dy = dFdy(impU0 * tsz); float lod = max(0.0, 0.5 * log2(max(dot(dx, dx), dot(dy, dy))));',
    '    vec3 ic = (impA0.rgb * (1.0 - vImpF.z) + impA1.rgb * vImpF.z) / impWs; diffuseColor *= vec4(ic * ic, (impW0 + impW1) * (1.0 + 0.25 * lod)); }',
  ].join('\n');
  const IMP_NORM = [
    '  { vec4 n0 = texture2D(uImpN, impU0), n1 = texture2D(uImpN, impU1); vec3 nl = (n0.xyz / max(n0.a, 1e-3) * 2.0 - 1.0) * impW0 + (n1.xyz / max(n1.a, 1e-3) * 2.0 - 1.0) * impW1;',
    '    vec3 nw = vImpX * nl.x + vImpY * nl.y + vImpZ * nl.z; normal = normalize((viewMatrix * vec4(nw, 0.0)).xyz + vec3(0.0, 1e-5, 0.0)); }',
  ].join('\n');
  function patch(kind) {
    const imp = kind === 'imp';
    return sh => {
      Object.assign(sh.uniforms, U); if (imp) Object.assign(sh.uniforms, IMPU);
      sh.vertexShader = VERT_PARS + (imp ? IMP_VPARS : '') + '\n' + sh.vertexShader.replace('#include <begin_vertex>', imp ? IMP_VERT : vert(kind, true));
      const fs0 = imp ? sh.fragmentShader.replace('#include <opaque_fragment>', 'outgoingLight = reflectedLight.directDiffuse * mix(uImpK.z, uImpK.x, smoothstep(0.3, 0.85, uSunDir.y)) + reflectedLight.indirectDiffuse * uImpK.y + totalEmissiveRadiance;\n#include <opaque_fragment>').replace('#include <map_fragment>', IMP_MAP).replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\n' + IMP_NORM) : sh.fragmentShader;
      sh.fragmentShader = FRAG_PARS + (imp ? IMP_FPARS : '') + '\n' + fs0.replace('#include <clipping_planes_fragment>', '#include <clipping_planes_fragment>\n  ' + DROP[kind])
        // (under floodlights: darker and greyer, as the grass, js/render3d.js applyTod; leaves lit by lamps at night
        // photograph as dark olive, not the day's green)
        // (the day's colour first, F7 Tree colour: warmth, hue turn in YIQ, saturation and brightness, as the
        // grass's lawnTune in js/r3-shaders.js; the atlas alone read as a saturated toy green)
        .replace('#include <color_fragment>', '#include <color_fragment>\n  { const vec3 LW = vec3(0.2126, 0.7152, 0.0722); vec3 c = diffuseColor.rgb; float l = dot(c, LW); vec3 cw = c * vec3(1.0 + 0.18 * uTHue.w, 1.0 + 0.02 * uTHue.w, 1.0 - 0.45 * uTHue.w); c = max(cw * l / max(dot(cw, LW), 1e-5), 0.0);\n    float a = radians(uTHue.x), cs = cos(a), sn = sin(a); vec3 q = mat3(0.299, 0.596, 0.211, 0.587, -0.274, -0.523, 0.114, -0.322, 0.312) * c; q.yz = vec2(q.y * cs - q.z * sn, q.y * sn + q.z * cs) * uTHue.y; diffuseColor.rgb = max(mat3(1.0, 1.0, 1.0, 0.956, -0.272, -1.106, 0.621, -0.647, 1.703) * q, 0.0) * uTHue.z; }\n  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(dot(diffuseColor.rgb, vec3(0.2126, 0.7152, 0.0722))), uTNight.y) * uTNight.x;')
        // a little light into the shade side (sky and grass bounce), light through the leaves toward
        // the sun, and distant woods fading toward the haze (as js/r3-modeltree.js leafPatch)
        .replace('#include <opaque_fragment>', '  outgoingLight += diffuseColor.rgb * 0.06 * (uLiftK + uLiftF * r3FloodM());\n#ifdef USE_FOG\n  { float bl = pow(max(dot(normalize(vFogWorld - cameraPosition), uSunDir), 0.0), 6.0); outgoingLight += diffuseColor.rgb * uSunCol * bl * uEzTrans; }\n#endif\n#include <opaque_fragment>')
        .replace('#include <dithering_fragment>', '#ifdef USE_FOG\n  gl_FragColor.rgb = mix(gl_FragColor.rgb, uFogCol, (1.0 - exp(-distance(vFogWorld, cameraPosition) / uEzFog.x)) * uEzFog.y * (1.0 - 0.6 * pow(max(dot(normalize(vFogWorld - cameraPosition), uSunDir), 0.0), 4.0)));\n#endif\n#include <dithering_fragment>');
    };
  }
  const mats = {};
  E.material = (kind, std) => {
    if (mats[kind]) return mats[kind];
    if (kind === 'imp') { const m = new THREE.MeshLambertMaterial({ alphaTest: 0.5 }); m.userData.patchExtra = patch('imp'); m.userData.patchKey = 'eztree_imp'; return (mats[kind] = m); }
    // (the mid and far rings and the shrubs are lit by the cheaper Lambert model: no specular or sky
    // reflection to work out on every leaf layer of a forest wall, where it would not show; the mid
    // ring too since the denser crowns of 2026-12-12, past 55 m a leaf's highlight is under a pixel)
    const o = { map: atlas, alphaTest: 0.42, side: THREE.DoubleSide, vertexColors: true };
    const m = kind === 'far' || kind === 'mid0' || kind === 'mid' ? new THREE.MeshLambertMaterial(o) : std(Object.assign(o, { roughness: 0.88, envMapIntensity: 0.35, metalness: 0 }));
    m.userData.patchExtra = patch(kind); m.userData.patchKey = 'eztree_' + kind;
    return (mats[kind] = m);
  };
  // (shadows: the hard cut, no dissolve, and no flutter)
  const deps = {};
  E.depth = kind => {
    if (deps[kind]) return deps[kind];
    const d = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, map: atlas, alphaTest: 0.42, side: THREE.DoubleSide });
    d.onBeforeCompile = sh => { Object.assign(sh.uniforms, U); sh.vertexShader = VERT_PARS + '\n' + sh.vertexShader.replace('#include <begin_vertex>', vert(kind, false)); };
    d.customProgramCacheKey = () => 'ezDepth_' + kind;
    return (deps[kind] = d);
  };

  // the impostor pictures, from the models now loaded (again after E.swap). Each variant's frame is an
  // orthographic view of its unit-height model, centred half way up, wide enough for its widest
  // branch and tall enough for the steeper height's view.
  const IMP = { F: 128, AZ: 16, EL: [0, 35], rt: null, rtN: null, built: 0, list: null };
  E.impBuild = renderer => {
    if (!data || !atlas || !renderer) return false;
    const list = ['broad', 'fir'].flatMap(k => data[k]), F = IMP.F, W = F * IMP.AZ, H = F * IMP.EL.length * list.length;
    if (!IMP.rt || IMP.rt.width !== W || IMP.rt.height !== H) {
      if (IMP.rt) { IMP.rt.dispose(); IMP.rtN.dispose(); }
      const mk = () => new THREE.WebGLRenderTarget(W, H, { depthBuffer: true, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, anisotropy: 4 });
      IMP.rt = mk(); IMP.rtN = mk();
    }
    const vs = 'varying vec2 vUv; varying vec3 vC; varying vec3 vN; void main() { vUv = uv; vC = color; vN = normal; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }';
    const mA = new THREE.ShaderMaterial({ uniforms: { map: { value: atlas } }, vertexColors: true, side: THREE.DoubleSide, vertexShader: vs,
      fragmentShader: 'uniform sampler2D map; varying vec2 vUv; varying vec3 vC; varying vec3 vN; void main() { vec4 t = texture2D(map, vUv); if (t.a < 0.42) discard; gl_FragColor = vec4(sqrt(max(t.rgb * vC, 0.0)), 1.0); }' });
    const mN = new THREE.ShaderMaterial({ uniforms: { map: { value: atlas } }, vertexColors: true, side: THREE.DoubleSide, vertexShader: vs,
      fragmentShader: 'uniform sampler2D map; varying vec2 vUv; varying vec3 vC; varying vec3 vN; void main() { vec4 t = texture2D(map, vUv); if (t.a < 0.42) discard; gl_FragColor = vec4(normalize(vN) * 0.5 + 0.5, 1.0); }' });
    const sc = new THREE.Scene(), cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.01, 10), mesh = new THREE.Mesh(list[0].full, mA); mesh.frustumCulled = false; sc.add(mesh);
    const prev = { rt: renderer.getRenderTarget(), ac: renderer.autoClear, cc: renderer.getClearColor(new THREE.Color()), ca: renderer.getClearAlpha(), sh: renderer.shadowMap.autoUpdate };
    renderer.autoClear = false; renderer.shadowMap.autoUpdate = false;
    const C = new THREE.Vector3(0, 0.5, 0), cA = new THREE.Color(0, 0, 0), cN = new THREE.Color(0, 0, 0);
    list.forEach((v, vi) => {
      const p = v.full.attributes.position; let r = 0; for (let k = 0; k < p.count; k++) r = Math.max(r, Math.hypot(p.getX(k), p.getZ(k)));
      const hw = r * 1.03, e1 = IMP.EL[IMP.EL.length - 1] * Math.PI / 180, hh = Math.max(0.5, 0.5 * Math.cos(e1) + hw * Math.sin(e1)) * 1.03;
      v.imp = { row: vi * IMP.EL.length, hw, hh };
      mesh.geometry = v.full; Object.assign(cam, { left: -hw, right: hw, top: hh, bottom: -hh }); cam.updateProjectionMatrix();
      IMP.EL.forEach((eD, ei) => { const e = eD * Math.PI / 180;
        for (let a = 0; a < IMP.AZ; a++) { const az = a / IMP.AZ * Math.PI * 2;
          cam.position.set(Math.cos(az) * Math.cos(e), Math.sin(e), Math.sin(az) * Math.cos(e)).multiplyScalar(4).add(C); cam.up.set(0, 1, 0); cam.lookAt(C); cam.updateMatrixWorld();
          for (const [rt, m, cc] of [[IMP.rt, mA, cA], [IMP.rtN, mN, cN]]) {
            rt.viewport.set(a * F, (v.imp.row + ei) * F, F, F); rt.scissor.copy(rt.viewport); rt.scissorTest = true;
            renderer.setRenderTarget(rt); renderer.setClearColor(cc, 0); renderer.clear(); mesh.material = m; renderer.render(sc, cam);
          } } });
    });
    renderer.setRenderTarget(prev.rt); renderer.autoClear = prev.ac; renderer.setClearColor(prev.cc, prev.ca); renderer.shadowMap.autoUpdate = prev.sh;
    mA.dispose(); mN.dispose();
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
  // the impostor card of a variant (null if the pictures could not be made: the old far model then)
  E.impOf = (v, renderer) => { if (!IMP.built) { try { E.impBuild(renderer); } catch (e) { console.warn('Slipstream: tree impostors failed', e); IMP.built = -1; } } return IMP.built > 0 ? v.impGeo : null; };
  // ---- the rings: every tree as (variant, position, matrix, colour, shrub) on a 50 m grid
  const CELL = 50, CAP = { near: 96, mid: 1024, mid0: 1024 };
  E.ringSet = (root, variants, std) => {
    const ring = (kind, geo) => variants.map(v => {
      const m = new THREE.InstancedMesh(v[geo], E.material(kind, std), CAP[kind]);
      m.customDepthMaterial = E.depth(kind); m.count = 0; m.castShadow = m.receiveShadow = true; m.frustumCulled = false;
      m.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(CAP[kind] * 3), 3);
      root.add(m); return m;
    });
    // (shrubs: their far model at every range; a bush a few metres high shows no more, and the
    // forests' skirts hold five for every tree)
    const S = { grid: new Map(), near: ring('near', 'full'), mid: ring('mid', 'mid'), mid0: ring('mid0', 'far'), last: null, dens: 1 };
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
  E.ringUpdate = (root, cam, t, dens) => {
    U.uEzT.value = t;
    const S = root && root.userData.ezRings; if (!S || !cam) return;
    const p = cam.position;
    if (S.last && Math.abs(p.x - S.last.x) + Math.abs(p.z - S.last.z) < 4 && S.dens === dens) return;
    S.last = { x: p.x, z: p.z }; S.dens = dens;
    const M = 6, r1 = E.R1 + M, r1i = Math.max(0, E.R1 - E.B1 - M), r2 = E.R2 + M, gx = Math.floor(p.x / CELL), gz = Math.floor(p.z / CELL), rc = Math.ceil(r2 / CELL);
    const nN = S.near.map(() => 0), nM = S.mid.map(() => 0), nS = S.mid0.map(() => 0);
    const put = (list, n, kind, it) => { const m = list[it.vi], j = n[it.vi]; if (j >= CAP[kind]) return; m.instanceMatrix.array.set(it.m, j * 16); m.instanceColor.array.set(it.c, j * 3); n[it.vi] = j + 1; };
    // (nearest first: every ring is drawn front to back, so the depth test turns away the leaf
    // layers hidden behind a near crown before they are shaded)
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
    {
      for (const it of cand) {
        const d2 = it.d2;
        if (it.shrub) { put(S.mid0, nS, 'mid0', it); continue; }
        if (d2 < r1 * r1) put(S.near, nN, 'near', it);
        if (d2 > r1i * r1i) put(S.mid, nM, 'mid', it);
      }
    }
    // (never hidden: an empty instanced mesh draws nothing, and staying visible keeps its shaders
    // in the loading screen's warm-up, so the first tree to come near builds no program mid-race)
    const fin = (list, n) => list.forEach((m, i) => { m.count = n[i]; m.instanceMatrix.needsUpdate = true; m.instanceColor.needsUpdate = true; });
    fin(S.near, nN); fin(S.mid, nM); fin(S.mid0, nS);
  };
  F1.R3EzTree = E;
})(window);
