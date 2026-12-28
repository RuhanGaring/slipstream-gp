#!/usr/bin/env node
// A wreck in a time trial (js/game.js wreckEnd): its end screen, and the ways on from there, a restart, a flashback or
// the menu, never back into the wreck. The game's own loop runs, with a made up page: no picture, no sound, and of the
// menus only which one is open (how they look: the browser).
//   node tools/trialwrecktest.js [circuit]        about ten seconds
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm');

const kept = {}; // (the browser's storage)
globalThis.localStorage = {
  getItem: k => (k in kept ? kept[k] : null),
  setItem: (k, v) => { kept[k] = String(v); },
  removeItem: k => { delete kept[k]; },
};
const REAL = require('./load')([
  'util.js', 'tracks.js', 'car.js', 'damage.js', 'softbody.js', 'setup.js', 'raceline.js', 'lines.js', 'limits.js',
  'data.js', 'ai.js', 'race.js', 'flashback.js', 'replay.js', 'profile.js',
]);
const TRACK = process.argv[2] || 'monza';

let fails = 0;
function check(name, ok, extra = '') {
  console.log((ok ? 'ok   ' : 'FAIL ') + name + (extra && '  ' + extra));
  if (!ok) fails++;
}

// ---------- the page ----------
// Whatever is asked of a part of the game that is not here: it takes every call and answers with itself.
const any = new Proxy(function () {}, {
  get: (t, k) => (k === 'then' ? undefined : k === Symbol.toPrimitive ? () => 0 : k === Symbol.iterator ? function* () {} : any),
  apply: () => any,
  construct: () => any,
  set: () => true,
});
const part = own => new Proxy(own, { get: (t, k) => (k in t ? t[k] : any) });
// the player's hands: the page's key events, and a gamepad
const listeners = {}, pads = [];
const listen = (what, fn) => (listeners[what] = listeners[what] || []).push(fn);

// the menus: which screen is open, and the keys it was given
const menus = { open: null, keys: [] };
const UI = part({
  UI: { get cur() { return menus.open; } },
  go: id => { menus.open = id; },
  hide: () => { menus.open = null; },
  key: code => { menus.keys.push(code); },
});
REAL.RealTracks.load = async id => REAL.RealTracks.loadSync(id);
if (!REAL.Tracks.calendar) REAL.Tracks.calendar = () => [];
const OWN = {
  UI,
  Render: part({ build: tr => part({ tr }) }),
  R3: part({ init() { throw new Error('no graphics card here'); } }),
  Offline: part({ sync: () => new Promise(() => {}) }), // (the game's start waits here for good)
  Wheel: null, SimWorker: null, ThinkPool: null, LearnJob: null, Viewer: null, Perf: null, R3Show: null,
};
const F1 = new Proxy(REAL, { get: (t, k) => (k in t ? t[k] : k in OWN ? OWN[k] : any) });
const page = {
  F1, console: { ...console, warn() {} }, performance, localStorage: globalThis.localStorage,
  document: part({
    hidden: false, addEventListener: listen, removeEventListener() {},
    getElementById: id => (id === 'ttlock' ? null : any), // (no password form is open)
  }),
  navigator: part({ getGamepads: () => pads }),
  location: { search: '', hash: '' },
  matchMedia: () => ({ matches: false, addEventListener() {} }),
  addEventListener: listen, removeEventListener() {},
  setTimeout: fn => setTimeout(fn, 0), clearTimeout, setInterval: () => 0, clearInterval() {},
  requestAnimationFrame: fn => setTimeout(fn, 0),
  Path2D: any, Image: any, devicePixelRatio: 1, innerWidth: 1280, innerHeight: 720,
};
page.window = page;
// (game.js and what it is made of, in the page's order)
vm.createContext(page);
for (const name of ['keymap', 'keyboard', 'touch', 'mousesteer', 'pads', 'controls', 'rewind', 'tyrepanel', 'game']) {
  const file = `js/${name}.js`;
  vm.runInContext(fs.readFileSync(path.join(__dirname, '..', file), 'utf8'), page, { filename: file });
}

