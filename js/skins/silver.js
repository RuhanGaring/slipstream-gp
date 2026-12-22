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
  const AT = { title: 0.47, main: 0.47, team: 0.47, driver: 0.47, mode: 0.12, welcome: 0.06, track: 0.93, gen: 0.93, genSaved: 0.99, setup: 0.95, carsetup: 0.93,
    settings: 0.62, gfxadv: 0.62, keys: 0.62, controls: 0.97, wheel: 0.62, wheelmap: 0.62, wheelcal: 0.62, profile: 0.93, loading: 0.05, results: 0.7, quali: 0.7, standings: 0.7, offers: 0.06, ttend: 0.7, pause: 0.7 };
  // (upright, only the pictures keep it: a list has the whole width)
  const UP = { title: 0.12, main: 0.12, team: 0.12, driver: 0.12, mode: 0.12, welcome: 0.12, loading: 0.66, results: 0.12, quali: 0.12, standings: 0.12, ttend: 0.12, offers: 0.12, wheelcal: 0.12 };
  const LIE = { settings: 1.3, gfxadv: 1.3, keys: 1.3, wheelmap: 1.3, wheel: 1.3, setup: 1.3 }; // (lying, a list has it too)
  const at = n => (upright() ? (UP[n] == null ? 1.3 : UP[n]) : phone() && LIE[n] ? LIE[n] : AT[n] == null ? 0.9 : AT[n]);

  // #skinbg: the room, the panel (its own canvas, moved), the scale in two inks (the dark one as far as it has counted),
  // and a photograph of the car for when there is no live one
  const B = { host: null, room: null, box: null, x: null, kind: null, name: '', timer: 0, w: 0, h: 0, img: null, team: -1 };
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
    const on = B.name === 'title' || (LIVE[B.name] && !live());
    B.host.classList.toggle('photo', !!on);
    if (!on) return;
    const F = F1.Game.flow || {}, k = B.name === 'team' ? (F.teamFocus == null ? F.team || 0 : F.teamFocus) : B.name === 'driver' ? F.team || 0 : myTeam();
    const src = car(k, B.name === 'driver' ? 'front' : 'front34');
    if (B.src !== src) { B.src = src; const im = B.img; im.classList.remove('in'); im.src = src; im.decode().catch(() => {}).then(() => { if (B.src === src) im.classList.add('in'); }); }
    B.img.dataset.at = B.name;
  }
  const bg = {
    mount(el) { B.host = el; B.w = 0; bgBuild(); },
    unmount() { clearTimeout(B.timer); B.host = B.box = B.room = B.img = null; B.w = 0; B.x = null; B.src = null; },
    // 'menu', 'load', 'show' (the live car is on, painted before the same wall), null
    set(kind) {
      const was = B.kind; B.kind = kind;
      clearTimeout(B.timer);
      if (!B.host) return;
      if (kind === 'show') B.timer = setTimeout(() => { if (B.host) B.host.classList.add('clear'); }, was ? 330 : 0);
      else B.host.classList.remove('clear');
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
    driver: Object.assign({}, VIEW, { pos: [9.4, 1.55, 3.3], fov: 27, paint: wallAt(AT.driver) }),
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
  function panelNote(scr, host, list, say) {
    const n = h('aside', 'pnote', '<h2></h2><b></b><p></p>'), H = $(n, 'h2'), V = $(n, 'b'), P = $(n, 'p'); host.appendChild(n);
    let cur = null;
    const tell = () => {
      if (!cur) return;
      const e = cur.el, d = NOTES.get(e), x = say ? say(e) : null;
      const v = d ? d.text() : x ? x.v : '', t = d ? d.label : x && x.t ? x.t : e.classList.contains('btn') ? $(e, 'span').textContent.toLowerCase().replace(/^./, c => c.toUpperCase()) : '';
      H.textContent = t; V.textContent = v; V.className = v.length < 5 ? 'xl' : v.length < 9 ? 'l' : 'm';
      P.innerHTML = d ? d.sub || '' : x ? x.p : '';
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
  const OVER = { results: 1, standings: 1, offers: 1, quali: 1, ttend: 1 };

  const parts = {
    foot(el, d) {
      el.innerHTML = d.prompts.filter(p => p !== '|').map(([k, t]) => `<span>${/^(LB|Q) \/ /.test(k) ? k.split(' / ').map(keycap).join('') : keycap(k)}<em>${t}</em></span>`).join('');
      el.className = 'foot';
    },
    header(el, d) {
      el.dataset.tag = $$(el, '.ev').map(e => e.textContent).join(', ');
      el.innerHTML = `<ol class="steps">${d.steps.map((s, k) => `<li class="${k < d.at ? 'done' : k === d.at ? 'cur' : ''}"><b>${k + 1}</b><span>${s}</span></li>`).join('')}</ol>`;
    },
    opt(el, d) {
      NOTES.set(el, d);
      el.classList.add(d.fine ? 'fine' : 'few');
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
      if (m && d.track) { const cv = h('canvas', 'plan'); m.after(cv); m.className = 'gone'; requestAnimationFrame(() => { try { plan(cv, peek(d.track.id), { pad: 46 }); } catch (e) { /* no map for this one */ } }); }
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
    const N = tr.N, u = parseFloat(getComputedStyle(doc.documentElement).fontSize) / 10, pad = (o.pad || 64) * u;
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
    for (const z of tr.drs || []) {
      const i0 = Math.round(z.act / tr.ds), i1 = Math.round(z.end / tr.ds), j = i1 < i0 ? i1 + N : i1, s = -out(Math.round((i0 + j) / 2));
      line(i0, j, s * 13 * u); g.strokeStyle = '#0a7a3b'; g.lineWidth = 5 * u; g.stroke();
    }
    line(0, N); g.closePath(); g.strokeStyle = INK; g.lineWidth = 7 * u; g.stroke();
    // ticks
    const F = (w, s) => { g.font = `${w} ${s * u}px 'Barlow Semi Condensed', sans-serif`; };
    const taken = [];
    const free = (x, y, r) => { for (const q of taken) if (Math.hypot(q[0] - x, q[1] - y) < q[2] + r) return false; taken.push([x, y, r]); return true; };
    g.textAlign = 'center'; g.textBaseline = 'middle';
    // the corners first: their numbers matter more than the kilometres
    if (o.corners !== false) (tr.apexes || []).forEach((p, n) => {
      const s = p.k > 0 ? -1 : 1;
      for (const off of [27, 40, 54]) { const x = X(p.i) + nx(p.i) * s * off * u, y = Y(p.i) + ny(p.i) * s * off * u; if (!free(x, y, 11 * u)) continue; F(700, 20); g.fillStyle = INK; g.fillText(n + 1, x, y + u); break; }
    });
    for (let m = 500; m < tr.L - 120; m += 500) {
      const i = Math.round(m / tr.ds), s = -out(i), l = (m % 1000 ? 9 : 16) * u;
      g.beginPath(); g.moveTo(X(i) + nx(i) * s * 3 * u, Y(i) + ny(i) * s * 3 * u); g.lineTo(X(i) + nx(i) * s * (3.5 * u + l), Y(i) + ny(i) * s * (3.5 * u + l)); g.strokeStyle = INK; g.lineWidth = 2.2 * u; g.stroke();
      if (m % 1000 === 0) { const x = X(i) + nx(i) * s * 34 * u, y = Y(i) + ny(i) * s * 34 * u; if (free(x, y, 15 * u)) { F(500, 15); g.fillStyle = '#414951'; g.fillText(m / 1000 + ' km', x, y); } }
    }
    // sectors, and the start with the way it goes
    if (tr.sectors) for (const q of [1, 2]) { const i = Math.round(tr.sectors[q] / tr.ds); g.beginPath(); g.moveTo(X(i) - nx(i) * 13 * u, Y(i) - ny(i) * 13 * u); g.lineTo(X(i) + nx(i) * 13 * u, Y(i) + ny(i) * 13 * u); g.strokeStyle = '#fff'; g.lineWidth = 7 * u; g.stroke(); g.strokeStyle = INK; g.lineWidth = 3 * u; g.stroke(); }
    g.beginPath(); g.moveTo(X(0) - nx(0) * 16 * u, Y(0) - ny(0) * 16 * u); g.lineTo(X(0) + nx(0) * 16 * u, Y(0) + ny(0) * 16 * u); g.strokeStyle = RED; g.lineWidth = 6 * u; g.stroke();
    { const i = 0, s = out(0), px = X(i) + nx(i) * s * 30 * u, py = Y(i) + ny(i) * s * 30 * u, tx = tr.tx[0], ty = tr.ty[0], r = 13 * u;
      g.fillStyle = RED; g.beginPath(); g.moveTo(px + tx * r * 1.3, py + ty * r * 1.3); g.lineTo(px - tx * r * .7 - ty * r * .8, py - ty * r * .7 + tx * r * .8); g.lineTo(px - tx * r * .7 + ty * r * .8, py - ty * r * .7 - tx * r * .8); g.closePath(); g.fill(); }
  }
  const peek = id => (F1.Premade && F1.Premade[id]) || F1.Race.getTrack(id);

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
      $$(el, '.tl-nm').forEach(short);
      const ALL = F1.Tracks.DEFS.concat(F1.Tracks.REAL || []);
      let want = 0;
      every(scr, (it, k) => {
        const my = ++want;
        requestAnimationFrame(() => { if (my !== want || !cv.isConnected) return; try { plan(cv, k < ALL.length ? peek(ALL[k].id) : F1.Race.getTrack('gen-' + (F1.Game.flow.genSeed || 1))); } catch (e) { cv.getContext('2d').clearRect(0, 0, 1e4, 1e4); } });
      });
    },

    gen(scr) {
      genFrame(scr);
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
      noteFor(scr, left);
    },
    carsetup() { /* (css: its own panel already says what the row does) */ },

    settings(scr, c) {
      const el = scr.el, wrap = $(el, '.menu-wrap'), S = scr.sections;
      const r = scr.items.findIndex(i => i.tabrow);
      if (r >= 0) { scr.items[r].el.remove(); scr.items.splice(r, 1); }
      if (scr.focus) scr.focus = Math.max(0, scr.focus - 1);
      $(el, '.mast').appendChild(tabBar(S.names, S.at, k => S.set(k), c.pad));
      sectionKeys(scr, d => S.set(S.at + d));
      setKeysFront(el, c.pad ? 'LB / RB' : 'Q / E', 'section');
      const o = $(wrap, '.opts'); foldInfo(o); btnRow(scr, wrap, o);
      panelNote(scr, wrap, [o, $(wrap, '.row-btn')]);
    },
    gfxadv(scr) {
      const el = scr.el, wrap = $(el, '.menu-wrap'), two = $(el, '.two');
      $(el, '.mast h1').textContent = 'Graphics';
      const [a, b] = $$(two, '.opts'); while (b.firstChild) a.appendChild(b.firstChild); two.replaceWith(a);
      panelNote(scr, wrap, a);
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
      if (!$(el, '.foot')) el.appendChild(footer([['&#8593;&#8595;', 'select'], ['ENTER', 'confirm'], ['ESC', 'back']]));
    },
    keys(scr) {
      const wrap = $(scr.el, '.menu-wrap'), b = $$(wrap, ':scope > .btn'), r = h('div', 'row-btn'); b.forEach(x => r.appendChild(x)); wrap.appendChild(r);
      panelNote(scr, wrap, $(wrap, '.opts'), e => { const k = $(e, '.km-k'); return k ? { v: k.textContent.trim(), t: $(e, '.on').textContent, p: k.classList.contains('wait') || e.classList.contains('wait') ? 'Press the new key now. ESC leaves it as it is.' : 'Confirm, then press the key you want for it.' } : null; });
      const old = scr.onKey; // (the two buttons stand side by side)
      scr.onKey = k => { const n = scr.items.length, f = F1.UI.UI.focus; if (f >= n - 2 && /^(ArrowLeft|KeyA|ArrowRight|KeyD)$/.test(k)) { F1.UI.setFocus(/Left|A$/.test(k) ? n - 2 : n - 1); return true; } if (f === n - 1 && /^(ArrowUp|KeyW)$/.test(k)) { F1.UI.setFocus(n - 3); return true; } return old ? old(k) : false; };
    },
    wheel(scr) {
      const el = scr.el, wrap = $(el, '.menu-wrap'), two = $(el, '.two');
      if ($(el, '.wh-dev.none')) { el.classList.add('none'); wrap.appendChild(dial()); } else panelNote(scr, wrap, two);
    },
    wheelcal(scr) { $(scr.el, '.menu-wrap').appendChild(dial()); },
    wheelmap(scr) {
      const wrap = $(scr.el, '.menu-wrap');
      $(scr.el, '.two').classList.add('map');
      panelNote(scr, wrap, $(scr.el, '.two'), e => { const k = $(e, '.wm-b'); return k ? { v: k.textContent.trim() === '-' ? 'None' : k.textContent.trim(), t: $(e, '.on').textContent, p: 'Confirm, then press the button on the wheel.' } : null; });
    },

    profile(scr) {
      const el = scr.el, wrap = $(el, '.menu-wrap'), st = $(wrap, '.pf-stats');
      $$(st, ':scope > div')[0].classList.add('first');
      if (!$(el, '.foot')) el.appendChild(footer([['&#8593;&#8595;', 'scroll'], ['ESC', 'back']]));
    },

    loading(scr, c) {
      const el = scr.el, o = c.opts, d = o.def, k = F1.Data.TEAMS.indexOf(o.team), q = s => { const x = $(el, s); return x ? x.innerHTML : ''; };
      const ses = $$(el, '.ld-session span').map(x => x.textContent.replace(/\s*\/\s*/g, ', '));
      mast(el, ses.join(', '), 'Loading');
      const st = cells($(el, '.ld-stats')), cls = ['ld-km', 'ld-cn', 'ld-ot'];
      const num = $(el, '.ld-num'); if (num) num.remove();
      const long = Math.max(...d.name.split(/[ -]/).map(w => w.length));
      $(el, '.ld-left').innerHTML = `<div class="ld-track" style="--fs:${Math.min(9.6, 42 / (long * 0.64)).toFixed(2)}rem">${esc(d.name)}</div><div class="ld-country">${F1.UI.FLAGS[d.flag] ? `<span class="flg">${F1.UI.FLAGS[d.flag]}</span>` : ''}<span>${esc(d.country)}</span></div>
        <dl class="facts">${$$(el, '.ld-stats > div').map((x, i) => `<div><dt>${st[i][1].toLowerCase().replace(/^./, s => s.toUpperCase())}</dt><dd class="${cls[i] || ''}">${st[i][0]}</dd></div>`).join('')}</dl>
        <p class="ld-blurb">${d.blurb}</p><div class="ld-learn"></div>`;
      $(el, '.ld-foot').insertAdjacentHTML('afterbegin', `<div class="ld-you"><img src="${car(Math.max(0, k), 'side')}" alt=""><b>${o.driver[3]}</b><span>${o.driver[0]} <strong>${o.driver[1]}</strong><small>${o.team.name}</small></span></div>`);
    },

    pause(scr) {
      const el = scr.el, wrap = $(el, '.menu-wrap'), menu = $(el, '.menu'), inf = $(el, '.pause-info');
      const head = h('div', 'pz-head', `<h1>Paused</h1><span>${$(el, '.crumbs').textContent}</span>`);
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
      const w = winner(Math.max(0, F1.Data.TEAMS.indexOf(res[0].team)), '', '');
      $(w, 'figcaption').innerHTML = `<ol>${res.slice(0, 3).map((q, i) => `<li class="${q.isPlayer ? 'me' : ''}"><b>${i + 1}</b><span>${q.driver.first} <strong>${q.driver.last}</strong><small>${q.team.name}</small></span></li>`).join('')}</ol>`;
      el.insertBefore(w, wrap); pod.remove();
      const db = $(wrap, '.debrief'); if (db) w.after(db);
      acts(scr);
    },
    standings(scr) {
      const el = scr.el, wrap = $(el, '.menu-wrap'), L = Object.values(F1.Game.champ.table).sort((a, b) => b.pts - a.pts || b.wins - a.wins), f = L[0];
      const w = winner(Math.max(0, teamByName(f.team)), f.name, `${f.team}, ${f.pts} points`);
      const champ = $(wrap, '.champ'); if (champ) { champ.remove(); w.classList.add('crown'); $(w, 'figcaption').insertAdjacentHTML('afterbegin', '<em>World champion</em>'); } else $(w, 'figcaption').insertAdjacentHTML('afterbegin', '<em>Championship leader</em>');
      el.insertBefore(w, wrap);
      const box = h('div', 'debriefs'); $$(wrap, '.debrief').forEach(d => box.appendChild(d)); if (box.children.length) w.after(box);
      acts(scr);
    },
    quali(scr, c) {
      const el = scr.el, wrap = $(el, '.menu-wrap'), r = c.opts.rows[0];
      if (r) { const w = winner(Math.max(0, F1.Data.TEAMS.indexOf(r.team)), r.name, r.team.name); $(w, 'figcaption').insertAdjacentHTML('afterbegin', `<em>${c.opts.name === 'Q3' ? 'Pole position' : 'Fastest'}</em>`); el.insertBefore(w, wrap); }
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
  function acts(scr) { const a = $(scr.el, '.res-actions'); if (!a) return; a.classList.add('row-btn'); scr.el.appendChild(footer([[LR, 'select'], ['ENTER', 'confirm']])); }
  function footer(p) { const f = h('div', 'foot'); parts.foot(f, { prompts: F1.Game.usingPad ? p.map(([k, t]) => [k === 'ENTER' ? 'A' : k === 'ESC' ? 'B' : 'D-PAD', t]) : p }); return f; }
  function setKeysFront(el, k, t) { const f = $(el, '.foot'); if (f) f.insertAdjacentHTML('afterbegin', `<span>${k.split(' / ').map(keycap).join('')}<em>${t}</em></span>`); }
  // a steering wheel, drawn on the panel
  const dial = () => h('div', 'dial', '<svg viewBox="0 0 240 200" aria-hidden="true"><path d="M52 34h136l26 22 12 56-10 52-22 18h-22l-12-30H80l-12 30H46l-22-18-10-52 12-56z"/><path d="M84 60h72v36H84z"/><g><circle cx="54" cy="74" r="7"/><circle cx="50" cy="104" r="7"/><circle cx="186" cy="74" r="7"/><circle cx="190" cy="104" r="7"/><circle cx="92" cy="122" r="9"/><circle cx="120" cy="122" r="9"/><circle cx="148" cy="122" r="9"/></g></svg>');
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
          y.wheels.forEach((o, i) => { style(E.wheel[i], 'fill', o.off ? 'none' : HEAT[o.state + 2]); on(E.wheel[i], 'gone', o.off); text(E.wt[i].firstChild, o.puncture ? 'flat' : o.off ? 'lost' : Math.round((1 - o.wear) * 100)); on(E.wt[i], 'bad', o.puncture || o.off || o.wear > 0.7); on(E.wt[i], 'word', o.puncture || o.off); });
          for (const e of E.parts) { const v = w.parts[e.dataset.p] || 0; cls0(e, v > 0.6 ? 'p bad' : v > 0.1 ? 'p hurt' : 'p'); }
          text(k.dmg, w.any ? w.list.slice(0, 2).map(x => x[0] + x.slice(1).toLowerCase()).join(', ') : ''); on(E.car, 'hurt', w.any);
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
    map(m, draw) { if (E.ms) draw(E.map, E.ms, Skin.draw('minimap', {})); },
    pit(o) {
      E.pit.classList.toggle('on', !!o); if (!o) return;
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

  Skin.register({
    id: 'silver', name: 'Silver', bg, parts, screens, hud: HUD,
    showroom: name => SHOW[name] || null,
    // everything the game draws with light lines gets ink here: the ground is light
    draw: {
      trackmap: { edge: null, s1: INK, s2: '#59626b', s3: '#8a949d', mono: '#fff', overtake: '#0a7a3b', start: RED, num: INK, font: "600 15px 'Barlow Semi Condensed', sans-serif" },
      thumb: { line: '#fff', start: '#ff4b55' },
      minimap: { edge: 'rgba(21,24,28,.72)', edgeW: 7, line: '#fff', lineW: 3, start: '#ff4b55', startL: 11, me: '#fff', meEdge: RED, meR: 6, meW: 4, carR: 3.6, carW: 1.4, carEdge: '#fff' },
      loadmap: { sectors: [INK, '#59626b', '#8a949d'], overtake: '#0a7a3b', overtakeFill: 'rgba(10,122,59,.4)', pit: '#59626b', pitEdge: 'rgba(255,255,255,.9)', ground: ['#eef1f3', '#cfd5da'], veil: ['rgba(238,241,243,0)', 'rgba(216,222,227,0)'], grid: '60,72,84', glow: '255,255,255',
        shadow: 'rgba(40,52,62,.25)', pillar: 'rgba(60,72,84,.2)', edge: '#ffffff', road: '#2d333a', arrow: 'rgba(255,255,255,.9)', ink: INK, dim: '#414951', key: INK, note: '#414951', slow: RED, label: 'rgba(255,255,255,.94)', badge: 'rgba(255,255,255,.94)', leader: 'rgba(21,24,28,.5)',
        panel: 'rgba(255,255,255,.8)', panelTop: 'rgba(21,24,28,.3)', font: "'Barlow Semi Condensed', sans-serif", showKey: innerWidth > 1000, showStrip: true, area: (w, h, phone) => (phone ? (w < h ? [w * 0.06, h * 0.4, w * 0.88, h * 0.27] : [w * 0.5, h * 0.06, w * 0.46, h * 0.6]) : [w * 0.53, h * 0.17, w * 0.43, h * 0.52]) },
    },
  });
})(window);
