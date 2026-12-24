// A made up Access team, players and admins, for run.mjs and seed.mjs
import http from 'node:http'; import { rmSync } from 'node:fs'; import { spawn } from 'node:child_process'; import { generateKeyPairSync, createSign, createHmac, randomBytes } from 'node:crypto'; import { fileURLToPath } from 'node:url'; import path from 'node:path';
export const PORT = 8981, TEAMS = 8982, BASE = `http://127.0.0.1:${PORT}`, TEAM = `http://127.0.0.1:${TEAMS}`, AUD = 'a1'.repeat(32), GAME = 'http://localhost:8961', HERE = path.dirname(fileURLToPath(import.meta.url));
const pair = () => generateKeyPairSync('rsa', { modulusLength: 2048 }), b64 = x => Buffer.from(typeof x === 'string' ? x : JSON.stringify(x)).toString('base64url');
export const ours = pair(), theirs = pair(), jwk = k => k.publicKey.export({ format: 'jwk' });
export const teamServer = () => new Promise(ok => { const s = http.createServer((q, r) => { r.setHeader('Content-Type', 'application/json'); r.end(JSON.stringify({ keys: [Object.assign(jwk(ours), { kid: 'k1', alg: 'RS256', use: 'sig' })] })); }).listen(TEAMS, '127.0.0.1', () => ok(s)); });
export function token(over = {}, how = {}) {
  const t = Math.floor(Date.now() / 1000) + (how.off || 0), c = Object.assign({ iss: TEAM, aud: [AUD], email: 'owner@example.com', sub: 'u1', type: 'app', iat: t - 5, nbf: t - 5, exp: t + 3600 }, over), head = Object.assign({ alg: 'RS256', kid: 'k1', typ: 'JWT' }, how.head); for (const k in c) if (c[k] === undefined) delete c[k];
  const body = b64(head) + '.' + b64(c); if (how.none) return body + '.'; if (how.hmac) return body + '.' + createHmac('sha256', how.hmac).update(body).digest('base64url'); return body + '.' + createSign('RSA-SHA256').update(body).sign((how.key || ours).privateKey).toString('base64url');
}
export async function server(vars = {}, quiet = true, config = path.join(HERE, 'wrangler.jsonc')) {
  const W = process.env.WRANGLER || 'E:/f1/env/mpsrv/node_modules/wrangler/bin/wrangler.js', V = Object.assign({ ORIGINS: GAME, ADMIN_HOST: `127.0.0.1:${PORT}`, ACCESS_TEAM: TEAM, ACCESS_AUD: AUD }, vars), args = [W, 'dev', '--local', '-c', config, '--port', PORT, '--ip', '127.0.0.1', '--persist-to', process.env.STATE || path.join(HERE, '.state'), '--show-interactive-dev-session=false']; for (const k in V) if (V[k] != null) args.push('--var', `${k}:${V[k]}`);
  const p = spawn(process.execPath, args.map(String), { cwd: HERE, env: Object.assign({}, process.env, { WRANGLER_SEND_METRICS: 'false', CI: '1' }) }); let log = ''; for (const s of [p.stdout, p.stderr]) s.on('data', d => { log += d; if (!quiet) process.stdout.write(d); });
  for (let i = 0; i < 2400; i++) { await new Promise(r => setTimeout(r, 250)); try { const r = await fetch(BASE + '/'); if (r.ok) return { p, log: () => log, stop: () => new Promise(ok => { p.on('exit', ok); if (process.platform === 'win32') spawn('taskkill', ['/pid', p.pid, '/T', '/F']); else p.kill(); }) }; } catch (e) { /* not yet */ } if (p.exitCode != null) break; }
  throw new Error('the server did not start\n' + log);
}
// the storage of the last run goes (Windows lets go of a stopped server's files only after a while)
export async function tidy() { for (let k = 0; ; k++) try { rmSync(process.env.STATE, { recursive: true, force: true }); return; } catch (e) { if (k > 60) { console.log('not deleted: ' + process.env.STATE); return; } await new Promise(r => setTimeout(r, 500)); } }
export const test = async (what, o) => (await fetch(`${BASE}/test/${what}`, { method: 'POST', body: JSON.stringify(o || {}), headers: o && o.ip ? { 'CF-Connecting-IP': o.ip } : {} })).json();
// a player's game: a browser with a key, at an address
let ips = 1; export class Player {
  constructor(name, ip) { this.name = name; this.k = randomBytes(16).toString('hex'); this.ip = ip || `10.1.${ips >> 8}.${ips++ & 255}`; this.t = ''; }
  async ask(what, o, over = {}) { const r = await fetch(`${BASE}/mod/${what}`, { method: over.method || 'POST', headers: Object.assign({ Origin: GAME, 'CF-Connecting-IP': this.ip, 'Content-Type': 'text/plain' }, over.headers), body: over.method === 'GET' ? undefined : over.raw != null ? over.raw : JSON.stringify(o) }); let b = null; try { b = JSON.parse(await r.text()); } catch (e) { /* text */ } return Object.assign({ s: r.status }, b); }
  async hello() { const r = await this.ask('hello', { k: this.k }); this.t = r.t; this.id = r.t && r.t.split('.')[0]; this.me = r.me; return r; }
  async enter(room, host, o = {}) { if (!this.t) await this.hello(); const r = await test('enter', Object.assign({ token: this.t, kind: host ? 'host' : 'join', room, name: this.name, v: '202612241256', ip: this.ip }, o)); if (r.ok) { this.room = room; this.tag = r.tag; } return r; }
  race(rn, fin = 1) { return this.ask('race', { t: this.t, room: this.room, tag: this.tag, rn, fin }); }
  report(about, why, rn = 1, ev = null) { return this.ask('report', { t: this.t, room: this.room, tag: this.tag, about: about.tag || about, why, rn, ev }); }
  proof(rn, ev) { return this.ask('proof', { t: this.t, room: this.room, tag: this.tag, rn, ev }); }
}
export class Admin {
  constructor(mail = 'owner@example.com', sub = 'u1') { this.mail = mail; this.sub = sub; this.off = 0; }
  head() { return { 'Cf-Access-Jwt-Assertion': token({ email: this.mail, sub: this.sub }, { off: this.off }), 'Sec-Fetch-Site': 'same-origin' }; }
  async get(p, h) { const r = await fetch(BASE + '/admin/api/' + p, { headers: Object.assign(this.head(), h) }), x = await r.text(); try { return Object.assign({ s: r.status }, JSON.parse(x)); } catch (e) { return { s: r.status, text: x, head: r.headers }; } }
  async post(p, o, h, raw) { const r = await fetch(BASE + '/admin/api/' + p, { method: 'POST', body: raw != null ? raw : JSON.stringify(o || {}), headers: Object.assign(this.head(), { 'Content-Type': 'application/json', 'X-Slip': '1', Origin: BASE }, h) }), x = await r.text(); try { return Object.assign({ s: r.status }, JSON.parse(x)); } catch (e) { return { s: r.status, text: x }; } }
}
// what each game would have recorded of a race. P: players; hits: [time, a, b, m/s, lap, share]; sees: does this one have it?
export function record(P, me, o, sees = () => true) {
  return { b: '202612241256', tr: o.track || 'Kestrel Park', laps: o.laps || 5, who: P.map((p, i) => [i, p.tag, p.name, (o.place || P.map((_, i) => i + 1))[i], o.laps || 5, 0 + 1, 83.4 + i]), hits: (o.hits || []).filter(h => sees(h, me)).map(h => [+(h[0] + (P.indexOf(me) % 3) * 0.1).toFixed(1), h[1], h[2], +(h[3] * (1 + (P.indexOf(me) % 3 - 1) * 0.06)).toFixed(1), h[4], h[5]]), slow: (o.slow || []).filter(h => sees(h, me)), fast: me === P[0] ? o.fast || [] : [], says: (o.says || []).filter(h => sees(h, me)).map(s => [s[0], P[s[1]].tag, s[2]]) };
}
