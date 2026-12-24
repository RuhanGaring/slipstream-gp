// Everybody in a room drives the same car in the same world: a player's own physics values (the F7 panel, kept in the
// browser) count in races of their own only (js/car.js applyTuneAll).
//   node tools/fairtest.js
const { F1, TRACK } = require('./nettest'), C = F1.Car, crypto = require('crypto');
let bad = 0; const ck = (ok, why) => { if (!ok) { bad++; console.log('FAIL ' + why); } };
const FEEL = /^px_g_(FFBK|SIN)_/, NET = { me: 0, cars: [[0, 0], [1, 0]], who: { 0: 0, 1: 1 }, names: { 0: 'A', 1: 'B' }, grid: [0, 1], hold: 1 };
const make = net => F1.Race.create({ track: TRACK, mode: 'sim', laps: 3, difficulty: 3, seed: 3, net });
const DEF = Object.assign(Object.fromEntries(C.TUNE.map(t => [t.id, t.def])), { physPower: 1 }), OWN = Object.assign({}, DEF, { physPower: 1.5, px_g_GRAV: 5, px_g_SIN_padTau: 0.15 });
const look = r => [r.player.spec.power, C.getGlobal('GRAV'), C.getGlobal('SIN.padTau')].join(), world = () => [C.getGlobal('GRAV'), C.getGlobal('SIN.padTau')].join();
// every number there is in the cars and the circuit, as one short sum
function sum(race) {
  const h = crypto.createHash('md5'), seen = new Set();
  const walk = (v, d) => {
    if (typeof v === 'number' || typeof v === 'string' || typeof v === 'boolean') { h.update(v + ';'); return; }
    if (!v || typeof v !== 'object' || seen.has(v) || d > 7) return;
    seen.add(v);
    if (ArrayBuffer.isView(v)) { h.update(Buffer.from(v.buffer, v.byteOffset, v.byteLength)); return; }
    for (const k of Object.keys(v)) if (k !== '_baseSpec') { h.update(k); walk(v[k], d + 1); }
  };
  for (const c of race.cars) walk(c, 0); walk(race.track, 0);
  return h.digest('hex');
}

const was = world(), plain = look(make(NET)), room = plain.split(',').slice(0, 2).join() + ',0.15'; F1.Race.forgetTrack(TRACK); const clean = sum(make(NET));

// the values the game comes with are the car's own: with an untouched panel nothing changes
{ C.applyTuneAll(null, DEF, DEF, 'player'); const a = make(NET).player.spec, b = make().player.spec;
  for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) { if ((k === 'steerRateMul' || k === 'steerCapMul') && a[k] == null && b[k] === 1) continue; ck(JSON.stringify(a[k] || 0) === JSON.stringify(b[k] || 0), 'the untouched panel changes the car: ' + k + ' ' + JSON.stringify([a[k], b[k]])); } }

// one's own race has one's own values; a room does not, whenever they are set; the next race of one's own has them again
C.applyTuneAll(null, OWN, DEF, 'player'); const own = look(make());
ck(own.startsWith(String(1.5 * plain.split(',')[0]).slice(0, 5)) && own.split(',')[1] === '5', 'one\'s own race does not take one\'s own values: ' + own);
{ const r = make(NET); ck(look(r) === room, 'a room takes them: ' + look(r));
  C.applyTuneAll(r, OWN, DEF, 'all'); ck(look(r) === room, 'the panel changes them during a room\'s race: ' + look(r));
  C.applyTuneAll(null, OWN, DEF, 'all'); ck(look(r) === room, 'the panel changes them while a room\'s race loads: ' + look(r)); }
C.applyTuneAll(null, OWN, DEF, 'player'); ck(look(make()) === own, 'they are not back in the next race of one\'s own');

// every value there is changed at once: a room's race is built as on a machine where nothing was ever touched
const wild = Object.assign({}, OWN); let n = 0;
for (const t of C.TUNE) if (!FEEL.test(t.id)) { wild[t.id] = t.def === t.max ? t.min : t.max; n++; }
C.applyTuneAll(null, wild, DEF, 'all'); make(); F1.Race.forgetTrack(TRACK);
ck(sum(make(NET)) === clean, 'with ' + n + ' values changed a room\'s race is built differently');

C.applyTuneAll(null, DEF, DEF, 'player'); make(); ck(world() === was, 'the values the game comes with are not back');
console.log(bad ? bad + ' FAILED' : `ok   ${n} own values changed at once: a room's race is the same to the last number; in races of one's own they hold as before`);
process.exitCode = bad ? 1 : 0;
