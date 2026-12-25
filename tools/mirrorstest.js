#!/usr/bin/env node
// The order of work of the cars' baked reflections (js/r3-mirrors.js, js/r3-mirrorlamps.js), without a graphics card: the real
// files, with a renderer that only counts.   node tools/mirrorstest.js
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm');
const ROOT = path.join(__dirname, '..'), load = f => vm.runInThisContext(fs.readFileSync(path.join(ROOT, f), 'utf8'), { filename: f });
globalThis.window = globalThis.self = globalThis;
globalThis.document = { createElementNS: () => ({ style: {} }), createElement: () => ({ getContext: () => null }) };
load('js/vendor/three.min.js');
const THREE = globalThis.THREE, SAMPLES = 600;

const count = { draws: 0, frameTriangles: 0, disposed: 0, scenesFreed: 0 };
globalThis.F1 = {
  U: {
    lerp: (a, b, t) => a + (b - a) * t, smooth: x => x * x * (3 - 2 * x), clamp: (x, a, b) => Math.max(a, Math.min(b, x)), later: setTimeout
  },
  R3Tunnel: { of: track => track.tunnel || null },
  R3Reflect: { direct: () => scenery() },
};
function scenery() {
  const scene = new THREE.Scene();
  for (let i = 0; i < 900; i++) {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(6, 6, 6, 1 + i % 9, 4, 4));
    mesh.position.set(Math.cos(i) * i * 2, 2, Math.sin(i) * i * 2);
    mesh.updateMatrixWorld();
    scene.add(mesh);
  }
  scene.userData.free = () => { count.scenesFreed++; };
  return scene;
}
let target = null;
const info = { autoReset: true, render: { calls: 0, triangles: 0 } };
const renderer = {
  info, coordinateSystem: THREE.WebGLCoordinateSystem, autoClear: true, shadowMap: { autoUpdate: true },
  getRenderTarget: () => target, setRenderTarget: t => { target = t; },
  getClearColor: c => c, getClearAlpha: () => 1, setClearColor() {}, clear() {},
  render(scene) {
    const shown = scene.children.filter(o => o.visible && o.geometry && o.geometry.index);
    info.render.calls = shown.length;
    info.render.triangles = shown.reduce((sum, o) => sum + o.geometry.index.count / 3, 0);
    count.draws++;
    count.frameTriangles += info.render.triangles;
  },
};
const filter = {
  _lodPlanes: [], _sizeLods: [], _lodMax: 8, _cubeSize: 128,
  fromCubemap: (texture, out) =>
    out || { width: 384, height: 512, texture: {}, viewport: new THREE.Vector4(), dispose() { count.disposed++; } },
};
const cameras = new THREE.CubeCamera(0.3, 300, new THREE.WebGLCubeRenderTarget(1));
cameras.coordinateSystem = renderer.coordinateSystem;
cameras.updateCoordinateSystem();
const state = { hour: 14, tr: null, root: null, sky: null, skyReady: false, sunDir: new THREE.Vector3(0.3, 0.8, 0.2).normalize(), wet: 0 };
const cube = { out: null, ready: false, rt: new THREE.WebGLCubeRenderTarget(128) };
let lampLight = 0, car = null;
const host = {
  state, cube, renderer, wanted: () => true, ready: () => !!state.root, building: () => false,
  skySize: () => 128, skyFilter: () => filter, takePhoto: () => { state.skyReady = !!state.sky.came; },
  light: () => [state.tr.id, state.wet, state.hour, state.skyReady].join('|'), sunShines: () => true, hour: () => state.hour,
  leftOut: () => false, sceneryMaterial: () => host,
  openCube: () => cube.rt, closeCube() {},
  drawFace(place) {
    cameras.position.copy(place.position);
    cameras.updateMatrixWorld(true);
    place.draw(cameras.children[place.face]);
  },
  positionOf: () => car,
  placeLamps: (eye, uniforms) =>
    F1.R3MirrorLamps.place(state.root.userData.flood, eye, eye ? lampLight : 0, new THREE.Color(1, 1, 1), [0.5, 0.9], uniforms),
};
load('js/r3-mirrorlamps.js');
load('js/r3-mirrors.js');
const mirrors = F1.R3Mirrors.create(host);

