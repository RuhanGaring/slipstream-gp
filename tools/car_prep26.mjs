// Convert one downloaded 2026 car (GLB from Sketchfab, see CREDITS.md) into the game's car file.
// usage (from a folder with @gltf-transform/core, /extensions, meshoptimizer and sharp installed):
//   (copy car_prep26.mjs, car_vis.mjs, car_normals.mjs and car_layers.mjs there; LOWPRIO=1 runs it at idle priority)
//   node car_prep26.mjs SRC.glb OUT_DIR ID ["Display name"]
// writes OUT_DIR/ID.car (geometry, materials, layout) and OUT_DIR/tex/<hash>.webp (textures,
// shared between cars when the source images are the same). OUT_DIR is assets-src/cars; then
// run tools/car_pack.py to pack them into the files the game loads (binary and script copies).
//
// What is kept: every material of the model with its own textures (paint, decals, carbon,
// tyres, steering wheel), so the cars look as their authors made them. What is changed:
//  - axes and placement: game frame is +X forward, +Y up, +Z right; the car is moved along X
//    so its steering wheel sits where the game's driver reaches for it, and down so the tyres
//    stand on the ground;
//  - the four wheels are split out (tyre, rim, hub, disc) into wheel-local space so they turn
//    and steer; the steering wheel is split out into its own frame so it turns about its axis;
//  - three simplified detail levels; all of them keep every surface's own UVs, so the livery
//    stays where it is at every distance (the game merges the third into one mesh at load);
//  - the model's race numbers are dropped (the game draws each driver's own number);
//  - textures are resized for the web and re-encoded as WebP.
//
// Not repeated by a new conversion: mcl40.car was corrected by hand. Under the halo's winglet the model carries a second
// pair of names, up to 16 mm deep. raiseLayer lifts them through the winglet, so both names show twice. No rule tells
// them from good lettering (steering wheels and other halos lie as deep and as covered), so after converting this car take
// the hidden pieces of mclaren_decals out again (111 faces of the full level, see commit 57a8254).
//
// The same goes for r26.car. One picture serves the nose, read from the front, and the top of the halo, read from the
// driver's seat. On both levels the halo patch's texture coordinates are turned by half a turn about the logo's middle:
// sauber_decals.005 about (0.6787, 0.0447).
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import os from 'node:os';
import { MeshoptDecoder, MeshoptEncoder, MeshoptSimplifier } from 'meshoptimizer';
import sharp from 'sharp';
import { visible, join } from './car_vis.mjs';
import { fitNormals, octahedral } from './car_normals.mjs';
import { layersOf, raiseLayer, sinkCovered } from './car_layers.mjs';

if (process.env.LOWPRIO) os.setPriority(19); // (leave the machine to whoever is using it)

const [SRC, OUT, ID, NAME] = process.argv.slice(2);
await MeshoptDecoder.ready; await MeshoptEncoder.ready; await MeshoptSimplifier.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder });
const doc = await io.read(SRC);
fs.mkdirSync(path.join(OUT, 'tex'), { recursive: true });

// the game's steering wheel centre (js/r3-car.js WHEEL_C): the car is placed so its own wheel lands there
const WHEEL_X = 0.85;

// ---------- read every primitive into the game frame, grouped by material ----------
// glTF: +Y up, +Z forward, +X left  ->  game: +X forward, +Y up, +Z right
const mats = doc.getRoot().listMaterials();
const groups = new Map(); // material -> { pos, nor, uv, idx }
for (const node of doc.getRoot().listNodes()) {
  const mesh = node.getMesh(); if (!mesh) continue;
  const m = node.getWorldMatrix();
  // normal matrix: inverse transpose of the upper 3x3
  const a = [m[0], m[1], m[2], m[4], m[5], m[6], m[8], m[9], m[10]];
  const det = a[0] * (a[4] * a[8] - a[5] * a[7]) - a[3] * (a[1] * a[8] - a[2] * a[7]) + a[6] * (a[1] * a[5] - a[2] * a[4]);
  const inv = [
    (a[4] * a[8] - a[5] * a[7]) / det, (a[2] * a[7] - a[1] * a[8]) / det, (a[1] * a[5] - a[2] * a[4]) / det,
    (a[5] * a[6] - a[3] * a[8]) / det, (a[0] * a[8] - a[2] * a[6]) / det, (a[2] * a[3] - a[0] * a[5]) / det,
    (a[3] * a[7] - a[4] * a[6]) / det, (a[1] * a[6] - a[0] * a[7]) / det, (a[0] * a[4] - a[1] * a[3]) / det];
  for (const prim of mesh.listPrimitives()) {
    if (prim.getMode() !== 4) continue; // triangles only
    const mat = prim.getMaterial();
    const info = mat && (mat.getBaseColorTextureInfo() || mat.getNormalTextureInfo());
    const pa = prim.getAttribute('POSITION'), na = prim.getAttribute('NORMAL'), ta = prim.getAttribute('TEXCOORD_' + (info ? info.getTexCoord() : 0)) || prim.getAttribute('TEXCOORD_0');
    const g = groups.get(mat) || { pos: [], nor: [], uv: [], idx: [] };
    groups.set(mat, g);
    const base = g.pos.length / 3, v = [0, 0, 0], w = [0, 0, 0], t = [0, 0];
    for (let i = 0; i < pa.getCount(); i++) {
      pa.getElement(i, v);
      const x = m[0] * v[0] + m[4] * v[1] + m[8] * v[2] + m[12], y = m[1] * v[0] + m[5] * v[1] + m[9] * v[2] + m[13], z = m[2] * v[0] + m[6] * v[1] + m[10] * v[2] + m[14];
      g.pos.push(z, y, -x);
      if (na) {
        na.getElement(i, w);
        // (inverse transpose: rows of the inverse used as columns)
        const nx = inv[0] * w[0] + inv[1] * w[1] + inv[2] * w[2], ny = inv[3] * w[0] + inv[4] * w[1] + inv[5] * w[2], nz = inv[6] * w[0] + inv[7] * w[1] + inv[8] * w[2];
        const l = Math.hypot(nx, ny, nz) || 1;
        g.nor.push(nz / l, ny / l, -nx / l);
      } else g.nor.push(0, 1, 0);
      if (ta) { ta.getElement(i, t); g.uv.push(t[0], t[1]); } else g.uv.push(0, 0);
    }
    const ix = prim.getIndices();
    if (ix) { const arr = ix.getArray(); for (let i = 0; i < arr.length; i++) g.idx.push(base + arr[i]); }
    else for (let i = 0; i < pa.getCount(); i++) g.idx.push(base + i);
    // a mirroring transform flips the winding
    if (det < 0) for (let i = g.idx.length - (ix ? ix.getCount() : pa.getCount()); i < g.idx.length; i += 3) { const s = g.idx[i + 1]; g.idx[i + 1] = g.idx[i + 2]; g.idx[i + 2] = s; }
  }
}
const mname = mat => (mat ? mat.getName() : '') || '';

// ---------- connected components (by shared index) of a group ----------
function components(g) {
  const n = g.pos.length / 3, par = new Int32Array(n);
  for (let i = 0; i < n; i++) par[i] = i;
  const find = i => { while (par[i] !== i) { par[i] = par[par[i]]; i = par[i]; } return i; };
  for (let t = 0; t < g.idx.length; t += 3) {
    const a = find(g.idx[t]), b = find(g.idx[t + 1]), c = find(g.idx[t + 2]);
    par[a] = c; par[b] = c;
  }
  const comps = new Map();
  for (let t = 0; t < g.idx.length; t += 3) {
    const r = find(g.idx[t]);
    let c = comps.get(r);
    if (!c) comps.set(r, c = { tris: [], b: [1e9, 1e9, 1e9, -1e9, -1e9, -1e9] });
    c.tris.push(t);
    for (let k = 0; k < 3; k++) { const i = g.idx[t + k] * 3; for (let j = 0; j < 3; j++) { c.b[j] = Math.min(c.b[j], g.pos[i + j]); c.b[j + 3] = Math.max(c.b[j + 3], g.pos[i + j]); } }
  }
  return [...comps.values()];
}
const inBox = (b, B) => b[0] >= B[0] && b[1] >= B[1] && b[2] >= B[2] && b[3] <= B[3] && b[4] <= B[4] && b[5] <= B[5];

