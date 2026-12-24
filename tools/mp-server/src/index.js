// Slipstream's room server: it passes the messages with which two browsers find each other (js/net.js Session.room), and
// nothing else. The race itself never comes through here. One Durable Object per room; its sockets hibernate, so a lobby
// that waits costs nothing; what must outlive a sleep hangs on the sockets themselves (serializeAttachment). No timers:
// one alarm closes a room that was forgotten.
import { DurableObject } from 'cloudflare:workers';
<<<<<<< HEAD
import { openRoute } from './open.js';
export { Open } from './open.js'; // (the open races: their list, and the way in)
=======
import { modRoute, Mod } from './mod.js';
export { Mod };
>>>>>>> feature/mp-admin

const CODE = /^[A-HJ-NP-Z2-9]{6}$/, FROM = /^[a-z0-9]{4,16}$/, KEY = /^[a-z0-9]{16,40}$/, LIFE = 3 * 3600 * 1000;
const MAX_GUESTS = 24, MAX_LEN = 1500, MAX_GUEST = 6, MAX_HOST = 400;

// A page cannot see why a WebSocket was refused. So it is let in for one word, and that word says why.
function turnAway(why) {
  const [client, server] = Object.values(new WebSocketPair());
  server.accept(); server.send(JSON.stringify({ t: 'no', why })); server.close(4000, why);
  return new Response(null, { status: 101, webSocket: client });
}

export default {
<<<<<<< HEAD
  async fetch(request, env) {
    const url = new URL(request.url), open = url.pathname === '/open', m = /^\/room\/([^/]+)$/.exec(url.pathname);
    if (!m && !open) return new Response('Slipstream rooms', { status: url.pathname === '/' ? 200 : 404 });
    const code = open ? '' : m[1].toUpperCase();
    if (!open && !CODE.test(code)) return new Response('no such room', { status: 404 });
=======
  async fetch(request, env, ctx) {
    // (moderation of the open races and the admin site, src/mod.js)
    const its = await modRoute(request, env, ctx); if (its) return its;
    const url = new URL(request.url), m = /^\/room\/([^/]+)$/.exec(url.pathname);
    if (!m) return new Response('Slipstream rooms', { status: url.pathname === '/' ? 200 : 404 });
    const code = m[1].toUpperCase();
    if (!CODE.test(code)) return new Response('no such room', { status: 404 });
>>>>>>> feature/mp-admin
    if (request.headers.get('Upgrade') !== 'websocket') return new Response('a WebSocket is expected here', { status: 426 });
    // (a browser says which page is asking and cannot be made to lie about it by that page)
    if (!String(env.ORIGINS || '').split(',').map(s => s.trim()).includes(request.headers.get('Origin') || '')) return new Response('not from here', { status: 403 });
    return open ? openRoute(request, env) : env.ROOMS.getByName(code).fetch(request);
  },
};

export class Room extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    // (the page's sign of life every 25 s is answered without waking the object)
    this.ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong'));
  }
  // the host's socket: the one that has not been replaced by a newer one of the same host
  host(but) { return this.ctx.getWebSockets('host').find(h => h !== but && !h.deserializeAttachment().old) || null; }
  async fetch(request) {
    const key = new URL(request.url).searchParams.get('host'), there = this.host();
    if (key !== null) {
      if (!KEY.test(key)) return turnAway('taken');
      // (a host whose connection broke comes back with the key it opened the room with, often before the old socket is known to be dead)
      if (there) {
        const a = there.deserializeAttachment(); if (a.key !== key) return turnAway('taken');
        a.old = true; there.serializeAttachment(a); there.close(4001, 'replaced');
      }
    } else {
      if (!there) return turnAway('none');
      if (!there.deserializeAttachment().open) return turnAway('racing');
      if (this.ctx.getWebSockets('guest').length >= MAX_GUESTS) return turnAway('full');
    }
    const [client, server] = Object.values(new WebSocketPair());
    this.ctx.acceptWebSocket(server, [key !== null ? 'host' : 'guest']);
    server.serializeAttachment(key !== null ? { host: true, key, open: true, n: 0 } : { host: false, from: '', n: 0 });
    if (key !== null) await this.ctx.storage.setAlarm(Date.now() + LIFE);
    server.send('{"t":"ok"}');
    return new Response(null, { status: 101, webSocket: client });
  }
  webSocketMessage(ws, text) {
    const a = ws.deserializeAttachment();
    if (a.old) return;
    if (typeof text !== 'string' || text.length > MAX_LEN || ++a.n > (a.host ? MAX_HOST : MAX_GUEST)) { ws.close(1008, 'too much'); return; }
    let m; try { m = JSON.parse(text); } catch { m = null; }
    if (!m || typeof m !== 'object') { ws.close(1008, 'not understood'); return; }
    if (a.host) {
      // (shut while a race is on: nobody can come in then)
      if (m.t === 'open') a.open = m.v === true;
      // to the one guest it is meant for, never to the others: an offer holds the host's addresses
      else if (typeof m.to === 'string' && (m.t === 'offer' && typeof m.code === 'string' || m.t === 'no')) {
        const out = JSON.stringify(m.t === 'offer' ? { t: 'offer', to: m.to, code: m.code } : { t: 'no', to: m.to, why: m.why === 'racing' ? 'racing' : 'full' });
        for (const g of this.ctx.getWebSockets('guest')) if (g.deserializeAttachment().from === m.to) g.send(out);
      }
    } else if (typeof m.from === 'string' && FROM.test(m.from) && (!a.from || a.from === m.from) && (m.t === 'join' || m.t === 'answer' && typeof m.code === 'string')) {
      // (two guests with one name: the second is not heard)
      if (a.from || !this.ctx.getWebSockets('guest').some(g => g !== ws && g.deserializeAttachment().from === m.from)) {
        a.from = m.from;
        const h = this.host(); if (h) h.send(JSON.stringify(m.t === 'join' ? { t: 'join', from: m.from } : { t: 'answer', from: m.from, code: m.code }));
      }
    }
    ws.serializeAttachment(a);
  }
  async webSocketClose(ws, code) {
    // (the other side waits for this word before it believes that the line is closed)
    try { if (code >= 1000 && code < 5000 && ![1004, 1005, 1006, 1015].includes(code)) ws.close(code); else ws.close(); } catch { /* closed */ }
    const a = ws.deserializeAttachment();
    if (!a.host || a.old || this.host(ws)) return;
    for (const g of this.ctx.getWebSockets('guest')) g.close(4000, 'none');
    await this.ctx.storage.deleteAll();
  }
  webSocketError(ws) { return this.webSocketClose(ws); }
  async alarm() { for (const s of this.ctx.getWebSockets()) s.close(1000, 'the room has closed'); await this.ctx.storage.deleteAll(); }
}
