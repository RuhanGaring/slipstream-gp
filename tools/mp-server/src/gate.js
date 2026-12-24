// Who may come in: the one place where the open races (open.js) ask the moderation (mod.js), and the only one.
import { openName } from './names.js';
import * as mod from './mod.js';

// The address somebody comes from, as a salted hash, for the limits per address: kept nowhere as it is. (Its salt changes
// every week, mod.js; a line of days would then count as another address, which harms nobody.)
export const address = (env, request) => mod.address(env, request);
// kind: 'host' (announce an open race) or 'join'. { ok, tag, mark, name } or { ok: false, why, until, no, reason }.
// tag: this person in this race; mark: the same person in every race, for as long as their browser keeps its key
const WHY = { down: 'server', busy: 'many', rename: 'name', room: 'bad' }; // (as js/netopen.js calls them)
export async function mayEnter(env, addr, o) { const r = await mod.mayEnter(env, addr, Object.assign({}, o, { name: openName(o.name) })); return r.ok ? r : Object.assign({}, r, { why: WHY[r.why] || r.why }); }
// the switches: { open, quick }. Asked at most every ten seconds; if nobody answers, shut
let held = null, at = 0;
export async function flags(env) { if (!held || Date.now() - at > 10e3 || Date.now() < at) { const f = await mod.flags(env); if (f.down) { held = null; return f; } held = f; at = Date.now(); } return held; }
