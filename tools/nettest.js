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
    for (let i = 0; i < this.q.length; i++) { const m = this.q[i]; if (m.to !== A.m || m.at > this.t) continue; this.q.splice(i--, 1); if (m.kind === 's') net.states(m.from, m.data); else if (!net.hear(m.from, m.data)) { A.refused = (A.refused || 0) + 1; if (process.env.V) console.log('refused', A.m, JSON.stringify(m.data)); } }
    const want = Math.floor((this.t + A.off) * 240 * (this.o.rate || 1)) - A.step; // (its clock against the host's: off, s)
    const pre = {}; const t0 = process.hrtime.bigint();
    for (let s = 0; s < want; s++) { if (this.before) this.before(A, A.step); if (s === want - 1) A.pp = r.cars.map(c => [c.x, c.y, c.h]); F1.Race.step(r, DT); A.step++; if (this.after) this.after(A, A.step); this.note(A); r.fx.length = 0; }
    const f = net.flush(A.spare); A.ms += Number(process.hrtime.bigint() - t0) / 1e6;
    if (f) {
      if (f.buf) { const u = new Uint8Array(f.buf), dv = new DataView(f.buf); for (let o = 0; o < f.len;) { const to = dv.getUint8(o), L = dv.getUint16(o + 1); this.send(A.m, to, 's', u.slice(o + 3, o + 3 + L)); o += 3 + L; } A.spare = f.buf; }
      if (f.ev) for (const [to, m] of f.ev) { A.ev++; const s = JSON.stringify(m); A.bytes += s.length; for (const B of A.m === 0 ? this.M : [this.M[0]]) if (B !== A && (to < 0 || to === B.m)) this.send(A.m, B.m, 'e', JSON.parse(s)); }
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
const table = r => r.result ? r.result.map(c => [c.id, c.lapTimes.length, c.finished ? c.finishTime.toFixed(2) : '-', c.penalty, c.bestLap && c.bestLap.toFixed(3), c.pitStops, c.retired ? 'OUT' : ''].join(' ')).join(' | ') : 'none';
let failed = 0;
const say = (ok, name, text) => { if (!ok) failed++; console.log((ok ? 'ok   ' : 'FAIL ') + name.padEnd(12) + text); };
const T = {};
module.exports = { World, T, F1, say, pc, table, TRACK, duel: (...a) => duel(...a) };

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

// ----- two players beside each other -----
// Both cars drive to a timetable of their own (where on the lap, how far from the middle of the road), so the same thing
// happens at every delay. Every contact a machine makes between them is held against where the two really were, each on its
// owner's machine, at that very step of the race: apart by more than a hand means nobody should have felt anything.
function duel(net, side, secs, o = {}) {
  const w = new World(Object.assign({ players: 2, field: 2, at: [0, 1], grid: [0, 1], laps: 5, auto: false, net }, o)), tr = w.M[0].race.track, ds = tr.ds, N = tr.N;
  const kv = i => { const a = (i + N - 6) % N, b = (i + 6) % N, h1 = Math.atan2(tr.y[(i + 1) % N] - tr.y[a], tr.x[(i + 1) % N] - tr.x[a]), h2 = Math.atan2(tr.y[b] - tr.y[i], tr.x[b] - tr.x[i]); return Math.abs(U.wrapAngle(h2 - h1)) / (6 * ds); };
  const V = new Float32Array(N); for (let i = 0; i < N; i++) V[i] = Math.min(o.v || 50, Math.sqrt(13 / Math.max(1e-4, kv(i)))); for (let r = 0; r < 2; r++) for (let i = N - 1; i >= 0; i--) V[i] = Math.min(V[i], Math.sqrt(V[(i + 1) % N] ** 2 + 2 * 7 * ds));
  const refs = [{ s: 0, v: 0, n: 0 }, { s: 0, v: 0, n: 0 }], hist = [[], []], hits = [], seen = [[], []], T0 = 10;
  const ref = (m, k) => { const r = refs[m]; while (r.n < k) { r.n++; if (r.n < T0 * 240) continue; r.v = Math.min(V[(Math.floor((r.s - 40) / ds) + N) % N], r.v + 6 * DT); r.s += r.v * DT; } return r; };
  w.before = (A, k) => {
    const m = A.m, c = A.race.cars[m], r = ref(m, k); if (k < T0 * 240) { c.ctl.throttle = 0; c.ctl.brake = 0; return; }
    const D = c.dist - 0, want = r.v + U.clamp((r.s - 40 - D) * 0.5, -8, 10), e = want - c.speed; c.ctl.throttle = U.clamp(e * 0.35, 0, 1); c.ctl.brake = U.clamp(-e * 0.12, 0, 1);
    const la = Math.max(7, c.speed * 0.32), j = (c.loc.i + Math.round(la / ds)) % N, off = side(m, (k - T0 * 240) / 240), dx = tr.x[j] + tr.nx[j] * off - c.x, dy = tr.y[j] + tr.ny[j] * off - c.y;
    c.ctl.wheelSteer = U.clamp(U.wrapAngle(Math.atan2(dy, dx) - c.h) * 1.1, -0.3, 0.3);
  };
  let cf = null;
  for (const A of w.M) { const P = A.net.pair.bind(A.net); A.net.pair = (x, y, f) => { cf = f; const n = A.net.contacts, own = A.race.cars[A.m], vx = own.vx, vy = own.vy, h = P(x, y, f); if (A.net.contacts > n) hits.push({ m: A.m, k: A.step + 1, dv: Math.hypot(own.vx - vx, own.vy - vy) }); return h; }; }
  w.after = (A, k) => { const c = A.race.cars[A.m], q = A.race.cars[1 - A.m]; hist[A.m][k] = { x: c.x, y: c.y, h: c.h, vx: c.vx, vy: c.vy, d: c.loc.d, dist: c.dist }; seen[A.m][k] = [q.x, q.y, q.h, q.vx, q.vy]; };
  w.run(W => W.M.every(A => A.step > (T0 + secs) * 240));
  // the clear air between the two at a step, as it truly was (minus: into each other by so much)
  const gap = k => { const a = hist[0][k], b = hist[1][k]; if (!a || !b || !cf) return 9; const C = w.M[0].race.cars, p = Object.assign(Object.create(C[0]), { x: a.x, y: a.y, h: a.h }), q = Object.assign(Object.create(C[1]), { x: b.x, y: b.y, h: b.h }); const n = { own: p, slack: 0, dt: DT, test: true }, r = cf(w.M[0].race, p, q, n); if (r > 0) return -r; const l = Math.hypot(a.x - b.x, a.y - b.y) || 1, sx = -Math.sin(b.h), sy = Math.cos(b.h), s = Math.sign((a.x - b.x) * sx + (a.y - b.y) * sy) || 1; if (l > 9) return 1.5; for (let g = 0.05; g < 1.5; g += 0.05) { q.x = b.x + sx * s * g; q.y = b.y + sy * s * g; if (cf(w.M[0].race, p, q, n) > 0) return g; } return 1.5; };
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
  for (const [how, lean, len] of [['rub', 1.35, 0.7], ['shove', 2.6, 0.55]]) for (const [name, net] of NETS) {
    // every six seconds car 1 leans over onto car 0 for a moment and goes back
    const R = duel(net, (m, t) => (m ? 1.4 - (t > 14 && t % 6 < len ? lean : 0) : -1.4), 74), by = [[], []], k0 = (R.T0 + 13) * 240; let k1 = (R.T0 + 74) * 240;
    // (a crash that ends with a car put back on the road ends the count: what comes after is another matter)
    for (let k = k0; k < k1; k++) if ([0, 1].some(m => { const h = R.hist[m][k], q = R.hist[m][k - 1]; return Math.hypot(h.x - q.x, h.y - q.y) > 0.6; })) { k1 = k - 480; break; }
    // hits closer than half a second belong to one bump
    for (const h of R.hits) { if (h.k > k1) continue; const L = by[h.m], b = L[L.length - 1]; if (b && h.k - b.last < 120) { b.last = h.k; b.dv += h.dv; b.max = Math.max(b.max, h.dv); b.n++; } else L.push({ k: h.k, last: h.k, dv: h.dv, max: h.dv, n: 1 }); }
    const near = m => k => by[m].some(b => k > b.k - 8 && k < b.last + 12), clear = R.hits.filter(h => h.k <= k1 && R.gap(h.k) > 0.3).length;
    const pairs = by[0].map(a => [a, by[1].find(b => Math.abs(b.k - a.k) < 200)]), both = pairs.filter(p => p[1]).length, one = by[0].length + by[1].length - 2 * both; const deep = Math.min(...Array.from({ length: Math.max(1, Math.floor((k1 - k0) / 4)) }, (_, i) => R.gap(k0 + i * 4)));
    const lost = [0, 1].map(m => Math.max(0, ...R.hist[m].slice(k0, k1).map((h, i, a) => (i ? Math.hypot(h.vx - a[i - 1].vx, h.vy - a[i - 1].vy) : 0))));
    const back = [0, 1].map(m => jerk(R.seen[m], k0, k1, near(m)));
    say(lost.every(v => v < 6) && back.every(g => g < 12) && both > 0, 'hit', `${how.padEnd(6)}${name.padEnd(9)}${((k1 - k0) / 240).toFixed(0)} s; bumps felt ${by.map(b => b.length).join(' and ')}, by both ${both}, by one alone ${one}, with 30 cm of air or more ${clear}; speed given in a bump ${by.map(b => pc(b.map(x => x.dv), 0.5).toFixed(2)).join(' and ')} m/s, most in one step ${lost.map(v => v.toFixed(2)).join(' and ')}`);
    console.log(`                 other car's sharpest move: in a bump ${[0, 1].map(m => jerk(R.seen[m], k0, k1, k => !near(m)(k)).toFixed(0)).join(' and ')} g (truly ${[1, 0].map(m => jerk(R.hist[m], k0, k1).toFixed(0)).join(' and ')} g), going back after it ${back.map(g => g.toFixed(0)).join(' and ')} g; the true cars into each other by ${Math.max(0, -deep).toFixed(2)} m at most`);
  }
};
if (require.main === module) {
  const names = process.argv.slice(2).length ? process.argv.slice(2) : Object.keys(T);
  if (process.env.LIST) { console.log(Object.keys(T).join(' ')); process.exit(); }
  console.log('circuit', TRACK);
  for (const n of names) { const t0 = Date.now(); try { T[n](); } catch (e) { say(false, n, String(e.stack || e)); } console.log(`      (${((Date.now() - t0) / 1000).toFixed(1)} s)`); }
  process.exit(failed ? 1 : 0);
}
