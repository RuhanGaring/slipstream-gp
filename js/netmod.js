// Multiplayer, moderation of the open races (docs/moderation.md): who this player is to the server, reports, what the game
// itself has seen of a race, and what a warned, muted or banned player is told. Data and actions only, js/netui.js and
// js/netplayui.js draw. The server's side is tools/mp-server/src/mod.js. A private room has nothing to do with any of it:
// no question to the server, no record, no report.
(function (G) {
  'use strict';
  const F1 = G.F1, Net = F1.Net, NP = F1.NetPlay, NS = F1.NetSim;
  if (!Net || !NP) return;
  const { is, fits } = NS, now = () => performance.now(), int = Number.isInteger, HZ = 240;
  const P = {
    fresh: 300,    // s after which the server is asked again who we are and what stands against us
    every: 50,     // ms between two looks at the cars
    ring: 100,     // looks kept: five seconds, long enough for a bump that is heard of late
    before: 0.35,  // s before a bump in which who moved towards whom is read
    mass: 860,     // kg, of a car as told apart from its fuel: only for how hard a bump is shown to be
    hits: 40, slow: 20, says: 60, chat: 20, // the most of each in a record
    way: 2, stand: 5, // s the wrong way, or standing on the road, before it is written down
    spam: 12,      // messages of one player within a minute: this page stops showing them
    ask: [2, 60],  // s after a race when the server is asked whether it wants the record
  };
  const REASONS = ['Ramming', 'Wrong way or blocking', 'Name', 'Message spam', 'Cheating', 'Chat'].map((t, i) => ({ n: i + 1, t }));
  const CHAT = 6, APPEAL = 300;
  // (a server from before the chat knows neither its switch nor that reason)
  const reasons = () => REASONS.filter(r => r.n !== CHAT || flags.chat != null);
  const NOTICE = ['Please race fairly. Ramming leads to a ban.', 'Please keep the messages to a minimum.', 'Please choose another name.', 'This room will be closed soon.', 'The server restarts in a few minutes. Finish your race.', 'An admin is watching this room.'];
  const get = k => { try { return localStorage.getItem(k); } catch (e) { return null; } }, put = (k, v) => { try { localStorage.setItem(k, v); return true; } catch (e) { return false; } };
  const listeners = new Set(), changed = () => { for (const f of listeners) try { f(); } catch (e) { console.error('netmod:', e); } };

  // ---------- the server ----------
  // Sent as plain text: the browser then asks once and not twice. The answer is another machine's word, looked at below
  const base = () => String(Net.CFG.cloud || '').replace(/^ws/, 'http').replace(/\/$/, '');
  async function ask(what, o) {
    if (!base()) return { no: 'off' }; const c = new AbortController(), t = setTimeout(() => c.abort(), 8000);
    try { const r = await fetch(base() + '/mod/' + what, { method: 'POST', body: JSON.stringify(o), headers: { 'Content-Type': 'text/plain' }, credentials: 'omit', referrerPolicy: 'no-referrer', keepalive: true, signal: c.signal }), x = await r.text(); if (x.length > 20000) return { no: 'down' }; const a = JSON.parse(x); return a && typeof a === 'object' && !Array.isArray(a) ? a : { no: 'down' }; } catch (e) { return { no: 'down' }; } finally { clearTimeout(t); }
  }
  // This browser's key: made here, at random, once. The server makes an id from it that nobody can turn back
  function key() { let k = get('slip_net_dev'); if (!/^[a-z0-9]{32}$/.test(k || '')) { const a = new Uint8Array(32); crypto.getRandomValues(a); k = [...a].map(v => 'abcdefghijklmnopqrstuvwxyz234567'[v & 31]).join(''); if (!put('slip_net_dev', k)) return ''; } return k; }
  let token = '', me = [], flags = { news: '', maint: '', chat: null }, at = -1e9, busy = null;
  const T = is.num(0, 1e14), ME = is.obj({ act: is.int(1, 1e12), no: is.text(5, /^[A-Z0-9]{0,5}$/), kind: is.one('ban', 'mute', 'hold', 'name', 'warn', 'remove', 'lifted'), why: is.int(0, REASONS.length), t: T, until: T, say: is.text(200), appeal: is.one('', 'may', 'open', 'answered'), answer: is.text(300) });
  const told = L => { if (is.list(0, 200, ME)(L)) { me = L.slice().sort((a, b) => b.t - a.t).slice(0, 20); changed(); } };
  function look(force) {
    if (busy) return busy; if (!force && now() - at < P.fresh * 1000 && token) return Promise.resolve(true); const k = key(); if (!k) return Promise.resolve(false);
    return busy = ask('hello', { k }).then(r => { busy = null; if (typeof r.t !== 'string' || !/^[\w.]{20,60}$/.test(r.t)) return false; token = r.t; at = now(); const f = r.flags || {}, line = x => (typeof x === 'string' ? x.slice(0, 160) : ''); flags = { news: line(f.news), maint: line(f.maint), chat: typeof f.chat === 'boolean' ? f.chat : null }; told(r.me); changed(); return true; });
  }

  // [read] what a player reads about a decision: the same words as in tools/mp-server/admin/app.client.js (its test checks that)
  const until = t => (t ? 'until ' + new Date(t).toLocaleString([], { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : 'for good');
  const REASON = [
    '', 'ramming other cars', 'driving the wrong way or blocking the road', 'your name', 'too many messages', 'cheating', 'what you wrote',
  ];
  function read(a) {
    const w = REASON[a.why] || 'your conduct';
    return a.kind === 'ban' ? `You cannot join open races ${until(a.until)}. Reason: ${w}. Private rooms still work.` : a.kind === 'mute' ? `Your messages are off in open races ${until(a.until)}. Reason: ${w}.` : a.kind === 'hold' ? `Several players have reported you for ${w}. An admin will look at it. Until then, ${until(a.until).slice(6)} at the latest, you cannot join open races.`
      : a.kind === 'name' ? 'Your name is not allowed in open races. Choose another one to join.' : a.kind === 'warn' ? `A warning from the admins. Reason: ${w}. The next time may mean a ban.` : a.kind === 'remove' ? `An admin has removed you from this room. Reason: ${w}.` : a.kind === 'lifted' ? 'Your appeal was accepted. The decision against you has been lifted.' : '';
  }
  // [/read]
  const TITLE = { ban: 'Banned from open races', mute: 'Messages are off', hold: 'Open races are closed to you for now', name: 'Choose another name', warn: 'Warning', remove: 'Removed from the room', lifted: 'Lifted' };

  // ---------- who is who in a room ----------
  // The server gives everybody a handle for the one room. The host is told them as people come in, and tells the others
  const open = ses => !!(ses && ses.pub && !ses.over), of = ses => ses.mod || (ses.mod = { room: '', tags: new Map(), last: new Map(), rn: 0, done: new Set(), rec: null, ev: null, seen: 0, askT: now(), notice: null, spam: new Set(), shut: false }), TAG = is.text(16, /^[a-z0-9]{4,16}$/);
  const FROM_HOST = { tags: is.row(is.any, is.text(6, /^[A-HJ-NP-Z2-9]{6}$/), is.list(0, 12, is.row(is.int(0, 99), TAG))), notice: is.row(is.any, is.int(0, NOTICE.length - 1)) };
  function tell(ses) {
    if (!ses.host || !open(ses) || !F1.NetOpen) return; const q = of(ses), L = ses.list().map(p => [p.id, F1.NetOpen.tagOf(ses, p.id)]).filter(r => TAG(r[1])), room = ses.pub.code || '', s = room + L.join(); if (!room || s === q.told) return; q.told = s; took(ses, ['tags', room, L]); ses.tellAll('mod', ['tags', room, L]);
  }
  function took(ses, m) {
    const q = of(ses); if (m[0] === 'notice') { q.notice = { text: NOTICE[m[1]], at: Date.now() }; if (F1.HUD && F1.Game && F1.Game.state === 'race' && F1.Game.net === ses.race) F1.HUD.message('NOTICE FROM THE ADMINS', 'yellow', NOTICE[m[1]].toUpperCase(), 6); changed(); return; }
    q.room = m[1]; q.tags = new Map(m[2]); for (const [id, tag] of m[2]) { const p = ses.players.get(id); q.last.set(tag, { id, tag, name: p ? p.name : (q.last.get(tag) || {}).name || '' }); } while (q.last.size > 40) q.last.delete(q.last.keys().next().value); changed();
  }
  const mine = ses => of(ses).tags.get(ses.me) || '';

  // ---------- what this machine sees of a race ----------
  // Bumps: every machine hears of each one from the two whose cars it was (js/netsim.js imp). Who drove into whom is read
  // here, from how the two stood on the road and moved just before. Then the wrong way, standing on the road, messages.
  class Rec {
    constructor(ses, o) { const n = o.cars.length; this.o = o; this.ses = ses; this.n = n; this.at = -1e9; this.k = 0; this.t = new Float64Array(P.ring); this.s = new Float64Array(P.ring * n); this.d = new Float32Array(P.ring * n); this.hits = []; this.slow = []; this.says = []; this.way = new Float64Array(n); this.halt = new Float64Array(n); this.names = Object.assign({}, o.names); this.tags = {}; const q = of(ses); for (const c in o.who) this.tags[c] = q.tags.get(o.who[c]) || ''; }
    look(race) {
      const t = now(); if (t - this.at < P.every || !race || race.cars.length !== this.n) return; this.at = t; const k = this.k++ % P.ring, T1 = race.time; this.t[k] = T1;
      const last = this.k > 1 ? (k + P.ring - 1) % P.ring : k, dt = T1 - this.t[last];
      for (let i = 0; i < this.n; i++) {
        const c = race.cars[i], a = k * this.n + i; this.s[a] = c.dist; this.d[a] = c.loc.d; if (this.o.who[i] == null || !race.green || !(dt > 0) || dt > 1 || c.finished || c.retired || c.inPit) { this.way[i] = this.halt[i] = 0; continue; }
        const v = (c.dist - this.s[last * this.n + i]) / dt; this.way[i] = v < -3 && v > -120 && c.speed > 3 ? this.way[i] + dt : 0; this.halt[i] = c.speed < 1.5 && T1 - (race.startTime || 0) > 8 && Math.abs(c.loc.d) < race.track.hwA[c.loc.i] ? this.halt[i] + dt : 0;
        this.note(i, 'w', this.way[i], P.way, T1); this.note(i, 's', this.halt[i], P.stand, T1);
      }
    }
    note(i, what, long, from, t) { if (long < from) return; const at = t - long, l = this.slow.find(s => s[1] === i && s[3] === what && Math.abs(s[0] - at) < 1); if (l) l[2] = long; else if (this.slow.length < P.slow) this.slow.push([at, i, long, what]); }
    // [imp, whose word, the other car, from step, to step, momentum x, y]
    bump(race, e) {
      if (!Array.isArray(e) || e[0] !== 'imp' || !int(e[1]) || !int(e[2]) || !race || !race.cars[e[1]] || !race.cars[e[2]] || this.o.who[e[1]] == null && this.o.who[e[2]] == null) return;
      const t = e[3] / HZ, v = Math.hypot(e[5], e[6]) / P.mass; if (!(v >= 0.8)) return; const lo = Math.min(e[1], e[2]), hi = Math.max(e[1], e[2]), was = this.hits.find(h => h[1] === lo && h[2] === hi && Math.abs(h[0] - t) < 0.6);
      if (was) { was[3] = Math.max(was[3], Math.min(99, v)); return; } const [who, share] = this.blame(lo, hi, t, race.track.L), c = race.cars[lo];
      this.hits.push([t, lo, hi, Math.min(99, v), Math.max(0, Math.min(999, c.lap | 0)), share, who]); if (this.hits.length > P.hits) { let k = 0; for (let i = 1; i < this.hits.length - 5; i++) if (this.hits[i][3] < this.hits[k][3]) k = i; this.hits.splice(k, 1); }
    }
    // Which of two cars drove into the other, and its share of it in %. One behind the other: the one behind, the more the
    // faster it came. Side by side: whoever moved across the road towards the other
    blame(a, b, t, L) {
      let k1 = -1, k0 = -1; for (let i = 0; i < Math.min(this.k, P.ring); i++) { if (this.t[i] <= t && (k1 < 0 || this.t[i] > this.t[k1])) k1 = i; } if (k1 < 0) return [a, 50]; for (let i = 0; i < Math.min(this.k, P.ring); i++) if (this.t[i] <= this.t[k1] - P.before && (k0 < 0 || this.t[i] > this.t[k0])) k0 = i; if (k0 < 0) return [a, 50];
      const dt = this.t[k1] - this.t[k0], at = (A, k, c) => A[k * this.n + c], wrap = x => x - L * Math.round(x / L), ds = wrap(at(this.s, k1, b) - at(this.s, k1, a)), ds0 = wrap(at(this.s, k0, b) - at(this.s, k0, a)), dd = at(this.d, k1, b) - at(this.d, k1, a); if (Math.abs(ds0) > 80) return [a, 50];
      const wS = Math.min(1, Math.max(0, (Math.abs(ds) - 2.5) / 2)), come = (Math.abs(ds0) - Math.abs(ds)) / dt, rear = ds > 0 ? a : b, side = Math.sign(dd) || 1, va = (at(this.d, k1, a) - at(this.d, k0, a)) / dt * side, vb = -(at(this.d, k1, b) - at(this.d, k0, b)) / dt * side, pa = Math.max(0, va), pb = Math.max(0, vb);
      const byRear = (rear === a ? 1 : -1) * Math.min(1, Math.max(0, come) / 4), bySide = pa + pb > 0.4 ? (pa - pb) / (pa + pb) : 0, x = byRear * wS + bySide * (1 - wS); return [x >= 0 ? a : b, 50 + Math.round(Math.min(1, Math.abs(x)) * 50)];
    }
    // what no car of the game can do, as js/netopen.js has noticed it (nothing, if it has no such check)
    fast() { try { const L = F1.NetOpen && F1.NetOpen.fair ? F1.NetOpen.fair(this.ses) : []; return Array.isArray(L) ? L.slice(0, 20) : []; } catch (e) { console.error('netmod:', e); return []; } }
    out(race) {
      const r1 = x => Math.round(x * 10) / 10, tr = race.track, name = i => (this.o.who[i] != null ? NS.cleanName(this.names[i]) || 'Player' : (race.cars[i].driver && race.cars[i].driver.last || '').slice(0, 24));
      return { b: Net.BUILD, tr: String(tr.name || '').slice(0, 40), laps: Math.min(999, race.laps | 0), who: race.cars.map((c, i) => [i, this.tags[i] || '', name(i), Math.max(0, Math.min(20, c.pos | 0)), Math.min(999, c.lapTimes ? c.lapTimes.length : 0), c.retired ? 2 : c.finished ? 1 : 0, r1(Math.min(9999, c.bestLap || 0))]),
        hits: this.hits.map(h => [r1(h[0]), h[6], h[6] === h[1] ? h[2] : h[1], r1(h[3]), h[4], h[5]]), slow: this.slow.map(s => [r1(s[0]), s[1], r1(s[2]), s[3]]), fast: this.fast() };
    }
  }
  function start(ses, o) {
    if (!open(ses)) return; const q = of(ses), R = ses.race, rec = q.rec = o.watch ? null : new Rec(ses, o); q.rn = o.rn; q.ev = null; q.done = new Set(); if (!rec) return;
    const mail = R.mail, out = R.out, asked = R.asked, safe = f => { try { f(); } catch (e) { if (!q.fault) console.error('netmod:', e); q.fault = true; } };
    R.mail = function (m) { if (m.e) safe(() => rec.bump(R.race, m.e)); mail.call(R, m); }; R.out = function (m) { if (m.ev) for (const [, e] of m.ev) safe(() => rec.bump(R.race, e)); out.call(R, m); };
    R.asked = function (n) { asked.call(R, n); if (R.race && !R.over) safe(() => { rec.look(R.race); if (R.race.done && !q.ev) finish(ses, q, R.race); }); };
  }
  function finish(ses, q, race) { if (q.ev || !q.rec) return; q.ev = { rn: q.rn, room: q.room, tag: mine(ses), e: q.rec.out(race) }; if (!q.ev.tag) return; const E = q.ev; for (const s of P.ask) setTimeout(() => offer(E, s === P.ask[0]), s * 1000 + Math.random() * 3000); }
  // Every player's game asks after each race whether anything is wanted, so that being asked says nothing to anybody
  async function offer(E, fin) {
    if (E.sent || !await look()) return; const r = await ask('race', { t: token, room: E.room, tag: E.tag, rn: E.rn, fin: fin ? 1 : 0 }); if (Array.isArray(r.me)) told(r.me); if (r.want !== 1 || E.sent) return; E.sent = true; const a = await ask('proof', { t: token, room: E.room, tag: E.tag, rn: E.rn, ev: full(E.e) }); if (a.no === 'down') E.sent = false;
  }
  // says: the quick messages, by their number; lines: what was said in players' own words
  let says = [], lines = [];
  function full(e) {
    const quick = says.slice(-P.says).map(s => [s.t, s.tag, s.n]);
    if (flags.chat == null) return Object.assign({}, e, { says: quick });
    return Object.assign({}, e, { says: quick, chat: lines.map(s => [s.t, s.tag, s.text]) });
  }

  // ---------- messages: who sent how many ----------
  function hear(ses) {
    const q = of(ses), log = ses.play && ses.play.log; if (!log) return; const R = ses.race, race = R && R.t0 && R.race;
    for (const m of log) {
      const tag = q.tags.get(m.id);
      if (m.t <= q.seen || !tag) continue;
      const day = Date.now() / 1000 % 86400, t = Math.round((race ? race.time : day - 1e5) * 10) / 10;
      if (m.text) { // (js/netchat.js holds everybody to a pace)
        lines.push({ tag, text: m.text, t });
        if (lines.length > P.chat) lines.shift();
        continue;
      }
      says.push({ id: m.id, tag, n: m.k, at: m.t, t });
      if (says.length > 200) says.shift();
      if (m.id !== ses.me && !q.spam.has(tag) && says.filter(s => s.tag === tag && m.t - s.at < 60000).length > P.spam) {
        q.spam.add(tag);
        ses.play.mute.add(m.id);
        changed();
      }
    }
    if (log.length) q.seen = Math.max(q.seen, log[log.length - 1].t);
  }
  let timer = 0; function tick() { const ses = Net.session; if (!open(ses)) { clearInterval(timer); timer = 0; return; } tell(ses); hear(ses); again(ses); }
  // (the host asks now and then whether the admins have switched something)
  function again(ses) {
    const q = of(ses);
    if (!ses.host || now() - q.askT < P.fresh * 1000) return;
    q.askT = now();
    look(true);
  }

  // ---------- reports ----------
  let many = 0; const WORDS = { again: 'You have already reported this player in this race.', many: 'You have sent as many reports as one can in a day.', busy: 'Too many at once. Try again in a minute.', self: 'You cannot report yourself.', room: 'This player cannot be reported any more.', down: 'The report did not get through. Try again in a minute.' };
  // (who: a player's number in the session, or the handle from people() for somebody who has left)
  const tagOf = (ses, who) => (typeof who === 'string' ? (of(ses).last.has(who) ? who : '') : of(ses).tags.get(who) || '');
  function can(ses, who) { if (!open(ses)) return 'private'; const tag = tagOf(ses, who); if (!tag || !mine(ses)) return 'unknown'; if (tag === mine(ses)) return 'self'; if (of(ses).done.has(tag)) return 'done'; return many > Date.now() ? 'many' : ''; }
  async function report(ses, who, n) {
    const w = can(ses, who); if (w) return { ok: false, text: { done: WORDS.again, many: WORDS.many, self: WORDS.self, private: 'Reports are for open races. In a private room the host can remove a player.' }[w] || WORDS.room }; if (!reasons().some(r => r.n === n)) return { ok: false, text: WORDS.down };
    const q = of(ses), tag = tagOf(ses, who), R = ses.race, e = q.ev ? q.ev.e : q.rec && R && R.race ? q.rec.out(R.race) : { b: Net.BUILD, tr: '', laps: 0, who: [], hits: [], slow: [] }; q.done.add(tag); changed();
    const r = await look() ? await ask('report', { t: token, room: q.room, tag: mine(ses), about: tag, why: n, rn: q.rn, saw: (q.last.get(tag) || {}).name || '', ev: full(e) }) : { no: 'down' };
    if (r.ok) { if (q.ev) q.ev.sent = true; return { ok: true, text: 'Thank you. An admin will look at it, together with what the game has recorded.' }; }
    if (r.no === 'many') many = Date.now() + 36e5; if (r.no !== 'again') q.done.delete(tag); changed(); return { ok: false, text: WORDS[r.no] || WORDS.down };
  }
  function people(ses) { if (!open(ses)) return []; const q = of(ses), L = new Map(); if (q.rec) for (const c in q.rec.o.who) { const tag = q.rec.tags[c]; if (tag) L.set(tag, q.rec.names[c]); } for (const [id, tag] of q.tags) { const p = ses.players.get(id); L.set(tag, p ? p.name : L.get(tag) || ''); } L.delete(mine(ses)); return [...L].map(([tag, name]) => { const id = [...q.tags].find(x => x[1] === tag); return { id: id ? id[0] : null, tag, name: NS.cleanName(name) || 'Player', can: can(ses, tag) }; }); }

  Net.plug('mod', { host: m => fits(FROM_HOST, m), take(ses, m, p) { if (!p && open(ses)) took(ses, m); }, enter: ses => tell(ses), start, back() { changed(); }, end(ses) { const q = ses.mod; if (q && q.ev && !q.ev.sent) offer(q.ev, false); says = []; lines = []; } });
  Net.on(ses => { if (open(ses) && !timer) timer = setInterval(tick, 250); });

  F1.NetMod = {
    P, reasons, APPEAL, Rec, read, on(f) { listeners.add(f); return () => listeners.delete(f); }, look, can, report, people,
    // the id that goes along to the open races (js/netopen.js asks for it before it connects)
    identity: async () => (await look() ? token : ''),
    mine: () => me.filter(a => a.kind === 'warn' || a.kind === 'lifted' || !a.until || a.until > Date.now()).map(a => ({ act: a.act, no: a.no, kind: a.kind, title: TITLE[a.kind], text: read(a), until: a.until, say: NS.cleanName ? a.say.replace(/[\p{C}]/gu, ' ') : a.say, appeal: a.appeal, answer: a.answer.replace(/[\p{C}]/gu, ' ') })),
    async appeal(act, words) { const w = String(words || '').replace(/[\p{C}]+/gu, ' ').trim().slice(0, APPEAL); if (w.length < 3) return { ok: false, text: 'Write a sentence or two first.' }; const r = await look() ? await ask('appeal', { t: token, act, words: w }) : { no: 'down' }; if (Array.isArray(r.me)) told(r.me); return r.ok ? { ok: true, text: 'Sent. The answer will appear here.' } : { ok: false, text: { again: 'You have already written about this. The answer will appear here.', none: 'This decision is over.' }[r.no] || 'It did not get through. Try again in a minute.' }; },
    seen(act) { me = me.filter(a => a.act !== act); changed(); look().then(ok => ok && ask('seen', { t: token, act })); },
    news: () => Object.assign({}, flags), notice: ses => (ses && ses.mod && ses.mod.notice) || null, muted: () => open(Net.session) && me.some(a => a.kind === 'mute' && (!a.until || a.until > Date.now())),
    // (an admin's notice for the room comes to its host)
    toAll(ses, n) { if (!ses.host || !open(ses) || !NOTICE[n]) return; took(ses, ['notice', n]); ses.tellAll('mod', ['notice', n]); },
  };
  if (F1.NetOpen) F1.NetOpen.guard(F1.NetMod.identity, F1.NetMod.toAll);
})(typeof window !== 'undefined' ? window : globalThis);
