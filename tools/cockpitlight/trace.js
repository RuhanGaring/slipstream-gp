// The light inside the cars' cockpits (js/r3-cockpitlight.js), traced for every car model and written to
// js/assets/cockpitlight.js. Run again after a change to a car's file, the driver, the wheel or the cloth's colours:
//   node tools/cockpitlight/trace.js [cars at once]     (a few minutes on all cores; needs Python with Pillow for the pictures)
// A place is a patch of some 35 mm that faces one way. From each, rays go out as matt light would come in. One that finds
// the sky or the ground counts for the place's share of the sky; at what it hits instead, the sun is asked for, with the
// colour of all that was passed on the way. The sun stands at many places in the sky in turn. The bounce is their mean, a
// share of the sun's light on a surface that faces it, and round says how it goes as the sun goes round the car.
'use strict';
const fs = require('fs'), os = require('os'), path = require('path');
const { Worker, isMainThread, parentPort, workerData } = require('worker_threads');
const Cars = require('./cars.js'), { Tree } = require('./tree.js');

const OUT = path.join(__dirname, '..', '..', 'js', 'assets', 'cockpitlight.js');
const BOX = { min: [-0.55, 0.15, 0], max: [1.35, 1.12, 0.5] }; // metres; both sides of a car are alike, so z is |z|
const PATCH = 0.035; // metres
const SAMPLE = 0.01; // metres between the points that make up the patches
const POINTS = 16; // of them a patch keeps at most
const LEAST_AREA = 4e-6; // m2: smaller patches are slivers

const RAYS = 512, BOUNCES = 4;
const OFF_SURFACE = 0.002; // metres
const GROUND = 1; // the sunlit road and verge send up about as much as a clear sky sends down
const UNDER_CAR = 0.05, HALF_LENGTH = 2.6, HALF_WIDTH = 0.95;
const SUNS = [32, 46, 60].flatMap(height => Array.from({ length: 16 }, (_, k) => {
  const up = height * Math.PI / 180, turn = (k + 0.5) / 16 * 2 * Math.PI;
  return {
    d: [Math.cos(turn) * Math.cos(up), Math.sin(up), Math.sin(turn) * Math.cos(up)],
    waves: [Math.cos(turn), Math.sin(turn), Math.cos(2 * turn), Math.sin(2 * turn)],
  };
}));
const SUN_STEP = 5; // through the suns from ray to ray, so that near rays do not share one
const STEEPEST = 2; // a wave's height if all of the light came with the sun at one place

const CARBON = 0.05; // what the bare tub sends back (uCkAlb in js/r3-shaders.js)
// where the paint's inboard faces are that bare tub: as cockpitPaint in js/r3-car.js has it
const TUB = { x: [-0.12, 1.15], y: [0.16, 0.83], z: 0.34, outward: 0.25 };
const DARKEST = 0.01, BRIGHTEST_PAINT = 0.8;

const BYTES = 14; // a place as stored, see js/r3-cockpitlight.js
const LUMA = [0.2126, 0.7152, 0.0722];

