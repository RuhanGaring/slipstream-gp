// Who is at the admin site. There are two ways to sign in, and whichever one's settings the owner has entered is the one that
// works: Cloudflare Access (below) or GitHub (modgithub.js). A setting of each, or none at all: closed, since then nobody can
// say which one was meant to count.
//
// Cloudflare Access stands before /admin and hands on a token it has signed; here that token is
// checked again, against two fixed values the owner has entered: ACCESS_TEAM (https://<team>.cloudflareaccess.com) and
// ACCESS_AUD (the application's audience tag). Everybody can have an Access team of their own and sign tokens with it, so a
// good signature proves nothing by itself: the keys come from the one team's address and from nowhere else, and issuer and
// audience must be the two values. Anything missing, here or in the token: nobody.
import * as github from './modgithub.js';

const TEAM = /^https:\/\/[a-z0-9][a-z0-9-]{0,62}\.cloudflareaccess\.com$/, LOCAL = /^http:\/\/127\.0\.0\.1:\d+$/, AUD = /^[a-f0-9]{64}$/;
const bytes = s => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0)), json = s => JSON.parse(new TextDecoder().decode(bytes(s)));
const HOUR = 3600e3, SLACK = 30; // s, two clocks may differ by so much

function settings(env, host) {
  const team = String(env.ACCESS_TEAM || '').trim().replace(/\/$/, ''), aud = String(env.ACCESS_AUD || '').trim();
  // (a team on this computer only for a Worker on this computer: tests)
  return (TEAM.test(team) || LOCAL.test(team) && /^127\.0\.0\.1(:\d+)?$/.test(host)) && AUD.test(aud) ? { team, aud } : null;
}

// the team's public keys, kept for an hour; asked for again when a token names one that is not among them, twice a minute at most
let held = { team: '', at: 0, keys: new Map() };
async function keyOf(team, kid) {
  const t = Date.now(), old = held.team !== team || t - held.at > HOUR;
  if (old || !held.keys.has(kid) && t - held.at > 30e3) {
    const r = await fetch(team + '/cdn-cgi/access/certs', { redirect: 'manual', signal: AbortSignal.timeout(5000) }); if (!r.ok) throw new Error('certs ' + r.status);
    const keys = new Map();
    for (const k of ((await r.json()).keys || []).slice(0, 10)) if (k.kty === 'RSA' && typeof k.kid === 'string') keys.set(k.kid, await crypto.subtle.importKey('jwk', { kty: 'RSA', n: k.n, e: k.e, alg: 'RS256', ext: true }, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify']));
    held = { team, at: t, keys };
  }
  return held.keys.get(kid) || null;
}

// { by: 'access' or 'github', S: its settings } or null
export function way(env, host) {
  const any = (...k) => k.some(x => String(env[x] || '').trim()), a = any('ACCESS_TEAM', 'ACCESS_AUD'), g = any('GITHUB_ADMINS', 'GITHUB_ID', 'GITHUB_SECRET'); if (a === g) return null;
  const S = a ? settings(env, host) : github.settings(env, host); return S && { by: a ? 'access' : 'github', S };
}
// Somebody with a name of theirs, { by, mail, ... }, or null. known: does the object still have this sign-in? (GitHub only)
export async function who(request, W, known) {
  if (!W) return null; const p = W.by === 'github' ? await github.who(request, W.S, known) : await access(request, W.S); return p && Object.assign({ by: W.by }, p);
}
async function access(request, S) {
  const token = request.headers.get('Cf-Access-Jwt-Assertion'); if (!token || token.length > 8192) return null;
  try {
    const p = token.split('.'); if (p.length !== 3) return null;
    const h = json(p[0]); if (h.alg !== 'RS256' || typeof h.kid !== 'string') return null;
    const key = await keyOf(S.team, h.kid); if (!key || !await crypto.subtle.verify('RSASSA-PKCS1-v1_5', key, bytes(p[2]), new TextEncoder().encode(p[0] + '.' + p[1]))) return null;
    const c = json(p[1]), t = Date.now() / 1000, aud = Array.isArray(c.aud) ? c.aud : [c.aud];
    if (c.iss !== S.team || !aud.includes(S.aud) || !(c.exp > t - SLACK) || c.nbf != null && !(c.nbf <= t + SLACK) || !(c.iat <= t + SLACK)) return null;
    // (a service token has no address: no person)
    if (typeof c.email !== 'string' || !/^[^\s@]{1,100}@[^\s@]{1,150}$/.test(c.email) || typeof c.sub !== 'string' || !c.sub) return null;
    return { mail: c.email.toLowerCase() };
  } catch (e) { return null; }
}
