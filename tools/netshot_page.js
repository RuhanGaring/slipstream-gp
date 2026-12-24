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
    if (F1.Net.session) { F1.Net.session.over = false; F1.Net.session.leave(); }
    F1.Net.last = o.last || ''; if (o.none) { F1.Net.changed(); return null; }
    const me = { name: NAMES[o.me || 0], team: CARS[o.me || 0][0], driver: CARS[o.me || 0][1], set: Object.assign({ mode: 'sim', laps: 8, field: 16, difficulty: 3, weather: 'mixed', safetyCar: 'on', tod: 18, damage: 'full' }, o.set) };
    localStorage.setItem('slip_net', JSON.stringify(Object.assign({ track: 'x' }, me)));
    const s = o.me ? F1.Net.guest(me) : F1.Net.host(me); for (const k of ['pick', 'openRoom', 'invite', 'enterRoom', 'compare', 'prepare', 'start']) { const f = s[k]; s[k] = function (...a) { T.log.push([k, ...a.filter(x => typeof x !== 'function')]); if (k === 'invite') return new Promise(() => {}); if (k === 'enterRoom') { s.state = 'joining'; s.code = a[0]; } void f; }; }
    s.leave = () => { s.over = true; F1.Net.last = 'left'; s.end('left'); };
    s.state = o.state || 'lobby'; s.set = F1.Net.cleanSet(me.set); s.players.clear(); const L = F1.Tracks.list(), d = o.track === null ? null : L[o.track || 3];
    s.track = d ? { n: 1, id: d.id, name: d.name, kind: 'game', print: o.print === '' ? '' : 'abc' } : null; s.local = d && d.id; s.trk = o.trk || 'ok'; s.my.ready = !!(o.who && o.who[o.me] && o.who[o.me].ready); s.prep = 100;
    for (let k = 0; k < (o.n || 8); k++) s.players.set(k, Object.assign({ id: k, name: NAMES[k], team: CARS[k][0], driver: CARS[k][1], ready: !!k, trk: 'ok', prep: 100, rtt: MS[k], away: false, heard: performance.now() }, k && !o.me ? { d: dead } : {}, o.who && o.who[k]));
    if (o.me) { s.me = o.me; s.link = dead; s.code = o.code === '' ? '' : 'K7M4PX'; } else if (o.code !== '') s.cloud = { code: o.code || 'K7M4PX', state: o.cloud || 'open' };
    s.said = o.said || ''; if (s.wait && o.wait != null) s.wait = () => o.wait; if (o.end) { s.over = false; }
    if (o.play) o.play(s, F1.NetPlay.of(s)); F1.Net.changed(); return s;
  }
  T.room = room;
  const vote = (mine, got) => (s, q) => { const L = F1.Tracks.list(), of = [3, 8, 19, 12].map(k => [L[k].id, L[k].name]); q.n = 1; q.vote = { n: 1, of, track: 1, t0: performance.now(), end: performance.now() + 14600, got: new Map(), by: s.host ? null : got, away: 0, mine }; if (s.host) got.forEach((a, k) => a.forEach(p => q.vote.got.set(p, k))); };
  const ROWS = (n = 16) => { const c = CARS.map((c, k) => [k, NAMES[k], c[0], c[1], 1]); for (const d of [0, 1]) for (let t = 0; t < 10 && c.length < n; t++) if (!c.some(x => x[2] === t && x[3] === d)) c.push([-1, D.TEAMS[t].drivers[d][0] + ' ' + D.TEAMS[t].drivers[d][1], t, d, 0]); return c; };
  const ORDER = [2, 0, 9, 1, 5, 8, 3, 10, 6, 4, 11, 12, 7, 13, 14, 15], WAS = [0, 2, 1, 5, 3, 4, 7, 6, 8, 12, 9, 10, 11, 13, 14, 15];
  const after = n => { const R = ROWS(); return { track: F1.Tracks.list()[3].name, laps: 8, rows: ORDER.slice(0, n || 16).map((k, p) => [...R[k], [4, 1, 2, 9, 3, 5, 7, 6, 12, 8, 10, 11, 16, 14, 15, 13][p], p ? 1.2 * p + p * p * 0.31 : 0, p > 13 ? 1 : 0, p === 12 ? 1 : 0, p === 12 ? 0 : D.POINTS[p] || 0, p === 12 ? 0 : 82.114 + (p * 7 % 5) * 0.31 + p * 0.1]), fast: 0, gain: [3, 5], clean: [1, 0] }; };
  const champ = (of, done) => { const R = ROWS(), L = F1.Tracks.list(); return { of, done, rows: done ? ORDER.map((k, p) => [...R[k], Math.max(0, Math.round((16 - p) ** 1.55 * done / 2.4)), p < 2 ? Math.min(done, 3 - p) : 0, 1, done > 1 ? WAS.indexOf(k) + 1 : 0, D.POINTS[p] || 0]).map(r => { r[6 + 0] = r[6]; return [r[0], r[1], r[2], r[3], r[5], r[6], r[4], r[8], r[9]]; }) : [], rounds: Array.from({ length: done }, (_, k) => [L[k * 2 + 3].name, NAMES[[2, 0, 1, 2, 5, 0, 2, 3, 0, 2][k]]]) }; };
  const saved = v => { localStorage.removeItem('slip_net_room'); localStorage.removeItem('slip_net_last'); localStorage.removeItem('slip_net_wins'); if (v) for (const k in v) localStorage.setItem(k, JSON.stringify(v[k])); };
  T.V = null; // (js/netui.js: where one is, F1.NetUI.V)
  const at = (v, o) => { const V = F1.NetUI.V; if (V) Object.assign(V, { at: '', err: '', code: '', offer: null, link: '', copied: '', room: '', asked: 0 }, ['rules', 'talk', 'result', 'table'].includes(v) ? { at: '', tab: v } : { at: v || '', tab: 'grid' }, o); T.want = V && V.tab; };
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
    'join-link': () => { saved(); room({ none: 1 }); at('join', { room: 'K7M4PX', asked: 1 }); },
    joining: () => { room({ me: 1, n: 0, state: 'joining' }); at('join'); F1.Net.session.players.clear(); },
    answer: () => { room({ me: 1, state: 'joining', code: '' }); at('answer', { code: 'AbC3'.repeat(33) }); },
    invite: () => { const s = room({ n: 2, code: '' }); s.invites.set(7, { id: 7, state: 'open' }); at('invite', { offer: { id: 7, code: 'AbC3-xY9'.repeat(16) } }); },
    'lobby-1': () => { room({ n: 1, wait: 'alone' }); at(''); },
    'lobby-2': () => { room({ n: 2, who: { 1: { ready: false } }, wait: 'ready' }); at(''); },
    lobby: () => { saved(wins); room({ who: { 3: { ready: false }, 5: { prep: 60, ready: false }, 7: { trk: 'busy', ready: false } }, wait: 'checking', play: (s, q) => { q.said.set(2, { k: 0, t: performance.now() }); q.log = [{ id: 2, k: 0, t: performance.now() }]; } }); at(''); },
    'lobby-go': () => { room({ n: 6, wait: '' }); at(''); },
    'lobby-guest': () => { room({ me: 2, who: { 2: { ready: false }, 3: { ready: false } }, play: (s, q) => { q.base = Object.assign({}, s.set, { laps: 5, weather: 'dry' }); } }); at(''); },
    'lobby-ready': () => { room({ me: 2, n: 5, who: { 2: { ready: true } } }); at(''); },
    'lobby-none': () => { room({ me: 2, n: 3, trk: 'none', who: { 2: { ready: false, trk: 'none' } } }); at(''); },
    'lobby-down': () => { room({ n: 3, cloud: 'down', wait: '' }); at(''); },
    'lobby-watch': () => { room({ me: 2, n: 4, who: { 0: { away: true, ready: false }, 1: { away: true, ready: false }, 3: { away: true, ready: false }, 2: { ready: false, prep: 40 } }, play: (s, q) => { q.on = 1; } }); at(''); },
    circuits: () => { room({ wait: '' }); at('circuits'); },
    rules: () => { room({ wait: '' }); at('rules'); },
    modes: () => { room({ wait: '' }); at('modes'); },
    car: () => { room({ wait: '' }); at('car'); },
    talk: () => { room({ play: (s, q) => { const t = performance.now(); q.log = [[2, 0], [1, 6], [0, 3], [4, 7], [3, 1]].map(([id, k], j) => ({ id, k, t: t - (60 - j * 9) * 1000 })); q.mute.add(3); } }); at('talk'); },
    vote: () => { room({ me: 2, who: { 3: { away: true } }, play: vote(1, [[0, 5], [1, 2, 4, 6], [], [7]]) }); at(''); },
    'vote-host': () => { room({ n: 4, play: vote(null, [[1], [2, 3], [], []]) }); at(''); },
    result: () => { saved(wins); room({ me: 2, play: (s, q) => { q.after = after(); vote(null, [[0], [1], [], []])(s, q); } }); at('result'); },
    'result-2': () => { saved(wins); room({ n: 2, play: (s, q) => { q.after = after(6); } }); at('result'); },
    table: () => { room({ me: 2, set: { champ: 5 }, play: (s, q) => { q.table = champ(5, 2); q.after = after(); } }); at('table'); },
    'table-10': () => { room({ set: { champ: 10 }, play: (s, q) => { q.table = champ(10, 9); q.after = after(); } }); at('table'); },
    'table-start': () => { room({ n: 3, set: { champ: 4 }, play: (s, q) => { q.table = champ(4, 0); } }); at('table'); },
    podium: () => { room({ me: 2, set: { champ: 5 }, play: (s, q) => { q.table = champ(5, 5); q.after = after(); } }); at('table'); },
    teams: () => { const K = F1.NetPlay.KINDS; if (!K.includes('teams')) K.push('teams', 'attack', 'knockout', 'coop'); const s = room({ n: 5, wait: '' }), f = F1.NetPlay.room; s.set.kind = 'teams'; F1.NetPlay.room = S => Object.assign(f(S), { sides: [[0, 2, 4], [1, 3]] }); setTimeout(() => { F1.NetPlay.room = f; }, 2500); at(''); F1.Net.changed(); },
  };
  // over the race, and the screens around it (T.screens of the other file has the made-up race)
  const shade = c => { document.getElementById('shade').className = c; };
  Object.assign(T.nets, {
    'x-say': () => { const s = room({ me: 2 }), q = F1.NetPlay.of(s); over(s); q.open = performance.now(); q.pick = 3; F1.NetPlay.view.paint(s); },
    'x-watch': () => { const s = room({ me: 2 }); over(s); F1.Game.spectate = true; F1.NetPlay.view.paint(s); F1.NetPlay.view.feed('Maximilian Von D: Nice move'); },
    'x-load': () => { const s = room({ n: 8, state: 'loading' }); s.list().forEach((p, k) => { p.loaded = k % 3 !== 2; p.racing = true; }); T.screens.loading(); F1.Game.state = 'loading'; F1.Net.changed(); },
    'x-results': async () => { saved(wins); const s = room({ n: 8, play: (s, q) => { q.after = after(); q.table = champ(5, 2); } }); T.screens.results(); const R = F1.Game.race || {}; void R; const o = T.last; void o; F1.Game.net = s.race = { ses: s, o: {}, lobby() {}, leave() {}, host: true }; F1.Game.state = 'results'; F1.UI.UI.cur && F1.UI.go('results', Object.assign({}, T.res, { race: Object.assign(T.res.race, { net: {} }) })); await wait(300); F1.NetPlay.ui.results(s); F1.NetPlay.ui.leaving(48); },
  });
  const over = s => { F1.UI.hide(); shade(''); document.body.style.background = '#51604a'; F1.Game.state = 'race'; F1.Game.paused = false; s.race = { over: false }; };
  const go0 = F1.UI.go; F1.UI.go = (id, o) => { if (id === 'results') T.res = o; return go0(id, o); };
  T.boot2 = async () => { F1.Game.state = 'menu'; F1.UI.go('net'); for (let k = 0; k < 200 && !(F1.NetUI && document.querySelector('.nx, .mp')); k++) await wait(50); await wait(500); };
  T.net = async name => {
    document.getElementById('shade').className = 'on'; const K = F1.NetPlay.KINDS; if (name !== 'teams' && name !== 'modes') K.length = 1; if (name === 'modes' && K.length < 2) K.push('teams', 'attack', 'knockout', 'coop');
    F1.Game.spectate = false; F1.Game.net = null; F1.Game.state = 'menu'; if (F1.NetPlay.view) F1.NetPlay.view.unlay(); T.want = null; await T.nets[name](); if (name.startsWith('x-')) { await wait(700); return; } F1.UI.go('net'); await frame(); await frame(); if (F1.NetUI.V.tab !== T.want) { F1.NetUI.V.tab = T.want; F1.Net.changed(); } await wait(900);
  };
})(window);