// ---------- the wheels: tyre materials give the four corners ----------
const isTyre = n => /tyre|tire|tread|sidewall/i.test(n);
const isNumber = n => /number/i.test(n);
let tyreTris = [];
for (const [mat, g] of groups) if (isTyre(mname(mat))) tyreTris.push(g);
if (!tyreTris.length) throw new Error('no tyre material found');
// split the tyre triangles into quadrants about the middle of their spread
let tb = [1e9, -1e9];
for (const g of tyreTris) for (let i = 0; i < g.pos.length; i += 3) { tb[0] = Math.min(tb[0], g.pos[i]); tb[1] = Math.max(tb[1], g.pos[i]); }
const midX = (tb[0] + tb[1]) / 2;
const corner = (x, z) => (x > midX ? 'F' : 'R') + (z > 0 ? 'R' : 'L');
const WB = {};
for (const g of tyreTris) for (let t = 0; t < g.idx.length; t += 3) {
  const i = g.idx[t] * 3, key = corner(g.pos[i], g.pos[i + 2]);
  const b = WB[key] || (WB[key] = [1e9, 1e9, 1e9, -1e9, -1e9, -1e9]);
  for (let k = 0; k < 3; k++) { const q = g.idx[t + k] * 3; for (let j = 0; j < 3; j++) { b[j] = Math.min(b[j], g.pos[q + j]); b[j + 3] = Math.max(b[j + 3], g.pos[q + j]); } }
}
const wheels = {};
for (const [k, b] of Object.entries(WB)) {
  const r = (b[4] - b[1]) / 2;
  wheels[k] = { c: [(b[0] + b[3]) / 2, (b[1] + b[4]) / 2, (b[2] + b[5]) / 2], r, w: b[5] - b[2], box: [(b[0] + b[3]) / 2 - r * 1.03, (b[1] + b[4]) / 2 - r * 1.03, b[2] - 0.03, (b[0] + b[3]) / 2 + r * 1.03, (b[1] + b[4]) / 2 + r * 1.03, b[5] + 0.03] };
}
if (Object.keys(wheels).length !== 4) throw new Error('expected four wheels, found ' + Object.keys(wheels));
// Each wheel's true axle. The models' front wheels stand at 3 to 5 degrees of camber: spun about a
// straight axle, a tilted wheel wobbles like a buckled one. The axle is the direction in which the
// tyre is thinnest (the smallest spread of its vertices); each wheel's geometry is stored turned so
// that axle is its z, and the game tilts it back (q) before spinning it.
{
  const pts = { FL: [], FR: [], RL: [], RR: [] }, nrm = { FL: [], FR: [], RL: [], RR: [] };
  for (const g of tyreTris) for (let t = 0; t < g.idx.length; t += 3) {
    const i0 = g.idx[t] * 3, key = corner(g.pos[i0], g.pos[i0 + 2]);
    for (let k = 0; k < 3; k++) { const i = g.idx[t + k] * 3; pts[key].push(g.pos[i], g.pos[i + 1], g.pos[i + 2]); nrm[key].push(g.nor[i], g.nor[i + 1], g.nor[i + 2]); }
  }
  // the smallest eigenvector of a 3x3 covariance, by power iteration on (trace I - C)
  const smallest = (C, v0) => {
    const tr = C[0][0] + C[1][1] + C[2][2];
    let v = v0;
    for (let it = 0; it < 400; it++) {
      const w = [0, 1, 2].map(i => tr * v[i] - C[i][0] * v[0] - C[i][1] * v[1] - C[i][2] * v[2]), l = Math.hypot(...w);
      v = w.map(x => x / l);
    }
    return v;
  };
  for (const [k, W] of Object.entries(wheels)) {
    const P = pts[k], n = P.length / 3, m = [0, 0, 0], C = [[0, 0, 0], [0, 0, 0], [0, 0, 0]];
    for (let i = 0; i < P.length; i++) m[i % 3] += P[i] / n;
    for (let i = 0; i < n; i++) for (let a = 0; a < 3; a++) for (let b = 0; b < 3; b++) C[a][b] += (P[i * 3 + a] - m[a]) * (P[i * 3 + b] - m[b]) / n;
    // a first guess from the tyre's shape, then the exact axle from the tread: every tread
    // surface faces straight out from the axle, so the axle is the one direction none of the
    // tread's normals has any of (the sidewalls, whose normals run along the axle, are left out)
    let v = smallest(C, [0, 0, 1]);
    const N = nrm[k], D = [[0, 0, 0], [0, 0, 0], [0, 0, 0]];
    for (let i = 0; i < N.length; i += 3) {
      const nx = N[i], ny = N[i + 1], nz = N[i + 2];
      if (Math.abs(nx * v[0] + ny * v[1] + nz * v[2]) > 0.35) continue;
      const a = [nx, ny, nz];
      for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) D[r][c] += a[r] * a[c];
    }
    v = smallest(D, v);
    if (v[2] < 0) v = v.map(x => -x);
    W.axle = v;
    // R turns the axle onto z (geometry into the wheel frame); q, its inverse, is what the game applies
    const ax = [v[1], -v[0], 0], s = Math.hypot(ax[0], ax[1]), c = v[2];
    if (s < 1e-9) { W.R = [[1, 0, 0], [0, 1, 0], [0, 0, 1]]; W.q = [0, 0, 0, 1]; continue; }
    const u = [ax[0] / s, ax[1] / s, 0], K = [[0, -u[2], u[1]], [u[2], 0, -u[0]], [-u[1], u[0], 0]];
    W.R = [0, 1, 2].map(i => [0, 1, 2].map(j => (i === j ? 1 : 0) + s * K[i][j] + (1 - c) * [0, 1, 2].reduce((acc, k2) => acc + K[i][k2] * K[k2][j], 0)));
    const qv = [-v[1], v[0], 0], qw = 1 + v[2], ql = Math.hypot(qv[0], qv[1], qw); // z onto the axle
    W.q = [qv[0] / ql, qv[1] / ql, 0, qw / ql];
  }
}
const toWheel = (W, p) => { const d = [p[0] - W.c[0], p[1] - W.c[1], p[2] - W.c[2]]; return W.R.map(r => r[0] * d[0] + r[1] * d[1] + r[2] * d[2]); };
const groundY = Math.min(...Object.values(WB).map(b => b[1]));

// ---------- the steering wheel: everything round the dash screen ----------
let lcd = null;
for (const [mat, g] of groups) if (/lcd/i.test(mname(mat)) && (!lcd || g.idx.length > lcd.g.idx.length)) lcd = { mat, g };
if (!lcd) throw new Error('no steering wheel screen (lcd) material');
const Lc = [0, 0, 0]; { const p = lcd.g.pos, n = p.length / 3; for (let i = 0; i < p.length; i++) Lc[i % 3] += p[i] / n; }
// the screen faces the driver: its normal is the steering wheel's axis
let zW;
{
  const p = lcd.g.pos, ix = lcd.g.idx; let nx = 0, ny = 0, nz = 0;
  for (let t = 0; t < ix.length; t += 3) {
    const a = ix[t] * 3, b = ix[t + 1] * 3, c = ix[t + 2] * 3;
    const ux = p[b] - p[a], uy = p[b + 1] - p[a + 1], uz = p[b + 2] - p[a + 2], vx = p[c] - p[a], vy = p[c + 1] - p[a + 1], vz = p[c + 2] - p[a + 2];
    const cx = uy * vz - uz * vy, cy = uz * vx - ux * vz, cz = ux * vy - uy * vx;
    const s = cx < 0 ? 1 : -1; // toward the driver (-X)
    nx += cx * s; ny += cy * s; nz += cz * s;
  }
  const l = Math.hypot(nx, ny, nz); zW = [nx / l, ny / l, nz / l];
}
const SWB = [Lc[0] - 0.035, Lc[1] - 0.16, -0.175, Lc[0] + 0.17, Lc[1] + 0.09, 0.175];
const isSwExcluded = n => /glass|cinture|number/i.test(n);
// the wheel's own materials (its body, buttons, lamps, screen, quick release); a part in any other
// material (dash panels, bodywork, the column's mounting behind the wheel) belongs to the wheel
// only if it lies against the wheel's face, or it would turn with the wheel in mid air
const isSwMat = n => /steer|_sw|^sw_|lcd|led|kers|indicator|revs|whitelight|tag_|chrome|black|plastic|button|handle/i.test(n);

