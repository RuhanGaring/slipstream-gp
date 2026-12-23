// Slipstream's room server: it passes the messages with which two browsers find each other (js/net.js Session.room), and
// nothing else. The race itself never comes through here. One Durable Object per room; its sockets hibernate, so a lobby
// that waits costs nothing; what must outlive a sleep hangs on the sockets themselves (serializeAttachment). No timers:
// one alarm closes a room that was forgotten.
import { DurableObject } from 'cloudflare:workers';

const CODE = /^[A-HJ-NP-Z2-9]{6}$/, FROM = /^[a-z0-9]{4,16}$/, LIFE = 3 * 3600 * 1000;
const MAX_GUESTS = 24, MAX_LEN = 1500, MAX_GUEST = 6, MAX_HOST = 400;

export default {
  async fetch(request, env) {
    const url = new URL(request.url), m = /^\/room\/([^/]+)$/.exec(url.pathname);
    if (!m) return new Response('Slipstream rooms', { status: url.pathname === '/' ? 200 : 404 });
    const code = decodeURIComponent(m[1]).toUpperCase();
    if (!CODE.test(code)) return new Response('no such room', { status: 404 });
    if (request.headers.get('Upgrade') !== 'websocket') return new Response('a WebSocket is expected here', { status: 426 });
    // (a browser says which page is asking and cannot be made to lie about it by that page)
    if (!String(env.ORIGINS || '').split(',').map(s => s.trim()).includes(request.headers.get('Origin') || '')) return new Response('not from here', { status: 403 });
    return env.ROOMS.getByName(code).fetch(request);
  },
};

export class Room extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    // (the page's sign of life every 25 s is answered without waking the object)
    this.ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong'));
  }
  async fetch(request) {
    const host = new URL(request.url).searchParams.get('host') === '1', there = this.ctx.getWebSockets('host').length > 0;
    if (host && there) return new Response('that room is taken', { status: 409 });
    if (!host && !there) return new Response('no such room', { status: 404 });
    if (!host && this.ctx.getWebSockets('guest').length >= MAX_GUESTS) return new Response('that room is full', { status: 429 });
    const [client, server] = Object.values(new WebSocketPair());
    this.ctx.acceptWebSocket(server, [host ? 'host' : 'guest']);
    server.serializeAttachment({ host, from: '', n: 0 });
    if (host) await this.ctx.storage.setAlarm(Date.now() + LIFE);
    return new Response(null, { status: 101, webSocket: client });
  }
  webSocketMessage(ws, text) {
    const a = ws.deserializeAttachment();
    if (typeof text !== 'string' || text.length > MAX_LEN || ++a.n > (a.host ? MAX_HOST : MAX_GUEST)) { ws.close(1008, 'too much'); return; }
    let m; try { m = JSON.parse(text); } catch { m = null; }
    if (!m || typeof m !== 'object') { ws.close(1008, 'not understood'); return; }
    if (a.host) {
      // to the one guest it is meant for, never to the others: an offer holds the host's addresses
      if (typeof m.to === 'string' && (m.t === 'offer' && typeof m.code === 'string' || m.t === 'no')) {
        const out = JSON.stringify(m.t === 'offer' ? { t: 'offer', to: m.to, code: m.code } : { t: 'no', to: m.to, why: 'full' });
        for (const g of this.ctx.getWebSockets('guest')) if (g.deserializeAttachment().from === m.to) g.send(out);
      }
    } else if (typeof m.from === 'string' && FROM.test(m.from) && (!a.from || a.from === m.from) && (m.t === 'join' || m.t === 'answer' && typeof m.code === 'string')) {
      // (two guests with one name: the second is not heard)
      if (a.from || !this.ctx.getWebSockets('guest').some(g => g !== ws && g.deserializeAttachment().from === m.from)) {
        a.from = m.from;
        for (const h of this.ctx.getWebSockets('host')) h.send(JSON.stringify(m.t === 'join' ? { t: 'join', from: m.from } : { t: 'answer', from: m.from, code: m.code }));
      }
    }
    ws.serializeAttachment(a);
  }
  async webSocketClose(ws) {
    if (!ws.deserializeAttachment().host) return;
    for (const g of this.ctx.getWebSockets('guest')) g.close(1000, 'the host has left');
    await this.ctx.storage.deleteAll();
  }
  webSocketError(ws) { return this.webSocketClose(ws); }
  async alarm() { for (const s of this.ctx.getWebSockets()) s.close(1000, 'the room has closed'); await this.ctx.storage.deleteAll(); }
}
