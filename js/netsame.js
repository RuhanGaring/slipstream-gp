// Multiplayer: the same race on every machine, the part that runs on the page (docs/multiplayer.md):
//  cfg:  the race is built from the session's settings and fixed values alone. Of a player's own settings only what is on
//        the lists below comes in: the car's setup, the tyre at the start, driving aids
//  line: the racing line and grip the host's AI drivers have learned on the circuit. They decide where the road rubbers
//        in and dries, how high the kerbs are and how long the race takes, so the guests race on the host's, for as long as
//        they are in the room. It is never stored
//  room: the prints of all machines (js/netprint.js) are compared before the race starts
// Loaded with the other files of multiplayer; nothing of it is used without a session.
(function (G) {
  'use strict';
  const F1 = G.F1, P = F1.NetPrint;
  if (!P) return;
  const S = F1.NetSame = {}, { learned } = P;

  // ---------- the race out of the session ----------
  const OWN_AIDS = ['abs', 'tc', 'absL', 'tcL', 'autoGear', 'steerAssist'], OWN_HELP = ['brakeHelp', 'steerHelp'], OWN = ['compound', 'setup'];
  // o: the start message; my: the settings as this player's own race would have them (js/game.js cfgFromFlow)
  // (o.q: the qualifying before the race. On a dry road, as alone, and on soft tyres unless one was chosen; no safety car)
  S.cfg = (o, me, my) => {
    const s = o.q ? Object.assign({}, o.set, { safetyCar: 'off', mandatory: 'off' }, o.set.weather === 'rain' || o.set.weather === 'mixed' ? { weather: 'cloudy', cloudLv: 0.75 } : {}) : o.set, sim = s.mode === 'sim', mine = my.assists || {}, seat = +(Object.keys(o.who).find(k => o.who[k] === me) || 0), hour = s.tod === 'track' && F1.GenMenu ? F1.GenMenu.hourOf(my.track) : null;
    const assists = sim ? { stability: 0, gripMul: 1, damage: s.damage === 'full' ? 'full' : s.damage !== 'off' } : { abs: true, tc: 2, autoGear: true, steerAssist: 1, stability: 1, gripMul: 1.12, damage: s.damage === 'full' ? 'full' : false };
    assists.crash = s.damage === 'full' ? s.crash : 'std'; for (const k of sim ? [...OWN_AIDS, ...OWN_HELP] : OWN_HELP) if (mine[k] != null) assists[k] = mine[k];
    const c = {
      track: my.track, mode: s.mode, laps: s.time && F1.NetSet.shows('time', s) && !o.q ? F1.NetRules.laps(F1.Race.getTrack(my.track).L, s.time * 60) : s.laps, difficulty: s.difficulty, field: o.cars.length, team: o.cars[seat][0], driver: o.cars[seat][1], seed: o.seed,
      weather: s.weather, cloud: s.weather === 'sunny' ? 0 : s.weather === 'cloudy' ? s.cloudLv : null, rainLv: s.weather === 'rain' ? s.rainLv : 0.6, tod: s.tod !== 'track' ? s.tod : hour == null ? 'track' : hour,
      oneCar: s.same === 'on', limits: s.limits === 'strict' ? 1 : s.limits === 'off' ? -1 : 0, wearK: s.wear || 1, safetyCar: s.safetyCar, collisions: s.mode === 'sim' && !o.q ? s.collisions : 'off', mandatory: s.mandatory === 'on' && F1.NetSet.shows('mandatory', s), phys: F1.Car.DEFAULT_PHYSICS, assists, grid: 1, gridOrder: null, adaptive: false, spectate: false, noGhost: true, ttArcade: false,
      net: { rn: o.rn, me, cars: o.cars, who: o.who, names: o.names, codes: o.codes, grid: o.grid, hold: o.hold, wait: 1 },
    };
    for (const k of OWN) c[k] = my[k] == null || k === 'setup' && !sim ? null : my[k]; F1.NetRules.strip(assists, s.aids); if (o.q && sim && (!c.compound || c.compound === 'auto')) c.compound = 'S';
    return c;
  };

  // ---------- the host's racing line in the place of one's own ----------
  // one circuit at a time: the host's in the place of this player's own, which comes back with drop()
  // (js/learnjob.js leaves a circuit alone that is held here)
  const mark = id => { if (F1.LearnJob) F1.LearnJob.hold(id); };
  let held = null; const put = (id, v) => {
    F1.Lines = F1.Lines || { stride: 2 }; F1.Limits = F1.Limits || { stride: 5 };
    if (v && v.line) F1.Lines[id] = v.line; else delete F1.Lines[id]; if (v && v.limits) F1.Limits[id] = v.limits; else delete F1.Limits[id]; if (F1.Race.forgetTrack) F1.Race.forgetTrack(id);
  };
  Object.defineProperty(S, 'held', { get: () => (held ? held.id : null) });
  S.hold = (id, v) => { if (held && held.id !== id) S.drop(); if (P.sumOf(learned(id)) === P.sumOf(v)) return false; if (!held) { held = { id, own: learned(id) }; mark(id); } put(id, v); return true; };
  S.drop = () => { if (!held) return; const h = held; held = null; mark(null); put(h.id, h.own); };

  // ---------- in the room (ses: js/net.js) ----------
  const PIECE = 12000, wait = F1.U.wait; // (runs on in a hidden page)
  // the host tells with the circuit which line its drivers have: '' not known yet (they are learning), '-' none of their own
  S.known = ses => { const T = ses.track; if (!ses.host || !T) return; const v = P.sumOf(learned(T.id)); if (T.line !== v) { T.line = v; ses.tell(); } };
  // and gives it to whoever asks, three times for a circuit at most
  S.give = (ses, p, n) => {
    const T = ses.track; if (!T || T.n !== n || !T.line || !p.d) return; if (p.gaveN !== n) { p.gaveN = n; p.gave = 0; } if (p.gave++ >= 3) return;
    const t = JSON.stringify(learned(T.id) || { line: null, limits: null }), of = Math.ceil(t.length / PIECE); if (of <= 30) for (let k = 0; k < of; k++) p.d.event(['line', n, k, of, t.slice(k * PIECE, (k + 1) * PIECE)]);
  };
  // a guest: a piece of it has come
  S.piece = (ses, n, k, of, t) => {
    const w = ses.lineW; if (!w || w.n !== n || k >= of || w.of && w.of !== of) return; w.of = of; w.got[k] = t; for (let i = 0; i < of; i++) if (w.got[i] == null) return;
    let v = null; try { v = JSON.parse(w.got.join('')); } catch (e) { /* none then */ } ses.lineW = null; w.ok(v && P.data(v) && P.sumOf(v) === ses.track.line ? v : null);
  };
  // the host's line in the place of one's own: true when that changed something (the circuit is to be built again then)
  S.take = async (ses, n) => {
    const T = ses.track, id = ses.local, on = () => ses.track && ses.track.n === n && !ses.over; if (!T || !id || !T.line) return false;
    if (S.held !== id && F1.LearnJob) F1.LearnJob.restore(id); // (what this player's own have learned before: it may be the same)
    if (P.sumOf(learned(id)) === T.line) return false; if (T.line === '-') return S.hold(id, null);
    const v = await new Promise(ok => { const w = ses.lineW = { n, got: [], of: 0, ok }; ses.link.event(['line', n]); setTimeout(() => { if (ses.lineW === w) { ses.lineW = null; ok(null); } }, 20000); });
    return !!v && on() && ses.local === id && P.onRoad(F1.Race.getTrack(id), v) && S.hold(id, v);
  };
  // the guest's circuit and its world are built (prep) while the host's drivers may still be learning, and once more if their line is another
  S.ready = async (ses, n, prep) => {
    const on = () => ses.track && ses.track.n === n && !ses.over && ses.state === 'lobby';
    for (let built = false; on();) { if (ses.track.line) { const other = await S.take(ses, n); if (on() && (other || !built)) await prep(); return; } if (!built) { await prep(); built = true; } else await wait(200); }
  };

  // ---------- before the race starts ----------
  const setOf = o => P.sumOf([o.set, o.cars, o.who, o.grid, o.hold, o.seed]);
  // the race stands on this machine (link: its own thread, which has printed its own copy, the one that will run)
  S.print = (build, o, race, link) => Object.assign({ build: build.slice(0, 80), set: setOf(o) }, link && link.print || P.of(race));
  // The host holds every print against its own. One that differs: that machine takes the host's values and builds its race
  // again. Differs it still: the race does not start, and the lobby says whose game has what. The host can start again all
  // the same (ses.anyway); then everybody is told so as the race begins
  S.loaded = (ses, p, q) => { if (p.racing || p.watching) { p.print = q; S.judge(ses); } };
  S.judge = ses => {
    const R = ses.race; if (!ses.host || !R || !R.print) return;
    for (const p of [...ses.players.values()]) {
      if (!p.d || !p.print || p.loaded) continue; const d = P.differs(R.print, p.print); p.print = null;
      if (d && p.redo !== ses.rn) { p.redo = ses.rn; R.redoAt = performance.now(); S.known(ses); if (!p.watching) p.gaveN = 0; console.warn(`net: ${p.name} has another race (${d}), it is built again`); p.d.event(['again', p.watching ? Object.assign({}, R.o, { watch: 1, grid: R.grid0 || R.o.grid }) : R.o, ses.track.line || '-']); continue; }
      if (d) ses.odd.set(p.id, d); else ses.odd.delete(p.id);
      if (d && !ses.anyway && !p.watching) { ses.said = P.say(p.name, d); for (const g of ses.players.values()) if (g.d && g.racing) g.d.event(['odd', ses.rn]); R.stop('odd'); return; }
      p.loaded = true;
    }
    ses.go(); ses.tell();
  };
  // a guest: the host's race again, with nothing of what was here
  S.again = async (ses, o, sum) => {
    const R = ses.race; if (!R || R.t0 || o.rn !== ses.rn || ses.redo === o.rn || !ses.track) return; ses.redo = o.rn;
    R.shut(); F1.Game.launchStop(); ses.race = null; ses.track.line = sum; S.drop(); if (F1.Race.forgetTrack) F1.Race.forgetTrack(ses.local);
    await S.take(ses, ses.track.n); if (!ses.over && !ses.race && ses.rn === o.rn) ses.started(o);
  };
  S.oddOf = ses => [...ses.odd].filter(([id]) => ses.players.has(id)).map(([id, k]) => ({ id, name: ses.players.get(id).name, text: P.say(ses.players.get(id).name, k) }));

  // ---------- what every player may choose, for the lobby ----------
  // (bits: own car setup, ABS, traction control, automatic gearbox, steering limiter, brake help, steering help)
  S.kit = () => { const R = (F1.Game && F1.Game.raceDefaults) || {}; return (R.setupOn ? 1 : 0) | (R.absL > 0 ? 2 : 0) | (R.tcL > 0 ? 4 : 0) | (R.autoGear ? 8 : 0) | (R.steerAssist ? 16 : 0) | (R.brakeHelp ? 32 : 0) | (R.steerHelp ? 64 : 0); };
  const AIDS = ['ABS', 'Traction control', 'Automatic gearbox', 'Steering limiter', 'Brake help', 'Steering help'];
  // (in arcade the car has the same aids for everybody, and no setup)
  // (how: the room's rule for aids; what it does not allow is not told)
  S.kitOf = (n, mode, how) => { const sim = mode === 'sim'; return { setup: sim && n & 1 ? 1 : 0, aids: how === 'none' ? [] : AIDS.filter((_, i) => (sim || i > 3) && (how !== 'some' || i < 4) && n & 2 << i) }; };
})(typeof window !== 'undefined' ? window : globalThis);
