// The vertex normals of a simplified surface, worked out so that its shading comes as close as it can to the
// original's everywhere on it, not only at its vertices (least squares over points spread across its triangles).
// A vertex of a thinned mesh speaks for a wide stretch of the surface: the original's normal at that one place
// (on a rounded edge, say) is the wrong one for the flat panel beside it. Used by tools/car_prep26.mjs.
// Vertices and their order stay as they are. Those that shared a place and a normal in the original (a picture's
// seam, or the joint of two materials, runs there) get one normal together; a hard edge stays hard.
const CELL = 0.02;        // m, the grid the original's triangles are looked up in
const FACING = 0.3;       // an original triangle counts only if it faces the same way (cosine)
const ROUNDS = 40;        // of the solver; it settles in about 20
const SMOOTH = 0.985;     // normals this close (cosine, 10 degrees) at one place are one smooth surface
const PLACE = 1e5;        // steps to a metre: vertices on the same step stand at one place

export const minus = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const point = (a, i) => [a[i * 3], a[i * 3 + 1], a[i * 3 + 2]];

// the shares of the corners b and c at the point of triangle (a, b, c) nearest to p (Ericson, Real-Time
// Collision Detection, 5.1.5)
function nearestShares(p, a, b, c) {
  const ab = minus(b, a), ac = minus(c, a), ap = minus(p, a), bp = minus(p, b), cp = minus(p, c);
  const d1 = dot(ab, ap), d2 = dot(ac, ap), d3 = dot(ab, bp), d4 = dot(ac, bp), d5 = dot(ab, cp), d6 = dot(ac, cp);
  if (d1 <= 0 && d2 <= 0) return [0, 0];
  if (d3 >= 0 && d4 <= d3) return [1, 0];
  if (d6 >= 0 && d5 <= d6) return [0, 1];
  const onC = d1 * d4 - d3 * d2, onB = d5 * d2 - d1 * d6, onA = d3 * d6 - d5 * d4;
  if (onC <= 0 && d1 >= 0 && d3 <= 0) return [d1 / (d1 - d3), 0];
  if (onB <= 0 && d2 >= 0 && d6 <= 0) return [0, d2 / (d2 - d6)];
  if (onA <= 0 && d4 >= d3 && d5 >= d6) {
    const w = (d4 - d3) / (d4 - d3 + d5 - d6);
    return [1 - w, w];
  }
  const all = onA + onB + onC;
  return [onB / all, onC / all];
}

// (p, facing, within, allowed) => the surface's triangle nearest to p that faces the same way, no more than so many
// metres off: { tri: its first index, shares: of its corners }, or null. allowed(tri) may leave triangles out
export function nearestTriangle({ pos, idx }) {
  const cells = new Map(), faces = new Float32Array(idx.length);
  const balls = new Float32Array(idx.length / 3 * 4); // (round each triangle: its middle and radius)
  const key = (x, y, z) => ((x + 512) * 1024 + y + 512) * 1024 + z + 512, cellOf = x => Math.floor(x / CELL);
  for (let t = 0; t < idx.length; t += 3) {
    const corners = [0, 1, 2].map(k => point(pos, idx[t + k]));
    const face = cross(minus(corners[1], corners[0]), minus(corners[2], corners[0])), size = Math.hypot(...face) || 1;
    faces.set(face.map(x => x / size), t);
    const middle = [0, 1, 2].map(j => (corners[0][j] + corners[1][j] + corners[2][j]) / 3);
    balls.set([...middle, Math.max(...corners.map(c => Math.hypot(...minus(c, middle))))], t / 3 * 4);
    const from = [0, 1, 2].map(j => cellOf(Math.min(...corners.map(c => c[j]))));
    const to = [0, 1, 2].map(j => cellOf(Math.max(...corners.map(c => c[j]))));
    for (let x = from[0]; x <= to[0]; x++) for (let y = from[1]; y <= to[1]; y++) for (let z = from[2]; z <= to[2]; z++) {
      const k = key(x, y, z), list = cells.get(k);
      if (list) list.push(t); else cells.set(k, [t]);
    }
  }
  const lastAsked = new Int32Array(idx.length).fill(-1);
  let asked = 0;
  return (p, facing, within, allowed = () => true) => {
    asked++;
    const from = p.map(x => cellOf(x - within)), to = p.map(x => cellOf(x + within));
    let far = within, tri = -1, shares = null;
    for (let x = from[0]; x <= to[0]; x++) for (let y = from[1]; y <= to[1]; y++) for (let z = from[2]; z <= to[2]; z++) {
      for (const t of cells.get(key(x, y, z)) || []) {
        if (lastAsked[t] === asked) continue;
        lastAsked[t] = asked;
        if (!allowed(t)) continue;
        if (faces[t] * facing[0] + faces[t + 1] * facing[1] + faces[t + 2] * facing[2] < FACING) continue;
        const o = t / 3 * 4, dx = balls[o] - p[0], dy = balls[o + 1] - p[1], dz = balls[o + 2] - p[2];
        if (dx * dx + dy * dy + dz * dz > (balls[o + 3] + far) ** 2) continue;
        const a = point(pos, idx[t]), b = point(pos, idx[t + 1]), c = point(pos, idx[t + 2]), [v, w] = nearestShares(p, a, b, c);
        let square = 0;
        for (let j = 0; j < 3; j++) square += (a[j] + v * (b[j] - a[j]) + w * (c[j] - a[j]) - p[j]) ** 2;
        if (square < far * far) {
          far = Math.sqrt(square);
          tri = t;
          shares = [1 - v - w, v, w];
        }
      }
    }
    return tri < 0 ? null : { tri, shares };
  };
}

