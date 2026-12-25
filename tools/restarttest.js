#!/usr/bin/env node
// A time trial started again is the same as one just loaded: whatever the last try did, the first lap after a restart
// is, with the same hands at the wheel, the lap of a fresh start, to the last bit. The restart makes a new race on the
// circuit that stands (js/game.js restartHere), so what is proven here is that no try leaves anything behind on it.
// Not in it: what is drawn and heard.
// Standing and flying starts in turn, a circuit each; --flying or --standing for one kind.
//   node tools/restarttest.js [--flying] [circuit ...]        about half a minute a circuit
'use strict';
const { summer } = require('./racehash.js');
const { spawnSync } = require('child_process');

const DT = 1 / 240, STEPS_S = 240, MAX_LAP_S = 240;
const CIRCUITS = ['monza', 'monaco'];

// (the browser's storage: the ghost of the best lap lives there)
const kept = {};
globalThis.localStorage = {
  getItem: k => (k in kept ? kept[k] : null),
  setItem: (k, v) => { kept[k] = String(v); },
};

const say = console.log;
console.log = () => {};
const F1 = require('./load')([
  'util.js', 'tracks.js', 'car.js', 'damage.js', 'softbody.js', 'setup.js',
  'raceline.js', 'lines.js', 'limits.js', 'data.js', 'ai.js', 'race.js',
]);
console.log = say;

const TRIAL = {
  mode: 'tt', seed: 5, team: 2, driver: 0, difficulty: 2,
  assists: { damage: 'full', abs: true, tc: 1, autoGear: true, steerAssist: 0 },
};
let flying = false;
const start = id => F1.Race.create({ ...TRIAL, track: id, flying });

// The race goes on until `done` says so, driven by the AI (hands null) or by hands(ctl, k), which sets the controls for step k.
function drive(race, done, hands) {
  race.autoPlayer = !hands;
  for (let k = 0; k < MAX_LAP_S * STEPS_S && !done(race.player, k); k++) {
    if (hands) hands(race.player.ctl, k);
    F1.Race.step(race, DT);
    race.fx.length = 0;
  }
  return race;
}
const lapsDone = n => c => c.lapTimes.length >= n;
const after = s => (c, k) => k >= s * STEPS_S;
const hold = (steer, throttle, brake) => ctl => Object.assign(ctl, { steer, throttle, brake });

// A player's hands, not very good ones: the same in every run.
const HANDS_S = 40, ASTRAY_S = 25;
function hands(ctl, k) {
  const t = k * DT, beat = t % 9;
  ctl.steer = Math.sin(t * 0.9) * 0.02 + (t > ASTRAY_S ? 0.3 : 0);
  ctl.throttle = beat < 7 ? 1 : 0;
  ctl.brake = beat > 7.4 ? 0.8 : 0;
}

// Left out of the sums: the ghost (looked at by itself below). And of the AI's lap two things only an AI driver has: its
// way beside the line, whose lists keep old numbers past the end that is read (js/ai-own.js), and how much of the room to
// brake it needs, worked out from a table shared by all cars nearly the same (js/ai-pedals.js stopTable), so that whoever
// asked first decides its fifth decimal. What they make the car do is in the sums.
const GHOST = ['ghost'], AI_OWN = ['ghost', 'own', 'stopR'];

// The first lap of a new start with the AI at the wheel, and the first seconds of one with those hands: a sum of every
// field of the race and the car, once a second.
function firstLaps(id) {
  const sums = [];
  const run = (leave, done, who) => {
    const race = start(id), sum = summer(leave);
    const watch = (c, k) => {
      if (k % STEPS_S === 0) sums.push(sum(race));
      return done(c, k);
    };
    return drive(race, watch, who);
  };
  const alone = run(AI_OWN, lapsDone(1));
  run(GHOST, after(HANDS_S), hands);
  return { sums, lap: alone.player.lastLap };
}

// What the last try did, before the restart.
const LOOSE = [F1.SURF.GRASS, F1.SURF.GRAVEL];
const offRoad = c => c.wheels.every(w => LOOSE.includes(w.surf));
// into the wall beside the road at 290 km/h: a wheel and half the front wing are gone
function crash(race) {
  const c = race.player, v = 80;
  c.h -= 0.9;
  c.vx = Math.cos(c.h) * v;
  c.vy = Math.sin(c.h) * v;
  return drive(race, after(8), hold(0, 0, 0));
}
const TRIES = {
  'in the middle of a lap': id => drive(start(id), after(40)),
  'after a crash': id => crash(drive(start(id), after(25))),
  'off the road': id => drive(drive(start(id), after(20)), (c, k) => offRoad(c) || after(10)(c, k), hold(0.25, 0.6, 0)),
  'during the start': id => drive(start(id), after(0.2)),
  'twice at once': id => {
    drive(start(id), after(5));
    return start(id);
  },
  'after two laps': id => drive(start(id), lapsDone(2)),
};

// where two runs part, and in which fields ('' when they do not)
function parting(a, b) {
  const at = a.findIndex((s, i) => JSON.stringify(s) !== JSON.stringify(b[i]));
  if (at < 0) return '';
  const other = b[at] || {};
  return 'parts after ' + at + ' s: ' + Object.keys(a[at]).filter(k => a[at][k] !== other[k]).join(' ');
}

function test(id) {
  const own = spawnSync(process.execPath, [__filename, '--fresh', id, flying ? '--flying' : '--standing'], { maxBuffer: 1 << 28 });
  const fresh = JSON.parse(own.stdout);
  let bad = 0;
  const check = (name, ok, extra) => {
    say((ok ? 'ok   ' : 'FAIL ') + id + (flying ? ' flying, ' : ' standing, ') + name + (extra ? '  ' + extra : ''));
    if (!ok) bad++;
  };
  check('a fresh lap', fresh.lap > 0, fresh.lap + ' s');
  for (const [name, attempt] of Object.entries(TRIES)) {
    const was = attempt(id), c = was.player, lap = firstLaps(id), part = parting(lap.sums, fresh.sums);
    const lost = Object.keys(c.dm.off).join(' ');
    check(name, !part && lap.lap === fresh.lap, part || (lost && 'lost: ' + lost));
    if (name === 'after a crash') check('and it was a heavy one', c.wingDmg > 0 && lost, 'front wing damage ' + c.wingDmg);
    if (!was.ghost) continue;
    const best = Math.min(was.ghost.t, ...c.lapTimes.filter(l => l.valid).map(l => l.t));
    check('its best lap is the ghost', start(id).ghost.t === best, best + ' s');
  }
  return bad;
}

const args = process.argv.slice(2), kind = args.find(a => a === '--flying' || a === '--standing');
const named = args.filter(a => !a.startsWith('--'));
if (args[0] === '--fresh') {
  flying = kind === '--flying';
  process.stdout.write(JSON.stringify(firstLaps(named[0])));
} else {
  const ids = named.length ? named : CIRCUITS;
  let bad = 0;
  ids.forEach((id, i) => {
    flying = kind ? kind === '--flying' : i % 2 === 1;
    bad += test(id);
  });
  say(bad ? bad + ' failed' : 'all passed');
  process.exit(bad ? 1 : 0);
}
