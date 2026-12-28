// Multiplayer's screens: host or join, the invitation, the lobby, the circuits, the rules, your car (js/net.js has the
// connections, js/netplay.js what a room does between its races, css/net.css the look). One screen, 'net': what it
// shows is worked out anew from the session each time something changes (draw), and the page is then changed only where it
// differs (patch), so that focus, typing and movement go on. js/netplayui.js draws the vote, messages, championship and
// results. Open races: js/netopen.js has the list and joins, js/netmod.js reports and what stands against this player.
// Whatever another player has sent goes on the page as text only (E, never as HTML).
(function (G) {
  'use strict';
  const F1 = G.F1, U = F1.U, Net = F1.Net, NP = F1.NetPlay, PU = F1.NetPlayUI, Skin = F1.Skin;
  if (!Net) return;
  const get = (k, d) => { try { const v = JSON.parse(localStorage.getItem(k)); return v == null ? d : v; } catch (e) { return d; } }, put = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* private window */ } };
  const me = Object.assign({ name: '', team: 0, driver: 0, set: null, track: '' }, get('slip_net', {}));
  const keep = () => put('slip_net', me), now = () => performance.now();
  // where the player is on this screen: '' the first page or the lobby, 'join', 'answer', 'invite', 'joining', 'circuits', 'car',
  // 'modes', 'open' (the open races), 'report'. tab: the lobby's; open: the player whose line is opened; look: the circuit looked at; asked: came by a room's link
  const V = { at: '', tab: 'grid', err: '', code: '', offer: null, link: '', copied: '', room: '', asked: 0, open: -1, look: '', keep: '', keepT: 0, seen: '', rep: null, repDone: null, pub: false, words: '' };
  const O = () => F1.NetOpen, M = () => F1.NetMod;
  // the room code a guest came in by; '' when they came by a link (then s.code is the session's own function for the letters on the board)
  const cameBy = s => (typeof s.code === 'string' ? s.code : '');
  // Which page looks at the list of open races. The same page is built anew when a downloaded theme arrives, and the old one
  // finds out a moment later that it is gone: it must not end the look then, only the page that looked last may.
  // since: when the wait for the list began (0: it is here); bad: it did not come, and stays so until it does or one asks again
  const LIST = { page: null, since: 0, bad: false, wait: 10000 };
  const watch = (page, on) => { if (on) { LIST.page = page; O().look(); } else if (LIST.page === page) { LIST.page = null; LIST.since = 0; LIST.bad = false; O().leave(); } };
  const listLate = () => LIST.since > 0 && now() - LIST.since >= LIST.wait;

  // ---------- words ----------
  // Why it ended, and what to do next: title, text, and what can be done, the first being the best
  const ENDED = {
    host: ['The host has left', 'That closes the room. Host the next race yourself, or join another room.', ['host', 'join']],
    lost: ['Connection lost', 'The connection to the host broke off. If the room is still open you can go straight back in.', ['again', 'join']],
    failed: ['No connection', 'The two networks did not find a way to each other. Try once more, or ask the host for an invitation link. If that fails too, a router or firewall in between does not allow direct connections.', ['again', 'join']],
    version: ['Two versions of the game', 'You and the host are not on the same version. Both of you reload the page, then join again.', ['reload', 'join']],
    full: ['The room is full', 'There are eight drivers in it already. Try again when somebody has left, or host a race yourself.', ['again', 'host']],
    racing: ['The race has started', 'Nobody can come in at the moment. Try again when they are back in the lobby.', ['again', 'join']],
    kick: ['Removed from the room', 'The host has taken you out of this room.', ['join', 'host']],
    noroom: ['No room with that code', 'Check the code with the host. The room may also have been closed.', ['code', 'join']],
    noserver: ['Room codes do not work right now', 'The room server does not answer. Ask the host for an invitation link instead: that works without it.', ['again', 'join']],
    broke: ['The game had an error', 'Your race ended because of it. Reload the page before the next one.', ['reload']],
    flood: ['Connection closed', 'The connection to the room was closed. Try to join again.', ['again', 'join']],
  };
  ENDED.bad = ENDED.late = ENDED.flood;
  // (of open races: js/netopen.js has the sentence)
  for (const [k, t] of [['removed', 'Removed from the race'], ['closed', 'The race was closed'], ['spent', 'Open races have to stop'], ['met', 'You have left this race'], ['old', 'The race has closed']]) ENDED[k] = [t, 'You can join another race.', ['open', 'host']];
  const ERR = {
    none: 'There is no code in that text. Copy the whole message and try again.', cut: 'That code is not complete. Copy all of it and try again.', version: 'That code was made by a different version of the game. Both of you reload the page, then start with a new link.', used: 'That code has been used already or has run out. Make a new link for this player.',
    room: 'A room code has six letters and digits. The letters I and O and the digits 0 and 1 are never in it.',
    ownHost: 'That is your own invitation. Paste the code your friend sends back.', ownGuest: 'That is an answer, not an invitation. Paste the link or the code the host sent you.',
    copy: 'The browser did not allow copying. Select the text and copy it by hand.', paste: 'The browser did not allow reading what you copied. Click into the box and press Ctrl and V.',
  };
  // the rules come from js/netset.js, in groups under race setup's own headings (js/ui.js SETUP): one group at a time, so that
  // many rules stay a page and not a wall
  const GROUPS = [['race', 'Race'], ['weather', 'Weather and time'], ['rules', 'Rules and damage']], word = (k, v) => F1.NetSet.word(k, v), rulesOf = s => (NP && NP.rules ? NP.rules(s) : F1.NetSet.rows(s.set));
  // the kinds of race: name, one line about it (js/netplay.js KINDS says which of them this build can do)
  const KIND = {
    race: ['Race', 'Everybody for themselves.'], teams: ['Team race', 'Two teams, points added. AI drivers fill the empty seats.'], attack: ['Time attack', 'The best lap in a fixed time wins. The others are ghosts.'],
    knockout: ['Elimination', 'The last car of every lap is out.'], coop: ['Two against the AI', 'You two share a team and drive a championship against the AI. Exactly two players.'],
  };
  const names = L => { const N = L.map(p => p.name); return N.length < 3 ? N.join(' and ') : N.length === 3 ? `${N[0]}, ${N[1]} and ${N[2]}` : `${N[0]}, ${N[1]} and ${N.length - 2} more`; };
  const many = n => (n === 1 ? 'one more player' : `${n} more players`);
  // players whose game would race differently (js/netprint.js); hardly ever anybody
  const odd = s => (NP && NP.differs && NP.differs(s)) || [];
  // why the race cannot start yet, for host and guest alike: '' when it can
  function why(s) {
    const o = s.pub && O() && O().room(s), far = (o && o.far) || [], you = p => p.id === s.me, L = s.list().filter(p => !far.includes(p.id)), is = f => L.filter(f), T = s.track, busy = is(p => p.trk === 'busy' && !p.away), lacks = is(p => p.trk === 'none' || p.trk === 'diff'), away = is(p => p.away && !you(p)), load = is(p => (p.prep | 0) < 100 && p.trk === 'ok' && !p.away), not = is(p => p.id && !p.ready && (!p.away || you(p)));
    if (!T) return s.host ? 'Choose a circuit first.' : 'The host is choosing a circuit.';
    if (!T.print && s.host) return 'Getting the circuit ready.';
    if (s.host && s.wait() === 'pair') return 'This needs exactly two players.';
    if (L.length < 2) return 'You need at least one more player.';
    // (one player with what they are at; those after them are counted. What only a person can change comes first)
    const all = [[away, () => 'still in the last race'], [lacks, p => (p.trk === 'none' ? 'the circuit is missing there' : 'their circuit is a different one')], [busy, () => 'checking the circuit'], [load, p => `loading the circuit, ${p.prep | 0} %`], [not, () => '']].flatMap(([Q, f]) => Q.map(p => [p, f(p)])).filter(([p], k, A) => A.findIndex(x => x[0] === p) === k), mine = all.find(([p]) => you(p));
    const other = odd(s); if (other.length && !mine) return other[0].text + (other.length > 1 ? ` The same goes for ${many(other.length - 1)}.` : '');
    if (mine && !(mine[0].ready === false && !mine[1])) return `This page is ${mine[1]}.`.replace('is their circuit is', 'has a circuit that is').replace('is the circuit is missing there', 'does not have the circuit');
    if (mine) return all.length > 1 ? `Waiting for you and ${many(all.length - 1)}.` : 'Everybody is waiting for you.';
    if (all.length && all.every(x => !x[1])) return `Waiting for ${names(not)} to be ready.`;
    if (all.length) return `Waiting for ${all[0][0].name}: ${all[0][1]}.` + (all.length > 1 ? ` And for ${many(all.length - 1)}.` : '');
    return '';
  }

  // What is true for this player while a race is on: null when none is. (This page is on show, so it is not in a race itself.) With a
  // race of its own the page is about to change to it, as a driver or, when the host says so, to watch. Without one the race belongs to
  // the others, and whether it is still on once the circuit is ready here only the host will know then
  function during(s, R) {
    const o = s.pub && O() && O().room(s), far = !!o && (o.far || []).includes(s.me), L = s.list(), my = L.find(q => q.id === s.me) || {}, host = L.find(q => q.id === 0) || {};
    if (s.race) return s.race.o.watch ? { label: 'A race is on', text: far ? 'You watch this race.' : 'You watch this race. You drive in the next one.' } : { label: 'The race starts', text: 'The race is being prepared.' };
    if (s.host || R && R.load || s.trk === 'none' || s.trk === 'diff') return null;
    if (R && R.on && !my.away) return { label: 'A race is on', text: far ? o.note : s.trk !== 'ok' || (my.prep | 0) < 100 ? 'The circuit is not ready here yet. You watch if the race is still on by then.' : 'You drive in the next one.' };
    return host.away && !(R && R.on) ? { label: 'One moment', text: '' } : null; // (a race is just beginning or just over: the next message says which)
  }

  // what js/ui.js hands over with the screen: its own parts, the flags, the way to another screen
  let page = null;

  // ---------- circuits ----------
  // every circuit that can be raced here: the game's, the player's imports, and saved generated ones
  function circuits() {
    const T = F1.Tracks, L = (T.list ? T.list() : T.DEFS.concat(T.REAL || [])).map(d => ({ id: d.id, name: d.name, kind: d.imported ? 'Your imports' : (T.kindName && T.kindName(d)) || '', def: d })), have = new Set(L.map(d => d.id));
    for (const m of get('slip_maps', [])) if (m && typeof m.id === 'string' && !have.has(m.id)) L.push({ id: m.id, name: String(m.name || m.id), kind: 'Your own', pts: Array.isArray(m.pts) ? m.pts : null, km: +m.km || 0, corners: m.corners | 0 });
    return L;
  }
  const lastTrack = () => { const L = circuits(), l = F1.Game.lastRun && F1.Game.lastRun(); return (L.find(c => c.id === me.track) || L.find(c => l && c.id === l.track) || L[0]).id; };
  // what is known of a circuit without building it: name, country, length, corners, and its line
  const known = new Map();
  function about(id) {
    if (!id) return null; const had = known.get(id); if (had) return had;
    const c = circuits().find(c => c.id === id), tr = (F1.Premade && F1.Premade[id]) || (F1.Race.hasTrack && F1.Race.hasTrack(id) ? F1.Race.getTrack(id) : null); if (!c && !tr) return null;
    const d = c && c.def, a = { id, name: c ? c.name : tr.name, kind: c ? c.kind : '', flag: d && page.FLAGS[d.flag] || '', country: d && d.country || '', blurb: d && d.blurb || '', km: tr ? tr.L / 1000 : c && c.km || 0, corners: tr ? tr.apexes.length : c && c.corners || 0, svg: '' };
    const P = []; if (tr) { const n = Math.min(320, tr.N); for (let k = 0; k < n; k++) { const i = Math.floor(k / n * tr.N); P.push([tr.x[i], tr.y[i]]); } } else if (c.pts) for (let i = 0; i < c.pts.length; i += 2) P.push([c.pts[i], c.pts[i + 1]]);
    if (P.length > 2) {
      let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9; for (const [x, y] of P) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
      const k = 1000 / Math.max(x1 - x0, y1 - y0, 1), pad = 70, W = (x1 - x0) * k + pad * 2, H = (y1 - y0) * k + pad * 2, at = ([x, y]) => [((x - x0) * k + pad).toFixed(1), ((y - y0) * k + pad).toFixed(1)], line = L => L.map((p, i) => (i ? 'L' : 'M') + at(p).join(' ')).join('');
      const all = line(P) + 'Z', n = P.length, [sx, sy] = at(P[0]).map(Number), [qx, qy] = at(P[1]).map(Number), l = Math.hypot(qx - sx, qy - sy) || 1, nx = -(qy - sy) / l, ny = (qx - sx) / l;
      const zones = tr && tr.drs ? tr.drs.map(z => { let i = Math.round(z.act / tr.L * n); const e = Math.round(z.end / tr.L * n), Q = []; for (const to = e < i ? e + n : e; i <= to; i++) Q.push(P[i % n]); return Q.length > 1 ? `<path class="m-o" d="${line(Q)}"/>` : ''; }).join('') : '';
      a.svg = `<svg class="mp-svg" viewBox="0 0 ${W.toFixed(0)} ${H.toFixed(0)}" aria-hidden="true"><path class="m-c" d="${all}"/><path class="m-b" d="${all}"/><path class="m-l" d="${all}"/>${zones}<path class="m-r" pathLength="100" d="${all}"/><path class="m-s" d="M${(sx - nx * 34).toFixed(1)} ${(sy - ny * 34).toFixed(1)}L${(sx + nx * 34).toFixed(1)} ${(sy + ny * 34).toFixed(1)}"/></svg>`;
      known.set(id, a);
    }
    return a;
  }

  // ---------- making and changing the page ----------
  // E('div', 'cls', { 'data-x': 1, key: 'k' }, child, 'text'): text is always text
  function E(tag, cls, ...kids) {
    const e = document.createElement(tag); if (cls) e.className = cls;
    for (const k of kids.flat(3)) {
      if (k == null || k === false || k === '') continue;
      if (k.nodeType) e.appendChild(k); else if (typeof k === 'object') { for (const n in k) if (k[n] != null && k[n] !== false) { if (n === 'html') e.innerHTML = k[n]; else if (n === 'vars') for (const v in k.vars) e.style.setProperty(v, k.vars[v]); else e.setAttribute(n === 'key' ? 'data-key' : n, k[n]); } } else e.appendChild(document.createTextNode(k));
    }
    return e;
  }
  const icon = (n, cls) => { const e = E('i', 'mp-i' + (cls ? ' ' + cls : ''), { html: Skin.icon(n) }); e.setAttribute('data-same', n); return e; };
  // The page (a) made like the new one (b): same places stay the same elements. data-same: the inside is known to be as it was
  function patch(a, b) {
    for (const n of [...a.attributes]) if (!b.hasAttribute(n.name)) a.removeAttribute(n.name);
    const same = a.getAttribute('data-same'), keepIn = same != null && same === b.getAttribute('data-same');
    for (const n of b.attributes) if (a.getAttribute(n.name) !== n.value) a.setAttribute(n.name, n.value);
    if (keepIn || a.tagName === 'INPUT' || a.tagName === 'TEXTAREA') return;
    const old = new Map(); for (const c of a.childNodes) { const k = c.nodeType === 1 && c.getAttribute('data-key'); if (k) old.set(k, c); }
    let at = a.firstChild;
    for (const n of [...b.childNodes]) {
      const k = n.nodeType === 1 && n.getAttribute('data-key'); let c = k ? old.get(k) : at;
      if (!k) while (c && c.nodeType === 1 && c.getAttribute('data-key')) c = c.nextSibling;
      if (c && c.nodeType === n.nodeType && c.nodeName === n.nodeName) {
        if (c === at) at = at.nextSibling; else a.insertBefore(c, at);
        if (k) old.delete(k); if (n.nodeType === 1) patch(c, n); else if (c.data !== n.data) c.data = n.data;
      } else a.insertBefore(n, at);
    }
    while (at) { const c = at; at = at.nextSibling; c.remove(); }
  }

  // The screen in five parts. P is what they share: what the player may choose now (acts), the pages (home, lobby, ...), and what
  // is drawn and by whom. Each part puts in P what the others take from it. First: the pieces all pages are made of, and what
  // the player does
  function parts(P) {
    const { X, T, snd, rooms, S, root } = P;
    // something one can choose: its name, what it does; o: left, right (a value), focus (looked at), first (where the focus begins)
    function it(e, id, fn, o = {}) { e.setAttribute('data-id', id); if (!e.hasAttribute('data-key')) e.setAttribute('data-key', id); e.setAttribute('role', 'button'); P.acts.set(id, Object.assign({ fn }, o)); return e; }
    const btn = (id, text, fn, cls, more) => it(E('div', 'mp-btn' + (cls ? ' ' + cls : ''), E('span', '', text), more && E('small', '', more)), id, fn);
    // a choice in large words, with one line about it
    const say = (id, text, small, fn, o) => it(E('div', 'mp-w', E('b', '', text), E('small', '', small)), id, fn, o);
    const p = (cls, ...t) => E('p', cls, ...t);
    // (a team's colour, and black or white on it, whichever reads better)
    const lum = c => { const m = /^#(..)(..)(..)$/.exec(c), f = v => (v = parseInt(v, 16) / 255) <= .03928 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4; return m ? .2126 * f(m[1]) + .7152 * f(m[2]) + .0722 * f(m[3]) : 0; };
    const team = k => { const t = Skin.team(k); return { '--tc': t.main, '--tk': lum(t.main) > .18 ? '#0b0c0f' : '#fff' }; };
    const car = (k, angle) => E('img', 'mp-car', { src: Skin.car(T[k].id, angle || 'side'), alt: '', draggable: 'false', key: 'car' + k });
    const map = (id, cls) => { const a = about(id); return E('div', 'mp-map ' + (cls || ''), a && a.svg ? { html: a.svg, 'data-same': id, key: 'map' + id } : { key: 'map-' }); };
    const flag = a => a && a.flag && E('span', 'mp-flag', { html: a.flag, 'data-same': a.id });
    const chip = (q, fly) => E('span', 'mp-chip', { vars: team(q.team), 'data-fly': fly }, String(T[q.team].drivers[q.driver][3]));
    const K = { report: s => M() && s.pub && M().people(s).some(x => !x.can) && btn('repo', 'Report a driver', () => { V.rep = V.repDone = null; go('report'); }), muted: s => !!(M() && s.pub && M().muted()), E, it, btn, field, say, p, team, car, map, chip, icon, about, names, V, T, snd, draw: () => P.draw(), X, word };
    async function copy(text, tag) {
      const ok = await F1.U.copyText(text);
      V.copied = ok ? tag : ''; V.err = ok ? '' : ERR.copy; P.draw(); clearTimeout(copy.t); copy.t = setTimeout(() => { V.copied = ''; P.draw(); }, 4000);
    }
    // (the browser may ask whether the page may read what was copied; Ctrl V anywhere on the page always works)
    const paste = async then => { let t = ''; try { t = await navigator.clipboard.readText(); } catch (e) { V.err = ERR.paste; P.draw(); return; } then(t); };
    const go = at => { V.at = at; V.err = ''; V.copied = ''; V.open = -1; V.look = V.keep = ''; P.draw(); };

    // ----- what the player does -----
    const myself = () => ({ name: me.name, team: me.team, driver: me.driver, set: me.set });
    const host = () => { const s = Net.host(myself()); go(''); s.pick(lastTrack()); if (rooms()) s.openRoom(Net.cloudWire); P.draw(); };
    const resume = () => { V.at = ''; V.err = ''; const s = NP.resume(myself()); if (s) { if (!s.track) s.pick(lastTrack()); if (rooms()) s.openRoom(Net.cloudWire); } P.draw(); };
    async function invite() { V.offer = null; go('invite'); const s = S(); try { const q = await s.invite(); if (S() === s) { V.offer = q; P.draw(); } } catch (e) { if (S() === s) { V.err = 'The browser could not make a link: ' + (e.message || e); P.draw(); } } }
    async function take(text) {
      const s = S(); if (!s || !text.trim() || text === P.took && now() - P.tookT < 4000) return; P.took = text; P.tookT = now(); // (a box tells of a paste twice)
      const e = await s.take(text); V.err = e ? ERR[e === 'own' ? 'ownHost' : e] || ERR.cut : ''; if (!e) V.at = 'joining'; P.draw();
    }
    async function join(text) {
      if (S()) return;
      const c = Net.Codes.read(text); if (c.err || c.kind !== 0 || !c.same) { V.err = c.err ? ERR[c.err] : c.kind !== 0 ? ERR.ownGuest : ERR.version; V.link = ''; P.draw(); return; }
      V.err = ''; V.link = ''; V.code = ''; V.at = 'answer'; const s = Net.guest(myself()); P.draw();
      const a = await s.answer(text); if (S() !== s) return;
      if (a.err) { s.end('left'); V.at = 'join'; V.err = ERR[a.err === 'own' ? 'ownGuest' : a.err] || ERR.cut; P.draw(); return; }
      V.code = a.code; copy(a.code, 'code');
    }
    // into a room by its code
    const enter = text => {
      if (S()) return; const c = Net.roomOf(text); if (!c) { V.err = ERR.room; V.at = 'join'; P.draw(); return; }
      V.err = ''; V.link = ''; V.room = c; V.at = 'join'; Net.guest(myself()).enterRoom(c, Net.cloudWire); P.draw();
    };
    const pasted = t => (Net.Codes.read(t).err === 'none' ? enter(t) : join(t));
    const quit = () => { const s = S(); if (s) s.leave(); V.offer = null; V.code = ''; V.tab = 'grid'; go(''); };
    // leaving a lobby with people in it takes two presses
    const sure = () => now() - P.armed < 3000;
    const leave = () => { const s = S(); if (s && s.players.size > 1 && !sure()) { P.armed = now(); P.draw(); setTimeout(P.draw, 3050); return; } P.armed = 0; quit(); };
    const mine = o => { Object.assign(me, o); keep(); const s = S(); if (s && s.state === 'lobby') s.mine(o); else P.draw(); };
    const forget = () => { Net.last = ''; };
    // ----- open races: what the player does -----
    const openRaces = () => { forget(); go('open'); if (M()) M().look(); }, told = p => Promise.resolve(p).then(w => { if (typeof w === 'string' && w && S()) V.err = w; P.draw(); });
    const hostOpen = () => { const o = O(), id = lastTrack(); go('open'); told(o.host({ track: o.may(id) ? id : '', set: me.set || {} })); };
    const lastRoom = () => V.room || (NP && NP.again()) || '';

    // ----- the frame: where one is, the title, what stands beside it -----
    const head = (title, ...more) => E('header', 'mp-h', { key: 'head' }, E('div', 'mp-tag', E('b', '', 'Multiplayer'), E('span', '', 'Beta')), E('h1', 'mp-t', { key: 't' }, title), ...more);
    const error = () => V.err && p('mp-err', { key: 'err', role: 'alert' }, V.err);
    // name and car: on the first pages, and in Your car
    function field(id, label, value, o) {
      const i = E('input', '', {
        type: 'text', autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false', maxlength: o.max,
        placeholder: o.hint, enterkeyhint: o.enter && 'send', 'aria-label': label, 'data-value': value,
      });
      return it(E('label', 'mp-f' + (o.cls ? ' ' + o.cls : ''), E('span', '', label), i, o.after), id, () => { const x = root.querySelector(`[data-id="${id}"] input`); if (x) { x.focus(); x.select(); } }, { input: o.input, done: o.done, enter: o.enter });
    }
    const myName = () => field('name', 'Your name', me.name, { max: 16, hint: 'Player', done: v => mine({ name: F1.NetSim.cleanName(v) }) });
    const myCar = () => { const s = S(), L = s && s.state === 'lobby' ? s.list().find(q => q.id === s.me) : null; return L || me; };
    // the player's own car, as large as on the game's first page
    const hero = () => { const c = myCar(), id = T[c.team].id; return E('img', 'mp-hero', { src: Skin.id === 'streak' ? `assets/ui/streak/car_${id}.webp` : Skin.car(id, 'front34'), alt: '', draggable: 'false', key: 'hero' + id }); };
    function person() {
      const c = myCar(), t = T[c.team], d = t.drivers[c.driver];
      return E('section', 'mp-me', { key: 'me', vars: team(c.team) }, myName(), it(E('div', 'mp-f mp-pick', E('span', '', 'Your car'), E('div', '', E('i', 'mp-no', String(d[3])), E('b', '', t.name), icon('right'))), 'mycar', () => go('car')));
    }
    const privacy = () => p('mp-note', { key: 'note' }, 'Players connect directly to each other, so everybody in a room can see each other\u2019s internet address. Only play with people you know. To find your own address the browser asks a server of Cloudflare and one of Google, so they see it too.' + (rooms() ? ' Room codes go through a small server of this game at Cloudflare; the race does not.' : ''));
    Object.assign(P, { hero, head, error, p, say, resume, enter, host, forget, go, openRaces, person, privacy, lastRoom, join, field, it, btn, paste,
      pasted, quit, copy, take, team, car, invite, told, K, map, flag, sure, leave, myCar, mine, myName, hostOpen });
  }

  // hosting, joining, an invitation, and the end of a session
  function firstPages(P) {
    const { rooms, hero, head, error, p, say, resume, enter, host, forget, go, openRaces, person, privacy, lastRoom, join, field, it, snd, root, btn,
      paste, pasted, quit, copy, take } = P;
    function home() {
      const last = Net.last && ENDED[Net.last]; if (last) return ended(V.pub && O() ? [last[0], O().why(Net.last) || last[1], Net.last === 'version' || Net.last === 'broke' ? last[2] : ['open', 'host']] : last);
      const c = rooms() && NP && NP.again(), R = NP && NP.saved(), own = !R && rooms() && NP && NP.kept();
      const news = M() && M().news(), open = O() && rooms();
      return [hero(), head(open ? 'Race other people' : 'Race your friends'),
        E('section', 'mp-in', { key: 'in' }, error(), news && news.news && p('mp-news', news.news), p('mp-lead', 'Up to eight drivers in one race. AI drivers fill the grid.'),
          E('div', 'mp-ws', R && say('resume', 'Continue the championship', `After ${R.champ.done} of ${R.champ.of} races` + (R.code ? `, room ${R.code}` : ''), resume), own && say('resume', 'Open your room again', `With the same code, ${own.code}`, resume), c && !(own && own.code === c) && say('again', `Back to room ${c}`, 'The room you were in last', () => enter(c)),
            say('host', 'Host a race', 'You choose the circuit and the rules, and get a code for your friends', host), say('join', 'Join a race', rooms() ? 'With the code or the link the host gives you' : 'With the link the host gives you', () => { forget(); go('join'); }),
            open && say('open', 'Open races', 'With whoever is here now, no code needed', openRaces))),
        person(), privacy()];
    }
    // the session is over: what happened and what can be done now
    function ended([title, text, what]) {
      const code = lastRoom(), DO = {
        host: () => say('host', 'Host a race', 'A new room, with your circuit and rules', host), join: () => say('join', 'Join another room', 'With a code or a link', () => { forget(); V.room = ''; go('join'); }), code: () => say('code', 'Correct the code', `You typed ${V.room || 'a code'}`, () => { forget(); go('join'); }),
        open: () => O() && rooms() && say('open', 'Open races', 'With whoever is here now, no code needed', openRaces),
        again: () => code && say('again', 'Try again', `Room ${code}`, () => { forget(); enter(code); }), reload: () => say('reload', 'Reload the game', code ? `Then back to room ${code}` : 'Takes a few seconds', () => { if (code) location.href = Net.roomLink(code); else location.reload(); }),
      };
      const L = what.map(k => DO[k]()).filter(Boolean);
      return [hero(), head(title), E('section', 'mp-in mp-end', { key: 'end' }, p('mp-lead', text), E('div', 'mp-ws', L, say('home', 'Back', 'To the start of Multiplayer', () => { forget(); go(''); })))];
    }
    const LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    const typed = v => { V.room = v; if (Net.roomOf(v)) V.room = Net.roomOf(v); else V.room = v.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6); };
    // the six places of a room's code. They are one text box, so typing, pasting and a phone's keyboard all work
    function cells(value, o) {
      const L = [...value.padEnd(6)].slice(0, 6);
      return E('div', 'mp-cells' + (o ? ' ' + o : ''), { 'aria-label': value ? 'Room code ' + [...value].join(' ') : null, role: value ? 'img' : null }, L.map((c, k) => E('span', c.trim() ? 'on' : k === Math.min(5, value.length) ? 'at' : '', c.trim() || '\u00a0')));
    }
    function joinView() {
      if (V.link) return [hero(), head('You have an invitation'), E('section', 'mp-in', { key: 'inv' }, error(), p('mp-lead', 'Joining connects you directly to the host.'), E('div', 'mp-ws', say('go', 'Join the race', 'Nothing is connected until you press this', () => join(V.link), { first: 1 }), say('back', 'Not now', '', () => { V.link = ''; go(''); }))), person(), privacy()];
      if (V.room && V.asked) return [hero(), head('You are invited'), E('section', 'mp-in', { key: 'asked' }, error(), p('mp-lead', 'to this room:'), cells(V.room, 'show'), E('div', 'mp-ws', say('go', 'Join the room', 'Nothing is connected until you press this', () => enter(V.room), { first: 1 }), say('back', 'Not now', '', () => { V.room = ''; V.asked = 0; go(''); }))), person(), privacy()];
      const full = Net.roomOf(V.room), pad = F1.Game.usingPad, code = rooms();
      const box = code && field('code', 'Room code', V.room, { max: 5000, cls: 'mp-code-in', input: (v, i) => { if (Net.Codes.read(v).err !== 'none') { V.room = ''; i.value = ''; join(v); return; } typed(v); if (i.value !== V.room) i.value = V.room; P.draw(); if (Net.roomOf(V.room)) { i.blur(); P.focusOn('go'); } }, after: cells(V.room) });
      return [hero(), head('Join a race'),
        E('section', 'mp-in', { key: 'join' }, p('mp-lead', code ? 'Type the code the host has told you.' : 'Paste the link the host sent you.'), error(), box,
          !code && field('link', 'Link or code from the host', '', { max: 5000, hint: 'Paste it here', input: v => { if (v.length > 40) join(v); }, done: v => { if (v.trim()) join(v); } }),
          code && pad && E('div', 'mp-keys', { key: 'keys' }, [...LETTERS].map(c => it(E('span', 'mp-k', c), 'k' + c, () => { if (V.room.length < 6) V.room += c; if (V.room.length === 6) { P.draw(); P.focusOn('go'); } else P.draw(); })), it(E('span', 'mp-k wide', 'Delete'), 'kdel', () => { V.room = V.room.slice(0, -1); P.draw(); })),
          E('div', 'mp-row', code && it(E('div', 'mp-go' + (full ? '' : ' off'), { key: 'go' }, E('b', '', 'Join')), 'go', () => (full ? enter(V.room) : (snd('back'), root.querySelector('[data-id=code] input').focus()))), btn('paste', 'Paste and join', () => paste(pasted)), btn('back', 'Back', () => { V.room = ''; V.asked = 0; go(''); })),
          code && p('mp-small', 'A link from the host works here too: copy it, then press Paste and join.')),
        person(), privacy()];
    }
    function joining(s) {
      if (cameBy(s)) return [hero(), head('Joining'), E('section', 'mp-in', { key: 'jng' }, cells(cameBy(s), 'show wait'), p('mp-lead mp-wait', 'Asking the host to let you in. This takes a few seconds.'), E('div', 'mp-row', btn('stop', 'Cancel', () => { quit(); go('join'); })))];
      return [hero(), head('Send this back'), E('section', 'mp-in', { key: 'ans' }, error(), !V.code ? p('mp-lead mp-wait', 'Making your answer. This takes a few seconds.') : [p('mp-lead', 'Send this code to the host, the way they sent you the link. You are in as soon as they paste it.'), E('div', 'mp-long', V.code), E('div', 'mp-row', it(E('div', 'mp-go', E('b', '', V.copied === 'code' ? 'Copied' : 'Copy the code')), 'copy', () => copy(V.code, 'code'), { first: 1 }), btn('stop', 'Cancel', quit)), p('mp-small mp-wait', 'Waiting for the host. Keep this page open.')], !V.code && E('div', 'mp-row', btn('stop', 'Cancel', quit)))];
    }
    // an invitation without the room server: a link there, a code back
    function inviteView() {
      const link = V.offer ? Net.linkOf(V.offer.code) : '';
      return [head('Invite by link'), E('section', 'mp-in mp-two', { key: 'invite' }, error(),
        V.at === 'joining' ? p('mp-lead mp-wait', 'Connecting to your friend. This takes a few seconds.') : !link ? p('mp-lead mp-wait', 'Making a link. This takes a few seconds.') : E('ol', 'mp-steps',
          E('li', '', E('b', '', 'Send this link to one friend'), E('div', 'mp-long', link), E('div', 'mp-row', it(E('div', 'mp-go', E('b', '', V.copied === 'link' ? 'Copied' : 'Copy the link')), 'copy', () => copy(link, 'link'), { first: 1 }), p('mp-small', 'It works once, for one player.'))),
          E('li', '', E('b', '', 'Paste the code they send back'), E('div', 'mp-row', field('ans', 'Your friend\u2019s answer', '', { max: 5000, hint: 'Paste it here', input: v => { if (v.length > 40) take(v); }, done: v => take(v) }), btn('paste', 'Paste', () => paste(take))))),
        E('div', 'mp-row', btn('lob', 'Back to the lobby', () => go('')))), privacy()];
    }
    Object.assign(P, { cells, joinView, home, joining, inviteView, typed });
  }

  // the lobby: the grid, the rules, the circuit, the one main action
  function lobbyPages(P) {
    const { T, team, car, btn, go, it, copy, invite, rooms, told, p, K, map, flag, snd, cells, head, sure, leave } = P;
    // a player's state in words, and whether it is good (ok), on its way (wait) or stops the race (bad)
    const tooFar = (s, q) => { const o = s.pub && O() && O().room(s); return !!(o && o.far && o.far.includes(q.id)); };
    function state(s, q) {
      if (q.away) return ['In the race', 'wait']; if (q.trk === 'busy') return ['Checking the circuit', 'wait']; if (q.trk === 'none') return ['Circuit missing', 'bad']; if (q.trk === 'diff') return ['Circuit differs', 'bad'];
      if (tooFar(s, q)) return ['Too far, watches', 'wait']; if ((q.prep | 0) < 100) return [`Loading ${q.prep | 0} %`, 'wait']; return q.id === 0 ? ['Host', 'ok'] : q.ready ? ['Ready', 'ok'] : ['Not ready', 'no'];
    }
    const signal = ms => { const n = !ms ? 4 : ms < 60 ? 4 : ms < 110 ? 3 : ms < 200 ? 2 : 1; return E('span', 'mp-sig', { 'data-n': n, title: ['', 'A slow connection: expect cars to jump', 'A fair connection', 'A good connection', 'A very good connection'][n] }, E('i'), E('i'), E('i'), E('i'), E('em', '', `${Math.round(ms)} ms`)); };
    const canReport = (s, id) => M() && s.pub && !M().can(s, id);
    // the k-th box of a grid: which column, and the half row it begins on
    const place = k => ({ '--c': k % 2 + 1, '--r': (k >> 1) * 2 + 1 + k % 2 });
    // what a player drives with (NP.kit)
    const kit = (s, q) => { const K = q.kit != null && NP && NP.kit && NP.kit(q, s.set.mode); return K ? [s.set.mode !== 'arcade' && (K.setup ? 'Own setup' : 'Default setup'), ...K.aids].filter(Boolean).join(', ') || 'No driving aids' : ''; };
    function slot(s, q, k) {
      const t = T[q.team], d = t.drivers[q.driver], [w, c] = odd(s).some(x => x.id === q.id) ? ['Game differs', 'bad'] : state(s, q), said = NP && NP.said(s, q.id), my = q.id === s.me, open = V.open === q.id, one = V.sureKick === q.id && now() - V.sureT < 3000;
      const e = E('div', `mp-slot ${c}${my ? ' me' : ''}${open ? ' open' : ''}`, { key: 'p' + q.id, vars: Object.assign(team(q.team), place(k), { '--p': (q.trk === 'ok' && !q.away ? (q.prep | 0) : q.away ? 100 : 0) / 100, '--k': k }), 'data-fly': 'p' + q.id },
        E('i', 'mp-box'), E('b', 'mp-no', String(d[3])), E('div', 'mp-who' + (q.name.length > 11 ? ' long' : ''), E('b', '', q.name), E('small', '', t.name)),
        E('div', 'mp-st', c === 'ok' && q.id !== 0 && icon('check'), E('span', '', w), my && q.id !== 0 && E('em', '', 'You')), E('div', 'mp-lit', { key: 'lit' + q.team }, car(q.team), E('div', 'mp-on2', car(q.team))),
        q.id !== 0 || s.me !== 0 ? (q.id === 0 ? null : signal(q.rtt || 0)) : null, said && E('div', 'mp-said', { key: 'said' }, said),
        open && E('div', 'mp-acts', { key: 'acts' }, kit(s, q) && E('small', 'mp-kit', kit(s, q)), btn('mute', NP && NP.muted(s, q.id) ? 'Unmute' : 'Mute', () => { NP.mute(s, q.id); V.open = -1; P.draw(); }), canReport(s, q.id) && btn('rep', 'Report', () => { V.open = -1; V.rep = { id: q.id, name: q.name }; go('report'); }), s.host && btn('kick', one ? 'Press again' : 'Remove', () => { if (one) { V.open = -1; s.kick(q.id); return; } V.sureKick = q.id; V.sureT = now(); P.draw(); setTimeout(P.draw, 3050); }), btn('shut', 'Close', () => { V.open = -1; P.draw(); P.focusOn('p' + q.id); })));
      return it(e, 'p' + q.id, () => { if (my) go('car'); else { V.open = open ? -1 : q.id; P.draw(); if (!open) P.focusOn('mute'); } }, open ? { right: () => P.focusOn('mute') } : undefined);
    }
    const code = s => (s.host ? (s.cloud && s.cloud.state === 'open' ? s.cloud.code : '') : cameBy(s));
    function grid(s) {
      const pub = !!s.pub;
      const L = s.list(), c = s.pub ? '' : code(s), mayAsk = !s.pub && (c || s.host), MAX = Net.CFG.MAX, R = NP && NP.room(s), kind = R ? R.mode : 'race', H = [], call = () => (c ? copy(Net.roomLink(c), 'slot') : s.host ? invite() : 0);
      const free = (k, first) => { const done = V.copied === 'slot', e = E('div', 'mp-slot free' + (first ? ' next' : ''), { key: 'f' + k, vars: place(+k || 0) }, E('i', 'mp-box'), first && E('div', 'mp-lit ghost', { key: 'ghost' }, car(1)), first && !pub ? E('div', 'mp-inv', E('div', 'mp-btn', icon(done ? 'check' : 'plus'), E('span', '', done ? 'Link copied' : 'Invite a player')), E('small', '', done ? 'Send it to your friends' : c ? 'Copies a link to this room' : 'Makes a link for one friend')) : E('div', 'mp-who', E('b', '', 'Free place'), pub && first && E('small', '', 'Anybody can take it'))); return first && mayAsk ? it(e, 'free', call, { first: 1 }) : e; };
      if (kind === 'teams') {
        // two teams side by side: each player on the side the room's state says (side, 0 or 1)
        const two = R.sides || [[], []], one = n => L.filter(q => two[n].includes(q.id)), at = one(1).some(q => q.id === s.me) ? 1 : 0;
        return E('div', 'mp-grid sides', { key: 'grid' }, [0, 1].map(n => E('div', 'mp-side-t', { key: 'side' + n, 'data-side': n }, E('h3', '', n ? 'Team B' : 'Team A', n === at ? E('small', '', 'Your team') : it(E('div', 'mp-btn', E('span', '', 'Change to this team')), 'side' + n, () => NP.side(s, n))), one(n).map((q, k) => slot(s, q, k)), Array.from({ length: Math.max(0, 4 - one(n).length) }, (_, k) => free(n + '-' + k, !k && n === (one(0).length <= one(1).length ? 0 : 1))))));
      }
      L.forEach((q, k) => H.push(slot(s, q, k))); const shown = Math.min(MAX, Math.max(4, L.length + 2 - L.length % 2)); // (few players, few and larger boxes)
      for (let k = L.length; k < shown; k++) H.push(free(k, k === L.length));
      return E('div', 'mp-grid', { key: 'grid', 'data-shown': shown, vars: { '--rows': shown + 1 } }, H);
    }
    const kinds = s => (NP ? NP.KINDS.filter(k => KIND[k] && !(s.pub && O() && !O().allowed('kind').includes(k))) : ['race']);
    // whole sets of rules, the first thing to choose: the game's own, and three places for one's own. To keep the present rules one
    // says so first and then picks a place; a place with rules in it is asked for twice
    function readySets(s) {
      const L = NP && NP.sets && !s.pub ? NP.sets(s) : []; if (!L.length) return null;
      const keeps = !!V.keep, sure = z => V.keep === z.id && now() - V.keepT < 3000, own = L.filter(z => z.own), on = L.find(z => z.on), z0 = L.find(z => z.id === V.look) || on, done = () => { V.keep = ''; me.set = s.set; keep(); P.draw(); };
      const press = z => {
        if (!keeps) { if (z.empty) { V.keep = 'any'; P.draw(); P.focusOn('set-' + z.id); return; } V.undo = null; NP.useSet(s, z.id); done(); return; }
        if (!z.empty && !sure(z)) { V.keep = z.id; V.keepT = now(); P.draw(); setTimeout(P.draw, 3050); return; }
        NP.keepSet(s, own.indexOf(z) + 1); done();
      };
      return E('section', 'mp-ready' + (keeps ? ' keeps' : ''), { key: 'ready', 'aria-label': 'Ready-made rules' }, E('div', 'mp-sets', { key: 'sets' }, L.map(z => { const e = E('div', 'mp-set' + (z.on ? ' on' : '') + (z.own ? ' own' : '') + (z.empty ? ' empty' : ''), { key: z.id, 'aria-pressed': !!z.on }, E('b', '', z.name), z.own && E('small', '', keeps ? (z.empty ? 'Keep here' : sure(z) ? 'Press again' : 'Replace') : z.empty ? 'Empty' : 'Yours'));
        return keeps && !z.own ? e : it(e, 'set-' + z.id, () => press(z), { focus: () => { if (V.look !== z.id) { V.look = z.id; P.draw(); } } }); })),
        E('div', 'mp-dfl', { key: 'say' }, p('mp-small', { role: 'status' }, keeps ? 'Pick a place for the present rules.' : z0 ? (z0.empty ? 'Nothing is kept here yet. Press to keep the present rules.' : z0.say.replace(/\.?$/, '.')) : 'Pick a set of rules, then change what you like.'), btn('keepset', keeps ? 'Cancel' : 'Keep these rules', () => { V.keep = keeps ? '' : 'any'; P.draw(); if (!keeps) P.focusOn('set-' + (own.find(z => z.empty) || own[0]).id); })));
    }
    function rules(s) {
      const N = kinds(s), kind = s.set.kind || 'race', one = k => !!s.pub && !!O() && O().fixed(k), R = rulesOf(s).filter(r => r.group && !(r.key === 'champ' && one(r.key))), row = r => { // (one: the same in every open race. It is shown, and nothing can be pressed there)
        const pub = one(r.key), A = pub ? [r.value] : r.vals, at = A.indexOf(r.value), fixed = A.length < 2, move = d => { if (fixed) return; const v = A[(at + d + A.length) % A.length]; V.undo = null; s.setup({ [r.key]: v }); me.set = s.set; keep(); };
        const e = E('div', 'mp-opt' + (fixed ? ' fixed' : ''), { key: r.key }, E('span', 'mp-on', E('span', 'mp-nm', r.other && mark(), r.name), E('small', '', fixed && r.key === 'champ' && kind !== 'coop' ? 'It has begun. End it on the Standings page' : pub ? r.say + '.' : r.say, pub && E('em', '', 'The same in every open race.'))), E('span', 'mp-ov', icon('left', 'ar-l'), E('b', '', r.word), icon('right', 'ar-r')), E('span', 'mp-pips', A.map((v, i) => E('i', i === at ? 'on' : ''))));
        return s.host && !pub ? it(e, 's-' + r.key, ev => move(ev && ev.target.closest && ev.target.closest('.ar-l') ? -1 : 1), { left: () => move(-1), right: () => move(1) }) : e;
      };
      const sureOpen = now() - (V.sureOpen || -9e9) < 3000, open = s.host && !s.pub && O() && rooms() && it(E('div', 'mp-opt mp-kind', { key: 'who' }, E('span', 'mp-on', 'Who can join', E('small', '', sureOpen ? 'Strangers can come in then, and it cannot be undone.' : 'Friends with the code or the link. Press to let everybody in.')), E('span', 'mp-ov', E('b', '', sureOpen ? 'Press again' : 'Friends'), icon('right'))), 'who', () => { if (!sureOpen) { V.sureOpen = now(); P.draw(); setTimeout(P.draw, 3050); return; } V.sureOpen = 0; told(O().make(s)); });
      const ch = NP && !s.host ? NP.changed(s) : {}, seen = r => E('div', 'mp-opt see', { key: r.key }, E('span', 'mp-on', r.name), E('span', 'mp-ov', r.key in ch && E('s', '', word(r.key, ch[r.key])), E('b', r.key in ch ? 'new' : '', r.word)));
      const G = GROUPS.map(([id, h]) => [id, h, R.filter(r => r.group === id)]).filter(g => g[2].length), mark = () => E('i', 'mp-mod', { role: 'img', 'aria-label': 'Not the default' }), odd = R.filter(r => r.other), many = odd.length === 1 ? 'One rule is not the default.' : `${odd.length} rules are not the default.`;
      if (!s.host) {
        // a guest reads what is different here, and everything when they ask for it
        const L = G.map(([id, h, A]) => [id, h, A.filter(r => V.allRules || r.other || r.key in ch)]).filter(g => g[2].length);
        return E('div', 'mp-rules', { key: 'rules' }, E('div', 'mp-dfl', { key: 'dfl' }, p('mp-small', (V.allRules ? 'All rules.' : odd.length ? many : 'All rules are the default ones.') + ' The host sets them.'), btn('allr', V.allRules ? 'Only what differs' : 'Show all rules', () => { V.allRules = !V.allRules; P.draw(); })),
          L.map(([id, h, A]) => E('section', '', { key: id }, E('h3', '', h), A.map(seen))));
      }
      const at = G.find(g => g[0] === V.grp) || G[0], back = odd.filter(r => r.vals.length > 1 && !one(r.key)), put = o => { s.setup(o); me.set = s.set; keep(); }, undo = V.undo && !back.length;
      return E('div', 'mp-rules host', { key: 'rules' }, readySets(s), E('div', 'mp-kinds', { key: 'kinds' }, N.length > 1 && it(E('div', 'mp-opt mp-kind', { key: 'kind' }, E('span', 'mp-on', 'Kind of race', E('small', '', KIND[kind][1])), E('span', 'mp-ov', E('b', '', KIND[kind][0]), icon('right'))), 'kind', () => go('modes')), open),
        E('div', 'mp-grps', { key: 'grps', role: 'tablist' }, G.map(([id, h, A]) => { const c = A.filter(r => r.other).length; return it(E('div', 'mp-gr' + (id === at[0] ? ' on' : ''), { key: id, role: 'tab', 'aria-selected': id === at[0] }, E('span', '', h), c > 0 && E('em', '', { 'aria-label': c + ' not the default' }, String(c))), 'g-' + id, () => { V.grp = id; P.draw(); }); }),
          E('div', 'mp-dfl', { key: 'dfl' }, p('mp-small', undo || !back.length ? 'All rules are the default ones.' : many), undo ? btn('undo', 'Undo', () => { const o = V.undo; V.undo = null; put(o); }) : back.length > 0 && btn('usual', 'Back to the defaults', () => { const { kind: _, ...o } = s.set; V.undo = o; put(Object.fromEntries(back.map(r => [r.key, r.usual]))); }))),
        E('section', 'mp-rows' + (at[2].length > 8 ? ' long' : ''), { key: at[0], 'aria-label': at[1] }, at[2].map(row)));
    }
    // the right side: the circuit, the rules in short, what to do now
    function circuit(s) {
      const R = NP && NP.room(s), A = s.track && about(s.host ? s.track.id : s.local || s.track.id), ch = NP && !s.host ? NP.changed(s) : {}, set = s.set;
      if (R && R.load && !s.host) return E('section', 'mp-what mp-load', { key: 'load', role: 'status' }, E('h2', 'mp-wait', 'The host is loading the game again'), p('mp-lead', 'Stay here. This can take up to three minutes. Everybody keeps their points.'));
      if (R && R.vote && PU) return PU.vote(K, s, R);
      // (some rules always, by their short names; of the others those that are not as usual, or that the host has just changed)
      const all = rulesOf(s), SHORT = { mode: 'Handling', difficulty: 'AI drivers', field: 'Cars', front: 'Players start', damage: 'Damage', safetyCar: 'Safety car' }, ELSE = ['kind', 'laps', 'mins', 'weather', 'tod', 'champ'];
      const facts = [...all.filter(r => !SHORT[r.key] && (r.key in ch && r.key !== 'kind' || r.other && !ELSE.includes(r.key))), ...Object.keys(SHORT).map(k => all.find(r => r.key === k)).filter(Boolean)];
      const box = E('div', 'mp-trk', { key: 'trk' }, map(A && A.id, 'hero'), E('div', 'mp-trk-t', E('h2', '', s.track ? s.track.name : 'No circuit yet'),
        E('p', 'mp-trk-p', flag(A), E('span', '', [A && A.country, A && A.km ? A.km.toFixed(3) + ' km' : '', A && A.corners ? A.corners + ' corners' : ''].filter(Boolean).join(', '))),
        E('dl', 'mp-big', set.kind === 'attack' ? E('div', '', E('dd', '', String(set.mins)), E('dt', '', 'Minutes')) : (n => E('div', '', E('dd', '', String(n)), E('dt', '', n === 1 ? 'Lap' : 'Laps')))(R && R.laps || set.laps), E('div', '', E('dd', '', word('weather', set.weather)), E('dt', '', set.tod === 'track' ? 'Weather' : 'Weather, ' + word('tod', set.tod))))),
        s.host && E('span', 'mp-more', 'Change circuit', icon('right')));
      return E('section', 'mp-what', { key: 'what' }, s.host ? it(box, 'trk', () => go('circuits')) : box,
        E('dl', 'mp-facts', { key: 'facts' }, facts.map(r => E('div', r.key in ch ? 'new' : '', { key: r.key }, E('dt', '', SHORT[r.key] || r.name), E('dd', '', r.word), r.key in ch && E('dd', 'was', 'was ' + word(r.key, ch[r.key]))))));
    }
    function action(s) {
      const R = NP && NP.room(s), w = why(s), my = s.my.ready, st = s.trk, T1 = s.track;
      let label, small, off, fn, yes = false, far = ''; const on = during(s, R);
      if (on) { off = true; label = on.label; small = on.text; fn = () => snd('back'); } else if (s.host) { off = !!s.wait(); label = odd(s).length && !off ? 'Start all the same' : 'Start the race'; small = w || 'Everybody is ready.'; fn = () => { if (!s.wait()) s.start(); else snd('back'); }; } else if (R && R.load) { off = true; label = 'Waiting for the host'; small = ''; fn = () => snd('back'); } else if (st === 'none' || st === 'diff') {
        off = true; label = 'Not possible here'; fn = () => snd('back'); const imp = T1 && T1.kind === 'import';
        small = st === 'none' ? (imp ? 'You do not have this imported track. Import the same mod file (Race, Circuits, Import), then come back.' : 'This circuit cannot be built here. Ask the host for another one.') : imp ? 'Your copy of this track is different. Both of you delete it and import the same mod file again.' : 'This circuit comes out differently in your browser. Use the same browser as the host, or ask for another circuit.';
      } else { off = st !== 'ok'; yes = my; label = my ? 'You are ready' : 'Ready'; small = off ? w : my ? (w || 'Everybody is ready. The host starts the race.') : w; fn = () => { if (s.trk === 'ok') s.mine({ ready: !s.my.ready }); else snd('back'); }; }
      // (an open race starts by itself: when, and who only watches it)
      const o = s.pub && O() && O().room(s); if (o && !on && !(R && R.on)) {
        if (s.host && !off) label = 'Start now'; if (o.late.includes(s.me) && !s.host) small = 'The circuit is not ready here yet. If the race starts before it is, you watch this one.'; else if (o.start != null && o.late.includes(s.me)) small = 'The circuit is not ready here yet.'; else if (o.start != null) small = o.why === 'time' && o.start > 15000 ? 'It starts by itself when the time is up. Sooner if somebody is ready.' : 'It starts by itself in a moment.'; else if (off && o.people < 2) small = 'It starts by itself once two players are ready.';
        // (too far away to race, by the ping: that comes before all else; only far: a line of its own)
        const out = (o.far || []).includes(s.me); if (o.note && (s.host || out)) small = o.note; else far = o.note || ''; if (out) { off = true; yes = false; label = 'You watch this race'; fn = () => snd('back'); }
      }
      P.act = { label, off, fn, yes };
      return E('div', 'mp-do', { key: 'do' }, far && p('mp-small mp-far', { key: 'far' }, far), small && p('mp-why' + (off ? '' : ' ok'), { role: 'status', key: 'why' }, small), it(E('div', 'mp-go' + (off ? ' off' : '') + (yes ? ' yes' : ''), { key: 'go' }, yes && icon('check'), E('b', '', label), yes && E('small', '', 'Press again to undo')), 'go', fn, { first: !off }));
    }
    
    // seconds that run down by themselves (the timer below writes them)
    const secs = (ms, cls) => E('b', cls + (ms <= 5000 ? ' last' : ''), { 'data-till': Math.round(now() + ms) }, String(Math.ceil(ms / 1000)));
    // the room's code, to be told, copied or sent
    function room(s) {
      const R = s.cloud, c = code(s), alone = s.players.size < 2, o = s.pub && O() && O().room(s);
      if (o) { const soon = o.closes != null && o.closes < 15 * 6e4; return E('div', 'mp-room pub', { key: 'room' }, o.start != null ? [E('span', 'mp-room-l', 'Starts in'), secs(o.start, 'mp-left')] : E('span', 'mp-room-l', soon ? `This race closes in ${Math.max(1, Math.round(o.closes / 6e4))} min` : `Open to everybody. ${o.ready} of ${o.people} ready`)); }
      if (c) return E('div', 'mp-room' + (alone && s.host ? ' alone' : ''), { key: 'room' }, E('span', 'mp-room-l', alone && s.host ? 'Tell your friends this code' : 'Room code'), cells(c, 'show'), E('div', 'mp-row', btn('copyc', V.copied === 'room' ? 'Copied' : 'Copy code', () => copy(c, 'room')), btn('copyl', V.copied === 'rlink' ? 'Copied' : 'Copy link', () => copy(Net.roomLink(c), 'rlink')), s.host && alone && btn('inv', 'No code? Use a link', invite)));
      if (!s.host) return null; if (!R) return E('div', 'mp-room none', { key: 'room' }, E('div', 'mp-row', btn('inv', 'Invite a player', invite)));
      return E('div', 'mp-room none', { key: 'room' }, p('mp-small' + (R.state === 'opening' ? ' mp-wait' : ''), R.state === 'opening' ? 'Getting a room code.' : R.state === 'down' ? 'The room code is out of order for the moment. It comes back by itself.' : 'The room server does not answer, so there is no code.'), R.state !== 'opening' && E('div', 'mp-row', btn('inv', 'Invite by link', invite)));
    }
    function lobby(s) {
      const R = NP ? NP.room(s) : {}, log = NP ? NP.saidLog(s) : [], C = R.champ, last = R.after, L = [['grid', 'Grid'], ['rules', 'Rules']];
      if (s.players.size > 1) L.push(['talk', 'Messages']); if (C) L.push(['table', C.over ? 'Final standings' : 'Standings']); if (last) L.push(['result', 'Last race']);
      if (!L.some(t => t[0] === V.tab)) V.tab = 'grid'; P.tabs = L.map(t => t[0]);
      const fresh = log.length > 0 && log[log.length - 1].t > (V.read || 0) && log[log.length - 1].id !== s.me; if (V.tab === 'talk') V.read = now();
      const main = V.tab === 'rules' ? rules(s) : V.tab === 'talk' ? PU.talk(K, s) : V.tab === 'table' ? PU.table(K, s, R) : V.tab === 'result' ? PU.result(K, s, R) : grid(s);
      const T0 = { host: ((s.list()[0] || {}).name || 'The host') + (s.pub ? '\u2019s open race' : '\u2019s lobby') };
      return [head(T0.host, room(s)),
        E('nav', 'mp-tabs', { key: 'tabs', role: 'tablist' }, E('span', 'key', F1.Game.usingPad ? 'LB' : 'Q'), L.map(([k, n]) => it(E('div', 'mp-tab' + (V.tab === k ? ' on' : ''), { role: 'tab', 'aria-selected': V.tab === k }, E('span', '', n), k === 'grid' && E('small', '', `${s.players.size} of ${Net.CFG.MAX}`), k === 'talk' && fresh && V.tab !== 'talk' && E('em', 'mp-dot', 'New')), 'tab-' + k, () => { V.tab = k; V.open = -1; P.draw(); })), E('span', 'key', F1.Game.usingPad ? 'RB' : 'E'),
          it(E('div', 'mp-tab mp-leave' + (sure() ? ' sure' : ''), E('span', '', sure() ? 'Press again' : s.host ? (s.pub ? 'Close the race' : 'Close the lobby') : 'Leave')), 'leave', leave)),
        E('main', 'mp-main', { key: 'main', 'data-tab': V.tab }, (V.err || s.said || R.told || s.pub && M() && M().notice(s)) && news(s, R), main), E('aside', 'mp-side', { key: 'side' }, circuit(s), action(s))];
    }
    // what has just happened, in one line over the grid
    function news(s, R) {
      const t = R.told, n = s.pub && M() && M().notice(s), w = V.err || n && n.text || (s.said === 'failed' ? 'A player could not be connected. Try once more, or invite them by link.' : s.said ? s.said.replace(/\.?$/, '.') : t ? { vote: `The vote went to ${t[1]}.`, host: `The host has chosen ${t[1]}.`, again: `A rematch on ${t[1]}.` }[t[0]] : '');
      return p('mp-news' + (V.err ? ' mp-err' : ''), { key: 'news', role: 'status' }, w);
    }
    Object.assign(P, { secs, signal, kinds, lobby });
  }

  // The tyre a simulation race is started on. This is the only place to pick it: the grid cannot wait for one player
  // (js/tyrepanel.js).
  function tyreRow({ it, draw }, session) {
    if (session && session.set.mode === 'arcade') return null;
    const { raceDefaults } = F1.Game, IDS = ['auto', ...F1.TyrePanel.TYRES], at = Math.max(0, IDS.indexOf(raceDefaults.roomTyre));
    const turn = by => {
      raceDefaults.roomTyre = IDS[(at + by + IDS.length) % IDS.length];
      F1.Game.saveRace();
      draw();
    };
    const say = 'Auto: your engineer picks, with rain tyres on a wet grid';
    const row = E('div', 'mp-opt', { key: 'tyre' },
      E('span', 'mp-on', 'Starting tyre', E('small', '', say)),
      E('span', 'mp-ov', icon('left', 'ar-l'), E('b', '', at ? F1.Car.COMPOUNDS[IDS[at]].name : 'AUTO'), icon('right', 'ar-r')));
    const press = ev => turn(ev && ev.target.closest && ev.target.closest('.ar-l') ? -1 : 1);
    return it(row, 'tyre', press, { left: () => turn(-1), right: () => turn(1) });
  }

  // circuits, car, kinds of race, open races, decisions and reports
  function otherPages(P) {
    const { it, map, go, head, flag, p, S, myCar, T, team, snd, mine, car, myName, btn, secs, signal, told, host, hostOpen, error, root, over, say,
      kinds } = P;
    function circuitsView(s) {
      const L = circuits().filter(c => !s.pub || !O() || O().may(c.id)), on = s.track && s.track.id, look = L.find(c => c.id === V.look) || L.find(c => c.id === on) || L[0], A = about(look.id); const H = [];
      for (const c of L) H.push(it(E('div', 'mp-tile' + (c.id === on ? ' on' : ''), map(c.id, 'small'), E('b', '', c.name), E('small', '', c.kind)), 'c-' + c.id, () => { me.track = c.id; keep(); s.pick(c.id); go(''); }, { first: c.id === on, focus: () => { if (V.look !== c.id) { V.look = c.id; P.draw(); } } }));
      return [head('Choose the circuit'), E('main', 'mp-main mp-tiles', { key: 'tiles' }, H), E('aside', 'mp-side mp-look', { key: 'look' }, map(look.id, 'hero big'), E('div', 'mp-trk-t', E('h2', '', look.name), E('p', 'mp-trk-p', flag(A), E('span', '', [A && A.country, look.kind].filter(Boolean).join(', '))), A && A.blurb && p('mp-lead', A.blurb), A && A.km > 0 && E('dl', 'mp-big', E('div', '', E('dd', '', A.km.toFixed(3) + ' km'), E('dt', '', 'Length')), E('div', '', E('dd', '', String(A.corners)), E('dt', '', 'Corners')))))];
    }
    function carView() {
      const s = S(), c = myCar(), used = new Map(s ? s.list().filter(q => q.id !== s.me).map(q => [q.team * 2 + q.driver, q.name]) : []), look = V.look !== '' && +V.look >= 0 ? +V.look : c.team * 2 + c.driver, t = T[look >> 1];
      return [head('Your car and tyres'), E('main', 'mp-main mp-cars', { key: 'cars' }, T.map((x, k) => E('div', 'mp-team', { key: x.id, vars: team(k) }, E('i'), E('b', '', x.name), x.drivers.map((d, j) => { const n = k * 2 + j, by = used.get(n), my = c.team === k && c.driver === j; return it(E('div', 'mp-num' + (my ? ' on' : '') + (by ? ' off' : ''), E('b', '', String(d[3])), E('small', '', by || (my ? 'Yours' : ''))), 'n' + n, () => { if (by) { snd('back'); return; } mine({ team: k, driver: j }); if (s) go(''); else { V.look = n; P.draw(); } }, { first: my, focus: () => { if (V.look !== n) { V.look = n; P.draw(); } } }); })))),
        E('aside', 'mp-side mp-me mp-me-big', { key: 'me', vars: team(look >> 1) }, car(look >> 1, 'front34'), E('div', 'mp-trk-t', E('h2', '', t.name), p('mp-trk-p', used.has(look) ? `Number ${t.drivers[look & 1][3]} is taken by ${used.get(look)}.` : `Number ${t.drivers[look & 1][3]}, ${t.engine}. Rating ${t.rating}.`)), myName(), tyreRow(P, s), E('div', 'mp-row', btn('back', s ? 'Back to the lobby' : 'Done', () => go(''))))];
    }
    // ----- open races: a board of what is on, and what to do -----
    const LAPS = { short: 'Up to 3 laps', medium: '4 to 8 laps', long: '9 laps or more' };
    const seats = r => E('span', 'mp-seats', { role: 'img', 'aria-label': `${r.people} of ${r.max} places taken` }, Array.from({ length: r.max }, (_, k) => E('i', k < r.people ? 'on' : '')));
    const ago = r => (r.racing ? 'Racing now' : r.left != null ? ['Starts in ', secs(r.left * 1000, 'mp-in-s'), '\u00a0s'] : r.people < 2 ? 'Needs one more' : 'In the lobby');
    const what = r => (KIND[r.kind] ? KIND[r.kind][0] : 'Race') + (r.kind === 'attack' ? `, ${r.mins} min` : r.kind === 'knockout' ? (r.field ? `, ${r.field} cars` : ', players only') : `, ${r.laps} ${r.laps === 1 ? 'lap' : 'laps'}`);
    const cannot = r => (r.why === 'full' ? 'Full' : r.why === 'racing' ? 'Racing now' : r.why === 'far' ? 'Too far away' : r.why ? 'You were removed' : '');
    function openView() {
      const o = O(), st = o.state(), all = st.list, f = st.filters, F = [['mode', 'Handling', ['arcade', 'sim'], v => word('mode', v)], ['kind', 'Kind', o.allowed('kind'), v => KIND[v] && KIND[v][0]], ['laps', 'Length', ['short', 'medium', 'long'], v => LAPS[v]], ['track', 'Circuit', [...new Set(all.map(r => r.track.id).concat(f.track || []))], v => (o.tracks().find(t => t.id === v) || {}).name], ['free', 'Places', [true], () => 'With a free place']], any = F.some(([k]) => f[k]);
      const pick = all.find(r => 'r-' + r.code === V.look) || all.find(r => r.can) || all[0], news = M() && M().news(), row = r => it(E('div', 'mp-race' + (r.can ? '' : ' off'), { key: 'r-' + r.code, 'data-fly': 'r-' + r.code, 'aria-disabled': !r.can }, map(r.track.id, 'small'),
        E('div', 'mp-rn', E('b', '', r.track.name), E('small', '', r.by + '\u2019s race')), E('div', 'mp-rw', E('b', '', what(r)), E('small', '', word('mode', r.mode) + (r.quali > 0 ? ', with qualifying' : ''))), E('div', 'mp-rp', seats(r), E('small', '', `${r.people} of ${r.max} drivers`)), E('div', 'mp-rt', E('b', '', r.can ? ago(r) : cannot(r)), (r.can ? r.racing : r.why === 'racing') && E('small', '', r.can ? 'You watch until it ends' : 'Closed until it ends')), r.ms == null ? E('span', 'mp-sig none', E('em', '', 'about 60 ms')) : signal(r.ms)),
        'r-' + r.code, () => { if (!r.can) { snd('back'); return; } told(o.join(r.code)); }, { first: r === pick, focus: () => { if (V.look !== 'r-' + r.code) { V.look = 'r-' + r.code; P.draw(); } } });
      const none = (t, small, ...more) => E('div', 'mp-none', { key: 'none' }, E('h2', '', t), p('mp-lead', small), more.length > 0 && E('div', 'mp-row', more)), off = st.at === 'off', busy = st.busy, ready = st.at === 'open';
      if (ready || off || busy) { LIST.since = 0; LIST.bad = false; } else { LIST.since = LIST.since || now(); if (st.at === 'down' || listLate()) LIST.bad = true; }
      const bad = LIST.bad, again = () => { LIST.since = 0; LIST.bad = false; o.leave(); o.look(); P.draw(); }; // (anew: an attempt under way may be one that gets no answer)
      P.act = busy || off ? null : bad ? { label: 'Try again', fn: again } : { label: 'Quick join', off: st.quickOn === false, fn: () => told(o.quick()) };
      return [head('Open races'),
        E('main', 'mp-main mp-open', { key: 'open' }, news && (news.maint || news.news) && p('mp-news', { key: 'news' }, news.maint || news.news), st.error && p('mp-err', { key: 'err', role: 'alert' }, st.error),
          standing(), busy ? E('div', 'mp-none', { key: 'busy' }, E('h2', 'mp-wait', busy.text), p('mp-lead', busy.what === 'host' ? 'Your race is on the list in a moment.' : 'This takes a few seconds.'), E('div', 'mp-row', it(E('div', 'mp-btn', E('span', '', 'Cancel')), 'cancel', () => o.cancel(), { first: 1 })))
            : off ? none('Not available right now', st.text, btn('retry', 'Try again', () => o.look()), btn('priv', 'Host a private race', host), btn('back', 'Back', () => go('')))
              : [(st.total > 0 || any) && E('div', 'mp-filters', { key: 'filters' }, F.map(([k, n, A, w]) => A.length > 0 && it(E('div', 'mp-fl' + (f[k] ? ' on' : ''), E('small', '', n), E('b', '', f[k] ? w(f[k]) || 'Any' : 'Any')), 'f-' + k, () => { const i = A.indexOf(f[k]); o.filter({ [k]: i + 1 < A.length ? A[i + 1] : null }); }))),
                bad ? none('The list could not be fetched', 'Check your internet connection. The game keeps trying by itself.', it(E('div', 'mp-btn', E('span', '', 'Try again')), 'retry', again, { first: 1 }), btn('priv', 'Host a private race', host))
                  : !ready ? p('mp-lead mp-wait', { key: 'wait' }, 'Fetching the list.') : all.length ? E('div', 'mp-races', { key: 'races' }, all.map(row)) : st.total ? none('None of them fits', `There ${st.total === 1 ? 'is one open race' : `are ${st.total} open races`} with other settings.`, btn('all', 'Show all', () => o.filter({ mode: null, kind: null, laps: null, track: null, free: null }))) : none('Nobody has a race open', 'Open one yourself. It is on this list at once, and it starts by itself as soon as two players are ready.')]),
        !off && E('aside', 'mp-side', { key: 'side' }, pick && !busy ? E('section', 'mp-what', { key: 'what' }, E('div', 'mp-trk', map(pick.track.id, 'hero'), E('div', 'mp-trk-t', E('h2', '', pick.track.name), (a => a && E('p', 'mp-trk-p', flag(a), E('span', '', [a.country, a.km ? a.km.toFixed(3) + ' km' : ''].filter(Boolean).join(', '))))(about(pick.track.id)))), E('dl', 'mp-facts', { key: 'facts' }, [['Host', pick.by], ['Handling', word('mode', pick.mode)], ['Cars', word('field', pick.field)]].map(([a, b]) => E('div', '', E('dt', '', a), E('dd', '', b)))), pick.note && p('mp-small mp-far', { key: 'far' }, pick.note)) : E('section', 'mp-what', { key: 'what' }),
          E('div', 'mp-do', { key: 'do' }, p('mp-small', 'Strangers can be in these races. Everything runs over a relay, so nobody sees your internet address.'), !busy && [st.quickOn !== false && !bad && it(E('div', 'mp-go', { key: 'go' }, E('b', '', 'Quick join'), E('small', '', 'Finds a race for you')), 'go', () => told(o.quick()), { first: !all.length }), E('div', 'mp-row', { key: 'own' }, btn('own', 'Open your own race', hostOpen), btn('back', 'Back', () => go('')))]))];
    }
    // what stands against this player and does not keep them out: a line each, opened for the whole of it
    const kept = () => (M() ? M().mine() : []), shut = d => (d.kind === 'ban' || d.kind === 'hold') && (!d.until || d.until > Date.now());
    const standing = () => { const L = kept().filter(d => !shut(d) && d.kind !== 'warn' && d.kind !== 'lifted'); return L.length > 0 && E('div', 'mp-stand', { key: 'stand' }, L.slice(0, 2).map(d => it(E('div', 'mp-opt mp-kind', E('span', 'mp-on', d.title, E('small', '', d.text)), E('span', 'mp-ov', E('b', '', 'Details'), icon('right'))), 'd-' + d.act, () => { V.look = 'act' + d.act; P.draw(); }))); };
    const when = t => new Date(t).toLocaleString('en-GB', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' });
    // one decision: what it says, until when, what the admin wrote, and the way to appeal
    function notice(d) {
      const m = M(), out = shut(d), max = m.APPEAL || 300, done = V.repDone;
      const send = async () => { const t = V.words.trim(); if (!t) { V.err = 'Write a few words first.'; P.draw(); return; } const q = await m.appeal(d.act, t); V.err = q.ok ? '' : q.text; V.repDone = q.ok ? { text: q.text } : null; if (q.ok) V.words = ''; P.draw(); };
      return [head(d.title), E('section', 'mp-in mp-notice', { key: 'act' + d.act }, p('mp-lead', d.text), d.say && E('div', 'mp-quote', E('small', '', 'From the admin'), E('p', '', d.say)),
        E('dl', 'mp-facts', d.until > 0 && E('div', '', E('dt', '', 'Until'), E('dd', '', when(d.until))), E('div', '', E('dt', '', 'Case'), E('dd', '', d.no)), out && E('div', '', E('dt', '', 'Private rooms'), E('dd', '', 'Work as always'))), error(),
        done ? p('mp-lead', { key: 'sent', role: 'status' }, done.text) : d.appeal === 'open' ? p('mp-lead', 'Your appeal is waiting for an answer.') : d.appeal === 'answered' ? E('div', 'mp-quote', E('small', '', 'Answer to your appeal'), E('p', '', d.answer)) : d.appeal === 'may' && E('div', 'mp-ap', { key: 'ap' },
          it(E('label', 'mp-f', E('span', '', `If you think this is wrong, say why. One appeal, ${max} characters at most.`), E('textarea', '', { maxlength: max, rows: 3, 'aria-label': 'Your appeal', 'data-value': V.words })), 'words', () => { const x = root.querySelector('textarea'); if (x) x.focus(); }, { input: v => { V.words = v; } }), btn('send', 'Send the appeal', send)),
        E('div', 'mp-row', { key: 'acts' }, d.kind === 'warn' || d.kind === 'lifted' ? it(E('div', 'mp-go', E('b', '', 'Understood')), 'go', () => { m.seen(d.act); V.repDone = null; P.draw(); }, { first: 1 }) : out ? [it(E('div', 'mp-go', E('b', '', 'Host a private race')), 'go', host, { first: 1 }), btn('back', 'Back', () => go(''))] : btn('back', 'Back', () => { V.look = ''; V.err = ''; V.repDone = null; P.draw(); }, '')))];
    }
    // a report: who, then what, then what else can be done. Nobody is told who sent it
    const leaveReport = () => { V.rep = V.repDone = null; if (over) { V.at = ''; F1.Game.showPause(); } else go(''); };
    function reportView(s) {
      const m = M(), q = V.rep, NO = { done: 'You have already reported this driver in this race', many: 'You have sent all your reports for today', unknown: 'Cannot be reported now' }, end = btn('back', over ? 'Back to the race menu' : 'Back', leaveReport);
      if (V.repDone) return [head(V.repDone.ok ? 'Thank you' : 'Not sent'), E('section', 'mp-in', { key: 'sent' }, p('mp-lead', { role: 'status' }, V.repDone.text), E('div', 'mp-ws', V.repDone.ok && q && s.players.has(q.id) && [!NP.muted(s, q.id) && say('mute', `Mute ${q.name}`, 'Their messages no longer reach you', () => { NP.mute(s, q.id, true); P.draw(); }), O() && !over && say('block', 'Leave and do not meet again', `You are never put into a race with ${q.name}`, () => { const id = q.id; V.rep = V.repDone = null; V.at = ''; O().block(id); P.draw(); })], say('done', over ? 'Back to the race menu' : 'Done', '', leaveReport, { first: 1 })))];
      if (!q) { const L = m.people(s); return [head('Report a driver'), E('section', 'mp-in', { key: 'whom' }, p('mp-lead', L.length ? 'Who was it?' : 'There is nobody to report in this race.'), E('div', 'mp-ws small', L.map(x => (x.can ? E('div', 'mp-w none', { key: 'x' + x.id }, E('b', '', x.name), E('small', '', NO[x.can] || NO.unknown)) : say('w-' + x.id, x.name, '', () => { V.rep = { id: x.id, name: x.name }; P.draw(); })))), E('div', 'mp-row', end))]; }
      return [head(`Report ${q.name}`), E('section', 'mp-in', { key: 'why' }, p('mp-lead', 'What did they do? The game adds its own record of the race and of what was said.'), E('div', 'mp-ws small', m.reasons().map(x => say('n-' + x.n, x.t, '', async () => { if (V.sending) return; V.sending = true; try { V.repDone = await m.report(s, q.id, x.n); } finally { V.sending = false; } P.draw(); }))), E('div', 'mp-row', end))];
    }
    // what a kind of race is, on its own grid: eight places with cars, and what becomes of them; two or three of its rules
    const GRID = {
      race: { cars: [1, 3, 0, 2, 5, 7, 4, 8], rules: [['Winner', 'First over the line'], ['Points', '25 down to 1, for the first ten'], ['Length', 'The laps you set']] },
      teams: { cars: [1, 3, 0, 2, 5, 7, 4, 8], heads: ['Team A', 'Team B'], rules: [['Winner', 'The team with more points'], ['Sides', 'Everybody chooses their own'], ['Empty seats', 'AI drivers']] },
      attack: { cars: [1, 3, 0, 2, 5, 7], rules: [['Winner', 'The best lap when time is up'], ['On track', 'Only players, as ghosts. No contact, no wear'], ['Length', 'The minutes you set']] },
      knockout: { cars: [1, 3, 0, 2, 5, 7, 4, 8], rules: [['Winner', 'The last car left'], ['Every lap', 'The last car over the line is out'], ['Length', 'One lap fewer than cars']] },
      coop: { cars: [1, 1, 0, 2, 5, 7, 4, 8], rules: [['Players', 'Exactly two, in one team'], ['Against', 'AI drivers in every other team'], ['Decided by', 'The points of both cars together']] },
    };
    const drawing = k => { const G = GRID[k]; return E('div', 'mp-draw d-' + k, { key: 'd-' + k, 'aria-hidden': 'true' }, (G.heads || []).map(t => E('b', 'hd', t)), G.cars.map((t, i) => E('i', 'g' + (i + 1), { vars: team(t) }, car(t, 'side'), k === 'attack' ? E('b', 't', F1.U.fmtTime(82.114 + i * 0.31 + i * i * 0.04)) : k === 'knockout' && i === 7 ? E('b', 't', 'Out') : k === 'coop' && i < 2 ? E('b', 't', i ? 'Your friend' : 'You') : null))); };
    function modesView(s) {
      const N = kinds(s), on = s.set.kind || 'race', look = N.includes(V.look) ? V.look : on;
      return [head('Kind of race'), E('main', 'mp-main mp-modes', { key: 'modes' }, E('div', 'mp-ws', N.map(k => say('m-' + k, KIND[k][0], KIND[k][1], () => { s.setup({ kind: k }); me.set = s.set; keep(); go(''); V.tab = 'grid'; P.draw(); }, { first: k === on, focus: () => { if (V.look !== k) { V.look = k; P.draw(); } } })))), E('aside', 'mp-side mp-look', { key: 'mlook' }, drawing(look), E('dl', 'mp-kr', { key: 'kr-' + look }, GRID[look].rules.map(([a, b]) => E('div', '', E('dt', '', a), E('dd', '', b)))))];
    }
    Object.assign(P, { reportView, kept, shut, notice, openView, carView, circuitsView, modesView, leaveReport });
  }

  const screen = X => { page = X; if (NP) NP.usePage(X); return (opts = {}) => {
    const over = opts && opts.back === 'pause'; // (out of the race's menu, to report somebody)
    const { UI } = X, el = X.h('div', 'wk'), root = E('div', 'mp'); el.appendChild(root); let feet = X.foot([['ESC', 'back']]), footSig = ''; el.appendChild(feet);
    let scr = null, view = null, late = 0, ready = null, was = null;
    const S = () => Net.session, live = () => UI.cur && UI.cur.el === el, T = F1.Data.TEAMS;
    const rooms = () => !!Net.CFG.cloud, snd = n => { const a = F1.Audio.ui; if (a && a[n]) a[n](); };

    const P = { acts: new Map(), armed: 0, took: '', tookT: 0, tabs: [], act: null, X, T, snd, draw, rooms, S, root, focusOn, over };
    parts(P); firstPages(P); lobbyPages(P); otherPages(P);
    const { head, p, say, reportView, kept, shut, notice, openView, carView, joinView, home, joining, inviteView, circuitsView, modesView, lobby,
      enter, take, join, leaveReport, go, forget, quit, leave, typed } = P;
    // ----- drawing -----
    function build() {
      const s = S(), no = Net.can(); P.act = null; P.tabs = [];
      if (no) return ['no', [head('Multiplayer'), E('section', 'mp-in', { key: 'no' }, p('mp-lead', no), E('div', 'mp-ws', say('main', 'Back to the menu', '', () => X.go('main'))))]];
      if (s && (over || V.at === 'report') && M()) { V.at = 'report'; return ['report' + (V.repDone ? 3 : V.rep ? 2 : 1), reportView(s)]; }
      if (V.at === 'report') V.at = ''; if (s) V.pub = !!s.pub;
      if (V.at === 'open' && O()) {
        const L = kept(), d = L.find(d => d.kind === 'warn' || d.kind === 'lifted') || L.find(shut) || L.find(d => V.look === 'act' + d.act); if (d && !s) return ['notice', notice(d)];
        if (!s || O().state().busy || s.state === 'joining') return ['open', openView()]; V.at = '';
      }
      if (s && s.host && V.at === 'invite' && V.offer && !s.invites.has(V.offer.id)) { V.at = ''; V.offer = null; } if (s && s.host && V.at === 'joining' && ![...s.invites.values()].some(q => q.state === 'joining')) V.at = '';
      if (s && !s.host && s.state === 'lobby' && (V.at === 'answer' || V.at === 'join')) V.at = '';
      if (!s && !['', 'join', 'car'].includes(V.at) || s && !s.host && !['', 'car', 'answer', 'join'].includes(V.at)) V.at = '';
      if (V.at === 'car') return ['car', carView()];
      if (!s) return V.at === 'join' && !(Net.last && ENDED[Net.last] && !V.err) ? ['join' + (V.asked || V.link ? 'ed' : ''), joinView()] : [Net.last && ENDED[Net.last] ? 'ended' : 'home', home()];
      if (!s.host && s.state === 'joining') return ['joining', joining(s)];
      if (s.host && (V.at === 'invite' || V.at === 'joining')) return ['invite', inviteView()];
      if (s.host && V.at === 'circuits') return ['circuits', circuitsView(s)];
      if (s.host && V.at === 'modes' && NP) return ['modes', modesView(s)];
      return ['lobby', lobby(s)];
    }
    function focusOn(id) { const k = UI.items.findIndex(i => i.id === id); if (k >= 0) X.setFocus(k, true); }
    // what scrolls fades at the side where there is more of it
    const edges = w => { const l = w.scrollLeft; w.classList.toggle('more-l', l > 6); w.classList.toggle('more-r', w.scrollWidth - w.clientWidth - l > 6); w.classList.toggle('more-t', w.scrollTop > 6); w.classList.toggle('more-b', w.scrollHeight - w.clientHeight - w.scrollTop > 6); };
    function draw() {
      if (!live()) return; if (draw.on) { draw.more = true; return; } draw.on = true;
      try { redraw(); } finally { draw.on = false; } if (draw.more) { draw.more = false; draw(); }
    }
    // (the talk stands at its newest line, whenever there is one more)
    function talkDown() {
      const log = root.querySelector('.mp-log'), last = log && log.lastElementChild.dataset.key;
      if (last && last !== P.lastLine) log.scrollTop = log.scrollHeight;
      P.lastLine = last;
    }
    function redraw() {
      const s = S(), cur = UI.items[UI.focus], wasId = cur && cur.id; P.acts = new Map();
      // (after a race the lobby opens on its result)
      const R = s && s.state === 'lobby' && NP && NP.room(s), done = R && R.after ? R.after : null; if (done && done !== was && V.seen !== key(done)) { V.seen = key(done); V.tab = R.champ && R.champ.over ? 'table' : 'result'; } was = done;
      const [name, kids] = build(), next = E('div', 'mp', kids), F = new Map(); next.dataset.view = name; if (s) { next.dataset.n = s.players.size; if (s.set.kind) next.dataset.kind = s.set.kind; }
      const fresh = name + V.tab !== view; view = name + V.tab; if (!fresh && root.classList.contains('still')) next.classList.add('still');
      if (!fresh && !Skin.still()) for (const e of root.querySelectorAll('[data-fly]')) F.set(e.dataset.fly, e.getBoundingClientRect());
      const typing = document.activeElement && root.contains(document.activeElement) ? document.activeElement : null;
      patch(root, next); talkDown(); const list = name === 'open'; if (list !== looking && O()) { looking = list; setTimeout(() => watch(P, list), 0); }
      for (const i of root.querySelectorAll('input, textarea')) if (i !== typing && i.value !== (i.dataset.value || '')) i.value = i.dataset.value || '';
      // (what has moved goes there, it does not jump: a vote to another circuit, a player to another place)
      if (F.size) for (const e of root.querySelectorAll('[data-fly]')) { const a = F.get(e.dataset.fly); if (!a) continue; const b = e.getBoundingClientRect(), x = a.left - b.left, y = a.top - b.top; if (Math.abs(x) + Math.abs(y) > 6) e.animate([{ transform: `translate(${x}px, ${y}px)` }, { transform: 'none' }], { duration: 320, easing: 'cubic-bezier(.16,1,.3,1)' }); }
      const small = root.isConnected && document.body.classList.contains('compact'); // (a phone's bar has some of the buttons)
      UI.items = [...root.querySelectorAll('[data-id]')].map(e => { const id = e.dataset.id, a = P.acts.get(id); return a && (!small || e.getClientRects().length) && { id, el: e, activate: ev => a.fn(ev), left: a.left, right: a.right, onFocus: a.focus }; }).filter(Boolean);
      let at = fresh ? -1 : UI.items.findIndex(i => i.id === wasId); if (at < 0 && !fresh && wasId) at = UI.items.findIndex(i => i.id === 'go' || i.id === 'tab-' + V.tab);
      if (at < 0) { const firsts = UI.items.filter(i => P.acts.get(i.id).first); at = UI.items.indexOf(firsts.find(i => i.id === 'go') || firsts[0]); } if (at < 0 && name === 'lobby') at = UI.items.findIndex(i => i.id === 'tab-' + V.tab); if (fresh && wasId && wasId.startsWith('tab-') && name === 'lobby') at = UI.items.findIndex(i => i.id === 'tab-' + V.tab); if (at < 0) at = 0;
      if (small && fresh) { const v = UI.items.findIndex(i => i.id === 'v0'); if (v >= 0) at = v; }
      if (UI.items.length) X.setFocus(at, true);
      if (small && fresh) { if (name === 'lobby') for (const e of [root, el]) e.scrollTop = 0; const t = root.querySelector('.mp-tab.on'), w = t && t.parentElement; if (w) w.scrollLeft = t.offsetLeft - w.offsetLeft - 60; }
      for (const w of root.querySelectorAll(small ? '.mp-tabs, .mp-filters, .mp-sets' : '.mp-rows, .mp-main:not([data-tab=grid], :has(> .mp-rules.host))')) { edges(w); w.onscroll = () => edges(w); }
      const f = [P.tabs.length > 1 && [F1.Game.usingPad ? 'LB / RB' : 'Q / E', 'Tabs'], ['&#8593;&#8595;&#8592;&#8594;', 'Select'], ['ENTER', 'Confirm'], ['ESC', name === 'lobby' ? (s.host ? 'Close' : 'Leave') : 'Back'], '|', ['M', 'Mute']].filter(Boolean), fs = JSON.stringify([f, !!F1.Game.usingPad]);
      if (fs !== footSig) { footSig = fs; const n = X.foot(f); feet.replaceWith(n); feet = n; }
      const b = el.querySelector('.m-bar .m-go'); if (b) { const g = P.act; b.hidden = !g; bar = g; if (g) { if (b.firstChild.data !== g.label) b.firstChild.data = g.label; b.classList.toggle('off', !!g.off); b.classList.toggle('yes', !!g.yes); } }
      if (fresh) { root.classList.remove('still'); clearTimeout(late); late = setTimeout(() => root.classList.add('still'), 700); if (name !== 'lobby' || !wasId || !wasId.startsWith('tab-')) for (const e of [root, ...root.children]) e.scrollTop = 0; if (name === 'join' && rooms() && !F1.Game.usingPad && !document.body.classList.contains('compact')) { const i = root.querySelector('[data-id=code] input'); if (i) { focusOn('code'); i.focus(); } } }
      if (s && s.state === 'lobby') { const n = s.players.size; if (ready != null && n > ready) snd('select'); ready = n; } else ready = null;
    }
    let looking = false, bar = null; const key = a => a.track + a.rows.map(r => r.name + r.gap).join();
    let soon = 0; const later = () => { if (!soon) soon = requestAnimationFrame(() => { soon = 0; draw(); }); };
    const off = Net.on(() => { if (live()) later(); else if (!el.isConnected && scr) off(); });
    // (the vote's seconds run between two messages too)
    let padWas = false; const tick = setInterval(() => { if (looking && !live()) { looking = false; watch(P, false); } if (looking && !LIST.bad && listLate()) draw(); if (live()) for (const e of root.querySelectorAll('[data-till]')) { const n = Math.max(0, Math.ceil((e.dataset.till - now()) / 1000)), t = String(n); if (e.textContent !== t) { e.textContent = t; e.classList.toggle('last', n <= 5); } } if (live() && padWas !== !!F1.Game.usingPad) { padWas = !!F1.Game.usingPad; draw(); } if (!el.isConnected) { if (scr && scr.el !== (UI.cur && UI.cur.el)) clearInterval(tick); return; } const s = live() && S(), R = s && NP && s.play && s.play.vote ? NP.room(s) : null, e = R && R.vote && root.querySelector('[data-left]'); if (e) { const t = String(Math.ceil(R.vote.ms / 1000)); if (e.textContent !== t) { e.textContent = t; e.classList.toggle('last', t <= 5); } } }, 200);

    const isBox = e => e.tagName === 'INPUT' || e.tagName === 'TEXTAREA';
    // mouse and touch: one listener for all that can be chosen
    const hit = ev => { const e = ev.target.closest && ev.target.closest('[data-id]'); return e && root.contains(e) ? UI.items.findIndex(i => i.el === e) : -1; };
    root.addEventListener('mouseover', ev => { if (!live() || document.body.classList.contains('compact')) return; const k = hit(ev); if (k >= 0 && k !== UI.focus) X.setFocus(k); });
    root.addEventListener('click', ev => { if (!live()) return; const k = hit(ev); if (k < 0) return; X.setFocus(k, true); if (isBox(ev.target)) return; if (ev.target.closest('label')) ev.preventDefault(); snd('select'); UI.items[k].activate(ev); });
    root.addEventListener('input', ev => { const e = ev.target.closest('[data-id]'), a = e && P.acts.get(e.dataset.id); if (a && a.input) a.input(ev.target.value, ev.target); });
    root.addEventListener('change', ev => { const e = ev.target.closest('[data-id]'), a = e && P.acts.get(e.dataset.id); if (a && a.done) a.done(ev.target.value, ev.target); });
    root.addEventListener('focusout', ev => { if (isBox(ev.target)) setTimeout(draw, 0); });
    root.addEventListener('focusin', ev => { if (isBox(ev.target)) { const k = hit(ev); if (k >= 0) X.setFocus(k, true); } });
    root.addEventListener('keydown', ev => {
      const i = ev.target; if (i.tagName === 'TEXTAREA') { ev.stopPropagation(); if (ev.key === 'Escape' || ev.key === 'Tab') { ev.preventDefault(); i.blur(); focusOn(ev.key === 'Tab' ? 'send' : 'words'); } return; } if (i.tagName !== 'INPUT') return; const id = i.closest('[data-id]').dataset.id;
      const onEnter = ev.key === 'Enter' && P.acts.get(id) && P.acts.get(id).enter;
      if (onEnter) {
        ev.preventDefault();
        onEnter(i.value, i);
      } else if (ev.key === 'Enter') { ev.preventDefault(); i.blur(); if (id === 'code' && V.room) enter(V.room); } else if (ev.key === 'Escape') { ev.preventDefault(); ev.stopPropagation(); i.blur(); if (id === 'code' && !V.room) back(); } else if (ev.key === 'ArrowDown' || ev.key === 'ArrowUp' || ev.key === 'Tab') { ev.preventDefault(); ev.stopPropagation(); i.blur(); UI.focus = UI.items.findIndex(x => x.id === id); page.key(ev.key === 'ArrowUp' || ev.shiftKey ? 'ArrowUp' : 'ArrowDown'); }
    });
    // a code pasted anywhere on the page is taken where one is waited for
    const onpaste = ev => { if (!el.isConnected) { removeEventListener('paste', onpaste); return; } if (!live() || isBox(ev.target)) return; const t = (ev.clipboardData && ev.clipboardData.getData('text')) || ''; if (!t) return; const s = S(); if (s && s.host && (V.at === 'invite' || Net.Codes.read(t).kind === 1)) take(t); else if (!s && rooms() && Net.roomOf(t)) enter(t); else if (!s) { V.at = 'join'; join(t); } };
    addEventListener('paste', onpaste);
    const linked = Net.fromLink(); if (linked) { V.link = linked; V.at = 'join'; V.err = ''; const c = Net.Codes.read(linked); if (c.err || !c.same || c.kind !== 0) { V.link = ''; V.err = c.err ? ERR[c.err] : c.kind !== 0 ? ERR.ownGuest : ERR.version; } }
    const asked = Net.fromRoom(); if (asked && !S()) { V.link = ''; V.at = 'join'; V.room = asked; V.asked = rooms() ? 1 : 0; V.err = rooms() ? '' : 'Room codes do not work in this version of the game. Ask the host for a link instead.'; }
    if (M()) { const un = M().on(() => { if (live()) later(); else if (!el.isConnected && scr) un(); }); }
    function back() { const s = S(); if (V.at === 'report') { if (V.rep && !V.repDone && over) { V.rep = null; draw(); } else leaveReport(); } else if (V.at === 'open' && O() && O().state().busy) O().cancel(); else if (V.at === 'open' && V.look.startsWith('act')) { V.look = ''; V.err = ''; V.repDone = null; draw(); } else if (V.open >= 0) { V.open = -1; draw(); } else if (V.at === 'car') go(''); else if (!s) { if (V.at) { V.link = V.room = ''; V.asked = 0; forget(); go(''); } else if (Net.last && ENDED[Net.last]) { forget(); go(''); } else { forget(); X.go('main'); } } else if (s.host && V.at) go(''); else if (s.state === 'joining') quit(); else leave(); }
    const tab = d => { if (P.tabs.length < 2) return false; V.tab = P.tabs[(P.tabs.indexOf(V.tab) + d + P.tabs.length) % P.tabs.length]; V.open = -1; snd('move'); draw(); focusOn('tab-' + V.tab); return true; };
    const onKey = c => {
      // (a table longer than its page: up and down on its tab move it)
      const d = c === 'ArrowDown' || c === 'KeyS' ? 1 : c === 'ArrowUp' || c === 'KeyW' ? -1 : 0, at = UI.items[UI.focus], m = d && at && at.id === 'tab-' + V.tab && root.querySelector('.mp-main');
      if (m && !m.querySelector('[data-id]') && (d > 0 ? m.scrollTop + m.clientHeight < m.scrollHeight - 3 : m.scrollTop > 0)) { m.scrollBy(0, d * m.clientHeight * .5); return true; }
      if (c === 'KeyQ' || c === 'PageUp') return tab(-1); if (c === 'KeyE' || c === 'PageDown') return tab(1);
      // (letters typed while the code's box is not open go into it all the same)
      if (V.at === 'join' && !S() && rooms() && !V.asked && !F1.Game.usingPad) { const m = /^(?:Key|Digit|Numpad)([A-Z0-9])$/.exec(c); if (m) { typed(V.room + m[1]); draw(); if (Net.roomOf(V.room)) focusOn('go'); return true; } if (c === 'Backspace' && V.room) { V.room = V.room.slice(0, -1); draw(); return true; } }
      return false;
    };
    setTimeout(draw, 0);
    scr = { el, items: [], nav: 'spatial', pickable: false, back, onKey, primary: { label: '\u00a0', fn: () => { if (bar) bar.fn(); } } };
    return scr;
  }; };

  // The race's results get the awards and the championship as soon as the host has told them (js/netplay.js results draws
  // the page anew then). The words are put in as text once the theme has built its page: other players' names are in them
  let words = [];
  function resultLines(race) {
    const s = Net.session, R = s && NP && NP.room(s), A = R && R.after; words = []; if (!A) return []; race.net.told = true; const C = R.champ, at = C ? C.rows.findIndex(r => r.id === s.me) : -1;
    if (A.pole) words.push(['Pole position', A.pole]);
    if (A.fast) words.push(['Fastest lap', A.fast.name]); if (A.gain) words.push(['Most places gained', `${A.gain.name}, ${A.gain.n}`]); if (A.clean) words.push(['Cleanest driver', A.clean.name]); if (A.sides) words.push(['Team A against Team B', A.sides.join(' to ')]);
    if (at >= 0) words.push([C.over ? 'Championship over' : `Championship after ${C.done} of ${C.of}`, `P${at + 1}, ${C.rows[at].pts} points`]);
    setTimeout(() => { for (const e of document.querySelectorAll('#scr-results [data-np]')) if (words[e.dataset.np]) e.textContent = words[e.dataset.np][1]; }, 0);
    return words.map(([k], i) => `${k} <b data-np="${i}"></b>`);
  }

  F1.NetUI = {
    resultLines,
    screen, V, E, about,
    pauseMenu: sure => { const N = F1.Game.net, host = N && N.host, s = Net.session, rep = M() && s && s.pub ? [['REPORT A DRIVER', () => { V.rep = V.repDone = null; V.at = 'report'; page.go('net', { back: 'pause' }); }]] : []; if (N && N.o.watch) return [['WATCH ON', () => F1.Game.resume()], ...rep, ['BACK TO THE LOBBY', () => N.lobby()], ['LEAVE', sure(() => N.leave())]]; return [['RESUME', () => F1.Game.resume()], ...rep, [host ? 'END THE RACE FOR ALL' : 'LEAVE THE RACE', sure(() => F1.Game.net && F1.Game.net.leave())]]; },
    resultMenu: sure => { const s = Net.session; return s && !s.over ? [...(s.host && NP && s.players.size > 1 ? [['REMATCH', () => NP.rematch(s)]] : []), ['BACK TO THE LOBBY', () => F1.Game.net && F1.Game.net.lobby()], ['LEAVE', sure(() => F1.Game.net && F1.Game.net.leave())]] : [['MAIN MENU', () => F1.Game.net && F1.Game.net.leave()]]; },
  };
  void U;
})(typeof window !== 'undefined' ? window : globalThis);
