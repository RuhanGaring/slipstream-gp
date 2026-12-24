// neon's HUD: a night race's own instruments, each on its own black. The centre piece stands low in the middle, revs over
// battery over a gear twice as tall as anything beside it; the circuit is the thin line of the neon menus.
// Complete by itself: it stands with any menu theme on, and shares nothing with the menus of this name but the look
// (THEMES.md has the rules, css/huds/neon.css the drawing).
(function (G) {
  'use strict';
  const F1 = G.F1, SK = F1 && F1.Skin;
  if (!SK || !SK.registerHud) return;
  const h = SK.h, q = (e, s) => e.querySelector(s), qa = (e, s) => [...e.querySelectorAll(s)];
  const C = { ground: '#0a0712', go: '#c8ff2e', you: '#5b1fc4' };
  const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

  // ---------- the game's words ----------
  const plain = s => { const e = h('i'); e.innerHTML = s; return e.textContent; };
  // the game writes its race messages like a display: 'A > B  /  C' is read here as a sentence
  // (a driver's three letters stay capitals)
  const codes = () => { let c = codes.c; if (!c) { c = codes.c = new Set(); for (const t of F1.Data.TEAMS) for (const d of t.drivers) c.add(d[2]); } return c; };
  const tidy = s => (plain(s).match(/\b[A-Z]{3}\b/g) || []).filter(x => codes().has(x)).reduce((r, x) => r.replace(new RegExp('\\b' + x + '\\b', 'i'), x), nice(s)).replace(/\s+>\s+/g, ', then ').replace(/\s+\/\s+(?!\d)/g, ', ');
  const nice = s => { s = plain(s); return s === s.toUpperCase() ? (s.charAt(0) + s.slice(1).toLowerCase()).replace(/\bq([1-3])\b/g, 'Q$1').replace(/\b[aA]i\b/g, 'AI').replace(/\bgrand prix\b/i, 'Grand Prix') : s; };
  // the car's parts by name, as the damage list has them short
  const PART = [[/^SUSP (F|R)(L|R)/, (m, a, b) => `Suspension ${a === 'F' ? 'front' : 'rear'} ${b === 'L' ? 'left' : 'right'}`], [/^(FRONT WING|SIDEPOD) (L|R)\b/, (m, a, b) => `${b === 'L' ? 'Left' : 'Right'} ${a.toLowerCase()}`]];
  const part = s => { for (const [r, f] of PART) if (r.test(s)) return s.replace(r, f).replace(' LOST', ' lost'); return nice(s); };

  // ---------- the circuit, seen from the air ----------
  // x across, y away, z up, the circuit's half length 1
  const SP = 0.6, CP = 0.8, PK = 0.27;
  // a circuit made ready for drawing: about 420 points, turned so that it lies across the picture
  const shapes = new WeakMap();
  function shape(tr) {
    let q = shapes.get(tr);
    if (q) return q;
    const n = Math.min(460, tr.N), st = tr.N / n;
    let mx = 0, my = 0;
    for (let i = 0; i < tr.N; i++) { mx += tr.x[i]; my += tr.y[i]; }
    mx /= tr.N; my /= tr.N;
    let xx = 0, yy = 0, xy = 0;
    for (let i = 0; i < tr.N; i++) { const a = tr.x[i] - mx, b = my - tr.y[i]; xx += a * a; yy += b * b; xy += a * b; }
    const yaw = -0.5 * Math.atan2(2 * xy, xx - yy) - 0.2, c = Math.cos(yaw), s = Math.sin(yaw);
    q = { n, x: new Float32Array(n), y: new Float32Array(n), z: new Float32Array(n), nx: new Float32Array(n), ny: new Float32Array(n), go: new Uint8Array(n) };
    let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9, z0 = 1e9, z1 = -1e9;
    const ix = k => Math.min(tr.N - 1, Math.round(k * st));
    for (let k = 0; k < n; k++) {
      const i = ix(k), a = tr.x[i] - mx, b = my - tr.y[i];
      q.x[k] = a * c - b * s; q.y[k] = a * s + b * c; q.z[k] = tr.z ? tr.z[i] : 0;
      x0 = Math.min(x0, q.x[k]); x1 = Math.max(x1, q.x[k]); y0 = Math.min(y0, q.y[k]); y1 = Math.max(y1, q.y[k]); z0 = Math.min(z0, q.z[k]); z1 = Math.max(z1, q.z[k]);
    }
    const R = Math.max((x1 - x0) / 2, (y1 - y0) / 2.4), ox = (x0 + x1) / 2, oy = (y0 + y1) / 2, ex = z1 - z0 > 4 ? Math.min(5, 0.07 * R / (z1 - z0)) : 0;
    for (let k = 0; k < n; k++) { q.x[k] = (q.x[k] - ox) / R; q.y[k] = (q.y[k] - oy) / R; q.z[k] = ex ? (q.z[k] - z0) * ex / R : 0; }
    q.flat = !ex;
    for (let k = 0; k < n; k++) {
      const a = (k + n - 1) % n, b = (k + 1) % n, dx = q.x[b] - q.x[a], dy = q.y[b] - q.y[a], l = Math.hypot(dx, dy) || 1;
      q.nx[k] = -dy / l; q.ny[k] = dx / l;
      const m = k * tr.L / n;
      for (const z of tr.drs || []) if (z.end >= z.act ? m >= z.act && m <= z.end : m >= z.act || m <= z.end) q.go[k] = 1;
    }
    shapes.set(tr, q);
    return q;
  }

  // the camera that puts the circuit into a rectangle of the page
  function camera(q, x, y, w, hh) {
    let a = 1e9, b = -1e9, c = 1e9, d = -1e9;
    for (let k = 0; k < q.n; k++) { const m = 1 / (1 + q.y[k] * CP * PK), sx = q.x[k] * m, sy = -(q.y[k] * SP + q.z[k] * CP) * m; a = Math.min(a, sx); b = Math.max(b, sx); c = Math.min(c, sy); d = Math.max(d, sy); }
    const S = Math.min(w / (b - a), hh / (d - c));
    return { S, cx: x + w / 2 - (a + b) / 2 * S, cy: y + hh / 2 - (c + d) / 2 * S };
  }
  const put = (V, x, y, z, o) => { const m = 1 / (1 + y * CP * PK); o[0] = V.cx + x * V.S * m; o[1] = V.cy - (y * SP + z * CP) * V.S * m; return m; };

  // the road itself as a band as wide as it looks from up here
  const XY = new Float32Array(4096), px = [0, 0];
  function band(g, q, V, a, b, wide) {
    // from point a to point b (fractions of a point allowed at the end), both sides of the road, one shape
    const n = q.n, m = Math.ceil(b - a); let c = 0;
    for (let i = 0; i <= m; i++) {
      const t = Math.min(b, a + i), k = Math.floor(t) % n, k2 = (k + 1) % n, f = t - Math.floor(t);
      const s = put(V, q.x[k] + (q.x[k2] - q.x[k]) * f, q.y[k] + (q.y[k2] - q.y[k]) * f, q.z[k] + (q.z[k2] - q.z[k]) * f, px);
      // (the road's own normal seen from the camera, so the band is thinner where it runs into the distance)
      const ux = q.nx[k], uy = -q.ny[k] * SP, r = wide * s * 0.5 / Math.max(0.62, Math.hypot(ux, uy));
      XY[c++] = px[0] + ux * r; XY[c++] = px[1] + uy * r; XY[c++] = px[0] - ux * r; XY[c++] = px[1] - uy * r;
    }
    g.beginPath(); g.moveTo(XY[0], XY[1]);
    for (let i = 4; i < c; i += 4) g.lineTo(XY[i], XY[i + 1]);
    for (let i = c - 4; i >= 0; i -= 4) g.lineTo(XY[i + 2], XY[i + 3]);
    g.closePath(); g.fill();
  }
  // the whole lap as a line, white, and yellow-green where one may overtake
  function lap(g, q, V, w) {
    for (let k = 1, s = 0; k <= q.n; k++) if (k === q.n || q.go[k] !== q.go[s]) { g.fillStyle = q.go[s] ? C.go : '#fff'; band(g, q, V, s, k, w); s = k; }
  }

  // ---------- the HUD ----------
  // Sizes are in em of #hud-skin: 1em is 16 px of a 1080 line screen, times the player's HUD size.
  const N = { e: null, rows: [], g: null, map: null, f: 16, key: '', bt: 0, late: new Set() };
  // (what is still to come is forgotten when the HUD is taken off)
  const later = (f, ms) => { const x = setTimeout(() => { N.late.delete(x); f(); }, ms); N.late.add(x); };
  const TY = { S: '#ff4b41', M: '#ffcc1f', H: '#e9edf2', I: '#2bd66b', W: '#3aa0ff' }, TNAME = { S: 'Soft', M: 'Medium', H: 'Hard', I: 'Inter', W: 'Wet' };
  const W0 = 35, H0 = 11.75, WT = 13, HT = 5.25, WP = 20.5, HP = 4.75; // the centre piece, em; on a phone; on an upright one a flat strip across the car's rear
  // the car from above, its nose up: the parts the damage list names, each a shape of its own
  const CAR = '<svg class="hy-v" viewBox="0 0 60 124" aria-hidden="true"><path data-p="fwL" d="M4 6L27 3v9L4 16z"/><path data-p="fwR" d="M56 6L33 3v9l23 4z"/><path data-p="nose" d="M28.500 3h3L35 40H25z"/><path data-p="podL" d="M23 50l-9 9v26l8 13h2z"/><path data-p="podR" d="M37 50l9 9v26l-8 13h-2z"/><path data-p="gbox" d="M25 42h10l3 34-5 32h-6l-5-32z"/><path data-p="rw" d="M12 110h36v9H12z"/></svg>';
  const HUD = {
    build(box) {
      box.innerHTML = `
        <div class="ht"><div class="ht-h"><b data-k="lap"></b><span data-k="laps"></span><em data-k="short"></em></div><div class="ht-r"></div></div>
        <div class="hz"><div class="hc"><div class="hc-p"><b data-k="pos"></b><span data-k="cars"></span></div>
          <div class="hc-t"><b data-k="cur"></b><span><i>Last</i><u data-k="last"></u></span><span><i>Best</i><u data-k="best"></u></span></div>
          <div class="hc-s"><i></i><i></i><i></i></div><div class="hc-d" data-k="delta"></div><div class="hc-w" data-k="warn"></div></div><div class="hk"></div></div>
        <div class="hm"><div class="hm-f" data-k="flag"></div><div class="hm-l"><i></i><i></i><i></i><i></i><i></i></div><div class="hm-b"><b data-k="big"></b></div><div class="hm-m"></div></div>
        <canvas class="hv"></canvas><canvas class="hv hv2"></canvas>
        <div class="hd-o"><b data-k="ot"></b><b data-k="tell"></b></div>
        <div class="hd"><canvas></canvas><div class="hd-s"><b data-k="speed"></b><span data-k="unit"></span></div><div class="hd-g"><b data-k="gear"></b></div><div class="hd-r"><b data-k="rpm"></b><span data-k="xm"></span></div><div class="hd-e"><b data-k="soc"></b><span data-k="mode"></span></div></div>
        <div class="hy"><div class="hy-c">${[0, 1, 2, 3].map(k => `<div class="w${k}"><i><u></u></i><b></b></div>`).join('')}${CAR}<div class="hy-t"><b data-k="tyre"></b><span data-k="tlaps"></span><span data-k="ttemp"></span><span data-k="fuel"></span></div></div><div class="hy-d" data-k="dmg"></div><div class="hy-p" data-k="open"></div></div>
        <div class="hp"><h3>Pit stop</h3><p data-k="advice"></p><div class="hp-t"></div><small data-k="pithint"></small></div>
        <div class="hu"><i class="hu-z"></i><i class="hu-r"></i><i class="hu-o"></i><span data-k="mm"></span></div>
        <div class="hs l"><i></i></div><div class="hs r"><i></i></div>`;
      const s = x => q(box, x), t = {};
      for (const x of qa(box, '[data-k]')) t[x.dataset.k] = x;
      N.e = { box, t, tower: s('.ht'), head: s('.ht-h'), list: s('.ht-r'), card: s('.hc'), sec: qa(box, '.hc-s i'), lights: s('.hm-l'), lamp: qa(box, '.hm-l i'), bigBox: s('.hm-b'), msgs: s('.hm-m'), line: s('.hv'), dots: s('.hv2'), dash: s('.hd'), cv: s('.hd canvas'), tyres: s('.hy'), soc: s('.hd-e'), parts: qa(box, '.hy-v [data-p]'), wheel: qa(box, '.hy-c > div').map(e => ({ e, v: q(e, 'b'), u: q(e, 'u'), k: '' })), pit: s('.hp'), row: s('.hp-t'), ms: s('.hu'), msZ: s('.hu-z'), msR: s('.hu-r'), msO: s('.hu-o'), sl: s('.hs.l'), sr: s('.hs.r'), hints: s('.hk') };
      N.key = ''; N.rows = []; HUD.fit();
      G.addEventListener('resize', HUD.fit);
    },
    // the canvases, for the size the HUD has now
    fit() {
      if (!N.e) return;
      const f = parseFloat(getComputedStyle(N.e.box).fontSize), touch = N.e.box.classList.contains('touch'); N.f = f;
      const up = touch && G.innerHeight > G.innerWidth, at = up ? q(N.e.box, '.hz') : N.e.box;
      if (N.e.line.parentNode !== at) { at.appendChild(N.e.line); at.appendChild(N.e.dots); } // (upright: the map follows the times, away from the hand that steers)
      N.touch = touch; N.w = up ? WP : touch ? WT : W0; N.h = up ? HP : touch ? HT : H0; N.g = F1.HUD.canvas(N.e.cv, N.w * f, N.h * f); N.bar = '';
      const w = Math.round((touch ? 8 : 17) * f), h = Math.round((up ? 4.25 : touch ? 5.25 : 12) * f); N.mw = w; N.mh = h;
      N.lg = F1.HUD.canvas(N.e.line, w, h); N.dg = F1.HUD.canvas(N.e.dots, w, h); N.track = null;
    },
    setup(m) {
      const S = F1.HUD.set, e = N.e, t = e.t;
      e.box.classList.toggle('touch', m.touch); e.box.classList.toggle('tt', m.tt); e.box.classList.toggle('sim', m.sim);
      // (on a phone the tyres follow the lap card, so that a penalty or a missing delta moves them)
      { const to = m.touch ? q(e.box, '.hz') : e.box; if (e.tyres.parentNode !== to) to.appendChild(e.tyres); }
      e.list.textContent = '';
      N.rows = Array.from({ length: m.tt ? 0 : m.cars }, () => { const r = h('div', 'hr', '<b></b><i></i><strong></strong><span></span><em></em>'); e.list.appendChild(r); const c = r.children; return { el: r, p: c[0], c: c[1], n: c[2], g: c[3], t: c[4], key: '' }; });
      S.text(t.unit, m.units.toLowerCase()); e.msgs.textContent = '';
      N.rpm = -1; e.hints.innerHTML = m.hints.map(([k, what]) => `<div><span>${what}</span><b>${k}</b></div>`).join('');
      e.bigBox.classList.remove('on'); HUD.fit();
    },
    update(m) {
      const { text, html, on, style, cls } = F1.HUD.set, e = N.e, t = e.t, Ux = F1.U;
      // the centre piece
      text(t.speed, m.speed); text(t.gear, m.gear); on(e.dash, 'shift', m.shift); on(e.dash, 'blink', m.blink);
      // the clock
      text(t.cur, Ux.fmtTime(m.time.cur));
      const d = m.time.delta; on(t.delta, 'on', d != null); if (d != null) { text(t.delta, Ux.fmtGap(d)); on(t.delta, 'up', d > 0); }
      m.sectors.forEach((s, k) => cls(e.sec[k], s));
      on(e.lights, 'on', m.lights.show); e.lamp.forEach((x, k) => on(x, 'on', k < m.lights.on));
      style(e.sl, 'opacity', m.spot.l.toFixed(2)); style(e.sr, 'opacity', m.spot.r.toFixed(2));
      if (m.fast) { gauges(m); const n = Math.round(m.rpm / 50) * 50; if (n !== N.rpm) { N.rpm = n; text(t.rpm, n < 1000 ? '' + n : (n / 1000 | 0) + ',' + ('' + (1000 + n % 1000)).slice(1)); } }
      if (m.slow) {
        text(t.lap, 'Lap ' + m.lap); text(t.laps, m.tt ? '' : '/' + m.laps);
        text(t.pos, m.tt ? m.lap : m.pos); text(t.cars, m.tt ? 'Lap' : '/' + m.cars); on(t.pos, 'dig2', (m.tt ? m.lap : m.pos) > 9);
        text(t.last, m.time.last ? Ux.fmtTime(m.time.last) : '-'); text(t.best, m.time.best ? Ux.fmtTime(m.time.best) : '-');
        text(t.short, m.tower.full ? 'Full' : ''); on(e.box, 'busy', !!(m.penalty || m.warnings) + !!m.damage.any + !!(m.sim && m.pitOpen) > 1);
        // flags stand at the top, and colour the tower's head
        const f = m.flag, F = { yellow: `Yellow flag<span>${f.dist} m</span>`, blue: 'Blue flag<span>Let the leader by</span>', sc: 'Safety car<span>Hold position</span>' };
        html(t.flag, F[f.kind] || ''); cls(t.flag, 'hm-f ' + f.kind); cls(e.head, 'ht-h ' + f.kind);
        // energy
        const soc = m.soc == null ? '' : Math.round(m.soc * 100) + '%'; text(t.soc, soc); on(e.soc, 'none', !soc);
        text(t.mode, m.soc == null ? '' : m.harvLimit ? 'Charge limit' : m.deploying ? 'Boost' : m.harvesting ? 'Charging' : ['Battery', 'Hotlap', 'Charge'][m.ersMode] || 'Battery');
        text(t.xm, m.xmode ? 'X-mode' : 'rpm'); on(t.xm, 'on', m.xmode);
        text(t.ot, m.overtake === 'on' ? 'Overtake on' : m.overtake ? 'Overtake ready' : ''); cls(t.ot, m.overtake);
        text(t.tell, m.boxing ? 'Box this lap' : m.limiter ? 'Pit limiter' : m.manual && !m.touch ? 'Manual' : ''); cls(t.tell, m.boxing || m.limiter ? 'box' : '');
        html(t.warn, [m.penalty ? `<b>+${m.penalty} s penalty</b>` : '', m.warnings ? `<span>${m.warnings} ${m.warnings === 1 ? 'warning' : 'warnings'}</span>` : ''].join('')); on(t.warn, 'on', m.penalty || m.warnings);
        on(e.hints, 'on', m.hintsOn && !m.touch);
        if (m.sim) {
          const y = m.tyre; html(t.tyre, `<i style="--c:${TY[y.id]}">${y.id}</i>${TNAME[y.id] || y.name}`); text(t.tlaps, y.laps + (y.laps === 1 ? ' lap' : ' laps')); text(t.ttemp, y.note ? nice(y.note) : Math.round(y.temp) + '°C'); on(t.ttemp, 'hot', y.note);
          text(t.fuel, m.fuel.toFixed(m.fuel < 99.95 ? 1 : 0) + ' kg fuel'); for (const x of e.parts) { const v = m.damage.parts[x.dataset.p] || 0; const c = v > 0.6 ? 'd2' : v > 0.1 ? 'd1' : ''; if (x._c !== c) { x._c = c; x.setAttribute('class', c); } }
          y.wheels.forEach((w, k) => { const o = e.wheel[k], key = w.off ? 'off' : w.puncture ? 'puncture' : Math.round((1 - w.wear) * 100) + '|' + w.state; if (o.k === key) return; o.k = key; const left = Math.max(0, Math.round((1 - w.wear) * 100)); o.v.textContent = w.off ? 'Lost' : w.puncture ? 'Flat' : left; o.u.style.transform = `scaleY(${w.off || w.puncture ? 0 : left / 100})`; o.e.className = `w${k} ` + (w.off || w.puncture ? 'gone' : 't' + w.state + (left < 35 ? ' worn' : '')); });
          html(t.dmg, m.damage.any ? m.damage.list.slice(0, 2).map(x => `<div>${part(x)}</div>`).join('') : ''); on(t.dmg, 'on', m.damage.any);
          on(e.tyres, 'both', m.damage.any && m.pitOpen); html(t.open, m.pitOpen ? `Pit window open<span>Fit ${(TNAME[m.pitTyre] || '').toLowerCase()}</span>` : ''); on(t.open, 'on', m.pitOpen);
        } else { html(t.dmg, m.damage.any ? m.damage.list.map(x => `<div>${part(x)}</div>`).join('') : ''); on(t.dmg, 'on', m.damage.any); }
      }
      if (m.tower.fresh) {
        let was = -1;
        for (let k = 0; k < m.tower.n; k++) {
          const r = N.rows[k], c = m.tower.rows[k]; if (!r) break;
          style(r.el, 'display', c.shown ? '' : 'none');
          if (!c.shown) continue;
          on(r.el, 'sep', was >= 0 && k - was > 1); was = k;
          const key = c.key + (c.pit ? 'p' : ''); if (r.key === key) continue; r.key = key;
          r.p.textContent = c.pos; r.c.style.background = c.color; r.n.textContent = c.code; r.g.textContent = c.out ? 'Out' : c.pit ? 'In pit' : c.kind === 'lead' ? (c.gap === 'FINISH' ? 'Finished' : 'Leader') : nice(c.gap);
          r.t.textContent = m.sim ? c.tyre : ''; r.t.style.color = c.me ? '#fff' : TY[c.tyre];
          r.el.className = 'hr' + (c.me ? ' me' : '') + (c.fastest ? ' fl' : '') + (c.out ? ' out' : '') + (c.pit ? ' pit' : '') + (r.el.classList.contains('sep') ? ' sep' : '');
        }
      }
    },
    message(o) {
      if (/^SAFETY CAR DEPLOYED/i.test(o.text)) return; // (the flag at the top already says it, for as long as it lasts)
      const d = h('div', o.kind, `<b>${tidy(o.text)}</b>${o.sub ? `<span>${tidy(o.sub)}</span>` : ''}`), m = N.e.msgs;
      m.appendChild(d); while (m.children.length > 3) m.firstChild.remove();
      later(() => { d.classList.add('out'); later(() => d.remove(), 160); }, o.dur * 1000);
    },
    big(s) {
      const b = N.e.bigBox; N.e.t.big.textContent = nice(s); b.className = 'hm-b' + (/GO|GREEN/.test(s) ? ' go' : /SAFETY/.test(s) ? ' sc' : ''); void b.offsetWidth; b.classList.add('on');
      clearTimeout(N.bt); N.bt = setTimeout(() => b.classList.remove('on'), 1700);
    },
    // the circuit in the menus' own line, and the cars on it
    map(m) {
      const tr = m.race && m.race.track; if (!tr || !N.lg) return;
      const Q = shape(tr), g = N.dg, p = [0, 0];
      if (N.track !== tr) { N.track = tr; N.V = camera(Q, 8 + N.f * 0.4, 8 + N.f * 0.4, N.mw - 16 - N.f * 0.8, N.mh - 16 - N.f * 0.8); const l = N.lg; l.clearRect(0, 0, N.mw, N.mh); const R = N.f / 16 * (N.touch ? 0.7 : 1); l.fillStyle = 'rgba(10,7,18,.4)'; band(l, Q, N.V, 0, Q.n, 17 * R); l.fillStyle = C.ground; band(l, Q, N.V, 0, Q.n, 11.5 * R); lap(l, Q, N.V, 3.6 * R); }
      g.clearRect(0, 0, N.mw, N.mh);
      const at = c => { const k = (((c.loc.s % tr.L) + tr.L) % tr.L) / tr.L * Q.n | 0; put(N.V, Q.x[k], Q.y[k], Q.z[k], p); };
      const dot = (r, f, o) => { g.fillStyle = o; g.beginPath(); g.arc(p[0], p[1], r + 1.6, 0, 7); g.fill(); g.fillStyle = f; g.beginPath(); g.arc(p[0], p[1], r, 0, 7); g.fill(); };
      const R = N.f / 16 * (N.touch ? 0.75 : 1); const net = m.race.net, men = []; for (const c of m.race.cars) { if (c === m.car || c.retired || c.hidden) continue; if (net && net.man(c)) { men.push(c); continue; } at(c); dot(3.4 * R, F1.HUD.teamColor(c.team), C.ground); }
      for (const c of men) { at(c); dot(6.6 * R, '#fff', C.ground); dot(3.4 * R, F1.HUD.teamColor(c.team), F1.HUD.teamColor(c.team)); } // (a person: larger, with a ring)
      if (m.car && m.car.loc) { at(m.car); dot(6 * R, C.you, '#fff'); }
    },
    pit(o) {
      const e = N.e, S = F1.HUD.set; S.on(e.pit, 'on', !!o); S.on(e.box, 'pitting', !!o); if (!o) return;
      S.html(e.t.advice, o.advice.replace('ENGINEER: ', 'Engineer: ')); S.text(e.t.pithint, nice(o.hint));
      S.html(e.row, o.tyres.map(c => `<div data-c="${c}" class="${c === o.sel ? 'f' : ''}"><i style="--c:${TY[c]}">${c}</i>${TNAME[c]}</div>`).join(''));
    },
    mouse(o) {
      const e = N.e, S = F1.HUD.set; S.on(e.ms, 'on', !!o); if (!o) return;
      S.style(e.msZ, 'width', (o.dead * 100).toFixed(1) + '%'); S.style(e.msR, 'left', (50 + o.raw * 50).toFixed(1) + '%');
      S.style(e.msO, 'left', (o.out < 0 ? 50 + o.out * 50 : 50).toFixed(1) + '%'); S.style(e.msO, 'width', (Math.abs(o.out) * 50).toFixed(1) + '%');
      S.text(e.t.mm, o.locked ? 'Mouse steering' : 'Mouse steering, cursor free');
    },
    remove() { G.removeEventListener('resize', HUD.fit); clearTimeout(N.bt); for (const x of N.late) clearTimeout(x); N.late.clear(); N.e = null; N.rows = []; N.g = N.lg = N.dg = null; N.track = null; },
  };
  // the revs over the battery, throttle and brake beside the gear: one small canvas, redrawn when a bar moved a pixel
  function gauges(m) {
    const f = N.f, g = N.g, T = N.touch, W = N.w * f, a = f * (T ? 0.625 : 1.5), w = W - a * 2, y0 = (T ? 0.5 : 1.125) * f, h0 = (T ? 0.5 : 1) * f, y1 = (T ? 1.3125 : 2.875) * f, h1 = (T ? 0.3125 : 0.625) * f, x1 = T ? a : a + 4 * f, w1 = T ? w : w - 9.75 * f;
    const R = m.rpmMax, lo = 4000, r = clamp((m.rpm - lo) / (R - lo), 0, 1), red = (m.rpmRed - lo) / (R - lo), s = m.soc == null ? 0 : m.soc, bh = 5.9 * f, by = 4.6 * f;
    const key = [Math.round(r * w), Math.round(s * w1), Math.round(m.thr * bh), Math.round(m.brk * bh), m.blink, m.shift, m.harvesting, m.deploying].join();
    if (key === N.bar) return; N.bar = key;
    g.clearRect(0, 0, W, N.h * f);
    // (every bar ends in the cut corner)
    const bar = (x, y, ww, hh, v, base, fill) => { const c = hh * 0.7, sh = u => { g.beginPath(); g.moveTo(x, y); g.lineTo(x + u, y); g.lineTo(x + u, y + hh - (u >= ww - c ? c : 0)); if (u >= ww - c) g.lineTo(x + u - c, y + hh); g.lineTo(x, y + hh); g.closePath(); }; g.fillStyle = base; sh(ww); g.fill(); if (v > 0.5) { g.fillStyle = fill; sh(Math.min(ww, v)); g.fill(); } };
    bar(a, y0, w, h0, r * w, 'rgba(255,255,255,.2)', m.shift ? (m.blink ? C.go : '#fff') : '#fff');
    g.fillStyle = r > red ? '#ff3b57' : 'rgba(255,59,87,.55)'; g.fillRect(a + red * w, y0, Math.max(0, (Math.max(r, 1) - red) * w - h0 * 0.7), 0.1875 * f);
    if (r > red && !m.shift) { g.fillStyle = '#ff3b57'; g.fillRect(a + red * w, y0, (r - red) * w, h0); }
    g.fillStyle = 'rgba(10,7,18,.95)'; for (let k = 5000; k < R; k += 1000) g.fillRect(a + (k - lo) / (R - lo) * w - 1, y0, 2, h0);
    if (m.soc != null) { bar(x1, y1, w1, h1, s * w1, 'rgba(255,255,255,.2)', m.harvesting ? '#e6ff9c' : C.go); g.fillStyle = 'rgba(10,7,18,.95)'; for (let k = 1; k < 4; k++) g.fillRect(x1 + w1 * k / 4 - 1, y1, 2, h1); }
    if (T) return; // (on a phone the thumbs are on the pedals)
    const v = (x, k, c) => { const ww = 0.625 * f; g.fillStyle = 'rgba(255,255,255,.2)'; g.fillRect(x, by, ww, bh); g.fillStyle = c; g.fillRect(x, by + bh * (1 - k), ww, bh * k); };
    v(W / 2 - 4.75 * f, clamp(m.brk, 0, 1), '#ff3b57'); v(W / 2 + 4.125 * f, clamp(m.thr, 0, 1), '#fff');
  }

  SK.registerHud({ id: 'neon', name: 'Neon', hud: HUD });
})(window);
