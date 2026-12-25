// Compares builds of the game on the same full races: every race of every build goes into one pool
// of worker threads, so no core waits while another build finishes, and a progress bar with the time
// left runs as they go.
//   node tools/abrace.js <buildA> [buildB ...] [seeds] [laps]
//   (a build is a folder holding js/ and tools/, such as the repo or a `git archive <commit> js tools`;
//   with one build it is only measured, with more each is set against A)
//   env: TRACKS=kestrel,hakone,...   DIFFS=2,4   SEED=500   FIELD=20   THREADS=n (default: cores - 1)
//        CACHE=file.json   every finished race is stored there under what decides it (a hash of the
//        build's code, of that circuit's own entries in js/limits.js and js/lines.js, and the race
//        settings), so a stopped run carries on where it was and a race already run by any build is
//        never run again: builds that differ only in another circuit's data share it
// Per build it prints the race averages: walls hit, car contacts, recoveries, off-track excursions,
// passes, retirements, cars that lost a wheel, the winner's time, the median best lap, and how far
// cars free to hold the racing line strayed from it (tools/linedev.js); per circuit, then overall;
// then B against A.
const { Worker, isMainThread, workerData, parentPort } = require('worker_threads');
const fs = require('fs'), os = require('os'), path = require('path'), crypto = require('crypto'), vm = require('vm');
const FILES = ['util.js', 'tracks.js', 'trackgen.js', 'trackgen2-fixed.js', 'car.js', 'damage.js', 'softbody.js', 'raceline.js', 'lines.js', 'limits.js', 'aimem.js', 'data.js', 'ai.js', 'race.js'];
if (!isMainThread) {
  const { root, track, diff, seed, laps, field } = workerData;
  const F1 = require(path.join(root, 'tools', 'load'))(FILES.filter(f => !f.startsWith('trackgen')));
  const LineDev = require('./linedev');
  const race = F1.Race.create({ track, mode: 'sim', laps, difficulty: diff, team: 0, driver: 0, grid: 10, field, seed, assists: { damage: 'full' }, safetyCar: process.env.SC ? 'always' : 'off', mandatory: false });
  race.autoPlayer = true;
  if (process.env.NOTHINK) F1.Race.THINK.on = false; // (every car on its plan, the look-ahead off)
  // NEAR=1: as in the browser (js/thinkpool.js), only the cars near the player think; the rest
  // drive their plan (true: taken, no answer comes; false: think on the spot)
  if (process.env.NEAR) race.thinkPool = { ask: (r, c) => { const fo = r.player; let g = Math.abs(c.loc.s - fo.loc.s); if (g > r.track.L / 2) g = r.track.L - g; return c !== fo && g > F1.Race.THINK.nearM; } };
  const tr = race.track, dev = LineDev.create(race), offState = new Map();
  let walls = 0, contacts = 0, resets = 0, offs = 0, passes = 0, n = 0, prev = null;
  // the flags (race.flags): passes made in a yellow zone (the car passed not stopped, retired, pitting or waving
  // it by), seconds of blue flag shown, and after a safety car the places changed before the restart line
  let yPass = 0, blueT = 0, scRe = 0, scSwap = 0, scSnap = null, scEnd = 0, prevPos = null;
  // (worked out here by the rule of js/race.js flagStep, so a build without race.flags is measured the same way)
  const slowT = new Map(), retT = new Map(); let zones = [], blueN = 0;
  const flagTick = h => {
    zones = []; blueN = 0;
    if (!race.green || race.chequered || race.time - race.startTime < 8) return;
    for (const c of race.cars) {
      const off = Math.abs(c.loc.d) - tr.hwA[c.loc.i];
      if (c.retired) { retT.set(c, (retT.get(c) || 0) + h); if (retT.get(c) > 25) continue; }
      const slow = !c.inPit && !c.finished && off < 8 && (c.incident || c.retired || c.speed < 10);
      slowT.set(c, slow ? (slowT.get(c) || 0) + h : 0);
      if (slowT.get(c) >= 1) zones.push({ s: c.loc.s, s0: (c.loc.s - 400 + tr.L) % tr.L, len: 460, car: c.id });
    }
    if (!(race.sc && race.sc.state !== 'none')) for (const c of race.cars) {
      if (c.retired || c.finished || c.inPit) continue;
      if (race.cars.some(a => a !== c && !a.retired && !a.finished && !a.inPit && a.dist >= c.dist + tr.L * 0.5 && (c.loc.s - a.loc.s + tr.L) % tr.L < Math.max(15, 1.5 * a.speed))) blueN++;
    }
  };
  const zoneOf = c => zones.find(z => (c.loc.s - z.s0 + tr.L) % tr.L <= z.len) || null;
  let restartLap = 0;
  const last = new Map(), or = race.recover; race.recover = c => { resets++; or(c); };
  while (!race.done && race.time < 300 * laps) {
    F1.Race.step(race, 1 / 240);
    for (const f of race.fx) {
      if (f.type !== 'wall' && f.type !== 'car') continue;
      const k = f.type + f.car.id, fresh = !(last.get(k) > race.time - 3); last.set(k, race.time);
      if (fresh && f.type === 'wall' && f.power > 4) walls++;
      if (fresh && f.type === 'car' && f.power > 3) contacts++;
    }
    race.fx.length = 0; race.events.length = 0;
    if (++n % 24 === 0) {
      dev.sample();
      // (off the track: the car's centre more than 1.5 m past the edge of the road, as tools/simrace.js counts it)
      for (const c of race.cars) { const o = Math.abs(c.loc.d) > tr.hwA[c.loc.i] + 1.5 && !c.inPit; if (o && !offState.get(c)) offs++; offState.set(c, o); }
    }
    if (n % 24 === 0) { flagTick(0.1); blueT += 0.1 * blueN; }
    if (race.sc && race.sc.state === 'ending') restartLap = race.sc.endLap + 1;
    if (n % 48 === 0 && race.green && race.time - race.startTime > 30) {
      const ord = race.order.filter(c => !c.retired && !c.inPit && !(c.brain && c.brain.pit)).map(c => c.id);
      if (prev) ord.forEach((id, q) => { const p = prev.indexOf(id); if (p > q && p >= 0) passes += p - q; });
      // (who went by whom: a pass in a yellow zone of a car that is racing)
      if (prevPos) for (const c of race.cars) {
        const z = zoneOf(c); if (!z || z.car === c.id || prevPos.get(c.id) == null) continue;
        for (const o of race.cars) { if (o === c || o.retired || o.incident || o.inPit || (o.brain && (o.brain.pit || o.brain.yield === c)) || o.id === z.car || prevPos.get(o.id) == null) continue;
          if (prevPos.get(o.id) > prevPos.get(c.id) && c.dist > o.dist && c.dist - o.dist < 200) yPass++; }
      }
      prevPos = new Map(race.cars.filter(c => !c.retired && !c.inPit).map(c => [c.id, c.dist]));
      // (prevPos holds each car's race distance half a second ago: a pass is two of them flipping)
      prev = ord;
    }
    // the safety car's restart: the order as it goes in, against the order once all of them have crossed the line
    if (race.sc && race.sc.gone && race.sc.state === 'ending' && !scSnap) { scSnap = race.order.filter(c => !c.retired && !c.inPit && !c.incident && !(c.brain && c.brain.pit)).map(c => c.id); scEnd = race.sc.endLap; }
    if (scSnap && race.sc.state === 'none' && race.cars.filter(c => scSnap.includes(c.id) && !c.retired && !c.inPit).every(c => c.lap >= restartLap)) {
      const now = race.order.filter(c => scSnap.includes(c.id) && !c.retired && !c.inPit).map(c => c.id), was = scSnap.filter(id => now.includes(id));
      for (let a = 0; a < was.length; a++) for (let b2 = a + 1; b2 < was.length; b2++) if (now.indexOf(was[a]) > now.indexOf(was[b2])) scSwap++;
      scRe++; scSnap = null;
    }
  }
  const fin = race.cars.filter(c => c.finished).map(c => c.finishTime), bests = race.cars.filter(c => c.bestLap).map(c => c.bestLap).sort((a, b) => a - b);
  parentPort.postMessage(Object.assign({ walls, contacts, resets, offs, passes, yPass, blueT, scRe, scSwap, ret: race.cars.filter(c => c.retired).length, wheels: race.cars.filter(c => c.dm && c.dm.wheelOff && c.dm.wheelOff.some(Boolean)).length, win: fin.length ? Math.min(...fin) : NaN, best: bests.length ? bests[bests.length >> 1] : NaN }, dev.summary()));
  setTimeout(() => process.exit(0), 50); // (util.js's MessageChannel keeps the worker alive)
} else {
  const args = process.argv.slice(2), builds = [], nums = [];
  for (const a of args) (/^\d+$/.test(a) ? nums : builds).push(a);
  const roots = (builds.length ? builds : ['.']).map(p => path.resolve(p));
  const A = roots[0];
  const seeds = +nums[0] || 3, laps = +nums[1] || 5;
  const TRACKS = (process.env.TRACKS || 'kestrel,hakone,bahia,sierra,lonestar').split(','), DIFFS = (process.env.DIFFS || '2,4').split(',').map(Number);
  const seed0 = +process.env.SEED || 500, field = +process.env.FIELD || 20, NT = +process.env.THREADS || Math.max(1, os.cpus().length - 1);
  const flags = ['NOTHINK', 'NEAR', 'AIP', 'SC'].map(k => process.env[k] ? k + '=' + process.env[k] : '').join(' ');
  // a race's identity is what decides it (the sim is deterministic): the build's code, and the learned
  // data of that one circuit
  const DATA = ['limits.js', 'lines.js'], { aiFiles } = require('./load');
  const sha = (...parts) => { const h = crypto.createHash('sha1'); for (const p of parts) h.update(p); return h.digest('hex').slice(0, 12); };
  const codeFiles = root => FILES.filter(f => !DATA.includes(f)).flatMap(f => (f === 'ai.js' ? aiFiles(root) : [f]));
  const codeHash = root => sha(...codeFiles(root).map(f => { const p = path.join(root, 'js', f); return fs.existsSync(p) ? f + fs.readFileSync(p, 'utf8') : ''; }));
  const dataOf = root => { const ctx = {}; for (const f of DATA) vm.runInNewContext(fs.readFileSync(path.join(root, 'js', f), 'utf8'), ctx); return ctx.F1; };
  const hashOf = new Map(roots.map(r => [r, { code: codeHash(r), data: dataOf(r) }]));
  const keyOf = j => { const h = hashOf.get(j.root), L = h.data.Limits, N = h.data.Lines; return [h.code, sha(JSON.stringify([L.stride, L[j.track], N.stride, N[j.track]])), j.track, j.diff, j.seed, j.laps, j.field, flags].join('|'); };
  const CACHE = process.env.CACHE ? path.resolve(process.env.CACHE) : null;
  const cache = CACHE && fs.existsSync(CACHE) ? JSON.parse(fs.readFileSync(CACHE, 'utf8')) : {};
  // the builds' races interleaved, so each build is measured in the same machine conditions (a race two
  // builds share, same code and same data for that circuit, is run once)
  const jobs = [];
  for (const track of TRACKS) for (const diff of DIFFS) for (let s = 0; s < seeds; s++) for (const root of roots) jobs.push({ root, track, diff, seed: seed0 + s, laps, field });
  const todo = jobs.filter((j, q) => !cache[keyOf(j)] && jobs.findIndex(o => keyOf(o) === keyOf(j)) === q);
  const t0 = Date.now();
  let next = 0, done = 0, running = 0;
  const bar = () => {
    const f = todo.length ? done / todo.length : 1, el = (Date.now() - t0) / 1000, eta = done ? el / done * (todo.length - done) : 0;
    process.stdout.write(`\r[${'#'.repeat(Math.round(f * 30)).padEnd(30, '.')}] ${(f * 100).toFixed(0).padStart(3)}%  ${done}/${todo.length} races  ${Math.floor(el / 60)}m${String(Math.round(el % 60)).padStart(2, '0')}s, about ${Math.ceil(eta / 60)} min left `);
  };
  const avg = rs => { const o = {}; if (!rs.length) return o; for (const k of Object.keys(rs[0])) { const v = rs.map(r => r[k]).filter(x => x === x); o[k] = v.reduce((a, b) => a + b, 0) / Math.max(1, v.length); } return o; };
  const show = o => `yellow passes ${(o.yPass || 0).toFixed(2)}  blue s ${(o.blueT || 0).toFixed(1)}  SC restarts ${(o.scRe || 0).toFixed(2)} swaps ${(o.scSwap || 0).toFixed(2)}\n  walls ${o.walls.toFixed(1)}  contacts ${o.contacts.toFixed(1)}  recoveries ${o.resets.toFixed(1)}  offs ${o.offs.toFixed(1)}  passes ${o.passes.toFixed(0)}  retired ${o.ret.toFixed(2)}  lost a wheel ${o.wheels.toFixed(2)}  win ${o.win.toFixed(1)} s  median best lap ${o.best.toFixed(2)} s\n    off the line when free: straights ${o.strMean.toFixed(2)} m (p95 ${o.strP95.toFixed(2)})  corners ${o.corMean.toFixed(2)} m (p95 ${o.corP95.toFixed(2)})`;
  const row = (name, o) => `${name.padEnd(12)} ${o.best.toFixed(2).padStart(7)} ${o.win.toFixed(1).padStart(7)} ${o.walls.toFixed(1).padStart(6)} ${o.contacts.toFixed(1).padStart(6)} ${o.resets.toFixed(1).padStart(6)} ${o.offs.toFixed(1).padStart(6)} ${o.ret.toFixed(2).padStart(6)} ${o.strMean.toFixed(2).padStart(6)} ${o.strP95.toFixed(2).padStart(6)} ${o.corMean.toFixed(2).padStart(6)} ${o.corP95.toFixed(2).padStart(6)}`;
  const head = `${'circuit'.padEnd(12)} ${'best'.padStart(7)} ${'win'.padStart(7)} ${'walls'.padStart(6)} ${'cont'.padStart(6)} ${'recov'.padStart(6)} ${'offs'.padStart(6)} ${'ret'.padStart(6)} ${'strM'.padStart(6)} ${'str95'.padStart(6)} ${'corM'.padStart(6)} ${'cor95'.padStart(6)}`;
  const launch = () => {
    while (running < NT && next < todo.length) {
      const j = todo[next++]; running++;
      const w = new Worker(__filename, { workerData: j });
      w.once('message', r => {
        cache[keyOf(j)] = r;
        if (CACHE) { fs.writeFileSync(CACHE + '.tmp', JSON.stringify(cache)); fs.renameSync(CACHE + '.tmp', CACHE); }
      });
      w.once('exit', () => { running--; done++; bar(); if (done === todo.length) finish(); else launch(); });
      w.once('error', e => { console.error('\n' + j.track + ' ' + j.root + ': ' + e.message); });
    }
  };
  const finish = () => {
    const of = (root, track) => jobs.filter(j => j.root === root && (!track || j.track === track)).map(j => cache[keyOf(j)]).filter(Boolean);
    console.log(`\n\n${jobs.length / roots.length} races each (${TRACKS.join(', ')}; difficulties ${DIFFS.join(', ')}; ${seeds} seeds; ${laps} laps; ${field} cars${flags.trim() ? '; ' + flags.trim() : ''}), ${((Date.now() - t0) / 60000).toFixed(1)} min`);
    const name = root => String.fromCharCode(65 + roots.indexOf(root));
    for (const root of roots) {
      console.log(`\n${name(root)} ${root}  (code ${hashOf.get(root).code})\n${head}`);
      for (const t of TRACKS) console.log(row(t, avg(of(root, t))));
      console.log('  ' + show(avg(of(root))));
    }
    const a = avg(of(A));
    for (const root of roots.slice(1)) {
      const b = avg(of(root));
      console.log(`\n${name(root)} - A: ` + Object.keys(a).filter(k => k !== 'lineSamples').map(k => `${k} ${(b[k] - a[k] >= 0 ? '+' : '') + (b[k] - a[k]).toFixed(2)}`).join('  '));
    }
    process.exit(0);
  };
  console.log(`${jobs.length} races, ${jobs.length - todo.length} already in the cache, on ${NT} threads`);
  if (!todo.length) finish();
  bar(); launch();
}
