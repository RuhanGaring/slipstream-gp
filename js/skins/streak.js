// Streak: the interface as one long exposure. A black room with light trails that converge behind the car, words
// beside it without boxes, one rose-red mark for "you are here". Design sheet: the notes in css/skins/streak.css.
//
//   1  small tools            4  the frame (header, prompts, option rows)      7  the way to a race
//   2  circuits as light      5  the words and the bracket panel               8  settings and tables
//   3  the room and the whip  6  title and home                                9  the HUD
(function (G) {
  'use strict';
  const F1 = G.F1, Skin = F1.Skin, doc = document;
  let U = null, D = null; // (F1.U and F1.Data: this file runs in the page's head, before they are there)
  const { h, icon, esc } = Skin;
  const PIC = 'assets/ui/streak/';
  const q = (e, s) => (e ? e.querySelector(s) : null), qa = (e, s) => Array.from(e.querySelectorAll(s));
  const html = (e, s) => { const x = q(e, s); return x ? x.innerHTML.trim() : ''; }, text = (e, s) => { const x = q(e, s); return x ? x.textContent.trim() : ''; };
  const raf = f => requestAnimationFrame(f);
  const upper = s => s.charAt(0).toUpperCase() + s.slice(1);
  // the ways the game shouts are turned down to plain words where a sentence stands
  const calm = s => (/[a-z]/.test(s) ? s : upper(s.toLowerCase().replace(/\b(ai|abs|hud|fov|f1|drs|hdr|agx|fxaa|gp|q[123])\b/g, x => (x === 'agx' ? 'AgX' : x.toUpperCase()))));
  // text the game writes again and again in capitals, set right each time
  function tidy(e, f) {
    if (!e) return; f = f || calm;
    const go = () => { const v = f(e.textContent); if (v !== e.textContent) e.textContent = v; };
    go(); new MutationObserver(go).observe(e, { childList: true, characterData: true, subtree: true });
  }
  const SMALL = /^(of|di|de|da|do|la|the|and|in|at)$/;
  const title = s => (/[a-z]/.test(s) ? s : s.toLowerCase().split(' ').map((w, k) => (k && SMALL.test(w) ? w : upper(w))).join(' '));

  // ================= 2. circuits as light =================
  const peek = id => (F1.Premade && F1.Premade[id]) || F1.Race.getTrack(id);
  const shapes = new Map();
  function shapeOf(id) {
    if (shapes.has(id)) return shapes.get(id);
    const tr = typeof id === 'string' ? peek(id) : id, n = Math.min(tr.N, 640), P = [];
    let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
    for (let k = 0; k < n; k++) { const i = Math.floor(k * tr.N / n), x = tr.x[i], y = tr.y[i]; P.push([x, y]); x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
    const s = { tr, P, n, x0, y0, w: x1 - x0, h: y1 - y0 };
    shapes.set(id, s);
    if (shapes.size > 60) shapes.delete(shapes.keys().next().value);
    return s;
  }
  function sharp(cv) {
    const w = cv.clientWidth, hh = cv.clientHeight, d = Math.min(2, G.devicePixelRatio || 1);
    if (!w || !hh) return null;
    if (cv.width !== Math.round(w * d) || cv.height !== Math.round(hh * d)) { cv.width = Math.round(w * d); cv.height = Math.round(hh * d); }
    const g = cv.getContext('2d'); g.setTransform(d, 0, 0, d, 0, 0); g.clearRect(0, 0, w, hh); g.lineJoin = g.lineCap = 'round';
    return { g, w, h: hh };
  }
  const fit = (s, w, hh, pad) => { const k = Math.min((w - pad * 2) / Math.max(1, s.w), (hh - pad * 2) / Math.max(1, s.h)); return { k, x: (w - s.w * k) / 2 - s.x0 * k, y: (hh - s.h * k) / 2 - s.y0 * k }; };
  // a circuit as a bare white line, drawn when its canvas has a size and again when that changes
  const eyes = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(L => { for (const e of L) { const f = e.target._draw; if (!e.target.isConnected) eyes.unobserve(e.target); else if (f && e.contentRect.width) try { f(); } catch (x) { /* no such circuit */ } } });
  function line(cv, id, o = {}) {
    cv._draw = () => {
      const c = sharp(cv); if (!c) return;
      const s = shapeOf(id), f = fit(s, c.w, c.h, o.pad || 6), g = c.g;
      g.beginPath(); s.P.forEach((p, k) => (k ? g.lineTo(f.x + p[0] * f.k, f.y + p[1] * f.k) : g.moveTo(f.x + p[0] * f.k, f.y + p[1] * f.k))); g.closePath();
      g.strokeStyle = o.color || '#fff'; g.lineWidth = o.w || 2.5; g.stroke();
      if (o.full) details(g, s, f, c);
    };
    if (eyes) eyes.observe(cv); else raf(cv._draw);
    return cv;
  }
  // the large map: start line, sector marks, overtake zones beside the road, corner numbers
  function details(g, s, f, c) {
    const tr = s.tr, at = i => { i = ((i % tr.N) + tr.N) % tr.N; return [f.x + tr.x[i] * f.k, f.y + tr.y[i] * f.k, tr.nx[i], tr.ny[i]]; };
    const mark = (i, r, w, col) => { const p = at(i); g.beginPath(); g.moveTo(p[0] - p[2] * r, p[1] - p[3] * r); g.lineTo(p[0] + p[2] * r, p[1] + p[3] * r); g.lineCap = 'butt'; g.strokeStyle = col; g.lineWidth = w; g.stroke(); };
    g.strokeStyle = 'rgba(255,255,255,.62)'; g.lineWidth = 2; g.lineCap = 'butt';
    for (const z of tr.drs || []) {
      const a = Math.round(z.act / tr.ds); let b = Math.round(z.end / tr.ds); if (b < a) b += tr.N;
      g.beginPath(); for (let i = a; i <= b; i += 2) { const p = at(i), x = p[0] - p[2] * 11, y = p[1] - p[3] * 11; i === a ? g.moveTo(x, y) : g.lineTo(x, y); } g.stroke();
    }
    for (const k of [1, 2]) { mark(Math.round(tr.sectors[k] / tr.ds), 12, 7, '#0c0508'); mark(Math.round(tr.sectors[k] / tr.ds), 11, 2.5, '#fff'); }
    mark(0, 15, 9, '#0c0508'); mark(0, 14, 5, '#fff');
    if (!tr.apexes || c.w < 300) return;
    g.font = '600 13px "Streak Sans", sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillStyle = '#cbbec2';
    const put = [];
    tr.apexes.forEach((a, n) => {
      const p = at(a.i), side = a.k > 0 ? -1 : 1;
      let x = p[0] + p[2] * side * 24, y = p[1] + p[3] * side * 24;
      if (put.some(v => Math.abs(v[0] - x) < 17 && Math.abs(v[1] - y) < 15)) { x += p[2] * side * 15; y += p[3] * side * 15; }
      if (put.some(v => Math.abs(v[0] - x) < 17 && Math.abs(v[1] - y) < 15)) return;
      put.push([x, y]); g.fillText(n + 1, x, y);
    });
  }
  // the lap's light: runs round the line once
  let lap = null;
  function light(cv, id, o = {}) {
    if (lap) { lap(); lap = null; }
    if (Skin.still()) return;
    const s = shapeOf(id), T = o.time || 2.6, tail = 0.17; let t = -(o.wait || 0.12);
    const stop = Skin.loop(dt => {
      t += dt;
      if (!cv.isConnected || t > T * (1 + tail)) { stop(); if (cv.isConnected) sharp(cv); return; }
      const c = sharp(cv); if (!c || t < 0) return;
      const f = fit(s, c.w, c.h, o.pad || 6), g = c.g, head = t / T, w = o.w || 2.5, M = 16;
      for (let k = 0; k < M; k++) {
        const a = head - tail * (1 - k / M), b = head - tail * (1 - (k + 1.15) / M);
        if (b < 0 || a > 1) continue;
        const i0 = Math.max(0, Math.floor(a * s.n)), i1 = Math.min(s.n, Math.ceil(b * s.n)), v = (k + 1) / M;
        g.beginPath(); for (let i = i0; i <= i1; i++) { const p = s.P[i % s.n], x = f.x + p[0] * f.k, y = f.y + p[1] * f.k; i === i0 ? g.moveTo(x, y) : g.lineTo(x, y); }
        g.lineWidth = w * 3.2; g.strokeStyle = `rgba(255,45,74,${(v * v * 0.5).toFixed(3)})`; g.stroke();
        g.lineWidth = w * 1.25; g.strokeStyle = `rgba(255,${Math.round(45 + 170 * v * v)},${Math.round(74 + 150 * v * v)},${v.toFixed(3)})`; g.stroke();
      }
    }, 40);
    lap = stop;
  }
  // both, one on the other
  function circuit(id, o) {
    const e = h('div', 'ckt', '<canvas></canvas><canvas></canvas>');
    line(e.children[0], id, o); raf(() => raf(() => { if (e.isConnected) light(e.children[1], id, o); }));
    return e;
  }

  // ================= 3. the room and the whip =================
  const ROOM = {};
  function picture(name) { if (!ROOM[name]) { const i = ROOM[name] = new Image(); i.onload = () => { if (F1.R3Show && F1.R3Show.repaint) F1.R3Show.repaint(); }; i.src = PIC + name; } return ROOM[name]; }
  // the same room as the wall behind the live car (js/r3-showroom.js)
  function paint(g, w, hh) {
    g.fillStyle = '#0c0508'; g.fillRect(0, 0, w, hh);
    const i = picture('trails.webp'); if (!i.naturalWidth) return;
    const k = Math.max(w / i.naturalWidth, hh / i.naturalHeight), W = i.naturalWidth * k, H = i.naturalHeight * k;
    g.imageSmoothingQuality = 'high'; g.drawImage(i, (w - W) * 0.66, (hh - H) * 0.5, W, H);
  }
  let whip = null, room = null, hot = null, seen = null;
  // The one motion of this look: the exposure is dragged sideways when the page changes, and settles.
  function drag(small) {
    if (Skin.still() || !whip || !whip.animate) return;
    const o = { duration: small ? 220 : 320, easing: 'cubic-bezier(.16,.8,.3,1)' };
    whip.getAnimations().forEach(a => a.cancel());
    whip.animate([{ transform: 'translateX(34%) scaleX(2.6)', opacity: small ? 0.5 : 0.9 }, { transform: 'translateX(-22%) scaleX(1.5)', opacity: small ? 0.2 : 0.45, offset: 0.55 }, { transform: 'translateX(-30%) scaleX(1.1)', opacity: 0 }], o);
    if (!room) return;
    for (const e of [room, hot]) e.getAnimations().forEach(a => a.cancel());
    room.animate([{ transform: 'translateX(5%) scaleX(1.32)' }, { transform: 'none' }], o);
    hot.animate([{ transform: 'translateX(16%) scaleX(1.9)' }, { transform: 'none' }], o);
  }
  // The view of the live car: low, from ahead and to its left, so its nose comes out of the trails towards the words
  const HERO = { pos: [6.4, 1.15, -4.6], at: [0.2, 0.42, 0], fov: 30, ang: 0, spin: 0, shift: [0.17, 0.12], exp: 1.12, vignette: 0.2, paint, mirror: 0.2, shade: 1 };
  const VIEW = {
    main: HERO, title: Object.assign({}, HERO, { shift: [0.16, 0.13] }), welcome: HERO, mode: HERO, profile: null,
    team: HERO, driver: Object.assign({}, HERO, { pos: [5.5, 1.0, -3.9] }), offers: HERO,
  };
  const pic = team => Skin.car(team, 'front34');
  // without WebGL the car is a photograph, in the same place
  function carPic(scr, team) {
    if (G.document.body.classList.contains('three')) return null;
    let i = q(scr.el, '.carpic');
    if (!i) { i = h('img', 'carpic'); i.alt = ''; scr.el.insertBefore(i, scr.el.firstChild); }
    const src = pic(team); if (i.getAttribute('src') !== src) i.src = src;
    return i;
  }
  const lastTeam = () => { const L = F1.Game.lastRun && F1.Game.lastRun(); return L ? L.team : (F1.Game.flow && F1.Game.flow.team) || 0; };

  // ================= 4. the frame =================
  const MARK = '<svg class="wm" viewBox="0 0 1094 100" role="img" aria-label="Slipstream"><g fill="none" stroke="currentColor" stroke-width="19" stroke-miterlimit="6"><path d="M102 9.5H23.5Q9.5 9.5 9.5 23.5V36Q9.5 50 23.5 50H80.5Q94.5 50 94.5 64V76.5Q94.5 90.5 80.5 90.5H2"/><path transform="translate(119)" d="M9.5 0V90.5H88"/><path transform="translate(222)" d="M9.5 0V100"/><path transform="translate(256)" d="M9.5 100V9.5H80.5Q94.5 9.5 94.5 23.5V46Q94.5 60 80.5 60H9.5"/><path transform="translate(375)" d="M102 9.5H23.5Q9.5 9.5 9.5 23.5V36Q9.5 50 23.5 50H80.5Q94.5 50 94.5 64V76.5Q94.5 90.5 80.5 90.5H2"/><path transform="translate(494)" d="M0 9.5H100M50 9.5V100"/><path transform="translate(609)" d="M9.5 100V9.5H82.5Q96.5 9.5 96.5 23.5V46Q96.5 60 82.5 60H9.5M58 60L97.5 100"/><path transform="translate(730)" d="M94 9.5H9.5V90.5H94M9.5 50H88"/><path transform="translate(839)" d="M9.5 100V31.5Q9.5 9.5 31.5 9.5H84.5Q106.5 9.5 106.5 31.5V100M9.5 62H106.5"/><path transform="translate(970)" d="M9.5 100V9.5H100.5Q114.5 9.5 114.5 23.5V100M62 9.5V100"/></g></svg>';
  const KIND = { race: 'Quick race', weekend: 'Grand Prix weekend', champ: 'Championship', tt: 'Time trial', spectate: 'Spectate', career: 'Career' };
  const trackName = id => { if (!id) return ''; const d = F1.Tracks.byId(id); return d ? d.name : (F1.MapNames && F1.MapNames[id]) || 'Generated circuit'; };
  const parts = {
    // the red tag says where you are; what has been chosen so far stands at the right, a line each
    header(e, d) {
      const f = F1.Game.flow, have = { HANDLING: f.mode === 'sim' ? 'Simulation' : 'Arcade', CIRCUIT: trackName(f.track), TEAM: D.TEAMS[f.team || 0].name, DRIVER: (x => x[0] + ' ' + x[1])(D.TEAMS[f.team || 0].drivers[f.driver || 0]) };
      e.innerHTML = `<div class="hd-l"><b class="tag">${KIND[d.kind] || 'Quick race'}</b><span class="hd-n">${d.at + 1} of ${d.steps.length}</span></div>
        <ul class="so-far">${d.steps.slice(0, Math.max(0, d.at)).map(s => (have[s] ? `<li>${esc(have[s])}</li>` : '')).join('')}</ul>`;
    },
    foot(e, d) {
      e.innerHTML = d.prompts.map(p => (p === '|' ? '' : `<span><span class="key"${/859[24]/.test(p[0]) ? ' data-lr' : /859[35]/.test(p[0]) ? ' data-ud' : ''}>${p[0]}</span>${upper(calm(p[1]))}</span>`)).join('');
    },
    // an option: thin row, the value between two chevrons, and the trail under it for how far along it is
    opt(e, d) { e.classList.toggle('fine', d.fine); },
    teamcard(e, d) {
      const t = d.team, bars = qa(e, '.mtr').map(m => [text(m, 'span'), qa(m, 'u.on').length / 10]);
      e.className = 'tm-card bk tc' + (d.driver != null ? ' one' : '');
      e.innerHTML = `<div class="tc-a"><div class="tc-r"><b>${t.rating}</b><span>Rating</span></div><div class="tc-r"><b class="sm">${esc(t.engine)}</b><span>Power unit</span></div></div>
        <div class="tc-m">${bars.map(b => `<div class="tb"><span>${b[0]}</span><i class="tr" style="--v:${b[1]}"></i></div>`).join('')}</div>
        <div class="tc-d">${t.drivers.map(x => `<div><b>${x[3]}</b><span>${esc(x[0])} <em>${esc(x[1])}</em></span></div>`).join('')}</div>`;
    },
  };
  // (arrows in the prompts where this look turned a row of choices into a column)
  function turnArrows(scr) { for (const k of qa(scr.el, '.foot .key[data-lr]')) k.innerHTML = icon('aup') + icon('adown'); }

  // ================= 5. the words and the bracket panel =================
  // A screen's choices as a column of words; the one in focus is explained in the panel its four corners hold.
  function words(scr, items, label, cls) {
    const col = h('div', 'words' + (cls ? ' ' + cls : ''));
    items.forEach((it, k) => { const e = h('div', 'w', label(it, k)); it.was = it.el; it.el = e; col.appendChild(e); });
    return col;
  }
  function panel(scr, cls) { const e = h('div', 'bk' + (cls ? ' ' + cls : '')); scr.el.appendChild(e); return e; }
  const onFocus = (it, f) => { const g = it.onFocus; it.onFocus = () => { if (g) g(); f(it); }; };
  // on a phone a word is shown by the first tap and taken by the second, or by the bar's button
  function pickable(scr) {
    scr.pickable = true;
    const bar = q(scr.el, '.m-bar'); if (!bar || q(bar, '.m-go')) return;
    const b = h('button', 'm-btn m-go', 'SELECT'); bar.appendChild(b);
    b.addEventListener('click', () => { const u = F1.UI.UI; if (u.cur !== scr) return; const it = u.items[u.focus]; F1.Audio.ui.select(); if (it && it.activate) it.activate(); });
  }
  const facts = L => `<div class="facts">${L.filter(Boolean).map(x => `<div><b>${x[0]}</b><span>${x[1]}</span></div>`).join('')}</div>`;

  // ================= 6. title and home =================
  const screens = {
    '*'(scr) {
      const el = scr.el, wrap = q(el, '.menu-wrap'), c = wrap && wrap.firstElementChild;
      el.classList.add('sk');
      // where one is: the first word on the red tag, the rest beside it
      if (c && c.classList.contains('crumbs')) {
        const L = c.textContent.split('/').map(x => x.trim()).filter(Boolean);
        c.innerHTML = `<b class="tag">${esc(L[0])}</b>${L.slice(1).map(x => `<span class="hd-n">${esc(title(x))}</span>`).join('')}`;
      }
      if (scr.items.some(it => it.el.classList.contains('opt'))) optRows(scr);
    },
    title(scr, c) {
      carPic(scr, lastTeam());
      q(scr.el, '.brand').innerHTML = MARK + '<span class="w2">Grand Prix</span>';
      q(scr.el, '.press').innerHTML = calm(text(scr.el, '.press')).replace(/enter or a$/i, '<span class="key">ENTER</span> or <span class="key">A</span>').replace(/enter$/i, '<span class="key">ENTER</span>');
    },
    main(scr, c) {
      const el = scr.el, Gm = F1.Game, panes = scr.tabs.panes, note = panel(scr, 'home');
      carPic(scr, lastTeam());
      el.insertBefore(h('div', 'cover'), el.firstChild);
      q(el, '.hub-brand').innerHTML = MARK;
      const career = Gm.champSaved('career'), champ = Gm.champSaved('champ'), last = Gm.lastRun && Gm.lastRun(), day = Gm.daily ? Gm.daily() : null;
      const mapOf = { career: career && !career.offers ? F1.Tracks.DEFS[career.round].id : null, champ: champ ? F1.Tracks.DEFS[champ.round].id : null, last: last && last.track, daily: day && day.track };
      const cd = q(el, '.bd-cd');
      // what each choice says of itself, taken from the tile the game made for it
      const data = scr.items.map(it => {
        const e = it.el, id = it.id.replace(/-[rs]$/, '');
        if (it.id === 'daily' && e.classList.contains('band')) return { id, title: 'Daily race', eye: 'Today', text: html(e, '.bd-text'), map: mapOf.daily, name: text(e, '.bd-title'), stats: qa(e, '.bd-stats > div').slice(2).map(x => [html(x, 'b'), text(x, 'span')]), day: true };
        if (/^trk-/.test(it.id)) return { id: it.id.slice(4), title: text(e, '.c-nm'), flag: html(e, '.c-top .flg'), best: text(e, '.c-sub'), ck: true };
        return { id, title: calm(text(e, '.t-title')), eye: calm(text(e, '.t-eye')), text: html(e, '.t-text'), meta: qa(e, '.t-meta span').map(x => calm(x.textContent)), stats: qa(e, '.t-stats > div').map(x => [html(x, 'b'), text(x, 'span')]), log: q(e, '.t-log'), next: q(e, '.t-next'), map: mapOf[id] };
      });
      const cols = panes.map(p => { const w = h('div', 'words'); p.dataset.was = ''; return w; });
      const bands = panes.map(p => q(p, '.band'));
      panes.forEach((p, k) => { p.textContent = ''; p.className = 'pane' + (p.classList.contains('on') ? ' on' : '') + ' p' + k; p.appendChild(cols[k]); });
      const grid = h('div', 'cks'), tiles = h('div', 'ots'); panes[1].appendChild(grid); panes[3].textContent = ''; panes[3].appendChild(tiles);
      const day0 = [];
      scr.items.forEach((it, k) => {
        const d = data[k];
        if (d.ck) {
          it.el = h('div', 'ck' + (d.id === 'gen' ? ' new' : ''), d.id === 'gen' ? `<span class="ck-p">${icon('plus')}</span><b>New circuit</b>` : `<canvas></canvas><b>${short(d.title)}</b>`);
          if (d.id !== 'gen') line(q(it.el, 'canvas'), d.id, { w: 2.25, pad: 6 });
          grid.appendChild(it.el);
        } else if (it.tab === 3) {
          it.el = h('div', 'ot', `<b>${d.title}</b><span>${d.text}</span>${state(d.id)}<svg class="oi" viewBox="0 0 64 64" aria-hidden="true">${TILE[d.id] || TILE.settings}</svg>`);
          tiles.appendChild(it.el);
        } else {
          it.el = h('div', 'w', `${d.title}<small>${d.day ? d.name + '. ' + d.text : d.text || ''}</small>`);
          if (d.day) day0.push(it.el); else cols[it.tab].appendChild(it.el);
        }
        it.onFocus = () => fill(it, d);
      });
      // (the record last, the day's race before it)
      day0.forEach(e => { const w = cols[0], l = w.lastElementChild; w.insertBefore(e, l); });
      if (bands[2]) { bands[2].className = 'season'; panes[2].appendChild(bands[2]); }
      const setup = h('ul', 'so-far now', [[lsMode() === 'sim' ? 'Simulation' : 'Arcade'], [(D.DIFFICULTY[Gm.raceDefaults.difficulty == null ? 2 : Gm.raceDefaults.difficulty] || {}).name + ' rivals'], [Gm.raceDefaults.laps + ' laps']].map(x => `<li>${esc(calm(x[0]))}</li>`).join(''));
      el.appendChild(setup);
      let tab = -1;
      function fill(it, d) {
        if (it.tab !== tab) { if (tab >= 0) drag(true); tab = it.tab; el.dataset.tab = tab; }
        if (tab === 3) return;
        note.classList.toggle('map', !!(d.map || d.ck && d.id !== 'gen'));
        if (d.ck) {
          const gen = d.id === 'gen', def = gen ? null : F1.Tracks.byId(d.id) || (F1.Tracks.REAL || []).find(x => x.id === d.id), tr = gen ? null : peek(d.id);
          note.innerHTML = gen ? `<h2>New circuit</h2><p>${data.find(x => x.id === 'gen').text}</p>` : `<h2>${d.title}</h2><p class="ct">${d.flag ? `<span class="flg">${d.flag}</span>` : ''}${def ? def.country : ''}</p>${facts([[(tr.L / 1000).toFixed(3) + '<small>km</small>', 'Length'], [tr.apexes.length, 'Corners'], [d.best === 'NO TIME' ? 'No time' : d.best, 'Your best']])}`;
          if (!gen) { const cv = h('canvas', 'run'); it.el.appendChild(cv); qa(grid, '.run').forEach(x => { if (x !== cv) x.remove(); }); raf(() => light(cv, d.id, { w: 2.25, pad: 6, time: 1.8 })); }
          note.classList.remove('map');
          return;
        }
        note.innerHTML = `<h2>${d.day ? d.name : d.eye && !/^(race|solo|watch|create)$/i.test(d.eye) ? d.eye : d.title}</h2>${d.text ? `<p>${d.text}</p>` : ''}${d.stats && d.stats.length ? facts(d.stats) : ''}`;
        if (d.day && cd) { const e = h('p', 'cd'); cd.textContent = calm(cd.textContent).replace(/(\d+)h/i, '$1 h').replace(/(\d+)m$/i, '$1 min'); e.appendChild(cd); note.appendChild(e); }
        else if (d.meta && d.meta.length) note.appendChild(h('p', 'meta', d.meta.map(m => `<span>${m}</span>`).join('')));
        if (d.log) note.appendChild(d.log.cloneNode(true)); if (d.next) note.appendChild(d.next.cloneNode(true));
        if (d.map) note.appendChild(circuit(d.map, { w: 2.5, pad: 5, time: 2.2 }));
      }
    },
  };
  const lsMode = () => { try { return JSON.parse(localStorage.getItem('slip_mode')); } catch (e) { return 'arcade'; } };
  const short = s => s.replace(/^(Autodromo di|Autodromo|Autódromo|Circuit de|Circuit) /, '').replace(/ (International Circuit|Motor Course|Street Circuit|Circuit)$/, '');
  // what an option group is set to now
  function state(id) {
    const st = F1.Game.settings, R = F1.Game.raceDefaults;
    const v = { 'o-gfx': calm(String((st.gfx && st.gfx.preset) || 'high')), 'o-snd': Math.round((st.master == null ? 1 : st.master) * 100) + '%', 'o-dsp': calm(F1.Game.CAM_NAMES[st.camera] || 'Chase') + ', ' + (st.units === 'mph' ? 'mph' : 'km/h'), 'o-aid': R.brakeHelp || R.steerHelp ? 'Driving help on' : 'Driving help off' }[id];
    return v ? `<em>${upper(v)}</em>` : '';
  }
  // the option groups, drawn: each with the trails it leaves
  const TILE = {
    settings: '<path class="t" d="M2 16h14M2 32h26M2 48h10"/><path d="M24 16h36M38 32h22M20 48h40"/><circle cx="20" cy="16" r="5"/><circle cx="33" cy="32" r="5"/><circle cx="16" cy="48" r="5"/>',
    'o-gfx': '<path class="t" d="M2 20h8M2 30h5M2 40h8"/><path d="M14 12h46v32H14zM28 54h18M37 44v10"/><path d="M14 38l12-12 9 9 7-6 18 15"/>',
    'o-snd': '<path class="t" d="M2 26h8M2 32h5M2 38h8"/><path d="M14 25h8l13-10v34L22 39h-8zM43 24a12 12 0 0 1 0 16M50 17a21 21 0 0 1 0 30"/>',
    'o-dsp': '<path class="t" d="M2 24h8M2 33h5M2 42h8"/><path d="M14 18h30v28H14zM44 28l16-8v24l-16-8"/><circle cx="29" cy="32" r="7"/>',
    'o-aid': '<path class="t" d="M2 22h7M2 32h4M2 42h7"/><circle cx="36" cy="32" r="23"/><circle cx="36" cy="32" r="6"/><path d="M13.500 28l16.700 2.500M58.500 28l-16.700 2.500M36 38v17"/>',
    controls: '<path class="t" d="M2 24h7M2 32h4M2 40h7"/><path d="M22 17h28a13 13 0 0 1 12 15l-2 12a6 6 0 0 1-10.500 3L44 41H28l-5.500 6A6 6 0 0 1 12 44l-2-12a13 13 0 0 1 12-15zM25 23v11M19.500 28.500h11"/><circle class="d" cx="45.500" cy="25.500" r="2.400"/><circle class="d" cx="50.500" cy="31.500" r="2.400"/>',
    keys: '<path class="t" d="M2 24h7M2 32h4M2 40h7"/><path d="M14 17h46v30H14zM24 40h26"/><path class="k" d="M20 25h4M28 25h4M36 25h4M44 25h4M52 25h4M20 32.500h4M28 32.500h4M36 32.500h4M44 32.500h4M52 32.500h4"/>',
  };

  // ================= 7. the way to a race =================
  // choices that were cards side by side: words, and the card's text in the panel
  function cards(scr, title, team) {
    const el = scr.el, body = q(el, '.wk-body'), note = panel(scr, 'long');
    if (team !== false) carPic(scr, lastTeam());
    const L = scr.items.map(it => ({ title: text(it.el, 'h3'), tag: html(it.el, '.tag'), p: html(it.el, 'p'), li: qa(it.el, 'li').map(x => x.innerHTML), keys: q(it.el, '.keys-big'), skip: it.el.classList.contains('wl-skip') }));
    L.forEach((d, k) => { if (d.skip) { d.title = calm(scr.items[k].el.firstChild.textContent); d.p = text(scr.items[k].el, 'small'); } });
    const old = q(el, '.cards');
    const col = words(scr, scr.items, (it, k) => esc(L[k].title));
    old.replaceWith(col); const sk = q(el, '.wl-skip'); if (sk) sk.remove();
    scr.items.forEach((it, k) => onFocus(it, () => {
      const d = L[k];
      note.innerHTML = `${d.tag ? `<h2>${d.tag}</h2>` : ''}<p>${d.p}</p>${d.li.length ? `<ul>${d.li.map(x => `<li>${x}</li>`).join('')}</ul>` : ''}`;
      if (d.keys) note.appendChild(d.keys);
    }));
    scr.nav = 'v'; turnArrows(scr); pickable(scr);
    return note;
  }
  // A long list turns like a drum: the chosen one stands in the middle, the others get smaller and fainter from it,
  // and a mark on the line beside it says how far down one is.
  function wheel(scr, col) {
    const L = scr.items, bar = h('div', 'drum', '<i></i><b></b><span></span>'); scr.el.appendChild(bar);
    let by = 0;
    col.addEventListener('pointermove', () => { by = performance.now(); }); col.addEventListener('wheel', () => { by = performance.now(); }, { passive: true });
    const place = () => { const m = col.scrollHeight - col.clientHeight, v = m > 0 ? col.scrollTop / m : 0; bar.style.setProperty('--v', v.toFixed(4)); };
    col.addEventListener('scroll', place, { passive: true });
    L.forEach((it, k) => onFocus(it, () => {
      L.forEach((x, n) => { const d = Math.min(4, Math.abs(n - k)); if (x.el.dataset.d !== String(d)) x.el.dataset.d = d; });
      q(bar, 'b').textContent = k + 1; q(bar, 'span').textContent = 'of ' + L.length;
      const go = smooth => { const e = it.el; if (!e.isConnected) return; col.scrollTo({ top: e.offsetTop + e.offsetHeight / 2 - col.clientHeight / 2, behavior: smooth && !Skin.still() ? 'smooth' : 'auto' }); place(); };
      // (the mouse chose it where it lies: the list stays still under the pointer)
      if (performance.now() - by > 180) { raf(() => go(it.seen)); it.seen = true; }
    }));
  }
  Object.assign(screens, {
    welcome(scr) { cards(scr); },
    mode(scr) { cards(scr); },
    offers(scr) {
      const at = scr.items.map(it => D.TEAMS.findIndex(t => t.name === text(it.el, 'h3')));
      q(scr.el, '.wk-body').insertAdjacentHTML('afterbegin', '<div class="hdr"><div class="hd-l"><b class="tag">Career</b></div></div>'); cards(scr);
      scr.items.forEach((it, k) => onFocus(it, () => { VIEW.offers = Object.assign({}, HERO, { team: at[k] }); if (F1.Game.show) F1.Game.showcase(at[k], 0); carPic(scr, at[k]); }));
    },
    team(scr) {
      const list = q(scr.el, '.tm-list');
      list.replaceWith(words(scr, scr.items, (it, k) => { const t = D.TEAMS[k]; return `<i style="background:${Skin.team(t).ink}"></i>${esc(t.name)}`; }, 'teams'));
      scr.items.forEach((it, k) => onFocus(it, () => carPic(scr, k)));
    },
    driver(scr) {
      const t = D.TEAMS[F1.Game.flow.team || 0];
      q(scr.el, '.dr-list').replaceWith(words(scr, scr.items, (it, k) => { const d = t.drivers[k]; return `<b>${d[3]}</b><span><small>${esc(d[0])}</small>${esc(d[1])}</span>`; }, 'drivers'));
      carPic(scr, F1.Game.flow.team || 0);
    },
    track(scr) {
      const el = scr.el, wrap = q(el, '.trk'), rail = q(el, '.rail'), note = panel(scr, 'trackinfo');
      const DEF = F1.Tracks.DEFS.concat(F1.Tracks.REAL || []);
      const col = words(scr, scr.items, (it, k) => (DEF[k] ? esc(short(DEF[k].name)) : 'New circuit'), 'long');
      rail.remove(); el.appendChild(col); wheel(scr, col);
      el.insertBefore(h('h1', 'pg-t', 'Choose a circuit'), col);
      const map = h('div', 'bigmap', '<canvas></canvas><canvas></canvas><div class="lg"><span class="g1">Start</span><span class="g2">Sector</span><span class="g3">Overtake zone</span></div>');
      el.appendChild(map);
      const o = { w: 5, pad: 46, full: true, time: 3.2 };
      scr.items.forEach((it, k) => onFocus(it, () => {
        const id = DEF[k] ? DEF[k].id : 'gen-' + (F1.Game.flow.genSeed || 1);
        map.classList.toggle('gen', !DEF[k]);
        line(map.children[0], id, DEF[k] ? o : { w: 5, pad: 46 }); raf(() => { if (map.children[0]._draw) map.children[0]._draw(); light(map.children[1], id, o); });
        const name = html(wrap, '.trk-name'), meta = html(wrap, '.trk-meta'), st = qa(wrap, '.trk-stats > div').map(x => [html(x, 'b').replace('KM', 'km').replace('NO TIME', 'No time'), text(x, 'span')]);
        note.innerHTML = `<h2>${name}</h2><p class="ct">${meta}</p><p>${html(wrap, '.trk-blurb')}</p>${st.length ? facts(st) : ''}`;
        for (const s of qa(note, '.ct > span:not(.flg):not(.dot)')) s.textContent = calm(s.textContent);
      }));
      scr.nav = 'v'; turnArrows(scr);
    },
  });

  // ================= 8. settings and tables =================
  // Option rows: thin, the value between its chevrons with the trail under it. What a row means is told once, in the
  // bracket panel, for the row in focus (on a phone it stays under the row's name).
  function optRows(scr) {
    const note = panel(scr, 'help'), opts = qa(scr.el, '.opts');
    for (const x of qa(scr.el, '.opt.sec')) if (!x.children.length) x.textContent = calm(x.textContent);
    for (const it of scr.items) {
      const on = q(it.el, '.on'), sm = on && q(on, 'small'), name = on ? on.firstChild.textContent : '';
      onFocus(it, () => {
        const t = sm ? sm.innerHTML : ''; note.classList.toggle('none', !t);
        if (t) note.innerHTML = `<h2>${esc(name)}</h2><p>${t}</p>`;
      });
    }
    return { note, opts };
  }
  // the drawing of the group one is in, large
  // (it came in from the left, and its lights are still on the picture)
  function emblem(scr, id) {
    const s = h('div', 'emblem', `<i></i><i></i><i></i><svg class="oi" viewBox="12 0 52 64" aria-hidden="true">${(TILE[id] || TILE.settings).replace(/<path class="t"[^>]*>/, '')}</svg>`);
    scr.el.appendChild(s); return s;
  }
  // tables: the player's place, huge, beside the whole field
  const giant = (n, sub) => h('div', 'giant', `<b>${n}</b>${sub ? `<span>${sub}</span>` : ''}`);
  const mine = scr => { const r = q(scr.el, 'table.res tr.me .pos'); return r ? r.textContent.trim() : ''; };
  function sheet(scr, big, sub) {
    const wrap = q(scr.el, '.menu-wrap'), side = h('div', 'side'), n = big == null ? mine(scr) : big;
    scr.el.classList.add('sheet');
    if (n) side.appendChild(giant(/^\d+$/.test(n) ? 'P' + n : n, sub));
    for (const x of qa(wrap, '.debrief,.summary.champ')) side.appendChild(x);
    for (const x of qa(side, '.db-pb,.sm-t')) x.textContent = calm(x.textContent);
    for (const x of qa(side, '.db-tro > b')) x.innerHTML = icon('trophy');
    const pod = q(wrap, '.podium'); if (pod) { if (side.children.length) pod.remove(); else side.appendChild(pod); }
    wrap.insertBefore(side, q(wrap, '.res-scroll'));
    for (const x of qa(wrap, 'table.res th')) x.textContent = calm(x.textContent).replace('Pts', 'Points');
    for (const x of qa(wrap, 'table.res td:nth-child(2)')) { const t = x.lastChild; if (t && t.nodeType === 3) x.innerHTML = x.firstElementChild.outerHTML + who(t.data.trim()); }
    for (const x of qa(wrap, 'table.res .sw')) { const c = x.style.background; x.style.background = lift(c); }
  }
  // (Enzo MARCHETTI: the family name carries the weight, not the capitals; a name of capitals alone is a family name)
  const who = n => { const w = n.split(' '), k = w.findIndex(x => /^[^a-z]{2,}$/.test(x)); return k < 0 ? esc(n) : `<span class="fn">${esc(w.slice(0, k).join(' '))} </span><b>${esc(title(w.slice(k).join(' ')))}</b>`; };
  // a team's colour that is too dark for this ground is lifted until it shows
  function lift(c) {
    const m = /(\d+)\D+(\d+)\D+(\d+)/.exec(c); if (!m) return c;
    let v = [+m[1], +m[2], +m[3]]; const l = 0.2126 * v[0] + 0.7152 * v[1] + 0.0722 * v[2];
    if (l < 60) v = v.map(x => Math.round(x + (255 - x) * (60 - l) / 160 + 20)); return `rgb(${v.map(x => Math.min(255, x))})`;
  }
  Object.assign(screens, {
    setup(scr) {
      const btn = q(scr.el, '.btn.go');
      if (btn) btn.classList.add('start');
    },
    carsetup(scr) { q(scr.el, '.help').remove(); },
    settings(scr, c) {
      const T = scr.sections, bar = q(scr.el, '.tabrow'), TI = { audio: 'o-snd', display: 'o-dsp', aids: 'o-aid', controls: 'controls', graphics: 'o-gfx' };
      const s = h('div', 'sects', T.names.map((n, k) => `<span class="${k === T.at ? 'on' : ''}">${calm(n)}</span>`).join(''));
      Array.from(s.children).forEach((x, k) => x.addEventListener('click', ev => { ev.stopPropagation(); if (k !== T.at) T.set(k); }));
      bar.appendChild(s); emblem(scr, TI[T.ids[T.at]]);
      const wrap = q(scr.el, '.menu-wrap'); wrap.insertBefore(bar, q(wrap, '.opts'));
      foldButtons(scr);
    },
    gfxadv(scr) {
      const [a, b] = qa(scr.el, '.two .opts'), pre = a.firstElementChild, P = q(pre, '.adv-pre');
      while (b.firstChild) a.appendChild(b.firstChild); b.remove();
      const h1 = q(scr.el, '.h1'); pre.className = 'preset'; h1.appendChild(pre); pre.firstChild.textContent = 'Preset '; if (P) P.textContent = calm(P.textContent);
      emblem(scr, 'o-gfx'); foldButtons(scr);
    },
    controls(scr, c) {
      const g = q(scr.el, '.ctl-grid'), L = qa(g, '.crumbs');
      // a column each for driving, the general keys, and the pad with the wheel
      if (!c.compact) { const col = h('div'), from = L.find(x => /gamepad/i.test(x.textContent)); let n = from; while (n) { const nx = n.nextSibling; col.appendChild(n); n = nx; } g.appendChild(col); }
      for (const x of L) { x.className = 'ch'; x.textContent = calm(x.textContent); }
      foldButtons(scr);
    },
    keys(scr) { emblem(scr, 'keys'); foldButtons(scr); },
    wheel(scr) {
      for (const x of qa(scr.el, '.wh-l')) x.textContent = calm(x.textContent);
      const n = q(scr.el, '.wh-dev.none .wh-name'); if (n) { n.textContent = calm(n.textContent); emblem(scr, 'o-aid'); }
    },
    wheelmap(scr) { emblem(scr, 'o-aid'); },
    wheelcal(scr) { for (const x of qa(scr.el, '.wc-steps span')) x.textContent = calm(x.textContent); },
    profile(scr) {
      scr.el.classList.add('sheet'); foldButtons(scr);
      for (const x of qa(scr.el, 'table.res th')) x.textContent = calm(x.textContent);
      for (const x of qa(scr.el, 'table.res td')) if (x.textContent === '-') x.className = 'nil';
      for (const x of qa(scr.el, '.pf-tro > div')) x.insertAdjacentHTML('afterbegin', icon(x.classList.contains('got') ? 'trophy' : 'lock'));
    },
    pause(scr, c) {
      const el = scr.el, inf = q(el, '.pause-info');
      for (const it of scr.items) it.el.innerHTML = `<span data-label>${it.el.textContent}</span>`;
      const t = q(inf, '.sm-t'); t.textContent = calm(t.textContent); if (/^session$/i.test(t.textContent)) t.remove();
      for (const x of qa(inf, 'b')) x.textContent = x.textContent.replace(/^[A-Z]{3,}/, calm);
    },
    ttend(scr) {
      const wrap = q(scr.el, '.menu-wrap'), st = q(wrap, '.pf-stats'), best = st.children[2];
      scr.el.classList.add('sheet'); wrap.insertBefore(giant(html(best, 'b'), text(best, 'span')), st); best.remove(); foldButtons(scr);
    },
    results(scr, c) { sheet(scr); foldButtons(scr); },
    standings(scr, c) {
      const R = qa(scr.el, 'table.res tr'), me = q(scr.el, 'table.res tr.me'), num = x => +text(x, '.pts'), nm = x => x.children[1].textContent.trim();
      const gap = me && R[1] !== me ? num(R[1]) - num(me) : null;
      sheet(scr, null, me ? `${num(me)} points${gap ? `, ${gap} behind ${esc(nm(R[1]))}` : R[2] && gap == null ? `, ${num(me) - num(R[2])} ahead of ${esc(nm(R[2]))}` : ''}` : ''); foldButtons(scr);
      const m = q(scr.el, '.ch-tm'); if (m) m.textContent = m.textContent.split('/').map(x => title(x.trim())).join(', ').replace(' Points', ' points');
    },
    quali(scr, c) {
      const me = q(scr.el, 'table.res tr.me'), T = me ? me.children[3].textContent : '';
      sheet(scr, null, me ? (T === '-' ? 'No time' : `${T}${/^\+/.test(me.children[4].textContent) ? `, ${me.children[4].textContent} to the best` : ''}`) : ''); foldButtons(scr);
      for (const x of qa(scr.el, 'table.res td:last-child')) x.textContent = calm(x.textContent);
    },
    loading(scr, c) {
      const el = scr.el, t = qa(el, '.ld-session span');
      q(el, '.ld-session').innerHTML = `<b class="tag">${esc(title(t[0].textContent))}</b><span class="hd-n">${calm(t[1].textContent)}</span>`;
      const n = q(el, '.ld-country'); n.innerHTML = (F1.UI.FLAGS && F1.UI.FLAGS[text(n, '.flag')] ? `<span class="flg">${F1.UI.FLAGS[text(n, '.flag')]}</span>` : '') + esc(title(n.lastChild.textContent));
      for (const x of qa(el, '.ld-stats span')) x.textContent = x.textContent === 'KM' ? 'km' : calm(x.textContent);
      const d = q(el, '.ld-driver b'), w = d.textContent.split(' '); d.innerHTML = `${esc(w[0])} <em>${esc(title(w.slice(1).join(' ')))}</em>`;
      const m = q(el, '.ld-driver small'); m.textContent = m.textContent.split('/').map(x => title(x.trim())).join(', ');
      q(el, '.ld-tip .lbl').remove(); q(el, '.ld-tip').classList.add('bk');
    },
    gen(scr) {
      const el = scr.el; el.classList.add('sgen');
      for (const x of qa(el, '.li')) { const f = q(x, '.flag'); if (f) f.innerHTML = icon({ NEW: 'dice', KEEP: 'save', AI: 'wheel', GO: 'go' }[f.textContent] || 'right'); }
      for (const x of qa(el, '.li .sub,.li .nm,.gen-ai span')) tidy(x);
      tidy(q(el, '.gx-stage .country'), t => t.split('/').map(x => title(x.trim())).join(', '));
      new MutationObserver(() => { for (const x of qa(el, '.stats span')) x.textContent = calm(x.textContent); }).observe(q(el, '.stats'), { childList: true });
      for (const x of qa(el, '.li > .sub:last-child')) if (x.textContent) x.className = 'key';
    },
    genSaved(scr) {
      const el = scr.el; el.classList.add('sgen');
      const f = q(el, '.gx-empty .flag'); if (f) f.innerHTML = icon('dice');
      const sb = q(el, '.gx-empty .sub'); if (sb) sb.textContent = calm(sb.textContent);
      for (const x of qa(el, '.gx-card small')) x.textContent = x.textContent.split('/').map(v => calm(v.trim()).replace(/ km$/i, ' km')).join(', ');
      for (const [c, i] of [['.gx-tr', 'wheel'], ['.gx-rn', 'edit'], ['.gx-del', 'trash']]) { const b = q(el, c); if (b) b.innerHTML = `${icon(i)}<span data-label>${b.textContent}</span>`; }
    },
  });
  // the buttons that end a page stand in one row at its foot
  function foldButtons(scr) {
    const L = scr.items.map(i => i.el).filter(e => e.classList.contains('btn')); if (!L.length) return;
    const bar = h('div', 'acts'), wrap = q(scr.el, '.menu-wrap'), old = q(wrap, '.res-actions'); wrap.insertBefore(bar, doc.body.classList.contains('compact') ? q(wrap, '.res-scroll') : null); L.forEach(e => bar.appendChild(e)); if (old) old.remove();
    // left and right move along them, whatever the page's own direction is
    const K = scr.onKey; scr.onKey = c => {
      const u = F1.UI.UI, k = u.focus, n = L.indexOf(u.items[k] && u.items[k].el), d = c === 'ArrowRight' || c === 'KeyD' ? 1 : c === 'ArrowLeft' || c === 'KeyA' ? -1 : 0;
      if (d && n >= 0 && L[n + d]) { F1.UI.setFocus(u.items.findIndex(i => i.el === L[n + d])); return true; }
      return K ? K(c) : false;
    };
    return bar;
  }
  parts.raceinfo = (e, d) => {
    const map = q(e, '.wk-trk canvas');
    if (map) { const cv = h('canvas', 'wk-line'); map.replaceWith(cv); line(cv, d.track.id, { w: 4, pad: 8 }); }
    const c = q(e, '.wk-ct > span:last-child'); if (c) c.textContent = title(c.textContent);
    const n = q(e, '.wk-drv .dn'); if (n && n.childNodes[1]) n.childNodes[1].textContent = title(n.childNodes[1].textContent);
    for (const b of qa(e, '.wk-grid b')) b.textContent = upper(b.textContent);
  };

  // ================= 9. the HUD =================
  // Low centre: a dial for the battery, the gear, a dial for the speed with the revs round it, the shift lights over
  // them. Top left the order, top right the clock, low left the map, low right the car. (1 unit: 1 px at 1080p)
  const FONT = '"Streak Sans", sans-serif', RED = '#ff5d50', GREEN = '#2fd07a', BLUE = '#4b9dff', YEL = '#ffd21f';
  const DW = 560, DH = 152, LX = 76, RX = DW - 76, CY = 76, RB = 72, RA = 58, A0 = Math.PI * 0.78, A1 = Math.PI * 2.22;
  const HEAT = [[84, 150, 255], [110, 205, 225], [47, 208, 122], [255, 190, 40], [255, 78, 64]];
  let e = null, rows = [], dg = null, cg = null, body = null, scale = 1, red0 = 0, mapSize = 0;
  const S = () => F1.HUD.set;
  const pct = v => Math.round(v * 100);
  function dialBody(red) {
    const d = Math.min(2, G.devicePixelRatio || 1) * scale * zoom; body = doc.createElement('canvas'); body.width = Math.ceil(DW * d); body.height = Math.ceil(DH * d); red0 = red;
    const g = body.getContext('2d'); g.scale(d, d);
    g.fillStyle = '#0c0508'; g.beginPath(); g.arc(LX, CY, RB, 0, 7); g.moveTo(RX + RB, CY); g.arc(RX, CY, RB, 0, 7); g.roundRect(LX, 16, RX - LX, DH - 24, 14); g.fill();
    g.lineWidth = 8; g.strokeStyle = '#3f3037';
    for (const x of [LX, RX]) { g.beginPath(); g.arc(x, CY, RA, A0, A1); g.stroke(); }
    const a = A0 + (A1 - A0) * red / 13000; g.strokeStyle = '#8c1f2c'; g.beginPath(); g.arc(RX, CY, RA, a, A1); g.stroke();
    g.fillStyle = '#3f3037'; for (let k = 0; k < 15; k++) g.fillRect(DW / 2 + (k - 7) * 16.5 - 6.5, 29, 13, 7);
    g.fillRect(200, 56, 9, 72); g.fillRect(DW - 209, 56, 9, 72);
  }
  // (a ring is a trail too: faint where it starts, full at its head)
  function trail(g, x, span, c) {
    if (!g.createConicGradient || span < 0.05) return `rgb(${c})`;
    const q = g.createConicGradient(A0, x, CY), v = span / (Math.PI * 2); q.addColorStop(0, `rgba(${c},.3)`); q.addColorStop(v * 0.8, `rgba(${c},1)`); q.addColorStop(Math.min(1, v + 0.02), `rgba(${c},1)`);
    return q;
  }
  function dials(m) {
    const g = dg, s = A1 - A0; if (m.rpmRed !== red0) dialBody(m.rpmRed);
    g.clearRect(0, 0, DW, DH); g.globalAlpha = 0.9; g.drawImage(body, 0, 0, DW, DH); g.globalAlpha = 1; g.lineWidth = 8; g.lineCap = 'butt';
    const soc = m.soc == null ? 0 : m.soc;
    if (soc > 0.005) { const a = A0 + s * soc; g.strokeStyle = trail(g, LX, s * soc, m.deploying ? '75,157,255' : m.harvesting ? '47,208,122' : '255,255,255'); g.beginPath(); g.arc(LX, CY, RA, A0, a); g.stroke(); }
    const r = Math.min(1, m.rpm / m.rpmMax), a = A0 + s * r;
    g.strokeStyle = trail(g, RX, s * r, m.rpm > m.rpmTop ? '75,157,255' : m.rpm > m.rpmRed ? '255,93,80' : '255,255,255'); g.beginPath(); g.arc(RX, CY, RA, A0, a); g.stroke();
    if (r > 0.02) { g.lineWidth = 16; g.strokeStyle = '#fff'; g.beginPath(); g.arc(RX, CY, RA, a - 0.035, a + 0.012); g.stroke(); }
    for (let k = 0; k < 15; k++) { if (!m.blink && k >= m.lit) break; g.fillStyle = m.blink ? BLUE : k < 5 ? GREEN : k < 10 ? RED : BLUE; g.fillRect(DW / 2 + (k - 7) * 16.5 - 6.5, 29, 13, 7); }
    g.fillStyle = RED; g.fillRect(200, 128 - 72 * m.brk, 9, 72 * m.brk); g.fillStyle = GREEN; g.fillRect(DW - 209, 128 - 72 * m.thr, 9, 72 * m.thr);
  }
  // the car from above: each tyre in the colour of its heat, emptied from the top as it wears; what is broken in red
  function plan(m) {
    const g = cg, P = m.damage.parts, C = 46; g.clearRect(0, 0, 92, 150);
    const part = (k, f) => { const v = Array.isArray(k) ? Math.max(...k.map(x => P[x] || 0)) : P[k] || 0; g.fillStyle = v > 0.08 ? `rgb(${Math.round(190 + 65 * v)},${Math.round(130 - 60 * v)},${Math.round(120 - 60 * v)})` : '#8d7b82'; f(); };
    const poly = L => { g.beginPath(); L.forEach((p, k) => (k ? g.lineTo(p[0], p[1]) : g.moveTo(p[0], p[1]))); g.closePath(); g.fill(); };
    part('fwL', () => poly([[C - 2, 8], [C - 34, 14], [C - 34, 21], [C - 2, 17]])); part('fwR', () => poly([[C + 2, 8], [C + 34, 14], [C + 34, 21], [C + 2, 17]]));
    part('nose', () => poly([[C - 4, 20], [C + 4, 20], [C + 7, 52], [C - 7, 52]]));
    part('podL', () => poly([[C - 9, 56], [C - 19, 64], [C - 18, 92], [C - 9, 108]])); part('podR', () => poly([[C + 9, 56], [C + 19, 64], [C + 18, 92], [C + 9, 108]]));
    part(['floor', 'gbox'], () => poly([[C - 7, 55], [C + 7, 55], [C + 6, 126], [C - 6, 126]])); part('rw', () => g.fillRect(C - 24, 133, 48, 9));
    const at = [[5, 28, 17], [70, 28, 17], [2, 96, 21], [69, 96, 21]];
    m.tyre.wheels.forEach((w, k) => {
      const [x, y, W] = at[k], H = 34, c = HEAT[w.state + 2], wear = Math.max(0, Math.min(1, w.wear)) * H;
      if (w.off) { g.strokeStyle = RED; g.lineWidth = 2; g.setLineDash([4, 3]); g.strokeRect(x + 1, y + 1, W - 2, H - 2); g.setLineDash([]); return; }
      g.fillStyle = '#4a383f'; g.fillRect(x, y, W, H); g.fillStyle = `rgb(${c})`; g.fillRect(x, y + wear, W, H - wear);
      if (w.puncture) { g.strokeStyle = '#fff'; g.lineWidth = 3; g.beginPath(); g.moveTo(x + 2, y + 4); g.lineTo(x + W - 2, y + H - 4); g.moveTo(x + W - 2, y + 4); g.lineTo(x + 2, y + H - 4); g.stroke(); }
    });
  }
  const ring = id => `<i class="ty c-${id}">${id}</i>`;
  const session = m => { const r = m.race; return m.tt ? 'Time trial' : r.practice ? 'Practice' : r.quali != null ? 'Qualifying' : 'Race'; };
  // the canvases, for the screen's own pixels: the window's size and the player's HUD size (a zoom on #hud) both count
  let zoom = 1;
  const zoomNow = () => parseFloat(doc.documentElement.style.getPropertyValue('--hud-k')) || 1;
  function board(cv, w, hh) { const g = F1.HUD.canvas(cv, w * zoom, hh * zoom); cv.style.width = w + 'px'; cv.style.height = hh + 'px'; return g; }
  function size(m) {
    const k = parseFloat(getComputedStyle(e.box).fontSize) / 16, u = m.touch ? 0.62 : 1; zoom = zoomNow(); scale = k * u;
    e.dash.style.setProperty('--u', u);
    dg = board(e.dial, DW * scale, DH * scale); dg.scale(scale * zoom, scale * zoom); dialBody(m.rpmRed);
    cg = board(e.plan, 92 * k, 150 * k); cg.scale(k * zoom, k * zoom);
    mapSize = Math.round(232 * k); board(e.map, mapSize, mapSize);
  }
  const HUD = {
    build(box, m) {
      box.innerHTML = `
        <div class="h-tl"><div class="h-head"><span class="h-pos"><b data-k="pos"></b><small data-k="cars"></small></span><span class="h-lap"><small data-k="ses"></small><span><b data-k="lap"></b><small data-k="laps"></small></span></span></div><div class="h-tower"></div></div>
        <div class="h-tr"><div class="h-sec"><i></i><i></i><i></i></div><b class="h-cur" data-k="cur"></b><div class="h-t"><span>Last</span><b data-k="last"></b></div><div class="h-t"><span>Best</span><b data-k="best"></b></div><div class="h-delta" data-k="delta"></div></div>
        <div class="h-fines"><span class="chip warn" data-k="warn"></span><span class="chip red" data-k="pen"></span></div>
        <div class="h-top"><div class="h-flag" data-k="flag"></div><div class="h-lights"><i></i><i></i><i></i><i></i><i></i></div><div class="h-msgs"></div></div>
        <div class="h-big"><b data-k="big"></b></div>
        <canvas class="h-map"></canvas>
        <div class="h-br"><div class="h-win">${icon('wrench')}<span><b>Pit window open</b><span data-k="fit"></span></span></div>
          <div class="h-car"><div><div class="h-ty" data-k="ty"></div><div class="h-t"><span>Wear</span><b data-k="wear"></b></div><div class="h-t"><span>Tyres</span><b data-k="temp"></b></div><div class="h-t"><span>Fuel</span><b data-k="fuel"></b></div></div><canvas></canvas><div class="h-dmg" data-k="dmg"></div></div></div>
        <div class="h-pit"><div class="hp-a" data-k="advice"></div><div class="hp-r"></div><div class="hp-h" data-k="pithint"></div></div>
        <div class="h-dash"><div class="h-tells"><span class="chip c-x">X-mode</span><span class="chip c-ov">Overtake</span><span class="chip c-lim">Pit limiter</span><span class="chip c-box">Box this lap</span><span class="chip c-man">Manual</span></div>
          <div class="h-ms"><i class="dz"></i><i class="out"></i><i class="raw"></i><span data-k="ms"></span></div>
          <div class="h-dial"><canvas></canvas><span class="h-bat"><b data-k="soc"></b><small>%</small></span><span class="h-mode" data-k="mode"></span><b class="h-gear" data-k="gear"></b><b class="h-spd" data-k="speed"></b><span class="h-unit" data-k="unit"></span></div></div>
        <div class="h-spot l"></div><div class="h-spot r"></div><div class="h-hints"></div>`;
      const g = s => box.querySelector(s);
      e = { box, tl: g('.h-tl'), tower: g('.h-tower'), sec: qa(box, '.h-sec i'), tr: g('.h-tr'), lights: g('.h-lights'), lamp: qa(box, '.h-lights i'), msgs: g('.h-msgs'), big: g('.h-big'), map: g('.h-map'), win: g('.h-win'), car: g('.h-car'), plan: g('.h-car canvas'), pit: g('.h-pit'), pitRow: g('.hp-r'), dash: g('.h-dash'), dial: g('.h-dial canvas'), ms: g('.h-ms'), dz: g('.h-ms .dz'), out: g('.h-ms .out'), raw: g('.h-ms .raw'), x: g('.c-x'), ot: g('.c-ov'), lim: g('.c-lim'), bx: g('.c-box'), man: g('.c-man'), spotL: g('.h-spot.l'), spotR: g('.h-spot.r'), hints: g('.h-hints'), t: {} };
      for (const x of box.querySelectorAll('[data-k]')) e.t[x.dataset.k] = x;
      size(m); e.onsize = () => { if (e) size(F1.HUD.model); }; addEventListener('resize', e.onsize);
    },
    setup(m) {
      const s = S(); e.tower.textContent = ''; rows = [];
      for (let k = 0; k < (m.tt ? 0 : m.cars); k++) { const r = h('div', 'tw', '<b></b><i></i><span></span><em></em><u></u>'); e.tower.appendChild(r); rows.push({ el: r, c: r.children, key: '' }); }
      e.box.className = (m.touch ? 'touch' : '') + (m.tt ? ' tt' : '') + (m.sim ? ' sim' : ' arcade');
      s.text(e.t.cars, '/' + m.cars); s.text(e.t.laps, m.tt ? '' : '/' + m.laps); s.text(e.t.ses, m.tt ? 'Time trial' : session(m)); s.text(e.t.unit, m.units === 'MPH' ? 'mph' : 'km/h');
      e.msgs.textContent = ''; e.big.classList.remove('on'); s.on(e.man, 'on', m.manual);
      e.hints.innerHTML = m.hints.map(([k, w]) => `<div><span>${k.split(' ').map(x => (x === '/' ? '/' : `<span class="key">${x}</span>`)).join('')}</span>${upper(w)}</div>`).join('');
      size(m);
    },
    update(m) {
      const { text: T, on, style, cls } = S(), t = e.t;
      T(t.speed, m.speed); T(t.gear, m.gear); T(t.pos, 'P' + m.pos); T(t.lap, (m.tt ? 'Lap ' : 'Lap ') + m.lap);
      T(t.cur, U.fmtTime(m.time.cur)); T(t.last, U.fmtTime(m.time.last)); T(t.best, U.fmtTime(m.time.best));
      const dl = m.time.delta; T(t.delta, dl == null ? '' : U.fmtGap(dl)); on(t.delta, 'on', dl != null); on(t.delta, 'up', dl > 0);
      for (let k = 0; k < 3; k++) cls(e.sec[k], m.sectors[k] || '');
      on(e.x, 'on', m.xmode); on(e.ot, 'on', m.overtake); on(e.ot, 'use', m.overtakeOn); on(e.lim, 'on', m.limiter); on(e.bx, 'on', m.boxing);
      on(e.lights, 'on', m.lights.show); if (m.lights.show) e.lamp.forEach((x, k) => on(x, 'on', k < m.lights.on));
      style(e.spotL, 'opacity', m.spot.l.toFixed(2)); style(e.spotR, 'opacity', m.spot.r.toFixed(2)); on(e.spotL, 'near', m.spot.l > 0.75); on(e.spotR, 'near', m.spot.r > 0.75);
      on(e.hints, 'on', m.hintsOn && !m.touch);
      if (m.fast) dials(m);
      if (m.slow) {
        if (zoomNow() !== zoom) size(m);
        T(t.soc, m.soc == null ? '' : pct(m.soc)); T(t.mode, m.harvLimit ? 'Limit' : m.ersMode === 1 ? 'Hotlap' : m.ersMode === 2 ? 'Charge' : 'Battery'); on(t.mode, 'set', m.harvLimit || m.ersMode);
        T(t.flag, m.flag.text); cls(t.flag, 'h-flag ' + m.flag.kind);
        on(e.win, 'on', m.pitOpen && !m.pitMenu); if (m.pitTyre) S().html(t.fit, 'Fit ' + ring(m.pitTyre) + F1.Car.COMPOUNDS[m.pitTyre].name.toLowerCase());
        T(t.warn, m.warnings ? m.warnings + (m.warnings > 1 ? ' warnings' : ' warning') : ''); T(t.pen, m.penalty ? '+' + m.penalty + ' s penalty' : '');
        if (m.sim) {
          const y = m.tyre, d = m.damage, worst = pct(y.wear);
          S().html(t.ty, ring(y.id) + `<span>${calm(y.name)}<small>${y.note ? calm(y.note) : y.laps + (y.laps === 1 ? ' lap' : ' laps')}</small></span>`);
          T(t.wear, worst + '%'); on(t.wear, 'bad', worst > 70); T(t.temp, Math.round(y.temp) + ' °C'); on(t.temp, 'bad', y.temp > y.best + 25); T(t.fuel, m.fuel.toFixed(1) + ' kg');
          T(t.dmg, d.any ? d.list.slice(0, 2).map(calm).join(', ') : ''); on(t.dmg, 'on', d.any);
          plan(m);
        }
      }
      if (m.tower.fresh) {
        let gap = false;
        for (let k = 0; k < m.tower.n; k++) {
          const r = rows[k], c = m.tower.rows[k]; if (!r) break;
          style(r.el, 'display', c.shown ? '' : 'none'); on(r.el, 'cut', c.shown && gap); gap = !c.shown;
          if (r.key === c.key) continue; r.key = c.key;
          r.c[0].textContent = c.pos; r.c[1].style.background = Skin.team(c.team).ink; r.c[2].textContent = c.code; r.c[3].textContent = c.out ? 'OUT' : c.kind === 'lead' ? calm(c.gap) : c.gap; r.c[4].textContent = m.sim ? c.tyre : ''; r.c[4].className = 'c-' + c.tyre;
          for (const [n, v] of [['me', c.me], ['fl', c.fastest], ['out', c.out], ['pit', c.pit]]) r.el.classList.toggle(n, !!v);
        }
      }
    },
    message(o) {
      const d = h('div', 'msg ' + (o.kind || ''), `<b>${o.text}</b>${o.sub ? `<span>${o.sub.includes('SETTINGS >') ? o.sub.replace('>', ',') : o.sub}</span>` : ''}`);
      for (const x of qa(d, 'b,span')) x.textContent = calm(x.textContent);
      e.msgs.insertBefore(d, e.msgs.firstChild); while (e.msgs.children.length > 3) e.msgs.lastChild.remove();
      setTimeout(() => { d.classList.add('out'); setTimeout(() => d.remove(), 250); }, o.dur * 1000);
    },
    big(txt, color) {
      const b = e.t.big; b.textContent = txt; b.style.color = color || '#fff'; e.big.classList.add('on'); clearTimeout(e.bigT); e.bigT = setTimeout(() => { if (e) e.big.classList.remove('on'); }, 1300);
      if (!Skin.still() && b.animate) b.animate([{ transform: 'translateX(6%) scaleX(1.25)' }, { transform: 'none' }], { duration: 260, easing: 'cubic-bezier(.16,.8,.3,1)' });
    },
    map(m, draw) { if (!m.touch) draw(e.map, mapSize, def.draw.minimap); },
    pit(o) {
      e.pit.classList.toggle('on', !!o); if (!o) return;
      const s = S(); s.html(e.t.advice, o.advice); s.text(e.t.pithint, o.hint);
      s.html(e.pitRow, o.tyres.map(c => `<div data-c="${c}" class="${c === o.sel ? 'sel' : ''}">${ring(c)}<b>${calm(F1.Car.COMPOUNDS[c].name)}</b></div>`).join(''));
    },
    mouse(o) {
      e.ms.classList.toggle('on', !!o); if (!o) return;
      const s = S(); s.style(e.dz, 'width', (o.dead * 100).toFixed(1) + '%'); s.style(e.raw, 'left', (50 + o.raw * 50).toFixed(1) + '%');
      s.style(e.out, 'left', (o.out < 0 ? 50 + o.out * 50 : 50).toFixed(1) + '%'); s.style(e.out, 'width', (Math.abs(o.out) * 50).toFixed(1) + '%'); s.text(e.t.ms, o.locked ? 'Mouse steering' : 'Mouse steering, cursor free');
    },
    remove() { if (e) { removeEventListener('resize', e.onsize); clearTimeout(e.bigT); } e = null; rows = []; dg = cg = null; },
  };

  // ================= the skin =================
  const def = {
    id: 'streak', name: 'Streak', screens, parts,
    mount() {
      U = F1.U; D = F1.Data;
      picture('trails.webp');
      whip = h('div'); whip.id = 'sk-whip'; const s = doc.getElementById('screens'); s.parentNode.insertBefore(whip, s);
    },
    unmount() { if (whip) whip.remove(); whip = room = hot = null; if (eyes) eyes.disconnect(); if (lap) { lap(); lap = null; } },
    bg: {
      mount(host) { room = h('div', 'sb-room'); hot = h('div', 'sb-hot'); host.appendChild(room); host.appendChild(hot); host.appendChild(h('div', 'sb-load')); },
      unmount() { room = hot = null; },
      screen(name) { if (name !== seen) { if (seen != null) drag(); seen = name; } },
    },
    showroom: name => VIEW[name] || null,
    draw: {
      trackmap: { edge: null, s1: '#fff', s2: '#fff', s3: '#fff', mono: '#fff', overtake: 'rgba(255,255,255,.6)', start: '#fff', num: '#cbbec2', font: '600 13px "Streak Sans", sans-serif' },
      thumb: { line: '#fff', start: '#ff2d4a' },
      minimap: { pad: 14, edge: 'rgba(12,5,8,.82)', edgeW: 11, line: '#fff', lineW: 3.5, start: '#fff', startL: 13, me: '#ff2d4a', meEdge: '#fff', meW: 2.5, meR: 6, carEdge: 'rgba(12,5,8,.9)', carW: 1.5, carR: 4 },
    },
    hud: HUD,
  };
  def.draw.loadmap = {
    sectors: ['#fff', '#fff', '#fff'], overtake: '#ff2d4a', overtakeFill: 'rgba(255,45,74,.5)', pit: '#a5969b', pitEdge: 'rgba(12,5,8,.9)', ground: ['#0c0508', '#0c0508'], veil: ['rgba(12,5,8,0)', 'rgba(12,5,8,0)'],
    grid: '255,120,140', glow: '255,70,95', shadow: 'rgba(0,0,0,.5)', pillar: 'rgba(255,140,155,.14)', edge: '#0c0508', road: '#4a383f', arrow: 'rgba(255,255,255,.85)', ink: '#fff', dim: '#a5969b', key: '#cbbec2', note: '#cbbec2', slow: '#fff',
    label: 'rgba(12,5,8,.88)', badge: 'rgba(12,5,8,.9)', leader: 'rgba(255,255,255,.35)', panel: 'rgba(12,5,8,0)', panelTop: 'rgba(255,255,255,0)', font: '"Streak Sans", sans-serif', showKey: false, showStrip: false,
    area: (w, hh, phone) => (phone ? [0, hh * 0.3, w, hh * 0.5] : [w * 0.36, hh * 0.06, w * 0.62, hh * 0.74]),
  };
  Skin.streak = { def, screens, q, qa, html, text, calm, panel, words, onFocus, pickable, facts, circuit, line, light, peek, carPic, short, trackName, MARK };
  Skin.register(def);
})(window);
