// The safety car's model (2026-12-13): converts the Khronos glTF sample "CarConcept" (Eric Chadwick, Darmstadt
// Graphics Group, CC BY 4.0, from a public domain model by Unity Fan) into js/assets/safetycar.js.
//   node tools/sc_prep.js assets-src/safetycar/CarConcept.glb
// Kept: the body, glass, lamps, mirrors, wheels, calipers, the seats and dash seen through the glass. Dropped: the
// engine, pedals, floor mats, axles, the licence plate (it carries the Khronos logos) and every texture; the game
// gives each part a plain material by kind. Out: every part's vertices (int16 over the car's box), normals (int8)
// and indices (uint16), in the game's frame: x forward, y up, z to the right, metres, the tyres on y = 0 and the
// origin halfway between the axles. The wheels' parts are stored about their own centres so they can turn.
const fs = require('fs'), path = require('path');
const src = process.argv[2], out = path.join(__dirname, '..', 'js', 'assets', 'safetycar.js');
const b = fs.readFileSync(src), jl = b.readUInt32LE(12), J = JSON.parse(b.slice(20, 20 + jl).toString());
const bin = b.slice(20 + jl + 8);
const DROP = /^(Engine|InteriorPedal|InteriorFloormats|Axles|License|InteriorRearHatch|BodyHoodInterior|BodyHoodUnder)/;
const KIND = { 'Paint 1 Carmine': 'paint1', 'Paint 2 Carmine': 'paint2', Glass: 'glass', Mirror: 'mirror', Headlight: 'head', Brakelight: 'tail', Signallight: 'signal', Brake: 'caliper', Disc: 'disc', Tireside: 'tyre', Tiretread: 'tyre', Rim2: 'rimc', Rim1: 'rimd', 'Interior 3 Carmine': 'seat', Hardware: 'metal', Dashboard: 'trim' };
const acc = (i) => { const a = J.accessors[i], v = J.bufferViews[a.bufferView], n = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 }[a.type];
  const T = { 5126: Float32Array, 5123: Uint16Array, 5125: Uint32Array, 5121: Uint8Array }[a.componentType];
  const off = (v.byteOffset || 0) + (a.byteOffset || 0), st = v.byteStride || n * T.BYTES_PER_ELEMENT, r = new T(a.count * n), dv = new DataView(bin.buffer, bin.byteOffset);
  for (let k = 0; k < a.count; k++) for (let c = 0; c < n; c++) { const o = off + k * st + c * T.BYTES_PER_ELEMENT; r[k * n + c] = T === Float32Array ? dv.getFloat32(o, true) : T === Uint16Array ? dv.getUint16(o, true) : T === Uint32Array ? dv.getUint32(o, true) : dv.getUint8(o); }
  return r; };
const mul = (A, B) => { const C = new Array(16).fill(0); for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) for (let k = 0; k < 4; k++) C[j * 4 + i] += A[k * 4 + i] * B[j * 4 + k]; return C; };
const trs = (n) => { if (n.matrix) return n.matrix; const [x, y, z, w] = n.rotation || [0, 0, 0, 1], [tx, ty, tz] = n.translation || [0, 0, 0], [sx, sy, sz] = n.scale || [1, 1, 1];
  return [(1 - 2 * (y * y + z * z)) * sx, 2 * (x * y + z * w) * sx, 2 * (x * z - y * w) * sx, 0, 2 * (x * y - z * w) * sy, (1 - 2 * (x * x + z * z)) * sy, 2 * (y * z + x * w) * sy, 0, 2 * (x * z + y * w) * sz, 2 * (y * z - x * w) * sz, (1 - 2 * (x * x + y * y)) * sz, 0, tx, ty, tz, 1]; };
