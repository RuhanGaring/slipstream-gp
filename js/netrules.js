// Multiplayer: rules of a race that are not those of every race (docs/multiplayer.md). Runs where the race runs, beside
// js/netsim.js, and only when the session's settings ask for one of them (cfg.net.rules, the same on every machine):
//  help: more engine power for a player who is behind the other players
//  k 'attack': a fixed time (t, s) for the best lap, nobody can touch anybody
//  k 'knockout': the last car of every lap is out
//  len: a race by time, s: the flag falls when the leader ends the lap in which it is up
//  aids 'some' or 'none': what a player may not use (strip below)
//  k 'quali': qualifying before the race, on the players' cars alone. One lap (n 1) or a fixed time (t, s) for the best
//     lap, out of a rolling start, nobody can touch anybody; the fuel, tyres and extra power of qualifying alone
// The host decides, as everywhere: who is out, when the time is up, and the order at the end. Nothing of this file is
// used in a race without a session.
(function simModule(G) {
  'use strict';
  (G.F1simMods = G.F1simMods || []).push(simModule);
  const F1 = G.F1, U = F1.U, NS = F1.NetSim;
  if (!NS) return;
  const HZ = NS.HZ, DT = 1 / HZ, { is, fits } = NS;
  const P = {
    helpMax: 0.06, helpFrom: 25, helpFull: 300, // share of engine power at most; m to the next player ahead where it begins and where it is all there
    helpTau: 2,                                 // s, how slowly it comes and goes
    outWait: 0.7,                               // s the host waits for news of the line from the other machines before a car is out
    fuel: 15,                                   // kg in every car of a time attack, all the time
    qFuel: 10,                                  // kg at the start of qualifying, as alone (js/race.js), and never less than a third of it
    from: 320, apart: 70,                       // m before the line where the first car starts to roll, and between two cars
    roll: 0.85, rollT: 2,                       // of the speed that place allows; s before the wheel is the player's
    hands: 2,                                   // s the AI may be at the wheel in a lap of qualifying that counts
    over: 30,                                   // s beyond twice a lap's time that the last laps of a time attack may take
  };
  // (from the host to all. out: car, the step it went out, its place; kept: car, the best lap of a player who has left, 0 none)
  const TOLD = { out: is.row(is.any, is.int(0, 19), is.int(0, 1e8), is.int(1, 20)), kept: is.row(is.any, is.int(0, 19), is.num(0, 1e5)) };

  class Rules {
    constructor(net, r) {
      this.net = net; this.race = net.race; this.help = !!r.help; this.k = 0; // (k: the help the own car has now)
      this.len = r.len > 0 ? r.len : 0; this.aids = r.aids === 'some' || r.aids === 'none' ? r.aids : ''; this.kind = r.k === 'attack' || r.k === 'knockout' || r.k === 'quali' ? r.k : ''; this.one = this.kind === 'quali' && r.n === 1; this.free0 = this.kind === 'attack' || this.kind === 'quali'; this.when = new Map(); this.idle = 0; this.t = U.clamp(+r.t || 300, 30, 3600); this.outs = []; this.lap = 1; this.at = 0; this.held = new Map();
      if (!this.kind) return; const { end, results, drop } = net;
      if (this.kind === 'quali') this.rolls();
      if (this.free0) {
        // (byLap: for the screens, the times are of single laps)
        this.race.byLap = true;
        // the last laps are waited for, however long the circuit
        net.end = () => { const race = this.race; if (race.chequered && race.time - race.chequerT < (this.one ? 0 : (race.track.refLap || 90) * 2 + P.over) && !net.humans.every(c => c.finished || c.retired)) return; end.call(net); };
        // whoever has left keeps the lap they had: what the AI drives after that is not theirs
        net.drop = m => { for (const c of this.race.cars) if (net.who[c.id] === m && m !== 0) this.keep(c); drop.call(net, m); };
      }
      net.results = () => { this.table(); results.call(net); };
    }
    // what the host says in the words above; false: not heard, or not from the host
    hear(from, m) {
      const c = fits(TOLD, m) && from === 0 ? this.race.cars[m[1]] : null; if (!c || m[0] !== (this.free0 ? 'kept' : this.kind === 'knockout' ? 'out' : '')) return false;
      if (m[0] === 'kept') this.held.set(c.id, m[2] || null); else this.gone(c, m[2] / HZ); return true;
    }
    // and all of it again, for a machine that comes to watch
    past(machine) { for (const [id, t] of this.held) this.net.send(machine, ['kept', id, t || 0]); }
    keep(c) { this.held.set(c.id, c.bestLap); this.net.send(-1, ['kept', c.id, c.bestLap || 0]); }
    pre() { if (this.len) this.race.laps = laps(this.race, this.len); if (this.aids) strip(this.race.player && this.race.player.assist, this.aids, this.net.auto); if (this.help) this.aid(); if (this.kind === 'quali') this.run(); else if (this.kind === 'attack') this.free(); }
    post() { if (this.len) this.timed(); if (this.kind === 'quali') this.laps(); if (this.free0) this.clock(); else if (this.kind && this.net.host) this.line(); }

    // ----- catch-up help -----
    // Every machine works this out for its own player's car alone. For people only, and only behind other people: the
    // leader of the players gets none, neither does an AI driver, nor a car that the AI drives while a menu is open
    aid() {
      const net = this.net, race = this.race, c = race.player; if (!c || !net.mine(c) || !net.humans.includes(c)) return;
      let gap = 1e9; for (const o of net.humans) if (o !== c && !o.retired && !o.finished) { const d = o.dist - c.dist; if (d > 0 && d < gap) gap = d; }
      const on = race.green && gap < 1e9 && !c.finished && !c.retired && !c.inPit && !net.auto && !(race.sc && race.sc.state !== 'none');
      const want = on ? P.helpMax * U.clamp((gap - P.helpFrom) / (P.helpFull - P.helpFrom), 0, 1) : 0, sp = c.spec;
      // (whoever else sets the power has set it for a car without help: only what was put on here is taken off again)
      if (sp.power !== this.set) this.base = sp.power;
      this.k += (want - this.k) * Math.min(1, DT / P.helpTau); if (!want && this.k < 1e-5) this.k = 0;
      this.set = sp.power = this.base * (1 + this.k);
    }

    // ----- time attack -----
    // The same for everybody from the first lap to the last: no contact (as with a car that is home), fresh tyres, the
    // same fuel, and the extra power on every lap, as in a time trial
    free() {
      const net = this.net, wear = net.n % HZ === 1;
      for (const c of this.race.cars) {
        c.ghostT = 9999; if (!net.mine(c)) continue; c.drsElig[0] = c.drsElig[1] = true;
        if (wear) { c.fuel = P.fuel; for (const w of c.wheels) { w.wear = 0; if (w.wz) w.wz[0] = w.wz[1] = w.wz[2] = 0; } }
      }
    }
    // (to the thousandth, as it is shown. Two equal ones: whoever set it first, by the race's clock)
    best(c) { const t = this.held.has(c.id) ? this.held.get(c.id) : c.bestLap; return t > 0 ? Math.round(t * 1000) / 1000 : 1e9; }
    first(a, b) { const w = c => (this.when.get(c.id) || [0, 1e9])[1]; return this.best(a) - this.best(b) || w(a) - w(b) || a.gridPos - b.gridPos || a.id - b.id; }

    // ----- qualifying -----
    // What a race with a standing start has differently: the first lap counts from the line, and is told so by its owner
    rolls() {
      const net = this.net, race = this.race, { driven, wheel } = net; race.qLap = true; if (this.one) this.t = (race.track.refLap || 90) * 1.6 + 20;
      net.driven = (c, m) => { if (net.lapAt[c.id].length) return driven.call(net, c, m); const gap = m[3] - race.startTime; return !!race.green && m[2] === 1 && Math.abs(m[3] * HZ - net.n) < 30 * HZ && m[4] >= (race.track.refLap || 40) * 0.5 && m[4] <= gap + 0.01; };
      // (the AI holds the wheel for the first moment; what the page wants of it meanwhile is done after that)
      this.want = net.auto; this.hold = true; net.wheel = a => { this.want = !!a; if (!this.hold) wheel.call(net, a); }; this.give = a => wheel.call(net, a);
    }
    // every car on the road before the line, one behind the other, and off they go
    roll() {
      const net = this.net, race = this.race, tr = race.track, T = F1.Tracks, line = tr.line && tr.line.off, L = race.cars.slice().sort((a, b) => a.gridPos - b.gridPos);
      L.forEach((c, k) => {
        const s = (tr.L * 20 - P.from - P.apart * k) % tr.L, i = Math.floor(s / tr.L * tr.N) % tr.N, [x, y, h] = T.pointAt(tr, s, line ? line[i] : 0);
        F1.Car.place(c, x, y, h); T.locate(tr, x, y, -1, c.loc); c.prevS = c.loc.s; c.dist = -(tr.L - c.loc.s); c.brain.desired = c.loc.d; if (race.sim) c.fuel = P.qFuel;
        if (!net.mine(c)) return; const prof = race.profFor(c.team, 1), v = U.clamp(prof[i] * P.roll, 12, 70), G0 = c.spec.gears; let g = 1; while (g < G0.length && v / c.spec.R * G0[g - 1] * 9.549 > (c.spec.rpmShift || 11500) * 0.92) g++;
        c.vx = Math.cos(h) * v; c.vy = Math.sin(h) * v; c.u = c.speed = v; c.gear = g; c.rpm = v / c.spec.R * G0[g - 1] * 9.549; c.startSt = 'gone'; c.ssLock = 0; F1.Car.syncWheels(c);
      });
      race.phase = 'lights'; race.lightsOn = 5; race.lightsT = 1; race.holdT = 0; this.want = this.want || net.auto; this.give(true);
    }
    run() {
      const net = this.net, race = this.race; if (net.n === 1) this.roll();
      if (this.hold && race.time > P.rollT) { this.hold = false; this.give(this.want); }
      for (const c of race.cars) { c.ghostT = 9999; if (!net.mine(c)) continue; c.drsElig[0] = c.drsElig[1] = true; if (race.sim && c.fuel < P.qFuel / 3) c.fuel = P.qFuel / 3; }
    }
    laps() {
      const net = this.net, race = this.race, me = race.player; if (!race.green) return;
      // a lap the AI has driven for a player is not theirs
      if (me && net.mine(me)) { if (this.at !== me.lap) { this.at = me.lap; this.idle = 0; } if (net.auto && !this.hold && !me.finished) this.idle += DT; if (this.idle > P.hands) me.lapValid = false; }
      for (const c of race.cars) if (this.one && !c.finished && !c.retired && c.lapTimes.length) net.home(c, c.lapStart);
      if (!net.host || race.done || !net.humans.every(c => c.finished || c.retired)) { this.homeT = 0; return; }
      this.homeT = (this.homeT || 0) + DT; if (this.homeT > 1.5) { if (!race.chequered) net.flag(race.time); net.end(); }
    }
    // the order and the gaps are of the best laps; when the time is up the flag falls, and a lap that has begun still counts
    clock() {
      const race = this.race; for (const c of race.cars) { const t = this.best(c), w = this.when.get(c.id); if (t < 1e9 && (!w || w[0] !== t)) this.when.set(c.id, [t, c.lapStart]); }
      const L = race.order.slice().sort((a, b) => this.first(a, b));
      L.forEach((c, k) => { const t = this.best(c), d = o => (t < 1e9 ? t - this.best(o) : 0); c.pos = k + 1; c.lapsDown = 0; c.gapLeader = d(L[0]); c.interval = k ? d(L[k - 1]) : 0; });
      race.order = L;
      if (this.net.host && race.green && !race.chequered && race.time - race.startTime >= this.t) { this.net.flag(race.time); if (this.one) this.net.end(); }
    }

    // ----- a race by time -----
    // On the host: the time is up, and the first of those with the most laps has crossed the line since. A moment is waited
    // for what the other machines have to say of the line; the flag then falls at the time of the crossing
    timed() {
      const race = this.race, net = this.net; if (!net.host || !race.green || race.done || race.chequered) return; const end = race.startTime + this.len; if (race.time < end) return;
      let c0 = null, n0 = 0, t0 = 0; for (const c of race.cars) { if (c.retired) continue; const L = net.lapAt[c.id], own = !net.body[c.id], n = own ? c.lapTimes.length : L.length ? L[L.length - 1][0] : 0, t = own ? c.lapStart : L.length ? L[L.length - 1][1] : 0; if (n > n0 || n === n0 && n && t < t0) { c0 = c; n0 = n; t0 = t; } }
      if (!c0 || t0 < end) { this.at = 0; return; } if (!this.at) this.at = race.time; if (race.time - this.at < P.outWait) return; race.laps = n0; net.flag(t0);
    }

    // ----- elimination -----
    // On the host: once all cars but one have finished lap n, the last of them is out. A moment is waited first, for what
    // the other machines have to say of the line, and then the times count, not the order in which the news came
    line() {
      const race = this.race, net = this.net; if (!race.green || race.done || race.chequered) return;
      for (const c of race.cars) if (c.retired && !this.outs.includes(c.id)) this.outs.push(c.id);
      const run = race.cars.filter(c => !c.finished && !c.retired); if (run.length < 2) { if (run.length) this.tell(run[0], false); return; }
      const n = this.lap, when = c => (net.body[c.id] ? (net.lapAt[c.id].find(q => q[0] >= n) || [0, 1e9])[1] : c.lapTimes.length >= n ? c.lapStart : 1e9);
      if (run.filter(c => when(c) < 1e9).length < run.length - 1) { this.at = 0; return; }
      if (!this.at) this.at = race.time; if (race.time - this.at < P.outWait) return;
      // (more than one still to come, after a car has retired in that moment: the one further back)
      this.at = 0; this.lap++; this.tell(run.reduce((a, b) => { const x = when(a), y = when(b); return x === y ? (a.dist < b.dist ? a : b) : x > y ? a : b; }), true);
    }
    tell(c, out) {
      const race = this.race, place = race.cars.length - this.outs.length; if (out) this.outs.push(c.id);
      this.net.send(-1, ['out', c.id, Math.round(race.time * HZ), out ? place : 1]); this.gone(c, race.time);
    }
    // (home, as after the flag: its AI drives on, and nobody can touch it)
    gone(c, at) { this.net.home(c, at); }

    // ----- the order at the end, on the host -----
    table() {
      const race = this.race; let L = race.result; if (!L) return;
      if (this.free0) {
        L = L.slice().sort((a, b) => this.first(a, b));
        for (const c of L) { const t = this.best(c), has = t < 1e9; c.bestLap = has ? t : null; c.finished = has; c.retired = !has; c.penalty = 0; c.finishTime = c.total = has ? t : 0; }
      } else {
        const out = this.outs.map(i => race.cars[i]); L = L.filter(c => !out.includes(c)).concat(out.reverse());
      }
      L.forEach((c, k) => { c.resultPos = c.pos = k + 1; c.points = this.kind !== 'quali' && c.finished && !c.retired ? F1.Data.POINTS[k] || 0 : 0; }); race.result = L; race.order = L.slice();
    }
  }
  // The aids the room does not allow, off. Also during the race, where a player can change them (js/netplay.js as well).
  // ai: the AI is at the wheel just now, and has gears of its own
  const strip = (a, how, ai) => { if (!a || how !== 'some' && how !== 'none') return; if (a.brakeHelp) a.brakeHelp = 0; if (a.steerHelp) a.steerHelp = 0; if (how === 'none') { a.abs = false; a.tc = a.absL = a.tcL = a.steerAssist = 0; if (!ai) a.autoGear = false; } };
  // Races by time. most: laps to make fuel, wear and stops for, the same on every machine (a very quick lap for the length of the
  // circuit). laps: how many it is going to be, as far as one can tell now; never few enough to end it before the time is up
  const most = (L, s) => Math.max(2, Math.ceil(s * 66 / L));
  function laps(race, len) {
    if (!race.green || race.chequered || race.done) return race.laps; const c = race.order && race.order[0]; if (!c) return race.laps; const n = c.lapTimes.length, left = race.startTime + len - (n ? c.lapStart : race.startTime), t = n ? c.lapTimes[n - 1].t || race.track.refLap : race.track.refLap;
    return n + (race.time - race.startTime < len ? Math.max(2, Math.ceil(left / Math.max(20, t))) : 2);
  }
  // (called by js/netsim.js for a race that has cfg.net.rules)
  NS.games((net, r) => new Rules(net, r)); F1.NetRules = { P, strip, laps: most, expect: laps };
})(typeof window !== 'undefined' ? window : globalThis);
