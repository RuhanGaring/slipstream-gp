// Multiplayer without a browser: two or three machines, each with a race of its own (js/netsim.js in js/race.js), joined
// by a made up network with delay, jitter and loss. Every machine draws frames; nothing is shared but the packets.
//   node tools/nettest.js [name ...]     (no name: all of them; LIST=1 lists them)
const path = require('path');
// (the smoothness gate has a circuit of its own, so that its figures can be compared: before anything is loaded, as the circuit's
// generator and its ready-made lines come only with GEN2)
if (process.argv[2] === 'smooth' && !process.env.TRACK) { if (!process.env.BARE) process.env.GEN2 = '1'; process.env.TRACK = 'gen2-park-41-0-12-c2e0h1l1r1s1w1'; }
const MODS = (process.env.MODS || '').split(',').filter(Boolean); // (more of js/ for a test that needs it, after tracks.js)
const F1 = require('./load')(['util.js', 'tracks.js', ...MODS, 'car.js', 'damage.js', 'softbody.js', 'raceline.js', 'lines.js', 'limits.js', 'data.js', 'ai.js', 'race.js', 'netsim.js'].concat([]));
const U = F1.U, DT = 1 / 240, NS = F1.NetSim;
const TRACK = process.env.TRACK || F1.Tracks.DEFS.map(d => d.id).filter(id => { try { return F1.Lines[id]; } catch (e) { return false; } })[0] || F1.Tracks.DEFS[0].id;

function roster(n) { const out = []; F1.Data.TEAMS.forEach((t, ti) => t.drivers.forEach((d, di) => out.push([ti, di]))); return out.slice(0, n); }
// a session: o.players machines, o.field cars, o.laps, net: { D, J, loss } (ms one way, ms, share)
class World {
  constructor(o) {
    this.o = o; this.rng = U.rng(o.netSeed || 3); this.q = []; this.t = 0; this.M = [];
    const cars = roster(o.field || 8), who = {}, names = {}, at = o.at || [0, 1, 2, 3];
    for (let m = 0; m < o.players; m++) { who[at[m]] = m; names[at[m]] = 'Player ' + (m + 1); }
    const grid = o.grid || cars.map((_, i) => i);
    this.make = m => {
      const cfg = Object.assign({ track: TRACK, mode: 'sim', laps: o.laps || 2, difficulty: o.diff == null ? 3 : o.diff, seed: 11, assists: Object.assign({ damage: o.damage || true, abs: true, tc: 1, autoGear: true }, o.assists), safetyCar: o.sc || 'off', collisions: o.collisions, weather: o.weather || 'dry', team: 0, driver: 0, mandatory: o.mandatory },
        { net: { me: m, cars, who, names, grid, hold: 1.1 } });
      if (o.cfg) o.cfg(m, cfg); // (tools/printtest.js: the settings of this machine)
      const race = F1.Race.create(cfg); race.thinkOff = true; race.net.auto = o.auto !== false;
      // (each machine on a circuit of its own copy, as in life: what one lays or washes off must not reach the others)
      race.track = Object.assign(Object.create(Object.getPrototypeOf(race.track)), race.track); race.track.rubber = race.track.rubber && race.track.rubber.slice();
      this.M.push({ m, race, net: race.net, clock: 0, step: 0, rate: 1, fps: (o.fps || [60, 60, 60, 60])[m], next: this.rng() * 0.016, gone: false, log: [], spare: null, frames: [], bytes: 0, pk: 0, ev: 0, ms: 0, off: (o.off || [0, 0, 0, 0])[m] });
      return this.M[this.M.length - 1];
    };
    for (let m = 0; m < o.players; m++) this.make(m);
  }
  // somebody who only watches: the race run on their machine to where it stands
  watcher(m) { const A = this.make(m), n = Math.floor(this.t * 240), t0 = Date.now(); for (; A.step < n; A.step++) { F1.Race.step(A.race, DT); A.race.fx.length = 0; A.race.events.length = 0; } A.next = this.t; A.ran = Date.now() - t0; return A; }
  delay(a, b, rel) {
    const n = this.o.net || {}; let g = 0; for (let i = 0; i < 6; i++) g += this.rng(); g = (g - 3) / 0.707;
    let d = (n.D || 0) + (n.J || 0) * Math.abs(g);
    // (the reliable channel sends again what is lost: a round trip later)
    if (rel) while (this.rng() < Math.min(0.5, n.loss || 0)) d += 2 * (n.D || 0) + 50;
    return d / 1000;
  }
  send(from, to, kind, data) {
    const A = this.M[from], B = this.M[to]; if (!B || A.gone || B.gone) return;
    const n = this.o.net || {};
    if (kind === 's') { A.bytes += data.length; A.pk++; if (this.rng() < (n.loss || 0) || this.dark && this.dark(this.t, from, to)) return; }
    if (n.loss === 1) return;
    let at = this.t + this.delay(from, to, kind === 'e');
    if (kind === 'e') { const k = from + '>' + to; at = Math.max(at, (this.ord || (this.ord = {}))[k] || 0); this.ord[k] = at; } // (in order)
    this.q.push({ at, from, to, kind, data });
  }
  // one machine's frame: take in what has come, step to its clock, send
  frame(A) {
    const r = A.race, net = A.net;
    // (no page here to say that every computer keeps up. o.lights: the test says it itself)
    if (A.m === 0 && net.lit == null && !this.o.lights) net.mail({ lit: 1 });
    for (let i = 0; i < this.q.length; i++) { const m = this.q[i]; if (m.to !== A.m || m.at > this.t) continue; this.q.splice(i--, 1); if (m.kind === 's') net.states(m.from, m.data); else if (!net.hear(m.from, m.data)) { A.refused = (A.refused || 0) + 1; if (process.env.V) console.log('refused', A.m, JSON.stringify(m.data)); } }
    const want = Math.min(this.o.most || 1e9, Math.floor((this.t + A.off) * 240 * (this.o.rate || 1)) - A.step); // (most: steps a frame, as js/game.js)
    // (its clock against the host's: off, s)
    const pre = {}; const t0 = process.hrtime.bigint();
    for (let s = 0; s < want; s++) { if (this.before) this.before(A, A.step); if (s === want - 1) A.pp = r.cars.map(c => [c.x, c.y, c.h]); F1.Race.step(r, DT); A.step++; if (this.after) this.after(A, A.step); this.note(A); r.fx.length = 0; }
    const f = net.flush(A.spare); A.ms += Number(process.hrtime.bigint() - t0) / 1e6;
    if (f) {
      if (f.buf) { const u = new Uint8Array(f.buf), dv = new DataView(f.buf); for (let o = 0; o < f.len;) { const to = dv.getUint8(o), L = dv.getUint16(o + 1); this.send(A.m, to, 's', u.slice(o + 3, o + 3 + L)); o += 3 + L; } A.spare = f.buf; }
      if (f.ev) for (const [to, m] of f.ev) { A.ev++; const s = JSON.stringify(m); A.bytes += s.length; for (const B of A.m === 0 ? this.M : [this.M[0]]) if (B !== A && !B.deaf && (to < 0 || to === B.m)) this.send(A.m, B.m, 'e', JSON.parse(s)); }
    }
  }
  note(A) { for (const e of A.race.events) A.log.push([A.race.time, e.type, e.car ? e.car.id : -1, e.text]); A.race.events.length = 0; }
  drop(m) { this.M[m].gone = true; this.M[0].net.drop(m); }
  run(until, tick) {
    while (!until(this)) {
      let A = null; for (const B of this.M) if (!B.gone && (!A || B.next < A.next)) A = B;
      this.t = A.next; A.next += 1 / A.fps * (this.slow ? this.slow(A, this.t) : 1);
      this.frame(A); if (tick) tick(this, A);
      if (this.t > (this.o.max || 900)) { this.timeout = true; break; }
    }
  }
  close() { this.q.length = 0; }
}
const pc = (a, p) => { if (!a.length) return 0; const b = a.slice().sort((x, y) => x - y); return b[Math.min(b.length - 1, Math.floor(b.length * p))]; };
const table = r => r.result ? r.result.map(c => [c.id, c.lapTimes.length, c.finished ? c.finishTime.toFixed(3) : '-', c.penalty, c.bestLap && c.bestLap.toFixed(3), c.pitStops, c.retired ? 'OUT' : ''].join(' ')).join(' | ') : 'none';
let failed = 0;
// (nothing that an honest machine says may be refused)
const refused = w => w.M.reduce((n, A) => n + A.net.bad, 0);
const say = (ok, name, text) => { if (!ok) failed++; console.log((ok ? 'ok   ' : 'FAIL ') + name.padEnd(12) + text); };
const T = {};
module.exports = { World, T, F1, say, page, pc, table, TRACK, duel: (...a) => duel(...a), solo: (...a) => solo(...a) };

// a whole race, and the same table everywhere
T.race = () => {
  const w = new World({ players: 3, field: 8, laps: 2, net: { D: 40, J: 15, loss: 0.02 } }); let worst = 0; const gap = [];
  w.run(W => W.M.every(A => A.race.done), (W, A) => {
    if (A.m === 0 || !A.race.green) return;
    // where the others are on this machine, against where they are on their owners' (at the same race step)
  });
  const tb = w.M.map(A => table(A.race));
  say(!w.timeout && tb.every(t => t === tb[0]) && !refused(w), 'race', `3 machines, 8 cars, 2 laps: ${w.timeout ? 'TIMED OUT' : 'finished'}; results ${tb.every(t => t === tb[0]) ? 'the same on all' : 'DIFFER'}`);
  if (tb.some(t => t !== tb[0]) || process.env.V) tb.forEach(t => console.log('      ' + t));
  const s = w.t; console.log('      bytes a second: ' + w.M.map(A => `${A.m ? 'guest' : 'host'} ${(A.bytes / s / 1024).toFixed(1)} kB in ${(A.pk / s).toFixed(0)} packets`).join(', ') + `; refused ${w.M.map(A => (A.refused || 0) + '+' + A.net.bad).join(' ')}; contacts ${w.M.map(A => A.net.contacts).join(' ')}`);
};

// the own car's path with and without a session full of noise: the same, bit for bit, for the same pedals
T.own = () => {
  const path = [];
  for (const noisy of [false, true]) {
    const w = new World({ players: 2, field: 2, at: [1, 0], grid: [0, 1], laps: 2, auto: false, net: noisy ? { D: 60, J: 60, loss: 0.1 } : { D: 0, J: 0, loss: 1 } });
    // the guest (car 0) is driven by a recorded hand: pedals and steering from the step number and its own place alone; the host's car stays on the grid behind
    const out = []; const A = w.M[1];
    w.before = (B, k) => { if (B !== A) { B.race.player.ctl.throttle = 0; B.race.player.ctl.brake = 1; return; } const c = B.race.player, tr = B.race.track, i = c.loc.i, look = Math.max(8, c.speed * 0.5), j = (i + Math.round(look / tr.ds)) % tr.N, dx = tr.x[j] + tr.nx[j] * tr.line.off[j] - c.x, dy = tr.y[j] + tr.ny[j] * tr.line.off[j] - c.y; c.ctl.wheelSteer = U.clamp(U.wrapAngle(Math.atan2(dy, dx) - c.h) * 0.9, -0.3, 0.3); const v = c.brain.prof[(i + 6) % tr.N] * 0.8; c.ctl.throttle = c.speed < v ? 0.8 : 0; c.ctl.brake = c.speed > v + 2 ? 0.5 : 0; c.ctl.drs = false; };
    w.after = (B, k) => { if (B === A) { const c = B.race.player; out.push(c.x, c.y, c.h, c.vx, c.vy, c.rpm, c.wheels[0].wear); } };
    w.run(W => A.race.time > 62);
    path.push(out);
    if (noisy) say(A.net.got > 500, 'own', `states taken in with noise on: ${A.net.got}`);
  }
  const n = Math.min(path[0].length, path[1].length); let first = -1; for (let i = 0; i < n; i++) if (path[0][i] !== path[1][i]) { first = i; break; }
  say(first < 0 && n > 7 * 240 * 60, 'own', first < 0 ? `the own car's path over ${(n / 7 / 240).toFixed(0)} s is the same bit for bit with 60 ms, 60 ms jitter and 10 % loss as with nothing coming in` : `differs from step ${Math.floor(first / 7)}`);
};

// somebody who comes while the race is on, without a car of their own: they run the race to where it stands, are told what
// went before, see every car go on, and end with the same table; one comes, goes and comes back
T.watch = () => {
  const w = new World({ players: 3, field: 8, laps: 3, net: { D: 40, J: 15, loss: 0.02 } }), H = w.M[0]; // (one of the three players leaves at 30 s: their car goes to the AI)
  let left = 0, W = null, step = 0, jump = 0, seen = 0, off = [], prev = null, back = 0;
  w.run(X => X.M.filter(A => !A.gone).every(A => A.race.done), (X, A) => {
    const t = H.race.time;
    if (!left && t > 30) { left = 1; w.drop(2); }
    if (!W && t > (w.o.join || 150) && A === H) { W = w.watcher(3); H.net.mail({ join: 3 }); H.net.mail({ join: 3 }); }
    if (W && !step && t > 170) { step = 1; W.deaf = true; H.net.mail({ drop: 3 }); }
    if (step === 1 && t > 171) { step = 2; W.deaf = false; H.net.mail({ join: 3 }); }
    if (A === W && !W.race.done) { const c = W.race.cars[4], q = H.race.cars[4]; if (W.net.body[4].has && W.net.body[4].age < 0.5) { seen++; off.push(Math.hypot(c.x - q.x, c.y - q.y)); if (prev && (c.x - prev[0]) * q.vx + (c.y - prev[1]) * q.vy < -1e-3 * q.speed) back++; } prev = [c.x, c.y]; }
  });
  const tb = [H, w.M[1], W].map(A => table(A.race)), pos = [H, W].map(A => A.race.cars.map(c => c.pitStops + '/' + c.lapTimes.length + '/' + c.penalty).join(' '));
  say(!w.timeout && tb[0] === tb[1] && tb[0] === tb[2] && !refused(w) && seen > 500 && !back && !W.net.sent && W.pk === 0 && W.net.who.join() === H.net.who.join(), 'watch', `caught up ${(W.step / 240).toFixed(0)} s of race in ${W.ran} ms; ${seen} frames watched, the car watched ${(pc(off, 0.5)).toFixed(2)} m from its place on the host's machine at the same moment (median), ${back} times backwards; sent by the watcher: ${W.pk} packets, ${W.ev} messages; refused ${refused(w)}; results ${tb[0] === tb[2] ? 'the same' : 'DIFFER'}${w.timeout ? ' TIMED OUT' : ''}`);
  if (tb[0] !== tb[2] || process.env.V) { tb.forEach(x => console.log('      ' + x)); pos.forEach(x => console.log('      ' + x)); }
};

// a guest who goes: the host's AI takes the car on, and the race ends with the same table on the machines left
T.drop = () => {
  const w = new World({ players: 3, field: 6, laps: 2, net: { D: 40, J: 15, loss: 0.02 } }); let at = 0, was = null, jump = 0, d0 = 0;
  w.run(W => W.M.filter(A => !A.gone).every(A => A.race.done), W => {
    if (!at && W.t > 40) { at = W.t; const c = W.M[0].race.cars[1]; was = [c.x, c.y, c.speed]; d0 = c.dist; W.M[1].gone = true; }
    if (at && !W.dropped && W.t > at + 2.5) { W.dropped = true; const c = W.M[0].race.cars[1], x = c.x, y = c.y; W.drop(1); jump = Math.hypot(c.x - x, c.y - y); }
  });
  const a = w.M[0].race, b = w.M[2].race, c = a.cars[1];
  say(!w.timeout && table(a) === table(b) && jump < 0.01 && (c.finished || c.retired || c.lapTimes.length > 0), 'drop', `guest gone at 40 s: his car driven on by the host (moved ${jump.toFixed(3)} m at the change), ${c.lapTimes.length} laps, ${c.finished ? 'finished' : c.retired ? 'out' : 'not finished'}; results ${table(a) === table(b) ? 'agree' : 'DIFFER'}${w.timeout ? ' TIMED OUT' : ''}`);
  if (table(a) !== table(b)) console.log('      ' + table(a) + '\n      ' + table(b));
};

// a player so slow that the leaders come past again: home on the lap he is on, the same table on both machines
T.lapped = () => {
  const w = new World({ players: 2, field: 4, laps: 4, net: { D: 60, J: 20, loss: 0.02 } });
  w.before = (A, k) => { if (A.m !== 1) return; const c = A.race.cars[1]; if (A.race.green && c.speed > 24) { c.vx *= 0.99; c.vy *= 0.99; } };
  w.run(W => W.M.every(A => A.race.done)); const tb = w.M.map(A => table(A.race)), c = w.M[0].race.cars[1], n = Math.max(...w.M[0].race.cars.map(q => q.lapTimes.length)) - c.lapTimes.length;
  say(!w.timeout && !refused(w) && tb[0] === tb[1] && n > 0 && c.finished, 'lapped', `a guest ${n} lap${n === 1 ? '' : 's'} down: ${w.timeout ? 'TIMED OUT' : c.finished ? 'flagged off on lap ' + c.lapTimes.length : 'NOT HOME'}; results ${tb[0] === tb[1] ? 'the same' : 'DIFFER'}`); if (tb[0] !== tb[1] || process.env.V) tb.forEach(x => console.log('      ' + x));
};

