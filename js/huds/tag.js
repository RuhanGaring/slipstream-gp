// The race HUD "Tag": flat plates in the corners like the labels on a technical print, one strip at the lower right with
// everything about the car, and one red. White is you. Complete by itself (css/huds/tag.css): it goes with any menu theme.
(function (G) {
  'use strict';
  const F1 = G.F1, Skin = F1.Skin, h = Skin.h;
  const RED = '#e2231a';
  const $ = (el, s) => el.querySelector(s), $$ = (el, s) => [...el.querySelectorAll(s)];
  const lower = t => t.toLowerCase().replace(/^./, c => c.toUpperCase());
  // capitals written plainly: drivers, teams and circuits keep theirs
  let PROPER = null;
  const plain = t => {
    if (!PROPER) { PROPER = ['Q1', 'Q2', 'Q3', 'AI', 'P1', 'DNF']; for (const T of F1.Data.TEAMS) PROPER.push(T.name, ...T.drivers.flatMap(d => [d[0], d[1], d[2]])); for (const D of F1.Tracks.list().concat(F1.Tracks.DEFS)) PROPER.push(D.name); }
    let s = lower(t.replace(/\s+\/\s+/g, ', ').replace(/\s+/g, ' ').trim());
    for (const n of PROPER) { const k = s.toLowerCase().indexOf(n.toLowerCase()); if (k >= 0 && !/[a-z]/i.test(s[k - 1] || ' ') && !/[a-z]/i.test(s[k + n.length] || ' ')) s = s.slice(0, k) + n + s.slice(k + n.length); }
    return s;
  };

  let e = null, rows = [], px = 1;
  const late = new Set(); // (what a message or a call still has to do)
  const after = (ms, f) => { const k = setTimeout(() => { late.delete(k); f(); }, ms); late.add(k); return k; };
  const COMP = { S: 'Soft', M: 'Medium', H: 'Hard', I: 'Inter', W: 'Wet' };
  const HEAT = ['#2f7bff', '#58b6e8', '#37d06f', '#ffb31f', '#ff4a3f'];
  const hud = {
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
        <div class="h-pit"><div class="top"><b data-k="pittitle"></b><p data-k="advice"></p></div><div class="ch"></div><small data-k="pithint"></small></div>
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
      // (measured on a length: text stops shrinking at 12 px)
      const probe = document.createElement('i'); probe.style.cssText = 'position:absolute;width:calc(1000 * var(--e))'; e.box.appendChild(probe);
      px = (parseFloat(getComputedStyle(probe).width) || 1000) / 1000; probe.remove(); e.px = px;
      const touch = e.box.classList.contains('touch'); e.lw = Math.round((touch ? 195 : 316) * px); e.lg = F1.HUD.canvas(e.lamps, e.lw, Math.round(12 * px)); e.cg = F1.HUD.canvas(e.car, Math.round(56 * px), Math.round(88 * px));
      F1.HUD.canvas(e.map, Math.round((touch ? 120 : 216) * px), Math.round((touch ? 120 : 216) * px)); e.lit = e.heat = null;
      e.box.classList.toggle('tight', innerHeight / (F1.Game.settings.hudSize || 1) < 890 * px);
    },
    setup(m) {
      const S = F1.HUD.set, t = e.t;
      e.box.className = (m.touch ? 'touch ' : '') + (m.sim ? 'sim' : 'arc') + (m.tt ? ' tt' : '') + (e.pit.classList.contains('on') ? ' pits' : ''); e.box.id = 'hud-skin'; e.box._on = {}; S.on(e.map, 'by', false); S.on(e.map, 'away', false); // (a session without a tower has room for it)
      this.size();
      e.tw.textContent = '';
      rows = Array.from({ length: m.tt ? 0 : m.cars }, () => { const r = h('div', 'r', '<b></b><i></i><strong></strong><span></span><em></em>'); e.tw.appendChild(r); const c = r.children; return { el: r, p: c[0], c: c[1], n: c[2], g: c[3], t: c[4], key: '' }; });
      S.text(t.laps, m.of); S.text(t.unit, m.units.toLowerCase());
      e.msgs.textContent = ''; S.on(e.man, 'on', m.manual); S.on(e.bigBox, 'on', false);
      e.hints.innerHTML = m.hints.map(([k, w]) => `<div><span>${w}</span><span class="key">${k}</span></div>`).join('');
      S.on(e.bat, 'none', m.soc == null && !m.sim);
    },
    update(m) {
      const { text, on, style, cls } = F1.HUD.set, t = e.t;
      text(t.speed, m.speed); text(t.gear, m.gear); on(e.gear, 'hot', m.blink);
      text(t.lap, m.lap); text(t.pos, m.pos); text(t.cars, '/' + m.total); text(t.cur, F1.U.fmtTime(m.time.cur));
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
      // (a long tower reaches the map: the map moves to its right, or goes when the dials leave no room there)
      const z = F1.Game.settings.hudSize || 1, far = !m.touch && (124 + n * 28) * px > innerHeight / z - 250 * px, room = innerWidth / z - Math.max(852 * px, 580) > 510 * px; on(e.map, 'by', far && room); on(e.map, 'away', far && !room); }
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
      const d = h('div', 'm ' + (o.kind || ''), `<b>${Skin.esc(o.own(o.text))}</b>${o.sub ? `<span>${Skin.esc(o.own(plain(o.sub)))}</span>` : ''}`);
      e.msgs.append(d); while (e.msgs.children.length > 3) e.msgs.firstChild.remove();
      after(o.dur * 1000, () => { d.classList.add('out'); after(200, () => d.remove()); });
    },
    big(text) { const b = e.bigBox; e.t.big.textContent = text; b._on = {}; b.classList.remove('on'); void b.offsetWidth; b.classList.add('on'); clearTimeout(e.bigT); late.delete(e.bigT); e.bigT = after(1300, () => b.classList.remove('on')); },
    map(m, draw) { const s = parseFloat(e.map.style.width); draw(e.map, s, { edge: '#131314', line: '#fff', start: RED, me: RED, meEdge: '#fff', meW: 2, lineW: Math.max(2.5, 4.5 * px), edgeW: Math.max(5, 9 * px), meR: Math.max(3.5, 7 * px), carR: Math.max(2, 4 * px) }); },
    pit(o) {
      e.pit.classList.toggle('on', !!o); e.box.classList.toggle('pits', !!o); if (!o) return;
      const S = F1.HUD.set;
      S.text(e.t.pittitle, o.title);
      S.html(e.t.advice, o.advice); S.text(e.t.pithint, o.hint);
      S.html(e.pitCh, o.tyres.map(c => `<b data-c="${c}" class="${c === o.sel ? 'sel' : ''}"><i class="c-${c}">${c}</i>${COMP[c] || c}</b>`).join(''));
    },
    mouse(o) {
      F1.HUD.set.on(e.mouse, 'on', o); if (!o) return; const { style, text } = F1.HUD.set;
      style(e.mz, 'width', (o.dead * 100).toFixed(1) + '%'); style(e.mi, 'left', (50 + Math.min(0, o.out) * 50).toFixed(1) + '%'); style(e.mi, 'width', (Math.abs(o.out) * 50).toFixed(1) + '%'); style(e.ms, 'left', (50 + o.raw * 50).toFixed(1) + '%');
      text(e.t.mode, o.locked ? 'Mouse steering' : 'Mouse steering, cursor free');
    },
    remove() { for (const k of late) clearTimeout(k); late.clear(); e = null; rows = []; },
  };

  Skin.registerHud({ id: 'tag', name: 'Tag', hud });
})(window);
