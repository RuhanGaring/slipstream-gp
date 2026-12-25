#!/usr/bin/env node
// The flashback in a time trial (js/race.js trialBack, called by js/rewind.js driveFrom): it costs the lap, and only that one.
//   node tools/trialrewindtest.js [circuit]        about half a minute; tools/rewindtest.js runs it as well
'use strict';
const kept = {}; // (the browser's storage: the ghost of the best lap lives there)
globalThis.localStorage = {
  getItem: k => (k in kept ? kept[k] : null),
  setItem: (k, v) => { kept[k] = String(v); },
};
const F1 = require('./load')([
  'util.js', 'tracks.js', 'car.js', 'damage.js', 'softbody.js', 'setup.js',
  'raceline.js', 'lines.js', 'limits.js', 'data.js', 'ai.js', 'race.js', 'flashback.js',
]);
const { Race } = F1, DT = 1 / 240, id = process.argv[2] || 'monza';

let fails = 0;
function check(name, ok, extra = '') {
  console.log((ok ? 'ok   ' : 'FAIL ') + name + (extra && '  ' + extra));
  if (!ok) fails++;
}

const race = Race.create({
  track: id, mode: 'tt', seed: 5, team: 2, driver: 0, difficulty: 2, flying: true,
  assists: { damage: 'full', abs: true, tc: 1, autoGear: true, steerAssist: 0 },
});
const me = race.player, begun = race.time;
const ring = new F1.Flashback.Ring(race, { step: 0.25, span: 30, leave: 'firstPass' }); // (as js/rewind.js setup)
const back = seconds => Race.trialBack(race, () => ring.rollback(race.time - seconds));
race.autoPlayer = true;

// goes on until `done` says so; each(k) before every step
function drive(done, each) {
  for (let k = 0; k < 300 / DT && !done(k); k++) {
    if (each) each(k);
    Race.step(race, DT);
    race.fx.length = 0;
    ring.capture();
  }
}
const seconds = s => k => k >= s / DT;
const laps = n => () => me.lapTimes.length >= n;
const lastLap = () => me.lapTimes[me.lapTimes.length - 1];
const pose = () => [me.x, me.y, me.h, me.vx, me.vy, me.soc, me.wheels[0].tS].join(' ');
const ghostKey = () => Object.values(kept).join() + race.ghost.t + '/' + race.ghost.pts.length;
const records = () => JSON.stringify([me.bestLap, me.bestSecs, race.bestSec, race.fastest.t]);
// (a point every twentieth of a second since the line, no piece twice)
const recorded = () => race.ghostRec.pts.length / 3 === Math.floor((race.time - race.ghostRec.t0) * 20 + 1e-6) + 1;

// before the line
drive(seconds(0.3));
check('not back to before the start', ring.oldest() >= begun, (ring.oldest() - begun).toFixed(3) + ' s after it');

// a clean lap, then a few seconds of the next one, and back over the line
drive(laps(1));
const stored = ghostKey(), best = records();
check('a clean lap is stored', me.bestLap === race.ghost.t, me.bestLap + ' s');
drive(seconds(3));
back(1);
back(5);
check('back over the line: the stored lap stays', records() === best && ghostKey() === stored);
check('back over the line: the lap before is void', me.lap === 1 && !me.lapValid);
check('back over the line: its recording goes on', recorded());
drive(laps(2));
check('that lap does not count', !lastLap().valid && records() === best && ghostKey() === stored, lastLap().t + ' s');
check('the lap begun at the line counts again', me.lapValid);

// twice in one lap, and clean from then on
drive(seconds(20));
const where = [], from = race.time;
const seen = () => {
  const g = Race.ghostNow(race, race.time);
  return g && [g.x, g.y].join();
};
drive(seconds(6), () => { where.push([race.time, seen(), pose()]); });
back(5);
const then = where.find(w => Math.abs(w[0] - race.time) < DT / 2);
check('the ghost is where it was then', !!then && then[1] !== null && then[1] === seen());
check('the car is where it was then', !!then && then[2] === pose(), (race.time - from).toFixed(2) + ' s on');
check('the recording has no piece twice', recorded());
drive(seconds(4));
back(10);
check('a second flashback does not make it valid', !me.lapValid);
drive(laps(3));
const untouched = records() === best && ghostKey() === stored;
check('nor does a clean rest of the lap', !lastLap().valid && untouched, lastLap().t + ' s');
drive(laps(4));
const isBest = me.bestLap === lastLap().t && race.ghost.t === me.bestLap;
check('the next lap counts, and is stored', lastLap().valid && isBest, me.bestLap + ' s');

// the same hands from the same moment: the same course
const hands = k => {
  const t = k * DT;
  Object.assign(me.ctl, { steer: Math.sin(t) * 0.03, throttle: t % 5 < 4 ? 1 : 0, brake: t % 5 > 4.3 ? 0.6 : 0 });
};
drive(seconds(5));
race.autoPlayer = false;
const now = race.time;
ring.next = now; // (a snapshot of just this moment)
ring.capture();
const course = () => {
  const path = [];
  drive(seconds(8), k => {
    hands(k);
    path.push(pose());
  });
  return path;
};
const first = course();
Race.trialBack(race, () => ring.rollback(now));
const second = course(), part = first.findIndex((p, k) => p !== second[k]);
check('the same hands drive the same course again', part < 0, part < 0 ? first.length + ' steps' : 'parts at step ' + part);

console.log(fails ? fails + ' failed' : 'all passed');
process.exit(fails ? 1 : 0);
