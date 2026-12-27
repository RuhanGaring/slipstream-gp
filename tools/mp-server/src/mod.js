// Moderation of the open races: who somebody is (as far as that can be told without accounts), reports, warnings, bans and
// appeals, and the admin site under /admin. docs/moderation.md says what it does and what it cannot do.
//
// One Durable Object, Mod, keeps everything (SQLite). It is asked by the directory of open races (mayEnter, nameOk, flags,
// address), by players' games (/mod/...) and by the admin site (/admin/api/...). Private rooms never touch it. If it cannot
// be reached, mayEnter says no: open races close, private ones go on.
import { DurableObject } from 'cloudflare:workers';
import { who, way } from './modlogin.js';
import * as github from './modgithub.js';
import { live } from './live.js';
import { WHY, HARD, clean, words, plain, blocked, proof, overlay, agree } from './modcheck.js';
import PAGE from '../admin/index.html';
import CSS from '../admin/app.css';
import APP from '../admin/app.client.js';
import FONT from '../admin/font.woff2';

const MIN = 60e3, HOUR = 60 * MIN, DAY = 24 * HOUR, BODY = 15000;
const mod = env => env.MOD.getByName('main');

// ---------- for the directory of open races ----------
// (from: a Request, or what address() returned for it)
export async function mayEnter(env, from, o) {
  try { return await mod(env).enter(typeof from === 'string' ? { addr: from } : { ip: ipOf(from) }, o || {}); } catch (e) { console.error('mod.enter', e && e.message); return { ok: false, why: 'down' }; }
}
export async function nameOk(env, name) { try { return await mod(env).nameOk(name); } catch (e) { return { ok: false, name: '', why: 'down' }; } }
export async function flags(env) { try { return await mod(env).flags(); } catch (e) { return { open: false, quick: false, maint: '', news: '', min: '', down: true }; } }
export async function address(env, request) { try { return await mod(env).address(ipOf(request)); } catch (e) { return ''; } }
const ipOf = r => r.headers.get('CF-Connecting-IP') || '';

