// The tunnel's contract with the circuit generators (js/r3-tunnel.js K.of), checked without a browser:
//   node tools/tunneltest.js            made-up laps: every shape a generator could hand over, and broken ones
//   GEN2=1 node tools/tunneltest.js 9 14 16    the live generator's cities by seed as well (H8: Harbour City through the front door)
// Run it after any change to js/trackgen2.js that touches the lap's arrays, its walls or its tunnel.
// A usable tunnel must build with every number finite, leave the road clear up to 4.5 m between the barriers, and light
// it; an unusable one must be refused (null), never thrown.
const fs = require('fs'), path = require('path'), vm = require('vm'), J = f => path.join(__dirname, '..', 'js', f);
const ctx2d = new Proxy({}, { get: (t, k) => (k in t ? t[k] : () => ({})), set: (t, k, v) => { t[k] = v; return true; } });
globalThis.window = globalThis; globalThis.self = globalThis;
globalThis.document = { createElement: () => ({ width: 0, height: 0, getContext: () => ctx2d }), createElementNS: () => ({}) };
vm.runInThisContext(fs.readFileSync(J('vendor/three.min.js'), 'utf8')); if (!globalThis.THREE) globalThis.THREE = module.exports;
const seeds = process.argv.slice(2).filter(a => /^\d+$/.test(a)).map(Number), F1 = globalThis.F1 = process.argv.length > 2 ? require('./load')(['util.js', 'tracks.js', 'trackgen2.js', 'car.js', 'damage.js', 'softbody.js', 'raceline.js', 'lines.js', 'limits.js']) : {};
vm.runInThisContext(fs.readFileSync(J('r3-tunnel.js'), 'utf8'), { filename: J('r3-tunnel.js') });
const K = globalThis.F1.R3Tunnel, warn = console.warn; let warned = 0; console.warn = () => { warned++; };
// the renderer's own helpers, cut out of js/render3d.js so that they are the ones in use
const src = fs.readFileSync(J('render3d.js'), 'utf8').replace(/\r/g, ''), a = src.indexOf('  function runGen(it)'), b = src.indexOf('  // Batch: merge many');
const H = vm.runInThisContext('(() => {' + src.slice(a, b) + src.slice(b, src.indexOf('\n  }\n', src.indexOf('Batch.prototype.geoG', b)) >= 0 ? src.indexOf('return out;', b) : b) + 'return out; };\nreturn { runGen, geoOf, Acc, Batch }; })()');
const M4 = new THREE.Matrix4(), mat = (x, y, z, ry = 0, sx = 1, sy = 1, sz = 1, rx = 0, rz = 0) => new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz, 'YXZ')), new THREE.Vector3(sx, sy, sz));

