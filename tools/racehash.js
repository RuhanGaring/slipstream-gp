#!/usr/bin/env node
// Is a race still the same race, to the last bit? For changes that must not change how anything drives. Eight seeded races
// without a picture, each in a process of its own; every number, word and switch of every car, of the race's clock, flags,
// weather and safety car goes into a sum once a race second.
//   node tools/racehash.js                    this folder: a sum for each race and one for all
//   node tools/racehash.js DIR1 DIR2          two folders against each other; where a race parts, when and in which fields
//   node tools/racehash.js --twice            this folder against itself: does it repeat?
//   --only=rain,pits     some of the races    --skip=a,b    leave fields of these names out (one that a change adds)
//   --with='{"safetyCar":"off"}'            races of the last folder get these settings too: does an option change how cars drive?
//   --after='{"team":4,"difficulty":1}'     the last folder drives another race with these settings on the circuit first, in
//                        the same page: does it leave anything behind? (one folder: held against itself in a fresh page)
//   JOBS=2 node ...      how many at once (half the processor's threads otherwise)
// The sums hold for one version of Node only (sines and powers may differ in the last bit): compare folders, not notes.
// Not in it: several players (tools/nettest.js), the race's own thread and what it sends the page (tools/rewindtest.js),
// real keyboards, pads and wheels, and everything drawn. Of js/car.js step these races run 97 %: not the classic physics model.
// Of js/race.js step not the end of a race, the player's own pit stop, a car put back on the road, front wing damage only.
'use strict';
const path = require('path'), os = require('os'), DT = 1 / 240; // s
const BEFORE = 20; // s of another race, with --after
const FULL = { damage: 'full', abs: true, tc: 1, autoGear: true, steerAssist: 1 };
const RACES = {
  // name: [circuit, seconds, settings, what happens on the way]
  // (the drivers' look ahead, js/race.js THINK, costs ten times the race itself: one race has it, a short one)
  think: ['gen2-park-41-0-12-c2e0h1l1r1s1w1', 16, { seed: 5 }, 'think'],
  dry: ['gen2-park-41-0-12-c2e0h1l1r1s1w1', 45, { seed: 5 }],
  rain: ['monza', 45, { seed: 3, weather: 'rain', rainLv: 0.7 }],
  pits: ['lucerne', 235, { seed: 11, laps: 5, safetyCar: 'always', field: 8, grid: 4 }, 'pits'],
  crash: ['monaco', 50, { seed: 7, field: 12, grid: 6 }, 'crash'],
  import: ['tiny', 60, { seed: 9, laps: 8 }],
  arcade: ['gen2-city-789-0-13-a5c0f3h2t1', 40, { seed: 4, mode: 'arcade', difficulty: 2 }],
  trial: ['silverstone', 60, { seed: 2, mode: 'tt', setup: { fw: 30, rw: 20, bB: 60, pFL: 25 }, assists: { damage: false, abs: false, tc: 0, autoGear: false, steerAssist: 0 } }, 'hands'],
};

if (require.main !== module) module.exports = { summer, addTiny }; // (tools/restarttest.js, tools/flystarttest.js)
else if (process.argv[2] === '--race') run(process.argv[3], process.argv[4], (process.argv[5] || '').split(','), JSON.parse(process.argv[6] || '{}'), process.argv[7]).then(r => { process.stdout.write('\n@' + JSON.stringify(r) + '\n', () => process.exit(0)); }, e => { console.error(e); process.exit(1); });
else main();

// a small circuit imported from another game, as `tiny`
async function addTiny(F1) {
  const c = await require('./tinytrack')(globalThis.F1AC), D = c.survey; D.mesh = c.mesh;
  D.edge = [new Float32Array(D.N).fill(5.9), new Float32Array(D.N).fill(5.8)]; // (its white lines, which an import finds in the pictures)
  F1.Tracks.REAL.push({ id: 'tiny', name: 'Tiny Loop', country: 'Italy', flag: 'ITA', style: 'park', look: 'varenna', laps: 50, real: true, imported: true, seed: 7, startAt: 0.5, pit: { side: 1, entry: -300, exit: 200, offset: 20, lane: 11 }, blurb: '' });
  F1.RealData.tiny = D;
}

function driveBefore(R, cfg) {
  const race = R.create(cfg);
  race.autoPlayer = true;
  race.thinkOff = true;
  for (let k = 0; k < BEFORE / DT; k++) {
    R.step(race, DT);
    race.fx.length = race.events.length = 0;
  }
}

