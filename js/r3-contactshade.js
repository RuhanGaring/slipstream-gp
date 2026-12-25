// The dark contact under the cars where there is no last pass (Low and below). On High the last pass darkens the road round each
// car (js/r3-post.js carSky). Without one nothing but the sun's shadow stood under a car: in shade, under cloud and at night the
// cars hung over the road. Here the same baked picture of what a car hides of the sky (js/r3-carshade.js) is laid on the road as
// a see-through sheet a car, all of them in one draw, and multiplies what is there.
//
// The rule is the last pass's: only the light that does not come straight from the sun is taken away, so the sheet reads the
// sun's shadow map too. By night it is the same sheet: the floodlights stand all round, so what they light under a car is close
// to what the open sky would. (The lamps' own sides, as High has them, ask for a sheet twice as large: 1.3 to 2.8 ms of the
// frame on an integrated chip.)
//
// js/render3d.js layContactShade says each frame which cars, and the light of the road.
(function () {
  'use strict';
  const F1 = window.F1 || (window.F1 = {}), THREE = window.THREE, CS = F1.R3CarShade;
  if (!THREE || !CS) return;

  const MAX = 24;        // cars
  const NUMBERS = 16;    // a car: the road's frame under it (three rows of four), then row, bend, strength
  const LENGTHS = 8;     // pieces along the car: the sheet follows a crest or a dip
  const NO_SHADOW = new THREE.Matrix4();

  const cars = new THREE.InstancedInterleavedBuffer(new Float32Array(MAX * NUMBERS), NUMBERS);
  cars.setUsage(THREE.DynamicDrawUsage);
  const uniforms = {
    uShadeMap: CS.U.uShadeMap, uShadeExt: CS.U.uShadeExt, uShadeRows: CS.U.uShadeRows,
    uSunShare: { value: 0 },                      // of the light on open road
    uTone: { value: new THREE.Vector2(1, 1) },    // the camera curve's power at the road's brightness: in the shade, in the sun
    uAmount: { value: 1 }, uFloor: { value: 0 },  // how much of the baked shade shows, and the least light it leaves
    uHaze: { value: 0 },                          // 1/m
    uSunMap: { value: null }, uSunMatrix: { value: NO_SHADOW }, uSunBias: { value: new THREE.Vector2() }, uSunEnd: { value: 0 },
  };

  // (each point is drawn a little nearer the eye on its own line of sight, 3 cm over the road, so the sheet stays put on the
  // road and is not cut by a kerb's crown)
  const VERTEX = `
attribute vec4 aRow0, aRow1, aRow2, aCar;
uniform vec4 uShadeExt; uniform float uHaze; uniform mat4 uSunMatrix; uniform vec2 uSunBias;
varying vec2 vOnCar; varying vec3 vInSun; varying float vStrength, vDepth; flat varying float vModel;
void main() {
  vOnCar = uShadeExt.xy + position.xz * uShadeExt.zw;
  vec4 local = vec4(vOnCar.x, 0.004 + 0.5 * aCar.y * vOnCar.x * vOnCar.x, vOnCar.y, 1.0);
  vec3 world = vec3(dot(aRow0, local), dot(aRow1, local), dot(aRow2, local));
  vec3 up = vec3(aRow0.y, aRow1.y, aRow2.y), toEye = cameraPosition - world;
  vModel = aCar.x;
  vStrength = aCar.z * exp(-uHaze * length(toEye));
  vDepth = -(viewMatrix * vec4(world, 1.0)).z;
  vInSun = (uSunMatrix * vec4(world + up * uSunBias.y, 1.0)).xyz;
  vInSun.z += uSunBias.x;
  gl_Position = projectionMatrix * viewMatrix * vec4(world + toEye * min(0.06, 0.03 / max(dot(toEye, up), 0.2)), 1.0);
}`;
  // (a finished picture is multiplied, not light, so the share of light kept is raised to the camera curve's power there)
  const FRAGMENT = `
uniform sampler2D uShadeMap; uniform vec4 uShadeExt; uniform float uShadeRows, uSunShare, uAmount, uFloor; uniform vec2 uTone;
varying vec2 vOnCar; varying vec3 vInSun; varying float vStrength, vDepth; flat varying float vModel;
#ifdef SUN_MAP
uniform highp sampler2DShadow uSunMap; uniform float uSunEnd;
float sunSeen() {
  if (vDepth >= uSunEnd || any(lessThanEqual(vInSun, vec3(0.0))) || any(greaterThanEqual(vInSun, vec3(1.0)))) return 1.0;
  return mix(textureLod(uSunMap, vInSun, 0.0), 1.0, smoothstep(uSunEnd * 0.85, uSunEnd, vDepth));
}
#else
float sunSeen() { return 1.0; }
#endif
void main() {
  vec2 at = clamp((vOnCar - uShadeExt.xy) / uShadeExt.zw, 0.0, 1.0), edge = min(at, 1.0 - at) * uShadeExt.zw;
  float baked = textureLod(uShadeMap, vec2(at.x, (vModel + at.y) / uShadeRows), 0.0).r;
  baked = mix(1.0, baked, smoothstep(0.0, 0.3, min(edge.x, edge.y)));
  float sky = mix(1.0, uFloor + (1.0 - uFloor) * baked, uAmount), sun = sunSeen();
  float direct = uSunShare * sun / max(uSunShare * sun + 1.0 - uSunShare, 1e-4);
  float kept = mix(1.0, direct * (0.25 + 0.75 * smoothstep(0.02, 0.22, sky)) + (1.0 - direct) * sky, vStrength);
  gl_FragColor = vec4(vec3(pow(kept, mix(uTone.x, uTone.y, sun))), 1.0);
}`;

  function sheetGeometry() {
    const g = new THREE.InstancedBufferGeometry(), corners = [], index = [];
    for (let i = 0; i <= LENGTHS; i++) corners.push(i / LENGTHS, 0, 0, i / LENGTHS, 0, 1);
    for (let i = 0; i < LENGTHS * 2; i += 2) index.push(i, i + 1, i + 2, i + 2, i + 1, i + 3);
    g.setAttribute('position', new THREE.Float32BufferAttribute(corners, 3));
    g.setIndex(index);
    ['aRow0', 'aRow1', 'aRow2', 'aCar'].forEach((name, k) => g.setAttribute(name, new THREE.InterleavedBufferAttribute(cars, 4, k * 4)));
    return g;
  }
  function makeSheets() {
    const mesh = new THREE.Mesh(sheetGeometry(), new THREE.ShaderMaterial({
      uniforms, vertexShader: VERTEX, fragmentShader: FRAGMENT,
      transparent: true, depthWrite: false, toneMapped: false, side: THREE.DoubleSide,
      blending: THREE.CustomBlending, blendSrc: THREE.ZeroFactor, blendDst: THREE.SrcColorFactor, blendSrcAlpha: THREE.ZeroFactor,
      blendDstAlpha: THREE.OneFactor,
    }));
    mesh.name = 'car shade';
    mesh.frustumCulled = mesh.matrixAutoUpdate = mesh.visible = false;
    mesh.renderOrder = 2.5;
    return mesh;
  }
  // The sun's shadow map: Low's, read with one comparison. Potato has none; the other levels have several and a last pass
  function readSunMap() {
    const shadow = F1.R3Shadow, map = shadow ? shadow.U.r3ShMap.value : null, defines = sheets.material.defines;
    if (!!map !== !!defines.SUN_MAP) {
      if (map) defines.SUN_MAP = 1; else delete defines.SUN_MAP;
      sheets.material.needsUpdate = true;
    }
    if (!map) return;
    const light = shadow.S.lights[0].shadow;
    uniforms.uSunMap.value = map;
    uniforms.uSunEnd.value = shadow.U.r3ShadowEnd.value;
    uniforms.uSunMatrix.value = light.matrix;
    uniforms.uSunBias.value.set(light.bias, light.normalBias);
  }

  let sheets = null, count = 0;
  // Before a frame's cars, and once while loading, so that its shader is built with the others
  function begin(scene) {
    if (!sheets) sheets = makeSheets();
    if (sheets.parent !== scene) scene.add(sheets);
    readSunMap();
    count = 0;
  }
  // frame: the road's under the car; model: its row in the baked picture; bend: the road's, 1/m; strength: 0 to 1
  function add(frame, model, bend, strength) {
    if (count >= MAX) return;
    const e = frame.elements, a = cars.array, o = count++ * NUMBERS;
    for (let row = 0; row < 3; row++) for (let column = 0; column < 4; column++) a[o + row * 4 + column] = e[column * 4 + row];
    a[o + 12] = model;
    a[o + 13] = bend;
    a[o + 14] = strength;
  }
  // The frame's light on the road: see the uniforms
  function show(sunShare, toneInShade, toneInSun, haze, amount, floor) {
    sheets.visible = count > 0;
    if (!count) return;
    sheets.geometry.instanceCount = count;
    cars.needsUpdate = true;
    uniforms.uSunShare.value = sunShare;
    uniforms.uTone.value.set(toneInShade, toneInSun);
    uniforms.uHaze.value = haze;
    uniforms.uAmount.value = amount;
    uniforms.uFloor.value = floor;
  }
  function hide() { if (sheets) sheets.visible = false; }

  F1.R3ContactShade = { begin, add, show, hide };
})();
