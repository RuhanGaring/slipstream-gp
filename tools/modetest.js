// The rules of js/netrules.js without a browser: whole races on two or three machines over the made up network of
// tools/nettest.js, each with the simulation the game has.
//   node tools/modetest.js [name ...]     (no name: all of them)
const fs = require('fs'), path = require('path'), vm = require('vm');
const { World, F1, table } = require('./nettest'), refused = w => w.M.reduce((n, A) => n + A.net.bad, 0);
for (const f of ['netrules.js', 'netset.js', 'netprint.js']) vm.runInThisContext(fs.readFileSync(path.join(__dirname, '..', 'js', f), 'utf8'), { filename: f });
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

// what it is worth: two equal cars, one eight seconds behind the other; the gap at the line, lap by lap
T.gain = () => {
  const run = max => {
    const P = F1.NetRules.P, had = P.helpMax; P.helpMax = max; const w = world({ players: 2, field: 2, laps: 4, at: [0, 1], net: { D: 20, J: 5, loss: 0 } }, { help: 1 }), step = F1.Race.step;
    for (const A of w.M) { const aid = A.net.rules.aid; A.net.rules.aid = function () { A.net.auto = false; aid.call(this); A.net.auto = true; }; }
    F1.Race.step = (r, dt) => { const c = r.player, hold = c.id === 1 && r.green && r.time - r.startTime < 8, { x, y, h } = c; step(r, dt); if (hold) { Object.assign(c, { x, y, h }); c.vx = c.vy = c.r = c.u = c.v = c.speed = 0; } };
    w.run(W => W.M.every(A => A.race.done)); F1.Race.step = step; P.helpMax = had; const L = w.M.map(A => A.race.player.lapTimes.map(l => l.t)); let g = 0; return L[0].map((t, k) => (g += L[1][k] - t));
  };
  const a = run(0), b = run(F1.NetRules.P.helpMax), won = b[0] - b[1] - (a[0] - a[1]);
  say(won > 0.5 && won < 1.3 && b[3] > 1, 'gain', `gap at the line without help ${a.map(v => v.toFixed(2)).join(', ')} s, with it ${b.map(v => v.toFixed(2)).join(', ')} s`);
};

// A race by time: the leader's lap in which it is up is the last one, whoever's machine the leader is on, and everybody else
// is home at the next crossing of the line. How many laps it will be is never told too low
T.timed = () => {
  const secs = 130, w = world({ players: 3, field: 6, laps: 9, at: [0, 2, 5], net: { D: 60, J: 25, loss: 0.03 } }, { len: secs, aids: 'some' }), bad = new Set(); let said = 0;
  for (const A of w.M) A.race.player.assist.brakeHelp = 1;
  w.run(W => W.M.every(A => A.race.done), (W, A) => {
    const r = A.race; if (!r.green) return; if (r.player.assist.brakeHelp) bad.add('brake help is on on machine ' + A.m); if (!r.chequered && r.cars.some(c => c.lapTimes.length >= r.laps)) bad.add(`${r.laps} laps told, and one has them`); if (r.time - r.startTime < secs && (r.chequered || r.cars.some(c => c.finished))) bad.add('over before its time'); if (A.m === 0 && !said && r.chequered) said = r.chequerT - r.startTime;
  });
  // (each car's crossings of the line on its own machine)
  const at = w.M[0].race.cars.map(c => { const A = w.M.find(A => !A.net.body[c.id]) || w.M[0], o = A.race.cars[c.id]; let t = 0; return o.lapTimes.map(l => (t += l.t)); }), n = Math.max(...at.map(L => L.filter(t => t < secs).length)) + 1, first = Math.min(...at.map(L => L[n - 1] || 1e9));
  const tb = w.M.map(A => table(A.race)), same = tb.every(t => t === tb[0]), R = w.M[0].race.result;
  if (Math.abs(said - first) > 0.02) bad.add(`the flag fell at ${said.toFixed(2)} s, the leader crossed at ${first.toFixed(2)}`); if (R.some(c => c.finished && c.finishTime < first - 0.02)) bad.add('somebody is home before the winner');
  say(!bad.size && same && !w.timeout && !refused(w), 'timed', `130 s: the flag at ${said.toFixed(1)} s after ${n} laps, laps by place ${R.map(c => c.lapTimes.length).join(' ')}; results ${same ? 'the same on all' : 'DIFFER ' + tb.join(' | ')}${bad.size ? '; WRONG: ' + [...bad].join('; ') : ''}`);
};

