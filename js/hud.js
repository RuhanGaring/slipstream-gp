// In-race HUD: timing tower, dashboard, lap timing, messages, start lights.
//
// In two halves. The model (M) is everything a driver reads, worked out once a frame from the race: speed and
// gear, revs, the battery, times, the running order, tyres, flags and so on. A view shows it. The one below is
// the game's own, on the markup in index.html; a skin (js/skins.js, SKINS.md) brings another, which gets the
// same model and an element of its own to build in. A view writes to the page only what changed.
(function (G) {
  'use strict';
  const F1 = G.F1;
  const U = F1.U;
  const $ = id => document.getElementById(id);

  // ================= the model =================
  // (one object, kept: nothing here is made anew each frame. SKINS.md lists every field with its unit)
  const M = {
    race: null, car: null, settings: null, now: 0, dt: 0, fast: false, slow: false,
    tt: false, sim: false, touch: false, pad: false, units: 'KM/H', track: '',
    speed: 0, gear: 'N', rpm: 0, rpmMax: 13000, rpmRed: 11500, rpmTop: 12000, lit: 0, shift: false, blink: false, thr: 0, brk: 0, steer: 0,
    soc: null, deploying: false, harvesting: false, ersMode: 0, harvLimit: false, harvLap: 0, harvCap: 0,
    overtake: '', overtakeOn: false, xmode: false, limiter: false, boxing: false, inPit: false, manual: false,
    pos: 1, cars: 20, lap: 1, laps: 5,
    time: { cur: 0, last: 0, best: 0, delta: null }, sector: 0, sectors: ['', '', ''],
    tyre: { id: 'M', name: '', best: 100, wear: 0, temp: 0, note: '', laps: 0, wheels: [0, 1, 2, 3].map(() => ({ wear: 0, temp: 0, state: 0, puncture: false, off: false })) },
    damage: { full: false, any: false, list: [], hurt: 0, parts: {} }, fuel: 0, warnings: 0, penalty: 0,
    flag: { kind: '', text: '', dist: 0 }, pitOpen: false, pitTyre: null,
    lights: { show: false, on: 0, go: false },
    tower: { rows: [], n: 0, me: -1, short: false, full: false, fresh: false, ahead: null, behind: null },
    spot: { l: 0, r: 0 }, hints: [], hintsOn: false, pitMenu: null, mouse: null,
  };
  // the model's own clocks (seconds left until each part is worked out again)
  const T = { slow: 0, fast: 0, spot: 0, tower: 0, open: 0, lap: 0, plan: 0, next: null, hint: 0, mini: 0 };
  const NAME = { fwL: 'FRONT WING L', fwR: 'FRONT WING R', nose: 'NOSE', sFL: 'SUSP FL', sFR: 'SUSP FR', sRL: 'SUSP RL', sRR: 'SUSP RR', podL: 'SIDEPOD L', podR: 'SIDEPOD R', floor: 'FLOOR', rw: 'REAR WING', gbox: 'GEARBOX' };
  const teamColor = t => (t.base === '#121417' ? t.accent : t.base);

  // Yellow: a car stopped on the road ahead. Blue: a leader is about to lap you, let it by.
  function readFlag(race, p) {
    const f = M.flag;
    f.kind = ''; f.text = ''; f.dist = 0;
    if (race.sc && race.sc.state !== 'none' && race.sc.state !== 'pending') { f.kind = 'sc'; f.text = 'SAFETY CAR  HOLD POSITION'; return; }
    if (race.mode === 'tt' || !race.green || p.finished || race.time - race.startTime < 12) return;
    const L = race.track.L;
    let stop = Infinity, blue = false;
    for (const c of race.cars) {
      if (c === p || c.hidden || c.inPit) continue;
      const ahead = ((c.loc.s - p.loc.s) % L + L) % L, behind = L - ahead;
      if (c.speed < 12 && !c.finished && ahead < 400 && Math.abs(c.loc.d) < race.track.hwA[c.loc.i] + 2.5) stop = Math.min(stop, ahead);
      if (!c.retired && !c.finished && behind < 90 && c.dist - p.dist > L * 0.5) blue = true;
    }
    if (stop < 400) { f.kind = 'yellow'; f.dist = Math.round(stop / 10) * 10; f.text = 'YELLOW FLAG  ' + f.dist + ' M'; }
    else if (blue) { f.kind = 'blue'; f.text = 'BLUE FLAG  LET THE LEADER BY'; }
  }
  // The spotter: a bar at the edge of the screen on the side a car is alongside. From the cockpit
  // and the T-cam that car cannot be seen at all, and it is the one that takes a wing off.
  function spotter(race, p, settings) {
    const on = settings.spotter !== false && race.green && race.mode !== 'tt' && !p.inPit;
    let l = 0, r = 0;
    if (on) {
      const ch = Math.cos(p.h), sh = Math.sin(p.h);
      for (const c of race.cars) {
        if (c === p || c.retired || c.hidden || c.inPit) continue;
        const dx = c.x - p.x, dy = c.y - p.y;
        if (dx * dx + dy * dy > 90) continue;
        const fwd = dx * ch + dy * sh, lat = -dx * sh + dy * ch;
        if (Math.abs(fwd) > 6.4 || Math.abs(lat) < 0.6) continue;
        const k = U.clamp(1.25 - (Math.abs(fwd) / 6.4) * 0.45 - (Math.abs(lat) - 1.8) / 3.4, 0, 1);
        if (lat > 0) r = Math.max(r, k); else l = Math.max(l, k);
      }
    }
    M.spot.l = l; M.spot.r = r;
  }
  // the tyres, and what is broken
  function readCar(race, p) {
    const t = M.tyre, d = M.damage, dm = p.dm;
    // (the window of this compound at this circuit: js/car.js toptOf)
    const best = t.best = F1.Car.toptOf(p, race.track);
    let wear = 0, sum = 0, gr = 0, bl = 0;
    p.wheels.forEach((w, k) => {
      const o = t.wheels[k], off = w.temp - best;
      o.wear = w.wear; o.temp = w.temp; o.state = off < -22 ? -2 : off < -8 ? -1 : off < 12 ? 0 : off < 25 ? 1 : 2;
      o.puncture = !!(dm && dm.puncture[k]); o.off = !!(dm && dm.wheelOff[k]);
      wear = Math.max(wear, w.wear); sum += w.temp; gr = Math.max(gr, w.grain || 0); bl = Math.max(bl, w.blister || 0);
    });
    t.id = p.compound.id; t.name = p.compound.name; t.wear = wear; t.temp = sum / 4; t.laps = p.stintLaps || 0;
    // (graining or blistering, once either costs grip worth noticing)
    t.note = bl > 0.15 ? 'BLISTERING' : gr > 0.25 ? 'GRAINING' : '';
    d.full = !!dm; d.list.length = 0; d.hurt = 0;
    if (dm) {
      // the full model: the worst-hit parts, a hot engine, punctures and failures
      for (const k in dm.p) { d.parts[k] = dm.off[k] ? 1 : dm.p[k] || 0; if (dm.p[k] > 0.25 || dm.off[k]) d.hurt++; }
      for (const k in dm.off) if (dm.off[k]) d.parts[k] = 1;
      d.list = Object.keys(dm.p).filter(k => dm.p[k] > 0.1 || dm.off[k]).sort((a, b) => dm.p[b] - dm.p[a]).slice(0, 2)
        .map(k => NAME[k] + (dm.off[k] ? ' LOST' : ' ' + Math.round(dm.p[k] * 100) + '%'));
      if (dm.puncture.some(v => v)) d.list.unshift('PUNCTURE');
      if (dm.wheelOff.some(v => v)) d.list.unshift('WHEEL LOST');
      if (dm.failed) d.list.unshift(dm.failed + ' FAILURE');
      else if (dm.engT > 126) d.list.push('ENGINE HOT ' + Math.round(dm.engT) + '°C');
      d.any = d.list.length > 0;
    } else {
      d.parts.fwL = d.parts.fwR = p.wingDmg || 0; d.any = p.wingDmg > 0.1; d.hurt = d.any ? 1 : 0;
      if (d.any) d.list.push(`FRONT WING ${Math.round(p.wingDmg * 100)}%`);
    }
  }
  // A multiplayer race: the short board has every person on it. As many rows as ever: the people, the own car, those
  // either side of it, then from the front
  function allPeople(t) {
    const R = t.rows, n = t.n; let left = view.rows ? view.rows(M) : 0; if (!left) for (let k = 0; k < n; k++) left += R[k].shown ? 1 : 0;
    for (let k = 0; k < n; k++) { R[k].shown = R[k].man || k === t.me; if (R[k].shown) left--; }
    const add = k => { if (left > 0 && k >= 0 && k < n && !R[k].shown) { R[k].shown = true; left--; } };
    add(t.me - 1); add(t.me + 1); for (let k = 0; k < n && left > 0; k++) add(k);
  }
  // The people on the board, whatever the style has built: a sign beside the code (data-man, css/nethud.css), and under
  // the board the nearest person ahead and behind, by name
  const BOARD = '.b-tower, .ht-r, .hd-tower, .h-tower, .h-tw';
  const board = () => (view === own ? $('tower') : box && box.querySelector(BOARD));
  function people(m) {
    const race = m.race, t = m.tower, q = board(); if (!q) return;
    for (let k = 0; k < t.n; k++) { const e = q.children[k], v = t.rows[k].man; if (!e) break; if (e._man !== v) { e._man = v; if (v) e.dataset.man = ''; else delete e.dataset.man; } }
    let N = q._near;
    if (!N || N.el.parentNode !== q) {
      N = q._near = { el: document.createElement('div') }; N.el.className = 'near';
      N.L = ['up', 'dn'].map(c => { const e = document.createElement('div'); e.className = c; e.innerHTML = '<i></i><b></b><em></em>'; N.el.appendChild(e); return { el: e, n: e.children[1], g: e.children[2] }; }); q.appendChild(N.el);
    }
    const p = m.car, at = d => { for (let k = t.me + d; k >= 0 && k < t.n; k += d) if (t.rows[k].man && !t.rows[k].out) return t.rows[k].car; return null; };
    [-1, 1].forEach((d, i) => {
      const o = race.green && !p.retired && t.me >= 0 ? at(d) : null, L = N.L[i]; setS(L.el, 'display', o ? '' : 'none'); if (!o) return;
      const laps = Math.abs((o.lapsDown || 0) - (p.lapsDown || 0)), g = Math.abs((o.gapLeader || 0) - (p.gapLeader || 0)); setT(L.n, o.driver.last); setT(L.g, o.inPit ? 'PIT' : laps ? laps + (laps > 1 ? ' LAPS' : ' LAP') : g.toFixed(1));
    });
  }
  // Where the board, the lap time and the messages stand, whatever the style: a person's name tag is drawn beneath all of
  // it and steps aside (js/game.js manTag). Looked up four times a second at most. [left, top, right, bottom, ...]
  const TOPS = '.b-tl, .b-tr, .ht, .hc, .hd-tl, .hd-tr, .h-tl, .h-tr, .h-l, .h-r, :is(.b-msgs, .hm-m, .hd-msgs, .h-msgs) > *, .b-lights, .hd-lights, .h-lights, .h-lamps', OWN_TOPS = '#hud-top-left, #tower, #timing, #msgs > *, #lights';
  let boxes = [], boxesT = -1e9;
  // (and what stands in the picture itself, the rear-view mirror: [left, top, right, bottom], or null)
  let inPicture = null;
  function keepClear(area) { inPicture = area; }
  function tops() {
    const t = performance.now(); if (t - boxesT < 250) return boxes; boxesT = t; boxes = inPicture ? [...inPicture] : [];
    for (const e of view === own ? $('hud').querySelectorAll(OWN_TOPS) : box ? box.querySelectorAll(TOPS) : []) { const r = e.getBoundingClientRect(); if (r.width > 1 && r.height > 1) boxes.push(r.left, r.top, r.right, r.bottom); }
    return boxes;
  }
  // The shortest way out for a tag at x, y of the size w, h: [x, y], or null when it is further than `far`
  function aside(x, y, w, h, far, B = tops()) {
    const free = (x, y) => { for (let i = 0; i < B.length; i += 4) if (x < B[i + 2] + 3 && x + w > B[i] - 3 && y < B[i + 3] + 3 && y + h > B[i + 1] - 3) return false; return true; }; if (free(x, y)) return [x, y];
    let best = null, d0 = far; const X = [x], Y = [y]; for (let i = 0; i < B.length; i += 4) { X.push(B[i] - w - 4, B[i + 2] + 4); Y.push(B[i + 1] - h - 4, B[i + 3] + 4); }
    for (const u of X) for (const v of Y) { const d = Math.hypot(u - x, v - y); if (d < d0 && v >= 0 && free(u, v)) { d0 = d; best = [u, v]; } } return best;
  }
  // For what the players of a room write (js/netplayui.js). place(): the board of the race, or of the one who watches: its
  // column (left, width), from the head over it (top) to its last row (bottom), and the right edge of its widest row (side).
  // A board that is hidden (key H) still has its place. null: there is none
  const WATCHED = '#viewer.show .vw-tower';
  const HEAD = '.b-tl, .ht, .hd-tl, .h-tl, .h-l';
  const PANEL = '.h-l'; // (Studio's board stands in a panel with edges of its own)
  const placed = e => !!e && e.getClientRects().length > 0;
  const boxOf = e => e.getBoundingClientRect();
  function place() {
    const q = [document.querySelector(WATCHED), board()].find(placed);
    if (!q) return null;
    const { left, right, width, bottom } = boxOf(q.closest(PANEL) || q);
    const rows = [...q.querySelectorAll(':scope > *, .near > *')].filter(placed).map(boxOf);
    return {
      left, width, top: boxOf(q.closest(HEAD) || q).top,
      bottom: Math.max(bottom, ...rows.map(b => b.bottom)), side: Math.max(right, ...rows.map(b => b.right)),
    };
  }
  // room(left, width, from, taken): the free stretches of a column below `from`, [top, bottom] each: free of everything that
  // is on show there, and of the boxes in `taken`
  const MARKS = [
    '.b-map, .hv, .hd-map, .h-map, #minimap',
    '.b-tr, .hc, .hd-tr, .h-tr, .h-r, .h-fines, #timing',
    '.b-dash, .hd, .hd-br, .h-br, .h-dash, .h-d',
    '.b-pit, .hp, .hd-pit, .h-pit, .h-hint',
    '.b-flag, .hm-f, .hd-flag, .h-flag, .b-lights, .hm-l, .hd-lights, .h-lights, .h-lamps',
    ':is(.b-msgs, .hm-m, .hd-msgs, .h-msgs, #msgs) > *',
  ].map(m => `#hud :is(${m})`).join(', ') + ', #hint.on, #touch :is([data-k], [data-hold], .t-knob), .vw-card, .vw-bar, .np-bar';
  const EDGE = 8; // px that stay free at the window's lower edge
  const seen = e => placed(e) && (!e.checkVisibility || e.checkVisibility({ opacityProperty: true, visibilityProperty: true }));
  function room(left, width, from, taken = []) {
    const over = b => b.right > left && b.left < left + width && b.bottom > from;
    const marks = [...document.querySelectorAll(MARKS)].filter(seen).map(boxOf).concat(taken).filter(over);
    marks.sort((a, b) => a.top - b.top);
    const free = [];
    let y = from;
    for (const b of [...marks, { top: innerHeight - EDGE, bottom: innerHeight }]) {
      if (b.top > y) free.push([y, b.top]);
      y = Math.max(y, b.bottom);
    }
    return free;
  }
  // the running order
  function readTower(race, p, settings) {
    const t = M.tower, order = race.order;
    // on a phone the tower is short: the top five, then the player and the cars either side
    // on the desktop too, except for a few seconds each lap or when asked for (T)
    T.open -= 0.25;
    if (p.lap !== T.lap) { T.lap = p.lap; T.open = 7; }
    t.short = M.touch || (!t.full && T.open <= 0);
    t.me = order.indexOf(p); t.n = order.length; t.fresh = true;
    // (best laps in multiplayer: the place among all who will be on the grid, and none without a lap)
    const Q = race.byLap && F1.Game.net && F1.Game.net.places ? F1.Game.net.places() : null, at = c => (!(c.bestLap > 0) ? '-' : Q && Q.at.get(c.id) || order.indexOf(c) + 1);
    if (race.byLap) { M.pos = at(p); M.total = Q ? Q.n : race.cars.length; }
    order.forEach((c, k) => {
      const r = t.rows[k] || (t.rows[k] = {});
      let gap, kind = 'gap';
      if (k === 0) { gap = race.chequered && c.finished ? 'FINISH' : 'LEADER'; kind = 'lead'; }
      else if (c.inPit) { gap = 'PIT'; kind = 'pit'; }
      else if (c.lapsDown >= 1) { gap = '+' + c.lapsDown + ' LAP'; kind = 'lap'; }
      else gap = race.green ? '+' + Math.max(0, settings.gapMode === 'leader' ? c.gapLeader : c.interval).toFixed(1) : '';
      if (c.finished && k > 0 && race.chequered && !race.byLap) { kind = c.lapsDown >= 1 ? 'lap' : 'gap'; gap = c.lapsDown >= 1 ? '+' + c.lapsDown + ' LAP' : '+' + (g => g.toFixed(g > 0 && g < 0.1 ? 3 : 1))(c.finishTime - race.order[0].finishTime || 0); }
      // (qualifying and the time attack in multiplayer: best laps, and nobody is out for having none)
      if (race.byLap && !c.inPit) { kind = 'gap'; gap = !(c.bestLap > 0) ? 'NO TIME' : k ? '+' + Math.max(0, settings.gapMode === 'leader' ? c.gapLeader : c.interval).toFixed(1) : U.fmtTime(c.bestLap); }
      r.car = c; r.pos = race.byLap ? at(c) : k + 1; r.code = c.driver.code; r.team = c.team; r.color = teamColor(c.team); r.gap = gap; r.kind = kind;
      r.tyre = c.compound.id; r.me = c === p; r.pit = !!c.inPit; r.out = !!c.retired && !race.byLap; r.fastest = !!(race.fastest && race.fastest.car === c);
      r.shown = !t.short || k < 5 || Math.abs(k - t.me) <= 1; r.man = !!race.net && race.net.man(c);
      r.key = c.id + gap + r.pos + r.me + r.fastest + r.tyre + r.out; // (what it shows: a row whose key is the same needs no writing)
    });
    if (race.net && (t.short || view.rows)) allPeople(t);
    t.ahead = t.me > 0 ? t.rows[t.me - 1] : null; t.behind = t.me >= 0 && t.me < t.n - 1 ? t.rows[t.me + 1] : null;
  }

  // metres to the place where the wings may open next, null while there is none near
  const WINGS_NEAR = 250;
  function wingsIn(race, p) {
    const { xzone, ds } = race.track, here = p.loc.i;
    if (!xzone || xzone[here] || p.inPit || !race.green || !F1.Car.kitOf(p.spec).flaps) return null;
    for (let k = 1; k * ds < WINGS_NEAR; k++) if (xzone[(here + k) % xzone.length]) return k * ds;
    return null;
  }

  function read(race, p, dt, settings, extra) {
    const m = M, tr = race.track;
    m.race = race; m.car = p; m.settings = settings; m.now = performance.now(); m.dt = dt;
    m.touch = document.body.classList.contains('mobile'); m.pad = !!F1.Game.usingPad;
    m.fast = (T.fast -= dt) <= 0; if (m.fast) T.fast = 1 / 30;
    m.slow = (T.slow -= dt) <= 0; if (m.slow) T.slow = 0.25;
    if ((T.spot -= dt) <= 0) { T.spot = 1 / 15; spotter(race, p, settings); }
    // dashboard
    m.speed = Math.round(p.speed * (settings.units === 'mph' ? 2.23694 : 3.6));
    m.gear = p.gear < 0 ? 'R' : p.speed < 0.5 && p.ctl.throttle < 0.05 && race.green ? 'N' : p.gear;
    const lo = 8600, hi = p.spec.rpmLimit - 150;
    m.rpm = p.rpm || 0; m.rpmTop = hi; m.rpmRed = Math.min(m.rpmMax, p.spec.rpmShift || 11500);
    m.lit = U.clamp(Math.floor((p.rpm - lo) / (hi - lo) * 15), 0, 15) || 0;
    m.shift = p.rpm > hi && p.gear > 0 && p.gear < 8; m.blink = m.shift && Math.floor(m.now / 70) % 2 === 0;
    m.thr = p.throttleOut != null ? p.throttleOut : p.ctl.throttle; m.brk = p.ctl.brake; m.steer = p.ctl.steer || 0;
    // 2026 power unit: overtake, straight-line aero mode and the battery
    m.overtakeOn = !!p.drsOpen; m.overtake = !race.green ? '' : p.drsOpen ? 'on' : p.drsAvail ? 'ready' : '';
    m.xmode = !!p.aeroX; m.limiter = !!p.limiter; m.boxing = !!(p.brain && p.brain.pit); m.inPit = !!p.inPit;
    m.soc = p.soc == null ? null : p.soc; m.deploying = p.deploy > 0.05; m.harvesting = !!p.harvest && !m.deploying;
    // (harvLimit once this lap's allowance is recovered: no more charge until the line)
    m.ersMode = p.ersMode || 0; m.harvLap = p.lapHarv || 0; m.harvCap = p.harvCap || 0; m.harvLimit = m.harvCap > 0 && m.harvLap >= m.harvCap;
    m.fuel = p.fuel || 0; m.warnings = p.warnings || 0; m.penalty = p.penalty || 0;
    if (m.fast) m.xmodeIn = wingsIn(race, p);
    if (m.slow) {
      readFlag(race, p);
      if (race.sim) readCar(race, p);
      // the pit window: the next stop is due at the end of this lap
      if (race.sim && race.mode !== 'tt' && p.lap !== T.plan) {
        T.plan = p.lap;
        const left = race.laps - Math.max(1, p.lap) + 1;
        T.next = null;
        if (left > 1 && !race.byLap) { const pl = F1.Race.planFor(race, p, left); if (pl && pl.stops.length && pl.stops[0] <= 1) T.next = pl.seq[1]; }
      }
      m.pitTyre = T.next; m.pitOpen = !!T.next && !m.boxing && !p.inPit;
    }
    // position, lap and times
    if (!race.byLap) m.pos = p.pos; m.lap = race.mode === 'tt' ? Math.max(1, p.lap) : U.clamp(p.lap, 1, race.laps);
    m.time.cur = race.green && !(race.flying && p.dist < 0) ? race.time - p.lapStart : 0; m.time.last = p.lastLap; m.time.best = p.bestLap;
    m.time.delta = extra && extra.delta != null && isFinite(extra.delta) ? extra.delta : null;
    m.sector = p.dist < 0 ? 0 : (p.loc.s < tr.sectors[1] ? 0 : p.loc.s < tr.sectors[2] ? 1 : 2);
    for (let k = 0; k < 3; k++) m.sectors[k] = k < m.sector ? (p.secCls ? p.secCls[k] : '') : k === m.sector ? 'live' : '';
    // start lights
    m.lights.show = race.phase === 'lights' || race.phase === 'grid'; m.lights.on = m.lights.show ? race.lightsOn : 0;
    m.lights.go = !m.lights.show && race.green && race.time - race.startTime < 1.2;
    m.tower.fresh = false;
    if ((T.tower -= dt) <= 0 && !m.tt) { T.tower = 0.25; readTower(race, p, settings); }
    // (the clock starts at the lights: the grid is no time to read it and then lose it)
    if (T.hint > 0 && race.green) { T.hint -= dt; if (T.hint <= 0) m.hintsOn = false; }
  }
  // what each key really does here: the session and the handling both change it
  function readHints(race) {
    const kh = [], inRace = race.mode !== 'tt', simCar = race.sim, manual = race.sim && race.player.assist.autoGear === false;
    const K = (a, d) => (F1.Game.hintKey ? F1.Game.hintKey(a) : d), padOn = !!F1.Game.usingPad;
    kh.push([padOn ? 'LS RT LT' : [K('thr', 'W'), K('left', 'A'), K('brk', 'S'), K('right', 'D')].join(' '), 'drive']);
    if (F1.Game.fbCan && F1.Game.fbCan()) kh.push([K('flash', 'BACKSPACE'), 'flashback']);
    if (!simCar || !inRace) kh.push([K('reset', 'R'), 'reset car']);
    if (inRace && simCar) kh.push([K('drs', 'SPACE'), 'overtake'], [K('ers', 'X'), 'energy mode'], [K('pit', 'P'), 'pit strategy']);
    if (inRace && !padOn) kh.push(['T', 'full order']);
    kh.push([K('cam', 'C'), 'camera']);
    if (padOn) kh.push(['START', 'pause']); else kh.push(['Z', 'zoom'], ['RMB', 'mouse steering'], ['ESC', 'pause']);
    if (manual) kh.unshift([K('up', 'E') + ' / ' + K('down', 'Q'), 'shift up / down']);
    return kh;
  }

  // ================= the game's own view =================
  const H = { rows: [], red: 0 };

  // ---------- the cluster and the car (desktop) ----------
  // The low cluster F1 games use, bottom centre: gear in the middle under a row of rev lights, the
  // battery on a dial to its left, speed and revs on a dial to its right. The body is drawn once
  // and kept; only the lit parts are stroked over it, at 30 Hz.
  const A = { w: 440, h: 128, lx: 70, rx: 370, cy: 66, r: 47, a0: Math.PI * 0.75, a1: Math.PI * 2.25, max: M.rpmMax };
  function sharp(cv, w, h) {
    const d = Math.min(2, G.devicePixelRatio || 1);
    cv.width = w * d; cv.height = h * d; cv.style.width = w + 'px'; cv.style.height = h + 'px';
    // (on the CPU: redrawn up to 30 times a second, a GPU-backed 2D canvas would put its repaint in the
    // GPU's queue alongside the race)
    const g = cv.getContext('2d'); g.setTransform(d, 0, 0, d, 0, 0);
    return g;
  }
  function hudExtras() {
    const dash = $('dash'), hud = $('hud');
    const arc = document.createElement('canvas'); arc.id = 'h-arc'; dash.insertBefore(arc, dash.firstChild);
    const car = document.createElement('canvas'); car.id = 'h-car'; $('tyres').insertBefore(car, $('tyres').firstChild);
    H.ag = sharp(arc, A.w, A.h); H.cg = sharp(car, 72, 118);
    const rpm = document.createElement('span'); rpm.id = 'h-rpm'; $('speed-wrap').appendChild(rpm); H.rpmEl = rpm;
    const ersL = document.querySelector('#ers .lbl'); if (ersL) ersL.textContent = 'BATTERY';
    const flag = document.createElement('div'); flag.id = 'h-flag'; hud.appendChild(flag); H.flagEl = flag;
    H.spotL = $('spot-l'); H.spotR = $('spot-r');
    const pit = document.createElement('div'); pit.id = 'h-pit'; pit.innerHTML = '<b>PIT WINDOW OPEN</b><span></span>'; hud.appendChild(pit); H.pitEl = pit;
    drawBody(11500);
  }
  // the dial's still part; its red starts where the car's gearbox changes up (F7 and the earlier physics move it)
  function drawBody(red) {
    const d = Math.min(2, G.devicePixelRatio || 1), body = document.createElement('canvas'), g = body.getContext('2d');
    body.width = A.w * d; body.height = A.h * d; g.scale(d, d);
    const { lx, rx, cy, r, a0, a1 } = A;
    g.fillStyle = '#07080c';
    g.beginPath(); g.arc(lx, cy, 60, 0, 7); g.arc(rx, cy, 60, 0, 7); g.fill();
    g.beginPath(); g.roundRect(lx, 14, rx - lx, 112, 22); g.fill();
    for (const x of [lx, rx]) { g.lineWidth = 5; g.strokeStyle = '#3a3b40'; g.beginPath(); g.arc(x, cy, r, a0, a1); g.stroke(); }
    g.strokeStyle = '#a32a24'; g.beginPath(); g.arc(rx, cy, r, a0 + (a1 - a0) * red / A.max, a1); g.stroke();
    H.body = body; H.red = red;
  }
  function drawArc(m) {
    const g = H.ag, { w, h, lx, rx, cy, r, a0, a1, max } = A, rpm = Math.min(max, m.rpm), s = a1 - a0, red = m.rpmRed;
    if (red !== H.red) drawBody(red);
    g.clearRect(0, 0, w, h);
    g.globalAlpha = 0.86; g.drawImage(H.body, 0, 0, w, h); g.globalAlpha = 1;
    g.lineCap = 'butt'; g.lineWidth = 5;
    const soc = m.soc == null ? 0 : m.soc;
    if (soc > 0.005) { g.strokeStyle = m.overtakeOn ? '#35e6ff' : m.deploying ? '#2f9dff' : m.harvesting ? '#2bd66b' : '#ffd400'; g.beginPath(); g.arc(lx, cy, r, a0, a0 + s * soc); g.stroke(); }
    g.strokeStyle = rpm > m.rpmTop ? '#3d8bff' : rpm > red ? '#ff3b30' : '#fff';
    g.beginPath(); g.arc(rx, cy, r, a0, a0 + s * rpm / max); g.stroke();
    // rev lights over the gear
    for (let k = 0; k < 15; k++) {
      g.fillStyle = m.blink ? '#3d8bff' : k >= m.lit ? 'rgba(255,255,255,.12)' : k < 5 ? '#22e06b' : k < 10 ? '#ff2d2d' : '#3d8bff';
      g.beginPath(); g.arc(w / 2 + (k - 7) * 12, 28, 3.6, 0, 7); g.fill();
    }
    // brake to the left of centre, throttle to the right, under the gear
    const bw = 74, by = 113;
    g.fillStyle = 'rgba(255,255,255,.12)'; g.fillRect(w / 2 - bw - 2, by, bw, 4); g.fillRect(w / 2 + 2, by, bw, 4);
    g.fillStyle = '#ff3b30'; g.fillRect(w / 2 - 2 - bw * m.brk, by, bw * m.brk, 4);
    g.fillStyle = '#2bd66b'; g.fillRect(w / 2 + 2, by, bw * m.thr, 4);
  }
  // blue cold, green in window, red hot; darkened as the tyre wears
  const HEAT = [[60, 130, 255], [70, 200, 220], [40, 214, 107], [255, 190, 30], [255, 60, 48]];
  const tyreColor = (w, wear) => { const c = HEAT[w.state + 2], k = 1 - wear * 0.55; return `rgb(${Math.round(c[0] * k)},${Math.round(c[1] * k)},${Math.round(c[2] * k)})`; };
  // the car from above: tyres by temperature, a tyre drains as it wears, broken parts go red
  function drawCar(m) {
    const g = H.cg, W = 72, H2 = 118, c = W / 2, P = m.damage.parts;
    g.clearRect(0, 0, W, H2);
    const part = k => { const v = P[k] || 0; return v > 0.08 ? `rgb(${Math.round(120 + 135 * v)},${Math.round(90 - 60 * v)},${Math.round(90 - 60 * v)})` : 'rgba(255,255,255,.28)'; };
    g.fillStyle = 'rgba(255,255,255,.2)';
    g.beginPath(); g.moveTo(c - 4, 12); g.lineTo(c + 4, 12); g.lineTo(c + 7, 42); g.lineTo(c + 15, 60); g.lineTo(c + 12, 96); g.lineTo(c - 12, 96); g.lineTo(c - 15, 60); g.lineTo(c - 7, 42); g.closePath(); g.fill();
    g.fillStyle = part('fwL'); g.fillRect(c - 26, 6, 25, 6);
    g.fillStyle = part('fwR'); g.fillRect(c + 1, 6, 25, 6);
    g.fillStyle = 'rgba(255,255,255,.28)'; g.fillRect(c - 20, 106, 40, 6);
    const pos = [[6, 20], [52, 20], [4, 74], [50, 74]];
    m.tyre.wheels.forEach((w, k) => {
      const [x, y] = pos[k], tw = k < 2 ? 14 : 18, th = 28, hw = th * U.clamp(w.wear, 0, 1);
      g.fillStyle = tyreColor(w, 0); g.fillRect(x, y, tw, th);
      if (hw > 0.5) { g.fillStyle = 'rgba(8,8,12,.72)'; g.fillRect(x, y, tw, hw); }
      if (w.puncture) { g.strokeStyle = '#ff3b30'; g.lineWidth = 2; g.strokeRect(x - 1, y - 1, tw + 2, th + 2); }
    });
  }

  // Writes to the HUD only when the value shown changes: a text, class or style written every frame
  // (even unchanged) re-styles, re-lays out and repaints its part of the page each frame, and that
  // paint is drawn on the GPU in the same queue as the race.
  const setT = (el, v) => { v = String(v); if (el._t !== v) { el.textContent = v; el._t = v; } };
  const setH = (el, v) => { v = String(v); if (el._h !== v) { el.innerHTML = v; el._h = v; } };
  const setC = (el, v) => { if (el._cl !== v) { el.className = v; el._cl = v; } };
  const setBg = (el, v) => { if (el._bg !== v) { el.style.background = v; el._bg = v; } };
  const setS = (el, k, v) => { const s = el._st || (el._st = {}); if (s[k] !== v) { el.style.setProperty(k, v); s[k] = v; } };
  const setVar = (el, v) => setS(el, '--v', v);
  const on = (el, cls, v) => { v = !!v; const s = el._on || (el._on = {}); if (s[cls] !== v) { el.classList.toggle(cls, v); s[cls] = v; } };

  const own = {
    build() {
      const revs = $('revs');
      revs.innerHTML = '';
      for (let k = 0; k < 15; k++) {
        const i = document.createElement('i');
        i.className = k < 5 ? 'g' : k < 10 ? 'r' : 'b';
        revs.appendChild(i);
      }
      H.revs = Array.from(revs.children);
      H.el = {
        pos: $('pos'), posOf: $('pos-of'), posBox: $('hud-pos'), lap: $('lap'), lapOf: $('lap-of'), tower: $('tower'), revs,
        cur: $('t-cur'), delta: $('t-delta'), last: $('t-last'), best: $('t-best'),
        sec: [$('sec0'), $('sec1'), $('sec2')], gear: $('gear'), speed: $('speed'), unit: $('unit'),
        thr: $('ped-thr'), brk: $('ped-brk'), drs: $('f-drs'), xm: $('f-xm'), ers: $('ers-bar'), ersPct: $('ers-pct'), ersBox: $('ers'), ersLbl: document.querySelector('#ers .lbl'), lim: $('f-lim'), box: $('f-box'), man: $('f-man'),
        tyres: $('tyres'), tyreEls: Array.from(document.querySelectorAll('.tyre-grid i')), comp: $('tyre-comp'), wear: $('tyre-wear'), wing: $('wing'), info: $('m-info'),
        msgs: $('msgs'), lights: $('lights'), lightEls: Array.from(document.querySelectorAll('#lights i')), big: $('center-big'),
        mini: $('minimap'), miniName: $('mini-name'), keyhint: $('keyhint'),
        pit: $('pitpanel'), pitRow: Array.from(document.querySelectorAll('#pitpanel .pp-row b')), pitTitle: $('pp-title'), pitAdvice: $('pp-advice'), pitHint: document.querySelector('#pitpanel .pp-hint'),
        ms: $('msteer'), msRaw: document.querySelector('#msteer .raw'), msOut: document.querySelector('#msteer .out'), msDz: document.querySelector('#msteer .dz'), msMode: document.querySelector('#msteer .mode'),
      };
      H.mg = H.el.mini.getContext('2d');
      hudExtras();
      H.el.pitRow.forEach(b => b.addEventListener('pointerdown', e => { e.preventDefault(); e.stopPropagation(); if (HUD.onPick) HUD.onPick(b.dataset.c); }));
    },
    setup(m) {
      const e = H.el;
      e.tower.innerHTML = '';
      H.rows = [];
      const n = m.tt ? 0 : m.cars;
      e.tower.style.display = n ? '' : 'none';
      for (let k = 0; k < n; k++) {
        const r = document.createElement('div');
        r.className = 'tw-row';
        r.innerHTML = '<span class="p"></span><span class="c"></span><span class="n"></span><span class="g"></span><span class="t"></span>';
        e.tower.appendChild(r);
        H.rows.push({ el: r, p: r.children[0], c: r.children[1], n: r.children[2], g: r.children[3], t: r.children[4], key: '' });
      }
      e.posOf.textContent = '/' + m.total;
      e.posBox.style.display = m.tt ? 'none' : '';
      e.lapOf.textContent = m.of;
      on(e.tyres, 'show', m.sim);
      e.unit.textContent = m.units;
      on(e.man, 'show', m.manual);
      on(e.drs, 'show', true);
      e.miniName.textContent = m.track;
      e.msgs.innerHTML = '';
      setC(e.lights, '');
      e.lightEls.forEach(l => on(l, 'on', false));
      e.sec.forEach(s => setC(s, ''));
      e.keyhint.innerHTML = m.hints.map(([k, t]) => `<div><span class="key">${k}</span>${t}</div>`).join('');
    },
    update(m) {
      const e = H.el, wide = !m.touch;
      setT(e.speed, m.speed);
      setT(e.gear, m.gear);
      on(e.revs, 'flash', m.blink);
      // the cluster, on the desktop (a phone keeps its own compact dash)
      if (wide && m.fast) drawArc(m);
      for (let k = 0; k < 15; k++) on(H.revs[k], 'on', k < m.lit);
      setVar(e.thr, m.thr.toFixed(2));
      setVar(e.brk, m.brk.toFixed(2));
      on(e.drs, 'show', m.overtake);
      on(e.drs, 'on', m.overtakeOn);
      on(e.xm, 'show', m.xmode); on(e.xm, 'on', m.xmode);
      if (m.soc != null) {
        setVar(e.ers, m.soc.toFixed(3));
        on(e.ersBox, 'dep', m.deploying);
        on(e.ersBox, 'harv', m.harvesting);
        setT(e.ersPct, Math.round(m.soc * 100) + '%');
        // the energy mode as the battery's label (BALANCED keeps the plain BATTERY)
        setT(e.ersLbl, m.harvLimit ? 'HARVEST LIMIT' : m.ersMode === 1 ? 'HOTLAP' : m.ersMode === 2 ? 'CHARGE' : 'BATTERY');
        on(e.ersBox, 'hot', m.ersMode === 1); on(e.ersBox, 'chg', m.ersMode === 2); on(e.ersBox, 'cap', m.harvLimit);
      }
      on(e.lim, 'show', m.limiter); on(e.lim, 'on', m.limiter);
      on(e.box, 'show', m.boxing); on(e.box, 'on', m.boxing);
      if (H.spotL._v !== m.spot.l) { H.spotL.style.opacity = m.spot.l.toFixed(2); on(H.spotL, 'near', m.spot.l > 0.75); H.spotL._v = m.spot.l; }
      if (H.spotR._v !== m.spot.r) { H.spotR.style.opacity = m.spot.r.toFixed(2); on(H.spotR, 'near', m.spot.r > 0.75); H.spotR._v = m.spot.r; }
      if (m.slow || !m.sim) setT(H.rpmEl, Math.round(m.rpm / 10) * 10 + ' RPM');
      if (m.slow) {
        setT(H.flagEl, m.flag.text); on(H.flagEl, 'on', m.flag.kind); on(H.flagEl, 'blue', m.flag.kind === 'blue');
        if (m.pitTyre) setT(H.pitEl.lastChild, 'FIT ' + F1.Car.COMPOUNDS[m.pitTyre].name);
        on(H.pitEl, 'on', m.pitOpen);
      }
      if (m.slow && m.sim) {
        const t = m.tyre, d = m.damage;
        t.wheels.forEach((w, k) => setBg(e.tyreEls[k], tyreColor(w, w.wear)));
        if (wide) drawCar(m);
        else { const worst = Math.round(t.wear * 100); setT(e.info, `${t.id} ${worst}%${d.hurt ? '  DAMAGE' : ''}`); on(e.info, 'bad', d.hurt > 0 || worst > 70); }
        setT(e.comp, t.name);
        setC(e.comp, 'c-' + t.id);
        setT(e.wear, `WEAR ${Math.round(t.wear * 100)}%  ${Math.round(t.temp)}°C` + (t.note ? '  ' + t.note : ''));
        setT(e.wing, d.any ? d.list.slice(0, 2).join('  /  ') : d.full ? 'NO DAMAGE' : 'FRONT WING OK');
        on(e.wing, 'bad', d.any);
      }
      setT(e.pos, m.pos); setT(e.posOf, '/' + m.total);
      setT(e.lap, m.lap);
      setT(e.cur, U.fmtTime(m.time.cur));
      setT(e.last, U.fmtTime(m.time.last));
      setT(e.best, U.fmtTime(m.time.best));
      if (m.time.delta != null) { setT(e.delta, U.fmtGap(m.time.delta)); setC(e.delta, 'delta ' + (m.time.delta > 0 ? 'up' : 'down')); } else setT(e.delta, '');
      for (let k = 0; k < 3; k++) setC(e.sec[k], m.sectors[k]);
      setC(e.lights, m.lights.show ? 'show' : m.lights.go ? 'show go' : '');
      if (m.lights.show) e.lightEls.forEach((l, k) => on(l, 'on', k < m.lights.on));
      if (m.tower.fresh) for (let k = 0; k < m.tower.n; k++) {
        const r = H.rows[k], c = m.tower.rows[k];
        if (!r) break;
        setS(r.el, 'display', c.shown ? '' : 'none');
        if (r.key === c.key) continue;
        r.key = c.key;
        r.p.textContent = c.pos;
        r.c.style.background = c.color;
        r.n.textContent = c.code;
        r.g.textContent = c.gap;
        r.t.textContent = m.sim ? c.tyre : '';
        r.t.className = 't c-' + c.tyre;
        r.el.className = 'tw-row' + (c.me ? ' me' : '') + (c.pit ? ' pit' : '') + (c.fastest ? ' fl' : '');
      }
      setS(e.keyhint, 'opacity', m.hintsOn ? '1' : '0');
    },
    message(o) {
      const e = H.el, d = document.createElement('div');
      d.className = 'msg ' + o.kind;
      d.textContent = o.own(o.text); if (o.sub) { const s = document.createElement('small'); s.textContent = o.own(o.sub); d.appendChild(s); }
      e.msgs.appendChild(d);
      while (e.msgs.children.length > 3) e.msgs.removeChild(e.msgs.firstChild);
      setTimeout(() => { d.classList.add('out'); setTimeout(() => d.remove(), 400); }, o.dur * 1000);
    },
    big(text, color) {
      const b = H.el.big;
      b.textContent = text; b.style.color = color || '#fff';
      b.classList.remove('show'); void b.offsetWidth; b.classList.add('show');
    },
    map(m, draw) { draw(H.el.mini, 220); },
    // the pit panel: null when it is shut
    pit(o) {
      const e = H.el;
      if (o) {
        setT(e.pitTitle, o.title.toUpperCase());
        setH(e.pitAdvice, o.advice);
        setT(e.pitHint, o.hint);
        e.pitRow.forEach(b => on(b, 'sel', b.dataset.c === o.sel));
      }
      on(e.pit, 'show', o);
    },
    // the mouse steering bar: null when it is off
    mouse(o) {
      const e = H.el;
      on(e.ms, 'show', o);
      if (!o) return;
      setS(e.msDz, 'width', (o.dead * 100) + '%');
      setS(e.msRaw, 'left', (50 + o.raw * 50) + '%');
      setS(e.msOut, 'left', (o.out < 0 ? 50 + o.out * 50 : 50) + '%');
      setS(e.msOut, 'width', (Math.abs(o.out) * 50) + '%');
      setT(e.msMode, o.locked ? 'MOUSE STEERING' : 'MOUSE STEERING  /  CURSOR MODE');
    },
  };

  // ================= the view in use =================
  let view = own, box = null, fails = 0;
  // (a skin's view that throws says so once, and the race goes on)
  const call = (name, ...a) => {
    if (!view[name]) return;
    if (view === own) { view[name](...a); return; }
    try { view[name](...a); } catch (e) { if (fails++ < 5) console.error('HUD view, ' + name + ':', e); }
  };
  // change the view: null for the game's own. It is built, and set up for the race in progress. False when it could not be built
  function use(v) {
    if (view !== own) call('remove');
    if (box) { box.remove(); box = null; }
    view = v || own; fails = 0;
    $('hud').classList.toggle('skinned', view !== own);
    if (view !== own) {
      box = document.createElement('div'); box.id = 'hud-skin'; $('hud').appendChild(box);
      // (a tyre in its pit panel: anything with data-c)
      box.addEventListener('pointerdown', e => { const b = e.target.closest('[data-c]'); if (b && M.pitMenu) { e.preventDefault(); e.stopPropagation(); if (HUD.onPick) HUD.onPick(b.dataset.c); } });
      call('build', box, M);
    }
    const good = !fails;
    if (M.race) { T.slow = T.fast = T.tower = T.spot = 0; call('setup', M); call('pit', M.pitMenu); call('mouse', M.mouse); }
    return good;
  }

  // a name in a sentence, as it is written (a whole word: "Ed" is not in "retired")
  const LETTER = /[\p{L}\p{N}]/u;
  function putBack(s, who) {
    const low = s.toLowerCase(), w = who.toLowerCase(); if (low.length !== s.length || w.length !== who.length) return s;
    for (let k = low.indexOf(w); k >= 0; k = low.indexOf(w, k + w.length)) if (!LETTER.test(s[k - 1] || ' ') && !LETTER.test(s[k + w.length] || ' ')) s = s.slice(0, k) + who + s.slice(k + w.length);
    return s;
  }
  function init() { own.build(); }
  function setup(race, settings) {
    const m = M, p = race.player;
    m.race = race; m.car = p; m.settings = settings;
    m.tt = race.mode === 'tt'; m.sim = !!race.sim; m.touch = document.body.classList.contains('mobile'); m.pad = !!F1.Game.usingPad;
    m.units = settings.units === 'mph' ? 'MPH' : 'KM/H'; m.track = race.track.name.toUpperCase();
    m.cars = m.total = race.cars.length; if (race.byLap) m.pos = '-'; m.laps = race.laps; m.of = m.tt || race.byLap ? '' : '/' + race.laps; m.manual = !!(race.sim && p.assist.autoGear === false);
    m.tower.rows.length = 0; m.tower.n = m.tt ? 0 : race.cars.length; m.tower.full = false; m.tower.ahead = m.tower.behind = null;
    m.flag.kind = m.flag.text = ''; m.pitTyre = null; m.pitOpen = false; m.pitMenu = null; m.damage.parts = {};
    m.hints = readHints(race); m.hintsOn = true;
    T.hint = 12; T.open = 10; T.lap = 0; T.plan = 0; T.next = null; T.fast = T.slow = T.tower = 0;
    call('setup', m);
    call('pit', null);
  }
  function update(race, p, dt, settings, extra) {
    read(race, p, dt, settings, extra);
    if (M.touch) { const t = H.tDrs || (H.tDrs = document.querySelector('#touch .t-drs')); if (t) on(t, 'ready', M.overtake); }
    call('update', M);
    if (race.net && M.tower.fresh) people(M);
  }
  // the minimap: every third frame. The view gets the way to draw it, draw(canvas, its size in css pixels, its colours)
  function map(world, race, now) {
    T.mini = (T.mini + 1) % 3;
    if (T.mini && !now) return;
    call('map', M, (cv, size, look) => F1.Render.drawMini(cv.getContext('2d'), world, race, size, cv.width / size, look), world);
  }

  const HUD = F1.HUD = {
    init, setup, update, map, use, aside, keepClear, place, room, model: M,
    get view() { return view; },
    // who: a player's name in the text or below it, or a list of them. A style that turns the capitals into a sentence puts them back as the players wrote them: o.own(sentence). All of it is text: a style that puts it into markup escapes it
    message: (text, kind = '', sub = '', dur = 2.6, who = '') => { const W = [].concat(who).filter(Boolean); call('message', { text, kind, sub, dur, who: W[0] || '', own: s => W.reduce(putBack, s) }); },
    big: (text, color) => call('big', text, color),
    toggleTower: () => { M.tower.full = !M.tower.full; T.open = 0; T.tower = 0; },
    // o: { advice (html), hint, sel (the compound chosen), tyres } while the pit panel is open, else null
    pit: o => { M.pitMenu = o || null; call('pit', M.pitMenu); },
    onPick: null, // (the game: a compound tapped)
    // o: { locked, raw, out (-1 to 1), dead (0 to 1) } each frame while the mouse steers, else null
    mouse: o => { M.mouse = o || null; call('mouse', M.mouse); },
    // the writers a view should use: they touch the page only when the value changed
    set: { text: setT, html: setH, cls: setC, bg: setBg, style: setS, on }, canvas: sharp, teamColor,
  };
})(typeof window !== 'undefined' ? window : globalThis);