function lap(o = {}) {
  const ds = o.ds || 2, R = o.R || 300, N = o.N || Math.round(2 * Math.PI * R / ds), t = { id: o.id || 'gen2-city-1', N, ds: 2 * Math.PI * R / N, L: 2 * Math.PI * R, barr: [[], []], hwA: [], x: [], y: [], z: [], nx: [], ny: [], tx: [], ty: [], def: {}, gen2: { city: true, tunnel: o.T, site: 'site' in o ? o.site : { inland: () => 300 } } };
  for (let i = 0; i < N; i++) { const h = i / N * 2 * Math.PI, c = Math.cos(h), s = Math.sin(h); t.x[i] = R * c; t.y[i] = R * s; t.tx[i] = -s; t.ty[i] = c; t.nx[i] = -c; t.ny[i] = -s; t.z[i] = 20 + (o.hill || 0) * Math.sin(h * 3) * R / 3; t.barr[0][i] = o.wall ? o.wall(i, 0) : 5.6; t.barr[1][i] = o.wall ? o.wall(i, 1) : 6.1; t.hwA[i] = 5; }
  if (o.after) o.after(t); return t;
}
function check(name, tr, want, lite = true) {
  const w0 = warned, bad = []; let T = null, tris = 0, len = 0;
  try {
    T = K.of(tr);
    if (!!T !== want) bad.push(want ? 'refused' : 'accepted');
    if (!T && want === false && tr.gen2 && tr.gen2.tunnel && warned === w0) bad.push('refused without a word');
    if (T) {
      len = (T.i1 - T.i0) * tr.ds;
      const m = K.mask(tr, T), D = m.tex.image.data, W = m.tex.image.width, at = (x, z) => { const u = Math.floor((x - m.box.x) * m.box.z * W), v = Math.floor((z - m.box.y) * m.box.w * m.tex.image.height), o = (v * W + u) * 4; return [D[o], D[o + 1], D[o + 2], D[o + 3]]; };
      const mid = (Math.round((T.i0 + T.i1) / 2) % tr.N + tr.N) % tr.N, q = at(tr.x[mid], tr.y[mid]); if (Math.abs(q[3] - 128) > 14 || q[0] < 60) bad.push('mask ' + q);
      if (!K.inside(tr, mid) || !K.inside(tr, T.i0) || K.inside(tr, (mid + (tr.N >> 1)) % tr.N)) bad.push('inside()');
      const meshes = [], add = (g, mt, o) => { if (!g) return null; if (!mt) bad.push('no material'); const r = { g, userData: {} }; meshes.push(r); return r; };
      H.runGen(K.buildG({ tr, T, add, M: check.M || (check.M = {}), Acc: H.Acc, Batch: H.Batch, geoOf: H.geoOf, mat, lite }));
      if (!meshes.length || !K.of(tr)) bad.push('not built');
      let inWay = 0, low = 0; const near = []; for (let i = T.i0; i <= T.i1; i++) near.push((i % tr.N + tr.N) % tr.N);
      for (const { g } of meshes) {
        const P = g.attributes.position.array; tris += (g.index ? g.index.count : g.attributes.position.count) / 3;
        for (const k in g.attributes) for (const v of g.attributes[k].array) if (!Number.isFinite(v)) { bad.push('NaN in ' + k); break; }
        for (let i = 0; i < P.length; i += 3 * 7) { let d = 1e9, n = 0; for (const j of near) { const e = (P[i] - tr.x[j]) ** 2 + (P[i + 2] - tr.y[j]) ** 2; if (e < d) { d = e; n = j; } } const s = (P[i] - tr.x[n]) * tr.nx[n] + (P[i + 2] - tr.y[n]) * tr.ny[n], h = P[i + 1] - tr.z[n], B = tr.barr[s > 0 ? 1 : 0], w = Math.min(B[n], B[(n + 1) % tr.N], B[(n + tr.N - 1) % tr.N]), al = Math.abs((P[i] - tr.x[n]) * tr.tx[n] + (P[i + 2] - tr.y[n]) * tr.ty[n]); if (al < tr.ds && Math.abs(s) < w - 0.12 && h > 0.05 && h < 4.4) inWay++; }
      }
      if (inWay) bad.push(inWay + ' points in the way of the cars');
    }
  } catch (e) { bad.push('threw ' + e.stack.split('\n').slice(0, 3).join(' | ')); }
  console.log((bad.length ? 'FAIL ' : 'ok   ') + name.padEnd(34) + (T ? T.style + ' ' + Math.round(len) + ' m, ' + Math.round(tris) + ' triangles' : 'no tunnel') + (bad.length ? '  ' + bad.join('; ') : '')); check.fail = (check.fail || 0) + (bad.length ? 1 : 0);
}
const T = { i0: 100, i1: 160 }, sea = { inland: () => 3 };
check('plain', lap({ T }), true); check('no tunnel in the city', lap({}), false);
for (const s of Object.keys(K.STYLES)) check('style ' + s, lap({ T: { ...T, style: s } }), true);
// (Harbour City's long one from layout 13 on: the low ceiling with beams, galleries over the sea, in both versions)
for (const s of ['promenade', 'cape']) for (const lite of [true, false]) check('long and low, ' + s + (lite ? ', light' : ''), lap({ T: { i0: 100, i1: 340, style: s, low: true, open: [[70, 140], [165, 190]] }, site: sea }), true, lite);
{ const tr = lap({ T: { i0: 100, i1: 340, low: true, open: [[70, 140]] }, site: sea }), o = K.openings(tr, K.of(tr)), n = o[0].reduce((a, b) => a + b, 0), bad = n < 68 || n > 72 || o[0][60] || o[0][150]; console.log((bad ? 'FAIL ' : 'ok   ') + 'only the named stretch is open'); check.fail = (check.fail || 0) + (bad ? 1 : 0); }
check('a style nobody knows', lap({ T: { ...T, style: 'x' } }), true); check('a premade circuit', lap({ T, id: 'montaurele' }), true);
check('across the start line, i1 past N', lap({ T: { i0: 900, i1: 970 } }), true); check('across the start line, i1 wrapped', lap({ T: { i0: 920, i1: 28 } }), true); check('i0 below 0', lap({ T: { i0: -20, i1: 45 } }), true);
check('ends between samples', lap({ T: { i0: 100.4, i1: 159.7 } }), true); check('600 m', lap({ T: { i0: 100, i1: 400 } }), true);
check('open to the sea on both sides', lap({ T, site: sea }), true); check('no site', lap({ T, site: undefined }), true); check('a site without a shore', lap({ T, site: {} }), true);
check('wide road', lap({ T, wall: () => 14 }), true); check('walls that jump at a junction', lap({ T, wall: i => (i > 120 && i < 130 ? 12 : 5.5) }), true);
check('tight bend, 25 m', lap({ T: { i0: 10, i1: 40 }, R: 25 }), true); check('steep, 14 per cent', lap({ T, hill: 0.14 }), true);
check('samples 6 m apart', lap({ T: { i0: 40, i1: 60 }, ds: 6 }), true); check('samples 0.5 m apart', lap({ T: { i0: 400, i1: 640 }, ds: 0.5 }), true);
check('typed arrays', lap({ T, after: t => { for (const k of ['x', 'y', 'z', 'nx', 'ny', 'tx', 'ty']) t[k] = Float32Array.from(t[k]); t.barr = t.barr.map(q => Float32Array.from(q)); } }), true);
check('too short', lap({ T: { i0: 100, i1: 108 } }), false); check('the whole lap', lap({ T: { i0: 0, i1: 900 } }), false); check('no ends', lap({ T: {} }), false); check('NaN ends', lap({ T: { i0: NaN, i1: 5 } }), false);
check('a hole in the lap', lap({ T, after: t => { t.x[120] = NaN; } }), false); check('no heights', lap({ T, after: t => { delete t.z; } }), false); check('no walls', lap({ T, after: t => { delete t.barr; } }), false); check('a wall at 0', lap({ T, wall: i => (i === 130 ? 0 : 6) }), false);
// (and the front door's Harbour City, whose newest layout has the long tunnel: H8 is seed 8)
for (const a of process.argv.slice(2).filter(a => /^H\d+$/.test(a))) { const m = F1.TrackGen3.make(+a.slice(1), 'city'); for (const lite of [true, false]) check('harbour city ' + a + (lite ? ', light' : ''), m.tr, true, lite); }
for (const s of seeds) { const m = F1.TrackGen2.make(s, 'city'), tr = m.tr; if (!tr.gen2) tr.gen2 = { city: m.city, site: m.site, tunnel: m.tunnel }; check('live generator, city ' + s, tr, !!m.tunnel); }
console.warn = warn; console.log(check.fail ? check.fail + ' FAILED' : 'ALL OK'); process.exit(check.fail ? 1 : 0);
