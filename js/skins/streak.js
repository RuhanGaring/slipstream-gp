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
  const calm = s => (/[a-z]/.test(s) ? s : upper(s.toLowerCase().replace(/\b(ai|abs|hud|fov|f1|drs|hdr|agx|fxaa|gp|q[123])\b/g, x => (x === 'agx' ? 'AgX' : x.toUpperCase())).replace(/ [lr](?= |$)/g, x => x.toUpperCase())));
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
  let whip = null, room = null, hot = null, seen = null, drawn = null, at = 0; // (drawn: the lap on the loading screen, at: how far the race has loaded)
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
  // The car: a photograph taken in the game's own showroom from low ahead (assets/ui/streak/car_*.webp, its reflection
  // and its shade in it), so it stands in the room at once, on every device, and costs nothing while it stands.
  const pic = team => `${PIC}car_${D.TEAMS[team].id}.webp`;
  function carPic(scr, team) {
    let i = q(scr.el, '.carpic'); const src = pic(team), first = !i;
    if (first) { i = h('img', 'carpic'); i.alt = ''; scr.el.insertBefore(i, scr.el.firstChild); }
    if (i.getAttribute('src') === src) return i;
    i.src = src;
    // (another car drives in out of the trails)
    if (!first && i.animate && !Skin.still()) { i.getAnimations().forEach(a => a.cancel()); i.animate([{ transform: 'translateX(5%)', opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: 220, easing: 'cubic-bezier(.16,.8,.3,1)' }); }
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
    opt(e, d) {
      e.classList.toggle('fine', d.fine); e._opt = d;
      // (a long value is set narrow, on one line)
      const v = q(e, '.v'); if (!v) return; const fit = () => v.classList.toggle('lg', v.textContent.length > 18); fit(); new MutationObserver(fit).observe(v, { childList: true, characterData: true, subtree: true });
    },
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
      scr.items.forEach((it, k) => onFocus(it, () => { carPic(scr, at[k]); }));
    },
    team(scr) {
      const list = q(scr.el, '.tm-list');
      list.replaceWith(words(scr, scr.items, (it, k) => { const t = D.TEAMS[k]; return `<i style="background:${Skin.team(t).ink}"></i>${esc(t.name)}`; }, 'teams'));
      scr.items.forEach((it, k) => onFocus(it, () => carPic(scr, k)));
      D.TEAMS.forEach((t, k) => { new Image().src = pic(k); });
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
    const note = panel(scr, 'help'), opts = qa(scr.el, '.opts'); let told = null; // (at a button or the row of groups: the last drawing, or the group's own)
    for (const x of qa(scr.el, '.opt.sec')) if (!x.children.length) x.textContent = calm(x.textContent);
    for (const it of scr.items) {
      const on = q(it.el, '.on'), sm = on && q(on, 'small'), name = on ? on.firstChild.textContent : '';
      onFocus(it, () => {
        const t = sm ? sm.innerHTML : ''; note.classList.toggle('none', !t); scr.el.classList.toggle('tell', !!t);
        if (t) note.innerHTML = `<h2>${esc(name)}</h2><p>${t}</p>`;
        if (scr.fig) { const d = it.el._opt; if (d && FIGS[d.label]) told = d; scr.fig(d && !it.tabrow ? d : it.el.classList.contains('start') ? null : told || lead(scr)); }
      });
    }
    return { note, opts };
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
  // ================= 8b. what a row does, shown =================
  // Beside the rows stands one large drawing of what the row in focus changes, in its present setting: drawn from the
  // game's own values and the car's own photographs. A row that has nothing to show leaves the trails alone there.
  const DIM = '#75646a', SOFT = '#cbbec2', ROSE = '#ff2d4a', FACE = '"Streak Sans", sans-serif';
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v)), mix = (a, b, t) => a + (b - a) * t;
  let again = null; // (draws the figure on the page again: a photograph has come)
  const SNAP = {};
  function snap(angle) {
    const src = Skin.car((F1.Game.flow && F1.Game.flow.team) || 0, angle);
    if (!SNAP[src]) { const i = SNAP[src] = new Image(); i.onload = () => { if (again) again(); }; i.src = src; }
    return SNAP[src].naturalWidth ? SNAP[src] : null;
  }
  const path = (g, L, c, w, dash) => { g.beginPath(); L.forEach((p, k) => (k ? g.lineTo(p[0], p[1]) : g.moveTo(p[0], p[1]))); g.strokeStyle = c; g.lineWidth = w; g.setLineDash(dash || []); g.stroke(); g.setLineDash([]); };
  function word(g, s, x, y, px, o = {}) { g.font = `${o.w || 700} ${Math.max(12, px)}px ${FACE}`; g.fontStretch = o.wide ? 'expanded' : 'normal'; g.textAlign = o.at || 'left'; g.textBaseline = 'alphabetic'; g.fillStyle = o.c || '#fff'; g.fillText(s, x, y); g.fontStretch = 'normal'; }
  // a line of light from nothing to white at its head
  function glow(g, L, w, hot) {
    const n = L.length - 1;
    for (let k = 0; k < n; k++) { const v = (k + 1) / n; path(g, [L[k], L[k + 1]], hot === false ? `rgba(255,255,255,${(v * 0.95).toFixed(3)})` : `rgba(255,${Math.round(45 + 200 * v * v * v)},${Math.round(74 + 178 * v * v * v)},${v.toFixed(3)})`, w); }
  }
  // the edges of a picture run out into the room: no frame
  function melt(g, w, hh, x = 0.12, y = 0.12) {
    g.globalCompositeOperation = 'destination-in';
    for (const [a, b, m] of [[w, 0, x], [0, hh, y]]) { const q = g.createLinearGradient(0, 0, a, b); q.addColorStop(0, 'transparent'); q.addColorStop(m, '#000'); q.addColorStop(1 - m, '#000'); q.addColorStop(1, 'transparent'); g.fillStyle = q; g.fillRect(0, 0, w, hh); }
    g.globalCompositeOperation = 'source-over';
  }
  const noise = s => () => ((s = (s * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);

  // the car from above, nose up, in a box of 92 by 150: col(part) gives each part's colour, tyre(k, x, y, w, h) draws one
  const TOP = [['fwL', [[44, 8], [12, 14], [12, 21], [44, 17]]], ['fwR', [[48, 8], [80, 14], [80, 21], [48, 17]]], ['nose', [[42, 20], [50, 20], [53, 52], [39, 52]]], ['podL', [[37, 56], [27, 64], [28, 92], [37, 108]]], ['podR', [[55, 56], [65, 64], [64, 92], [55, 108]]], ['floor', [[39, 55], [53, 55], [52, 126], [40, 126]]], ['rw', [[22, 133], [70, 133], [70, 142], [22, 142]]]];
  const TYRES = [[5, 28, 17, 34], [70, 28, 17, 34], [2, 96, 21, 34], [69, 96, 21, 34]];
  function carTop(g, col, tyre) {
    for (const [k, L] of TOP) { g.fillStyle = col(k); g.beginPath(); L.forEach((p, n) => (n ? g.lineTo(p[0], p[1]) : g.moveTo(p[0], p[1]))); g.closePath(); g.fill(); }
    TYRES.forEach((t, k) => tyre(k, ...t));
  }
  // the same, lying nose to the right, `len` px long, its middle at x, y
  function lying(g, x, y, len, col, tyre) { g.save(); g.translate(x, y); g.rotate(Math.PI / 2); g.scale(len / 150, len / 150); g.translate(-46, -75); carTop(g, typeof col === 'string' ? () => col : col, tyre || ((k, a, b, c, d) => { g.fillStyle = typeof col === 'string' ? col : DIM; g.fillRect(a, b, c, d); })); g.restore(); }

  // the car from the side, to scale: s px to the metre, its middle at x0, the road at y. (238 px to the metre in the photograph)
  function sideCar(g, x0, y, s) { const i = snap('side'), k = s / 238; if (i) { g.imageSmoothingQuality = 'high'; g.drawImage(i, x0 - 675 * k, y - 285 * k, i.naturalWidth * k, i.naturalHeight * k); } }
  const EYE = { chase: [-5.65, 1.4, 42], far: [-9.5, 2.9, 56], tcam: [-0.1, 1.16, 50], cockpit: [0.2, 0.84, 60], helmet: [0.12, 0.92, 60], tv: [-9.6, 3.4, 16] };
  function camera(g, w, hh, mode, zoom, off) {
    const wide = mode === 'chase' || mode === 'far' || mode === 'tv', s = wide ? Math.min(w / (mode === 'chase' ? 10.6 : 14.4), hh / 4.6) : Math.min(w / 6.4, hh / 3.4), y = hh * 0.82, x0 = wide ? w - 3 * s : w * 0.46;
    let [cx, cy, fov] = EYE[mode] || EYE.chase; if (wide && mode !== 'tv') { cx /= zoom; cy /= Math.sqrt(zoom); } else fov /= zoom;
    const at = (X, Y) => [x0 + X * s, y - Y * s], p = at(cx + (off ? off[0] : 0), cy + (off ? off[1] : 0)), look = wide ? at(mode === 'tv' ? 0 : 3.5, mode === 'tv' ? 0.5 : 0.85) : at(8, cy - 0.55), a = Math.atan2(look[1] - p[1], look[0] - p[0]), f = fov * Math.PI / 360 * 0.62, R = wide ? w * 0.86 : w * 0.62;
    const q = g.createRadialGradient(p[0], p[1], 0, p[0], p[1], R); q.addColorStop(0, 'rgba(255,45,74,.62)'); q.addColorStop(0.5, 'rgba(217,24,58,.24)'); q.addColorStop(1, 'rgba(217,24,58,0)');
    g.fillStyle = q; g.beginPath(); g.moveTo(p[0], p[1]); g.arc(p[0], p[1], R, a - f, a + f); g.closePath(); g.fill();
    path(g, [[0, y], [w, y]], '#4a383f', 2); sideCar(g, x0, y, s);
    for (const b of [a - f, a + f]) { const e = g.createLinearGradient(p[0], p[1], p[0] + Math.cos(b) * R, p[1] + Math.sin(b) * R); e.addColorStop(0, '#fff'); e.addColorStop(1, 'rgba(255,255,255,0)'); path(g, [p, [p[0] + Math.cos(b) * R, p[1] + Math.sin(b) * R]], e, 2.5); }
    if (off) { const o = at(cx, cy); path(g, [o, p], '#fff', 2, [4, 4]); g.beginPath(); g.arc(o[0], o[1], 7, 0, 7); g.lineWidth = 2; g.strokeStyle = '#fff'; g.stroke(); }
    if (wide) { g.save(); g.translate(p[0], p[1]); g.rotate(a); g.fillStyle = '#fff'; g.fillRect(-46, -15, 34, 30); g.beginPath(); g.moveTo(-12, -5); g.lineTo(2, -12); g.lineTo(2, 12); g.lineTo(-12, 5); g.fill(); g.restore(); }
    else { g.beginPath(); g.arc(p[0], p[1], 11, 0, 7); g.fillStyle = '#fff'; g.fill(); g.beginPath(); g.arc(p[0], p[1], 5, 0, 7); g.fillStyle = ROSE; g.fill(); }
  }

  // the race's screen, small: which piece of the HUD a row means
  function screenOf(g, w, hh, what, k = 1) {
    const W = Math.min(w, hh * 16 / 9), H = W * 9 / 16, X = (w - W) / 2, Y = (hh - H) / 2, q = W / 1920, B = (x, y, a, b, on) => { g.fillStyle = on ? 'rgba(255,255,255,.92)' : 'rgba(150,128,136,.42)'; g.fillRect(X + x * q, Y + y * q, a * q, b * q); };
    g.fillStyle = '#171013'; g.fillRect(X, Y, W, H); g.save(); g.beginPath(); g.rect(X, Y, W, H); g.clip();
    g.fillStyle = '#2a1d22'; g.beginPath(); g.moveTo(X + W * 0.47, Y + H * 0.42); g.lineTo(X + W * 0.53, Y + H * 0.42); g.lineTo(X + W * 1.05, Y + H); g.lineTo(X - W * 0.05, Y + H); g.fill();
    const c = snap('rear34'), all = what === 'size'; if (c) { const cw = W * 0.28; g.globalAlpha = 0.9; g.drawImage(c, X + W * 0.36, Y + H * 0.5, cw, cw * c.naturalHeight / c.naturalWidth); g.globalAlpha = 1; }
    if (what === 'tags' || what === 'notags') { if (what === 'tags') { const t = D.TEAMS[(F1.Game.flow && F1.Game.flow.team) || 0]; g.fillStyle = '#0c0508'; g.fillRect(X + W * 0.44, Y + H * 0.3, W * 0.13, H * 0.1); g.fillStyle = Skin.team(t).ink; g.fillRect(X + W * 0.44, Y + H * 0.3, W * 0.008, H * 0.1); word(g, t.drivers[0][2] || t.drivers[0][1].slice(0, 3), X + W * 0.51, Y + H * 0.375, H * 0.06, { at: 'center' }); } }
    else {
      B(24, 24, 272 * k, 80 * k, all); for (let n = 0; n < 12; n++) B(24, 24 + (88 + n * 27) * k, 272 * k, 23 * k, all);
      B(1896 - 248 * k, 24, 248 * k, 150 * k, all); B(1896 - 248 * k, 1056 - 150 * k, 248 * k, 150 * k, all); B(960 - 280 * k, 1056 - 152 * k, 560 * k, 152 * k, all); B(24, 1056 - 210 * k, 210 * k, 210 * k, all);
      if (what === 'spot') { g.fillStyle = '#ff5d50'; g.fillRect(X, Y + H * 0.36, W * 0.012, H * 0.34); }
      if (what === 'hint') { B(620, 770, 680, 74, true); word(g, 'Hold SPACE on the straight', X + W / 2, Y + 822 * q, 40 * q, { at: 'center', c: '#0c0508' }); }
    }
    g.restore(); g.strokeStyle = DIM; g.lineWidth = 2; g.strokeRect(X + 1, Y + 1, W - 2, H - 2);
  }
  function order(g, w, hh, leader) {
    const gap = [0, 1.4, 0.8, 3.9, 2.2, 0.7, 0.9, 5.3], L = [].concat(...D.TEAMS.map(t => t.drivers.map(d => [t, d]))).filter((x, k) => k % 3 === 0).slice(0, 8), rh = Math.min(hh / L.length, 58), W = Math.min(w, 460), x = (w - W) / 2; let sum = 0;
    L.forEach(([t, d], k) => { const y = k * rh; sum += gap[k]; const on = k === 5; g.fillStyle = on ? '#d9183a' : 'rgba(42,29,34,.92)'; g.fillRect(x, y, W, rh - 3); const b = y + rh * 0.66, px = rh * 0.44; word(g, k + 1, x + 34, b, px, { at: 'center' }); g.fillStyle = Skin.team(t).ink; g.fillRect(x + 62, y + rh * 0.2, 6, rh * 0.55); word(g, d[2] && d[2].length === 3 ? d[2] : d[1].slice(0, 3).toUpperCase(), x + 86, b, px, { wide: true }); word(g, k ? '+' + (leader ? sum : gap[k]).toFixed(1) : 'Leader', x + W - 18, b, px, { at: 'right' }); });
  }
  function dialFig(g, w, hh, mph) {
    const R = Math.min(w, hh) * 0.44, x = w / 2, y = hh / 2, a = A0 + (A1 - A0) * 0.74; g.lineWidth = R * 0.13; g.strokeStyle = '#3f3037'; g.beginPath(); g.arc(x, y, R * 0.9, A0, A1); g.stroke();
    const q = g.createConicGradient(A0, x, y); q.addColorStop(0, 'rgba(255,255,255,.15)'); q.addColorStop((a - A0) / 6.2832, '#fff'); q.addColorStop(1, '#fff'); g.strokeStyle = q; g.beginPath(); g.arc(x, y, R * 0.9, A0, a); g.stroke();
    word(g, mph ? '182' : '293', x, y + R * 0.2, R * 0.62, { at: 'center', wide: true }); word(g, mph ? 'mph' : 'km/h', x, y + R * 0.5, R * 0.2, { at: 'center', w: 500, c: SOFT });
  }

  function tyres(g, w, hh, ids) {
    const n = ids.length, R = Math.min(hh * 0.43, w / (2.15 * n)), y = hh * 0.48;
    ids.forEach((id, k) => {
      const C = F1.Car.COMPOUNDS[id], x = w / 2 + (k - (n - 1) / 2) * R * 2.12, disc = (r, c) => { g.beginPath(); g.arc(x, y, r, 0, 7); g.fillStyle = c; g.fill(); };
      disc(R, '#2a2024'); disc(R * 0.965, '#171013'); g.beginPath(); g.arc(x, y, R * 0.815, 0, 7); g.lineWidth = R * 0.075; g.strokeStyle = C.color; g.stroke();
      g.strokeStyle = '#171013'; g.lineWidth = R * 0.1; for (const a of [0.55, 0.55 + Math.PI]) { g.beginPath(); g.arc(x, y, R * 0.815, a, a + 0.42); g.stroke(); }
      disc(R * 0.66, '#3a2a30'); disc(R * 0.62, '#120b0e'); g.lineWidth = R * 0.028; g.strokeStyle = '#6d5a62'; for (let s = 0; s < 14; s++) { const a = s * Math.PI / 7; g.beginPath(); g.moveTo(x + Math.cos(a) * R * 0.3, y + Math.sin(a) * R * 0.3); g.lineTo(x + Math.cos(a + 0.12) * R * 0.6, y + Math.sin(a + 0.12) * R * 0.6); g.stroke(); }
      disc(R * 0.31, '#0c0508'); word(g, id, x, y + R * 0.135, R * 0.38, { at: 'center', wide: true, c: C.color }); word(g, calm(C.name), x, y + R + Math.max(20, R * 0.17), Math.min(20, R * 0.15), { at: 'center' });
    });
  }

  // the sky over the race: the sun on its way, and the light it leaves while the clock runs
  function sky(g, w, hh, R, rate) {
    const t0 = R.tod == null || R.tod === 'track' ? (F1.GenMenu ? F1.GenMenu.hourOf(F1.Game.flow.track) : null) : +R.tod, t = t0 == null ? 13.5 : t0, y = hh * 0.8, day = clamp(Math.sin((t - 5.6) / 12.6 * Math.PI), 0, 1), dusk = clamp(1 - Math.abs(t - 18) / 1.8, 0, 1) + clamp(1 - Math.abs(t - 5.6) / 1.6, 0, 1);
    const c = (a, b, v) => `rgb(${a.map((x, k) => Math.round(mix(x, b[k], v)))})`, q = g.createLinearGradient(0, 0, 0, y); q.addColorStop(0, c([12, 5, 8], [44, 18, 28], day)); q.addColorStop(1, c(dusk > 0 ? [Math.round(40 + 170 * Math.min(1, dusk)), 24 + 30 * Math.min(1, dusk), 40 + 20 * Math.min(1, dusk)] : [40, 20, 30], [166, 70, 88], day)); g.fillStyle = q; g.fillRect(0, 0, w, y);
    const pos = v => { const night = v < 5.6 || v > 18.2, u = night ? ((v < 5.6 ? v + 24 : v) - 18.2) / 11.4 : (v - 5.6) / 12.6, a = Math.PI * u; return [w * 0.5 - Math.cos(a) * w * 0.4, y - Math.sin(a) * hh * 0.62, night]; };
    const kind = R.weather || 'dry', lv = kind === 'sunny' ? 0 : kind === 'dry' ? 0.2 : kind === 'cloudy' ? (R.cloudLv == null ? 0.75 : R.cloudLv) : 1, rain = /rain|light|heavy|mixed/.test(kind) ? (R.rainLv == null ? (kind === 'heavy' ? 0.8 : kind === 'light' ? 0.4 : 0.6) : R.rainLv) : 0;
    const L = []; for (let v = 5.7; v <= 18.1; v += 0.4) L.push(pos(v)); path(g, L, 'rgba(255,255,255,.3)', 2, [2, 8]);
    if (rate) { const T = []; for (let k = 0; k <= 30; k++) { const v = (t + rate / 6 * k / 30) % 24; T.push(pos(v)); } for (let k = 0; k < 30; k++) if (T[k][2] === T[k + 1][2]) { const v = 1 - k / 30; path(g, [T[k], T[k + 1]], `rgba(255,${Math.round(90 + 150 * v)},${Math.round(100 + 130 * v)},${(0.25 + 0.75 * v).toFixed(2)})`, 7); } }
    const p = pos(t); g.beginPath(); g.arc(p[0], p[1], p[2] ? 15 : 24, 0, 7); if (t0 == null) { g.lineWidth = 3; g.strokeStyle = '#fff'; g.setLineDash([5, 5]); g.stroke(); g.setLineDash([]); } else { g.fillStyle = p[2] ? '#cbbec2' : '#fff'; g.fill(); }
    const rnd = noise(7), half = kind === 'mixed'; g.lineCap = 'round';
    for (let k = 0; k < lv * 90; k++) { const a = rnd() * w * (half ? 0.55 : 1), v = rnd(), b = hh * (0.05 + 0.4 * v), l = w * (0.08 + 0.24 * rnd()), q2 = g.createLinearGradient(a - l / 2, 0, a + l / 2, 0), c2 = rain ? '96,72,82' : '228,206,212', o2 = (0.22 + 0.5 * rnd()).toFixed(2); q2.addColorStop(0, `rgba(${c2},0)`); q2.addColorStop(0.5, `rgba(${c2},${o2})`); q2.addColorStop(1, `rgba(${c2},0)`); path(g, [[a - l / 2, b], [a + l / 2, b]], q2, 3 + 13 * rnd()); }
    g.fillStyle = '#0c0508'; g.fillRect(0, y, w, hh - y); path(g, [[0, y], [w, y]], '#a5969b', 2);
    if (day <= 0.12) for (let k = 0; k < 9; k++) { const x = w * (0.1 + k * 0.1); path(g, [[x, y], [x, y - 34]], '#a5969b', 2); g.fillStyle = '#fff'; g.fillRect(x - 9, y - 40, 18, 7); }
    for (let k = 0; k < rain * 170; k++) { const a = rnd() * w * (half ? 0.55 : 1), b = hh * (0.2 + 0.66 * rnd()), l = 16 + 34 * rnd(); path(g, [[a, b], [a - l * 0.28, b + l]], `rgba(255,255,255,${(0.2 + 0.45 * rnd()).toFixed(2)})`, 1.6); }
    g.lineCap = 'butt'; melt(g, w, hh, 0.14, 0.08);
  }

  function gridFig(g, w, hh, n, me) {
    const m = n / 2, s = Math.min(w * 0.92 / m, 92), x1 = w * 0.96, y = hh / 2, H = Math.min(hh * 0.3, s * 1.5), at = k => [x1 - (k + 0.95) * s / 2, y + (k % 2 ? 1 : -1) * H * 0.42];
    g.fillStyle = '#1c1216'; g.fillRect(0, y - H, w, H * 2); for (const v of [-H, H]) path(g, [[0, y + v], [w, y + v]], SOFT, 3); path(g, [[x1, y - H], [x1, y + H]], '#fff', 8);
    for (let k = 0; k < n; k++) { const [a, b] = at(k), on = k === me - 1; path(g, [[a + s * 0.2, b - H * 0.27], [a + s * 0.42, b - H * 0.27], [a + s * 0.42, b + H * 0.27], [a + s * 0.2, b + H * 0.27]], on ? '#fff' : DIM, 2); lying(g, a, b, s * 0.74, on ? ROSE : '#8d7b82'); if (on) { const up = k % 2 ? 1 : -1; path(g, [[a, b + up * H * 0.34], [a, y + up * (H + 26)]], '#fff', 2); word(g, 'P' + me, a, y + up * (H + 26) + (up > 0 ? 40 : -12), 40, { at: 'center', wide: true }); } }
    melt(g, w, hh, 0.06, 0);
  }

  // one corner from above: where a help works, and what the guide paints on the road
  function corner(g, w, hh, o) {
    const R = hh * 0.5, X = w * 0.42, Y = hh * 0.8, r = hh * 0.1, Q = [], n = 90, l1 = X + w * 0.04, l2 = R * Math.PI / 2, l3 = Y - R + hh * 0.06, A = l1 + l2 + l3;
    for (let k = 0; k <= n; k++) { const s = A * k / n; let x, y, a; if (s < l1) { x = -w * 0.04 + s; y = Y; a = 0; } else if (s < l1 + l2) { a = (s - l1) / R; x = X + Math.sin(a) * R; y = Y - R + Math.cos(a) * R; } else { x = X + R; y = Y - R - (s - l1 - l2); a = Math.PI / 2; } Q.push([x, y, Math.sin(a), Math.cos(a), k / n]); }
    const mid = (l1 + l2 / 2) / A, e0 = (l1 - w * 0.2) / A, e1 = (l1 + l2 + hh * 0.26) / A, off = v => (v < e0 || v > e1 ? 1 : v < mid ? Math.cos((v - e0) / (mid - e0) * Math.PI) : -Math.cos((v - mid) / (e1 - mid) * Math.PI)) * r * 0.72;
    const edge = d => Q.map(p => [p[0] + p[2] * d, p[1] + p[3] * d]), I = Q.map(p => [p[0] + p[2] * off(p[4]), p[1] + p[3] * off(p[4])]), cut = (a, b) => I.filter((p, k) => k / n >= a && k / n <= b);
    g.lineJoin = 'round'; path(g, Q, '#1c1216', r * 2); path(g, edge(-r), SOFT, 2.5); path(g, edge(r), SOFT, 2.5);
    const b0 = (l1 - w * 0.27) / A, z = { brake: [b0, (l1 + l2 * 0.12) / A], turn: [(l1 + l2 * 0.12) / A, (l1 + l2 * 0.38) / A], apex: [(l1 + l2 * 0.38) / A, (l1 + l2 * 0.64) / A], exit: [(l1 + l2 * 0.64) / A, e1], steer: [(l1 - l2 * 0.1) / A, (l1 + l2 * 1.05) / A], all: [0.04, 0.98] };
    if (o.guide) { const C = o.safe ? { brake: '#d55e00', turn: '#f0e442', apex: '#ffffff', exit: '#56b4e9' } : { brake: '#ff3b30', turn: '#ffcc1f', apex: '#3aa0ff', exit: '#2bd66b' }; if (o.guide === 'full') path(g, I, 'rgba(255,255,255,.4)', 3); for (const k in C) if (o.guide === 'full' || o.guide === 'brake' && k === 'brake') path(g, cut(...z[k]), C[k], 11); return melt(g, w, hh, 0.08, 0.06); }
    path(g, I, 'rgba(255,255,255,.35)', 2.5);
    const L = cut(...z[o.zone]), p = L[L.length - 1], u = L[L.length - 3] || L[0], a = Math.atan2(p[1] - u[1], p[0] - u[0]); if (o.v > 0) glow(g, L, 6 + 14 * o.v); else path(g, L, '#fff', 2.5, [6, 8]);
    g.save(); g.translate(p[0], p[1]); g.rotate(a); lying(g, 0, 0, r * 2.3, '#fff'); g.restore(); melt(g, w, hh, 0.08, 0.06);
  }

  // a response, drawn: how far the wheels turn for how far the hand moves
  function axes(g, w, hh, xn, yn) { const S = Math.min(w * 0.8, hh * 1.25), x = (w - S) / 2 + 20, y = hh - 44, H = Math.min(hh - 70, S * 0.8); path(g, [[x, y - H], [x, y], [x + S, y]], DIM, 2); word(g, xn, x + S, y + 28, 15, { at: 'right', w: 500, c: SOFT }); word(g, yn, x, y - H - 12, 15, { w: 500, c: SOFT }); return { x, y, W: S, H }; }
  function curve(g, w, hh, f, dead) {
    const a = axes(g, w, hh, 'Movement', 'Steering'); path(g, [[a.x, a.y], [a.x + a.W, a.y - a.H]], 'rgba(255,255,255,.3)', 2, [3, 7]);
    if (dead) { g.fillStyle = 'rgba(255,45,74,.34)'; g.fillRect(a.x, a.y - a.H, a.W * dead, a.H); }
    const L = []; for (let k = 0; k <= 60; k++) { const v = k / 60; L.push([a.x + a.W * v, a.y - a.H * clamp(v <= dead ? 0 : f((v - dead) / (1 - dead)), 0, 1)]); } glow(g, L, 6);
  }
  function answer(g, w, hh, f, ask, yn) {
    const a = axes(g, w, hh, 'Time', yn), n = 80, P = f0 => Array.from({ length: n + 1 }, (_, k) => [a.x + a.W * k / n, a.y - a.H * 0.94 * clamp(f0(k / n), 0, 1.05)]); path(g, P(ask), 'rgba(255,255,255,.4)', 2, [3, 7]); glow(g, P(f), 6);
  }
  // a line of light that trembles as much as the picture does
  function tremble(g, w, hh, amp, jolt) {
    const r = noise(11), n = 160, L = []; let v = 0; for (let k = 0; k <= n; k++) { const u = k / n; v = v * 0.35 + (r() - 0.5) * 1.3; L.push([w * u, hh * 0.5 + (jolt ? Math.sin(k * 0.9) * Math.exp(-Math.max(0, u - 0.45) * 9) * (u > 0.45 ? 1 : 0) * 1.5 : v) * amp * hh * 0.24]); }
    path(g, [[0, hh * 0.5], [w, hh * 0.5]], 'rgba(255,255,255,.22)', 2, [3, 9]); glow(g, L, 5);
  }
  function waves(g, w, hh, V, on, raw) {
    V.forEach((v, k) => { const r = noise(3 + k), y = hh * (V.length > 1 ? 0.2 + 0.3 * k : 0.5), L = []; for (let i = 0; i <= 260; i++) { const u = i / 260, s = raw ? Math.sin(u * 52) * 0.5 + Math.sin(u * 104 + 0.6) * 0.34 + Math.sin(u * 157 + 1.4) * 0.26 + Math.sin(u * 261) * 0.16 + (r() - 0.5) * 0.7 : k === 1 ? Math.sin(u * 30) * 0.6 + Math.sin(u * 61) * 0.3 : Math.sin(u * (k ? 24 : 58)) * (0.72 + 0.28 * Math.sin(u * 9)); L.push([w * u, y - s * v * hh * (V.length > 1 ? 0.13 : 0.3) * Math.min(1, u * 5)]); } if (on === k || on < 0) glow(g, L, 4); else path(g, L, 'rgba(203,190,194,.4)', 2); });
  }
  function phone(g, w, hh, o) {
    const H = Math.min(hh * 0.62, w * 0.36), W = H * 2.05; g.save(); g.translate(w / 2, hh / 2); if (o.tilt) { path(g, [[-w * 0.46, 0], [w * 0.46, 0]], 'rgba(255,255,255,.3)', 2, [3, 8]); g.rotate(-35 / o.tilt * Math.PI / 180); }
    g.lineWidth = 4; g.strokeStyle = '#fff'; g.fillStyle = '#1c1216'; g.beginPath(); g.roundRect(-W / 2, -H / 2, W, H, 22); g.fill(); g.stroke();
    if (o.pad) { const l = Math.min(W * 0.4, W * 0.18 / o.pad), x = -W * 0.24, y = H * 0.2; path(g, [[x - l, y], [x + l, y]], DIM, 8); glow(g, Array.from({ length: 12 }, (_, k) => [x + l * k / 11, y]), 8); g.beginPath(); g.arc(x + l, y, 17, 0, 7); g.fillStyle = '#fff'; g.fill(); }
    if (o.on) for (const [x, y, r] of [[-W * 0.36, H * 0.22, 26], [W * 0.38, H * 0.18, 30], [W * 0.24, H * 0.3, 20]]) { g.beginPath(); g.arc(x, y, r, 0, 7); g.lineWidth = 3; g.strokeStyle = ROSE; g.stroke(); }
    g.restore();
  }

  // the game's own picture, seen pixel by pixel: `res` its scale, `ss` samples in each
  const RAW = doc.createElement('canvas');
  function pixels(g, w, hh, res, ss) {
    const i = snap('front34'); if (!i) return; const k = w * 0.98 / i.naturalWidth, y0 = hh * 0.98 - i.naturalHeight * k; g.globalAlpha = 0.55; g.drawImage(i, w * 0.01, y0, i.naturalWidth * k, i.naturalHeight * k); g.globalAlpha = 1;
    const R = Math.min(hh * 0.39, w * 0.31), cx = w * 0.6, cy = hh * 0.42, z = 6 / res, a = Math.ceil(R * 2 / z), sw = 300, px = 905, py = 150, r = RAW.getContext('2d'), J = [[0, 0], [0.5, 0.5], [0.25, 0.75], [0.75, 0.25], [0.12, 0.38], [0.62, 0.88], [0.38, 0.12], [0.88, 0.62]].slice(0, Math.max(1, ss));
    RAW.width = RAW.height = a; const T = doc.createElement('canvas'); T.width = T.height = a; const t = T.getContext('2d'); t.imageSmoothingEnabled = false;
    J.forEach((j, n) => { t.globalCompositeOperation = 'copy'; t.drawImage(i, px + j[0] * sw / a, py + j[1] * sw / a, sw, sw, 0, 0, a, a); t.globalCompositeOperation = 'destination-over'; t.fillStyle = '#8b737b'; t.fillRect(0, 0, a, a); r.globalAlpha = 1 / (n + 1); r.drawImage(T, 0, 0); });
    r.globalAlpha = 1; g.save(); g.beginPath(); g.arc(cx, cy, R, 0, 7); g.clip(); g.imageSmoothingEnabled = false; g.drawImage(RAW, cx - R, cy - R, a * z, a * z); g.imageSmoothingEnabled = true; g.restore();
    const m = [w * 0.01 + (px + sw / 2) * k, y0 + (py + sw / 2) * k], q = sw / 2 * k; g.strokeStyle = '#fff'; g.lineWidth = 3; g.beginPath(); g.arc(cx, cy, R, 0, 7); g.stroke(); g.lineWidth = 2; g.beginPath(); g.arc(m[0], m[1], q, 0, 7); g.stroke();
  }
  function lit(g, w, hh, f) { const i = snap('front34'); if (!i) return; const k = Math.min(w / i.naturalWidth, hh / i.naturalHeight) * 0.96, a = i.naturalWidth * k, b = i.naturalHeight * k; g.filter = f; g.drawImage(i, (w - a) / 2, (hh - b) / 2, a, b); g.filter = 'none'; }
  function dragged(g, w, hh, amount) { const i = snap('side'); if (!i) return; const a = w * 0.78, b = a * i.naturalHeight / i.naturalWidth, y = hh * 0.52 - b / 2, n = Math.round(amount * 40); for (let k = n; k > 0; k--) { g.globalAlpha = 0.09 * (1 - k / (n + 1)) + 0.012; g.drawImage(i, w * 0.2 - k * w * 0.012, y, a, b); } g.globalAlpha = 1; g.drawImage(i, w * 0.2, y, a, b); melt(g, w, hh, 0.04, 0); }
  function shadow(g, w, hh, res, soft) {
    const i = snap('side'); if (!i) return; const a = w * 0.9, b = a * i.naturalHeight / i.naturalWidth, x = w * 0.05, y = hh * 0.6, q = g.createLinearGradient(0, y, 0, hh); q.addColorStop(0, '#8b737b'); q.addColorStop(1, '#3a2a30'); g.fillStyle = q; g.fillRect(0, y - 14, w, hh - y + 14);
    if (res) { const z = 9 / res, A = Math.ceil(a / z), B = Math.ceil(b * 0.72 / z), r = RAW.getContext('2d'); RAW.width = A; RAW.height = B; r.translate(0, B); r.scale(1, -1); r.drawImage(i, 0, 0, A, B); r.setTransform(1, 0, 0, 1, 0, 0); r.globalCompositeOperation = 'source-in'; r.fillStyle = '#120a0d'; r.fillRect(0, 0, A, B); g.save(); g.transform(1, 0, -0.5, 1, w * 0.14 + y * 0.5, 0); g.filter = `blur(${(soft * 1.5).toFixed(1)}px)`; g.imageSmoothingEnabled = false; g.globalAlpha = 0.85; g.drawImage(RAW, x - w * 0.1, y - 4, A * z, B * z); g.restore(); g.filter = 'none'; }
    g.drawImage(i, x, y - b * 0.95, a, b); melt(g, w, hh, 0.1, 0.05);
  }
  // how far something reaches: posts along a road, lit up to there
  function reach(g, w, hh, v) {
    const y0 = hh * 0.92, y1 = hh * 0.3, X = k => mix(w * 0.02, w * 0.74, 1 - Math.pow(1 - k, 2.1)), Yb = k => mix(y0, y1, 1 - Math.pow(1 - k, 2.1)); g.fillStyle = '#1c1216'; g.beginPath(); g.moveTo(w * 0.02, y0); g.lineTo(w * 0.74, y1); g.lineTo(w * 0.78, y1); g.lineTo(w * 1.1, y0); g.fill();
    for (let k = 17; k >= 0; k--) { const u = k / 18, s = Math.pow(1 - u, 2.1), on = u < v + 1e-6, H = mix(10, hh * 0.44, s); for (const x of [X(u), mix(w * 1.1, w * 0.78, 1 - s)]) path(g, [[x, Yb(u)], [x, Yb(u) - H]], on ? '#fff' : '#4a383f', mix(2, 9, s)); }
    melt(g, w, hh, 0.05, 0.02);
  }
  function many(g, w, hh, v) { const r = noise(5), n = Math.round(v * 220); for (let k = 0; k < 220; k++) { const u = Math.sqrt(r()), x = r() * w, y = mix(hh * 0.3, hh * 0.95, u), l = mix(8, 46, u) * (0.7 + 0.6 * r()); path(g, [[x, y], [x + l * 0.12, y - l]], (k * 97) % 220 < n ? `rgba(255,255,255,${(0.35 + 0.6 * u).toFixed(2)})` : 'rgba(74,56,63,.7)', mix(1.5, 4, u)); } melt(g, w, hh, 0.08, 0.04); }
  function beats(g, w, hh, n) { const y = hh * 0.5; path(g, [[0, y], [w, y]], '#4a383f', 2); for (let k = 0; k < n; k++) { const u = (k + 0.5) / n; path(g, [[w * u, y - hh * 0.16], [w * u, y + hh * 0.16]], `rgba(255,255,255,${(0.15 + 0.85 * u).toFixed(2)})`, Math.min(7, w / n * 0.4)); } }
  // a photograph of the car with rings on it (and a dot: where a camera sits), as large as its place allows
  const circled = (g, x, y, r, col = '#fff') => { g.beginPath(); g.arc(x, y, r, 0, 7); g.lineWidth = 7; g.strokeStyle = '#0c0508'; g.stroke(); g.lineWidth = 3.5; g.strokeStyle = col; g.stroke(); };
  function onPhoto(g, w, hh, angle, L, dot, col) {
    const i = snap(angle); if (!i) return; const k = Math.min(w * 0.94 / i.naturalWidth, hh * 0.98 / i.naturalHeight), x = (w - i.naturalWidth * k) / 2, y = hh * 0.52 - i.naturalHeight * k / 2; g.imageSmoothingQuality = 'high'; g.drawImage(i, x, y, i.naturalWidth * k, i.naturalHeight * k);
    for (const [a, b, r] of L) circled(g, x + a * k, y + b * k, r * k, col);
    if (dot) { const a = x + dot[0] * k, b = y + dot[1] * k; path(g, [[x + 390 * k, y - 6], [x + 390 * k, y + 330 * k]], 'rgba(255,255,255,.4)', 1.5); g.beginPath(); g.arc(a, b, 11, 0, 7); g.fillStyle = '#fff'; g.fill(); g.lineWidth = 5; g.strokeStyle = '#0c0508'; g.stroke(); g.beginPath(); g.arc(a, b, 4.5, 0, 7); g.fillStyle = ROSE; g.fill(); }
  }
  function hurt(g, w, hh, v) { const L = [[1225, 210, 100], [165, 100, 100], [270, 205, 92], [1080, 205, 92], [560, 215, 74], [760, 215, 74]]; onPhoto(g, w, hh, 'side', v === 'off' ? [] : v === 'limited' ? L.slice(0, 2) : L, null, '#ff5d50'); }
  function halo(g, w, hh, on) { onPhoto(g, w, hh, 'front', on ? [[390, 92, 62]] : []); }
  // the car's setup: the part a row turns, on the car itself
  function onCar(g, w, hh, L, txt) { const s = Math.min(w / 6.25, hh / 1.75), k = s / 238, x0 = w / 2 - 55 * k, y = hh * 0.86; path(g, [[0, y], [w, y]], '#4a383f', 2); sideCar(g, x0, y, s); for (const [px, py, r] of L) { const x = x0 + (px - 675) * k, Y = y + (py - 285) * k; g.beginPath(); g.arc(x, Y, r * k, 0, 7); g.lineWidth = 7; g.strokeStyle = '#0c0508'; g.stroke(); g.lineWidth = 3.5; g.strokeStyle = '#fff'; g.stroke(); } }
  function oneTyre(g, w, hh, n) { onPhoto(g, w, hh, n < 2 ? 'front' : 'rear34', [[[588, 220, 96], [194, 220, 96], [207, 190, 66], [420, 237, 92]][n]]); }

  const RS = () => F1.Game.raceDefaults, ST = () => F1.Game.settings, FWH = [1080, 205, 92], RWH = [270, 205, 92];
  const DEFH = R => (R.grid === 'pole' ? 1 : R.grid === 'back' ? R.field : R.grid === 'random' ? 0 : Math.min(R.grid, R.field));
  const offs = (cam, k) => (g, w, hh, v) => camera(g, w, hh, cam, 1, k ? [0, v] : [v, 0]);
  const span = max => (g, w, hh, v) => reach(g, w, hh, v ? Math.sqrt(clamp(v / max, 0, 1)) : 1), share = max => (g, w, hh, v) => many(g, w, hh, clamp(v / max, 0, 1));
  const SKY = (g, w, hh) => sky(g, w, hh, RS(), +RS().todRate || 0), GRID = (g, w, hh) => gridFig(g, w, hh, RS().field, DEFH(RS()));
  const AA = (g, w, hh) => { const x = ST().gfx; pixels(g, w, hh, 1, x.taa ? 8 : Math.max(x.msaa || 1, x.fxaa ? 2 : 1)); }, SHD = { off: 0, low: 0.6, medium: 1, high: 1.8, ultra: 3.4 };
  const aid = zone => (g, w, hh, v) => corner(g, w, hh, { zone, v: v === true ? 0.7 : v === false ? 0 : v / 10 }), help2 = zone => (g, w, hh, v) => corner(g, w, hh, { zone, v: v / 2 });
  const audio = on => (g, w, hh) => { const s = ST(), m = s.master == null ? 1 : s.master; waves(g, w, hh, [m, (s.sfx == null ? 1 : s.sfx) * m, (s.music == null ? 1 : s.music) * m], on); };
  const FIGS = {
    'Time of day': SKY, 'Time passes': SKY, Weather: SKY, 'Cloud cover': (g, w, hh) => sky(g, w, hh, Object.assign({}, RS(), { weather: 'cloudy' }), 0), 'Rain intensity': (g, w, hh) => sky(g, w, hh, Object.assign({}, RS(), { weather: 'rain' }), 0),
    'Grid position': GRID, 'Field size': GRID, 'Starting tyre': (g, w, hh, v) => tyres(g, w, hh, v === 'auto' ? ['S', 'M', 'H'] : [v]), 'Mandatory pit stop': (g, w, hh, v) => tyres(g, w, hh, v ? ['S', 'M'] : ['M']), Damage: hurt,
    ABS: aid('brake'), 'Traction control': aid('exit'), 'Steering assist': aid('steer'), 'Brake help': help2('brake'), 'Steering help': help2('all'), 'Racing line': (g, w, hh, v) => corner(g, w, hh, { guide: v, safe: ST().lineSafe === true }), 'Colour-safe guide': (g, w, hh, v) => corner(g, w, hh, { guide: 'full', safe: v }),
    'Master volume': audio(-1), 'Effects volume': audio(1), 'Music volume': audio(2), 'Engine sound': (g, w, hh, v) => waves(g, w, hh, [1], 0, v === 'recorded'),
    Camera: (g, w, hh, v) => camera(g, w, hh, v, ST().zoom || 1), 'Camera zoom': (g, w, hh, v) => camera(g, w, hh, ST().camera || 'chase', v), 'T-cam forward / back': offs('tcam', 0), 'T-cam up / down': offs('tcam', 1), 'T-cam left / right': (g, w, hh, v) => onPhoto(g, w, hh, 'front', [], [390 - v * 200, 20]), 'Cockpit camera forward / back': offs('cockpit', 0), 'Cockpit camera up / down': offs('cockpit', 1), 'Cockpit camera left / right': (g, w, hh, v) => onPhoto(g, w, hh, 'front', [], [390 - v * 220, 92]),
    'Road feel': (g, w, hh, v) => tremble(g, w, hh, v / 1.5), 'Helmet vibration': (g, w, hh, v) => tremble(g, w, hh, v / 2.5), 'Cockpit head motion': (g, w, hh, v) => tremble(g, w, hh, v ? 0.5 : 0), 'Camera shake': (g, w, hh, v) => tremble(g, w, hh, v ? 1 : 0, true), Halo: (g, w, hh, v) => halo(g, w, hh, v === 'on'),
    'Speed units': (g, w, hh, v) => dialFig(g, w, hh, v === 'mph'), 'Timing tower gaps': (g, w, hh, v) => order(g, w, hh, v !== 'interval'), 'Name tags': (g, w, hh, v) => screenOf(g, w, hh, v ? 'tags' : 'notags'), 'HUD size': (g, w, hh, v) => screenOf(g, w, hh, 'size', v), Spotter: (g, w, hh, v) => screenOf(g, w, hh, v ? 'spot' : ''), 'Race coach': (g, w, hh, v) => screenOf(g, w, hh, v ? 'hint' : ''),
    'Mobile mode': (g, w, hh, v) => phone(g, w, hh, { on: v !== 'off' }), 'Touch steering': (g, w, hh, v) => phone(g, w, hh, v === 'tilt' ? { tilt: ST().tiltSens || 1 } : { pad: ST().tSens || 1 }), 'Pad sensitivity': (g, w, hh, v) => phone(g, w, hh, { pad: v }), 'Tilt sensitivity': (g, w, hh, v) => phone(g, w, hh, { tilt: v }),
    Sensitivity: (g, w, hh, v) => curve(g, w, hh, x => Math.pow(clamp(x * v, 0, 1), { linear: 1, progressive: 1.6, aggressive: 2.3 }[ST().mCurve] || 1), ST().mDead), Deadzone: (g, w, hh, v) => curve(g, w, hh, x => Math.pow(x, { linear: 1, progressive: 1.6, aggressive: 2.3 }[ST().mCurve] || 1), v), 'Steering curve': (g, w, hh, v) => curve(g, w, hh, x => Math.pow(x, { linear: 1, progressive: 1.6, aggressive: 2.3 }[v] || 1), ST().mDead),
    'Self-centring': (g, w, hh, v) => answer(g, w, hh, t => (t < 0.2 ? 1 : Math.exp(-(t - 0.2) * v * 2)), t => (t < 0.2 ? 1 : 0), 'Steering'), Smoothing: (g, w, hh, v) => answer(g, w, hh, t => (t < 0.15 ? 0 : 1 - Math.exp(-(t - 0.15) / Math.max(0.002, v))), t => (t < 0.15 ? 0 : 1), 'Steering'),
    'Brake key': (g, w, hh, v) => answer(g, w, hh, t => (t < 0.1 || t > 0.9 ? 0 : v === 'full' ? 1 : 1 - (t - 0.1) * 0.75), t => (t < 0.1 || t > 0.9 ? 0 : 1), 'Brake'), 'Key steering speed': (g, w, hh, v) => answer(g, w, hh, t => (t < 0.1 ? 0 : 1 - Math.exp(-(t - 0.1) * 5 * v)), t => (t < 0.1 ? 0 : 1), 'Steering'),
    'Stick sensitivity': (g, w, hh, v) => curve(g, w, hh, x => Math.pow(x, ST().padCurve || 1) * v, ST().padDead == null ? 0.08 : ST().padDead), 'Stick deadzone': (g, w, hh, v) => curve(g, w, hh, x => Math.pow(x, ST().padCurve || 1), v), 'Stick curve': (g, w, hh, v) => curve(g, w, hh, x => Math.pow(x, v), ST().padDead == null ? 0.08 : ST().padDead), 'Stick smoothing': (g, w, hh, v) => answer(g, w, hh, t => (t < 0.15 ? 0 : 1 - Math.exp(-(t - 0.15) / Math.max(0.002, v * 0.05))), t => (t < 0.15 ? 0 : 1), 'Steering'),
    'Render scale': (g, w, hh, v) => pixels(g, w, hh, v, 4), 'Anti-aliasing': AA, 'Temporal anti-aliasing': AA, FXAA: AA, 'Frame rate target': (g, w, hh, v) => beats(g, w, hh, v), 'Frame rate limit': (g, w, hh, v) => beats(g, w, hh, v || 120), Exposure: (g, w, hh, v) => lit(g, w, hh, `brightness(${Math.pow(2, v * 0.8).toFixed(3)})`), 'AgX contrast': (g, w, hh, v) => lit(g, w, hh, `contrast(${1 + v})`),
    Shadows: (g, w, hh, v) => shadow(g, w, hh, SHD[v], 1), 'Shadow resolution': (g, w, hh, v) => shadow(g, w, hh, v * 1.2, 0.4), 'Shadow softness': (g, w, hh, v) => shadow(g, w, hh, 3, v * 2.2), 'Motion blur': (g, w, hh, v) => dragged(g, w, hh, v ? 0.5 : 0), 'Motion blur amount': (g, w, hh, v) => dragged(g, w, hh, v / 360),
    'Shadow distance': span(2), 'View distance': span(14000), 'Tree draw distance': span(2000), 'Grass draw distance': span(220), 'Grass detail distance': span(22), 'Full detail up to': span(100), 'Simple model beyond': span(1000), 'Car draw distance': span(600), 'Half rate beyond': span(400),
    'Tree density': share(1), 'Grass density': share(1), 'Rain density': share(1), 'Smoke and sparks': share(1500), 'Skid marks': share(9000), 'Crash debris': share(80), Scenery: (g, w, hh, v) => many(g, w, hh, { full: 1, reduced: 0.55, sparse: 0.25, minimal: 0.08 }[v] || 0),
    'Front wing aero': (g, w, hh) => onCar(g, w, hh, [[1262, 205, 88]]), 'Rear wing aero': (g, w, hh) => onCar(g, w, hh, [[193, 118, 100]]), 'Front brake bias': (g, w, hh) => onCar(g, w, hh, [FWH, RWH]), 'Brake pressure': (g, w, hh) => onCar(g, w, hh, [FWH, RWH]),
  };
  for (const [n, k] of [['Front left tyre pressure', 0], ['Front right tyre pressure', 1], ['Rear left tyre pressure', 2], ['Rear right tyre pressure', 3]]) FIGS[n] = (g, w, hh) => oneTyre(g, w, hh, k);
  for (const n of ['Front camber', 'Front toe-out', 'Front suspension', 'Front anti-roll bar']) FIGS[n] = (g, w, hh) => onCar(g, w, hh, [FWH]);
  for (const n of ['Rear camber', 'Rear toe-in', 'Rear suspension', 'Rear anti-roll bar', 'Differential on throttle', 'Differential off throttle']) FIGS[n] = (g, w, hh) => onCar(g, w, hh, [RWH]);
  FIGS['Front ride height'] = (g, w, hh) => onCar(g, w, hh, [[1190, 262, 62]]); FIGS['Rear ride height'] = (g, w, hh) => onCar(g, w, hh, [[400, 262, 62]]);

  // on the row of groups: the drawing that stands for the group
  function lead(scr) { const L = scr.items.map(i => i.el._opt).filter(d => d && FIGS[d.label]); return L.find(d => d.label === 'Steering curve') || L[0]; }
  // the drawing's place on a page: show(d) with the row's own data (parts.opt), or null
  function figure(scr, host) {
    const cv = h('canvas', 'fig'); host.appendChild(cv); let cur = null, due = 0;
    const draw = () => { due = 0; const f = cur && FIGS[cur.label]; if (!f || !cv.isConnected) return; const c = sharp(cv); if (c) { c.g.lineCap = 'butt'; try { f(c.g, c.w, c.h, cur.value()); } catch (x) { console.error('streak figure', cur.label, x); } } };
    cv._draw = draw; if (eyes) eyes.observe(cv);
    const soon = () => { if (!due) due = raf(draw); };
    for (const o of qa(scr.el, '.opts')) new MutationObserver(soon).observe(o, { childList: true, characterData: true, subtree: true });
    return d => { cur = d; again = draw; const on = !!(d && FIGS[d.label]); scr.el.classList.toggle('shown', on); if (on) soon(); return on; };
  }
  // A list longer than its place ends on a full row: what does not fit entirely is not there yet, and a line under it
  // says how many more there are.
  function ends(scr, list, rows = list.children, top = 0, bottom = 0, kind = '') {
    if (typeof IntersectionObserver === 'undefined' || doc.body.classList.contains('compact')) return;
    const m = h('div', 'more ' + kind, `<span>${icon('aup')}<b></b></span><span>${icon('adown')}<b></b></span>`), [u, d] = m.children, out = new Map(); list.after(m);
    const io = new IntersectionObserver(E => {
      if (!list.isConnected) { io.disconnect(); return; }
      for (const e of E) { const cut = e.intersectionRatio < 0.97; e.target.classList.toggle('cutoff', cut); if (cut) out.set(e.target, e.boundingClientRect.top > e.rootBounds.top + e.rootBounds.height / 2 ? 1 : -1); else out.delete(e.target); }
      for (const x of list.querySelectorAll('.sec')) { const n = x.nextElementSibling; x.classList.toggle('cutoff', out.has(x) || !!n && out.has(n)); } // (no heading without its first row)
      let a = 0, b = 0; for (const [e, s] of out) if (!e.classList.contains('sec')) { if (s < 0) a++; else b++; }
      u.classList.toggle('on', a > 0); d.classList.toggle('on', b > 0); u.lastChild.textContent = a + ' more'; d.lastChild.textContent = b + ' more';
    }, { root: list, rootMargin: `-${top}px 0px -${bottom}px 0px`, threshold: [0, 0.5, 0.97, 1] });
    for (const x of rows) io.observe(x);
  }

  // the same for a table, under its heading
  function rowsEnd(scr) { const t = q(scr.el, '.res-scroll'), hd = t && q(t, 'thead, tr'); if (t) t.style.setProperty('--n', qa(t, 'tr').length - 1); if (t) raf(() => ends(scr, t, qa(t, 'tr').filter(x => !q(x, 'th')), hd ? Math.round(hd.getBoundingClientRect().height) : 0, 0, 'tb')); }

  // ---------- the places a circuit can be made in ----------
  // Two night cities as long exposures, every other place as its lap in white on its own dark ground.
  const n1 = v => Math.round(v * 10) / 10;
  function lapPath(A, W, H, pad) {
    let mx = 0, my = 0; for (let i = 0; i < A.length; i += 2) { mx = Math.max(mx, A[i]); my = Math.max(my, A[i + 1]); }
    const k = Math.min((W - pad * 2) / mx, (H - pad * 2) / my), ox = (W - mx * k) / 2, oy = (H - my * k) / 2;
    let d = ''; for (let i = 0; i < A.length; i += 2) d += (i ? 'L' : 'M') + n1(ox + A[i] * k) + ' ' + n1(oy + A[i + 1] * k);
    return d + 'z';
  }
  const lapSvg = d => `<path class="pl-u" d="${d}"/><path class="pl" d="${d}"/>`;
  function placeArt(p, all) {
    const W = 120, H = 66, B = p.back || {}, rnd = F1.U.rng(p.id.length * 97 + p.id.charCodeAt(0));
    if (p.id === 'any') return ['mountain', 'forest', 'modern'].map(id => all.find(x => x.id === id)).filter(x => x && x.art).map(x => `<svg viewBox="0 0 ${W} ${H}"><path class="pl" d="${lapPath(x.art, W, H, 9)}"/></svg>`).join('');
    let g = `<path fill="${B.ground || '#444'}" opacity=".5" d="M0 0h${W}v${H}H0z"/>`, d = '';
    const many = (n, f) => { for (let i = 0; i < n; i++) d += f(n1(rnd() * W), n1(rnd() * H * (B.water === 'side' ? 0.78 : 1))); };
    if (B.rest === 'trees' || B.rest === 'forest') { many(B.rest === 'forest' ? 80 : 26, (x, y) => `M${x} ${y}v.01`); g += `<path fill="none" stroke="#fff" stroke-opacity=".17" stroke-width="3" stroke-linecap="round" d="${d}"/>`; }
    if (B.rest === 'houses' || B.rest === 'towers') { many(44, (x, y) => `M${Math.round(x / 7) * 7} ${Math.round(y / 7) * 7}h4v4h-4z`); g += `<path fill="#ffd9a8" fill-opacity=".2" d="${d}"/>`; }
    if (B.rest === 'peaks') { many(9, (x, y) => `M${x - 9} ${y + 6}l9-12 9 12`); g += `<path fill="none" stroke="#fff" stroke-opacity=".22" stroke-width="1.5" d="${d}"/>`; }
    if (B.rest === 'runways') g += `<path fill="none" stroke="#fff" stroke-opacity=".16" stroke-width="7" d="M4 62L116 12M26 0L88 66"/>`;
    if (B.water === 'side') { let w = `M0 ${H}V56`; for (let x = 0; x <= W; x += 6) w += `L${x} ${n1(56 + 2.4 * Math.sin(x * 0.16))}`; g += `<path fill="#3f7fa6" fill-opacity=".5" d="${w}V${H}z"/>`; }
    const lap = p.art ? lapPath(p.art, W, H, 9) : '';
    if (B.water === 'round') g = `<path fill="#3f7fa6" fill-opacity=".42" d="M0 0h${W}v${H}H0z"/><path fill="${B.ground}" stroke="${B.ground}" stroke-width="13" stroke-linejoin="round" d="${lap}"/>`;
    return `<svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="xMidYMid slice"><path fill="#12080c" d="M0 0h${W}v${H}H0z"/>${g}${lap && lapSvg(lap)}</svg>`;
  }
  // a tower and its lit windows, sorted by the colour of the light
  function tower(x, y, w, hh, face, st, sz, lit, rnd, L) {
    for (let a = x + st * 0.6; a < x + w - sz; a += st) for (let b = y - hh + st * 0.7; b < y - st * 0.4; b += st) { const k = rnd(); if (k < lit) L[k < lit * 0.62 ? 0 : k < lit * 0.82 ? 1 : 2] += `M${n1(a)} ${n1(b)}h${sz}v${n1(sz * 1.25)}h-${sz}z`; }
    return `<path fill="${face}" d="M${n1(x)} ${n1(y)}v-${n1(hh)}h${n1(w)}v${n1(hh)}z"/>`;
  }
  const lights = L => ['#ffc684', '#ff5c76', '#fff1ea'].map((c, k) => (L[k] ? `<path fill="${c}" d="${L[k]}"/>` : '')).join('');
  function nightArt(p) {
    const rnd = F1.U.rng(p.back && p.back.water ? 41 : 23), bay = !!(p.back && p.back.water), id = bay ? 'skbay' : 'skbou';
    const sky = (a, b, c) => `<defs><linearGradient id="${id}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${a}"/><stop offset=".62" stop-color="${b}"/><stop offset="1" stop-color="${c}"/></linearGradient><radialGradient id="${id}g"><stop offset="0" stop-color="#fff" stop-opacity=".95"/><stop offset=".18" stop-color="#ff9aa8" stop-opacity=".75"/><stop offset=".5" stop-color="#ff2d4a" stop-opacity=".3"/><stop offset="1" stop-color="#ff2d4a" stop-opacity="0"/></radialGradient></defs>`;
    let o = '';
    if (!bay) { // the boulevard: towers left and right, the traffic of a night in one point
      const X = 172, Y = 118; o = sky('#1b0913', '#6a1d35', '#f0576d') + `<path fill="url(#${id})" d="M0 0h320v${Y}H0z"/>`;
      for (let i = 0; i < 7; i++) for (const s of [-1, 1]) {
        const k = i / 6, w = 13 + 46 * k, in_ = 9 + 118 * Math.pow(k, 1.6), hh = 20 + (62 + 60 * rnd()) * Math.pow(k, 0.85), L = ['', '', ''], x = s < 0 ? X - in_ - w : X + in_, st = 4 + 3.4 * k, face = ['#8a2c43', '#6d2236', '#53192a', '#3b121f', '#290d17', '#1b0a11', '#12070c'][i];
        o += tower(x, Y + 10 * k, w, hh, face, st, n1(1.3 + 1.5 * k), 0.42 + 0.2 * rnd(), rnd, L) + lights(L);
        if (i > 1 && rnd() < 0.7) o += `<path fill="${rnd() < 0.5 ? '#ff2d4a' : '#ffc684'}" d="M${n1(s < 0 ? x + w - 1.6 - k : x)} ${n1(Y + 10 * k - hh)}h${n1(1.6 + k)}v${n1(hh * 0.8)}h-${n1(1.6 + k)}z"/>`;
      }
      o += `<path fill="#0a0508" d="M0 200V${Y + 14}L${X} ${Y}L320 ${Y + 14}V200z"/>`;
      const ray = (x, w, c, a) => `<path fill="${c}" fill-opacity="${a}" d="M${X} ${Y}L${x - w} 200h${w * 2}z"/>`;
      for (const x of [14, 62, 104, 138]) o += ray(x, 15, '#ffb39a', 0.13) + ray(x, 4.5, '#ffd9c4', 0.55) + ray(x, 1.3, '#fff', 0.95);
      for (const x of [206, 244, 290, 346]) o += ray(x, 16, '#ff2d4a', 0.24) + ray(x, 5.5, '#ff2d4a', 0.85) + ray(x, 1.4, '#ffd0d6', 0.95);
      o += `<ellipse cx="${X}" cy="${Y}" rx="78" ry="26" fill="url(#${id}g)"/>`;
    } else { // the marina: towers round the water, their light in it, the road along the quay
      const Y = 104; o = sky('#0b1024', '#38305c', '#c2506b') + `<path fill="url(#${id})" d="M0 0h320v${Y}H0z"/><path fill="#0b1020" d="M0 ${Y}h320v96H0z"/>`;
      let far = '', near = '', wet = '';
      for (let x = -4, i = 0; x < 320; i++) { const w = 9 + 11 * rnd(), hh = 12 + 20 * rnd() + 10 * Math.exp(-Math.pow((x - 190) / 90, 2)); far += `M${n1(x)} ${Y}v-${n1(hh)}h${n1(w)}v${n1(hh)}z`; x += w + 1; }
      o += `<path fill="#5a3a5c" d="${far}"/>`;
      for (let x = 92, i = 0; x < 316; i++) {
        const w = 11 + 13 * rnd(), hh = 24 + 16 * rnd() + 52 * Math.exp(-Math.pow((x - 206) / 58, 2)), L = ['', '', ''];
        near += tower(x, Y, w, hh, i % 2 ? '#15121f' : '#1d1830', 4, 1.9, 0.5, rnd, L) + lights(L);
        const c = ['#ffc684', '#ff5c76', '#fff1ea', '#ffc684'][i % 4]; wet += `<path fill="${c}" fill-opacity=".3" d="M${n1(x + w * 0.3)} ${Y + 2}h${n1(w * 0.36)}v${n1(hh * 0.62)}h-${n1(w * 0.36)}z"/>`; x += w + 2 + 5 * rnd();
      }
      o += near + wet; let rip = ''; for (let y = Y + 5; y < 176; y += 4.5) rip += `M0 ${y}h320`;
      o += `<path fill="none" stroke="#0b1020" stroke-width="2.1" d="${rip}"/><path fill="none" stroke="#ffd9c4" stroke-width="1.6" d="M-4 ${Y - 5}H100"/><path fill="none" stroke="#ffd9c4" stroke-opacity=".75" stroke-width="1" d="M-6 ${Y - 5}Q16 ${Y - 40} 38 ${Y - 5}Q60 ${Y - 40} 82 ${Y - 5}M16 ${Y - 22}V${Y + 1}M60 ${Y - 22}V${Y + 1}"/>`;
      const road = d => `M-10 ${186 + d}C70 ${128 + d * 0.62} 176 ${196 + d * 0.8} 334 ${128 + d * 0.34}`;
      o += `<path fill="#0a0508" d="${road(-9)}V210H-10z"/>`;
      const trail = (d, c, core) => `<path fill="none" stroke="${c}" stroke-opacity=".22" stroke-width="10" d="${road(d)}"/><path fill="none" stroke="${c}" stroke-opacity=".9" stroke-width="2.6" d="${road(d)}"/><path fill="none" stroke="${core}" stroke-width=".9" d="${road(d)}"/>`;
      for (const d of [-2, 4]) o += trail(d, '#ffc9ae', '#fff'); for (const d of [15, 23, 33]) o += trail(d, '#ff2d4a', '#ffd0d6');
      o += `<ellipse cx="318" cy="134" rx="46" ry="20" fill="url(#${id}g)"/>`;
    }
    return `<svg viewBox="0 0 320 200" preserveAspectRatio="xMidYMax slice">${o}</svg>`;
  }
  let drawnPlaces = null; // (the pictures, once a session)
  function genPlaces(rail) {
    rail.classList.add('gn2'); rail.closest('.scr').classList.add('gn2s'); if (qa(rail, '.opt').length > 7) rail.classList.add('many');
    const all = F1.GenMenu.places(), kinds = [{ id: 'any', back: {} }].concat(all), night = p => p.back.rest === 'towers' && p.hour != null && (p.hour >= 20 || p.hour < 5);
    if (!drawnPlaces) drawnPlaces = new Map();
    qa(rail, '.gx-pic').forEach((e, k) => {
      const p = kinds[k], cv = q(e, 'canvas'); if (!p || !cv) return;
      if (!drawnPlaces.has(p.id)) drawnPlaces.set(p.id, night(p) ? nightArt(p) : placeArt(p, all));
      cv.replaceWith(h('div', 'pp', drawnPlaces.get(p.id)));
      if (night(p)) { e.classList.add('night'); q(e, 'small').textContent = 'Night race'; } else if (p.id === 'any') e.classList.add('any');
    });
    for (const b of qa(rail, '.gx-lock')) b.innerHTML = icon('unlock') + icon('lock');
    const L = qa(rail, '.li'), det = rail.classList.contains('gx-more'); if (L[0]) L[0].classList.add('l-more'); if (det && L[1]) L[1].classList.add('l-auto');
  }

  Object.assign(screens, {
    setup(scr) {
      const btn = q(scr.el, '.btn.go'), side = q(scr.el, '.weekend'), info = q(side, '.wk-info');
      if (btn) btn.classList.add('start');
      // (while a row is set its meaning stands where the summary is; at START RACE the summary is back)
      if (info) info.after(q(scr.el, '.help')); scr.fig = figure(scr, side); ends(scr, q(scr.el, '.opts'));
    },
    carsetup(scr) { q(scr.el, '.help').remove(); scr.fig = figure(scr, q(scr.el, '.weekend')); ends(scr, q(scr.el, '.opts')); },
    settings(scr, c) {
      const T = scr.sections, bar = q(scr.el, '.tabrow');
      const s = h('div', 'sects', T.names.map((n, k) => `<span class="${k === T.at ? 'on' : ''}">${calm(n)}</span>`).join(''));
      Array.from(s.children).forEach((x, k) => x.addEventListener('click', ev => { ev.stopPropagation(); if (k !== T.at) T.set(k); }));
      bar.appendChild(s); raf(() => { const x = s.children[T.at]; if (x && bar.scrollWidth > bar.clientWidth) bar.scrollLeft = x.offsetLeft - (bar.clientWidth - x.offsetWidth) / 2; }); // (on a phone the groups are wider than the page)
      const wrap = q(scr.el, '.menu-wrap'); wrap.insertBefore(bar, q(wrap, '.opts'));
      foldButtons(scr); scr.fig = figure(scr, scr.el); ends(scr, q(wrap, '.opts'));
    },
    gfxadv(scr) {
      const [a, b] = qa(scr.el, '.two .opts'), pre = a.firstElementChild, P = q(pre, '.adv-pre');
      while (b.firstChild) a.appendChild(b.firstChild); b.remove();
      const h1 = q(scr.el, '.h1'); pre.className = 'preset'; h1.appendChild(pre); pre.firstChild.textContent = 'Preset '; if (P) P.textContent = calm(P.textContent);
      foldButtons(scr); scr.fig = figure(scr, scr.el); ends(scr, a);
    },
    controls(scr, c) {
      const g = q(scr.el, '.ctl-grid'), L = qa(g, '.crumbs');
      // a column each for driving, the general keys, and the pad with the wheel
      if (!c.compact) { const col = h('div'), from = L.find(x => /gamepad/i.test(x.textContent)); let n = from; while (n) { const nx = n.nextSibling; col.appendChild(n); n = nx; } g.appendChild(col); }
      for (const x of L) { x.className = 'ch'; x.textContent = calm(x.textContent); }
      foldButtons(scr);
    },
    keys(scr) { foldButtons(scr); ends(scr, q(scr.el, '.opts')); },
    wheel(scr) {
      for (const x of qa(scr.el, '.wh-l')) x.textContent = calm(x.textContent);
      const n = q(scr.el, '.wh-dev.none .wh-name'); if (n) n.textContent = calm(n.textContent); else { scr.el.classList.add('has'); ends(scr, qa(scr.el, '.opts')[1], undefined, 0, 0, 'wr'); }
      for (const x of qa(scr.el, '.btn .arrow')) if (x.textContent === '\u2194') x.innerHTML = icon('left') + icon('right');
    },
    wheelmap(scr) { const b = qa(scr.el, '.opts .btn'); if (b.length && !doc.body.classList.contains('compact')) { const a = h('div', 'acts'); b.forEach(x => a.appendChild(x)); scr.el.appendChild(a); } },
    wheelcal(scr) { for (const x of qa(scr.el, '.wc-steps span')) x.textContent = calm(x.textContent); },
    profile(scr) {
      raf(() => { const a = q(scr.el, '.pf-tbl'), b = q(scr.el, '.pf-tro'); if (a) { const hd = q(a, 'tr'); ends(scr, a, qa(a, 'tr').filter(x => !q(x, 'th')), hd ? Math.round(hd.getBoundingClientRect().height) : 0, 0, 'pl'); } if (b) ends(scr, b, b.children, 0, 0, 'pr'); });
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
    results(scr, c) { sheet(scr); foldButtons(scr); rowsEnd(scr); },
    standings(scr, c) {
      const R = qa(scr.el, 'table.res tr'), me = q(scr.el, 'table.res tr.me'), num = x => +text(x, '.pts'), nm = x => x.children[1].textContent.trim();
      const gap = me && R[1] !== me ? num(R[1]) - num(me) : null;
      sheet(scr, null, me ? `${num(me)} points${gap ? `, ${gap} behind ${esc(nm(R[1]))}` : R[2] && gap == null ? `, ${num(me) - num(R[2])} ahead of ${esc(nm(R[2]))}` : ''}` : ''); foldButtons(scr); rowsEnd(scr);
      const m = q(scr.el, '.ch-tm'); if (m) m.textContent = m.textContent.split('/').map(x => title(x.trim())).join(', ').replace(' Points', ' points');
    },
    quali(scr, c) {
      const me = q(scr.el, 'table.res tr.me'), T = me ? me.children[3].textContent : '';
      sheet(scr, null, me ? (T === '-' ? 'No time' : `${T}${/^\+/.test(me.children[4].textContent) ? `, ${me.children[4].textContent} to the best` : ''}`) : ''); foldButtons(scr); rowsEnd(scr);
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
      // The lap is drawn as the race loads: the whole circuit faint, the part that is ready in white, its light at the
      // head (in place of the game's map in 3D, which would cost the loading time).
      const old = q(el, '.ld-3d'), o = c.opts || {}, lapEl = h('div', 'ld-lap'); if (!old) return; old.replaceWith(lapEl);
      const put = () => {
        if (lapEl.firstChild) return; let sh; try { sh = shapeOf(o.tr && o.tr.x ? o.tr : o.def.id); } catch (x) { return; }
        const m = Math.max(sh.w, sh.h) * 0.045, d = sh.P.map((v, k) => (k ? 'L' : 'M') + v[0].toFixed(1) + ' ' + v[1].toFixed(1)).join('') + 'Z', way = k => `<path class="${k}" pathLength="1" d="${d}"/>`;
        lapEl.innerHTML = `<svg viewBox="${sh.x0 - m} ${sh.y0 - m} ${sh.w + 2 * m} ${sh.h + 2 * m}" preserveAspectRatio="xMidYMid meet" style="--u:${(m * 0.035).toFixed(3)}">${way('all') + way('glow') + way('done') + way('head')}</svg>`;
      };
      lapEl.style.setProperty('--p', at); drawn = lapEl;
      if (o.tr || (F1.Premade && o.def && F1.Premade[o.def.id])) put(); else new MutationObserver(put).observe(q(el, '.ld-km'), { childList: true, characterData: true, subtree: true });
    },
    gen(scr) {
      const el = scr.el; el.classList.add('sgen');
      for (const x of qa(el, '.li')) { const f = q(x, '.flag'); if (f) f.innerHTML = icon({ NEW: 'dice', KEEP: 'save', AI: 'wheel', GO: 'go', SET: q(el, '.gx-more') ? 'track' : 'settings', AUTO: 'undo' }[f.textContent] || 'right'); }
      for (const x of qa(el, '.li .sub,.li .nm,.gen-ai span')) tidy(x);
      tidy(q(el, '.gx-stage .country'), t => t.split('/').map(x => title(x.trim())).join(', '));
      const low = () => { for (const x of qa(el, '.stats span')) { const v = calm(x.textContent); if (v !== x.textContent) x.textContent = v; } };
      low(); new MutationObserver(low).observe(q(el, '.stats'), { childList: true });
      for (const x of qa(el, '.li > .sub:last-child')) if (x.textContent) x.className = 'key';
      // (RACE THIS CIRCUIT stays in its place under the choices, however many there are)
      const rail = q(el, '.gx-rail'), race = q(rail, '.gx-go'); for (const o of qa(rail, '.opt')) if (o.children[2]) { o.classList.add('haslk'); o.children[2].classList.add('lk'); }
      if (q(rail, '.gx-pic,.gx-lock') || rail.classList.contains('gx-more')) { genPlaces(rail); if (race) raf(() => ends(scr, rail, [...rail.children].filter(x => x !== race && !x.classList.contains('gx-about')), 0, Math.round(race.getBoundingClientRect().height), 'gn')); return; }
      if (race) raf(() => ends(scr, rail, [...rail.children].filter(x => x !== race), 0, Math.round(race.getBoundingClientRect().height * 1.52), 'gn'));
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
  // on a phone the dials stand between the steering thumb and the pedals, in what is left there
  const touchK = () => { const w = G.innerWidth, room = w > G.innerHeight ? w * 0.9 - 68 - 2 * Math.min(w * 0.17, 140) - 46 : w - 24; return Math.max(0.42, Math.min(0.62, room / 560)); };
  function size(m) {
    const k = parseFloat(getComputedStyle(e.box).fontSize) / 16, u = m.touch ? touchK() : 1; zoom = zoomNow(); scale = k * u;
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
      e.msgs.textContent = ''; e.big.classList.remove('on'); e.dark = false;
      e.hints.innerHTML = m.hints.map(([k, w]) => `<div><span>${k.split(' ').map(x => (x === '/' ? '/' : `<span class="key">${x}</span>`)).join('')}</span>${upper(w)}</div>`).join('');
      size(m);
    },
    update(m) {
      const { text: T, on, style, cls } = S(), t = e.t;
      T(t.speed, m.speed); T(t.gear, m.gear); T(t.pos, 'P' + m.pos); T(t.lap, (m.tt ? 'Lap ' : 'Lap ') + m.lap);
      T(t.cur, U.fmtTime(m.time.cur)); T(t.last, U.fmtTime(m.time.last)); T(t.best, U.fmtTime(m.time.best));
      const dl = m.time.delta; T(t.delta, dl == null ? '' : U.fmtGap(dl)); on(t.delta, 'on', dl != null); on(t.delta, 'up', dl > 0);
      for (let k = 0; k < 3; k++) cls(e.sec[k], m.sectors[k] || '');
      // (two chips at the most, the pressing ones first; in the pit lane only the limiter, and no tip over the car)
      let left = 2; const chip = (x, v) => { v = !!v && left > 0; if (v) left--; on(x, 'on', v); };
      chip(e.lim, m.limiter); chip(e.bx, m.boxing && !m.inPit); chip(e.ot, m.overtake && !m.inPit); chip(e.x, m.xmode && !m.inPit); chip(e.man, m.manual && !m.inPit); on(e.ot, 'use', m.overtakeOn);
      on(doc.body, 'sk-pits', m.inPit);
      on(e.lights, 'on', m.lights.show); if (m.lights.show) e.lamp.forEach((x, k) => on(x, 'on', k < m.lights.on));
      style(e.spotL, 'opacity', m.spot.l.toFixed(2)); style(e.spotR, 'opacity', m.spot.r.toFixed(2)); on(e.spotL, 'near', m.spot.l > 0.75); on(e.spotR, 'near', m.spot.r > 0.75);
      if (m.lights.show) e.dark = m.lights.on > 2; on(e.hints, 'on', m.hintsOn && !m.touch && !e.dark); // (the keys leave the picture with the third light)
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

  // ================= the viewer's keys =================
  // The viewer writes its keys as one line of text, every frame. That line is hidden and read here: the same prompts
  // as in the menus stand in its place, written again only when the text is another one. What has a button in the
  // replay's bar is left out of the line.
  const CAPS = /^(.|WASD|SPACE|ESC|TAB|SHIFT|WHEEL|LEFT|RIGHT|DRAG|OR|ARROWS|1-0)$/, BAR = ['PLAY', 'SKIP', 'SPEED', 'EVENTS'];
  let vwEye = null, vwBody = null, vwLine = null;
  function viewerKeys() {
    const v = doc.getElementById('viewer'); if (!v || vwEye) return;
    const from = q(v, '.vw-help'); let was = null; vwLine = h('div', 'vw-keyline'); from.after(vwLine);
    const read = () => {
      const s = from.textContent; if (s === was) return; was = s;
      vwLine.innerHTML = s.split(/ {2,}/).filter(x => x && !BAR.some(b => s.startsWith('SPACE') && x.endsWith(' ' + b))).map(x => {
        const w = x.split(' '); let n = 0; while (n < w.length - 1 && CAPS.test(w[n])) n++;
        return `<span>${w.slice(0, n).map(k => (k === 'OR' ? 'or' : `<kbd class="key">${k === 'LEFT' ? icon('back') : k === 'RIGHT' ? icon('go') : esc(k.replace('-', ' to '))}</kbd>`)).join('')} ${calm(w.slice(n).join(' '))}</span>`;
      }).join('');
    };
    vwEye = new MutationObserver(read); vwEye.observe(from, { childList: true, characterData: true, subtree: true }); read();
  }
  function viewerOn() { viewerKeys(); if (!vwEye) { vwBody = new MutationObserver(() => { viewerKeys(); if (vwEye) { vwBody.disconnect(); vwBody = null; } }); vwBody.observe(doc.body, { childList: true }); } }
  function viewerOff() { for (const e of [vwEye, vwBody]) if (e) e.disconnect(); if (vwLine) vwLine.remove(); vwEye = vwBody = vwLine = null; }

  // The size of a rem on small screens hangs on the root. (A class, set when the layout changes: a :has() here made the
  // browser look at the whole page again on every figure the HUD writes, 0.4 ms a frame.)
  let small = null;
  const rootSize = () => doc.documentElement.classList.toggle('sk-small', doc.body.classList.contains('compact'));

  // ================= the skin =================
  const def = {
    id: 'streak', name: 'Streak', screens, parts,
    mount() {
      U = F1.U; D = F1.Data;
      whip = h('div'); whip.id = 'sk-whip'; const s = doc.getElementById('screens'); s.parentNode.insertBefore(whip, s); viewerOn(); rootSize(); small = new MutationObserver(rootSize); small.observe(doc.body, { attributes: true, attributeFilter: ['class'] });
    },
    unmount() { viewerOff(); if (small) small.disconnect(); small = null; doc.body.classList.remove('sk-pits'); doc.documentElement.classList.remove('sk-small'); if (whip) whip.remove(); whip = room = hot = null; if (eyes) eyes.disconnect(); if (lap) { lap(); lap = null; } },
    bg: {
      mount(host) { room = h('div', 'sb-room'); hot = h('div', 'sb-hot'); host.appendChild(room); host.appendChild(hot); host.appendChild(h('div', 'sb-load')); },
      unmount() { room = hot = null; },
      set(kind) { if (kind === 'load') at = 0; },
      progress(p) { at = p; if (drawn) drawn.style.setProperty('--p', p.toFixed(3)); },
      screen(name) { if (name !== seen) { if (seen != null) drag(); seen = name; } },
    },
    showroom: () => null, // (the car is a photograph: see carPic)
    draw: {
      trackmap: { edge: null, s1: '#fff', s2: '#fff', s3: '#fff', mono: '#fff', overtake: 'rgba(255,255,255,.6)', start: '#fff', num: '#cbbec2', font: '600 13px "Streak Sans", sans-serif' },
      thumb: { line: '#fff', start: '#ff2d4a' },
      minimap: { pad: 14, edge: 'rgba(12,5,8,.82)', edgeW: 11, line: '#fff', lineW: 3.5, start: '#fff', startL: 13, me: '#ff2d4a', meEdge: '#fff', meW: 2.5, meR: 6, carEdge: 'rgba(12,5,8,.9)', carW: 1.5, carR: 4 },
    },
    hud: HUD,
  };
  Skin.streak = { def, screens, q, qa, html, text, calm, panel, words, onFocus, pickable, facts, circuit, line, light, peek, carPic, short, trackName, MARK };
  Skin.register(def);
})(window);
