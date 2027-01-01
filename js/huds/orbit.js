// Orbit's HUD: dark glass with thin lines. Low in the middle stands one instrument: left the battery, whose glass lights
// up under the boost, right the speed in the ring of the revs, between them the gear under the shift lights, and round the
// speed an arc for the wings (S mode: the straight mode of the 2026 rules). The board round it (order, clock, map, car,
// messages) is Streak's (js/huds/streak.js boardWith) in the look of css/huds/orbit.css.
(function (G) {
  'use strict';
  const F1 = G.F1, { Skin } = F1;

  // ---------- measures ----------
  // 1 unit is 1 px at 1080p
  const WIDE = 660, TALL = 226, TURN = Math.PI * 2;
  const GLASS = 96; // the round glasses' radius
  const GAP = 0.85; // between the two, in glasses
  const APART = GLASS * (1 + GAP); // from the middle to a glass's centre
  const BATTERY = { x: WIDE / 2 - APART, y: 122 }, SPEED = { x: WIDE / 2 + APART, y: 122 };
  const CHARGE = { inner: 77, outer: 92, ticks: 100 };
  const DOTS = { radius: 107, count: 12, size: 1.8 };
  const REVS = { radius: 85, width: 3 };
  const FROM = Math.PI * 0.75, SWEEP = Math.PI * 1.5; // both dials are open at the bottom
  const WING = { inner: 99, outer: 116, line: 106, from: Math.PI * 1.4, sweep: Math.PI * 0.86 };
  const LAMPS = { count: 15, step: 11.2, y: 70, size: 4.8, glow: 10.5 };
  const PEDAL = { y: 200, tall: 8, long: 98, gap: 6, slant: 8 };

  const LINE = 'rgba(205,218,238,.3)', FAINT = 'rgba(205,218,238,.13)', DIM = 'rgba(205,218,238,.24)';
  const YELLOW = '#efe66b', BLUE = '#4cc3ff', GREEN = '#8ff04a', RED = '#ff4a3d', PURPLE = '#c86bff', PINK = '#f02fd0';
  // What the battery is doing. lit: its glass shines and the ring is fine ticks, else the ring is one solid band
  const STATES = {
    idle: { colour: YELLOW, word: '' },
    harvest: { colour: YELLOW, word: 'Harvesting' },
    deploy: { colour: YELLOW, word: 'Deploying' },
    boost: { colour: YELLOW, word: 'Boost active', lit: true },
    overtake: { colour: BLUE, word: 'Overtake', lit: true },
  };
  const HOLD = 250; // ms a state stays at least, or its word would flicker in a corner
  const LAMP_COLOURS = [GREEN, RED, PURPLE];

  // ---------- parts drawn once, for the screen's own pixels ----------
  let ink = null, parts = null;
  function sheet(density, paint) {
    const canvas = document.createElement('canvas'), g = canvas.getContext('2d');
    canvas.width = Math.ceil(WIDE * density);
    canvas.height = Math.ceil(TALL * density);
    g.scale(density, density);
    paint(g);
    return canvas;
  }
  function circle(g, { x, y }, radius) {
    g.beginPath();
    g.arc(x, y, radius, 0, TURN);
  }
  function band(g, { x, y }, inner, outer, from, to) {
    g.beginPath();
    g.arc(x, y, outer, from, to);
    g.arc(x, y, inner, to, from, true);
    g.closePath();
  }
  const clear = colour => colour + '00';

  // the plate between the glasses: a dark band with stepped edges, thin enough to see the car through it
  // (its left half from the middle: out to the battery's centre along the top, and back along the foot)
  const TOP_EDGE = [[APART, 56], [APART - 76, 56], [APART - 91, 42], [65, 42], [55, 50]];
  const FOOT = [[APART - 84, 192], [APART - 72, 214], [APART, 214]];
  const onSide = (edge, way) => edge.map(([x, y]) => [WIDE / 2 + way * x, y]);
  const PLATE = [...onSide(TOP_EDGE, -1), ...onSide(TOP_EDGE, 1).reverse(), ...onSide(FOOT, 1).reverse(), ...onSide(FOOT, -1)];
  function paintPlate(g) {
    const shade = g.createLinearGradient(0, 42, 0, 214);
    shade.addColorStop(0, 'rgba(8,10,15,.5)');
    shade.addColorStop(0.5, 'rgba(8,10,15,.66)');
    shade.addColorStop(1, 'rgba(8,10,15,.56)');
    g.beginPath();
    for (const [x, y] of PLATE) g.lineTo(x, y);
    g.closePath();
    g.fillStyle = shade;
    g.fill();
    g.lineWidth = 1;
    g.strokeStyle = LINE;
    for (const edge of [PLATE.slice(1, 9), PLATE.slice(11, 15)]) {
      g.beginPath();
      for (const [x, y] of edge) g.lineTo(x, y);
      g.stroke();
    }
  }
  function paintGlass(g, at) {
    g.globalCompositeOperation = 'destination-out'; // (the plate ends at the glass)
    circle(g, at, GLASS);
    g.fillStyle = '#000';
    g.fill();
    g.globalCompositeOperation = 'source-over';
    g.fillStyle = 'rgba(9,11,17,.78)';
    g.fill();
    g.lineWidth = 1;
    g.strokeStyle = LINE;
    g.stroke();
  }
  // ticks: fine lines round a dial
  function paintTicks(g, { x, y }, inner, outer, count, width, from = FROM, sweep = SWEEP) {
    g.lineWidth = width;
    g.beginPath();
    for (let k = 0; k <= count; k++) {
      const a = from + sweep * k / count, c = Math.cos(a), s = Math.sin(a);
      g.moveTo(x + c * inner, y + s * inner);
      g.lineTo(x + c * outer, y + s * outer);
    }
    g.stroke();
  }
  function paintPedal(g, side) {
    const near = WIDE / 2 + side * PEDAL.gap, far = near + side * PEDAL.long, lean = side * PEDAL.slant;
    g.beginPath();
    g.moveTo(near, PEDAL.y);
    g.lineTo(far, PEDAL.y);
    g.lineTo(far - lean, PEDAL.y + PEDAL.tall);
    g.lineTo(near, PEDAL.y + PEDAL.tall);
    g.closePath();
    g.fill();
  }
  function paintBody(g) {
    paintPlate(g);
    paintGlass(g, BATTERY);
    paintGlass(g, SPEED);
    g.lineWidth = REVS.width;
    g.strokeStyle = DIM;
    g.beginPath();
    g.arc(SPEED.x, SPEED.y, REVS.radius, FROM, FROM + SWEEP);
    g.stroke();
    g.fillStyle = DIM;
    for (let k = -1; k <= LAMPS.count; k++) {
      diamond(g, lampX(k), LAMPS.y, LAMPS.size * 0.5);
      g.fill();
    }
    g.fillStyle = FAINT;
    paintPedal(g, -1);
    paintPedal(g, 1);
  }
  const lampX = k => WIDE / 2 + (k - (LAMPS.count - 1) / 2) * LAMPS.step;
  function diamond(g, x, y, size) {
    g.beginPath();
    g.moveTo(x - size, y);
    g.lineTo(x, y - size);
    g.lineTo(x + size, y);
    g.lineTo(x, y + size);
    g.closePath();
  }

  // what lies under the charge: a faint band, or the lit glass with its ticks and the dots outside
  function paintBattery(g, { colour, lit }) {
    const { x, y } = BATTERY;
    if (!lit) {
      g.fillStyle = FAINT;
      band(g, BATTERY, CHARGE.inner, CHARGE.outer, FROM, FROM + SWEEP);
      g.fill();
      return;
    }
    const radius = CHARGE.inner - 4, shine = g.createRadialGradient(x, y - 8, 8, x, y, radius);
    shine.addColorStop(0, colour);
    shine.addColorStop(0.86, colour);
    shine.addColorStop(1, colour + 'b0');
    circle(g, BATTERY, radius);
    g.fillStyle = shine;
    g.fill();
    paintStreaks(g, radius);
    g.strokeStyle = 'rgba(225,232,245,.62)';
    paintTicks(g, BATTERY, CHARGE.inner + 1, CHARGE.outer, CHARGE.ticks, 1.3);
    g.fillStyle = colour;
    for (let k = 0; k < DOTS.count; k++) {
      const a = FROM + SWEEP * (k + 0.5) / DOTS.count;
      if (Math.cos(a) > 0.55) continue; // (keep dots on the outer rim, clear of the centre plate)
      circle(g, { x: x + Math.cos(a) * DOTS.radius, y: y + Math.sin(a) * DOTS.radius }, DOTS.size);
      g.fill();
    }
  }
  // fine upright lines in the lit glass, darker toward its foot
  function paintStreaks(g, radius) {
    const { x, y } = BATTERY, step = 3, shade = g.createLinearGradient(0, y, 0, y + radius);
    shade.addColorStop(0, 'rgba(0,0,0,0)');
    shade.addColorStop(1, 'rgba(0,0,0,.3)');
    g.save();
    circle(g, BATTERY, radius);
    g.clip();
    g.fillStyle = shade;
    for (let at = x - radius; at < x + radius; at += step) g.fillRect(at, y, step * 0.45, radius);
    g.restore();
  }
  function paintCharge(g, { colour }) {
    g.fillStyle = colour;
    band(g, BATTERY, CHARGE.inner, CHARGE.outer, FROM, FROM + SWEEP);
    g.fill();
  }
  // the wings: a thin line when the place to open them is near, a thick arc while they are
  function paintNear(g) {
    g.strokeStyle = PINK;
    g.lineWidth = 2.5;
    g.beginPath();
    g.arc(SPEED.x, SPEED.y, WING.line, WING.from, WING.from + WING.sweep);
    g.stroke();
  }
  function paintOpen(g) {
    const { x, y } = SPEED, shade = g.createConicGradient(WING.from, x, y), end = WING.sweep / TURN;
    shade.addColorStop(0, clear(PINK));
    shade.addColorStop(end * 0.3, PINK);
    shade.addColorStop(end * 0.75, PINK);
    shade.addColorStop(end, clear(PINK));
    g.fillStyle = shade;
    band(g, SPEED, WING.inner, WING.outer, WING.from, WING.from + WING.sweep);
    g.fill();
  }
  function lampSprite(density, colour) {
    const size = LAMPS.glow * 2, canvas = document.createElement('canvas'), g = canvas.getContext('2d');
    canvas.width = canvas.height = Math.ceil(size * density);
    g.scale(canvas.width / size, canvas.width / size);
    const light = g.createRadialGradient(LAMPS.glow, LAMPS.glow, 2, LAMPS.glow, LAMPS.glow, LAMPS.glow);
    light.addColorStop(0, colour + 'cc');
    light.addColorStop(1, clear(colour));
    g.fillStyle = light;
    g.fillRect(0, 0, size, size);
    diamond(g, LAMPS.glow, LAMPS.glow, LAMPS.size);
    g.fillStyle = colour;
    g.fill();
    diamond(g, LAMPS.glow, LAMPS.glow, LAMPS.size * 0.68);
    g.fillStyle = '#fff';
    g.fill();
    return canvas;
  }
  function prepare(density) {
    const each = paint => Object.fromEntries(Object.entries(STATES).map(([name, look]) => [name, sheet(density, g => paint(g, look))]));
    parts = {
      body: sheet(density, paintBody), battery: each(paintBattery), charge: each(paintCharge),
      near: sheet(density, paintNear), open: sheet(density, paintOpen), lamps: LAMP_COLOURS.map(colour => lampSprite(density, colour)),
    };
  }

  // ---------- thirty times a second ----------
  const whole = part => ink.drawImage(part, 0, 0, WIDE, TALL);
  function drawBattery(share, state) {
    whole(parts.battery[state]);
    if (share < 0.005) return;
    ink.save();
    band(ink, BATTERY, CHARGE.inner - 2, CHARGE.outer + 2, FROM, FROM + SWEEP * share);
    ink.clip();
    whole(parts.charge[state]);
    ink.restore();
  }
  function drawRevs({ rpm, rpmMax, rpmRed, blink }) {
    const redShare = Math.min(1, (rpmRed || rpmMax * 0.88) / rpmMax);
    const share = Math.min(1, rpm / rpmMax);
    ink.lineWidth = REVS.width;
    ink.strokeStyle = 'rgba(255,74,61,.34)';
    ink.beginPath();
    ink.arc(SPEED.x, SPEED.y, REVS.radius, FROM + SWEEP * redShare, FROM + SWEEP);
    ink.stroke();
    if (share < 0.01) return;
    ink.strokeStyle = 'rgba(226,232,242,.88)';
    ink.beginPath();
    ink.arc(SPEED.x, SPEED.y, REVS.radius, FROM, FROM + SWEEP * Math.min(share, redShare));
    ink.stroke();
    if (share <= redShare) return;
    ink.strokeStyle = blink ? PURPLE : RED;
    ink.beginPath();
    ink.arc(SPEED.x, SPEED.y, REVS.radius, FROM + SWEEP * redShare, FROM + SWEEP * share);
    ink.stroke();
  }
  function drawLamps({ lit, blink }) {
    const last = blink ? LAMPS.count : lit, size = LAMPS.glow * 2;
    for (let k = 0; k < last; k++) {
      ink.drawImage(parts.lamps[blink ? 2 : Math.floor(k / 5)], lampX(k) - LAMPS.glow, LAMPS.y - LAMPS.glow, size, size);
    }
  }
  function drawPedal(side, share, colour) {
    if (share < 0.01) return;
    const long = (PEDAL.gap + PEDAL.long) * share;
    ink.save();
    ink.beginPath();
    ink.rect(side < 0 ? WIDE / 2 - long : WIDE / 2, PEDAL.y, long, PEDAL.tall);
    ink.clip();
    ink.fillStyle = colour;
    paintPedal(ink, side);
    ink.restore();
  }
  function draw(m, state) {
    ink.clearRect(0, 0, WIDE, TALL);
    whole(parts.body);
    drawBattery(m.soc || 0, state);
    drawRevs(m);
    if (m.xmode) whole(parts.open);
    else if (m.xmodeIn != null) whole(parts.near);
    drawLamps(m);
    drawPedal(-1, m.brk, RED);
    drawPedal(1, m.thr, GREEN);
  }

  // ---------- words ----------
  const HOTLAP = 1; // (the energy mode that gives all there is)
  function stateOf(m) {
    if (m.overtakeOn) return 'overtake';
    if (m.deploying) return m.ersMode === HOTLAP ? 'boost' : 'deploy';
    return m.harvesting ? 'harvest' : 'idle';
  }
  const MODES = ['', 'Hotlap mode', 'Charge mode'];
  const wordFor = (m, state) => STATES[state].word || (m.harvLimit ? 'Harvest limit' : MODES[m.ersMode] || '');
  const wingsFor = m => (m.xmode ? 'S mode' : m.xmodeIn == null ? '' : `${Math.round(m.xmodeIn)}m  S mode`);
  // the strip under the panel: the one thing that is most pressing, [what, its colour]
  function noteFor(m) {
    if (m.limiter) return ['Pit limiter', 'yellow'];
    if (m.inPit) return ['', ''];
    if (m.boxing) return ['Box this lap', 'red'];
    if (m.overtake === 'ready') return ['Overtake ready', 'blue'];
    return ['', ''];
  }
  const LOW_FUEL = 2; // kg
  // the circuit, drawn by js/hud.js
  const MAP = {
    pad: 14, edge: 'rgba(6,9,15,.8)', edgeW: 11, line: '#d9e6fb', lineW: 3, start: PINK, startL: 13,
    me: PINK, meEdge: '#fff', meW: 2.5, meR: 6.5, carEdge: 'rgba(6,9,15,.9)', carW: 1.5, carR: 4,
  };

  // a text whose middle stands at x, y of the panel
  const text = (x, y, name, key, words = '') =>
    `<span class="o-at" style="--x:${x};--y:${y}"><b class="o-${name}" data-k="${key}">${words}</b></span>`;
  let at = null, state = 'idle', since = 0;
  const PANEL = {
    share: 0.82, // (of its drawing's size, off a phone: with the smaller HUD around it 70 % of it on a 1080p screen)
    width: WIDE, height: TALL, map: MAP, carTones: { body: '#8fa0bb', worn: '#26324a' },
    tells: '',
    html: text(BATTERY.x, 95, 'label', 'bat', 'Batt') + text(BATTERY.x, 124, 'charge', 'soc') + text(BATTERY.x, 208, 'tyre', 'fitted')
      + text(330, 126, 'gear', 'gear') + text(330, 179, 'word', 'word')
      + `<span class="o-at o-lamp fuel" style="--x:268;--y:116">${Skin.hudIcon('fuel')}</span>`
      + `<span class="o-at o-lamp broken" style="--x:268;--y:144">${Skin.hudIcon('wrench')}</span>`
      + text(392, 116, 'manual', 'manual', 'M')
      + text(SPEED.x, 88, 'label', 'unit') + text(SPEED.x, 113, 'speed', 'speed')
      + text(SPEED.x, 141, 'label', 'rev', 'Rpm') + text(SPEED.x, 162, 'rpm', 'rpm')
      + text(SPEED.x, -7, 'wings', 'wings')
      + '<span class="o-note" data-k="note"></span>',
    build(box) {
      const of = key => box.querySelector(`.h-dial [data-k="${key}"]`);
      at = { dial: box.querySelector('.h-dial'), fuel: box.querySelector('.fuel'), broken: box.querySelector('.broken') };
      for (const key of ['bat', 'soc', 'fitted', 'gear', 'word', 'manual', 'unit', 'speed', 'rpm', 'wings', 'note']) at[key] = of(key);
    },
    size(context, density) {
      ink = context;
      prepare(Math.min(2, G.devicePixelRatio || 1) * density);
    },
    setup(m) {
      F1.HUD.set.text(at.unit, m.units);
    },
    update(m) {
      const set = F1.HUD.set, next = stateOf(m);
      if (next !== state && (next === 'overtake' || state === 'overtake' || m.now - since > HOLD)) {
        state = next;
        since = m.now;
        set.cls(at.dial, `h-dial ${state}${STATES[state].lit ? ' lit' : ''}`);
      }
      set.text(at.speed, m.speed);
      set.text(at.gear, m.gear);
      if (m.fast) {
        draw(m, state);
        set.text(at.rpm, Math.round(m.rpm / 10) * 10);
        set.text(at.wings, wingsFor(m));
        set.on(at.wings, 'on', !!m.xmode);
      }
      if (!m.slow) return;
      const [note, colour] = noteFor(m);
      set.text(at.soc, m.soc == null ? '' : Math.round(m.soc * 100) + '%');
      set.text(at.bat, m.soc == null ? '' : 'Batt');
      set.text(at.word, wordFor(m, state));
      set.text(at.note, note);
      set.cls(at.note, 'o-note ' + colour);
      set.text(at.fitted, m.sim ? m.tyre.id : '');
      set.cls(at.fitted, m.sim ? 'o-tyre c-' + m.tyre.id : 'o-tyre');
      set.on(at.manual, 'on', m.manual);
      set.on(at.fuel, 'on', m.sim && m.fuel < LOW_FUEL);
      set.on(at.broken, 'on', m.sim && m.damage.any);
    },
    remove() {
      ink = parts = at = null;
      state = 'idle';
    },
  };

  Skin.registerHud({ id: 'orbit', name: 'Orbit', hud: F1.boardWith(PANEL) });
})(window);
