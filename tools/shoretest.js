#!/usr/bin/env node
// How far off the land is, as the harbour's water reads it from its table (js/r3-shoretable.js), against the true crossing of the line of
// sight with the water's edge: on a round bay, a long one, and one with a headland reaching into it. The table is read here as the
// shader reads it.
//   node tools/shoretest.js        exit code 1 when a bay has too many places that are far off
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm');

const LOOKS = 20000; // places and directions tried in each bay
const FAR_OFF = 0.25, ALLOWED = 0.01; // (a quarter off is a place in the shore's picture that is plainly wrong)
const LEAST = 14, FARTHEST = 4500; // metres: what the shader clamps to
const CORNERS = 1024;

globalThis.window = globalThis;
globalThis.F1 = {};
globalThis.THREE = {
  DataUtils: { toHalfFloat: v => v },
  DataTexture: class { constructor(data, width, height) { Object.assign(this, { data, width, height }); } },
  Vector3: class { constructor(x = 0, y = 0, z = 0) { Object.assign(this, { x, y, z }); } },
};
const file = path.join(__dirname, '..', 'js', 'r3-shoretable.js');
// (its half floats as plain numbers, which Node's typed arrays can hold)
vm.runInThisContext(fs.readFileSync(file, 'utf8').replace('new Uint16Array', 'new Float32Array'), { filename: file });

// a water's edge from the distance of its land in every direction
function edge(offAt) {
  const ring = [];
  for (let k = 0; k < CORNERS; k++) {
    const angle = 2 * Math.PI * k / CORNERS, off = offAt(angle);
    ring.push(off * Math.cos(angle), off * Math.sin(angle));
  }
  return ring;
}
const headland = angle => Math.exp(-(((angle - 2) / 0.12) ** 2));
const BAYS = {
  round: edge(() => 600),
  long: edge(a => 1 / Math.hypot(Math.cos(a) / 1800, Math.sin(a) / 350)),
  headland: edge(a => 900 - 550 * headland(a)),
};

function random(seed) {
  return () => {
    seed = (seed * 1103515245 + 12345) & 0x7fffffff;
    return seed / 0x7fffffff;
  };
}

// every crossing of a line of sight with the edge, as distances from where one stands
function crossings(ring, x, z, dx, dz) {
  const found = [];
  for (let k = 0; k < ring.length; k += 2) {
    const n = (k + 2) % ring.length;
    const ax = ring[k] - x, az = ring[k + 1] - z, ex = ring[n] - ring[k], ez = ring[n + 1] - ring[k + 1];
    const across = dx * ez - dz * ex;
    if (!across) continue;
    const along = (ax * ez - az * ex) / across, at = (ax * dz - az * dx) / across;
    if (along > 0 && at >= 0 && at < 1) found.push(along);
  }
  return found.sort((a, b) => a - b);
}

// the shader's shoreDistance
function tableDistance(shore, x, z, dx, dz) {
  const frame = shore.uShoreFrame.value, { data, width, height } = shore.uShoreEnds.value, px = x - frame.x, pz = z - frame.y;
  const along = px * dx + pz * dz, beside = pz * dx - px * dz;
  const u = (Math.atan2(dz, dx) / (2 * Math.PI) + 0.5) * width - 0.5, v = (beside * frame.z + 0.5) * height - 0.5;
  const i = Math.floor(u), j = Math.floor(v), fu = u - i, fv = v - j;
  const end = (a, b) => {
    const at = (Math.min(height - 1, Math.max(0, b)) * width + ((a % width) + width) % width) * 2;
    return along < data[at] ? data[at] : data[at + 1];
  };
  const away = (end(i, j) * (1 - fu) + end(i + 1, j) * fu) * (1 - fv) + (end(i, j + 1) * (1 - fu) + end(i + 1, j + 1) * fu) * fv - along;
  return away < 0 ? FARTHEST : Math.min(FARTHEST, Math.max(LEAST, away));
}

let failed = false;
for (const [name, ring] of Object.entries(BAYS)) {
  const began = performance.now(), shore = F1.ShoreTable.uniforms(ring), took = performance.now() - began;
  const next = random(7);
  let looks = 0, off = 0;
  while (looks < LOOKS) {
    const x = (next() - 0.5) * 3600, z = (next() - 0.5) * 3600, turn = next() * 2 * Math.PI;
    const land = crossings(ring, x, z, Math.cos(turn), Math.sin(turn));
    if (land.length % 2 === 0) continue; // (not on the water)
    looks++;
    const truth = Math.min(FARTHEST, Math.max(LEAST, land[0]));
    if (Math.abs(tableDistance(shore, x, z, Math.cos(turn), Math.sin(turn)) / truth - 1) > FAR_OFF) off++;
  }
  const bad = off / looks > ALLOWED;
  failed = failed || bad;
  console.log(`${bad ? 'FAIL ' : 'ok   '} ${name.padEnd(9)} ${(100 * off / looks).toFixed(
    2
  )} % more than a quarter off, table made in ${took.toFixed(0)} ms`);
}
process.exit(failed ? 1 : 0);
