#!/usr/bin/env node
// The flying start of a time trial (js/race.js FLY) on every circuit of the menus and an imported one: the car comes to
// the line at speed and settled, stays on the road with the AI at the wheel and with the pedal flat down to the first
// braking point, the clock starts at the line, and what happens before the line does not count.
// Each circuit in both handlings.
//   node tools/flystarttest.js [circuit ...]        about three minutes for all
'use strict';
process.env.GEN2 = '1';
const { addTiny } = require('./racehash.js');

const say = console.log;
console.log = () => {};
const F1 = require('./load')([
  'util.js', 'tracks.js', 'car.js', 'damage.js', 'softbody.js', 'setup.js',
  'raceline.js', 'lines.js', 'limits.js', 'data.js', 'ai.js', 'race.js', 'acmesh.js', 'accore.js',
]);
const { Race, AI } = F1, DT = 1 / 240;

const TRIAL = {
  mode: 'tt', seed: 5, team: 2, driver: 0, difficulty: 2, flying: true, noGhost: true,
  assists: { damage: 'full', abs: true, tc: 1, autoGear: true, steerAssist: 0 },
};

const WATCH_S = 5; // how long the car is followed
const SETTLED = { beta: 0.06, tooFast: 1.02, tooSlow: 0.8 }; // rad; of the speed plan at that place
const planned = c => c.brain.prof[c.loc.i];

// The race goes on until `done` says so or the time is up; hands(c), if any, sets the player's controls before each step.
function drive(race, seconds, done, hands) {
  const c = race.player;
  race.autoPlayer = !hands;
  for (let k = 0; k < seconds / DT && !done(c); k++) {
    if (hands) hands(c);
    Race.step(race, DT);
    race.fx.length = 0;
  }
  return c;
}

// The AI's steering with the pedal flat to the floor.
const flatOut = race => c => {
  AI.drive(race, c, DT);
  c.wantsBrake = c.ctl.brake > 0.1;
  Object.assign(c.ctl, { wheelSteer: c.ctl.steerDirect, throttle: 1, brake: 0 });
};

function faults(id, ttArcade) {
  const start = () => Race.create({ ...TRIAL, track: id, ttArcade });
  const bad = [], need = (ok, what) => { if (!ok) bad.push(what); };
  const race = start(), c = race.player, plan = planned(c), v = c.speed, { gear } = c;
  need(Math.abs(c.dist + 50) < 1, 'stands ' + (-c.dist).toFixed(1) + ' m before the line');
  need(v < plan * SETTLED.tooFast && v > plan * SETTLED.tooSlow, 'speed ' + v.toFixed(1) + ', plan ' + plan.toFixed(1));
  need(Math.abs(c.beta) < SETTLED.beta, 'slides: ' + c.beta.toFixed(3) + ' rad');
  need(c.rpm > c.spec.rpmPeak * 0.7 && c.rpm < c.spec.rpmLimit, 'revs ' + c.rpm.toFixed(0) + ' in gear ' + c.gear);
  need(c.soc > 0.2 && c.soc < 0.5 && c.fuel === 10 && !race.events.length, 'battery, fuel or old messages');

  drive(race, WATCH_S, me => me.lap > 0);
  need(c.lap === 1 && race.time - c.lapStart >= 0 && race.time - c.lapStart < DT, 'the clock at the line');
  drive(race, WATCH_S, () => false);
  need(c.lapValid && !c.dm.hits.length && !c.dm.soft.ver, 'off the road or into a wall with the AI driving');

  const flat = start(), me = drive(flat, WATCH_S, q => q.wantsBrake, flatOut(flat));
  need(me.lapValid && !me.dm.soft.ver, 'off the road with the pedal flat, ' + me.dist.toFixed(0) + ' m after the line');

  const astray = start();
  astray.player.lapValid = false; // (as after a trip over the grass, js/race.js limits)
  drive(astray, WATCH_S, q => q.lap > 0);
  need(astray.player.lapValid, 'a void lap before the line stays void');
  return { bad, told: (v * 3.6).toFixed(0) + ' km/h in gear ' + gear + ', pedal flat for ' + (me.dist + 50).toFixed(0) + ' m' };
}

addTiny(F1).then(() => {
  const named = process.argv.slice(2), ids = named.length ? named : [...F1.Tracks.list().map(t => t.id), 'tiny'];
  let failed = 0;
  const cases = ids.flatMap(id => [[id, false], [id, true]]);
  for (const [id, arcade] of cases) {
    const { bad, told } = faults(id, arcade);
    say((bad.length ? 'FAIL ' : 'ok   ') + id + (arcade ? ' arcade  ' : ' sim  ') + told + (bad.length ? '; ' + bad.join('; ') : ''));
    failed += bad.length ? 1 : 0;
  }
  say(failed ? failed + ' of ' + cases.length + ' failed' : 'all ' + cases.length + ' passed');
  process.exit(failed ? 1 : 0);
});
