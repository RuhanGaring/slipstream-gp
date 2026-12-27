// The 2026 cars: loading and decoding the car files written by tools/car_prep26.mjs. Each file
// holds a JSON header (materials, texture names, the layout of every mesh) and one binary block
// of vertex data: positions and UVs as 16-bit steps over their own range, normals as two 16-bit steps.
// They ship twice (tools/car_pack.py). Over http(s) as bytes: js/assets/cars/ID.carz (gzip, which
// the browser unpacks off the page) and the textures as js/assets/cars/tex/*.webp, fetched through
// the offline cache (js/offline.js), all at once. And as script files, base64 (js/assets/cars/ID.js,
// the textures in tex.js), for the game opened straight from its folder (file://), where fetch is
// not allowed, and for a browser that cannot unpack gzip: a third larger, and decoded on the page.
(function (G) {
  'use strict';
  const F1 = G.F1 = G.F1 || {}, THREE = G.THREE;
  const cars = new Map();   // id -> decoded car
  const texCache = new Map(); // file -> Promise<THREE.Texture> (textures are shared between cars)
  // phones and small GPUs get every texture at half size: a full grid of cars at full size is
  // several hundred megabytes of texture memory
  const small = (navigator.deviceMemory && navigator.deviceMemory <= 4) || /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent);

  // the version index.html stamped on this script, so the car files update with it
  const ver = (() => { const t = document.querySelector('script[src*="carmodels.js"]'); const m = t && t.src.match(/\?v=\w+/); return m ? m[0] : ''; })();
  const scripts = new Map();
  function script(src) {
    if (scripts.has(src)) return scripts.get(src);
    const p = new Promise((res, rej) => {
      const el = document.createElement('script');
      el.src = src + ver; el.onload = () => res(); el.onerror = () => rej(new Error(src));
      document.head.appendChild(el);
    });
    scripts.set(src, p);
    return p;
  }
  function bytes(b64) {
    const raw = atob(b64), u = new Uint8Array(raw.length);
    for (let i = 0; i < raw.length; i++) u[i] = raw.charCodeAt(i);
    return u;
  }
  // the binary copies wherever they can be fetched and unpacked; the offline download keeps only
  // the copy this browser loads
  const BIN = /^https?:$/.test(location.protocol) && typeof DecompressionStream === 'function' && !!(F1.Offline && F1.Offline.get);
  if (F1.Offline && F1.Offline.unused) F1.Offline.unused(BIN ? p => /^js\/assets\/cars\/[^/]+\.js$/.test(p) : p => /^js\/assets\/cars\/(.+\.carz$|tex\/)/.test(p));
  async function unpack(blob) {
    const head = new Uint8Array(await blob.slice(0, 2).arrayBuffer());
    if (head[0] !== 0x1f || head[1] !== 0x8b) return blob.arrayBuffer(); // (a server that unpacked it already)
    return new Response(blob.stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
  }
  // a car file's bytes and a texture's: from the binary copy, else from the script one
  async function carBytes(id) {
    if (BIN) {
      try { return await unpack(await F1.Offline.get('js/assets/cars/' + id + '.carz')); } catch (e) { console.warn('car', id, 'from its script copy:', e); }
    }
    await script('js/assets/cars/' + id + '.js');
    const b = bytes(F1.CarFiles[id]).buffer;
    delete F1.CarFiles[id]; // the decoded bytes are all that is kept
    return b;
  }
  async function texBlob(file) {
    if (BIN) {
      try { return new Blob([await F1.Offline.get('js/assets/cars/tex/' + file)], { type: 'image/webp' }); } catch (e) { console.warn('car texture', file, 'from the script copy:', e); }
    }
    await script('js/assets/cars/tex.js');
    return new Blob([bytes(F1.CarTex[file])], { type: 'image/webp' });
  }

  function parse(buf) {
    const dv = new DataView(buf);
    if (dv.getUint32(0, true) !== 0x43504753) throw new Error('not a car file'); // 'SGPC'
    const n = dv.getUint32(4, true);
    const meta = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 8, n)));
    const off = 8 + n + ((4 - ((8 + n) % 4)) % 4);
    return { meta, bin: buf.slice(off) };
  }

  function texture(file, normal) {
    const key = file + (normal ? '|n' : '');
    if (texCache.has(key)) return texCache.get(key);
    const full = +(file.match(/_(\d+)\.webp$/) || [0, 0])[1];
    // colour maps of 256 px and up go to BC7 (js/bc7.js): a quarter of the video memory. A copy
    // made earlier in this browser is used straight away, without decoding the WebP at all.
    const bc7 = !normal && !small && full >= 256 && F1.BC7 && F1.BC7.supported();
    const dress = t => {
      t.flipY = false; // glTF texture space
      t.wrapS = t.wrapT = THREE.RepeatWrapping;
      t.colorSpace = normal ? THREE.NoColorSpace : THREE.SRGBColorSpace;
      t.anisotropy = small ? 4 : 8;
      return t;
    };
    const p = (bc7 ? F1.BC7.cached(file) : Promise.resolve(null)).then(c => c ? dress(F1.BC7.apply(new THREE.Texture(), c, file)) : texBlob(file).then(async b => {
      const opt = { imageOrientation: 'none', premultiplyAlpha: 'none', colorSpaceConversion: 'none' };
      let img;
      try {
        img = await createImageBitmap(b, small && full > 512 ? Object.assign({ resizeWidth: full / 2, resizeHeight: full / 2, resizeQuality: 'high' }, opt) : opt);
      } catch (e) {
        // older browsers: no options, or no WebP in createImageBitmap
        img = await new Promise((res, rej) => { const im = new Image(); im.onload = () => res(im); im.onerror = rej; im.src = URL.createObjectURL(b); });
      }
      const t = dress(new THREE.Texture(img));
      t.needsUpdate = true;
      // (once on the GPU the decoded copy is only memory: nearly a gigabyte over nine cars)
      if (img.close) t.onUpdate = () => { if (t.image && t.image.close) t.image.close(); };
      // first time in this browser: encoded in the background, then swapped in place
      if (bc7) F1.BC7.upgrade(t, file, b, true);
      return t;
    }));
    texCache.set(key, p);
    return p;
  }

  // the normals as tools/car_normals.mjs octahedral() packs them, folded back to x, y and z
  function unfoldNormals(packed) {
    const n = packed.length / 2, out = new Int16Array(n * 3);
    for (let i = 0; i < n; i++) {
      let x = packed[i * 2] / 32767, y = packed[i * 2 + 1] / 32767;
      const z = 1 - Math.abs(x) - Math.abs(y), under = Math.max(-z, 0);
      x += x < 0 ? under : -under;
      y += y < 0 ? under : -under;
      const full = 32767 / Math.hypot(x, y, z);
      out[i * 3] = Math.round(x * full);
      out[i * 3 + 1] = Math.round(y * full);
      out[i * 3 + 2] = Math.round(z * full);
    }
    return out;
  }

  // vertex data views into the binary block
  function decode(bin, g) {
    const geo = new THREE.BufferGeometry();
    const deq = (q, k) => {
      const [o, n, lo, sc] = q, u = new Uint16Array(bin, o, n), f = new Float32Array(n);
      for (let i = 0; i < n; i++) f[i] = lo[i % k] + u[i] * sc[i % k];
      return f;
    };
    geo.setAttribute('position', new THREE.BufferAttribute(deq(g.pos, 3), 3));
    geo.setAttribute('normal', new THREE.BufferAttribute(unfoldNormals(new Int16Array(bin, g.nor[0], g.nor[1])), 3, true));
    if (g.uv) geo.setAttribute('uv', new THREE.BufferAttribute(deq(g.uv, 2), 2));
    if (g.col) {
      // far-level colours, stored in sRGB bytes
      const c = new Uint8Array(bin, g.col[0], g.col[1]), f = new Float32Array(c.length);
      for (let i = 0; i < c.length; i++) { const s = c[i] / 255; f[i] = s <= 0.04045 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4); }
      geo.setAttribute('color', new THREE.BufferAttribute(f, 3));
    }
    geo.setIndex(new THREE.BufferAttribute(g.idx[0] === 'u32' ? new Uint32Array(bin, g.idx[1], g.idx[2]) : new Uint16Array(bin, g.idx[1], g.idx[2]), 1));
    geo.computeBoundingSphere();
    return geo;
  }

  async function load(id) {
    if (cars.has(id)) return cars.get(id);
    const { meta, bin } = parse(await carBytes(id));
    const normal = new Set(meta.mats.filter(m => m.nmap >= 0).map(m => m.nmap));
    const tex = await Promise.all(meta.tex.map((f, i) => texture(f, normal.has(i))));
    const geos = new WeakMap();
    const car = {
      id, meta, tex,
      geo: g => { let x = geos.get(g); if (!x) geos.set(g, x = decode(bin, g)); return x; },
    };
    cars.set(id, car);
    return car;
  }

  // every car of the grid, all at once: the fetches overlap, and the unpacking and the textures'
  // decoding run off the page
  async function loadAll(ids, onProgress) {
    let n = 0;
    await Promise.all(ids.map(id => load(id).catch(e => { console.warn('car', id, e); }).then(() => { if (onProgress) onProgress(++n, ids.length); })));
    // every texture is decoded now: the base64 copies (if any) can go
    await Promise.all(texCache.values()).catch(() => {});
    delete F1.CarTex;
  }

  F1.CarModels = { load, loadAll, has: id => cars.has(id), get: id => cars.get(id), small, texBlob };
})(typeof window !== 'undefined' ? window : globalThis);