// (the same numbers in every run, so that an unchanged car keeps its file)
function randomFrom(seed) {
  let s = seed;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const length = v => Math.hypot(v[0], v[1], v[2]) || 1;

class Car {
  constructor(teamId, texels) {
    const { at, facing, colour, isPaint } = Cars.triangles(teamId, texels);
    this.at = Float32Array.from(at);
    this.facing = Float32Array.from(facing);
    this.colour = Float32Array.from(colour);
    this.isPaint = isPaint;
    this.tree = new Tree(this.at);
    this.random = randomFrom(1);
    this.bareTub();
  }
  // the mean of a triangle's three corners
  static middle(of, t) {
    return [0, 1, 2].map(k => (of[t * 9 + k] + of[t * 9 + 3 + k] + of[t * 9 + 6 + k]) / 3);
  }
  bareTub() {
    for (let t = 0; t < this.isPaint.length; t++) {
      const [x, y, z] = Car.middle(this.at, t), outward = Car.middle(this.facing, t)[2] * Math.sign(z);
      const inTub = x > TUB.x[0] && x < TUB.x[1] && y > TUB.y[0] && y < TUB.y[1] && Math.abs(z) < TUB.z;
      const most = this.isPaint[t] && inTub && outward < TUB.outward ? CARBON : BRIGHTEST_PAINT;
      for (let k = 0; k < 3; k++) this.colour[t * 3 + k] = Math.min(most, Math.max(DARKEST, this.colour[t * 3 + k]));
    }
  }

  // ---------- light ----------
  // a direction round n as matt light comes in, from two random numbers
  static cosineRound(n, u, v) {
    const r = Math.sqrt(u), a = r * Math.cos(2 * Math.PI * v), b = r * Math.sin(2 * Math.PI * v), c = Math.sqrt(1 - u);
    const s = n[2] >= 0 ? 1 : -1, q = -1 / (s + n[2]), w = n[0] * n[1] * q;
    return [
      a * (1 + s * n[0] * n[0] * q) + b * w + c * n[0],
      a * s * w + b * (s + n[1] * n[1] * q) + c * n[1],
      -a * s * n[0] - b * n[1] + c * n[2],
    ];
  }
  // what comes along d from beyond the car, against a clear sky
  static beyond(p, d) {
    if (d[1] > 0) return 1;
    const far = -p[1] / d[1], x = p[0] + d[0] * far, z = p[2] + d[2] * far;
    return Math.abs(x) < HALF_LENGTH && Math.abs(z) < HALF_WIDTH ? UNDER_CAR : GROUND;
  }
  // the way triangle t faces, on the side that d comes from
  facingAgainst(t, d) {
    const n = Car.middle(this.facing, t), l = length(n) * (n[0] * d[0] + n[1] * d[1] + n[2] * d[2] > 0 ? -1 : 1);
    return n.map(v => v / l);
  }
  // One ray from p along d, passed on where it hits: adds the sun's light to light, returns the sky's that it found.
  follow(p, d, sun, light) {
    const { tree, random } = this, passed = [1, 1, 1];
    for (let b = 0; b < BOUNCES; b++) {
      const t = tree.cast(...p, ...d, false);
      if (t < 0) return Car.beyond(p, d) * passed.reduce((sum, c, k) => sum + c * LUMA[k], 0);
      const n = this.facingAgainst(t, d), far = tree.distance;
      p = p.map((v, k) => v + d[k] * far + n[k] * OFF_SURFACE);
      for (let k = 0; k < 3; k++) passed[k] *= this.colour[t * 3 + k];
      const onto = n[0] * sun.d[0] + n[1] * sun.d[1] + n[2] * sun.d[2];
      if (onto > 0 && tree.cast(...p, ...sun.d, true) < 0) {
        for (let k = 0; k < 3; k++) light.bounce[k] += passed[k] * onto;
        const luma = onto * passed.reduce((sum, c, k) => sum + c * LUMA[k], 0);
        sun.waves.forEach((wave, k) => { light.round[k] += luma * wave; });
      }
      d = Car.cosineRound(n, random(), random());
    }
    return 0;
  }
  // a patch's light: its share of the sky's and the ground's, the sun's bounce as r, g, b, and the waves of the bounce as
  // the sun goes round the car (cosine and sine from straight ahead over the right, once and twice round)
  lightOf(patch) {
    const light = { sky: 0, bounce: [0, 0, 0], round: [0, 0, 0, 0] };
    for (let r = 0; r < RAYS; r++) {
      // (another point after each round of the suns, so that every point meets them all)
      const { p, n } = patch.points[(r + Math.floor(r / SUNS.length)) % patch.points.length];
      const d = Car.cosineRound(n, (r + this.random()) / RAYS, this.random());
      light.sky += this.follow(p.map((v, k) => v + n[k] * OFF_SURFACE), d, SUNS[(r * SUN_STEP) % SUNS.length], light);
    }
    const luma = light.bounce.reduce((sum, c, k) => sum + c * LUMA[k], 0) || 1;
    return {
      sky: Math.min(1, light.sky / RAYS), bounce: light.bounce.map(v => v / RAYS), round: light.round.map(v => 2 * v / luma),
    };
  }

  // ---------- patches ----------
  // points every SAMPLE or closer over triangle t: visit(p, n, area)
  samplePoints(t, visit) {
    const corner = (of, c) => [0, 1, 2].map(k => of[t * 9 + c * 3 + k]);
    const [a, b, c] = [0, 1, 2].map(q => corner(this.at, q)), [na, nb, nc] = [0, 1, 2].map(q => corner(this.facing, q));
    const edge = (from, to) => to.map((v, k) => v - from[k]), e1 = edge(a, b), e2 = edge(a, c);
    const across = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]];
    const steps = Math.min(60, Math.max(1, Math.ceil(Math.max(length(e1), length(e2), length(edge(b, c))) / SAMPLE)));
    const area = Math.hypot(...across) / (steps * (steps + 1));
    for (let i = 0; i < steps; i++) {
      for (let j = 0; j < steps - i; j++) {
        const u = (i + 1 / 3) / steps, v = (j + 1 / 3) / steps, mix = (x, y, z, k) => (1 - u - v) * x[k] + u * y[k] + v * z[k];
        const n = [0, 1, 2].map(k => mix(na, nb, nc, k)), l = length(n);
        visit([0, 1, 2].map(k => mix(a, b, c, k)), n.map(w => w / l), area);
      }
    }
  }
  patches() {
    const found = new Map();
    for (let t = 0; t < this.isPaint.length; t++) {
      this.samplePoints(t, (p, n, area) => {
        if (p[2] < 0) {
          p[2] = -p[2];
          n[2] = -n[2];
        }
        if (p.some((v, k) => v < BOX.min[k] || v > BOX.max[k])) return;
        const steep = n.map(Math.abs), axis = steep.indexOf(Math.max(...steep));
        const key = [...p.map(v => Math.floor(v / PATCH)), axis, n[axis] < 0].join();
        if (!found.has(key)) found.set(key, { points: [], count: 0, area: 0, p: [0, 0, 0], n: [0, 0, 0] });
        this.addPoint(found.get(key), p, n, area);
      });
    }
    return [...found.values()].filter(patch => patch.area > LEAST_AREA);
  }
  addPoint(patch, p, n, area) {
    patch.area += area;
    patch.count++;
    for (let k = 0; k < 3; k++) {
      patch.p[k] += p[k] * area;
      patch.n[k] += n[k] * area;
    }
    // (every point has the same chance to be among those kept)
    const slot = patch.points.length < POINTS ? patch.points.length : Math.floor(this.random() * patch.count);
    if (slot < POINTS) patch.points[slot] = { p, n };
  }

  trace() {
    return this.patches().map(patch => {
      const l = length(patch.n);
      return { p: patch.p.map(v => v / patch.area), n: patch.n.map(v => v / l), ...this.lightOf(patch) };
    });
  }
}

