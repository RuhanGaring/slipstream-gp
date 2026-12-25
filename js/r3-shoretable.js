// How far it is over a harbour's water to the land, for its mirror (js/r3-cityfloor.js harbour, mirrorFS).
//
// A mirrored ray has to know where it meets the land: that says which part of the shore's picture the water shows, and how high.
// Every straight line over the water has a direction and lies some way beside the water's middle. The table holds, for each of these
// two, how far along the line the water ends: the first time, and the last time where a headland stands in between. It is worked out
// once per circuit from the water's edge, and a pixel finds its distance from the four entries around its own line. (Feeling the way
// there in five steps missed the shore from a third of all places, and the land broke off in the water in steps and upright edges.)
//   F1.ShoreTable.uniforms(ring)   the table and its place, for the water's shader. ring: the water's edge as [x, z, x, z, ...],
//                                  going round from x to z
//   F1.ShoreTable.unused()         the same uniforms with nothing in them, for a water that shows no shore
//   F1.ShoreTable.GLSL             float shoreDistance(vec2 from, vec2 direction, float least)
(function (G) {
  'use strict';
  const F1 = G.F1, THREE = G.THREE;

  const DIRECTIONS = 256, LINES = 256;
  const FARTHEST = 4500; // metres: a shore beyond that is lost in the haze
  const NO_LAND = 2 * FARTHEST; // (on a line that never crosses the water: past the farthest from wherever one looks)
  const MARGIN = 1.02; // the outermost lines pass just beside the water

  // Each of the four entries around a place says for itself where the land in front stands, and only these are evened out. The table
  // read smoothly as a whole mixed the land in front with a headland already passed: where the two met, the land stood right before
  // the water's feet, a bright upright line.
  const GLSL = `
uniform sampler2D uShoreEnds; uniform vec3 uShoreFrame;
float shoreEnd(ivec2 entry, float along) {
  vec2 ends = texelFetch(uShoreEnds, ivec2(entry.x & ${DIRECTIONS - 1}, clamp(entry.y, 0, ${LINES - 1})), 0).rg;
  return along < ends.x ? ends.x : ends.y;
}
float shoreDistance(vec2 from, vec2 direction, float least) {
  vec2 p = from - uShoreFrame.xy;
  float beside = dot(p, vec2(-direction.y, direction.x)), along = dot(p, direction);
  vec2 place = vec2(atan(direction.y, direction.x) * 0.1591549 + 0.5, beside * uShoreFrame.z + 0.5)
    * vec2(${DIRECTIONS}.0, ${LINES}.0) - 0.5;
  ivec2 entry = ivec2(floor(place));
  vec2 part = place - floor(place);
  vec4 ends = vec4(shoreEnd(entry, along), shoreEnd(entry + ivec2(1, 0), along),
    shoreEnd(entry + ivec2(0, 1), along), shoreEnd(entry + ivec2(1, 1), along));
  float away = mix(mix(ends.x, ends.y, part.x), mix(ends.z, ends.w, part.x), part.y) - along;
  return away < 0.0 ? ${FARTHEST.toFixed(1)} : clamp(away, least, ${FARTHEST.toFixed(1)});
}
`;

  // the middle of the water's edge, and how far its farthest corner is from there
  function frameOf(ring) {
    let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
    for (let k = 0; k < ring.length; k += 2) {
      x0 = Math.min(x0, ring[k]);
      x1 = Math.max(x1, ring[k]);
      z0 = Math.min(z0, ring[k + 1]);
      z1 = Math.max(z1, ring[k + 1]);
    }
    const x = (x0 + x1) / 2, z = (z0 + z1) / 2;
    let reach = 0;
    for (let k = 0; k < ring.length; k += 2) reach = Math.max(reach, Math.hypot(ring[k] - x, ring[k + 1] - z));
    return { x, z, reach: reach * MARGIN };
  }

  // Where the lines of one direction leave the water, into first and last. A line leaves it over an edge that runs towards the
  // higher lines; over the others it comes in.
  function crossRing(ring, frame, angle, first, last) {
    const dx = Math.cos(angle), dz = Math.sin(angle), corners = ring.length / 2;
    const lineAt = k => ((dx * (ring[2 * k + 1] - frame.z) - dz * (ring[2 * k] - frame.x)) / frame.reach + 1) * LINES / 2 - 0.5;
    const alongAt = k => dx * (ring[2 * k] - frame.x) + dz * (ring[2 * k + 1] - frame.z);
    first.fill(Infinity);
    last.fill(-Infinity);
    let line = lineAt(corners - 1), along = alongAt(corners - 1);
    for (let k = 0; k < corners; k++) {
      const nextLine = lineAt(k), nextAlong = alongAt(k);
      for (let j = Math.max(0, Math.ceil(line)); j < LINES && j < nextLine; j++) {
        const end = along + (nextAlong - along) * (j - line) / (nextLine - line);
        first[j] = Math.min(first[j], end);
        last[j] = Math.max(last[j], end);
      }
      line = nextLine;
      along = nextAlong;
    }
  }

  function texture(ring, frame) {
    const half = THREE.DataUtils.toHalfFloat, data = new Uint16Array(DIRECTIONS * LINES * 2);
    const first = new Float64Array(LINES), last = new Float64Array(LINES);
    for (let i = 0; i < DIRECTIONS; i++) {
      crossRing(ring, frame, ((i + 0.5) / DIRECTIONS - 0.5) * 2 * Math.PI, first, last);
      for (let j = 0; j < LINES; j++) {
        const at = (j * DIRECTIONS + i) * 2, met = first[j] < Infinity;
        data[at] = half(met ? first[j] : NO_LAND);
        data[at + 1] = half(met ? last[j] : NO_LAND);
      }
    }
    const t = new THREE.DataTexture(data, DIRECTIONS, LINES, THREE.RGFormat, THREE.HalfFloatType);
    t.magFilter = t.minFilter = THREE.NearestFilter;
    t.needsUpdate = true;
    return t;
  }

  function uniforms(ring) {
    const frame = frameOf(ring);
    return { uShoreEnds: { value: texture(ring, frame) }, uShoreFrame: { value: new THREE.Vector3(frame.x, frame.z, 0.5 / frame.reach) } };
  }

  const unused = () => ({ uShoreEnds: { value: null }, uShoreFrame: { value: new THREE.Vector3() } });

  F1.ShoreTable = { GLSL, uniforms, unused };
})(typeof window !== 'undefined' ? window : globalThis);
