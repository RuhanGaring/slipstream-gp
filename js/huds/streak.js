// Streak's HUD: low centre a dial for the battery, the gear, a dial for the speed with the revs round it, the shift
// lights over them. Top left the order, top right the clock, low left the map, low right the car.
// Complete by itself: it stands with any menu theme, and its look is css/huds/streak.css alone.
(function (G) {
  'use strict';
  const F1 = G.F1, Skin = F1.Skin, doc = document, { h } = Skin;
  const qa = (e, s) => Array.from(e.querySelectorAll(s));
  const upper = s => s.charAt(0).toUpperCase() + s.slice(1);
  // the ways the game shouts are turned down to plain words where a sentence stands
  const calm = s => (/[a-z]/.test(s) ? s : upper(s.toLowerCase().replace(/\b(ai|abs|hud|fov|f1|drs|hdr|agx|fxaa|gp|q[123])\b/g, x => (x === 'agx' ? 'AgX' : x.toUpperCase())).replace(/ [lr](?= |$)/g, x => x.toUpperCase())));

  // (in a message a driver's three letters stay capitals, and so does the P of a place; a circuit's name alone stands as it is written)
  let codes = null;
  const named = s => { const D = s && [...Object.values(F1.MapNames || {}).map(name => ({ name })), ...F1.Tracks.list(), ...F1.Tracks.DEFS].find(d => d.name && d.name.toUpperCase() === s); return D && D.name; };
  const told = s => { const n = named(s); if (n) return n; codes = codes || new Set(F1.Data.TEAMS.flatMap(t => t.drivers.map(d => d[2]))); return (s.match(/\b[A-Z]{3}\b/g) || []).filter(x => codes.has(x)).reduce((r, x) => r.replace(new RegExp('\\b' + x + '\\b', 'i'), x), calm(s).replace(/\bp(?=\d+\b)/g, 'P')); };

  // (1 unit: 1 px at 1080p)
  const MINIMAP = { pad: 14, edge: 'rgba(12,5,8,.82)', edgeW: 11, line: '#fff', lineW: 3.5, start: '#fff', startL: 13, me: '#ff2d4a', meEdge: '#fff', meW: 2.5, meR: 6, carEdge: 'rgba(12,5,8,.9)', carW: 1.5, carR: 4 };
  const RED = '#ff5d50', GREEN = '#2fd07a', BLUE = '#4b9dff';
  const DW = 560, DH = 152, LX = 76, RX = DW - 76, CY = 76, RB = 72, RA = 58, A0 = Math.PI * 0.78, A1 = Math.PI * 2.22;
  const HEAT = [[84, 150, 255], [110, 205, 225], [47, 208, 122], [255, 190, 40], [255, 78, 64]];
  let e = null, rows = [], dg = null, cg = null, body = null, scale = 1, red0 = 0, mapSize = 0;
  let panel = null; // (what stands low in the middle: DIALS, or the panel of a HUD that shares this board, see boardWith)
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
    const part = (k, f) => { const v = Array.isArray(k) ? Math.max(...k.map(x => P[x] || 0)) : P[k] || 0; g.fillStyle = v > 0.08 ? `rgb(${Math.round(190 + 65 * v)},${Math.round(130 - 60 * v)},${Math.round(120 - 60 * v)})` : panel.carTones.body; f(); };
    const poly = L => { g.beginPath(); L.forEach((p, k) => (k ? g.lineTo(p[0], p[1]) : g.moveTo(p[0], p[1]))); g.closePath(); g.fill(); };
    part('fwL', () => poly([[C - 2, 8], [C - 34, 14], [C - 34, 21], [C - 2, 17]])); part('fwR', () => poly([[C + 2, 8], [C + 34, 14], [C + 34, 21], [C + 2, 17]]));
    part('nose', () => poly([[C - 4, 20], [C + 4, 20], [C + 7, 52], [C - 7, 52]]));
    part('podL', () => poly([[C - 9, 56], [C - 19, 64], [C - 18, 92], [C - 9, 108]])); part('podR', () => poly([[C + 9, 56], [C + 19, 64], [C + 18, 92], [C + 9, 108]]));
    part(['floor', 'gbox'], () => poly([[C - 7, 55], [C + 7, 55], [C + 6, 126], [C - 6, 126]])); part('rw', () => g.fillRect(C - 24, 133, 48, 9));
    const at = [[5, 28, 17], [70, 28, 17], [2, 96, 21], [69, 96, 21]];
    m.tyre.wheels.forEach((w, k) => {
      const [x, y, W] = at[k], H = 34, c = HEAT[w.state + 2], wear = Math.max(0, Math.min(1, w.wear)) * H;
      if (w.off) { g.strokeStyle = RED; g.lineWidth = 2; g.setLineDash([4, 3]); g.strokeRect(x + 1, y + 1, W - 2, H - 2); g.setLineDash([]); return; }
      g.fillStyle = panel.carTones.worn; g.fillRect(x, y, W, H); g.fillStyle = `rgb(${c})`; g.fillRect(x, y + wear, W, H - wear);
      if (w.puncture) { g.strokeStyle = '#fff'; g.lineWidth = 3; g.beginPath(); g.moveTo(x + 2, y + 4); g.lineTo(x + W - 2, y + H - 4); g.moveTo(x + W - 2, y + 4); g.lineTo(x + 2, y + H - 4); g.stroke(); }
    });
  }
  const ring = id => `<i class="ty c-${id}">${id}</i>`;
  const session = m => { const r = m.race; return m.tt ? 'Time trial' : r.practice ? 'Practice' : r.quali != null || r.qLap ? 'Qualifying' : r.byLap ? 'Time attack' : 'Race'; };
  // the canvases, for the screen's own pixels: the window's size and the player's HUD size (a zoom on #hud) both count
  let zoom = 1;
  const zoomNow = () => parseFloat(doc.documentElement.style.getPropertyValue('--hud-k')) || 1;
  function board(cv, w, hh) { const g = F1.HUD.canvas(cv, w * zoom, hh * zoom); cv.style.width = w + 'px'; cv.style.height = hh + 'px'; return g; }
  // on a phone the dials stand between the steering thumb and the pedals, in what is left there
  const touchK = () => { const w = G.innerWidth, room = w > G.innerHeight ? w * 0.9 - 68 - 2 * Math.min(w * 0.17, 140) - 46 : w - 24; return Math.max(0.42, Math.min(0.62, room / 560)) * 560 / panel.width; };
  // in a low window the whole field listed would stand on the map: the rows close up as far as they can be read, and where
  // that is not enough the map steps aside while the list is whole
  function fitRows(m) {
    const em = parseFloat(getComputedStyle(e.box).fontSize), n = m.touch || m.tt ? 0 : m.cars, room = n ? (e.map.offsetTop - e.tl.offsetTop - e.tower.offsetTop - 0.8 * em - 5) / n - 1 : 1e3;
    e.box.style.setProperty('--row', Math.min(1.65 * em, Math.max(1.2 * em, room)).toFixed(2) + 'px'); e.tight = room < 1.2 * em;
    e.narrow = !m.touch && e.map.offsetLeft + 0.85 * mapSize > e.dash.offsetLeft; S().on(e.map, 'away', e.narrow); // (no room beside the dials)
  }
  function size(m) {
    const k = parseFloat(getComputedStyle(e.box).fontSize) / 16, u = m.touch ? touchK() : panel.share || 1; zoom = zoomNow(); scale = k * u;
    e.dash.style.setProperty('--u', u);
    const ink = board(e.dial, panel.width * scale, panel.height * scale);
    ink.scale(scale * zoom, scale * zoom);
    panel.size(ink, scale * zoom, m);
    cg = board(e.plan, 92 * k, 150 * k); cg.scale(k * zoom, k * zoom);
    mapSize = Math.round(232 * k); board(e.map, mapSize, mapSize);
    fitRows(m);
  }
  // (what is still to happen when the HUD goes)
  const waits = new Set();
  const later = (f, ms) => { const t = setTimeout(() => { waits.delete(t); f(); }, ms); waits.add(t); };
  const DIALS = {
    width: DW, height: DH, map: MINIMAP, carTones: { body: '#8d7b82', worn: '#4a383f' },
    tells: `<div class="h-tells"><span class="chip c-x">X-mode</span><span class="chip c-ov">Overtake</span>
      <span class="chip c-lim">Pit limiter</span><span class="chip c-box">Box this lap</span><span class="chip c-man">Manual</span></div>`,
    html: `<span class="h-bat"><b data-k="soc"></b><small>%</small></span><span class="h-mode" data-k="mode"></span>
      <b class="h-gear" data-k="gear"></b><b class="h-spd" data-k="speed"></b><span class="h-unit" data-k="unit"></span>`,
    build(box) {
      const chips = { x: '.c-x', ot: '.c-ov', lim: '.c-lim', bx: '.c-box', man: '.c-man' };
      for (const name in chips) e[name] = box.querySelector(chips[name]);
    },
    size(ink, density, m) {
      dg = ink;
      dialBody(m.rpmRed);
    },
    setup(m) { S().text(e.t.unit, m.units === 'MPH' ? 'mph' : 'km/h'); },
    update(m) {
      const { text, on } = S(), t = e.t, out = !m.inPit;
      text(t.speed, m.speed);
      text(t.gear, m.gear);
      // (two chips at the most, the pressing ones first; in the pit lane only the limiter, and no tip over the car)
      let left = 2;
      for (const [chip, wanted] of [[e.lim, m.limiter], [e.bx, m.boxing && out], [e.ot, m.overtake && out], [e.x, m.xmode && out], [e.man, m.manual && out]]) {
        const shown = !!wanted && left > 0;
        if (shown) left--;
        on(chip, 'on', shown);
      }
      on(e.ot, 'use', m.overtakeOn);
      if (m.fast) dials(m);
      if (!m.slow) return;
      text(t.soc, m.soc == null ? '' : pct(m.soc));
      text(t.mode, m.harvLimit ? 'Limit' : ['Battery', 'Hotlap', 'Charge'][m.ersMode]);
      on(t.mode, 'set', m.harvLimit || m.ersMode);
    },
    remove() {
      dg = body = null;
      red0 = 0;
    },
  };
  const HUD = {
    build(box, m) {
      panel = panel || DIALS;
      box.innerHTML = `
        <div class="h-tl"><div class="h-head"><span class="h-pos"><b data-k="pos"></b><small data-k="cars"></small></span><span class="h-lap"><small data-k="ses"></small><span><b data-k="lap"></b><small data-k="laps"></small></span></span></div><div class="h-tower"></div></div>
        <div class="h-tr"><div class="h-sec"><i></i><i></i><i></i></div><b class="h-cur" data-k="cur"></b><div class="h-t"><span>Last</span><b data-k="last"></b></div><div class="h-t"><span>Best</span><b data-k="best"></b></div><div class="h-delta" data-k="delta"></div></div>
        <div class="h-fines"><span class="chip warn" data-k="warn"></span><span class="chip red" data-k="pen"></span></div>
        <div class="h-top"><div class="h-flag" data-k="flag"></div><div class="h-lights"><i></i><i></i><i></i><i></i><i></i></div><div class="h-msgs"></div></div>
        <div class="h-big"><b data-k="big"></b></div>
        <canvas class="h-map"></canvas>
        <div class="h-br"><div class="h-win">${Skin.hudIcon('wrench')}<span><b>Pit window open</b><span data-k="fit"></span></span></div>
          <div class="h-car"><div><div class="h-ty" data-k="ty"></div><div class="h-t"><span>Wear</span><b data-k="wear"></b></div><div class="h-t"><span>Tyres</span><b data-k="temp"></b></div><div class="h-t"><span>Fuel</span><b data-k="fuel"></b></div></div><canvas></canvas><div class="h-dmg" data-k="dmg"></div></div></div>
        <div class="h-pit"><b class="hp-n" data-k="pittitle"></b><div class="hp-a" data-k="advice"></div>
          <div class="hp-r"></div><div class="hp-h" data-k="pithint"></div></div>
        <div class="h-dash">${panel.tells}
          <div class="h-ms"><i class="dz"></i><i class="out"></i><i class="raw"></i><span data-k="ms"></span></div>
          <div class="h-dial"><canvas></canvas>${panel.html}</div></div>
        <div class="h-spot l"></div><div class="h-spot r"></div><div class="h-hints"></div>`;
      const g = s => box.querySelector(s);
      e = { box, tl: g('.h-tl'), tower: g('.h-tower'), sec: qa(box, '.h-sec i'), tr: g('.h-tr'), lights: g('.h-lights'), lamp: qa(box, '.h-lights i'), msgs: g('.h-msgs'), big: g('.h-big'), map: g('.h-map'), win: g('.h-win'), car: g('.h-car'), plan: g('.h-car canvas'), pit: g('.h-pit'), pitRow: g('.hp-r'), dash: g('.h-dash'), dial: g('.h-dial canvas'), ms: g('.h-ms'), dz: g('.h-ms .dz'), out: g('.h-ms .out'), raw: g('.h-ms .raw'), spotL: g('.h-spot.l'), spotR: g('.h-spot.r'), hints: g('.h-hints'), t: {} };
      for (const x of box.querySelectorAll('[data-k]')) e.t[x.dataset.k] = x;
      panel.build(box);
      size(m); e.onsize = () => { if (e) size(F1.HUD.model); }; addEventListener('resize', e.onsize);
    },
    setup(m) {
      const s = S(); e.tower.textContent = ''; rows = [];
      for (let k = 0; k < (m.tt ? 0 : m.cars); k++) { const r = h('div', 'tw', '<b></b><i></i><span></span><em></em><u></u>'); e.tower.appendChild(r); rows.push({ el: r, c: r.children, key: '' }); }
      e.box.className = (m.touch ? 'touch' : '') + (m.tt ? ' tt' : '') + (m.sim ? ' sim' : ' arcade');
      s.text(e.t.laps, m.of); s.text(e.t.ses, m.tt ? 'Time trial' : session(m));
      panel.setup(m);
      e.msgs.textContent = ''; e.big.classList.remove('on'); e.dark = false;
      e.hints.innerHTML = m.hints.map(([k, w]) => `<div><span>${k.split(' ').map(x => (x === '/' ? '/' : `<span class="key">${x}</span>`)).join('')}</span>${upper(w)}</div>`).join('');
      size(m);
    },
    update(m) {
      const { text: T, on, style, cls } = S(), t = e.t;
      T(t.pos, m.pos === '-' ? '-' : 'P' + m.pos); T(t.cars, '/' + m.total); T(t.lap, (m.tt ? 'Lap ' : 'Lap ') + m.lap);
      T(t.cur, F1.U.fmtTime(m.time.cur)); T(t.last, F1.U.fmtTime(m.time.last)); T(t.best, F1.U.fmtTime(m.time.best));
      const dl = m.time.delta; T(t.delta, dl == null ? '' : F1.U.fmtGap(dl)); on(t.delta, 'on', dl != null); on(t.delta, 'up', dl > 0);
      for (let k = 0; k < 3; k++) cls(e.sec[k], m.sectors[k] || '');
      on(doc.body, 'h-streak-pits', m.inPit);
      on(e.lights, 'on', m.lights.show); if (m.lights.show) e.lamp.forEach((x, k) => on(x, 'on', k < m.lights.on));
      style(e.spotL, 'opacity', m.spot.l.toFixed(2)); style(e.spotR, 'opacity', m.spot.r.toFixed(2)); on(e.spotL, 'near', m.spot.l > 0.75); on(e.spotR, 'near', m.spot.r > 0.75);
      if (m.lights.show) e.dark = m.lights.on > 2; on(e.hints, 'on', m.hintsOn && !m.touch && !e.dark); // (the keys leave the picture with the third light)
      if (m.slow && zoomNow() !== zoom) size(m);
      panel.update(m);
      if (m.slow) {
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
        on(e.map, 'away', e.narrow || e.tight && !m.tower.short);
      }
    },
    message(o) {
      const d = h('div', 'msg ' + (o.kind || '') + (o.who ? ' own' : ''), `<b></b>${o.sub ? '<span></span>' : ''}`);
      d.firstChild.textContent = o.own(told(o.text)); if (o.sub) d.lastChild.textContent = o.own(told(o.sub.includes('SETTINGS >') ? o.sub.replace('>', ',') : o.sub));
      e.msgs.insertBefore(d, e.msgs.firstChild); while (e.msgs.children.length > 3) e.msgs.lastChild.remove();
      later(() => { d.classList.add('out'); later(() => d.remove(), 250); }, o.dur * 1000);
    },
    big(txt, color) {
      const b = e.t.big; b.textContent = txt; b.style.color = color || '#fff'; e.big.classList.add('on'); clearTimeout(e.bigT); e.bigT = setTimeout(() => { if (e) e.big.classList.remove('on'); }, 1300);
      if (!Skin.still() && b.animate) b.animate([{ transform: 'translateX(6%) scaleX(1.25)' }, { transform: 'none' }], { duration: 260, easing: 'cubic-bezier(.16,.8,.3,1)' });
    },
    map(m, draw) { if (!m.touch) draw(e.map, mapSize, panel.map); },
    pit(o) {
      e.pit.classList.toggle('on', !!o); if (!o) return;
      const s = S();
      s.text(e.t.pittitle, o.title);
      s.html(e.t.advice, o.advice); s.text(e.t.pithint, o.hint);
      s.html(e.pitRow, o.tyres.map(c => `<div data-c="${c}" class="${c === o.sel ? 'sel' : ''}">${ring(c)}<b>${calm(F1.Car.COMPOUNDS[c].name)}</b></div>`).join(''));
    },
    mouse(o) {
      e.ms.classList.toggle('on', !!o); if (!o) return;
      const s = S(); s.style(e.dz, 'width', (o.dead * 100).toFixed(1) + '%'); s.style(e.raw, 'left', (50 + o.raw * 50).toFixed(1) + '%');
      s.style(e.out, 'left', (o.out < 0 ? 50 + o.out * 50 : 50).toFixed(1) + '%'); s.style(e.out, 'width', (Math.abs(o.out) * 50).toFixed(1) + '%'); s.text(e.t.ms, o.locked ? 'Mouse steering' : 'Mouse steering, cursor free');
    },
    remove() { if (e) { removeEventListener('resize', e.onsize); clearTimeout(e.bigT); } waits.forEach(clearTimeout); waits.clear(); doc.body.classList.remove('h-streak-pits'); if (doc.body._on) delete doc.body._on['h-streak-pits']; if (panel) panel.remove(); e = cg = panel = null; rows = []; },
  };

  // The same board with another panel low in the middle (js/huds/orbit.js). own: what DIALS has; its look is a sheet of its own
  F1.boardWith = own => Object.assign({}, HUD, {
    build(box, m) {
      panel = own;
      HUD.build(box, m);
    },
  });

  Skin.registerHud({ id: 'streak', name: 'Streak', hud: HUD });
})(window);
