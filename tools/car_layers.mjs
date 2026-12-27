// Thin layers on the bodywork: lettering, stripes and bolt heads lie one to three millimetres above the surface that
// carries them. Thinning moves both by more than that, so a layer would sink here and there and leave holes in the
// lettering: it is found in the original and laid back on the thinned surface. Used by tools/car_prep26.mjs.
import { nearestTriangle, minus, dot, cross, point } from './car_normals.mjs';
const THICK = { from: 0.00005, to: 0.0035 };  // m above its carrier: what counts as a layer
const LOOK = 0.012;                           // m, how far the carrier is looked for
const ASKED = 60, FOUND = 0.4;                // vertices of a piece asked, and the share that must have a carrier (a lens has a back)
const SHARED = 0.05;                          // the share of them a surface must carry to count as one of the carriers
const ASIDE = 0.0015;                         // m: a point further beside its carrier than this does not stand on it
const COVERED = { from: -0.0003, sink: 0.008, tilt: 0.3 }; // see sinkCovered (m, m, m to a metre)
const DIPPED = -0.0005;                       // m above its carrier in the original: lower than this it went in there
const STEP = 0.005, ROWS = 12, ROUNDS = 10;   // m between the points compared, at most so many rows a triangle
const PLACE = 1e5;                            // steps to a metre: vertices on the same step move together
const SMALL = { size: 0.04, faces: 0.5 };     // see smallPieces (m, cosine)

// surfaces in one, with the number of the surface each triangle came from
function together(Gs) {
  const pos = [], idx = [], from = [];
  Gs.forEach((G, k) => {
    const base = pos.length / 3;
    for (const x of G.pos) pos.push(x);
    for (const i of G.idx) idx.push(base + i);
    for (let t = 0; t < G.idx.length; t += 3) from.push(k);
  });
  return { pos: Float32Array.from(pos), idx: Uint32Array.from(idx), from };
}

// points spread over a triangle, its corners among them, as shares of the corners
function spread(longest) {
  const rows = Math.max(1, Math.min(ROWS, Math.ceil(longest / STEP))), out = [];
  for (let i = 0; i <= rows; i++) for (let j = 0; j <= rows - i; j++) out.push([1 - (i + j) / rows, i / rows, j / rows]);
  return out;
}
// the point with these shares of the corners
const mix = (corners, shares) => [0, 1, 2].map(j => shares.reduce((sum, s, k) => sum + s * corners[k][j], 0));
// a triangle's corners, the way it faces (null if it has no area) and its longest edge (m)
function triangleAt(pos, idx, t) {
  const corners = [0, 1, 2].map(k => point(pos, idx[t + k]));
  const edges = [minus(corners[1], corners[0]), minus(corners[2], corners[0]), minus(corners[2], corners[1])];
  const face = cross(edges[0], edges[1]), size = Math.hypot(...face);
  return { corners, facing: size < 1e-10 ? null : face.map(x => x / size), longest: Math.max(...edges.map(e => Math.hypot(...e))) };
}

// the places a surface's vertices stand at: each vertex's place, and each place's way out (its normals' middle)
function placesOf({ pos, nor }) {
  const places = new Map(), placeOf = Uint32Array.from({ length: pos.length / 3 }, (_, i) => {
    const key = point(pos, i).map(x => Math.round(x * PLACE)).join();
    if (!places.has(key)) places.set(key, places.size);
    return places.get(key);
  });
  const along = Array.from({ length: places.size }, () => [0, 0, 0]);
  placeOf.forEach((place, i) => point(nor, i).forEach((x, j) => { along[place][j] += x; }));
  return { placeOf, ways: along.map(v => v.map(x => x / (Math.hypot(...v) || 1))) };
}

