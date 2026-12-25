// Open races: the list of them, and the way into one without a code (docs/multiplayer.md, README.md).
// One Durable Object holds a sleeping WebSocket of everybody who looks at the list and of every host. A race's entry hangs
// on its host's socket (serializeAttachment) and is gone when that is: there is no table of races, nothing to ask again
// and again, and what is sent to the players costs nothing. It also carries the few messages with which a guest's browser
// and the host's find each other, so the private rooms (Room in index.js) know nothing of any of this.
//
// Strangers must not see each other's address. So all of it runs over a relay (Cloudflare's TURN), and without the two
// secrets for that the open races are off. The relay is free up to a monthly amount and has no limit of its own that would
// stop it there, so this object keeps an account of what it has handed out and stops well before (GB below).
import { DurableObject } from 'cloudflare:workers';
import { address, mayEnter, flags } from './gate.js';

const CODE = /^[A-HJ-NP-Z2-9]{6}$/, KEY = /^[a-z0-9]{16,40}$/, TAG = /^[a-z0-9]{4,16}$/, SDP = /^slip-[\w-]{60,700}$/;
// the circuits of an open race: the game's own and generated ones, which every copy of the game builds from the id
const TRACK = /^(gen-\d{1,9}|gen2-[a-z]{2,12}-[a-z0-9-]{3,60})$/;
const KINDS = ['race', 'attack', 'knockout'], MODES = ['arcade', 'sim'];

export const LIMIT = {
  msg: 1500, burst: 24, every: 1500, // letters a message; messages at once, and ms until there is one more
  conns: 12, races: 2,               // sockets and open races at one time from one address
  opens: [30, 10e3], hosts: [4, 180e3], joins: [15, 40e3], // from one address: so many at once, ms until one more
  sockets: 4000, list: 200, max: 8,
  slow: 15000, stop: 30000,          // connections a day from which browsers wait longer, and from which there is no list
  stale: 100e3, sweep: 60e3,         // ms without a sign of life after which a host counts as gone
  grace: 90e3,                       // ms in which a host whose line broke can come back to the same race
  open: 3 * 3600e3,                  // the longest one race stays open
};
// The relay's account. A login ("credential") lasts LIFE at most, a race fits into NEED of it (js/netopen.js allows no
// longer ones), and it is renewed only for whoever is still in the race. Each is booked with all of its life at the most a
// race sends to that player (measured in a race of eight: 0.06 GB an hour to a guest, 0.25 to the host); what is left of it is
// taken off again when Cloudflare has confirmed that it is void.
export const RELAY = { LIFE: 50 * 60, GUEST: 0.1, HOST: 0.35, GB: 600, day: 1500 };

const int = (x, lo, hi) => Number.isInteger(x) && x >= lo && x <= hi, day = t => new Date(t).toISOString().slice(0, 10);
// (entered by hand in the dashboard: a space or a line break that came along when they were pasted is no part of them)
const plain = v => String(v || '').replace(/\s+/g, ''), keyId = env => plain(env.TURN_KEY_ID), keyToken = env => plain(env.TURN_KEY_API_TOKEN);
export const isOn = env => !!(keyId(env) && keyToken(env)) && plain(env.OPEN_RACES).toLowerCase() !== 'off';

// what a host says of its race, item by item: null if anything is not as it should be. There is no text of anybody's in it
export function entry(e) {
  if (!e || typeof e !== 'object' || typeof e.track !== 'string' || !TRACK.test(e.track) || !MODES.includes(e.mode) || !KINDS.includes(e.kind)) return null;
  if (!int(e.laps, 0, 50) || !int(e.mins, 0, 20) || !int(e.field, 2, 20) || !int(e.n, 1, LIMIT.max) || !['lobby', 'race'].includes(e.st) || !int(e.left, -1, 100)) return null;
  return { track: e.track, mode: e.mode, kind: e.kind, laps: e.laps, mins: e.mins, field: e.field, n: e.n, st: e.st, left: e.left, late: e.late === true };
}

