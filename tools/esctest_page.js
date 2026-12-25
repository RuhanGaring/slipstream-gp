// The page side of tools/esctest.py: every name that can come from outside is replaced by one that would be markup, then
// each screen is opened. Every writer of markup is watched: what it is handed must hold the name escaped.
// It stands on tools/skinshot_page.js and tools/netshot_page.js. Never part of the game's download.
(function (G) {
  'use strict';
  const F1 = G.F1, T = G.__T, TK = F1.Tracks, D = F1.Data, BAD = G.__BAD, wait = ms => new Promise(r => setTimeout(r, ms)), found = new Map(); let at = '';
  const RAW = /<img src=x|&<b>/i, note = (kind, more) => { const k = kind + ' ' + more; if (!found.has(k)) found.set(k, at); };
  const who = () => { const L = (new Error().stack || '').split('\n').slice(3).map(l => (/\/(js\/[^?:]+)[^:]*:(\d+)/.exec(l) || []).slice(1).join(':')).filter(l => l && !/skinshot_page|esctest/.test(l)); return L.filter((l, k) => L[k - 1] !== l).slice(0, 3).join(' < '); };
  const see = s => { if (RAW.test(String(s))) { const t = String(s), k = t.search(RAW); note('MARKUP', `${who()}   ...${t.slice(Math.max(0, k - 50), k + 14).replace(/\s+/g, ' ')}`); } };
  for (const p of ['innerHTML', 'outerHTML']) { const d = Object.getOwnPropertyDescriptor(Element.prototype, p); Object.defineProperty(Element.prototype, p, Object.assign({}, d, { set(v) { see(v); d.set.call(this, v); } })); }
  { const f = Element.prototype.insertAdjacentHTML; Element.prototype.insertAdjacentHTML = function (w, s) { see(s); return f.call(this, w, s); }; }
  G.__hit = () => note('RAN', at);

  // ---------- the names ----------
  const put = (o, k, v) => { try { o[k] = v; } catch (e) { /* fixed */ } }, name = w => w + ' ' + BAD, person = c => { c.driver = Object.assign(Array.isArray(c.driver) ? [] : {}, c.driver, { first: name('Ann'), last: name('Lee') }); };
  const create = F1.Race.create; F1.Race.create = function (...a) { const r = create.apply(this, a); r.cars.forEach(person); put(r.track, 'name', name('Ring')); return r; };
  const own = key => { try { const L = JSON.parse(localStorage.getItem(key)); if (Array.isArray(L)) L.forEach(m => { m.name = name('Saved'); }); else if (L && L.table) Object.values(L.table).forEach(r => { r.name = name('Ann'); r.team = name('Team'); }); else return; localStorage.setItem(key, JSON.stringify(L)); } catch (e) { /* none */ } };
  const go = F1.UI.go; F1.UI.go = function (id, o) {
    for (const k of ['slip_maps', 'slip_gen_recent', 'slip_career', 'slip_champ']) own(k);
    for (const k in F1.MapNames) F1.MapNames[k] = name('Saved'); if (/^(setup|carsetup)$/.test(id)) F1.Game.flow.track = TK.list()[3].id; // (the names of saved circuits as the menus keep them; a circuit chosen)
    const C = F1.Game.champ; if (C && C.table) Object.values(C.table).forEach(r => { r.name = name('Ann'); r.team = name('Team'); });
    if (o && o.rows) o.rows.forEach(r => { r.name = name('Ann'); }); if (o && typeof o.track === 'string') o.track = name('Ring');
    if (o && Array.isArray(o.driver)) o.driver = Object.assign([], o.driver, { 0: name('Ann'), 1: name('Lee') });
    return go.call(this, id, o);
  };
  T.poison = () => {
    const defs = new Set([...TK.list(), ...TK.DEFS, ...TK.REAL]); let k = 0;
    for (const d of defs) { put(d, 'name', name('Ring ' + ++k)); put(d, 'country', name('Land')); put(d, 'blurb', name('About')); if (k % 3 === 0) put(d, 'flag', BAD); }
    for (const id of ['gen-3', 'gen-4', 'gen-5']) (F1.MapNames = F1.MapNames || {})[id] = name('Saved');
    return [...defs].filter(d => d.name.includes(BAD)).length;
  };

  // ---------- screens beside those of the other two files ----------
  const drop = f => { const e = new Event('drop', { bubbles: true, cancelable: true }); Object.defineProperty(e, 'dataTransfer', { value: { items: [], files: [f] } }); F1.UI.UI.cur.el.dispatchEvent(e); };
  const ac = open => { const A = F1.ACImport; A.blocked = () => null; A.open = open; F1.UI.go('acImport'); drop({ name: 'x.zip' }); };
  const layouts = { tracks: [{ layouts: [{ name: name('Track'), ui: { name: name('Track'), country: name('Land'), city: BAD }, size: 1e8 }, { name: name('Layout'), ui: {}, size: 1e8 }] }], stop() {}, take: (t, l, o, on) => { on(0.4, name('Reading')); return new Promise((r, no) => { T.fail = () => no(new Error('damaged: ' + BAD)); }); } };
  Object.assign(T.screens, {
    'ac-layout': () => ac(() => Promise.resolve(layouts)),
    'ac-working': async () => { ac(() => Promise.resolve(layouts)); await wait(200); F1.UI.UI.items.find(i => /^Import /.test(i.el.textContent)).activate(); },
    'ac-error': () => ac(() => Promise.reject(new Error('This ZIP is damaged: ' + BAD + ' cannot be read.'))),
    'ac-gone': () => F1.UI.go('acImport', { gone: BAD }),
  });
  T.huds.names = r => { F1.HUD.message(BAD.toUpperCase(), 'blue', BAD.toUpperCase(), 9, BAD); F1.HUD.message('LEE ' + BAD, 'red', 'CONTACT WITH ' + BAD, 9, [BAD, BAD]); F1.HUD.message('FINISHED P2', 'green', r.track.name.toUpperCase(), 9); F1.HUD.big(BAD, '#fff'); for (let k = 0; k < 40; k++) F1.HUD.update(r, r.player, 1 / 30, F1.Game.settings, { delta: 0.1 }); };
  const seen = () => { let n = 0; const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT); while (w.nextNode()) { const t = w.currentNode.data, p = w.currentNode.parentElement; if (/^(SCRIPT|STYLE)$/.test(p.tagName)) continue; if (/<img src=x/i.test(t)) n++; if (/<\/?(small|span|em|strong|i|br|div|p|svg|canvas)\b|<\/b>/i.test(t)) note('TAGS', `${p.className || p.tagName}   ${t.trim().slice(0, 90)}`); if (/&(amp|lt|gt|quot);/i.test(t)) note('TWICE', `${p.className || p.tagName}   ${t.trim().slice(0, 90)}`); } if (document.querySelector('img[src="x" i]')) note('ELEMENT', at); return n; };
  T.viewer = async () => { const r = F1.Game.race, V = F1.Viewer; V.start('replay', r, { player: { playing: false, rate: 1, pos: () => 3, length: () => 60, events: [{ type: 'pass', at: 4, label: name('Lee') }], lapMarks: [], seek() {}, step() {} } }); for (let k = 0; k < 4; k++) { V.update(r, 0.3); await wait(40); } };
  // what: a screen, 'hud:' and a state of the display, 'net:' and a page of the multiplayer. Gives how often a name is on show
  T.names = async what => {
    at = what; const [k, n] = what.includes(':') ? what.split(':') : ['', what];
    if (k === 'hud') await T.hud(n); else if (k === 'net') await T.net(n); else if (k === 'viewer') { await T.viewer(); } else { await T.open(n); const U = F1.UI.UI; for (let i = 0; i < Math.min(U.items.length, 14); i++) { F1.UI.setFocus(i); await wait(30); } await wait(150); }
    return seen();
  };
  T.found = () => [...found].map(([k, v]) => `${k}   [first on ${v}]`);
  void D;
})(window);