// The pieces of G no larger than SMALL.size, a screw's head or a rivet: { places, way: the way they face as a whole }.
// They are raised in one, that way: along its own normals a screw's rim would go outward and its head end in spikes
function smallPieces(G, placeOf, places) {
  const parent = Uint32Array.from({ length: places }, (_, k) => k);
  const top = k => {
    while (parent[k] !== k) k = parent[k] = parent[parent[k]];
    return k;
  };
  for (let t = 0; t < G.idx.length; t++) parent[top(placeOf[G.idx[t]])] = top(placeOf[G.idx[t - t % 3]]);
  const pieces = new Map();
  for (let t = 0; t < G.idx.length; t += 3) {
    const ids = [0, 1, 2].map(k => G.idx[t + k]), corners = ids.map(i => point(G.pos, i)), root = top(placeOf[ids[0]]);
    if (!pieces.has(root)) pieces.set(root, { places: new Set(), out: [0, 0, 0], lo: corners[0].slice(), hi: corners[0].slice() });
    const piece = pieces.get(root), area = cross(minus(corners[1], corners[0]), minus(corners[2], corners[0]));
    ids.forEach(i => piece.places.add(placeOf[i]));
    for (let j = 0; j < 3; j++) {
      piece.out[j] += area[j];
      piece.lo[j] = Math.min(piece.lo[j], ...corners.map(c => c[j]));
      piece.hi[j] = Math.max(piece.hi[j], ...corners.map(c => c[j]));
    }
  }
  const small = [...pieces.values()].filter(p => Math.hypot(...minus(p.hi, p.lo)) < SMALL.size);
  return small.map(p => ({ places: [...p.places], way: p.out.map(x => x / (Math.hypot(...p.out) || 1)) }));
}

// what p lies on, looking along its facing: { height: how far above it (m), from: the number of that surface }, or null
function carrierOf(S, nearest, p, facing, allowed) {
  const hit = nearest(p, facing, LOOK, allowed);
  if (!hit) return null;
  const q = mix([0, 1, 2].map(k => point(S.pos, S.idx[hit.tri + k])), hit.shares), off = minus(p, q), height = dot(off, facing);
  if (dot(off, off) - height * height > ASIDE * ASIDE) return null;
  return { height, from: S.from[hit.tri / 3] };
}

// What lies on what in the original surfaces Gs.
// layerOf(k, triangles): how that piece of surface k lies on others: { height (m), on: those surfaces' numbers }, or null
// if it is no layer; heightOver(on, p, facing): how far (m) p lies above those surfaces, or null where none is near
export function layersOf(Gs) {
  const S = together(Gs), nearest = nearestTriangle(S);
  const heightOver = (on, p, facing) => {
    const c = carrierOf(S, nearest, p, facing, t => on.includes(S.from[t / 3]));
    return c && c.height;
  };
  const layerOf = (k, triangles) => {
    const G = Gs[k], vertices = [...new Set(triangles.flatMap(t => [G.idx[t], G.idx[t + 1], G.idx[t + 2]]))];
    const asked = vertices.filter((_, i) => i % Math.ceil(vertices.length / ASKED) === 0);
    const found = asked.map(i => carrierOf(S, nearest, point(G.pos, i), point(G.nor, i), t => S.from[t / 3] !== k)).filter(Boolean);
    found.sort((a, b) => a.height - b.height);
    const middle = found[Math.floor(found.length / 2)];
    if (found.length < FOUND * asked.length || middle.height < THICK.from || middle.height > THICK.to) return null;
    const below = found.filter(c => c.height > 0 && c.height < THICK.to).map(c => c.from);
    const on = [...new Set(below)].filter(s => below.filter(x => x === s).length >= SHARED * asked.length);
    return { height: middle.height, on: on.sort((a, b) => a - b) };
  };
  return { layerOf, heightOver };
}

