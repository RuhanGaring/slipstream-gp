// The same race on every machine, whatever its player has set for races of their own (js/netprint.js). Three machines whose
// own settings differ in every value there is: raceDefaults and the graphics settings read out of js/game.js, so that a new
// one is in here by itself, the F7 panel's physics values, and a racing line of their own. Their races must have the same
// print, and run to the same result.
//   node tools/printtest.js [name ...]     (no name: all; LIST=1 lists them)
const fs = require('fs'), path = require('path'), { F1, World, TRACK, table } = require('./nettest'), C = F1.Car, U = F1.U, src = f => fs.readFileSync(path.join(__dirname, '../js', f), 'utf8').replace(/\r/g, '');
for (const f of ['netset.js', 'netrules.js', 'netprint.js', 'netsame.js']) require('vm').runInThisContext(src(f), { filename: f }); const P = F1.NetPrint, S = JSON.stringify;
let failed = 0; const say = (ok, name, text) => { if (!ok) failed++; console.log((ok ? 'ok   ' : 'FAIL ') + name.padEnd(12) + text); };

// ---------- a player's own settings, out of the game's own code ----------
const G = src('game.js'), UI = src('ui.js'), cutOut = (from, to) => { const a = G.indexOf(from), b = G.indexOf(to, a); if (a < 0 || b < 0) throw new Error('js/game.js has no "' + from + '" any more'); return G.slice(a, b + to.length); };
const RACE_CFG = ['wxCfg', 'startTyre', 'cfgFromFlow'].map(name => cutOut(`  function ${name}(`, '\n  }\n')).join('');
const make = new Function('Game', 'Tracks', 'F1', 'trackHour', cutOut('  const isTrial = ', ';\n') + RACE_CFG + 'return cfgFromFlow;');
const KEYS = new Set([...RACE_CFG.matchAll(/\bR\.(\w+)/g), ...UI.matchAll(/\bR\.(\w+) = v/g), ...cutOut("raceDefaults: kept('slip_race', {", '}').matchAll(/(\w+):/g)].map(m => m[1])); KEYS.delete('assign'); KEYS.delete('raceDefaults');
const ODD = { weather: ['rain', 'heavy', 'mixed', 'sunny'], tod: [5.5, 12, 23], safetyCar: ['always', 'on', 'off'], damage: ['full', false, true], damageArcade: ['full', 'off'], crash: ['beam', 'std'], compound: ['S', 'H', 'W'], roomTyre: ['S', 'M', 'I'], absL: [0, 3, 10], tcL: [0, 3, 10], difficulty: [0, 4, 5], laps: [50, 7, 1], grid: ['back', 1, 'random'], field: [2, 20, 5], collisions: ['off', 'strict'] }, ANY = [0, 1, 2, true, false, 0.2, 0.9, 'x', null, 40];
function player(seed) {
  const r = U.rng(seed), one = a => a[Math.floor(r() * a.length)], R = {}; for (const k of KEYS) R[k] = one(ODD[k] || ANY);
  const D = Object.fromEntries(C.TUNE.map(t => [t.id, t.def])), V = Object.fromEntries(C.TUNE.map(t => [t.id, t.min + r() * (t.max - t.min)])); D.physPower = 1; V.physPower = 0.8 + r();
  const L = F1.Lines[TRACK] || Array(Math.ceil(F1.Race.getTrack(TRACK).N / 2)).fill(0), M = F1.Limits[TRACK], line = L.map((v, i) => +(v * (0.6 + r() * 0.01)).toFixed(2)), limits = M && Object.assign({}, M, { sim: M.sim.map(v => +(v * (0.9 + 0.1 * r())).toFixed(3)) });
  return { R, D, V, line, limits, Game: { raceDefaults: R, settings: { gfx: { physModel: one(['classic', 'v2']), physLod: true, physLodDist: 20 } }, flow: { kind: one(['champ', 'race']), team: 5, driver: 1 }, carSetup: () => ({ wingF: 11, wingR: 1 }) } };
}
// what the machine of player q makes of the start message o, as js/game.js does it
const own = (q, o, set) => make(q.Game, F1.Tracks, F1, () => 'track')({ track: TRACK, mode: set.mode, over: {} });
const put = q => { F1.NetSame.drop(); F1.Lines[TRACK] = q.line; if (q.limits) F1.Limits[TRACK] = q.limits; F1.Race.forgetTrack(TRACK); C.applyTuneAll(null, q.V, q.D, 'all'); };
const HOME = { line: F1.Lines[TRACK], limits: F1.Limits[TRACK] }, reset = () => { F1.NetSame.drop(); if (HOME.line) F1.Lines[TRACK] = HOME.line; else delete F1.Lines[TRACK]; if (HOME.limits) F1.Limits[TRACK] = HOME.limits; F1.Race.forgetTrack(TRACK); const D = Object.fromEntries(C.TUNE.map(t => [t.id, t.def])); C.tuneState.net = false; C.applyTuneAll(null, D, D, 'player'); };
const SET = { mode: 'sim', laps: 2, field: 8, difficulty: 3, front: 'middle', weather: 'dry', safetyCar: 'off', damage: 'on', tod: 'track', champ: 0, help: 'off', kind: 'race', mins: 5, cloudLv: 0.75, rainLv: 0.6, mandatory: 'off', crash: 'std' };
const start = (set, n = 3) => { const cars = []; F1.Data.TEAMS.forEach((t, i) => cars.push([i, 0], [i, 1])); cars.length = set.field; const who = {}, names = {}, codes = {}; for (let i = 0; i < n; i++) { who[i] = i; names[i] = 'Player ' + (i + 1); codes[i] = 'PL' + 'ABC'[i]; } return { rn: 1, cars, who, names, codes, grid: cars.map((_, i) => (i + 3) % cars.length), hold: 1, seed: 77, track: TRACK, set }; };
// anything the race itself reads from the page's game or the browser's storage while it is made and runs
const reads = new Set(), spy = name => new Proxy({}, { get: (t, k) => { if (typeof k === 'string') reads.add(name + '.' + k); return undefined; } });