// ---------- the game ----------
const { Game, tick, press, release } = page.__game;
const FRAME = 1 / 60; // (s)
const me = () => Game.race.player;
const driven = () => REAL.Profile.get().km * 1000;
const kmh = () => Math.round(me().speed * 3.6) + ' km/h';
const near = (a, b, by) => Math.abs(a - b) <= by;

// frames go by until `done` says so, for `most` seconds; whether it did
function run(most, done = () => false) {
  for (let t = 0; t < most; t += FRAME) {
    if (done()) return true;
    tick();
  }
  return done();
}
const opened = id => () => menus.open === id;
const sinceNow = () => {
  const from = Game.race.time;
  return () => Game.race.time - from;
};

// into the wall beside the road, at 180 km/h unless told otherwise
function crash(speed = 50) {
  const c = me();
  c.h -= 0.9;
  c.vx = Math.cos(c.h) * speed;
  c.vy = Math.sin(c.h) * speed;
}
// a new try, some seconds on its way
function fresh(seconds = 4) {
  const old = Game.race;
  Game.restart();
  if (Game.race === old) throw new Error('the restart did not begin at once');
  run(seconds);
}
function wreck() {
  fresh();
  crash();
  return run(30, opened('ttend'));
}
const whole = c => !c.retired && !c.dm.failed && !c.wingDmg && Object.keys(c.dm.off).length === 0;
const atWreck = () => menus.open === 'ttend' && Game.paused && Game.state === 'race';
const driving = () => menus.open === null && !Game.paused && Game.state === 'race' && !Game.wrecked;

function testScreen() {
  fresh();
  check('no screen for a car that drives', driving() && whole(me()));
  crash(30);
  press('ArrowDown'); // (on the brakes: it stops soon)
  run(30, () => me().retired);
  release('ArrowDown');
  const waited = sinceNow();
  run(5, opened('ttend'));
  check('a wreck opens the end of the session', atWreck());
  check('about 1.5 s after the car stopped', near(waited(), 1.5, 0.1), waited().toFixed(2) + ' s');
  const stood = Game.race.time;
  run(1);
  check('the race stands still behind it', Game.race.time === stood);
}

function testEscape() {
  wreck();
  Game.showPause(); // (Esc on that screen, js/ui.js S.ttend)
  check('Esc goes to the pause menu', menus.open === 'pause' && Game.paused);
  Game.resume(); // (Esc there)
  check('and from there back, not into the wreck', atWreck());
  Game.backToPause(); // (after a replay)
  Game.resume();
  check('after a replay as well', atWreck());
}

function testFlashback() {
  wreck();
  check('there is a flashback to offer', Game.canUnwreck());
  Game.unwreck();
  check('it leaves the menu and rewinds', menus.open === null && Game.state === 'rewind' && !Game.paused);
  run(1);
  press('Escape');
  check('called off, the screen is there again', atWreck());

  Game.unwreck();
  run(0.05);
  press('Enter');
  check('taken at once, the wreck is a wreck still', me().dm.failed);
  check('and the screen comes again', run(6, opened('ttend')) && atWreck());

  Game.unwreck();
  run(4);
  press('Enter');
  check('from before the crash the car is whole', driving() && whole(me()) && !Game.race.qDone);
  check('and the lap is void', !me().lapValid);
  const on = sinceNow();
  press('ArrowUp');
  run(3); // (some of it in slow motion)
  check('it drives on, with no screen', driving() && on() > 1.5 && me().speed > 20, kmh());
  release('ArrowUp');
}