const parts = [], WH = [];
function walk(ni, M, wheel, name) {
  const n = J.nodes[ni], W = mul(M, trs(n)), nm = n.name || name || '';
  if (DROP.test(nm)) return;
  const wh = /^Wheel(Front|Rear)(L|R)$/.exec(nm);
  if (wh) {
    wheel = (wh[1] === 'Front' ? 0 : 2) + (wh[2] === 'L' ? 0 : 1);
    // (its centre, and its axle, the wheel's own x, both in the game's frame; the front wheels are posed steered)
    WH[wheel] = { c: [W[14], W[13], -W[12]], a: [W[2], W[1], -W[0]] };
  }
  if (n.mesh != null) for (const p of J.meshes[n.mesh].primitives) {
    const mat = J.materials[p.material], kind = mat ? KIND[mat.name] || 'trim' : 'trim';
    if (mat && mat.name === 'License') continue;
    const P = acc(p.attributes.POSITION), N = acc(p.attributes.NORMAL), I = p.indices != null ? acc(p.indices) : Uint32Array.from({ length: P.length / 3 }, (_, i) => i);
    const pos = new Float32Array(P.length), nor = new Float32Array(N.length);
    for (let k = 0; k < P.length / 3; k++) {
      const x = P[k * 3], y = P[k * 3 + 1], z = P[k * 3 + 2];
      const wx = W[0] * x + W[4] * y + W[8] * z + W[12], wy = W[1] * x + W[5] * y + W[9] * z + W[13], wz = W[2] * x + W[6] * y + W[10] * z + W[14];
      const a = N[k * 3], c = N[k * 3 + 1], d = N[k * 3 + 2], nx = W[0] * a + W[4] * c + W[8] * d, ny = W[1] * a + W[5] * c + W[9] * d, nz = W[2] * a + W[6] * c + W[10] * d, l = Math.hypot(nx, ny, nz) || 1;
      // (glTF: y up, the nose toward +z, the right side toward -x; the game: x forward, y up, z right)
      pos[k * 3] = wz; pos[k * 3 + 1] = wy; pos[k * 3 + 2] = -wx;
      nor[k * 3] = nz / l; nor[k * 3 + 1] = ny / l; nor[k * 3 + 2] = -nx / l;
    }
    // (a calliper does not turn with its wheel)
    parts.push({ kind, wheel: kind === 'caliper' ? -1 : wheel, pos, nor, idx: I });
  }
  for (const c of n.children || []) walk(c, W, wheel, nm);
}
for (const r of J.scenes[J.scene || 0].nodes) walk(r, [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1], -1, '');
// the frame: tyres on the ground, the origin between the axles
const tyres = parts.filter(p => p.kind === 'tyre');
let y0 = Infinity; for (const p of tyres) for (let k = 1; k < p.pos.length; k += 3) y0 = Math.min(y0, p.pos[k]);
const centre = WH.map(w => w.c.slice());
const x0 = (centre[0][0] + centre[2][0]) / 2;
for (const p of parts) for (let k = 0; k < p.pos.length; k += 3) { p.pos[k] -= x0; p.pos[k + 1] -= y0; }
for (const c of centre) { c[0] -= x0; c[1] -= y0; }
// (each wheel's parts about its centre, turned straight: about the vertical so the axle points across the car)
for (const p of parts) if (p.wheel >= 0) {
  const c = centre[p.wheel], a = WH[p.wheel].a, sg = Math.sign(a[2]) || 1, f = Math.atan2(a[0] * sg, a[2] * sg), cf = Math.cos(f), sf = Math.sin(f);
  const rot = (A, k) => { const x = A[k], z = A[k + 2]; A[k] = x * cf - z * sf; A[k + 2] = x * sf + z * cf; };
  for (let k = 0; k < p.pos.length; k += 3) { p.pos[k] -= c[0]; p.pos[k + 1] -= c[1]; p.pos[k + 2] -= c[2]; rot(p.pos, k); rot(p.nor, k); }
}
let S = 0; for (const p of parts) for (const v of p.pos) S = Math.max(S, Math.abs(v)); S = Math.ceil(S * 100) / 100;
// packed: per part its uint16 indices, then int16 positions, then int8 normals (each block padded to 4 bytes)
const chunks = [], head = []; let off = 0;
const push = (u8) => { const pad = (4 - u8.length % 4) % 4; chunks.push(Buffer.from(u8.buffer, u8.byteOffset, u8.length), Buffer.alloc(pad)); const o = off; off += u8.length + pad; return o; };
let tris = 0;
for (const p of parts) {
  const nv = p.pos.length / 3; if (nv > 65535) throw new Error('part too big');
  const I = Uint16Array.from(p.idx), Q = new Int16Array(p.pos.length), Nn = new Int8Array(p.nor.length);
  for (let k = 0; k < Q.length; k++) Q[k] = Math.round(p.pos[k] / S * 32767);
  for (let k = 0; k < Nn.length; k++) Nn[k] = Math.round(p.nor[k] * 127);
  tris += I.length / 3;
  head.push([p.kind, p.wheel, nv, I.length, push(new Uint8Array(I.buffer)), push(new Uint8Array(Q.buffer)), push(new Uint8Array(Nn.buffer))]);
}
const all = Buffer.concat(chunks);
fs.writeFileSync(out, '// The safety car: "CarConcept" by Eric Chadwick, Darmstadt Graphics Group (Khronos glTF sample assets), CC BY 4.0,\n// from a public domain model by Unity Fan. Converted by tools/sc_prep.js.\n' +
  'F1.SCFile = ' + JSON.stringify({ S, wheels: centre.map(c => c.map(v => +v.toFixed(4))), parts: head, b: all.toString('base64') }) + ';\n');
console.log('parts', parts.length, 'tris', tris, 'scale', S, 'bytes', all.length, 'file', fs.statSync(out).size, 'wheels', JSON.stringify(centre.map(c => c.map(v => +v.toFixed(3)))));
