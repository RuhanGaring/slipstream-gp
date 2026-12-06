// How a 20-car field strings out and how closely cars hold the racing line. Each (variant, circuit,
// seed) is one Legend sim race of LAPS laps on its own worker thread, look-ahead off. Prints per
// variant: first-to-last and median car-to-car gaps at the line after laps 1 and LAPS, each car's
// best lap spread across the field, and how far off the racing line cars sit: alone (no car within
// 80 m), following (a car 0-80 m ahead in the same lane) and alongside, with the share of time over
// 1.5 m off and in each mode.
//   node tools/spreadlab.js '{"name":{...AI.P overrides}}' [seeds] [tracks] [laps]
const { Worker, isMainThread, workerData, parentPort } = require('worker_threads');
const os = require('os');
if (!isMainThread) {
  const F1 = require('./load')(['util.js', 'tracks.js', 'car.js', 'damage.js', 'softbody.js', 'raceline.js', 'lines.js', 'limits.js', 'data.js', 'ai.js', 'race.js']);
  const { P, track, seed, laps, pace } = workerData;
  Object.assign(F1.AI.P, P);
  F1.Race.THINK.on = false;
  const race = F1.Race.create({ track, mode: 'sim', laps, difficulty: 4, team: 0, driver: 0, grid: 10, seed, spectate: true, assists: { damage: 'full' }, safetyCar: 'off', mandatory: false, noPace: pace });
  race.autoPlayer = true;
  const tr = race.track;
  const off = { alone: [0, 0, 0], follow: [0, 0, 0], along: [0, 0, 0] }, modes = {};
  const cross = []; // cross[lap] = [times]
  let n = 0;
  while (race.time < 900 && !race.cars.every(c => c.finished || c.retired)) {
    F1.Race.step(race, 1 / 240);
    if (!race.green) continue;
    for (const c of race.cars) {
      const L = c.lapTimes.length;
      if (L > 0 && !(cross[L] && cross[L].has(c))) { (cross[L] = cross[L] || new Map()).set(c, race.time); }
    }
    if (++n % 24 || race.time - race.startTime < 10) continue; // 10 Hz, from 10 s after the start
    for (const c of race.cars) {
      if (c.finished || c.retired || c.inPit || c.incident || !c.brain) continue;
      const b = c.brain, d = Math.abs(c.loc.d - tr.line.off[c.loc.i]);
      let ahead = 1e9, along = false;
      for (const o of race.cars) {
        if (o === c || o.retired || o.inPit) continue;
        let ds = o.dist - c.dist;
        if (Math.abs(ds) < 6 && Math.abs(o.loc.d - c.loc.d) < 4) along = true;
        if (ds > 0 && ds < ahead && Math.abs(o.loc.d - c.loc.d) < 3) ahead = ds;
      }
      const k = along ? 'along' : ahead < 80 ? 'follow' : 'alone';
      off[k][0] += d; off[k][1] += d > 1.5 ? 1 : 0; off[k][2]++;
      modes[b.mode] = (modes[b.mode] || 0) + 1;
    }
  }
  const gaps = L => { const m = cross[L]; if (!m) return null; const t = [...m.values()].sort((a, b) => a - b); const g = []; for (let i = 1; i < t.length; i++) g.push(t[i] - t[i - 1]); g.sort((a, b) => a - b); return { spread: t[t.length - 1] - t[0], med: g[g.length >> 1] }; };
  const clean = c => !c.dm || (c.dm.kDownF > 0.98 && c.dm.kDownR > 0.98 && c.dm.power > 0.98 && c.dm.paceK > 0.98 && !c.dm.puncture.some(x => x) && !c.dm.wheelOff.some(x => x));
  const best = race.cars.filter(c => !c.retired && clean(c)).map(c => c.bestLap).filter(x => x).sort((a, b) => a - b);
  const damaged = race.cars.filter(c => !c.retired && !clean(c)).length;
  const why = race.cars.filter(c => c.retired).map(c => (c.dm && c.dm.failed) || '?');
  parentPort.postMessage({ track, l1: gaps(1), lN: gaps(laps), bestSpread: best.length ? best[best.length - 1] / best[0] - 1 : 0, bestMid: best.length ? best[best.length >> 1] / best[0] - 1 : 0, why, off, modes, damaged, slow: (() => { const cs = race.cars.filter(c => !c.retired && clean(c) && c.bestLap).sort((a, b) => b.bestLap - a.bestLap); const c = cs[0]; return c ? { code: c.driver.code, team: c.team && c.team.name, best: +c.bestLap.toFixed(2), laps: c.lapTimes.map(x => +x.t.toFixed(2) + (x.valid ? "" : "x")), hits: c.dm ? c.dm.hits.length : 0, top: +cs[cs.length - 1].bestLap.toFixed(2) } : null; })(), retired: race.cars.filter(c => c.retired).length });
  setTimeout(() => process.exit(0), 50); // (util.js's MessageChannel keeps the thread alive)
} else {
  const variants = JSON.parse(process.argv[2] || '{"now":{}}');
  const seeds = +(process.argv[3] || 2), tracks = (process.argv[4] || 'montaurele,kestrel,hakone,bahia').split(','), laps = +(process.argv[5] || 4);
  const jobs = [];
  for (const name in variants) for (const track of tracks) for (let s = 0; s < seeds; s++) jobs.push({ name, P: variants[name].P || variants[name], pace: variants[name].pace, track, seed: 300 + s * 17, laps });
  const res = {}, NT = Math.max(1, os.cpus().length - 1), t0 = Date.now();
  let next = 0, done = 0;
  const bar = () => { const p = done / jobs.length, el = (Date.now() - t0) / 1000; process.stdout.write(`\r[${'#'.repeat(Math.round(p * 30)).padEnd(30, '.')}] ${(p * 100).toFixed(0)}%  ${done}/${jobs.length} races  ${Math.floor(el / 60)}m${String(Math.round(el % 60)).padStart(2, '0')}s, about ${p > 0 ? Math.ceil(el / p * (1 - p) / 60) : '?'} min left `); };
  const launch = () => {
    while (next < jobs.length && next - done < NT) {
      const j = jobs[next++];
      const w = new Worker(__filename, { workerData: j });
      w.on('message', m => (res[j.name] = res[j.name] || []).push(m));
      w.on('error', e => console.error('\n' + j.name + ' ' + j.track + ': ' + e.message));
      w.on('exit', () => { done++; bar(); if (done === jobs.length) report(); else launch(); });
    }
  };
  const report = () => {
    console.log(`\n${seeds} races each on ${tracks.join(', ')}, ${laps} laps`);
    for (const name in res) {
      const r = res[name], m = f => { const v = r.map(f).filter(x => x != null && !isNaN(x)); return v.reduce((a, b) => a + b, 0) / Math.max(1, v.length); };
      const offK = k => { let s = 0, o = 0, c = 0; for (const x of r) { s += x.off[k][0]; o += x.off[k][1]; c += x.off[k][2]; } return `${(s / c).toFixed(2)} m (${(o / c * 100).toFixed(0)}% >1.5 m, ${c} samples)`; };
      const md = {}; let mt = 0; for (const x of r) for (const k in x.modes) { md[k] = (md[k] || 0) + x.modes[k]; mt += x.modes[k]; }
      console.log(`${name}: after lap 1 first-to-last ${m(x => x.l1 && x.l1.spread).toFixed(1)} s, median gap ${m(x => x.l1 && x.l1.med).toFixed(2)} s; after lap ${laps} ${m(x => x.lN && x.lN.spread).toFixed(1)} s, median ${m(x => x.lN && x.lN.med).toFixed(2)} s; best lap, undamaged cars (no retirement, no damage): slowest +${(m(x => x.bestSpread) * 100).toFixed(1)}%, median +${(m(x => x.bestMid) * 100).toFixed(1)}%; retired ${m(x => x.retired).toFixed(1)}`);
      console.log(`   off the line: alone ${offK('alone')}, following ${offK('follow')}, alongside ${offK('along')}`);
      { const w = {}; for (const x of r) for (const k of x.why) w[k] = (w[k] || 0) + 1; console.log('   retirements: ' + JSON.stringify(w)); const t = {}; for (const x of r) t[x.track] = (t[x.track] || 0) + x.retired; console.log('   retired by circuit: ' + JSON.stringify(t)); }
      { const t = {}; for (const x of r) { const e = t[x.track] = t[x.track] || [0, 0, 0, 0]; e[0] += x.bestSpread; e[1] += x.bestMid; e[2] += x.damaged; e[3]++; } console.log('   by circuit (slowest clean best lap %, median %, damaged finishers): ' + Object.entries(t).map(([k, e]) => `${k} ${(e[0] / e[3] * 100).toFixed(1)}/${(e[1] / e[3] * 100).toFixed(1)}/${(e[2] / e[3]).toFixed(1)}`).join(', ')); }
      if (process.env.SLOW) for (const x of r) if (x.bestSpread > 0.06) console.log(`   slow ${x.track}: ${JSON.stringify(x.slow)}`);
      console.log(`   modes: ${Object.entries(md).map(([k, v]) => k + ' ' + (v / mt * 100).toFixed(1) + '%').join(', ')}`);
    }
  };
  bar(); launch();
}
