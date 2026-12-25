// Multiplayer: the players' machines joined to one another, the lobby, and the shared clock (docs/multiplayer.md).
// One player hosts; every other player's browser holds one direct connection to the host's (WebRTC), the host in the
// middle. The race itself is js/netsim.js, on the race's own thread; this file only carries its packets.
// Nothing here runs, and no connection is opened, until a player clicks Host or Join.
//
// Everything that comes in is another person's: it is measured, checked and clamped before anything uses it, never
// shown as markup and never run. What does not fit is dropped and counted.
(function (G) {
  'use strict';
  const F1 = G.F1, U = F1.U, NS = F1.NetSim, NetPrint = F1.NetPrint, NetSame = F1.NetSame;
  if (!NS || !G.document) return;
  const BUILD = (/[?&]v=([\w.-]+)/.exec((document.currentScript && document.currentScript.src) || '') || [])[1] || 'dev';
  const CFG = {
    MAX: 8, // players, the host among them
    GRID: 6500, // ms the grid is shown for after a qualifying, at least
    LIGHTS: 20000, // ms the first light waits at most for a computer that is still busy
    THREAD: 100000, // ms the race's own thread may take to build the race: less than the others wait for this machine
    SILENT: 15000, // ms without a word from a machine before that race stops waiting for it (as long as in a race)
    // Who is asked "what is my address as seen from outside?". Needed to connect across the internet, not on one network.
    // The server asked sees the player's address and nothing else. Empty: only players on the same network can connect.
    stun: ['stun:stun.cloudflare.com:3478', 'stun:stun.l.google.com:19302'],
    // The room server (tools/mp-server), for short room codes: '' is off. For example 'wss://rooms.example.com'
    cloud: 'wss://slipstream-rooms.ruhanopogi.workers.dev',
    back: 180, // s a room waits for a host who is gone: so long the guests try its code again, and so long the host's page, loaded anew, opens it by itself (js/netplay.js)
  };
  const PROTO = 1, MSG = 16384, now = () => performance.now();
  const num = (x, lo, hi) => typeof x === 'number' && x >= lo && x <= hi, int = (x, lo, hi) => Number.isInteger(x) && x >= lo && x <= hi, str = (x, n) => typeof x === 'string' && x.length <= n;
  const hash16 = s => { let h = 2166136261; for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619); return (h ^ h >>> 16) & 65535; };

  // ---------- the codes ----------
  // A browser describes how it can be reached in some 600 letters. Nearly all of it is the same every time; what is not
  // (a name and a password for this one connection, the fingerprint of its key, its addresses) goes into about 100
  // bytes, some 130 letters. The word in front lets a code be found in whatever text it was pasted with.
  const WORD = 'slip-', B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  const b64u = u8 => btoa(String.fromCharCode(...u8)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  const unb64u = s => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
  const Codes = {
    // kind 0 an invitation, 1 an answer; id ties an answer to its invitation
    pack(kind, id, sdp) {
      const g = re => (re.exec(sdp) || [])[1], out = [];
      const six = s => { out.push(s.length); let acc = 0, n = 0; for (const c of s) { const v = B64.indexOf(c); if (v < 0) throw new Error('odd letter'); acc = acc << 6 | v; n += 6; while (n >= 8) { n -= 8; out.push(acc >> n & 255); } acc &= (1 << n) - 1; } if (n) out.push(acc << (8 - n) & 255); };
      const v = hash16(BUILD);
      out.push(PROTO << 4 | kind, v >> 8, v & 255, id >> 8, id & 255);
      six(g(/a=ice-ufrag:(\S+)/)); six(g(/a=ice-pwd:(\S+)/));
      const fp = g(/a=fingerprint:sha-256 ([0-9A-F:]+)/i).split(':').map(h => parseInt(h, 16)); if (fp.length !== 32) throw new Error('no fingerprint'); out.push(...fp);
      const C = [], left = { host: 3, srflx: 2, relay: 1 };
      for (const m of sdp.matchAll(/a=candidate:\S+ 1 udp \d+ (\S+) (\d+) typ (\w+)/gi)) {
        const T = ['host', 'srflx', 'relay'].indexOf(m[3]); if (T < 0 || !left[m[3]]) continue;
        const a = addr(m[1]); if (!a) continue;
        left[m[3]]--; C.push([T << 4 | a[0], ...a[1], m[2] >> 8, m[2] & 255]);
      }
      out.push(C.length); for (const c of C) out.push(...c);
      const sum = hash16(String.fromCharCode(...out)); out.push(sum >> 8, sum & 255);
      return WORD + b64u(Uint8Array.from(out));
    },
    // the first code in a text: { kind, id, same (made by this version of the game), sdp }, or { err }
    read(text) {
      const m = new RegExp(WORD + '([A-Za-z0-9_-]{60,700})').exec(String(text || '').slice(0, 5000));
      if (!m) return { err: 'none' };
      let b; try { b = unb64u(m[1]); } catch (e) { return { err: 'cut' }; }
      const n = b.length - 2; if (n < 50 || hash16(String.fromCharCode(...b.subarray(0, n))) !== (b[n] << 8 | b[n + 1])) return { err: 'cut' };
      if (b[0] >> 4 !== PROTO) return { err: 'version' };
      let p = 5; const kind = b[0] & 15, same = (b[1] << 8 | b[2]) === hash16(BUILD), id = b[3] << 8 | b[4];
      const six = () => { const L = b[p++]; if (L > 64) throw 0; let s = '', acc = 0, k = 0; while (s.length < L) { if (k < 6) { acc = acc << 8 | b[p++]; k += 8; } k -= 6; s += B64[acc >> k & 63]; acc &= (1 << k) - 1; } return s; };
      try {
        const uf = six(), pw = six(), fp = [...b.subarray(p, p += 32)].map(v => v.toString(16).padStart(2, '0').toUpperCase()).join(':'), L = [];
        const pri = [2122260223, 1685987071, 41885439], N = b[p++]; if (N > 8) throw 0;
        for (let i = 0; i < N; i++) {
          const t = b[p] >> 4, f = b[p++] & 15, len = f === 4 ? 4 : 16; if (t > 2 || ![4, 6, 9].includes(f)) throw 0;
          const q = b.subarray(p, p += len), hex = [...q].map(v => v.toString(16).padStart(2, '0')).join('');
          const ip = f === 4 ? q.join('.') : f === 6 ? hex.match(/.{4}/g).join(':') : hex.replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/, '$1-$2-$3-$4-$5') + '.local', port = b[p++] << 8 | b[p++];
          if (!port) throw 0;
          L.push(`a=candidate:${i + 1} 1 udp ${pri[t] - i * 256} ${ip} ${port} typ ${['host', 'srflx', 'relay'][t]}${t ? ' raddr 0.0.0.0 rport 0' : ''}`);
        }
        if (p !== n) throw 0;
        const sdp = ['v=0', 'o=- 1' + id + ' 2 IN IP4 127.0.0.1', 's=-', 't=0 0', 'a=group:BUNDLE 0', 'm=application 9 UDP/DTLS/SCTP webrtc-datachannel', 'c=IN IP4 0.0.0.0', ...L,
          'a=ice-ufrag:' + uf, 'a=ice-pwd:' + pw, 'a=fingerprint:sha-256 ' + fp, 'a=setup:' + (kind ? 'active' : 'actpass'), 'a=mid:0', 'a=sctp-port:5000', 'a=max-message-size:65536', ''].join('\r\n');
        return { kind, id, same, sdp, cand: L };
      } catch (e) { return { err: 'cut' }; }
    },
  };
  // an address as bytes: [4, 4 bytes], [6, 16 bytes], or [9, 16 bytes] for the made up name a browser gives instead of a
  // computer's address on its own network
  function addr(a) {
    let m = /^(\d+)\.(\d+)\.(\d+)\.(\d+)$/.exec(a); if (m) return [4, m.slice(1).map(Number)];
    m = /^([0-9a-f]{8})-([0-9a-f]{4})-([0-9a-f]{4})-([0-9a-f]{4})-([0-9a-f]{12})\.local$/i.exec(a); if (m) return [9, m.slice(1).join('').match(/../g).map(h => parseInt(h, 16))];
    if (!/^[0-9a-f:]+$/i.test(a)) return null;
    const [l, r] = a.split('::'), L = l ? l.split(':') : [], R = r ? r.split(':') : [], w = r === undefined ? L : [...L, ...Array(Math.max(0, 8 - L.length - R.length)).fill('0'), ...R];
    if (w.length !== 8) return null;
    return [6, w.flatMap(h => { const v = parseInt(h, 16); return [v >> 8, v & 255]; })];
  }

  // ---------- a connection ----------
  // What the session needs of one, whatever carries it: up, state(bytes) for what may be lost, event(list) for what must
  // arrive, close(); and it calls onup, onstate(ArrayBuffer), onevent(text), ondown. (A relay through the room server for
  // players no direct connection can be made to would be a second class with these same names.)
  class Direct {
    // (relay: a login for a relay, in an open race: then nothing goes any other way, and neither side learns the other's address)
    constructor(relay) {
      this.up = false; this.gone = false; this.born = now(); this.relay = !!relay;
      const pc = this.pc = new RTCPeerConnection(relay ? { iceServers: [relay], iceTransportPolicy: 'relay' } : { iceServers: CFG.stun.length ? [{ urls: CFG.stun.slice() }] : [] });
      // (two channels: one that never sends again and never waits, for where the cars are; one that always arrives, in order)
      this.s = pc.createDataChannel('s', { ordered: false, maxRetransmits: 0, negotiated: true, id: 1 });
      this.e = pc.createDataChannel('e', { negotiated: true, id: 2 });
      this.s.binaryType = 'arraybuffer';
      const open = () => { if (!this.up && !this.gone && this.s.readyState === 'open' && this.e.readyState === 'open') { this.up = true; clearInterval(this.keep); if (this.onup) this.onup(); } };
      this.s.onopen = this.e.onopen = open;
      this.s.onmessage = m => { if (m.data instanceof ArrayBuffer && this.onstate) this.onstate(m.data); };
      this.e.onmessage = m => { if (typeof m.data === 'string' && this.onevent) this.onevent(m.data); };
      this.s.onclose = this.e.onclose = () => this.down();
      pc.onconnectionstatechange = () => { if (pc.connectionState === 'closed' || this.up && pc.connectionState === 'failed') this.down(); };
    }
    // (more: given when the other side can still be told of addresses that are found later. Then it is enough to have waited
    // for the first one from outside, or a second, and more(sdp) follows if others turn up. Without it three seconds)
    async gather(more) {
      const pc = this.pc, done = () => pc.iceGatheringState === 'complete', at = () => pc.localDescription.sdp, n = t => (t.match(/a=candidate:/g) || []).length;
      const until = ms => new Promise(r => { if (done()) return r(); const t = setTimeout(r, ms); pc.addEventListener('icegatheringstatechange', () => { if (done()) { clearTimeout(t); r(); } }); if (more) pc.addEventListener('icecandidate', e => { if (e.candidate && e.candidate.type === (this.relay ? 'relay' : 'srflx')) setTimeout(r, 60); }); });
      await until(more ? 1000 : 3000); const sdp = at();
      if (more && !done()) {
        let told = false; const tell = () => { if (told) return; told = true; clearTimeout(t); if (!this.gone && !this.up && n(at()) > n(sdp)) more(at()); }, t = setTimeout(tell, 6000);
        pc.addEventListener('icegatheringstatechange', () => { if (done()) tell(); });
      }
      return sdp;
    }
    // addresses of the other side's that came later
    add(code) { for (const c of code.cand) this.pc.addIceCandidate({ candidate: c.slice(2), sdpMid: '0', sdpMLineIndex: 0 }).catch(() => {}); }
    async offer(id, more) { await this.pc.setLocalDescription(await this.pc.createOffer()); return Codes.pack(0, id, await this.gather(more && (t => more(Codes.pack(0, id, t))))); }
    async answer(code, more) {
      await this.pc.setRemoteDescription({ type: 'offer', sdp: code.sdp });
      await this.pc.setLocalDescription(await this.pc.createAnswer());
      const out = Codes.pack(1, code.id, await this.gather(more && (t => more(Codes.pack(1, code.id, t)))));
      // (the answer may take the host minutes to paste: the addresses are offered again meanwhile, or the browser gives up)
      this.keep = setInterval(() => { if (!this.gone) this.add(code); }, 8000);
      return out;
    }
    // The same connection by another login (js/netopen.js: the old one runs out): the host's side with the new login alone, then
    // the guest's with it and the host's code, then the host's accept(). What is on its way meanwhile is not lost
    async renew(relay, id, code) {
      const pc = this.pc; pc.setConfiguration({ iceServers: [relay], iceTransportPolicy: 'relay' });
      if (code) { await pc.setRemoteDescription({ type: 'offer', sdp: code.sdp }); await pc.setLocalDescription(await pc.createAnswer()); } else await pc.setLocalDescription(await pc.createOffer({ iceRestart: true }));
      for (let k = 0; k < 100 && !this.gone && !/a=candidate:/.test(pc.localDescription.sdp); k++) await new Promise(r => setTimeout(r, 60));
      return Codes.pack(code ? 1 : 0, id, pc.localDescription.sdp);
    }
    accept(code) { return this.pc.setRemoteDescription({ type: 'answer', sdp: code.sdp }); }
    // (states wait for nobody: with a queue building up the next one is worth more than this one)
    state(u8) { if (this.up && this.s.bufferedAmount < 20000) try { this.s.send(u8); } catch (e) { /* closing */ } }
    event(m) { if (this.up) try { this.e.send(JSON.stringify(m)); } catch (e) { /* closing */ } }
    down() { if (this.gone) return; this.gone = true; this.up = false; clearInterval(this.keep); const f = this.ondown; this.ondown = this.onup = this.onstate = this.onevent = null; if (f) f(); try { this.pc.close(); } catch (e) { /* closed */ } }
    // (what was sent last is given a moment to leave)
    close() { const f = this.ondown; this.ondown = null; this.onstate = this.onevent = null; if (this.gone) return; setTimeout(() => this.down(), 300); void f; }
  }

  // ---------- meeting ----------
  // How the two descriptions are exchanged. By hand: Session.invite and Session.answer below. Or through a room, where a
  // "wire" carries them: a BroadcastChannel between windows of one browser (tests), or a WebSocket to the room server.
  // A wire has send(object), onmsg, ondown, close().
  function localWire(room) {
    const ch = new BroadcastChannel('slip-room-' + room), w = { send: o => ch.postMessage(o), close: () => ch.close() };
    ch.onmessage = e => { if (w.onmsg) w.onmsg(e.data); };
    return Promise.resolve(w);
  }
  // (key: the host's, which lets it back into its own room. The server's first word is ok, or no and why. What fails, fails
  // with why: none, full, racing or taken as the server says, and server when there is none to be had within ms, three
  // seconds if nothing is said)
  function cloudWire(room, key, ms) {
    return new Promise((ok, no) => {
      let ws, inside = false; const err = why => Object.assign(new Error('room server: ' + why), { why });
      try { ws = new WebSocket(CFG.cloud.replace(/\/$/, '') + '/room/' + room + (key ? '?host=' + key : '')); } catch (e) { no(err('server')); return; }
      const end = why => { clearTimeout(late); clearInterval(w.t); if (!inside) no(err(why)); else if (w.ondown) { const f = w.ondown; w.ondown = null; f(why); } };
      const w = { send: o => { if (ws.readyState === 1) ws.send(JSON.stringify(o)); }, close: () => { w.ondown = w.onmsg = null; clearInterval(w.t); ws.close(); } }, late = setTimeout(() => { end('server'); ws.close(); }, ms || 3000);
      ws.onmessage = e => {
        w.at = now(); if (typeof e.data !== 'string' || e.data.length > 1600 || e.data === 'pong') return; let m; try { m = JSON.parse(e.data); } catch (x) { return; }
        if (!FROM_ROOM.some(f => f(m))) return;
        if (inside) { if (m.t !== 'ok' && w.onmsg) w.onmsg(m); return; }
        if (m.t === 'no') { end(m.why); ws.close(); } else if (m.t === 'ok') { inside = true; clearTimeout(late); w.t = setInterval(() => { if (now() - w.at > 60000) { end('server'); ws.close(); } else if (ws.readyState === 1) ws.send('ping'); }, 25000); ok(w); }
      };
      ws.onclose = e => end(e.code === 4000 && ROOM_NO.includes(e.reason) ? e.reason : 'server');
    });
  }
  // a room's code: six letters and digits, without those that are easily taken for one another (I, O, 0, 1)
  const ROOM = /^[A-HJ-NP-Z2-9]{6}$/, ROOM_LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789', ROOM_NO = ['none', 'full', 'racing', 'taken'];
  const someOf = (n, L) => { const a = new Uint8Array(n); crypto.getRandomValues(a); return [...a].map(v => L[v % L.length]).join(''); };
  // the code in what somebody typed or pasted, as such or in a room's link: '' if there is none
  const roomOf = text => { const t = String(text || '').slice(0, 5000), m = /[?&]room=([a-z0-9]{6})(?![a-z0-9])/i.exec(t), c = (m ? m[1] : t.replace(/[\s-]/g, '')).toUpperCase(); return ROOM.test(c) ? c : ''; };

  // ---------- circuits ----------
  // The same circuit on every machine: a fingerprint of all that a race on it depends on.
  const Check = {
    cache: new Map(),
    sha: async parts => {
      let n = 0; for (const p of parts) n += p.byteLength; const all = new Uint8Array(n); n = 0;
      for (const p of parts) { all.set(new Uint8Array(p.buffer || p, p.byteOffset || 0, p.byteLength), n); n += p.byteLength; }
      return [...new Uint8Array(await crypto.subtle.digest('SHA-256', all))].slice(0, 16).map(v => v.toString(16).padStart(2, '0')).join('');
    },
    // a circuit the game builds: its road, walls, kerbs, pit lane, grid and timing lines, to the millimetre
    built(tr) {
      const q = [];
      const put = a => { const o = new Int32Array(a.length); for (let i = 0; i < a.length; i++) { const v = +a[i]; o[i] = v === v && Math.abs(v) < 2e6 ? Math.round(v * 1000) : 0x7fffffff; } q.push(o); };
      const deep = v => { if (v == null || typeof v === 'function' || typeof v === 'string') return; if (typeof v !== 'object') put([v]); else if (ArrayBuffer.isView(v)) put(v); else for (const k of Object.keys(v).sort()) deep(v[k]); };
      for (const k of ['N', 'L', 'x', 'y', 'z', 'hwA', 'bank', 'kerbL', 'kerbR', 'kerbH', 'runT', 'runW', 'barr', 'pit', 'sectors', 'drs', 'grid', 'dir']) deep(tr[k]);
      return Check.sha(q);
    },
    // The same circuit as numbers, for when the fingerprints differ: browsers may work out a sine differently in its last
    // digit, which a fingerprint cannot forgive. The mean of every 12 steps of the road (some 25 m) in centimetres: where
    // it runs, how high and how wide, which must agree to 3 cm; then walls, run-off, kerbs, pit lane, grid and timing
    // lines, of which one in a hundred may differ (an edge that falls one step further on).
    shape(tr) {
      const N = tr.N, B = 12, q = [0, 0], cm = v => (v === v && Math.abs(v) < 2e7 ? Math.round(v * 100) : 0x7fffffff);
      const deep = v => { if (v == null || typeof v === 'function' || typeof v === 'string') return; if (typeof v !== 'object') q.push(cm(+v)); else if (v.length === N && typeof v[0] === 'number') { for (let i = 0; i < N; i += B) { let s = 0, n = 0; for (let k = i; k < i + B && k < N; k++, n++) s += v[k]; q.push(cm(s / n)); } } else for (const k of ArrayBuffer.isView(v) ? v.keys() : Object.keys(v).sort()) deep(v[k]); };
      for (const k of ['N', 'L', 'x', 'y', 'z', 'hwA']) deep(tr[k]); q[0] = q.length;
      for (const k of ['bank', 'kerbL', 'kerbR', 'kerbH', 'runT', 'runW', 'barr', 'pit', 'sectors', 'drs', 'grid', 'dir']) deep(tr[k]); q[1] = q.length;
      return Int32Array.from(q);
    },
    alike(a, b) {
      if (a.length !== b.length || a.length < 100 || a[0] !== b[0]) return false; let off = 0, run = 0;
      for (let i = 2; i < a.length; i++) if (Math.abs(a[i] - b[i]) > 3) { if (i < a[0] || ++run > 2) return false; off++; } else run = 0;
      return off <= (a.length - a[0]) * 0.01;
    },
    // { state: 'ok', print } or { state: 'none' } (this machine does not have it) for a circuit's id
    of(id) {
      const imp = F1.ACImport && F1.ACImport.entry(id), key = id + (imp ? '@' + imp.at : '');
      if (!Check.cache.has(key)) {
        const p = (async () => {
          if (imp) return { state: 'ok', print: await F1.ACImport.print(id) };
          let def = null; try { def = F1.Tracks.byId(id); } catch (e) { /* an id that builds nothing */ } if (!def || def.imported) return { state: 'none' };
          if (F1.Tracks.fetchFor) await F1.Tracks.fetchFor(id); // (a circuit no list offers any more: its data first, js/defaults.js)
          await (F1.RealTracks ? F1.RealTracks.load(id) : null);
          const tr = await (F1.Gen2Pool && F1.Gen2Pool.track ? F1.Gen2Pool.track(id) : F1.Race.getTrack(id));
          return { state: 'ok', print: await Check.built(tr && tr.x ? tr : F1.Race.getTrack(id)) };
        })();
        p.catch(() => Check.cache.delete(key)); Check.cache.set(key, p);
      }
      return Check.cache.get(key);
    },
  };

  // ---------- the settings of a race ----------
  const TRACK_ID = /^[\w.@:+-]{1,120}$/;
  // (js/netset.js: every rule, its values, what goes together)
  const { SETS, clean: cleanSet } = F1.NetSet;

  // ---------- what a message may look like ----------
  // One table each way, checked before anything else happens with a message (js/netsim.js fits). What is not in it, or has
  // one item of the wrong type, is dropped. What may stand in it is judged where it is used. (r: the race's own, js/netsim.js)
  const { is, fits } = NS, NUM = is.int(0, 1e6), RN = is.int(0, 255), IDENT = is.text(120, TRACK_ID), NAME = is.text(200), OPT = f => is.or(is.nil, f), TRK = is.one('ok', 'none', 'diff', 'busy');
  const WHO = { name: NAME, team: is.int(0, 99), driver: is.int(0, 1), ready: is.or(is.nil, is.bool), kit: is.or(is.nil, is.int(0, 1023)) };
  const FROM_GUEST = {
    hello: is.row(is.any, is.obj(Object.assign({ p: is.int(0, 1e6), v: is.text(80) }, WHO))), me: is.row(is.any, is.obj(WHO)), p: is.row(is.any, is.num(0, 1e12), is.num(0, 60000)),
    shape: is.row(is.any, NUM), prep: is.row(is.any, NUM, is.int(0, 100)), trk: is.row(is.any, NUM, TRK),
    loaded: is.row(is.any, RN, NetPrint.fits), line: is.row(is.any, NUM), back: is.row(is.any, RN), fit: is.row(is.any, RN),
    r: is.row(is.any, RN, is.list(1, 20, is.any)), bye: is.row(is.any),
  };
  const PLAYER = is.row(is.int(0, 99), NAME, is.int(0, 99), is.int(0, 1), is.bit, TRK, is.num(0, 60000), is.bit, is.int(0, 100), is.int(0, 1023)), CARNO = is.int(0, 19), BYCAR = f => x => is.obj({})(x) && Object.keys(x).length <= 20 && Object.keys(x).every(k => /^1?\d$/.test(k) && f(x[k]));
  const START = is.obj({ rn: is.int(1, 255), cars: is.list(2, 20, is.row(is.int(0, 99), is.int(0, 1))), who: BYCAR(is.int(0, 99)), names: BYCAR(NAME), codes: OPT(BYCAR(is.text(3))), grid: is.list(2, 20, CARNO), hold: is.num(0.2, 5), seed: is.int(1, 65535), track: IDENT, set: is.obj({}), q: OPT(is.one(0, 1, 5)), best: OPT(is.list(2, 20, is.num(0, 1e5))) }); // (q: this is the qualifying before the race; best: the race after it, and each car's time, 0 none)
  const FROM_HOST = {
    q: is.row(is.any, is.num(0, 1e12), OPT(is.num(-2000, 1e9)), is.num(0, 1), is.bit), hi: is.row(is.any, is.int(1, 99)),
    go: is.or(is.row(is.any, RN), is.row(is.any, RN, is.list(1, 20, CARNO))), late: is.row(is.any, RN), no: is.row(is.any, is.text(20)),
    end: is.row(is.any),
    lobby: is.row(is.any, is.obj({ players: is.list(1, 99, PLAYER), track: OPT(is.obj({ n: NUM, id: IDENT, name: NAME, kind: is.one('import', 'made', 'game'), print: is.text(64), line: is.text(40, /^[a-z0-9-]*$/) })), set: is.obj({}), state: is.text(20), odd: is.list(0, CFG.MAX, is.row(is.int(0, 99), is.one(...Object.keys(NetPrint.PARTS)))) })),
    again: is.row(is.any, START, is.text(40, /^[a-z0-9-]*$/)), line: is.row(is.any, NUM, is.int(0, 30), is.int(1, 30), is.text(MSG)), odd: is.row(is.any, RN),
    start: is.row(is.any, START),
    shape: is.row(is.any, NUM, is.text(MSG * 3)), r: is.row(is.any, RN, is.list(1, 20, is.any)),
  };

  // (what the room server may say, and what others may say through it: as little trusted as the rest)
  const WHOM = is.text(16, /^[a-z0-9]{4,16}$/), CODE1 = is.text(900, /^slip-[\w-]+$/);
  const FROM_ROOM = [{ t: is.one('ok') }, { t: is.one('no'), why: is.one(...ROOM_NO) }, { t: is.one('join'), from: WHOM }, { t: is.one('answer'), from: WHOM, code: CODE1 }, { t: is.one('offer'), to: WHOM, code: CODE1 }].map(f => is.obj(f));

  // ---------- what other files add to a room (js/netplay.js) ----------
  // Net.plug(kind, { guest, host, take, enter, lost, start, back, end }): a message of its own and the moments of a session.
  // Also size, needs, order, late: answers to questions of the session's (rule below).
  //   guest, host: the shape of what a guest, the host may send (netsim.js is, fits); without it that side may send nothing
  //   take(ses, data, p): it has come and has that shape; p: the player it is from (on the host's machine), else null
  //   enter(ses, p), lost(ses, p): on the host's; start(ses, o), back(ses), end(ses, why): on everybody's
  // ses.tellAll(kind, data), ses.tellOne(id, kind, data) from the host, ses.toHost(kind, data) from a guest
  const PLUGS = new Map(), fire = (what, ...a) => { for (const g of PLUGS.values()) if (g[what]) try { g[what](...a); } catch (e) { console.error('net:', e); } };
  FROM_GUEST.x = FROM_HOST.x = is.row(is.any, is.text(12), is.any);
  // what the room's rules say on a question of the session's (the first that has an answer; js/netplay.js)
  const rule = what => { for (const g of PLUGS.values()) if (g[what] !== undefined) return g[what]; return null; };
  const plugged = (ses, side, m, p) => { const g = PLUGS.get(m[1]); if (!g || !g[side] || !g[side](m[2])) { ses.dropped++; return; } if (g.take) g.take(ses, m[2], p); };

  // ---------- a session ----------
  // host: its players (Map: number, player), itself number 0. A guest: one connection, and the lobby as the host tells it
  let S = null, beat = null;
  const listeners = new Set(), changed = () => { for (const f of listeners) f(S); };
  class Session {
    constructor(host, me) {
      this.pub = null; // (an open race, js/netopen.js: its relay login and more)
      this.host = host; this.me = 0; this.state = 'lobby'; this.players = new Map(); this.invites = new Map(); this.link = null; this.note = ''; this.rn = 0; this.race = null; this.over = false;
      this.my = { name: NS.cleanName(me.name) || 'Player', team: me.team | 0, driver: me.driver | 0, ready: false, kit: NetSame.kit() };
      this.track = null;
      this.odd = new Map();
      this.anyway = false;
      this.check = {};
      this.set = cleanSet(me.set);
      this.dropped = 0;
      this.clock = { s: [], off: null, rtt: 0, at: 0, slower: 0, lost: 0, rate: 0, fell: 0, from: 0, prev: null };
      this.pings = new Map();
      if (host) { this.players.set(0, Object.assign({ id: 0, rtt: 0, trk: 'ok' }, this.my)); }
      this.onhide = () => this.bye(); addEventListener('pagehide', this.onhide);
      startBeat();
    }
    // (never by the open road in an open race, whatever else is missing)
    way() { if (this.pub && !this.pub.ice) throw new Error('no relay'); return this.pub ? this.pub.ice : null; }
    list() { return [...this.players.values()].sort((a, b) => a.id - b.id); }
    // may somebody come in now? During a race too, if there is a place to watch from until the next one (js/netplay.js)
    get opened() { return this.state === 'lobby' || !!rule('late'); }
    tellAll(kind, data) { if (this.host) for (const p of this.players.values()) if (p.d) p.d.event(['x', kind, data]); }
    tellOne(id, kind, data) { const p = this.host && this.players.get(id); if (p && p.d) p.d.event(['x', kind, data]); }
    toHost(kind, data) { if (this.link) this.link.event(['x', kind, data]); }
    // ----- host: letting players in -----
    // an invitation for one player: { id, code }. It holds until it is used, or the session ends
    // (from: who in the room it is for; more: see Direct.gather)
    async invite(from, more) {
      const id = 1 + Math.floor(Math.random() * 65534), d = new Direct(this.way()), q = { id, d, code: '', state: 'open', at: now(), from: from || '' };
      this.invites.set(id, q);
      q.code = await d.offer(id, more); if (this.over) { d.down(); throw new Error('over'); }
      this.await(q);
      return q;
    }
    await(q) { const d = q.d; d.onup = () => { this.invites.delete(q.id); this.enter(d); }; d.ondown = () => { q.state = 'failed'; this.invites.delete(q.id); changed(); }; }
    // the answer a player has sent back: '' or what is wrong with it
    async take(text) {
      const c = Codes.read(text); if (c.err) return c.err;
      if (c.kind !== 1) return 'own'; if (!c.same) return 'version';
      const q = this.invites.get(c.id); if (!q) return 'used'; if (q.state !== 'open') return 'used';
      q.state = 'joining'; q.t = now(); changed();
      try { await q.d.accept(c); } catch (e) { q.state = 'open'; return 'cut'; }
      return '';
    }
    enter(d) {
      const p = { id: -1, d, name: '', team: 0, driver: 0, ready: false, trk: 'busy', rtt: 0, heard: now(), at: now(), tok: 400, tokT: now(), stT: 0, stN: 0 };
      d.onevent = t => this.fromGuest(p, t); d.onstate = b => this.states(p, b); d.ondown = () => this.lost(p);
      setTimeout(() => { if (p.id < 0) d.close(); }, 10000); // (says nothing: not a player)
    }
    refuse(p, why) { p.d.event(['no', why]); p.d.close(); }
    fromGuest(p, text) {
      // (so many messages a second and no more, a long one counting as several, whatever is in them; whoever goes far beyond is shown out)
      const t = now(); p.tok = Math.min(400, p.tok + (t - p.tokT) * 0.15); p.tokT = t; p.tok -= 1 + (text.length >> 11);
      if (p.tok < 0) { this.dropped++; if (p.tok < -3000) { if (p.id > 0) this.kick(p.id, 'flood'); else p.d.close(); } return; }
      if (text.length > MSG) { this.dropped++; return; }
      let m; try { m = JSON.parse(text); } catch (e) { this.dropped++; return; }
      // (an older version is told so, whatever else its first message looks like)
      if (p.id < 0 && Array.isArray(m) && m[0] === 'hello' && m[1] && typeof m[1] === 'object' && (m[1].p !== PROTO || m[1].v !== BUILD)) { this.refuse(p, 'version'); return; }
      if (!fits(FROM_GUEST, m)) { this.dropped++; if (p.id < 0) this.refuse(p, 'bad'); return; }
      p.heard = t;
      if (p.id < 0) { if (m[0] === 'hello') this.hello(p, m[1]); return; }
      switch (m[0]) {
        case 'p':
          p.d.event(this.race ? this.race.clockAnswer(m[1]) : ['q', m[1], null, 1, 0]);
          p.rtt = m[2];
          return;
        case 'me': if (this.state === 'lobby') { this.seat(p, m[1]); this.tell(); } return;
        case 'shape': if (this.track && this.track.print && m[1] === this.track.n && p.shapeN !== m[1] && this.track.kind !== 'import') { p.shapeN = m[1]; try { const a = Check.shape(F1.Race.getTrack(this.track.id)); p.d.event(['shape', m[1], b64u(new Uint8Array(a.buffer))]); } catch (e) { /* none then */ } } return;
        case 'prep': if (this.track && m[1] === this.track.n) { p.prep = m[2]; this.tell(); } return;
        case 'trk': if (this.track && m[1] === this.track.n) { p.trk = m[2]; if (m[2] !== 'ok') p.ready = false; this.tell(); } return;
        case 'loaded': if (this.race && m[1] === this.rn) NetSame.loaded(this, p, m[2]); return;
        case 'fit':
          if (this.race && m[1] === this.rn) {
            p.fit = true;
            this.lights();
          }
          return;
        case 'line': NetSame.give(this, p, m[1]); return;
        case 'back': if (m[1] === this.rn) { p.away = false; this.tell(); } return;
        case 'r': if (this.race && m[1] === this.rn && p.racing) this.race.mail({ e: m[2], from: p.id }); return;
        case 'x': plugged(this, 'guest', m, p); return;
        case 'bye': p.d.close(); this.lost(p); return;
      }
    }
    hello(p, h) {
      if (!this.opened) return this.refuse(p, 'racing');
      let id = 1; while (this.players.has(id)) id++;
      if (id >= CFG.MAX) return this.refuse(p, 'full');
      p.id = id; this.players.set(id, p); this.seat(p, h);
      p.d.event(['hi', id]); this.tell(); fire('enter', this, p); this.said = p.name + ' has joined'; changed();
    }
    // a player's name and car as they ask for it: a name nobody has, a car nobody has
    seat(p, m) {
      let name = NS.cleanName(m.name) || 'Player'; const taken = n => [...this.players.values()].some(o => o !== p && o.name.toLowerCase() === n.toLowerCase());
      for (let k = 2; taken(name); k++) name = (NS.cleanName(m.name) || 'Player').slice(0, 13) + ' ' + k;
      p.name = name;
      const T = F1.Data.TEAMS, free = (t, d) => ![...this.players.values()].some(o => o !== p && o.team === t && o.driver === d);
      let t = int(m.team, 0, T.length - 1) ? m.team : 0, d = int(m.driver, 0, 1) ? m.driver : 0;
      if (!free(t, d)) { if (p.seated && free(p.team, p.driver)) { t = p.team; d = p.driver; } else { let k = 0; while (!free(t, d) && k++ < T.length * 2) { d ^= 1; if (!d) t = (t + 1) % T.length; } } }
      p.team = t; p.driver = d; p.seated = true; p.kit = m.kit | 0; p.ready = !!m.ready && p.trk === 'ok';
    }
    // The lobby as it stands, to everybody: at once, or with what else changes within a fifth of a second
    tell() {
      if (!this.host || this.tellT || this.over) return;
      const wait = 200 - (now() - (this.toldAt || -1e9)); if (wait > 0) { this.tellT = setTimeout(() => { this.tellT = 0; this.tell(); }, wait); return; }
      this.toldAt = now(); this.told = (this.told | 0) + 1;
      const L = { players: this.list().map(p => [p.id, p.name, p.team, p.driver, p.ready ? 1 : 0, p.trk, Math.round(p.rtt), p.away ? 1 : 0, p.prep | 0, p.kit | 0]), track: this.track, set: this.set, state: this.state, odd: [...this.odd] };
      for (const p of this.players.values()) if (p.d) p.d.event(['lobby', L]);
      changed();
    }
    // what this player asks for: name, team, driver, ready
    mine(o) {
      Object.assign(this.my, o); this.my.kit = NetSame.kit();
      if (this.host) { const p = this.players.get(0); this.seat(p, this.my); Object.assign(this.my, { team: p.team, driver: p.driver }); this.tell(); } else if (this.link) this.link.event(['me', this.my]);
      changed();
    }
    // (what the host has chosen, and what had to be changed with it, said in the lobby)
    setup(o) { const notes = []; this.odd.clear(); this.set = F1.NetSet.change(this.set, o, notes); if (notes.length) this.said = notes.join(' '); for (const p of this.players.values()) if (p.d) p.ready = false; this.tell(); changed(); }
    // the host picks a circuit: every machine looks at once whether it has the same one
    pick(id) {
      const def = F1.Tracks.byId(id); if (!def || !this.host) return;
      const n = (this.track ? this.track.n : 0) + 1, imp = !!def.imported;
      this.track = { n, id, name: NS.cleanName(def.name, 40) || 'Circuit', kind: imp ? 'import' : def.gen ? 'made' : 'game', print: '', line: '' }; this.odd.clear();
      if (this.learning && this.learning !== id) { this.learning = ''; F1.LearnJob.cancel(); }
      this.pickAt = now(); for (const p of this.players.values()) { p.prep = 0; if (p.d) { p.trk = 'busy'; p.ready = false; } }
      this.players.get(0).trk = 'busy'; this.tell(); changed();
      clearTimeout(this.pickT);
      // (stepping through the list builds only the circuit it stops at)
      this.pickT = setTimeout(() => Check.of(id).then(r => {
        if (!this.track || this.track.n !== n || this.over) return;
        this.track.print = r.print || ''; this.players.get(0).trk = r.state === 'ok' ? 'ok' : 'none'; this.tell(); if (r.state === 'ok') this.prepare(n, id);
      }, e => { if (this.track && this.track.n === n) { this.players.get(0).trk = 'none'; this.note = String(e && e.message || e); this.tell(); } }), 500);
    }
    // a guest: has this machine got the host's circuit, the very same one?
    compare() {
      const T = this.track; if (!T || !T.print || this.seen === T.n) return;
      // (a host stepping through a list, or sending one after the other on purpose: only the one it stays at is built)
      this.seen = T.n; clearTimeout(this.lookT);
      // (after the third one there are five seconds between two of them)
      const t = now(); this.lookT = setTimeout(() => { if (!this.track || this.track.n !== T.n || this.over) return; this.looks = (this.looks | 0) + 1; this.lookAt = now(); this.look(T); }, Math.max(500, this.looks >= 3 ? this.lookAt + 5000 - t : 0));
    }
    look(T) {
      const say = s => { if (this.track && this.track.n === T.n) { this.trk = s; this.link && this.link.event(['trk', T.n, s]); changed(); if (s === 'ok') this.prepare(T.n, this.local); } };
      say('busy');
      const imp = T.kind === 'import' && F1.ACImport ? F1.ACImport.list() : null;
      (imp ? (async () => { // (an import goes by its fingerprint: its number in the list is each computer's own)
        let same = 'none';
        for (const e of imp) { const r = await Check.of(e.def.id).catch(() => null); if (r && r.print === T.print) { this.local = e.def.id; return 'ok'; } if (e.def.id === T.id || NS.cleanName(e.def.name, 40) === T.name) same = 'diff'; }
        return same;
      })() : T.kind === 'import' ? Promise.resolve('none') : (this.tidy(T.id), Check.of(T.id)).then(r => { this.local = T.id; return r.state !== 'ok' ? 'none' : r.print === T.print ? 'ok' : this.ask(T.n, T.id); })).then(say, () => say('none'));
    }
    // (the circuits built for this lobby: the last two are kept, those before go again)
    tidy(id) {
      const B = this.built || (this.built = []), at = B.indexOf(id), W = F1.Game && F1.Game.world; if (at >= 0) B.splice(at, 1); else if (F1.Race.hasTrack && F1.Race.hasTrack(id)) return; B.push(id);
      while (B.length > 2) { const o = B.splice(W && W.tr && W.tr.id === B[0] ? 1 : 0, 1)[0]; Check.cache.delete(o); F1.Race.forgetTrack(o); } // (not the one whose world stands)
    }
    // (another fingerprint: the host's circuit in numbers, held against this one; 'ok' or 'diff')
    ask(n, id) {
      return new Promise(ok => {
        const end = r => { clearTimeout(t); if (this.shaped === take) this.shaped = null; ok(r); }, t = setTimeout(() => end('diff'), 15000);
        const take = this.shaped = (k, text) => { if (k !== n) return; let a = null; try { const b = unb64u(text); a = new Int32Array(b.buffer, 0, b.length >> 2); } catch (e) { /* not numbers */ } end(a && Check.alike(a, Check.shape(F1.Race.getTrack(id))) ? 'ok' : 'diff'); };
        this.link.event(['shape', n]);
      });
    }
    // The circuit is loaded here and now, on every player's machine, so that the race need not wait for it. The host's
    // also lets its AI drivers learn a generated one. Told to all: 0 to 100
    async prepare(n, id) {
      const on = () => this.track && this.track.n === n && !this.over && this.state === 'lobby', tell = v => { if (!on()) return; if (this.host) { const p = this.players.get(0); if (p.prep !== v) { p.prep = v; this.tell(); } } else if (this.prep !== v) { this.prep = v; this.link && this.link.event(['prep', n, v]); } };
      this.prep = -1; tell(0);
      try {
        const J = F1.LearnJob, def = F1.Tracks.byId(id);
        if (this.host && J && def && (def.gen || def.light || def.imported) && J.status(id).state !== 'done') { const off = J.onChange(q => { if (q.id === id) tell(Math.min(80, Math.round((q.p || 0) * 16) * 5)); }); this.learning = id; try { await J.start(id); } catch (e) { /* learned while loading then */ } off(); if (this.learning === id) this.learning = ''; }
        const world = async () => { if (on() && F1.Game.netPrep) { tell(this.host ? 80 : 10); await F1.Game.netPrep(id); } };
        if (this.host) { if (on()) NetSame.known(this); await world(); } else await NetSame.ready(this, n, world);
      } catch (e) { console.warn('net: the circuit is loaded with the race', e); }
      tell(100);
    }
    // why the race cannot start yet: '' when it can
    wait() {
      const L = this.list();
      if (!this.track || !this.track.print) return 'track'; if (L.some(p => p.away)) return 'away'; if (L.some(p => p.trk !== 'ok')) return L.some(p => p.trk === 'busy') ? 'checking' : 'circuit';
      // (after so long the host need not wait for the others any longer; but nobody races AI drivers that have not learned the circuit, as alone)
      if (L.some(p => (p.prep | 0) < 100) && (this.learning || now() - this.pickAt < 150000)) return 'loading';
      if (L.length < 2) return 'alone'; { const f = rule('needs'); if (f && f(this, L)) return 'pair'; } if (L.some(p => p.d && !p.ready)) return 'ready';
      return '';
    }
    kick(id, why) { const p = this.players.get(id); if (!p || !p.d) return; p.d.event(['no', why || 'kick']); p.d.close(); this.lost(p, true); this.newRoom(); } // (the room's code is another one from now on)
    // a player's three letters for the timing board: the same ones for as long as the room is there
    code(p) { const C = this.codes || (this.codes = new Map()), k = p.name.toLowerCase(); if (!C.has(k)) { if (C.size > 60) for (const n of C.keys()) if (!this.list().some(q => q.name.toLowerCase() === n)) C.delete(n); C.set(k, NS.codeFor(p.name, new Set(C.values()))); } return C.get(k); }
    // ----- the race -----
    start() {
      if (!this.host || this.state !== 'lobby' || this.wait()) return false;
      this.anyway = this.odd.size > 0; // (the host has read what is different, and starts all the same)
      const L = this.list(), q = F1.NetSet.shows('quali', this.set) ? this.set.quali : 0, e = this.entry(L, q);
      return this.off(L, e, q ? { q } : {});
    }
    // who drives what, and the grid without any qualifying. alone: the players' cars only
    entry(L, alone) {
      const T = F1.Data.TEAMS, size = rule('size'), order = rule('order'), field = alone ? L.length : size ? size(this, L) : Math.max(this.set.field, L.length), cars = [], who = {}, names = {}, codes = {}, rnd = () => { const a = new Uint32Array(1); crypto.getRandomValues(a); return a[0] / 4294967296; };
      for (const p of L) { who[cars.length] = p.id; names[cars.length] = p.name; codes[cars.length] = this.code(p); cars.push([p.team, p.driver]); }
      // (the AI's cars: one of each team, then the second ones)
      for (const d of [0, 1]) for (let t = 0; t < T.length && cars.length < field; t++) if (!cars.some(c => c[0] === t && c[1] === d)) cars.push([t, d]);
      // the grid: the AI by strength with a little luck, the players together at the front, in the middle or at the back
      const ai = cars.map((c, i) => i).slice(L.length).sort((a, b) => T[cars[b][0]].rating - T[cars[a][0]].rating || a - b), hum = L.map((p, i) => i);
      for (const a of [ai, hum]) for (let i = 1; i < a.length; i++) if (a === hum || rnd() < 0.4) { const j = a === hum ? Math.floor(rnd() * (i + 1)) : i - 1; [a[i], a[j]] = [a[j], a[i]]; }
      const at = this.set.front === 'front' ? 0 : this.set.front === 'back' ? ai.length : ai.length >> 1, grid = [...ai.slice(0, at), ...hum, ...ai.slice(at)];
      return { cars, who, names, codes, grid: !alone && order && order(this, L, cars, grid) || grid };
    }
    // the race itself, once qualifying is over: for all who drove it or came to watch it, in the order its times make (js/netplay.js).
    // The circuit stands already, so only the cars are built again
    follow(L, e, best, tail) { if (!this.host || !this.race || !this.race.o.q) return false; this.race.yield(); this.race = null; return this.off(L, e, { best }, tail); }
    off(L, e, more, tail) {
      const { cars, who, names, codes, grid } = e, rnd = () => { const a = new Uint32Array(1); crypto.getRandomValues(a); return a[0] / 4294967296; };
      this.rn = this.rn % 200 + 1; this.state = 'loading'; this.doors();
      const o = Object.assign({ rn: this.rn, cars, who, names, codes, grid, hold: +(0.4 + rnd() * 2.4).toFixed(3), seed: 1 + Math.floor(rnd() * 65000), track: this.track.id, set: this.set }, more);
      for (const p of this.players.values()) if (!L.includes(p)) p.racing = false;
      for (const p of L) {
        p.ready = false;
        p.loaded = p.sent = p.fit = false;
        p.print = null;
        p.racing = true;
        p.away = true;
        p.watching = 0;
        p.tail = !!tail && tail.has(p.id);
      }
      this.tell(); for (const p of L) if (p.d) p.d.event(['start', o]);
      this.launch(o);
      return true;
    }
    launch(o) {
      // (what was measured of the race before says nothing about where this one stands: a guest began seconds ahead of it)
      this.forgetClock();
      this.race = new RaceNet(this, o); this.state = 'loading'; fire('start', this, o); changed();
      // (o.watch: a race that was on already when this player came: no car of their own in it)
      const t = o.cars[+(Object.keys(o.who).find(k => o.who[k] === this.me) || 0)], G0 = F1.Game, s = o.set;
      G0.flow = { kind: 'race', mode: s.mode, track: this.local || o.track, team: t[0], driver: t[1] };
      G0.launchNet({ track: this.host ? o.track : this.local, mode: s.mode, net: this.race, spectate: !!o.watch, over: { laps: s.laps, difficulty: s.difficulty, field: o.cars.length, weather: s.weather, cloudLv: s.cloudLv, rainLv: s.rainLv, safetyCar: s.safetyCar, tod: s.tod, grid: 1, adaptive: false, damage: s.damage === 'on' ? true : s.damage, damageArcade: s.damage === 'full' ? 'full' : 'off', collisions: s.collisions, crash: s.crash, mandatory: false } });
    }
    // The first light waits until every player's computer has kept up with the race for a second (RaceNet.fits), and for CFG.LIGHTS at
    // most: a computer is slowest while it runs everything for the first time, and those seconds pass on the grid
    lights() {
      const R = this.race;
      if (!this.host || !R || !R.t0 || R.lit) return;
      const drives = p => p.racing && !p.watching && Object.values(R.o.who).includes(p.id);
      const busy = [...this.players.values()].some(p => drives(p) && !p.fit);
      if (busy && now() - R.t0 < CFG.LIGHTS) return;
      R.lit = true;
      R.mail({ lit: 1 });
    }
    // everybody has loaded (or has taken too long): the race's time begins
    go(late) {
      const R = this.race; if (!this.host || !R || R.t0 || !R.ready) return;
      const L = [...this.players.values()].filter(p => p.racing && p.d && !p.loaded);
      if (!late && L.some(p => !p.tail && !(this.race.o.best && now() - p.heard > CFG.SILENT))) return;
      // (the grid after a qualifying is there to be read. That long whoever starts from the back has to be ready, and no longer)
      { const left = this.race.o.best ? CFG.GRID - (now() - this.race.madeT) : 0; if (left > 0) { clearTimeout(this.gridT); this.gridT = setTimeout(() => this.go(late), left + 5); return; } }
      // (after a qualifying, not ready in time: the car goes behind everybody, on every machine)
      const last = (R.o.best ? L : []).map(p => +Object.keys(R.o.who).find(k => R.o.who[k] === p.id)), moved = last.length > 0 && R.behind(last);
      for (const p of L) { p.racing = false; R.gone(p.id); p.d.event(['late', this.rn]); }
      this.state = 'racing'; const t = now() + 900; R.begin(t);
      for (const p of this.players.values()) if (p.d && p.racing) p.d.event(moved ? ['go', this.rn, last] : ['go', this.rn]);
      this.tell();
    }
    states(p, b) {
      const t = now(); if (t - p.stT > 1000) { p.stT = t; p.stN = 0; } if (++p.stN > 150 || b.byteLength > 1400) { this.dropped++; return; }
      p.heard = t; if (this.race && p.racing) this.race.mail({ s: b, from: p.id });
    }
    lost(p, quiet) {
      if (p.id < 0 || this.players.get(p.id) !== p) return;
      this.players.delete(p.id);
      this.odd.delete(p.id);
      if (!quiet) this.said = p.name + ' has left';
      if (this.race) {
        this.race.gone(p.id, p.racing && !p.watching ? p.name : '');
        this.go();
        this.lights();
      }
      fire('lost', this, p);
      this.tell();
    }
    // the race is behind this player: back in the lobby
    back() {
      const R = this.race; this.race = null; if (R) R.shut(); fire('back', this);
      if (this.host) { this.state = 'lobby'; this.doors(); const p = this.players.get(0); if (p) p.away = false; this.tell(); } else { this.state = 'lobby'; if (this.link) this.link.event(['back', this.rn]); changed(); }
    }
    // ----- a guest -----
    // an invitation, answered: the code to send back
    async answer(text, more) {
      const c = Codes.read(text); if (c.err) return { err: c.err }; if (c.kind !== 0) return { err: 'own' }; if (!c.same) return { err: 'version' };
      const d = new Direct(this.way()); if (this.link) this.link.close(); this.join(d);
      try { return { code: await d.answer(c, more) }; } catch (e) { d.ondown = null; d.down(); this.link = null; return { err: 'cut' }; }
    }
    join(d) {
      this.link = d; this.state = 'joining';
      d.onup = () => { this.heard = now(); d.event(['hello', Object.assign({ p: PROTO, v: BUILD }, this.my)]); changed(); };
      d.onevent = t => { try { this.fromHost(t); } catch (e) { this.dropped++; console.warn('net:', e); } };
      d.onstate = b => { this.heard = now(); if (this.race && b.byteLength <= 1400) this.race.mail({ s: b, from: 0 }); };
      d.ondown = () => { if (this.link === d) this.end(this.state === 'joining' ? 'failed' : 'lost'); };
    }
    fromHost(text) {
      if (text.length > MSG * 3 + 100) { this.dropped++; return; } const m = JSON.parse(text); if (!fits(FROM_HOST, m)) { this.dropped++; return; }
      this.heard = now();
      switch (m[0]) {
        case 'q':
          this.pong(m[1], m[2], m[3]);
          if (this.race) this.race.tellSlow(m[4] === 1);
          return;
        case 'hi': if (m[1] < CFG.MAX) { this.me = m[1]; this.state = 'lobby'; if (this.wire) { this.wire.close(); this.wire = null; } } return;
        case 'lobby': return this.lobby(m[1]);
        case 'start': return this.started(m[1]);
        case 'again': if (this.race) NetSame.again(this, m[1], m[2]); return;
        case 'line': NetSame.piece(this, m[1], m[2], m[3], m[4]); return;
        case 'odd': if (this.race && m[1] === this.rn && !this.race.t0) this.race.stop('odd'); return;
        case 'go': if (this.race && m[1] === this.rn) { if (m[2]) this.race.behind(m[2]); this.race.begin(now() + 900); } return;
        case 'shape': if (this.shaped) this.shaped(m[1], m[2]); return;
        case 'late': if (this.race && m[1] === this.rn) { this.note = 'late'; this.race.stop('late'); } return;
        case 'r': if (this.race && m[1] === this.rn) this.race.mail({ e: m[2], from: 0 }); return;
        case 'no': this.end(['version', 'full', 'racing', 'kick', 'flood', 'bad'].includes(m[1]) ? m[1] : 'lost'); return;
        case 'x': plugged(this, 'host', m, null); return;
        case 'end': this.end('host'); return;
      }
    }
    lobby(L) {
      if (L.players.length > CFG.MAX) return;
      const T = F1.Data.TEAMS.length, P = new Map();
      for (const p of L.players) if (Array.isArray(p) && int(p[0], 0, CFG.MAX - 1) && int(p[2], 0, T - 1) && int(p[3], 0, 1)) P.set(p[0], { id: p[0], name: NS.cleanName(p[1]) || 'Player', team: p[2], driver: p[3], ready: p[4] === 1, trk: ['ok', 'none', 'diff', 'busy'].includes(p[5]) ? p[5] : 'busy', rtt: num(p[6], 0, 60000) ? p[6] : 0, away: p[7] === 1, prep: int(p[8], 0, 100) ? p[8] : 0, kit: p[9] | 0 });
      this.odd = new Map(L.odd.filter(x => P.has(x[0]))); this.players = P; this.set = cleanSet(L.set);
      const me = P.get(this.me); if (me) { this.my.team = me.team; this.my.driver = me.driver; this.my.ready = me.ready; this.my.name = me.name; }
      const t = L.track;
      if (t && int(t.n, 0, 1e6) && typeof t.id === 'string' && TRACK_ID.test(t.id) && str(t.print, 64)) { if (!this.track || this.track.n !== t.n) this.trk = 'busy'; this.track = { n: t.n, id: t.id, name: NS.cleanName(t.name, 40) || 'Circuit', kind: ['import', 'made', 'game'].includes(t.kind) ? t.kind : 'game', print: t.print, line: t.line }; this.compare(); }
      changed();
    }
    started(o) {
      const T = F1.Data.TEAMS.length, N = o && Array.isArray(o.cars) ? o.cars.length : 0;
      // (the race after the qualifying takes its place, whether this player drove, watched or was still loading)
      const next = !!this.race && !!this.race.o.q && o && !o.q && o.rn !== this.rn; if (this.race && !next || this.trk !== 'ok' || !this.local || !this.track || o.track !== this.track.id || !int(o.rn, 1, 255) || N < 2 || N > 20) return;
      if (!o.cars.every(c => Array.isArray(c) && int(c[0], 0, T - 1) && int(c[1], 0, 1)) || new Set(o.cars.map(c => c[0] * 2 + c[1])).size !== N) return;
      if (!Array.isArray(o.grid) || o.grid.length !== N || new Set(o.grid).size !== N || !o.grid.every(i => int(i, 0, N - 1)) || !num(o.hold, 0.2, 5) || !int(o.seed, 1, 65535)) return;
      const who = {}, names = {}, codes = {}; let mine = false;
      for (const k in o.who || {}) if (int(+k, 0, N - 1) && int(o.who[k], 0, CFG.MAX - 1)) { who[+k] = o.who[k]; names[+k] = NS.cleanName(o.names && o.names[k]) || 'Player'; codes[+k] = o.codes && NS.isCode(o.codes[k]) ? o.codes[k] : ''; if (o.who[k] === this.me) mine = true; }
      const watch = o.watch === 1; if (mine === watch || new Set(Object.values(who)).size !== Object.keys(who).length) return;
      if (next) { this.race.yield(); this.race = null; }
      this.rn = o.rn; this.launch({ rn: o.rn, cars: o.cars.map(c => [c[0], c[1]]), who, names, codes, grid: o.grid.slice(), hold: o.hold, seed: o.seed, track: o.track, set: cleanSet(o.set), watch, q: o.q | 0, best: Array.isArray(o.best) && o.best.length === N ? o.best.slice() : null });
    }
    forgetClock() {
      const C = this.clock;
      C.s.length = 0;
      C.off = C.prev = null;
      C.slower = C.lost = C.rate = C.fell = 0;
    }
    // The clock: where the host's race stands now, in steps, from questions and answers four times a second. An answer is
    // half a round trip old when it comes; the quickest round trips say it best.
    // speed: how fast the host's race runs just now, 1 is real time (HostSpeed). What is measured is kept without that: C.lost is
    // the steps his slower race has fallen behind real time since then
    pong(t, pos, speed = 1) {
      const n = now(), rtt = n - t, C = this.clock; if (rtt < 0 || rtt > 10000) return;
      if (rtt > 1500 && C.s.length) return; // (asked while one of the two pages stood still)
      C.rtt = C.rtt ? C.rtt + (rtt - C.rtt) * 0.2 : rtt;
      if (pos == null) {
        this.forgetClock();
        return;
      }
      const slower = speed - 1;
      if (C.off != null) C.lost += (C.slower + slower) / 2 * 0.24 * (n - C.at);
      C.slower = slower;
      const at = pos + rtt * 0.12 * speed - n * 0.24 - C.lost;
      // (the host has given up time that it could not make up: what was measured before no longer counts)
      let good = rtt; for (const x of C.s) good = Math.min(good, x[1]); good = good * 1.5 + 50; // (slower ones say little: they waited somewhere on one of the two ways)
      if (rtt < good) {
        const L = C.fell ? C.from : C.prev; if (L != null && at < L - 60) { C.fell++; C.from = L; } else C.fell = 0; C.prev = at;
        if (C.fell > 2) { C.s.splice(0, C.s.length - 2); C.fell = C.rate = 0; }
      }
      C.s.push([n, rtt, at]); while (C.s.length > 40 || C.s.length && n - C.s[0][0] > 10000) C.s.shift();
      // (measured again: after a long silence the quick ones are gone, and what is left has to do)
      good = Infinity; for (const x of C.s) good = Math.min(good, x[1]); good = good * 1.5 + 50;
      // how much slower than time the host's race runs (0, or below -0.02): the slope over the last two seconds and over the
      // three before them, and only when both say much the same. Time the host has lost once is in one of them alone and is no slowness, and
      // a host who is up to speed again is believed after a second: taken for slow for longer, the guest fell behind him. Where he is slow by more than a fifth, the
      // last second alone must say so too
      const slope = (from, to, few = 6) => {
        let k = 0, mx = 0, my = 0, xx = 0, xy = 0; const L = C.s.filter(x => n - x[0] >= from && n - x[0] < to && x[1] < good);
        for (const x of L) { k++; mx += x[0] - n; my += x[2]; } if (k < few) return 0; mx /= k; my /= k;
        for (const x of L) { const u = x[0] - n - mx; xx += u * u; xy += u * (x[2] - my); } return xx > 0 ? xy / xx / 0.24 : 0;
      };
      { const a = slope(0, 2200), b = slope(2200, 5500); C.rate = Math.max(a, b) < Math.min(-0.02, a * 0.4, b * 0.4) && (a > -0.2 || slope(0, 1100, 3) < b * 0.4) ? Math.max(Math.min(slope(0, 5500), -0.02), -0.3) : 0; }
      // (the last three seconds say where he stands: older answers know nothing of what he has lost since. While he is seen to
      // lose time, only the last 1.3 s: the guest waited by an old one, stood too long and was then put on by half a second at once.
      // Slow ones only when there is nothing else)
      const span = slope(0, 2200) < -0.05 ? 1300 : 3000;
      const L = C.s.filter(x => x[1] < good), L3 = L.filter(x => n - x[0] < span), q = (L3.length > 2 ? L3 : L.slice(-3)).sort((a, b) => a[1] - b[1]); q.length = Math.max(1, q.length >> 2); let o = 0; for (const x of q) o += (x[2] + C.rate * 0.24 * (n - x[0])) / q.length;
      C.off = o; C.at = n;
    }
    // ----- every 50 ms or so, hidden or not -----
    beat() {
      const t = now(), R = this.race;
      if (R && !R.alive()) return;
      if (R) F1.Game.netBeat();
      // (this page stood still itself, loading or asleep: what the others sent meanwhile is still to be read, so all but a second
      // of that does not count as their silence. What went before does: begun anew each time, a dead line was noticed late on a busy computer)
      const over = t - (this.beatT || t) - 1000;
      if (over > 0) { const w = h => Math.min(t, (h || t) + over); this.heard = w(this.heard); for (const p of this.players.values()) p.heard = w(p.heard); }
      if (this.state === 'lobby' && this.my.kit !== NetSame.kit() && (this.host || this.link && this.link.up && this.me)) this.mine({});
      this.beatT = t; const load = (R ? !R.t0 : this.state === 'loading') || !!(this.play && this.play.load); // (play.load: the host's page is still starting, js/netplay.js; a guest's state stays 'loading' while it races)
      if (!this.host) {
        const d = this.link; if (!d) return;
        if (d.up && t - (this.pinged || 0) > (R ? 240 : 1000)) { this.pinged = t; d.event(['p', t, Math.round(this.clock.rtt)]); }
        const quiet = d.up && !load ? t - this.heard : 0;
        // (said during a race, before it is given up, and when the host is there again)
        if (R && F1.HUD && F1.Game.state === 'race') {
          if (quiet > 3000 && t - (this.weakT || 0) > 4000) { this.weakT = t; F1.HUD.message('CONNECTION TO THE HOST IS WEAK', 'yellow', 'WAITING FOR THE HOST', 3.5); }
          else if (quiet < 1000 && this.weakT) { this.weakT = 0; F1.HUD.message('CONNECTED AGAIN', 'green', '', 2); }
        }
        if (d.up && t - this.heard > (load ? 90000 : 15000)) { d.close(); this.end('lost'); }
        return;
      }
      // (somebody who is still building the circuit, or running the race to where it stands, may be silent for long)
      for (const p of [...this.players.values()]) if (p.d && t - p.heard > (load || this.state === 'racing' && !p.racing || p.watching && !p.loaded ? 90000 : this.state === 'racing' ? 15000 : 25000)) { p.d.close(); this.lost(p); }
      for (const q of [...this.invites.values()]) if (q.from && q.state === 'open' && t - q.at > 30000) { q.d.ondown = null; q.d.down(); this.invites.delete(q.id); } // (asked for in the room, and never answered)
      for (const q of [...this.invites.values()]) if (q.state === 'joining' && t - q.t > 25000) { q.state = 'failed'; q.d.ondown = null; q.d.down(); this.invites.delete(q.id); this.said = 'failed'; changed(); }
      if (R && R.ready && !R.t0 && t - Math.max(R.ready, R.redoAt || 0) > 120000)
        this.go(true); else if (R && R.o.best && !R.t0) this.go(); else if (R && R.t0 && !R.lit) this.lights();
    }
    // the session is over for this player, and why
    end(why) {
      if (this.over) return;
      const R = this.race; this.over = true; this.why = why; this.shut(); if (S === this) S = null;
      if (this.learning) { this.learning = ''; F1.LearnJob.cancel(); }
      Net.last = why; fire('end', this, why); changed(); if (R) R.stop(why);
    }
    bye() { if (this.host) for (const p of this.players.values()) { if (p.d) p.d.event(['end']); } else if (this.link) this.link.event(['bye']); }
    leave() { if (this.over) return; this.bye(); this.end('left'); }
    shut() {
      removeEventListener('pagehide', this.onhide); NetSame.drop(); clearTimeout(this.pickT); clearTimeout(this.tellT); clearTimeout(this.lookT); this.tellT = 0; if (F1.Game && F1.Game.netPrepStop) F1.Game.netPrepStop(); if (this.wire) this.wire.close(); if (this.cloud) clearTimeout(this.cloud.t);
      for (const p of this.players.values()) if (p.d) p.d.close(); for (const q of this.invites.values()) { q.d.ondown = null; q.d.down(); }
      if (this.link) { const d = this.link; d.ondown = null; d.close(); } stopBeat();
    }
    // ----- a room: the same exchange over a wire (the room server, or one browser's windows) -----
    // The host's: this.cloud = { code, state }: 'opening', 'open', 'down' (it was open, and is being opened again) or 'off'
    // (the server was not to be had; tried again now and then). It opens again by itself with the same code and key.
    async openRoom(wireOf) {
      const R = this.cloud || (this.cloud = { code: someOf(6, ROOM_LETTERS), key: someOf(24, 'abcdefghijklmnopqrstuvwxyz0123456789'), state: 'opening', n: 0, asked: new Set(), tok: 10, tokT: now() });
      R.wireOf = wireOf || R.wireOf; clearTimeout(R.t); if (this.over || R.busy || this.wire) return; R.busy = true; let W = null;
      for (let k = 0; k < 3 && !W && !this.over; k++) try { W = await R.wireOf(R.code, R.key); } catch (e) { if (e.why !== 'taken') break; R.code = someOf(6, ROOM_LETTERS); }
      R.busy = false; if (this.over) { if (W) W.close(); return; }
      if (!W) { if (R.state !== 'down') R.state = 'off'; this.againRoom(); changed(); return; }
      this.wire = W; R.state = 'open'; R.n = 0;
      W.ondown = () => { if (this.wire !== W) return; this.wire = null; R.state = 'down'; this.againRoom(); changed(); };
      W.onmsg = m => this.asked(m, W); if (!this.opened) W.send({ t: 'open', v: false }); changed();
    }
    // (sooner at first, then every half minute; not during a race)
    againRoom() { const R = this.cloud; clearTimeout(R.t); if (this.over || !this.opened) return; R.t = setTimeout(() => this.openRoom(), Math.min(30000, 1000 * 2 ** R.n++)); }
    // nobody comes into the room while a race is on, unless they can watch it (opened)
    doors() { const R = this.cloud; if (!R) return; const v = this.opened; if (this.wire) this.wire.send({ t: 'open', v }); else if (v) { R.n = 0; this.againRoom(); } else clearTimeout(R.t); }
    // another code, for a room somebody has been shown out of
    newRoom() { const R = this.cloud; if (!R) return; if (this.wire) { this.wire.close(); this.wire = null; } R.code = someOf(6, ROOM_LETTERS); R.asked.clear(); R.state = 'opening'; changed(); this.openRoom(); }
    // somebody at the door of the host's room: one connection each, so many at a time, so many a minute
    async asked(m, W) {
      const R = this.cloud, t = now(); if (this.over || !WHOM(m.from)) return;
      if (m.t === 'answer') { const c = Codes.read(m.code), q = c.err ? null : this.invites.get(c.id); if (q && q.from === m.from) { if (q.state === 'open') this.take(m.code); else if (!q.late && q.state === 'joining') { q.late = true; q.d.add(c); } } return; }
      if (m.t !== 'join' || R.asked.has(m.from)) return;
      R.tok = Math.min(10, R.tok + (t - R.tokT) / 3000); R.tokT = t; if (R.tok < 1) return; R.tok--; if (R.asked.size > 500) R.asked.clear(); R.asked.add(m.from);
      const no = why => W.send({ t: 'no', to: m.from, why }), wait = [...this.invites.values()].filter(q => q.from).length;
      if (!this.opened) return no('racing'); if (this.players.size + wait >= CFG.MAX) return no('full');
      const send = code => { if (!this.over) W.send({ t: 'offer', to: m.from, code }); }, q = await this.invite(m.from, send).catch(() => null); if (q) send(q.code);
    }
    // A guest's: ask, answer the offer that comes, and hang up as soon as the direct connection stands
    // (a computer that is building a circuit answers late, and so may the server: eight seconds, and once more by itself
    // before it says that there is no server. What the server itself says counts at once)
    async enterRoom(code, wireOf) {
      this.state = 'joining'; this.code = code; let W = null, no = null;
      for (let k = 0; k < 2 && !W && !this.over; k++) try { W = await wireOf(code, '', 8000); } catch (e) { no = e.why || 'server'; if (no !== 'server') break; if (!k) await new Promise(f => setTimeout(f, 1000)); }
      if (!W) { this.end({ none: 'noroom', full: 'full', racing: 'racing' }[no] || 'noserver'); return; }
      if (this.over) { W.close(); return; }
      this.wire = W; const my = someOf(12, 'abcdefghijklmnopqrstuvwxyz0123456789'); let had = false, id = 0, late = false;
      W.ondown = why => { this.wire = null; if (!had) this.end(why === 'none' ? 'noroom' : 'noserver'); };
      W.onmsg = async m => {
        if (this.over || m.to !== my && !(m.t === 'no' && m.to == null)) return;
        if (m.t === 'no') { if (!had) this.end(m.why === 'racing' ? 'racing' : 'full'); } else if (m.t === 'offer' && had) { const c = Codes.read(m.code); if (!late && !c.err && c.kind === 0 && c.id === id && this.link && !this.link.up) { late = true; this.link.add(c); } } else if (m.t === 'offer') { had = true; id = Codes.read(m.code).id || 0; const say = code => W.send({ t: 'answer', from: my, code }), a = await this.answer(m.code, say); if (this.over) return; if (a.code) say(a.code); else this.end(a.err === 'version' ? 'version' : 'failed'); }
      };
      W.send({ t: 'join', from: my }); setTimeout(() => { if (this.state === 'joining' && !this.over) this.end('failed'); }, 25000);
    }
  }

  // a timer that a hidden window does not slow down (a page's own does, to once a second and less)
  function startBeat() {
    if (beat) return;
    try { const w = new Worker(URL.createObjectURL(new Blob(['setInterval(() => postMessage(0), 25);'], { type: 'text/javascript' }))); w.onmessage = () => { if (S) S.beat(); }; beat = { stop: () => w.terminate() }; } catch (e) { const t = setInterval(() => { if (S) S.beat(); }, 25); beat = { stop: () => clearInterval(t) }; }
  }
  function stopBeat() { if (beat) beat.stop(); beat = null; }

  // ---------- one race of a session, for js/game.js (Game.net while it runs) ----------
  // steps: a guest's race that is so far from the host's is set right in one go. A machine that stood still: how much it
  // makes up for (s), and where the race runs in the page itself, for how long it tries and how long it leaves it when that was too slow (ms).
  // The race on its own thread: late: steps owed for so long (s) are being made up; owed: as much as that stays owed (s), however long it takes; slow: so many ms
  // a step (4.17 is all there is), three requests in a row: it gains nothing now, and the player keeps the wheel
  const FAR = 120, CATCH = { most: 16, time: 12000, rest: 20000, late: 0.1, owed: 4, slow: 3.9 };
  // A computer keeps up with the race: a step costs it less than this (ms; 4.17 is all there is), for so long (ms)
  const FIT = { step: 3.75, time: 1000 };
  const LIGHTS_SAY = 5000; // ms the lights have to wait before the screen says so, and until it says so again
  // The host's computer is too slow for the race. Whatever his thread owes, the others are told of a race that is so far ahead of
  // his, and see his car and the AI's by guesswork. So he may owe little, and the race runs slower for everybody instead. A quick
  // computer that only stood still once makes it up (CATCH), and nobody notices
  const SLOW = {
    owe: 1.3, // s he may owe at most
    brake: 0.5, // the last so many of them slow the race down to a stand
    request: 250, // ms of work the thread is asked for at once, at most
    behind: 0.3, sure: 800, // owing more than this (s) for so long (ms), with slow requests only: the computer is too slow
    // the race then runs as fast as the thread could drive over so many seconds of work (a step counts as stuck ms at most),
    span: 4, stuck: 40,
    keep: 0.2, pull: 0.5, // and a little slower or quicker for each second it owes more or less than keep
    slew: 0.55, // so much the speed may change in a second (1 is real time)
    up: 0.03, rise: 0.15, // back up only by this, and by so much of what is missing: a computer slow every other second is not felt
    spare: 3.2, // ms a step: with less than this the computer is quick again, and the race is back at full speed as soon as slew allows
    line: 0.93, clear: 0.96, told: 2500, // below line for so long (ms) everybody is told, above clear for as long no more
    stop: 0.5, after: 0.3, // a picture longer than stop (s): the page itself stood still. A slow host's race gets so much for it
    stands: 0.15, again: 2300, rest: 10000, // a guest's race below this speed stands; how often that is said, and how soon anew (ms)
    fix: 0.25, harder: 0.22, // a guest's own correction changes by so much in a second, and its most while it brakes behind the host
  };
  const REAL = 1000 / 240; // ms: a step of the race in real time
  const LONG = 0.1; // s: a longer picture counts as this much where something changes evenly from picture to picture
  // How fast the host's race runs. All real time, as a rule; less when the race's thread cannot keep up
  class HostSpeed {
    constructor() {
      this.speed = 1; // 1 is real time
      this.told = false; // everybody is to be told
      this.thread = 1; // how fast the race's thread could drive lately, whatever it was asked for
      this.limit = 0; // s it may owe just now: more for a while after the page stood still
      this.behindT = 0; // since when it has been behind (ms)
      this.slow = false; // the computer counts as slow
      this.lineT = 0; // since when the line on the screen has been due to change
    }
    // the time the race gets (s) of the time gone by (d, s; t: now, ms). owed: s the thread has not driven yet; cost: ms a step takes it;
    // busy: its last requests were all slow
    share(t, d, owed, cost, busy) {
      const slack = 2 * Math.min(d, LONG); // (the steps of a picture or two are always under way: that is no slowness)
      if (d > SLOW.stop) {
        if (!this.slow) return this.afterStop(d, owed);
        d = SLOW.after;
      }
      const most = (this.slow ? SLOW.owe : CATCH.owed) + slack;
      this.limit = Math.max(most, Math.min(this.limit, owed + d + SLOW.brake));
      // (while it makes up for a page that stood still it owes much and gains: that is no slowness either)
      this.judge(t, owed - slack, cost, busy && this.limit <= most);
      this.steer(d, owed, owed - slack);
      this.announce(t);
      return d * this.speed;
    }
    // a request is done: so many steps, and what each of them took (ms)
    measure(steps, ms) {
      const took = steps * Math.min(ms, SLOW.stuck) / 1000;
      this.thread += (REAL / Math.min(ms, SLOW.stuck) - this.thread) * Math.min(1, took / SLOW.span);
    }
    // this page stood still itself, on a computer that is quick enough: all of it is made up (CATCH)
    afterStop(d, owed) {
      this.limit = Math.min(CATCH.most, owed + d + SLOW.brake);
      this.behindT = 0;
      return U.clamp(this.limit - owed, 0, d);
    }
    judge(t, owed, cost, busy) {
      if (cost < SLOW.spare) this.slow = false;
      if (owed < SLOW.behind) this.behindT = 0;
      else if (!this.behindT) this.behindT = t;
      else if (!this.slow && busy && t - this.behindT > SLOW.sure) {
        this.slow = true;
        this.thread = Math.min(1, REAL / cost);
      }
    }
    steer(d, owed, late) {
      let to = U.clamp((this.limit - owed) / SLOW.brake, 0, 1), rate = SLOW.slew;
      if (this.slow) {
        to = Math.min(to, this.thread * (1 + SLOW.pull * (SLOW.keep - late)));
        if (to > this.speed) rate = SLOW.up + SLOW.rise * (1 - this.speed);
      }
      this.speed = U.approach(this.speed, to, rate * d);
    }
    announce(t) {
      const change = this.told ? this.speed > SLOW.clear : this.slow && this.speed < SLOW.line;
      if (!change) this.lineT = 0;
      else if (!this.lineT) this.lineT = t;
      else if (t - this.lineT > SLOW.told) {
        this.told = !this.told;
        this.lineT = 0;
      }
    }
  }
  // The AI at the wheel while the race catches up
  const TURN = {
    from: 0.5, halt: 400, // s owed from which it takes the wheel when something stood still for more than halt (ms)
    slow: 1, // the same on a computer that is only slow: below that the player hardly notices
    calm: 400, again: 1000, lately: 60000, // ms at its own pace before the player has it back, and when the AI had it lately (ms) already
    time: 2000, gain: 0.4, // in this time (ms) it has to gain so much (s), or the player has it back
    most: 3000, rush: 1.5, // after so long (ms) the player has it back when less than rush (s) is owed,
    longest: 4000, good: 3, // and after so long in any case on a computer that needs more than good ms a step
    rest: 20000, // ms the player then keeps it, whatever happens
    pace: 1.4, // how fast the race makes up what is owed meanwhile, 1 is real time
  };
  // Who has the wheel. Given back after three slow requests and taken again with the next quick one, it changed hands up to 24 times
  // a minute, at times for a tenth of a second
  class WheelTurns {
    constructor() {
      this.ai = false; // the AI has it
      this.gentle = false; // the player has it although something is owed
      this.tookT = this.gaveT = 0; // when the AI last took it and gave it back (ms)
      this.calm = 0; // ms at its own pace that are needed this time,
      this.calmT = 0; // and when they are over
      this.lookT = this.lookOwed = 0; // when it was last seen whether the AI gains, and what was owed then
    }
    had(t, ms) { return this.gaveT > 0 && t - this.gaveT < ms; }
    // t: now (ms). acc: s owed before this picture, owed: with it. quick: the race's thread is quick enough to gain. net: the RaceNet
    look(t, acc, owed, quick, net) {
      const behind = net.catchT > 0, still = t - net.askT > TURN.halt, rests = this.had(t, TURN.rest);
      if (this.ai) {
        if (behind) this.keep(t, owed, still, net.cost);
        if (t >= this.calmT) this.give(t, acc, net.race.green);
      } else if (behind && quick && !rests && owed > (still || net.frameT * 1000 > TURN.halt ? TURN.from : TURN.slow)) this.take(t, owed);
      else if (acc <= CATCH.late) this.gentle = false;
      else if (behind && rests && owed > TURN.from) this.gentle = true;
    }
    take(t, owed) {
      this.ai = true;
      this.gentle = false;
      this.calm = this.had(t, TURN.lately) ? TURN.again : TURN.calm;
      this.calmT = t + this.calm;
      this.tookT = this.lookT = t;
      this.lookOwed = owed;
    }
    give(t, acc, green) {
      this.ai = false;
      this.gaveT = green ? t : 0; // (before the start it does not count)
      this.gentle = acc > CATCH.late;
    }
    // something is still owed: the AI goes on, unless that helps no more
    keep(t, owed, still, cost) {
      this.calmT = t + this.calm;
      // (while the thread stands still nobody can gain)
      if (still) {
        this.tookT = this.lookT = t;
        this.lookOwed = owed;
      }
      const had = t - this.tookT;
      let over = (had > TURN.most && owed < TURN.rush) || (had > TURN.longest && cost >= TURN.good);
      if (t - this.lookT > TURN.time) {
        over = over || owed > this.lookOwed - TURN.gain;
        this.lookT = t;
        this.lookOwed = owed;
      }
      if (over) this.calmT = 0;
    }
  }
  class RaceNet {
    constructor(ses, o) {
      this.ses = ses; this.host = ses.host; this.o = o; this.part = !!o.q; this.madeT = now(); this.t0 = 0; this.last = 0; this.steps = 0; this.acc = 0; this.queue = []; this.link = null; this.race = null; this.ready = 0; this.over = false;
      this.catchT = this.calmT = this.tired = this.work = this.dueT = this.top = this.slowN = this.askN = 0;
      this.cost = this.lastCost = 2.5;
      this.catching = this.waits = this.untold = false;
      this.menuOn = false; this.isAway = false; this.auto = false; this.sentB = 0; this.gotB = 0;
      // this computer keeps up with the race, and since when (ms)
      this.fit = false;
      this.fitT = 0;
      // the host: the lights may begin
      this.lit = false;
      // when the screen last said that the lights wait
      this.waitSaidT = 0;
      this.turns = new WheelTurns();
      // (it decides on the host's machine only)
      this.hostSpeed = new HostSpeed();
      // how fast the race runs for everybody, 1 is real time
      this.speed = 1;
      // the line about the host's slow computer is up
      this.told = false;
      // a guest: the correction towards the host's clock, a share of real time
      this.fix = 0;
      // when the race's thread was last asked for steps
      this.askT = 0;
      // a guest: when it was last said that the race stands, and whether it still does
      this.standT = 0;
      this.stands = false;
      F1.SimWorker.Link.onNet = (link, m) => { if (link === this.link) this.out(m); };
      F1.SimWorker.Link.onSnap = link => { if (link === this.link && this.owing() && F1.Game.net === this) F1.Game.netMore(); };
      this.onfocus = () => this.away(false); addEventListener('focus', this.onfocus);
    }
    // (c: the race as this player's own settings would have it. All of it is put aside, js/netsame.js cfg)
    cfg(c) { const n = NetSame.cfg(this.o, this.ses.me, c); for (const k of Object.keys(c)) delete c[k]; Object.assign(c, n); }
    // the circuit and the cars are ready here: resolves when everybody's are
    loaded(race, link) {
      this.race = race; this.link = link || null;
      return new Promise((ok, no) => {
        this.starts = ok; this.fails = no;
        const t0 = now(), look = () => {
          if (this.over) return;
          // (the race's own thread first: the race must not change hands once it runs)
          if (this.link && !this.link.usable && !this.link.dead && now() - t0 < CFG.THREAD) { U.later(look, 50); return; } // (not the page's own timer: hidden, that comes once a second or less)
          // (it did not come up: this machine cannot race, and the others are told)
          if (this.link && !this.link.usable) { this.link.fail('not ready in time'); this.ses.bye(); this.ses.end('broke'); return; }
          this.ready = now(); this.print = NetSame.print(BUILD, this.o, race, this.link); const el = document.querySelector('#scr-loading .ld-state'); if (el) el.textContent = 'WAITING FOR THE OTHER PLAYERS';
          if (this.host) { this.ses.players.get(0).loaded = true; NetSame.known(this.ses); NetSame.judge(this.ses); } else this.ses.link.event(['loaded', this.o.rn, this.print]);
        };
        look();
      });
    }
    begin(t) { if (this.t0 || !this.starts) return; this.t0 = this.last = t; this.starts(); setTimeout(() => { const q = NetSame.oddOf(this.ses)[0]; if (q && !this.over && F1.HUD) F1.HUD.message(q.text.toUpperCase(), 'yellow', 'THE HOST HAS STARTED ALL THE SAME', 5); }, 1500); if (!document.hasFocus()) this.away(true); }
    // the step the page's copy of the race stands at (js/game.js blendPoses)
    steps0() { return this.link && this.link.usable && !this.link.held ? this.link.have : this.steps; }
    // where this machine's race stands now, in steps (the host's: the session's clock)
    pos() {
      if (!this.t0) return null;
      let gone = now() - this.last;
      if (this.hostSpeed.slow) gone = Math.min(gone, SLOW.after * 1000);
      return this.steps + this.acc * 240 + gone * 0.24 * (this.host ? this.speed : 1);
    }
    // the host's answer to a guest who asks for the time (t: the guest's own clock when it asked)
    clockAnswer(t) { return ['q', t, this.pos(), Math.round(this.speed * 1000) / 1000, this.told ? 1 : 0]; }
    // the time to add this frame (s): the time gone by, and on a guest's machine a little more or less of it, so that its
    // race stands where the host's does: 2 per cent, and up to 5 when it is far off, which nobody sees. Who stood still makes up for it alone: the
    // time missed is run as fast as the machine can, the AI at the wheel, and those who drove on notice nothing. Only when
    // that takes too long is the rest given up, and the others wait once until the host is level
    due(acc) {
      if (this.link && this.link.dead) return 0; // (see alive)
      const t = now(); let d = Math.max(0, t - this.last) / 1000;
      if (t < this.last) return 0;
      // (this page stood still for a moment: what the others sent meanwhile is read before the race catches up, so one frame
      // more is waited. Caught up first, the other cars were moved on by guesswork and stood up to 80 cm from their places)
      if (d > 0.15 && !this.still && this.steps && this.work < d * 600) { this.still = true; this.dueT = t; return 0; }
      this.still = false;
      this.last = t; this.frameT = d; const R = this.race, C = this.ses.clock, busy = this.work > d * 600; this.dueT = t;
      if (!this.host && C.off != null) {
        d = this.keepUp(t, d, acc);
        if (this.waits) return 0;
      }
      // (acc: left over from the frames before. busy: the frame was long because of the race's own steps, and more of them
      // at once only make the next one longer)
      // (the race on its own thread: the page's frames go on while that stands still or is slow, and the steps owed pile up. All of it stays owed,
      // on a guest's machine up to four seconds (the host's: HostSpeed), and is made up as fast as it goes: thrown away after three slow
      // requests, a third of a second was lost at the lights.
      // Where this page stood still itself, that comes on top)
      // (a race that runs slower for everybody rushes nowhere: there the player keeps the wheel)
      const L = this.link, quick = this.slowN < 3 && !this.hostSpeed.slow;
      if (L) {
        if (this.host) d = this.hostShare(t, d, acc);
        else {
          this.top = d > 0.5 ? Math.min(CATCH.most, acc + d) : Math.max(CATCH.owed, Math.min(this.top, acc + d));
          if (acc + d > this.top) d = Math.max(0, this.top - acc);
        }
        this.catchT = acc > CATCH.late || d > CATCH.late ? t : 0;
      } else {
        if (this.catchT) { if (acc < 0.05 && d < 0.1) this.catchT = 0; else if (t - this.catchT > CATCH.time) { this.catchT = 0; this.tired = t + CATCH.rest; } } else if (d > 0.1 && !busy && t > this.tired) this.catchT = t;
        if (this.catchT) d = Math.min(d, CATCH.most - acc); else { if (busy) d = Math.min(d, 0.1); if (acc > 0.1) d += 0.1 - acc; }
      }
      this.turns.look(t, acc, Math.max(d, acc), quick, this);
      if (this.catching !== this.turns.ai) this.catchUp(this.turns.ai);
      this.acc = acc + d;
      if (R && !R.green) this.onGrid(t);
      return d;
    }
    // the AI takes the wheel while the race catches up, or gives it back
    catchUp(on) {
      const R = this.race;
      this.catching = on;
      if (on) this.untold = !(F1.HUD && R && R.green && !R.player.finished);
      if (on && !this.untold) F1.HUD.message('YOUR COMPUTER IS BUSY', 'yellow', 'THE AI DRIVES UNTIL THE RACE HAS CAUGHT UP', 2);
      this.wheel();
      if (!on) this.untold = false;
    }
    // before the start: the host has to hear that this computer keeps up, and everybody reads for whom the lights wait
    onGrid(t) {
      if (!this.fit) this.fits(t);
      if (this.race.phase === 'lights' || t - this.t0 <= LIGHTS_SAY || t - this.waitSaidT <= LIGHTS_SAY) return;
      this.waitSaidT = t;
      if (F1.HUD) F1.HUD.message(
        'THE LIGHTS WAIT', 'yellow', this.fit ? 'ANOTHER PLAYER\u2019S COMPUTER IS STILL BUSY' : 'YOUR COMPUTER IS STILL BUSY', 4
      );
    }
    fits(t) {
      if (!this.keepsUp()) this.fitT = 0;
      else if (!this.fitT) this.fitT = t;
      const longEnough = this.fitT && t - this.fitT >= FIT.time;
      // (a window that is not to be seen is drawn a few times a second only, and the AI drives: nothing to wait for)
      if (!longEnough && !document.hidden) return;
      this.fit = true;
      if (this.host) {
        this.ses.players.get(0).fit = true;
        this.ses.lights();
      }
      else if (this.ses.link) this.ses.link.event(['fit', this.o.rn]);
    }
    // is the race level with the host's here, with nothing owed?
    keepsUp() {
      if (this.steps <= 24 || this.waits || Math.abs(this.err || 0) > 24) return false;
      if (this.link) return this.cost < FIT.step && this.acc < CATCH.late;
      return !this.catchT && this.work < (this.frameT || 0) * 900; // (in the page itself: with a tenth of the picture's time to spare)
    }
    // a guest: the time to add (s) so that this race stands where the host's does. With this.waits set it stands still until he is level
    keepUp(t, d, acc) {
      const C = this.ses.clock, R = this.race, early = !!R && !R.green;
      const err = this.err = C.off + C.lost + (C.rate + C.slower) * 0.24 * (t - C.at) + t * 0.24 - (this.steps + (acc + d) * 240);
      // (up to the lights nobody can move: there the clock is simply set, it stands still or is put on)
      if (err < (early ? -12 : -FAR) && !this.catchT) this.waits = true;
      if (err >= -6) this.waits = false;
      this.speed = U.approach(this.speed, 1 + C.slower, SLOW.slew * Math.min(d, LONG));
      this.tellStands(t, this.waits || this.speed < SLOW.stands);
      if (this.waits) return 0;
      if (err > (early ? 12 : FAR)) return d + err / 240;
      // (2 % up to a tenth of a second, growing evenly to 5 % at half a second. Who is ahead of a host that slows down brakes harder:
      // otherwise it would have to stand still at once)
      const far = U.clamp((Math.abs(err) - 24) / 96, 0, 1), most = 0.02 + (err < 0 && C.slower < 0 ? SLOW.harder : 0.03) * far;
      const fix = U.clamp(err * 0.002, -most, most);
      // (each word about the host's speed moves the correction a little: it may only change slowly)
      this.fix = U.approach(this.fix, fix, SLOW.fix * Math.min(d, LONG));
      // (C.rate: how much slower the host's race was measured to run than he says)
      return d * Math.max(0, this.speed + C.rate + this.fix);
    }
    // the host: the time his race gets of the time gone by. The guests are told its speed with the clock and run as fast, so nobody's
    // picture has to stop and wait
    hostShare(t, d, acc) {
      const left = this.undone(t), H = this.hostSpeed, share = H.share(t, d, acc + left / 240, this.cost, this.slowN > 2);
      this.speed = H.speed;
      this.tellSlow(H.told);
      return share;
    }
    // the steps the race's thread has been asked for and has not driven yet, by what a step cost it lately
    undone(t) {
      const L = this.link, asked = L.sent - L.have;
      return asked > 0 ? Math.max(0, asked - (t - this.askT) / this.cost) : 0;
    }
    // a host's thread that owes steps gets the next ones the moment it is done (js/game.js netMore): waiting for the next picture cost it 6
    // per
    // cent of its time, and more on a slow page
    owing() { return this.host && !this.over && (this.hostSpeed.slow || this.acc > CATCH.late); }
    // the host's computer is too slow: a line on every screen for as long as that lasts (the guests hear of it with the clock). Not on
    // a phone held sideways: there it would lie over the PIT button
    tellSlow(on) {
      if (on === this.told) return;
      this.told = on;
      if (!F1.Hints || !this.race || (on && this.race.done)) return;
      if (on && F1.Game.mobile() && innerHeight < Math.min(innerWidth, 500)) return;
      F1.Hints.busy(on ? `${this.host ? 'Your' : 'The host\u2019s'} computer is slow, so the race runs slower for everyone` : null);
    }
    // a guest's race stands, or nearly: said for as long as it does, and once it has gone on not again for a while
    tellStands(t, on) {
      const R = this.race;
      if (!on || !R || !R.green || R.done) {
        this.stands = false;
        return;
      }
      if (this.standT && t - this.standT < (this.stands ? SLOW.again : SLOW.rest)) return;
      this.stands = true;
      this.standT = t;
      if (F1.HUD) F1.HUD.message('WAITING FOR THE HOST', 'yellow', 'THE HOST\u2019S COMPUTER IS BUSY', 2.5);
    }
    // How many steps the race's thread is asked for at once: about 60 ms of its work, so that the picture goes on while it catches up. More
    // when the pictures take long, but for a host no more than SLOW.request ms of work: while a slow thread was busy with 170 steps, nobody
    // knew for two seconds that it was slow
    most() {
      const work = Math.max(30, Math.round(60 / this.cost)), picture = Math.ceil((this.frameT || 0) * 720);
      const bearable = this.host ? Math.round(SLOW.request / Math.max(this.cost, this.lastCost)) : Infinity;
      const n = Math.min(240, Math.max(work, Math.min(picture, bearable)));
      if (!this.link || !this.turns.gentle || this.catching) return n;
      // (the player drives through it: only a little more than the time gone by, and more of it for each second over one that is owed)
      const share = TURN.pace + Math.max(0, this.acc - 1);
      return Math.max(4, Math.min(n, Math.round((now() - this.askT) * 0.24 * share)));
    }
    // what the last request cost the race's thread, by its own clock (js/simworker.js, ms)
    pace(n) {
      const k = this.askN, q = k ? (this.link.ms || 0) / k : 0;
      this.askN = n;
      this.askT = now();
      if (!(q > 0)) return;
      this.lastCost = q;
      this.slowN = q > CATCH.slow ? this.slowN + 1 : 0; this.cost += (Math.min(q, 12) - this.cost) * 0.2;
      if (this.host) this.hostSpeed.measure(k, q);
    }
    asked(n) {
      if (this.link && n > 0) this.pace(n);
      this.work = this.link ? 0 : now() - this.dueT; this.steps += n; this.acc = Math.max(0, this.acc - n / 240); if (!this.link) { const f = this.race.net.flush(this.spare); if (f) { this.spare = f.buf; this.out(f); } } if (this.queue.length) { const q = this.queue; this.queue = []; for (const m of q) this.post(m); }
    }
    // to the race, wherever it runs
    mail(m) { if (this.over) return; if (m.s) this.gotB += m.s.byteLength; if (this.steps) this.post(m); else if (!m.s && this.queue.length < 400) this.queue.push(m); }
    post(m) { if (this.link) { if (this.link.usable) this.link.net(m, m.s ? [m.s] : null); } else if (this.race && this.race.net) this.race.net.mail(m); }
    // the race's own thread has ended by an error, and with it where everybody stands: this machine's race cannot go on
    alive() { if (this.t0 && this.link && this.link.dead && !this.over && F1.Game.net === this && F1.Game.state === 'race') { this.ses.bye(); this.ses.end('broke'); return false; } return true; }
    // from the race: packets [machine, length, bytes...] and events, to where they belong
    out(m) {
      const ses = this.ses, to = id => (this.host ? (ses.players.get(id) || {}).d : ses.link);
      if (m.buf) {
        const dv = new DataView(m.buf);
        for (let o = 0; o < m.len;) { const id = dv.getUint8(o), L = dv.getUint16(o + 1), d = to(id); if (d) { d.state(new Uint8Array(m.buf, o + 3, L)); this.sentB += L; } o += 3 + L; }
        if (this.link && this.link.usable) this.link.net({ spare: m.buf }, [m.buf]);
      }
      if (m.ev) for (const [id, e] of m.ev) { const w = ['r', this.o.rn, e]; if (!this.host) ses.link && ses.link.event(w); else if (id > 0) { const d = to(id); if (d) d.event(w); } else for (const p of ses.players.values()) if (p.d && p.racing) p.d.event(w); }
    }
    // a machine that has gone: the host's AI takes its car
    gone(id, name) { if (this.host) this.mail({ drop: id }); if (this.t0 && name && F1.HUD) F1.HUD.message(name.toUpperCase() + ' HAS LEFT', 'yellow', 'AN AI DRIVER TAKES THE CAR', 3, name); }
    // before the start: these cars go behind all others, in the race and in the page's copy. True when that moves anybody.
    // (grid0, back: for whoever comes to watch. They build the race as the others did, and are told of this after it)
    behind(ids) { const o = this.o, g = [...o.grid.filter(c => !ids.includes(c)), ...o.grid.filter(c => ids.includes(c))]; if (this.t0 || g.every((c, k) => c === o.grid[k])) return false; this.grid0 = o.grid; this.back = ids; o.grid = g; if (this.race && this.race.net.grid) this.race.net.grid(g); this.post({ grid: g }); return true; }
    // the AI drives while a menu is open or another window is in front
    // (that the player has it back is only news where it was said that the AI had it, and not before the lights)
    wheel() {
      const a = this.menuOn || this.isAway || this.catching;
      if (a === this.auto) return;
      const own = a && !this.catching; // (the player's own doing, not a computer that fell behind: js/netsim.js LetGo)
      this.auto = a;
      if (this.race) this.race.net.auto = a;
      if (this.link) this.mail({ auto: a, own });
      else if (this.race) {
        this.race.net.auto = !a;
        this.race.net.wheel(a, own);
      }
      if (F1.HUD && !this.menuOn && !this.catching && this.t0 && !this.race.player.finished && (a || this.race.green && !this.untold))
        F1.HUD.message(a ? 'AI AT THE WHEEL' : 'YOU HAVE THE WHEEL', 'blue', a ? 'CLICK THIS WINDOW TO DRIVE' : '', a ? 4 : 1.5); }
    away(on) { this.isAway = !!on; this.wheel(); }
    menu(on) { this.menuOn = !!on; this.wheel(); }
    // (another race of the session takes over, on the same circuit)
    yield() { this.shut(); F1.Game.launchStop(); }
    shut() {
      this.tellSlow(false);
      this.over = true;
      removeEventListener('focus', this.onfocus);
      F1.SimWorker.Link.onNet = F1.SimWorker.Link.onSnap = null;
    }
    // the player has left the race's screen (Game.quitToMenu); then where to go
    left() { if (this.over) return; if (this.go === 'lobby') this.ses.back(); else { this.shut(); if (!this.ses.over) this.ses.leave(); } }
    home() { F1.UI.go('net'); }
    // the race cannot go on here: the host has gone, or this machine was too late
    stop(why) {
      if (this.over) return; const G0 = F1.Game;
      const racing = G0.net === this && !!this.t0; if (why === 'late' || why === 'odd') this.go = 'lobby'; else this.shut();
      if (racing) { if (F1.HUD && G0.state === 'race') F1.HUD.message(why === 'host' ? 'THE HOST HAS LEFT' : why === 'left' ? 'YOU HAVE LEFT' : why === 'broke' ? 'THE GAME HAD AN ERROR' : 'THE CONNECTION TO THE HOST IS LOST', 'red', 'THE RACE IS OVER', 3); if (G0.state === 'results') return; setTimeout(() => { if (G0.net === this) G0.quitToMenu(); }, why === 'left' ? 0 : 2500); return; }
      // (still loading: the loading screen goes)
      if (why === 'late' || why === 'odd') this.ses.back(); G0.launchStop(); G0.pendingRace = null; G0.state = 'menu'; document.getElementById('shade').className = 'on'; F1.UI.go('net');
    }
    lobby() { this.go = 'lobby'; F1.Game.quitToMenu(); }
    leave() { this.go = ''; F1.Game.quitToMenu(); }
  }

  const Net = {
    CFG, BUILD, Codes, Check, SETS, cleanSet, localWire, cloudWire, last: '',
    get session() { return S; },
    can: () => (typeof RTCPeerConnection === 'undefined' ? 'This browser cannot connect players (it has no WebRTC).' : !(G.crypto && crypto.subtle) ? 'Multiplayer only works in the online version of the game.' : ''),
    host(me) { if (S) S.leave(); Net.last = ''; S = new Session(true, me); return S; },
    guest(me) { if (S) S.leave(); Net.last = ''; S = new Session(false, me); return S; },
    plug(kind, g) { PLUGS.set(kind, g); }, changed,
    on(f) { listeners.add(f); return () => listeners.delete(f); },
    // an invitation in the page's address (#join=...): its code, once. Nothing is opened for it before the player clicks
    fromLink() { const m = /[#&]join=([\w-]+)/.exec(location.hash); if (!m) return ''; try { history.replaceState(null, '', location.pathname + location.search); } catch (e) { /* a file */ } return m[1]; },
    linkOf: code => location.href.split('#')[0] + '#join=' + code,
    // a room's code in the page's address (?room=...), once, in the same way
    fromRoom() { const c = roomOf(location.search); if (!c || !/[?&]room=/i.test(location.search)) return ''; try { const q = new URLSearchParams(location.search); for (const k of [...q.keys()]) if (/^room$/i.test(k)) q.delete(k); history.replaceState(null, '', location.pathname + (q + '' ? '?' + q : '') + location.hash); } catch (e) { /* a file */ } return c; },
    roomLink: code => location.origin + location.pathname + '?room=' + code, roomOf,
  };
  F1.Net = Net;
})(typeof window !== 'undefined' ? window : globalThis);
