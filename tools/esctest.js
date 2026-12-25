// Texts that come from outside (the names in an imported track's own files, the names of circuits) go into the page as
// texts, never as markup: a name shown as markup could run foreign code in a player's browser. No browser needed.
//   node tools/esctest.js
const fs = require('fs'), path = require('path'), vm = require('vm'), J = path.join(__dirname, '../js');
const any = () => new Proxy(function () {}, { get: (t, k) => (k === Symbol.toPrimitive ? () => 0 : k === Symbol.iterator ? function* () {} : k === 'length' ? 0 : any()), apply: () => any(), construct: () => any(), set: () => true });
let bad = 0; const read = f => fs.readFileSync(path.join(J, f), 'utf8').replace(/\r\n/g, '\n');
const NAMES = ['<img src=x onerror=alert(1)>', '<b>x</b>', '&<b>', '"><svg onload=a()>'], flat = s => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const ok = (what, good, more) => { if (!good) { bad++; console.log(`FAIL ${what}${more ? ': ' + more : ''}`); } else console.log('ok   ' + what); };

// F8, the performance overlay: the meshes and materials it lists, and the scripts of slow frames, are named by files
{
  let t = 0; const el = () => ({ style: {}, dataset: {}, append() {}, appendChild() {}, getContext: () => any() }), doc = { createElement: el, body: el(), querySelector: () => null, addEventListener() {} };
  const r = { info: { render: { calls: 1, triangles: 1 }, memory: {}, programs: [] }, shadowMap: { render() {} }, render() {}, renderBufferDirect() { t += 3; }, getContext: () => ({ getExtension: () => null, getParameter: () => '' }), getDrawingBufferSize: v => v }, F1 = { R3: { renderer: r, scene: {} } };
  const win = { F1, THREE: { Vector2: function () { this.x = this.y = 1; } }, addEventListener() {}, document: doc, navigator: {}, location: { search: '', protocol: 'https:' } };
  vm.runInNewContext(read('perf.js'), { window: win, document: doc, performance: { now: () => (t += 0.1) }, localStorage: { getItem: () => null, setItem() {} }, location: win.location, navigator: win.navigator, console, setTimeout: () => 0, setInterval: () => 0, PerformanceObserver: undefined });
  const P = F1.Perf; P.set(true);
  for (let k = 0; k < 3; k++) { P.frameBegin(); for (const n of NAMES) { r.renderBufferDirect(null, null, null, { name: 'ac:' + n }, { name: 'plain' }, null); r.renderBufferDirect(null, null, null, { name: 'm' }, { name: n }, null); } t += 300; P.frameEnd(); }
  P.hitchLog.push({ t, d: 99, why: NAMES[0] }); t += 300; P.frameBegin(); P.frameEnd();
  const s = P.txt ? P.txt.innerHTML : '', tags = (s.match(/<[^>]*>?/g) || []).filter(x => !/^<(b|span) style="color:#[0-9a-f]+">$|^<\/(b|span)>$/.test(x));
  ok('the performance overlay (F8) shows the names of an imported track as texts', !tags.length && s.includes('ac:&lt;img src=x') && s.includes(flat(NAMES[1])) && s.includes('99 ms: ' + flat(NAMES[0])), tags.join(' ') || s.slice(0, 300));
}
// Neon: a circuit's name as the title, on a tile, under the picture of the town
{
  const src = read('skins/neon.js'), line = a => { const i = src.indexOf(a); if (i < 0) throw new Error('js/skins/neon.js has no "' + a.trim() + '" any more'); return src.slice(i, src.indexOf('\n', i)); }, k = src.indexOf('  function cap(host'), cap = src.slice(k, src.indexOf('\n  }', k) + 4);
  const T = {}, make = new Function('F1', 'h', 'q', 'esc', 'facts', [line('  const nice ='), line('  const sayHTML ='), line('  const face ='), cap].join('\n') + '; return { nice, sayHTML, face, cap };');
  for (const n of NAMES) {
    const box = {}, W = make({ Tracks: { byId: () => ({ name: n, country: n }) } }, () => box, () => null, s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]), () => ''), e = {};
    W.cap({ appendChild() {} }, 'x'); W.face(e, '', n, '');
    for (const [k, s] of [['title', W.sayHTML({ title: n })], ['tile', e.innerHTML], ['caption', box.innerHTML]]) { const left = s.split(flat(n)); if (left.length < 2 || left.join('').includes(n)) T[k] = s; }
    try { if (W.nice(n) !== n) T.nice = W.nice(n); } catch (e) { T.nice = e.message; }
  }
  ok('Neon shows a circuit\u2019s name as text: title, tile, caption', !Object.keys(T).length, JSON.stringify(T));
}
console.log(bad ? bad + ' FAILED' : 'ok   all'); process.exitCode = bad ? 1 : 0;
