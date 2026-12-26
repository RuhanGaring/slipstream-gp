// The page side of tools/netshot.py: the multiplayer screens (js/netui.js) with stand-in rooms, no connection and no 3D.
// It stands on tools/skinshot_page.js (boot, look, bare). Never part of the game's download.
(function (G) {
  'use strict';
  const F1 = G.F1, T = G.__T, D = F1.Data, wait = ms => new Promise(r => setTimeout(r, ms)), frame = () => new Promise(r => requestAnimationFrame(r));
  const NAMES = ['Ruhan', 'Maximilian Von D', 'Ana', 'WWWWWWWWWWWWWWWW', 'Jo', 'Teo Marchetti', 'Kestrel_91', 'Bea'], CARS = [[1, 0], [3, 0], [0, 1], [2, 0], [5, 0], [7, 1], [4, 0], [8, 1]], MS = [0, 24, 41, 187, 58, 96, 33, 262];
  const dead = { event() {}, close() {}, down() {}, state() {}, up: true };
  T.log = [];
  // o: n players, me (0: the host), track, set, code, who: changes to single players
  function room(o = {}) {
    if (!o.pad) F1.Game.usingPad = false; if (F1.Net.session) { F1.Net.session.over = false; F1.Net.session.leave(); }
    F1.Net.last = o.last || ''; if (o.none) { F1.Net.changed(); return null; }
    const me = { name: NAMES[o.me || 0], team: CARS[o.me || 0][0], driver: CARS[o.me || 0][1], set: Object.assign({ mode: 'sim', laps: 8, field: 16, difficulty: 3, weather: 'mixed', safetyCar: 'on', tod: 18, damage: 'full' }, o.set) };
    localStorage.setItem('slip_net', JSON.stringify(Object.assign({ track: 'x' }, me)));
    const s = o.me ? F1.Net.guest(me) : F1.Net.host(me); for (const k of ['pick', 'openRoom', 'invite', 'enterRoom', 'compare', 'prepare', 'start']) { const f = s[k]; s[k] = function (...a) { T.log.push([k, ...a.filter(x => typeof x !== 'function')]); if (k === 'invite') return new Promise(() => {}); if (k === 'enterRoom') { s.state = 'joining'; s.code = a[0]; } void f; }; }
    s.leave = () => { s.over = false; s.race = null; s.players.clear(); s.invites.clear(); s.link = s.cloud = null; s.end('left'); };
    s.state = o.state || 'lobby'; s.set = F1.Net.cleanSet(me.set); s.players.clear(); const L = F1.Tracks.list(), d = o.track === null ? null : L[o.track || 3];
    s.track = d ? { n: 1, id: d.id, name: d.name, kind: 'game', print: o.print === '' ? '' : 'abc' } : null; s.local = d && d.id; s.trk = o.trk || 'ok'; s.my.ready = !!(o.who && o.who[o.me] && o.who[o.me].ready); s.prep = 100;
    for (let k = 0; k < (o.n || 8); k++) s.players.set(k, Object.assign({ id: k, name: NAMES[k], team: CARS[k][0], driver: CARS[k][1], ready: !!k, trk: 'ok', prep: 100, rtt: MS[k], away: false, heard: performance.now() }, k && !o.me ? { d: dead } : {}, o.who && o.who[k]));
    if (o.me) { s.me = o.me; s.link = dead; s.code = o.code === '' ? '' : 'K7M4PX'; } else if (o.code !== '') s.cloud = { code: o.code || 'K7M4PX', state: o.cloud || 'open' };
    s.said = o.said || ''; if (s.wait && o.wait != null) s.wait = () => o.wait; if (o.end) { s.over = false; }
    if (o.play) o.play(s, F1.NetPlay.of(s)); F1.Net.changed(); return s;
  }
  T.room = room;
  // a talk of quick messages and lines in one's own words, among them the longest there can be
  const TALK = [
    [1, 'Anyone for ten laps after this?'], [2, 2, 'quick'], [0, 'I am in. Rain or dry?'],
    [5, 'Dry please, I only learned this one yesterday and turn 9 still gets me every time'], [6, 0, 'quick'],
    [4, 'Same here, that kerb is mean'], [1, 'Dry then, medium tyres'], [2, 'ok \u{1F44D}'],
  ];
  const SWEARING = 'that was sh1t driving';
  const spoken = () => TALK.map(([id, w, quick], j) => {
    const t = performance.now() - (TALK.length - j) * 9000;
    return quick ? { id, t, k: w } : { id, t, text: w };
  });
  // the lobby's page of messages: what is in the box, and why it was not sent
  function talking(me, line, unsent) {
    const V = F1.NetUI.V;
    room({ me, play: (s, q) => { q.log = spoken(); } });
    Object.assign(V, { at: '', tab: 'talk', line, unsent });
    T.want = 'talk';
  }
  const vote = (mine, got) => (s, q) => { const L = F1.Tracks.list(), of = [3, 8, 19, 12].map(k => [L[k].id, L[k].name]); q.n = 1; q.vote = { n: 1, of, track: 1, t0: performance.now(), end: performance.now() + 14600, got: new Map(), by: s.host ? null : got, away: 0, mine }; if (s.host) got.forEach((a, k) => a.forEach(p => q.vote.got.set(p, k))); };
  const ROWS = (n = 16) => { const c = CARS.map((c, k) => [k, NAMES[k], c[0], c[1], 1]); for (const d of [0, 1]) for (let t = 0; t < 10 && c.length < n; t++) if (!c.some(x => x[2] === t && x[3] === d)) c.push([-1, D.TEAMS[t].drivers[d][0] + ' ' + D.TEAMS[t].drivers[d][1], t, d, 0]); return c; };
  const ORDER = [2, 0, 9, 1, 5, 8, 3, 10, 6, 4, 11, 12, 7, 13, 14, 15], WAS = [0, 2, 1, 5, 3, 4, 7, 6, 8, 12, 9, 10, 11, 13, 14, 15];
  const readymade = on => { const L = [['quick', 'Quick race', 'Three laps, dry, no damage'], ['sprint', 'Sprint weekend', 'One qualifying lap, then eight laps in simulation'], ['endurance', 'Endurance', 'An hour with worn tyres and changeable weather'], ['clean', 'Clean racing', 'Contact and track limits are strict'], ['chaos', 'Chaos', 'Rain, soft-body damage and a full grid']]; F1.NetPlay.sets = () => [...L.map(([id, name, say]) => ({ id, name, say, on: id === on })), ...[1, 2, 3].map(k => ({ id: 'own' + k, name: 'My set ' + k, say: 'Your own rules, kept in this browser', own: true, empty: k > 1, on: false }))]; };
  const after = n => { const R = ROWS(); return { track: F1.Tracks.list()[3].name, laps: 8, rows: ORDER.slice(0, n || 16).map((k, p) => [...R[k], [4, 1, 2, 9, 3, 5, 7, 6, 12, 8, 10, 11, 16, 14, 15, 13][p], p ? 1.2 * p + p * p * 0.31 : 0, p > 13 ? 1 : 0, p === 12 ? 1 : 0, p === 12 ? 0 : D.POINTS[p] || 0, p === 12 ? 0 : 82.114 + (p * 7 % 5) * 0.31 + p * 0.1]), fast: 0, gain: [3, 5], clean: [1, 0], kind: 'race', sides: null, of: ORDER.map(() => null) }; };
  const champ = (of, done) => { const R = ROWS(), L = F1.Tracks.list(); return { of, done, rows: done ? ORDER.map((k, p) => [...R[k], Math.max(0, Math.round((16 - p) ** 1.55 * done / 2.4)), p < 2 ? Math.min(done, 3 - p) : 0, 1, done > 1 ? WAS.indexOf(k) + 1 : 0, D.POINTS[p] || 0]).map(r => { r[6 + 0] = r[6]; return [r[0], r[1], r[2], r[3], r[5], r[6], r[4], r[8], r[9]]; }) : [], rounds: Array.from({ length: done }, (_, k) => [L[k * 2 + 3].name, NAMES[[2, 0, 1, 2, 5, 0, 2, 3, 0, 2][k]]]) }; };
  const qrows = n => ROWS(20).sort((a, b) => (a[0] * 7 + a[2] * 3 + 20) % 11 - (b[0] * 7 + b[2] * 3 + 20) % 11).slice(0, n).map((r, k) => ({ id: r[0] < 0 ? null : r[0], code: r[1].slice(0, 3).toUpperCase(), name: r[1], num: 1, team: r[2], best: 82.118 + k * 0.137 + k * k * 0.004, pos: k + 1, state: k % 3 ? 'done' : 'lap' }));
  const saved = v => { localStorage.removeItem('slip_net_room'); localStorage.removeItem('slip_net_last'); localStorage.removeItem('slip_net_wins'); if (v) for (const k in v) localStorage.setItem(k, JSON.stringify(v[k])); };
  T.V = null; // (js/netui.js: where one is, F1.NetUI.V)
  const at = (v, o) => { const V = F1.NetUI.V; if (V) Object.assign(V, { at: '', err: '', code: '', offer: null, link: '', copied: '', room: '', asked: 0, open: -1, rep: null, repDone: null }, ['rules', 'talk', 'result', 'table'].includes(v) ? { at: '', tab: v } : { at: v || '', tab: 'grid' }, o); T.want = V && V.tab; };
  const wins = { slip_net_wins: { '@ana': [4, 6, 1], '@maximilian von d': [7, 2, 1], '@jo': [3, 3, 1] } };
  T.nets = {
    home: () => { saved(); room({ none: 1 }); at(''); },
    'home-back': () => { saved({ slip_net_last: { code: 'K7M4PX', at: Date.now() } }); room({ none: 1 }); at(''); },
    'home-lost': () => { saved(); room({ none: 1, last: 'host' }); at(''); },
    'home-full': () => { saved(); room({ none: 1, last: 'full' }); at(''); },
    'home-code': () => { saved(); room({ none: 1, last: 'noroom' }); at('join', { room: 'K7M4PX' }); },
    'home-version': () => { saved(); room({ none: 1, last: 'version' }); at(''); },
    'home-failed': () => { saved(); room({ none: 1, last: 'failed' }); at(''); },
    join: () => { saved(); room({ none: 1 }); at('join', { room: 'K7M' }); },
    'join-pad': () => { saved(); F1.Game.usingPad = true; room({ none: 1, pad: 1 }); at('join', { room: 'K7M' }); },
    'join-link': () => { saved(); room({ none: 1 }); at('join', { room: 'K7M4PX', asked: 1 }); },
    joining: () => { room({ me: 1, n: 0, state: 'joining' }); at('join'); F1.Net.session.players.clear(); },
    answer: () => { room({ me: 1, state: 'joining', code: '' }); at('answer', { code: 'AbC3'.repeat(33) }); },
    invite: () => { const s = room({ n: 2, code: '' }); s.invites.set(7, { id: 7, state: 'open' }); at('invite', { offer: { id: 7, code: 'AbC3-xY9'.repeat(16) } }); },
    'lobby-1': () => { room({ n: 1, wait: 'alone' }); at(''); },
    'lobby-2': () => { room({ n: 2, who: { 1: { ready: false } }, wait: 'ready' }); at(''); },
    lobby: () => { saved(wins); room({ who: { 3: { ready: false }, 5: { prep: 60, ready: false }, 7: { trk: 'busy', ready: false } }, wait: 'checking', play: (s, q) => { q.said.set(2, { k: 0, t: performance.now() }); q.log = [{ id: 2, k: 0, t: performance.now() }]; } }); at(''); },
    'lobby-kit': () => { const K = [1, 0b10110, 0b1000001, 0b1111110], s = room({ who: { 5: { trk: 'ok' } }, wait: '' }), was = F1.NetPlay.differs; s.list().forEach((p, k) => { p.kit = K[k % 4]; }); F1.NetPlay.differs = () => [{ id: 5, name: 'Teo Marchetti', text: 'Teo Marchetti\u2019s game has different rain.' }]; at('', { open: 3 }); setTimeout(() => { F1.NetPlay.differs = was; }, 900); },
    'lobby-go': () => { room({ n: 6, wait: '' }); at(''); },
    'lobby-guest': () => { room({ me: 2, who: { 2: { ready: false }, 3: { ready: false } }, play: (s, q) => { q.base = Object.assign({}, s.set, { laps: 5, weather: 'dry' }); } }); at(''); },
    'lobby-ready': () => { room({ me: 2, n: 5, who: { 2: { ready: true } } }); at(''); },
    'lobby-none': () => { room({ me: 2, n: 3, trk: 'none', who: { 2: { ready: false, trk: 'none' } } }); at(''); },
    'lobby-down': () => { room({ n: 3, cloud: 'down', wait: '' }); at(''); },
    'lobby-watch': () => { room({ me: 2, n: 4, who: { 0: { away: true, ready: false }, 1: { away: true, ready: false }, 3: { away: true, ready: false }, 2: { ready: false, prep: 40 } }, play: (s, q) => { q.on = 1; } }); at(''); },
    circuits: () => { room({ wait: '' }); at('circuits'); },
    'rules-usual': () => { room({ wait: '', set: { mode: 'arcade', laps: 3, field: 10, difficulty: 2, weather: 'dry', safetyCar: 'off', tod: 'track', damage: 'off' } }); at('rules', { grp: 'race' }); },
    // (the ready-made sets: js/netplay.js sets(ses))
    'rules-sets': () => { room({ wait: '' }); readymade('sprint'); at('rules', { grp: 'race', look: 'sprint' }); },
    'rules-keep': () => { room({ wait: '' }); readymade(''); at('rules', { grp: 'race', look: '', keep: 'any' }); },
    'rules-weather': () => { room({ wait: '', set: { weather: 'rain', rainLv: 1 } }); at('rules', { grp: 'weather' }); },
    'rules-rules': () => { room({ wait: '' }); at('rules', { grp: 'rules' }); },
    // (the row of the collision penalties: the host's, a guest's after a change, and in an open race, where it is fixed)
    'rules-pen': () => { room({ wait: '', set: { collisions: 'strict' } }); at('rules', { grp: 'rules' }); penalties(); },
    'rules-pen-guest': () => { room({ me: 2, set: { collisions: 'strict' }, play: (s, q) => { q.base = Object.assign({}, s.set, { collisions: 'normal' }); } }); at('rules', { allRules: true }); penalties(); },
    'pub-pen': () => { room({ n: 3, code: '', play: pub() }); at('rules', { grp: 'rules' }); penalties(); },
    'pub-pen-guest': () => { room({ me: 2, n: 5, code: '', play: pub() }); at('rules', { allRules: true }); penalties(); },
    rules: () => { room({ wait: '' }); at('rules', { grp: 'race' }); },
    'rules-guest': () => { room({ me: 2, play: (s, q) => { q.base = Object.assign({}, s.set, { laps: 5, weather: 'dry' }); } }); at('rules', { allRules: false }); },
    modes: () => { room({ wait: '' }); at('modes'); },
    'modes-teams': () => { (() => { room({ wait: '' }); at('modes'); })(); setTimeout(() => F1.UI.setFocus(F1.UI.UI.items.findIndex(i => i.id === 'm-teams'), true), 60); },
    'modes-attack': () => { (() => { room({ wait: '' }); at('modes'); })(); setTimeout(() => F1.UI.setFocus(F1.UI.UI.items.findIndex(i => i.id === 'm-attack'), true), 60); },
    'modes-knockout': () => { (() => { room({ wait: '' }); at('modes'); })(); setTimeout(() => F1.UI.setFocus(F1.UI.UI.items.findIndex(i => i.id === 'm-knockout'), true), 60); },
    'modes-coop': () => { (() => { room({ wait: '' }); at('modes'); })(); setTimeout(() => F1.UI.setFocus(F1.UI.UI.items.findIndex(i => i.id === 'm-coop'), true), 60); },
    car: () => { room({ wait: '' }); at('car'); },
    talk: () => { room({ play: (s, q) => { const t = performance.now(); q.log = [[2, 0], [1, 6], [0, 3], [4, 7], [3, 1]].map(([id, k], j) => ({ id, k, t: t - (60 - j * 9) * 1000 })); q.mute.add(3); } }); at('talk'); },
    'talk-own': () => talking(0, 'See you at the first', ''),
    // (swearing: the sender keeps the line and is told why, the others see nothing of it)
    'talk-no': () => talking(0, SWEARING, F1.NetChat.WHY.swear),
    'talk-other': () => talking(2, '', ''),
    'talk-mute': () => {
      talking(0, '', '');
      F1.NetPlay.mute(F1.Net.session, 5, true);
    },
    vote: () => { room({ me: 2, who: { 3: { away: true } }, play: vote(1, [[0, 5], [1, 2, 4, 6], [], [7]]) }); at(''); },
    'vote-host': () => { room({ n: 4, play: vote(null, [[1], [2, 3], [], []]) }); at(''); },
    'lobby-load': () => { room({ me: 2, n: 4, who: { 0: { ready: false }, 1: { ready: false }, 3: { ready: false }, 2: { ready: false } }, play: (s, q) => { q.load = 1; } }); at(''); },
    'result-cut': () => { room({ me: 2, play: (s, q) => { q.after = Object.assign(after(), { cut: 2 }); q.after.rows.forEach(r => { r[6] = 0; }); } }); at('result'); },
    'result-short': () => { room({ me: 2, play: (s, q) => { q.after = Object.assign(after(), { cut: 1 }); } }); at('result'); },
    result: () => { saved(wins); room({ me: 2, play: (s, q) => { q.after = after(); vote(null, [[0], [1], [], []])(s, q); } }); at('result'); },
    'result-2': () => { saved(wins); room({ n: 2, play: (s, q) => { q.after = after(6); } }); at('result'); },
    table: () => { room({ me: 2, set: { champ: 5 }, play: (s, q) => { q.table = champ(5, 2); q.after = after(); } }); at('table'); },
    'table-10': () => { room({ set: { champ: 10 }, play: (s, q) => { q.table = champ(10, 9); q.after = after(); } }); at('table'); },
    'table-start': () => { room({ n: 3, set: { champ: 4 }, play: (s, q) => { q.table = champ(4, 0); } }); at('table'); },
    podium: () => { room({ me: 2, set: { champ: 5 }, play: (s, q) => { q.table = champ(5, 5); q.after = after(); } }); at('table'); },
    teams: () => { const s = room({ n: 5, wait: '' }), f = F1.NetPlay.room; s.set.kind = 'teams'; F1.NetPlay.room = S => Object.assign(f(S), { sides: [[0, 2, 4], [1, 3]] }); setTimeout(() => { F1.NetPlay.room = f; }, 2500); at(''); F1.Net.changed(); },
  };
  // open races and what stands against a player: stand-ins for js/netopen.js and js/netmod.js, in the shape they promise
  // the row into the middle of the screen, and what it says into the log
  let still = 0; const penalties = () => { clearInterval(still); let n = 0; still = setInterval(() => { if (++n > 60) clearInterval(still); const r = [...document.querySelectorAll('#scr-net .mp-opt')].find(x => /Collision penalties/.test(x.textContent)); if (r) r.scrollIntoView({ block: 'center' }); if (n === 6) console.error('PEN ' + (r ? r.innerText.replace(/\s+/g, ' ') + (r.scrollWidth > r.clientWidth ? ' CUT' : '') : 'no row')); }, 150); };
  const LINES = [[3, 'Ana', 'sim', 'race', 8, 5, 16, 5, 0, 22, 31], [8, 'Maximilian Von D', 'arcade', 'knockout', 9, 5, 10, 3, 0, null, 58], [19, 'Teo Marchetti', 'sim', 'race', 3, 5, 20, 1, 0, null, null], [12, 'Jo', 'arcade', 'attack', 0, 5, 6, 6, 0, 4, 142], [5, 'WWWWWWWWWWWWWWWW', 'sim', 'race', 10, 5, 12, 4, 1, null, 77], [21, 'Bea', 'arcade', 'race', 5, 5, 8, 8, 0, 11, 45], [15, 'Kestrel_91', 'sim', 'teams', 5, 5, 8, 7, 1, null, 210]];
  const races = () => LINES.map(([t, by, mode, kind, laps, mins, field, people, racing, left, ms], k) => { const d = F1.Tracks.list()[t], why = people > 7 ? 'full' : k === 6 ? 'racing' : ms > 250 ? 'far' : ''; return { note: !why && ms >= 150 ? 'You are far from this host. Close fights will be less exact.' : '', code: 'ABCDE' + k, track: { id: d.id, name: d.name }, by, mode, kind, laps, mins, field, people, max: 8, free: 8 - people, racing: !!racing, left, ms, can: !why, why }; });
  const board = o => { T.open = Object.assign({ at: 'open', text: '', list: races(), total: 7, filters: { mode: null, kind: null, laps: null, track: null, free: null }, busy: null, error: '', quickOn: true }, o); saved(); room({ none: 1 }); at('open', { look: '' }); };
  const act = o => Object.assign({ act: 'a1', no: 'KM3XR', kind: 'ban', title: 'You cannot use open races', text: 'You are out of open races for 3 days, for ramming.', until: Date.now() + 2.6 * 864e5, say: 'You drove into three cars on purpose in the race at 18:20.', appeal: 'may', answer: '' }, o);
  const pub = o => (s, q) => { s.pub = { host: s.host }; T.pub = Object.assign({ people: s.players.size, ready: s.players.size - 1, start: 12400, why: 'ready', closes: 2e6, late: [] }, o); void q; };
  const stand = () => {
  F1.NetOpen = Object.assign(F1.NetOpen || {}, { state: () => T.open || { at: 'open', text: '', list: [], total: 0, filters: {}, busy: null, error: '', quickOn: true }, look() {}, leave() {}, filter() {}, join: () => '', quick: () => '', cancel() {}, host: () => '', make: () => '', may: () => true, tracks: () => F1.Tracks.list().map(d => ({ id: d.id, name: d.name })), allowed: k => { const A = F1.Net.SETS[k] || []; return k === 'laps' ? A.filter(v => v <= 10) : k === 'champ' ? [0] : k === 'collisions' ? ['normal'] : k === 'kind' ? A.filter(v => v !== 'coop') : A; }, fixed: k => k === 'champ' || k === 'collisions', block() {}, blocked: () => 0, unblockAll() {}, room: s => s.pub && T.pub, why: () => 'You were removed from that race, so you cannot join it again.' });
  F1.NetMod = Object.assign(F1.NetMod || {}, { APPEAL: 300, reasons: () => ['Ramming', 'Wrong way or blocking', 'Name', 'Message spam', 'Cheating', 'Chat'].map((t, k) => ({ n: k + 1, t })), on: () => () => {}, can: (s, id) => (!s.pub ? 'private' : id === s.me ? 'self' : ''), report: async () => ({ ok: true, text: 'Your report was sent. An admin looks at it.' }), people: s => s.list().filter(p => p.id !== s.me).map((p, k) => ({ id: p.id, name: p.name, can: k === 1 ? 'done' : '' })), mine: () => T.acts || [], appeal: async () => ({ ok: true, text: 'Your appeal was sent.' }), seen() {}, news: () => ({ news: '', maint: '' }), notice: () => null, muted: () => false, look: async () => {} });
  };
  Object.assign(T.nets, {
    open: () => board(), 'open-none': () => board({ list: [], total: 0 }), 'open-down': () => board({ at: 'down', list: [], total: 0 }), 'open-filter': () => board({ list: [], filters: { mode: 'sim', kind: null, laps: 'long', track: null, free: true } }), 'open-busy': () => board({ busy: { what: 'join', text: 'Asking the host.' } }), 'open-off': () => board({ at: 'off', text: 'Open races are switched off at the moment. Private rooms work as always.' }), 'open-full': () => board({ error: 'That race has just filled up. Pick another one.' }),
    'open-ban': () => { board(); T.acts = [act()]; }, 'open-warn': () => { board(); T.acts = [act({ kind: 'warn', title: 'A warning', text: 'An admin has warned you for blocking in an open race.', until: 0, appeal: '', say: '' })]; },
    'pub-far': () => { room({ me: 2, n: 5, code: '', who: { 2: { ready: false } }, play: pub({ ping: 312, far: [2], note: 'Your ping to the host is too high to race (312 ms). You can watch.' }) }); at(''); }, 'pub-note': () => { room({ me: 2, n: 5, code: '', play: pub({ ping: 180, far: [3], note: 'You are far from this host. Close fights will be less exact.' }) }); at(''); }, 'open-far': () => board({ list: races().map((r, k) => (k === 0 ? Object.assign(r, { ms: 182, note: 'You are far from this host. Close fights will be less exact.' }) : k === 2 ? Object.assign(r, { ms: 291, can: false, why: 'far' }) : r)) }),
    'pub-lobby': () => { room({ me: 2, n: 5, code: '', who: { 2: { ready: false } }, play: pub() }); at(''); }, 'pub-host': () => { room({ n: 1, code: '', wait: 'alone', play: pub({ start: null }) }); at(''); }, 'pub-open': () => { room({ me: 2, n: 5, code: '', play: pub() }); at('', { open: 1 }); },
    report: () => { room({ me: 2, n: 5, code: '', play: pub() }); at('report', { rep: { id: 1, name: NAMES[1] }, repDone: null }); }, 'report-who': () => { room({ me: 2, n: 5, code: '', play: pub() }); at('report', { rep: null, repDone: null }); }, 'report-sent': () => { room({ me: 2, n: 5, code: '', play: pub() }); at('report', { rep: { id: 1, name: NAMES[1] }, repDone: { ok: true, text: 'Your report was sent. An admin looks at it.' } }); },
  });
  // over the race, and the screens around it (T.screens of the other file has the made-up race)
  const shade = c => { document.getElementById('shade').className = c; };
  Object.assign(T.nets, {
    'x-say': () => { const s = room({ me: 2 }), q = F1.NetPlay.of(s); over(s); q.open = performance.now(); q.pick = 3; F1.NetPlay.view.paint(s); },
    'x-watch': () => { const s = room({ me: 2 }); over(s); F1.Game.spectate = true; F1.NetPlay.view.paint(s); F1.NetPlay.view.feed('Maximilian Von D: Nice move'); },
    // qualifying: js/netplay.js quali(ses) and view.grid
    'x-quali': () => { const s = room({ me: 2 }), R = qrows(20); F1.NetPlay.quali = () => ({ mode: 5, left: 134, rows: R, me: 4, waiting: 3 }); over(s); F1.NetPlay.view.paint(s); },
    'x-quali-1': () => { const s = room({ me: 2 }), R = qrows(10); R[4].best = null; R[4].state = 'lap'; R.sort((a, b) => (a.best || 1e9) - (b.best || 1e9)); F1.NetPlay.quali = () => ({ mode: 1, left: null, rows: R, me: 9, waiting: 3 }); over(s); F1.NetPlay.view.paint(s); },
    'x-grid': () => { const s = room({ me: 2 }), R = qrows(20); R[19].best = null; F1.NetPlay.quali = () => null; over(s); F1.NetPlay.view.paint(s); F1.NetPlay.view.grid(s, { rows: R, me: s.me, left: 6 }); F1.NetPlay.view.paint(s); },
    'x-grid-2': () => { const s = room({ me: 1, n: 2 }), R = qrows(6); F1.NetPlay.quali = () => null; over(s); F1.NetPlay.view.paint(s); F1.NetPlay.view.grid(s, { rows: R, me: s.me, left: 6 }); F1.NetPlay.view.paint(s); },
    'x-load': () => { const s = room({ n: 8, state: 'loading' }); s.list().forEach((p, k) => { p.loaded = k % 3 !== 2; p.racing = true; }); T.screens.loading(); F1.Game.state = 'loading'; F1.Net.changed(); },
    'x-load-quali': () => { T.nets['x-load'](); F1.UI.go('loading', Object.assign({}, F1.UI.UI.last.opts, { net: true, span: ['12', 'MINUTES OF QUALIFYING'] })); F1.Net.changed(); },
    'x-load-alone': () => { T.screens.loading(); F1.UI.go('loading', Object.assign({}, F1.UI.UI.last.opts, { net: true, span: ['12', 'MINUTES OF QUALIFYING'] })); }, // (without the list of players)
    'x-load-grid': () => { T.nets['x-load'](); const s = F1.Net.session, R = qrows(20); F1.NetPlay.view.grid(s, { rows: R, me: s.me, left: 6 }); },
    // (a stand-in for the display's middle column: its messages have to stand under the strip)
    'x-quali-says': () => { T.nets['x-quali'](); const s = F1.Net.session; let h = document.getElementById('hud-skin'); if (h) h.remove(); h = document.createElement('div'); h.id = 'hud-skin'; h.style.cssText = 'position:fixed;inset:0;pointer-events:none'; h.innerHTML = '<div class="h-top" style="position:absolute;left:50%;top:20px;transform:translateX(-50%);display:grid;gap:4px"></div>'; for (const t of ['Your lap is in, P2', 'Engineer: box this lap', 'Lap 1']) { const d = document.createElement('div'); d.textContent = t; d.style.cssText = 'padding:6px 60px;background:#c8102e;color:#fff;font:700 18px sans-serif'; h.firstChild.appendChild(d); } document.body.appendChild(h); s.x = 0; setTimeout(() => F1.NetPlay.view.paint(s), 300); setTimeout(() => h.remove(), 9000); },
    // qualifying's display goes over into the next loading page without any news of the room, and the grid is asked for again and again
    'x-late-grid': async () => { T.nets['x-quali'](); const s = F1.Net.session, R = qrows(20); await wait(300); s.state = 'loading'; T.screens.loading(); F1.Game.state = 'loading'; F1.NetPlay.quali = () => null; for (let k = 0; k < 3; k++) { F1.NetPlay.view.grid(s, { rows: R, me: s.me, left: 6 - k }); await wait(500); } },
    // the real display of a race (tools/skinshot_page.js) with all this over it
    'x-hud-quali': async () => { await T.hud('messages'); hudded(room({ me: 2 }), true); await wait(400); },
    'x-hud-two': async () => { await T.hud('race'); hudded(room({ me: 2 }), true); F1.HUD.message('TRACK LIMITS', 'yellow', 'STRIKE 2 OF 3', 9); F1.HUD.message('5 SECOND PENALTY', 'red', 'TRACK LIMITS', 9); F1.HUD.message('SORRY', 'blue', 'Ana', 9); await wait(400); }, // (three in a row under the strip)
    // the stewards' words (js/stewards.js, js/netsim.js) with the longest names there are: 1 the host's own contact, 2 the ruling against the player, 3 against another one
    ...Object.fromEntries([1, 2, 3].map(k => ['x-pen-' + k, async () => { await T.hud('race'); hudded(room({ me: 2 }), true); const [t, c, u] = [['UNDER INVESTIGATION', 'yellow', 'MAXIMILIAN VON D AND WWWWWWWWWWWWWWWW'], ['CAUSING A COLLISION, +10 SEC', 'red', 'CONTACT WITH WWWWWWWWWWWWWWWW'], ['MAXIMILIAN VON D  +10 SEC', 'yellow', 'CAUSING A COLLISION WITH WWWWWWWWWWWWWWWW']][k - 1]; F1.HUD.message(t, c, u, 9); await wait(400); }])),
    'x-hud-say': async () => { await T.hud('race'); const s = room({ me: 2 }); F1.NetPlay.of(s).open = performance.now(); hudded(s, true); await wait(400); F1.NetPlay.of(s).open = performance.now(); },
    // one's own words over the race: the lines, and the box to write in
    'x-chat': () => chatting(''),
    'x-chat-write': () => chatting('Mind the kerb at turn 9'),
    'x-chat-no': async () => {
      await chatting(SWEARING);
      document.querySelector('.np-ask button').click();
    },
    'x-hud-race': async () => { await T.hud('messages'); hudded(room({ me: 2 }), false); await wait(400); },
    // single player: the lines of advice (js/hints.js) on a phone, beside the display and the buttons; what one of them lies on is said
    ...Object.fromEntries([['pit', 'This race needs a pit stop: tap <b>PIT</b> to plan it'], ['long', 'Four wheels past the white line is a <b>strike</b>. From the fourth, each one costs 5 seconds'], ['tyres', 'Cold tyres on the first lap: <b>brake early</b> until they warm up'], ['help', 'A hard one? <b>Brake help</b> in Race setup does the braking for you']].map(([k, t]) => ['x-hint-' + k, async () => {
      await T.hud('later'); const h = document.getElementById('hint'); h.innerHTML = t; h.style.visibility = h.style.translate = ''; h.classList.add('on'); await wait(400);
      const a = h.getBoundingClientRect(), hits = []; for (const x of document.querySelectorAll('#touch *, #hud-skin *')) { const b = x.getBoundingClientRect(); if (x.childElementCount && !x.matches('#touch *') || !b.width || x.matches('.t-steer') || !x.checkVisibility({ opacityProperty: true, visibilityProperty: true }) || !(x.matches('#touch *') || x.textContent.trim())) continue; if (b.right > a.left + 1 && b.left < a.right - 1 && b.bottom > a.top + 1 && b.top < a.bottom - 1) hits.push(x.className + ' "' + x.textContent.trim().slice(0, 14) + '"'); }
      console.error(`HINT ${k}: ${Math.round(a.left)} to ${Math.round(a.right)}, ${Math.round(a.top)} to ${Math.round(a.bottom)} of ${innerWidth}x${innerHeight}, on: ${hits.join(', ') || 'nothing'}`);
    }])),
    'x-results': async () => { saved(wins); const s = room({ n: 8, play: (s, q) => { q.res = 0; q.after = after(); q.table = champ(5, 2); } }); T.screens.results(); const R = F1.Game.race || {}; void R; const o = T.last; void o; F1.Game.net = s.race = { ses: s, alive: () => true, o: {}, lobby() {}, leave() {}, host: true }; F1.Game.state = 'results'; F1.UI.UI.cur && F1.UI.go('results', Object.assign({}, T.res, { race: Object.assign(T.res.race, { net: {} }) })); await wait(300); F1.UI.UI.last.opts.race.net.told || F1.NetPlay.ui.results(s); await wait(200); F1.NetPlay.ui.leaving(48); },
  });
  async function chatting(line) {
    await T.hud('race');
    const s = room({ me: 2 });
    hudded(s, false);
    await wait(400);
    for (const [id, words, quick] of TALK.slice(3)) if (!quick) F1.NetPlay.view.chatter(s.players.get(id).name, words);
    if (!line) return;
    F1.NetPlay.view.write(s);
    document.querySelector('.np-ask input').value = line;
  }
  const hudded = (s, quali) => {
    const R = qrows(20), h = document.getElementById('hint'); F1.NetPlay.quali = quali ? () => ({ mode: 5, left: 134, rows: R, me: 4, waiting: 3 }) : () => null; F1.UI.hide(); shade(''); F1.Game.state = 'race'; F1.Game.paused = false; s.race = { over: false, alive: () => true };
    h.innerHTML = 'Too fast for the next corner. <b>Brake on the red line</b>'; h.classList.add('on'); F1.NetPlay.view.paint(s); setTimeout(() => F1.NetPlay.view.paint(s), 260);
  };
  const over = s => { F1.UI.hide(); shade(''); document.body.style.background = '#51604a'; F1.Game.state = 'race'; F1.Game.paused = false; s.race = { over: false, alive: () => true }; };
  const go0 = F1.UI.go; F1.UI.go = (id, o) => { if (id === 'results') T.res = o; return go0(id, o); };
  T.boot2 = async () => { F1.Game.state = 'menu'; F1.UI.go('net'); for (let k = 0; k < 200 && !(F1.NetUI && document.querySelector('.nx, .mp')); k++) await wait(50); stand(); await wait(500); };
  T.net = async name => {
    document.getElementById('shade').className = 'on'; T.open = null; T.acts = [];
    F1.Game.spectate = false; F1.Game.net = null; F1.Game.state = 'menu'; if (F1.NetPlay.view) F1.NetPlay.view.unlay(); T.want = null; await T.nets[name](); if (name.startsWith('x-')) { await wait(700); return; } F1.UI.go('net'); await frame(); await frame(); if (F1.NetUI.V.tab !== T.want) { F1.NetUI.V.tab = T.want; F1.Net.changed(); } await wait(900);
  };
})(window);