// ---------- the Worker's side: /open ----------
let shut = 0; // (until when this copy of the Worker need not ask: the day's limit is reached)
function turnAway(why, more) {
  const [client, server] = Object.values(new WebSocketPair());
  server.accept(); server.send(JSON.stringify(Object.assign({ t: 'no', why }, more))); server.close(4000, why);
  return new Response(null, { status: 101, webSocket: client });
}
export async function openRoute(request, env) {
  if (!isOn(env)) return turnAway('off');
  if (shut > Date.now()) return turnAway('busy', { again: Math.ceil((shut - Date.now()) / 1000) });
  const q = new URL(request.url).searchParams, v = q.get('v') || '', id = q.get('id') || '';
  if (!/^[\w.-]{1,40}$/.test(v) || id.length > 600) return turnAway('bad');
  // (what the object may believe about this visitor is written here, over whatever was sent)
  const h = new Headers(request.headers), cf = request.cf || {}, near = [cf.latitude, cf.longitude].map(x => Math.round(+x));
  h.set('x-slip-addr', await address(env, request)); h.set('x-slip-near', near.every(Number.isFinite) ? near.join() : '');
  const r = await env.OPEN.getByName('open').fetch(new Request(request, { headers: h })), s = +r.headers.get('x-slip-shut'); if (s) shut = Math.min(s, Date.now() + 600e3);
  return r;
}

