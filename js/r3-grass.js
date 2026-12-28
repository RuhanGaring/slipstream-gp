// Grass: the mown sward of the verges and fields in three dimensions. Tufts, cards cut from pictures of
// modelled grass (tools/grass_sward.py: assets/ktx/grass_tuft.ktx2), stand on the ground, whose own texture is the same
// sward seen from above. A fixed grid of clumps follows the camera: the vertex shader jitters and turns
// each clump by a hash of its cell, sets it on the ground from a height map, and keeps it only where the
// circuit's grass map says grass grows. The grass map is drawn from the circuit itself (asphalt, run-off,
// barriers, pit lane, buildings, stands, car parks are cut out), so every venue, procedural ones
// included, gets grass where it should.
//
// Why it is built so (2026-12-22, against photographs of real verges):
// - Colour. Mown turf is green blades among straw ones; what changes from place to place is how many are
//   straw. The ground and the tufts take their green, their straw and the share of straw from the same
//   functions (js/r3-shaders.js lawnTint, lawnFeet, lawnGrade), so one stands for the other at any distance.
// - Cost. That colour is worked out once a clump, in the vertex stage, not at every pixel of every blade. Each
//   grid is a disc cut into sectors, the nearest clumps of each first: only the sectors in view are drawn,
//   front to back, so most of what is hidden is never shaded.
(function (G) {
  'use strict';
  const F1 = G.F1, THREE = G.THREE;
  const U = F1.U;

  // Three rings of tufts, each fading out over the last part of its radius while the next grows in: cell the
  // clumps' spacing (m) at full density, size how much wider the cards are, from/to the radii as shares of
  // the settings (setQuality). Past the last one a tuft is under a pixel tall and the ground's texture carries on.
  const RINGS = [
    { cell: 0.125, size: 1.0 },
    { cell: 0.25, size: 1.35 },
    { cell: 0.62, size: 2.6 },
  ];
  const SECT = 32; // sectors a disc is cut into

  // A clump: four cards of 0.16 m leaning out from near its middle, 0.08 m tall as the atlas cell is (the mown tufts in it
  // reach about 0.045). position: x along the card, y 0 root or 1 top, z which card; the vertex shader does the rest.
  function clumpGeometry(ncards) {
    const pos = [], uv = [], idx = [];
    for (let k = 0; k < ncards; k++) {
      const b = k * 4;
      for (const [x, y] of [[-1, 0], [1, 0], [1, 1], [-1, 1]]) { pos.push(x, y, k); uv.push((x + 1) / 2, y); }
      idx.push(b, b + 1, b + 2, b, b + 2, b + 3);
    }
    const nor = new Array(pos.length).fill(0).map((_, q) => (q % 3 === 1 ? 1 : 0));
    return { position: new THREE.Float32BufferAttribute(pos, 3), uv: new THREE.Float32BufferAttribute(uv, 2), normal: new THREE.Float32BufferAttribute(nor, 3), index: new THREE.Uint16BufferAttribute(idx, 1) };
  }
  // The disc of cells for a ring from r0 to r1 metres, sorted by sector and, inside one, from the middle out. The list is
  // stored twice over, so any run of neighbouring sectors, past the last one too, is one stretch of the buffer: a geometry per
  // first sector, sharing the buffers, and the number of clumps to draw say which.
  function disc(r0, r1, cell) {
    const base = clumpGeometry(4), n = Math.ceil(r1 / cell), cells = Array.from({ length: SECT }, () => []);
    const lo = Math.max(0, r0 - cell * 1.5), hi = r1 + cell;
    for (let j = -n; j <= n; j++) for (let i = -n; i <= n; i++) {
      const d = Math.hypot(i, j) * cell; if (d > hi || d < lo) continue;
      cells[Math.min(SECT - 1, Math.floor((Math.atan2(j, i) / (2 * Math.PI) + 0.5) * SECT))].push([d, i, j]);
    }
    const start = [0]; let total = 0;
    for (const c of cells) { c.sort((a, b) => a[0] - b[0]); total += c.length; }
    const off = new Int16Array(total * 4); let q = 0;
    for (let rep = 0; rep < 2; rep++) for (const c of cells) { for (const [, i, j] of c) { off[q++] = i; off[q++] = j; } start.push(q / 2); }
    const ib = new THREE.InstancedInterleavedBuffer(off, 2, 1), geos = [];
    for (let k = 0; k < SECT; k++) {
      const g = new THREE.InstancedBufferGeometry();
      g.setAttribute('position', base.position); g.setAttribute('uv', base.uv); g.setAttribute('normal', base.normal); g.setIndex(base.index);
      g.setAttribute('gOff', new THREE.InterleavedBufferAttribute(ib, 2, start[k] * 2, false));
      g.instanceCount = total; geos.push(g);
    }
    return { geos, start, total };
  }

  // The venue drawn from straight above and read back, in steps: a few meshes at a time, since most of them go to the card
  // for the first time here. saved: its meshes, of which those that show are drawn; px: gets the picture.
  const PIECE_MESHES = 40, PIECE_POINTS = 40000, PIECE_ROWS = 256, PIECE_LAYER = 31;
  function* fromAboveG(scn, sc, cam, rt, saved, px) {
    const R = scn.renderer;
    // (between two stops the renderer is as it was found: the menu draws with it meanwhile)
    const onTarget = work => {
      const was = R.getRenderTarget(), cc = R.getClearColor(new THREE.Color()), ca = R.getClearAlpha(), ac = R.autoClear, sm = R.shadowMap.autoUpdate;
      R.setRenderTarget(rt);
      R.setClearColor(0x000000, 1);
      R.autoClear = R.shadowMap.autoUpdate = false;
      try { work(); } finally {
        R.setRenderTarget(was);
        R.setClearColor(cc, ca);
        R.autoClear = ac;
        R.shadowMap.autoUpdate = sm;
      }
    };
    // what of the venue shows now, drawn a piece at a time in the order of its layers and read back
    const shown = saved.map(q => q[0]).filter(o => o.visible && (o.layers.mask & 1)).sort((a, b) => a.renderOrder - b.renderOrder);
    // (only the topmost layer, all of one colour, may be cut: below it one decal lies over another)
    const cut = o => o.renderOrder === shown[shown.length - 1].renderOrder;
    cam.layers.set(PIECE_LAYER);
    onTarget(() => R.clear());
    for (let k = 0; k < shown.length;) {
      const piece = [];
      for (let points = 0; k < shown.length && (!cut(shown[k]) || piece.length < PIECE_MESHES && points < PIECE_POINTS); k++) {
        const at = shown[k].geometry.attributes.position;
        points += at ? at.count : 0;
        piece.push([shown[k], shown[k].layers.mask]);
        shown[k].layers.enable(PIECE_LAYER);
      }
      onTarget(() => R.render(sc, cam));
      for (const [o, mask] of piece) o.layers.mask = mask;
      yield 'grass surface';
    }
    if (scn.cardDoneG) yield* scn.cardDoneG();
    onTarget(() => R.readRenderTargetPixels(rt, 0, 0, rt.width, rt.height, px));
    yield 'grass surface';
  }

  // The shaders of the plain materials drawn with above, built before the first drawing: left to it, the page stood still for
  // 1.2 s on an Intel card, whose driver was busy with others
  function* shadersG(scn, cam, rt, materials) {
    if (!scn.builtG) return;
    const R = scn.renderer, was = R.getRenderTarget(), sample = new THREE.Mesh(new THREE.PlaneGeometry(), materials[0]);
    R.setRenderTarget(rt);
    for (const material of materials) {
      sample.material = material;
      R.compile(sample, cam);
    }
    R.setRenderTarget(was);
    sample.geometry.dispose();
    yield* scn.builtG(materials);
  }

  // The red of what was read back. The target's rows run up the screen, which is -z: they are turned to rows of +z.
  function* redG(px, W, H) {
    const out = new Uint8Array(W * H);
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) out[(H - 1 - y) * W + x] = px[(y * W + x) * 4];
      if (y % PIECE_ROWS === 0) yield 'grass surface';
    }
    return out;
  }

  // where grass grows (red channel, 0..1 density), 1 m per pixel over the venue
  // Where turf is what the venue actually shows: the circuit's surfaces drawn once from straight
  // above at a metre a pixel, the turf ground white and everything laid over it (asphalt,
  // kerbs, gravel and tarmac run-off, paint, car parks, buildings, barriers) black, in that
  // order (no depth test, so a surface a few centimetres above or below the turf still counts).
  // Trees and boards are left out: grass grows under them. Returns one byte a pixel,
  // the share of it that is turf (four samples: the edge of the asphalt to a quarter of a metre), rows +z.
  function* surfaceMaskG(scn, ext, W, H) {
    const R = scn.renderer, root = scn.root, ground = scn.ground;
    if (!R || !root || !ground) return null;
    const white = new THREE.MeshBasicMaterial({ color: 0xffffff, depthTest: false, depthWrite: false, side: THREE.DoubleSide });
    const black = new THREE.MeshBasicMaterial({ color: 0x000000, depthTest: false, depthWrite: false, side: THREE.DoubleSide });
    const saved = [];
    root.traverse(o => {
      if (!o.isMesh) return;
      let p = o, cat = null; while (p && !cat) { cat = p.userData && p.userData.cat; p = p.parent; }
      const skip = cat === 'trees' || cat === 'boards' || o.isInstancedMesh || (o.geometry && o.geometry.isInstancedBufferGeometry);
      saved.push([o, o.material, o.renderOrder, o.visible, o.layers.mask]);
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
    const rt = new THREE.WebGLRenderTarget(W, H, { samples: 4 }), px = new Uint8Array(W * H * 4);
    let out = null;
    try {
      yield* shadersG(scn, cam, rt, [white, black]);
      yield* fromAboveG(scn, sc, cam, rt, saved, px);
      out = yield* redG(px, W, H);
    } catch (e) { console.warn('grass surface mask failed', e); out = null; } finally {
      rt.dispose();
      sc.remove(root);
      if (parent) parent.add(root);
      for (const [o, mat, ro, vis, mask] of saved) {
        o.material = mat;
        o.renderOrder = ro;
        o.visible = vis;
        o.layers.mask = mask;
      }
      white.dispose();
      black.dispose();
    }
    return out;
  }

  function* grassMapG(tr, W2, ext, extra, scn) {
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
      // clear of the barrier's foot; which ground is turf (and
      // not gravel or tarmac run-off) comes from the rendered surfaces (surfaceMaskG)
      band(side, k => tr.barr[side][k] + 0.6, '#000');
      band(side, k => tr.barr[side][k] - 0.25, 'rgb(235,235,235)');
      band(side, k => tr.hwA[k] - 0.2, '#000');
    }
    yield 'grass map';
    // the whole road and its kerbs, painted solid over the seam where the two sides meet
    g.strokeStyle = '#000'; g.lineWidth = 2 * (tr.hwA.reduce((m, v) => Math.min(m, v), tr.hw) - 0.2);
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
    const m = scn ? yield* surfaceMaskG(scn, ext, W, H) : null;
    yield 'grass map';
    const cont = yield* contactMap(tr, W2, ext, extra, W, H, m);
    yield 'grass map';
    const img = g.getImageData(0, 0, W, H), d = img.data;
    yield 'grass map';
    for (let k = 0, q = 0; k < W * H; k++, q += 4) {
      if (m) d[q] = d[q] * m[k] / 255;
      d[q + 1] = cont[k];
    }
    yield 'grass map';
    g.putImageData(img, 0, 0);
    yield 'grass map';
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.NoColorSpace; t.minFilter = THREE.LinearFilter; t.magFilter = THREE.LinearFilter; t.generateMipmaps = false;
    t.flipY = false; // canvas rows run with +z, the same way the shader samples
    return t;
  }

  // The feet of everything standing on the turf (green channel of the grass map): 1 on a footprint,
  // falling to 0 three metres out (a chamfer distance, so a post and a grandstand get the same ring).
  // From the barriers and the venue's buildings, garages and stands as laid out. The ground and the
  // grass read it for the dirt, the shade and the uncut grass at their feet.
  // turf: the share of turf (surfaceMaskG). A metre that is mostly turf counts as a foot as well. Only what
  // stands on the turf was meant to, but its drawing never reached the target (three binds the resolved
  // picture after a read, not the sampled one), and the lawns' look was tuned with the whole turf counted.
  const MOSTLY = 127;
  function* contactMap(tr, W2, ext, extra, W, H, turf) {
    const ROWS = 64; // rows worked off between two stops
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
    if (W2.service) { g.lineJoin = 'round'; for (const r of W2.service) { g.lineWidth = r.w || 4.6; g.beginPath(); r.pts.forEach((p, q) => q ? g.lineTo(X(p[0]), Z(p[1])) : g.moveTo(X(p[0]), Z(p[1]))); g.stroke(); } }
    const rect = (x, z, w, d, h) => { g.save(); g.translate(X(x), Z(z)); g.rotate(h || 0); g.fillRect(-w / 2, -d / 2, w, d); g.restore(); };
    for (const it of W2.decor) {
      if (it.type === 'garage') rect(it.x, it.y, it.w, it.d, it.h);
      else if (it.type === 'building') rect(it.x, it.y, it.w, it.h, 0);
      else if (it.type === 'venue') rect(it.x, it.y, it.w, it.d, it.h);
    }
    for (const it of extra || []) rect(it.x, it.y, it.w, it.d, it.h);
    yield 'contact map';
    const src = g.getImageData(0, 0, W, H).data, n = W * H, D = new Float32Array(n);
    yield 'contact map';
    for (let k = 0; k < n; k++) D[k] = src[k * 4] > 100 || (turf && turf[k] > MOSTLY) ? 0 : 1e4;
    // two-pass chamfer (1, 1.414) distance in metres
    const a = 1, b = Math.SQRT2;
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      if (x === 0 && y % ROWS === 0) yield 'contact map';
      const k = y * W + x; let v = D[k]; if (v === 0) continue;
      if (x > 0) v = Math.min(v, D[k - 1] + a);
      if (y > 0) { v = Math.min(v, D[k - W] + a); if (x > 0) v = Math.min(v, D[k - W - 1] + b); if (x < W - 1) v = Math.min(v, D[k - W + 1] + b); }
      D[k] = v;
    }
    yield 'contact map';
    const out = new Uint8Array(n);
    for (let y = H - 1; y >= 0; y--) for (let x = W - 1; x >= 0; x--) {
      if (x === 0 && y % ROWS === 0) yield 'contact map';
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

  // ---------- where the turf is dead, and why ----------
  // At a circuit dead ground has a cause, and the cause gives it its place and shape: the two ruts of a car that ran
  // wide out of a corner and came back, the shorter ones where the inside is cut, the long streaks of a slide; ground
  // trodden bare round the marshal posts, along the way people walk behind the barriers, in front of the stands and at the
  // service roads' shoulders. (Dry crowns and shallow soil are the land's own: render3d.js turfMap a.) It is laid out
  // once for each circuit on a DC metre grid, from the lap and a seed, and js/r3-shaders.js lawnTint breaks it up:
  //   r  how trodden, 0..1    g  metres across from the middle of a car's track, -5..5    b  how deep its ruts are, 0..1
  // (g is a distance, not a picture of the ruts: it changes evenly from texel to texel, so two ruts a hand wide come out
  // sharp from texels two metres apart.)
  // tr the circuit, o: { edge: [left, right] metres from the centre line to where the turf can begin, posts, stands
  // [[x, z, heading, width, depth]], service [{ pts }], dry 0..1 the venue }
  const DC = 2, SDR = 5;
  function* deadMap(tr, o) {
    const N = tr.N, ds = tr.ds, r = U.rng((tr.def.seed || 7) * 977 + 41), mod = i => ((i % N) + N) % N, M = m => Math.max(1, Math.round(m / ds));
    let x0 = 1e9, z0 = 1e9, x1 = -1e9, z1 = -1e9;
    for (let i = 0; i < N; i++) { const b = Math.max(tr.barr[0][i], tr.barr[1][i], 10); x0 = Math.min(x0, tr.x[i] - b); x1 = Math.max(x1, tr.x[i] + b); z0 = Math.min(z0, tr.y[i] - b); z1 = Math.max(z1, tr.y[i] + b); }
    x0 = Math.floor(x0 - 40); z0 = Math.floor(z0 - 40);
    const W = Math.ceil((x1 + 40 - x0) / DC), H = Math.ceil((z1 + 40 - z0) / DC), T = new Float32Array(W * H), D = new Float32Array(W * H).fill(99), S = new Float32Array(W * H), log = [];
    const tread = (k, a) => { T[k] = 1 - (1 - T[k]) * (1 - Math.max(0, Math.min(1, a))); };
    const cells = (ax, az, bx, bz, m, fn) => {
      const i0 = Math.max(0, Math.floor((Math.min(ax, bx) - m - x0) / DC)), i1 = Math.min(W - 1, Math.ceil((Math.max(ax, bx) + m - x0) / DC)), j0 = Math.max(0, Math.floor((Math.min(az, bz) - m - z0) / DC)), j1 = Math.min(H - 1, Math.ceil((Math.max(az, bz) + m - z0) / DC));
      for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) fn(j * W + i, x0 + (i + 0.5) * DC, z0 + (j + 0.5) * DC);
    };
    // ground trodden round a spot: an uneven oval, worn through in the middle and fading over a couple of metres
    const spot = (x, z, rx, rz, h, a) => { const c = Math.cos(h), s = Math.sin(h), R = Math.max(rx, rz) + 2.5; cells(x, z, x, z, R, (k, px, pz) => { const u = ((px - x) * c + (pz - z) * s) / (rx + 1), v = (-(px - x) * s + (pz - z) * c) / (rz + 1), d = Math.hypot(u, v); if (d < 1.4) tread(k, a * (1 - U.smooth(d / 1.4))); }); };
    // ground trodden along a line [[x, z, strength]], w metres to each side
    const way = (P, w) => {
      const got = new Map();
      for (let q = 0; q + 1 < P.length; q++) { const [ax, az, as] = P[q], [bx, bz, bs] = P[q + 1], L2 = (bx - ax) ** 2 + (bz - az) ** 2 || 1e-6;
        cells(ax, az, bx, bz, w + 1.5, (k, px, pz) => { const t = Math.max(0, Math.min(1, ((px - ax) * (bx - ax) + (pz - az) * (bz - az)) / L2)), d = Math.hypot(px - ax - (bx - ax) * t, pz - az - (bz - az) * t), a = (as + (bs - as) * t) * (1 - U.smooth(Math.max(0, d - w * 0.3) / (w * 0.7 + 1))); if (a > (got.get(k) || 0)) got.set(k, a); }); }
      for (const [k, a] of got) tread(k, a);
    };
    // the two ruts of a car along a line. One car's track never lies over another's: a texel holds one distance
    const ruts = P => {
      for (const [x, z] of P) { let hit = false; cells(x, z, x, z, 1, k => { if (D[k] < 90) hit = true; }); if (hit) return false; }
      for (let q = 0; q + 1 < P.length; q++) { const [ax, az, as] = P[q], [bx, bz, bs] = P[q + 1], tx = bx - ax, tz = bz - az, L = Math.hypot(tx, tz) || 1e-6;
        cells(ax, az, bx, bz, SDR + DC, (k, px, pz) => { const t0 = ((px - ax) * tx + (pz - az) * tz) / (L * L), t = Math.max(0, Math.min(1, t0)); if ((t0 < 0 && q > 0) || (t0 > 1 && q + 2 < P.length)) { if (Math.abs(t0 - t) * L > DC) return; }
          const d = ((px - ax) * -tz + (pz - az) * tx) / L; if (Math.abs(d) > SDR + DC || Math.abs(d) >= Math.abs(D[k])) return; const over = Math.max(0, Math.abs(t0 - t) * L); D[k] = d; S[k] = (as + (bs - as) * t) * (1 - U.smooth(over / 3)); }); }
      return true;
    };
    // a point beside the lap: side 0 or 1, d metres out from where the turf can begin
    const at = (k, sd, d) => { const off = (sd ? 1 : -1) * (o.edge[sd][k] + d); return [tr.x[k] + tr.nx[k] * off, tr.y[k] + tr.ny[k] * off]; };
    const room = (k, sd) => (tr.runT[sd][k] === F1.SURF.GRAVEL ? 0 : tr.barr[sd][k] - o.edge[sd][k]);
    const pit = (k, sd) => !isNaN(tr.pit.off[k]) && sd === (tr.pit.side > 0 ? 1 : 0);
    const amt = 0.8 + 0.2 * o.dry;
    const inPit = (i, n, sd) => { for (let q = 0; q <= n; q += 3) if (pit(mod(i + q), sd)) return true; return false; };
    for (const a of tr.apexes || []) {
      yield 'dead turf';
      const ak = Math.abs(a.k); if (ak < 1 / 450) continue;
      const tight = U.smooth((ak - 1 / 450) / (1 / 60 - 1 / 450)), out = a.k > 0 ? 0 : 1, ins = 1 - out;
      let e = a.i; for (let q = 0; q < M(120) && Math.abs(tr.kap[mod(e)]) > 0.45 * ak; q++) e++;
      // out of the corner: the verge behind the outside edge, worn by every car that uses all the road and a little more
      if (r() < 0.75) { const n = M(18 + 45 * r()), i0 = e - M(20 * r()), top = amt * (0.75 + 0.4 * tight) * (0.6 + 0.6 * r()), P = [], w = 0.7 + 1.5 * r(); let f = r(); for (let q = 0; q <= n; q += M(4)) { const k = mod(i0 + q); f += (r() - 0.5) * 0.7; f = Math.max(0, Math.min(1, f)); const [x, z] = at(k, out, 0.5 + 0.5 * w); P.push([x, z, room(k, out) < 2 || pit(k, out) ? 0 : top * Math.sin(Math.PI * Math.min(1, (q + 1) / (n + 1))) ** 0.6 * (0.35 + 0.65 * f)]); } way(P, w); }
      // one that went further: off the road, along the grass, back on
      if (r() < 0.25 + 0.4 * tight) {
        const n = M(32 + 45 * r()), i0 = e - M(16 * r()), P = []; let lim = 1e9; for (let q = 0; q <= n; q += 2) lim = Math.min(lim, room(mod(i0 + q), out));
        const far = Math.min(1.8 + 3.4 * r(), lim - 1.6), sk = 0.75 + 0.5 * r();
        if (far > 1.3 && !inPit(i0, n, out)) { for (let q = 0; q <= n; q += Math.max(1, M(2.5))) { const t = q / n, [x, z] = at(mod(i0 + q), out, -1.4 + (far + 1.4) * Math.sin(Math.PI * Math.pow(t, sk)) ** 0.85); P.push([x, z, (0.72 + 0.28 * Math.sin(t * 9 + a.i)) * (0.8 + 0.2 * r()) * amt]); } if (ruts(P)) { log.push(['wide', i0, P[P.length >> 1][0], P[P.length >> 1][1]]); way(P.map(q => [q[0], q[1], q[2] * 0.22]), 1.2); } }
      }
      // the inside cut just past the apex
      if (r() < 0.45 + 0.25 * tight) {
        const n = M(12 + 14 * r()), i0 = a.i + M(4 + 8 * r()), P = [], w = 0.4 + 0.5 * r(), top = amt * (0.7 + 0.35 * r());
        for (let q = 0; q <= n; q += M(3)) { const k = mod(i0 + q), t = q / n, [x, z] = at(k, ins, 0.2 + w * Math.sin(Math.PI * t)); P.push([x, z, room(k, ins) < 1.5 || pit(k, ins) ? 0 : top * Math.sin(Math.PI * (0.1 + 0.8 * t)) * (0.7 + 0.3 * r())]); } way(P, w); if (P[P.length >> 1][2] > 0) log.push(['cut', i0, P[P.length >> 1][0], P[P.length >> 1][1]]);
      }
      // now and then a car that did not make it: straight on from where the braking ends, its tracks fading as it slows
      if (ak > 1 / 160 && r() < 0.3) {
        let b = a.i; for (let q = 0; q < M(90) && Math.abs(tr.kap[mod(b)]) > 0.3 * ak; q++) b--;
        const k = mod(b), sg = out ? 1 : -1, an = 0.05 + 0.10 * r(), tx = tr.tx[k], tz = tr.ty[k], nx = tr.nx[k] * sg, nz = tr.ny[k] * sg, [sx, sz] = at(k, out, -1.5), P = [], L = 45 + 50 * r(); let ok = true;
        for (let q = 0; q <= L; q += 4) { const x = sx + (tx * Math.cos(an) + nx * Math.sin(an)) * q, z = sz + (tz * Math.cos(an) + nz * Math.sin(an)) * q; let bi = k, bd = 1e9; for (let g = -4; g < M(L) + 8; g++) { const j = mod(k + g), dd = (tr.x[j] - x) ** 2 + (tr.y[j] - z) ** 2; if (dd < bd) { bd = dd; bi = j; } }
          const lat = ((x - tr.x[bi]) * tr.nx[bi] + (z - tr.y[bi]) * tr.ny[bi]) * sg; if (lat > tr.barr[out][bi] - 1.5) break; if (tr.runT[out][bi] === F1.SURF.GRAVEL) { ok = false; break; } P.push([x, z, amt * (1 - 0.6 * q / L) * (0.75 + 0.25 * r())]); }
        if (ok && P.length > 6 && !pit(k, out) && ruts(P)) log.push(['slide', b, P[P.length >> 1][0], P[P.length >> 1][1]]);
      }
    }
    // ground that has never come back: a handful of places on the lap, by the road where it is run over year after year,
    // several uneven spots running into one another, strongest nowhere in particular
    { const n = 3 + Math.floor(r() * 3 + 3 * o.dry); for (let q = 0, t = 0; q < n && t < 60; t++) { const a = (tr.apexes || [])[Math.floor(r() * (tr.apexes || []).length)]; if (!a) break; const k = mod(a.i + M(-60 + 150 * r())), sd = r() < 0.5 ? 0 : 1, w = room(k, sd); if (w < 4 || pit(k, sd)) continue; q++;
      const d0 = 1 + (Math.min(w, 14) - 2) * r() * r(), sz = 1.2 + 2.6 * r(), h = Math.atan2(tr.ty[k], tr.tx[k]), m = 3 + Math.floor(r() * 4); let [x, z] = at(k, sd, d0); log.push(['bad', k, x, z]);
      for (let g = 0; g < m; g++) { spot(x, z, sz * (0.5 + 1.0 * r()), sz * (0.3 + 0.6 * r()), h + (r() - 0.5) * 1.2, amt * (0.55 + 0.5 * r())); x += Math.cos(h) * (r() - 0.45) * sz * 2.6; z += Math.sin(h) * (r() - 0.45) * sz * 2.6; x += (r() - 0.5) * sz * 1.2; z += (r() - 0.5) * sz * 1.2; } } }
    // the marshals: the ground round their post, and the way they come along the back of the barrier
    yield 'dead turf';
    for (const p of o.posts || []) {
      spot(p.x, p.z, 1.6 + 1.6 * r(), 1.2 + 0.9 * r(), r() * 3.1, 0.95 * (0.7 + 0.3 * amt)); log.push(['post', p.i, p.x, p.z]);
      const k = p.i, sd = (p.x - tr.x[k]) * tr.nx[k] + (p.z - tr.y[k]) * tr.ny[k] > 0 ? 1 : 0, dir = r() < 0.5 ? 1 : -1, n = M(18 + 40 * r()), P = [], b0 = Math.abs((p.x - tr.x[k]) * tr.nx[k] + (p.z - tr.y[k]) * tr.ny[k]) - tr.barr[sd][k]; let w = 0;
      for (let q = 0; q <= n; q += M(4)) { const j = mod(k + dir * q), off = (sd ? 1 : -1) * (tr.barr[sd][j] + b0 + (w += (r() - 0.5) * 0.7)); if (Math.abs(tr.kap[j]) * Math.abs(off) > 0.7) break; P.push([tr.x[j] + tr.nx[j] * off, tr.y[j] + tr.ny[j] * off, amt * (0.75 - 0.6 * q / n) * (0.6 + 0.4 * r())]); } if (P.length > 2) way(P, 0.6);
    }
    // the stands: along their fronts and at their ends, where people stand and queue, in some places and not in others
    for (const [x, z, h, w, d] of o.stands || []) { if (r() < 0.45) continue; const c = Math.cos(h), s = Math.sin(h), u = (r() - 0.5) * w, f = r() < 0.7 ? 1 : -1; spot(x + c * u - s * f * (d / 2 + 1.5 + 2 * r()), z + s * u + c * f * (d / 2 + 1.5 + 2 * r()), 2 + 3.5 * r(), 1 + 1.2 * r(), h, amt * (0.45 + 0.5 * r())); }
    // the service roads' shoulders, where one wheel runs off: a stretch here and there, on one side
    for (const q of o.service || []) { const pt = q.pts; for (let k = 0; k + 2 < pt.length; k++) { if (r() < 0.72) continue; const n = 2 + Math.floor(r() * 4), sg = r() < 0.5 ? 1 : -1, P = []; for (let g = 0; g <= n && k + g + 1 < pt.length; g++) { const [ax, az] = pt[k + g], [bx, bz] = pt[k + g + 1], L = Math.hypot(bx - ax, bz - az) || 1; P.push([ax - (bz - az) / L * sg * 2.7, az + (bx - ax) / L * sg * 2.7, g === 0 || g === n ? 0 : amt * (0.4 + 0.45 * r())]); } if (P.length > 2) way(P, 0.6); k += n; } }
    yield 'dead turf';
    const out = new Uint8Array(W * H * 4);
    for (let k = 0; k < W * H; k++) { out[k * 4] = Math.round(T[k] * 255); out[k * 4 + 1] = Math.round(Math.max(-1, Math.min(1, D[k] / SDR)) * 127 + 128); out[k * 4 + 2] = Math.round(Math.max(0, Math.min(1, S[k])) * (1 - U.smooth((Math.abs(D[k]) - 2.4) / 2)) * 255); // (nought before the distance ends: where it jumps back, the filter would draw a rut of its own)
      out[k * 4 + 3] = 255; }
    return { data: out, W, H, x0, z0, w: W * DC, h: H * DC, log };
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
    const gMask = yield* grassMapG(tr, W2, ext, extra, scn);
    yield 'grass';
    const uniforms = {
      uGMask: { value: gMask },
      uGMaskB: { value: new THREE.Vector4(ext.x0, ext.z0, ext.w, ext.h) },
      uGHeight: { value: heightMap(hg) },
      uGHeightB: { value: new THREE.Vector4(hg.x0 - hg.cell / 2, hg.z0 - hg.cell / 2, hg.nx * hg.cell, hg.nz * hg.cell) },
    };
    const tuft = F1.R3T.photo('grass_tuft', 1, false), grp = new THREE.Group();
    tuft.wrapS = tuft.wrapT = THREE.ClampToEdgeWrapping; tuft.anisotropy = 4;
    grp.userData.parts = RINGS.map((o, k) => {
      const m = new THREE.MeshStandardMaterial({ map: tuft, alphaTest: 0.45, side: THREE.DoubleSide, roughness: F1.R3S.LAWN_ROUGH, metalness: 0, color: '#ffffff' });
      // uGCellO the camera's cell; uGR: x metres to a cell, y the cards' width, z and w the ring's radii; uGFade: over how
      // many metres it comes in at the near one and goes out at the far one
      m.userData.grass = Object.assign({ uGCellO: { value: new THREE.Vector2() }, uGR: { value: new THREE.Vector4(o.cell, o.size, 0, 1) }, uGFade: { value: new THREE.Vector2(1, 1) }, uGTime: { value: 0 } }, uniforms);
      m.userData.wetK = [0.2, 0.25]; // (as the ground: js/render3d.js)
      const mesh = new THREE.Mesh(new THREE.BufferGeometry(), m);
      mesh.frustumCulled = false; mesh.receiveShadow = true; mesh.castShadow = false;
      grp.add(mesh); return mesh;
    });
    setQuality(grp, {});
    return grp;
  }

  // o: { density (share of the clumps, 0.2 to 1), near (m, the detail distance), far (m of grass) }
  function setQuality(grp, o) {
    if (!grp || !grp.userData.parts) return;
    const dens = Math.min(1, Math.max(0.2, o.density || 0.85)), near = Math.max(4, o.near || 13), far = Math.max(8, o.far || 120);
    // (17 m of detail, Ultra: 7.5, 24 and 72 m; a tuft at 72 m is under a pixel tall)
    const r1 = Math.min(near * 0.44, far * 0.5), r2 = Math.min(near * 1.4, far), r3 = Math.min(near * 4.25, far);
    const R = [[0, r1, 0.01, r1 * 0.45], [r1 * 0.55, r2, r1 * 0.45, r2 * 0.35], [r2 * 0.65, r3, r2 * 0.35, r3 * 0.6]];
    grp.userData.parts.forEach((mesh, k) => {
      const [a, b, fi, fo] = R[k], cell = RINGS[k].cell / Math.sqrt(dens), u = mesh.material.userData.grass, key = a + '|' + b + '|' + cell;
      u.uGR.value.set(cell, RINGS[k].size, a, b); u.uGFade.value.set(fi, fo);
      mesh.userData.on = b > a + 1; mesh.visible = mesh.userData.on;
      if (mesh.userData.key === key) return;
      if (mesh.userData.disc) for (const g of mesh.userData.disc.geos) g.dispose();
      mesh.userData.key = key; mesh.userData.disc = disc(a, b, cell); mesh.geometry = mesh.userData.disc.geos[0];
    });
  }

  // keep the clump grids centred on the camera (whole cells) and draw only the sectors in view
  const _v = new THREE.Vector3(), _o = new THREE.Vector3(), CORN = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
  function update(grp, camera, time) {
    if (!grp) return;
    const cam = camera.position || camera;
    let first = 0, num = SECT;
    if (camera.isPerspectiveCamera) {
      // the way across the ground to the four corners of the picture; looking far down (or up) it may hold every way round
      camera.updateMatrixWorld(); const e = camera.matrixWorld.elements; _o.set(e[12], e[13], e[14]);
      const h0 = Math.atan2(-e[10], -e[8]); let lo = 0, hi = 0, all = Math.abs(e[9]) > 0.75;
      for (const [x, y] of CORN) {
        _v.set(x, y, 0.5).unproject(camera).sub(_o).normalize();
        if (Math.abs(_v.y) > 0.9) { all = true; break; }
        let d = Math.atan2(_v.z, _v.x) - h0; d -= Math.round(d / (2 * Math.PI)) * 2 * Math.PI; lo = Math.min(lo, d); hi = Math.max(hi, d);
      }
      if (hi - lo > 4.2) all = true;
      if (!all) { // (a tenth of a turn over, for what stands beside and just behind the camera's foot)
        const s0 = Math.floor(((h0 + lo - 0.16) / (2 * Math.PI) + 0.5) * SECT), s1 = Math.floor(((h0 + hi + 0.16) / (2 * Math.PI) + 0.5) * SECT);
        num = Math.min(SECT, s1 - s0 + 1); first = ((s0 % SECT) + SECT) % SECT;
      }
    }
    for (const mesh of grp.userData.parts) {
      if (!mesh.userData.on) continue;
      const u = mesh.material.userData.grass, c = u.uGR.value.x, D = mesh.userData.disc;
      u.uGCellO.value.set(Math.floor(cam.x / c), Math.floor(cam.z / c)); u.uGTime.value = time;
      const g = D.geos[first]; g.instanceCount = D.start[first + num] - D.start[first]; mesh.geometry = g;
    }
  }

  // shader injection used by F1.R3S.patch when a material carries userData.grass
  const VERT_PARS = () => [
    'attribute vec2 gOff;',
    'uniform vec2 uGCellO; uniform vec4 uGR; uniform vec2 uGFade; uniform float uGTime; uniform sampler2D uGHeight; uniform vec4 uGHeightB;',
    'varying vec3 vGG; varying vec3 vGS; varying vec4 vGD;', // the green, the straw, and: share of straw, height above the sward's foot, the sun's cosine, height up the card
    F1.R3S.LAWN,
    // (of whole cell numbers, which stay exact however far out they are; a sin()-based hash falls apart there)
    'vec3 gHash(vec2 p) { vec3 q = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973)); q += dot(q, q.yxz + 33.33); return fract((q.xxy + q.yzz) * q.zyx); }',
    'bool gOnScreen(vec3 w, float m) { vec4 c = projectionMatrix * viewMatrix * vec4(w, 1.0); if (c.w < -m) return false; float k = c.w + m * 2.0; return abs(c.x) < k * 1.1 && c.y < k * 1.25 && c.y > -k * 1.25; }',
    'float gGroundY(vec2 w) { return texture2D(uGHeight, (w - uGHeightB.xy) / uGHeightB.zw).r; }',
  ].join('\n');
  // Everything is worked out before the normal is (three wants that first): gP the vertex in the world, gN its normal, gUV its
  // place in the atlas. A clump not drawn, off the screen or off the turf is sent off screen whole.
  const VERT = [
    '#include <beginnormal_vertex>',
    '  vec3 gP = vec3(0.0), gN = vec3(0.0, 1.0, 0.0); vec2 gUV = vec2(0.0); bool gCull = true; vGG = vGS = vec3(0.0); vGD = vec4(0.0);',
    '  { vec2 id = uGCellO + gOff; vec3 h0 = gHash(id), h1 = gHash(id + 317.0), h2 = gHash(id + vec2(position.z * 71.0 + 911.0, 53.0));',
    '    vec2 w = (id + 0.5 + (h0.xy - 0.5) * 1.1) * uGR.x; float d = distance(w, cameraPosition.xz);',
    // each clump comes in and goes out at a distance of its own inside the ring's fade, growing and shrinking as it does
    '    float grow = clamp((d - uGR.z) / uGFade.x * 1.8 - h0.z * 0.8, 0.0, 1.0) * clamp((uGR.w - d) / uGFade.y * 1.8 - h0.z * 0.8, 0.0, 1.0);',
    '    if (grow > 0.02 && gOnScreen(vec3(w.x, gGroundY(w), w.y), 0.3 * uGR.y)) {',
    '      vec4 gm = texture2D(uGrassMask, (w - uGrassMaskB.xy) / uGrassMaskB.zw);',
    '      if (gm.r > 0.40 + 0.25 * h1.x) {',
    '        vec3 c = lawnTint(w, cameraPosition); float ring = lawnFeet(c, gm), core = lawnDeadK;',
    '        if (h1.y > 0.12 * lawnDry + 0.45 * core * lawnDry + 0.6 * lawnSoil + 0.35 * lawnRut) {',
    '          gCull = false; vGG = lawnGreen(vec3(0.0571, 0.1078, 0.0191) * c * lawnFar(w, vec3(w.x, gGroundY(w), w.y), cameraPosition, uSunDir) * (0.9 + 0.2 * h1.z)); vGS = lawnGone(vGG);', // (the ground picture's mean colour, tools/grass_pack.py OLD)
    // which tuft: the mown sward's four, fescue in its clumps, the thin one where it is worn, clover, the uncut one at the feet of things
    '          float ty = floor(h2.x * 4.0); ty = lawnFes > 0.5 && h2.y < 0.7 ? 4.0 : ty; ty = lawnClov > 0.5 && h2.y < 0.6 ? 7.0 : ty; ty = h2.y < max(lawnDry - 0.35, 0.7 * core * lawnDry) ? 5.0 : ty; ty = ring > 0.35 + 0.5 * h1.y ? 6.0 : ty;',
    '          float tall = ty == 6.0 ? 1.0 + 0.9 * h2.z * ring : 1.0, H = grow * (0.72 + 0.5 * h1.z) * (0.70 + 0.30 * lawnNz.y) * tall * (1.0 - 0.45 * core * lawnDry) * (1.0 - 0.5 * lawnRut) * mix(0.5, 1.0, smoothstep(0.45, 0.95, gm.r));', // (shorter over the last hand's width before the tarmac)
    // the card: turned at random, leaning out from the clump's middle by up to half its height
    '          float az = 6.2832 * (h0.z + position.z * 0.25 + (h2.x - 0.5) * 0.2), cs = cos(az), sn = sin(az), lean = mix(0.15, 0.75, h2.z);',
    '          vec2 ax = vec2(cs, sn), out2 = vec2(-sn, cs);',
    '          vec2 q = w + ax * position.x * 0.08 * uGR.y * mix(1.0, tall, 0.5) + out2 * (0.24 * uGR.x * h2.y + position.y * lean * 0.08 * H);',
    // wind: gusts roll across the field, with a quicker flutter on top (mown turf hardly stirs)
    '          float gg = 0.5 + 0.5 * sin(dot(w, vec2(0.8, 0.6)) * 0.16 - uGTime * 2.1 + sin(dot(w, vec2(-0.6, 0.8)) * 0.05 + uGTime * 0.3) * 2.4);',
    '          q += vec2(0.8, 0.6) * (gg * 1.2 - 0.3 + 0.25 * sin(uGTime * 3.1 + w.x * 0.7 + w.y * 0.4)) * 0.010 * H * position.y;',
    '          gP = vec3(q.x, gGroundY(q) - 0.003 + 0.08 * H * position.y, q.y);',
    // lit mostly as the ground is (its slope over 4 m), by the way it faces a little
    '          float gy = gGroundY(w), gs2 = 0.25 * mix(0.6, 1.0, smoothstep(0.1, 0.6, uSunDir.y)); gN = normalize(vec3(gs2 * (gy - gGroundY(w + vec2(4.0, 0.0))), 1.0, gs2 * (gy - gGroundY(w + vec2(0.0, 4.0)))) + vec3(out2.x * 0.20 + lawnTilt.x * uSward.z, 0.0, out2.y * 0.20 + lawnTilt.y * uSward.z) * mix(0.3, 1.0, smoothstep(0.1, 0.6, uSunDir.y)));',
    '          float fl = step(0.5, h2.x * 7.0 - floor(h2.x * 7.0)), u = mix(uv.x, 1.0 - uv.x, fl);',
    '          gUV = vec2((mod(ty, 4.0) + mix(0.004, 0.996, u)) / 4.0, (ty < 4.0 ? 0.5 : 0.0) + mix(0.002, 0.49, uv.y));',
    '          vGD = vec4(lawnDry + (h2.y - 0.5) * 0.12, position.y * H / 0.55, uSunDir.y, position.y);',
    '        } } } }',
    '  objectNormal = gN;',
  ].join('\n');
  function patchShader(sh, u) {
    Object.assign(sh.uniforms, u);
    sh.vertexShader = 'uniform vec3 uSunDir;\n' + VERT_PARS() + '\n' + sh.vertexShader
      .replace('#include <beginnormal_vertex>', VERT)
      .replace('#include <begin_vertex>', 'vec3 transformed = gP; vMapUv = gUV;')
      .replace('#include <project_vertex>', '#include <project_vertex>\n  if (gCull) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);');
    sh.fragmentShader = 'varying vec3 vGG; varying vec3 vGS; varying vec4 vGD;\nuniform vec4 uSward; uniform float uGrassHot;\n' + LAWN_SUN() + '\n' + sh.fragmentShader
      .replace('#include <map_fragment>', [
        '  vec4 gT = texture2D(map, vMapUv); if (gT.a < 0.45 || vGD.w < 0.02 + 0.16 * gT.g) discard; diffuseColor.a = 1.0;', // (its foot is lost among the blades of the ground: no straight cut along the card)
        // (how many blades a pixel holds: past a few, their ranks have run together in the atlas's mips)
        '  vec2 gd = max(abs(dFdx(vMapUv)), abs(dFdy(vMapUv))) * vec2(2048.0, 512.0); float gs = smoothstep(3.0, 24.0, max(gd.x, gd.y));',
        '  diffuseColor.rgb = mix(vGG, vGS, clamp((vGD.x - gT.g) / mix(0.22, 1.0, gs) + 0.5, 0.0, 1.0)) * mix(gT.r * 2.5, 1.0, gs * 0.5);'].join('\n'))
      .replace('#include <alphatest_fragment>', '')
      // both faces of a card take its one normal (a flipped back face would go dark)
      .replace('#include <normal_fragment_begin>', '#include <normal_fragment_begin>\n  normal = normalize(vNormal);')
      .replace('#include <lights_fragment_end>', [
        '#include <lights_fragment_end>',
        '  reflectedLight.directSpecular *= 0.06 + 0.5 * diffuseColor.rgb; reflectedLight.indirectSpecular *= 0.15 + 0.6 * diffuseColor.rgb;',
        // the sun in the sward: its foot is in the shade of the blades round it, more the lower the sun, and what it
        // loses there the tips take; then the answer the ground has too (lawnSun), the light through a blade at its tip only
        '  { vec3 gV = normalize(cameraPosition - vFogWorld); float sy = max(uSunDir.y, 0.12), hh = min(vGD.y, 1.0);',
        '    float day = smoothstep(-0.02, 0.1, uSunDir.y); reflectedLight.directDiffuse *= mix(1.0, (1.0 + 0.012 / sy) * exp(-0.16 * (1.0 - hh) / sy), day * (1.0 - uFloodOn));',
        '    reflectedLight.directDiffuse *= mix(1.0, lawnSun(dot(gV, uSunDir), uSunDir.y, (0.45 + 0.45 * gT.b) * hh * (1.0 - uFloodOn)), day); }'].join('\n'));
  }
  // (one function out of the shared block: the fragment stage needs no more of it)
  let _ls = null;
  const LAWN_SUN = () => _ls || (_ls = F1.R3S.LAWN.split('\n').find(l => l.startsWith('float lawnSun(')));

  F1.R3Grass = { deadMap, build, buildG, update, patchShader, setQuality };
})(typeof window !== 'undefined' ? window : globalThis);