// ---------- classify every component: body, a wheel, or the steering wheel ----------
// FLh etc: parts in a wheel's space that do not turn with it (brake ducts, upright ends): they
// steer with the wheel but do not spin
const swCand = [];
const parts = { body: new Map(), sw: new Map(), FL: new Map(), FR: new Map(), RL: new Map(), RR: new Map(), FLh: new Map(), FRh: new Map(), RLh: new Map(), RRh: new Map() };
// a part spins with its wheel only if it is round about the axle: its middle on the axle and as
// tall as it is long, seen along the axle (tyre, rim, disc, nut)
function spinsWith(W, g, c) {
  const b = [1e9, 1e9, -1e9, -1e9];
  for (const t of c.tris) for (let k = 0; k < 3; k++) { const i = g.idx[t + k] * 3, q = toWheel(W, [g.pos[i], g.pos[i + 1], g.pos[i + 2]]); b[0] = Math.min(b[0], q[0]); b[1] = Math.min(b[1], q[1]); b[2] = Math.max(b[2], q[0]); b[3] = Math.max(b[3], q[1]); }
  return Math.abs((b[0] + b[2]) / 2) < 0.012 && Math.abs((b[1] + b[3]) / 2) < 0.012 && Math.abs((b[2] - b[0]) - (b[3] - b[1])) < 0.025;
}
const push = (bucket, mat, g, tris) => { const a = bucket.get(mat) || []; bucket.set(mat, a); for (const t of tris) a.push(g.idx[t], g.idx[t + 1], g.idx[t + 2]); };
for (const [mat, g] of groups) {
  const n = mname(mat);
  if (isNumber(n)) continue;
  if (isTyre(n)) {
    // tyres split per corner by triangle
    const by = {};
    for (let t = 0; t < g.idx.length; t += 3) { const i = g.idx[t] * 3; (by[corner(g.pos[i], g.pos[i + 2])] ||= []).push(t); }
    for (const [k, tris] of Object.entries(by)) push(parts[k], mat, g, tris);
    continue;
  }
  for (const c of components(g)) {
    let dest = 'body';
    if (mat === lcd.mat || (!isSwExcluded(n) && inBox(c.b, SWB) && (isSwMat(n) || c.b[3] - Lc[0] < 0.075))) { swCand.push({ mat, g, c, n }); continue; }
    for (const [k, W] of Object.entries(wheels)) if (inBox(c.b, W.box)) { dest = spinsWith(W, g, c) ? k : k + 'h'; break; }
    push(parts[dest], mat, g, c.tris);
  }
}

// The steering wheel is its body (the wheel's own materials) and whatever lies against it. A
// part grouped with it that stands clear of the body by more than a centimetre (a bracket on the
// column, a piece of the dash) would turn in mid air with the wheel: it stays with the car.
{
  const core = [1e9, 1e9, 1e9, -1e9, -1e9, -1e9], isCore = n => /steer|_sw(_|\.|$)|^sw_|lcd/i.test(n);
  for (const q of swCand) if (q.mat === lcd.mat || isCore(q.n)) for (let j = 0; j < 3; j++) { core[j] = Math.min(core[j], q.c.b[j]); core[j + 3] = Math.max(core[j + 3], q.c.b[j + 3]); }
  const near = b => b[0] >= core[0] - 0.01 && b[1] >= core[1] - 0.01 && b[2] >= core[2] - 0.01 && b[3] <= core[3] + 0.01 && b[4] <= core[4] + 0.01 && b[5] <= core[5] + 0.01;
  for (const q of swCand) {
    const keep = q.mat === lcd.mat || isCore(q.n) || near(q.c.b);
    if (!keep && process.env.SWDEBUG) console.log('  left with the car:', q.n, q.c.tris.length, 'tris, x', (q.c.b[0] - Lc[0]).toFixed(3), (q.c.b[3] - Lc[0]).toFixed(3), 'y', (q.c.b[1] - Lc[1]).toFixed(3), (q.c.b[4] - Lc[1]).toFixed(3), 'z', q.c.b[2].toFixed(3), q.c.b[5].toFixed(3));
    push(parts[keep ? 'sw' : 'body'], q.mat, q.g, q.c.tris);
  }
}

