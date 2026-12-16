// Grass: real blades on the verges and fields, drawn as a field of clumps that follows
// the camera. One instanced mesh holds a fixed grid of clumps; the vertex shader moves the
// grid with the camera (snapped to the cell size, so nothing swims), jitters and rotates
// each clump from a hash of its world position, sets it on the ground from a height map,
// and keeps it only where the circuit's grass map says grass grows. The grass map is drawn
// from the circuit itself (asphalt, run-off, barriers, pit lane, buildings, stands, car
// parks are cut out), so every venue, procedural ones included, gets grass where it should.
(function (G) {
  'use strict';
  const F1 = G.F1, THREE = G.THREE;
  const U = F1.U, Tracks = F1.Tracks, SURF = F1.SURF;

  const CELL = 0.42, RADIUS = 56;
  // Near field: modelled blades, as current AAA grass does it (Ghost of Tsushima's procedural
  // grass, Horizon): within NRADIUS of the camera every blade is geometry, a tapered strip in
  // four segments curving over under its own weight, NBLADES to a clump of NCELL. The cards
  // above take over beyond, where a blade is under a pixel wide.
  const NCELL = 0.2, NRADIUS = 13, NBLADES = 28, NSEG = 3;
  // Cost control: every clump checks first whether its root is on screen and is dropped before
  // any other work if not (the grids surround the camera, so most of them are behind or beside
  // it); blades thin out with distance, where a clump is a few pixels; past the inner ring
  // (INNER m) blades are single segments, two triangles instead of six. Under them all, a few
  // millimetre-thin shell layers (SHELLS of them, over SRADIUS m) give the sward its dense
  // carpet of short growth for very little.
  // Far ring: past MIDR the cards continue on a coarser grid (FCELL) with cards widened to
  // match (FSIZE), out to the draw distance, so the field keeps its texture to the horizon.
  const MIDR = 45, FCELL = 1.1, FSIZE = 2.2;
  const INNER = 5, SHELLS = 8, SHELL_H = 0.0032, SCELL = 0.5, SRADIUS = 5.5;
  // Settings (setQuality): density keeps a share of each clump's NBLADES blades; LOD is the
  // radius of modelled blades; draw distance the radius of the whole field. Both grids are
  // rebuilt to the radius asked for, so a shorter distance also costs less.

  // Blade card: shape and a gentle root-to-tip brightness ramp only; the colour comes from
  // the ground under each clump. Transparent texels keep a mid brightness instead of black,
  // so the mipmaps of distant clumps do not darken into dark fringes.
  let _blades = null;
  function bladeTexture() {
    if (_blades) return _blades;
    const S = 256, c = document.createElement('canvas'); c.width = S; c.height = S;
    const g = c.getContext('2d'), r = U.rng(41);
    for (let k = 0; k < 220; k++) {
      const x = 6 + r() * (S - 12), h = S * (0.25 + Math.pow(r(), 1.6) * 0.75), w = 1.6 + r() * 2.6, lean = (r() - 0.5) * 70;
      const v = 170 + r() * 50, lo = Math.round(v * 0.9), hi = Math.round(Math.min(255, v * 1.08));
      const grd = g.createLinearGradient(0, S, 0, S - h);
      grd.addColorStop(0, `rgb(${lo},${lo},${lo})`);
      grd.addColorStop(1, `rgb(${hi},${hi},${hi})`);
      g.fillStyle = grd;
      g.beginPath();
      g.moveTo(x - w, S);
      g.quadraticCurveTo(x - w * 0.5 + lean * 0.45, S - h * 0.55, x + lean, S - h);
      g.quadraticCurveTo(x + w * 0.5 + lean * 0.45, S - h * 0.55, x + w, S);
      g.closePath(); g.fill();
    }
    const src = g.getImageData(0, 0, S, S).data, data = new Uint8Array(S * S * 4);
    let sum = 0, n = 0;
    for (let i = 3; i < src.length; i += 4) if (src[i] > 100) { sum += src[i - 3]; n++; }
    const mean = Math.round(sum / n);
    for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
      const i = (y * S + x) * 4, o = ((S - 1 - y) * S + x) * 4; // rows bottom-up: v = 0 at the root
      const a = src[i + 3], l = a ? src[i] : mean;
      data[o] = data[o + 1] = data[o + 2] = l; data[o + 3] = a;
    }
    const t = new THREE.DataTexture(data, S, S, THREE.RGBAFormat);
    t.colorSpace = THREE.NoColorSpace; t.generateMipmaps = true;
    t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.anisotropy = 8;
    t.needsUpdate = true;
    t.userData.norm = 255 / mean; // scales the blades' mean brightness to exactly 1
    return (_blades = t);
  }

  // A clump of blades. Each is 5 to 8 mm wide at the root, narrowing to a point, 2.6 to 4.4 cm
  // tall (circuit turf is mown short), curving away from its facing by up to half its height. The
  // normals are rounded across the width (a blade has a midrib and curls slightly), so it
  // shades like a leaf rather than a flat card. bt is the height along the blade, 0 root to 1 tip.
  function bladeClumpGeometry(nseg = NSEG) {
    const r = U.rng(77), pos = [], nor = [], bt = [], bi = [], idx = [];
    for (let b = 0; b < NBLADES; b++) {
      const a = r() * Math.PI * 2, rr = Math.sqrt(r()) * NCELL * 0.55, ox = Math.cos(r() * 6.283) * rr, oz = Math.sin(r() * 6.283) * rr;
      const w = 0.005 + r() * 0.003, h = 0.026 + Math.pow(r(), 1.3) * 0.018, k = 0.08 + r() * 0.3;
      const sx = Math.cos(a), sz = Math.sin(a), lx = -sz, lz = sx; // across the blade, and the way it bends
      const base = pos.length / 3;
      for (let i = 0; i <= nseg; i++) {
        const t = i / nseg, wt = w * Math.max(0.04, 1 - Math.pow(t, 1.4));
        const cy = h * t * (1 - 0.3 * k * t), cl = h * k * t * t;
        const cx = ox + lx * cl, cz = oz + lz * cl;
        // tangent along the blade, and the face normal across it
        const ty = h * (1 - 0.6 * k * t), tl = 2 * h * k * t;
        let nx = -lx * ty, ny = tl, nz = -lz * ty; const nl = Math.hypot(nx, ny, nz) || 1; nx /= nl; ny /= nl; nz /= nl;
        for (const sd of [-1, 1]) {
          pos.push(cx + sx * wt * 0.5 * sd, cy, cz + sz * wt * 0.5 * sd);
          const rx = nx + sx * 0.45 * sd, ry = ny, rz = nz + sz * 0.45 * sd, rl = Math.hypot(rx, ry, rz);
          nor.push(rx / rl, ry / rl, rz / rl); bt.push(t); bi.push((b + 0.5) / NBLADES);
        }
        if (i < nseg) { const q = base + i * 2; idx.push(q, q + 1, q + 2, q + 1, q + 3, q + 2); }
      }
    }
    const n = Math.round(NRADIUS / NCELL) * 2 + 1, off = new Float32Array(n * n * 2);
    let q = 0;
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { off[q++] = i; off[q++] = j; }
    const g = new THREE.InstancedBufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
    g.setAttribute('bT', new THREE.Float32BufferAttribute(bt, 1));
    g.setAttribute('bI', new THREE.Float32BufferAttribute(bi, 1)); // the blade's place in the clump, for the density setting
    g.setIndex(idx);
    g.setAttribute('gOff', new THREE.InstancedBufferAttribute(off, 2));
    g.instanceCount = n * n;
    g.userData.half = (n - 1) / 2;
    return g;
  }

  // the shell patch: a grid of SCELL squares, SHELLS instances stacked SHELL_H apart
  function shellGeometry() {
    const n = Math.round(SRADIUS / SCELL) * 2 + 1, pos = [], idx = [];
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) pos.push(i * SCELL, 0, j * SCELL);
    for (let j = 0; j < n - 1; j++) for (let i = 0; i < n - 1; i++) { const a = j * n + i; idx.push(a, a + n, a + 1, a + 1, a + n, a + n + 1); }
    const lay = new Float32Array(SHELLS); for (let k = 0; k < SHELLS; k++) lay[k] = (k + 1) / SHELLS;
    const g = new THREE.InstancedBufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(new Array(pos.length).fill(0).map((_, k) => (k % 3 === 1 ? 1 : 0)), 3));
    g.setIndex(idx);
    g.setAttribute('sL', new THREE.InstancedBufferAttribute(lay, 1));
    g.instanceCount = SHELLS;
    g.userData.half = (n - 1) / 2;
    return g;
  }

  // three crossed cards, 0.6 m wide and 0.08 m tall (mown turf), rooted at y = 0
  function clumpGeometry() {
    const pos = [], uv = [], nor = [], idx = [];
    for (let k = 0; k < 3; k++) {
      const a = k * Math.PI / 3, ca = Math.cos(a) * 0.3, sa = Math.sin(a) * 0.3, b = pos.length / 3;
      [[-ca, 0, -sa, 0, 0], [ca, 0, sa, 1, 0], [ca, 0.08, sa, 1, 1], [-ca, 0.08, -sa, 0, 1]].forEach(v => {
        pos.push(v[0], v[1], v[2]); uv.push(v[3], v[4]); nor.push(0, 1, 0);
      });
      idx.push(b, b + 1, b + 2, b, b + 2, b + 3);
    }
    const n = Math.round(RADIUS / CELL) * 2 + 1, off = new Float32Array(n * n * 2);
    let q = 0;
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { off[q++] = i; off[q++] = j; }
    const g = new THREE.InstancedBufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
    g.setIndex(idx);
    g.setAttribute('gOff', new THREE.InstancedBufferAttribute(off, 2));
    g.instanceCount = n * n;
    g.userData.half = (n - 1) / 2;
    return g;
  }

  // where grass grows (red channel, 0..1 density), 1 m per pixel over the venue
  // Where turf is what the venue actually shows: the circuit's surfaces drawn once from straight
  // above at a metre a pixel, the turf ground white and everything laid over it (asphalt,
  // kerbs, gravel and tarmac run-off, paint, car parks, buildings, barriers) black, in that
  // order (no depth test, so a surface a few centimetres above or below the turf still counts).
  // Trees and boards are left out: grass grows under them. Returns one byte a pixel, rows +z.
  function surfaceMask(scn, ext, W, H, hg) {
    const R = scn.renderer, root = scn.root, ground = scn.ground;
    if (!R || !root || !ground) return null;
    const white = new THREE.MeshBasicMaterial({ color: 0xffffff, depthTest: false, depthWrite: false, side: THREE.DoubleSide });
    const black = new THREE.MeshBasicMaterial({ color: 0x000000, depthTest: false, depthWrite: false, side: THREE.DoubleSide });
    const saved = []; let tall = null, hT = null;
    root.traverse(o => {
      if (!o.isMesh) return;
      let p = o, cat = null; while (p && !cat) { cat = p.userData && p.userData.cat; p = p.parent; }
      const skip = cat === 'trees' || cat === 'boards' || o.isInstancedMesh || (o.geometry && o.geometry.isInstancedBufferGeometry);
      saved.push([o, o.material, o.renderOrder, o.visible, cat]);
      if (skip) { o.visible = false; return; }
      const isGround = o.material === ground, mk = o.material.userData && o.material.userData.maskK;
      // a decal over the lawn (the worn verge) thins the grass under it instead of clearing it
      if (mk != null) { o.material = new THREE.MeshBasicMaterial({ color: new THREE.Color(mk, mk, mk), depthTest: false, depthWrite: false, side: THREE.DoubleSide }); o.renderOrder = 0; return; }
      o.material = isGround ? white : black; o.renderOrder = isGround ? -1000 : 1000;
    });
    const sc = new THREE.Scene(), parent = root.parent;
    sc.add(root);
    const cam = new THREE.OrthographicCamera(ext.x0, ext.x0 + W, -ext.z0, -(ext.z0 + H), 1, 4000);
    cam.position.set(0, 2000, 0); cam.up.set(0, 0, -1); cam.lookAt(0, 0, 0); cam.updateMatrixWorld(); cam.updateProjectionMatrix();
    const rt = new THREE.WebGLRenderTarget(W, H), prev = R.getRenderTarget(), cc = new THREE.Color(), ca = R.getClearAlpha();
    R.getClearColor(cc);
    let out = null;
    try {
      R.setRenderTarget(rt); R.setClearColor(0x000000, 1); R.clear();
      const sm = R.shadowMap.autoUpdate; R.shadowMap.autoUpdate = false;
      R.render(sc, cam);
      R.shadowMap.autoUpdate = sm;
      const px = new Uint8Array(W * H * 4);
      R.readRenderTargetPixels(rt, 0, 0, W, H, px);
      // the target's rows run up the screen, which is -z: flip to rows of +z
      out = new Uint8Array(W * H);
      for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) out[(H - 1 - y) * W + x] = px[(y * W + x) * 4] > 127 ? 1 : 0;
      // Then whatever stands on the ground (stands, buildings, the pit complex, tents and cabins, posts,
      // fences, boards, instanced ones too), alone, and only where it is more than 0.8 m above the
      // ground's height grid (so the flat surfaces drop out and only standing things are left): the
      // footprints the turf meets, for the dirt and the uncut grass at their feet (grassMapG's green)
      if (hg) {
        hT = heightMap(hg);
        tall = new THREE.ShaderMaterial({ depthTest: false, depthWrite: false, side: THREE.DoubleSide,
          uniforms: { hT: { value: hT }, hB: { value: new THREE.Vector4(hg.x0 - hg.cell / 2, hg.z0 - hg.cell / 2, hg.nx * hg.cell, hg.nz * hg.cell) } },
          vertexShader: 'varying vec3 vW;\nvoid main() { vec4 p = vec4(position, 1.0);\n#ifdef USE_INSTANCING\n  p = instanceMatrix * p;\n#endif\n  vec4 w = modelMatrix * p; vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }',
          fragmentShader: 'uniform sampler2D hT; uniform vec4 hB; varying vec3 vW;\nvoid main() { if (vW.y < texture2D(hT, (vW.xz - hB.xy) / hB.zw).r + 0.8) discard; gl_FragColor = vec4(1.0); }' });
        // (hidden ones too: what is far from the camera is switched off while the circuit builds)
        for (const [o, , , , cat] of saved) {
          const on = cat !== 'trees' && cat !== 'grass' && o.material !== ground && !(o.geometry && o.geometry.isInstancedBufferGeometry) && !o.isSkinnedMesh;
          o.visible = on; if (on) { o.material = tall; o.renderOrder = 0; }
        }
        R.setClearColor(0x000000, 1); R.clear(); R.shadowMap.autoUpdate = false; R.render(sc, cam); R.shadowMap.autoUpdate = sm;
        R.readRenderTargetPixels(rt, 0, 0, W, H, px);
        const ob = new Uint8Array(W * H);
        for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) ob[(H - 1 - y) * W + x] = px[(y * W + x) * 4] > 127 ? 1 : 0;
        out.obj = ob;
      }
    } catch (e) { console.warn('grass surface mask failed', e); out = null; }
    R.setRenderTarget(prev); R.setClearColor(cc, ca); rt.dispose();
    sc.remove(root); if (parent) parent.add(root);
    for (const [o, mat, ro, vis] of saved) { o.material = mat; o.renderOrder = ro; o.visible = vis; }
    white.dispose(); black.dispose(); if (tall) tall.dispose(); if (hT) hT.dispose();
    return out;
  }

  function* grassMapG(tr, W2, ext, extra, scn, hg) {
    const W = Math.ceil(ext.w), H = Math.ceil(ext.h);
    const c = document.createElement('canvas'); c.width = W; c.height = H;
    const g = c.getContext('2d');
    g.fillStyle = '#fff'; g.fillRect(0, 0, W, H);
    const X = x => x - ext.x0, Z = z => z - ext.z0;
    g.lineCap = 'round'; g.lineJoin = 'round';
    // a band along the circuit from the centreline out to `out(k)` metres, on one side
    const band = (side, out, fill) => {
      const sg = side ? 1 : -1, N = tr.N;
      g.fillStyle = fill;
      for (let i = 0; i < N; i += 2) {
        const j = (i + 3) % N, a = out(i), b = out(j); // quads overlap: no anti-aliased seams
        g.beginPath();
        g.moveTo(X(tr.x[i]), Z(tr.y[i]));
        g.lineTo(X(tr.x[i] + tr.nx[i] * sg * a), Z(tr.y[i] + tr.ny[i] * sg * a));
        g.lineTo(X(tr.x[j] + tr.nx[j] * sg * b), Z(tr.y[j] + tr.ny[j] * sg * b));
        g.lineTo(X(tr.x[j]), Z(tr.y[j]));
        g.closePath(); g.fill();
      }
    };
    yield 'grass map';
    for (const side of [0, 1]) {
      // clear of the barrier's foot and trimmed back from the kerbs; which ground is turf (and
      // not gravel or tarmac run-off) comes from the rendered surfaces (surfaceMask)
      band(side, k => tr.barr[side][k] + 0.6, '#000');
      band(side, k => tr.barr[side][k] - 0.25, 'rgb(235,235,235)');
      band(side, k => tr.hwA[k] + tr.kerbW + 0.15, '#000');
    }
    yield 'grass map';
    // the whole road and its kerbs, painted solid over the seam where the two sides meet
    g.strokeStyle = '#000'; g.lineWidth = 2 * (tr.hwA.reduce((m, v) => Math.min(m, v), tr.hw) + tr.kerbW + 0.15);
    g.beginPath();
    for (let i = 0; i <= tr.N; i++) { const k = i % tr.N; if (i) g.lineTo(X(tr.x[k]), Z(tr.y[k])); else g.moveTo(X(tr.x[k]), Z(tr.y[k])); }
    g.stroke();
    yield 'grass map';
    // pit lane, garages and every built footprint
    const pit = tr.pit;
    g.strokeStyle = '#000'; g.lineWidth = pit.lane + 14;
    g.beginPath();
    let on = false;
    for (let i = 0; i < tr.N; i += 2) {
      if (isNaN(pit.off[i])) { on = false; continue; }
      const x = X(tr.x[i] + tr.nx[i] * pit.off[i]), z = Z(tr.y[i] + tr.ny[i] * pit.off[i]);
      if (!on) { g.moveTo(x, z); on = true; } else g.lineTo(x, z);
    }
    g.stroke();
    g.fillStyle = '#000';
    const rect = (x, z, w, d, h) => {
      g.save(); g.translate(X(x), Z(z)); g.rotate(h || 0); g.fillRect(-w / 2, -d / 2, w, d); g.restore();
    };
    for (const it of W2.decor) {
      if (it.type === 'stand') rect(it.x, it.y, (it.w || 28) + 6, 26, it.h);
      else if (it.type === 'garage') rect(it.x, it.y, it.w + 6, it.d + 30, it.h);
      else if (it.type === 'building') rect(it.x, it.y, it.w + 4, it.h + 4, 0);
      else if (it.type === 'lot') rect(it.x, it.y, it.w, it.h, 0);
      else if (it.type === 'venue') rect(it.x, it.y, it.w + 6, it.d + 6, it.h);
      else if (it.type === 'poly') {
        g.beginPath(); it.pts.forEach((p, k) => (k ? g.lineTo(X(p[0]), Z(p[1])) : g.moveTo(X(p[0]), Z(p[1])))); g.closePath(); g.fill();
      }
    }
    for (const it of extra || []) rect(it.x, it.y, it.w + 8, it.d + 8, it.h);
    if (W2.water) g.fillRect(0, Z(W2.water.y) - 2, W, H);
    yield 'grass map';
    // and only where the turf ground is what is actually drawn
    const m = scn ? surfaceMask(scn, ext, W, H, hg) : null;
    yield 'grass map';
    const cont = yield* contactMap(tr, W2, ext, extra, W, H, m && m.obj);
    {
      const img = g.getImageData(0, 0, W, H), d = img.data;
      for (let k = 0, q = 0; k < W * H; k++, q += 4) { if (m && !m[k]) d[q] = d[q + 1] = d[q + 2] = 0; d[q + 1] = cont[k]; }
      g.putImageData(img, 0, 0);
    }
    yield 'grass map';
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.NoColorSpace; t.minFilter = THREE.LinearFilter; t.magFilter = THREE.LinearFilter; t.generateMipmaps = false;
    t.flipY = false; // canvas rows run with +z, the same way the shader samples
    return t;
  }

  // The feet of everything standing on the turf (green channel of the grass map): 1 on a footprint,
  // falling to 0 three metres out (a chamfer distance, so a post and a grandstand get the same ring).
  // From the footprints drawn from above (surfaceMask) plus what that misses: the barriers (their faces
  // are vertical, a line from above) and the venue's buildings, garages and stands as laid out. The
  // ground and the grass read it for the dirt, the shade and the uncut grass at their feet.
  function* contactMap(tr, W2, ext, extra, W, H, obj) {
    const c = document.createElement('canvas'); c.width = W; c.height = H;
    const g = c.getContext('2d'), X = x => x - ext.x0, Z = z => z - ext.z0;
    g.fillStyle = '#000'; g.fillRect(0, 0, W, H);
    g.strokeStyle = '#fff'; g.fillStyle = '#fff'; g.lineWidth = 1.2; g.lineCap = 'round';
    const N = tr.N;
    for (const side of [0, 1]) {
      const sg = side ? 1 : -1; let on = false, px = 0, pz = 0;
      g.beginPath();
      for (let i = 0; i <= N; i++) {
        const k = i % N, b = tr.barr[side][k];
        if (!(b > 0 && b < 400)) { on = false; continue; }
        const x = X(tr.x[k] + tr.nx[k] * sg * b), z = Z(tr.y[k] + tr.ny[k] * sg * b);
        if (on && Math.hypot(x - px, z - pz) > 12) on = false;
        if (on) g.lineTo(x, z); else g.moveTo(x, z);
        on = true; px = x; pz = z;
      }
      g.stroke();
    }
    // (the service roads: their shoulders, where wheels run off onto the verge, worn the same way)
    if (W2.service) { g.lineWidth = 4.6; g.lineJoin = 'round'; for (const r of W2.service) { g.beginPath(); r.pts.forEach((p, q) => q ? g.lineTo(X(p[0]), Z(p[1])) : g.moveTo(X(p[0]), Z(p[1]))); g.stroke(); } }
    const rect = (x, z, w, d, h) => { g.save(); g.translate(X(x), Z(z)); g.rotate(h || 0); g.fillRect(-w / 2, -d / 2, w, d); g.restore(); };
    for (const it of W2.decor) {
      if (it.type === 'garage') rect(it.x, it.y, it.w, it.d, it.h);
      else if (it.type === 'building') rect(it.x, it.y, it.w, it.h, 0);
      else if (it.type === 'venue') rect(it.x, it.y, it.w, it.d, it.h);
    }
    for (const it of extra || []) rect(it.x, it.y, it.w, it.d, it.h);
    yield 'contact map';
    const src = g.getImageData(0, 0, W, H).data, n = W * H, D = new Float32Array(n);
    for (let k = 0; k < n; k++) D[k] = src[k * 4] > 100 || (obj && obj[k]) ? 0 : 1e4;
    // two-pass chamfer (1, 1.414) distance in metres
    const a = 1, b = Math.SQRT2;
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const k = y * W + x; let v = D[k]; if (v === 0) continue;
      if (x > 0) v = Math.min(v, D[k - 1] + a);
      if (y > 0) { v = Math.min(v, D[k - W] + a); if (x > 0) v = Math.min(v, D[k - W - 1] + b); if (x < W - 1) v = Math.min(v, D[k - W + 1] + b); }
      D[k] = v;
    }
    yield 'contact map';
    const out = new Uint8Array(n);
    for (let y = H - 1; y >= 0; y--) for (let x = W - 1; x >= 0; x--) {
      const k = y * W + x; let v = D[k];
      if (v !== 0) {
        if (x < W - 1) v = Math.min(v, D[k + 1] + a);
        if (y < H - 1) { v = Math.min(v, D[k + W] + a); if (x < W - 1) v = Math.min(v, D[k + W + 1] + b); if (x > 0) v = Math.min(v, D[k + W - 1] + b); }
        D[k] = v;
      }
      out[k] = Math.round(255 * Math.max(0, 1 - v / 3));
    }
    return out;
  }

  // the ground's height grid (the same samples as the terrain mesh) as a half-float texture
  function heightMap(hg) {
    const n = hg.nx * hg.nz, data = new Uint16Array(n), toHalf = THREE.DataUtils.toHalfFloat;
    for (let k = 0; k < n; k++) data[k] = toHalf(hg.y[k]);
    const t = new THREE.DataTexture(data, hg.nx, hg.nz, THREE.RedFormat, THREE.HalfFloatType);
    t.minFilter = t.magFilter = THREE.LinearFilter; t.needsUpdate = true;
    return t;
  }

  // build the grass for a circuit; returns null where the venue has none (street, desert)
  // (in steps: js/render3d.js builds it within its own steps, buildG; build does it in one go)
  function build(tr, W2, hg, extra, scn) { const it = buildG(tr, W2, hg, extra, scn); for (;;) { const r = it.next(); if (r.done) return r.value; } }
  function* buildG(tr, W2, hg, extra, scn) {
    if (tr.def.style !== 'park' && tr.def.look !== 'lonestar') return null; // (the Texan modern venue is mown grass)
    const pad = 40;
    const ext = { x0: hg.x0 + pad, z0: hg.z0 + pad, w: (hg.nx - 1) * hg.cell - 2 * pad, h: (hg.nz - 1) * hg.cell - 2 * pad };
    const geo = clumpGeometry();
    const gMask = yield* grassMapG(tr, W2, ext, extra, scn, hg);
    yield 'grass';
    const uniforms = {
      uGOrigin: { value: new THREE.Vector2() },
      uGCell: { value: CELL },
      uGR: { value: RADIUS },
      uGNear: { value: NRADIUS }, // where the modelled blades hand over to these cards
      uGSize: { value: 1 }, // card width multiplier (the far ring's are wider)
      uGTime: { value: 0 },
      uGMask: { value: gMask },
      uGMaskB: { value: new THREE.Vector4(ext.x0, ext.z0, ext.w, ext.h) },
      uGHeight: { value: heightMap(hg) },
      uGHeightB: { value: new THREE.Vector4(hg.x0 - hg.cell / 2, hg.z0 - hg.cell / 2, hg.nx * hg.cell, hg.nz * hg.cell) },
      // the park ground's own photo and macro textures (render3d.js: the ground repeats the
      // photo every 3.2 m and varies it with macro(…, 140, 0.22)); the blades copy both
      uGGround: { value: F1.R3T.photo('grass', 1) },
      uGMacro: { value: F1.R3T.macro() },
      uGNorm: { value: bladeTexture().userData.norm },
    };
    // the same roughness as the park ground (F1.R3S.LAWN_ROUGH), so cards and field shine alike
    const m = new THREE.MeshStandardMaterial({ map: bladeTexture(), alphaTest: 0.4, side: THREE.DoubleSide, roughness: F1.R3S.LAWN_ROUGH, metalness: 0, color: '#ffffff' });
    m.alphaToCoverage = true;
    m.userData.grass = uniforms;
    const mesh = new THREE.Mesh(geo, m);
    mesh.frustumCulled = false; mesh.receiveShadow = true; mesh.castShadow = false;
    mesh.userData.grassHalf = geo.userData.half;
    // the modelled blades near the camera: opaque geometry (no alpha test to shimmer), lit both sides
    const bladeMesh = (nseg, R, inner) => {
      const bgeo = bladeClumpGeometry(nseg);
      const bu = Object.assign({}, uniforms, { uGOrigin: { value: new THREE.Vector2() }, uGCell: { value: NCELL }, uGR: { value: R }, uGIn: { value: inner }, uGBlade: { value: 1 }, uGDens: { value: 0.85 } });
      const bm = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.62, metalness: 0, side: THREE.DoubleSide });
      bm.userData.grass = bu;
      const b = new THREE.Mesh(bgeo, bm);
      b.frustumCulled = false; b.receiveShadow = true; b.castShadow = false;
      return b;
    };
    const blades = bladeMesh(NSEG, INNER, 0), ring = bladeMesh(1, NRADIUS, INNER);
    // the shells: opaque layers cut by a strand pattern
    const su = Object.assign({}, uniforms, { uGOrigin: { value: new THREE.Vector2() }, uGCell: { value: SCELL }, uGR: { value: SRADIUS }, uGShell: { value: 1 } });
    const sm = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.95, metalness: 0 });
    sm.userData.grass = su;
    const shells = new THREE.Mesh(shellGeometry(), sm);
    shells.frustumCulled = false; shells.receiveShadow = true; shells.castShadow = false;
    // the far ring: the same cards on a coarser grid, widened
    const fgeo = clumpGeometry();
    const fu = Object.assign({}, uniforms, { uGOrigin: { value: new THREE.Vector2() }, uGCell: { value: FCELL }, uGR: { value: 120 }, uGNear: { value: MIDR }, uGSize: { value: FSIZE } });
    // (a fresh material: clone() would deep-copy userData through JSON, textures and all)
    const fm = new THREE.MeshStandardMaterial({ map: bladeTexture(), alphaTest: 0.4, side: THREE.DoubleSide, roughness: F1.R3S.LAWN_ROUGH, metalness: 0, color: '#ffffff' });
    fm.alphaToCoverage = true; fm.userData.grass = fu;
    const far = new THREE.Mesh(fgeo, fm);
    far.frustumCulled = false; far.receiveShadow = true; far.castShadow = false;
    const grp = new THREE.Group();
    grp.add(far, mesh, ring, blades, shells);
    grp.userData.parts = [mesh, blades, ring, shells, far];
    return grp;
  }

  // keep the clump grid centred on the camera (snapped to whole cells)
  // a camera-centred grid of radius R in cells of the given size
  function regrid(g, R, cell) {
    const n = Math.round(R / cell) * 2 + 1;
    if (g.userData.n === n) return;
    const off = new Float32Array(n * n * 2); let q = 0;
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { off[q++] = i; off[q++] = j; }
    g.setAttribute('gOff', new THREE.InstancedBufferAttribute(off, 2));
    g.instanceCount = n * n; g.userData.half = (n - 1) / 2; g.userData.n = n;
  }
  // o: { density (share of blades, 0.2 to 1), near (m of modelled blades), far (m of grass) }
  function setQuality(grp, o) {
    if (!grp || !grp.userData.parts) return;
    const [cards, blades, ring, , farRing] = grp.userData.parts;
    const near = Math.max(3, o.near || NRADIUS), far = Math.max(near + 4, o.far || RADIUS), inner = Math.min(INNER, near * 0.6);
    const dens = Math.min(1, Math.max(0.1, o.density || 0.85));
    const cu = cards.material.userData.grass, bu = blades.material.userData.grass, ru = ring.material.userData.grass;
    // the fine cards out to MIDR (or the whole distance if that is shorter), the far ring beyond
    const mid = Math.min(far, MIDR);
    regrid(cards.geometry, mid, CELL); cu.uGR.value = far > MIDR ? mid / 0.8 : mid; cu.uGNear.value = near;
    if (farRing) {
      farRing.visible = far > MIDR + 5;
      const fu = farRing.material.userData.grass;
      if (farRing.visible) { regrid(farRing.geometry, far, FCELL); fu.uGR.value = far; fu.uGNear.value = mid; }
    }
    regrid(blades.geometry, inner, NCELL); bu.uGR.value = inner; bu.uGDens.value = dens;
    regrid(ring.geometry, near, NCELL); ru.uGR.value = near; ru.uGIn.value = inner; ru.uGDens.value = dens;
  }
  function update(grp, camera, time) {
    if (!grp) return;
    const cam = camera.position || camera;
    for (const mesh of grp.userData.parts || [grp]) {
      const u = mesh.material.userData.grass, half = mesh.geometry.userData.half, c = u.uGCell.value;
      if (half == null) continue;
      u.uGOrigin.value.set(Math.floor(cam.x / c) * c - half * c, Math.floor(cam.z / c) * c - half * c);
      u.uGTime.value = time;
    }
  }

  // shader injection used by F1.R3S.patch when a material carries userData.grass
  const VERT_PARS = [
    'attribute vec2 gOff;',
    'uniform vec2 uGOrigin; uniform float uGCell; uniform float uGR; uniform float uGTime; uniform float uGNear; uniform float uGDens; uniform float uGIn; uniform float uGSize;',
    'uniform sampler2D uGMask; uniform vec4 uGMaskB; uniform sampler2D uGHeight; uniform vec4 uGHeightB;',
    'uniform sampler2D uGMacro;',
    'varying vec2 vGWp; varying float vGShade; varying float vGDeadF;',
    // (a sin()-based hash falls apart at world coordinates of hundreds of metres)
    'float gHash(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }',
    // is a root (plus a margin for the clump's size) on screen? one projection, before any other work
    // gusts: broad bands of wind rolling across the field (shared with the ground, js/r3-shaders.js)
    'float gGust(vec2 w, float t) { vec2 d = vec2(0.8, 0.6); return 0.5 + 0.5 * sin(dot(w, d) * 0.16 - t * 2.1 + sin(dot(w, vec2(-d.y, d.x)) * 0.05 + t * 0.3) * 2.4); }',
    'bool gOnScreen(vec3 w, float m) { vec4 c = projectionMatrix * viewMatrix * vec4(w, 1.0); if (c.w < -m) return false; float k = c.w + m * 2.0; return abs(c.x) < k * 1.1 && c.y < k * 1.25 && c.y > -k * 1.25; }',
  ].join('\n');
  const VERT = [
    '  vec2 gBase = uGOrigin + gOff * uGCell;',
    '  vec2 gWp = gBase + (vec2(gHash(gBase), gHash(gBase + 3.17)) - 0.5) * uGCell * 1.1;',
    '  float gH = texture2D(uGHeight, (gWp - uGHeightB.xy) / uGHeightB.zw).r;',
    '  bool gCull = !gOnScreen(vec3(gWp.x, gH + 0.1, gWp.y), 0.4 * uGSize);',
    '  vGWp = gWp; vGShade = 1.0; vGDeadF = -1.0;',
    '  if (!gCull) {',
    '  vec4 gMk = texture2D(uGMask, (gWp - uGMaskB.xy) / uGMaskB.zw); float gDens = clamp((gMk.r - 0.2) / 0.8, 0.0, 1.0);',
    // (by the feet of posts, walls and stands the mower keeps clear: the grass stands longer and darker there)
    '  float gCt = smoothstep(0.3, 0.6, gMk.g + (gHash(gBase + 1.3) - 0.5) * 0.25);',
    '  float gDist = distance(gWp, cameraPosition.xz);',
    '  float gKeep = step(0.05, gDens) * step(gHash(gBase + 7.7), gDens) * (1.0 - smoothstep(uGR * (uGSize > 1.0 ? 0.75 : 0.55), uGR, gDist));',
    // the cards start where the modelled blades fade (they cross over between 8 and 12 m)
    '  gKeep *= smoothstep(uGNear * 0.6, uGNear * 0.92, gDist);',
    // over a dead patch (js/r3-shaders.js lawnDeadF) the sward is thin, short and flattened
    '  float gDd = 0.0; if (gKeep > 0.0) { vGDeadF = lawnDeadAt(gWp); gDd = smoothstep(-0.02, 0.05, vGDeadF) * min(uGDead.x * 4.0, 1.0); gKeep *= step(gHash(gBase + 21.7), 1.0 - 0.55 * gDd); }',
    '  float gSc = gKeep * (0.75 + 0.5 * gHash(gBase + 5.3));',
    '  float gA = gHash(gBase + 9.1) * 6.2831;',
    '  transformed.xz = mat2(cos(gA), -sin(gA), sin(gA), cos(gA)) * transformed.xz;',
    '  transformed *= vec3(gSc * uGSize, gSc * (0.75 + 0.45 * gDens) * (1.0 - 0.4 * gDd) * (1.0 + 0.7 * gCt), gSc * uGSize);',
    '  transformed.xz += vec2(sin(uGTime * 1.8 + gWp.x * 0.33 + gWp.y * 0.21), cos(uGTime * 1.4 + gWp.y * 0.29)) * 0.012 * transformed.y / 0.08;',
    '  transformed += vec3(gWp.x, gH + 0.02, gWp.y);',
    // the turf takes the ground's own colour: the fragment shader projects the ground photo
    // straight down onto the blades (so they carry the same detail as the field around them),
    // and the ground's large-scale macro variation is applied per clump here
    '  vGWp = transformed.xz;',
    '  float gM = textureLod(uGMacro, gWp / 140.0, 0.0).r * 0.6 + textureLod(uGMacro, gWp / 29.4, 0.0).g * 0.4;',
    '  vGShade = mix(0.93, 1.07, gM) * (0.96 + 0.08 * gHash(gBase + 11.3)) * (1.0 - 0.2 * gCt);',
    '  }',
  ].join('\n');
  // the modelled blades: placed like the cards (snapped grid, hashed jitter and turn, ground
  // height, grass map), then bent by the wind more toward the tip, and faded out by height
  // between 70 and 100 per cent of their radius, where the cards have come in
  const VERTB = [
    '  vec2 gBase = uGOrigin + gOff * uGCell;',
    '  vec2 gWp = gBase + (vec2(gHash(gBase), gHash(gBase + 3.17)) - 0.5) * uGCell * 1.1;',
    '  float gH = texture2D(uGHeight, (gWp - uGHeightB.xy) / uGHeightB.zw).r;',
    '  bool gCull = !gOnScreen(vec3(gWp.x, gH + 0.06, gWp.y), 0.25);',
    '  vGWp = gWp; vBT = bT; vGView = vec3(0.0, 0.0, 1.0); vGShade = 1.0; vGType = 0.0; vGFl = 0.0; vGDeadF = -1.0;',
    '  if (!gCull) {',
    '  vec4 gMk = texture2D(uGMask, (gWp - uGMaskB.xy) / uGMaskB.zw); float gDens = clamp((gMk.r - 0.2) / 0.8, 0.0, 1.0);',
    '  float gCt = smoothstep(0.3, 0.6, gMk.g + (gHash(gBase + 1.3) - 0.5) * 0.25);',
    '  float gDist = distance(gWp, cameraPosition.xz);',
    '  float gKeep = step(0.05, gDens) * step(gHash(gBase + 7.7) * 0.85, gDens);',
    // blades thin out with distance (all of them within 2.5 m, under half at the far edge); the
    // outer ring starts where the inner blades end
    '  float gFall = mix(1.0, 0.42, smoothstep(2.5, ' + NRADIUS.toFixed(1) + ', gDist));',
    '  float gRing = uGIn > 0.0 ? smoothstep(uGIn * 0.8, uGIn, gDist) : 1.0;',
    '  float gSc = gKeep * gRing * step(bI, uGDens * gFall) * (0.8 + 0.4 * gHash(gBase + 5.3)) * (1.0 - smoothstep(uGR * (uGIn > 0.0 ? 0.7 : 0.8), uGR, gDist));',
    // over a dead patch the sward is thin, short and flattened (worked out only for a blade that is drawn)
    '  float gDd = 0.0; if (gSc > 0.0) { vGDeadF = lawnDeadAt(gWp); gDd = smoothstep(-0.02, 0.05, vGDeadF) * min(uGDead.x * 4.0, 1.0); gSc *= step(gHash(gBase + 21.7), 1.0 - 0.55 * gDd); }',
    '  float gA = gHash(gBase + 9.1) * 6.2831; mat2 gR = mat2(cos(gA), -sin(gA), sin(gA), cos(gA));',
    '  transformed.xz = gR * transformed.xz;',
    // what grows in this clump: mostly the sward; now and then a coarser, taller rough-grass
    // tuft, a low spread of clover leaves, or (rarely) a flower or two among the blades
    '  float gT = gHash(gBase + 13.7);',
    '  float gRough = step(0.985, gT), gClov = step(gT, 0.04) * step(0.0, gT), gFlow = 0.0;',
    '  vGType = gRough - gClov; vGFl = gFlow * step(0.78, bI) * step(0.85, bT);',
    '  float gTy = mix(1.0, 1.4, gRough) * mix(1.0, 0.6, gClov), gTx = mix(1.0, 1.25, gRough) * mix(1.0, 1.7, gClov);',
    '  transformed.y *= gSc * (0.8 + 0.35 * gDens) * gTy * (1.0 - 0.45 * gDd) * (1.0 + 0.8 * gCt); transformed.xz *= max(gSc, 0.001) * gTx;',
    // wind: gusts roll across the field, bending the blades over as they pass, with a quicker
    // flutter on top; the bend grows with the square of height up the blade
    '  float gg = gGust(gWp, uGTime);',
    '  float gw = gg * 1.4 - 0.3 + sin(uGTime * 3.1 + gWp.x * 0.7 + gWp.y * 0.4) * 0.22;',
    '  transformed.xz += vec2(0.8, 0.6) * gw * 0.04 * bT * bT * gSc * gTy;',
    '  vGShade = 1.0 + 0.07 * gg;',
    '  transformed += vec3(gWp.x, gH + 0.005, gWp.y);',
    '  vGWp = transformed.xz; vBT = bT; vGView = transformed - cameraPosition;',
    '  float gM = textureLod(uGMacro, gWp / 140.0, 0.0).r * 0.6 + textureLod(uGMacro, gWp / 29.4, 0.0).g * 0.4;',
    '  vGShade *= mix(0.95, 1.05, gM) * (0.95 + 0.1 * gHash(gBase + 11.3)) * (1.0 - 0.2 * gCt);',
    '  }',
  ].join('\n');
  // anything dropped by the screen check is sent off screen whole
  const CULL_OUT = '#include <project_vertex>\n  if (gCull) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);';

  // The shells: SHELLS copies of a patch of ground SHELL_H apart, following the terrain. Each
  // layer keeps only the strands that reach it: a 3.8 mm grid of strands, each with its own
  // height and a little offset, round in section and narrowing toward its top, so the stack
  // reads as dense short growth between the blades. Faded out by distance (where the strands
  // would be finer than a pixel) and wherever the grass map has none.
  const VERTS = [
    '  vec2 gWp = uGOrigin + transformed.xz;',
    '  float gH = texture2D(uGHeight, (gWp - uGHeightB.xy) / uGHeightB.zw).r;',
    '  vSDens = clamp((texture2D(uGMask, (gWp - uGMaskB.xy) / uGMaskB.zw).r - 0.2) / 0.8, 0.0, 1.0) * (1.0 - smoothstep(uGR * 0.45, uGR * 0.95, distance(gWp, cameraPosition.xz)));',
    '  transformed = vec3(gWp.x, gH + 0.003 + sL * ' + (SHELL_H * SHELLS).toFixed(4) + ', gWp.y);',
    '  vGWp = gWp; vSL = sL; vGShade = 1.0;',
    '  vGDeadF = vSDens > 0.0 ? lawnDeadAt(gWp) : -1.0; vSDens *= 1.0 - 0.5 * smoothstep(-0.02, 0.05, vGDeadF) * min(uGDead.x * 4.0, 1.0);',
  ].join('\n');
  function patchShells(sh, u) {
    Object.assign(sh.uniforms, u);
    sh.vertexShader = VERT_PARS + '\n' + F1.R3S.LAWN_V + '\nattribute float sL; varying float vSL; varying float vSDens;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n' + VERTS);
    sh.fragmentShader = '#define LAWN_DEAD_V\nvarying float vGDeadF; varying vec2 vGWp; varying float vGShade; varying float vSL; varying float vSDens; uniform sampler2D uGGround; uniform sampler2D uGMacro; uniform float uGNorm;\n' + F1.R3S.LAWN + '\n' + sh.fragmentShader
      .replace('#include <map_fragment>', [
        '#include <map_fragment>',
        '  { vec2 sp = vGWp * 260.0, sc = floor(sp); float sh0 = tfH(sc), sh1 = tfH(sc + 17.3);',
        '    float top = (0.25 + 0.75 * sh0) * vSDens;',
        '    vec2 lc = fract(sp) - 0.5 - (vec2(sh1, tfH(sc + 4.1)) - 0.5) * 0.35;',
        '    if (vSL > top || length(lc) > 0.42 * (1.0 - 0.75 * vSL / max(top, 1e-3))) discard; }',
        '  diffuseColor.rgb *= texture2D(uGGround, vGWp / 3.2).rgb * uGNorm * lawnTint(uGMacro, vGWp, cameraPosition) * lawnBreak(uGGround, vGWp) * mix(0.8, 1.0, vSL);',
        '  diffuseColor.rgb = lawnGrade(diffuseColor.rgb);'].join('\n'))
      // flat horizontal layers would mirror a low sun like water: keep them matte
      .replace('#include <lights_fragment_end>', '#include <lights_fragment_end>\n  reflectedLight.directSpecular *= 0.1; reflectedLight.indirectSpecular *= 0.2;');
  }
  function patchShader(sh, u) {
    if (u.uGBlade) return patchBlades(sh, u);
    if (u.uGShell) return patchShells(sh, u);
    Object.assign(sh.uniforms, u);
    sh.vertexShader = VERT_PARS + '\n' + F1.R3S.LAWN_V + '\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n' + VERT).replace('#include <project_vertex>', CULL_OUT);
    sh.fragmentShader = '#define LAWN_DEAD_V\nvarying float vGDeadF; varying vec2 vGWp; varying float vGShade; uniform sampler2D uGGround; uniform sampler2D uGMacro; uniform float uGNorm;\n' + F1.R3S.LAWN + '\n' + sh.fragmentShader
      .replace('#include <map_fragment>', '#include <map_fragment>\n  diffuseColor.rgb *= texture2D(uGGround, vGWp / 3.2).rgb * vGShade * uGNorm * lawnTint(uGMacro, vGWp, cameraPosition) * lawnBreak(uGGround, vGWp);\n  diffuseColor.rgb = lawnGrade(diffuseColor.rgb);')
      // both faces of a card take the ground's up normal (a flipped back face would go dark)
      .replace('#include <normal_fragment_begin>', '#include <normal_fragment_begin>\n  normal = normalize(vNormal);')
      // a card faces the sky; grass is a matte tangle, so no glancing mirror toward a low sun
      // (it turned sunlit cards white), only a little reflection tinted by the blades
      .replace('#include <lights_fragment_end>', '#include <lights_fragment_end>\n  reflectedLight.directSpecular *= 0.06 + 0.5 * diffuseColor.rgb; reflectedLight.indirectSpecular *= 0.15 + 0.6 * diffuseColor.rgb;');
  }

  function patchBlades(sh, u) {
    Object.assign(sh.uniforms, u);
    sh.vertexShader = VERT_PARS + '\n' + F1.R3S.LAWN_V + '\nattribute float bT; attribute float bI; varying float vBT; varying vec3 vGView; varying float vGType; varying float vGFl;\n' + sh.vertexShader
      .replace('#include <beginnormal_vertex>', [
        '#include <beginnormal_vertex>',
        // turn the normal with the clump, and lean it halfway to the sky, as AAA grass does, so
        // a field of blades lights like the ground it grows from instead of going dark side-on
        '  { vec2 gB0 = uGOrigin + gOff * uGCell; float gA0 = gHash(gB0 + 9.1) * 6.2831;',
        '    objectNormal.xz = mat2(cos(gA0), -sin(gA0), sin(gA0), cos(gA0)) * objectNormal.xz;',
        '    objectNormal = normalize(mix(objectNormal, vec3(0.0, 1.0, 0.0), 0.5)); }'].join('\n'))
      .replace('#include <begin_vertex>', '#include <begin_vertex>\n' + VERTB)
      .replace('#include <project_vertex>', CULL_OUT);
    sh.fragmentShader = '#define LAWN_DEAD_V\nvarying float vGDeadF; varying vec2 vGWp; varying float vGShade; varying float vBT; varying vec3 vGView; varying float vGType; varying float vGFl; uniform sampler2D uGGround; uniform sampler2D uGMacro; uniform float uGNorm;\n' + F1.R3S.LAWN + '\n' + sh.fragmentShader
      .replace('#include <map_fragment>', [
        '#include <map_fragment>',
        // the ground's own colour and variation, darker toward the root where the sward shades
        // itself, the tip a touch paler and yellower where it has been cut
        '  diffuseColor.rgb *= texture2D(uGGround, vGWp / 3.2).rgb * vGShade * uGNorm * lawnTint(uGMacro, vGWp, cameraPosition) * lawnBreak(uGGround, vGWp);',
        '  diffuseColor.rgb *= mix(0.8, 1.0, smoothstep(0.0, 0.6, vBT)) * mix(vec3(1.0), vec3(1.04, 1.03, 0.92), smoothstep(0.75, 1.0, vBT));',
        // rough grass is coarser and more olive, going to seed at the top; clover a deeper, bluer green
        '  diffuseColor.rgb *= mix(vec3(1.0), mix(vec3(1.02, 1.0, 0.84), vec3(1.18, 1.08, 0.72), smoothstep(0.6, 1.0, vBT)), max(vGType, 0.0)) * mix(vec3(1.0), vec3(0.82, 0.96, 0.92), max(-vGType, 0.0));',
        // a flower: white daisy or yellow buttercup, chosen per clump
        '  diffuseColor.rgb = lawnGrade(diffuseColor.rgb);'].join('\n'))
      // both faces keep the leaned-up normal: three would flip it for the back face, into the ground
      .replace('#include <normal_fragment_begin>', '#include <normal_fragment_begin>\n  normal = normalize(vNormal);')
      .replace('#include <lights_fragment_end>', [
        '#include <lights_fragment_end>',
        // light through the leaf: looking toward the sun, thin blades glow, less near the root
        // and not at all in shadow
        '  reflectedLight.directDiffuse += diffuseColor.rgb * uSunCol * r3SunVis * r3FloodK() * 0.25 * pow(clamp(dot(normalize(vGView), uSunDir), 0.0, 1.0), 3.0) * smoothstep(0.2, 1.0, vBT);',
        // the waxy cuticle: a broad, pale sheen looking toward the sun at a low angle
        '  { vec3 gv = normalize(vGView); float gs = pow(clamp(dot(gv, uSunDir), 0.0, 1.0), 2.0) * pow(1.0 - clamp(-gv.y, 0.0, 1.0), 3.0);',
        '    reflectedLight.directSpecular = reflectedLight.directSpecular * (0.06 + 0.5 * diffuseColor.rgb) + uSunCol * r3SunVis * r3FloodK() * 0.05 * gs * smoothstep(0.3, 1.0, vBT); }'].join('\n'));
  }

  F1.R3Grass = { build, buildG, update, patchShader, setQuality, surfaceMask };
})(typeof window !== 'undefined' ? window : globalThis);
