// The game's own cars built in Node from the files in this folder, without a browser or a graphics card, and their
// triangles round the cockpit for the light trace (trace.js).
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm'), zlib = require('zlib');
const { execFileSync } = require('child_process');

const ROOT = path.join(__dirname, '..', '..');
const SCRIPTS = [
  'util', 'data', 'vendor/three.min', 'assets/glove', 'assets/fabric', 'r3-textures', 'r3-shadow', 'r3-lampway', 'r3-shaders', 'r3-lod',
  'r3-helmet', 'r3-tyre', 'r3-dirt', 'r3-cockpitlight', 'r3-glove-cloth', 'r3-glove', 'r3-car',
].map(name => `js/${name}.js`);
const TEXELS = 64; // the cars' pictures are read this wide

// ---------- a page without a screen ----------
// a 2D canvas that draws nothing: the wheel's dials and the like have no part in the light
function emptyCanvas(canvas) {
  const made = {
    canvas,
    measureText: () => ({ width: 10 }),
    getImageData: (x, y, width, height) => ({ width, height, data: new Uint8ClampedArray(width * height * 4) }),
    createImageData: (width, height) => ({ width, height, data: new Uint8ClampedArray(width * height * 4) }),
  };
  const gradient = { addColorStop() {} };
  return new Proxy(made, {
    get: (o, key) => {
      if (key in o) return o[key];
      return String(key).startsWith('create') ? () => gradient : () => {};
    },
  });
}
function element() {
  const e = { style: {}, width: 300, height: 150, setAttribute() {}, addEventListener() {}, appendChild() {} };
  e.getContext = kind => (kind === '2d' ? emptyCanvas(e) : null);
  e.toDataURL = () => '';
  return e;
}
// (into this process itself: in a context of its own the game's loops over textures ran ten times slower)
function becomePage() {
  const document = {
    createElement: element, createElementNS: element, head: element(), body: element(),
    querySelector: () => null, getElementById: () => null, addEventListener() {},
  };
  const page = {
    document, window: globalThis, self: globalThis, Image: element,
    navigator: { userAgent: 'node', deviceMemory: 8 },
    location: { protocol: 'http:', search: '' },
    localStorage: { getItem: () => null, setItem() {} },
    addEventListener() {},
    requestAnimationFrame() {},
  };
  for (const [name, value] of Object.entries(page)) Object.defineProperty(globalThis, name, { value, configurable: true });
}

// ---------- the cars' files ----------
// every picture of the cars as TEXELS x TEXELS sRGB and alpha bytes (Node cannot read WebP: texels.py does)
function readTexels() {
  const args = [path.join(__dirname, 'texels.py'), path.join(ROOT, 'js/assets/cars/tex'), String(TEXELS)];
  return JSON.parse(execFileSync('python', args, { maxBuffer: 1 << 28 }));
}
// js/carmodels.js reads the files for a page (fetch, createImageBitmap); here only its decoder of a mesh is used, and
// what that decoder calls
function meshDecoder() {
  const source = fs.readFileSync(path.join(ROOT, 'js/carmodels.js'), 'utf8');
  const cut = head => new RegExp(`function ${head} \\{[\\s\\S]*?\\n {2}\\}\\r?\\n`).exec(source)[0];
  return vm.runInThisContext(`(() => { ${cut('unfoldNormals\\(packed\\)')} return ${cut('decode\\(bin, g\\)')} })()`);
}
function carModels() {
  const { THREE } = globalThis, decode = meshDecoder(), cars = new Map();
  function read(id) {
    const file = zlib.gunzipSync(fs.readFileSync(path.join(ROOT, `js/assets/cars/${id}.carz`)));
    const bytes = file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength);
    const length = new DataView(bytes).getUint32(4, true), start = 8 + length + ((4 - ((8 + length) % 4)) % 4);
    const meta = JSON.parse(Buffer.from(bytes, 8, length).toString()), bin = bytes.slice(start), done = new WeakMap();
    const tex = meta.tex.map(name => {
      const t = new THREE.Texture({ width: 4, height: 4 });
      t.name = name;
      return t;
    });
    const geo = g => {
      if (!done.has(g)) done.set(g, decode(bin, g));
      return done.get(g);
    };
    return { id, meta, tex, geo };
  }
  function get(id) {
    if (!cars.has(id)) cars.set(id, read(id));
    return cars.get(id);
  }
  return { has: () => true, get, small: false };
}

// the game's scripts, loaded once in a process: { F1, THREE }
function open() {
  if (!globalThis.F1) {
    becomePage();
    for (const file of SCRIPTS) vm.runInThisContext(fs.readFileSync(path.join(ROOT, file), 'utf8'), { filename: file });
    globalThis.F1.Assets.cockpitLight = { box: null, brightest: 1, cars: {} };
    globalThis.F1.CarModels = carModels();
  }
  return globalThis;
}
// one team for each car model, as [team id, car id]
function models() {
  const byCar = new Map();
  for (const team of open().F1.Data.TEAMS) {
    if (!byCar.has(team.car)) byCar.set(team.car, team.id);
  }
  return [...byCar].map(([car, team]) => [team, car]);
}

// ---------- triangles ----------
const LENGTHWISE = [-1.6, 2.6]; // metres from the car's origin that can throw light into the cockpit

// Parts whose picture the game draws itself, which cannot be seen here: the tub's weave, the wheel's screen, the helmet.
const DRAWN = { car: 0.05, helmet: 0.5 };

