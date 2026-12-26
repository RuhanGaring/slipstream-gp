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
  const M = { name, ls: keep(), ss: keep(), runs: [], said: [], on: {}, F1: Object.create(F1) }, W = Object.create(G); W.F1 = M.F1; W.addEventListener = (k, f) => { M.on[k] = f; }; W.localStorage = M.ls; W.sessionStorage = M.ss;
  M.F1.SimWorker = { Link: {} }; M.F1.UI = { go() {} }; M.F1.HUD = { message: (...a) => M.said.push(a.join('|')) };
  M.Game = M.F1.Game = { state: 'menu', settings: {}, netBeat() {}, launchStop() {}, netPrep: async () => true, netPrepStop() {}, launchNet: o => { M.runs.push(o); M.Game.net = o.net; M.Game.state = 'race'; }, eyes: on => { M.Game.spectate = on; }, quitToMenu() { const R = M.Game.net; M.Game.net = null; M.Game.state = 'menu'; if (R) R.left(); } };
  M.load = () => { M.F1.Net = M.F1.NetPlay = undefined; for (const f of ['netrules.js', 'netset.js', 'netprint.js', 'netsame.js', 'net.js', 'netplay.js', 'networds.js', 'netchat.js']) vm.runInThisContext('(function (window, localStorage, sessionStorage) {' + src(f) + '\n})', { filename: f })(W, M.ls, M.ss); { const Q = M.F1.NetPrint, of = Q.of; Q.of = r => (r.cfg ? of(r) : M.odd || {}); } M.Net = M.F1.Net; M.NP = M.F1.NetPlay; M.Net.Check.of = async id => ({ state: 'ok', print: 'p-' + id }); };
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
  const H = R.M[0]; if (!o.next && !H.in(() => R.host.start())) return false; await wait(200, null, beat(R));
  for (const M of R.M) if (M.s && !M.s.over && M.s.race && !M.s.race.race) { const r = fakeRace(M, M.s.race); M.race = r; M.in(() => { M.s.race.loaded(r, null).then(() => {}, () => {}); }); }
  await wait(5000, () => all(R, s => !s.race || s.race.t0), beat(R)); await wait(1200, null, beat(R)); return !!R.host.race.t0;
}
const steps = R => () => { for (const M of R.M) { const s = M.s; if (!s || s.over || !s.race || !s.race.t0 || s.race.over) continue; M.in(() => { const X = s.race; M.acc = (M.acc || 0) + X.due(M.acc || 0); const n = Math.min(240, Math.floor(M.acc / DT)); M.acc -= n * DT; X.asked(n); }); } beat(R)(); };
// everybody is home, in this order of cars; then back to the lobby, all but those in stay
function finish(R, order) { for (const M of R.M) { const r = M.race; if (!r || r.done || !M.s || M.s.over) continue; const L = order || r.cars.map(c => c.id); r.result = L.map((i, k) => Object.assign(r.cars[i], { pos: k + 1, finished: true, finishTime: 100 + k })); r.done = r.chequered = true; M.Game.state = 'results'; } }
const lobby = async (R, stay = []) => { for (const M of R.M) if (!stay.includes(M) && M.s && !M.s.over && M.s.race) M.in(() => M.s.race.lobby()); await wait(400, null, beat(R)); };