// ---------- the object ----------
export class Open extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong'));
    this.ctx.storage.sql.exec('CREATE TABLE IF NOT EXISTS away (code TEXT PRIMARY KEY, till INTEGER, race TEXT)');
    // (after a sleep: who is hosting is read off the sockets)
    this.races = new Map(); this.rate = new Map(); this.busy = new Set();
    for (const ws of this.ctx.getWebSockets()) { const a = ws.deserializeAttachment(); if (a && a.race) this.races.set(a.race.code, ws); }
    this.count = this.ctx.storage.kv.get('count') || {};
  }
  // so many at once and one more every so often, for each address. In memory only: a flood keeps the object awake
  may(what, addr, [n, every]) {
    const k = what + addr, t = Date.now(); let b = this.rate.get(k); if (!b) { if (this.rate.size > 5000) this.rate.clear(); this.rate.set(k, b = { n, t }); }
    b.n = Math.min(n, b.n + (t - b.t) / every); b.t = t; if (b.n < 1) return false; b.n--; return true;
  }
  // the day's connections and logins, the month's gigabytes
  tally(o) {
    const d = day(Date.now()), c = this.count; if (c.d !== d) { c.d = d; c.n = c.c = 0; } if (c.m !== d.slice(0, 7)) { c.m = d.slice(0, 7); c.gb = 0; }
    if (o) { c.n += o.n || 0; c.c += o.c || 0; c.gb = Math.max(0, c.gb + (o.gb || 0)); this.ctx.storage.kv.put('count', c); } return c;
  }
  get slow() { return this.tally().n >= (+this.env.SLOW || LIMIT.slow); }

  async fetch(request) {
    const q = new URL(request.url).searchParams, addr = request.headers.get('x-slip-addr'), now = Date.now(), stop = +this.env.STOP || LIMIT.stop;
    if (this.tally().n >= stop) { const next = Date.parse(day(now) + 'T00:00:00Z') + 864e5, r = turnAway('busy', { again: Math.ceil((next - now) / 1000) }); return new Response(null, { status: 101, webSocket: r.webSocket, headers: { 'x-slip-shut': String(next) } }); }
    if (!this.may('o', addr, LIMIT.opens) || this.ctx.getWebSockets(addr).length >= LIMIT.conns) return turnAway('many', { again: 60 });
    if (this.ctx.getWebSockets().length >= LIMIT.sockets) return turnAway('busy', { again: 120 });
    const f = await flags(this.env); if (!f.open) return turnAway('off');
    this.tally({ n: 1 }); this.sweep();
    const [client, server] = Object.values(new WebSocketPair()), near = request.headers.get('x-slip-near');
    this.ctx.acceptWebSocket(server, [addr]);
    const a = { v: q.get('v'), id: q.get('id') || '', addr, at: now, near: near ? near.split(',').map(Number) : null, n: LIMIT.burst, t: now }; server.serializeAttachment(a);
    server.send(JSON.stringify({ t: 'ok', quick: !!f.quick, again: this.slow ? 60 : 3, list: this.list(a) }));
    await this.watchOver();
    return new Response(null, { status: 101, webSocket: client });
  }

  // ----- the list -----
  // one race as one visitor sees it. ms: about how long the way to the host and back is, from the distance alone
  // (rounded, so that it says little about where the host lives)
  show(r, a) {
    let ms = null; if (r.near && a.near) { const R = Math.PI / 180, [p, l] = r.near, [q, m] = a.near, s = Math.sin((q - p) * R / 2) ** 2 + Math.cos(p * R) * Math.cos(q * R) * Math.sin((m - l) * R / 2) ** 2; ms = 20 + Math.round(12742 * Math.asin(Math.min(1, Math.sqrt(s))) / 70 / 20) * 20; }
    return Object.assign({ code: r.code, by: r.name, mark: r.mark, since: r.since, ms }, r.e);
  }
  // the races for one version of the game, those one can still get into first
  list(a) { const L = []; for (const ws of this.races.values()) { const b = ws.deserializeAttachment(); if (b.v === a.v && b.race) L.push(b.race); } return L.sort((x, y) => (x.e.st === 'race') - (y.e.st === 'race') || (x.e.n >= LIMIT.max) - (y.e.n >= LIMIT.max) || y.e.n - x.e.n || x.since - y.since).slice(0, LIMIT.list).map(r => this.show(r, a)); }
  // to everybody with the same version: a race that is new or has changed (r), or one that is gone (code)
  tell(v, r, code) {
    const by = new Map(); for (const ws of this.ctx.getWebSockets()) {
      const a = ws.deserializeAttachment(); if (!a || a.v !== v || ws.readyState !== 1) continue; if (!r) { ws.send(JSON.stringify({ t: 'gone', code })); continue; }
      const o = this.show(r, a), k = o.ms; if (!by.has(k)) by.set(k, JSON.stringify({ t: 'race', race: o })); ws.send(by.get(k));
    }
  }

  // ----- messages -----
  async webSocketMessage(ws, text) {
    const a = ws.deserializeAttachment(), t = Date.now(); if (!a || a.old) return;
    a.n = Math.min(LIMIT.burst, a.n + (t - a.t) / LIMIT.every) - 1; a.t = t; ws.serializeAttachment(a);
    if (typeof text !== 'string' || text.length > LIMIT.msg || a.n < 0) return ws.close(1008, 'too much');
    let m; try { m = JSON.parse(text); } catch { m = null; } if (!m || typeof m !== 'object') return ws.close(1008, 'not understood');
    const no = (why, more) => ws.send(JSON.stringify(Object.assign({ t: 'no', of: m.t, why }, more)));
    if (m.t === 'host' || m.t === 'join' || m.t === 'renew') { // (one of these at a time for each visitor: they ask others and wait for the answer)
      if (this.busy.has(ws)) return no('wait'); this.busy.add(ws); try { await this['on_' + m.t](ws, m, no); } catch (e) { console.error(e); no('server'); } finally { this.busy.delete(ws); } return;
    }
    const r = a.race; if (m.t === 'answer') return this.pass(ws, a, m); if (!r) return;
    if (m.t === 'set') { const e = entry(m.e); if (!e) return no('bad'); r.e = e; this.prune(r, m.in); ws.serializeAttachment(a); this.tell(a.v, r); } else if (m.t === 'offer') await this.offer(ws, m);
    else if (m.t === 'no' && typeof m.to === 'string') { const g = this.guest(m.to, r.code); if (g) this.done(g, { t: 'no', of: 'join', why: m.why === 'racing' ? 'racing' : m.why === 'full' ? 'full' : 'closed' }); this.forget(r, m.to); ws.serializeAttachment(a); } else if (m.t === 'out' && typeof m.tag === 'string') { this.out(r, m.tag); ws.serializeAttachment(a); } else if (m.t === 'shut') await this.end(ws, a);
  }
  // somebody announces a race, or comes back to theirs after their line broke (the same code and key)
  async on_host(ws, m, no) {
    const a = ws.deserializeAttachment(), e = entry(m.e); if (!e || !CODE.test(m.code) || !KEY.test(m.key) || typeof m.name !== 'string') return no('bad'); if (a.race) return no('twice');
    let was = null; const there = this.races.get(m.code), kept = this.ctx.storage.sql.exec('SELECT race FROM away WHERE code = ?', m.code).toArray()[0];
    if (there) { const b = there.deserializeAttachment(); if (b.race.key !== m.key) return no('taken'); was = b.race; } else if (kept) { was = JSON.parse(kept.race); if (was.key !== m.key) return no('taken'); }
    if (!was) { let n = 0; for (const h of this.races.values()) if (h.deserializeAttachment().addr === a.addr) n++; if (n >= LIMIT.races || !this.may('h', a.addr, LIMIT.hosts)) return no('many'); }
    const g = await mayEnter(this.env, a.addr, { token: a.id, kind: 'host', room: m.code, name: m.name, v: a.v }); if (!g.ok) return no(g.why, { until: g.until, no: g.no, reason: g.reason });
    let ice = null; const r = was || { code: m.code, key: m.key, since: Date.now(), near: a.near, people: [], out: [], logins: {} };
    // (one that comes back has its logins still)
    if (!was) { ice = await this.login(r, 'host'); if (!ice) return no(this.relayWhy('host'), a.v.startsWith('check-') ? this.relaySays() : {}); }
    if (ws.readyState !== 1) { if (!was) await this.revoke(r); return; } if (!there && this.races.has(m.code)) return no('taken');
    const old = this.races.get(m.code); if (old && old !== ws) { const b = old.deserializeAttachment(); b.old = true; b.race = null; old.serializeAttachment(b); old.close(4001, 'replaced'); }
    if (kept) this.ctx.storage.sql.exec('DELETE FROM away WHERE code = ?', m.code);
    r.tag = g.tag; r.mark = g.mark; r.name = g.name; r.e = e; a.race = r; const b = ws.deserializeAttachment(); a.n = b.n; a.t = b.t; ws.serializeAttachment(a); this.races.set(r.code, ws);
    ws.send(JSON.stringify({ t: 'host', code: r.code, tag: r.tag, mark: r.mark, name: r.name, ice, life: ice ? RELAY.LIFE : 0, open: Math.round((r.since + LIMIT.open - Date.now()) / 1000) })); this.tell(a.v, r); await this.watchOver();
  }
  // somebody wants to come in: the host is asked, and answers with an offer or a no
  async on_join(ws, m, no) {
    const a = ws.deserializeAttachment(); if (!CODE.test(m.code) || typeof m.name !== 'string') return no('bad'); if (a.race) return no('twice'); if (!this.may('j', a.addr, LIMIT.joins)) return no('many', { again: 40 });
    const h = this.races.get(m.code), b = h && h.deserializeAttachment(), r = b && b.race; if (!r || b.v !== a.v) return no('none'); if (r.e.n >= LIMIT.max) return no('full'); if (r.e.st === 'race' && !r.e.late) return no('racing');
    const g = await mayEnter(this.env, a.addr, { token: a.id, kind: 'join', room: m.code, name: m.name, v: a.v }); if (!g.ok) return no(g.why, { until: g.until, no: g.no, reason: g.reason });
    const c = h.deserializeAttachment(); if (!c || !c.race || h.readyState !== 1) return no('none'); if (c.race.out.includes(g.mark) || c.race.out.includes(g.tag) || a.addr.split(' ').some(x => x && c.race.out.includes(x))) return no('removed');
    if (ws.readyState !== 1) return; const d = ws.deserializeAttachment(); d.join = { code: m.code, tag: g.tag, mark: g.mark, name: g.name }; ws.serializeAttachment(d);
    h.send(JSON.stringify({ t: 'join', from: g.tag, mark: g.mark, name: g.name }));
  }
  guest(tag, code) { return this.ctx.getWebSockets().find(g => { const a = g.deserializeAttachment(); return a && a.join && a.join.tag === tag && a.join.code === code; }) || null; }
  done(g, m) { g.send(JSON.stringify(m)); const a = g.deserializeAttachment(); a.join = null; g.serializeAttachment(a); }
  // the host's offer, to the one guest it is for, and with the first one the guest's own login for the relay
  async offer(ws, m) {
    if (typeof m.to !== 'string' || !TAG.test(m.to) || !SDP.test(m.code)) return; const a = ws.deserializeAttachment(), r = a.race, g = this.guest(m.to, r.code); if (!g) return; const j = g.deserializeAttachment().join, had = j.in; let ice = null;
    if (!had) {
      j.in = true; const b = g.deserializeAttachment(); b.join = j; g.serializeAttachment(b);
      const L = {}; const box = { logins: L }; ice = await this.login(box, j.tag); if (!ice) return this.done(g, { t: 'no', of: 'join', why: this.relayWhy() });
      // (the host may be gone by now, or have said more meanwhile)
      const c = ws.deserializeAttachment(); if (!c || !c.race) return this.revoke(box); if (c.race.logins[j.tag]) await this.revoke(c.race, j.tag); const d = ws.deserializeAttachment(); if (!d || !d.race) return this.revoke(box);
      Object.assign(d.race.logins, L); d.race.people = d.race.people.filter(p => p.tag !== j.tag).concat({ tag: j.tag, mark: j.mark, name: j.name, home: g.deserializeAttachment().addr.split(' ')[0], at: Date.now() }).slice(-LIMIT.max * 2); ws.serializeAttachment(d);
    }
    if (g.readyState === 1) g.send(JSON.stringify({ t: 'offer', to: j.tag, mark: j.mark, code: m.code, ice, life: ice ? RELAY.LIFE : 0 }));
  }
  pass(ws, a, m) { const h = a.join && a.join.in && SDP.test(m.code) && this.races.get(a.join.code); if (h) h.send(JSON.stringify({ t: 'answer', from: a.join.tag, code: m.code })); }
  // who is still in the race, as its host says; the others' logins end
  prune(r, tags) { if (!Array.isArray(tags) || tags.length > 24) return; const t = Date.now(); for (const p of r.people.slice()) if (t - p.at > 20e3 && !tags.includes(p.tag)) this.forget(r, p.tag); }
  forget(r, tag) { r.people = r.people.filter(p => p.tag !== tag); if (r.logins[tag]) { const box = { logins: { [tag]: r.logins[tag] } }; delete r.logins[tag]; this.ctx.waitUntil(this.revoke(box)); } }
  // (by browser and, for this one race, by address: a browser's key is quickly made new)
  out(r, tag) { const p = r.people.find(p => p.tag === tag); for (const x of [tag, p && p.mark, p && p.home]) if (x && !r.out.includes(x)) r.out.push(x); r.out = r.out.slice(-90); this.forget(r, tag); }

  // ----- the relay's logins -----
  relayWhy(tag) { const c = this.tally(); return c.gb + this.cost(tag) > (+this.env.RELAY_GB || RELAY.GB) ? 'spent' : c.c >= (+this.env.RELAY_DAY || RELAY.day) ? 'busy' : 'relay'; }
  // (for a check of the set-up, never for the game: what the relay answered last, and whether the two secrets look like what they
  // should be, a key's id and a key's secret. Nothing of either is told)
  relaySays() { return { said: this.said || 0, id: /^[0-9a-f]{32}$/.test(keyId(this.env)), secret: /^(k1[\w-]{40,}|[0-9a-f]{64})$/.test(keyToken(this.env)) }; }
  cost(tag) { return RELAY.LIFE / 3600 * (tag === 'host' ? RELAY.HOST : RELAY.GUEST); }
  turn(path, body) { return fetch(`${this.env.TURN_URL || 'https://rtc.live.cloudflare.com'}/v1/turn/keys/${keyId(this.env)}/credentials/${path}`, { method: 'POST', headers: { Authorization: 'Bearer ' + keyToken(this.env), 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(5000) }); }
  // a login for one person in race r: what their browser needs for it, or null. Booked before it is asked for
  async login(r, tag) {
    const c = this.tally(), gb = this.cost(tag); if (c.gb + gb > (+this.env.RELAY_GB || RELAY.GB) || c.c >= (+this.env.RELAY_DAY || RELAY.day)) return null;
    this.tally({ c: 1, gb }); let L = null; try { this.said = 0; const q = await this.turn('generate-ice-servers', { ttl: RELAY.LIFE }); this.said = q.status; if (q.status === 201 || q.ok) L = (await q.json()).iceServers; else console.error('relay', q.status, await q.text().then(s => s.slice(0, 200))); } catch (e) { console.error('relay', String(e)); }
    const s = Array.isArray(L) && L.find(s => s && typeof s.username === 'string' && typeof s.credential === 'string' && s.username.length <= 200 && s.credential.length <= 200); if (!s) { this.tally({ gb: -gb }); return null; }
    // (three ways to the relay are enough: more of them only make the browser slower. The usual one, one for networks that let nothing but web pages through, one between)
    const urls = [].concat(s.urls).filter(u => /^turns?:[\w.-]+:\d+\?transport=(udp|tcp)$/.test(u)), want = [/^turn:.*:3478\?transport=udp$/, /^turn:.*:3478\?transport=tcp$/, /^turns:.*:443\?/], out = want.map(w => urls.find(u => w.test(u))).filter(Boolean);
    r.logins[tag] = { u: s.username, till: Date.now() + RELAY.LIFE * 1000, gb: gb / RELAY.LIFE }; return { urls: out.length ? out : urls.slice(0, 3), username: s.username, credential: s.credential };
  }
  // logins that nobody needs any more are made void, one person's or all; only then what is left of them is free again
  async revoke(r, tag) {
    const L = Object.entries(r.logins).filter(([k]) => tag == null || k === tag); for (const [k] of L) delete r.logins[k];
    await Promise.all(L.map(async ([, x]) => { const left = (x.till - Date.now()) / 1000; if (left < 1) return; try { const q = await this.turn(encodeURIComponent(x.u) + '/revoke'); if (q.ok) this.tally({ gb: -x.gb * left }); } catch (e) { console.error('relay', String(e)); } }));
  }
  // The host asks for new ones before a race that the old ones would not last for: for itself and for whoever is in it.
  // They go to the host, who hands each player theirs. The old ones hold until all have changed over ("renewed")
  async on_renew(ws, m, no) {
    const a = ws.deserializeAttachment(); if (!a.race) return; if (Date.now() > a.race.since + LIMIT.open) return no('old'); if (m.done === true) { const r = a.race, x = r.past || []; r.past = []; ws.serializeAttachment(a); await this.revoke({ logins: Object.fromEntries(x.map((v, k) => [k, v])) }); return; }
    if (!this.may('r', a.addr + a.race.code, [2, 600e3])) return no('many'); const tags = ['host', ...a.race.people.map(p => p.tag)].slice(0, LIMIT.max), box = { logins: {} }, ice = {};
    await Promise.all(tags.map(async t => { ice[t] = await this.login(box, t); })); if (tags.some(t => !ice[t])) { await this.revoke(box); return no(this.relayWhy('host')); }
    const b = ws.deserializeAttachment(); if (!b || !b.race) return this.revoke(box); const r = b.race; r.past = (r.past || []).concat(Object.entries(r.logins).filter(([k]) => tags.includes(k)).map(([, v]) => v)).slice(-16); Object.assign(r.logins, box.logins); ws.serializeAttachment(b);
    for (const t of tags) ws.send(JSON.stringify({ t: 'renew', tag: t === 'host' ? r.tag : t, ice: ice[t], life: RELAY.LIFE }));
  }

  // ----- the end of a race, and hosts that vanish -----
  // (ws: the host's; why: said to it, when it is not the host who ends it)
  async end(ws, a, why) { const r = a.race; if (!r) return; a.race = null; ws.serializeAttachment(a); if (this.races.get(r.code) === ws) this.races.delete(r.code); this.gone(a.v, r); if (why && ws.readyState === 1) ws.send(JSON.stringify({ t: 'closed', why })); await this.void(r); }
  gone(v, r) { this.tell(v, null, r.code); for (const g of this.ctx.getWebSockets()) { const a = g.deserializeAttachment(); if (a && a.join && a.join.code === r.code) this.done(g, { t: 'no', of: 'join', why: 'none' }); } }
  void(r) { const L = Object.assign({}, r.logins); (r.past || []).forEach((v, k) => { L['past' + k] = v; }); return this.revoke({ logins: L }); }
  async webSocketClose(ws, code) {
    try { if (code >= 1000 && code < 5000 && ![1004, 1005, 1006, 1015].includes(code)) ws.close(code); else ws.close(); } catch { /* closed */ }
    this.lost(ws); await this.watchOver();
  }
  webSocketError(ws) { return this.webSocketClose(ws); }
  // a host whose line broke: out of the list at once, but the race may be running, and its logins hold a little longer
  lost(ws) { const a = ws.deserializeAttachment(), r = a && a.race; if (!r || a.old) return; a.race = null; a.old = true; ws.serializeAttachment(a); if (this.races.get(r.code) === ws) this.races.delete(r.code); this.ctx.storage.sql.exec('INSERT OR REPLACE INTO away (code, till, race) VALUES (?, ?, ?)', r.code, Date.now() + LIMIT.grace, JSON.stringify(r)); this.gone(a.v, r); }
  // hosts that have not been heard of (their "ping" is answered while this object sleeps, and the time of it is kept)
  sweep() { const t = Date.now(); for (const ws of [...this.races.values()]) { const a = ws.deserializeAttachment(), p = this.ctx.getWebSocketAutoResponseTimestamp(ws); if (t - Math.max(a.at, a.t, p ? +p : 0) > (+this.env.STALE || LIMIT.stale)) { this.lost(ws); try { ws.close(4002, 'silent'); } catch { /* closed */ } } } }
  // (one alarm a minute, and only while there is a race to watch over)
  async watchOver() { const away = this.ctx.storage.sql.exec('SELECT COUNT(*) AS n FROM away').one().n; if ((this.races.size || away) && !await this.ctx.storage.getAlarm()) await this.ctx.storage.setAlarm(Date.now() + (+this.env.SWEEP || LIMIT.sweep)); }
  async alarm() {
    this.sweep(); const t = Date.now(); for (const x of this.ctx.storage.sql.exec('SELECT code, race FROM away WHERE till < ?', t).toArray()) { this.ctx.storage.sql.exec('DELETE FROM away WHERE code = ?', x.code); await this.void(JSON.parse(x.race)); }
    for (const ws of [...this.races.values()]) { const a = ws.deserializeAttachment(); if (a.race && t > a.race.since + LIMIT.open + 3600e3) await this.end(ws, a, 'old'); }
    await this.watchOver();
  }

  // ----- for the moderation (mod.js) -----
  rooms() { return [...this.races.values()].map(ws => { const r = ws.deserializeAttachment().race; return { code: r.code, track: r.e.track, kind: r.e.kind, max: LIMIT.max, state: r.e.st === 'race' ? 'racing' : 'lobby', since: r.since, people: [{ tag: r.tag, name: r.name, host: true }, ...r.people.map(p => ({ tag: p.tag, name: p.name, host: false }))] }; }); }
  async close(code, why) { const ws = this.races.get(code); if (!ws) return false; const a = ws.deserializeAttachment(); await this.end(ws, a, String(why || '').slice(0, 40)); return true; }
  async remove(code, tag, why) { const ws = this.races.get(code); if (!ws) return false; const a = ws.deserializeAttachment(), r = a.race; if (r.tag === tag) return this.close(code, why); this.out(r, tag); ws.serializeAttachment(a); ws.send(JSON.stringify({ t: 'remove', tag, why: String(why || '').slice(0, 40) })); return true; }
  notice(code, n) { const ws = this.races.get(code); if (!ws) return false; ws.send(JSON.stringify({ t: 'notice', n })); return true; }
  usage() { return Object.assign({ sockets: this.ctx.getWebSockets().length, races: this.races.size, limit: +this.env.RELAY_GB || RELAY.GB }, this.tally()); }
}
const it = env => env.OPEN.getByName('open');
export const listRooms = env => it(env).rooms(), closeRoom = (env, code, why) => it(env).close(code, why), removePlayer = (env, code, tag, why) => it(env).remove(code, tag, why), noticeRoom = (env, code, n) => it(env).notice(code, n), openUsage = env => it(env).usage();

