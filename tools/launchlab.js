// One car alone on the grid: the AI's getaway against a human who holds full throttle through the
// lights (the game holds every car on its brakes until lights out, so the human's reaction is nil).
// Same car, same assists, Legend field settings. Prints, per way of starting: reaction, metres
// covered 1, 2, 3 and 5 s after lights out, and the time to 100 and 200 km/h.
//   node tools/launchlab.js [tracks] [seeds] [difficulty]
const { Worker, isMainThread, workerData, parentPort } = require('worker_threads');
const os = require('os');
if (!isMainThread) {
  const F1 = require('./load')(['util.js', 'tracks.js', 'car.js', 'damage.js', 'softbody.js', 'raceline.js', 'lines.js', 'limits.js', 'data.js', 'ai.js', 'race.js']);
  const { how, track, seed, diff } = workerData;
  F1.Race.THINK.on = false;
  const race = F1.Race.create({ track, mode: 'sim', laps: 3, difficulty: diff, team: 0, driver: 0, grid: 1, field: 1, seed, spectate: true, assists: { abs: true, tc: 1, autoGear: true, stability: 0, steerAssist: 1 }, safetyCar: 'off', mandatory: false });
  const c = race.player;
  race.autoPlayer = how === 'ai';
  let go = null, moved = null, d0 = 0; const at = {}, T = [1, 2, 3, 5];
  let t100 = null, t200 = null;
  while (race.time < 60) {
    if (how === 'human') { c.ctl.throttle = 1; c.ctl.brake = 0; c.ctl.steer = 0; c.ctl.steerDirect = 0; }
    F1.Race.step(race, 1 / 240);
    if (go == null && race.green) { go = race.time; d0 = c.dist; }
    if (go == null) continue;
    const t = race.time - go, kmh = c.speed * 3.6;
    if (moved == null && c.speed > 0.3) moved = t;
    for (const k of T) if (at[k] == null && t >= k) at[k] = c.dist - d0;
    if (t100 == null && kmh >= 100) t100 = t;
    if (t200 == null && kmh >= 200) t200 = t;
    if (t > 8) break;
  }
  parentPort.postMessage({ moved, at, t100, t200, react: c.brain ? c.brain.react : null });
  setTimeout(() => process.exit(0), 50); // (the race keeps timers alive)
} else {
  const tracks = (process.argv[2] || 'kestrel,hakone,bahia,montaurele').split(','), seeds = +(process.argv[3] || 4), diff = +(process.argv[4] == null ? 4 : process.argv[4]);
  const jobs = [];
  for (const how of ['human', 'ai']) for (const track of tracks) for (let s = 0; s < seeds; s++) jobs.push({ how, track, seed: 300 + s * 17, diff });
  const res = {}, NT = Math.max(1, os.cpus().length - 1);
  let next = 0, done = 0;
  const launch = () => {
    while (next < jobs.length && next - done < NT) {
      const j = jobs[next++];
      const w = new Worker(__filename, { workerData: j });
      w.on('message', m => (res[j.how] = res[j.how] || []).push(m));
      w.on('error', e => console.error(j.how + ' ' + j.track + ': ' + e.message));
      w.on('exit', () => { done++; process.stdout.write(`\r${done}/${jobs.length}`); if (done === jobs.length) report(); else launch(); });
    }
  };
  const report = () => {
    console.log(`\n${seeds} starts each on ${tracks.join(', ')}, difficulty ${diff}`);
    for (const how in res) {
      const r = res[how], m = f => { const v = r.map(f).filter(x => x != null); return v.reduce((a, b) => a + b, 0) / Math.max(1, v.length); };
      console.log(`${how.padEnd(6)} moves ${m(x => x.moved).toFixed(2)} s   at 1/2/3/5 s ${[1, 2, 3, 5].map(k => m(x => x.at[k]).toFixed(1)).join(' / ')} m   0-100 ${m(x => x.t100).toFixed(2)} s  0-200 ${m(x => x.t200).toFixed(2)} s   reaction setting ${m(x => x.react).toFixed(2)} s`);
    }
  };
  launch();
}