// steering wheel frame: z toward the driver, x across to the right, y up
const SWc = [1e9, 1e9, 1e9, -1e9, -1e9, -1e9];
for (const [mat, ix] of parts.sw) { const p = groups.get(mat).pos; for (const i of ix) for (let j = 0; j < 3; j++) { SWc[j] = Math.min(SWc[j], p[i * 3 + j]); SWc[j + 3] = Math.max(SWc[j + 3], p[i * 3 + j]); } }
const swC = [(SWc[0] + SWc[3]) / 2, (SWc[1] + SWc[4]) / 2, (SWc[2] + SWc[5]) / 2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const norm = a => { const l = Math.hypot(...a); return a.map(x => x / l); };
const xW = norm(cross([0, 1, 0], zW)), yW = cross(zW, xW);
const toW = (x, y, z) => { const d = [x - swC[0], y - swC[1], z - swC[2]]; return [d[0] * xW[0] + d[1] * xW[1] + d[2] * xW[2], d[0] * yW[0] + d[1] * yW[1] + d[2] * yW[2], d[0] * zW[0] + d[1] * zW[1] + d[2] * zW[2]]; };
const dirW = (x, y, z) => [x * xW[0] + y * xW[1] + z * xW[2], x * yW[0] + y * yW[1] + z * yW[2], x * zW[0] + y * zW[1] + z * zW[2]];

// placement: steering wheel over the game's, tyres on the ground
const DX = WHEEL_X - swC[0], DY = -groundY;

// ---------- textures ----------
const texOut = new Map(); // gltf Texture -> { file, max, normal }
const roleMax = (n, normal) => {
  if (/tyre|tire|tread|sidewall/i.test(n)) return 1024;
  if (normal) return 512;
  if (/paint|decal|detail|chas+is|generic|wheel_hub|_wheel$|steeringwhee|_sw$|_sw\b|sw_decals/i.test(n)) return 2048;
  if (/lcd|cinture/i.test(n)) return 1024;
  return 512;
};
function wantTex(tex, n, normal) {
  if (!tex) return null;
  const e = texOut.get(tex) || { max: 0, normal: false };
  e.max = Math.max(e.max, roleMax(n, normal)); e.normal = e.normal || normal;
  texOut.set(tex, e);
  return tex;
}
const matOut = [];
const matIndex = new Map();
for (const mat of mats) {
  const n = mname(mat);
  const bc = mat.getBaseColorTexture(), nm = mat.getNormalTexture(), em = mat.getEmissiveTexture();
  const spec = mat.getExtension('KHR_materials_specular');
  const o = {
    n, a: mat.getAlphaMode()[0], cut: mat.getAlphaCutoff(), ds: mat.getDoubleSided(),
    c: mat.getBaseColorFactor(), m: mat.getMetallicFactor(), r: mat.getRoughnessFactor(), e: mat.getEmissiveFactor(),
    map: wantTex(bc, n, false), nmap: wantTex(nm, n, true), ns: nm ? mat.getNormalScale() : 1, emap: wantTex(em, n, false),
    spec: spec ? [spec.getSpecularFactor(), ...spec.getSpecularColorFactor()] : null,
  };
  matIndex.set(mat, matOut.length); matOut.push(o);
}
// encode, deduplicated by content across cars
for (const [tex, e] of texOut) {
  const src = Buffer.from(tex.getImage());
  const hash = crypto.createHash('sha1').update(src).digest('hex').slice(0, 16);
  const meta = await sharp(src).metadata();
  const max = Math.min(e.max, Math.max(meta.width, meta.height));
  let img = sharp(src).resize({ width: max, height: max, fit: 'inside', withoutEnlargement: true });
  const opaque = !meta.hasAlpha || (await sharp(src).stats()).isOpaque;
  if (opaque) img = img.removeAlpha();
  const file = hash + '_' + max + '.webp';
  const fp = path.join(OUT, 'tex', file);
  if (!fs.existsSync(fp)) await img.webp({ quality: e.normal ? 92 : 84, alphaQuality: 90, effort: 5 }).toFile(fp);
  e.file = file; e.alpha = !opaque;
}
const texList = [...texOut.values()].map(e => e.file);
const texIdx = new Map([...texOut.keys()].map((t, i) => [t, i]));
for (const o of matOut) for (const k of ['map', 'nmap', 'emap']) o[k] = o[k] ? texIdx.get(o[k]) : -1;

// ---------- geometry building ----------
function sub(mat, ix, tf) {
  // compact the referenced vertices of a material group into one geometry, transformed
  const g = groups.get(mat), map = new Map(), pos = [], nor = [], uv = [], idx = [];
  for (const i of ix) {
    let j = map.get(i);
    if (j === undefined) {
      j = pos.length / 3; map.set(i, j);
      const [p, nn] = tf(g.pos.slice(i * 3, i * 3 + 3), g.nor.slice(i * 3, i * 3 + 3));
      pos.push(...p); nor.push(...nn); uv.push(g.uv[i * 2], g.uv[i * 2 + 1]);
    }
    idx.push(j);
  }
  return { mat, pos: Float32Array.from(pos), nor: Float32Array.from(nor), uv: Float32Array.from(uv), idx: Uint32Array.from(idx) };
}
// prune: for the far-away levels, small disconnected pieces are dropped once they are below the
// error (the models are built from many small shells, which simplification alone cannot reduce)
MeshoptSimplifier.useExperimentalFeatures = true;
function simplify(G, ratio, err, prune) {
  const tri = G.idx.length / 3;
  if (ratio >= 1 || tri < 64) return G;
  const target = Math.max(prune ? 0 : 36, Math.floor(G.idx.length * ratio / 3) * 3);
  const [out] = MeshoptSimplifier.simplify(G.idx, G.pos, 3, target, err, prune ? ['Prune'] : []);
  if (!out.length) return null;
  return compact(Object.assign({}, G, { idx: out }));
}
// The lower levels: errors in metres, and the normals and UVs count as well as the shape, or the
// simplifier slides vertices across the texture and the livery smears into blotches. The tolerance
// has to stay under about 2 cm: the models are nested shells (paint under carbon, each simplified
// on its own), and at 6 cm the inner one comes through the outer as pale patches. No pruning of
// small pieces either: a wing is many small pieces.
function simplifyLow(G, ratio, err) {
  const tri = G.idx.length / 3;
  if (ratio >= 1 || tri < 48) return G;
  const n = G.pos.length / 3, attr = new Float32Array(n * 5);
  for (let i = 0; i < n; i++) { attr.set(G.nor.subarray(i * 3, i * 3 + 3), i * 5); attr.set(G.uv.subarray(i * 2, i * 2 + 2), i * 5 + 3); }
  const target = Math.max(36, Math.floor(G.idx.length * ratio / 3) * 3);
  const [out] = MeshoptSimplifier.simplifyWithAttributes(G.idx, G.pos, 3, attr, 5, [0.15, 0.15, 0.15, 0.8, 0.8], null, target, err, ['ErrorAbsolute']);
  if (!out.length) return null;
  return compact(Object.assign({}, G, { idx: out }));
}
function compact(G) {
  const n = G.pos.length / 3, map = new Int32Array(n).fill(-1); let k = 0;
  for (const i of G.idx) if (map[i] < 0) map[i] = k++;
  const pos = new Float32Array(k * 3), nor = new Float32Array(k * 3), uv = new Float32Array(k * 2);
  for (let i = 0; i < n; i++) if (map[i] >= 0) { pos.set(G.pos.subarray(i * 3, i * 3 + 3), map[i] * 3); nor.set(G.nor.subarray(i * 3, i * 3 + 3), map[i] * 3); uv.set(G.uv.subarray(i * 2, i * 2 + 2), map[i] * 2); }
  return Object.assign({}, G, { pos, nor, uv, idx: Uint32Array.from(G.idx, i => map[i]) });
}
// ---------- the bodywork of the full level ----------
// The normals count as much as the shape here (2026-12-27). Thinned by shape alone, a flat panel lost the narrow
// triangles that carry its rounded edge, the edge's turned normals were spread over the whole panel, and every
// reflection on it broke along the triangles: half of the car's pixels stood more than 3 degrees off the original.
// normal: metres of error for a normal a whole unit off (0.05, some 3 degrees, weighs as 1 cm);
// slide: the same for a metre of livery slid, lettering: for a metre of a thin layer's; weave: the share of it for a
// tiled weave.
const SMOOTH = { normal: 0.2, slide: 0.3, lettering: 1, weave: 0.3 };
// All surfaces of a car share one allowed error, found so that the car comes out at its number of triangles: they go
// where they are seen to matter, not the same share to each surface.
// share: triangles kept, of the original's; least, most: m, the error is looked for between them; unseen: times that
// error for what nobody can see; layer: the most error (m) for lettering and small plates on a panel; lift, sunk: m,
// see raiseLayer; small: m, a piece up to this large keeps its shape
const BODY = { share: 0.33, least: 0.0005, most: 0.02, unseen: 4, layer: 0.0012, lift: 0.0008, sunk: 0.006, small: 0.04 };
const TRIES = 8; // to find that error
const SHOWN = 0.03; // the share of a face's pixels to be seen before it counts (a lining's edge always shows a few)
const triangles = Gs => Gs.reduce((sum, G) => sum + G.idx.length / 3, 0);
// the smallest error between lo and hi with which thinned(error), a list of surfaces, has at most wanted triangles
function errorFor(wanted, lo, hi, thinned) {
  for (let k = 0; k < TRIES; k++) {
    const err = Math.sqrt(lo * hi);
    if (triangles(thinned(err)) > wanted) lo = err; else hi = err;
  }
  return hi;
}
// Round the driver's eye and the T-cam (js/r3-car.js EYE, tcamEye; the car's frame, m) a normal counts up to 2.5
// times as much: the halo and the cockpit's edge fill the picture there. Where it counts more than keep times,
// the shape too is held to that share of the error (error).
const EYES = [[0.52, 0.81, 0], [0.05, 1.14, 0]], CLOSE = { from: 0.4, to: 1.2, more: 1.5, error: 0.35, keep: 1.6 };
function closeness(x, y, z) {
  const d = Math.min(...EYES.map(e => Math.hypot(x - e[0], y - e[1], z - e[2])));
  const t = Math.max(0, Math.min(1, (CLOSE.to - d) / (CLOSE.to - CLOSE.from)));
  return 1 + CLOSE.more * t * t * (3 - 2 * t);
}
// metres of car per unit of texture, less for a tiled weave (under 0.4 m): it may slide a little, not stretch
function metresPerUnit(G) {
  let area = 0, inTexture = 0;
  for (let t = 0; t < G.idx.length; t += 3) {
    const [a, b, c] = [G.idx[t], G.idx[t + 1], G.idx[t + 2]];
    const edge = (i, j) => [0, 1, 2].map(k => G.pos[i * 3 + k] - G.pos[j * 3 + k]), flat = (i, k) => G.uv[i * 2 + k] - G.uv[a * 2 + k];
    area += Math.hypot(...cross(edge(b, a), edge(c, a)));
    inTexture += Math.abs(flat(b, 0) * flat(c, 1) - flat(c, 0) * flat(b, 1));
  }
  const m = inTexture > 1e-9 ? Math.sqrt(area / inTexture) : 0;
  return m < 0.4 ? m * SMOOTH.weave : m;
}
// Surfaces simplified by shape, normals and texture together, all in one go: where two materials meet, both sides move
// as one and no slit opens. Each kept vertex is moved to where it stands best for the surface it now stands for (place
// and texture place; its normal stays the original's there, for fitNormals). Null for a surface with nothing left.
// lettering: a thin layer, whose vertices stay where they were: moved, its border showed what lies beside it in the picture
function simplifySmooth(Gs, err, lettering = false) {
  if (!Gs.length) return [];
  const all = merge(Gs), n = all.pos.length / 3, attr = new Float32Array(n * 5), perUnit = Gs.map(G => metresPerUnit(G) || 1);
  const owner = Uint8Array.from(Gs.flatMap((G, k) => Array(G.pos.length / 3).fill(k))), near = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    near[i] = closeness(all.pos[i * 3], all.pos[i * 3 + 1], all.pos[i * 3 + 2]);
    for (let j = 0; j < 3; j++) attr[i * 5 + j] = all.nor[i * 3 + j] * near[i];
    for (let j = 0; j < 2; j++) attr[i * 5 + 3 + j] = all.uv[i * 2 + j] * perUnit[owner[i]];
  }
  const { idx, pos } = all, slide = (lettering ? SMOOTH.lettering : SMOOTH.slide) / MeshoptSimplifier.getScale(pos, 3);
  const weights = [SMOOTH.normal, SMOOTH.normal, SMOOTH.normal, slide, slide], fewest = Math.min(36, idx.length);
  // (both write the triangles left to the front of idx, and give their number of corners)
  const thin = (count, error, locked) => {
    const what = [idx.subarray(0, count), pos, 3, attr, 5, weights, locked, Math.min(fewest, count), error, ['ErrorAbsolute']];
    if (!lettering) return MeshoptSimplifier.simplifyWithUpdate(...what)[0];
    const [left] = MeshoptSimplifier.simplifyWithAttributes(...what);
    idx.set(left);
    return left.length;
  };
  // (round the driver's eye an outline that is a few millimetres off shows its corners: thinned finely, then kept
  // while the rest goes on)
  const fine = thin(idx.length, err * CLOSE.error, null), kept = thin(fine, err, Uint8Array.from(near, x => (x > CLOSE.keep ? 1 : 0)));
  const uv = new Float32Array(n * 2), left = Gs.map(() => []);
  for (let i = 0; i < n; i++) for (let j = 0; j < 2; j++) uv[i * 2 + j] = attr[i * 5 + 3 + j] / perUnit[owner[i]];
  for (let t = 0; t < kept; t += 3) left[owner[idx[t]]].push(idx[t], idx[t + 1], idx[t + 2]);
  return Gs.map((G, k) => (left[k].length ? compact(Object.assign({}, G, { pos, nor: all.nor, uv, idx: Uint32Array.from(left[k]) })) : null));
}
// a small part thinned by shape alone (its vertices are where they always were), its normals then fitted
function thinShaded(G, ratio, err) {
  const thin = simplify(G, ratio, err, false);
  return thin && thin !== G ? fitNormals([thin], [G], { reach: 0.006, step: 0.006 })[0] : thin;
}
// a low level's surfaces, their normals fitted to the full surfaces they came from
function shadeLow(low, full, err) {
  return fitNormals(low, low.map(G => full.find(F => F.mat === G.mat)), { reach: err * 1.5, step: 0.03 });
}
// a surface's pieces, joined where they meet even if a picture's seam parts them: the triangles of each
function piecesOf(G) {
  const first = new Map(), at = Uint32Array.from({ length: G.pos.length / 3 }, (_, i) => {
    const place = G.pos.subarray(i * 3, i * 3 + 3).join();
    if (!first.has(place)) first.set(place, i);
    return first.get(place);
  });
  return components({ pos: G.pos, idx: G.idx.map(i => at[i]) }).map(c => c.tris);
}
// how large the piece of G with these triangles is, corner to corner of its box (m)
function sizeOf(G, tris) {
  const lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9];
  for (const t of tris) for (let k = 0; k < 9; k++) {
    const j = k % 3, x = G.pos[G.idx[t + (k - j) / 3] * 3 + j];
    lo[j] = Math.min(lo[j], x);
    hi[j] = Math.max(hi[j], x);
  }
  return Math.hypot(...lo.map((x, j) => hi[j] - x));
}
// a surface in parts: what is seen from anywhere outside, screws and other small pieces of that by themselves, what never
// is, and the thin layers, those on the same surfaces together ({ G, on: the numbers of those surfaces, height: m above them })
function splitSurface(G, seen, layerOf) {
  const open = [], small = [], shut = [], layers = new Map();
  for (const tris of piecesOf(G)) {
    const visible = tris.some(t => seen[t / 3]), lies = visible ? layerOf(tris) : null, key = lies && lies.on.join();
    if (lies && !layers.has(key)) layers.set(key, { idx: [], on: lies.on, height: lies.height });
    const inOpen = sizeOf(G, tris) < BODY.small ? small : open, to = lies ? layers.get(key).idx : visible ? inOpen : shut;
    for (const t of tris) to.push(G.idx[t], G.idx[t + 1], G.idx[t + 2]);
  }
  const part = idx => (idx.length ? compact(Object.assign({}, G, { idx: Uint32Array.from(idx) })) : null);
  return { open: part(open), small: part(small), shut: part(shut), layers: [...layers.values()].map(l => ({ G: part(l.idx), on: l.on, height: l.height })) };
}
const listOf = p => [p.open, p.small, p.shut, ...p.layers.map(l => l.G)].filter(Boolean);
// the layers laid back each on the surfaces that carried it, the lowest first: a layer may carry the next
function raiseLayers(thinned, heightOver) {
  const order = thinned.flatMap(p => p.layers).filter(l => l.G).sort((a, b) => a.height - b.height);
  for (const l of order) {
    const carriers = l.on.flatMap(k => listOf(thinned[k])), heightBefore = (p, facing) => heightOver(l.on, p, facing);
    l.G = raiseLayer(l.G, carriers, { lift: BODY.lift, most: BODY.sunk, heightBefore });
  }
}
// the full level's bodywork: all surfaces in parts, thinned with one tolerance, the layers laid back, the normals fitted
function fullBody(Gs) {
  const { layerOf, heightOver } = layersOf(Gs), opaque = Gs.map(G => matOut[matIndex.get(G.mat)].a === 'O');
  const list = Gs.map((G, k) => ({ G, occ: opaque[k] })), looks = { px: 0.006, n: 100, yMin: -1, eps: 0.002 };
  const seen = visible(list, looks), shown = visible(list, Object.assign({ front: true, share: SHOWN }, looks));
  const parts = sinkCovered(Gs, opaque, shown).map((G, k) => splitSurface(G, seen[k], tris => layerOf(k, tris)));
  // (one kind of all surfaces' parts, thinned together and put back in its places)
  const together = (kind, err) => {
    const there = parts.filter(p => p[kind]), thin = simplifySmooth(there.map(p => p[kind]), err);
    return parts.map(p => (p[kind] ? thin[there.indexOf(p)] : null));
  };
  const thinned = err => {
    const open = together('open', err), shut = together('shut', Math.min(BODY.most, err * BODY.unseen));
    // (the vertices of lettering and of small pieces stay in their places: moved by millimetres a screw's head loses its shape)
    const inPlace = G => G && simplifySmooth([G], Math.min(err, BODY.layer), true)[0];
    return parts.map((p, k) => ({
      open: open[k], small: inPlace(p.small), shut: shut[k], layers: p.layers.map(l => Object.assign({}, l, { G: inPlace(l.G) })),
    }));
  };
  const err = errorFor(BODY.share * triangles(Gs), BODY.least, BODY.most, e => thinned(e).flatMap(listOf)), best = thinned(err);
  raiseLayers(best, heightOver);
  console.log(ID, 'body', triangles(best.flatMap(listOf)), 'triangles, error', (err * 1000).toFixed(2), 'mm');
  const left = best.map((p, k) => ({ list: listOf(p), from: Gs[k] })).filter(p => p.list.length);
  return fitNormals(left.map(p => merge(p.list)), left.map(p => p.from));
}
// several pieces in one (with the first one's material)
function merge(list) {
  const flat = k => Float32Array.from(list.flatMap(G => [...G[k]])), idx = [];
  let base = 0;
  for (const G of list) {
    for (const i of G.idx) idx.push(base + i);
    base += G.pos.length / 3;
  }
  return Object.assign({}, list[0], { pos: flat('pos'), nor: flat('nor'), uv: flat('uv'), idx: Uint32Array.from(idx) });
}
const shiftTf = (p, n) => [[p[0] + DX, p[1] + DY, p[2]], n];
// spinning parts: in the wheel's own frame (axle along z); steer-only parts: offset from the centre
const wheelTf = W => (p, n) => [toWheel(W, p), W.R.map(r => r[0] * n[0] + r[1] * n[1] + r[2] * n[2])];
const hubTf = W => (p, n) => [[p[0] - W.c[0], p[1] - W.c[1], p[2] - W.c[2]], n];
const swTf = (p, n) => [toW(p[0], p[1], p[2]), dirW(n[0], n[1], n[2])];

