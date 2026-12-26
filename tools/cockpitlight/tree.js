// Rays against a car's triangles: a tree of boxes, each split where it makes the least work (surface area heuristic).
'use strict';
const LEAF = 4; // triangles in a box that is not split further
const BINS = 12;

const emptyBox = () => [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity];
function grow(box, lo, hi, o) {
  for (let k = 0; k < 3; k++) {
    box[k] = Math.min(box[k], lo[o + k]);
    box[k + 3] = Math.max(box[k + 3], hi[o + k]);
  }
}
function join(a, b) {
  return [0, 1, 2].map(k => Math.min(a[k], b[k])).concat([3, 4, 5].map(k => Math.max(a[k], b[k])));
}
function surface(box) {
  const x = box[3] - box[0], y = box[4] - box[1], z = box[5] - box[2];
  return x < 0 ? 0 : x * y + y * z + z * x;
}

class Tree {
  // at: nine numbers a triangle
  constructor(at) {
    const count = at.length / 9;
    this.at = at;
    this.ids = Uint32Array.from({ length: count }, (_, t) => t);
    this.box = new Float32Array(count * 12);
    // a box's first child (the second follows it) and its split axis, or in a leaf -1 - its first triangle and its end
    this.child = new Int32Array(count * 2);
    this.extra = new Int32Array(count * 2);
    this.stack = new Int32Array(128);
    this.distance = 0;
    this.build(count);
  }

  build(count) {
    const lo = new Float32Array(count * 3), hi = new Float32Array(count * 3), middle = new Float32Array(count * 3);
    for (let i = 0; i < count * 3; i++) {
      const o = Math.floor(i / 3) * 9 + (i % 3), corners = [this.at[o], this.at[o + 3], this.at[o + 6]];
      lo[i] = Math.min(...corners);
      hi[i] = Math.max(...corners);
      middle[i] = (lo[i] + hi[i]) / 2;
    }
    const open = [[0, 0, count]];
    let used = 1;
    while (open.length) {
      const [node, from, to] = open.pop(), box = emptyBox(), middles = emptyBox();
      for (let i = from; i < to; i++) {
        grow(box, lo, hi, this.ids[i] * 3);
        grow(middles, middle, middle, this.ids[i] * 3);
      }
      this.box.set(box, node * 6);
      const wide = [0, 1, 2].map(k => middles[k + 3] - middles[k]), axis = wide.indexOf(Math.max(...wide));
      if (to - from <= LEAF || wide[axis] < 1e-7) {
        this.child[node] = -1 - from;
        this.extra[node] = to;
        continue;
      }
      const cut = this.split({ from, to, axis, start: middles[axis], width: wide[axis], lo, hi, middle });
      this.child[node] = used;
      this.extra[node] = axis;
      open.push([used, from, cut], [used + 1, cut, to]);
      used += 2;
    }
  }

  // sorts the triangles from..to into two halves along the axis and returns where the second begins
  split({ from, to, axis, start, width, lo, hi, middle }) {
    const bins = Array.from({ length: BINS }, () => ({ count: 0, box: emptyBox() }));
    const binOf = t => Math.min(BINS - 1, Math.floor(((middle[t * 3 + axis] - start) / width) * BINS));
    for (let i = from; i < to; i++) {
      const bin = bins[binOf(this.ids[i])];
      bin.count++;
      grow(bin.box, lo, hi, this.ids[i] * 3);
    }
    let best = Infinity, cut = 1;
    for (let c = 1; c < BINS; c++) {
      const cost = half => surface(half.map(b => b.box).reduce(join)) * half.reduce((sum, b) => sum + b.count, 0);
      const work = cost(bins.slice(0, c)) + cost(bins.slice(c));
      if (work < best) {
        best = work;
        cut = c;
      }
    }
    let i = from, j = to - 1;
    while (i <= j) {
      const t = this.ids[i];
      if (binOf(t) < cut) {
        i++;
      } else {
        this.ids[i] = this.ids[j];
        this.ids[j--] = t;
      }
    }
    return i > from && i < to ? i : (from + to) >> 1;
  }

  // The first triangle along a ray, or -1; its distance in this.distance. With any set, whichever is met.
  cast(ox, oy, oz, dx, dy, dz, any) {
    const { box, child, extra, ids, stack } = this, ix = 1 / dx, iy = 1 / dy, iz = 1 / dz;
    let hit = -1, waiting = 1;
    this.distance = Infinity;
    stack[0] = 0;
    while (waiting) {
      const node = stack[--waiting], o = node * 6;
      const x0 = (box[o] - ox) * ix, x1 = (box[o + 3] - ox) * ix;
      const y0 = (box[o + 1] - oy) * iy, y1 = (box[o + 4] - oy) * iy;
      const z0 = (box[o + 2] - oz) * iz, z1 = (box[o + 5] - oz) * iz;
      const into = Math.max(Math.min(x0, x1), Math.min(y0, y1), Math.min(z0, z1), 0);
      if (Math.min(Math.max(x0, x1), Math.max(y0, y1), Math.max(z0, z1)) < into || into > this.distance) continue;
      if (child[node] >= 0) {
        // (the nearer child last on the stack, so first in turn)
        const along = extra[node] === 0 ? dx : extra[node] === 1 ? dy : dz, far = along > 0 ? 1 : 0;
        stack[waiting++] = child[node] + far;
        stack[waiting++] = child[node] + 1 - far;
        continue;
      }
      for (let i = -1 - child[node]; i < extra[node]; i++) {
        const d = this.meet(ids[i] * 9, ox, oy, oz, dx, dy, dz);
        if (d <= 0 || d >= this.distance) continue;
        this.distance = d;
        hit = ids[i];
        if (any) return hit;
      }
    }
    return hit;
  }

  // how far along a ray it meets the triangle whose corners start at o, or 0 (Moeller and Trumbore)
  meet(o, ox, oy, oz, dx, dy, dz) {
    const { at } = this, ax = at[o], ay = at[o + 1], az = at[o + 2];
    const e1x = at[o + 3] - ax, e1y = at[o + 4] - ay, e1z = at[o + 5] - az;
    const e2x = at[o + 6] - ax, e2y = at[o + 7] - ay, e2z = at[o + 8] - az;
    const px = dy * e2z - dz * e2y, py = dz * e2x - dx * e2z, pz = dx * e2y - dy * e2x;
    const det = e1x * px + e1y * py + e1z * pz;
    if (Math.abs(det) < 1e-14) return 0;
    const sx = ox - ax, sy = oy - ay, sz = oz - az, u = (sx * px + sy * py + sz * pz) / det;
    if (u < 0 || u > 1) return 0;
    const qx = sy * e1z - sz * e1y, qy = sz * e1x - sx * e1z, qz = sx * e1y - sy * e1x;
    const v = (dx * qx + dy * qy + dz * qz) / det;
    return v < 0 || u + v > 1 ? 0 : (e2x * qx + e2y * qy + e2z * qz) / det;
  }
}

module.exports = { Tree };
