// The circuit's reflection copy: a low-detail stand-in for the scenery, drawn only into the cube the
// cars reflect (js/render3d.js probeStep), as the racing games keep a "reflection LOD" of their
// worlds. The real scenery is a hundred and more draw calls a cube face on a town circuit (it is
// merged circuit-wide per material, so every face sees nearly all of it), and a draw costs some
// 25 us on this engine: six faces a frame of it would halve the frame rate. This copy is a handful
// of draws a face, so the cube can be drawn whole every frame and the reflections on the car move
// with it at the frame rate (a tunnel's lamps slide along the bodywork).
//
// How it is made, once per circuit (and kept in the browser's storage, so a circuit loads it at
// once the next time): every scenery mesh, in world space, is snapped to a grid of cells (1.5 m;
// 1 m on Ultra) and each cell's vertices become one (vertex clustering, Rossignac and Borrel):
// triangles that fall inside a cell vanish, the rest keep the shape at the grid's size. Each vertex
// carries its surface's colour (the material's colour, times its texture's average, worked out on
// the GPU so compressed textures count too, times any vertex colours) and its glow (emissive), and
// the cells average them. Glowing parts (the tunnel's lamps) are snapped to a fine grid of their own
// so they keep their shape. The work is shared out over worker threads. The result is cut into
// tiles of 150 m, so each face of the cube draws only what is in front of it.
//
// It is lit as the scenery is: the sky's light from the circuit's light probe, the sun with the
// shadow from the real shadow maps (drawn that frame), the hemisphere light (the tunnel's lamps
// take it over inside), and the fog. No cars, grass, cut-out fences or glass: the cars are not in
// the reflections (a car's own body would fill its cube), fences would become solid walls.
(function () {
  'use strict';
  const F1 = window.F1 || (window.F1 = {}), THREE = window.THREE;
  if (!THREE) return;
  const VERSION = 5, TILE = 150;

  // ---------- the worker: vertex clustering ----------
  // A job: meshes (local positions, index, world matrix, a colour and glow per mesh, optional
  // vertex colours) and a cell size. Back: one entry per occupied cell (its key and the sums of
  // its vertices' positions, colours and glows, and their number) and the triangles left, as
  // indices into those cells, each once.
  function workerMain(self) {
    let run = null;
    self.onmessage = e => {
      const d = e.data;
      if (d.type === 'start') run = begin(d.cell, d.fringe);
      else if (d.type === 'job') run.job(d.job);
      else if (d.type === 'end') run.end();
    };
    function begin(cell, fringe) {
      const inv = 1 / cell;
      // (fringe: { C, on, k }: outside the C metre squares listed in `on` the grid is k times as coarse; its cells have keys below zero)
      const close = fringe ? new Set(fringe.on) : null, inv2 = fringe ? inv / fringe.k : 0;
      const keys = new Map();
      // per cell: position sum (3), vertex count, colour and glow sums weighted by the area of the
      // triangles touching the cell (3 + 3), that area. (By area, not by vertex: the dense, thin
      // things, painted lines and kerbs, would otherwise outweigh the road they lie on.)
      const W = 11;
      let cap = 1 << 16, n = 0;
      let sums = new Float64Array(cap * W), ck = new Float64Array(cap);
      const cellOf = (x, y, z) => {
        const far = close && !close.has(Math.floor(x / fringe.C) * 65536 + Math.floor(z / fringe.C)), v = far ? inv2 : inv;
        const ix = Math.floor(x * v) + 32768, iz = Math.floor(z * v) + 32768, iy = Math.floor(y * v) + 512;
        const key = far ? -1 - ((ix * 65536 + iz) * 1024 + iy) : (ix * 65536 + iz) * 1024 + iy;
        let i = keys.get(key);
        if (i === undefined) {
          i = n++;
          if (i >= cap) { cap *= 2; const s2 = new Float64Array(cap * W); s2.set(sums); sums = s2; const k2 = new Float64Array(cap); k2.set(ck); ck = k2; }
          keys.set(key, i); ck[i] = key;
        }
        const o = i * W;
        sums[o] += x; sums[o + 1] += y; sums[o + 2] += z; sums[o + 3] += 1;
        return i;
      };
      const paint = (i, A, r, g, b, er, eg, eb) => {
        const o = i * W;
        sums[o + 4] += A * r; sums[o + 5] += A * g; sums[o + 6] += A * b; sums[o + 7] += A * er; sums[o + 8] += A * eg; sums[o + 9] += A * eb; sums[o + 10] += A;
      };
      // triangles, each once whatever its winding (open addressing on the sorted cell triple)
      let tcap = 1 << 18, tn = 0, tab = new Int32Array(tcap * 3).fill(-1), tris = new Int32Array(tcap * 3), tri = 0;
      const grow = () => {
        const old = tab, oc = tcap; tcap *= 2; tab = new Int32Array(tcap * 3).fill(-1);
        for (let s = 0; s < oc; s++) { if (old[s * 3] < 0) continue; put(old[s * 3], old[s * 3 + 1], old[s * 3 + 2]); }
        const t2 = new Int32Array(tcap * 3); t2.set(tris); tris = t2;
      };
      const put = (a, b, c) => {
        let h = (Math.imul(a, 73856093) ^ Math.imul(b, 19349663) ^ Math.imul(c, 83492791)) >>> 0, m = tcap - 1, s = h & m;
        for (;;) {
          const q = s * 3;
          if (tab[q] < 0) { tab[q] = a; tab[q + 1] = b; tab[q + 2] = c; return true; }
          if (tab[q] === a && tab[q + 1] === b && tab[q + 2] === c) return false;
          s = (s + 1) & m;
        }
      };
      let vbuf = new Int32Array(1 << 16), wp = new Float32Array(3 << 16), wc = new Float32Array(3 << 16);
      const job = J => {
        const P = J.pos, M = J.m, vc = J.vcol, vs = J.vstride || 3, cnt = P.length / 3;
        if (vbuf.length < cnt) { vbuf = new Int32Array(cnt); wp = new Float32Array(cnt * 3); wc = new Float32Array(cnt * 3); }
        const [r0, g0, b0] = J.col, [er, eg, eb] = J.em;
        const inst = J.inst || null, ni = inst ? inst.length / 16 : 1;
        const I = J.idx, a0 = J.range ? J.range[0] : 0, a1 = J.range ? Math.min(J.range[0] + J.range[1], I ? I.length : cnt) : (I ? I.length : cnt);
        for (let k = 0; k < ni; k++) {
          // the world matrix, times this instance's own
          let m = M;
          if (inst) {
            const A = M, B = inst, o = k * 16, C = new Float64Array(16);
            for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) C[j * 4 + i] = A[i] * B[o + j * 4] + A[4 + i] * B[o + j * 4 + 1] + A[8 + i] * B[o + j * 4 + 2] + A[12 + i] * B[o + j * 4 + 3];
            m = C;
          }
          const ic = J.icol ? J.icol.subarray(k * 3, k * 3 + 3) : null;
          for (let v = 0; v < cnt; v++) {
            const x = P[v * 3], y = P[v * 3 + 1], z = P[v * 3 + 2];
            const wx = m[0] * x + m[4] * y + m[8] * z + m[12], wy = m[1] * x + m[5] * y + m[9] * z + m[13], wz = m[2] * x + m[6] * y + m[10] * z + m[14];
            wp[v * 3] = wx; wp[v * 3 + 1] = wy; wp[v * 3 + 2] = wz;
            let r = r0, g = g0, b = b0;
            if (vc) { r *= vc[v * vs]; g *= vc[v * vs + 1]; b *= vc[v * vs + 2]; }
            if (ic) { r *= ic[0]; g *= ic[1]; b *= ic[2]; }
            wc[v * 3] = r; wc[v * 3 + 1] = g; wc[v * 3 + 2] = b;
            vbuf[v] = cellOf(wx, wy, wz);
          }
          for (let t = a0; t + 2 < a1; t += 3) {
            const i0 = I ? I[t] : t, i1 = I ? I[t + 1] : t + 1, i2 = I ? I[t + 2] : t + 2;
            const ux = wp[i1 * 3] - wp[i0 * 3], uy = wp[i1 * 3 + 1] - wp[i0 * 3 + 1], uz = wp[i1 * 3 + 2] - wp[i0 * 3 + 2];
            const qx = wp[i2 * 3] - wp[i0 * 3], qy = wp[i2 * 3 + 1] - wp[i0 * 3 + 1], qz = wp[i2 * 3 + 2] - wp[i0 * 3 + 2];
            const cx = uy * qz - uz * qy, cy = uz * qx - ux * qz, cz = ux * qy - uy * qx, A = 0.5 * Math.sqrt(cx * cx + cy * cy + cz * cz);
            const a = vbuf[i0], b = vbuf[i1], c = vbuf[i2];
            if (A > 0) {
              const r = (wc[i0 * 3] + wc[i1 * 3] + wc[i2 * 3]) / 3, g = (wc[i0 * 3 + 1] + wc[i1 * 3 + 1] + wc[i2 * 3 + 1]) / 3, bl = (wc[i0 * 3 + 2] + wc[i1 * 3 + 2] + wc[i2 * 3 + 2]) / 3;
              paint(a, A, r, g, bl, er, eg, eb);
              if (b !== a) paint(b, A, r, g, bl, er, eg, eb);
              if (c !== a && c !== b) paint(c, A, r, g, bl, er, eg, eb);
            }
            if (a === b || b === c || a === c) continue;
            let s0 = a, s1 = b, s2 = c, w;
            if (s0 > s1) { w = s0; s0 = s1; s1 = w; } if (s1 > s2) { w = s1; s1 = s2; s2 = w; } if (s0 > s1) { w = s0; s0 = s1; s1 = w; }
            if (!put(s0, s1, s2)) continue;
            if (++tn * 2 > tcap) grow();
            if ((tri + 1) * 3 > tris.length) { const t2 = new Int32Array(tris.length * 2); t2.set(tris); tris = t2; }
            tris[tri * 3] = a; tris[tri * 3 + 1] = b; tris[tri * 3 + 2] = c; tri++;
          }
        }
      };
      const end = () => {
        const outK = ck.slice(0, n), outS = new Float32Array(n * W), outT = tris.slice(0, tri * 3);
        for (let i = 0; i < n * W; i++) outS[i] = sums[i];
        self.postMessage({ keys: outK, sums: outS, tris: outT }, [outK.buffer, outS.buffer, outT.buffer]);
      };
      return { job, end };
    }
  }
  let wurl = null;
  const workerUrl = () => wurl || (wurl = URL.createObjectURL(new Blob(['(' + workerMain.toString() + ')(self);'], { type: 'text/javascript' })));
  // (each mesh its own message, with a pause for the page between: handing a mesh over copies it,
  // and the scenery is tens of millions of vertices)
  function runJobs(jobs, cell, onDone, pause, fringe) {
    return new Promise((res, rej) => {
      let w;
      try { w = new Worker(workerUrl()); } catch (e) { rej(e); return; }
      w.onmessage = e => { w.terminate(); if (onDone) onDone(); res(e.data); };
      w.onerror = e => { w.terminate(); rej(e); };
      w.postMessage({ type: 'start', cell, fringe });
      (async () => {
        for (const job of jobs) { w.postMessage({ type: 'job', job: job.make ? job.make() : job }); await pause(); }
        w.postMessage({ type: 'end' });
      })().catch(rej);
    });
  }
  // a pause for the page once a slice of main-thread work has run on long enough
  function pacer(ms) {
    let t = performance.now();
    return async () => { if (performance.now() - t < ms) return; await new Promise(r => F1.U.later(r, 0)); t = performance.now(); };
  }

  // ---------- a texture's average colour, on the GPU ----------
  let avgRig = null;
  // (the colour averaged over the texels' coverage, alpha the coverage: 2026-12-21, a cut-out's clear texels, often
  // white in a foliage atlas, went into the plain average, and the copy's crowns stood as pale grey-white blocks, seen
  // sharp in the new rear-view mirrors)
  function texAverage(renderer, tex) {
    if (!avgRig) {
      const m = new THREE.ShaderMaterial({
        uniforms: { t: { value: null } }, depthTest: false, depthWrite: false,
        vertexShader: 'void main() { gl_Position = vec4(position.xy, 0.0, 1.0); }',
        fragmentShader: 'uniform sampler2D t; void main() { vec4 s = vec4(0.0); for (int i = 0; i < 16; i++) for (int j = 0; j < 16; j++) { vec4 c = texture2D(t, (vec2(i, j) + 0.5) / 16.0); s += vec4(c.rgb * c.a, c.a); } gl_FragColor = vec4(s.rgb / max(s.a, 1e-4), s.a / 256.0); }',
      });
      const sc = new THREE.Scene(), q = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), m); q.frustumCulled = false; sc.add(q);
      avgRig = { m, sc, cam: new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1), rt: new THREE.WebGLRenderTarget(1, 1, { type: THREE.FloatType }), buf: new Float32Array(4), cache: new WeakMap() };
    }
    if (avgRig.cache.has(tex)) return avgRig.cache.get(tex);
    let out = [1, 1, 1, 1];
    try {
      avgRig.m.uniforms.t.value = tex;
      const prev = renderer.getRenderTarget();
      renderer.setRenderTarget(avgRig.rt); renderer.render(avgRig.sc, avgRig.cam); renderer.setRenderTarget(prev);
      renderer.readRenderTargetPixels(avgRig.rt, 0, 0, 1, 1, avgRig.buf);
      out = [avgRig.buf[0], avgRig.buf[1], avgRig.buf[2], avgRig.buf[3]];
      if (!(out[0] >= 0) || out.some(v => !isFinite(v))) out = [1, 1, 1, 1];
    } catch (e) { /* unreadable: plain white */ }
    avgRig.cache.set(tex, out);
    return out;
  }
  // a material's colour and glow (linear), or null to leave its mesh out
  function surfaceOf(renderer, mt, instanced) {
    if (!mt || mt.visible === false || mt.transparent || mt.colorWrite === false) return null;
    let col = [0.3, 0.3, 0.3], alpha = 1;
    if (mt.color && mt.color.isColor) col = [mt.color.r, mt.color.g, mt.color.b];
    else if (mt.uniforms && mt.uniforms.diffuse && mt.uniforms.diffuse.value && mt.uniforms.diffuse.value.isColor) { const c = mt.uniforms.diffuse.value; col = [c.r, c.g, c.b]; }
    else if (mt.isShaderMaterial) col = [0.09, 0.09, 0.09]; // (the road and its kin: dark asphalt grey)
    const map = mt.map || (mt.uniforms && mt.uniforms.map && mt.uniforms.map.value);
    if (map && map.isTexture) { const a = texAverage(renderer, map); col = [col[0] * a[0], col[1] * a[1], col[2] * a[2]]; alpha = a[3]; }
    // (the EZ trees' impostors keep their picture in uniforms of their own, with no map: the copy took them for plain
    // white and the far woods stood as white blocks in the rear-view mirrors; they get the leaf atlas's colour)
    else if (/^eztree/.test((mt.userData && mt.userData.patchKey) || '')) {
      const E = F1.R3EzTree, nm = E && E.material ? E.material('near') : null;
      if (nm && nm.map && nm.map.isTexture) { const a = texAverage(renderer, nm.map); col = [col[0] * a[0], col[1] * a[1], col[2] * a[2]]; } else col = [0.1, 0.14, 0.06];
    }
    // cut-outs: dense ones (foliage) stay as blobs; sparse ones (fences, nets) would become walls
    if ((mt.alphaTest > 0 || mt.alphaToCoverage) && !instanced && alpha < 0.55) return null;
    let em = [0, 0, 0];
    if (mt.emissive && mt.emissive.isColor) {
      const k = mt.emissiveIntensity != null ? mt.emissiveIntensity : 1;
      em = [mt.emissive.r * k, mt.emissive.g * k, mt.emissive.b * k];
      if (mt.emissiveMap) { const a = texAverage(renderer, mt.emissiveMap); em = [em[0] * a[0], em[1] * a[1], em[2] * a[2]]; }
    }
    return { col, em, glow: em[0] + em[1] + em[2] > 0.5 };
  }
  const posArray = A => {
    if (!A) return null;
    if (!A.isInterleavedBufferAttribute && A.array instanceof Float32Array && A.itemSize === 3 && !A.normalized) return A.array;
    const n = A.count, o = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) { o[i * 3] = A.getX(i); o[i * 3 + 1] = A.getY(i); o[i * 3 + 2] = A.getZ(i); }
    return o;
  };
  const colArray = A => {
    if (!A) return null;
    const n = A.count, o = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) { o[i * 3] = A.getX(i); o[i * 3 + 1] = A.getY(i); o[i * 3 + 2] = A.getZ(i); }
    return o;
  };

  // (js/r3-city.js: the walls' own reflectance, its root in bytes; the windows and shaded recesses take a quarter off)
  const cityCol = B => { const n = B.length / 4, o = new Float32Array(n * 3); for (let i = 0; i < n; i++) for (let c = 0; c < 3; c++) { const v = B[i * 4 + c] / 255; o[i * 3 + c] = v * v * 0.72; } return o; };

  // ---------- building ----------
  // root: the circuit's scenery; skip(o): objects to leave out (the grass); onProgress(0..1)
  // near(x, z): whether a point is close enough to the circuit to show in a reflection
  // fringe: where the grid may be coarser (see begin above); none: one grid for all, as it always was
  async function build(renderer, root, cell, skip, onProgress, near, fringe) {
    const t0 = performance.now(), pause = pacer(8);
    root.updateMatrixWorld(true);
    const coarse = [], fine = [];
    let verts = 0;
    const meshes = [];
    root.traverse(o => { if (o.isMesh && o.geometry && !(skip && skip(o))) meshes.push(o); });
    for (const o of meshes) {
      await pause();
      // (in the scene as drawn: layer 0, and not hidden for good; the far scenery that hides by
      // distance is hidden only for now)
      if (!o.layers.isEnabled(0)) continue;
      if (!standsThere(o, root)) continue;
      const g = o.geometry, PA = g.attributes.position;
      if (!PA || PA.count < 3) continue;
      if (g.isInstancedBufferGeometry) {
        // trees (js/r3-trees.js: a card per tree, placed by tPos = x, ground, z, height): each a
        // crown of its leaves' colour, a double pyramid over the trunk's height. Other geometry
        // placed by attributes of its own is left out.
        const tp = g.attributes.tPos, mt = Array.isArray(o.material) ? o.material[0] : o.material;
        if (!tp || !mt) continue;
        const a = mt.map ? texAverage(renderer, mt.map) : [0.1, 0.14, 0.06, 1], k = 1; // (texAverage weighs by alpha: the leaves' own colour)
        const col = [Math.min(1, a[0] * k), Math.min(1, a[1] * k), Math.min(1, a[2] * k)], nT = Math.min(tp.count, g.instanceCount || tp.count);
        const job = { size: nT * 6, make: () => {
          const P = new Float32Array(nT * 18), I = new Uint32Array(nT * 24);
          for (let t = 0; t < nT; t++) {
            const x = tp.getX(t), y = tp.getY(t), z = tp.getZ(t), h = tp.getW(t), r = h * 0.32, cy = y + h * 0.62, o6 = t * 6;
            const V = [[x, cy + h * 0.38, z], [x, y + h * 0.25, z], [x + r, cy, z], [x - r, cy, z], [x, cy, z + r], [x, cy, z - r]];
            V.forEach((v, j) => P.set(v, (o6 + j) * 3));
            [[0, 2, 4], [0, 4, 3], [0, 3, 5], [0, 5, 2], [1, 4, 2], [1, 3, 4], [1, 5, 3], [1, 2, 5]].forEach((f, j) => I.set([o6 + f[0], o6 + f[1], o6 + f[2]], t * 24 + j * 3));
          }
          return { pos: P, idx: I, m: Float64Array.of(1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1), col, em: [0, 0, 0], vcol: null, vstride: 3, range: null };
        } };
        verts += job.size; coarse.push(job);
        continue;
      }
      const mats = Array.isArray(o.material) ? o.material : [o.material];
      const groups = Array.isArray(o.material) && g.groups.length ? g.groups : [{ start: g.drawRange.start, count: g.drawRange.count, materialIndex: 0 }];
      const idx = g.index ? g.index.array : null;
      for (const gr of groups) {
        const s = surfaceOf(renderer, mats[gr.materialIndex || 0], !!o.isInstancedMesh);
        if (!s) continue;
        // (the arrays are gathered as each mesh goes to its worker, not all at once)
        const mt = mats[gr.materialIndex || 0], range = [gr.start || 0, isFinite(gr.count) ? gr.count : Infinity];
        const job = { size: PA.count * (o.isInstancedMesh ? o.count : 1), make: () => {
          const J = { pos: posArray(PA), idx, m: Float64Array.from(o.matrixWorld.elements), col: s.col, em: s.em,
            vcol: o.userData.city && g.attributes.cT ? cityCol(g.attributes.cT.array) : mt.vertexColors && g.attributes.color ? colArray(g.attributes.color) : null, vstride: 3, range };
          if (o.isInstancedMesh) {
            J.inst = Float64Array.from(o.instanceMatrix.array.subarray(0, o.count * 16));
            if (o.instanceColor) J.icol = Float32Array.from(o.instanceColor.array.subarray(0, o.count * 3));
          }
          return J;
        } };
        verts += job.size;
        (s.glow ? fine : coarse).push(job);
      }
    }
    if (onProgress) onProgress(0.1);
    // shared out by size over the workers (each its own grid of the same cells; merged below)
    const N = Math.max(1, Math.min(6, (navigator.hardwareConcurrency || 4) - 1));
    const bins = Array.from({ length: N }, () => ({ jobs: [], n: 0 }));
    const size = j => j.size;
    coarse.sort((a, b) => size(b) - size(a));
    for (const j of coarse) { const b = bins.reduce((x, y) => (y.n < x.n ? y : x)); b.jobs.push(j); b.n += size(j); }
    let done = 0;
    const total = bins.filter(b => b.jobs.length).length + (fine.length ? 1 : 0);
    const tick = () => { done++; if (onProgress) onProgress(0.1 + 0.75 * done / Math.max(1, total)); };
    const parts = await Promise.all(bins.filter(b => b.jobs.length).map(b => runJobs(b.jobs, cell, tick, pause, fringe)).concat(fine.length ? [runJobs(fine, 0.15, tick, pause).then(r => Object.assign(r, { fine: true }))] : []));
    // merge: the same cell from two workers becomes one vertex (the fine grid's cells stay apart)
    const ids = new Map();
    let n = 0;
    for (const r of parts) n += r.keys.length;
    const SW = 11, S = new Float64Array(n * SW);
    const remaps = [];
    for (const r of parts) {
      const map = new Int32Array(r.keys.length);
      for (let i = 0; i < r.keys.length; i++) {
        if ((i & 16383) === 0) await pause();
        let gid = r.fine ? undefined : ids.get(r.keys[i]);
        if (gid === undefined) { gid = ids.size; ids.set(r.fine ? 'f' + i : r.keys[i], gid); }
        map[i] = gid;
        for (let k = 0; k < SW; k++) S[gid * SW + k] += r.sums[i * SW + k];
      }
      remaps.push(map);
    }
    const V = ids.size, pos = new Float32Array(V * 3), col = new Float32Array(V * 3), em = new Float32Array(V * 3);
    for (let i = 0; i < V; i++) {
      const o = i * SW, c = S[o + 3] || 1, A = S[o + 10];
      for (let k = 0; k < 3; k++) { pos[i * 3 + k] = S[o + k] / c; col[i * 3 + k] = A > 0 ? S[o + 4 + k] / A : 0.3; em[i * 3 + k] = A > 0 ? S[o + 7 + k] / A : 0; }
    }
    let T = 0;
    for (const r of parts) T += r.tris.length / 3;
    const tri = new Uint32Array(T * 3);
    let t = 0;
    parts.forEach((r, k) => { const mp = remaps[k], R = r.tris; for (let i = 0; i < R.length; i++) tri[t++] = mp[R[i]]; });
    if (onProgress) onProgress(0.9);
    const out = await tiles(pos, col, em, tri, near, pause);
    let kept = 0; for (const t of out.tiles) kept += t.idx.length / 3;
    out.stats = { srcVerts: verts, verts: V, tris: kept, ms: Math.round(performance.now() - t0), tiles: out.tiles.length, cell };
    if (onProgress) onProgress(1);
    return out;
  }
  // cut into tiles by triangle centre, each tile its own small indexed mesh, with smooth normals
  async function tiles(pos, col, em, tri, near, pause) {
    const by = new Map(), T = tri.length / 3;
    for (let t = 0; t < T; t++) {
      if ((t & 16383) === 0) await pause();
      const a = tri[t * 3], b = tri[t * 3 + 1], c = tri[t * 3 + 2];
      const x = (pos[a * 3] + pos[b * 3] + pos[c * 3]) / 3, z = (pos[a * 3 + 2] + pos[b * 3 + 2] + pos[c * 3 + 2]) / 3;
      if (near && !near(x, z)) continue; // (the backdrop, terrain and sea far off: the fog and the sky have them)
      const key = Math.floor(x / TILE) * 100000 + Math.floor(z / TILE);
      let L = by.get(key);
      if (!L) by.set(key, (L = []));
      L.push(t);
    }
    const out = [];
    for (const L of by.values()) {
      await pause();
      const map = new Map(), P = [], C = [], E = [], I = new Uint32Array(L.length * 3);
      let k = 0;
      for (const t of L) for (let j = 0; j < 3; j++) {
        const v = tri[t * 3 + j];
        let w = map.get(v);
        if (w === undefined) { w = map.size; map.set(v, w); P.push(pos[v * 3], pos[v * 3 + 1], pos[v * 3 + 2]); C.push(col[v * 3], col[v * 3 + 1], col[v * 3 + 2]); E.push(em[v * 3], em[v * 3 + 1], em[v * 3 + 2]); }
        I[k++] = w;
      }
      out.push({ pos: new Float32Array(P), col: new Float32Array(C), em: new Float32Array(E), idx: I });
    }
    return { v: VERSION, tiles: out };
  }

  // ---------- the browser's storage ----------
  const DB = 'slip-reflect', STORE = 'copies';
  function db() {
    return new Promise((res, rej) => {
      let q;
      try { q = indexedDB.open(DB, 1); } catch (e) { rej(e); return; }
      q.onupgradeneeded = () => q.result.createObjectStore(STORE);
      q.onsuccess = () => res(q.result); q.onerror = () => rej(q.error);
    });
  }
  // A copy is some 20 MB of arrays. Written as one record it was copied whole on the page's own
  // thread at the moment the race began (up to 0.8 s of stall the first time a circuit loaded). So
  // it is kept as a small header and one record per tile, each tile copied in its own task.
  async function load(key) {
    try {
      const d = await db();
      const get = k => new Promise(res => { const q = d.transaction(STORE).objectStore(STORE).get(k); q.onsuccess = () => res(q.result || null); q.onerror = () => res(null); });
      const head = await get(key);
      if (!head || head.v !== VERSION || !(head.n > 0)) return null;
      const tiles = await Promise.all(Array.from({ length: head.n }, (_, i) => get(key + '#' + i)));
      if (tiles.some(t => !t)) return null; // (a save that was cut short: built again)
      return { v: head.v, stats: head.stats, tiles };
    } catch (e) { return null; }
  }
  async function save(key, data) {
    try {
      const d = await db(), track = key.split('|')[0];
      // One transaction, so a copy is stored whole or not at all (a page closed halfway used to
      // leave tiles without their header, and the next run deleted them and built it all again).
      // Each tile is put from the previous put's success callback: every structured copy is its
      // own short task on this thread, and the transaction stays open across them.
      await new Promise(res => {
        const tx = d.transaction(STORE, 'readwrite'), st = tx.objectStore(STORE);
        tx.oncomplete = res; tx.onerror = res; tx.onabort = res;
        let i = 0;
        const next = () => {
          if (i < data.tiles.length) { const q = st.put(data.tiles[i], key + '#' + i); i++; q.onsuccess = next; return; }
          st.put({ v: data.v, n: data.tiles.length, stats: data.stats || null }, key);
        };
        // (one copy per circuit: an older build's, or another level's, goes first)
        const c = st.openKeyCursor();
        c.onsuccess = () => { const cur = c.result; if (!cur) { next(); return; } const k = String(cur.key); if (k.split('|')[0] === track && k !== key && !k.startsWith(key + '#')) st.delete(cur.key); cur.continue(); };
      });
    } catch (e) { /* no storage: built again next time */ }
  }

  // ---------- drawing it ----------
  // The scenery itself, for the pictures the cars mirror where there is no live cube (js/r3-mirrors.js): a few cubes drawn once
  // while a circuit loads are not worth a copy of their own, so every mesh is drawn as it stands, by the copy's light, in its
  // surface's one colour. Trees as the copy has them. The geometry belongs to the scenery and is never let go here; what is
  // made here is (userData.free).
  // a double pyramid over the trunk's height
  const CROWN = [[0, 1, 0], [0, 0.25, 0], [1, 0.62, 0], [-1, 0.62, 0], [0, 0.62, 1], [0, 0.62, -1]];
  const CROWN_FACES = [0, 2, 4, 0, 4, 3, 0, 3, 5, 0, 5, 2, 1, 4, 2, 1, 3, 4, 1, 5, 3, 1, 2, 5];
  const BLACK = [0, 0, 0], WHITE = [1, 1, 1];
  const COLOUR_FROM = { corners: 1, city: 2 }; // uCol.w: where a mesh has its colours, else its surface's one
  class PlainScenery {
    // base: the copy's material, whose uniforms all of the materials here share
    constructor(renderer, base) {
      this.renderer = renderer;
      this.base = base;
      this.scene = new THREE.Scene();
      this.scene.matrixAutoUpdate = false;
      this.materials = new Map();
      this.hidden = new THREE.MeshBasicMaterial({ visible: false });
      this.made = [this.hidden];
      this.scene.userData.free = () => { for (const x of this.made) x.dispose(); };
    }
    // One material for each surface that looks different. cutout: the map whose holes are cut out
    materialFor(colour, glow, kind, cutout) {
      const { base, materials } = this;
      const key = [kind, cutout ? cutout.uuid : '', colour.map(v => v.toFixed(3)), glow.map(v => v.toFixed(2))].join('|');
      if (materials.has(key)) return materials.get(key);
      const defines = Object.assign({ R3_ONE: 1 }, base.defines), uniforms = Object.assign({}, base.uniforms);
      uniforms.uCol = { value: new THREE.Vector4(colour[0], colour[1], colour[2], COLOUR_FROM[kind] || 0) };
      uniforms.uEm = { value: new THREE.Vector3(...glow) };
      if (kind === 'crown') defines.R3_CROWN = 1;
      if (kind === 'treePicture') {
        defines.R3_IMP = 1;
        uniforms.uImpA = F1.R3EzTree.IMPU.uImpA;
        uniforms.uImpG = F1.R3EzTree.IMPU.uImpG;
      }
      if (cutout) {
        defines.R3_CUT = 1;
        uniforms.uCut = { value: cutout };
        uniforms.uCutM = { value: cutout.matrix || new THREE.Matrix3() };
      }
      const material = new THREE.ShaderMaterial(
        { side: THREE.DoubleSide, defines, uniforms, vertexShader: base.vertexShader, fragmentShader: base.fragmentShader }
      );
      materials.set(key, material);
      this.made.push(material);
      return material;
    }
    materialLike(material, mesh) {
      const surface = surfaceOf(this.renderer, material, !!mesh.isInstancedMesh), has = mesh.geometry.attributes;
      if (!surface) return this.hidden;
      const kind = mesh.userData.city && has.cT ? 'city' : material.vertexColors && has.color ? 'corners' : 'one';
      const holes = (material.alphaTest > 0 || material.alphaToCoverage) && material.map && material.map.isTexture && has.uv;
      return this.materialFor(surface.col, surface.em, kind, holes ? material.map : null);
    }
    put(mesh, at) {
      mesh.matrixAutoUpdate = false;
      mesh.matrix.copy(at.matrixWorld);
      mesh.matrixWorld.copy(at.matrixWorld);
      this.scene.add(mesh);
    }
    // the trees drawn as a card each (js/r3-trees.js), as crowns of their leaves' colour
    putCrowns(o, material) {
      const trees = o.geometry.attributes.tPos;
      if (!trees || !material) return;
      const geometry = crownGeometry(trees, Math.min(trees.count, o.geometry.instanceCount || trees.count));
      const leaves = material.map ? texAverage(this.renderer, material.map).slice(0, 3) : BARE_LEAVES;
      const mesh = new THREE.Mesh(geometry, this.materialFor(leaves, BLACK, 'crown', null));
      this.made.push(geometry);
      mesh.userData.crown = true;
      this.put(mesh, o);
    }
    putMesh(o, material) {
      const { geometry } = o;
      let mesh;
      if (o.isInstancedMesh) {
        mesh = new THREE.InstancedMesh(geometry, material, 0);
        mesh.count = o.count;
        mesh.instanceMatrix = o.instanceMatrix;
        if (o.instanceColor) mesh.instanceColor = o.instanceColor;
        if (o.boundingSphere) mesh.boundingSphere = o.boundingSphere;
      } else mesh = new THREE.Mesh(geometry, material);
      this.put(mesh, o);
      return mesh;
    }
    // The modelled trees (js/r3-eztree.js) near the view's camera are filled anew as it moves: here every tree is its picture, as
    // it is for the view from afar, turned to the cube. (The mesh's own corners are a square twice as wide as the tree is high:
    // drawn as it stands it walled the road in, dark and green)
    putTreePictures(o) {
      if (!o.geometry.attributes.aImp || !F1.R3EzTree.IMPU.uImpA.value) return;
      const mesh = this.putMesh(o, this.materialFor(WHITE, BLACK, 'treePicture', null));
      mesh.userData.crown = true;
      mesh.frustumCulled = false;
    }
    // a mesh of the scenery: trees as crowns or pictures, everything else as it stands
    take(o) {
      const materials = [].concat(o.material), first = materials[0];
      if (o.geometry.isInstancedBufferGeometry) {
        this.putCrowns(o, first);
        return;
      }
      const tree = /^eztree_(.*)/.exec(first && first.userData.patchKey || '');
      if (tree && tree[1] === 'imp') {
        this.putTreePictures(o);
        return;
      }
      if (tree && tree[1] !== 'far') return;
      const alike = materials.map(m => this.materialLike(m, o));
      if (alike.some(m => m !== this.hidden)) this.putMesh(o, Array.isArray(o.material) ? alike : alike[0]);
    }
  }
  function direct(renderer, root, skip, base) {
    const plain = new PlainScenery(renderer, base);
    root.updateMatrixWorld(true);
    root.traverse(o => {
      const position = o.isMesh && o.geometry && o.geometry.attributes.position;
      if (!position || position.count < 3 || !o.layers.isEnabled(0) || skip(o) || !standsThere(o, root)) return;
      plain.take(o);
    });
    return plain.scene;
  }
  const BARE_LEAVES = [0.1, 0.14, 0.06]; // (a tree without a picture)
  function crownGeometry(trees, n) {
    const placed = new Float32Array(n * 4), box = new THREE.Box3(), foot = new THREE.Vector3(), g = new THREE.InstancedBufferGeometry();
    for (let i = 0; i < n; i++) {
      const height = trees.getW(i);
      foot.set(trees.getX(i), trees.getY(i), trees.getZ(i));
      placed.set([foot.x, foot.y, foot.z, height], i * 4);
      box.expandByPoint(foot.clone().addScalar(height)).expandByPoint(foot.set(foot.x - height, foot.y, foot.z - height));
    }
    g.setAttribute('position', new THREE.Float32BufferAttribute(CROWN.flat(), 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(CROWN.flatMap(([x, y, z]) => [x, (y - 0.62) * 2, z]), 3));
    g.setAttribute('tPos', new THREE.InstancedBufferAttribute(placed, 4));
    g.setIndex(CROWN_FACES);
    g.instanceCount = n;
    g.boundingSphere = box.getBoundingSphere(new THREE.Sphere());
    return g;
  }
  // Whether a mesh is part of the scenery now: not where it or what it hangs on is hidden, unless only for its distance (far) or
  // because a merged mesh draws it (impStand)
  function standsThere(o, root) {
    if (o.userData.far) return true;
    for (let p = o; p && p !== root; p = p.parent) if (p.visible === false && !p.userData.far && !p.userData.impStand) return false;
    return true;
  }

  // The copy's shaders. Between the two parts of the pixel's comes three.js's own reading of a filtered cube
  const VERTEX = [
    // (R3_ONE: the scenery's own meshes, see direct above; uCol.w 1 by its corners' colours, 2 a town's walls, as cityCol has them)
    '#ifdef R3_ONE',
    '#ifdef R3_IMP', 'attribute vec4 aImp; uniform vec3 uImpG; varying vec2 vCut;', '#endif', '#ifdef R3_CUT',
    'uniform mat3 uCutM; varying vec2 vCut;', '#endif',
    'attribute vec3 color; attribute vec4 cT; attribute vec4 tPos; uniform vec4 uCol; uniform vec3 uEm;',
    'varying vec3 vCol; varying vec3 vEm; varying vec3 vW; varying vec3 vN;',
    'void main() { vCol = uCol.rgb; if (uCol.w > 1.5) vCol *= cT.rgb * cT.rgb * 0.72; else if (uCol.w > 0.5) vCol *= color; vEm = uEm;',
    '#ifdef USE_INSTANCING_COLOR', '  vCol *= instanceColor;', '#endif',
    '  mat4 M = modelMatrix;',
    '#ifdef USE_INSTANCING', '  M = modelMatrix * instanceMatrix;', '#endif',
    '#ifdef R3_IMP',
    '  { vec3 c = (M * vec4(0.0, 0.5, 0.0, 1.0)).xyz, v = normalize(cameraPosition - c),',
    '    r = normalize(cross(vec3(0.0, 1.0, 0.0), v)), u = cross(v, r);',
    '    vW = c + r * position.x * aImp.y * length(M[0].xyz) + u * position.y * aImp.z * length(M[1].xyz);',
    '    vN = normalize(v + r * position.x + u * position.y);',
    '    vCut = vec2((position.x * 0.5 + 0.5) / uImpG.x, (aImp.x + position.y * 0.5 + 0.5) / uImpG.y);',
    '  }', '#else',
    '#ifdef R3_CUT', '  vCut = (uCutM * vec3(uv, 1.0)).xy;', '#endif',
    '#ifdef R3_CROWN',
    '  vec3 q = vec3(tPos.x + position.x * tPos.w * 0.32, tPos.y + position.y * tPos.w, tPos.z + position.z * tPos.w * 0.32);', '#else',
    '  vec3 q = position;', '#endif',
    '  vW = (M * vec4(q, 1.0)).xyz; vN = mat3(M) * normal;', '#endif',
    '#else',
    'attribute vec3 color; attribute vec3 aEm; varying vec3 vCol; varying vec3 vEm; varying vec3 vW; varying vec3 vN;',
    'void main() { vCol = color; vEm = aEm; vW = position; vN = normal;',
    '#endif',
    // (one end for every kind, and no way out before it: js/render3d.js reverseDepth writes the turned depth before the last
    // brace of the source. In a branch left out, the farthest thing won: no road, no walls, green ground under every car)
    '  gl_Position = projectionMatrix * viewMatrix * vec4(vW, 1.0); }',
  ].join('\n');
  const FRAGMENT_TOP = [
    '#define ENVMAP_TYPE_CUBE_UV',
    'uniform sampler2D uEnv; uniform float uEnvK; uniform vec3 uSunDir; uniform vec3 uSunCol; uniform vec3 uSky; uniform vec3 uGround;',
    'uniform vec3 uFloor;',
    'uniform vec3 uFogCol; uniform float uFogD; uniform sampler2D uSh[3]; uniform mat4 uShM[3]; uniform int uShOn;',
    'varying vec3 vCol; varying vec3 vEm; varying vec3 vW; varying vec3 vN;',
    '#include <common>', '#include <packing>',
  ].join('\n');
  const FRAGMENT = [
    // the sun's shadow, from the nearest of the real shadow maps that covers this point
    'float shadowAt(sampler2D m, mat4 M, vec3 p, out bool inside) {',
    '  vec4 c = M * vec4(p, 1.0); c.xyz /= c.w; inside = all(greaterThan(c.xy, vec2(0.0))) && all(lessThan(c.xy, vec2(1.0))) && c.z < 1.0;',
    '  return inside ? step(c.z - 0.003, unpackRGBAToDepth(texture2D(m, c.xy))) : 1.0; }',
    '#ifdef R3_IMP', 'uniform sampler2D uImpA; varying vec2 vCut;', '#endif', '#ifdef R3_CUT',
    'uniform sampler2D uCut; varying vec2 vCut;', '#endif',
    'void main() { vec3 cSurf = vCol;',
    '#ifdef R3_IMP', '  { vec4 t = textureLod(uImpA, vCut, 1.0); if (t.a < 0.35) discard; t.rgb /= t.a; cSurf *= t.rgb * t.rgb; }',
    '#endif',
    '#ifdef R3_CUT', '  if (texture2D(uCut, vCut).a < 0.4) discard;', '#endif',
    // (a zero normal, where a vertex's clustered triangles cancel or between two opposed vertex normals, made
    // normalize() a NaN: six such pixels in one cube face, and the filter spread them over the whole map, so
    // every car went black for seconds past kestrel's start line, 2026-12-18)
    '  vec3 n = (dot(vN, vN) > 1e-12 ? normalize(vN) : vec3(0.0, 1.0, 0.0)) * (gl_FrontFacing ? 1.0 : -1.0);',
    '  float ndl = max(dot(n, normalize(uSunDir)), 0.0), vis = 1.0; bool inside = false;',
    '  if (uShOn > 0 && ndl > 0.0) { vec3 p = vW + n * 0.4;',
    '    vis = shadowAt(uSh[0], uShM[0], p, inside);',
    '    if (!inside) vis = shadowAt(uSh[1], uShM[1], p, inside);',
    '    if (!inside) vis = shadowAt(uSh[2], uShM[2], p, inside); }',
    '  vec3 amb = textureCubeUV(uEnv, n, 1.0).rgb * uEnvK + mix(uGround, uSky, n.y * 0.5 + 0.5) * RECIPROCAL_PI;',
    // The sky mirrored in the surface itself, as the real materials have it (a rough dielectric:
    // F0 0.04, roughness 0.8, the scenery's 0.82 share of the sky). On the asphalt that is most of
    // its light: its colour is near black (0.012), and the grey the road shows is the sky in it.
    // Matte only, the copy's road was a quarter of the real one's brightness, and it fills the
    // lower half of what every car mirrors: the cars went dark, in the shade most of all.
    '  vec3 vd = cameraPosition - vW, v = dot(vd, vd) > 1e-12 ? normalize(vd) : n; float nv = clamp(dot(n, v), 0.0, 1.0);',
    '  vec4 dr = 0.8 * vec4(-1.0, -0.0275, -0.572, 0.022) + vec4(1.0, 0.0425, 1.04, -0.04);',
    '  vec2 fab = vec2(-1.04, 1.04) * (min(dr.x * dr.x, exp2(-9.28 * nv)) * dr.x + dr.y) + dr.zw;',
    '  vec3 spec = textureCubeUV(uEnv, reflect(-v, n), 0.8).rgb * uEnvK * (0.04 * fab.x + fab.y) * 0.82;',
    '  vec3 c = cSurf * (amb + uSunCol * ndl * vis * RECIPROCAL_PI) + spec + vEm;',
    '  float d = length(vW - cameraPosition), f = exp(-uFogD * uFogD * d * d);',
    // (by night the lamps light the track, and nothing above knows of them: uFloor, on the level ground under and round the car)
    '  c += uFloor * smoothstep(0.7, 0.9, abs(n.y)) * step(vW.y, cameraPosition.y) * (1.0 - smoothstep(50.0, 80.0, d));',
    // (alpha: how far off it is, over 300 m; the sky leaves 1. The wet road reads it, js/r3-post.js wBase)
    // (and nothing out of range reaches the filter: a NaN or an infinity there spreads over the whole map)
    '  gl_FragColor = vec4(clamp(mix(uFogCol, c, f), 0.0, 6e4), min(d / 300.0, 0.98));',
    '}',
  ].join('\n');
  // one material for every tile: lit like the scenery (see the top), drawn with both faces
  function material(defs) {
    const R3S = F1.R3S && F1.R3S.U;
    const U = {
      uEnv: { value: null }, uEnvK: { value: 1 }, uSunDir: R3S ? R3S.uSunDir : { value: new THREE.Vector3(0, 1, 0) }, uSunCol: R3S ? R3S.uSunOnly : { value: new THREE.Color(1, 1, 1) },
      uSky: { value: new THREE.Color() }, uGround: { value: new THREE.Color() }, uFogCol: { value: new THREE.Color() }, uFogD: { value: 0 },
      uFloor: { value: new THREE.Color() },
      uSh: { value: [null, null, null] }, uShM: { value: [new THREE.Matrix4(), new THREE.Matrix4(), new THREE.Matrix4()] }, uShOn: { value: 0 },
    };
    const readCube = THREE.ShaderChunk.cube_uv_reflection_fragment.replace('#ifdef ENVMAP_TYPE_CUBE_UV', '#if 1');
    return new THREE.ShaderMaterial({
      uniforms: U, side: THREE.DoubleSide, defines: defs,
      vertexShader: VERTEX, fragmentShader: [FRAGMENT_TOP, readCube, FRAGMENT].join('\n')
    });
  }
  // the meshes for a built copy (a scene of their own, no lights: the material does the lighting)
  // The copy as meshes: its tiles joined in blocks of BLOCK by BLOCK (450 m a side), one mesh a
  // block. The whole copy is some 300 thousand triangles, so a draw costs the page far more than
  // its triangles cost the GPU: tile by tile a cube face drew a dozen meshes (and three walked,
  // culled and sorted sixty to a hundred and fifty of them six times a frame); in blocks it draws
  // three or four of a dozen.
  const BLOCK = 3;
  async function meshes(data, mat) {
    const sc = new THREE.Scene(), pause = pacer(8);
    sc.matrixAutoUpdate = false; sc.matrixWorldAutoUpdate = true;
    const by = new Map();
    for (const t of data.tiles) {
      if (!t.idx.length) continue;
      // (a tile holds the triangles whose centres lie in its cell: the first one's names the cell)
      const a = t.idx[0] * 3, b = t.idx[1] * 3, c = t.idx[2] * 3;
      const x = (t.pos[a] + t.pos[b] + t.pos[c]) / 3, z = (t.pos[a + 2] + t.pos[b + 2] + t.pos[c + 2]) / 3;
      const key = Math.floor(Math.floor(x / TILE) / BLOCK) * 100000 + Math.floor(Math.floor(z / TILE) / BLOCK);
      let L = by.get(key);
      if (!L) by.set(key, (L = []));
      L.push(t);
    }
    for (const L of by.values()) {
      await pause();
      let nv = 0, ni = 0;
      for (const t of L) { nv += t.pos.length / 3; ni += t.idx.length; }
      const pos = new Float32Array(nv * 3), col = new Float32Array(nv * 3), em = new Float32Array(nv * 3), idx = nv > 65535 ? new Uint32Array(ni) : new Uint16Array(ni);
      let v = 0, n = 0;
      for (const t of L) {
        pos.set(t.pos, v * 3); col.set(t.col, v * 3); em.set(t.em, v * 3);
        for (let i = 0; i < t.idx.length; i++) idx[n++] = t.idx[i] + v;
        v += t.pos.length / 3;
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      g.setAttribute('color', new THREE.BufferAttribute(col, 3));
      g.setAttribute('aEm', new THREE.BufferAttribute(em, 3));
      g.setIndex(new THREE.BufferAttribute(idx, 1));
      g.computeVertexNormals(); g.computeBoundingSphere();
      const m = new THREE.Mesh(g, mat);
      m.matrixAutoUpdate = false;
      sc.add(m);
    }
    return sc;
  }

  F1.R3Reflect = { direct, build, load, save, material, meshes, VERSION, surfaceOf };
})();