// interior and small cockpit-only parts are left out of the low detail level
const lowSkip = n => /cinture|chrome|black_s|cockpit|kers|led|lcd|indicator|revs|whitelight|tag_|^black$|negro/i.test(n);

const chunks = []; let off = 0;
function put(arr) { const b = Buffer.from(arr.buffer, arr.byteOffset, arr.byteLength); const pad = (4 - (b.length % 4)) % 4; const o = off; chunks.push(b, Buffer.alloc(pad)); off += b.length + pad; return [o, arr.length]; }
// positions and UVs are stored as 16-bit steps across their own range (decoded on load):
// over a 6 m car that is a step of 0.1 mm
function quant(a, k) {
  const lo = new Array(k).fill(1e9), hi = new Array(k).fill(-1e9);
  for (let i = 0; i < a.length; i++) { lo[i % k] = Math.min(lo[i % k], a[i]); hi[i % k] = Math.max(hi[i % k], a[i]); }
  const sc = lo.map((l, j) => (hi[j] - l) / 65535 || 1);
  const q = Uint16Array.from(a, (x, i) => Math.round((x - lo[i % k]) / sc[i % k]));
  return [...put(q), lo, sc];
}
// Vertices that are the same once stored (position, normal and UV alike) become one, and the triangles and
// vertices are put in the order the GPU's caches like: the same picture for less vertex work. The triangles
// of a blended surface keep their order (it is their drawing order).
let vBefore = 0, vAfter = 0;
function tidy(G, blend) {
  const n = G.pos.length / 3, lo = [1e9, 1e9, 1e9, 1e9, 1e9], hi = lo.map(x => -x);
  for (let i = 0; i < n; i++) for (let j = 0; j < 5; j++) { const x = j < 3 ? G.pos[i * 3 + j] : G.uv[i * 2 + j - 3]; lo[j] = Math.min(lo[j], x); hi[j] = Math.max(hi[j], x); }
  const sc = lo.map((l, j) => (hi[j] - l) / 65535 || 1), map = new Map(), to = new Uint32Array(n), first = [], packed = octahedral(G.nor);
  for (let i = 0; i < n; i++) {
    const k = [0, 1, 2].map(j => Math.round((G.pos[i * 3 + j] - lo[j]) / sc[j])).join() + '|' + packed[i * 2] + ',' + packed[i * 2 + 1] + '|' + [0, 1].map(j => Math.round((G.uv[i * 2 + j] - lo[3 + j]) / sc[3 + j])).join();
    let v = map.get(k);
    if (v === undefined) { v = first.length; map.set(k, v); first.push(i); }
    to[i] = v;
  }
  let idx = [];
  for (let t = 0; t < G.idx.length; t += 3) { const a = to[G.idx[t]], b = to[G.idx[t + 1]], c = to[G.idx[t + 2]]; if (a !== b && b !== c && a !== c) idx.push(a, b, c); }
  idx = Uint32Array.from(idx);
  // (it puts new numbers in idx and says which old vertex each stands for)
  let names = null;
  if (!blend) { const [remap] = MeshoptEncoder.reorderMesh(idx, true, false); names = new Uint32Array(first.length); remap.forEach((to2, from) => { if (to2 !== 0xffffffff) names[to2] = from; }); }
  const at = new Int32Array(first.length).fill(-1), ord = [];
  for (const i of idx) if (at[i] < 0) { at[i] = ord.length; ord.push(first[names ? names[i] : i]); }
  const pick = (a, k) => { const o = new Float32Array(ord.length * k); ord.forEach((i, q) => o.set(a.subarray(i * k, i * k + k), q * k)); return o; };
  vBefore += n; vAfter += ord.length;
  return Object.assign({}, G, { pos: pick(G.pos, 3), nor: pick(G.nor, 3), uv: pick(G.uv, 2), idx: Uint32Array.from(idx, i => at[i]) });
}
function pack(G, col, asIs) {
  if (!col && !asIs) G = tidy(G, G.mat && matOut[matIndex.get(G.mat)].a === 'B');
  const r = { m: matIndex.get(G.mat), pos: quant(G.pos, 3), nor: put(octahedral(G.nor)), uv: quant(G.uv, 2) };
  r.idx = G.pos.length / 3 > 65535 ? ['u32', ...put(G.idx)] : ['u16', ...put(Uint16Array.from(G.idx))];
  if (col) r.col = put(col);
  return r;
}
let triCount = [0, 0, 0, 0];
// The low levels (mid, far). All of a car's surfaces are simplified together, so where paint meets carbon
// the two move as one and no gap opens; what is never or barely seen from outside goes first (the
// far level is only ever seen from above the road), and the UVs count in metres of livery slid, not in
// units of texture (a carbon weave that repeats every few centimetres used to hold every triangle it
// covered). Tolerances: mid about 1 cm (at 34 m a pixel is about 4 cm), far 3 cm (at 130 m a pixel is 14 cm).
// Most of the old levels' dark patches were a shell a millimetre or two under the paint, coming through once the two
// were simplified: what stands under another surface by 0.8 mm or more counts as unseen, and goes.
// Decals are simplified apart, and then laid back on the simplified skin under them: left to themselves they sank
// into it and half a logo was gone.
// seams: the pictures' seams are kept (2026-12-27: joined across them, a wedge of livery slid by some centimetres).
// body: triangles kept of the bodywork's, whose tolerance is found from it, between err and most.
const LOWS = { 1: { err: 0.008, most: 0.013, body: 0.083, seams: true, wErr: 0.008, hErr: 0.01, hShare: 0.04, dErr: 0.005, lift: 0.004, wn: 0.15, ku: 8, yMin: -0.3, share: 0.005 }, 2: { err: 0.03, wErr: 0.04, hErr: 0.05, hShare: 0.12, dErr: 0.015, lift: 0.008, wn: 0.07, ku: 1.5, yMin: -0.05, share: 0.03 } };
const blends = G => matOut[matIndex.get(G.mat)].a === 'B';
// each decal vertex moved onto the skin nearest it (within 5 cm), facing its way, and a few millimetres off it
function layOn(D, skins, lift) {
  const C = 0.08, cell = new Map(), key = (x, y, z) => x + ',' + y + ',' + z, T = [];
  for (const G of skins) for (let t = 0; t < G.idx.length; t += 3) {
    const p = [0, 1, 2].map(j => [...G.pos.subarray(G.idx[t + j] * 3, G.idx[t + j] * 3 + 3)]), id = T.push(p) - 1;
    const lo = [0, 1, 2].map(j => Math.floor((Math.min(p[0][j], p[1][j], p[2][j]) - 0.05) / C)), hi = [0, 1, 2].map(j => Math.floor((Math.max(p[0][j], p[1][j], p[2][j]) + 0.05) / C));
    for (let x = lo[0]; x <= hi[0]; x++) for (let y = lo[1]; y <= hi[1]; y++) for (let z = lo[2]; z <= hi[2]; z++) { const k = key(x, y, z), c = cell.get(k); c ? c.push(id) : cell.set(k, [id]); }
  }
  const sub3 = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], pos = D.pos.slice();
  for (let i = 0; i < pos.length; i += 3) {
    const o = [D.pos[i], D.pos[i + 1], D.pos[i + 2]], n = [D.nor[i], D.nor[i + 1], D.nor[i + 2]], l = Math.hypot(...n) || 1, nn = n.map(x => x / l);
    let best = null;
    for (const id of cell.get(key(...o.map(x => Math.floor(x / C)))) || []) {
      // where the line through the vertex along its normal meets the triangle
      const [a, b, c] = T[id], e1 = sub3(b, a), e2 = sub3(c, a), h = [nn[1] * e2[2] - nn[2] * e2[1], nn[2] * e2[0] - nn[0] * e2[2], nn[0] * e2[1] - nn[1] * e2[0]], det = dot(e1, h);
      if (Math.abs(det) < 1e-9) continue;
      const s0 = sub3(o, a), u = dot(s0, h) / det; if (u < -0.02 || u > 1.02) continue;
      const q = [s0[1] * e1[2] - s0[2] * e1[1], s0[2] * e1[0] - s0[0] * e1[2], s0[0] * e1[1] - s0[1] * e1[0]], v = dot(nn, q) / det; if (v < -0.02 || u + v > 1.02) continue;
      const t = dot(e2, q) / det;
      if (Math.abs(t) < 0.05 && (best == null || Math.abs(t) < Math.abs(best))) best = t;
    }
    if (best != null) for (let j = 0; j < 3; j++) pos[i + j] = o[j] + nn[j] * (best + lift);
  }
  return Object.assign({}, D, { pos });
}
// (what is seen is found once: the surfaces for a tolerance, err (m), come from the function they give)
function lowJoint(Gs, occl, L) {
  // (the tail light too: the game finds it by its own material, to flash it)
  const lamp = G => /rear_light|rtt_light/i.test(mname(G.mat)), decals = Gs.filter(blends), skins = Gs.filter(G => !blends(G) && !lamp(G)), lamps = Gs.filter(G => lamp(G) && !blends(G));
  const thinSkins = lowSkin(skins, occl, L), thinLamps = lowSkin(lamps, [], Object.assign({}, L, { keep: true }));
  const thinDecals = lowSkin(decals, skins.concat(occl), L);
  return err => {
    const out = thinSkins(err).concat(thinLamps(Math.min(err, 0.006)));
    return out.concat(thinDecals(Math.min(err, L.dErr)).map(D => layOn(D, out, L.lift)));
  };
}
function lowSkin(Gs, occl, L) {
  if (!Gs.length) return () => [];
  const list = Gs.map(G => ({ G, occ: matOut[matIndex.get(G.mat)].a === 'O' })), all = list.concat(occl.map(G => ({ G, occ: true })));
  const keep = visible(all, { px: 0.004, n: 150, yMin: L.yMin, share: blends(Gs[0]) ? L.share : Math.max(L.share, 0.02), eps: blends(Gs[0]) ? 0.004 : 0.0008 }).slice(0, Gs.length);
  const J = join(Gs, keep);
  return err => (J.idx.length ? thinJoined(Gs, J, L, err) : []);
}
// the surfaces Gs, joined in J, thinned as one and parted again
function thinJoined(Gs, J, L, err) {
  const ku = L.ku / MeshoptSimplifier.getScale(J.pos, 3);
  const [out] = MeshoptSimplifier.simplifyWithAttributes(J.idx, J.pos, 3, J.attr, 5, [L.wn, L.wn, L.wn, ku, ku], null, 36, err, L.keep ? ['ErrorAbsolute'] : ['ErrorAbsolute', 'Prune', ...(L.seams ? [] : ['Permissive'])]);
  // back to one part per surface. Where a corner has come to rest on the neighbouring surface's vertex, the
  // triangle goes to the surface two of its corners are on and the third takes that surface's own
  // texture place there, carried on from its nearest triangle.
  const near = k => {
    // this surface's own triangles in 6 cm cells
    const cell = new Map(), key = (x, y, z) => Math.floor(x / 0.06) + ',' + Math.floor(y / 0.06) + ',' + Math.floor(z / 0.06);
    for (let t = 0; t < J.idx.length; t += 3) if (J.src[J.idx[t]] === k) for (let j = 0; j < 3; j++) { const i = J.idx[t + j] * 3, q = key(J.pos[i], J.pos[i + 1], J.pos[i + 2]); const c = cell.get(q) || []; cell.set(q, c); if (c[c.length - 1] !== t) c.push(t); }
    return p => {
      const c = p.map(x => Math.floor(x / 0.06)); let bd = 1e9, best = -1;
      for (let x = -1; x <= 1; x++) for (let y = -1; y <= 1; y++) for (let z = -1; z <= 1; z++) for (const t of cell.get((c[0] + x) + ',' + (c[1] + y) + ',' + (c[2] + z)) || []) {
        let m = 1e9; for (let j = 0; j < 3; j++) { const i = J.idx[t + j] * 3; m = Math.min(m, Math.hypot(J.pos[i] - p[0], J.pos[i + 1] - p[1], J.pos[i + 2] - p[2])); }
        if (m < bd) { bd = m; best = t; }
      }
      return best;
    };
  };
  const res = [];
  Gs.forEach((G0, k) => {
    const map = new Map(), pos = [], nor = [], uv = [], idx = []; let find = null;
    const own = i => {
      let v = map.get(i);
      if (v !== undefined) return v;
      const p = [...J.pos.subarray(i * 3, i * 3 + 3)], nn = [...J.attr.subarray(i * 5, i * 5 + 3)]; let u = [J.uv[i * 2], J.uv[i * 2 + 1]];
      if (J.src[i] !== k) {
        mixed++;
        find = find || near(k);
        const t = find(p);
        if (t < 0) return -1;
        const [a, e, f] = [0, 1, 2].map(j => J.idx[t + j]), A = J.pos.subarray(a * 3, a * 3 + 3), d = (i2) => [0, 1, 2].map(j => J.pos[i2 * 3 + j] - A[j]), e1 = d(e), e2 = d(f), w = p.map((x, j) => x - A[j]), dot = (x, y) => x[0] * y[0] + x[1] * y[1] + x[2] * y[2];
        const g11 = dot(e1, e1), g12 = dot(e1, e2), g22 = dot(e2, e2), D = g11 * g22 - g12 * g12, cl = x => Math.max(-1, Math.min(2, x));
        const s1 = D > 1e-14 ? cl((g22 * dot(w, e1) - g12 * dot(w, e2)) / D) : 0, s2 = D > 1e-14 ? cl((g11 * dot(w, e2) - g12 * dot(w, e1)) / D) : 0;
        u = [0, 1].map(j => J.uv[a * 2 + j] + s1 * (J.uv[e * 2 + j] - J.uv[a * 2 + j]) + s2 * (J.uv[f * 2 + j] - J.uv[a * 2 + j]));
      }
      v = pos.length / 3; map.set(i, v); pos.push(...p); nor.push(...nn); uv.push(...u);
      return v;
    };
    for (let t = 0; t < out.length; t += 3) {
      const [a, e, f] = [J.src[out[t]], J.src[out[t + 1]], J.src[out[t + 2]]], home = a === e || a === f ? a : e === f ? e : a;
      if (home !== k) continue;
      const tri = [0, 1, 2].map(j => own(out[t + j]));
      if (tri.some(v => v < 0)) { lost++; continue; }
      idx.push(...tri);
    }
    if (idx.length) res.push({ mat: G0.mat, pos: Float32Array.from(pos), nor: Float32Array.from(nor), uv: Float32Array.from(uv), idx: Uint32Array.from(idx) });
  });
  return res;
}
let mixed = 0, lost = 0;
function lod(level) {
  const body = [], W = {};
  const add = (to, G) => { if (!G) return; triCount[level] += G.idx.length / 3; to.push(pack(G)); };
  if (level === 0) for (const G of fullBody([...parts.body].map(([m, ix]) => sub(m, ix, shiftTf)))) add(body, G);
  else {
    const L = LOWS[level], full = [...parts.body].filter(([m]) => !lowSkip(mname(m))).map(([m, ix]) => sub(m, ix, shiftTf));
    const thin = lowJoint(full, [], L), err = L.body ? errorFor(L.body * triangles(full), L.err, L.most, thin) : L.err;
    mixed = lost = 0; // (counted for the tolerance chosen, not for the tries)
    for (const G of shadeLow(thin(err), full, err)) add(body, G);
  }
  for (const k of ['FL', 'FR', 'RL', 'RR']) {
    const w = wheels[k], c = [w.c[0] + DX, w.c[1] + DY, w.c[2]], ps = [], hub = [];
    if (level === 0) {
      for (const [mat, ix] of parts[k]) add(ps, thinShaded(sub(mat, ix, wheelTf(w)), 0.45, 0.001));
      for (const [mat, ix] of parts[k + 'h']) add(hub, thinShaded(sub(mat, ix, hubTf(w)), 0.45, 0.001));
    } else {
      const L = LOWS[level], spin = [...parts[k]].map(([m, ix]) => sub(m, ix, wheelTf(w))), still = [...parts[k + 'h']].map(([m, ix]) => sub(m, ix, hubTf(w)));
      const tyre = G => isTyre(mname(G.mat)), tyres = spin.filter(tyre), rim = spin.filter(G => !tyre(G));
      // (the model's own tyre, which the game replaces with its own, only gives it the bead's radius: as it was)
      for (const G of tyres) add(ps, level === 1 ? simplifyLow(G, 0.1, 0.008) : simplifyLow(G, 0.05, 0.014));
      for (const G of shadeLow(lowJoint(rim, tyres.concat(still), L)(L.wErr), rim, L.wErr)) add(ps, G);
      for (const G of shadeLow(lowJoint(still, spin, Object.assign({}, L, { share: L.hShare }))(L.hErr), still, L.hErr)) add(hub, G);
    }
    W[k] = { c, r: w.r, w: w.w, q: w.q, parts: ps, hub };
  }
  return { body, wheels: W };
}
const lods = [lod(0), lod(1)], farL = lod(2);

