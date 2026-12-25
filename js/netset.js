// Multiplayer: the rules of a race (docs/multiplayer.md). Every rule a host can set stands here once: its values, the one it
// has by itself, when it matters, and what a player reads about it. Those single player has too take their values and words
// from the same list as its race setup (js/data.js OPTIONS). A new rule needs a line in RULES and its place in
// js/netsame.js cfg; the lobby, the message table and the tests (tools/settest.js) take it from here.
// Loaded with the other files of multiplayer; nothing of it is used without a session.
(function (G) {
  'use strict';
  const F1 = G.F1, D = F1.Data, O = D.OPTIONS, low = s => (/[a-z]/.test(s) ? s : s.replace(/[A-Z]+/g, (w, i) => (i ? w.toLowerCase() : w[0] + w.slice(1).toLowerCase())));
  const plain = s => (s.kind !== 'attack' && s.kind !== 'knockout'), rains = s => s.mode === 'sim', of = (f, s) => (typeof f === 'function' ? f(s) : f), DAMAGE = { full: 'full', on: 'limited', off: 'off' };
  // def: the value it has by itself (of the kind of race and the handling); vals: those there are; can: those that go with
  // the rest of the set; on: whether it matters at all (it is not shown when it does not, and keeps its value); text: a value
  // in words. group: as in race setup (js/ui.js SETUP). In the order they are shown
  const RULES = {
    kind: { group: '', name: 'Kind of race', def: 'race', vals: ['race', 'teams', 'attack', 'knockout', 'coop'], text: { race: 'Race', teams: 'Team race', attack: 'Time attack', knockout: 'Elimination', coop: 'Two against the AI' } },
    mode: { group: 'race', name: 'Handling', say: 'Arcade is forgiving. Simulation has tyre wear, pit stops and penalties', def: 'arcade', vals: ['arcade', 'sim'], text: { arcade: 'Arcade', sim: 'Simulation' } },
    // (its times make the grid; those without one stand behind them in the order they would have had)
    quali: { group: 'race', name: 'Qualifying', say: x => (x.set.quali ? (x.set.quali === 1 ? 'Everybody has one timed lap.' : 'Everybody has five minutes for a best lap.') + ' The times make the grid. The road is always dry' : 'Nobody drives for the grid. Players start decides where you stand'), def: 0, vals: [0, 1, 5], text: { 0: 'Off', 1: 'One lap', 5: '5 minutes' }, on: s => s.kind !== 'attack' },
    laps: { group: 'race', name: 'Laps', say: 'The length of the race', def: 3, vals: [1, 2, 3, 5, 8, 10, 15, 20, 30, 50], on: s => plain(s) && !s.time },
    // (js/netrules.js: when it is up, the leader's lap is the last)
    time: { group: 'race', name: 'Race by time', say: x => (x.set.time ? 'When the time is up, the lap is finished' : 'The race is as long as its laps'), def: 0, vals: [0, 10, 20, 30, 60], text: v => (v ? v + ' minutes' : 'Off'), on: plain },
    mins: { group: 'race', name: 'Time', say: 'The best lap in this time wins', def: 5, vals: [3, 5, 8, 12, 20], on: s => s.kind === 'attack', text: v => v + ' minutes' },
    field: { group: 'race', name: 'Cars on the grid', say: x => (x.set.field ? 'AI drivers fill the places the players leave free' : 'No AI drivers, whatever places are free'), text: v => (v ? String(v) : 'Players only'), def: 10, vals: [0, 2, 4, 6, 8, 10, 12, 14, 16, 18, 20], can: s => (s.kind === 'knockout' ? v => v <= 10 : s.kind === 'teams' || s.kind === 'coop' ? v => v >= 4 : null), on: s => s.kind !== 'attack' },
    difficulty: { group: 'race', name: 'AI drivers', say: 'How quick the AI drivers are', def: 2, vals: D.ORDER, text: v => low(D.DIFFICULTY[v].name), on: s => s.kind !== 'attack' && s.field > 0 },
    // (js/netplay.js ranks: the first race of a room has no last one, and starts as usual)
    order: { group: 'race', name: 'Starting order', say: x => ({ usual: 'The AI drivers stand by their strength', random: 'Every car draws its place', last: 'The winner of the last race starts at the back', champ: 'Whoever leads the championship starts at the back' })[x.set.order], def: 'usual', vals: ['usual', 'random', 'last', 'champ'], text: { usual: 'Usual', random: 'Random', last: 'Last race reversed', champ: 'Championship reversed' }, can: s => (s.champ > 0 ? null : v => v !== 'champ'), on: s => s.kind !== 'attack' && !s.quali },
    front: { group: 'race', name: 'Players start', say: 'Where the players stand among the AI drivers', def: 'middle', vals: ['front', 'middle', 'back'], text: { front: 'At the front', middle: 'In the middle', back: 'At the back' }, on: s => s.kind !== 'attack' && !s.quali && s.order === 'usual' && s.field > 0 },
    // (js/race.js teamSpec: power, wing and weight of the same car for all; looks stay as they are)
    same: { group: 'race', name: 'Cars', say: x => (x.set.same === 'on' ? 'Every car is equally quick. Only looks differ, and car setups count' : 'Some teams have a quicker car than others'), def: 'off', vals: ['off', 'on'], text: { off: 'As rated', on: 'All equal' } },
    champ: { group: 'race', name: 'Championship', say: 'Points count over this many races', def: 0, vals: [0, 2, 3, 4, 5, 6, 7, 8, 9, 10], can: s => (s.kind === 'coop' ? v => v > 0 : null), text: v => (v ? v + ' races' : 'Off') },
    help: { group: 'race', name: 'Catch-up help', say: 'A little more power for a player who is behind the other players', def: 'off', vals: ['off', 'on'], text: { off: 'Off', on: 'On' }, on: s => s.kind !== 'attack' },
    weather: { group: 'weather', of: 'weather', def: 'dry', vals: ['dry', 'sunny', 'cloudy', 'rain', 'mixed'], can: s => (rains(s) ? null : v => v !== 'rain' && v !== 'mixed') },
    cloudLv: { group: 'weather', of: 'cloudLv', def: 0.75, on: s => s.weather === 'cloudy' },
    rainLv: { group: 'weather', of: 'rainLv', def: 0.6, on: s => s.weather === 'rain' },
    tod: { group: 'weather', of: 'tod', def: 'track' },
    safetyCar: { group: 'rules', of: 'safetyCar', def: 'off', vals: ['off', 'on', 'always'], can: s => (plain(s) ? null : v => v === 'off'), on: plain },
    mandatory: { group: 'rules', of: 'mandatory', def: 'off', vals: ['off', 'on'], text: { off: 'Off', on: 'On' }, on: s => s.mode === 'sim' && plain(s) && (s.time > 0 || s.laps >= 5) },
    // (js/race.js limits. A lap that left the road never counts as a best lap, whatever is chosen)
    limits: { group: 'rules', name: 'Track limits', say: x => ({ normal: 'Three warnings, then 5 seconds each time', strict: 'One warning, then 5 seconds each time', off: 'No warnings and no penalties for leaving the road' })[x.set.limits], def: 'normal', vals: ['normal', 'strict', 'off'], text: { normal: 'Normal', strict: 'Strict', off: 'Off' }, on: s => s.mode === 'sim' && s.kind !== 'attack' },
    wear: { group: 'rules', name: 'Tyre wear', say: 'How fast the tyres wear', def: 1, vals: [1, 2, 4], text: { 1: 'Normal', 2: 'Twice as fast', 4: 'Four times as fast' }, on: s => s.mode === 'sim' && s.kind !== 'attack' },
    // (js/netrules.js strip: every machine holds its own player to it)
    aids: { group: 'rules', name: 'Driving aids', say: x => ({ all: 'Everybody may use the aids they like', some: 'No steering help and no brake help', none: 'No ABS, no traction control, gears by hand, no steering or brake help' })[x.set.aids], def: 'all', vals: ['all', 'some', 'none'], text: { all: 'All allowed', some: 'No steering or brake help', none: 'None' }, can: s => (s.mode === 'sim' ? null : v => v !== 'none') },
    // (arcade has no 'on', the front wing alone: js/race.js. Whoever goes from one to the other without having chosen finds the usual one there)
    collisions: { group: 'rules', of: 'collisions', say: x => ({ off: 'No time penalties for causing a collision', normal: 'Time penalties for clear mistakes that cost another driver something. AI drivers get them too', strict: 'Time penalties for light contact as well, and the first lap counts in full. AI drivers get them too' })[x.set.collisions], def: 'normal', on: s => s.mode === 'sim' && s.kind !== 'attack' },
    damage: { group: 'rules', of: 'damage', def: s => (s.mode === 'sim' ? 'on' : 'off'), vals: ['full', 'on', 'off'], can: s => (s.mode === 'sim' ? null : v => v !== 'on'), text: v => O.damage.text(DAMAGE[v]) },
    crash: { group: 'rules', of: 'crash', def: 'std', on: s => s.damage === 'full' },
  };
  const KEYS = Object.keys(RULES), SETS = {};
  for (const k of KEYS) { const r = RULES[k], o = r.of && O[r.of]; if (o) { if (!r.name) r.name = o.name; if (!r.say) r.say = o.say; if (!r.vals) r.vals = o.of; if (!r.text) r.text = o.text; } SETS[k] = r.vals; }
  // sets saved before a value had another number
  const OLD = { tod: { 18: 18.5, 20: 19.5, 22: 21 } }, old = (k, v) => (OLD[k] && Object.prototype.hasOwnProperty.call(OLD[k], v) ? OLD[k][v] : v);
  // What the kind of race or the handling changes in a set, and the sentence that says so in the lobby
  const FIX = [
    ['weather', 'cloudy', 'Rain needs simulation handling. The weather is now cloudy.'], ['damage', 'off', 'Damage to the front wing alone needs simulation handling. Damage is now off.'],
    ['field', s => (s.kind === 'knockout' ? 10 : 4), s => (s.kind === 'knockout' ? 'Elimination is for 10 cars at most. There are now 10.' : s.kind === 'coop' ? 'Two against the AI needs AI drivers. There are now 4 cars.' : 'A team race needs 4 cars at least. There are now 4.')],
    ['champ', 3, 'Two against the AI is a championship. It is now over 3 races.'], ['safetyCar', 'off', s => (s.kind === 'attack' ? 'There is no safety car in a time attack.' : 'There is no safety car in an elimination.')],
    ['aids', 'some', 'Arcade handling always has ABS, traction control and automatic gears. Steering help and brake help stay off.'],
    ['order', 'usual', 'The championship makes the starting order only when there is one. The order is now the usual one.'],
  ];
  // A set as it can be raced, out of whatever is given. notes: takes a sentence for everything that had to be changed
  function clean(s, notes) {
    const o = {}, known = (k, v) => SETS[k].includes(v); s = s || {};
    for (const k of KEYS) { const v = old(k, s[k]); if (known(k, v)) o[k] = v; }
    for (const k of KEYS) if (!(k in o)) o[k] = of(RULES[k].def, Object.assign({}, { kind: 'race', mode: 'arcade' }, o));
    for (const [k, v, t] of FIX) { const can = RULES[k].can && RULES[k].can(o); if (can && !can(o[k])) { o[k] = of(v, o); if (notes) notes.push(of(t, o)); } }
    return Object.fromEntries(KEYS.map(k => [k, o[k]])); // (always in one order: sets are compared as text)
  }
  const usual = s => clean({ kind: s.kind, mode: s.mode });
  // the set after a choice of the host. What stood at its usual value stands at the usual value of the new kind or handling
  function change(s, o, notes) {
    const a = usual(s), n = Object.assign({}, s, o), b = usual(n);
    for (const k of KEYS) if (!(k in o) && s[k] === a[k] && a[k] !== b[k]) n[k] = b[k];
    return clean(n, notes);
  }
  const vals = (k, s) => { const can = RULES[k].can && RULES[k].can(s); return can ? SETS[k].filter(can) : SETS[k]; };
  const word = (k, v) => { const t = RULES[k].text; return typeof t === 'function' ? low(t(v)) : t && t[v] || String(v); };
  const shows = (k, s) => !RULES[k].on || !!RULES[k].on(s);
  // The rules of this set in the order of the screen, only those that matter in it: [{ key, group, name, say, vals, words, value,
  // word, usual, other }]. (other: not the usual value; handling and kind are told apart from the game's own)
  const rows = s => KEYS.filter(k => shows(k, s)).map(k => {
    const r = RULES[k], V = vals(k, s), u = k === 'mode' || k === 'kind' ? r.def : usual(s)[k], x = { sim: s.mode === 'sim', tt: false, watch: false, kind: s.kind, set: s };
    return { key: k, group: r.group, name: r.name, say: of(r.say, x) || '', vals: V, words: V.map(v => word(k, v)), value: s[k], word: word(k, s[k]), usual: u, other: s[k] !== u };
  });
  // Ready-made sets: the whole of one goes in at once, and anything can be changed after. (What is not named has its usual value)
  const READY = [
    { id: 'quick', name: 'Quick race', say: 'Three laps in arcade handling, ten cars. The game\'s usual race', set: {} },
    { id: 'sprint', name: 'Sprint weekend', say: 'One lap of qualifying, then five laps in simulation. Two races count together', set: { mode: 'sim', quali: 1, laps: 5, champ: 2, safetyCar: 'on' } },
    { id: 'long', name: 'Endurance', say: 'An hour in changeable weather, five minutes of qualifying, and a stop everybody has to make', set: { mode: 'sim', quali: 5, time: 60, field: 20, weather: 'mixed', safetyCar: 'on', mandatory: 'on' } },
    { id: 'clean', name: 'Clean racing', say: 'Equal cars, a grid by qualifying, and strict penalties for contact and for leaving the road', set: { mode: 'sim', quali: 1, laps: 8, same: 'on', collisions: 'strict', limits: 'strict', damage: 'full' } },
    { id: 'chaos', name: 'Chaos', say: 'Twenty cars on a random grid, changeable weather, quick tyre wear, and the safety car always comes', set: { mode: 'sim', laps: 5, field: 20, order: 'random', weather: 'mixed', wear: 4, damage: 'full', safetyCar: 'always', help: 'on' } },
  ];
  // how long a race of this set is, in words ('' where the kind of race says it)
  const length = s => (s.kind === 'attack' ? s.mins + ' minutes' : s.kind === 'knockout' ? '' : s.time ? s.time + ' minutes' : s.laps + (s.laps === 1 ? ' lap' : ' laps'));
  F1.NetSet = { READY, length, RULES, KEYS, SETS, clean, change, usual, vals, word, shows, rows };
})(typeof window !== 'undefined' ? window : globalThis);
