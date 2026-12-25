// The floodlights a car mirrors where its reflections are baked (js/r3-mirrors.js). They stand a few tens of metres apart, so a
// picture kept from another place shows them where they are not, and still while the car drives. Each group of heads is one
// light instead, of the size it has from the car, and the mixer lays the strongest straight into the filtered map.
(function () {
  'use strict';
  const F1 = window.F1 || (window.F1 = {}), THREE = window.THREE, U = F1.U;
  if (!THREE) return;

  const MAX = 12;             // lights in the map; the weakest of them fade before another takes their place
  const REACH = 300;          // m along x and z: further off a tower adds nothing that shows
  const GROUP = 5, CELL = 6;  // m: heads nearer to one another than GROUP are one light; CELL is the grid they are looked up in
  const EYE = 0.9;            // m over the road: the middle of the body
  // How much of a tower's lamp area is seen: its heads, drawn a third larger there, cover one another in High's live cube
  // (measured on seven towers at three places). A street's single heads do not
  const TOWER_COVER = 0.63, STREET_COVER = 1;
  const TOWER_SPILL = 0.1, STREET_SPILL = 0.2; // the light a head gives beside its beam
  const HEAD = 7;             // numbers a head: x y z, aim x y z, area

  const groupsOf = new WeakMap(); // the floodlights of a circuit -> their groups

  function faceArea(geometry) {
    if (!geometry.boundingBox) geometry.computeBoundingBox();
    const b = geometry.boundingBox;
    return (b.max.x - b.min.x) * (b.max.y - b.min.y);
  }
  function groupNear(cells, cx, cz, x, y, z) {
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) {
      const near = (cells.get((cx + i) + ',' + (cz + j)) || []).find(g => Math.hypot(g.x - x, g.y - y, g.z - z) < GROUP);
      if (near) return near;
    }
    return null;
  }
  function makeGroups(flood) {
    const m = flood.lamp.instanceMatrix.array, face = faceArea(flood.lamp.geometry), groups = [], cells = new Map();
    for (let o = 0; o < flood.n * 16; o += 16) {
      const width = Math.hypot(m[o], m[o + 1], m[o + 2]), height = Math.hypot(m[o + 4], m[o + 5], m[o + 6]),
        depth = Math.hypot(m[o + 8], m[o + 9], m[o + 10]) || 1;
      if (!(width * height > 0)) continue;
      const x = m[o + 12], y = m[o + 13], z = m[o + 14], cx = Math.floor(x / CELL), cz = Math.floor(z / CELL);
      let group = groupNear(cells, cx, cz, x, y, z);
      if (!group) {
        group = { x, y, z, heads: [] };
        groups.push(group);
        const cell = cx + ',' + cz;
        if (cells.has(cell)) cells.get(cell).push(group); else cells.set(cell, [group]);
      }
      group.heads.push(x, y, z, m[o + 8] / depth, m[o + 9] / depth, m[o + 10] / depth, face * width * height);
    }
    return groups;
  }

  // The strongest lights so far, strongest first: strength, direction x y z, spread. One more than MAX is kept, for the fading
  const LIGHT = 5, best = new Float64Array((MAX + 1) * LIGHT);
  let found = 0;
  function keep(strength, x, y, z, spread) {
    let k = found;
    while (k > 0 && best[(k - 1) * LIGHT] < strength) k--;
    if (k > MAX) return;
    best.copyWithin((k + 1) * LIGHT, k * LIGHT, MAX * LIGHT);
    const o = k * LIGHT;
    best[o] = strength;
    best[o + 1] = x;
    best[o + 2] = y;
    best[o + 3] = z;
    best[o + 4] = spread;
    if (found <= MAX) found++;
  }
  function addGroup(heads, eye, cone, spill) {
    let strength = 0, X = 0, Y = 0, Z = 0, area = 0;
    for (let i = 0; i < heads.length; i += HEAD) {
      const x = heads[i] - eye.x, y = heads[i + 1] - eye.y - EYE, z = heads[i + 2] - eye.z, d = Math.hypot(x, y, z);
      const facing = -(x * heads[i + 3] + y * heads[i + 4] + z * heads[i + 5]) / d;
      if (!(facing > 0)) continue;
      const seen = heads[i + 6] * facing / (d * d), beam = U.smooth(U.clamp((facing - cone[0]) / (cone[1] - cone[0]), 0, 1));
      const light = seen * U.lerp(spill, 1, beam);
      strength += light;
      area += seen;
      X += x / d * light;
      Y += y / d * light;
      Z += z / d * light;
    }
    if (!(strength > 0)) return;
    const l = Math.hypot(X, Y, Z) || 1;
    // (its spread as seen from here, squared: how far apart the heads are, and the size of their faces)
    keep(strength, X / l, Y / l, Z / l, Math.max(0, 1 - l / strength) + area / 12);
  }

  // Puts the lights seen from `eye` into the mixer's uniforms and says how many. light: how bright a lamp's face is; cone: the
  // cosines between which a beam fades
  function place(flood, eye, light, colour, cone, uniforms) {
    uniforms.uLights.value = found = 0;
    if (!(light > 0)) return 0;
    if (!groupsOf.has(flood)) groupsOf.set(flood, makeGroups(flood));
    const spill = flood.city ? STREET_SPILL : TOWER_SPILL;
    for (const g of groupsOf.get(flood))
      if (Math.abs(g.x - eye.x) <= REACH && Math.abs(g.z - eye.z) <= REACH) addGroup(g.heads, eye, cone, spill);
    const n = Math.min(MAX, found), next = found > MAX ? best[MAX * LIGHT] : 0;
    for (let i = 0; i < n; i++) {
      const o = i * LIGHT, strength = best[o], fade = next / strength;
      uniforms.uLight.value[i].set(best[o + 1], best[o + 2], best[o + 3], strength * (1 - fade * fade));
      // (a mirrored spot is never brighter than the lamp itself: a group seen small and strong is drawn as wide as its light asks for)
      uniforms.uSpread.value[i] = Math.max(best[o + 4], strength / (2 * Math.PI));
    }
    uniforms.uLightCol.value.copy(colour).multiplyScalar(light * (flood.city ? STREET_COVER : TOWER_COVER) / (2 * Math.PI));
    uniforms.uLights.value = n;
    return n;
  }

  F1.R3MirrorLamps = { MAX, place };
})();
