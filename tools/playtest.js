// What a multiplayer room does between and beside its races (js/netplay.js), without a browser: whole sessions, each with
// a js/net.js of its own, joined by a made up connection. Time is made up too: a minute of waiting takes no time.
//   node tools/playtest.js [name ...]     (no name: all of them; LIST=1 lists them, V=1 says more)
const fs = require('fs'), path = require('path'), vm = require('vm');
const { F1, T: _T, TRACK } = require('./nettest'), U = F1.U, DT = 1 / 240, G = globalThis; F1.NetSim.WATCH = true;

// ---------- time ----------
const real = setImmediate; let T0 = 0, seq = 0; const Q = [];
const add = (f, ms, every) => { const e = { f, at: T0 + Math.max(0, +ms || 0), n: ++seq, every }; Q.push(e); return e; };
const cut = e => { const i = Q.indexOf(e); if (i >= 0) Q.splice(i, 1); if (e) e.every = 0; };
function fakeTime() {
  Object.defineProperty(G, 'performance', { value: { now: () => T0, mark() {}, measure() {} }, configurable: true, writable: true });
  G.setTimeout = (f, ms, ...a) => add(() => f(...a), ms, 0); G.setInterval = (f, ms, ...a) => add(() => f(...a), ms, Math.max(1, +ms || 1)); G.clearTimeout = G.clearInterval = cut;
}
const soon = () => new Promise(r => real(r));
// time goes on by so many ms, or until something holds (the most: ms); tick: called every 10 ms
async function wait(ms, until, tick) {
  const end = T0 + ms;
  for (;;) {
    await soon(); if (until && until()) return true;
    let e = null; for (const q of Q) if (!e || q.at < e.at || q.at === e.at && q.n < e.n) e = q;
    const next = Math.min(end, T0 + 10, e ? Math.max(T0, e.at) : Infinity);
    if (next > T0) { T0 = next; if (tick) tick(); }
    for (const q of Q.filter(q => q.at <= T0).sort((a, b) => a.at - b.at || a.n - b.n)) { if (!Q.includes(q)) continue; if (q.every) q.at = T0 + q.every; else cut(q); q.f(); }
    if (T0 >= end) { await soon(); return until ? !!until() : true; }
  }
}

