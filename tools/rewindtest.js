// A crash, a flashback to before it, and the race going on, with the race on its own thread as in the game
// (js/simworker.js: the page's copy and the thread's, here in one process). The race must go on as if the crash
// had never happened: compared with the same race in which it never did, both with the same dice (a flashback
// leaves the drivers' dice as they are, so in the game the second time plays out a little differently).
// usage: node tools/rewindtest.js [track] [seed]        about a minute, two processes; run several at once for more cases
const F1 = require('./load')(['util.js', 'tracks.js', 'car.js', 'damage.js', 'softbody.js', 'raceline.js', 'lines.js', 'limits.js', 'data.js', 'ai.js', 'race.js', 'flashback.js', 'simworker.js']);
const id = process.argv[2] || 'monza', seed = +(process.argv[3] || 1), K = F1.SimCodec, R = F1.Race, DT = 1 / 240;
const cfg = { track: id, mode: 'sim', laps: 5, difficulty: 0, team: 3, driver: 0, grid: 8, field: 20, seed, assists: { damage: 'full', abs: true, tc: 1, autoGear: true, steerAssist: 1 } };
function rig() {
  const P = R.create(cfg), W = R.create(cfg), pk = new K.Packer(W, K.ctx(W)), un = new K.Unpacker(P), ring = new F1.Flashback.Ring(P, { step: 0.25, span: 30 });
  let held = true;
  W.autoPlayer = P.autoPlayer = true;
  const sync = () => {
    const X = K.ctx(P), st = K.memo(), had = P._fromW || new WeakSet(), big = { sent: { has: v => had.has(v), add() {} }, ver: new WeakMap(), names: true };
    st.names = true;
    K.applySync(W, structuredClone({ cars: P.cars.map(c => K.encCar(P, c, X, big, false)), race: K.encRace(P, X, st, false) }));
    W.events.length = 0; W.fx.length = 0; pk.reset(); un.reset(); held = false;
  };
  const frame = ctl => {
    if (held) sync();
    for (let q = 0; q < 4; q++) { if (ctl) Object.assign(W.player.ctl, ctl); R.step(W, DT); }
    W.fx.length = 0; W.events.length = 0;
    const f = pk.pack(null); un.unpack(structuredClone({ buf: f.buf, vals: f.vals, strs: f.strs, shapes: f.shapes })); ring.capture();
  };
  const back = t => { held = true; ring.rollback(t); W.autoPlayer = P.autoPlayer = true; sync(); };
  return { P, W, frame, back };
}
const b = rig(), W = b.W, me = W.player, ref = process.argv[4] === 'ref';
// (the circuit's own lists: corners, braking zones, stands... A car's state must never be written over them)
const lists = () => { const o = {}; for (const k in W.track) { const v = W.track[k]; if (Array.isArray(v) && v.length && v.length < 3000 && v[0] && Object.getPrototypeOf(v[0]) === Object.prototype) try { o[k] = JSON.stringify(v); } catch (e) { /* holds itself */ } } return o; };
const was = lists();
// (the race in which nothing happens runs beside this one in a process of its own: in one process the two would
// share the circuit, its rubber and its caches, and drift apart by themselves)
const other = ref ? null : new Promise((done, bad) => { let o = ''; const c = require('child_process').spawn(process.execPath, [__filename, id, seed, 'ref'], { stdio: ['ignore', 'pipe', 'inherit'] }); c.stdout.on('data', d => { o += d; }); c.on('close', () => { try { done(JSON.parse(o)); } catch (e) { bad(e); } }); });
for (let k = 0; k < 24 * 60; k++) b.frame();
const t = b.P.time, dice = W.cars.map(c => c.brain.rng.get()), dice0 = W.rng.get();
let near = null, hit = 0;
if (!ref) {
  // (across the nose of the nearest car, then on the brakes)
  near = W.cars.filter(c => c !== me).sort((p, q) => Math.hypot(p.x - me.x, p.y - me.y) - Math.hypot(q.x - me.x, q.y - me.y))[0];
  const side = Math.sign(near.loc.d - me.loc.d) || 1;
  W.autoPlayer = b.P.autoPlayer = false;
  for (let k = 0; k < 210; k++) b.frame({ steer: k < 50 ? side : 0, throttle: k < 30 ? 1 : 0, brake: k < 30 ? 0 : 1, steerDirect: null });
  hit = W.cars.filter(c => c !== me && c.incident).length;
}
b.back(t);
W.cars.forEach((c, i) => c.brain.rng.set(dice[i])); W.rng.set(dice0);
const path = [];
for (let k = 0; k < 8 * 60; k++) { b.frame(); if (k % 6 === 5) path.push(W.cars.map(c => [c.x, c.y])); }
const out = W.cars.map(c => !!(c.incident || c.retired));
if (ref) { process.stdout.write(JSON.stringify({ path, out })); return; }
other.then(o => {
let off3 = 0, off8 = 0;
path.forEach((f, k) => f.forEach((c, i) => { const e = Math.hypot(c[0] - o.path[k][i][0], c[1] - o.path[k][i][1]); if (k < 30) off3 = Math.max(off3, e); off8 = Math.max(off8, e); }));
const wrong = W.cars.filter((c, i) => out[i] && !o.out[i]).map(c => c.driver.code);
let fails = 0;
const check = (name, ok, extra) => { console.log((ok ? 'ok   ' : 'FAIL ') + name + '  ' + extra); if (!ok) fails++; };
console.log(id, seed + ': into ' + near.driver.code + ', ' + hit + ' wrecked before the flashback');
check('nobody still counts as wrecked', !wrong.length, wrong.join(' ') || 'none');
check('every car where it would have been', off3 < 0.05, off3.toFixed(3) + ' m after 3 s, ' + off8.toFixed(2) + ' m after 8 s');
// (what was there at the start must read the same; what the drivers work out once and note beside it, like the
// inside of a corner, may have been added)
const same = (x, y) => (x && typeof x === 'object' ? !!y && typeof y === 'object' && Object.keys(x).every(k => same(x[k], y[k])) : x === y);
const now = lists(), bad = Object.keys(was).filter(k => !same(JSON.parse(was[k]), JSON.parse(now[k] || 'null')));
check('the circuit is as it was', !bad.length, bad.join(' ') || Object.keys(was).length + ' lists');
// (the same in a time trial, which runs without that thread and voids the lap)
const alone = require('path').join(__dirname, 'trialrewindtest.js');
const trial = require('child_process').spawnSync(process.execPath, [alone], { encoding: 'utf8' });
check('a flashback in a time trial', trial.status === 0, '\n' + trial.stdout.trim());
console.log(fails ? fails + ' failed' : 'all passed');
process.exit(fails ? 1 : 0);
});