// ---------- the Worker's side ----------
const HEAD = { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer', 'X-Robots-Tag': 'noindex' };
const SAFE = Object.assign({
  'Content-Security-Policy': "default-src 'none'; script-src 'self'; style-src 'self'; font-src 'self'; connect-src 'self'; img-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'; require-trusted-types-for 'script'",
  'X-Frame-Options': 'DENY', 'Cross-Origin-Opener-Policy': 'same-origin', 'Cross-Origin-Resource-Policy': 'same-origin', 'Strict-Transport-Security': 'max-age=31536000', 'Permissions-Policy': 'camera=(), microphone=(), geolocation=(), payment=()',
}, HEAD);
const reply = (o, status, head) => new Response(JSON.stringify(o), { status: status || 200, headers: Object.assign({ 'Content-Type': 'application/json; charset=utf-8' }, head || SAFE) });
const text = (t, status, head) => new Response(t, { status, headers: Object.assign({ 'Content-Type': 'text/plain; charset=utf-8' }, head || SAFE) });
// a body of a size we allow, however long it claims to be; undefined: too long or not JSON
async function read(request, max) {
  if (+request.headers.get('Content-Length') > max || !request.body) return undefined;
  const parts = []; let n = 0; for await (const c of request.body) { n += c.byteLength; if (n > max) return undefined; parts.push(c); }
  const all = new Uint8Array(n); n = 0; for (const c of parts) { all.set(c, n); n += c.byteLength; }
  try { const o = JSON.parse(new TextDecoder().decode(all)); return o && typeof o === 'object' && !Array.isArray(o) ? o : undefined; } catch (e) { return undefined; }
}

export async function modRoute(request, env, ctx) {
  const url = new URL(request.url), path = url.pathname;
  if (path.startsWith('/mod/')) return player(request, env, path.slice(5));
  if (path === '/admin' || path.startsWith('/admin/')) return admin(request, env, url, path.slice(7));
  return null;
}

// what a player's game asks. Sent as plain text, so that the browser does not ask for leave first (one request, not two)
const ASKS = ['hello', 'race', 'proof', 'report', 'appeal', 'seen'];
async function player(request, env, what) {
  const from = request.headers.get('Origin') || '', ok = String(env.ORIGINS || '').split(',').map(s => s.trim()).includes(from); if (!ok) return text('not from here', 403, HEAD);
  const head = Object.assign({ 'Access-Control-Allow-Origin': from, Vary: 'Origin' }, HEAD);
  if (request.method !== 'POST') return text('POST is expected here', 405, head); if (!ASKS.includes(what)) return text('no such thing', 404, head);
  const o = await read(request, BODY); if (!o) return reply({ no: 'bad' }, 400, head);
  let r; try { r = await mod(env).ask(what, o, ipOf(request)); } catch (e) { console.error('mod.' + what, e && e.message); return reply({ no: 'down' }, 503, head); }
  if (r.out) await carryOut(env, r.out);
  return reply(r.o, r.s || 200, head);
}

// what was decided about somebody who is in a room now
async function carryOut(env, out) {
  for (const x of out) try { if (x.f === 'remove') await live.removePlayer(env, x.room, x.tag, x.why); else if (x.f === 'close') await live.closeRoom(env, x.room, x.why); else if (x.f === 'notice') await live.noticeRoom(env, x.room, x.n); } catch (e) { console.error('mod.out', x.f, e && e.message); return false; }
  return true;
}

const FILES = { '': [PAGE, 'text/html; charset=utf-8'], 'app.css': [CSS, 'text/css; charset=utf-8'], 'app.js': [APP, 'text/javascript; charset=utf-8'], 'font.woff2': [FONT, 'font/woff2'] };
async function admin(request, env, url, path) {
  // (one address only: a preview of the Worker has another, and Access may not stand before that one)
  if (url.host !== env.ADMIN_HOST) return text('not here', 404);
  if (url.protocol !== 'https:' && !/^127\.0\.0\.1(:\d+)?$/.test(url.host)) return request.method === 'GET' ? new Response(null, { status: 308, headers: { Location: `https://${url.host}/admin` } }) : text('https is expected here', 403);
  const W = way(env, url.host), its = W && W.by === 'github' ? await github.route(request, W.S, url, path, (row, mail, name, until) => mod(env).letIn(row, mail, name, until)) : null; if (its) return its;
  let me; try { me = await who(request, W, row => mod(env).known(row)); } catch (e) { console.error('mod.known', e && e.message); return reply({ no: 'down' }, 503); }
  if (!me) return W && W.by === 'github' && !path.startsWith('api/') ? github.closed() : text('Closed. This page opens only after signing in.', 403);
  const write = request.method === 'POST';
  if (!write && request.method !== 'GET') return text('GET or POST', 405);
  if (!path.startsWith('api/')) {
    const f = FILES[path]; if (write || !f) return text('no such page', write ? 405 : 404);
    return new Response(f[0], { headers: Object.assign({}, SAFE, { 'Content-Type': f[1] }) });
  }
  // A write must come from this very page: another site can neither set the header nor send JSON without being asked first
  let o = Object.fromEntries(url.searchParams);
  if (write) {
    if (request.headers.get('Origin') !== url.origin || request.headers.get('Sec-Fetch-Site') !== 'same-origin' || request.headers.get('X-Slip') !== '1' || !/^application\/json\b/.test(request.headers.get('Content-Type') || '')) return reply({ no: 'origin' }, 403);
    o = await read(request, BODY); if (!o) return reply({ no: 'bad' }, 400);
  } else if (!['same-origin', 'none'].includes(request.headers.get('Sec-Fetch-Site') || 'none')) return reply({ no: 'origin' }, 403);
  const what = path.slice(4); let r;
  // signing out (with Access that is done at Access: /cdn-cgi/access/logout)
  if (what === 'out' && write) {
    if (me.by !== 'github') return reply({ no: 'none' }, 404);
    try { await mod(env).letOut(me.row, me.mail, o.all === true); } catch (e) { return reply({ no: 'down' }, 503); }
    return reply({ ok: 1 }, 200, Object.assign({}, SAFE, { 'Set-Cookie': github.OUT }));
  }
  try {
    // (the rooms as they are now, for whoever asks about them)
    if (!write && (what === 'today' || what === 'rooms' || what === 'player') || write && (what === 'close' || what === 'notice' || what === 'remove')) o.rooms = await live.listRooms(env).catch(() => null);
    if (!write && what === 'today') o.usage = await live.usage(env).catch(() => null);
    r = await mod(env).desk(me, write, what, o);
  } catch (e) { console.error('mod.desk', what, e && e.message); return reply({ no: 'down' }, 503); }
  if (r.out && !await carryOut(env, r.out)) r.o.late = true;
  if (r.file) return new Response(r.file.body, { headers: Object.assign({}, SAFE, { 'Content-Type': r.file.type, 'Content-Disposition': `attachment; filename="${r.file.name}"` }) });
  return reply(r.o, r.s);
}

// ---------- the object ----------
const LETTERS = 'abcdefghijkmnpqrstuvwxyz23456789', NUMBER = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const some = (n, L) => { const a = new Uint8Array(n); crypto.getRandomValues(a); return [...a].map(v => L[v & 31]).join(''); };
const ID = /^[a-z0-9]{10}$/, TAG = /^[a-z0-9]{8}$/, ROOM = /^[A-HJ-NP-Z2-9]{6}$/, CASE = /^[A-HJ-NP-Z2-9]{5}$/, KEY = /^[a-z0-9]{26,64}$/;
const int = (x, a, b) => Number.isInteger(x) && x >= a && x <= b, day = t => new Date(t).toISOString().slice(0, 10), obj = s => { try { return JSON.parse(s); } catch (e) { return null; } };
const SEV = [0, 1.2, 1.2, 0.8, 0.6, 1, 1]; // how much a report of each kind weighs
const KEEP = { proof: 30, closed: 30, entry: 2, player: 90, log: 365 }; // days
const FREE = { req: 1e5, rw: 1e5, rr: 5e6, bytes: 5e9 }; // Cloudflare's free plan, a day (Durable Objects), and in all
const SALT = 7 * DAY; // an address hash can be told again for one to two of these
const LENGTHS = { hour: HOUR, day: DAY, week: 7 * DAY, month: 30 * DAY, ever: 0 };
const DEF = { open: true, quick: true, chat: true, maint: '', news: '', min: '', block: ['admin', 'moderator', 'slipstream'], hold: 3, perDay: 10, fresh: 40 };
// what each role may do. A moderator cannot ban for good, change the controls, delete a person or let anybody in
const MOD = ['today', 'reports', 'case', 'players', 'player', 'rooms', 'bans', 'appeals', 'log', 'act', 'undo', 'end', 'appeal', 'note', 'remove', 'close', 'notice'], OWNER = [...MOD, 'controls', 'set', 'try', 'admins', 'erase', 'export'];

export class Mod extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env); this.sql = ctx.storage.sql; this.use = { req: 0, rr: 0, rw: 0 }; this.rate = new Map(); this.keys = new Map();
    ctx.blockConcurrencyWhile(async () => {
      this.sql.exec(`CREATE TABLE IF NOT EXISTS kv (k TEXT PRIMARY KEY, v TEXT) WITHOUT ROWID`);
      if (this.kv('schema') !== '1') {
        this.sql.exec(`
          CREATE TABLE players (id TEXT PRIMARY KEY, name TEXT, first INT, last INT, races INT DEFAULT 0, room TEXT, tag TEXT, made INT DEFAULT 0, good INT DEFAULT 0, bad INT DEFAULT 0, got INT DEFAULT 0, today INT DEFAULT 0, forced TEXT DEFAULT '') WITHOUT ROWID;
          CREATE TABLE names (id TEXT, name TEXT, plain TEXT, last INT, PRIMARY KEY (id, name)) WITHOUT ROWID;
          CREATE TABLE links (addr TEXT, id TEXT, last INT, PRIMARY KEY (addr, id)) WITHOUT ROWID;
          CREATE INDEX links_id ON links (id);
          CREATE TABLE entries (room TEXT, tag TEXT, id TEXT, name TEXT, host INT, rn INT, t INT, PRIMARY KEY (room, tag)) WITHOUT ROWID;
          CREATE TABLE cases (no TEXT PRIMARY KEY, id TEXT, name TEXT, open INT, t0 INT, t1 INT, score REAL, outcome TEXT, admin TEXT, why INT) WITHOUT ROWID;
          CREATE INDEX cases_open ON cases (open, score);
          CREATE INDEX cases_id ON cases (id);
          CREATE TABLE reports (n INTEGER PRIMARY KEY, no TEXT, by TEXT, about TEXT, why INT, room TEXT, rn INT, t INT, trust REAL, addr TEXT, agree TEXT, name TEXT, saw TEXT, UNIQUE (room, rn, about, by));
          CREATE INDEX reports_no ON reports (no);
          CREATE TABLE proofs (room TEXT, rn INT, by TEXT, host INT, t INT, data TEXT, PRIMARY KEY (room, rn, by)) WITHOUT ROWID;
          CREATE TABLE acts (n INTEGER PRIMARY KEY, no TEXT, id TEXT, kind TEXT, why INT, t INT, until INT, say TEXT, admin TEXT, ended INT DEFAULT 0, seen INT DEFAULT 0, addr TEXT, addrUntil INT DEFAULT 0);
          CREATE INDEX acts_id ON acts (id);
          CREATE INDEX acts_addr ON acts (addr) WHERE addr IS NOT NULL;
          CREATE TABLE appeals (n INTEGER PRIMARY KEY, act INT UNIQUE, no TEXT, id TEXT, t INT, words TEXT, open INT, answer TEXT, admin TEXT, t1 INT);
          CREATE INDEX appeals_open ON appeals (open, t);
          CREATE TABLE notes (n INTEGER PRIMARY KEY, id TEXT, t INT, admin TEXT, words TEXT);
          CREATE INDEX notes_id ON notes (id);
          CREATE TABLE log (n INTEGER PRIMARY KEY, t INT, admin TEXT, what TEXT, id TEXT, no TEXT, say TEXT, undo TEXT);
          CREATE TABLE admins (mail TEXT PRIMARY KEY, name TEXT, role TEXT, first INT, last INT) WITHOUT ROWID;
          CREATE TABLE sessions (h TEXT PRIMARY KEY, mail TEXT, name TEXT, t INT, until INT) WITHOUT ROWID;
          CREATE TABLE days (day TEXT PRIMARY KEY, races INT DEFAULT 0, joins INT DEFAULT 0, players INT DEFAULT 0, r1 INT DEFAULT 0, r2 INT DEFAULT 0, r3 INT DEFAULT 0, r4 INT DEFAULT 0, r5 INT DEFAULT 0, req INT DEFAULT 0, rr INT DEFAULT 0, rw INT DEFAULT 0) WITHOUT ROWID;
        `);
        const hex = () => { const a = new Uint8Array(32); crypto.getRandomValues(a); return [...a].map(v => v.toString(16).padStart(2, '0')).join(''); };
        this.put('secret', hex()); this.put('salts', JSON.stringify([{ n: 1, t: Date.now(), s: hex() }])); this.put('schema', '1');
      }
      // (reports for a reason that came later, chat. Under a mark of its own: the server before this one goes on working with it)
      if (this.kv('r6') !== '1') {
        this.sql.exec('ALTER TABLE days ADD COLUMN r6 INT DEFAULT 0');
        this.put('r6', '1');
      }
      this.secret = this.kv('secret'); this.salts = JSON.parse(this.kv('salts')); this.set = Object.assign({}, DEF, obj(this.kv('set')));
      if (await ctx.storage.getAlarm() == null) await ctx.storage.setAlarm(Date.now() + DAY / 2);
    });
  }
  kv(k) { const r = this.sql.exec('SELECT v FROM kv WHERE k = ?', k).toArray(); return r.length ? r[0].v : null; }
  put(k, v) { this.q('INSERT INTO kv VALUES (?1, ?2) ON CONFLICT (k) DO UPDATE SET v = ?2', k, v); }
  // every question to the storage, and what it costs of the day's allowance
  q(s, ...a) { const c = this.sql.exec(s, ...a), r = c.toArray(); this.use.rr += c.rowsRead; this.use.rw += c.rowsWritten; return r; }
  one(s, ...a) { return this.q(s, ...a)[0] || null; }
  count(what, n = 1) { const d = day(Date.now()), u = this.use; this.q(`INSERT INTO days (day) VALUES (?) ON CONFLICT DO NOTHING`, d); this.q(`UPDATE days SET ${what} = ${what} + ?, req = req + ?, rr = rr + ?, rw = rw + ? WHERE day = ?`, n, u.req, u.rr, u.rw, d); this.use = { req: 0, rr: 0, rw: 0 }; }

  // ----- signs, hashes -----
  async mac(key, t, n) {
    let k = this.keys.get(key); if (!k) { k = await crypto.subtle.importKey('raw', new TextEncoder().encode(key), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']); if (this.keys.size > 8) this.keys.clear(); this.keys.set(key, k); }
    return [...new Uint8Array(await crypto.subtle.sign('HMAC', k, new TextEncoder().encode(t)))].slice(0, n).map(v => LETTERS[v & 31]).join('');
  }
  // the salts: a new one every week, and the last one kept beside it, so that a hash made just before the change is still known
  async salt() {
    const t = Date.now(), S = this.salts; if (t - S[S.length - 1].t < SALT) return S;
    const a = new Uint8Array(32); crypto.getRandomValues(a); S.push({ n: S[S.length - 1].n + 1, t, s: [...a].map(v => v.toString(16).padStart(2, '0')).join('') });
    this.salts = S.filter(s => t - s.t < 2 * SALT).slice(-2); this.put('salts', JSON.stringify(this.salts)); return this.salts;
  }
  // An address under every salt that lives: 'number.hash', the newest first, with a space between. Of an IPv6 address the
  // first half, which is one household's
  async address(ip) {
    if (!ip) return ''; let a = ip.toLowerCase();
    if (a.includes(':')) { const [l, r] = a.split('::'), L = l ? l.split(':') : [], R = r ? r.split(':') : []; if (r !== undefined) while (L.length + R.length < 8) L.push('0'); a = L.concat(R).slice(0, 4).map(x => x.replace(/^0+(?=.)/, '')).join(':'); }
    return (await Promise.all((await this.salt()).map(async s => s.n + '.' + await this.mac(s.s, 'addr|' + a, 16)))).reverse().join(' ');
  }
  async token(id) { const e = Math.floor(Date.now() / DAY) + 8; return `${id}.${e}.${await this.mac(this.secret, `token|${id}|${e}`, 24)}`; }
  async idOf(t) {
    if (typeof t !== 'string' || t.length > 60) return ''; const p = t.split('.'); if (p.length !== 3 || !ID.test(p[0]) || !/^\d{5}$/.test(p[1]) || p[1] * DAY < Date.now()) return '';
    const s = await this.mac(this.secret, `token|${p[0]}|${p[1]}`, 24); let d = s.length ^ p[2].length; for (let i = 0; i < s.length; i++) d |= s.charCodeAt(i) ^ p[2].charCodeAt(i); return d ? '' : p[0];
  }
  // so many calls at once from one side and so many a second: in memory only
  may(who, most, perS) {
    const t = Date.now(); let b = this.rate.get(who); if (!b) { if (this.rate.size > 5000) this.rate.clear(); this.rate.set(who, b = { n: most, t }); }
    b.n = Math.min(most, b.n + Math.max(0, t - b.t) / 1000 * perS); b.t = t; if (b.n < 1) return false; b.n--; return true;
  }

  // ----- the door of the open races -----
  flags() { const s = this.set; return { open: s.open, quick: s.quick, chat: s.chat, maint: s.maint, news: s.news, min: s.min }; }
  nameOk(name) { const n = clean(name); return n && !blocked(n, this.set.block) && live.nameFine(n) ? { ok: true, name: n } : { ok: false, name: n, why: 'name' }; }
  acts(id) { const t = Date.now(); return this.q('SELECT * FROM acts WHERE id = ? AND ended = 0', id).filter(a => !a.until || a.until > t); }
  shut(a, why) { return { ok: false, why, until: a.until, no: a.no, reason: a.why }; }
  async enter(from, o) {
    this.use.req++; const s = this.set, t = Date.now(), host = o.kind === 'host';
    const addr = from.addr != null ? String(from.addr) : await this.address(from.ip); if (!this.may('e' + addr, 60, 0.5)) return { ok: false, why: 'busy' };
    if (s.maint) return { ok: false, why: 'maintenance' }; if (!s.open || o.kind === 'quick' && !s.quick) return { ok: false, why: 'off' };
    if (s.min && !(/^\d{12}$/.test(o.v) && o.v >= s.min)) return { ok: false, why: 'version' };
    const id = await this.idOf(o.token); if (!id) return { ok: false, why: 'id' }; if (!ROOM.test(o.room)) return { ok: false, why: 'room' };
    const A = this.acts(id), of = k => A.find(a => a.kind === k); if (of('ban')) return this.shut(of('ban'), 'banned'); if (of('hold')) return this.shut(of('hold'), 'held');
    const hs = addr ? addr.split(' ') : []; for (const h of hs) { const b = this.one(`SELECT * FROM acts WHERE addr = ? AND kind = 'ban' AND ended = 0 AND addrUntil > ?`, h, t); if (b) return Object.assign(this.shut(b, 'banned'), { until: b.addrUntil }); }
    const nm = this.nameOk(o.name); if (!nm.ok) return { ok: false, why: 'name' };
    let p = this.one('SELECT * FROM players WHERE id = ?', id); if (p && p.forced && plain(p.forced) === plain(nm.name)) return Object.assign(this.shut(of('name') || { until: 0, no: '', why: 3 }, 'rename'));
    // (so many new players a day from one address; a school has many, a flood of made up ones has more)
    if (!p && hs.length && this.one('SELECT count(*) n FROM links WHERE addr = ? AND last > ?', hs[0], t - DAY).n >= s.fresh) return { ok: false, why: 'busy' };
    const tag = some(8, LETTERS), mark = await this.mac(this.secret, 'mark|' + id, 10), isNew = !p || day(p.last) !== day(t);
    if (p) { this.q('UPDATE players SET name = ?, last = ?, room = ?, tag = ? WHERE id = ?', nm.name, t, o.room, tag, id); if (p.forced) { this.q(`UPDATE players SET forced = '' WHERE id = ?`, id); const f = of('name'); if (f) this.q('UPDATE acts SET ended = ? WHERE n = ?', t, f.n); } }
    else this.q('INSERT INTO players (id, name, first, last, room, tag) VALUES (?, ?, ?, ?, ?, ?)', id, nm.name, t, t, o.room, tag);
    if (!p || p.name !== nm.name || isNew) this.q('INSERT INTO names VALUES (?1, ?2, ?3, ?4) ON CONFLICT (id, name) DO UPDATE SET last = ?4', id, nm.name, plain(nm.name), t);
    if (hs.length && !this.one('SELECT 1 FROM links WHERE addr = ? AND id = ? AND last > ?', hs[0], id, t - DAY / 2)) this.q('INSERT INTO links VALUES (?1, ?2, ?3) ON CONFLICT (addr, id) DO UPDATE SET last = ?3', hs[0], id, t);
    this.q('INSERT INTO entries VALUES (?, ?, ?, ?, ?, 0, ?)', o.room, tag, id, nm.name, host ? 1 : 0, t);
    if (isNew) this.count('players'); this.count('joins');
    return { ok: true, tag, mark, name: nm.name, mute: !!of('mute') };
  }

  // ----- what players' games ask -----
  async ask(what, o, ip) {
    this.use.req++; const addr = await this.address(ip); if (!this.may('p' + addr, 60, 1)) return { s: 429, o: { no: 'busy' } };
    if (what === 'hello') {
      if (typeof o.k !== 'string' || !KEY.test(o.k)) return { s: 400, o: { no: 'bad' } };
      const id = await this.mac(this.secret, 'id|' + o.k, 10); return { o: { t: await this.token(id), flags: this.flags(), me: this.mine(id) } };
    }
    const id = await this.idOf(o.t); if (!id) return { s: 401, o: { no: 'id' } }; const t = Date.now();
    if (what === 'seen') { if (!int(o.act, 1, 1e12)) return { s: 400, o: { no: 'bad' } }; this.q('UPDATE acts SET seen = 1 WHERE n = ? AND id = ?', o.act, id); return { o: { ok: 1 } }; }
    if (what === 'appeal') {
      const w = words(o.words, 300); if (!int(o.act, 1, 1e12) || w.length < 3) return { s: 400, o: { no: 'bad' } };
      const a = this.acts(id).find(a => a.n === o.act && a.kind !== 'warn'); if (!a) return { s: 404, o: { no: 'none' } }; if (this.one('SELECT 1 FROM appeals WHERE act = ?', a.n)) return { s: 409, o: { no: 'again' } };
      this.q('INSERT INTO appeals (act, no, id, t, words, open) VALUES (?, ?, ?, ?, ?, 1)', a.n, a.no, id, t, w); return { o: { ok: 1, me: this.mine(id) } };
    }
    // from here on: about a race of a room, and only by somebody who is known to have been in it
    if (typeof o.room !== 'string' || !ROOM.test(o.room) || typeof o.tag !== 'string' || !TAG.test(o.tag) || !int(o.rn, 0, 255)) return { s: 400, o: { no: 'bad' } };
    const E = this.one('SELECT * FROM entries WHERE room = ? AND tag = ?', o.room, o.tag); if (!E || E.id !== id) return { s: 403, o: { no: 'room' } };
    if (what === 'race') {
      if (o.fin === 1 && o.rn > E.rn) { this.q('UPDATE entries SET rn = ? WHERE room = ? AND tag = ?', o.rn, o.room, o.tag); this.q('UPDATE players SET races = races + 1 WHERE id = ?', id); if (E.host) this.count('races'); }
      return { o: { want: this.wants(o.room, o.rn, id) ? 1 : 0, me: this.mine(id) } };
    }
    if (what === 'proof') {
      if (!this.wants(o.room, o.rn, id)) return { o: { ok: 0 } }; const d = proof(o.ev, this.tags(o.room)); if (!d) return { s: 400, o: { no: 'bad' } };
      this.keepProof(o.room, o.rn, E, d); for (const c of this.q('SELECT DISTINCT no FROM reports WHERE room = ? AND rn = ?', o.room, o.rn)) this.weigh(c.no, o); return { o: { ok: 1 } };
    }
    return this.report(o, id, E, addr.split(' ')[0] || '');
  }
  wants(room, rn, id) { return !!this.one('SELECT 1 FROM reports WHERE room = ? AND rn = ? LIMIT 1', room, rn) && !this.one('SELECT 1 FROM proofs WHERE room = ? AND rn = ? AND by = ?', room, rn, id); }
  tags(room) { return new Map(this.q('SELECT tag, id FROM entries WHERE room = ?', room).map(r => [r.tag, r.id])); }
  keepProof(room, rn, E, d) { this.q('INSERT INTO proofs VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT DO NOTHING', room, rn, E.id, E.host, Date.now(), JSON.stringify(d)); }
  report(o, id, E, addr) {
    const t = Date.now(), s = this.set; if (typeof o.about !== 'string' || !TAG.test(o.about) || !int(o.why, 1, 6)) return { s: 400, o: { no: 'bad' } };
    const X = this.one('SELECT * FROM entries WHERE room = ? AND tag = ?', o.room, o.about); if (!X) return { s: 404, o: { no: 'room' } }; if (X.id === id) return { s: 400, o: { no: 'self' } };
    if (this.one('SELECT 1 FROM reports WHERE room = ? AND rn = ? AND about = ? AND by = ?', o.room, o.rn, X.id, id)) return { s: 409, o: { no: 'again' } };
    const R = this.one('SELECT * FROM players WHERE id = ?', id); let td = R.today; if (Math.floor(td / 1000) !== Math.floor(t / DAY)) td = Math.floor(t / DAY) * 1000; if (td % 1000 >= s.perDay) return { s: 429, o: { no: 'many' } };
    let ev = null; if (o.ev != null) { ev = proof(o.ev, this.tags(o.room)); if (!ev) return { s: 400, o: { no: 'bad' } }; }
    let c = this.one('SELECT * FROM cases WHERE open = 1 AND id = ?', X.id); if (!c) c = this.newCase(X.id, X.name, 1, o.why);
    this.q(`INSERT INTO reports (no, by, about, why, room, rn, t, trust, addr, agree, name, saw) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, '', ?, ?)`, c.no, id, X.id, o.why, o.room, o.rn, t, (R.good + 2) / (R.good + R.bad * 1.5 + 2), addr, X.name, plain(clean(o.saw)).startsWith(plain(X.name)) ? '' : clean(o.saw));
    this.q('UPDATE players SET made = made + 1, today = ? WHERE id = ?', td + 1, id); this.q('UPDATE players SET got = got + 1 WHERE id = ?', X.id); if (ev && !this.one('SELECT 1 FROM proofs WHERE room = ? AND rn = ? AND by = ?', o.room, o.rn, id)) this.keepProof(o.room, o.rn, E, ev);
    this.count('r' + o.why); this.weigh(c.no, o);
    // several people who have nothing to do with one another, within a day: out of the open races until somebody has looked, a day at most
    const out = []; if (s.hold && !this.acts(X.id).some(a => a.kind === 'ban' || a.kind === 'hold')) {
      const L = this.q('SELECT by, addr, trust FROM reports WHERE no = ? AND t > ?', c.no, t - DAY), got = this.apart(L); if (got.length >= s.hold && got.reduce((n, r) => n + r.trust, 0) >= s.hold * 0.6) { this.q(`INSERT INTO acts (no, id, kind, why, t, until, say, admin) VALUES (?, ?, 'hold', ?, ?, ?, '', '')`, c.no, X.id, o.why, t, t + DAY); this.note('', 'hold', X.id, c.no, got.length + ' reporters within a day'); const w = this.where(X.id); if (w) out.push(Object.assign(w, { f: 'remove', why: 'held' })); }
    }
    return { o: { ok: 1 }, out };
  }
  // one of each person, and one of each address: a reporter with five browsers is one
  apart(L) { const ids = new Set(), ad = new Set(); return L.filter(r => { if (ids.has(r.by) || r.addr && ad.has(r.addr)) return false; ids.add(r.by); if (r.addr) ad.add(r.addr); return true; }); }
  newCase(id, name, open, why) { let no; do no = some(5, NUMBER); while (this.one('SELECT 1 FROM cases WHERE no = ?', no)); const t = Date.now(), c = { no, id, name, open, t0: t, t1: open ? 0 : t, score: 0 }; this.q(`INSERT INTO cases VALUES (?, ?, ?, ?, ?, ?, 0, '', '', ?)`, no, id, name, open, t, c.t1, why); return c; }
  races(no, one) { const M = new Map(); for (const r of one ? [one] : this.q('SELECT DISTINCT room, rn FROM reports WHERE no = ?', no)) M.set(r.room + r.rn, { room: r.room, rn: r.rn, P: this.q('SELECT by, host, t, data FROM proofs WHERE room = ? AND rn = ?', r.room, r.rn).map(p => Object.assign(p, { data: JSON.parse(p.data) })) }); return M; }
  // How much a case weighs: each independent reporter by how often they were right, by what they say, and by whether the
  // others' records bear it out; more for somebody who has been warned or banned before
  // (one: { room, rn }, the race something new has come in about. What the records of the others say is known already)
  weigh(no, one) {
    const c = this.one('SELECT * FROM cases WHERE no = ?', no), L = this.q('SELECT * FROM reports WHERE no = ? ORDER BY t', no), M = this.races(no, one), seen = new Set(), ad = new Set(); let n = 0; if (!c) return;
    for (const r of L) {
      r.now = r.why === 3 ? (blocked(r.name, this.set.block) ? 'yes' : '') : M.has(r.room + r.rn) ? agree(M.get(r.room + r.rn).P, r.by, r.about, r.why) : r.agree; if (r.now !== r.agree) this.q('UPDATE reports SET agree = ? WHERE n = ?', r.now, r.n);
      n += r.trust * SEV[r.why] * (r.now === 'yes' ? 1.6 : r.now === 'no' ? 0.3 : 1) * (seen.has(r.by) || r.addr && ad.has(r.addr) ? 0.3 : 1); seen.add(r.by); if (r.addr) ad.add(r.addr);
    }
    const H = this.one(`SELECT coalesce(sum(CASE kind WHEN 'ban' THEN 0.5 WHEN 'warn' THEN 0.2 WHEN 'mute' THEN 0.2 ELSE 0 END), 0) h FROM acts WHERE id = ? AND t > ? AND ended >= 0`, c.id, Date.now() - 90 * DAY).h;
    n = Math.round(n * (1 + Math.min(1, H)) * 100) / 100; if (n !== c.score) this.q('UPDATE cases SET score = ? WHERE no = ?', n, no);
  }
  where(id) { const p = this.one('SELECT room, tag, last FROM players WHERE id = ?', id); return p && p.room && Date.now() - p.last < 3 * HOUR ? { room: p.room, tag: p.tag } : null; }
  // what a player is told about themselves
  mine(id) {
    const t = Date.now(), A = this.q('SELECT a.*, p.open popen, p.answer FROM acts a LEFT JOIN appeals p ON p.act = a.n WHERE a.id = ?', id), out = [];
    for (const a of A) {
      const on = !a.ended && (!a.until || a.until > t); if (a.kind === 'warn' ? a.seen || a.ended : !on && !(a.ended > 0 && a.answer && !a.seen)) continue;
      out.push({ act: a.n, no: a.no, kind: on || a.kind === 'warn' ? a.kind : 'lifted', why: a.why, t: a.t, until: a.until, say: a.say, appeal: a.popen == null ? (a.kind === 'warn' || !on ? '' : 'may') : a.popen ? 'open' : 'answered', answer: a.answer || '' });
    }
    return out;
  }

  // ----- the admin site -----
  note(admin, what, id, no, say, undo) { return this.one('INSERT INTO log (t, admin, what, id, no, say, undo) VALUES (?, ?, ?, ?, ?, ?, ?) RETURNING n', Date.now(), admin, what, id || '', no || '', say || '', undo ? JSON.stringify(undo) : null).n; }
  // sign-ins with GitHub (modgithub.js): the hash of what is in the browser's cookie, whose it is, until when
  letIn(h, mail, name, until) {
    const t = Date.now(); this.q('DELETE FROM sessions WHERE until < ?', t); this.q('INSERT INTO sessions VALUES (?, ?, ?, ?, ?)', h, mail, name, t, until);
    this.q('DELETE FROM sessions WHERE mail = ?1 AND h NOT IN (SELECT h FROM sessions WHERE mail = ?1 ORDER BY t DESC LIMIT 10)', mail); const A = this.one('SELECT name FROM admins WHERE mail = ?', mail); this.note(A ? A.name : name, 'sign in');
  }
  known(h) { this.use.req++; return this.one('SELECT mail, name FROM sessions WHERE h = ? AND until > ?', h, Date.now()); }
  letOut(h, mail, all) { if (all) this.q('DELETE FROM sessions WHERE mail = ?', mail); else this.q('DELETE FROM sessions WHERE h = ?', h); }
  async desk(me, write, what, o) {
    this.use.req++; const no = (s, w) => ({ s, o: { no: w } }), t = Date.now();
    let A = this.one('SELECT * FROM admins WHERE mail = ?', me.mail);
    // Access: the first person through the door is the owner; whoever comes after them waits until the owner lets them in.
    // GitHub: the owner is whose number stands first in the settings (me.owner), whoever came first. The two ways do not
    // count each other's people, so that a change from one to the other locks nobody out
    if (!A) { const first = me.by === 'github' ? me.owner : !this.one(`SELECT 1 FROM admins WHERE mail NOT LIKE 'github %' LIMIT 1`); if (!first && this.one('SELECT count(*) n FROM admins').n >= 50) return no(403, 'role'); let nm = words(me.name || me.mail.split('@')[0], 24) || 'admin'; for (let k = 2; this.one('SELECT 1 FROM admins WHERE name = ?', nm); k++) nm = nm.replace(/ \d+$/, '') + ' ' + k; A = { mail: me.mail, name: nm, role: first ? 'owner' : 'waiting', first: t, last: t }; this.q('INSERT INTO admins VALUES (?, ?, ?, ?, ?)', A.mail, A.name, A.role, t, t); this.note(A.name, first ? 'owner' : 'waiting', '', '', ''); }
    else if (me.owner && A.role !== 'owner') { A.role = 'owner'; this.q(`UPDATE admins SET role = 'owner', last = ? WHERE mail = ?`, t, A.mail); this.note(A.name, 'owner'); }
    else if (t - A.last > HOUR) this.q('UPDATE admins SET last = ? WHERE mail = ?', t, A.mail);
    if (what === 'me' && !write) return { o: { name: A.name, role: A.role, mail: A.mail, by: me.by, why: WHY } };
    const can = A.role === 'owner' ? OWNER : A.role === 'moderator' ? MOD : []; if (!can.includes(what)) return no(403, 'role');
    if (!this.may('w' + A.mail, write ? 60 : 240, write ? 1 : 4)) return no(429, 'busy');
    const f = (write ? this.writes : this.reads)[what]; if (!f) return no(404, 'none');
    try { return f.call(this, o, A) || no(400, 'bad'); } catch (e) { if (e instanceof Bad) return no(e.s, e.message); throw e; }
  }
}

class Bad extends Error { constructor(why, s) { super(why); this.s = s || 400; } }
const need = (ok, why, s) => { if (!ok) throw new Bad(why || 'bad', s); };
const page = o => { const n = +o.from || 0; return int(n, 0, 1e6) ? n : 0; }, SOME = 40;

Mod.prototype.reads = {
  today(o) {
    const d = day(Date.now()), T = this.one('SELECT * FROM days WHERE day = ?', d) || {}, M = this.one(`SELECT coalesce(sum(races), 0) races, coalesce(sum(joins), 0) joins, coalesce(sum(r1), 0) r1, coalesce(sum(r2), 0) r2, coalesce(sum(r3), 0) r3, coalesce(sum(r4), 0) r4, coalesce(sum(r5), 0) r5, coalesce(sum(r6), 0) r6 FROM days WHERE day > ?`, day(Date.now() - 30 * DAY));
    const n = k => this.one(`SELECT count(*) n FROM ${k}`).n, L = o.rooms, u = this.use, s = this.set;
    return { o: {
      open: n('cases WHERE open = 1'), high: n('cases WHERE open = 1 AND score >= 3'), old: (this.one('SELECT min(t0) t FROM cases WHERE open = 1') || {}).t || 0, appeals: n('appeals WHERE open = 1'), held: n(`acts WHERE kind = 'hold' AND ended = 0 AND until > ${Date.now()}`), waiting: n(`admins WHERE role = 'waiting'`),
      top: this.queue(0, 3), rooms: L ? L.length : null, people: L ? L.reduce((k, r) => k + r.people.length, 0) : null,
      today: { races: T.races | 0, joins: T.joins | 0, players: T.players | 0 }, month: { races: M.races, joins: M.joins }, why: [M.r1, M.r2, M.r3, M.r4, M.r5, M.r6],
      free: [['req', (T.req | 0) + u.req, FREE.req], ['rw', (T.rw | 0) + u.rw, FREE.rw], ['rr', (T.rr | 0) + u.rr, FREE.rr], ['bytes', this.sql.databaseSize, FREE.bytes], ...(o.usage ? [['relay', o.usage.gb || 0, o.usage.limit]] : [])], set: { open: s.open, quick: s.quick, maint: s.maint },
    } };
  },
  reports(o) { const n = +o.n; return { o: { list: this.queue(page(o), int(n, 1, 1e6) ? Math.min(400, Math.max(SOME, n)) : SOME), all: this.one('SELECT count(*) n FROM cases WHERE open = 1').n } }; },
  case(o) {
    need(CASE.test(o.no)); const c = this.one('SELECT * FROM cases WHERE no = ?', o.no); need(c, 'none', 404);
    const R = this.q('SELECT * FROM reports WHERE no = ? ORDER BY t', c.no), M = this.races(c.no), who = new Map(); R.forEach(r => { if (!who.has(r.by)) who.set(r.by, 'Reporter ' + (who.size + 1)); });
    const people = [...who.keys()].map(id => { const p = this.one('SELECT name, made, good, bad, last FROM players WHERE id = ?', id) || {}; return { id, as: who.get(id), name: p.name || '', made: p.made | 0, good: p.good | 0, bad: p.bad | 0 }; });
    const races = [...M.values()].map(x => {
      const O = overlay(x.P), car = O.carOf(c.id), src = x.P.map(p => ({ id: p.by, as: p.by === c.id ? 'the reported player' : (who.get(p.by) || 'Player') + (p.host ? ' (host)' : ''), kind: p.by === c.id ? 'self' : who.has(p.by) ? 'reporter' : p.host ? 'host' : 'other' })), nm = k => { const w = O.who.get(k); return w ? { car: k, name: w.name, id: w.id } : { car: k, name: 'Car ' + (k + 1), id: '' }; }, first = x.P[0] && x.P[0].data;
      return { room: x.room, rn: x.rn, t: Math.max(...R.filter(r => r.room === x.room && r.rn === x.rn).map(r => r.t)), track: first ? first.tr : '', laps: first ? first.laps : 0, build: first ? first.b : '', car, src, who: [...O.who.values()].sort((a, b) => (a.place || 99) - (b.place || 99)),
        lines: O.lines.filter(l => l.k === 'say' || l.k === 'chat' ? l.id === c.id : l.a === car || l.b === car).map(l => Object.assign({}, l, l.k === 'say' || l.k === 'chat' ? {} : { a: nm(l.a), b: l.b == null ? null : nm(l.b) }, { hard: l.k === 'hit' && l.v >= HARD })) };
    }).sort((a, b) => b.t - a.t);
    return { o: { no: c.no, id: c.id, name: c.name, open: c.open, t0: c.t0, t1: c.t1, score: c.score, outcome: c.outcome, admin: c.admin, now: this.where(c.id), reports: R.map(r => ({ as: who.get(r.by), by: r.by, why: r.why, t: r.t, room: r.room, rn: r.rn, agree: r.agree, trust: r.trust, name: r.name, saw: r.saw })), apart: this.apart(R).length, people, races, player: this.brief(c.id), acts: this.actsOf(c.id, 6), next: (this.q('SELECT no FROM cases WHERE open = 1 AND no <> ? ORDER BY score DESC, t0, no LIMIT 1', c.no)[0] || {}).no || '' } };
  },
  players(o) {
    const s = words(o.q, 40); if (!s) return { o: { list: this.q('SELECT id, name, last, races, got FROM players ORDER BY last DESC LIMIT 30').map(p => this.row(p)), of: 'last' } };
    if (ID.test(s.toLowerCase())) { const p = this.one('SELECT id, name, last, races, got FROM players WHERE id = ?', s.toLowerCase()); if (p) return { o: { list: [this.row(p)], of: 'id' } }; }
    if (CASE.test(s.toUpperCase())) { const c = this.one('SELECT id FROM cases WHERE no = ?', s.toUpperCase()), p = c && this.one('SELECT id, name, last, races, got FROM players WHERE id = ?', c.id); if (p) return { o: { list: [this.row(p)], of: 'case', no: s.toUpperCase() } }; }
    const n = plain(s); if (!n) return { o: { list: [], of: 'name' } };
    return { o: { list: this.q('SELECT DISTINCT p.id, p.name, p.last, p.races, p.got FROM names n JOIN players p ON p.id = n.id WHERE instr(n.plain, ?) > 0 ORDER BY p.last DESC LIMIT 50', n).map(p => this.row(p)), of: 'name' } };
  },
  player(o) {
    need(ID.test(o.id)); const p = this.one('SELECT * FROM players WHERE id = ?', o.id); need(p, 'none', 404);
    const links = this.q('SELECT DISTINCT b.id, p.name, p.last, p.got FROM links a JOIN links b ON b.addr = a.addr AND b.id <> a.id JOIN players p ON p.id = b.id WHERE a.id = ? ORDER BY p.last DESC LIMIT 20', p.id), W = this.where(p.id), r = W && o.rooms && o.rooms.find(r => r.code === W.room && r.people.some(x => x.tag === W.tag));
    return { o: Object.assign(this.brief(p.id), { names: this.q('SELECT name, last FROM names WHERE id = ? ORDER BY last DESC LIMIT 20', p.id), acts: this.actsOf(p.id, 50), cases: this.q('SELECT no, open, t0, t1, outcome, why, score FROM cases WHERE id = ? ORDER BY t0 DESC LIMIT 30', p.id), notes: this.q('SELECT n, t, admin, words FROM notes WHERE id = ? ORDER BY t DESC LIMIT 50', p.id), links, room: r ? { code: r.code, tag: W.tag } : null }) };
  },
  rooms(o) {
    const L = o.rooms; if (!L) return { o: { list: null } }; const id = new Map(); for (const r of L.slice(0, 100)) for (const e of this.q('SELECT tag, id FROM entries WHERE room = ?', String(r.code))) id.set(r.code + e.tag, e.id);
    return { o: { list: L.map(r => ({ code: r.code, track: words(r.track, 40), state: r.state === 'racing' ? 'racing' : 'lobby', since: +r.since || 0, max: r.max | 0, kind: words(r.kind, 20), people: r.people.slice(0, 20).map(p => ({ tag: p.tag, name: clean(p.name), host: !!p.host, id: id.get(r.code + p.tag) || '' })) })) } };
  },
  bans(o) { const t = Date.now(), all = o.all === '1'; return { o: { list: this.q(`SELECT a.*, p.name FROM acts a LEFT JOIN players p ON p.id = a.id WHERE a.kind IN ('ban', 'mute', 'hold', 'name') ${all ? '' : 'AND a.ended = 0 AND (a.until = 0 OR a.until > ?1)'} ORDER BY a.t DESC LIMIT ?2 OFFSET ?3`, t, SOME, page(o)).map(a => this.act1(a)) } }; },
  appeals(o) { return { o: { list: this.q('SELECT q.n, q.act, q.no, q.id, q.t, q.words, q.open, q.answer, q.admin admin2, q.t1, a.kind, a.why, a.t ta, a.until, a.ended, a.admin, a.say, p.name FROM appeals q JOIN acts a ON a.n = q.act LEFT JOIN players p ON p.id = q.id ORDER BY q.open DESC, CASE WHEN q.open = 1 THEN q.t ELSE -q.t END LIMIT ? OFFSET ?', SOME, page(o)) } }; },
  controls() { return { o: { set: this.set, admins: this.q('SELECT mail, name, role, first, last FROM admins ORDER BY first') } }; },
  log(o) { const n = +o.before || 1e12; need(int(n, 1, 1e12)); return { o: { list: this.q('SELECT l.n, l.t, l.admin, l.what, l.id, l.no, l.say, l.undo IS NOT NULL undo, p.name FROM log l LEFT JOIN players p ON p.id = l.id WHERE l.n < ? ORDER BY l.n DESC LIMIT ?', n, SOME) } }; },
  export(o, A) {
    const L = this.q('SELECT n, t, admin, what, id, no, say FROM log ORDER BY n DESC LIMIT 20000'); this.note(A.name, 'export', '', '', '');
    // (a cell that begins with = + - @ would be run by a spreadsheet)
    const cell = v => { let s = String(v == null ? '' : v); if (/^[=+\-@\t\r]/.test(s)) s = "'" + s; return '"' + s.replace(/"/g, '""') + '"'; };
    return { file: { name: 'slipstream-log-' + day(Date.now()) + '.csv', type: 'text/csv; charset=utf-8', body: '\ufeffnumber,time (UTC),admin,action,player,case,detail\r\n' + L.map(r => [r.n, new Date(r.t).toISOString(), r.admin, r.what, r.id, r.no, r.say].map(cell).join(',')).join('\r\n') } };
  },
};
Object.assign(Mod.prototype, {
  queue(from, n) {
    return this.q('SELECT * FROM cases WHERE open = 1 ORDER BY score DESC, t0, no LIMIT ? OFFSET ?', n, from).map(c => {
      const R = this.q('SELECT by, addr, why, agree, t, trust FROM reports WHERE no = ?', c.no), k = [0, 0, 0, 0, 0, 0, 0]; for (const r of R) k[r.why]++;
      return { no: c.no, id: c.id, name: c.name, score: c.score, t0: c.t0, t: Math.max(c.t0, ...R.map(r => r.t)), n: R.length, apart: this.apart(R).length, why: k, yes: R.filter(r => r.agree === 'yes').length, not: R.filter(r => r.agree === 'no').length, weak: R.length > 0 && R.every(r => r.trust < 0.5), before: this.one(`SELECT count(*) n FROM acts WHERE id = ? AND kind IN ('ban', 'warn', 'mute') AND ended >= 0 AND no <> ?`, c.id, c.no).n, held: this.acts(c.id).some(a => a.kind === 'hold') };
    });
  },
  row(p) { const A = this.acts(p.id); return Object.assign(p, { on: A.filter(a => a.kind !== 'warn').map(a => a.kind), open: (this.one('SELECT no FROM cases WHERE id = ? AND open = 1', p.id) || {}).no || '' }); },
  brief(id) { const p = this.one('SELECT id, name, first, last, races, made, good, bad, got, forced FROM players WHERE id = ?', id); return p ? Object.assign(p, { on: this.acts(id).filter(a => a.kind !== 'warn').map(a => ({ n: a.n, kind: a.kind, until: a.until })), open: (this.one('SELECT no FROM cases WHERE id = ? AND open = 1', id) || {}).no || '' }) : { id, name: '', gone: true, on: [] }; },
  actsOf(id, n) { return this.q('SELECT * FROM acts WHERE id = ? ORDER BY t DESC LIMIT ?', id, n).map(a => this.act1(a)); },
  act1(a) { const t = Date.now(); return { n: a.n, no: a.no, id: a.id, name: a.name, kind: a.kind, why: a.why, t: a.t, until: a.until, say: a.say, admin: a.admin, ended: a.ended, net: a.addrUntil > t && !a.ended ? a.addrUntil : 0, state: a.ended < 0 ? 'undone' : a.ended ? 'ended' : a.kind === 'warn' ? (a.seen ? 'read' : 'sent') : a.until && a.until <= t ? 'over' : 'on' }; },
  // the people whose reports made a case, and whether they were right: +1 or -1
  judged(no, right, back) { const by = this.q('SELECT DISTINCT by FROM reports WHERE no = ?', no); for (const r of by) this.q(`UPDATE players SET ${right ? 'good' : 'bad'} = max(0, ${right ? 'good' : 'bad'} + ?) WHERE id = ?`, back ? -1 : 1, r.by); },
});

Mod.prototype.writes = {
  // One decision about a player, in a case or without one: { id, no?, kind, why, len?, net?, say?, fair? }
  act(o, A) {
    need(ID.test(o.id)); const p = this.one('SELECT * FROM players WHERE id = ?', o.id); need(p, 'none', 404); const t = Date.now(), kind = o.kind, say = words(o.say, 200); let c = null;
    need(['dismiss', 'warn', 'mute', 'name', 'remove', 'ban'].includes(kind)); if (o.no) { need(CASE.test(o.no)); c = this.one('SELECT * FROM cases WHERE no = ? AND id = ?', o.no, o.id); need(c, 'none', 404); need(c.open, 'closed', 409); }
    const undo = { case: c ? c.no : '', act: 0, held: [], right: null, forced: null, made: '' }, out = [];
    if (kind === 'dismiss') { need(c); if (o.fair !== true) undo.right = false; }
    else {
      need(int(o.why, 1, 6)); if (c) undo.right = true; let until = 0, net = null, netUntil = 0;
      if (kind === 'ban' || kind === 'mute') { need(Object.hasOwn(LENGTHS, o.len)); need(o.len !== 'ever' || A.role === 'owner', 'role', 403); until = o.len === 'ever' ? 0 : t + LENGTHS[o.len]; }
      if (kind === 'ban' && o.net) { need(['hour', 'day', 'week'].includes(o.net)); const l = this.one('SELECT addr FROM links WHERE id = ? ORDER BY last DESC LIMIT 1', o.id); if (l) { net = l.addr; netUntil = Math.min(t + LENGTHS[o.net], until || Infinity); } }
      if (kind === 'name') { undo.forced = p.forced; this.q('UPDATE players SET forced = name WHERE id = ?', o.id); }
      const k = c || this.newCase(o.id, p.name, 0, o.why); if (!c) { undo.made = k.no; this.q('UPDATE cases SET outcome = ?, admin = ? WHERE no = ?', kind, A.name, k.no); }
      undo.act = this.one('INSERT INTO acts (no, id, kind, why, t, until, say, admin, addr, addrUntil, seen, ended) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?) RETURNING n', k.no, o.id, kind, o.why, t, until, say, A.name, net, netUntil, kind === 'remove' ? t : 0).n;
      if (kind === 'ban' || kind === 'remove' || kind === 'name') { const w = this.where(o.id); if (w) out.push(Object.assign(w, { f: 'remove', why: kind })); }
    }
    if (c) { this.q('UPDATE cases SET open = 0, t1 = ?, outcome = ?, admin = ? WHERE no = ?', t, kind, A.name, c.no); if (undo.right != null) this.judged(c.no, undo.right); }
    for (const h of this.q(`SELECT n FROM acts WHERE id = ? AND kind = 'hold' AND ended = 0`, o.id)) { undo.held.push(h.n); this.q('UPDATE acts SET ended = ? WHERE n = ?', t, h.n); }
    const n = this.note(A.name, kind, o.id, c ? c.no : undo.made, [o.why ? WHY[o.why] : '', kind === 'ban' || kind === 'mute' ? o.len === 'ever' ? 'for good' : '1 ' + o.len : '', o.net ? 'address 1 ' + o.net : '', kind === 'dismiss' ? (o.fair === true ? 'cannot tell' : 'nothing wrong') : '', say].filter(Boolean).join(', '), undo);
    return { o: { ok: 1, undo: n, next: (this.q('SELECT no FROM cases WHERE open = 1 ORDER BY score DESC, t0, no LIMIT 1')[0] || {}).no || '' }, out };
  },
  undo(o, A) {
    need(int(o.n, 1, 1e12)); const l = this.one('SELECT * FROM log WHERE n = ?', o.n), u = l && obj(l.undo); need(u, 'none', 404); need(A.role === 'owner' || l.admin === A.name, 'role', 403);
    if (u.case) { const c = this.one('SELECT id FROM cases WHERE no = ?', u.case); need(!this.one('SELECT 1 FROM cases WHERE id = ? AND open = 1', c.id), 'newer', 409); this.q(`UPDATE cases SET open = 1, t1 = 0, outcome = '', admin = '' WHERE no = ?`, u.case); if (u.right != null) this.judged(u.case, u.right, true); }
    if (u.act) { this.q('UPDATE acts SET ended = -1 WHERE n = ?', u.act); this.q('DELETE FROM appeals WHERE act = ?', u.act); } if (u.forced != null) this.q('UPDATE players SET forced = ? WHERE id = ?', u.forced, l.id);
    for (const n of u.held) this.q('UPDATE acts SET ended = 0 WHERE n = ?', n); if (u.made) this.q(`UPDATE cases SET outcome = 'undone' WHERE no = ?`, u.made);
    this.q('UPDATE log SET undo = NULL WHERE n = ?', l.n); this.note(A.name, 'undo', l.id, l.no, l.what); if (u.case) this.weigh(u.case); return { o: { ok: 1, no: u.case } };
  },
  // a ban, a mute or a hold ends before its time, or gets another length from now on
  end(o, A) {
    need(int(o.n, 1, 1e12)); const a = this.one('SELECT * FROM acts WHERE n = ?', o.n), t = Date.now(); need(a && a.ended === 0 && ['ban', 'mute', 'hold', 'name'].includes(a.kind), 'none', 404);
    if (o.len) { need(Object.hasOwn(LENGTHS, o.len) && (a.kind === 'ban' || a.kind === 'mute')); need(o.len !== 'ever' || A.role === 'owner', 'role', 403); const u = o.len === 'ever' ? 0 : t + LENGTHS[o.len]; this.q('UPDATE acts SET until = ?, addrUntil = min(addrUntil, ?) WHERE n = ?', u, u || 1e15, a.n); this.note(A.name, 'change', a.id, a.no, a.kind + (o.len === 'ever' ? ' for good' : ' 1 ' + o.len + ' from now')); }
    else { this.q('UPDATE acts SET ended = ? WHERE n = ?', t, a.n); if (a.kind === 'name') this.q(`UPDATE players SET forced = '' WHERE id = ?`, a.id); this.note(A.name, 'end', a.id, a.no, a.kind); }
    return { o: { ok: 1 } };
  },
  appeal(o, A) {
    need(int(o.n, 1, 1e12) && typeof o.lift === 'boolean'); const q = this.one('SELECT * FROM appeals WHERE n = ? AND open = 1', o.n), t = Date.now(); need(q, 'none', 404); const say = words(o.say, 300) || (o.lift ? 'Your appeal was accepted.' : 'Your appeal was looked at. The decision stays.');
    this.q('UPDATE appeals SET open = 0, answer = ?, admin = ?, t1 = ? WHERE n = ?', say, A.name, t, q.n); if (o.lift) { const a = this.one('SELECT kind FROM acts WHERE n = ?', q.act); this.q('UPDATE acts SET ended = ?, seen = 0 WHERE n = ?', t, q.act); if (a && a.kind === 'name') this.q(`UPDATE players SET forced = '' WHERE id = ?`, q.id); }
    this.note(A.name, o.lift ? 'appeal accepted' : 'appeal refused', q.id, q.no, say); return { o: { ok: 1 } };
  },
  note(o, A) { need(ID.test(o.id)); const w = words(o.words, 500); need(w && this.one('SELECT 1 FROM players WHERE id = ?', o.id)); this.q('INSERT INTO notes (id, t, admin, words) VALUES (?, ?, ?, ?)', o.id, Date.now(), A.name, w); this.note(A.name, 'note', o.id, '', ''); return { o: { ok: 1 } }; },
  remove(o, A) { need(o.rooms, 'down', 503); const r = o.rooms.find(r => r.code === o.room), p = r && r.people.find(p => p.tag === o.tag); need(p, 'none', 404); const e = this.one('SELECT id FROM entries WHERE room = ? AND tag = ?', r.code, p.tag); this.note(A.name, 'remove', e ? e.id : '', '', 'from room ' + r.code); return { o: { ok: 1 }, out: [{ f: 'remove', room: r.code, tag: p.tag, why: 'remove' }] }; },
  close(o, A) { need(o.rooms, 'down', 503); const r = o.rooms.find(r => r.code === o.room); need(r, 'none', 404); this.note(A.name, 'close room', '', '', r.code); return { o: { ok: 1 }, out: [{ f: 'close', room: r.code, why: 'admin' }] }; },
  notice(o, A) { need(o.rooms, 'down', 503); const r = o.rooms.find(r => r.code === o.room); need(r, 'none', 404); need(int(o.n, 0, 5)); this.note(A.name, 'notice', '', '', r.code + ', ' + (o.n + 1)); return { o: { ok: 1 }, out: [{ f: 'notice', room: r.code, n: o.n }] }; },
  set(o, A) {
    const s = Object.assign({}, this.set), was = [];
    for (const k in DEF) {
      if (!Object.hasOwn(o, k)) continue; const v = o[k]; let n;
      if (k === 'open' || k === 'quick' || k === 'chat') { need(typeof v === 'boolean'); n = v; } else if (k === 'maint' || k === 'news') n = words(v, 160); else if (k === 'min') { need(v === '' || /^\d{12}$/.test(v)); n = v; }
      else if (k === 'block') { need(Array.isArray(v) && v.length <= 300 && v.every(x => typeof x === 'string' && x.length <= 30)); n = [...new Set(v.map(x => words(x, 30).toLowerCase()).filter(x => plain(x).length > 1))]; } else if (k === 'hold') { need(v === 0 || int(v, 2, 10)); n = v; } else { need(int(v, 1, 500)); n = v; }
      if (JSON.stringify(n) !== JSON.stringify(s[k])) { s[k] = n; was.push(k); }
    }
    if (was.length) { this.set = s; this.put('set', JSON.stringify(s)); this.note(A.name, 'controls', '', '', was.map(k => k === 'block' ? 'blocked words (' + s.block.length + ')' : k + ': ' + (s[k] === '' ? 'none' : s[k])).join(', ')); } return { o: { ok: 1, set: s } };
  },
  try(o) { const n = clean(o.name), b = blocked(n, this.set.block); return { o: { name: n, ok: !!n && !b && live.nameFine(n), by: b } }; },
  admins(o, A) {
    need(typeof o.mail === 'string' && ['owner', 'moderator', 'waiting', 'gone'].includes(o.role)); const a = this.one('SELECT * FROM admins WHERE mail = ?', o.mail); need(a, 'none', 404); need(a.mail !== A.mail, 'self');
    if (o.role === 'gone') { this.q('DELETE FROM admins WHERE mail = ?', a.mail); this.q('DELETE FROM sessions WHERE mail = ?', a.mail); } else this.q('UPDATE admins SET role = ? WHERE mail = ?', o.role, a.mail); this.note(A.name, 'admin', '', '', a.name + ': ' + (o.role === 'gone' ? 'removed' : o.role)); return { o: { ok: 1 } };
  },
  // Everything about one person, their bans too. Where others' records name them, name and number go
  erase(o, A) {
    need(ID.test(o.id) && o.sure === true); need(this.one('SELECT 1 FROM players WHERE id = ?', o.id), 'none', 404); this.forget(o.id); this.note(A.name, 'erase', '', '', 'everything about one player'); return { o: { ok: 1 } };
  },
};
Object.assign(Mod.prototype, {
  forget(id) {
    for (const r of this.q('SELECT room, rn, by, data FROM proofs WHERE instr(data, ?) > 0', id)) { const d = JSON.parse(r.data); for (const w of d.who) if (w[1] === id) { w[1] = ''; w[2] = 'Deleted'; } d.says = d.says.filter(s => s[1] !== id); if (d.chat) d.chat = d.chat.filter(s => s[1] !== id); this.q('UPDATE proofs SET data = ? WHERE room = ? AND rn = ? AND by = ?', JSON.stringify(d), r.room, r.rn, r.by); }
    for (const c of this.q('SELECT no FROM cases WHERE id = ?', id)) this.q('DELETE FROM reports WHERE no = ?', c.no);
    for (const [T, k] of [['players', 'id'], ['names', 'id'], ['links', 'id'], ['entries', 'id'], ['cases', 'id'], ['reports', 'by'], ['proofs', 'by'], ['acts', 'id'], ['appeals', 'id'], ['notes', 'id']]) this.q(`DELETE FROM ${T} WHERE ${k} = ?`, id);
    this.q(`UPDATE log SET id = '', say = '', undo = NULL WHERE id = ?`, id);
  },
  // Once a day: what has been kept long enough goes
  clear(t) {
    this.q('DELETE FROM sessions WHERE until < ?', t);
    this.q('DELETE FROM entries WHERE t < ?', t - KEEP.entry * DAY); this.q('DELETE FROM links WHERE last < ?', t - 2 * SALT); this.q('UPDATE acts SET addr = NULL WHERE addr IS NOT NULL AND addrUntil < ?', t); this.q('DELETE FROM proofs WHERE t < ?', t - KEEP.proof * DAY);
    // a closed case keeps what it was about and how it ended, and nobody's name or number
    for (const c of this.q(`SELECT no FROM cases WHERE open = 0 AND id <> '' AND t1 < ?1 AND NOT EXISTS (SELECT 1 FROM acts a WHERE a.no = cases.no AND a.ended = 0 AND a.kind <> 'warn' AND (a.until = 0 OR a.until > ?2))`, t - KEEP.closed * DAY, t)) { this.q('DELETE FROM reports WHERE no = ?', c.no); this.q('DELETE FROM appeals WHERE no = ?', c.no); this.q('DELETE FROM acts WHERE no = ?', c.no); this.q(`UPDATE cases SET id = '', name = '', admin = '' WHERE no = ?`, c.no); this.q(`UPDATE log SET id = '', say = '', undo = NULL WHERE no = ?`, c.no); }
    for (const p of this.q('SELECT id FROM players WHERE last < ?1 AND NOT EXISTS (SELECT 1 FROM cases c WHERE c.id = players.id) AND NOT EXISTS (SELECT 1 FROM acts a WHERE a.id = players.id AND a.ended = 0) LIMIT 2000', t - KEEP.player * DAY)) this.forget(p.id);
    this.q('DELETE FROM names WHERE last < ?', t - KEEP.player * DAY); this.q('DELETE FROM log WHERE t < ?', t - KEEP.log * DAY);
  },
  async daily() { await this.salt(); this.clear(Date.now()); this.count('req', 0); },
  async alarm() { await this.daily(); await this.ctx.storage.setAlarm(Date.now() + DAY); },
});
