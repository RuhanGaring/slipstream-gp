// Who may come in: the one place where the open races (open.js) ask somebody else. This version lets everybody in whose
// name can be shown, and makes the handles itself. The moderation (mod.js) takes its place here and nowhere else.
//
// STAND-IN. It knows no bans and no switches, so nobody may ever play through it: the open races stay off with it, whatever
// secrets the server has (flags below), and `npm test` fails (test-open.mjs, "door"). Where a merge meets this file and the
// moderation's, the moderation's is the right one, whole.
import { openName } from './names.js';

const hex = b => [...new Uint8Array(b)].map(v => v.toString(16).padStart(2, '0')).join('');
// a hash that nobody can work back from, or make for somebody else: keyed with a secret of the server's
export async function sign(env, text) {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode('slipstream ' + env.TURN_KEY_API_TOKEN), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return hex(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(text)));
}
// The address somebody comes from, as such a hash, for the limits per address. (An IPv6 address is cut to the part that
// belongs to one home; the address itself is kept nowhere.)
export async function address(env, request) {
  let ip = request.headers.get('CF-Connecting-IP') || 'none';
  if (ip.includes(':')) { const [l, r] = ip.toLowerCase().split('::'), L = l ? l.split(':') : [], R = r ? r.split(':') : []; ip = [...L, ...Array(Math.max(0, 8 - L.length - R.length)).fill('0'), ...R].slice(0, 4).join(':'); }
  return (await sign(env, 'address ' + ip)).slice(0, 16);
}
// kind: 'host' (announce an open race) or 'join'. { ok, tag, mark, name } or { ok: false, why, ... }.
// tag: this person in this race; mark: the same person in every race (for "do not meet again")
export async function mayEnter(env, addr, { kind, room, name }) {
  return { ok: true, tag: hex(crypto.getRandomValues(new Uint8Array(4))), mark: (await sign(env, 'mark ' + addr)).slice(0, 10), name: openName(name) };
}
// the switches: { open, quick }. Off, but for the tests on one's own computer, which say so (STAND_IN)
export async function flags(env) { const on = env.STAND_IN === 'for tests only'; return { open: on, quick: on }; }