// (p, facing) => the original's normal at its point nearest to p, or null if none lies within reach metres
function normalAt(original, reach) {
  const { nor, idx } = original, nearest = nearestTriangle(original);
  return (p, facing) => {
    // (close by first: most points lie within a fraction of the reach)
    const hit = nearest(p, facing, reach / 6) || nearest(p, facing, reach);
    if (!hit) return null;
    const { tri, shares } = hit;
    const n = [0, 1, 2].map(j => shares.reduce((sum, s, k) => sum + s * nor[idx[tri + k] * 3 + j], 0)), size = Math.hypot(...n);
    return size > 1e-6 ? n.map(x => x / size) : null;
  };
}

// points spread over the surface, each with the original's normal there: which corners it lies between, its share of
// each, the area it stands for
function samples(G, find, step) {
  const at = [], share = [], area = [], want = [];
  for (let t = 0; t < G.idx.length; t += 3) {
    const [a, b, c] = [0, 1, 2].map(k => point(G.pos, G.idx[t + k])), face = cross(minus(b, a), minus(c, a)), twice = Math.hypot(...face);
    if (twice < 1e-10) continue;
    const facing = face.map(x => x / twice), longest = Math.max(...[minus(b, a), minus(c, a), minus(c, b)].map(e => Math.hypot(...e)));
    const rows = Math.max(2, Math.min(14, Math.ceil(longest / step))), each = twice / (rows * (rows + 1));
    for (let i = 0; i < rows; i++) for (let j = 0; j < rows - i; j++) {
      const v = (i + 1 / 3) / rows, w = (j + 1 / 3) / rows, u = 1 - v - w;
      const n = find([0, 1, 2].map(k => u * a[k] + v * b[k] + w * c[k]), facing);
      if (!n) continue;
      at.push(G.idx[t], G.idx[t + 1], G.idx[t + 2]);
      share.push(u, v, w);
      area.push(each);
      want.push(...n);
    }
  }
  return { at: Uint32Array.from(at), share: Float64Array.from(share), area: Float64Array.from(area), want: Float64Array.from(want) };
}

// which normal each vertex of the surfaces has: a number for each, the same where they share a place and a normal
function sharedNormals(Gs) {
  const places = new Map(), normals = [];
  const numbers = Gs.map(G => Uint32Array.from({ length: G.pos.length / 3 }, (_, i) => {
    const place = point(G.pos, i).map(x => Math.round(x * PLACE)).join(), n = point(G.nor, i);
    if (!places.has(place)) places.set(place, []);
    const here = places.get(place), known = here.find(k => dot(normals[k], n) > SMOOTH);
    if (known !== undefined) return known;
    here.push(normals.length);
    normals.push(n);
    return normals.length - 1;
  }));
  return { numbers, normals };
}