// one lap after the other the last car goes; the host says who, by the time at the line, however late the news of it comes
T.knockout = () => {
  const w = world({ players: 3, field: 5, laps: 4, at: [0, 2, 4], net: { D: 60, J: 25, loss: 0.03 } }, { k: 'knockout' }), bad = []; let n = 0;
  w.run(W => W.M.every(A => A.race.done), (W, A) => {
    if (A.m || A.net.rules.outs.length === n) return; n = A.net.rules.outs.length;
    // (at the line of lap n, on each car's own machine)
    const r = A.race, id = A.net.rules.outs[n - 1], at = i => { const O = W.M[A.net.who[i]].race.cars[i], l = O.lapTimes; if (l.length < n) return 1e9; let t = O.lapStart; for (let k = l.length - 1; k >= n; k--) t -= l[k].t; return t; };
    const run = r.cars.filter(c => !A.net.rules.outs.slice(0, n - 1).includes(c.id)); if (run.some(c => at(c.id) > at(id) + 1e-3 && at(id) < 1e9)) bad.push(`lap ${n}: car ${id} at ${at(id).toFixed(2)}, all: ${run.map(c => c.id + ' ' + at(c.id).toFixed(2))}`);
  });
  const tb = w.M.map(A => table(A.race)), same = tb.every(t => t === tb[0]), R = w.M[1].race.result, rest = R.slice().reverse().slice(0, n).map(c => c.id), wrong = refused(w);
  say(!bad.length && same && !w.timeout && n === 3 && rest.join() === w.M[0].net.rules.outs.join() && !wrong && R.every((c, k) => c.points === (c.finished && !c.retired ? F1.Data.POINTS[k] : 0)), 'knockout', `5 cars, 4 laps: ${n} out, one a lap, ${bad.length ? 'WRONG ' + bad[0] : 'each the last at the line'}; laps by place ${R.map(c => c.lapTimes.length).join(' ')}; results ${same ? 'the same on all' : 'DIFFER ' + tb.join(' // ')}; refused ${wrong}`);
  // a guest cannot send anybody out
  const net = w.M[0].net, b = net.bad; say(!net.hear(1, ['out', 0, 100, 5]) && net.bad === b + 1 && !w.M[1].net.hear(0, ['out', 0, -4, 5]) && !w.M[1].net.hear(0, ['out', 19, 100, 5]), 'knockout', 'an order from a guest, or a wrong one, is refused');
};

