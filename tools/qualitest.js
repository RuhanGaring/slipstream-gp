// Qualifying in multiplayer (js/netrules.js 'quali') over whole sessions of it on several machines with the made up network
// of tools/nettest.js. What a room makes of the times is in tools/playtest.js quali.
//   node tools/qualitest.js [name ...]     (no name: all of them)
const fs = require('fs'), path = require('path'), vm = require('vm'), { World, F1, TRACK, table } = require('./nettest'), S = JSON.stringify;
for (const f of ['netrules', 'netset', 'netprint', 'netsame']) vm.runInThisContext(fs.readFileSync(path.join(__dirname, '../js', f + '.js'), 'utf8'), { filename: f + '.js' });
let failed = 0; const say = (ok, name, text) => { if (!ok) failed++; console.log((ok ? 'ok   ' : 'FAIL ') + name.padEnd(12) + text); }, RP = F1.NetRules.P, REF = F1.Race.getTrack(TRACK).refLap || 90;
function world(players, q, o = {}) {
  const T = F1.Data.TEAMS, cars = [], who = {}, names = {}, codes = {}; for (let i = 0; i < players; i++) { cars.push([i, 0]); who[i] = i; names[i] = 'P' + i; codes[i] = 'PL' + 'ABCDEFGH'[i]; }
  const set = F1.NetSet.clean(Object.assign({ mode: 'sim', weather: 'rain', safetyCar: 'always', laps: 5, mandatory: 'on', quali: q }, o.set)), m0 = { rn: 1, cars, who, names, codes, grid: o.grid || cars.map((_, i) => (i + 1) % players), hold: 1, seed: 9, track: TRACK, q, set: Object.assign({}, set, { laps: 50 }) };
  const w = new World({ players, field: players, net: o.net || { D: 40, J: 15, loss: 0.02 }, netSeed: o.seed || 3, fps: o.fps || Array(8).fill(60), off: Array(8).fill(0), cfg: (m, c) => { for (const k of Object.keys(c)) delete c[k]; Object.assign(c, F1.NetSame.cfg(m0, m, { track: TRACK, compound: 'auto', assists: { abs: true, tc: 1, autoGear: true, steerAssist: 1 } })); c.net.rules = { k: 'quali', n: q === 1 ? 1 : 0, t: o.t || q * 60 }; c.net.ghost = true; } });
  return w;
}
// (the AI drives for the players here; its laps count, but for the machines named)
const hands = (f, menu = []) => { const had = RP.hands; RP.hands = 1e9; try { return f(); } finally { RP.hands = had; } };
const alike = w => { const L = w.M.filter(A => !A.gone).map(A => A.race.result.map(c => `${c.id} ${c.bestLap ? c.bestLap.toFixed(3) : '-'}`).join(', ')); return [L.every(t => t === L[0]), L[0], L]; };

