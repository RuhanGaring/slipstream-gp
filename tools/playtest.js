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
const el = () => { const e = { style: {}, dataset: {}, children: [], className: '', textContent: '', kids: 0, appendChild: c => { e.children.push(c); c.up = e; return c; }, append: (...a) => a.forEach(c => e.children.push(c)), remove: () => { if (e.up) e.up.children = e.up.children.filter(c => c !== e); }, addEventListener: (k, f) => { e['on' + k] = f; }, classList: { add() {}, remove() {}, toggle() {} } }; Object.defineProperty(e, 'firstChild', { get: () => e.children[0] }); return e; };
G.document = { currentScript: { src: 'x/js/net.js?v=test' }, addEventListener() {}, hidden: false, hasFocus: () => true, querySelector: () => null, querySelectorAll: () => [], getElementById: () => el(), createElement: () => el(), body: null }; document.body = el();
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
  ck(JSON.stringify(b.NP.room(b.s).vote.of.map(o => o.by)) === '[[],[1],[],[]]', 'votes ' + JSON.stringify(b.NP.room(b.s).vote)); ck(R.host.dropped === 4, 'dropped ' + R.host.dropped);
  // Bob is still at the results: the vote waits for him, but not for ever
  await wait(P.vote * 1000 - 3000, null, beat(R)); ck(q(H).vote, 'over before its time'); b.in(() => b.s.race.lobby()); await wait(500, null, beat(R)); ck(q(H).vote && q(H).vote.end - T0 > 10000, 'no time left for who comes late'); send(b, ['vote', V.n, 1]); H.in(() => H.NP.cast(R.host, 0, V.n, 0));
  await wait(1500, () => !q(H).vote, beat(R)); ck(!q(H).vote && R.host.track.id === V.of[1][0], 'the winner is not the circuit: ' + R.host.track.id); await wait(30000, () => R.host.wait() === '', beat(R)); ck(R.host.wait() === '', 'who has voted is not ready: ' + R.host.wait()); ck(a.s.track.id === V.of[1][0] && q(a).told[0] === 'vote', 'the guest has not heard how it ended');
  // the host does not wait
  ck(await begin(R), 'no second race'); finish(R); await lobby(R); ck(q(H).vote, 'no second vote'); const n = R.host.track.n; send(a, ['vote', q(H).vote.n, 3]); await wait(300, null, beat(R)); H.in(() => H.NP.overrule(R.host, 'again')); await wait(600, null, beat(R)); ck(!q(H).vote && !q(a).vote && R.host.track.n === n, 'the rematch changed the circuit'); ck(R.host.players.get(1).ready && !R.host.players.get(2).ready, 'ready after a rematch'); b.in(() => b.s.mine({ ready: true })); await wait(300, null, beat(R));
  ck(await begin(R), 'no third race'); finish(R); H.in(() => H.NP.rematch(R.host)); await lobby(R); ck(!q(H).vote && q(b).told && q(b).told[0] === 'again', 'rematch from the results'); 
  await ready(R, null); ck(await begin(R), 'no fourth race'); finish(R); await lobby(R); H.in(() => R.host.pick(H.NP.of(R.host).vote.of[3][0])); await wait(800, null, beat(R)); ck(!q(H).vote && q(a).told[0] === 'host', 'the host chose, and the vote goes on');
  // nobody goes back by hand: the results leave by themselves
  await ready(R, null); ck(await begin(R), 'no fifth race'); finish(R); await wait(P.stay * 1000 + 3000, null, beat(R)); ck(R.S.every(s => s.state === 'lobby'), 'still at the results: ' + R.S.map(s => s.state)); ck(q(H).vote || q(H).told, 'no vote after it');
  // what the host changes shows until the guest says yes again
  H.in(() => R.host.setup({ laps: 5 })); await wait(300, null, beat(R)); ck(JSON.stringify(a.NP.changed(a.s)) === '{"laps":3}', 'changed: ' + JSON.stringify(a.NP.changed(a.s))); await ready(R, null); ck(JSON.stringify(a.NP.changed(a.s)) === '{}', 'still changed');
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

