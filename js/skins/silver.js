// The skin `silver`: a white photographic studio in daylight. SKINS.md says how a skin works; the design itself is
// written down in the notes of the night it was made. In short:
//   one room (wall, floor, soft light), one red panel behind what is chosen, one scale beside it that counts,
//   one angle, 20 degrees, for every cut. Light turns dark where the focus is.
// Parts: the studio (painted once per size, 2D canvas), the frame every screen stands in, the screens, the HUD.
(function (G) {
  'use strict';
  const F1 = G.F1, Skin = F1.Skin, doc = document;
  const { h, esc, icon, car } = Skin;
  const $ = (e, q) => e.querySelector(q), $$ = (e, q) => Array.from(e.querySelectorAll(q));
  const teamCol = t => (t.base === '#121417' ? t.accent : t.base);
  const phone = () => doc.body.classList.contains('compact');
  const INK = '#15181c', RED = '#d3101f';
  // ================= the studio =================
  // A white room in daylight: a wall that curves into a polished floor, a soft box overhead. In it stands one object, a
  // red panel taller than the picture, leaning 20 degrees, and on the wall along its edge a measuring scale. It is painted
  // with a 2D canvas, once per size: as #skinbg behind the menus, and as the wall behind the live car (js/r3-showroom.js).
  const TAN = Math.tan(20 * Math.PI / 180);
  // where the wall meets the floor, and how wide the panel is, shares of the height. (An upright phone: the picture is the
  // upper third of the page, and the floor carries the list)
  let FLOOR = 0.61, WIDE = 0.52;
  const upright = () => innerWidth < innerHeight;
  function shape() { const p = upright(); FLOOR = p ? 0.36 : 0.61; WIDE = p ? 0.6 * innerWidth / innerHeight : 0.52; }
  const mk = (w, h) => { const c = doc.createElement('canvas'); c.width = Math.max(1, Math.round(w)); c.height = Math.max(1, Math.round(h)); return c; };
  let grainTile = null;
  function grain(g, w, h) { // (light greys show their steps on an 8 bit screen: a grain of one or two levels hides them)
    if (!grainTile) {
      const c = grainTile = mk(160, 160), x = c.getContext('2d'), d = x.createImageData(160, 160);
      let s = 7;
      for (let i = 0; i < d.data.length; i += 4) { s = (s * 1103515245 + 12345) & 0x7fffffff; const v = (s >> 12) & 1 ? 255 : 0; d.data[i] = d.data[i + 1] = d.data[i + 2] = v; d.data[i + 3] = (s >> 16) % 5; }
      x.putImageData(d, 0, 0);
    }
    g.fillStyle = g.createPattern(grainTile, 'repeat'); g.fillRect(0, 0, w, h);
  }
  const grad = (g, x0, y0, x1, y1, L) => { const q = g.createLinearGradient(x0, y0, x1, y1); L.forEach(([p, c]) => q.addColorStop(p, c)); return q; };
  const glow = (g, x, y, r, sx, sy, c0, c1) => { g.save(); g.translate(x, y); g.scale(sx, sy); const q = g.createRadialGradient(0, 0, 0, 0, 0, r); q.addColorStop(0, c0); q.addColorStop(1, c1); g.fillStyle = q; g.fillRect(-r, -r, 2 * r, 2 * r); g.restore(); };
  // the empty room. at: where the light falls, share of the width
  function room(g, w, h, at = 0.64) {
    const f = h * FLOOR;
    g.fillStyle = grad(g, 0, 0, 0, h, [[0, '#dfe4e8'], [FLOOR * 0.5, '#ebeef1'], [FLOOR - 0.13, '#e6eaed'], [FLOOR - 0.03, '#d6dce1'], [FLOOR + 0.015, '#ccd3d9'], [FLOOR + 0.08, '#d5dbe0'], [0.88, '#e0e5e9'], [1, '#d3dadf']]);
    g.fillRect(0, 0, w, h);
    glow(g, w * at, h * 0.16, h * 0.95, 1.25, 0.62, 'rgba(255,255,255,.95)', 'rgba(255,255,255,0)');  // the soft box on the wall
    glow(g, w * at, h * 0.93, h * 0.8, 1.2, 0.2, 'rgba(255,255,255,.6)', 'rgba(255,255,255,0)');      // and in the floor
    glow(g, 0, h * 0.5, h * 0.9, 0.5, 1.1, 'rgba(180,190,199,.42)', 'rgba(180,190,199,0)');           // the room falls off to its sides
    glow(g, w, h * 0.42, h * 0.9, 0.4, 1.1, 'rgba(180,190,199,.5)', 'rgba(180,190,199,0)');
    // ruled on the wall at two corners, on the same angle as everything
    const rule = (x0, y0, bw, bh, dx, dy, a) => { // (strongest in its corner, gone before it ends)
      const c = mk(bw, bh), z = c.getContext('2d'), st = h / 108;
      z.strokeStyle = `rgba(60,72,84,${a})`; z.lineWidth = Math.max(1, h / 1080); z.beginPath();
      for (let x = -bh * TAN; x < bw + st; x += st) { z.moveTo(x, bh); z.lineTo(x + bh * TAN, 0); }
      z.stroke(); z.globalCompositeOperation = 'destination-in';
      z.translate(dx * bw, dy * bh); z.scale(bw, bh); const r = z.createRadialGradient(0, 0, 0.15, 0, 0, 1); r.addColorStop(0, '#000'); r.addColorStop(1, 'rgba(0,0,0,0)'); z.fillStyle = r; z.fillRect(-1, -1, 2, 2);
      g.drawImage(c, x0, y0);
    };
    rule(w - h * 0.5, 0, h * 0.5, h * 0.42, 1, 0, 0.2);
    rule(0, h * 0.7, h * 0.44, h * 0.3, 0, 1, 0.16);
  }
  // The panel. x: its left foot, wd: its width, both pixels. s: 0 to 1, how far it is let into the light
  function panel(g, w, h, x, wd) {
    const f = Math.round(h * FLOOR), up = f + h * 0.04, dx = up * TAN, k = h / 1080;
    const quad = (a, b, y0, y1, l = 1) => { g.beginPath(); g.moveTo(a, y0); g.lineTo(b, y0); g.lineTo(b + (y0 - y1) * TAN * l, y1); g.lineTo(a + (y0 - y1) * TAN * l, y1); g.closePath(); };
    // its shade on the wall, away from the light, and on the floor at its foot
    g.save(); g.beginPath(); g.rect(-w, -h, w * 3, h + f); g.clip();
    g.shadowColor = 'rgba(52,62,72,.55)'; g.shadowBlur = 70 * k; g.shadowOffsetX = 34 * k; g.shadowOffsetY = 10 * k;
    quad(x, x + wd, f, f - up); g.fillStyle = '#c01020'; g.fill();
    g.restore();
    // its picture in the floor: small, so that it is soft when it is drawn large
    const q = 14, rh = h * 0.3, c = mk((wd + rh * TAN * 2 + 120 * k) / q, rh / q), z = c.getContext('2d');
    z.scale(1 / q, 1 / q); z.beginPath(); z.moveTo(60 * k, 0); z.lineTo(60 * k + wd, 0); z.lineTo(60 * k + wd + rh * TAN, rh); z.lineTo(60 * k + rh * TAN, rh); z.closePath();
    z.fillStyle = grad(z, 0, 0, 0, rh, [[0, 'rgba(196,20,34,.62)'], [0.35, 'rgba(205,44,56,.26)'], [1, 'rgba(210,60,70,0)']]); z.fill();
    g.imageSmoothingEnabled = true; g.imageSmoothingQuality = 'high';
    g.drawImage(c, x - 60 * k, f, c.width * q, c.height * q);
    glow(g, x + wd / 2, f, wd * 0.62, 1, 0.045, 'rgba(60,10,16,.55)', 'rgba(60,10,16,0)');
    // the paint: light from above, a little darker at the foot; its near edge shows its thickness
    quad(x, x + wd, f, f - up);
    g.fillStyle = grad(g, x, 0, x + wd * 0.5, f, [[0, '#ea2632'], [0.42, '#d91624'], [0.8, '#c20f1d'], [1, '#a90c18']]); g.fill();
    g.save(); g.clip();
    glow(g, x + wd * 0.9 + dx * 0.75, h * 0.1, h * 0.55, 1.1, 0.8, 'rgba(255,120,110,.34)', 'rgba(255,120,110,0)');
    glow(g, x + wd * 0.5, f, wd * 0.8, 1, 0.16, 'rgba(255,150,140,.20)', 'rgba(255,150,140,0)');
    g.restore();
    quad(x - 11 * k, x, f, f - up); g.fillStyle = grad(g, 0, 0, 0, f, [[0, '#ff6a6a'], [0.5, '#8f0a15'], [1, '#6d0710']]); g.fill();
    g.fillStyle = 'rgba(255,255,255,.5)'; quad(x, x + 1.5 * k, f, f - up); g.fill();
  }
  // The scale on the wall beside it: 50 ticks from the floor up, every fifth long. x: the panel's right foot
  const TICKS = 50;
  function scale(g, h, x, col, n = TICKS) {
    const f = h * FLOOR, top = h * 0.05, st = (f - top) / TICKS, k = h / 1080;
    g.fillStyle = col;
    for (let i = 1; i <= n; i++) {
      const y = f - i * st, th = (i % 5 ? 5 : 8) * k, l = (i % 5 ? 46 : 104) * k, a = x + 26 * k + (f - y) * TAN;
      g.beginPath(); g.moveTo(a, y + th / 2); g.lineTo(a + l, y + th / 2); g.lineTo(a + l + th * TAN, y - th / 2); g.lineTo(a + th * TAN, y - th / 2); g.closePath(); g.fill();
    }
  }
  // the whole picture: x is the panel's left foot, share of the width (over 1: no panel in sight)
  function studio(g, w, h, x) {
    shape(); room(g, w, h, Math.min(0.72, x + 0.15));
    if (x < 1) { panel(g, w, h, x * w, WIDE * h); scale(g, h, x * w + WIDE * h, INK); }
    grain(g, w, h);
  }

  // Where the panel stands, by screen. It walks from one place to the next (css, .3 s) and stops behind what matters.
  const AT = { title: 0.47, main: 0.47, team: 0.47, driver: 0.47, mode: 0.12, welcome: 0.06, track: 0.93, gen: 0.93, genSaved: 0.99, setup: 0.97, carsetup: 0.97,
    settings: 0.62, gfxadv: 0.62, keys: 0.62, controls: 0.97, wheel: 0.62, wheelmap: 0.62, wheelcal: 0.62, profile: 0.97, loading: 0.05, results: 0.7, quali: 0.7, standings: 0.7, offers: 0.06, ttend: 0.52, pause: 0.7 };
  // (upright, only the pictures keep it: a list has the whole width)
  const UP = { title: 0.12, main: 0.12, team: 0.12, driver: 0.12, mode: 0.12, welcome: 0.12, loading: 0.66, results: 0.12, quali: 0.12, standings: 0.12, ttend: 0.12, offers: 0.12 };
  const LIE = { settings: 1.3, gfxadv: 1.3, keys: 1.3, wheelmap: 1.3, wheel: 1.3, setup: 1.3 }; // (lying, a list has it too)
  const at = n => (upright() ? (UP[n] == null ? 1.3 : UP[n]) : phone() && LIE[n] ? LIE[n] : AT[n] == null ? 0.9 : AT[n]);

  // #skinbg: the room, the panel (its own canvas, moved), the scale in two inks (the dark one as far as it has counted),
  // and a photograph of the car for when there is no live one
  const B = { host: null, room: null, box: null, x: null, kind: null, name: '', timer: 0, w: 0, h: 0, img: null, team: -1, wait: false };
  function bgBuild() {
    const w = innerWidth, H = innerHeight, d = Math.min(1.5, G.devicePixelRatio || 1), P = B.host;
    if (!P || (B.w === w && B.h === H)) return;
    B.w = w; B.h = H; shape();
    P.textContent = ''; P.style.setProperty('--floor', FLOOR);
    const c = mk(w * d, H * d), g = c.getContext('2d'); c.className = 'sv-room';
    room(g, w * d, H * d); grain(g, w * d, H * d);
    // (the panel's canvas begins `L` left of its foot, room for the shade)
    const L = 0.1 * H, W = (WIDE + FLOOR * TAN + 0.36) * H, box = h('div', 'sv-box'), p = mk(W * d, H * d);
    panel(p.getContext('2d'), W * d, H * d, L * d, WIDE * H * d);
    const pale = mk(W * d, H * d), dark = mk(W * d, H * d);
    scale(pale.getContext('2d'), H * d, (L + WIDE * H) * d, 'rgba(21,24,28,.17)'); scale(dark.getContext('2d'), H * d, (L + WIDE * H) * d, INK);
    pale.className = 'sv-pale'; dark.className = 'sv-dark';
    for (const q of [p, pale, dark]) { q.style.cssText = `width:${W}px;height:${H}px`; box.appendChild(q); }
    box.style.left = -L + 'px';
    B.room = c; B.box = box;
    B.img = h('img', 'sv-photo'); B.img.alt = ''; B.img.decoding = 'async'; B.team = -1;
    P.append(c, box, B.img);
    place(at(B.name), false);
    photo();
  }
  function place(x, walk) {
    if (!B.box) { B.x = x; return; }
    B.box.classList.toggle('walk', !!walk && !Skin.still());
    B.box.style.transform = `translate3d(${Math.round(x * B.w)}px,0,0)`;
    B.x = x;
  }
  // the team whose car stands in the menus: the one last raced
  function myTeam() {
    const L = F1.Game.lastRun && F1.Game.lastRun();
    return L ? L.team : (F1.Game.flow && F1.Game.flow.team) || 0;
  }
  const LIVE = { team: 1, driver: 1, main: 1 }; // (screens with the live car, where the machine has one)
  const live = () => !!(F1.R3Show && doc.body.classList.contains('three'));
  function photo() {
    if (!B.img) return;
    const on = B.name === 'title' || (LIVE[B.name] && (!live() || B.wait));
    B.host.classList.toggle('photo', !!on);
    if (!on) return;
    const F = F1.Game.flow || {}, k = B.name === 'team' ? (F.teamFocus == null ? F.team || 0 : F.teamFocus) : B.name === 'driver' ? F.team || 0 : myTeam();
    const src = car(k, 'front34');
    if (B.src !== src) { B.src = src; const im = B.img; im.classList.remove('in'); im.src = src; im.decode().catch(() => {}).then(() => { if (B.src === src) im.classList.add('in'); }); }
    B.img.dataset.at = B.name;
  }
  // (after a race the live car's programs are built anew, which takes seconds on a busy machine: the photograph, at the
  // same angle on the same wall, stays until the car stands there)
  function stands() {
    if (!B.host || B.kind !== 'show') return;
    if (F1.R3Show.shown === false) { B.timer = setTimeout(stands, 100); return; }
    B.wait = false; B.host.classList.add('clear'); clearTimeout(B.off); B.off = setTimeout(photo, 160);
  }
  const bg = {
    mount(el) { B.host = el; B.w = 0; bgBuild(); },
    unmount() { clearTimeout(B.timer); B.host = B.box = B.room = B.img = null; B.w = 0; B.x = null; B.src = null; },
    // 'menu', 'load', 'show' (the live car is on, painted before the same wall), null
    set(kind) {
      const was = B.kind; B.kind = kind;
      clearTimeout(B.timer);
      if (!B.host) return;
      if (kind === 'show') { B.wait = true; F1.R3Show.shown = false; photo(); B.timer = setTimeout(stands, was ? 330 : 0); }
      else { B.wait = false; B.host.classList.remove('clear'); }
      if (kind !== 'load') B.host.style.setProperty('--p', 1);
    },
    screen(name) {
      const from = B.name; B.name = name;
      if (!B.host) return;
      bgBuild();
      B.host.style.setProperty('--p', 1);
      const x = at(name);
      if (B.x == null || !from) place(x, false);
      else if (Math.abs(B.x - x) > 0.005) place(x, true);
      photo();
    },
    progress() { /* (css: the scale is shown up to --p) */ },
  };
  addEventListener('resize', () => {
    if (Skin.id !== 'silver') return;
    clearTimeout(B.rs); B.rs = setTimeout(() => { bgBuild(); $$(doc, '.sv-own').forEach(ownPaint); }, 120);
  });
  // a studio of its own for a screen that is shown over the race (results, or the settings opened from the pause)
  function ownPaint(c) {
    const d = Math.min(1.5, G.devicePixelRatio || 1); c.width = innerWidth * d; c.height = innerHeight * d;
    studio(c.getContext('2d'), c.width, c.height, +c.dataset.x);
  }
  function ownRoom(el, x) { const c = h('canvas', 'sv-own'); c.dataset.x = x; el.insertBefore(c, el.firstChild); ownPaint(c); }

  // the live car: the photographs' own angle, so that both stand alike
  const VIEW = { pos: [6.9, 1.75, 7.6], at: [0.3, 0.38, 0.1], fov: 30.6, ang: 0, spin: 0, shift: [0.155, 0.185], glow: 0, ring: 0, exp: 1.32, vignette: 0, mirror: 0.2, shade: 0.9 };
  const wallAt = x => (g, w, H) => studio(g, w, H, x);
  const SHOW = {
    main: Object.assign({}, VIEW, { paint: wallAt(AT.main) }),
    team: Object.assign({}, VIEW, { paint: wallAt(AT.team) }),
    driver: Object.assign({}, VIEW, { fov: 27.4, paint: wallAt(AT.driver) }),
  };

  // ================= the frame =================
  // Every screen: the masthead at the top left (the red tag says which part of the game, the slab under it which page),
  // the steps of the way to a race at the top right, the prompts at the bottom right. All three on graphite, all cut.
  const NOTES = new WeakMap(); // an option row -> { label, sub }
  function mast(el, tag, title, extra) {
    const m = h('header', 'mast', `<div class="mast-tag"><span>${tag || ''}</span></div><div class="mast-t"></div>`);
    const s = $(m, '.mast-t');
    if (typeof title === 'string') s.innerHTML = `<h1>${title}</h1>`; else { s.appendChild(title); }
    if (extra) m.appendChild(extra);
    el.insertBefore(m, el.firstChild);
    if (!tag) m.classList.add('no-tag');
    return m;
  }
  const every = (scr, f) => (scr.items || []).forEach((it, k) => { const old = it.onFocus; it.onFocus = () => { if (old) old(); f(it, k); }; });
  // what an option row does, said beside the list
  function noteFor(scr, host, first) {
    const n = h('aside', 'note', '<h2></h2><p></p>'); host.appendChild(n);
    const H = $(n, 'h2'), P = $(n, 'p');
    every(scr, it => {
      const d = NOTES.get(it.el), t = d ? d.label : it.el.classList.contains('btn') ? $(it.el, 'span').textContent : (($(it.el, '.on') || it.el).firstChild || {}).textContent || '';
      const b = it.el.classList.contains('btn'); n.classList.toggle('mute', b && !first);
      H.textContent = t; P.innerHTML = d ? d.sub || '' : ($(it.el, '.on small') || {}).textContent || (first && it.el.classList.contains('btn') ? first[t.trim().toUpperCase()] || '' : '');
    });
    return n;
  }
  // The same on the red panel: the name of the row in focus, its value as large as the panel carries, what it does; and
  // the scale on the wall beside it counts how far up its range the value stands.
  const setP = v => { if (B.host) B.host.style.setProperty('--p', Math.max(0, Math.min(1, v)).toFixed(3)); };
  function panelNote(scr, host, list, say, draw) {
    const n = h('aside', 'pnote', '<h2></h2><b></b><p></p>'), H = $(n, 'h2'), V = $(n, 'b'), P = $(n, 'p'); host.appendChild(n);
    // (a value of another row of the page, as it stands now)
    const paint = draw ? Show(host, draw) : null, q = l => { for (const it of scr.items) { const d = NOTES.get(it.el); if (d && d.label === l) return d.values[Math.max(0, d.at())]; } return null; };
    let cur = null;
    const tell = () => {
      if (!cur) return;
      const e = cur.el, d = NOTES.get(e), x = say ? say(e) : null;
      const v = d ? d.text() : x ? x.v : '', t = d ? d.label : x && x.t ? x.t : e.classList.contains('btn') ? $(e, 'span').textContent.toLowerCase().replace(/^./, c => c.toUpperCase()) : '';
      H.textContent = t; V.textContent = v; V.className = v.length < 5 ? 'xl' : v.length < 9 ? 'l' : 'm';
      P.innerHTML = d ? d.sub || '' : x ? x.p : '';
      if (paint && (d || draw === 'wheel' || !e.classList.contains('btn'))) paint(d, q);
      setP(d && d.values.length > 1 ? Math.max(0, d.at()) / (d.values.length - 1) : 1);
    };
    every(scr, it => { cur = it; tell(); });
    // (never the note itself: it would call itself for ever)
    const eye = new MutationObserver(tell); [].concat(list).forEach(e => eye.observe(e, { childList: true, characterData: true, subtree: true }));
    return n;
  }
  // Q and E, or the bumpers, go through sections
  const sectionKeys = (scr, step) => {
    const old = scr.onKey;
    scr.onKey = c => {
      if (c === 'KeyQ' || c === 'PageUp') { step(-1); return true; }
      if (c === 'KeyE' || c === 'PageDown' || c === 'Tab') { step(1); return true; }
      return old ? old(c) : false;
    };
  };
  const keycap = t => `<span class="key">${t}</span>`;
  // the words of a section bar: names, which is on, what a click does
  function tabBar(names, on, set, pad) {
    const b = h('nav', 'tabs');
    b.appendChild(h('span', 'key', pad ? 'LB' : 'Q'));
    names.forEach((n, k) => { const e = h('button', 'tab' + (k === on ? ' on' : ''), `<span>${n}</span>`); e.addEventListener('click', () => set(k)); b.appendChild(e); });
    b.appendChild(h('span', 'key', pad ? 'RB' : 'E'));
    return b;
  }
  // names that the game writes in capitals, as names
  const LITTLE = /^(of|the|and|di|de|du|da|la)$/;
  const proper = t => t.toLowerCase().replace(/[^\s/(\u2019'-]+/g, (w, i) => (i && LITTLE.test(w) ? w : w[0].toUpperCase() + w.slice(1)));
  // A list longer than its room ends on a whole row, and under it stands how many there are to come. (The rows snap to its
  // top, js only cuts the part of a row off at its end)
  function fit(list, rows = ':scope > *') {
    if (!list || list._fit) return; list._fit = true; list.classList.add('fit');
    const more = h('div', 'more', `<span></span>${icon('down')}`), say = $(more, 'span');
    if (list.parentNode.classList.contains('two')) { const c = h('div', 'col'); list.before(c); c.append(list, more); } else list.after(more);
    let pad = -1, now = '';
    const run = () => {
      if (!list.isConnected) return;
      const k = list.getBoundingClientRect(), H = list.clientHeight, L = $$(list, rows).map(e => [e, e.getBoundingClientRect()]).filter(q => q[1].height > 0);
      if (!L.length || !H) return;
      if (pad < 0) { // (room after the last row, so that the end of the list, too, begins with a whole row)
        const T = list.scrollTop, end = L[L.length - 1][1].bottom - k.top + T, first = L.find(q => q[1].top - k.top + T >= end - H - 1);
        pad = end > H + 2 && first ? Math.max(0, first[1].top - k.top + T + H - end) : 0; list.style.paddingBottom = pad + 'px';
      }
      let cut = 0, last = -1, n = 0;
      if (list.scrollHeight > H + 2) {
        L.forEach((q, i) => { if (q[1].bottom - k.top <= H + 1) last = i; });
        while (last > 0 && L[last][0].classList.contains('sec')) last--; // (no heading without its rows)
        cut = Math.max(0, H - (L[Math.max(0, last)][1].bottom - k.top));
        for (let i = last + 1; i < L.length; i++) if (!L[i][0].classList.contains('sec')) n++;
      }
      const s = Math.round(cut) + '/' + n; if (s === now) return; now = s;
      list.style.clipPath = cut ? `inset(0 0 ${Math.round(cut)}px 0)` : ''; more.style.transform = cut ? `translateY(${-Math.round(cut)}px)` : '';
      more.classList.toggle('on', n > 0); say.textContent = n ? n + ' more' : '';
    };
    list.addEventListener('scroll', run, { passive: true });
    new ResizeObserver(() => { pad = -1; now = ''; run(); }).observe(list);
    more.addEventListener('click', () => list.scrollBy({ top: list.clientHeight * 0.8, behavior: Skin.still() ? 'auto' : 'smooth' }));
  }
  const OVER = { results: 1, standings: 1, offers: 1, quali: 1, ttend: 1 };

  const parts = {
    foot(el, d) {
      el.innerHTML = d.prompts.filter(p => p !== '|').map(([k, t]) => `<span>${/^(LB|Q) \/ /.test(k) ? k.split(' / ').map(keycap).join('') : keycap(k)}<em>${t[0].toUpperCase() + t.slice(1)}</em></span>`).join('');
      el.className = 'foot';
    },
    header(el, d) {
      el.dataset.tag = $$(el, '.ev').map(e => e.textContent).join(', ');
      el.innerHTML = `<ol class="steps">${d.steps.map((s, k) => `<li class="${k < d.at ? 'done' : k === d.at ? 'cur' : ''}"><b>${k + 1}</b><span>${s}</span></li>`).join('')}</ol>`;
    },
    opt(el, d) {
      NOTES.set(el, d);
      el.classList.add(d.fine ? 'fine' : d.values.length > 2 ? 'few' : 'duo'); // (on or off: the word says it, no marks under it)
    },
    teamcard(el, d) {
      const t = d.team;
      el.innerHTML = `<div class="tm-name">${t.name.split(' ').map(w => `<span>${w}</span>`).join(' ')}</div>
        <dl class="facts"><div><dt>Rating</dt><dd>${t.rating}</dd></div><div><dt>Engine</dt><dd>${t.engine}</dd></div></dl>
        <div class="tm-m">${$(el, '.tc-mtr').innerHTML}</div>
        <div class="tm-d">${t.drivers.map(q => `<div><b>${q[3]}</b><span>${q[0]} <strong>${q[1]}</strong></span></div>`).join('')}</div>`;
      el.className = 'tm-card';
    },
    // the race about to start: the circuit drawn on the wall, who drives, and the facts as a ruled list
    raceinfo(info, d) {
      const m = $(info, 'canvas');
      if (m && d.track) { const cv = h('canvas', 'plan'); m.after(cv); m.className = 'gone'; requestAnimationFrame(() => { try { plan(cv, peek(d.track.id), { pad: 40, bare: true }); } catch (e) { /* no map for this one */ } }); }
      if (!d.track) info.classList.add('season'); else info.classList.remove('season');
      const dn = $(info, '.wk-drv .dn'); if (dn) dn.innerHTML = d.kind === 'spectate' ? 'Spectating<em>Every car, every camera</em>' : `<small>${d.team.drivers[d.driver][0]}</small> ${d.team.drivers[d.driver][1]}<em>${d.team.name}</em>`;
    },
  };

  function frame(scr, c) {
    const el = scr.el, id = c.id;
    el.classList.add('sv');
    if (OVER[id] || c.opts.back === 'pause') { ownRoom(el, at(id)); el.classList.add('own'); }
    const hdr = $(el, '.hdr'), t = $(el, '.h1, .pg-t'), cr = $(el, '.crumbs');
    if (t && id !== 'pause') {
      const small = $(t, 'small'); if (small) small.remove();
      const m = mast(el, hdr ? hdr.dataset.tag : cr ? cr.textContent.replace(/\s*\/\s*/g, ', ') : '', t.innerHTML);
      if (small) $(m, '.mast-t').appendChild(h('span', 'mast-s', small.innerHTML));
      const par = t.parentNode; t.remove(); if (cr && !hdr) cr.remove();
      if (par.classList.contains('gx-head') && !par.children.length) par.remove();
    }
    const n = $$(el, '.foot'); n.forEach(f => el.appendChild(f));
  }

  // ================= circuits, drawn =================
  // A circuit as a drawing on the wall: one graphite line, a tick every 500 m with the kilometres written, the corners'
  // numbers outside each bend, the sectors marked across the line, the overtake zones as a second line beside it.
  function plan(cv, tr, o = {}) {
    const d = Math.min(2, G.devicePixelRatio || 1), W = cv.clientWidth, H = cv.clientHeight;
    if (!W || !H || !tr) return;
    cv.width = W * d; cv.height = H * d;
    const g = cv.getContext('2d'); g.setTransform(d, 0, 0, d, 0, 0);
    const N = tr.N, u = parseFloat(getComputedStyle(doc.documentElement).fontSize) / 10, bare = o.bare || Math.min(W, H) < 240 * u, // (small: the line, the start and the way round)
      pad = (o.pad || 64) * u;
    let a = 1e9, b = 1e9, c = -1e9, e = -1e9, cx = 0, cy = 0;
    for (let i = 0; i < N; i++) { a = Math.min(a, tr.x[i]); b = Math.min(b, tr.y[i]); c = Math.max(c, tr.x[i]); e = Math.max(e, tr.y[i]); }
    const k = Math.min((W - 2 * pad) / (c - a), (H - 2 * pad) / (e - b)), ox = (W - (c - a) * k) / 2 - a * k, oy = (H - (e - b) * k) / 2 - b * k;
    const X = i => ox + tr.x[((i % N) + N) % N] * k, Y = i => oy + tr.y[((i % N) + N) % N] * k;
    // the outward side of the line at i: away from the middle of the bend it is in, or of the circuit
    const nx = i => tr.nx[((i % N) + N) % N], ny = i => tr.ny[((i % N) + N) % N];
    for (let i = 0; i < N; i++) { cx += tr.x[i]; cy += tr.y[i]; } cx = ox + cx / N * k; cy = oy + cy / N * k;
    const out = i => ((X(i) - cx) * nx(i) + (Y(i) - cy) * ny(i) > 0 ? 1 : -1);
    const line = (i0, i1, off = 0) => { g.beginPath(); for (let i = i0; i <= i1; i += 2) { const x = X(i) + nx(i) * off, y = Y(i) + ny(i) * off; if (i === i0) g.moveTo(x, y); else g.lineTo(x, y); } };
    g.lineJoin = 'round'; g.lineCap = 'butt';
    // the shade of the line on the wall, then the line
    g.save(); g.translate(7 * u, 9 * u); line(0, N); g.closePath(); g.strokeStyle = 'rgba(40,52,62,.10)'; g.lineWidth = 11 * u; g.stroke(); g.restore();
    // overtake zones
    const block = []; // (what a number keeps clear of: x, y, how far)
    if (!bare) for (const z of tr.drs || []) {
      const i0 = Math.round(z.act / tr.ds), i1 = Math.round(z.end / tr.ds), j = i1 < i0 ? i1 + N : i1, s = -out(Math.round((i0 + j) / 2));
      for (let i = i0; i <= j; i += 3) block.push([X(i) + nx(i) * s * 13 * u, Y(i) + ny(i) * s * 13 * u, 14 * u]);
      line(i0, j, s * 13 * u); g.strokeStyle = '#0a7a3b'; g.lineWidth = 5 * u; g.stroke();
    }
    line(0, N); g.closePath(); g.strokeStyle = INK; g.lineWidth = 7 * u; g.stroke();
    // ticks
    const F = (w, s) => { g.font = `${w} ${s * u}px 'Barlow Semi Condensed', sans-serif`; };
    const taken = [];
    g.textAlign = 'center'; g.textBaseline = 'middle';
    // the corners first: their numbers matter more than the kilometres
    // (outside the bend; where that is too near another part of the circuit, further out, a little along it, or inside)
    if (!bare) for (let i = 0; i < N; i += 3) block.push([X(i), Y(i), 16.5 * u]);
    if (!bare) for (let m = 500; m < tr.L - 120; m += 500) { const i = Math.round(m / tr.ds), s = -out(i); for (const d of m % 1000 ? [7, 12] : [9, 19]) block.push([X(i) + nx(i) * s * d * u, Y(i) + ny(i) * s * d * u, 13 * u]); } // (and of the ticks)
    const clear = (x, y) => { let m = 1e9; for (const q of block) { const e = Math.hypot(q[0] - x, q[1] - y) - q[2]; if (e < m) m = e; } return m; };
    const open = (x, y, r) => { for (const q of taken) if (Math.hypot(q[0] - x, q[1] - y) < q[2] + r) return false; return true; };
    { const s = out(0); taken.push([X(0) + nx(0) * s * 30 * u, Y(0) + ny(0) * s * 30 * u, 15 * u], [X(0), Y(0), 14 * u]); }
    const label = (i, s, offs, r, txt, draw) => {
      let best = null;
      for (const side of [s, -s]) for (const off of offs) for (const al of [0, 14, -14]) {
        const x = X(i) + nx(i) * side * off * u + tr.tx[i] * al * u, y = Y(i) + ny(i) * side * off * u + tr.ty[i] * al * u;
        if (x < 12 * u || y < 12 * u || x > W - 12 * u || y > H - 12 * u || !open(x, y, r)) continue;
        const e = clear(x, y); if (e >= 0) { taken.push([x, y, r]); draw(txt, x, y); return; }
        if (!best || e > best[0]) best = [e, x, y];
      }
      if (best && best[0] > -5 * u) { taken.push([best[1], best[2], r]); draw(txt, best[1], best[2]); }
    };
    if (!bare && o.corners !== false) (tr.apexes || []).forEach((p, n) => label(((p.i % N) + N) % N, p.k > 0 ? -1 : 1, [27, 38, 50], 11 * u, n + 1, (t, x, y) => { F(700, 20); g.fillStyle = INK; g.fillText(t, x, y + u); }));
    if (!bare) for (let m = 500; m < tr.L - 120; m += 500) {
      const i = Math.round(m / tr.ds), s = -out(i), l = (m % 1000 ? 9 : 16) * u;
      g.beginPath(); g.moveTo(X(i) + nx(i) * s * 3 * u, Y(i) + ny(i) * s * 3 * u); g.lineTo(X(i) + nx(i) * s * (3.5 * u + l), Y(i) + ny(i) * s * (3.5 * u + l)); g.strokeStyle = INK; g.lineWidth = 2.2 * u; g.stroke();
      if (m % 1000 === 0) { const x = X(i) + nx(i) * s * 36 * u, y = Y(i) + ny(i) * s * 36 * u; if (open(x, y, 18 * u) && clear(x, y) > 2 * u) { taken.push([x, y, 18 * u]); F(500, 16); g.fillStyle = '#414951'; g.fillText(m / 1000 + ' km', x, y); } }
    }
    // sectors, and the start with the way it goes
    if (tr.sectors && !bare) for (const q of [1, 2]) { const i = Math.round(tr.sectors[q] / tr.ds); g.beginPath(); g.moveTo(X(i) - nx(i) * 13 * u, Y(i) - ny(i) * 13 * u); g.lineTo(X(i) + nx(i) * 13 * u, Y(i) + ny(i) * 13 * u); g.strokeStyle = '#fff'; g.lineWidth = 7 * u; g.stroke(); g.strokeStyle = INK; g.lineWidth = 3 * u; g.stroke(); }
    g.beginPath(); g.moveTo(X(0) - nx(0) * 16 * u, Y(0) - ny(0) * 16 * u); g.lineTo(X(0) + nx(0) * 16 * u, Y(0) + ny(0) * 16 * u); g.strokeStyle = RED; g.lineWidth = 6 * u; g.stroke();
    { const i = 0, s = out(0), px = X(i) + nx(i) * s * 30 * u, py = Y(i) + ny(i) * s * 30 * u, tx = tr.tx[0], ty = tr.ty[0], r = 13 * u;
      g.fillStyle = RED; g.beginPath(); g.moveTo(px + tx * r * 1.3, py + ty * r * 1.3); g.lineTo(px - tx * r * .7 - ty * r * .8, py - ty * r * .7 + tx * r * .8); g.lineTo(px - tx * r * .7 + ty * r * .8, py - ty * r * .7 - tx * r * .8); g.closePath(); g.fill(); }
  }
  const peek = id => (F1.Premade && F1.Premade[id]) || F1.Race.getTrack(id);

  // ================= what a setting does, drawn =================
  // Before the red panel, on the studio's floor: the car from the side with the camera where the setting puts it, a
  // monitor with the race on it, or a plotted curve (from the game's own steering functions, so it is the true one).
  // (and a steering wheel, for the pages about one)
  const WHEEL = '<path class="a" d="M52 34h136l26 22 12 56-10 52-22 18h-22l-12-30H80l-12 30H46l-22-18-10-52 12-56z"/><path class="b" d="M24 60l22-20 6 44-8 60 14 32H48l-20-16-9-48zM216 60l-22-20-6 44 8 60-14 32h10l20-16 9-48z"/><path class="c" d="M82 52h76v44H82z"/><path class="d" d="M88 58h64v5H88zM88 86h26v5H88zM126 86h26v5h-26z"/><path class="n" d="M112 68h16v13h-16z"/><g class="r"><circle cx="66" cy="60" r="6"/><circle cx="174" cy="60" r="6"/></g><g class="c"><circle cx="66" cy="82" r="6"/><circle cx="174" cy="82" r="6"/><circle cx="92" cy="122" r="11"/><circle cx="120" cy="122" r="11"/><circle cx="148" cy="122" r="11"/></g><path class="k" d="M92 122v-9M120 122l6-7M148 122l-7-6"/>';
  const dial = () => h('div', 'dial', `<svg viewBox="0 0 240 200" aria-hidden="true">${WHEEL}</svg>`);
  const Show = (() => {
    const GY = 436, S0 = 'http://www.w3.org/2000/svg';
    const f = (x, n = 1) => +x.toFixed(n);
    // the car: x its left edge, w its width; at() a point of the photograph on the page
    const side = (x, w, more = '') => `<image href="${car(myTeam(), 'side')}" x="${x}" y="${f(GY - 285 * w / 1479)}" width="${w}" height="${f(303 * w / 1479)}" ${more}/>`;
    const at = (x, w) => (ix, iy) => [x + ix * w / 1479, GY + (iy - 285) * w / 1479];
    const front = (x, w) => `<image href="${car(myTeam(), 'front')}" x="${x}" y="${f(GY - 305 * w / 780)}" width="${w}" height="${f(351 * w / 780)}"/>`;
    const two = d => `<path d="${d}" fill="none" stroke="#fff" stroke-width="6"/><path d="${d}" fill="none" stroke="${INK}" stroke-width="2.6"/>`; // (a line that reads on the wall, the paint and the car)
    // a camera: where it stands, which way it looks (degrees, 0 = to the right), how far, how wide
    function cam([x, y], a, len, fov) {
      const t = Math.tan(fov / 2 * Math.PI / 180) * len;
      return `<g transform="translate(${f(x)} ${f(y)}) rotate(${a})"><path d="M0 0L${len} ${f(-t)}V${f(t)}z" fill="rgba(255,255,255,.3)"/>${two(`M${len} ${f(-t)}L0 0L${len} ${f(t)}`)}<path d="M-34-13H-4V-6L10-14V14L-4 6V13H-34z" fill="${INK}" stroke="#fff" stroke-width="3" stroke-linejoin="round"/></g>`;
    }
    // how far from its usual place: the place as a ring, the way as a line
    const moved = ([x0, y0], [x1, y1]) => (Math.hypot(x1 - x0, y1 - y0) < 2 ? '' : `<circle cx="${f(x0)}" cy="${f(y0)}" r="7" fill="none" stroke="#fff" stroke-width="3"/>` + two(`M${f(x0)} ${f(y0)}L${f(x1)} ${f(y1)}`));
    const CAMS = {
      chase: z => side(270, 500) + cam([150, 268], 10, 300, 40 / z), far: z => side(370, 400) + cam([60, 236], 11, 400, 34 / z),
      tcam: z => side(250, 520) + cam(at(250, 520)(640, 14), 5, 300, 52 / z), cockpit: z => side(250, 520) + cam(at(250, 520)(712, 88), 2, 270, 46 / z),
      helmet: z => side(250, 520) + cam(at(250, 520)(700, 74), 3, 270, 46 / z), tv: z => side(130, 520) + `<path d="M716 436V190M700 436h32" stroke="${INK}" stroke-width="6"/>` + cam([716, 180], 154, 330, 30 / z),
    };
    // a graphite card with a cut end; in it a plot. fn: 0..1 or -1..1 in, out the same
    const card = (w, inner) => `<path d="M${770 - w} 196H770L${770 - 87} 436H${770 - w}z" fill="#23272d"/>${inner}`;
    function plot(fn, o) {
      const x0 = 330, y0 = 222, W = 330, H = 168, lo = o.both ? -1 : 0, X = v => x0 + (v - lo) / (1 - lo) * W, Y = v => y0 + H - (v - lo) / (1 - lo) * H, P = [];
      for (let i = 0; i <= 80; i++) { const v = lo + (1 - lo) * i / 80; P.push(`${f(X(v))} ${f(Y(Math.max(lo, Math.min(1, fn(v)))))}`); }
      let g = ''; for (let i = 0; i <= 4; i++) g += `M${x0} ${y0 + H * i / 4}H${x0 + W}M${x0 + W * i / 4} ${y0}V${y0 + H}`;
      return card(480, `<path d="${g}" stroke="rgba(255,255,255,.2)" stroke-width="1.5" fill="none"/>${o.ref ? `<path d="M${X(lo)} ${Y(lo)}L${X(1)} ${Y(1)}" stroke="#8a949d" stroke-width="2.5" stroke-dasharray="8 7"/>` : ''}<path d="M${P.join('L')}" fill="none" stroke="#fff" stroke-width="6" stroke-linejoin="round"/><text x="${x0}" y="${y0 + H + 28}">${o.x}</text><text transform="translate(${x0 - 12} ${y0 + H}) rotate(-90)">${o.y}</text>${o.end ? `<text x="${x0 + W}" y="${y0 + H + 28}" text-anchor="end">${o.end}</text>` : ''}`);
    }
    // sound: a strip of it. a: how loud
    function wave(kind, a) {
      let d = ''; const N = 220, w = 372;
      for (let i = 0; i <= N; i++) {
        const t = i / N, r = Math.sin(i * 12.9898) * 43758.5453, n = (r - Math.floor(r)) * 2 - 1;
        const v = kind === 'music' ? Math.sin(t * 63) * (0.35 + 0.65 * Math.pow(Math.abs(Math.cos(t * 12.6)), 3)) : kind === 'sfx' ? n * Math.exp(-((t * 3) % 1) * 4) : kind === 'synth' ? (Math.sin(t * 100) + 0.45 * Math.sin(t * 200 + 1)) / 1.35 : (Math.sin(t * 100) + 0.5 * Math.sin(t * 151 + 1) + 0.7 * n) / 2;
        d += (i ? 'L' : 'M') + f(318 + t * w) + ' ' + f(316 - v * a * 92);
      }
      return card(480, `<path d="M318 316H690" stroke="rgba(255,255,255,.3)" stroke-width="2"/><path d="${d}" fill="none" stroke="#fff" stroke-width="3.4" stroke-linejoin="round"/>`);
    }
    // a monitor with the race on it, 400 x 225 inside
    const TREES = [[34, 104, 30], [352, 103, 34], [84, 101, 20], [318, 101, 22], [8, 110, 42], [388, 111, 46], [118, 100, 14], [286, 100, 15], [62, 102, 24], [336, 102, 26], [100, 100, 17], [302, 100, 18], [22, 106, 34], [370, 106, 38]];
    function scene(o = {}) {
      const n = o.trees == null ? 9 : o.trees;
      return `<path fill="#cfdbe4" d="M0 0h400v225H0z"/>${o.hills === false ? '' : '<path fill="#9db0bd" d="M0 86l46-20 40 13 58-26 52 27 64-20 58 19 82-24v50H0z"/>'}<path fill="#75906a" d="M0 100h400v125H0z"/>
        ${TREES.slice(0, n).map(([x, y, s]) => `<path fill="#46603f" d="M${x - s * 0.42} ${y}q${s * 0.1} ${-s} ${s * 0.42} ${-s}t${s * 0.42} ${s}z"/>`).join('')}
        <path fill="#d9dde0" d="M180 100h40l196 125H-16z"/><path fill="#59626b" d="M183 100h34l172 125H11z"/>${o.line ? o.line.map((c, i) => `<path fill="${c}" d="${['M197 118h6l3 18h-12z', 'M193 142h14l5 26h-24z', 'M186 176h28l9 40h-46z'][i]}"/>`).join('') : ''}`;
    }
    const screen = (inner, k = '') => `<g transform="translate(286 176) ${k}"><path fill="${INK}" d="M-10-10h440v258H-10z"/><path fill="#59626b" d="M150 248h120l14 12H136z"/><svg width="420" height="236" viewBox="0 0 400 225" preserveAspectRatio="none">${inner}</svg></g>`;
    const ahead = (x, y, w) => `<image href="${car((myTeam() + 3) % F1.Data.TEAMS.length, 'rear34')}" x="${x}" y="${y}" width="${w}" height="${f(w * 385 / 1105)}"/>`;
    const slab = (x, y, w, hh, c = 'rgba(35,39,45,.95)') => `<path fill="${c}" d="M${x} ${y}h${w}l${f(-hh * 0.364)} ${hh}h${f(-w + hh * 0.364)}z"/>`;
    const tower = (V, k = 1) => `<g transform="translate(10 10) scale(${k})">${V.map((v, i) => `<path fill="${i === 2 ? '#fff' : 'rgba(35,39,45,.95)'}" d="M0 ${i * 19}h118v18H0z"/><path fill="${i === 2 ? RED : '#e6eaee'}" d="M0 ${i * 19}h20v18H0z"/><text x="10" y="${i * 19 + 14}" text-anchor="middle" style="font-size:13px;font-weight:700;fill:${i === 2 ? '#fff' : INK}">${i + 4}</text><text x="28" y="${i * 19 + 14}" style="font-size:13px;font-weight:700;fill:${i === 2 ? INK : '#fff'}">${['LAU', 'WHI', 'YOU', 'SHA', 'LIN'][i]}</text><text x="112" y="${i * 19 + 14}" text-anchor="end" style="font-size:13px;fill:${i === 2 ? INK : '#fff'}">${v}</text>`).join('')}</g>`;
    const dash = (n, u, k) => `<g transform="translate(390 215) scale(${k})">${slab(-138, -52, 138, 52)}<text x="-52" y="-14" text-anchor="end" style="font-size:40px;font-weight:700">${n}</text><text x="-46" y="-14" style="font-size:16px">${u}</text></g>`;
    const GAPS = { interval: ['+0.8', '+3.9', '+0.7', '+2.2', '+0.9'], leader: ['+2.2', '+6.1', '+6.8', '+9.0', '+9.9'] };
    const helmet = (x, y, r, more = '') => `<g transform="translate(${x} ${y}) rotate(${r}) scale(1.25)" ${more}><path fill="#fff" stroke="${INK}" stroke-width="3" d="M-70 42C-92-34-52-88 8-88c52 0 82 34 82 78l-6 22-14 34c-6 12-18 16-32 16h-78z"/><path fill="${RED}" d="M-66-30C-50-68-22-86 10-87l20 2C-6-76-34-58-48-24z"/><path fill="${INK}" d="M4-38h82c4 12 4 24 0 38H16C2-4-4-24 4-38z"/><path fill="#59626b" d="M14-30h64l2 8H12z"/></g>`;
    const hand = on => (on ? `<rect x="300" y="196" width="440" height="236" rx="26" fill="${INK}"/><svg x="322" y="210" width="396" height="208" viewBox="0 0 400 225" preserveAspectRatio="none">${scene()}<circle cx="70" cy="160" r="42" fill="rgba(255,255,255,.35)" stroke="#fff" stroke-width="4"/><circle cx="88" cy="152" r="17" fill="#fff"/><path d="M306 116h30v78h-30zM350 98h34v96h-34z" fill="rgba(255,255,255,.5)" stroke="#fff" stroke-width="3"/></svg>` : screen(scene() + tower(GAPS.interval, 0.9) + dash(293, 'km/h', 0.9)));
    const tilt = a => `<g transform="rotate(${a} 520 310)"><rect x="350" y="220" width="340" height="180" rx="22" fill="${INK}" stroke="#fff" stroke-width="3"/><svg x="368" y="234" width="304" height="152" viewBox="0 0 400 225" preserveAspectRatio="none">${scene()}</svg></g>`;
    // a response in time: step(dt) gives the steering after each hundredth of a second
    const timed = (T, make, o = {}) => { const st = make(), V = [o.from || 0]; for (let i = 0; i < T * 100; i++) V.push(st(i / 100)); return plot(v => { const p = v * T * 100, i = Math.min(V.length - 2, Math.floor(p)); return V[i] + (V[i + 1] - V[i]) * (p - i); }, { x: 'Time', y: 'Steering', end: T + ' s' }); };
    const D = { // label: (value, all the page's values, the row) => svg
      'Camera': (v, q) => (CAMS[v] || CAMS.chase)(q('Camera zoom') || 1),
      'Camera zoom': (v, q) => (CAMS[q('Camera')] || CAMS.chase)(v),
      'Road feel': v => { let d = `M150 ${GY + 1}`; for (let x = 150; x <= 780; x += 6) d += `L${x} ${f(GY + 1 - Math.abs(Math.sin(x * 0.071) + Math.sin(x * 0.19)) * v * 3.4)}`; return (v ? side(230, 540, `opacity=".28" transform="translate(${f(-6 * v)} ${f(-13 * v)}) rotate(${f(-0.8 * v)} 500 400)"`) + side(230, 540, `opacity=".28" transform="translate(${f(5 * v)} ${f(-6 * v)}) rotate(${f(0.7 * v)} 500 400)"`) : '') + side(230, 540) + two(d); },
      'Helmet vibration': v => (v ? helmet(500 - 13 * v, 326 - 6 * v, 0, 'opacity=".3"') + helmet(500 + 13 * v, 326 + 6 * v, 0, 'opacity=".3"') : '') + helmet(500, 326, 0),
      'Cockpit head motion': v => (v ? helmet(478, 326, -13, 'opacity=".3"') + helmet(526, 326, 13, 'opacity=".3"') : '') + helmet(500, 326, 0),
      'Halo': v => screen(scene({ trees: 12 }) + `<path fill="#23272d" d="M0 225v-34q200-44 400 0v34z"/><path fill="${INK}" d="M130 225q-6-52 12-56h116q18 4 12 56z"/><path fill="#59626b" d="M164 180h72v22h-72z"/><text x="200" y="198" text-anchor="middle" style="font-size:19px;font-weight:700">7</text>` + (v === 'off' ? '' : `<path fill="${INK}" d="M191 176l3-134h12l3 134zM0 30Q200-6 400 30v16Q200 12 0 46z"/><path fill="#59626b" d="M195 170l2-124h2l-1 124z"/>`)),
      'Speed units': v => screen(scene() + ahead(150, 108, 100) + (v === 'mph' ? dash(182, 'mph', 1.7) : dash(293, 'km/h', 1.7))),
      'Timing tower gaps': v => screen(scene() + tower(GAPS[v] || GAPS.interval, 1.9)),
      'Name tags': v => screen(scene() + ahead(128, 112, 150) + (v ? `${slab(160, 72, 88, 28)}<path fill="rgba(35,39,45,.95)" d="M196 100h12l-6 8z"/><text x="200" y="93" text-anchor="middle" style="font-size:21px;font-weight:700">LAU</text>` : '')),
      'Race coach': v => screen(scene({ line: ['#2bd66b', '#ffcc1f', '#ff3b30'] }) + (v ? `${slab(74, 20, 252, 42)}<text x="196" y="48" text-anchor="middle" style="font-size:21px;font-weight:700">Brake where it turns red</text>` : '')),
      'Spotter': v => screen(scene() + ahead(268, 138, 190) + (v ? '<path fill="#ffd21f" d="M384 40h12v150h-12z"/>' : '')),
      'HUD size': v => screen(scene() + ahead(160, 108, 80) + tower(GAPS.interval, 0.95 * v) + dash(293, 'km/h', 0.95 * v)),
      'Colour-safe guide': v => screen(scene({ line: v ? ['#56b4e9', '#f0e442', '#d55e00'] : ['#2bd66b', '#ffcc1f', '#ff3b30'] })),
      'Camera shake': v => (v ? `<g opacity=".35">${screen(scene(), 'rotate(-2.4) translate(-14 -4)')}</g><g opacity=".35">${screen(scene(), 'rotate(1.6) translate(12 -8)')}</g>` : '') + screen(scene() + ahead(150, 108, 100)),
      'Mobile mode': v => hand(v !== 'off'),
      'Touch steering': v => (v === 'tilt' ? tilt(-18) : hand(true)),
      'Pad sensitivity': v => plot(x => Math.max(-1, Math.min(1, x * v)), { both: true, ref: true, x: 'Thumb', y: 'Steering' }),
      'Tilt sensitivity': v => tilt(-Math.min(60, 35 / v)),
      'Smoothing': v => timed(0.6, () => { let o = 0; return () => (o = v > 0 ? 1 + (o - 1) * Math.exp(-0.01 / v) : 1); }),
      'Self-centring': v => timed(2, () => { let o = 1; return () => (o *= Math.exp(-v * 0.01)); }, { from: 1 }),
      'Brake key': v => plot(x => (v === 'full' || !F1.Car.keyBrake ? 1 : F1.Car.keyBrake(x * 330 / 3.6)), { x: 'Speed', y: 'Brake', end: '330 km/h' }),
      'Key steering speed': v => timed(0.6, () => { const st = { lin: 0, out: 0 }; return t => (F1.Car.keySteer ? F1.Car.keySteer(st, t < 0.3 ? 1 : 0, 40, 0.01, v) : 0); }),
      'Stick smoothing': v => timed(0.6, () => { let o = 0; return () => (o = F1.Car.padSteer ? F1.Car.padSteer(o, 1, 0.01, v) : 1); }),
      'Master volume': v => wave('real', v), 'Effects volume': v => wave('sfx', v), 'Music volume': v => wave('music', v), 'Engine sound': v => wave(v === 'recorded' ? 'real' : 'synth', 0.9),
      'Scenery': v => screen(scene({ trees: { full: 14, reduced: 9, sparse: 5, minimal: 2 }[v] || 9, hills: v !== 'minimal' })),
      'Exposure': v => side(230, 540, `style="filter:brightness(${f(Math.pow(2, v * 0.7), 2)})"`),
      'Motion blur': v => (v ? [5, 4, 3, 2, 1].map(i => side(230 - i * 16, 540, `opacity="${f(0.26 - i * 0.035, 2)}"`)).join('') : '') + side(230, 540),
    };
    const mouse = (v, q) => plot(x => { const r = Math.max(-1, Math.min(1, x * (q('Sensitivity') || 1) * (q('Invert') ? -1 : 1))), a = Math.abs(r), d = q('Deadzone') || 0; return (a <= d ? 0 : Math.pow((a - d) / (1 - d), { linear: 1, progressive: 1.6, aggressive: 2.3 }[q('Steering curve')] || 1)) * Math.sign(r); }, { both: true, ref: true, x: 'Mouse', y: 'Steering' });
    const stick = (v, q) => plot(x => { const a = Math.abs(x), d = q('Stick deadzone') || 0; return Math.sign(x) * Math.min(1, Math.pow(a > d ? (a - d) / (1 - d) : 0, q('Stick curve') || 1) * (q('Stick sensitivity') || 1)); }, { both: true, ref: true, x: 'Stick', y: 'Steering' });
    for (const k of ['Sensitivity', 'Deadzone', 'Steering curve', 'Invert']) D[k] = mouse;
    for (const k of ['Stick sensitivity', 'Stick deadzone', 'Stick curve']) D[k] = stick;
    // a racing wheel: its own response, as js/wheel.js shapes it
    for (const [nm, x, y] of [['Steering', 'Wheel', 'Steering'], ['Throttle', 'Pedal', 'Throttle'], ['Brake', 'Pedal', 'Brake']]) for (const k of ['deadzone', 'linearity', 'saturation'])
      D[nm + ' ' + k] = (v, q) => { const d = (q(nm + ' deadzone') || 0) / 100, e = 1 - (q(nm + ' saturation') || 0) / 100, n = q(nm + ' linearity') || 0; return plot(t => { const o = Math.max(0, Math.min(1, e - d > 0.01 ? (Math.abs(t) - d) / (e - d) : Math.abs(t) > d ? 1 : 0)); return Math.sign(t) * (n > 0 ? Math.pow(o, 1 + n / 40) : o); }, { both: nm === 'Steering', ref: true, x, y }); };
    const REST = { car: () => side(210, 560), wheel: () => `<svg x="300" y="150" width="400" height="290" viewBox="0 0 240 200" class="dialp">${WHEEL}</svg>` };
    // the T-cam's and the cockpit eye's place, 20 cm on the car as on the page
    for (const [nm, ix, iy, fx, fy, a] of [['T-cam', 640, 14, 390, 12, 5], ['Cockpit camera', 712, 88, 390, 96, 2]]) {
      const sd = (dx, dy) => { const p = at(210, 560), P0 = p(ix, iy), P1 = p(ix + dx * 239 * 1.6, iy - dy * 239 * 1.6); return side(210, 560) + cam(P1, a, 250, 44) + moved(P0, P1); };
      D[nm + ' forward / back'] = v => sd(v, 0); D[nm + ' up / down'] = v => sd(0, v);
      D[nm + ' left / right'] = v => { const w = 470, x = 280, k = w / 780, P0 = [x + fx * k, GY + (fy - 305) * k], P1 = [P0[0] - v * 235 * k * 1.6, P0[1]]; return front(x, w) + `<g transform="translate(${f(P1[0])} ${f(P1[1])})"><circle r="17" fill="${INK}" stroke="#fff" stroke-width="4"/><circle r="6" fill="#fff"/></g>` + moved(P0, P1); };
    }
    return (host, kind) => {
      const rest = REST[kind] || REST.car;
      const el = h('div', 'sv-show'); host.appendChild(el);
      let last = '';
      return (d, q) => {
        let s = ''; try { s = d ? (D[d.label] || rest)(d.values[Math.max(0, d.at())], q) : kind === 'wheel' ? rest() : ''; } catch (e) { s = rest(); }
        if (s === last) return; last = s;
        el.innerHTML = s ? `<svg xmlns="${S0}" viewBox="0 0 780 440" aria-hidden="true">${s}</svg>` : '';
      };
    };
  })();

  // ================= the screens =================
  const WORD = `<svg class="wordmark" viewBox="0 0 916 100" role="img" aria-label="Slipstream"><path transform="translate(36.4) skewX(-20)" d="M74 10H22L10 22V40L20 50H62L72 60V78L60 90H4M103 0V78L115 90H159M186 0V100M221 100V10H271L283 22V48L271 60H221M378 10H326L314 22V40L324 50H366L376 60V78L364 90H308M397 10H475M436 10V100M500 100V10H550L562 22V46L550 58H500M532 58L565.5 110M653 10H607L595 22V78L607 90H653M595 50H645M682 100V28L700 10H726L744 28V100M682 64H744M779 100V10H853L867 24V100M823 10V100"/></svg>`;
  const MARK = '<svg class="mark" viewBox="0 0 150 100" aria-hidden="true"><path class="m1" d="M0 100L36.4 0H96L59.6 100z"/><path class="m2" d="M68 100l3.6-10h40l-3.6 10zM75.300 80l3.6-10h22l-3.6 10zM82.600 60l3.6-10h22l-3.6 10zM89.900 40l3.6-10h40l-3.6 10zM97.200 20l3.6-10h22l-3.6 10z"/></svg>';
  const LR = '&#8592;&#8594;';
  const setKeys = (el, k, html) => { const s = $$(el, '.foot > span')[k]; if (s) s.innerHTML = `<span class="key">${html}</span>` + $(s, 'em').outerHTML; };
  const facts = L => `<dl class="facts">${L.map(([v, l]) => `<div><dt>${l}</dt><dd>${v}</dd></div>`).join('')}</dl>`;
  const cells = e => (e ? $$(e, ':scope > div').map(d => [$(d, 'b').innerHTML, $(d, 'span').textContent]) : []);
  // a list of buttons as a list of words
  function wordList(els, cls) { const w = h('div', 'words' + (cls ? ' ' + cls : '')); els.forEach(e => { const s = $(e, 'span') || e; e.className = 'word'; e.innerHTML = `<span data-label>${s.innerHTML}</span>`; w.appendChild(e); }); return w; }
  // (a circuit's name on a small plate: without the word for circuit; the whole name stands large beside it)
  const short = e => { e.textContent = e.textContent.replace(/^(Autodromo di|Aut\u00f3dromo|Circuit de|Circuit) /, ''); };
  const teamByName = n => F1.Data.TEAMS.findIndex(t => t.name === n);
  // the winner's car before the panel, beside a table
  const TOP = L => `<ol>${L.map((q, i) => `<li class="${q.me ? 'me' : ''}"><b>${i + 1}</b><span>${q.name}</span><i>${q.v}</i></li>`).join('')}</ol>`;
  // the player is the hero: the place as large as the panel carries, their own car, and small under it who won
  const hero = (k, big, em, name, sub, top) => { const w = winner(k, '', ''); w.classList.add('hero'); $(w, 'figcaption').innerHTML = `${em ? `<em>${em}</em>` : ''}<b class="big">${big}</b><strong>${name}</strong><span>${sub}</span>${top || ''}`; return w; };
  const winner = (k, name, sub) => h('figure', 'winner', `<img src="${car(k, 'front34')}" alt=""><figcaption><b>${name}</b><span>${sub}</span></figcaption>`);

  const screens = {
    '*': frame,

    title(scr) {
      const el = scr.el;
      $(el, '.brand').innerHTML = WORD + '<span class="gp">Grand Prix</span>';
      const p = $(el, '.press'); p.innerHTML = `<span>${p.textContent}</span>`;
    },

    // the home screen: words on the left, one sentence under them, the car, and low on the page what belongs to the tab
    main(scr, c) {
      const el = scr.el, T = scr.tabs, U0 = F1.UI.UI;
      $(el, '.hub-brand').innerHTML = WORD;
      const bar = $(el, '.hub-tabs'); bar.className = 'tabs';
      T.buttons.forEach(b => { b.classList.add('tab'); b.classList.remove('hub-tab'); b.innerHTML = `<span>${b.textContent}</span>`; });
      T.panes.forEach(pane => {
        const list = $(pane, '.tiles'), band = $(pane, '.band'), desc = h('div', 'desc');
        list.className = 'words'; pane.insertBefore(list, pane.firstChild); list.after(desc);
        if (band) { const tab = $(band, '.bd-tab'); if (tab) desc.after(tab); }
      });
      const info = new Map();
      scr.items.forEach(it => {
        const e = it.el, q = s => { const x = $(e, s); return x ? x.innerHTML : ''; };
        if (e.classList.contains('htile')) {
          const eye = q('.t-eye'), st = $(e, '.t-stats'), log = $(e, '.t-log'), nx = $(e, '.t-next');
          info.set(it, (q('.t-text') ? `<p>${eye === 'CONTINUE' ? '<b>Continue.</b> ' : ''}${q('.t-text')}</p>` : '') + (st ? facts(cells(st)) : '') + (log ? log.outerHTML : '') + (nx ? `<p>${$(nx, 'span').textContent}: <b>${$(nx, 'b').textContent}</b>. ${nx.lastChild.textContent}</p>` : ''));
          e.className = 'word'; e.innerHTML = `<span>${q('.t-title')}</span>`;
        } else if (e.classList.contains('bd-day')) info.set(it, `<p>${q('.bd-text')}</p>` + facts(cells($(e, '.bd-stats'))));
        else if (e.classList.contains('ctile')) info.set(it, `<p><b>${q('.c-nm')}.</b> ${/NO TIME/.test(q('.c-sub')) ? 'No lap time yet.' : /\d:\d/.test(q('.c-sub')) ? 'Your best lap ' + q('.c-sub') + '.' : 'A new layout from any seed.'} Straight to team select.</p>`);
      });
      $$(el, '.c-nm').forEach(short);
      every(scr, it => { const d = $(T.panes[it.tab], '.desc'); if (d) d.innerHTML = info.get(it) || ''; });
      // left and right: the next tab from the word list, the next plate in a strip
      const old = scr.onKey;
      scr.onKey = k => {
        const d = k === 'ArrowLeft' || k === 'KeyA' ? -1 : k === 'ArrowRight' || k === 'KeyD' ? 1 : 0, it = scr.items[U0.focus];
        if (d && it && it.el.classList.contains('word')) { T.set(T.get() + d); return true; }
        if (d && it && it.el.classList.contains('ctile')) { const n = scr.items[U0.focus + d]; if (n && n.el.parentNode === it.el.parentNode) F1.UI.setFocus(U0.focus + d); return true; }
        return old(k);
      };
    },

    welcome(scr) { pictures(scr, [1, 4, 0], ['front34', 'front34', 'front34'], [0.055, 0.36, 0.665]); },
    mode(scr) { const k = myTeam(); pictures(scr, [k, k], ['front34', 'front'], [0.075, 0.555]); },

    track(scr) {
      const el = scr.el, wrap = $(el, '.wk-body'), map = $(wrap, '.trk-map');
      mast(el, $(el, '.hdr').dataset.tag, 'Choose a circuit');
      const cv = h('canvas', 'plan'); $(map, 'canvas').replaceWith(cv);
      $(map, '.trk-legend').innerHTML = '<span class="k1">Start</span><span class="k2">Overtake zone</span><span class="k3">Sector</span><span>Ticks every 500 m</span>';
      $(el, '.rail').classList.add('strip');
      $$(el, '.tl-nm').forEach(short); $$(el, '.tl-sub').forEach(e => { e.textContent = proper(e.textContent); });
      const ALL = F1.Tracks.DEFS.concat(F1.Tracks.REAL || []);
      let want = 0;
      every(scr, (it, k) => {
        const my = ++want;
        requestAnimationFrame(() => { if (my !== want || !cv.isConnected) return; try { plan(cv, k < ALL.length ? peek(ALL[k].id) : F1.Race.getTrack('gen-' + (F1.Game.flow.genSeed || 1))); } catch (e) { cv.getContext('2d').clearRect(0, 0, 1e4, 1e4); } });
      });
    },

    gen(scr) {
      genFrame(scr);
      if (F1.GenMenu) places(scr);
      // the circuit as everywhere else: our own drawing, made again when the game writes the new circuit's figures
      const el = scr.el, map = $(el, '.gx-map'), st = $(el, '.gx-stage .stats'), cv = h('canvas', 'plan');
      if (!map || !st) return;
      $(map, 'canvas').classList.add('gone'); map.insertBefore(cv, map.firstChild);
      let last = null;
      const draw = () => { const id = F1.Game.flow.track; if (!cv.isConnected || !id || map.classList.contains('busy')) { last = null; cv.getContext('2d').clearRect(0, 0, 9e3, 9e3); return; } if (id !== last) { last = id; try { plan(cv, F1.Race.getTrack(id)); } catch (e) { /* not built yet */ } } };
      new MutationObserver(() => requestAnimationFrame(draw)).observe(st, { childList: true });
      requestAnimationFrame(draw);
      const bar = $(el, '.gen-ai'); if (bar) $(el, '.gx-stage').appendChild(bar);
    },
    genSaved(scr) { genFrame(scr); },

    team(scr) {
      const el = scr.el, strip = h('div', 'strip cars');
      scr.items.forEach((it, k) => {
        const t = F1.Data.TEAMS[k];
        it.el.className = 'plate'; it.el.innerHTML = `<i><img src="${car(k, 'side')}" alt=""></i><span>${t.name.split(' ')[0]}</span>`; it.el.title = t.name;
        strip.appendChild(it.el);
      });
      $(el, '.wk-body').remove(); el.appendChild(strip);
      scr.nav = 'h'; setKeys(el, 0, LR);
      every(scr, () => photo());
    },
    driver(scr) {
      const el = scr.el, t = F1.Data.TEAMS[F1.Game.flow.team || 0];
      scr.items.forEach((it, i) => { const d = t.drivers[i]; it.el.innerHTML = `<b class="no">${d[3]}</b><span class="dn"><small>${d[0]}</small>${d[1]}</span><span class="cd">${d[2]}</span>`; });
      const cd = $(el, '.tm-card'); if (cd) cd.classList.add('slim');
    },

    setup(scr) {
      const two = $(scr.el, '.two'), left = h('div', 'col');
      two.insertBefore(left, two.firstChild); left.appendChild($(two, '.opts'));
      noteFor(scr, left); fit($(left, '.opts'));
    },
    carsetup(scr) { fit($(scr.el, '.opts')); }, // (its own panel already says what the row does)

    settings(scr, c) {
      const el = scr.el, wrap = $(el, '.menu-wrap'), S = scr.sections;
      const r = scr.items.findIndex(i => i.tabrow);
      if (r >= 0) { scr.items[r].el.remove(); scr.items.splice(r, 1); }
      if (scr.focus) scr.focus = Math.max(0, scr.focus - 1);
      $(el, '.mast').appendChild(tabBar(S.names, S.at, k => S.set(k), c.pad));
      sectionKeys(scr, d => S.set(S.at + d));
      setKeysFront(el, c.pad ? 'LB / RB' : 'Q / E', 'section');
      const o = $(wrap, '.opts'); foldInfo(o); btnRow(scr, wrap, o);
      panelNote(scr, wrap, [o, $(wrap, '.row-btn')], null, true); fit(o);
    },
    gfxadv(scr) {
      const el = scr.el, wrap = $(el, '.menu-wrap'), two = $(el, '.two');
      $(el, '.mast h1').textContent = 'Graphics';
      const [a, b] = $$(two, '.opts'); while (b.firstChild) a.appendChild(b.firstChild); two.replaceWith(a);
      panelNote(scr, wrap, a, null, true); fit(a);
      // the parts of the long sheet, as tabs: the one the focus is in, and a jump to each
      const secs = $$(a, '.opt.sec').slice(1), last = secs[secs.length - 1];
      const jump = k => { const s = secs[Math.max(0, Math.min(secs.length - 1, k))], i = scr.items.findIndex(x => x.el === s.nextElementSibling); if (i >= 0) F1.UI.setFocus(i); };
      const bar = tabBar(secs.map(s => s.textContent.split(/ AND /i)[0]), -1, jump, F1.Game.usingPad), tabs = $$(bar, '.tab');
      $(el, '.mast').appendChild(bar);
      let on = 0; void last;
      every(scr, it => { let k = 0; secs.forEach((s, i) => { if (s.compareDocumentPosition(it.el) & 4) k = i; }); on = k; tabs.forEach((t, i) => t.classList.toggle('on', i === k)); });
      sectionKeys(scr, d => jump(on + d));
      setKeysFront(el, F1.Game.usingPad ? 'LB / RB' : 'Q / E', 'section');
    },
    controls(scr) {
      const el = scr.el, wrap = $(el, '.menu-wrap'), g = $(el, '.ctl-grid');
      const w = wordList(scr.items.map(i => i.el)); wrap.insertBefore(w, g);
      // every heading with its rows as one block, so that a column never breaks inside one
      const heads = $$(g, '.crumbs'), all = heads.map(x => { const b = h('section', 'sheet'); x.className = 'sheet-h'; let e = x, L = []; do { L.push(e); e = e.nextElementSibling; } while (e && !heads.includes(e)); return [b, L]; });
      g.textContent = ''; all.forEach(([b, L]) => { b.append(...L); g.appendChild(b); });
      $$(g, '.k').forEach(k => { const K = $$(k, '.key'); if (K.length > 1 && K.some(x => x.textContent === '/')) K.filter(x => x.textContent === '/').forEach(x => x.remove()); if (K.length === 2 && K[1].textContent === 'SETTINGS') k.innerHTML = '<b>Wheel settings</b>'; });
      if (!$(el, '.foot')) el.appendChild(footer([['&#8593;&#8595;', 'select'], ['ENTER', 'confirm'], ['ESC', 'back']]));
    },
    keys(scr) {
      const wrap = $(scr.el, '.menu-wrap'), b = $$(wrap, ':scope > .btn'), r = h('div', 'row-btn'); b.forEach(x => r.appendChild(x)); wrap.appendChild(r);
      panelNote(scr, wrap, $(wrap, '.opts'), e => { const k = $(e, '.km-k'); return k ? { v: k.textContent.trim(), t: $(e, '.on').textContent, p: k.classList.contains('wait') || e.classList.contains('wait') ? 'Press the new key now. ESC leaves it as it is.' : 'Confirm, then press the new key.' } : null; }); fit($(wrap, '.opts'));
      const old = scr.onKey; // (the two buttons stand side by side)
      scr.onKey = k => { const n = scr.items.length, f = F1.UI.UI.focus; if (f >= n - 2 && /^(ArrowLeft|KeyA|ArrowRight|KeyD)$/.test(k)) { F1.UI.setFocus(/Left|A$/.test(k) ? n - 2 : n - 1); return true; } if (f === n - 1 && /^(ArrowUp|KeyW)$/.test(k)) { F1.UI.setFocus(n - 3); return true; } return old ? old(k) : false; };
    },
    wheel(scr) {
      const el = scr.el, wrap = $(el, '.menu-wrap'), two = $(el, '.two');
      if ($(el, '.wh-dev.none')) { el.classList.add('none'); wrap.appendChild(dial()); } else { panelNote(scr, wrap, two, null, 'wheel'); $$(two, '.opts').forEach(o => fit(o)); }
    },
    wheelcal(scr) { $(scr.el, '.menu-wrap').appendChild(dial()); },
    wheelmap(scr) {
      const wrap = $(scr.el, '.menu-wrap');
      $(scr.el, '.two').classList.add('map');
      panelNote(scr, wrap, $(scr.el, '.two'), e => { const k = $(e, '.wm-b'); return k ? { v: k.textContent.trim() === '-' ? 'None' : k.textContent.trim(), t: $(e, '.on').textContent, p: 'Confirm, then press the button on the wheel.' } : null; });
    },

    profile(scr) {
      $$(scr.el, '.pf-stats span').forEach(e => { if (/^km driven$/i.test(e.textContent)) e.textContent = 'Kilometres'; });
      const el = scr.el, wrap = $(el, '.menu-wrap'), st = $(wrap, '.pf-stats');
      $$(st, ':scope > div')[0].classList.add('first'); fit($(wrap, '.pf-tbl'), 'tr:not(:first-child)');
      if (!$(el, '.foot')) el.appendChild(footer([['&#8593;&#8595;', 'scroll'], ['ESC', 'back']]));
    },

    loading(scr, c) {
      const el = scr.el, o = c.opts, d = o.def, k = F1.Data.TEAMS.indexOf(o.team), q = s => { const x = $(el, s); return x ? x.innerHTML : ''; };
      const ses = $$(el, '.ld-session span').map(x => x.textContent.replace(/\s*\/\s*/g, ', '));
      mast(el, ses.join(', '), 'Loading');
      const st = cells($(el, '.ld-stats')), cls = ['ld-km', 'ld-cn', 'ld-ot'];
      const num = $(el, '.ld-num'); if (num) num.remove();
      if (st[0]) st[0][1] = 'Length';
      // (the card goes up before the circuit is built: a number not known yet stays empty, and its label waits with it)
      const val = (v, i) => (cls[i] ? `<span class="${cls[i]}">${/^-/.test(v) ? '' : v}</span>${i ? '' : '<small>km</small>'}` : v);
      const long = Math.max(...d.name.split(/[ -]/).map(w => w.length));
      $(el, '.ld-left').innerHTML = `<div class="ld-track" style="--fs:${Math.min(9.6, 42 / (long * 0.64)).toFixed(2)}rem">${esc(d.name)}</div><div class="ld-country">${F1.UI.FLAGS[d.flag] ? `<span class="flg">${F1.UI.FLAGS[d.flag]}</span>` : ''}<span>${esc(d.country)}</span></div>
        <dl class="facts">${$$(el, '.ld-stats > div').map((x, i) => `<div><dt>${st[i][1].toLowerCase().replace(/^./, s => s.toUpperCase())}</dt><dd>${val(st[i][0], i)}</dd></div>`).join('')}</dl>
        <p class="ld-blurb">${d.blurb}</p><div class="ld-learn"></div><div class="ld-key">${[['s1', 'Sector 1'], ['s2', 'Sector 2'], ['s3', 'Sector 3'], ['ot', 'Overtake zone'], ['pt', 'Pit lane']].map(([k, w]) => `<span class="${k}">${w}</span>`).join('')}</div>`;
      $(el, '.ld-foot').insertAdjacentHTML('afterbegin', `<div class="ld-you"><img src="${car(Math.max(0, k), 'side')}" alt=""><b>${o.driver[3]}</b><span>${o.driver[0]} <strong>${o.driver[1]}</strong><small>${o.team.name}</small></span></div>`);
    },

    pause(scr, c) {
      const el = scr.el, wrap = $(el, '.menu-wrap'), menu = $(el, '.menu'), inf = $(el, '.pause-info');
      const head = h('div', 'pz-head', `<h1>Paused</h1><span>${esc(c.opts.race.track.name)}</span>`);
      const f = $$(inf, '.sm-r').map(r => [$(r, 'b').innerHTML, $(r, 'span').textContent]), who = $(inf, '.sm-t').textContent;
      const band = h('div', 'pz');
      band.append(head, h('div', 'pz-facts', (who === 'SESSION' ? '' : `<em>${who}</em>`) + facts(f)), menu);
      menu.className = 'words row'; $$(menu, '.mi').forEach(e => { e.className = 'word'; e.innerHTML = `<span data-label>${e.textContent}</span>`; });
      wrap.remove(); inf.remove(); el.appendChild(band);
      if (!phone()) scr.nav = 'h';
      el.appendChild(footer([[LR, 'select'], ['ENTER', 'confirm'], ['ESC', 'resume']]));
    },
    ttend(scr, c) {
      const el = scr.el, st = $(el, '.pf-stats'), k = F1.Data.TEAMS.indexOf(c.opts.race.player.team);
      const L = cells(st); st.className = 'tt-best'; st.innerHTML = `<div class="big"><span>${L[2][1]}</span><b>${L[2][0]}</b></div>` + facts([L[3], L[4], L[0], L[1]]);
      el.insertBefore(winner(Math.max(0, k), `${c.opts.race.player.driver.first} ${c.opts.race.player.driver.last}`, c.opts.race.player.team.name), $(el, '.menu-wrap'));
      acts(scr);
    },
    results(scr, c) {
      const el = scr.el, wrap = $(el, '.menu-wrap'), res = c.opts.race.result, pod = $(el, '.podium');
      const p = c.opts.race.player && !F1.Game.spectate ? c.opts.race.player : null, moved = p ? p.gridPos - res.indexOf(p) - 1 : 0, nm = q => `${q.driver.first} ${q.driver.last}`;
      const w = p ? hero(Math.max(0, F1.Data.TEAMS.indexOf(p.team)), p.finished ? 'P' + (res.indexOf(p) + 1) : 'DNF', '', nm(p), `Started P${p.gridPos}${!p.finished ? ', did not finish' : moved > 0 ? `, ${moved} gained` : moved < 0 ? `, ${-moved} lost` : ', no change'}`, TOP(res.slice(0, 3).map(q => ({ me: q === p, name: nm(q), v: q.team.name.split(' ')[0] }))))
        : winner(Math.max(0, F1.Data.TEAMS.indexOf(res[0].team)), '', '');
      if (!p) $(w, 'figcaption').innerHTML = `<ol>${res.slice(0, 3).map((q, i) => `<li class="${q.isPlayer ? 'me' : ''}"><b>${i + 1}</b><span>${q.driver.first} <strong>${q.driver.last}</strong><small>${q.team.name}</small></span></li>`).join('')}</ol>`;
      el.insertBefore(w, wrap); pod.remove();
      const db = $(wrap, '.debrief'); if (db) w.after(db);
      acts(scr);
    },
    standings(scr) {
      const el = scr.el, wrap = $(el, '.menu-wrap'), L = Object.values(F1.Game.champ.table).sort((a, b) => b.pts - a.pts || b.wins - a.wins), f = L[0];
      const champ = $(wrap, '.champ'), i = L.findIndex(q => q.player), me = L[i], two = i ? L[0] : L[1];
      if (champ) champ.remove();
      const w = me ? hero(Math.max(0, teamByName(me.team)), 'P' + (i + 1), champ && !i ? 'World champion' : '', me.name, `${me.pts} points${two ? (i ? `<i>, ${two.pts - me.pts} behind ${two.name}</i>` : `<i>, ${me.pts - two.pts} ahead of ${two.name}</i>`) : ''}`, TOP(L.slice(0, 3).map((q, n) => ({ me: q === me, name: q.name, v: champ && !n ? 'Champion' : q.pts }))))
        : winner(Math.max(0, teamByName(f.team)), f.name, `${f.team}, ${f.pts} points`);
      el.insertBefore(w, wrap);
      const box = h('div', 'debriefs'); $$(wrap, '.debrief').forEach(d => box.appendChild(d)); if (box.children.length) w.after(box);
      acts(scr);
    },
    quali(scr, c) {
      const el = scr.el, wrap = $(el, '.menu-wrap'), r = c.opts.rows[0];
      const me = c.opts.rows.find(q => q.me);
      if (me) el.insertBefore(hero(Math.max(0, F1.Data.TEAMS.indexOf(me.team)), 'P' + me.pos, me.out ? 'Eliminated' : c.opts.name === 'Q3' && me.pos === 1 ? 'Pole position' : '', me.name, me.t == null ? 'No time set' : F1.U.fmtTime(me.t) + (r && r !== me && r.t != null ? `, +${(me.t - r.t).toFixed(3)}` : ''), TOP(c.opts.rows.slice(0, 3).map(q => ({ me: q === me, name: q.name, v: q.t == null ? '-' : F1.U.fmtTime(q.t) })))), wrap);
      else if (r) { const w = winner(Math.max(0, F1.Data.TEAMS.indexOf(r.team)), r.name, r.team.name); $(w, 'figcaption').insertAdjacentHTML('afterbegin', `<em>${c.opts.name === 'Q3' ? 'Pole position' : 'Fastest'}</em>`); el.insertBefore(w, wrap); }
      acts(scr);
    },
    offers(scr) {
      const el = scr.el, now = F1.Game.flow.team, ks = F1.Game.careerOffers();
      const m = $(el, '.mast h1'); if (m) m.textContent = m.textContent.replace(/ for season.*/, '');
      $(el, '.mast').classList.remove('no-tag');
      $(el, '.mast-tag span').textContent = 'Career, season ' + (F1.Game.champ.career.season + 1);
      scr.items.forEach((it, i) => { it.el.insertAdjacentHTML('afterbegin', `<div class="pic"><img src="${car(ks[i], 'front34')}" alt=""></div>`); it.el.classList.toggle('stay', ks[i] === now); });
      $(el, '.cards').classList.add('n' + ks.length);
      if (!phone()) slideTo(scr, ks.length === 1 ? [0.06] : ks.length === 2 ? [0.075, 0.555] : [0.055, 0.36, 0.665]);
    },
  };
  // (the actions under a table: side by side, the first one the way on)
  // (and the table's rows as high as leaves room for all of them, 22 cars and the line of the eliminated included)
  function acts(scr) {
    const n = $$(scr.el, '.res-scroll tr').length - 1, t = $(scr.el, '.res-scroll'), a = $(scr.el, '.res-actions'); if (!a) return; a.classList.add('row-btn');
    const rows = () => { if (!t || !t.isConnected || phone()) return; const u = parseFloat(getComputedStyle(doc.documentElement).fontSize), H = a.getBoundingClientRect().top - $(t, 'th').getBoundingClientRect().bottom - 2 * u; t.style.setProperty('--rh', Math.max(2.5, Math.min(3.4, H / n / u)).toFixed(3) + 'rem'); };
    requestAnimationFrame(rows); if (t) new ResizeObserver(rows).observe(scr.el);
    $$(a, '.btn > span:first-child').forEach(e => { e.textContent = e.textContent.replace(/ {2,}/, ': '); });
    scr.el.appendChild(footer([[LR, 'select'], ['ENTER', 'confirm']]));
  }
  function footer(p) { const f = h('div', 'foot'); parts.foot(f, { prompts: F1.Game.usingPad ? p.map(([k, t]) => [k === 'ENTER' ? 'A' : k === 'ESC' ? 'B' : 'D-PAD', t]) : p }); return f; }
  function setKeysFront(el, k, t) { const f = $(el, '.foot'); if (f) f.insertAdjacentHTML('afterbegin', `<span>${k.split(' / ').map(keycap).join('')}<em>${t[0].toUpperCase() + t.slice(1)}</em></span>`); }
  // the buttons that end a list stand side by side under it; up from them goes back into the list
  function btnRow(scr, wrap, list) {
    const r = h('div', 'row-btn'), n = scr.items.length, L = $$(list, ':scope > .btn'); L.forEach(x => r.appendChild(x)); wrap.appendChild(r);
    if (L.length < 2) return;
    const a = scr.items.findIndex(i => i.el === L[0]), old = scr.onKey;
    scr.onKey = k => { const f = F1.UI.UI.focus; if (f >= a && a >= 0) { const d = /^(ArrowLeft|KeyA)$/.test(k) ? -1 : /^(ArrowRight|KeyD)$/.test(k) ? 1 : 0; if (d) { F1.UI.setFocus(Math.max(a, Math.min(n - 1, f + d))); return true; } if (/^(ArrowUp|KeyW)$/.test(k) && a > 0) { F1.UI.setFocus(a - 1); return true; } if (/^(ArrowDown|KeyS)$/.test(k)) { F1.UI.setFocus(0); return true; } } return old ? old(k) : false; };
  }
  // a row that only tells something: what it tells is its value
  function foldInfo(o) { $$(o, '.opt.info').forEach(e => { const s = $(e, '.on small'); if (s && !e.children[1].textContent.trim()) e.children[1].appendChild(s); }); }
  // choices of kind: each stands in the studio with its car, and the panel walks behind the one in focus
  function slideTo(scr, xs) {
    const own = $(scr.el, '.sv-own');
    every(scr, (it, k) => { if (xs[k] == null) return; if (own) { own.dataset.x = xs[k]; ownPaint(own); } else place(xs[k], true); });
  }
  function pictures(scr, teams, angles, xs) {
    const cs = $(scr.el, '.cards'); cs.classList.add('n' + teams.length);
    teams.forEach((t, k) => scr.items[k].el.insertAdjacentHTML('afterbegin', `<div class="pic ${angles[k]}"><img src="${car(t, angles[k])}" alt=""></div>`));
    if (!phone()) slideTo(scr, xs);
  }
  function genFrame(scr) {
    const el = scr.el, m = $(el, '.mast'), tabs = $(el, '.gx-tabs');
    if (tabs) { m.appendChild(tabs); const hd = $(el, '.gx-head'); if (hd) hd.remove(); }
    $$(el, '.gx-rail .li > .flag').forEach(f => f.remove());
    const go = $(el, '.gx-go > .sub'); if (go && !go.textContent) go.innerHTML = icon('go');
    $$(el, '.gx-ai').forEach(e => { e.textContent = 'AI ' + e.textContent.replace(/^AI: */, '').toLowerCase(); });
  }

  // The generator since it has places: a contact sheet on the wall. The night cities are the large pictures, the others small
  // ones, each with its name under or beside it; what is done with the map stands below, and the race button never scrolls.
  function places(scr) {
    const el = scr.el, rail = $(el, '.gx-rail'), go = $(rail, '.gx-go'), pics = $$(rail, '.gx-pic'), L = F1.GenMenu.places();
    const box = (cls, list) => { const e = h('div', cls); list[0].before(e); list.forEach(x => e.appendChild(x)); return e; };
    el.classList.add('sv-gm');
    if (pics.length) {
      const night = k => k > 0 && L[k - 1].hour != null && (L[k - 1].hour >= 20 || L[k - 1].hour < 5);
      const big = pics.filter((e, k) => k === 0 || night(k)), all = big.length < 2;
      const rest = all ? pics : pics.filter(e => !big.includes(e));
      if (!all) {
        box('sv-big', big);
        pics.forEach((e, k) => { if (night(k)) { const cv = h('canvas', 'sv-night'), old = $(e, 'canvas'); old.classList.add('gone'); e.insertBefore(cv, old); e.insertBefore(h('i', 'sv-hour', 'Night race'), old); requestAnimationFrame(() => { if (cv.isConnected) nightCity(cv, L[k - 1].back.water ? 'bay' : 'strip'); }); } });
      }
      box('sv-rest', rest);
      pics.forEach(e => { const b = $(e, 'b'); b.textContent = proper(b.textContent); });
    }
    const li = $$(rail, '.li:not(.gx-go)'), n = li.length;
    if (n > 4) box('sv-pair', li.slice(0, n - 3));
    box('sv-acts', li.slice(n - 3));
    const opts = $$(rail, '.opt'); if (opts.length > 6) el.classList.add('sv-many');
    opts.forEach(o => { const v = $(o, '.val'); if (v && v.parentNode !== o) v.parentNode.classList.add('sv-v'); });
    $$(rail, '.gx-lock').forEach(b => { b.innerHTML = icon('unlock') + icon('lock'); });
    const list = h('div', 'sv-list'); rail.insertBefore(list, rail.firstChild);
    while (list.nextSibling && list.nextSibling !== go) list.appendChild(list.nextSibling);
    // (the line under the name, in the words of the rest of the game)
    const sub = $(el, '.gx-stage .country');
    const say = () => { const p = sub.textContent.split(/\s*\/\s*/), t = p.map((x, k) => (/^(seed|night)/i.test(x) ? x[0].toUpperCase() + x.slice(1).toLowerCase() : proper(x))).join(', '); if (t !== sub.textContent) sub.textContent = t; };
    new MutationObserver(say).observe(sub, { childList: true }); if (sub.textContent) say();
  }
  // Two cities at night, drawn: a boulevard that runs to the horizon between hotels, and towers round a bay with their lights
  // in the water. The same picture every time (its own row of random numbers), painted once.
  function nightCity(cv, kind) {
    const d = Math.min(2, G.devicePixelRatio || 1), W = cv.clientWidth || 240, H = cv.clientHeight || 110;
    cv.width = Math.round(W * d); cv.height = Math.round(H * d);
    const g = cv.getContext('2d'), rnd = F1.U.rng(kind === 'bay' ? 77 : 41), u = H / 110;
    g.setTransform(d, 0, 0, d, 0, 0);
    const box = (c, x, y, w, k) => { g.fillStyle = c; g.fillRect(x, y, w, k); }, pick = a => a[Math.floor(rnd() * a.length)];
    const windows = (x, y, w, k, warm, share) => { const sx = 3.1 * u, sy = 3.7 * u; for (let yy = y + 2.4 * u; yy < y + k - 2 * u; yy += sy) for (let xx = x + 1.6 * u; xx < x + w - 1.8 * u; xx += sx) if (rnd() < share) box(pick(warm), xx, yy, 1.6 * u, 1.7 * u); };
    if (kind === 'bay') {
      const sea = H * 0.66;
      box(grad(g, 0, 0, 0, sea, [[0, '#050d1c'], [0.55, '#0d2a45'], [1, '#2c6a80']]), 0, 0, W, sea);
      const T = [], cool = ['#ffe9bd', '#fff6df', '#bfe6ff', '#ffd48a'];
      for (let x = -4 * u; x < W; x += (4 + rnd() * 5) * u) { const w = (8 + rnd() * 9) * u, k = (14 + rnd() * 20) * u; box('#123149', x, sea - k, w, k); }   // the far row
      for (let x = W * 0.3; x < W * 1.02;) { const w = (11 + rnd() * 9) * u, k = (30 + rnd() * 36) * u; T.push([x, w, k]); x += w + (1 + rnd() * 5) * u; }
      T.forEach(([x, w, k], i) => {
        box(grad(g, x, 0, x + w, 0, [[0, '#0c1c30'], [1, '#17304b']]), x, sea - k, w, k); windows(x, sea - k, w, k, cool, 0.62);
        const c = ['#39d0ff', '#ffcf5c', '#ff4b6a', '#ffffff'][i % 4]; box(c, x, sea - k - 1.6 * u, w, 1.6 * u);
        if (i % 3 === 1) box('#ff4b55', x + w / 2 - 0.6 * u, sea - k - 9 * u, 1.2 * u, 8 * u);
      });
      const r = 19 * u, cx = W * 0.15, cy = sea - r - 3 * u;                                        // the wheel on the quay
      g.strokeStyle = '#dff4ff'; g.lineWidth = 1.5 * u; g.beginPath(); g.arc(cx, cy, r, 0, 6.3); g.stroke();
      g.lineWidth = 0.7 * u; g.beginPath(); for (let i = 0; i < 12; i++) { const t = i * Math.PI / 6; g.moveTo(cx, cy); g.lineTo(cx + r * Math.cos(t), cy + r * Math.sin(t)); } g.moveTo(cx, cy); g.lineTo(cx - 8 * u, sea); g.moveTo(cx, cy); g.lineTo(cx + 8 * u, sea); g.stroke();
      for (let i = 0; i < 12; i++) { const t = i * Math.PI / 6; g.fillStyle = i % 2 ? '#ffcf5c' : '#ff5c7a'; g.beginPath(); g.arc(cx + r * Math.cos(t), cy + r * Math.sin(t), 1.7 * u, 0, 6.3); g.fill(); }
      box(grad(g, 0, sea, 0, H, [[0, '#1b4f66'], [0.4, '#0d2c42'], [1, '#07162a']]), 0, sea, W, H - sea);
      const streak = (c, x, w, k, a) => { g.globalAlpha = a; for (let y = sea + 2 * u; y < sea + k; y += 2.6 * u) box(c, x + (rnd() - 0.5) * 3 * u, y, w * (0.6 + 0.5 * rnd()), 1.2 * u); g.globalAlpha = 1; };
      T.forEach(([x, w], i) => { streak(['#39d0ff', '#ffcf5c', '#ff4b6a', '#fff1c9'][i % 4], x + w * 0.2, w * 0.6, H - sea, 0.6); }); streak('#ffcf5c', cx - 14 * u, 28 * u, 24 * u, 0.4);
      box('#081726', 0, sea - 2.4 * u, W, 3.2 * u); for (let x = 2 * u; x < W; x += 5.4 * u) box('#ffe2a0', x, sea - 2 * u, 2 * u, 1.3 * u);                      // the road along the water, lit
    } else {
      const hy = H * 0.64, vx = W * 0.5;
      box(grad(g, 0, 0, 0, hy, [[0, '#0b0a1d'], [0.5, '#2c1640'], [0.85, '#8d3450'], [1, '#f09a4c']]), 0, 0, W, hy);
      box('#17131f', 0, hy, W, H - hy);
      const neon = ['#ff3d81', '#ffc94a', '#38d6ff', '#ff5a36', '#b86bff'], warm = ['#ffd98f', '#ffefc9', '#ffb45e'];
      for (const side of [-1, 1]) for (let i = 7; i >= 0; i--) {                                    // hotels, the far ones first
        const t = Math.pow(0.7, i), x0 = vx + side * (W * 0.56) * t, w = 40 * u * t + 3 * u, k = (30 + 46 * rnd()) * u * (0.28 + 0.8 * t), base = hy + (H - hy) * 0.42 * t, x = side < 0 ? x0 - w * 0.25 : x0 - w * 0.75;
        box(grad(g, x, 0, x + w, 0, side < 0 ? [[0, '#191327'], [1, '#3b2749']] : [[0, '#3b2749'], [1, '#191327']]), x, base - k, w, k);
        windows(x, base - k, w, k, warm, 0.5);
        const c = neon[(i + (side > 0 ? 2 : 0)) % 5]; box(c, x, base - k - 1.4 * u, w, 2 * u); box(c, side < 0 ? x + w - 2 * u : x, base - k, 2 * u, k * 0.8);
      }
      const road = (a, b, c) => { g.fillStyle = c; g.beginPath(); g.moveTo(vx, hy - 1); g.lineTo(vx + a * W, H); g.lineTo(vx + b * W, H); g.closePath(); g.fill(); };
      road(-0.44, 0.44, '#26222e'); road(-0.012, 0.012, '#ffc94a');
      [[-0.34, '#fff3d6'], [-0.29, '#fff3d6'], [-0.2, '#ffe0a3'], [-0.14, '#fff3d6'], [0.13, '#ff2e3f'], [0.18, '#ff2e3f'], [0.28, '#ff5a4a'], [0.33, '#ff2e3f']].forEach(([a, c]) => road(a - 0.007, a + 0.007, c));   // the traffic, as long as the shutter was open
      g.fillStyle = '#ffd98f'; g.beginPath(); g.arc(vx, hy - 1.5 * u, 3.4 * u, 0, 6.3); g.fill();
    }
  }

  // ================= the HUD =================
  // Graphite slabs with white figures, cut on the same angle. What is yours is the light one: your row in the order, the
  // gear, the tyre you chose. Colour only ever says a state: green gained, yellow lost or caution, purple best of all.
  const U = () => F1.U;
  const cname = c => (F1.Car.COMPOUNDS[c] || { name: c }).name;
  const HEAT = ['#5c9bff', '#58c8e0', '#35d67b', '#ffb52e', '#ff4b55'];
  let E = null, R = [], ring = null, bigT = 0;
  const wheelAt = [[13, 20], [71, 20], [12, 104], [70, 104]];
  const topCar = `<svg class="tc" viewBox="0 0 100 160" aria-hidden="true">
    <path class="p" data-p="fwL" d="M50 5L22 9l-4 11 32-3z"/><path class="p" data-p="fwR" d="M50 5l28 4 4 11-32-3z"/><path class="p" data-p="nose" d="M46 17h8l3 30H43z"/>
    <path class="p" data-p="floor" d="M40 50h20l3 6 9 6v38l-8 26H36l-8-26V62l9-6z"/><path class="p" data-p="podL" d="M41 62l-10 5v28l8 22h2z"/><path class="p" data-p="podR" d="M59 62l10 5v28l-8 22h-2z"/>
    <path class="c" d="M50 52l6 8v14H44V60z"/><path class="p" data-p="rw" d="M28 138h44v13H28z"/>
    ${wheelAt.map(([x, y], k) => `<rect class="w" data-w="${k}" x="${x}" y="${y}" width="${k < 2 ? 16 : 18}" height="${k < 2 ? 32 : 36}" rx="3"/>`).join('')}</svg>`;
  const HUD = {
    build(box) {
      box.innerHTML = `
        <div class="hd-tl"><div class="hd-head"><b class="pos" data-k="pos"></b><i class="of" data-k="of"></i><span class="lap"><small data-k="lapw">Lap</small><b data-k="lap"></b><i data-k="laps"></i></span></div><div class="hd-tower"></div></div>
        <div class="hd-tr"><div class="hd-clock"><small data-k="secw">Lap time</small><b data-k="cur"></b></div><div class="hd-delta" data-k="delta"></div>
          <div class="hd-sec"><i></i><i></i><i></i></div><div class="hd-lb"><span><small>Last</small><b data-k="last"></b></span><span><small>Best</small><b data-k="best"></b></span></div><div class="hd-warn"><span data-k="warn"></span><span class="pen" data-k="pen"></span></div></div>
        <div class="hd-tc"><div class="hd-lights"><i></i><i></i><i></i><i></i><i></i></div><div class="hd-flag"><b data-k="flag"></b><span data-k="flag2"></span></div><div class="hd-msgs"></div></div>
        <div class="hd-big"><b data-k="big"></b></div>
        <canvas class="hd-map"></canvas><div class="hd-hints"></div>
        <div class="hd-br"><div class="hd-tells"><span class="tl-box">Box this lap</span><span class="tl-pit"><b>Pit window</b> <i data-k="pitfit"></i></span><span class="tl-lim">Pit limiter</span><span class="tl-x">Straight mode</span><span class="tl-ot" data-k="ot"></span></div>
          <div class="hd-car"><div class="cr-t"><b class="cmp" data-k="cmp"></b><span><b data-k="tyre"></b><small data-k="tyre2"></small></span></div>${topCar}<div class="cr-w">${[0, 1, 2, 3].map(k => `<span class="w${k}"><b></b><small>%</small></span>`).join('')}</div><div class="cr-d" data-k="dmg"></div></div>
          <div class="hd-dash"><div class="hd-rev">${'<i></i>'.repeat(15)}</div><div class="hd-gear"><canvas></canvas><b data-k="gear"></b></div>
            <div class="hd-spd"><b data-k="speed"></b><small data-k="unit"></small></div><div class="hd-ped"><i class="t"><u></u></i><i class="b"><u></u></i></div>
            <div class="hd-ers"><span class="er-l" data-k="ersw"></span><b data-k="ers"></b><i><u></u></i></div></div></div>
        <div class="hd-pit"><h3>Pit stop</h3><p data-k="advice"></p><div class="pt-row"></div><small data-k="pithint"></small></div>
        <div class="hd-mouse"><small data-k="msw"></small><div><s></s><u></u><i></i></div></div><div class="hd-spot l"></div><div class="hd-spot r"></div>`;
      const q = s => box.querySelector(s), qq = s => [...box.querySelectorAll(s)];
      E = { box, tl: q('.hd-tl'), tower: q('.hd-tower'), map: q('.hd-map'), hints: q('.hd-hints'), sec: qq('.hd-sec i'), lights: q('.hd-lights'), lamp: qq('.hd-lights i'), flag: q('.hd-flag'), msgs: q('.hd-msgs'), bigBox: q('.hd-big'),
        rev: qq('.hd-rev i'), dash: q('.hd-dash'), car: q('.hd-car'), wheel: qq('.w'), parts: qq('.p'), wt: qq('.cr-w > span'), thr: q('.hd-ped .t u'), brk: q('.hd-ped .b u'), ers: q('.hd-ers'), erb: q('.hd-ers u'), tells: q('.hd-tells'), pit: q('.hd-pit'), pitRow: q('.pt-row'),
        mouse: q('.hd-mouse'), dz: q('.hd-mouse s'), raw: q('.hd-mouse i'), out: q('.hd-mouse u'), sl: q('.hd-spot.l'), sr: q('.hd-spot.r'), k: {} };
      for (const x of qq('[data-k]')) E.k[x.dataset.k] = x;
      E.map._size = 0; ring = null; E.ringCv = q('.hd-gear canvas');
    },
    setup(m) {
      const S = F1.HUD.set;
      // (the canvases take the size the css gave them: a phone's are smaller)
      const rs = Math.max(40, E.ringCv.clientWidth || 140), ms = E.map.clientWidth || 0;
      ring = F1.HUD.canvas(E.ringCv, rs, rs); E.rs = rs; E.lastRing = '';
      if (ms) F1.HUD.canvas(E.map, ms, ms); E.ms = ms;
      E.tower.textContent = '';
      R = Array.from({ length: m.tt ? 0 : m.cars }, () => { const r = h('div', 'rw', '<b class="n"></b><i class="c"></i><b class="d"></b><span class="g"></span><em class="t"></em>'); E.tower.appendChild(r); return { el: r, c: r.children, key: '' }; });
      S.text(E.k.unit, m.units); E.msgs.textContent = '';
      E.hints.innerHTML = m.hints.map(([k, w]) => `<div><span class="key">${k}</span><span>${w[0].toUpperCase() + w.slice(1)}</span></div>`).join('');
      S.cls(E.box, [m.tt ? 'tt' : '', m.sim ? 'sim' : 'arcade', m.touch ? 'touch' : ''].filter(Boolean).join(' '));
      E.pos = 0;
    },
    update(m) {
      const { text, on, style, cls } = F1.HUD.set, k = E.k, t = m.time;
      // place, lap, clock
      if (!m.tt) {
        text(k.pos, m.pos); text(k.of, '/' + m.cars);
        if (E.pos && E.pos !== m.pos && !Skin.still()) { k.pos.classList.remove('up', 'dn'); void k.pos.offsetWidth; k.pos.classList.add(m.pos < E.pos ? 'up' : 'dn'); }
        E.pos = m.pos;
      }
      text(k.lap, m.lap); text(k.laps, m.tt ? '' : '/' + m.laps);
      text(k.cur, U().fmtTime(t.cur)); text(k.last, U().fmtTime(t.last)); text(k.best, U().fmtTime(t.best));
      const d = t.delta; text(k.delta, d == null ? '' : U().fmtGap(d)); cls(k.delta, 'hd-delta' + (d == null ? ' none' : d > 0 ? ' slow' : ' quick'));
      for (let i = 0; i < 3; i++) cls(E.sec[i], m.sectors[i]);
      // the dash
      text(k.speed, m.speed); text(k.gear, m.gear); on(E.dash, 'shift', m.blink);
      for (let i = 0; i < 15; i++) on(E.rev[i], 'on', i < m.lit);
      if (m.fast) {
        this.ring(m);
        style(E.thr, 'transform', `scaleY(${m.thr.toFixed(2)})`); style(E.brk, 'transform', `scaleY(${m.brk.toFixed(2)})`);
        if (m.soc != null) style(E.erb, 'transform', `scaleX(${m.soc.toFixed(3)})`);
      }
      on(E.box, 'no-ers', m.soc == null);
      if (m.soc != null) {
        text(k.ers, Math.round(m.soc * 100) + '%');
        text(k.ersw, m.harvLimit ? 'Harvest limit' : m.ersMode === 1 ? 'Hotlap' : m.ersMode === 2 ? 'Charge' : 'Battery');
        cls(E.ers, 'hd-ers' + (m.deploying ? ' out' : m.harvesting ? ' in' : '') + (m.soc < 0.15 ? ' low' : ''));
      }
      text(k.ot, m.overtakeOn ? 'Overtake on' : 'Overtake');
      cls(E.tells, 'hd-tells' + (m.boxing ? ' box' : '') + (m.limiter ? ' lim' : '') + (m.xmode ? ' x' : '') + (m.overtake ? ' ot' : '') + (m.overtakeOn ? ' oton' : '') + (m.pitOpen ? ' pit' : ''));
      style(E.sl, 'opacity', m.spot.l.toFixed(2)); style(E.sr, 'opacity', m.spot.r.toFixed(2)); on(E.sl, 'near', m.spot.l > 0.75); on(E.sr, 'near', m.spot.r > 0.75);
      on(E.lights, 'on', m.lights.show || m.lights.go); on(E.lights, 'go', m.lights.go); for (let i = 0; i < 5; i++) on(E.lamp[i], 'on', i < m.lights.on);
      on(E.hints, 'on', m.hintsOn && !m.touch);
      if (m.slow) {
        const f = m.flag, p = f.text.split(/ {2,}/);
        text(k.flag, p[0] || ''); text(k.flag2, p.slice(1).join(' ')); cls(E.flag, 'hd-flag ' + f.kind);
        if (m.pitTyre) text(k.pitfit, 'fit ' + cname(m.pitTyre).toLowerCase());
        text(k.warn, m.warnings ? `Warnings ${m.warnings}` : ''); text(k.pen, m.penalty ? `Penalty ${m.penalty} s` : '');
        if (m.sim) {
          const y = m.tyre, w = m.damage;
          text(k.cmp, y.id); cls(k.cmp, 'cmp c-' + y.id); text(k.tyre, y.name);
          text(k.tyre2, y.note ? y.note[0] + y.note.slice(1).toLowerCase() : `${y.laps} ${y.laps === 1 ? 'lap' : 'laps'}, ${Math.round(y.temp)}\u00b0C`);
          y.wheels.forEach((o, i) => { style(E.wheel[i], 'fill', o.off ? 'none' : HEAT[o.state + 2]); on(E.wheel[i], 'gone', o.off); text(E.wt[i].firstChild, o.puncture ? 'flat' : o.off ? 'lost' : Math.round((1 - o.wear) * 100)); on(E.wt[i], 'bad', o.puncture || o.off || o.wear > 0.7); on(E.wt[i], 'gone', o.puncture || o.off); });
          for (const e of E.parts) { const v = w.parts[e.dataset.p] || 0; cls0(e, v > 0.6 ? 'p bad' : v > 0.1 ? 'p hurt' : 'p'); }
          text(k.dmg, w.any ? w.list.slice(0, 2).map(x => x[0] + x.slice(1).toLowerCase().replace(/\b(l|r|fl|fr|rl|rr)\b/g, s => s.toUpperCase())).join(', ') : ''); on(E.car, 'hurt', w.any);
        }
      }
      if (m.tower.fresh) for (let i = 0; i < m.tower.n; i++) {
        const r = R[i], c = m.tower.rows[i]; if (!r) break;
        style(r.el, 'display', c.shown ? '' : 'none');
        on(r.el, 'cut', c.shown && i > 0 && !m.tower.rows[i - 1].shown);
        if (r.key === c.key) continue; r.key = c.key;
        const [n, b, a, g, y] = r.c;
        n.textContent = c.pos; b.style.background = c.color; a.textContent = c.code; g.textContent = c.gap === 'LEADER' ? 'Leader' : c.gap === 'FINISH' ? 'Finish' : c.gap === 'PIT' ? 'Pit' : c.gap;
        y.textContent = m.sim ? c.tyre : ''; y.className = 't c-' + c.tyre;
        r.el.className = 'rw' + (c.me ? ' me' : '') + (c.fastest ? ' fl' : '') + (c.out ? ' out' : '') + (c.pit ? ' pit' : '') + (c.shown && i > 0 && !m.tower.rows[i - 1].shown ? ' cut' : '');
      }
    },
    // the revs round the gear: forty ticks, drawn only when one of them changes
    ring(m) {
      const N = 40, lit = Math.round(U().clamp(m.rpm / m.rpmMax, 0, 1) * N), key = lit + (m.blink ? 'b' : ''); if (!ring || key === E.lastRing) return; E.lastRing = key;
      const s = E.rs, c = s / 2, r1 = c - 2, a0 = Math.PI * 0.75, st = Math.PI * 1.5 / (N - 1), red = Math.floor(m.rpmRed / m.rpmMax * N);
      ring.clearRect(0, 0, s, s); ring.lineWidth = s * 0.022;
      const run = (i0, i1, col, len) => { if (i1 <= i0) return; ring.beginPath(); for (let i = i0; i < i1; i++) { const a = a0 + i * st, x = Math.cos(a), y = Math.sin(a), l = r1 - s * (i % 5 ? len : len + 0.03); ring.moveTo(c + x * r1, c + y * r1); ring.lineTo(c + x * l, c + y * l); } ring.strokeStyle = col; ring.stroke(); };
      run(lit, N, 'rgba(255,255,255,.26)', 0.06);
      run(0, Math.min(lit, red), '#fff', 0.085); run(red, lit, '#ff4b55', 0.085);
    },
    message(o) {
      const cap = s => s, d = h('div', 'ms ' + (o.kind || 'plain'), `<b>${cap(o.text)}</b>${o.sub ? `<span>${o.sub}</span>` : ''}`);
      E.msgs.appendChild(d); while (E.msgs.children.length > 3) E.msgs.firstChild.remove();
      setTimeout(() => { d.classList.add('gone'); setTimeout(() => d.remove(), 180); }, o.dur * 1000);
    },
    big(txt, color) {
      const b = E.bigBox; E.k.big.textContent = txt;
      b.className = 'hd-big ' + (color === '#2bd66b' ? 'go' : color === '#ffc400' ? 'care' : ''); void b.offsetWidth; b.classList.add('on');
      clearTimeout(bigT); bigT = setTimeout(() => b.classList.remove('on'), 1500);
    },
    // (its lines and dots are as heavy as the map is large: worked out once for a size)
    map(m, draw) {
      if (!E.ms) return;
      if (E.look !== E.ms) { E.look = E.ms; const L = Skin.draw('minimap', {}), f = Math.max(.56, Math.min(1.8, E.ms / 232)); E.mini = Object.assign({}, L, { pad: 12 * f }); for (const k of ['edgeW', 'lineW', 'startL', 'meR', 'meW', 'carR', 'carW']) E.mini[k] = L[k] * f; }
      draw(E.map, E.ms, E.mini);
    },
    pit(o) {
      E.pit.classList.toggle('on', !!o); E.box.classList.toggle('sv-pit', !!o); if (!o) return;
      const S = F1.HUD.set; S.html(E.k.advice, o.advice); S.text(E.k.pithint, o.hint);
      S.html(E.pitRow, o.tyres.map((c, i) => `<b data-c="${c}" class="${c === o.sel ? 'sel' : ''}"><i class="cmp c-${c}">${c}</i><span>${cname(c)[0] + cname(c).slice(1).toLowerCase()}</span></b>`).join(''));
    },
    mouse(o) {
      E.mouse.classList.toggle('on', !!o); if (!o) return;
      const S = F1.HUD.set; S.style(E.raw, 'left', (50 + o.raw * 50).toFixed(1) + '%'); S.style(E.dz, 'width', (o.dead * 100).toFixed(1) + '%');
      S.style(E.out, 'left', (o.out < 0 ? 50 + o.out * 50 : 50).toFixed(1) + '%'); S.style(E.out, 'width', (Math.abs(o.out) * 50).toFixed(1) + '%');
      S.text(E.k.msw, o.locked ? 'Mouse steering' : 'Mouse steering, cursor mode');
    },
    remove() { E = null; R = []; ring = null; clearTimeout(bigT); },
  };
  // (an svg element's class is not a string: written through its attribute, and only when it changed)
  const cls0 = (e, v) => { if (e._c0 !== v) { e.setAttribute('class', v); e._c0 = v; } };

  // the size of a phone's rem hangs on <body>'s class: carried up to <html> here (from the start: the boot screen has it too)
  let small = null;
  const rootSize = () => { if (doc.body) doc.documentElement.classList.toggle('sv-small', phone()); };
  const watch = () => { rootSize(); if (small || !doc.body) return; small = new MutationObserver(rootSize); small.observe(doc.body, { attributes: true, attributeFilter: ['class'] }); };
  watch();

  Skin.register({
    id: 'silver', name: 'Silver', bg, parts, screens, hud: HUD,
    mount: watch,
    unmount() { if (small) small.disconnect(); small = null; doc.documentElement.classList.remove('sv-small'); },
    showroom: name => SHOW[name] || null,
    // everything the game draws with light lines gets ink here: the ground is light
    draw: {
      trackmap: { edge: null, s1: INK, s2: '#59626b', s3: '#8a949d', mono: '#fff', overtake: '#0a7a3b', start: RED, num: INK, font: "600 15px 'Barlow Semi Condensed', sans-serif" },
      thumb: { line: '#fff', start: '#ff4b55' },
      minimap: { edge: 'rgba(21,24,28,.72)', edgeW: 7, line: '#fff', lineW: 3, start: '#ff4b55', startL: 11, me: '#fff', meEdge: RED, meR: 6, meW: 4, carR: 3.6, carW: 1.4, carEdge: '#fff' },
      loadmap: { sectors: [INK, '#59626b', '#8a949d'], overtake: '#0a7a3b', overtakeFill: 'rgba(10,122,59,.4)', pit: '#59626b', pitEdge: 'rgba(255,255,255,.9)', ground: ['#eef1f3', '#cfd5da'], veil: ['rgba(238,241,243,0)', 'rgba(216,222,227,0)'], grid: '60,72,84', glow: '255,255,255',
        shadow: 'rgba(40,52,62,.25)', pillar: 'rgba(60,72,84,.2)', edge: '#ffffff', road: '#2d333a', arrow: 'rgba(255,255,255,.9)', ink: INK, dim: '#414951', key: INK, note: '#414951', slow: RED, label: 'rgba(255,255,255,.94)', badge: 'rgba(255,255,255,.94)', leader: 'rgba(21,24,28,.5)',
        panel: 'rgba(255,255,255,.8)', panelTop: 'rgba(21,24,28,.3)', font: "'Barlow Semi Condensed', sans-serif", showKey: false, showStrip: false, area: (w, h, phone) => (phone ? (w < h ? [w * 0.06, h * 0.4, w * 0.88, h * 0.27] : [w * 0.5, h * 0.06, w * 0.46, h * 0.6]) : [w * 0.53, h * 0.17, w * 0.43, h * 0.52]) },
    },
  });
})(window);
