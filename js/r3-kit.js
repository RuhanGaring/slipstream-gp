// Trackside asset kit: modelled, baked assets (E:/f1/kit, Blender + kit/common/wear.py) in place of
// the drawn stand-ins. assets/kit/kit.json lists them (written by kit/common/kit_publish.py):
//   groups  { name: { c, n, arm, size, layers } }  one entry per ATLAS (a glb material's name is its
//           atlas; a kit group directory may publish several): colour sRGB, tangent normal,
//           AO/rough/metal; ktx: { c, n, arm } too where GPU-compressed copies exist (T.photo).
//           layers 2: a two-layer atlas (below)
//   assets  { name: { group, atlases, files: [glb per seed variant], len, tracks } }
//   detail  { classes, tile (m), stride, size, files: { class: { c, n, arm } } }  the tiling detail set
// Two-layer materials (big surfaces: garages, race control, long walls, stand backs): UV0 is the
// low-res baked atlas (AO, grime, wear, base colour), UV1 metres on the surface with the face's
// detail class folded in (u + class * stride). The fragment multiplies the class's tiling detail
// layer over the atlas: albedo and roughness divided by their own mean (so any albedo, ours or a
// scan, works as a modulation that fades to 1 in the distance by its mipmaps), its normal added
// to the atlas's, sampled as js/r3-shaders.js noTile does so the tile does not repeat visibly.
// Each glb holds <asset>_LOD0.._LOD2 (metres, Y up, origin at the ground; a linear module runs
// along +X from 0 to len with its track side facing +Z, the glTF form of Blender's -Y). A part is
// a material within a LOD: the group's atlas, or 'ad' (the sponsor face, UVs 0..1 across it).
//
// Two ways to place them, both chunked so a chunk switches LOD by its distance to the camera
// (F1.Kit.update, from the frame) and only LOD0 casts shadows:
//   instances(root, asset, list, o)  one InstancedMesh a part a LOD a variant in each cell
//   runG(root, asset, pts, o)        modules bent along a polyline and merged, a mesh a part a LOD
//                                    for every o.chunk metres (barriers, walls, fences along the lap)
//   trackRunG(root, asset, tr, i0, i1, df, o)  the same along a barrier line of the track
// Every graphics preset uses the kit; the low ones take the lighter levels nearer the camera (lodK).
(function (G) {
  'use strict';
  const F1 = G.F1, THREE = G.THREE;
  const K = { ok: false, idx: null, assets: {}, mats: {}, stats: { chunks: 0, meshes: 0, tris: 0 } };
  let loadP = null;

  // ---- loading ----
  // a GLB's meshes, by node name: { name: [{ mat, pos, nrm, uv, kuv, idx }] } with each node's transform
  // applied (the kit's exporter writes plain float/uint accessors: no Draco, no sparse, no textures)
  // A wall's print is one flat rectangle 4 m long, its concrete is cut finer: bent round a corner the concrete came
  // through the print, 13 cm of it on a 15 m bend, and stood there as a blank panel, olive by day and black at night.
  // So the print is cut into strips along the wall as well.
  function bendable(r) {
    const n = 12, lo = [1e9, 1e9], hi = [-1e9, -1e9], P = (x, y) => { let b = 0, bd = 1e9; for (let k = 0; k < 4; k++) { const d = Math.abs(r.pos[k * 3] - x) + Math.abs(r.pos[k * 3 + 1] - y); if (d < bd) { bd = d; b = k; } } return b; };
    for (let k = 0; k < 4; k++) for (let c = 0; c < 2; c++) { lo[c] = Math.min(lo[c], r.pos[k * 3 + c]); hi[c] = Math.max(hi[c], r.pos[k * 3 + c]); }
    const cs = [P(lo[0], lo[1]), P(hi[0], lo[1]), P(lo[0], hi[1]), P(hi[0], hi[1])], pos = new Float32Array((n + 1) * 6), nrm = new Float32Array((n + 1) * 6), uv = new Float32Array((n + 1) * 4), idx = new Uint32Array(n * 6);
    for (let i = 0; i <= n; i++) for (let j = 0; j < 2; j++) {
      const t = i / n, a = cs[j * 2], b = cs[j * 2 + 1], v = i * 2 + j;
      for (let c = 0; c < 3; c++) { pos[v * 3 + c] = r.pos[a * 3 + c] * (1 - t) + r.pos[b * 3 + c] * t; nrm[v * 3 + c] = r.nrm ? r.nrm[a * 3 + c] : c === 2 ? 1 : 0; }
      for (let c = 0; c < 2; c++) uv[v * 2 + c] = r.uv[a * 2 + c] * (1 - t) + r.uv[b * 2 + c] * t;
    }
    // (the winding of the rectangle it was)
    const x = r.pos, [i0, i1, i2] = r.idx, ccw = (x[i1 * 3] - x[i0 * 3]) * (x[i2 * 3 + 1] - x[i0 * 3 + 1]) - (x[i2 * 3] - x[i0 * 3]) * (x[i1 * 3 + 1] - x[i0 * 3 + 1]) > 0;
    for (let i = 0; i < n; i++) { const a = i * 2, q = ccw ? [a, a + 2, a + 1, a + 1, a + 2, a + 3] : [a, a + 1, a + 2, a + 1, a + 3, a + 2]; idx.set(q, i * 6); }
    return { mat: r.mat, pos, nrm, uv, kuv: null, idx };
  }
  function parseGlb(buf) {
    const dv = new DataView(buf);
    if (dv.getUint32(0, true) !== 0x46546c67) throw new Error('not a glb');
    let off = 12, json = null, bin = null;
    while (off < buf.byteLength) {
      const len = dv.getUint32(off, true), type = dv.getUint32(off + 4, true);
      if (type === 0x4e4f534a) json = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, off + 8, len)));
      else if (type === 0x004e4942) bin = off + 8;
      off += 8 + len;
    }
    const CT = { 5120: Int8Array, 5121: Uint8Array, 5122: Int16Array, 5123: Uint16Array, 5125: Uint32Array, 5126: Float32Array };
    const NC = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 };
    const acc = i => {
      const a = json.accessors[i], bv = json.bufferViews[a.bufferView], T = CT[a.componentType], n = NC[a.type];
      const start = bin + (bv.byteOffset || 0) + (a.byteOffset || 0), stride = bv.byteStride || 0, es = T.BYTES_PER_ELEMENT;
      if (!stride || stride === n * es) return new T(buf.slice(start, start + a.count * n * es));
      const out = new T(a.count * n), src = new DataView(buf);
      const get = { 1: 'getInt8', 2: 'getInt16', 4: T === Float32Array ? 'getFloat32' : 'getUint32' }[es];
      for (let k = 0; k < a.count; k++) for (let c = 0; c < n; c++) out[k * n + c] = src[get](start + k * stride + c * es, true);
      return out;
    };
    const out = {}, M = new THREE.Matrix4(), NM = new THREE.Matrix3(), v = new THREE.Vector3();
    const walk = (ni, parent) => {
      const nd = json.nodes[ni], m = new THREE.Matrix4();
      if (nd.matrix) m.fromArray(nd.matrix);
      else m.compose(new THREE.Vector3(...(nd.translation || [0, 0, 0])), new THREE.Quaternion(...(nd.rotation || [0, 0, 0, 1])), new THREE.Vector3(...(nd.scale || [1, 1, 1])));
      if (parent) m.premultiply(parent);
      if (nd.mesh != null) {
        const list = out[nd.name] || (out[nd.name] = []);
        NM.getNormalMatrix(m);
        for (const p of json.meshes[nd.mesh].primitives) {
          if (p.mode != null && p.mode !== 4) continue;
          const pos = acc(p.attributes.POSITION), nrm = p.attributes.NORMAL != null ? acc(p.attributes.NORMAL) : null;
          const uv = p.attributes.TEXCOORD_0 != null ? acc(p.attributes.TEXCOORD_0) : new Float32Array(pos.length / 3 * 2);
          for (let k = 0; k < pos.length; k += 3) { v.fromArray(pos, k).applyMatrix4(m); v.toArray(pos, k); }
          if (nrm) for (let k = 0; k < nrm.length; k += 3) { v.fromArray(nrm, k).applyMatrix3(NM).normalize(); v.toArray(nrm, k); }
          // glTF's v runs down the image; the kit's textures are read the three.js way (flipY), as Blender's UVs
          for (let k = 1; k < uv.length; k += 2) uv[k] = 1 - uv[k];
          const kuv = p.attributes.TEXCOORD_1 != null ? acc(p.attributes.TEXCOORD_1) : null; // (two-layer: metres + class, v up again)
          if (kuv) for (let k = 1; k < kuv.length; k += 2) kuv[k] = 1 - kuv[k];
          const idx = p.indices != null ? Uint32Array.from(acc(p.indices)) : Uint32Array.from({ length: pos.length / 3 }, (_, i) => i);
          const mt = p.material != null ? json.materials[p.material].name : '';
          list.push(mt === 'ad' && pos.length === 12 && /^concrete_vertical_ad/.test(nd.name || '') ? bendable({ mat: mt, pos, nrm, uv, kuv: null, idx }) : { mat: mt || 'atlas', pos, nrm, uv, kuv, idx });
        }
      }
      for (const c of nd.children || []) walk(c, m);
    };
    const sc = json.scenes[json.scene || 0];
    for (const ni of sc.nodes) walk(ni, null);
    void M;
    return out;
  }
  // merge raw parts into one { pos, nrm, uv, idx } per material
  function mergeRaw(parts) {
    const by = {};
    for (const p of parts) (by[p.mat] || (by[p.mat] = [])).push(p);
    const out = {};
    for (const mat in by) {
      let nv = 0, ni = 0;
      for (const p of by[mat]) { nv += p.pos.length / 3; ni += p.idx.length; }
      const pos = new Float32Array(nv * 3), nrm = new Float32Array(nv * 3), uv = new Float32Array(nv * 2), idx = new Uint32Array(ni);
      const kuv = by[mat].some(p => p.kuv) ? new Float32Array(nv * 2) : null;
      let o = 0, oi = 0;
      for (const p of by[mat]) {
        pos.set(p.pos, o * 3); uv.set(p.uv, o * 2);
        if (kuv && p.kuv) kuv.set(p.kuv, o * 2);
        if (p.nrm) nrm.set(p.nrm, o * 3);
        for (let k = 0; k < p.idx.length; k++) idx[oi + k] = p.idx[k] + o;
        o += p.pos.length / 3; oi += p.idx.length;
      }
      out[mat] = { pos, nrm, uv, kuv, idx };
    }
    return out;
  }
  // a variant: lods[l] = { atlas: raw, ad: raw }, its extent along X, and per LOD BufferGeometries (lazy)
  // The barriers' lighter levels were baked with nearly every triangle drawn together to one texel of the sheet. On High they
  // start 70 m away; Low and below draw them from a metre on (K.lodK), and there every triangle showed: a concrete wall in
  // pink and green wedges, each its texel's tint, and speckled, as a triangle without an extent in the sheet has no
  // direction to turn the normal map to. Concrete: the full model in place of the second level, which has as many triangles,
  // and the third level's bare triangles all from one place of the sheet, the front's mean colour. Every barrier: a few
  // texels' extent for each such triangle, along its own plane, so that its normal is well defined.
  const WALL_UV = [0.5601, 1 - 0.8999];
  function mendLods(name, va) {
    const L = va.lods, conc = /^concrete_(vertical|jersey)/.test(name);
    for (let l = 1; l < L.length; l++) for (const part in L[l]) {
      const full = L[0][part], r = L[l][part];
      if (part === 'ad' || r.kuv) continue;
      if (conc && full && r.idx.length >= full.idx.length * 0.6) { L[l][part] = full; continue; }
      const { pos: P, nrm: N, uv: T, idx: I } = r, flag = new Uint8Array(P.length / 3), snap = conc && !/stripe/.test(name);
      for (let q = 0; q < I.length; q += 3) {
        const a = I[q] * 2, b = I[q + 1] * 2, c = I[q + 2] * 2;
        if (Math.abs((T[b] - T[a]) * (T[c + 1] - T[a + 1]) - (T[b + 1] - T[a + 1]) * (T[c] - T[a])) < 1e-9) flag[I[q]] = flag[I[q + 1]] = flag[I[q + 2]] = 1;
      }
      for (let k = 0; k < flag.length; k++) if (flag[k]) {
        const o = k * 3, ax = Math.abs(N[o]), ay = Math.abs(N[o + 1]), az = Math.abs(N[o + 2]), E = 1 / 2048; // (a texel a metre)
        const u = az >= ax && az >= ay ? P[o] : ax >= ay ? P[o + 2] : P[o], v = ay > ax && ay > az ? P[o + 2] : P[o + 1];
        if (snap) { T[k * 2] = WALL_UV[0]; T[k * 2 + 1] = WALL_UV[1]; }
        T[k * 2] += u * E; T[k * 2 + 1] += v * E;
      }
    }
    return va;
  }
  function variantOf(nodes) {
    const lods = [];
    for (const name in nodes) {
      const m = /_LOD(\d)$/.exec(name), l = m ? +m[1] : 0;
      (lods[l] || (lods[l] = [])).push(...nodes[name]);
    }
    const L = lods.filter(Boolean).map(mergeRaw);
    let x0 = 1e9, x1 = -1e9, y1 = -1e9;
    for (const r of Object.values(L[0])) for (let k = 0; k < r.pos.length; k += 3) { x0 = Math.min(x0, r.pos[k]); x1 = Math.max(x1, r.pos[k]); y1 = Math.max(y1, r.pos[k + 1]); }
    return { lods: L, x0, x1, h: y1, geos: [] };
  }
  function geoOf(raw) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(raw.pos, 3));
    g.setAttribute('normal', new THREE.BufferAttribute(raw.nrm, 3));
    g.setAttribute('uv', new THREE.BufferAttribute(raw.uv, 2));
    if (raw.kuv) g.setAttribute('kitUv', new THREE.BufferAttribute(raw.kuv, 2));
    g.setIndex(new THREE.BufferAttribute(raw.pos.length / 3 > 65535 ? raw.idx : Uint16Array.from(raw.idx), 1));
    g.computeBoundingSphere();
    return g;
  }
  // ---- the tiling detail set: two texture arrays, a layer a class ----
  // D0: rgb albedo / its mean (linear), a roughness / its mean, both stored halved (1.0 = 127.5);
  // D1: rgb tangent normal, a occlusion. Rows flipped as three.js flips its images, so v runs up.
  const KU = { kitD0: { value: null }, kitD1: { value: null }, kitTile: { value: new Array(16).fill(1) }, kitDet: { value: new THREE.Vector2(1, 1) } };
  K.detailU = KU;
  async function loadDetail(d) {
    const n = d.classes.length, LIN = new Float32Array(256);
    for (let i = 0; i < 256; i++) { const c = i / 255; LIN[i] = c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4); }
    const pix = async f => {
      const bm = await createImageBitmap(await F1.Offline.get(f));
      const w = bm.width, cv = typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(w, w) : Object.assign(document.createElement('canvas'), { width: w, height: w });
      const cx = cv.getContext('2d', { willReadFrequently: true });
      cx.drawImage(bm, 0, 0, w, w); bm.close && bm.close();
      return [cx.getImageData(0, 0, w, w).data, w];
    };
    let S = 0, A0 = null, A1 = null;
    for (let L = 0; L < n; L++) {
      const fs = d.files[d.classes[L]];
      const [[c, w], [nm], [arm]] = await Promise.all([pix(fs.c), pix(fs.n), pix(fs.arm)]);
      if (!S) { S = w; A0 = new Uint8Array(S * S * 4 * n); A1 = new Uint8Array(S * S * 4 * n); }
      let mr = 0, mg = 0, mb = 0, ma = 0;
      for (let i = 0; i < S * S * 4; i += 4) { mr += LIN[c[i]]; mg += LIN[c[i + 1]]; mb += LIN[c[i + 2]]; ma += arm[i + 1]; }
      const q = S * S, kr = 127.5 * q / Math.max(mr, 1e-3), kg = 127.5 * q / Math.max(mg, 1e-3), kb = 127.5 * q / Math.max(mb, 1e-3), ka = 127.5 * q / Math.max(ma, 1);
      const base = L * S * S * 4;
      for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
        const i = (y * S + x) * 4, o = base + ((S - 1 - y) * S + x) * 4;
        A0[o] = Math.min(255, LIN[c[i]] * kr); A0[o + 1] = Math.min(255, LIN[c[i + 1]] * kg); A0[o + 2] = Math.min(255, LIN[c[i + 2]] * kb); A0[o + 3] = Math.min(255, arm[i + 1] * ka);
        A1[o] = nm[i]; A1[o + 1] = nm[i + 1]; A1[o + 2] = nm[i + 2]; A1[o + 3] = arm[i];
      }
      KU.kitTile.value[L] = d.tile[L] || 1;
    }
    const arr = a => {
      const t = new THREE.DataArrayTexture(a, S, S, n);
      t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter;
      t.generateMipmaps = true; t.anisotropy = 8; t.needsUpdate = true;
      return t;
    };
    KU.kitD0.value = arr(A0); KU.kitD1.value = arr(A1);
    K.detailStride = d.stride || 1024;
    K.det = true;
  }
  // swap the detail set at run time (tools; the files as kit.json detail lists them)
  K.reloadDetail = d => loadDetail(d || K.idx.detail);

  // fetched (and kept for offline play) while the game boots, with the trees; never throws
  // Every atlas ships twice (KTX2 and webp/png): the offline download keeps only the copy this browser
  // will run. Registered as the script loads, since the download makes its list once the menu is up, before
  // any race has loaded the kit; decided as js/offline.js decides for the photos (KTX2 where WebAssembly and
  // workers run). Should the compressed path fail after all, the webp copies load from the network.
  if (F1.Offline && F1.Offline.unused) {
    const ktxLikely = typeof WebAssembly === 'object' && typeof Worker === 'function';
    F1.Offline.unused(ktxLikely ? p => p.startsWith('assets/kit/') && /\.(webp|png)$/.test(p) && !p.startsWith('assets/kit/detail/')
                                : p => p.startsWith('assets/kit/') && p.endsWith('.ktx2'));
  }
  K.load = () => loadP || (loadP = (async () => {
    try {
      if (G.__noKit || !/^https?:$/.test(location.protocol) || !(F1.Offline && F1.Offline.get)) return;
      const idx = JSON.parse(await (await F1.Offline.get('assets/kit/kit.json')).text());
      const A = F1.Assets = F1.Assets || {}, AK = F1.AssetsK = F1.AssetsK || {};
      if (F1.R3T && F1.R3T.readyP) await F1.R3T.readyP.catch(() => {}); // (which copy of the photos this session runs on)
      const ktx = F1.R3T && F1.R3T.compressed && F1.R3T.compressed();
      // the atlases go through js/r3-textures.js T.photo under 'kit_<group>_<map>': KTX2 where it runs, else
      // the webp/png, decoded by the browser from a blob of the offline copy
      const texP = [];
      for (const g in idx.groups) {
        const gr = idx.groups[g];
        for (const map of ['c', 'n', 'arm']) {
          const key = 'kit_' + g + '_' + map;
          if (ktx && gr.ktx && gr.ktx[map]) { AK[key] = { f: gr.ktx[map], w: gr.size || 1024, srgb: map === 'c' }; continue; }
          texP.push(F1.Offline.get(gr[map]).then(b => { A[key] = URL.createObjectURL(b); }));
        }
      }
      const glbP = [];
      for (const name in idx.assets) {
        const a = idx.assets[name];
        K.assets[name] = { name, group: a.group, atlases: a.atlases || [a.group], len: a.len || 0, tracks: a.tracks || null, variants: [] };
        a.files.forEach((f, i) => glbP.push(F1.Offline.get(f).then(b => b.arrayBuffer()).then(buf => { K.assets[name].variants[i] = a.group && /^barriers_/.test(a.group) ? mendLods(name, variantOf(parseGlb(buf))) : variantOf(parseGlb(buf)); })));
      }
      const detP = idx.detail && Object.values(idx.groups).some(g => g.layers === 2) ? loadDetail(idx.detail) : null;
      await Promise.all(texP.concat(glbP, [detP]));
      for (const name in K.assets) {
        const a = K.assets[name];
        a.variants = a.variants.filter(Boolean);
        if (!a.variants.length) { delete K.assets[name]; continue; }
        if (!a.len) a.len = a.variants[0].x1 - Math.min(0, a.variants[0].x0);
      }
      K.idx = idx;
      K.ok = Object.keys(K.assets).length > 0;
    } catch (e) { console.warn('Slipstream: kit assets unavailable, using the drawn ones', e); K.ok = false; }
  })());

  // whether a circuit built now uses the kit (every preset does: the low ones take each chunk's lighter levels sooner, K.lodK)
  K.lodK = 1;
  // (kit.json may hold an asset to some circuits while it is tried out: assets.<name>.tracks, circuit ids)
  K.use = (gfx, asset, tr) => K.ok && !G.__noKit && !(gfx && gfx.kit === false) &&
    (!asset || (!!K.assets[asset] && (!K.assets[asset].tracks || !tr || K.assets[asset].tracks.includes(tr.id))));
  K.has = asset => !!K.assets[asset];

  // ---- the stands' own lights ----
  // A race stand at night is lit by its own fittings: a row of floods under the roof's front edge, aimed back and down at
  // the seats, strips under the roof over the upper rows, lamp heads on masts behind the top row where there is no roof,
  // small lamps at the stairs, the entrances and along the back. No light source of the scene stands for them: how much
  // of their light each vertex of a stand's piece gets is worked out here once a piece (aLamp, a byte; 1 = the lit
  // track's light), and the shader adds it where the clock has the floodlights on (K.standU). The fittings themselves are
  // one mesh for the whole circuit (K.standLights), in the floodlights' own group (js/render3d.js floodBuild).
  K.standU = { uStandE: { value: new THREE.Color(0, 0, 0) }, uStandC: { value: 1 } }; // (uStandC: the tone of the stands' bare concrete; the big cities' stands go up for the week, dark frames and dark cladding)
  const STAND_RE = /^stand_(main|concrete|bleacher|canopy)_r(\d+)_(bayv|bay|endL|endR)(seats)?$/, SDIM = {};
  // a type's sizes, from its seat rows (kit.json) and the model's own rules (stands/scripts/build_stand.py); u: metres
  // back from the front row's side of the piece (-z), y up
  const standDims = (type, R) => {
    const key = type + R;
    if (SDIM[key] !== undefined) return SDIM[key];
    const st = K.idx && K.idx.stands && K.idx.stands['stand_' + type + '_r' + R + '_bay'];
    if (!st || !st.rows || !st.rows.length) return (SDIM[key] = null);
    const t1 = [], t2 = []; let up = false, pr = -1;
    for (const [, , u, y, r] of st.rows) { if (r < pr) up = true; pr = r; const T = up ? t2 : t1; if (!T.length || T[T.length - 1][0] < u - 0.1) T.push([u, y]); }
    const main = type === 'main', T = main && t2.length ? t2 : t1, [ul, yl] = T[T.length - 1], D = { type, R, t1, t2, ul, yl, h: st.h };
    D.back = ul - 0.12 + (main ? 0.85 + 1.4 : 0.8 + { concrete: 1.6, bleacher: 0.9, canopy: 1.3 }[type]); // (the back wall)
    if (type === 'concrete' || main) { D.zr = u => yl + (main ? 3.1 : 3.9) + (D.back + 0.35 - u) * 0.045; D.uf = main ? 3.95 + 0.4 * (R - 14) : -0.85; D.yf = st.h - 1.04; }
    if (main) { const [ua, ya] = t1[t1.length - 1]; D.bal = ua + 2.08; D.glass = D.bal + 1.8; D.fl = ya; } // (the balcony's front, the suites' glass, their floor)
    // the lines of lamps the rows are lit by: [u, y, the way they aim (u, y), strength, how wide (0: a flood, 1: a strip)]
    const n = Math.max(1, T.length - 1), um = T[n >> 1][0], L = [];
    if (type === 'concrete') L.push([D.uf, D.yf, 0.72, -0.69, 2.3, 0], [ul * 0.5, D.zr(ul * 0.5) - 0.45, 0, -1, 0.62, 1], [ul * 0.92, D.zr(ul) - 0.45, 0, -1, 0.4, 1]);
    else if (main) L.push([D.uf, D.yf, 0.8, -0.6, 2.2, 0], [D.uf, D.yf, -0.12, -0.99, 3.2, 0], [um, D.zr(um) - 0.45, 0, -1, 0.6, 1], [ul * 0.97, D.zr(ul) - 0.45, 0, -1, 0.35, 1], [D.bal + 0.5, D.fl + 3.35, -0.3, -0.95, 0.5, 1]);
    else if (type === 'canopy') L.push([-0.8, yl + 2.75, 0.72, -0.69, 1.9, 0], [ul * 0.55, yl + 3.3, 0, -1, 0.7, 1]);
    else L.push([D.back + 0.45, yl + 7.6, -0.6, -0.8, 4.4, 0]);
    D.L = L;
    return (SDIM[key] = D);
  };
  // the light at a place of a stand (x along the bay, u back, y up; its normal: along, back, up), and what it is of
  const standAt = (D, x, u, y, nx, nu, ny, part) => {
    // the seating's own height here, both tiers
    const rk = T => { if (!T.length || u < T[0][0] - 0.6 || u > T[T.length - 1][0] + 0.9) return -1; let k = 0; while (k + 1 < T.length && T[k + 1][0] <= u + 0.3) k++; return T[k][1]; };
    const r1 = rk(D.t1), r2 = rk(D.t2), roof = D.zr ? D.zr(u) : 1e9;
    if (D.zr && y > roof - 0.02 && ny > 0.5) return 0; // (the roof's upper side)
    // the back wall, under a strip lamp a storey, brightest at a man's height; the light over an entrance
    if (nu > 0.7 && u > D.back - 0.4) return 0.02 + 0.29 * Math.exp(-(((y - 2.3) / 1.7) ** 2)) + (part === 'bayv' ? 0.3 * Math.exp(-(((y - 1.6) / 1.5) ** 2) - ((x - 5.4) / 2.2) ** 2) : 0);
    if ((part === 'endL' && nx < -0.6) || (part === 'endR' && nx > 0.6)) return 0.03; // (an end wall's outer face)
    // the pit of an entrance among the rows: its own lamp
    if (part === 'bayv' && x > 2.7 && x < 5.3 && r1 > 0 && y < r1 - 0.5 && y > r1 - 3.4) return 0.3 + 0.2 * Math.max(ny, 0);
    // the suites: a lit balcony and front
    if (D.glass && y > D.fl - 0.1 && y < D.fl + 3.6 && u > D.bal - 0.4 && u < D.glass + 0.4) return 0.3 + 0.15 * Math.max(ny, 0) + 0.1 * Math.max(-nu, 0);
    // under the seats and inside: a dim passage
    const top = Math.max(r2 > 0 && y > r2 - 1.2 ? r2 : -1, r1);
    if (top > 0 && y < top - 0.75 && u > D.t1[0][0]) return 0.05;
    let e = 0.05; // (light sent back and forth between the rows and the roof)
    for (const [lu, ly, au, ay, I, w] of D.L) {
      let du = lu - u, dy = ly - y; const d = Math.max(0.9, Math.hypot(du, dy)); du /= d; dy /= d;
      const c = -(du * au + dy * ay), a = w ? Math.max(c, 0) : Math.min(1, Math.max(0, (c - 0.35) / 0.5));
      e += I * Math.max(0.12 * Math.abs(nx), nu * du + ny * dy, 0) * a / d;
    }
    // what faces down (the roof's sheet, its beams) has the light the lit rows send back up, most over the front rows; a
    // canopy's white cloth takes more of it, and lets some through to its upper side
    if (ny < -0.4 && y > D.yl + 1.5) e += (D.type === 'canopy' ? 0.38 : 0.28) * (1 - 0.35 * Math.min(1, Math.max(0, u / D.back)));
    else if (D.type === 'canopy' && ny > 0.3 && y > D.yl + 2) return 0.1;
    else if (y > D.yl + 1.5) e += 0.06;
    const bk = Math.min(1, Math.max(0, u / D.back)); // (aimed from the roof's front edge, and photographs show it: the front rows bright, the last ones a third of that)
    return e * (1.15 - 0.8 * bk * bk * (3 - 2 * bk));
  };
  // how far back a stand piece reaches behind its front edge, metres (0: not a stand)
  K.standDepth = asset => { const m = STAND_RE.exec(asset), D = m && standDims(m[1], +m[2]); return D ? D.back + 1 : 0; };
  // how much of the stands' light a person has at a place of a piece (the seated crowd, js/render3d.js), 0 to 1
  K.standLight = (asset, x, u, y) => { const m = STAND_RE.exec(asset), D = m && standDims(m[1], +m[2]); const w = D && D.type === 'bleacher'; /* (lit from behind and above: the heads and the shoulders) */ return D ? Math.min(1, standAt(D, x, u, y + 0.9, 0, w ? -0.2 : -0.62, w ? 0.98 : 0.62, m[3])) : 0; };
  // aLamp for a stand piece's geometry (every stand's, a missing attribute reads the last draw's)
  const lampAttr = (asset, raw, g, lv) => {
    const n = raw.pos.length / 3, A = new Uint8Array(n), m = STAND_RE.exec(asset), D = m && standDims(m[1], +m[2]), P = raw.pos, N = raw.nrm;
    // (under: the lighter levels' roof is one bare sheet, without the ribs and purlins that shade the full one)
    const under = lv && D && D.type !== 'canopy' ? 0.62 : 1;
    if (D) for (let k = 0; k < n; k++) { const o = k * 3; A[k] = Math.round(255 * Math.min(1, standAt(D, P[o], -P[o + 2], P[o + 1], N[o], -N[o + 2], N[o + 1], m[3]) * (N[o + 1] < -0.4 && P[o + 1] > D.yl + 1.5 ? under : 1))); }
    g.setAttribute('aLamp', new THREE.BufferAttribute(A, 1, true));
  };
  // (after `common`, so after the line that sets R3_FLOOD: js/r3-shaders.js puts that one first of all)
  // the shader's part: `from` is the vertex shader's value (the pieces' aLamp; the crowd keeps it elsewhere)
  K.standLit = (sh, from) => {
    Object.assign(sh.uniforms, K.standU);
    const own = from === 'aLamp';
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\n#ifdef R3_FLOOD\n' + (own ? 'attribute float aLamp; ' : '') + 'varying float vStandL;\n#endif').replace('#include <begin_vertex>', '#include <begin_vertex>\n#ifdef R3_FLOOD\n  vStandL = ' + from + ';\n#endif');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\n#ifdef R3_FLOOD\nvarying float vStandL; uniform vec3 uStandE;\n#endif').replace('#include <aomap_fragment>', '#ifdef R3_FLOOD\n  reflectedLight.indirectDiffuse += uStandE * vStandL * BRDF_Lambert(diffuseColor.rgb);\n#endif\n#include <aomap_fragment>');
  };
  // The fittings of a circuit's stands, and the lit rooms of its pit building. bays: [{ asset, x, y, z, h, sx (its
  // stretch along the stand), k (its place in its stand) }], as placed. Gives
  // { lamps (their lit faces and the lit rooms: position, uv, aL = colour and kind: 0 a lamp, 1 a strip, 2 a room behind
  // glass), box (their housings, bars and masts, coloured), pts (a point a fitting, for the far view), n }
  K.standLights = (bays, o = {}) => {
    const lite = !!o.lite, lp = [], lu = [], lc = [], li = [], bp = [], bn = [], bc = [], bi = [], pts = [];
    let B = null, cs = 1, sn = 0;
    const W = (x, y, z) => { const X = x * B.sx; return [B.x + X * cs + z * sn, B.y + y, B.z - X * sn + z * cs]; };
    const WN = (x, y, z) => [x * cs + z * sn, y, -x * sn + z * cs];
    // a lit face: centre, its half sides as vectors (its front: a x b), colour, kind
    const face = (c, a, b, rgb, kind, uv) => {
      const v = lp.length / 3;
      for (const [s, t] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) { lp.push(...W(c[0] + a[0] * s + b[0] * t, c[1] + a[1] * s + b[1] * t, c[2] + a[2] * s + b[2] * t)); lu.push(uv ? uv[0] + uv[1] * (s + 1) / 2 : 0, (t + 1) / 2); lc.push(rgb[0], rgb[1], rgb[2], kind); }
      li.push(v, v + 1, v + 2, v, v + 2, v + 3);
    };
    // a box: centre, half sizes, turned about X by t (its +z face tips up)
    const box = (c, hx, hy, hz, t, col) => {
      const ct = Math.cos(t || 0), st = Math.sin(t || 0), R = (x, y, z) => [x, y * ct + z * st, -y * st + z * ct];
      for (const [n, a, b] of [[[0, 0, 1], [1, 0, 0], [0, 1, 0]], [[0, 0, -1], [-1, 0, 0], [0, 1, 0]], [[1, 0, 0], [0, 0, -1], [0, 1, 0]], [[-1, 0, 0], [0, 0, 1], [0, 1, 0]], [[0, 1, 0], [1, 0, 0], [0, 0, -1]], [[0, -1, 0], [1, 0, 0], [0, 0, 1]]]) {
        const v = bp.length / 3, N = WN(...R(...n));
        for (const [s, q] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) { const p = R((n[0] + a[0] * s + b[0] * q) * hx, (n[1] + a[1] * s + b[1] * q) * hy, (n[2] + a[2] * s + b[2] * q) * hz); bp.push(...W(c[0] + p[0], c[1] + p[1], c[2] + p[2])); bn.push(...N); bc.push(...col); }
        bi.push(v, v + 1, v + 2, v, v + 2, v + 3);
      }
    };
    const DARK = [0.022, 0.024, 0.028], GREY = [0.36, 0.37, 0.38], WHITE = [1, 0.965, 0.9], WARM = [1, 0.84, 0.62], COOL = [1, 0.95, 0.86];
    // a flood head: a flat housing with its lit face, aimed along (0, ay, az)
    const head = (x, y, z, ay, az, s = 1) => {
      const t = Math.atan2(ay, az); // (the housing's +z along the aim)
      box([x, y, z], 0.3 * s, 0.2 * s, 0.07, t, DARK);
      const ca = Math.cos(t), sa = Math.sin(t), f = 0.075;
      face([x, y + sa * f, z + ca * f], [0.27 * s, 0, 0], [0, ca * 0.17 * s, -sa * 0.17 * s], WHITE, 0);
      pts.push(...W(x, y + sa * 0.12, z + ca * 0.12), ...WN(0, sa, ca));
    };
    // a strip: a thin batten along the bay, lit below
    const strip = (x, y, z, l, rgb = COOL) => { if (!lite) box([x, y + 0.05, z], l / 2 + 0.03, 0.045, 0.07, 0, GREY); face([x, y - 0.002, z], [l / 2, 0, 0], [0, 0, 0.055], rgb, 1); };
    for (const b of bays) {
      // (a pit garage: the rooms on its first floor, behind their glass on the lane's side and on the paddock's)
      const pg = /^garage_(modern|concrete)_/.exec(b.asset);
      if (pg) {
        B = b; cs = Math.cos(b.h); sn = Math.sin(b.h); const sd = (Math.abs(Math.round(b.x * 7.3 + b.z * 3.1)) % 97) * 2;
        if (pg[1] === 'modern') face([7, 7.86, -0.405], [7, 0, 0], [0, 1.62, 0], [1, 0.9, 0.76], 2, [sd, 14]); else face([7, 7.85, -0.305], [7, 0, 0], [0, 1.03, 0], [1, 0.9, 0.76], 2, [sd, 14]);
        face([7, 7.8, -9.055], [-6, 0, 0], [0, 0.78, 0], [1, 0.88, 0.7], 2, [sd + 41, 12]);
        continue;
      }
      // (a single window of a building of its own, w by hh its half sizes)
      if (b.asset === 'room') { B = b; cs = Math.cos(b.h); sn = Math.sin(b.h); face([0, 0, 0], [b.w, 0, 0], [0, b.hh, 0], [1, 0.88, 0.7], 2, [(Math.abs(Math.round(b.x * 7.3 + b.z * 3.1 + b.y)) % 97) * 2, 2]); continue; }
      const m = STAND_RE.exec(b.asset), D = m && standDims(m[1], +m[2]);
      if (!D) continue;
      B = b; cs = Math.cos(b.h); sn = Math.sin(b.h);
      const part = m[3], k = b.k | 0, seed = (Math.abs(Math.round(b.x * 7.3 + b.z * 3.1)) % 97) * 2;
      if (D.zr) {
        // the front edge: under the fascia, two on the model's own fitting's line toward the lower rows and the track, two
        // behind them at the seats
        const z = -D.uf, y = D.yf;
        for (const x of lite ? [2] : [2, 6]) head(x, y - 0.12, z + 0.02, -0.86, 0.5);
        for (const x of lite ? [6] : [0.4, 4]) head(x, y - 0.02, z - 0.3, -0.62, -0.78);
        // under the roof, over the rows
        for (const f of D.type === 'main' ? [0.45, 0.95] : [0.5, 0.92]) {
          const u = D.type === 'main' ? D.t2[0][0] + (D.ul - D.t2[0][0]) * f : D.ul * f;
          for (const x of lite ? [4] : [2, 6]) strip(x, D.zr(u) - 0.42, -u, lite ? 3.4 : 2.4);
        }
      } else if (D.type === 'canopy') {
        // a bar along the canopy's front edge, from corner to corner, its heads at the rows and the track
        const y = D.yl + 2.75;
        box([4, y + 0.24, 0.72], 4, 0.035, 0.035, 0, GREY);
        for (const x of lite ? [2] : [1, 5]) head(x, y, 0.7, -0.66, -0.75);
        for (const x of lite ? [6] : [3, 7]) head(x, y, 0.76, -0.86, 0.5);
        strip(4, D.yl + 3.3, -D.ul * 0.55, lite ? 3.4 : 2.8);
      } else if (k % 2 === 0) {
        // no roof: a mast behind the top row every second bay, its bar of heads over the rows
        const zm = -(D.back + 0.45), ym = D.yl + 7.6;
        box([4, (ym - 0.6) / 2, zm], 0.1, (ym + 0.6) / 2, 0.1, 0, GREY); box([4, ym, zm + 0.12], 1.7, 0.05, 0.05, 0, GREY);
        for (const x of lite ? [3, 5] : [2.6, 3.55, 4.45, 5.4]) head(x, ym + 0.02, zm + 0.28, -0.72, 0.69, 1.25);
      }
      if (D.glass) {
        // the suites behind their glass, and the balcony's lamps before them
        face([4, D.fl + 1.62, -(D.glass - 0.035)], [4, 0, 0], [0, 1.5, 0], [1, 0.9, 0.76], 2, [seed, 8]);
        for (const x of lite ? [4] : [2, 6]) strip(x, D.fl + 3.42, -(D.bal + 0.7), lite ? 2.4 : 1.6, WARM);
      }
      // the back: a strip lamp on the wall, the entrance's rooms and its sign's lamp
      if (D.type !== 'bleacher') strip(part === 'bayv' ? 2 : 4, 3.45, -(D.back + 0.42), 1.5);
      if (part === 'bayv' && D.type !== 'canopy' && D.type !== 'bleacher') { face([5.7, 1.35, -(D.back + 0.235)], [-1.5, 0, 0], [0, 1.15, 0], [1, 0.88, 0.7], 2, [seed + 3, 3]); }
      // the stairs: a thin light under each step's edge up the aisle
      if (!lite) for (const T of [D.t1, D.t2]) for (let q = 1; q < T.length; q++) face([4, T[q][1] - 0.075, -(T[q][0] - 0.12 - 0.012)], [0.8, 0, 0], [0, 0.014, 0], WARM, 3);
    }
    const lamps = new THREE.BufferGeometry(), bx = new THREE.BufferGeometry(), F = (g, n, a, s) => g.setAttribute(n, new THREE.BufferAttribute(new Float32Array(a), s));
    F(lamps, 'position', lp, 3); F(lamps, 'uv', lu, 2); F(lamps, 'aL', lc, 4); lamps.setIndex(li);
    F(bx, 'position', bp, 3); F(bx, 'normal', bn, 3); F(bx, 'color', bc, 3); F(bx, 'uv', new Array(bp.length / 3 * 2).fill(0), 2); bx.setIndex(bi);
    return { lamps, box: bx, pts: new Float32Array(pts), n: pts.length / 6, tris: (li.length + bi.length) / 3 };
  };

  // ---- the group's material: the scene's standard material with the atlas, patched by js/r3-shaders.js
  // (fog, night lights, wet) with the rest of the circuit ----
  K.CONC = { value: new THREE.Vector3(1.02, 1.0, 0.94) }; // (bare concrete's warmth, before the picture's saturation enlarges it by two thirds)
  K.STEEL = { barriers_armco: [1.86, 1.82, 1.78, 0.8, 1.15], barriers_fence: [1.81, 1.77, 1.73, 0.84, 1.05] };
  K.material = group => {
    if (K.mats[group]) return K.mats[group];
    const T = F1.R3T, a = T.photo('kit_' + group + '_arm', 1, false);
    const m = new THREE.MeshStandardMaterial({ map: T.photo('kit_' + group + '_c', 1, true), normalMap: T.photo('kit_' + group + '_n', 1, false),
      aoMap: a, roughnessMap: a, metalnessMap: a, roughness: 1, metalness: 1, aoMapIntensity: 1 });
    m.userData.wetK = [0.6, 0.75]; // (darkening and gloss when wet: between the road's and the paint's)
    // (galvanised steel, the rails and the fences' posts: the sheets hold it as 0.24 of the light at metalness 0.64 and
    // roughness 0.58, a dull half-metal whose broad sheen took one colour from the sun: at 17:36 the rails read as wooden
    // planks. Zinc reflects about 0.6 of the light, dulled by weather here to 0.45, neutral (the sky it mirrors brings the blue: with a blue of its own it read as painted), and mirrors sky and ground softly)
    const st = K.STEEL[group]; if (st) { m.color.setRGB(st[0], st[1], st[2]); m.roughness = st[3]; m.metalness = st[4]; }
    m.userData.patchKey = 'kit';
    const gr = K.idx && K.idx.groups[group];
    if (gr && gr.layers === 2 && K.det) { m.userData.patchKey = 'kit2'; m.userData.patchExtra = twoLayer; m.userData.twoLayer = true; }
    // A stand's sheet is spread wide over its end walls, and the texture compression keeps colour in 4 texel blocks: bare
    // concrete showed pink and green patches a hand wide. Texels that are nearly grey go to grey; seats and signs keep theirs.
    else if (/^stand_/.test(group)) {
      m.userData.patchKey = 'kitgrey_sl';
      m.userData.patchExtra = sh => { K.standLit(sh, 'aLamp'); sh.fragmentShader = 'uniform float uStandC;\n' + sh.fragmentShader.replace('#include <map_fragment>', '#include <map_fragment>\n  { float gHi = max(diffuseColor.r, max(diffuseColor.g, diffuseColor.b)), gLo = min(diffuseColor.r, min(diffuseColor.g, diffuseColor.b));\n    diffuseColor.rgb = mix(vec3(dot(diffuseColor.rgb, vec3(0.2126, 0.7152, 0.0722))) * vec3(1.02, 1.0, 0.965) * uStandC, diffuseColor.rgb, smoothstep(0.2, 0.42, (gHi - gLo) / max(gHi, 1e-4))); }'); };
    }
    // (the concrete walls' sheet the same way, kept at the concrete's own faint warmth)
    else if (group === 'barriers_concrete') {
      m.userData.patchKey = 'kitgrey_c';
      m.userData.patchExtra = sh => { sh.uniforms.uConcW = K.CONC; sh.fragmentShader = 'uniform vec3 uConcW;\n' + sh.fragmentShader.replace('#include <map_fragment>', '#include <map_fragment>\n  { float gHi = max(diffuseColor.r, max(diffuseColor.g, diffuseColor.b)), gLo = min(diffuseColor.r, min(diffuseColor.g, diffuseColor.b));\n    diffuseColor.rgb = mix(vec3(dot(diffuseColor.rgb, vec3(0.2126, 0.7152, 0.0722))) * uConcW, diffuseColor.rgb, smoothstep(0.24, 0.45, (gHi - gLo) / max(gHi, 1e-4))); }'); };
    }
    return (K.mats[group] = m);
  };
  // the two-layer patch (see the top): UV1 split into metres and class in the vertex shader, the detail
  // read twice from shifted copies blended along a slow noise beyond 6 m (noTile's technique 3)
  const TWO_V = 'attribute vec2 kitUv; varying vec2 vKitUv; varying float vKitL; uniform float kitTile[16];\n';
  const TWO_F = ['precision highp sampler2DArray;',
    'uniform sampler2DArray kitD0, kitD1; uniform vec2 kitDet; varying vec2 vKitUv; varying float vKitL;',
    'float kH(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }',
    'float kN(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);',
    '  return mix(mix(kH(i), kH(i + vec2(1.0, 0.0)), f.x), mix(kH(i + vec2(0.0, 1.0)), kH(i + vec2(1.0, 1.0)), f.x), f.y); }',
    'vec2 kGX, kGY, kOA, kOB; float kF, kK;',
    'void kitPrep(float d) {',
    '  kK = smoothstep(6.0, 14.0, d);',
    '  float k = kN(vKitUv * 0.55) * 0.65 + kN(vKitUv * 1.9 + 5.3) * 0.35;',
    '  kGX = dFdx(vKitUv); kGY = dFdy(vKitUv);',
    '  float l = k * 9.0, ia = floor(l); kF = fract(l);',
    '  kOA = sin(vec2(3.0, 7.0) * ia); kOB = sin(vec2(3.0, 7.0) * (ia + 1.0)); }',
    'vec4 kitTex(sampler2DArray s) {',
    '  float L = floor(vKitL + 0.5);',
    '  vec4 c0 = textureGrad(s, vec3(vKitUv, L), kGX, kGY);',
    '  if (kK <= 0.0) return c0;',
    '  vec4 a = textureGrad(s, vec3(vKitUv + kOA, L), kGX, kGY), b = textureGrad(s, vec3(vKitUv + kOB, L), kGX, kGY);',
    '  return mix(c0, mix(a, b, smoothstep(0.42, 0.58, kF - 0.04 * dot(a - b, vec4(1.0)))), kK);',
    '}', ''].join('\n');
  function twoLayer(sh) {
    Object.assign(sh.uniforms, KU);
    sh.vertexShader = TWO_V + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n  { float c = floor((kitUv.x + 512.0) / ' + (K.detailStride || 1024).toFixed(1) + '); vKitL = c; vKitUv = vec2(kitUv.x - c * ' + (K.detailStride || 1024).toFixed(1) + ', kitUv.y) / kitTile[int(clamp(c, 0.0, 15.0))]; }');
    sh.fragmentShader = TWO_F + sh.fragmentShader
      .replace('void main() {', 'void main() {\n  kitPrep(length(vViewPosition)); vec4 kd0 = kitTex(kitD0);')
      .replace('#include <map_fragment>', '#include <map_fragment>\n  diffuseColor.rgb *= mix(vec3(1.0), kd0.rgb * 2.0, kitDet.x);')
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\n  roughnessFactor = clamp(roughnessFactor * mix(1.0, kd0.a * 2.0, kitDet.x), 0.03, 1.0);')
      .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\n  { vec4 kd1 = kitTex(kitD1); vec3 dn = kd1.xyz * 2.0 - 1.0; mat3 kt = getTangentFrame(-vViewPosition, normal, vKitUv);\n' +
        '    normal = normalize(normal + (kt[0] * dn.x + kt[1] * dn.y) * kitDet.y); diffuseColor.rgb *= mix(1.0, kd1.a, 0.7 * kitDet.x); }');
  }

  // ---- chunks and LOD ----
  // A chunk: its centre and radius in the ground plane and its meshes by LOD. o.lod: [LOD0 to, LOD1 to]
  // metres from the chunk's edge; o.far: drawn to (as the circuit's other far-culled meshes), o.farLite: the same on the low presets
  function chunkOf(root, x, z, r, meshes, o) {
    const ch = { x, z, r, lods: meshes, d0: (o.lod || [70, 220])[0], d1: (o.lod || [70, 220])[1], far: o.far || 900, farL: o.farLite || o.far || 900, cur: -2, near: meshes.length < 2 && (o.far || 900) < 200 };
    for (const l of meshes) for (const m of l) { m.visible = false; m.userData.noSplit = true; m.userData.noProxy = true; m.userData.kit = 1; m.matrixAutoUpdate = false; m.updateMatrix(); root.add(m); K.stats.meshes++; }
    (root.userData.kitChunks || (root.userData.kitChunks = [])).push(ch);
    K.stats.chunks++;
    return ch;
  }
  // every frame: the level of each chunk from the camera (lift: the scene's far-cull widening for a high camera)
  // (the low presets, K.lodK under 1: never the closest level, which is for a camera standing at a barrier; the second one
  // casts the shadow in its place, and the farthest is thinned further, js/r3-lod.js, in cells of a pixel or so at 60 m)
  const SHADOW_CELL = 0.14, FAR_CELL = 0.12; // metres
  const thinG = new WeakMap(), SHONLY = new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false });
  // (kept by the shape's own positions, which all its chunks share; an instanced one gets its own instances back)
  const isThin = (g, cell) => !!(thinG.get(g.attributes.position) || {})[cell];
  function lighter(g, cell, o) {
    const k = g.attributes.position; let T = thinG.get(k); if (!T) thinG.set(k, T = {});
    const t = T[cell] || (T[cell] = F1.R3Lod.cluster(g, cell, o));
    if (!g.isInstancedBufferGeometry) return t;
    return Object.assign(new THREE.InstancedBufferGeometry(), { index: t.index, attributes: Object.assign({}, t.attributes, instOf(g)), instanceCount: g.instanceCount, boundingBox: g.boundingBox, boundingSphere: g.boundingSphere });
  }
  const thrown = g => lighter(g, SHADOW_CELL, { nrm: false, uv: 0 }), farthest = g => lighter(g, FAR_CELL, { uv: 0.25 });
  // (what liteChunks puts on, made one at a time beforehand, js/render3d.js lighterCopiesG)
  K.lighterCopiesG = function* (root) {
    const list = root && root.userData.kitChunks;
    if (!list || K.lodK >= 1 || !F1.R3Lod) return;
    for (const { lods } of list) {
      for (const m of lods.length > 1 ? lods[1] : []) {
        if (!m.userData.cast1 || m.isInstancedMesh || isThin(m.geometry, SHADOW_CELL)) continue;
        thrown(m.geometry);
        yield 'lighter copy';
      }
      for (const m of lods.length > 2 ? lods[2] : []) {
        const g = m.userData.g0 || m.geometry;
        if (isThin(g, FAR_CELL)) continue;
        farthest(g);
        yield 'lighter copy';
      }
    }
  };
  function liteChunks(list, on) {
    list.lite = on;
    for (const ch of list) {
      ch.cur = -2; for (const ls of ch.lods) for (const m of ls) m.visible = false;
      if (ch.lods.length > 1) for (const m of ch.lods[1]) {
        // (its shadow comes from a copy in 14 cm cells, about the shadow map's texel, that is drawn into the shadow map only)
        if (on && m.userData.cast1 && !m.userData.sh && F1.R3Lod && !m.isInstancedMesh) {
          const g = m.geometry, t = thrown(g), q = new THREE.Mesh(t, SHONLY); q.userData.shOnly = q.userData.noSplit = true;
          if (m.userData.dm) q.customDepthMaterial = m.userData.dm; q.castShadow = true; q.matrixAutoUpdate = false; if (F1.R3Shadow) q.layers.set(F1.R3Shadow.SHADOW_ONLY); m.add(q); m.userData.sh = q;
        }
        if (m.userData.sh) m.userData.sh.visible = on; else if (m.userData.cast1) m.castShadow = on;
      }
      if (ch.lods.length > 2 && F1.R3Lod) for (const m of ch.lods[2]) {
        if (!m.userData.g0) m.userData.g0 = m.geometry;
        m.geometry = on ? farthest(m.userData.g0) : m.userData.g0;
      }
    }
  }
  const instOf = g => { const o = {}; for (const k in g.attributes) if (g.attributes[k].isInstancedBufferAttribute) o[k] = g.attributes[k]; return o; };
  K.update = (root, cam, lift = 1) => {
    const list = root && root.userData.kitChunks;
    if (!list) return;
    const lite = K.lodK < 1;
    if (list.lite !== lite) liteChunks(list, lite);
    for (const ch of list) {
      if (lite && ch.near) { if (ch.cur !== -1) { for (const m of ch.lods[0]) m.visible = false; ch.cur = -1; } continue; } // (a stand's modelled seats: its rows painted on the lighter level do)
      const dx = ch.x - cam.x, dz = ch.z - cam.z, d = Math.max(0, Math.sqrt(dx * dx + dz * dz) - ch.r);
      const hy = ch.cur >= 0 ? 4 : 0; // (a few metres' hysteresis so a chunk on a boundary does not flicker)
      let l = !lite && d < ch.d0 + (ch.cur === 0 ? hy : -hy) ? 0 : d < ch.d1 * K.lodK + (ch.cur === 1 ? hy : -hy) ? 1 : d < (lite ? ch.farL : ch.far) * lift ? 2 : -1;
      if (l >= ch.lods.length) l = ch.lods.length - 1;
      if (lite && l >= 0 && ch.lods.length > 1 && l < 1) l = 1;
      if (l === ch.cur) continue;
      if (ch.cur >= 0) for (const m of ch.lods[ch.cur]) m.visible = false;
      if (l >= 0) for (const m of ch.lods[l]) m.visible = true;
      ch.cur = l;
    }
  };
  // all chunks shown at one level (tools: -1 hides, null back to distance)
  K.force = (root, l) => { for (const ch of (root && root.userData.kitChunks) || []) { for (const ls of ch.lods) for (const m of ls) m.visible = false; if (l != null && l >= 0) for (const m of ch.lods[Math.min(l, ch.lods.length - 1)]) m.visible = true; ch.cur = l == null ? -2 : l; } };

  // The bend: a module vertex's x (0..iB.w) along the Hermite curve from iA.xyz to iB.xyz, tangents from
  // the track side at either end (iC: its x, z at the start, then at the end), z toward the track side,
  // y up. After three's own begin_vertex, so the scene's patches that follow see the bent position.
  const BEND_PARS = 'attribute vec4 iA; attribute vec4 iB; attribute vec4 iC;\n' +
    'vec2 kitF(float t) { return normalize(mix(iC.xy, iC.zw, clamp(t, 0.0, 1.0))); }\n' +
    'vec3 kitBend(vec3 p) { float t = p.x / iB.w, t2 = t * t, t3 = t2 * t; vec2 F = kitF(t), T0 = vec2(iC.y, -iC.x), T1 = vec2(iC.w, -iC.z);\n' +
    '  float c = length(iB.xz - iA.xz); vec2 q = (2.0 * t3 - 3.0 * t2 + 1.0) * iA.xz + (t3 - 2.0 * t2 + t) * c * T0 + (3.0 * t2 - 2.0 * t3) * iB.xz + (t3 - t2) * c * T1;\n' +
    '  return vec3(q.x + F.x * p.z, mix(iA.y, iB.y, t) + p.y, q.y + F.y * p.z); }\n';
  function bendPatch(sh, depthOnly) {
    sh.vertexShader = BEND_PARS + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n  transformed = kitBend(position);');
    if (!depthOnly) sh.vertexShader = sh.vertexShader.replace('#include <beginnormal_vertex>', '#include <beginnormal_vertex>\n  { vec2 F = kitF(position.x / iB.w), T = vec2(F.y, -F.x); objectNormal = vec3(T.x * normal.x + F.x * normal.z, normal.y, T.y * normal.x + F.y * normal.z); }');
  }
  let depthM = null;
  const bendDepth = () => {
    if (depthM) return depthM;
    depthM = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking });
    depthM.onBeforeCompile = sh => bendPatch(sh, true);
    depthM.customProgramCacheKey = () => 'kitBendDepth';
    return depthM;
  };
  K.bendMaterial = group => {
    const key = group + '|bend';
    if (K.mats[key]) return K.mats[key];
    const src = K.material(group), m = src.clone(), prev = src.userData.patchExtra;
    m.userData = { wetK: src.userData.wetK, patchKey: 'kitbend' + (prev ? src.userData.patchKey : ''), patchExtra: sh => { if (prev) prev(sh); bendPatch(sh, false); } };
    return (K.mats[key] = m);
  };
  // a part's material: 'ad' the caller's sponsor material; else the atlas the part is named after (a glb
  // material's name), or the asset's first atlas for older files
  const atlasOf = (a, part) => (K.idx && K.idx.groups[part] ? part : a.group);
  const matOf = (a, part, o, bend) => (part === 'ad' ? (o.adMat ? (bend ? adBend(o.adMat) : o.adMat) : null) : bend ? K.bendMaterial(atlasOf(a, part)) : K.material(atlasOf(a, part)));
  const adB = new Map();
  const adBend = m => {
    if (!adB.has(m)) {
      const b = m.clone(), prev = m.userData.patchExtra, key = m.userData.patchKey || '';
      b.userData = Object.assign({}, m.userData, { patchKey: 'kitbend' + key, patchExtra: sh => { if (prev) prev(sh); bendPatch(sh, false); } });
      delete b.userData.r3s;
      adB.set(m, b); K.mats['ad|' + m.uuid] = b;
    }
    return adB.get(m);
  };

  // ---- instances: list of { x, y, z, h (heading about +Y, 0: local +X along world +X), s (scale or [x, y, z]), v (variant) }
  // (a stepped builder run in one go, for the callers that do not build in steps)
  const inOneGo = work => {
    let r = work.next();
    while (!r.done) r = work.next();
    return r.value;
  };
  K.instances = (root, asset, list, o) => inOneGo(K.instancesG(root, asset, list, o));
  K.instancesG = function* (root, asset, list, o = {}) {
    const a = K.assets[asset];
    if (!a || !list.length) return [];
    const cell = o.cell || 80, cells = new Map();
    for (const it of list) {
      const key = Math.floor(it.x / cell) + ',' + Math.floor(it.z / cell) + ',' + ((it.v | 0) % a.variants.length);
      (cells.get(key) || cells.set(key, []).get(key)).push(it);
    }
    const M4 = new THREE.Matrix4(), Q = new THREE.Quaternion(), P = new THREE.Vector3(), S = new THREE.Vector3(), Y = new THREE.Vector3(0, 1, 0), out = [];
    for (const [key, its] of cells) {
      const vi = +key.split(',')[2], va = a.variants[vi];
      let cx = 0, cz = 0;
      for (const it of its) { cx += it.x; cz += it.z; }
      cx /= its.length; cz /= its.length;
      let r = 0;
      for (const it of its) r = Math.max(r, Math.hypot(it.x - cx, it.z - cz));
      r += Math.max(va.x1 - va.x0, 1);
      const meshes = [];
      for (const [l, raws] of va.lods.entries()) {
        yield 'kit pieces';
        if (!va.geos[l]) va.geos[l] = {};
        const ms = [];
        for (const part in raws) {
          const mt = matOf(a, part, o);
          if (!mt) continue;
          const g = va.geos[l][part] || (va.geos[l][part] = geoOf(raws[part]));
          if (/^stand_/.test(asset) && !g.attributes.aLamp) lampAttr(asset, raws[part], g, l); // (the light of the stand's own lamps)
          const im = new THREE.InstancedMesh(g, mt, its.length);
          its.forEach((it, i) => {
            const s = it.s == null ? 1 : it.s;
            S.set(...(Array.isArray(s) ? s : [s, s, s])); Q.setFromAxisAngle(Y, it.h || 0); P.set(it.x, it.y, it.z);
            im.setMatrixAt(i, M4.compose(P, Q, S));
          });
          im.computeBoundingSphere();
          im.castShadow = l === 0 && o.cast !== false && !(part === 'ad' && o.adCast === false); im.userData.cast1 = l === 1 && o.cast !== false && !(part === 'ad' && o.adCast === false); im.receiveShadow = true;
          K.stats.tris += its.length * raws[part].idx.length / 3;
          ms.push(im);
        }
        meshes.push(ms);
      }
      out.push(chunkOf(root, cx, cz, r, meshes, o));
    }
    return out;
  };
  // heading for instances() that turns local +X to the world direction (dx, dz)
  K.heading = (dx, dz) => Math.atan2(-dz, dx);

  // ---- modules bent along a line and merged ----
  // pts: [{ x, y (ground), z, fx, fz (unit, the way the track side faces) }] in order along the line.
  // Modules are laid end to end, as many as fit, stretched a little to close the run (o.fit false: their
  // own length, the last one dropped if it would overhang). Each vertex's x becomes a distance along
  // the line, its z an offset toward the track side, its y a height over the ground there.
  // o: { seed, chunk (m, 150), lod, far, cast, adMat, adCast (false: the ad part casts no shadow, as an
  // alpha-tested mesh), gap (m between modules), pick(i) variant }
  K.runG = function* (root, asset, pts, o = {}) {
    const a = K.assets[asset];
    if (!a || pts.length < 2) return [];
    // the line oriented so its direction, up and the track side form the module's own right-handed frame
    {
      const p0 = pts[0], p1 = pts[1], tx = p1.x - p0.x, tz = p1.z - p0.z;
      if (-tz * p0.fx + tx * p0.fz < 0) pts = pts.slice().reverse();
    }
    const n = pts.length, S = new Float64Array(n);
    for (let i = 1; i < n; i++) S[i] = S[i - 1] + Math.hypot(pts[i].x - pts[i - 1].x, pts[i].z - pts[i - 1].z);
    const total = S[n - 1], L0 = a.len + (o.gap || 0);
    let nm = o.fit === false ? Math.floor(total / L0) : Math.max(1, Math.round(total / L0));
    if (nm < 1) return [];
    const k = o.fit === false ? 1 : total / (nm * L0); // stretch
    let rs = (o.seed || 1) * 9301 + 49297;
    const rnd = () => ((rs = (rs * 9301 + 49297) % 233280) / 233280);
    // where s falls on the line: point, track side, direction (cursor kept: vertices of one module are near)
    let seg = 0;
    const at = (s, out) => {
      s = Math.max(0, Math.min(total, s));
      while (seg > 0 && S[seg] > s) seg--;
      while (seg < n - 2 && S[seg + 1] < s) seg++;
      const a0 = pts[seg], a1 = pts[seg + 1], len = S[seg + 1] - S[seg], t = len > 1e-6 ? (s - S[seg]) / len : 0;
      out.x = a0.x + (a1.x - a0.x) * t; out.y = a0.y + (a1.y - a0.y) * t; out.z = a0.z + (a1.z - a0.z) * t;
      let fx = a0.fx + (a1.fx - a0.fx) * t, fz = a0.fz + (a1.fz - a0.fz) * t; const fl = Math.hypot(fx, fz) || 1;
      out.fx = fx / fl; out.fz = fz / fl;
      out.tx = out.fz; out.tz = -out.fx; // (direction: the module's +X, with up and the track side right-handed)
      return out;
    };
    // the modules (variant, start) and the chunks they fall in, then each chunk's buffers sized and
    // filled in typed arrays (a lap of barrier is a few hundred thousand vertices: no growing arrays)
    const chunkLen = o.chunk || 150, Q = {}, chunks = [], plan = [];
    let cur = null;
    for (let i = 0; i < nm; i++) {
      const vi = o.pick ? o.pick(i) % a.variants.length : Math.floor(rnd() * a.variants.length), s0 = i * L0 * k;
      if (!cur || s0 - cur.s >= chunkLen) plan.push(cur = { s: s0, mods: [] });
      cur.mods.push([vi, s0]);
    }
    if (!o.cpu) {
      // Bent on the GPU (default): each chunk draws its modules as instances of the one module mesh,
      // each instance carrying where its module starts and ends on the line and which way the track
      // side faces there; the vertex shader lays the module along the Hermite curve between them
      // (bendPatch). A lap of barrier costs its instance data, not a copy of every module.
      const base = root.userData.kitBase || (root.userData.kitBase = new Map()), P0 = {}, P1 = {};
      const own = (vi, l, part) => { // (this circuit's own attribute objects: a circuit let go frees its buffers alone)
        const key = asset + '|' + vi + '|' + l + '|' + part;
        if (!base.has(key)) {
          const va = a.variants[vi], r = va.lods[l][part], g = new THREE.BufferGeometry();
          g.setAttribute('position', new THREE.BufferAttribute(r.pos, 3)); g.setAttribute('normal', new THREE.BufferAttribute(r.nrm, 3)); g.setAttribute('uv', new THREE.BufferAttribute(r.uv, 2));
          if (r.kuv) g.setAttribute('kitUv', new THREE.BufferAttribute(r.kuv, 2));
          g.setIndex(new THREE.BufferAttribute(r.pos.length / 3 > 65535 ? r.idx : (r.i16 || (r.i16 = Uint16Array.from(r.idx))), 1));
          base.set(key, g);
        }
        return base.get(key);
      };
      for (const c of plan) {
        yield 'kit run';
        const byV = new Map();
        for (const [vi, s0] of c.mods) (byV.get(vi) || byV.set(vi, []).get(vi)).push(s0);
        const nl = Math.max(...[...byV.keys()].map(vi => a.variants[vi].lods.length));
        const box = new THREE.Box3(), meshes = [];
        for (let l = 0; l < nl; l++) meshes.push([]);
        for (const [vi, starts] of byV) {
          const va = a.variants[vi], n2 = starts.length, A = new Float32Array(n2 * 4), B = new Float32Array(n2 * 4), C = new Float32Array(n2 * 4);
          starts.forEach((s0, j) => {
            at(s0, P0); at(s0 + a.len * k, P1);
            A.set([P0.x, P0.y, P0.z, 0], j * 4); B.set([P1.x, P1.y, P1.z, a.len], j * 4); C.set([P0.fx, P0.fz, P1.fx, P1.fz], j * 4);
            box.expandByPoint(new THREE.Vector3(P0.x, P0.y - 0.5, P0.z)); box.expandByPoint(new THREE.Vector3(P1.x, P1.y + va.h + 0.5, P1.z));
          });
          const iA = new THREE.InstancedBufferAttribute(A, 4), iB = new THREE.InstancedBufferAttribute(B, 4), iC = new THREE.InstancedBufferAttribute(C, 4);
          for (let l = 0; l < nl; l++) {
            const lv = Math.min(l, va.lods.length - 1);
            for (const part in va.lods[lv]) {
              const mt = matOf(a, part, o, true);
              if (!mt) continue;
              const b = own(vi, lv, part), g = new THREE.InstancedBufferGeometry();
              g.index = b.index;
              for (const nm of ['position', 'normal', 'uv', 'kitUv']) if (b.attributes[nm]) g.setAttribute(nm, b.attributes[nm]);
              g.setAttribute('iA', iA); g.setAttribute('iB', iB); g.setAttribute('iC', iC);
              g.instanceCount = n2;
              meshes[l].push([g, mt, part]);
              K.stats.tris += n2 * b.index.count / 3;
            }
          }
        }
        box.expandByScalar(1.5);
        const sph = box.getBoundingSphere(new THREE.Sphere());
        const ms = meshes.map((list, l) => list.map(([g, mt, part]) => {
          g.boundingBox = box.clone(); g.boundingSphere = sph.clone();
          const m = new THREE.Mesh(g, mt);
          m.castShadow = l === 0 && o.cast !== false && !(part === 'ad' && o.adCast === false); m.userData.cast1 = l === 1 && o.cast !== false && !(part === 'ad' && o.adCast === false); m.receiveShadow = true;
          if (m.castShadow) m.customDepthMaterial = bendDepth(); else if (m.userData.cast1) m.userData.dm = bendDepth();
          return m;
        }));
        chunks.push(chunkOf(root, sph.center.x, sph.center.z, Math.hypot(box.max.x - box.min.x, box.max.z - box.min.z) / 2, ms, o));
      }
      return chunks;
    }
    for (const c of plan) {
      yield 'kit run';
      const nl = Math.max(...c.mods.map(([vi]) => a.variants[vi].lods.length)), size = [];
      for (let l = 0; l < nl; l++) {
        size[l] = {};
        for (const [vi] of c.mods) {
          const raws = a.variants[vi].lods[Math.min(l, a.variants[vi].lods.length - 1)];
          for (const part in raws) { const z = size[l][part] || (size[l][part] = [0, 0]); z[0] += raws[part].pos.length / 3; z[1] += raws[part].idx.length; }
        }
      }
      const bufs = size.map(byPart => { const o2 = {}; for (const part in byPart) { const [nv, ni] = byPart[part]; o2[part] = { pos: new Float32Array(nv * 3), nrm: new Float32Array(nv * 3), uv: new Float32Array(nv * 2), kuv: new Float32Array(nv * 2), idx: nv > 65535 ? new Uint32Array(ni) : new Uint16Array(ni), v: 0, i: 0 }; } return o2; });
      const box = [1e9, -1e9, 1e9, -1e9];
      for (const [vi, s0] of c.mods) {
        const va = a.variants[vi], xs = Math.min(0, va.x0);
        for (let l = 0; l < nl; l++) {
          const raws = va.lods[Math.min(l, va.lods.length - 1)];
          for (const part in raws) {
            const r = raws[part], b = bufs[l][part], base = b.v;
            for (let v = 0, w = base * 3; v < r.pos.length; v += 3, w += 3) {
              at(s0 + (r.pos[v] - xs) * k, Q);
              const z = r.pos[v + 2], wx = Q.x + Q.fx * z, wz = Q.z + Q.fz * z;
              b.pos[w] = wx; b.pos[w + 1] = Q.y + r.pos[v + 1]; b.pos[w + 2] = wz;
              const nx = r.nrm[v], nz = r.nrm[v + 2];
              b.nrm[w] = Q.tx * nx + Q.fx * nz; b.nrm[w + 1] = r.nrm[v + 1]; b.nrm[w + 2] = Q.tz * nx + Q.fz * nz;
              if (l === 0) { if (wx < box[0]) box[0] = wx; if (wx > box[1]) box[1] = wx; if (wz < box[2]) box[2] = wz; if (wz > box[3]) box[3] = wz; }
            }
            b.uv.set(r.uv, base * 2);
            if (r.kuv) { b.kuv.set(r.kuv, base * 2); b.two = 1; }
            for (let t = 0; t < r.idx.length; t++) b.idx[b.i + t] = r.idx[t] + base;
            b.v += r.pos.length / 3; b.i += r.idx.length;
          }
        }
      }
      const meshes = bufs.map((byPart, l) => {
        const ms = [];
        for (const part in byPart) {
          const b = byPart[part], mt = matOf(a, part, o);
          if (!mt || !b.i) continue;
          const g = new THREE.BufferGeometry();
          g.setAttribute('position', new THREE.BufferAttribute(b.pos, 3));
          g.setAttribute('normal', new THREE.BufferAttribute(b.nrm, 3));
          g.setAttribute('uv', new THREE.BufferAttribute(b.uv, 2));
          if (b.two) g.setAttribute('kitUv', new THREE.BufferAttribute(b.kuv, 2));
          g.setIndex(new THREE.BufferAttribute(b.idx, 1));
          g.computeBoundingSphere();
          const m = new THREE.Mesh(g, mt);
          m.castShadow = l === 0 && o.cast !== false && !(part === 'ad' && o.adCast === false); m.userData.cast1 = l === 1 && o.cast !== false && !(part === 'ad' && o.adCast === false); m.receiveShadow = true;
          K.stats.tris += b.i / 3;
          ms.push(m);
        }
        return ms;
      });
      chunks.push(chunkOf(root, (box[0] + box[1]) / 2, (box[2] + box[3]) / 2, Math.hypot(box[1] - box[0], box[3] - box[2]) / 2, meshes, o));
    }
    return chunks;
  };
  // Many short lines of one asset at once (a layout 12 circuit's barrier is some 300 pieces): runs: a list of pts as
  // runG takes them. Every module goes to the square of the map it lies in (o.cell, 170 m) whatever line it belongs to, so a
  // square costs one draw a part however many pieces cross it; bent on the GPU as runG's.
  K.runsG = function* (root, asset, runs, o = {}) {
    const a = K.assets[asset]; if (!a || !runs.length) return [];
    const len = a.len, cell = o.cell || 170, cells = new Map(), base = root.userData.kitBase || (root.userData.kitBase = new Map()), chunks = [];
    let rs = (o.seed || 1) * 9301 + 49297; const rnd = () => ((rs = (rs * 9301 + 49297) % 233280) / 233280);
    for (let pts of runs) {
      if (pts.length < 2) continue;
      { const p0 = pts[0], p1 = pts[1]; if (-(p1.z - p0.z) * p0.fx + (p1.x - p0.x) * p0.fz < 0) pts = pts.slice().reverse(); }
      // (square to its own line, not to the road it stands beside at an angle)
      const n = pts.length; pts = pts.map((p, i) => { const u = pts[Math.max(0, i - 1)], v = pts[Math.min(n - 1, i + 1)], dx = v.x - u.x, dz = v.z - u.z, l = Math.hypot(dx, dz); return l < 1e-3 ? p : { x: p.x, y: p.y, z: p.z, fx: -dz / l, fz: dx / l }; });
      const S = new Float64Array(n); for (let i = 1; i < n; i++) S[i] = S[i - 1] + Math.hypot(pts[i].x - pts[i - 1].x, pts[i].z - pts[i - 1].z);
      const total = S[n - 1], nm = Math.max(1, Math.round(total / len)), k = total / nm; if (total < len * 0.3) continue;
      let seg = 0; const at = s => { while (seg < n - 2 && S[seg + 1] < s) seg++; const p = pts[seg], q = pts[seg + 1], l = S[seg + 1] - S[seg], t = l > 1e-6 ? Math.min(1, Math.max(0, (s - S[seg]) / l)) : 0, fx = p.fx + (q.fx - p.fx) * t, fz = p.fz + (q.fz - p.fz) * t, m = Math.hypot(fx, fz) || 1; return [p.x + (q.x - p.x) * t, p.y + (q.y - p.y) * t, p.z + (q.z - p.z) * t, fx / m, fz / m]; };
      let A = at(0); for (let i = 0; i < nm; i++) { const B = at((i + 1) * k), key = Math.floor((A[0] + B[0]) / 2 / cell) + ',' + Math.floor((A[2] + B[2]) / 2 / cell), vi = Math.floor(rnd() * a.variants.length); let c = cells.get(key); if (!c) cells.set(key, c = new Map()); (c.get(vi) || c.set(vi, []).get(vi)).push(A, B); A = B; }
    }
    const own = (vi, l, part) => {
      const key = asset + '|' + vi + '|' + l + '|' + part;
      if (!base.has(key)) {
        const r = a.variants[vi].lods[l][part], g = new THREE.BufferGeometry();
        g.setAttribute('position', new THREE.BufferAttribute(r.pos, 3)); g.setAttribute('normal', new THREE.BufferAttribute(r.nrm, 3)); g.setAttribute('uv', new THREE.BufferAttribute(r.uv, 2)); if (r.kuv) g.setAttribute('kitUv', new THREE.BufferAttribute(r.kuv, 2));
        g.setIndex(new THREE.BufferAttribute(r.pos.length / 3 > 65535 ? r.idx : (r.i16 || (r.i16 = Uint16Array.from(r.idx))), 1)); base.set(key, g);
      }
      return base.get(key);
    };
    for (const c of cells.values()) {
      yield 'kit run';
      const nl = Math.max(...[...c.keys()].map(vi => a.variants[vi].lods.length)), box = new THREE.Box3(), meshes = []; for (let l = 0; l < nl; l++) meshes.push([]);
      for (const [vi, E] of c) {
        const va = a.variants[vi], n = E.length / 2, A = new Float32Array(n * 4), B = new Float32Array(n * 4), C = new Float32Array(n * 4);
        for (let j = 0; j < n; j++) { const p = E[2 * j], q = E[2 * j + 1]; A.set([p[0], p[1], p[2], 0], j * 4); B.set([q[0], q[1], q[2], len], j * 4); C.set([p[3], p[4], q[3], q[4]], j * 4); box.expandByPoint(new THREE.Vector3(p[0], p[1] - 0.5, p[2])); box.expandByPoint(new THREE.Vector3(q[0], q[1] + va.h + 0.5, q[2])); }
        const iA = new THREE.InstancedBufferAttribute(A, 4), iB = new THREE.InstancedBufferAttribute(B, 4), iC = new THREE.InstancedBufferAttribute(C, 4);
        for (let l = 0; l < nl; l++) { const lv = Math.min(l, va.lods.length - 1); for (const part in va.lods[lv]) {
          const mt = matOf(a, part, o, true); if (!mt) continue; const b = own(vi, lv, part), g = new THREE.InstancedBufferGeometry(); g.index = b.index;
          for (const nm of ['position', 'normal', 'uv', 'kitUv']) if (b.attributes[nm]) g.setAttribute(nm, b.attributes[nm]); g.setAttribute('iA', iA); g.setAttribute('iB', iB); g.setAttribute('iC', iC); g.instanceCount = n; meshes[l].push([g, mt, part]); K.stats.tris += n * b.index.count / 3;
        } }
      }
      box.expandByScalar(1.5); const sph = box.getBoundingSphere(new THREE.Sphere());
      chunks.push(chunkOf(root, sph.center.x, sph.center.z, Math.hypot(box.max.x - box.min.x, box.max.z - box.min.z) / 2, meshes.map((list, l) => list.map(([g, mt, part]) => {
        g.boundingBox = box.clone(); g.boundingSphere = sph.clone(); const m = new THREE.Mesh(g, mt), sh = o.cast !== false && !(part === 'ad' && o.adCast === false);
        m.castShadow = l === 0 && sh; m.userData.cast1 = l === 1 && sh; m.receiveShadow = true; if (m.castShadow) m.customDepthMaterial = bendDepth(); else if (m.userData.cast1) m.userData.dm = bendDepth(); return m;
      })), o));
    }
    return chunks;
  };
  K.run = (root, asset, pts, o) => { const it = K.runG(root, asset, pts, o); for (;;) { const r = it.next(); if (r.done) return r.value; } };

  // a barrier line of the track: samples i0..i1 (may run past N), lateral offset df(k) (signed, the
  // side's sign as js/render3d.js wallRun), the module's z = 0 face on that line, facing the road
  K.trackPts = (tr, i0, i1, df) => {
    const N = tr.N, pts = [], mod = (i, n) => ((i % n) + n) % n, Tracks = F1.Tracks;
    for (let i = i0; i <= i1; i++) {
      const k = mod(i, N), d = df(k), sg = d >= 0 ? 1 : -1;
      pts.push({ x: tr.x[k] + tr.nx[k] * d, y: Tracks.surfZ(tr, k, d), z: tr.y[k] + tr.ny[k] * d, fx: -tr.nx[k] * sg, fz: -tr.ny[k] * sg });
    }
    return pts;
  };
  K.trackRunG = function* (root, asset, tr, i0, i1, df, o) { return yield* K.runG(root, asset, K.trackPts(tr, i0, i1, df), o); };

  // ---- small props of several assets merged: one mesh a material a LOD in each cell ----
  // list: [{ a (asset), x, y, z, h (as instances), s (uniform scale), v (variant), c (THREE.Color for the ad part) }]
  // o: { cell (m, 300), lod, far, cast, lods (how many LODs to build: 1 for props always seen at LOD0),
  //      ad: { asset: material } (an asset's print face; none: not drawn) }
  // Clutter is many assets of one atlas: merged, a cluster of them is a draw per atlas instead of a draw per asset.
  K.merge = (root, list, o) => inOneGo(K.mergeG(root, list, o));
  K.mergeG = function* (root, list, o = {}) {
    const cell = o.cell || 300, cells = new Map(), out = [];
    for (const it of list) {
      if (!K.assets[it.a]) continue;
      const key = Math.floor(it.x / cell) + ',' + Math.floor(it.z / cell);
      (cells.get(key) || cells.set(key, []).get(key)).push(it);
    }
    for (const its of cells.values()) {
      let cx = 0, cz = 0, nl = 1;
      for (const it of its) { cx += it.x; cz += it.z; }
      cx /= its.length; cz /= its.length;
      let r = 0;
      const vaOf = it => { const a = K.assets[it.a]; return a.variants[(it.v | 0) % a.variants.length]; };
      for (const it of its) { const va = vaOf(it); r = Math.max(r, Math.hypot(it.x - cx, it.z - cz) + Math.max(va.x1 - va.x0, 2)); nl = Math.max(nl, va.lods.length); }
      if (o.lods) nl = Math.min(nl, o.lods);
      const meshes = [];
      for (let l = 0; l < nl; l++) {
        const by = new Map(); // material -> [ [raw, item] ]
        for (const it of its) {
          const a = K.assets[it.a], va = vaOf(it), raws = va.lods[Math.min(l, va.lods.length - 1)];
          for (const part in raws) {
            const mt = part === 'ad' ? (o.ad && o.ad[it.a]) || null : K.material(atlasOf(a, part));
            if (!mt) continue;
            (by.get(mt) || by.set(mt, []).get(mt)).push([raws[part], it]);
          }
        }
        const ms = [];
        for (const [mt, parts] of by) {
          yield 'merged props';
          let nv = 0, ni = 0, two = false, colr = false;
          for (const [rw, it] of parts) { nv += rw.pos.length / 3; ni += rw.idx.length; if (rw.kuv) two = true; if (it.c) colr = true; }
          const pos = new Float32Array(nv * 3), nrm = new Float32Array(nv * 3), uv = new Float32Array(nv * 2), kuv = two ? new Float32Array(nv * 2) : null;
          const cl = colr ? new Float32Array(nv * 3) : null, idx = nv > 65535 ? new Uint32Array(ni) : new Uint16Array(ni);
          let v0 = 0, i0 = 0;
          for (const [rw, it] of parts) {
            const c = Math.cos(it.h || 0), s = Math.sin(it.h || 0), sc = Array.isArray(it.s) ? it.s : null, k = sc ? 1 : it.s == null ? 1 : it.s, kx = sc ? sc[0] : k, ky = sc ? sc[1] : k, kz = sc ? sc[2] : k, n = rw.pos.length / 3;
            for (let q = 0; q < n; q++) {
              const px = rw.pos[q * 3] * kx, py = rw.pos[q * 3 + 1] * ky, pz = rw.pos[q * 3 + 2] * kz, w = (v0 + q) * 3;
              pos[w] = it.x + c * px + s * pz; pos[w + 1] = it.y + py; pos[w + 2] = it.z - s * px + c * pz;
              const nx = rw.nrm[q * 3], nz = rw.nrm[q * 3 + 2];
              nrm[w] = c * nx + s * nz; nrm[w + 1] = rw.nrm[q * 3 + 1]; nrm[w + 2] = -s * nx + c * nz;
              if (cl) { const cc = it.c || { r: 1, g: 1, b: 1 }; cl[w] = cc.r; cl[w + 1] = cc.g; cl[w + 2] = cc.b; }
            }
            uv.set(rw.uv, v0 * 2);
            if (kuv && rw.kuv) kuv.set(rw.kuv, v0 * 2);
            for (let t = 0; t < rw.idx.length; t++) idx[i0 + t] = rw.idx[t] + v0;
            v0 += n; i0 += rw.idx.length;
          }
          const g = new THREE.BufferGeometry();
          g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.BufferAttribute(nrm, 3)); g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
          if (kuv) g.setAttribute('kitUv', new THREE.BufferAttribute(kuv, 2));
          if (cl) g.setAttribute('color', new THREE.BufferAttribute(cl, 3));
          g.setIndex(new THREE.BufferAttribute(idx, 1));
          g.computeBoundingSphere();
          const m = new THREE.Mesh(g, mt);
          m.castShadow = l === 0 && o.cast !== false; m.userData.cast1 = l === 1 && o.cast !== false; m.receiveShadow = true;
          K.stats.tris += ni / 3;
          ms.push(m);
        }
        meshes.push(ms);
      }
      out.push(chunkOf(root, cx, cz, r, meshes, o));
    }
    return out;
  };

  K.parse = buf => variantOf(parseGlb(buf)); // (one glb's variant: for the test tools and the studio)
  F1.Kit = K;
})(typeof window !== 'undefined' ? window : globalThis);