const T = {};
T.print = () => {
  const bad = []; let n = 0; const G0 = F1.Game, L0 = globalThis.localStorage; F1.Game = spy('Game'); Object.defineProperty(globalThis, 'localStorage', { value: spy('localStorage'), configurable: true, writable: true });
  for (const more of [{}, { weather: 'rain' }, { weather: 'mixed' }, { weather: 'rain', rainLv: 1, damage: 'full', crash: 'beam', laps: 5, mandatory: 'on', safetyCar: 'always' }, { weather: 'cloudy', cloudLv: 0.25, tod: 18.5, safetyCar: 'on', laps: 5 }, { mode: 'arcade', weather: 'sunny', damage: 'full' }, { mode: 'arcade', damage: 'off', difficulty: 0 }]) {
    const set = Object.assign({}, SET, more), o = start(set), Q = [1, 2, 3].map(k => player(k * 7 + n)), host = { line: Q[0].line, limits: Q[0].limits || null }; let first = null;
    Q.forEach((q, m) => {
      const c = own(q, o, set); put(q); if (m) { F1.NetSame.hold(TRACK, host); } const race = F1.Race.create(F1.NetSame.cfg(o, m, c)); for (let i = 0; i < 480; i++) F1.Race.step(race, 1 / 240); const again = F1.Race.create(F1.NetSame.cfg(o, m, c)), p = P.of(again); n++;
      if (!P.fits(Object.assign({ build: 'x', set: 'x' }, p))) bad.push('the print does not fit its own table'); if (!first) first = p; else { const d = P.differs(first, p); if (d) bad.push(`${S(more)}, machine ${m}: ${d}: ${S(first[d])} / ${S(p[d])}`); if (S(first) !== S(p)) bad.push('not to the last digit: ' + Object.keys(p).filter(k => S(p[k]) !== S(first[k]))); }
      if (m) { F1.NetSame.drop(); if (F1.Lines[TRACK] !== q.line) bad.push('the guest\'s own line is not back'); }
    });
  }
  F1.Game = G0; Object.defineProperty(globalThis, 'localStorage', { value: L0, configurable: true, writable: true }); reset(); if (reads.size) bad.push('the race reads the page\'s own settings: ' + [...reads]);
  say(!bad.length, 'print', bad.length ? bad.slice(0, 6).join('; ') : `${n} races with ${KEYS.size} settings, ${C.TUNE.length} physics values and the line of three players all different: the same print in dry, rain, changing weather, arcade; the race reads nothing else of the page`);
};
// one thing changed: it is found, and called by its name
T.finds = () => {
  const o = start(SET), base = () => F1.NetSame.cfg(o, 1, {}), of = (f, g) => { const c = base(); if (f) f(c); const race = F1.Race.create(c); if (g) g(race); return P.of(race); }, a = of(), bad = [], seen = [];
  const tries = [['rain', c => { c.rainLv = 0.9; }], ['weather', c => { c.weather = 'mixed'; }], ['cloud', c => { c.cloud = 0.2; }], ['clock', c => { c.tod = 12; }], ['rules', c => { c.laps = 3; }], ['rules', c => { c.seed = 5; }], ['rules', c => { c.collisions = 'strict'; }], ['rules', c => { c.difficulty = 1; }], ['safety', c => { c.safetyCar = 'on'; }], ['damage', c => { c.assists.crash = 'beam'; }], ['damage', c => { c.assists.damage = 'full'; }], ['phys', c => { c.phys = 'classic'; }],
    ['phys', null, r => { C.setGlobal('GRAV', 9.7); }], ['phys', null, r => { r.cars[5].spec.power *= 1.01; }], ['start', null, r => { r.cars[1].fuel += 1; }], ['start', null, r => { r.cars[4].wheels[0].temp = 90; }], ['start', null, r => { r.cars[4].wearRate = 2; }], ['grid', c => { c.net.grid = c.net.grid.slice().reverse(); }], ['ai', null, r => { r.cars[6].basePace *= 1.01; }], ['course', null, r => { r.wx.key = [[0, 0], [60, 0.5]]; }], ['air', null, r => { r.rain = 0.1; }], ['track', null, r => { r.track = Object.assign({}, r.track, { refLap: r.track.refLap + 1 }); }]];
  for (const [want, f, g] of tries) { const d = P.differs(a, of(f, g)); C.setGlobal('GRAV', 9.81); seen.push(d); if (d !== want) bad.push(`${want} was called ${d || 'the same'}`); }
  { const v = JSON.parse(S(HOME)), c = base(); v.line = v.line.map(x => +(x * 0.9).toFixed(2)); F1.NetSame.hold(TRACK, v); const b = P.of(F1.Race.create(c)); F1.NetSame.drop(); if (P.differs(a, b) !== 'learned') bad.push('another line was called ' + P.differs(a, b)); if (P.differs(a, of())) bad.push('not back to its own'); }
  // the last digit of a sine is no difference
  { const b = JSON.parse(S(a)); for (const k in b) if (Array.isArray(b[k])) b[k] = b[k].map(v => v * (1 + 1e-9)); if (P.differs(a, b)) bad.push('a last digit was called ' + P.differs(a, b)); }
  say(!bad.length, 'finds', bad.length ? bad.join('; ') : `${tries.length + 1} single changes, each found and named`); reset();
};
// a line from a stranger: only what can be one
T.line = () => {
  const tr = F1.Race.getTrack(TRACK), good = { line: F1.Lines[TRACK], limits: F1.Limits[TRACK] || null }, ok = v => P.data(v) && P.onRoad(tr, v), bad = [], w = (f, v = JSON.parse(S(good))) => { f(v); return v; }; if (!ok(good)) bad.push('the real one is refused');
  const no = [null, [], {}, 'x', w(v => { v.line[5] = 30; }), w(v => { v.line[5] = 1e9; }), w(v => { v.line[5] = '1'; }), w(v => { v.line[5] = null; }), w(v => { v.line.length -= 40; }), w(v => { v.line.push(...v.line); }), w(v => { v.x = 1; }), w(v => { v.limits = 7; }), w(v => { v.limits = { sim: [1, 'a'] }; }), w(v => { v.limits = { sim: Array(700).fill(9) }; }), w(v => { v.limits = { other: 1 }; }), w(v => { v.limits = { sim: [1, 1, 1] }; }), JSON.parse('{"line":null,"limits":{"__proto__":{"sim":1}}}')];
  no.forEach((v, i) => { let r = false; try { r = !!ok(v); } catch (e) { r = 'threw ' + e.message; } if (r) bad.push(`false line ${i} taken: ${r} ${(S(v) || '').slice(0, 60)}`); });
  say(!bad.length, 'line', bad.length ? bad.join('; ') : `the real one is taken, ${no.length} false ones are not; ${(S(good).length / 1024).toFixed(0)} kB for ${(tr.L / 1000).toFixed(1)} km`);
};
// and the races run to the same end
T.run = () => {
  for (const more of [{ weather: 'rain', laps: 1 }, { weather: 'mixed', laps: 2, safetyCar: 'on' }]) {
    const set = Object.assign({}, SET, more), o = start(set), Q = [11, 12, 13].map(player), host = { line: Q[0].line, limits: Q[0].limits || null }, track = [];
    const w = new World({ players: 3, field: set.field, laps: set.laps, net: { D: 40, J: 15, loss: 0.02 }, cfg: (m, c) => { const mine = own(Q[m], o, set); put(Q[m]); if (m) F1.NetSame.hold(TRACK, host); for (const k of Object.keys(c)) delete c[k]; Object.assign(c, F1.NetSame.cfg(o, m, mine)); } });
    const p = w.M.map(A => P.of(A.race)), d = p.map(q => P.differs(p[0], q)), wet = [new Map(), new Map(), new Map()], step = F1.Race.step;
    // (looked at after the same step of the race on each machine, once a second, to the last digit)
    F1.Race.step = (r, dt) => { step(r, dt); const n = Math.round(r.time * 240); if (n % 240 === 0) { const A = w.M.findIndex(M => M.race === r); if (A >= 0) wet[A].set(n, [r.rain, r.wet]); } };
    try { w.run(W => W.M.every(A => A.race.done)); } finally { F1.Race.step = step; }
    const tb = w.M.map(A => table(A.race)), at = [...wet[0].keys()].filter(n => wet.every(x => x.has(n))), off = Math.max(...at.map(n => Math.max(...wet.map(x => Math.abs(x.get(n)[0] - wet[0].get(n)[0]))))), offWet = Math.max(...at.map(n => Math.max(...wet.map(x => Math.abs(x.get(n)[1] - wet[0].get(n)[1]))))), same = at.length > 60 && off === 0;
    say(!w.timeout && !d.some(Boolean) && tb.every(t => t === tb[0]) && same && w.M.every(A => !A.net.bad), 'run', `${more.weather}, ${set.laps} lap${set.laps > 1 ? 's' : ''}, three players with settings of their own: prints ${d.some(Boolean) ? 'DIFFER ' + d : 'the same'}, results ${tb.every(t => t === tb[0]) ? 'the same' : 'DIFFER'}, rain at ${at.length} equal steps of the race: ${same ? 'the same to the last digit' : 'at most ' + off + ' apart'}, water on the road at most ${offWet} apart (rain ${[...new Set([...wet[0].values()].map(v => v[0].toFixed(1)))].join(' ')})`);
    if (tb.some(t => t !== tb[0])) tb.forEach(t => console.log('      ' + t)); reset();
  }
};
const names = process.argv.slice(2); if (process.env.LIST) console.log(Object.keys(T).join(' ')); else { for (const k of names.length ? names : Object.keys(T)) { const t0 = Date.now(); try { T[k](); } catch (e) { say(false, k, e.stack); } console.log(`      (${((Date.now() - t0) / 1000).toFixed(1)} s)`); } process.exitCode = failed ? 1 : 0; }