// The surfaces Gs with every vertex that lies close under an opaque one (covers[its number]) moved a little away from it:
// thinned, a sheet two millimetres under the paint, or the lining on its back, came through it. A lining moves only
// where its own face is never seen (shown[surface][triangle]). Next to a vertex in the open it moves less, so that what
// shows beside the cover hardly tilts.
export function sinkCovered(Gs, covers, shown) {
  const S = together(Gs), nearest = nearestTriangle(S), nor = Float32Array.from(Gs.flatMap(G => [...G.nor]));
  const surfaceOf = Gs.flatMap((G, k) => Array(G.pos.length / 3).fill(k)), { placeOf, ways } = placesOf({ pos: S.pos, nor });
  const faceSeen = new Uint8Array(surfaceOf.length), shownAll = shown.flatMap(list => [...list]);
  S.idx.forEach((i, t) => { if (shownAll[Math.floor(t / 3)]) faceSeen[i] = 1; });
  // which way (along its normal) vertex i goes: -1 under a cover that faces as it does, 1 if it is a lining, 0 in the open
  const under = c => c && c.height < COVERED.from;
  const wayOf = i => {
    const p = point(S.pos, i), facing = point(nor, i);
    if (under(carrierOf(S, nearest, p, facing, t => S.from[t / 3] !== surfaceOf[i] && covers[S.from[t / 3]]))) return -1;
    return !faceSeen[i] && under(carrierOf(S, nearest, p, facing.map(x => -x), t => covers[S.from[t / 3]])) ? 1 : 0;
  };
  const open = new Uint8Array(ways.length), toOpen = new Float64Array(ways.length).fill(Infinity), way = new Int8Array(ways.length);
  placeOf.forEach((place, i) => {
    if (open[place]) return;
    const w = wayOf(i);
    if (!w || w === -way[place]) open[place] = 1;
    way[place] = w;
  });
  // (a screw stays as it is if any of it shows: its hidden rim would go outward, along its normals)
  for (const { places } of smallPieces(S, placeOf, ways.length)) {
    if (places.some(place => open[place])) places.forEach(place => { open[place] = 1; });
  }
  for (let t = 0; t < S.idx.length; t++) {
    const i = S.idx[t], j = S.idx[t % 3 === 2 ? t - 2 : t + 1], [a, b] = [placeOf[i], placeOf[j]];
    if (open[a] === open[b]) continue;
    const covered = open[a] ? b : a;
    toOpen[covered] = Math.min(toOpen[covered], Math.hypot(...minus(point(S.pos, i), point(S.pos, j))));
  }
  let first = 0;
  return Gs.map(G => {
    const pos = G.pos.slice(), base = first;
    first += pos.length / 3;
    for (let i = 0; i < pos.length / 3; i++) {
      const place = placeOf[base + i];
      if (open[place]) continue;
      const far = Math.min(COVERED.sink, COVERED.tilt * toOpen[place]);
      ways[place].forEach((x, j) => { pos[i * 3 + j] += x * way[place] * far; });
    }
    return Object.assign({}, G, { pos });
  });
}

// The layer G raised along its normals (a small piece in one: smallPieces)
// until it lies at least lift (m) above the surfaces everywhere, but by no more than
// most (m), as deep as it can have sunk, and only where it lay above them in the original too: a plate may dip behind
// the rim it stands on (heightBefore: (p, facing) => m above the original surfaces, or null). Left as it is if most of
// it would go up that far: it stands among them then, it does not lie on them
export function raiseLayer(G, surfaces, { lift, most, heightBefore }) {
  const S = together(surfaces), nearest = nearestTriangle(S), pos = G.pos.slice(), { placeOf, ways } = placesOf(G);
  const raised = new Float64Array(ways.length), small = smallPieces(G, placeOf, ways.length), wayAt = new Array(ways.length);
  for (const { places, way } of small) places.forEach(place => { wayAt[place] = ways[place] = way; });
  for (let round = 0; round < ROUNDS; round++) {
    const raise = new Float64Array(ways.length);
    for (let t = 0; t < G.idx.length; t += 3) {
      const ids = [0, 1, 2].map(k => G.idx[t + k]), { corners, facing, longest } = triangleAt(pos, G.idx, t);
      const way = wayAt[placeOf[ids[0]]];
      if (!facing || (way && dot(facing, way) < SMALL.faces)) continue;
      for (const shares of spread(longest)) {
        const p = mix(corners, shares);
        const on = carrierOf(S, nearest, p, facing);
        if (!on || on.height < -most || on.height >= lift) continue;
        const before = heightBefore(p, facing);
        if (before === null || before < DIPPED) continue;
        // (the smallest move of the three corners that lifts this point enough)
        const need = (lift - on.height) / shares.reduce((sum, s) => sum + s * s, 0);
        shares.forEach((s, k) => { raise[placeOf[ids[k]]] = Math.max(raise[placeOf[ids[k]]], need * s); });
      }
    }
    for (const { places } of small) {
      const highest = Math.max(...places.map(place => raise[place]));
      for (const place of places) raise[place] = highest;
    }
    raise.forEach((x, place) => {
      raise[place] = Math.min(x, most - raised[place]);
      raised[place] += raise[place];
    });
    if (!raise.some(x => x > 1e-5)) break;
    placeOf.forEach((place, i) => ways[place].forEach((x, j) => { pos[i * 3 + j] += x * raise[place]; }));
  }
  const isStuck = place => raised[place] > 0.99 * most;
  if (raised.filter((_, place) => isStuck(place)).length > raised.length / 2) return G;
  // (and so is a small piece by itself)
  const left = new Set(small.filter(p => isStuck(p.places[0])).flatMap(p => p.places));
  placeOf.forEach((place, i) => { if (left.has(place)) pos.set(point(G.pos, i), i * 3); });
  return Object.assign({}, G, { pos });
}
