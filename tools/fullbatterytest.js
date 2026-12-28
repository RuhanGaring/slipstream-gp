// The battery of a time trial (js/car.js c.fullBattery) stays full and gives its power on the whole lap, after a
// flashback too; without it, as in a race, qualifying and practice, the battery is used up as before.
//   node tools/fullbatterytest.js [circuit]      (half a minute)
'use strict';
process.env.GEN2 = '1';
const say = console.log;
console.log = () => {};
const F1 = require('./load')([
  'util.js', 'tracks.js', 'car.js', 'damage.js', 'softbody.js', 'setup.js',
  'raceline.js', 'lines.js', 'limits.js', 'data.js', 'ai.js', 'race.js', 'flashback.js',
]);
const { Race, Flashback } = F1, DT = 1 / 240;
const TRIAL = {
  track: process.argv[2] || F1.Tracks.list()[0].id,
  mode: 'tt', seed: 5, team: 2, driver: 0, difficulty: 2, noGhost: true,
  assists: { damage: 'full', abs: true, tc: 1, autoGear: true, steerAssist: 0 },
};
const FLAT_OUT = { from: 120, to: 280 }; // km/h: the power unit may give all it has here
const MOST_S = 200;

// one lap with the AI at the wheel: { t, low: the least charge, idle: steps flat out without the electric power }
function lap(cfg) {
  const race = Race.create({ ...TRIAL, ...cfg }), c = race.player, seen = { low: 1, idle: 0 };
  race.autoPlayer = true;
  while (!c.lapTimes.length && race.time < MOST_S) {
    Race.step(race, DT);
    const kmh = c.speed * 3.6, flat = c.ctl.throttle > 0.99 && c.shiftT <= 0;
    seen.low = Math.min(seen.low, c.soc);
    if (flat && kmh > FLAT_OUT.from && kmh < FLAT_OUT.to && !c.deploy) seen.idle++;
  }
  return { ...seen, t: c.lapTimes.length ? c.lapTimes[0].t : Infinity };
}

function afterFlashback() {
  const race = Race.create({ ...TRIAL, flying: true, fullBattery: true });
  race.autoPlayer = true;
  const ring = new Flashback.Ring(race, { step: 0.25, span: 30, leave: 'firstPass' });
  const drive = seconds => {
    for (let t = 0; t < seconds; t += DT) {
      Race.step(race, DT);
      ring.capture();
    }
  };
  drive(12);
  Race.trialBack(race, () => ring.rollback(race.time - 5));
  drive(5);
  return race.player.fullBattery === true && race.player.soc === 1;
}

const full = lap({ flying: true, fullBattery: true }), used = lap({ flying: true });
const standing = lap({ fullBattery: true }), arcade = lap({ flying: true, fullBattery: true, ttArcade: true });
const checks = [
  ['stays full, flying start', full.low === 1],
  ['stays full, standing start', standing.low === 1],
  ['stays full, arcade', arcade.low === 1],
  ['gives its power whenever the car is flat out', !full.idle && !standing.idle && !arcade.idle],
  ['stays full after a flashback', afterFlashback()],
  ['is used up without it', used.low < 0.9],
  [`is worth time: ${full.t.toFixed(3)} against ${used.t.toFixed(3)}`, full.t < used.t],
];
for (const [name, good] of checks) say(good ? 'ok ' : 'BAD', name);
const good = checks.every(check => check[1]);
say(good ? 'ALL OK' : 'NOT OK');
process.exit(good ? 0 : 1);