// the shadow mesh: the whole car in one mesh, shape only, for the sun's shadow maps. Their texels
// are 10 cm and more, so it can go far lower than anything drawn on screen
{
  const pos = [], idx = [];
  const addG = G => { if (!G) return; const base = pos.length / 3; for (const x of G.pos) pos.push(x); for (const i of G.idx) idx.push(base + i); };
  for (const [mat, ix] of parts.body) if (matOut[matIndex.get(mat)].a !== 'B' && !lowSkip(mname(mat))) addG(simplify(sub(mat, ix, shiftTf), 0.02, 0.05, true));
  for (const k of ['FL', 'FR', 'RL', 'RR']) for (const bucket of [parts[k], parts[k + 'h']]) for (const [mat, ix] of bucket) addG(simplify(sub(mat, ix, shiftTf), 0.02, 0.05, true));
  triCount[3] = idx.length / 3;
  var shadowG = pack({ mat: null, pos: Float32Array.from(pos), nor: new Float32Array(pos.length), uv: new Float32Array(pos.length / 3 * 2), idx: Uint32Array.from(idx) });
  delete shadowG.m;
}

// steering wheel: full detail, in its own frame. The screen's UVs are laid out over its face
// so the game can show its live display there.
const swParts = [];
let swTris = 0;
const swV = [1e9, -1e9]; // grip search
for (const [mat, ix] of parts.sw) {
  const G = mat === lcd.mat ? sub(mat, ix, swTf) : thinShaded(sub(mat, ix, swTf), 0.6, 0.0004);
  if (mat === lcd.mat) {
    let b = [1e9, 1e9, -1e9, -1e9];
    for (let i = 0; i < G.pos.length; i += 3) { b[0] = Math.min(b[0], G.pos[i]); b[1] = Math.min(b[1], G.pos[i + 1]); b[2] = Math.max(b[2], G.pos[i]); b[3] = Math.max(b[3], G.pos[i + 1]); }
    for (let i = 0; i < G.pos.length / 3; i++) { G.uv[i * 2] = (G.pos[i * 3] - b[0]) / (b[2] - b[0]); G.uv[i * 2 + 1] = (G.pos[i * 3 + 1] - b[1]) / (b[3] - b[1]); }
  }
  for (let i = 0; i < G.pos.length; i += 3) if (Math.abs(G.pos[i + 1]) < 0.025) { swV[0] = Math.min(swV[0], G.pos[i]); swV[1] = Math.max(swV[1], G.pos[i]); }
  swTris += G.idx.length / 3;
  swParts.push(pack(G, null, true)); // (as it is: the hands are placed by this mesh's own vertices)
}
// the hands close round the outer bars of the grips, a little in from the outermost edge
const gripX = Math.min(-swV[0], swV[1]) - 0.017;

