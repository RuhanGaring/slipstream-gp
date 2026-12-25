// The open races' server (src/open.js), on this computer alone: node test-open.mjs
// It starts `wrangler dev --local` itself, three times over with other limits, and stands in for Cloudflare's relay with a
// small server of its own. WRANGLER=path of wrangler.js if it is not installed here.
import { fileURLToPath } from 'node:url';
import { spawn, spawnSync, execSync } from 'node:child_process';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { openName, badName, tidyName } from './src/names.js';

const here = path.dirname(fileURLToPath(import.meta.url)), wait = ms => new Promise(r => setTimeout(r, ms));
const WR = [process.env.WRANGLER, path.join(here, 'node_modules/wrangler/bin/wrangler.js'), 'E:/f1/env/mpsrv/node_modules/wrangler/bin/wrangler.js'].find(p => p && fs.existsSync(p)), PORT = +process.env.PORT || 8972, RELAY = PORT + 1; // (PORT=: somebody else's server has that one)
let bad = 0; const ck = (ok, what) => { console.log((ok ? 'ok   ' : 'FAIL ') + what); if (!ok) bad++; return ok; };

// ----- the relay's stand-in: hands out logins, voids them, and remembers both -----
const relay = { given: [], void: [], down: false };
const turn = http.createServer((q, r) => {
  let b = ''; q.on('data', d => { b += d; }); q.on('end', () => {
    const m = /^\/v1\/turn\/keys\/testkey\/credentials\/(.+)$/.exec(q.url); if (!m || q.headers.authorization !== 'Bearer testsecret' || relay.down) { r.writeHead(500).end('no'); return; }
    if (m[1] === 'generate-ice-servers') { const u = 'user' + relay.given.length; relay.given.push({ u, ttl: JSON.parse(b).ttl }); r.writeHead(201, { 'Content-Type': 'application/json' }).end(JSON.stringify({ iceServers: [{ urls: ['stun:stun.cloudflare.com:3478'] }, { urls: ['turn:turn.cloudflare.com:3478?transport=udp', 'turn:turn.cloudflare.com:3478?transport=tcp', 'turns:turn.cloudflare.com:5349?transport=tcp', 'turn:turn.cloudflare.com:443?transport=udp', 'turn:turn.cloudflare.com:80?transport=tcp', 'turns:turn.cloudflare.com:443?transport=tcp'], username: u, credential: 'c' + u }] })); } else { relay.void.push(decodeURIComponent(m[1].replace(/\/revoke$/, ''))); r.writeHead(204).end(); }
  });
}).listen(RELAY, '127.0.0.1');

// ----- the server -----
let dev = null, dir = '';
async function start(vars) {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'slip-open-')); const V = Object.assign({ ORIGINS: 'http://localhost:8961', TURN_URL: 'http://127.0.0.1:' + RELAY, STAND_IN: 'for tests only', OPEN_RACES: 'on' }, vars); // (whatever wrangler.jsonc has for it at the moment)
  dev = spawn(process.execPath, [WR, 'dev', '--local', '--port', PORT, '--ip', '127.0.0.1', '--persist-to', dir, '--show-interactive-dev-session=false', ...Object.entries(V).flatMap(([k, v]) => ['--var', `${k}:${v}`])], { cwd: here, env: Object.assign({}, process.env, { WRANGLER_SEND_METRICS: 'false', CI: '1' }), stdio: ['ignore', 'pipe', 'pipe'] });
  let log = ''; dev.stdout.on('data', d => { log += d; }); dev.stderr.on('data', d => { log += d; }); dev.log = () => log;
  for (let k = 0; k < 1200; k++) { await wait(500); if (await fetch(`http://127.0.0.1:${PORT}/`).then(r => r.ok, () => false)) return; } console.log(log); throw new Error('the server did not start');
}
async function stop() { const p = dev; dev = null; if (!p) return; if (process.env.V || /uncaught|error/i.test(p.log())) console.log(p.log().split('\n').filter(l => /error|uncaught|relay/i.test(l)).slice(0, 12).join('\n')); try { process.platform === 'win32' ? execSync(`taskkill /pid ${p.pid} /T /F`, { stdio: 'ignore' }) : p.kill('SIGKILL'); } catch { /* gone */ } await wait(800); try { fs.rmSync(dir, { recursive: true, force: true }); } catch { /* still held */ } }

