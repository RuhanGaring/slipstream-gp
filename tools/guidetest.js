// One press of the pedal for one braking zone: the player's guide (js/raceline.js onePress). node tools/guidetest.js [all]
// On every circuit tried: no short gap left inside a braking zone, never quicker than the plan, never slower in the bend itself.
const all = process.argv[2] === 'all', say = console.log; console.log = () => {}; process.env.GEN2 = '1';
const F1 = require('./load.js')(['util.js', 'tracks.js', 'car.js', 'damage.js', 'softbody.js', 'setup.js', 'raceline.js', 'lines.js', 'limits.js', 'data.js', 'ai.js', 'race.js']), R = F1.Raceline;
let bad = 0, had = 0; const list = F1.Tracks.list().map(t => t.id || t).filter((t, k) => all || k % 7 === 0);
for (const id of list) {
  const r = F1.Race.create({ track: id, seed: 5, difficulty: 3, field: 2, laps: 3, mode: 'sim', damage: 'full', weather: 'dry' }), tr = r.track, N = tr.N, dsl = tr.line.dsl, w = i => ((i % N) + N) % N;
  const o = F1.Race.planOpts(tr, true, 1); o.gripB = o.grip; o.zone = true;
  const raw = R.speedProfile(tr, tr.line, r.cars[0].spec, o), one = R.onePress(tr, raw.slice());
  const gaps = v => { // short gaps (up to 30 m, under 3 m/s gained) with at least 5 m/s still to lose after them
    const f = i => v[w(i + 1)] < v[w(i)] - 0.05; let n = 0;
    for (let a = 0; a < N; a++) if (f(a - 1) && !f(a)) { let b = a, m = 0; while (!f(b) && m <= 30) { m += dsl[w(b)]; b++; } let e = b; while (f(e) && e < b + N) e++; if (m <= 30 && v[w(b)] - v[w(a)] <= 3 && v[w(a)] - v[w(e)] > 5) n++; }
    return n; };
  let over = 0, low = 0, t = 0;
  for (let i = 0; i < N; i++) {
    over = Math.max(over, one[i] - raw[i]); t += dsl[i] / one[i] - dsl[i] / raw[i];
    let least = true; for (let q = -20; q <= 20 && least; q++) least = raw[w(i + q)] >= raw[i]; if (least) low = Math.max(low, raw[i] - one[i]);
  }
  const g0 = gaps(raw), g1 = gaps(one), ok = !g1 && over < 1e-9 && low < 1e-3 && t < 0.25; had += g0; if (!ok) bad++;
  say(ok ? 'ok  ' : 'FAIL', tr.name.padEnd(24), 'gaps', g0, 'to', g1, ' a lap', t.toFixed(3), 's longer');
}
say(bad || !had ? 'FAILED' : 'all passed'); process.exit(bad || !had ? 1 : 0);
