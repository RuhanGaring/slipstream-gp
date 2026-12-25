// node first.mjs   Reports that come in before anybody has ever signed in, even before a sign-in is configured at all, are
// there when the owner comes in for the first time; and the switch for the open races works at once. On this computer only.
import path from 'node:path'; import { HERE, BASE, teamServer, server, Player, Admin, tidy } from './lib.mjs';
let bad = 0, n = 0; const ck = (ok, what, more) => { n++; if (!ok) bad++; console.log((ok ? 'ok   ' : 'FAIL ') + what + (!ok && more !== undefined ? '  ' + JSON.stringify(more).slice(0, 400) : '')); };
process.env.STATE = process.env.STATE || path.join(HERE, '.state'); await tidy(); const team = await teamServer(); let S;
try {
  const R = 'ABCDEF', a = new Player('Anna'), b = new Player('Bert'), c = new Player('Cleo'), A = new Admin();
  S = await server({ ACCESS_TEAM: null, ACCESS_AUD: null }); ck((await fetch(BASE + '/admin')).status === 403, 'no sign-in is configured: the page is closed');
  for (const [i, p] of [a, b, c].entries()) { await p.enter(R, i === 0); await p.race(1); } ck((await a.report(b, 1)).ok === 1 && (await c.report(b, 5)).ok === 1, 'two reports are taken all the same'); await S.stop();
  S = await server(); const me = await A.get('me'), q = await A.get('reports'); ck(me.role === 'owner', 'then the owner comes in for the first time', me); ck(q.all === 1 && q.list[0].name === 'Bert' && (await A.get('case?no=' + q.list[0].no)).reports.length === 2, 'and finds the case with both reports', q);
  ck((await a.enter(R, true)).ok, 'open races are on without anybody having touched anything'); await A.post('set', { open: false }); const shut = await a.enter(R, true); ck(shut.ok === false && shut.why === 'off', 'switched off: the very next one is turned away', shut); await A.post('set', { open: true }); ck((await a.enter(R, true)).ok, 'and on again');
} catch (e) { bad++; console.log('FAIL', e); if (S) console.log(S.log().slice(-2000)); }
if (S) await S.stop(); team.close(); await tidy(); console.log(`${n} checks, ${bad} wrong`); process.exit(bad ? 1 : 0);
