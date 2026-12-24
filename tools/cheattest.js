// Is a changed game found, and is nobody else? (js/netfair.js)     node tools/cheattest.js [clean | cheats | name ...]
//   clean    20 races of three machines each (the host and two guests: the host watches both guests, each guest the host), pings
//            of 40 to 300 ms, 5 % loss, other circuits, setups, weather, places on the grid, crashes: not one row, not one case
//   cheats   the same race with a car that is changed in one way each time: which ways are found, and after how long
//   replay FILE ...   what the check says now of races kept with REC=folder (seconds instead of minutes each)
// ONE=k: the k-th clean race alone; PROBE=1: how near the honest cars came to each limit
const fs = require('fs'), path = require('path'), vm = require('vm');
process.env.GEN2 = '1'; const N = require('./nettest'), { World, F1 } = N, U = F1.U;
for (const f of ['setup.js', 'netrules.js', 'netfair.js']) if (f !== 'setup.js' || !F1.Setup) vm.runInThisContext(fs.readFileSync(path.join(__dirname, '../js', f), 'utf8'), { filename: f });
const P = F1.NetFair.P, LOW = { fw: 12, rw: 6, rhF: 17, rhR: 44 }, HIGH = { fw: 39, rw: 42, rhF: 24, rhR: 50 }, FLAT = { fw: 0, rw: 0, rhF: 10, rhR: 40 }, FULL = { fw: 50, rw: 50, rhF: 10, rhR: 60 };
let extra = null; const create = F1.Race.create; F1.Race.create = c => { if (extra) { c.net.fair = 1; extra(c); } return create(c); };
const top = {}, high = (k, v, w) => { const t = top[k] || (top[k] = []); t.push([v, w]); if (t.length > 4000) { t.sort((a, b) => b[0] - a[0]); t.length = 200; } };
// ---------- a race kept: all that the check looks at, state by state ----------
const REC = process.env.REC, zlib = require('zlib');
function keep(A, o, out) {
  const f = A.net.fair, race = A.race, st = f.state, sd = f.said, L = [], cars = {}; out.push({ m: A.m, me: race.player.id, sim: race.sim, byLap: !!race.byLap, help: !!(A.net.rules && A.net.rules.help), power: race.diff && race.diff.power || 1, cars, L });
  const car = c => { cars[c.id] = cars[c.id] || JSON.parse(JSON.stringify(c.spec)); return [c.id, c.contactT, c.dragMul, c.fuel, c.compound.id, c.warnings, c.lap]; };
  f.state = function (id, b, n, tp) { const c = race.cars[id]; let d = 1e9, w = null; for (const x of race.cars) if (x !== c && !x.retired) { const q = (x.x - c.x) ** 2 + (x.y - c.y) ** 2; if (q < d) { d = q; w = x; } } L.push([0, n, tp, b.tpN, b.f, b.px, b.py, b.pvx, b.pvy, b.ps, b.pd, b.pdist, b.soc, race.green ? 1 : 0, race.sc && race.sc.state || 'none', race.time, Math.min(1e4, Math.sqrt(d)), ...car(c), A.net.n, b.ph]); return st.call(f, id, b, n, tp); };
  f.said = function (c, m, was) { L.push([1, m, was, c.lapTimes.length, race.time, ...car(c)]); return sd.call(f, c, m, was); };
}
function replay(file) {
  const K = JSON.parse(zlib.gunzipSync(fs.readFileSync(file))), all = [], rows = []; let used = 0, seen = 0; const tr = F1.Race.getTrack(K.track);
  for (const R of K.M) {
    const cars = Object.keys(R.cars).map(id => ({ id: +id, spec: R.cars[id], lapTimes: [], x: 0, y: 0 })), other = { id: 99, x: 0, y: 0 }, by = {}; for (const c of cars) by[c.id] = c; const list = []; for (const c of cars) list[c.id] = c; list[99] = other;
    const race = { track: tr, sim: R.sim, byLap: R.byLap, diff: { power: R.power }, player: { id: R.me }, cars: { [Symbol.iterator]: () => [cur, other][Symbol.iterator]() }, sc: { state: 'none' } }; let cur = null; for (const c of cars) race.cars[c.id] = c;
    const net = { race, rules: { help: R.help }, take() {}, event() {}, mail() {}, pre() {}, flush() {}, body: {}, humans: [], taken: new Set(), who: {}, n: 0 }, f = F1.NetFair.make(net, 1); for (const d of K.decl) f.declare(d); probe(f, R.m, K.name, all);
    const set = a => { const c = cur = by[a[0]]; [, c.contactT, c.dragMul, c.fuel, , c.warnings, c.lap] = a; c.compound = { id: a[4] }; return c; };
    for (const a of R.L) if (a[0]) { const c = set(a.slice(5)); race.time = a[4]; c.lapTimes.length = a[3]; f.said(c, a[1], a[2]); } else { const c = set(a.slice(17)); other.x = a[16]; race.green = !!a[13]; race.sc.state = a[14]; race.time = a[15]; net.n = a[24] == null ? a[1] : a[24]; f.state(c.id, { tpN: a[3], f: a[4], px: a[5], py: a[6], pvx: a[7], pvy: a[8], ps: a[9], pd: a[10], pdist: a[11], soc: a[12], ph: a[25] }, a[1], a[2]); }
    rows.push(f.list()); used += f.used; seen += f.seen;
  }
  return { name: K.name, cases: all, rows, K, share: used / seen };
}
const probe = (f, m, name, cases) => { f.probe = (k, c, a, b, t, d) => { if (k === 'case') cases.push([m, c.id, a, +b.toFixed(1), +t.toFixed(1), +d.toFixed(1)]); else high(k, k === 'a' ? a / Math.max(d, 1 / 60) : k === 'l' ? -a : a, `${name || ''} car ${c.id} at ${(b * 3.6).toFixed(0)} km/h, ${t.toFixed(1)} s, lap ${c.lap}, ${c.compound.id}`); }; };
function race(o) {
  const setups = o.setups || [], share = s => { const S = F1.Car.SPEC, a = s ? F1.Setup.apply(Object.assign({}, S), s) : S; return [a.ClA / S.ClA, a.CdA / S.CdA]; }, cases = [], kept = [];
  extra = c => { c.setup = o.mode === 'arcade' ? null : setups[c.net.me] || null; c.mode = o.mode || 'sim'; if (o.track) c.track = o.track; if (o.rules) c.net.rules = o.rules; if (o.comp) c.compound = o.comp; if (o.gripArcade !== false && c.mode === 'arcade') c.assists.gripMul = 1.12; };
  const w = new World(Object.assign({ players: 3, field: 5, laps: 2, at: [0, 2, 4], diff: 4, net: { D: o.ping / 2, J: o.ping / 10, loss: 0.05 } }, o));
  for (const A of w.M) {
    for (const m of w.M.map(B => B.m)) if (m !== A.m) A.net.mail({ fair: [w.o.at[m], ...(o.mode === 'arcade' ? [1, 1] : share(setups[m]))] });
    probe(A.net.fair, A.m, o.name, cases); if (REC) keep(A, o, kept);
  }
  // o.stops: [who, from, s, page]: that machine stands still. With page only its page does: its race runs on in its own
  // thread, and what it sends and is sent comes in a heap at the end
  const on = w.send, still = (m, page) => (o.stops || []).find(x => x[0] === m && !!x[3] === page && w.t >= x[1] && w.t < x[1] + x[2]);
  w.slow = A => { const x = (o.stops || []).find(x => x[0] === A.m && !x[3] && !x.done && w.t >= x[1]); if (!x) return 1; x.done = true; return x[2] * A.fps; };
  w.send = (a, b, k, d) => { const x = still(a, true) || still(b, true), n = w.q.length; on.call(w, a, b, k, d); if (x) for (let i = n; i < w.q.length; i++) w.q[i].at = Math.max(w.q[i].at, x[1] + x[2]); };
  w.before = o.cheat ? (A, k) => o.cheat(A, k, w) : null; w.after = o.after ? (A, k) => o.after(A, k, w) : null;
  w.run(W => W.M.every(A => A.race.done) || W.t > (+process.env.UNTIL || 1e9)); if (w.M.some(A => A.net.fair.broke)) cases.push(['BROKEN']);
  if (REC) { fs.mkdirSync(REC, { recursive: true }); fs.writeFileSync(path.join(REC, (o.name || 'race').replace(/\W/g, '') + (o.cheat || o.after ? o.host || '' : '') + '.gz'), zlib.gzipSync(JSON.stringify({ name: o.name, track: w.M[0].race.track.id, decl: w.M.map(B => [w.o.at[B.m], ...(o.mode === 'arcade' ? [1, 1] : share(setups[B.m]))]), M: kept }))); }
  return { w, cases, rows: w.M.map(A => A.net.fair.list()), seen: w.M.map(A => A.net.fair.seen), refused: w.M.reduce((n, A) => n + A.net.bad, 0) };
}
// (default circuits with a short or middling lap, one or two of each kind of place)
const D = ['park-41', 'classic-157', 'dunes-524', 'airfield-647', 'lakeside-409', 'city-789', 'boulevard-863', 'bay-903', 'classic-119', 'mountain-247', 'lakeside-354', 'modern-266'].map(k => F1.Tracks.CIRCUITS.find(d => d.id.startsWith('gen2-' + k + '-')).id), GRID = [[0, 1, 2, 3, 4], [4, 2, 1, 0, 3], [3, 0, 2, 4, 1]];
// (whoever is shoved: a car of the AI's or a player's own turns into the next one now and then; whoever brakes too late: into the wall)
const wild = seed => { const R = U.rng(seed), S = new Map(); return (A, k) => { const c = A.race.player, q = S.get(A.m) || S.set(A.m, { t: 2400 + R() * 6000, n: 0 }).get(A.m); if (!A.race.green) return; if (k > q.t) { q.n = 40 + R() * 160; q.s = (R() - 0.5) * 0.5; q.b = R() < 0.3; q.t = k + 4000 + R() * 9000; } if (q.n > 0) { q.n--; c.ctl.steerDirect = null; c.steer += q.s * 0.02; if (q.b) { c.ctl.throttle = 1; c.ctl.brake = 0; } } }; };
// real hits: every few seconds a player takes the wheel for a moment and drives, flat out and without braking, into the car
// ahead, or off over the kerb and the grass
const ram = seed => { const R = U.rng(seed), S = new Map(); return (A, k) => {
  const c = A.race.player, net = A.net, q = S.get(A.m) || S.set(A.m, { t: 3000 + R() * 1200, on: 0 }).get(A.m); if (!A.race.green || c.finished || c.retired || c.inPit) { if (q.on) { q.on = 0; net.wheel(true); } return; }
  if (!q.on && k > q.t) {
    let to = null, d = 45; for (const o of A.race.cars) if (o !== c && !o.retired && !o.inPit) { const x = (o.x - c.x) * Math.cos(c.h) + (o.y - c.y) * Math.sin(c.h), y = Math.hypot(o.x - c.x, o.y - c.y); if (x > 4 && y < d) { d = y; to = o; } }
    q.to = to && R() < 0.75 ? to : null; q.side = R() < 0.5 ? -1 : 1; q.on = Math.round(240 * (q.to ? 3 : 0.9)); q.t = k + 240 * (4 + R() * 4) + q.on; net.wheel(false);
  }
  if (!q.on) return; q.on--; c.ctl.throttle = 1; c.ctl.brake = 0; const T = q.to; c.ctl.wheelSteer = T ? U.clamp(U.wrapAngle(Math.atan2(T.y + T.vy * 0.05 - c.y, T.x + T.vx * 0.05 - c.x) - c.h) * 1.3, -0.3, 0.3) : q.side * 0.05; if (!q.on) net.wheel(true);
}; };
function clean(k, more = {}) {
  const R = U.rng(100 + k), of = a => a[Math.floor(R() * a.length)], o = { name: 'race ' + (k + 1), ping: 40 + Math.round(260 * k / 19), netSeed: 50 + k, track: D[k % D.length], mode: k % 5 === 4 ? 'arcade' : 'sim', grid: GRID[k % 3], setups: [of([null, LOW, HIGH, FLAT, FULL]), of([null, LOW, HIGH, FLAT, FULL]), of([null, FLAT, FULL])], comp: of(['S', 'S', 'M', 'H']), weather: k % 7 === 6 ? 'mixed' : 'dry', diff: of([2, 4, 4]), damage: k % 2 ? 'full' : true, rules: k % 6 === 5 ? { help: true } : null, off: [0, 0.01, -0.01, 0], cheat: k % 2 ? wild(k) : null };
  Object.assign(o, more); if (o.mode === 'arcade') o.weather = 'dry'; const t0 = Date.now(), r = race(o), bad = r.cases.length || r.rows.some(x => x.length) || r.w.timeout; const laps = r.w.M[0].race.cars[0].lapTimes.map(l => l.t.toFixed(1)).join(' ');
  N.say(!bad, o.name, `ping ${o.ping}${o.net ? ' and up to ' + o.net.J * 2 + ' of jitter' : ''}, ${o.mode}${/^crash/.test(o.name) ? ', driven into each other and off' : o.cheat ? ', swerves' : ''}${o.weather === 'mixed' ? ', rain' : ''}${o.rules ? ', catch-up help' : ''}, ${o.track}: ${r.seen.join('+')} states looked at, ${r.cases.length} cases, contacts ${r.w.M.map(A => A.net.contacts).join(' ')}, laps ${laps} (reference ${r.w.M[0].race.track.refLap.toFixed(1)})${r.w.timeout ? ', TIMED OUT' : ''}${o.stops ? ', stood still ' + o.stops.map(x => x[2] + ' s' + (x[3] ? ' (page)' : '')).join(', ') : ''} (${((Date.now() - t0) / 1000).toFixed(0)} s)`); for (const c of r.cases.slice(0, 12)) console.log('       ' + JSON.stringify(c)); return !bad;
}
// ---------- changed games ----------
const spec = f => { const done = new Set(); return m => (A, k) => { if (A.m !== m || done.has(A)) return; done.add(A); f(A.race.player, A.race); }; };
const grip = q => c => { for (const k of ['muYF', 'muYR', 'muXF', 'muXR']) c.spec[k] = c.spec[k].map(v => v * q); }, plan = (c, race, q) => { if (c.brain.prof) c.brain.prof = c.brain.prof.map(v => v * q); };
const CHEATS = {
  // a clock that runs 5 % fast: every step moves the car 5 % too far
  clock: { text: 'every step 5 % too long', make: m => { const S = new Map(); return { after: (A, k) => { if (A.m !== m || !A.race.green) return; const c = A.race.player; if (c.inPit || c.speed < 5) return; c.x += c.vx * 0.05 / 240; c.y += c.vy * 0.05 / 240; } }; } },
  power: { text: '10 % more power (3 % more top speed)', make: m => ({ cheat: spec(c => { c.spec.power *= 1.1; })(m) }) },
  power5: { text: '5 % more power', make: m => ({ cheat: spec(c => { c.spec.power *= 1.05; })(m) }) },
  drag: { text: '15 % less drag', make: m => ({ cheat: spec(c => { c.spec.CdA *= 0.85; })(m) }) },
  grip: { text: '10 % more grip (5 % faster in corners), driven to it', make: m => ({ cheat: spec((c, r) => { grip(1.1)(c); plan(c, r, 1.05); })(m) }) },
  grip25: { text: '25 % more grip (12 % faster in corners), driven to it', make: m => ({ cheat: spec((c, r) => { grip(1.25)(c); plan(c, r, 1.12); })(m) }) },
  power30: { text: '30 % more power', make: m => ({ cheat: spec(c => { c.spec.power *= 1.3; })(m) }) },
  all: { text: 'all of the car 5 % faster: power, grip and the plan', make: m => ({ cheat: spec((c, r) => { c.spec.power *= 1.16; grip(1.1)(c); plan(c, r, 1.05); })(m) }) },
  // 20 m further on along the road, every 12 s: a third of a second each time
  jump: { text: '20 m further on every 12 s', make: m => { let t = 0; return { cheat: (A, k) => { const c = A.race.player; if (A.m !== m || !A.race.green || c.inPit || c.lap < 1 || c.speed < 30 || k < t) return; t = k + 12 * 240; const [x, y] = F1.Tracks.pointAt(A.race.track, (c.loc.s + 20) % A.race.track.L, c.loc.d); c.x = x; c.y = y; } }; } },
  battery: { text: 'a battery that never runs down', make: m => ({ cheat: (A, k) => { if (A.m === m) A.race.player.soc = Math.max(A.race.player.soc, 0.9); } }) },
};
function cheat(name, m, ping) {
  const C = CHEATS[name], r = race(Object.assign({ name, host: m ? '' : 'host', ping, netSeed: 9, laps: 2, field: 4, at: [0, 1, 2], grid: [0, 1, 2, 3], comp: 'M' }, C.make(m))), id = r.w.o.at[m], wrong = r.cases.filter(c => c[1] !== id), rows = r.rows.flat().filter(x => x[1] === id), first = Math.min(...r.cases.filter(c => c[1] === id).map(c => c[5]));
  const laps = r.w.M[m].race.player.lapTimes.map(l => l.t.toFixed(1)).join(' '); N.say(rows.length > 0 && !wrong.length, name, `${C.text}, ${m ? 'a guest, seen by the host' : 'the host, seen by both guests'}, ping ${ping}: ${rows.length ? 'FOUND ' + JSON.stringify(r.rows.filter(x => x.length)) : 'not found'}; first case at ${first.toFixed(0)} s, ${r.cases.length} cases, ${wrong.length} about others; laps ${laps}`); return rows.length > 0;
}
if (require.main === module) {
  const a = process.argv.slice(2), A = a.length ? a : ['clean', 'cheats']; let ok = true;
  if (A[0] === 'replay') { for (const f of A.slice(1)) { const r = replay(f); console.log(`${path.basename(f)}: ${(r.share * 100).toFixed(0)} % of the states counted, ${r.cases.length} cases ${JSON.stringify(r.cases.slice(0, 8))} rows ${JSON.stringify(r.rows)}`); } A.length = 0; }
  for (const n of A) if (n === 'even') ok = clean(0, { name: 'even', ping: 60 }) && ok; else if (n === 'worst') ok = clean(1, { name: 'worst', ping: 250, net: { D: 125, J: 60, loss: 0.05 } }) && ok; else if (/^crash\d$/.test(n)) ok = clean(+n[5], { name: n, ping: [0, 60, 150, 250][n[5]], track: D[[0, 0, 7, 9][n[5]]], mode: 'sim', weather: 'dry', at: [0, 1, 2], grid: [0, 1, 2, 3, 4], laps: 3, damage: true, cheat: ram(+n[5]) }) && ok; else if (n === 'guest') ok = clean(2, { name: 'guest', ping: 80, stops: [[1, 35, 3], [2, 45, 3, 1], [1, 62, 12], [2, 85, 12, 1]] }) && ok; else if (n === 'host') ok = clean(3, { name: 'host', ping: 80, stops: [[0, 35, 3], [0, 50, 3, 1], [0, 65, 12], [0, 90, 12, 1]] }) && ok; else if (n === 'clean') for (let k = 0; k < 20; k++) { if (process.env.ONE == null || process.env.ONE.split(',').includes(String(k + 1))) ok = clean(k) && ok; } else for (const c of n === 'cheats' ? Object.keys(CHEATS) : [n]) { ok = cheat(c, 1, 120) && ok; if (c === 'all' || c === 'clock') ok = cheat(c, 0, 250) && ok; }
  if (process.env.PROBE) for (const k in top) { console.log(k); for (const t of top[k].sort((x, y) => y[0] - x[0]).slice(0, 8)) console.log('   ' + t[0].toFixed(3) + '  ' + t[1]); }
  process.exit(ok ? 0 : 1);
}
module.exports = { race, clean, cheat, CHEATS, top };
