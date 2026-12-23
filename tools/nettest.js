// Multiplayer without a browser: two or three machines, each with a race of its own (js/netsim.js in js/race.js), joined
// by a made up network with delay, jitter and loss. Every machine draws frames; nothing is shared but the packets.
//   node tools/nettest.js [name ...]     (no name: all of them; LIST=1 lists them)
const path = require('path');
const F1 = require('./load')(['util.js', 'tracks.js', 'car.js', 'damage.js', 'softbody.js', 'raceline.js', 'lines.js', 'limits.js', 'data.js', 'ai.js', 'race.js', 'netsim.js'].concat([]));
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
    for (let m = 0; m < o.players; m++) {
      const cfg = Object.assign({ track: TRACK, mode: 'sim', laps: o.laps || 2, difficulty: o.diff == null ? 3 : o.diff, seed: 11, assists: Object.assign({ damage: o.damage || true, abs: true, tc: 1, autoGear: true }, o.assists), safetyCar: o.sc || 'off', weather: o.weather || 'dry', team: 0, driver: 0, mandatory: o.mandatory },
        { net: { me: m, cars, who, names, grid, hold: 1.1 } });
      const race = F1.Race.create(cfg); race.thinkOff = true; race.net.auto = o.auto !== false;
      // (each machine on a circuit of its own copy, as in life: what one lays or washes off must not reach the others)
      race.track = Object.assign(Object.create(Object.getPrototypeOf(race.track)), race.track); race.track.rubber = race.track.rubber && race.track.rubber.slice();
      this.M.push({ m, race, net: race.net, clock: 0, step: 0, rate: 1, fps: (o.fps || [60, 60, 60, 60])[m], next: this.rng() * 0.016, gone: false, log: [], spare: null, frames: [], bytes: 0, pk: 0, ev: 0, ms: 0, off: (o.off || [0, 0, 0, 0])[m] });
    }
  }
  delay(a, b, rel) {
    const n = this.o.net || {}; let g = 0; for (let i = 0; i < 6; i++) g += this.rng(); g = (g - 3) / 0.707;
    let d = (n.D || 0) + (n.J || 0) * Math.abs(g);
    // (the reliable channel sends again what is lost: a round trip later)
    if (rel) while (this.rng() < (n.loss || 0)) d += 2 * (n.D || 0) + 50;
    return d / 1000;
  }
  send(from, to, kind, data) {
    const A = this.M[from], B = this.M[to]; if (!B || A.gone || B.gone) return;
    const n = this.o.net || {};
    if (kind === 's') { A.bytes += data.length; A.pk++; if (this.rng() < (n.loss || 0) || this.dark && this.dark(this.t, from, to)) return; }
    let at = this.t + this.delay(from, to, kind === 'e');
    if (kind === 'e') { const k = from + '>' + to; at = Math.max(at, (this.ord || (this.ord = {}))[k] || 0); this.ord[k] = at; } // (in order)
    this.q.push({ at, from, to, kind, data });
  }
  // one machine's frame: take in what has come, step to its clock, send
  frame(A) {
    const r = A.race, net = A.net;
    for (let i = 0; i < this.q.length; i++) { const m = this.q[i]; if (m.to !== A.m || m.at > this.t) continue; this.q.splice(i--, 1); if (m.kind === 's') net.states(m.from, m.data); else this.event(A, m.from, m.data); }
    const want = Math.floor((this.t + A.off) * 240 * (this.o.rate || 1)) - A.step; // (its clock against the host's: off, s)
    const pre = {}; const t0 = process.hrtime.bigint();
    for (let s = 0; s < want; s++) { if (this.before) this.before(A, A.step); if (s === want - 1) A.pp = r.cars.map(c => [c.x, c.y, c.h]); F1.Race.step(r, DT); A.step++; if (this.after) this.after(A, A.step); this.note(A); r.fx.length = 0; }
    const f = net.flush(A.spare); A.ms += Number(process.hrtime.bigint() - t0) / 1e6;
    if (f) {
      if (f.buf) { const u = new Uint8Array(f.buf), dv = new DataView(f.buf); for (let o = 0; o < f.len;) { const to = dv.getUint8(o), L = dv.getUint16(o + 1); this.send(A.m, to, 's', u.slice(o + 3, o + 3 + L)); o += 3 + L; } A.spare = f.buf; }
      if (f.ev) for (const [to, m] of f.ev) { A.ev++; const s = JSON.stringify(m); A.bytes += s.length; for (const B of A.m === 0 ? this.M : [this.M[0]]) if (B !== A && (to < 0 || to === B.m)) this.send(A.m, B.m, 'e', JSON.parse(s)); }
    }
  }
  // (the host passes a guest's events on, once it has taken them in: js/net.js does this on the page)
  event(A, from, m) { const ok = A.net.event(from, m); if (!ok) { A.refused = (A.refused || 0) + 1; if (process.env.V) console.log('refused', A.m, JSON.stringify(m)); } if (ok && A.m === 0 && from !== 0) for (const B of this.M) if (B.m !== 0 && B.m !== from) this.send(0, B.m, 'e', m); }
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
const table = r => r.result ? r.result.map(c => [c.id, c.lapTimes.length, c.finished ? c.finishTime.toFixed(2) : '-', c.penalty, c.bestLap && c.bestLap.toFixed(3), c.pitStops, c.retired ? 'OUT' : ''].join(' ')).join(' | ') : 'none';
let failed = 0;
const say = (ok, name, text) => { if (!ok) failed++; console.log((ok ? 'ok   ' : 'FAIL ') + name.padEnd(12) + text); };
const T = {};
module.exports = { World, T, F1, say, pc, table, TRACK };

