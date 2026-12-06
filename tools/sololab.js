// One Legend AI car alone on each circuit (look-ahead off, damage 'full'): best of LAPS laps, wall
// hits over 3 m/s and whether it retired, per set of AI.P overrides. For checking a driving change
// costs no pace anywhere while fixing a crash somewhere.
//   node tools/sololab.js '{"name":{...AI.P}}' [tracks|all] [laps]
const { Worker, isMainThread, workerData, parentPort } = require('worker_threads');
const os = require('os');
const ALL = 'kestrel,varenna,lucerne,hakone,rimal,ileverte,sierra,bahia,nordwald,lonestar,montaurele';
if (!isMainThread) {
  const F1 = require('./load')(['util.js', 'tracks.js', 'car.js', 'damage.js', 'softbody.js', 'raceline.js', 'lines.js', 'limits.js', 'data.js', 'ai.js', 'race.js']);
  const { P, track, laps } = workerData;
  Object.assign(F1.AI.P, P);
  F1.Race.THINK.on = false;
  const race = F1.Race.create({ track, mode: 'sim', laps: laps + 1, difficulty: 4, team: 0, driver: 0, grid: 1, field: 1, seed: 300, spectate: true, assists: { damage: 'full' }, safetyCar: 'off', mandatory: false });
  race.autoPlayer = true;
  const c = race.player; let walls = 0;
  const imp = F1.Damage.impact; F1.Damage.impact = function (r, car, px, py, nx, ny, vn, patch) { if (!patch && vn > 3) walls++; return imp.apply(this, arguments); };
  while (race.time < 900 && c.lapTimes.length < laps && !c.retired && !c.finished) { F1.Race.step(race, 1 / 240); race.fx.length = 0; race.events.length = 0; }
  parentPort.postMessage({ best: c.bestLap, walls, retired: c.retired || (c.dm && c.dm.failed) || false, laps: c.lapTimes.length });
  setTimeout(() => process.exit(0), 50); // (util.js's MessageChannel keeps the thread alive)
} else {
  const variants = JSON.parse(process.argv[2] || '{"now":{}}');
  const tracks = (process.argv[3] && process.argv[3] !== 'all' ? process.argv[3] : ALL).split(','), laps = +(process.argv[4] || 3);
  const jobs = []; for (const name in variants) for (const track of tracks) jobs.push({ name, P: variants[name], track, laps });
  const res = {}, NT = Math.max(1, os.cpus().length - 1), t0 = Date.now();
  let next = 0, done = 0;
  const launch = () => {
    while (next < jobs.length && next - done < NT) {
      const j = jobs[next++];
      const w = new Worker(__filename, { workerData: j });
      w.on('message', m => ((res[j.track] = res[j.track] || {})[j.name] = m));
      w.on('error', e => console.error(j.name, j.track, e.message));
      w.on('exit', () => { done++; const p = done / jobs.length, el = (Date.now() - t0) / 1000; process.stdout.write(`\r${(p * 100).toFixed(0)}% ${done}/${jobs.length}, about ${Math.ceil(el / p * (1 - p))} s left   `); if (done === jobs.length) report(); else launch(); });
    }
  };
  const report = () => {
    const names = Object.keys(variants);
    console.log('\n' + 'circuit'.padEnd(12) + names.map(n => n.padStart(24)).join(''));
    const sum = {}; for (const n of names) sum[n] = 0;
    for (const t of tracks) {
      const r = res[t] || {};
      console.log(t.padEnd(12) + names.map(n => { const x = r[n]; if (!x) return '?'.padStart(24); sum[n] += x.best || 0; return `${x.best ? x.best.toFixed(2) : '--'} w${x.walls}${x.retired ? ' ' + x.retired : ''}`.padStart(24); }).join(''));
    }
    console.log('total best'.padEnd(12) + names.map(n => sum[n].toFixed(2).padStart(24)).join(''));
  };
  launch();
}
