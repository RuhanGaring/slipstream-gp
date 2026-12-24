// Multiplayer, what a room does beyond one race (docs/multiplayer.md): the vote for the next circuit, a rematch, and
// watching for whoever comes in while a race is on. Loaded with js/net.js when Multiplayer is opened, never before.
// Its messages are one kind of their own ('play', Net.plug in js/net.js): the host keeps the state of the room (ses.play)
// and tells it to all, a guest asks. What comes in is checked item by item against the two tables below, then judged
// where it is used. Names and circuits from outside go on the page with textContent only (js/netui.js).
(function (G) {
  'use strict';
  const F1 = G.F1, U = F1.U, Net = F1.Net, NS = F1.NetSim;
  if (!Net || !Net.plug) return;
  const { is, fits } = NS, now = () => performance.now(), OPT = f => is.or(is.nil, f);
  const P = {
    vote: 25,     // s, the vote for the next circuit
    voteBack: 12, // s it still lasts for whoever comes back from the race late
    voteMax: 70,  // s, never longer than this in all
    stay: 60,     // s on the race's results before the lobby comes by itself
    after: 5,     // s after the own flag, or after retiring, before one watches the others
    read: 3500,   // ms the times of a qualifying stand before the race is made ready
    say: 3, sayEvery: 2.5, // quick messages at once, and s until there is one more
    shown: 7,     // s a message stands at a name
    held: 4,      // s that somebody who comes back waits for their old connection to be given up
    old: 12,      // h a championship can be taken up again after the host's page has gone
    empty: 0.25,  // h the same for a room without one
    share: 0.75,  // of a race that was cut short, for it to count
    friends: 200, // names in the book of wins against each friend
    near: 60,     // steps: a watcher this close to the host's race has caught up with it
  };

  // All that can be said. It goes out as its number: nobody can send words of their own, and there is no one to watch over them
  const SAY = ['Good race', 'Sorry', 'My fault', 'Nice move', 'Go ahead', 'Box this lap', 'Thanks', 'One more?'], INLOBBY = [0, 1, 2, 3, 6, 7];

  // ---------- what the messages look like ----------
  const KEY = is.text(24, /^[a-z0-9]{12,24}$/), ROW = is.row(is.int(-1, 99), NAME_(), is.int(0, 99), is.int(0, 1), is.int(0, 9999), is.int(0, 99), is.bit, is.int(0, 99), is.int(0, 25));
  function NAME_() { return is.text(200); }
  const TRACK = is.text(120, /^[\w.@:+-]{1,120}$/), NAME = is.text(200), N = is.int(0, 1e6), PLAYER = is.int(0, 99);
  const FROM_GUEST = {
    vote: is.row(is.any, N, is.int(0, 3)), // for choice k of vote n
    here: is.row(is.any, is.int(0, 255)),  // a watcher has caught up with race rn
    claim: is.row(is.any, KEY),            // I was here before, with this key
    say: is.row(is.any, is.int(0, SAY.length - 1)),
    side: is.row(is.any, is.bit),          // the team I want to drive for
  };
  const FROM_HOST = {
    // the room as it stands. on: a race is on; load: the host's page is still starting; vote: number, choices, ms left, who is for each; told: how the last vote ended; sides: each player's team, 0 or 1
    room: is.row(is.any, is.obj({ on: is.bit, load: OPT(is.bit), vote: OPT(is.obj({ n: N, of: is.list(1, 4, is.row(TRACK, NAME)), ms: is.num(0, 2e5), got: is.list(1, 4, is.list(0, 20, PLAYER)) })), told: OPT(is.row(is.one('vote', 'host', 'again'), NAME)), sides: is.list(0, 20, is.row(PLAYER, is.bit)) })),
  };

  // the key by which this room knows the player again: the room's number, the key
  FROM_HOST.key = is.row(is.any, KEY, KEY);
  const SIDES = OPT(is.row(is.int(0, 9999), is.int(0, 9999))); // the two teams' points, in a team race
  // the championship: races in all, races done, and a row each: player number (-1: not here, or an AI driver), name, team, driver, points, wins, a person?, the place before the last race (0: none), the points of the last race. rounds: circuit and winner of each
  FROM_HOST.champ = is.row(is.any, OPT(is.obj({ of: is.int(2, 10), done: is.int(0, 10), rows: is.list(0, 64, ROW), rounds: is.list(0, 10, is.row(NAME, NAME)), sides: SIDES })));
  FROM_HOST.sides = is.row(is.any, is.int(0, 255), is.list(2, 20, is.int(-1, 1))); // race rn: the team of each car, -1 none
  FROM_HOST.say = is.row(is.any, PLAYER, is.int(0, SAY.length - 1)); // (who, what)
  // The last race, for whoever is back in the lobby. kind of race; of: each row's team, sides: their points. rows, by place: player number (-1: an AI driver, or not here), name, team,
  // driver, a person?, grid place, s behind the winner, laps down, out?, points, best lap (0: none). pole: who was quickest in the qualifying. Then by the row's
  // number: the fastest lap, the most places gained and how many, the fewest contacts and warnings and how many.
  // cut: the race ended early because the host was gone; 1: it counts as it stood, 2: too short, it does not
  const SEC = is.num(0, 1e5);
  // the AI drivers' times in the qualifying of race rn, and when each is shown (s after the start): the host works them out once
  FROM_HOST.qai = is.row(is.any, is.int(0, 255), is.list(0, 20, is.row(is.int(0, 99), is.int(0, 1), is.num(5, 5000), is.num(0, 5000))));
  FROM_HOST.after = is.row(is.any, OPT(is.obj({ kind: is.one(...Net.SETS.kind), of: is.list(0, 20, is.int(-1, 1)), sides: SIDES, cut: OPT(is.int(0, 2)), pole: OPT(NAME), track: NAME, laps: is.int(0, 999), rows: is.list(1, 20, is.row(is.int(-1, 99), NAME, is.int(0, 99), is.int(0, 1), is.bit, is.int(0, 20), SEC, is.int(0, 999), is.bit, is.int(0, 25), SEC)), fast: is.int(-1, 19), gain: is.row(is.int(-1, 19), is.int(0, 19)), clean: is.row(is.int(-1, 19), is.int(0, 9999)) })));

  // ---------- a room's state ----------
  // (made when a session is first seen, on the host's machine and on a guest's)
  const fresh = () => ({ sid: some(16), keys: new Map(), cars: {}, champ: null, after: null, tally: {}, n: 0, on: 0, vote: null, told: null, again: false, auto: new Set(), R: null, at: 0, sureT: -1e9, said: new Map(), mute: new Set(), rate: { n: P.say, t: 0 }, log: [], base: null, side: new Map(), sides: null, warn: 0, outs: null, open: 0, pick: 0, load: 0, want: null, savedT: -1e9, savedAt: 0 });
  const of = ses => ses.play || (ses.play = fresh());
  const some = n => { const a = new Uint8Array(n); crypto.getRandomValues(a); return [...a].map(v => 'abcdefghijklmnopqrstuvwxyz234567'[v & 31]).join(''); };
  const get = k => { try { return JSON.parse(localStorage.getItem(k)); } catch (e) { return null; } }, put = (k, v) => { try { if (v == null) localStorage.removeItem(k); else localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* private window */ } };
  const clean = (t, n = 40) => NS.cleanName(t, n) || 'Circuit';
  function view(ses) {
    const q = of(ses), V = q.vote;
    return { on: ses.state === 'lobby' ? 0 : 1, load: q.load ? 1 : 0, vote: V ? { n: V.n, of: V.of, ms: Math.max(0, Math.round(V.end - now())), got: by(V) } : null, told: q.told, sides: ses.set.kind === 'teams' ? ses.list().map(p => [p.id, q.side.get(p.id) || 0]) : [] };
  }
  const by = V => V.by || V.of.map((_, k) => [...V.got].filter(g => g[1] === k).map(g => g[0])), count = V => by(V).map(a => a.length);
  // to everybody, five times a second at most
  function push(ses) {
    const q = of(ses); if (!ses.host || q.wait || ses.over) return; const left = 200 - (now() - q.at);
    if (left > 0) { q.wait = setTimeout(() => { q.wait = 0; push(ses); }, left); return; }
    q.at = now(); const m = ['room', view(ses)]; ses.tellAll('play', m); redraw(ses);
  }

  // ---------- the vote ----------
  // the same circuit again, and three others that everybody has: the game's own
  function choices(ses) {
    const T = F1.Tracks, L = (T.list ? T.list() : T.DEFS).filter(d => !d.imported && d.id !== ses.track.id && !(T.missing && T.missing(d.id))), out = [[ses.track.id, ses.track.name]];
    while (out.length < 4 && L.length) { const d = L.splice(Math.floor(Math.random() * L.length), 1)[0]; out.push([d.id, clean(d.name)]); }
    return out;
  }
  function open(ses) {
    const q = of(ses); q.told = null; q.vote = null;
    if (ses.host && ses.track && ses.players.size > 1) q.vote = { n: ++q.n, of: choices(ses), track: ses.track.n, t0: now(), end: now() + P.vote * 1000, got: new Map(), away: 0 };
    push(ses);
  }
  // a vote counts for whoever is in the room, and may be changed until the end
  function cast(ses, id, n, k) {
    const q = of(ses), V = q.vote; if (!V || V.n !== n || k >= V.of.length || !ses.players.has(id)) return;
    V.got.set(id, k); push(ses);
  }
  // most votes win; between equals the lot decides; nobody voted: the same again. Whoever voted counts as ready
  function decide(ses) {
    const q = of(ses), V = q.vote; if (!V) return; const c = count(V), top = Math.max(...c), best = top ? V.of.filter((_, k) => c[k] === top) : [V.of[0]], w = best[Math.floor(Math.random() * best.length)];
    q.auto = new Set(V.got.keys()); q.vote = null; q.told = ['vote', w[1]];
    if (w[0] !== ses.track.id) ses.pick(w[0]);
    push(ses);
  }
  // the host does not wait for the vote: the same circuit once more, or one of their own choice
  function overrule(ses, how) { const q = of(ses), V = q.vote; if (!V && how !== 'again') return; q.auto = new Set(V && how === 'again' ? V.got.keys() : []); q.vote = null; q.told = [how, ses.track.name]; push(ses); }

  // ---------- whoever comes in while a race is on ----------
  // As soon as their circuit is ready they get the race's own start message with watch in it, build the same race without a
  // car of their own and run it at full speed to where the host's stands. Only then are they sent anything of the race.
  function watchers(ses) {
    const R = ses.race, on = R && R.t0 && R.race && !R.race.done && !R.race.chequered;
    for (const p of ses.players.values()) {
      if (!p.d) continue;
      if (p.watching && p.watching === ses.rn && !p.away) { p.watching = 0; p.racing = false; if (R) R.mail({ drop: p.id }); continue; } // (back in the lobby: the race has forgotten them)
      if (p.watching && R && p.loaded && !p.sent) { p.sent = true; p.d.event(R.back ? ['go', ses.rn, R.back] : ['go', ses.rn]); }
      if (!on || p.racing || p.away || p.watched === ses.rn || p.trk !== 'ok' || (p.prep | 0) < 100) continue;
      p.watching = p.watched = ses.rn; p.away = true; p.loaded = p.sent = false; p.d.event(['start', Object.assign({}, R.o, { watch: 1, grid: R.grid0 || R.o.grid })]); ses.tell();
    }
  }
  function here(ses, p, rn) { if (!ses.race || rn !== ses.rn || p.watching !== rn || p.racing) return; p.racing = true; ses.race.mail({ join: p.id }); }

  // ---------- the same player again ----------
  // Whoever comes in gets a key, made at random for this room; their browser keeps it. Coming back they show it, and the
  // points are theirs again. It says nothing about them, and nobody else is told it.
  function issue(ses, p) { const q = of(ses); p.key = some(16); q.keys.set(p.key, p.name); ses.tellOne(p.id, 'play', ['key', q.sid, p.key]); }
  function claim(ses, p, key, t0) {
    const q = of(ses), t = now(); if (ses.over || ses.players.get(p.id) !== p || p.key === key || !q.keys.has(key) || p.claimed && !t0) return; p.claimed = true;
    const o = [...ses.players.values()].find(o => o !== p && o.key === key);
    // (the connection they had may not have been given up yet; if it still talks, it is another window with the same key)
    if (o && t - o.heard < 2500) { if (t - (t0 || t) < P.held * 1000) { p.asks = t; setTimeout(() => claim(ses, p, key, t0 || t), 400); } return; }
    if (o) { o.d.close(); ses.lost(o, true); } p.asks = 0;
    q.keys.delete(p.key); p.key = key; q.keys.set(key, p.name); ses.tellOne(p.id, 'play', ['key', q.sid, key]); if (q.last) tellAfter(ses); told(ses);
  }
  // the guest's side: the keys of the last twenty rooms
  function given(ses, sid, key) {
    const K = get('slip_net_keys'), all = K && typeof K === 'object' && !Array.isArray(K) ? K : {}, had = Array.isArray(all[sid]) && KEY(all[sid][0]) ? all[sid][0] : ''; const q = of(ses);
    if (had && had !== key && !q.shown) { q.shown = true; ses.toHost('play', ['claim', had]); return; }
    all[sid] = [key, Date.now()]; const L = Object.keys(all).sort((a, b) => (all[b][1] || 0) - (all[a][1] || 0)); for (const k of L.slice(20)) delete all[k]; put('slip_net_keys', all);
  }

  // ---------- the championship ----------
  // The host's table: a row for each player, known by their key, and for each AI driver, known by their car. Points by
  // place alone, none for whoever is not home. A car the AI has driven on for a player who left still scores for them.
  const home = (ses, c) => !c.retired && (c.finished || !!ses.cut), points = (ses, c, k) => (home(ses, c) ? F1.Data.POINTS[k] || 0 : 0);
  // How much of a race was driven, 0 to 1. ses.cut (js/net.js): the host was gone and the race ended as it stood
  let lastSet = null;
  const share = (race, set = lastSet) => { const W = race && (race.result || race.order || [])[0], v = !W || !set ? 0 : set.kind === 'attack' ? (race.time - (race.startTime || 0)) / (set.mins * 60) : W.dist / (race.track.L * race.laps); return v > 0 ? Math.min(1, v) : 0; };
  const order = rows => rows.slice().sort((a, b) => { if (b.pts !== a.pts) return b.pts - a.pts; for (let k = 1; k < 21; k++) { const d = b.pos.filter(x => x === k).length - a.pos.filter(x => x === k).length; if (d) return d; } return a.n - b.n; });
  const driver = (t, d) => { const x = F1.Data.TEAMS[t] && F1.Data.TEAMS[t].drivers[d]; return x ? x[0] + ' ' + x[1] : 'AI driver'; };
  function standing(ses) {
    const C = of(ses).champ; if (!C) return null; const L = ses.list();
    return { of: C.of, done: C.done, rows: order(C.rows).slice(0, 64).map(r => { const p = r.ai ? null : L.find(p => p.key === r.key); return [p ? p.id : -1, p ? p.name : r.name, r.team, r.driver, r.pts, r.pos.filter(x => x === 1).length, r.ai ? 0 : 1, r.was || 0, r.add || 0]; }), rounds: C.rounds || [], sides: C.sides || null };
  }
  // the standings to everybody, and to this browser's memory
  function told(ses) { if (!ses.host || ses.over) return; const q = of(ses), C = standing(ses); q.table = C; ses.tellAll('play', ['champ', C]); save(ses); redraw(ses); }
  function entrants(ses, o) {
    const q = of(ses), n = o.set.champ | 0; q.cars = {}; for (const k in o.who) { const p = ses.players.get(o.who[k]); if (p && !p.key) p.key = p.d ? some(16) : 'host'; q.cars[k] = p ? p.key : ''; }
    if (!n) q.champ = null; else if (!q.champ || q.champ.done >= q.champ.of) q.champ = { of: n, done: 0, rows: [], sides: o.set.kind === 'teams' ? [0, 0] : null };
  }
  function score(ses, o, res) {
    const q = of(ses), C = q.champ; if (!C || C.done >= C.of) return; order(C.rows).forEach((r, i) => { r.was = i + 1; r.add = 0; }); C.done++; (C.rounds || (C.rounds = [])).push([q.last.track, after(ses).rows[0][1]]);
    res.forEach((c, k) => {
      const [t, d] = o.cars[c.id], key = q.cars[c.id] || 'ai' + (t * 2 + d), ai = !q.cars[c.id]; let r = C.rows.find(r => r.key === key); if (!r) C.rows.push(r = { key, ai, name: '', team: t, driver: d, pts: 0, pos: [], n: C.rows.length });
      r.name = ai ? driver(t, d) : clean(o.names[c.id], 16); r.team = t; r.driver = d; r.pts += r.add = points(ses, c, k); r.pos.push(home(ses, c) ? k + 1 : 0);
    });
    if (C.sides && q.last.sides) q.last.sides.forEach((p, k) => { C.sides[k] += p; });
    told(ses);
  }
  // What a host needs to go on after their page was reloaded or closed: kept in their own browser, for the same room code.
  // Of a race that is on, how it stands. gone: when the page went; none while it is there
  function save(ses, gone) {
    const q = of(ses), C = q.champ && q.champ.done < q.champ.of ? q.champ : null, R = ses.cloud; q.savedT = now(); if (!R && !(C && C.done)) { if (q.saved) { q.saved = ''; put('slip_net_room', null); } return; }
    const X = q.R && q.R.race, o = X && q.R.o, race = X && !X.done && q.R.t0 && !o.q ? { share: share(X, o.set), kind: o.set.kind, by: X.byLap ? 1 : 0, laps: X.laps | 0, cars: o.cars.map(c => [c[0], c[1]]), keys: o.cars.map((_, i) => q.cars[i] || ''), names: o.cars.map((_, i) => clean(o.names[i] || '', 16)), order: X.order.map(c => [c.id, c.retired ? 1 : 0, U.clamp(c.gridPos | 0, 0, 20), c.bestLap > 0 && c.bestLap < 1e5 ? c.bestLap : 0]), sides: q.sides ? q.sides.slice(0, o.cars.length) : null } : null;
    const S = { v: 2, sid: q.sid, me: { name: ses.my.name, team: ses.my.team, driver: ses.my.driver }, keys: [...q.keys].slice(-200), codes: [...(ses.codes || [])].slice(-60), champ: C, set: ses.set, track: ses.track ? ses.track.id : q.want ? q.want[0] : '', name: clean(ses.track ? ses.track.name : q.want && q.want[1]), code: R ? R.code : '', key: R ? R.key : '', race }, s = JSON.stringify(S);
    if (s === q.saved && !gone && now() - q.savedAt < 30000) return; q.saved = s; q.savedAt = now(); put('slip_net_room', Object.assign({ at: Date.now() }, gone ? { gone: Date.now() } : null, S));
  }
  const tab = v => { try { if (v === undefined) return sessionStorage.getItem('slip_net_tab'); if (v) sessionStorage.setItem('slip_net_tab', v); else sessionStorage.removeItem('slip_net_tab'); } catch (e) { /* private window */ } return null; };
  // the host leaves on purpose: only a championship under way stays
  function forget(q) { tab(''); if (q.saved && !(q.champ && q.champ.done && q.champ.done < q.champ.of)) put('slip_net_room', null); q.saved = ''; }
  if (typeof window !== 'undefined' && window.addEventListener) window.addEventListener('pagehide', () => { const s = Net.session; if (s && s.host && s.cloud) { save(s, true); tab(of(s).sid); } });
  function stored() {
    const S = get('slip_net_room'), nT = F1.Data.TEAMS.length, n = S && S.race && Array.isArray(S.race.cars) ? S.race.cars.length : 0, car = is.int(0, n - 1);
    const row = is.obj({ key: is.text(24), ai: is.bool, name: NAME, team: is.int(0, nT - 1), driver: is.int(0, 1), pts: is.int(0, 9999), pos: is.list(0, 10, is.int(0, 20)), n: is.int(0, 99), was: OPT(is.int(0, 64)), add: OPT(is.int(0, 25)) });
    const champ = is.obj({ of: is.int(2, 10), done: is.int(0, 9), rows: is.list(0, 64, row), rounds: OPT(is.list(0, 9, is.row(NAME, NAME))), sides: SIDES });
    const race = is.obj({ share: is.num(0, 1), kind: is.one(...Net.SETS.kind), by: is.bit, laps: is.int(0, 999), cars: is.list(1, 20, is.row(is.int(0, nT - 1), is.int(0, 1))), keys: is.list(n, n, is.text(24)), names: is.list(n, n, NAME), order: is.list(n, n, is.row(car, is.bit, is.int(0, 20), is.num(0, 1e5))), sides: OPT(is.list(n, n, is.int(-1, 1))) });
    if (!is.obj({ v: is.int(2, 2), at: is.num(0, 1e14), gone: OPT(is.num(0, 1e14)), sid: KEY, me: is.obj({ name: NAME, team: is.int(0, nT - 1), driver: is.int(0, 1) }), keys: is.list(0, 200, is.row(KEY, NAME)), codes: OPT(is.list(0, 60, is.row(NAME, is.text(3)))), champ: OPT(champ), track: is.text(200), name: NAME, code: is.text(12), key: is.text(64), race: OPT(race) })(S)) return null;
    const c = S.champ; if (S.race && new Set(S.race.order.map(r => r[0])).size !== n) S.race = null; if (c && c.done >= c.of) S.champ = null;
    return Date.now() - S.at < (S.champ && S.champ.done ? P.old : P.empty) * 36e5 && (S.code && S.key || S.champ && S.champ.done) ? S : null;
  }
  // a championship to go on with; any room of one's own to open again
  function saved() { const S = stored(); return S && S.champ && S.champ.done ? S : null; }
  function kept() { const S = stored(); return S && S.code ? { code: S.code, done: S.champ ? S.champ.done : 0, of: S.champ ? S.champ.of : 0 } : null; }
  // the host's page is back: the same room (same code and key) with its championship, the players come in again
  function resume(me, early) {
    const S = stored(); if (!S) return null; const ses = Net.host(Object.assign({}, me, { set: S.set })), q = of(ses); tab(''); q.sid = S.sid; q.keys = new Map(S.keys); ses.codes = new Map((S.codes || []).filter(c => NS.isCode(c[1]))); q.champ = S.champ; ses.players.get(0).key = 'host';
    if (S.code && S.key) ses.cloud = { code: S.code, key: S.key, state: 'opening', n: 0, asked: new Set(), tok: 10, tokT: now() };
    if (early) { q.load = 1; q.want = [S.track, S.name]; } else if (F1.Tracks.byId(S.track)) ses.pick(S.track); if (S.race) stood(ses, S); told(ses); save(ses); return ses;
  }
  // the race the page went away in: as it stood when it was last kept
  function stood(ses, S) {
    const q = of(ses), X = S.race, o = { rn: -1, who: {}, cars: X.cars, names: X.names, set: { kind: X.kind }, track: S.name }; X.keys.forEach((k, i) => { if (k) o.who[i] = -1; }); q.cars = Object.assign({}, X.keys); q.sides = X.sides || null; q.tally = {};
    const res = X.order.map(r => ({ id: r[0], retired: !!r[1], finished: false, gridPos: r[2], bestLap: r[3], lapTimes: [] })); ses.cut = true; q.last = summary(ses, o, { laps: X.laps, byLap: !!X.by, fastest: null }, res, X.share); if (X.share >= P.share) score(ses, o, res); q.sides = null; ses.cut = null;
  }
  // Loaded anew, not opened a second time: the same tab, whose page said when it went, a moment ago. Then without asking,
  // and as soon as the menus are there: the players come in and are told that the host is loading. loaded: the game is ready
  function comeback() {
    const S = tab() && !Net.session ? stored() : null, sid = tab(); tab(''); if (!S || S.sid !== sid || !S.gone || !S.code || Net.can() || Date.now() - S.gone > Net.CFG.back * 1000) return null;
    const ses = resume(S.me, true); ses.openRoom(Net.cloudWire); return ses;
  }
  function loaded(ses) {
    const q = of(ses), T = F1.Tracks, w = q.want; if (ses.over || !q.load) return; q.load = 0; q.want = null;
    if (!ses.track) { const d = w && T.byId(w[0]) ? w[0] : ((T.list ? T.list() : T.DEFS)[0] || {}).id; if (d) ses.pick(d); } push(ses); save(ses);
  }
  function endChamp(ses) { const q = of(ses); q.champ = null; ses.setup(ses.set.kind === 'coop' ? { champ: 0, kind: 'race' } : { champ: 0 }); told(ses); }

  // ---------- after a race ----------
  // contacts and warnings of each player's car, as its own machine tells them (js/netsim.js: imp, a bump that is over; hit,
  // a knock that did damage; car, with its warnings and penalties)
  function tally(q, o, e, from) {
    if (!Array.isArray(e) || !Number.isInteger(e[1]) || o.who[e[1]] !== from) return; const t = q.tally[e[1]] || (q.tally[e[1]] = { imp: 0, rec: 0 });
    if (e[0] === 'imp' && t.imp < 999) t.imp++; else if (e[0] === 'car' && Number.isInteger(e[5]) && e[4] >= 0) t.rec = Math.min(999, Math.max(t.rec, e[5] + Math.round(Math.min(600, e[4]) / 5)));
  }
  // the race as the host's page has it: by keys here, by the players' present numbers when it is told
  function summary(ses, o, race, res, far) {
    const q = of(ses), man = c => o.who[c.id] != null, W = res[0], sec0 = c => (c.finished && W.finished ? c.finishTime + (c.penalty || 0) - W.finishTime - (W.penalty || 0) : 0), F = race.fastest && race.fastest.car, S = { kind: o.set.kind, of: res.map(c => (q.sides ? q.sides[c.id] : -1)), sides: q.sides ? [0, 1].map(s => res.reduce((n, c, k) => n + (q.sides[c.id] === s ? points(ses, c, k) : 0), 0)) : null, cut: ses.cut ? (far >= P.share ? 1 : 2) : 0, pole: o.best && q.pole || null, track: clean(o.track || ses.track && ses.track.name), laps: race.laps | 0, rows: [], fast: F && F.bestLap ? res.indexOf(F) : -1, gain: [-1, 0], clean: [-1, 0] }, sec = v => (v > 0 && v < 1e5 ? +v.toFixed(3) : 0);
    res.forEach((c, k) => {
      const [t, d] = o.cars[c.id], n = (c.gridPos || 0) - k - 1; S.rows.push({ key: man(c) ? q.cars[c.id] : '', r: [man(c) ? clean(o.names[c.id], 16) : driver(t, d), t, d, man(c) ? 1 : 0, U.clamp(c.gridPos | 0, 0, 20), home(ses, c) ? sec(sec0(c)) : 0, race.byLap ? 0 : U.clamp(W.lapTimes.length - c.lapTimes.length, 0, 999), home(ses, c) ? 0 : 1, points(ses, c, k), sec(c.bestLap)] });
      if (!race.byLap && home(ses, c) && n > S.gain[1]) S.gain = [k, n];
    });
    const people = res.filter(c => home(ses, c) && man(c) && ses.players.has(o.who[c.id])); if (people.length > 1) for (const c of people) { const t = q.tally[c.id] || { imp: 0, rec: 0 }, n = t.imp + t.rec; if (S.clean[0] < 0 || n < S.clean[1]) S.clean = [res.indexOf(c), n]; }
    return S;
  }
  function after(ses) { const S = of(ses).last, L = ses.list(); return S ? Object.assign({}, S, { rows: S.rows.map(x => { const p = x.key && L.find(p => p.key === x.key); return [p ? p.id : -1, ...x.r]; }) }) : null; }
  function tellAfter(ses, id) { const q = of(ses), m = ['after', q.after = after(ses)]; if (id == null) ses.tellAll('play', m); else ses.tellOne(id, 'play', m); }
  // Who was ahead of whom, for every friend raced against: kept in this browser only, by the name they had
  function book(ses, o, res) {
    const at = id => res.findIndex(c => o.who[c.id] === id), mine = at(ses.me); if (mine < 0) return; const B0 = get('slip_net_wins'), B = B0 && typeof B0 === 'object' && !Array.isArray(B0) ? B0 : {};
    for (const k in o.who) {
      const id = o.who[k]; if (id === ses.me || !ses.players.has(id)) continue; const his = at(id), n = '@' + clean(o.names[k], 16).toLowerCase(); if (his < 0 || !(home(ses, res[mine]) || home(ses, res[his]))) continue;
      const w = Array.isArray(B[n]) && is.list(3, 3, is.num(0, 1e14))(B[n]) ? B[n] : [0, 0, 0]; w[mine < his ? 0 : 1]++; w[2] = Date.now(); B[n] = w;
    }
    const L = Object.keys(B).sort((a, b) => (B[b][2] || 0) - (B[a][2] || 0)); for (const k of L.slice(P.friends)) delete B[k]; put('slip_net_wins', B); bookOf = null;
  }
  function done(ses, q, race) {
    if (q.R.o.q) { over(ses, q, race); return; }
    const o = q.R.o, res = race.result, far = ses.cut ? share(race, o.set) : 1; res.forEach((c, k) => { c.points = points(ses, c, k); }); if (q.done === o.rn) return; q.done = o.rn; if (far >= P.share) book(ses, o, res);
    if (!ses.host) return; q.last = summary(ses, o, race, res, far); tellAfter(ses); if (far >= P.share) score(ses, o, res); redraw(ses);
  }

  // ---------- quick messages ----------
  // (three at once, then one every few seconds: held to by the sender's page, and by the host for everybody)
  const may = B => { const t = now(); B.n = Math.min(P.say, B.n + (t - B.t) / (P.sayEvery * 1000)); B.t = t; if (B.n < 1) return false; B.n--; return true; };
  function say(ses, k) { const q = of(ses); if (!SAY[k] || !may(q.rate)) return false; if (ses.host) spread(ses, 0, k); else { ses.toHost('play', ['say', k]); heard(ses, ses.me, k); } return true; }
  function spread(ses, id, k) { for (const p of ses.players.values()) if (p.d && p.id !== id) ses.tellOne(p.id, 'play', ['say', id, k]); heard(ses, id, k); }
  function heard(ses, id, k) {
    const q = of(ses), p = ses.players.get(id); if (!p || !SAY[k] || q.mute.has(id)) return; q.said.set(id, { k, t: now() }); q.log.push({ id, k, t: now() }); if (q.log.length > 20) q.log.shift(); const R = q.R;
    if (R && R.t0 && F1.Game.net === R && F1.Game.state === 'race') { const w = id === ses.me ? 'You' : p.name; if (F1.Game.spectate) feed(w + ': ' + SAY[k]); else if (F1.HUD) F1.HUD.message(w.toUpperCase(), 'blue', SAY[k].toUpperCase(), 3); }
    redraw(ses); setTimeout(() => redraw(ses), P.shown * 1000 + 50);
  }
  const saying = (q, id) => { const m = q.said.get(id); return m && now() - m.t < P.shown * 1000 ? SAY[m.k] : ''; };
  // over a name tag in the race (js/game.js draws the tag)
  function tag(ses, o, ctx, c, x, y) {
    const id = o.who[c.id], t = id == null || id === ses.me ? '' : saying(of(ses), id); if (!t) return; if (NP.view && NP.view.tag) { NP.view.tag(ctx, t, x, y); return; } const w = Math.ceil(ctx.measureText(t).width) + 14; ctx.globalAlpha = 1; ctx.fillStyle = '#f4f6f8'; ctx.fillRect(x - w / 2, y - 21, w, 18); ctx.fillStyle = '#14161b'; ctx.fillText(t, x, y - 11.5);
  }

  // ---------- over the race's picture: the list of messages, and the bar of whoever watches ----------
  let layer = null;
  function lay(ses) {
    if (layer) return layer; const d = document, h = (t, c, x) => { const e = d.createElement(t); if (c) e.className = c; if (x != null) e.textContent = x; return e; }, L = layer = { el: h('div'), q: of(ses), feed: h('div', 'np-feed'), list: h('div', 'np-says'), bar: h('div', 'np-bar'), btn: h('button', 'np-msg', 'MSG'), was: '' }; L.el.id = 'np-race';
    const press = (e, f) => { e.type = 'button'; e.addEventListener('pointerdown', ev => { ev.preventDefault(); ev.stopPropagation(); f(); }); e.addEventListener('keydown', ev => ev.preventDefault()); e.tabIndex = -1; return e; };
    SAY.forEach((t, k) => { const b = press(h('button'), () => { choose(ses, k); }); b.append(h('i', '', k + 1), h('span', '', t)); L.list.appendChild(b); });
    for (const [t, c] of [['Previous car', 'ArrowLeft'], ['Next car', 'ArrowRight'], ['Camera', 'KeyC']]) L.bar.appendChild(press(h('button', '', t), () => F1.Viewer.key(c))); L.bar.appendChild(press(h('button', 'np-bm', 'Message'), () => panel(ses, !of(ses).open)));
    press(L.btn, () => panel(ses, !of(ses).open)); L.el.append(L.feed, L.list, L.bar, L.btn); d.body.appendChild(L.el); return L;
  }
  function unlay() { if (NP.view && NP.view.unlay) NP.view.unlay(); if (layer) layer.el.remove(); layer = null; }
  function feed(t) { if (NP.view) { if (NP.view.feed) NP.view.feed(t); return; } if (!layer) return; const e = document.createElement('div'); e.textContent = t; layer.feed.appendChild(e); while (layer.feed.children.length > 4) layer.feed.firstChild.remove(); setTimeout(() => e.remove(), 6000); }
  function panel(ses, on) { const q = of(ses); q.open = on ? now() : 0; if (on && F1.Game.pitMenu) q.open = 0; if (on) q.pick = 0; paint(ses); }
  function choose(ses, k) { const q = of(ses); q.open = 0; if (!say(ses, k) && F1.HUD && !F1.Game.spectate) F1.HUD.message('WAIT A MOMENT', '', 'TOO MANY MESSAGES', 1.5); paint(ses); }
  // (written only when something of it changes)
  function paint(ses) {
    const q = of(ses), g = F1.Game; if (NP.view) { if (q.open && (now() - q.open > 6000 || g.pitMenu)) q.open = 0; if (NP.view.paint) NP.view.paint(ses); return; } if (!layer) { if (!q.open && !g.spectate && !(g.mobile && g.mobile())) return; lay(ses); }
    if (q.open && (now() - q.open > 6000 || g.pitMenu)) q.open = 0; const live = g.state === 'race' && !g.paused, s = [live, !!q.open, q.pick, !!g.spectate, !!(g.mobile && g.mobile())].join(); if (s === layer.was) return; layer.was = s;
    layer.el.className = (live ? 'show' : '') + (q.open ? ' open' : '') + (g.spectate ? ' watch' : ''); [...layer.list.children].forEach((b, k) => b.classList.toggle('on', k === q.pick));
  }
  // B (or the key chosen for it in Controls), then a number, or the arrows and Enter. On a gamepad the D-pad: left and right open it and choose, down sends
  function onkey(ses, code) {
    const q = of(ses), g = F1.Game; if (code === 'KeyB' || g.spectate && g.binds && code === g.binds.msg) { panel(ses, !q.open); return true; } if (!q.open || F1.Game.pitMenu) return false;
    const m = /^(?:Digit|Numpad)([1-8])$/.exec(code); if (m) { choose(ses, m[1] - 1); return true; } if (code === 'Escape') { panel(ses, false); return true; }
    if (code === 'ArrowLeft' || code === 'ArrowRight') { q.pick = (q.pick + (code === 'ArrowLeft' ? SAY.length - 1 : 1)) % SAY.length; q.open = now(); paint(ses); return true; } if (code === 'Enter' || code === 'NumpadEnter') { choose(ses, q.pick); return true; } return false;
  }
  // (watching, the D-pad changes the car: there X opens the list, and until it is closed the pad belongs to it)
  function onpad(ses, pressed, viewing) {
    const q = of(ses); if (F1.Game.pitMenu) return false; const L = pressed(14), R = pressed(15), step = () => { if (!q.open) panel(ses, true); else if (L || R) onkey(ses, L ? 'ArrowLeft' : 'ArrowRight'); };
    if (!viewing) { if (L || R) step(); else if (q.open && pressed(13)) choose(ses, q.pick); return false; }
    if (pressed(2)) { panel(ses, !q.open); return true; } if (!q.open) return false; if (L || R) step(); else if (pressed(0) || pressed(13)) choose(ses, q.pick); else if (pressed(1)) panel(ses, false); return true;
  }

  // ---------- watching when the own race is over ----------
  // A few seconds after the flag, or after retiring: the viewer (js/viewer.js) with all its cameras, on whoever of the
  // players still races, else on the leader. Before the results come the page is the driver's again.
  function watch(ses, q, race) {
    const g = F1.Game, me = race.player; if (R0(q).o.watch || g.net !== q.R || g.state !== 'race') return;
    if (race.done) { if (q.own) { q.own = false; g.eyes(false); F1.Viewer.stop(); } return; }
    if (q.own || !me || !(me.finished || me.retired)) { q.outT = 0; return; } if (!q.outT) q.outT = now(); if (now() - q.outT < P.after * 1000 || g.paused) return;
    const run = race.cars.filter(c => c !== me && !c.finished && !c.retired).sort((a, b) => a.pos - b.pos), c = run.find(c => q.R.o.who[c.id] != null) || run[0]; if (!c) return;
    q.own = true; g.eyes(true); F1.Viewer.start('spectate', race, { director: false, mode: 'tv', focusId: c.id, onExit: () => g.pause() }); document.getElementById('hud').classList.add('off'); if (g.showTouch) g.showTouch(); if (F1.Hints) F1.Hints.hide(); if (!NP.view) lay(ses); feed('Your race is over. Watch the others until they are home.');
  }
  const R0 = q => q.R;

  // ---------- qualifying ----------
  // Before the race, the players alone on the road (js/netrules.js 'quali'); then the race on the grid their times and the
  // AI drivers' make. The AI drivers' times come from where a race weekend alone has them (Game.qualiTimes), from the host
  const seat = (t, d) => t * 2 + d;
  function times(ses, q, o) {
    let L = []; try { L = F1.Game.qualiTimes ? F1.Game.qualiTimes(ses.local || o.track, o.set.mode === 'sim', o.set.difficulty, o.set.same === 'on') : []; } catch (e) { console.warn('net: no times for the AI drivers', e); }
    const taken = new Set(o.cars.map(c => seat(c[0], c[1]))), all = ses.entry(ses.list()).cars.filter(c => !taken.has(seat(c[0], c[1]))).map(c => seat(c[0], c[1]));
    // (shown one after the other, as if they were out there: after their own lap in one lap, spread over the time else)
    const own = L.filter(r => r[2] > 5 && r[2] < 5000).map(r => [r[0], r[1], r[2], +(o.q === 1 ? 4 + Math.random() * 8 + r[2] : Math.max(r[2] + 5, (0.25 + Math.random() * 0.7) * o.q * 60)).toFixed(1)]); q.ai = own; q.aiRn = o.rn; q.aiOn = new Set(all);
    ses.tellAll('play', ['qai', o.rn, own.filter(r => q.aiOn.has(seat(r[0], r[1])))]);
  }
  // every machine: qualifying has ended. On the host, after a moment to read the times, the race
  function over(ses, q, race) {
    if (q.done === q.R.o.rn) return; q.done = q.R.o.rn; redraw(ses); if (!ses.host) return; const R = q.R;
    q.best = new Map(); race.result.forEach((c, k) => { if (R.o.who[c.id] != null && c.bestLap > 0) q.best.set(q.cars[c.id], [Math.round(c.bestLap * 1000) / 1000, k]); });
    clearTimeout(q.nextT); q.nextT = setTimeout(() => race2(ses, q, R), P.read);
  }
  // The grid: valid times first; equal ones by who set theirs first, a player before an AI driver; then those without one, in
  // the order they would have had. Whoever has left is not in it. Whoever lost the connection and is
  // back keeps the lap the host had seen, and gets no other; without one, or in for the first time, they start from the very
  // back. The race does not wait for either: not ready when the grid has been shown, the car goes to the back (js/net.js go)
  function race2(ses, q, R) {
    if (ses.over || !ses.host || ses.race !== R || q.R !== R || R.over || R.go) return;
    // (somebody is just back, and not known yet as who they were: js claim, a few seconds at most)
    if ([...ses.players.values()].some(p => now() - (p.asks || 0) < 1000)) { q.nextT = setTimeout(() => race2(ses, q, R), 300); return; }
    // (in the lobby: whoever went back there on their own stays, whoever has only just come in drives)
    const L = ses.list().filter(p => !p.d || p.trk === 'ok' && (p.away || !p.racing && p.watched !== ses.rn)), e = ses.entry(L), tail = new Set(L.filter(p => p.d && (!p.racing || p.watching)).map(p => p.id)); if (e.cars.length < 2) { R.lobby(); return; } // (all the others have gone, and no AI drivers)
    const ai = new Map((q.ai || []).map(r => [seat(r[0], r[1]), r[2]])), was = new Map(e.grid.map((c, k) => [c, k]));
    const got = e.cars.map((c, i) => { const p = e.who[i] != null ? ses.players.get(e.who[i]) : null, b = p ? q.best.get(p.key) : null; return p ? (b ? [b[0], b[1]] : [tail.has(p.id) ? 2e9 : 1e9, 0]) : [ai.has(seat(c[0], c[1])) ? Math.round(ai.get(seat(c[0], c[1])) * 1000) / 1000 : 1e9, 99]; });
    e.grid.sort((a, b) => got[a][0] - got[b][0] || got[a][1] - got[b][1] || was.get(a) - was.get(b));
    const best = got.map(g => (g[0] < 1e9 ? g[0] : 0)); q.pole = best[e.grid[0]] ? (e.who[e.grid[0]] != null ? clean(e.names[e.grid[0]], 16) : driver(...e.cars[e.grid[0]])) : null; ses.follow(L, e, best, tail);
  }
  // what the screen shows of a race's grid, first place first
  const gridOf = (ses, o) => ({ me: ses.me, left: Math.max(0, Math.ceil((Net.CFG.GRID - (now() - ses.race.madeT)) / 1000)), rows: o.grid.map((c, k) => Object.assign(rowOf(o, c), { best: o.best[c] || null, pos: k + 1 })) });
  function rowOf(o, c) { const [t, d] = o.cars[c], T = F1.Data.TEAMS[t], D = T.drivers[d], man = o.who[c] != null; return { id: man ? o.who[c] : null, code: man && o.codes && o.codes[c] || D[2], name: man ? clean(o.names[c], 16) : driver(t, d), num: D[3], team: t, colour: T.base === '#121417' ? T.accent : T.base }; }
  // qualifying as it stands: null when there is none. state: 'out' on the way to the line, 'lap' on a lap that counts, 'in' back
  // with a time or without one, 'done' the AI drivers' and everybody's when it is over, 'gone' has left
  function quali(ses) {
    const q = of(ses), R = q.R, r = R && R.race; if (!r || !R.o.q || !r.green) return null; const o = R.o, t = r.time - r.startTime, end = r.done;
    const rows = r.cars.filter(c => o.who[c.id] != null).map(c => Object.assign(rowOf(o, c.id), { best: c.bestLap > 0 ? c.bestLap : null, state: !ses.players.has(o.who[c.id]) ? 'gone' : end ? 'done' : c.finished || c.retired ? 'in' : c.dist < 0 ? 'out' : 'lap' }));
    if (q.aiRn === o.rn) for (const a of q.ai) if (!q.aiOn || q.aiOn.has(seat(a[0], a[1]))) { const T = F1.Data.TEAMS[a[0]], D = T.drivers[a[1]], on = end || t >= a[3]; rows.push({ id: null, code: D[2], name: driver(a[0], a[1]), num: D[3], team: a[0], colour: T.base === '#121417' ? T.accent : T.base, best: on ? a[2] : null, state: on ? 'done' : 'lap' }); }
    const k = x => x.best || 1e9; rows.sort((a, b) => k(a) - k(b) || (b.id != null) - (a.id != null)); const me = rows.findIndex(x => x.id === ses.me), out = rows.filter(x => x.id != null && (x.state === 'out' || x.state === 'lap')).length;
    return { mode: o.q, left: end ? 0 : Math.max(0, clock(ses)), rows, me, waiting: me >= 0 && (rows[me].state === 'in' || rows[me].state === 'done') ? out : 0 };
  }

  // ---------- one race of the session, on this machine ----------
  // what the race's own messages do not say: the time that is left, and who is out
  function clock(ses) { const q = of(ses), R = q.R, r = R && R.race; if (!r || !r.green) return null; const t = r.time - r.startTime; return R.o.q ? Math.max(0, (R.o.q === 1 ? (r.track.refLap || 90) * 1.6 + 20 : R.o.q * 60) - t) : R.o.set.kind === 'attack' ? Math.max(0, R.o.set.mins * 60 - t) : null; }
  function call(ses, q, race) {
    const s = q.R.o.set, H = F1.HUD, say = (a, c, b, t) => { if (F1.Game.spectate) feed(b ? a + ': ' + b : a); else if (H) H.message(a.toUpperCase(), c, b.toUpperCase(), t); }; if (!race.green || race.done) return;
    if (q.R.o.q) {
      const one = q.R.o.q === 1, t = clock(ses), k = race.chequered ? 4 : !one && t < 60 ? 3 : race.time - race.startTime > 2 ? 2 : 1; if (k > q.warn) { q.warn = k; if (k === 1) say(one ? 'Qualifying: one lap' : 'Qualifying: 5 minutes', 'blue', one ? 'It counts from the line' : 'The best lap counts, from the line on', 3); else if (k === 2 && !q.R.o.watch && !q.R.auto) say('You drive', 'blue', 'Off the road the lap does not count', 2.5); else if (k === 3) say('One minute left', 'yellow', 'A lap that has begun still counts', 3); }
      return;
    }
    if (s.kind === 'attack') { const t = clock(ses), k = race.chequered ? 3 : t < 60 ? 2 : 1; if (k > q.warn) { q.warn = k; if (k === 1) say(s.mins + ' minutes', 'blue', 'The best lap wins', 3); else if (k === 2) say('One minute left', 'yellow', 'A lap that has begun still counts', 3); } return; }
    if (s.kind !== 'knockout') return; if (!q.outs) q.outs = new Set(race.cars.filter(c => c.finished).map(c => c.id));
    for (const c of race.cars) if (c.finished && !q.outs.has(c.id)) { q.outs.add(c.id); if (!race.chequered && c !== race.player && race.cars.some(o => !o.finished && !o.retired)) say(c.driver.last + ' is out', '', `${race.cars.filter(o => !o.finished && !o.retired).length} cars left`, 2.5); }
    // (once a lap, in its second half, for whoever is last)
    const p = race.player, run = race.cars.filter(c => !c.finished && !c.retired); if (q.R.o.watch || race.chequered || p.finished || p.retired || run.length < 2 || p.lap <= q.warn || p.loc.s < race.track.L / 2 || run.some(c => c.dist < p.dist)) return; q.warn = p.lap; say('You are last', 'yellow', 'The last car is out at the line', 2.5);
  }
  function frame(ses, q) {
    const R = q.R, race = R.race; if (!race || R.over) return; if (race.done && race.result) done(ses, q, race); call(ses, q, race); watch(ses, q, race); paint(ses);
    if (R.o.watch && !q.here) {
      // (what happened long ago is no news: no lights, no messages)
      race.events.length = 0;
      if (R.err != null && Math.abs(R.err) < P.near && R.steps > 0) { q.here = true; ses.toHost('play', ['here', R.o.rn]); if (F1.Hints) F1.Hints.busy(null); } else if (F1.Hints && !q.busy) { q.busy = true; F1.Hints.busy('Catching up with the race'); }
    }
  }
  // what of the settings the race itself has to know (js/netrules.js); null: a race like any other
  function rules(s, q) { const r = {}; if (q) return { k: 'quali', n: q === 1 ? 1 : 0, t: q * 60 }; if (s.kind === 'attack') { r.k = 'attack'; r.t = s.mins * 60; } else if (s.kind === 'knockout') r.k = 'knockout'; if (s.help === 'on' && s.kind !== 'attack') r.help = 1; return Object.keys(r).length ? r : null; }
  // ---------- the kinds of race ----------
  // teams: two teams of two cars or more, AI drivers in the empty seats, their points added; attack: a fixed time for the
  // best lap, the players alone and as ghosts; knockout: the last car of each lap is out (both js/netrules.js); coop: the
  // two players share a team, a championship against the AI's teams
  const KINDS = Net.SETS.kind;
  const most = n => Math.max(2, Math.ceil(n / 2)), inSide = (q, L, s) => L.filter(p => q.side.get(p.id) === s).length;
  function seats(ses, L) { const q = of(ses); for (const p of L) if (!q.side.has(p.id)) q.side.set(p.id, inSide(q, L, 1) < inSide(q, L, 0) ? 1 : 0); for (const s of [0, 1]) while (inSide(q, L, s) > most(L.length)) q.side.set(L.filter(p => q.side.get(p.id) === s).pop().id, 1 - s); return Math.max(2, inSide(q, L, 0), inSide(q, L, 1)); }
  // (the host puts a player in a team: as asked, when there is room)
  function sit(ses, id, s) { const q = of(ses), L = ses.list(); if (ses.set.kind !== 'teams' || ses.state !== 'lobby' || !ses.players.has(id) || q.side.get(id) === s || inSide(q, L, s) >= most(L.length)) return; q.side.set(id, s); push(ses); }
  function side(ses, s) { if (ses.host) sit(ses, 0, s ? 1 : 0); else ses.toHost('play', ['side', s ? 1 : 0]); }
  const size = (ses, L) => (ses.set.kind === 'attack' ? L.length : Math.max(ses.set.field, ses.set.kind === 'teams' ? 2 * seats(ses, L) : 0, L.length));
  const needs = (ses, L) => ses.set.kind === 'coop' && (L.length !== 2 || L[0].team !== L[1].team);
  // The grid by the rule 'order', without a qualifying: drawn, or the last race or the championship from the back. cars and
  // grid as js/net.js entry has them. Whoever was not in it stands behind the others; null: as usual
  function ranks(ses, L, cars, grid) {
    const how = ses.set.kind === 'attack' ? 'usual' : ses.set.order, q = of(ses), at = new Map(); if (how === 'random') { const g = grid.slice(), rnd = n => { const a = new Uint32Array(1); crypto.getRandomValues(a); return Math.floor(a[0] / 4294967296 * n); }; for (let i = g.length - 1; i > 0; i--) { const j = rnd(i + 1); [g[i], g[j]] = [g[j], g[i]]; } return g; }
    if (how === 'last' && q.last) q.last.rows.forEach((x, k) => at.set(x.r[3] ? x.key : seat(x.r[1], x.r[2]), k)); else if (how === 'champ' && q.champ && q.champ.done && q.champ.done < q.champ.of) order(q.champ.rows).forEach((r, k) => at.set(r.ai ? seat(r.team, r.driver) : r.key, k)); if (!at.size) return null;
    const was = c => { const k = L[c] ? L[c].key || (L[c].d ? '' : 'host') : seat(cars[c][0], cars[c][1]); return at.has(k) ? at.get(k) : -1; }; return grid.slice().sort((a, b) => was(b) - was(a) || grid.indexOf(a) - grid.indexOf(b));
  }
  // whose team each car is in: the players' own, then AI drivers in turn until both are full
  function teams(ses, o) {
    const q = of(ses), n = seats(ses, ses.list()), out = o.cars.map((_, i) => (o.who[i] != null ? q.side.get(o.who[i]) || 0 : -1)), have = s => out.filter(v => v === s).length;
    for (let i = 0; i < out.length; i++) if (out[i] < 0) { const s = have(0) <= have(1) ? 0 : 1; if (have(s) < n) out[i] = s; } return out;
  }
  function start(ses, o) {
    // (elimination: a lap for every car but one; a time attack ends by the clock. On every machine out of the same message)
    if (o.set.kind === 'knockout') o.set = Object.assign({}, o.set, { laps: o.cars.length - 1 }); else if (o.set.kind === 'attack') o.set = Object.assign({}, o.set, { laps: 50 }); if (o.q) o.set = Object.assign({}, o.set, { laps: 50 });
    const q = of(ses), R = q.R = ses.race; lastSet = o.set; ses.cut = null; q.warn = 0; q.outs = null; if (ses.host) { q.sides = o.set.kind === 'teams' ? teams(ses, o) : null; if (q.sides) ses.tellAll('play', ['sides', o.rn, q.sides]); } else if (!q.sides || q.sides.rn !== o.rn) q.sides = null; q.here = q.busy = false; q.told = null; q.vote = null; q.auto.clear(); q.res = 0; q.after = q.last = null; q.tally = {}; q.open = 0; q.own = false; q.outT = 0; push(ses);
    R.key = code => onkey(ses, code); R.pad = (b, v) => onpad(ses, b, v); R.list = () => !!q.open; R.tag = (ctx, c, x, y) => tag(ses, o, ctx, c, x, y);
    if (ses.host) { entrants(ses, o); told(ses); const mail = R.mail, out = R.out; R.mail = m => { if (m.e) tally(q, o, m.e, m.from); mail.call(R, m); }; R.out = m => { if (m.ev) for (const [, e] of m.ev) tally(q, o, e, 0); out.call(R, m); }; }
    clearTimeout(q.nextT); if (!o.best) q.pole = null; if (o.q && !ses.host && q.aiRn !== o.rn) q.ai = null;
    if (o.q && ses.host) { const f = R.cfg; R.cfg = function (c) { times(ses, q, o); f.call(R, c); }; }
    if (o.best) grids(ses, R, o);
    if (o.set.kind === 'attack' || o.q) { const f = R.cfg; R.cfg = function (c) { f.call(R, c); c.net.ghost = true; }; }
    if (o.q) R.word = race => { const p = race.player; return !(p.bestLap > 0) ? 'NO LAP THAT COUNTS' : (race.chequered ? 'QUALIFYING IS OVER, P' : 'YOUR LAP IS IN, P') + p.pos; }; else if (o.set.kind === 'knockout') R.word = race => (race.chequered ? 'FINISHED P' : 'YOU ARE OUT, P') + race.player.pos;
    if (o.watch) R.wheel = () => {}; // (nobody's car to hand to the AI)
    const cfg = R.cfg, ru = rules(o.set, o.q); if (ru) R.cfg = function (c) { cfg.call(R, c); c.net.rules = ru; };
    const asked = R.asked; R.asked = function (n) { asked.call(R, n); frame(ses, q); };
  }
  // the grid over the loading screen, until the lights begin
  function grids(ses, R, o) {
    const V = () => NP.view && NP.view.grid, draw = () => { if (ses.race !== R || R.over || R.t0) { clearInterval(T); return; } if (V()) NP.view.grid(ses, gridOf(ses, o)); }, T = setInterval(draw, 500), b = R.begin, s = R.shut; let off = false;
    const gone = () => { if (off) return; off = true; clearInterval(T); if (V()) NP.view.grid(ses, null); };
    R.begin = t => { b.call(R, t); setTimeout(gone, 700); }; R.shut = () => { gone(); s.call(R); }; draw();
  }
  function back(ses) {
    const q = of(ses), R = q.R, race = R && R.race, over = race && race.done && !R.o.q; if (ses.cut && race && race.result) done(ses, q, race); q.R = null; unlay(); if (F1.Hints && q.busy && !q.here) F1.Hints.busy(null);
    if (!ses.host) return;
    // (still loading to watch a race that is over by now)
    for (const p of ses.players.values()) if (p.d && p.watching && !p.racing) { p.d.event(['late', ses.rn]); p.watching = 0; }
    ses.state = 'lobby';
    if (q.again) { q.again = false; overrule(ses, 'again'); } else if (over && !ses.cut) open(ses); else push(ses); // (nobody is there to vote after a cut)
  }

  // ---------- four times a second while there is a session ----------
  let timer = 0;
  function tick() {
    const ses = Net.session; if (!ses) { clearInterval(timer); timer = 0; return; }
    const q = of(ses), g = F1.Game, t = now();
    // (the results stay a minute, a replay as long as one likes; the others are waiting in the lobby)
    if (g && g.state === 'results' && g.net && g.net === ses.race && !g.net.go) { q.res += t - (q.resT || t); const left = Math.ceil(P.stay - q.res / 1000); if (left <= 0) g.net.lobby(); else if (NP.view) { if (NP.view.leaving) NP.view.leaving(left); } else NP.ui.leaving(left); }
    q.resT = t;
    if (!NP.view) ui.results(ses);
    if (!ses.host) return; if (t - q.savedT > (ses.race ? 5000 : 1000)) save(ses);
    if (ses.state === 'lobby') {
      const A = ses.list(); if (ses.set.kind === 'teams') { const s = [...q.side].join(); seats(ses, A); if ([...q.side].join() !== s) push(ses); }
      // (two in one team: the guest gets the seat beside the host's)
      if (ses.set.kind === 'coop' && A.length === 2 && A[0].team !== A[1].team) { A[1].team = A[0].team; A[1].driver = 1 - A[0].driver; ses.tell(); }
    }
    const V = q.vote, L = ses.list();
    if (V && ses.state === 'lobby') {
      const away = L.filter(p => p.away).length; if (away < V.away) V.end = Math.min(V.t0 + P.voteMax * 1000, Math.max(V.end, t + P.voteBack * 1000)); if (away !== V.away) { V.away = away; push(ses); }
      if (L.length < 2) { q.vote = null; push(ses); } else if (!ses.track || ses.track.n !== V.track) overrule(ses, 'host'); else if (t > V.end || !away && L.every(p => V.got.has(p.id))) decide(ses);
    }
    // (a vote is a yes to the race: ready as soon as the circuit is)
    if (q.auto.size && !q.vote && ses.state === 'lobby') { let n = 0; for (const id of [...q.auto]) { const p = ses.players.get(id); if (!p || !p.d) { q.auto.delete(id); continue; } if (p.trk === 'ok' && !p.away) { p.ready = true; q.auto.delete(id); n++; } } if (n) ses.tell(); }
    watchers(ses);
  }

  // ---------- messages ----------
  function take(ses, m, p) {
    const q = of(ses);
    if (ses.host) {
      if (m[0] === 'vote') cast(ses, p.id, m[1], m[2]); else if (m[0] === 'here') here(ses, p, m[1]); else if (m[0] === 'claim') claim(ses, p, m[1]); else if (m[0] === 'say' && may(p.say || (p.say = { n: P.say + 1, t: 0 }))) spread(ses, p.id, m[1]); else if (m[0] === 'side') sit(ses, p.id, m[1]);
      return;
    }
    if (m[0] === 'qai') { q.ai = m[2].filter(r => r[0] < F1.Data.TEAMS.length); q.aiRn = m[1]; q.aiOn = null; } else if (m[0] === 'sides') { q.sides = m[2].slice(); q.sides.rn = m[1]; redraw(ses); } else if (m[0] === 'key') given(ses, m[1], m[2]); else if (m[0] === 'say') heard(ses, m[1], m[2]);
    else if (m[0] === 'champ') { const C = m[1]; q.table = C ? { of: C.of, done: C.done, rows: C.rows.filter(r => r[2] < F1.Data.TEAMS.length).map(r => [r[0], r[6] ? clean(r[1], 16) : driver(r[2], r[3]), ...r.slice(2)]), rounds: C.rounds.map(r => [clean(r[0]), clean(r[1])]), sides: C.sides || null } : null; redraw(ses); } else if (m[0] === 'after') { const a = m[1]; q.after = a && a.rows.every(r => r[2] < F1.Data.TEAMS.length) ? Object.assign({}, a, { pole: a.pole ? clean(a.pole, 40) : null, track: clean(a.track), rows: a.rows.map(r => [r[0], r[4] ? clean(r[1], 16) : driver(r[2], r[3]), ...r.slice(2)]) }) : null; redraw(ses); }
    else if (m[0] === 'room') {
      const r = m[1], V = r.vote, was = q.vote; q.on = r.on; q.load = r.load | 0; q.side = new Map(r.sides); q.told = r.told ? [r.told[0], clean(r.told[1])] : null;
      q.vote = V && V.got.length === V.of.length ? { n: V.n, of: V.of.map(o => [o[0], clean(o[1])]), end: now() + V.ms, by: V.got.map(a => a.slice()), mine: was && was.n === V.n ? was.mine : null } : null;
      redraw(ses);
    }
  }
  Net.plug('play', {
    size, needs, order: ranks,
    late: !!NS.WATCH, // (a room stays open while a race is on, js/net.js opened, once js/netsim.js can run a race for somebody who only watches)
    guest: m => fits(FROM_GUEST, m), host: m => fits(FROM_HOST, m), take, start, back,
    enter(ses, p) { issue(ses, p); ses.tellOne(p.id, 'play', ['room', view(ses)]); if (q0(ses).last) tellAfter(ses, p.id); told(ses); push(ses); },
    lost(ses, p) { const q = of(ses); q.auto.delete(p.id); q.said.delete(p.id); q.mute.delete(p.id); q.side.delete(p.id); if (q.vote) q.vote.got.delete(p.id); push(ses); if (q.last) tellAfter(ses); if (q.champ) told(ses); },
    end(ses, why) { const q = of(ses), race = q.R && q.R.race; if (ses.cut && race && race.result) done(ses, q, race); if (ses.host && why === 'left') { save(ses); forget(q); } clearTimeout(q.wait); clearTimeout(q.nextT); q.wait = 0; q.vote = null; unlay(); if (F1.Hints && q.busy && !q.here) F1.Hints.busy(null); },
  });
  Net.on(ses => {
    if (ses && !ses.over && !ses.host) { const q = of(ses); if (!q.base || ses.my.ready) q.base = ses.set; } // (the rules this player last said yes to)
    if (!ses || ses.over) { if (Net.last === 'left' || Net.last === 'kick') put('slip_net_last', null); return; } if (!timer) timer = setInterval(tick, 250);
    // (a guest's browser remembers the room's code, to come in again after a lost connection or a reload)
    if (!ses.host && ses.code && ses.state === 'lobby' && !of(ses).noted) { of(ses).noted = true; put('slip_net_last', { code: ses.code, at: Date.now() }); }
  });

  // ---------- the lobby's part of it (js/netui.js draws the rest) ----------
  const q0 = of, redraw = ses => { if (ses === Net.session) Net.changed(); };
  const sum = count, left = V => Math.max(0, Math.ceil((V.end - now()) / 1000));
  let bookOf = null;
  const wins = name => { if (!bookOf) { const B = get('slip_net_wins'); bookOf = B && typeof B === 'object' && !Array.isArray(B) ? B : {}; } const w = bookOf['@' + String(name).toLowerCase()]; return Array.isArray(w) && w[0] >= 0 && w[1] >= 0 ? w : [0, 0]; };
  const ui = {
    // what of the room's state the left panel shows, to tell whether it must be drawn anew
    sig: ses => { const q = of(ses), V = q.vote, C = q.table; return [q.on, q.load, q.told, V && [V.n, sum(V), ui.mine(ses)], C && [C.of, C.done, C.rows.slice(0, 3)], now() - q.sureT < 3000]; },
    side: ses => { const q = of(ses); return [q.table, q.after, ses.list().map(p => [saying(q, p.id), q.said.has(p.id), q.mute.has(p.id)])]; },
    // (once a championship has begun its length and its kind of race stand; and what a kind of race leaves no choice in)
    fixed: (ses, k) => !!ses && ((k === 'champ' || k === 'kind') && ui.on(ses) || k === 'laps' && (ses.set.kind === 'attack' || ses.set.kind === 'knockout') || (k === 'field' || k === 'help' || k === 'front') && ses.set.kind === 'attack' || k === 'safetyCar' && (ses.set.kind === 'attack' || ses.set.kind === 'knockout')),
    on: ses => { const C = of(ses).table; return !!C && C.done > 0 && C.done < C.of; },
    // your wins and theirs, for a player's line in the list
    about(ses, p) {
      const w = wins(p.name); if (p.id === ses.me || !(w[0] + w[1] > 0)) return '';
      return w[0] > w[1] ? `You lead ${w[0]} to ${w[1]}` : w[1] > w[0] ? `They lead ${w[1]} to ${w[0]}` : `Level at ${w[0]} each`;
    },
    // a player's line in the list: the wins, what they have just said, and Mute for whoever has said something
    line(c) {
      const { Z, e, s, p, h } = c, q = of(s), w = ui.about(s, p), t = saying(q, p.id); if (w) { const b = h('span', 'np-w'); b.textContent = w; e.children[2].appendChild(b); } if (t) { const b = h('span', 'np-t'); b.textContent = t; e.children[1].appendChild(b); }
      if (p.id !== s.me && (q.said.has(p.id) || q.mute.has(p.id))) { const b = h('div', 'nx-x np-mute'); b.textContent = q.mute.has(p.id) ? 'Unmute' : 'Mute'; e.appendChild(b); Z.push({ id: 'm' + p.id, el: b, activate: () => mute(s, p.id) }); }
    },
    talk(c) { if (c.s.players.size < 2) return; c.sub(c.right, 'Say something'); const g = c.h('div', 'np-talk'); c.right.appendChild(g); for (const k of INLOBBY) c.row(c.Z, g, 'say' + k, SAY[k], '', () => { say(c.s, k); }, { cls: 'np-q' }); c.para(c.right, 'In the race: press B, then a number. On a gamepad: left and right on the D-pad to choose, down to send.', 'nx-t nx-s np-hint'); },
    // on the first page: a championship cut short, a room to go back to
    home(c) { const S = saved(); if (S) c.row(c.Z, c.left, 'resume', 'Continue the championship', `After ${S.champ.done} of ${S.champ.of} races` + (S.code ? `, room code ${S.code}` : '. Invite the others again'), c.resume); },
    // the host may end a championship before its last race: two presses
    foot(c) { const { s } = c, q = of(s); if (!s.host || !ui.on(s)) return; const sure = now() - q.sureT < 3000; c.row(c.Z, c.left, 'endch', sure ? 'Press again to end it' : 'End the championship', 'The points are gone, the room stays', () => { if (now() - q.sureT < 3000) { q.sureT = 0; endChamp(s); return; } q.sureT = now(); redraw(s); setTimeout(() => redraw(s), 3050); }); },
    // the points, and the last race's awards: under the players
    list(c) {
      const { s, h, sub, para, right } = c, q = of(s), C = q.table, A = q.after;
      if (q.load && !s.host) para(right, 'The host is loading the game again. This can take up to three minutes. Everybody keeps their points.');
      if (A && A.cut) para(right, 'The last race was cut short because the host was gone. ' + (A.cut === 1 ? 'It counts as it stood.' : 'Too little of it was driven to count.'));
      if (A && ui.awards(A).length) { sub(right, 'The last race'); const g = h('div', 'np-aw'); right.appendChild(g); for (const [k, v] of ui.awards(A)) { const e = h('div', '', '<span></span><b></b>'); e.firstChild.textContent = k; e.lastChild.textContent = v; g.appendChild(e); } }
      if (!C) return; sub(right, C.done >= C.of ? 'Championship, final standings' : C.done ? `Championship after ${C.done} of ${C.of} races` : `Championship over ${C.of} races`); if (!C.rows.length) { para(right, 'Points for the first ten: 25, 18, 15, 12, 10, 8, 6, 4, 2 and 1. The AI drivers score as well.'); return; }
      const t = h('div', 'np-tab'); right.appendChild(t); C.rows.forEach((r, k) => { if (k > 9 && !r[6]) return; const T = F1.Data.TEAMS[r[2]], e = h('div', r[0] === s.me ? 'me' : '', '<em></em><i></i><b></b><span></span>'); e.style.setProperty('--tc', c.X.tcol(T)); e.children[0].textContent = k + 1; e.children[2].textContent = r[1]; e.children[3].textContent = r[4]; if (r[6]) e.classList.add('man'); t.appendChild(e); });
    },
    awards: A => [A.fast >= 0 && A.rows[A.fast] && ['Fastest lap', A.rows[A.fast][1]], A.gain[0] >= 0 && A.rows[A.gain[0]] && ['Most places gained', `${A.rows[A.gain[0]][1]}, ${A.gain[1]}`], A.clean[0] >= 0 && A.rows[A.clean[0]] && ['Cleanest driver', `${A.rows[A.clean[0]][1]}, ${A.clean[1] ? A.clean[1] + (A.clean[1] === 1 ? ' contact or warning' : ' contacts and warnings') : 'no contact'}`]].filter(Boolean),
    // the same on the race's results, as soon as the host has said it
    results(ses) {
      const g = F1.Game, q = of(ses), box = g && g.state === 'results' && g.net === ses.race && q.after && document.querySelector('#scr-results .debrief .db-l'); if (!box || box.dataset.np) return; box.dataset.np = 1;
      const add = (k, v) => { const e = document.createElement('span'), b = document.createElement('b'); b.textContent = v; e.append(k + ' ', b); box.appendChild(e); }; for (const [k, v] of ui.awards(q.after)) add(k, v);
      const C = q.table, at = C ? C.rows.findIndex(r => r[0] === ses.me) : -1; if (at >= 0) add(C.done >= C.of ? 'Championship over:' : `Championship after ${C.done} of ${C.of}:`, `P${at + 1}, ${C.rows[at][4]} points`);
    },
    mine: ses => { const V = of(ses).vote; return !V ? null : ses.host ? (V.got.has(0) ? V.got.get(0) : null) : V.mine; },
    // c: { Z, left, s, h, para, sub, row, thumb, X } as js/netui.js has them
    top(c) {
      const { Z, s, h, para } = c, q = of(s), V = q.vote, to = c.left, C = q.table;
      if (C && C.done && C.done >= C.of) {
        const b = h('div', 'np-pod'), hd = h('h2', 'nx-h2'); hd.textContent = C.rows[0][0] === s.me ? 'You are the champion' : C.rows[0][1] + ' is the champion'; to.append(hd, b);
        for (const k of [1, 0, 2]) { const r = C.rows[k]; if (!r) continue; const e = h('div', 'np-p' + (k + 1) + (r[0] === s.me ? ' me' : ''), '<b></b><span></span><em></em>'); e.style.setProperty('--tc', c.X.tcol(F1.Data.TEAMS[r[2]])); e.children[0].textContent = r[1]; e.children[1].textContent = r[4] + ' points'; e.children[2].textContent = k + 1; b.appendChild(e); }
      } else if (ui.on(s)) para(to, `Championship: race ${C.done + 1} of ${C.of} is next.`, 'nx-t np-next');
      if (!s.host && q.on) { para(to, 'A race is on. You watch it as soon as the circuit is ready here, and you drive in the next one.', 'nx-t nx-wait'); return; }
      if (q.told) para(to, { vote: `The vote went to ${q.told[1]}.`, host: `The host has chosen ${q.told[1]}.`, again: `A rematch on ${q.told[1]}.` }[q.told[0]], 'nx-t');
      if (!V) return;
      const box = h('div', 'np-vote'), t = h('h2', 'nx-h2 np-h', '<span></span><b class="np-left"></b>'); t.firstChild.textContent = 'Vote for the next circuit'; t.lastChild.textContent = left(V) + ' s'; box.appendChild(t);
      para(box, s.host ? 'You can also choose a circuit yourself below. That ends the vote.' : 'Your vote also says that you are ready. The host can still choose another circuit.');
      const grid = h('div', 'np-of'), mine = ui.mine(s), n = sum(V); box.appendChild(grid); to.appendChild(box);
      V.of.forEach((o, k) => {
        const e = c.row(Z, grid, 'v' + k, k ? o[1] : 'Same again', (k ? '' : o[1] + '. ') + (n[k] ? n[k] + (n[k] === 1 ? ' vote' : ' votes') : 'No votes yet'), () => vote(s, k), { cls: 'np-v' + (mine === k ? ' on' : '') });
        e.setAttribute('aria-pressed', mine === k); const m = F1.Premade && F1.Premade[o[0]], cv = h('canvas'); e.prepend(cv); if (m) requestAnimationFrame(() => { if (cv.isConnected) try { c.X.drawTrackMap(cv, m, { mono: true, w: 2.4, pad: 7, bare: true }); } catch (x) { /* no picture */ } });
      });
      if (s.host) c.row(Z, box, 'again', 'Rematch', 'The same circuit and rules, without waiting for the vote', () => overrule(s, 'again'));
      if (!ui.t) ui.t = setInterval(() => { const e = document.querySelector('.np-left'), w = Net.session && of(Net.session).vote; if (!e || !w) { clearInterval(ui.t); ui.t = 0; return; } const x = left(w) + ' s'; if (e.textContent !== x) e.textContent = x; }, 200);
    },
    // (on the results: how long until the lobby comes by itself)
    leaving(sec) { for (const e of document.querySelectorAll('#scr-results .res-actions *')) if (!e.firstElementChild && /^BACK TO THE LOBBY/.test(e.textContent)) { const t = `BACK TO THE LOBBY (${sec})`; if (e.textContent !== t) e.textContent = t; return; } },
  };
  // from the results: back to the lobby and the same race again
  const again = () => { const S = get('slip_net_last'); return S && typeof S.code === 'string' && Net.roomOf(S.code) && Date.now() - S.at < 3 * 36e5 ? Net.roomOf(S.code) : ''; };
  // ---------- for the screens ----------
  // Everything they show, as plain data (names from outside are cleaned, and go on the page as text only), and what the
  // player can do. Read anew whenever Net.on says that something has changed.
  // mode: the kind of race, laps: how many it has (0: by time); sides: the players of the two teams in a team race; vote: ms left, mine: the own choice, by: who is for it; champ: live: begun and not over, was: the
  // place before the last race (0: none), add: its points, teams: the game's teams, sides: the two of a team race; after: the last race, laps: how many behind the winner
  function room(ses) {
    const q = of(ses), V = q.vote, C = q.table, A = q.after, mine = V ? ui.mine(ses) : null, B = V && by(V), who = (k, n) => (A.rows[k] ? Object.assign({ id: A.rows[k][0], name: A.rows[k][1] }, n) : null);
    return {
      load: !!q.load, on: !!q.on || ses.state !== 'lobby', told: q.told, mode: ses.set.kind, laps: ses.set.kind === 'knockout' ? Math.max(ses.set.field, ses.players.size) - 1 : ses.set.kind === 'attack' ? 0 : ses.set.laps,
      sides: ses.set.kind === 'teams' ? [0, 1].map(s => ses.list().filter(p => (q.side.get(p.id) || 0) === s).map(p => p.id)) : null,
      vote: V ? { n: V.n, ms: Math.max(0, V.end - now()), mine: mine == null ? null : mine, of: V.of.map((o, k) => ({ id: o[0], name: o[1], by: B[k] })) } : null,
      champ: C ? { of: C.of, done: C.done, live: ui.on(ses), over: C.done >= C.of, rows: C.rows.map(r => ({ id: r[0], name: r[1], team: r[2], driver: r[3], pts: r[4], wins: r[5], man: !!r[6], was: r[7], add: r[8] })), rounds: C.rounds.map(r => ({ track: r[0], winner: r[1] })), sides: C.sides, teams: teamsOf(C) } : null,
      after: A ? { mode: A.kind, sides: A.sides, cut: A.cut | 0, pole: A.pole || null, track: A.track, laps: A.laps, rows: A.rows.map((r, k) => ({ id: r[0], name: r[1], team: r[2], driver: r[3], man: !!r[4], place: k + 1, grid: r[5], gap: r[6], down: r[7], out: !!r[8], pts: r[9], best: r[10], side: A.of[k] == null ? -1 : A.of[k] })), fast: who(A.fast, A.rows[A.fast] && { time: A.rows[A.fast][10] }), gain: who(A.gain[0], { n: A.gain[1] }), clean: who(A.clean[0], { n: A.clean[1] }) } : null,
    };
  }
  const said = (ses, id) => saying(of(ses), id), saidLog = ses => of(ses).log.slice(), muted = (ses, id) => of(ses).mute.has(id);
  function mute(ses, id, on) { const q = of(ses); if (on == null ? !q.mute.has(id) : on) { q.mute.add(id); q.said.delete(id); q.log = q.log.filter(m => m.id !== id); } else q.mute.delete(id); redraw(ses); }
  function vote(ses, k) { const V = of(ses).vote; if (!V || !V.of[k]) return; if (ses.host) cast(ses, 0, V.n, k); else { V.mine = k; ses.toHost('play', ['vote', V.n, k]); redraw(ses); } }
  // what the host has changed since this guest last said "ready": { setting: what it was }
  function altered(ses) { const b = !ses.host && of(ses).base, out = {}; if (b) for (const k in ses.set) if (ses.set[k] !== b[k]) out[k] = b[k]; return out; }
  // the points of each team of the game, its two cars added; man: a player drives for it
  function teamsOf(C) { const T = new Map(); for (const r of C.rows) { const t = T.get(r[2]) || { team: r[2], pts: 0, man: false }; t.pts += r[4]; if (r[6]) t.man = true; T.set(r[2], t); } return [...T.values()].sort((a, b) => b.pts - a.pts); }
  const rematch = ses => { of(ses).again = true; if (F1.Game.net) F1.Game.net.lobby(); };
  // the rules for the screen (js/netset.js rows), without the values that cannot be chosen now: fixed by a championship, or not in an open race
  const rulesOf = ses => F1.NetSet.rows(ses.set).map(r => {
    const open = ses.pub && F1.NetOpen ? F1.NetOpen.allowed(r.key) : null, stuck = ui.fixed(ses, r.key), V = r.vals.filter(v => v === r.value || !stuck && (!open || open.includes(v)));
    return Object.assign(r, { vals: V, words: V.map(v => F1.NetSet.word(r.key, v)) });
  });
  const NP = F1.NetPlay = { quali, show(v) { NP.view = v; }, rules: rulesOf, differs: ses => F1.NetSame.oddOf(ses), kit: (p, mode) => F1.NetSame.kitOf(p.kit | 0, mode), view: null, KINDS, room, said, saidLog, muted, mute, vote, wins: n => { const w = wins(n); return w[0] + w[1] ? w.slice(0, 2) : null; }, fixed: (ses, k) => ui.fixed(ses, k), changed: altered, onkey, onpad, choose, SAY, say, again, resume, saved, kept, comeback, loaded, share, endChamp, side, sideOf: (ses, car) => { const S = of(ses).sides; return S && S[car] >= 0 ? S[car] : -1; }, clock, standing, P, of, cast, open, decide, overrule, rematch, tick, ui, FROM_GUEST, FROM_HOST };
  void U;
})(typeof window !== 'undefined' ? window : globalThis);
