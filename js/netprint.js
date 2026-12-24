// Multiplayer: the same race on every machine (docs/multiplayer.md). Three things:
//  cfg: the race is built from the session's settings and fixed values alone. Of a player's own settings only what is on
//       the lists below comes in: the car's setup, the tyre at the start, driving aids
//  of:  a print of everything that decides how a race drives, read from the finished race where it runs. Every machine
//       sends its own when it has loaded; the host holds it against its own before the race may start
//  line: the racing line and grip the host's AI drivers have learned on the circuit. They decide where the road rubbers
//       in and dries, how high the kerbs are and how long the race takes, so the guests race on the host's, for as long as
//       they are in the room. It is never stored
// Loaded with the other files of multiplayer; nothing of it is used without a session.
(function simModule(G) {
  'use strict';
  (G.F1simMods = G.F1simMods || []).push(simModule); // (the race's own thread prints its race itself)
  const F1 = G.F1, NS = F1.NetSim;
  if (!NS) return;
  const { is } = NS, P = F1.NetPrint = {};

  // ---------- the race out of the session ----------
  const OWN_AIDS = ['abs', 'tc', 'absL', 'tcL', 'autoGear', 'steerAssist'], OWN_HELP = ['brakeHelp', 'steerHelp'], OWN = ['compound', 'setup'];
  // o: the start message; my: the settings as this player's own race would have them (js/game.js cfgFromFlow)
  // (o.q: the qualifying before the race. On a dry road, as alone, and on soft tyres unless one was chosen; no safety car)
  P.cfg = (o, me, my) => {
    const s = o.q ? Object.assign({}, o.set, { safetyCar: 'off', mandatory: 'off' }, o.set.weather === 'rain' || o.set.weather === 'mixed' ? { weather: 'cloudy', cloudLv: 0.75 } : {}) : o.set, sim = s.mode === 'sim', mine = my.assists || {}, seat = +(Object.keys(o.who).find(k => o.who[k] === me) || 0), hour = s.tod === 'track' && F1.GenMenu ? F1.GenMenu.hourOf(my.track) : null;
    const assists = sim ? { stability: 0, gripMul: 1, damage: s.damage === 'full' ? 'full' : s.damage !== 'off' } : { abs: true, tc: 2, autoGear: true, steerAssist: 1, stability: 1, gripMul: 1.12, damage: s.damage === 'full' ? 'full' : false };
    assists.crash = s.damage === 'full' ? s.crash : 'std'; for (const k of sim ? [...OWN_AIDS, ...OWN_HELP] : OWN_HELP) if (mine[k] != null) assists[k] = mine[k];
    const c = {
      track: my.track, mode: s.mode, laps: s.laps, difficulty: s.difficulty, field: o.cars.length, team: o.cars[seat][0], driver: o.cars[seat][1], seed: o.seed,
      weather: s.weather, cloud: s.weather === 'sunny' ? 0 : s.weather === 'cloudy' ? s.cloudLv : null, rainLv: s.weather === 'rain' ? s.rainLv : 0.6, tod: s.tod !== 'track' ? s.tod : hour == null ? 'track' : hour,
      oneCar: s.same === 'on', safetyCar: s.safetyCar, mandatory: s.mandatory === 'on' && F1.NetSet.shows('mandatory', s), phys: 'v2', assists, grid: 1, gridOrder: null, adaptive: false, spectate: false, noGhost: true, ttArcade: false,
      net: { rn: o.rn, me, cars: o.cars, who: o.who, names: o.names, codes: o.codes, grid: o.grid, hold: o.hold },
    };
    for (const k of OWN) c[k] = my[k] == null || k === 'setup' && !sim ? null : my[k]; if (o.q && sim && (!c.compound || c.compound === 'auto')) c.compound = 'S';
    return c;
  };

  // ---------- the print ----------
  // (two sums of 32 bits: it is to find a difference, not to stop anybody from making one up)
  const sum = t => { let a = 2166136261, b = 5381; for (let i = 0; i < t.length; i++) { const c = t.charCodeAt(i); a = Math.imul(a ^ c, 16777619); b = Math.imul(b, 33) ^ c; } return (a >>> 0).toString(36) + (b >>> 0).toString(36); };
  // (keys in order, numbers to nine digits: a browser may work out a sine differently in its last digit)
  const plain = v => (typeof v === 'number' ? +v.toPrecision(9) : v == null || typeof v !== 'object' ? (typeof v === 'function' || v === undefined ? null : v) : Array.isArray(v) || ArrayBuffer.isView(v) ? Array.from(v, plain) : Object.fromEntries(Object.keys(v).sort().map(k => [k, plain(v[k])])));
  const all = v => sum(JSON.stringify(plain(v))), means = (a, n, k) => { const out = [], N = a.length; for (let i = 0; i < n; i++) { let s = 0, m = 0; for (let j = Math.floor(i * N / n); j < Math.floor((i + 1) * N / n); j++, m++) s += a[j]; out.push(+(s / Math.max(1, m)).toFixed(k)); } return out; };
  const learned = id => { const l = F1.Lines && F1.Lines[id], m = F1.Limits && F1.Limits[id]; return l || m ? { line: l || null, limits: m || null } : null; };
  P.learned = learned; P.sumOf = v => (v ? all(v) : '-');
  // What is compared, in this order, and what is said of a machine that has it differently. n: numbers, alike within so much
  const PARTS = {
    build: ['another version of the game'], set: ['different rules'], weather: ['different weather'], rain: ['different rain'], cloud: ['different clouds'], clock: ['a different time of day'], rules: ['different race settings'], safety: ['a different safety car rule'], damage: ['different damage'],
    grid: ['a different grid'], phys: ['different car physics'], start: ['different fuel or tyres at the start'], learned: ['a different racing line'], track: ['a different circuit', 0.03], line: ['a different racing line', 0.05], kerb: ['different kerbs', 0.0003], ai: ['different AI drivers'], plan: ['different AI drivers', 0.15],
    course: ['different changes in the weather', 0.5], air: ['a different temperature', 0.05], sc: ['a different safety car', 0.5],
  };
  P.PARTS = PARTS;
  P.of = race => {
    const c = race.cfg, tr = race.track, C = F1.Car, A = c.assists || {}, man = x => !!c.net && c.net.who[x.id] != null, ai = race.cars.filter(x => !man(x)), plan = race.profFor(F1.Data.TEAMS[0], 1);
    const G0 = {}; for (const t of C.TUNE) if (t.kind === 'g' && !/^px_g_(FFBK|SIN)_/.test(t.id)) G0[t.f] = C.getGlobal(t.f);
    return {
      weather: String(c.weather) + ' ' + race.wx.kind, rain: String(c.rainLv), cloud: String(c.cloud), clock: String(c.tod), rules: [race.mode, race.sim ? 1 : 0, race.laps, race.cars.length, c.seed, c.difficulty, race.adapt ? 1 : 0, race.mandatory ? 1 : 0, all(race.diff), all((c.net || {}).rules || 0), c.net && c.net.ghost ? 1 : 0].join(' '),
      safety: String(c.safetyCar), damage: String(A.damage) + ' ' + A.crash, grid: all(race.cars.map(x => [x.id, x.gridPos, x.team.idx, x.driver.num, man(x) ? 1 : 0])),
      // (every value the F7 panel can change is in here, and the AI drivers' cars as they stand; a player's own car differs by its setup)
      phys: all([c.phys, C.SPEC, G0, ai.map(x => x.spec), F1.Data.TEAMS.map(t => t.car || t.rating)]), start: all(race.cars.map(x => [x.fuel, x.fuelRate, x.wearRate, x.wheels.map(w => [w.temp, w.wear])])),
      ai: all(ai.map(x => [x.compound.id || x.tyreHist[0], x.basePace, x.profPace, x.assist, x.stratBias])),
      learned: P.sumOf(learned(tr.id)), track: [tr.N, tr.L, tr.refLap, tr.rubber ? means(tr.rubber, 1, 3)[0] : 0, tr.marbK || 0, (tr.tyreShift || 0)].map(v => +(+v).toFixed(3)),
      line: means(tr.line.off, 24, 3), kerb: tr.kerbH ? means(tr.kerbH, 12, 5) : [], plan: means(plan, 24, 2),
      course: race.wx.key.flat().map(v => +v.toFixed(2)), air: [race.cars[0].ambient == null ? 32 : race.cars[0].ambient, race.rain, race.wet].map(v => +v.toFixed(3)), sc: [race.sc && race.sc.at ? +race.sc.at.toFixed(1) : 0],
    };
  };
  const NUMS = is.list(0, 60, is.num(-1e7, 1e7)), TEXT = is.text(120);
  P.fits = q => { if (!is.obj({ build: TEXT, set: TEXT })(q)) return false; const K = Object.keys(q); return K.length <= 30 && K.every(k => Object.prototype.hasOwnProperty.call(PARTS, k) && (PARTS[k].length > 1 ? NUMS : TEXT)(q[k])); };
  // the first part in which they differ, '' when they are the same
  P.differs = (a, b) => {
    for (const k in PARTS) {
      const x = a[k], y = b[k], tol = PARTS[k][1]; if (x === undefined && y === undefined) continue; if (x === undefined || y === undefined) return k;
      if (!tol) { if (x !== y) return k; } else if (x.length !== y.length || x.some((v, i) => !(Math.abs(v - y[i]) <= tol))) return k;
    }
    return '';
  };
  P.say = (name, part) => `${name}\u2019s game has ${(PARTS[part] || ['different settings'])[0]}.`;
  // ---------- the circuit as the host's AI drivers have learned it ----------
  // What may come from a stranger: so many numbers for so long a circuit, and the line on the road or a kerb beside it
  const GRIP = is.or(is.nil, is.list(1, 9000, is.num(0.2, 3))), LIMITS = { sim: GRIP, arcade: GRIP, simB: GRIP, simOn: is.or(is.nil, is.list(0, 900, is.num(0, 1e5))), simLap: is.or(is.nil, is.num(10, 3000)), felt: is.or(is.nil, is.bool, is.num(0, 1e4)) };
  const DATA = is.obj({ line: is.or(is.nil, is.list(50, 20000, is.num(-40, 40))), limits: is.or(is.nil, x => is.obj(LIMITS)(x) && Object.keys(x).every(k => Object.prototype.hasOwnProperty.call(LIMITS, k))) });
  P.data = v => DATA(v) && Object.keys(v).length === 2;
  // (held against the circuit itself, once it stands)
  P.onRoad = (tr, v) => {
    const N = tr.N, S = (F1.Lines && F1.Lines.stride) || 2, S2 = (F1.Limits && F1.Limits.stride) || 5, near = (a, n) => Math.abs(a.length - n) <= 1; if (!v) return true;
    if (v.line) { if (!near(v.line, Math.ceil(N / S))) return false; for (let i = 0; i < v.line.length; i++) if (Math.abs(v.line[i]) > tr.hwA[Math.min(N - 1, i * S)] + 1.5) return false; }
    for (const k of ['sim', 'arcade', 'simB']) if (v.limits && v.limits[k] && !near(v.limits[k], Math.ceil(N / S2))) return false; return true;
  };
  // one circuit at a time: the host's in the place of this player's own, which comes back with drop()
  let held = null; const put = (id, v) => {
    F1.Lines = F1.Lines || { stride: 2 }; F1.Limits = F1.Limits || { stride: 5 };
    if (v && v.line) F1.Lines[id] = v.line; else delete F1.Lines[id]; if (v && v.limits) F1.Limits[id] = v.limits; else delete F1.Limits[id]; if (F1.Race.forgetTrack) F1.Race.forgetTrack(id);
  };
  Object.defineProperty(P, 'held', { get: () => (held ? held.id : null) });
  P.hold = (id, v) => { if (held && held.id !== id) P.drop(); if (P.sumOf(learned(id)) === P.sumOf(v)) return false; if (!held) held = { id, own: learned(id) }; put(id, v); return true; };
  P.drop = () => { if (!held) return; const h = held; held = null; put(h.id, h.own); };

  // ---------- in the room (ses: js/net.js) ----------
  const PIECE = 12000, wait = ms => new Promise(ok => setTimeout(ok, ms));
  // the host tells with the circuit which line its drivers have: '' not known yet (they are learning), '-' none of their own
  P.known = ses => { const T = ses.track; if (!ses.host || !T) return; const v = P.sumOf(learned(T.id)); if (T.line !== v) { T.line = v; ses.tell(); } };
  // and gives it to whoever asks, three times for a circuit at most
  P.give = (ses, p, n) => {
    const T = ses.track; if (!T || T.n !== n || !T.line || !p.d) return; if (p.gaveN !== n) { p.gaveN = n; p.gave = 0; } if (p.gave++ >= 3) return;
    const t = JSON.stringify(learned(T.id) || { line: null, limits: null }), of = Math.ceil(t.length / PIECE); if (of <= 30) for (let k = 0; k < of; k++) p.d.event(['line', n, k, of, t.slice(k * PIECE, (k + 1) * PIECE)]);
  };
  // a guest: a piece of it has come
  P.piece = (ses, n, k, of, t) => {
    const w = ses.lineW; if (!w || w.n !== n || k >= of || w.of && w.of !== of) return; w.of = of; w.got[k] = t; for (let i = 0; i < of; i++) if (w.got[i] == null) return;
    let v = null; try { v = JSON.parse(w.got.join('')); } catch (e) { /* none then */ } ses.lineW = null; w.ok(v && P.data(v) && P.sumOf(v) === ses.track.line ? v : null);
  };
  // the host's line in the place of one's own: true when that changed something (the circuit is to be built again then)
  P.take = async (ses, n) => {
    const T = ses.track, id = ses.local, on = () => ses.track && ses.track.n === n && !ses.over; if (!T || !id || !T.line) return false;
    if (P.held !== id && F1.LearnJob) F1.LearnJob.restore(id); // (what this player's own have learned before: it may be the same)
    if (P.sumOf(learned(id)) === T.line) return false; if (T.line === '-') return P.hold(id, null);
    const v = await new Promise(ok => { const w = ses.lineW = { n, got: [], of: 0, ok }; ses.link.event(['line', n]); setTimeout(() => { if (ses.lineW === w) { ses.lineW = null; ok(null); } }, 20000); });
    return !!v && on() && ses.local === id && P.onRoad(F1.Race.getTrack(id), v) && P.hold(id, v);
  };
  // the guest's circuit and its world are built (prep) while the host's drivers may still be learning, and once more if their line is another
  P.ready = async (ses, n, prep) => {
    const on = () => ses.track && ses.track.n === n && !ses.over && ses.state === 'lobby';
    for (let built = false; on();) { if (ses.track.line) { const other = await P.take(ses, n); if (on() && (other || !built)) await prep(); return; } if (!built) { await prep(); built = true; } else await wait(200); }
  };

  // ---------- before the race starts ----------
  const setOf = o => P.sumOf([o.set, o.cars, o.who, o.grid, o.hold, o.seed]);
  // the race stands on this machine (link: its own thread, which has printed its own copy, the one that will run)
  P.print = (build, o, race, link) => Object.assign({ build: build.slice(0, 80), set: setOf(o) }, link && link.print || P.of(race));
  // The host holds every print against its own. One that differs: that machine takes the host's values and builds its race
  // again. Differs it still: the race does not start, and the lobby says whose game has what. The host can start again all
  // the same (ses.anyway); then everybody is told so as the race begins
  P.loaded = (ses, p, q) => { if (p.racing || p.watching) { p.print = q; P.judge(ses); } };
  P.judge = ses => {
    const R = ses.race; if (!ses.host || !R || !R.print) return;
    for (const p of [...ses.players.values()]) {
      if (!p.d || !p.print || p.loaded) continue; const d = P.differs(R.print, p.print); p.print = null;
      if (d && p.redo !== ses.rn) { p.redo = ses.rn; R.redoAt = performance.now(); P.known(ses); if (!p.watching) p.gaveN = 0; console.warn(`net: ${p.name} has another race (${d}), it is built again`); p.d.event(['again', p.watching ? Object.assign({}, R.o, { watch: 1 }) : R.o, ses.track.line || '-']); continue; }
      if (d) ses.odd.set(p.id, d); else ses.odd.delete(p.id);
      if (d && !ses.anyway && !p.watching) { ses.said = P.say(p.name, d); for (const g of ses.players.values()) if (g.d && g.racing) g.d.event(['odd', ses.rn]); R.stop('odd'); return; }
      p.loaded = true;
    }
    ses.go(); ses.tell();
  };
  // a guest: the host's race again, with nothing of what was here
  P.again = async (ses, o, sum) => {
    const R = ses.race; if (!R || R.t0 || o.rn !== ses.rn || ses.redo === o.rn || !ses.track) return; ses.redo = o.rn;
    R.shut(); F1.Game.launchStop(); ses.race = null; ses.track.line = sum; P.drop(); if (F1.Race.forgetTrack) F1.Race.forgetTrack(ses.local);
    await P.take(ses, ses.track.n); if (!ses.over && !ses.race && ses.rn === o.rn) ses.started(o);
  };
  P.oddOf = ses => [...ses.odd].filter(([id]) => ses.players.has(id)).map(([id, k]) => ({ id, name: ses.players.get(id).name, text: P.say(ses.players.get(id).name, k) }));

  // ---------- what every player may choose, for the lobby ----------
  // (bits: own car setup, ABS, traction control, automatic gearbox, steering limiter, brake help, steering help)
  P.kit = () => { const R = (F1.Game && F1.Game.raceDefaults) || {}; return (R.setupOn ? 1 : 0) | (R.absL > 0 ? 2 : 0) | (R.tcL > 0 ? 4 : 0) | (R.autoGear ? 8 : 0) | (R.steerAssist ? 16 : 0) | (R.brakeHelp ? 32 : 0) | (R.steerHelp ? 64 : 0); };
  const AIDS = ['ABS', 'Traction control', 'Automatic gearbox', 'Steering limiter', 'Brake help', 'Steering help'];
  // (in arcade the car has the same aids for everybody, and no setup)
  P.kitOf = (n, mode) => { const sim = mode === 'sim'; return { setup: sim && n & 1 ? 1 : 0, aids: AIDS.filter((_, i) => (sim || i > 3) && n & 2 << i) }; };
})(typeof window !== 'undefined' ? window : globalThis);
