// Where and why wheels come off: 20-car Legend sim races (damage 'full', the game's default), every
// hit logged (wall or car, impact speed, where on the lap), and for each wheel lost the hits on that
// car in the 2 s before. Prints wheel-offs by place on the lap and cause, wall hits by place, and
// retirements per race.
//   node tools/wheellab.js [track] [seeds] [laps] [think 0|1] ['{AI.P overrides}']
const { Worker, isMainThread, workerData, parentPort } = require('worker_threads');
const os = require('os');
if (!isMainThread) {
  const F1 = require('./load')(['util.js', 'tracks.js', 'car.js', 'damage.js', 'softbody.js', 'raceline.js', 'lines.js', 'limits.js', 'data.js', 'ai.js', 'race.js']);
  const { track, seed, laps, think, P } = workerData;
  Object.assign(F1.AI.P, P || {});
  F1.Race.THINK.on = !!think;
  const race = F1.Race.create({ track, mode: 'sim', laps, difficulty: 4, team: 0, driver: 0, grid: 10, seed, spectate: true, assists: { damage: 'full' }, safetyCar: 'off', mandatory: false });
  race.autoPlayer = true;
  const hits = new Map(), wallAt = {}, offs = [];
  const imp = F1.Damage.impact;
  F1.Damage.impact = function (r, c, px, py, nx, ny, vn, patch) {
    const kind = patch ? 'car' : 'wall';
    const h = { t: race.time, s: Math.round(c.loc.s), vn, kind, v: c.speed * 3.6 };
    (hits.get(c) || hits.set(c, []).get(c)).push(h);
    if (kind === 'wall' && vn > 3) { const k = Math.floor(c.loc.s / 50) * 50; wallAt[k] = (wallAt[k] || 0) + 1; }
    if (kind === 'wall' && vn > 3 && c.loc.s > 900 && c.loc.s < 1000) { let al = 0; for (const o of race.cars) if (o !== c && Math.abs(o.dist - c.dist) < 8) al++; (wallAt.detail = wallAt.detail || []).push([Math.round(c.loc.s), +vn.toFixed(1), Math.round(c.speed * 3.6), +c.loc.d.toFixed(1), al, c.lap]); }
    return imp.apply(this, arguments);
  };
  const seen = new Set();
  while (race.time < 1500 && !race.cars.every(c => c.finished || c.retired)) {
    F1.Race.step(race, 1 / 240);
    for (const c of race.cars) {
      if (!c.dm || !c.dm.wheelOff) continue;
      for (let k = 0; k < 4; k++) if (c.dm.wheelOff[k] && !seen.has(c.id + ':' + k)) {
        seen.add(c.id + ':' + k);
        const before = (hits.get(c) || []).filter(h => race.time - h.t < 2).map(h => ({ ago: +(race.time - h.t).toFixed(2), kind: h.kind, vn: +h.vn.toFixed(1), v: Math.round(h.v), s: h.s }));
        offs.push({ car: c.driver.code, wheel: ['FL', 'FR', 'RL', 'RR'][k], t: +(race.time - race.startTime).toFixed(1), s: Math.round(c.loc.s), lap: c.lap, v: Math.round(c.speed * 3.6), before });
      }
    }
    race.fx.length = 0; race.events.length = 0;
  }
  parentPort.postMessage({ offs, wallAt, retired: race.cars.filter(c => c.retired).length, L: race.track.L });
  setTimeout(() => process.exit(0), 50); // (util.js's MessageChannel keeps the thread alive)
} else {
  const track = process.argv[2] || 'montaurele', seeds = +(process.argv[3] || 4), laps = +(process.argv[4] || 4), think = +(process.argv[5] || 0), P = JSON.parse(process.argv[6] || '{}');
  const jobs = []; for (let s = 0; s < seeds; s++) jobs.push({ track, seed: 300 + s * 17, laps, think, P });
  const res = [], NT = Math.max(1, os.cpus().length - 1), t0 = Date.now();
  let next = 0, done = 0;
  const launch = () => {
    while (next < jobs.length && next - done < NT) {
      const j = jobs[next++];
      const w = new Worker(__filename, { workerData: j });
      w.on('message', m => res.push(m));
      w.on('error', e => console.error(e.message));
      w.on('exit', () => { done++; process.stdout.write(`\r${done}/${jobs.length} races, ${Math.round((Date.now() - t0) / 1000)} s`); if (done === jobs.length) report(); else launch(); });
    }
  };
  const report = () => {
    console.log(`\n${track}, ${seeds} races of ${laps} laps, look-ahead ${think ? 'on' : 'off'}, P ${JSON.stringify(P)}`);
    console.log('retired per race:', res.map(r => r.retired).join(' '), ' wheels lost per race:', res.map(r => r.offs.length).join(' '));
    const at = {}, cause = { wall: 0, car: 0, none: 0 };
    for (const r of res) for (const o of r.offs) {
      const k = Math.floor(o.s / 50) * 50; at[k] = (at[k] || 0) + 1;
      const big = o.before.slice().sort((a, b) => b.vn - a.vn)[0];
      cause[big ? big.kind : 'none']++;
    }
    console.log('wheel-offs by place (m):', JSON.stringify(Object.entries(at).sort((a, b) => b[1] - a[1]).slice(0, 10)));
    console.log('biggest hit before it:', JSON.stringify(cause));
    const wa = {}; for (const r of res) for (const k in r.wallAt) if (k !== 'detail') wa[k] = (wa[k] || 0) + r.wallAt[k];
    console.log('wall hits by place (m):', JSON.stringify(Object.entries(wa).sort((a, b) => b[1] - a[1]).slice(0, 10)));
    const det = res.flatMap(r => r.wallAt.detail || []); console.log('900-1000 m wall hits [s, vn, km/h, d, cars within 8 m, lap]:', det.length, JSON.stringify(det.slice(0, 25)));
    console.log('examples:'); for (const o of res.flatMap(r => r.offs).slice(0, 12)) console.log('  ', JSON.stringify(o));
  };
  launch();
}
