// Procedural textures for the 3D renderer: drawn once on canvases, no image files.
(function (G) {
  'use strict';
  const F1 = G.F1;
  const U = F1.U;

  function cv(w, h) { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; }
  const { speckle } = F1.R3Painters;
  // (a picture of js/r3-painters.js, drawn beside the page)
  const painted = (name, srgb = true) => tex(F1.R3Painters.canvas(name), srgb);
  function tex(c, srgb = true, rep = true) {
    const t = new THREE.CanvasTexture(c);
    if (srgb) t.colorSpace = THREE.SRGBColorSpace;
    if (rep) { t.wrapS = t.wrapT = THREE.RepeatWrapping; }
    t.anisotropy = 8;
    return t;
  }

  const cache = {};
  function get(key, fn) { return cache[key] || (cache[key] = fn()); }

  const T = {};
  T.asphalt = () => get('asphalt', () => {
    const c = cv(512, 512), g = c.getContext('2d'), r = U.rng(3);
    g.fillStyle = '#3d4045'; g.fillRect(0, 0, 512, 512);
    speckle(g, 512, 512, 26000, ['#36393e', '#45484d', '#2f3236', '#4c4f55', '#3a3d41'], 1, 2.4, r);
    speckle(g, 512, 512, 900, ['#5c5f64', '#26282b'], 1, 3, r);
    // faint patching
    g.globalAlpha = 0.06;
    for (let k = 0; k < 14; k++) { g.fillStyle = r() < 0.5 ? '#000' : '#fff'; g.fillRect(r() * 512, r() * 512, 60 + r() * 160, 40 + r() * 120); }
    g.globalAlpha = 1;
    return tex(c);
  });
  T.grass = (a = '#4c7a33', b = '#557f3c') => get('grass' + a, () => {
    const c = cv(512, 512), g = c.getContext('2d'), r = U.rng(5);
    for (let i = 0; i < 8; i++) { g.fillStyle = i % 2 ? a : b; g.fillRect(0, i * 64, 512, 64); }
    speckle(g, 512, 512, 30000, ['rgba(40,70,25,.35)', 'rgba(110,150,70,.25)', 'rgba(60,95,35,.4)'], 1, 2.5, r);
    return tex(c);
  });
  T.gravel = () => get('gravel', () => {
    const c = cv(512, 512), g = c.getContext('2d'), r = U.rng(7);
    g.fillStyle = '#c9b38a'; g.fillRect(0, 0, 512, 512);
    speckle(g, 512, 512, 40000, ['#b7a07a', '#dbc8a3', '#a88f6a', '#e6d6b6', '#9a8463'], 1, 3, r);
    return tex(c);
  });
  // worn verge: sandy soil showing through thinned turf, solid at the track edge (v = 0) and
  // breaking up into tufts and bare spots toward the grass (v = 1); tiles along the edge (u)
  T.wear = () => get('wear', () => {
    const w = 2048, h = 64, c = cv(w, h), g = c.getContext('2d'), r = U.rng(29);
    const img = g.createImageData(w, h), d = img.data;
    // value noise wrapped in u, a few octaves
    const grid = (gx, gy) => { const a = new Float32Array(gx * gy); for (let k = 0; k < a.length; k++) a[k] = r(); return (x, y) => {
      const fx = x * gx, fy = y * (gy - 1), i0 = Math.floor(fx), j0 = Math.min(gy - 2, Math.floor(fy)), tx = fx - i0, ty = fy - j0, i1 = (i0 + 1) % gx;
      const sx = tx * tx * (3 - 2 * tx), sy = ty * ty * (3 - 2 * ty), A = a[j0 * gx + i0 % gx], B = a[j0 * gx + i1], C = a[(j0 + 1) * gx + i0 % gx], D = a[(j0 + 1) * gx + i1];
      return (A * (1 - sx) + B * sx) * (1 - sy) + (C * (1 - sx) + D * sx) * sy; }; };
    const o = [grid(40, 4), grid(120, 6), grid(400, 14)], og = grid(4, 2);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const u = x / w, v = y / (h - 1);
      const n = o[0](u, v) * 0.5 + o[1](u, v) * 0.3 + o[2](u, v) * 0.2;
      const run = Math.max(0, Math.min(1, (og(u, 0.3) - 0.38) * 4)); // stretches of clean edge between worn ones
      const a = Math.max(0, Math.min(1, (n - v * 0.85) * 3.2 + 0.25 - v * 0.4)) * run;
      const k = (y * w + x) * 4, t = 0.85 + o[2](u, v) * 0.3;
      d[k] = 206 * t; d[k + 1] = 186 * t; d[k + 2] = 146 * t; d[k + 3] = a * 255;
    }
    g.putImageData(img, 0, 0);
    const t = tex(c); t.wrapT = THREE.ClampToEdgeWrapping; return t;
  });
  T.runoff = col => get('runoff' + col, () => {
    const c = cv(256, 256), g = c.getContext('2d'), r = U.rng(9);
    g.fillStyle = col; g.fillRect(0, 0, 256, 256);
    speckle(g, 256, 256, 9000, ['rgba(0,0,0,.08)', 'rgba(255,255,255,.06)'], 1, 2, r);
    return tex(c);
  });
  T.ground = (col, specks) => get('ground' + col, () => {
    const c = cv(512, 512), g = c.getContext('2d'), r = U.rng(11);
    g.fillStyle = col; g.fillRect(0, 0, 512, 512);
    speckle(g, 512, 512, 30000, specks, 1, 3.2, r);
    return tex(c);
  });
  T.concrete = () => get('concrete', () => {
    const c = cv(256, 128), g = c.getContext('2d'), r = U.rng(13);
    g.fillStyle = '#c8cacd'; g.fillRect(0, 0, 256, 128);
    speckle(g, 256, 128, 3000, ['#b9bbbe', '#d6d8db'], 1, 2, r);
    g.fillStyle = 'rgba(0,0,0,.25)'; g.fillRect(0, 0, 2, 128); g.fillRect(128, 0, 2, 128); // block seams
    g.fillStyle = 'rgba(0,0,0,.18)'; g.fillRect(0, 118, 256, 10);
    return tex(c);
  });
  T.armco = () => get('armco', () => {
    const c = cv(128, 64), g = c.getContext('2d');
    const gr = g.createLinearGradient(0, 0, 0, 64);
    gr.addColorStop(0, '#d5d9dd'); gr.addColorStop(0.3, '#9ea4aa'); gr.addColorStop(0.5, '#e4e7ea'); gr.addColorStop(0.75, '#8c9298'); gr.addColorStop(1, '#c9cdd1');
    g.fillStyle = gr; g.fillRect(0, 0, 128, 64);
    g.fillStyle = '#5b6066'; g.fillRect(60, 0, 8, 64);
    return tex(c);
  });
  T.tyres = () => get('tyres', () => {
    const c = cv(256, 128), g = c.getContext('2d');
    g.fillStyle = '#16171a'; g.fillRect(0, 0, 256, 128);
    for (let x = 0; x < 256; x += 32) for (let y = 0; y < 128; y += 32) {
      g.fillStyle = '#0c0d0f'; g.beginPath(); g.arc(x + 16, y + 16, 14, 0, 6.283); g.fill();
      g.fillStyle = '#2a2c30'; g.beginPath(); g.arc(x + 16, y + 16, 6, 0, 6.283); g.fill();
    }
    // conveyor belt facing in sponsor colours
    g.fillStyle = '#d42a2a'; g.fillRect(0, 44, 256, 18);
    g.fillStyle = '#f2f2f2'; for (let x = 0; x < 256; x += 64) g.fillRect(x, 44, 32, 18);
    return tex(c);
  });
  T.fence = () => get('fence', () => {
    const c = cv(128, 128), g = c.getContext('2d');
    g.clearRect(0, 0, 128, 128);
    g.strokeStyle = 'rgba(70,74,78,0.9)'; g.lineWidth = 2;
    for (let k = -128; k < 256; k += 16) { g.beginPath(); g.moveTo(k, 0); g.lineTo(k + 128, 128); g.stroke(); g.beginPath(); g.moveTo(k + 128, 0); g.lineTo(k, 128); g.stroke(); }
    g.fillStyle = 'rgba(60,64,68,1)'; g.fillRect(0, 0, 128, 4); g.fillRect(0, 0, 4, 128);
    const t = tex(c); return t;
  });
  // (v: the seats' colour, as stands differ: 0 grey, 1 blue, 2 red, 3 green; each its own crowd)
  T.crowd = v => get('crowd' + (v || ''), () => painted('crowd' + (v || 0)));
  T.windows = () => get('windows', () => {
    const c = cv(256, 256), g = c.getContext('2d'), r = U.rng(19);
    g.fillStyle = '#d8d1c4'; g.fillRect(0, 0, 256, 256);
    for (let y = 8; y < 256; y += 32) for (let x = 8; x < 256; x += 32) {
      g.fillStyle = r() < 0.15 ? '#c9a46a' : '#3d4d5c'; g.fillRect(x, y, 18, 20);
      g.fillStyle = 'rgba(255,255,255,.15)'; g.fillRect(x, y, 18, 4);
    }
    return tex(c);
  });
  T.checker = () => get('checker', () => {
    const c = cv(128, 32), g = c.getContext('2d');
    for (let x = 0; x < 16; x++) for (let y = 0; y < 4; y++) { g.fillStyle = (x + y) % 2 ? '#111' : '#f4f4f4'; g.fillRect(x * 8, y * 8, 8, 8); }
    const t = tex(c); t.magFilter = THREE.NearestFilter; return t;
  });
  T.board = n => get('board' + n, () => {
    const c = cv(64, 96), g = c.getContext('2d');
    g.fillStyle = '#f6f6f6'; g.fillRect(0, 0, 64, 96);
    g.fillStyle = '#111';
    for (let k = 0; k < n; k++) g.fillRect(10 + k * 16, 12, 9, 72);
    return tex(c, true, false);
  });
  T.soft = () => get('soft', () => {
    const c = cv(64, 64), g = c.getContext('2d');
    const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.45, 'rgba(255,255,255,.55)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
    return tex(c, false, false);
  });
  // Shadow masks for alphaMap, which reads the green channel: an opaque greyscale ramp, black
  // at the edge (a canvas with transparency stores white there and the shadow would fill
  // the whole quad). contact: dense over its inner third, then a long falloff; softA: a
  // gentle falloff from the centre.
  const mask = (key, fn) => get(key, () => {
    const n = 128, c = cv(n, n), g = c.getContext('2d'), img = g.createImageData(n, n), d = img.data;
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
      const r = Math.min(1, Math.hypot((x + 0.5) / n * 2 - 1, (y + 0.5) / n * 2 - 1)), v = Math.round(fn(r) * 255);
      const i = (y * n + x) * 4; d[i] = d[i + 1] = d[i + 2] = v; d[i + 3] = 255;
    }
    g.putImageData(img, 0, 0);
    return tex(c, false, false);
  });
  const smooth = t => t * t * (3 - 2 * t);
  T.softA = () => mask('softMask', r => Math.pow(1 - smooth(r), 1.1));
  T.number = (num, col, edge) => { // edge: the colour of an outline round the digits
    const c = cv(256, 128), g = c.getContext('2d');
    g.scale(2, 2);
    g.font = 'italic 900 52px Titillium Web, Segoe UI, sans-serif';
    g.textAlign = 'center'; g.textBaseline = 'middle';
    if (edge) {
      g.strokeStyle = edge;
      g.lineWidth = 4;
      g.lineJoin = 'round';
      g.strokeText(String(num), 64, 34);
    }
    g.fillStyle = col; g.fillText(String(num), 64, 34);
    return tex(c, true, false);
  };
  // distant ridge line for the horizon band
  T.ridge = (cols, seed, jag, canopy) => get('ridge' + seed + (canopy ? 'c' : ''), () => {
    const c = cv(2048, 256), g = c.getContext('2d'), r = U.rng(seed);
    g.clearRect(0, 0, 2048, 256);
    // layered silhouettes from summed sine octaves (seamless around the ring),
    // each layer nearer, darker and lower than the one behind it
    cols.forEach((col, layer) => {
      const oct = [];
      for (let k = 0; k < 5; k++) oct.push([2 + Math.floor(r() * (3 << k)), r() * 6.283, 1 / (1 + k * k * 1.6)]);
      const top = 40 + layer * 34, amp = Math.min(1, jag / 14) * (70 - layer * 12);
      // each layer on its own canvas, so its texture stays inside its own outline
      const lc = cv(2048, 256), lg = lc.getContext('2d');
      const gr = lg.createLinearGradient(0, top, 0, 256);
      gr.addColorStop(0, col); gr.addColorStop(1, cols[0]);
      lg.fillStyle = gr;
      lg.beginPath(); lg.moveTo(0, 256);
      for (let x = 0; x <= 2048; x += canopy ? 2 : 4) {
        let v = 0;
        for (const [f, ph, a] of oct) v += Math.sin(x / 2048 * 6.283 * f + ph) * a;
        // forested hills: the skyline is a row of crowns a few metres high, not a smooth curve
        const crowns = canopy ? Math.abs(Math.sin(x * 0.9 + layer * 1.7)) * (2.4 - layer * 0.5) + r() * 1.2 : 0;
        lg.lineTo(x, U.clamp(top + 40 - v * amp * 0.45 - crowns, 8, 250));
      }
      lg.lineTo(2048, 256); lg.closePath(); lg.fill();
      if (canopy) {
        // canopy texture: crowns lit on top and shaded below, denser and finer on far layers,
        // plus the odd lighter field or clearing on the slopes
        lg.globalCompositeOperation = 'source-atop';
        const n = 9000 + layer * 3000, rad = 1.1 + layer * 0.55;
        for (let k = 0; k < n; k++) {
          const x = r() * 2048, y = top - 20 + r() * (256 - top + 20), q = r();
          lg.fillStyle = q < 0.5 ? 'rgba(10,22,12,' + (0.05 + layer * 0.025) + ')' : 'rgba(225,235,200,' + (0.025 + layer * 0.012) + ')';
          lg.beginPath(); lg.ellipse(x, y, rad * (0.8 + r()), rad * (0.6 + r() * 0.6), 0, 0, 6.283); lg.fill();
        }
        for (let k = 0; k < 10 + layer * 4; k++) {
          const x = r() * 2048, y = top + 40 + r() * 120, w = 20 + r() * 70, h = 4 + r() * 10;
          lg.fillStyle = 'rgba(190,200,140,' + (0.05 + r() * 0.06) + ')';
          lg.beginPath(); lg.ellipse(x, y, w, h, (r() - 0.5) * 0.3, 0, 6.283); lg.fill();
        }
        lg.globalCompositeOperation = 'source-over';
      }
      g.drawImage(lc, 0, 0);
    });
    const t = tex(c); t.wrapT = THREE.ClampToEdgeWrapping; return t;
  });
  T.lot = () => get('lot', () => {
    const c = cv(256, 256), g = c.getContext('2d');
    g.fillStyle = '#6a6a67'; g.fillRect(0, 0, 256, 256);
    g.strokeStyle = 'rgba(255,255,255,.55)'; g.lineWidth = 2;
    for (let x = 0; x < 256; x += 22) { g.beginPath(); g.moveTo(x, 8); g.lineTo(x, 70); g.stroke(); g.beginPath(); g.moveTo(x, 186); g.lineTo(x, 248); g.stroke(); }
    return tex(c);
  });

  // 2x2 twill carbon weave: each tow is a lens of fibres, lit across its width.
  // Returns { map, normal } built from the same height field.
  T.carbon = () => get('carbon', () => ({ map: painted('carbon'), normal: painted('carbonRelief', false) }));

  // Tyre sidewall: moulded lettering around the rim, in grey rubber (planar UV on a ring)
  T.sidewall = () => get('sidewall', () => {
    const n = 512, c = cv(n, n), g = c.getContext('2d');
    g.fillStyle = '#141416'; g.fillRect(0, 0, n, n);
    g.strokeStyle = 'rgba(70,72,76,0.9)'; g.lineWidth = 2;
    for (const r of [0.74, 0.97]) { g.beginPath(); g.arc(n / 2, n / 2, r * n / 2, 0, 6.283); g.stroke(); }
    g.font = '900 25px Titillium Web, Segoe UI, sans-serif'; g.fillStyle = '#b9babd'; g.textAlign = 'center'; g.textBaseline = 'middle';
    const word = (txt, a0, r) => {
      const step = 0.072;
      [...txt].forEach((ch, k) => {
        const a = a0 + (k - (txt.length - 1) / 2) * step;
        g.save(); g.translate(n / 2 + Math.cos(a) * r, n / 2 + Math.sin(a) * r); g.rotate(a + Math.PI / 2); g.fillText(ch, 0, 0); g.restore();
      });
    };
    word('SLIPSTREAM', -Math.PI / 2, n * 0.448); word('SLIPSTREAM', Math.PI / 2, n * 0.448);
    return tex(c, true, false);
  });

  // Armco W-beam profile as a normal map: two ridges across the rail height
  T.corrugation = () => get('corrugation', () => {
    const c = cv(8, 128), g = c.getContext('2d'), img = g.createImageData(8, 128), d = img.data;
    for (let y = 0; y < 128; y++) {
      const s = Math.cos(y / 128 * Math.PI * 4) * 0.85;
      const l = Math.hypot(s, 1);
      for (let x = 0; x < 8; x++) { const i = (y * 8 + x) * 4; d[i] = 128; d[i + 1] = (s / l * 0.5 + 0.5) * 255; d[i + 2] = (1 / l * 0.5 + 0.5) * 255; d[i + 3] = 255; }
    }
    g.putImageData(img, 0, 0);
    return tex(c, false);
  });

  // Tileable low-frequency noise (R and G are independent fields) used to break up
  // texture repetition over large areas.
  T.macro = () => get('macro', () => painted('macro', false));

  // ---- photo textures (CC0, embedded as data URIs by tools/assets_prep.py) ----
  // Each call returns its own texture with its own repeat; all share one image, and one copy of
  // it on the GPU (one three.js Source: three.js keeps one GL texture per source and settings).
  //
  // GPU-compressed copies (KTX2, tools/ktx_prep.py) are used where the page is served over http
  // and the browser can run the Basis transcoder: a texture takes a quarter to a sixth of the
  // memory, and the decoding runs in worker threads instead of the main one. Otherwise (file://,
  // no WebAssembly, a failure) the JPEG bundles js/assets/photos_*.js are loaded instead.
  // T.ready(renderer) settles which, before any circuit is built.
  const imgs = {}, photoCache = {}, ktxOf = {};
  let ktx = null;
  T.has = key => !!((F1.Assets && F1.Assets[key]) || (ktx && F1.AssetsK && F1.AssetsK[key]));
  const ver = (() => { const s = document.querySelector('script[src*="js/r3-textures.js"]'), m = s && /[?&]v=(\w+)/.exec(s.src); return m ? '?v=' + m[1] : ''; })();
  // (a bundle that does not arrive is asked for twice more: a circuit built without the photos
  // keeps its drawn stand-ins, flat boxes with a grid of squares for a town, for the whole session)
  const later = ms => new Promise(ok => setTimeout(ok, ms));
  const fallback = () => Promise.all((F1.AssetsKFallback || []).map(src => new Promise(ok => {
    const go = n => {
      const s = document.createElement('script'); s.src = src + ver + (n ? (ver ? '&' : '?') + 'again=' + n : '');
      s.onload = ok; s.onerror = () => { if (n < 2) later(400).then(() => go(n + 1)); else { console.warn('Slipstream: photo bundle missing', src); ok(); } };
      document.head.appendChild(s);
    };
    go(0);
  })));
  // one compressed file, asked for again (twice) if the request fails
  const loadK = (L, key, n = 0) => L.loadAsync(F1.AssetsK[key].f + ver).catch(e => { if (n >= 2) throw e; return later(300 * (n + 1)).then(() => loadK(L, key, n + 1)); });
  T.ready = renderer => {
    if (T.readyP) return T.readyP;
    const can = F1.AssetsK && /^https?:/.test(location.protocol) && typeof WebAssembly === 'object' && typeof Worker === 'function' && !G.__noKtx;
    T.readyP = (can ? import('./vendor/ktx2/KTX2Loader.js' + ver).then(m => {
      const L = new m.KTX2Loader().setTranscoderPath('js/vendor/ktx2/').setWorkerLimit(Math.max(1, Math.min(4, (navigator.hardwareConcurrency || 4) - 2)));
      L.detectSupport(renderer);
      // one tiny file through the whole path first: if anything in it fails, use the JPEGs
      const k0 = Object.keys(F1.AssetsK).sort((a, b) => F1.AssetsK[a].w - F1.AssetsK[b].w)[0];
      return loadK(L, k0).then(t => { ktxOf[k0] = Promise.resolve(t); ktx = L; });
    }) : Promise.reject(new Error('no KTX2 here'))).catch(e => {
      if (can) console.warn('Slipstream: compressed textures unavailable, using JPEG', e);
      ktx = null; return fallback();
    });
    return T.readyP;
  };
  T.compressed = () => !!ktx;
  // which copy of the photos this session runs on: 'ktx', 'jpeg', or 'none' (the drawn stand-ins)
  T.pack = () => (ktx ? 'ktx' : F1.Assets && F1.Assets.asphalt ? 'jpeg' : 'none');
  // a KTX2 file's levels, formats and filtering laid onto a texture made earlier (materials keep
  // the object they were given), so all the textures of one photo share the same mip arrays
  function takeKtx(t, ct) {
    t.isCompressedTexture = true;
    t.source = ct.source; t.mipmaps = ct.mipmaps;
    t.format = ct.format; t.type = ct.type; t.generateMipmaps = false; t.flipY = false;
    t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter;
    t.needsUpdate = true;
  }
  T.photo = (key, rep = 1, srgb = true) => {
    const ck = key + '|' + rep + '|' + srgb;
    if (photoCache[ck]) return photoCache[ck];
    const t = new THREE.Texture();
    if (srgb) t.colorSpace = THREE.SRGBColorSpace;
    t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8;
    if (Array.isArray(rep)) t.repeat.set(rep[0], rep[1]); else t.repeat.set(rep, rep);
    if (ktx && F1.AssetsK[key]) {
      (ktxOf[key] || (ktxOf[key] = loadK(ktx, key))).then(ct => takeKtx(t, ct), e => console.warn('Slipstream: texture', key, e));
      return (photoCache[ck] = t);
    }
    let im = imgs[key];
    if (!im) {
      im = imgs[key] = new Image();
      im.waiting = []; im.source = new THREE.Source(null);
      im.onload = () => { im.source.data = im; for (const w of im.waiting) w.needsUpdate = true; im.waiting = null; };
      im.src = F1.Assets[key];
    }
    t.source = im.source;
    if (im.waiting) im.waiting.push(t); else t.needsUpdate = true;
    return (photoCache[ck] = t);
  };
  // a KTX2 array texture (assets/ktx, "array": its layers), whole, less its `skip` largest levels: js/r3-city.js
  const arrOf = {};
  T.array = (key, skip = 0) => arrOf[key + skip] || (arrOf[key + skip] = loadK(ktx, key).then(t => {
    if (F1.AssetsK[key].srgb) t.colorSpace = THREE.SRGBColorSpace;
    if (skip) { t.mipmaps = t.mipmaps.slice(skip); t.image.width >>= skip; t.image.height >>= skip; }
    t.wrapS = t.wrapT = THREE.RepeatWrapping; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.anisotropy = 8; t.needsUpdate = true;
    return t;
  }));
  T.image = key => { if (!imgs[key]) T.photo(key); return imgs[key]; };

  // ---- a venue's sky photo and light probe ----
  // js/assets/sky_ID.js and hdr_ID.js, a megabyte or so each for ten venues: each venue's pair is
  // loaded just before a circuit there is built (T.venue), not all of them with the page; the
  // others follow once the menu is up (T.venuesLater), so a race never waits on more than its own.
  const VENUES = ['kestrel', 'varenna', 'lucerne', 'hakone', 'rimal', 'ileverte', 'sierra', 'bahia', 'nordwald', 'lonestar'];
  const venueP = {};
  const venueFile = (src, n = 0) => new Promise(ok => {
    const s = document.createElement('script'); s.src = src + ver + (n ? (ver ? '&' : '?') + 'again=' + n : '');
    s.onload = ok; s.onerror = () => { if (n < 2) later(400).then(() => venueFile(src, n + 1)).then(ok); else { console.warn('Slipstream: venue file missing', src); ok(); } };
    document.head.appendChild(s);
  });
  // (Kestrel's own photograph is a storm sky with no sun in it, over a circuit that a clear day lights at 60 000 lux: black
  // cloud above sunlit grass. Its sky and light come from Ile Verte's photograph, blue with broken cloud; the cloud of a
  // cloudy race is the weather's own deck, as on every circuit)
  const SKY_OF = { kestrel: 'ileverte' };
  T.skyOf = look => SKY_OF[look] || look;
  T.venue = look => {
    look = T.skyOf(look);
    if (!VENUES.includes(look)) return Promise.resolve();
    return venueP[look] || (venueP[look] = Promise.all(['sky_', 'hdr_'].filter(k => !(F1.Assets && F1.Assets[k + look])).map(k => venueFile('js/assets/' + k + look + '.js'))));
  };
  T.venuesLater = () => VENUES.reduce((p, v) => p.then(() => T.venue(v)), Promise.resolve());

  F1.R3T = T;
})(typeof window !== 'undefined' ? window : globalThis);
