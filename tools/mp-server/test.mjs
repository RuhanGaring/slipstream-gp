// node test.mjs [ws://127.0.0.1:8970]   against `wrangler dev --local` (README.md)
const base = process.argv[2] || 'ws://127.0.0.1:8970', wait = ms => new Promise(r => setTimeout(r, ms)); let bad = 0;
const ck = (ok, what) => { console.log((ok ? 'ok   ' : 'FAIL ') + what); if (!ok) bad++; };
const open = (path, origin = 'http://localhost:8961') => new Promise(ok => { const ws = new WebSocket(base + path, { headers: { Origin: origin } }), w = { ws, got: [], up: false, closed: '' }; ws.onopen = () => { w.up = true; ok(w); }; ws.onmessage = e => w.got.push(e.data === 'pong' ? 'pong' : JSON.parse(e.data)); ws.onclose = e => { w.up = false; w.closed = e.reason || String(e.code); ok(w); }; ws.onerror = () => {}; w.say = m => ws.send(typeof m === 'string' ? m : JSON.stringify(m)); });
const R = '/room/ABC234';
ck(!(await open(R)).up, 'a room without a host is not there'); ck(!(await open('/room/ab')).up, 'a code that is none is refused'); ck(!(await open(R + '?host=1', 'https://elsewhere.example')).up, 'another page is refused');
const h = await open(R + '?host=1'); ck(h.up, 'the host opens a room'); ck(!(await open(R + '?host=1')).up, 'a second host is refused');
const a = await open(R), b = await open('/room/abc234'); ck(a.up && b.up, 'two guests come in, capitals or not');
a.say({ t: 'join', from: 'aaaa' }); b.say({ t: 'join', from: 'bbbb' }); await wait(200); ck(h.got.length === 2 && h.got[0].from === 'aaaa', 'the host hears of both');
h.say({ t: 'offer', to: 'aaaa', code: 'slip-x' }); await wait(200); ck(a.got.length === 1 && a.got[0].code === 'slip-x' && b.got.length === 0, 'an offer reaches the one it is for and nobody else');
b.say({ t: 'answer', from: 'aaaa', code: 'false' }); await wait(200); ck(h.got.length === 2, 'a guest cannot speak for another'); a.say({ t: 'answer', from: 'aaaa', code: 'slip-y' }); await wait(200); ck(h.got.length === 3 && h.got[2].code === 'slip-y', 'the answer reaches the host');
a.say('ping'); await wait(200); ck(a.got.includes('pong'), 'a sign of life is answered'); b.say('x'.repeat(5000)); await wait(300); ck(!b.up, 'a message too long ends that connection');
for (let i = 0; i < 10; i++) if (a.up) a.say({ t: 'answer', from: 'aaaa', code: 'n' + i }); await wait(300); ck(!a.up && h.got.length < 10, 'so does a flood');
const c = await open(R); h.ws.close(); await wait(500); ck(c.ws.readyState > 1, 'when the host goes, so do the guests'); ck(!(await open(R)).up, 'and the room is gone');
process.exit(bad ? 1 : 0);