const T = {};
T.one = () => hands(() => {
  const w = world(4, 1), bad = [], start = {}; let near = 0, slow = 1e9, fuel = 0;
  w.run(W => W.M.every(A => A.race.done), (W, A) => {
    const r = A.race, p = r.player; if (!r.green) return; if (!start[A.m]) { start[A.m] = [p.speed, p.dist, p.fuel, p.compound.id]; slow = Math.min(slow, p.speed); fuel = p.fuel; }
    if (r.sc && r.sc.state !== 'none') bad.push('a safety car'); if (r.rain > 0) bad.push('rain'); for (const c of r.cars) if (c.lapTimes.length > 1 && !c.finished) bad.push('more than one lap'); if (!r.done && r.time - r.startTime > 1) for (const c of r.cars) if (!(c.ghostT >= 1)) bad.push(`car ${c.id} can be touched on machine ${A.m} from ${r.time.toFixed(0)} s`);
  });
  const [same, res, all] = alike(w), r = w.M[0].race, laps = w.M.map(A => A.race.player.lapTimes[0]), T1 = r.result.map(c => c.bestLap);
  if (w.timeout) bad.push('it does not end'); if (!same) bad.push('results differ: ' + all.join(' | ')); if (slow < 12) bad.push(`it starts at ${slow.toFixed(0)} m/s`); if (Object.values(start).some(s => s[1] > -200 || s[1] < -900 || Math.abs(s[2] - RP.qFuel) > 0.5 || s[3] !== 'S')) bad.push('the start: ' + S(start)); if (T1.some((t, k) => !(t > 0) || k && t < T1[k - 1])) bad.push('the order: ' + T1);
  if (laps.some(l => !l || l.t > REF * 1.35 || l.t < REF * 0.75)) bad.push('laps of ' + laps.map(l => l && l.t.toFixed(1)) + ' for ' + REF.toFixed(1)); if (w.M.some(A => A.net.bad)) bad.push('messages refused'); if (r.result.some(c => c.points)) bad.push('points');
  say(!bad.length, 'one', bad.length ? [...new Set(bad)].slice(0, 8).join('; ') : `4 machines, one lap: rolling at ${slow.toFixed(0)} m/s, ${fuel.toFixed(1)} kg, softs, no rain, no safety car; ${res}; over after ${r.time.toFixed(0)} s of the race`);
});
// eight players on a bad connection, two minutes for the best lap; one goes in the middle and keeps the lap they had
T.minutes = () => hands(() => {
  const w = world(8, 5, { t: 190, net: { D: 150, J: 40, loss: 0.05 } }), bad = []; let kept = null;
  w.run(W => W.M.every(A => A.gone || A.race.done), (W, A) => { if (A.m === 0 && !kept && A.race.time > 95 + REF * 0.3 && A.race.cars[5].bestLap > 0) { const c = A.race.cars[5]; kept = [c.bestLap, c.lapTimes.length]; W.M[5].gone = true; A.net.mail({ drop: 5 }); } });
  const [same, res, all] = alike(w), r = w.M[0].race, n = r.cars.map(c => c.lapTimes.length); if (w.timeout) bad.push('it does not end'); if (!same) bad.push('results differ: ' + all.join(' | ')); if (!kept || (r.cars[5].bestLap || 0).toFixed(3) !== (kept[0] || 0).toFixed(3)) bad.push(`who has left had ${kept}, and has ${r.cars[5].bestLap}`); if (r.result.filter(c => c.bestLap > 0).length < 7) bad.push('too few times: ' + res); if (r.time > 190 + REF * 2 + 40) bad.push('too long: ' + r.time);
  say(!bad.length, 'minutes', bad.length ? bad.join('; ') : `8 machines, 300 ms there and back, 5 % lost, 190 s: laps ${n.join(' ')}; ${res}; the one who left kept ${kept[0] ? kept[0].toFixed(3) : 'nothing'}; over after ${r.time.toFixed(0)} s`);
});
// somebody in the menu all the time (the AI drives: no time), and somebody who never gets to the line
T.away = () => {
  const w = world(3, 1), bad = [], stop = F1.Race.step; let at = 0;
  for (const A of w.M) if (A.m !== 1) A.net.rules.idleOff = true;
  const laps = F1.NetRules.P.hands; // (machines 0 and 2 drive themselves: their AI's laps are theirs)
  for (const A of [w.M[0], w.M[2]]) { const f = A.net.rules.laps; A.net.rules.laps = function () { this.idle = 0; f.call(this); }; }
  F1.Race.step = (r, dt) => { const c = r.player, hold = r === w.M[2].race && r.green, { x, y, h } = c; stop(r, dt); if (hold) { Object.assign(c, { x, y, h }); c.vx = c.vy = c.r = c.u = c.v = c.speed = 0; } };
  try { w.run(W => W.M.every(A => A.race.done), (W, A) => { if (A.m === 0) at = A.race.time; }); } finally { F1.Race.step = stop; } const [same, res, all] = alike(w), r = w.M[0].race;
  if (w.timeout) bad.push('it does not end'); if (!same) bad.push('results differ: ' + all.join(' | ')); if (!(r.cars[0].bestLap > 0) || r.cars[1].bestLap || r.cars[2].bestLap || r.result[0].id !== 0) bad.push('the times: ' + res); if (at > REF * 1.6 + 30) bad.push('it takes ' + at);
  say(!bad.length, 'away', bad.length ? bad.join('; ') : `one drives, one is in the menu, one stands: ${res}; over after ${at.toFixed(0)} s, a lap is ${REF.toFixed(0)} s`);
};
// nobody drives a lap (all are in the menu): it ends by itself, nobody has a time, and nobody is ahead by it
T.none = () => {
  const w = world(3, 1), bad = []; w.run(W => W.M.every(A => A.race.done)); const [same, res, all] = alike(w), r = w.M[0].race; if (w.timeout) bad.push('it does not end'); if (!same) bad.push('results differ: ' + all.join(' | ')); if (r.cars.some(c => c.bestLap)) bad.push('a time: ' + res);
  say(!bad.length, 'none', bad.length ? bad.join('; ') : `three in the menu: ${res}; over after ${r.time.toFixed(0)} s, a lap is ${REF.toFixed(0)} s`);
};
// the host's page is hidden: it wakes once a second, and the others notice nothing in their times
T.hidden = () => hands(() => {
  const w = world(3, 1, { fps: [1, 60, 60, 60, 60, 60, 60, 60] }), bad = []; w.run(W => W.M.every(A => A.race.done)); const [same, res, all] = alike(w), r = w.M[0].race; if (w.timeout) bad.push('it does not end'); if (!same) bad.push('results differ: ' + all.join(' | ')); if (r.cars.some(c => !c.bestLap)) bad.push('no time: ' + res); if (w.M.some(A => A.net.bad)) bad.push('messages refused');
  say(!bad.length, 'hidden', bad.length ? bad.join('; ') : `the host's page wakes once a second: ${res}; over after ${r.time.toFixed(0)} s`);
});
// equal times: whoever set theirs first, not the host
T.equal = () => hands(() => {
  const w = world(3, 1), rules = w.M[0].net.rules, C = w.M[0].race.cars, bad = []; w.run(W => W.M.every(A => A.race.done));
  const sort = L => L.slice().sort((a, b) => rules.first(a, b)).map(c => c.id).join(); rules.when.clear(); C.forEach((c, i) => { c.bestLap = 80.1231 + i * 0.0001; rules.when.set(c.id, [80.123, 100 - i * 10]); }); if (sort(C) !== '2,1,0') bad.push('the order is ' + sort(C)); C[0].bestLap = 80.1224; if (sort(C) !== '0,2,1') bad.push('a thousandth: ' + sort(C));
  say(!bad.length, 'equal', bad.length ? bad.join('; ') : 'the same time to the thousandth: the one set first is ahead, the host has no advantage');
});
// the grid is changed after the cars are built (somebody is not ready in time): on every machine as if it had been that from the start
T.behind = () => {
  const w = world(3, 0), v = world(3, 0, { grid: [2, 0, 1] }), at = W => W.M.map(A => S(A.race.cars.map(c => [c.gridPos, c.pos, c.x, c.y, c.h, c.dist, c.gridD, c.loc.i]))), bad = [], was = at(w);
  for (const A of w.M) A.net.mail({ grid: [2, 0, 1] }); const now = at(w), want = at(v); if (was[0] === now[0]) bad.push('nothing has moved'); if (now.some((x, k) => x !== want[k])) bad.push('it stands otherwise: ' + now[0] + ' for ' + want[0]);
  for (const A of w.M) F1.Race.step(A.race, 1 / 240); const on = at(w); for (const A of w.M) A.net.mail({ grid: [0, 1, 2] }); if (at(w).some((x, k) => x !== on[k])) bad.push('it can still be changed when the race runs');
  say(!bad.length, 'behind', bad.length ? bad.join('; ') : 'three cars set out in another order: the same as built that way, on all machines; not once the race runs');
};
// what a guest may not say, and a first lap that cannot be
T.false = () => {
  const w = world(2, 1), n0 = w.M[0].net, bad = []; for (let i = 0; i < 480 * 5; i++) F1.Race.step(w.M[0].race, 1 / 240); const c = w.M[0].race.cars[1], ok = m => n0.driven(c, m), at = Math.round((w.M[0].race.time) * 240);
  for (const [what, m, want] of [['a lap longer than the race so far', ['lap', 1, 1, at, 60, 1], false], ['a lap of three seconds', ['lap', 1, 1, at, 3, 1], false], ['the second lap first', ['lap', 1, 2, at, REF, 1], false]]) if (!!ok(m) !== want) bad.push(what);
  if (n0.hear(1, ['kept', 0, 12])) bad.push('an order from a guest'); say(!bad.length, 'false', bad.length ? 'taken: ' + bad.join('; ') : 'laps that cannot be and orders from a guest are refused');
};
const names = process.argv.slice(2); for (const k of names.length ? names : Object.keys(T)) { const t0 = Date.now(); try { T[k](); } catch (e) { say(false, k, e.stack); } console.log(`      (${((Date.now() - t0) / 1000).toFixed(1)} s)`); } process.exitCode = failed ? 1 : 0;
