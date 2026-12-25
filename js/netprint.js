// Multiplayer: a print of everything that decides how a race drives, read from the finished race where it runs, the race's
// own thread included (docs/multiplayer.md). Every machine sends its own when it has loaded; the host holds it against its
// own before the race may start (js/netsame.js). Also here: what may be taken over as the host's racing line.
// Loaded with the other files of multiplayer; nothing of it is used without a session.
(function simModule(G) {
  'use strict';
  (G.F1simMods = G.F1simMods || []).push(simModule); // (the race's own thread prints its race itself)
  const F1 = G.F1, NS = F1.NetSim;
  if (!NS) return;
  const { is } = NS, P = F1.NetPrint = {};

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
      weather: String(c.weather) + ' ' + race.wx.kind, rain: String(c.rainLv), cloud: String(c.cloud), clock: String(c.tod), rules: [race.mode, race.sim ? 1 : 0, race.laps, race.cars.length, c.seed, c.difficulty, race.adapt ? 1 : 0, race.mandatory ? 1 : 0, c.collisions || 'off', all(race.diff), all((c.net || {}).rules || 0), c.net && c.net.ghost ? 1 : 0].join(' '),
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
})(typeof window !== 'undefined' ? window : globalThis);