// ----- two players beside each other -----
// Both cars drive to a timetable of their own (where on the lap, how far from the middle of the road), so the same thing
// happens at every delay. Every contact a machine makes between them is held against where the two really were, each on its
// owner's machine, at that very step of the race: apart by more than a hand means nobody should have felt anything.
// The two drivers: drive(m, c, k) sets the pedals and the wheel of car c, number m, for step k of its race
function robots(race, side, o = {}) {
  const tr = race.track, ds = tr.ds, N = tr.N, T0 = 10;
  // (each keeps to the side it starts on, whichever side pole is: they must not cross on the way to it)
  const G0 = race.cars, sgn = (G0[0].loc.d - G0[1].loc.d) * (side(0, 0) - side(1, 0)) < 0 ? -1 : 1;
  const kv = i => { const a = (i + N - 6) % N, b = (i + 6) % N, h1 = Math.atan2(tr.y[(i + 1) % N] - tr.y[a], tr.x[(i + 1) % N] - tr.x[a]), h2 = Math.atan2(tr.y[b] - tr.y[i], tr.x[b] - tr.x[i]); return Math.abs(U.wrapAngle(h2 - h1)) / (6 * ds); };
  // (between walls these drivers, who hold to a line and know nothing of a push, crash by themselves, in a race on one machine as well: slower there)
  let wn = 0; for (let i = 0; i < N; i++) for (const q of [0, 1]) if (tr.barr && tr.barr[q][i] - tr.hwA[i] < 3) wn++; const city = wn > N * 0.8;
  const V = new Float32Array(N); for (let i = 0; i < N; i++) V[i] = Math.min(o.v || (city ? 40 : 50), Math.sqrt((city ? 8 : 13) / Math.max(1e-4, kv(i)))); for (let r = 0; r < 2; r++) for (let i = N - 1; i >= 0; i--) V[i] = Math.min(V[i], Math.sqrt(V[(i + 1) % N] ** 2 + 2 * 7 * ds));
  const refs = [0, 1, 2].map(() => ({ s: 0, v: 0, n: 0 })), ref = (m, k) => { const r = refs[m]; while (r.n < k) { r.n++; if (r.n < T0 * 240) continue; r.v = Math.min(V[(Math.floor((r.s - 40) / ds) + N) % N], r.v + 6 * DT); r.s += r.v * DT; } return r; };
  return { T0, drive(m, c, k) {
    const r = ref(m, k); if (k < T0 * 240) { c.ctl.throttle = 0; c.ctl.brake = 0; return; }
    const D = c.dist + (o.back ? o.back(m, (k - T0 * 240) / 240) : 0), want = r.v + U.clamp((r.s - 40 - D) * 0.5, -8, o.rush || 10), e = want - c.speed; c.ctl.throttle = U.clamp(e * 0.35, 0, 1); c.ctl.brake = U.clamp(-e * 0.12, 0, 1);
    const la = Math.max(7, c.speed * 0.32), j = (c.loc.i + Math.round(la / ds)) % N, off = sgn * side(m, (k - T0 * 240) / 240), dx = tr.x[j] + tr.nx[j] * off - c.x, dy = tr.y[j] + tr.ny[j] * off - c.y;
    c.ctl.wheelSteer = U.clamp(U.wrapAngle(Math.atan2(dy, dx) - c.h) * 1.1, -0.3, 0.3);
  } };
}
// the same drive with both cars on one machine, in contact as the game does it alone: [what each bump gave the first car, m/s; hits into a wall]
function solo(side, secs) {
  const w = new World({ players: 1, field: 2, at: [0], grid: [0, 1], laps: 5, auto: false }), A = w.M[0], C = A.race.cars, G = robots(A.race, side), out = [], last = C.map(() => 0); let wall = 0;
  C[1].isPlayer = true; C[1].assist = Object.assign({}, C[0].assist); // (driven from outside, like the first)
  A.net.pair = (x, y, f) => { const vx = C[0].vx, vy = C[0].vy; f(A.race, x, y); const v = Math.hypot(C[0].vx - vx, C[0].vy - vy), b = out[out.length - 1]; if (v && A.step > (G.T0 + 13) * 240) { if (b && A.step - b.last < 120) { b.last = A.step; b.x += C[0].vx - vx; b.y += C[0].vy - vy; b.at = b.at || A.step; } else out.push({ last: A.step, at: A.step, x: C[0].vx - vx, y: C[0].vy - vy }); } return true; };
  w.before = (_, k) => { G.drive(0, C[0], k); G.drive(1, C[1], k); };
  w.after = (_, k) => { C.forEach((c, i) => { const v = [c.vx, c.vy]; if (last[i] && k > (G.T0 + 13) * 240 && Math.hypot(v[0] - last[i][0], v[1] - last[i][1]) > 6) wall++; last[i] = v; }); };
  w.run(() => A.step > (G.T0 + secs) * 240);
  return [out.map(b => Math.hypot(b.x, b.y) / Math.max(1, (b.last - b.at) / NS.P.partN)), wall];
}
function duel(net, side, secs, o = {}) {
  const w = new World(Object.assign({ players: 2, field: 2, at: [0, 1], grid: [0, 1], laps: 5, auto: false, net }, o));
  const G = robots(w.M[0].race, side, o), hist = [[], []], hits = [], seen = [[], []], T0 = G.T0;
  w.before = (A, k) => { G.drive(A.m, A.race.cars[A.m], k); if (o.each) o.each(A, k / 240 - T0); }; if (o.dark) w.dark = t => o.dark(t - T0);
  let cf = null;
  for (const A of w.M) { const P = A.net.pair.bind(A.net); A.net.pair = (x, y, f) => { cf = f; const n = A.net.contacts, own = A.race.cars[A.m], vx = own.vx, vy = own.vy, h = P(x, y, f); if (A.net.contacts > n) hits.push({ m: A.m, k: A.step + 1, dv: Math.hypot(own.vx - vx, own.vy - vy) }); return h; }; }
  w.after = (A, k) => { const c = A.race.cars[A.m], q = A.race.cars[1 - A.m]; hist[A.m][k] = { x: c.x, y: c.y, h: c.h, vx: c.vx, vy: c.vy, d: c.loc.d, dist: c.dist }; seen[A.m][k] = [q.x, q.y, q.h, q.vx, q.vy]; };
  w.run(W => W.M.every(A => A.step > (T0 + secs) * 240));
  // the clear air between the two at a step, as it truly was (minus: into each other by so much)
  const gap = k => { const a = hist[0][k], b = hist[1][k]; if (!a || !b || !cf) return 9; const C = w.M[0].race.cars, p = Object.assign(Object.create(C[0]), { x: a.x, y: a.y, h: a.h }), q = Object.assign(Object.create(C[1]), { x: b.x, y: b.y, h: b.h }), g = NS.air(p, q); return g > 0 ? g : -cf(w.M[0].race, p, q, { own: p, slack: 0, dt: DT, test: true }); };
  return { w, hits, gap, hist, seen, T0 };
}
const NETS = [['no delay', { D: 0, J: 0, loss: 0 }], ['40 ms', { D: 40, J: 10, loss: 0.01 }], ['80 ms', { D: 80, J: 20, loss: 0.02 }], ['150 ms', { D: 150, J: 30, loss: 0.02 }], ['200 ms', { D: 200, J: 40, loss: 0.05 }]];
// the sharpest thing seen of the other car, in g, between frames of a sixtieth: how its path bends
const jerk = (a, k0, k1, skip) => { let g = 0; for (let k = k0; k < k1; k += 4) { if (skip && skip(k)) continue; const p = a[k - 4], q = a[k], r = a[k + 4]; if (!p || !q || !r) continue; const P = z => (Array.isArray(z) ? z : [z.x, z.y]), [x0, y0] = P(p), [x1, y1] = P(q), [x2, y2] = P(r); g = Math.max(g, Math.hypot(x2 - 2 * x1 + x0, y2 - 2 * y1 + y0) * 3600 / 9.81); } return g; };
T.beside = () => {
  for (const [name, net] of NETS) {
    const R = duel(net, m => (m ? 1.2 : -1.2), 75); let lo = 9, ph = 0; for (let k = (R.T0 + 6) * 240; k < (R.T0 + 75) * 240; k += 6) lo = Math.min(lo, R.gap(k)); const far = R.hits.map(h => R.gap(h.k)); ph = far.filter(g => g > 0.1).length;
    say(!R.hits.length || lo < 0.1, 'beside', `${name.padEnd(8)} a lap side by side, ${lo.toFixed(2)} m of air at the closest: contacts felt ${R.hits.length}, with more than 10 cm of air ${ph}`);
  }
};
T.hit = () => {
  for (const [how, lean, len] of [['rub', 1.35, 0.7], ['shove', 2.6, 0.55]]) { let base = 0; { const [b, n] = solo((m, t) => (m ? 1.4 - (t > 14 && t % 6 < len ? lean : 0) : -1.4), 74); base = pc(b, 0.5); console.log(`     hit         ${how.padEnd(6)}both on one machine: ${b.length} bumps, ${pc(b, 0.5).toFixed(2)} m/s given in one, at most ${Math.max(0, ...b).toFixed(1)}; ${n} hits into a wall`); } for (const [name, net] of NETS) {
    // every six seconds car 1 leans over onto car 0 for a moment and goes back
    const R = duel(net, (m, t) => (m ? 1.4 - (t > 14 && t % 6 < len ? lean : 0) : -1.4), 74), by = [[], []], k0 = (R.T0 + 13) * 240; let k1 = (R.T0 + 74) * 240;
    // (a crash that ends with a car put back on the road ends the count: what comes after is another matter)
    for (let k = k0; k < k1; k++) if ([0, 1].some(m => { const h = R.hist[m][k], q = R.hist[m][k - 1]; return Math.hypot(h.x - q.x, h.y - q.y) > 0.6; })) { k1 = k - 480; break; }
    // hits closer than half a second belong to one bump
    for (const h of R.hits) { if (h.k > k1) continue; const L = by[h.m], b = L[L.length - 1]; if (b && h.k - b.last < 120) { b.last = h.k; b.dv += h.dv; b.max = Math.max(b.max, h.dv); b.n++; } else L.push({ k: h.k, last: h.k, dv: h.dv, max: h.dv, n: 1 }); }
    const near = m => k => by[m].some(b => k > b.k - 8 && k < b.last + 12), clear = R.hits.filter(h => h.k <= k1 && R.gap(h.k) > 0.3).length;
    const pairs = by[0].map(a => [a, by[1].find(b => Math.abs(b.k - a.k) < 200)]), both = pairs.filter(p => p[1]).length, one = by[0].length + by[1].length - 2 * both; const deep = Math.min(...Array.from({ length: Math.max(1, Math.floor((k1 - k0) / 4)) }, (_, i) => R.gap(k0 + i * 4)));
    const lost = [0, 1].map(m => Math.max(0, ...by[m].map(b => b.max)));
    // (sharp stops that no other car gave: into a wall)
    const wall = [0, 1].map(m => { let n = 0, hi = 0; for (let k = k0 + 1; k < k1; k++) { const h = R.hist[m][k], q = R.hist[m][k - 1], v = Math.hypot(h.vx - q.vx, h.vy - q.vy); if (v > 6) { n++; hi = Math.max(hi, v); } } return [n, hi]; });
    // (a car that truly did something sharp, into a wall for instance, is shown doing it a little later)
    const wild = m => { const h = R.hist[1 - m], W = []; for (let k = k0; k < k1; k += 4) if (jerk(h, k, k + 4) > 5) W.push(k); const late = 150 + Math.round((net.D + 2 * net.J) * 0.48); return k => W.some(q => k >= q - 4 && k < q + late); }, wd = [wild(0), wild(1)];
    const back = [0, 1].map(m => jerk(R.seen[m], k0, k1, k => near(m)(k) || wd[m](k)));
    // what each bump gave the two in the end, both sides' books
    const bk = [0, 1].map(m => [...R.w.M[m].net.books.values()].flatMap(b => b.list).filter(c => c.k0 > k0 && c.k1 < k1)), ms = R.w.M[0].race.cars[0].spec.mass, ev = bk[0].map(a => [a, bk[1].filter(b => Math.abs(b.k0 - a.k0) < 120).sort((x, y) => Math.abs(x.k0 - a.k0) - Math.abs(y.k0 - a.k0))[0]]).filter(p => p[1]).map(([a, b]) => [Math.hypot(a.ox, a.oy) / ms, Math.hypot(b.ox, b.oy) / ms, Math.hypot(a.ox + a.cx, a.oy + a.cy) / ms, Math.hypot(b.ox + b.cx, b.oy + b.cy) / ms, Math.hypot(a.ox + a.cx + b.ox + b.cx, a.oy + a.cy + b.oy + b.cy) / ms, Math.max(1, (Math.max(a.k1, b.k1) - Math.min(a.k0, b.k0)) / NS.P.partN)]), med = i => pc(ev.map(e => e[i]), 0.5).toFixed(2);
    // (passed: both sides end with the same, it is about what the game's own contact gives, and the other car is never shown moving
    // more sharply than it truly did, or than 12 g)
    const same = Math.abs(med(2) - med(3)) < 1 && med(4) < 1, sharp = [0, 1].map(m => Math.max(12, jerk(R.hist[1 - m], k0, k1)));
    say(same && Math.max(med(2), med(3)) < 2 * base + 1 && back.every((g, m) => g < sharp[m]) && both > 0, 'hit', `${how.padEnd(6)}${name.padEnd(9)}${((k1 - k0) / 240).toFixed(0)} s; bumps felt ${by.map(b => b.length).join(' and ')}, by both ${both}, by one alone ${one}, with 30 cm of air or more ${clear}; speed given in a bump first ${med(0)} and ${med(1)}, in the end ${med(2)} and ${med(3)} m/s (at most ${Math.max(0, ...ev.map(e => Math.max(e[2], e[3]) / e[5])).toFixed(1)} in half a second), unequal by ${med(4)}, at most ${Math.max(0, ...ev.map(e => e[4])).toFixed(2)}; most in one step ${lost.map(v => v.toFixed(2)).join(' and ')}; into a wall ${wall.map(w => w[0] + (w[0] ? ` (${w[1].toFixed(1)} m/s)` : '')).join(' and ')}`);
    console.log(`                 other car's sharpest move: in a bump ${[0, 1].map(m => jerk(R.seen[m], k0, k1, k => !near(m)(k)).toFixed(0)).join(' and ')} g (truly ${[1, 0].map(m => jerk(R.hist[m], k0, k1).toFixed(0)).join(' and ')} g), going back after it ${back.map(g => g.toFixed(0)).join(' and ')} g; the true cars into each other by ${Math.max(0, -deep).toFixed(2)} m at most`);
  } }
};
// the stewards (js/stewards.js) with two players: car 1, the guest's, leans hard over onto car 0, the host's. What it costs,
// and what a machine that tells something else, twice or nothing can do to that
T.steward = () => {
  const only = process.env.CASE, S0 = F1.Stewards, L80 = { D: 40, J: 0, loss: 0 };
  const one = (name, net, want, o = {}) => {
    if (only && !name.includes(only)) return;
    const lean = o.lean == null ? 2.6 : o.lean, S = F1.Stewards, rules = []; let told = 0, w = null;
    // (what goes out of a machine, changed on its way: tell(from, message) gives the messages that go instead)
    const send = World.prototype.send, go = World.prototype.run; World.prototype.run = function (u, t) { if (o.begin && !this.begun) { this.begun = true; o.begin(this.M[0].net, this.M[1].net); } return go.call(this, u, t); }; World.prototype.send = function (from, to, kind, m) {
      if (kind === 'e' && m[0] === 'imp') { told++; const at = this.t; for (const [wait, q] of (o.tell ? o.tell(from, m, at) : [[0, m]])) { const n = this.q.length; send.call(this, from, to, kind, q); if (wait && this.q.length > n) this.q[this.q.length - 1].at += wait; } return; }
      if (kind === 'e' && m[0] === 'rul') rules.push(m);
      send.call(this, from, to, kind, m);
    };
    try {
      const R = duel(net, o.side || ((m, t) => ((o.by == null ? 1 : o.by) === m ? (m ? 1.4 : -1.4) + (t > 14 && t < 14.55 ? (m ? -lean : lean) : 0) : m ? 1.4 : -1.4)), o.secs || 26, Object.assign({ collisions: o.level || 'normal' }, o.duel)); w = R.w;
      const H = w.M[0], G = w.M[1], log = S.log(H.race), pen = w.M.map(A => A.race.cars.map(c => c.penalty)), said = w.M.map(A => A.log.filter(e => e[1] === 'penalty' && /COLLISION/.test(e[3])).length), look = w.M.map(A => A.log.filter(e => e[1] === 'steward' && /INVESTIGATION/.test(e[3])).length), open = look[0] === look[1] && (!said[1] || look[1] === 1 && G.log.findIndex(e => /INVESTIGATION/.test(e[3])) < G.log.findIndex(e => /COLLISION/.test(e[3])));
      H.net.end(); const t1 = w.t + 2; w.run(W => W.t > t1); const same = table(H.race) === table(G.race) && !!H.race.result;
      const asked = log.filter(x => x.askedAt < Infinity), cost = log.filter(x => x.sec > 0), bad = refused(w), touches = R.hits.length;
      const right = want === 0 ? !cost.length && pen[0].every(p => !p) : cost.length === 1 && cost.every(x => x.fault === H.race.cars[want === 1 ? 1 : 0]) && said.join() === '1,1' && pen[0][want === 1 ? 1 : 0] === cost[0].sec && !pen[0][want === 1 ? 0 : 1];
      const ok = right && open && same && pen[0].join() === pen[1].join() && (o.refused ? bad > 0 : !bad) && (!o.touch || touches > 0) && (!o.free || !touches) && (!o.max || log.every(x => x.power <= o.max));
      say(ok, 'steward', `${name}: ${touches ? '' : 'they never touched; '}told ${told} times, ${log.length} looked at, ${asked.length} ruled on, ${cost.map(x => `+${x.sec} s for car ${x.fault.id} (${x.why}, ${x.power.toFixed(1)} m/s)`).join(', ') || 'no penalty'}${!cost.length && log.length ? ' (' + log[0].why + ', ' + log[0].power.toFixed(1) + ' m/s)' : ''}; penalties ${pen.map(p => p.join('/')).join(' and ')}, said ${said.join(' and ')} times, results ${same ? 'the same' : 'DIFFER'}, refused ${bad}`);
      if (process.env.V) for (const x of log) console.log('     ', JSON.stringify({ t: +x.t.toFixed(2), why: x.why, fault: x.fault && x.fault.id, seen: x.seen && [...x.seen].map(([a, b]) => a.id + ':' + (b ? b.id : '-')), power: x.power, told: x.told && [...x.told.values()], sec: x.sec, harm: x.harm })), console.log('     ', [...H.net.accounts.values()].flat().map(g => JSON.stringify(g)).join('\n      '));
    } finally { World.prototype.send = send; World.prototype.run = go; }
  };
  const guest = f => (from, m, t) => (from === 1 ? f(m, t) : [[0, m]]), as = (m, o) => { const q = m.slice(); for (const k in o) q[k] = o[k]; return q; };
  for (const [n, net] of [['no ping', { D: 0, J: 0, loss: 0 }], ['ping 80', L80], ['ping 100', { D: 50, J: 5, loss: 0.01 }], ['ping 200', { D: 100, J: 5, loss: 0.02 }]]) { one('both tell it, ' + n, net, 1, { touch: true }); one('the host leans over, strict, ' + n, net, 2, { touch: true, by: 0, lean: 3.4, level: 'strict' }); /* (3 to 5 m/s and nothing comes of it: no matter for 'normal') */ }
  // into the back of the car in front, at some 9 m/s
  // (beside each other until the one is far enough back, then in one line; after the hit he drops back again)
  const back = by => (m, t) => (m === by ? (t < 14 || t > 17 ? 22 : -60) : 0), line = (m, t) => (m ? 1.8 : -1.8) * Math.max(0, Math.min(1, (11 - t) / 2));
  for (const [n, net] of [['no ping', { D: 0, J: 0, loss: 0 }], ['ping 100', { D: 50, J: 5, loss: 0.01 }], ['ping 200', { D: 100, J: 5, loss: 0.02 }]]) for (const by of [1, 0]) one(`${by ? 'the guest' : 'the host'} runs into the back of the other, ${n}`, net, by ? 1 : 2, { touch: true, side: line, duel: { back: back(by), v: 42 } });
  for (const [n, net] of [['no ping', { D: 0, J: 0, loss: 0 }], ['ping 100', { D: 50, J: 5, loss: 0.01 }], ['ping 200', { D: 100, J: 5, loss: 0.02 }]]) one('a touch side by side, ' + n, net, 0, { touch: true, side: (m, t) => (m ? 1 : -1) * (1.4 - 0.5 * Math.max(0, Math.min(1, (t - 13) / 3, (17 - t) / 1))) });
  // whose word does not count, though both cars were hit and both machines say so
  one('the AI had the wheel of the one who leans over', L80, 0, { touch: true, duel: { each: (A, t) => { if (A.m === 1 && t > 12 && t < 13.5) A.net.autoN = A.net.n; } } });
  one('the AI had the wheel of the one who is hit', L80, 0, { touch: true, duel: { each: (A, t) => { if (A.m === 0 && t > 12 && t < 13.5) A.net.autoN = A.net.n; } } });
  // (his own doing, the menu or another window: that excuses nobody at once. on, off: s at which he gives the wheel away and takes it back.
  // The AI steers clear as soon as it has the wheel: the hits have to be hard ones, or there is nothing left to punish)
  const gives = (m, own, on, off) => ({
    each: (A, t) => {
      const N = A.net;
      if (A.m !== m) return;
      if (!N.auto && t > on && t < on + 0.05) N.mail({ auto: true, own });
      else if (N.auto && off && t > off) N.mail({ auto: false });
    },
  });
  one('he opens the menu just before the hit', L80, 1, { touch: true, duel: gives(1, true, 14.25) });
  one('his computer falls behind just before the hit', L80, 0, { touch: true, duel: gives(1, false, 14.25) });
  one('the host opens the menu just before he runs into the back of the other', L80, 2, { touch: true, side: line, duel: { back: back(0), v: 42, ...gives(0, true, 16.2) } });
  one('he opens the menu and shuts it again, then leans over', L80, 1, { touch: true, lean: 4.5, level: 'strict', duel: gives(1, true, 13.3, 13.4) });
  one('the one who is hit has just opened the menu', L80, 1, { touch: true, lean: 3.4, level: 'strict', duel: gives(0, true, 14.1) });
  one('nothing is heard for a second just before', L80, 0, { touch: true, duel: { dark: t => t > 12.8 && t < 13.8 } });
  one('the guest saw nobody at fault', L80, 0, { touch: true, tell: guest(m => [[0, as(m, { 7: -1 })]]) });
  one('the guest blames the host', L80, 0, { touch: true, tell: guest(m => [[0, as(m, { 7: 0 })]]) });
  one('the guest blames a car that was not there', L80, 0, { touch: true, refused: true, tell: guest(m => [[0, as(m, { 7: 3 })]]) });
  // (the host's word that it looks into something costs nobody anything, and only the host may say it)
  if (!only || 'false rulings'.includes(only)) {
    const w = new World({ players: 3, field: 4, laps: 2, collisions: 'normal', net: L80 }); w.run(W => W.M.every(A => A.race.green && A.step > 2400)); const G = w.M[1], H = w.M[0], n = G.log.length;
    const no = [G.net.hear(0, ['rul', 0, 1, -2, 5]), G.net.hear(0, ['rul', 0, 1, -1, 5]), G.net.hear(0, ['rul', 0, 1, -3, 0]), G.net.hear(2, ['rul', 0, 1, -2, 0]), H.net.hear(1, ['rul', 0, 1, -2, 0])], quiet = !G.race.events.length && !H.race.events.length, yes = G.net.hear(0, ['rul', 0, 1, -2, 0]), e = G.race.events[0];
    say(!no.some(Boolean) && quiet && yes && G.race.events.length === 1 && e.type === 'steward' && /INVESTIGATION/.test(e.text) && G.log.length === n && w.M.every(A => A.race.cars.every(c => !c.penalty)), 'steward', `false rulings: ${no.filter(q => !q).length} of 5 refused, the host's own word is heard (${e && e.text}), nobody is punished`);
  }
  one('penalties off', L80, 0, { touch: true, level: 'off' });
  one('side by side, no touch', L80, 0, { lean: 0, free: true });
  one('the guest says nothing', L80, 0, { touch: true, tell: guest(() => []) });
  one('the host has not felt it', L80, 0, { touch: true, begin: H => { const f = H.account; H.account = function (own, ...a) { if (own.id === 1) f.call(this, own, ...a); }; } });
  one('the guest tells it again and again for 11 s', L80, 1, { touch: true, tell: guest(m => [0, 0.5, 1, 2, 3, 5, 8, 11].map(d => [d, as(m, { 3: m[3] + d * 240, 4: m[4] + d * 240 })]).concat([[1, m], [2, m], [3, m]])) });
  one('the guest, hit by the host, tells a hundred times the force', L80, 2, { by: 0, touch: true, max: 17, tell: guest(m => [[0, as(m, { 5: Math.max(-2e4, Math.min(2e4, m[5] * 100)), 6: Math.max(-2e4, Math.min(2e4, m[6] * 100)) })]]) });
  one('the guest tells it for the host\'s car', L80, 0, { touch: true, refused: true, tell: guest(m => [[0, as(m, { 1: m[2], 2: m[1] })]]) });
  if (!only || 'races'.includes(only)) for (const [seed, D] of [[3, 30], [5, 80], [7, 150]]) {
    const w = new World({ players: 3, field: 16, at: [6, 8, 9], laps: 2, diff: 1, collisions: 'strict', netSeed: seed, auto: false, net: { D, J: D / 10, loss: 0.01 } }); for (const A of w.M) A.race.autoPlayer = true; // (driven by the AI, but told as a player's own driving)
    w.run(W => W.M.every(A => A.race.done)); const t1 = w.t + 2; w.run(W => W.t > t1);
    const log = S0.log(w.M[0].race), tb = w.M.map(A => table(A.race)), cost = log.filter(x => x.sec > 0), G = [...w.M[0].net.accounts.values()].flat(), man = x => w.M[0].net.humans.includes(x.a) || w.M[0].net.humans.includes(x.b);
    const said = w.M.map(A => A.log.filter(e => e[1] === 'penalty' && /COLLISION/.test(e[3])).map(e => e[2] + e[3]).join());
    say(!w.timeout && !refused(w) && tb.every(x => x === tb[0]) && said.every(x => x === said[0]), 'steward', `a race of three players and thirteen AI, ping ${2 * D}, strict: ${G.length} hits with a player told of, ${G.filter(g => g.from[0] >= 0 && g.from[1] >= 0).length} by both owners, ${G.filter(g => g.t >= 0 && g.seen[0] >= 0 && g.seen[0] === g.seen[1]).length} seen alike by them; ${log.length} matters, ${log.filter(man).length} with a player, ${cost.length} penalties (${cost.map(x => `car ${x.fault.id} +${x.sec}`).join(', ')}); all three tell of the same ones and have the same results`);
    if (process.env.V) { console.log(tb.join('\n')); console.log(said.join('\n')); }
  }
  // two guests: the host has only their word and its own picture of them, and is the one who rules
  for (const [n, silent] of [['two guests, ping 160 between them', false], ['two guests, one says nothing', true]]) if (!only || n.includes(only)) {
    const w = new World({ players: 3, field: 3, at: [2, 0, 1], grid: [0, 1, 2], laps: 5, auto: false, collisions: 'normal', net: L80 }), H = w.M[0], send = w.send;
    const G = robots(H.race, (m, t) => (m ? 1.4 - (t > 14 && t < 14.55 ? 2.6 : 0) : -1.4)); w.before = (A, k) => { if (A.m) G.drive(A.m - 1, A.race.cars[A.m - 1], k); };
    if (silent) w.send = function (from, to, kind, m) { if (!(from === 1 && kind === 'e' && m[0] === 'imp')) send.call(this, from, to, kind, m); };
    w.run(W => W.M.every(A => A.step > (G.T0 + 24) * 240)); H.net.end(); const t1 = w.t + 2; w.run(W => W.t > t1);
    const log = S0.log(H.race), cost = log.filter(x => x.sec > 0), tb = w.M.map(A => table(A.race)), said = w.M.map(A => A.log.filter(e => e[1] === 'penalty' && e[2] === 1 && /COLLISION/.test(e[3])).length), pen = w.M.map(A => A.race.cars.map(c => c.penalty).join('/'));
    say((silent ? !log.length && pen.every(p => p === '0/0/0') : cost.length === 1 && cost[0].fault.id === 1 && said.join() === '1,1,1' && new Set(pen).size === 1 && H.race.cars[1].penalty === cost[0].sec) && !refused(w) && tb.every(x => x === tb[0]) && w.M[1].net.contacts + w.M[2].net.contacts > 0, 'steward', `${n}: ${log.length} looked at, ${cost.map(x => `+${x.sec} s for car ${x.fault.id} (${x.why}, ${x.power.toFixed(1)} m/s)`).join(', ') || 'no penalty'}; penalties ${pen.join(' and ')}, said ${said.join(', ')} times, results ${tb.every(x => x === tb[0]) ? 'the same' : 'DIFFER'}, refused ${refused(w)}`);
  }
  // one behind the other: the last runs into the one in the middle, and that one into the first. He was pushed
  for (const [n, net] of [['no ping', { D: 0, J: 0, loss: 0 }], ['ping 160 between the guests', L80]]) if (!only || ('pushed by a third, ' + n).includes(only)) {
    const w = new World({ players: 3, field: 3, at: [0, 1, 2], grid: [0, 1, 2], laps: 5, auto: false, collisions: 'normal', net }), H = w.M[0], G = robots(H.race, (m, t) => [-3, 0, 3][m] * Math.max(0, Math.min(1, (11 - t) / 2)), { v: 42, rush: 18, back: (m, t) => (m === 0 ? 0 : m === 1 ? 6.2 : t < 14 || t > 17 ? 34 : -80) });
    w.before = (A, k) => G.drive(A.m, A.race.cars[A.m], k); w.run(W => W.M.every(A => A.step > (G.T0 + 27) * 240)); H.net.end(); const t1 = w.t + 2; w.run(W => W.t > t1);
    const log = S0.log(H.race), tb = w.M.map(A => table(A.race)), pen = w.M.map(A => A.race.cars.map(c => c.penalty).join('/')), of = (a, b) => log.filter(x => x.a.id + x.b.id === a + b && x.a.id * x.b.id === a * b);
    if (process.env.V) for (const x of log) console.log('     ', JSON.stringify({ t: +(x.at || x.t).toFixed(2), cars: [x.a.id, x.b.id], fault: x.fault && x.fault.id, seen: x.seen && [...x.seen].map(([a, b]) => a.id + ':' + (b ? b.id : '-')), why: x.why, power: x.power }));
    say(of(0, 1).length > 0 && of(1, 2).length > 0 && !H.race.cars[1].penalty && !H.race.cars[0].penalty && H.race.cars[2].penalty > 0 && new Set(pen).size === 1 && tb.every(x => x === tb[0]) && !refused(w), 'steward', `pushed by a third, ${n}: ${log.map(x => `cars ${x.a.id} and ${x.b.id}, ${x.power.toFixed(1)} m/s: ${x.sec ? '+' + x.sec + ' s for car ' + x.fault.id : 'nothing'} (${x.why})`).join('; ') || 'NOTHING LOOKED AT'}; penalties ${pen.join(' and ')}, results ${tb.every(x => x === tb[0]) ? 'the same' : 'DIFFER'}, refused ${refused(w)}`);
  }
  // the one at fault, or the one who was hit, leaves before the ruling: at once, or when both have told
  for (const [who, name] of [[1, 'at fault'], [2, 'who was hit']]) for (const after of [0.15, 1.5]) if (!only || 'leaves'.includes(only)) {
    const w = new World({ players: 3, field: 3, at: [2, 0, 1], grid: [0, 1, 2], laps: 5, auto: false, collisions: 'normal', net: L80 }), H = w.M[0], G = robots(H.race, (m, t) => (m === 0 ? -1.4 : 1.4 - (t > 14 && t < 14.55 ? 2.6 : 0))); let at = 0;
    w.before = (A, k) => { if (A.m) G.drive(A.m - 1, A.race.cars[A.m - 1], k); };
    w.run(W => W.M.every(A => A.gone || A.step > (G.T0 + 24) * 240), W => { if (!at && W.M[1].net.contacts + W.M[2].net.contacts) at = W.t; if (at && W.t > at + after && !W.M[who === 1 ? 2 : 1].gone) W.drop(who === 1 ? 2 : 1); });
    H.net.end(); const t1 = w.t + 2; w.run(W => W.t > t1); const L = w.M.filter(A => !A.gone), tb = L.map(A => table(A.race)), pen = L.map(A => A.race.cars.map(c => c.penalty).join('/')), log = S0.log(H.race);
    say(at > 0 && tb[0] === tb[1] && pen[0] === pen[1] && !H.race.cars[0].penalty && !H.race.cars[2].penalty && (after < 1 || H.race.cars[1].penalty > 0), 'steward', `the one ${name} leaves ${after} s after the touch: ${log.map(x => (x.sec ? '+' + x.sec + ' s for car ' + x.fault.id : 'nothing') + ' (' + x.why + ')').join('; ') || 'no matter'}; penalties ${pen.join(' and ')}, results ${tb[0] === tb[1] ? 'the same' : 'DIFFER'}`);
  }
  one('the guest tells it a second too early', L80, 0, { touch: true, tell: guest(m => [[0, as(m, { 3: m[3] - 240, 4: m[4] - 240 })]]) });
};
// ----- how smooth the other cars look -----
// Two machines with uneven frames race a full lap or so; every frame is put together as the page draws it (js/game.js
// blendPoses, and with the race on its own thread js/simworker.js drawAt), and the place of each car owned elsewhere is held
// against where it truly was, on its owner's machine, at the very moment drawn. What counts is how that difference changes
// from one drawn frame to the next, because a car beside you that keeps its distance does not move on the screen at all:
//   drift: the change itself (the car creeping along, or late on the brakes), jolt: the change of the drift (a jerk to the eye)
const WAYS = { // [ms one way, jitter, loss, frames a second, more]
  'ping 40, 60 Hz': [20, 5, 0, 60], 'ping 80, 60 Hz': [40, 20, 0.02, 60], 'ping 80, 75 Hz': [40, 20, 0.02, 75], 'ping 80, 144 Hz': [40, 20, 0.02, 144], 'ping 80, own thread': [40, 20, 0.02, 60, { thread: 1 }], 'ping 80, thread 144': [40, 20, 0.02, 144, { thread: 1 }],
  'ping 160': [80, 20, 0.02, 60, { thread: 1 }], 'ping 300': [150, 20, 0.02, 60, { thread: 1 }], 'ping 500': [250, 20, 0.02, 60, { thread: 1 }], 'jitter 60': [40, 60, 0.02, 60, { thread: 1 }], 'loss 8 %': [40, 20, 0.08, 60, { thread: 1 }],
  'gaps of 0.5 s': [40, 20, 0.02, 60, { thread: 1, gap: 0.5 }], 'gaps of 2 s': [40, 20, 0.02, 60, { thread: 1, gap: 2 }], '30 frames a second': [40, 20, 0.02, 30, { thread: 1 }], 'stalls of 0.3 s': [40, 20, 0.02, 60, { thread: 1, stall: 0.3 }],
};
function watch([D, J, loss, fps, m = {}], secs) {
  const w = new World({ players: 2, field: 8, laps: 3, grid: [2, 3, 0, 1, 4, 5, 6, 7], fps: [fps, fps], net: { D, J, loss }, netSeed: +(process.env.SEED || 3) }), rng = U.rng(+(process.env.SEED || 9)), H = [[], []], L = F1.SimWorker.Link.prototype.drawAt, G = [], R = {}, spun = {};
  const stood = [-9, -9]; // (when each machine last stood still)
  w.slow = (A, t) => { const q = 1 + (rng() - 0.5) * 0.06; if (!(m.stall && t > 12 && rng() < 1 / (fps * 5))) return q; stood[A.m] = t + m.stall; return q + m.stall * fps; };
  if (m.gap) w.dark = t => t > 12 && (t % 8) < m.gap;
  // a stop for the guest and one AI car, a spin for each player, the wheel to the AI and back
  w.before = (A, k) => { const r = A.race, t = r.time - r.startTime; if (!r.green) return; for (const id of A.m ? [1] : [0, 4]) { const c = r.cars[id]; if (id && c.lap === 1 && !c.pitStops && !c.inPit && !c.brain.pit && c.dist > 300) { c.brain.pit = { phase: 'approach', service: 2.4, served: false }; c.pitPlan = { compound: 'M' }; } if (id === A.m && !spun[id] && t > 30 + id * 8 && c.speed > 25 && !c.inPit) { spun[id] = r.time; c.r += 2.6; } } };
  w.after = (A, k) => { const h = H[A.m][k % 4800] = []; for (const c of A.race.cars) if (!A.net.body[c.id]) h[c.id] = [c.x, c.y, c.h, c.vx, c.vy, c.r, c.zh, c.inPit ? 1 : 0, c.contactT > 0 ? 1 : 0, c.ax || 0, c.ay || 0, c.incident ? 1 : 0]; h.k = k; };
  let waited = 0; for (const { net } of w.M) { const due = net.due; net.due = function () { waited++; due.call(this); }; } // (steps at which states lay waiting for a later one: js/netsim.js, early)
  const V = w.M.map(() => ({ sent: 0, vPrev: null, behind: null, have: 0, now: null, was: [], late: 0 })), Q = [];
  w.run(W => W.M[0].race.green && W.M[0].race.time - W.M[0].race.startTime > secs, (W, A) => {
    const v = V[A.m], cars = A.race.cars, left = (W.t + A.off) * 240 - A.step; if (!A.pp || !A.race.green) return;
    const fresh = { k: A.step, a: A.pp.map(p => p.slice()), b: cars.map(c => [c.x, c.y, c.h, c.zh]) }; let at = left, S = fresh;
    if (m.thread) { // (the page has the answer of the frame before, now and then not yet)
      v.was.push(fresh); if (v.was.length > 1 && rng() > 0.1) { v.now = v.was[v.was.length - 2]; v.was.splice(0, v.was.length - 1); } S = v.now; if (!S) return; v.sent = A.step; v.have = S.k; at = L.call(v, left);
    }
    Q.push([A.m, W.t, S, at]);
    // (held against the truth once that is known)
    while (Q.length && W.M.every(B => B.step > Q[0][2].k + 14)) { const [me, t, S, at] = Q.shift(); look(me, t, S, at); }
  });
  function look(me, t, S, at) {
    const o = H[1 - me], T = S.k - 1 + at, k0 = Math.floor(T), f = T - k0;
    for (let id = 0; id < 8; id++) {
      const a = o[k0 % 4800], b = o[(k0 + 1) % 4800]; if (!a || !b || a.k !== k0 || !a[id] || !b[id]) continue; const p = a[id], q = b[id], g = G[me * 8 + id] || (G[me * 8 + id] = {});
      const s0 = S.a[id], s1 = S.b[id], O = !NS.drawn ? { x: s0[0] + (s1[0] - s0[0]) * at, y: s0[1] + (s1[1] - s0[1]) * at, h: s0[2] + U.wrapAngle(s1[2] - s0[2]) * at } : NS.drawn({}, { x: s0[0], y: s0[1], h: s0[2] }, { x: s1[0], y: s1[1], h: s1[2] }, g.m || (g.m = {}), at, S.k), x = O.x, y = O.y, h = O.h;
      const ex = x - p[0] - (q[0] - p[0]) * f, ey = y - p[1] - (q[1] - p[1]) * f, eh = U.wrapAngle(h - p[2] - U.wrapAngle(q[2] - p[2]) * f), sp = Math.hypot(p[3], p[4]);
      const since = t - w.M[0].race.startTime; if (p[8]) g.hit = t; if (p[7]) g.pit = t; if (spun[id] && t - spun[id] < 6 && t > spun[id]) g.spin = t;
      { const u = o && H[me][k0 % 4800], c = u && u.k === k0 && u[me]; if (!c || (c[0] - p[0]) ** 2 + (c[1] - p[1]) ** 2 > 3600) { g.t = 0; g.dx = null; continue; } } // (what is far off may be told of less often)
      const what = t - g.hit < 1.5 ? 'contact' : t - g.spin < 1 ? 'spin' : t - g.pit < 1 ? 'pits' : since < 8 ? 'start' : p[9] < -15 ? 'braking' : Math.abs(p[10]) > 12 ? 'corner' : 'straight';
      // (where it lands is held against where the same cars are shown while nobody stands still. Not when the car's owner stood
      // still in the last second and a half as well: what the owner did meanwhile nobody could know)
      const st = stood[1 - me], land = (k, a, b, p) => { const B = R[k] || (R[k] = { drift: [], jolt: [], turn: [], off: [], least: [], side: [], back: 0, n: 0 }), v = Math.max(1, sp); B.n++; B.off.push(Math.hypot(a, b)); B.side.push(Math.abs(-a * p[4] + b * p[3]) / v); };
      if (m.stall && t > 12 && t - st > 1.5 && t - stood[me] > 1.5) land('even', ex, ey, p);
      // (the frame after this machine's own picture has stood still for more than a sixth of a second: all of it jumps on by metres. It
      // has a figure of its own; from the next frame on the limits count)
      if (g.t && sp > 1 && S.k + at - g.k > 40) { const B = R.jumps || (R.jumps = { drift: [], jolt: [], turn: [], off: [], least: [], side: [], back: 0, n: 0 }); B.n++; B.drift.push(Math.hypot(ex - g.ex, ey - g.ey)); g.dx = null; if (t - st > 1.5) land('landed', ex, ey, p); }
      else if (g.t && sp > 1) {
        const dx = ex - g.ex, dy = ey - g.ey, B = R[what] || (R[what] = { drift: [], jolt: [], turn: [], off: [], least: [], side: [], back: 0, n: 0 }), d = Math.hypot(dx, dy);
        // (the least any method can do: the owner's speed and acceleration as they were one trip earlier, known without an error, and held)
        { const k = k0 - Math.round(D * 0.24), u = o[k % 4800], z = o[(k - 6) % 4800]; if (u && z && u.k === k && z.k === k - 6 && u[id] && z[id]) { const tau = D / 1000 / 0.025; B.least.push(Math.hypot(p[3] - u[id][3] - (u[id][3] - z[id][3]) * tau, p[4] - u[id][4] - (u[id][4] - z[id][4]) * tau) / fps); } }
        B.side.push(Math.abs(-dx * p[4] + dy * p[3]) / sp); // (how much of it is across the car's way)
        B.n++; B.drift.push(d); B.off.push(Math.hypot(ex, ey)); B.turn.push(Math.abs(U.wrapAngle(eh - g.eh)) * 57.3); if (g.dx != null) B.jolt.push(Math.hypot(dx - g.dx, dy - g.dy));
        if ((x - g.x) * p[3] + (y - g.y) * p[4] < -1e-3 * sp) B.back++; g.dx = dx; g.dy = dy;
      }
      g.t = t; g.k = S.k + at; g.ex = ex; g.ey = ey; g.eh = eh; g.x = x; g.y = y;
    }
  }
  w.close(); R.waited = waited; return R;
}
// The gate for every change to multiplayer. Limits in cm between two drawn frames, for cars within 60 m [drift 99 %, jolt 99 %, jolt worst]:
//   what the eye takes for a jerk is the jolt: 2 cm are about 3 pixels on a car 10 m ahead. The drift has a floor: at a ping of 80 a car has
//   braked for 40 ms before anybody else can know, which alone is 1.5 cm a frame (printed as 'least': a method that knew all else)
// Links worse than a ping of 80, or with gaps, have the limits they reach today: they may not get worse. No car may ever go backwards.
const LIMITS = JSON.parse(require('fs').readFileSync(path.join(__dirname, 'smooth.json'), 'utf8')), KINDS = ['straight', 'braking', 'corner', 'start', 'pits', 'spin', 'contact'];
T.smooth = async () => {
  if (!F1.SimWorker) require('vm').runInThisContext(require('fs').readFileSync(path.join(__dirname, '../js/simworker.js'), 'utf8'));
  // (where in time the page draws, js/simworker.js drawAt: about a frame behind its clock, also when a race's first frames had no time in them)
  if (!process.env.WAY_ONE) for (const first of [[0, 4, 4], [0, 0, 4], [4, 0, 4], [0.1, 4, 4]]) { const v = { sent: 0, have: 0, vPrev: null, behind: null }; let at = 0; for (let k = 0; k < 400; k++) { v.have = v.sent; v.sent += first[k] == null ? 4 : first[k]; at = F1.SimWorker.Link.prototype.drawAt.call(v, 0.3); } if (!(at > 0 && at < 2)) say(false, 'smooth', `frames of ${first.join(', ')} steps first: drawn ${at.toFixed(1)} steps past the step before the last`); }
  const one = process.env.WAY_ONE, r2 = v => +v.toFixed(2), fig = B => B && [B.n, r2(pc(B.drift, .5) * 100), r2(pc(B.drift, .99) * 100), r2(pc(B.drift, 1) * 100), r2(pc(B.jolt, .99) * 100), r2(pc(B.jolt, 1) * 100), r2(pc(B.least, .99) * 100), r2(pc(B.turn, .99)), r2(pc(B.turn, 1)), B.back, r2(pc(B.off, .5) * 100), r2(pc(B.off, .99) * 100), r2(pc(B.off, 1) * 100), r2(pc(B.side, .99) * 100), r2(pc(B.side, 1) * 100)];
  if (one) { const R = watch(WAYS[one], +(process.env.SECS || 60)), o = {}; for (const k of KINDS) if (R[k] && R[k].n > 60) o[k] = fig(R[k]); for (const k of ['jumps', 'landed', 'even']) if (R[k]) o[k] = fig(R[k]); o.waited = [R.waited]; console.log('SMOOTH ' + JSON.stringify(o)); return; }
  // (each way in a process of its own, some at a time: JOBS)
  // (five races for each link, with other gaps between frames and packets: the worst counts. SEEDS=3 for one only.
  // bare: the circuit without the generator's files and lines, so other cars on another line)
  const names = Object.keys(WAYS).filter(n => !process.env.WAY || n.includes(process.env.WAY)), cp = require('child_process'), seeds = (process.env.SEEDS || '3,4,5,6,7,bare').split(','), todo = names.flatMap(n => seeds.map(q => [n, q])), got = {}, no = new Set();
  const work = async () => { while (todo.length) { const [n, seed] = todo.shift(), one = await new Promise(ok => cp.execFile(process.execPath, [...process.execArgv, __filename, 'smooth'], { env: Object.assign({}, process.env, { WAY_ONE: n }, seed === 'bare' ? { BARE: '1', SEED: '', GEN2: '', TRACK: '' } : { SEED: seed }), maxBuffer: 1e7 }, (e, out) => { const m = /SMOOTH (.*)/.exec(out || ''); ok(m ? JSON.parse(m[1]) : null); })); if (!one) { no.add(n); continue; } const G = got[n] || (got[n] = {}); for (const k in one) G[k] = G[k] ? G[k].map((v, i) => (i === 0 || i === 9 ? v + one[k][i] : Math.max(v, one[k][i]))) : one[k]; } };
  await Promise.all(Array.from({ length: +process.env.JOBS || Math.max(2, Math.min(8, require('os').cpus().length >> 1)) }, work)); // (JOBS=1: one after the other)
  const bad = []; let keep = null; if (process.env.SAVE) keep = LIMITS[process.env.SAVE] = LIMITS[process.env.SAVE] || {};
  console.log('     cm a frame, near cars  frames | drift 50 % 99 % worst (least) | jolt 99 % worst | heading deg 99 % worst | off by 50 % 99 % worst | drift sideways 99 % worst |' + (LIMITS.live ? ' live: drift 99 %, jolt 99 %, worst' : ''));
  for (const n of names) {
    if (no.has(n) || !got[n]) bad.push(n + ': a race without figures'); if (!got[n]) continue; if (keep) keep[n] = got[n];
    for (const k in got[n]) {
      if (k === 'waited') { if (got[n][k][0]) console.log(`     ${n.padEnd(20)} states waited for their step in ${got[n][k][0]} steps`); continue; }
      if (k === 'even') continue;
      if (k === 'jumps') { const g = got[n][k]; console.log(`     ${n.padEnd(20)} the picture itself had stood still: ${g[0]} cars in such frames, moved on by up to ${g[3].toFixed(1)} cm more or less than the true ones, 1 of 2 ${g[1].toFixed(1)}`); continue; }
      if (k === 'landed') { // (a car has to land where it would be shown on a machine that had not stood still)
        const g = got[n][k], e = got[n].even, wrong = !e || g[10] > e[10] + 3 || g[11] > e[11] * 1.25 + 3; if (wrong) bad.push(`${n}: cars land in the wrong place`);
        console.log(`${wrong ? 'FAIL ' : 'ok   '}${n.padEnd(20)} landed: ${g[0]} cars, off their true place by 50 % 99 % worst ${g.slice(10, 13).map(v => v.toFixed(1)).join(' ')} cm; with nobody standing still ${e ? e.slice(10, 13).map(v => v.toFixed(1)).join(' ') : 'not known'}`); continue; }
      const g = got[n][k], lim = (LIMITS.limits[n] || {})[k] || (LIMITS.limits[n] || {})['*'] || LIMITS.limits['*'], live = LIMITS.live && LIMITS.live[n] && LIMITS.live[n][k], over = [[g[2], lim[0], 'drift'], [g[4], lim[1], 'jolt 99 %'], [g[5], lim[2], 'jolt']].filter(q => q[0] > q[1]).map(q => `${q[2]} ${q[0]} over ${q[1]}`); if (g[9]) over.push('backwards ' + g[9] + ' times');
      if (over.length) bad.push(`${n}, ${k}: ${over.join(', ')}`); const f = (v, w = 6) => v.toFixed(1).padStart(w);
      console.log(`${over.length ? 'FAIL ' : 'ok   '}${n.padEnd(20)} ${k.padEnd(9)}${String(g[0]).padStart(6)} |${f(g[1])}${f(g[2])}${f(g[3])} (${f(g[6], 4)}) |${f(g[4])}${f(g[5])} |${g[7].toFixed(2).padStart(6)}${g[8].toFixed(2).padStart(6)} |${f(g[10])}${f(g[11])}${f(g[12])} |${f(g[13])}${f(g[14])} |${live ? f(live[2]) + f(live[4]) + f(live[5]) : ''}`);
    }
  }
  if (keep) require('fs').writeFileSync(path.join(__dirname, 'smooth.json'), JSON.stringify(LIMITS, null, 1).replace(/\[\s+([^\[\]]*?)\s+\]/g, (m, q) => '[' + q.replace(/\s+/g, ' ') + ']') + '\n');
  say(!bad.length, 'smooth', bad.length ? bad.length + ' over their limits' : 'every way within its limits');
};
// ----- strangers' data -----
// One guest sends rubbish: broken packets, another player's car, huge and impossible numbers, thousands of events. The
// race must go on as it would, with nobody's car but the liar's own touched.
const junk = (r, d = 0) => { const p = [0, 1, -1, 0.5, 1e9, -1e9, 1e308, NaN, Infinity, null, undefined, true, '', 'S', 'lap', '<b>x</b>', '__proto__', 'constructor', 'length', 255, 4294967295]; const k = Math.floor(r() * 26); return k < p.length ? p[k] : d > 2 ? 7 : k < 24 ? Array.from({ length: Math.floor(r() * 6) }, () => junk(r, d + 1)) : { id: junk(r, d + 1), s: junk(r, d + 1) }; };
const sound = r => r.cars.every(c => [c.x, c.y, c.h, c.vx, c.vy, c.r, c.dist, c.fuel, c.penalty, c.lap].every(Number.isFinite) && c.wheels.every(w => Number.isFinite(w.wear) && Number.isFinite(w.omega))) && Number.isFinite(r.time);
T.strangers = () => {
  const w = new World({ players: 3, field: 6, laps: 1, net: { D: 40, J: 10, loss: 0 } }), r = U.rng(77), H = w.M[0], kinds = ['lap', 'car', 'hit', 'ret', 'pen', 'chq', 'flags', 'own', 'res', 'xx']; let sent = 0, taken = 0, thrown = null, forged = 0, real = null;
  const hear = H.net.hear.bind(H.net), states = H.net.states.bind(H.net);
  w.run(W => W.M.every(A => A.race.done), (W, A) => {
    if (A !== H || !H.race.green || thrown) return;
    try {
      const mine = 1, his = 2, C = H.race.cars, was = [0, 2, 3, 4, 5].map(i => [C[i].x, C[i].y, C[i].vx, C[i].penalty, C[i].lapTimes.length, C[i].retired, C[i].finished].join());
      for (let k = 0; k < 6; k++) {
        const kind = kinds[Math.floor(r() * kinds.length)]; sent++;
        // (a third of them right in form, about a car that is not his)
        const m = r() < 0.35 ? { lap: ['lap', his, 1, 10, 1, 1, 0.3, 0.3, 0.4, 0], car: ['car', his, 'S', 3, 90, 9, 1023, 15, 2, 1, [100, 100, 100, 100], 0, 'SSS', 1, 2], hit: ['hit', his, 1, 1, 1, 0, 90, 1, 1, 1], ret: ['ret', his], pen: ['pen', his, 60], chq: ['chq', 5], flags: ['flags', [[0, 100, 1]], [], 0], own: ['own', his, 1], res: ['res', C.map(c => [c.id, 1, 1, 0, 1, 0, 0, 0])], xx: 7 }[kind] : [kind, ...Array.from({ length: Math.floor(r() * 14) }, () => junk(r))];
        if (Array.isArray(m) && m[1] === mine) continue; // (about his own car he may say what he likes: tested below)
        if (hear(mine, JSON.parse(JSON.stringify(m)))) { taken++; if (m[1] === his) forged++; }
      }
      const n = r() < 0.5 ? Math.floor(r() * 1500) : 8 + 38 * Math.floor(1 + r() * 5), b = new Uint8Array(n); for (let i = 0; i < n; i++) b[i] = r() * 256; if (n > 8 && r() < 0.8) { b[0] = 0x53; b[1] = H.net.rn; const dv = new DataView(b.buffer); dv.setUint32(2, H.net.n - 10); b[6] = (n - 8) / 38; b[7] = 0; b[8] = r() < 0.7 ? his : 0; }
      states(mine, b);
      const now = [0, 2, 3, 4, 5].map(i => [C[i].x, C[i].y, C[i].vx, C[i].penalty, C[i].lapTimes.length, C[i].retired, C[i].finished].join()); if (now.some((s, i) => s !== was[i])) thrown = 'somebody else\'s car was changed';
      if (!sound(H.race)) thrown = 'a number is broken';
    } catch (e) { thrown = String(e.stack || e); }
  });
  const tb = w.M.map(A => table(A.race));
  say(!thrown && !forged && !w.timeout && tb.every(t => t === tb[0]), 'strangers', `${sent} false events from a guest to the host, ${taken} taken (${forged} of them about another's car), ${H.net.bad} refused; ${thrown || 'every number sound, nobody else touched'}; results ${tb.every(t => t === tb[0]) ? 'the same on all' : 'DIFFER'}${w.timeout ? ' TIMED OUT' : ''}`);
  // about his own car: any values at all in his own packets
  const v = new World({ players: 2, field: 4, laps: 1, net: { D: 40, J: 10, loss: 0 } }), K = v.M[0]; let bad = null, n2 = 0;
  v.run(W => K.race.time > 40, (W, A) => {
    if (A !== K || !K.race.green || bad) return;
    try {
      for (let k = 0; k < 4; k++) { const kind = ['lap', 'car', 'hit', 'ret'][Math.floor(r() * 3)], m = [kind, 1, ...Array.from({ length: { lap: 8, car: 13, hit: 8, ret: 0 }[kind] }, () => (r() < 0.8 ? Math.floor(r() * 90) : junk(r)))]; K.net.hear(1, m); n2++; }
      const b = new Uint8Array(46), dv = new DataView(b.buffer), q = K.race.cars[1]; for (let i = 8; i < 46; i++) b[i] = r() * 256; b[0] = 0x53; b[1] = K.net.rn; dv.setUint32(2, K.net.n - 5); b[6] = 1; b[8] = 1; dv.setInt32(12, (q.x + (r() - 0.5) * 60) * 1000); dv.setInt32(16, (q.y + (r() - 0.5) * 60) * 1000); b[45] = 0; K.net.states(1, b);
      if (!sound(K.race)) bad = 'a number is broken';
    } catch (e) { bad = String(e.stack || e); }
  });
  say(!bad, 'strangers', `${n2} events and as many states of any value about his own car: ${bad || 'every number on the host stays sound'}; the host\'s own car ${K.race.cars[0].retired ? 'out' : 'still racing'}, at ${K.race.cars[0].dist.toFixed(0)} m`);
};
// one hostile guest, right in form and still out to break the race: each of these once ended or stalled the host's
T.wreck = () => {
  const start = (o = {}) => { const w = new World(Object.assign({ players: 3, field: 6, laps: 3, net: { D: 20, J: 0, loss: 0 } }, o)); w.run(W => W.M[0].race.green && W.M[0].race.time - W.M[0].race.startTime > (o.till || 6)); return w; };
  const car = (id, comp) => ['car', id, comp, 0, 0, 0, 0, 0, 0, 0, [2, 2, 2, 2], 40, 'S', 0, 2.6], lap = (n, at, t) => ['lap', 1, n, at, t, 1, t / 3, t / 3, t / 3, 0]; // (at: the race's time at the line, in seconds)
  // tyres that are no tyres
  { const w = start(), A = w.M[0], bad = []; let threw = '';
    for (const c of ['', 'SM', 'MH', 'SMHIW', 'x', ['S'], null, 0]) { if (A.net.hear(1, car(1, c))) bad.push(JSON.stringify(c)); try { A.net.hear(1, lap(1, A.race.time, 90)); F1.Race.step(A.race, DT); if (!A.race.cars[1].compound || !A.race.cars[1].compound.id) threw = 'a car without tyres'; } catch (e) { threw = threw || String(e.message); } }
    say(!bad.length && !threw && A.net.hear(1, car(1, 'M')) && A.race.cars[1].compound.id === 'M', 'wreck', 'tyres: ' + (bad.length || threw ? `taken ${bad.join(' ')} ${threw}` : 'only the five there are')); }
  // a burst of hits, with full damage
  { const ms = []; let taken = 0, on = 0, planes = 0;
    for (const n of [0, 400]) { const w = start({ damage: 'full' }), A = w.M[0], q0 = A.net.ev.length; for (let k = 0; k < n; k++) if (A.net.hear(1, ['hit', 1, 2.4, 0.3 - k % 7 * 0.1, -1, 0, 30 + k % 20, 1, 0, 0])) taken++; on += A.net.ev.length - q0; const s = A.race.cars[1].dm && A.race.cars[1].dm.soft; if (n && s) planes = s.planes.length; const t0 = process.cpuUsage(); for (let k = 0; k < 240; k++) F1.Race.step(A.race, DT); const c = process.cpuUsage(t0); ms.push((c.user + c.system) / 1000); }
    say(planes <= 4 && taken <= 12 && on <= 12 && ms[1] < ms[0] * 2.5 + 150, 'wreck', `400 hits at once: ${taken} taken, ${on} passed on, ${planes} at work in the car; the second after it took ${ms[1].toFixed(0)} ms of the processor (${ms[0].toFixed(0)} without)`); }
  // packets full of old states of one car
  { const w = start({ till: 8 }), A = w.M[0], q = A.race.cars[1], n = 36, b = new Uint8Array(8 + 38 * n), dv = new DataView(b.buffer); const ms = [], K = 30;
    for (let p = 0; p < K; p++) {
      b[0] = 0x53; b[1] = A.net.rn; dv.setUint32(2, A.net.n - 465 + p * 4 >>> 0); b[6] = n; for (let k = 0; k < n; k++) { const o = 8 + k * 38; b[o] = 1; dv.setInt32(o + 4, q.x * 1000); dv.setInt32(o + 8, q.y * 1000); dv.setInt16(o + 14, 6000); b[o + 37] = 255 - k * 7; }
      A.net.body[1].t = 1; const t0 = process.hrtime.bigint(); A.net.states(1, b); ms.push(Number(process.hrtime.bigint() - t0) / 1e6); }
    say(pc(ms, 0.5) < 1, 'wreck', `a packet with ${n} old states of one car costs ${pc(ms, 0.5).toFixed(2)} ms (the middle one of ${K}; ${(ms.reduce((a, v) => a + v, 0) / K).toFixed(2)} on average, which other work on the computer can drive up)`); }
  // laps nobody drove
  { const w = start({ till: 30 }), A = w.M[0], c = A.race.cars[1], ref = A.race.track.refLap, g = A.race.startTime, was = c.lapTimes.length; let took = 0;
    for (let k = 1; k <= 3; k++) if (A.net.hear(1, lap(was + k, A.race.time, 0.001))) took++;
    const early = A.net.hear(1, lap(was + 1, g + ref * 0.4, ref * 0.4)), wrong = A.net.hear(1, lap(was + 1, g + ref * 0.6, 5)), none = c.lapTimes.length === was;
    const flag = A.race.chequered, best = A.race.fastest && A.race.fastest.t < 10;
    // (and one that is right is taken: else all of them may be refused for their shape alone)
    const right = A.net.hear(1, lap(was + 1, g + ref * 0.6, ref * 0.6)) && c.lapTimes.length === was + 1;
    say(!took && !early && !wrong && none && right && !flag && !c.finished && !best, 'wreck', `laps: three in one step ${took ? took + ' taken' : 'refused'}, one after 0.4 of a lap's time ${early ? 'taken' : 'refused'}, one whose time does not fit ${wrong ? 'taken' : 'refused'}, a right one ${right ? 'taken' : 'REFUSED'}; ${flag ? 'the flag is out' : 'no flag'}`); }
  // what is passed on fills the queue: the host's own word still goes out
  { const w = start(), A = w.M[0]; let k = 0; for (; k < 1200; k++) A.net.hear(1, car(1, 'SMH'[k % 3])); const full = A.net.ev.length; A.net.send(-1, ['res', []]); const last = A.net.ev[A.net.ev.length - 1];
    say(full <= 200 && last && last[1][0] === 'res', 'wreck', `${k} messages in one step: ${full} waiting to be passed on, the results ${last && last[1][0] === 'res' ? 'still go out' : 'DROPPED'}`); }
  // whatever goes wrong with a message stays with the message
  { const w = start(), A = w.M[0], was = A.net.event; let threw = false; A.net.event = () => { throw new Error('test'); }; const warn = console.warn; console.warn = () => {}; try { A.net.mail({ from: 1, e: ['ret', 1] }); } catch (e) { threw = true; } console.warn = warn; A.net.event = was; F1.Race.step(A.race, DT);
    say(!threw, 'wreck', `an error while reading a message ${threw ? 'ENDS THE RACE THREAD' : 'costs that message only'}`); }
  // every kind of message with one element of the wrong type, each in turn
  { const w = start(), A = w.M[0], B = w.M[1], good = { lap: lap(1, A.race.time, 90), car: car(1, 'S'), hit: ['hit', 1, 1, 1, 1, 0, 9, 1, 0, 0], imp: ['imp', 1, 0, A.step - 9, A.step, 5, 5, -1], ret: ['ret', 1], pen: ['pen', 1, 5], chq: ['chq', 99], flags: ['flags', [[1, 100, 0]], [2], 0], own: ['own', 1, 0], res: ['res', [0, 1, 2, 3, 4, 5].map(i => [i, 1, 9, 0, 9, 0, 0, 0])] }, bad = [];
    for (const kd in good) for (let i = 1; i < good[kd].length; i++) for (const v of ['7', null, {}, [], NaN, 1e300, true, [[1]], 'constructor']) { const m = good[kd].slice(); if (kd === 'lap' && i === 5 && v === true || JSON.stringify(m[i]) === JSON.stringify(v)) continue; if ((kd === 'flags' && i < 3) && Array.isArray(v) && !v.length) continue; m[i] = v; for (const [M, from] of [[A, 1], [B, 0]]) { const C = M.race.cars.map(c => [c.penalty, c.lapTimes.length, c.retired].join()).join(); let r; try { r = M.net.hear(from, m); } catch (e) { r = 'threw ' + e.message; } if (r || C !== M.race.cars.map(c => [c.penalty, c.lapTimes.length, c.retired].join()).join()) bad.push(`${kd}[${i}]=${JSON.stringify(v)} ${r}`); } }
    const his = good.lap.slice(); his[1] = 0; // (a lap nobody has driven yet is taken from the host only, for a car of its own)
    const odd = Object.keys(good).filter(kd => !A.net.hear(1, good[kd]) && !B.net.hear(0, kd === 'lap' ? his : good[kd])); // (as they are, they have to be taken)
    say(!odd.length, 'wreck', odd.length ? 'refused although right: ' + odd.join(', ') : 'and each of them as it should be was taken');
    say(!bad.length, 'wreck', bad.length ? `${bad.length} with a wrong type were taken: ${bad.slice(0, 4).join('; ')}` : 'every message with one element of the wrong type was refused'); }
};
// (js/net.js with a made up page around it)
function page() {
  const g = globalThis; if (F1.Net) return F1.Net;
  g.document = g.document || { currentScript: { src: 'x/js/net.js?v=test' }, addEventListener() {}, hidden: false, hasFocus: () => true }; g.addEventListener = g.addEventListener || (() => {}); g.removeEventListener = g.removeEventListener || (() => {}); g.location = g.location || { origin: 'http://x', pathname: '/', search: '', hash: '' };
  if (!F1.NetSet) require('vm').runInThisContext(require('fs').readFileSync(path.join(__dirname, '../js/netset.js'), 'utf8'), { filename: 'netset.js' });
  if (!F1.NetPrint) { for (const f of ['netrules.js', 'netprint.js', 'netsame.js']) require('vm').runInThisContext(require('fs').readFileSync(path.join(__dirname, '../js', f), 'utf8'), { filename: f }); const of = F1.NetPrint.of; F1.NetPrint.of = r => (r.cfg ? of(r) : {}); } // (a made up race has nothing to print)
  require('vm').runInThisContext(require('fs').readFileSync(process.env.NETJS || path.join(__dirname, '../js/net.js'), 'utf8'), { filename: 'net.js' }); return F1.Net;
}
// A circuit comes out the same on every machine: one process has built others before it, the next has never seen it.
// (GEN2=1 for the generated ones; IDS=a,b names them)
T.same = () => {
  const ids = (process.env.IDS || 'kestrel,gen-42,gen2-city-77-0').split(','), run = list => require('child_process').spawnSync(process.execPath, [__filename, '--print', ...list], { env: Object.assign({}, process.env, { GEN2: '1' }), encoding: 'utf8', maxBuffer: 1e8 }).stdout.split('\n').filter(l => l.startsWith('print ')).map(l => l.split(' '));
  const all = new Map(run(ids).map(l => [l[1], l[2]])), one = ids.map(id => (run([id])[0] || [])[2]), off = ids.filter((id, i) => !one[i] || one[i] !== all.get(id));
  say(!off.length, 'same', off.length ? 'differ or not built: ' + off.join(', ') : `${ids.length} circuits, each built in a process that had never opened one and in one that had built the others: the same fingerprints`); if (process.env.V) ids.forEach((id, i) => console.log('      ' + id + ' ' + one[i] + ' ' + all.get(id)));
};
// Two browsers whose sines differ in the last digit must agree; a road or a wall somewhere else must not
T.alike = () => {
  const C = page().Check, tr = F1.Race.getTrack(process.env.IDS || TRACK), a = C.shape(tr), r = U.rng(4), copy = f => { const o = Object.assign({}, tr); for (const k of ['x', 'y', 'z', 'hwA', 'bank']) o[k] = Float64Array.from(tr[k], f); for (const k of ['runW', 'barr']) o[k] = tr[k].map(v => Float64Array.from(v, f)); return o; };
  const tiny = copy(v => v * (1 + (r() - 0.5) * 1e-7)), edge = copy(v => v); for (const s of [0, 1]) for (let i = 1; i < tr.N; i++) if (Math.abs(tr.barr[s][i] - tr.barr[s][i - 1]) > 1 && r() < 0.03) edge.barr[s][i] = tr.barr[s][i - 1]; // (where a wall jumps; on the generated circuits it moves a little at every step)
  const road = copy(v => v); for (let i = 200; i < 260; i++) road.x[i] += 0.3; const wall = copy(v => v); for (let i = 200; i < 420; i++) wall.barr[0][i] += 1; const hill = copy(v => v); for (let i = 0; i < tr.N; i++) hill.z[i] *= 1.05;
  const res = [['a last digit off', tiny, true], ['some wall ends one step on', edge, true], ['30 cm of road moved', road, false], ['440 m of wall moved', wall, false], ['hills 5 % higher', hill, false]].map(([n, o, want]) => [n, C.alike(a, C.shape(o)) === want]);
  say(res.every(x => x[1]), 'alike', `${(a.byteLength / 1024).toFixed(1)} kB for ${(tr.L / 1000).toFixed(1)} km; ` + res.map(x => x[0] + (x[1] ? '' : ' WRONG')).join(', '));
};
// the lobby with made up connections
T.lobby = () => {
  page();
  const N = F1.Net, s = N.host({ name: 'Host', team: 0, driver: 0 }), bad = [], wire = () => { const d = { out: [], open: true, event(m) { d.out.push(JSON.parse(JSON.stringify(m))); }, state() {}, close() { d.open = false; if (d.ondown) d.ondown(); } }; s.enter(d); d.say = m => d.onevent(typeof m === 'string' ? m : JSON.stringify(m)); d.last = k => d.out.filter(m => m[0] === k).pop(); return d; };
  const ck = (ok, what) => { if (!ok) bad.push(what); }, hello = (o, d = wire()) => { d.say(['hello', Object.assign({ p: 1, v: N.BUILD, name: 'Guest', team: 0, driver: 0 }, o)]); return d; };
  const a = hello({ name: '<img src=x onerror=alert(1)>' }), A = s.players.get(1); ck(A && !/[<>=()]/.test(A.name) && A.name.length <= 16, 'markup in a name: ' + (A && A.name)); ck(A && (A.team !== 0 || A.driver !== 0), 'two players in one car');
  ck((hello({ v: 'older' }).last('no') || [])[1] === 'version', 'an old version was let in'); ck((hello({ p: 9 }).last('no') || [])[1] === 'version', 'another protocol was let in');
  { const d = wire(); d.say('{{{'); d.say('[1,2'); d.say(['me', { name: 'x' }]); d.say(['start', {}]); d.say('x'.repeat(200000)); d.say(null); d.say([]); d.say({}); ck(s.players.size === 2, 'somebody got in without a hello'); d.say(['hello', null]); ck(!d.open, 'an empty hello was kept'); }
  for (const o of [{ name: '' }, { name: '<>', team: 98, driver: 1 }, { name: '\u202Eabc\u0000', team: 40 }, { name: 'Guest', team: 3 }]) hello(o); ck(s.list().every(p => typeof p.name === 'string' && p.name && p.team >= 0 && p.team < F1.Data.TEAMS.length && (p.driver === 0 || p.driver === 1)), 'a broken player'); ck(new Set(s.list().map(p => p.name)).size === s.players.size && new Set(s.list().map(p => p.team * 2 + p.driver)).size === s.players.size, 'two with one name or one car');
  hello({}); hello({}); const n = s.players.size; ck(n === 8, 'eight players: ' + n); ck((hello({}).last('no') || [])[1] === 'full', 'a ninth player was let in');
  // what only the host may say changes nothing when a guest says it
  const was = JSON.stringify([s.set, s.track, s.state]); for (const m of [['lobby', { players: [] }], ['start', { rn: 1 }], ['no', 'kick'], ['end'], ['setup', { laps: 50 }], ['kick', 0], ['go', 1], ['trk', 1, 'ok'], ['me', { name: 'A', id: 0, trk: 'ok', ready: true, away: false }], ['loaded', 1], ['r', 1, ['pen', 0, 60]]]) a.say(m); ck(JSON.stringify([s.set, s.track, s.state]) === was, 'a guest changed the lobby'); ck(!s.players.get(1).ready, 'ready without the circuit');
  // a message another file adds (Net.plug): taken in its own shape only, from the side that may send it, and handed on with who said it
  { const got = [], { is } = NS; N.plug('test', { guest: is.int(0, 7), take: (q, v, p) => got.push([v, p && p.id]), enter: () => got.push('in'), lost: () => got.push('out') });
    for (const m of [['x', 'test', 3], ['x', 'test', 8], ['x', 'test', '3'], ['x', 'nobody', 1], ['x', 'test'], ['x', 'constructor', 1], ['x', 'test', 1, 2]]) a.say(m); ck(JSON.stringify(got) === '[[3,1]]', 'added messages: ' + JSON.stringify(got)); s.tellAll('test', 5); s.tellOne(2, 'test', 6); ck(JSON.stringify(a.last('x')) === '["x","test",5]', 'the host does not reach all'); }
  // a flood: most of it falls away, and who does not stop is shown out
  let k = 0; const t0 = Date.now(); while (a.open && k < 20000) { a.say(['p', k, 1]); k++; } ck(!a.open, 'a flood went on'); ck(Date.now() - t0 < 2000, 'a flood cost ' + (Date.now() - t0) + ' ms');
  ck(s.players.size === n - 1, 'the flooder is still in');
  // the guest's side: a host who sends nonsense
  const r = U.rng(5), gs = N.guest({ name: 'Me' }), h = { event() {}, state() {}, close() { h.open = false; }, open: true }; gs.join(h); h.onup(); h.onevent('["hi",3]'); ck(gs.state === 'lobby' && gs.me === 3, 'the guest did not get in');
  try { for (let i = 0; i < 6000; i++) { const kd = ['q', 'hi', 'lobby', 'start', 'go', 'late', 'r', 'xx'][Math.floor(r() * 8)]; h.onevent(JSON.stringify(i % 3 ? [kd, junk(r), junk(r)] : [kd, { players: junk(r), track: { n: 1, id: junk(r), print: 'x', name: junk(r) }, set: { laps: junk(r), mode: junk(r), weather: junk(r) }, cars: junk(r), grid: junk(r), who: junk(r) }])); } } catch (e) { bad.push('the guest fell over: ' + (e.stack || e)); }
  ck(!gs.race, 'nonsense started a race'); ck(Object.keys(N.SETS).every(q => N.SETS[q].includes(gs.set[q])), 'a setting outside its list: ' + JSON.stringify(gs.set));
  for (const t of ['', 'slip-', 'slip-' + 'A'.repeat(130), 'x'.repeat(1e5), 'slip-' + '_'.repeat(700), null, 7, {}]) { const q = N.Codes.read(t); ck(q.err, 'a false code was read'); }
  s.leave(); say(!bad.length, 'lobby', bad.length ? bad.join('; ') : `names cleaned, one car each, 8 at most, old versions, nonsense and host's orders from guests refused, a flood cut off after ${k} messages`);
};
// the session against one hostile player, and what the race's page does when its thread ends
const rest = ms => new Promise(r => setTimeout(r, ms));
T.guard = async () => {
  page(); const N = F1.Net, wire = s => { const d = { out: [], open: true, event(m) { d.out.push(JSON.parse(JSON.stringify(m))); }, state() {}, close() { d.open = false; if (d.ondown) d.ondown(); } }; s.enter(d); d.say = m => d.onevent && d.onevent(typeof m === 'string' ? m : JSON.stringify(m)); d.n = k => d.out.filter(m => m[0] === k).length; return d; };
  const G0 = F1.Game; F1.Game = Object.assign({ state: 'menu', netBeat() {}, launchStop() {}, quitToMenu() {}, netPrep: async () => true }, {}); const L0 = F1.SimWorker; F1.SimWorker = { Link: {} };
  const hi = { p: 1, v: N.BUILD, name: 'Guest', team: 1, driver: 0, ready: false };
  // long messages count, and the lobby goes out five times a second at most
  { const s = N.host({ name: 'Host', team: 0, driver: 0 }), a = wire(s), b = wire(s); a.say(['hello', hi]); b.say(['hello', hi]); s.track = { n: 1, id: 'x', name: 'x', kind: 'made', print: 'x' };
    let k = 0; const long = 'x'.repeat(200000); while (a.open && k < 3000) { a.say(long); k++; }
    say(!a.open && k < 1000, 'guard', `messages of 200 kB: ${a.open ? 'never counted, still in after ' + k : 'shown out after ' + k}`);
    await rest(250); const c0 = b.n('lobby'), t0 = Date.now(), c = wire(s); c.say(['hello', hi]); let sent = 0; while (Date.now() - t0 < 1000) { c.say(['me', { name: 'n' + sent, team: 2, driver: 1, ready: false }]); c.say(['prep', 1, sent % 100]); sent += 2; await rest(8); } const n = b.n('lobby') - c0; await rest(260);
    const last = b.out.filter(m => m[0] === 'lobby').pop()[1].players.find(p => p[0] === [...s.players.values()].find(p => p.d === c).id), real = [...s.players.values()].find(p => p.d === c);
    say(n <= 7 && last[1] === real.name && last[8] === real.prep, 'guard', `${sent} changes in a second: the lobby sent ${n} times to each player${last[1] === real.name && last[8] === real.prep ? ', the last state arrived' : ', THE LAST STATE DID NOT ARRIVE'}`); s.leave(); }
  // every message of the session with one item of the wrong type: dropped before anything is read from it
  { const s = N.host({ name: 'Host', team: 0, driver: 0 }), bad = [], junkies = ['7', null, {}, [], -1, 1e300, true, [[1]], 'constructor', 0.5], good = { me: ['me', { name: 'B', team: 2, driver: 1, ready: false }], p: ['p', 5, 5], shape: ['shape', 1], prep: ['prep', 1, 50], trk: ['trk', 1, 'ok'], loaded: ['loaded', 1, { build: 'x', set: 'x', rain: '0.6', sc: [0] }], line: ['line', 1], back: ['back', 1], r: ['r', 1, ['ret', 1]] };
    s.track = { n: 1, id: 'x', name: 'x', kind: 'made', print: 'x' };
    for (const kd in good) for (let i = 1; i < good[kd].length; i++) for (const v of junkies) { if (kd === 'p' && (v === 0.5) || kd === 'r' && i === 2 && Array.isArray(v) && v.length) continue; const d = wire(s); d.say(['hello', hi]); const p = [...s.players.values()].find(q => q.d === d), m = JSON.parse(JSON.stringify(good[kd])), was = JSON.stringify([p.name, p.team, p.driver, p.trk, p.prep, p.rtt, p.away]), dr = s.dropped; m[i] = v; let e = ''; try { d.say(m); } catch (x) { e = 'threw ' + x.message; } if (e || s.dropped === dr || JSON.stringify([p.name, p.team, p.driver, p.trk, p.prep, p.rtt, p.away]) !== was) bad.push(kd + '[' + i + ']=' + JSON.stringify(v) + e); d.say(['bye']); }
    for (const f of ['name', 'team', 'driver']) for (const v of [null, {}, [], '7', 0.5, -1]) { if (f === 'name' && v === '7') continue; const d = wire(s), n = s.players.size; d.say(['hello', Object.assign({}, hi, { [f]: v })]); if (s.players.size !== n || d.open) bad.push('hello.' + f + '=' + JSON.stringify(v)); d.say(['bye']); }
    s.leave(); say(!bad.length, 'guard', bad.length ? `${bad.length} of a guest's messages with a wrong type were read: ${bad.slice(0, 5).join('; ')}` : 'every message of a guest with one item of the wrong type was dropped unread'); }
  { const g = N.guest({ name: 'Me' }), h = { event() {}, state() {}, close() {}, open: true }, bad = []; g.join(h); h.onup(); h.onevent('["hi",1]'); const P = [[0, 'H', 0, 0, 0, 'ok', 0, 0, 100, 0], [1, 'Me', 1, 0, 0, 'busy', 5, 0, 0, 0]], L = { players: P, track: { n: 1, id: 'kestrel', name: 'K', kind: 'game', print: 'x', line: '' }, set: {}, state: 'lobby', odd: [] };
    const tryIt = (m, what) => { const dr = g.dropped, was = JSON.stringify([g.track, g.set, [...g.players]]); try { h.onevent(JSON.stringify(m)); } catch (e) { bad.push(what + ' threw'); } if (g.dropped === dr || JSON.stringify([g.track, g.set, [...g.players]]) !== was) bad.push(what); };
    for (const v of [null, {}, 1, [1], [[1]], [[1, 'constructor']], [[1, 'rain', 1]], Array(9).fill([1, 'rain'])]) tryIt(['lobby', Object.assign({}, L, { odd: v })], 'odd=' + JSON.stringify(v));
    for (const m of [['odd'], ['odd', '1'], ['again', {}, 'x'], ['line', 1, 0, 99, 'x'], ['line', 1, -1, 2, 'x'], ['line', 1, 0, 1, 5], ['line', 1, 0, 1, 'x'.repeat(20000)]]) tryIt(m, JSON.stringify(m).slice(0, 40));
    for (const f of ['n', 'id', 'name', 'kind', 'print', 'line']) for (const v of [null, {}, [], true, ['x']]) tryIt(['lobby', Object.assign({}, L, { track: Object.assign({}, L.track, { [f]: v }) })], 'track.' + f + '=' + JSON.stringify(v));
    for (let i = 0; i < 10; i++) for (const v of [null, {}, [], '\u0000', 1e9]) { if (i === 1 && v === '\u0000') continue; const q = JSON.parse(JSON.stringify(P)); q[1][i] = v; tryIt(['lobby', Object.assign({}, L, { players: q })], `player[${i}]=${JSON.stringify(v)}`); }
    say(!bad.length, 'guard', bad.length ? `${bad.length} of a host's messages with a wrong type were read: ${bad.slice(0, 5).join('; ')}` : 'every lobby message of a host with one item of the wrong type was dropped unread');
    // a host who sends one new circuit after the other: only the one it stays at is built, and two are kept
    const gt = F1.Race.getTrack, ids = Array.from({ length: 12 }, (_, i) => 'gen2-test-' + i), have = new Set(), of = N.Check.of; let built = 0; N.Check.of = async id => { if (!have.has(id)) { built++; have.add(id); } return { state: 'ok', print: 'x' }; }; const ft = F1.Race.forgetTrack, ht = F1.Race.hasTrack; F1.Race.forgetTrack = id => have.delete(id); F1.Race.hasTrack = id => have.has(id);
    ids.slice(0, 8).forEach((id, i) => h.onevent(JSON.stringify(['lobby', Object.assign({}, L, { track: { n: 10 + i, id, name: 'x', kind: 'made', print: 'x', line: '-' } })]))); await rest(650); const quick = built; for (let i = 8; i < 12; i++) { h.onevent(JSON.stringify(['lobby', Object.assign({}, L, { track: { n: 10 + i, id: ids[i], name: 'x', kind: 'made', print: 'x', line: '-' } })])); await rest(560); }
    const early = built; await rest(5000);
    N.Check.of = of; F1.Race.getTrack = gt; F1.Race.forgetTrack = ft; F1.Race.hasTrack = ht;
    say(quick === 1 && early === 3 && built === 4 && have.size <= 2, 'guard', `eight circuits at once: ${quick} built; four more, 0.6 s apart: ${early - quick} built at once, one more after five seconds, ${have.size} kept`); g.leave(); }
  // the race's own thread ends by an error: the session ends with a word about it, nothing goes to the page's old copy
  { const s = N.host({ name: 'Host', team: 0, driver: 0 }), b = wire(s); b.say(['hello', hi]); await rest(5); let page = 0, quits = 0; F1.Game.launchNet = () => {}; F1.Game.quitToMenu = () => { quits++; }; s.launch({ rn: 1, cars: [[0, 0], [1, 0]], who: { 0: 0, 1: 1 }, names: {}, grid: [0, 1], hold: 1, seed: 1, track: 'kestrel', set: s.set }); const R = s.race, link = { usable: true, dead: false, net() {} };
    globalThis.document.querySelector = globalThis.document.querySelector || (() => null); R.loaded({ net: { mail: () => page++, flush: () => null, auto: false }, player: {} }, link).then(() => {}, () => {}); await rest(10); if (!R.t0) R.begin(performance.now()); F1.Game.net = R; F1.Game.state = 'race'; R.steps = 500; link.dead = true; link.usable = false; R.mail({ e: ['ret', 1], from: 1 }); const d = R.due(0); s.beat(); await rest(5);
    say(s.over && s.why === 'broke' && !page && d === 0 && b.n('end') === 1, 'guard', `the race's thread ends: ${s.over ? 'the session ends (' + s.why + '), the others are told' : 'THE SESSION GOES ON'}, ${page} messages to the page's old copy, ${d ? 'the old copy runs on' : 'the race stands still'}`); if (!s.over) s.leave(); }
  F1.Game = G0; F1.SimWorker = L0;
};
// A made up clock for what runs by timers: a busy computer then makes a test slower, and changes nothing of what happens in it.
// Time passes only in rest(ms), where the timers go off in their order
const madeClock = () => {
  const real = { st: setTimeout, ct: clearTimeout, dn: Date.now }, t0 = performance.now(), d0 = Date.now(), soon = () => new Promise(r => setImmediate(r)); let t = t0, q = [];
  Object.defineProperty(performance, 'now', { value: () => t, configurable: true, writable: true }); Date.now = () => Math.floor(d0 + t - t0);
  globalThis.setTimeout = (f, ms) => { const e = { at: t + Math.max(1, ms || 0), f }; q.push(e); return e; }; /* (as a real one: with a wait of 1e-13 ms, left over by rounding, the time would never pass) */ globalThis.clearTimeout = e => { const k = q.indexOf(e); if (k >= 0) q.splice(k, 1); else if (e && !e.f) real.ct(e); };
  return { rest: async ms => { const to = t + ms; for (;;) { await soon(); let e = null; for (const x of q) if (x.at <= to && (!e || x.at < e.at)) e = x; if (!e) break; q.splice(q.indexOf(e), 1); t = Math.max(t, e.at); e.f(); } t = to; await soon(); },
    nap: ms => new Promise(r => real.st(r, ms)), // (real time, for what is worked out elsewhere: a circuit's check sum)
    end() { delete performance.now; Date.now = real.dn; globalThis.setTimeout = real.st; globalThis.clearTimeout = real.ct; q = []; } };
};
// two whole sessions talking to each other, all that they really send: join, circuit, settings, ready, start, race, back, again
// (the races on a made up clock)
T.meet = async () => {
  page(); document.querySelector = document.querySelector || (() => null);
  const N1 = page(); F1.Net = null; const N2 = page(), bad = [], ck = (ok, what) => { if (!ok) bad.push(what); }, G0 = F1.Game, L0 = F1.SimWorker, id = TRACK, runs = []; F1.SimWorker = { Link: {} };
  F1.Game = { state: 'menu', netBeat() {}, launchStop() {}, quitToMenu() {}, netPrep: async () => true, launchNet: o => runs.push(o) }; ck(N1 !== N2, 'one session only');
  const H = N1.host({ name: 'Host', team: 0, driver: 0 }), g = N2.guest({ name: 'G\u00e4st <1>', team: 0, driver: 0 }), a = { up: true }, b = { up: true }, kinds = new Set(), cp = (to, k) => m => { kinds.add(k + m[0]); const s = JSON.stringify(m); setTimeout(() => to.onevent && to.onevent(s), 4); };
  a.event = cp(b, 'h '); b.event = cp(a, 'g '); a.state = u => setTimeout(() => b.onstate && b.onstate(u.slice().buffer), 4); b.state = u => setTimeout(() => a.onstate && a.onstate(u.slice().buffer), 4); a.close = b.close = () => {};
  const C = madeClock(), rest = C.rest;
  try { g.join(b); H.enter(a); b.onup(); for (let k = 0; k < 500 && !(g.state === 'lobby' && H.players.size === 2); k++) await rest(10); ck(g.state === 'lobby' && g.me === 1 && H.players.size === 2, 'the guest is not in the lobby');
  H.pick(id); H.setup({ laps: 1, field: 6 }); const t0 = Date.now(); while (Date.now() - t0 < 60000 && (H.wait() !== 'ready' || g.trk !== 'ok')) { H.beat(); g.beat(); await rest(20); await C.nap(1); } ck(g.trk === 'ok' && H.wait() === 'ready', `the circuit: ${g.trk}, ${H.wait()}`);
  for (const lap of [1, 2]) {
    runs.length = 0; g.mine({ ready: true }); await rest(250); for (let k = 0; k < 500 && (H.wait() !== '' || !(g.players.get(1) || {}).ready); k++) { H.beat(); g.beat(); await rest(10); } ck(H.wait() === '', 'ready, and still waiting for ' + H.wait()); ck(g.players.size === 2 && g.set.field === 6 && g.players.get(1).ready, 'the guest sees another lobby'); ck(H.start(), 'no start'); for (let k = 0; k < 500 && !(runs.length === 2 && g.race); k++) await rest(10); ck(runs.length === 2 && g.race && H.race, 'not both are loading'); if (!g.race) break;
    const M = [H, g].map(s => { const c = { track: id, mode: 'sim', laps: 1, difficulty: 3, assists: {} }, R = s.race; R.cfg(c); const race = F1.Race.create(c); race.thinkOff = true; R.loaded(race, null).then(() => {}, () => {}); return { s, R, race }; });
    const t1 = Date.now(); while (Date.now() - t1 < 4500 || Date.now() - t1 < 300000 && M.some(q => !q.R.t0 || q.R.steps < 900 || q.race.net.got < 60 || Math.abs(q.R.err || 0) > 50)) { // (longer on a busy computer)
      H.beat(); g.beat(); for (const q of M) if (q.R.t0) { q.acc = (q.acc || 0) + q.R.due(q.acc || 0); let n = 0; while (q.acc >= DT && n < 240) { F1.Race.step(q.race, DT); q.acc -= DT; n++; } q.race.events.length = 0; q.race.fx.length = 0; q.R.asked(n); } await rest(8); }
    ck(M.every(q => q.R.t0 && q.R.steps > 400), 'the race does not run: ' + M.map(q => q.R.steps)); ck(M.every(q => q.race.net.got > 30 && !q.race.net.bad), 'states taken in ' + M.map(q => q.race.net.got + ', refused ' + q.race.net.bad)); ck(Math.abs(M[1].R.err || 0) < 60, 'clocks apart by ' + M[1].R.err);
    g.back(); await rest(30); H.back(); await rest(260); for (let k = 0; k < 500 && !(g.state === 'lobby' && H.wait() === 'ready'); k++) { H.beat(); g.beat(); await rest(10); } ck(H.state === 'lobby' && g.state === 'lobby' && H.wait() === 'ready', `not back in the lobby: ${H.state} ${g.state} ${H.wait()}`);
  }
  ck(!H.dropped && !g.dropped, `messages of our own were dropped: ${H.dropped} by the host, ${g.dropped} by the guest`); H.leave(); await rest(30); ck(g.over && g.why === 'host', 'the guest was not told that the host has left'); g.leave(); } finally { C.end(); } F1.Game = G0; F1.SimWorker = L0; F1.Net = N1;
  say(!bad.length, 'meet', bad.length ? bad.join('; ') : `two sessions joined, chose a circuit, raced twice and parted; ${kinds.size} kinds of message, none dropped: ${[...kinds].sort().join(', ')}`);
};
// How long a guest takes to notice that nothing comes any more, by its own clock, while its page runs evenly, while the page
// itself stands still again and again (a busy computer), and when it slept while the host went on. On a made up clock.
T.weak = async () => {
  const N = page(), H0 = F1.HUD, G0 = F1.Game, real = performance.now.bind(performance), bad = [], out = [];
  for (const [what, gap, sleep] of [['an even page', 50], ['a page that stands still for 1.6 s again and again', 1600], ['a page that beats once a second', 1000], ['a page that slept for 12 s', 50, 12000]]) {
    let t = 1000, weak = 0, lost = 0; Object.defineProperty(performance, 'now', { value: () => t, configurable: true, writable: true });
    F1.HUD = { message: s => { if (/WEAK/.test(s)) weak = weak || t; } }; F1.Game = { state: 'race', netBeat() {} };
    const g = N.guest({ name: 'Guest', team: 1, driver: 0 }), d = { up: true, event() {}, state() {}, close() {} }; g.join(d); d.onup(); g.end = () => { lost = lost || t; }; g.race = { alive: () => true, t0: 1 }; g.state = 'racing';
    for (let k = 0; k < 20; k++) { t += 50; g.heard = t; g.beat(true); }
    const from = t; if (sleep) t += sleep;
    while (t - from < 40000 && !lost) { t += gap; if (sleep) g.heard = t; g.beat(true); }
    const w = weak && (weak - from) / 1000, l = lost && (lost - from) / 1000; out.push(`${what}: ${w ? `said after ${w.toFixed(1)} s` : 'nothing said'}${l ? `, given up after ${l.toFixed(1)} s` : ''}`);
    if (sleep ? w || l : !(w >= 3 && w < 6.6 && l >= 15 && l < 27)) bad.push(what); g.over = true;
  }
  Object.defineProperty(performance, 'now', { value: real, configurable: true, writable: true }); F1.HUD = H0; F1.Game = G0;
  say(!bad.length, 'weak', out.join('; '));
};
// One state after a silence of 3 to 12 s, from every place of a circuit to where a car at 60 m/s is by then: is it put on the right
// stretch of road? (IDS=a,b names circuits, GEN2=1 for the generated ones)
// A session of a test is done: its beat stops too, or it goes on in the parts that follow. (not leave(): that calls the page's stop)
function close(session) {
  session.over = true;
  session.shut();
}

