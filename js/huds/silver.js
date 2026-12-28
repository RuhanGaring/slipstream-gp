// The race HUD `silver`. It stands with any theme of the menus, so it takes nothing from theirs: its look is
// css/huds/silver.css, and what it needs it has in here.
(function (G) {
  'use strict';
  const F1 = G.F1, Skin = F1.Skin;
  const { h } = Skin;
  // Graphite slabs with white figures, cut on the same angle. What is yours is the light one: your row in the order, the
  // gear, the tyre you chose. Colour only ever says a state: green gained, yellow lost or caution, purple best of all.
  // the circuit's map: light road on a dark edge, the player a white dot in a red ring
  const MINI = { pad: 12, edge: 'rgba(21,24,28,.72)', edgeW: 7, line: '#fff', lineW: 3, start: '#ff4b55', startL: 11, me: '#fff', meEdge: '#d3101f', meR: 6, meW: 4, carR: 3.6, carW: 1.4, carEdge: '#fff' };
  const U = () => F1.U;
  const cname = c => (F1.Car.COMPOUNDS[c] || { name: c }).name;
  const HEAT = ['#5c9bff', '#58c8e0', '#35d67b', '#ffb52e', '#ff4b55'];
  let E = null, R = [], ring = null, bigT = 0;
  const waits = new Set(); // (the messages' clocks)
  const later = (f, ms) => { const t = setTimeout(() => { waits.delete(t); f(); }, ms); waits.add(t); };
  const wheelAt = [[13, 20], [71, 20], [12, 104], [70, 104]];
  const topCar = `<svg class="tc" viewBox="0 0 100 160" aria-hidden="true">
    <path class="p" data-p="fwL" d="M50 5L22 9l-4 11 32-3z"/><path class="p" data-p="fwR" d="M50 5l28 4 4 11-32-3z"/><path class="p" data-p="nose" d="M46 17h8l3 30H43z"/>
    <path class="p" data-p="floor" d="M40 50h20l3 6 9 6v38l-8 26H36l-8-26V62l9-6z"/><path class="p" data-p="podL" d="M41 62l-10 5v28l8 22h2z"/><path class="p" data-p="podR" d="M59 62l10 5v28l-8 22h-2z"/>
    <path class="c" d="M50 52l6 8v14H44V60z"/><path class="p" data-p="rw" d="M28 138h44v13H28z"/>
    ${wheelAt.map(([x, y], k) => `<rect class="w" data-w="${k}" x="${x}" y="${y}" width="${k < 2 ? 16 : 18}" height="${k < 2 ? 32 : 36}" rx="3"/>`).join('')}</svg>`;
  // the canvases take the size the css gives them (a phone's are smaller), and again when the window changes
  const size = () => {
    if (!E) return; for (const c of [E.ringCv, E.map]) c.style.width = c.style.height = '';
    const rs = Math.max(40, E.ringCv.clientWidth || 140), ms = E.map.clientWidth || 0;
    ring = F1.HUD.canvas(E.ringCv, rs, rs); E.rs = rs; E.lastRing = '';
    if (ms) F1.HUD.canvas(E.map, ms, ms); E.ms = ms;
  };
  const hud = {
    build(box) {
      box.innerHTML = `
        <div class="hd-tl"><div class="hd-head"><b class="pos" data-k="pos"></b><i class="of" data-k="of"></i><span class="lap"><small data-k="lapw">Lap</small><b data-k="lap"></b><i data-k="laps"></i></span></div><div class="hd-tower"></div></div>
        <div class="hd-tr"><div class="hd-clock"><small data-k="secw">Lap time</small><b data-k="cur"></b></div><div class="hd-delta" data-k="delta"></div>
          <div class="hd-sec"><i></i><i></i><i></i></div><div class="hd-lb"><span><small>Last</small><b data-k="last"></b></span><span><small>Best</small><b data-k="best"></b></span></div><div class="hd-warn"><span data-k="warn"></span><span class="pen" data-k="pen"></span></div></div>
        <div class="hd-tc"><div class="hd-lights"><i></i><i></i><i></i><i></i><i></i></div><div class="hd-flag"><b data-k="flag"></b><span data-k="flag2"></span></div><div class="hd-msgs"></div></div>
        <div class="hd-big"><b data-k="big"></b></div>
        <canvas class="hd-map"></canvas><div class="hd-hints"></div>
        <div class="hd-br"><div class="hd-tells"><span class="tell-box">Box this lap</span><span class="tell-pit"><b>Pit window</b> <i data-k="pitfit"></i></span><span class="tell-lim">Pit limiter</span><span class="tell-x">Straight mode</span><span class="tell-ot" data-k="ot"></span></div>
          <div class="hd-car"><div class="cr-t"><b class="cmp" data-k="cmp"></b><span><b data-k="tyre"></b><small data-k="tyre2"></small></span></div>${topCar}<div class="cr-w">${[0, 1, 2, 3].map(k => `<span class="w${k}"><b></b><small>%</small></span>`).join('')}</div><div class="cr-d" data-k="dmg"></div></div>
          <div class="hd-dash"><div class="hd-rev">${'<i></i>'.repeat(15)}</div><div class="hd-gear"><canvas></canvas><b data-k="gear"></b></div>
            <div class="hd-spd"><b data-k="speed"></b><small data-k="unit"></small></div><div class="hd-ped"><i class="t"><u></u></i><i class="b"><u></u></i></div>
            <div class="hd-ers"><span class="er-l" data-k="ersw"></span><b data-k="ers"></b><i><u></u></i></div></div></div>
        <div class="hd-pit"><h3 data-k="pittitle"></h3><p data-k="advice"></p><div class="pt-row"></div>
          <small data-k="pithint"></small></div>
        <div class="hd-mouse"><small data-k="msw"></small><div><s></s><u></u><i></i></div></div><div class="hd-spot l"></div><div class="hd-spot r"></div>`;
      const q = s => box.querySelector(s), qq = s => [...box.querySelectorAll(s)];
      E = { box, tl: q('.hd-tl'), tower: q('.hd-tower'), map: q('.hd-map'), hints: q('.hd-hints'), sec: qq('.hd-sec i'), lights: q('.hd-lights'), lamp: qq('.hd-lights i'), flag: q('.hd-flag'), msgs: q('.hd-msgs'), bigBox: q('.hd-big'),
        rev: qq('.hd-rev i'), dash: q('.hd-dash'), car: q('.hd-car'), wheel: qq('.w'), parts: qq('.p'), wt: qq('.cr-w > span'), thr: q('.hd-ped .t u'), brk: q('.hd-ped .b u'), ers: q('.hd-ers'), erb: q('.hd-ers u'), tells: q('.hd-tells'), pit: q('.hd-pit'), pitRow: q('.pt-row'),
        mouse: q('.hd-mouse'), dz: q('.hd-mouse s'), raw: q('.hd-mouse i'), out: q('.hd-mouse u'), sl: q('.hd-spot.l'), sr: q('.hd-spot.r'), k: {} };
      for (const x of qq('[data-k]')) E.k[x.dataset.k] = x;
      E.map._size = 0; ring = null; E.ringCv = q('.hd-gear canvas'); addEventListener('resize', size);
    },
    setup(m) {
      const S = F1.HUD.set; size();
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
        text(k.pos, m.pos); text(k.of, '/' + m.total);
        if (+E.pos && +m.pos && E.pos !== m.pos && !Skin.still()) { k.pos.classList.remove('up', 'dn'); void k.pos.offsetWidth; k.pos.classList.add(m.pos < E.pos ? 'up' : 'dn'); }
        E.pos = m.pos;
      }
      text(k.lap, m.lap); text(k.laps, m.of);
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
      const d = h('div', 'ms ' + (o.kind || 'plain'), `<b>${Skin.esc(o.own(o.text))}</b>${o.sub ? `<span>${Skin.esc(o.own(o.sub))}</span>` : ''}`);
      E.msgs.appendChild(d); while (E.msgs.children.length > 3) E.msgs.firstChild.remove();
      later(() => { d.classList.add('gone'); later(() => d.remove(), 180); }, o.dur * 1000);
    },
    big(txt, color) {
      const b = E.bigBox; E.k.big.textContent = txt;
      b.className = 'hd-big ' + (color === '#2bd66b' ? 'go' : color === '#ffc400' ? 'care' : ''); void b.offsetWidth; b.classList.add('on');
      clearTimeout(bigT); bigT = setTimeout(() => b.classList.remove('on'), 1500);
    },
    // (its lines and dots are as heavy as the map is large: worked out once for a size)
    map(m, draw) {
      if (!E.ms) return;
      if (E.look !== E.ms) { E.look = E.ms; const f = Math.max(.56, Math.min(1.8, E.ms / 232)); E.mini = Object.assign({}, MINI); for (const k of ['pad', 'edgeW', 'lineW', 'startL', 'meR', 'meW', 'carR', 'carW']) E.mini[k] = MINI[k] * f; }
      draw(E.map, E.ms, E.mini);
    },
    pit(o) {
      E.pit.classList.toggle('on', !!o); E.box.classList.toggle('pitting', !!o); if (!o) return;
      const S = F1.HUD.set;
      S.text(E.k.pittitle, o.title);
      S.html(E.k.advice, o.advice); S.text(E.k.pithint, o.hint);
      S.html(E.pitRow, o.tyres.map((c, i) => `<b data-c="${c}" class="${c === o.sel ? 'sel' : ''}"><i class="cmp c-${c}">${c}</i><span>${cname(c)[0] + cname(c).slice(1).toLowerCase()}</span></b>`).join(''));
    },
    mouse(o) {
      E.mouse.classList.toggle('on', !!o); if (!o) return;
      const S = F1.HUD.set; S.style(E.raw, 'left', (50 + o.raw * 50).toFixed(1) + '%'); S.style(E.dz, 'width', (o.dead * 100).toFixed(1) + '%');
      S.style(E.out, 'left', (o.out < 0 ? 50 + o.out * 50 : 50).toFixed(1) + '%'); S.style(E.out, 'width', (Math.abs(o.out) * 50).toFixed(1) + '%');
      S.text(E.k.msw, o.locked ? 'Mouse steering' : 'Mouse steering, cursor mode');
    },
    remove() { removeEventListener('resize', size); E = null; R = []; ring = null; clearTimeout(bigT); waits.forEach(clearTimeout); waits.clear(); },
  };
  // (an svg element's class is not a string: written through its attribute, and only when it changed)
  const cls0 = (e, v) => { if (e._c0 !== v) { e.setAttribute('class', v); e._c0 = v; } };

  Skin.registerHud({ id: 'silver', name: 'Silver', hud });
})(window);
