// node test.mjs [ws://127.0.0.1:8970]   against `npm run dev` (README.md)
const base = process.argv[2] || 'ws://127.0.0.1:8970', wait = ms => new Promise(r => setTimeout(r, ms)); let bad = 0;
const ck = (ok, what) => { console.log((ok ? 'ok   ' : 'FAIL ') + what); if (!ok) bad++; };
// (in: the server has said ok; no: the reason it turned this one away with)
const open = (path, origin = 'http://localhost:8961') => new Promise(done => { const ws = new WebSocket(base + path, { headers: { Origin: origin } }), w = { ws, got: [], in: false, up: false, no: '' }; ws.onmessage = e => { const m = e.data === 'pong' ? 'pong' : JSON.parse(e.data); if (m.t === 'ok') { w.in = w.up = true; done(w); } else if (m.t === 'no' && !w.in) { w.no = m.why; done(w); } else w.got.push(m); }; ws.onclose = () => { w.up = false; done(w); }; ws.onerror = () => {}; w.say = m => ws.send(typeof m === 'string' ? m : JSON.stringify(m)); });
const R = '/room/ABC234', K = 'a1b2c3d4e5f6a7b8c9d0', K2 = 'zzzzzzzzzzzzzzzzzzzz', H = R + '?host=' + K;
ck((await open(R)).no === 'none', 'a room without a host is not there, and the page is told so'); ck(!(await open('/room/ab')).in, 'a code that is none is refused'); ck(!(await open(H, 'https://elsewhere.example')).in, 'another page is refused'); ck((await open(R + '?host=1')).no === 'taken', 'a host without a proper key is refused');
let h = await open(H); ck(h.in, 'the host opens a room'); ck((await open(R + '?host=' + K2)).no === 'taken', 'another host is refused');
const a = await open(R), b = await open('/room/abc234'); ck(a.in && b.in, 'two guests come in, capitals or not');
a.say({ t: 'join', from: 'aaaa' }); b.say({ t: 'join', from: 'bbbb' }); await wait(200); ck(h.got.length === 2 && h.got[0].from === 'aaaa', 'the host hears of both');
h.say({ t: 'offer', to: 'aaaa', code: 'slip-x' }); await wait(200); ck(a.got.length === 1 && a.got[0].code === 'slip-x' && b.got.length === 0, 'an offer reaches the one it is for and nobody else');
b.say({ t: 'answer', from: 'aaaa', code: 'false' }); await wait(200); ck(h.got.length === 2, 'a guest cannot speak for another'); a.say({ t: 'answer', from: 'aaaa', code: 'slip-y' }); await wait(200); ck(h.got.length === 3 && h.got[2].code === 'slip-y', 'the answer reaches the host');
const h2 = await open(H); await wait(300); ck(h2.in && !h.up && a.up, 'the host comes back with its key: the old socket goes, the guests stay'); h = h2; b.say({ t: 'answer', from: 'bbbb', code: 'slip-z' }); await wait(200); ck(h.got.length === 1, 'and the new socket hears the guests');
h.say({ t: 'open', v: false }); await wait(200); ck((await open(R)).no === 'racing', 'shut during a race'); h.say({ t: 'open', v: true }); await wait(200); const d = await open(R); ck(d.in, 'open again after it');
a.say('ping'); await wait(200); ck(a.got.includes('pong'), 'a sign of life is answered'); b.say('x'.repeat(5000)); await wait(300); ck(!b.up, 'a message too long ends that connection');
const n = h.got.length; for (let i = 0; i < 10; i++) if (a.up) a.say({ t: 'answer', from: 'aaaa', code: 'n' + i }); await wait(300); ck(!a.up && h.got.length - n < 7, 'so does a flood');
const many = []; for (let i = 0; i < 26; i++) many.push(await open(R)); ck(many.some(g => g.no === 'full') && many.filter(g => g.in).length <= 24, 'at most 24 at once'); many.forEach(g => g.ws.close()); await wait(300);
const c = await open(R); h.ws.close(); await wait(500); ck(c.ws.readyState > 1, 'when the host goes, so do the guests'); ck((await open(R)).no === 'none', 'and the room is gone');
process.exit(bad ? 1 : 0);