async function run(root, name, skip, extra, after) {
  process.env.GEN2 = '1';
  const say = console.log; console.log = () => {};
  const F1 = require(path.resolve(root, 'tools/load.js'))(['util.js', 'tracks.js', 'car.js', 'damage.js', 'softbody.js', 'setup.js', 'raceline.js', 'lines.js', 'limits.js', 'data.js', 'ai.js', 'race.js', 'flashback.js', 'acmesh.js', 'accore.js']);
  const [track, secs, set, what] = RACES[name], R = F1.Race;
  if (track === 'tiny') await addTiny(F1);
  const cfg = Object.assign({ track, mode: 'sim', laps: 5, difficulty: 4, team: 0, driver: 0, grid: 10, field: 20, weather: 'dry', assists: FULL }, set, extra);
  if (after) driveBefore(R, Object.assign({}, cfg, JSON.parse(after)));
  const race = R.create(cfg);
  const me = race.player, out = [], met = { stops: 0, sc: new Set(), hits: new Set(), out: new Set(), wet: 0, lap: 0, back: 0 };
  race.autoPlayer = what !== 'hands'; race.thinkOff = what !== 'think';
  race.physLod = name === 'arcade'; // (the lighter physics of cars far away, as on the slowest phones)
  // (tyres half gone from the start, so that cars come in when the safety car is out)
  if (what === 'pits') race.cars.forEach((c, i) => { if (i % 2) c.wheels.forEach(w => { w.wear = 0.45; }); });
  const ring = new F1.Flashback.Ring(race, { step: 0.25, span: 30 }), sum = summer(skip);
  // (the player's hands: a fixed play of the wheel, the pedals and the paddles, off the road and into things now and then)
  const hands = t => { const c = me.ctl; c.steer = Math.sin(t * 0.9) * 0.4 + Math.sin(t * 2.3) * 0.2; c.throttle = t % 9 < 7 ? 1 : 0; c.brake = t % 9 > 7.4 ? 0.8 : 0; c.steerDirect = null; if (what === 'hands' && t % 1.5 < DT) F1.Car.shift(me, t % 9 < 6 ? 1 : -1); };
  for (let s = 1; s <= secs; s++) {
    for (let k = 0; k < 240; k++) {
      const t = race.time;
      if (what === 'hands' || (what === 'crash' && s > 25 && s <= 32)) hands(t);
      R.step(race, DT);
      race.fx.length = 0; race.events.length = 0;
      if (what === 'crash') ring.capture();
      if (race.sc) met.sc.add(race.sc.state);
    }
    if (what === 'pits' && race.sc && race.sc.at != null && !race.sc.fired && race.cars.filter(c => c.lap >= 1).length === race.cars.length) race.sc.at = 0;
    if (what === 'crash' && s === 25) race.autoPlayer = false;
    for (const c of race.cars) { if (c.contactT > 0 || c.incident) met.hits.add(c.id); if (c.retired) met.out.add(c.id); met.stops = Math.max(met.stops, race.cars.reduce((n, q) => n + q.pitStops, 0)); met.lap = Math.max(met.lap, c.lap); }
    met.wet = Math.max(met.wet, race.wet);
    if (what === 'crash' && s === 32) { const b = ring.rollback(race.time - 8); race.autoPlayer = true; met.back = b ? 8 : 0; }
    out.push(sum(race));
  }
  console.log = say;
  const sc = [...met.sc].filter(x => x !== 'none');
  const told = [met.lap + ' laps', met.stops && met.stops + ' pit stops', sc.length && 'safety car ' + sc.join(', '), met.hits.size && met.hits.size + ' cars in contact or trouble', met.out.size && met.out.size + ' out', met.wet > 0.01 && 'wet ' + met.wet.toFixed(2), met.back && 'flashback of 8 s'].filter(Boolean).join(', ');
  return { out, told, cpu: process.cpuUsage().user / 1e6 };
}

// the sum of each field, over all cars together: { field: sum }
function summer(skip) {
  const fb = new Float64Array(1), ib = new Uint32Array(fb.buffer), no = new Set(skip), LEAVE = new Set(['track', 'cfg', 'player']);
  let h, cars, seen;
  const num = v => { fb[0] = v; h = Math.imul(h ^ ib[0], 16777619); h = Math.imul(h ^ ib[1], 16777619); };
  const word = s => { for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619); h = Math.imul(h ^ 0x1f, 16777619); };
  function walk(v) {
    // (not a number is what a field holds before its first use, js/car.js LATE: as if it were not there)
    if (v === undefined || v !== v || typeof v === 'function') return;
    if (v === null) h = Math.imul(h ^ 7, 16777619);
    else if (typeof v === 'number') num(v);
    else if (typeof v === 'boolean') h = Math.imul(h ^ (v ? 3 : 5), 16777619);
    else if (typeof v === 'string') word(v);
    else if (typeof v !== 'object') return;
    else if (cars.has(v)) word('car' + cars.get(v));
    else if (seen.has(v)) return;
    else {
      seen.add(v);
      if (Array.isArray(v) || ArrayBuffer.isView(v)) { num(v.length); for (let i = 0; i < v.length; i++) walk(v[i]); }
      else if (v instanceof Map) for (const [k, x] of v) { walk(k); walk(x); }
      else if (v instanceof Set) for (const x of v) walk(x);
      else fields(v);
    }
  }
  const real = v => v !== undefined && v === v && typeof v !== 'function';
  function fields(o) { for (const k of Object.keys(o).sort()) if (!no.has(k) && real(o[k])) { word(k); walk(o[k]); } }
  return race => {
    cars = new Map(race.cars.map((c, i) => [c, i])); seen = new Set([race, race.track]);
    const o = {}, of = (name, f) => { h = 2166136261; f(); o[name] = h >>> 0; };
    for (const k of [...new Set(race.cars.flatMap(c => Object.keys(c)))].sort()) if (!no.has(k)) { const any = race.cars.some(c => real(c[k])); if (any) of(k, () => race.cars.forEach((c, i) => { if (real(c[k])) { num(i); walk(c[k]); } })); }
    for (const k of Object.keys(race).sort()) if (!LEAVE.has(k) && k !== 'cars' && !no.has(k) && real(race[k])) of('race.' + k, () => walk(race[k]));
    return o;
  };
}