// the points of all surfaces together, their corners named by the number of the normal they have
function allSamples(Gs, originals, numbers, reach, step) {
  const lists = Gs.map((G, k) => samples(G, normalAt(originals[k], reach), step));
  const joined = key => Float64Array.from(lists.flatMap(S => Array.from(S[key])));
  const at = Uint32Array.from(lists.flatMap((S, k) => Array.from(S.at, i => numbers[k][i])));
  return { at, share: joined('share'), area: joined('area'), want: joined('want') };
}

// one axis of the normals by conjugate gradients, from start on
function solve(S, start, weight, axis, hold) {
  const n = start.length, x = Float64Array.from(start), y = new Float64Array(n), left = x.map((v, i) => hold * weight[i] * v);
  // (the normal equations, applied without building their matrix)
  const apply = (from, to) => {
    for (let i = 0; i < n; i++) to[i] = hold * weight[i] * from[i];
    for (let s = 0; s < S.area.length; s++) {
      const a = S.at[s * 3], b = S.at[s * 3 + 1], c = S.at[s * 3 + 2], u = S.share[s * 3], v = S.share[s * 3 + 1], w = S.share[s * 3 + 2];
      const here = S.area[s] * (u * from[a] + v * from[b] + w * from[c]);
      to[a] += here * u;
      to[b] += here * v;
      to[c] += here * w;
    }
  };
  for (let s = 0; s < S.at.length; s++) {
    const p = Math.floor(s / 3);
    left[S.at[s]] += S.area[p] * S.share[s] * S.want[p * 3 + axis];
  }
  apply(x, y);
  for (let i = 0; i < n; i++) left[i] -= y[i];
  const eased = left.map((v, i) => v / weight[i]), way = eased.slice();
  let rest = left.reduce((sum, v, i) => sum + v * eased[i], 0);
  for (let round = 0; round < ROUNDS && rest > 1e-14; round++) {
    apply(way, y);
    const far = rest / way.reduce((sum, v, i) => sum + v * y[i], 0);
    for (let i = 0; i < n; i++) {
      x[i] += far * way[i];
      left[i] -= far * y[i];
      eased[i] = left[i] / weight[i];
    }
    const now = left.reduce((sum, v, i) => sum + v * eased[i], 0);
    for (let i = 0; i < n; i++) way[i] = eased[i] + now / rest * way[i];
    rest = now;
  }
  return x;
}

// The surfaces Gs with their normals fitted to those of the surfaces they were thinned from (originals, in the same
// order). Their present normals must be the original's at those vertices: they say what is smooth. reach: how far (m)
// a thinned surface may lie from its original; step: metres between the points compared; hold: how strongly a normal
// keeps its present value (against the area it speaks for)
export function fitNormals(Gs, originals, { reach = 0.012, step = 0.012, hold = 0.02 } = {}) {
  const { numbers, normals } = sharedNormals(Gs), S = allSamples(Gs, originals, numbers, reach, step);
  const weight = new Float64Array(normals.length).fill(1e-12);
  for (let s = 0; s < S.at.length; s++) weight[S.at[s]] += S.area[Math.floor(s / 3)] * S.share[s];
  const fitted = [0, 1, 2].map(axis => solve(S, normals.map(n => n[axis]), weight, axis, hold));
  const unit = normals.map((n, i) => {
    const v = fitted.map(x => x[i]), size = Math.hypot(...v);
    return size < 0.05 ? n : v.map(x => x / size); // (its triangles face every way: nothing to learn)
  });
  return Gs.map((G, k) => Object.assign({}, G, { nor: Float32Array.from(Array.from(numbers[k]).flatMap(i => unit[i])) }));
}

// Unit normals as two 16-bit steps each: the sphere unfolded onto a square by way of an octahedron (js/carmodels.js
// folds it back). Finer than a byte for each of x, y and z (0.004 degrees, not 0.4) for one byte more a vertex.
export function octahedral(nor) {
  const out = new Int16Array(nor.length / 3 * 2), toward = v => (v < 0 ? -1 : 1);
  for (let i = 0; i < nor.length / 3; i++) {
    const [x, y, z] = point(nor, i), size = Math.abs(x) + Math.abs(y) + Math.abs(z) || 1;
    let u = x / size, v = y / size;
    if (z < 0) [u, v] = [(1 - Math.abs(v)) * toward(u), (1 - Math.abs(u)) * toward(v)];
    out[i * 2] = Math.round(u * 32767);
    out[i * 2 + 1] = Math.round(v * 32767);
  }
  return out;
}
