#!/usr/bin/env node
// Whole races of twenty AI cars with the stewards (js/stewards.js) at work: how many contacts, how many of them cost
// somebody something, and for each what happened. Twenty races on six circuits, each in a process of its own.
//   node tools/stewardraces.js OUTDIR          races already in OUTDIR are not driven again; JOBS=4 at once
//   node tools/stewardraces.js OUTDIR --tell   only the table and the list of penalties
//   node tools/stewardraces.js OUTDIR --again  the same contacts ruled on by the rules as they are now (written over)
//   RULES=strict, LAPS=5
// Without the drivers' look ahead (js/race.js THINK), which costs ten times the race itself.
'use strict';
const fs = require('fs'), path = require('path'), os = require('os'), DT = 1 / 240;
const PLACES = ['monza', 'silverstone', 'monaco', 'gen2-park-41-0-12-c2e0h1l1r1s1w1', 'lucerne', 'gen2-city-789-0-13-a5c0f3h2t1'];
const RACES = [...Array(20)].map((_, i) => ({ track: PLACES[i % 6], seed: 21 + i, weather: i === 5 || i === 13 ? 'rain' : 'dry', difficulty: 4 }));
const out = process.argv[2] || '.', nr = process.argv[3] === '--race' ? +process.argv[4] : -1, name = i => path.join(out, `race${String(i + 1).padStart(2, '0')}.json`);

if (nr >= 0) one(nr); else if (process.argv.includes('--tell')) tell(); else if (process.argv.includes('--again')) { again(); tell(); } else {
  const { spawn } = require('child_process'); fs.mkdirSync(out, { recursive: true });
  const todo = RACES.map((r, i) => i).filter(i => !fs.existsSync(name(i))), all = todo.length; let going = 0, done = 0; const t0 = Date.now();
  const next = () => {
    while (going < (+process.env.JOBS || 4) && todo.length) {
      const i = todo.shift(), p = spawn(process.execPath, [__filename, out, '--race', i], { stdio: 'inherit' }); going++;
      try { os.setPriority(p.pid, os.constants.priority.PRIORITY_BELOW_NORMAL); } catch (e) { /* gone already */ }
      p.on('close', () => { going--; done++; console.log(`${done} of ${all}, ${Math.round((Date.now() - t0) / 60000)} min`); next(); });
    }
    if (!going && !todo.length) tell();
  };
  next();
}

function one(i) {
  process.env.GEN2 = '1'; const say = console.log; console.log = () => {};
  const F1 = require('./load')(['util.js', 'tracks.js', 'car.js', 'damage.js', 'softbody.js', 'raceline.js', 'lines.js', 'limits.js', 'data.js', 'ai.js', 'race.js']); console.log = say;
  const o = RACES[i], laps = +(process.env.LAPS || 5), race = F1.Race.create({ ...o, rainLv: 0.6, mode: 'sim', laps, team: 0, driver: 0, grid: 10, field: 20, safetyCar: 'on', collisions: process.env.RULES || 'normal', assists: { damage: 'full' } });
  race.autoPlayer = true; race.thinkOff = true;
  const tr = race.track, code = c => c.driver.code, open = F1.Stewards.contact, seen = new Map(), t0 = Date.now();
  // (what the judge was given is kept with the case: --again rules on it once more without a race)
const judge = F1.Stewards.judge; let given = null;
  F1.Stewards.judge = (t, A, Z, q) => { given = [A, Z, q]; return judge(t, A, Z, q); };
  F1.Stewards.contact = (rc, a, b, power) => { given = null; open(rc, a, b, power); if (given) { const L = F1.Stewards.log(rc), x = L[L.length - 1], cut = X => X.map(v => v.map(n => +n.toFixed(3))); seen.set(x, { A: cut(given[0]), Z: cut(given[1]), o: { ...given[2], p: 0 }, pack: x.pack }); } };
  while (!race.done && race.time < 60 * (laps * 2.6 + 3)) {
    F1.Race.step(race, DT); race.fx.length = 0; race.events.length = 0;
  }
  const cases = F1.Stewards.log(race).map(x => { const k = tr.kap[Math.floor((((x.was.a || [0])[0] % tr.L) + tr.L) % tr.L / tr.ds) % tr.N]; return { t: +(x.t - race.startTime).toFixed(1), lap: x.lap, a: code(x.a), b: code(x.b), power: +x.power.toFixed(1), fault: x.fault && code(x.fault), why: x.why, sec: x.sec, asked: x.askedAt < 1e9, harm: x.harm || null, s: Math.round((x.was.a || [0])[0]), kap: +k.toFixed(4), half: +tr.hwA[Math.floor(((x.was.a || [0])[0] + tr.L) % tr.L / tr.ds) % tr.N].toFixed(1), raw: seen.get(x) }; });
  fs.writeFileSync(name(i), JSON.stringify({ ...o, name: tr.name, L: tr.L, laps, done: race.done, out: race.cars.filter(c => c.retired).length, cpu: Math.round((Date.now() - t0) / 1000), km: +(race.cars.reduce((a, c) => a + Math.max(0, c.dist), 0) / 1000).toFixed(0), pens: race.cars.filter(c => c.penalty).map(c => [code(c), c.penalty]), cases }));
}