// ---------- machines ----------
const src = f => fs.readFileSync(path.join(__dirname, '../js', f), 'utf8');
G.document = { currentScript: { src: 'x/js/net.js?v=test' }, addEventListener() {}, hidden: false, hasFocus: () => true, querySelector: () => null, querySelectorAll: () => [], getElementById: () => ({}) };
G.addEventListener = G.addEventListener || (() => {}); G.removeEventListener = G.removeEventListener || (() => {}); G.location = { origin: 'http://x', pathname: '/', search: '', hash: '' };
const keep = () => { const m = new Map(); return { getItem: k => (m.has(k) ? m.get(k) : null), setItem: (k, v) => { m.set(k, String(v)); }, removeItem: k => m.delete(k), m }; };
// one browser: its own net.js and netplay.js, storage and game. (Every circuit counts as had by all: the check of the
// circuits is js/net.js's own matter, tools/nettest.js)
function machine(name) {
  const M = { name, ls: keep(), ss: keep(), runs: [], said: [], F1: Object.create(F1) }, W = Object.create(G); W.F1 = M.F1; W.localStorage = M.ls; W.sessionStorage = M.ss;
  M.F1.SimWorker = { Link: {} }; M.F1.HUD = { message: (...a) => M.said.push(a.join('|')) };
  M.Game = M.F1.Game = { state: 'menu', settings: {}, netBeat() {}, launchStop() {}, netPrep: async () => true, netPrepStop() {}, launchNet: o => { M.runs.push(o); M.Game.net = o.net; M.Game.state = 'race'; }, quitToMenu() { const R = M.Game.net; M.Game.net = null; M.Game.state = 'menu'; if (R) R.left(); } };
  M.load = () => { M.F1.Net = M.F1.NetPlay = undefined; for (const f of ['net.js', 'netplay.js']) vm.runInThisContext('(function (window, localStorage, sessionStorage) {' + src(f) + '\n})', { filename: f })(W, M.ls, M.ss); M.Net = M.F1.Net; M.NP = M.F1.NetPlay; M.Net.Check.of = async id => ({ state: 'ok', print: 'p-' + id }); };
  M.in = f => f(); M.load(); return M;
}
// a connection between two machines: ms one way
function wire(A, B, ms = 20) {
  const a = { up: true, open: true, n: {}, log: [] }, b = { up: true, open: true, n: {}, log: [] };
  const cp = (me, to, M) => m => { if (!me.open || me.dark || to.dark) return; const s = typeof m === 'string' ? m : JSON.stringify(m); me.log.push(JSON.parse(s)); setTimeout(() => { if (to.open && to.onevent) M.in(() => to.onevent(s)); }, ms); };
  const st = (me, to, M) => u => { if (me.dark || to.dark) return; const c = u.slice().buffer; setTimeout(() => { if (to.open && to.onstate) M.in(() => to.onstate(c)); }, ms); };
  a.event = cp(a, b, B); b.event = cp(b, a, A); a.state = st(a, b, B); b.state = st(b, a, A);
  // (what was said before hanging up still arrives)
  const down = d => () => { const o = d === a ? b : a; if (!d.open) return; d.open = false; setTimeout(() => { if (d.ondown) d.ondown(); }, 0); if (!d.dark && !o.dark) setTimeout(() => { if (!o.open) return; o.open = false; if (o.ondown) o.ondown(); }, ms); }; a.close = a.down = down(a); b.close = b.down = down(b);
  return [a, b];
}
// a room: the first of the names is the host
function room(names, ms) {
  const R = { M: names.map(machine), S: [], w: [] }; const H = R.M[0];
  R.host = H.in(() => H.Net.host({ name: names[0], team: 0, driver: 0 })); R.S.push(R.host);
  R.join = (M, name = M.name) => { const s = M.in(() => M.Net.guest({ name, team: 0, driver: 0 })), [a, b] = wire(H, M, ms); M.in(() => s.join(b)); H.in(() => R.host.enter(a)); M.in(() => b.onup()); M.s = s; M.d = b; M.dh = a; return s; };
  for (const M of R.M.slice(1)) R.S.push(R.join(M)); H.s = R.host; return R;
}
const beat = R => () => { for (const M of R.M) if (M.s && !M.s.over) M.in(() => M.s.beat()); };
const all = (R, f) => R.M.every(M => !M.s || M.s.over || f(M.s, M));
const ready = async (R, id = TRACK) => { if (id) R.M[0].in(() => R.host.pick(id)); await wait(60000, () => all(R, s => s.host || s.trk === 'ok') && R.host.wait() === 'ready', beat(R)); for (const M of R.M.slice(1)) if (!M.s.over) M.in(() => M.s.mine({ ready: true })); return wait(3000, () => R.host.wait() === '', beat(R)); };
// a race that never runs: only that it has begun, and what came of it. result: car numbers in the order of the finish
function fakeRace(M, R, how) {
  const n = R.o.cars.length, cars = R.o.cars.map((c, i) => ({ id: i, team: c[0], pos: i + 1, lapTimes: [], bestLap: null, finished: false, retired: false, events: [] }));
  return { cars, player: cars[+(Object.keys(R.o.who).find(k => R.o.who[k] === M.s.me) || 0)], events: [], done: false, chequered: false, result: null, net: { auto: false, mail(m) { (M.mail || (M.mail = [])).push(m); }, flush: () => null, wheel() {} }, order: cars, n, laps: 3, track: { L: 5000 } };
}
async function begin(R, o = {}) {
  const H = R.M[0]; if (!H.in(() => R.host.start())) return false; await wait(200, null, beat(R));
  for (const M of R.M) if (M.s && !M.s.over && M.s.race && !M.s.race.race) { const r = fakeRace(M, M.s.race); M.race = r; M.in(() => { M.s.race.loaded(r, null).then(() => {}, () => {}); }); }
  await wait(5000, () => all(R, s => !s.race || s.race.t0), beat(R)); await wait(1200, null, beat(R)); return !!R.host.race.t0;
}
const steps = R => () => { for (const M of R.M) { const s = M.s; if (!s || s.over || !s.race || !s.race.t0 || s.race.over) continue; M.in(() => { const X = s.race; M.acc = (M.acc || 0) + X.due(M.acc || 0); const n = Math.min(240, Math.floor(M.acc / DT)); M.acc -= n * DT; X.asked(n); }); } beat(R)(); };
// everybody is home, in this order of cars; then back to the lobby, all but those in stay
function finish(R, order) { for (const M of R.M) { const r = M.race; if (!r || r.done || !M.s || M.s.over) continue; const L = order || r.cars.map(c => c.id); r.result = L.map((i, k) => Object.assign(r.cars[i], { pos: k + 1, finished: true, finishTime: 100 + k })); r.done = r.chequered = true; M.Game.state = 'results'; } }
const lobby = async (R, stay = []) => { for (const M of R.M) if (!stay.includes(M) && M.s && !M.s.over && M.s.race) M.in(() => M.s.race.lobby()); await wait(400, null, beat(R)); };

