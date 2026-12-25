// Multiplayer, open races (docs/multiplayer.md): the list of them, joining one without a code, quick join, and hosting one.
// Data and actions only; js/netui.js and js/netplayui.js draw. The server's side is tools/mp-server/src/open.js.
//
// The people in an open race are strangers to each other, and that decides everything here:
// - Every connection of it runs over a relay (Session.pub.ice, js/net.js Direct), so nobody learns anybody's address.
//   Without the relay there is no open race.
// - Names go through a filter on the server, on the host's machine and here. Nobody can send words of their own.
// - Only circuits that every copy of the game builds from their id.
// A private room knows nothing of this file: what is different in an open race hangs on that one session (hostWrap, guestWrap).
(function (G) {
  'use strict';
  const F1 = G.F1, Net = F1.Net, NP = F1.NetPlay, NS = F1.NetSim;
  if (!Net || !NP) return;
  const { is, fits } = NS, now = () => performance.now(), OPT = f => is.or(is.nil, f), int = Number.isInteger;
  const P = {
    all: 5, two: 15, idle: 60, // s until the start: everybody is ready; two are; two have been here for so long
    need: 35 * 60, soon: 5 * 60, // s a login must still last for a race to begin, or it is renewed first; and at any time
    least: 22 * 60,            // s with which a race may begin all the same when there is no new one to be had
    laps: 10, mins: 12,        // the longest race: it has to fit into P.need
    last: 20 * 60,             // s before the server closes it (three hours) in which no new race begins
    say: 1500,                 // ms between two words to the list
    tries: 4,                  // races quick join tries before it opens one
    good: 150, most: 250,      // ms of ping to the host (there and back): up to where quick join looks first; beyond which nobody races
    slow: 20, fine: 5,         // s in the lobby beyond P.most after which somebody only watches; s below it until they race again
    hold: 10,                  // s the others wait at most for somebody whose ping is over P.most when the race would start; then that one watches
    relay: 20,                 // ms the way over the relay is taken to add to the list's figure, which is from the distance alone. In the lobby the ping is measured, over the relay as it is
    hidden: 300,               // s after which a hidden page lets go of the list
  };

  /* names:begin */
  // What a name may not hold, turned by 13 letters so that nobody has to read it: IN anywhere in the name, WORD as a word of
  // its own (inside longer ones these are harmless). Kept short on purpose; compared after plain() has undone the disguises.
  const turned = s => s.split(' ').map(w => w.replace(/[a-z]/g, c => String.fromCharCode((c.charCodeAt(0) - 84) % 26 + 97)));
  const IN = turned('avttre avttn snttbg genaal ergneq jrgonpx gbjryurnq uvgyre'), WORD = turned('xxx snt sntf puvax puvaxf fcvp fcvpf anmv anmvf cnxv cnxvf phag phagf encvfg');
  // letters of other scripts and digits that are read as Latin ones
  const LIKE = { а: 'a', е: 'e', о: 'o', р: 'p', с: 'c', х: 'x', у: 'y', і: 'i', ј: 'j', ѕ: 's', к: 'k', м: 'm', т: 't', н: 'h', в: 'b', г: 'r', α: 'a', ε: 'e', ο: 'o', ι: 'i', ν: 'v', ρ: 'p', τ: 't', κ: 'k', υ: 'u', η: 'n', χ: 'x', ı: 'i', ł: 'l', ø: 'o' };
  const plain = (t, digits) => t.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^a-z]/gu, c => LIKE[c] || (digits && '01345789'.includes(c) ? 'oieastbg'['01345789'.indexOf(c)] : c)).replace(/(.)\1{2,}/gu, '$1$1');
  // what may be shown of a name: no control, invisible or drawing characters, one script where two are mixed to deceive, 16 letters
  function tidyName(t) {
    if (typeof t !== 'string') return '';
    t = t.slice(0, 200).normalize('NFKC').replace(/[\u115f\u1160\u3164\uffa0]/g, '').replace(/[^\p{L}\p{N} ._'-]/gu, '');
    if (/[a-z]/i.test(t)) t = t.replace(/[^\x00-\x7f]/gu, c => { const l = LIKE[c.toLowerCase()]; return !l ? c : c === c.toLowerCase() ? l : l.toUpperCase(); });
    return [...t.replace(/'/g, '\u2019').replace(/\s+/g, ' ').trim()].slice(0, 16).join('').trim();
  }
  function badName(t) {
    for (const digits of [false, true]) { const p = plain(t, digits), all = p.replace(/[^a-z]/g, '').replace(/(.)\1{2,}/g, '$1$1'); if (IN.some(w => all.includes(w)) || WORD.includes(all) || p.split(/[^a-z]+/).some(w => WORD.includes(w))) return true; }
    return false;
  }
  // a name fit to be shown to strangers. One that is not becomes "Driver" and a number, always the same one for it
  function openName(t) {
    const n = tidyName(t); if (n && !badName(n)) return n;
    let h = 7; for (const c of String(t || '')) h = Math.imul(h ^ c.codePointAt(0), 16777619) >>> 0; return 'Driver ' + (2 + h % 97);
  }
  /* names:end */

  const get = (k, d) => { try { const v = JSON.parse(localStorage.getItem(k)); return v == null ? d : v; } catch (e) { return d; } }, put = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* private window */ } };
  const some = n => { const a = new Uint8Array(n); crypto.getRandomValues(a); return a; };

  // ---------- what the server may say ----------
  const MARK = is.text(16, /^[a-z0-9]{4,16}$/), CODE = is.text(6, /^[A-HJ-NP-Z2-9]{6}$/), SDP = is.text(720, /^slip-[\w-]+$/), TXT = is.text(40), KINDS = ['race', 'attack', 'knockout'].filter(k => Net.SETS.kind.includes(k)), TRACK = /^(gen-\d{1,9}|gen2-[a-z]{2,12}-[a-z0-9-]{3,60})$/;
  const URLS = is.list(1, 6, is.text(120, /^turns?:[\w.-]+:\d+\?transport=(udp|tcp)$/)), ICE = is.obj({ urls: URLS, username: is.text(200), credential: is.text(200) }), LIFE = is.int(0, 172800);
  const RACE = is.obj({ code: CODE, by: is.text(200), mark: MARK, since: is.num(0, 1e14), ms: OPT(is.num(0, 5000)), track: is.text(90, TRACK), mode: is.one('arcade', 'sim'), kind: is.one(...KINDS), laps: is.int(0, 50), mins: is.int(0, 20), field: is.int(2, 20), n: is.int(1, 8), st: is.one('lobby', 'race'), left: is.int(-1, 100), late: is.bool });
  const SAYS = {
    ok: is.obj({ quick: is.bool, again: is.int(0, 9e4), list: is.list(0, 200, is.any) }), race: is.obj({ race: RACE }), gone: is.obj({ code: CODE }), no: is.obj({ why: TXT, of: OPT(TXT), again: OPT(is.num(0, 1e6)) }),
    host: is.obj({ code: CODE, tag: MARK, mark: MARK, name: is.text(200), ice: OPT(ICE), life: LIFE, open: is.int(-1e5, 1e5) }), join: is.obj({ from: MARK, mark: MARK, name: is.text(200) }), answer: is.obj({ from: MARK, code: SDP }), offer: is.obj({ to: MARK, mark: MARK, code: SDP, ice: OPT(ICE), life: LIFE }),
    renew: is.obj({ tag: MARK, ice: ICE, life: LIFE }), closed: is.obj({ why: TXT }), remove: is.obj({ tag: MARK }), notice: is.obj({ n: is.int(0, 999) }),
  };
  // what the host and a guest of an open race say to each other beyond a private room's
  const CAR = is.row(is.any, is.int(1, 255), is.num(0.1, 10), is.num(0.1, 10)); // (race, downforce, drag: of a player's own setup, as shares of the car's)
  const FROM_HOST = { car: CAR, far: is.row(is.any, is.list(0, 8, is.int(0, 7))), who: is.row(is.any, is.list(0, 8, is.row(is.int(0, 7), MARK))), count: is.row(is.any, is.int(-1, 100000), is.one('', 'ready', 'time')), turn: is.row(is.any, ICE, LIFE, is.int(1, 65535), SDP), open: is.row(is.any, is.int(0, 2e4)) };
  const FROM_GUEST = { car: CAR, turn: is.row(is.any, SDP) };

  // ---------- why something did not work, and what to do next ----------
  const WHY = {
    off: 'Open races are switched off at the moment. Private rooms work as always.', busy: 'Too many people are looking for races today. Try again later, or open a private room.', many: 'You have tried this too often in a short time. Wait a minute.', down: 'The line to the list broke. It comes back by itself.',
    server: 'The list of open races cannot be reached. Check your internet connection, or open a private room.', relay: 'The relay for open races is out of order at the moment. Try again later, or open a private room.', spent: 'Open races have used up their share of the relay for this month. Private rooms work as always.',
    full: 'That race has just filled up. Pick another one.', racing: 'That race has already started. Pick another one.', none: 'That race has just closed. Pick another one.', closed: 'That race does not let you in. Pick another one.', removed: 'You were removed from that race, so you cannot join it again.', failed: 'No connection to that race could be made. Pick another one.', met: 'Somebody you do not want to meet is in that race. Pick another one.',
    banned: 'You cannot use open races at the moment.', held: 'You cannot use open races for a while.', name: 'That name cannot be used in open races. Choose another one.', maintenance: 'Open races are closed for a short while. Try again later.', version: 'Your version of the game is out of date. Reload the page.', id: 'Open races do not work in this browser window. Try a normal one, not a private one.',
    far: 'That host is too far away for a fair race. Pick another one.', track: 'Open races use only the game\u2019s own circuits and generated ones. Choose another circuit.', old: 'An open race closes after three hours. You can open a new one.', shut: 'This open race was closed.', bad: 'Something in that race did not fit this version of the game. Pick another one.', wait: 'One moment, the last request is still under way.', lost: 'The connection to the host was lost.', host: 'The host has left, so the race is over.',
  };
  WHY.taken = WHY.twice = WHY.server; WHY.kick = WHY.removed; WHY.noserver = WHY.server; WHY.noroom = WHY.none;
  const why = k => WHY[k] || (k && k !== 'left' ? WHY.failed : '');
  // (after these the server is not asked again by itself)
  const FATAL = ['off', 'banned', 'held', 'name', 'maintenance', 'version', 'id', 'spent', 'bad'];

  // ---------- the line to the server ----------
  // One socket for all of it: the list, the way into a race, and the host's entry. It stands while one of them needs it
  const L = { ws: null, seq: 0, at: 'idle', races: new Map(), quick: true, again: 3, n: 0, t: 0, looking: false, join: null, host: null, p: null, why: '' };
  const changed = () => Net.changed(), send = o => { if (L.ws && L.at === 'open') { L.ws.send(JSON.stringify(o)); return true; } return false; };
  const wanted = () => L.looking || !!L.join || !!L.host || !!busy;
  function connect() {
    if (L.at === 'open') return Promise.resolve(); if (L.p) return L.p;
    clearTimeout(L.t); L.at = 'opening'; changed();
    return (L.p = new Promise((ok, no) => {
      // (a line that was given up meanwhile has nothing more to say: seq)
      const seq = ++L.seq; let ws = null, done = false; const mine = () => seq === L.seq;
      const end = (w, again) => { clearTimeout(late); const was = done; done = true; if (mine()) { L.seq++; clearInterval(L.pt); L.ws = null; L.p = null; L.races.clear(); fallen(w, again); } if (!was) no(Object.assign(new Error('open races: ' + w), { why: w })); };
      const late = setTimeout(() => { end('server'); if (ws) ws.close(); }, 5000);
      (async () => {
        const id = O.identity ? await O.identity() : ''; if (done || !mine()) { end('server'); return; } if (!Net.CFG.cloud) { end('off'); return; }
        try { ws = new WebSocket(Net.CFG.cloud.replace(/\/$/, '') + '/open?v=' + encodeURIComponent(Net.BUILD) + (id ? '&id=' + encodeURIComponent(id) : '')); } catch (e) { end('server'); return; } L.ws = ws;
        ws.onmessage = e => {
          if (!mine() || typeof e.data !== 'string' || e.data.length > 120000) return; L.heard = now(); if (e.data === 'pong') return; let m; try { m = JSON.parse(e.data); } catch (x) { return; }
          if (!m || typeof m.t !== 'string' || !Object.prototype.hasOwnProperty.call(SAYS, m.t) || !SAYS[m.t](m)) return;
          if (!done) {
            if (m.t === 'no') { end(m.why, m.again); ws.close(); } else if (m.t === 'ok') { done = true; clearTimeout(late); L.p = null; L.at = 'open'; L.n = 0; L.why = ''; L.quick = m.quick; L.again = m.again; for (const r of m.list) if (RACE(r)) keep(r); L.pt = setInterval(() => { if (now() - L.heard > 70000) { end('server'); ws.close(); } else if (ws.readyState === 1) ws.send('ping'); }, 20000); ok(); changed(); if (!wanted()) setTimeout(rest, 0); } return;
          }
          heard(m);
        };
        ws.onclose = e => { end(e.code === 4000 && typeof e.reason === 'string' && e.reason ? e.reason : 'server'); };
      })().catch(() => end('server'));
    }));
  }
  // the line has gone, or was refused
  function fallen(w, again) {
    const J = L.join, H = L.host; L.join = null; L.host = null; L.at = 'idle'; L.why = w; if (J) J.lost(w); if (H) H.lost(w);
    if (L.looking) { const fatal = FATAL.includes(w); L.at = fatal || w === 'busy' || w === 'many' ? 'off' : 'down'; if (!fatal) L.t = setTimeout(() => { if (L.looking) connect().catch(() => {}); }, Math.min(3600e3, Math.max((again || L.again) * 1000 * (1 + Math.random() * 0.5), Math.min(60000, 2000 * 2 ** L.n++)))); }
    changed();
  }
  function rest() { if (wanted() || !L.ws) return; clearTimeout(L.t); clearInterval(L.pt); const ws = L.ws; L.seq++; L.ws = null; L.p = null; L.at = 'idle'; L.races.clear(); ws.close(); }
  function keep(r) { L.races.set(r.code, Object.assign({}, r, { by: openName(r.by), got: now() })); }
  function heard(m) {
    switch (m.t) {
      case 'race': keep(m.race); changed(); return;
      case 'gone': L.races.delete(m.code); changed(); return;
      case 'no': if (m.of === 'join' && L.join) L.join.no(m.why); else if (m.of === 'host' && L.host) L.host.no(m.why); else if (m.of === 'renew' && L.host) L.host.noRenew(m.why); return;
      case 'offer': if (L.join) L.join.offer(m); return;
      case 'closed': if (L.host) L.host.closed(m.why); return;
      default: if (L.host && L.host[m.t]) L.host[m.t](m);
    }
  }

  // ---------- which circuits, which settings ----------
  function may(id) { if (typeof id !== 'string' || !TRACK.test(id)) return false; const T = F1.Tracks; if (T.isDefault && T.isDefault(id)) return true; if (T.isOld && T.isOld(id)) return false; let d = null; try { d = T.byId(id); } catch (e) { /* an id that builds nothing */ } return !!d && !d.imported; }
  const nameOf = id => { let d = null; try { d = F1.Tracks.byId(id); } catch (e) { /* none */ } return d ? NS.cleanName(d.name, 40) || 'Circuit' : 'Circuit'; };
  function tracks() { const T = F1.Tracks, out = (T.CIRCUITS && T.CIRCUITS.length ? T.CIRCUITS : []).map(d => ({ id: d.id, name: d.name })), have = new Set(out.map(d => d.id)), M = get('slip_maps', []); for (const m of Array.isArray(M) ? M : []) if (m && typeof m.id === 'string' && !have.has(m.id) && TRACK.test(m.id)) out.push({ id: m.id, name: NS.cleanName(m.name || m.id, 40) }); return out; }
  // what a setting may be in an open race: short enough for people who do not know each other and for the relay's login
  // (what is the same in every open race: a ghost for whoever stands still, and penalties for causing a collision on normal.
  // The host cannot change them, and a guest's game takes nothing else from a host)
  const FIX = { ghosts: 'on', collisions: 'normal' }, same = s => { for (const k in FIX) if ((Net.SETS[k] || []).includes(FIX[k])) s[k] = FIX[k]; return s; };
  const allowed = k => { const A = Net.SETS[k] || []; return k === 'laps' ? A.filter(v => v <= P.laps) : k === 'mins' ? A.filter(v => v <= P.mins) : k === 'champ' || k === 'time' ? [0] : k === 'kind' ? A.filter(v => KINDS.includes(v)) : A.includes(FIX[k]) ? [FIX[k]] : A; };
  const fixed = k => allowed(k).length < 2;
  function limit(s) { const o = Object.assign({}, s); for (const k in Net.SETS) { const A = allowed(k); if (!A.includes(o[k])) { if (typeof o[k] === 'number' && o[k] > A[A.length - 1]) o[k] = A[A.length - 1]; else if (o[k] != null || FIX[k]) o[k] = A[0]; } } return o; }
  const luck = () => { const T = tracks().filter(t => F1.Tracks.isDefault ? F1.Tracks.isDefault(t.id) : true); return T.length ? T[some(1)[0] % T.length].id : ''; };

  // ---------- people one does not want to meet again: in this browser only ----------
  const avoid = () => { const A = get('slip_net_avoid', {}); return A && typeof A === 'object' && !Array.isArray(A) ? A : {}; }, avoided = m => !!m && Object.prototype.hasOwnProperty.call(avoid(), m);
  function shun(mark) { if (!mark) return; const A = avoid(); A[mark] = Date.now(); for (const k of Object.keys(A).sort((a, b) => A[b] - A[a]).slice(200)) delete A[k]; put('slip_net_avoid', A); }
  const markOf = (ses, id) => (ses && ses.pub ? ses.host ? (id ? ((ses.players.get(id) || {}).d || {}).mark : ses.pub.mark) : ses.pub.marks.get(id) : '') || '', tagOf = (ses, id) => (ses && ses.pub && ses.host ? (id ? ((ses.players.get(id) || {}).d || {}).tag : ses.pub.tag) : '') || '';
  function block(id) { const ses = Net.session; if (!ses || !ses.pub || id === ses.me) return; shun(markOf(ses, id)); if (ses.host) ses.kick(id); else { ses.leave(); } changed(); }

  // ---------- hosting ----------
  const own = (ses, k, f) => { ses[k] = f; ses.pub.wraps.push(k); };
  const inside = ses => ses.list().filter(p => !p.away), near = ses => inside(ses).filter(p => !p.far), fit = ses => near(ses).filter(p => p.trk === 'ok' && (p.prep | 0) >= 100), life = q => (q.till - now()) / 1000, lasts = q => life(q) >= (q.renewNo ? P.least : P.need);
  function say(ses) {
    const q = ses.pub, s = ses.set; if (!ses.track) return null;
    return { track: ses.track.id, mode: s.mode, kind: s.kind, laps: s.kind === 'attack' ? 0 : s.kind === 'knockout' ? Math.max(s.field, ses.players.size) - 1 : s.laps, mins: s.kind === 'attack' ? s.mins : 0, field: Math.max(s.field, ses.players.size), n: Math.min(8, ses.players.size), st: ses.state === 'lobby' ? 'lobby' : 'race', left: q.startAt ? Math.max(0, Math.min(100, Math.round((q.startAt - now()) / 1000))) : -1, late: !!Net.late };
  }
  const present = ses => [...ses.players.values()].map(p => p.d && p.d.tag).concat([...ses.invites.values()].map(q => q.from)).filter(Boolean).slice(0, 24);
  // the entry, when something of it is new; and once more a while after somebody came or went, for the server's own list of who is there
  function tellList(ses, sure) {
    const q = ses.pub, e = say(ses); if (!e || !ses.wire || L.at !== 'open') return; const who = present(ses), k = JSON.stringify([Object.assign({}, e, { left: q.startAt ? Math.round(q.startAt) : -1 }), who]), t = now();
    if (k !== q.said && who.join() !== q.who) { q.who = who.join(); q.tidyAt = t + 25000; } if (k === q.said && !(q.tidyAt && t > q.tidyAt) && !sure || t - (q.saidAt || -1e9) < P.say) return;
    if (q.tidyAt && t > q.tidyAt) q.tidyAt = 0; q.said = k; q.saidAt = t; send({ t: 'set', e, in: who });
  }
  // The host's end of the line as js/net.js wants it (cloudWire): what the room server does for a private room
  const hostWire = ses => async (code, key) => {
    const q = ses.pub, fail = w => { q.lost = w; if (FATAL.includes(w)) q.dead = true; return Object.assign(new Error('open race: ' + w), { why: w }); };
    if (q.dead) throw fail(q.lost); try { await connect(); } catch (e) { throw fail(e.why || 'server'); }
    const e = say(ses); if (!e) throw fail('track'); const W = { onmsg: null, ondown: null };
    return new Promise((ok, no) => {
      let up = false; const late = setTimeout(() => { if (L.host === H) L.host = null; no(fail('server')); }, 9000);
      const H = {
        ses, lost(w) { clearTimeout(late); if (!up) { no(fail(w)); return; } up = false; q.lost = w; if (FATAL.includes(w)) q.dead = true; q.downAt = now(); if (W.ondown) W.ondown(w); }, no(w) { if (!up) { clearTimeout(late); L.host = null; no(fail(w)); } },
        host(m) { if (up) return; up = true; clearTimeout(late); q.code = m.code; q.tag = m.tag; q.mark = m.mark; q.lost = ''; q.said = ''; if (m.ice) { q.ice = m.ice; q.till = now() + m.life * 1000; q.renewNo = 0; } if (!q.closeAt) q.closeAt = now() + (m.open - P.last) * 1000; const n = openName(m.name); if (n !== ses.my.name) ses.mine({ name: n }); ok(W); changed(); },
        join(m) { q.people.set(m.from, { mark: m.mark, name: m.name }); while (q.people.size > 60) q.people.delete(q.people.keys().next().value); if (W.onmsg) W.onmsg({ t: 'join', from: m.from }); }, answer(m) { if (W.onmsg) W.onmsg({ t: 'answer', from: m.from, code: m.code }); },
        renew(m) { renewed(ses, m); }, noRenew(w) { q.renewing = 0; q.renewNo = now(); q.lost = w; }, closed(w) { q.dead = true; L.host = null; finish(ses, w === 'old' ? 'old' : 'shut'); }, remove(m) { const p = [...ses.players.values()].find(p => p.d && p.d.tag === m.tag), k = (q.people.get(m.tag) || {}).mark; if (k) q.out.add(k); q.out.add(m.tag); if (p) ses.kick(p.id); }, notice(m) { if (O.notice) O.notice(ses, m.n); },
      };
      if (L.host) { clearTimeout(late); no(fail('server')); return; } L.host = H;
      W.send = o => { if (o.t === 'offer' || o.t === 'no') send(o.t === 'offer' ? { t: 'offer', to: o.to, code: o.code } : { t: 'no', to: o.to, why: o.why }); else if (o.t === 'open') tellList(ses); };
      W.close = () => { W.onmsg = W.ondown = null; if (L.host === H) { send({ t: 'shut' }); L.host = null; } setTimeout(rest, 0); };
      send({ t: 'host', code, key, name: ses.my.name, e });
    });
  };
  function finish(ses, w) { if (ses.over) return; ses.bye(); ses.end(w); }
  // New logins, in good time before a race that the old ones would not last for: the host's first, then each guest gets
  // theirs with the host's new description, and answers with their own. The server is told when all have changed over
  function renew(ses) { const q = ses.pub; if (q.renewing || L.at !== 'open' || !ses.wire || ses.invites.size && life(q) > 120 || q.renewNo && now() - q.renewNo < 60000) return; q.renewing = now(); q.fresh = null; q.todo = new Set(); send({ t: 'renew' }); }
  async function renewed(ses, m) {
    const q = ses.pub; if (!q.renewing) return; if (m.tag === q.tag) { q.ice = m.ice; q.fresh = { ice: m.ice, till: now() + m.life * 1000 }; q.till = q.fresh.till; q.renewNo = 0; setTimeout(() => settled(ses), 400); return; }
    const p = [...ses.players.values()].find(p => p.d && p.d.tag === m.tag); if (!p || !p.d.relay) return; q.todo.add(p.id); for (let k = 0; k < 100 && !q.fresh; k++) await new Promise(r => setTimeout(r, 50)); if (!q.fresh || ses.over) return;
    const id = 1 + (some(1)[0] << 8 | some(1)[0]) % 65534; p.renewId = id; try { const code = await p.d.renew(q.fresh.ice, id); if (!ses.over) ses.tellOne(p.id, 'open', ['turn', m.ice, m.life, id, code]); } catch (e) { console.warn('net: the relay login could not be renewed', e); }
  }
  function settled(ses) { const q = ses.pub; if (!q.renewing || ses.over || !q.fresh) return; for (const id of [...q.todo]) if (!ses.players.has(id)) q.todo.delete(id); if (q.todo.size) return; q.renewing = 0; setTimeout(() => send({ t: 'renew', done: true }), 4000); changed(); }

  // four times a second on the host's page, seen or hidden (from the session's own beat)
  function tick(ses) {
    const q = ses.pub, t = now(); if (ses.over || t - (q.tick || -1e9) < 240) return; q.tick = t;
    if (!ses.wire && !q.dead && ses.cloud && !ses.cloud.busy && t > (q.tryAt || 0)) { q.tryAt = t + Math.min(30000, 2000 * 2 ** (q.trys = Math.min(5, (q.trys | 0) + 1))); ses.openRoom(); } else if (ses.wire) q.trys = 0;
    if (ses.state === 'lobby' && q.closeAt && t > q.closeAt) { finish(ses, 'old'); return; }
    pings(ses, q, t); count(ses, q, t); if (q.renewing && t - q.renewing > 20000) { q.renewing = 0; q.renewNo = t; }
    if (q.ice && !q.renewing && (life(q) < P.soon || q.two && life(q) < P.need)) renew(ses);
    if (q.renewNo && ses.state === 'lobby' && !q.renewing && life(q) < P.least) { finish(ses, 'spent'); return; }
    tellList(ses); if (q.quick) elsewhere(ses, q, t);
  }
  // Who is too far away to race: told to all, and only in the lobby. Whoever is in a race stays in it whatever the ping does.
  // (a page that builds a circuit answers late, however near it is: what is measured while either of the two does so does not count)
  const loads = p => !p || p.trk === 'busy' || p.trk === 'ok' && (p.prep | 0) < 100;
  // Over the limit: the middle one of the last pings (one a second), so that a short spike is none. Not known yet counts as over
  const over = p => { const L = (p.pings || []).slice().sort((a, b) => a - b); return !L.length || L[L.length >> 1] > P.most; }, held = L => L.filter(p => p.d && !p.far && over(p));
  // (what a guest tells is smoothed, a fifth of the way to each new ping: the ping itself is worked out from the step)
  function sample(p, t) { const o = p.pingO; if (o != null && p.rtt === o && t - p.pingT < 1600) return; const L = p.pings || (p.pings = []); L.push(o == null ? p.rtt : Math.max(0, o + (p.rtt - o) * 5)); if (L.length > 7) L.shift(); p.pingO = p.rtt; p.pingT = t; }
  function pings(ses, q, t) {
    const own = loads(ses.players.get(0));
    for (const p of ses.players.values()) {
      if (!p.d || ses.state !== 'lobby') { p.slowAt = p.fineAt = 0; continue; } sample(p, t); if (own || loads(p)) { p.slowAt = 0; p.pings = []; continue; } const slow = over(p);
      p.slowAt = slow ? p.slowAt || t : 0; p.fineAt = slow ? 0 : p.fineAt || t; if (!p.far && slow && t - p.slowAt > P.slow * 1000) p.far = true; else if (p.far && !slow && t - p.fineAt > P.fine * 1000) p.far = false;
    }
    const L = ses.list().filter(p => p.far).map(p => p.id), s = L.join(); if (s !== (q.farS || '')) { q.farS = s; q.far = L; ses.tellAll('open', ['far', L]); changed(); }
  }
  // When the race starts by itself
  function count(ses, q, t) {
    const set = (at, w) => { if (Math.abs((at || 0) - (q.startAt || 0)) < 400 && w === q.startWhy) return; q.startAt = at; q.startWhy = w; ses.tellAll('open', ['count', at ? Math.max(0, Math.round(at - t)) : -1, w]); changed(); };
    if (ses.state !== 'lobby') { q.two = 0; set(0, ''); return; }
    const here = near(ses), host = here.some(p => p.id === 0); if (here.length < 2 || !host || NP.of(ses).vote || !ses.track || !ses.track.print) { q.two = 0; set(0, ''); return; }
    if (!q.two) q.two = t; if (q.trackN !== ses.track.n) { q.trackN = ses.track.n; q.two = Math.max(q.two, t - (P.idle - 20) * 1000); } const F = fit(ses), ready = here.filter(p => p.d && p.ready).length;
    let at = q.two + P.idle * 1000, w = 'time'; if (ready) { const k = ready === here.length - 1 && F.length === here.length ? 'all' : 'two'; if (q.sure !== k) { q.sureAt = Math.min(k === 'all' && q.sure === 'two' ? q.sureAt : Infinity, t + P[k] * 1000); q.sure = k; } if (q.sureAt < at) { at = q.sureAt; w = 'ready'; } } else q.sure = '';
    // (it waits for a second one whose circuit has loaded, and for logins that last)
    const can = F.length >= 2 && F.some(p => p.id === 0) && lasts(q) && !q.renewing, late = held(F); if (at > t) { q.heldAt = 0; set(at, w); return; }
    // (nobody starts with somebody who is too far away at that moment, and nobody waits for that one for long)
    if (can && late.length) { q.heldAt = q.heldAt || t; if (t - q.heldAt >= P.hold * 1000) { q.heldAt = 0; for (const p of late) { p.far = true; p.fineAt = 0; } } set(0, ''); return; }
    q.heldAt = 0; if (can) ses.start(); else set(0, '');
  }
  function hostWrap(ses) {
    const O0 = Object.getPrototypeOf(ses), q = ses.pub;
    own(ses, 'pick', id => { if (may(id)) O0.pick.call(ses, id); else { ses.said = WHY.track; changed(); } });
    own(ses, 'setup', o => O0.setup.call(ses, limit(Object.assign({}, ses.set, o))));
    own(ses, 'seat', (p, m) => O0.seat.call(ses, p, Object.assign({}, m, { name: openName(m.name) })));
    own(ses, 'newRoom', () => {});
    own(ses, 'kick', (id, w) => { const p = ses.players.get(id); if (!p || !p.d) return; if (p.d.tag) { q.out.add(p.d.tag); if (p.d.mark) q.out.add(p.d.mark); send({ t: 'out', tag: p.d.tag }); } p.d.event(['no', w || 'kick']); p.d.close(); ses.lost(p, true); });
    own(ses, 'invite', async (from, more) => { if (!from) throw new Error('an open race has no links'); const i = await O0.invite.call(ses, from, more); i.d.tag = from; i.d.mark = (q.people.get(from) || {}).mark || ''; return i; });
    own(ses, 'asked', async (m, W) => {
      if (m.t === 'join') {
        const who = q.people.get(m.from) || {}, no = w => W.send({ t: 'no', to: m.from, why: w }); if (q.out.has(m.from) || q.out.has(who.mark) || avoided(who.mark)) return no('closed');
        // (the same person again: the old connection goes if it no longer talks)
        const o = [...ses.players.values()].find(p => p.d && p.d.tag === m.from); if (o) { if (now() - o.heard < 2500) return no('closed'); o.d.close(); ses.lost(o, true); } if (![...ses.invites.values()].some(i => i.from === m.from)) ses.cloud.asked.delete(m.from);
        for (let k = 0; k < 80 && q.renewing; k++) await new Promise(r => setTimeout(r, 100)); // (nobody comes in on a login that is about to end)
        if (life(q) < P.soon) { renew(ses); for (let k = 0; k < 60 && life(q) < P.soon; k++) await new Promise(r => setTimeout(r, 100)); if (life(q) < P.soon) return no('closed'); }
      }
      return O0.asked.call(ses, m, W);
    });
    own(ses, 'wait', () => { if (!ses.track || !ses.track.print) return 'track'; const h = near(ses), F = fit(ses); if (!h.some(p => p.id === 0)) return 'away'; if (h.length < 2 && inside(ses).length > 1) return 'far'; if (h.length < 2) return ses.players.size > 1 ? 'away' : 'alone'; return F.length < 2 || !F.some(p => p.id === 0) || !lasts(q) || held(F).length ? 'loading' : ''; });
    // (only whoever is there and has the circuit; the others watch as soon as they can. Whoever has not said "ready" by then drives all the same)
    own(ses, 'start', () => {
      if (ses.state !== 'lobby') return false; if (ses.wait()) return false; const F = new Set(fit(ses).map(p => p.id)); ses.list = () => O0.list.call(ses).filter(p => F.has(p.id)); let ok = false; for (const p of ses.players.values()) if (!F.has(p.id)) p.racing = p.ready = false;
      try { ok = O0.start.call(ses); } finally { delete ses.list; } if (ok) { q.startAt = 0; q.startWhy = ''; q.sure = ''; q.two = 0; ses.tell(); } return ok;
    });
    own(ses, 'beat', () => { O0.beat.call(ses); tick(ses); });
  }
  const undo = ses => { for (const k of ses.pub ? ses.pub.wraps : []) delete ses[k]; ses.pub = null; };
  const fresh = o => Object.assign({ wraps: [], ice: null, till: 0, code: '', tag: '', mark: '', marks: new Map(), out: new Set(), people: new Map(), startAt: 0, startWhy: '', closeAt: 0, lost: '' }, o);
  // The host's private lobby becomes an open race. Friends who are in it stay in it. '' or a sentence
  async function make(ses) {
    if (!ses || !ses.host || ses.over || ses.state !== 'lobby') return WHY.failed; if (ses.pub) return ''; if (!ses.track || !may(ses.track.id)) return WHY.track;
    const room = !!ses.cloud; if (ses.wire) { ses.wire.close(); ses.wire = null; } if (ses.cloud) clearTimeout(ses.cloud.t); for (const i of [...ses.invites.values()]) { i.d.ondown = null; i.d.down(); } ses.invites.clear(); ses.cloud = null;
    const q = ses.pub = fresh({ host: true }); hostWrap(ses); ses.setup({}); ses.mine({ name: openName(ses.my.name) }); await ses.openRoom(hostWire(ses)); if (ses.over) return why(Net.last) || WHY.server;
    if (!ses.wire) { const w = q.lost || 'server'; clearTimeout(ses.cloud.t); undo(ses); ses.cloud = null; if (room && Net.CFG.cloud) ses.openRoom(Net.cloudWire); changed(); setTimeout(rest, 0); return why(w); }
    ses.tellAll('open', ['open', Math.round((q.closeAt - now()) / 1000)]); tellWho(ses); changed(); return '';
  }
  const me = () => { const m = get('slip_net', {}); return { name: m && typeof m.name === 'string' && m.name || 'Player', team: m && int(m.team) && F1.Data.TEAMS[m.team] ? m.team : 0, driver: m && m.driver === 1 ? 1 : 0, set: m && m.set || null }; };
  let busy = null, error = '', turn = 0;
  async function host(o = {}) {
    if (Net.session && !Net.session.over) return WHY.wait; const n = ++turn, id = o.track || luck(); if (!may(id)) return (error = WHY.track); error = ''; busy = { what: 'host', text: 'Opening the race.' };
    const s = Net.host(Object.assign(me(), { set: limit(Object.assign({}, me().set, o.set)) })); s.pick(id); changed(); const w = await make(s); if (n === turn) busy = null; if (w && !s.over) s.leave(); if (n !== turn) return ''; error = w; changed(); setTimeout(rest, 0); return w;
  }
  const tellWho = ses => ses.tellAll('open', ['who', ses.list().map(p => [p.id, markOf(ses, p.id)]).filter(r => r[1])]);

  // ---------- joining ----------
  // (names in what the host tells of the races before: they pass the same filter)
  const NAMED = ['champ', 'after'], sift = v => (typeof v === 'string' ? (badName(v) ? openName(v) : v) : Array.isArray(v) ? v.map(sift) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, sift(x)])) : v);
  function guestWrap(ses) {
    const O0 = Object.getPrototypeOf(ses);
    own(ses, 'lobby', T => { if (T && T.track && (T.track.kind === 'import' || !may(T.track.id))) { ses.bye(); ses.end('bad'); return; } if (T && Array.isArray(T.players)) for (const p of T.players) if (Array.isArray(p)) p[1] = openName(p[1]); O0.lobby.call(ses, T); });
    own(ses, 'started', o => { if (o && o.names) for (const k in o.names) o.names[k] = openName(o.names[k]); O0.started.call(ses, o); });
    own(ses, 'fromHost', text => { if (typeof text === 'string' && text.length < 60000 && text.startsWith('["x","play",["')) { try { const m = JSON.parse(text); if (Array.isArray(m[2]) && NAMED.includes(m[2][0])) text = JSON.stringify([m[0], m[1], sift(m[2])]); } catch (e) { /* judged there */ } } O0.fromHost.call(ses, text); });
  }
  const guestWire = (ses, code) => async () => {
    try { await connect(); } catch (e) { ses.end(e.why || 'server'); throw e; } if (ses.over) throw Object.assign(new Error('over'), { why: 'none' });
    const W = { onmsg: null, ondown: null }; let my = '';
    const J = {
      no(w) { L.join = null; if (!ses.over) { if (ses.link) { ses.link.ondown = null; } ses.end(w); } }, lost(w) { if (ses.state === 'joining') J.no(w); },
      offer(m) { if (ses.over) return; if (m.ice) { ses.pub.ice = m.ice; ses.pub.till = now() + m.life * 1000; ses.pub.marks.set(0, m.mark); } if (!ses.pub.ice) { J.no('relay'); return; } if (W.onmsg) W.onmsg({ t: 'offer', to: my, code: m.code }); },
    };
    if (L.join) throw Object.assign(new Error('busy'), { why: 'full' }); L.join = J;
    W.send = o => { if (o.t === 'join') { my = o.from; send({ t: 'join', code, name: ses.my.name }); } else if (o.t === 'answer') send({ t: 'answer', code: o.code }); };
    W.close = () => { W.onmsg = W.ondown = null; if (L.join === J) L.join = null; setTimeout(rest, 0); }; return W;
  };
  // into one race: '' once in its lobby, or why not
  async function enter(code) {
    const m = me(); m.name = openName(m.name); const ses = Net.guest(m); ses.pub = fresh({ code }); guestWrap(ses); ses.enterRoom(code, guestWire(ses, code)); ses.code = ''; changed();
    await new Promise(done => { const off = Net.on(() => { if (ses.over || ses.state !== 'joining') { off(); done(); } }); if (ses.over) { off(); done(); } });
    return ses.over ? ses.why || 'failed' : ''; // (in, and out again at once: somebody they do not want to meet)
  }
  async function join(code) {
    if (busy || Net.session && !Net.session.over) return WHY.wait; const to = all().find(r => r.code === String(code || '').toUpperCase()); if (to && to.why === 'far') return (error = WHY.far); const n = ++turn; error = ''; busy = { what: 'join', text: 'Asking the host.' }; changed(); const w = await enter(String(code || '').toUpperCase()); if (n !== turn) return ''; busy = null; error = why(w); changed(); setTimeout(rest, 0); return error;
  }
  // The best race to get into: in the lobby, with a place, near, and with people in it. None to be had: one of one's own
  const worth = r => (r.ms == null ? 120 : r.ms) + (r.ms == null ? 200 : r.ms >= P.good ? 1000 : 0) - 25 * Math.min(6, r.people);
  // The ping to the host whose lobby this is, as measured over the relay: a handful of questions, one after the other
  async function measure(ses) {
    const C = ses.clock, pong = ses.pong; let best = Infinity, n = 0; own(ses, 'pong', (t, pos) => { const r = now() - t; if (r >= 0 && r < 10000) { best = Math.min(best, r); n++; } pong.call(ses, t, pos); });
    for (let k = 0; k < 40 && n < 5 && !ses.over; k++) { if (k < 5 && ses.link && ses.link.up) ses.link.event(['p', now(), Math.round(C.rtt)]); await new Promise(r => setTimeout(r, 100)); }
    delete ses.pong; return best;
  }
  const choice = not => { return all().filter(r => r.can && !r.racing && !not.has(r.code) && matches(r)).sort((a, b) => worth(a) - worth(b)); };
  async function quick(not) {
    if (busy || Net.session && !Net.session.over) return WHY.wait; const n = ++turn, tried = not instanceof Set ? not : new Set(); error = ''; busy = { what: 'quick', text: 'Looking for a race.' }; changed(); const out = w => { busy = null; error = why(w); changed(); setTimeout(rest, 0); return error; };
    try { await connect(); } catch (e) { return n === turn ? out(e.why || 'server') : ''; } if (n !== turn) return ''; if (!L.quick) return out('off');
    for (let k = 0; k < P.tries; k++) { const r = choice(tried)[0]; if (!r) break; tried.add(r.code); busy = { what: 'quick', text: 'Joining a race on ' + r.track.name + '.' }; changed(); let w = await enter(r.code); if (n !== turn) return ''; if (!w) { const s = Net.session, ms = s ? await measure(s) : 0; if (n !== turn) return ''; if (!s || s.over) w = s && s.why || 'failed'; else if (ms > P.most && ms < Infinity) { s.leave(); w = 'far'; } } if (!w) return out(''); if (FATAL.includes(w) && w !== 'bad' || w === 'many') return out(w); }
    busy = null; const f = view.filters, w = await host({ track: f.track && may(f.track) ? f.track : '', set: Object.assign({ laps: f.laps === 'long' ? 10 : f.laps === 'medium' ? 5 : 3 }, f.mode ? { mode: f.mode } : {}, f.kind && allowed('kind').includes(f.kind) ? { kind: f.kind } : {}) }), s = Net.session; if (!w && s && s.pub && s.host) { s.pub.quick = true; s.pub.tried = tried; } return w;
  }
  // Two who pressed the button at the same moment would each wait in a race of their own. Whoever is alone in one goes
  // over to another that has people in it or is older; the older one stays, so they never swap
  function elsewhere(ses, q, t) {
    if (ses.players.size > 1 || ses.invites.size || ses.state !== 'lobby') { if (ses.players.size > 1) q.quick = false; return; } if (busy || t < (q.lookAt || 0)) return; q.lookAt = t + 2000 + some(1)[0] * 4; const mine = L.races.get(q.code); if (!mine) return;
    const r = choice(new Set([q.code, ...q.tried])).find(r => { const o = L.races.get(r.code); return o && (o.n > 1 || o.since < mine.since || o.since === mine.since && o.code < mine.code); }); if (!r) return; const tried = q.tried; ses.leave(); quick(tried);
  }
  function cancel() { if (!busy) return; turn++; busy = null; error = ''; const s = Net.session; if (s && s.pub && !s.over) s.leave(); changed(); setTimeout(rest, 0); }

  // ---------- is every car within what a car can do? (js/netfair.js) ----------
  // The physics are the same for everybody in every room (js/net.js, js/car.js). A setup is a player's own affair, but the
  // others are told what it does to downforce and drag, for their machines to go by. q.fair: what this machine has found
  function fairStart(ses, o) {
    const q = ses.pub, R = ses.race; q.fair = []; const cfg = R.cfg, out = R.out;
    R.cfg = c => {
      cfg.call(R, c); if (o.watch) return; c.net.fair = 1; const S = F1.Car.SPEC, a = c.setup && F1.Setup ? F1.Setup.apply(Object.assign({}, S), c.setup) : S, m = ['car', o.rn, +(a.ClA / S.ClA).toFixed(3), +(a.CdA / S.CdA).toFixed(3)];
      if (ses.host) ses.tellAll('open', m); else ses.toHost('open', m);
    };
    R.out = m => { if (m.fair && Array.isArray(m.fair)) q.fair = m.fair; out.call(R, m); };
  }
  function carOf(ses, id, m) { const R = ses.race; if (!R || R.o.rn !== m[1]) return; const k = Object.keys(R.o.who).find(k => R.o.who[k] === id); if (k != null) R.mail({ fair: [+k, m[2], m[3]] }); }
  // Cars that went faster than they can, as this machine saw it: [time, car, what, got, most, lap, how many cases]. A new list each time
  const fair = ses => (ses && ses.pub && ses.pub.fair || []).map(r => r.slice());

  // ---------- messages between the players of an open race ----------
  Net.plug('open', {
    host: m => fits(FROM_HOST, m), guest: m => fits(FROM_GUEST, m),
    take(ses, m, p) {
      const q = ses.pub;
      if (ses.host && q && m[0] === 'car') { carOf(ses, p.id, m); return; }
      if (ses.host) { if (!q || m[0] !== 'turn' || !p.renewId) return; const c = Net.Codes.read(m[1]); if (c.err || c.kind !== 1 || c.id !== p.renewId) return; p.renewId = 0; Promise.resolve(p.d.accept(c)).then(() => { if (q.todo) q.todo.delete(p.id); settled(ses); }, () => {}); return; }
      // (a friend who was in the lobby when its host made it an open race: from now on what comes in is a stranger's)
      if (!q) { if (m[0] !== 'open') return; ses.pub = fresh({ friend: true }); ses.pub.closeAt = now() + m[1] * 1000; guestWrap(ses); changed(); return; }
      if (m[0] === 'open') q.closeAt = now() + m[1] * 1000; else if (m[0] === 'far') q.far = m[1]; else if (m[0] === 'car') carOf(ses, 0, m); else if (m[0] === 'count') { q.startAt = m[1] < 0 ? 0 : now() + m[1]; q.startWhy = m[2]; } else if (m[0] === 'who') { q.marks = new Map(m[1]); if (m[1].some(([id, k]) => id !== ses.me && avoided(k))) { ses.bye(); ses.end('met'); return; } } else if (m[0] === 'turn') {
        const c = Net.Codes.read(m[4]), d = ses.link; if (!d || !d.relay || c.err || c.kind !== 0 || c.id !== m[3]) return; q.ice = m[1]; q.till = now() + m[2] * 1000; d.renew(m[1], m[3], c).then(code => ses.toHost('open', ['turn', code]), e => console.warn('net: the relay login could not be renewed', e));
      } changed();
    },
    enter(ses, p) { const q = ses.pub; if (!q) return; ses.tellOne(p.id, 'open', ['open', Math.max(0, Math.round((q.closeAt - now()) / 1000))]); if (q.startAt) ses.tellOne(p.id, 'open', ['count', Math.max(0, Math.round(q.startAt - now())), q.startWhy]); if (q.far && q.far.length) ses.tellOne(p.id, 'open', ['far', q.far]); tellWho(ses); },
    start(ses, o) { if (ses.pub) { same(o.set); fairStart(ses, o); } },
    lost(ses) { if (ses.pub) { settled(ses); tellWho(ses); } },
    end(ses, w) { if (!ses.pub) return; if (!busy && w && w !== 'left') error = why(w); setTimeout(rest, 0); },
  });

  // ---------- for the screen ----------
  const NOTE = 'You are far from this host. Close fights will be less exact.';
  const view = { filters: { mode: null, kind: null, laps: null, track: null, free: null } };
  function all() {
    const out = []; for (const r of L.races.values()) { if (avoided(r.mark) || Net.session && Net.session.pub && Net.session.pub.code === r.code && Net.session.host) continue; const free = Math.max(0, 8 - r.n), racing = r.st === 'race', ms = r.ms == null ? null : r.ms + P.relay, w = free < 1 ? 'full' : racing && !r.late ? 'racing' : ms > P.most ? 'far' : ''; out.push({ code: r.code, track: { id: r.track, name: nameOf(r.track) }, by: r.by, mode: r.mode, kind: r.kind, laps: r.laps, mins: r.mins, field: r.field, people: r.n, max: 8, free, racing, left: r.left < 0 ? null : Math.max(0, Math.round(r.left - (now() - r.got) / 1000)), ms, note: !w && ms >= P.good ? NOTE : '', can: !w, why: w }); }
    return out.sort((a, b) => b.can - a.can || a.racing - b.racing || worth(a) - worth(b) || (a.code < b.code ? -1 : 1));
  }
  const size = r => (r.kind === 'attack' ? r.mins > 8 ? 'long' : r.mins > 4 ? 'medium' : 'short' : r.laps > 8 ? 'long' : r.laps > 3 ? 'medium' : 'short');
  const matches = r => { const f = view.filters; return (!f.mode || r.mode === f.mode) && (!f.kind || r.kind === f.kind) && (!f.laps || size(r) === f.laps) && (!f.track || r.track.id === f.track) && (!f.free || r.free > 0); };
  function state() { const A = all(), at = !Net.CFG.cloud ? 'off' : L.at; return { at, text: at === 'off' ? why(Net.CFG.cloud ? L.why : 'off') || WHY.off : at === 'down' ? WHY.down : '', list: A.filter(matches), total: A.length, filters: Object.assign({}, view.filters), busy, error, quickOn: L.quick }; }
  function look() { L.looking = true; if (Net.CFG.cloud && L.at !== 'open') { L.n = 0; connect().catch(() => {}); } }
  function leave() { L.looking = false; clearTimeout(L.t); if (L.at === 'down' || L.at === 'off') L.at = 'idle'; rest(); }
  function filter(o) { const f = view.filters; for (const k in o) if (k in f) f[k] = o[k] || null; changed(); }
  function room(ses) { const q = ses && ses.pub; if (!q) return null; const L0 = ses.list(), ping = ses.host ? null : Math.round(ses.clock.rtt) || null, far = q.far || [];
    return { ping, far, note: far.includes(ses.me) ? `Your ping to the host is too high to race${ping ? ` (${ping} ms)` : ''}. You can watch.` : ses.host ? (far.length && far.length === L0.length - 1 ? 'The other players are too far away to race with you. Waiting for somebody closer.' : '') : ping >= P.good ? NOTE : '', people: L0.length, ready: L0.filter(p => p.id === 0 || p.ready).length, start: q.startAt ? Math.max(0, q.startAt - now()) : null, why: q.startWhy, closes: q.closeAt ? Math.max(0, q.closeAt - now()) : null, late: ses.state === 'lobby' ? L0.filter(p => !p.away && (p.trk !== 'ok' || (p.prep | 0) < 100)).map(p => p.id) : [] }; }
  let hid = 0; if (G.document && document.addEventListener) document.addEventListener('visibilitychange', () => { clearTimeout(hid); if (document.hidden) hid = setTimeout(() => { if (L.looking && !L.host && !L.join && !busy) { leave(); L.slept = true; } }, P.hidden * 1000); else if (L.slept) { L.slept = false; look(); } });
  const O = F1.NetOpen = { P, fair, identity: null, notice: null, guard(identity, notice) { O.identity = identity; O.notice = notice; }, state, look, leave, filter, join, quick, cancel, host, make, may, tracks, allowed, fixed, limit, block, blocked: () => Object.keys(avoid()).length, unblockAll() { put('slip_net_avoid', {}); changed(); }, room, why, tagOf, markOf, names: { tidyName, badName, openName }, line: L };
  NP.useOpen(O);
})(typeof window !== 'undefined' ? window : globalThis);
