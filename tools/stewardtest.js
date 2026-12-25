#!/usr/bin/env node
// Who caused it? Staged contacts between real cars of the race, each with an answer known beforehand, each to both sides
// (js/stewards.js). The cars are led along set paths until they touch; from then on the race itself decides what happens.
//   node tools/stewardtest.js [part of a name] [-v]
'use strict';
process.env.GEN2 = '1'; { const os = require('os'); os.setPriority(os.constants.priority.PRIORITY_BELOW_NORMAL); }
const say = console.log; console.log = () => {};
const F1 = require('./load')(['util.js', 'tracks.js', 'car.js', 'damage.js', 'softbody.js', 'raceline.js', 'lines.js', 'limits.js', 'data.js', 'ai.js', 'race.js', 'flashback.js']);
console.log = say;
const R = F1.Race, T = F1.Tracks, DT = 1 / 240, LEN = 5.6, args = process.argv.slice(2), only = args.find(a => a[0] !== '-'), loud = args.includes('-v');

// ---------- places: a straight and a corner to either side ----------
const track = process.env.TRACK || 'silverstone', tr = R.getTrack(track), N = tr.N, ds = tr.ds, wr = i => ((i % N) + N) % N;
const most = (i, a, b) => { let m = 0; for (let x = a; x <= b; x += ds) m = Math.max(m, Math.abs(tr.kap[wr(i + Math.round(x / ds))])); return m; };
const near = (i, side) => { for (let x = -150; x < 160; x += ds) { const j = wr(i + Math.round(x / ds)); if (!isNaN(tr.pit.off[j])) return true; } return false; };
let straight = -1; for (let i = 0; i < N && straight < 0; i++) if (most(i, -260, 420) < 1 / 700 && !near(i)) straight = i;
// (a corner: the sharpest point, with a straight before it)
const corner = side => { let best = -1, bk = 0; for (let i = 0; i < N; i++) { const k = tr.kap[i] * side; if (k > 1 / 25 || k < 1 / 110 || k < most(i, -40, 40) || near(i) || most(i, -230, -75) > 1 / 420) continue; if (k > bk) { bk = k; best = i; } } return best; };
const corners = { 1: corner(1), '-1': corner(-1) };

