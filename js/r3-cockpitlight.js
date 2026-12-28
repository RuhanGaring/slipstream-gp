// The light inside a car's cockpit, and round its halo and rim. It is a narrow well: a place in it sees only part of
// the sky, but it also gets the light that comes back off what the sun falls on in there, the driver's suit and gloves
// and the paint of the rim. Under a clear midday sky that second light is as strong as the first, and it is what makes
// a real cockpit readable in shade.
// Both were traced beforehand for every car model (js/assets/cockpitlight.js), at some thousand places on its surfaces.
// Here each vertex takes them from the places round it that face the same way (attribute aCk: the bounce as r, g, b
// and the share of the sky's light as a; attribute aCkRound: how the bounce goes as the sun goes round the car), and the
// shader puts them on the light of the moment.
(function (G) {
  'use strict';
  const F1 = G.F1, THREE = G.THREE;

  // a traced place as stored: x, y, |z| in the box, the way it faces (signed), the bounce (square root), the sky's share,
  // and the bounce's waves as the sun goes round the car: cosine and sine from straight ahead over the right, once and
  // twice round (signed, in STEEPEST)
  const BYTES = 14;
  const LIGHTS = 8; // values of a place's light, the last eight bytes
  const STEEPEST = 2;
  const REACH = 0.045; // metres round a vertex from which it takes its light
  const FADE = 0.1; // metres at the edge of the box over which the traced light gives way to an open place's
  const BYTE = 255, SIGNED = 127;

  // ---------- the traced places ----------
  const tables = {};
  function tableOf(carId) {
    if (carId in tables) return tables[carId];
    const { box, cars } = F1.Assets.cockpitLight, text = cars[carId];
    return (tables[carId] = text ? unpack(text, box) : null);
  }
  function unpack(text, box) {
    const packed = atob(text), raw = new Uint8Array(packed.length), signed = new Int8Array(raw.buffer);
    for (let i = 0; i < raw.length; i++) raw[i] = packed.charCodeAt(i);
    const count = raw.length / BYTES, size = [0, 1, 2].map(k => Math.ceil((box.max[k] - box.min[k]) / REACH));
    const t = { box, size, at: new Float32Array(count * 3), facing: new Float32Array(count * 3), light: new Float32Array(count * LIGHTS) };
    const scale = [0, 1, 2].map(k => (box.max[k] - box.min[k]) / BYTE), order = orderByCell(t, raw, scale, count);
    for (let i = 0; i < count; i++) {
      const o = order[i] * BYTES, v = i * 3, l = i * LIGHTS;
      for (let k = 0; k < 3; k++) {
        t.at[v + k] = box.min[k] + raw[o + k] * scale[k];
        t.facing[v + k] = signed[o + 3 + k] / SIGNED;
        t.light[l + k] = (raw[o + 6 + k] / BYTE) ** 2;
      }
      t.light[l + 3] = raw[o + 9] / BYTE;
      for (let k = 4; k < LIGHTS; k++) t.light[l + k] = signed[o + 6 + k] / SIGNED;
    }
    return t;
  }
  // the stored places in the order of a grid of cells as wide as the reach: those round a point then lie side by side, and
  // t.first says where each cell begins
  function orderByCell(t, raw, scale, count) {
    const [nx, ny, nz] = t.size, cell = new Int32Array(count), at = (i, k) => cellOf(t, k, t.box.min[k] + raw[i * BYTES + k] * scale[k]);
    t.first = new Int32Array(nx * ny * nz + 1);
    for (let i = 0; i < count; i++) {
      cell[i] = at(i, 0) + nx * (at(i, 1) + ny * at(i, 2));
      t.first[cell[i] + 1]++;
    }
    for (let c = 1; c < t.first.length; c++) t.first[c] += t.first[c - 1];
    const next = t.first.slice(), order = new Int32Array(count);
    for (let i = 0; i < count; i++) order[next[cell[i]]++] = i;
    return order;
  }
  function cellOf(t, axis, v) {
    return Math.max(0, Math.min(t.size[axis] - 1, Math.floor((v - t.box.min[axis]) / REACH)));
  }

  // ---------- a vertex's light ----------
  const _sum = new Float32Array(LIGHTS);
  // the light at p for a surface facing n, both in the car's frame, into _sum; false where nothing was traced
  function gather(t, p, n) {
    const z = Math.abs(p.z), nz = p.z < 0 ? -n.z : n.z;
    const cx = cellOf(t, 0, p.x), cy = cellOf(t, 1, p.y), cz = cellOf(t, 2, z);
    let total = 0;
    _sum.fill(0);
    for (let k = Math.max(0, cz - 1); k <= Math.min(t.size[2] - 1, cz + 1); k++) {
      for (let j = Math.max(0, cy - 1); j <= Math.min(t.size[1] - 1, cy + 1); j++) {
        const row = t.size[0] * (j + t.size[1] * k);
        const from = t.first[row + Math.max(0, cx - 1)], to = t.first[row + Math.min(t.size[0] - 1, cx + 1) + 1];
        total += addPlaces(t, from, to, p.x, p.y, z, n.x, n.y, nz);
      }
    }
    if (total <= 0) return false;
    for (let c = 0; c < LIGHTS; c++) _sum[c] /= total;
    if (p.z < 0) { // (the sines the other way round)
      _sum[5] = -_sum[5];
      _sum[7] = -_sum[7];
    }
    return true;
  }
  // the places from one number to another, each by how near it lies and how alike it faces; the sum of their weights
  function addPlaces(t, from, to, x, y, z, nx, ny, nz) {
    const { at, facing, light } = t;
    let total = 0;
    for (let i = from; i < to; i++) {
      const o = i * 3, dx = at[o] - x, dy = at[o + 1] - y, dz = at[o + 2] - z;
      const near = 1 - (dx * dx + dy * dy + dz * dz) / (REACH * REACH);
      if (near <= 0) continue;
      const alike = facing[o] * nx + facing[o + 1] * ny + facing[o + 2] * nz;
      if (alike <= 0) continue;
      const weight = near * near * alike * alike * alike, l = i * LIGHTS;
      for (let c = 0; c < LIGHTS; c++) _sum[c] += light[l + c] * weight;
      total += weight;
    }
    return total;
  }
  // how far inside the box a place lies: 1 inside, falling to 0 at its edge (its middle plane, z = 0, is no edge)
  function insideBox(box, p) {
    const x = Math.min(p.x - box.min[0], box.max[0] - p.x), y = Math.min(p.y - box.min[1], box.max[1] - p.y);
    return THREE.MathUtils.clamp(Math.min(x, y, box.max[2] - Math.abs(p.z)) / FADE, 0, 1);
  }

  // ---------- a car's meshes ----------
  const _p = new THREE.Vector3(), _n = new THREE.Vector3(), _tip = new THREE.Vector3();
  const _inverse = new THREE.Matrix4();
  const NORMAL_STEP = 0.01; // metres

  // vertex i of a mesh in the car's frame, into _p; the arms as their bones hold them
  function placeVertex(mesh, i, toCar) {
    _p.fromBufferAttribute(mesh.geometry.attributes.position, i);
    if (mesh.isSkinnedMesh) mesh.applyBoneTransform(i, _p);
    _p.applyMatrix4(toCar);
  }
  // the way it faces there, into _n
  function turnNormal(mesh, i, toCar, turn) {
    const { position, normal } = mesh.geometry.attributes;
    _n.fromBufferAttribute(normal, i);
    if (mesh.isSkinnedMesh) {
      _p.fromBufferAttribute(position, i);
      _tip.copy(_p).addScaledVector(_n, NORMAL_STEP);
      mesh.applyBoneTransform(i, _p);
      mesh.applyBoneTransform(i, _tip);
      _n.copy(_tip).sub(_p);
      _p.applyMatrix4(toCar);
    }
    _n.applyMatrix3(turn).normalize();
  }
  // the wave at k and k + 1 of _sum, counted from another direction
  function turnWave(k, angle) {
    const cos = _sum[k], sin = _sum[k + 1];
    _sum[k] = cos * Math.cos(angle) + sin * Math.sin(angle);
    _sum[k + 1] = sin * Math.cos(angle) - cos * Math.sin(angle);
  }
  // Every mesh whose shader reads aCk needs one: WebGL gives a missing attribute what the last draw left in its slot. So it
  // is there at once, as out in the open, and filled in afterwards.
  function openAttributes(geometry) {
    const count = geometry.attributes.position.count, light = new Uint8Array(count * 4), round = new Int8Array(count * 4);
    for (let i = 3; i < light.length; i += 4) light[i] = BYTE;
    geometry.setAttribute('aCk', new THREE.BufferAttribute(light, 4, true));
    geometry.setAttribute('aCkRound', new THREE.BufferAttribute(round, 4, true));
  }
  // Fills in a mesh's light, a few hundred vertices a step. toCar: where the mesh was in the car when it was given.
  const STEP_VERTICES = 256;
  function* lightMesh(mesh, table, toCar) {
    const { aCk, aCkRound } = mesh.geometry.attributes, light = aCk.array, round = aCkRound.array, lit = { at: [], inside: [] };
    const turn = new THREE.Matrix3().getNormalMatrix(toCar);
    const heading = Math.atan2(toCar.elements[2], toCar.elements[0]); // of the mesh's own x axis, from the car's
    for (let i = 0; i < aCk.count; i++) {
      if (i % STEP_VERTICES === STEP_VERTICES - 1) yield;
      placeVertex(mesh, i, toCar);
      const inside = insideBox(table.box, _p);
      if (inside <= 0) continue;
      turnNormal(mesh, i, toCar, turn);
      if (!gather(table, _p, _n)) continue;
      for (let c = 0; c < 3; c++) light[i * 4 + c] = Math.round(Math.sqrt(_sum[c]) * inside * BYTE);
      light[i * 4 + 3] = Math.round((1 + (_sum[3] - 1) * inside) * BYTE);
      lit.at.push(i);
      lit.inside.push(inside);
      turnWave(4, heading);
      turnWave(6, 2 * heading);
      for (let c = 0; c < 4; c++) round[i * 4 + c] = Math.round(THREE.MathUtils.clamp(_sum[4 + c], -1, 1) * SIGNED);
    }
    aCk.needsUpdate = true;
    aCkRound.needsUpdate = true;
    litPlaces.set(mesh.geometry, { at: Uint32Array.from(lit.at), inside: Float64Array.from(lit.inside) });
    const { aSky } = mesh.geometry.attributes;
    if (!aSky) return;
    clearSelfShade(mesh.geometry, aSky.array);
    aSky.needsUpdate = true;
  }
  // The car's own shade (attribute aSky, js/r3-carshade.js) is the same car hiding the same sky as the traced light counts,
  // so where that light holds the shade is taken out: with both, the halo and the cockpit's sides were shaded twice.
  // Both are made in steps under the menu, and either may be there first: the one that comes second calls this, with the
  // shade's values, once.
  const litPlaces = new WeakMap(); // a geometry -> its vertices in the traced light and how far inside the box they lie
  function clearSelfShade(geometry, shade) {
    const lit = litPlaces.get(geometry);
    if (!lit) return;
    lit.at.forEach((vertex, k) => {
      for (let c = vertex * 2; c < vertex * 2 + 2; c++) shade[c] += Math.round((BYTE - shade[c]) * lit.inside[k]);
    });
  }
  // body: a car as js/r3-car.js builds it, at rest. Geometries are shared by the cars of a model: each is done once.
  function light(body) {
    const table = tableOf(body.userData.carId);
    body.updateMatrixWorld(true);
    _inverse.copy(body.matrixWorld).invert();
    body.traverse(mesh => {
      if (!mesh.isMesh || Array.isArray(mesh.material) || !mesh.material.userData.cockpitLight || mesh.geometry.attributes.aCk) return;
      openAttributes(mesh.geometry);
      if (!table || !mesh.geometry.attributes.normal) return;
      const steps = lightMesh(mesh, table, new THREE.Matrix4().multiplyMatrices(_inverse, mesh.matrixWorld));
      if (mesh.isSkinnedMesh) while (!steps.next().done); // (the arms at once: they may have moved by the next step)
      else waiting.push(steps);
    });
    if (waiting.length && !working) working = work();
  }

  // ---------- the work in steps ----------
  // Nine car models are most of two seconds of work: a slice at a time, so that no picture waits for it.
  const SLICE = 6; // milliseconds
  const waiting = [];
  let working = null;
  async function work() {
    while (waiting.length) {
      await F1.U.wait(0);
      const until = performance.now() + SLICE;
      while (waiting.length && performance.now() < until) if (waiting[0].next().done) waiting.shift();
    }
    working = null;
  }
  // resolves once every car given so far has its light: the loading waits for it
  function settled() {
    return working || Promise.resolve();
  }

  // ---------- the shader ----------
  // (how much lighter than it is the cockpit's shade is shown, for both stages)
  const SHOWN = `
    uniform float uCkShown;
    uniform float uCkNight;
    uniform float uCkFlat;
    uniform float uCkCloud;
    uniform float uCkBounce;
    uniform vec3 uCkSky;

    // An onboard camera shows such shade lighter than it is against the sunlit road: its picture is flatter in the dark than
    // the game's. The more shut in a place is, the more it gets, up to uCkShown; in the open nothing. Under the floodlights
    // it goes up to uCkNight, which keeps a night cockpit as light as it was.
    float ckLifted(float open) {
      float most = mix(uCkShown, uCkNight, uFloodOn);
      return most / (1.0 + (most - 1.0) * open);
    }

    // An onboard camera's picture has less between sun and shade than the game's: it shows a glove in shade at 0.1 to 0.2 of
    // one in the sun, where the game's stood at 0.06. How much light the shade gains for it: got is a place's light as a
    // share of the light outside, open its share of the sky. The more light a place has the less it gains, one in the sun next to
    // nothing, and where the car opens to all of the sky nothing, as the bodywork outside. Nor does it hold in a tunnel or a
    // gallery or by night (uCkFlat), where the camera has no daylight to balance.
    float ckGain(float got, float open) {
      const float DIM = 0.3;
      float gain = max(0.0, 1.0 - got) / (1.0 + got / DIM);
      return uCkFlat * gain * min(1.0, 2.0 - 2.0 * open);
    }
  `;
  const VERTEX_HEAD = `
    attribute vec4 aCk;
    attribute vec4 aCkRound;
    varying vec4 vCk;
    varying float vCkRound;
    uniform vec3 uSunDir;
    #ifdef R3_LITE
      varying vec3 vCkShown;
      uniform vec3 uSunCol;
    #endif
  `;
  // (the car's heading from the mesh's x axis: it lies level in every mesh, the steering wheel's too)
  const VERTEX_LIGHT = `
    #include <begin_vertex>
    vCk = aCk;
    vec2 ckAlong = normalize(modelMatrix[0].xz), ckSun = normalize(uSunDir.xz + 1e-5);
    float ckCos = dot(ckAlong, ckSun), ckSin = ckAlong.x * ckSun.y - ckAlong.y * ckSun.x;
    vec4 ckWaves = vec4(ckCos, ckSin, ckCos * ckCos - ckSin * ckSin, 2.0 * ckCos * ckSin);
    vCkRound = 1.0 + ${STEEPEST.toFixed(1)} * dot(aCkRound, ckWaves);
    // (the light materials work lift and gain out at the corners, for a place out of the sun: its light is the bounce and
    // the sky's, which is about SKY of a clear day's sun. As the bounce may be red, all the light it gains goes to the sky's
    // part, which is gained that much more)
    #ifdef R3_LITE
    {
      const float SKY = 0.16, LEAST = 0.01;
      float lift = ckLifted(vCk.a), cloudy = uCkCloud / max(uCkCloud + uSunCol.g, 1e-6);
      float bounce = dot(vCk.rgb * vCk.rgb, vec3(1.0 / 3.0)) * BRIGHTEST * uCkBounce * lift * max(0.0, vCkRound) * (1.0 - cloudy);
      float sky = mix(SKY, 1.0, cloudy) * vCk.a * lift;
      vCkShown = vec3(lift, ckGain(bounce + sky, vCk.a), (bounce + sky) / max(sky, LEAST));
    }
    #endif
  `;
  const FRAGMENT_HEAD = `
    varying vec4 vCk;
    varying float vCkRound;
    #ifdef R3_LITE
      varying vec3 vCkShown;
    #endif
    uniform float uCkVeil;

    // Light with a gain on top. What it gains is skylight: it has the sky's colour in place of the light's own, so carbon and
    // white cloth turn blue in the shade of a clear day and red cloth stays red. Whatever the paint, the gain is as bright
    // as it would be without the colour. blue: how much of the sky's colour it has.
    const vec3 LUMA = vec3(0.2126, 0.7152, 0.0722);
    vec3 ckGained(vec3 light, vec3 paint, float gain, float blue) {
      vec3 sky = paint * mix(vec3(1.0), uCkSky, blue);
      return light + sky * gain * dot(light, LUMA) / dot(sky, LUMA);
    }
    // (white cloth shows the colour of its light far stronger than carbon, whose picture is mostly gloss and haze: with all
    // of it a white suit in deep shade looked like blue jeans)
    float ckPaler(vec3 paint) {
      const float WHITE_LESS = 2.5;
      return 1.0 / (1.0 + WHITE_LESS * dot(paint, LUMA));
    }

    // How much sun the cockpit as a whole is in, 0 behind a building or in a tunnel: the sun's shadow map is asked past
    // the car's own parts, which the trace has counted.
    float ckInSun() {
      #ifdef USE_SHADOWMAP
      #if NUM_DIR_LIGHT_SHADOWS > 0
        const float PAST_CAR = 2.6; // metres toward the sun
        #ifdef R3_LITE
          vec3 at = vDirectionalShadowCoord[0].xyz / vDirectionalShadowCoord[0].w;
          at.z -= PAST_CAR / r3Pcss.x;
          return vViewPosition.z < r3ShadowEnd ? textureLod(r3ShMap, at, 0.0) : 1.0 - vRoofK;
        #else
          if (vViewPosition.z < r3Casc[0].z) {
            // (looks on a disc, turned at every pixel and frame as r3Pcf does: the shade of a fence or of leaves is a
            // pattern as fine as the map, and looks that stand still drew the map's squares all over the cockpit)
            const float SPREAD = 0.4; // metres
            const int LOOKS = 8;
            float turn = r3Ign(gl_FragCoord.xy + r3ShFrame * 5.588238) * 6.2831853;
            vec3 at = vDirectionalShadowCoord[0].xyz / vDirectionalShadowCoord[0].w;
            at.z -= PAST_CAR / r3Pcss.x;
            vec2 aside = SPREAD / (r3Pcss.y * directionalLightShadows[0].shadowMapSize);
            float lit = 0.0;
            for (int i = 0; i < LOOKS; i++) {
              float angle = turn + float(i) * 2.3999632;
              vec2 look = vec2(cos(angle), sin(angle)) * sqrt((float(i) + 0.5) / float(LOOKS)) * aside;
              lit += step(at.z, unpackRGBAToDepth(textureLod(directionalShadowMap[0], at.xy + look, 0.0)));
            }
            return lit / float(LOOKS);
          }
          #if NUM_DIR_LIGHT_SHADOWS > 1
            // (the maps further out hold the scenery only)
            vec3 at = vDirectionalShadowCoord[1].xyz / vDirectionalShadowCoord[1].w;
            return step(at.z, unpackRGBAToDepth(textureLod(directionalShadowMap[1], at.xy, 0.0)));
          #endif
        #endif
      #endif
      #endif
      return 1.0 - vRoofK;
    }
  `;
  // (as the light is summed up, after everything else that shades the sky's light)
  const SUM = 'vec3 totalDiffuse = reflectedLight.directDiffuse';
  const FRAGMENT_LIGHT = `
    {
      // (the light materials have the gain from the corners, and it fades out where the sun shines)
      #ifdef R3_LITE
        float ckLift = vCkShown.x;
        float ckMore = vCkShown.y * (1.0 - r3Lit) * max(0.0, 1.0 - 2.0 * vRoofK);
        vec3 ckBlue = uCkSky * ckMore;
        vec3 ckPale = mix(vec3(1.0), uCkSky, ckPaler(diffuseColor.rgb));
        reflectedLight.indirectDiffuse *= 1.0 + ckPale * (ckMore * vCkShown.z);
        reflectedLight.indirectSpecular *= 1.0 + ckBlue;
        #ifdef USE_CLEARCOAT
          clearcoatSpecularIndirect *= 1.0 + ckBlue;
        #endif
      #else
        float ckLift = ckLifted(vCk.a);
      #endif
      float ckSky = vCk.a * ckLift;
      reflectedLight.indirectDiffuse *= ckSky;
      reflectedLight.indirectSpecular *= ckSky;
      #ifdef USE_CLEARCOAT
        clearcoatSpecularIndirect *= ckSky;
      #endif
      vec3 ckHaze = vec3(0.0);
      #if NUM_DIR_LIGHTS > 0
        vec3 ckBounce = vCk.rgb * vCk.rgb * BRIGHTEST * uCkBounce * ckLift;
        if (ckBounce.r + ckBounce.g + ckBounce.b > 0.0) {
          DirectionalLight ckSun = directionalLights[NUM_DIR_LIGHTS - 1];
          float ckLit = ckInSun(); // (by night the towers fill each other's shadows, as in js/r3-shadow.js)
          float ckInto = max(0.0, vCkRound) * mix(ckLit, max(ckLit, 0.55), uFloodOn) * r3FloodK();
          // (a satin surface also mirrors the lit parts, the more the flatter it is seen, and spread so wide that it adds
          // like matt light)
          #ifdef R3_LITE
            vec3 ckMirrored = material.specularColor + 0.02; // (about as much, and free)
          #else
            vec3 ckMirrored = EnvironmentBRDF(
              normal, normalize(vViewPosition), material.specularColor, material.specularF90, material.roughness);
          #endif
          reflectedLight.indirectDiffuse += ckBounce * ckInto * ckSun.color * BRDF_Lambert(diffuseColor.rgb + ckMirrored);
          // (the bright picture round the cockpit scatters in the camera's glass: in no real frame is a dark corner quite
          // black. By night the floodlit road is a small part of it)
          vec3 ckRound = (irradiance + iblIrradiance) * (1.0 - vRoofK) + uTunIrr * vTunK + ckSun.color * ckLit * (1.0 - uFloodOn);
          ckHaze = ckRound * RECIPROCAL_PI * uCkVeil * (1.0 - vCk.a);
        }
      #endif
      #ifndef R3_LITE
        const float GLOSS = 0.02; // (what even a black part sends back)
        vec3 ckFull = BRDF_Lambert(diffuseColor.rgb + GLOSS) * (uSunCol + uCkCloud);
        vec3 ckGot = reflectedLight.directDiffuse + reflectedLight.indirectDiffuse;
        float ckMore = ckGain((ckGot.r + ckGot.g + ckGot.b) / max(ckFull.r + ckFull.g + ckFull.b, 1e-6), vCk.a);
        ckMore *= 1.0 - smoothstep(0.0, 0.5, vRoofK);
        reflectedLight.indirectDiffuse = ckGained(
          reflectedLight.indirectDiffuse, diffuseColor.rgb + 1e-5, ckMore, ckPaler(diffuseColor.rgb));
        reflectedLight.indirectSpecular = ckGained(reflectedLight.indirectSpecular, vec3(1.0), ckMore, 1.0);
        #ifdef USE_CLEARCOAT
          clearcoatSpecularIndirect = ckGained(clearcoatSpecularIndirect, vec3(1.0), ckMore, 1.0);
        #endif
      #endif
      reflectedLight.indirectSpecular += ckHaze;
    }
    ${SUM}`;
  // The scene's alpha tells the screen's ambient occlusion how much of the light it may not touch, the sun's direct share
  // (js/r3-shaders.js). What the trace has already taken away is not taken away again.
  const DIRECT_SHARE = 'r3Dir / max(r3Dir + r3Ind, 1e-5)';
  const SHARE_LEFT_OPEN = '1.0 - vCk.a * r3Ind / max(r3Dir + r3Ind, 1e-5)';
  function patch(shader) {
    const constants = `const float BRIGHTEST = ${F1.Assets.cockpitLight.brightest.toFixed(3)};\n`;
    shader.vertexShader = shader.vertexShader
      .replace('void main() {', constants + SHOWN + VERTEX_HEAD + 'void main() {')
      .replace('#include <begin_vertex>', VERTEX_LIGHT);
    shader.fragmentShader = shader.fragmentShader
      .replace('void main() {', constants + SHOWN + FRAGMENT_HEAD + 'void main() {')
      .replace(SUM, FRAGMENT_LIGHT)
      .replace(DIRECT_SHARE, SHARE_LEFT_OPEN);
  }
  // m: a material's cockpit light, on top of whatever else its shader does
  function receive(m) {
    const before = m.userData.patchExtra;
    m.userData.cockpitLight = true;
    m.userData.patchKey = (m.userData.patchKey || '') + '_ck';
    m.userData.patchExtra = shader => {
      if (before) before(shader);
      patch(shader);
    };
    return m;
  }

  F1.R3CockpitLight = { light, clearSelfShade, settled, receive };
})(typeof window !== 'undefined' ? window : globalThis);