// race-number plate on the nose: the top of the bodywork 1.9 m ahead of the axle line
function noseTop(x) {
  let y = -1;
  for (const [mat, ix] of parts.body) { if (!/paint|decal/i.test(mname(mat))) continue; const g = groups.get(mat); for (const i of ix) { const px = g.pos[i * 3] + DX; if (Math.abs(px - x) < 0.04 && Math.abs(g.pos[i * 3 + 2]) < 0.04) y = Math.max(y, g.pos[i * 3 + 1] + DY); } }
  return y;
}
const nose = { x: 2.4, y: noseTop(2.4), slope: (noseTop(2.5) - noseTop(2.3)) / 0.2 };

const meta = {
  v: 2, id: ID, name: NAME || ID, src: path.basename(SRC),
  mats: matOut, tex: texList, texAlpha: [...texOut.values()].map(e => !!e.alpha),
  sw: { c: [swC[0] + DX, swC[1] + DY, swC[2]], x: xW, y: yW, z: zW, grip: gripX, parts: swParts, lcd: matIndex.get(lcd.mat) },
  nose, lods, farL, shadow: shadowG,
};
const json = Buffer.from(JSON.stringify(meta));
const head = Buffer.alloc(8); head.write('SGPC', 0); head.writeUInt32LE(json.length, 4);
const pad = Buffer.alloc((4 - ((8 + json.length) % 4)) % 4, 32);
const bin = Buffer.concat(chunks);
fs.writeFileSync(path.join(OUT, ID + '.car'), Buffer.concat([head, json, pad, bin]));
console.log(ID, 'tris', triCount.map(Math.round), 'verts', vBefore, '->', vAfter, 'mixed', mixed, 'lost', lost, 'sw', swTris, 'grip', gripX.toFixed(3), 'swC', meta.sw.c.map(x => x.toFixed(3)).join(','), 'axis', zW.map(x => x.toFixed(2)).join(','),
  'wheels', Object.entries(lods[0].wheels).map(([k, w]) => k + ' ' + w.c.map(x => x.toFixed(2)).join(',') + ' r' + w.r.toFixed(3)).join(' | '),
  'nose', nose.y.toFixed(3), nose.slope.toFixed(2), 'bin', (bin.length / 1e6).toFixed(2) + 'MB', 'tex', texList.length);
