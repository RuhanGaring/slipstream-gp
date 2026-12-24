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
console.log(bad ? bad + ' FAILED' : `ok   ${n} HUD styles and menu themes start`);
process.exitCode = bad ? 1 : 0;