// ---------- a championship ----------
const row = (R, n) => { const C = R.M[0].NP.of(R.host).table; return C && C.rows.find(r => r[1] === n); };
const sees = M => M.NP.of(M.s).table, same = (R) => R.M.filter(M => M.s && !M.s.over).every(M => JSON.stringify(sees(M)) === JSON.stringify(sees(R.M[0])));
test('champ', async ck => {
  const R = room(['Host', 'Ann', 'Bob']), [H, a, b] = R.M; await wait(200, null, beat(R)); H.in(() => R.host.setup({ champ: 4, field: 6 })); ck(await ready(R), 'not ready'); ck(await begin(R), 'no race'); ck(sees(a) && sees(a).of === 4 && !sees(a).done, 'the guests know nothing of it');
  const who = R.host.race.o.who, car = id => +Object.keys(who).find(k => who[k] === id), ai = [0, 1, 2, 3, 4, 5].filter(k => who[k] == null);
  // Ann, an AI driver, the host, Bob ... : contacts and warnings as their machines tell them, and false ones
  const rn = R.host.rn; for (let i = 0; i < 3; i++) a.s.link.event(['r', rn, ['imp', car(1), car(0), 100, 120, 5, 5]]); for (let i = 0; i < 9; i++) b.s.link.event(['r', rn, ['imp', car(1), car(0), 100, 120, 5, 5]]); b.s.link.event(['r', rn, ['car', car(2), 'S', 0, 0, 1, 0, 0, 0, 0, [0, 0, 0, 0], 50, 'S', 0, 2]]); H.s.race.out({ ev: [[-1, ['imp', car(0), car(1), 1, 2, 3, 4]], [-1, ['imp', car(0), car(1), 1, 2, 3, 4]]] });
  await wait(300, null, steps(R)); const o1 = [car(1), ai[0], car(0), car(2), ai[1], ai[2]];
  for (const M of R.M) { M.race.fastest = { car: M.race.cars[car(1)], t: 80 }; M.race.cars[car(1)].bestLap = 80; M.race.cars.forEach((c, i) => { c.gridPos = i + 1; }); M.race.cars[ai[2]].retired = true; }
  const ends = async order => { finish(R, order); if (R.first) R.first(); steps(R)(); await wait(300, null, steps(R)); };
  R.first = () => { for (const M of R.M) if (M.race) { const c = M.race.cars[ai[2]]; c.finished = false; } }; await ends(o1); R.first = null;
  ck(JSON.stringify(['Ann', 'Host', 'Bob'].map(n => (row(R, n) || [])[4])) === '[25,15,12]', 'points ' + JSON.stringify(sees(H))); ck(sees(H).rows.filter(r => !r[6]).map(r => r[4]).join() === '18,10,0', 'the AI drivers: ' + sees(H).rows.filter(r => !r[6]).map(r => r[4])); ck(same(R), 'not the same table for all');
  const A = b.NP.room(b.s).after; ck(A && A.fast.name === 'Ann' && A.fast.time === 80 && A.clean.name === 'Bob' && A.clean.n === 1 && A.clean.id === 2 && A.rows.length === 6 && A.rows[1].gap === 1 && A.rows[5].out && A.rows[0].pts === 25, 'the race told: ' + JSON.stringify(A)); { const C = b.NP.room(b.s).champ; ck(C.live && C.rounds.length === 1 && C.rounds[0].winner === 'Ann' && C.rows[0].add === 25 && C.rows[0].was === 0, 'the table told: ' + JSON.stringify(C)); } ck(H.race.result[0].points === 25 && a.race.result[0].points === 25, 'points on the results');
  ck(JSON.stringify(JSON.parse(a.ls.getItem('slip_net_wins'))['@bob'].slice(0, 2)) === '[1,0]' && JSON.stringify(JSON.parse(b.ls.getItem('slip_net_wins'))['@ann'].slice(0, 2)) === '[0,1]', 'the book of wins');
  await lobby(R); ck(H.NP.ui.fixed(R.host, 'champ') && H.NP.ui.about(R.host, R.host.players.get(1)) === 'They lead 1 to 0', 'about Ann: ' + H.NP.ui.about(R.host, R.host.players.get(1)));
  // Bob's connection dies in the second race; the AI drives his car on and it scores for him; he comes back and has his points
  H.in(() => H.NP.overrule(R.host, 'again')); ck(await ready(R, null), 'not ready 2: ' + R.host.wait()); ck(await begin(R), 'no race 2'); const w2 = R.host.race.o.who, c2 = id => +Object.keys(w2).find(k => w2[k] === id), bobs = c2(2);
  b.dh.dark = b.d.dark = true; await wait(3000, null, steps(R)); const old = b.s; b.load(); b.Game.net = null; b.Game.state = 'menu'; R.join(b, 'Bobby'); await wait(3000, null, steps(R)); ck(R.host.players.size === 3 && b.s.state !== 'joining', 'the old connection is still in the way: ' + R.host.players.size); ck((row(R, 'Bobby') || [])[4] === 12, 'back, but without his points: ' + JSON.stringify(sees(H).rows.filter(r => r[6])));
  if (b.s.race) { b.race = fakeRace(b, b.s.race); b.s.race.loaded(b.race, null).then(() => {}, () => {}); }
  finish(R, [bobs, ...[0, 1, 2, 3, 4, 5].filter(k => k !== bobs)]); await wait(400, null, steps(R)); ck((row(R, 'Bobby') || row(R, 'Bob') || [])[4] === 37, 'the car the AI drove on: ' + JSON.stringify(sees(H).rows)); ck(sees(H).rows.filter(r => r[6]).length === 3, 'he is there twice'); await lobby(R); ck(same(R), 'not the same table for all (2)'); void old;
  // somebody with a key that is not theirs, and one with no sense in it
  const z = machine('Zoe'); R.M.push(z); R.join(z); await wait(500, null, beat(R)); for (const k of ['a'.repeat(16), 'x', 7, null, '<b>aaaaaaaaaaaaaa', {}]) z.s.toHost('play', ['claim', k]); await wait(5000, null, beat(R)); ck(!row(R, 'Zoe') && R.host.players.get(3).key, 'points from nowhere');
  // the same key while its owner is here (a second window): ignored
  const key = JSON.parse(a.ls.getItem('slip_net_keys')); z.s.toHost('play', ['claim', Object.values(key)[0][0]]); await wait(6000, null, beat(R)); ck(R.host.players.get(1) && !a.s.over && R.host.players.get(1).key === Object.values(key)[0][0], 'Ann was thrown out by a copy of her key'); z.in(() => z.s.leave()); await wait(300, null, beat(R));
  // the host's page is reloaded: the same championship, the same room, everybody's points
  const was = JSON.stringify(sees(H).rows.map(r => r.slice(2))), code = 'ABC234'; R.host.cloud = { code, key: 'k'.repeat(24), state: 'open', n: 0, asked: new Set(), tok: 10, tokT: 0 }; await wait(400, null, beat(R)); R.host.leave(); await wait(400, null, beat(R)); ck(a.s.over && a.s.why === 'host', 'the guests have not noticed'); H.load(); const S = H.NP.saved(); ck(S && S.champ.done === 2 && S.code === code, 'nothing kept');
  if (S) { H.s = R.host = H.NP.resume({ name: 'Host', team: 0, driver: 0 }); ck(R.host.cloud.code === code && R.host.set.champ === 4 && R.host.set.field === 6, 'another room'); for (const M of [a, b]) { M.Game.net = null; M.Game.state = 'menu'; R.join(M); } await wait(800, null, beat(R)); ck(JSON.stringify(sees(H).rows.map(r => r.slice(2))) === was, 'not the same points: ' + JSON.stringify(sees(H).rows) + ' ' + was); ck(sees(H).rows.filter(r => r[0] >= 0).length === 3, 'who is who: ' + JSON.stringify(sees(H).rows.map(r => r[0]))); }
  // the last two races, and the end of it
  for (const k of [3, 4]) { ck(await ready(R, k === 3 ? TRACK : null), `not ready ${k}: ` + R.host.wait()); ck(await begin(R), 'no race ' + k); const w = R.host.race.o.who; finish(R, [0, 1, 2, 3, 4, 5].sort((x, y) => (w[y] === 0) - (w[x] === 0) || x - y)); await wait(400, null, steps(R)); await lobby(R); H.in(() => H.NP.overrule(R.host, 'again')); await wait(300, null, beat(R)); }
  ck(sees(H).done === 4 && sees(a).done === 4 && row(R, 'Host')[4] >= 65, 'the end: ' + JSON.stringify(sees(H))); ck(!H.ls.getItem('slip_net_room') && !H.NP.ui.on(R.host), 'still going'); await wait(200, null, beat(R));
  ck(await ready(R, null), 'not ready after it'); ck(await begin(R), 'no race after it'); ck(sees(b).done === 0 && !sees(b).rows.length && !b.NP.room(b.s).after, 'the next championship does not begin at nought'); H.in(() => R.host.leave());
  return 'four races: people and AI drivers score by place; a lost guest is back with his points, the AI scored for him meanwhile; false and copied keys do nothing; the host reloads the page and goes on with the same room code; awards, wins against friends and the end agree on all machines';
});
test('false', async ck => {
  // a host who sends nonsense in this file's messages: nothing of it is taken, nothing breaks
  const R = room(['Host', 'Ann']), [H, a] = R.M; await wait(300, null, beat(R)); const J = [0, -1, 0.5, 1e9, null, undefined, true, '', 'x', '<b>x</b>', [], {}, [[]], 'a'.repeat(300), { of: 3 }, NaN], kinds = ['room', 'champ', 'after', 'key', 'vote', 'claim', '__proto__', 'constructor']; const r = U.rng(9), j = () => J[Math.floor(r() * J.length)]; let n = 0;
  const good = JSON.stringify([a.NP.of(a.s).vote, sees(a)]); for (let i = 0; i < 4000; i++) { const k = kinds[Math.floor(r() * kinds.length)], m = [k, r() < 0.5 ? j() : { on: j(), vote: r() < 0.5 ? { n: j(), of: [[j(), j()]], ms: j(), got: [j()] } : j(), told: j(), of: 3, done: j(), rows: [[j(), j(), j(), j(), j(), j(), j()]], fast: j(), gain: [j(), j()], clean: j() }]; if (r() < 0.3) m.push(j()); n++; const d = a.s.dropped; a.d.onevent(JSON.stringify(['x', 'play', m])); if (a.s.dropped === d) R.taken = (R.taken || 0) + 1; }
  a.d.onevent(JSON.stringify(['x', 'play', ['champ', { of: 3, done: 1, rows: [[1, '<img src=x>', 0, 0, 25, 1, 1, 0, 25], [-1, 'x', 98, 0, 1, 0, 0, 0, 0]], rounds: [['<b>', '<i>']] }]])); ck(sees(a).rows.length === 1 && !/[<>=]/.test(sees(a).rows[0][1]), 'markup or a team that is not there: ' + JSON.stringify(sees(a))); a.NP.ui.sig(a.s); a.NP.ui.side(a.s); a.NP.room(a.s); void good;
  for (let i = 0; i < 1500; i++) { R.host.fromGuest(R.host.players.get(1) || { tok: 0 }, JSON.stringify(['x', 'play', [kinds[Math.floor(r() * kinds.length)], j(), j()]])); await wait(20); } ck(!H.NP.of(R.host).vote && R.host.players.size === 2, 'the host took something'); H.in(() => R.host.leave());
  return `${n} false messages from a host, ${n - (R.taken || 0)} dropped unread, the rest harmless; 1500 from a guest: the room is as it was`;
});

