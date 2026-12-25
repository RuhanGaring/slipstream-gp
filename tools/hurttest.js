#!/usr/bin/env node
// Does an AI car with a broken front wing lose what such a wing costs, and no more? node tools/hurttest.js [DIR]
// One car alone on each circuit, one side of its front wing damaged all the way round. A car with a scratch once braked to
// walking speed in fast bends and lost 25 s a lap. Fails on too much time lost, on a lap no slower, and on a wall hit.
'use strict';
const path = require('path');
process.env.GEN2 = '1'; // the generated circuits
const root = process.argv[2] ? path.resolve(process.argv[2]) : path.join(__dirname, '..');
const F1 = require(path.join(root, 'tools/load'))([
  'util.js', 'tracks.js', 'car.js', 'setup.js', 'damage.js', 'softbody.js', 'raceline.js', 'lines.js', 'limits.js', 'data.js',
  'ai.js', 'stewards.js', 'race.js',
]);
const DT = 1 / 240;
const CIRCUITS = ['gen2-city-715-0-13-a2c1f0h0t0', 'gen2-boulevard-863-0-11-c2l0s1w1'];
const WINGS = [
  // [share of one side gone, most time it may cost over a lap in per cent]
  [0.06, 3],
  [0.4, 25],
];
const LAPS = 2; // the second is timed, the first starts from the grid
const LONGEST = 400; // s: a car that has not done them by then is stuck
const HARD = 2; // power of a wall hit worth the name

let failed = 0;
function check(what, ok, more) {
  if (!ok) failed++;
  console.log((ok ? 'ok   ' : 'FAIL ') + what.padEnd(48) + more);
}

// the wing stays as it is all race long, as js/damage.js works it out for one side
function breakWing(car, share) {
  car.wingDmg = share;
  car.dm.kDownF = 1 - 0.38 * share / 2;
  car.dm.paceK = Math.sqrt(car.dm.kDownF);
  car.dm.needsPit = false;
}

function drive(track, share) {
  const race = F1.Race.create({
    track, mode: 'sim', laps: LAPS + 2, difficulty: 4, team: 2, driver: 0, grid: 1, field: 1, seed: 5,
    spectate: true, assists: { damage: 'full' },
  });
  race.autoPlayer = true;
  race.thinkOff = true;
  race.needPit = false;
  const car = race.player;
  let walls = 0;
  for (let t = 0; t < LONGEST && car.lapTimes.length < LAPS && !car.retired; t += DT) {
    breakWing(car, share);
    F1.Race.step(race, DT);
    walls += race.fx.filter(f => f.type === 'wall' && f.power > HARD).length;
    race.fx.length = race.events.length = 0;
  }
  const lap = car.lapTimes[LAPS - 1];
  return { lap: lap ? lap.t : Infinity, walls };
}

for (const track of CIRCUITS) {
  const whole = drive(track, 0);
  for (const [share, most] of WINGS) {
    const hurt = drive(track, share), cost = (hurt.lap / whole.lap - 1) * 100;
    const name = `${track.split('-').slice(1, 3).join(' ')}, ${share * 100} % of a side gone`;
    check(name + ': time lost', cost > 0 && cost < most, `${whole.lap.toFixed(2)} s whole, ${hurt.lap.toFixed(2)} s, ${cost.toFixed(1)} %`);
    check(name + ': no wall', hurt.walls === 0, `${hurt.walls} hits`);
  }
}
console.log(failed ? failed + ' wrong' : 'all ok');
process.exit(failed ? 1 : 0);