// ---------- one staged contact ----------
// at: 'straight' or 'corner'; ways: for each car, t (s, contact expected about 0) -> [m along from the place, m across
// (positive: towards the inside of the corner, or to the side under test), brake]
function stage(c, side) {
  const race = R.create({ track, mode: c.mode || 'sim', laps: 5, difficulty: 3, team: 0, driver: 0, grid: 1, field: Math.max(3, c.field || 3), seed: 5, weather: 'dry', safetyCar: 'off', mandatory: false, collisions: c.level || 'normal', assists: { damage: c.damage || 'full' } });
  race.autoPlayer = true; race.thinkOff = true;
  while (!race.green) R.step(race, DT);
  const i0 = c.at === 'corner' ? corners[side] : straight, s0 = i0 * ds, cars = race.cars, t0 = race.time, from = c.from || -5.6;
  if (i0 < 0) throw Error('no such place on ' + track);
  const ways = typeof c.ways === 'function' ? c.ways(halfAt(c, side), tr.prof[wr(i0)]) : c.ways, seen = [], ev = [], drive = F1.AI.drive; let led = true, hit = null;
  if (!c.lap1) cars.forEach(q => { q.lap = 2; });
  // (line: where the racing line runs there, for this case alone)
  const off = tr.line.off; if (c.line) { tr.line.off = off.slice(); for (let x = -200; x < 100; x += ds) tr.line.off[wr(i0 + Math.round(x / ds))] = c.line(x) * side; }
  const put = (q, w, t) => {
    const p = w(t), n = w(t + 1e-3), s = (((s0 + p[0]) % tr.L) + tr.L) % tr.L, i = Math.floor(s / ds) % N, d = p[1] * side;
    const [x, y, h] = T.pointAt(tr, s, d), vs = (n[0] - p[0]) / 1e-3 * (1 - tr.kap[i] * d), vd = (n[1] - p[1]) / 1e-3 * side;
    if (!q.staged) { F1.Car.place(q, x, y, h); q.staged = true; }
    q.x = x; q.y = y; q.h = h + Math.atan2(vd, Math.max(vs, 1)) + (p[3] || 0); q.vx = Math.cos(h) * vs - Math.sin(h) * vd; q.vy = Math.sin(h) * vs + Math.cos(h) * vd; q.u = vs;
    q.speed = Math.hypot(q.vx, q.vy); q.r = p[3] ? q.r : vs * tr.kap[i]; T.locate(tr, x, y, i, q.loc); q.prevS = q.loc.s; q.dist = s0 + p[0] + tr.L; q.ghostT = 0; q.wheels.forEach(o => { if (!p[3]) o.omega = vs / 0.36; });
  };
  F1.AI.drive = (rc, q, dt) => { const w = ways[cars.indexOf(q)]; if (led && w) { q.ctl.throttle = 0.4; q.ctl.brake = w(race.time - t0 + from)[2] || 0; q.ctl.steer = 0; } else drive(rc, q, dt); };
  try {
    for (let k = 0; k < 240 * (c.last || 11.5) && !race.done; k++) {
      const t = race.time - t0 + from;
      if (led) cars.forEach((q, n) => { if (ways[n]) put(q, ways[n], t); });
      R.step(race, DT);
      for (const e of race.fx) if (e.type === 'car' && !(c.pair && !c.pair.every(k => cars[k] === e.car || cars[k] === e.other))) { if (!hit) hit = { t, power: 0 }; hit.power = Math.max(hit.power, e.power); if (!c.hold || t > c.hold) led = false; }
      for (const e of race.events) if (e.type === 'penalty' && e.other || e.type === 'steward') ev.push((race.time - t0 + from).toFixed(1) + ' ' + (e.type === 'penalty' ? 'car ' + cars.indexOf(e.car) + ' ' : '') + e.text);
      race.fx.length = 0; race.events.length = 0;
      if (t > (c.until || 0.6)) led = false;
      if (c.each) c.each(race, t, seen);
    }
  } finally { F1.AI.drive = drive; tr.line.off = off; }
  const log = F1.Stewards.log(race), pen = cars.map((q, n) => (q.collisionPen || log.filter(x => x.fault === q).reduce((a, x) => a + x.sec, 0)));
  return { n: ways.length, hit, pen, log, ev, cars, seen, race };
}

// brings car c up behind car a, dv faster than he is, and into him at the time t1 (from 1.5 s before: whoever was put there
// a moment ago is not ruled on; on the way he passes through the others)
function ram(c, a, dv, t, t1) {
  if (t < t1 - 1.5 || t > t1) return;
  const s = a.loc.s - LEN - 0.3 - dv * (t1 - t), [x, y, h] = T.pointAt(tr, (s + tr.L) % tr.L, a.loc.d), v = a.speed + dv;
  F1.Car.place(c, x, y, h); c.vx = Math.cos(h) * v; c.vy = Math.sin(h) * v; c.u = c.speed = v; c.wheels.forEach(o => { o.omega = v / 0.36; });
  T.locate(tr, x, y, a.loc.i, c.loc); c.dist = a.dist - LEN - 0.3 - dv * (t1 - t); c.prevS = c.loc.s; c.ghostT = t1 - t > 0.1 ? 0.2 : 0;
}

// ---------- paths ----------
const go = (s, d, v) => t => [s + v * t, d, 0];
const ease = (t, a, b) => { const u = Math.max(0, Math.min(1, (t - a) / (b - a))); return u * u * (3 - 2 * u); };
const over = (s, d0, d1, a, b, v, br = 0) => t => [s + v * t, d0 + (d1 - d0) * ease(t, a, b), br];
// braking from v0 to v1 with g until t = at, then constant; s = 0 at t = 0
const slow = (s, d, v0, v1, g, at) => t => { const T0 = at - (v0 - v1) / g, dd = typeof d === 'function' ? d(t) : d; let x; if (t >= at) x = v1 * t; else if (t >= T0) { const u = at - t; x = v1 * at - (v1 * u + g * u * u / 2); } else { const u = at - T0; x = v1 * at - (v1 * u + g * u * u / 2) - v0 * (T0 - t); } return [s + x, dd, t >= T0 && t < at ? 0.9 : 0]; };
// (how far the edge of the road is from its middle, where the cars meet)
const halfAt = (c, side) => (c.at === 'corner' ? tr.hwA[wr(corners[side] + Math.round(30 / ds))] : tr.hwA[straight]);

