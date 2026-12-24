// The rules of js/netrules.js without a browser: whole races on two or three machines over the made up network of
// tools/nettest.js, each with the simulation the game has.
//   node tools/modetest.js [name ...]     (no name: all of them)
const fs = require('fs'), path = require('path'), vm = require('vm');
const { World, F1, table } = require('./nettest');
vm.runInThisContext(fs.readFileSync(path.join(__dirname, '..', 'js', 'netrules.js'), 'utf8'), { filename: 'netrules.js' });
let failed = 0; const say = (ok, name, text) => { if (!ok) failed++; console.log((ok ? 'ok   ' : 'FAIL ') + name.padEnd(12) + text); };
// a world whose machines all have these rules
const world = (o, rules) => { const make = F1.Race.create; F1.Race.create = c => { if (c.net) c.net.rules = rules; return make(c); }; try { return new World(o); } finally { F1.Race.create = make; } };
const T = {};

// more power behind the other players, on the own car alone; none for the leader, the AI drivers, or whoever the AI drives for
T.help = () => {
  const NETW = { D: 40, J: 15, loss: 0.02 }, w = world({ players: 3, field: 8, laps: 1, at: [0, 3, 7], net: NETW, auto: true }, { help: 1 }), bad = [], top = [0, 0, 0], P = F1.NetRules.P;
  const base = w.M.map(A => A.race.cars.map(c => c.spec.power));
  // (the AI drives here, and nobody is helped then; so the rules are told that a person does)
  let person = false; for (const A of w.M) { const aid = A.net.rules.aid; A.net.rules.aid = function () { const a = A.net.auto; A.net.auto = !person; aid.call(this); A.net.auto = a; }; }
  let t0 = 0; w.run(W => W.M.every(A => A.race.done), (W, A) => {
    const r = A.race; if (!r.green) return; if (!t0) t0 = W.t; person = W.t > t0 + 15;
    r.cars.forEach((c, i) => { const k = c.spec.power / base[A.m][i] - 1; if (c !== r.player && Math.abs(k) > 1e-9) bad.push('car ' + i); if (k < -1e-9 || k > P.helpMax + 1e-9) bad.push('too much ' + k); });
    const k = r.player.spec.power / base[A.m][r.player.id] - 1; if (W.t < t0 + 14 && k > 1e-9) bad.push('the AI at the wheel is helped'); if (k > top[A.m]) top[A.m] = k;
    const lead = A.net.humans.every(o => o === r.player || o.dist < r.player.dist); if (lead && A.lead0 && W.t - A.lead0 > 15 && k > 1e-3) bad.push('the leader is helped ' + k); A.lead0 = lead ? A.lead0 || W.t : 0;
  });
  const tb = w.M.map(A => table(A.race)), same = tb.every(t => t === tb[0]);
  say(!bad.length && same && !w.timeout && Math.max(...top) > 0.01, 'help', `3 players, 8 cars: at most ${top.map(k => (k * 100).toFixed(1) + ' %').join(', ')} more power; ${bad.length ? 'WRONG: ' + [...new Set(bad)].slice(0, 5).join('; ') : 'none for the leader, the AI drivers or a car the AI drives for a player'}; results ${same ? 'the same on all' : 'DIFFER'}`);
};

const names = process.argv.slice(2).length ? process.argv.slice(2) : Object.keys(T);
for (const n of names) { try { T[n](); } catch (e) { say(false, n, e.stack.slice(0, 500)); } }
process.exit(failed ? 1 : 0);
