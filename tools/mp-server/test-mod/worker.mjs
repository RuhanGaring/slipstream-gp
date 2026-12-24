// The room server as it is, with what only a test needs around it: a clock that can be put forward, made up rooms, and a
// way to knock at the door of the open races. Never uploaded: tools/mp-server/wrangler.jsonc does not know it.
import worker, { Room, Open } from '../src/index.js';
import { Mod, mayEnter, nameOk, flags, address } from '../src/mod.js';
import { live } from '../src/live.js';
export { Room, Open, Mod };
const real = Date.now.bind(Date); let off = 0, rooms = [], did = [], broken = false; Date.now = () => real() + off;
live.usage = async () => ({ gb: 38.2, limit: 600 }); live.listRooms = async () => { if (broken) throw new Error('broken'); return rooms; };
live.removePlayer = async (env, code, tag, why) => { did.push(['remove', code, tag, why]); for (const r of rooms) if (r.code === code) r.people = r.people.filter(p => p.tag !== tag); };
live.closeRoom = async (env, code, why) => { did.push(['close', code, why]); rooms = rooms.filter(r => r.code !== code); }; live.noticeRoom = async (env, code, n) => { did.push(['notice', code, n]); };
export default {
  async fetch(request, env, ctx) {
    const u = new URL(request.url); if (!u.pathname.startsWith('/test/')) return worker.fetch(request, env, ctx); const o = request.method === 'POST' ? await request.json() : {}, J = x => new Response(JSON.stringify(x === undefined ? null : x));
    switch (u.pathname.slice(6)) {
      case 'clock': off = o.off; return J(off);
      case 'enter': return J(await mayEnter(o.down ? { MOD: { getByName() { throw new Error('down'); } } } : env, o.asAddr ? await address(env, request) : request, o));
      case 'rooms': rooms = o.rooms; return J(1); case 'broken': broken = o.on; return J(1); case 'did': { const d = did; did = []; return J(d); }
      case 'name': return J(await nameOk(env, o.name)); case 'flags': return J(await flags(env)); case 'address': return J(await address(env, request));
      case 'clear': return J(await env.MOD.getByName('main').daily());
      case 'sql': return J(await env.MOD.getByName('main').q(o.q, ...(o.a || [])));
    }
    return new Response('?', { status: 404 });
  },
};
