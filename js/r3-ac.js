// The original scenery of a track the player imported (js/acimport.js): its meshes, one per material per
// 260 m cell, and its textures, S3TC blocks a graphics card reads as they are. Read from the browser's
// own storage behind the loading screen; js/render3d.js (buildImportG) places them in the world.
// Only the scenery of the circuit being raced is held: a track is 150 to 350 MB.
(function (G) {
  'use strict';
  const F1 = G.F1, THREE = G.THREE;
  if (!THREE) return;
  let held = null; // { id, root, texs }
  let loading = null; // { id, p }

  const FORMATS = { DXT1: THREE.RGB_S3TC_DXT1_Format, DXT1A: THREE.RGBA_S3TC_DXT1_Format, DXT3: THREE.RGBA_S3TC_DXT3_Format, DXT5: THREE.RGBA_S3TC_DXT5_Format, BC7: THREE.RGBA_BPTC_Format };

  const WHOLE = 2048; // (the largest side a track's pictures have, js/accore.js)
  // cap: the largest side used, in pixels (the setting imported leaves out the largest level, js/gfx-detail.js)
  function makeTexture(rec, bytes, srgb, cut, cap) {
    const lv = [];
    let w = rec.w, h = rec.h;
    for (const [off, n] of rec.lv) {
      // (the largest one used must be whole blocks of four pixels)
      if (lv.length || rec.lv.length === 1 || (Math.max(w, h) <= cap && !(w & 3) && !(h & 3))) {
        // (a copy where the largest levels are left out: a part of the file would keep all of it in memory)
        lv.push({ data: cap < WHOLE ? new Uint8Array(bytes.slice(off, off + n)) : new Uint8Array(bytes, off, n), width: w, height: h });
      }
      w = Math.max(1, w >> 1);
      h = Math.max(1, h >> 1);
    }
    if (!lv.length) return null;
    const t = new THREE.CompressedTexture(lv, lv[0].width, lv[0].height, FORMATS[rec.fmt === 'DXT1' && cut ? 'DXT1A' : rec.fmt]);
    t.minFilter = lv.length > 1 ? THREE.LinearMipmapLinearFilter : THREE.LinearFilter;
    t.magFilter = THREE.LinearFilter; t.generateMipmaps = false; t.flipY = false;
    t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8;
    if (srgb) t.colorSpace = THREE.SRGBColorSpace;
    t.needsUpdate = true;
    return t;
  }

  // A picture's mean over all of it, from its smallest level: each channel as it is stored, their brightness as stored, and
  // the light they stand for
  function meanOf(rec, bytes) {
    const k = rec.lv.length - 1, [off, n] = rec.lv[k], w = Math.max(1, rec.w >> k), h = Math.max(1, rec.h >> k);
    const px = G.F1AC.pixelsOf(new Uint8Array(bytes, off, n), 0, w, h, rec.fmt), c = new THREE.Color(), mean = [0, 0, 0, 0];
    const bright = (r, g, b) => 0.2126 * r + 0.7152 * g + 0.0722 * b;
    let light = 0;
    for (let q = 0; q < px.length; q += 4) {
      c.setRGB(px[q] / 255, px[q + 1] / 255, px[q + 2] / 255, THREE.SRGBColorSpace);
      light += bright(c.r, c.g, c.b) * 4 / px.length;
      for (let i = 0; i < 4; i++) mean[i] += px[q + i] / 255 * 4 / px.length;
    }
    return { light, mean, stored: bright(...mean) };
  }
  // the same of four fine pictures together, each by its share in the mask
  function fineOf(T, meanAt) {
    const mask = meanAt(T.txMask), first = meanAt(T.txDetailR), all = { light: 0, stored: 0 };
    let share = 0;
    ['txDetailR', 'txDetailG', 'txDetailB', 'txDetailA'].forEach((slot, i) => {
      const one = meanAt(T[slot]) || first;
      all.light += one.light * mask.mean[i];
      all.stored += one.stored * mask.mean[i];
      share += mask.mean[i];
    });
    return share > 0.01 ? { light: all.light / share, stored: all.stored / share } : { light: 1, stored: 1 };
  }
  // A surface made of a picture with fine pictures over it: what their product is multiplied by. Assetto Corsa multiplies them
  // as they are stored and takes the result for light. Here each is turned into light first, and the product of two dark ones
  // came out several times darker than there (a new Monza's road threw back 1 % of the light). So its mean is brought to what
  // it is there. shade: the material's own, as drawn; full: before the limit for roads; range: the least and most light the
  // real thing throws back, where that is known, as mods differ more than real roads do. (nothing gets darker than by usual)
  const ASPHALT = [0.055, 0.11], GRASS = [0.04, 0.09], ROAD_SHADE = 0.61;
  function gainOf(main, fine, usual, shade, full, range) {
    const drawn = main.light * fine.light * shade;
    if (drawn < 1e-5) return usual;
    let there = main.stored * fine.stored * full * ROAD_SHADE;
    if (range) there = Math.min(range[1], Math.max(range[0], there));
    return Math.max(usual, there / drawn);
  }

  // One more change to a material's shader, after what the last ones did to it
  function added(before, at, code) {
    return s => {
      if (before) before(s);
      s.fragmentShader = s.fragmentShader.replace(at, at + code);
    };
  }
  // How Assetto Corsa shows a plain surface by day: a picture's value v comes out near 1 - (1 - v)^2 (kerbs, paint and gravel of
  // a Monza against photographs of it there), well above the picture itself, which is all our light gives back
  const LIFTED = `
            diffuseColor.rgb = 0.85 * (1.0 - pow(1.0 - min(diffuseColor.rgb, vec3(1.0)), vec3(4.0)));`;
  // AC's photographs of grass and leaves are graded for its own light; under ours they read as painted green: a third of the
  // colour goes, and the rest leans a little to yellow, as turf in the sun does
  const TURF = `
            { float acL = dot(diffuseColor.rgb, vec3(0.2126, 0.7152, 0.0722));
              diffuseColor.rgb = mix(vec3(acL), diffuseColor.rgb, 0.68) * vec3(1.05, 1.0, 0.84); }`;
  // A mod's trees are flat cards whose normals all point at the sky, so that both of their faces take the same light. three.js
  // turns the normal round on the back of a card, to the ground: that half of each tree was black
  const CARD = `
            if (inverseTransformDirection(normal, viewMatrix).y < -0.4) normal = -normal;`;

  // Assetto Corsa's materials, near enough: a picture, how shiny, cut-outs and glass, the road made of
  // four tiled pictures chosen by a mask, and surfaces with a fine detail picture over them.
  const VEG = /grass|lawn|turf|prato|erba|ground_cover|tree|leaf|leaves|foliage|bush|hedge|shrub|palm|plant/i;
  const NOTVEG = /line|paint|kerb|curb|wall|barrier|sign|concrete|tyre|tire|light|building|metal|stone|track_shader/i;
  const ROAD = /road|asph|apsh|tarmac|carretera|asfalto|track_?surface/i, MARK = /line|paint|kerb|curb|white|red|glass/i;
  const GRAVEL = /gravel|grvl|gravilla|ghiaia|kies|sand(?!stone)/i;
  // (stone laid in pieces: driven on like a road, but two to five times paler than asphalt)
  const PAVING = /tile|brick|cobb?l|paver|paving|pavement|sidewalk|slab|stone|concrete|cement|adoqu|pedra|piedra|pietra/i;
  // What a material is, 'paved' (asphalt), 'paving', 'kerb', 'grass' or 'gravel', or '' where nothing says it.
  // The driving surface it lies on
  // (js/accore.js groundUnder) tells how it grips, not how it looks: Barcelona's red paint is grass there and Bahrain's gravel
  // is road. So asphalt must be grey as well, and not pale, and grass green, by the mean colour of its picture; then the name.
  // Paving is told by its name first: Monaco's dark bricks are nearly grey, and drawn as asphalt they were black in the shade
  function groundOf(m, seen) {
    const all = m.on ? m.on.reduce((a, q) => a + q, 0) : 0, most = all > 100 ? Math.max(...m.on) : 0;
    const lies = most > all * 0.6 ? ['paved', 'kerb', 'grass', 'gravel'][m.on.indexOf(most)] : '';
    if (seen && lies) {
      const [r, g, b] = seen.mean, grey = Math.max(r, g, b) - Math.min(r, g, b) < 0.1 && seen.light < 0.25, turf = g >= r * 0.98 && r > g * 0.55 && b < g * 0.85;
      if (lies === 'paved' && GRAVEL.test(m.name)) return 'gravel';
      if (lies === 'paved' && PAVING.test(m.name) && !ROAD.test(m.name)) return 'paving';
      if (lies === 'paved' ? grey : lies === 'grass' ? turf : true) return lies;
    }
    if ((/Grass|Tree/.test(m.shader || '') || VEG.test(m.name)) && !NOTVEG.test(m.name)) return 'grass';
    return ROAD.test(m.name) ? 'paved' : /kerb|curb/i.test(m.name) ? 'kerb' : '';
  }
  function material(m, tex, meanAt) {
    const P = m.props || {}, T = m.tex || {}, sh = m.shader || '', many = /Multilayer/.test(sh);
    const cut = /AT|Tree|Grass/.test(sh) || !!m.alphaTest, glass = !cut && (m.blend === 1 || /Alpha|Glass/i.test(sh));
    const ground = groundOf(m, T.txDiffuse && meanAt(T.txDiffuse)), veg = ground === 'grass';
    const road = !veg && !glass && !MARK.test(m.name) && (many || ground === 'paved'); // (paint and marks on the road are none)
    const rubber = glass && ground === 'paved' && !MARK.test(m.name); // (dark tracks laid over the road)
    // (roads and grass have a brightness of their own, gainOf, and trees match as they are)
    const lift = !road && !veg && !rubber && !/Tree|Grass|Glass/i.test(sh) && !/glass/i.test(m.name);
    // (AC lights its scenes several times brighter than ours and scales its materials down to match: its
    // usual 0.3 is a plain full-strength surface here. Driving surfaces a shade darker: photographs of
    // asphalt under our sun read as pale gravel)
    const kd = P.ksDiffuse != null ? P.ksDiffuse : 0.6, ka = P.ksAmbient != null ? P.ksAmbient : 0.6;
    const full = Math.min(1.4, Math.max(0.4, (0.6 * kd + 0.4 * ka) / 0.3)), seen = T.txDiffuse && meanAt(T.txDiffuse);
    let b = road ? Math.min(ROAD_SHADE, full) : full;
    // (a road of one picture alone is no darker than asphalt is, nor is the rubber on it)
    if ((road && !many && ground === 'paved' || rubber) && seen && seen.light > 0.001) b = Math.max(b, Math.min(4, ASPHALT[0] / seen.light));
    const spec = Math.min(1, P.ksSpecular != null ? P.ksSpecular : 0.2), ex = P.ksSpecularEXP || 10;
    const mat = new THREE.MeshStandardMaterial({ map: tex(T.txDiffuse, true, cut), color: new THREE.Color(b, b, b), metalness: 0,
      roughness: Math.max(road ? 0.96 : 0.45, Math.min(1, 1 - spec * (1 - Math.sqrt(2 / (ex + 2))))) });
    mat.name = 'ac:' + m.name;
    // (asphalt is matte when dry; the wet road has its own reflections)
    mat.envMapIntensity = road ? 0.35 : 1;
    if (cut) { mat.alphaTest = 0.5; mat.side = THREE.DoubleSide; }
    if (glass) { mat.transparent = true; mat.depthWrite = false; }
    if (road || ground === 'kerb' || ground === 'paving') mat.userData.wetK = many ? [0.55, 0.9] : [0.55, 0.85];
    let key = '', fn = null;
    const maps = ['txDetailR', 'txDetailG', 'txDetailB', 'txDetailA'].map(k => tex(T[k], true, false));
    if (many && maps[0] && T.txMask) {
      const u = { acMask: { value: tex(T.txMask, false, false) }, acR: { value: maps[0] }, acG: { value: maps[1] || maps[0] }, acB: { value: maps[2] || maps[0] }, acA: { value: maps[3] || maps[0] }, acMul: { value: new THREE.Vector4(P.multR || 0, P.multG || 0, P.multB || 0, P.multA || 0) }, acGain: { value: 1.5 } };
      const range = veg ? GRASS : road && ground === 'paved' ? ASPHALT : null;
      if (mat.map) u.acGain.value = gainOf(meanAt(T.txDiffuse), fineOf(T, meanAt), 1.5, b, full, range);
      key = 'acml'; mat.userData.acTex = Object.values(u).map(x => x.value).filter(x => x && x.isTexture);
      // (the fine pictures lie on the ground in metres, multR tiles to one: by the surface's own uv a road's grain of a
      // centimetre came out a foot across. A multiplier of nought is no tiling at all, the picture's mean alone)
      fn = s => {
        Object.assign(s.uniforms, u);
        s.vertexShader = 'varying vec2 vAcW;\n' + s.vertexShader.replace('#include <uv_vertex>', '#include <uv_vertex>\nvAcW = (modelMatrix * vec4(position, 1.0)).xz;');
        s.fragmentShader = s.fragmentShader
          .replace('#include <map_pars_fragment>', '#include <map_pars_fragment>\nvarying vec2 vAcW; uniform sampler2D acMask, acR, acG, acB, acA; uniform vec4 acMul; uniform float acGain;\nvec4 acDt(sampler2D t, float m) { return texture2D(t, vAcW * m, m > 0.0 ? 0.0 : 16.0); }')
          .replace('#include <map_fragment>', `
            vec4 acK = texture2D(acMask, vMapUv);
            vec4 acD = acDt(acR, acMul.x) * acK.r + acDt(acG, acMul.y) * acK.g + acDt(acB, acMul.z) * acK.b + acDt(acA, acMul.w) * acK.a;
            float acW = acK.r + acK.g + acK.b + acK.a;
            acD = acW > 0.01 ? acD / acW : vec4(1.0);
            diffuseColor.rgb *= texture2D(map, vMapUv).rgb * ${veg ? 'vec3(dot(acD.rgb, vec3(0.2126, 0.7152, 0.0722)))' : 'acD.rgb'} * acGain;`);
      };
      if (!mat.map) fn = null;
    } else if (T.txDetail && P.useDetail !== 0 && mat.map && /MultiMap|Detail/.test(sh)) {
      const u = { acDet: { value: tex(T.txDetail, true, false) }, acDetM: { value: P.detailUVMultiplier || 1 }, acGain: { value: 1.8 } };
      if (u.acDet.value) {
        const main = meanAt(T.txDiffuse), fine = meanAt(T.txDetail);
        // (lifted below, so here only the light that the product stands for)
        u.acGain.value = lift ? new THREE.Color().setScalar(main.stored * fine.stored).convertSRGBToLinear().r / Math.max(1e-5, main.light * fine.light)
          : gainOf(main, fine, 1.8, b, full, null);
        key = lift ? 'acdetrgb' : 'acdet'; mat.userData.acTex = [u.acDet.value];
        fn = s => {
          Object.assign(s.uniforms, u);
          s.fragmentShader = s.fragmentShader
            .replace('#include <map_pars_fragment>', '#include <map_pars_fragment>\nuniform sampler2D acDet; uniform float acDetM, acGain;')
            .replace('#include <map_fragment>', `
              vec4 acT = texture2D(map, vMapUv);
              vec3 acE = texture2D(acDet, vMapUv * acDetM).rgb;
              ${lift ? '' : 'acE = vec3(dot(acE, vec3(0.2126, 0.7152, 0.0722)));'}
              diffuseColor *= vec4(mix(acT.rgb * acE * acGain, acT.rgb, acT.a), 1.0);`);
        };
      }
    }
    if (veg) { fn = added(fn, '#include <color_fragment>', TURF); key += 'veg'; }
    if (cut && (veg || /Tree|Grass/.test(sh))) {
      mat.userData.tree = !/Grass/.test(sh);
      fn = added(fn, '#include <normal_fragment_begin>', CARD); key += 'leaf';
    }
    if (lift && mat.map) { fn = added(fn, '#include <color_fragment>', LIFTED); key += 'lift'; }
    if (fn) { mat.userData.patchKey = key; mat.userData.patchExtra = fn; }
    return mat;
  }

  function build(id, S, geo, tex, cap) {
    const root = new THREE.Group(), texs = new Map();
    root.name = 'import:' + id;
    const get = (name, srgb, cut) => {
      const r = name && S.tex[name]; if (!r) return null;
      const k = name + (srgb ? '|s' : '|l') + (cut ? 'a' : '');
      if (!texs.has(k)) texs.set(k, makeTexture(r, tex, srgb, cut, cap));
      return texs.get(k);
    };
    const means = new Map(), meanAt = name => {
      if (!name || !S.tex[name]) return null;
      if (!means.has(name)) means.set(name, meanOf(S.tex[name], tex));
      return means.get(name);
    };
    const mats = S.mats.map(m => material(m, get, meanAt));
    tex = null; // (the materials hold on to get and meanAt, which would hold on to the file)
    for (const g of S.groups) {
      let o = g.off; const next = (Type, n) => { const a = new Type(geo, o, n); o += a.byteLength + (-a.byteLength & 3); return a; };
      const b = new THREE.BufferGeometry(), mat = mats[g.m];
      b.setAttribute('position', new THREE.BufferAttribute(next(Float32Array, g.nv * 3), 3));
      b.setAttribute('normal', new THREE.BufferAttribute(next(Int8Array, g.nv * 4), 4, true));
      b.setAttribute('uv', new THREE.BufferAttribute(next(Float32Array, g.nv * 2), 2));
      b.setIndex(new THREE.BufferAttribute(next(g.i32 ? Uint32Array : Uint16Array, g.ni), 1));
      b.boundingBox = new THREE.Box3(new THREE.Vector3(...g.lo), new THREE.Vector3(...g.hi));
      b.boundingSphere = b.boundingBox.getBoundingSphere(new THREE.Sphere());
      const mesh = new THREE.Mesh(b, mat), wx = g.hi[0] - g.lo[0], tall = g.hi[1] - g.lo[1], wz = g.hi[2] - g.lo[2], size = Math.max(wx, wz, tall), tris = g.ni / 3;
      // (a tree is two or three cards through each other: one threw a hard black wedge on the next)
      mesh.receiveShadow = !mat.userData.tree;
      // (flat ground throws no shadow; tall solid things do)
      mesh.castShadow = !!g.cast && tall > 1.5 && !mat.transparent;
      if (mat.transparent) mesh.renderOrder = 2;
      // small things are drawn near by only, and so are crowded ones (stacked tyres, parked machines), which throw no shadow
      let far = size < 25 ? Math.max(220, size * 16) : Infinity;
      if (tris > 20000 && tall > 0.6 && tris / Math.max(150, wx * wz) > 1.2) { far = Math.min(far, 240); mesh.castShadow = false; }
      if (g.lod && g.lod < 1e8) far = Math.min(far, g.lod);
      // One of several versions of a thing, drawn between two distances. Only the nearest one throws a shadow: shadows are merged
      // whether their mesh is shown or not, and Spa's ground for far away lay in part over the road and kept the sun off it
      if (g.at) {
        mesh.userData.turn = { x: g.at[0], z: g.at[1], r: g.r, from: g.from };
        far = g.lod;
        if (g.from) mesh.castShadow = false;
      }
      if (g.at || far < Infinity) mesh.userData.far = far;
      mesh.userData.noSplit = true;
      if (tris > 30000) mesh.userData.noProxy = true; // (its shadow is drawn from itself: joining it with its neighbours costs more than it saves)
      root.add(mesh);
    }
    return { id, root, texs, cap };
  }

  // is this circuit to be drawn with its own scenery on this computer?
  function wants(id) { return !!F1.ACImport && F1.ACImport.look(id) === 'original'; }
  function preload(id) {
    if (!wants(id)) { drop(); return Promise.resolve(null); } // (what another circuit left in memory goes)
    const g = F1.Game && F1.Game.settings && F1.Game.settings.gfx;
    const cap = g && g.imported !== 'full' ? 512 : WHOLE; // (the longest side of its textures)
    if (held && held.id === id && held.cap === cap) return Promise.resolve(held);
    if (loading && loading.id === id) return loading.p;
    held = null; // (the last one goes first: two at once would be half a gigabyte or more)
    const p = F1.ACImport.readScenery(id).then(({ scene, geo, tex }) => {
      held = build(id, scene, geo, tex, cap);
      return held;
    });
    loading = { id, p };
    const over = () => { if (loading && loading.p === p) loading = null; };
    p.then(over, over);
    return p;
  }
  // its meshes, new ones each time over the same shapes and materials, or null when it is not to be used or not in
  function meshes(id) {
    if (!wants(id) || !held || held.id !== id) return null;
    return held.root.children.map(m => { const c = m.clone(false); c.userData = Object.assign({}, m.userData); return c; });
  }
  // let go of it (all of it without an id). What is on the graphics card belongs to the built circuit, which clears it when it goes
  function drop(id) { if (held && (id == null || held.id === id)) held = null; }
  F1.R3AC = { preload, meshes, drop, wants, held: () => held && { id: held.id, meshes: held.root.children.length } };
})(typeof window !== 'undefined' ? window : globalThis);