let clock = 0, faults = 0;
performance.now = () => (clock += 0.001);
console.warn = (...x) => check('no error', false, ...x);
function check(what, ok, ...more) {
  console.log(ok ? 'ok   ' : 'WRONG', what, ...more);
  if (!ok) faults++;
}
const taken = () => mirrors.places.map(p => (p.map ? 1 : '.')).join('');
function enter(id, tunnel) {
  const ring = f => Float32Array.from({ length: SAMPLES }, (_, i) => 500 * f(i / SAMPLES * 2 * Math.PI));
  state.tr = { id, N: SAMPLES, x: ring(Math.cos), y: ring(Math.sin), z: new Float32Array(SAMPLES), tunnel };
  state.root = { userData: {} };
}
function frames(n, seen) { for (let i = 0; i < n; i++) {
  clock += 16;
  count.frameTriangles = 0;
  mirrors.frame({ loc: { i: 100 } });
  if (seen) seen();
} }
function untilDone(seen) {
  let n = 0;
  while (mirrors.job && n < 5000) {
    frames(1, seen);
    n++;
  }
  return n;
}
// four floodlight heads to one side, four to the other
function floodlights() {
  const heads = new Float32Array(8 * 16), o = new THREE.Object3D();
  for (let i = 0; i < 8; i++) {
    o.position.set(i < 4 ? 520 : 475, 18, i % 4);
    o.lookAt(500, 0, 0);
    o.updateMatrix();
    o.matrix.toArray(heads, i * 16);
  }
  return { lamp: { instanceMatrix: { array: heads }, geometry: new THREE.BoxGeometry(1, 0.6, 0.1) }, n: 8, city: false };
}

(async () => {
  enter('first');
  const order = [];
  frames(1);
  untilDone(() => { if (order[order.length - 1] !== taken()) order.push(taken()); });
  check(
    'switched on in a race: the places come in driving order',
    order.join(' ').endsWith('1..... 11.... 111... 1111.. 11111. 111111') && !count.disposed, order.join(' ')
  );
  count.draws = 0;
  await mirrors.warm();
  check('the same race again draws nothing', count.draws === 0 && !mirrors.job);

  state.sky = {};
  setTimeout(() => { state.sky.came = true; }, 60);
  check('a photo that comes late asks for another first picture of the race', await mirrors.warm() === false && state.skyReady);
  frames(20);
  check('a change of light waits until it has settled', !mirrors.job);
  frames(110);
  check(
    'then the pictures are taken anew, the old ones in use meanwhile',
    !!mirrors.job && taken() === '111111' && mirrors.light !== host.light()
  );

  enter('race', { i0: 200, i1: 260 });
  await mirrors.warm();
  check(
    'the loading screen waits for all of another circuit\'s places',
    mirrors.showing(state.root) && taken() === '111111' && cube.ready && !mirrors.job && count.scenesFreed === 1, taken()
  );
  check('its tunnel has a picture of its own', !!mirrors.tunnel);

  state.wet = 1;
  frames(130);
  let most = 0;
  const before = count.disposed, n = untilDone(() => { most = Math.max(most, count.frameTriangles); });
  check(
    'rain in the race: new pictures, the seven old ones let go', mirrors.light === host.light() && count.disposed - before === 7,
    n + ' frames, at most ' + most + ' triangles in one'
  );
  check('they come up slowly', mirrors.fadeEnd > 0 && mirrors.mixer.uniforms.uAlpha.value < 1);
  frames(70);
  check('and are whole after a second', mirrors.fadeEnd === 0 && mirrors.mixer.uniforms.uAlpha.value === 1);

  state.hour = 17;
  frames(1);
  check('another hour in the race: the cars mirror the sky map at once', !cube.ready && !mirrors.job);
  frames(130);
  untilDone();
  frames(70);
  check('and the new pictures when they are done', cube.ready && mirrors.light === host.light());

  count.draws = 0;
  frames(100);
  check('a standing car costs nothing', count.draws === 0, count.draws + ' draws');
  state.root.userData.flood = floodlights();
  lampLight = 5;
  car = new THREE.Vector3(501, 0, 0);
  frames(1);
  const u = mirrors.mixer.uniforms;
  check('by night each tower is one light', u.uLights.value === 2 && u.uLight.value[0].w >= u.uLight.value[1].w && u.uLight.value[1].w > 0);
  car = null;
  frames(1);
  lampLight = 0;
  car = new THREE.Vector3(505, 0, 0);
  frames(1);
  check('and gone when they are switched off', u.uLights.value === 0);

  mirrors.free();
  check('all is let go', !mirrors.places.length && !mirrors.job && !mirrors.scenery);
  process.exit(faults ? 1 : 0);
})();
