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
    say: 3, sayEvery: 2.5, // quick messages at once, and s until there is one more
    shown: 7,     // s a message stands at a name
    held: 4,      // s that somebody who comes back waits for their old connection to be given up
    old: 12,      // h a championship can be taken up again after the host's page has gone
    friends: 200, // names in the book of wins against each friend
    near: 60,     // steps: a watcher this close to the host's race has caught up with it
  };

  // All that can be said. It goes out as its number: nobody can send words of their own, and there is no one to watch over them
  const SAY = ['Good race', 'Sorry', 'My fault', 'Nice move', 'Go ahead', 'Box this lap', 'Thanks', 'One more?'], INLOBBY = [0, 1, 2, 3, 6, 7];

  // ---------- what the messages look like ----------
  const KEY = is.text(24, /^[a-z0-9]{12,24}$/), ROW = is.row(is.int(-1, 99), NAME_(), is.int(0, 99), is.int(0, 1), is.int(0, 9999), is.int(0, 99), is.bit);
  function NAME_() { return is.text(200); }
  const TRACK = is.text(120, /^[\w.@:+-]{1,120}$/), NAME = is.text(200), N = is.int(0, 1e6), PLAYER = is.int(0, 99);
  const FROM_GUEST = {
    vote: is.row(is.any, N, is.int(0, 3)), // for choice k of vote n
    here: is.row(is.any, is.int(0, 255)),  // a watcher has caught up with race rn
    claim: is.row(is.any, KEY),            // I was here before, with this key
    say: is.row(is.any, is.int(0, SAY.length - 1)),
  };
  const FROM_HOST = {
    // the room as it stands. on: a race is on; vote: number, choices, ms left, votes for each; told: how the last vote ended
    room: is.row(is.any, is.obj({ on: is.bit, vote: OPT(is.obj({ n: N, of: is.list(1, 4, is.row(TRACK, NAME)), ms: is.num(0, 2e5), got: is.list(1, 4, is.int(0, 99)) })), told: OPT(is.row(is.one('vote', 'host', 'again'), NAME)) })),
  };

  // the key by which this room knows the player again: the room's number, the key
  FROM_HOST.key = is.row(is.any, KEY, KEY);
  // the championship: races in all, races done, and a row each: player number (-1: not here, or an AI driver), name, team, driver, points, wins, a person?
  FROM_HOST.champ = is.row(is.any, OPT(is.obj({ of: is.int(2, 10), done: is.int(0, 10), rows: is.list(0, 64, ROW) })));
  FROM_HOST.say = is.row(is.any, PLAYER, is.int(0, SAY.length - 1)); // (who, what)
  // after a race: who had the fastest lap, who gained the most places, who had the fewest contacts and warnings
  FROM_HOST.after = is.row(is.any, is.obj({ fast: OPT(NAME), gain: OPT(is.row(NAME, is.int(1, 19))), clean: OPT(is.row(NAME, is.int(0, 9999))) }));

  // ---------- a room's state ----------
  // (made when a session is first seen, on the host's machine and on a guest's)
  const fresh = () => ({ sid: some(16), keys: new Map(), cars: {}, champ: null, after: null, tally: {}, n: 0, on: 0, vote: null, told: null, again: false, auto: new Set(), R: null, at: 0, sureT: -1e9, said: new Map(), mute: new Set(), rate: { n: P.say, t: 0 }, open: 0, pick: 0 });
  const of = ses => ses.play || (ses.play = fresh());
  const some = n => { const a = new Uint8Array(n); crypto.getRandomValues(a); return [...a].map(v => 'abcdefghijklmnopqrstuvwxyz234567'[v & 31]).join(''); };
  const get = k => { try { return JSON.parse(localStorage.getItem(k)); } catch (e) { return null; } }, put = (k, v) => { try { if (v == null) localStorage.removeItem(k); else localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* private window */ } };
  const clean = (t, n = 40) => NS.cleanName(t, n) || 'Circuit';
  function view(ses) {
    const q = of(ses), V = q.vote;
    return { on: ses.state === 'lobby' ? 0 : 1, vote: V ? { n: V.n, of: V.of, ms: Math.max(0, Math.round(V.end - now())), got: count(V) } : null, told: q.told };
  }
  const count = V => V.of.map((_, k) => [...V.got.values()].filter(v => v === k).length);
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
      if (p.watching && R && p.loaded && !p.sent) { p.sent = true; p.d.event(['go', ses.rn]); }
      if (!on || p.racing || p.away || p.watched === ses.rn || p.trk !== 'ok' || (p.prep | 0) < 100) continue;
      p.watching = p.watched = ses.rn; p.away = true; p.loaded = p.sent = false; p.d.event(['start', Object.assign({}, R.o, { watch: 1 })]); ses.tell();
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
    if (o && t - o.heard < 2500) { if (t - (t0 || t) < P.held * 1000) setTimeout(() => claim(ses, p, key, t0 || t), 400); return; }
    if (o) { o.d.close(); ses.lost(o, true); }
    q.keys.delete(p.key); p.key = key; q.keys.set(key, p.name); ses.tellOne(p.id, 'play', ['key', q.sid, key]); told(ses);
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
  const points = (c, k) => (c.finished && !c.retired ? F1.Data.POINTS[k] || 0 : 0);
  const order = rows => rows.slice().sort((a, b) => { if (b.pts !== a.pts) return b.pts - a.pts; for (let k = 1; k < 21; k++) { const d = b.pos.filter(x => x === k).length - a.pos.filter(x => x === k).length; if (d) return d; } return a.n - b.n; });
  const driver = (t, d) => { const x = F1.Data.TEAMS[t] && F1.Data.TEAMS[t].drivers[d]; return x ? x[0] + ' ' + x[1] : 'AI driver'; };
  function standing(ses) {
    const C = of(ses).champ; if (!C) return null; const L = ses.list();
    return { of: C.of, done: C.done, rows: order(C.rows).slice(0, 64).map(r => { const p = r.ai ? null : L.find(p => p.key === r.key); return [p ? p.id : -1, p ? p.name : r.name, r.team, r.driver, r.pts, r.pos.filter(x => x === 1).length, r.ai ? 0 : 1]; }) };
  }
  // the standings to everybody, and to this browser's memory
  function told(ses) { if (!ses.host || ses.over) return; const q = of(ses), C = standing(ses); q.table = C; ses.tellAll('play', ['champ', C]); save(ses); redraw(ses); }
  function entrants(ses, o) {
    const q = of(ses), n = o.set.champ | 0; q.cars = {}; for (const k in o.who) { const p = ses.players.get(o.who[k]); if (p && !p.key) p.key = p.d ? some(16) : 'host'; q.cars[k] = p ? p.key : ''; }
    if (!n) q.champ = null; else if (!q.champ || q.champ.done >= q.champ.of) q.champ = { of: n, done: 0, rows: [] };
  }
  function score(ses, o, res) {
    const q = of(ses), C = q.champ; if (!C || C.done >= C.of) return; C.done++;
    res.forEach((c, k) => {
      const [t, d] = o.cars[c.id], key = q.cars[c.id] || 'ai' + (t * 2 + d), ai = !q.cars[c.id]; let r = C.rows.find(r => r.key === key); if (!r) C.rows.push(r = { key, ai, name: '', team: t, driver: d, pts: 0, pos: [], n: C.rows.length });
      r.name = ai ? driver(t, d) : clean(o.names[c.id], 16); r.team = t; r.driver = d; r.pts += points(c, k); r.pos.push(c.finished && !c.retired ? k + 1 : 0);
    });
    told(ses);
  }
  // What a host needs to go on after their page was reloaded or closed: kept in their own browser, for the same room code
  function save(ses) {
    const q = of(ses), C = q.champ; if (!C || !C.done) { if (q.saved) { q.saved = ''; put('slip_net_room', null); } return; } if (C.done >= C.of) { q.saved = ''; put('slip_net_room', null); return; }
    const R = ses.cloud, S = { v: 1, sid: q.sid, keys: [...q.keys], champ: C, set: ses.set, track: ses.track ? ses.track.id : '', code: R ? R.code : '', key: R ? R.key : '' }, s = JSON.stringify(S); if (s === q.saved) return; q.saved = s; put('slip_net_room', Object.assign({ at: Date.now() }, S));
  }
  function saved() {
    const S = get('slip_net_room'), row = is.obj({ key: is.text(24), ai: is.bool, name: NAME, team: is.int(0, F1.Data.TEAMS.length - 1), driver: is.int(0, 1), pts: is.int(0, 9999), pos: is.list(0, 10, is.int(0, 20)), n: is.int(0, 99) });
    return S && S.v === 1 && Date.now() - S.at < P.old * 36e5 && KEY(S.sid) && is.list(0, 200, is.row(KEY, NAME))(S.keys) && is.obj({ of: is.int(2, 10), done: is.int(1, 9), rows: is.list(1, 64, row) })(S.champ) && S.champ.done < S.champ.of ? S : null;
  }
  // the host's page is back: the same championship in the same room (same code and key), the players come in again
  function resume(me) {
    const S = saved(); if (!S) return null; const ses = Net.host(Object.assign({}, me, { set: S.set })), q = of(ses); q.sid = S.sid; q.keys = new Map(S.keys); q.champ = S.champ; ses.players.get(0).key = 'host';
    if (S.code && S.key) ses.cloud = { code: S.code, key: S.key, state: 'opening', n: 0, asked: new Set(), tok: 10, tokT: now() };
    if (F1.Tracks.byId(S.track)) ses.pick(S.track); told(ses); return ses;
  }
  function endChamp(ses) { const q = of(ses); q.champ = null; ses.setup({ champ: 0 }); told(ses); }

  // ---------- after a race ----------
  // contacts and warnings of each player's car, as its own machine tells them (js/netsim.js: imp, a bump that is over; hit,
  // a knock that did damage; car, with its warnings and penalties)
  function tally(q, o, e, from) {
    if (!Array.isArray(e) || !Number.isInteger(e[1]) || o.who[e[1]] !== from) return; const t = q.tally[e[1]] || (q.tally[e[1]] = { imp: 0, rec: 0 });
    if (e[0] === 'imp' && t.imp < 999) t.imp++; else if (e[0] === 'car' && Number.isInteger(e[5]) && e[4] >= 0) t.rec = Math.min(999, Math.max(t.rec, e[5] + Math.round(Math.min(600, e[4]) / 5)));
  }
  function awards(ses, o, race, res) {
    const q = of(ses), name = c => (o.who[c.id] != null ? clean(o.names[c.id], 16) : driver(...o.cars[c.id])), F = race.fastest && race.fastest.car, home = res.filter(c => c.finished && !c.retired); let gain = null, cl = null;
    for (const c of home) { const n = (c.gridPos || 0) - (res.indexOf(c) + 1); if (n > 0 && n < 20 && (!gain || n > gain[1])) gain = [name(c), n]; }
    const people = home.filter(c => o.who[c.id] != null && ses.players.has(o.who[c.id])); if (people.length > 1) for (const c of people) { const t = q.tally[c.id] || { imp: 0, rec: 0 }, n = t.imp + t.rec; if (!cl || n < cl[1]) cl = [name(c), n]; }
    return { fast: F && F.bestLap ? name(F) : null, gain, clean: cl };
  }
  // Who was ahead of whom, for every friend raced against: kept in this browser only, by the name they had
  function book(ses, o, res) {
    const at = id => res.findIndex(c => o.who[c.id] === id), mine = at(ses.me); if (mine < 0) return; const B0 = get('slip_net_wins'), B = B0 && typeof B0 === 'object' && !Array.isArray(B0) ? B0 : {};
    for (const k in o.who) {
      const id = o.who[k]; if (id === ses.me || !ses.players.has(id)) continue; const his = at(id), n = '@' + clean(o.names[k], 16).toLowerCase(); if (his < 0 || !(res[mine].finished || res[his].finished)) continue;
      const w = Array.isArray(B[n]) && is.list(3, 3, is.num(0, 1e14))(B[n]) ? B[n] : [0, 0, 0]; w[mine < his ? 0 : 1]++; w[2] = Date.now(); B[n] = w;
    }
    const L = Object.keys(B).sort((a, b) => (B[b][2] || 0) - (B[a][2] || 0)); for (const k of L.slice(P.friends)) delete B[k]; put('slip_net_wins', B); NP.wins = null;
  }
  function done(ses, q, race) {
    const o = q.R.o, res = race.result; res.forEach((c, k) => { c.points = points(c, k); }); if (q.done === o.rn) return; q.done = o.rn; book(ses, o, res);
    if (!ses.host) return; q.after = awards(ses, o, race, res); ses.tellAll('play', ['after', q.after]); score(ses, o, res); redraw(ses);
  }

  // ---------- quick messages ----------
  // (three at once, then one every few seconds: held to by the sender's page, and by the host for everybody)
  const may = B => { const t = now(); B.n = Math.min(P.say, B.n + (t - B.t) / (P.sayEvery * 1000)); B.t = t; if (B.n < 1) return false; B.n--; return true; };
  function say(ses, k) { const q = of(ses); if (!SAY[k] || !may(q.rate)) return false; if (ses.host) spread(ses, 0, k); else { ses.toHost('play', ['say', k]); heard(ses, ses.me, k); } return true; }
  function spread(ses, id, k) { for (const p of ses.players.values()) if (p.d && p.id !== id) ses.tellOne(p.id, 'play', ['say', id, k]); heard(ses, id, k); }
  function heard(ses, id, k) {
    const q = of(ses), p = ses.players.get(id); if (!p || !SAY[k] || q.mute.has(id)) return; q.said.set(id, { k, t: now() }); const R = q.R;
    if (R && R.t0 && F1.Game.net === R && F1.Game.state === 'race') { const w = id === ses.me ? 'You' : p.name; if (F1.Game.spectate) feed(w + ': ' + SAY[k]); else if (F1.HUD) F1.HUD.message(w.toUpperCase(), 'blue', SAY[k].toUpperCase(), 3); }
    redraw(ses); setTimeout(() => redraw(ses), P.shown * 1000 + 50);
  }
  const saying = (q, id) => { const m = q.said.get(id); return m && now() - m.t < P.shown * 1000 ? SAY[m.k] : ''; };
  // over a name tag in the race (js/game.js draws the tag)
  function tag(ses, o, ctx, c, x, y) {
    const id = o.who[c.id], t = id == null || id === ses.me ? '' : saying(of(ses), id); if (!t) return; const w = Math.ceil(ctx.measureText(t).width) + 14; ctx.globalAlpha = 1; ctx.fillStyle = '#f4f6f8'; ctx.fillRect(x - w / 2, y - 21, w, 18); ctx.fillStyle = '#14161b'; ctx.fillText(t, x, y - 11.5);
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
  function unlay() { if (layer) layer.el.remove(); layer = null; }
  function feed(t) { if (!layer) return; const e = document.createElement('div'); e.textContent = t; layer.feed.appendChild(e); while (layer.feed.children.length > 4) layer.feed.firstChild.remove(); setTimeout(() => e.remove(), 6000); }
  function panel(ses, on) { const q = of(ses); q.open = on ? now() : 0; if (on && F1.Game.pitMenu) q.open = 0; if (on) q.pick = 0; paint(ses); }
  function choose(ses, k) { const q = of(ses); q.open = 0; if (!say(ses, k) && F1.HUD && !F1.Game.spectate) F1.HUD.message('WAIT A MOMENT', '', 'TOO MANY MESSAGES', 1.5); paint(ses); }
  // (written only when something of it changes)
  function paint(ses) {
    const q = of(ses), g = F1.Game; if (!layer) { if (!q.open && !g.spectate && !(g.mobile && g.mobile())) return; lay(ses); }
    if (q.open && (now() - q.open > 6000 || g.pitMenu)) q.open = 0; const live = g.state === 'race' && !g.paused, s = [live, !!q.open, q.pick, !!g.spectate, !!(g.mobile && g.mobile())].join(); if (s === layer.was) return; layer.was = s;
    layer.el.className = (live ? 'show' : '') + (q.open ? ' open' : '') + (g.spectate ? ' watch' : ''); [...layer.list.children].forEach((b, k) => b.classList.toggle('on', k === q.pick));
  }
  // B, then a number, or the arrows and Enter. On a gamepad the D-pad: left and right open it and choose, down sends
  function onkey(ses, code) {
    const q = of(ses); if (code === 'KeyB') { panel(ses, !q.open); return true; } if (!q.open || F1.Game.pitMenu) return false;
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
    if (race.done) { if (q.own) { q.own = false; g.spectate = false; F1.Viewer.stop(); } return; }
    if (q.own || !me || !(me.finished || me.retired)) { q.outT = 0; return; } if (!q.outT) q.outT = now(); if (now() - q.outT < P.after * 1000 || g.paused) return;
    const run = race.cars.filter(c => c !== me && !c.finished && !c.retired).sort((a, b) => a.pos - b.pos), c = run.find(c => q.R.o.who[c.id] != null) || run[0]; if (!c) return;
    q.own = true; g.spectate = true; F1.Viewer.start('spectate', race, { director: false, mode: 'tv', focusId: c.id, onExit: () => g.pause() }); document.getElementById('hud').classList.add('off'); if (g.showTouch) g.showTouch(); if (F1.Hints) F1.Hints.hide(); lay(ses); feed('Your race is over. Watch the others until they are home.');
  }
  const R0 = q => q.R;

  // ---------- one race of the session, on this machine ----------
  function frame(ses, q) {
    const R = q.R, race = R.race; if (!race || R.over) return; if (race.done && race.result) done(ses, q, race); watch(ses, q, race); paint(ses);
    if (R.o.watch && !q.here) {
      // (what happened long ago is no news: no lights, no messages)
      race.events.length = 0;
      if (R.err != null && Math.abs(R.err) < P.near && R.steps > 0) { q.here = true; ses.toHost('play', ['here', R.o.rn]); if (F1.Hints) F1.Hints.busy(null); } else if (F1.Hints && !q.busy) { q.busy = true; F1.Hints.busy('Catching up with the race'); }
    }
  }
  function start(ses, o) {
    const q = of(ses), R = q.R = ses.race; q.here = q.busy = false; q.told = null; q.vote = null; q.auto.clear(); q.res = 0; q.after = null; q.tally = {}; q.open = 0; q.own = false; q.outT = 0; push(ses);
    R.key = code => onkey(ses, code); R.pad = (b, v) => onpad(ses, b, v); R.tag = (ctx, c, x, y) => tag(ses, o, ctx, c, x, y);
    if (ses.host) { entrants(ses, o); told(ses); const mail = R.mail, out = R.out; R.mail = m => { if (m.e) tally(q, o, m.e, m.from); mail.call(R, m); }; R.out = m => { if (m.ev) for (const [, e] of m.ev) tally(q, o, e, 0); out.call(R, m); }; }
    if (o.watch) R.wheel = () => {}; // (nobody's car to hand to the AI)
    const asked = R.asked; R.asked = function (n) { asked.call(R, n); frame(ses, q); };
  }
  function back(ses) {
    const q = of(ses), R = q.R, done = R && R.race && R.race.done; q.R = null; unlay(); if (F1.Hints && q.busy && !q.here) F1.Hints.busy(null);
    if (!ses.host) return;
    // (still loading to watch a race that is over by now)
    for (const p of ses.players.values()) if (p.d && p.watching && !p.racing) { p.d.event(['late', ses.rn]); p.watching = 0; }
    ses.state = 'lobby';
    if (q.again) { q.again = false; overrule(ses, 'again'); } else if (done) open(ses); else push(ses);
  }

  // ---------- four times a second while there is a session ----------
  let timer = 0;
  function tick() {
    const ses = Net.session; if (!ses) { clearInterval(timer); timer = 0; return; }
    const q = of(ses), g = F1.Game, t = now();
    // (the results stay a minute, a replay as long as one likes; the others are waiting in the lobby)
    if (g && g.state === 'results' && g.net && g.net === ses.race && !g.net.go) { q.res += t - (q.resT || t); const left = Math.ceil(P.stay - q.res / 1000); if (left <= 0) g.net.lobby(); else NP.ui.leaving(left); }
    q.resT = t;
    ui.results(ses);
    if (!ses.host) return; if (q.champ) save(ses);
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
      if (m[0] === 'vote') cast(ses, p.id, m[1], m[2]); else if (m[0] === 'here') here(ses, p, m[1]); else if (m[0] === 'claim') claim(ses, p, m[1]); else if (m[0] === 'say' && may(p.say || (p.say = { n: P.say + 1, t: 0 }))) spread(ses, p.id, m[1]);
      return;
    }
    if (m[0] === 'key') given(ses, m[1], m[2]); else if (m[0] === 'say') heard(ses, m[1], m[2]);
    else if (m[0] === 'champ') { const C = m[1]; q.table = C ? { of: C.of, done: C.done, rows: C.rows.filter(r => r[2] < F1.Data.TEAMS.length).map(r => [r[0], r[6] ? clean(r[1], 16) : driver(r[2], r[3]), ...r.slice(2)]) } : null; redraw(ses); } else if (m[0] === 'after') { const a = m[1], n = x => (x ? [clean(x[0], 40), x[1]] : null); q.after = { fast: a.fast ? clean(a.fast) : null, gain: n(a.gain), clean: n(a.clean) }; redraw(ses); }
    else if (m[0] === 'room') {
      const r = m[1], V = r.vote, was = q.vote; q.on = r.on; q.told = r.told ? [r.told[0], clean(r.told[1])] : null;
      q.vote = V && V.got.length === V.of.length ? { n: V.n, of: V.of.map(o => [o[0], clean(o[1])]), end: now() + V.ms, sum: V.got.slice(), mine: was && was.n === V.n ? was.mine : null } : null;
      redraw(ses);
    }
  }
  Net.plug('play', {
    guest: m => fits(FROM_GUEST, m), host: m => fits(FROM_HOST, m), take, start, back,
    enter(ses, p) { issue(ses, p); ses.tellOne(p.id, 'play', ['room', view(ses)]); told(ses); push(ses); },
    lost(ses, p) { const q = of(ses); q.auto.delete(p.id); q.said.delete(p.id); q.mute.delete(p.id); if (q.vote) q.vote.got.delete(p.id); push(ses); if (q.champ) told(ses); },
    end(ses) { const q = of(ses); clearTimeout(q.wait); q.wait = 0; q.vote = null; unlay(); if (F1.Hints && q.busy && !q.here) F1.Hints.busy(null); },
  });
  Net.late = !!NS.WATCH; // (a room stays open while a race is on, js/net.js opened, once js/netsim.js can run a race for somebody who only watches)
  Net.on(ses => {
    if (!ses || ses.over) { if (Net.last === 'left' || Net.last === 'kick') put('slip_net_last', null); return; } if (!timer) timer = setInterval(tick, 250);
    // (a guest's browser remembers the room's code, to come in again after a lost connection or a reload)
    if (!ses.host && ses.code && ses.state === 'lobby' && !of(ses).noted) { of(ses).noted = true; put('slip_net_last', { code: ses.code, at: Date.now() }); }
  });

  // ---------- the lobby's part of it (js/netui.js draws the rest) ----------
  const redraw = ses => { if (ses === Net.session) Net.changed(); };
  const sum = V => V.sum || count(V), left = V => Math.max(0, Math.ceil((V.end - now()) / 1000));
  const wins = name => { if (!NP.wins) { const B = get('slip_net_wins'); NP.wins = B && typeof B === 'object' && !Array.isArray(B) ? B : {}; } const w = NP.wins['@' + String(name).toLowerCase()]; return Array.isArray(w) && w[0] >= 0 && w[1] >= 0 ? w : [0, 0]; };
  const ui = {
    // what of the room's state the left panel shows, to tell whether it must be drawn anew
    sig: ses => { const q = of(ses), V = q.vote, C = q.table; return [q.on, q.told, V && [V.n, sum(V), ui.mine(ses)], C && [C.of, C.done, C.rows.slice(0, 3)], now() - q.sureT < 3000]; },
    side: ses => { const q = of(ses); return [q.table, q.after, ses.list().map(p => [saying(q, p.id), q.said.has(p.id), q.mute.has(p.id)])]; },
    // (once a championship has begun its length stands)
    fixed: (ses, k) => k === 'champ' && !!ses && ui.on(ses),
    on: ses => { const C = of(ses).table; return !!C && C.done > 0 && C.done < C.of; },
    // your wins and theirs, for a player's line in the list
    about(ses, p) {
      const w = wins(p.name); if (p.id === ses.me || !(w[0] + w[1] > 0)) return '';
      return w[0] > w[1] ? `You lead ${w[0]} to ${w[1]}` : w[1] > w[0] ? `They lead ${w[1]} to ${w[0]}` : `Level at ${w[0]} each`;
    },
    // a player's line in the list: the wins, what they have just said, and Mute for whoever has said something
    line(c) {
      const { Z, e, s, p, h } = c, q = of(s), w = ui.about(s, p), t = saying(q, p.id); if (w) { const b = h('span', 'np-w'); b.textContent = w; e.children[2].appendChild(b); } if (t) { const b = h('span', 'np-t'); b.textContent = t; e.children[1].appendChild(b); }
      if (p.id !== s.me && (q.said.has(p.id) || q.mute.has(p.id))) { const b = h('div', 'nx-x np-mute'); b.textContent = q.mute.has(p.id) ? 'Unmute' : 'Mute'; e.appendChild(b); Z.push({ id: 'm' + p.id, el: b, activate: () => act.mute(s, p.id) }); }
    },
    talk(c) { if (c.s.players.size < 2) return; c.sub(c.right, 'Say something'); const g = c.h('div', 'np-talk'); c.right.appendChild(g); for (const k of INLOBBY) c.row(c.Z, g, 'say' + k, SAY[k], '', () => { say(c.s, k); }, { cls: 'np-q' }); c.para(c.right, 'In the race: press B, then a number. On a gamepad: left and right on the D-pad to choose, down to send.', 'nx-t nx-s np-hint'); },
    // on the first page: a championship cut short, a room to go back to
    home(c) { const S = saved(); if (S) c.row(c.Z, c.left, 'resume', 'Continue the championship', `After ${S.champ.done} of ${S.champ.of} races` + (S.code ? `, room code ${S.code}` : '. Invite the others again'), c.resume); },
    // the host may end a championship before its last race: two presses
    foot(c) { const { s } = c, q = of(s); if (!s.host || !ui.on(s)) return; const sure = now() - q.sureT < 3000; c.row(c.Z, c.left, 'endch', sure ? 'Press again to end it' : 'End the championship', 'The points are gone, the room stays', () => { if (now() - q.sureT < 3000) { q.sureT = 0; endChamp(s); return; } q.sureT = now(); redraw(s); setTimeout(() => redraw(s), 3050); }); },
    // the points, and the last race's awards: under the players
    list(c) {
      const { s, h, sub, para, right } = c, q = of(s), C = q.table, A = q.after;
      if (A && (A.fast || A.gain || A.clean)) { sub(right, 'The last race'); const g = h('div', 'np-aw'); right.appendChild(g); for (const [k, v] of ui.awards(A)) { const e = h('div', '', '<span></span><b></b>'); e.firstChild.textContent = k; e.lastChild.textContent = v; g.appendChild(e); } }
      if (!C) return; sub(right, C.done >= C.of ? 'Championship, final standings' : C.done ? `Championship after ${C.done} of ${C.of} races` : `Championship over ${C.of} races`); if (!C.rows.length) { para(right, 'Points for the first ten: 25, 18, 15, 12, 10, 8, 6, 4, 2 and 1. The AI drivers score as well.'); return; }
      const t = h('div', 'np-tab'); right.appendChild(t); C.rows.forEach((r, k) => { if (k > 9 && !r[6]) return; const T = F1.Data.TEAMS[r[2]], e = h('div', r[0] === s.me ? 'me' : '', '<em></em><i></i><b></b><span></span>'); e.style.setProperty('--tc', c.X.tcol(T)); e.children[0].textContent = k + 1; e.children[2].textContent = r[1]; e.children[3].textContent = r[4]; if (r[6]) e.classList.add('man'); t.appendChild(e); });
    },
    awards: A => [A.fast && ['Fastest lap', A.fast], A.gain && ['Most places gained', `${A.gain[0]}, ${A.gain[1]}`], A.clean && ['Cleanest driver', `${A.clean[0]}, ${A.clean[1] ? A.clean[1] + (A.clean[1] === 1 ? ' contact or warning' : ' contacts and warnings') : 'no contact'}`]].filter(Boolean),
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
        const e = c.row(Z, grid, 'v' + k, k ? o[1] : 'Same again', (k ? '' : o[1] + '. ') + (n[k] ? n[k] + (n[k] === 1 ? ' vote' : ' votes') : 'No votes yet'), () => act.vote(s, k), { cls: 'np-v' + (mine === k ? ' on' : '') });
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
  // player can do. NP.home() before there is a room, NP.data(ses) in one: read anew whenever Net.on says something changed.
  const home = () => { const S = saved(); return { again: again(), resume: S ? { done: S.champ.done, of: S.champ.of, code: S.code } : null }; };
  function data(ses) {
    const q = of(ses), V = q.vote, C = q.table, my = ui.mine(ses);
    return {
      racing: !ses.host && !!q.on,                                              // a guest who came in during a race
      told: q.told && { how: q.told[0], name: q.told[1] },                      // how the last vote ended: vote, host, again
      vote: V && { left: left(V), options: V.of.map((o, k) => ({ id: o[0], name: o[1], again: !k, votes: sum(V)[k], mine: my === k })) },
      champ: C && { of: C.of, done: C.done, running: ui.on(ses), over: C.done >= C.of, rows: C.rows.map((r, k) => ({ place: k + 1, me: r[0] === ses.me, player: r[0], name: r[1], team: r[2], driver: r[3], points: r[4], wins: r[5], person: !!r[6] })) },
      awards: q.after,                                                          // { fast: name, gain: [name, places], clean: [name, contacts and warnings] }, each may be null
      say: SAY.map((text, k) => ({ k, text, lobby: INLOBBY.includes(k) })),
      players: ses.list().map(p => { const w = wins(p.name); return { id: p.id, won: p.id === ses.me ? 0 : w[0], lost: p.id === ses.me ? 0 : w[1], said: saying(q, p.id), spoke: q.said.has(p.id), muted: q.mute.has(p.id) }; }),
    };
  }
  const act = {
    vote: (ses, k) => { const V = of(ses).vote; if (!V || !V.of[k]) return; if (ses.host) cast(ses, 0, V.n, k); else { V.mine = k; ses.toHost('play', ['vote', V.n, k]); redraw(ses); } },
    rematch: ses => (F1.Game.net ? rematch(ses) : overrule(ses, 'again')), endChamp: ses => endChamp(ses), say: (ses, k) => say(ses, k),
    mute: (ses, id) => { const q = of(ses); if (!q.mute.delete(id)) { q.mute.add(id); q.said.delete(id); } redraw(ses); },
  };
  const rematch = ses => { of(ses).again = true; if (F1.Game.net) F1.Game.net.lobby(); };
  const NP = F1.NetPlay = { home, data, act, onkey, onpad, SAY, say, again, resume, saved, endChamp, standing, awards, P, of, cast, open, decide, overrule, rematch, tick, ui, FROM_GUEST, FROM_HOST };
  void U;
})(typeof window !== 'undefined' ? window : globalThis);