let failed = 0; const say = (ok, name, text) => { if (!ok) failed++; console.log((ok ? 'ok   ' : 'FAIL ') + name.padEnd(12) + text); };
const T = {}, test = (name, f) => { T[name] = async () => { const bad = [], ck = (ok, what) => { if (!ok) bad.push(what); return ok; }; let text = ''; try { text = await f(ck); } catch (e) { bad.push(e.stack || String(e)); } say(!bad.length, name, bad.length ? bad.join('; ') : text); Q.length = 0; }; };
module.exports = { T, test, machine, wire, room, wait, ready, begin, finish, lobby, steps, beat, all, say, F1, U };

// ---------- stay together ----------
test('vote', async ck => {
  const R = room(['Host', 'Ann', 'Bob']), [H, a, b] = R.M, P = H.NP.P, q = M => M.NP.of(M.s); await wait(200, null, beat(R)); ck(R.host.players.size === 3, 'not all are in');
  ck(await ready(R), 'not ready: ' + R.host.wait()); ck(await begin(R), 'no race'); ck(R.host.state === 'racing', 'state ' + R.host.state); await wait(1000, null, steps(R)); ck(!q(H).vote, 'a vote during the race');
  finish(R); await lobby(R, [b]); const V = q(H).vote; ck(V && V.of.length === 4 && V.of[0][0] === TRACK && new Set(V.of.map(o => o[0])).size === 4, 'the vote: ' + JSON.stringify(V && V.of)); ck(q(a).vote && q(a).vote.n === V.n && JSON.stringify(q(a).vote.of) === JSON.stringify(V.of), 'the guest sees another vote');
  // votes: counted once each, the last one holds, nonsense is not
  const send = (M, m) => M.in(() => M.s.toHost('play', m)); send(a, ['vote', V.n, 2]); send(a, ['vote', V.n, 1]); send(a, ['vote', V.n + 1, 3]); send(a, ['vote', V.n, 4]); send(a, ['vote', V.n, -1]); send(a, ['vote', V.n, '1']); send(a, ['room', {}]); send(a, ['here', 9]); await wait(400, null, beat(R));
  ck(JSON.stringify(q(b).vote && q(b).vote.sum) === '[0,1,0,0]', 'votes ' + JSON.stringify(q(b).vote && q(b).vote.sum)); ck(R.host.dropped === 4, 'dropped ' + R.host.dropped);
  // Bob is still at the results: the vote waits for him, but not for ever
  await wait(P.vote * 1000 - 3000, null, beat(R)); ck(q(H).vote, 'over before its time'); b.in(() => b.s.race.lobby()); await wait(500, null, beat(R)); ck(q(H).vote && q(H).vote.end - T0 > 10000, 'no time left for who comes late'); send(b, ['vote', V.n, 1]); H.in(() => H.NP.cast(R.host, 0, V.n, 0));
  await wait(1500, () => !q(H).vote, beat(R)); ck(!q(H).vote && R.host.track.id === V.of[1][0], 'the winner is not the circuit: ' + R.host.track.id); await wait(30000, () => R.host.wait() === '', beat(R)); ck(R.host.wait() === '', 'who has voted is not ready: ' + R.host.wait()); ck(a.s.track.id === V.of[1][0] && q(a).told[0] === 'vote', 'the guest has not heard how it ended');
  // the host does not wait
  ck(await begin(R), 'no second race'); finish(R); await lobby(R); ck(q(H).vote, 'no second vote'); const n = R.host.track.n; send(a, ['vote', q(H).vote.n, 3]); await wait(300, null, beat(R)); H.in(() => H.NP.overrule(R.host, 'again')); await wait(600, null, beat(R)); ck(!q(H).vote && !q(a).vote && R.host.track.n === n, 'the rematch changed the circuit'); ck(R.host.players.get(1).ready && !R.host.players.get(2).ready, 'ready after a rematch'); b.in(() => b.s.mine({ ready: true })); await wait(300, null, beat(R));
  ck(await begin(R), 'no third race'); finish(R); H.in(() => H.NP.rematch(R.host)); await lobby(R); ck(!q(H).vote && q(b).told && q(b).told[0] === 'again', 'rematch from the results'); 
  await ready(R, null); ck(await begin(R), 'no fourth race'); finish(R); await lobby(R); H.in(() => R.host.pick(H.NP.of(R.host).vote.of[3][0])); await wait(800, null, beat(R)); ck(!q(H).vote && q(a).told[0] === 'host', 'the host chose, and the vote goes on');
  // nobody goes back by hand: the results leave by themselves
  await ready(R, null); ck(await begin(R), 'no fifth race'); finish(R); await wait(P.stay * 1000 + 3000, null, beat(R)); ck(R.S.every(s => s.state === 'lobby'), 'still at the results: ' + R.S.map(s => s.state)); ck(q(H).vote || q(H).told, 'no vote after it');
  // everybody else goes: no vote for one alone
  a.in(() => a.s.leave()); b.in(() => b.s.leave()); await wait(600, null, beat(R)); ck(!q(H).vote, 'a vote for one alone'); H.in(() => R.host.leave());
  return 'five races in one room: votes counted once each, false ones dropped, late ones waited for; the winner is the next circuit and who voted is ready; rematch and the host\'s own choice end it; results leave by themselves';
});
test('late', async ck => {
  const R = room(['Host', 'Ann']), [H, a] = R.M; await wait(200, null, beat(R)); ck(await ready(R), 'not ready'); ck(await begin(R), 'no race'); await wait(20000, null, steps(R));
  // Cat comes in while they race
  const c = machine('Cat'); R.M.push(c); R.join(c); await wait(600, null, steps(R)); ck(c.s.state !== 'joining' && R.host.players.size === 3, 'not let in: ' + c.s.state + ' ' + c.Net.last); ck(c.NP.of(c.s).on === 1, 'does not know of the race');
  await wait(60000, () => c.s.race, steps(R)); ck(c.s.race && c.s.race.o.watch && c.runs[0].spectate, 'not watching'); if (!c.s.race) return ''; ck(!Object.values(c.s.race.o.who).includes(2) && JSON.stringify(c.s.race.o.cars) === JSON.stringify(H.s.race.o.cars), 'another race');
  c.race = fakeRace(c, c.s.race); c.in(() => { c.s.race.loaded(c.race, null).then(() => {}, () => {}); }); const p = R.host.players.get(2), joins = () => (H.mail || []).filter(m => m.join === 2).length; await wait(3000, () => c.s.race.t0, steps(R)); ck(c.s.race.t0 && !p.racing && !joins(), 'told of the race before it has caught up');
  await wait(90000, () => joins(), steps(R)); await wait(200, null, steps(R)); ck(joins() === 1 && p.racing, 'never caught up: ' + c.s.race.err); ck(Math.abs(c.s.race.err) < 60, 'stands ' + c.s.race.err + ' steps off'); ck(H.said.length === 0 && !c.said.length, 'words about a car');
  // nothing but its place goes out from a watcher; a second start for the same race does not come
  ck(c.runs.length === 1, 'started twice'); c.in(() => c.s.toHost('play', ['here', c.s.rn])); await wait(300, null, steps(R)); ck(joins() === 1, 'joined twice');
  // back early, then the race ends: in the next one she drives
  c.in(() => c.s.race.lobby()); await wait(600, null, steps(R)); ck(c.s.state === 'lobby' && !p.racing && !p.away && H.mail.some(m => m.drop === 2), 'the race has not forgotten her'); await wait(2000, null, steps(R)); ck(c.runs.length === 1, 'back in the race against her will');
  finish(R); await lobby(R); ck(await ready(R, null), 'not ready: ' + R.host.wait()); ck(await begin(R), 'no next race'); ck(c.s.race && !c.s.race.o.watch && Object.values(R.host.race.o.who).includes(2), 'does not drive in the next race');
  // one who comes when the race is over by the time the circuit is ready
  const d = machine('Dan'); R.M.push(d); d.Game.netPrep = () => new Promise(() => {}); R.join(d); await wait(3000, null, steps(R)); finish(R); await lobby(R); ck(d.s.state === 'lobby' && !d.s.race && !R.host.players.get(3).away, 'late for the race and stuck');
  H.in(() => R.host.leave()); await wait(300, null, beat(R)); ck(R.M.slice(1).every(M => M.s.over && M.s.why === 'host'), 'the host left, and they do not know: ' + R.M.map(M => M.s.why + ' ' + M.s.state));
  return 'a guest comes in during a race, loads, catches up with it and is sent it from then on; goes back alone; drives in the next one; too late to watch: waits in the lobby';
});

if (require.main === module) (async () => {
  if (process.env.LIST) { console.log(Object.keys(T).join(' ')); return; }
  const names = process.argv.slice(2).filter(a => T[a]); fakeTime();
  for (const n of names.length ? names : Object.keys(T)) await T[n]();
  process.exit(failed ? 1 : 0);
})();