// ----- visitors -----
const all = [];
// (each address is one player here, whose browser has got its id from the moderation)
const idOf = async (ip, key = '') => { const r = await fetch(`http://127.0.0.1:${PORT}/mod/hello`, { method: 'POST', headers: { Origin: 'http://localhost:8961', 'CF-Connecting-IP': ip }, body: JSON.stringify({ k: ('k' + key + ip.replace(/[^a-z0-9]/gi, 'x')).toLowerCase().padEnd(32, '0') }) }); return (await r.json().catch(() => ({}))).t || ''; };
async function visit(ip, o = {}) {
  const id = o.id != null ? o.id : await idOf(ip);
  return new Promise(done => {
    const ws = new WebSocket(`ws://127.0.0.1:${PORT}/open?v=${o.v || 'one'}&id=${id}`, { headers: { Origin: o.origin || 'http://localhost:8961', 'CF-Connecting-IP': ip } }), w = { ws, got: [], up: false, no: '', list: [] }; all.push(w);
    ws.onmessage = e => { if (e.data === 'pong') { w.pongs = (w.pongs || 0) + 1; return; } const m = JSON.parse(e.data); if (m.t === 'ok') { w.up = true; w.first = m; w.list = m.list; done(w); } else if (m.t === 'no' && !w.up) { w.no = m.why; w.first = m; done(w); } else { w.got.push(m); if (m.t === 'race') w.list = w.list.filter(r => r.code !== m.race.code).concat(m.race); if (m.t === 'gone') w.list = w.list.filter(r => r.code !== m.code); } };
    ws.onclose = e => { w.up = false; w.end = e.code; done(w); }; ws.onerror = () => {};
    w.say = m => { if (ws.readyState === 1) ws.send(typeof m === 'string' ? m : JSON.stringify(m)); };
    w.ask = async (m, t, ms = 3000) => { const n = w.got.length; w.say(m); for (let k = 0; k < ms / 20; k++) { const x = w.got.slice(n).find(x => (Array.isArray(t) ? t : [t]).includes(x.t)); if (x) return x; await wait(20); } return {}; };
    w.until = async (f, ms = 3000) => { for (let k = 0; k < ms / 20; k++) { if (f(w)) return true; await wait(20); } return false; };
  });
}
const leave = async () => { for (const w of all.splice(0)) w.ws.close(); await wait(300); };
const E = (o = {}) => Object.assign({ track: 'gen2-park-41-0-12-c2e0h1l1r1s1w1', mode: 'arcade', kind: 'race', laps: 3, mins: 0, field: 10, n: 1, st: 'lobby', left: -1, late: true }, o);
const KEY = 'a1b2c3d4e5f6a7b8c9d0', SDP = 'slip-' + 'x'.repeat(130), host = (w, code, o = {}, name = 'Host', key = KEY) => w.ask({ t: 'host', code, key, name, e: E(o) }, ['host', 'no']);
// a guest through the door: the host answers with an offer
async function join(g, h, code, name = 'Guest') { const n = h.got.length; g.say({ t: 'join', code, name }); await h.until(() => h.got.slice(n).some(m => m.t === 'join')) ; const j = h.got.slice(n).find(m => m.t === 'join'); if (!j) return { no: g.got.at(-1) }; h.say({ t: 'offer', to: j.from, code: SDP }); await g.until(() => g.got.some(m => m.t === 'offer')); return { tag: j.from, j, offer: g.got.find(m => m.t === 'offer') }; }

