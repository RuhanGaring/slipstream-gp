// Studio's HUD: one wide strip low right (gear, speed, revs, battery, tyres), the order top left, the clock top right,
// the map low left. White on navy; colour only where it means something.
// Complete by itself: it stands with any menu theme, and its look is css/huds/studio.css alone.
(function (G) {
  'use strict';
  const F1 = G.F1, Skin = F1.Skin, doc = document, { h, esc } = Skin;
  const $ = (s, e) => (e || doc).querySelector(s), $$ = (s, e) => [...(e || doc).querySelectorAll(s)];
  const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
  const low = s => { s = String(s).toLowerCase(); return s.charAt(0).toUpperCase() + s.slice(1); };
  // (1 unit: 1 px at 1080p)
  const MINIMAP = { pad: 12, edge: null, line: '#dfe5f0', lineW: 4, start: '#ff5c4f', startL: 14, me: '#fff', meEdge: '#0d1220', meR: 7, meW: 3, carR: 4.5, carEdge: '#0d1220', carW: 1.5 };
  // (what waits to be taken away again: a message, the large word)
  const waits = new Set();
  const later = (f, ms) => { const t = setTimeout(() => { waits.delete(t); f(); }, ms); waits.add(t); return t; };

  const HS = () => F1.HUD.set;
  // (R: px to a unit of the drawing)
  let e = null, rows = [], R = 1, gr = null, gt = null, box = null, model = null, lastRev = '';
  const view = {
    build(b, m) {
      box = b; model = m; lastRev = '';
      const cells = n => '<i></i>'.repeat(n);
      b.innerHTML = `
        <div class="h-spot l"></div><div class="h-spot r"></div>
        <div class="h-l hp"><div class="h-pos"><span class="p"><b data-k="pos"></b><small data-k="of"></small></span><span class="lap"><small>Lap</small><b data-k="lap"></b></span></div><div class="h-tw"></div></div>
        <div class="h-r hp"><div class="h-cur"><b data-k="cur"></b><span data-k="delta"></span></div><div class="h-sec">${cells(3)}</div><div class="h-lt"><div><span data-k="lastl">Last</span><b data-k="last"></b></div><div><span>Best</span><b data-k="best"></b></div></div><div class="h-more" data-k="more"></div></div>
        <div class="h-c"><div class="h-flag" data-k="flag"><i></i><b data-k="flagt"></b><span data-k="flags"></span></div><div class="h-lamps hp">${cells(5)}</div><div class="h-msgs"></div><div class="h-big" data-k="big"></div></div>
        <div class="h-d"><div class="h-tell"><i data-k="man">Manual</i><i data-k="dmg">${Skin.hudIcon('warning')}<span data-k="dmgt"></span></i><i data-k="win">${Skin.hudIcon('tyre')}<span data-k="wint"></span></i><i data-k="box">Box</i><i data-k="lim">Limiter</i><i data-k="xm">Aero X</i><i data-k="ot">Overtake</i></div>
          <div class="h-bar hp"><canvas class="h-rev"></canvas><div class="h-gear" data-k="gear"></div><div class="h-spd"><b data-k="speed"></b><span><em data-k="unit"></em><em data-k="rpm"></em></span></div><div class="h-ped"><i><u data-k="thr"></u></i><i><u data-k="brk"></u></i></div>
            <div class="h-bat" data-k="bat"><div class="l"><span data-k="batl"></span><b data-k="soc"></b></div><div class="m"><i data-k="fill"></i></div><small data-k="batn"></small></div>
            <div class="h-tyr"><canvas></canvas><div><b data-k="comp"></b><span data-k="wear"></span><span data-k="hurt"></span></div></div></div></div>
        <div class="h-map hp"><canvas></canvas></div>
        <div class="h-pit hp"><h3 data-k="pittitle"></h3><p data-k="adv"></p><div class="ty"></div><p class="hint" data-k="pith"></p></div>
        <div class="h-hint hp"></div>
        <div class="h-mouse hp"><div><i class="dz"></i><i class="o"></i><i class="r"></i></div><span data-k="mm"></span></div>`;
      const q = s => $(s, b);
      e = { tw: q('.h-tw'), sec: $$('.h-sec i', b), lamps: q('.h-lamps'), lamp: $$('.h-lamps i', b), msgs: q('.h-msgs'), pit: q('.h-pit'), pitRow: q('.h-pit .ty'), hint: q('.h-hint'), mouse: q('.h-mouse'), dz: q('.h-mouse .dz'), mo: q('.h-mouse .o'), mr: q('.h-mouse .r'), sl: q('.h-spot.l'), sr: q('.h-spot.r'), map: q('.h-map canvas'), rev: q('.h-rev'), tyr: q('.h-tyr canvas') };
      for (const x of $$('[data-k]', b)) e[x.dataset.k] = x;
      size(); addEventListener('resize', size);
    },
    setup(m) {
      const S1 = HS();
      e.tw.textContent = '';
      rows = Array.from({ length: m.tt ? 0 : m.cars }, () => { const r = h('div', 'tw', '<b></b><i></i><u></u><span></span><em></em>'); e.tw.appendChild(r); return { el: r, c: r.children, key: '' }; });
      S1.on(box, 'full', false); S1.on(box, 'busy', false); S1.on(box, 'told', false);   // (the writer remembers what it set last: told, before the class is written over)
      box.className = (m.sim ? 'sim' : 'arc') + (m.tt ? ' tt' : '') + (m.touch ? ' touch' : '');
      S1.text(e.unit, m.units.toLowerCase());
      e.msgs.textContent = ''; S1.on(e.big, 'show', false);
      e.hint.innerHTML = m.hints.map(([k, t]) => `<span class="k">${k.split(' ').map(x => (x === '/' ? '' : `<span class="key">${esc(x)}</span>`)).join(' ')}</span><span>${low(t)}</span>`).join('');
      S1.on(e.man, 'show', m.manual); size();
    },
    rows: m => rowsOf(m),
    update(m) {
      const { text, on, style, cls } = HS(), U = F1.U;
      text(e.speed, m.speed); text(e.gear, m.gear); text(e.pos, m.pos); text(e.of, '/' + m.total);
      text(e.lap, m.lap + m.of);
      text(e.cur, U.fmtTime(m.time.cur));
      text(e.last, m.time.last ? U.fmtTime(m.time.last) : 'No time'); text(e.best, m.time.best ? U.fmtTime(m.time.best) : 'No time');
      text(e.delta, m.time.delta == null ? '' : U.fmtGap(m.time.delta)); if (m.time.delta != null) cls(e.delta, m.time.delta > 0 ? 'up' : 'down');
      on(e.cur.parentNode, 'long', m.time.cur >= 600 || Math.abs(m.time.delta || 0) >= 100);
      for (let k = 0; k < 3; k++) cls(e.sec[k], m.sectors[k] || '');
      on(e.lamps, 'on', m.lights.show); if (m.lights.show) for (let k = 0; k < 5; k++) on(e.lamp[k], 'on', k < m.lights.on);
      style(e.sl, 'opacity', m.spot.l.toFixed(2)); style(e.sr, 'opacity', m.spot.r.toFixed(2));
      on(e.ot, 'show', !!m.overtake); on(e.ot, 'go', m.overtakeOn); text(e.ot, m.overtakeOn ? 'Overtake on' : 'Overtake');
      on(e.xm, 'show', m.xmode); on(e.xm, 'on', m.xmode); on(e.lim, 'show', m.limiter); on(e.lim, 'on', m.limiter); on(e.box, 'show', m.boxing); on(e.box, 'on', m.boxing);
      on(e.hint, 'on', m.hintsOn && !m.touch);
      if (m.fast) {
        revs(m);
        style(e.thr, 'transform', `scaleY(${m.thr.toFixed(2)})`); style(e.brk, 'transform', `scaleY(${m.brk.toFixed(2)})`);
        if (m.soc != null) { style(e.fill, 'transform', `scaleX(${m.soc.toFixed(3)})`); text(e.soc, Math.round(m.soc * 100) + '%'); on(e.bat, 'dep', m.deploying); on(e.bat, 'harv', m.harvesting); on(e.bat, 'low', m.soc < 0.15 && !m.deploying && !m.harvesting); }
      }
      if (m.slow) {
        const hk = doc.documentElement.style.getPropertyValue('--hud-k'); if (hk !== e.hk) { e.hk = hk; size(); }   // (the player's HUD size, changed from the pause menu)
        text(e.rpm, Math.round(m.rpm / 100) * 100 + ' rpm');
        on(e.bat, 'none', m.soc == null); text(e.batl, 'Battery'); text(e.batn, m.harvLimit ? 'Harvest limit reached' : (['Balanced', 'Hotlap', 'Charge'][m.ersMode] || 'Balanced') + (m.deploying ? ', giving power' : m.harvesting && m.ersMode !== 2 ? ', charging' : ''));
        cls(e.flag, 'h-flag' + (m.flag.kind ? ' on ' + m.flag.kind : '')); { const f = m.flag.text.split(/\s{2,}/); text(e.flagt, f[0]); text(e.flags, f[1] || ''); }
        on(e.win, 'show', m.pitOpen && m.sim); if (m.pitOpen) text(e.wint, 'Pit window: ' + low(F1.Car.COMPOUNDS[m.pitTyre].name));
        F1.HUD.set.html(e.more, [m.penalty ? `<span class="bad">+${m.penalty} s penalty</span>` : '', m.warnings ? `<span>${m.warnings} ${m.warnings > 1 ? 'warnings' : 'warning'}</span>` : '', m.sim ? `<span>${m.fuel.toFixed(1)} kg fuel</span>` : ''].join(''));
        const d = m.damage; on(e.dmg, 'show', d.any); on(e.dmg, 'bad', d.any); if (d.any) text(e.dmgt, low(d.list[0]));
        if (m.sim) { tyres(m); const t = m.tyre; text(e.comp, low(t.name)); cls(e.comp, 'c-' + t.id); text(e.wear, `${Math.round(t.wear * 100)}% worn`); text(e.hurt, t.note ? low(t.note) : `${Math.round(t.temp)} \u00b0C`); on(e.hurt, 'bad', !!t.note); }
      }
      if (m.tower.fresh) tower(m);
      if (m.touch && m.slow) busy();
    },
    message(o) { const sub = String(o.sub || '').split(' > ').join(' TO ').split('  /  ').join(', '), d = h('div', 'h-msg ' + o.kind, `<b>${esc(o.own(o.text))}</b>${sub ? `<small>${esc(o.own(sub))}</small>` : ''}`); e.msgs.appendChild(d); while (e.msgs.children.length > 3) e.msgs.firstChild.remove(); busy(); later(() => { d.remove(); busy(); }, o.dur * 1000); },
    big(text) { const b = e.big; HS().text(b, text); b.classList.remove('show'); void b.offsetWidth; b.classList.add('show'); clearTimeout(b._t); waits.delete(b._t); busy(); b._t = later(() => { b.classList.remove('show'); busy(); }, 1400); },
    map(m, d) {
      const px = Math.round(20 * R * 10), k = Math.max(1, R);
      if (e.mapK !== k) { e.mapK = k; e.look = { ...MINIMAP }; for (const n in e.look) if (typeof e.look[n] === 'number') e.look[n] *= k; }
      d(e.map, px, e.look);
    },
    pit(o) {
      e.pit.classList.toggle('on', !!o); box.classList.toggle('pitting', !!o); if (!o) return;
      const S1 = HS();
      S1.text(e.pittitle, o.title);
      S1.html(e.adv, o.advice); S1.text(e.pith, o.hint);
      S1.html(e.pitRow, o.tyres.map(c => `<div data-c="${c}" class="c-${c}${c === o.sel ? ' sel' : ''}"><i></i><u>${low(F1.Car.COMPOUNDS[c].name)}</u></div>`).join(''));
    },
    mouse(o) { const { on, style, text } = HS(); on(e.mouse, 'on', !!o); if (!o) return; style(e.dz, 'width', o.dead * 100 + '%'); style(e.mr, 'left', (50 + o.raw * 50).toFixed(1) + '%'); style(e.mo, 'left', (o.out < 0 ? 50 + o.out * 50 : 50).toFixed(1) + '%'); style(e.mo, 'width', (Math.abs(o.out) * 50).toFixed(1) + '%'); text(e.mm, o.locked ? 'Mouse steering' : 'Mouse steering, cursor mode'); },
    remove() { removeEventListener('resize', size); waits.forEach(clearTimeout); waits.clear(); e = null; rows = []; box = model = gr = gt = hintEl = null; },
  };
  // a phone has one place for the small map, a message and the lamps: the map waits. (A class: :has() here would be looked at again at every figure written)
  let hintEl = null;
  function busy() { if (!box.classList.contains('touch')) return; if (!hintEl || !hintEl.isConnected) hintEl = $('#hint'); const told = !!(e.msgs.firstChild || e.lamps.classList.contains('on') || e.big.classList.contains('show') || hintEl && hintEl.classList.contains('on')); HS().on(box, 'told', told); HS().on(box, 'busy', told || e.flag.classList.contains('on')); }   // (a flag can stay for laps: it hides the map, never the pit and damage chips)
  function size() {
    if (!e) return;
    // (R is 1 where the sheet's --hr is 10 px, at 1080p. Measured on a length, for text stops shrinking at 12 px)
    const probe = doc.createElement('i'); probe.style.cssText = 'position:absolute;width:calc(100 * var(--hr))'; box.appendChild(probe);
    R = (parseFloat(getComputedStyle(probe).width) || 1000) / 1000; probe.remove(); lastRev = '';
    // (the whole field, down to the map's edge and no further)
    if (model && model.cars) box.style.setProperty('--rh', clamp((innerHeight / R / 10 / (parseFloat(getComputedStyle(doc.documentElement).getPropertyValue('--hud-k')) || 1) - 40) / model.cars, 1.9, 2.8).toFixed(2));
    const C = F1.HUD.canvas, W = (e.rev.parentNode.offsetWidth || 800 * R);
    gr = C(e.rev, W, 14 * R); gr.w = W; gt = C(e.tyr, 96 * R, 92 * R); const M = model && model.touch ? (innerHeight > innerWidth ? 100 : 150) : 200; C(e.map, M * R, M * R);
  }
  // (how many of the order there is room for: js/hud.js)
  const rowsOf = m => (!m.tower.short && !m.touch ? 0 : m.touch ? 3 : 5);
  // the order: everyone when asked for or in the first moments of a lap, else the cars either side of the player
  function tower(m) {
    const { style, cls, on } = HS(), t = m.tower, full = !t.short && !m.touch, n = m.touch ? 1 : 2;
    const mid = clamp(t.me, n, Math.max(n, t.n - 1 - n));
    on(box, 'full', full);
    for (let k = 0; k < t.n; k++) {
      const r = rows[k], c = t.rows[k]; if (!r) break;
      style(r.el, 'display', full || (m.race.net ? c.shown : Math.abs(k - mid) <= n) ? '' : 'none'); // (a multiplayer race: js/hud.js allPeople, by the rows below)
      if (r.key === c.key) continue; r.key = c.key;
      r.c[0].textContent = c.pos; r.c[1].style.background = c.color; r.c[2].textContent = c.code; r.c[3].textContent = c.gap === 'LEADER' ? 'Leader' : c.gap === 'PIT' ? 'In pit' : c.gap; r.c[4].textContent = m.sim ? c.tyre : ''; r.c[4].className = 'c-' + c.tyre;
      cls(r.el, 'tw' + (c.me ? ' me' : '') + (c.fastest ? ' fl' : '') + (c.pit ? ' pit' : '') + (c.out ? ' out' : ''));
    }
  }
  // the revs along the strip's top edge: fifteen lamps, the way the wheel's own go out from the left
  function revs(m) {
    const k = (m.blink ? 'b' : '') + m.lit + m.shift; if (k === lastRev) return; lastRev = k;
    const w = gr.w, hh = 14 * R, gap = 4 * R, s = (w + gap) / 15;
    gr.clearRect(0, 0, w, hh);
    for (let i = 0; i < 15; i++) { gr.fillStyle = m.shift ? (m.blink ? '#5fb2ff' : '#1b3352') : i >= m.lit ? 'rgba(201,214,242,.18)' : i < 5 ? '#2fd17a' : i < 10 ? '#ff4a3d' : '#5fb2ff'; gr.fillRect(i * s, 0, s - gap, hh); }
  }
  const HEAT = ['#3d8bff', '#46c8dc', '#2fd17a', '#ffbe1e', '#ff3c30'];
  // the four tyres and the wings from above: heat is the colour, wear empties them, what is broken is red
  function tyres(m) {
    const g = gt, k = R, P = m.damage.parts;
    g.clearRect(0, 0, 96 * k, 92 * k);
    const part = (a, x, y, w, hh) => { const v = P[a] || 0; g.fillStyle = v > 0.08 ? (v > 0.5 ? '#ff4a3d' : '#ffbe1e') : 'rgba(201,214,242,.34)'; g.fillRect(x * k, y * k, w * k, hh * k); };
    part('fwL', 16, 0, 31, 6); part('fwR', 49, 0, 31, 6); part('nose', 44, 6, 8, 16); part('podL', 34, 34, 9, 30); part('podR', 53, 34, 9, 30); part('floor', 45, 24, 6, 50); part('rw', 24, 86, 48, 6);
    m.tyre.wheels.forEach((w, n) => {
      const x = n % 2 ? 68 : 8, y = n < 2 ? 12 : 50, tw = 20, th = 32, v = clamp(1 - w.wear, 0, 1);
      g.fillStyle = 'rgba(201,214,242,.18)'; g.fillRect(x * k, y * k, tw * k, th * k);
      if (w.off) { g.strokeStyle = '#ff4a3d'; g.lineWidth = 2 * k; g.strokeRect((x + 1) * k, (y + 1) * k, (tw - 2) * k, (th - 2) * k); return; }
      g.fillStyle = HEAT[w.state + 2]; g.fillRect(x * k, (y + th * (1 - v)) * k, tw * k, th * v * k);
      if (w.puncture) { g.fillStyle = '#ff4a3d'; g.fillRect(x * k, y * k, tw * k, th * k); g.strokeStyle = '#fff'; g.lineWidth = 2 * k; g.beginPath(); g.moveTo(x * k, y * k); g.lineTo((x + tw) * k, (y + th) * k); g.stroke(); }
    });
  }

  Skin.registerHud({ id: 'studio', name: 'Studio', hud: view });
})(typeof window !== 'undefined' ? window : globalThis);
