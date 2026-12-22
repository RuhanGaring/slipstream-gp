// The look of the interface. The game has its own (css/style.css and the markup js/ui.js and js/hud.js build); a
// skin replaces all of it: with one active the game's own stylesheets do not apply at all, css/skins/core.css gives
// the structure, and the skin's own css/skins/<id>.css and js/skins/<id>.js give the look, the screens' layout, the
// menu background and the HUD. SKINS.md is the guide to writing one.
//
// Which skin: ?ui=<id> in the address, else the one last chosen (localStorage slip_ui), else DEFAULT below; with none,
// nothing here does anything. If a file of the skin does not arrive, the game's own look stands instead. With ?ui= in the address (?ui=none is the game's own look) a small chooser stands in the
// corner and the key left of 1 goes to the next skin, in the menus and in a race alike.
//
// This runs in the page's head, before the first paint, so a skin's first picture is its own.
(function (G) {
  'use strict';
  const F1 = G.F1 = G.F1 || {};
  const doc = document, root = doc.documentElement, KEY = 'slip_ui';
  const ver = (() => { const s = doc.currentScript, m = s && /[?&]v=(\w+)/.exec(s.src); return m ? '?v=' + m[1] : ''; })();
  // the skins there are, in the chooser's order. (bare: core.css with a plain example of each hook, js/skins/bare.js)
  const LIST = [
    { id: 'streak', name: 'Streak' }, { id: 'neon', name: 'Neon' }, { id: 'tag', name: 'Tag' },
    { id: 'silver', name: 'Silver' }, { id: 'studio', name: 'Studio' }, { id: 'bare', name: 'Bare' },
  ];
  // the look of someone who has never chosen: null is the game's own
  const DEFAULT = null;
  const known = id => LIST.some(s => s.id === id);
  const store = { get() { try { return localStorage.getItem(KEY); } catch (e) { return null; } }, set(v) { try { if (v || DEFAULT) localStorage.setItem(KEY, v || 'none'); else localStorage.removeItem(KEY); } catch (e) { /* storage unavailable */ } } };
  const asked = new URLSearchParams(location.search).get('ui'), TEST = asked != null;
  const defs = {};
  let id = null, def = null, busy = null;

  // ---------- files ----------
  // the game's own three stylesheets (marked in index.html): off while a skin is on
  const own = () => doc.querySelectorAll('link[data-look="own"]');
  const mine = () => doc.querySelectorAll('link[data-look="skin"]');
  function sheet(href, first) {
    return new Promise(res => {
      const l = doc.createElement('link');
      l.rel = 'stylesheet'; l.href = href + ver; l.dataset.look = 'skin';
      // (at the start of the page nothing is painted before it is here; later it waits, unseen, for the change)
      if (first) l.setAttribute('blocking', 'render'); else l.media = 'not all';
      l.onload = () => res(l); l.onerror = () => { console.warn('skin: no ' + href); l.remove(); res(null); };
      doc.head.appendChild(l);
    });
  }
  function script(k) {
    if (defs[k]) return Promise.resolve();
    return new Promise(res => {
      const s = doc.createElement('script'); s.src = 'js/skins/' + k + '.js' + ver;
      s.onload = res; s.onerror = () => { console.warn('skin: no js/skins/' + k + '.js'); s.remove(); res(); };
      doc.head.appendChild(s);
    });
  }
  function load(k, first) {
    const L = [sheet('css/skins/core.css', first), sheet('css/skins/' + k + '.css', first)];
    // the stylesheets, or null when the skin is not all here (a file missing, or its script failed before register)
    return Promise.all([Promise.all(L), script(k)]).then(([links]) => {
      if (links.every(Boolean) && defs[k]) return links;
      console.error(`skin ${k}: not complete, so the game keeps its own look`);
      links.forEach(l => l && l.remove());
      return null;
    });
  }

  // ---------- on and off ----------
  function mark(k) { if (k) root.dataset.ui = k; else delete root.dataset.ui; }
  // a skin's own code must not take the game down with it
  const guard = (what, f) => { try { return f(); } catch (e) { console.error(`skin ${id}, ${what}:`, e); } };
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
  // change the look while the game runs: the files first, then everything at once, the screen and the HUD built again
  // (keep: only for now, the choice stored stays as it is)
  function use(k, keep) {
    k = known(k) ? k : null;
    if (busy) return busy.then(() => use(k, keep));
    if (k === id) return Promise.resolve();
    return busy = (k ? load(k, false) : Promise.resolve([])).then(links => {
      if (!links) { busy = null; return; } // (the look on screen stays)
      unmount();
      const old = [...mine()].filter(l => !links.includes(l));
      id = S.id = k; if (!keep) S.wanted = k; mark(k);
      own().forEach(l => { l.disabled = !!k; });
      links.forEach(l => { l.media = 'all'; }); old.forEach(l => l.remove());
      if (!keep) store.set(k);
      if (TEST) { const u = new URL(location.href); u.searchParams.set('ui', k || 'none'); history.replaceState(null, '', u); }
      mount();
      if (F1.HUD && F1.HUD.use) guard('hud', () => F1.HUD.use(def && def.hud));
      if (F1.UI && F1.UI.rebuild) F1.UI.rebuild();
      if (F1.MenuBg) F1.MenuBg.again();
      chooser();
      busy = null;
      if (F1.Offline) F1.Offline.skin(); // (its files join the offline copy)
    }, e => { busy = null; console.error(e); });
  }
  const next = d => { const L = [null, ...LIST.map(s => s.id)]; return use(L[(L.indexOf(id) + d + L.length) % L.length]); };

  // ---------- screens ----------
  const compact = () => doc.body.classList.contains('compact');
  function ctx(screen, opts) {
    return { id: screen, opts: opts || {}, game: F1.Game, data: F1.Data, tracks: F1.Tracks, compact: compact(), touch: doc.body.classList.contains('mobile'),
      reduced: still(), live3d: !!(F1.R3Show && doc.body.classList.contains('three')), pad: !!(F1.Game && F1.Game.usingPad), go: F1.UI && F1.UI.go, h, icon, car, esc };
  }
  const h = (tag, cls, html) => { const e = doc.createElement(tag); if (cls) e.className = cls; if (html != null) e.innerHTML = html; return e; };
  const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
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
  function icon(name, cls) {
    const d = (def && def.icons && def.icons[name]) || IC[name] || IC.right;
    return `<svg class="ic ic-${name}${cls ? ' ' + cls : ''}" viewBox="0 0 24 24" aria-hidden="true">${d}</svg>`;
  }
  // The game's own markup has a few letters that stand for icons (arrows, ticks). With a skin on they are drawn:
  // wherever one shows up in a menu it is changed for the icon.
  const GLYPH = { '\u2190': 'back', '\u2192': 'go', '\u2191': 'aup', '\u2193': 'adown', '\u25c0': 'left', '\u25b6': 'right', '\u21ba': 'undo', '\u21bb': 'redo', '\u2713': 'check', '\u21e4': 'first', '\u21e5': 'last', '\u2759': 'pause' }, PAIR = { '\u25c0\u25c0': 'rewind', '\u25b6\u25b6': 'forward', '\u2759\u2759': 'pause' };
  const HAS = new RegExp('[' + Object.keys(GLYPH).join('') + ']'), ANY = new RegExp(Object.keys(PAIR).join('|') + '|[' + Object.keys(GLYPH).join('') + ']\ufe0e?', 'g');
  function glyphs(el) {
    if (!el || !HAS.test(el.textContent)) return;
    const w = doc.createTreeWalker(el, NodeFilter.SHOW_TEXT), L = [];
    while (w.nextNode()) if (HAS.test(w.currentNode.data) && !w.currentNode.parentElement.closest('option,textarea,title')) L.push(w.currentNode);
    for (const t of L) {
      const x = doc.createElement('span');
      x.className = 'gl'; x.dataset.gl = t.data;
      x.innerHTML = esc(t.data).replace(ANY, c => icon(PAIR[c] || GLYPH[c[0]]));
      t.replaceWith(x);
    }
  }
  // (what stays on the page after the skin goes gets its letters back)
  function letters(el) { if (el) for (const x of el.querySelectorAll('.gl')) x.replaceWith(doc.createTextNode(x.dataset.gl)); }
  const eyes = typeof MutationObserver !== 'undefined' ? new MutationObserver(M => { for (const m of M) { if (m.type === 'characterData') { if (m.target.isConnected && HAS.test(m.target.data)) glyphs(m.target.parentElement); } else for (const n of m.addedNodes) { if (n.nodeType === 1) glyphs(n); else if (n.nodeType === 3 && n.isConnected && HAS.test(n.data)) glyphs(n.parentElement); } } }) : null;
  function watch(on) {
    if (!eyes) return;
    eyes.disconnect();
    if (!on) { for (const k of ['touch', 'hint', 'viewer']) letters(doc.getElementById(k)); return; }
    glyphs(doc.getElementById('touch')); glyphs(doc.getElementById('viewer'));
    for (const k of ['screens', 'hint']) { const e = doc.getElementById(k); if (e) { glyphs(e); eyes.observe(e, { childList: true, subtree: true, characterData: true }); } }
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
  const loops = new Set();
  function loop(f, hz = 30, on = null) {
    const o = { f, gap: 1000 / hz - 2, last: 0, t: 0 }; loops.add(o);
    let once = false;
    const tick = now => {
      if (!loops.has(o)) return;
      requestAnimationFrame(tick);
      if (doc.hidden || (on && !on()) || now - o.last < o.gap || (once && still())) return;
      const dt = Math.min(0.1, (now - o.last) / 1000); o.last = now; o.t += dt; once = true;
      guard('loop', () => f(dt, o.t));
    };
    requestAnimationFrame(tick);
    return () => loops.delete(o);
  }

  // ---------- the chooser (test build) ----------
  let box = null;
  function chooser() {
    if (!TEST || !doc.body) return;
    if (!box) {
      // (its own look, in a shadow, so no skin styles it and it styles none)
      box = doc.createElement('div'); box.id = 'skin-pick'; doc.body.appendChild(box);
      const s = box.attachShadow({ mode: 'open' });
      s.innerHTML = `<style>:host{position:fixed;left:50%;bottom:6px;transform:translateX(-50%);z-index:9999;font:600 12px/1 system-ui,sans-serif;opacity:.35;transition:opacity .15s}:host(:hover),:host(:focus-within){opacity:1}
        div{display:flex;gap:2px;padding:3px;border-radius:6px;background:#111;box-shadow:0 0 0 1px #555}button{all:unset;cursor:pointer;padding:6px 9px;border-radius:4px;color:#ddd}button:hover{background:#333}button.on{background:#fff;color:#111}button:focus-visible{outline:2px solid #6af}</style><div role="group" aria-label="Interface look"></div>`;
      const g = s.querySelector('div');
      for (const x of [{ id: null, name: 'Current' }, ...LIST]) { const b = doc.createElement('button'); b.textContent = x.name; b.dataset.k = x.id || ''; b.onclick = e => { e.stopPropagation(); use(x.id); b.blur(); }; g.appendChild(b); }
    }
    box.shadowRoot.querySelectorAll('button').forEach(b => b.classList.toggle('on', b.dataset.k === (id || '')));
  }
  if (TEST) G.addEventListener('keydown', e => {
    if (e.code !== 'Backquote' || e.repeat || /^(INPUT|TEXTAREA)$/.test(e.target.tagName)) return;
    e.preventDefault(); e.stopImmediatePropagation();
    if (e.shiftKey && box) box.hidden = !box.hidden; else next(e.altKey ? -1 : 1);
  }, true);

  const S = F1.Skin = {
    // wanted: the skin chosen, also when its files did not come and the own look stands
    id: null, wanted: null, LIST, TEST, get def() { return def; }, get active() { return !!def; },
    register(d) { defs[d.id] = d; }, use, next, screen, part, showroom, icon, glyphs, car, loop, esc, h, still,
    bgSet, bgProgress, bgCovers: () => cover() && performance.now() - BG.at > 700, get bgOn() { return !!def && cover(); }, get bg() { return BG.host; },
    // colours for the pictures the game draws itself (circuit maps, the minimap): the skin's `draw`, over the game's own
    draw: (name, base) => (def && def.draw && def.draw[name] ? Object.assign({}, base, def.draw[name]) : base),
    // the skin's own copies of a team's colours: { base, accent, ink (reads on dark), onLight (reads on white) }
    team: k => { const t = typeof k === 'number' ? F1.Data.TEAMS[k] : k; return Object.assign({ base: t.base, accent: t.accent }, F1.UI && F1.UI.teamInks ? F1.UI.teamInks(t) : {}); },
    // before the first screen: the skin's files are in, and its background and HUD stand
    ready: null, start() {
      mount();
      const good = !(F1.HUD && def) || guard('hud', () => F1.HUD.use(def.hud));
      chooser();
      // (a skin whose HUD cannot be built is no use to a player; in the test build it stays, with its error in the console)
      if (!good && !TEST) return use(null, true);
    },
  };

  const kept = store.get(), first = asked != null ? (known(asked) ? asked : null) : known(kept) ? kept : kept === 'none' ? null : DEFAULT;
  if (first) { id = S.id = S.wanted = first; mark(first); own().forEach(l => { l.disabled = true; }); if (TEST) store.set(first); }
  // (not all here: back to the game's own stylesheets, and the choice is kept for the next start)
  S.ready = first ? load(first, true).then(links => links || new Promise(res => {
    id = S.id = null; mark(null);
    let n = 0; const back = () => { if (!--n) res(); };
    own().forEach(l => { n++; l.onload = l.onerror = back; l.disabled = false; if (l.sheet) back(); });
    setTimeout(res, 3000);
  })) : Promise.resolve();
})(typeof window !== 'undefined' ? window : globalThis);