T.clock = () => {
  // How a guest's race follows the host's clock, on a made up one, a minute each. Up to the lights it is simply set. After
  // them a difference of less than half a second goes at 2 to 5 % at most, never past the true place and never at once; where the host's race
  // itself runs slower than time, the guest's runs that much slower too
  const N = page(), H0 = F1.HUD, G0 = F1.Game, L0 = F1.SimWorker, real = performance.now.bind(performance), GREEN = 7600, k = U.clamp; let bad = 0; F1.HUD = { message() {} }; F1.SimWorker = { Link: {} };
  const CASES = [ // what, the host's race (steps) at t ms, the guest's lead when he comes in (steps); how far off at most and from when on (s), pace at least and at most (%)
    ['nothing special', t => t * 0.24, 0, 6, 1, -2, 2], ['93 steps ahead before the lights', t => t * 0.24, 93, 6, 4, -2, 2], ['93 steps behind before the lights', t => t * 0.24, -93, 6, 4, -2, 2],
    ['the host loses 93 steps before the lights', t => t * 0.24 - 93 * k((t - 1000) / 4000, 0, 1), 0, 6, 12, -2.1, 2], ['the host loses 93 steps after the lights', t => t * 0.24 - 93 * k((t - 8000) / 4000, 0, 1), 0, 6, 26, -12, 2],
    ['the host loses 40 steps at once', t => t * 0.24 - (t > 15000 ? 40 : 0), 0, 6, 27, -4.5, 2], ['the host loses 100 steps at once', t => t * 0.24 - (t > 15000 ? 100 : 0), 0, 6, 40, -5, 2],
    ['nothing for 12 s, then a slow answer', t => t * 0.24, 0, 6, 40, -2, 2, [15000, 27000]],
    // (18: the 13 the host is slower, and 5 for the difference that grew before that was known)
    ['the host at 0.87 for 10 s', t => (t - 0.13 * k(t - 15000, 0, 10000)) * 0.24, 0, 8, 42, -18, 2], ['the host at 0.87 all the time', t => t * 0.2088, 0, 16, 12, -17, -8],
    // (beyond half a second he waits once, by answers up to a second old, and may stand a little too long: 40 steps, 0.17 s.
    // 13.6 s: as long as the version of 4c91364 was more than 0.1 s off)
    ...[3, 4, 5].map(q => ['the host loses 1 s within 3 s, race ' + q, t => (t - 1000 * k((t - GREEN - 1000) / 3000, 0, 1)) * 0.24, 0, 6, 26, -101, 5, null, q, 13.6, 40]),
  ];
  try {
    for (const [link, D, J] of [['ping 40', 20, 3], ['ping 300, jitter 40', 150, 40], ['ping 300, jitter 150', 150, 150]]) for (const [what, host, lead, off, from, lo, hi, dark, sd, longest, over = 8] of CASES) {
      let seed = sd || 7, far = 0, jump = 0, t = 0; const rnd = () => (seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296, way = () => D + Math.abs(rnd() + rnd() + rnd() - 1.5) * J;
      Object.defineProperty(performance, 'now', { value: () => t, configurable: true, writable: true }); F1.Game = { state: 'menu', netBeat() {}, launchStop() {}, quitToMenu() {}, launchNet() {} };
      const s = N.guest({ name: 'Guest', team: 0, driver: 0 }); s.me = 1; s.launch({ rn: 1, cars: [[0, 0], [1, 0]], who: { 0: 0, 1: 1 }, names: {}, grid: [0, 1], hold: 1, seed: 1, track: 'kestrel', set: s.set });
      const R = s.race, q = [], win = []; R.race = { green: false, player: {} }; R.t0 = 1; R.last = 0; R.steps = lead; let ask = 0, acc = 0, was = 0, from0 = 0, worst = 0, past = 0, slow = 9, fast = -9;
      while (t < 60000) {
        const T1 = t + 14 + rnd() * 5; while (q.length && q[0][0] <= T1) { const m = q.shift(); t = m[0]; s.pong(m[1], m[2]); } t = T1;
        R.race.green = t > GREEN; const a = acc + R.due(acc), n = Math.floor(a * 240 + 1e-9), at = R.steps + a * 240; R.steps += n; R.acc = acc = a - n / 240;
        if (t - ask > 240) { const late = dark && t >= dark[1] && t < dark[1] + 900 ? 900 : 0; ask = t; const u = t + way(); if (!dark || t < dark[0] || t >= dark[1]) q.push([u + way() + late, t, host(u)]); q.sort((x, y) => x[0] - y[0]); }
        const d = at - host(t); if (t > GREEN) { if (Math.abs(d) > 24) far += t - was; if (Math.abs(d) < 120) jump = Math.max(jump, at - from0 - (t - was) * 0.24); } was = t; from0 = at; if (t > from * 1000) worst = Math.max(worst, Math.abs(d)); if (t > GREEN + 1000) past = Math.max(past, -d);
        if (t > GREEN + 200) { win.push([t, at]); while (win[0][0] < t - 1000) win.shift(); if (t - win[0][0] > 900) { const p = ((at - win[0][1]) / (t - win[0][0]) / 0.24 - 1) * 100; slow = Math.min(slow, p); fast = Math.max(fast, p); } }
      }
      close(s);
      const ok = worst < off && slow > lo - 0.1 && fast < hi + 0.1 && past < over && jump < 6 && !(far > longest * 1000); if (!ok) bad++;
      say(ok, 'clock', `${link}, ${what}: ${worst.toFixed(1)} steps off at most from ${from} s on (limit ${off}), at most ${Math.max(0, past).toFixed(1)} behind while racing (${over}), pace ${slow.toFixed(1)} to ${fast.toFixed(1)} % (${lo} to ${hi}), ${(far / 1000).toFixed(1)} s more than 0.1 s off${longest ? ` (${longest})` : ''}, put on by ${jump.toFixed(1)} steps at once (6)`);
    }
  } finally { Object.defineProperty(performance, 'now', { value: real, configurable: true, writable: true }); F1.HUD = H0; F1.Game = G0; F1.SimWorker = L0; }
};
// The race's own thread stands still while the page's frames go on, the host's or a guest's: is the time made up, or lost for good? Both on one
// made up clock (js/net.js due, asked, pos and pong as they are; the thread is a delay: so many ms a step, and the standstills)
T.halt = () => {
  const N1 = page(); const n0 = F1.Net; F1.Net = null; const N2 = page(), H0 = F1.HUD, G0 = F1.Game, L0 = F1.SimWorker, real = performance.now.bind(performance), GREEN = 7600; F1.HUD = { message() {} }; F1.SimWorker = { Link: {} };
  const CASES = []; // [what, whose, [[s after the lights, ms]...], ms a step]
  for (const who of [0, 1]) { for (const at of [0.15, 20]) for (const ms of [300, 600, 900]) CASES.push([`${ms / 1000} s ${at < 1 ? 'at the lights' : 'in the race'}`, who, [[at, ms]], () => 2.3]); CASES.push(['0.29 and 0.6 s at the lights', who, [[0.15, 292], [0.45, 608]], () => 2.3], ['twice 0.6 s in the race', who, [[20, 600], [21, 600]], () => 2.3]); }
  // (a new player's empty cache, and a scan for viruses in mid race: slow for a while, then a halt. Not before what the slowness itself has
  // cost is behind them: a guest has 7 s to make up after the first. 1.5 s: at ping 300
  // the first still leaves 1.3 s of a little more than 0.1 s, with the halt or without)
  for (const who of [0, 1]) CASES.push([`7 ms a step for the first 10 s, 0.6 s at ${who ? 25 : 15} s`, who, [[who ? 25 : 15, 600]], s => (s < 10 ? 7 : 1.7), 1500], ['7 ms a step from 20 to 24 s, 0.6 s at 40 s', who, [[40, 600]], s => (s > 20 && s < 24 ? 7 : 1.7)]);
  CASES.push(['4.8 ms a step all the time', 0, [], () => 4.8], ['5.5 ms a step all the time', 0, [], () => 5.5]);
  // (slow for a moment, without a halt: some requests in a row while everything is run for the first time at the lights, or some seconds. Up to
  // 3 s nothing may be lost, 2 s for a host; after longer ones a guest still makes it up, and a host's race has slowed evenly for all: HostSpeed)
  // (SEEN: ms a step from 0.14 s after the lights, as measured in two browsers on 25 December)
  const TEN = [5, 8, 6, 7, 5, 8, 4.5, 7, 6, 5], SEEN = [5.2, 9.8, 4.5, 2.5, 2.3, 1.2, 2.3, 1];
  // (0.19 s a request: ten of them are under 2 s)
  for (const who of [0, 1]) for (const at of [0, 20]) {
    const w = at ? 'in the race' : 'at the lights'; for (const n of [4, 6, 10]) CASES.push([`${n} requests at 4.5 to 8 ms a step ${w}`, who, [], (s, k) => (k >= 0 && k < n ? TEN[k] : 1.5), 300, [at, n * 0.19]]);
    if (!at) CASES.push(['a start as measured', who, [], (s, k) => (k >= 0 ? SEEN[k] || 1.9 : 0.4), 300, [0.14, 0.5]]);
    for (const n of [2, 4, 10]) CASES.push([`7 ms a step for ${n} s ${w}`, who, [], s => (s >= at && s < at + n ? 7 : 1.5), 300, [at, n]]);
    // (the AI must not take the wheel again and again)
    if (!at) CASES.push(['7 and 1.5 ms a step in turn, 2 s each, for a minute', who, [], s => (s >= 0 && s < 60 && s % 4 < 2 ? 7 : 1.5), 300, [0, 60]]);
  }
  const verdict = (ok, text) => say(ok, 'halt', text);
  let t = 0; const at0 = v => Object.defineProperty(performance, 'now', { value: v, configurable: true, writable: true });
  try {
    for (const [link, D, J] of [['ping 40', 20, 3], ['ping 300, jitter 40', 150, 40]]) for (const [what, who, halts, cost, apart = 300, slowly] of CASES) {
      let seed = 7; const rnd = () => (seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296, way = () => D + Math.abs(rnd() + rnd() + rnd() - 1.5) * J; t = 0; at0(() => t); F1.Game = { state: 'menu', netBeat() {}, launchStop() {}, quitToMenu() {}, launchNet() {} };
      const M = [N1, N2].map((N, m) => {
        const s = N.guest({ name: 'P' + m, team: m, driver: 0 }); s.me = 1; s.launch({ rn: 1, cars: [[0, 0], [1, 0]], who: { 0: 0, 1: 1 }, names: {}, grid: [0, 1], hold: 1, seed: 1, track: 'kestrel', set: s.set });
        const R = s.race; R.host = !m; R.fit = true; R.race = { green: false, player: {}, net: { auto: false, wheel() {}, mail() {} } }; R.link = { usable: true, dead: false, ms: 0, net() {} }; R.t0 = 1; R.last = 0; return { s, R, acc: 0, next: 1 + m * 7, free: 0, out: 0, halts: m === who ? halts.map(h => [GREEN + h[0] * 1000, h[1]]) : [], cost: m === who ? cost : () => 2.3, ai: 0, waits: 0, before: 0, ms: 0, k: 0, had: false, takes: 0 };
      });
      const [H, G] = M, q = [], first = slowly ? GREEN + slowly[0] * 1000 : halts.length ? GREEN + halts[0][0] * 1000 : 1e9, last = slowly ? first + slowly[1] * 1000 : halts.length ? GREEN + halts[halts.length - 1].reduce((a, b) => a * 1000 + b) : GREEN; let ask = 0, base = null, off = 0, was = 0, level = 0, drop = 0, p0 = null, w1 = null, most = 0, g0 = null, gt = 0, jump = 0; const win = [], from = Math.max(GREEN, slowly || halts.length ? first - 1000 : GREEN + 8000); let slow = 1e9, fast = -1e9;
      while (t < (slowly && slowly[1] > 30 ? 90000 : 60000)) {
        const A = H.next <= G.next ? H : G; while (q.length && q[0][0] <= A.next) { const m = q.shift(); t = m[0]; if (m.length > 2) G.s.pong(m[1], m[2], m[3]); else q.push([t + way(), ...H.R.clockAnswer(m[1]).slice(1)]), q.sort((x, y) => x[0] - y[0]); }
        t = A.next; const dt = 14 + rnd() * 5; A.next = t + dt; const R = A.R; R.race.green = t > GREEN; const d = R.due(A.acc), a = A.acc + d, want = Math.min(R.most ? R.most() : 240, Math.floor(a * 240 + 1e-9)), n = t >= A.free ? want : 0;
        if (t >= A.free) { A.out = 0; R.link.ms = A.ms; } if (n) { let h = 0; while (A.halts.length && A.halts[0][0] <= t) h += A.halts.shift()[1]; A.ms = n * A.cost((t - GREEN) / 1000, t >= first ? A.k++ : -1) + h; A.free = t + A.ms; A.out = n; } A.acc = a - n / 240; R.asked(n);
        if (t > GREEN && R.catching) { A.ai += dt; if (!A.had) A.takes++; } A.had = t > GREEN && R.catching; if (R.waits) { if (t > from) A.waits += dt; else if (t > GREEN) A.before += dt; }
        if (A === G && t - ask > 240) { ask = t; q.push([t + way(), t]); q.sort((x, y) => x[0] - y[0]); }
        if (t < GREEN) { was = t; continue; } const ph = H.R.pos(), pg = G.R.pos(), pw = who ? pg : ph; if (base == null || t < first) base = pw - t * 0.24;
        if ((slowly || halts.length) && t > first + 60 && t * 0.24 + base - (pw - M[who].acc * 240 - M[who].out) > 36) level = t; if (t > from && Math.abs(pg - ph) > 24) off += t - was; if (t > from) most = Math.max(most, Math.abs(pg - ph)); if (A === G) { if (g0 != null && t > from) jump = Math.max(jump, Math.abs(pg - g0 - (t - gt) * 0.24)); g0 = pg; gt = t; if (t > from) { win.push([t, pg]); while (win[0][0] < t - 1000) win.shift(); if (t - win[0][0] > 900) { const p = ((pg - win[0][1]) / (t - win[0][0]) / 0.24 - 1) * 100; slow = Math.min(slow, p); fast = Math.max(fast, p); } } }
        if (p0 != null && t > from) drop = Math.max(drop, p0 - ph); p0 = ph; if (w1 == null && t > 30000) w1 = [t, ph, pg]; was = t;
      }
      if (slowly) {
        // (a host slow for 2 s or more makes the race slower for everybody, so time may be lost: what his thread missed at 7 ms a step, and 2 s
        // for the way back to full speed. In return no guest may stand at all)
        const missed = 1 - 1000 / 240 / 7, give = missed * Math.min(slowly[1], 30) + 2;
        const lost = (base + t * 0.24 - (who ? G : H).R.pos()) / 240, lv = Math.max(0, level - last) / 1000, long = slowly[1] >= (who ? 3 : 2), end = Math.abs(G.R.pos() - H.R.pos()) / 240, lim = long ? 12 : 2;
        const ok = (long && !who ? end < 0.05 && lost < give : Math.abs(lost) < 0.05 && lv < lim && off < (long ? 1e9 : apart)) && !G.waits && jump < 8 && M[who].takes < 4;
        for (const A of M) close(A.s);
        verdict(ok, `${link}, the ${who ? 'guest' : 'host'}'s thread, ${what}: ${lost.toFixed(2)} s lost for good (${long && !who ? give.toFixed(1) : '0.05'}), level ${lv.toFixed(2)} s after it${long && !who ? '' : ` (${lim})`}; the two more than 0.1 s apart for ${(off / 1000).toFixed(2)} s${long ? '' : ` (${(apart / 1000).toFixed(2)})`}, at most ${(most / 240).toFixed(2)} s, at the end ${end.toFixed(2)} s${long && !who ? ' (0.05)' : ''}; the guest's clock ${jump.toFixed(1)} steps at once (8), stood waiting ${(G.waits / 1000).toFixed(2)} s (0); the AI took the wheel ${M[who].takes} times (3) and had it ${(M[who].ai / 1000).toFixed(2)} s`); continue;
      }
      const lost = halts.length ? base + t * 0.24 - (who ? G : H).R.pos() : 0, sum = halts.reduce((s, h) => s + h[1], 0), lv = Math.max(0, level - last) / 1000, lim = 0.5 + sum / 1000 * 2, pace = i => ((M[i].R.pos() - w1[i + 1]) / (t - w1[0]) / 0.24 - 1) * 100;
      const ok = halts.length ? Math.abs(lost) < 6 && lv < lim && off < apart && !G.waits && jump < 8 : pace(0) > (4.1667 / cost(0) - 1) * 100 - 7 && pace(0) < (4.1667 / cost(0) - 1) * 100 + 1 && Math.abs(pace(0) - pace(1)) < 1.5 && !G.waits && jump < 8 && fast - slow < 8;
      for (const A of M) close(A.s);
      verdict(ok, `${link}, the ${who ? 'guest' : 'host'}'s thread, ${what}: ` + (halts.length ? `${(lost / 240).toFixed(2)} s lost for good (0.02), level ${lv.toFixed(2)} s after it (${lim.toFixed(2)})` : `pace ${pace(0).toFixed(1)} % (${((4.1667 / cost(0) - 1) * 100).toFixed(1)} by the steps alone, down to 7 less by waiting for the next frame), the guest's ${pace(1).toFixed(1)} %, second by second ${slow.toFixed(1)} to ${fast.toFixed(1)} (8 apart), at most ${drop.toFixed(0)} steps given up at once`) + `; the two more than 0.1 s apart for ${(off / 1000).toFixed(2)} s${halts.length ? ` (${(apart / 1000).toFixed(2)})` : ''}, at most ${(most / 240).toFixed(2)} s; the guest's clock ${jump.toFixed(1)} steps at once (8), stood waiting ${(G.waits / 1000).toFixed(2)} s (0)${G.before ? `, and ${(G.before / 1000).toFixed(2)} s before that` : ''}; the AI had the wheel ${(M[who].ai / 1000).toFixed(2)} s`);
    }
  } finally { at0(real); F1.HUD = H0; F1.Game = G0; F1.SimWorker = L0; F1.Net = n0; }
};
T.road = () => {
  const ids = process.env.IDS ? process.env.IDS.split(',') : [TRACK], out = []; let bad = 0, all = 0;
  for (const id of ids) {
    const cfg = m => ({ track: id, mode: 'sim', laps: 3, difficulty: 3, seed: 11, assists: {}, safetyCar: 'off', weather: 'dry', team: 0, driver: 0, net: { me: m, cars: roster(4), who: { 0: 0, 1: 1 }, names: { 0: 'a', 1: 'b' }, grid: [0, 1, 2, 3], hold: 1.1 } });
    const A = F1.Race.create(cfg(0)), B = F1.Race.create(cfg(1)), tr = A.track, N = tr.N, c = B.cars[1], b = A.net.body[1], dv = new DataView(new ArrayBuffer(64)); let wrong = 0, far = 0, n = 1000;
    const put = (i, d, lap) => { const h = tr.ds / 2; F1.Car.place(c, tr.x[i] + tr.nx[i] * d + tr.tx[i] * h, tr.y[i] + tr.ny[i] * d + tr.ty[i] * h, Math.atan2(tr.ty[i], tr.tx[i])); c.vx = tr.tx[i] * 60; c.vy = tr.ty[i] * 60; F1.Tracks.locate(tr, c.x, c.y, i, c.loc); c.dist = lap * tr.L + c.loc.s; B.net.put(dv, 0, c); };
    for (let i = 0; i < N; i += Math.max(1, Math.round(25 / tr.ds))) for (const T of [3, 5, 8, 12]) for (const d of [-4, 4]) {
      const j0 = i + Math.round(T * 60 / tr.ds), j = j0 % N, lap = 1 + Math.floor(j0 / N); n += 3000; A.net.n = n; b.has = false; b.t = 0; put(i, d, 1); A.net.take(1, b, dv, 0, n);
      const n1 = n + T * 240; A.net.n = n1; put(j, d, lap); A.net.take(1, b, dv, 0, n1); n = n1; all++;
      const e = Math.abs(b.pdist - c.dist); if (e > 10) { wrong++; far = Math.max(far, e); }
    }
    bad += wrong; out.push(`${id} ${wrong}${wrong ? ` (up to ${far.toFixed(0)} m out)` : ''}`);
  }
  say(!bad, 'road', `${all} states after a silence, on the wrong stretch of road: ${out.join(', ')}`);
};
// Nothing comes for 3 to 12 s, again and again: is every car of the other machine then on the right stretch of road, and has it
// the right distance? (a road that runs beside its own is the trap: GEN2=1 TRACK=gen2-airfield-647-0-12-c0e0h1l0r1s1w1)
T.place = () => {
  const w = new World({ players: 2, field: 6, laps: 3, net: { D: 40, J: 10, loss: 0.02 } }), truth = [[], []], bad = [], at = { i: 0, s: 0, d: 0, along: 0 }; let looked = 0; const run = {}; // (wrong for more than a quarter of a second counts)
  const quiet = [[12, 15], [24, 29], [38, 45], [54, 66], [76, 88]], still = t => quiet.some(q => t > q[0] && t < q[1] + 1.5); w.dark = t => quiet.some(q => t > q[0] && t < q[1]);
  w.after = (A, k) => { const h = truth[A.m][k % 4800] = []; for (const c of A.race.cars) if (!A.net.body[c.id]) h[c.id] = [c.dist, c.loc.s, c.loc.i]; h.k = k; };
  w.run(W => W.t > 100 || W.M.every(A => A.race.done), (W, A) => {
    if (still(W.t)) return; const L = A.race.track.L, h = truth[1 - A.m];
    for (const c of A.race.cars) { const b = A.net.body[c.id], q = b && b.has && b.t > 0 && h[b.t % 4800]; if (!q || q.k == null || h[b.t % 4800].k !== b.t || !q[c.id]) continue; // (where it is drawn may still be coming back to where it belongs: its place on the road must be the one of where it is drawn)
      { const T = A.race.track, i = c.loc.i; F1.Tracks.locate(T, c.x, c.y, -1, at); if (Math.hypot(T.x[i] - c.x, T.y[i] - c.y) < Math.hypot(T.x[at.i] - c.x, T.y[at.i] - c.y) + 1) at.s = c.loc.s; } const d = Math.abs(b.pdist - q[c.id][0]), l = Math.abs(((c.loc.s - at.s) % L + 1.5 * L) % L - L / 2); looked++; const k = A.m * 100 + c.id; run[k] = d > 30 || l > 30 ? (run[k] || 0) + 1 : 0; if (run[k] > 15) bad.push([W.t.toFixed(1), c.id, d.toFixed(0), l.toFixed(0)]); }
  });
  say(!bad.length && looked > 1000, 'place', `${quiet.length} times silent for 3 to 12 s on ${TRACK}: ${looked} places looked at, ${bad.length} wrong${bad.length ? `, the first at ${bad[0][0]} s, car ${bad[0][1]}, distance ${bad[0][2]} m out, on the road ${bad[0][3]} m from where it is drawn; cars ${[...new Set(bad.map(x => x[1]))].join(', ')}, until ${bad[bad.length - 1][0]} s` : ''}`);
};
// Somebody stands still in a race: SILENT=HOW,SECONDS[,MS] ... with still: the host's page, own: the guest's, line: nothing
// gets through either way, slow: the host's computer needs MS for each step all the time (4.17 is just enough). MS is also
// what a step costs the one who has stood still (0.4). From 15 s on the race ends for the guest, in words.
// The race runs on a made up clock, so the figures do not depend on how busy this computer is. Measured: how fast the race of
// the one who drove on ran, second by second, against time (1 = as it should), how long he waited, and how long it took the
// other one to make up for what he had missed.
T.silent = async () => {
  page(); document.querySelector = document.querySelector || (() => null); document.getElementById = document.getElementById || (() => ({}));
  const N1 = page(); F1.Net = null; const N2 = page(), G0 = F1.Game, L0 = F1.SimWorker, U0 = F1.HUD, I0 = F1.UI; F1.UI = { go() {} }; F1.SimWorker = { Link: {} };
  const real = { st: setTimeout, ct: clearTimeout, dn: Date.now, pn: performance.now.bind(performance) }, soon = () => new Promise(r => setImmediate(r));
  for (const job of (process.env.SILENT || 'still,1 still,3 still,5 still,7 still,12 still,12,3 still,20 still,60 own,1 own,5 own,12 first,1 line,5 line,12 line,20 slow,60,4.6').split(' ')) {
    const [how, secs, ms] = job.split(','), S = +secs * 1000, mine = how === 'own' || how === 'first' ? 1 : 0, bad = [], ck = (ok, what) => { if (!ok) bad.push(what); }, said = []; let asleep = false, cut = false, t0 = 0, quit = 0; const held = [], warn = console.warn; console.warn = (...a) => { if (/^net:/.test(a[0])) ck(false, 'an error on the way: ' + a[1]); warn(...a); }; // (js/net.js catches them)
    F1.HUD = { message: (a, k, b) => said.push([performance.now() - t0, a, b]) }; F1.Game = { state: 'menu', netBeat() {}, launchStop() {}, quitToMenu() { quit = quit || performance.now() - t0; }, showResults() { said.push([performance.now() - t0, 'THE RESULTS AS THEY STOOD']); }, netPrep: async () => true, launchNet() {} };
    const H = N1.host({ name: 'Host', team: 0, driver: 0 }), g = N2.guest({ name: 'Guest', team: 1, driver: 0 }), a = { up: true }, b = { up: true };
    // (a page that stands still reads nothing: what comes meanwhile waits for it)
    const send = (toHost, f) => { if (cut) return; setTimeout(() => (toHost === !mine && asleep ? held.push(f) : f()), 20); };
    for (const [k, s] of [H, g].entries()) { const beat = s.beat.bind(s); s.beat = own => { if (own || !V) beat(); }; s.k = k; }
    a.event = m => { if (!a.up) return; const s = JSON.stringify(m); send(false, () => b.onevent(s)); }; b.event = m => { if (!b.up) return; const s = JSON.stringify(m); send(true, () => a.onevent(s)); }; a.state = u => { const s = u.slice().buffer; send(false, () => b.onstate(s)); }; b.state = u => { const s = u.slice().buffer; send(true, () => a.onstate(s)); };
    a.close = () => { a.up = false; send(false, () => { if (b.up) { b.up = false; b.ondown(); } }); }; b.close = () => { b.up = false; send(true, () => { if (a.up) { a.up = false; a.ondown(); } }); };
    let V = null; g.join(b); H.enter(a); b.onup(); await rest(80); H.pick(TRACK); H.setup({ laps: 8, field: 6 }); const t1 = Date.now(); while (Date.now() - t1 < 120000 && (H.wait() !== 'ready' || g.trk !== 'ok')) await rest(30);
    g.mine({ ready: true }); await rest(400); ck(H.start(), 'no start'); await rest(120);
    const M = [H, g].map(s => { const R = s.race, c = { track: TRACK, mode: 'sim', laps: 8, difficulty: 3, assists: {} }; R.cfg(c); const race = F1.Race.create(c); race.thinkOff = true; race.net.auto = true; R.loaded(race, null).then(() => {}, () => {}); return { s, R, race, acc: 0, next: 0, was: 0, still: 0, cost: 0.4, pace: [] }; });
    F1.Game.net = M[1 - mine].R; F1.Game.state = 'race'; await rest(60);
    // from here on the made up clock
    V = { t: real.pn(), q: [] }; Object.defineProperty(performance, 'now', { value: () => V.t, configurable: true, writable: true }); Date.now = () => V.t; globalThis.setTimeout = (f, d) => { const e = { at: V.t + Math.max(1, d || 0), f }; V.q.push(e); return e; }; globalThis.clearTimeout = e => { const k = V.q.indexOf(e); if (k >= 0) V.q.splice(k, 1); else if (e && !e.f) real.ct(e); };
    const turn = async (span, until) => { const end = V.t + span; let c = 0; for (;;) {
      let e = null, q = null; for (const x of V.q) if (!e || x.at < e.at) e = x; for (const [k, x] of M.entries()) if (!(k === mine && asleep) && (!q || x.next < q.next)) q = x;
      const at = Math.min(e ? e.at : Infinity, q ? q.next : Infinity); if (at > end) { V.t = end; return; } V.t = Math.max(V.t, at); if (++c % 20 === 0) await soon();
      if (e && e.at <= at) { V.q.splice(V.q.indexOf(e), 1); e.f(); continue; }
      let n = 0; const from = V.t; if (!q.s.over) q.s.beat(true); if (q.R.t0) { q.acc += q.R.due(q.acc); while (q.acc >= DT && n < 240) { F1.Race.step(q.race, DT); q.acc -= DT; n++; } V.t += n * q.cost; q.race.events.length = 0; q.race.fx.length = 0; q.R.asked(n); if (n) q.was = V.t; q.still = Math.max(q.still, V.t - q.was); q.pace.push([V.t, q.R.steps, q.R.err || 0, q.acc]); }
      q.next = Math.max(from + 16.7, V.t); V.t = from; if (until && until()) return; } };
    if (ms) M[mine].cost = +ms; if (how === 'first') M[1].next = V.t + 1600;
    try {
      await turn(60000, () => M.every(q => q.R.steps > 3600)); ck(M.every(q => q.R.steps > 3600), 'the race does not run'); if (how !== 'slow') ck(!said.length, 'said before anything happened: ' + JSON.stringify(said));
      const over = how !== 'slow' && S > 15000; let ended = 0; t0 = V.t; said.length = 0; for (const q of M) { q.pace.length = 0; q.still = 0; q.was = V.t; } if (how === 'line') cut = true; else if (how !== 'slow') asleep = true;
      await turn(S, () => { if (g.over && !ended) ended = V.t - t0; return false; });
      asleep = cut = false; const back = V.t; for (const f of held.splice(0)) f(); M[mine].next = V.t; await turn(over ? 3500 : +ms > 1 ? 30000 : 12000);
      const O = M[1 - mine].pace, end = M[1].R.err || 0; let lo = 9, hi = 0; for (let i = 0, j = 0; i < O.length; i++) { while (O[i][0] - O[j][0] > 1000) j++; if (j) { const v = (O[i][1] - O[j - 1][1]) / 0.24 / (O[i][0] - O[j - 1][0]); lo = Math.min(lo, v); hi = Math.max(hi, v); } }
      const Z = M[mine].pace, sp = Z.length > 2 ? (Z[Z.length - 1][1] - Z[Z.length >> 1][1]) / 0.24 / (Z[Z.length - 1][0] - Z[Z.length >> 1][0]) : 0, lv = M[mine].pace.find(z => z[0] > back + 30 && z[3] < 0.1), level = lv ? ((lv[0] - back) / 1000).toFixed(2) + ' s' : 'NOT LEVEL', words = said.map(x => `${(x[0] / 1000).toFixed(1)} s ${x[1]}${x[2] ? ' / ' + x[2] : ''}`).join('; ');
      if (over) { ck(ended > 14900 && ended < 15300, `given up after ${ended / 1000} s`); ck(g.why === 'lost', 'why: ' + g.why); ck(said.some(x => /LOST/.test(x[1]) && /OVER/.test(x[2])), 'the end is not said'); ck(H.players.size === 1, `the host: ${H.players.size} players`); }
      else { ck(!g.over && !H.over && H.players.size === 2, `the race was given up: ${g.why}`); ck(!quit, 'sent to the menu'); if (S > 4500 && (how === 'still' || how === 'line')) { ck(said.some(x => /WEAK/.test(x[1]) && x[0] > 2900 && x[0] < 3300), 'nothing said of a weak connection'); ck(said.some(x => /AGAIN/.test(x[1])), 'not said that it is back'); } ck(Math.abs(end) < 24 || how === 'slow', `the clocks ${(end / 240).toFixed(2)} s apart at the end`); if (!ms) ck(lo > 0.975 && hi < 1.025, 'the one who drove on was slowed down or sped up'); if (how === 'slow') ck(lo > 4.1667 / ms - 0.05 && M[1].still < 100, 'the guest does not follow the slow host evenly'); }
      console.warn = warn; say(!bad.length, 'silent', `${{ still: "the host's page stands still", own: "the guest's page stands still", first: "the guest's first picture comes 1.6 s late, then its page stands still", line: 'nothing gets through', slow: `the host's computer needs ${ms} ms a step` }[how]} for ${secs} s${ms && how !== 'slow' ? `, ${ms} ms a step` : ''}: ${bad.length ? bad.join('; ') + '; ' : ''}${ended ? `the guest gives up after ${(ended / 1000).toFixed(1)} s` : `level again after ${level}; the one who drove on ran at ${lo.toFixed(3)} to ${hi.toFixed(3)}, stood still for ${(M[1 - mine].still / 1000).toFixed(2)} s at most, clocks ${(Math.abs(end) / 240).toFixed(2)} s apart at the end${how === 'slow' ? `, the host's race at ${sp.toFixed(3)}` : ''}`}; refused ${M.map(q => q.race.net.bad).join(' and ')}; said: ${words}`);
    } finally { delete performance.now; Date.now = real.dn; globalThis.setTimeout = real.st; globalThis.clearTimeout = real.ct; V = null; }
    F1.Game.net = null; F1.Game.state = 'menu'; H.leave(); await rest(60); if (!g.over) g.leave(); await rest(60);
  }
  F1.Game = G0; F1.SimWorker = L0; F1.HUD = U0; F1.UI = I0; F1.Net = N1;
};
// Rooms by a code, against the room server itself: ROOMS=ws://127.0.0.1:8970 node tools/nettest.js room
// (tools/mp-server/README.md says how to run it here). The connections between the browsers are made up, all else is real.
T.room = async () => {
  if (!process.env.ROOMS) { say(true, 'room', 'not run: ROOMS=ws://127.0.0.1:8970 with the room server running'); return; }
  page(); document.querySelector = document.querySelector || (() => null);
  const N = page(), G = globalThis, keep = { rtc: G.RTCPeerConnection, ws: G.WebSocket, gm: F1.Game }, bad = [], slowIn = [], ck = (ok, what) => { if (!ok) bad.push(what); }, sockets = [], peers = new Map(), url = process.env.ROOMS;
  const two = [N]; for (let i = 0; i < 9; i++) { F1.Net = null; two.push(page()); } F1.Net = N; F1.Game = { state: 'menu', netBeat() {}, launchStop() {}, quitToMenu() {} };
  G.WebSocket = class extends keep.ws { constructor(u) { super(u, { headers: { Origin: 'http://localhost:8961' } }); sockets.push(this); } };
  G.RTCPeerConnection = class {
    constructor() { this.ch = {}; this.iceGatheringState = slow ? 'gathering' : 'complete'; this.on = {}; this.told = []; this.connectionState = 'new'; this.uf = Math.random().toString(36).slice(2, 10).padEnd(8, 'x'); peers.set(this.uf, this); }
    createDataChannel(l) { const pc = this, c = { readyState: 'connecting', bufferedAmount: 0, send(d) { const o = pc.other && pc.other.ch[l]; setTimeout(() => { if (o && o.readyState === 'open' && o.onmessage) o.onmessage({ data: typeof d === 'string' ? d : d.slice().buffer }); }, 2); } }; return this.ch[l] = c; }
    sdp() { return `a=ice-ufrag:${this.uf}\r\na=ice-pwd:${'p'.repeat(24)}\r\na=fingerprint:sha-256 ${Array(32).fill('AB').join(':')}\r\na=candidate:1 1 udp 1 192.168.0.9 5000 typ host\r\n${slow && this.iceGatheringState === 'complete' ? 'a=candidate:2 1 udp 1 203.0.113.7 6000 typ srflx\r\n' : ''}`; }
    // (slow: the address from outside is there only after two seconds, and without it nobody gets through)
    async createOffer() { return {}; } async createAnswer() { return {}; } async setLocalDescription() { this.localDescription = { sdp: this.sdp() }; if (slow) setTimeout(() => { this.iceGatheringState = 'complete'; this.localDescription = { sdp: this.sdp() }; for (const f of this.on.icegatheringstatechange || []) f(); }, 2000); } async addIceCandidate(c) { this.told.push(c.candidate); if (slow && /203\.0/.test(c.candidate)) this.open(); } addEventListener(k, f) { (this.on[k] = this.on[k] || []).push(f); }
    open() { if (this.opened || !this.other || !this.other.other) return; this.opened = this.other.opened = true; setTimeout(() => { for (const p of [this, this.other]) for (const k in p.ch) { p.ch[k].readyState = 'open'; p.ch[k].onopen(); } }, 5); }
    async setRemoteDescription(d) { const o = peers.get(/ice-ufrag:(\S+)/.exec(d.sdp)[1]); if (!o) throw new Error('nobody'); this.other = o; if (d.type === 'answer') { o.other = this; if (!slow) this.open(); } }
    close() { if (this.connectionState === 'closed') return; this.connectionState = 'closed'; for (const p of [this, this.other]) if (p) for (const k in p.ch) if (p.ch[k].readyState !== 'closed') { p.ch[k].readyState = 'closed'; if (p.ch[k].onclose) setTimeout(p.ch[k].onclose, 2); } }
  };
  let slow = false;
  const until = async (f, ms) => { const t = Date.now(); while (!f() && Date.now() - t < (ms || 4000)) await rest(10); return !!f(); }, who = (i, n) => two[i].guest({ name: n || 'Guest ' + i, team: 0, driver: 0 }), join = (i, code) => { const g = who(i); g.enterRoom(code, N.cloudWire); return g; };
  N.CFG.cloud = url; const H = N.host({ name: 'Host', team: 0, driver: 0 }); H.openRoom(N.cloudWire); ck(await until(() => H.cloud.state === 'open'), 'the host has no room: ' + H.cloud.state); const code = H.cloud.code; ck(/^[A-HJ-NP-Z2-9]{6}$/.test(code), 'an odd code: ' + code);
  ck(N.roomOf(' ' + code.slice(0, 3).toLowerCase() + ' ' + code.slice(3)) === code && N.roomOf('Race me! ' + N.roomLink(code) + ' now') === code && N.roomOf('hello you') === '' && N.roomOf('') === '', 'a typed code or a link is read wrongly');
  // a wrong code; then two at once
  const w = join(1, code === 'AAAAAA' ? 'BBBBBB' : 'AAAAAA'); ck(await until(() => w.over) && w.why === 'noroom', 'a wrong code: ' + w.why);
  let g = join(1, code), g2 = join(2, code); ck(await until(() => g.state === 'lobby' && g2.state === 'lobby' && H.players.size === 3), `two at once: ${g.state} ${g2.state} ${H.players.size}`); await rest(50); ck(!g.wire && !g2.wire, 'a guest who is in still hangs on the server');
  // the host's line to the server breaks: it comes back by itself, with the same code; nobody in the lobby notices
  sockets[0].close(); ck(await until(() => H.cloud.state === 'down'), 'the break is not noticed'); ck(await until(() => H.cloud.state === 'open', 6000) && H.cloud.code === code && H.players.size === 3 && !g.over, `after a break: ${H.cloud.state}, ${H.players.size} players`);
  // slow answers from outside: offer and answer go out after a second, the late address follows, once, and that is enough
  { slow = true; const t = Date.now(), s1 = join(9, code), ok = await until(() => s1.state === 'lobby', 8000); ck(ok, `an address that comes late: ${s1.state} ${s1.why}`); ck(!ok || Date.now() - t < 3800, `an address that comes late: in after ${Date.now() - t} ms`); slow = false; s1.leave(); ck(await until(() => H.players.size === 3), 'the late guest does not go'); }
  // shut while racing
  H.state = 'racing'; H.doors(); await rest(80); let r = join(3, code); ck(await until(() => r.over) && r.why === 'racing', 'during a race: ' + r.why); H.state = 'lobby'; H.doors(); await rest(80); r = join(3, code); ck(await until(() => r.state === 'lobby'), 'after the race: ' + r.state + ' ' + r.why);
  // full; then somebody is shown out: the old code is worth nothing any more
  const more = [4, 5, 6, 7].map(i => join(i, code)); ck(await until(() => H.players.size === N.CFG.MAX, 6000), 'not full: ' + H.players.size); const f = join(8, code); ck(await until(() => f.over) && f.why === 'full', 'a full room: ' + f.why);
  H.kick(H.players.get(more[3].me).id); ck(await until(() => more[3].over) && more[3].why === 'kick', 'shown out: ' + more[3].why); ck(await until(() => H.cloud.state === 'open' && H.cloud.code !== code), 'the same code after showing somebody out'); const o = join(7, code); ck(await until(() => o.over) && o.why === 'noroom', 'the old code: ' + o.why);
  // rubbish from the server is not listened to
  const n0 = H.players.size + H.invites.size; for (const m of ['{"t":"join","from":{}}', '{"t":"join","from":"UPPER"}', '[1]', 'null', '{"t":"answer","from":"abcd","code":5}', '{"t":"offer","to":"abcd","code":"slip-<b>"}', '{', '{"t":"join","__proto__":{"from":"abcd"}}', 'x'.repeat(9000)]) sockets.filter(q => q.readyState === 1).forEach(q => q.onmessage({ data: m })); await rest(80); ck(H.players.size + H.invites.size === n0, 'rubbish from the server was taken');
  // a flood at the door costs a few connections, not hundreds
  for (let i = 0; i < 300; i++) H.asked({ t: 'join', from: 'flood' + i }, H.wire); await rest(100); ck(H.invites.size <= 10, `a flood opened ${H.invites.size} connections`);
  // a server that is slow to answer a guest: five seconds; and one that does not answer at all until it is asked again
  { const net = require('net'), at = new URL(url), waits = [5000]; const slowly = net.createServer(q => { const ms = waits.length ? waits.shift() : 0, got = []; const keepIt = d => got.push(d); q.on('error', () => {}); q.on('data', keepIt); if (ms < 0) return; setTimeout(() => { const o = net.connect(+at.port, at.hostname, () => { q.off('data', keepIt); for (const d of got) o.write(d); q.pipe(o); o.pipe(q); }); o.on('error', () => q.destroy()); q.on('close', () => o.destroy()); }, ms); });
    await new Promise(k => slowly.listen(0, '127.0.0.1', k)); const c0 = H.cloud.code; H.kick(H.players.get(more[2].me).id); ck(await until(() => H.cloud.state === 'open' && H.cloud.code !== c0), 'no new room');
    N.CFG.cloud = 'ws://127.0.0.1:' + slowly.address().port; for (const p of two) p.CFG.cloud = N.CFG.cloud;
    for (const [what, w, ms] of [['after 5 s', 5000, 9000], ['only the second time', -1, 14000]]) { waits.length = 0; waits.push(w); const t = Date.now(), q = join(8, H.cloud.code), ok = await until(() => q.state === 'lobby' || q.over, ms) && q.state === 'lobby'; ck(ok, `a server that answers ${what}: ${q.state} ${q.why}`); slowIn.push(((Date.now() - t) / 1000).toFixed(1)); q.leave(); await until(() => ![...H.players.values()].some(p => p.name === 'Guest 8')); await rest(200); }
    N.CFG.cloud = url; for (const p of two) p.CFG.cloud = url; slowly.close(); }
  // the host leaves: the room is gone. No server, and one that never answers: the host's side says so within three seconds or
  // so, the guest's after it has asked twice
  const last = H.cloud.code; H.leave(); await rest(150); const e = join(8, last); ck(await until(() => e.over) && e.why === 'noroom', 'the host has left: ' + e.why);
  const mute = require('net').createServer(() => {}); await new Promise(k => mute.listen(0, '127.0.0.1', k)); const took = [];
  for (const [what, to] of [['no server', 'ws://127.0.0.1:9'], ['a mute server', 'ws://127.0.0.1:' + mute.address().port]]) { N.CFG.cloud = to; const t = Date.now(), h2 = N.host({ name: 'Host', team: 0, driver: 0 }), g3 = join(1, code); h2.openRoom(N.cloudWire); ck(await until(() => h2.cloud.state === 'off', 5000) && await until(() => g3.over, 19000) && g3.why === 'noserver', `${what}: ${h2.cloud.state} ${g3.why}`); took.push(((Date.now() - t) / 1000).toFixed(1)); ck((await h2.invite()).code.startsWith('slip-'), what + ': no link either'); h2.leave(); }
  mute.close(); for (const q of sockets) q.close(); N.CFG.cloud = ''; G.RTCPeerConnection = keep.rtc; G.WebSocket = keep.ws; F1.Game = keep.gm;
  say(!bad.length, 'room', bad.length ? bad.join('; ') : `a code, a wrong one, two at once, a break, a race, a full room, somebody shown out, rubbish, a flood, the host gone; in after ${slowIn[0]} s when the server took 5 s, after ${slowIn[1]} s when it answered only the second time; no server noticed after ${took[0]} s, a mute one after ${took[1]} s`);
};
// js/game.js launch with a made up page: a multiplayer race given up at any moment of its loading, another race started at once
T.quit = async () => {
  const src = require('fs').readFileSync(process.env.GAMEJS || path.join(__dirname, '../js/game.js'), 'utf8').replace(/\r/g, ''), cut = (a, b) => { const i = src.indexOf(a), j = src.indexOf(b, i); return src.slice(i, j + b.length); }, bad = []; let runs = 0;
  const code = [
    cut('  function raceFor(o, cfg) {', '\n  }\n'),
    cut('  const FADE_S = ', '  let holdT = 0;\n'),
    cut('  function enterRace(race, o) {', '\n  }\n'),
    cut('  function launch(o) {', '\n  }\n'),
    cut('  Game.launchStop = ', '};\n'),
    'return launch;',
  ].join('\n');
  for (const teach of [false, true]) for (let at = 0; at <= 880; at += 55) {
    const any = new Proxy(function () {}, { get: (t, k) => (k === 'then' || k === Symbol.toPrimitive ? undefined : any), apply: () => any, set: () => true }), later = (f, ms) => setTimeout(f, Math.min(ms || 0, 380) / 20), slow = { v: 60 }, wait = v => new Promise(r => setTimeout(() => r(v), slow.v)), learn = { fail: null }; let late = 0; const holds = [], closed = []; let net = null;
    const env = { document: new Proxy({}, { get: (t, k) => (k === 'hidden' ? false : any) }), launching: false, simLink: null, prepP: null, netB: null, netLearn: false, netBusy: () => (env.netB ? Promise.all([env.netB]) : null), load: {}, went: false, heavyStep: 0, oldData: () => null, R3ok: false, inp: {}, cam: {}, H: 1080, Game: { flow: {}, settings: {}, raceDefaults: {}, bestLap: () => null, state: 'menu' }, F1: { Offline: { hold: v => holds.push(v) }, Startup: { standAside() {}, busy: () => null, progress: () => null }, Data: { TEAMS: [{ drivers: [{}] }] }, LearnJob: { restore() {}, onChange: () => () => {}, status: id => ({ id, p: 0, state: id === 'A' ? 'new' : 'done' }), start: () => { if (net.over) late++; return new Promise((ok, no) => { learn.fail = no; setTimeout(() => no(new Error('failed')), 90); }); }, cancel: () => { if (learn.fail) learn.fail(new Error('cancelled')); } }, SimWorker: { Link: {}, link: race => ({ race, close() { closed.push(race); } }) } }, Tracks: { byId: id => ({ id, gen: teach && id === 'A' }), DEFS: [], calendar: () => [] }, U: { later, measure() {}, wait }, setTimeout: later, venueFor: () => wait(), buildWorldAsync: tr => (env.Game.world && env.Game.world.tr === tr ? Promise.resolve() : new Promise(r => setTimeout(r, tr === 'A' ? 400 : 4)).then(() => { env.Game.world = { tr }; })), Race: { getTrack: id => id }, afterPaint: later, cfgFromFlow: o => ({ track: o.track }), newRace: cfg => (env.Game.world = env.Game.world && env.Game.world.tr === cfg.track ? env.Game.world : { tr: cfg.track }) && env.simLink && env.simLink.close() || (env.simLink = null) || ({ cfg, mode: 'race', player: { assist: {}, h: 0 }, cars: [{ id: 0 }] }), simWanted: () => true, settle: () => wait(), firstFrames: () => wait(), Promise, Math, Object, performance, console, isNaN, undefined };
    const box = new Proxy(env, { has: (t, k) => typeof k === 'string', get: (t, k) => (k === Symbol.unscopables ? undefined : k in t ? t[k] : any), set: (t, k, v) => { t[k] = v; return true; } });
    const launch = new Function('env', 'with (env) {' + code + '}')(box); net = { over: false, host: true, cfg() {}, loaded: () => new Promise(() => {}) };
    launch({ track: 'A', mode: 'sim', net }); await rest(at); runs++; slow.v = 4;
    net.over = true; env.Game.launchStop(); const inMenu = holds[holds.length - 1]; env.Game.pendingRace = null; env.Game.state = 'menu'; launch({ track: 'B', mode: 'sim' }); await rest(900);
    for (let z = 0; z < 20 && !(env.Game.race && env.Game.race.cfg.track === 'B' && env.simLink && env.simLink.race === env.Game.race); z++) await rest(300); // (a busy computer)
    const G1 = env.Game, w = []; if (!G1.race || G1.race.cfg.track !== 'B' || G1.net) w.push('the race on screen is ' + (G1.race ? G1.race.cfg.track : 'none')); if (!env.simLink || env.simLink.race !== G1.race) w.push('its thread is not its own'); if (!G1.lastLaunch || G1.lastLaunch.net) w.push('Restart goes to the old one'); if (env.launching) w.push('still loading'); if (!G1.world || G1.world.tr !== 'B') w.push('on the wrong circuit, ' + (G1.world && G1.world.tr)); if (late) w.push(`learning started ${late} times after it was given up`); if (inMenu !== false) w.push('the download stays on hold in the menu'); if (holds[holds.length - 1] !== true) w.push('the download goes on beside the race');
    if (closed.some(r => r.cfg.track === 'B')) w.push('its thread was closed'); if (w.length) bad.push(`${at} ms: ${w.join(', ')}`);
  }
  say(!bad.length && runs > 6, 'quit', bad.length ? `${bad.length} of ${runs}: ${bad.slice(0, process.env.V ? 99 : 3).join('; ')}` : `a multiplayer race given up at ${runs} moments of its loading, another race at once: the new one runs with its own thread every time`);
};
// js/simworker.js with made up workers: single player gets its race thread, and one made after Multiplayer's files came has them
T.thread = () => {
  const G = globalThis, keep = { Blob: G.Blob, Worker: G.Worker, cou: URL.createObjectURL, mods: G.F1simMods, sw: F1.SimWorker, codec: F1.SimCodec }, made = [], urls = [];
  try {
    G.Blob = function (parts) { this.text = parts.join(''); }; URL.createObjectURL = b => { made.push(b.text); return 'blob:' + made.length; }; G.Worker = class { constructor(u) { if (!u) throw new Error('no address'); urls.push(u); } postMessage() {} terminate() {} };
    require('vm').runInThisContext(require('fs').readFileSync(path.join(__dirname, '../js/simworker.js'), 'utf8'), { filename: 'simworker.js' });
    G.F1simMods = keep.mods.slice(0, -1); const race = F1.Race.create({ track: TRACK, mode: 'sim', laps: 1, difficulty: 3, seed: 5, assists: {} }), W = F1.SimWorker, ls = [W.link(race), W.link(race)]; G.F1simMods = keep.mods; ls.push(W.link(race));
    say(ls.every(Boolean) && urls.join() === 'blob:1,blob:1,blob:2' && made[1].length > made[0].length, 'thread', `three races: ${ls.filter(Boolean).length} with a thread of their own, from ${urls.join(', ')} (the third after Multiplayer's files had come)`);
  } finally { G.Blob = keep.Blob; G.Worker = keep.Worker; URL.createObjectURL = keep.cou; G.F1simMods = keep.mods; F1.SimWorker = keep.sw; F1.SimCodec = keep.codec; }
};
// both players and an AI car come into the pits on the first lap, the players' two cars of one team into one box
T.pits = () => {
  const w = new World({ players: 2, field: 6, laps: 3, net: { D: 60, J: 20, loss: 0.02 } }), jump = [0, 0], prev = [null, null], bad = []; let asked = 0;
  w.before = (A, k) => { const r = A.race; if (!r.green) return; for (const id of A.m ? [1] : [0, 4]) { const c = r.cars[id]; if (c.lap === 1 && c.pitStops === 0 && !c.inPit && !c.brain.pit && c.dist > 300) { c.brain.pit = { phase: 'approach', service: 2.4, served: false }; c.pitPlan = { compound: 'M' }; asked++; } } };
  w.run(W => W.M.every(A => A.race.done), (W, A) => {
    const q = A.race.cars[1 - A.m], p = prev[A.m]; if (p) { const dt = (A.step - p[4]) / 240, e = Math.hypot(q.x - p[0] - p[2] * dt, q.y - p[1] - p[3] * dt); if (A.race.green && e > jump[A.m]) jump[A.m] = e; } prev[A.m] = [q.x, q.y, q.vx, q.vy, A.step];
  });
  const S = w.M.map(A => A.race.cars.map(c => c.pitStops).join(' ')), tb = w.M.map(A => table(A.race));
  say(!w.timeout && !refused(w) && w.M[0].race.cars[1].lapTimes.length === 3 && S[0] === S[1] && tb[0] === tb[1] && [0, 1, 4].every(i => w.M[0].race.cars[i].pitStops >= 1), 'pits', `stops per car: host ${S[0]}, guest ${S[1]}, the guest's laps ${w.M[0].race.cars[1].lapTimes.map(l => l.t.toFixed(0)).join(' ')} s all taken, ${refused(w)} messages refused; the other's car never more than ${jump.map(j => (j * 100).toFixed(0)).join(' and ')} cm from where its speed led in a frame; results ${tb[0] === tb[1] ? 'the same' : 'DIFFER'}${w.timeout ? ' TIMED OUT' : ''}`);
  if (tb[0] !== tb[1] || process.env.V) tb.forEach(x => console.log('      ' + x));
};
// the host's AI drivers see every player's car near them, everywhere on the lap (js/ai.js sense)
T.seen = () => {
  const w = new World({ players: 3, at: [5, 1, 3], field: 6, laps: 2, net: { D: 40, J: 10, loss: 0.01 } }), H = w.M[0]; let looks = 0, blind = 0, at = []; const L = H.race.track.L;
  w.after = (A, k) => {
    if (A.m || !A.race.green || A.race.time - A.race.startTime < 0.5 || k % 12) return;
    for (const c of A.race.cars) { if (H.net.who[c.id] !== 0 || c.finished || c.inPit) continue; for (const id of [1, 3]) { const g = A.race.cars[id]; let d = g.loc.s - c.loc.s; if (d > L / 2) d -= L; else if (d < -L / 2) d += L; if (g.retired || g.ghostT > 0 || g.inPit || Math.abs(d) > 24) continue; looks++; if (!(c.brain.near || []).includes(g)) { blind++; at.push(Math.round(c.loc.s)); } } }
  };
  w.run(W => W.M.every(A => A.race.done));
  say(looks > 500 && !blind, 'seen', `${looks} times an AI driver had a player's car within 24 m: ${blind ? `NOT SEEN ${blind} times, between ${Math.min(...at)} and ${Math.max(...at)} m of the lap` : 'seen every time'}`);
};
// The host's page stands still at an awkward moment and makes up for it, 240 steps a frame as in the game: what the guest sees of
// the host's car and of the AI cars (their places are held against where they truly were, once that is known), whether a car is
// shown inside the guest's own, and whether the results agree. STOOD=pit,3 : one of them
T.stood = () => {
  const when = {
    'racing': H => H.time - H.startTime > 40, 'the last lap': H => H.cars[0].lap >= H.laps && H.cars[0].loc.s > H.track.L * 0.3,
    'a pit stop': H => H.cars[0].brain.pit && H.cars[0].brain.pit.phase === 'service' || H.cars[0].inPit && H.cars[0].speed < 1, 'the safety car': H => H.sc && H.sc.state === 'deployed' && H.sc.vis };
  const only = (process.env.STOOD || '').split(','), C6 = [0, 1, 2, 3, 4, 5].map(() => new Float64Array(F1.Race.NC));
  // (how far two cars are inside each other, m)
  const depth = (a, b) => { const [ax, ay, ar, bx, by, br] = C6; F1.Race.circles(a, ax, ay, ar); F1.Race.circles(b, bx, by, br); let g = 9; for (let i = 0; i < ar.length; i++) if (ar[i]) for (let j = 0; j < br.length; j++) if (br[j]) g = Math.min(g, Math.hypot(ax[i] - bx[j], ay[i] - by[j]) - ar[i] - br[j]); return -g; };
  for (const what in when) for (const secs of [1, 3, 7]) {
    if (only[0] && !what.includes(only[0]) || only[1] && +only[1] !== secs) continue;
    const sc = what === 'the safety car', w = new World({ players: 3, field: 8, laps: sc ? 5 : 3, sc: sc ? 'on' : 'off', most: 240, netSeed: +(process.env.SEED || 3), net: { D: 40, J: 15, loss: 0.02 } }), H = w.M[0].race, truth = [], seen = [], tp = []; let from = 0, to = 0, inside = 0, ghost = 0, given = 0, called = false;
    w.before = (A, k) => { const r = A.race; if (what === 'a pit stop' && r.green && !A.m) { const c = r.cars[0]; if (c.lap === 1 && !c.pitStops && !c.inPit && !c.brain.pit && c.dist > 300) { c.brain.pit = { phase: 'approach', service: 2.4, served: false }; c.pitPlan = { compound: 'M' }; } } };
    const sig = () => { if (sc && !called && H.green && H.cars.some(c => c.lap >= 2 && c.dist > 900)) { called = true; Object.assign(H.sc, { fired: true, state: 'pending', t: H.time + 2.5, car: H.cars[5] }); } };
    w.slow = (A, t) => { sig(); if (A.m || from || !H.green || !when[what](H)) return 1; from = A.step; to = from + secs * 240; return secs * 60; };
    w.after = (A, k) => {
      if (!A.m && (!from || k < to + 6000)) truth[k] = A.race.cars.map(c => [c.x, c.y, c.speed, c.netTp || 0]);
      if (A.m !== 1 || !from || k > to + 4800) return; const r = A.race, me = r.cars[1];
      seen[k] = r.cars.map(c => A.net.body[c.id] ? [c.x, c.y] : null);
      // (a push for a bump with a car that is drawn more than a metre from its true place: nobody saw that bump)
      for (const q of A.net.books.values()) { const b = q.push.length && A.net.body[q.rem.id]; if (b && Math.hypot(b.ex, b.ey) > 1) given++; }
      if (!me.inPit && !me.retired && k % 4 === 0) for (const c of r.cars) { const b = A.net.body[c.id]; if (!b || c.retired || c.inPit || (c.x - me.x) ** 2 + (c.y - me.y) ** 2 > 81 || depth(c, me) < 0.15) continue; if (b.dimT > 0 || c.ghostT > 0 || b.age > NS.P.stale || !b.apart) ghost++; else inside++; }
    };
    w.run(W => W.M.every(A => A.race.done));
    const tb = w.M.map(A => table(A.race)), eq = tb.every(t => t === tb[0]), out = [[0, 0, 0, 0], [0, 0, 0, 0]];
    for (let id = 0; id < 8; id++) {
      if (!seen[from + 1] || !seen[from + 1][id]) continue; const O = out[id ? 1 : 0]; let last = null, big = 0, step = 0, n = 0, calm = 0, back = 0;
      for (let k = from + 1; k < to + 4800; k += 4) {
        const a = seen[k], b = truth[k]; if (!a || !b || !a[id]) { last = null; continue; } const ex = a[id][0] - b[id][0], ey = a[id][1] - b[id][1], e = Math.hypot(ex, ey);
        if (k < to + 24) big = Math.max(big, e); else if (!calm) { n++; if (e < 0.2) calm = 1; }
        if (last && k > to - 24) { const d = Math.hypot(ex - last[0], ey - last[1]); if (d > step) step = d; } last = [ex, ey];
      }
      O[0] = Math.max(O[0], big); O[1] = Math.max(O[1], step); O[2] = Math.max(O[2], n); O[3] += calm ? 0 : 1;
    }
    const no = refused(w), txt = O => `${O[0].toFixed(1)} m out at most, put right by ${(O[1] * 100).toFixed(0)} cm a frame at most over ${O[2]} frames${O[3] ? `, ${O[3]} NOT WITHIN 20 s` : ''}`;
    say(from && !w.timeout && eq && !no && !inside && !given, 'stood', `the host stands still for ${secs} s, ${what}: ${from ? '' : 'IT NEVER CAME TO THAT; '}${w.timeout ? 'TIMED OUT; ' : ''}his car ${txt(out[0])}; AI cars ${txt(out[1])}; frames with a car inside the guest's own: ${inside} solid, ${ghost} as a ghost, ${given} steps pushed by one; results ${eq ? 'the same on all 3' : 'DIFFER'}, ${no} refused`);
    if (!eq) tb.forEach(x => console.log('      ' + x));
  }
};
// The wheel goes back to a player at many places of a lap at full speed. He needs half a second to see what is going on (until then
// he holds the wheel straight and the throttle where it was), then he drives like the AI. Counted: how often he ends up off the road or in a wall,
// with the AI still helping for a moment (js/netsim.js blend) and without.
T.wheel = () => {
  const res = [];
  for (const help of [0, 1]) {
    let off = 0, hit = 0, n = 0, far = 0;
    const w = new World({ players: 1, field: 1, laps: 4, sc: 'off' }), A = w.M[0], r = A.race, c = r.cars[0], net = A.net, back = NS.P.back; let t0 = 0, bad = 0, wall = 0; NS.P.back = help ? back : 0; if (r.player !== c) throw new Error('not his car');
    w.before = () => {
      if (!r.green || c.lap < 1 || c.dist < 600) return;
      if (!t0) { t0 = r.time; bad = wall = 0; r.stats = null; c.contactT = 0; net.wheel(false); }
      const t = r.time - t0;
      if (t < 6 && !net.auto) {
        const u = c.ctl; if (t < 0.5) { u.wheelSteer = 0; u.throttle = t < DT * 2 ? 1 : u.throttle; u.brake = 0; if (t < 0.5) { u.throttle = 0.6; } }
        else { c.brain.helpOnly = true; F1.AI.drive(r, c, DT); c.brain.helpOnly = false; u.wheelSteer = u.steerDirect; }
      } else if (!net.auto) { c.ctl.wheelSteer = null; net.wheel(true); n++; if (bad) off++; if (wall) hit++; }
      if (t > 9.3) t0 = 0;
    };
    w.after = () => { if (net.auto || !t0) return; const o = Math.abs(c.loc.d) - r.track.hwA[c.loc.i]; far = Math.max(far, o); if (o > 1.5) bad = 1; if (r.time - (c.wallT || -9) < DT * 1.5 || c.contactT > 0) wall = 1; };
    w.run(() => r.done || c.retired); NS.P.back = back; res.push([n, off, hit, far]);
  }
  const f = q => `${q[1]} of ${q[0]} times off the road, ${q[2]} touched a wall, at most ${q[3].toFixed(1)} m beyond the edge`;
  say(res[1][0] > 20 && res[1][1] <= res[0][1] && res[1][2] <= res[0][2], 'wheel', `the wheel given back at speed: with the AI's help ${f(res[1])}; without ${f(res[0])}`);
};
// two players over the line within hundredths of a second: the same winner on both machines, and the right one
T.photo = () => {
  const res = [];
  for (const lead of [-0.01, -0.004, 0.004, 0.01]) {
    const w = new World({ players: 2, field: 2, at: [0, 1], grid: [0, 1], laps: 1, auto: false, net: { D: 60, J: 20, loss: 0.02 } }), G = robots(w.M[0].race, m => (m ? -2 : 2)), cross = [0, 0], L = w.M[0].race.track.L;
    // (brought level on the last straight: each car on its owner's machine is moved to its place 60 m before the line)
    w.before = (A, k) => { const c = A.race.cars[A.m]; G.drive(A.m, c, k); if (!A.set && c.dist > L - 60 && k % 1 === 0) { A.set = k; } };
    w.after = (A, k) => { const c = A.race.cars[A.m]; if (!cross[A.m] && c.lapTimes.length) cross[A.m] = c.finishTime || c.lapTimes[0].t; };
    if (lead) { const D = G.drive; G.drive = (m, c, k) => D(m, m === 1 ? Object.create(c, { dist: { value: c.dist - lead * 50 }, ctl: { value: c.ctl } }) : c, k); }
    w.run(W => W.M.every(A => A.race.done)); const tb = w.M.map(A => table(A.race)), f = w.M.map(A => A.race.cars[A.m].finishTime), d = f[1] - f[0], win = w.M.map(A => A.race.result[0].id);
    res.push([!w.timeout && tb[0] === tb[1] && win[0] === win[1] && (Math.abs(d) < 1e-6 || win[0] === (d < 0 ? 1 : 0)) && !refused(w), d]); if (process.env.V) tb.forEach(x => console.log('      ' + x));
  }
  say(res.every(r => r[0]), 'photo', `apart at the line by ${res.map(r => (r[1] * 1000).toFixed(1) + ' ms' + (r[0] ? '' : ' WRONG')).join(', ')}; the same order on both machines, by the time each owner measured`);
};
// the safety car, sent out by the host after a lap
// Finishes 0.2 to 6 ms apart, made up: three players, two of them brought to the line side by side at 70 to 90 m/s, the host's car or not,
// at pings of 0 to 300 with loss. Who was first is worked out here from both cars' own steps, the crossing inside the step from
// the distance and the speed on both sides of the line. Every fifth is a dead heat: then the rule of js/race.js decides (ahead), from
// what the two owners measured. RUNS=200, FROM=0
T.finish = () => {
  // (the flag may be heard of before the lap that brought it out: a car's laps from before it do not take it home)
  { const w = new World({ players: 2, field: 4, laps: 3, net: { D: 40, J: 0, loss: 0 } }); w.run(W => W.M.every(A => A.race.green)); for (let i = 0; i < 120; i++) for (const A of w.M) { F1.Race.step(A.race, DT); A.step++; }
    const B = w.M[1], r = B.race, c = r.cars[0], t = r.startTime + 200.1234; B.net.lapAt[0].push([1, r.startTime + 70], [2, r.startTime + 140]); const took = B.net.hear(0, ['chq', t]), at = r.chequerT, early = c.finished; B.net.cross(c, 3, t + 1.5);
    say(took && Math.abs(at - t) < 1e-3 && !early && c.finished && Math.abs(c.finishTime - 201.6234) < 1e-3, 'finish', `the flag heard of first, after two laps: at ${(at - r.startTime).toFixed(4)} s (200.1234), the car ${early ? 'WAS HOME AT ONCE' : 'still racing'}, then home at ${c.finished ? c.finishTime.toFixed(4) : 'never'} (201.6234)`); }
  const N = +(process.env.RUNS || 200), rng = U.rng(77 + +(process.env.FROM || 0)), bad = [], off = []; let ties = 0, same = 0, apart = 0, hostWins = 0, times = 0;
  // (somebody who comes to watch when the flag has fallen already: whoever is home there is home here, with the same times, before the results come)
  { const w = new World({ players: 3, field: 6, laps: 2, net: { D: 60, J: 20, loss: 0.02 } }), H = w.M[0].race; let W = null, wrong = 0, seen = 0, t0 = 0, most = 0;
    // (one AI car is slow, so that it is sure to be on the road when the race is closed, however well the AI drives)
    w.before = A => { if (A.m || !H.green) return; const c = H.cars[5]; if (c.speed > 40) { c.vx *= 0.99; c.vy *= 0.99; } };
    w.run(X => X.M.every(A => A.race.done), (X, A) => {
      if (!W && H.chequered) { if (!t0) t0 = H.time; if (H.time > t0 + 1.5) { most = H.cars.filter(c => c.finished).length; W = w.watcher(3); w.M[0].net.mail({ join: 3 }); } }
      if (!W || A !== W || W.race.done || !W.race.chequered) return; seen++;
      if (Math.abs(W.race.chequerT - H.chequerT) > 2e-4) wrong++;
      for (const c of W.race.cars) if (c.finished && !(H.cars[c.id].finished && Math.abs(H.cars[c.id].finishTime - c.finishTime) < 2e-4)) wrong++;
    });
    say(!w.timeout && W && seen > 100 && !wrong && most > 0 && most < 6 && table(W.race) === table(H), 'finish', `watching from 1.5 s after the flag, ${most} of 6 home by then: ${wrong} wrong places or times in ${seen} pictures before the results, results ${W && table(W.race) === table(H) ? 'the same' : 'DIFFER'}`);
    // (and the cars still on the road then: the laps they were spared are the same on every page, and add up to their time)
    const shut = H.cars.filter(c => c.finished && c.lapTimes.some(l => !l.valid && l.secs[0] == null)), odd = []; for (const A of w.M.slice(1, 3)) for (const c of shut) { const q = A.race.cars[c.id].lapTimes; if (q.length !== c.lapTimes.length || q.some((l, i) => Math.abs(l.t - c.lapTimes[i].t) > 1.5e-3)) odd.push(`machine ${A.m}, car ${c.id}: ${q.map(l => l.t.toFixed(3))} for ${c.lapTimes.map(l => l.t.toFixed(3))}`); } for (const c of shut) { const sum = c.lapTimes.reduce((a, l) => a + l.t, 0); if (Math.abs(sum - c.finishTime) > 0.01) odd.push(`car ${c.id}: laps of ${sum.toFixed(3)} s, home after ${c.finishTime.toFixed(3)}`); }
    say(shut.length > 0 && !odd.length, 'finish', `${shut.length} cars still on the road when the race was closed: ${odd.length ? odd.slice(0, 4).join('; ') : 'their last laps are the same on every page and add up to their time'}`); }
  for (let run = 0; run < N; run++) {
    const [p, q] = [[0, 1], [1, 0], [1, 2], [2, 0]][run % 4], ms = run % 5 === 4 ? 0 * rng() : 0.2 + 5.8 * rng(), v = 70 + 20 * rng(), d0 = 24 + rng() * 0.4, D = [0, 20, 60, 100, 150][Math.floor(rng() * 5)];
    const w = new World({ players: 3, field: 3, grid: [0, 1, 2], laps: 1, netSeed: run + 1, net: { D, J: D / 5, loss: D ? 0.03 : 0 } }), truth = [], step = [];
    for (const A of w.M) A.race.track.refLap = 4; // (a lap has to take half of that at least)
    w.before = (A, k) => {
      const r = A.race, c = r.cars[A.m], tr = r.track; A.d0 = c.dist; A.v0 = c.speed; if (A.set || !r.green || r.time - r.startTime < 2.5) return;
      const back = A.m === p ? d0 : A.m === q ? d0 + v * ms / 1000 : d0 + 90, s = tr.L - back, [x, y, h] = F1.Tracks.pointAt(tr, s, A.m === p ? 2.2 : A.m === q ? -2.2 : 0);
      F1.Car.place(c, x, y, h); F1.Tracks.locate(tr, x, y, Math.floor(s / tr.ds), c.loc); c.vx = Math.cos(h) * v; c.vy = Math.sin(h) * v; c.speed = c.u = v; c.gear = 7; for (const W of c.wheels) if (W.omega != null) W.omega = v / c.spec.R;
      c.dist = tr.L + (c.loc.s > tr.L / 2 ? c.loc.s - tr.L : c.loc.s); c.prevS = c.loc.s; c.startSt = 'gone'; A.set = 1; A.d0 = c.dist; A.v0 = v;
    };
    w.after = (A, k) => {
      const c = A.race.cars[A.m], L = A.race.track.L; if (truth[A.m] != null || !A.set || !(A.d0 < L && c.dist >= L)) return;
      // (cubic through both ends with both speeds)
      const a = A.d0 - L, b = c.dist - L, va = A.v0 * DT, vb = c.speed * DT; let lo = 0, hi = 1; for (let i = 0; i < 50; i++) { const t = (lo + hi) / 2, t2 = t * t, t3 = t2 * t; if ((2 * t3 - 3 * t2 + 1) * a + (t3 - 2 * t2 + t) * va + (3 * t2 - 2 * t3) * b + (t3 - t2) * vb < 0) lo = t; else hi = t; }
      truth[A.m] = (k - 1 + lo) * DT * 1000; step[A.m] = k; 
    };
    w.run(W => W.M.every(A => A.race.done)); const d = truth[q] - truth[p], own = m => w.M[m].race.cars[m], tie = Math.round(own(p).finishTime * 1e4) === Math.round(own(q).finishTime * 1e4), first = (ms && !tie ? d > 0 : F1.Race.ahead(own(p), own(q)) < 0) ? p : q, win = w.M.map(A => A.race.result ? A.race.result[0].id : -1), tb = w.M.map(A => table(A.race)), eq = tb.every(t => t === tb[0]);
    if (tie) ties++; if (step[p] === step[q]) same++; else apart++; if (win[0] === 0) hostWins++;
    // (what the race says the gap was, on every machine, against the truth)
    for (const A of w.M) { const e = Math.abs((A.race.cars[q].finishTime - A.race.cars[p].finishTime) * 1000 - d); times = Math.max(times, e); }
    if (w.timeout || !eq || refused(w) || win.some(x => x !== first)) bad.push(`players ${p + 1} and ${q + 1}, ${Math.abs(d).toFixed(2)} ms, ping ${2 * D}, ${step[p] === step[q] ? 'the same step' : 'two steps'}: ${w.timeout ? 'timed out' : !eq ? 'the results differ' : refused(w) ? refused(w) + ' refused' : `player ${first + 1} was first, won by ${win.map(x => x + 1).join(' ')}`}`);
  }
  say(!bad.length, 'finish', `${N} finishes, dead heats and 0.2 to 6 ms apart, ${same} within one step of the race, ${apart} in different ones, ${ties} the same to 0.1 ms: ${N - bad.length} right on all three machines, ${bad.length} wrong; the gap in the results at most ${times.toFixed(3)} ms from the true one${bad.length ? '; ' + bad.slice(0, process.env.V ? 999 : 4).join('; ') : ''}`);
};
T.safety = () => {
  const w = new World({ players: 2, field: 8, laps: 5, sc: 'on', net: { D: 60, J: 20, loss: 0.02 } }), H = w.M[0].race, Q = w.M[1].race; let out = 0, seen = 0, far = 0, back = 0, over = 0, called = false; const st = [new Set(), new Set()], at = [[], []];
  w.run(W => W.M.every(A => A.race.done), (W, A) => {
    if (!called && H.green && H.cars.some(c => c.lap >= 2 && c.dist > 900)) { called = true; Object.assign(H.sc, { fired: true, state: 'pending', t: H.time + 2.5, car: H.cars[5] }); }
    for (const k of [0, 1]) if (W.M[k].race.sc) st[k].add(W.M[k].race.sc.state);
    if (A.m === 1 && H.sc && Q.sc && H.sc.state !== 'none' && Q.sc.state !== 'none') { out++; at[1][A.step] = [Q.sc.x, Q.sc.y, Q.sc.vis]; }
    if (A.m === 0 && H.sc && H.sc.state !== 'none') at[0][A.step] = [H.sc.x, H.sc.y, H.sc.vis];
  });
  for (let k = 0; k < at[1].length; k++) { const q = at[1][k]; if (!q) continue; let p = null; for (let d = 0; d < 6 && !p; d++) p = at[0][k - d] || at[0][k + d]; if (p && p[2] && q[2]) { seen++; far = Math.max(far, Math.hypot(p[0] - q[0], p[1] - q[1])); } }
  const tb = w.M.map(A => table(A.race));
  const own = w.M[0].race.cars[1].lapTimes.map(l => l.t.toFixed(0));
  say(!w.timeout && !refused(w) && own.length === 5 && tb[0] === tb[1] && far < 4 && st[1].has('deployed'), 'safety', `states seen: host ${[...st[0]].join(', ')}, guest ${[...st[1]].join(', ')}; the safety car's place on the two apart by ${far.toFixed(1)} m at most; results ${tb[0] === tb[1] ? 'the same' : 'DIFFER'}${w.timeout ? ' TIMED OUT' : ''}; the guest's laps ${own.join(' ')} s, all taken; ${refused(w)} messages refused`);
  if (tb[0] !== tb[1] || process.env.V) tb.forEach(x => console.log('      ' + x));
};
if (require.main === module && process.argv[2] === '--print') {
  (async () => { const N = page(); for (const id of process.argv.slice(3)) { try { console.log('print ' + id + ' ' + await N.Check.built(F1.Race.getTrack(id))); } catch (e) { console.log('print ' + id + ' '); console.error(id, String(e.message || e)); } } process.exit(); })();
} else if (require.main === module) {
  const names = process.argv.slice(2).length ? process.argv.slice(2) : Object.keys(T);
  if (process.env.LIST) { console.log(Object.keys(T).join(' ')); process.exit(); }
  console.log('circuit', TRACK);
  (async () => {
    for (const n of names) { const t0 = Date.now(); try { await T[n](); } catch (e) { say(false, n, String(e.stack || e)); } console.log(`      (${((Date.now() - t0) / 1000).toFixed(1)} s)`); }
    process.exit(failed ? 1 : 0);
  })();
}