function testRestart() {
  wreck();
  const before = driven(), dist = me().dist, old = Game.race;
  Game.restart();
  check('the restart begins anew', Game.race !== old && driving() && whole(me()));
  check('what was driven counts', dist > 100 && near(driven() - before, dist, 0.01), Math.round(dist) + ' m');
  run(3);
  check('and nothing of the wreck is left', driving() && whole(me()));

  const between = driven(), dist2 = me().dist;
  Game.restart();
  check('a restart without a wreck counts too', dist2 > 0 && near(driven() - between, dist2, 0.01), Math.round(dist2) + ' m');
}

// a car that rolls on with nothing to drive it, and one its driver keeps going
function testRolling() {
  fresh();
  press('ArrowUp');
  me().dm.engH = 0;
  let waited = sinceNow();
  run(8, opened('ttend'));
  check('an engine gone at speed: the screen while it rolls', atWreck() && me().speed > 1, kmh());
  check('about 3 s after it failed', near(waited(), 3, 0.1), waited().toFixed(2) + ' s');

  fresh();
  me().dm.failed = 'WHEEL';
  run(5);
  check('a wheel gone and still driven: no screen', driving());
  release('ArrowUp');
  waited = sinceNow();
  run(8, opened('ttend'));
  check('about 3 s after its driver lets go', atWreck() && near(waited(), 3, 0.3), waited().toFixed(2) + ' s');
}

// what is still held to steer when the screen opens does not move off the restart
function testHeld() {
  const key = (what, code, repeat = false) => listeners[what].forEach(fn => fn({ code, repeat, preventDefault() {} }));
  const pad = { index: 0, mapping: 'standard', axes: [0, 0, 0, 0], buttons: Array.from({ length: 17 }, () => ({ value: 0 })) };
  fresh();
  key('keydown', 'ArrowLeft');
  me().dm.engH = 0;
  run(8, opened('ttend'));
  menus.keys.length = 0;
  key('keydown', 'ArrowLeft', true);
  check('an arrow key still held says nothing to it', atWreck() && !menus.keys.length);
  key('keyup', 'ArrowLeft');
  key('keydown', 'ArrowLeft');
  check('pressed again it does', menus.keys.join() === 'ArrowLeft');
  key('keyup', 'ArrowLeft');

  pads.push(pad);
  fresh();
  pad.axes[0] = -1;
  me().dm.engH = 0;
  run(8, opened('ttend'));
  menus.keys.length = 0;
  run(1);
  check('nor a stick still held', atWreck() && !menus.keys.length);
  pad.axes[0] = 0;
  run(0.1);
  pad.axes[0] = -1;
  run(0.1);
  check('moved again it does', menus.keys.join() === 'ArrowLeft');
  pads.length = 0;
}

// qualifying and practice are time trials too, with an ending of their own
function testQualifying() {
  fresh();
  Game.race.quali = 0;
  crash();
  run(30, () => me().retired);
  run(3.8);
  check('qualifying: no such screen', menus.open === null && !Game.wrecked && !Game.race.qDone);
  try { run(0.5); } catch (e) { /* (its ending needs the weekend, which is not here) */ }
  check('and its own ending after 4 s', Game.race.qDone && !Game.wrecked);
}

function testMenu() {
  wreck();
  const before = driven(), dist = me().dist;
  Game.quitToMenu();
  check('the way to the menu counts it once', near(driven() - before, dist, 0.01));
}

const TESTS = [testScreen, testEscape, testFlashback, testRestart, testRolling, testHeld, testQualifying, testMenu];
Object.assign(Game.flow, { kind: 'tt', mode: 'sim', track: TRACK, team: 2, driver: 0 });
Game.raceDefaults.damage = 'full';
Game.startFromFlow();
const LOAD_MAX_S = 60, begun = performance.now();
const loaded = setInterval(() => {
  if (performance.now() - begun > LOAD_MAX_S * 1000) throw new Error('the circuit did not load');
  if (Game.state !== 'race') return;
  clearInterval(loaded);
  for (const test of TESTS) test();
  console.log(fails ? fails + ' failed' : 'all passed');
  process.exit(fails ? 1 : 0);
}, 50);