// fault: the car that must be blamed, or null; sec: what it costs, if that is certain
const V = 60, W = 26;
const CASES = [
  { name: 'ran into the back on a straight', at: 'straight', ways: [go(0, 1, V), go(-LEN, 1.2, V + 9)], fault: 1 },
  { name: 'ran into the back while braking', at: 'corner', ways: (half, vc) => [slow(-45, 0.5, 78, vc, 36, 0.8), slow(-45 - LEN, 0.6, 79, vc + 12, 36, 0.9)], fault: 1 },
  { name: 'did not brake for the corner at all', at: 'corner', ways: (half, vc) => [slow(-45, 0.5, 78, vc, 36, -0.3), go(-45 - LEN, 0.6, 78)], fault: 1 },
  { name: 'the one in front had to stop, no time to react', at: 'straight', ways: [slow(0, 1, 60, 10, 38, 0), slow(-LEN, 1.2, 60, 38, 36, 0), t => [9 + 9 * t, 1, 0]], fault: null, pair: [0, 1] },
  { name: 'braked far too late behind a car on his line', at: 'corner', line: x => -2.4 + 3.2 * ease(x, -75, -28), ways: (half, vc) => [t => { const q = slow(-30, 0, 74, vc * 0.8, 18, 0.1)(t); return [q[0], -2.4 + 3.2 * ease(q[0], -75, -28), q[2]]; }, slow(-30 - LEN, 0.4, 74, 50, 34, 0.3)], fault: 1, why: 'came too late' },
  { name: 'both braked at once, no brake test', at: 'straight', ways: [slow(0, 1, 60, 38, 26, 0.3), slow(-LEN, 1.2, 66, 47, 24, 0.3)], fault: 1 },
  // the car in front is hit from behind, and it is his doing
  { name: 'crossed in front of a faster car', at: 'straight', ways: [over(LEN + 0.8, -1.6, 0.9, -0.4, 0.05, V), go(0, 1, V + 8)], fault: 0 },
  { name: 'passed and cut across the nose', at: 'straight', ways: [over(LEN * 0.84, -1.6, 1, -0.4, 0.05, V + 5), go(0, 1, V)], fault: 0 },
  { name: 'brake test', at: 'straight', ways: [slow(0, 1, V, 25, 35, 0.6), go(-6.3 - LEN, 1, V)], fault: 0, why: 'braked hard' },
  { name: 'brake test from far behind', at: 'straight', ways: [slow(0, 1, V + 10, 12, 30, -1.2), go(-5.6, 1, V + 5)], fault: 1 },
  { name: 'unsafe return right in front of another', at: 'straight', ways: half => [over(LEN + 1, half + 3.4, half - 3, -0.9, -0.1, 40), go(0, half - 3.1, V)], fault: 0 },
  { name: 'moved a second time to defend', at: 'straight', ways: [t => [LEN + 0.9 + V * t, 1.6 - 3.8 * ease(t, -3, -2.2) + 3.2 * ease(t, -1, -0.4), 0], go(0, 1, V + 6)], fault: 0 },
  { name: 'went wide for the corner and turned in', at: 'corner', ways: [slow(-20, t => 0.4 - 3 * ease(t, -3.4, -2.2) + 4.6 * ease(t, -1, 0.1), 60, W, 30, -0.4), slow(-20 - LEN, 1.6, 60, W + 6, 30, 0)], not: 0 },
  { name: 'moved over while braking', at: 'corner', ways: [slow(-22, t => 1.8 - 2.8 * ease(t, -0.35, 0.2), 74, W, 34, 1), t => [-22 - LEN - 1.8 + slow(0, 0, 74, W, 34, 1)(t)[0] + 6 * t, -1, t > -0.4 ? 0.9 : 0]], fault: 0 },
  // the honest opposite: the one behind is at fault, or nobody
  { name: 'one clean defensive move, then hit', at: 'straight', ways: [over(LEN, -1.6, 1, -4, -3.2, V), go(0, 1, V + 5)], fault: 1 },
  { name: 'braked early for the corner', at: 'corner', ways: (half, vc) => [slow(-60, 0.5, 78, vc, 20, 0.6), slow(-60 - LEN, 0.6, 79, vc + 10, 24, 0.7)], fault: 1 },
  { name: 'braked for a slow car in front of him', at: 'straight', ways: [slow(0, 1, 60, 20, 30, 0.6), go(-16.4, 1, 58), t => [14 + 19 * t, 1, 0]], fault: 1, pair: [0, 1] },
  { name: 'pulled in behind too close', at: 'straight', ways: [go(0, 1, V), over(-LEN + 0.2, -1.6, 0.8, -0.7, 0, V + 8)], fault: 1 },
  { name: 'swerved into the car beside', at: 'straight', ways: [over(0.4, -2.2, 0.6, -0.55, 0.15, V), go(0, 1.4, V)], fault: 0 },
  { name: 'pushed the car beside off the road', at: 'straight', ways: half => [over(0.8, half - 5.6, half - 2.4, -1.3, 0.3, V), go(0, half - 1.5, V)], fault: 0 },
  { name: 'both moved to the middle', at: 'straight', ways: [over(0, -2.4, 0, -0.9, 0.1, V), over(0.3, 2.4, 0, -0.9, 0.1, V)], fault: null },
  { name: 'moved over, room left', at: 'straight', ways: [over(0.4, -4.4, -1.9, -1.6, 0.2, V), go(0, -0.6, V)], fault: null },
  { name: 'a light touch, nothing came of it', at: 'straight', ways: [over(0.3, -2.5, 0, -1.2, 0.6, V), go(0, 1.0, V)], until: 1, fault: null },
  { name: 'hit a car that just began to spin', at: 'straight', ways: [t => [V * t - (t < -1.5 ? 0 : 15 * (t + 1.5) ** 2), 0.6, 0, t < -1.5 ? 0 : (t + 1.5) * 2.2], go(-37, 0.4, V)], fault: null },
  { name: 'hit a car standing in sight for seconds', at: 'straight', ways: [t => [4 + 1.5 * t, 0.6, 1, 1.3], go(-1, 0.4, V)], fault: 1 },
  { name: 'hit a crawling car in sight for seconds', at: 'straight', ways: [go(4, 0.6, 15), go(-1, 0.4, V)], fault: 1 },
  { name: 'hit a crawling car behind the bend', at: 'corner', ways: [t => [26 + 6 * t, 0.4, 0], t => [21 + 45 * t, 0.4, 0]], fault: null },
  { name: 'hit a crawling car another one had hidden', at: 'straight', ways: [go(4, 0.6, 15), go(-1, 0.4, V), t => [15 + V * t, 0.4 - 3 * ease(t, -0.75, -0.25), 0]], fault: null },
  { name: 'came back onto the road into another', at: 'straight', ways: half => [over(0.8, half + 3.4, half - 2.6, -0.95, 0.25, V - 5), go(0, half - 3.2, V)], fault: 0 },
  { name: 'hit a slow car that came back onto the road', at: 'straight', ways: half => [over(LEN + 1, half + 3.4, half - 3, -1.2, -0.1, 30), go(0, half - 3.1, V)], not: 1 },
  { name: 'chain: pushed into the car in front', at: 'straight', hold: 0.02, ways: [go(LEN + 0.9, 1, V), go(0.6, 1.1, V), go(-LEN, 1.1, V + 13)], fault: 2, not: 1 },
  { name: 'dive too late, nose at the rear wheel', at: 'corner', ways: [slow(0, t => -3.2 + 5 * ease(t, -1.5, 0.2), 70, W, 38, -0.3), slow(-LEN * 0.62, t => 3.4, 77, W + 5, 42, 0.1)], fault: 1 },
  { name: 'dive too late, did not make the corner', at: 'corner', ways: [slow(0, t => -1 - 0.3 * ease(t, -1.2, 0), 66, W, 38, -0.5), slow(1.5, t => 3.2 - 3 * ease(t, -0.6, 0.4), 80, W + 9, 42, 0.05)], fault: 1 },
  { name: 'turned in on a car beside the mirror', at: 'corner', ways: half => [slow(0.5, t => -3.4 + (half + 1) * ease(t, -1.2, 0.2), 66, W, 36, -0.6), slow(0.7, half - 1.5, 66, W, 36, -0.6)], fault: 0 },
  { name: 'no room at the exit, the other level', at: 'corner', ways: half => [slow(0, t => 2.4 - (half + 0.4) * ease(t, 0.1, 1.5), 60, W, 36, -0.8), slow(0.9, t => -(half - 1.4), 60, W + 0.4, 36, -0.8)], until: 2, fault: 0 },
  { name: 'took his line at the exit, the other well behind', at: 'corner', ways: half => [slow(0, t => 2.4 - (half + 0.4) * ease(t, 0.1, 1.5), 60, W, 36, -0.8), slow(-LEN * 0.55, t => -(half - 1.4), 60, W, 36, -0.8)], until: 2, fault: null },
  { name: 'side by side with room, both gave a little', at: 'corner', ways: [slow(0, t => -1.9 + 1 * ease(t, -0.8, 0.3), 60, W, 36, -0.8), slow(0.4, t => 1.9 - 1 * ease(t, -0.8, 0.3), 60, W, 36, -0.8)], fault: null },
  { name: 'too close to call who had the corner', at: 'corner', ways: half => [slow(0, t => -3.4 + (half + 1) * ease(t, -1.2, 0.2), 60, W, 36, -0.8), slow(-1.1, half - 1.5, 60, W, 36, -0.8)], fault: null },
  { name: 'first lap, in the pack', at: 'corner', lap1: true, field: 7, ways: half => [slow(0, t => 2.4 - (half + 0.4) * ease(t, 0.1, 1.5), 60, W, 36, -0.8), slow(0.9, t => -(half - 1.4), 60, W + 0.4, 36, -0.8), slow(-9, 1, 60, W, 36, -0.8), slow(-9, -3, 60, W, 36, -0.8), slow(-17, 1, 60, W, 36, -0.8), slow(-17, -3, 60, W, 36, -0.8)], until: 2, fault: 0, milder: true },
  { name: 'time trial: no stewards', at: 'straight', mode: 'tt', ways: [go(0, 1, V)], none: true },
  { name: 'arcade: no stewards', at: 'straight', mode: 'arcade', ways: [go(0, 1, V), go(-LEN, 1.2, V + 9)], none: true },
  { name: 'option off', at: 'straight', level: 'off', ways: [go(0, 1, V), go(-LEN, 1.2, V + 9)], none: true },
];