// a whole race, and the same table everywhere
T.race = () => {
  const w = new World({ players: 3, field: 8, laps: 2, net: { D: 40, J: 15, loss: 0.02 } }); let worst = 0; const gap = [];
  w.run(W => W.M.every(A => A.race.done), (W, A) => {
    if (A.m === 0 || !A.race.green) return;
    // where the others are on this machine, against where they are on their owners' (at the same race step)
  });
  const tb = w.M.map(A => table(A.race));
  say(!w.timeout && tb.every(t => t === tb[0]), 'race', `3 machines, 8 cars, 2 laps: ${w.timeout ? 'TIMED OUT' : 'finished'}; results ${tb.every(t => t === tb[0]) ? 'the same on all' : 'DIFFER'}`);
  if (tb.some(t => t !== tb[0]) || process.env.V) tb.forEach(t => console.log('      ' + t));
  const s = w.t; console.log('      bytes a second: ' + w.M.map(A => `${A.m ? 'guest' : 'host'} ${(A.bytes / s / 1024).toFixed(1)} kB in ${(A.pk / s).toFixed(0)} packets`).join(', ') + `; refused ${w.M.map(A => (A.refused || 0) + '+' + A.net.bad).join(' ')}; contacts ${w.M.map(A => A.net.contacts).join(' ')}`);
};

// the own car's path with and without a session full of noise: the same, bit for bit, for the same pedals
T.own = () => {
  const path = [];
  for (const noisy of [false, true]) {
    const w = new World({ players: 2, field: 2, at: [1, 0], grid: [1, 0], laps: 2, auto: false, net: noisy ? { D: 60, J: 60, loss: 0.1 } : { D: 0, J: 0, loss: 1 } });
    // the guest (car 0) is driven by a recorded hand: pedals and steering from the step number and its own place alone; the host's car stays on the grid behind
    const out = []; const A = w.M[1];
    w.before = (B, k) => { if (B !== A) { B.race.player.ctl.throttle = 0; B.race.player.ctl.brake = 1; return; } const c = B.race.player, tr = B.race.track, i = c.loc.i, look = Math.max(8, c.speed * 0.5), j = (i + Math.round(look / tr.ds)) % tr.N, dx = tr.x[j] + tr.nx[j] * tr.line.off[j] - c.x, dy = tr.y[j] + tr.ny[j] * tr.line.off[j] - c.y; c.ctl.wheelSteer = U.clamp(U.wrapAngle(Math.atan2(dy, dx) - c.h) * 0.9, -0.3, 0.3); const v = c.brain.prof[(i + 6) % tr.N] * 0.8; c.ctl.throttle = c.speed < v ? 0.8 : 0; c.ctl.brake = c.speed > v + 2 ? 0.5 : 0; c.ctl.drs = false; };
    w.after = (B, k) => { if (B === A) { const c = B.race.player; out.push(c.x, c.y, c.h, c.vx, c.vy, c.rpm, c.wheels[0].wear); } };
    w.run(W => A.race.time > 75);
    path.push(out);
    if (noisy) say(A.net.got > 500, 'own', `states taken in with noise on: ${A.net.got}`);
  }
  const n = Math.min(path[0].length, path[1].length); let first = -1; for (let i = 0; i < n; i++) if (path[0][i] !== path[1][i]) { first = i; break; }
  say(first < 0 && n > 7 * 240 * 60, 'own', first < 0 ? `the own car's path over ${(n / 7 / 240).toFixed(0)} s is the same bit for bit with 60 ms, 60 ms jitter and 10 % loss as with nothing coming in` : `differs from step ${Math.floor(first / 7)}`);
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
if (require.main === module) {
  const names = process.argv.slice(2).length ? process.argv.slice(2) : Object.keys(T);
  if (process.env.LIST) { console.log(Object.keys(T).join(' ')); process.exit(); }
  console.log('circuit', TRACK);
  for (const n of names) { const t0 = Date.now(); try { T[n](); } catch (e) { say(false, n, String(e.stack || e)); } console.log(`      (${((Date.now() - t0) / 1000).toFixed(1)} s)`); }
  process.exit(failed ? 1 : 0);
}