// ---------- the file ----------
function pack(places, brightest) {
  const bytes = Buffer.alloc(places.length * BYTES), byte = v => Math.max(0, Math.min(255, Math.round(v * 255)));
  const signed = v => Math.round(Math.max(-1, Math.min(1, v)) * 127);
  places.forEach(({ p, n, bounce, sky, round }, i) => {
    const o = i * BYTES;
    for (let k = 0; k < 3; k++) {
      bytes[o + k] = byte((p[k] - BOX.min[k]) / (BOX.max[k] - BOX.min[k]));
      bytes.writeInt8(signed(n[k]), o + 3 + k);
      bytes[o + 6 + k] = byte(Math.sqrt(Math.min(1, bounce[k] / brightest)));
    }
    bytes[o + 9] = byte(sky);
    round.forEach((wave, k) => bytes.writeInt8(signed(wave / STEEPEST), o + 10 + k));
  });
  return bytes.toString('base64');
}
function write(traced) {
  // (one place in five hundred may be cut off: they are slivers of paint right beside sunlit paint)
  const all = Object.values(traced).flatMap(places => places.flatMap(place => place.bounce)).sort((a, b) => a - b);
  const brightest = Math.ceil(all[Math.floor(all.length * 0.998)] * 50) / 50;
  const cars = Object.fromEntries(Object.entries(traced).map(([car, places]) => [car, pack(places, brightest)]));
  const head = '// Written by tools/cockpitlight/trace.js: the light inside the cars\' cockpits, for js/r3-cockpitlight.js.\n';
  const assets = "(typeof window !== 'undefined' ? window : globalThis).F1.Assets";
  fs.writeFileSync(OUT, `${head}${assets}.cockpitLight = ${JSON.stringify({ box: BOX, brightest, cars }, null, 1)};\n`);
}
function traceInWorker(teamId, texels) {
  return new Promise((done, failed) => {
    const worker = new Worker(__filename, { workerData: { teamId, texels } });
    worker.on('message', done);
    worker.on('error', failed);
  });
}
async function main() {
  const atOnce = Number(process.argv[2]) || Math.max(1, os.cpus().length - 2);
  const start = Date.now(), waiting = Cars.models(), texels = Cars.readTexels(), traced = {};
  async function next() {
    if (!waiting.length) return;
    const [teamId, car] = waiting.shift();
    traced[car] = null; // (keeps the cars' order)
    traced[car] = await traceInWorker(teamId, texels);
    console.log(car, traced[car].length, 'places,', Math.round((Date.now() - start) / 1000), 's');
    await next();
  }
  await Promise.all(Array.from({ length: atOnce }, next));
  write(traced);
}

// (the game's scripts leave timers behind, which would keep the finished process alive)
if (isMainThread) main().then(() => process.exit());
else parentPort.postMessage(new Car(workerData.teamId, workerData.texels).trace());