// ---------- quick messages, and watching when the own race is over ----------
test('say', async ck => {
  const R = room(['Host', 'Ann', 'Bob']), [H, a, b] = R.M, said = (M, id) => M.NP.said(M.s, id); await wait(300, null, beat(R));
  a.NP.say(a.s, 3); await wait(200, null, beat(R)); ck(said(H, 1) === 'Nice move' && said(b, 1) === 'Nice move' && said(a, 1) === 'Nice move', 'not heard'); await wait(8000, null, beat(R)); ck(!said(b, 1), 'it stands for ever');
  // no words of one's own, no other's name, and not without end
  const n0 = R.host.dropped; for (const m of [['say', 'hello'], ['say', 8], ['say', -1], ['say', 1.5], ['say', 1, 'text'], ['say', 2, 3], ['say']]) a.s.toHost('play', m); await wait(200, null, beat(R)); ck(R.host.dropped === n0 + 7 && !said(b, 1), 'words of one\'s own'); let got = 0; const f = b.d.onevent; b.d.onevent = t => { if (/"say"/.test(t)) got++; f(t); }; for (let i = 0; i < 100; i++) a.s.toHost('play', ['say', i % 8]); await wait(300, null, beat(R)); ck(got > 0 && got <= 4, 'a hundred at once: ' + got); got = 0; for (let i = 0; i < 100; i++) { a.s.toHost('play', ['say', 1]); await wait(100, null, beat(R)); } ck(got >= 3 && got <= 6, 'ten seconds of it: ' + got); ck(a.s.over === false, 'thrown out');
  let k = 0; await wait(9000, null, beat(R)); for (let i = 0; i < 9; i++) if (b.NP.say(b.s, 0)) k++; ck(k === 3, 'the own page lets through ' + k);
  await wait(9000, null, beat(R)); b.NP.mute(b.s, 1); a.NP.say(a.s, 6); await wait(300, null, beat(R)); ck(!said(b, 1) && said(H, 1) === 'Thanks' && b.NP.muted(b.s, 1) && !b.NP.saidLog(b.s).some(m => m.id === 1), 'muted, and heard all the same'); b.NP.mute(b.s, 1);
  // in the race: B and a number; the arrows and Enter; over the tag of the one who said it; a gamepad
  await wait(9000, null, beat(R)); ck(await ready(R), 'not ready'); ck(await begin(R), 'no race'); await wait(1000, null, steps(R)); const N = a.s.race; ck(!N.key('Digit2') && !N.key('KeyW') && N.key('KeyB') && N.key('Digit2') && !N.key('Digit3'), 'the keys'); await wait(200, null, steps(R)); ck(b.said.includes('ANN|blue|SORRY|3') && H.said.includes('ANN|blue|SORRY|3'), 'not told in the race: ' + b.said);
  let drawn = []; const ctx = { measureText: t => ({ width: t.length * 6 }), fillRect() {}, fillText: t => drawn.push(t) }, who = b.s.race.o.who, car = id => b.race.cars[+Object.keys(who).find(q => who[q] === id)]; b.s.race.tag(ctx, car(1), 100, 100); b.s.race.tag(ctx, car(2), 100, 100); b.s.race.tag(ctx, b.race.cars[7], 100, 100); ck(drawn.join() === 'Sorry', 'at the tags: ' + drawn);
  const press = (...v) => i => v.includes(i); await wait(9000, null, steps(R)); b.s.race.pad(press(15), false); b.s.race.pad(press(15), false); b.s.race.pad(press(15), false); ck(!b.s.race.pad(press(13), false), 'the pad'); await wait(300, null, steps(R)); ck(said(H, 2) === 'My fault', 'from the pad: ' + said(H, 2)); ck(!b.s.race.pad(press(14), true) && b.s.race.pad(press(2), true) && b.s.race.pad(press(1), true), 'the pad while watching');
  // home: five seconds, then the others can be watched; the results give the page back
  const V = { on: 0, stop: () => { V.on = 0; }, start: (k, r, o) => { V.on = 1; V.o = o; }, key() {} }; a.F1.Viewer = V; const me = a.race.player; me.finished = true; await wait(4000, null, steps(R)); ck(!a.Game.spectate, 'too soon'); await wait(1500, null, steps(R)); ck(a.Game.spectate && V.on && a.s.race.o.who[V.o.focusId] != null && V.o.focusId !== me.id, 'not watching: ' + JSON.stringify(V)); ck(!b.Game.spectate, 'the others as well');
  finish(R); for (const M of R.M) M.Game.state = 'race'; steps(R)(); ck(!a.Game.spectate && !V.on, 'still watching at the results'); await wait(300, null, steps(R)); H.in(() => R.host.leave());
  return 'messages go out as numbers from a list of 8; anything else is dropped, a hundred at once come through as 4 at most; muting; keys, gamepad and name tag in the race; watching 5 s after the own finish, and the driver\'s page again for the results';
});

if (require.main === module) (async () => {
  if (process.env.LIST) { console.log(Object.keys(T).join(' ')); return; }
  const names = process.argv.slice(2).filter(a => T[a]); fakeTime();
  for (const n of names.length ? names : Object.keys(T)) await T[n]();
  process.exit(failed ? 1 : 0);
})();
