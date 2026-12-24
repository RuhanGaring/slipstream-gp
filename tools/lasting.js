// lasting.js sc|pass|end : can a car's wrong place after a long silence reach anything that lasts? Nothing gets through between
// the machines for a while, neither states nor events (those come late, in order, as on the reliable channel).
// pass: the opposite, a guest is put 40 m further on under the safety car, past others: that must still cost 5 s
'use strict'; require('os').setPriority(19);
const { World, F1, table, TRACK } = require('./nettest'), HOW = process.argv[2] || 'sc', num = (s, d) => (process.env[s] || d).split(',').map(Number);
const silence = (w, spans) => { // spans: [from, to] in s, may grow
  const in_ = t => spans.find(q => t > q[0] && t < q[1]), send = w.send.bind(w); w.dark = t => !!in_(t);
  w.send = (a, b, kind, data) => { const q = kind === 'e' && in_(w.t); if (!q) return send(a, b, kind, data); const t = w.t; w.t = q[1] + (t - q[0]) * 1e-6; send(a, b, kind, data); w.t = t; };
};
const own = (w, id) => w.M[w.M[0].net.who[id] || 0].race.cars[id];
if (HOW !== 'end') for (const seed of num('SEEDS', '3,4,5')) for (const secs of num('SECS', '0,1,3,6,11')) {
  const spans = [], w = new World({ players: 2, field: 6, laps: 5, sc: 'on', netSeed: seed, net: { D: 40, J: 15, loss: 0.02 } }), H = w.M[0].race; silence(w, spans);
  let called = 0, from = 0, put = false; const pens = [], pen = H.cars.map(() => 0), real = [], order = [], pos = [];
  w.after = (A, k) => { // the true order: each car where its owner has it, at the same step
    const row = order[k] || (order[k] = []); for (const c of A.race.cars) if (!A.net.body[c.id]) row[c.id] = [c.dist, c.inPit || c.retired || c.incident || c.brain && c.brain.pit ? 1 : 0];
    if (A.m) return; pos[k] = H.cars.map(c => c.pos); H.cars.forEach((c, i) => { if (c.penalty !== pen[i]) { pens.push([k, i, c.penalty - pen[i], H.sc.state]); pen[i] = c.penalty; } }); };
  w.run(W => H.sc && from && W.t > from + (secs ? 2 * secs + 24 : 36), () => {
    if (!called && H.green && H.time > 22) { called = H.time; Object.assign(H.sc, { fired: true, state: 'pending', t: H.time + 0.5, car: H.cars[4] }); }
    if (HOW === 'pass' && from && !put && w.t > from + 3) { put = true; const A = w.M[1].race, c = A.cars[1], T = F1.Tracks, u = c.u, [x, y, h] = T.pointAt(A.track, (c.loc.s + 40) % A.track.L, c.loc.d); F1.Car.place(c, x, y, h); c.vx = Math.cos(h) * u; c.vy = Math.sin(h) * u; c.u = c.speed = u; T.locate(A.track, x, y, c.loc.i, c.loc); c.dist += 40; c.prevS = c.loc.s; }
    if (called && !from && H.time > called + 4) { from = w.t; if (secs) spans.push([w.t, w.t + secs], [w.t + secs + 12, w.t + 2 * secs + 12]); }
  });
  const passed = (i, k) => { for (let j = k - 480; j < k; j++) { const a = order[j], b = order[j + 1]; if (a && b) for (let o = 0; o < 6; o++) if (o !== i && a[o] && a[i] && b[o] && b[i] && !b[o][1] && a[i][0] < a[o][0] && b[i][0] > b[o][0]) return o; } return -1; };
  console.log(`seed ${seed}, silent twice for ${secs} s under the safety car: ` + (pens.length ? pens.map(([k, i, p, st]) => { const o = passed(i, k); return `car ${i} +${p} s at ${(k / 240 - called).toFixed(1)} s (${st}) ${o < 0 ? 'WRONG, passed nobody' : 'really passed car ' + o}`; }).join('; ') : 'no penalty') + (w.timeout ? ' TIMED OUT' : ''));
} else for (const seed of num('SEEDS', '3,4,5,6')) for (const [len, before] of [[0, 0], [12, 0.3], [12, 2], [6, 0.3], [3, 0.1], [12, -1.5]]) {
  // the same race once without silence tells when the first car is home; then once more, silent for LEN s until BEFORE s in front of that
  const o = { players: 3, field: 8, laps: 2, netSeed: seed, net: { D: 40, J: 15, loss: 0.02 } }; let at = 0;
  { const w = new World(o); w.run(() => w.M[0].race.chequered); at = w.t; }
  const w = new World(o), H = w.M[0].race, blue = []; silence(w, len ? [[at - before - len, at - before]] : []); const line = []; let last = 0;
  w.after = (A, k) => { for (const c of A.race.cars) if (!A.net.body[c.id] && c.lapTimes.length >= 2 && !line[c.id]) line[c.id] = c.lapTimes.reduce((s, l) => s + l.t, 0) + A.race.startTime; if (!A.m && !(k % 24)) blue.push(...(H.flags && H.flags.blue || [])); };
  w.run(W => W.M.every(A => A.race.done)); const tb = w.M.map(A => table(A.race)), want = H.cars.filter(c => line[c.id]).sort((a, b) => line[a.id] + a.penalty - line[b.id] - b.penalty).map(c => c.id), got = H.result.filter(c => c.lapTimes.length >= 2).map(c => c.id), off = Math.max(0, ...H.result.filter(c => line[c.id] && c.finished).map(c => Math.abs(c.finishTime - line[c.id])));
  console.log(`seed ${seed}, silent for ${len} s until ${before} s before the flag: order ${got.join(' ') === want.join(' ') ? 'as the owners have it' : 'WRONG ' + got.join(' ') + ' for ' + want.join(' ')}, times off by ${(off * 1000).toFixed(2)} ms at most, tables ${tb.every(x => x === tb[0]) ? 'the same' : 'DIFFER'}, not home ${H.result.filter(c => !c.finished).length}, points ${H.result.map(c => c.points).join(' ')}, penalties ${H.cars.map(c => c.penalty).join('')}, blue flags ${blue.length}${w.timeout ? ' TIMED OUT' : ''}`);
}
