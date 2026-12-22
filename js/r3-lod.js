// Lighter copies of meshes, made in the browser when they are loaded: F1.R3Lod.cluster(geometry, cell).
// Vertices are gathered in cells of the given size (metres; [x, y, z] for an uneven one); those of one cell that face the
// same way and lie together in the texture become one, the one nearest their middle, and the triangles that shrink to a line
// or a point are dropped. A cell half the size of a pixel at the distance the copy is first shown changes nothing on
// screen, while a car modelled in 18,000 triangles keeps a few thousand. Every attribute is carried over as it is.
(function (G) {
  'use strict';
  const F1 = G.F1 = G.F1 || {}, L = {};
  // o.uv: the texture attribute's name and the cell in it (0.12; 0 not looked at); o.nrm false: facing not looked at
  L.cluster = (g, cell, o = {}) => {
    const P = g.attributes.position, N = o.nrm === false ? null : g.attributes.normal, T = o.uvName ? g.attributes[o.uvName] : g.attributes.uv, n = P.count, ix = g.index && g.index.array;
    const c = Array.isArray(cell) ? cell : [cell, cell, cell], uc = o.uv == null ? 0.12 : o.uv, keyA = (o.keys || []).map(k => g.attributes[k]).filter(Boolean);
    if (!g.boundingBox) g.computeBoundingBox();
    const m = g.boundingBox.min, of = new Int32Array(n), map = new Map(), sum = [];
    for (let i = 0; i < n; i++) {
      const x = P.getX(i), y = P.getY(i), z = P.getZ(i);
      let k = Math.floor((x - m.x) / c[0] + 0.5) * 4194304 + Math.floor((y - m.y) / c[1] + 0.5) * 2048 + Math.floor((z - m.z) / c[2] + 0.5), h = 0;
      // (six ways to face: the axis the normal leans to most)
      if (N) { const a = N.getX(i), b = N.getY(i), d = N.getZ(i), A = Math.abs(a), B = Math.abs(b), D = Math.abs(d); h = A >= B && A >= D ? (a > 0 ? 0 : 1) : B >= D ? (b > 0 ? 2 : 3) : d > 0 ? 4 : 5; }
      if (T && uc) h += 6 * ((Math.floor(T.getX(i) / uc + 0.5) & 255) + 256 * (Math.floor(T.getY(i) / uc + 0.5) & 255));
      for (const a of keyA) h = h * 31 + Math.round(a.getX(i) * 255) + 7 * Math.round((a.itemSize > 1 ? a.getY(i) : 0) * 255);
      k = k + '|' + h;
      let id = map.get(k);
      if (id === undefined) { id = sum.length / 4; map.set(k, id); sum.push(0, 0, 0, 0); }
      of[i] = id; id *= 4; sum[id] += x; sum[id + 1] += y; sum[id + 2] += z; sum[id + 3]++;
    }
    const nc = sum.length / 4, rep = new Int32Array(nc).fill(-1), best = new Float64Array(nc).fill(1e30);
    for (let i = 0; i < n; i++) {
      const id = of[i], q = id * 4, w = sum[q + 3], d = (P.getX(i) - sum[q] / w) ** 2 + (P.getY(i) - sum[q + 1] / w) ** 2 + (P.getZ(i) - sum[q + 2] / w) ** 2;
      if (d < best[id]) { best[id] = d; rep[id] = i; }
    }
    // the triangles left, each once (two thin sides folded onto one another are kept: they face apart)
    const out = [], use = new Int32Array(nc).fill(-1), seen = new Set(), cnt = ix ? ix.length : n; let nu = 0;
    const same = (a, b) => { a = rep[a]; b = rep[b]; return P.getX(a) === P.getX(b) && P.getY(a) === P.getY(b) && P.getZ(a) === P.getZ(b); };
    for (let t = 0; t < cnt; t += 3) {
      const a = of[ix ? ix[t] : t], b = of[ix ? ix[t + 1] : t + 1], d = of[ix ? ix[t + 2] : t + 2];
      if (a === b || b === d || a === d || same(a, b) || same(b, d) || same(a, d)) continue;
      const lo = Math.min(a, b, d), hi = Math.max(a, b, d), key = (lo * nc + (a + b + d - lo - hi)) * nc + hi;
      if (seen.has(key)) continue;
      seen.add(key);
      for (const v of [a, b, d]) { if (use[v] < 0) use[v] = nu++; out.push(use[v]); }
    }
    const r = new THREE.BufferGeometry();
    for (const name in g.attributes) {
      const A = g.attributes[name];
      if (A.isInstancedBufferAttribute || A.isInterleavedBufferAttribute) { r.setAttribute(name, A); continue; }
      const s = A.itemSize, B = new A.array.constructor(nu * s);
      for (let v = 0; v < nc; v++) if (use[v] >= 0) for (let j = 0; j < s; j++) B[use[v] * s + j] = A.array[rep[v] * s + j];
      r.setAttribute(name, new THREE.BufferAttribute(B, s, A.normalized));
    }
    r.setIndex(new THREE.BufferAttribute(nu > 65535 ? new Uint32Array(out) : new Uint16Array(out), 1));
    r.boundingSphere = (g.boundingSphere || (g.computeBoundingSphere(), g.boundingSphere)).clone();
    r.boundingBox = g.boundingBox.clone();
    Object.assign(r.userData, g.userData);
    return r;
  };
  F1.R3Lod = L;
})(typeof window !== 'undefined' ? window : globalThis);
