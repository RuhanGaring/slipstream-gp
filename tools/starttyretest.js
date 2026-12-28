// The starting tyre (js/tyrepanel.js): the race stands on the grid until one is picked, the car goes off on it with a
// plan to match, and nothing of it reaches the other cars.
//   node tools/starttyretest.js [circuit]      (half a minute)
'use strict';
const say = console.log;
console.log = () => {};
const F1 = require('./load')([
  'util.js', 'tracks.js', 'car.js', 'damage.js', 'softbody.js', 'setup.js',
  'raceline.js', 'lines.js', 'limits.js', 'data.js', 'ai.js', 'race.js',
]);
const { Race, Car } = F1, DT = 1 / 240;
let failed = 0;
function check(name, good, more = '') {
  if (!good) failed++;
  say(good ? 'ok ' : 'BAD', name, more);
}

// ---------- a page with just what the panel asks of it ----------
const sent = [], shown = [];
F1.HUD = { pit: panel => shown.push(panel && { ...panel }), message() {} };
F1.Audio = { ui: { select() {} }, chime() {} };
require('../js/tyrepanel.js');
const Game = { hudOn: true, pitMenu: false, race: null, usingPad: false, mobile: () => false, keyName: () => 'P' };
const panel = new F1.TyrePanel(Game, (...command) => sent.push(command));
const last = () => shown[shown.length - 1];

const RACE = {
  track: process.argv[2] || F1.Tracks.list()[0].id,
  mode: 'sim', seed: 5, team: 2, driver: 0, laps: 6, field: 6, grid: 3, difficulty: 2, compound: 'auto',
  assists: { damage: 'full', abs: true, tc: 1, autoGear: true, steerAssist: 0 },
};
function onGrid(more) {
  Game.race = Race.create({ ...RACE, ...more });
  Game.pitMenu = false;
  panel.askStart();
  return Game.race;
}
function drive(race, seconds) {
  race.autoPlayer = true;
  for (let t = 0; t < seconds; t += DT) Race.step(race, DT);
}
const others = race => race.cars.filter(c => c !== race.player).map(c => c.compound.id).join('');

// ---------- on the grid ----------
let race = onGrid();
const engineer = race.player.compound.id, field = others(race);
check('the race waits', panel.waits() && Game.pitMenu);
check('the engineer’s tyre is selected', last().sel === engineer, engineer);
check('all five can be had', last().tyres.join('') === 'SMHIW');
Game.pitMenu = false; // (as js/game.js holdRace does for the pause menu)
check('it is back after a pause', panel.waits() && Game.pitMenu);
panel.pitKey();
check('the pit key does not close it', Game.pitMenu);
panel.key('KeyW');
check('nor does the throttle', panel.waits());
Game.hudOn = false;
check('no waiting for what nobody sees', !panel.waits());
Game.hudOn = true;

for (const [n, id] of ['S', 'M', 'H', 'I', 'W'].entries()) {
  race = onGrid();
  panel.waits();
  panel.key(`Digit${n + 1}`);
  const { player } = race;
  check(`${id} is on`, player.compound.id === id && player.tyreHist.join('') === id);
  check('  the race goes on', !panel.waits() && !Game.pitMenu);
  check('  the race’s thread is told', JSON.stringify(sent.pop().filter(x => typeof x === 'string')) === JSON.stringify(['startOn', id]));
  drive(race, 12);
  const { seq, stops } = player.plan;
  check('  the plan begins with it', race.green && seq[0] === id && stops.every(Number.isInteger), F1.TyrePanel.planText(player.plan));
  check('  the others keep theirs', others(race) === field);
}

race = onGrid();
panel.waits();
panel.key('ArrowRight');
panel.key('Enter');
const next = Car.COMPOUNDS[Object.keys(Car.COMPOUNDS)[Object.keys(Car.COMPOUNDS).indexOf(engineer) + 1]].id;
check('arrows and Enter', race.player.compound.id === next, next);

// ---------- the pit stop, with the same panel ----------
drive(race, 12);
panel.pitKey();
check('the pit panel', Game.pitMenu && last().title === 'Pit stop');
panel.key('Digit3');
const { brain, pitPlan, compound } = race.player;
check('a stop is called', brain.pit.phase === 'approach' && pitPlan.compound === 'H' && compound.id === next);
panel.pitKey();
check('and called off', race.player.brain.pit === null && !Game.pitMenu);

// ---------- chosen in race setup ----------
for (const id of ['S', 'I', 'W']) {
  race = Race.create({ ...RACE, compound: id });
  check(`${id} from race setup`, race.player.compound.id === id);
}
race = Race.create({ ...RACE, weather: 'rain', rainLv: 0.8 });
check('Auto in the rain is a rain tyre', race.player.compound.wet === 1, race.player.compound.id);

say(failed ? 'NOT OK' : 'ALL OK');
process.exit(failed ? 1 : 0);