function again() {
  process.env.GEN2 = '1'; const F1 = require('./load')(['util.js', 'tracks.js', 'car.js', 'damage.js', 'softbody.js', 'raceline.js', 'lines.js', 'limits.js', 'data.js', 'ai.js', 'race.js']), S = F1.Stewards, p = S.P[process.env.RULES || 'normal'];
  RACES.forEach((q, i) => {
    if (!fs.existsSync(name(i))) return;
    const r = JSON.parse(fs.readFileSync(name(i), 'utf8')), tr = F1.Race.getTrack(q.track);
    for (const x of r.cases) if (x.raw && x.harm) {
      const v = S.judge(tr, x.raw.A, x.raw.Z, { ...x.raw.o, p }); x.why = v.why; x.fault = v.fault === 0 ? x.a : v.fault === 1 ? x.b : null; x.sec = 0;
      if (x.fault) [x.sec, x.why] = S.price({ power: x.power, meant: v.meant, lap: x.lap, pack: x.raw.pack, why: x.why }, x.harm[v.fault ? 0 : 1], p, r.cases.some(y => y !== x && y.t < x.t && y.fault === x.fault && y.sec >= 10));
    }
    fs.writeFileSync(name(i), JSON.stringify(r));
  });
}

function tell() {
  const R = RACES.map((r, i) => (fs.existsSync(name(i)) ? JSON.parse(fs.readFileSync(name(i), 'utf8')) : null)); let P = 0, C = 0, A = 0, km = 0, n = 0;
  R.forEach((r, i) => {
    if (!r) return; n++; const pen = r.cases.filter(x => x.sec), ask = r.cases.filter(x => x.asked); P += pen.length; C += r.cases.length; A += ask.length; km += r.km;
    console.log(`${String(i + 1).padStart(2)}  ${r.name.padEnd(28)} ${r.weather.padEnd(4)} ${r.laps} laps, ${r.out} out: ${r.cases.length} contacts, ${ask.length} looked at, ${pen.length} penalties${r.done ? '' : ', NOT FINISHED'}`);
    for (const x of pen) { const h = x.harm[x.fault === x.a ? 1 : 0]; console.log(`      lap ${x.lap}, ${x.s} m${Math.abs(x.kap) > 1 / 350 ? ', corner' : ''}: ${x.fault} +${x.sec} s, with ${x.fault === x.a ? x.b : x.a}, ${x.power} m/s: ${x.why}. The other ${[h.out && 'was out', h.spun && 'spun', h.off && 'left the road', h.places && 'lost ' + h.places + (h.places > 1 ? ' places' : ' place'), h.dmg > 0.03 && 'was damaged'].filter(Boolean).join(', ') || 'drove on'}`); }
    if (process.argv.includes('-v')) for (const x of ask.filter(y => !y.sec)) console.log(`      (lap ${x.lap}, ${x.s} m: ${x.a} and ${x.b}, ${x.power} m/s: ${x.fault ? x.fault + ' ' : ''}${x.why})`);
  });
  if (n) console.log(`\n${n} races, ${km} km of cars: ${(C / n).toFixed(1)} contacts, ${(A / n).toFixed(1)} looked at, ${(P / n).toFixed(2)} penalties a race`);
}
