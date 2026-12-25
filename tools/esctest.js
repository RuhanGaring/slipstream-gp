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
// The admin site lists what strangers have written: all of it goes through h(), which makes text of it, and nothing on the
// page can write markup (its server forbids foreign scripts besides, tools/mp-server/src/mod.js)
{
  const src = fs.readFileSync(path.join(__dirname, 'mp-server/admin/app.client.js'), 'utf8').replace(/\r\n/g, '\n'), w = src.replace(/^\s*\/\/.*$/gm, '').match(/innerHTML|outerHTML|insertAdjacentHTML|document\.write|srcdoc|createContextualFragment|DOMParser|\beval\(|new Function|javascript:/g);
  ok('the admin site has no writer of markup', !w, w && w.join(', '));
  const a = src.indexOf('  const put = '), b = src.indexOf('\n  }', src.indexOf('  function h(')) + 4; class Node { constructor() { this.kids = []; this.at = {}; } append(...k) { this.kids.push(...k); } setAttribute(k, v) { this.at[k] = v; } addEventListener() {} }
  const h = new Function('Node', 'document', src.slice(a, b) + '; return h;')(Node, { createElement: () => new Node() }), e = h('div.s', { title: NAMES[0] }, NAMES[0], [NAMES[2], h('b', NAMES[1])]);
  ok('the admin site shows a report\u2019s texts as texts', e.kids[0] === NAMES[0] && e.kids[1] === NAMES[2] && e.kids[2].kids[0] === NAMES[1] && [e.at.title, e.title].includes(NAMES[0]));
  ok('the admin site may run no foreign script', /script-src 'self'/.test(fs.readFileSync(path.join(__dirname, 'mp-server/src/mod.js'), 'utf8')));
}
// the names of players, rooms and circuits are cleaned where they are received as well: letters, digits, space and . _ - and the apostrophe
{
  const src = read('netsim.js'), i = src.indexOf('  function cleanName('), clean = new Function(src.slice(i, src.indexOf('\n', i)) + '; return cleanName;')(), all = [...Array(0x3000).keys()].map(c => String.fromCharCode(c)), left = all.filter(c => clean('a' + c + 'a', 40).length > 2 && !/[\p{L}\p{N} ._\u2019-]/u.test(clean('a' + c + 'a', 40)[1]));
  ok('a received name keeps no sign of markup', !left.length && NAMES.every(n => !/[<>&"'=()]/.test(clean(n, 40))), left.join(' '));
}
// An imported track (js/accore.js, js/acimport.js): the texts of its card, the names of its folders and of the files in its archive.
// They reach the menus as they are (the page of its layouts and the error page write them as texts, tools/esctest.py), the circuit's own entry is cleaned
async function mods() {
  globalThis.self = globalThis; vm.runInThisContext(read('accore.js')); const AC = globalThis.F1AC, E = new TextEncoder(), B = NAMES[0], card = JSON.stringify({ name: 'Track ' + B, country: 'Land ' + B, city: B, author: B, tags: [B] });
  const file = (path, t) => { const f = new Blob([E.encode(t || 'x')]); return { path, file: f }; }, dir = 'content/tracks/' + B, L = await AC.findTracks(AC.folderFiles([file(dir + '/a.kn5'), file(dir + '/' + B + '/ai/fast_lane.ai'), file(dir + '/ai/fast_lane.ai'), file(dir + '/ui/ui_track.json', card)]));
  const lays = L[0].layouts, src = read('acimport.js'), i = src.indexOf('  const FLAG = {'), defOf = new Function(src.slice(i, src.indexOf('\n  }', src.indexOf('  function defOf(')) + 4) + '; return defOf;')();
  const D = lays.map(l => defOf('ac-x', l, { info: { walls: 0, width: [0, 12, 0] } })), dirty = D.flatMap(d => Object.values(d)).filter(v => typeof v === 'string' && /[<>&"]/.test(v));
  ok('a track\u2019s card and folders are read with their signs, and its entry in the list has none', lays.length === 2 && lays.some(l => l.name === 'Track ' + B) && lays.some(l => l.name.includes(B)) && !dirty.length, JSON.stringify([lays.map(l => l.name), dirty]));
  // (an archive whose list names a file that is not where it says)
  const n = E.encode(B), z = new Uint8Array(100 + 46 + n.length + 22), v = new DataView(z.buffer), c = 100; v.setUint32(c, 0x02014b50, true); v.setUint32(c + 20, 4, true); v.setUint32(c + 24, 4, true); v.setUint16(c + 28, n.length, true); z.set(n, c + 46);
  const e = c + 46 + n.length; v.setUint32(e, 0x06054b50, true); v.setUint16(e + 8, 1, true); v.setUint16(e + 10, 1, true); v.setUint32(e + 12, 46 + n.length, true); v.setUint32(e + 16, c, true);
  let said = ''; try { await (await AC.zipFiles(new Blob([z])))[0].open(); } catch (x) { said = x.message; } ok('a damaged archive names its file in the error', said.includes(B), said);
  const ui = read('ui.js'), k = ui.indexOf('acImport'), err = [...ui.matchAll(/^.*(?:\.message|gone).*$/gm)].map(m => m[0]).filter(l => /innerHTML[^;]*(?:\.message|\bgone\b)/.test(l)); ok('no error of the importer is written as markup', k > 0 && !err.length, err.join('\n'));
}
mods().catch(e => ok('the importer reads the test track', false, e.stack)).then(() => { console.log(bad ? bad + ' FAILED' : 'ok   all'); process.exitCode = bad ? 1 : 0; });
