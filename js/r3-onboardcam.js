// The broadcast's onboard camera: what the small camera on a Formula 1 car and its way to the screen do to the picture, on top of
// the lens, exposure and tone curve every view has (js/r3-post.js). One model, in the order the light and the signal go:
//   mounting  bolted to the car: engine and kerbs shake it by half a pixel or so, and its sensor is read line by line, so the
//             lines are shifted against each other
//   optics    glass and cover scatter a little of the whole picture's light over it: no black is quite black
//   cover     sun on the clear cover in front of the lens lights its film of dust: a haze over the blacks and ghosts of the sun,
//             also with the sun outside the picture; in rain its water film makes the picture milky and soft
//   sensor    the iris runs behind the light: it hesitates, then closes or opens within a second and slightly overshoots
//   camera    fewer pixels than the screen, a detail enhancer that draws thin rims along strong edges, noise reduction
//   link      a video encoder with too few bits: where the picture moves fast it drops small differences (grass and asphalt turn
//             smooth) and keeps strong edges; what stands still, the car, stays clear. Colour at half resolution
// Measured on Formula 1's own onboard laps of 2017 to 2026 (sun, cloud, rain, night), 2026-12-27.
//
// js/r3-post.js puts GLSL into its last pass, draws LINK after it and calls frame() before both.
(function () {
  'use strict';
  const F1 = window.F1 || (window.F1 = {}), THREE = window.THREE;
  if (!THREE) return;

  const CAMERAS = new Set(['tcam', 'nose', 'side']); // (the cockpit and the helmet view are the driver's eyes)
  // Amounts, all for a picture 1080 lines high
  const K = {
    engineShake: 0.55,      // px at full revs
    kerbShake: 1.5,         // px on a kerb at KERB_SPEED
    haze: 0.0035,           // the lit cover's light, as a share of the sun's
    ghosts: 0.006,          // and the sun's reflections between cover and lens
    glare: 0.02,            // always: this share of the picture's mean light lies over all of it
    mist: 0.36,             // in rain the wet cover's film adds this much more
    wetSoft: 0.45,          // and blurs the picture by this share of the ring of reads round each pixel
    drops: 0.35,            // and shows this share of the drops the open lens of the other cameras has: the wind wipes it
    iris: 4,                // 1/s, how stiff the iris's drive is
    softness: 0.6,          // px, how far apart the reads of the camera's own pixel are
    enhance: 0.7,           // rims along edges
    dropSlow: 0.012,        // differences the encoder drops where the picture barely moves, of white
    dropFast: 0.08,         // and where it moves by FAST
    glow: [0.42, 0.48, 0.62], // round lamps, against the bloom's own: a digital sensor's is cool, not film's red
  };
  const FAST = 0.035;         // picture heights in a fiftieth of a second: from here the encoder is short of bits
  const FULL_REVS = 12000;    // 1/min
  const KERB_SPEED = 50;      // m/s
  const BODY_HZ = 38;         // the pod on its mount, struck by a kerb
  const READOUT = 0.012;      // s from the picture's top line to its last
  const KERB_FADE = 6;        // 1/s
  const LINES = 1080;
  const SUN_REACH = 2.2;      // half pictures: how far outside the picture the sun still draws ghosts and haze
  const HAZE_TINT = [0.9, 1.0, 1.2];  // the film scatters blue most
  const GHOST_TINT = [1.1, 1.0, 0.7]; // the coating's yellow
  const TURN = 2 * Math.PI;

  const uniforms = {
    uObShake: { value: new THREE.Vector4() }, // engine: size (share of the width) and phase, then the body's
    uObLines: { value: new THREE.Vector2() }, // phase from the bottom line to the top, engine and body
    uObHaze: { value: new THREE.Vector3() },
    uObGhost: { value: new THREE.Vector3() },
    uObMist: { value: 0 },
    uObPace: { value: 0 },                    // 1 / FAST while the movement is known, 0 otherwise
    uObLink: { value: 0 },                    // 0: another camera; 1: this one; 2: and the link's pass follows, which wants
                                              // the movement in the alpha
  };
  const GLSL = `
uniform vec4 uObShake; uniform vec2 uObLines; uniform vec3 uObHaze; uniform vec3 uObGhost; uniform float uObMist;
uniform float uObPace; uniform float uObLink;
vec2 obShaken(vec2 uv) {
  uv.x += uObShake.x * sin(uObShake.y + uObLines.x * uv.y) + uObShake.z * sin(uObShake.w + uObLines.y * uv.y);
  return uv;
}
float obNoise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  vec4 h = fract(sin(vec4(dot(i, vec2(127.1, 311.7)), dot(i + vec2(1.0, 0.0), vec2(127.1, 311.7)),
    dot(i + vec2(0.0, 1.0), vec2(127.1, 311.7)), dot(i + 1.0, vec2(127.1, 311.7)))) * 43758.5453);
  return mix(mix(h.x, h.y, f.x), mix(h.z, h.w, f.x), f.y);
}
// (the cover's film is wiped by the wind from the middle outward, far too near to be in focus)
float obCoverFilm(vec2 uv) {
  vec2 d = uv - vec2(0.5, 0.62);
  return 0.55 + 0.6 * obNoise(d / (length(d) + 0.05) * 2.4 + length(d) + 5.0) + 0.3 * obNoise(uv * vec2(7.0, 4.0) + 9.0);
}
// The sun mirrored between the cover and the lens: a chain of three small discs with bright rims, on the line from the sun
// through the middle of the picture, a little long along it. p, sun: half heights from the middle
float obGhost(vec2 q, float at, float size) {
  float d = length((q - vec2(at, 0.0)) / vec2(1.25, 1.0)) / size;
  return (1.0 - smoothstep(0.88, 1.0, d)) * (0.4 + 0.6 * smoothstep(0.55, 0.9, d));
}
vec3 obGhosts(vec2 p, vec2 sun) {
  float far = length(sun);
  vec2 along = sun / max(far, 1e-3), q = vec2(dot(p, along), dot(p, vec2(-along.y, along.x)));
  if (abs(q.y) > 0.1) return vec3(0.0);
  float chain = obGhost(q, 0.58 * far, 0.078) + 0.8 * obGhost(q, 0.505 * far, 0.064) + obGhost(q, 0.44 * far, 0.070);
  return uObGhost * chain * smoothstep(0.5, 1.2, far);
}
vec3 obCoverHaze(vec2 uv) { return uObHaze * obCoverFilm(uv); }
vec3 obCoverMist(vec3 c, vec2 uv, float mean) { return mix(c, vec3(mean), uObMist * obCoverFilm(uv)); }`;

  const LINK = `
varying vec2 vUv;
uniform sampler2D tSrc; uniform vec2 uLine; uniform vec4 uCamera; uniform vec2 uDrop; uniform float uDither; uniform vec2 uRes;
float luma(vec3 c) { return dot(c, vec3(0.2126, 0.7152, 0.0722)); }
float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
vec3 at(vec2 o) { return texture2D(tSrc, vUv + o * uLine).rgb; }
void main() {
  vec4 here = texture2D(tSrc, vUv);
  float short_ = here.a, s = uCamera.x;
  vec3 pixel = mix(here.rgb, 0.25 * (at(vec2(s, s)) + at(vec2(s, -s)) + at(vec2(-s, s)) + at(vec2(-s, -s))), uCamera.z);
  float y = luma(pixel), step_ = mix(uDrop.x, uDrop.y, short_), sum = y, n = 1.0, ring = 0.0;
  vec3 colour = pixel * 2.0;
  for (int i = 0; i < 8; i++) {
    bool inner = i < 4;
    float a = float(i) * 1.5707963 + (inner ? 0.3 : 1.09);
    vec3 c = at(vec2(cos(a), sin(a)) * (inner ? 2.0 : 3.8));
    float l = luma(c), d = (l - y) / step_, w = exp(-d * d);
    sum += l * w; n += w;
    colour += inner ? c : 0.5 * c;
    if (inner) ring += l;
  }
  float edge = y - ring / 4.0;
  float shown = mix(y, sum / n, uCamera.z * min(4.0 * short_, 1.0));
  shown += uCamera.y * clamp(edge, -0.1, 0.1) * clamp(abs(edge) / (0.02 + 0.06 * short_) - 0.5, 0.0, 1.0);
  shown = mix(shown, ring / 4.0, uCamera.w);
  colour /= 8.0;
  vec3 c = shown + mix(pixel - y, colour - luma(colour), uCamera.z);
  gl_FragColor = vec4(c + (hash(vUv * uRes) - 0.5) * uDither, 1.0);
}`;
  const linkUniforms = {
    tSrc: { value: null },
    uLine: { value: new THREE.Vector2() },   // one of the 1080 lines, as a share of the picture's width and height
    uCamera: { value: new THREE.Vector4() }, // softness, enhancer, share of the rest, blur of the wet cover
    uDrop: { value: new THREE.Vector2() }, // the encoder's step: slow, fast
    uDither: { value: 1 / 255 }, uRes: { value: new THREE.Vector2() },
  };

  const sunlight = new THREE.Vector3();
  const state = { enginePhase: 0, bodyPhase: 0, kerb: 0 };
  // How far the camera is thrown about: by the engine with its revs, by the kerb the car is on
  function shake(car, dt, k) {
    const revs = car && car.rpm ? car.rpm / FULL_REVS : 0;
    const onKerb = car && car.onKerb ? Math.min(1, car.onKerb / 2) * Math.min(1.3, car.speed / KERB_SPEED) : 0;
    const width = LINES * 16 / 9, hertz = revs * FULL_REVS / 60, lines = uniforms.uObLines.value;
    state.kerb = Math.max(onKerb, state.kerb * Math.exp(-KERB_FADE * dt));
    state.enginePhase = (state.enginePhase + TURN * hertz * dt) % TURN;
    state.bodyPhase = (state.bodyPhase + TURN * BODY_HZ * dt) % TURN;
    uniforms.uObShake.value.set(k * K.engineShake * revs * revs / width, state.enginePhase,
      k * K.kerbShake * state.kerb / width, state.bodyPhase);
    lines.set(-TURN * hertz * READOUT, -TURN * BODY_HZ * READOUT); // (the top line is read first)
  }
  // (the film scatters the sky's light too: half the sun's own colour is enough)
  function sunOnCover(light, share) {
    const grey = 0.2126 * light.r + 0.7152 * light.g + 0.0722 * light.b;
    const half = c => (c + grey) / 2;
    sunlight.set(half(light.r), half(light.g), half(light.b)).multiplyScalar(share);
    uniforms.uObHaze.value.fromArray(HAZE_TINT).multiply(sunlight).multiplyScalar(K.haze);
    uniforms.uObGhost.value.fromArray(GHOST_TINT).multiply(sunlight).multiplyScalar(K.ghosts);
  }
  function still() {
    uniforms.uObShake.value.set(0, 0, 0, 0);
    uniforms.uObHaze.value.set(0, 0, 0);
    uniforms.uObMist.value = 0;
    uniforms.uObPace.value = uniforms.uObLink.value = 0;
  }
  // Before the last pass. view: js/r3-post.js render; width, height: the canvas; moves: the movement stands in the picture's alpha;
  // sun: how far it stands in front of the camera, 0 to 1; k: how much of the model, 1 as measured; linked: LINK follows
  function frame(view, width, height, moves, sun, k, linked) {
    const link = linkUniforms, rain = view.lensRain || 0;
    if (F1.Game && F1.Game.settings.shake === false) uniforms.uObShake.value.set(0, 0, 0, 0);
    else shake(view.car, view.dt || 0, k);
    uniforms.uObLink.value = linked ? 2 : 1;
    uniforms.uObPace.value = moves ? 1 / FAST : 0;
    uniforms.uObHaze.value.set(0, 0, 0);
    if (sun > 0) sunOnCover(view.sunCol, k * sun);
    uniforms.uObMist.value = k * (K.glare + K.mist * rain);
    link.uLine.value.set(height / LINES / width, 1 / LINES);
    link.uRes.value.set(width, height);
    link.uCamera.value.set(K.softness, K.enhance * k, Math.min(1, k), Math.min(1, k * K.wetSoft * rain));
    link.uDrop.value.set(K.dropSlow, K.dropFast * k);
  }

  F1.R3OnboardCam = { K, GLSL, LINK, uniforms, linkUniforms, frame, still, SUN_REACH, films: mode => CAMERAS.has(mode) };
})();