let bad = 0, n = 0; const t0 = Date.now();
say(`${tr.name}: straight at ${Math.round(straight * ds)} m, corners at ${Math.round(corners[1] * ds)} m (${Math.round(1 / tr.kap[corners[1]])} m) and ${Math.round(corners[-1] * ds)} m (${Math.round(-1 / tr.kap[corners[-1]])} m)`);
for (const c of CASES) {
  if (only && !c.name.includes(only)) continue;
  for (const side of [1, -1]) {
    n++; const r = stage(c, side), first = r.log[0], blamed = r.pen.map((p, i) => (p ? i : -1)).filter(i => i >= 0);
    // (only the contacts of the staged cars with each other, the first of each pair)
    const f = r.log.find(x => (c.fault == null ? x : r.cars.indexOf(x.fault) === c.fault)) || first, faults = r.log.slice(0, r.n === 3 ? 2 : 1).map(x => (x.fault ? r.cars.indexOf(x.fault) : null));
    let ok;
    if (c.none) ok = !r.log.length && !r.ev.length;
    else if (!r.hit) ok = false;
    else if (c.fault != null) ok = faults.includes(c.fault) && !faults.some(x => x != null && x !== c.fault);
    else ok = c.not != null ? !faults.includes(c.not) && !blamed.includes(c.not) : faults.every(x => x == null) && !blamed.length;
    if (c.why && !r.log.some(x => x.why.startsWith(c.why))) ok = false; // (the right car for the wrong reason is no proof)
    if (!ok) bad++;
    say(`${ok ? 'ok  ' : 'FAIL'}  ${c.name}, ${side > 0 ? 'right' : 'left'}: ${c.none ? 'nothing' : r.hit ? `${r.hit.power.toFixed(1)} m/s, ` + r.log.slice(0, 3).map(x => `${r.cars.indexOf(x.a)} and ${r.cars.indexOf(x.b)}: ${x.fault ? 'car ' + r.cars.indexOf(x.fault) : 'nobody'} (${x.why}), ${x.sec} s`).join('; ') : 'they never touched'}`);
    if (loud || !ok) say('        ' + r.ev.join(' | '));
  }
}
// ---------- a flashback, a second heavy one, the end of the race ----------
const check = (name, ok, what) => { if (only && !name.includes(only)) return; n++; if (!ok) bad++; say(`${ok ? 'ok  ' : 'FAIL'}  ${name}: ${what}`); };
if (!only || ['flashback', 'second', 'end', 'third', 'host and AI'].some(w => only.includes(w))) {
  const HIT = { at: 'straight', ways: [go(0, 1, V), go(-LEN, 1.2, V + 9)] };
  {
    let ring = null, given = 0, after = null, left = 0, asked = 0;
    const r = stage({ ...HIT, last: 16, each: (race, t) => {
      if (!ring) ring = new F1.Flashback.Ring(race, { step: 0.25, span: 30 });
      if (after == null) { ring.capture(); given = Math.max(given, race.cars[1].penalty); }
      if (t > 5 && after == null) { ring.rollback(race.time - 7); after = race.cars[1].penalty; race.cars[1].ghostT = 1e9; }
      else if (after != null) { left = Math.max(left, race.cars[1].penalty); asked = F1.Stewards.log(race).length; }
    } }, 1);
    check('flashback takes the penalty back', given > 0 && after === 0 && left === 0 && asked === 0, `+${given} s given, ${after} after going back 7 s, ${left} s when nothing happened the second time, ${asked} matters open`); void r;
  }
  {
    // (the ruling itself goes back too: to a moment after the hit and before the ruling; it is then given once more)
    let ring = null, seen = [], done = false;
    stage({ ...HIT, last: 16, each: (race, t) => { if (!ring) ring = new F1.Flashback.Ring(race, { step: 0.25, span: 30 }); if (!done) ring.capture(); const p = race.cars[1].penalty; if (p !== seen[seen.length - 1]) seen.push(p); if (t > 5 && !done) { done = true; ring.rollback(race.time - 3); } } }, 1);
    check('flashback to before the ruling', seen.length === 4 && seen[0] === 0 && seen[2] === 0 && seen[1] > 0 && seen[1] === seen[3], 'penalty ' + seen.join(', then ') + ' s');
  }
  {
    const r = stage({ ...HIT, last: 12, each: race => { const L = F1.Stewards.log(race); if (!L.length || L[0].kept) return; if (!L.some(x => x.kept)) L.unshift({ kept: 1, done: true, doneAt: 0, t: 0, a: race.cars[1], b: race.cars[2], fault: race.cars[1], sec: 10 }); } }, 1), x = r.log[r.log.length - 1];
    check('second heavy one', x.sec === 20, '+' + x.sec + ' s');
  }
  // (several players: the host hears of the hit from the machines, here number 0 with car 0 and number 1 with car 1)
  // each says whom it holds at fault, by its own picture (car 1 where nothing else is said)
  for (const [what, tell, want, power] of [
    ['both machines felt it', (say, a, b, p) => { say(a, b, 0, p); say(b, a, 1, p); }, true],
    ['only one machine felt it', (say, a, b, p) => say(b, a, 1, p), false],
    ['one machine told it for both', (say, a, b, p) => { say(b, a, 1, p); say(a, b, 1, p); }, false],
    ['one of them made it bigger', (say, a, b, p) => { say(a, b, 0, 4); say(b, a, 1, 140); }, true, 4],
    ['one of them saw nobody at fault', (say, a, b, p) => { say(a, b, 0, p); say(b, a, 1, p, null); }, null],
    ['each holds the other at fault', (say, a, b, p) => { say(a, b, 0, p, b); say(b, a, 1, p, a); }, null],
    ['both hold the wrong one at fault', (say, a, b, p) => { say(a, b, 0, p, a); say(b, a, 1, p, a); }, null],
    ['a hit with a car far away', (say, a, b, p, c) => { c.x += 300; say(a, c, 0, p); say(c, a, 1, p); c.x -= 300; }, false],
    ['no number for the force', (say, a, b) => { say(a, b, 0, NaN); say(b, a, 1, NaN); }, false],
  ]) {
    const own = F1.Stewards.contact; let once = false, r;
    F1.Stewards.contact = (race, a, b, p) => { if (once) return; once = true; const C = race.cars; race.net = { host: true, who: C.map((c, i) => (i ? 1 : 0)), humans: [] }; try { tell((x, y, by, w, seen = C[1]) => F1.Stewards.report(race, x, y, by, w, undefined, seen), C[0], C[1], p, C[2]); } finally { race.net = null; } };
    try { r = stage({ ...HIT, last: 13 }, 1); } finally { F1.Stewards.contact = own; }
    const x = r.log[0], sec = r.cars[1].penalty; check('end of the line: ' + what, (want ? sec > 0 : !sec && !r.cars[0].penalty && (want == null || !r.ev.length)) && (power == null || x.power === power), sec ? `+${sec} s, ${x.power.toFixed(1)} m/s` : 'no penalty, ' + (r.ev.length ? 'a racing incident' : 'no message'));
  }
  {
    // (a light touch, and two and a half seconds later a third car hits the same one hard: that is not the first one's doing)
    const r = stage({ at: 'straight', ways: [go(0, 1, V), go(-LEN, 1.2, V + 3.6)], last: 15, each: (race, t) => { ram(race.cars[2], race.cars[0], 16, t, 2.8); } }, 1), [x, y] = r.log, C = r.cars, dmg = q => Math.max(0, ...(q.harm || []).map(h => h.dmg));
    check('a third car hits the same one later', r.log.length >= 2 && x.fault === C[1] && !x.sec && y.fault === C[2] && y.sec >= 10 && dmg(x) < 0.03 && dmg(y) > 0.12, r.log.map(q => `${q.power.toFixed(1)} m/s, damage ${dmg(q).toFixed(2)}, car ${C.indexOf(q.fault)} +${q.sec} s, ${q.why}`).join('; '));
  }
  // (the same in a room: each hit is told by both machines, but only a while after the touch: the first one after first s, the
  // third car's after wait s. At 3.5 s it falls into the 4 s that count and is told after them)
  for (const [ram1, first, wait] of [[2.8, 0.3, 0.3], [2.8, 0.9, 0.9], [2.8, 1.6, 1.6], [3.5, 0.1, 0.3], [3.5, 0.1, 0.9], [3.5, 0.1, 1.6]]) {
    const direct = F1.Stewards.contact, post = []; let r;
    F1.Stewards.contact = (race, a, b, p) => { if (!post.some(q => q.a === a && q.b === b || q.a === b && q.b === a)) post.push({ a, b, p, at: race.time }); };
    try {
      r = stage({ at: 'straight', ways: [go(0, 1, V), go(-LEN, 1.2, V + 3.6)], last: 17, each: (race, t) => {
        ram(race.cars[2], race.cars[0], 16, t, ram1);
        for (const q of post) if (!q.told && race.time >= q.at + (q === post[0] ? first : wait)) { q.told = true; race.net = { host: true, who: race.cars.map((c, i) => i), humans: [] }; for (const [x, y] of [[q.a, q.b], [q.b, q.a]]) F1.Stewards.report(race, x, y, race.cars.indexOf(x), q.p, q.at, F1.Stewards.view(race, x, y, q.p, q.at)); race.net = null; }
      } }, 1);
    } finally { F1.Stewards.contact = direct; }
    const [x, y] = r.log, C = r.cars, dmg = q => Math.max(0, ...(q.harm || []).map(h => h.dmg));
    check(`a third car hits the same one ${ram1} s later, told ${first} and ${wait} s late`, r.log.length >= 2 && x.fault === C[1] && !x.sec && y.fault === C[2] && y.sec >= 10 && dmg(x) < 0.03 && dmg(y) > 0.12, r.log.map(q => `${q.power.toFixed(1)} m/s, damage ${dmg(q).toFixed(2)}, car ${C.indexOf(q.fault)} +${q.sec} s, ${q.why}`).join('; '));
  }
  // in a room: cars 0 and 1 both run on the host's machine (its player and an AI car), car 2 is a guest's: its hits are told late
  {
    const S = F1.Stewards, room = (name, o, wait, test) => {
      if (only && !name.includes(only)) return;
      const direct = S.contact, step = S.step, close = S.close, post = [], net = race => ({ host: true, who: race.cars.map((c, i) => (i === 2 ? 1 : 0)), humans: [race.cars[1], race.cars[2]], penalty() {} }), inside = (race, f) => { race.net = net(race); try { return f(); } finally { race.net = null; } }; let r;
      S.step = (race, y) => inside(race, () => step(race, y)); S.close = race => inside(race, () => close(race));
      S.contact = (race, a, b, p) => { if (a !== race.cars[2] && b !== race.cars[2]) return inside(race, () => direct(race, a, b, p)); if (!post.some(q => q.a === a && q.b === b || q.a === b && q.b === a)) post.push({ a, b, p, at: race.time }); };
      try { r = stage({ ...o, last: 17, each: (race, t) => { if (o.each) o.each(race, t); for (const q of post) if (!q.told && race.time >= q.at + wait) { q.told = true; inside(race, () => { for (const [x, y] of [[q.a, q.b], [q.b, q.a]]) S.report(race, x, y, race.net.who[x.id], q.p, q.at, S.view(race, x, y, q.p, q.at)); }); } } }, 1); } finally { S.contact = direct; S.step = step; S.close = close; }
      const C = r.cars, x = r.log.find(q => q.a !== C[2] && q.b !== C[2]); check(name + ', told ' + wait + ' s late', !!x && test(x, C), r.log.map(q => `cars ${C.indexOf(q.a)} and ${C.indexOf(q.b)} at ${(q.at - r.log[0].at).toFixed(2)} s, ${q.power.toFixed(1)} m/s, car ${C.indexOf(q.fault)} +${q.sec} s, ${q.why}`).join('; ') + `; penalties ${C.map(c => c.penalty).join('/')}`);
    };
    for (const w of [0, 0.3, 0.9]) {
      room('host and AI: a guest hits one of them 3.5 s later', { at: 'straight', ways: [go(0, 1, V), go(-LEN, 1.2, V + 3.6)], each: (race, t) => ram(race.cars[2], race.cars[0], 16, t, 3.5) }, w, (x, C) => !C[1].penalty && !C[0].penalty);
      room('host and AI: a guest had pushed one into the other', { at: 'straight', hold: 0.02, ways: [go(LEN + 0.9, 1, V), go(0.6, 1.1, V), go(-LEN, 1.1, V + 13)] }, w, (x, C) => !x.fault && !C[1].penalty && !C[0].penalty);
    }
  }
  {
    const r = stage({ ...HIT, last: 9, each: (race, t) => { if (t > 2 && !race.chequered) { race.chequered = true; race.chequerT = race.time; race.finishOrder = race.cars.slice(); race.cars.forEach((c, i) => { c.finished = true; c.finishTime = 100 + i; }); } } }, 1), c = r.cars[1];
    check('end of the race before the ruling', r.race.done && c.penalty > 0 && c.total === c.finishTime + c.penalty, `+${c.penalty} s in his time, ${c.resultPos === 3 ? 'last' : 'place ' + c.resultPos}`);
  }
}
say(`${n - bad} of ${n} as they should be, ${Math.round((Date.now() - t0) / 1000)} s`);
process.exit(bad ? 1 : 0);
