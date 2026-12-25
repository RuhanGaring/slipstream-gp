// The paving along a town's shore against the lap, without a browser: none of it may lie above the road or the run-off.
//   GEN2=1 node tools/quaytest.js [low|high|old] [circuit id ...]      (no id: the default harbour circuits; a few seconds each)
// Run it after any change to the quay (js/r3-harbour.js C.quay) or to a town's shore. low, high: the quay as those presets draw it,
// on a town without one the plain strip of js/render3d.js (buildTownG). old: that strip on every town, to see the test find
// something (Cap Sirenne's first bend). It does not look at the rest of a town's ground.
process.env.GEN2 = '1';
try { require('os').setPriority(10); } catch (e) {} // (below normal: it runs beside the game and other work)
const fs = require('fs'), path = require('path'), vm = require('vm'), J = f => path.join(__dirname, '..', 'js', f);
const ctx2d = new Proxy({}, { get: (t, k) => (k in t ? t[k] : () => ({})), set: (t, k, v) => { t[k] = v; return true; } });
globalThis.window = globalThis; globalThis.self = globalThis;
globalThis.document = { createElement: () => ({ width: 0, height: 0, getContext: () => ctx2d }), createElementNS: () => ({}) };
vm.runInThisContext(fs.readFileSync(J('vendor/three.min.js'), 'utf8')); if (!globalThis.THREE) globalThis.THREE = module.exports;
const F1 = require('./load')(['util.js', 'tracks.js', 'car.js', 'damage.js', 'softbody.js', 'raceline.js', 'lines.js', 'limits.js', 'r3-cityfloor.js', 'r3-harbour.js']), T = F1.Tracks;
const args = process.argv.slice(2), mode = /^(low|high|old)$/.test(args[0]) ? args.shift() : 'low', ids = args.length ? args : T.list().map(t => t.id).filter(id => /^gen2-city-\d+-\d+-13-/.test(id));
const C = 4; // (the shore's grid, as buildTownG lays it: metres between its points)
const store = () => ({ V: [], F: [], v(x, y, z) { return this.V.push([x, y, z]) - 1; }, t(a, b, c) { this.F.push([a, b, c]); } });

// the plain strip: eleven metres inland from the shore, flat, 3 cm over the ground at the shore
function strip(tr, site, g, gy, out) {
  const seg = (ax, az, bx, bz) => {
    const l = Math.hypot(bx - ax, bz - az); if (l < 0.2) return;
    const ya = Math.max(1.8, gy(ax, az)) + 0.03, yb = Math.max(1.8, gy(bx, bz)) + 0.03, nx = (bz - az) / l, nz = -(bx - ax) / l, x = (ax + bx) / 2, z = (az + bz) / 2;
    const w = site.inland(x + nx * 3, z + nz * 3) > site.inland(x - nx * 3, z - nz * 3) ? 11 : -11, q = [out.v(ax, ya, az), out.v(bx, yb, bz), out.v(bx + nx * w, yb, bz + nz * w), out.v(ax + nx * w, ya, az + nz * w)];
    out.t(q[0], q[1], q[2]); out.t(q[0], q[2], q[3]);
  };
  const U = (i, j) => g.u[j * (g.nx + 1) + i];
  for (let j = 0; j < g.nz; j++) for (let i = 0; i < g.nx; i++) {
    const c = [[i, j], [i + 1, j], [i + 1, j + 1], [i, j + 1]], e = [];
    for (let k = 0; k < 4; k++) { const p = c[k], q = c[(k + 1) % 4], a = U(...p), b = U(...q); if (a > 0 !== b > 0) { const t = a / (a - b); e.push([g.X0 + (p[0] + (q[0] - p[0]) * t) * C, g.Z0 + (p[1] + (q[1] - p[1]) * t) * C]); } }
    for (let k = 0; k + 1 < e.length; k += 2) seg(...e[k], ...e[k + 1]);
  }
}