function main() {
  const crypto = require('crypto'), { spawn } = require('child_process'), args = process.argv.slice(2), opt = n => { const a = args.find(x => x.startsWith('--' + n + '=')); return a ? a.slice(n.length + 3) : ''; };
  const roots = args.filter(a => !a.startsWith('--')).map(d => path.resolve(d)), here = path.join(__dirname, '..');
  if (!roots.length) roots.push(here);
  if (args.includes('--twice') || opt('after') && roots.length === 1) roots.splice(1, 9, roots[0]);
  const only = opt('only').split(',').filter(Boolean), names = Object.keys(RACES).filter(n => !only.length || only.includes(n)), t0 = Date.now();
  if (!names.length) { console.error('no race of that name; there are: ' + Object.keys(RACES).join(' ')); process.exit(2); }
  // (the longest first)
  const queue = names.flatMap(n => roots.map((r, i) => [n, i])).sort((a, b) => RACES[b[0]][1] - RACES[a[0]][1]), got = {};
  let going = 0, bad = 0;
  const md5 = o => crypto.createHash('md5').update(JSON.stringify(o)).digest('hex').slice(0, 12);
  const next = () => {
    while (going < Math.max(1, +process.env.JOBS || Math.floor(os.cpus().length / 2)) && queue.length) {
      const [n, i] = queue.shift(), p = spawn(process.execPath, [__filename, '--race', roots[i], n, opt('skip'), i === roots.length - 1 ? opt('with') : '', i === roots.length - 1 ? opt('after') : ''], { stdio: ['ignore', 'pipe', 'pipe'] });
      going++; try { os.setPriority(p.pid, os.constants.priority.PRIORITY_BELOW_NORMAL); } catch (e) { /* gone already */ }
      let o = '', e = ''; p.stdout.on('data', d => { o += d; }); p.stderr.on('data', d => { e += d; });
      p.on('close', (code, sig) => { going--; const m = /\n@(.*)\n$/.exec(o); (got[n] = got[n] || [])[i] = m ? JSON.parse(m[1]) : { error: (sig || 'exit ' + code) + ' ' + e.trim().split('\n').slice(-12).join('\n') }; if (got[n].filter(Boolean).length === roots.length) tell(n); next(); });
    }
    if (going || queue.length) return;
    const sums = roots.map((r, i) => (names.every(n => got[n][i].out) ? md5(names.map(n => got[n][i].out)) : 'incomplete'));
    console.log(`\nall ${names.length}: ${[...new Set(sums)].join(' and ')}   ${((Date.now() - t0) / 1000).toFixed(0)} s, Node ${process.version}` + (roots.length > 1 ? bad ? `\n${bad} of ${names.length} differ` : '\nthe same to the last bit' : ''));
    process.exit(bad ? 1 : 0);
  };
  function tell(n) {
    const g = got[n], broke = g.findIndex(x => x.error != null);
    if (broke >= 0) { bad++; console.log(`FAIL  ${n.padEnd(7)} ${roots[broke]}\n${g[broke].error}`); return; }
    const [a, b] = g, same = !b || md5(a.out) === md5(b.out);
    console.log(`${same ? 'ok  ' : 'FAIL'}  ${n.padEnd(7)} ${md5(a.out)}  ${a.told}, ${Math.round(a.cpu)} s of work`);
    if (same) return;
    bad++;
    const s = a.out.findIndex((o, i) => md5(o) !== md5(b.out[i])), x = a.out[s], y = b.out[s];
    const f = [...new Set([...Object.keys(x), ...Object.keys(y)])].filter(k => x[k] !== y[k]);
    console.log(`      parts from the other between second ${s} and ${s + 1}, in ${f.length} fields: ${f.slice(0, 24).map(k => (x[k] === undefined ? '+' : y[k] === undefined ? '-' : '') + k).join(' ')}${f.length > 24 ? ' ...' : ''}`);
  }
  next();
}
