// Retrains the AI's grip limits and coached plans on every hand-made circuit, after a change to the
// car's physics, as two steps per circuit:
//  1. tools/learnpar.js KEEPLINE=1: the grip limits learned from scratch on the circuit's stored line
//     (sim and arcade handling), saved to DIR/learn/<track>.json
//  2. tools/coach.js FRESH=DIR/learn: the coach starts from those limits with an uncoached circuit's
//     margins and finds the fastest plan by driving, on race fuel and part-worn tyres (COACH_WEAR,
//     COACH_FUEL as in the last retrain), saved to DIR/coach/<track>.json
// START=stored skips step 1 and coaches on from the plan stored in js/limits.js instead, the other
// way to bring a coached circuit up to new physics (the stored plan's corner speeds may still hold
// where the fresh limits, with their margins, start lower).
// Nothing is written into js/: store the result with `node tools/coach_apply.js DIR/coach [tracks]`
// once races have shown it is better (tools/abrace.js). A step whose file exists is not run again, so
// a stopped run carries on where it was. One progress bar with the time left covers the whole job;
// the tools' own output goes to DIR/retrain.log.
//   node tools/retrain.js DIR [track,track|all] [coach rounds]    env THREADS=n (default 10)
const { spawn } = require('child_process');
const fs = require('fs'), path = require('path');
const F1 = require('./load')(['util.js', 'tracks.js']);
const DIR = path.resolve(process.argv[2] || path.join(__dirname, 'data', 'retrain'));
const ids = !process.argv[3] || process.argv[3] === 'all' ? F1.Tracks.DEFS.map(d => d.id) : process.argv[3].split(',');
const ROUNDS = +process.argv[4] || 14, NT = +process.env.THREADS || 10;
const LEARN = path.join(DIR, 'learn'), COACH = path.join(DIR, 'coach'), STORED = process.env.START === 'stored';
for (const d of [LEARN, COACH]) fs.mkdirSync(d, { recursive: true });
const log = fs.createWriteStream(path.join(DIR, 'retrain.log'), { flags: 'a' });

// the work: one learn and ROUNDS coach rounds per circuit; the time left comes from how long each
// kind has taken so far
const todo = [];
for (const id of ids) {
  if (!STORED && !fs.existsSync(path.join(LEARN, id + '.json'))) todo.push({ id, kind: 'learn' });
  if (!fs.existsSync(path.join(COACH, id + '.json'))) todo.push({ id, kind: 'coach' });
}
const t0 = Date.now(), spent = { learn: [0, 0], coach: [0, 0] }; // seconds, units done
let unitsDone = 0, label = '';
const units = j => j.kind === 'learn' ? 1 : ROUNDS + 1;
const unitsAll = todo.reduce((a, j) => a + units(j), 0);
const bar = () => {
  const el = (Date.now() - t0) / 1000, f = unitsAll ? unitsDone / unitsAll : 1;
  const per = k => spent[k][1] ? spent[k][0] / spent[k][1] : null;
  // (before a kind has been timed: the other kind's rate, or the elapsed rate)
  const rate = k => per(k) != null ? per(k) : (unitsDone ? el / unitsDone : null);
  let left = 0, known = true;
  for (const j of todo) { if (j.done) continue; const r = rate(j.kind); if (r == null) { known = false; break; } left += (j.left != null ? j.left : units(j)) * r; }
  process.stdout.write(`\r[${'#'.repeat(Math.round(f * 30)).padEnd(30, '.')}] ${(f * 100).toFixed(0).padStart(3)}%  ${Math.floor(el / 60)}m${String(Math.round(el % 60)).padStart(2, '0')}s, ${known ? 'about ' + Math.ceil(left / 60) + ' min left' : 'timing...'}  ${label.padEnd(28)}`);
};
function run(j) {
  return new Promise((res, rej) => {
    const env = Object.assign({}, process.env, { THREADS: String(NT) });
    let args;
    if (j.kind === 'learn') { args = ['learnpar.js', j.id, String(NT)]; Object.assign(env, { KEEPLINE: '1', OUT: path.join(LEARN, j.id + '.json') }); }
    else { args = ['coach.js', j.id, String(ROUNDS)]; Object.assign(env, { FRESH: STORED ? '' : LEARN, OUT: COACH, COACH_WEAR: process.env.COACH_WEAR || '0.3', COACH_FUEL: process.env.COACH_FUEL || '22' }); }
    const p = spawn(process.execPath, args, { cwd: __dirname, env });
    let ts = Date.now(), tail = '';
    j.left = units(j);
    const tick = () => { const now = Date.now(); spent[j.kind][0] += (now - ts) / 1000; spent[j.kind][1]++; ts = now; unitsDone++; j.left--; bar(); };
    p.stdout.on('data', d => {
      const s = String(d); log.write(s); tail = (tail + s).slice(-2000);
      // (coach: a line per round, and the first timed lap before them)
      if (j.kind === 'coach') for (const m of s.matchAll(/round (\d+)\//g)) { tick(); label = `${j.id} coach round ${m[1]}/${ROUNDS}`; }
    });
    p.stderr.on('data', d => { log.write(d); tail = (tail + d).slice(-2000); });
    p.on('exit', code => {
      if (code) return rej(new Error(`${args.join(' ')} failed (${code}):\n${tail}`));
      while (j.left > 0) tick();
      j.done = true; res();
    });
  });
}
(async () => {
  console.log(`${ids.length} circuits, ${todo.length} steps to run on ${NT} threads, into ${DIR}`);
  bar();
  for (const j of todo) { label = `${j.id} ${j.kind}`; bar(); log.write(`\n=== ${j.id} ${j.kind} ${new Date().toISOString()}\n`); await run(j); }
  console.log('\n');
  for (const id of ids) {
    const c = JSON.parse(fs.readFileSync(path.join(COACH, id + '.json'), 'utf8'));
    const l = STORED ? null : JSON.parse(fs.readFileSync(path.join(LEARN, id + '.json'), 'utf8'));
    console.log(`${id.padEnd(12)} ${l ? 'learned sim grip x' + l.stats.modes.sim.mean.toFixed(3) + '  ' : ''}coached lap ${c.first.toFixed(3)} -> ${c.best.toFixed(3)} s`);
  }
  log.end();
})().catch(e => { console.error('\n' + e.message); process.exit(1); });