function test(id) {
  const G3 = F1.TrackGen3, tr = !/^gen2/.test(id) ? T.build(T.DEFS.find(d => d.id === id) || id) : G3.parseId(id) ? G3.trackById(id) : F1.TrackGen2.trackById(id), town = tr.gen2; if (!town || !town.city || town.big) return console.log('--  ', id, 'has no such shore'), true;
  const site = town.site, X = Array.from(tr.x), Z = Array.from(tr.y), b = { x0: Math.min(...X) - 260, x1: Math.max(...X) + 260, y0: Math.min(...Z) - 260, y1: Math.max(...Z) + 260 };
  const g = { X0: b.x0 - 900, Z0: b.y0 - 900 }; g.nx = Math.ceil((b.x1 + 900 - g.X0) / C); g.nz = Math.ceil((b.y1 + 900 - g.Z0) / C); g.u = new Float32Array((g.nx + 1) * (g.nz + 1));
  for (let j = 0; j <= g.nz; j++) for (let i = 0; i <= g.nx; i++) g.u[j * (g.nx + 1) + i] = site.inland(g.X0 + i * C, g.Z0 + j * C);
  const gy = (x, z) => T.groundAt(tr, x, z), all = store(), quay = mode !== 'old' && F1.R3Harbour.of(tr);
  if (quay) for (const _ of F1.R3Harbour.quay(tr, { u: g.u, nx: g.nx, nz: g.nz, S: C, X0: g.X0, Z0: g.Z0, b, gy, wall: all, plain: all, pave: all, lite: mode === 'low' })); else strip(tr, site, g, gy, all);
  // every half metre across the lap, from wall to wall, by cells of four metres
  const cells = new Map(), key = (x, z) => Math.floor(x / 4) + ',' + Math.floor(z / 4);
  for (let i = 0; i < tr.N; i++) for (let o = -tr.barr[0][i]; o <= tr.barr[1][i]; o += 0.5) { const p = { x: tr.x[i] + tr.nx[i] * o, z: tr.y[i] + tr.ny[i] * o, y: T.surfZ(tr, i, o), i, o }, k = key(p.x, p.z); if (!cells.has(k)) cells.set(k, []); cells.get(k).push(p); }
  const hit = { road: new Set(), 'run-off': new Set() }; let top = 0;
  for (const f of all.F) {
    const [a, c, e] = f.map(k => all.V[k]), d = (c[2] - e[2]) * (a[0] - e[0]) + (e[0] - c[0]) * (a[2] - e[2]), x = [a[0], c[0], e[0]], z = [a[2], c[2], e[2]]; if (Math.abs(d) < 1e-6) continue; // (an upright face has no top)
    for (let i = Math.floor(Math.min(...x) / 4); i <= Math.max(...x) / 4; i++) for (let j = Math.floor(Math.min(...z) / 4); j <= Math.max(...z) / 4; j++) for (const p of cells.get(i + ',' + j) || []) {
      const s = ((c[2] - e[2]) * (p.x - e[0]) + (e[0] - c[0]) * (p.z - e[2])) / d, t = ((e[2] - a[2]) * (p.x - e[0]) + (a[0] - e[0]) * (p.z - e[2])) / d, h = s * a[1] + t * c[1] + (1 - s - t) * e[1] - p.y;
      if (s >= 0 && t >= 0 && s + t <= 1 && h > 0.005) { hit[Math.abs(p.o) < tr.hw ? 'road' : 'run-off'].add(p); top = Math.max(top, h); }
    }
  }
  const bad = hit.road.size + hit['run-off'].size, at = [...new Set([...hit.road, ...hit['run-off']].map(p => p.i))].sort((p, q) => p - q), runs = []; for (const i of at) { const r = runs[runs.length - 1]; if (r && i - r[1] < 6) r[1] = i; else runs.push([i, i]); }
  console.log(bad ? 'BAD ' : 'ok  ', id, quay ? 'quay' : 'strip', all.F.length, 'triangles', bad ? `| over the road at ${hit.road.size} points, over the run-off at ${hit['run-off'].size}, up to ${top.toFixed(2)} m, samples ${runs.map(r => r.join('-')).join(' ')}` : '');
  return !bad;
}
const good = ids.map(test); console.log(good.every(Boolean) ? 'ALL OK' : 'SHORE PAVING ON THE LAP'); process.exit(good.every(Boolean) ? 0 : 1);
