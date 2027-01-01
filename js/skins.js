// The look of the interface, in two halves the player chooses apart (Settings, Display, Themes): the menus' theme and
// the race HUD. SKINS.md is the guide to writing either.
//
// The menus: css/skins/core.css gives the structure, the theme's own css/skins/<id>.css and js/skins/<id>.js the look,
// the screens' layout and the background. Only the default one comes with the game; the others are downloaded when
// they are picked (js/offline.js) and kept from then on.
// The HUD: css/huds/<id>.css and js/huds/<id>.js, complete by itself, so any of them goes with any theme. All of them
// come with the game. With none picked the HUD is the theme's own partner: the one of its name, or the one PARTNER gives.
//
// Which: the ones last chosen (localStorage slip_ui, slip_hud), else DEFAULT below. A theme whose files do not arrive
// gives way to the default one, and that to the look the game had before (css/style.css and the plain markup js/ui.js
// and js/hud.js build), which needs nothing from here. ?ui=<id>&hud=<id> in the address, for tests, stands over the
// choice and leaves it as it is (?ui=none: the look before).
//
// This runs in the page's head, before the first paint, so a theme's first picture is its own.
(function (G) {
  'use strict';
  const F1 = G.F1 = G.F1 || {};
  const doc = document, root = doc.documentElement;
  const ver = (() => { const s = doc.currentScript, m = s && /[?&]v=(\w+)/.exec(s.src); return m ? '?v=' + m[1] : ''; })();
  // the themes there are, in the order they are offered: what the menus look like, and what the HUD does
  const LIST = [
    { id: 'streak', name: 'Streak', say: 'A dark room with red light trails, and the car in it', hud: 'Round battery and speed dials in the middle' },
    { id: 'neon', name: 'Neon', say: 'A city at night from above, the circuit lit in pink and lime', hud: 'One wide panel in the middle, large gear' },
    { id: 'tag', name: 'Tag', say: 'Black paper, contour lines and the circuit as a red ribbon', hud: 'Everything in one strip at the lower right' },
    { id: 'silver', name: 'Silver', say: 'A white studio in daylight with a red panel', hud: 'Rev counter and speed at the lower right' },
    { id: 'studio', name: 'Studio', say: 'A blue hall, its floor painted in your team\u2019s colours', hud: 'Wide panel at the lower right, short timing list' },
  ];
  // HUDs without a theme of their own. over: the HUD whose board it shares, and whose files stand under its own
  const HUDS = [{ id: 'orbit', name: 'Orbit', hud: 'Dark glass and lit rings: battery, gear and speed in one instrument', over: 'streak' }];
  // the HUD that goes with a theme while the player has picked none, where it is not the one of the same name
  const PARTNER = { streak: 'orbit' };
  // the theme of someone who has never chosen; also the one that stands in when another's files are missing
  const DEFAULT = 'streak';
  // (bare: core.css with a plain example of each hook, for whoever writes a theme; not offered, and not on players' disks)
  const known = id => id === 'bare' || LIST.some(s => s.id === id);
  const knownHud = id => known(id) || HUDS.some(s => s.id === id);
  const read = k => { try { return localStorage.getItem(k); } catch (e) { return null; } }, write = (k, v) => { try { if (v) localStorage.setItem(k, v); else localStorage.removeItem(k); } catch (e) { /* storage unavailable */ } };
  const Q = new URLSearchParams(location.search), asked = Q.get('ui'), askedHud = Q.get('hud'), TEST = asked != null || askedHud != null;
  const defs = {}, hdefs = {};
  let id = null, def = null, hid = null, hdef = null, busy = null;
  // the HUD picked, null for the theme's own
  let pick = TEST ? (knownHud(askedHud) ? askedHud : null) : knownHud(read('slip_hud')) ? read('slip_hud') : null;
  // the themes this browser has downloaded: the offline copy keeps them, and keeps them current
  const got = new Set((read('slip_themes') || '').split(' ').filter(known));

  // ---------- files ----------
  // the stylesheets of the look before (marked in index.html): off while a theme is on
  const own = () => doc.querySelectorAll('link[data-look="own"]');
  const sheets = kind => doc.querySelectorAll(`link[data-look="${kind}"]`);
  function sheet(href, kind, first) {
    return new Promise(res => {
      const l = doc.createElement('link');
      l.rel = 'stylesheet'; l.href = href + ver; l.dataset.look = kind;
      // (at the start of the page nothing is painted before the menus' are here; what comes later waits, unseen, for the change)
      if (first) l.setAttribute('blocking', 'render'); else l.media = 'not all';
      l.onload = () => res(l); l.onerror = () => { console.warn('theme: no ' + href); l.remove(); res(null); };
      doc.head.appendChild(l);
    });
  }
  function script(src, there) {
    if (there()) return Promise.resolve();
    return new Promise(res => {
      const s = doc.createElement('script'); s.src = src + ver;
      s.onload = res; s.onerror = () => { console.warn('theme: no ' + src); s.remove(); res(); };
      doc.head.appendChild(s);
    });
  }
  // the stylesheets, or null when it is not all here (a file missing, or its script failed before it registered)
  function load(what, links, src, there) {
    return Promise.all([Promise.all(links), script(src, there)]).then(([L]) => {
      if (L.every(Boolean) && there()) return L;
      console.error(`${what}: not complete`);
      L.forEach(l => l && l.remove());
      return null;
    });
  }
  const loadMenus = (k, first) => load('theme ' + k, [sheet('css/skins/core.css', 'skin', first), sheet('css/skins/' + k + '.css', 'skin', first)], 'js/skins/' + k + '.js', () => defs[k]);
  async function loadHud(k) {
    const under = (HUDS.find(s => s.id === k) || {}).over, files = under ? [under, k] : [k];
    const links = files.map(f => sheet(`css/huds/${f}.css`, 'hud', false)); // (asked for in their order, which is the order they apply in)
    if (under) await script(`js/huds/${under}.js`, () => hdefs[under]);
    return load('HUD ' + k, links, `js/huds/${k}.js`, () => hdefs[k]);
  }

  // ---------- on and off ----------
  function mark(k) { if (k) root.dataset.ui = k; else delete root.dataset.ui; }
  // a theme's own code must not take the game down with it
  const guard = (what, f) => { try { return f(); } catch (e) { console.error(`theme ${id}, ${what}:`, e); } };
  function mount() {
    def = id ? defs[id] || { id } : null;
    if (!def) return;
    let b = doc.getElementById('skinbg');
    if (!b) { b = doc.createElement('div'); b.id = 'skinbg'; const m = doc.getElementById('menubg'); m.parentNode.insertBefore(b, m.nextSibling); }
    b.textContent = ''; b.className = ''; b.removeAttribute('data-kind'); b.removeAttribute('data-screen');
    BG.host = b; BG.kind = null; BG.p = 0;
    watch(true);
    guard('mount', () => def.mount && def.mount(ctx(null)));
    guard('background', () => def.bg && def.bg.mount && def.bg.mount(b));
  }
  function unmount() {
    if (!def) return;
    watch(false);
    loops.clear();
    guard('background', () => def.bg && def.bg.unmount && def.bg.unmount(BG.host));
    guard('unmount', () => def.unmount && def.unmount());
    if (BG.host) BG.host.remove(); BG.host = null; BG.kind = null;
    def = null;
  }
  // the links of one half become the ones that apply, and those before them go
  function swap(kind, links) { const old = [...sheets(kind)].filter(l => !links.includes(l)); links.forEach(l => { l.media = 'all'; }); old.forEach(l => l.remove()); }
  // the HUD k, its stylesheet here already: false when it could not be built
  function hudOn(k, links) {
    if (F1.HUD) F1.HUD.use(null); // (its remove(), while its stylesheet still stands)
    hloops.clear(); hid = S.hud = k; hdef = k ? hdefs[k] : null;
    swap('hud', links);
    if (k) root.dataset.hud = k; else delete root.dataset.hud;
    const good = !(F1.HUD && hdef) || guard('HUD ' + k, () => F1.HUD.use(hdef.hud));
    keysOf();
    return good;
  }
  const partner = k => PARTNER[k] || k, hudFor = k => (k ? pick || partner(k) : null);
  // One change at a time. The files first, then everything at once, and the screen built again. true when it stands,
  // false when a file did not come (what is on the screen stays).
  function change(k, h) {
    if (busy) return busy.then(() => change(k, h));
    const menus = k !== id, hud = h !== hid;
    if (!menus && !hud) return Promise.resolve(true);
    return busy = Promise.all([menus && k ? loadMenus(k, false) : [], hud && h ? loadHud(h) : []]).then(([A, B]) => {
      busy = null;
      if (!A || !B) { for (const L of [A, B]) if (L) L.forEach(l => l.remove()); return false; }
      if (menus) {
        unmount();
        id = S.id = k; mark(k);
        own().forEach(l => { l.disabled = !!k; });
        swap('skin', A);
        mount();
      }
      if (hud) hudOn(h, B);
      if (menus && F1.UI && F1.UI.rebuild) F1.UI.rebuild();
      if (menus && F1.MenuBg) F1.MenuBg.again();
      return true;
    }, e => { busy = null; console.error(e); return false; });
  }
  // The player's two choices, kept for the next start. use: a theme already on this device; hudUse: a HUD, null for the
  // theme's own.
  const use = k => change(k = known(k) ? k : null, hudFor(k)).then(ok => { if (ok && !TEST) { write('slip_ui', k === DEFAULT ? null : k || 'none'); S.wanted = k; } return ok; });
  function hudUse(k) {
    // (only when a change under way is through: it goes with the theme that is on then, not with the one before)
    if (busy) return busy.then(() => hudUse(k));
    const was = pick; pick = knownHud(k) ? k : null;
    return change(id, hudFor(id)).then(ok => { if (!ok) pick = was; else if (!TEST) write('slip_hud', pick); return ok; });
  }

  // ---------- downloading a theme ----------
  // How a theme stands on this device: { here, bytes still to come }
  const about = k => (k === DEFAULT || !F1.Offline ? Promise.resolve({ here: true, bytes: 0 }) : F1.Offline.theme(k).then(t => ({ here: !t.left, bytes: t.left || 0 })));
  // Download a theme and put it on: onP(0 to 1) meanwhile. 'on', or why not: 'net' (no connection), 'old' (the game has
  // been updated since this page was opened), 'late' (another was picked meanwhile)
  let turn = 0;
  async function fetchAnd(k, onP, when) {
    const me = ++turn;
    if (k !== DEFAULT && F1.Offline) {
      // (named first: the offline copy's own tidying up must not take away what is just arriving)
      const had = got.has(k); got.add(k);
      const r = await F1.Offline.theme(k, onP);
      if (r.failed) { if (!had) got.delete(k); return me === turn ? r.failed : 'late'; }
      write('slip_themes', [...got].join(' '));
    }
    // (never in the middle of a load: js/ui.js says when)
    while (me === turn && when && !when()) await new Promise(r => setTimeout(r, 300));
    if (me !== turn) return 'late';
    return (await use(k)) ? 'on' : 'net';
  }

  // ---------- screens ----------
  const compact = () => doc.body.classList.contains('compact');
  function ctx(screen, opts) {
    return { id: screen, opts: opts || {}, game: F1.Game, data: F1.Data, tracks: F1.Tracks, compact: compact(), touch: doc.body.classList.contains('mobile'),
      reduced: still(), live3d: !!(F1.R3Show && doc.body.classList.contains('three')), pad: !!(F1.Game && F1.Game.usingPad), go: F1.UI && F1.UI.go, h, icon, car, esc };
  }
  const h = (tag, cls, html) => { const e = doc.createElement(tag); if (cls) e.className = cls; if (html != null) e.innerHTML = html; return e; };
  const esc = s => F1.U.esc(s); // (js/util.js is loaded after this file)
  const mq = G.matchMedia ? G.matchMedia('(prefers-reduced-motion: reduce)') : null;
  const still = () => !!(mq && mq.matches);
  // a screen js/ui.js has just built, before it is shown and before its items get their handlers
  function screen(name, scr, opts) {
    if (!def) return;
    const c = ctx(name, opts), D = def.screens || {};
    if (D['*']) guard('every screen', () => D['*'](scr, c));
    if (D[name]) guard('screen ' + name, () => D[name](scr, c));
    glyphs(scr.el);
    if (BG.host) { BG.host.dataset.screen = name; if (def.bg && def.bg.screen) guard('background', () => def.bg.screen(name)); }
  }
  // a piece of a screen the game makes more than once (the team card, the prompts, an option row): see SKINS.md
  function part(name, el, data) {
    if (def) { const f = def.parts && def.parts[name]; if (f) guard('part ' + name, () => f(el, data, ctx(null))); glyphs(el); }
    return el;
  }

  // ---------- icons ----------
  // One set, drawn on a 24 square with a line of `stroke-width` (css, .ic): a skin restyles them there, or brings
  // its own drawing of any of them in `icons`.
  const IC = {
    left: '<path d="M15 5l-7 7 7 7"/>', right: '<path d="M9 5l7 7-7 7"/>', up: '<path d="M5 15l7-7 7 7"/>', down: '<path d="M5 9l7 7 7-7"/>',
    go: '<path d="M4 12h15M13 6l6 6-6 6"/>', back: '<path d="M20 12H5M11 6l-6 6 6 6"/>',
    aup: '<path d="M12 20V5M6 11l6-6 6 6"/>', adown: '<path d="M12 4v15M6 13l6 6 6-6"/>', redo: '<path d="M16 4l4 4-4 4"/><path d="M20 8h-9.5a6 6 0 0 0 0 12H16"/>',
    check: '<path d="M4 12.5l5.5 5.5L20 7"/>', close: '<path d="M5 5l14 14M19 5L5 19"/>', plus: '<path d="M12 4v16M4 12h16"/>', minus: '<path d="M4 12h16"/>',
    play: '<path class="fl" d="M7 4.5v15l12-7.5z"/>', rewind: '<path class="fl" d="M12 5v14L3 12zM21 5v14l-9-7z"/>', forward: '<path class="fl" d="M12 5v14l9-7zM3 5v14l9-7z"/>', pause: '<path class="fl" d="M6 5h4v14H6zM14 5h4v14h-4z"/>',
    first: '<path class="fl" d="M20 5v14L9 12z"/><path d="M6 5v14"/>', last: '<path class="fl" d="M4 5v14l11-7z"/><path d="M18 5v14"/>',
    undo: '<path d="M8 4L4 8l4 4"/><path d="M4 8h9.5a6 6 0 0 1 0 12H8"/>', camera: '<path d="M3 7h12v10H3zM15 10.5l6-3v9l-6-3"/>',
    lock: '<path d="M5 11h14v9H5zM8 11V8a4 4 0 0 1 8 0v3"/>', unlock: '<path d="M5 11h14v9H5zM8 11V7.5a4 4 0 0 1 7.6-1.7"/>',
    dice: '<path d="M4 4h16v16H4z"/><g class="fl"><circle cx="8.6" cy="8.6" r="1.4"/><circle cx="15.4" cy="8.6" r="1.4"/><circle cx="12" cy="12" r="1.4"/><circle cx="8.6" cy="15.4" r="1.4"/><circle cx="15.4" cy="15.4" r="1.4"/></g>',
    save: '<path d="M6 3h12v18l-6-4.5L6 21z"/>', edit: '<path d="M4 20l1-4.5L16 4.5l3.5 3.5L8.5 19zM13.5 7l3.5 3.5"/>', trash: '<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v5M14 11v5"/>',
    flag: '<path d="M5 21V4h14l-3 5 3 5H5"/>', tyre: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="4"/>', battery: '<path d="M3 7h16v10H3zM21 10v4"/><path class="fl" d="M6 10h6v4H6z"/>',
    fuel: '<path d="M5 20V4h9v16M3 20h13M14 9h2.5a1.5 1.5 0 0 1 1.5 1.5V16a1.5 1.5 0 0 0 3 0V8l-3-3M7.5 7h4v4h-4z"/>', wrench: '<path d="M14.5 6.5a4.5 4.5 0 0 1 5.8-1.3l-3 3 .5 2 2 .5 3-3"/><path d="M15 9l-10.5 10.5"/>',
    warning: '<path d="M12 3.5L22 20.5H2zM12 10v5M12 17.5v.6"/>', sun: '<circle cx="12" cy="12" r="4.2"/><path d="M12 2.5v3M12 18.5v3M2.5 12h3M18.5 12h3M5.3 5.3l2.1 2.1M16.6 16.6l2.1 2.1M18.7 5.3l-2.1 2.1M7.4 16.6l-2.1 2.1"/>',
    cloud: '<path d="M7 18.5a4 4 0 0 1-.3-8A5.5 5.5 0 0 1 17.3 9.5a4.5 4.5 0 0 1-.3 9z"/>', rain: '<path d="M7 14.5a4 4 0 0 1-.3-8A5.5 5.5 0 0 1 17.3 5.5a4.5 4.5 0 0 1-.3 9zM8 17.5l-1 3.5M12.5 17.5l-1 3.5M17 17.5L16 21"/>',
    wheel: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="2.5"/><path d="M3.3 10.5l6.3.8M20.7 10.5l-6.3.8M12 14.5V21"/>', gamepad: '<path d="M7 7h10a5 5 0 0 1 4.8 6.5l-1 3.5a2.3 2.3 0 0 1-4 .8L15 16H9l-1.8 1.8a2.3 2.3 0 0 1-4-.8l-1-3.5A5 5 0 0 1 7 7zM8 9.5v4M6 11.5h4M15.5 11.5h.1M18 10h.1"/>',
    keyboard: '<path d="M2 6h20v12H2zM7 14.5h10M6 10h.1M9 10h.1M12 10h.1M15 10h.1M18 10h.1"/>', speaker: '<path d="M4 9.5h4L13 5v14l-5-4.5H4zM16.5 8.5a5 5 0 0 1 0 7M19 6a8.5 8.5 0 0 1 0 12"/>', screen: '<path d="M3 4h18v12H3zM9 20h6M12 16v4"/>',
    trophy: '<path d="M7 4h10v5a5 5 0 0 1-10 0zM7 5.5H3.5c0 3.5 1.5 5 4 5.2M17 5.5h3.5c0 3.5-1.5 5-4 5.2M12 14v4M8 20.5h8"/>', person: '<circle cx="12" cy="8" r="4"/><path d="M4 20.5a8 8 0 0 1 16 0"/>', clock: '<circle cx="12" cy="13" r="8"/><path d="M12 8.5V13l3 2M9.5 2.5h5"/>',
    calendar: '<path d="M4 5.5h16v15H4zM4 10h16M8.5 3v4M15.5 3v4"/>', track: '<path d="M6.5 19.5C2 17 3 9.5 7 6.5S16 3 18.5 6s-1 5 1 8-1 6-5 6-5.5 1.2-8-.5z"/>', settings: '<path d="M4 7h9M17 7h3M4 17h3M11 17h9"/><circle cx="15" cy="7" r="2"/><circle cx="9" cy="17" r="2"/>',
    eye: '<path d="M2 12s3.5-6.5 10-6.5S22 12 22 12s-3.5 6.5-10 6.5S2 12 2 12z"/><circle cx="12" cy="12" r="2.8"/>', search: '<circle cx="10.5" cy="10.5" r="6.5"/><path d="M15.5 15.5L21 21"/>',
  };
  const draw = (own, name, cls) => {
    const d = (own && own.icons && own.icons[name]) || IC[name] || IC.right;
    return `<svg class="ic ic-${name}${cls ? ' ' + cls : ''}" viewBox="0 0 24 24" aria-hidden="true">${d}</svg>`;
  };
  const icon = (name, cls) => draw(def, name, cls), hudIcon = (name, cls) => draw(hdef, name, cls);
  // The game's own markup has a few letters that stand for icons (arrows, ticks). With a skin on they are drawn:
  // wherever one shows up in a menu it is changed for the icon.
  const GLYPH = { '\u2190': 'back', '\u2192': 'go', '\u2191': 'aup', '\u2193': 'adown', '\u25c0': 'left', '\u25b6': 'right', '\u21ba': 'undo', '\u21bb': 'redo', '\u2713': 'check', '\u21e4': 'first', '\u21e5': 'last', '\u2759': 'pause' }, PAIR = { '\u25c0\u25c0': 'rewind', '\u25b6\u25b6': 'forward', '\u2759\u2759': 'pause' };
  const HAS = new RegExp('[' + Object.keys(GLYPH).join('') + ']'), ANY = new RegExp(Object.keys(PAIR).join('|') + '|[' + Object.keys(GLYPH).join('') + ']\ufe0e?', 'g');
  function glyphs(el, ic = icon) {
    if (!el || !HAS.test(el.textContent)) return;
    const w = doc.createTreeWalker(el, NodeFilter.SHOW_TEXT), L = [];
    while (w.nextNode()) if (HAS.test(w.currentNode.data) && !w.currentNode.parentElement.closest('option,textarea,title')) L.push(w.currentNode);
    for (const t of L) {
      const x = doc.createElement('span');
      x.className = 'gl'; x.dataset.gl = t.data;
      x.innerHTML = esc(t.data).replace(ANY, c => ic(PAIR[c] || GLYPH[c[0]]));
      t.replaceWith(x);
    }
  }
  // (what stays on the page after the skin goes gets its letters back)
  function letters(el) { if (el) for (const x of el.querySelectorAll('.gl')) x.replaceWith(doc.createTextNode(x.dataset.gl)); }
  const eye = ic => (typeof MutationObserver === 'undefined' ? null : new MutationObserver(M => { for (const m of M) { if (m.type === 'characterData') { if (m.target.isConnected && HAS.test(m.target.data)) glyphs(m.target.parentElement, ic); } else for (const n of m.addedNodes) { if (n.nodeType === 1) glyphs(n, ic); else if (n.nodeType === 3 && n.isConnected && HAS.test(n.data)) glyphs(n.parentElement, ic); } } }));
  const eyes = eye(icon), hudEyes = eye(hudIcon), ALL = { childList: true, subtree: true, characterData: true };
  function watch(on) {
    if (!eyes) return;
    eyes.disconnect();
    if (!on) { letters(doc.getElementById('viewer')); return; }
    glyphs(doc.getElementById('viewer'));
    const e = doc.getElementById('screens'); if (e) { glyphs(e); eyes.observe(e, ALL); }
  }
  // the same for what belongs to the HUD: the hint and the touch controls, in the HUD's own drawings
  function keysOf() {
    if (!hudEyes) return;
    hudEyes.disconnect();
    for (const k of ['touch', 'hint']) { const e = doc.getElementById(k); letters(e); if (e && hdef) { glyphs(e, hudIcon); if (k === 'hint') hudEyes.observe(e, ALL); } }
  }

  // ---------- the menus' background ----------
  // js/menubg.js asks here first: with a skin on, its own picture stays off and #skinbg stands in its place
  const BG = { host: null, kind: null, p: 0, at: 0 };
  // (kind show: the car's turntable is drawn behind, js/r3-showroom.js, so #skinbg must let it through)
  const cover = () => !!def && !!BG.kind && BG.kind !== 'show';
  function bgSet(kind) {
    if (!def) return false;
    if (BG.kind === kind) return true;
    BG.kind = kind; if (kind === 'load') BG.p = 0;
    if (BG.host) { BG.host.dataset.kind = kind || ''; BG.host.classList.toggle('on', !!kind); BG.at = performance.now(); BG.host.style.setProperty('--p', 0); }
    if (def.bg && def.bg.set) guard('background', () => def.bg.set(kind));
    return true;
  }
  function bgProgress(p) {
    if (!def || !BG.host) return;
    BG.p = Math.max(BG.p, Math.min(1, p)); BG.host.style.setProperty('--p', BG.p.toFixed(3));
    if (def.bg && def.bg.progress) guard('background', () => def.bg.progress(BG.p));
  }
  // The car on its turntable behind a menu (js/r3-showroom.js): null when this screen has none, else its view.
  // The game shows it on team and driver select; a skin names its own screens: showroom: { team: {...view}, main: {...} }
  function showroom(name) {
    if (!def || !def.showroom) return name === 'team' || name === 'driver' ? {} : null;
    const v = typeof def.showroom === 'function' ? guard('showroom', () => def.showroom(name, ctx(name))) : def.showroom[name];
    return v ? (v === true ? {} : v) : null;
  }
  // a picture of a team's car: angle side, front34, rear34 or front (assets/ui/cars, tools/skincars.py)
  const car = (team, angle) => `assets/ui/cars/${typeof team === 'number' ? F1.Data.TEAMS[team].id : team.id || team}_${angle || 'front34'}.webp`;

  // ---------- drawing in time ----------
  // f(dt, t) at most `hz` times a second for as long as the skin is on, the page is seen and on() says so;
  // with reduced motion it is called once. Returns the way to stop it.
  // (hudLoop: for as long as the HUD is on)
  const loops = new Set(), hloops = new Set();
  function run(set, f, hz, on) {
    const o = { f, gap: 1000 / hz - 2, last: 0, t: 0 }; set.add(o);
    let once = false;
    const tick = now => {
      if (!set.has(o)) return;
      requestAnimationFrame(tick);
      if (doc.hidden || (on && !on()) || now - o.last < o.gap || (once && still())) return;
      const dt = Math.min(0.1, (now - o.last) / 1000); o.last = now; o.t += dt; once = true;
      guard('loop', () => f(dt, o.t));
    };
    requestAnimationFrame(tick);
    return () => set.delete(o);
  }
  const loop = (f, hz = 30, on = null) => run(loops, f, hz, on), hudLoop = (f, hz = 30, on = null) => run(hloops, f, hz, on);

  const S = F1.Skin = {
    // id, hud: what is on. wanted: the theme chosen, also when its files did not come and another stands in for it
    id: null, hud: null, wanted: null, LIST, HUDLIST: HUDS.concat(LIST), DEFAULT, TEST, get def() { return def; }, get active() { return !!def; }, get hudPick() { return pick; },
    register(d) { defs[d.id] = d; }, registerHud(d) { hdefs[d.id] = d; },
    partner, use, hudUse, about, fetchAnd, screen, part, showroom, icon, hudIcon, glyphs, car, loop, hudLoop, esc, h, still,
    // the themes whose files belong in the offline copy
    keeps: k => k === DEFAULT || k === S.wanted || got.has(k),
    bgSet, bgProgress, bgCovers: () => cover() && performance.now() - BG.at > 700, get bgOn() { return !!def && cover(); }, get bg() { return BG.host; },
    // colours for the pictures the game draws itself (circuit maps): the theme's `draw`, over the game's own
    draw: (name, base) => (def && def.draw && def.draw[name] ? Object.assign({}, base, def.draw[name]) : base),
    // copies of a team's colours to read by: { base, accent, ink (reads on dark), onLight (reads on white) }
    team: k => { const t = typeof k === 'number' ? F1.Data.TEAMS[k] : k; return Object.assign({ base: t.base, accent: t.accent }, F1.UI && F1.UI.teamInks ? F1.UI.teamInks(t) : {}); },
    // before the first screen: the files are in, and the background and the HUD stand
    ready: null, start() {
      if (!id) return;
      mount();
      const k = hudFor(id);
      // (a HUD that is not here, or cannot be built, gives way to the default one, and that to the plain one)
      return HUD1.then(L => (L && hudOn(k, L)) || (k !== DEFAULT && loadHud(DEFAULT).then(M => M && hudOn(DEFAULT, M))) || hudOn(null, []));
    },
  };

  const kept = read('slip_ui'), first = asked != null ? (known(asked) ? asked : null) : kept === 'none' ? null : known(kept) ? kept : DEFAULT;
  const begin = k => { id = S.id = k; mark(k); own().forEach(l => { l.disabled = !!k; }); };
  S.wanted = first; if (first) begin(first);
  // (the HUD's files come beside the menus', and hold nothing up: it is needed when a race starts)
  let HUD1 = first ? loadHud(hudFor(first)) : Promise.resolve([]);
  S.ready = !first ? Promise.resolve() : loadMenus(first, true).then(L => {
    if (L || first === DEFAULT) return L;
    begin(DEFAULT);
    if (!pick) { const M1 = HUD1; HUD1 = M1.then(M => { if (M) M.forEach(l => l.remove()); return loadHud(hudFor(DEFAULT)); }); }
    return loadMenus(DEFAULT, true);
  }).then(L => L || new Promise(res => {
    // (not even that: back to the stylesheets the page itself names; the choice is kept for the next start)
    id = S.id = null; mark(null);
    let n = 0; const back = () => { if (!--n) res(); };
    own().forEach(l => { n++; l.onload = l.onerror = back; l.disabled = false; if (l.sheet) back(); });
    setTimeout(res, 3000);
  }));
})(typeof window !== 'undefined' ? window : globalThis);
