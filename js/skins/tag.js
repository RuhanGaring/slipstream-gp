// The skin "tag": a technical print. Nearly black paper with the land round the chosen circuit in contour lines, small
// plus marks where the sheet's grid crosses, and one flat red with one slant: the page's tag, and the ribbon, which is
// the circuit's own line made as wide as a road and laid across the picture. White is what is chosen; a picture at rest
// is grey print, the chosen one is in colour. Type: Archivo, wide and heavy for names. (css/skins/tag.css)
(function (G) {
  'use strict';
  const F1 = G.F1, Skin = F1.Skin, h = Skin.h, esc = Skin.esc;
  const RED = '#e2231a', PAPER = '#131314', PANEL = '#1d1d1f', SLANT = Math.tan(16 * Math.PI / 180);
  const $ = (e, s) => e.querySelector(s), $$ = (e, s) => [...e.querySelectorAll(s)];
  const small = () => document.body.classList.contains('compact') && innerHeight > innerWidth;
  // the sheet's unit: 1 at 1920 x 1080 (as --u in the css)
  const unit = () => Math.max(0.66, Math.min(2, innerWidth / 1920, innerHeight / 1080));
  const peek = id => { try { return (F1.Premade && F1.Premade[id]) || F1.Race.getTrack(id); } catch (e) { return null; } };
  const byId = id => F1.Tracks.byId(id);
  const flag = code => `<span class="flg">${F1.UI.FLAGS[code] || `<em>${code}</em>`}</span>`;

  // ================= drawing: the land, the marks, the ribbon =================
  // A circuit's line in even steps, and a softened copy for the ribbon (which is far wider than the road and cannot
  // follow every wiggle)
  const kept = new WeakMap();
  function prep(tr) {
    if (kept.has(tr)) return kept.get(tr);
    const M = 420, X = new Float64Array(M), Y = new Float64Array(M), Z = new Float64Array(M);
    for (let i = 0; i < M; i++) { const k = Math.floor(i / M * tr.N) % tr.N; X[i] = tr.x[k]; Y[i] = tr.y[k]; Z[i] = tr.z ? tr.z[k] : 0; }
    let mx = 0, my = 0, xx = 0, yy = 0, xy = 0, R = 0, seed = 0;
    for (let i = 0; i < M; i++) { mx += X[i] / M; my += Y[i] / M; }
    for (let i = 0; i < M; i++) { const a = X[i] - mx, b = Y[i] - my; xx += a * a; yy += b * b; xy += a * b; R = Math.max(R, Math.hypot(a, b)); if (i % 37 === 0) seed = (seed * 31 + Math.round(X[i] * 7 + Y[i] * 13)) >>> 0; }
    const soft = (A, s) => {
      const o = new Float64Array(M), n = Math.ceil(s * 3), w = []; let t = 0;
      for (let j = -n; j <= n; j++) { const v = Math.exp(-j * j / (2 * s * s)); w.push(v); t += v; }
      for (let i = 0; i < M; i++) { let v = 0; for (let j = -n; j <= n; j++) v += A[(i + j + M) % M] * w[j + n]; o[i] = v / t; }
      return o;
    };
    const p = { M, X, Y, Z, SX: soft(X, 2.6), SY: soft(Y, 2.6), mx, my, R, axis: 0.5 * Math.atan2(2 * xy, xx - yy), seed, best: {} };
    kept.set(tr, p); return p;
  }
  const h2 = (x, y, s) => { let n = (Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(s, 1274126177)) | 0; n = Math.imul(n ^ (n >>> 13), 1274126177); return ((n ^ (n >>> 16)) >>> 0) / 4294967296; };
  const noise = (x, y, s) => { const a = Math.floor(x), b = Math.floor(y), u = x - a, v = y - b, f = u * u * (3 - 2 * u), g = v * v * (3 - 2 * v); return (h2(a, b, s) * (1 - f) + h2(a + 1, b, s) * f) * (1 - g) + (h2(a, b + 1, s) * (1 - f) + h2(a + 1, b + 1, s) * f) * g; };
  // seen from above, turned to lie along the sheet: world to picture, the circuit inside box [x, y, w, h]
  function plan(tr, box, turn) {
    const p = prep(tr), a = -(turn == null ? p.axis : turn), c = Math.cos(a), s = Math.sin(a);
    let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9;
    for (let i = 0; i < p.M; i++) { const x = p.X[i] * c - p.Y[i] * s, y = p.X[i] * s + p.Y[i] * c; x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
    const k = Math.min(box[2] / (x1 - x0), box[3] / (y1 - y0)), ox = box[0] + (box[2] - (x1 - x0) * k) / 2 - x0 * k, oy = box[1] + (box[3] - (y1 - y0) * k) / 2 - y0 * k;
    return { k, c, s, ox, oy, x: (X, Y) => (X * c - Y * s) * k + ox, y: (X, Y) => (X * s + Y * c) * k + oy };
  }
  // As a circuit lies in the world, the way the map in the race shows it; a tall one a quarter turned in a wide box
  function upright(tr, box) {
    let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9; const st = Math.max(1, Math.floor(tr.N / 200));
    for (let i = 0; i < tr.N; i += st) { x0 = Math.min(x0, tr.x[i]); x1 = Math.max(x1, tr.x[i]); y0 = Math.min(y0, tr.y[i]); y1 = Math.max(y1, tr.y[i]); }
    return plan(tr, box, (y1 - y0) / (x1 - x0) > 1.35 && box[2] > box[3] * 1.1 ? -Math.PI / 2 : 0);
  }
  // The land in contour lines: level along the lap (its own heights, where the circuit has them), rising away from it,
  // with slow noise over that. Marching squares on a coarse grid; drawn once and kept as a picture.
  function land(g, w, hh, tr, T, o) {
    const p = prep(tr), step = o.step, nx = Math.ceil(w / step) + 2, ny = Math.ceil(hh / step) + 2, F = new Float32Array(nx * ny);
    const n = 130, px = new Float32Array(n), py = new Float32Array(n), pz = new Float32Array(n);
    for (let i = 0; i < n; i++) { const j = Math.floor(i / n * p.M); px[i] = T.x(p.X[j], p.Y[j]); py[i] = T.y(p.X[j], p.Y[j]); pz[i] = p.Z[j]; }
    const R = p.R * T.k, e2 = (R * 0.05) ** 2, sc = 1 / (R * 0.62); let z0 = 1e9, z1 = -1e9; for (const z of pz) { z0 = Math.min(z0, z); z1 = Math.max(z1, z); }
    const zk = z1 - z0 > 2 ? 5 / (z1 - z0) : 0;
    let lo = 1e9, hi = -1e9;
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
      const x = i * step, y = j * step; let q = 0, zz = 0;
      for (let k = 0; k < n; k++) { const a = x - px[k], b = y - py[k], v = 1 / (a * a + b * b + e2), v2 = v * v; q += v2; zz += v2 * pz[k]; }
      const near = -0.5 * Math.log(Math.sqrt(q / n) * e2), u = (x - T.ox) * sc, v = (y - T.oy) * sc;
      const f = F[j * nx + i] = near * 6.2 + (noise(u, v, p.seed) * 5.4 + noise(u * 2.3 + 9, v * 2.3 + 4, p.seed + 5) * 1.9) * Math.min(1, near * 1.3 + 0.15) + (zk ? (zz / q - z0) * zk : 0);
      if (f < lo) lo = f; if (f > hi) hi = f;
    }
    const thin = new Path2D(), bold = new Path2D(), cut = (a, b, L) => (L - a) / (b - a);
    for (let L = Math.ceil(lo); L < hi; L++) {
      const P = L % 5 === 0 ? bold : thin;
      for (let j = 0; j < ny - 1; j++) for (let i = 0; i < nx - 1; i++) {
        const a = F[j * nx + i], b = F[j * nx + i + 1], c = F[(j + 1) * nx + i + 1], d = F[(j + 1) * nx + i];
        const m = (a > L ? 1 : 0) | (b > L ? 2 : 0) | (c > L ? 4 : 0) | (d > L ? 8 : 0);
        if (!m || m === 15) continue;
        const x = i * step, y = j * step;
        const seg = (s, e) => { // sides: 0 top, 1 right, 2 bottom, 3 left
          const at = q => (q === 0 ? [x + cut(a, b, L) * step, y] : q === 1 ? [x + step, y + cut(b, c, L) * step] : q === 2 ? [x + cut(d, c, L) * step, y + step] : [x, y + cut(a, d, L) * step]);
          const A = at(s), B = at(e); P.moveTo(A[0], A[1]); P.lineTo(B[0], B[1]);
        };
        switch (m) { case 1: case 14: seg(3, 0); break; case 2: case 13: seg(0, 1); break; case 3: case 12: seg(3, 1); break; case 4: case 11: seg(1, 2); break; case 6: case 9: seg(0, 2); break; case 7: case 8: seg(3, 2); break; case 5: seg(3, 0); seg(1, 2); break; default: seg(0, 1); seg(3, 2); }
      }
    }
    g.lineWidth = o.w || 1; g.strokeStyle = o.line; g.stroke(thin); g.strokeStyle = o.index; g.stroke(bold);
  }
  // a small plus where the lines of the sheet's grid cross
  function marks(g, w, hh, u, line) {
    const d = 240 * u, a = 5 * u; g.beginPath();
    for (let y = 120 * u; y < hh; y += d) for (let x = 96 * u; x < w; x += d) { const X = Math.round(x) + 0.5, Y = Math.round(y) + 0.5; g.moveTo(X - a, Y); g.lineTo(X + a, Y); g.moveTo(X, Y - a); g.lineTo(X, Y + a); }
    g.lineWidth = 1; g.strokeStyle = line; g.stroke();
  }
  // the ribbon: the circuit laid on the ground and seen from low down, so it is broad in front and thin at the back
  function lay(tr, V) {
    const p = prep(tr), M = p.M, c = Math.cos(V.turn), s = Math.sin(V.turn), ct = Math.cos(V.tilt), st = Math.sin(V.tilt), D = V.dist, f = D, hw = V.w / 2, L = [], R = [];
    const at = (X, Y) => { const a = (X - p.mx) / p.R, b = (Y - p.my) / p.R, u = a * c - b * s, v = a * s + b * c, z = Math.max(0.3, D - v * st); return [u * f / z, v * ct * f / z]; };
    let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9;
    for (let i = 0; i <= M; i++) {
      const j = i % M, a = (j - 1 + M) % M, b = (j + 1) % M, dx = p.SX[b] - p.SX[a], dy = p.SY[b] - p.SY[a], l = Math.hypot(dx, dy) || 1, nx = -dy / l * hw * p.R, ny = dx / l * hw * p.R;
      const A = at(p.SX[j] + nx, p.SY[j] + ny), B = at(p.SX[j] - nx, p.SY[j] - ny); L.push(A); R.push(B);
      x0 = Math.min(x0, A[0], B[0]); x1 = Math.max(x1, A[0], B[0]); y0 = Math.min(y0, A[1], B[1]); y1 = Math.max(y1, A[1], B[1]);
    }
    return { L, R, M, box: [x0, y0, x1 - x0, y1 - y0] };
  }
  // laid to fill box [x, y, w, h]: the turn whose picture comes nearest the box's shape, broad side to the front
  function fill(tr, box, o = {}) {
    const p = prep(tr), want = box[2] / box[3], V = { tilt: o.tilt || 0.98, dist: o.dist || 1.9, w: o.w || 0.085 }, key = [want.toFixed(1), V.tilt, V.dist, V.w].join();
    if (p.best[key] == null) {
      let bs = 1e9;
      for (let k = 0; k < 20; k++) { const t = k / 20 * 2 * Math.PI, q = lay(tr, Object.assign({ turn: t }, V)), s = Math.abs(Math.log(q.box[2] / q.box[3] / want)); if (s < bs) { bs = s; p.best[key] = t; } }
    }
    const q = lay(tr, Object.assign({ turn: p.best[key] }, V)), k = (o.cover ? Math.max : Math.min)(box[2] / q.box[2], box[3] / q.box[3]);
    const ox = box[0] + (box[2] - q.box[2] * k) / 2 - q.box[0] * k, oy = box[1] + (box[3] - q.box[3] * k) / 2 - q.box[1] * k;
    for (const A of [q.L, q.R]) for (const v of A) { v[0] = v[0] * k + ox; v[1] = v[1] * k + oy; }
    return q;
  }
  // the ribbon's shape from a to b (shares of the lap), one flat area
  function ribbon(g, q, a = 0, b = 1) {
    const { L, R, M } = q; g.beginPath();
    for (let i = Math.floor(a * M), n = Math.min(M, Math.ceil(b * M)); i < n; i++) {
      const p = L[i], e = L[i + 1], r = R[i + 1], s = R[i];
      // (each piece wound the same way, so where the ribbon crosses itself it stays filled)
      if ((e[0] - p[0]) * (r[1] - p[1]) - (e[1] - p[1]) * (r[0] - p[0]) > 0) { g.moveTo(p[0], p[1]); g.lineTo(e[0], e[1]); g.lineTo(r[0], r[1]); g.lineTo(s[0], s[1]); } else { g.moveTo(p[0], p[1]); g.lineTo(s[0], s[1]); g.lineTo(r[0], r[1]); g.lineTo(e[0], e[1]); }
      g.closePath();
    }
    g.fill();
  }
  // the line itself, from above
  function line(g, tr, T, a = 0, b = 1) {
    g.beginPath(); const n0 = Math.floor(a * tr.N), n1 = Math.ceil(b * tr.N), st = Math.max(1, Math.floor(tr.N / 700));
    for (let i = n0; i < n1; i += st) { const k = i % tr.N; g.lineTo(T.x(tr.x[k], tr.y[k]), T.y(tr.x[k], tr.y[k])); }
    { const k = n1 % tr.N; g.lineTo(T.x(tr.x[k], tr.y[k]), T.y(tr.x[k], tr.y[k])); }
    if (a === 0 && b === 1) g.closePath();
    g.lineJoin = 'round'; g.lineCap = 'butt'; g.stroke();
  }
  // a bar across the line where the lap starts
  function startBar(g, tr, T, len, w, col) {
    const x = T.x(tr.x[0], tr.y[0]), y = T.y(tr.x[0], tr.y[0]), dx = tr.tx[0] * T.c - tr.ty[0] * T.s, dy = tr.tx[0] * T.s + tr.ty[0] * T.c;
    g.save(); g.translate(x, y); g.rotate(Math.atan2(dy, dx)); g.fillStyle = col; g.fillRect(-w / 2, -len / 2, w, len); g.restore();
  }

  // Canvases that know how to draw themselves: sharp for the screen they are on, again when the window changes, and
  // when they come into view for the first time (one in a tab that is shut has no size yet)
  const boards = new Set();
  function board(cls, draw) {
    const cv = h('canvas', cls);
    cv.paint = force => {
      const w = cv.clientWidth, hh = cv.clientHeight; if (!w || !hh || !cv.isConnected) return;
      const d = Math.min(1.5, G.devicePixelRatio || 1), key = w + 'x' + hh + '@' + d;
      if (!force && cv._key === key) return; cv._key = key;
      cv.width = Math.round(w * d); cv.height = Math.round(hh * d);
      const g = cv.getContext('2d'); g.setTransform(d, 0, 0, d, 0, 0); draw(g, w, hh, unit());
    };
    boards.add(cv); requestAnimationFrame(() => cv.paint());
    return cv;
  }
  const repaint = force => { for (const c of boards) if (c.isConnected) c.paint(force); else if (c._key) boards.delete(c); };
  let rs = 0; const onSize = () => { clearTimeout(rs); rs = setTimeout(() => { Paper.draw(); repaint(); for (const f of fits) if (f.list.isConnected) f(); else fits.delete(f); }, 120); };

  // ================= the paper behind the menus =================
  const Paper = {
    cv: null, id: null, key: '',
    // the land of this circuit from now on
    set(id) { if (id && id !== this.id && peek(id)) { this.id = id; this.draw(); } },
    draw() {
      const cv = this.cv; if (!cv) return;
      const W = innerWidth, H = innerHeight, d = Math.min(1.5, G.devicePixelRatio || 1), key = [this.id, W, H, d].join();
      if (key === this.key) return; this.key = key;
      cv.width = Math.round(W * d); cv.height = Math.round(H * d);
      const g = cv.getContext('2d'), u = unit(), tr = peek(this.id || 'kestrel'); g.setTransform(d, 0, 0, d, 0, 0);
      g.fillStyle = PAPER; g.fillRect(0, 0, W, H); if (!tr) return;
      const wide = W > H;
      land(g, W, H, tr, plan(tr, wide ? [W * 0.3, H * 0.1, W * 0.66, H * 0.8] : [W * 0.06, H * 0.2, W * 0.88, H * 0.6]), { step: Math.max(9, 15 * u), line: '#222225', index: '#2d2d31' });
      marks(g, W, H, u, '#4c4c52');
    },
  };
  // the circuit the menus are about: the one picked, else the next race
  function current() {
    const f = F1.Game.flow || {}; if (f.track && peek(f.track)) return f.track;
    const c = F1.Game.champSaved && (F1.Game.champSaved('career') || F1.Game.champSaved('champ')); if (c && F1.Tracks.DEFS[c.round]) return F1.Tracks.DEFS[c.round].id;
    const D = F1.Game.daily && F1.Game.daily(); return D ? D.track : F1.Tracks.DEFS[0].id;
  }

  // ================= pieces =================
  const KIND = { race: 'Quick race', weekend: 'Grand Prix weekend', champ: 'Championship', career: 'Career', tt: 'Time trial', spectate: 'Spectate' };
  const tag = text => h('div', 'tg-tag', `<span>${text}</span>`);
  const mark = '<b class="tg-slip" data-t="SLIPSTREAM">SLIPSTREAM</b><i>GRAND PRIX</i>';
  // The split sheet's picture: grey ground with the land on it, cut at the slant, the circuit's ribbon across it and
  // over the cut, and the car in front. show({ track, team }) changes them.
  function ground(g, w, hh, u, tr, a, b) {
    g.save(); g.beginPath(); g.moveTo(a, 0); g.lineTo(w, 0); g.lineTo(w, hh); g.lineTo(b, hh); g.closePath(); g.clip();
    g.fillStyle = '#242427'; g.fillRect(0, 0, w, hh);
    if (tr) land(g, w, hh, tr, plan(tr, [w * 0.3, hh * 0.1, w * 0.66, hh * 0.8]), { step: Math.max(9, 15 * u), line: '#323236', index: '#404046', w: Math.max(1, 1.2 * u) });
    g.restore();
  }
  // (over the cut, but clear of the words beside it: less far at the top, where they stand)
  function across(q, b, hh, u, over) {
    let d = 0; for (const A of [q.L, q.R]) for (const v of A) d = Math.max(d, b + (hh - v[1]) * SLANT - over * u + 110 * u * (1 - v[1] / hh) - v[0]);
    if (d) for (const A of [q.L, q.R]) for (const v of A) v[0] += d;
    return q;
  }
  function picture(o = {}) {
    const el = h('div', 'tg-pic' + (o.cls ? ' ' + o.cls : '')); let now = { track: null, team: null };
    const cut = (w, hh) => { const c = small(); return c ? [0, 0] : [w * (o.cut || 0.365) + hh * SLANT, w * (o.cut || 0.365)]; };
    const back = board('gr', (g, w, hh, u) => {
      const [a, b] = cut(w, hh); ground(g, w, hh, u, peek(now.track), a, b);
    });
    const band = board('rb', (g, w, hh, u) => {
      const tr = peek(now.track); if (!tr) return;
      const [, b] = cut(w, hh), low = el.low, box = small() ? [w * 0.03, hh * 0.06, w * 1.02, hh * 0.9] : o.box ? o.box(w, hh, u) : low ? [b + 90 * u, hh * 0.05, w - b, hh * 0.52] : [b - 30 * u, hh * 0.07, w - b + 190 * u, hh * 0.8];
      const q = small() ? fill(tr, box) : across(fill(tr, box), b, hh, u, o.over || 150);
      if (o.open) { g.strokeStyle = '#fff'; g.lineWidth = Math.max(1.5, 3 * u); g.setLineDash([22 * u, 16 * u]); for (const A of [q.L, q.R]) { g.beginPath(); for (const v of A) g.lineTo(v[0], v[1]); g.stroke(); } g.setLineDash([]); return; }
      g.fillStyle = o.color ? o.color() : RED; ribbon(g, q);
    });
    const car = h('img', 'car'); car.alt = ''; car.draggable = false;
    el.append(back, band, car);
    el.show = (track, team) => {
      if (track && track !== now.track) { now.track = track; back.paint(true); band.paint(true); }
      if (team != null && team !== now.team) { now.team = team; car.src = hero(team); }
    };
    el.band = band; return el;
  }
  const hero = team => Skin.car(team, 'front34');

  const LOOP = '<svg viewBox="0 0 24 16" width="100%" height="100%" aria-hidden="true"><rect width="24" height="16" fill="#fff"/><path d="M6 11.5 4.5 7 8 4l5 1.5L18 4l1.8 3.6L15 9.5l-2 2.5z" fill="none" stroke="#131314" stroke-width="2" stroke-linejoin="round"/></svg>';
  // A list longer than its place ends on a whole row, and says that it goes on
  function whole(list) {
    const more = h('div', 'tg-more', Skin.icon('down')); list.after(more);
    const see = () => more.classList.toggle('on', list.scrollTop + list.clientHeight < list.scrollHeight - 4);
    const fit = () => {
      if (!list.isConnected || small()) return; list.style.maxHeight = ''; const H = list.clientHeight; if (list.scrollHeight > H + 2) {
        const y0 = list.getBoundingClientRect().top - list.scrollTop; let end = 0;
        for (const c of list.children) { const b = c.getBoundingClientRect(); if (!b.height || c.matches('.sec, .crumbs')) continue; if (b.bottom - y0 <= H + 1) end = b.bottom - y0; else break; }
        if (end) list.style.maxHeight = Math.ceil(end) + 'px';
      }
      see();
    };
    list.addEventListener('scroll', see, { passive: true }); fits.add(fit); requestAnimationFrame(fit); fit.list = list;
  }
  const fits = new Set();

  // ================= screens =================
  const S = {};
  const TAGS = { welcome: 'First start', offers: 'Career' };
  // Every screen: the page's tag (what you are in) and its title in the sheet's corner
  S['*'] = (scr, ctx) => {
    const el = scr.el;
    if (!$(el, '.tg-tag') && !['main', 'title', 'loading'].includes(ctx.id)) {
      const c = $(el, '.crumbs'), t = c ? words(c.textContent) : ''; if (c) c.remove();
      el.prepend(tag(t || TAGS[ctx.id] || 'Slipstream'));
    }
    $$(el, '.flg.gen').forEach(f => { f.innerHTML = LOOP; });
    Paper.set(current());
  };

  S.title = scr => {
    const el = scr.el, pic = picture({ cut: 0.3, cls: 'big' }), press = $(el, '.press'), legal = $(el, '.legal'), L = F1.Game.lastRun && F1.Game.lastRun();
    $(el, '.stage').className = 'tg-title'; const t = $(el, '.tg-title');
    t.innerHTML = `<h1>${mark}</h1>`; t.append(press);
    el.prepend(pic); pic.show(current(), L ? L.team : 1); legal.classList.add('tg-legal');
  };

  S.main = (scr, ctx) => {
    const el = scr.el, g = F1.Game, hub = $(el, '.hub'), D = g.daily && g.daily(), career = g.champSaved('career'), champ = g.champSaved('champ'), last = g.lastRun && g.lastRun();
    const team0 = last ? last.team : g.flow.team || 1, round = c => c && !c.offers && F1.Tracks.DEFS[c.round] ? F1.Tracks.DEFS[c.round].id : null;
    // what the picture shows for each choice: its circuit and its car
    const about = id => {
      id = id.replace(/-(r|s|new)$/, '');
      if (/^trk-/.test(id)) return [id.slice(4) === 'gen' ? null : id.slice(4), team0];
      if (id === 'career') return [round(career) || F1.Tracks.DEFS[0].id, career ? career.flow.team : F1.Data.TEAMS.length - 1];
      if (id === 'champ') return [round(champ) || F1.Tracks.DEFS[0].id, champ ? champ.flow.team : team0];
      if (id === 'last' && last) return [last.track, last.team];
      if (id === 'daily' && D) return [D.track, D.team];
      return [null, team0];
    };
    const base = round(career) || round(champ) || (last && !/^gen/.test(last.track) && last.track) || (D && D.track) || F1.Tracks.DEFS[0].id;
    hub.classList.remove('stage');
    const top = $(el, '.hub-top'); $(top, '.hub-brand').outerHTML = `<div class="tg-tag brand"><span>${mark}</span></div>`;
    const pic = picture(); hub.prepend(pic); const cap = h('div', 'tg-cap'); pic.append(cap);
    const panes = scr.tabs.panes;
    panes.forEach((pane, k) => {
      const tiles = $(pane, '.tiles'), band = $(pane, '.band'), words = h('div', 'tg-words'), say = h('div', 'tg-say');
      scr.items.forEach(it => {
        if (it.tab !== k || !it.el.classList.contains('htile')) return;
        const q = s => { const x = $(it.el, s); return x ? x.innerHTML : ''; };
        it.say = { text: q('.t-text'), stats: q('.t-stats'), foot: $$(it.el, '.t-log, .t-next').map(x => x.outerHTML).join('') };
        it.el.className = 'tg-w'; it.el.innerHTML = `<b>${q('.t-title')}</b><small>${it.say.text}</small>`; words.append(it.el);
      });
      tiles.replaceWith(words); words.after(say);
      pane.classList.add('p' + k); if (band) pane.append(band);
      pane._say = say;
    });
    // RACE: the circuits as a sheet of their lines
    const sheet = $(panes[1], '.bd-rail');
    if (sheet) $$(sheet, '.ctile').forEach((c, k) => {
      const it = scr.items.find(i => i.el === c), id = it.id.slice(4), tr = id === 'gen' ? null : peek(id), cv = $(c, 'canvas');
      if (cv && tr) cv.replaceWith(board('', (g2, w, hh, u) => { g2.lineWidth = Math.max(2, 3.2 * u); g2.strokeStyle = '#fff'; const T = upright(tr, [32 * u, 8 * u, w - 40 * u, hh - 16 * u]); line(g2, tr, T); startBar(g2, tr, T, 13 * u, 3 * u, RED); }));
      if (id === 'gen') $(c, '.c-plus').innerHTML = Skin.icon('plus');
    });
    if (sheet) sheet.classList.remove('bd-rail'), sheet.classList.add('tg-sheet');
    // HOME: the race of the day on a strip over the cut
    const day = $(panes[0], '.bd-day');
    if (day && D) {
      const def = byId(D.track), done = F1.Profile.get().daily[D.key], tr = peek(D.track), m = $(day, '.bd-cd');
      day.className = 'tg-day'; day.innerHTML = `<div class="lab"><b>Daily race</b></div><div class="txt"><b>${def.name}</b><span>${D.teamName}, ${D.laps} laps from P${D.grid}</span></div><div class="st"><b>${done ? 'P' + done : 'Not raced'}</b></div>`;
      $(day, '.lab').append(m); day.insertBefore(board('', (g2, w, hh, u) => { g2.lineWidth = Math.max(2, 3 * u); g2.strokeStyle = '#fff'; line(g2, tr, upright(tr, [4, 4, w - 8, hh - 8])); }), $(day, '.txt'));
      m.textContent = m.textContent.toLowerCase().replace(/^n/, 'N').replace(/(\d+)h/, '$1 h').replace(/(\d+)m/, '$1 min');
    }
    // SEASONS and OPTIONS: what is under way on a strip under the car
    for (const k of [2, 3]) { const b = $(panes[k], '.band'); if (b) b.classList.add('tg-under'); }
    $$(panes[2], '.bd-cal li').forEach((li, k) => { li.prepend(h('span', 'n', li.classList.contains('done') ? Skin.icon('check') : k + 1)); });
    let was = null;
    const look = it => {
      const say = panes[it.tab]._say, [t, team] = about(it.id), id = t || base, d = byId(id);
      if (it.say) say.innerHTML = `<p>${it.say.text}</p>` + (it.say.stats ? `<div class="stats">${it.say.stats}</div>` : '') + it.say.foot;
      else if (/^trk-/.test(it.id)) say.innerHTML = '<p>Straight to team select.</p>';
      else if (it.id === 'daily') say.innerHTML = `<p>${byId(D.track).name} in the ${D.teamName}, ${D.laps} laps from P${D.grid}.</p>`;
      hub.dataset.tab = it.tab;
      const low = it.tab > 1; if (low !== !!pic.low) { pic.low = low; pic.band.paint(true); }
      if (id + team !== was) { was = id + team; pic.show(id, team); cap.innerHTML = `${flag(d.flag)}<b>${d.name}</b>`; }
      requestAnimationFrame(() => repaint());
    };
    for (const it of scr.items) { const f = it.onFocus; it.onFocus = () => { if (f) f(); look(it); }; }
    scr.pickable = false;
    Paper.set(base);
  };

  // the selection screens' header: the tag and the way to the race
  const Parts = {};
  Parts.header = (el, d) => {
    el.innerHTML = `<ol class="steps">${d.steps.map((s, k) => `<li class="${k < d.at ? 'done' : k === d.at ? 'cur' : ''}"><b>${k < d.at ? Skin.icon('check') : k + 1}</b>${s}</li>`).join('')}</ol>`;
    el.append(tag(`${KIND[d.kind] || 'Quick race'}${d.mode && d.step !== 'mode' ? `<em>${d.mode === 'sim' ? 'Simulation' : 'Arcade'}</em>` : ''}`));
    el.lastChild.classList.toggle('long', el.lastChild.textContent.length > 20);
  };
  Parts.foot = (el, d) => {
    for (const s of el.children) {
      const k = $(s, '.key'), t = s.lastChild; if (!k) continue;
      if (d.pad && /^[ABXY]$/.test(k.textContent.trim())) k.classList.add('pad');
      if (t && t.nodeType === 3) t.data = t.data.trim().replace(/^./, c => c.toUpperCase());
    }
  };

  // ---------- team, driver ----------
  // the car is the live one on its turntable where the game has 3D, else its photograph; the wall behind it is the
  // ribbon of the circuit about to be raced, in the team's paint
  const paint = t => { const k = Skin.team(t); return lumOf(k.main || t.base) < 0.03 ? t.accent : k.main || t.base; };
  const TEAMBOX = (w, hh, u) => [w * 0.41, hh * 0.1, w * 0.66, hh * 0.62];
  // the same sheet as the wall behind the live car: the paper and the land are kept, only the ribbon is new with a team
  const room = { cv: null, key: '' };
  function roomPaint(g, w, hh, team) {
    const u = Math.min(w / 1920, hh / 1080), tr = peek(current()), key = [current(), w, hh].join(), a = w * 0.35 + hh * SLANT, b = w * 0.35;
    if (key !== room.key) {
      room.key = key; const c = room.cv = room.cv || h('canvas'); c.width = w; c.height = hh; const x = c.getContext('2d');
      x.fillStyle = PAPER; x.fillRect(0, 0, w, hh);
      if (tr) land(x, w, hh, tr, plan(tr, [w * 0.3, hh * 0.1, w * 0.66, hh * 0.8]), { step: Math.max(9, 15 * u), line: '#222225', index: '#2d2d31' });
      marks(x, w, hh, u, '#4c4c52'); ground(x, w, hh, u, tr, a, b);
    }
    g.drawImage(room.cv, 0, 0); if (!tr) return;
    g.fillStyle = paint(team); ribbon(g, across(fill(tr, TEAMBOX(w, hh, u)), b, hh, u, 190));
  }
  // (so far away that the turning car stays between the list and the right edge at every angle, 16:10 too)
  const VIEW3 = { pos: [8.06, 2.99, 13.26], at: [0, 0.42, 0], fov: 25, spin: 0.16, shift: [0.192, 0.1], glow: 0, ring: 0, exp: 1.2, vignette: 0, paint: (...a) => { room.at = 1; roomPaint(...a); }, mirror: 0.1, shade: 0.9 };
  const lumOf = hex => { const n = parseInt(hex.slice(1), 16), c = [n >> 16, (n >> 8) & 255, n & 255].map(v => { v /= 255; return v <= 0.04 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }); return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]; };
  function wall(scr, ctx, teamOf) {
    let t = teamOf();
    const pic = picture({ cls: 'solo', cut: 0.35, over: 190, color: () => paint(F1.Data.TEAMS[t]), box: TEAMBOX });
    // (with the live car: the photograph stands on a print of the same wall whenever the showroom does not draw or its car is
    // not ready, as just after a race)
    if (ctx.live3d && !ctx.compact) {
      const back = board('gr', (g, w, hh) => roomPaint(g, w, hh, F1.Data.TEAMS[t])); pic.prepend(back); let off = 0;
      room.at = 0; F1.R3Show.repaint();
      const T = setInterval(() => {
        if (!scr.el.isConnected) return clearInterval(T);
        const live = room.at && F1.R3Show.shown !== false; off = live ? off + 1 : 0;
        if (!live && !pic.isConnected) { scr.el.prepend(pic); back.paint(true); pic.show(current(), t); } else if (off > 1 && pic.isConnected) pic.remove();
      }, 150);
      return k => { t = k; if (pic.isConnected) { back.paint(true); pic.band.paint(true); pic.show(null, k); } };
    }
    scr.el.prepend(pic); pic.show(current(), t);
    return k => { if (k !== t) { t = k; pic.band.paint(true); pic.show(null, k); } };
  }
  Parts.teamcard = (el, { team: t, driver }) => {
    const m = $$(el, '.mtr').map(x => x.outerHTML).join('');
    el.innerHTML = `<div class="tc-h"><h2>${t.name}</h2><p>${t.engine} power unit</p></div><div class="tc-mtr">${m}</div><div class="tc-drv">${t.drivers.map((d, i) => `<div class="dc${driver === i ? ' sel' : ''}"><b>${d[3]}</b><span>${d[0]}<strong>${d[1]}</strong></span></div>`).join('')}</div>`;
  };
  S.team = (scr, ctx) => {
    const el = scr.el, set = wall(scr, ctx, () => F1.Game.flow.team || 0), list = $(el, '.tm-list');
    scr.items.forEach((it, k) => {
      const t = F1.Data.TEAMS[k];
      it.el.className = 'tg-car'; it.el.innerHTML = `<b>${t.name}</b><span>${t.rating}</span><img src="${Skin.car(t, 'side')}" alt="" draggable="false">`;
      const f = it.onFocus; it.onFocus = () => { f(); if (set) set(k); };
    });
    list.className = 'tg-cars'; scr.nav = 'grid'; scr.cols = 2;
  };
  S.driver = (scr, ctx) => {
    const el = scr.el, T = F1.Game.flow.team || 0, t = F1.Data.TEAMS[T]; wall(scr, ctx, () => T);
    scr.items.forEach((it, i) => {
      const d = t.drivers[i];
      it.el.className = 'tg-drv'; it.el.innerHTML = `<i>${d[3]}</i><span>${d[0]}<b>${d[1]}</b></span>`;
    });
    const l = $(el, '.dr-list'); l.className = 'tg-drvs';
  };

  // ---------- the circuit as a print: its line in red over its own land, corners numbered, overtake stretches dashed ----------
  function chart(o) {
    let id = null;
    const cv = board('tg-chart', (g, w, hh, u) => {
      const tr = id && peek(id), c = o.cut == null ? 0 : o.cut, b = w * c, a = b + hh * SLANT;
      g.save(); if (c) { g.beginPath(); g.moveTo(a, 0); g.lineTo(w, 0); g.lineTo(w, hh); g.lineTo(b, hh); g.closePath(); g.clip(); }
      g.fillStyle = '#242427'; g.fillRect(0, 0, w, hh);
      if (!tr) { g.restore(); return; }
      const T = upright(tr, o.box(w, hh, u));
      land(g, w, hh, tr, T, { step: Math.max(8, 14 * u), line: '#36363b', index: '#47474d', w: Math.max(1, 1.2 * u) }); g.restore();
      const k = (o.k || 1) * u, W = Math.max(5, 17 * k);
      g.strokeStyle = PAPER; g.lineWidth = W + 10 * k; line(g, tr, T); g.strokeStyle = RED; g.lineWidth = W; line(g, tr, T);
      // where Overtake may be used: dashes down the middle
      g.strokeStyle = '#fff'; g.lineWidth = Math.max(1.5, 3.4 * k); g.setLineDash([9 * k, 7 * k]);
      for (const z of tr.drs || []) { const A = z.act / tr.L, B = z.end / tr.L; line(g, tr, T, A, B < A ? B + 1 : B); }
      g.setLineDash([]); startBar(g, tr, T, W + 16 * k, Math.max(3, 7 * k), '#fff');
      if (!tr.apexes || o.bare || (document.body.classList.contains('compact') && hh < innerHeight * (window.devicePixelRatio || 1) * 0.5 && innerWidth > innerHeight)) return;
      g.font = `750 ${Math.max(11, 16 * k)}px Archivo`; g.textAlign = 'center'; g.textBaseline = 'middle'; const put = [], R = Math.max(9, 13 * k);
      tr.apexes.forEach((x, n) => {
        const i = x.i, s = x.k > 0 ? -1 : 1, nx = -tr.ty[i] * s, ny = tr.tx[i] * s;
        for (const q of [1, -1]) {
          const d = (W / 2 + R + 6 * k) / T.k, X = T.x(tr.x[i] + nx * d * q, tr.y[i] + ny * d * q), Y = T.y(tr.x[i] + nx * d * q, tr.y[i] + ny * d * q);
          if (put.some(p => Math.hypot(p[0] - X, p[1] - Y) < R * 1.9)) continue;
          // (off the line itself: another stretch may run close by)
          let hit = false; for (let j = 0; j < tr.N; j += 6) if (Math.hypot(T.x(tr.x[j], tr.y[j]) - X, T.y(tr.x[j], tr.y[j]) - Y) < W / 2 + R * 0.72) { hit = true; break; }
          if (hit) continue; put.push([X, Y]);
          g.fillStyle = PAPER; g.fillRect(X - R, Y - R * 0.8, 2 * R, 1.6 * R); g.fillStyle = '#fff'; g.fillText(n + 1, X, Y + k); break;
        }
      });
    });
    cv.show = t => { if (t !== id) { id = t; cv.paint(true); } };
    return cv;
  }
  const KEY = '<div class="tg-key"><span class="s">Start</span><span class="o">Overtake</span></div>';

  // ---------- circuits ----------
  S.track = (scr, ctx) => {
    const el = scr.el, wrap = $(el, '.trk'), rail = $(el, '.rail'), ALL = F1.Tracks.DEFS.concat(F1.Tracks.REAL || []);
    const map = chart({ cut: small() ? 0 : 0.385, box: (w, hh, u) => (small() ? [w * 0.1, hh * 0.12, w * 0.8, hh * 0.76] : [w * 0.5, hh * 0.15, w * 0.42, hh * 0.49]) });
    const pic = h('div', 'tg-pic map'); pic.append(map); pic.insertAdjacentHTML('beforeend', KEY); el.prepend(pic);
    const head = h('h1', 'pg-t', 'Choose your circuit'); wrap.before(head);
    wrap.classList.add('tg-strip'); rail.className = 'tg-sheet pick';
    scr.items.forEach((it, k) => {
      const d = ALL[k], f = it.onFocus, cv = $(it.el, 'canvas'), tr = d && peek(d.id); it.el.classList.add('ctile');
      cv.classList.add('own');
      if (tr) cv.after(board('', (g, w, hh, u) => { g.lineWidth = Math.max(2, 3 * u); g.strokeStyle = '#fff'; const T = upright(tr, [32 * u, 6 * u, w - 38 * u, hh - 12 * u]); line(g, tr, T); startBar(g, tr, T, 12 * u, 3 * u, RED); }));
      else if (!d) cv.after(h('div', 'c-plus', Skin.icon('plus')));
      it.onFocus = () => { f(); pic.classList.toggle('none', !d); if (d) { map.show(d.id); Paper.id = d.id; } };
    });
    if (!ctx.compact) { scr.nav = 'grid'; scr.cols = 4; }
    // (a phone's sheet is only as long as it is once its lines are drawn: then the chosen one into sight)
    else setTimeout(() => { const f = $(rail, '.f'); if (f && el.isConnected) f.scrollIntoView({ block: 'nearest' }); }, 260);
  };

  // ---------- the generator ----------
  // capitals written plainly: drivers, teams and circuits keep theirs
  let PROPER = null;
  const plain = t => {
    if (!PROPER) { PROPER = ['Q1', 'Q2', 'Q3', 'AI', 'P1', 'DNF']; for (const T of F1.Data.TEAMS) PROPER.push(T.name, ...T.drivers.flatMap(d => [d[0], d[1]])); for (const D of F1.Tracks.DEFS) PROPER.push(D.name); }
    let s = lower(t.replace(/\s+\/\s+/g, ', ').replace(/\s+/g, ' ').trim());
    for (const n of PROPER) { const k = s.toLowerCase().indexOf(n.toLowerCase()); if (k >= 0 && !/[a-z]/i.test(s[k - 1] || ' ') && !/[a-z]/i.test(s[k + n.length] || ' ')) s = s.slice(0, k) + n + s.slice(k + n.length); }
    return s;
  };
  const lower = t => t.toLowerCase().replace(/^./, c => c.toUpperCase());
  function rowsOf(el) { $$(el, '.li').forEach(x => { const n = $(x, '.nm'); if (n) { n.dataset.label = ''; n.classList.toggle('asis', /AI/.test(n.textContent)); } }); }
  S.gen = (scr, ctx) => {
    const el = scr.el, stage = $(el, '.gx-stage'), box = $(el, '.gx-map'), name = $(stage, 'h2');
    const map = chart({ box: (w, hh, u) => [w * 0.09, hh * 0.1, w * 0.82, hh * 0.8], k: 0.9 });
    $(box, 'canvas').classList.add('own'); box.prepend(map); box.insertAdjacentHTML('beforeend', KEY); rowsOf(el);
    const see = () => { const id = F1.Game.flow.track; if (id && !box.classList.contains('busy')) map.show(id); };
    const ob = new MutationObserver(see); ob.observe(box, { attributes: true, attributeFilter: ['class'] }); ob.observe(name, { childList: true, characterData: true, subtree: true }); see();
    // what the drivers have learnt of it, in plain words
    const ai = $(el, '.gen-ai span'), say = () => { const t = ai.textContent.split(/\s{2,}/).map((x, k) => (k ? x : plain(x))).join(' '); if (t !== ai.textContent) ai.textContent = t; };
    new MutationObserver(say).observe(ai, { childList: true, characterData: true, subtree: true }); say();
    if (!F1.GenMenu || !$(el, '.gx-id')) return;
    // the places as prints of their land, the two night cities with their lights on
    el.classList.add('gx2'); const big = t => t.replace(/\b[a-z]/g, c => c.toUpperCase()), flow = F1.Game.flow, all = F1.GenMenu.places();
    $$(el, '.gx-pic').forEach((c, k) => {
      const p = all[k - 1]; $(c, 'canvas').classList.add('own'); $(c, 'b').textContent = big($(c, 'b').textContent); if (!p) { c.classList.add('any'); $(c, 'small').textContent = `Any of the ${all.length} places`; return; }
      const city = p.back.rest === 'towers', tr = p.art && fromPts(p.art); c.classList.toggle('city', city);
      c.prepend(board('pp', (g, w, hh, u) => { (city ? skyline : plot)(g, w, hh, u, p); if (tr) lapOver(g, w, hh, u, tr, city); }));
      if (p.hour != null && (p.hour >= 20 || p.hour < 5)) $(c, 'b').after(h('em', '', 'Night race'));
    });
    // where the map is, in plain words: names keep their capitals
    const sub = $(stage, '.country'), where = () => {
      const t = sub.textContent; if (!t.includes('/')) return; const d = flow.track && F1.Tracks.byId(flow.track), N = [d && d.country, ...all.map(p => p.name), 'Classic Layout'].filter(Boolean);
      sub.textContent = t.split('/').map(x => { x = x.trim(); const n = N.find(q => q.toUpperCase() === x); return n ? big(n) : x.toLowerCase(); }).filter(Boolean).join(', ').replace(/^./, c => c.toUpperCase());
    };
    new MutationObserver(where).observe(sub, { childList: true, characterData: true, subtree: true }); where();
  };
  // a lap over its print
  function lapOver(g, w, hh, u, tr, city) {
    const T = upright(tr, city ? [w * 0.36, hh * 0.13, w * 0.56, hh * 0.68] : [w * 0.16, hh * 0.15, w * 0.68, hh * 0.7]); g.lineJoin = g.lineCap = 'round';
    g.strokeStyle = city ? '#131316' : '#242428'; g.lineWidth = Math.max(5, (city ? 11 : 9) * u); line(g, tr, T); g.strokeStyle = '#fff'; g.lineWidth = Math.max(2, (city ? 4.5 : 3.5) * u); line(g, tr, T);
  }
  // the land of a place in greys: trees, houses, water, peaks, dunes, runways
  function plot(g, w, hh, u, p) {
    const B = p.back, r = F1.U.rng(p.id.length * 131 + p.id.charCodeAt(0)), W = '#3b4048', D = '#3d3d43';
    g.fillStyle = '#29292d'; g.fillRect(0, 0, w, hh); g.fillStyle = D; g.strokeStyle = D; g.lineWidth = Math.max(1, 1.6 * u);
    const each = (n, f) => { for (let i = 0; i < n; i++) f(r() * w, r() * hh); };
    if (B.rest === 'trees' || B.rest === 'forest') each(B.rest === 'forest' ? 120 : 34, (x, y) => { g.beginPath(); g.arc(x, y, (2.4 + 1.6 * r()) * u, 0, 7); g.fill(); });
    else if (B.rest === 'houses') for (let x = 4 * u; x < w; x += 15 * u) for (let y = 4 * u; y < hh; y += 12 * u) { if (r() < 0.72) g.fillRect(x, y, (7 + 5 * r()) * u, (5 + 4 * r()) * u); }
    else if (B.rest === 'peaks') for (let k = 0; k < 4; k++) { const x = w * (0.12 + 0.27 * k), y = hh * (k % 2 ? 0.3 : 0.62); for (let q = 1; q < 6; q++) { g.beginPath(); g.ellipse(x, y, q * 9 * u, q * 6.5 * u, 0.5, 0, 7); g.stroke(); } }
    else if (B.rest === 'runways') { g.lineWidth = 9 * u; for (const q of [[-0.05, 0.92, 1.05, 0.2], [0.16, -0.1, 0.8, 1.1]]) { g.beginPath(); g.moveTo(q[0] * w, q[1] * hh); g.lineTo(q[2] * w, q[3] * hh); g.stroke(); } }
    else if (!B.water || p.id === 'dunes') for (let k = 0; k < 9; k++) { g.beginPath(); for (let x = 0; x <= w; x += 4) g[x ? 'lineTo' : 'moveTo'](x, hh * (k + 0.5) / 9 + Math.sin(x / (17 * u) + k * 1.7) * 4 * u); g.stroke(); }
    g.fillStyle = W; if (B.water === 'side') { g.beginPath(); g.moveTo(0, hh); for (let x = 0; x <= w + 6; x += 6) g.lineTo(x, hh * 0.8 + Math.sin(x / (14 * u)) * 2.5 * u); g.lineTo(w, hh); g.fill(); }
    if (B.water === 'round') { g.fillRect(0, 0, w, hh); g.fillStyle = '#29292d'; const T = upright(fromPts(p.art), [w * 0.16, hh * 0.15, w * 0.68, hh * 0.7]); g.strokeStyle = '#29292d'; g.lineWidth = 26 * u; g.lineJoin = 'round'; line(g, fromPts(p.art), T); }
  }
  // a city at night: towers with their windows lit; signs along a boulevard, or a wheel over a bay
  function skyline(g, w, hh, u, p) {
    const r = F1.U.rng(p.id.length * 57 + 11), sea = !!p.back.water, y0 = hh * (sea ? 0.8 : 0.92), LIT = '#ffcf5c';
    g.fillStyle = '#17171a'; g.fillRect(0, 0, w, hh);
    const row = (c, lo, hi, lit) => { for (let x = -4 * u; x < w;) {
      const b = (13 + 15 * r()) * u, t = y0 - hh * (lo + (hi - lo) * r()); g.fillStyle = c; g.fillRect(x, t, b, y0 - t);
      for (let a = x + 3.5 * u; a < x + b - 3 * u; a += 5.5 * u) for (let y = t + 5 * u; y < y0 - 3 * u; y += 6.5 * u) if (r() < lit) { g.fillStyle = r() < 0.75 ? LIT : '#fff'; g.fillRect(a, y, 2.2 * u, 2.8 * u); }
      x += b + (2 + 7 * r()) * u;
    } };
    row('#26262b', 0.4, 0.74, 0.1);
    if (sea) { const x = w * 0.17, R = hh * 0.25, y = y0 - R - 5 * u; g.strokeStyle = '#a6a6ae'; g.lineWidth = 2 * u; g.beginPath(); g.arc(x, y, R, 0, 7); g.stroke(); g.lineWidth = u; for (let k = 0; k < 12; k++) { const a = k * Math.PI / 6; g.beginPath(); g.moveTo(x, y); g.lineTo(x + R * Math.cos(a), y + R * Math.sin(a)); g.stroke(); g.fillStyle = k % 3 ? LIT : RED; g.fillRect(x + R * Math.cos(a) - 2 * u, y + R * Math.sin(a) - 2 * u, 4 * u, 4 * u); } g.beginPath(); g.moveTo(x - 11 * u, y0); g.lineTo(x, y); g.lineTo(x + 11 * u, y0); g.stroke(); }
    else {
      const x = w * 0.16; g.fillStyle = '#8d8d94'; g.beginPath(); g.moveTo(x - 7 * u, y0); g.lineTo(x - 1.5 * u, hh * 0.2); g.lineTo(x, hh * 0.05); g.lineTo(x + 1.5 * u, hh * 0.2); g.lineTo(x + 7 * u, y0); g.fill(); g.fillStyle = '#fff'; g.fillRect(x - 10 * u, hh * 0.2, 20 * u, 5 * u); g.fillStyle = RED; g.fillRect(x - 7 * u, hh * 0.2 + 5 * u, 14 * u, 3 * u);
    }
    row('#34343a', 0.14, 0.42, 0.34);
    if (sea) { g.fillStyle = '#1f232b'; g.fillRect(0, y0, w, hh - y0); for (let k = 0; k < 46; k++) { g.fillStyle = r() < 0.7 ? '#a98a45' : '#83838b'; g.fillRect(r() * w, y0 + (2 + r() * 22) * u, (4 + 9 * r()) * u, 1.5 * u); } }
    else { for (const [x, t, c] of [[0.05, 0.44, RED], [0.27, 0.36, '#fff'], [0.95, 0.4, RED]]) { g.fillStyle = c; g.fillRect(w * x, hh * t, 7 * u, y0 - hh * t); g.fillStyle = '#17171a'; for (let y = hh * t + 4 * u; y < y0 - 4 * u; y += 7 * u) g.fillRect(w * x + 2 * u, y, 3 * u, 3 * u); } g.fillStyle = RED; g.fillRect(0, y0 + 2 * u, w, 2 * u); g.fillStyle = LIT; g.fillRect(0, y0 + 6 * u, w, 2 * u); }
  }
  // the player's kept circuits, in the order the page lists them (js/ui.js genMaps)
  const keptMaps = () => { try { const a = JSON.parse(localStorage.getItem('slip_maps')); return Array.isArray(a) ? a.filter(m => m && m.id && Array.isArray(m.pts)) : []; } catch (e) { return []; } };
  // a kept circuit from its few saved points
  function fromPts(pts) {
    pts = pts.flat();
    const N = Math.floor(pts.length / 2), t = { N, x: new Float64Array(N), y: new Float64Array(N), tx: [], ty: [] };
    for (let i = 0; i < N; i++) { t.x[i] = pts[2 * i]; t.y[i] = pts[2 * i + 1]; }
    const dx = t.x[1] - t.x[0], dy = t.y[1] - t.y[0], l = Math.hypot(dx, dy) || 1; t.tx[0] = dx / l; t.ty[0] = dy / l; return t;
  }
  S.genSaved = (scr, ctx) => {
    const el = scr.el, maps = keptMaps();
    rowsOf(el); $$(el, '.gx-ai').forEach(x => { x.textContent = x.textContent.replace(/^AI: (.*)$/, (m, a) => 'AI ' + a.toLowerCase()); });
    $$(el, '.gx-card').forEach((c, k) => {
      const m = maps[k], cv = $(c, 'canvas'); if (!m || !m.pts || m.pts.length < 24) return; const tr = fromPts(m.pts); cv.classList.add('own');
      cv.after(board('pr', (g, w, hh, u) => { g.fillStyle = '#242427'; g.fillRect(0, 0, w, hh); const T = upright(tr, [w * 0.14, hh * 0.14, w * 0.72, hh * 0.72]); land(g, w, hh, tr, T, { step: Math.max(7, 10 * u), line: '#36363b', index: '#47474d' }); g.strokeStyle = PAPER; g.lineWidth = 15 * u; line(g, tr, T); g.strokeStyle = RED; g.lineWidth = Math.max(3.5, 9 * u); line(g, tr, T); startBar(g, tr, T, 20 * u, 4 * u, '#fff'); }));
    });
    // nothing kept yet: the ribbon as an outline still to be filled
    if ($(el, '.gx-empty')) beside(scr, 0.5, (w, hh, u) => [w * 0.5, hh * 0.12, w * 0.5, hh * 0.72], true);
  };

  // ---------- cards: a tall picture each ----------
  const PICS = { mode: ['pack', 'cockpit'], welcome: ['front', 'pack', 'cockpit'] };
  function cards(scr, ctx) {
    const el = scr.el; $(el, '.cards').classList.add('tg-cards', 'n' + scr.items.filter(i => i.el.classList.contains('card')).length);
    scr.items.forEach((it, k) => {
      const c = it.el; if (!c.classList.contains('card')) return;
      const rest = h('div', 'in'), top = h('div', 'top'); top.append($(c, 'h3'), $(c, '.tag')); rest.append(...c.childNodes); c.append(top, rest);
      const n = (PICS[ctx.id] || [])[k]; if (n) c.prepend(h('div', 'bg', `<img src="assets/ui/tag/${n}.webp" alt="" draggable="false">`));
    });
  }
  S.mode = cards;
  S.welcome = cards;
  S.offers = (scr, ctx) => {
    cards(scr, ctx); const T = F1.Game.careerOffers ? F1.Game.careerOffers() : [], id = current();
    scr.items.forEach((it, k) => {
      const t = T[k], b = h('div', 'bg car'), tr = peek(id); if (t == null) return;
      b.append(board('', (g, w, hh, u) => { g.fillStyle = '#242427'; g.fillRect(0, 0, w, hh); if (!tr) return; land(g, w, hh, tr, plan(tr, [0, 0, w, hh]), { step: Math.max(9, 15 * u), line: '#36363b', index: '#47474d' }); g.fillStyle = paint(F1.Data.TEAMS[t]); ribbon(g, fill(tr, [w * 0.04, hh * 0.2, w * 1.1, hh * 0.52])); }), h('img'));
      $(b, 'img').src = hero(t); $(b, 'img').alt = ''; it.el.prepend(b);
    });
  };

  // ---------- pages of rows: the row in focus is explained beside them ----------
  const rowData = new WeakMap();
  Parts.opt = (el, d) => { rowData.set(el, d); };
  // What a row changes, drawn: (g, width, height, u, the row's data). Everything flat: grey is the thing, white is the
  // setting, red is the point it is about.
  const pics = new Map();
  function photo(src, cv) {
    let im = pics.get(src); if (!im) { im = new Image(); im.src = src; pics.set(src, im); }
    if (!im.complete) im.addEventListener('load', () => cv.paint(true), { once: true }); return im.complete && im.naturalWidth ? im : null;
  }
  const label = (g, t, x, y, u, o = {}) => { g.font = `${o.w || 600} ${Math.max(12, (o.s || 16) * u)}px Archivo`; g.fillStyle = o.c || '#b6b6ba'; g.textAlign = o.a || 'left'; g.textBaseline = o.b || 'alphabetic'; g.fillText(t, x, y); };
  const para = (g, x, y, w, hh) => { const d = hh * SLANT; g.beginPath(); g.moveTo(x + d, y); g.lineTo(x + w + d, y); g.lineTo(x + w, y + hh); g.lineTo(x, y + hh); g.closePath(); g.fill(); };
  const mine = () => { const t = F1.Game.flow && F1.Game.flow.team; return F1.Data.TEAMS[t] || F1.Data.TEAMS[1]; };
  // the car from the side with the camera on it, and how much it sees
  function camera(g, w, hh, u, cam, off, cv) {
    const far = { chase: 6.4, far: 9.4, tv: 6 }[cam] || 0, span = far ? 5.6 + far + 1.2 : 6.4, k = w / span, y0 = hh * (far ? 0.74 : 0.84), im = photo(Skin.car(mine(), 'side'), cv), L = 5.6 * k, x0 = cam === 'tv' ? 0.4 * k : w - L - 0.4 * k;
    g.fillStyle = '#4c4c52'; g.fillRect(0, y0, w, Math.max(2, 3 * u));
    // (where it stands, in metres behind the nose and over the road)
    const at = { chase: [5.6 + 5.4, 2.1, -0.09], far: [5.6 + 8.4, 2.7, -0.12], tcam: [2.95, 1.12, -0.06], cockpit: [2.62, 0.82, -0.02], helmet: [2.62, 0.82, -0.02], tv: [-5.4, 2.6, 0.2] }[cam] || [8, 2, -0.1];
    const dir = cam === 'tv' ? -1 : 1, x = x0 + L - at[0] * k + off[0] * k, y = y0 - at[1] * k - off[1] * k, len = dir > 0 ? w - x : x, a = at[2], f = far ? 0.2 : 0.3;
    g.fillStyle = 'rgba(255,255,255,.13)'; g.beginPath(); g.moveTo(x, y); g.lineTo(x + dir * len, y - Math.tan(a + f) * len * (dir > 0 ? 1 : 0.4)); g.lineTo(x + dir * len, y - Math.tan(a - f) * len); g.closePath(); g.save(); const cone = new Path2D(); cone.rect(-w, -hh, 3 * w, hh + y0); g.clip(cone); g.fill(); g.restore();
    if (im) g.drawImage(im, x0, y0 - L * im.naturalHeight / im.naturalWidth + 0.03 * k, L, L * im.naturalHeight / im.naturalWidth);
    if (cam === 'tv') { g.fillStyle = '#6e6e75'; g.fillRect(x - 2 * u, y, 4 * u, y0 - y); }
    mark1(g, x, y, u, dir);
  }
  function mark1(g, x, y, u, dir = 1) { g.fillStyle = RED; g.fillRect(x - (dir > 0 ? 26 : -4) * u, y - 11 * u, 22 * u, 22 * u); g.beginPath(); g.moveTo(x - 4 * u * dir, y - 4 * u); g.lineTo(x + 9 * u * dir, y - 11 * u); g.lineTo(x + 9 * u * dir, y + 11 * u); g.lineTo(x - 4 * u * dir, y + 4 * u); g.closePath(); g.fill(); }
  function offset(g, w, hh, u, d, cv) {
    const m = /^(T-cam|Cockpit camera) (\w+)/.exec(d.label), cam = m[1] === 'T-cam' ? 'tcam' : 'cockpit', v = d.value(), ax = { forward: 0, up: 1, left: 2 }[m[2]];
    if (ax < 2) return camera(g, w, hh, u, cam, ax ? [0, v] : [v, 0], cv);
    const im = photo(Skin.car(mine(), 'front'), cv), H = hh - 40 * u, W = im ? H * im.naturalWidth / im.naturalHeight : 0, k = W / 2.1, y0 = hh - 26 * u;
    g.fillStyle = '#4c4c52'; g.fillRect(0, y0, w, Math.max(2, 3 * u)); if (im) g.drawImage(im, (w - W) / 2, y0 - H + 6 * u, W, H);
    g.fillStyle = RED; g.beginPath(); g.arc(w / 2 - v * k, y0 - (cam === 'tcam' ? 1.04 : 0.78) * H / 0.98, 11 * u, 0, 7); g.fill();
  }
  // the picture of the race with its parts in place; `on` is the one the row is about
  function screen(g, w, hh, u, on, k = 1, o = {}) {
    const H = Math.min(hh, w * 9 / 16), W = H * 16 / 9, x = (w - W) / 2, y = (hh - H) / 2, q = W / 1920 * k; g.fillStyle = '#2f2f33'; g.fillRect(x, y, W, H);
    g.fillStyle = '#48484e'; g.beginPath(); g.moveTo(x + W * 0.47, y + H * 0.42); g.lineTo(x + W * 0.53, y + H * 0.42); g.lineTo(x + W * 0.86, y + H); g.lineTo(x + W * 0.14, y + H); g.closePath(); g.fill();
    g.save(); g.beginPath(); g.rect(x, y, W, H); g.clip();
    const box = (n, a, b, c, d) => { g.fillStyle = on === n || on === 'all' ? '#fff' : '#131314'; g.fillRect(a, b, c, d); }, m = 26 * q;
    box('lap', x + m, y + m, 238 * q, 84 * q); for (let i = 0; i < 9; i++) box('tower', x + m, y + m + (92 + i * 28) * q, 238 * q, 24 * q);
    box('time', x + W - m - 300 * q, y + m, 300 * q, 64 * q); box('time', x + W - m - 300 * q, y + m + 70 * q, 300 * q, 90 * q);
    box('cells', x + W - m - 790 * q, y + H - m - 108 * q, 150 * q, 108 * q); box('cells', x + W - m - 630 * q, y + H - m - 124 * q, 100 * q, 124 * q); box('speed', x + W - m - 524 * q, y + H - m - 108 * q, 130 * q, 108 * q); box('cells', x + W - m - 388 * q, y + H - m - 108 * q, 388 * q, 108 * q);
    if (on === 'spotter') { g.fillStyle = RED; g.fillRect(x + W * 0.25, y + H * 0.42, 18 * u, H * 0.3); g.fillRect(x + W * 0.75 - 18 * u, y + H * 0.42, 18 * u, H * 0.3); }
    if (on === 'tags') for (const [a, b, c] of [[0.4, 0.62, 1.5], [0.61, 0.5, 1.1], [0.47, 0.38, 0.8]]) { g.fillStyle = '#8d8d94'; g.fillRect(x + W * a - 12 * u * c, y + H * b + 26 * u, 24 * u * c, 9 * u); if (o.show) { g.fillStyle = '#fff'; g.fillRect(x + W * a - 24 * u, y + H * b, 48 * u, 18 * u); } }
    if (on === 'coach') { g.fillStyle = RED; g.fillRect(x, y + H * 0.2, W, 3 * u); g.fillRect(x, y + H * 0.31, W, 3 * u); g.fillStyle = '#131314'; g.fillRect(x, y + H * 0.2 + 3 * u, W, H * 0.11 - 3 * u); g.fillStyle = '#fff'; g.fillRect(x + W * 0.32, y + H * 0.25, W * 0.36, 7 * u); }
    if (on === 'speed' && o.t) label(g, o.t, x + W / 2, y + H * 0.4, u, { s: 46, w: 850, c: '#fff', a: 'center' });
    g.restore();
  }
  // steering out against hand in
  function curve(g, w, hh, u, f, dead) {
    const x = 40 * u, y = 8 * u, W = w - x - 10 * u, H = hh - y - 40 * u; g.fillStyle = '#2f2f33'; g.fillRect(x, y, W, H); if (dead) { g.fillStyle = '#48484e'; g.fillRect(x, y, W * dead, H); }
    g.strokeStyle = '#6e6e75'; g.lineWidth = Math.max(1, 2 * u); g.setLineDash([8 * u, 8 * u]); g.beginPath(); g.moveTo(x, y + H); g.lineTo(x + W, y); g.stroke(); g.setLineDash([]);
    g.strokeStyle = RED; g.lineWidth = Math.max(4, 7 * u); g.lineJoin = 'round'; g.save(); g.beginPath(); g.rect(x, y - 4 * u, W, H + 8 * u); g.clip(); g.beginPath(); for (let i = 0; i <= 80; i++) g.lineTo(x + W * i / 80, y + H * (1 - Math.min(1, f(i / 80)))); g.stroke(); g.restore();
    label(g, 'Hand', x + W, y + H + 26 * u, u, { a: 'right' }); g.save(); g.translate(x - 12 * u, y); g.rotate(-Math.PI / 2); label(g, 'Steering', 0, 0, u, { a: 'right' }); g.restore();
    if (dead) label(g, 'Deadzone', x, y + H + 26 * u, u);
  }
  const mouseCurve = (g, w, hh, u) => { const S0 = F1.Game.settings, P = { linear: 1, progressive: 1.6, aggressive: 2.3 }[S0.mCurve] || 1, d = S0.mDead || 0; curve(g, w, hh, u, a => { a = Math.min(1, a * (S0.mSens || 1)); return a <= d ? 0 : Math.pow((a - d) / (1 - d), P); }, d / Math.max(0.05, S0.mSens || 1)); };
  const stickCurve = (g, w, hh, u) => { const S0 = F1.Game.settings, d = S0.padDead == null ? 0.08 : S0.padDead; curve(g, w, hh, u, a => (a <= d ? 0 : Math.pow((a - d) / (1 - d), S0.padCurve || 1) * (S0.padSens || 1)), d); };
  // how loud: a wedge of bars
  const wedge = (g, w, hh, u, d) => { const v = d.value(), n = 10, bw = (w - hh * SLANT + 8 * u) / n; for (let i = 0; i < n; i++) { const b = (0.25 + 0.75 * i / (n - 1)) * (hh - 10 * u); g.fillStyle = v >= (i + 1) / n - 0.001 ? '#fff' : '#37373b'; g.save(); g.translate(0, hh - b); para(g, i * bw, 0, bw - 8 * u, b * 0.999); g.restore(); } };
  // a choice of steps, as words one under the other
  const steps = (g, w, hh, u, d) => { const V = d.values, r0 = Math.min(44 * u, hh / V.length), at = d.at(), y = (hh - r0 * V.length) / 2; V.forEach((v, i) => { const on = i === at; if (on) { g.fillStyle = '#fff'; g.fillRect(0, y + i * r0, w, r0 - 3 * u); } label(g, String(v)[0].toUpperCase() + String(v).slice(1), 18 * u, y + (i + 0.5) * r0 - 1 * u, u, { s: Math.min(20, r0 / u * 0.5), w: on ? 800 : 600, c: on ? '#131314' : '#b6b6ba', b: 'middle' }); }); };
  // the grid from above, and the box that is yours
  const grid = (g, w, hh, u, d) => {
    const R = F1.Game.raceDefaults || {}, n = R.field || 20, v = R.grid, me = v === 'pole' ? 0 : v === 'back' ? n - 1 : v === 'random' ? -1 : Math.min(n, +v || 0) - 1, cols = Math.ceil(n / 2), cw = w / (cols + 0.6), bw = cw * 0.72, bh = Math.min(hh * 0.3, bw * 0.75);
    for (let i = 0; i < n; i++) { const c = Math.floor(i / 2), low = i % 2, x = w - (c + 1) * cw - (low ? cw * 0.5 : 0), y = hh / 2 + (low ? bh * 0.35 : -bh * 1.35); if (i === me) { g.fillStyle = RED; g.fillRect(x, y, bw, bh); } else { g.fillStyle = '#48484e'; g.fillRect(x, y, bw, bh); } }
    g.fillStyle = '#fff'; g.fillRect(w - 5 * u, hh / 2 - bh * 1.9, 5 * u, bh * 3.8);
  };
  const tyre = (g, w, hh, u, d) => {
    const v = d.value(), T = v === 'auto' ? ['S', 'M', 'H'] : [v], C = { S: '#ff4a3f', M: '#ffd21f', H: '#fff', I: '#37d06f', W: '#5b9bff' }, R = Math.min(hh * 0.44, w / (T.length * 2.4));
    T.forEach((c, i) => { const x = w / 2 + (i - (T.length - 1) / 2) * R * 2.3, y = hh / 2; g.fillStyle = '#0b0b0c'; g.beginPath(); g.arc(x, y, R, 0, 7); g.fill(); g.strokeStyle = C[c]; g.lineWidth = R * 0.12; for (const a of [0.35, Math.PI + 0.35]) { g.beginPath(); g.arc(x, y, R * 0.76, a, a + Math.PI - 0.7); g.stroke(); } g.fillStyle = '#2f2f33'; g.beginPath(); g.arc(x, y, R * 0.52, 0, 7); g.fill(); label(g, c, x, y + R * 0.03, u, { s: R * 0.62 / u, w: 850, c: C[c], a: 'center', b: 'middle' }); });
  };
  // a corner with the coloured line through it, in the order the row's own sentence gives
  const guide = (g, w, hh, u, d) => {
    const v = d.value(), P = t => [w * (0.04 + 0.92 * t), hh * (0.86 - 0.72 * Math.sin(Math.PI * Math.min(1, Math.max(0, t * 1.3 - 0.15))))], seg = (a, b, c, l) => { g.strokeStyle = c; g.lineWidth = l; g.lineCap = 'butt'; g.lineJoin = 'round'; g.beginPath(); for (let i = 0; i <= 40; i++) { const q = P(a + (b - a) * i / 40); g.lineTo(q[0], q[1]); } g.stroke(); };
    seg(0, 1, '#48484e', 62 * u); if (v === 'off') return; seg(0.12, 0.32, '#ff4a3f', 12 * u); if (v === 'full') { seg(0.32, 0.45, '#ffd21f', 12 * u); seg(0.45, 0.6, '#5b9bff', 12 * u); seg(0.6, 0.86, '#37d06f', 12 * u); }
  };
  // the view out of the cockpit, with the bar in front of you or only where it would be
  const halo = (g, w, hh, u, d) => {
    const H = Math.min(hh, w * 9 / 16), W = H * 16 / 9, x = (w - W) / 2, y = (hh - H) / 2, X = a => x + W * a, Y = b => y + H * b, on = d.value() !== 'off';
    g.fillStyle = '#2f2f33'; g.fillRect(x, y, W, H); g.save(); g.beginPath(); g.rect(x, y, W, H); g.clip();
    g.fillStyle = '#48484e'; g.beginPath(); g.moveTo(X(0.46), Y(0.42)); g.lineTo(X(0.54), Y(0.42)); g.lineTo(X(1.02), Y(1)); g.lineTo(X(-0.02), Y(1)); g.fill();
    g.fillStyle = '#131314'; g.beginPath(); g.moveTo(X(0), Y(0.8)); g.quadraticCurveTo(X(0.3), Y(0.7), X(0.36), Y(0.66)); g.lineTo(X(0.64), Y(0.66)); g.quadraticCurveTo(X(0.7), Y(0.7), X(1), Y(0.8)); g.lineTo(X(1), Y(1)); g.lineTo(X(0), Y(1)); g.fill();
    for (const k of [0.13, 0.87]) { g.fillStyle = '#131314'; g.fillRect(X(k) - W * 0.075, Y(0.55), W * 0.15, H * 0.11); g.fillStyle = '#6e6e75'; g.fillRect(X(k) - W * 0.066, Y(0.567), W * 0.132, H * 0.076); }
    const bar = () => { g.beginPath(); g.moveTo(X(-0.03), Y(0.42)); g.bezierCurveTo(X(0.12), Y(0.1), X(0.34), Y(0.11), X(0.5), Y(0.11)); g.bezierCurveTo(X(0.66), Y(0.11), X(0.88), Y(0.1), X(1.03), Y(0.42)); g.moveTo(X(0.5), Y(0.12)); g.lineTo(X(0.5), Y(0.68)); g.stroke(); };
    g.lineJoin = 'round'; if (on) { g.strokeStyle = '#fff'; g.lineWidth = H * 0.085; bar(); } else { g.strokeStyle = '#8d8d94'; g.lineWidth = Math.max(1.5, 2.5 * u); g.setLineDash([10 * u, 8 * u]); bar(); g.setLineDash([]); }
    g.fillStyle = '#37373b'; g.fillRect(X(0.36), Y(0.8), W * 0.28, H * 0.3); g.fillStyle = '#0b0b0c'; g.fillRect(X(0.42), Y(0.84), W * 0.16, H * 0.12);
    g.restore();
  };
  // the sun's way over the day, and the hour the race starts at
  const hour = (g, w, hh, u, d) => {
    const v = +d.value(), x0 = 10 * u, W = w - 20 * u, base = hh * 0.6, A = hh * 0.44, at = t => [x0 + W * t / 24, base + Math.cos(t / 12 * Math.PI) * A * (t < 6 || t > 18 ? 0.5 : 1)], way = (a, b) => { g.beginPath(); for (let i = 0; i <= 40; i++) g.lineTo(...at(a + (b - a) * i / 40)); g.stroke(); };
    g.fillStyle = '#4c4c52'; g.fillRect(0, base - 1.5 * u, w, Math.max(2, 3 * u)); g.lineWidth = Math.max(2, 4 * u); g.strokeStyle = '#b6b6ba'; way(6, 18); g.strokeStyle = '#4c4c52'; way(0, 6); way(18, 24);
    for (const t of w > 300 * u ? [6, 12, 18] : [12]) label(g, t + ':00', at(t)[0], base + A * 0.5 + 24 * u, u, { a: 'center', s: 15 });
    if (v >= 0 && v <= 24 && d.value() !== 'track') { const [x, y] = at(v), day = v >= 6 && v <= 18; g.beginPath(); g.arc(x, y, 15 * u, 0, 7); g.fillStyle = RED; g.fill(); if (!day) { g.beginPath(); g.arc(x + 7 * u, y - 5 * u, 12 * u, 0, 7); g.fillStyle = '#131314'; g.fill(); } }
  };
  const FIG = {
    Halo: halo, 'Time of day': hour,
    Camera: (g, w, hh, u, d, cv) => camera(g, w, hh, u, d.value(), [0, 0], cv),
    'Camera zoom': (g, w, hh, u, d, cv) => { const im = photo(Skin.car(mine(), 'rear34'), cv), H = Math.min(hh, w * 9 / 16), W = H * 16 / 9, x = (w - W) / 2, y = (hh - H) / 2; g.fillStyle = '#2f2f33'; g.fillRect(x, y, W, H); if (im) { const k = W * 0.74 * d.value(), k2 = k * im.naturalHeight / im.naturalWidth; g.save(); g.beginPath(); g.rect(x, y, W, H); g.clip(); g.drawImage(im, x + (W - k) / 2, y + H * 0.56 - k2 / 2, k, k2); g.restore(); } },
    'HUD size': (g, w, hh, u, d) => screen(g, w, hh, u, 'all', d.value()), 'Timing tower gaps': (g, w, hh, u) => screen(g, w, hh, u, 'tower'), 'Name tags': (g, w, hh, u, d) => screen(g, w, hh, u, 'tags', 1, { show: d.value() }), 'Speed units': (g, w, hh, u) => screen(g, w, hh, u, 'speed'),
    Spotter: (g, w, hh, u, d) => screen(g, w, hh, u, d.value() ? 'spotter' : ''), 'Race coach': (g, w, hh, u, d) => screen(g, w, hh, u, d.value() ? 'coach' : ''),
    Sensitivity: mouseCurve, Deadzone: mouseCurve, 'Steering curve': mouseCurve, 'Stick sensitivity': stickCurve, 'Stick deadzone': stickCurve, 'Stick curve': stickCurve,
    'Master volume': wedge, 'Effects volume': wedge, 'Music volume': wedge, 'Quality preset': steps, Scenery: steps, Shadows: steps,
    'Grid position': grid, 'Field size': grid, 'Starting tyre': tyre, 'Racing line': guide,
  };
  const FULL = /^(Camera zoom|HUD size|Timing tower gaps|Name tags|Speed units|Spotter|Race coach)$/;
  const figure = d => FIG[d.label] || (/^(T-cam|Cockpit camera) (forward|up|left)/.test(d.label) ? offset : null);
  function explain(scr, host) {
    const box = h('div', 'tg-help'), text = h('div'); let now = null, at = null, fg = null;
    const fig = board('fig', (g, w, hh, u) => { if (!fg) return; const d = rowData.get(at.el), q = FULL.test(d.label) ? 0 : 24 * u; g.fillStyle = '#242427'; g.fillRect(0, 0, w, hh); g.translate(q, q); fg(g, w - 2 * q, hh - 2 * q, u, d, fig); });
    box.append(fig, text); host.append(box);
    const show = it => {
      // (on the row of tabs: the first thing in it one can see)
      now = it; at = it; let d = rowData.get(it.el);
      if (it.tabrow) { at = scr.items.find(i => !i.tabrow && rowData.has(i.el) && figure(rowData.get(i.el))) || it; d = at === it ? null : rowData.get(at.el); }
      if (!d) { box.classList.add('none'); return; }
      fg = figure(d); box.classList.remove('none'); box.classList.toggle('drawn', !!fg);
      text.innerHTML = `<h3>${d.label}</h3><b>${d.text()}</b>${d.sub ? `<p>${d.sub}</p>` : ''}`; fig.paint(true);
    };
    const again = it => () => { if (now === it && rowData.has(it.el)) { const b = $(text, 'b'), d = rowData.get(it.el); if (b) b.textContent = d.text(); if (fg) fig.paint(true); } };
    for (const it of scr.items) {
      const f = it.onFocus, up = again(it); it.onFocus = () => { if (f) f(); show(it); };
      for (const k of ['left', 'right', 'render']) if (it[k]) { const g = it[k]; it[k] = (...a) => { const v = g(...a); up(); return v; }; }
    }
    const first = scr.items[scr.focus || 0]; if (first) show(first);
    return box;
  }
  // the sheet beside the rows: the land and the ribbon, no car
  function beside(scr, cut, box, open) {
    const pic = picture({ cls: 'side', cut, over: 0, open, box: box || ((w, hh, u) => [w * (cut + 0.03), hh * 0.1, w * (1.04 - cut), hh * 0.46]) });
    $(pic, '.car').remove(); scr.el.prepend(pic); pic.show(current()); return pic;
  }
  // the buttons at the end of a page of rows stand under it, in sight however long it is
  function buttons(scr, wrap) {
    const b = scr.items.filter(i => i.el.classList.contains('btn')), a = h('div', 'tg-acts'); if (!b.length) return a;
    a.append(...b.map(i => i.el)); wrap.append(a); return a;
  }
  function tabbar(scr, row) {
    const s = scr.sections, bar = h('div', 'tg-tabs');
    s.names.forEach((n, k) => { const b = h('button', k === s.at ? 'on' : '', `<span>${n}</span>`); b.tabIndex = -1; b.addEventListener('click', e => { e.stopPropagation(); if (k !== s.at) s.set(k); }); bar.append(b); });
    row.append(bar);
    // (on a phone the bar is wider than the page: the chosen one into the middle)
    requestAnimationFrame(() => { const b = $(bar, '.on'); if (b && row.scrollWidth > row.clientWidth) row.scrollLeft = b.offsetLeft - (row.clientWidth - b.offsetWidth) / 2; });
  }
  S.settings = (scr, ctx) => {
    const el = scr.el, wrap = $(el, '.menu-wrap'), opts = $(el, '.opts'), row = scr.items[0].el; el.classList.add('tg-rows');
    if (scr.sections) { tabbar(scr, row); opts.before(row); }
    beside(scr, 0.58); explain(scr, el); buttons(scr, wrap); whole(opts);
  };
  S.gfxadv = (scr, ctx) => {
    const el = scr.el, wrap = $(el, '.menu-wrap'), two = $(el, '.two'), [a, b] = $$(two, '.opts'); el.classList.add('tg-rows');
    const pre = a.firstElementChild; pre.classList.add('tg-pre'); while (b.firstChild) a.append(b.firstChild); two.replaceWith(a);
    beside(scr, 0.58); explain(scr, el); const acts = buttons(scr, wrap); acts.append(pre); whole(a);
  };
  S.keys = (scr, ctx) => { scr.el.classList.add('tg-rows'); beside(scr, 0.6); buttons(scr, $(scr.el, '.menu-wrap')); };
  S.controls = (scr, ctx) => { scr.el.classList.add('tg-rows', 'wide'); const g = $(scr.el, '.ctl-grid'), all = [...g.children].flatMap(c => c.matches('.crumbs, .ctl') ? [c] : [...c.children]), cols = [];
    // one column for driving, one for the rest of the keys, one for what is not a keyboard
    for (const c of all) { if (c.matches('.crumbs') && cols.length < 3) cols.push(h('div', 'col')); (cols[cols.length - 1] || cols[cols.push(h('div', 'col')) - 1]).append(c); }
    g.replaceChildren(...cols); beside(scr, 0.8); buttons(scr, $(scr.el, '.menu-wrap')); };
  // a racing wheel seen from the seat, for the page that waits for one: grips, body, screen with its lamps, knobs, buttons
  const WHEEL = (() => {
    const both = f => f(1) + f(-1), X = (k, x) => 400 + k * x, dot = (x, y, r, c) => `<circle cx="${x}" cy="${y}" r="${r}" class="${c}"/>`;
    let g = both(k => `<path class="gr" d="M${X(k, 262)} 62 L${X(k, 330)} 44 Q${X(k, 378)} 40 ${X(k, 384)} 92 L${X(k, 392)} 300 Q${X(k, 390)} 420 ${X(k, 330)} 446 Q${X(k, 280)} 456 ${X(k, 272)} 408 L${X(k, 262)} 330 Z"/>`);
    g += '<path class="bd" d="M150 74 Q152 40 190 36 L610 36 Q648 40 650 74 L664 330 Q660 366 620 376 L548 392 Q520 460 470 466 L330 466 Q280 460 252 392 L180 376 Q140 366 136 330 Z"/>';
    g += '<path class="sc" d="M268 96 H532 V262 H268 Z"/>';
    for (let k = 0; k < 15; k++) g += `<path class="${k === 7 ? 'mk' : 'lm'}" d="M${270 + k * 17.6} 62 h12 v14 h-12 Z"/>`;
    g += both(k => [[210, 104], [168, 104], [210, 156], [168, 156]].map(([x, y]) => dot(X(k, x), y, 16, 'bt')).join(''));
    g += both(k => dot(X(k, 196), 262, 34, 'kn') + `<path class="tk" d="M${X(k, 196)} 262 L${X(k, 196 - 14)} 236"/>`);
    g += dot(400, 372, 42, 'kn') + '<path class="tk" d="M400 372 V338"/>' + both(k => dot(X(k, 82), 316, 20, 'bt') + dot(X(k, 96), 382, 14, 'bt'));
    return `<svg class="tg-wheel" viewBox="0 0 800 490" aria-hidden="true">${g}</svg>`;
  })();
  S.wheel = S.wheelmap = (scr, ctx) => { if (ctx.id === 'wheel' && !$(scr.el, '.tg-wheel')) scr.el.insertAdjacentHTML('afterbegin', WHEEL); scr.el.classList.add('tg-rows', 'wide'); beside(scr, 0.72); };
  // (calibrating: the wheel stands as the step asks for it, or the pedal in question is white. css reads the step)
  const PEDALS = `<svg class="tg-pedals" viewBox="0 0 640 420" aria-hidden="true">${[['cl', 40], ['br', 240], ['th', 440]].map(([c, x]) => `<path class="arm" d="M${x + 60} 0 h40 v90 h-40 Z"/><path class="pad ${c}" d="M${x + 14} 80 h132 l14 ${c === 'th' ? 300 : 190} h-160 Z"/>${[0, 1, 2].map(k => `<path class="rib" d="M${x + 34} ${120 + k * 40} h92 v10 h-92 Z"/>`).join('')}`).join('')}</svg>`;
  S.wheelcal = (scr, ctx) => {
    if (!$(scr.el, '.tg-wheel')) scr.el.insertAdjacentHTML('afterbegin', WHEEL + PEDALS); scr.el.classList.add('tg-rows'); beside(scr, 0.6); };

  // ---------- race setup, car setup ----------
  S.setup = (scr, ctx) => {
    const el = scr.el, side = $(el, '.weekend'); beside(scr, 0.6); el.classList.add('tg-setup');
    side.prepend(explain(scr, side)); $$(el, '.two > .opts').forEach(whole);
  };
  S.carsetup = (scr, ctx) => { beside(scr, 0.6); scr.el.classList.add('tg-setup'); const o = $(scr.el, '.two > .opts'); if (o) whole(o); };

  // ---------- loading: the ribbon fills as the circuit is made ----------
  let onLoad = null;
  S.loading = (scr, ctx) => {
    const el = scr.el, o = ctx.opts, tr0 = o.tr || (F1.Premade && F1.Premade[o.def.id]) || null; let tr = tr0, p = 0;
    $(el, '.ld-3d').classList.add('own');
    $(el, '.ld-country').innerHTML = flag(o.def.flag) + `<span>${o.def.country}</span>`;
    $(el, '.ld-driver').innerHTML = `<i></i><span><b>${o.driver[0]} ${o.driver[1]}</b><small>${o.team.name}, number ${o.driver[3]}</small></span>`;
    const T = o.team, k = F1.Data.TEAMS.indexOf(T), top = h('div', 'tg-tag'), ses = $(el, '.ld-session');
    top.innerHTML = `<span>${ses.children[0].textContent}<em>${lower(ses.children[1].textContent)}</em></span>`; ses.remove(); el.prepend(top);
    const pic = h('div', 'tg-pic'), cut = 0.4;
    const ground = board('gr', (g, w, hh, u) => {
      const c = small() ? 0 : cut, b = w * c, a = c ? b + hh * SLANT : 0; g.beginPath(); g.moveTo(a, 0); g.lineTo(w, 0); g.lineTo(w, hh); g.lineTo(b, hh); g.closePath(); g.clip();
      g.fillStyle = '#242427'; g.fillRect(0, 0, w, hh); if (tr) land(g, w, hh, tr, plan(tr, [w * 0.3, hh * 0.1, w * 0.66, hh * 0.8]), { step: Math.max(9, 15 * u), line: '#36363b', index: '#47474d', w: Math.max(1, 1.2 * u) });
    });
    const band = board('rb', (g, w, hh, u) => {
      if (!tr) return; const q = fill(tr, small() ? [w * 0.04, hh * 0.44, w * 0.92, hh * 0.34] : [w * (cut - 0.02), hh * 0.09, w * (1.06 - cut), hh * 0.72]);
      g.fillStyle = '#4d4d54'; ribbon(g, q); g.fillStyle = RED; ribbon(g, q, 0, Math.max(0.004, p));
    });
    pic.append(ground, band); el.prepend(pic);
    const nums = $$(el, '.ld-stats > div'), known = () => nums.forEach(d => { d.style.display = /\d/.test($(d, 'b').textContent) ? '' : 'none'; }); known();
    onLoad = v => {
      known();
      const t = tr || (F1.Premade && F1.Premade[o.def.id]) || (/\d/.test($(el, '.ld-km').textContent) ? peek(o.def.id) : null); if (t !== tr) { tr = t; ground.paint(true); }
      if (v - p > 0.012 || v >= 1) { p = v; band.paint(true); }
    };
    if (k >= 0) { const c = h('img', 'car'); c.src = hero(k); c.alt = ''; pic.append(c); }
  };

  // ---------- pause: the race goes on standing at the right of the sheet ----------
  S.pause = (scr, ctx) => {
    const el = scr.el, r = ctx.opts.race, words = $(el, '.menu'), info = $(el, '.pause-info'), id = r && r.track && r.track.id; el.classList.add('tg-pause');
    words.className = 'tg-words'; scr.items.forEach(it => { const t = it.el.textContent; it.el.className = 'tg-w'; it.el.innerHTML = `<b data-label>${t}</b>`; });
    $$(info, '.sm-r b').forEach(b => { const t = b.textContent; if (/^--/.test(t)) b.textContent = 'None yet'; else if (/^[A-Z]{3,}/.test(t)) b.textContent = lower(t); });
    if (id && peek(id)) { const tr = peek(id); info.prepend(board('', (g, w, hh, u) => { g.lineWidth = Math.max(3, 6 * u); g.strokeStyle = RED; const T = upright(tr, [8 * u, 8 * u, w - 16 * u, hh - 16 * u]); line(g, tr, T); startBar(g, tr, T, 18 * u, 5 * u, '#fff'); })); }
  };

  // ---------- after a race ----------
  const words = t => { const L = t.split(/\s+\/\s+/); return L.map((x, k) => (k ? `<em>${/^(SEASON|AFTER|ROUND|Q\d)/.test(x) ? lower(x) : x.toLowerCase().replace(/(^|[\s-])\S/g, c => c.toUpperCase())}</em>` : x)).join(''); };
  // the table at the left, who and what beside it, the way on under both
  function report(scr, ctx, o = {}) {
    const el = scr.el, wrap = $(el, '.menu-wrap'), side = h('div', 'tg-aside'), tbl = $(el, '.res-scroll'); el.classList.add('tg-report');
    tbl.after(side); wrap.classList.add('tg-grid');
    $$(tbl, 'th').forEach((t, k) => { t.textContent = lower(t.textContent); if (/^(Team|Poles|Podiums|Stops|Grid)$/.test(t.textContent) || (t.textContent === 'Best lap' && scr.el.id === 'scr-results')) $$(tbl, `tr > :nth-child(${k + 1})`).forEach(c => { if (!c.colSpan || c.colSpan < 2) c.classList.add('xt'); }); });
    // one way to write a name in every table
    $$(tbl, 'tr:not(.cutline) td:nth-child(2)').forEach(d => { const sw = $(d, '.sw'), T = plain(d.textContent); d.replaceChildren(...(sw ? [sw, T] : [T])); });
    tbl.style.setProperty('--rows', $$(tbl, 'tr').length);
    $$(el, '.res-actions .btn > span, .res-actions .btn [data-label]').forEach(b => { b.textContent = b.textContent.trim().split(/\s{2,}/).map(plain).join(': '); b.classList.add('asis'); });
    $$(tbl, 'td:last-child').forEach(d => { if (/^[A-Z ]{4,}$/.test(d.textContent)) d.textContent = lower(d.textContent); });
    return side;
  }
  function stage(t, id) {
    const b = h('div', 'tg-stage'), tr = peek(id);
    b.append(board('', (g, w, hh, u) => { g.fillStyle = '#242427'; g.fillRect(0, 0, w, hh); if (!tr) return; land(g, w, hh, tr, plan(tr, [0, 0, w, hh]), { step: Math.max(9, 15 * u), line: '#36363b', index: '#47474d' }); g.fillStyle = paint(F1.Data.TEAMS[t]); ribbon(g, fill(tr, [w * 0.04, hh * 0.3, w * 1.12, hh * 0.5])); }));
    const im = h('img'); im.src = hero(t); im.alt = ''; b.append(im); return b;
  }
  // one driver large: the place, the car on this circuit's land, the name and what there is to say
  function star(ctx, o) {
    const b = h('div', 'tg-first'); if (o.team >= 0) b.append(stage(o.team, raced(ctx)));
    b.append(h('div', 'plc' + (String(o.place).length > 2 ? ' lng' : ''), o.place), h('div', 'sm', `<b>${o.name}</b><span>${o.say}</span>`)); return b;
  }
  const teamAt = n => F1.Data.TEAMS.findIndex(x => x.name === n);
  S.results = (scr, ctx) => {
    const el = scr.el, side = report(scr, ctx), pod = $(el, '.podium'), race = ctx.opts.race, res = race.result, deb = $(el, '.debrief'), me = !F1.Game.spectate && race.player, at = me ? res.indexOf(me) : -1;
    if (at >= 0) {
      const l = deb && $(deb, '.db-l span'), w = l ? l.textContent.replace(/^(P\d+|Did not finish) from/, 'From') : ''; if (l) l.remove();
      side.append(star(ctx, { team: teamAt(me.team.name), place: me.finished ? at + 1 : 'DNF', name: `${me.driver.first} ${me.driver.last}`, say: me.finished ? w : `Did not finish. ${w}` }));
    } else if (res[0]) side.append(star(ctx, { team: teamAt(res[0].team.name), place: 1, name: `${res[0].driver.first} ${res[0].driver.last}`, say: res[0].team.name }));
    if (deb) side.append(deb); side.append(pod);
    $$(pod, '.pod').forEach(p => {
      const n = +/p(\d)/.exec(p.className)[1], c = res[n - 1]; p.style.order = n; $(p, '.pp').textContent = n; if (!c) return;
      const im = h('img'); im.src = Skin.car(c.team, 'side'); im.alt = ''; p.append(im); if (c.team.name) $(p, '.pt').textContent = c.team.name;
    });
  };
  const raced = ctx => { const o = ctx.opts || {}, r = o.race || F1.Game.race, id = r && r.track && r.track.id, c = F1.Game.champ, D = c && F1.Tracks.DEFS[c.round]; return id && peek(id) ? id : D ? D.id : current(); };
  S.quali = (scr, ctx) => {
    const side = report(scr, ctx), id = raced(ctx), map = chart({ box: (w, hh, u) => [w * 0.1, hh * 0.12, w * 0.8, hh * 0.76], k: 0.8, bare: small() }), d = byId(id);
    if (!peek(id) || !d) return; const b = h('div', 'tg-mapbox'); b.append(map, h('div', 'nm', `${flag(d.flag)}<b>${d.name}</b>`)); side.append(b); map.show(id);
  };
  S.standings = (scr, ctx) => {
    const el = scr.el, side = report(scr, ctx), ch = F1.Game.champ, champ = $(el, '.summary.champ'), L = Object.values(ch.table).sort((a, b) => b.pts - a.pts || b.wins - a.wins);
    const f = F1.Game.flow, mt = F1.Data.TEAMS[f.team], md = mt && mt.drivers[f.driver || 0], mine0 = md && ch.table[md[2]], k = L.indexOf(mine0); let b;
    if (champ) {
      b = h('div', 'tg-first'); const t = teamAt(L[0].team); if (t >= 0) b.append(stage(t, raced(ctx)));
      $(champ, '.sm-t').textContent = 'World champion'; $(champ, '.ch-tm').textContent = `${L[0].team}, ${L[0].pts} points`; $$(el, '.menu-wrap > .debrief').forEach(x => side.append(x)); b.append(champ); el.classList.add('final');
    } else {
      const w = k >= 0 ? L[k] : L[0], gap = L[0].pts - w.pts, next = L[1] && L[0].pts - L[1].pts;
      b = star(ctx, { team: teamAt(w.team), place: k >= 0 ? k + 1 : 1, name: w.name, say: `${w.team}, ${w.pts} points${k > 0 ? (gap ? `. ${gap} behind ${L[0].name}` : `, level with ${L[0].name}`) : next ? `. ${next} ahead of ${L[1].name}` : ''}` });
    }
    side.prepend(b); $$(el, '.menu-wrap > .debrief').forEach(x => side.append(x));
  };
  S.ttend = (scr, ctx) => { beside(scr, 0.55, (w, hh, u) => [w * 0.56, hh * 0.1, w * 0.5, hh * 0.6]); scr.el.classList.add('tg-tt'); };
  S.profile = (scr, ctx) => { scr.el.classList.add('tg-prof'); const pt = $(scr.el, '.pf-tbl'); if (pt) pt.style.setProperty('--rows', $$(pt, 'tr').length); $$(scr.el, 'th').forEach((t, k) => { t.textContent = lower(t.textContent); if (t.textContent === 'Races') $$(pt, `tr > :nth-child(${k + 1})`).forEach(c => c.classList.add('xt')); }); $$(scr.el, '.pf-tro > div').forEach(d => d.prepend(h('i', '', Skin.icon(d.classList.contains('got') ? 'check' : 'minus')))); };

  // ================= the HUD =================
  let e = null, rows = [], px = 1;
  const COMP = { S: 'Soft', M: 'Medium', H: 'Hard', I: 'Inter', W: 'Wet' };
  const HEAT = ['#2f7bff', '#58b6e8', '#37d06f', '#ffb31f', '#ff4a3f'];
  const HUD = {
    build(box) {
      box.innerHTML = `
        <div class="h-tl"><div class="h-sq"><div class="lap"><small>Lap</small><b data-k="lap"></b><i data-k="laps"></i></div><div class="pos"><small>Position</small><b data-k="pos"></b><i data-k="cars"></i></div></div><div class="h-tw"></div></div>
        <div class="h-tr"><div class="cur"><b data-k="cur"></b></div><div class="sec"><i>1</i><i>2</i><i>3</i></div><div class="dl"><b data-k="delta"></b><span data-k="dlt"></span></div>
          <div class="tm"><span>Last</span><b data-k="last"></b><span>Best</span><b data-k="best"></b></div><div class="law"><span data-k="warn"></span><b data-k="pen"></b></div><div class="h-hints"></div></div>
        <div class="h-mid"><div class="h-flag"><b data-k="flag"></b><span data-k="flag2"></span></div><div class="h-lights"><i></i><i></i><i></i><i></i><i></i></div><div class="h-big"><b data-k="big"></b></div><div class="h-msgs"></div></div>
        <canvas class="h-map"></canvas>
        <div class="h-dash"><div class="h-tells"><span class="ot" data-k="ot"></span><span class="xm">X mode</span><span class="lim">Pit limiter</span><span class="box">Box this lap</span><span class="man">Manual</span><span class="pw" data-k="pw"></span><span class="dmg" data-k="dmg"></span></div>
          <div class="cells"><div class="c bat"><small data-k="batl"></small><p><b data-k="soc"></b><i>%</i></p><u><s></s></u></div><div class="c ped"><u><s class="b"></s></u><u><s class="t"></s></u></div>
          <div class="mid"><canvas class="lamps"></canvas><div class="c gear"><b data-k="gear"></b></div><div class="c spd"><b data-k="speed"></b><i data-k="unit"></i></div><div class="c rev"><b data-k="rpm"></b><i>rpm</i></div></div>
          <div class="c tyr"><canvas class="car"></canvas><div><b data-k="tname"></b><p><b data-k="wear"></b><i>% worn</i></p><p><b data-k="temp"></b><i data-k="ideal"></i></p><p class="nt" data-k="note"></p></div></div><div class="c fuel"><small>Fuel</small><p><b data-k="fuel"></b><i>kg</i></p></div></div></div>
        <div class="h-pit"><div class="top"><b>Pit stop</b><p data-k="advice"></p></div><div class="ch"></div><small data-k="pithint"></small></div>
        <div class="h-mouse"><u></u><i></i><s></s><small data-k="mode"></small></div><div class="h-spot l"></div><div class="h-spot r"></div>`;
      const q = s => $(box, s);
      e = { box, t: {}, tw: q('.h-tw'), tl: q('.h-tl'), tr: q('.h-tr'), sq: q('.h-sq'), sec: $$(box, '.sec i'), dl: q('.dl'), law: q('.law'), flag: q('.h-flag'), lights: q('.h-lights'), lamp: $$(box, '.h-lights i'), bigBox: q('.h-big'), msgs: q('.h-msgs'), map: q('.h-map'),
        ot: q('.ot'), xm: q('.xm'), lim: q('.lim'), boxing: q('.box'), man: q('.man'), pw: q('.pw'), dmg: q('.dmg'), bat: q('.bat'), soc: q('.bat s'), thr: q('.ped .t'), brk: q('.ped .b'), lamps: q('.lamps'), gear: q('.gear'), car: q('.tyr .car'), tyr: q('.tyr'), wearB: q('[data-k=wear]').parentNode, note: q('.nt'),
        hints: q('.h-hints'), pit: q('.h-pit'), pitCh: q('.h-pit .ch'), mouse: q('.h-mouse'), mz: q('.h-mouse u'), mi: q('.h-mouse i'), ms: q('.h-mouse s'), sl: q('.h-spot.l'), sr: q('.h-spot.r') };
      for (const x of $$(box, '[data-k]')) e.t[x.dataset.k] = x;
      this.size();
    },
    // the canvases in the size the HUD has now (the HUD size setting, the window)
    size() {
      px = parseFloat(getComputedStyle(e.box).fontSize) / 16; e.px = px;
      const touch = e.box.classList.contains('touch'); e.lw = Math.round((touch ? 195 : 316) * px); e.lg = F1.HUD.canvas(e.lamps, e.lw, Math.round(12 * px)); e.cg = F1.HUD.canvas(e.car, Math.round(56 * px), Math.round(88 * px));
      F1.HUD.canvas(e.map, Math.round((touch ? 120 : 216) * px), Math.round((touch ? 120 : 216) * px)); e.lit = e.heat = null;
      e.box.classList.toggle('tight', innerHeight / (F1.Game.settings.hudSize || 1) < 890 * px);
    },
    setup(m) {
      const S = F1.HUD.set, t = e.t;
      e.box.className = (m.touch ? 'touch ' : '') + (m.sim ? 'sim' : 'arc') + (m.tt ? ' tt' : '') + (e.pit.classList.contains('on') ? ' pits' : ''); e.box.id = 'hud-skin'; e.box._on = {};
      this.size();
      e.tw.textContent = '';
      rows = Array.from({ length: m.tt ? 0 : m.cars }, () => { const r = h('div', 'r', '<b></b><i></i><strong></strong><span></span><em></em>'); e.tw.appendChild(r); const c = r.children; return { el: r, p: c[0], c: c[1], n: c[2], g: c[3], t: c[4], key: '' }; });
      S.text(t.laps, m.tt ? '' : '/' + m.laps); S.text(t.cars, '/' + m.cars); S.text(t.unit, m.units.toLowerCase());
      e.msgs.textContent = ''; S.on(e.man, 'on', m.manual); S.on(e.bigBox, 'on', false);
      e.hints.innerHTML = m.hints.map(([k, w]) => `<div><span>${w}</span><span class="key">${k}</span></div>`).join('');
      S.on(e.bat, 'none', m.soc == null && !m.sim);
    },
    update(m) {
      const { text, on, style, cls } = F1.HUD.set, t = e.t;
      text(t.speed, m.speed); text(t.gear, m.gear); on(e.gear, 'hot', m.blink);
      text(t.lap, m.lap); text(t.pos, m.pos); text(t.cur, F1.U.fmtTime(m.time.cur));
      style(e.thr, 'transform', `scaleY(${m.thr.toFixed(2)})`); style(e.brk, 'transform', `scaleY(${m.brk.toFixed(2)})`);
      on(e.lights, 'on', m.lights.show); if (m.lights.show) e.lamp.forEach((x, k) => on(x, 'on', k < m.lights.on));
      style(e.sl, 'opacity', m.spot.l.toFixed(1)); style(e.sr, 'opacity', m.spot.r.toFixed(1)); on(e.sl, 'near', m.spot.l > 0.75); on(e.sr, 'near', m.spot.r > 0.75);
      on(e.ot, 'on', m.overtake); on(e.ot, 'go', m.overtake === 'on'); if (m.overtake) text(t.ot, m.overtake === 'on' ? 'Overtake on' : 'Overtake ready');
      on(e.xm, 'on', m.xmode); on(e.lim, 'on', m.limiter); on(e.boxing, 'on', m.boxing); on(e.hints, 'on', m.hintsOn && !m.touch);
      if (m.fast) this.lamps(m);
      if (m.soc != null) { style(e.soc, 'transform', `scaleX(${m.soc.toFixed(2)})`); text(t.soc, Math.round(m.soc * 100)); on(e.bat, 'out', m.deploying); on(e.bat, 'in', m.harvesting); }
      if (m.slow) {
        // (from the seat the wheel's own screen has gear, speed, revs and battery: the strip keeps tyres and fuel, clear of the hands)
        on(e.box, 'seat', !m.touch && (F1.Game.settings.camera === 'cockpit' || F1.Game.settings.camera === 'helmet'));
        text(t.last, m.time.last ? F1.U.fmtTime(m.time.last) : '-'); text(t.best, m.time.best ? F1.U.fmtTime(m.time.best) : '-');
        text(t.rpm, Math.round(m.rpm / 50) * 50);
        text(t.batl, m.harvLimit ? 'Harvest limit' : ['Battery', 'Hotlap', 'Charge'][m.ersMode] || 'Battery'); on(e.bat, 'cap', m.harvLimit);
        const f = m.flag.text.split('  '); cls(e.flag, 'h-flag ' + m.flag.kind); text(t.flag, f[0] || ''); text(t.flag2, lower(f.slice(1).join(' ').trim() || ' '));
        on(e.pw, 'on', m.pitOpen); if (m.pitOpen) text(t.pw, 'Pit window, fit ' + (COMP[m.pitTyre] || m.pitTyre).toLowerCase());
        text(t.warn, m.warnings ? `Warnings ${m.warnings}` : ''); text(t.pen, m.penalty ? `+${m.penalty} s penalty` : ''); on(e.law, 'on', m.warnings || m.penalty);
        on(e.dmg, 'on', m.damage.any); if (m.damage.any) text(t.dmg, lower(m.damage.list.slice(0, 2).join(', ')).replace(/ l\b/g, ' left').replace(/ r\b/g, ' right').replace(/ (fl|fr|rl|rr)\b/g, x => x.toUpperCase()));
        if (m.sim) {
          const y = m.tyre; cls(t.tname, 'c-' + y.id); text(t.tname, COMP[y.id] || y.name); text(t.wear, Math.round(y.wear * 100)); on(e.wearB, 'bad', y.wear > 0.7);
          text(t.temp, Math.round(y.temp)); text(t.ideal, `\u00b0C, best ${Math.round(y.best)}`); text(t.note, y.note ? y.note.toLowerCase() : !y.laps ? 'New set' : y.laps === 1 ? '1 lap on set' : y.laps + ' laps on set'); on(e.note, 'bad', y.note);
          text(t.fuel, m.fuel.toFixed(m.fuel < 99.95 ? 1 : 0)); this.car(m);
        }
      }
      if (m.fast) {
        const d = m.time.delta; on(e.dl, 'on', d != null); if (d != null) { text(t.delta, F1.U.fmtGap(d)); on(e.dl, 'up', d > 0); text(t.dlt, d > 0 ? 'slower' : 'faster'); }
        m.sectors.forEach((s, k) => cls(e.sec[k], s));
      }
      if (m.tower.fresh) { let seen = true, n = 0; for (let k = 0; k < m.tower.n; k++) {
        const r = rows[k], c = m.tower.rows[k]; if (!r) break;
        style(r.el, 'display', c.shown ? '' : 'none'); on(r.el, 'gap', c.shown && !seen); seen = c.shown; if (c.shown) n++;
        if (r.key === c.key) continue; r.key = c.key;
        r.p.textContent = c.pos; r.c.style.background = c.color; r.n.textContent = c.code; r.g.textContent = c.out ? 'OUT' : c.kind === 'lead' && c.gap === 'LEADER' ? 'Leader' : m.lap <= 1 && c.gap === '+0.0' ? '-' : c.gap; r.t.textContent = m.sim ? c.tyre : ''; r.t.className = 'c-' + c.tyre;
        cls(r.el, 'r' + (c.me ? ' me' : '') + (c.fastest ? ' fl' : '') + (c.pit ? ' pit' : '') + (c.out ? ' out' : '')); r.el._on = {}; on(r.el, 'gap', c.shown && k > 0 && !m.tower.rows[k - 1].shown);
      }
      // (a long tower at a large HUD size reaches the map: the map steps aside)
      on(e.map, 'away', !m.touch && (124 + n * 28) * px > innerHeight / (F1.Game.settings.hudSize || 1) - 250 * px); }
    },
    // the shift lights: fifteen squares over gear, speed and revs
    lamps(m) {
      const key = m.blink ? -1 : m.lit; if (key === e.lit) return; e.lit = key;
      const g = e.lg, w = e.lw, hh = Math.round(12 * px), s = w / 15, d = Math.max(1, Math.round(2 * px)); g.clearRect(0, 0, w, hh);
      for (let k = 0; k < 15; k++) { g.fillStyle = m.blink ? '#fff' : k >= m.lit ? '#3a3a3f' : k < 5 ? '#37d06f' : k < 10 ? '#ff4a3f' : '#5b9bff'; g.fillRect(Math.round(k * s), 0, Math.round(s) - d, hh); }
    },
    // the car from above: each tyre by its temperature, empty as far as it is worn; what is broken is red
    car(m) {
      const y = m.tyre, D = m.damage, P = D.parts, key = y.wheels.map(w => w.state + ':' + Math.round(w.wear * 25) + (w.puncture ? 'p' : '') + (w.off ? 'o' : '')).join() + Object.values(P).map(v => Math.round(v * 8)).join('');
      if (key === e.heat) return; e.heat = key;
      const g = e.cg, k = px; g.save(); g.clearRect(0, 0, 60 * k, 92 * k); g.scale(k, k);
      const bad = n => (P[n] > 0.08 ? '#ff4a3f' : '#6e6e75');
      g.fillStyle = '#6e6e75'; g.beginPath(); g.moveTo(25, 8); g.lineTo(31, 8); g.lineTo(33, 30); g.lineTo(39, 44); g.lineTo(37, 74); g.lineTo(19, 74); g.lineTo(17, 44); g.lineTo(23, 30); g.closePath(); g.fill();
      if (P.floor > 0.25 || P.podL > 0.25 || P.podR > 0.25 || P.gbox > 0.25) { g.fillStyle = '#ff4a3f'; g.fillRect(20, 48, 16, 22); }
      g.fillStyle = bad('fwL'); g.fillRect(8, 2, 19, 5); g.fillStyle = bad('fwR'); g.fillRect(29, 2, 19, 5); g.fillStyle = bad('rw'); g.fillRect(12, 80, 32, 6);
      [[2, 12, 11, 21], [43, 12, 11, 21], [0, 53, 14, 23], [42, 53, 14, 23]].forEach(([x, yy, w, hh], n) => {
        const q = y.wheels[n]; if (q.off) { g.strokeStyle = '#ff4a3f'; g.lineWidth = 2; g.strokeRect(x + 1, yy + 1, w - 2, hh - 2); return; }
        g.fillStyle = '#4a4a50'; g.fillRect(x, yy, w, hh); const f = Math.max(0, 1 - q.wear) * hh; g.fillStyle = HEAT[q.state + 2]; g.fillRect(x, yy + hh - f, w, f);
        if (q.puncture) { g.strokeStyle = '#fff'; g.lineWidth = 2; g.beginPath(); g.moveTo(x, yy); g.lineTo(x + w, yy + hh); g.moveTo(x + w, yy); g.lineTo(x, yy + hh); g.stroke(); }
      });
      g.restore();
    },
    message(o) {
      const d = h('div', 'm ' + (o.kind || ''), `<b>${o.text}</b>${o.sub ? `<span>${plain(o.sub)}</span>` : ''}`);
      e.msgs.append(d); while (e.msgs.children.length > 3) e.msgs.firstChild.remove();
      setTimeout(() => { d.classList.add('out'); setTimeout(() => d.remove(), 200); }, o.dur * 1000);
    },
    big(text) { const b = e.bigBox, S = F1.HUD.set; e.t.big.textContent = text; b._on = {}; b.classList.remove('on'); void b.offsetWidth; b.classList.add('on'); clearTimeout(b._t); b._t = setTimeout(() => b.classList.remove('on'), 1300); },
    map(m, draw) { const s = parseFloat(e.map.style.width); draw(e.map, s, Skin.draw('minimap', { lineW: Math.max(2.5, 4.5 * px), edgeW: Math.max(5, 9 * px), meR: Math.max(3.5, 7 * px), carR: Math.max(2, 4 * px) })); },
    pit(o) {
      e.pit.classList.toggle('on', !!o); e.box.classList.toggle('pits', !!o); if (!o) return;
      const S = F1.HUD.set; S.html(e.t.advice, o.advice); S.text(e.t.pithint, o.hint);
      S.html(e.pitCh, o.tyres.map(c => `<b data-c="${c}" class="${c === o.sel ? 'sel' : ''}"><i class="c-${c}">${c}</i>${COMP[c] || c}</b>`).join(''));
    },
    mouse(o) {
      F1.HUD.set.on(e.mouse, 'on', o); if (!o) return; const { style, text } = F1.HUD.set;
      style(e.mz, 'width', (o.dead * 100).toFixed(1) + '%'); style(e.mi, 'left', (50 + Math.min(0, o.out) * 50).toFixed(1) + '%'); style(e.mi, 'width', (Math.abs(o.out) * 50).toFixed(1) + '%'); style(e.ms, 'left', (50 + o.raw * 50).toFixed(1) + '%');
      text(e.t.mode, o.locked ? 'Mouse steering' : 'Mouse steering, cursor free');
    },
    remove() { e = null; rows = []; },
  };

  // The viewer says itself when its list of events is open (a class: a :has() rule on it would be checked at every text it writes)
  const list = new MutationObserver(M => M[0].target.parentElement.classList.toggle('events', M[0].target.classList.contains('on')));
  const find = () => { const l = $(document, '#viewer > .vw-list'); if (l) { seek.disconnect(); list.observe(l, { attributes: true, attributeFilter: ['class'] }); } return l; }, seek = new MutationObserver(find);

  // ================= the skin =================
  Skin.register({
    id: 'tag', name: 'Tag', hud: HUD, screens: S, parts: Parts,
    showroom: { team: VIEW3, driver: VIEW3 },
    mount() { G.addEventListener('resize', onSize); if (!find()) seek.observe(document.body, { childList: true }); },
    unmount() { G.removeEventListener('resize', onSize); seek.disconnect(); list.disconnect(); boards.clear(); },
    bg: {
      mount(host) { Paper.cv = h('canvas', 'tg-land'); Paper.key = ''; host.append(Paper.cv); Paper.draw(); },
      unmount() { Paper.cv = null; Paper.key = ''; },
      screen(id) { if (id !== 'loading') onLoad = null; },
      progress(p) { if (onLoad) onLoad(p); },
    },
    draw: {
      minimap: { edge: '#131314', line: '#fff', start: RED, me: RED, meEdge: '#fff', meW: 2 },
      trackmap: { edge: null, s1: '#fff', s2: '#fff', s3: '#fff', mono: '#fff', overtake: null, start: RED, num: '#fff', font: '700 13px Archivo' },
      thumb: { line: '#fff', start: RED },
    },
  });
})(window);
