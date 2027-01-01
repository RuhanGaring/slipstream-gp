// Front end: every screen is keyboard first (arrows / WASD, Enter, Esc) with full
// mouse support. Screens are built on demand from the current game state.
(function (G) {
  'use strict';
  const F1 = G.F1;
  const U = F1.U, Data = F1.Data, Audio = F1.Audio;
  // the active skin, if any (js/skins.js, SKINS.md): it gets every screen once it is built, and its parts
  const Skin = F1.Skin || { active: false, screen() {}, part: (n, e) => e, draw: (n, base) => base };

  const UI = { cur: null, items: [], focus: 0, root: null, history: [] };
  const h = (tag, cls, html) => { const e = document.createElement(tag); if (cls) e.className = cls; if (html != null) e.innerHTML = html; return e; };

  const TIPS = [
    'Brake in a straight line, then release the pedal as you turn in. The tyres can only do so much at once.',
    'Follow a car through a fast corner and you lose downforce. Hang back a little, then use the slipstream on the straight.',
    'Within one second of the car ahead at the detection line you can use Overtake mode (SPACE): extra electric deployment, held to higher speeds. Every car switches to low-drag X-mode aero on the straights by itself.',
    'Watch the ERS gauge: blue is deploying, green is harvesting. Lift and brake to recharge; run it flat and the car clips at the end of the straights.',
    'Softs are quick but fade. Hards last, but take longer to come into their window.',
    'Kerbs cost grip and grass costs much more. Gravel will stop you dead.',
    'Four wheels over the white line is a track limits strike. Three strikes earn a warning, the fourth a penalty.',
    'A damaged front wing costs front downforce. Pit for a new nose if the car will not turn.',
    'In Arcade, the racing line turns red where you need to be on the brakes.',
    'Racing line markers: brake at the red bar, turn in at yellow, clip the blue apex, let the car run out to the green track-out point.',
    'Before a long straight, apex late. Giving up a little entry speed for a better exit is worth more down the straight.',
  ];

  // ---------- generic screen plumbing ----------
  // Compact layout for phones (mobile mode, or any small screen): screens scroll instead of
  // being laid out for a monitor, the keyboard hints give way to a bar of real buttons along
  // the bottom (back, and the screen's main action), and a tap on a circuit, team or driver
  // shows it first; SELECT, or a second tap, takes it.
  const compact = () => !!((F1.Game && F1.Game.mobile && F1.Game.mobile()) || innerWidth < 900 || innerHeight < 600);
  function applyCompact() { document.body.classList.toggle('compact', compact()); }
  addEventListener('resize', applyCompact);
  function actionBar(scr) {
    if (!scr.back && !scr.primary && !scr.pickable) return;
    const bar = h('div', 'm-bar');
    if (scr.back) {
      const b = h('button', 'm-btn m-back', '<span class="a">&#8592;</span>' + (scr.backLabel || 'BACK'));
      b.addEventListener('click', () => { if (UI.cur !== scr) return; Audio.ui.back(); scr.back(); });
      bar.appendChild(b);
    }
    const label = scr.primary ? scr.primary.label : scr.pickable ? 'SELECT' : null;
    if (label) {
      const b = h('button', 'm-btn m-go', label + '<span class="a">&#8594;</span>');
      b.addEventListener('click', () => {
        if (UI.cur !== scr) return;
        Audio.ui.select();
        if (scr.primary) scr.primary.fn(); else { const it = UI.items[UI.focus]; if (it && it.activate) it.activate(); }
      });
      bar.appendChild(b);
    }
    scr.el.appendChild(bar);
  }
  function show(id, build, opts = {}) {
    applyCompact();
    editing = null;
    const root = UI.root;
    const old = UI.cur;
    if (old) {
      old.el.classList.remove('on');
      const el = old.el;
      setTimeout(() => el.remove(), 400);
    }
    const scr = build(opts);
    scr.id = id;
    scr.el.id = 'scr-' + id;
    scr.el.classList.add('scr');
    // screens whose items preview on focus (circuits, teams, drivers) pick with SELECT on a phone
    scr.pickable = scr.pickable != null ? scr.pickable : (scr.items || []).some(it => it.onFocus && it.activate);
    actionBar(scr);
    UI.last = { id, opts };
    Skin.screen(id, scr, opts);
    root.appendChild(scr.el);
    UI.cur = scr;
    UI.items = scr.items || [];
    UI.focus = scr.focus || 0;
    requestAnimationFrame(() => requestAnimationFrame(() => scr.el.classList.add('on')));
    UI.items.forEach((it, k) => {
      // (not on a phone: a tap fires a hover first, which would make every first tap a pick)
      it.el.addEventListener('mouseenter', () => { if (UI.cur === scr && UI.focus !== k && !document.body.classList.contains('compact')) { setFocus(k); } });
      it.el.addEventListener('click', ev => {
        if (UI.cur !== scr) return;
        // on a phone the first tap on a previewable item only shows it
        if (document.body.classList.contains('compact') && scr.pickable && it.onFocus && UI.focus !== k && !it.right) { setFocus(k); return; }
        setFocus(k);
        if (it.right && ev.target.closest('.ar-l')) { it.left(); return; }
        if (it.right && ev.target.closest('.ar-r')) { it.right(); return; }
        if (it.activate) { Audio.ui.select(); it.activate(); } else if (it.right) it.right();
      });
    });
    setFocus(UI.focus, true);
    if (scr.top) { const s = scr.el.querySelector('.menu-wrap'); if (s) s.scrollTop = 0; scr.el.scrollTop = 0; }
    F1.Game.onScreen(id, scr);
    return scr;
  }

  function hide() {
    if (!UI.cur) return;
    const el = UI.cur.el;
    el.classList.remove('on');
    setTimeout(() => el.remove(), 400);
    UI.cur = null; UI.items = [];
  }

  function setFocus(k, silent) {
    if (!UI.items.length) return;
    k = U.clamp(k, 0, UI.items.length - 1);
    UI.items.forEach((it, i) => it.el.classList.toggle('f', i === k));
    if (UI.focus !== k && !silent) Audio.ui.move();
    UI.focus = k;
    const it = UI.items[k], bar = UI.cur && UI.cur.el.querySelector('.m-bar');
    if (bar) {
      // (small layout: the page's own button is hidden and the bar's one stands for it)
      const off = !it.el.getClientRects().length, back = it.activate === UI.cur.back || /\b(back|skip)\b/i.test(it.el.className + ' ' + it.el.textContent.slice(0, 12));
      for (const b of bar.children) b.classList.toggle('f', off && b.classList.contains(back ? 'm-back' : 'm-go'));
    }
    if (it.el.scrollIntoView) it.el.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: silent ? 'auto' : 'smooth' });
    if (it.onFocus) it.onFocus();
  }

  // the same screen built again, where it was: after a change of skin (the loading screen stays as it is)
  function rebuild() {
    const scr = UI.cur, L = UI.last;
    if (!scr || !L || scr.id === 'loading') return;
    const at = UI.focus;
    show(L.id, S[L.id], L.id === 'settings' ? Object.assign({}, L.opts, { keep: true, tab: UI.setTab }) : L.opts);
    if (UI.items[at]) setFocus(at, true);
  }

  // the item before or after item k that is there (an option that does not apply now is gone: S.setup); at the end of the
  // list k itself, or round to its other end
  function beside(k, d, loop) {
    const L = UI.items, n = L.length;
    for (let i = k + d, c = 0; c < n; i += d, c++) {
      if (i < 0 || i >= n) { if (!loop) return k; i = (i + n) % n; }
      if (!L[i].gone) return i;
    }
    return k;
  }

  // the item nearest to item k that way (dx, dy one of them -1 or 1), by where they are on the screen; -1 for none
  function near(items, k, dx, dy, ok) {
    const cur = items[k].el.getBoundingClientRect(), cx = cur.left + cur.width / 2, cy = cur.top + cur.height / 2;
    let best = -1, bs = 1e9;
    items.forEach((it, i) => {
      if (i === k || (ok && !ok(it))) return;
      const r = it.el.getBoundingClientRect();
      if (!r.width) return;
      const ahead = dx > 0 ? r.left - cur.right : dx < 0 ? cur.left - r.right : dy > 0 ? r.top - cur.bottom : cur.top - r.bottom;
      if (ahead < -4) return;
      const side = dx ? Math.max(0, Math.abs(r.top + r.height / 2 - cy) - (r.height + cur.height) / 2 + 1) : Math.max(0, Math.abs(r.left + r.width / 2 - cx) - (r.width + cur.width) / 2 + 1);
      const off = dx ? Math.abs(r.top - cur.top) : Math.abs(r.left - cur.left);
      const s = ahead + side * 4 + off * 0.05;
      if (s < bs) { bs = s; best = i; }
    });
    return best;
  }

  // scr.page: a page to read. In a window it does not fit, up and down move it: down once the next button is not in sight,
  // until the end is reached, up once up leads to no other button
  function turn(scr, c) {
    const el = scr.el;
    const d = c === 'ArrowUp' || c === 'KeyW' ? -1 : c === 'ArrowDown' || c === 'KeyS' ? 1 : 0, k = UI.focus;
    if (!d || el.scrollHeight <= el.clientHeight + 2 || !/auto|scroll/.test(getComputedStyle(el).overflowY)) return false;
    if (d > 0 ? el.scrollTop + el.clientHeight >= el.scrollHeight - 2 : el.scrollTop <= 0) return false;
    if (UI.items[k]) {
      const to = scr.nav === 'spatial' ? near(UI.items, k, 0, d) : scr.nav === 'h' ? -1 : beside(k, d), r = to >= 0 && to !== k ? UI.items[to].el.getBoundingClientRect() : null;
      if (r && (d < 0 || r.height && r.top >= 0 && r.bottom <= innerHeight)) return false;
    }
    el.scrollBy({ top: d * 80, behavior: 'instant' }); // (a smooth one starts again with each press and hardly gets anywhere)
    return true;
  }

  // a name being typed (genRename): the keyboard's own keys stay in its box, so what comes here is a gamepad's
  let editing = null;
  function key(code) {
    const scr = UI.cur;
    if (!scr) return false;
    if (editing) { if (code === 'Enter') editing(true); else if (code === 'Escape') editing(false); return true; }
    // (a gamepad's buttons without a fixed meaning: what this screen gives them, as the key that does the same)
    if (/^Pad/.test(code)) { code = scr.pad && scr.pad[code]; if (!code) return false; }
    // (a gamepad moves on from a box it had opened for typing)
    const box = document.activeElement;
    if (box && box.tagName === 'INPUT' && scr.el.contains(box)) box.blur();
    if (scr.page && turn(scr, code)) return true;
    if (scr.onKey && scr.onKey(code)) return true;
    const it = UI.items[UI.focus];
    const nav = scr.nav || 'v';
    const cols = scr.cols || 1;
    const up = code === 'ArrowUp' || code === 'KeyW', down = code === 'ArrowDown' || code === 'KeyS';
    const left = code === 'ArrowLeft' || code === 'KeyA', right = code === 'ArrowRight' || code === 'KeyD';
    if (nav === 'v') {
      if (up || down) { setFocus(beside(UI.focus, down ? 1 : -1, scr.loop)); return true; }
      if (left && it && it.left) { it.left(); Audio.ui.tick(); return true; }
      if (right && it && it.right) { it.right(); Audio.ui.tick(); return true; }
    } else if (nav === 'h') {
      if (left) { setFocus(UI.focus - 1); return true; }
      if (right) { setFocus(UI.focus + 1); return true; }
    } else if (nav === 'grid') {
      if (left) { setFocus(UI.focus - 1); return true; }
      if (right) { setFocus(UI.focus + 1); return true; }
      if (up) { setFocus(UI.focus - cols); return true; }
      if (down) { setFocus(UI.focus + cols); return true; }
    } else if (nav === 'spatial' && it && (up || down || left || right)) {
      // (a skin's own arrangement: to the item that lies that way. An option row keeps left and right)
      if (left && it.left) { it.left(); Audio.ui.tick(); return true; }
      if (right && it.right) { it.right(); Audio.ui.tick(); return true; }
      const k = near(UI.items, UI.focus, right ? 1 : left ? -1 : 0, down ? 1 : up ? -1 : 0);
      if (k >= 0) setFocus(k); else if (scr.edge) scr.edge(right ? 1 : left ? -1 : 0, down ? 1 : up ? -1 : 0);
      return true;
    }
    if (code === 'Enter' || code === 'Space' || code === 'NumpadEnter') {
      if (it && it.activate) { Audio.ui.select(); it.activate(); return true; }
      if (it && it.right) { it.right(); Audio.ui.tick(); return true; }
    }
    if (code === 'Escape' || code === 'Backspace') {
      if (scr.back) { Audio.ui.back(); scr.back(); return true; }
      // (the end of a race, a round or a session: the first press goes to the button that leaves, the next one leaves)
      const k = scr.leave ? UI.items.indexOf(scr.leave) : -1;
      if (k >= 0) {
        const now = performance.now(), again = UI.focus === k && now - (scr.leaveAt || -1e9) < 6000;
        scr.leaveAt = now;
        if (again) { Audio.ui.select(); scr.leave.activate(); } else { setFocus(k); Audio.ui.back(); }
        return true;
      }
    }
    return false;
  }

  const PAD_FOOT = { 'Q / E': 'LB / RB', T: null, E: null, C: null, L: null, V: null, ENTER: 'A', ESC: 'B', '&#8593;&#8595;': 'D-PAD', '&#8592;&#8594;': 'D-PAD', '&#8593;&#8595;&#8592;&#8594;': 'D-PAD', M: null, BKSP: null, TAB: null, N: null, X: null, R: null, F: null, '0-9': null };
  // (names: what this screen's own keys are on a gamepad, { TAB: 'VIEW' }; a key with none is left out there)
  function foot(all, names) {
    const f = h('div', 'foot'), on = k => (names && names[k] ? names[k] : k in PAD_FOOT ? PAD_FOOT[k] : k);
    const pad = F1.Game.usingPad;
    let parts = all;
    if (pad) parts = parts.filter(p => p === '|' || on(p[0]) !== null).map(p => (p === '|' ? p : [on(p[0]), p[1]])).filter((p, k, a) => !(p === '|' && (k === a.length - 1 || a[k + 1] === '|')));
    f.innerHTML = parts.map(p => (p === '|' ? '<span class="sp"></span>' : `<span><span class="key">${p[0]}</span>${p[1]}</span>`)).join('');
    f.again = () => { f.innerHTML = foot(all, names).innerHTML; };
    return Skin.part('foot', f, { prompts: parts, pad });
  }
  // the player has gone from keys to a gamepad, or back: the prompts on the screen follow
  // (again: how a prompt bar is written anew, for a theme that writes its own too. data-keys: a key named elsewhere, "Q LB")
  function prompts() {
    if (!UI.cur) return;
    const pad = F1.Game.usingPad;
    for (const e of UI.cur.el.querySelectorAll('.foot')) if (e.again) e.again();
    for (const e of UI.cur.el.querySelectorAll('[data-keys]')) e.textContent = e.dataset.keys.split(' ')[pad ? 1 : 0];
  }
  // (a theme's own touch to a prompt bar, once now and again whenever the bar is written anew)
  const dressFoot = (f, fn) => { if (!f) return; fn(); const was = f.again; if (was) f.again = () => { was(); fn(); }; };
  const keyCap = (key, pad) => { const e = h('span', 'key', F1.Game.usingPad ? pad : key); e.dataset.keys = key + ' ' + pad; return e; };

  // evenly spaced values, rounded so they compare equal to what was saved
  // ABS and traction control levels (js/car.js AIDS): 0 off, 1 the least help to 10 the most; ON was 7, TC medium
  // 6 and full 8
  const AID_LV = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
  const aidName = v => (v ? 'LEVEL ' + v : 'OFF');
  const ABS_TIP = 'Keeps the wheels from locking under braking. Level 1 steps in late, level 10 early';
  const TC_TIP = 'Keeps the rear wheels from spinning on the throttle. Level 1 steps in late, level 10 early';
  const STEER_TIP = 'Stops the front wheels from turning further than the tyres can grip. For keys, gamepad, mouse and touch';
  const fineRange = (a, b, st) => { const r = []; for (let k = 0; a + k * st <= b + 1e-9; k++) r.push(Math.round((a + k * st) * 1000) / 1000); return r; };

  // ---------- option row ----------
  function optRow(label, sub, values, get, set, fmt) {
    const el = h('div', 'opt');
    el.innerHTML = `<div class="on">${label}${sub ? `<small>${sub}</small>` : ''}</div><div><div class="val"><span class="ar ar-l">&#9664;</span><span class="v"></span><span class="ar ar-r">&#9654;</span></div><div class="pips"></div></div>`;
    const vEl = el.querySelector('.v'), pips = el.querySelector('.pips');
    // a long list of fine steps shows as a slider bar instead of a pip per value
    const fine = values.length > 12;
    pips.innerHTML = fine ? '<b class="fill"></b>' : values.map(() => '<i></i>').join('');
    if (fine) pips.classList.add('bar');
    // the current value's place in the list (a saved value between two steps takes the nearer)
    const at = () => {
      const v = get(), k = values.indexOf(v);
      if (k >= 0 || typeof v !== 'number') return k;
      let best = 0;
      values.forEach((x, i) => { if (Math.abs(x - v) < Math.abs(values[best] - v)) best = i; });
      return best;
    };
    const render = () => {
      const v = get(), k = at();
      vEl.textContent = fmt ? fmt(v) : v;
      if (fine) pips.firstChild.style.width = (Math.max(0, k) / (values.length - 1) * 100) + '%';
      else Array.from(pips.children).forEach((p, i) => p.classList.toggle('on', i === k));
    };
    render();
    // fine lists stop at their ends instead of wrapping round
    const move = d => { const k = at(); set(values[fine ? Math.max(0, Math.min(values.length - 1, k + d)) : (k + d + values.length) % values.length]); render(); };
    Skin.part('opt', el, { label, sub, values, fine, value: get, text: () => vEl.textContent, at });
    return { el, left: () => move(-1), right: () => move(1), render };
  }

  // ---------- track map ----------
  // (a skin brings its own colours, and may leave any of them out)
  const MAP_LOOK = { edge: 'rgba(0,0,0,.6)', s1: '#ff3b30', s2: '#3aa0ff', s3: '#ffcc1f', mono: '#f4f6f8', overtake: '#2bd66b', start: '#fff', num: 'rgba(255,255,255,.75)', font: '700 11px Titillium Web, sans-serif', w: 1 };
  function drawTrackMap(cv, tr, opts = {}) {
    const L = Object.assign({}, Skin.draw('trackmap', MAP_LOOK), opts.look), lw = opts.w ? opts.w * L.w : 0;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const W = cv.clientWidth || 600, H = cv.clientHeight || 300;
    cv.width = W * dpr; cv.height = H * dpr;
    const g = cv.getContext('2d');
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    let mnx = 1e9, mny = 1e9, mxx = -1e9, mxy = -1e9;
    for (let i = 0; i < tr.N; i++) { mnx = Math.min(mnx, tr.x[i]); mny = Math.min(mny, tr.y[i]); mxx = Math.max(mxx, tr.x[i]); mxy = Math.max(mxy, tr.y[i]); }
    const pad = opts.pad || 36;
    const k = Math.min((W - pad * 2) / (mxx - mnx), (H - pad * 2) / (mxy - mny));
    const ox = (W - (mxx - mnx) * k) / 2 - mnx * k, oy = (H - (mxy - mny) * k) / 2 - mny * k;
    const S = i => [ox + tr.x[i] * k, oy + tr.y[i] * k];
    g.lineJoin = 'round'; g.lineCap = 'round';
    const path = (i0, i1) => { g.beginPath(); for (let i = i0; i <= i1; i++) { const p = S(i % tr.N); i === i0 ? g.moveTo(p[0], p[1]) : g.lineTo(p[0], p[1]); } };
    if (!opts.bare && L.edge) { path(0, tr.N); g.strokeStyle = L.edge; g.lineWidth = lw ? lw + 6 : 14; g.stroke(); }
    const s1 = Math.round(tr.sectors[1] / tr.ds), s2 = Math.round(tr.sectors[2] / tr.ds);
    const secs = [[0, s1, L.s1], [s1, s2, L.s2], [s2, tr.N, L.s3]];
    for (const [a, b, c] of secs) { path(a, b); g.strokeStyle = opts.mono ? L.mono : c; g.lineWidth = lw || 7; g.stroke(); }
    // DRS zones
    if (!opts.mono && L.overtake) for (const z of tr.drs) {
      const a = Math.round(z.act / tr.ds), b = Math.round(z.end / tr.ds);
      path(a, b < a ? b + tr.N : b);
      g.strokeStyle = L.overtake; g.lineWidth = 2.5; g.setLineDash([2, 5]); g.stroke(); g.setLineDash([]);
    }
    // start
    const p0 = S(0);
    if (opts.bare) return;
    g.save(); g.translate(p0[0], p0[1]); g.rotate(Math.atan2(tr.ty[0], tr.tx[0]));
    g.fillStyle = L.start; g.fillRect(-2, -12, 4, 24); g.restore();
    // corner numbers
    if (opts.corners && tr.apexes) {
      g.font = L.font; g.textAlign = 'center'; g.textBaseline = 'middle';
      tr.apexes.forEach((a, n) => {
        const i = a.i, side = (a.k > 0 ? -1 : 1) * (opts.num ? opts.num / k / 70 : 1); // (70 m from the road, or num pixels)
        const x = ox + (tr.x[i] + tr.nx[i] * side * 70) * k, y = oy + (tr.y[i] + tr.ny[i] * side * 70) * k;
        g.fillStyle = L.num;
        g.fillText(n + 1, x, y);
      });
    }
  }

  // ---------- screens ----------
  const S = {};
  const INVITED = { test: () => /[#&]join=/.test(location.hash) || /[?&]room=/i.test(location.search) }, VER = (/\?v=\w+/.exec((document.currentScript && document.currentScript.src) || '') || [''])[0]; // (js/net.js: an invitation's link or a room's; this build's stamp)

  const afterTitle = () => (INVITED.test() ? 'net' : F1.Game.firstRun() ? 'welcome' : 'main');
  // (a word about the graphics card, for those whose browser leaves it idle)
  S.gpucard = ({ notice }) => F1.GpuCard.screen({ h, foot }, notice, () => go(afterTitle()));
  function leaveTitle() {
    const notice = F1.GpuCard.notice();
    if (notice) go('gpucard', { notice });
    else go(afterTitle());
  }

  S.title = () => {
    const el = h('div');
    el.innerHTML = `<div class="stage"><div class="brand"><span class="w1">SLIPSTREAM</span><span class="w2">GRAND PRIX</span></div><div class="press">${F1.Game.mobile && F1.Game.mobile() ? 'TAP TO START' : [...(navigator.getGamepads ? navigator.getGamepads() : [])].some(g => g) ? 'PRESS ENTER OR A' : 'PRESS ENTER'}</div></div>
      <div class="legal">A fictional championship: teams, drivers and circuits are original. 2026 car models by Dave Love SketchFab (@Tyler_Dave), CC BY 4.0, modified; safety car: "CarConcept" by Eric Chadwick, Darmstadt Graphics Group (Khronos glTF sample assets), CC BY 4.0, modified; liveries and logos belong to their owners, no affiliation. Textures and skies: Poly Haven, ambientCG (CC0). Spa terrain: Copernicus DEM GLO-30, (c) DLR e.V. 2010-2014 and (c) Airbus Defence and Space GmbH 2014-2018 provided under COPERNICUS by the European Union and ESA; map data (c) OpenStreetMap contributors, ODbL. See CREDITS.md.</div>`;
    return { el, items: [], pad: { PadStart: 'Enter' }, onKey: c => { if (c === 'Enter' || c === 'Space' || c === 'NumpadEnter') { Audio.init(); Audio.ui.select(); F1.Game.menuMusic(); leaveTitle(); return true; } return false; }, click: true };
  };

  // The home hub: a few tabs along the top (Q and E, or LB and RB, switch them), each with a
  // handful of big tiles. HOME holds what the player most likely wants next, so the first
  // screen is never a wall of options.
  S.main = () => {
    const el = h('div');
    const hub = h('div', 'hub stage');
    const career = F1.Game.champSaved('career'), saved = F1.Game.champSaved('champ');
    const last = F1.Game.lastRun && F1.Game.lastRun();
    const D = F1.Game.daily ? F1.Game.daily() : null;
    const P = F1.Profile.get(), T = F1.Profile.TROPHIES, won = T.filter(t => P.trophies[t[0]]).length;
    // (each season keeps its own calendar, js/defaults.js. One begun on circuits the game has dropped waits for them when
    // they are not on this computer: a word of it on its card, no map)
    const calC = F1.Tracks.calendar(career), calS = F1.Tracks.calendar(saved), N = F1.Game.nextCalendar().length, gone = d => F1.Tracks.missing(d.id), WAIT = 'Its circuits have to be downloaded once more. Connect to the internet and start it again.';
    const flowTo = kind => () => { F1.Game.flow = { kind }; go('mode'); };
    const tName = id => { const d = F1.Tracks.byId(id); return d ? esc(d.name) : ''; };
    // one tile: id, small label above, title, a line of text, what it does, chips along the foot, a circuit drawn on it
    const t = (id, eye, title, text, fn, o = {}) => ({ id, eye, title, text, fn, meta: o.meta || [], map: o.map || null, stats: o.stats || null });

    const T_CAREER = career
      ? t('career', 'CONTINUE', 'CAREER', career.offers ? 'The season is over. Your contract offers are waiting.' : gone(calC[career.round]) ? WAIT : `Season ${career.career.season}, round ${career.round + 1} of ${calC.length}: ${esc(calC[career.round].name)}.`, () => F1.Game.champResume('career'), { map: career.offers || gone(calC[career.round]) ? null : calC[career.round].id, meta: ['SEASON ' + career.career.season, 'ROUND ' + (career.round + 1)] })
      : t('career', 'NEW', 'CAREER', 'Start in the slowest car. Beat your team’s targets, earn a better seat, season after season.', () => F1.Game.careerStart(), { meta: ['MULTI-SEASON', 'CONTRACTS'] });
    const T_CHAMP = saved
      ? t('champ', 'CONTINUE', 'CHAMPIONSHIP', gone(calS[saved.round]) ? WAIT : `Round ${saved.round + 1} of ${calS.length}: ${esc(calS[saved.round].name)}.`, () => F1.Game.champResume('champ'), { map: gone(calS[saved.round]) ? null : calS[saved.round].id, meta: ['ROUND ' + (saved.round + 1) + ' OF ' + calS.length] })
      : t('champ', 'NEW', 'CHAMPIONSHIP', `${N} rounds, points for the top ten, one title. Race days or full weekends.`, flowTo('champ'), { meta: [N + ' ROUNDS'] });
    const T_QUICK = t('quick', 'RACE', 'QUICK RACE', 'Pick a circuit and a team. Lights out in under a minute.', flowTo('race'), { meta: ['ANY CIRCUIT', 'ANY TEAM'] });
    const T_LAST = last && t('last', 'JUMP BACK IN', 'RACE AGAIN', `${tName(last.track)}, ${F1.Data.TEAMS[last.team].name}. ${last.kind === 'tt' ? 'Time trial' : F1.Game.raceDefaults.laps + ' laps'}, straight to the grid.`, () => F1.Game.runLast(), { map: isGen(last.track) ? null : last.track, meta: [last.kind === 'tt' ? 'TIME TRIAL' : 'RACE', (last.mode || 'arcade').toUpperCase()] });
    const T_DAILY = D && t('daily', 'TODAY', 'DAILY RACE', `${esc(D.name)} in the ${D.teamName}, ${D.laps} laps from P${D.grid}.`, () => F1.Game.runDaily(),
      { map: D.track, meta: [P.daily[D.key] ? 'BEST TODAY P' + P.daily[D.key] : 'NOT RACED YET', ...(P.streak > 1 ? ['STREAK ' + P.streak] : [])] });
    const stat = (v, l) => `<div><b>${v}</b><span>${l}</span></div>`;
    const T_PROFILE = t('profile', 'YOUR RECORD', 'DRIVER PROFILE', '', () => go('profile', { back: 'main' }),
      { stats: stat(P.races, 'Races') + stat(P.wins, 'Wins') + stat(P.podiums, 'Podiums') + stat(won + '/' + T.length, 'Trophies') });

    const go2 = (kind, scr) => { F1.Game.flow = Object.assign({}, F1.Game.flow, { kind, mode: lsGet('slip_mode', 'arcade') === 'sim' ? 'sim' : 'arcade' }); go(scr); };
    const T_WEEKEND = t('weekend', 'RACE', 'GRAND PRIX WEEKEND', 'Practice, knockout qualifying, then the race.', flowTo('weekend'));
    const T_TT = t('tt', 'SOLO', 'TIME TRIAL', 'Hot laps against your own ghost.', flowTo('tt'));
    const T_GEN = t('gen', 'CREATE', 'CIRCUIT GENERATOR', genMaps().length ? `A new layout from any seed. ${genMaps().length} saved.` : 'A brand-new Grand Prix layout from any seed.', () => go2('race', 'gen'));
    const T_SPEC = t('spectate', 'WATCH', 'SPECTATE', 'A full race from every camera, with a TV director.', () => { F1.Game.flow = { kind: 'spectate', team: 0, driver: 0 }; go('mode'); });
    const T_FILE = t('saved', 'WATCH', 'SAVED RACE', 'Play a race you saved as a file, from every camera.', () => go('saved'));
    // what the record tile adds: the last results, and the next trophy to go for
    const next = T.find(x => !P.trophies[x[0]]), log = P.log.slice(0, 6);
    T_PROFILE.foot = (log.length ? `<div class="t-log">${log.map(r => `<i class="${r.dnf ? 'dnf' : r.pos === 1 ? 'p1' : r.pos <= 3 ? 'pod' : ''}">${r.dnf ? 'DNF' : 'P' + r.pos}</i>`).join('')}</div>` : '') +
      (next ? `<div class="t-next"><span>Next trophy</span><b>${next[1]}</b>${next[2]}</div>` : '');

    // the big tile on HOME: carry on with whatever is under way, else the quickest way into a race
    const hero = career ? T_CAREER : saved ? T_CHAMP : T_LAST || Object.assign({}, T_QUICK, { eye: 'START HERE' });
    const T_NET = t('net', 'BETA', 'MULTIPLAYER BETA', 'Race your friends, browser to browser. AI drivers fill the grid.', () => go('net'), { meta: ['UP TO 8 PLAYERS', 'PRIVATE RACES'] });
    const home = [hero, ...[T_LAST, T_QUICK, T_WEEKEND, T_CAREER, T_TT, T_CHAMP].filter(x => x && x.id !== hero.id).slice(0, 4), T_NET, T_PROFILE]; // (all that stood here before, and one more)

    // ---- the band above the tiles: one per tab ----
    const mode0 = lsGet('slip_mode', 'arcade') === 'sim' ? 'sim' : 'arcade';
    const cell = (v, l) => `<div><b>${v}</b><span>${l}</span></div>`;
    const lap = id => F1.Game.bestLap(id, mode0);
    const km = tr => (tr.L / 1000).toFixed(3) + '<small>KM</small>';
    // HOME: today's race, its circuit drawn large
    const bandDaily = () => {
      if (!D) return null;
      const def = F1.Tracks.byId(D.track), tr = peek(D.track), done = P.daily[D.key];
      const e = h('div', 'band bd-day', `<div class="bd-l"><div class="bd-eye">${flag(def.flag)}<span>DAILY RACE</span><i class="bd-cd"></i></div>
        <div class="bd-title">${esc(def.name)}</div>
        <div class="bd-text">${D.teamName}, ${D.laps} laps from P${D.grid}${mode0 === 'sim' && D.weather !== 'dry' ? ', ' + (D.weather === 'light' ? 'light rain' : 'changing weather') : ''}</div>
        <div class="bd-stats">${cell(km(tr), 'Length')}${cell(tr.apexes.length, 'Corners')}${cell(lap(D.track) ? U.fmtTime(lap(D.track)) : 'NO TIME', 'Your best lap')}${cell(done ? 'P' + done : 'NOT RACED', 'Best today')}</div>
        <div class="bd-go">RACE NOW<span>&#8594;</span></div></div><canvas class="bd-map"></canvas>`);
      const cd = e.querySelector('.bd-cd'), tick = () => { const n = new Date(), m = Math.max(1, Math.ceil((new Date(n.getFullYear(), n.getMonth(), n.getDate() + 1) - n) / 6e4)); cd.textContent = `NEW RACE IN ${m >= 60 ? Math.floor(m / 60) + 'H ' : ''}${m % 60}M`; };
      tick();
      const iv = setInterval(() => { if (UI.cur !== scr) clearInterval(iv); else tick(); }, 20000);
      return { el: e, items: [{ el: e, id: 'daily', fn: () => F1.Game.runDaily() }], maps: [{ cv: e.querySelector('canvas'), id: D.track, o: { mono: true, w: 5, pad: 12, bare: true } }] };
    };
    // RACE: every circuit, one press from team select
    const bandTracks = () => {
      const e = h('div', 'band bd-trk', `<div class="bd-h"><b>CIRCUITS</b><span>Straight to team select</span></div>`), grid = h('div', 'bd-rail');
      const out = { el: e, items: [], maps: [] };
      F1.Tracks.list().forEach((d, k) => {
        kindMark(grid, d, F1.Tracks.list()[k - 1]);
        const c = h('div', 'ctile', `<div class="c-top">${flag(d.flag)}<span>${String(k + 1).padStart(2, '0')}</span></div><canvas></canvas><div class="c-nm">${esc(d.name)}</div><div class="c-sub">${lap(d.id) ? U.fmtTime(lap(d.id)) : F1.Tracks.kindName(d) || 'NO TIME'}</div>`);
        grid.appendChild(c);
        out.items.push({ el: c, id: 'trk-' + d.id, fn: () => { F1.Game.flow = { kind: 'race', mode: mode0, track: d.id, team: last ? last.team : 0, driver: last ? last.driver : 0 }; go('team'); } });
        out.maps.push({ cv: c.querySelector('canvas'), id: d.id, o: { mono: true, w: 2.2, pad: 5, bare: true } });
      });
      { const c = h('div', 'ctile gen', `<div class="c-top"><span class="flg gen"><em>GEN</em></span></div><div class="c-plus">+</div><div class="c-nm">New circuit</div><div class="c-sub">${genMaps().length ? genMaps().length + ' SAVED' : 'ANY SEED'}</div>`); grid.appendChild(c); out.items.push({ el: c, id: 'trk-gen', fn: T_GEN.fn }); }
      e.appendChild(grid);
      return out;
    };
    // SEASONS: the calendar, and the points (or the field, before a season starts)
    const bandSeason = () => {
      const sv = career || saved, kind = career ? 'CAREER, SEASON ' + career.career.season : saved ? 'CHAMPIONSHIP' : 'THE CALENDAR';
      const at = sv ? sv.round : -1;
      const rounds = sv ? F1.Tracks.calendar(sv) : F1.Game.nextCalendar();
      const cal = rounds.map((d, k) => `<li class="${k < at || (sv && sv.offers) ? 'done' : k === at ? 'now' : ''}"><i></i>${flag(d.flag)}<b>${esc(d.name.replace(/^(Autodromo di|Circuito di|Autódromo|Circuit de|Circuit) /, ''))}</b></li>`).join('');
      let rows, head;
      if (sv) {
        const list = Object.values(sv.table).sort((a, b) => b.pts - a.pts || b.wins - a.wins), me = list.findIndex(r => r.player);
        const show = list.slice(0, 5); if (me > 4) show[4] = list[me];
        head = 'DRIVERS’ STANDINGS';
        rows = show.map(r => `<tr class="${r.player ? 'me' : ''}"><td>${list.indexOf(r) + 1}</td><td><i style="background:${esc(r.color)}"></i>${esc(r.name)}</td><td>${r.pts}</td></tr>`).join('');
      } else {
        head = 'THE FIELD';
        rows = F1.Data.TEAMS.slice(0, 5).map((x, k) => `<tr><td>${k + 1}</td><td><i style="background:${tcol(x)}"></i>${x.name}</td><td>${x.rating}</td></tr>`).join('');
      }
      const e = h('div', 'band bd-sea', `<div class="bd-cal"><div class="bd-h"><b>${kind}</b><span>${sv ? (sv.offers ? 'Season complete' : `Round ${sv.round + 1} of ${rounds.length}`) : `${rounds.length} rounds`}</span></div><ol>${cal}</ol></div><div class="bd-tab"><div class="bd-h"><b>${head}</b><span>${sv ? 'Points' : 'Car rating'}</span></div><table>${rows}</table></div>`);
      return { el: e, items: [], maps: [] };
    };
    // OPTIONS: how the game is set up now
    const bandSetup = () => {
      const R = F1.Game.raceDefaults, st = F1.Game.settings, diff = F1.Data.DIFFICULTY[R.difficulty == null ? 2 : R.difficulty];
      const e = h('div', 'band bd-set', `<div class="bd-h"><b>YOUR SETUP</b><span>How the game is set now</span></div><div class="bd-stats">${[
        [mode0 === 'sim' ? 'SIMULATION' : 'ARCADE', 'Handling'], [diff ? diff.name : 'PRO', 'Rivals'], [R.laps, 'Race laps'], [R.brakeHelp || R.steerHelp ? 'ON' : 'OFF', 'Driving help'],
        [F1.Game.CAM_NAMES[st.camera] || 'CHASE', 'Camera'], [String((st.gfx && st.gfx.preset) || 'high').toUpperCase(), 'Graphics'], [st.units === 'mph' ? 'MPH' : 'KM/H', 'Speed'], [Math.round((st.master == null ? 1 : st.master) * 100) + '%', 'Volume'],
      ].map(x => cell(x[0], x[1])).join('')}</div>`);
      return { el: e, items: [], maps: [] };
    };
    const setTabOf = k => () => go('settings', { back: 'main', tab: k });
    const TABS = [
      ['HOME', home, bandDaily],
      ['RACE', [
        Object.assign({}, T_QUICK, { id: 'quick-r' }),
        Object.assign({}, T_WEEKEND, { id: 'weekend-r', text: 'Practice, knockout qualifying, then the race from your grid slot.' }),
        Object.assign({}, T_TT, { id: 'tt-r' }), T_SPEC,
        ...(T_LAST ? [Object.assign({}, T_LAST, { id: 'last-r', map: null })] : T_DAILY ? [Object.assign({}, T_DAILY, { id: 'daily-r', map: null })] : []),
        T_GEN, T_FILE,
      ], bandTracks],
      ['SEASONS', [
        Object.assign({}, T_CAREER, { id: 'career-s' }),
        Object.assign({}, T_CHAMP, { id: 'champ-s' }),
        career && t('career-new', 'START AGAIN', 'NEW CAREER', 'Start again in the slowest car. Your saved career is replaced when the first race starts.', () => F1.Game.careerStart()),
        saved && t('champ-new', 'START AGAIN', 'NEW CHAMPIONSHIP', `A fresh title fight. Your saved championship (round ${saved.round + 1}) is replaced when the first race starts.`, flowTo('champ')),
        Object.assign({}, T_PROFILE, { id: 'profile-s' }),
      ].filter(Boolean), bandSeason],
      ['OPTIONS', [
        t('settings', 'OPTIONS', 'SETTINGS', 'Sound, camera, graphics, steering and display.', () => go('settings', { back: 'main' }), { meta: ['EVERY OPTION'] }),
        t('o-gfx', 'SETTINGS', 'GRAPHICS', 'Presets and every effect.', setTabOf('graphics')),
        t('o-snd', 'SETTINGS', 'SOUND', 'Volumes and the engine voice.', setTabOf('audio')),
        t('o-dsp', 'SETTINGS', 'DISPLAY', 'Camera, units and timing.', setTabOf('display')),
        t('o-aid', 'SETTINGS', 'RACE AIDS', 'Coach, spotter and accessibility.', setTabOf('aids')),
        t('controls', 'OPTIONS', 'CONTROLS', compact() ? 'Touch, gamepad and racing wheel.' : 'Keyboard, gamepad and racing wheel.', () => go('controls', { back: 'main' })),
      ], bandSetup],
    ];

    const top = h('div', 'hub-top');
    top.innerHTML = `<div class="hub-brand"><i></i><b>SLIPSTREAM</b><span>GRAND PRIX</span></div>`;
    const tabsEl = h('div', 'hub-tabs');
    tabsEl.appendChild(keyCap('Q', 'LB'));
    const tabBtns = TABS.map(([name], k) => { const b = h('button', 'hub-tab', name); b.addEventListener('click', () => { if (UI.cur === scr) { Audio.ui.move(); setTab(k); } }); tabsEl.appendChild(b); return b; });
    tabsEl.appendChild(keyCap('E', 'RB'));
    top.appendChild(tabsEl);
    hub.appendChild(top);

    const panesEl = h('div', 'hub-panes');
    const items = [], panes = [], paints = [];
    TABS.forEach(([, tiles, mkBand], k) => {
      const pane = h('div', 'pane'), band = mkBand(), tilesEl = h('div', `tiles r${Math.min(6, tiles.length - 1)}`);
      if (band) pane.appendChild(band.el);
      pane.appendChild(tilesEl);
      const first = items.length;
      tiles.forEach((d, j) => {
        const e = h('div', 'htile' + (j === 0 ? ' hero' : '') + (j === 0 ? ' big' : '') + (d.map ? ' has-map' : ''),
          `<div class="t-eye">${d.eye}</div><div class="t-title">${d.title}</div>${d.text ? `<div class="t-text">${d.text}</div>` : ''}` +
          (d.stats ? `<div class="t-stats">${d.stats}</div>` : '') + (d.foot || '') +
          (d.meta.length ? `<div class="t-meta">${d.meta.map(m => `<span>${m}</span>`).join('')}</div>` : '') +
          (d.map ? '<canvas class="t-map"></canvas>' : '') + '<i class="t-go">&#8594;</i>');
        tilesEl.appendChild(e);
        if (d.map) paints.push({ tab: k, cv: e.querySelector('canvas'), id: d.map, done: false, o: { mono: true, w: 4, pad: 14, bare: true } });
        items.push({ el: e, tab: k, id: d.id, activate: () => { UI.lastMainName = d.id; UI.mainTab = k; d.fn(); } });
      });
      if (band) {
        band.items.forEach(b => items.push({ el: b.el, tab: k, id: b.id, activate: () => { UI.lastMainName = b.id; UI.mainTab = k; b.fn(); } }));
        band.maps.forEach(m => paints.push({ tab: k, cv: m.cv, id: m.id, done: false, o: m.o }));
      }
      panes.push({ el: pane, first, n: tiles.length });
      panesEl.appendChild(pane);
    });
    hub.appendChild(panesEl);
    el.appendChild(hub);
    el.appendChild(foot([['Q / E', 'tabs'], ['&#8593;&#8595;&#8592;&#8594;', 'select'], ['ENTER', 'confirm'], '|', ['M', 'mute']]));

    // circuits are drawn once their tab is on screen (a hidden canvas has no size)
    const paint = k => requestAnimationFrame(() => paints.forEach(p => {
      if (p.tab !== k || p.done || !p.cv.isConnected || !p.cv.clientWidth) return;
      try { drawTrackMap(p.cv, peek(p.id), p.o); p.done = true; } catch (e) { /* no map for this one */ }
    }));
    let tab = 0;
    function setTab(k, focusId) {
      tab = (k + TABS.length) % TABS.length;
      UI.mainTab = tab;
      panes.forEach((p, i) => p.el.classList.toggle('on', i === tab));
      tabBtns.forEach((b, i) => b.classList.toggle('on', i === tab));
      const p = panes[tab], at = focusId ? items.findIndex(it => it.tab === tab && it.id === focusId) : -1;
      setFocus(at >= 0 ? at : p.first, true);
      if (compact() && at < 0) el.scrollTop = 0; // (the band above the tiles first)
      paint(tab);
    }
    // arrows move to the nearest tile that way; off the left or right edge goes to the next tab
    const move = (dx, dy) => {
      const best = near(items, UI.focus, dx, dy, it => it.tab === tab);
      if (best >= 0) { setFocus(best); return; }
      if (dx) { Audio.ui.move(); setTab(tab + dx); }
    };
    const onKey = c => {
      if (c === 'KeyQ' || c === 'PageUp') { Audio.ui.move(); setTab(tab - 1); return true; }
      if (c === 'KeyE' || c === 'PageDown' || c === 'Tab') { Audio.ui.move(); setTab(tab + 1); return true; }
      if (c === 'ArrowLeft' || c === 'KeyA') { move(-1, 0); return true; }
      if (c === 'ArrowRight' || c === 'KeyD') { move(1, 0); return true; }
      if (c === 'ArrowUp' || c === 'KeyW') { move(0, -1); return true; }
      if (c === 'ArrowDown' || c === 'KeyS') { move(0, 1); return true; }
      return false;
    };
    const startTab = UI.mainTab != null && UI.mainTab < TABS.length ? UI.mainTab : 0;
    const startAt = items.findIndex(it => it.tab === startTab && it.id === UI.lastMainName);
    const scr = { el, items, onKey, focus: startAt >= 0 ? startAt : panes[startTab].first, top: startAt < 0, back: () => go('title'),
      tabs: { names: TABS.map(x => x[0]), get: () => tab, set: k => { Audio.ui.move(); setTab(k); }, panes: panes.map(x => x.el), buttons: tabBtns } };
    tab = startTab;
    panes[tab].el.classList.add('on');
    tabBtns[tab].classList.add('on');
    setTimeout(() => { if (UI.cur === scr) paint(tab); }, 0);
    return scr;
  };

  // ---------- race-weekend chrome ----------
  // The selection screens share a broadcast-style frame: a header strip with the event and a
  // step tracker (where you are in the flow), the page title, and the prompts bar at the foot.
  const KIND = { race: 'QUICK RACE', weekend: 'GRAND PRIX WEEKEND', champ: 'CHAMPIONSHIP', tt: 'TIME TRIAL', spectate: 'SPECTATE' };
  const STEP_NAME = { mode: 'HANDLING', track: 'CIRCUIT', team: 'TEAM', driver: 'DRIVER', setup: 'SETUP' };
  function steps(kind) { return kind === 'career' ? ['mode', 'setup'] : kind === 'champ' ? ['mode', 'team', 'driver', 'setup'] : kind === 'spectate' ? ['mode', 'track', 'setup'] : ['mode', 'track', 'team', 'driver', 'setup']; }
  function header(cur) {
    const flow = F1.Game.flow, list = steps(flow.career ? 'career' : flow.kind), at = list.indexOf(cur);
    const e = h('div', 'hdr');
    e.innerHTML = `<div class="hdr-ev"><span class="mark"><i></i>SLIPSTREAM GP</span><span class="ev">${flow.career ? 'CAREER' : KIND[flow.kind] || 'QUICK RACE'}</span>${flow.mode && cur !== 'mode' ? `<span class="ev dim">${flow.mode === 'sim' ? 'SIMULATION' : 'ARCADE'}</span>` : ''}</div>
      <ol class="steps">${list.map((s, k) => `<li class="${k < at ? 'done' : k === at ? 'cur' : ''}"><b>${k + 1}</b>${STEP_NAME[s]}</li>`).join('')}</ol>`;
    return Skin.part('header', e, { step: cur, steps: list.map(s => STEP_NAME[s]), at, kind: flow.career ? 'career' : flow.kind, mode: flow.mode });
  }
  const tcol = t => (t.base === '#121417' ? t.accent : t.base);
  // a team colour that reads on the carbon panels: very dark liveries use their accent instead
  const lum = hex => { const n = parseInt(hex.slice(1), 16), c = [n >> 16, (n >> 8) & 255, n & 255].map(v => { v /= 255; return v <= 0.04 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }); return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]; };
  const tink = t => { const c = tcol(t); return lum(c) < 0.09 ? t.accent : c; };
  const teamInks = t => ({ ink: tink(t), onLight: lum(tcol(t)) > 0.5 ? (lum(t.accent) > 0.5 ? t.base : t.accent) : tcol(t), main: tcol(t) });
  const teamVars = (e, t) => { e.style.setProperty('--tc', tcol(t)); e.style.setProperty('--tk', tink(t)); e.style.setProperty('--tc2', t.accent); e.style.setProperty('--tf', lum(tcol(t)) > 0.5 ? (lum(t.accent) > 0.5 ? t.base : t.accent) : tcol(t)); }; // --tf: on white

  // flags, drawn (the circuits' home countries)
  const FLAGS = {
    GB: '<svg viewBox="0 0 60 30" preserveAspectRatio="none"><clipPath id="fgb"><path d="M30 15h30v15zv15H0zH0V0zV0h30z"/></clipPath><path d="M0 0v30h60V0z" fill="#012169"/><path d="M0 0l60 30m0-30L0 30" stroke="#fff" stroke-width="6"/><path d="M0 0l60 30m0-30L0 30" clip-path="url(#fgb)" stroke="#c8102e" stroke-width="4"/><path d="M30 0v30M0 15h60" stroke="#fff" stroke-width="10"/><path d="M30 0v30M0 15h60" stroke="#c8102e" stroke-width="6"/></svg>',
    IT: '<svg viewBox="0 0 3 2" preserveAspectRatio="none"><path fill="#009246" d="M0 0h1v2H0z"/><path fill="#fff" d="M1 0h1v2H1z"/><path fill="#ce2b37" d="M2 0h1v2H2z"/></svg>',
    MC: '<svg viewBox="0 0 3 2" preserveAspectRatio="none"><path fill="#ce1126" d="M0 0h3v1H0z"/><path fill="#fff" d="M0 1h3v1H0z"/></svg>',
    JP: '<svg viewBox="0 0 3 2" preserveAspectRatio="none"><path fill="#fff" d="M0 0h3v2H0z"/><circle cx="1.5" cy="1" r=".6" fill="#bc002d"/></svg>',
    AE: '<svg viewBox="0 0 12 6" preserveAspectRatio="none"><path fill="#00732f" d="M3 0h9v2H3z"/><path fill="#fff" d="M3 2h9v2H3z"/><path fill="#000" d="M3 4h9v2H3z"/><path fill="#ff0000" d="M0 0h3v6H0z"/></svg>',
    CA: '<svg viewBox="0 0 40 20" preserveAspectRatio="none"><path fill="#d52b1e" d="M0 0h10v20H0zM30 0h10v20H30z"/><path fill="#fff" d="M10 0h20v20H10z"/><path fill="#d52b1e" d="M20 3l1.6 3.2 1.8-.9-.6 4.4 2.6-2.4.5 1.6 2.3-.4-.8 2.6 1.1.6-4.7 3.6.5 1.7-4.1-.6V19h-.4v-2.6l-4.1.6.5-1.7-4.7-3.6 1.1-.6-.8-2.6 2.3.4.5-1.6 2.6 2.4-.6-4.4 1.8.9z"/></svg>',
    ES: '<svg viewBox="0 0 3 2" preserveAspectRatio="none"><path fill="#aa151b" d="M0 0h3v2H0z"/><path fill="#f1bf00" d="M0 .5h3v1H0z"/></svg>',
    // (the default circuits' countries, invented like them, js/defaults.js; three letters, so that no imported track's
    // country, two letters of its name, ever finds one of these)
    ELD: '<svg viewBox="0 0 30 20" preserveAspectRatio="none"><path fill="#14532d" d="M0 0h30v20H0z"/><path fill="#f4f1e6" d="M9 0h4v20H9zM0 8h30v4H0z"/><path fill="#d8a326" d="M10.3 0h1.4v20h-1.4zM0 9.3h30v1.4H0z"/></svg>',
    VAL: '<svg viewBox="0 0 30 20" preserveAspectRatio="none"><path fill="#0f766e" d="M0 0h30v20H0z"/><path fill="#f3ead7" d="M8 0h14v20H8z"/><path fill="#8f1d3f" d="M22 0h8v20h-8zM15 5.4l3.6 4.6-3.6 4.6-3.6-4.6z"/></svg>',
    AMA: '<svg viewBox="0 0 30 20" preserveAspectRatio="none"><path fill="#f7f5ef" d="M0 0h30v20H0z"/><path fill="#26366f" d="M0 20v-6c5 0 5-3 10-3s5 3 10 3 5-3 10-3v9z"/><circle cx="21.5" cy="5.6" r="3.4" fill="#e0523a"/></svg>',
    COR: '<svg viewBox="0 0 30 20" preserveAspectRatio="none"><path fill="#c8441b" d="M0 0h30v20H0z"/><path fill="#f5efe2" d="M3 17l8-11 4.4 6L19 7l8 10z"/><path fill="#2b2a33" d="M0 17h30v3H0z"/></svg>',
    QAM: '<svg viewBox="0 0 30 20" preserveAspectRatio="none"><path fill="#d9b679" d="M0 0h30v20H0z"/><path fill="#5b1230" d="M0 0h11l7 10-7 10H0z"/><path fill="#f6ecd6" d="M7 5.5l1.3 3.2L11.5 10l-3.2 1.3L7 14.5l-1.3-3.2L2.5 10l3.2-1.3z"/></svg>',
    DAK: '<svg viewBox="0 0 30 20" preserveAspectRatio="none"><path fill="#1f3b63" d="M0 0h30v11H0z"/><path fill="#b4541f" d="M0 11h30v9H0z"/><path fill="#f6efdf" d="M0 10h30v2H0zM15 1.6l1.1 2.9 3.1.1-2.4 1.9.9 3-2.7-1.7-2.7 1.7.9-3-2.4-1.9 3.1-.1z"/></svg>',
    AUR: '<svg viewBox="0 0 30 20" preserveAspectRatio="none"><path fill="#f8f6f0" d="M0 0h30v20H0z"/><path fill="#1b5fa8" d="M0 0h15v10H0zM15 10h15v10H15z"/><path fill="#e2b13c" d="M15 5.5l5 4.5-5 4.5-5-4.5z"/></svg>',
    NEV: '<svg viewBox="0 0 30 20" preserveAspectRatio="none"><path fill="#3b1d63" d="M0 0h30v20H0z"/><path fill="#efb42e" d="M0 20L30 5v4L8 20z"/><circle cx="8" cy="6.4" r="2.6" fill="#f7efe0"/></svg>',
    TAN: '<svg viewBox="0 0 30 20" preserveAspectRatio="none"><path fill="#0b8f98" d="M0 0h30v20H0z"/><path fill="#f8f4ea" d="M0 7h30v6H0z"/><path fill="#d23a36" d="M0 0l11 10L0 20z"/></svg>',
    // (the real circuits' countries, js/realtracks.js)
    BH: '<svg viewBox="0 0 30 18" preserveAspectRatio="none"><path fill="#ce1126" d="M0 0h30v18H0z"/><path fill="#fff" d="M0 0h8l4 1.8-4 1.8 4 1.8-4 1.8 4 1.8-4 1.8 4 1.8-4 1.8 4 1.8L8 18H0z"/></svg>',
    SA: '<svg viewBox="0 0 30 20" preserveAspectRatio="none"><path fill="#006c35" d="M0 0h30v20H0z"/><path fill="#fff" d="M8 7h14v1.4H8zM8 9.6h14v.8H8zM9 13.4h12v.8H9z"/></svg>',
    HU: '<svg viewBox="0 0 3 2" preserveAspectRatio="none"><path fill="#cd2a3e" d="M0 0h3v.67H0z"/><path fill="#fff" d="M0 .67h3v.66H0z"/><path fill="#436f4d" d="M0 1.33h3V2H0z"/></svg>',
    BE: '<svg viewBox="0 0 3 2" preserveAspectRatio="none"><path fill="#000" d="M0 0h1v2H0z"/><path fill="#fdda24" d="M1 0h1v2H1z"/><path fill="#ef3340" d="M2 0h1v2H2z"/></svg>',
    NL: '<svg viewBox="0 0 3 2" preserveAspectRatio="none"><path fill="#ae1c28" d="M0 0h3v.67H0z"/><path fill="#fff" d="M0 .67h3v.66H0z"/><path fill="#21468b" d="M0 1.33h3V2H0z"/></svg>',
    AZ: '<svg viewBox="0 0 30 15" preserveAspectRatio="none"><path fill="#00b5e2" d="M0 0h30v5H0z"/><path fill="#ef3340" d="M0 5h30v5H0z"/><path fill="#509e2f" d="M0 10h30v5H0z"/><circle cx="14.2" cy="7.5" r="2.1" fill="#fff"/><circle cx="14.8" cy="7.5" r="1.7" fill="#ef3340"/><circle cx="17.2" cy="7.5" r=".8" fill="#fff"/></svg>',
    BR: '<svg viewBox="0 0 20 14" preserveAspectRatio="none"><path fill="#009c3b" d="M0 0h20v14H0z"/><path fill="#ffdf00" d="M10 1.7L18.3 7 10 12.3 1.7 7z"/><circle cx="10" cy="7" r="3.1" fill="#002776"/><path d="M7 6.3c2-.6 4.3-.4 6 .7" stroke="#fff" stroke-width=".5" fill="none"/></svg>',
    DE: '<svg viewBox="0 0 5 3" preserveAspectRatio="none"><path d="M0 0h5v1H0z"/><path fill="#dd0000" d="M0 1h5v1H0z"/><path fill="#ffce00" d="M0 2h5v1H0z"/></svg>',
    US: `<svg viewBox="0 0 38 20" preserveAspectRatio="none"><path fill="#b22234" d="M0 0h38v20H0z"/><path stroke="#fff" stroke-width="1.54" d="M0 2.3h38M0 5.4h38M0 8.5h38M0 11.5h38M0 14.6h38M0 17.7h38"/><path fill="#3c3b6e" d="M0 0h15.2v10.8H0z"/><g fill="#fff">${[2, 5, 8, 11].map(y => [2, 5, 8, 11, 13.5].map(x => `<circle cx="${x + (y % 2 ? 0 : 1.2) - 0.5}" cy="${y * 0.82 + 0.8}" r=".6"/>`).join('')).join('')}</g></svg>`,
  };
  const flag = code => `<span class="flg">${FLAGS[code] || `<em>${esc(code)}</em>`}</span>`;
  // what the menus draw and list of a circuit (one of the default circuits has a light copy, js/default-maps.js)
  const peek = id => (F1.Premade && F1.Premade[id]) || F1.Race.getTrack(id);
  // the name of a kind of place before the first of its circuits in a row of them (a grid has none: .kd in the styles)
  function kindMark(row, d, before) {
    const k = F1.Tracks.kindName(d) || 'Your own';
    if (!before || k !== (F1.Tracks.kindName(before) || 'Your own')) row.appendChild(h('div', 'kd', k));
  }
  // a circuit of the player's own from the generator: not one of the default ones, which are generated maps too
  const isGen = id => /^gen2?-/.test(id || '') && !F1.Tracks.isDefault(id);
  // the player's best lap on a circuit in what the menus are set to: a time trial or a race, and its handling
  function bestFor(id) {
    const { flow } = F1.Game;
    return F1.Game.bestLap(id, flow.mode, flow.kind === 'tt');
  }
  const statCells = (tr, best) => `<div><b>${(tr.L / 1000).toFixed(3)}<small>KM</small></b><span>Circuit length</span></div><div><b>${tr.apexes.length}</b><span>Corners</span></div><div><b>${tr.drs.length}</b><span>Overtake zones</span></div><div><b>${best ? U.fmtTime(best) : 'NO TIME'}</b><span>Your best</span></div>`;

  // the first time only: what kind of driver is this? Each answer sets up the game and starts a race
  S.welcome = () => {
    const el = h('div', 'wk');
    const wrap = h('div', 'wk-body stage');
    wrap.innerHTML = '<h1 class="pg-t">Welcome. How do you like to race?</h1>';
    const cards = h('div', 'cards wl');
    const mk = (title, tag, text, list, kind) => {
      const c = h('div', 'card', `<h3>${title}</h3><div class="tag">${tag}</div><p>${text}</p><ul>${list.map(x => `<li>${x}</li>`).join('')}</ul>`);
      cards.appendChild(c);
      return { el: c, activate: () => F1.Game.welcome(kind) };
    };
    const items = [
      mk('New driver', 'First time racing', 'The car brakes for you and helps with steering. All you do is enjoy it.', ['Brake and steering help', 'Beginner rivals who match your pace', 'Rewind any mistake'], 'new'),
      mk('Racer', 'I play racing games', 'Arcade handling against a real field, with a braking guide and a few rewinds.', ['Rookie rivals', 'No wear, no pit stops', 'Five flashbacks a race'], 'fan'),
      mk('Sim driver', 'Give me all of it', 'The full simulation: tyres, hybrid battery, damage, strategy and penalties.', ['Pro rivals', 'Pit strategy and tyre wear', 'Full damage'], 'sim'),
    ];
    wrap.appendChild(cards);
    const skip = h('div', 'mi wl-skip', 'SKIP<small>Go to the main menu and set things up yourself</small>');
    wrap.appendChild(skip);
    items.push({ el: skip, activate: () => { F1.Game.welcome(null); go('main'); } });
    el.appendChild(wrap);
    el.appendChild(foot([['&#8592;&#8594;', 'Select'], ['ENTER', 'Start']]));
    return { el, nav: 'h', items, focus: 0, backLabel: 'SKIP', back: () => { F1.Game.welcome(null); go('main'); } };
  };

  // ---------- driver profile ----------
  S.profile = o => {
    const el = h('div');
    const wrap = h('div', 'menu-wrap stage pf');
    const P = F1.Profile.get(), T = F1.Profile.TROPHIES, won = T.filter(t => P.trophies[t[0]]).length;
    wrap.innerHTML = `<div class="crumbs">YOUR RECORD</div><div class="h1">DRIVER PROFILE</div>`;
    const stat = (v, l) => `<div><b>${v}</b><span>${l}</span></div>`;
    const top = h('div', 'pf-stats', stat(P.races, 'Races') + stat(P.wins, 'Wins') + stat(P.podiums, 'Podiums') + stat(P.fastest, 'Fastest laps') + stat(P.laps, 'Laps') + stat(Math.round(P.km).toLocaleString(), 'Km driven') + stat(won + ' / ' + T.length, 'Trophies'));
    wrap.appendChild(top);
    const two = h('div', 'pf-two');
    // (in the order of the table's columns)
    const lapsOn = id => [false, true].flatMap(trial => ['arcade', 'sim'].map(mode => F1.Game.bestLap(id, mode, trial)));
    // (the circuits offered, then any the game has dropped where the player has a record)
    const dropped = F1.Tracks.DEFS.concat(F1.Tracks.REAL).filter(d => F1.Tracks.isOld(d.id) && (P.tracks[d.id] || lapsOn(d.id).some(Boolean)));
    const rows = F1.Tracks.list().concat(dropped).map(d => {
      const r = P.tracks[d.id] || {}, laps = lapsOn(d.id).map(t => `<td>${t ? U.fmtTime(t) : '-'}</td>`).join('');
      return `<tr><td>${esc(d.name)}</td><td>${r.races || 0}</td><td>${r.best ? 'P' + r.best : '-'}</td>${laps}</tr>`;
    }).join('');
    const tbl = h('div', 'pf-tbl', `<table class="res laps"><tr><th>CIRCUIT</th><th>RACES</th><th>BEST</th><th>ARCADE LAP</th><th>SIM LAP</th><th>ARCADE TRIAL</th><th>SIM TRIAL</th></tr>${rows}</table>`);
    const tro = h('div', 'pf-tro', T.map(t => `<div class="${P.trophies[t[0]] ? 'got' : ''}"><b>${t[1]}</b><span>${t[2]}</span></div>`).join(''));
    two.appendChild(tbl); two.appendChild(tro);
    wrap.appendChild(two);
    const back = h('div', 'btn nar', '<span>BACK</span><span class="arrow">&#8592;</span>');
    wrap.appendChild(back);
    el.appendChild(wrap);
    const doBack = () => go(o.back || 'main');
    const onKey = c => {
      const d = c === 'ArrowUp' || c === 'KeyW' ? -60 : c === 'ArrowDown' || c === 'KeyS' ? 60 : 0;
      if (!d) return false;
      tbl.scrollBy(0, d); tro.scrollBy(0, d);
      return true;
    };
    return { el, items: [{ el: back, activate: doBack }], back: doBack, top: true, page: true, onKey };
  };

  S.mode = () => {
    const el = h('div', 'wk');
    const flow = F1.Game.flow;
    el.appendChild(header('mode'));
    const wrap = h('div', 'wk-body stage');
    wrap.innerHTML = `<h1 class="pg-t">Choose your drive</h1>`;
    const cards = h('div', 'cards');
    const a = h('div', 'card', `<h3>Arcade</h3><div class="tag">Pick up and play</div>
      <div class="keys-big"><span>W</span><span>A</span><span>S</span><span>D</span></div>
      <p>${compact() ? 'Steer, gas and brake are all you need.' : 'Everything you need is on four keys.'} The car shifts itself, catches slides and forgives the odd mistake.</p>
      <ul><li>Automatic gears, traction and stability help</li><li>Extra grip, no tyre wear</li><li>Full racing line with braking cues</li><li>No damage, pit stops or penalties</li></ul>`);
    const b = h('div', 'card', `<h3>Simulation</h3><div class="tag">For the purist</div>
      <div class="keys-big"><span>W</span><span>A</span><span>S</span><span>D</span><span class="wide">SPACE</span><span>P</span></div>
      <p>The full model: suspension and ground-effect aero, slip-based tyres with temperature, pressure and wear, the 2026 hybrid power unit, Overtake mode, fuel load, soft-body damage, track limits and pit strategy.</p>
      <ul><li>Optional manual gears, ABS and traction control</li><li>Soft, medium and hard compounds</li><li>Strikes and time penalties</li><li>Pit stops with the box autopilot</li></ul>`);
    cards.appendChild(a); cards.appendChild(b);
    wrap.appendChild(cards);
    el.appendChild(wrap);
    el.appendChild(foot([['&#8592;&#8594;', 'Select'], ['ENTER', 'Confirm'], ['ESC', 'Back']]));
    const pick = m => () => { F1.Game.flow.mode = m; go(flow.career ? 'setup' : flow.kind === 'champ' ? 'team' : 'track'); };
    return { el, nav: 'h', items: [{ el: a, activate: pick('arcade') }, { el: b, activate: pick('sim') }], focus: flow.mode === 'sim' ? 1 : 0, back: () => go('main') };
  };

  // Circuit select: the circuit in focus fills the screen (the live background moves there),
  // its card reads over it on the left, its map on the right, and the calendar runs along the
  // bottom as a strip of round cards.
  S.track = () => {
    const el = h('div', 'wk');
    const flow = F1.Game.flow;
    el.appendChild(header('track'));
    const wrap = h('div', 'wk-body trk stage');
    wrap.innerHTML = `<div class="trk-info"><h1 class="trk-name"></h1><div class="trk-meta"></div><p class="trk-blurb"></p><div class="trk-stats"></div></div>
      <div class="trk-map"><canvas></canvas><div class="trk-legend"><span class="s1">Sector 1</span><span class="s2">Sector 2</span><span class="s3">Sector 3</span><span class="ot">Overtake</span></div></div>`;
    const cv = wrap.querySelector('.trk-map canvas');
    const rail = h('div', 'rail stage');
    const tiles = [];
    const tile = (top, name, sub, cls) => {
      const e = h('div', 'tile' + (cls ? ' ' + cls : ''), `<div class="tl-top">${top}</div><canvas></canvas><div class="tl-nm">${esc(name)}</div><div class="tl-sub">${esc(sub)}</div>`);
      rail.appendChild(e); tiles.push(e);
      return e;
    };
    const setInfo = (name, meta, blurb, stats) => {
      wrap.querySelector('.trk-name').textContent = name;
      wrap.querySelector('.trk-meta').innerHTML = meta;
      wrap.querySelector('.trk-blurb').textContent = blurb;
      wrap.querySelector('.trk-stats').innerHTML = stats;
      Skin.part('trackinfo', wrap, { name, blurb });
    };
    // (the default circuits by kind of place, js/defaults.js, drawn from their light copies, js/default-maps.js; then the
    // player's own imported ones)
    const ALL = F1.Tracks.list(), nOurs = F1.Tracks.CIRCUITS.length;
    const items = ALL.map((d, k) => {
      kindMark(rail, d, ALL[k - 1]);
      const e = tile(`${flag(d.flag)}<span>${String(k + 1).padStart(2, '0')}</span>`, d.name, (F1.Tracks.kindName(d) || d.country).toUpperCase());
      return {
        el: e,
        onFocus: () => {
          const tr = peek(d.id);
          setInfo(d.name, `${flag(d.flag)}<span>${esc(d.country.toUpperCase())}</span><span class="dot"></span><span>${d.imported ? 'IMPORTED TRACK' : `${F1.Tracks.kindName(d).toUpperCase()}</span><span class="dot nof"></span><span class="nof">CIRCUIT ${k + 1} OF ${nOurs}`}</span>`, d.blurb, statCells(tr, bestFor(d.id)));
          requestAnimationFrame(() => drawTrackMap(cv, tr, { corners: true, w: 6, pad: 30 }));
        },
        activate: () => { flow.track = d.id; go(flow.kind === 'spectate' ? 'setup' : 'team'); },
      };
    });
    // procedural circuits: a new layout from any seed
    {
      const e = tile('<span class="flg gen"><em>GEN</em></span><span>ANY SEED</span>', 'Procedural Circuit', genMaps().length ? genMaps().length + ' SAVED' : 'A NEW LAYOUT', 'gen');
      items.push({
        el: e,
        onFocus: () => {
          setInfo('Procedural Circuit', '<span>CIRCUIT GENERATOR</span><span class="dot"></span><span>ANY SEED, A NEW LAYOUT</span>',
            'Roll a brand-new Grand Prix layout from a seed: parkland, street or modern venues, each checked for room, run-off, a real start straight and a mix of slow and fast corners. The same seed always builds the same circuit, so seeds can be shared.', '');
          const tr = F1.Race.getTrack('gen-' + (flow.genSeed || 1));
          requestAnimationFrame(() => drawTrackMap(cv, tr, { mono: true, w: 5, pad: 30 }));
        },
        activate: () => go('gen'),
      });
    }
    // a track of the player's own (js/acimport.js; a theme knows this card by imp)
    if (F1.ACImport) {
      const n = F1.ACImport.list().length, e = tile('<span class="flg"><em>ZIP</em></span><span>YOUR OWN</span>', 'Import a Track', n ? n + ' IMPORTED' : 'ZIP OR FOLDER', 'gen imp');
      items.push({
        el: e, imp: true,
        onFocus: () => {
          setInfo('Import a Track', '<span>YOUR OWN TRACKS</span><span class="dot"></span><span>ZIP OR FOLDER</span>',
            'Bring in a track from your own copy of Assetto Corsa, as a ZIP or a folder, and race on it here. It is read and saved on this computer only.', '');
          cv.getContext('2d').clearRect(0, 0, cv.width, cv.height);
        },
        activate: () => { if (AX.step === 'done' || AX.step === 'error') Object.assign(AX, { step: 'pick', msg: '' }); go('acImport'); }, // (an import still running is shown as it stands)
      });
    }
    // the small maps on the cards, one per frame so opening the screen does not stall
    ALL.forEach((d, k) => setTimeout(() => {
      const c = tiles[k].querySelector('canvas');
      if (c.isConnected) drawTrackMap(c, peek(d.id), { mono: true, w: 2.4, pad: 8, bare: true });
    }, 60 + k * 50));
    setTimeout(() => { const c = tiles[ALL.length].querySelector('canvas'); if (c.isConnected) drawTrackMap(c, F1.Race.getTrack('gen-' + (flow.genSeed || 1)), { mono: true, w: 2.4, pad: 8, bare: true }); }, 400);
    el.appendChild(wrap);
    el.appendChild(rail);
    el.appendChild(foot([['&#8592;&#8594;', 'Circuit'], ['ENTER', 'Confirm'], ['ESC', 'Back']]));
    const gi = isGen(flow.track) ? ALL.length : -1;
    const idx = gi >= 0 ? gi : Math.max(0, ALL.findIndex(d => d.id === flow.track));
    const onKey = c => {
      if (c === 'ArrowUp' || c === 'KeyW') { setFocus(UI.focus - 1); return true; }
      if (c === 'ArrowDown' || c === 'KeyS') { setFocus(UI.focus + 1); return true; }
      return false;
    };
    return { el, items, nav: 'h', onKey, focus: idx, back: () => go('mode') };
  };

  // ---------- circuit generator ----------
  // (the places, their options and what a choice makes: js/genmenu.js, plain data; this screen draws them)
  const esc = U.esc;
  // Saved circuits keep their seed and candidate (the id rebuilds the circuit) and a small outline,
  // so the list can draw them without building anything.
  const GEN_MAX = 48;
  const lsGet = (k, d) => { try { const v = JSON.parse(localStorage.getItem(k)); return v == null ? d : v; } catch (e) { return d; } };
  const lsSet = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch (e) { return false; } };
  // (what a record lacks, or has damaged, is filled in, so that no list that shows it breaks. The themes read them here too)
  const genKept = k => { const a = lsGet(k, []); return Array.isArray(a) ? a.filter(m => m && typeof m.id === 'string' && Array.isArray(m.pts) && m.pts.length > 5).map(m => Object.assign(m, { name: typeof m.name === 'string' && m.name ? m.name : 'Saved circuit', km: +m.km || 0, corners: m.corners | 0, seed: m.seed == null ? '' : m.seed })) : []; };
  const genMaps = () => genKept('slip_maps'), genRecent = () => genKept('slip_gen_recent');
  const publishNames = () => { F1.MapNames = {}; for (const m of genMaps()) F1.MapNames[m.id] = m.name; };
  publishNames();
  function genOutline(tr) {
    let a = 1e9, b = 1e9, c = -1e9, d = -1e9;
    for (let i = 0; i < tr.N; i++) { a = Math.min(a, tr.x[i]); b = Math.min(b, tr.y[i]); c = Math.max(c, tr.x[i]); d = Math.max(d, tr.y[i]); }
    const k = 999 / Math.max(c - a, d - b, 1), pts = [];
    for (let q = 0; q < 96; q++) { const i = Math.floor(q / 96 * tr.N); pts.push(Math.round((tr.x[i] - a) * k), Math.round((tr.y[i] - b) * k)); }
    return pts;
  }
  const genRecord = (def, tr, style, seed) => ({ id: def.id, style, seed, name: def.name, pts: genOutline(tr), km: tr.L / 1000, corners: tr.apexes.length, at: Date.now() });
  function genSave(def, tr, style, seed) {
    const r = genRecord(def, tr, style, seed), list = genMaps().filter(m => m.id !== r.id);
    list.unshift(r); lsSet('slip_maps', list.slice(0, GEN_MAX)); publishNames();
    return r;
  }
  function genRemember(def, tr, style, seed) {
    const list = genRecent().filter(m => m.id !== def.id);
    list.unshift(genRecord(def, tr, style, seed)); lsSet('slip_gen_recent', list.slice(0, 8));
  }
  function genSetName(id, name) {
    const list = genMaps(), m = list.find(x => x.id === id);
    if (!m) return;
    m.name = name; lsSet('slip_maps', list); publishNames();
    F1.Race.renameTrack(id, name);
  }
  function genDelete(id) { lsSet('slip_maps', genMaps().filter(m => m.id !== id)); publishNames(); }
  function genThumb(cv, pts) {
    const dpr = Math.min(2, window.devicePixelRatio || 1), W = cv.clientWidth || 160, H = cv.clientHeight || 90;
    cv.width = W * dpr; cv.height = H * dpr;
    const g = cv.getContext('2d'), pad = 10, k = Math.min((W - pad * 2) / 999, (H - pad * 2) / 999);
    let mx = 0, my = 0; for (let i = 0; i < pts.length; i += 2) { mx = Math.max(mx, pts[i]); my = Math.max(my, pts[i + 1]); }
    const ox = (W - mx * k) / 2, oy = (H - my * k) / 2;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.beginPath();
    for (let i = 0; i < pts.length; i += 2) { const x = ox + pts[i] * k, y = oy + pts[i + 1] * k; if (i) g.lineTo(x, y); else g.moveTo(x, y); }
    g.closePath(); g.lineJoin = 'round'; g.lineWidth = 2.2;
    const L = Skin.draw('thumb', { line: '#fff', start: '#e10600' });
    g.strokeStyle = L.line; g.stroke();
    g.fillStyle = L.start; g.beginPath(); g.arc(ox + pts[0] * k, oy + pts[1] * k, 3.4, 0, 6.283); g.fill();
  }
  // the picture on a choice of place: its ground, a word of what stands there, and one lap of such a map
  function genPlacePic(cv, p) {
    const dpr = Math.min(2, window.devicePixelRatio || 1), W = cv.clientWidth || 72, H = cv.clientHeight || 46, B = p.back, A = p.art || [180, 700, 90, 420, 260, 220, 520, 330, 760, 160, 930, 380, 700, 520, 820, 760, 480, 640];
    cv.width = W * dpr; cv.height = H * dpr;
    const g = cv.getContext('2d'), rnd = U.rng(p.id.length * 97 + p.id.charCodeAt(0)), pad = 7;
    let mx = 0, my = 0; for (let i = 0; i < A.length; i += 2) { mx = Math.max(mx, A[i]); my = Math.max(my, A[i + 1]); }
    const k = Math.min((W - pad * 2) / mx, (H - pad * 2) / my), ox = (W - mx * k) / 2, oy = (H - my * k) / 2;
    const lap = () => { g.beginPath(); for (let i = 0; i < A.length; i += 2) g[i ? 'lineTo' : 'moveTo'](ox + A[i] * k, oy + A[i + 1] * k); g.closePath(); };
    g.setTransform(dpr, 0, 0, dpr, 0, 0); g.lineJoin = 'round';
    g.fillStyle = B.water === 'round' ? '#2f5f7a' : B.ground; g.fillRect(0, 0, W, H);
    if (B.water === 'round') { lap(); g.strokeStyle = g.fillStyle = B.ground; g.lineWidth = 11; g.stroke(); g.fill(); }
    if (B.water === 'side') { g.fillStyle = '#2f5f7a'; g.beginPath(); g.moveTo(0, H); g.lineTo(0, H * 0.86); for (let x = 0; x <= W; x += 6) g.lineTo(x, H * (0.84 + 0.05 * Math.sin(x * 0.16))); g.lineTo(W, H); g.fill(); }
    const many = (n, fn) => { for (let i = 0; i < n; i++) fn(rnd() * W, rnd() * H * (B.water === 'side' ? 0.8 : 1)); };
    if (B.rest === 'trees' || B.rest === 'forest') { g.fillStyle = 'rgba(12,26,10,.5)'; many(B.rest === 'forest' ? 90 : 26, (x, y) => { g.beginPath(); g.arc(x, y, 1.7, 0, 6.3); g.fill(); }); }
    if (B.rest === 'houses' || B.rest === 'towers') many(46, (x, y) => { g.fillStyle = B.rest === 'towers' ? (rnd() < 0.3 ? 'rgba(255,196,110,.5)' : 'rgba(255,255,255,.13)') : 'rgba(255,236,205,.2)'; g.fillRect(Math.round(x / 6) * 6, Math.round(y / 6) * 6, 4, 4); });
    if (B.rest === 'mix') ['#3d5a31', '#8a7350', '#2f5f7a', '#4a5240', '#2a2433', '#93845b'].forEach((c, i) => { g.fillStyle = c; g.beginPath(); const x = (i - 0.5) * W / 5.2; g.moveTo(x + 9, 0); g.lineTo(x + 9 + W / 5.2 + 1, 0); g.lineTo(x - 9 + W / 5.2 + 1, H); g.lineTo(x - 9, H); g.fill(); });
    if (B.rest === 'peaks') { g.fillStyle = 'rgba(255,255,255,.13)'; many(9, (x, y) => { g.beginPath(); g.moveTo(x - 8, y + 5); g.lineTo(x, y - 6); g.lineTo(x + 8, y + 5); g.fill(); }); }
    if (B.rest === 'runways') { g.strokeStyle = 'rgba(210,210,205,.35)'; g.lineWidth = 5; for (const q of [[0.05, 0.9, 0.95, 0.2], [0.2, 0.05, 0.75, 0.98]]) { g.beginPath(); g.moveTo(q[0] * W, q[1] * H); g.lineTo(q[2] * W, q[3] * H); g.stroke(); } }
    lap(); g.lineWidth = 4; g.strokeStyle = 'rgba(0,0,0,.45)'; g.stroke(); g.lineWidth = 2; g.strokeStyle = '#fff'; g.stroke();
  }
  // a name edited where it is shown; Enter keeps it, Esc goes back
  function genRename(host, value, done) {
    const inp = document.createElement('input');
    inp.className = 'gx-name'; inp.maxLength = 28; inp.value = value; inp.setAttribute('aria-label', 'Circuit name');
    host.textContent = ''; host.appendChild(inp);
    let over = false;
    const end = keep => {
      if (over) return; over = true; editing = null;
      const v = inp.value.replace(/\s+/g, ' ').trim();
      inp.remove();
      setTimeout(() => done(keep && v ? v : value), 0); // (after this key, or it reaches the menu too)
    };
    inp.addEventListener('keydown', e => { if (e.key === 'Enter') end(true); else if (e.key === 'Escape') end(false); });
    inp.addEventListener('blur', () => { if (inp.isConnected) end(true); });
    inp.addEventListener('click', e => e.stopPropagation());
    editing = end;
    setTimeout(() => { inp.focus(); inp.select(); }, 30); // (after this key, or it types itself into the box)
  }
  const genCount = () => genMaps().length;
  function genTabs(el) { const t = el.querySelector('.gx-n'); if (t) t.textContent = genCount(); }
  function genHead(cur) {
    const e = h('div', 'gx-head', `<h1 class="pg-t">Circuit generator</h1><div class="gx-tabs" role="tablist"><button role="tab" class="${cur === 'create' ? 'sel' : ''}" data-to="gen">Create</button><button role="tab" class="${cur === 'saved' ? 'sel' : ''}" data-to="genSaved">Saved <i class="gx-n">${genCount()}</i></button></div>`);
    e.querySelectorAll('button').forEach(b => b.addEventListener('click', () => { if (b.classList.contains('sel')) return; Audio.ui.select(); if (UI.cur && UI.cur.el) UI.cur.el.dispatchEvent(new Event('gx-tab')); go(b.dataset.to); }));
    return e;
  }
  const PAD_GEN = details => ({ TAB: 'VIEW', [details ? 'L' : 'R']: 'X', F: 'Y', E: 'RB' }), PAD_KEPT = { TAB: 'VIEW', N: 'X', X: 'Y', T: 'START' };
  S.gen = ({ focus: focusAt } = {}) => {
    const el = h('div', 'wk gx');
    const wrap = h('div', 'wk-body stage');
    const flow = F1.Game.flow, M = F1.GenMenu, places = M.places(), details = !!flow.genDetails;
    M.begin(flow);
    el.appendChild(header('track'));
    wrap.appendChild(genHead('create'));
    const split = h('div', 'gx-split');
    const rail = h('div', 'gx-rail' + (details ? ' gx-more' : ''));
    const stage = h('div', 'detail gx-stage');
    stage.innerHTML = `<div class="gx-top"><div><h2></h2><div class="country"></div></div><div class="gen-ai"><i></i><span></span></div></div>
      <div class="gx-map"><canvas></canvas><div class="gx-load"><svg viewBox="0 0 200 120" aria-hidden="true"><path pathLength="100" d="M30 86C14 62 26 26 62 24c26-2 34 18 58 14 22-4 44 2 50 26 5 22-16 36-40 32-28-5-44-2-68 2-22 4-48 2-62-12z"/></svg></div></div>
      <div class="stats"></div>`;
    const cv = stage.querySelector('canvas'), aiEl = stage.querySelector('.gen-ai'), map = stage.querySelector('.gx-map');
    const nameEl = stage.querySelector('h2'), subEl = stage.querySelector('.country'), statsEl = stage.querySelector('.stats');
    // the kinds of place: one choice each, a new map as soon as one is taken
    const kinds = [{ id: 'any', name: 'Anywhere', about: 'Any place, any lap: the quickest way to a new map.', back: { ground: '#33333f', rest: 'mix' } }].concat(places);
    const kindOf = () => (flow.genAny ? 'any' : flow.genStyle);
    const styleEls = details ? [] : kinds.map(p => {
      const e = h('div', 'gx-style gx-pic', `<canvas></canvas><b>${p.name}</b><small>${p.about}</small>`);
      rail.appendChild(e);
      requestAnimationFrame(() => { const c = e.querySelector('canvas'); if (c && c.isConnected) genPlacePic(c, p); });
      return e;
    });
    const about = details ? null : h('div', 'gx-about');
    if (about) rail.appendChild(about);
    const tell = id => { if (about) about.textContent = kinds.find(p => p.id === id).about; };
    // in detail: the place's own options, each left to the seed (Auto) or set by the player, who can also hold
    // what the seed chose and roll the rest again
    const opts = [];
    if (details) {
      const name = id => kinds.find(p => p.id === id).name.toUpperCase();
      const w = optRow('Place', '', kinds.map(p => p.id), kindOf, id => { M.pick(flow, id); leave(); go('gen', { focus: 0 }); }, name);
      rail.appendChild(w.el); opts.push(w);
      M.rows(flow).forEach(q => {
        const row = () => M.rows(flow).find(x => x.key === q.key);
        const o = optRow(q.name, q.note, [-1].concat(q.values.map((v, i) => i)), () => { const x = row(); return x.set ? x.value : -1; }, v => { M.set(flow, q.key, v < 0 ? null : v); show(); },
          v => { const x = row(); return v >= 0 ? q.values[v].toUpperCase() : x.value == null ? 'AUTO' : 'AUTO: ' + q.values[x.value].toUpperCase(); });
        const b = h('button', 'gx-lock', '<i></i>');
        b.type = 'button'; b.tabIndex = -1;
        o.el.appendChild(b); rail.appendChild(o.el);
        o.held = () => { const on = row().set; b.classList.toggle('on', on); b.setAttribute('aria-pressed', on); b.title = on ? `${q.name} is held. Let the seed choose` : `Hold ${q.name.toLowerCase()} while the seed changes`; b.setAttribute('aria-label', b.title); };
        o.hold = () => { M.lock(flow, q.key); Audio.ui.tick(); show(); };
        b.addEventListener('click', e => { e.stopPropagation(); if (here()) { setFocus(items.indexOf(o)); o.hold(); } });
        opts.push(o);
      });
    }
    const li = (flag, name, sub, key, cls) => h('div', 'li' + (cls ? ' ' + cls : ''), `<span class="flag">${flag}</span><span><div class="nm">${name}</div><div class="sub">${sub}</div></span><span class="sub">${compact() ? '' : key}</span>`);
    const more = li('SET', details ? 'Back to Places' : 'Set the Details', details ? 'WHAT YOU SET STAYS SET' : 'LENGTH, CORNERS AND MORE', 'E');
    const free = details ? li('AUTO', 'All to Auto', 'LEAVE EVERYTHING TO THE SEED', '') : null;
    const seedRow = h('div', 'gx-seed', `<span class="ar-l" role="button" aria-label="Previous seed"></span><label>Seed<input type="text" inputmode="numeric" maxlength="6" autocomplete="off"></label><span class="ar-r" role="button" aria-label="Next seed"></span>`);
    const seedIn = seedRow.querySelector('input');
    // the id says everything about a map: whoever types or pastes it gets the same one
    const idRow = h('div', 'gx-id', `<label>Map id<input type="text" autocomplete="off" autocapitalize="off" spellcheck="false" aria-label="Map id: type or paste one"></label><button type="button" tabindex="-1">Copy</button>`);
    const idIn = idRow.querySelector('input'), idCopy = idRow.querySelector('button');
    // (a long id is written smaller rather than cut: the last figures tell two maps apart)
    const fitId = () => { idIn.style.fontSize = ''; const w = idIn.clientWidth, need = idIn.scrollWidth, cs = getComputedStyle(idIn), pad = (parseFloat(cs.paddingLeft) || 0) + (parseFloat(cs.paddingRight) || 0); if (w > pad && need > w) idIn.style.fontSize = Math.max(10.5, parseFloat(cs.fontSize) * (w - pad) / (need - pad) * 0.985).toFixed(2) + 'px'; };
    if (window.ResizeObserver) new ResizeObserver(fitId).observe(idIn);
    const roll = li('NEW', 'New Circuit', '', 'R');
    const save = li('KEEP', '', '', 'F');
    const race = li('GO', 'Race This Circuit', '', '', 'gx-go');
    const train = li('AI', 'Train AI', 'DEEP TRAINING LAB', '');
    [more, free, seedRow, idRow, roll, save, train, race].forEach(x => x && rail.appendChild(x));
    const recent = h('div', 'gx-recent');
    let settle = null, soon = null, shown = null, job = 0, typed = 0, naming = false;
    const here = () => UI.cur && UI.cur.el === el;
    const aiStatus = () => {
      if (!shown) { aiEl.className = 'gen-ai'; aiEl.querySelector('span').textContent = ''; return; }
      const st = F1.LearnJob.status(shown), dj = F1.LearnJob.deepOf(shown), di = F1.LearnJob.deepInfo(shown);
      if (dj && dj.state === 'running') { aiEl.className = 'gen-ai running'; aiEl.style.setProperty('--p', dj.p || 0); aiEl.querySelector('span').textContent = `AI TRAINING DEEPLY  ${Math.round(dj.p * 100)}%`; return; }
      aiEl.className = 'gen-ai ' + st.state;
      aiEl.style.setProperty('--p', st.p || 0);
      aiEl.querySelector('span').textContent =
        st.state === 'done' ? (di && !di.partial && !di.none ? 'AI FULLY TRAINED ON THIS CIRCUIT' : 'AI DRIVERS KNOW THIS CIRCUIT')
          : st.state === 'running' ? `AI LEARNING ${st.stage === 'net' ? 'THE RACING LINE (NETWORK START)' : st.stage === 'line' ? 'THE RACING LINE' : 'THE LIMITS'}  ${Math.round(st.p * 100)}%`
            : st.state === 'failed' ? 'AI LEARNING FAILED: THEY WILL DRIVE IT CAUTIOUSLY'
              : 'AI DRIVERS WILL LEARN THIS CIRCUIT';
    };
    const offAI = F1.LearnJob.onChange(() => { if (here()) aiStatus(); });
    const saved = () => shown && genMaps().find(m => m.id === shown);
    let noRoom = false;
    const buttons = () => {
      const s = saved(), kept = M.rows(flow).filter(q => q.set).length;
      save.querySelector('.nm').textContent = s ? 'Rename Circuit' : 'Save Circuit';
      save.querySelector('.sub').textContent = s ? 'IN YOUR SAVED CIRCUITS' : noRoom ? 'THE BROWSER HAS NO ROOM TO KEEP IT' : 'KEEP IT AND NAME IT';
      save.classList.toggle('off', !shown); race.classList.toggle('off', !shown); train.classList.toggle('off', !shown); idCopy.disabled = !shown;
      race.querySelector('.sub').textContent = shown ? 'CHOOSE A TEAM NEXT' : 'STILL BUILDING';
      roll.querySelector('.sub').textContent = kept ? `A NEW SEED, ${kept} ${kept === 1 ? 'CHOICE' : 'CHOICES'} HELD` : flow.genAny ? 'ANY PLACE, ANY SEED' : 'RANDOM SEED';
      if (free) free.classList.toggle('off', !kept);
      styleEls.forEach((e, k) => { e.classList.toggle('sel', kinds[k].id === kindOf()); e.classList.toggle('at', kinds[k].id === flow.genStyle); });
      tell(kindOf());
      opts.forEach(o => { o.render(); if (o.held) o.held(); });
      if (document.activeElement !== seedIn) seedIn.value = String(flow.genSeed);
      if (document.activeElement !== idIn) { idIn.value = shown || ''; fitId(); }
    };
    const recentEls = () => {
      const list = genRecent().filter(m => m.id !== shown).slice(0, 6);
      recent.innerHTML = ''; recent.hidden = !list.length;
      list.forEach(m => {
        const e = h('div', 'gx-thumb', `<canvas></canvas><span>${esc(m.name)}</span>`);
        recent.appendChild(e);
        e.addEventListener('click', () => open(m));
        genThumb(e.querySelector('canvas'), m.pts);
      });
    };
    const paint = def => {
      shown = def.id;
      F1.LearnJob.restore(def.id);
      const tr = F1.Race.getTrack(def.id), hour = M.hourOf(def.id);
      aiStatus(); buttons();
      clearTimeout(settle);
      // start learning and remember it once the player stops flicking through seeds
      settle = setTimeout(() => { if (!here()) return; F1.LearnJob.start(def.id); genRemember(def, tr, flow.genStyle, flow.genSeed); recentEls(); }, 700);
      flow.track = def.id;
      map.classList.remove('busy');
      nameEl.textContent = def.name;
      subEl.textContent = `${def.country}  /  ${M.label(flow.genStyle, def.id)}  /  SEED ${flow.genSeed}${hour != null && (hour >= 20 || hour < 5) ? '  /  NIGHT RACE' : ''}`.toUpperCase();
      const best = bestFor(def.id);
      statsEl.innerHTML = `<div><b>${(tr.L / 1000).toFixed(3)} km</b><span>LENGTH</span></div><div><b>${tr.apexes.length}</b><span>CORNERS</span></div><div><b>${tr.drs.length}</b><span>OVERTAKE ZONES</span></div><div><b>${best ? U.fmtTime(best) : 'None yet'}</b><span>YOUR BEST LAP</span></div>`;
      requestAnimationFrame(() => drawTrackMap(cv, tr, { corners: true, num: 21 }));
    };
    const fail = (title, text) => { map.classList.remove('busy'); nameEl.textContent = title; statsEl.innerHTML = `<div class="gx-note">${text}</div>`; };
    // A map takes some seconds, its candidates tried on the worker pool in the background; one already built or
    // saved comes straight back. Flicking through seeds or options builds only the one the player stops at.
    function show() {
      const my = ++job, live = () => my === job && here(), id = M.ready(flow);
      clearTimeout(settle); clearTimeout(soon);
      if (id && F1.Race.hasTrack(id)) { M.stop(); paint(F1.Tracks.byId(id)); return; }
      shown = null; flow.track = null;
      if (!id) F1.LearnJob.cancel(); // (the map left behind: its drivers would take the processor from the new one)
      aiStatus(); buttons();
      map.classList.add('busy');
      const what = id ? 'Building it from its id' : flow.genStyle === 'city' ? 'Laying out streets and buildings' : 'Laying a lap into the land';
      nameEl.textContent = 'Building circuit';
      subEl.textContent = `${M.label(flow.genStyle, id)}  /  SEED ${flow.genSeed}`.toUpperCase();
      statsEl.innerHTML = `<div class="gx-note">${what}. This takes a few seconds.</div>`;
      soon = setTimeout(() => {
        M.make(flow, n => { if (live() && !shown) statsEl.firstChild.textContent = `${what}. ${n} ${n === 1 ? 'layout' : 'layouts'} tried.`; }).promise.then(def => { if (live()) paint(def); }).catch(e => {
          if (!live()) return;
          if (id) fail('No circuit for this id', 'This id does not make a circuit in this version of the game.');
          else fail('No circuit for this seed', `No layout passed the checks. ${compact() ? 'Tap New Circuit' : 'Press R'} to try another seed.`);
        });
      }, 180);
    }
    const again = () => { if (details) { leave(); go('gen', { focus: UI.focus }); } else show(); };
    const open = m => { M.hold(flow, m); again(); };
    const setSeed = v => { M.seed(flow, v); show(); };
    const another = () => { const s = flow.genStyle; M.roll(flow); if (s !== flow.genStyle) again(); else show(); };
    const setKind = id => { if (id === kindOf() && id !== 'any') return; M.pick(flow, id); show(); };
    const stepKind = d => { const i = kinds.findIndex(p => p.id === kindOf()); setKind(kinds[(i + d + kinds.length) % kinds.length].id); };
    seedIn.addEventListener('input', () => { seedIn.value = seedIn.value.replace(/\D/g, ''); });
    seedIn.addEventListener('keydown', e => {
      if (e.key === 'Enter') seedIn.blur();
      else if (e.key === 'Escape') { seedIn.value = String(flow.genSeed); seedIn.blur(); }
    });
    seedIn.addEventListener('blur', () => { const v = +seedIn.value; if (v && v !== flow.genSeed) setSeed(v); else seedIn.value = String(flow.genSeed); });
    // an id typed or pasted: taken at once when it reads as one, or on Enter
    const takeId = () => {
      const t = idIn.value.trim(), m = t && t !== shown ? M.read(t) : null;
      idRow.classList.toggle('bad', !!t && t !== shown && !m);
      if (m) { idIn.blur(); open(m); }
      return !!m;
    };
    idIn.addEventListener('focus', () => setTimeout(() => idIn.select(), 0));
    idIn.addEventListener('input', () => { idRow.classList.remove('bad'); fitId(); });
    idIn.addEventListener('paste', () => setTimeout(takeId, 0));
    idIn.addEventListener('keydown', e => {
      if (e.key === 'Enter') { if (!takeId() && !idRow.classList.contains('bad')) idIn.blur(); } else if (e.key === 'Escape') { idIn.value = shown || ''; idIn.blur(); }
    });
    idIn.addEventListener('blur', () => { if (!idRow.classList.contains('bad')) idIn.value = shown || ''; fitId(); });
    idIn.addEventListener('click', e => e.stopPropagation());
    const copyId = () => {
      if (!shown) return;
      const said = ok => { idCopy.textContent = ok ? 'Copied' : 'Press Ctrl C'; setTimeout(() => { idCopy.textContent = 'Copy'; }, 1600); };
      const byHand = () => { idIn.focus(); idIn.select(); let ok = false; try { ok = document.execCommand('copy'); } catch (e) { /* not allowed */ } if (ok) idIn.blur(); said(ok); };
      if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(shown).then(() => said(true), byHand); else byHand();
    };
    idCopy.addEventListener('click', e => { e.stopPropagation(); if (here()) { Audio.ui.select(); copyId(); } });
    const rename = () => {
      if (!shown || naming) return;
      const def = F1.Tracks.byId(shown), tr = F1.Race.getTrack(shown);
      const rec = saved() || genSave(def, tr, flow.genStyle, flow.genSeed);
      noRoom = !saved(); buttons(); genTabs(el);
      if (noRoom) return; // (storage full or closed to the page: nothing was kept, so there is nothing to name)
      naming = true;
      genRename(nameEl, rec.name, name => { naming = false; genSetName(rec.id, name); nameEl.textContent = name; });
    };
    stage.appendChild(recent);
    split.appendChild(rail); split.appendChild(stage);
    wrap.appendChild(split);
    el.appendChild(wrap);
    el.appendChild(foot([['&#8593;&#8595;', 'Select'], ['0-9', 'Seed'], ['R', 'New'], ['F', 'Save'], ['E', details ? 'Places' : 'Details']].concat(details ? [['L', 'Hold']] : [], [['C', 'Copy id'], ['TAB', 'Saved circuits'], ['ENTER', 'Confirm'], ['ESC', 'Back']]), PAD_GEN(details)));
    // (a map being made goes on while only the panel changes)
    const leave = () => { job++; offAI(); clearTimeout(settle); clearTimeout(soon); };
    el.addEventListener('gx-tab', leave);
    const turn = () => { leave(); flow.genDetails = !details; go('gen', { focus: 'more' }); };
    const onKey = code => {
      if (naming) return true;
      const m = /^(?:Digit|Numpad)(\d)$/.exec(code);
      if (m) {
        const now = performance.now(), d = +m[1];
        setSeed(now - typed < 1500 && flow.genSeed < 100000 ? flow.genSeed * 10 + d : d || 1);
        typed = now; Audio.ui.tick();
        return true;
      }
      if (code === 'Backspace' && performance.now() - typed < 1500) { setSeed(Math.floor(flow.genSeed / 10) || 1); typed = performance.now(); return true; }
      if (code === 'KeyR') { another(); Audio.ui.tick(); return true; }
      if (code === 'KeyF') { rename(); return true; }
      if (code === 'KeyE') { Audio.ui.select(); turn(); return true; }
      if (code === 'KeyC') { copyId(); return true; }
      if (code === 'KeyL' && details) { const o = UI.items[UI.focus]; if (o && o.hold) o.hold(); return true; }
      if (code === 'Tab') { leave(); go('genSaved'); return true; }
      return false;
    };
    const raceIt = () => { if (shown) { leave(); go(F1.Game.flow.kind === 'spectate' ? 'setup' : 'team'); } };
    const trainIt = () => { if (shown && F1.TrainLab) F1.TrainLab.open(shown, { onClose: aiStatus }); };
    aiEl.style.cursor = 'pointer'; aiEl.title = 'Open the AI training lab'; aiEl.addEventListener('click', trainIt);
    const items = [
      ...styleEls.map((e, i) => ({ el: e, onFocus: () => tell(kinds[i].id), activate: () => setKind(kinds[i].id), left: () => stepKind(-1), right: () => stepKind(1) })),
      ...opts,
      { el: more, activate: turn },
      ...(free ? [{ el: free, activate: () => { M.clear(flow); show(); } }] : []),
      { el: seedRow, activate: () => seedIn.focus(), left: () => setSeed(flow.genSeed - 1), right: () => setSeed(flow.genSeed + 1) },
      { el: idRow, activate: () => idIn.focus() },
      { el: roll, activate: another },
      { el: save, activate: rename },
      { el: train, activate: trainIt },
      { el: race, activate: raceIt },
    ];
    show(); recentEls();
    return { el, items, onKey, pad: { PadView: 'Tab', PadX: details ? 'KeyL' : 'KeyR', PadY: 'KeyF' }, padNames: PAD_GEN(details), pickable: false, focus: focusAt === 'more' ? items.findIndex(i => i.el === more) : focusAt != null ? focusAt : items.length - 1, primary: { label: 'RACE', fn: raceIt }, back: () => { leave(); M.stop(); go('track'); } };
  };

  // the player's kept circuits
  S.genSaved = () => {
    const el = h('div', 'wk gx');
    const wrap = h('div', 'wk-body stage');
    const flow = F1.Game.flow;
    el.appendChild(header('track'));
    wrap.appendChild(genHead('saved'));
    const maps = genMaps();
    const grid = h('div', 'gx-grid');
    const act = h('div', 'gx-act', `<button class="m-btn gx-tr">Train AI</button><button class="m-btn gx-rn">Rename</button><button class="m-btn gx-del">Delete</button>`);
    const items = [];
    let naming = false;
    const cur = () => maps[UI.focus];
    const open = m => {
      F1.GenMenu.hold(flow, m); flow.track = m.id;
      go(flow.kind === 'spectate' ? 'setup' : 'team');
    };
    const rename = () => {
      const m = cur(); if (!m || naming) return;
      naming = true;
      const nm = items[UI.focus].el.querySelector('b');
      genRename(nm, m.name, name => { naming = false; genSetName(m.id, name); m.name = name; nm.textContent = name; });
    };
    const del = () => { const m = cur(); if (m) { genDelete(m.id); go('genSaved'); } };
    const trainIt = () => { const m = cur(); if (m && !naming && F1.TrainLab) { F1.GenMenu.hold(flow, m); F1.LearnJob.restore(m.id); F1.TrainLab.open(m.id, { onClose: () => go('genSaved') }); } };
    maps.forEach(m => {
      const best = bestFor(m.id);
      const e = h('div', 'gx-card', `<canvas></canvas><b></b><small>${F1.GenMenu.label(m.style, m.id)}  /  SEED ${esc(m.seed)}</small><small>${m.km.toFixed(2)} KM  /  ${m.corners} CORNERS  /  ${best ? U.fmtTime(best) : 'NOT RACED'}</small><small class="gx-ai">${(() => { F1.LearnJob.restore(m.id); const di = F1.LearnJob.deepInfo(m.id); return di && !di.partial && !di.none ? 'AI: FULLY TRAINED' : di ? 'AI: PART TRAINED' : F1.LearnJob.status(m.id).state === 'done' ? 'AI: QUICK LEARNED' : 'AI: NOT TRAINED'; })()}</small>`);
      e.querySelector('b').textContent = m.name;
      grid.appendChild(e);
      items.push({ el: e, activate: () => { if (!naming) open(m); } });
      requestAnimationFrame(() => genThumb(e.querySelector('canvas'), m.pts));
    });
    wrap.appendChild(grid);
    if (maps.length) {
      const d = act.querySelector('.gx-del');
      act.querySelector('.gx-rn').addEventListener('click', rename);
      act.querySelector('.gx-tr').addEventListener('click', trainIt);
      d.addEventListener('click', () => sure(del)(d));
      wrap.appendChild(act);
    } else {
      const e = h('div', 'gx-empty', `<h2>No saved circuits yet</h2><p>Roll a layout you like, save it and give it a name. It stays here for next time.</p>`);
      const b = h('div', 'li', `<span class="flag">NEW</span><span><div class="nm">Open The Generator</div><div class="sub">BACK TO CREATE</div></span><span class="sub"></span>`);
      e.appendChild(b); grid.appendChild(e);
      items.push({ el: b, activate: () => go('gen') });
    }
    el.appendChild(wrap);
    el.appendChild(foot(maps.length ? [['&#8592;&#8594;', 'Select'], ['ENTER', 'Race'], ['T', 'Train AI'], ['N', 'Rename'], ['X', 'Delete'], ['TAB', 'Create'], ['ESC', 'Back']] : [['ENTER', 'Open'], ['TAB', 'Create'], ['ESC', 'Back']], PAD_KEPT));
    const onKey = code => {
      if (naming) return true;
      if (code === 'Tab') { go('gen'); return true; }
      if (code === 'KeyN' && maps.length) { rename(); return true; }
      if (code === 'KeyT' && maps.length) { trainIt(); return true; }
      if (code === 'KeyX' && maps.length) { sure(del)(act.querySelector('.gx-del')); return true; }
      return false;
    };
    const scr = { el, items, onKey, pad: { PadView: 'Tab', PadX: 'KeyN', PadY: 'KeyX', PadStart: 'KeyT' }, padNames: PAD_KEPT, nav: maps.length ? 'grid' : 'v', cols: compact() ? 2 : 4, focus: 0, back: () => go('track') };
    if (maps.length) scr.primary = { label: 'RACE', fn: () => { const m = cur(); if (m && !naming) open(m); } };
    return scr;
  };

  // ---------- watching a saved race: js/savedui.js ----------
  S.saved = o => F1.SavedUI.screen({ h, foot, go }, o);

  // ---------- importing a track ----------
  // (the work: js/acimport.js. This screen picks the files and the layout, shows how far it is, and keeps the
  // list of what was brought in. Its look, the same in every theme: css/import.css)
  const AX = { step: 'pick', job: null, scenery: true, p: 0, words: '', t0: 0, msg: '', made: null };
  const LIGHT_TIP = 'Your graphics settings are light ones, so it starts with Slipstream’s scenery. You can choose the original in the race setup.';
  const axStop = () => { const j = AX.job; AX.job = null; if (j) j.stop(); };
  const axTo = (step, o) => { Object.assign(AX, { step, msg: '' }, o); if (UI.cur && UI.cur.id === 'acImport') go('acImport'); };
  const axFail = e => { AX.job = null; if (e && e.code === 'stopped') return; console.warn('track import', e); axTo('error', { msg: (e && e.message) || 'The track could not be read.' }); };
  function axOpen(src) {
    if (!src || (Array.isArray(src) && !src.length)) return;
    axStop();
    axTo('reading');
    const tok = AX.tok = {};
    F1.ACImport.open(src).then(j => { if (AX.tok !== tok || AX.step !== 'reading') { j.stop(); return; } AX.job = j; axTo('layout'); }, e => { if (AX.tok === tok) axFail(e); });
  }
  function axTake(t, l) {
    const j = AX.job, tok = AX.tok = {}; if (!j) return;
    axTo('working', { p: 0, words: 'Starting', t0: performance.now() });
    j.take(t, l, { scenery: AX.scenery }, (p, s) => { if (AX.tok !== tok) return; AX.p = p; AX.words = s; if (AX.tick) AX.tick(); })
      .then(e => { if (AX.tok !== tok) return; AX.job = null; axTo('done', { made: e.def.id }); }, e => { if (AX.tok === tok) axFail(e); });
  }
  S.acImport = (o = {}) => {
    const el = h('div', 'wk acx-page'), flow = F1.Game.flow, A = F1.ACImport, body = h('div', 'acx stage'), left = h('div', 'acx-l'), right = h('div', 'acx-r'), items = [];
    if (o.gone) Object.assign(AX, { step: 'pick', msg: o.gone });
    const no = A ? A.blocked() : 'This copy of the game cannot import tracks.';
    const list = A ? A.list().slice().reverse() : [], mb = b => (b >= 1e9 ? (b / 1e9).toFixed(1) + ' GB' : Math.max(1, Math.round(b / 1e6)) + ' MB');
    const race = id => { flow.track = id; if (!flow.kind) flow.kind = 'race'; AX.step = 'pick'; go(flow.kind === 'spectate' ? 'setup' : 'team'); };
    const say = (title, text) => { left.appendChild(h('h1', 'pg-t', title)); for (const t of [].concat(text || [])) { const p = h('p', 'acx-t'); p.textContent = t; left.appendChild(p); } };
    const row = (name, sub, fn, more) => {
      const e = h('div', 'acx-b', '<b data-label></b><small></small>'); e.querySelector('b').textContent = name; e.querySelector('small').textContent = sub || '';
      (more && more.to || left).appendChild(e); items.push(Object.assign({ el: e, activate: fn }, more && more.keys)); return e;
    };
    // the browser's own file window: it opens on a click or a key, not on a gamepad's button
    const pick = folder => {
      if (navigator.userActivation && !navigator.userActivation.isActive) { axTo('pick', { msg: F1.SavedUI.GAMEPAD_FILES }); return; }
      const i = document.createElement('input'); i.type = 'file';
      if (folder) i.webkitdirectory = true; else i.accept = '.zip,.rar,.7z,application/zip';
      i.addEventListener('change', () => { const F = [...i.files]; if (F.length) axOpen(folder ? F.map(f => ({ path: f.webkitRelativePath || f.name, file: f })) : F[0]); });
      i.click();
    };
    const cancel = to => () => { axStop(); AX.tok = null; axTo(to || 'pick'); };
    if (no) { say('Import a track', no); row('Back to the circuits', '', () => go('track')); }
    else if (AX.step === 'reading') { say('Reading the files', 'Looking for a track in them.'); row('Cancel', '', cancel()); }
    else if (AX.step === 'layout' && AX.job) {
      const T = AX.job.tracks, n = T.reduce((a, t) => a + t.layouts.length, 0);
      say(n > 1 ? 'Choose a layout' : 'Ready to import', n > 1 ? `There are ${n} layouts in these files. Each one becomes a circuit of its own.` : 'The whole track is read and made ready for the game. This often takes less than a minute, and longer for a large track.');
      const s = row('Scenery', '', null), show = () => { s.querySelector('small').textContent = AX.scenery ? 'The track’s own. Looks as its author made it, and needs more video memory.' : 'This game’s own trees, stands and barriers, round the same road. Lighter.'; s.querySelector('b').textContent = 'Scenery: ' + (AX.scenery ? 'original' : 'Slipstream'); };
      const turn = () => { AX.scenery = !AX.scenery; show(); };
      Object.assign(items[0], { activate: turn, left: turn, right: turn }); show();
      T.forEach((t, i) => t.layouts.forEach((l, k) => row('Import ' + l.name, [l.ui && l.ui.country, mb(l.size) + ' to read'].filter(Boolean).join(', '), () => axTake(i, k))));
      row('Cancel', '', cancel());
    } else if (AX.step === 'working') {
      say('Importing', 'Keep this page open. You can cancel at any time.');
      const w = h('div', 'acx-p', '<div class="acx-bar"><i></i></div><div class="acx-n"><b></b><span></span></div>'); left.appendChild(w);
      AX.tick = () => {
        const s = (performance.now() - AX.t0) / 1000, p = Math.min(1, AX.p), rest = p > 0.04 && s > 4 ? s * (1 - p) / p : 0;
        w.querySelector('i').style.transform = `scaleX(${p.toFixed(4)})`; w.querySelector('b').textContent = Math.floor(p * 100) + ' %';
        w.querySelector('span').textContent = AX.words + (rest >= 1 ? `. About ${rest < 90 ? Math.max(5, Math.round(rest / 5) * 5) + ' s' : Math.round(rest / 60) + ' min'} left` : '');
      };
      AX.tick();
      row('Cancel', 'Nothing is kept', cancel());
    } else if (AX.step === 'done' && A.entry(AX.made)) {
      const e = A.entry(AX.made), t = e.lite, light = F1.Game.settings.gfx && F1.Game.settings.gfx.imported === 'light';
      say('Imported', [`${e.def.name}, ${(t.L / 1000).toFixed(3)} km and ${t.apexes.length} corners. It is with the other circuits now, and takes ${mb(e.bytes)} on this computer.`,
        ...A.checked(e), 'Before the first race the AI drivers learn the circuit. That can take a few minutes, and is done once.',
        ...(e.hasScenery && light ? [LIGHT_TIP] : e.hasScenery && e.tris > 4e6 ? ['Its scenery is heavy. If the race runs slowly, change it to Slipstream’s in the list.'] : [])]);
      row('Race on it', '', () => race(e.def.id)); row('Import another', '', cancel());
    } else if (AX.step === 'error') {
      say('That did not work', AX.msg); row('Try other files', '', cancel()); row('Back to the circuits', '', () => { AX.step = 'pick'; go('track'); });
    } else {
      AX.step = 'pick';
      say('Import a track', ['Race on a track from your own copy of Assetto Corsa. Choose the ZIP it came in, or its folder in content\\tracks. The road, kerbs, pit lane and grid come with it, and the AI drivers learn it.',
        'The files are read here and the track is saved on this computer only. Nothing is uploaded.']);
      if (AX.msg) { const p = h('p', 'acx-w'); p.textContent = AX.msg; left.appendChild(p); }
      row('Choose a ZIP file', 'Or drop it on this page', () => pick(false)); row('Choose a folder', 'For a track that is already unpacked. The browser may call this an upload', () => pick(true));
    }
    // what is here already
    const r = h('h2', 'acx-h'); r.textContent = list.length ? 'Your imported tracks' : 'Nothing imported yet'; right.appendChild(r);
    const busy = AX.step === 'reading' || AX.step === 'working', box = h('div', 'acx-list'); right.appendChild(box);
    if (!busy) list.forEach(e => {
      const d = e.def, best = bestFor(d.id), w = row(d.name, [(e.lite.L / 1000).toFixed(2) + ' km', e.lite.apexes.length + ' corners', mb(e.bytes), best ? U.fmtTime(best) : 'not raced'].join(', '), () => race(d.id), { to: box });
      w.classList.add('acx-k'); const c = h('canvas'); w.prepend(c); const bar = h('div', 'acx-a'); w.appendChild(bar);
      const b = (text, fn) => { const q = h('button', '', ''); q.type = 'button'; q.textContent = text; q.addEventListener('click', ev => { ev.stopPropagation(); fn(q); }); bar.appendChild(q); return q; };
      const own = items[items.length - 1].keys = {};
      if (A.canOriginal(d.id)) {
        const original = () => A.look(d.id) === 'original', word = () => 'Scenery: ' + (original() ? 'original' : 'Slipstream');
        own.KeyV = b(word(), q => {
          A.setLook(d.id, original() ? 'slipstream' : 'original');
          q.textContent = word();
        });
      }
      own.KeyN = b('Rename', () => { const nm = w.querySelector('b'); if (!nm.querySelector('input')) genRename(nm, d.name, v => { A.rename(d.id, v); nm.textContent = d.name; }); });
      own.KeyX = b('Delete', q => sure(() => A.remove(d.id).then(() => { if (UI.cur && UI.cur.el === el) go('acImport'); }))(q));
      requestAnimationFrame(() => { if (c.isConnected) drawTrackMap(c, peek(d.id), { mono: true, w: 2.4, pad: 8, bare: true }); });
    });
    body.appendChild(left); body.appendChild(right); el.appendChild(header('track')); el.appendChild(body);
    const kept = !busy && list.length > 0;
    el.appendChild(foot([['&#8593;&#8595;', 'Select'], ['ENTER', 'Confirm'], ...(kept ? [['N', 'Rename'], ['X', 'Delete'], ...(list.some(e => e.hasScenery) ? [['V', 'Scenery']] : [])] : []), ['ESC', 'Back']], { N: 'X', X: 'Y', V: 'VIEW' }));
    // a file dropped anywhere on the page
    el.addEventListener('dragover', ev => { ev.preventDefault(); if (!no && !busy) el.classList.add('acx-over'); });
    el.addEventListener('dragleave', ev => { if (!ev.relatedTarget) el.classList.remove('acx-over'); });
    el.addEventListener('drop', ev => {
      ev.preventDefault(); el.classList.remove('acx-over'); if (no || busy) return;
      const it = ev.dataTransfer.items && ev.dataTransfer.items[0], en = it && it.webkitGetAsEntry && it.webkitGetAsEntry();
      if (en && en.isDirectory) { axTo('pick', { msg: 'That is a folder. Use Choose a folder for it.' }); return; }
      axOpen(ev.dataTransfer.files[0]);
    });
    const naming = () => !!el.querySelector('.gx-name');
    const onKey = c => { if (naming()) return true; const it = UI.items[UI.focus], b = it && it.keys && it.keys[c]; if (b) b.click(); return !!b; };
    return { el, items, nav: 'v', focus: 0, pickable: false, onKey, pad: { PadX: 'KeyN', PadY: 'KeyX', PadView: 'KeyV' }, back: () => { if (busy) { cancel()(); return; } axStop(); AX.tok = null; AX.step = 'pick'; go('track'); } };
  };

  // team performance as segmented meters, scaled across the grid (the slowest still shows some)
  function meters(t) {
    const T = Data.TEAMS, span = k => { const v = T.map(x => x[k]); return [Math.min(...v), Math.max(...v)]; };
    const norm = (k, x) => { const [a, b] = span(k); return 0.3 + 0.7 * (x - a) / Math.max(1e-6, b - a); };
    const bar = (lbl, f) => { const n = Math.round(f * 10); return `<div class="mtr"><span>${lbl}</span><i>${Array.from({ length: 10 }, (_, k) => `<u class="${k < n ? 'on' : ''}"></u>`).join('')}</i></div>`; };
    return bar('Power unit', norm('power', t.power)) + bar('Aerodynamics', norm('aero', t.aero)) + bar('Overall', norm('rating', t.rating));
  }
  // the team card: name, power unit, meters and the two drivers
  function teamCard(t, sel) {
    const e = h('div', 'tm-card stage');
    teamVars(e, t);
    e.innerHTML = `<div class="tc-name">${t.name}</div><div class="tc-pu"><span>Power unit</span><b>${t.engine}</b><span>Rating</span><b>${t.rating}</b></div>
      <div class="tc-mtr">${meters(t)}</div>
      <div class="tc-drv">${t.drivers.map((d, i) => `<div class="dc${sel === i ? ' sel' : ''}"><span class="no">${d[3]}</span><span class="dn"><small>${d[0]}</small>${d[1].toUpperCase()}</span><span class="cd">${d[2]}</span></div>`).join('')}</div>`;
    if (!document.body.classList.contains('three')) { const ic = F1.Sprites.carIcon(t, 300); ic.className = 'tc-icon'; e.insertBefore(ic, e.firstChild); }
    return Skin.part('teamcard', e, { team: t, driver: sel });
  }

  // Team select: the grid as a list on the left; the team in focus has its car on the showroom's
  // turntable behind the menus (js/r3-showroom.js), and its card at the lower right.
  S.team = () => {
    const el = h('div', 'wk tm');
    const flow = F1.Game.flow;
    el.appendChild(header('team'));
    const wrap = h('div', 'wk-body stage');
    wrap.innerHTML = `<h1 class="pg-t">Choose your team</h1>`;
    const list = h('div', 'tm-list');
    let card = null;
    const items = Data.TEAMS.map((t, k) => {
      const e = h('div', 'tr-row');
      e.style.setProperty('--tc', tcol(t));
      e.innerHTML = `<i class="sw"></i><span class="nm">${t.name}</span><span class="pu">${t.engine.toUpperCase()}</span><span class="rt">${t.rating}</span>`;
      list.appendChild(e);
      return {
        el: e,
        onFocus: () => {
          flow.teamFocus = k;
          teamVars(el, t);
          const n = teamCard(t);
          if (card) card.replaceWith(n); else el.appendChild(n);
          card = n;
          requestAnimationFrame(() => n.classList.add('in'));
          F1.Game.showcase(k, 0);
        },
        activate: () => { if (flow.team !== k) flow.driver = 0; flow.team = k; go('driver'); },
      };
    });
    wrap.appendChild(list);
    el.appendChild(wrap);
    el.appendChild(foot([['&#8593;&#8595;', 'Team'], ['ENTER', 'Confirm'], ['ESC', 'Back']]));
    return { el, items, focus: flow.team || 0, back: () => go(flow.kind === 'champ' ? 'mode' : isGen(flow.track) ? 'gen' : 'track') };
  };

  // Driver select: the two race numbers, large, in the team's colour
  S.driver = () => {
    const el = h('div', 'wk tm');
    const flow = F1.Game.flow;
    const t = Data.TEAMS[flow.team];
    teamVars(el, t);
    el.appendChild(header('driver'));
    const wrap = h('div', 'wk-body stage');
    wrap.innerHTML = `<h1 class="pg-t">Choose your driver</h1>`;
    const row = h('div', 'dr-list');
    const items = t.drivers.map((d, i) => {
      const e = h('div', 'dr-card', `<span class="no">${d[3]}</span><span class="dn"><small>${d[0]}</small>${d[1].toUpperCase()}</span><span class="meta"><b>${d[2]}</b>${t.name.toUpperCase()}</span>`);
      row.appendChild(e);
      return { el: e, onFocus: () => F1.Game.showcase(flow.team, i), activate: () => { flow.driver = i; go('setup'); } };
    });
    wrap.appendChild(row);
    el.appendChild(wrap);
    el.appendChild(teamCard(t));
    requestAnimationFrame(() => el.querySelector('.tm-card').classList.add('in'));
    el.appendChild(foot([['&#8593;&#8595;', 'Driver'], ['ENTER', 'Confirm'], ['ESC', 'Back']]));
    return { el, items, focus: flow.driver || 0, back: () => go('team') };
  };

  // ---------- race setup ----------
  // Everything the screen offers, once: the groups in the order a player decides them, in each the options changed most
  // first. An option another one decides about stands right under it and is there only while it applies (needs; apart: the
  // one that decides is in another group, so it is not marked as belonging to the row above). on: the
  // sessions a group or an option belongs to. The themes draw their bar of groups and their headings from scr.groups,
  // which is made from this list, and keep no list of their own.
  //   R: the choices (Game.raceDefaults, saved as slip_race). x: { sim, kind, tt, watch, driver, track }, watch for spectate
  const FMT = { race: 'RACE ONLY', quali: 'QUALIFYING + RACE', full: 'PRACTICE + QUALIFYING + RACE' };
  const onOffT = v => (v ? 'ON' : 'OFF'), HELP_T = v => ['OFF', 'LOW', 'HIGH'][v];
  // (the options a room has too have their values and words in js/data.js)
  const OPT = Data.OPTIONS, wxKinds = OPT.weather.of;
  // (The older 'light' and 'heavy' read as rain at 0.4 and 0.8)
  const wxOf = (R, x) => { const k = R.weather === 'light' || R.weather === 'heavy' ? 'rain' : R.weather || 'dry'; return wxKinds(x).includes(k) ? k : 'cloudy'; };
  const cloudOf = R => (R.cloudLv == null ? 0.75 : R.cloudLv), rainOf = R => (R.rainLv == null ? (R.weather === 'heavy' ? 0.8 : R.weather === 'light' ? 0.4 : 0.6) : R.rainLv);
  // (arcade and simulation keep their own damage setting and racing line)
  const damageOf = (R, x) => (!x.sim ? R.damageArcade || 'off' : R.damage === true ? 'limited' : R.damage === false ? 'off' : R.damage || 'full');
  // the starting tyre: picked on the grid ('ask'), left to the engineer ('auto'), or always the same. A time trial and a race
  // one only watches have nothing to ask, and a time trial is dry
  const SLICKS = ['S', 'M', 'H'];
  const tyreName = v => ({ ask: 'On the grid', auto: 'Auto' })[v] || F1.Car.COMPOUNDS[v].name.toLowerCase();
  const startTyre = (R, x) => (x.watch || x.tt) && !SLICKS.includes(R.compound) ? 'auto' : R.compound;
  function tyreSay(x) {
    if (x.watch) return `For the car of ${x.driver} only. The other teams choose for themselves`;
    if (x.tt) return 'Auto is the medium tyre';
    return 'On the grid: you pick before every start, and the race waits for you. Auto: your engineer picks';
  }
  const hasOriginal = x => x.kind !== 'champ' && !!F1.ACImport && F1.ACImport.canOriginal(x.track);
  const SETUP = [
    { id: 'race', name: 'Race', on: x => !x.tt, rows: [
      { name: 'Weekend format', say: 'Practice is a longer session on your own before qualifying', on: x => x.kind === 'weekend', of: ['full', 'quali'], get: R => R.wkFmt || 'full', set: (R, v) => { R.wkFmt = v; }, text: v => FMT[v] },
      { name: 'Round format', say: 'With qualifying you earn your place on the grid. Without it the grid is random', on: x => x.kind === 'champ', of: ['race', 'quali', 'full'], get: R => R.chFmt || 'race', set: (R, v) => { R.chFmt = v; }, text: v => FMT[v] },
      { name: 'Race distance', say: x => (x.sim ? 'From 5 laps a pit stop can be mandatory, see Rules and damage' : ''), of: [2, 3, 5, 8, 12, 20], get: R => R.laps, set: (R, v) => { R.laps = v; }, text: v => v + ' LAPS' },
      { name: 'AI difficulty', say: 'How fast the AI drivers are. Legend takes every corner at the limit, with extra engine power', of: () => Data.ORDER, get: R => R.difficulty, set: (R, v) => { R.difficulty = v; }, text: v => Data.DIFFICULTY[v].name },
      { name: 'Match my pace', say: 'The AI drivers speed up or ease off lap by lap, so there is always someone to race', on: x => !x.watch, of: [false, true], get: R => !!R.adaptive, set: (R, v) => { R.adaptive = v; }, text: onOffT },
      { name: 'Grid position', on: x => x.kind !== 'champ' && x.kind !== 'weekend' && !x.watch, of: ['pole', 5, 10, 'back', 'random'], get: R => R.grid, set: (R, v) => { R.grid = v; }, text: v => ({ pole: 'POLE', back: 'BACK OF GRID', random: 'RANDOM' })[v] || 'P' + v },
      { name: 'Grid size', of: [10, 16, 20, 22], get: R => R.field, set: (R, v) => { R.field = v; }, text: v => v + ' CARS' },
    ] },
    { id: 'start', name: 'Start', on: x => x.tt, rows: [
      {
        name: 'Start', say: 'Flying: at speed, 50 metres before the line. The clock starts at the line either way',
        of: ['flying', 'standing'], get: R => R.ttStart || 'flying', set: (R, v) => { R.ttStart = v; }, text: v => v.toUpperCase(),
      },
    ] },
    { id: 'track', name: 'Imported track', short: 'Track', on: hasOriginal, rows: [
      {
        name: 'Scenery', say: 'Original is as the track’s author made it and needs more video memory. Slipstream is this game’s own',
        of: ['original', 'slipstream'], text: v => v.toUpperCase(),
        get: (R, x) => F1.ACImport.look(x.track), set: (R, v, x) => F1.ACImport.setLook(x.track, v),
      },
    ] },
    { id: 'weather', name: 'Weather and time', short: 'Weather', rows: [
      { ...OPT.weather, get: wxOf, set: (R, v) => { if (v === 'rain' && R.rainLv == null) R.rainLv = rainOf(R); R.weather = v; } },
      { ...OPT.cloudLv, needs: (R, x) => wxOf(R, x) === 'cloudy', get: cloudOf, set: (R, v) => { R.cloudLv = v; } },
      { ...OPT.rainLv, on: x => wxKinds(x).includes('rain'), needs: (R, x) => wxOf(R, x) === 'rain', get: rainOf, set: (R, v) => { R.rainLv = v; } },
      { ...OPT.tod, get: R => (R.tod == null ? 'track' : R.tod), set: (R, v) => { R.tod = v; } },
    ] },
    { id: 'car', name: 'Car', on: x => x.sim, rows: [
      {
        name: 'Starting tyre', say: tyreSay, of: x => (x.watch || x.tt ? ['auto', ...SLICKS] : ['ask', 'auto', ...F1.TyrePanel.TYRES]),
        get: startTyre, set: (R, v) => { R.compound = v; }, text: v => tyreName(v).toUpperCase(),
      },
      { name: 'Car setup', say: 'Default is the balanced setup the AI drivers use. Custom is your own', on: x => !x.watch, of: [false, true], get: R => !!R.setupOn, set: (R, v) => { R.setupOn = v; }, text: v => (v ? 'CUSTOM' : 'DEFAULT') },
      { name: 'Edit car setup', say: 'Wings, differential, geometry, suspension, brakes, tyres', on: x => !x.watch, needs: R => !!R.setupOn, open: 'carsetup' },
    ] },
    { id: 'aids', name: 'Driving aids', on: x => !x.watch, rows: [
      { name: 'Racing line', say: 'Red: brake. Yellow: turn in. Blue: apex. Green: track out', of: ['full', 'brake', 'off'], get: (R, x) => (x.sim ? R.lineSim : R.lineArcade), set: (R, v, x) => { R[x.sim ? 'lineSim' : 'lineArcade'] = v; }, text: v => ({ full: 'FULL', brake: 'BRAKING ONLY', off: 'OFF' })[v] },
      { name: 'Gearbox', on: x => x.sim, of: [true, false], get: R => R.autoGear, set: (R, v) => { R.autoGear = v; }, text: v => (v ? 'AUTOMATIC' : 'MANUAL  E / Q') },
      { name: 'ABS', say: ABS_TIP, on: x => x.sim, of: AID_LV, get: R => R.absL | 0, set: (R, v) => { R.absL = v; F1.Game.aidSync(R); }, text: aidName },
      { name: 'Traction control', say: TC_TIP, on: x => x.sim, of: AID_LV, get: R => R.tcL | 0, set: (R, v) => { R.tcL = v; F1.Game.aidSync(R); }, text: aidName },
      { name: 'Brake help', say: 'Low slows the car when you come into a corner too fast. High does all the braking, watches the car ahead and feeds in the throttle', of: [0, 1, 2], get: R => R.brakeHelp | 0, set: (R, v) => { R.brakeHelp = v; }, text: HELP_T },
      { name: 'Steering help', say: 'Steers along the racing line with you', of: [0, 1, 2], get: R => R.steerHelp | 0, set: (R, v) => { R.steerHelp = v; }, text: HELP_T },
      { name: 'Steering limiter', say: STEER_TIP, on: x => x.sim, of: [true, false], get: R => R.steerAssist, set: (R, v) => { R.steerAssist = v; }, text: onOffT },
    ] },
    { id: 'rules', name: x => (x.tt ? 'Damage' : 'Rules and damage'), short: x => (x.tt ? 'Damage' : 'Rules'), rows: [
      { name: 'Flashbacks', say: 'Rewind after a mistake and drive it again. Not in qualifying', on: x => !x.tt && !x.watch, of: [0, 1, 3, 5, 10, 'inf'], get: R => (R.flashbacks == null ? 5 : R.flashbacks), set: (R, v) => { R.flashbacks = v; }, text: v => (v === 'inf' ? 'UNLIMITED' : v ? v + ' PER RACE' : 'OFF') },
      { ...OPT.safetyCar, on: x => !x.tt, get: R => R.safetyCar || 'on', set: (R, v) => { R.safetyCar = v; } },
      { ...OPT.mandatory, on: x => x.sim && !x.tt, needs: R => R.laps >= 5, apart: true, get: R => R.mandatory !== false, set: (R, v) => { R.mandatory = v; } },
      { ...OPT.collisions, on: x => x.sim && !x.tt, get: R => R.collisions || 'normal', set: (R, v) => { R.collisions = v; } },
      { ...OPT.damage, get: damageOf, set: (R, v, x) => { R[x.sim ? 'damage' : 'damageArcade'] = v; } },
      { ...OPT.crash, needs: (R, x) => damageOf(R, x) === 'full', get: R => (R.crash === 'beam' ? 'beam' : 'std'), set: (R, v) => { R.crash = v; } },
    ] },
  ];
  S.setup = (o = {}) => {
    const el = h('div', 'wk');
    const flow = F1.Game.flow;
    const sim = flow.mode === 'sim';
    const R = F1.Game.raceDefaults;
    const kind = flow.kind;
    const T0 = Data.TEAMS[flow.team || 0], D0 = T0.drivers[flow.driver || 0];
    const x = { sim, kind, tt: kind === 'tt', watch: kind === 'spectate', driver: D0[0] + ' ' + D0[1], track: flow.track };
    const of = f => (typeof f === 'function' ? f(x) : f);
    el.appendChild(header('setup'));
    const wrap = h('div', 'wk-body stage');
    wrap.innerHTML = `<h1 class="pg-t">${x.tt ? 'Setup' : 'Race setup'}</h1>`; // (short: the bar of groups stands beside it)
    const two = h('div', 'two');
    const opts = h('div', 'opts');
    const items = [], groups = [], deps = [];
    for (const G1 of SETUP) {
      const L = !G1.on || G1.on(x) ? G1.rows.filter(r => !r.on || r.on(x)) : [];
      if (!L.length) continue;
      const name = of(G1.name), n = groups.length, g = { id: G1.id, name, short: of(G1.short) || name, head: h('div', 'opt sec', name), items: [] };
      opts.appendChild(g.head);
      for (const r of L) {
        const it = r.open ? { el: h('div', 'opt cs-open', `<div class="on">${r.name}<small>${of(r.say)}</small></div><div class="cs-go">OPEN &#9654;</div>`), activate: () => go(r.open), at: r.open }
          : optRow(r.name, of(r.say) || '', of(r.of), () => r.get(R, x), v => { r.set(R, v, x); there(); updSummary(); }, r.text);
        if (r.needs) { it.el.classList.toggle('dep', !r.apart); deps.push([r, it]); }
        it.onFocus = () => mark(n);
        opts.appendChild(it.el); items.push(it); g.items.push(it);
      }
      groups.push(g);
    }
    // Rows that another choice decides about come and go under it. (They keep their place among the items: the focus steps
    // over one that is gone. A theme that measures the list hears of it by the event `rows`)
    function there() {
      let news = false;
      for (const [r, it] of deps) {
        const gone = !r.needs(R, x);
        if (gone === !!it.gone) continue;
        news = true; it.gone = gone; it.el.style.display = gone ? 'none' : ''; if (!gone && it.render) it.render();
      }
      if (news) opts.dispatchEvent(new Event('rows'));
    }
    there();
    // the bar of groups: where one is, and with a click, Q and E or the bumpers the way to another
    const bar = h('nav', 'grps', groups.map(g => `<button type="button" tabindex="-1"><span>${g.short}</span></button>`).join('')), tabs = Array.from(bar.children);
    // from a group's heading down to its first row (not read from where the heading is: a theme may keep it in sight)
    const lead = g => g.head.offsetHeight + (parseFloat(getComputedStyle(g.head).marginBottom) || 0) + (parseFloat(getComputedStyle(opts).rowGap) || 0);
    let at = -1;
    function mark(k) {
      if (k === at) return;
      at = k; tabs.forEach((b, i) => b.classList.toggle('on', i === k));
      if (bar.scrollWidth > bar.clientWidth) bar.scrollTo({ left: tabs[k].offsetLeft - (bar.clientWidth - tabs[k].offsetWidth) / 2, behavior: 'smooth' });
    }
    function toGroup(k) {
      const g = groups[U.clamp(k, 0, groups.length - 1)];
      setFocus(items.indexOf(g.items[0]));
      // its heading to the top of the list (on a phone the page itself scrolls, under the bar)
      const own = opts.scrollHeight > opts.clientHeight + 4 && getComputedStyle(opts).overflowY !== 'visible', box = own ? opts : el, cs = getComputedStyle(bar);
      const under = own ? 0 : cs.position === 'sticky' ? (parseFloat(cs.top) || 0) + bar.offsetHeight + 8 : 60;
      box.scrollTo({ top: g.items[0].el.getBoundingClientRect().top - lead(g) - box.getBoundingClientRect().top + box.scrollTop - under, behavior: Skin.still() ? 'auto' : 'smooth' });
    }
    tabs.forEach((b, k) => b.addEventListener('click', () => { if (UI.cur && UI.cur.el === el) toGroup(k); }));
    // (on a phone a thumb moves the page and not the focus: the bar shows the group of the row touched last while that row
    // is in sight, else the one the page has come to)
    el.addEventListener('scroll', () => {
      if (!compact()) return;
      const it = UI.cur && UI.cur.el === el ? items[UI.focus] : null, own = groups.findIndex(g => g.items.includes(it)), b = own < 0 ? null : it.el.getBoundingClientRect();
      let k = 0; groups.forEach((g, i) => { if (g.items[0].el.getBoundingClientRect().top < innerHeight * 0.5) k = i; });
      mark(b && b.bottom > 60 && b.top < innerHeight - 90 ? own : k);
    }, { passive: true });
    // (going up to a group's first row brings its heading along)
    requestAnimationFrame(() => groups.forEach(g => { if (g.head.isConnected) g.items[0].el.style.scrollMarginTop = Math.round(lead(g)) + 'px'; }));
    const btn = h('div', 'btn go', `<span>${x.tt ? 'Start session' : kind === 'champ' ? 'Start championship' : kind === 'weekend' ? 'Start weekend' : x.watch ? 'Start watching' : 'Start race'}</span><span class="arrow"><svg viewBox="0 0 24 24"><path d="M4 12h15M13 5l7 7-7 7" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="square"/></svg></span>`);
    const sum = h('div', 'weekend');
    two.append(bar, opts, sum);
    wrap.appendChild(two);
    el.appendChild(wrap);
    sum.appendChild(btn);
    items.push({ el: btn, activate: () => F1.Game.startFromFlow() });
    el.appendChild(foot([['Q / E', 'Group'], ['&#8593;&#8595;', 'Select'], ['&#8592;&#8594;', 'Change'], ['ENTER', 'Confirm'], ['ESC', 'Back']]));
    const info = h('div', 'wk-info');
    sum.insertBefore(info, btn);
    function updSummary() {
      const t = Data.TEAMS[flow.team || 0], d = t.drivers[flow.driver || 0];
      const def = kind === 'champ' ? null : F1.Tracks.byId(flow.track) || F1.Tracks.list()[0], rounds = def ? null : F1.Game.nextCalendar(flow.career);
      teamVars(sum, t);
      const wk = wxOf(R, x), low = s => s.charAt(0) + s.slice(1).toLowerCase(), wx = wk === 'rain' ? low(OPT.rainLv.text(rainOf(R))) + ' rain' : wk === 'cloudy' ? 'Cloudy, ' + OPT.cloudLv.text(cloudOf(R)).toLowerCase() : low(OPT.weather.text(wk));
      info.innerHTML = `${def ? `<div class="wk-trk"><div><div class="wk-nm">${esc(def.name)}</div><div class="wk-ct">${def.flag && FLAGS[def.flag] ? flag(def.flag) : ''}<span>${esc(def.country.toUpperCase())}</span></div></div><canvas></canvas></div>`
          : `<div class="wk-trk"><div><div class="wk-nm">${rounds.length} rounds</div><div class="wk-ct"><span>${esc(rounds.map(x => x.name).join('  /  ').toUpperCase())}</span></div></div></div>`}
        ${x.watch ? '<div class="wk-drv"><span class="dn"><small>From the stands</small>SPECTATING<em>Every car, every camera</em></span></div>' : `<div class="wk-drv"><span class="no">${d[3]}</span><span class="dn"><small>${d[0]}</small>${d[1].toUpperCase()}<em>${t.name}</em></span></div>`}
        <div class="wk-grid">
          <div><span>Handling</span><b>${sim ? 'Simulation' : 'Arcade'}</b></div>
          ${kind === 'weekend' || kind === 'champ' ? `<div><span>Format</span><b>${{ race: 'Race only', quali: 'Qualifying, race', full: 'Practice, qualifying, race' }[kind === 'champ' ? R.chFmt || 'race' : R.wkFmt || 'full']}</b></div>` : ''}
          ${!x.tt ? `<div><span>Distance</span><b>${R.laps} laps</b></div><div><span>${x.watch ? 'Field' : 'Opponents'}</span><b>${x.watch ? R.field : R.field - 1}, ${Data.DIFFICULTY[R.difficulty].name.toLowerCase()}</b></div>` : ''}
          <div><span>Weather</span><b>${wx}</b></div>
          ${sim && !x.watch ? `<div><span>Tyre</span><b class="c-${startTyre(R, x)}">${tyreName(startTyre(R, x))}</b></div><div><span>Car setup</span><b>${R.setupOn ? 'Custom' : 'Default'}</b></div>` : ''}
        </div>`;
      Skin.part('raceinfo', info, { kind, track: def, team: t, driver: flow.driver || 0, options: R, sim });
      const cv = info.querySelector('canvas');
      if (cv) requestAnimationFrame(() => drawTrackMap(cv, peek(flow.track), { mono: true, w: 3.5, pad: 10, bare: true }));
    }
    updSummary(); mark(0);
    // (back from the car setup: to the row that opened it)
    const from = o.from ? items.findIndex(it => it.at === o.from && !it.gone) : -1;
    return { el, items, back: () => go(flow.career ? 'mode' : x.watch ? 'track' : 'driver'), focus: from >= 0 ? from : items.length - 1, loop: true, pickable: false, groups, bar, toGroup,
      onKey: c => {
        const d = c === 'KeyQ' || c === 'PageUp' ? -1 : c === 'KeyE' || c === 'PageDown' || c === 'Tab' ? 1 : 0;
        if (!d) return false;
        toGroup(UI.focus < items.length - 1 ? at + d : d > 0 ? 0 : groups.length - 1); return true; // (from the start button into the list)
      },
      primary: { label: x.tt ? 'START SESSION' : kind === 'champ' ? 'START CHAMPIONSHIP' : kind === 'weekend' ? 'START WEEKEND' : x.watch ? 'START WATCHING' : 'START RACE', fn: () => F1.Game.startFromFlow() } };
  };

  // ---------- car setup ----------
  // The setup screen of an F1 game: the same fields in the same units, and each one drives the car
  // model (js/setup.js). A setup belongs to its circuit (a championship shares one) and saves as it
  // is changed. The panel explains the field in focus and shows what the whole setup comes to.
  S.carsetup = () => {
    const G = F1.Game, St = F1.Setup, flow = G.flow, R = G.raceDefaults, key = flow.kind === 'champ' ? '*' : flow.track;
    const def = key === '*' ? null : F1.Tracks.byId(key);
    const t = Data.TEAMS[flow.team || 0], spec = Object.assign({}, F1.Car.SPEC, { ClA: F1.Car.SPEC.ClA * t.aero, CdA: F1.Car.SPEC.CdA * (1 - (t.aero - 0.96) * 0.5) });
    const cur = G.carSetup(key);
    const el = h('div', 'wk');
    el.appendChild(header('setup'));
    const wrap = h('div', 'wk-body stage');
    wrap.innerHTML = `<h1 class="pg-t">Car setup</h1>`;
    const two = h('div', 'two'), opts = h('div', 'opts'), sum = h('div', 'weekend');
    const items = [], rows = [];
    const panel = h('div', 'wk-info cs-panel');
    const sameAs = id => { const p = St.preset(id); return St.FIELDS.every(f => Math.abs(p[f.k] - cur[f.k]) < 1e-6); };
    const fmtOf = f => v => v.toFixed(f.dp) + f.unit;
    let focusF = null;
    const pct = v => (v >= 0 ? '+' : '') + v.toFixed(1) + '%';
    function paint() {
      const r = St.readout(spec, cur), f = focusF;
      panel.innerHTML = `<div class="cs-help"><div class="cs-t">${f ? f.name : 'Setup'}</div><p>${f ? f.desc : 'Load a starting point, then change one thing at a time. The field keeps the balanced car.'}</p>
          ${f ? `<div class="cs-rg"><span>Range ${f.min.toFixed(f.dp)} to ${f.max.toFixed(f.dp)}${f.unit}</span><span>Balanced ${f.base.toFixed(f.dp)}${f.unit}</span></div>` : ''}</div>
        <div class="wk-grid">
          <div><span>Downforce, 250 km/h</span><b>${r.down.toFixed(1)} kN <i>${pct(r.downPct)}</i></b></div>
          <div><span>Drag, 250 km/h</span><b>${r.drag.toFixed(1)} kN <i>${pct(r.dragPct)}</i></b></div>
          <div><span>Top speed</span><b>${Math.round(r.top)} km/h</b></div>
          <div><span>Rake</span><b>${r.rake.toFixed(0)} mm</b></div>
          <div><span>Aero balance</span><b>${r.bal.toFixed(1)}% front</b></div>
          <div><span>Roll stiffness</span><b>${r.mech.toFixed(1)}% front</b></div>
          <div><span>Peak brake force</span><b>${r.brake.toFixed(1)} kN</b></div>
          <div><span>Hot pressure F / R</span><b>${r.hotF.toFixed(1)} / ${r.hotR.toFixed(1)} psi</b></div>
        </div>`;
      for (const q of rows) { q.row.el.classList.toggle('chg', Math.abs(cur[q.f.k] - q.f.base) > 1e-6); }
    }
    const changed = () => { G.saveCarSetup(key, cur); R.setupOn = true; paint(); };
    const preset = optRow('Starting point', 'Load a preset, then adjust it', ['custom', ...Object.keys(St.PRESETS)], () => Object.keys(St.PRESETS).find(sameAs) || 'custom', v => {
      if (v !== 'custom') Object.assign(cur, St.preset(v));
      rows.forEach(q => q.row.render()); changed();
    }, v => (v === 'custom' ? 'CUSTOM' : St.PRESETS[v].name.toUpperCase()));
    preset.onFocus = () => { focusF = null; paint(); };
    opts.appendChild(preset.el); items.push(preset);
    for (const g of St.GROUPS) {
      opts.appendChild(h('div', 'opt sec', g));
      for (const f of St.FIELDS.filter(x => x.group === g)) {
        const row = optRow(f.name, '', fineRange(f.min, f.max, f.step), () => cur[f.k], v => { cur[f.k] = v; preset.render(); changed(); }, fmtOf(f));
        row.onFocus = () => { focusF = f; paint(); };
        // a mouse or a finger can drag along the bar
        const bar = row.el.querySelector('.pips');
        const vals = fineRange(f.min, f.max, f.step);
        const pick = e => { const b = bar.getBoundingClientRect(), k = Math.round(Math.max(0, Math.min(1, (e.clientX - b.left) / b.width)) * (vals.length - 1)); cur[f.k] = vals[k]; row.render(); preset.render(); changed(); };
        if (vals.length > 12) { bar.style.cursor = 'pointer'; bar.addEventListener('pointerdown', e => { bar.setPointerCapture(e.pointerId); pick(e); bar.onpointermove = pick; }); bar.addEventListener('pointerup', () => { bar.onpointermove = null; }); }
        opts.appendChild(row.el); items.push(row); rows.push({ row, f });
      }
    }
    const reset = h('div', 'btn cs-reset', '<span>Reset to balanced</span>');
    const done = h('div', 'btn go', '<span>Done</span><span class="arrow"><svg viewBox="0 0 24 24"><path d="M4 12h15M13 5l7 7-7 7" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="square"/></svg></span>');
    sum.appendChild(panel); sum.appendChild(reset); sum.appendChild(done);
    teamVars(sum, t);
    two.appendChild(opts); two.appendChild(sum);
    wrap.appendChild(two);
    if (def) wrap.querySelector('.pg-t').insertAdjacentHTML('beforeend', `<small class="cs-for">${esc(def.name)}</small>`);
    else wrap.querySelector('.pg-t').insertAdjacentHTML('beforeend', '<small class="cs-for">Every round</small>');
    el.appendChild(wrap);
    items.push({ el: reset, activate: () => { Object.assign(cur, St.preset('balanced')); rows.forEach(q => q.row.render()); preset.render(); changed(); } });
    items.push({ el: done, activate: () => go('setup', { from: 'carsetup' }) });
    el.appendChild(foot([['&#8593;&#8595;', 'Select'], ['&#8592;&#8594;', 'Change'], ['ENTER', 'Confirm'], ['ESC', 'Back']]));
    paint();
    const back = () => go('setup', { from: 'carsetup' });
    return { el, items, back, focus: 1, pickable: false, primary: { label: 'DONE', fn: back } };
  };

  // ---------- settings draft and APPLY ----------
  // The settings screens edit a copy of the settings; nothing changes until APPLY (graphics
  // changes can rebuild shaders, or restart the game for another depth buffer, so they go in one
  // batch). The advanced graphics screen edits the same copy. Leaving with changes not yet
  // applied asks once, then discards them.
  let SD = null;
  const noWheel = st => { const o = JSON.parse(JSON.stringify(st)); delete o.wheel; return o; };
  const draftOf = () => noWheel(F1.Game.settings);
  const draftDirty = () => !!SD && JSON.stringify(SD) !== JSON.stringify(noWheel(F1.Game.settings));
  // (the depth buffer is made with the page's graphics context: js/render3d.js)
  const needsRestart = gx => !!(F1.R3 && F1.R3.depthMode) && F1.R3.depthMode() !== gx.depthMode;
  function applyDraft() {
    const G = F1.Game, gx = SD.gfx;
    Object.assign(G.settings.gfx, gx);
    const { gfx, wheel, ...rest } = SD; void gfx; void wheel;
    Object.assign(G.settings, rest);
    G.applySettings();
    if (needsRestart(gx)) { G.saveSettings(); setTimeout(() => location.reload(), 200); return true; }
    return false;
  }
  // the APPLY button: dimmed with nothing to apply, says what applying will do
  function applyButton(parent, items, after) {
    const b = h('div', 'btn apply', '<span>APPLY</span><span class="arrow">&#10003;</span>');
    parent.appendChild(b);
    let warned = false;
    const label = b.querySelector('span');
    const update = () => {
      const d = draftDirty();
      b.classList.toggle('dim', !d);
      const restart = d && needsRestart(SD.gfx);
      label.textContent = warned && d ? 'APPLY CHANGES?  ESC AGAIN DISCARDS' : d ? (restart ? 'APPLY AND RESTART' : 'APPLY') : 'APPLIED';
    };
    items.push({ el: b, activate: () => { if (!draftDirty()) return; warned = false; if (!applyDraft()) { after(); update(); } else label.textContent = 'RESTARTING'; } });
    update();
    return { update, leave: () => { if (draftDirty() && !warned) { warned = true; update(); return false; } SD = null; return true; } };
  }
  // the scenery level is a shorthand for four values
  const SCENERY = {
    full: { trees: 1, treeDist: 0, boards: true, backdrop: true },
    reduced: { trees: 0.6, treeDist: 0, boards: true, backdrop: true },
    sparse: { trees: 0.33, treeDist: 0, boards: false, backdrop: true },
    minimal: { trees: 0.12, treeDist: 700, boards: false, backdrop: false },
  };
  const sceneryOf = gx => Object.keys(SCENERY).find(k => Object.entries(SCENERY[k]).every(([a, v]) => gx[a] === v)) || 'custom';

  function mirrorRow(st, touched) {
    const set = v => {
      st.mirror = v;
      touched();
    };
    return optRow('Rear-view mirror', 'A mirror at the top of the picture with what is behind you, in every camera on your car',
      ['on', 'off'], () => (st.mirror === 'off' ? 'off' : 'on'), set, v => v.toUpperCase());
  }

  S.settings = o => {
    const el = h('div');
    const wrap = h('div', 'menu-wrap stage');
    if (!o.keep || !SD) SD = draftOf();
    const st = SD;
    wrap.innerHTML = `<div class="crumbs">OPTIONS</div><div class="h1">SETTINGS</div>`;
    const opts = h('div', 'opts');
    const items = [];
    const vols = [0, 0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9, 1];
    const pct = v => Math.round(v * 100) + '%';
    let col = opts;
    // one section at a time: the first row picks it, and left and right move between them
    const TABS = ['audio', 'display', 'aids', 'controls', 'graphics'], TAB_NAMES = { audio: 'SOUND', display: 'DISPLAY', aids: 'RACE AIDS', controls: 'CONTROLS', graphics: 'GRAPHICS' };
    const tab = TABS.includes(o.tab) ? o.tab : (o.keep && UI.setTab) || 'audio';
    UI.setTab = tab;
    let here = 'audio';
    const add = (r, sec) => { if (here !== tab) return; if (sec) col.appendChild(h('div', 'opt sec', sec)); col.appendChild(r.el); items.push(r); };
    { const r = optRow('Section', '', TABS, () => tab, v => { go('settings', { back: o.back, keep: true, tab: v }); }, v => TAB_NAMES[v]); r.el.classList.add('tabrow'); r.tabrow = true; col.appendChild(r.el); items.push(r); }
    add(optRow('Master volume', '', vols, () => st.master, v => { st.master = v; touched(); }, pct), 'AUDIO');
    add(optRow('Effects volume', '', vols, () => st.sfx, v => { st.sfx = v; touched(); }, pct));
    add(optRow('Music volume', 'Menus only', vols, () => st.music, v => { st.music = v; touched(); }, pct));
    // the engine: the synthesised voice, or recordings of real power units, one per engine maker
    add(optRow('Engine sound', 'Recorded: real F1 engine recordings, one per engine maker (Ferro, Meridian, Halcyon, Vanta)', ['synth', 'recorded'], () => st.engineSound || 'synth', v => { st.engineSound = v; touched(); }, v => (v === 'recorded' ? 'RECORDED' : 'SYNTHESISED')));
    // which engine sound this browser runs (the realistic worklet, or the basic stand-in and why)
    if (tab === 'audio') { const info = h('div', 'opt info', `<div class="on">Synthesised engine<small>${(F1.Audio && F1.Audio.A.engineInfo) || 'starts with the first key or tap'}</small></div><div></div>`); col.appendChild(info); }
    here = 'display';
    if (tab === 'display' && Skin.LIST) {
      const tb = h('div', 'btn', '<span>THEMES<small>The look of the menus and of the race HUD</small></span><span class="arrow">&#8594;</span>');
      tb.classList.add('th-open');
      col.appendChild(tb);
      items.push({ el: tb, activate: () => go('themes', { back: o.back }) });
    }
    add(optRow('Camera', '', F1.Game.CAMS, () => st.camera, v => { st.camera = v; touched(); }, v => F1.Game.CAM_NAMES[v] || v), 'DISPLAY');
    add(optRow('Camera zoom', '', [0.8, 0.9, 1, 1.1, 1.25], () => st.zoom, v => { st.zoom = v; touched(); }, v => Math.round(v * 100) + '%'));
    here = 'controls';
    add(optRow('Mobile mode', 'Touch controls in the race. Auto turns them on with a touch screen', ['auto', 'on', 'off'], () => st.mobile || 'auto', v => { st.mobile = v; touched(); }, v => v.toUpperCase()));
    add(optRow('Touch steering', 'Pad: slide a thumb. Tilt: turn the phone like a wheel', ['pad', 'tilt'], () => st.touchSteer || 'pad', v => { st.touchSteer = v; touched(); }, v => v.toUpperCase()));
    add(optRow('Pad sensitivity', 'How far the thumb slides for full lock', fineRange(0.25, 2.5, 0.05), () => st.tSens || 1, v => { st.tSens = v; touched(); }, v => Math.round(v * 100) + '%'));
    add(optRow('Tilt sensitivity', 'Full lock at 35 degrees of tilt at 100%', fineRange(0.25, 2.5, 0.05), () => st.tiltSens || 1, v => { st.tiltSens = v; touched(); }, v => Math.round(v * 100) + '%'));
    here = 'display';
    add(optRow('Road feel', 'The car shakes and nods over the road surface', [0, 0.6, 1, 1.5], () => (st.roadFeel == null ? 0.6 : st.roadFeel), v => { st.roadFeel = v; touched(); }, v => ({ 0: 'OFF', 0.6: 'LOW', 1: 'NORMAL', 1.5: 'STRONG' })[v]));
    add(optRow('Helmet vibration', 'How far the driver’s helmet shakes. With Road feel off, only a little remains', fineRange(0, 2.5, 0.1), () => (st.helmetShake == null ? 1 : st.helmetShake), v => { st.helmetShake = v; touched(); }, v => (v ? Math.round(v * 100) + '%' : 'OFF')));
    add(mirrorRow(st, touched));
    // (an old save's 'clear', see-through, taken out 2026-12-13, reads as hidden)
    add(optRow('Halo', 'In the cockpit and helmet cameras only: the bar in front of you shown or gone. Other cars keep theirs', ['on', 'off'], () => (st.halo === 'off' || st.halo === 'clear' ? 'off' : 'on'), v => { st.halo = v; touched(); }, v => ({ on: 'SHOWN', off: 'HIDDEN' })[v]));
    const setTcamFrame = v => {
      st.tcamFrame = v;
      touched();
    };
    add(optRow('T-cam angle', 'Broadcast: like Formula 1 on TV, with the wheel in view. Game: looks further ahead',
      ['broadcast', 'game'], () => st.tcamFrame || 'broadcast', setTcamFrame, v => v.toUpperCase()));
    // the T-cam's and the cockpit eye's position, each shifted by the player in three directions (js/render3d.js camShift)
    const camOff = (cam, k, v) => { const a = st.camOff && st.camOff[cam]; if (v === undefined) return (a && +a[k]) || 0; const o = st.camOff = Object.assign({}, st.camOff); o[cam] = [0, 1, 2].map(i => (a && +a[i]) || 0); o[cam][k] = v; touched(); };
    const cmF = v => (v > 0 ? '+' : '') + Math.round(v * 100) + ' CM';
    for (const [cam, nm, R] of [['tcam', 'T-cam', 0.5], ['cockpit', 'Cockpit camera', 0.3]]) for (const [k, dir, sub] of [[0, 'forward / back', 'Plus moves it forward'], [1, 'up / down', 'Plus moves it up'], [2, 'left / right', 'Plus moves it right']])
      add(optRow(nm + ' ' + dir, sub, fineRange(-R, R, 0.01), () => camOff(cam, k), v => camOff(cam, k, v), cmF));
    add(optRow('Cockpit head motion', 'The view reacts to braking, cornering and kerbs', [true, false], () => st.headMotion !== false, v => { st.headMotion = v; touched(); }, v => (v ? 'ON' : 'OFF')));
    add(optRow('Speed units', '', ['kmh', 'mph'], () => st.units, v => { st.units = v; touched(); }, v => (v === 'kmh' ? 'KM/H' : 'MPH')));
    add(optRow('Timing tower gaps', '', ['interval', 'leader'], () => st.gapMode, v => { st.gapMode = v; touched(); }, v => (v === 'interval' ? 'TO CAR AHEAD' : 'TO LEADER')));
    add(optRow('Name tags', 'Driver codes above nearby cars', [true, false], () => st.tags, v => { st.tags = v; touched(); }, v => (v ? 'ON' : 'OFF')));
    const setChat = v => {
      st.chat = v;
      touched();
    };
    add(optRow('Chat', 'Multiplayer: messages in players\u2019 own words. Off: you neither see nor write them. Quick messages stay',
      [true, false], () => st.chat !== false, setChat, v => (v ? 'ON' : 'OFF')));
    const onOff0 = v => (v ? 'ON' : 'OFF');
    here = 'aids';
    // Driving assists of the race in progress (simulation handling), changed at once: they act on the
    // player's car (and the race thread's copy of it) and become the defaults for the next race
    {
      const G = F1.Game, race = G && G.race, p = race && race.player;
      if (p && race.sim && G.state === 'race' && !G.spectate) {
        const setA = (k, v, rk, rv) => { p.assist[k] = v; if (G.simAct) G.simAct('set', p, ['assist', k], v); G.raceDefaults[rk] = rv; G.saveSettings && G.saveSettings(); };
        // (levels: the car's absL / tcL, with its old abs / tc fields kept in step, js/car.js aidLevels)
        const setL = (k, v) => { setA(k + 'L', v, k + 'L', v); setA(k, k === 'abs' ? v > 0 : v, k, k === 'abs' ? v > 0 : v); F1.Game.aidSync(G.raceDefaults); G.saveSettings && G.saveSettings(); };
        add(optRow('ABS', 'This race, at once. ' + ABS_TIP, AID_LV, () => p.assist.absL | 0, v => setL('abs', v), aidName), 'THIS RACE');
        add(optRow('Traction control', 'This race, at once. ' + TC_TIP, AID_LV, () => p.assist.tcL | 0, v => setL('tc', v), aidName));
        add(optRow('Steering limiter', 'This race, at once. ' + STEER_TIP, [true, false], () => !!p.assist.steerAssist, v => setA('steerAssist', v ? 1 : 0, 'steerAssist', v), onOff0));
      }
    }
    add(optRow('Race coach', 'Short tips in your first races. Each stops once you have seen it', [true, false], () => st.hints !== false, v => { st.hints = v; touched(); }, onOff0), 'RACE AIDS');
    add(optRow('Spotter', 'A bar at the edge of the screen when a car is alongside', [true, false], () => st.spotter !== false, v => { st.spotter = v; touched(); }, onOff0));
    add(optRow('HUD size', '', [0.85, 1, 1.15, 1.3], () => st.hudSize || 1, v => { st.hudSize = v; touched(); }, v => Math.round(v * 100) + '%'), 'ACCESSIBILITY');
    add(optRow('Colour-safe guide', 'Racing line and corner marks in colours that stay apart with colour blindness', [false, true], () => st.lineSafe === true, v => { st.lineSafe = v; touched(); }, onOff0));
    add(optRow('Camera shake', 'The jolt on impacts', [true, false], () => st.shake !== false, v => { st.shake = v; touched(); }, onOff0));
    here = 'controls';
    // fine steps: 0.05x apart below 1x, so a low-sensitivity setting can be found exactly
    add(optRow('Sensitivity', 'Right click in a race to switch mouse steering on. Hold left / right to scroll', fineRange(0.05, 1, 0.05).concat(fineRange(1.1, 3, 0.1)), () => st.mSens, v => { st.mSens = v; touched(); }, v => v.toFixed(2) + 'x'), 'MOUSE STEERING');
    add(optRow('Deadzone', 'Movement ignored around the centre', fineRange(0, 0.2, 0.01), () => st.mDead, v => { st.mDead = v; touched(); }, v => Math.round(v * 100) + '%'));
    add(optRow('Steering curve', 'Progressive is gentle near the centre', ['linear', 'progressive', 'aggressive'], () => st.mCurve, v => { st.mCurve = v; touched(); }, v => v.toUpperCase()));
    add(optRow('Self-centring', 'Pulls the wheel back when the mouse is still', fineRange(0, 4, 0.1), () => st.mCentre, v => { st.mCentre = v; touched(); }, v => (v ? v.toFixed(1) : 'OFF')));
    add(optRow('Smoothing', 'Time the steering takes to follow the mouse', fineRange(0, 0.2, 0.01), () => st.mSmooth, v => { st.mSmooth = v; touched(); }, v => (v ? Math.round(v * 1000) + ' MS' : 'OFF')));
    add(optRow('Invert', '', [false, true], () => st.mInvert, v => { st.mInvert = v; touched(); }, v => (v ? 'ON' : 'OFF')));
    add(optRow('Brake key', 'With ABS off: FOLLOWS SPEED lets the pedal off as the car slows, as a driver does, so a held key does not lock the fronts on a straight (it still can while turning, on kerbs, cold tyres or in the wet; with the FREER physics it eases off for turning and rain too). FULL is all or nothing', ['speed', 'full'], () => (st.keyBrake === 'full' ? 'full' : 'speed'), v => { st.keyBrake = v; touched(); }, v => ({ speed: 'FOLLOWS SPEED', full: 'FULL' })[v]), 'KEYBOARD');
    add(optRow('Key steering speed', 'How quickly A / D wind the steering on and off. A tap always nudges, a held key rolls onto the grip limit', fineRange(0.6, 1.6, 0.05), () => st.keySpeed || 1, v => { st.keySpeed = v; touched(); }, v => Math.round(v * 100) + '%'), 'KEYBOARD');
    add(optRow('Stick sensitivity', 'Above 100% reaches full lock before the stick does', fineRange(0.5, 2, 0.1), () => st.padSens || 1, v => { st.padSens = v; touched(); }, v => Math.round(v * 100) + '%'), 'GAMEPAD');
    add(optRow('Stick deadzone', 'Movement ignored around the centre', fineRange(0, 0.3, 0.02), () => (st.padDead == null ? 0.08 : st.padDead), v => { st.padDead = v; touched(); }, v => Math.round(v * 100) + '%'));
    add(optRow('Stick curve', 'Progressive is gentler around the centre, for high-speed corners', [1, 1.5, 2.2], () => st.padCurve || 1, v => { st.padCurve = v; touched(); }, v => ({ 1: 'LINEAR', 1.5: 'PROGRESSIVE', 2.2: 'STRONG' })[v] || v));
    add(optRow('Stick smoothing', 'Rounds off quick stick movements before they reach the steering', [0, 0.5, 1, 2], () => (st.padSmooth == null ? 1 : st.padSmooth), v => { st.padSmooth = v; touched(); }, v => ({ 0: 'OFF', 0.5: 'LOW', 1: 'STANDARD', 2: 'HIGH' })[v]));
    if (tab === 'controls') {
      const wb = h('div', 'btn gap', '<span>WHEEL SETTINGS</span><span class="arrow">&#8594;</span>');
      col.appendChild(wb);
      items.push({ el: wb, activate: () => go('wheel', { back: o.back, from: 'settings' }) });
    }
    // graphics: a preset sets everything below it; touching any single option makes it CUSTOM
    if (tab === 'graphics' && F1.R3 && document.body.classList.contains('three')) {
      here = 'graphics';
      const gx = st.gfx, P = F1.Game.GFX_PRESETS;
      const onOff = v => (v ? 'ON' : 'OFF');
      const setG = (k, v) => { gx[k] = v; gx.preset = 'custom'; touched(); };
      add(optRow('Quality preset', 'Rock and Potato are for phones and integrated graphics, and restart the game', ['rock', 'potato', 'low', 'medium', 'high', 'ultra', 'custom'], () => gx.preset, v => {
        if (v === 'custom') { gx.preset = 'custom'; touched(); return; }
        // (potato and rock have the plain depth buffer: applying one restarts the game)
        Object.assign(gx, P[v], { preset: v }); st.autoStep = 0; touched();
      }, v => v.toUpperCase()), 'GRAPHICS');
      add(optRow('Auto quality', 'Lowers the graphics in a race if the frame rate drops. Choosing a preset starts it again', [true, false], () => st.autoQ !== false, v => { st.autoQ = v; st.autoStep = 0; touched(); }, onOff));
      add(optRow('Frame rate target', 'What Auto quality holds', [30, 45, 60, 90, 120], () => st.autoTarget || 60, v => { st.autoTarget = v; touched(); }, v => v + ' FPS'));
      add(optRow('Post-processing', 'HDR pipeline. Off is fastest', [true, false], () => gx.post, v => setG('post', v), onOff));
      add(optRow('Scenery', 'Tree density, trackside boards and distant hills', ['full', 'reduced', 'sparse', 'minimal'], () => sceneryOf(gx), v => { Object.assign(gx, SCENERY[v], { scenery: v }); gx.preset = 'custom'; touched(); }, v => v.toUpperCase()));
      add(optRow('Render scale', 'Above 100% supersamples', [0.4, 0.5, 0.7, 0.75, 1, 1.25, 1.5], () => gx.scale, v => setG('scale', v), v => Math.round(v * 100) + '%'));
      add(optRow('Anti-aliasing', '', [0, 2, 4, 8], () => gx.msaa, v => setG('msaa', v), v => (v ? 'MSAA ' + v + 'X' : 'OFF')));
      add(optRow('Temporal anti-aliasing', 'Smooths shimmer on fences, grass and kerbs', [true, false], () => gx.taa, v => setG('taa', v), onOff));
      add(optRow('FXAA', 'Smooths the edges left in the finished picture', [true, false], () => gx.fxaa, v => setG('fxaa', v), onOff));
      add(optRow('Shadows', '', ['off', 'low', 'medium', 'high', 'ultra'], () => gx.shadows, v => setG('shadows', v), v => v.toUpperCase()));
      add(optRow('Ambient occlusion', 'Contact shadowing in creases', [true, false], () => gx.ssao, v => setG('ssao', v), onOff));
      add(optRow('Bloom', 'Glow from bright highlights', [true, false], () => gx.bloom, v => setG('bloom', v), onOff));
      add(optRow('Sun shafts', '', [true, false], () => gx.shafts, v => setG('shafts', v), onOff));
      add(optRow('Motion blur', 'Camera motion only', [true, false], () => gx.motion, v => setG('motion', v), onOff));
      add(optRow('Lens effects', 'Vignette, chromatic aberration, grain', [true, false], () => gx.lens, v => setG('lens', v), onOff));
      add(optRow('Tone mapping', 'AgX keeps bright colours natural', ['agx', 'aces'], () => gx.tone, v => setG('tone', v), v => (v === 'agx' ? 'AGX' : 'ACES FILMIC')));
      add(optRow('AgX contrast', 'Deeper shadows and brighter highlights, mid grey unchanged. AgX only', [-0.1, 0, 0.1, 0.2, 0.3, 0.4], () => gx.agxContrast || 0, v => { gx.agxContrast = v; touched(); }, v => (v ? (v > 0 ? '+' : '') + Math.round(v * 100) + '%' : 'DEFAULT')));
      add(optRow('Exposure', '', [-1, -0.5, 0, 0.5, 1], () => gx.ev, v => { gx.ev = v; touched(); }, v => (v > 0 ? '+' : '') + v.toFixed(1) + ' EV'));
      const adv = h('div', 'btn gap', '<span>ADVANCED GRAPHICS</span><span class="arrow">&#8594;</span>');
      opts.appendChild(adv);
      items.push({ el: adv, activate: () => go('gfxadv', { back: o.back }) });
    }
    const ap = applyButton(opts, items, () => refresh());
    const back = h('div', 'btn', '<span>BACK</span><span class="arrow">&#8592;</span>');
    opts.appendChild(back);
    items.push({ el: back, activate: () => doBack() });
    function touched() { items.forEach(i => i.render && i.render()); ap.update(); }
    function refresh() { items.forEach(i => i.render && i.render()); ap.update(); }
    opts.classList.add('opts-one');
    wrap.appendChild(opts);
    el.appendChild(wrap);
    el.appendChild(foot([['&#8593;&#8595;', 'select'], ['&#8592;&#8594;', 'change'], ['ESC', 'back']]));
    const doBack = () => { if (!ap.leave()) return; if (o.back === 'pause') F1.Game.showPause(); else go(o.back || 'main'); };
    return { el, items, back: doBack, sections: { names: TABS.map(k => TAB_NAMES[k]), ids: TABS, at: TABS.indexOf(tab), set: k => { Audio.ui.move(); go('settings', { back: o.back, keep: true, tab: TABS[(k + TABS.length) % TABS.length] }); } } };
  };

  // ---------- themes ----------
  // The look of the menus and that of the race HUD (js/skins.js), chosen apart. A card in use, on this device, or
  // still to be downloaded; a pick downloads it (its card shows how far) and puts it on, this screen with it.
  const mbF = b => (b >= 1048576 ? (b / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(b / 1024)) + ' KB');
  // (the download under way: { id, p } and the last one that failed: { id, why }. They outlive the screen)
  let thBusy = null, thBad = null, thShow = null;
  const TH_WHY = { net: ['No connection', 'It could not be downloaded. Check the connection and try again'], old: ['Restart needed', 'The game has been updated. Reload the page, then pick it again'] };
  // What goes wrong on the way, the browser's store refusing for one, is told like a lost connection: the card used to
  // stay on "Downloading" for good, and could not be picked again
  function brokeOff(e) {
    console.error('theme:', e);
    return 'net';
  }
  S.themes = o => {
    const el = h('div'), wrap = h('div', 'menu-wrap stage');
    wrap.innerHTML = '<div class="crumbs">OPTIONS  /  DISPLAY</div><div class="h1">THEMES</div>';
    const items = [], cards = [], say = h('div', 'th-say', '<b></b><span></span><small></small>');
    const set = (cls, title) => { const s = h('div', 'th-set ' + cls, `<div class="th-h">${title}</div>`), r = h('div', 'th-row'); s.appendChild(r); wrap.appendChild(s); return r; };
    const card = (row, k) => {
      const e = h('div', 'th-card' + (k.id ? '' : ' match'), `<div class="th-pic"><img alt="" draggable="false"></div><div class="th-nm">${k.name}</div><div class="th-st"></div>`);
      e.dataset.id = k.id || 'match';
      const c = Object.assign(k, { el: e, img: e.querySelector('img'), st: e.querySelector('.th-st'), far: 0 });
      row.appendChild(e); cards.push(c);
      items.push({ el: e, activate: () => pickOne(c), onFocus: () => tell(c) });
    };
    const ui = set('th-ui', 'Menus'), hud = set('th-hud', 'Race HUD');
    for (const t of Skin.LIST) card(ui, { kind: 'ui', id: t.id, name: t.name, say: t.say });
    card(hud, { kind: 'hud', id: null, name: 'Same as menus', say: 'The HUD that belongs to the theme of the menus' });
    for (const t of Skin.HUDLIST) card(hud, { kind: 'hud', id: t.id, name: t.name, say: t.hud });
    wrap.appendChild(say);
    const back = h('div', 'btn', '<span>BACK</span><span class="arrow">&#8592;</span>');
    wrap.appendChild(back);
    items.push({ el: back, activate: () => doBack() });
    const inUse = c => (c.kind === 'ui' ? Skin.id === c.id : Skin.hudPick === c.id);
    const bad = c => (c.kind === 'ui' && thBad && thBad.id === c.id ? TH_WHY[thBad.why] : null);
    function tell(c) {
      const [b, t, s] = say.children, load = c.kind === 'ui' && thBusy && thBusy.id === c.id, w = bad(c);
      b.textContent = c.name; t.textContent = c.say;
      s.textContent = load ? 'Downloading. It switches over when it is ready' : w ? w[1] : inUse(c) ? 'In use' : c.far ? mbF(c.far) + ' to download, once' : 'Ready to use';
    }
    function render() {
      for (const c of cards) {
        const load = c.kind === 'ui' && thBusy && thBusy.id === c.id, w = !load && bad(c), use = inUse(c), far = !load && !w && !use && c.far;
        for (const [k, on] of [['busy', load], ['fail', w], ['use', use], ['far', far]]) c.el.classList.toggle(k, !!on);
        if (load) c.el.style.setProperty('--p', thBusy.p.toFixed(3));
        const t = load ? Math.round(thBusy.p * 100) + ' %' : w ? w[0] : use ? 'In use' : far ? mbF(c.far) : '';
        if (c.st.textContent !== t) c.st.textContent = t;
        // (the partner's picture stands on the card that follows the menus)
        const src = `assets/ui/themes/${c.kind}-${c.id || Skin.partner(Skin.id || Skin.DEFAULT)}.webp`;
        if (c.img.getAttribute('src') !== src) c.img.setAttribute('src', src);
      }
      const at = UI.cur && UI.cur.el === el ? items[UI.focus] : null, c = at && cards.find(x => x.el === at.el);
      if (c) tell(c);
    }
    async function pickOne(c) {
      if (c.kind === 'hud') { await Skin.hudUse(c.id); if (thShow) thShow(); return; }
      if (thBusy && thBusy.id === c.id) return;
      const me = thBusy = { id: c.id, p: 0 }; thBad = null;
      if (thShow) thShow();
      // (never under a loading screen: the new look waits for the next menu, or for the race to be under way)
      const onP = p => {
        me.p = p;
        if (thBusy === me && thShow) thShow();
      };
      const mayChange = () => !UI.cur || UI.cur.id !== 'loading';
      const r = await Skin.fetchAnd(c.id, onP, mayChange).catch(brokeOff);
      if (thBusy === me) thBusy = null;
      if (TH_WHY[r]) thBad = { id: c.id, why: r };
      if (thShow) thShow();
    }
    thShow = render;
    for (const c of cards) if (c.kind === 'ui' && Skin.about) Skin.about(c.id).then(a => { c.far = a.here ? 0 : a.bytes; render(); }, () => {});
    render();
    tell(cards.find(inUse));
    el.appendChild(wrap);
    el.appendChild(foot([['&#8593;&#8595;&#8592;&#8594;', 'select'], ['ENTER', 'use'], ['ESC', 'back']]));
    const doBack = () => { thBad = null; go('settings', { back: o.back, keep: true, tab: 'display' }); };
    return { el, items, nav: 'spatial', focus: Math.max(0, cards.findIndex(inUse)), pickable: false, back: doBack };
  };

  // ---------- advanced graphics ----------
  // Every setting that trades speed for looks, grouped. Each edits the settings draft (see
  // APPLY above) and turns the preset to CUSTOM.
  const pctF = v => Math.round(v * 100) + '%', onOffF = v => (v ? 'ON' : 'OFF'), mF = v => v + ' M', allM = v => (v ? v + ' M' : 'ALL');
  const capsF = v => v.toUpperCase(), DETAIL = F1.GfxDetail.VALUES;
  const ADV_ROWS = [
    ['RESOLUTION AND FRAME RATE'],
    ['scale', 'Render scale', 'Resolution the 3D scene is drawn at', [0.3, 0.4, 0.5, 0.6, 0.7, 0.75, 0.9, 1, 1.25, 1.5, 2], pctF],
    ['dprCap', 'Pixel density cap', 'Phones have 2 to 3 pixels per point. 1x is far faster', [1, 1.5, 2, 3], v => v + 'X'],
    ['fpsCap', 'Frame rate limit', 'A lower limit saves battery and heat', [0, 30, 45, 60, 90, 120], v => (v ? v + ' FPS' : 'OFF')],
    ['msaa', 'Anti-aliasing', 'Needs post-processing', [0, 2, 4, 8], v => (v ? 'MSAA ' + v + 'X' : 'OFF')],
    ['taa', 'Temporal anti-aliasing', 'Smooths shimmer on fences, grass and kerbs. Needs post-processing', [true, false], onOffF],
    ['fxaa', 'FXAA', 'Smooths the edges left in the finished picture. Needs post-processing', [true, false], onOffF],
    ['drs', 'Dynamic resolution', 'Lowers the render scale a little to hold the frame rate target (with Auto quality on)', [true, false], onOffF],
    ['depthMode', 'Depth buffer',
      'Plain is faster on phones and old graphics chips, but the view ends at 3 km. Restarts the game', DETAIL.depthMode, capsF],
    ['aniso', 'Texture filtering', 'Road and kerb sharpness at a glancing angle', [1, 2, 4, 8, 16], v => (v === 1 ? 'BILINEAR' : v + 'X ANISOTROPIC')],
    ['LIGHTING AND SHADOWS'],
    ['materials', 'Surface materials',
      'How road, grass, walls and cars take the light. Simple is much faster, Full has finer wear, reflections and shadow edges',
      DETAIL.materials, capsF],
    ['skySize', 'Sky sharpness', 'Size of the sky’s photograph. Applies on the next race', DETAIL.skySize, v => v / 1024 + 'K'],
    ['shadows', 'Shadows', 'Number and size of the sun shadow slices, always one with simple materials. The higher steps cost speed on simple graphics chips. High and Ultra add sharp car shadows from the floodlights', ['off', 'low', 'medium', 'high', 'ultra'], v => v.toUpperCase()],
    ['shadowRes', 'Shadow resolution', 'Sharpness of shadow edges', [0.5, 0.75, 1, 1.5, 2], pctF],
    ['shadowDist', 'Shadow distance', 'How far from the camera shadows reach', [0.5, 0.75, 1, 1.5, 2], pctF],
    ['shadowSoft', 'Shadow softness', '', [0.5, 1, 1.5, 2, 3], pctF],
    ['ssao', 'Ambient occlusion', 'Contact shadow in creases. Needs post-processing', [true, false], onOffF],
    ['carSelfShade', 'Car self-shade', 'The car’s own shade in its recesses, traced once while loading. Applies on the next circuit', [true, false], onOffF],
    ['roadShade', 'Road shade', 'Shade on the road from walls, stands and buildings, traced while the circuit loads. Needs post-processing. Applies on the next circuit', [true, false], onOffF],
    ['carShade', 'Car shade', 'The shade under the cars. Traced works it out live from the car\u2019s shape; Baked uses the same trace made once while loading, as it always is without post-processing', ['traced', 'baked', 'boxes'], v => v.toUpperCase()],
    ['liveRefl', 'Live reflections', 'The cars reflect the scenery round them, tunnels and buildings included, every frame. Fine uses a more detailed copy of the scenery', [0, 1, 2], v => (v ? (v >= 2 ? 'FINE' : 'ON') : 'OFF')],
    ['aoSamples', 'Occlusion quality', 'Samples per pixel', [6, 8, 10, 16, 24], v => v + ' SAMPLES'],
    ['aoStrength', 'Occlusion strength', 'Of the F7 panel\'s value', [0.5, 0.7, 0.85, 1, 1.2], pctF],
    ['POST-PROCESSING'],
    ['post', 'Post-processing', 'HDR pipeline. Off is fastest and turns off everything below', [true, false], onOffF],
    ['bloom', 'Bloom', 'Glow from bright highlights', [true, false], onOffF],
    ['bloomK', 'Bloom strength', '', [0.03, 0.06, 0.1, 0.15], v => Math.round(v / 0.06 * 100) + '%'],
    ['shafts', 'Sun shafts', '', [true, false], onOffF],
    ['shaftK', 'Sun shaft strength', '', [0.2, 0.45, 0.7, 1], v => Math.round(v / 0.45 * 100) + '%'],
    ['motion', 'Motion blur', 'Camera motion and moving cars', [true, false], onOffF],
    ['wheelBlur', 'Spinning wheel blur', 'The wheels blur round as they turn. Needs motion blur', [true, false], onOffF],
    ['shutter', 'Motion blur amount', 'Shutter angle. 360 blurs the most', [90, 180, 270, 360], v => v + ' DEG'],
    ['lens', 'Lens effects', 'Vignette, chromatic aberration', [true, false], onOffF],
    ['onboardCam', 'Onboard camera look',
      'The camera on the car looks like Formula 1\u2019s own broadcast, or clean. Needs post-processing',
      ['broadcast', 'clean'], capsF],
    ['lensRain', 'Rain on the lens', 'Drops on onboard and chase cameras in the wet. Needs post-processing', [true, false], onOffF],
    ['lensDist', 'Lens distortion', 'Each camera looks through a real measured lens: its distortion, colour fringing and vignetting. The TV cameras are long lenses and keep lines straight', [true, false], onOffF],
    ['flare', 'Glare and lens flare', 'Star spikes and ghosts from the sun, and a veil of stray light. Needs bloom', [true, false], onOffF],
    ['halation', 'Halation', 'A soft red-orange rim round the brightest highlights, as film gives. Needs bloom', [true, false], onOffF],
    ['grain', 'Sensor noise', 'The camera\u2019s own noise, modelled on real sensors: fine in daylight, stronger in shade and at night, with colour speckle on the single-sensor onboard cameras', [true, false], onOffF],
    ['tone', 'Tone mapping', 'AgX keeps bright colours natural', ['agx', 'aces'], v => (v === 'agx' ? 'AGX' : 'ACES FILMIC')],
    ['agxContrast', 'AgX contrast', 'Deeper shadows and brighter highlights, mid grey unchanged. AgX only', [-0.1, 0, 0.1, 0.2, 0.3, 0.4], v => (v ? (v > 0 ? '+' : '') + Math.round(v * 100) + '%' : 'DEFAULT'), true],
    ['ev', 'Exposure', '', [-1, -0.5, 0, 0.5, 1], v => (v > 0 ? '+' : '') + v.toFixed(1) + ' EV', true],
    ['TREES AND GRASS'],
    ['trees', 'Tree density', 'Share of the trees drawn', [0, 0.12, 0.33, 0.6, 1], pctF],
    ['treeDist', 'Tree draw distance', '', [400, 700, 1200, 2000, 0], allM],
    ['treeModels', 'Tree detail', 'Simple draws lighter trees, and flat ones from 80 m', DETAIL.treeModels, capsF],
    ['forests', 'Hill forests', 'The woods on the hills round the circuit: how many trees, and how far out', DETAIL.forests, capsF],
    ['grass', '3D grass', 'Blades around the camera on parkland circuits', [true, false], onOffF],
    ['grassDensity', 'Grass density', 'How closely the tufts stand', [0.3, 0.45, 0.6, 0.75, 0.85, 1], pctF],
    ['grassLod', 'Grass detail distance', 'How far the finest tufts reach (half of this), and with them the coarser ones beyond', [6, 9, 13, 17, 22], mF],
    ['grassDist', 'Grass draw distance', 'The most 3D grass reaches; past about 70 m a tuft is smaller than a pixel and the ground carries on', [25, 40, 56, 70, 90, 120, 150, 180, 220], mF],
    ['CIRCUIT AND SURROUNDINGS'],
    ['viewDist', 'View distance', 'The fog closes in to meet it. With the plain depth buffer it stops at 3 km', [1600, 2400, 3000, 5000, 8000, 14000], v => (v / 1000).toFixed(1) + ' KM'],
    ['trackside', 'Trackside detail',
      'How soon barriers, stands, pit buildings and lamps turn to simpler models. Tunnels and lamps change on the next race',
      DETAIL.trackside, capsF],
    ['crowdDist', 'Modelled spectators',
      'How far into the stands people are figures. Beyond that the crowd is painted', DETAIL.crowdDist, v => (v ? v + ' M' : 'OFF')],
    ['boards', 'Trackside boards', 'Marker boards before the corners', [true, false], onOffF],
    ['backdrop', 'Distant hills', 'Needs a long view distance', [true, false], onOffF],
    ['cityDetail', 'City detail',
      'Buildings, streets, quays and traffic of the city circuits. Applies on the next race', DETAIL.cityDetail, capsF],
    ['skyline', 'City skyline',
      'Towers behind the circuit. Simple keeps only those of city circuits. Applies on the next race', DETAIL.skyline, capsF],
    ['countryside', 'Countryside detail', 'Fields, farms, yards and power lines. Applies on the next race', DETAIL.countryside, capsF],
    ['water', 'Water and boats',
      'Full has ripples, the harbour mirrored in the water (needs post-processing) and detailed boats. Applies on the next race',
      DETAIL.water, capsF],
    ['imported', 'Imported tracks',
      'Light starts them in Slipstream’s scenery. Only Full keeps their pictures at full size. Applies on the next race',
      DETAIL.imported, capsF],
    ['trackCache', 'Circuits kept ready',
      'Graphics memory for circuits already driven, which then load at once', DETAIL.trackCache, v => (v ? v + ' MB' : 'OFF')],
    ['CARS'],
    ['carModels', 'Car and crew detail',
      'Simple thins the models of the cars, and of the pit crews from closer by', DETAIL.carModels, capsF],
    ['carNearMax', 'Cars in full detail', 'The most cars that have their full model at the same time', DETAIL.carNearMax, v => v + ' CARS'],
    ['carNear', 'Full detail up to', 'Distance a car keeps its full model', [2.5, 6, 12, 22, 34, 50, 100], mF],
    ['carFar', 'Simple model beyond', 'One draw call per car, no livery detail', [9, 20, 30, 40, 60, 90, 130, 300, 1000], mF],
    ['carDraw', 'Car draw distance', 'Further cars are not drawn', [150, 250, 350, 600, 0], allM],
    ['dispHz', 'Wheel display refresh', 'The screen on the steering wheel in the cockpit', [0, 4, 6, 8, 12, 20, 30], v => (v ? v + ' HZ' : 'FROZEN')],
    ['EFFECTS'],
    ['particles', 'Smoke and sparks', 'Particles alive at once', [0, 150, 300, 500, 900, 1500], v => (v ? String(v) : 'OFF')],
    ['skids', 'Skid marks', 'Marks kept on the track', [0, 1500, 3000, 4500, 9000], v => (v ? String(v) : 'OFF')],
    ['debris', 'Crash debris', 'Loose parts kept on the track', [0, 10, 20, 40, 80], v => (v ? String(v) : 'OFF')],
    ['rainK', 'Rain density', 'Drops drawn in wet weather', [0.25, 0.4, 0.6, 1], pctF],
    ['SIMULATION'],
    ['simWorker', 'Physics thread', 'The race simulation on its own CPU thread: a faster, steadier frame rate, one frame more input delay. Applies on the next race', [false, true], v => (v ? 'OWN THREAD' : 'MAIN THREAD')],
    ['physModel', 'Physics model', 'FREER, the default: a detailed 2026 car (tyres, brakes, engine, gearbox, differential, suspension) with cornering grip close to a real pole lap. It turns in well on the brakes and rolls on when you lift, and a wheel braked too hard lets go at once and needs half the pedal to turn again. OVERHAUL: the same car with a tenth less cornering grip, steadier off the throttle and gentler when a wheel locks. EARLIER: the older, simpler physics. Several players always race on FREER. Applies on the next race',
      ['free', 'v2', 'classic'], v => ({ free: 'FREER', classic: 'EARLIER' })[v] || 'OVERHAUL', true],
    ['physLod', 'Distant AI physics', 'Half rate past the distance below. Close racing is untouched', [false, true], v => (v ? 'HALF RATE' : 'FULL')],
    ['physLodDist', 'Half rate beyond', '', [100, 150, 250, 400], mF],
    ['catchup', 'Slow motion below', 'When the device falls behind: slow the game instead of stuttering', [40, 12, 8], v => ({ 40: 'OFF', 12: '20 FPS', 8: '30 FPS' })[v] || v],
  ];
  // the first group of the second column
  const COLUMN_BREAK = 'TREES AND GRASS';
  S.gfxadv = o => {
    const el = h('div');
    const wrap = h('div', 'menu-wrap stage');
    if (!SD) SD = draftOf();
    const gx = SD.gfx;
    wrap.innerHTML = `<div class="crumbs">OPTIONS  /  SETTINGS</div><div class="h1">ADVANCED GRAPHICS</div>`;
    const c1 = h('div', 'opts'), c2 = h('div', 'opts'), items = [];
    let col = c1, sec = null;
    ADV_ROWS.forEach(r => {
      if (r.length === 1) { sec = r[0]; if (sec === COLUMN_BREAK) col = c2; return; }
      const [k, label, sub2, values, fmt, keepPreset] = r;
      const row = optRow(label, sub2, values, () => gx[k], v => { gx[k] = v; if (!keepPreset) gx.preset = 'custom'; touched(); }, fmt);
      if (sec) { col.appendChild(h('div', 'opt sec', sec)); sec = null; }
      col.appendChild(row.el); items.push(row);
    });
    const pre = h('div', 'opt sec', 'PRESET  ' + '<b class="adv-pre"></b>'), preName = pre.querySelector('.adv-pre'); // (kept here: a theme may put it elsewhere)
    c1.insertBefore(pre, c1.firstChild);
    const ap = applyButton(c2, items, () => touched());
    const back = h('div', 'btn', '<span>BACK</span><span class="arrow">&#8592;</span>');
    c2.appendChild(back);
    items.push({ el: back, activate: () => doBack() });
    function touched() { items.forEach(i => i.render && i.render()); preName.textContent = gx.preset.toUpperCase(); ap.update(); }
    touched();
    const two = h('div', 'two adv');
    c1.style.maxWidth = c2.style.maxWidth = '';
    two.appendChild(c1); two.appendChild(c2);
    wrap.appendChild(two);
    el.appendChild(wrap);
    el.appendChild(foot([['&#8593;&#8595;', 'select'], ['&#8592;&#8594;', 'change'], ['ESC', 'back']]));
    // back to the settings screen with the draft kept
    const doBack = () => go('settings', { back: o.back, keep: true });
    return { el, items, back: doBack };
  };

  S.controls = o => {
    const el = h('div');
    const wrap = h('div', 'menu-wrap stage');
    wrap.innerHTML = `<div class="crumbs">OPTIONS</div><div class="h1">CONTROLS</div>`;
    const k = s => s.split(' ').map(x => `<span class="key">${x}</span>`).join('');
    const rows = (arr) => arr.map(([a, b]) => `<div class="ctl"><span>${a}</span><span class="k">${k(b)}</span></div>`).join('');
    const g = h('div', 'ctl-grid');
    const touch = document.body.classList.contains('mobile'), touchRows = touch ? `<div class="crumbs c-first">TOUCH</div>${rows([['Steer', 'LEFT PAD'], ['Gas / brake', 'RIGHT PEDALS'], ['Overtake / pit', 'OVT PIT'], ['Camera / pause', 'CAM II']])}` : '';
    g.innerHTML = `<div>${touchRows}<div class="crumbs ${touch ? 'c-next' : 'c-first'}">DRIVING</div>${(() => { const K = F1.Game.keyName; return rows([['Throttle', K('thr') + ' &#8593;'], ['Brake / reverse', K('brk') + ' &#8595;'], ['Steer', K('left') + ' ' + K('right')], ['Flashback (hold)', K('flash')], ['Overtake mode (simulation)', K('drs')], ['Shift up / down (manual)', K('up') + ' ' + K('down')], ['Pit strategy (simulation)', K('pit')], ['Reset car (simulation: when stuck)', K('reset')], ['Quick message (multiplayer), then 1 to 8', K('msg')]]); })()}</div>
      <div><div class="crumbs c-first">GENERAL</div>${rows([['Pause', 'ESC'], ['Camera mode', 'C'], ['Tilt camera', '- / +'], ['Turn camera', '[ / ]'], ['Reset camera angle', '\\'], ['Zoom near / standard / far', 'Z'], ['Mouse steering on / off', 'RMB'], ['Mute', 'M'], ['Hide HUD', 'H'], ['Menu select', 'ENTER'], ['Back', 'ESC']])}
      <div class="crumbs c-next">GAMEPAD</div>${rows([['Steer', 'LS'], ['Throttle / brake', 'RT LT'], ['Overtake / pit', 'A Y'], ['Gears', 'RB LB'], ['Flashback', 'VIEW'], ['Reset car', 'X'], ['Quick message (multiplayer)', 'D-PAD'], ['Pause', 'START']])}
      <div class="crumbs c-next">RACING WHEEL</div>${rows([['Calibrate, map buttons, force feedback', 'WHEEL SETTINGS']])}</div>`;
    wrap.appendChild(g);
    const kb = h('div', 'btn nar', '<span>CHANGE KEYS</span><span class="arrow">&#8594;</span>');
    wrap.appendChild(kb);
    const wb = h('div', 'btn nar', '<span>WHEEL SETTINGS</span><span class="arrow">&#8594;</span>');
    wrap.appendChild(wb);
    const back = h('div', 'btn nar', '<span>BACK</span><span class="arrow">&#8592;</span>');
    wrap.appendChild(back);
    el.appendChild(wrap);
    const doBack = () => { if (o.back === 'pause') F1.Game.showPause(); else go(o.back || 'main'); };
    return { el, items: [{ el: kb, activate: () => go('keys', { back: o.back }) }, { el: wb, activate: () => go('wheel', { back: o.back, from: 'controls' }) }, { el: back, activate: doBack }], back: doBack, top: true, page: true };
  };

  // ---------- keyboard mapping ----------
  S.keys = o => {
    const el = h('div');
    const wrap = h('div', 'menu-wrap stage');
    wrap.innerHTML = '<div class="crumbs">CONTROLS</div><div class="h1">KEYBOARD</div>';
    const G0 = F1.Game, list = h('div', 'opts km');
    const items = [];
    const rows = G0.ACTIONS.map(([id, name]) => {
      const e = h('div', 'opt', `<div class="on">${name}</div><div class="km-k"></div>`), k = e.querySelector('.km-k');
      const render = () => { k.innerHTML = `<span class="key">${G0.keyName(id)}</span>`; };
      render();
      list.appendChild(e);
      const it = { el: e, render, activate: () => {
        if (G0.capture) G0.capture('Escape'); // (another row was waiting)
        k.textContent = 'PRESS A KEY';
        e.classList.add('wait');
        G0.capture = code => { e.classList.remove('wait'); if (code !== 'Escape') G0.bindKey(id, code); rows.forEach(r => r.render()); };
      } };
      items.push(it);
      return it;
    });
    wrap.appendChild(list);
    const rs = h('div', 'btn nar km-reset', '<span>RESET TO DEFAULTS</span><span class="arrow">&#8635;</span>');
    wrap.appendChild(rs);
    items.push({ el: rs, activate: () => { G0.bindsReset(); rows.forEach(r => r.render()); } });
    const back = h('div', 'btn nar', '<span>BACK</span><span class="arrow">&#8592;</span>');
    wrap.appendChild(back);
    const doBack = () => { G0.capture = null; go('controls', { back: o.back }); };
    items.push({ el: back, activate: doBack });
    el.appendChild(wrap);
    el.appendChild(foot([['&#8593;&#8595;', 'select'], ['ENTER', 'change'], ['ESC', 'back']]));
    return { el, items, back: doBack };
  };

  // ---------- racing wheel ----------
  // Settings > Wheel: the connected wheel with its live inputs, the F1-game input settings,
  // force feedback, and the way to the calibration and the button mapping. Changes save at once.
  // Each screen polls the wheel itself while it is up (a loop that ends with the screen).
  function live(el, fn) {
    const loop = () => { if (!el.isConnected && el.dataset.started) return; el.dataset.started = 1; fn(); requestAnimationFrame(loop); };
    requestAnimationFrame(loop);
  }
  const range = (a, b, st) => { const r = []; for (let v = a; v <= b + 1e-9; v += st) r.push(Math.round(v * 100) / 100); return r; };
  const meter = (label, cls) => `<div class="wh-m ${cls || ''}"><span class="wh-l">${label}</span><div class="wh-bar"><i class="raw"></i><i class="out"></i></div><b class="wh-v"></b></div>`;
  function setMeter(m, raw, out, txt) {
    m.querySelector('.raw').style.width = (U.clamp(raw, 0, 1) * 100) + '%';
    m.querySelector('.out').style.width = (U.clamp(out, 0, 1) * 100) + '%';
    m.querySelector('.wh-v').textContent = txt;
  }
  function wheelBack(o) {
    if (o.from === 'settings') go('settings', { back: o.back, keep: true });
    else if (o.from === 'controls') go('controls', { back: o.back });
    else if (o.back === 'pause') F1.Game.showPause();
    else go(o.back || 'main');
  }
  S.wheel = o => {
    const W = F1.Wheel, G2 = F1.Game;
    const el = h('div');
    const wrap = h('div', 'menu-wrap stage');
    wrap.innerHTML = `<div class="crumbs">OPTIONS  /  CONTROLS</div><div class="h1">WHEEL</div>`;
    const dev = W.find(W.pads());
    const items = [];
    const c1 = h('div', 'opts'), c2 = h('div', 'opts');
    const save = () => G2.saveSettings();
    const add = (col, row, sec) => { if (sec) col.appendChild(h('div', 'opt sec', sec)); col.appendChild(row.el); items.push(row); };
    const button = (col, label, fn, arrow) => { const b = h('div', 'btn', `<span>${label}</span><span class="arrow">${arrow || '&#8594;'}</span>`); col.appendChild(b); const it = { el: b, activate: fn }; items.push(it); return b; };
    // the device and its live inputs
    const panel = h('div', 'wh-dev');
    panel.innerHTML = `<div class="wh-name"></div><div class="wh-st"></div>
      <div class="wh-steer"><div class="wh-l">STEERING</div><div class="wh-sbar"><i class="lock"></i><i class="mid"></i><i class="pos"></i></div><b class="wh-deg"></b></div>
      ${meter('THROTTLE', 'thr')}${meter('BRAKE', 'brk')}${meter('CLUTCH', 'clu')}<div class="wh-ffb"></div>`;
    c1.appendChild(panel);
    const name = panel.querySelector('.wh-name'), stat = panel.querySelector('.wh-st'), ffbEl = panel.querySelector('.wh-ffb');
    const all = W.pads();
    if (!dev) {
      name.textContent = 'NO WHEEL FOUND';
      stat.textContent = all.length ? 'A controller is connected but it does not look like a wheel. If it is one, set it below.' : 'Plug the wheel in, then turn it or press a pedal: browsers only report a device once it is used.';
      panel.classList.add('none');
      // a device the detection missed (or a pad it took for a wheel) can be set by hand
      all.forEach(gp => {
        const d = W.ids(gp), cfg = W.cfgOf();
        add(c1, optRow('Use as', esc(d.name), ['pad', 'wheel'], () => (cfg.force[d.key] || (W.isWheel(gp, cfg) ? 'wheel' : 'pad')), v => { cfg.force[d.key] = v; save(); go('wheel', o); }, v => (v === 'wheel' ? 'RACING WHEEL' : 'GAMEPAD')), all.indexOf(gp) ? null : 'DEVICES');
      });
    } else {
      const p = dev.prof;
      name.textContent = dev.name.toUpperCase();
      // settings rows (F1 game names), saved as they change
      const row = (col, label, sub, key, values, fmt, sec) => add(col, optRow(label, sub, values, () => p[key], v => { p[key] = v; save(); after(key); }, fmt), sec);
      const pct = v => v + '';
      const deg = v => v + '°';
      const onOff = v => (v ? 'ON' : 'OFF');
      const after = key => { if ((key === 'rot' || key === 'hw') && W.FFB.dev) W.setRange(Math.min(p.rot, p.hw)); };
      button(c1, 'CALIBRATE', () => go('wheelcal', o));
      button(c1, 'BUTTON MAPPING', () => go('wheelmap', o));
      const ffbBtn = button(c1, W.FFB.dev ? 'FORCE FEEDBACK CONNECTED' : 'CONNECT FORCE FEEDBACK', async () => {
        ffbBtn.querySelector('span').textContent = 'CHOOSE THE WHEEL IN THE BROWSER PROMPT';
        if (await W.connect()) { W.setRange(Math.min(p.rot, p.hw)); ffbBtn.querySelector('span').textContent = 'FORCE FEEDBACK CONNECTED'; }
        else ffbBtn.querySelector('span').textContent = 'CONNECT FORCE FEEDBACK';
      });
      if (!W.hidOK()) ffbBtn.classList.add('dim');
      // (a pull right then left at a quarter force: if it goes left first, turn Invert on)
      button(c1, 'TEST FORCE DIRECTION', () => { if (!F1.FFB || !F1.FFB.testDirection(p)) ffbEl.textContent = 'FORCE FEEDBACK: CONNECT IT FIRST'; }, '&#8596;');
      button(c1, 'RESET TO DEFAULTS', () => {
        const keep = { cal: p.cal, binds: p.binds };
        Object.assign(p, JSON.parse(JSON.stringify(W.DEFAULTS)), keep, { hw: (W.KNOWN.find(k => k[2] === dev.name) || [0, 0, 0, 900])[3] });
        save(); go('wheel', o);
      }, '&#8634;');
      row(c2, 'Maximum wheel rotation', 'The wheel angle that gives full lock. 360° is a real F1 car', 'rot', range(90, 1080, 10), deg, 'STEERING');
      row(c2, 'Wheel hardware rotation', 'Set it to the rotation your wheel’s own software uses', 'hw', [270, 360, 540, 720, 900, 1080, 1440, 1800, 2520], deg);
      row(c2, 'Steering deadzone', 'Movement ignored around the centre', 'sDead', range(0, 20, 1), pct);
      row(c2, 'Steering linearity', 'Higher makes the centre less sensitive', 'sLin', range(0, 100, 1), pct);
      row(c2, 'Steering saturation', 'Higher reaches full lock before full rotation', 'sSat', range(0, 50, 1), pct);
      row(c2, 'Throttle deadzone', '', 'tDead', range(0, 30, 1), pct, 'PEDALS');
      row(c2, 'Throttle linearity', '', 'tLin', range(0, 100, 1), pct);
      row(c2, 'Throttle saturation', 'Full throttle before the pedal is fully down', 'tSat', range(0, 50, 1), pct);
      row(c2, 'Brake deadzone', '', 'bDead', range(0, 30, 1), pct);
      row(c2, 'Brake linearity', 'Higher gives finer control of light braking', 'bLin', range(0, 100, 1), pct);
      row(c2, 'Brake saturation', 'Full braking before the pedal is fully down', 'bSat', range(0, 50, 1), pct);
      row(c2, 'Vibration & force feedback', 'Needs CONNECT FORCE FEEDBACK (Chrome or Edge). MOZA and other direct drive bases: turn the centring spring off in the wheel’s own software', 'ffb', [true, false], onOff, 'VIBRATION & FORCE FEEDBACK');
      row(c2, 'Vibration & force feedback strength', 'Overall strength. Past 100 the peaks are rounded off, not clipped', 'ffbK', range(0, 150, 1), pct);
      row(c2, 'On track effects', 'The steering torque from the tyres (50 = as calculated)', 'ffbTrack', range(0, 100, 1), pct);
      row(c2, 'Full-scale steering torque', 'The car’s steering torque (N m at the rim) that plays at full force. Lower for a weaker wheel, higher for a strong direct drive', 'ffbFull', range(6, 60, 1), v => v + ' Nm');
      row(c2, 'Minimum force', 'Lifts small forces over a geared or belted wheel’s dead zone. 0 for direct drive', 'ffbMin', range(0, 20, 1), pct);
      row(c2, 'Smoothing', 'Filters the force (ms). 0 is the rawest and most detailed', 'ffbSmooth', range(0, 50, 1), v => v + ' ms');
      row(c2, 'Rumble strip effects', 'Kerb strikes, from the front tyres’ load', 'ffbKerb', range(0, 100, 1), pct);
      row(c2, 'Off track effects', 'Grass and gravel', 'ffbOff', range(0, 100, 1), pct);
      row(c2, 'Slip and lock-up vibration', 'The fronts past their grip or locked, the rears spinning', 'ffbSlip', range(0, 100, 1), pct);
      row(c2, 'ABS vibration', 'A buzz while ABS works', 'ffbAbs', range(0, 100, 1), pct);
      row(c2, 'Wheel damper', 'Resists fast wheel movement, more with speed', 'ffbDamp', range(0, 100, 1), pct);
      row(c2, 'Soft lock', 'A stop where the steering reaches full lock', 'ffbLock', [true, false], onOff);
      row(c2, 'Invert force feedback', 'If the wheel pushes the wrong way (use TEST FORCE DIRECTION: right first)', 'ffbInv', [false, true], onOff);
      const cal = p.cal || {};
      if (!cal.clu) panel.querySelector('.clu').classList.add('off');
      live(el, () => {
        const d2 = G2.wheelDev && G2.wheelDev.key === dev.key ? G2.wheelDev : W.find(W.pads());
        if (!d2) { stat.textContent = 'DISCONNECTED'; return; }
        const r = W.read(d2);
        stat.textContent = !cal.steer ? 'NOT CALIBRATED: the pedals stay off until you calibrate' : !r.pedals ? 'PEDALS NOT CALIBRATED' : 'CALIBRATED';
        stat.classList.toggle('warn', !r.pedals);
        const hw = p.hw / 2;
        panel.querySelector('.lock').style.cssText = `left:${50 - r.lock / hw * 50}%;width:${r.lock / hw * 100}%`;
        panel.querySelector('.pos').style.left = (50 + r.raw * 50) + '%';
        panel.querySelector('.wh-deg').textContent = (r.deg > 0 ? '+' : '') + Math.round(r.deg) + '°   ' + Math.round(r.steer * 100) + '%';
        setMeter(panel.querySelector('.thr'), r.thrR, r.thr, Math.round(r.thr * 100) + '%');
        setMeter(panel.querySelector('.brk'), r.brkR, r.brk, Math.round(r.brk * 100) + '%');
        setMeter(panel.querySelector('.clu'), r.cluR, r.clu, Math.round(r.clu * 100) + '%');
        if (!/CONNECT IT FIRST/.test(ffbEl.textContent) || W.FFB.dev) ffbEl.textContent = 'FORCE FEEDBACK: ' + (F1.FFB ? F1.FFB.status() : 'NOT AVAILABLE').toUpperCase();
      });
    }
    // a wheel plugged in (or out) while the screen is up rebuilds it
    live(el, () => { const d2 = W.find(W.pads()); if ((d2 && d2.key) !== (dev && dev.key) && UI.cur && UI.cur.id === 'wheel') go('wheel', o); });
    button(c1, 'BACK', () => wheelBack(o), '&#8592;');
    const two = h('div', 'two wh');
    two.appendChild(c1); two.appendChild(c2);
    wrap.appendChild(two);
    el.appendChild(wrap);
    el.appendChild(foot([['&#8593;&#8595;', 'select'], ['&#8592;&#8594;', 'change'], ['ENTER', 'confirm'], ['ESC', 'back']]));
    return { el, items, back: () => wheelBack(o) };
  };

  // Calibration: centre, both locks, each pedal. The axis that moves is found by itself; each step
  // waits for the input to be held still, then moves on.
  S.wheelcal = o => {
    const W = F1.Wheel, G2 = F1.Game;
    const el = h('div');
    const wrap = h('div', 'menu-wrap stage');
    wrap.innerHTML = `<div class="crumbs">WHEEL</div><div class="h1">CALIBRATE</div>
      <div class="wc"><div class="wc-steps"></div><div class="wc-t"></div><div class="wc-s"></div><div class="wc-hold"><i></i></div><div class="wc-live"></div></div>`;
    el.appendChild(wrap);
    el.appendChild(foot([['ENTER', 'confirm / skip'], ['ESC', 'cancel']]));
    const STEPS = [
      ['CENTRE', 'Centre the wheel and take your feet off every pedal, then press ENTER.'],
      ['FULL LEFT', 'Turn the wheel to the left as far as you would ever steer (to its stop) and hold it there, or press ENTER while holding it.'],
      ['FULL RIGHT', 'Now all the way to the right, and hold (or press ENTER while holding it).'],
      ['THROTTLE', 'Back to the centre. Press the throttle all the way down and hold (or press ENTER while holding it).'],
      ['BRAKE', 'Release the throttle. Press the brake all the way down and hold (or press ENTER while holding it).'],
      ['CLUTCH', 'Release the brake. Press the clutch all the way down and hold, or press ENTER with it released if you have none.'],
      ['DONE', 'Calibrated. Press ENTER to save, then map your buttons.'],
    ];
    const stepsEl = wrap.querySelector('.wc-steps'), tEl = wrap.querySelector('.wc-t'), sEl = wrap.querySelector('.wc-s'), holdEl = wrap.querySelector('.wc-hold i'), liveEl = wrap.querySelector('.wc-live');
    stepsEl.innerHTML = STEPS.map(([t]) => `<span>${t}</span>`).join('');
    let k = 0, base = null, hold = 0, last = null, t0 = performance.now();
    const cal = {};
    const show = () => {
      Array.from(stepsEl.children).forEach((e, i) => { e.classList.toggle('on', i === k); e.classList.toggle('done', i < k); });
      tEl.textContent = STEPS[k][0]; sEl.textContent = STEPS[k][1]; hold = 0; last = null;
    };
    show();
    const used = () => [cal.steer, cal.thr, cal.brk].filter(Boolean);
    // the value must hold still (within 2 % of its range) for this long before it is taken
    const HOLD = 0.5;
    // what the current step would take now: { dev, axis, v, rest } or null
    const candidate = list => {
      if (k === 2) {
        const v = W.axisNow(list, cal.steer.dev, cal.steer.axis);
        if (v == null || Math.abs(v - cal.steer.c) < 0.2 || Math.sign(v - cal.steer.c) === Math.sign(cal.steer.l - cal.steer.c)) return null;
        return { dev: cal.steer.dev, axis: cal.steer.axis, v };
      }
      let skip = k === 1 ? [] : k === 3 ? [cal.steer] : used();
      // the brake may share the throttle's axis (combined pedals): then it moves the other way
      if (k === 4 && cal.thr) skip = skip.filter(a => a !== cal.thr);
      const m = W.movedAxis(list, base, skip);
      if (!m.best || m.d < (k === 1 ? 0.2 : 0.35)) return null;
      const c = m.best;
      if (k === 4 && cal.thr && c.dev === cal.thr.dev && c.axis === cal.thr.axis && Math.sign(c.v - cal.thr.rest) === Math.sign(cal.thr.full - cal.thr.rest)) return null;
      return c;
    };
    const take = c => {
      if (k === 1) cal.steer = { dev: c.dev, axis: c.axis, c: base[c.dev].axes[c.axis], l: c.v, r: null };
      else if (k === 2) cal.steer.r = c.v;
      else if (k === 3) cal.thr = { dev: c.dev, axis: c.axis, rest: base[c.dev].axes[c.axis], full: c.v };
      else if (k === 4) cal.brk = { dev: c.dev, axis: c.axis, rest: base[c.dev].axes[c.axis], full: c.v };
      else if (k === 5) cal.clu = { dev: c.dev, axis: c.axis, rest: base[c.dev].axes[c.axis], full: c.v };
      Audio.ui.tick();
      k++; show();
    };
    let lastCand = null;
    live(el, () => {
      const now = performance.now(), dt = Math.min(0.1, (now - t0) / 1000); t0 = now;
      const list = W.pads();
      if (!list.length) { sEl.textContent = 'Waiting for the wheel: turn it or press a pedal.'; return; }
      liveEl.textContent = list.map(gp => W.ids(gp).name.toUpperCase() + '\n  ' + gp.axes.map((v, i) => 'AXIS ' + (i + 1) + ' ' + v.toFixed(2)).join('   ')).join('\n');
      if (!base || k === 0 || k === 6) { holdEl.style.width = '0%'; lastCand = null; return; }
      const c = lastCand = candidate(list);
      if (!c) { hold = 0; last = null; holdEl.style.width = '0%'; return; }
      liveEl.textContent = 'DETECTED  ' + (c.name || '').toUpperCase() + '  AXIS ' + (c.axis + 1) + '  ' + c.v.toFixed(2) + '\n\n' + liveEl.textContent;
      if (last && last.dev === c.dev && last.axis === c.axis && Math.abs(c.v - last.v) < 0.02) hold += dt; else { hold = 0; last = { dev: c.dev, axis: c.axis, v: c.v }; }
      holdEl.style.width = Math.min(100, hold / HOLD * 100) + '%';
      if (hold >= HOLD) take(c);
    });
    const finish = () => {
      const dev = W.find(W.pads());
      if (dev) { dev.prof.cal = cal; G2.saveSettings(); W.sync(dev); }
      go(dev && !Object.keys(dev.prof.binds).length ? 'wheelmap' : 'wheel', o);
    };
    return {
      el, items: [], wheelOwn: true,
      onKey: code => {
        if (code !== 'Enter' && code !== 'NumpadEnter' && code !== 'Space') return false;
        const list = W.pads();
        if (k === 0 && list.length) { base = W.snapshot(list); k = 1; show(); Audio.ui.select(); }
        else if (k >= 1 && k <= 5 && lastCand) take(lastCand);
        else if (k === 5) { k = 6; show(); Audio.ui.select(); }
        else if (k === 6) { Audio.ui.select(); finish(); }
        return true;
      },
      back: () => go('wheel', o),
    };
  };

  // Button mapping: pick an action, press the wheel control for it. Backspace clears one.
  S.wheelmap = o => {
    const W = F1.Wheel, G2 = F1.Game;
    const el = h('div');
    const wrap = h('div', 'menu-wrap stage');
    wrap.innerHTML = `<div class="crumbs">WHEEL</div><div class="h1">BUTTON MAPPING</div><div class="wm-cap"></div>`;
    const cap = wrap.querySelector('.wm-cap');
    const dev0 = W.find(W.pads());
    const c1 = h('div', 'opts'), c2 = h('div', 'opts'), items = [];
    let waiting = null, base = null;
    const scr = { el, items, wheelOwn: false };
    const rows = W.ACTIONS.map(([a, label], i) => {
      const r = h('div', 'opt', `<div class="on">${label}</div><div class="wm-b"></div>`);
      (i < 8 ? c1 : c2).appendChild(r);
      const it = { el: r, act: a, activate: () => start(a, label) };
      items.push(it);
      return it;
    });
    if (rows.length) c1.insertBefore(h('div', 'opt sec', 'DRIVING'), c1.firstChild), c2.insertBefore(h('div', 'opt sec', 'MENUS'), c2.firstChild);
    const render = () => { const dev = W.find(W.pads()); rows.forEach(it => { it.el.querySelector('.wm-b').textContent = dev ? W.bindName(dev.prof.binds[it.act]) : '-'; }); };
    const start = (a, label) => {
      const dev = W.find(W.pads());
      if (!dev) { cap.textContent = 'NO WHEEL CONNECTED'; return; }
      waiting = a; base = W.snapshot(W.pads()); scr.wheelOwn = true;
      cap.textContent = 'PRESS THE WHEEL BUTTON FOR  ' + label.toUpperCase() + '   (ESC CANCELS, BACKSPACE CLEARS)';
      cap.classList.add('on');
    };
    const stop = () => { waiting = null; scr.wheelOwn = false; cap.classList.remove('on'); cap.textContent = ''; const dev = W.find(W.pads()); if (dev) W.sync(dev); render(); };
    live(el, () => {
      if (!waiting) return;
      const dev = W.find(W.pads());
      if (!dev) return;
      const cal = dev.prof.cal || {};
      const skip = [cal.steer, cal.thr, cal.brk, cal.clu].filter(Boolean).map(c => ({ dev: c.dev || dev.key, axis: c.axis }));
      if (!cal.steer) skip.push({ dev: dev.key, axis: 0 });
      const c = W.detectControl(W.pads(), base, skip);
      if (!c) return;
      dev.prof.binds[waiting] = c; G2.saveSettings(); Audio.ui.select();
      stop();
    });
    const back = h('div', 'btn', '<span>DONE</span><span class="arrow">&#10003;</span>');
    c2.appendChild(back);
    items.push({ el: back, activate: () => go('wheel', o) });
    const two = h('div', 'two wh');
    two.appendChild(c1); two.appendChild(c2);
    wrap.appendChild(two);
    el.appendChild(wrap);
    el.appendChild(foot([['&#8593;&#8595;', 'select'], ['ENTER', 'map'], ['BKSP', 'clear'], ['ESC', 'back']]));
    if (!dev0) cap.textContent = 'NO WHEEL CONNECTED';
    render();
    scr.onKey = code => {
      if (waiting) {
        if (code === 'Escape') { stop(); return true; }
        if (code === 'Backspace') { const dev = W.find(W.pads()); if (dev) { delete dev.prof.binds[waiting]; G2.saveSettings(); } stop(); return true; }
        return true;
      }
      if (code === 'Backspace' || code === 'Delete') {
        const it = items[UI.focus], dev = W.find(W.pads());
        if (it && it.act && dev) { delete dev.prof.binds[it.act]; G2.saveSettings(); render(); }
        return true;
      }
      return false;
    };
    scr.back = () => go('wheel', o);
    return scr;
  };

  S.loading = o => {
    const el = h('div');
    const def = o.def, tr = o.tr;
    const num = o.round ? String(o.round).padStart(2, '0') : def.gen ? 'GEN' : def.imported ? def.flag : String((F1.Tracks.list().indexOf(def) + 1) || F1.Tracks.DEFS.indexOf(def) + 1).padStart(2, '0');
    const rnd = o.round ? `ROUND ${o.round}  /  ` : '';
    const session = o.quali != null ? rnd + 'QUALIFYING  ' + ['Q1', 'Q2', 'Q3'][o.quali] : o.practice ? rnd + 'FREE PRACTICE' : o.mode === 'tt' ? 'TIME TRIAL' : o.round ? `ROUND ${o.round} OF ${o.total}` : o.weekend ? 'GRAND PRIX' : o.daily ? 'DAILY RACE' : o.net ? 'MULTIPLAYER' : 'QUICK RACE';
    const handling = o.mode === 'sim' || (o.mode === 'tt' && o.ttHandling === 'sim') ? 'SIMULATION' : 'ARCADE';
    const tc = o.team.base === '#121417' ? o.team.accent : o.team.base;
    el.innerHTML = `
      <canvas class="ld-3d"></canvas><div class="ld-fade"></div>
      <div class="ld-num">${esc(num)}</div>
      <div class="stage ld-left">
        <div class="ld-session"><span>${session}</span><span>${handling}</span></div>
        <div class="ld-country"><span class="flag">${esc(def.flag)}</span>${esc(def.country.toUpperCase())}</div>
        <div class="ld-track">${esc(def.name)}</div>
        <div class="ld-blurb">${esc(def.blurb)}</div>
        <div class="ld-learn"></div>
        <div class="ld-stats">
          <div><b class="ld-km">${tr ? (tr.L / 1000).toFixed(3) : '-.---'}</b><span>KM</span></div>
          <div><b class="ld-cn">${tr ? tr.apexes.length : '-'}</b><span>CORNERS</span></div>
          <div><b class="ld-ot">${tr ? tr.drs.length : '-'}</b><span>OVERTAKE ZONES</span></div>
          ${o.span ? `<div><b>${o.span[0]}</b><span>${o.span[1]}</span></div>` : o.laps ? `<div><b>${o.laps}</b><span>LAPS</span></div>` : ''}
          <div><b>${o.best ? U.fmtTime(o.best) : '--:--.---'}</b><span>YOUR BEST</span></div>
        </div>
        <div class="ld-driver" style="--tc:${tc}"><i></i><span><b>${esc(o.driver[0])} ${esc(o.driver[1].toUpperCase())}</b><small>${o.team.name.toUpperCase()}  /  #${o.driver[3]}</small></span></div>
      </div>
      <div class="ld-foot">
        <div class="ld-tip"><span class="lbl">TIP</span><span class="ld-say">${TIPS[Math.floor(Math.random() * TIPS.length)]}</span></div>
        <div class="ld-prog"><div class="ld-bar"><i></i></div><div class="ld-state">LOADING CIRCUIT</div></div>
      </div>`;
    // (a race started before all is loaded waits long: the boot screen's lines go on)
    if (!F1.Startup.through()) G.WaitLines.talk(el.querySelector('.ld-say'));
    // (the card goes up before the circuit is built, which can take seconds: its numbers and map follow)
    if (tr) requestAnimationFrame(() => loadMap(el.querySelector('.ld-3d'), tr));
    return { el, items: [] };
  };
  function loadingTrack(tr) {
    const el = document.getElementById('scr-loading');
    if (!el || !tr) return;
    const set = (q, v) => { const e = el.querySelector(q); if (e) e.textContent = v; };
    set('.ld-km', (tr.L / 1000).toFixed(3)); set('.ld-cn', tr.apexes.length); set('.ld-ot', tr.drs.length);
    requestAnimationFrame(() => loadMap(el.querySelector('.ld-3d'), tr));
  }
  // the loading screen's circuit: the 3D broadcast map (js/loadmap.js)
  function loadMap(cv, tr) { if (cv && tr && F1.LoadMap) F1.LoadMap.start(cv, tr); }

  // the second press within a few seconds does it: a mistaken key must not end anyone's race
  const labelOf = e => e.querySelector('[data-label]') || e; // (a skin marks the text inside what it built)
  const sure = fn => e => {
    if (e && !e.dataset.sure) {
      const L = labelOf(e);
      e.dataset.sure = L.textContent; L.textContent = 'PRESS AGAIN TO CONFIRM';
      setTimeout(() => { if (e.dataset.sure) { L.textContent = e.dataset.sure; delete e.dataset.sure; } }, 3000);
      return;
    }
    fn();
  };
  // a long table: up and down scroll it, and it opens on the player's own row
  const tableKeys = (tbl, scr) => {
    requestAnimationFrame(() => {
      const me = tbl.querySelector('tr.me');
      if (!me) return;
      const y = el => el.getBoundingClientRect().top - tbl.getBoundingClientRect().top + tbl.scrollTop;
      const want = y(me) + me.offsetHeight * 2 - tbl.clientHeight;
      if (want <= 0) return;
      // stopped on a row's top edge, just under the sticky header (a sliver of the row above
      // showed over the column names)
      const th = tbl.querySelector('th'), headH = th ? th.getBoundingClientRect().height : 0;
      const rows = Array.from(tbl.querySelectorAll('tr')).filter(r => r.querySelector('td'));
      const r = rows.find(x => y(x) - headH >= want) || me;
      tbl.scrollTop = Math.max(0, y(r) - headH);
    });
    scr.onKey = c => {
      if (c === 'ArrowUp' || c === 'KeyW') { tbl.scrollBy(0, -60); return true; }
      if (c === 'ArrowDown' || c === 'KeyS') { tbl.scrollBy(0, 60); return true; }
      return false;
    };
    return scr;
  };
  S.pause = o => {
    const el = h('div');
    const wrap = h('div', 'menu-wrap stage');
    wrap.innerHTML = `<div class="crumbs">${esc(o.race.track.name.toUpperCase())}</div><div class="h1">${o.race.net ? 'RACE MENU' : 'PAUSED'}</div>`;
    const menu = h('div', 'menu');
    // (opened from a wreck's screen, S.ttend, there is no driving on, and back is that screen)
    const wrecked = F1.Game.wrecked, onward = wrecked ? [] : [['RESUME', () => F1.Game.resume()]];
    const entries = o.race.net ? F1.NetUI.pauseMenu(sure) : [...onward, ...(F1.Game.canReplay() ? [['REPLAY', () => F1.Game.watchReplay(() => F1.Game.backToPause())], ['SAVE RACE DATA', e => { labelOf(e).textContent = F1.Replay.saveRace(F1.Game.race, { difficulty: F1.Game.raceDefaults.difficulty }) ? 'SAVED TO DOWNLOADS' : 'NOTHING TO SAVE'; }]] : []), ['RESTART', sure(() => F1.Game.restart())], ['SETTINGS', () => go('settings', { back: 'pause' })], ['CONTROLS', () => go('controls', { back: 'pause' })], ...(o.race.quali != null || o.race.practice ? [['END SESSION', () => F1.Game.endQuali()], [F1.Game.flow.kind === 'champ' ? 'QUIT TO MENU' : 'QUIT WEEKEND', sure(() => F1.Game.quitToMenu())]] : [[o.race.mode === 'tt' ? 'END SESSION' : F1.Game.flow.kind === 'spectate' ? 'STOP WATCHING' : 'QUIT TO MENU', o.race.mode === 'tt' ? () => go('ttend', { race: o.race }) : F1.Game.flow.kind === 'spectate' ? () => F1.Game.quitToMenu() : sure(() => F1.Game.quitToMenu())]])];
    const items = entries.map(([t, fn]) => { const e = h('div', 'mi', t); menu.appendChild(e); return { el: e, activate: () => fn(e) }; });
    wrap.appendChild(menu);
    el.appendChild(wrap);
    // session info on the right
    // (spectating: the car being watched, not the hidden player's car)
    const watched = F1.Game.spectate && F1.Viewer && F1.Viewer.focus ? F1.Viewer.focus(o.race) : null;
    const p = watched || o.race.player;
    const info = h('div', 'summary pause-info');
    const lapStr = o.race.mode === 'tt' ? `${Math.max(0, p.lapTimes.length)} laps` : `${U.clamp(p.lap, 1, o.race.laps)} / ${o.race.laps}`;
    info.innerHTML = `<div class="sm-t">${watched ? 'WATCHING  ' + esc(p.driver.last.toUpperCase()) : 'SESSION'}</div>
      <div class="sm-r"><span>${o.race.mode === 'tt' ? 'Laps completed' : 'Lap'}</span><b>${lapStr}</b></div>
      ${o.race.mode !== 'tt' ? `<div class="sm-r"><span>Position</span><b>P${p.pos}</b></div>` : ''}
      <div class="sm-r"><span>Best lap</span><b>${U.fmtTime(p.bestLap)}</b></div>
      <div class="sm-r"><span>Last lap</span><b>${U.fmtTime(p.lastLap)}</b></div>
      ${o.race.sim ? `<div class="sm-r"><span>Tyres</span><b>${p.compound.name}  ${Math.round(Math.max(...p.wheels.map(w => w.wear)) * 100)}%</b></div><div class="sm-r"><span>Penalties</span><b>${p.penalty ? '+' + p.penalty + 's' : 'None'}</b></div>` : ''}`;
    el.appendChild(info);
    return { el, items, back: () => F1.Game.resume(), backWord: wrecked ? 'Back' : 'Resume' };
  };

  // The end of a time trial: how the session went, and go again. After a wreck (js/game.js wreckEnd) by a restart, the
  // first and in focus, or from before it.
  S.ttend = o => {
    const el = h('div');
    const wrap = h('div', 'menu-wrap stage');
    const race = o.race, p = race.player, tr = race.track, valid = p.lapTimes.filter(l => l.valid), secs = p.bestSecs || [];
    const ideal = secs.every(s => isFinite(s)) ? secs[0] + secs[1] + secs[2] : null;
    const pb = F1.Game.bestLap(tr.id, race.handling, race.trial);
    const wrecked = F1.Game.wrecked, unwreck = wrecked && F1.Game.canUnwreck();
    const stat = (v, l) => `<div><b>${v}</b><span>${l}</span></div>`;
    const title = wrecked ? 'RETIRED' : 'SESSION COMPLETE';
    wrap.innerHTML = `<div class="crumbs">${esc(tr.name.toUpperCase())}</div><div class="h1">${title}</div>`;
    wrap.appendChild(h('div', 'pf-stats tt', stat(p.lapTimes.length, 'Laps') + stat(valid.length, 'Clean laps') + stat(U.fmtTime(p.bestLap), 'Best today') + stat(ideal ? U.fmtTime(ideal) : '--:--.---', 'Ideal lap') + stat(pb ? U.fmtTime(pb) : '--:--.---', 'All-time best')));
    if (ideal && p.bestLap && p.bestLap - ideal > 0.05) wrap.appendChild(h('div', 'debrief', `<div class="db-tip">Your best sectors joined up are ${(p.bestLap - ideal).toFixed(3)} s quicker than your best lap. There is more in it.</div>`));
    const acts = h('div', 'res-actions'), items = [];
    const mk = (t, fn) => { const b = h('div', 'btn', `<span>${t}</span><span class="arrow">&#8594;</span>`); acts.appendChild(b); items.push({ el: b, activate: fn }); };
    if (!wrecked) mk('KEEP DRIVING', () => F1.Game.resume());
    mk('RESTART', () => F1.Game.restart());
    if (unwreck) mk('FLASHBACK', () => F1.Game.unwreck());
    mk('MAIN MENU', () => F1.Game.quitToMenu());
    wrap.appendChild(acts);
    el.appendChild(wrap);
    // (the flashback's own key and button do here what they do on the road)
    const onKey = code => {
      if (!unwreck || code !== 'Backspace') return false;
      F1.Game.unwreck();
      return true;
    };
    return { el, items, nav: 'h', onKey, pad: { PadView: 'Backspace' }, back: () => F1.Game.showPause() };
  };

  S.results = o => {
    const el = h('div');
    const wrap = h('div', 'menu-wrap stage');
    const race = o.race, res = race.result, mine = c => (race.net ? c === race.player && !(F1.Game.net && F1.Game.net.o.watch) : c.isPlayer); // (whoever only watched a multiplayer race has no car in it)
    const champ = F1.Game.flow && F1.Game.flow.kind === 'champ' && F1.Game.champ;
    wrap.innerHTML = `<div class="crumbs">${champ ? 'ROUND ' + (champ.round + 1) + ' OF ' + F1.Tracks.calendar(champ).length + '  /  ' : ''}${esc(race.track.name.toUpperCase())}</div><div class="h1">RACE CLASSIFICATION</div>`;
    const pod = h('div', 'podium');
    [1, 0, 2].forEach(k => {
      const c = res[k];
      if (!c) return;
      const d = h('div', `pod p${k + 1}${mine(c) ? ' me' : ''}`);
      d.style.setProperty('--tc', c.team.base === '#121417' ? c.team.accent : c.team.base);
      d.innerHTML = `<div class="pp">P${k + 1}</div><div class="pd">${esc(c.driver.first)} ${esc(c.driver.last)}</div><div class="pt">${c.team.name.toUpperCase()}</div>`;
      pod.appendChild(d);
    });
    wrap.appendChild(pod);
    const leader = res[0];
    const rows = res.map((c, k) => {
      let time;
      if (!c.finished) time = 'DNF';
      else if (k === 0) time = U.fmtTime(c.total);
      else if (!race.byLap && c.lapTimes.length < leader.lapTimes.length) time = '+' + (leader.lapTimes.length - c.lapTimes.length) + ' LAP';
      else { const g = c.total - leader.total; time = '+' + g.toFixed(g > 0 && g < 0.001 ? 4 : 3); } // (a photo finish)
      const fl = race.fastest && race.fastest.car === c;
      return `<tr class="${mine(c) ? 'me' : ''}"><td class="pos">${k + 1}</td><td><span class="sw" style="background:${c.team.base === '#121417' ? c.team.accent : c.team.base}"></span>${esc(c.driver.first)} ${esc(c.driver.last.toUpperCase())}</td>
        <td>${c.team.name}</td><td>${time}${c.penalty ? ` <span class="pen">(+${c.penalty}s)</span>` : ''}</td><td class="${fl ? 'fl' : ''}">${U.fmtTime(c.bestLap)}</td><td>${race.sim ? c.pitStops : '-'}</td><td>${c.gridPos}</td><td class="pts">${c.points || ''}</td></tr>`;
    }).join('');
    const tbl = h('div');
    tbl.className = 'res-scroll res-race';
    tbl.innerHTML = `<table class="res"><tr><th>POS</th><th>DRIVER</th><th>TEAM</th><th>TIME</th><th>BEST LAP</th><th>STOPS</th><th>GRID</th><th class="r">PTS</th></tr>${rows}</table>`;
    wrap.appendChild(tbl);
    if (!F1.Game.spectate && race.player) {
      const p = race.player, st = o.stats || {}, k = res.indexOf(p), pos = k + 1, moved = p.gridPos - pos;
      const best = p.bestLap, gap = best && race.fastest ? best - race.fastest.t : null;
      const lines = [];
      lines.push(p.finished ? `<b>P${pos}</b> from P${p.gridPos}${moved > 0 ? `, ${moved} place${moved > 1 ? 's' : ''} gained` : moved < 0 ? `, ${-moved} lost` : ''}` : `<b>Did not finish</b> from P${p.gridPos}`);
      if (best) lines.push(`Best lap <b>${U.fmtTime(best)}</b>${gap > 0.0005 ? `, ${gap.toFixed(3)} s off the fastest` : ', the fastest of the race'}`);
      if (st.walls || st.hits) lines.push(`<b>${st.walls || 0}</b> wall hit${st.walls === 1 ? '' : 's'}, <b>${st.hits || 0}</b> contact${st.hits === 1 ? '' : 's'}`);
      else if (p.finished) lines.push('<b>Clean race</b>: no contact at all');
      if (o.flashbacks) lines.push(`<b>${o.flashbacks}</b> flashback${o.flashbacks > 1 ? 's' : ''} used`);
      if (race.net) lines.push(...F1.NetUI.resultLines(race));
      // what to try next (with other players the host has set the race: no tips)
      let tip = '';
      const a = p.assist, dn = race.cfg.difficulty == null ? 2 : race.cfg.difficulty, rank = Data.ORDER.indexOf(dn);
      if (!p.finished) tip = 'Tip: turn on Brake help, or lower the damage setting, to reach the flag.';
      // (with Brake help on the braking is already done: the walls come from the steering)
      else if ((st.walls || 0) >= 4) tip = !a.brakeHelp ? 'Tip: most of your time went at the walls. Brake where the guide turns red.' : !a.steerHelp ? 'Tip: most of your time went at the walls. Steering help in Race setup keeps the car on the road.' : 'Tip: most of your time went at the walls. Steer a little less when the car slides wide.';
      else if (pos === 1 && rank < Data.ORDER.length - 1 && !race.adapt) tip = `You won. Try ${Data.DIFFICULTY[Data.ORDER[rank + 1]].name} next.`;
      else if (pos > race.cars.length * 0.7 && rank > 0 && !race.adapt) tip = `Tip: ${Data.DIFFICULTY[Data.ORDER[rank - 1]].name} or Match my pace would give you a closer race.`;
      else if (a.brakeHelp === 2 && pos <= 3) tip = 'You are ready to try Brake help on Low.';
      if (race.net) tip = '';
      const sc = o.scored || {};
      if (sc.daily) lines.push(`Daily race: best <b>P${sc.daily.best || '-'}</b>, streak <b>${sc.daily.streak}</b>`);
      const tro = (sc.got || []).map(t => `<div class="db-tro"><b>TROPHY</b>${t.name}<span>${t.text}</span></div>`).join('');
      const db = h('div', 'debrief', `<div class="db-l">${lines.map(x => `<span>${x}</span>`).join('')}</div>${sc.best && p.finished ? '<div class="db-pb">BEST RESULT AT THIS CIRCUIT</div>' : ''}${tip ? `<div class="db-tip">${tip}</div>` : ''}${tro}`);
      wrap.appendChild(db);
    }
    const acts = h('div', 'res-actions');
    const items = [];
    const mk = (t, fn) => { const b = h('div', 'btn', `<span>${t}</span><span class="arrow">&#8594;</span>`); acts.appendChild(b); items.push({ el: b, activate: fn }); };
    if (champ) mk('CONTINUE', () => F1.Game.champContinue());
    else if (race.net) for (const [t, fn] of F1.NetUI.resultMenu(sure)) { mk(t); const it = items[items.length - 1]; it.activate = () => fn(it.el.querySelector('span')); }
    else { mk(F1.Game.flow.kind === 'spectate' ? 'WATCH ANOTHER' : 'RACE AGAIN', () => F1.Game.restart()); mk('MAIN MENU', () => F1.Game.quitToMenu()); }
    if (F1.Game.canReplay()) mk('WATCH REPLAY', () => F1.Game.watchReplay(() => F1.Game.backToResults(() => go('results', o))));
    if (F1.Game.canReplay()) mk('SAVE RACE DATA', () => { const b = items[items.length - 1].el.querySelector('span'); b.textContent = F1.Replay.saveRace(F1.Game.race, { difficulty: F1.Game.raceDefaults.difficulty }) ? 'SAVED TO DOWNLOADS' : 'NOTHING TO SAVE'; });
    wrap.appendChild(acts);
    el.appendChild(wrap);
    return tableKeys(tbl, { el, items, nav: 'h', top: true, leave: items[champ || race.net ? 0 : 1] });
  };

  S.standings = o => {
    const el = h('div');
    const wrap = h('div', 'menu-wrap stage');
    const ch = F1.Game.champ;
    const cal = F1.Tracks.calendar(ch), done = ch.round >= cal.length - 1 && o.final;
    wrap.innerHTML = `<div class="crumbs">${ch.career ? 'CAREER  /  SEASON ' + ch.career.season : 'CHAMPIONSHIP'}  /  AFTER ROUND ${ch.round + 1}</div><div class="h1">${done ? 'FINAL STANDINGS' : 'DRIVERS’ STANDINGS'}</div>`;
    const list = Object.values(ch.table).sort((a, b) => b.pts - a.pts || b.wins - a.wins);
    if (ch.career && ch.career.last) {
      const L = ch.career.last, ok = !L.dnf && L.pos <= L.target;
      wrap.appendChild(h('div', 'debrief', `<div class="db-l"><span>Team target <b>P${L.target}</b></span><span>${L.dnf ? '<b>Did not finish</b>' : 'You finished <b>P' + L.pos + '</b>'}</span><span>Reputation <b>${L.gain >= 0 ? '+' : ''}${L.gain}</b>, now <b>${ch.career.rep}</b></span></div><div class="db-tip">${ok ? 'The team is happy. Keep this up and better seats will open.' : 'The team expected more. Better seats need better results.'}</div>`));
    }
    if (done) {
      const w = list[0];
      const banner = h('div', 'summary champ');
      if (ch.titleWon && ch.titleWon.length) { const tb = h('div', 'debrief', '<div class="db-tro"><b>TROPHY</b>World Champion<span>Win the championship</span></div>'); wrap.appendChild(tb); }
      banner.innerHTML = `<div class="sm-t">WORLD CHAMPION</div><div class="ch-nm">${esc(w.name)}</div><div class="ch-tm">${esc(w.team.toUpperCase())}  /  ${w.pts} POINTS</div>`;
      wrap.appendChild(banner);
    }
    const tbl = h('div');
    tbl.className = 'res-scroll ' + (done ? 'res-final' : 'res-champ');
    tbl.innerHTML = `<table class="res"><tr><th>POS</th><th>DRIVER</th><th>TEAM</th>${ch.quali ? '<th>POLES</th>' : ''}<th>WINS</th><th>PODIUMS</th><th class="r">PTS</th></tr>${list.map((r, k) => `<tr class="${r.player ? 'me' : ''}"><td class="pos">${k + 1}</td><td><span class="sw" style="background:${esc(r.color)}"></span>${esc(r.name)}</td><td>${esc(r.team)}</td>${ch.quali ? `<td>${r.poles || 0}</td>` : ''}<td>${r.wins}</td><td>${r.pods}</td><td class="pts">${r.pts}</td></tr>`).join('')}</table>`;
    wrap.appendChild(tbl);
    const acts = h('div', 'res-actions');
    const items = [];
    const mk = (t, fn) => { const b = h('div', 'btn', `<span>${t}</span><span class="arrow">&#8594;</span>`); acts.appendChild(b); items.push({ el: b, activate: fn }); };
    if (done && ch.career) { mk('CONTRACT OFFERS', () => go('offers')); mk('SAVE AND QUIT', () => F1.Game.quitToMenu()); }
    else if (done) mk('MAIN MENU', () => F1.Game.quitToMenu());
    else { mk('NEXT ROUND  ' + esc(cal[ch.round + 1].name.toUpperCase()), () => F1.Game.champNext()); mk('SAVE AND QUIT', () => F1.Game.quitToMenu()); }
    wrap.appendChild(acts);
    el.appendChild(wrap);
    return tableKeys(tbl, { el, items, nav: 'h', top: true, leave: items[items.length - 1] });
  };

  // the end of a career season: who wants you, and what they expect
  S.offers = () => {
    const el = h('div', 'wk');
    const G0 = F1.Game, ch = G0.champ, now = G0.flow.team, wrap = h('div', 'wk-body stage');
    wrap.innerHTML = `<h1 class="pg-t">Contract offers for season ${ch.career.season + 1}</h1>`;
    const cards = h('div', 'cards wl'), items = [];
    for (const k of G0.careerOffers()) {
      const t = Data.TEAMS[k], c = h('div', 'card', `<h3>${t.name}</h3><div class="tag">${k === now ? 'Stay with your team' : 'New team'}</div><p>Car rating ${t.rating}. The team will expect <b>P${G0.careerTarget(k)}</b> each round.</p><ul><li>${t.engine} power</li><li>Reputation ${ch.career.rep}</li></ul>`);
      cards.appendChild(c);
      items.push({ el: c, activate: () => { F1.Profile.signed(k); G0.careerSign(k); } });
    }
    wrap.appendChild(cards);
    el.appendChild(wrap);
    el.appendChild(foot([['&#8592;&#8594;', 'Select'], ['ENTER', 'Sign'], ['ESC', 'Save and quit']]));
    return { el, nav: 'h', items, focus: 0, back: () => F1.Game.quitToMenu() };
  };

  // qualifying session classification, with the knockout line
  S.quali = o => {
    const el = h('div');
    const wrap = h('div', 'menu-wrap stage');
    const ev = o.round ? `ROUND ${o.round} OF ${F1.Tracks.calendar(F1.Game.champ).length}` : 'GRAND PRIX WEEKEND';
    wrap.innerHTML = `<div class="crumbs">${ev}  /  ${esc(o.track.toUpperCase())}</div><div class="h1">${o.practice ? 'FREE PRACTICE' : 'QUALIFYING  ' + o.name}</div>`;
    const sw = c => (c.team.base === '#121417' ? c.team.accent : c.team.base);
    const rows = o.rows.map((r, k) => {
      const t = r.t == null ? 'NO TIME' : k === 0 ? (o.name === 'Q3' ? 'POLE' : 'FASTEST') : '+' + (r.t - o.pole).toFixed(3);
      const line = o.cut != null && k === o.cut ? '<tr class="cutline"><td colspan="5">ELIMINATED</td></tr>' : '';
      return `${line}<tr class="${r.me ? 'me' : ''}${r.out ? ' out' : ''}"><td class="pos">${r.pos}</td><td><span class="sw" style="background:${sw(r)}"></span>${esc(r.name.toUpperCase())}</td><td>${r.team.name}</td><td>${r.t == null ? '-' : U.fmtTime(r.t)}</td><td>${t}</td></tr>`;
    }).join('');
    const tbl = h('div');
    tbl.className = 'res-scroll res-quali';
    tbl.innerHTML = `<table class="res"><tr><th>POS</th><th>DRIVER</th><th>TEAM</th><th>BEST LAP</th><th>GAP</th></tr>${rows}</table>`;
    wrap.appendChild(tbl);
    const acts = h('div', 'res-actions');
    const items = [];
    const mk = (t, fn) => { const b = h('div', 'btn', `<span>${t}</span><span class="arrow">&#8594;</span>`); acts.appendChild(b); items.push({ el: b, activate: fn }); };
    mk(o.next.label, o.next.fn);
    if (F1.Game.canReplay()) mk('WATCH REPLAY', () => F1.Game.watchReplay(() => F1.Game.backToResults(() => go('quali', o))));
    { let armed = null; mk(o.round ? 'QUIT TO MENU' : 'QUIT WEEKEND', () => { const it = items[items.length - 1].el.querySelector('span'); if (!armed) { armed = it.textContent; it.textContent = 'PRESS AGAIN TO CONFIRM'; setTimeout(() => { it.textContent = armed; armed = null; }, 3000); return; } F1.Game.quitToMenu(); }); }
    wrap.appendChild(acts);
    el.appendChild(wrap);
    return tableKeys(tbl, { el, items, nav: 'h', top: true, leave: items[items.length - 1] });
  };

  function go(id, opts) { return show(id, S[id], opts); }

  // Multiplayer's files are fetched when it is first opened, from its tile or with an invitation in the page's address.
  // Its own screen (js/netui.js) then takes the place of this one.
  let netP = null;
  const netFiles = () => netP || (netP = (async () => {
    const at = document.head.querySelector('link[href*="css/import.css"]'), put = (tag, o, where) => new Promise((ok, no) => { const e = Object.assign(document.createElement(tag), o); e.onload = ok; e.onerror = () => { e.remove(); no(new Error('no ' + (o.src || o.href))); }; if (where) where.after(e); else document.head.appendChild(e); });
    for (const n of ['nethud', 'netplay', 'net']) if (!document.head.querySelector(`link[href*="css/${n}.css"]`)) await put('link', { rel: 'stylesheet', href: `css/${n}.css${VER}` }, at);
    for (const [n, there] of [['netsim', () => F1.NetSim], ['netrules', () => F1.NetRules], ['netfair', () => F1.NetFair], ['netset', () => F1.NetSet], ['netprint', () => F1.NetPrint], ['netsame', () => F1.NetSame], ['net', () => F1.Net], ['netplay', () => F1.NetPlay], ['netopen', () => F1.NetOpen], ['netmod', () => F1.NetMod], ['networds', () => F1.NetWords], ['netchat', () => F1.NetChat], ['netplayui', () => F1.NetPlayUI], ['netui', () => F1.NetUI]]) if (!there()) await put('script', { src: `js/${n}.js${VER}` });
    S.net = F1.NetUI.screen({ h, foot, sure, drawTrackMap, peek, tcol, setFocus, go, key, UI, compact, FLAGS });
  })());
  S.net = () => {
    const el = h('div', 'wk'), body = h('div', 'wk-body stage', '<h1 class="pg-t">Multiplayer</h1><p class="net-wait">Loading. This takes a moment.</p>'), scr = { el, items: [], back: () => go('main') };
    el.appendChild(body); el.appendChild(foot([['ESC', 'Back']]));
    netFiles().then(() => { if (UI.cur === scr) go('net'); }, e => { netP = null; console.warn('multiplayer:', e); body.lastChild.textContent = 'Multiplayer could not be loaded. Check your internet connection, go back and try again.'; });
    return scr;
  };
  // (a page loaded anew by the host of a room: back into the room without asking, js/netplay.js comeback)
  try {
    if (sessionStorage.getItem('slip_net_tab')) {
      const when = (f, then) => { const w = setInterval(() => { if (f()) { clearInterval(w); then(); } }, 100); };
      when(() => F1.Game && F1.Game.state === 'menu', () => netFiles().then(() => {
        const s = F1.NetPlay.comeback(); if (s) when(() => F1.Startup.menuUp(), () => { F1.NetPlay.loaded(s); if (F1.Game.state === 'menu' && UI.cur && UI.cur.id === 'title') go('net'); });
      }, () => { netP = null; }));
    }
  } catch (e) { /* no storage */ }
  // (an invitation opened in a page that has the game already)
  addEventListener('hashchange', () => { if (INVITED.test() && !(F1.Net && F1.Net.session) && F1.Game && F1.Game.state === 'menu' && UI.cur && UI.cur.id !== 'title') go('net'); });

  function init() {
    UI.root = document.getElementById('screens');
  }

  F1.UI = { UI, init, go, savedMaps: genMaps, prompts, dressFoot, keyCap, kindMark, hide, key, drawTrackMap, setFocus, rebuild, FLAGS, loadingTrack, teamInks, genRecord, screens: Object.keys(S) };
})(typeof window !== 'undefined' ? window : globalThis);