// a fixed time: the best lap counts, nobody touches or slows anybody, whoever leaves keeps the lap they had
T.attack = () => {
  const secs = 200, w = world({ players: 3, field: 3, laps: 50, at: [0, 1, 2], net: { D: 60, J: 25, loss: 0.03 } }, { k: 'attack', t: secs }), bad = new Set(); let near = 1e9, up = 0, kept = null;
  w.run(W => W.M.every(A => A.gone || A.race.done), (W, A) => {
    const r = A.race; if (!r.green) return; const T0 = r.time - r.startTime, p = r.player;
    for (const c of r.cars) for (const o of r.cars) if (c !== o) near = Math.min(near, Math.hypot(c.x - o.x, c.y - o.y));
    if (p.wheels.some(v => v.wear > 0.5)) bad.add('tyres wear'); if (Math.abs(p.fuel - F1.NetRules.P.fuel) > 1) bad.add('fuel ' + p.fuel); if (p.slip > 0 || p.dfMul < 1) bad.add('slipstream'); if (A.net.contacts) bad.add('contact');
    if (r.chequered && !up) { up = r.chequerT - r.startTime; } if (T0 < secs - 1 && r.chequered) bad.add('too early');
    if (!kept && A.m === 0 && T0 > secs * 0.75 && r.cars[2].bestLap) { kept = r.cars[2].bestLap; W.drop(2); }
    if (r.order.length === 3 && T0 > 5 && !r.done) { const b = r.order.map(c => A.net.rules.best(c)); if (b.some((t, k) => k && t < b[k - 1])) bad.add('order'); }
  });
  const M = w.M.filter(A => !A.gone), tb = M.map(A => table(A.race)), same = tb.every(t => t === tb[0]), R = M[1].race.result, lap = R.map(c => c.bestLap);
  say(!bad.size && same && !w.timeout && Math.abs(up - secs) < 0.1 && lap.every((t, k) => !k || t >= lap[k - 1]) && R.every(c => c.finishTime === c.bestLap) && (!kept || Math.abs(R.find(c => c.id === 2).bestLap - kept) < 0.002) && !refused(w), 'attack', `3 players, ${secs} s: flag at ${up.toFixed(1)} s, best laps ${lap.map(t => t && t.toFixed(3)).join(', ')}${kept ? ', the one who left keeps ' + kept.toFixed(3) : ''}; nearest two cars ${near.toFixed(1)} m; ${bad.size ? 'WRONG: ' + [...bad].join(', ') : 'no contact, no wear, no slipstream'}; results ${same ? 'the same on all' : 'DIFFER ' + tb.join(' // ')}; refused ${refused(w)}`);
};

// somebody comes to watch in the middle: they see who is out already, and the lap that somebody who left has kept
T.watch = () => {
  const NETW = { D: 40, J: 10, loss: 0.01 }, make = F1.Race.create;
  for (const [kind, ru, o, at] of [['knockout', { k: 'knockout' }, { players: 2, field: 5, laps: 4, at: [0, 2] }, 150], ['attack', { k: 'attack', t: 260 }, { players: 3, field: 3, laps: 50, at: [0, 1, 2] }, 210]]) {
    const w = world(Object.assign({ net: NETW }, o), ru), H = w.M[0]; let W = null, bad = 0, gone = false;
    F1.Race.create = c => { if (c.net) c.net.rules = ru; return make(c); };
    try {
      w.run(X => X.M.filter(A => !A.gone).every(A => A.race.done), (X, A) => {
        const t = H.race.time; if (kind === 'attack' && !gone && t > 190) { gone = true; w.drop(2); }
        if (!W && t > at && A === H) { W = w.watcher(o.players); H.net.mail({ join: o.players }); W.t0 = t; }
        if (W && A === W && !W.race.done && !H.race.done && t > W.t0 + 3 && Math.abs(W.step - H.step) < 5) { const f = r => (kind === 'knockout' ? r.cars.map(c => +c.finished).join('') : r.order.map(c => c.id).join('')); W.not = f(W.race) === f(H.race) ? 0 : (W.not || 0) + 1; if (W.not > 60) bad++; }
      });
    } finally { F1.Race.create = make; }
    const tb = w.M.filter(A => !A.gone).map(A => table(A.race)), same = tb.every(t => t === tb[0]); say(same && !bad && !w.timeout && !refused(w), 'watch', `${kind}: joined at ${W.t0.toFixed(0)} s, ${bad ? 'saw something else for ' + bad + ' frames' : 'sees the same order and the same cars out'}; results ${same ? 'the same on all' : 'DIFFER ' + tb.join(' // ')}; refused ${refused(w)}`);
  }
};

const names = process.argv.slice(2).length ? process.argv.slice(2) : Object.keys(T);
for (const n of names) { try { T[n](); } catch (e) { say(false, n, e.stack.slice(0, 500)); } }
process.exit(failed ? 1 : 0);
