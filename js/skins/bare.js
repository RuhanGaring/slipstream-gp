// The plainest skin: css/skins/core.css with a small working example of every hook. Not a design, and not for
// players: it is what a new skin starts from, and what SKINS.md points at. (?ui=bare)
(function (G) {
  'use strict';
  const F1 = G.F1, Skin = F1.Skin; // (F1.U and the game's other parts are not there yet when this file runs: read them when used)

  // ---------- the HUD's view ----------
  // build(box, m): make the elements, once. setup(m): a race begins (or the view was just switched on in one).
  // update(m): every frame; write only through HUD.set, which touches the page when the value changed.
  let e = null, rows = [], g = null;
  const HUD = {
    build(box) {
      box.innerHTML = `
        <div class="b-tl"><div class="b-head"><b data-k="lap"></b><span data-k="track"></span></div><div class="b-tower"></div><canvas class="b-map"></canvas></div>
        <div class="b-tr"><b class="b-cur" data-k="cur"></b><span class="b-delta" data-k="delta"></span><span class="b-sec"><i></i><i></i><i></i></span>
          <span>LAST <b data-k="last"></b></span><span>BEST <b data-k="best"></b></span><span data-k="more"></span></div>
        <div class="b-mid"><div class="b-flag" data-k="flag"></div><div class="b-lights"><i></i><i></i><i></i><i></i><i></i></div><div class="b-big" data-k="big"></div><div class="b-msgs"></div></div>
        <div class="b-dash"><canvas class="b-revs"></canvas><b class="b-gear" data-k="gear"></b><span><b data-k="speed"></b> <small data-k="unit"></small></span><span data-k="ers"></span><span data-k="tells"></span><span data-k="tyre"></span><span data-k="wheels"></span><span data-k="damage"></span></div>
        <div class="b-pit"><p data-k="advice"></p><div></div><small data-k="pithint"></small></div>
        <div class="b-mouse"><i></i></div><div class="b-spot l"></div><div class="b-spot r"></div><div class="b-hints"></div>`;
      const q = s => box.querySelector(s);
      e = { box, tower: q('.b-tower'), map: q('.b-map'), sec: [...box.querySelectorAll('.b-sec i')], lights: q('.b-lights'), lamp: [...box.querySelectorAll('.b-lights i')], msgs: q('.b-msgs'), pit: q('.b-pit'), pitRow: q('.b-pit div'), mouse: q('.b-mouse'), pin: q('.b-mouse i'), spotL: q('.b-spot.l'), spotR: q('.b-spot.r'), hints: q('.b-hints'), t: {} };
      for (const x of box.querySelectorAll('[data-k]')) e.t[x.dataset.k] = x;
      g = F1.HUD.canvas(q('.b-revs'), 240, 6);          // (a canvas sized for the screen's own pixels, drawn on the CPU)
      F1.HUD.canvas(e.map, 160, 160);
    },
    setup(m) {
      const S = F1.HUD.set;
      e.tower.textContent = '';
      rows = Array.from({ length: m.tt ? 0 : m.cars }, () => { const r = Skin.h('div', 'b-row', '<b></b><i></i><b></b><span></span><em></em>'); e.tower.appendChild(r); return { el: r, c: r.children, key: '' }; });
      S.text(e.t.track, m.track); S.text(e.t.unit, m.units);
      e.msgs.textContent = '';
      e.hints.innerHTML = m.hints.map(([k, what]) => `<div><span class="key">${k}</span> ${what}</div>`).join('');
      e.box.classList.toggle('touch', m.touch);
    },
    update(m) {
      const { text, on, style, cls } = F1.HUD.set, t = e.t;
      text(t.speed, m.speed); text(t.gear, m.gear);
      text(t.lap, m.tt ? 'LAP ' + m.lap : `P${m.pos}/${m.cars}  LAP ${m.lap}/${m.laps}`);
      text(t.cur, F1.U.fmtTime(m.time.cur)); text(t.last, F1.U.fmtTime(m.time.last)); text(t.best, F1.U.fmtTime(m.time.best));
      text(t.delta, m.time.delta == null ? '' : F1.U.fmtGap(m.time.delta)); on(t.delta, 'up', m.time.delta > 0);
      m.sectors.forEach((s, k) => cls(e.sec[k], s));
      on(e.lights, 'on', m.lights.show); on(e.lights, 'go', m.lights.go); e.lamp.forEach((x, k) => on(x, 'on', k < m.lights.on));
      style(e.spotL, 'opacity', m.spot.l.toFixed(2)); style(e.spotR, 'opacity', m.spot.r.toFixed(2));
      on(e.hints, 'on', m.hintsOn && !m.touch);
      if (m.fast) {                                     // 30 times a second: the pictures
        g.clearRect(0, 0, 240, 6);
        g.fillStyle = m.blink ? '#59a9ff' : m.rpm > m.rpmRed ? '#ff5d50' : '#f2f4f6'; g.fillRect(0, 0, 240 * m.rpm / m.rpmMax, 6);
      }
      if (m.slow) {                                     // 4 times a second: what changes slowly
        text(t.flag, m.flag.text); cls(t.flag, 'b-flag ' + m.flag.kind);
        text(t.ers, m.soc == null ? '' : `BATTERY ${Math.round(m.soc * 100)}%` + (m.harvLimit ? ' HARVEST LIMIT' : ['', ' HOTLAP', ' CHARGE'][m.ersMode]) + (m.deploying ? ' OUT' : m.harvesting ? ' IN' : ''));
        text(t.tells, [m.overtake && 'OVERTAKE ' + m.overtake, m.xmode && 'X MODE', m.limiter && 'LIMITER', m.boxing && 'BOX', m.manual && 'MANUAL', m.pitOpen && 'PIT WINDOW: FIT ' + m.pitTyre].filter(Boolean).join('  '));
        text(t.more, [m.warnings && 'WARNINGS ' + m.warnings, m.penalty && `PENALTY ${m.penalty} S`, m.sim && 'FUEL ' + m.fuel.toFixed(1) + ' KG'].filter(Boolean).join('  '));
        if (m.sim) {
          text(t.tyre, `${m.tyre.name} ${m.tyre.laps} LAPS  WEAR ${Math.round(m.tyre.wear * 100)}%  ${Math.round(m.tyre.temp)} C (BEST ${Math.round(m.tyre.best)}) ${m.tyre.note}`);
          text(t.wheels, m.tyre.wheels.map(w => Math.round(w.temp) + (w.puncture ? '!' : '') + (w.off ? ' GONE' : '')).join('  '));
          text(t.damage, m.damage.any ? m.damage.list.join('  ') : 'NO DAMAGE');
        }
      }
      if (m.tower.fresh) for (let k = 0; k < m.tower.n; k++) {
        const r = rows[k], c = m.tower.rows[k]; if (!r) break;
        style(r.el, 'display', c.shown ? '' : 'none');
        if (r.key === c.key) continue; r.key = c.key;
        r.c[0].textContent = c.pos; r.c[1].style.background = c.color; r.c[2].textContent = c.code; r.c[3].textContent = c.gap; r.c[4].textContent = m.sim ? c.tyre : ''; r.c[4].className = 'c-' + c.tyre;
        cls(r.el, 'b-row' + (c.me ? ' me' : '') + (c.fastest ? ' fl' : '') + (c.out ? ' out' : ''));
      }
    },
    message(o) { const d = Skin.h('div', 'b-msg ' + o.kind, o.text + (o.sub ? `<small>${o.sub}</small>` : '')); e.msgs.appendChild(d); while (e.msgs.children.length > 3) e.msgs.firstChild.remove(); setTimeout(() => d.remove(), o.dur * 1000); },
    big(text) { const b = e.t.big; b.textContent = text; clearTimeout(b._t); b._t = setTimeout(() => { b.textContent = ''; }, 1200); },
    map(m, draw) { draw(e.map, 160, Skin.draw('minimap', {})); },
    pit(o) {
      e.pit.classList.toggle('on', !!o); if (!o) return;
      F1.HUD.set.html(e.t.advice, o.advice); F1.HUD.set.text(e.t.pithint, o.hint);
      F1.HUD.set.html(e.pitRow, o.tyres.map(c => `<b data-c="${c}" class="c-${c}${c === o.sel ? ' sel' : ''}">${F1.Car.COMPOUNDS[c].name}</b>`).join(''));
    },
    mouse(o) { e.mouse.classList.toggle('on', !!o); if (o) F1.HUD.set.style(e.pin, 'left', (50 + o.out * 50).toFixed(1) + '%'); },
    remove() { e = null; rows = []; },
  };

  Skin.register({
    id: 'bare', name: 'Bare', hud: HUD,
    // (every screen passes here once it is built and before it shows: js/ui.js, SKINS.md)
    screens: { '*'(scr, ctx) { scr.el.dataset.seen = ctx.id; } },
    bg: { mount(host) { host.appendChild(Skin.h('div', 'b-prog')); } },
    showroom: { team: true, driver: true },
    draw: { minimap: { edge: null, lineW: 3 } },
  });
})(window);
