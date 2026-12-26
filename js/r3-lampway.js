// Which way the floodlights' light comes from, on Low and below. The full shaders look up the four lamps nearest each pixel and
// weigh them (js/r3-shaders.js, R3_TOWERS). Here the same sum is worked out once for every 4 m of that grid, and a pixel makes
// its share of the light from five numbers:
//   way (x, z)            the lamps' weighted direction, scaled so that its upward part is 1
//   spread (xx, zz, xz)   how far apart the lamps stand round it: a wall between two lamps is lit from either side
//   toward = dot(normal, way),  share = half of (toward + sqrt(toward squared + the spread along the normal))
// Level ground gets exactly 1, as there. The walls of a town get 0.4 to 0.8, here 0.01 to 0.06 more or less. One number for a
// whole cell of 16 m made them up to a third darker: they stand close to the lamps, whose direction turns within a few metres.
(function () {
  'use strict';
  const F1 = window.F1 || (window.F1 = {}), THREE = window.THREE, U = F1.U;
  if (!THREE) return;

  const LAMPS = 4, LAMP = 8;       // lamps a cell in the grid; numbers a lamp: x y z, lit or not, aim x y z, nothing
  const FINER = 4;                 // texels along each side of a grid's cell
  const OVER_GROUND = 4;           // m: the height the direction is right for, between a barrier's and an upper floor's
  const REACH2 = 90 * 90;          // m, squared: past this the lamps light nothing, and no direction is worked out
  const STRAIGHT_UP = 128;         // the byte of a zero: no lamp, the light as if from above
  // The full shaders' own numbers: how near a lamp counts, its light outside its beam, how flat its light may fall
  const NEAREST2 = 36, SPILL = 0.25, STEEPEST = 0.9;

  // The weighted sums over a cell's lamps: x, up, z, then xx, zz, xz
  const sum = new Float64Array(6);
  // What a place's two texels hold: x and z, then xx, zz and xz
  const way = new Float64Array(2), spread = new Float64Array(3);

  function addLamp(heads, o, x, y, z, cone) {
    let dx = heads[o] - x, dy = heads[o + 1] - y, dz = heads[o + 2] - z;
    const far2 = Math.max(dx * dx + dy * dy + dz * dz, NEAREST2), near = 1 / Math.sqrt(far2);
    dx *= near;
    dy *= near;
    dz *= near;
    const inBeam = -(dx * heads[o + 4] + dy * heads[o + 5] + dz * heads[o + 6]);
    const weight = (SPILL + (1 - SPILL) * U.smooth((inBeam - cone[0]) / (cone[1] - cone[0]))) / far2;
    dy = Math.max(dy, STEEPEST);
    const unit = 1 / Math.hypot(dx, dy, dz);
    dx *= unit;
    dy *= unit;
    dz *= unit;
    sum[0] += weight * dx;
    sum[1] += weight * dy;
    sum[2] += weight * dz;
    sum[3] += weight * dx * dx;
    sum[4] += weight * dz * dz;
    sum[5] += weight * dx * dz;
  }

  // Whether the nearest of a cell's lamps, the first, is near enough to light it
  function reached(heads, first, x, z) {
    return heads[first + 3] > 0.5 && (heads[first] - x) ** 2 + (heads[first + 2] - z) ** 2 < REACH2;
  }

  // Sets way and spread for a place, from its cell's lamps
  function look(heads, first, x, z, lampHeight, cone) {
    sum.fill(0);
    way.fill(0);
    spread.fill(0);
    const y = heads[first + 1] - lampHeight + OVER_GROUND;
    for (let k = 0; k < LAMPS; k++) {
      const o = first + k * LAMP;
      if (heads[o + 3] > 0.5) addLamp(heads, o, x, y, z, cone);
    }
    if (!(sum[1] > 0)) return;
    way[0] = sum[0] / sum[1];
    way[1] = sum[2] / sum[1];
    spread[0] = sum[3] / sum[1] - way[0] * way[0];
    spread[1] = sum[4] / sum[1] - way[1] * way[1];
    spread[2] = sum[5] / sum[1] - way[0] * way[1];
  }

  // A texel holds -1 to 1
  function store(bytes, texel, numbers) {
    for (let k = 0; k < numbers.length; k++) bytes[texel * 4 + k] = Math.round((U.clamp(numbers[k], -1, 1) * 0.5 + 0.5) * 255);
  }

  // One picture, FINER by FINER texels a cell: way in its first half, spread in its second.
  // grid: { tex, grid } of js/render3d.js towerGrid; lampHeight: the lamps' height over the ground, m; cone: the beam's edges
  function make(grid, lampHeight, cone) {
    const heads = grid.tex.image.data, cellsAcross = grid.grid.w, step = grid.grid.z / FINER;
    const across = cellsAcross * FINER, down = grid.tex.image.height * FINER, texels = across * down;
    const bytes = new Uint8Array(texels * 2 * 4).fill(STRAIGHT_UP);
    for (let j = 0; j < down; j++) for (let i = 0; i < across; i++) {
      const at = j * across + i, first = (Math.floor(j / FINER) * cellsAcross + Math.floor(i / FINER)) * LAMPS * LAMP;
      const x = grid.grid.x + (i + 0.5) * step, z = grid.grid.y + (j + 0.5) * step;
      if (!reached(heads, first, x, z)) continue;
      look(heads, first, x, z, lampHeight, cone);
      store(bytes, at, way);
      store(bytes, texels + at, spread);
    }
    const texture = new THREE.DataTexture(bytes, across, down * 2, THREE.RGBAFormat, THREE.UnsignedByteType);
    texture.minFilter = texture.magFilter = THREE.LinearFilter;
    texture.needsUpdate = true;
    return texture;
  }

  // The higher a wall stands, the flatter the lamps' light falls on it. The map holds one height, so its sideways part is taken
  // LOW times at the ground and HIGH times at the lamps' fade height: on average right for barriers and for upper floors
  const LOW = 0.92, HIGH = 1.12;

  // The share of the lamps' light a surface takes. n: its normal, p: its place seen from above, both in the world;
  // up: its height over the ground, 1 at the lamps' fade height
  const GLSL = [
    'uniform sampler2D uTowerWay;',
    'float r3TowerShare(vec3 n, vec2 p, float up) {',
    `  vec2 size = vec2(textureSize(uTowerWay, 0)) * (uTowerGrid.z / ${FINER}.0), at = (p - uTowerGrid.xy) / size;`,
    '  vec2 way = texture2D(uTowerWay, at).xy * 2.0 - 1.0;',
    '  vec3 spread = texture2D(uTowerWay, at + vec2(0.0, 0.5)).xyz * 2.0 - 1.0;',
    `  n.xz *= mix(${LOW}, ${HIGH}, clamp(up, 0.0, 1.0));`,
    '  float toward = n.y + dot(n.xz, way), along = max(dot(spread, vec3(n.x * n.x, n.z * n.z, 2.0 * n.x * n.z)), 0.0);',
    '  return 0.5 * (toward + sqrt(toward * toward + along));',
    '}'].join('\n');

  F1.R3LampWay = { make, GLSL };
})();