// a mesh's own colour at a place of its picture, linear
class Picture {
  constructor(material, texels, isHelmet) {
    const { map, color } = material, isDrawn = map && !texels[map.name];
    this.color = isDrawn ? Array(3).fill(isHelmet ? DRAWN.helmet : DRAWN.car) : [color.r, color.g, color.b];
    this.bytes = map && texels[map.name] ? Buffer.from(texels[map.name], 'base64') : null;
  }
  at(u, v) {
    if (!this.bytes) return [...this.color, 1];
    const x = Math.floor((u - Math.floor(u)) * TEXELS) % TEXELS, y = Math.floor((v - Math.floor(v)) * TEXELS) % TEXELS;
    const o = (y * TEXELS + x) * 4;
    return [0, 1, 2].map(k => this.color[k] * linear(this.bytes[o + k] / 255)).concat(this.bytes[o + 3] / 255);
  }
}
function linear(s) {
  return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
}

function isSeen(mesh) {
  const m = mesh.material;
  if (!mesh.isMesh || Array.isArray(m) || !mesh.geometry.attributes.normal || mesh.userData.shOnly) return false;
  const isGlass = /glass|visor/i.test(m.name) || (m.transparent && m.opacity < 0.9);
  return mesh.layers.mask === 1 && m.colorWrite !== false && !isGlass;
}
// the colours of the driver's cloth, which the shader paints (js/r3-glove-cloth.js): the glove as one, by its parts' areas
function clothColours(cockpit) {
  const shader = { uniforms: {}, vertexShader: '', fragmentShader: '' };
  cockpit.arms[0].mesh.material.userData.patchExtra(shader);
  const { uGloveCol, uSuitCol } = shader.uniforms;
  const [main, panel, tips, cuff, , palm] = uGloveCol.value.map(c => c.toArray());
  const glove = [0, 1, 2].map(k => 0.4 * main[k] + 0.15 * panel[k] + 0.1 * tips[k] + 0.2 * cuff[k] + 0.15 * palm[k]);
  return { glove, suit: uSuitCol.value.toArray() };
}

// The triangles of a team's car: { at, facing } nine numbers each, { colour } three, { isPaint } one. The driver is there
// as a whole, though the game draws the helmet and the chest only from outside and the legs only from the cockpit.
function triangles(teamId, texels) {
  const { F1, THREE } = open(), body = F1.R3Car.makeCar(F1.Data.TEAMS.find(t => t.id === teamId), 1, 'M');
  F1.R3Car.updateCockpit(body, 1e-4); // (puts the hands on the wheel)
  body.updateMatrixWorld(true);
  const { cockpit, lodGroups, wheels } = body.userData, cloth = clothColours(cockpit);
  const helmet = new Set(cockpit.helmet);
  const out = { at: [], facing: [], colour: [], isPaint: [] };
  const corners = [0, 1, 2].map(() => ({ p: new THREE.Vector3(), n: new THREE.Vector3(), tip: new THREE.Vector3() }));

  function placeCorner(c, mesh, turn, i) {
    const { position, normal } = mesh.geometry.attributes, STEP = 0.01;
    c.p.fromBufferAttribute(position, i);
    c.n.fromBufferAttribute(normal, i);
    if (mesh.isSkinnedMesh) {
      c.tip.copy(c.p).addScaledVector(c.n, STEP);
      mesh.applyBoneTransform(i, c.p);
      mesh.applyBoneTransform(i, c.tip);
      c.n.copy(c.tip).sub(c.p);
    }
    c.p.applyMatrix4(mesh.matrixWorld);
    c.n.applyMatrix3(turn).normalize();
  }
  function colourOf(mesh, picture, ids) {
    const { uv, aGl } = mesh.geometry.attributes, isGlove = i => aGl.getW(i) > 0.5;
    if (mesh.isSkinnedMesh) return [...(isGlove(ids[0]) ? cloth.glove : cloth.suit), 1];
    if (!uv) return picture.at(0, 0);
    const middle = axis => ids.reduce((sum, i) => sum + uv.getComponent(i, axis), 0) / 3;
    return picture.at(middle(0), middle(1));
  }
  function addMesh(mesh) {
    const { index, attributes } = mesh.geometry, count = index ? index.count : attributes.position.count;
    const isPaint = (mesh.material.userData.patchKey || '').startsWith('ckp'); // (carMat in js/r3-car.js)
    const picture = new Picture(mesh.material, texels, helmet.has(mesh)), turn = new THREE.Matrix3().getNormalMatrix(mesh.matrixWorld);
    for (let t = 0; t < count; t += 3) {
      const ids = [0, 1, 2].map(k => (index ? index.getX(t + k) : t + k));
      ids.forEach((i, k) => placeCorner(corners[k], mesh, turn, i));
      if (!corners.some(c => c.p.x > LENGTHWISE[0] && c.p.x < LENGTHWISE[1])) continue;
      const [r, g, b, alpha] = colourOf(mesh, picture, ids);
      if (mesh.material.transparent && alpha < 0.5) continue;
      for (const c of corners) {
        out.at.push(c.p.x, c.p.y, c.p.z);
        out.facing.push(c.n.x, c.n.y, c.n.z);
      }
      out.colour.push(r, g, b);
      out.isPaint.push(isPaint);
    }
  }
  for (const root of [lodGroups[0], ...wheels, cockpit.group]) {
    root.traverse(o => {
      if (isSeen(o)) addMesh(o);
    });
  }
  return out;
}

module.exports = { models, readTexels, triangles };
