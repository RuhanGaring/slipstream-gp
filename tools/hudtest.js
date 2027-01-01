// Every HUD style (js/huds/) and every menu theme (js/skins/) starts: the file runs to its end and hands itself in to
// js/skins.js. (One that stops halfway leaves the player with "not complete" and no HUD.) No browser: nothing is drawn.
//   node tools/hudtest.js
const fs = require('fs'), path = require('path'), vm = require('vm'), J = path.join(__dirname, '../js');
const any = () => new Proxy(function () {}, { get: (t, k) => (k === Symbol.toPrimitive ? () => 0 : k === Symbol.iterator ? function* () {} : k === 'length' ? 0 : any()), apply: () => any(), construct: () => any(), set: () => true });
let bad = 0, n = 0;
for (const dir of ['huds', 'skins']) for (const f of fs.readdirSync(path.join(J, dir)).filter(f => f.endsWith('.js'))) {
  const got = [], id = f.slice(0, -3), take = d => { if (d && d.id === id) got.push(d); }, Skin = new Proxy({ registerHud: take, register: take }, { get: (t, k) => t[k] || any() });
  const F1 = new Proxy({ Skin }, { get: (t, k) => t[k] || any() }), win = new Proxy({ F1 }, { get: (t, k) => (k in t ? t[k] : any()), set: (t, k, v) => { t[k] = v; return true; } });
  n++;
  try { vm.runInNewContext(fs.readFileSync(path.join(J, dir, f), 'utf8'), { window: win, globalThis: win, document: any(), localStorage: any(), location: { search: '' }, setTimeout: () => 0, clearTimeout() {}, console, Path2D: any(), matchMedia: any(), addEventListener() {}, removeEventListener() {}, MutationObserver: any(), ResizeObserver: any(), requestAnimationFrame: () => 0 }, { filename: dir + '/' + f }); if (!got.length) throw new Error('it does not hand itself in'); }
  catch (e) { bad++; console.log(`FAIL ${dir}/${f}: ${e.message}`); }
}
// a person's name tag steps out from under the panels, by the shortest way, and is left out where there is none (js/hud.js aside)
{
  const F1 = new Proxy({}, { get: (t, k) => t[k] || any(), set: (t, k, v) => { t[k] = v; return true; } }), win = { F1 }; vm.runInNewContext(fs.readFileSync(path.join(J, 'hud.js'), 'utf8'), { window: win, document: any(), performance, console });
  const B = [20, 20, 252, 324, 1049, 20, 1260, 117, 490, 93, 790, 144], over = (p, w, h) => { for (let i = 0; i < B.length; i += 4) if (p[0] < B[i + 2] && p[0] + w > B[i] && p[1] < B[i + 3] && p[1] + h > B[i + 1]) return true; return false; }, A = F1.HUD.aside, S = JSON.stringify; let out = 0, none = 0;
  const is = (what, a, b) => { if (S(a) !== S(b)) { bad++; console.log(`FAIL a tag ${what}: ${S(a)}, not ${S(b)}`); } }; is('in the open', A(600, 300, 40, 15, 120, B), [600, 300]); is('at the foot of the board', A(182, 306, 40, 15, 120, B), [182, 328]); is('at its side', A(235, 150, 40, 15, 120, B), [256, 150]); is('behind the middle of it', A(110, 150, 40, 15, 120, B), null);
  for (let x = -60; x < 1300; x += 7) for (let y = -20; y < 720; y += 7) { const p = A(x, y, 86, 22, 120, B); if (!p) none++; else if (over(p, 86, 22) || Math.hypot(p[0] - x, p[1] - y) > 120) out++; } if (out) { bad++; console.log(`FAIL ${out} tags lie under a panel or far from their car`); } else console.log(`ok   name tags clear of every panel, ${none} places without room`);
}
// a player's name in a message stays as it was written, whatever a style makes of the capitals around it
{
  const F1 = new Proxy({}, { get: (t, k) => t[k] || any(), set: (t, k, v) => { t[k] = v; return true; } }); let got = null; vm.runInNewContext(fs.readFileSync(path.join(J, 'hud.js'), 'utf8'), { window: { F1 }, document: any(), performance, console }); F1.HUD.use({ build() {}, setup() {}, message: o => { got = o; } });
  const is = (who, text, want) => { F1.HUD.message(text.toUpperCase(), 'blue', '', 3, who); const s = got && got.own(text.charAt(0).toUpperCase() + text.slice(1).toLowerCase()); if (s !== want) { bad++; console.log(`FAIL a name in a message: ${s}, not ${want}`); } };
  is('Player Two', 'Player Two', 'Player Two'); is('McLane', 'mclane has left', 'McLane has left'); is('BOB', 'BOB retired', 'BOB retired'); is('', 'Wait a moment', 'Wait a moment'); is('a.b(c', 'a.b(c has left', 'a.b(c has left');
  is('Ed', 'retired: ed', 'Retired: Ed'); is(['Maximilian Von D', 'Teo Marchetti'], 'maximilian von d and teo marchetti', 'Maximilian Von D and Teo Marchetti'); is(['', 'Teo Marchetti'], 'causing a collision with teo marchetti', 'Causing a collision with Teo Marchetti'); is(['', ''], 'racing incident', 'Racing incident');
  // (and every style puts them back in the second line as well)
  for (const f of ['hud.js', ...fs.readdirSync(path.join(J, 'huds')).map(f => 'huds/' + f)]) { const s = fs.readFileSync(path.join(J, f), 'utf8'), k = s.search(/^ {4}message\(o\) \{/m), m = k < 0 ? '' : s.slice(k, k + 900); if (k < 0 && s.includes('F1.boardWith(')) continue; /* (it has Streak's) */ if (!/o\.own\([^`]*\b(o\.)?sub\b/.test(m) && !/qa\(d, 'b,span'\)\) x\.textContent = o\.own\(/.test(m)) { bad++; console.log('FAIL ' + f + ': the second line of a message loses the capitals of a name'); } }
  if (!bad) console.log('ok   a name in a message stays as it was written');
}
// Streak turns the capitals of a message into a sentence: places, driver codes and circuit names keep theirs
{
  const src = fs.readFileSync(path.join(J, 'huds/streak.js'), 'utf8'), a = src.indexOf('  const upper ='), b = src.indexOf('\n', src.indexOf('  const told =')); if (a < 0 || b < a) throw new Error('js/huds/streak.js has no told() any more');
  const told = new Function('F1', src.slice(a, b) + '; return told;')({ MapNames: { x: 'My own Ring' }, Tracks: { list: () => [{ name: 'Vieux Mole' }], DEFS: [{ name: 'Tanjara Bay' }] }, Data: { TEAMS: [{ drivers: [['Lukas', 'Brandt', 'BRA']] }] } }); let wrong = 0;
  for (const [from, want] of [['YOUR LAP IS IN, P2', 'Your lap is in, P2'], ['FINISHED P11', 'Finished P11'], ['VIEUX MOLE', 'Vieux Mole'], ['TANJARA BAY', 'Tanjara Bay'], ['MY OWN RING', 'My own Ring'], ['BRA LEADS', 'BRA leads'], ['UP THE HILL', 'Up the hill'], ['', '']]) if (told(from) !== want) { wrong++; console.log(`FAIL Streak says: ${told(from)}, not ${want}`); }
  if (wrong) bad++; else console.log('ok   Streak keeps the capitals of places, drivers and circuits');
}
console.log(bad ? bad + ' FAILED' : `ok   ${n} HUD styles and menu themes start`);
process.exitCode = bad ? 1 : 0;