const T = {
  names() {
    const page = fs.readFileSync(path.join(here, '../../js/netopen.js'), 'utf8').replace(/\r/g, ''), mine = fs.readFileSync(path.join(here, 'src/names.js'), 'utf8').replace(/\r/g, ''), cut = s => (/\/\* names:begin \*\/([\s\S]*)\/\* names:end \*\//.exec(s) || [])[1]; ck(cut(page) && cut(page).replace(/^ +/gm, '') === cut(mine).replace(/^ +/gm, ''), 'the same name filter in the game and on the server');
    const r13 = s => s.replace(/[a-z]/gi, c => String.fromCharCode((c.charCodeAt(0) - (c < 'a' ? 65 : 97) + 13) % 26 + (c < 'a' ? 65 : 97)));
    const wrong = ['Avttre', 'a v t t r e', 'avttttre', 'k_anmv_k', 'Uvgyre88', 'gur snt', 'SNT', 'snt!', 'nnavttn'].map(r13).concat(r13('avttre').replace('i', '1').replace('e', '3'), r13('avttre').replace('e', '\u0435'), r13('snttbg').replace('o', '0')); for (const n of wrong) if (!badName(n)) ck(false, 'let through: ' + r13(n)); ck(wrong.every(n => /^Driver \d+$/.test(openName(n))), 'a blocked name becomes Driver and a number');
    const fine = ['Nigel', 'Niger', 'Nigeria', 'Spicy', 'Nazir', 'Sophie', 'Max 33', 'Fagundes', 'Pakistan', 'Coon', 'José', 'Алексей', '日本 太郎', 'Dick', 'Lewis44', 'Chinkapin', "O'Ward"]; for (const n of fine) if (badName(n)) ck(false, 'blocked: ' + n); ck(fine.every(n => openName(n) && !/^Driver/.test(openName(n))), 'ordinary names stay');
    ck(tidyName('A\u202Eb\u200Bc\u0000<b>') === 'Abcb' && tidyName('\u3164\u115f') === '' && tidyName('M\u0430x') === 'Max' && tidyName('x'.repeat(50)).length === 16 && openName('\u3164') !== '' && openName(undefined).startsWith('Driver'), 'control, invisible and look-alike letters go');
  },
  async off() { await start({}); const a = await visit('1.0.0.1'); ck(a.no === 'off' && relay.given.length === 0, 'without the two secrets there are no open races, and the page is told so'); await leave(); await stop();
    // both secrets are there, and the switch in wrangler.jsonc says no: as on the day of the release
    await start({ TURN_KEY_ID: 'testkey', TURN_KEY_API_TOKEN: 'testsecret', OPEN_RACES: 'off', ADMIN_HOST: '127.0.0.1:' + PORT }); const b = await visit('1.0.0.1'); ck(b.no === 'off' && relay.given.length === 0, 'with them and OPEN_RACES "off" neither, and no login is made');
    const room = (q, f) => new Promise(done => { const ws = new WebSocket(`ws://127.0.0.1:${PORT}/room/PRV234${q}`, { headers: { Origin: 'http://localhost:8961' } }), got = []; ws.got = got; ws.onmessage = e => { got.push(JSON.parse(e.data)); if (got.length === 1) done(ws); }; ws.onclose = () => done(ws); });
    const h = await room('?host=' + 'k'.repeat(24)), g = await room(''); g.send(JSON.stringify({ t: 'join', from: 'abcdefghijkl' })); for (let k = 0; k < 100 && h.got.length < 2; k++) await wait(20); h.send(JSON.stringify({ t: 'offer', to: 'abcdefghijkl', code: SDP })); for (let k = 0; k < 100 && g.got.length < 2; k++) await wait(20);
    ck((h.got[0] || {}).t === 'ok' && (h.got[1] || {}).t === 'join' && (g.got[1] || {}).code === SDP, 'a private room works all the same'); h.close(); g.close();
    const A = await fetch(`http://127.0.0.1:${PORT}/admin`); ck(A.status === 403 && /signing in/.test(await A.text()), 'and the admin site answers: closed until somebody signs in'); ck(await idOf('1.0.0.1') !== '', 'and a game still gets its id'); await leave(); await stop(); },
  async list() {
    await start({ TURN_KEY_ID: 'testkey', TURN_KEY_API_TOKEN: 'testsecret' });
    ck(!(await visit('1.0.0.9', { origin: 'https://elsewhere.example' })).up, 'another page is refused');
    const a = await visit('1.0.0.1'), b = await visit('1.0.0.2'), o = await visit('1.0.0.3', { v: 'two' }); ck(a.up && a.first.list.length === 0 && a.first.quick, 'the list is empty at first');
    for (const [what, e] of [['an imported circuit', { track: 'ac:spa' }], ['one of the old circuits', { track: 'spa' }], ['false laps', { laps: 3.5 }], ['too many players', { n: 9 }], ['a mode that is none', { mode: '<b>' }], ['no kind', { kind: undefined }]]) ck((await host(a, 'ABC234', e)).why === 'bad', what + ' is refused');
    ck((await host(a, 'abc', {})).why === 'bad' && (await host(a, 'ABC234', {}, 'x', 'short')).why === 'bad', 'so is a false code or key'); ck(relay.given.length === 0, 'and none of it costs a login');
  },
  async host() {
    const h = await visit('1.0.1.1'), w = await visit('1.0.1.2'), other = await visit('1.0.1.3', { v: 'two' }), r = await host(h, 'ABC234', { extra: '<script>' }, 'H\u0430ns'); ck(r.t === 'host' && r.name === 'Hans' && r.life === 3000 && r.ice.urls.length === 3 && r.ice.urls.every(u => /^turns?:/.test(u)) && r.ice.username === 'user0', 'a race is announced, and its host gets a login for the relay: ' + JSON.stringify(r).slice(0, 160)); ck(relay.given[0].ttl === 3000, 'one that lasts 50 minutes');
    await w.until(() => w.list.length); const e = w.list[0] || {}; ck(e.code === 'ABC234' && e.by === 'Hans' && e.n === 1 && !('extra' in e) && !JSON.stringify(e).includes(KEY) && !JSON.stringify(e).includes('1.0.1'), 'everybody else sees it at once: ' + JSON.stringify(e)); await wait(100); ck(other.list.length === 0 && (await visit('1.0.1.4', { v: 'two' })).list.length === 0, 'but nobody with another version of the game');
    ck((await visit('1.0.1.5')).list.length === 1, 'who comes later has it in the first list'); ck((await host(await visit('1.0.1.6'), 'ABC234', {}, 'Thief', 'zzzzzzzzzzzzzzzzzzzz')).why === 'taken', 'nobody else can take its code');
    h.say({ t: 'set', e: E({ n: 5, st: 'race' }), in: [] }); ck(await w.until(() => w.list[0].n === 5 && w.list[0].st === 'race'), 'a change is seen by all'); h.say({ t: 'set', e: E({ n: 77 }), in: [] }); await wait(200); ck(w.list[0].n === 5 && h.got.at(-1).why === 'bad', 'a false one is not');
    h.say({ t: 'shut' }); ck(await w.until(() => !w.list.length) && relay.void.includes('user0'), 'the race is closed: gone from the list, and the login is void'); await leave();
  },
  async join() {
    const h = await visit('1.0.2.1'); await host(h, 'JNE234'); const g = await visit('1.0.2.2'), n = relay.given.length; g.say({ t: 'join', code: 'JNE234', name: 'Ann' }); await h.until(() => h.got.some(m => m.t === 'join')); const j = h.got.find(m => m.t === 'join'); ck(j && j.name === 'Ann' && /^[a-z0-9]{8}$/.test(j.from) && j.mark && relay.given.length === n, 'the host hears who wants to come in; no login before the host has said yes');
    const spy = await visit('1.0.2.3'); spy.say({ t: 'answer', code: SDP }); h.say({ t: 'offer', to: 'aaaaaaaa', code: SDP }); h.say({ t: 'offer', to: j.from, code: '<b>' }); await wait(200); ck(!h.got.some(m => m.t === 'answer') && !g.got.some(m => m.t === 'offer'), 'an answer from somebody else, an offer to nobody and one that is none go nowhere');
    h.say({ t: 'offer', to: j.from, code: SDP }); await g.until(() => g.got.some(m => m.t === 'offer')); const o = g.got.find(m => m.t === 'offer') || {}; ck(o.ice && o.ice.username !== 'user0' && relay.given.length === n + 1 && !spy.got.some(m => m.t === 'offer'), 'the offer comes with the guest\'s own login, and to nobody else'); h.say({ t: 'offer', to: j.from, code: SDP + 'y' }); await wait(200); ck(relay.given.length === n + 1 && g.got.filter(m => m.t === 'offer').length === 2, 'a second offer costs no second login');
    g.say({ t: 'answer', code: SDP }); await h.until(() => h.got.some(m => m.t === 'answer')); ck(h.got.some(m => m.t === 'answer' && m.from === j.from), 'the answer reaches the host');
    const x = await visit('1.0.2.4'); x.say({ t: 'join', code: 'JNE234', name: 'Two' }); await h.until(() => h.got.filter(m => m.t === 'join').length > 1); h.say({ t: 'no', to: h.got.filter(m => m.t === 'join').at(-1).from, why: 'full' }); await x.until(() => x.got.some(m => m.t === 'no')); ck(x.got.some(m => m.t === 'no' && m.why === 'full'), 'the last place has gone to somebody else: told so');
    ck((await x.ask({ t: 'join', code: 'ZZZ234', name: 'a' }, 'no')).why === 'none', 'no such race'); h.say({ t: 'set', e: E({ n: 8 }) }); await wait(150); ck((await x.ask({ t: 'join', code: 'JNE234', name: 'a' }, 'no')).why === 'full', 'full: the host is not even asked'); h.say({ t: 'set', e: E({ n: 3, st: 'race', late: false }) }); await wait(150); ck((await x.ask({ t: 'join', code: 'JNE234', name: 'a' }, 'no')).why === 'racing', 'racing, and nobody can watch'); h.say({ t: 'set', e: E({ n: 2 }) }); await wait(150);
    // shown out, and back again
    h.say({ t: 'out', tag: j.from }); await wait(300); ck(relay.void.includes(o.ice.username), 'who is shown out loses the login'); const g2 = await visit('1.0.2.2'); ck((await g2.ask({ t: 'join', code: 'JNE234', name: 'Other name' }, 'no')).why === 'removed', 'and cannot come back into that race'); const g3 = await visit('1.0.2.2', { id: await idOf('1.0.2.2', 'new') }); ck((await g3.ask({ t: 'join', code: 'JNE234', name: 'Third name' }, 'no')).why === 'removed', 'nor with a browser that has forgotten everything');
    // the host's page is closed while somebody waits
    x.say({ t: 'join', code: 'JNE234', name: 'Late' }); await wait(200); h.ws.close(); await x.until(() => x.got.at(-1).t === 'no'); ck(x.got.some(m => m.t === 'no' && m.why === 'none') && x.got.some(m => m.t === 'gone'), 'the host leaves: the race is gone, and who was waiting is told'); await leave();
  },
  async back() {
    // (a host of the groups before whose line broke keeps the login for the time of grace)
    const first = relay.given.length, h = await visit('1.0.3.1'), w = await visit('1.0.3.2'); await host(h, 'BCK234'); const n = relay.given.length; h.ws.close(); await w.until(() => !w.list.length); const h2 = await visit('1.0.3.1'), r = await host(h2, 'BCK234', { n: 2 }); ck(r.t === 'host' && r.ice === null && relay.given.length === n, 'a host whose line broke has the race back, with the login it had'); ck(await w.until(() => w.list.length === 1), 'and it is in the list again'); ck((await host(await visit('1.0.3.3'), 'BCK234', {}, 'x', 'zzzzzzzzzzzzzzzzzzzz')).why === 'taken', 'nobody else gets it');
    const h3 = await visit('1.0.3.1'), r3 = await host(h3, 'BCK234'); ck(r3.t === 'host' && await h2.until(() => !h2.up) && w.list.length === 1, 'also when the old line still seems to stand');
    // new logins for a long evening
    const g = await visit('1.0.3.4'), q = await join(g, h3, 'BCK234'), m = relay.given.length, v = relay.void.length; h3.say({ t: 'renew' }); await h3.until(() => h3.got.filter(m => m.t === 'renew').length === 2); const N = h3.got.filter(m => m.t === 'renew'); ck(N.length === 2 && N.some(x => x.tag === q.tag) && relay.given.length === m + 2 && relay.void.length === v, 'new logins for the host and the one guest who is in it; the old ones still hold'); h3.say({ t: 'renew', done: true }); await wait(300); ck(relay.void.length === v + 2, 'until all have changed over'); g.say({ t: 'renew' }); await wait(200); ck(relay.given.length === m + 2, 'a guest cannot ask for any');
    h3.say({ t: 'renew' }); await wait(200); ck((await h3.ask({ t: 'renew' }, 'no')).why === 'many', 'nor a host again and again'); h3.say({ t: 'shut' }); await wait(400); ck(relay.given.slice(first).every(x => relay.void.includes(x.u)), 'all logins are void in the end: ' + relay.given.slice(first).filter(x => !relay.void.includes(x.u)).length + ' left'); await leave();
  },
  async flood() {
    const A = []; for (let i = 0; i < 14; i++) A.push(await visit('1.0.4.1')); ck(A.filter(w => w.up).length === 12 && A.at(-1).no === 'many', 'twelve at once from one address: ' + A.filter(w => w.up).length); ck((await visit('1.0.4.2')).up, 'another address is not touched'); await leave(); const six = await visit('2001:db8:1:2::5'), more = []; for (let i = 0; i < 12; i++) more.push(await visit('2001:db8:1:2:' + i + '::1')); ck(six.up && more.some(w => w.no === 'many'), 'addresses of one home count as one'); await leave();
    const f = await visit('1.0.4.3'); for (let i = 0; i < 40; i++) f.say({ t: 'set', e: 1 }); ck(await f.until(() => !f.up), 'a flood of messages ends that line'); const l = await visit('1.0.4.4'); l.say('x'.repeat(5000)); ck(await l.until(() => !l.up), 'so does one that is too long'); const k = await visit('1.0.4.4'); k.say('{'); ck(await k.until(() => !k.up), 'and one that is none');
    const hs = []; for (let i = 0; i < 3; i++) hs.push(await host(await visit('1.0.4.5'), 'FLD23' + (i + 2))); ck(hs.filter(r => r.t === 'host').length === 2 && hs[2].why === 'many', 'two open races from one address'); const g = await visit('1.0.4.6'); let many = 0; for (let i = 0; i < 18; i++) { const r = await g.ask({ t: 'join', code: 'ZZZ234', name: 'x' }, 'no'); if (r.why === 'many') many++; } ck(many >= 2, 'fifteen tries to join, then one in 40 seconds'); await leave();
    relay.down = true; const d = await visit('1.0.4.7'); ck((await host(d, 'DWN234')).why === 'relay' && (await visit('1.0.4.8')).list.length === 0, 'the relay is out of order: no race, nothing in the list'); relay.down = false; await leave(); await stop();
  },
  // The moderation is in its place: a ban and a closed switch, set as an admin sets them, hold at the door of the Worker that
  // will be uploaded. Its own test does that (test-mod/door.mjs); here is only made sure that it is there, that it has run to
  // the end, and that these checks were in it. With a stand-in in src/gate.js or src/live.js this fails, and is meant to
  async door() {
    const src = f => fs.readFileSync(path.join(here, 'src', f), 'utf8'), has = f => fs.existsSync(path.join(here, f));
    ck(!/STAND-IN/.test(src('gate.js')) && /from '\.\/mod\.js'/.test(src('gate.js')), 'src/gate.js is the moderation\'s, not the stand-in'); ck(has('src/live.js') && /from '\.\/open\.js'/.test(src('live.js')), 'src/live.js knows the open races'); if (!ck(has('test-mod/door.mjs'), 'the moderation\'s test of the door is there')) return;
    const r = spawnSync(process.execPath, [path.join(here, 'test-mod/door.mjs')], { cwd: path.join(here, 'test-mod'), encoding: 'utf8', timeout: 900e3, env: Object.assign({}, process.env, { WRANGLER: WR }) }), out = String(r.stdout), passed = w => out.split('\n').some(l => l.startsWith('ok ') && l.includes(w));
    ck(r.status === 0, 'a real door: all of its checks' + (r.status === 0 ? '' : '\n' + out.split('\n').filter(l => !l.startsWith('ok ')).join('\n').slice(0, 2000)));
    ck(passed('and holds at the door'), 'a banned player is refused'); ck(passed('a banned host\'s race closes') && passed('and no other opens'), 'a banned host too'); ck(passed('open races off: shut'), 'a closed switch shuts it'); ck(passed('the admin sees both'), 'the admin sees who is in a race');
  },
  // other limits, so that they are reached: a silent host, the relay's account, the day
  async wall() {
    relay.given.length = relay.void.length = 0; await start({ TURN_KEY_ID: 'testkey', TURN_KEY_API_TOKEN: 'testsecret', STALE: 2500, SWEEP: 1000, RELAY_GB: 0.74, SLOW: 7, STOP: 11 });
    const h = await visit('1.0.5.1'), w = await visit('1.0.5.2'); await host(h, 'SLN234'); await w.until(() => w.list.length); const beat = setInterval(() => h.say('ping'), 500); await wait(4000); ck(w.list.length === 1 && h.pongs > 4, 'a host that gives a sign of life stays'); clearInterval(beat); ck(await w.until(() => !w.list.length, 6000), 'one that falls silent is gone from the list by itself');
    // (0.29 GB are booked for a host, 0.083 for a guest: 0.74 are enough for two hosts and one guest)
    const a = await visit('1.0.5.3'), ra = await host(a, 'WLL234'), alive = setInterval(() => a.say('ping'), 500); const g = await visit('1.0.5.4'), q = await join(g, a, 'WLL234'); ck(ra.t === 'host' && q.offer && q.offer.ice, 'within the account: a host and a guest'); const g2 = await visit('1.0.5.5'); await join(g2, a, 'WLL234'); ck(g2.got.some(m => m.t === 'no' && m.why === 'spent'), 'the month\'s share of the relay is spent: nobody else gets a login'); const b = await visit('1.0.5.6'); ck((await host(b, 'WLM234')).why === 'spent', 'nor a new host');
    clearInterval(alive); a.say({ t: 'shut' }); await wait(500); ck((await host(b, 'WLM235')).t === 'host', 'what was not used comes back when a login is void');
    const c = await visit('1.0.5.7'); ck(c.up && c.first.again === 60, 'many visitors today: browsers are told to wait longer'); const rest = []; for (let i = 0; i < 6; i++) rest.push(await visit('1.0.6.' + i)); ck(rest.at(-1).no === 'busy' && rest.at(-1).first.again > 0, 'the day\'s number is reached: no list until midnight UTC'); ck((await visitRoom()).ok, 'and a private room still opens'); await leave(); await stop();
  },
};
const visitRoom = () => new Promise(done => { const ws = new WebSocket(`ws://127.0.0.1:${PORT}/room/ABC234?host=${KEY}`, { headers: { Origin: 'http://localhost:8961' } }); ws.onmessage = e => { done({ ok: JSON.parse(e.data).t === 'ok' }); ws.close(); }; ws.onclose = () => done({}); });
try { for (const k in T) if (!process.env.ONLY || process.env.ONLY.split(',').includes(k)) { console.log('--- ' + k); await T[k](); } } catch (e) { console.log('FAIL ' + (e.stack || e)); bad++; } finally { await leave(); await stop(); turn.close(); }
const door = !process.env.ONLY || process.env.ONLY.split(',').includes('door');
console.log((bad ? bad + ' failed' : 'all good') + (door ? '' : '. NOT CHECKED: whether the moderation stands at the door (leave ONLY out before anything is uploaded)')); process.exit(bad ? 1 : 0);
