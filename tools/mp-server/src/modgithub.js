// The second way in for admins: signing in with GitHub (docs/moderation.md), for whoever does not want Cloudflare Access.
// GITHUB_ADMINS holds the numbers of the accounts that may come in (the number stays when somebody renames their account, and
// a name given up can be taken by a stranger), the first of them the owner's. GITHUB_ID and GITHUB_SECRET belong to an
// "OAuth app" of the owner's. The app asks GitHub for nothing but who it is (no scopes), and GitHub's token is thrown away
// as soon as that is known. After that a cookie of our own counts, which the server can void (table "sessions" in mod.js).
//
// Everything is signed with keys made from GITHUB_SECRET. So a new secret signs everybody out at once.
const LOCAL = /^127\.0\.0\.1(:\d+)?$/, ENC = new TextEncoder(), WAY = 10 * 60e3; // ms from the first tap until GitHub has to have sent them back
export const STAY = 7 * 24 * 3600e3; // ms a sign-in lasts
const GO = '__Host-slip-go', IN = '__Host-slip-in', RANDOM = /^[\w-]{43}$/;
const b64 = b => btoa(String.fromCharCode(...new Uint8Array(b))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''), some = () => b64(crypto.getRandomValues(new Uint8Array(32)));
const sign = async (S, label, t) => b64(await crypto.subtle.sign('HMAC', await crypto.subtle.importKey('raw', ENC.encode(S.secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']), ENC.encode(`slipstream|${label}|${S.id}|${t}`)));
const same = (a, b) => { if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) return false; let d = 0; for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i); return d === 0; };
const cookie = (request, name) => { for (const c of (request.headers.get('Cookie') || '').slice(0, 8192).split(';')) { const i = c.indexOf('='); if (c.slice(0, i).trim() === name) return c.slice(i + 1).trim(); } return ''; };
const bake = (name, v, s, site) => `${name}=${v}; Path=/; Max-Age=${s}; Secure; HttpOnly; SameSite=${site}`;

export function settings(env, host) {
  const ids = String(env.GITHUB_ADMINS || '').split(',').map(s => s.trim()), id = String(env.GITHUB_ID || '').trim(), secret = String(env.GITHUB_SECRET || '').trim();
  if (ids.length > 20 || !ids.every(x => /^[1-9]\d{0,14}$/.test(x)) || !/^[\w.-]{10,64}$/.test(id) || !/^[\x21-\x7e]{20,255}$/.test(secret)) return null;
  // (a stand-in for GitHub only for a Worker on this computer: tests)
  const here = LOCAL.test(host), t = String(env.GITHUB_TEST || ''), stand = here && /^http:\/\/127\.0\.0\.1:\d+$/.test(t) ? t : ''; return { ids, id, secret, web: stand || 'https://github.com', api: stand || 'https://api.github.com', back: `${here ? 'http' : 'https'}://${host}/admin/back` };
}

// { mail, name, owner, row } or null. known: asks the object whether it still has this sign-in
export async function who(request, S, known) {
  const [r, m, x] = cookie(request, IN).split('.'); if (x !== undefined || !RANDOM.test(r) || !same(m, await sign(S, 'in', r))) return null;
  const row = await sign(S, 'row', r), p = await known(row), n = p && /^github (\d+)$/.exec(p.mail); if (!n || !S.ids.includes(n[1])) return null; // (taken off the list: out at once)
  return { mail: p.mail, name: p.name, owner: n[1] === S.ids[0], row };
}

// ---------- the pages before the sign-in ----------
export function page(title, text, o = {}) {
  const nonce = some(), css = ':root{color-scheme:dark light;--g:#0c0508;--i:#fff;--d:#cbbec2;--t:#d9183a}@media(prefers-color-scheme:light){:root{--g:#fbf8f9;--i:#1c1216;--d:#54444a}}body{margin:0;background:var(--g);color:var(--i);font:1rem/1.45 system-ui,sans-serif}main{max-width:26rem;margin:0 auto;padding:18vh 1rem 2rem}h1{font-size:1.5rem;line-height:1.2;margin:0 0 .5rem}p{margin:0 0 1.5rem;color:var(--d)}a{display:block;padding:.85rem 1rem;border-radius:.4rem;background:var(--t);color:#fff;font-weight:650;text-align:center;text-decoration:none}a:focus-visible{outline:2px solid var(--i);outline-offset:2px}';
  const H = new Headers({ 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer', 'X-Robots-Tag': 'noindex', 'X-Frame-Options': 'DENY', 'Strict-Transport-Security': 'max-age=31536000', 'Cross-Origin-Opener-Policy': 'same-origin', 'Content-Security-Policy': `default-src 'none'; style-src 'nonce-${nonce}'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'` });
  for (const c of o.cookies || []) H.append('Set-Cookie', c);
  // (title, text and link are ours, never a visitor's)
  return new Response(`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex">${o.on ? '<meta http-equiv="refresh" content="0;url=/admin">' : ''}<title>Slipstream admin</title><style nonce="${nonce}">${css}</style></head><body><main><h1>${title}</h1><p>${text}</p><a href="${o.on ? '/admin' : '/admin/login'}">${o.on ? 'Go on' : 'Sign in with GitHub'}</a></main></body></html>`, { status: o.status || 200, headers: H });
}
export const closed = () => page('Slipstream admin', 'Sign in to go on. GitHub is asked for nothing but who you are.', { status: 403 });

// ---------- there and back ----------
// (tries that ask GitHub something, per address and copy of the Worker; kept in memory only)
const tries = new Map();
function often(ip) { const t = Date.now(); let a = tries.get(ip); if (!a || t - a.t > WAY || t < a.t) { if (tries.size > 2000) tries.clear(); a = { t, n: 0 }; tries.set(ip, a); } return ++a.n > 10; }
// state: random, in the address and signed in a cookie, so that only the browser that began can end it. The PKCE verifier is
// made from it with a key only the server has, and is therefore in neither of the two
async function begin(S) {
  const s = some(), end = Date.now() + WAY, v = await sign(S, 'pkce', s), q = new URLSearchParams({ client_id: S.id, redirect_uri: S.back, state: s, code_challenge: b64(await crypto.subtle.digest('SHA-256', ENC.encode(v))), code_challenge_method: 'S256', allow_signup: 'false' });
  return new Response(null, { status: 302, headers: { Location: `${S.web}/login/oauth/authorize?${q}`, 'Set-Cookie': bake(GO, `${s}.${end}.${await sign(S, 'go', s + '.' + end)}`, WAY / 1000, 'Lax'), 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' } });
}
const ask = (u, o) => fetch(u, Object.assign({ redirect: 'manual', signal: AbortSignal.timeout(8000) }, o, { headers: Object.assign({ Accept: 'application/json', 'User-Agent': 'slipstream-admin' }, o.headers) }));
async function end(request, S, url, letIn) {
  const gone = bake(GO, '', 0, 'Lax'), no = (t, x, status) => page(t, x, { status: status || 403, cookies: [gone] }), Q = url.searchParams, [s, till, m, x] = cookie(request, GO).split('.');
  if (x !== undefined || !RANDOM.test(s) || !/^\d{13}$/.test(till) || !same(m, await sign(S, 'go', s + '.' + till)) || +till < Date.now() || Q.getAll('state').length !== 1 || !same(Q.get('state'), s)) return no('That did not work', 'This sign-in was not begun in this browser, or it took longer than ten minutes. Begin again.');
  const code = Q.get('code') || ''; if (Q.has('error') || Q.getAll('code').length !== 1 || !/^[\w-]{8,200}$/.test(code)) return no('Not signed in', 'GitHub did not confirm it. Nothing has been changed.');
  if (often(request.headers.get('CF-Connecting-IP') || '')) return no('Too many tries', 'Wait ten minutes and begin again.', 429);
  let user;
  try {
    const r = await ask(S.web + '/login/oauth/access_token', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ client_id: S.id, client_secret: S.secret, code, redirect_uri: S.back, code_verifier: await sign(S, 'pkce', s) }).toString() }), a = r.ok ? await r.json() : null, token = a && a.access_token;
    if (typeof token !== 'string' || !/^[\w.-]{10,1000}$/.test(token) || String(a.token_type).toLowerCase() !== 'bearer') return no('Not signed in', 'GitHub did not accept it. Begin again. If it happens every time, the two values of the app in Cloudflare are not right.');
    const u = await ask(S.api + '/user', { headers: { Accept: 'application/vnd.github+json', Authorization: 'Bearer ' + token } }); user = u.ok ? await u.json() : null;
    // (the token has done its work. If GitHub does not void it now, nobody has it all the same: it is kept nowhere)
    await ask(`${S.api}/applications/${S.id}/token`, { method: 'DELETE', headers: { Accept: 'application/vnd.github+json', 'Content-Type': 'application/json', Authorization: 'Basic ' + btoa(S.id + ':' + S.secret) }, body: JSON.stringify({ access_token: token }) }).catch(() => null);
  } catch (e) { console.error('mod.github', e && e.name); return no('GitHub does not answer', 'Try again in a minute.', 503); }
  // the number, and nothing but the number, says who it is
  if (!user || !Number.isSafeInteger(user.id) || user.id <= 0) return no('Not signed in', 'GitHub did not say who you are. Begin again.');
  if (!S.ids.includes(String(user.id))) return no('Not on the list', `This GitHub account has the number ${user.id}, and that number is not on the list of admins.`);
  const r = some(), name = typeof user.login === 'string' && /^[A-Za-z0-9-]{1,39}$/.test(user.login) ? user.login : 'admin';
  try { await letIn(await sign(S, 'row', r), 'github ' + user.id, name, Date.now() + STAY); } catch (e) { return no('The server does not answer', 'Try again in a minute.', 503); }
  // (a page and not a redirect: a SameSite=Strict cookie is not sent on a journey that began at github.com)
  return page('Signed in', 'One moment.', { on: true, cookies: [gone, bake(IN, `${r}.${await sign(S, 'in', r)}`, STAY / 1000, 'Strict')] });
}
export async function route(request, S, url, path, letIn) {
  if (path !== 'login' && path !== 'back') return null; if (request.method !== 'GET') return page('Not here', 'Begin again.', { status: 405 });
  return path === 'login' ? begin(S) : end(request, S, url, letIn);
}
export const OUT = bake(IN, '', 0, 'Strict');