let failed = 0; const say = (ok, name, text) => { if (!ok) failed++; console.log((ok ? 'ok   ' : 'FAIL ') + name.padEnd(12) + text); };
const T = {}, test = (name, f) => { T[name] = async () => { const bad = [], ck = (ok, what) => { if (!ok) bad.push(what); return ok; }; let text = ''; try { text = await f(ck); } catch (e) { bad.push(e.stack || String(e)); } say(!bad.length, name, bad.length ? bad.join('; ') : text); Q.length = 0; }; };
module.exports = { T, test, fakeTime, clear: () => { Q.length = 0; }, machine, wire, room, wait, ready, begin, finish, lobby, steps, beat, all, say, F1, U };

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
// every person has a code of their own on the timing board, the same on all machines and in every race of a room
test('codes', async ck => {
  const NS = F1.NetSim, ai = new Set(F1.Data.TEAMS.flatMap(t => t.drivers.map(d => d[2]))), names = ['Player One', 'Player Two', 'Player Three', 'Al', 'Ruiz', '\u674e', 'Zo\u00eb'], R = room(names), [H, a] = R.M; await wait(400, null, beat(R));
  const read = (M, net) => { const o = { net, phys: 'classic' }; if (!net) { M.s.race.cfg(o); ck(o.phys === 'v2', 'a player\'s own physics model in the race'); } const race = F1.Race.create({ track: TRACK, mode: 'sim', laps: 3, difficulty: 3, seed: 3, net: o.net }), out = {}; for (const k in o.net.who) { const c = race.cars[k]; out[c.driver.last] = c.driver.code; ck(race.net.man(c) && race.net.label(c) === c.driver.last.toUpperCase(), 'not a person: ' + c.driver.last); } race.cars.forEach((c, i) => { if (!(i in o.net.who)) ck(!race.net.man(c) && ai.has(c.driver.code), 'an AI driver with ' + c.driver.code); }); ck(new Set(race.cars.map(c => c.driver.code)).size === race.cars.length, 'two cars with one code: ' + race.cars.map(c => c.driver.code)); return out; };
  const S = JSON.stringify; ck(await ready(R), 'not ready: ' + R.host.wait()); ck(await begin(R), 'no race'); const one = read(H); for (const M of R.M) ck(S(read(M)) === S(one), M.name + ' sees ' + S(read(M)));
  ck(one['Player One'] === 'PLA' && one['Player Two'] === 'PLT' && Object.values(one).every(c => NS.isCode(c) && !ai.has(c)), 'codes ' + S(one)); finish(R); await lobby(R); H.in(() => H.NP.overrule(R.host, 'again')); await wait(300, null, beat(R));
  // one goes, one comes back, somebody new: nobody's code changes, and none is given a second time
  a.in(() => a.s.leave()); await wait(600, null, beat(R)); R.M.splice(1, 1); const n = machine('Player Tom'); R.M.push(n); R.join(n); await wait(400, null, beat(R)); R.M.push(a); R.join(a); await wait(400, null, beat(R));
  ck(await ready(R, null), 'not ready again: ' + R.host.wait()); ck(await begin(R), 'no second race'); const two = read(H); ck(S(read(a)) === S(two) && S(read(n)) === S(two), 'another table'); for (const k in one) ck(two[k] === one[k], k + ' was ' + one[k] + ', is ' + two[k]); ck(!Object.values(one).includes(two['Player Tom']), 'a code twice: ' + S(two));
  // false codes from a host: never shown, a code is worked out instead
  const q = {}; H.s.race.cfg(q); const o = Object.assign({}, q.net), bad = ['RUI', '<b>', 'PLA', 'PLA', 7, 'pla', 'ABCD']; o.codes = {}; Object.keys(o.who).forEach((k, i) => { o.codes[k] = bad[i % bad.length]; }); read(a, o);
  const used = new Set(); for (let i = 0; i < 40; i++) { const c = NS.codeFor('Player', used); ck(!used.has(c) && NS.isCode(c), 'code ' + c); used.add(c); } H.in(() => R.host.leave());
  return S(one).replace(/"/g, '') + ', the same on ' + names.length + ' machines and after leaving and coming back; false ones replaced';
});
// who came in on the way in a qualifying, or lost the connection: a lap the host has seen counts if they are back and ready
// with the others; without one, or not ready, they start from the very back; nobody waits for them, and nobody drives again
test('tail', async ck => {
  const S = JSON.stringify, R = room(['Host', 'Ann', 'Bob', 'Cid', 'Eve']), [H, a, b, c, e] = R.M, on = () => all(R, s => s.race && !s.race.o.q); for (const M of R.M) M.Game.qualiTimes = () => []; await wait(300, null, beat(R));
  H.in(() => R.host.setup({ quali: 5, field: 8 })); ck(await ready(R), 'not ready: ' + R.host.wait()); ck(await begin(R), 'no qualifying'); const o1 = R.host.race.o, car = (n, r) => r.cars[+Object.keys(o1.names).find(k => o1.names[k] === n)];
  // Ann has the best time of all and Cid the next, Eve has none; all three lose the connection and are back before the end. Dan comes in for the first time
  for (const M of [H, b]) { car('Ann', M.race).bestLap = 79; car('Cid', M.race).bestLap = 79.5; car('Bob', M.race).bestLap = 80; car('Host', M.race).bestLap = 81; } const lost = [a, c, e], id0 = lost.map(M => M.s.me); for (const M of lost) { M.d.dark = M.dh.dark = true; M.in(() => M.s.end('lost')); } await wait(16000, () => R.host.players.size === 2, steps(R)); ck(R.host.players.size === 2, 'the lost ones are still there'); for (const M of lost) { M.race = null; R.join(M); } const d = machine('Dan'); d.Game.qualiTimes = () => []; R.M.push(d); R.join(d); await wait(6000, () => [a, c, e, d].every(M => M.s.trk === 'ok'), beat(R)); await wait(1500, null, steps(R));
  // (back, and in the lobby: no lap for them, the qualifying is not theirs any more)
  for (const M of [...lost, d]) ck(!M.s.race || M.s.race.o.watch, M.name + ' drives in the qualifying again'); ck(!Object.values(R.host.race.o.who).some(i => lost.some(M => M.s.me === i)) || id0.some((i, k) => i === lost[k].s.me), 'their cars are theirs again');
  finish(R, ['Ann', 'Cid', 'Bob', 'Host', 'Eve'].map(n => car(n, H.race).id)); await wait(9000, on, steps(R)); const o = R.host.race.o, g = o.grid.map(k => (o.who[k] != null ? o.names[k] : 'AI')); ck(on(), 'no race: ' + R.M.map(M => M.s.state)); ck(g.slice(0, 6).join() === 'Ann,Cid,Bob,Host,AI,AI' && S(g.slice(6).sort()) === '["Dan","Eve"]', 'the grid ' + S(g)); ck(o.best.filter(x => x > 0).length === 4, 'their times ' + S(o.best));
  // Bob is slow, and is waited for; Cid and Dan never get ready, and are not: Cid's car goes to the back on every machine. Eve's connection
  // breaks again, which nobody has been told of yet: not waited for either
  const load = M => { const r = fakeRace(M, M.s.race); M.race = r; r.net.grid = x => { M.grid = x.slice(); }; M.in(() => { M.s.race.loaded(r, null).then(() => {}, () => {}); }); }, t0 = T0; load(H); load(a); e.d.dark = e.dh.dark = true; await wait(H.Net.CFG.GRID + 4000, null, beat(R)); ck(!R.host.race.t0, 'the race begins without Bob'); const t1 = T0; load(b); await wait(9000, () => R.host.race.t0, beat(R)); ck(R.host.race.t0, 'the race waits for Cid, Dan or Eve'); const t2 = T0 - t1; await wait(1500, null, beat(R));
  ck(a.s.race && a.s.race.t0 && b.s.race.t0, 'not all of the others drive'); for (const M of [c, d]) ck(!M.s.over && M.s.state === 'lobby' && !M.s.race, M.name + ' is not in the lobby: ' + M.s.state);
  const g2 = [H, a, b].map(M => (M.grid || []).map(k => (o.who[k] != null ? o.names[k] : 'AI')).join(', ')); ck(g2.every(x => x === g2[0] && /^Ann, Bob, Host, AI, AI, .*Cid.*/.test(x)), 'the grid without Cid: ' + S(g2)); H.in(() => R.host.leave());
  return `the grid ${g.join(', ')}: Ann and Cid keep their laps, Eve had none; Bob is waited for, ${((t1 - t0) / 1000).toFixed(1)} s, Cid, Dan and the silent Eve are not: the race begins ${(t2 / 1000).toFixed(1)} s after Bob is there (Eve has been silent for 15 s then), with ${g2[0]} on all machines, and the first two are in the lobby`;
});
// qualifying, and what a room makes of it: the grid, who is in the race after it, and that no qualifying counts as a race
test('quali', async ck => {
  const S = JSON.stringify, R = room(['Host', 'Ann', 'Bob', 'Cid']), [H, a, b, c] = R.M, AI = F1.Data.TEAMS.flatMap((t, i) => t.drivers.map((d, k) => [i, k, 80 + i + k * 0.5])), shown = new Map();
  for (const M of R.M) { M.Game.qualiTimes = () => AI; M.NP.show({ grid: (s, g) => { if (!shown.has(M)) shown.set(M, []); shown.get(M).push(g); } }); } await wait(300, null, beat(R));
  H.in(() => R.host.setup({ quali: 1, field: 8, champ: 3 })); ck(await ready(R), 'not ready: ' + R.host.wait()); ck(await begin(R), 'no qualifying'); const o1 = R.host.race.o; ck(o1.q === 1 && o1.cars.length === 4 && a.s.race.o.q === 1 && !o1.best, 'the qualifying: ' + S(o1.cars)); for (const M of R.M) { const k = {}; M.s.race.cfg(k); ck(k.net.rules.k === 'quali' && k.net.rules.n === 1 && k.net.ghost, M.name + ' has the rules ' + S(k.net.rules)); }
  await wait(300, null, steps(R)); ck(H.NP.of(R.host).ai.length === AI.length && a.NP.of(a.s).ai && a.NP.of(a.s).ai.length === 4, 'the AI drivers\' times: ' + S(a.NP.of(a.s).ai));
  // somebody comes late, somebody goes; Host 81.2, Ann the same but earlier, Bob none, Cid (gone) 79
  const d = machine('Dan'); d.Game.qualiTimes = () => AI; R.M.push(d); R.join(d); await wait(6000, () => d.s.trk === 'ok', beat(R)); const car = (n, r) => r.cars[+Object.keys(o1.names).find(k => o1.names[k] === n)];
  c.in(() => c.s.leave()); await wait(500, null, steps(R)); const ids = r => ['Cid', 'Ann', 'Host', 'Bob'].map(n => car(n, r).id); for (const M of [H, a, b]) { car('Host', M.race).bestLap = 81.2004; car('Ann', M.race).bestLap = 81.2; car('Cid', M.race).bestLap = 79; }
  // (the boards count as the strip does: everybody who will be on the grid; and the loading page says what this session is)
  for (const M of [H, a, b]) { M.race.green = true; M.race.startTime = 5; M.race.time = 1000; const r = M.s.race, P = r.places(), Q = M.NP.quali(M.s), at = n => P.at.get(car(n, M.race).id); ck(P && P.n === Q.rows.length && P.n > 4 && at('Ann') < at('Host') && at(M.name) === Q.me + 1, M.name + ' counts ' + S(P && [P.n, [...P.at], Q.me])); ck(S(r.span) === '["1","LAP OF QUALIFYING"]', 'the loading page says ' + S(r.span)); if (M.race.player.bestLap > 0) ck(r.word(M.race).endsWith(', P' + (Q.me + 1)), 'the last word: ' + r.word(M.race)); }
  finish(R, ids(H.race)); const t0 = T0; await wait(9000, () => R.host.race && !R.host.race.o.q && all(R, s => s.race && !s.race.o.q), steps(R)); const o2 = R.host.race.o, name = o => o.grid.map(k => (o.who[k] != null ? o.names[k] : 'AI ' + o.best[k])); ck(!o2.q && o2.cars.length === 8, 'no race after it: ' + S(o2)); const g = name(o2);
  ck(R.host.state === 'loading' && !H.NP.of(R.host).champ?.done, 'state ' + R.host.state); ck(g.indexOf('Ann') < g.indexOf('Host') && g[g.length - 2] === 'Bob' && g[g.length - 1] === 'Dan' && !g.includes('Cid') && o2.best.filter(x => x > 0).length === 6, 'the grid ' + S(g)); const T1 = o2.grid.map(k => o2.best[k] || 1e9); ck(T1.every((t, k) => !k || t >= T1[k - 1]), 'times ' + T1);
  for (const M of [a, b, d]) ck(M.s.race && S(M.s.race.o.grid) === S(o2.grid) && S(M.s.race.o.best) === S(o2.best), M.name + ' has another grid'); ck(!d.s.race.o.watch, 'who came late only watches the race');
  ck(await begin(R, { next: true }) || true, ''); await wait(9000, () => all(R, s => s.race && s.race.t0), beat(R)); ck(all(R, s => s.race && s.race.t0), 'the race does not begin'); ck(T0 - t0 >= H.Net.CFG.GRID, 'the grid was there for ' + (T0 - t0) + ' ms'); await wait(1500, null, beat(R)); const V = shown.get(a); ck(V && V[0].rows.length === 8 && V[0].rows[V[0].me === undefined ? 0 : 0].pos === 1 && V[V.length - 1] === null, 'the grid on the screen: ' + S(V && V[V.length - 1]));
  // the race counts, once; the pole is told
  finish(R); await wait(400, null, steps(R)); await lobby(R); const A = a.NP.room(a.s).after, C = a.NP.room(a.s).champ; ck(A && A.pole === (g[0].startsWith('AI') ? A.pole : g[0]) && A.pole, 'the pole: ' + S(A && A.pole)); ck(A.track === F1.Tracks.byId(o2.track).name && A.track !== o2.track && a.NP.room(a.s).champ.rounds[0].track === A.track, 'the circuit\'s name: ' + A.track); ck(C && C.done === 1, 'the championship: ' + S(C && C.done));
  // the host goes back in the middle of a qualifying: everybody is in the lobby or out, no race follows
  H.in(() => H.NP.overrule(R.host, 'again')); await wait(300, null, beat(R)); ck(await ready(R, null), 'not ready again: ' + R.host.wait()); ck(await begin(R) && R.host.race.o.q === 1, 'no second qualifying'); for (const M of [a, b, d]) M.in(() => M.s.race.lobby()); await wait(300, null, steps(R));
  finish(R); await wait(6000, () => R.host.race && !R.host.race.o.q, steps(R)); ck(R.host.race && !R.host.race.o.q && Object.keys(R.host.race.o.who).length === 1 && all(R, s => s.host || s.state === 'lobby'), 'the host alone after a qualifying: ' + S(R.host.race && R.host.race.o.who)); H.in(() => R.host.leave());
  return 'one lap, then the race: ' + g.join(', ') + '; equal times by who was first; who left is out, who came late stands last; the same grid on all; it counts for no points, the race once';
});
// ready-made sets and one's own: whole sets go in, a championship under way keeps its kind and its races
test('sets', async ck => {
  const S = JSON.stringify, R = room(['Host', 'Ann']), [H, a] = R.M, NS2 = H.F1.NetSet, sees = () => S(a.s.set) === S(R.host.set), on = () => H.NP.sets(R.host).filter(x => x.on).map(x => x.id).join(); await wait(200, null, beat(R)); ck(on() === 'quick', 'the usual set is ' + on());
  for (const r of NS2.READY) { const c = NS2.clean(r.set); for (const k in r.set) ck(c[k] === r.set[k], `${r.id}: ${k} does not fit, it is ${c[k]}`); H.in(() => H.NP.useSet(R.host, r.id)); await wait(300, null, beat(R)); ck(on() === r.id && sees(), `${r.id}: ${on()}, the guest ${sees()}`); }
  H.in(() => { H.NP.useSet(R.host, 'clean'); R.host.setup({ laps: 10 }); H.NP.keepSet(R.host, 2); H.NP.useSet(R.host, 'quick'); }); const L = H.NP.sets(R.host); ck(L.length === 8 && L[6].own && !L[6].empty && L[5].empty && /10 laps/.test(L[6].say), 'own sets: ' + S(L.slice(5))); ck(!H.in(() => H.NP.useSet(R.host, 'own1')) && H.in(() => H.NP.useSet(R.host, 'own2')) && R.host.set.laps === 10 && R.host.set.same === 'on', 'own set 2: ' + S(R.host.set));
  H.ls.setItem('slip_net_sets', '[{"laps":"x","kind":"<b>"},7]'); ck(S(H.NP.sets(R.host).slice(5).map(x => x.empty)) === '[false,true,true]' && H.in(() => H.NP.useSet(R.host, 'own1')) && R.host.set.laps === 3, 'a spoilt set'); ck(!a.in(() => a.NP.useSet(a.s, 'chaos')), 'a guest sets the rules');
  H.in(() => R.host.setup({ champ: 3, field: 4 })); ck(await ready(R), 'not ready: ' + R.host.wait()); ck(await begin(R), 'no race'); finish(R); await wait(400, null, steps(R)); await lobby(R); H.in(() => H.NP.useSet(R.host, 'sprint')); ck(R.host.set.champ === 3 && R.host.set.quali === 1 && R.host.set.laps === 5, 'in a championship: ' + S(R.host.set)); H.in(() => R.host.leave());
  return NS2.READY.map(r => r.name).join(', ') + ' fit as they are, reach the guests and can be changed; own sets are kept, a spoilt one does no harm; a championship keeps its length';
});
// the starting order by rule: the last race and the championship from the back, by lot; and nobody but the players
test('order', async ck => {
  const S = JSON.stringify, R = room(['Host', 'Ann', 'Bob']), [H, a] = R.M, names = o => o.grid.map(k => (o.who[k] != null ? o.names[k] : o.cars[k].join('.'))); await wait(200, null, beat(R));
  const race = async set => { H.in(() => R.host.setup(set)); ck(await ready(R, R.host.track ? null : TRACK), 'not ready: ' + R.host.wait()); ck(await begin(R), 'no race'); return R.host.race.o; }, end = async o => { const L = names(o); finish(R, L.map(n => names(o).indexOf(n)).map(k => o.grid[k])); await wait(400, null, steps(R)); await lobby(R); H.in(() => H.NP.overrule(R.host, 'again')); await wait(300, null, beat(R)); return L; };
  let o = await race({ order: 'last', field: 6 }); ck(o.cars.length === 6, 'cars ' + o.cars.length); { const L = a.NP.rules(a.s), r = L && L.find(x => x.key === 'order'); ck(r && r.other && r.word === 'Last race reversed' && L.find(x => x.key === 'field').value === 6 && !L.some(x => x.key === 'front'), 'the lobby\'s list: ' + S(r)); } const one = await end(o); o = await race({}); const two = names(o); ck(S(two) === S(one.slice().reverse()), 'the last race reversed: ' + one + ' then ' + two); ck(S(a.s.race.o.grid) === S(o.grid), 'a guest has another grid'); await end(o);
  o = await race({ order: 'random', field: 20 }); const lot = names(o); ck(new Set(lot).size === 20, 'drawn: ' + lot); await end(o); o = await race({}); ck(S(names(o)) !== S(lot), 'the same draw twice'); await end(o);
  o = await race({ order: 'champ', champ: 3, field: 0 }); ck(o.cars.length === 3 && names(o).length === 3, 'nobody but the players: ' + names(o)); const c1 = await end(o); o = await race({}); ck(S(names(o)) === S(c1.slice().reverse()), 'the championship reversed: ' + c1 + ' then ' + names(o)); H.in(() => R.host.leave());
  return 'a race of ' + one.join(', ') + ', the next one of ' + two.join(', ') + '; twenty cars drawn twice, two orders; the championship from the back; three players and no AI driver';
});
// every machine's race is held against the host's before it starts (js/netprint.js); and the guests race on the host's line
test('odd', async ck => {
  const S = JSON.stringify, tr = F1.Race.getTrack(TRACK), real = F1.Lines[TRACK], bent = k => real.map(v => +(v * k).toFixed(2)), R = room(['Host', 'Ana', 'Bob']), [H, a, b] = R.M, asked = (M, k) => M.dh.log.filter(m => m[0] === k).length; // (what the host has sent to them)
  R.M.forEach((M, i) => { M.F1.Lines = Object.assign({}, F1.Lines, { [TRACK]: bent(1 - i * 0.05) }); M.F1.Limits = Object.assign({}, F1.Limits); M.Game.raceDefaults = { setupOn: i === 1, absL: i, tcL: 0, brakeHelp: i }; }); const mine = R.M.map(M => M.F1.Lines[TRACK]);
  await wait(300, null, beat(R)); ck(await ready(R), 'not ready: ' + R.host.wait()); for (const M of [a, b]) ck(S(M.F1.Lines[TRACK]) === S(mine[0]) && M.d.log.filter(m => m[0] === 'line').length === 1, M.name + ' does not race on the host\'s line');
  ck(S(b.NP.kit(b.s.players.get(1), 'sim')) === S({ setup: 1, aids: ['ABS', 'Brake help'] }) && S(b.NP.kit(b.s.players.get(1), 'arcade')) === S({ setup: 0, aids: ['Brake help'] }), 'setup and aids: ' + S(b.NP.kit(b.s.players.get(1), 'sim')));
  // once different: that machine builds its race again, nobody else notices
  a.odd = { rain: '0.9' }; H.odd = b.odd = { rain: '0.6' }; const runs = a.runs.length; H.in(() => R.host.start()); await wait(200, null, beat(R)); const load = M => { if (M.s.race && !M.s.race.race) { const r = fakeRace(M, M.s.race); M.race = r; M.in(() => { M.s.race.loaded(r, null).then(() => {}, () => {}); }); } };
  for (const M of R.M) load(M); await wait(400, null, beat(R)); ck(!R.host.race.t0 && asked(a, 'again') === 1 && asked(b, 'again') === 0, 'not built again'); a.odd = { rain: '0.6' }; await wait(1500, () => a.s.race && !a.s.race.race, beat(R)); ck(a.runs.length === runs + 2 && S(a.F1.Lines[TRACK]) === S(mine[0]), 'the second build'); load(a); await wait(3000, () => all(R, s => s.race && s.race.t0), beat(R)); ck(all(R, s => s.race && s.race.t0), 'the race does not start after that'); ck(!R.host.odd.size, 'still called different');
  finish(R); await lobby(R); H.in(() => H.NP.overrule(R.host, 'again')); await ready(R, null);
  // twice different: no race, everybody is back in the lobby and reads why
  a.odd = { rain: '0.9' }; H.in(() => R.host.start()); await wait(200, null, beat(R)); for (const M of R.M) load(M); await wait(1500, () => a.s.race && !a.s.race.race, beat(R)); load(a); await wait(1500, null, beat(R));
  ck(all(R, s => s.state === 'lobby' && !s.race && !s.over), 'not back in the lobby: ' + R.S.map(s => s.state)); for (const M of R.M) ck(S(M.NP.differs(M.s)) === S([{ id: 1, name: 'Ana', text: 'Ana\u2019s game has different rain.' }]), M.name + ' reads ' + S(M.NP.differs(M.s)));
  // the host starts all the same: everybody is told as the race begins
  await ready(R, null); ck(R.host.wait() === '', 'the host cannot start all the same: ' + R.host.wait()); H.in(() => R.host.start()); await wait(200, null, beat(R)); for (const M of R.M) load(M); await wait(1500, () => a.s.race && !a.s.race.race, beat(R)); load(a); await wait(4000, () => all(R, s => s.race && s.race.t0), beat(R)); await wait(2500, null, beat(R)); ck(R.M.every(M => M.said.some(t => /ANA.S GAME HAS DIFFERENT RAIN/.test(t))), 'a race with a silent difference'); finish(R); await lobby(R); H.in(() => R.host.setup({ laps: 5 })); await wait(400, null, beat(R)); ck(!a.NP.differs(a.s).length && !a.s.odd.size, 'still said after the settings have changed');
  // a false line from a host, and a host who never sends one: one's own stays, and the lobby does not hang
  H.F1.Lines[TRACK] = Object.assign(real.slice(), { 5: 39 }); H.in(() => R.host.pick(R.host.track.id)); await wait(30000, () => R.host.wait() === 'ready', beat(R)); ck(R.host.wait() === 'ready', 'the lobby hangs: ' + R.host.wait()); ck(!a.F1.Lines[TRACK].includes(39), 'a line beyond the road was taken');
  a.in(() => a.s.leave()); ck(a.F1.Lines[TRACK] === mine[1], 'Ana\'s own line is not back'); H.in(() => R.host.leave()); await wait(300, null, beat(R)); ck(b.F1.Lines[TRACK] === mine[2] && !a.ls.m.has('slipstream.learn/line') && [...a.ls.m.keys(), ...b.ls.m.keys()].every(k => !/learn/.test(k)), 'Bob\'s own line is not back, or the host\'s was kept');
  return 'the guests race on the host\'s line and have their own back after it; a race that differs is built once more, then stopped with "Ana\u2019s game has different rain." in every lobby; started all the same it is said to all; a false line is not taken';
});
test('late', async ck => {
  const R = room(['Host', 'Ann']), [H, a] = R.M; await wait(200, null, beat(R)); ck(await ready(R), 'not ready'); ck(await begin(R), 'no race'); for (const M of R.M) M.race.green = true; await wait(20000, null, steps(R));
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
  const rn = R.host.rn; for (let i = 0; i < 3; i++) a.s.link.event(['r', rn, ['imp', car(1), car(0), 100, 120, 5, 5, -1]]); for (let i = 0; i < 9; i++) b.s.link.event(['r', rn, ['imp', car(1), car(0), 100, 120, 5, 5, -1]]); b.s.link.event(['r', rn, ['car', car(2), 'S', 0, 0, 1, 0, 0, 0, 0, [0, 0, 0, 0], 50, 'S', 0, 2]]); H.s.race.out({ ev: [[-1, ['imp', car(0), car(1), 1, 2, 3, 4, -1]], [-1, ['imp', car(0), car(1), 1, 2, 3, 4, -1]]] });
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
  for (const k of [3, 4]) { ck(await ready(R, k === 3 ? TRACK : null), `not ready ${k}: ` + R.host.wait()); ck(await begin(R), 'no race ' + k); const w = R.host.race.o.who; if (k === 4) H.race.cars.find(c => w[c.id] === 0).penalty = 5; finish(R, [0, 1, 2, 3, 4, 5].sort((x, y) => (w[y] === 0) - (w[x] === 0) || x - y)); await wait(400, null, steps(R)); { const A = a.NP.room(a.s).after; ck(A && A.clean && (A.clean.name === 'Host') === (k === 3), `the cleanest driver of race ${k}: ` + JSON.stringify(A && A.clean)); } await lobby(R); H.in(() => H.NP.overrule(R.host, 'again')); await wait(300, null, beat(R)); }
  ck(sees(H).done === 4 && sees(a).done === 4 && row(R, 'Host')[4] >= 65, 'the end: ' + JSON.stringify(sees(H))); ck(!H.NP.saved() && !H.NP.ui.on(R.host), 'still going'); await wait(200, null, beat(R));
  ck(await ready(R, null), 'not ready after it'); ck(await begin(R), 'no race after it'); ck(sees(b).done === 0 && !sees(b).rows.length && !b.NP.room(b.s).after, 'the next championship does not begin at nought'); H.in(() => R.host.leave());
  return 'four races: people and AI drivers score by place; a lost guest is back with his points, the AI scored for him meanwhile; false and copied keys do nothing; the host reloads the page and goes on with the same room code; awards, wins against friends and the end agree on all machines';
});
// the host is gone in the middle of a race: it ends as it stood, and counts from three quarters on; the page comes back
test('cut', async ck => {
  const R = room(['Host', 'Ann', 'Bob']), [H, a, b] = R.M, code = 'ABC234', q = M => M.NP.of(M.s); await wait(200, null, beat(R)); H.in(() => R.host.setup({ champ: 3, field: 6 })); R.host.cloud = { code, key: 'k'.repeat(24), state: 'open', n: 0, asked: new Set(), tok: 10, tokT: 0 };
  const run = async (far, id) => { ck(await ready(R, id), 'not ready: ' + R.host.wait()); ck(await begin(R), 'no race'); const w = R.host.race.o.who, L = [0, 1, 2, 3, 4, 5].sort((x, y) => (w[y] === 1) - (w[x] === 1) || (w[y] === 0) - (w[x] === 0) || x - y); for (const M of R.M) { const r = M.race; r.order = L.map(i => r.cars[i]); r.cars.forEach((c, i) => { c.gridPos = i + 1; }); r.order.forEach((c, k) => { c.dist = far * r.laps * r.track.L - 20 * k; }); r.order[5].retired = true; } };
  // the host's page was asleep: js/net.js closes the race as it stands, on every machine
  const stop = async () => { for (const M of [H, a, b]) { const s = M.s, r = M.race; s.cut = true; r.result = r.order.slice(); r.done = true; if (M !== H) M.in(() => s.end('lost')); } H.in(() => { R.host.race.asked(0); for (const p of [...R.host.players.values()]) if (p.d) { p.d.close(); R.host.lost(p, true); } R.host.back(); }); await wait(300, null, beat(R)); };
  const back = async () => { for (const M of [a, b]) { M.Game.net = null; M.Game.state = 'menu'; R.join(M); } H.Game.net = null; H.Game.state = 'menu'; await wait(800, null, beat(R)); };
  await run(0.5, TRACK); await stop(); ck(sees(H).done === 0 && !sees(H).rows.length, 'half a race counted: ' + JSON.stringify(sees(H))); ck(q(H).last.cut === 2 && !q(H).vote && R.host.state === 'lobby', 'not told, or a vote with nobody there'); ck(!a.ls.getItem('slip_net_wins') && !H.ls.getItem('slip_net_wins'), 'half a race in the book of wins');
  await back(); ck(q(a).after && q(a).after.cut === 2 && sees(a).done === 0, 'who comes back does not hear of it: ' + JSON.stringify(q(a).after));
  await run(0.8, null); await stop(); await back(); const pts = () => ['Ann', 'Host', 'Bob'].map(n => (row(R, n) || [])[4]).join(); ck(sees(H).done === 1 && q(a).after.cut === 1, 'four fifths of a race not counted: ' + JSON.stringify(sees(H))); ck((row(R, 'Ann') || [])[4] === 25 && (row(R, 'Host') || [])[4] === 18 && Math.min(...sees(H).rows.map(r => r[4])) === 0, 'points ' + pts()); ck(same(R), 'not the same table for all'); ck(JSON.stringify(JSON.parse(a.ls.getItem('slip_net_wins'))['@host'].slice(0, 2)) === '[1,0]', 'the book of wins');
  // the host's page is loaded anew, 0.8 of the way through a race and then 0.3 of the way through one
  let sum = pts(); for (const [far, done] of [[0.3, 1], [0.8, 2]]) {
    await run(far, null); await wait(6000, null, steps(R)); H.on.pagehide(); for (const M of [a, b]) M.in(() => M.s.end('lost')); R.host.shut(); const rows = sees(H).rows.length; H.load(); H.Net.can = () => ''; H.Net.cloudWire = async () => { throw new Error('no server here'); }; H.Game.net = null; H.Game.state = 'menu';
    const s = H.in(() => H.NP.comeback()); if (!ck(s && s.cloud.code === code && s.host && s.my.name === 'Host', 'the room did not open by itself')) return ''; H.s = R.host = s; ck(!H.NP.comeback(), 'twice'); await back(); ck(q(a).load === 1 && !s.track && a.NP.room(a.s).load && R.host.wait() !== '', 'the guests do not know that the host is loading'); for (const M of [a, b]) M.s.beatT = undefined; await wait(20000); beat(R)(); await wait(300, null, beat(R)); ck(!a.s.over && !b.s.over, 'the guests gave up while the host was loading'); H.in(() => H.NP.loaded(s)); await wait(400, null, beat(R)); ck(!q(a).load && s.track && s.track.id === TRACK, 'loaded, and not told');  ck(sees(H).done === done && sees(H).rows.length === rows && same(R), `${far} of a race: ${sees(H).done} done, ` + JSON.stringify(sees(H))); ck(done === 2 ? pts() !== sum && (row(R, 'Ann') || [])[4] === 50 : pts() === sum, 'points ' + pts() + ' after ' + sum); sum = pts(); ck(q(b).after && q(b).after.cut === (done === 2 ? 1 : 2) && q(b).after.rows[0][1] === 'Ann', 'the race told ' + JSON.stringify(q(b).after));
  }
  // not by itself: a page that is still there, one gone for long, another tab, false memories. And nothing to go back to once the host has left
  H.on.pagehide(); const S = JSON.parse(H.ls.getItem('slip_net_room')), sid = H.ss.getItem('slip_net_tab'), tryIt = (o, t = sid) => { const m = machine('Host'); m.Net.can = () => ''; m.Net.cloudWire = async () => { throw new Error('no'); }; if (t) m.ss.setItem('slip_net_tab', t); m.ls.setItem('slip_net_room', typeof o === 'string' ? o : JSON.stringify(Object.assign({}, S, o))); let r = null; try { r = m.in(() => m.NP.comeback()); } catch (e) { ck(false, 'fell over: ' + e.message); } if (r) r.shut(); return !!r; };
  ck(sid && tryIt({}), 'the plain case'); ck(!tryIt({ gone: undefined }), 'a page still there'); ck(!tryIt({ gone: S.gone - 1e7 }), 'gone for long'); ck(!tryIt({}, ''), 'another tab'); ck(!tryIt({}, 'a'.repeat(16)), 'another room');
  for (const o of ['null', '[]', '{', '{"v":2}']) ck(!tryIt(o), 'taken: ' + o); for (const o of [{ champ: 5 }, { champ: { of: 3, done: 1, rows: [{}] } }, { race: { cars: [] } }, { race: { cars: [[0, 0]], order: [[7, 0, 0, 0]] } }, { keys: 'x' }, { me: null }, { track: 7 }, { v: 1 }]) ck(!tryIt(o), 'taken: ' + JSON.stringify(o)); ck(tryIt({ set: 'x', track: 'nowhere', champ: null, race: null }), 'a circuit that is gone stops it');
  H.in(() => R.host.leave()); ck(!H.ss.getItem('slip_net_tab') && H.NP.saved(), 'left on purpose: the championship should stay, but not by itself'); const o = machine('Solo'); const so = o.in(() => o.Net.host({ name: 'Solo', team: 0, driver: 0 })); so.cloud = { code, key: 'k'.repeat(24), state: 'open', n: 0, asked: new Set(), tok: 10, tokT: 0 }; o.in(() => so.setup({ laps: 4 })); await wait(1500); ck(o.NP.kept() && o.NP.kept().code === code && !o.NP.saved(), 'a room without a championship is not kept'); o.in(() => so.leave()); ck(!o.NP.kept(), 'kept after leaving');
  return 'half a race does not count, four fifths do, with the same table for all; the page loaded anew opens the same room by itself, once, in its own tab, within three minutes, and the guests wait while its host loads; false memories are thrown away';
});
test('false', async ck => {
  // a host who sends nonsense in this file's messages: nothing of it is taken, nothing breaks
  const R = room(['Host', 'Ann']), [H, a] = R.M; await wait(300, null, beat(R)); const J = [0, -1, 0.5, 1e9, null, undefined, true, '', 'x', '<b>x</b>', [], {}, [[]], 'a'.repeat(300), { of: 3 }, NaN], kinds = ['sides', 'side', 'room', 'champ', 'after', 'key', 'vote', 'claim', '__proto__', 'constructor']; const r = U.rng(9), j = () => J[Math.floor(r() * J.length)]; let n = 0;
  const good = JSON.stringify([a.NP.of(a.s).vote, sees(a)]); for (let i = 0; i < 4000; i++) { const k = kinds[Math.floor(r() * kinds.length)], m = [k, r() < 0.5 ? j() : { on: j(), vote: r() < 0.5 ? { n: j(), of: [[j(), j()]], ms: j(), got: [j()] } : j(), told: j(), of: 3, done: j(), rows: [[j(), j(), j(), j(), j(), j(), j()]], fast: j(), gain: [j(), j()], clean: j() }]; if (r() < 0.3) m.push(j()); n++; const d = a.s.dropped; a.d.onevent(JSON.stringify(['x', 'play', m])); if (a.s.dropped === d) R.taken = (R.taken || 0) + 1; }
  a.d.onevent(JSON.stringify(['x', 'play', ['champ', { of: 3, done: 1, rows: [[1, '<img src=x>', 0, 0, 25, 1, 1, 0, 25], [-1, 'x', 98, 0, 1, 0, 0, 0, 0]], rounds: [['<b>', '<i>']] }]])); ck(sees(a).rows.length === 1 && !/[<>=]/.test(sees(a).rows[0][1]), 'markup or a team that is not there: ' + JSON.stringify(sees(a))); a.NP.room(a.s); void good;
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
  await wait(9000, null, beat(R)); ck(await ready(R), 'not ready'); ck(await begin(R), 'no race'); await wait(1000, null, steps(R)); const N = a.s.race; ck(!N.key('Digit2') && !N.key('KeyW') && N.key('KeyB') && N.key('Digit2') && !N.key('Digit3'), 'the keys'); await wait(200, null, steps(R)); ck(b.said.includes('ANN|blue|SORRY|3|Ann') && H.said.includes('ANN|blue|SORRY|3|Ann'), 'not told in the race: ' + b.said);
  let drawn = []; b.NP.view = { paint() {}, unlay() {}, feed() {}, tag: (c, t) => drawn.push(t) }; const ctx = {}, who = b.s.race.o.who, car = id => b.race.cars[+Object.keys(who).find(q => who[q] === id)]; b.s.race.tag(ctx, car(1), 100, 100); b.s.race.tag(ctx, car(2), 100, 100); b.s.race.tag(ctx, b.race.cars[7], 100, 100); ck(drawn.join() === 'Sorry', 'at the tags: ' + drawn);
  const press = (...v) => i => v.includes(i); await wait(9000, null, steps(R)); b.s.race.pad(press(15), false); b.s.race.pad(press(15), false); b.s.race.pad(press(15), false); ck(!b.s.race.pad(press(13), false), 'the pad'); await wait(300, null, steps(R)); ck(said(H, 2) === 'My fault', 'from the pad: ' + said(H, 2)); ck(!b.s.race.pad(press(14), true) && b.s.race.pad(press(2), true) && b.s.race.pad(press(1), true), 'the pad while watching');
  // home: five seconds, then the others can be watched; the results give the page back
  const V = { on: 0, stop: () => { V.on = 0; }, start: (k, r, o) => { V.on = 1; V.o = o; }, key() {} }; a.F1.Viewer = V; const me = a.race.player; me.finished = true; await wait(4000, null, steps(R)); ck(!a.Game.spectate, 'too soon'); await wait(1500, null, steps(R)); ck(a.Game.spectate && V.on && a.s.race.o.who[V.o.focusId] != null && V.o.focusId !== me.id, 'not watching: ' + JSON.stringify(V)); ck(!b.Game.spectate, 'the others as well');
  finish(R); for (const M of R.M) M.Game.state = 'race'; steps(R)(); ck(!a.Game.spectate && !V.on, 'still watching at the results'); await wait(300, null, steps(R)); H.in(() => R.host.leave());
  return 'messages go out as numbers from a list of 8; anything else is dropped, a hundred at once come through as 4 at most; muting; keys, gamepad and name tag in the race; watching 5 s after the own finish, and the driver\'s page again for the results';
});

// ---------- the kinds of race ----------
test('kinds', async ck => {
  let R = room(['Host', 'Ann', 'Bob']), [H, a, b] = R.M; const set = o => H.in(() => R.host.setup(o)), see = M => M.NP.room(M.s), S = JSON.stringify; await wait(300, null, beat(R));
  // teams: seats, asked for by each player and given by the host; two or more in each, the rest AI drivers
  set({ kind: 'teams', field: 2, champ: 2 }); await wait(600, null, beat(R)); ck(R.host.set.field === 4, 'field ' + R.host.set.field); ck(S(see(a).sides) === S(see(H).sides) && see(a).sides.flat().length === 3 && see(a).sides.every(s => s.length > 0), 'sides ' + S(see(a).sides));
  a.in(() => a.NP.side(a.s, 0)); await wait(300, null, beat(R)); b.in(() => b.NP.side(b.s, 0)); await wait(300, null, beat(R)); const was = S(see(H).sides); ck(see(b).sides[0].length === 2 && see(b).sides[1].length === 1, 'three in one team: ' + S(see(b).sides)); const n0 = R.host.dropped; a.in(() => { a.s.toHost('play', ['side', 2]); a.s.toHost('play', ['side', 1, 0]); }); await wait(300, null, beat(R)); ck(S(see(H).sides) === was && R.host.dropped === n0 + 2, 'a false seat');
  ck(await ready(R), 'not ready: ' + R.host.wait()); ck(await begin(R), 'no race'); const o = R.host.race.o, side = M => o.cars.map((_, i) => M.NP.sideOf(M.s, i)); ck(o.cars.length === 4 && S(side(a)) === S(side(H)) && side(H).filter(s => s === 0).length === 2 && side(H).filter(s => s === 1).length === 2, 'seats ' + S(side(H)) + S(side(a)));
  for (const k in o.who) ck(side(b)[k] === (see(H).sides[0].includes(o.who[k]) ? 0 : 1), 'a player in the wrong team'); finish(R, [0, 1, 2, 3]); steps(R)(); await wait(300, null, steps(R)); const sum = s => [25, 18, 15, 12].reduce((n, p, i) => n + (side(H)[i] === s ? p : 0), 0), A = see(b);
  ck(A.after.mode === 'teams' && S(A.after.sides) === S([sum(0), sum(1)]) && S(A.champ.sides) === S(A.after.sides) && A.after.rows.every((r, i) => r.side === side(H)[i]) && sum(0) + sum(1) === 70, 'team points ' + S([A.after.sides, A.champ.sides, sum(0), sum(1)])); ck(b.NP.fixed(b.s, 'kind') && b.NP.fixed(b.s, 'champ'), 'the kind of race can change in a championship');
  const T1 = S(A.champ.sides); await lobby(R); H.in(() => H.NP.overrule(R.host, 'again')); ck(await ready(R, null), 'not ready for race 2'); ck(await begin(R), 'no race 2'); finish(R, [3, 2, 1, 0]); steps(R)(); await wait(300, null, steps(R)); const C = see(a).champ; ck(C.over && C.sides[0] + C.sides[1] === 140 && S(C.sides) !== T1, 'the teams after two races: ' + S(C.sides)); await lobby(R); H.in(() => H.NP.overrule(R.host, 'again'));
  // a time attack: the players alone, by the clock, and as ghosts
  set({ kind: 'attack', champ: 0, field: 10, mins: 3, help: 'on', safetyCar: 'on', laps: 5 }); await wait(300, null, beat(R)); ck(R.host.set.safetyCar === 'off' && see(a).laps === 0 && a.NP.fixed(a.s, 'laps'), 'settings of a time attack'); ck(await ready(R, null), 'not ready for the time attack: ' + R.host.wait()); ck(await begin(R), 'no time attack');
  for (const M of R.M) { const c = {}; M.s.race.cfg(c); ck(S(c.net.rules) === '{"k":"attack","t":180}' && c.net.ghost === true, 'rules ' + S(c.net.rules)); ck(M.s.race.o.cars.length === 3 && M.runs[M.runs.length - 1].over.laps === 50 && M.NP.room(M.s).sides === null, 'the race: ' + S(M.runs[M.runs.length - 1].over)); M.race.byLap = true; M.race.green = true; M.race.startTime = 5; M.race.time = 5; }
  a.said.length = 0; await wait(300, null, steps(R)); ck(a.NP.clock(a.s) === 180 && a.said.some(t => /3 MINUTES/.test(t)), 'the clock ' + a.NP.clock(a.s) + a.said); a.race.time = 130; await wait(300, null, steps(R)); await wait(300, null, steps(R)); ck(a.said.filter(t => /ONE MINUTE/.test(t)).length === 1, 'the last minute ' + a.said);
  for (const M of R.M) M.race.cars.forEach((c, i) => { c.bestLap = 80 + i; c.finishTime = 80 + i; c.lapTimes = Array(5 - i).fill({ t: 90 }); }); finish(R, [0, 1, 2]); for (const M of R.M) M.race.cars.forEach((c, i) => { c.finishTime = 80 + i; }); steps(R)(); await wait(300, null, steps(R)); const L = see(a).after; ck(L.mode === 'attack' && L.gain === null && S(L.rows.map(r => [r.gap, r.down, r.best])) === '[[0,0,80],[1,0,81],[2,0,82]]', 'a time attack told: ' + S(L)); await lobby(R); H.in(() => H.NP.overrule(R.host, 'again'));
  // elimination: a lap for every car but one, on every machine; who is out is said once
  set({ kind: 'knockout', field: 20, laps: 3, help: 'on' }); await wait(300, null, beat(R)); ck(R.host.set.field === 10 && see(a).laps === 9, 'settings of an elimination: ' + see(a).laps); set({ field: 6 }); ck(await ready(R, null), 'not ready for the elimination'); ck(await begin(R), 'no elimination');
  for (const M of R.M) { const c = {}; M.s.race.cfg(c); ck(S(c.net.rules) === '{"k":"knockout","help":1}' && c.net.ghost === undefined && M.runs[M.runs.length - 1].over.laps === 5, 'rules of an elimination ' + S(c.net.rules)); M.race.green = true; M.race.startTime = M.race.time = 5; M.race.cars.forEach((c, i) => { c.lap = 1; c.dist = 3000 - i; c.loc = { s: 3000 - i }; c.driver = { last: 'Car ' + i }; }); }
  a.said.length = 0; await wait(300, null, steps(R)); a.race.cars[5].finished = true; await wait(600, null, steps(R)); ck(a.said.filter(t => /CAR 5 IS OUT/.test(t)).length === 1 && a.s.race.word(a.race) === 'YOU ARE OUT, P' + a.race.player.pos, 'who is out: ' + a.said); const me = a.race.player; me.dist = 1; a.said.length = 0; await wait(600, null, steps(R)); ck(a.said.filter(t => /YOU ARE LAST/.test(t)).length === 1, 'the last one is not told: ' + a.said); H.in(() => R.host.leave());
  // two against the AI: exactly two, in one team, over a championship
  R = room(['Host', 'Ann', 'Bob']); [H, a, b] = R.M; await wait(300, null, beat(R)); set({ kind: 'coop' }); await wait(400, null, beat(R)); ck(R.host.set.champ === 3, 'no championship'); ck(!await ready(R) && R.host.wait() === 'ready' || R.host.wait() === 'pair', 'three play in a pair: ' + R.host.wait());
  b.in(() => b.s.leave()); await wait(900, null, beat(R)); const P = R.host.list(); ck(P[0].team === P[1].team && P[0].driver !== P[1].driver, 'not in one team'); a.in(() => a.s.mine({ team: 5, driver: 0 })); await wait(900, null, beat(R)); ck(P[1].team === P[0].team, 'out of the team again'); H.in(() => R.host.mine({ team: 3, driver: 1 })); await wait(900, null, beat(R)); ck(P[1].team === 3 && P[1].driver === 0, 'the host has changed the team: ' + S([P[1].team, P[1].driver]));
  R.M.pop(); ck(await ready(R), 'not ready for two: ' + R.host.wait()); ck(await begin(R), 'no race for two'); const who = R.host.race.o.who, mine = Object.keys(who).map(Number); finish(R, [mine[0], 4, mine[1], ...R.host.race.o.cars.map((_, i) => i).filter(i => i !== 4 && !mine.includes(i))]); steps(R)(); await wait(300, null, steps(R)); const E = see(a).champ.teams; ck(E[0].team === 3 && E[0].pts === 40 && E[0].man && !E[1].man, 'the teams: ' + S(E.slice(0, 3))); H.in(() => H.NP.endChamp(R.host)); ck(R.host.set.kind === 'race' && !R.host.set.champ, 'the end of it');
  // the weather a player has set for their own races does not come into it
  const V = H.runs[H.runs.length - 1].over; ck(V.rainLv === 0.6 && V.cloudLv === 0.75, 'a player\'s own weather in the race: ' + S(V));
  // an unknown kind from a host is an ordinary race
  ck(a.Net.cleanSet({ kind: 'x', mins: 99 }).kind === 'race' && a.Net.cleanSet({ kind: 'x', mins: 99 }).mins === 5, 'an unknown kind'); H.in(() => R.host.leave());
  return 'teams of two with AI drivers in the empty seats, seats asked for and full ones refused, points added over two races; a time attack for the players alone, by the clock; an elimination with a lap for every car but one; two in one team against the AI, exactly two; what each leaves no choice in stands';
});

if (require.main === module) (async () => {
  if (process.env.LIST) { console.log(Object.keys(T).join(' ')); return; }
  const names = process.argv.slice(2).filter(a => T[a]); fakeTime();
  for (const n of names.length ? names : Object.keys(T)) await T[n]();
  process.exit(failed ? 1 : 0);
})();
