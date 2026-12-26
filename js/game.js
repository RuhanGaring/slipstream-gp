// Game controller: main loop, input, camera, effects, race lifecycle, championship and
// persistence.
(function (G) {
  'use strict';
  const F1 = G.F1;
  const U = F1.U, Race = F1.Race, Render = F1.Render, HUD = F1.HUD, UIm = F1.UI, Audio = F1.Audio, Tracks = F1.Tracks, Car = F1.Car;

  const DT = 1 / 240;
  const cv = document.getElementById('world');
  const ctx = cv.getContext('2d');
  // 3D view underneath; #world stays on top as the overlay for name tags and letterbox.
  // If WebGL is unavailable the game falls back to the original 2D renderer.
  const R3 = F1.R3;
  let R3ok = false;
  try { R3.init(document.getElementById('gl')); R3ok = true; } catch (e) { console.warn('WebGL unavailable, using the 2D renderer', e); }
  document.body.classList.toggle('three', R3ok);
  const miniCv = document.getElementById('minimap');
  // (drawn on the CPU: a GPU 2D canvas redrawn this often puts its repaint in the GPU's queue with the race)
  

  const store = {
    get(k, d) { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } },
    set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* storage unavailable */ } },
  };
  // What is kept can be damaged, or come from another version: a value of the wrong kind falls back to the default (d),
  // and the rest of the save is still used. ok: what a value may be instead, where more than one kind is right
  const isObj = o => !!o && typeof o === 'object' && !Array.isArray(o);
  function kept(k, d, ok) {
    const s = store.get(k, null), o = Object.assign({}, d);
    if (isObj(s)) for (const q in s) if (ok && ok[q] ? ok[q](s[q]) : !(q in d) || typeof s[q] === typeof d[q]) o[q] = s[q];
    return o;
  }
  const oneOf = (...L) => v => L.includes(v), num = (a, b) => v => typeof v === 'number' && v >= a && v <= b;

  const Game = F1.Game = {
    state: 'boot', race: null, world: null, flow: { kind: 'race', mode: 'arcade', track: Tracks.list()[0].id, team: 0, driver: 0 },
    settings: kept('slip_settings', { master: 0.8, sfx: 0.9, music: 0.5, engineSound: 'synth', camera: 'chase', zoom: 1, zoomStep: 1, units: 'kmh', gapMode: 'interval', tags: true, headMotion: true,
      mobile: 'auto', touchSteer: 'pad', tSens: 1, tiltSens: 1, mSens: 1, mDead: 0.04, mCurve: 'progressive', mCentre: 0, mSmooth: 0.04, mInvert: false }, { gfx: isObj, wheel: isObj, camAdj: isObj }),
    raceDefaults: kept('slip_race', { laps: 3, difficulty: 2, grid: 10, field: 20, compound: 'M', abs: true, tc: 1, autoGear: true, steerAssist: true, damage: 'full', damageArcade: 'off', crash: 'std', lineSim: 'brake', lineArcade: 'full' }, {
      laps: num(1, 200), difficulty: v => !!F1.Data.DIFFICULTY[v] && typeof v === 'number', field: num(2, 20), grid: v => oneOf('pole', 'back', 'random')(v) || num(1, 20)(v), abs: v => /boolean|number/.test(typeof v), tc: v => /boolean|number/.test(typeof v), absL: num(0, 10), tcL: num(0, 10), steerAssist: v => /boolean|number/.test(typeof v), compound: v => v === 'auto' || !!F1.Car.COMPOUNDS[v],
      damage: oneOf(true, false, 'full', 'limited', 'off'), damageArcade: oneOf('full', 'off'), lineSim: oneOf('full', 'brake', 'off'), lineArcade: oneOf('full', 'brake', 'off'), wkFmt: oneOf('full', 'quali'), chFmt: oneOf('race', 'quali', 'full'), flashbacks: v => v === 'inf' || num(0, 99)(v), ttStart: oneOf('flying', 'standing'), cloudLv: num(0, 1), rainLv: num(0, 1), tod: v => v === 'track' || num(0, 24)(v) }),
    champ: null, paused: false, hudOn: true,
  };
  // The only place where the state changes (docs/architecture.md): a breakpoint here shows who left the game in the wrong one.
  const setState = s => { Game.state = s; };
  if (Game.settings.wheel) for (const k of ['profiles', 'force', 'seen']) if (!isObj(Game.settings.wheel[k])) Game.settings.wheel[k] = {};
  // graphics presets for the 3D renderer (see Settings > Graphics)
  // (a computer starts the low presets at the screen's own resolution and the dynamic resolution below takes off only what
  // its graphics cannot hold; a phone starts them lower: owner 2026-12-22)
  const COARSE = typeof matchMedia !== 'undefined' && matchMedia('(pointer: coarse)').matches;
  const GFX_PRESETS = Game.GFX_PRESETS = {
    // low targets integrated GPUs (Intel UHD 620 class): no post stack, one shadow slice, no
    // grass cards, a 1x pixel ratio cap and earlier car LOD (lite)
    // potato: for when low is still too slow. No shadows (half resolution on a phone), and at boot no canvas
    // MSAA and a plain depth buffer (see POT in js/render3d.js), so switching to or from it reloads
    // rock: the slowest phones. Potato plus a lower resolution, sparse scenery, a near far plane
    // and simplified cars (each distant car one draw call)
    rock: { potato: true, rock: true, lite: true, post: false, taa: false, fxaa: false, scale: COARSE ? 0.4 : 0.7, msaa: 0, shadows: 'off', ssao: false, bloom: false, shafts: false, motion: false, lens: false, scenery: 'minimal' },
    potato: { potato: true, rock: false, lite: true, post: false, taa: false, fxaa: false, scale: COARSE ? 0.5 : 1, msaa: 0, shadows: 'off', ssao: false, bloom: false, shafts: false, motion: false, lens: false, scenery: 'sparse' },
    low: { potato: false, rock: false, lite: true, post: false, taa: false, fxaa: false, scale: COARSE ? 0.7 : 1, msaa: 0, shadows: 'low', ssao: false, bloom: false, shafts: false, motion: false, lens: false, scenery: 'reduced' },
    medium: { potato: false, rock: false, lite: false, post: true, taa: false, fxaa: false, scale: 1, msaa: 2, shadows: 'medium', ssao: false, bloom: true, shafts: false, motion: false, lens: true, scenery: 'full' },
    high: { potato: false, rock: false, lite: false, post: true, taa: false, fxaa: false, scale: 1, msaa: 2, shadows: 'high', ssao: true, bloom: true, shafts: true, motion: true, lens: true, scenery: 'full' },
    ultra: { potato: false, rock: false, lite: false, post: true, taa: false, fxaa: false, scale: 1, msaa: 4, shadows: 'ultra', ssao: true, bloom: true, shafts: true, motion: true, lens: true, scenery: 'full' },
  };
  // Advanced graphics (Settings > Advanced graphics): every other knob that trades speed for
  // looks, with each preset's value. A preset sets all of these; touching one makes it CUSTOM.
  //   dprCap      highest device pixel ratio used (phones are 2 to 3)
  //   fpsCap      frame rate limit, 0 for none (saves battery and heat on phones)
  //   aniso       texture filtering at grazing angles
  //   shadowRes / shadowDist / shadowSoft   multipliers on the shadow maps' size, reach and blur
  //   aoSamples / aoStrength, bloomK, shaftK, shutter (degrees), grain    post-processing detail
  //   agxContrast  AgX contrast: a slope about mid grey in AgX's log space, 0 the default look
  //   trees (share drawn), treeDist (m, 0 all), boards, backdrop, grass    scenery
  //   viewDist    far plane in metres (the fog thickens to meet it)
  //   carNear / carFar   distances (m) where a car drops to low detail, then to one merged mesh
  //   carDraw     cars further than this (m) are not drawn, 0 for all
  //   dispHz      steering-wheel display refresh, 0 for frozen
  //   particles, skids, debris, rainK    effects budgets
  //   physLod / physLodDist   distant AI cars step their physics at half rate past this many metres
  //   catchup     most physics steps run in one frame before the game slows instead (8 = 30 fps)
  //   carShade    the shade the cars cast from the sky (js/r3-carshade.js): 'traced' live from
  //               the car's real shape, 'baked' the same trace once per model, 'boxes' the old
  //               box stand-ins
  //   liveRefl    live reflections on the cars, redrawn every frame from the circuit's reflection
  //               copy (js/r3-reflect.js): 1 its 1.5 m grid, 2 a finer 1 m grid, 0 the sky map alone
  //   simWorker   the race simulation on a worker thread of its own (js/simworker.js), from the next race
  //   drs         dynamic resolution: the render scale drops a little (to 67% at most) to hold
  //               the frame rate target before Auto quality turns anything off
  const ADV = { dprCap: 2, fpsCap: 0, aniso: 8, shadowRes: 1, shadowDist: 1, shadowSoft: 1, aoSamples: 10, aoStrength: 0.85, bloomK: 0.06, shaftK: 0.45, shutter: 180, grain: true,
    trees: 1, treeDist: 0, boards: true, backdrop: true, grass: true, grassDensity: 0.85, grassDist: 120, grassLod: 13, viewDist: 14000, carNear: 34, carFar: 130, carDraw: 0, dispHz: 12,
    particles: 900, skids: 9000, debris: 40, rainK: 1, physLod: false, physLodDist: 150, catchup: 40, drs: true, carShade: 'baked', lensRain: true, wheelBlur: true, carSelfShade: true, roadShade: true, liveRefl: 0, simWorker: true, lensDist: true, flare: true, halation: true, agxContrast: 0 };
  const ADV_P = {
    ultra: { aniso: 16, aoSamples: 16, shadowRes: 2, shadowSoft: 1, grassDensity: 1, grassDist: 180, grassLod: 17, liveRefl: 2 },
    high: { liveRefl: 1 },
    medium: { aoSamples: 8, grassDensity: 0.6, grassDist: 70, grassLod: 9 },
    low: { dprCap: 1, aniso: 4, grass: false, trees: 0.6, carNear: 22, carFar: 90, particles: 500, skids: 4500, dispHz: 8 },
    potato: { dprCap: 1, aniso: 2, grass: false, trees: 0.33, boards: false, viewDist: 3000, carNear: 12, carFar: 60, carDraw: 350, particles: 300, skids: 3000, debris: 20, dispHz: 6, catchup: 8 },
    rock: { dprCap: 1, aniso: 1, grass: false, trees: 0.12, treeDist: 700, boards: false, backdrop: false, viewDist: 1600, carNear: 2.5, carFar: 30, carDraw: 250, particles: 150, skids: 1500, debris: 10, dispHz: 4, rainK: 0.4, physLod: true, catchup: 8 },
  };
  for (const k in GFX_PRESETS) Object.assign(GFX_PRESETS[k], ADV, ADV_P[k]);
  Game.GFX_ADV = ADV;
  // phones and tablets start on the potato preset (a desktop starts on high); the slowest can go to rock
  if (!Game.settings.gfx && COARSE) Game.settings.gfx = Object.assign({ preset: 'potato', tone: 'aces', ev: 0 }, GFX_PRESETS.potato);
  // a first start on a computer: built-in graphics begin on Low, not High (the automatic step-down
  // would get there, but only after a bad first minute)
  if (!Game.settings.gfx) {
    try {
      const gl = document.createElement('canvas').getContext('webgl2'), ext = gl && gl.getExtension('WEBGL_debug_renderer_info');
      const name = ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : '';
      if (/intel|uhd|iris|radeon\(tm\) graphics|radeon graphics|vega \d|microsoft basic|swiftshader|llvmpipe/i.test(name) && !/arc\b/i.test(name)) Game.settings.gfx = Object.assign({ preset: 'low', tone: 'aces', ev: 0 }, GFX_PRESETS.low);
      if (gl && gl.getExtension('WEBGL_lose_context')) gl.getExtension('WEBGL_lose_context').loseContext();
    } catch (e) { /* no WebGL: the 2D renderer takes over */ }
  }
  // (the last session ended with the graphics driver dropping the picture: the two settings that take
  // the most video memory come down a step)
  try {
    if (localStorage.getItem('slip_gfxlost')) {
      localStorage.removeItem('slip_gfxlost');
      const g = Game.settings.gfx;
      if (g) { if (g.shadowRes > 1) g.shadowRes = 1; else if (g.shadows === 'ultra') g.shadows = 'high'; if (g.msaa > 2) g.msaa = 2; }
    }
  } catch (e) { /* no storage */ }
  // (the steps the automatic quality took before 2026-11-26 were taken in races that were held up by
  // shaders being built, not by the graphics card: it starts again)
  if (Game.settings.aqV !== 2) { Game.settings.aqV = 2; Game.settings.autoStep = 0; }
  // settings saved before an option existed take its value from their preset (a custom setup
  // from the preset it most resembles), so an old save never ends up with missing values
  { const sv = Game.settings.gfx;
    if (sv) {
      const base = GFX_PRESETS[sv.preset] || (sv.potato ? GFX_PRESETS.potato : sv.lite ? GFX_PRESETS.low : GFX_PRESETS.high);
      // (a named preset saved before temporal AA existed moves to that preset's new MSAA level, which TAA was paired with)
      if (sv.taa === undefined && GFX_PRESETS[sv.preset]) sv.msaa = GFX_PRESETS[sv.preset].msaa;
      for (const k in base) if (typeof sv[k] !== typeof base[k] || (typeof sv[k] === 'string' && !Object.values(GFX_PRESETS).some(p => p[k] === sv[k]) && (k === 'shadows' || k === 'scenery'))) sv[k] = base[k];
      if (!(sv.scale >= 0.1 && sv.scale <= 4)) sv.scale = base.scale;
      if (sv.boot === undefined) sv.boot = sv.preset === 'rock' || sv.preset === 'potato' ? sv.preset : '';
    } }
  Game.settings.gfx = Object.assign({ preset: 'high', tone: 'aces', ev: 0 }, GFX_PRESETS.high, Game.settings.gfx || {});
  // (the overhauled physics is the default, owner 2026-12-02: only a save that chose the earlier physics keeps it)
  if (Game.settings.gfx.physModel !== 'classic') Game.settings.gfx.physModel = 'v2';
  // (2026-11-29, owner: TAA and FXAA off by default on every preset, and Ultra's shadow maps at 200%.
  // Applied once to saved settings too; the player can turn them back on after)
  if (!Game.settings.gfx.def1129) {
    const g = Game.settings.gfx; g.taa = false; g.fxaa = false; if (g.preset === 'ultra') g.shadowRes = 2; g.def1129 = true;
  }
  // (the look was graded for ACES in November 2026: saves made before then move across once)
  if (!(Game.settings.gfx.lodV >= 1)) { const g = Game.settings.gfx; if (g.carNear === 50) g.carNear = 34; if (g.carFar === 300) g.carFar = 130; g.lodV = 1; }
  // (the far model is far lighter since 2026-11-24 and meant for further off; the mid one is now lighter than the far one was)
  if (Game.settings.gfx.lodV === 1) { const g = Game.settings.gfx; if (g.carFar === 40) g.carFar = 60; else if (g.carFar === 9) g.carFar = 30; g.lodV = 2; }
      if (Game.settings.gfx.toneV !== 2) { Game.settings.gfx.tone = 'aces'; Game.settings.gfx.toneV = 2; }
  // (the low presets' resolution went up to the screen's own on 2026-12-22: a save still on the old number moves once)
  if (!Game.settings.gfx.def1222) { const g = Game.settings.gfx, old = { low: 0.7, potato: 0.5, rock: 0.4 }[g.preset]; if (old && Math.abs(g.scale - old) < 1e-3) g.scale = GFX_PRESETS[g.preset].scale; g.def1222 = true; }
  // settings saved before the lite flag existed
  Game.settings.gfx.potato = Game.settings.gfx.preset === 'potato' || Game.settings.gfx.preset === 'rock';
  Game.settings.gfx.rock = Game.settings.gfx.preset === 'rock';
  // (the starting tyre became AUTO so a wet start is not on slicks: saves move across once)
  if (Game.raceDefaults.compoundV !== 2) { Game.raceDefaults.compound = 'auto'; Game.raceDefaults.compoundV = 2; }
  // ABS and TC are levels now (0 off, 1 to 10: js/car.js AIDS); saves from before keep their setting: ABS on is
  // level 7, TC medium level 6 and full level 8, the same controllers as they had
  Game.aidSync = R => { R.abs = R.absL > 0; R.tc = R.tcL > 0 ? (R.tcL >= 8 ? 2 : 1) : 0; };
  { const R = Game.raceDefaults; if (R.absL == null || R.tcL == null) { const L = F1.Car.aidLevels({ abs: R.abs, tc: R.tc }); if (R.absL == null) R.absL = L.absL; if (R.tcL == null) R.tcL = L.tcL; } }
  if (Game.settings.gfx.lite === undefined) Game.settings.gfx.lite = Game.settings.gfx.preset === 'low';

  // ---------- canvas ----------
  let W = 0, H = 0, DPR = 1;
  function resize() {
    DPR = Math.min(2, window.devicePixelRatio || 1);
    W = window.innerWidth; H = window.innerHeight;
    cv.width = Math.round(W * DPR); cv.height = Math.round(H * DPR);
    if (R3ok) R3.resize(W, H, DPR);
    const md = Math.min(2, window.devicePixelRatio || 1);
    miniCv.width = 220 * md; miniCv.height = 220 * md;
  }
  window.addEventListener('resize', resize);
  resize();

  // ---------- input ----------
  const keys = new Set();
  const inp = { steer: 0, thr: 0, brk: 0 };
  // the brake key's pedal: full, or with ABS off (and the setting on) let off as the car slows (js/car.js keyBrake)
  // The racing-line guide's speed plan (the red bar, the braking colour). In sim handling it brakes as the car
  // really stops in a braking zone (js/ggv.js brkZone) on the full grip the line corners on, not on the AI's
  // table read before the downforce loads the tyres and its 15 per cent braking margin: the bar stood 20 to 30
  // per cent of the braking zone early (owner, 2026-12-14)
  const guideProfile = (race, p, handling) => {
    const sim = handling !== 'arcade', o = Race.planOpts(race.track, sim, sim ? 1 : 0.94 * 1.12);
    if (sim) { o.gripB = o.grip; o.zone = true; }
    return F1.Raceline.onePress(race.track, F1.Raceline.speedProfile(race.track, race.track.line, p.spec, o));
  };
  const keyBrakeAt = p => (Game.settings.keyBrake !== 'full' && p.assist && !(p.assist.absL > 0) && F1.Car.keyBrake ? F1.Car.keyBrake(p.speed) : 1);
  // Keyboard mapping (Controls > Keyboard). Every action keeps a default key that the game's own
  // code reads; a key the player has moved is translated to that default as it arrives, during
  // a race only (menus always use the keys they show). The arrow keys stay as extra driving keys.
  const ACTIONS = Game.ACTIONS = [['thr', 'Accelerate', 'KeyW'], ['brk', 'Brake and reverse', 'KeyS'], ['left', 'Steer left', 'KeyA'], ['right', 'Steer right', 'KeyD'],
    ['drs', 'Overtake mode', 'Space'], ['pit', 'Pit strategy', 'KeyP'], ['flash', 'Flashback', 'Backspace'], ['reset', 'Reset car', 'KeyR'], ['cam', 'Camera', 'KeyC'],
    ['up', 'Shift up', 'KeyE'], ['down', 'Shift down', 'KeyQ'], ['ers', 'Energy mode', 'KeyX'], ['msg', 'Quick message (multiplayer)', 'KeyB']];
  const binds = Game.binds = kept('slip_keys', Object.assign({}, ...ACTIONS.map(a => ({ [a[0]]: a[2] }))));
  // (the message key came later than the others: whoever has its default on something else gets the next free one)
  { const o = ACTIONS.filter(a => a[0] !== 'msg').map(a => binds[a[0]]); if (o.includes(binds.msg)) binds.msg = ['KeyB', 'KeyN', 'KeyV', 'KeyJ', 'KeyL'].find(k => !o.includes(k)) || binds.msg; }
  let remap = {};
  function buildRemap() {
    remap = {};
    for (const [id, , def] of ACTIONS) if (binds[id] !== def) { if (!Object.prototype.hasOwnProperty.call(remap, def)) remap[def] = 'None'; }
    for (const [id, , def] of ACTIONS) if (binds[id] !== def) remap[binds[id]] = def;
  }
  buildRemap();
  const keyLabel = c => ({ Space: 'SPACE', Backspace: 'BACKSPACE', ArrowUp: '&#8593;', ArrowDown: '&#8595;', ArrowLeft: '&#8592;', ArrowRight: '&#8594;', ShiftLeft: 'L SHIFT', ShiftRight: 'R SHIFT', ControlLeft: 'L CTRL', ControlRight: 'R CTRL', Enter: 'ENTER', Tab: 'TAB' })[c]
    || c.replace(/^Key|^Digit/, '').replace(/^Numpad/, 'NUM ').toUpperCase();
  Game.keyName = id => keyLabel(binds[id] || '');
  Game.keyLabel = keyLabel;
  // what a prompt in the race should name: the buttons of the device in use
  const PAD_LABEL = { thr: 'RT', brk: 'LT', left: 'LS', right: 'LS', drs: 'A', pit: 'Y', flash: 'VIEW', reset: 'X', cam: 'B', up: 'RB', down: 'LB', ers: 'D-UP', msg: 'D-LEFT' };
  Game.hintKey = id => (Game.usingPad ? PAD_LABEL[id] : Game.keyName(id));
  // moving an action onto a key another action holds swaps the two
  Game.bindKey = (id, code) => {
    const other = ACTIONS.find(a => a[0] !== id && binds[a[0]] === code);
    if (other) binds[other[0]] = binds[id];
    binds[id] = code; store.set('slip_keys', binds); buildRemap();
  };
  Game.bindsReset = () => { for (const a of ACTIONS) binds[a[0]] = a[2]; store.set('slip_keys', binds); buildRemap(); };
  Game.capture = null; // the mapping screen, waiting for the next key

  // ---------- touch (mobile mode) ----------
  // Mobile mode (Settings: AUTO follows a touch screen) puts driving controls over the race:
  // the left half of the screen is a steering pad (put a thumb down anywhere and slide it
  // sideways, the further the harder), the right holds brake and throttle pedals, and small
  // buttons along the top pause, change camera and open DRS. Menus already work by tapping.
  // Several fingers at once are tracked by pointer id.
  const touch = { steer: 0, thr: false, brk: false, drs: false, sid: null, x0: 0, pads: new Map() };
  Game.mobile = () => Game.settings.mobile === 'on' || (Game.settings.mobile !== 'off' && COARSE);
  const tl = document.createElement('div');
  tl.id = 'touch';
  tl.innerHTML = '<div class="t-steer"><div class="t-knob"></div></div>' +
    '<div class="t-btn t-pause" data-k="Escape">II</div><div class="t-btn t-cam" data-k="KeyC">CAM</div><div class="t-btn t-drs" data-hold="drs">OVT</div>' +
    '<div class="t-btn t-back" data-k="Backspace">&#8634;</div><div class="t-btn t-pit" data-k="KeyP">PIT</div><div class="t-btn t-gup" data-k="KeyE">+</div><div class="t-btn t-gdn" data-k="KeyQ">&minus;</div>' +
    '<div class="t-pedal t-brk" data-hold="brk">BRAKE</div><div class="t-pedal t-thr" data-hold="thr">GAS</div>';
  document.body.appendChild(tl);
  const knob = tl.querySelector('.t-knob'), steerZone = tl.querySelector('.t-steer');
  const setKnob = () => { knob.style.transform = 'translateX(' + (touch.steer * 70) + 'px)'; };
  tl.addEventListener('pointerdown', e => {
    e.preventDefault(); Audio.init(); if (useTilt()) askTilt();
    const el = e.target.closest('[data-k],[data-hold],.t-steer');
    if (!el) return;
    if (el.dataset.k) { onKey(el.dataset.k, false); el.classList.add('on'); setTimeout(() => el.classList.remove('on'), 150); return; }
    if (el.setPointerCapture) el.setPointerCapture(e.pointerId);
    if (el.dataset.hold) { touch[el.dataset.hold] = true; touch.pads.set(e.pointerId, el); el.classList.add('on'); return; }
    if (useTilt()) { askTilt(); Game.tiltZero(); return; }
    touch.sid = e.pointerId; touch.x0 = e.clientX; touch.steer = 0; setKnob();
    knob.style.left = (e.clientX - steerZone.getBoundingClientRect().left - 34) + 'px'; knob.classList.add('on');
  });
  tl.addEventListener('pointermove', e => {
    if (e.pointerId !== touch.sid) return;
    touch.steer = U.clamp((e.clientX - touch.x0) / Math.max(40, innerWidth * 0.11 / (Game.settings.tSens || 1)), -1, 1); setKnob();
  });
  const lift = e => {
    if (e.pointerId === touch.sid) { touch.sid = null; touch.steer = 0; setKnob(); knob.classList.remove('on'); }
    const el = touch.pads.get(e.pointerId);
    if (el) { touch[el.dataset.hold] = false; el.classList.remove('on'); touch.pads.delete(e.pointerId); }
  };
  tl.addEventListener('pointerup', lift); tl.addEventListener('pointercancel', lift);
  function showTouch() {
    const on = Game.mobile() && Game.state === 'race' && !Game.paused && !Game.spectate;
    tl.classList.toggle('show', on);
    tl.classList.toggle('tilt', useTilt());
    // sim races: the pit-strategy button, and shift buttons when the gears are manual
    const R = Game.race, sim = !!(on && R && R.sim);
    tl.classList.toggle('sim', sim);
    document.body.classList.toggle('simrace', sim);
    tl.classList.toggle('manual', sim && R.player && R.player.assist && R.player.assist.autoGear === false);
    document.body.classList.toggle('mobile', Game.mobile());
    if (!on) { touch.thr = touch.brk = touch.drs = false; touch.sid = null; touch.steer = 0; touch.pads.clear(); tilt.zero = null; } // tilt re-centres when the race resumes
  }
  Game.showTouch = showTouch;

  // Tilt steering: hold the phone like a wheel and turn it. Gravity is read in the screen's
  // own plane (devicemotion, rotated by the screen orientation), so the steering angle is the
  // phone's roll whatever way up it is held; the centre is wherever the phone was at the
  // start of the race (or when it is recalibrated by tapping the steering half). Full lock at
  // 35 degrees of roll divided by the sensitivity. iOS asks permission on the first tap.
  const tilt = { a: 0, zero: null, ok: false, asked: false };
  function askTilt() {
    if (tilt.asked) return;
    tilt.asked = true;
    const D = window.DeviceMotionEvent;
    if (D && typeof D.requestPermission === 'function') D.requestPermission().then(r => { tilt.ok = r === 'granted'; }).catch(() => {});
    else tilt.ok = true;
  }
  window.addEventListener('devicemotion', e => {
    const g = e.accelerationIncludingGravity;
    if (!g || g.x == null) return;
    tilt.ok = true;
    const ang = ((screen.orientation && screen.orientation.angle) || window.orientation || 0) * Math.PI / 180;
    // device axes to screen axes
    const sx = g.x * Math.cos(ang) + g.y * Math.sin(ang), sy = -g.x * Math.sin(ang) + g.y * Math.cos(ang);
    tilt.a = Math.atan2(sx, -sy) * 180 / Math.PI;
    if (tilt.zero === null) tilt.zero = tilt.a;
  });
  Game.tiltSteer = () => {
    if (!tilt.ok || tilt.zero === null) return null;
    let d = tilt.a - tilt.zero; d = ((d + 540) % 360) - 180;
    return U.clamp(d / (35 / (Game.settings.tiltSens || 1)), -1, 1);
  };
  Game.tiltZero = () => { tilt.zero = null; };
  const useTilt = () => Game.settings.touchSteer === 'tilt';
  // A key held since the drive says nothing to a menu that opens over it: it would move off the item in focus.
  const heldFromDrive = new Set();
  function stillHeld(e) {
    if (Game.state === 'race' && !Game.paused) heldFromDrive.add(e.code);
    else if (!e.repeat) heldFromDrive.delete(e.code);
    else return heldFromDrive.has(e.code);
    return false;
  }
  window.addEventListener('keydown', e => {
    if (e.target && e.target.tagName === 'INPUT' && e.target.type !== 'range') return; // typing a name or a seed
    if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space', 'Tab', 'Backspace'].includes(e.code)) e.preventDefault();
    if (Game.capture) { e.preventDefault(); if (!e.repeat) { const f = Game.capture; Game.capture = null; f(e.code); } return; }
    // (Enter belongs to the item in focus, not also to a button the mouse pressed last)
    if (/^(Enter|NumpadEnter)$/.test(e.code) && e.target && e.target.tagName === 'BUTTON' && UIm.UI.cur && e.target.closest('#screens')) e.preventDefault();
    device(false);
    if (stillHeld(e)) return;
    if (e.repeat && !['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'KeyW', 'KeyS', 'KeyA', 'KeyD'].includes(e.code)) return;
    // (the mapping applies while driving: not in menus, replays or the flashback's own keys)
    const code = (Game.state === 'race' && !Game.paused && !Game.spectate) || (Game.state === 'rewind' && e.code === binds.flash) ? (Object.prototype.hasOwnProperty.call(remap, e.code) ? remap[e.code] : e.code) : e.code;
    keys.add(code);
    if (F1.Viewer) F1.Viewer.keyDown(code);
    Audio.init();
    onKey(code, e.repeat);
  });
  window.addEventListener('keyup', e => { keys.delete(e.code); if (Object.prototype.hasOwnProperty.call(remap, e.code)) keys.delete(remap[e.code]); if (F1.Viewer) F1.Viewer.keyUp(e.code); if (camSaved && CAM_KEYS.has(e.code)) { camSaved = false; Game.saveSettings(); } });
  // the player's own angle for each camera, held keys for a smooth move, kept between races
  const CAM_KEYS = new Set(['Equal', 'Minus', 'NumpadAdd', 'NumpadSubtract', 'BracketLeft', 'BracketRight']);
  let camSaved = false, camNow = 'chase';
  function camKeys(m, dt) {
    camNow = m;
    if (Game.state !== 'race' || Game.paused) return;
    const tilt = (keys.has('Equal') || keys.has('NumpadAdd') ? 1 : 0) - (keys.has('Minus') || keys.has('NumpadSubtract') ? 1 : 0), turn = (keys.has('BracketRight') ? 1 : 0) - (keys.has('BracketLeft') ? 1 : 0);
    if (!tilt && !turn) return;
    const all = Game.settings.camAdj || (Game.settings.camAdj = {}), a = all[m] || (all[m] = { p: 0, y: 0 });
    a.p = Math.max(-0.7, Math.min(0.7, a.p + tilt * 0.35 * dt)); a.y = Math.max(-1.2, Math.min(1.2, a.y + turn * 0.5 * dt));
    camSaved = true;
  }
  window.addEventListener('blur', () => { keys.clear(); if (Game.state === 'race' && !Game.paused) { if (Game.net) Game.net.away(true); else pause(); } });
  // (a phone counts the end of a tap as the gesture that may start sound, not the start)
  window.addEventListener('pointerup', () => Audio.init());
  window.addEventListener('touchend', () => Audio.init());
  window.addEventListener('pointerdown', e => {
    Audio.init();
    if (e.button === 0 && UIm.UI.cur && UIm.UI.cur.id === 'title') UIm.key('Enter');
  });

  // ---------- mouse steering ----------
  // Right click in a race toggles it. With pointer lock the mouse turns a virtual
  // wheel (relative movement); without it the cursor's distance from the screen
  // centre is the steering position. Deadzone, curve, smoothing, self-centring and
  // sensitivity come from Settings.
  const mouse = { on: false, v: 0, raw: 0, out: 0, x: null, locked: false, quiet: false };
  const CURVES = { linear: 1, progressive: 1.6, aggressive: 2.3 };
  window.addEventListener('contextmenu', e => e.preventDefault());
  window.addEventListener('mousedown', e => {
    if (e.button !== 2 || Game.state !== 'race' || Game.paused) return;
    setMouseSteer(!mouse.on);
  });
  window.addEventListener('mousemove', e => {
    if (!mouse.on) return;
    const st = Game.settings, inv = st.mInvert ? -1 : 1;
    if (mouse.locked) mouse.v = U.clamp(mouse.v + e.movementX * 0.0025 * st.mSens * inv, -1, 1);
    else mouse.x = e.clientX;
  });
  document.addEventListener('pointerlockchange', () => {
    mouse.locked = document.pointerLockElement === cv;
    if (!mouse.locked && mouse.on && !mouse.quiet && Game.state === 'race' && !Game.paused) pause();
    mouse.quiet = false;
  });
  function lockMouse() {
    try {
      const r = cv.requestPointerLock();
      if (r && r.catch) r.catch(() => { mouse.locked = false; });
    } catch (err) { mouse.locked = false; }
  }
  function unlockMouse() {
    if (document.pointerLockElement) { mouse.quiet = true; document.exitPointerLock(); }
  }
  function setMouseSteer(on, silent) {
    mouse.on = on; mouse.v = 0; mouse.out = 0; mouse.raw = 0; mouse.x = null;
    if (on) lockMouse(); else unlockMouse();
    HUD.mouse(on ? mouseBar() : null);
    if (!silent) {
      HUD.message(on ? 'MOUSE STEERING ON' : 'MOUSE STEERING OFF', on ? 'blue' : '', on ? 'RIGHT CLICK TO TURN OFF' : '', 1.6);
      Audio.ui.tick();
    }
  }
  Game.mouse = mouse;
  function mouseSteer(dt) {
    const st = Game.settings;
    let raw;
    if (mouse.locked) {
      // self-centring pulls the virtual wheel back when the mouse is still
      if (st.mCentre > 0) mouse.v *= Math.exp(-st.mCentre * dt);
      raw = mouse.v;
    } else {
      if (mouse.x == null) return 0;
      raw = U.clamp((mouse.x - W / 2) / (W * 0.4) * st.mSens * (st.mInvert ? -1 : 1), -1, 1);
    }
    mouse.raw = raw;
    const a = Math.abs(raw);
    let o = a <= st.mDead ? 0 : (a - st.mDead) / (1 - st.mDead);
    o = Math.pow(o, CURVES[st.mCurve] || 1) * Math.sign(raw);
    mouse.out = st.mSmooth > 0 ? U.expDamp(mouse.out, o, 1 / st.mSmooth, dt) : o;
    return mouse.out;
  }
  const msBar = { locked: false, raw: 0, out: 0, dead: 0 };
  function mouseBar() { msBar.locked = mouse.locked; msBar.raw = mouse.raw; msBar.out = mouse.out; msBar.dead = Game.settings.mDead; return msBar; }

  // F9: the graphics report (render3d diagnose), on screen and in the console
  function graphicsReport() {
    let el = document.getElementById('gfx-report');
    if (el) { el.remove(); return; }
    const d = R3ok ? R3.diagnose() : { renderer: '2D fallback (WebGL unavailable)' };
    console.log('Slipstream graphics report', d);
    el = document.createElement('div'); el.id = 'gfx-report';
    el.style.cssText = 'position:fixed;left:16px;top:16px;z-index:90;max-width:min(920px,92vw);padding:14px 16px;background:rgba(10,10,14,.94);color:#e8e8ee;font:12px/1.55 Consolas,monospace;white-space:pre-wrap;border-top:3px solid #e10600';
    el.textContent = 'GRAPHICS REPORT (F9 to close; F8 shows where each frame\'s time goes)\n' + Object.entries(d).map(([k, v]) => k + ': ' + v).join('\n');
    document.body.appendChild(el);
  }
  function onKey(code, repeat) {
    if (Game.lost) { if (code === 'Enter' || code === 'Space') Game.lost(); return; } // (the notice that the graphics card reset)
    if (code === 'F9') { graphicsReport(); return; }
    if (code === 'Backslash' && Game.state === 'race' && Game.settings.camAdj) { delete Game.settings.camAdj[camNow]; Game.saveSettings(); return; }
    if (code === 'KeyM') { Game.muted = !Game.muted; Audio.setVolumes({ master: Game.muted ? 0 : Game.settings.master }); return; }
    // watching a replay: Esc goes back, everything else is the viewer's
    if (Game.state === 'replay') {
      if (code === 'Escape' || code === 'Backspace') { exitReplay(); return; }
      F1.Viewer.key(code);
      return;
    }
    // (a multiplayer race's own keys first: js/netplay.js)
    if (Game.net && Game.net.key && Game.state === 'race' && !Game.paused && Game.net.key(code)) return;
    // spectating: the viewer has the keys; Esc pauses as in a race
    if (Game.state === 'race' && !Game.paused && Game.spectate) {
      if (code === 'Escape') { pause(); return; }
      F1.Viewer.key(code);
      return;
    }
    if (Game.state === 'race' && !Game.paused) {
      const race = Game.race, p = race.player;
      if (code === 'Escape' || code === 'KeyP' && !race.sim) { pause(); return; }
      if (code === 'KeyT' && !Game.paused) HUD.toggleTower();
      if (code === 'Backspace') { fbStart(); return; }
      if (code === 'KeyC') {
        const list = R3ok ? CAMS : ['chase', 'fixed'];
        Game.settings.camera = list[(list.indexOf(Game.settings.camera) + 1) % list.length];
        saveSettings();
        if (R3ok) HUD.message('CAMERA  ' + CAM_NAMES[Game.settings.camera], '', '', 1.2);
        return;
      }
      if (code === 'KeyZ') {
        // three zoom steps: near, standard, far
        Game.settings.zoomStep = ((Game.settings.zoomStep == null ? 1 : Game.settings.zoomStep) + 1) % ZOOM_STEPS.length;
        saveSettings();
        HUD.message('CAMERA  ' + ZOOM_STEPS[Game.settings.zoomStep].name, '', '', 1.2);
        return;
      }
      if (code === 'KeyH') { Game.hudOn = !Game.hudOn; document.getElementById('hud').classList.toggle('off', !Game.hudOn); return; }
      // (a simulation race gives the reset to a car that is stuck; the time it cost is the penalty)
      if (code === 'KeyR' && (race.mode !== 'sim' || (p.stuckT || 0) > 1.5) && race.green && !p.finished && !p.inPit && !p.retired) { if (!simAct('recover', p)) race.recover(p); p.stuckT = 0; return; }
      if (race.sim && !p.assist.autoGear && race.green) {
        if (code === 'KeyE' || code === 'ShiftLeft') { if (!simAct('shift', p, 1)) Car.shift(p, 1); }
        if (code === 'KeyQ' || code === 'ControlLeft') { if (!simAct('shift', p, -1)) Car.shift(p, -1); }
      }
      // energy mode: balanced, hotlap (spend it all), charge (harvest for later)
      if (race.sim && code === 'KeyX' && !p.finished && !p.retired) {
        const M = Car.ERS_MODES, m = ((p.ersMode || 0) + 1) % M.length;
        p.ersMode = m; simAct('set', p, ['ersMode'], m);
        HUD.message('ENERGY  ' + M[m].name, '', '', 1.2);
        return;
      }
      if (race.sim && race.mode !== 'tt' && code === 'KeyP') {
        if (Game.pitMenu || p.brain.pit) { Game.pitMenu = false; if (p.brain.pit && p.brain.pit.phase === 'approach') { p.brain.pit = null; simAct('set', p, ['brain', 'pit'], null); HUD.message('PIT STOP CANCELLED', 'yellow'); } }
        else if (!p.inPit && !p.finished) {
          Game.pitMenu = true;
          const adv = race.advice;
          pitText.advice = adv ? 'ENGINEER: <b>' + planText(adv) + '</b>' + (race.mandatory && new Set(p.tyreHist).size < 2 ? '  /  mandatory stop still to serve' : '') : '';
          // (the engineer's call is already chosen; the wet tyres when it rains)
          const call = race.wet > 0.05 ? Race.tyreFor(race, p) : p.plan && p.plan.seq && p.plan.seq[1];
          pitSel = Math.max(0, PIT_TYRES.indexOf(call || (p.compound.id === 'M' ? 'H' : 'M')));
          pitText.hint = Game.mobile() ? 'Tap a tyre. PIT again to cancel.' : Game.usingPad ? 'D-pad left and right, A to pick. Y to cancel.' : `Keys 1 to 5, or arrows and Enter. ${Game.keyName('pit')} to cancel.`;
        }
        pitShow();
        return;
      }
      if (Game.pitMenu && ['Digit1', 'Digit2', 'Digit3', 'Digit4', 'Digit5', 'Numpad1', 'Numpad2', 'Numpad3', 'Numpad4', 'Numpad5'].includes(code)) pickTyre(PIT_TYRES[+code.slice(-1) - 1]);
      if (Game.pitMenu && (code === 'ArrowLeft' || code === 'ArrowRight')) pitMove(code === 'ArrowLeft' ? -1 : 1);
      if (Game.pitMenu && (code === 'Enter' || code === 'NumpadEnter')) pickTyre(PIT_TYRES[pitSel]);
      return;
    }
    if (Game.state === 'loading') {
      return;
    }
    if (Game.state === 'rewind') {
      if (code === 'Escape') fbEnd(false);
      else if (code === 'Enter' || code === 'NumpadEnter' || code === 'Backspace' || code === 'Space') fbEnd(true);
      return;
    }
    if (UIm.UI.cur) UIm.key(code);
  }

  // gamepad (a racing wheel is read separately, in pollWheel)
  let padPrev = [], padAt = null, padWas = false;
  const stick = { dir: null, t: 0 };
  // the arrow key a gamepad's left stick stands for
  const STICK_FAR = 0.6;
  function stickDir(gp) {
    const x = gp.axes[0] || 0, y = gp.axes[1] || 0;
    if (Math.abs(y) > STICK_FAR) return y < 0 ? 'ArrowUp' : 'ArrowDown';
    if (Math.abs(x) > STICK_FAR) return x < 0 ? 'ArrowLeft' : 'ArrowRight';
    return null;
  }
  // which device the prompts are for; those on the screen change with it
  function device(pad) { if (Game.usingPad === pad) return; Game.usingPad = pad; if (F1.Viewer) F1.Viewer.V.pad = pad; if (UIm.prompts) UIm.prompts(); }
  // the pad or wheel being driven with is unplugged: the race waits (a multiplayer race cannot), and the prompts are the keyboard's
  window.addEventListener('gamepaddisconnected', e => {
    const i = e.gamepad ? e.gamepad.index : -1, wheel = Game.inputSrc === 'wheel' && Game.wheelDev && Game.wheelDev.gp && Game.wheelDev.gp.index === i, pad = Game.usingPad && padAt === i;
    if (padAt === i) { padAt = null; padPrev = []; stick.dir = null; }
    if (pad) device(false);
    if ((pad || wheel) && Game.state === 'race' && !Game.paused && !Game.spectate && !Game.net) pause();
  });
  function pollPad() {
    const pads = F1.Wheel ? F1.Wheel.pads() : Array.from(navigator.getGamepads ? navigator.getGamepads() : []).filter(Boolean);
    const wheel = F1.Wheel ? F1.Wheel.find(pads) : null;
    Game.wheelDev = wheel;
    // with a wheel connected, only a real gamepad counts as one (not separate pedals, a shifter or
    // a second interface of the wheel base)
    const all = wheel ? pads.filter(x => x !== wheel.gp && x.mapping === 'standard' && !F1.Wheel.isWheel(x, F1.Wheel.cfgOf())) : pads;
    // (of several, the one in use: the one whose button went down last. Some headsets and drivers show up as a pad too)
    const down = x => x.buttons.some(q => q.value > 0.5), was = all.find(x => x.index === padAt), gp = (was && (down(was) || !all.some(down)) ? was : all.find(down)) || was || all.find(x => x.mapping === 'standard') || all[0];
    if (!gp) { padAt = null; padPrev = []; stick.dir = null; return null; }
    if (gp.index !== padAt) {
      // (one plugged in again wakes with a press that is meant for nothing else)
      padPrev = padWas && padAt == null ? gp.buttons.map(x => x.value) : [];
      padAt = gp.index; padWas = true;
    }
    const b = i => (gp.buttons[i] ? gp.buttons[i].value : 0);
    const pressed = i => b(i) > 0.5 && !(padPrev[i] > 0.5);
    // Settings > Gamepad: deadzone, curve (above 1 is gentler round the centre) and sensitivity
    const S0 = Game.settings, ax = gp.axes[0] || 0, dz = S0.padDead == null ? 0.08 : S0.padDead, mag = Math.abs(ax) > dz ? (Math.abs(ax) - dz) / (1 - dz) : 0;
    const out = { steer: Math.sign(ax) * Math.min(1, Math.pow(mag, S0.padCurve || 1) * (S0.padSens || 1)), thr: b(7), brk: b(6), active: false };
    out.active = Math.abs(out.steer) > 0 || out.thr > 0.05 || out.brk > 0.05;
    // (in the menus a stick that does not quite come to rest is no sign of use)
    if (Game.state === 'race' && !Game.paused ? out.active || down(gp) : down(gp) || Math.max(Math.abs(ax), Math.abs(gp.axes[1] || 0)) > 0.6) device(true);
    Game.padBack = b(8) > 0.5;
    const viewing = Game.state === 'replay' || (Game.state === 'race' && !Game.paused && Game.spectate);
    const asks = document.getElementById('ttlock'); // (the F7 panel's password form, js/r3-tyretune.js: a pad cannot type, B or Start closes it and nothing reaches what is behind)
    // (one still held to steer when a menu opens over the drive does not: it has to move first)
    if (Game.state === 'race' && !Game.paused) {
      stick.dir = stickDir(gp);
      stick.t = Infinity;
    }
    // the left stick moves through menus too, with the usual repeat
    if (!asks && !Game.capture && Game.state !== 'rewind' && (Game.state !== 'race' || Game.paused)) {
      const dir = stickDir(gp), now = performance.now();
      if (dir !== stick.dir) { stick.dir = dir; stick.t = now + 340; if (dir && !viewing) onKey(dir); }
      else if (dir && now > stick.t && !viewing) { stick.t = now + 120; onKey(dir); }
    }
    if (asks) {
      if (pressed(1) || pressed(9)) asks.querySelector('button[type=button]').click();
    } else if (Game.net && Game.net.pad && Game.state === 'race' && !Game.paused && Game.net.pad(pressed, viewing)) { /* js/netplay.js has used it */ } else if (viewing) {
      // replays and spectating: play or pause, change car, skip, leave
      if (pressed(0)) onKey('Space'); if (pressed(1)) onKey('Escape');
      if (pressed(14)) onKey('ArrowLeft'); if (pressed(15)) onKey('ArrowRight');
      if (pressed(12)) onKey('ArrowUp'); if (pressed(13)) onKey('ArrowDown');
      if (pressed(4)) onKey('KeyJ'); if (pressed(5)) onKey('KeyL'); if (pressed(3)) onKey('KeyC');
      if (pressed(9)) onKey('Escape');
    } else if (Game.state === 'race' && !Game.paused) {
      if (pressed(9)) pause();
      if (pressed(5)) onKey('KeyE');
      if (pressed(4)) onKey('KeyQ');
      if (pressed(3)) onKey('KeyP');
      if (pressed(12)) onKey('KeyX'); // d-pad up: energy mode
      if (pressed(8)) onKey('Backspace');
      if (pressed(2)) onKey('KeyR');
      if (pressed(1)) onKey('KeyC');
      if (Game.pitMenu) { if (pressed(14)) onKey('ArrowLeft'); if (pressed(15)) onKey('ArrowRight'); if (pressed(0)) onKey('Enter'); }
      out.drs = b(0) > 0.5;
      rumble(gp);
    } else if (Game.state === 'rewind') {
      if (pressed(0) || pressed(8)) onKey('Enter');
      if (pressed(1)) onKey('Escape');
    } else if (Game.capture) {
      // (Controls > Keyboard waits for a key: a pad has none to give, B or Start calls it off)
      if (pressed(1) || pressed(9)) { const f = Game.capture; Game.capture = null; f('Escape'); }
    } else {
      if (pressed(12)) onKey('ArrowUp'); if (pressed(13)) onKey('ArrowDown');
      if (pressed(14)) onKey('ArrowLeft'); if (pressed(15)) onKey('ArrowRight');
      if (pressed(0)) onKey('Enter'); if (pressed(1) || pressed(9) && Game.paused) onKey('Escape');
      if (pressed(4)) onKey('KeyQ'); if (pressed(5)) onKey('KeyE'); // bumpers: menu tabs
      // the rest are what the screen says they are (js/ui.js, a screen's pad)
      if (pressed(2)) onKey('PadX'); if (pressed(3)) onKey('PadY'); if (pressed(8)) onKey('PadView'); if (pressed(9) && !Game.paused) onKey('PadStart');
    }
    padPrev = gp.buttons.map(x => x.value);
    return out;
  }

  // Controller feedback from the physics: the low-frequency motor carries kerb strikes,
  // the plank bottoming out and impacts; the high-frequency motor carries tyres locking or
  // spinning past their peak, which is how a pad tells you the grip has gone.
  let rumbleT = 0;
  function rumble(gp) {
    const act = gp.vibrationActuator;
    const p = Game.race && Game.race.player;
    if (!act || !act.playEffect || !p) return;
    const now = performance.now();
    if (now - rumbleT < 60) return;
    rumbleT = now;
    const W = p.wheels, v = Math.min(1, p.speed / 60);
    const kerb = p.onKerb ? 0.25 + 0.35 * v : 0;
    const strong = Math.min(1, Math.max(kerb, (p.bottoming || 0) * 0.8, cam.shake * 0.8, p.surfMask & 0b11000 ? 0.3 * v : 0));
    const slip = Math.max(...W.map(w => Math.max(w.lock, w.spin)), Math.max(...W.map(w => w.slide)) * 0.6);
    const weak = Math.min(1, slip * 0.8 + (p.shiftT > 0 ? 0.25 : 0));
    if (strong < 0.02 && weak < 0.02) return;
    act.playEffect('dual-rumble', { duration: 90, strongMagnitude: strong, weakMagnitude: weak }).catch(() => {});
  }

  // Racing wheel: the steering is the wheel's real angle (through the soft lock and the F1-style
  // settings in js/wheel.js) and goes to the car as a direct front-wheel angle, so the car turns
  // exactly as far as the wheel does, with no speed-dependent limit. The pedals only count once
  // calibrated. Mapped buttons drive the race and the menus.
  let wheelHint = 0, wheelLast = null;
  Game.inputSrc = 'keys';
  function pollWheel(dt) {
    const dev = Game.wheelDev;
    if (!dev) { if (F1.Wheel) F1.Wheel.ffbStop(); return null; }
    const Wh = F1.Wheel, r = Wh.read(dev);
    // the wheel's own calibration screens read it themselves
    const cur = UIm.UI.cur;
    if (cur && cur.wheelOwn) return r;
    if (Game.state === 'race' && !Game.paused) {
      if (Wh.pressed(dev, 'pause')) pause();
      if (Wh.pressed(dev, 'gearUp')) onKey('KeyE');
      if (Wh.pressed(dev, 'gearDown')) onKey('KeyQ');
      if (Wh.pressed(dev, 'pit')) onKey('KeyP');
      if (Wh.pressed(dev, 'ersMode')) onKey('KeyX');
      if (Wh.pressed(dev, 'message')) onKey('KeyB');
      if (Game.pitMenu || Game.net && (Game.spectate || Game.net.list && Game.net.list())) { if (Wh.pressed(dev, 'menuLeft')) onKey('ArrowLeft'); if (Wh.pressed(dev, 'menuRight')) onKey('ArrowRight'); if (Wh.pressed(dev, 'menuOk')) onKey('Enter'); }
      if (Wh.pressed(dev, 'camera')) onKey('KeyC');
      if (Wh.pressed(dev, 'reset')) onKey('KeyR');
      r.drs = Wh.held(dev, 'overtake');
      Wh.ffbUpdate(dev, Game.race && !Game.spectate ? Game.race.player : null, dt, r);
      if (!r.pedals && Game.race && Game.race.time > 1 && performance.now() - wheelHint > 20000) {
        wheelHint = performance.now();
        HUD.message('WHEEL DETECTED', 'blue', 'CALIBRATE IT IN SETTINGS > WHEEL TO USE THE PEDALS', 4);
      }
    } else {
      Wh.ffbStop();
      const asks = document.getElementById('ttlock'); // (the F7 panel's password form, as for a pad: back or pause closes it and nothing reaches what is behind)
      if (asks) { if (Wh.pressed(dev, 'menuBack') || Wh.pressed(dev, 'pause')) asks.querySelector('button[type=button]').click(); return r; }
      for (const [a, k] of [['menuUp', 'ArrowUp'], ['menuDown', 'ArrowDown'], ['menuLeft', 'ArrowLeft'], ['menuRight', 'ArrowRight'], ['menuOk', 'Enter'], ['menuBack', 'Escape']]) if (Wh.pressed(dev, a)) onKey(k);
      if (Wh.pressed(dev, 'pause') && Game.paused) onKey('Escape');
    }
    return r;
  }

  const keySt = { lin: 0, out: 0, src: '' };
  function applyInput(p, dt, pad, wh) {
    const arcade = Game.race.mode === 'arcade';
    // A wheel steers the car directly while it is the device in use. The last device touched
    // drives, as in the F1 games: turning the wheel (a couple of degrees) or pressing a pedal
    // hands control to the wheel; a steering, throttle or brake key, a gamepad stick or mouse
    // steering hands it back to the keyboard. Unplugging the wheel lets go of it too.
    if (wh) {
      const keyUse = ['KeyA', 'KeyD', 'ArrowLeft', 'ArrowRight', 'KeyW', 'KeyS', 'ArrowUp', 'ArrowDown'].some(k => keys.has(k)) || (pad && pad.active) || mouse.on;
      const moved = wheelLast != null && Math.abs(wh.deg - wheelLast) > 2.5;
      if (wheelLast == null || keyUse) wheelLast = wh.deg;
      if (keyUse && Game.inputSrc !== 'keys') { Game.inputSrc = 'keys'; HUD.message('KEYBOARD CONTROL', '', '', 1.2); }
      else if (!keyUse && (moved || (wh.pedals && (wh.thr > 0.08 || wh.brk > 0.08))) && Game.inputSrc !== 'wheel') { Game.inputSrc = 'wheel'; HUD.message('WHEEL CONTROL', 'blue', '', 1.2); }
      if (Game.inputSrc === 'wheel') wheelLast = wh.deg;
      if (Game.inputSrc !== 'wheel') wh = null;
    } else wheelLast = null;
    if (wh) {
      p.ctl.steerDirect = p.ctl.wheelSteer = wh.steer * p.spec.lockF; p.ctl.wheelDeg = wh.deg; p.ctl.wheelLock = wh.lock;
      p.ctl.byWheel = true;
      const thrK = keys.has('KeyW') || keys.has('ArrowUp'), brkK = keys.has('KeyS') || keys.has('ArrowDown');
      inp.steer = wh.steer;
      inp.thr = Math.max(wh.pedals ? wh.thr : 0, thrK ? 1 : 0, pad && pad.active ? pad.thr : 0);
      inp.brk = Math.max(wh.pedals ? wh.brk : 0, brkK ? keyBrakeAt(p) : 0, pad && pad.active ? pad.brk : 0);
      p.ctl.steer = inp.steer; p.ctl.throttle = inp.thr; p.ctl.brake = inp.brk;
      p.ctl.drs = keys.has('Space') || wh.drs || (pad && pad.drs) || false;
      p.ctl.clutch = wh.clu || 0;
      return;
    }
    if (p.ctl.byWheel) { p.ctl.steerDirect = p.ctl.wheelSteer = p.ctl.wheelDeg = null; p.ctl.byWheel = false; }
    let st = (keys.has('KeyD') || keys.has('ArrowRight') ? 1 : 0) - (keys.has('KeyA') || keys.has('ArrowLeft') ? 1 : 0);
    const thrK = keys.has('KeyW') || keys.has('ArrowUp'), brkK = keys.has('KeyS') || keys.has('ArrowDown');
    const ms = mouse.on ? mouseSteer(dt) : null;
    // (which device steered last step: the key filter starts from wherever another device left the steering)
    const src = pad && pad.active ? 'pad' : 'other';
    if (pad && pad.active) {
      // the stick through a short smoother (js/car.js padSteer; Settings > Gamepad > Stick smoothing)
      inp.steer = F1.Car.padSteer(inp.steer, pad.steer, dt, Game.settings.padSmooth == null ? 1 : Game.settings.padSmooth);
      inp.thr = pad.thr; inp.brk = pad.brk;
    } else if (Game.mobile() && useTilt() && Game.tiltSteer() !== null) {
      inp.steer = U.approach(inp.steer, Game.tiltSteer(), 12 * dt);
      inp.thr = U.approach(inp.thr, touch.thr ? 1 : 0, (touch.thr ? 6 : 12) * dt);
      inp.brk = U.approach(inp.brk, touch.brk ? 1 : 0, (touch.brk ? 7 : 14) * dt);
    } else if (Game.mobile() && (touch.sid != null || touch.thr || touch.brk || Math.abs(inp.steer) > 0.001 && st === 0 && !mouse.on)) {
      // the steering pad is analogue: follow it quickly, ease back to centre when let go
      inp.steer = U.approach(inp.steer, touch.steer, (touch.sid == null ? 7 : 10) * dt);
      inp.thr = U.approach(inp.thr, touch.thr ? 1 : 0, (touch.thr ? 6 : 12) * dt);
      inp.brk = U.approach(inp.brk, touch.brk ? 1 : 0, (touch.brk ? 7 : 14) * dt);
    } else {
      // keys through the S-curve ramp, quicker in slow corners (js/car.js keySteer; Settings > Controls >
      // Key steering speed); it carries on from wherever the mouse, a stick or touch left the steering
      if (keySt.src !== 'keys' || Math.abs(keySt.out - inp.steer) > 1e-9) { keySt.lin = keySt.out = inp.steer; }
      inp.steer = F1.Car.keySteer(keySt, st, p.speed, dt, (Game.settings.keySpeed || 1) * (arcade ? 1.1 : 1));
      keySt.src = 'keys';
      inp.thr = U.approach(inp.thr, thrK ? 1 : 0, (thrK ? 6 : 12) * dt);
      // (with ABS off the held key lets the pedal off as the car slows, as a driver does: js/car.js keyBrake;
      // Settings > Controls > Brake key)
      const kb = brkK ? keyBrakeAt(p) : 0;
      inp.brk = U.approach(inp.brk, kb, (kb >= inp.brk ? 7 : 14) * dt);
      // the mouse steers unless A / D are held
      if (ms != null && st === 0) { inp.steer = ms; keySt.src = 'mouse'; }
    }
    if (src === 'pad') keySt.src = 'pad';
    p.ctl.steer = inp.steer; p.ctl.throttle = inp.thr; p.ctl.brake = inp.brk;
    p.ctl.drs = keys.has('Space') || (pad && pad.drs) || touch.drs || false;
    p.ctl.clutch = 0;
    // analogue steering (mouse, stick, touch, tilt): the driver can hold the front at its limit,
    // so the steering assist lets the tyres reach their peak (see steerLimit in js/car.js)
    p.ctl.analog = !!((pad && pad.active) || (ms != null && st === 0) || (Game.mobile() && st === 0));
  }

  // ---------- camera ----------
  const CAMS = ['chase', 'far', 'tcam', 'cockpit', 'helmet', 'tv'];
  const CAM_NAMES = { chase: 'CHASE', far: 'FAR CHASE', tcam: 'T-CAM', cockpit: 'COCKPIT', helmet: 'HELMET', tv: 'TV', fixed: 'FIXED' };
  Game.CAMS = CAMS; Game.CAM_NAMES = CAM_NAMES;
  if (Game.raceDefaults.damage === true) Game.raceDefaults.damage = 'full'; // the old ON becomes the full model
  if (!CAMS.includes(Game.settings.camera)) Game.settings.camera = 'chase';
  const ZOOM_STEPS = [{ name: 'NEAR', k: 1.35 }, { name: 'STANDARD', k: 1 }, { name: 'FAR', k: 0.66 }];
  const cam = { x: 0, y: 0, angle: -Math.PI / 2, zoom: 8, shake: 0, mode: 'chase' };
  function updateCamera(dt, target, mode) {
    const sp = target.speed;
    const step = ZOOM_STEPS[Game.settings.zoomStep == null ? 1 : Game.settings.zoomStep] || ZOOM_STEPS[1];
    const base = H / 1080 * 10 * Game.settings.zoom * (mode === 'tv' ? 1 : step.k);
    const z = base * U.lerp(1, 0.56, U.smooth(Math.min(1, sp / 85)));
    cam.zoom = U.expDamp(cam.zoom, z, 1.6, dt);
    const look = 6 + sp * 0.26;
    const hx = Math.cos(target.h), hy = Math.sin(target.h);
    const tx = target.x + hx * look, ty = target.y + hy * look;
    const k = mode === 'tv' ? 2.2 : 9;
    cam.x = U.expDamp(cam.x, tx, k, dt); cam.y = U.expDamp(cam.y, ty, k, dt);
    if (mode === 'chase') {
      const want = target.h + Math.PI / 2;
      cam.angle += U.wrapAngle(want - cam.angle) * Math.min(1, dt * 4.5);
    } else cam.angle += U.wrapAngle(0 - cam.angle) * Math.min(1, dt * 3);
    cam.shake = Math.max(0, cam.shake - dt * 3);
  }

  function camMatrix() {
    const ax = W / 2, ay = cam.mode === 'chase' ? H * 0.57 : H / 2;
    const shk = Game.settings.shake === false ? 0 : cam.shake, sx = (Math.random() - 0.5) * shk * 10, sy = (Math.random() - 0.5) * shk * 10;
    const c = Math.cos(-cam.angle), s = Math.sin(-cam.angle), z = cam.zoom;
    // screen = A + R * z * (world - cam)
    const a = c * z, b = s * z, cc = -s * z, d = c * z;
    const e = ax + sx - (a * cam.x + cc * cam.y), f = ay + sy - (b * cam.x + d * cam.y);
    return { a, b, c: cc, d, e, f };
  }

  function viewBox(m) {
    const det = m.a * m.d - m.b * m.c;
    const inv = (sx, sy) => { const x = sx - m.e, y = sy - m.f; return [(m.d * x - m.c * y) / det, (-m.b * x + m.a * y) / det]; };
    const pts = [inv(0, 0), inv(W, 0), inv(0, H), inv(W, H)];
    const xs = pts.map(p => p[0]), ys = pts.map(p => p[1]);
    return { x0: Math.min(...xs) - 10, y0: Math.min(...ys) - 10, x1: Math.max(...xs) + 10, y1: Math.max(...ys) + 10 };
  }

  // ---------- effects ----------
  const FX = { parts: [], skid: new Float32Array(9000 * 5), skidN: 0, skidHead: 0, debris: [] };
  function addSkid(x1, y1, x2, y2, kind) {
    // the ring holds up to 9000 marks; the skid budget (advanced graphics) uses the first part
    const cap = Math.min(9000, Game.settings.gfx.skids | 0);
    if (cap <= 0) return;
    if (FX.skidHead >= cap) FX.skidHead = 0;
    const k = FX.skidHead * 5;
    FX.skid[k] = x1; FX.skid[k + 1] = y1; FX.skid[k + 2] = x2; FX.skid[k + 3] = y2; FX.skid[k + 4] = kind;
    FX.skidHead = (FX.skidHead + 1) % cap; FX.skidN = Math.min(cap, FX.skidN + 1); FX.cap = cap; // (the renderer walks the ring with the same size)
  }
  let fxZ = 0; // ground height for the particles being spawned (the 3D view sits them on the road)
  const NOPUFF = {};
  function puff(x, y, vx, vy, r0, r1, life, col, a) {
    if (FX.parts.length >= Game.settings.gfx.particles) return NOPUFF; // (written to, never drawn)
    const p = { x, y, z: fxZ, vx, vy, r0, r1, life, t: 0, col, a, kind: 0 }; FX.parts.push(p); return p;
  }
  function spark(x, y, vx, vy) {
    if (FX.parts.length >= Game.settings.gfx.particles) return;
    FX.parts.push({ x, y, z: fxZ, vx, vy, life: 0.22 + Math.random() * 0.2, t: 0, kind: 1 });
  }
  // Spray on a wet track: the rear tyres throw a plume up behind the car that grows with
  // speed and with the water on the road, and a fine mist hangs on in the car's wake. Only
  // for the nearer cars, and limited by the particle budget, so the cost stays fixed.
  function spray(c, dt, wet) {
    if (wet < 0.08 || c.speed < 12 || c.inPit) return;
    fxZ = c.zRoad || 0;
    const k = Math.min(1, (wet - 0.08) * 1.4) * Math.min(1, (c.speed - 12) / 55);
    const ch = Math.cos(c.h), sh = Math.sin(c.h);
    // (up: how far a puff rises over its life, js/render3d.js updateFx: the plume off a rear tyre
    // stands to the rear wing's height within a car length, the mist behind to some 5 m, as in photos
    // of wet races; the plume puffs are many and small so it reads as a dense fan, not a few balls)
    for (const side of [-1, 1]) {
      if (Math.random() < dt * 52 * k) {
        const x = c.x - ch * 2.3 - sh * side * 0.78, y = c.y - sh * 2.3 + ch * side * 0.78;
        puff(x, y, c.vx * 0.55 + (Math.random() - 0.5) * 2.5, c.vy * 0.55 + (Math.random() - 0.5) * 2.5, 0.55, 2.8 + Math.random() * 1.6, 0.6 + Math.random() * 0.4, '214,220,226', 0.6 * k + 0.1).up = 1.6;
      }
    }
    // (judge round 2: the cars ahead threw no plume to speak of, where in F1 25's rain they vanish into
    // it: the rear tyres' fan and the mist behind larger, denser and longer lived)
    if (Math.random() < dt * 16 * k) {
      const x = c.x - ch * 5, y = c.y - sh * 5;
      puff(x, y, c.vx * 0.35, c.vy * 0.35, 2.4, 8 + Math.random() * 4, 2 + Math.random() * 1, '200,206,212', 0.22 * k + 0.03).up = 3.2;
    }
  }
  function carEffects(c, dt) {
    fxZ = c.zRoad || 0;
    // (near the camera that draws the picture: the 3D one when there is one)
    const cx = R3ok && R3.camera ? R3.camera.position.x : cam.x, cy = R3ok && R3.camera ? R3.camera.position.z : cam.y;
    const dCam = Math.hypot(c.x - cx, c.y - cy), near = dCam < 260, D3 = R3ok ? F1.R3Dirt : null;
    if (!near) { if (D3) D3.gone(c); else { const W = c.wheels; for (let k = 0; k < W.length; k++) W[k].lmx = null; } return; }
    // (marks, thrown stones and grass, the dust on the car, js/r3-dirt.js; the flat view draws plain lines, below)
    if (D3) D3.car(c, dt, dCam, Game.race ? (c.wetness != null ? c.wetness : Game.race.wet) || 0 : 0);
    if (Game.race && Game.race.wet) spray(c, dt, c.wetness != null ? c.wetness : Game.race.wet); // (the water where the car is: less on a drying line)
    const SURF = F1.SURF;
    for (const w of c.wheels) {
      const hard = w.lock > 0.35 || w.spin > 0.35 || w.slide > 0.9;
      const dirt = w.surf === SURF.GRASS || w.surf === SURF.GRAVEL;
      const mark = (hard && !dirt) || (dirt && c.speed > 6);
      if (D3) { /* its own marks */ } else if (mark && w.lmx != null) {
        const dx = w.wx - w.lmx, dy = w.wy - w.lmy;
        // (a jump of more than 3 m, a car put back on the road, a flashback, a long frame, starts a
        // new mark: drawn, the one segment from the old spot ran hundreds of metres in a straight line,
        // and in a hilly town hung over the street below)
        if (dx * dx + dy * dy > 9) { w.lmx = w.wx; w.lmy = w.wy; }
        else if (dx * dx + dy * dy > 0.5) { addSkid(w.lmx, w.lmy, w.wx, w.wy, dirt ? (w.surf === SURF.GRAVEL ? 2 : 1) : 0); w.lmx = w.wx; w.lmy = w.wy; }
      } else if (mark) { w.lmx = w.wx; w.lmy = w.wy; } else w.lmx = null;
      if (hard && !dirt && Math.random() < dt * 40) puff(w.wx, w.wy, c.vx * 0.15, c.vy * 0.15, 0.6, 3.6 + Math.random() * 2, 1.1 + Math.random() * 0.6, '246,247,249', 0.28);
      if (dirt && c.speed > 8 && Math.random() < dt * (w === c.wheels[0] || w === c.wheels[1] ? 14 : 45)) {
        // (low and pale, trailing behind the wheels, the rear ones most: about 2 m high where it thins out)
        const g = w.surf === SURF.GRAVEL, ch = Math.cos(c.h) * 0.3, sh = Math.sin(c.h) * 0.3;
        // (the air out from under the floor carries it along between the rear wheels too: from the wheels alone the tyres stood
        // in a haze and the shadow between them bare and black, as if laid over the dust)
        const o = w === c.wheels[2] ? c.wheels[3] : w === c.wheels[3] ? c.wheels[2] : null, m = o && Math.random() < 0.6 ? Math.random() * 0.5 : 0, px = m ? w.wx + (o.wx - w.wx) * m - ch * 3 : w.wx - ch, py = m ? w.wy + (o.wy - w.wy) * m - sh * 3 : w.wy - sh;
        puff(px, py, c.vx * 0.2 + (Math.random() - 0.5) * 2.4, c.vy * 0.2 + (Math.random() - 0.5) * 2.4, 0.45, 1.3 + Math.random() * 0.8, 0.8 + Math.random() * 0.5, g ? '205,198,185' : '132,130,104', g ? 0.62 : 0.24).dirt = true;
      }
    }
    // damage: a blown or cooking engine smokes, a corner with no wheel drags sparks along the road
    if (c.dm) {
      const dm = c.dm, rx = c.x - Math.cos(c.h) * 2.0, ry = c.y - Math.sin(c.h) * 2.0;
      // a thin grey trail, thicker while the car still moves (no pall hiding the car)
      if (dm.failed === 'ENGINE' && Math.random() < dt * (c.speed > 5 ? 12 : 4)) puff(rx, ry, c.vx * 0.4, c.vy * 0.4, 0.4, 2.2 + Math.random(), 1.6, '120,121,125', 0.16);
      else if (dm.engT > 128 && Math.random() < dt * 5) puff(rx, ry, c.vx * 0.5, c.vy * 0.5, 0.25, 1.4, 0.9, '160,160,165', 0.08);
      for (let k = 0; k < 4; k++) if (dm.wheelOff[k] && c.speed > 4) {
        const w = c.wheels[k];
        for (let q = 0; q < 2; q++) if (Math.random() < dt * 40) spark(w.wx, w.wy, c.vx * 0.7 + (Math.random() - 0.5) * 6, c.vy * 0.7 + (Math.random() - 0.5) * 6);
      }
    }
    // plank sparks over kerbs and bumps at speed
    if (c.speed > 55 && (c.onKerb || Math.random() < dt * 0.6) && Math.random() < dt * (c.onKerb ? 30 : 6)) {
      const bx = c.x - Math.cos(c.h) * 1.2, by = c.y - Math.sin(c.h) * 1.2;
      for (let k = 0; k < 3; k++) spark(bx, by, -c.vx * 0.1 + (Math.random() - 0.5) * 6 + c.vx * 0.85, -c.vy * 0.1 + (Math.random() - 0.5) * 6 + c.vy * 0.85);
    }
  }
  function impactFx(f) {
    fxZ = f.car && f.car.zRoad || 0;
    const n = Math.min(24, 4 + f.power);
    for (let k = 0; k < n; k++) spark(f.x, f.y, (Math.random() - 0.5) * 30 + (f.car ? f.car.vx * 0.6 : 0), (Math.random() - 0.5) * 30 + (f.car ? f.car.vy * 0.6 : 0));
    if (f.power > 9) {
      for (let k = 0; k < 6; k++) FX.debris.push({ x: f.x, y: f.y, z: fxZ, vx: (Math.random() - 0.5) * 16 + (f.car ? f.car.vx * 0.5 : 0), vy: (Math.random() - 0.5) * 16 + (f.car ? f.car.vy * 0.5 : 0), a: Math.random() * 6, s: 0.2 + Math.random() * 0.35, t: 0 });
      const dcap = Game.settings.gfx.debris * 5;
      if (FX.debris.length > dcap) FX.debris.splice(0, FX.debris.length - dcap);
      puff(f.x, f.y, 0, 0, 1, 6, 1.4, '170,170,170', 0.3);
    }
  }
  function stepFx(dt) {
    const P = FX.parts;
    if (R3ok && F1.R3Dirt) F1.R3Dirt.step(dt);
    for (let i = P.length - 1; i >= 0; i--) {
      const p = P[i];
      p.t += dt;
      if (p.t >= p.life) { P[i] = P[P.length - 1]; P.pop(); continue; }
      p.x += p.vx * dt; p.y += p.vy * dt;
      const damp = p.kind ? 2.5 : 1.6;
      p.vx *= 1 - Math.min(1, damp * dt); p.vy *= 1 - Math.min(1, damp * dt);
    }
    for (const d of FX.debris) {
      if (d.t > 4) continue;
      d.t += dt; d.x += d.vx * dt; d.y += d.vy * dt; d.vx *= 1 - Math.min(1, 3 * dt); d.vy *= 1 - Math.min(1, 3 * dt); d.a += dt * Math.hypot(d.vx, d.vy) * 0.3;
    }
  }
  function drawFx(view) {
    // skid marks
    const S = FX.skid;
    const paths = [new Path2D(), new Path2D(), new Path2D()];
    for (let n = 0; n < FX.skidN; n++) {
      const k = n * 5;
      const x = S[k], y = S[k + 1];
      if (x < view.x0 || x > view.x1 || y < view.y0 || y > view.y1) continue;
      const p = paths[S[k + 4]];
      p.moveTo(x, y); p.lineTo(S[k + 2], S[k + 3]);
    }
    ctx.lineCap = 'round';
    ctx.lineWidth = 0.3; ctx.strokeStyle = 'rgba(14,14,16,0.42)'; ctx.stroke(paths[0]);
    ctx.lineWidth = 0.35; ctx.strokeStyle = 'rgba(60,72,30,0.45)'; ctx.stroke(paths[1]);
    ctx.lineWidth = 0.4; ctx.strokeStyle = 'rgba(150,128,88,0.55)'; ctx.stroke(paths[2]);
    ctx.fillStyle = '#1b1c20';
    for (const d of FX.debris) {
      if (d.x < view.x0 || d.x > view.x1 || d.y < view.y0 || d.y > view.y1) continue;
      ctx.save(); ctx.translate(d.x, d.y); ctx.rotate(d.a); ctx.fillRect(-d.s, -d.s * 0.6, d.s * 2, d.s * 1.2); ctx.restore();
    }
  }
  function drawParticles() {
    for (const p of FX.parts) {
      const f = p.t / p.life;
      if (p.kind === 0) {
        ctx.fillStyle = `rgba(${p.col},${(p.a * (1 - f)).toFixed(3)})`;
        ctx.beginPath(); ctx.arc(p.x, p.y, U.lerp(p.r0, p.r1, Math.sqrt(f)), 0, 6.283); ctx.fill();
      }
    }
    ctx.lineCap = 'round';
    for (const p of FX.parts) {
      if (p.kind !== 1) continue;
      const f = p.t / p.life;
      ctx.strokeStyle = `rgba(255,${Math.round(220 - f * 120)},${Math.round(120 - f * 100)},${(1 - f).toFixed(2)})`;
      ctx.lineWidth = 0.12;
      ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.lineTo(p.x - p.vx * 0.03, p.y - p.vy * 0.03); ctx.stroke();
    }
  }

  // ---------- rendering ----------
  function drawGantry(tr, race) {
    const [x1, y1] = Tracks.pointAt(tr, 4, -(tr.barr[0][0]));
    const [x2, y2] = Tracks.pointAt(tr, 4, tr.barr[1][0]);
    ctx.save();
    ctx.lineCap = 'butt';
    ctx.strokeStyle = 'rgba(0,0,0,0.3)'; ctx.lineWidth = 1.6;
    ctx.beginPath(); ctx.moveTo(x1 + 1.2, y1 + 1.8); ctx.lineTo(x2 + 1.2, y2 + 1.8); ctx.stroke();
    ctx.strokeStyle = '#2a2d33'; ctx.lineWidth = 1.2;
    ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke();
    // light units over the centre of the track
    const ang = Math.atan2(y2 - y1, x2 - x1);
    const [cx, cy] = Tracks.pointAt(tr, 4, 0);
    ctx.translate(cx, cy); ctx.rotate(ang);
    for (let k = 0; k < 5; k++) {
      const on = race && (race.phase === 'lights' || race.phase === 'grid') && k < race.lightsOn;
      ctx.fillStyle = '#111317'; ctx.fillRect(-3.2 + k * 1.3, -0.75, 1.1, 1.5);
      ctx.fillStyle = on ? '#ff2a1f' : '#3a1210';
      ctx.fillRect(-3.0 + k * 1.3, -0.45, 0.7, 0.9);
    }
    ctx.restore();
  }

  function ghostPose(race) {
    // (at the moment the cars are drawn at, between two steps: at the last step's own time it jerked to and fro beside the player's)
    return race.mode === 'tt' ? Race.ghostNow(race, race.time + scAhead) : null;
  }

  // (the overlay is cleared only when something was drawn on it: clearing a full-screen canvas
  // every frame, with nothing on it, still marks it changed and has it composited again)
  let overlayInk = true, heldT = 0, heldNote = false;
  // the 2D canvas over the 3D picture (name tags, the loading scene's grade): cleared once its ink is stale
  function clearOverlay() {
    ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
    if (overlayInk) { ctx.clearRect(0, 0, W, H); overlayInk = false; }
  }
  function render3d(race, dt, mode) {
    clearOverlay();
    if (!Game.world || !race) return;
    const p = race.player;
    let assist = null;
    if (p && mode !== 'view') {
      const lineMode = race.mode === 'arcade' ? Game.raceDefaults.lineArcade : Game.raceDefaults.lineSim;
      if (!race.assistProf) {
        const handling = race.handling === 'arcade' || race.mode === 'arcade' ? 'arcade' : 'sim';
        race.assistProf = guideProfile(race, p, handling);
      }
      if (!race.cornerMarks) race.cornerMarks = F1.Raceline.cornerMarks(race.track, race.track.line, race.assistProf);
      assist = { tr: race.track, car: p, mode: lineMode, prof: race.assistProf, marks: race.cornerMarks };
    }
    const vw = mode === 'view' ? F1.Viewer.view(race) : null;
    // in a replay, a car not yet damaged at this moment is drawn clean (js/replay.js)
    const RP = Game.state === 'replay' && Game.replay;
    if (vw && RP) vw.focus = RP.view(vw.focus);
    const camMode = vw ? vw.mode : Game.settings.camera;
    camKeys(camMode, dt);
    const focus = vw ? vw.focus : p;
    const step = ZOOM_STEPS[Game.settings.zoomStep == null ? 1 : Game.settings.zoomStep] || ZOOM_STEPS[1];
    // (crashes kept and played back in a flashback, js/r3-damage.js: the race clock while racing,
    // and the moment on show while rewinding)
    if (F1.R3D) { F1.R3D.clock = Game.state === 'race' || Game.state === 'rewind' ? race.time : null; F1.R3D.rewindT = Game.state === 'rewind' && fb.P ? fb.P.T : null; }
    const tR3 = F1.Perf ? F1.Perf.t0() : 0;
    R3.render({
      cars: RP ? RP.cars() : race.cars, focus, mode: camMode, halo: Game.settings.halo, dt: Game.paused && !Game.net ? 0 : dt, zoomK: step.k * Game.settings.zoom, shake: Game.settings.shake === false ? 0 : cam.shake, fx: FX,
      assist: camMode === 'tv' ? null : assist, ghost: vw ? null : ghostPose(race),
      lightsOn: Game.state === 'replay' ? race.lightsOn : race.phase === 'lights' || race.phase === 'grid' ? race.lightsOn : 0,
      weather: race, sc: race.sc, scAhead, free: vw && vw.free, snap: vw && vw.snap,
    });
    if (F1.Perf) F1.Perf.r3(tR3);
    // (shaders being built: the last picture stays for up to half a minute, and the screen says so)
    if (R3.building && F1.Hints) {
      heldT = R3.building() ? heldT + dt : 0;
      if (heldT > 0.5 !== heldNote) { heldNote = heldT > 0.5; F1.Hints.busy(heldNote ? 'Preparing the light for this hour. The race waits' : null); }
    }
    if (vw) F1.Viewer.afterRender();
    // name tags over the other cars
    if (Game.settings.tags && p && !(vw && F1.Viewer.V.overlay === false)) {
      ctx.font = '700 11px Titillium Web, Segoe UI, sans-serif';
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      const me = vw ? vw.focus : p;
      // nearest first, and no tag on top of another: at a start they would stack into a bar
      TAGS.length = 0;
      // (a person in a multiplayer race is seen from much further away, and an AI driver's tag gives way)
      const net = race.net;
      for (const c of race.cars) { if (c === me) continue; const d = Math.hypot(c.x - me.x, c.y - me.y), man = !!net && net.man(c); if (d <= (man ? MAN_FAR : 140)) TAGS.push({ c, d, man }); }
      TAGS.sort((u, v) => v.man - u.man || u.d - v.d);
      PLACED.length = 0; let ai = 0;
      for (const { c, d, man } of TAGS) {
        if (!man && ai >= 5) break;
        // (close behind a person: the tag right on top of the car's halo, not in the road ahead)
        const near = man && close(c, d), q = R3.project(c.x, c.y, near ? 1.05 : 1.7, c.zRoad);
        if (!q) continue;
        if (man) { overlayInk = true; manTag(c, q.x, near ? q.y + 6 : q.y, d, near); continue; }
        let clash = false;
        for (let k = 0; k < PLACED.length && !clash; k += 2) clash = Math.abs(PLACED[k] - q.x) < 42 && Math.abs(PLACED[k + 1] - q.y) < 16;
        if (clash) continue;
        PLACED.push(q.x, q.y); ai++;
        overlayInk = true;
        const a = U.clamp((140 - d) / 40, 0, 1) * 0.9;
        ctx.globalAlpha = a;
        ctx.fillStyle = 'rgba(8,10,13,0.82)'; ctx.fillRect(q.x - 20, q.y - 22, 40, 15);
        ctx.fillStyle = c.team.base === '#121417' ? c.team.accent : c.team.base; ctx.fillRect(q.x - 20, q.y - 22, 3, 15);
        ctx.fillStyle = '#f4f6f8'; ctx.fillText(c.driver.code, q.x + 1.5, q.y - 14.5);
        if (Game.net && Game.net.tag) Game.net.tag(ctx, c, q.x, q.y - 22);
        ctx.globalAlpha = 1;
      }
    }
  }

  const TAGS = [], PLACED = [];
  // how a car's driver is called in a message: a person by name, an AI driver by the three letters
  const nameOf = (race, c) => (race.net ? race.net.label(c) : c.driver.code), whoOf = (race, c) => (race.net && race.net.man(c) ? c.driver.last : '');
  // The tag of a person (multiplayer): the name on white, a small head and shoulders before it, the team's colour at the
  // edge. Two of them never cover each other, the further one moves up
  const manCol = c => (c.team.base === '#eef2f7' ? c.team.accent : c.team.base);
  const MAN_FAR = 700, MAN_NEAR = 15, NEAR = new WeakSet();
  const close = (c, d) => { if (d < (NEAR.has(c) ? MAN_NEAR + 3 : MAN_NEAR)) { NEAR.add(c); return true; } NEAR.delete(c); return false; };
  function manTag(c, x, y, d, near) {
    // (no larger than an AI driver's tag there: the three letters)
    // (never beneath the board, the lap time or a message; not at all when there is no room by its car)
    if (near) {
      const p = HUD.aside(x - 20, y - 22, 40, 15, 120); if (!p) return; x = p[0] + 20; y = p[1] + 22;
      PLACED.push(x, y); ctx.globalAlpha = 0.96; ctx.fillStyle = '#f4f6f8'; ctx.fillRect(x - 20, y - 22, 40, 15);
      ctx.fillStyle = manCol(c); ctx.fillRect(x - 20, y - 22, 4, 15); ctx.fillStyle = '#14161b'; ctx.fillText(c.driver.code, x + 2, y - 14.5);
      if (Game.net && Game.net.tag) Game.net.tag(ctx, c, x, y - 22);
      ctx.globalAlpha = 1; return;
    }
    const name = c.driver.last, w = Math.ceil(ctx.measureText(name).width) + 27;
    for (let k = 0, on = true; on && k < 8; k++) { on = false; for (let j = 0; j < PLACED.length; j += 2) if (Math.abs(PLACED[j] - x) < w / 2 + 21 && Math.abs(PLACED[j + 1] - y) < 19) { on = true; y = PLACED[j + 1] - 20; } }
    const p = HUD.aside(x - w / 2, y - 22, w, 22, 120), by = p && p[0] !== x - w / 2; if (!p) return; x = p[0] + w / 2; y = p[1] + 22;
    for (let u = x - w / 2 + 20; ; u += 40) { PLACED.push(Math.min(u, x + w / 2 - 20), y); if (u >= x + w / 2 - 20) break; }
    const x0 = Math.round(x - w / 2), y0 = Math.round(y - 22);
    ctx.globalAlpha = U.clamp((MAN_FAR - d) / 100, 0, 1) * 0.96;
    ctx.fillStyle = 'rgba(8,10,13,0.82)'; ctx.fillRect(x0 - 1, y0 - 1, w + 2, 19);
    ctx.fillStyle = '#f4f6f8'; ctx.fillRect(x0, y0, w, 17); if (!by) { ctx.beginPath(); ctx.moveTo(x - 4, y0 + 18); ctx.lineTo(x + 4, y0 + 18); ctx.lineTo(x, y0 + 22); ctx.fill(); }
    ctx.fillStyle = manCol(c); ctx.fillRect(x0, y0, 5, 17);
    ctx.fillStyle = '#14161b'; ctx.beginPath(); ctx.arc(x0 + 13, y0 + 6, 2.6, 0, 7); ctx.fill(); ctx.beginPath(); ctx.arc(x0 + 13, y0 + 14, 4.4, Math.PI, 0); ctx.fill();
    ctx.fillText(name, x0 + 20 + (w - 25) / 2, y0 + 9);
    if (Game.net && Game.net.tag) Game.net.tag(ctx, c, x, y0);
    ctx.globalAlpha = 1;
  }
  function render(race, dt, mode) {
    if (R3ok) { render3d(race, dt, mode); return; }
    const W2 = Game.world;
    ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
    overlayInk = true; // (the 2D view paints the whole overlay)
    if (!W2 || !race) { ctx.fillStyle = '#07090c'; ctx.fillRect(0, 0, W, H); return; }
    const m = camMatrix();
    ctx.setTransform(m.a * DPR, m.b * DPR, m.c * DPR, m.d * DPR, m.e * DPR, m.f * DPR);
    const view = viewBox(m);
    Render.drawWorld(ctx, W2, view, {});
    Render.drawUpperDecor(ctx, W2, view);
    Render.drawBarriers(ctx, W2, view);
    drawFx(view);
    const p = race.player;
    if (p) {
      const lineMode = race.mode === 'arcade' ? Game.raceDefaults.lineArcade : race.mode === 'tt' ? Game.raceDefaults.lineSim : Game.raceDefaults.lineSim;
      // braking cues show the plan the fastest AI really drives
      if (!race.assistProf) {
        const handling = race.handling === 'arcade' || race.mode === 'arcade' ? 'arcade' : 'sim';
        race.assistProf = guideProfile(race, p, handling);
      }
      if (!race.cornerMarks) race.cornerMarks = F1.Raceline.cornerMarks(race.track, race.track.line, race.assistProf);
      Render.drawAssistLine(ctx, race.track, p, lineMode, race.assistProf, race.cornerMarks);
    }
    const vis = race.cars.filter(c => c.x > view.x0 - 5 && c.x < view.x1 + 5 && c.y > view.y0 - 5 && c.y < view.y1 + 5);
    for (const c of vis) Render.drawCarShadow(ctx, c);
    { const g = ghostPose(race); if (g) Render.drawGhost(ctx, g); }
    for (const c of vis) if (c !== p) Render.drawCar(ctx, c, c.ghostT > 0 && c.ghostT < 1000 ? 0.45 : 1);
    if (p && vis.includes(p)) Render.drawCar(ctx, p, p.ghostT > 0 && p.ghostT < 1000 ? 0.5 : 1);
    drawParticles();
    drawGantry(race.track, race);
    // name tags in screen space
    if (Game.settings.tags) {
      ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
      ctx.font = '700 11px Titillium Web, Segoe UI, sans-serif';
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      const net = race.net; PLACED.length = 0;
      for (const c of vis) {
        if (c === p) continue;
        const d = Math.hypot(c.x - p.x, c.y - p.y);
        const sx = m.a * c.x + m.c * c.y + m.e, sy = m.b * c.x + m.d * c.y + m.f;
        if (net && net.man(c)) { if (d < MAN_FAR) manTag(c, sx, sy - 12, d); continue; }
        if (d > 140) continue;
        const a = U.clamp((140 - d) / 40, 0, 1) * 0.9;
        ctx.globalAlpha = a;
        ctx.fillStyle = 'rgba(8,10,13,0.82)'; ctx.fillRect(sx - 20, sy - 34, 40, 15);
        ctx.fillStyle = c.team.base === '#121417' ? c.team.accent : c.team.base; ctx.fillRect(sx - 20, sy - 34, 3, 15);
        ctx.fillStyle = '#f4f6f8'; ctx.fillText(c.driver.code, sx + 1.5, sy - 26.5);
        if (Game.net && Game.net.tag) Game.net.tag(ctx, c, sx, sy - 34);
        ctx.globalAlpha = 1;
      }
    }
  }

  // ---------- loading scene ----------
  // Each circuit gets a cinematic shot of its signature corner (the slowest one):
  // a pack of cars, one of them yours, rolling through it in slow motion under a
  // drifting camera, graded to the venue's light, with letterbox bars.
  const GRADES = {
    kestrel: { tint: 'rgba(70,95,130,0.32)', op: 'multiply', lift: 'rgba(210,225,240,0.06)' },   // overcast English summer
    varenna: { tint: 'rgba(255,170,80,0.30)', op: 'soft-light', lift: 'rgba(255,200,120,0.08)' }, // golden Lombardy afternoon
    lucerne: { tint: 'rgba(40,150,190,0.22)', op: 'soft-light', lift: 'rgba(255,255,255,0.06)' }, // bright Riviera morning
    hakone: { tint: 'rgba(150,170,200,0.30)', op: 'multiply', lift: 'rgba(225,232,245,0.16)' },  // mist off the mountains
    rimal: { tint: 'rgba(255,95,40,0.36)', op: 'multiply', lift: 'rgba(255,150,60,0.08)' },      // desert dusk
  };
  const load = { on: false };

  function startLoadScene(trackId, teamIdx) {
    const tr = Race.getTrack(trackId);
    buildWorld(tr);
    // the circuit's signature corner: its tightest real bend (from the track
    // geometry, so a quirk in the speed plan can never point the camera at a straight)
    const cs = F1.Raceline.cornersOf(tr).filter(c => Math.abs(c.angle) > 0.6);
    const c0 = cs.reduce((a, c) => (!a || c.peakK > a.peakK ? c : a), null);
    const hero = { side: c0.sg, minI: c0.peak };
    const apexS = c0.peak * tr.ds;
    // the pack: your team leads a battle into the corner, the rest strung out behind
    const teams = F1.Data.TEAMS.slice();
    const mine = teams.splice(teamIdx || 0, 1)[0];
    const rnd = U.rng(trackId.length * 97 + (teamIdx || 0));
    teams.sort(() => rnd() - 0.5);
    const order = [teams[0], mine, teams[1], teams[2], teams[3], teams[4]];
    const gaps = [0, 9, 26, 38, 55, 68];
    const lats = [0, 2.9, 0, -1.2, 0.6, 0];
    load.cars = order.map((team, k) => ({
      team, id: k, s: apexS - 26 - gaps[k], lat: lats[k] * hero.side, x: 0, y: 0, h: 0, steer: 0,
      drsOpen: false, limiter: false, wingDmg: 0, ghostT: 0, wheels: [], speed: 0, vx: 0, vy: 0,
    }));
    load.tr = tr; load.hero = hero; load.apexS = apexS; load.t = 0;
    // frame the corner itself, turned so the cars arrive from the bottom of the screen
    const [ax, ay] = Tracks.pointAt(tr, apexS - 6, tr.line.off[hero.minI]);
    const [, , eh] = Tracks.pointAt(tr, apexS - 45, 0);
    load.cx = ax; load.cy = ay;
    load.ang = eh + Math.PI / 2 - 0.35 * hero.side;
    load.grade = GRADES[trackId] || GRADES.kestrel;
    load.ready = false; load.cleared = false; load.hold = false; // (drawn once its shaders are built: drawLoadScene)
    load.on = true;
    FX.parts.length = 0; FX.skidN = 0; FX.skidHead = 0; FX.debris.length = 0;
  }

  function stepLoadScene(dt) {
    const tr = load.tr;
    dt = Math.min(dt, 1 / 30); // a frame hitch while the page loads must not make the cars leap
    load.t += dt;
    for (const c of load.cars) {
      const i = Math.floor((((c.s % tr.L) + tr.L) % tr.L) / tr.ds) % tr.N;
      const v0 = tr.prof[i] * 0.16; // slow motion
      c.vS = c.vS == null ? v0 : c.vS + (v0 - c.vS) * Math.min(1, dt * 2.2); // the table steps; the car's speed must not
      const v = c.vS;
      c.speed = v;
      c.s += v * dt;
      // close the inside line back to the racing line after the apex
      const past = c.s - load.apexS;
      const lat = tr.line.off[i] + c.lat * U.clamp(1 - past / 40, 0, 1);
      const [x, y, h] = Tracks.pointAt(tr, c.s, lat);
      c.vx = (x - c.x) / Math.max(dt, 1e-3); c.vy = (y - c.y) / Math.max(dt, 1e-3);
      c.x = x; c.y = y;
      c.h = c.hS == null ? h : c.hS + U.wrapAngle(h - c.hS) * Math.min(1, dt * 12); c.hS = c.h;
      c.steer = c.stS = (c.stS || 0) + (U.clamp(Math.atan(3.6 * tr.line.kap[i]) * 1.4, -0.35, 0.35) - (c.stS || 0)) * Math.min(1, dt * 6);
      c.zRoad = fxZ = Tracks.surfZ(tr, i, lat);
      // brake dust, a puff of locking-tyre smoke and the odd plank spark
      if (tr.prof[(i + 10) % tr.N] < tr.prof[i] - 0.5 && rnd01() < dt * 6) puff(x - Math.cos(h) * 1.2, y - Math.sin(h) * 1.2, 0, 0, 0.5, 2.8, 1.4, '246,247,249', 0.22);
      if (rnd01() < dt * 3) spark(x - Math.cos(h) * 1.2, y - Math.sin(h) * 1.2, c.vx * 0.8 + (rnd01() - 0.5) * 3, c.vy * 0.8 + (rnd01() - 0.5) * 3);
    }
    stepFx(dt);
  }
  const rnd01 = Math.random;

  function drawLoadScene(dt) {
    const W2 = Game.world;
    const t = load.t;
    // (the circuit's map covers this shot: once the scene is built it is redrawn only now and then)
    load.f = (load.f || 0) + 1;
    if (t > 2 && load.f % 4) return;
    if (R3ok) {
      // (the circuit behind the loading card is drawn only once its shaders are built, R3.precompile:
      // drawn before, every new shader was built on the spot, holding the loading screen for seconds.
      // Until then that canvas is cleared once and left black: the card covers nearly all of it)
      if (load.ready) R3.render({ cars: load.cars, focus: null, mode: 'load', load, dt, fx: FX });
      else if (!load.cleared) { load.cleared = true; try { R3.renderer.setRenderTarget(null); R3.renderer.clear(); } catch (e) { /* as it was */ } }
      ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
      ctx.clearRect(0, 0, W, H);
      overlayInk = true; // (the bars: the race's first frame clears them)
      const bar = H * 0.085 * U.smooth(Math.min(1, t * 2.5));
      ctx.fillStyle = '#050608';
      ctx.fillRect(0, 0, W, bar); ctx.fillRect(0, H - bar, W, bar);
      return;
    }
    // slow drift: push in, rotate a touch, slide along the corner
    const z = H / 1080 * 10 * (1 + t * 0.03);
    const ang = load.ang + t * 0.025 * load.hero.side;
    const [dx, dy] = [Math.cos(ang - Math.PI / 2) * t * 2.2, Math.sin(ang - Math.PI / 2) * t * 2.2];
    const cx = load.cx + dx, cy = load.cy + dy;
    const c = Math.cos(-ang), s = Math.sin(-ang);
    const m = { a: c * z, b: s * z, c: -s * z, d: c * z };
    m.e = W * 0.64 - (m.a * cx + m.c * cy); m.f = H * 0.58 - (m.b * cx + m.d * cy);
    ctx.setTransform(m.a * DPR, m.b * DPR, m.c * DPR, m.d * DPR, m.e * DPR, m.f * DPR);
    const view = viewBox(m);
    Render.drawWorld(ctx, W2, view, {});
    Render.drawUpperDecor(ctx, W2, view);
    Render.drawBarriers(ctx, W2, view);
    drawFx(view);
    for (const car of load.cars) Render.drawCarShadow(ctx, car);
    for (let k = load.cars.length - 1; k >= 0; k--) Render.drawCar(ctx, load.cars[k], 1);
    drawParticles();
    // the venue's light
    ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
    const g = load.grade;
    overlayInk = true;
    ctx.globalCompositeOperation = g.op; ctx.fillStyle = g.tint; ctx.fillRect(0, 0, W, H);
    ctx.globalCompositeOperation = 'screen'; ctx.fillStyle = g.lift; ctx.fillRect(0, 0, W, H);
    ctx.globalCompositeOperation = 'source-over';
    // letterbox bars slide in
    const bar = H * 0.085 * U.smooth(Math.min(1, t * 2.5));
    ctx.fillStyle = '#050608';
    ctx.fillRect(0, 0, W, bar); ctx.fillRect(0, H - bar, W, bar);
  }
  Game.load = load;

  // ---------- race lifecycle ----------
  let acc = 0;
  let evIdx = 0;
  // the race's sim on a worker thread (js/simworker.js), when Settings has it on (or ?simw=1)
  let simLink = null;
  const simWanted = () => !!(Game.settings.gfx.simWorker || /[?&]simw=1/.test(location.search)) && !!F1.SimWorker && F1.SimWorker.available();
  const simAct = (name, car, ...args) => !!(simLink && simLink.usable && simLink.act(name, car, ...args));
  Game.simAct = simAct;
  let finishT = -1, retireT = -1, launching = false;
  const trace = { cur: [], best: null };

  function bestKey(id, mode) { return 'slip_best_' + F1.Tracks.saveId(id) + '_' + (mode === 'arcade' ? 'arcade' : 'sim'); }
  Game.bestLap = (id, mode) => { const t = store.get(bestKey(id, mode), null); return typeof t === 'number' && t > 0 ? t : null; };

  function buildWorld(tr) {
    if (Game.world && Game.world.tr === tr) return;
    Game.world = Render.build(tr, ctx);
    if (R3ok) R3.setTrack(tr, Game.world);
  }
  // the same, built a few milliseconds at a time (js/render3d.js setTrackAsync), so a loading
  // screen keeps moving while it is built: built in one go it held the page for seconds
  function buildWorldAsync(tr) {
    // (the same circuit again, but the graphics have crossed the line between Low and the presets above since it was built: built again)
    const again = !!(R3ok && R3.trackStale && R3.trackStale(tr));
    if (Game.world && Game.world.tr === tr && !again) return Promise.resolve();
    if (!R3ok || !R3.setTrackAsync) { buildWorld(tr); return Promise.resolve(); }
    return Promise.resolve(Render.buildG && R3.stepG ? R3.stepG(Render.buildG(tr, ctx)) : Render.build(tr, ctx))
      .then(W2 => R3.setTrackAsync(tr, W2).then(() => {
        if (again || !(Game.world && Game.world.tr === tr)) Game.world = W2;
        return F1.AudioSpace && R3.stepG(F1.AudioSpace.buildG(tr, Game.world)); // (how it echoes along the lap, js/audio.js)
      }));
  }

  // Team and driver select: that team's car (that driver's) in the showroom, js/r3-showroom.js
  // (null: the showroom goes, and the menus' own background comes back)
  Game.showcase = (team, driver) => {
    Game.show = team == null ? null : { team, driver: driver || 0 };
    if (!Game.show && F1.R3Show) F1.R3Show.hide();
  };

  let thinkPool = null;
  function newRace(cfg) {
    const race = Race.create(cfg);
    // the AI's look-ahead on worker threads (js/thinkpool.js); the last race's workers go
    if (thinkPool) { thinkPool.close(); thinkPool = null; }
    if (simLink) { simLink.close(); simLink = null; }
    if (F1.ThinkPool) race.thinkPool = thinkPool = F1.ThinkPool.forRace(race);
    race.thinkPage = false; // (never on the page: see Race think)
    // distant AI cars' physics at half rate (advanced graphics; on in Rock; see Race.step)
    race.physLod = !!Game.settings.gfx.physLod; race.physLodDist = Game.settings.gfx.physLodDist;
    buildWorld(race.track);
    FX.parts.length = 0; FX.skidN = 0; FX.skidHead = 0; FX.debris.length = 0; if (R3ok && F1.R3Dirt) F1.R3Dirt.clear();
    if (R3ok) R3.clearDebris(); // (the wheels and pieces lying about from the race before)
    evIdx = 0; finishT = -1; retireT = -1; acc = 0; holdT = 0; Game.wrecked = false;
    trace.cur = []; trace.best = null;
    for (const c of race.cars) c.onShift = d => { if (c === (race.lodFocus || race.player)) Audio.shiftClack(d); };
    return race;
  }

  // a venue's sky and light probe, loaded before a circuit there is built (js/r3-textures.js T.venue)
  // (the circuit first: a premade town circuit is built on a worker, js/gen2pool.js track)
  // (a real circuit's data, js/realtracks.js, is not loaded with the page: it comes first)
  // (and an imported one's own scenery, js/r3-ac.js, before its world is built; without it the game's own is drawn)
  // (and before all, for a circuit no list offers any more: the old pack, js/defaults.js)
  const oldData = id => (Tracks.fetchFor && Tracks.fetchFor(id)) || null;
  const realData = id => Promise.resolve(oldData(id)).then(() => (F1.RealTracks ? F1.RealTracks.load(id) : null)).then(() => {
    const d = Tracks.REAL.find(q => q.id === id); if (!d || !d.imported) { if (F1.R3AC) F1.R3AC.drop(); return null; }
    if (F1.LearnJob && !(F1.Lines && F1.Lines[id])) F1.LearnJob.restore(id); // (what its drivers learned before, so the circuit is built once)
    return R3ok && F1.R3AC ? F1.R3AC.preload(id).catch(e => console.warn('imported scenery', e)) : null;
  });
  const trackFor = id => realData(id).then(() => (F1.Gen2Pool && F1.Gen2Pool.track ? F1.Gen2Pool.track(id) : Race.getTrack(id)));
  const lookOf = id => Tracks.lookOf(Race.getTrack(id));
  // Race setup's weather into the race's: weather 'dry' (the circuit's own sky), 'sunny', 'cloudy',
  // 'rain' or 'mixed' (the older 'light' and 'heavy' are rain at 0.4 and 0.9); cloud the cover chosen
  // (null: the circuit's own); rainLv how hard it rains
  function wxCfg(R, rainOk) {
    let k = R.weather || 'dry', lv = R.rainLv;
    if (k === 'light' || k === 'heavy') { if (lv == null) lv = k === 'light' ? 0.4 : 0.9; k = 'rain'; }
    if (!rainOk && (k === 'rain' || k === 'mixed')) k = 'cloudy';
    const cloud = k === 'sunny' ? 0 : k === 'cloudy' ? (R.cloudLv == null ? 0.75 : +R.cloudLv) : null;
    return { weather: k, cloud, rainLv: lv == null ? 0.6 : +lv };
  }
  // (a premade circuit's look is known from its entry: its venue files load beside the circuit's build,
  // not after it. A generated one's look comes with the circuit, so it waits for it as before)
  const venueFor = id => {
    const ven = look => (R3ok && F1.R3T && F1.R3T.venue ? F1.R3T.venue(look) : null);
    const def = Tracks.CIRCUITS.find(d => d.id === id) || Tracks.DEFS.find(d => d.id === id) || Tracks.REAL.find(d => d.id === id);
    if (def && !def.gen) return Promise.all([trackFor(id), Promise.resolve(ven(def.look || def.id)).catch(() => null)]).then(() => null);
    return trackFor(id).then(() => ven(lookOf(id)));
  };
  // The circuit the player most likely races next: the next round of the championship or career
  // last played, else the last race's circuit, else the first of the list (the first race). The boot builds it
  // behind its loading screen (prebuild), so a race there starts in seconds.
  function likelyNext() {
    const premade = id => Tracks.CIRCUITS.some(d => d.id === id);
    const n = store.get('slip_next', null);
    if (n && n.champ) { const d = Tracks.roundOf(Game.champSaved(n.champ)); if (d) return d.id; } // (none while an old season's circuits are not to be had)
    if (n && premade(n.track)) return n.track;
    const l = Game.lastRun();
    return l && premade(l.track) ? l.track : Tracks.CIRCUITS[0].id;
  }
  // Everything a race on that circuit makes on its loading screen, made at boot instead, while the
  // boot screen is still up (never under a menu: building a circuit holds the page for seconds).
  // build(): its world, and a stand-in race there with the race's own settings, its cars on the grid;
  // then warm(): every shader of that scene compiled and drawn once, the reflection copy made, for a
  // race with full damage the car models bound to their crash structure, and the circuit's loading
  // scene and a frame of the stand-in race drawn for real, off screen behind the boot screen (the
  // first frames through the whole picture build what nothing else does). The world stays built:
  // launch finds it (buildWorld), and the race's own cars share the stand-ins' materials, shaders
  // and bindings. Nothing is kept of the stand-in race itself.
  const prebuild = {
    id: null, race: null,
    build() {
      const id = likelyNext(), R = Game.raceDefaults, mode = store.get('slip_mode', null) === 'sim' ? 'sim' : 'arcade';
      return venueFor(id).then(() => buildWorldAsync(Race.getTrack(id)).catch(e => console.warn('prebuild: stepped build failed, building whole', e))).then(() => {
        buildWorld(Race.getTrack(id));
        prebuild.id = id;
        prebuild.race = Race.create({ track: id, mode, laps: R.laps, difficulty: R.difficulty, team: 0, driver: 0, grid: R.grid, field: R.field });
      });
    },
    warm() {
      const race = prebuild.race;
      if (!R3ok || !race) return null;
      const t0 = performance.now(), pc = R3.precompile(race.cars), R = Game.raceDefaults;
      const refl = Promise.resolve(R3.prepareReflections ? R3.prepareReflections() : null).catch(() => {}).then(() => U.measure('boot: reflections', t0));
      const bind = R.damage === 'full' || R.damageArcade === 'full' ? Promise.resolve(F1.R3D && F1.R3D.prebind ? F1.R3D.prebind([...R3.liveCars().values()].map(m => m.userData.body), R.crash === 'beam' ? 'beam' : 'std') : null).catch(() => {}).then(() => U.measure('boot: damage binding', t0)) : null;
      return Promise.all([pc.then(() => U.measure('boot: circuit shaders', t0)), refl, bind]).then(() => {
        const t1 = performance.now();
        try {
          startLoadScene(prebuild.id, Game.flow.team || 0);
          load.ready = true; // (its shaders were built just above)
          for (let k = 0; k < 3; k++) { stepLoadScene(1 / 60); drawLoadScene(1 / 60); }
          render3d(race, 1 / 60);
        } catch (e) { console.warn('prebuild frame:', e); }
        load.on = false; FX.parts.length = 0;
        clearOverlay();
        U.measure('boot: first frames', t1);
        prebuild.race = null;
      });
    },
  };

  // Multiplayer: the lobby's circuit is loaded while the players are still in the lobby, its data, sky and world a few
  // milliseconds at a time (js/net.js prepare). A race started meanwhile waits for the build under way (launch).
  // (netB: the world a multiplayer race is building; given up meanwhile, it finishes, and whatever loads next waits for it,
  // or it would put its circuit in the place of the next one's. netLearn: that race's AI is learning)
  let prepP = null, prepWant = null, netB = null, netLearn = false;
  const netBusy = () => (prepP || netB ? Promise.all([prepP, netB].map(p => p && p.catch(() => {}))) : null);
  Game.netPrep = id => {
    prepWant = id;
    const go = async () => { if (prepWant !== id) return false; await venueFor(id); if (prepWant !== id || Game.state !== 'menu') return false; await buildWorldAsync(Race.getTrack(id)); return true; };
    const p = prepP = (netBusy() || Promise.resolve()).then(go, go), end = () => { if (prepP === p) prepP = null; };
    p.then(end, end); return p;
  };
  Game.netPrepStop = () => { prepWant = null; }; // (the session is over: what has not begun is not built)

  // the first time the game opens it asks what kind of driver this is, sets everything for that
  // and goes straight to a race. The welcome never returns once answered.
  const WELCOME = {
    new: { mode: 'arcade', race: { difficulty: 5, laps: 3, grid: 10, field: 20, brakeHelp: 2, steerHelp: 1, flashbacks: 'inf', lineArcade: 'full', adaptive: true, damageArcade: 'off' } },
    fan: { mode: 'arcade', race: { difficulty: 0, laps: 3, grid: 10, field: 20, brakeHelp: 0, steerHelp: 0, flashbacks: 5, lineArcade: 'brake', adaptive: false } },
    sim: { mode: 'sim', race: { difficulty: 2, laps: 5, grid: 10, field: 20, brakeHelp: 0, steerHelp: 0, flashbacks: 3, lineSim: 'brake', damage: 'full', adaptive: false } },
  };
  Game.firstRun = () => !store.get('slip_seen', false);
  Game.welcome = kind => {
    store.set('slip_seen', true);
    if (!kind) return;
    const w = WELCOME[kind];
    Object.assign(Game.raceDefaults, w.race);
    Game.flow = { kind: 'race', mode: w.mode, track: Tracks.CIRCUITS[0].id, team: 0, driver: 0 };
    Game.startFromFlow();
  };
  // The daily race: the date picks the circuit, the weather and the grid, so it is a new problem
  // each day. Nothing the player has set for other races changes.
  Game.daily = () => {
    const d = new Date(), key = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
    let h = 2166136261;
    for (const ch of key) { h ^= ch.charCodeAt(0); h = Math.imul(h, 16777619); }
    const r = n => { h ^= h << 13; h ^= h >>> 17; h ^= h << 5; return (h >>> 0) % n; };
    const def = Tracks.CIRCUITS[r(Tracks.CIRCUITS.length)], weather = ['dry', 'dry', 'dry', 'light', 'mixed'][r(5)], grid = [20, 16, 12][r(3)], laps = [3, 3, 5][r(3)];
    const team = 2 + r(6);
    return { key, track: def.id, name: def.name, weather, grid, laps, team, teamName: F1.Data.TEAMS[team].name };
  };
  Game.runDaily = () => {
    const D = Game.daily(), mode = store.get('slip_mode', null);
    Game.flow = { kind: 'race', track: D.track, mode: mode === 'sim' ? 'sim' : 'arcade', team: D.team, driver: 0 };
    launch({ track: D.track, mode: Game.flow.mode, daily: D.key, over: { laps: D.laps, weather: Game.flow.mode === 'sim' ? D.weather : 'dry', grid: D.grid, field: 20 } });
  };

  // Race again from the main menu: the last race as it was set up, with nothing to pick
  // (one run on a circuit no list offers any more comes back on the same kind of place among today's)
  Game.lastRun = () => { const l = store.get('slip_last', null); if (!isObj(l) || typeof l.track !== 'string') return null; l.track = Tracks.offered(l.track); const t = F1.Data.TEAMS[l.team]; if (!t || !Tracks.byId(l.track)) return null; if (!t.drivers[l.driver]) l.driver = 0; return l; };
  Game.runLast = () => {
    const l = Game.lastRun();
    if (!l) return;
    Game.flow = Object.assign({}, Game.flow, l);
    Game.startFromFlow();
  };

  // The calendar a new championship (season 0) or a career's season is run over: the two of js/defaults.js in turn, a
  // championship by how many were begun before it. Kept with the save as its circuits' ids (Tracks.calendar reads it).
  const nextCal = season => Tracks.CALS[(season ? season - 1 : store.get('slip_cals', 0) | 0) % Tracks.CALS.length].slice();
  Game.nextCalendar = career => Tracks.calendar({ cal: nextCal(career ? 1 : 0) });

  Game.startFromFlow = () => {
    const f = Game.flow, R = Game.raceDefaults;
    store.set('slip_race', R);
    if (f.mode === 'sim' || f.mode === 'arcade') store.set('slip_mode', f.mode);
    if (f.kind === 'race' || f.kind === 'tt') store.set('slip_last', { kind: f.kind, mode: f.mode, track: f.track, team: f.team || 0, driver: f.driver || 0 });
    if (f.kind === 'champ') {
      const table = {};
      for (const t of F1.Data.TEAMS) t.drivers.forEach((d, i) => {
        const player = t === F1.Data.TEAMS[f.team] && i === f.driver;
        table[d[2]] = { name: `${d[0]} ${d[1]}`, team: t.name, color: t.base === '#121417' ? t.accent : t.base, pts: 0, wins: 0, pods: 0, player };
      });
      Game.champ = { round: 0, table, cal: nextCal(f.career ? 1 : 0) };
      if (f.career) Game.champ.career = { season: 1, rep: 0, last: null }; else store.set('slip_cals', (store.get('slip_cals', 0) | 0) + 1);
      saveChamp();
      launchRound();
      return;
    }
    if (f.kind === 'weekend') { weekendStart({ track: f.track, fp: (R.wkFmt || 'full') === 'full' }); return; }
    launch({ track: f.track, mode: f.kind === 'tt' ? 'tt' : f.mode, ttHandling: f.mode, spectate: f.kind === 'spectate' });
  };

  // ---------- grand prix weekend ----------
  // Qualifying, then the race. Qualifying is the knockout format: Q1 with the whole field
  // (the slowest five drop out), Q2 (five more), Q3 for the top ten and pole. The player
  // drives each session alone on track for a set number of laps (the first is the out lap)
  // and their best valid lap counts; every other driver's time comes from their own car and
  // skill: a lap really driven by an AI car alone on the circuit (aiBaseTimes), scaled for each
  // driver by their own car and pace, plus driver error, with the track rubbering in
  // from session to session. The race then starts from the qualifying order.
  // A full weekend opens with free practice: a longer solo session to learn the circuit and
  // the car, classified against the field's practice times (heavier fuel and long-run
  // programmes, so the AI runs a little slower and less consistently than in qualifying).
  // In the championship each round can be a full weekend, qualifying and race, or race only.
  const QSEG = [{ name: 'Q1', laps: 3 }, { name: 'Q2', laps: 2 }, { name: 'Q3', laps: 2 }];
  const FP = { name: 'PRACTICE', laps: 6 };
  const sessionOf = race => (race.quali != null ? QSEG[race.quali] : race.practice ? FP : null);
  // (only if timing a lap fails: the AI's real laps run slower than the ideal of its speed
  // profile, braking points, line errors, kerbs; on Kestrel Park about 8 per cent over)
  const AI_LAP_K = 1.08;
  function weekendStart(o) {
    const f = Game.flow, R = Game.raceDefaults;
    const roster = [];
    F1.Data.TEAMS.forEach(t => t.drivers.forEach((d, di) => roster.push({ t, d, di })));
    const me = roster.find(r => r.t === F1.Data.TEAMS[f.team || 0] && r.di === (f.driver || 0));
    const field = roster.slice(0, R.field || 20);
    if (!field.includes(me)) field[field.length - 1] = me;
    const n = field.length, cut = n >= 16 ? 5 : Math.max(1, Math.floor(n / 4));
    Game.weekend = { track: o.track, round: o.round, seg: 0, n, cut, me: me.d[2], info: {}, res: [], fpRes: null, ai: null };
    for (const r of field) Game.weekend.info[r.d[2]] = { code: r.d[2], name: r.d[0] + ' ' + r.d[1], team: r.t, skill: r.d[4] };
    if (o.fp) launchPractice(); else launchQuali();
  }
  function launchPractice() {
    const W = Game.weekend;
    launch({ track: W.track, mode: 'tt', ttHandling: Game.flow.mode, practice: true, weekend: true, round: W.round });
  }
  function launchQuali() {
    const W = Game.weekend;
    launch({ track: W.track, mode: 'tt', ttHandling: Game.flow.mode, quali: W.seg, weekend: true, round: W.round });
  }
  // One AI car alone on the circuit, exactly as it races (same car, difficulty, driving and
  // tyre the session uses), for an out lap and two flying laps: its best flying lap, or null.
  // About a second of work, so it runs once a weekend, behind the loading screen.
  function timeAiLap(trackId, sim, code, o) {
    const R = o || Game.raceDefaults, f = o || Game.flow;
    const race = Race.create({ track: trackId, mode: sim ? 'sim' : 'arcade', laps: 30, difficulty: R.difficulty, team: f.team || 0, driver: f.driver || 0, seed: 11, field: R.field || 20, weather: 'dry', safetyCar: 'off', mandatory: false, assists: { damage: false }, std: !!o, oneCar: !!(o && o.oneCar) });
    const c = race.cars.find(x => x.driver.code === code);
    if (!c) return null;
    race.cars = [c]; race.order = [c]; race.player = c; race.autoPlayer = true;
    race.thinkOff = true; // (the look-ahead would make this second of work ten)
    if (sim) { c.fuel = 10; c.compound = F1.Car.COMPOUNDS.S; c.tyreHist = ['S']; c.plan = null; }
    const DT = 1 / 240, cap = Math.ceil((race.track.refLap || 90) * 6 / DT);
    for (let n = 0; n < cap && c.lapTimes.length < 3 && !c.retired; n++) { Race.step(race, DT); race.fx.length = 0; }
    // (a deleted lap still says how fast the car is: better than no timed lap at all)
    const laps = c.lapTimes.slice(1), ok = laps.filter(l => l.valid !== false), flying = (ok.length ? ok : laps).map(l => l.t);
    return flying.length ? Math.min(...flying) : null;
  }
  // each AI driver's clean lap on this circuit. Timed, not estimated: the driver the speed plan
  // puts in the middle of the field is timed alone (timeAiLap), and everyone else's lap is that
  // time scaled by how their own car and pace compare to theirs on the plan they race to. (The
  // plan's ideal lap alone, scaled by a fixed factor, was out by up to 18 per cent on some
  // circuits: a whole field 9 s quicker than any car could lap at Varenna.)
  // (o: for a multiplayer room, js/netplay.js: { track, info, sim, difficulty }, with the game's own physics and not the F7 panel's)
  function aiBaseTimes(o) {
    const W = o || Game.weekend;
    if (W.ai) return W.ai;
    const tr = Race.getTrack(W.track), R = o || Game.raceDefaults, sim = o ? o.sim : Game.flow.mode === 'sim';
    const diff = F1.Data.DIFFICULTY[R.difficulty == null ? 2 : R.difficulty];
    const gripK = sim ? 1 : 1.12;
    const specFor = I => Race.teamSpec(o && o.oneCar ? F1.Data.TEAMS[0] : I.team);
    W.ai = {};
    for (const code in W.info) {
      if (code === W.me) continue;
      const I = W.info[code];
      const pace = U.clamp(diff.pace * (0.97 + (I.skill - 0.95) * 0.75) / 0.9875, 0.5, 1) * gripK;
      const spec = Object.assign({}, F1.Car.SPEC, specFor(I));
      if (diff.power) spec.power *= diff.power;
      W.ai[code] = F1.Raceline.lapTime(tr, tr.line, spec, Object.assign(Race.planOpts(tr, sim, pace), { real: true }));
    }
    let codes = Object.keys(W.ai).sort((a, b) => W.ai[a] - W.ai[b]);
    {
      // Where the plan cannot tell cars apart (Varenna's sits at its top speed all lap, so cars got
      // the same time and that part of the grid was drawn by lot: the whole field in Arcade, the
      // seven quickest in Simulation, where the best drivers all reach the plan's full pace), the
      // engines do: a flat-out lap goes about as the cube root of power, and a hair for the
      // better driver. And no driver strays further from the middle of the field than real
      // qualifying spreads (the plan put one car 5 per cent off at Varenna), eased in rather than
      // cut off, so the slowest are not tied at the limit either.
      const m0 = W.ai[codes[codes.length >> 1]];
      const powerOf = code => specFor(W.info[code]).power;
      const r = {};
      for (const code of codes) r[code] = W.ai[code] / m0;
      for (let a = 0; a < codes.length;) {
        let b = a + 1;
        while (b < codes.length && r[codes[b]] - r[codes[a]] < 0.0004) b++;
        if (b - a > 1) {
          const grp = codes.slice(a, b);
          const pm = grp.reduce((s, c) => s + powerOf(c), 0) / grp.length, sm = grp.reduce((s, c) => s + W.info[c].skill, 0) / grp.length;
          for (const c of grp) r[c] *= Math.pow(pm / powerOf(c), 1 / 3) * (1 + (sm - W.info[c].skill) * 0.01);
        }
        a = b;
      }
      for (const code of codes) W.ai[code] = m0 * (1 + 0.025 * Math.tanh((r[code] - 1) / 0.025));
      codes = Object.keys(W.ai).sort((a, b) => W.ai[a] - W.ai[b]);
    }
    const mid = codes[codes.length >> 1];
    let real = null;
    try { real = mid ? timeAiLap(W.track, sim, mid, o) : null; } catch (e) { real = null; }
    if (real && isFinite(real) && real > 0) W.aiK = real / W.ai[mid];
    else {
      // (the old estimate, if the timed lap failed: the plan set against a lone car's lap on it)
      const L = F1.Limits && F1.Limits[tr.id], model1 = sim && L && L.simLap ? F1.Raceline.lapTime(tr, tr.line, F1.Car.SPEC, Object.assign(Race.planOpts(tr, sim, 1), { real: true })) : 0;
      W.aiK = model1 ? L.simLap[0] / model1 : AI_LAP_K;
    }
    return W.ai;
  }
  const gauss = () => { let u = 0; for (let k = 0; k < 6; k++) u += Math.random(); return (u - 3) / 1.22; };
  // a session's best of a few runs: driver error shrinks the more consistent they are
  const qTime = (W, code, seg) => { const err = Math.abs(gauss()) * 0.0035 * (1.6 - W.info[code].skill); return W.ai[code] * W.aiK * (1 - 0.0025 * seg + err); };
  // every AI driver's time for the grid of a multiplayer race: [[team, driver, s]]. (About a second of work, behind the loading screen)
  Game.qualiTimes = (track, sim, difficulty, oneCar) => {
    const W = { track, sim, difficulty, oneCar, me: null, info: {}, ai: null, team: 0, driver: 0, field: 20 }, at = {};
    F1.Data.TEAMS.forEach((t, i) => t.drivers.forEach((d, k) => { W.info[d[2]] = { code: d[2], team: t, skill: d[4] }; at[d[2]] = [i, k]; }));
    aiBaseTimes(W);
    return Object.keys(W.info).map(c => [...at[c], +qTime(W, c, 0).toFixed(3)]);
  };
  // run session `seg` for the given drivers; the player's time is passed in (null: no time)
  function runSegment(seg, codes, playerTime) {
    const W = Game.weekend; aiBaseTimes();
    const rows = codes.map(code => {
      if (code === W.me) return { code, t: playerTime };
      return { code, t: qTime(W, code, seg) };
    });
    rows.sort((a, b) => (a.t == null ? 1e9 : a.t) - (b.t == null ? 1e9 : b.t));
    W.res[seg] = rows;
    return rows;
  }
  // practice: everyone on long runs, so slower and more spread out than qualifying
  function runPractice(playerTime) {
    const W = Game.weekend, base = aiBaseTimes();
    const rows = Object.keys(W.info).map(code => {
      if (code === W.me) return { code, t: playerTime };
      const err = Math.abs(gauss()) * 0.006 * (1.6 - W.info[code].skill);
      // fuel and programmes cost about 0.7 per cent, a greener track another 0.25
      return { code, t: base[code] * W.aiK * (1.0095 + err) };
    });
    rows.sort((a, b) => (a.t == null ? 1e9 : a.t) - (b.t == null ? 1e9 : b.t));
    W.fpRes = rows;
    return rows;
  }
  // who is still in after session seg
  function through(seg) { const r = Game.weekend.res[seg], W = Game.weekend; return r.slice(0, seg < 2 ? r.length - W.cut : r.length).map(x => x.code); }
  function endQuali() {
    const race = Game.race, W = Game.weekend;
    if (!race || !sessionOf(race) || Game.state !== 'race') return;
    if (mouse.on) setMouseSteer(false, true);
    if (F1.Viewer) F1.Viewer.stop();
    setState('results'); Game.paused = false;
    Audio.stopRace();
    setBlur(false);
    document.getElementById('hud').classList.add('off');
    document.getElementById('shade').className = 'full';
    const pt = race.player.bestLap, t = pt != null && isFinite(pt) ? pt : null;
    if (race.practice) { runPractice(t); showPractice(); return; }
    const seg = W.seg, codes = seg === 0 ? Object.keys(W.info) : through(seg - 1);
    runSegment(seg, codes, t);
    showQuali(seg);
  }
  function showPractice() {
    const W = Game.weekend, rows = W.fpRes;
    UIm.go('quali', { practice: true, name: FP.name, round: W.round, rows: rows.map((r, k) => Object.assign({ pos: k + 1, out: false }, W.info[r.code], { t: r.t, me: r.code === W.me })), pole: rows[0].t, next: { label: 'CONTINUE TO Q1', fn: () => { W.seg = 0; launchQuali(); } }, cut: null, track: Race.getTrack(W.track).name });
  }
  Game.endQuali = endQuali;
  function showQuali(seg) {
    const W = Game.weekend, rows = W.res[seg];
    const out = seg < 2 ? rows.length - W.cut : rows.length;
    const playerIn = rows.findIndex(r => r.code === W.me) < out;
    const next = seg < 2 && playerIn
      ? { label: 'CONTINUE TO ' + QSEG[seg + 1].name, fn: () => { W.seg = seg + 1; launchQuali(); } }
      : { label: 'TO THE RACE', fn: () => weekendRace() };
    UIm.go('quali', { seg, name: QSEG[seg].name, round: W.round, rows: rows.map((r, k) => Object.assign({ pos: k + 1, out: k >= out && seg < 2 }, W.info[r.code], { t: r.t, me: r.code === W.me })), pole: rows[0].t, next, cut: seg < 2 ? out : null, track: Race.getTrack(W.track).name });
  }
  function weekendRace() {
    const W = Game.weekend;
    // sessions the player was knocked out of still run, for everyone else
    for (let s = W.res.length; s < 3; s++) runSegment(s, through(s - 1).filter(c => c !== W.me), null);
    const grid = W.res[2].map(r => r.code);
    for (let s = 1; s >= 0; s--) grid.push(...W.res[s].slice(W.res[s].length - W.cut).map(r => r.code));
    // the player, if knocked out after a session they set no time in, still has a slot
    for (const code in W.info) if (!grid.includes(code)) grid.push(code);
    W.grid = grid;
    // the championship counts poles
    const ch = Game.champ;
    if (launching) return;
    if (W.round && ch && ch.table[grid[0]]) { ch.table[grid[0]].poles = (ch.table[grid[0]].poles || 0) + 1; ch.quali = true; }
    launch({ track: W.track, mode: Game.flow.mode, gridOrder: grid, weekend: true, round: W.round });
  }


  function launchRound() {
    const ch = Game.champ, f = Game.flow;
    const def = Tracks.calendar(ch)[ch.round], fmt = Game.raceDefaults.chFmt || 'race';
    // a round with qualifying is a weekend of its own; race only starts from a random slot
    if (fmt !== 'race') { weekendStart({ track: def.id, round: ch.round + 1, fp: fmt === 'full' }); return; }
    launch({ track: def.id, mode: f.mode, round: ch.round + 1 });
  }

  // Career: a championship that starts in the slowest car. Each team expects a result, every
  // round beaten raises the driver's reputation, and reputation decides who calls at the end
  // of the season. Weaker teams ask for less, so a good drive always counts for something.
  const WEAKEST = 9;
  const rankOf = t => t; // (the team list runs from the strongest down)
  Game.careerTarget = team => 2 + Math.round(rankOf(team) * 1.55);
  Game.careerStart = () => { Game.flow = { kind: 'champ', career: true, team: WEAKEST, driver: 1 }; UIm.go('mode'); };
  function careerScore(ch, race) {
    const c = ch.career, p = race.player, pos = race.result.indexOf(p) + 1, target = Game.careerTarget(Game.flow.team);
    const gain = p.finished ? U.clamp((target - pos) * 2, -6, 12) + (pos === 1 ? 4 : 0) : -6;
    c.rep = Math.max(0, c.rep + gain);
    c.last = { target, pos, gain, dnf: !p.finished };
  }
  // who calls: the current team always; better ones as reputation allows
  Game.careerOffers = () => {
    const ch = Game.champ, now = Game.flow.team, climb = Math.floor(ch.career.rep / 26);
    const best = Math.max(0, now - climb), list = [now];
    for (const t of [best, Math.round((best + now) / 2)]) if (!list.includes(t)) list.push(t);
    return list.sort((a, b) => a - b);
  };
  Game.careerSign = team => {
    const ch = Game.champ;
    Game.flow.team = team; Game.flow.driver = 1;
    const table = {};
    for (const t of F1.Data.TEAMS) t.drivers.forEach((d, i) => {
      table[d[2]] = { name: `${d[0]} ${d[1]}`, team: t.name, color: t.base === '#121417' ? t.accent : t.base, pts: 0, wins: 0, pods: 0, player: t === F1.Data.TEAMS[team] && i === 1 };
    });
    ch.table = table; ch.round = 0; ch.career.season++; ch.cal = nextCal(ch.career.season); ch.career.rep = Math.round(ch.career.rep * 0.4); ch.career.last = null; ch.offers = false;
    saveChamp();
    launchRound();
  };

  // Car setups, one per circuit ('*': a championship's, for every round without its own)
  const setups = () => { try { return JSON.parse(localStorage.getItem('slip_setups')) || {}; } catch (e) { return {}; } };
  Game.carSetup = id => { const a = setups(); return F1.Setup.clean(a[id] || a['*'] || F1.Setup.BASE); };
  Game.saveCarSetup = (id, s) => { const a = setups(); a[id] = F1.Setup.clean(s); try { localStorage.setItem('slip_setups', JSON.stringify(a)); } catch (e) { /* private window: this session only */ } };
  const trackHour = id => { const h = F1.GenMenu ? F1.GenMenu.hourOf(id) : null; return h == null ? 'track' : h; };
  function cfgFromFlow(o) {
    const f = Game.flow, R = Object.assign({}, Game.raceDefaults, o.over || {});
    const sim = o.mode === 'sim' || (o.mode === 'tt' && o.ttHandling === 'sim');
    const help = { brakeHelp: R.brakeHelp | 0, steerHelp: R.steerHelp | 0 };
    const assists = sim ? { abs: R.absL > 0, tc: R.tcL, absL: R.absL, tcL: R.tcL, autoGear: R.autoGear, steerAssist: R.steerAssist ? 1 : 0, stability: 0, damage: R.damage === 'full' ? 'full' : R.damage === false || R.damage === 'off' ? false : true, gripMul: 1 }
      : { abs: true, tc: 2, autoGear: true, steerAssist: 1, stability: 1, gripMul: 1.12, damage: R.damageArcade === 'full' ? 'full' : false };
    // (the crash structure, js/softbody.js: 'std' the original, 'beam' the dense soft-body one)
    assists.crash = R.crash === 'beam' ? 'beam' : 'std';
    if (!o.spectate) Object.assign(assists, help);
    return {
      mandatory: R.mandatory !== false, safetyCar: R.safetyCar || 'on',
      // (penalties for causing a collision, js/stewards.js. Several players: what the session says, not one player's own menu)
      collisions: o.net ? (o.over && o.over.collisions) || 'off' : R.collisions || 'normal',
      // the weather (Race setup > Weather): the sky (the circuit's own, sunny, or cloudy with its cover)
      // in every mode; rain, set or changeable, in simulation races only (as before)
      ...wxCfg(R, sim && o.mode !== 'tt'),
      // the physics model (Settings > Advanced graphics > Physics model, js/car.js SPEC_V2): the overhaul by
      // default since 2026-12-02, the earlier tuned physics only when chosen
      phys: Game.settings.gfx && Game.settings.gfx.physModel === 'classic' ? 'classic' : 'v2',
      // the race's clock (js/render3d.js time of day): 'track' the circuit's own light, or an hour, the same from the start to the flag
      // (a generated place can have an hour of its own, the big cities 22:00: the circuit's default then)
      tod: R.tod != null && R.tod !== 'track' ? R.tod : trackHour(o.track),
      track: o.track, mode: o.mode === 'tt' ? 'tt' : o.mode, laps: R.laps, difficulty: R.difficulty, team: f.team || 0, driver: f.driver || 0,
      grid: f.kind === 'champ' ? 'random' : (R.grid === 'pole' ? 1 : R.grid), field: R.field, assists,
      // qualifying is run on softs, as the AI's timed laps are, unless a tyre was chosen
      compound: o.quali != null && sim && (!R.compound || R.compound === 'auto') ? 'S' : R.compound,
      ttArcade: o.mode === 'tt' && o.ttHandling !== 'sim', gridOrder: o.gridOrder || null, spectate: !!o.spectate, noGhost: o.quali != null || !!o.practice,
      flying: o.mode === 'tt' && o.quali == null && !o.practice && R.ttStart !== 'standing',
      setup: sim && R.setupOn && !o.spectate && F1.Setup ? Game.carSetup(o.track) : null,
      adaptive: !!R.adaptive && !o.spectate,
    };
  }

  // The race of a launch o with the settings cfg: a new one on the circuit, its cars at the start.
  function raceFor(o, cfg) {
    const race = newRace(cfg);
    race.handling = cfg.ttArcade || o.mode === 'arcade' ? 'arcade' : 'sim';
    if (o.quali != null) race.quali = o.quali;
    if (o.practice) race.practice = true;
    Game.pendingRace = race;
    Game.lastLaunch = o;
    return race;
  }

  // (s that a race stands still in the picture before it runs: while the loading screen fades out over a flying start)
  const FADE_S = 0.4;
  let holdT = 0;

  // From here the race runs: the screen, the camera, the sound, the HUD and the recorder are its own.
  function enterRace(race, o) {
    Game.race = race; Game.net = o.net || null;
    // (not time trial: its ghost lap is kept in the browser's storage, which a worker cannot reach)
    // (nor a multiplayer race: its thread was ready before the start, or the race did not start: js/net.js loaded)
    if (!simLink && !o.net && simWanted() && race.mode !== 'tt') { simLink = F1.SimWorker.link(race); if (simLink) F1.SimWorker.Link.onFail = l => { if (l === simLink) simLink = null; }; }
    setState('race'); Game.paused = false; Game.pitMenu = false;
    UIm.hide();
    document.getElementById('shade').className = '';
    // every session is recorded for its replay
    race.rec = F1.Replay ? new F1.Replay.Recorder(race) : null;
    Game.spectate = !!o.spectate;
    fbSetup(race);
    HUD.setup(race, Game.settings);
    if (F1.Hints) F1.Hints.start(race);
    race.stats = { walls: 0, hits: 0, wallT: -9, hitT: -9 };
    if (Game.spectate) {
      // nobody to drive: the player's car races itself, the director picks the shots
      race.autoPlayer = true;
      F1.Viewer.start('spectate', race, { director: true, mode: 'tv', focusId: race.cars[0].id, onExit: () => pause() });
    } else if (F1.Viewer) F1.Viewer.stop();
    document.getElementById('hud').classList.toggle('off', !Game.hudOn || Game.spectate);
    const p = race.player;
    cam.mode = Game.settings.camera; cam.x = p.x; cam.y = p.y; cam.angle = p.h + Math.PI / 2; cam.zoom = H / 1080 * 10; cam.shake = 0;
    inp.steer = inp.thr = inp.brk = 0;
    Audio.musicStop();
    Audio.startRace();
    if (Game.flow.career && Game.champ && Game.champ.career && race.quali == null && !race.practice) HUD.message('TEAM TARGET  P' + Game.careerTarget(Game.flow.team), 'blue', 'SEASON ' + Game.champ.career.season + '  /  ROUND ' + (Game.champ.round + 1), 4);
    if (race.quali != null) HUD.message('QUALIFYING  ' + QSEG[race.quali].name, 'blue', QSEG[race.quali].laps + ' LAPS, OUT LAP FIRST', 3.5);
    else if (race.practice) HUD.message('FREE PRACTICE', 'blue', FP.laps + ' LAPS, END IT EARLY FROM PAUSE', 3.5);
    else if (race.mode === 'tt') HUD.message('TIME TRIAL', 'blue', race.ghost ? 'GHOST ' + U.fmtTime(race.ghost.t) : 'SET A BENCHMARK LAP', 3);
  }

  // What of a session's settings its scenery and light are made for.
  const SCENE_SETTINGS = ['track', 'weather', 'cloud', 'rainLv', 'tod'];
  // Whether a session with the settings cfg can start on what stands there from this race: nothing to build, no shaders under way.
  function sceneStands(race, cfg) {
    if (!race || !Game.world || Game.world.tr !== race.track || !SCENE_SETTINGS.every(k => race.cfg[k] === cfg[k])) return false;
    return !R3ok || !(R3.building() || R3.trackStale(race.track));
  }

  // A time trial, or a session driven alone, starts again where it is, at once: only the race is new, which takes
  // milliseconds. Every other race goes through the loading screen, for its field, their thread and their look-ahead.
  function restartHere(o) {
    if (launching || o.mode !== 'tt') return false;
    const cfg = cfgFromFlow(o);
    if (!sceneStands(Game.race, cfg)) return false;
    Audio.ui.select();
    enterRace(raceFor(o, cfg), o);
    return true;
  }

  function launch(o) {
    if (launching) return;
    const gone = () => !!(o.net && o.net.over); // (a multiplayer race given up while it loads, js/net.js: none of its later steps may touch the race started since)
    if (gone()) return;
    // (a circuit no list offers any more, reached by its id: its code and data first, js/defaults.js)
    const old = oldData(o.track);
    if (old) {
      launching = true;
      old.then(() => { launching = false; launch(o); }, err => { launching = false; console.warn('circuit could not be loaded', err); if (Game.state === 'menu') UIm.go('main'); else Game.quitToMenu(); }); // (the menu's card says why, js/ui.js)
      return;
    }
    launching = true;
    if (F1.Offline) F1.Offline.hold(true); // (the background download waits for the race: js/offline.js)
    store.set('slip_next', { track: o.track, champ: o.round != null ? (Game.flow.career ? 'career' : 'champ') : null }); // (likelyNext)
    const def = Tracks.byId(o.track);
    if ((def.gen || def.light) && F1.LearnJob) F1.LearnJob.restore(def.id);
    Audio.ui.select();
    const fade = document.getElementById('fade');
    fade.classList.add('on');
    // The loading screen goes up before the circuit is built: building one (a whole town for
    // Mont-Aurele and the generated city circuits) holds the page for seconds, and it used to do
    // so behind the black of the fade. Now the card is on screen first, the circuit is built
    // behind it, and its numbers, map and scene follow.
    const showLoading = () => {
      if (gone()) return;
      setState('loading');
      // a restart comes here straight from the race: its HUD must not show over the loading screen
      document.getElementById('hud').classList.add('off');
      Game.paused = false;
      const R0 = Object.assign({}, Game.raceDefaults, o.over || {});
      UIm.go('loading', {
        def, tr: null, round: o.round, total: Tracks.calendar(Game.champ).length, mode: o.mode, ttHandling: o.ttHandling, quali: o.quali, practice: o.practice, daily: !!o.daily, net: !!o.net, span: o.net && o.net.span,
        laps: o.mode === 'tt' ? null : R0.laps, best: Game.bestLap(def.id, o.mode === 'arcade' || (o.mode === 'tt' && o.ttHandling !== 'sim') ? 'arcade' : 'sim'),
        team: F1.Data.TEAMS[Game.flow.team || 0], driver: F1.Data.TEAMS[Game.flow.team || 0].drivers[Game.flow.driver || 0],
      });
      document.getElementById('shade').className = 'load';
      fade.classList.remove('on');
    };
      const build = () => {
        if (gone()) return;
        // a weekend times the AI's laps once, here behind the loading screen (and before the
        // session's own race resets the track's rubber)
        if ((o.quali != null || o.practice) && Game.weekend && !Game.weekend.ai) aiBaseTimes();
        const cfg = cfgFromFlow(o);
        if (o.net) o.net.cfg(cfg); // (multiplayer: the settings the session has agreed on)
        // (the automatic quality's heavier changes, held back through the last race)
        { const was = heavyStep; autoHeavy(); if (heavyStep !== was && R3ok) R3.setQuality(autoGfx()); }
        const tB = performance.now();
        const race = raceFor(o, cfg);
        U.measure('race: build', tB);
        // (the race's own thread builds its copy of the circuit meanwhile: started as the race began, the
        // page ran the physics itself on the grid until it was ready)
        if (simWanted() && race.mode !== 'tt') { simLink = F1.SimWorker.link(race); if (simLink) F1.SimWorker.Link.onFail = l => { if (l === simLink) simLink = null; }; }
        // hold the shot: continue on Enter once ready, or by itself after a few seconds
        let went = false;
        const goRace = () => {
          if (went || gone()) return;
          // (loaded in a hidden tab: the race starts when the game is looked at again, not unseen)
          if (document.hidden && !o.net) { const vis = () => { if (document.hidden) return; document.removeEventListener('visibilitychange', vis); setTimeout(goRace, 300); }; document.addEventListener('visibilitychange', vis); return; }
          went = true;
          if (F1.Offline) F1.Offline.hold(false);
          fade.classList.add('on');
          setTimeout(() => {
            if (gone()) { fade.classList.remove('on'); return; }
            load.on = false;
            enterRace(race, o);
            if (race.flying) holdT = FADE_S; // (its car is at speed already: not while nobody can see the road)
            fade.classList.remove('on');
            launching = false;
          }, 380);
        };
        // the circuit's reflection copy (js/r3-reflect.js: made once, then kept by the browser), then
        // straight on as soon as everything is loaded
        const el = document.querySelector('#scr-loading .ld-learn');
        const shown = p => { loadAt(0.45 + 0.35 * p); if (!el) return; el.style.setProperty('--p', p); el.textContent = `PREPARING REFLECTIONS  ${Math.round(p * 100)}%`; el.classList.toggle('on', p < 1); };
        // (and every shader this circuit and its twenty cars use, compiled here and not on the grid:
        // done on first draw, it was a second of stalls in the race's first frames)
        // (each part's time on the performance timeline, for tools/loadbench.py)
        let tP = performance.now();
        const lap = name => { U.measure('race: ' + name, tP); tP = performance.now(); };
        // (side by side: the cars' probe programs no longer wait for the copy, see probeTex)
        const t0 = performance.now();
        const refl = Promise.resolve(R3ok && R3.prepareReflections ? R3.prepareReflections(shown) : null).catch(() => {}).then(() => U.measure('race: reflections', t0));
        const pc = Promise.resolve(R3ok ? R3.precompile(race.cars, race) : null).catch(() => {}).then(() => U.measure('race: shaders', t0));
        Promise.all([refl, pc])
          .then(() => { if (gone()) return null; tP = performance.now(); if (R3ok && R3.probeKeepWarm) R3.probeKeepWarm(); load.ready = true; return settle(); }).catch(() => {})
          // (and no other build of shaders still running, a graphics setting changed just before the start or the automatic
          // quality's step: nothing is drawn until it ends, and the race began behind a black screen for as long as it took)
          .then(async () => { const tb = performance.now(); while (R3ok && R3.building && R3.building() && performance.now() - tb < 150000) await U.wait(30); })
          .then(() => { if (gone()) return null; lap('settle'); return firstFrames(race); }).catch(e => console.warn('first pictures', e))
          .then(() => { if (gone()) return; lap('first pictures'); shown(1); loadAt(1); if (o.net) o.net.loaded(race, simLink).then(goRace, () => {}); else U.later(goRace, 300); });
      };
      // a procedural circuit the AI has not learned yet: the race waits for it, with no way past,
      // so nobody ever races the unlearned AI
      const afterBuild = () => {
      if (gone()) return;
      if (F1.LearnJob && F1.LearnJob.stopDeep) F1.LearnJob.stopDeep(); // (a deep training would take the race's threads; the best plan so far is kept)
      const st = (def.gen || def.light || def.imported) && F1.LearnJob ? F1.LearnJob.status(def.id) : null;
      if (st && st.state !== 'done' && !(o.net && !o.net.host)) { // (a guest's machine drives no AI)
        const el = document.querySelector('#scr-loading .ld-learn');
        const show = s => {
          if (s.id === def.id) loadAt(0.3 + 0.12 * (s.p || 0));
          if (!el || s.id !== def.id) return;
          el.style.setProperty('--p', s.p || 0);
          el.textContent = `AI DRIVERS LEARNING THE CIRCUIT  ${Math.round((s.p || 0) * 100)}%`;
          el.classList.add('on');
        };
        const off = F1.LearnJob.onChange(show);
        show(F1.LearnJob.status(def.id));
        const go = () => { netLearn = false; off(); if (el) el.classList.remove('on'); U.later(build, 60); };
        netLearn = !!o.net;
        // (a run that failed goes again; only after three does the race go ahead without it, as the
        // alternative is a loading screen that never ends)
        const learn = left => F1.LearnJob.start(def.id).then(() => {
          if (gone()) { off(); return; }
          if (F1.LearnJob.status(def.id).state === 'done' || !left) go(); else learn(left - 1);
        }, () => { if (gone()) off(); else if (left) learn(left - 1); else go(); });
        learn(2);
      } else U.later(build, 60);
    };
    U.later(() => {
      showLoading();
      // (two frames, so the card is painted, and the fade and the card's slide-in done, then the heavy
      // part, once the venue's sky and light probe are in)
      // (the circuit's numbers and map go up as soon as it is built; its world is built behind them
      // a few milliseconds at a time, so the map keeps moving)
      const busy = netBusy();
      (busy ? busy.then(() => gone() ? null : venueFor(def.id)) : venueFor(def.id)).then(() => gone() ? null : afterPaint(() => {
        if (gone()) return;
        const tL = performance.now();
        if (UIm.loadingTrack) UIm.loadingTrack(Race.getTrack(def.id));
        const built = buildWorldAsync(Race.getTrack(def.id)).catch(e => console.warn('stepped build failed, building whole', e));
        if (o.net) { netB = built; built.then(() => { if (netB === built) netB = null; }); }
        built.then(() => {
          if (gone()) return;
          startLoadScene(def.id, Game.flow.team || 0);
          U.measure('race: loading scene', tL);
          loadAt(0.3);
          afterBuild();
        });
      }), err => {
        // (a real circuit whose data could not be fetched, offline before it was ever downloaded:
        // back to the menu, not a loading screen that never ends)
        if (gone()) return;
        console.warn('circuit could not be loaded', err);
        launching = false;
        if (F1.Offline) F1.Offline.hold(false);
        Game.quitToMenu();
        if (err && err.code === 'gone') UIm.go('acImport', { gone: err.message }); // (an imported track the browser has cleared)
      });
    }, 380);
  }
  // Loading leaves some hundreds of megabytes of used-up working data behind, and the browser cleared
  // it when it next ran out of room: about a minute into the race, half a second in which nothing
  // moved. It is cleared here instead, behind the loading screen: room is taken and dropped again
  // until the browser collects (seen by an object of ours being collected), in small steps, so it
  // can do most of the work alongside. Where it cannot be seen, or does not come, 2.5 seconds at most.
  let settleTok = typeof FinalizationRegistry !== 'undefined' ? { n: 0 } : null, settled = 0;
  const settleReg = settleTok ? new FinalizationRegistry(() => { settled++; }) : null;
  let SETTLE_GAP = 60; Game.setSettleGap = v => { SETTLE_GAP = v; }; // (tests)
  async function settle() {
    if (!settleReg) return;
    settleReg.register(settleTok, 1);
    const was = settled, t0 = performance.now();
    settleTok = null;
    // (a block at a time with time between: room taken while the collection is under way counts as in
    // use and outlives it; 12 ms apart, two or three blocks, up to 192 MB, went into the race that way,
    // for the browser to clear mid-race. Smaller blocks do not start a collection at all.)
    while (settled === was && performance.now() - t0 < 2500) {
      try { const b = new Uint8Array(64 << 20); b[0] = 1; } catch (e) { break; } // (no room: leave it)
      await U.wait(SETTLE_GAP);
    }
    Game.settleMs = Math.round(performance.now() - t0);
    settleTok = { n: settled };
  }
  // The race's first pictures, drawn behind the loading screen and finished by the graphics card before it goes. The first
  // one still sends textures and buffers to the card and builds whatever the preparation above has missed; drawn after the
  // loading screen was gone, the page stood on its black fade for as long as that took (8 seconds on Low in the rain at
  // night). The race itself stands still meanwhile: it only runs once Game.state is 'race'. Drawn until two in a row are
  // there and the last came quickly, eight at most.
  const cardDone = async () => {
    const gl = R3.renderer.getContext();
    if (!gl.fenceSync) return;
    const s = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0), t0 = performance.now();
    gl.flush();
    while (s && performance.now() - t0 < 60000) {
      await U.wait(8);
      const r = gl.clientWaitSync(s, 0, 0);
      if (r !== gl.TIMEOUT_EXPIRED) break; // (done, or the context is lost)
    }
    gl.deleteSync(s);
  };
  async function firstFrames(race) {
    if (!R3ok || !R3.renderer) return;
    load.hold = true; // (the loading scene is drawn no more: tick)
    const log = Game.firstMs = [];
    // (Low: the pictures its cars mirror are taken after the first frame, js/r3-mirrors.js warm; a second time where the sky's photo came late)
    let mirrorTries = 2;
    for (let k = 0, n = 0; k < 8 && n < 8; n++) {
      const t0 = performance.now();
      render(race, 1 / 60, 'chase');
      const t1 = performance.now();
      if (R3.building && R3.building()) { // (the picture asked for other shaders: they are built first, then it is drawn again)
        while (R3.building() && performance.now() - t1 < 150000) await U.wait(30);
        log.push([Math.round(performance.now() - t0), 'built']); k = 0; continue;
      }
      await cardDone();
      log.push([Math.round(t1 - t0), Math.round(performance.now() - t1)]);
      if (mirrorTries > 0) {
        mirrorTries = await R3.mirrorsWarm() ? 0 : mirrorTries - 1;
        k = 0;
        continue;
      }
      if (++k >= 2 && performance.now() - t0 < 120) break;
    }
  }
  // how far the loading is, for the picture behind it
  const loadAt = p => { if (F1.MenuBg) F1.MenuBg.progress(p); };
  // (in a hidden tab the browser paints nothing and runs no animation frames: waiting on them stopped
  // the loading until the game was looked at again. There is nothing to paint, so it goes on at once)
  const afterPaint = fn => {
    let done = false;
    const go = () => { if (done) return; done = true; document.removeEventListener('visibilitychange', vis); fn(); };
    const vis = () => { if (document.hidden) U.later(go, 0); };
    document.addEventListener('visibilitychange', vis);
    if (document.hidden) U.later(go, 0);
    else requestAnimationFrame(() => requestAnimationFrame(() => U.later(go, 480)));
  };

  // (the race after a multiplayer qualifying comes straight from the session before it, as a restart does)
  Game.eyes = on => { Game.spectate = on; }; // (a player of a room who has finished watches the others, js/netplay.js)
  Game.launchNet = o => { if (Game.state === 'race' || Game.state === 'results') { setBlur(false); if (F1.Viewer) F1.Viewer.stop(); if (mouse.on) setMouseSteer(false, true); Audio.stopRace(); } launch(o); };
  // (a multiplayer race that is given up while it loads: its thread goes, and what waited for it goes on)
  Game.launchStop = () => { launching = false; load.on = false; if (netLearn) { netLearn = false; F1.LearnJob.cancel(); } if (simLink && simLink.race === Game.pendingRace && simLink.race !== Game.race) { simLink.close(); simLink = null; } if (F1.Offline) F1.Offline.hold(false); };
  // What was driven in a race that is left before its end counts in the profile too.
  function countDriven() {
    const race = Game.race;
    if (!F1.Profile || !race || !race.player || Game.spectate || race.autoPlayer || race.scored) return;
    F1.Profile.addSession(race);
  }

  Game.restart = () => {
    if (Game.lastLaunch && Game.lastLaunch.net) return; // (a multiplayer race starts from its lobby only)
    countDriven();
    setBlur(false);
    if (F1.Viewer) F1.Viewer.stop();
    if (mouse.on) setMouseSteer(false, true);
    Audio.stopRace();
    if (Game.flow.kind === 'champ' && Game.champ && !(Game.lastLaunch && Game.lastLaunch.weekend)) launchRound();
    else if (!restartHere(Game.lastLaunch)) launch(Game.lastLaunch);
  };

  Game.quitToMenu = () => {
    setBlur(false);
    const net = Game.net; Game.net = null; if (net) net.left();
    if (!net) countDriven();
    if (F1.Viewer) F1.Viewer.stop();
    Game.spectate = false; Game.replay = null;
    if (mouse.on) setMouseSteer(false, true);
    Audio.stopRace();
    const fade = document.getElementById('fade');
    fade.classList.add('on');
    setTimeout(() => {
      document.getElementById('hud').classList.add('off');
      Game.paused = false;
      // (the race's circuit stays built: racing it again does not build it again)
      Game.race = null; setState('menu');
      // (the race's last picture goes: with its shaders still being built, after a change of the hour, no frame was drawn
      // for seconds and it stood behind the menus)
      if (R3ok) R3.wipe();
      document.getElementById('shade').className = 'on';
      if (net) net.home(); else UIm.go('main');
      Audio.musicStart();
      fade.classList.remove('on');
    }, 380);
  };

  // Grain tile for the pause screen: random grey pixels at low alpha. Over a blurred,
  // dimmed frame it breaks 8-bit brightness steps (banding) into invisible texture.
  (function makeGrain() {
    const g = document.createElement('canvas');
    g.width = g.height = 192;
    const gx = g.getContext('2d'), img = gx.createImageData(192, 192), d = img.data;
    for (let i = 0; i < d.length; i += 4) { const v = Math.random() * 255; d[i] = d[i + 1] = d[i + 2] = v; d[i + 3] = 14; }
    gx.putImageData(img, 0, 0);
    document.documentElement.style.setProperty('--grain', `url(${g.toDataURL()})`);
  })();

  // pause / menus over a race: blur and dim the frozen frame behind them
  function setBlur(on) {
    cv.classList.toggle('blur', on); // Gaussian blur of the frozen frame
    document.getElementById('gl').classList.toggle('blur', on);
    document.getElementById('hud').classList.toggle('blur', on);
  }
  Game.setBlur = setBlur;
  // the race stands still, for a menu over it
  function holdRace() {
    Game.paused = true;
    Game.pitMenu = false;
    HUD.pit(null);
    document.getElementById('shade').className = 'pause';
    unlockMouse();
    if (Game.net) Game.net.menu(true); else setBlur(true);
    if (F1.Viewer) F1.Viewer.hide(true);
  }
  function pause() {
    if (Game.state !== 'race') return;
    holdRace();
    UIm.go('pause', { race: Game.race });
  }
  Game.pause = pause;
  Game.showPause = () => UIm.go('pause', { race: Game.race });
  // the pause screen again, after a replay watched from it
  Game.backToPause = () => { if (F1.Viewer) F1.Viewer.hide(true); Game.paused = true; document.getElementById('shade').className = 'pause'; setBlur(true); UIm.go('pause', { race: Game.race }); };
  Game.backToResults = screen => { document.getElementById('shade').className = 'full'; screen(); };
  function letGo() {
    setBlur(false);
    if (Game.net) Game.net.menu(false);
    if (F1.Viewer) F1.Viewer.hide(false);
    Game.paused = false;
    if (mouse.on) { mouse.v = 0; lockMouse(); }
    UIm.hide();
    document.getElementById('shade').className = '';
  }
  // (there is no driving on in a wreck, whichever menu asks for it)
  Game.resume = () => { if (Game.wrecked) wreckEnd(); else letGo(); };

  // ---------- a wreck in a time trial ----------
  // The car has retired, or rolls on with nothing to drive it: a moment to take it in, then the end of the session
  // (js/ui.js S.ttend) with the restart in focus.
  const WRECK_STOOD_S = 1.5, WRECK_ROLLING_S = 3;
  let droveAt = 0; // (the race time at which the car last had drive)
  Game.wrecked = false;
  function wreckOver(race) {
    const p = race.player, failed = p.dm && p.dm.failed;
    // (with a wheel gone it still drives, as long as its driver wants to)
    if (!failed || (failed !== 'ENGINE' && p.ctl.throttle > 0)) droveAt = race.time;
    return (retireT > 0 && race.time - retireT > WRECK_STOOD_S) || race.time - droveAt > WRECK_ROLLING_S;
  }
  function wreckEnd() {
    Game.wrecked = true;
    holdRace();
    UIm.go('ttend', { race: Game.race });
  }

  // ---------- flashback ----------
  // Hold the key: the race runs backwards (the replay recording, shown on the live cars) as far as
  // the snapshots go; let go and the race restarts from there, in slow motion for a moment so the
  // driver can get hold of it. A tap keeps it rewinding until the key is pressed again. In a time
  // trial there is no limit, but it costs the lap (js/race.js trialBack). Qualifying and practice have
  // none: there the lap is the point. js/flashback.js has the state.
  const fb = { ring: null, P: null, left: 0, used: 0, slowT: 0, t0: 0, held: false };
  const FB_RATE = 2.2, FB_SLOW = 1.6, FB_HOLD = 280, FB_LEAST_S = 0.8;
  Game.fb = fb;
  const fbEl = () => document.getElementById('fb');
  function fbSetup(race) {
    const set = Game.raceDefaults.flashbacks == null ? 5 : Game.raceDefaults.flashbacks, v = race.mode === 'tt' ? 'inf' : set;
    const can = F1.Flashback && !race.net && !Game.spectate && !race.practice && race.quali == null && v !== 0;
    // (alone on the road nobody asks who passed a place first: a list that grows for as long as a time trial lasts, up to
    // an hour and more, and made every snapshot bigger)
    fb.ring = can ? new F1.Flashback.Ring(race, { step: 0.25, span: 30, leave: race.mode === 'tt' ? 'firstPass' : null }) : null;
    fb.left = v === 'inf' ? Infinity : +v; fb.used = 0; fb.slowT = 0; fb.P = null;
  }
  Game.fbCan = () => !!(fb.ring && fb.left > 0);
  // whether enough was driven to go back to
  function fbReaches() {
    const race = Game.race;
    return race.green && !race.player.finished && race.time - fb.ring.oldest() >= FB_LEAST_S && Game.canReplay();
  }
  // out of a wreck: from its screen into the rewind, which ends on the road or, called off, on that screen again
  Game.canUnwreck = () => Game.fbCan() && fbReaches();
  Game.unwreck = () => {
    letGo();
    fbStart();
  };
  const fbHeld = () => keys.has('Backspace') || Game.padBack;
  function fbHint() {
    const pad = Game.usingPad, go = `<em>${pad ? 'A' : 'ENTER'}</em> to drive from here.`, cancel = `<em>${pad ? 'B' : 'ESC'}</em> cancels`;
    const text = Game.mobile() ? 'Tap to drive from here' : `${fb.held ? 'Let go to drive from here.' : go} ${cancel}`;
    fbEl().querySelector('small').innerHTML = text;
  }
  function fbStart() {
    const race = Game.race, r = fb.ring;
    if (!r || Game.state !== 'race' || Game.paused) return;
    if (fb.left <= 0) { HUD.message('NO FLASHBACKS LEFT', 'yellow', '', 1.6); Audio.chime(false); return; }
    if (!fbReaches()) return;
    Game.pitMenu = false;
    HUD.pit(null);
    const P = fb.P = new F1.Replay.Player(race.rec);
    P.T = P.T1; P.locate(); P.rate = -FB_RATE; P.playing = true;
    P.minT = Math.max(r.oldest(), P.T0);
    fb.t0 = performance.now();
    fb.held = !Game.mobile() && fbHeld();
    fbHint();
    setState('rewind');
    document.body.classList.add('rewinding');
    fbEl().classList.add('on');
    Audio.chime(true);
  }
  function fbTick(dt) {
    const P = fb.P, race = Game.race;
    P.advance(dt);
    if (P.T <= P.minT) { P.T = P.minT; P.locate(); P.playing = false; }
    P.apply();
    const now = P.T1 - P.T, span = Math.max(0.01, P.T1 - P.minT), e = fbEl();
    e.querySelector('i').style.transform = `scaleX(${U.clamp(now / span, 0, 1).toFixed(3)})`;
    e.querySelector('b').textContent = '-' + now.toFixed(1) + ' S';
    updateCamera(dt, race.player, Game.settings.camera);
    Audio.updateRace(race, race.player, cam, true);
    if (fb.held && !fbHeld()) {
      if (performance.now() - fb.t0 > FB_HOLD) fbEnd(true);
      else {
        fb.held = false;
        fbHint();
      }
    }
  }
  // on a phone a tap anywhere ends the rewind (not the tap that began it)
  window.addEventListener('pointerdown', () => { if (Game.state === 'rewind' && Game.mobile() && performance.now() - fb.t0 > 300) fbEnd(true); });
  // what the 3D model shows of a car's damage, to tell if it went back to before a hit
  const hurtSig = c => (c.dm ? c.dm.hits.length + '/' + (c.dm.soft ? c.dm.soft.ver : 0) + '/' + Object.keys(c.dm.off).length : (c.wingDmg || 0));
  function fbEnd(go) {
    const P = fb.P, race = Game.race, r = fb.ring;
    P.restore();
    fb.P = null;
    setState('race');
    document.body.classList.remove('rewinding');
    fbEl().classList.remove('on');
    if (!go) {
      if (Game.wrecked) wreckEnd();
      return;
    }
    const was = race.cars.map(hurtSig), lapWas = race.player.lap;
    const trial = race.mode === 'tt', back = () => r.rollback(P.T), s = trial ? Race.trialBack(race, back) : back();
    if (!s) return;
    Game.wrecked = false;
    race.rec.rewind(s.t);
    race.cars.forEach((c, k) => { if (hurtSig(c) !== was[k] && R3ok) R3.dropCar(c); });
    if (R3ok) R3.trimDebris(s.t); // (what broke after the moment it went back to is gone; earlier pieces go on from where they were)
    const p = race.player;
    if (lapWas !== p.lap) trace.cur = []; else trace.cur.length = Math.min(trace.cur.length, Math.floor((Math.max(0, p.dist) % race.track.L) / 10) + 1);
    if (finishT > s.t) finishT = 0;
    if (retireT > s.t) retireT = 0;
    evIdx = 0; acc = 0;
    snapPoses(race);
    fb.left--; fb.used++;
    fb.slowT = FB_SLOW;
    if (trial && p.dist > 0) HUD.message('FLASHBACK', 'yellow', 'LAP INVALIDATED', 2.2);
    else HUD.message('FLASHBACK', 'blue', fb.left === Infinity ? '' : fb.left === 0 ? 'THAT WAS THE LAST ONE' : fb.left + ' LEFT', 1.6);
    if (F1.Hints) F1.Hints.note('flashback');
  }

  // ---------- replay ----------
  // back: reopens the screen the replay was started from
  Game.canReplay = () => !!(Game.race && Game.race.rec && Game.race.rec.count() > F1.Replay.HZ * 2);
  Game.watchReplay = back => {
    const race = Game.race;
    if (!Game.canReplay()) return;
    if (mouse.on) setMouseSteer(false, true);
    Game.replayBack = back;
    Game.replayFrom = Game.state;
    Game.replay = new F1.Replay.Player(race.rec);
    setState('replay');
    UIm.hide();
    setBlur(false);
    document.getElementById('shade').className = '';
    document.getElementById('hud').classList.add('off');
    HUD.pit(null);
    if (Game.replayFrom !== 'race') Audio.startRace();
    const me = race.player;
    F1.Viewer.start('replay', race, { player: Game.replay, mode: Game.spectate ? 'tv' : Game.settings.camera, focusId: me ? me.id : race.cars[0].id, director: false, onExit: () => exitReplay() });
  };
  function exitReplay() {
    const P = Game.replay;
    if (!P) return;
    P.restore();
    Game.replay = null;
    F1.Viewer.stop();
    if (Game.spectate && Game.replayFrom === 'race') F1.Viewer.start('spectate', Game.race, { director: true, mode: 'tv', onExit: () => pause() });
    if (Game.replayFrom !== 'race') Audio.stopRace();
    setState(Game.replayFrom === 'race' ? 'race' : 'results');
    // (the replay took the HUD away: the race that goes on gets it back)
    if (Game.state === 'race') document.getElementById('hud').classList.toggle('off', !Game.hudOn || Game.spectate);
    if (Game.replayBack) Game.replayBack();
  }
  Game.exitReplay = exitReplay;

  function showResults() {
    const race = Game.race;
    if (mouse.on) setMouseSteer(false, true);
    if (F1.Viewer) F1.Viewer.stop();
    setState('results');
    Audio.stopRace();
    Audio.musicStart();
    document.getElementById('hud').classList.add('off');
    document.getElementById('shade').className = 'full';
    if (F1.Hints) F1.Hints.hide();
    const st = race.stats || {};
    const scored = F1.Profile && !Game.spectate && !race.net && !race.scored ? F1.Profile.addRace(race, { flashbacks: fb.used, walls: st.walls, hits: st.hits, daily: Game.lastLaunch && Game.lastLaunch.daily }) : null;
    race.scored = race.scored || scored;
    UIm.go('results', { race, scored: race.scored, flashbacks: fb.used, stats: st });
  }

  Game.champContinue = () => {
    const ch = Game.champ, race = Game.race;
    race.result.forEach((c, k) => {
      const r = ch.table[c.driver.code];
      if (!r) return;
      r.pts += c.points || 0;
      if (k === 0) r.wins++;
      if (k < 3) r.pods++;
    });
    const final = ch.round >= Tracks.calendar(ch).length - 1;
    if (ch.career) careerScore(ch, race);
    // (a title is a title, in a career season too)
    if (final && F1.Profile) { const top = Object.values(ch.table).sort((a, b) => b.pts - a.pts)[0]; if (top && top.player) ch.titleWon = F1.Profile.champion(); }
    if (ch.career && final) { ch.offers = true; store.set(SLOT.career, { v: 1, cal: ch.cal, round: ch.round, table: ch.table, quali: !!ch.quali, flow: Game.flow, career: ch.career, offers: true }); UIm.go('standings', { final }); return; }
    // (saved as the round to come, once this one is scored)
    const slot = ch.career ? SLOT.career : SLOT.champ;
    if (final) store.set(slot, null); else store.set(slot, { v: 1, cal: ch.cal, round: ch.round + 1, table: ch.table, quali: !!ch.quali, flow: Game.flow, career: ch.career || null });
    UIm.go('standings', { final });
  };
  // A career and a championship are saved apart: starting one never touches the other.
  // (Saves from before the split kept both in one slot; a career found there moves to its own.)
  const SLOT = { champ: 'slip_champ', career: 'slip_career' };
  function saveChamp() { const ch = Game.champ; store.set(ch.career ? SLOT.career : SLOT.champ, { v: 1, cal: ch.cal, round: ch.round, table: ch.table, quali: !!ch.quali, flow: Game.flow, career: ch.career || null, offers: !!ch.offers }); }
  Game.champSaved = (kind = 'champ') => {
    const old = store.get(SLOT.champ, null);
    if (old && old.career) { if (!store.get(SLOT.career, null)) store.set(SLOT.career, old); store.set(SLOT.champ, null); }
    const c = store.get(SLOT[kind] || SLOT.champ, null);
    if (!isObj(c) || c.v !== 1 || !isObj(c.table) || !(c.round >= 0 && c.round < Tracks.calendar(c).length)) return null;
    // (a save that is damaged past racing on is not offered)
    const L = Object.values(c.table), t = isObj(c.flow) && F1.Data.TEAMS[c.flow.team];
    if (!L.length || !L.every(isObj) || !t || (c.career && !isObj(c.career))) return null;
    for (const r of L) for (const k of ['pts', 'wins', 'pods']) r[k] = +r[k] || 0;
    if (c.career) { c.career.rep = +c.career.rep || 0; c.career.season = c.career.season | 0 || 1; }
    if (!t.drivers[c.flow.driver]) c.flow.driver = 0;
    return c;
  };
  Game.champResume = (kind = 'champ') => {
    const c = Game.champSaved(kind);
    if (!c) return;
    Game.flow = Object.assign({}, c.flow, { kind: 'champ' });
    Game.champ = { cal: c.cal, round: c.round, table: c.table, quali: c.quali, career: c.career || null, offers: !!c.offers };
    if (c.offers) { UIm.go('offers'); return; }
    launchRound();
  };
  Game.champNext = () => { if (launching) return; Game.champ.round++; saveChamp(); launchRound(); };

  // ---------- events -> HUD / audio ----------
  // the start's clutch on the device in use (the overtake control doubles as it on the grid)
  function clutchName() {
    const dev = Game.wheelDev;
    if (Game.inputSrc === 'wheel' && dev) return dev.prof && dev.prof.cal && dev.prof.cal.clu ? 'THE CLUTCH' : 'THE OVERTAKE BUTTON';
    if (Game.mobile()) return 'OVERTAKE';
    if (Game.usingPad) return 'A';
    return Game.keyName('drs') || 'SPACE';
  }
  function handleEvents(race) {
    const p = race.player;
    while (evIdx < race.events.length) {
      const e = race.events[evIdx++];
      const mine = e.car === p;
      switch (e.type) {
        case 'light': Audio.light(e.n); if (e.n === 1 && race.mode !== 'tt' && !race.autoPlayer && !Game.spectate) HUD.message('CLUTCH START', 'blue', 'HOLD ' + clutchName() + ' AND THE THROTTLE, LET GO AT LIGHTS OUT', 4); break;
        case 'start': if (mine) { if (e.bog) HUD.message('BOGGED DOWN', 'yellow', 'HOLD ' + clutchName() + ' WITH THE THROTTLE, LET GO AT LIGHTS OUT', 3); else HUD.message('REACTION ' + e.react.toFixed(3) + ' S', e.react < 0.25 ? 'green' : '', '', 1.8); } break;
        case 'go': Audio.go(); Audio.crowdRoar(1); if (race.mode !== 'tt') HUD.big('GO GO GO', '#2bd66b'); break;
        case 'fastest': HUD.message('FASTEST LAP', 'purple', `${e.car.driver.first} ${e.car.driver.last.toUpperCase()}  ${U.fmtTime(e.car.lastLap)}`); break;
        case 'lap':
          if (mine) {
            const done = Math.floor(p.dist / race.track.L);
            if (e.valid) {
              const best = Game.bestLap(race.track.id, race.handling);
              if (!best || e.lapTime < best) { store.set(bestKey(race.track.id, race.handling), e.lapTime); }
            }
            if (race.mode !== 'tt' && !race.byLap && done === race.laps - 1) HUD.message('FINAL LAP', 'blue', 'LAP ' + race.laps + ' OF ' + race.laps);
            else HUD.message('LAP ' + (done), e.valid && p.bestLap === e.lapTime ? 'green' : '', U.fmtTime(e.lapTime) + (e.valid ? '' : '  DELETED'));
            if (e.valid && p.bestLap === e.lapTime) trace.best = trace.cur.slice();
            trace.cur = [];
          }
          break;
        case 'warn': case 'deleted': if (mine) { HUD.message(e.text, 'yellow'); Audio.chime(false); } break;
        case 'penalty': if (mine) { HUD.message(e.text, 'red', e.other ? 'CONTACT WITH ' + nameOf(race, e.other) : '', 2.6, e.other ? whoOf(race, e.other) : ''); Audio.chime(false); } else if (e.other) HUD.message(nameOf(race, e.car) + '  +' + e.sec + ' SEC', 'yellow', 'CAUSING A COLLISION WITH ' + nameOf(race, e.other), 2.5, [whoOf(race, e.car), whoOf(race, e.other)]); break;
        // (the stewards, js/stewards.js: the player's own contacts; of the others only a penalty is told)
        case 'steward': if (mine || e.other === p) HUD.message(e.text, 'yellow', e.names, 2.5, [whoOf(race, e.car), e.other ? whoOf(race, e.other) : '']); break;
        case 'damage': if (mine) HUD.message('FRONT WING DAMAGE', 'red', 'BOX FOR A NEW NOSE'); break;
        case 'hardhit': if (mine) HUD.message('HARD HIT', 'yellow', 'THE ENGINE CUTS FOR A MOMENT', 1.4); break;
        case 'pitentry': if (mine) HUD.message('PIT LANE', 'blue', 'AUTOPILOT ENGAGED'); break;
        case 'pitdone': if (mine) { HUD.message('PIT STOP COMPLETE', 'green', p.compound.name + ' TYRES FITTED'); Audio.pitGuns(); } break;
        case 'engineer': if (mine && !race.byLap) { HUD.message('ENGINEER: BOX THIS LAP', 'red', Game.mobile() ? `${Car.COMPOUNDS[e.compound].name} TYRES  /  PIT, THEN PICK THEM` : Game.usingPad ? `${Car.COMPOUNDS[e.compound].name} TYRES  /  PRESS Y, THEN PICK THEM` : `${Car.COMPOUNDS[e.compound].name} TYRES  /  PRESS ${Game.keyName('pit')} THEN ${['S', 'M', 'H', 'I', 'W'].indexOf(e.compound) + 1}`, 4); Audio.chime(true); } break;
        case 'strategy': if (mine) HUD.message('STRATEGY', 'blue', planText(e.plan), 5); break;
        case 'pb': HUD.message('NEW PERSONAL BEST', 'purple', U.fmtTime(p.bestLap)); Audio.chime(true); break;
        case 'recover': if (mine) HUD.message('CAR RESET', ''); break;
        case 'chequered': HUD.big('CHEQUERED FLAG'); Audio.crowdRoar(1); break;
        case 'part': if (mine) { HUD.message('DAMAGE', 'red', e.text + ' LOST'); Audio.chime(false); } break;
        case 'failure': if (mine) { HUD.message(e.text, 'red', 'PULL OVER'); Audio.chime(false); } else HUD.message(nameOf(race, e.car) + '  ' + e.text, 'yellow', '', 2.5, whoOf(race, e.car)); break;
        case 'retire': if (mine) { HUD.message('RETIRED', 'red', '', 4); retireT = race.time; } else if (e.car) HUD.message(nameOf(race, e.car) + '  RETIRED', 'yellow', '', 2, whoOf(race, e.car)); break;
        case 'sc': HUD.big('SAFETY CAR', '#ffc400'); HUD.message('SAFETY CAR DEPLOYED', 'yellow', 'NO OVERTAKING  /  HOLD POSITION'); Audio.chime(false); break;
        case 'scin': HUD.message('SAFETY CAR IN THIS LAP', 'yellow', 'RESTART AT THE LINE'); break;
        case 'green': HUD.big('GREEN FLAG', '#2bd66b'); break;
        case 'incident': HUD.message('INCIDENT', 'yellow', e.text.replace('INCIDENT  ', race.net && e.car && race.net.man(e.car) ? '' : 'CAR ' )); break;
        case 'rain': HUD.message('RAIN STARTING', 'blue', 'CONSIDER INTERMEDIATE TYRES'); Audio.chime(true); break;
        case 'rainstop': HUD.message('RAIN HAS STOPPED', 'blue', 'TRACK DRYING'); break;
        case 'finish': if (mine) { HUD.message(Game.net && Game.net.word ? Game.net.word(race) : 'FINISHED P' + p.pos, p.pos <= 3 ? 'purple' : 'green', race.track.name.toUpperCase()); finishT = race.time; } break;
      }
    }
    // (read: Race.event drops the oldest of a full buffer, which an index into it would never see)
    race.events.length = 0; evIdx = 0;
  }

  // the pit panel: keys 1 to 5, or left, right and confirm on anything else, or a tap on the tyre
  const PIT_TYRES = ['S', 'M', 'H', 'I', 'W'];
  let pitSel = 1;
  const pitText = { advice: '', hint: '', sel: 'M', tyres: PIT_TYRES };
  function pitShow() { pitText.sel = PIT_TYRES[pitSel]; HUD.pit(Game.pitMenu ? pitText : null); }
  function pitMove(d) { pitSel = (pitSel + d + PIT_TYRES.length) % PIT_TYRES.length; pitShow(); }
  function pickTyre(comp) {
    const race = Game.race, p = race && race.player;
    if (!p || !Game.pitMenu) return;
    p.pitPlan = { compound: comp };
    p.brain.pit = { phase: 'approach', service: 2.4, served: false };
    simAct('set', p, ['pitPlan'], { compound: comp }); simAct('set', p, ['brain', 'pit'], { phase: 'approach', service: 2.4, served: false });
    Game.pitMenu = false;
    HUD.pit(null);
    HUD.message('BOX, BOX', 'red', `${Car.COMPOUNDS[comp].name} TYRES  /  THIS LAP`);
    Audio.chime(true);
  }
  HUD.onPick = pickTyre;

  function planText(p) {
    if (!p) return '';
    if (!p.stops.length) return 'NO STOP  /  ' + Car.COMPOUNDS[p.seq[0]].name;
    return p.seq.map(c => Car.COMPOUNDS[c].name).join(' > ') + '  /  BOX LAP ' + p.stops.map(k => k + (Game.race ? Game.race.player.lapTimes.length : 0)).join(', ');
  }
  Game.planText = planText;

  // ---------- main loop ----------
  let last = performance.now();
  let perf = { frames: 0, t: 0, fps: 0 };
  let booted = 0;
  // What the menu does not need comes in the background once it is up: the other venues' skies and
  // light probes (js/r3-textures.js), then the rest of the offline copy (js/offline.js; a race
  // loading meanwhile has the network to itself, launch holds it).
  let offlineRest = null;
  function offlineLater() {
    const rest = offlineRest;
    offlineRest = null;
    setTimeout(() => {
      Promise.resolve(R3ok && F1.R3T && F1.R3T.venuesLater ? F1.R3T.venuesLater() : null).catch(() => {})
        .then(() => rest && rest()).catch(e => console.warn('offline download:', e));
    }, 2000);
  }
  let frameFails = 0;
  // Asks the race's own thread (W, js/simworker.js) for n steps, with the player's controls for each. Gives how many it took: none
  // while the last answer is still on its way
  function askSteps(W, race, n, pad, wh) {
    const ctls = [];
    for (let s = 0; s < n; s++) {
      if (!Game.spectate) applyInput(race.player, DT, pad, wh);
      ctls.push(F1.SimWorker.input(race.player));
    }
    const sent = Math.max(0, W.frame(n, ctls).sent);
    acc -= sent * DT;
    return sent;
  }
  // (multiplayer: a host's race thread that is behind gets its next steps as soon as it is done, not with the next picture: js/net.js owing)
  let lastPad = null, lastWheel = null;
  Game.netMore = () => {
    const race = Game.race, N = Game.net, W = simLink;
    if (!N || !race || Game.state !== 'race') return;
    if (!W || W.race !== race || !W.usable || W.held || !W.canSend) return;
    const n = Math.min(N.most(), Math.floor(acc / DT));
    if (n > 0) N.asked(askSteps(W, race, n, lastPad, lastWheel));
  };
  // (multiplayer: a hidden window gets no frames, and its race goes on: js/net.js calls this from a timer)
  Game.netBeat = () => { const now = performance.now(); if (now - last < 90 || booted < 3) return; const dt = Math.min(0.1, (now - last) / 1000); last = now; try { tick(dt); } catch (e) { console.error(e); } };
  function frame(now) {
    // frame rate limit (advanced graphics): skip display refreshes until the next frame is due
    const cap = Game.settings.gfx.fpsCap;
    if (cap && booted >= 3 && now - last < 1000 / cap - 2) { requestAnimationFrame(frame); return; }
    const dt = Math.min(0.1, (now - last) / 1000);
    last = now;
    const PF = F1.Perf;
    if (PF) PF.frameBegin();
    const w0 = performance.now();
    try { tick(dt); frameFails = 0; } catch (err) {
      console.error(err);
      if (++frameFails === 30) HUD.message('SOMETHING WENT WRONG', 'red', 'THE GAME MAY NEED A RELOAD', 8);
    }
    CPU.last = performance.now() - w0;
    if (PF) PF.frameEnd();
    // the boot screen (index.html) goes once the first frames are on screen (the very first
    // one also compiles every shader, so it is slow)
    if (booted < 3 && G.__bootLog) G.__bootLog.push(['frame ' + (booted + 1), Math.round(performance.now()), R3ok && R3.renderer ? R3.renderer.info.programs.length : 0]);
    if (booted < 3 && ++booted === 3) { if (G.__bootDone) G.__bootDone(); if (G.__game) G.__game.ready = true; offlineLater(); }
    if (booted < 3) firstPics(); else requestAnimationFrame(frame);
  }
  // (the first three pictures end the loading screen, and a hidden page is given none: opened in a tab behind another, the
  // game stood on "Almost there" until it was looked at. There a timer draws them)
  function firstPics() {
    let done = false;
    const go = t => { if (done) return; done = true; document.removeEventListener('visibilitychange', vis); frame(t); };
    const vis = () => { if (document.hidden) U.later(() => go(performance.now()), 20); };
    document.addEventListener('visibilitychange', vis); vis();
    requestAnimationFrame(go);
  }

  // ---- pose interpolation between fixed physics steps ----
  function snapPoses(race) {
    for (const c of race.cars) savePose(c._pp || (c._pp = {}), c);
  }
  // (max over 1: the poses carried on past the last step, while the sim's thread's answer is on its way)
  let scAhead = 0; // (and the safety car, which keeps no earlier pose: that much of a step on from its last, js/render3d.js scMove)
  const _drawn = { x: 0.5, y: 0.5, h: 0.5 };
  function blendPoses(race, a, max = 1) {
    if (window.__noInterp) return;
    a = Math.max(0, Math.min(max, a));
    scAhead = (a - 1) * DT;
    // (each car keeps its one record of the real pose, marked on while the blend stands in for it; the
    // fields by name: made each frame, and read through a field name in a variable, it was a new object
    // and a new list per car a frame and a fresh number for every value)
    for (const c of race.cars) {
      const q = c._pp; if (!q || (c.x - q.x) ** 2 + (c.y - q.y) ** 2 > 25) { if (c._real) c._real.on = false; continue; } // teleported: no blend
      const r = c._real || (c._real = { on: false, x: 0.5, y: 0.5, h: 0.5, zh: 0.5, pitch: 0.5, roll: 0.5 });
      savePose(r, c); r.on = true;
      // (multiplayer: past the last step with the speed it was gaining, js/netsim.js drawn: straight on, a car beside one's own moved to and fro by centimetres whenever an answer was late)
      if (Game.net) { const o = F1.NetSim.drawn(_drawn, q, r, c._dm || (c._dm = {}), a, Game.net.steps0()); c.x = o.x; c.y = o.y; c.h = o.h; } else {
      c.x = q.x + (c.x - q.x) * a; c.y = q.y + (c.y - q.y) * a;
      c.h = q.h + U.wrapAngle(c.h - q.h) * a; }
      c.zh = q.zh + (c.zh - q.zh) * a; c.pitch = q.pitch + (c.pitch - q.pitch) * a; c.roll = q.roll + (c.roll - q.roll) * a;
    }
  }
  function restorePoses(race) {
    scAhead = 0;
    for (const c of race.cars) { const r = c._real; if (r && r.on) { c.x = r.x; c.y = r.y; c.h = r.h; c.zh = r.zh; c.pitch = r.pitch; c.roll = r.roll; r.on = false; } }
  }
  function savePose(q, c) { q.x = c.x; q.y = c.y; q.h = c.h; q.zh = c.zh; q.pitch = c.pitch; q.roll = c.roll; }

  function tick(dt) {
    showTouch();
    const PF = F1.Perf, part = PF ? PF.part : () => {};
    let tp = PF ? PF.t0() : 0;
    perf.frames++; perf.t += dt;
    if (perf.t > 1) { perf.fps = perf.frames / perf.t; perf.frames = 0; perf.t = 0; }
    const pad = pollPad();
    const wh = pollWheel(dt);
    lastPad = pad; lastWheel = wh;
    tp = part('input', tp);
    // (N: a multiplayer race, js/net.js. It keeps its own time and never stands still, a menu over it or not)
    const race = Game.race, N = Game.net, paused = Game.paused && !N;
    // the worker holds whenever the race does not run live: the page's copy is the race meanwhile
    if (simLink && (simLink.race !== race || Game.state !== 'race' || paused)) simLink.hold();
    // behind the menus and the loading screen: the slats (js/menubg.js). Team and driver select show
    // the car instead, in the showroom (js/r3-showroom.js), where there is a 3D renderer.
    const showroom = Game.state === 'menu' && Game.show && R3ok && F1.R3Show;
    if (F1.MenuBg) F1.MenuBg.set(Game.state === 'loading' ? 'load' : Game.state === 'menu' && !showroom ? 'menu' : null, showroom);
    if (race && Game.state === 'race' && !paused) {
      // (just after a flashback the race eases back up to speed)
      let flow = 1;
      if (fb.slowT > 0) { fb.slowT -= dt; flow = U.lerp(1, 0.3, U.clamp(fb.slowT / FB_SLOW, 0, 1)); }
      if (holdT > 0) {
        holdT -= dt;
        flow = 0;
      }
      acc += N ? N.due(acc) : dt * flow;
      let n = 0;
      // after a slow frame the race catches up at most this many steps. On the potato and rock presets
      // (phones) it is low: catching up there spirals (more steps, a slower frame, more steps), a touch
      // of slow motion does not
      const maxSteps = N ? 240 : Game.settings.gfx.catchup || 40;
      const tSim = PF ? PF.t0() : 0;
      // on the sim's own thread: this frame's steps (and the player's controls for each) are asked
      // for, the answer to the last request is drawn (js/simworker.js)
      const W = simLink && simLink.race === race && simLink.usable ? simLink : null;
      if (W) {
        W.run();
        const want = Math.min(N ? N.most() : maxSteps, Math.floor(acc / DT));
        n = askSteps(W, race, W.canSend ? want : 0, pad, wh);
        if (PF) for (let s = 0; s < n; s++) PF.step();
        if (N) N.asked(n); else if (acc > maxSteps * DT) acc = maxSteps * DT; // (a worker that falls behind: the race slows rather than piling up steps)
      } else while (acc >= DT && n < maxSteps) {
        if (!Game.spectate) applyInput(race.player, DT, pad, wh);
        snapPoses(race);
        Race.step(race, DT);
        if (PF) PF.step();
        acc -= DT; n++;
      }
      if (PF) PF.add('sim', tSim);
      tp = PF ? PF.t0() : 0;
      if (N && !W) N.asked(n); else if (!W && n >= maxSteps) acc = 0;
      // the replay recorder: every car, twenty times a second
      if (race.rec) { race.rec.capture(); for (const f of race.fx) race.rec.contact(f); }
      if (fb.ring && race.green && !race.done) fb.ring.capture();
      tp = part('recorder', tp);
      // effects
      for (const c of race.cars) carEffects(c, dt);
      for (const f of race.fx) {
        impactFx(f);
        if (race.stats && (f.car === race.player || f.other === race.player)) {
          const st = race.stats;
          if (f.type === 'wall' && f.power > 3 && race.time - st.wallT > 1.5) { st.wallT = race.time; st.walls++; if (F1.Hints) F1.Hints.wall(race, f); }
          if (f.type === 'car' && f.power > 3 && race.time - st.hitT > 1.5) { st.hitT = race.time; st.hits++; if (F1.Hints) F1.Hints.wall(race, f); }
        }
        if (f.type === 'break' && f.car === race.player) Audio.crack(f.power);
        if (f.car === race.player || f.other === race.player) { Audio.impact(f.power); cam.shake = Math.min(1.2, cam.shake + f.power / 20); }
        else if (f.power > 3 && f.x != null) { const L = race.lodFocus || race.player; if (L) Audio.impactAt(f.x, f.y, L.x, L.y, f.power); }
      }
      race.fx.length = 0;
      stepFx(dt);
      tp = part('effects', tp);
    }
    if (race && Game.state === 'race' && Game.spectate) {
      // spectating: the viewer follows whoever it likes; the race ends with the last car home
      const focus = F1.Viewer.focus(race);
      race.lodFocus = focus;
      if (!paused) {
        F1.Viewer.update(race, dt);
        handleEvents(race);
        if (race.done) showResults();
      }
      Audio.updateRace(race, focus, { mode: F1.Viewer.V.mode }, paused);
    } else if (race && Game.state === 'rewind') {
      fbTick(dt);
    } else if (race && Game.state === 'replay' && Game.replay) {
      const P = Game.replay;
      P.advance(dt);
      P.apply();
      // spray in a replay, from the recorded speeds and the recorded wetness
      if (P.playing && R3ok && race.wet) { const cp = R3.camera.position; for (const c of race.cars) if ((c.x - cp.x) ** 2 + (c.y - cp.z) ** 2 < 260 * 260) spray(c, dt * Math.abs(P.rate), race.wet); }
      stepFx(P.playing ? dt * Math.abs(P.rate) : 0);
      F1.Viewer.update(race, dt);
      Audio.updateRace(race, F1.Viewer.focus(race), { mode: F1.Viewer.V.mode }, !P.playing || Math.abs(P.rate) < 0.2);
    } else if (race && Game.state === 'race') {
      const p = race.player;
      if (!paused) {
        handleEvents(race);
        if (R3ok && Game.settings.autoQ !== false && !document.hidden) { cpuStep(dt); drsStep(dt); autoStep(dt); }
        tp = part('events', tp);
        // lap delta against the best lap trace (10 m resolution)
        if (race.green && p.dist > 0) {
          const k = Math.floor((p.dist % race.track.L) / 10);
          const tl = race.time - p.lapStart;
          if (trace.cur.length <= k) trace.cur[k] = tl;
        }
        let delta = null;
        if (trace.best && race.green && p.dist > 0) {
          const k = Math.floor((p.dist % race.track.L) / 10);
          if (trace.best[k] != null) delta = (race.time - p.lapStart) - trace.best[k];
        }
        tp = part('events', tp);
        updateCamera(dt, p, Game.settings.camera);
        cam.mode = Game.settings.camera;
        tp = part('camera', tp);
        HUD.update(race, p, dt, Game.settings, { delta });
        tp = part('hud', tp);
        if (F1.Hints && !Game.spectate) F1.Hints.update(race, p, dt);
        tp = part('hints', tp);
        if (mouse.on) HUD.mouse(mouseBar());
        HUD.map(Game.world, race);
        tp = part('minimap', tp);
        // the flag, or a car that will not go on: a few seconds to take it in, then the results
        if (N) { if (race.done && race.result && !N.part) showResults(); } else if (((finishT > 0 && race.time - finishT > 5) || (retireT > 0 && race.time - retireT > 4)) && Game.state === 'race' && !sessionOf(race) && race.mode !== 'tt') {
          Race.classifyRest(race);
          showResults();
        } else if (race.done && Game.state === 'race' && (p.finished || p.retired)) showResults();
        if (retireT > 0 && !N && race.time - retireT > 4 && Game.state === 'race' && !race.qDone && sessionOf(race)) {
          race.qDone = true;
          endQuali();
        }
        if (race.mode === 'tt' && !sessionOf(race) && Game.state === 'race' && wreckOver(race)) wreckEnd();
        // qualifying: the session ends after its laps (the chequered flag on the last one)
        if (sessionOf(race) && Game.state === 'race' && !race.qDone && p.lapTimes.length >= sessionOf(race).laps) {
          race.qDone = true;
          HUD.message('SESSION COMPLETE', 'purple', p.bestLap ? 'BEST  ' + U.fmtTime(p.bestLap) : 'NO TIME SET', 2.5);
          setTimeout(endQuali, 2600);
        }
      }
      tp = part('results', tp);
      Audio.updateRace(race, p, cam, paused);
      tp = part('audio', tp);
    }
    if (showroom) { clearOverlay(); F1.R3Show.render(dt, F1.Data.TEAMS[Game.show.team], Game.show.driver); }
    else if (Game.state === 'loading' && load.on) { if (!load.hold) { stepLoadScene(dt); drawLoadScene(dt); } }
    else if (race && Game.state !== 'menu' && !(N && document.hidden)) {
      // draw the cars where they are between the last two fixed physics steps, not where the
      // last step left them: the number of steps per frame varies, and so would the motion
      const live = Game.state === 'race' && !paused;
      // (on the sim's own thread the copy drawn is the frame before's: js/simworker.js drawAt)
      const WD = live && simLink && simLink.race === race && simLink.usable && !simLink.held ? simLink : null;
      tp = part('other', tp);
      if (live) { if (WD) blendPoses(race, WD.drawAt(acc / DT), 12); else blendPoses(race, acc / DT); }
      tp = part('poses', tp);
      const viewing = Game.state === 'replay' || (Game.state === 'race' && Game.spectate);
      render(race, Game.state === 'replay' ? (Game.replay.playing ? dt * Math.abs(Game.replay.rate) : 0) : dt, viewing ? 'view' : 'chase');
      if (live) restorePoses(race);
    }
  }

  // ---------- settings ----------
  // ---------- automatic graphics ----------
  // Settings > Auto quality. While a race runs the frame rate is measured; when it stays under the
  // target the game takes the next step down this ladder, on top of whatever preset is chosen, and
  // says so once. The step is kept for the next session; choosing a preset starts again from 0.
  const LADDER = [{}, { ssao: false, shafts: false }, { ssao: false, shafts: false, motion: false, msaa: 2, scale: 0.85 },
    { ssao: false, shafts: false, motion: false, msaa: 0, scale: 0.75, shadows: 'low', grass: false, bloom: false },
    { ssao: false, shafts: false, motion: false, msaa: 0, scale: 0.65, shadows: 'low', grass: false, bloom: false, post: false, lite: true }];
  const AQ = { t: 0, n: 0, low: 0, ceil: 9, wait: 12 };
  const LOW_SCALE = (a, b) => (a < b ? a : b), SHADOW = ['off', 'low', 'medium', 'high', 'ultra'];
  // Dynamic resolution, the first thing given up when the frame rate dips: the render scale moves
  // in small steps (down to 67% of the chosen scale) once a second, before any effect is turned
  // off. Going back up is a probe: after a few good seconds it tries a step up, and a probe that
  // costs the frame rate is undone and the next one waits twice as long (a 60 Hz screen never
  // shows spare speed, so there is no other way to find it).
  // (a few fixed levels: the picture's buffers for each are made while the race loads)
  const DRS = { k: 1, t: 0, n: 0, good: 0, probe: 5, probing: false, skip: 0, MIN: 0.7, LEVELS: [1, 0.85, 0.7] };
  function drsStep(dt) {
    const g = Game.settings.gfx;
    if (!g.drs || AQ.wait > 0) { if (!g.drs && DRS.k !== 1) { DRS.k = 1; R3.setQuality(autoGfx()); } DRS.t = 0; DRS.n = 0; return; }
    DRS.t += dt; DRS.n++;
    if (DRS.t < 1) return;
    const fps = DRS.n / DRS.t, target = g.fpsCap || Game.settings.autoTarget || 60;
    DRS.t = 0; DRS.n = 0;
    if (DRS.skip > 0) { DRS.skip--; return; } // (the second after a change: new render targets)
    let k = DRS.k;
    if (fps < target * 0.93 && !CPU.bound) {
      k = DRS.LEVELS.find(v => v < k - 1e-3) || DRS.MIN; DRS.good = 0;
      if (DRS.probing) { DRS.probe = Math.min(64, DRS.probe * 2); DRS.probing = false; }
    } else if (fps > target * 0.97 && k < 1) {
      if (++DRS.good >= DRS.probe) { k = DRS.LEVELS.slice().reverse().find(v => v > k + 1e-3) || 1; DRS.good = 0; DRS.probing = true; }
    } else { DRS.good = 0; if (DRS.probing && fps >= target * 0.97) DRS.probing = false; }
    k = Math.round(k * 100) / 100;
    if (k !== DRS.k) { DRS.k = k; DRS.skip = 1; const q = autoGfx(); if (!R3.setScale || !R3.setScale(q.scale)) R3.setQuality(q); }
  }
  Game.drs = DRS;
  // The processor's share of each frame (frame(): the game's own work, start to end). A laptop's
  // processor slows when it runs hot or the graphics card takes the power, and a frame that does not
  // finish inside the screen's refresh is shown twice: a stutter. When the work stays over BUSY of
  // the refresh, the renderer is asked to draw a little less (R3.setCpuLevel, js/render3d.js
  // CPU_LEVELS); under EASY for a while it tries a level back, and a try it has to take back at once
  // makes the next one wait twice as long (as dynamic resolution's probe does). While the frame is the
  // processor's, dynamic resolution and the ladder stay where they are: a smaller picture or an effect
  // less costs the processor the same, so they would give up the look for nothing.
  const CPU = { t: 0, n: 0, sum: 0, last: 0, level: 0, good: 0, probe: 4, probing: false, bound: false, BUSY: 0.72, EASY: 0.5 };
  function cpuStep(dt) {
    if (AQ.wait > 0) { CPU.t = 0; CPU.n = 0; CPU.sum = 0; return; } // (a race start compiles: not the machine's speed)
    CPU.t += dt; CPU.n++; CPU.sum += CPU.last;
    if (CPU.t < 1) return;
    const target = Game.settings.gfx.fpsCap || Game.settings.autoTarget || 60, budget = 1000 / target, avg = CPU.sum / CPU.n;
    CPU.t = 0; CPU.n = 0; CPU.sum = 0;
    CPU.bound = avg > budget * CPU.BUSY;
    let L = CPU.level;
    if (CPU.bound) {
      if (L < (R3.cpuLevels || 1) - 1) L++;
      CPU.good = 0;
      if (CPU.probing) { CPU.probe = Math.min(64, CPU.probe * 2); CPU.probing = false; }
    } else {
      CPU.probing = false;
      if (avg < budget * CPU.EASY && L > 0) { if (++CPU.good >= CPU.probe) { L--; CPU.good = 0; CPU.probing = true; } } else CPU.good = 0;
    }
    if (L !== CPU.level) { CPU.level = L; if (R3.setCpuLevel) R3.setCpuLevel(L); }
  }
  Game.cpu = CPU;
  // the graphics driver dropped the picture (js/render3d.js webglcontextlost)
  Game.gfxLost = () => {
    Game.paused = true;
    if (document.getElementById('gfx-lost')) return;
    const el = document.createElement('div');
    el.id = 'gfx-lost';
    el.style.cssText = 'position:fixed;inset:0;z-index:99998;display:flex;align-items:center;justify-content:center;background:rgba(6,8,12,.92);color:#e8e8ee;font:16px/1.5 "Titillium Web","Segoe UI",sans-serif;text-align:center';
    el.innerHTML = '<div style="max-width:520px;padding:32px"><div style="font-size:26px;font-weight:800;letter-spacing:.04em;margin-bottom:10px">THE GRAPHICS CARD RESET</div><div style="color:#aeb6bf;margin-bottom:22px">The graphics driver stopped the game, usually because its memory ran out. Reload to carry on. Shadows and edge smoothing start one step lower next time; you can raise them again in Settings.</div><button style="font:inherit;font-weight:800;padding:10px 28px;background:#e10600;color:#fff;border:0;cursor:pointer">RELOAD</button></div>';
    Game.lost = el.querySelector('button').onclick = () => location.reload();
    document.body.appendChild(el); el.querySelector('button').focus();
  };
  // What a step changes is of two kinds. Some is a pass left out or the grass put away, and comes into
  // force at once. The rest (the shadow setup, the post stack, the edge smoothing, the ladder's own render
  // scale) changes what every lit shader is built for, or every buffer of the picture: in the middle of a race
  // that rebuilt the circuit's two hundred and more shaders on the spot, some twenty seconds with
  // nothing moving, just when the frame rate had dipped. It waits for the next circuit to load.
  const HEAVY = ['shadows', 'post', 'lite', 'msaa', 'scale'];
  let heavyStep = 0;
  function autoHeavy() { heavyStep = Game.settings.autoQ === false ? 0 : Math.min(LADDER.length - 1, Game.settings.autoStep || 0); }
  function autoGfx() {
    const off = Game.settings.autoQ === false, s = off ? 0 : Math.min(LADDER.length - 1, Game.settings.autoStep || 0), g = Game.settings.gfx;
    if (off || heavyStep > s) heavyStep = s;
    const L = Object.assign({}, LADDER[s]), H = LADDER[heavyStep];
    for (const k of HEAVY) { delete L[k]; if (H[k] != null) L[k] = H[k]; }
    return ladderOn(g, L);
  }
  function ladderOn(g, L) {
    const m = Object.assign({}, g, L);
    // the ladder never raises anything: a Low preset stays Low
    if (L.scale) m.scale = LOW_SCALE(g.scale, L.scale);
    if (g.drs && Game.settings.autoQ !== false) m.scale = Math.round(m.scale * DRS.k * 1000) / 1000;
    if (L.msaa != null) m.msaa = LOW_SCALE(g.msaa, L.msaa);
    if (L.shadows && SHADOW.indexOf(g.shadows) < SHADOW.indexOf(L.shadows)) m.shadows = g.shadows;
    return m;
  }
  function autoStep(dt) {
    AQ.t += dt; AQ.n++;
    if (AQ.t < 2.5) return;
    const fps = AQ.n / AQ.t, target = Game.settings.gfx.fpsCap || Game.settings.autoTarget || 60;
    AQ.t = 0; AQ.n = 0;
    if (AQ.wait > 0) { AQ.wait -= 2.5; return; } // (new shaders and a race start are not the machine's speed)
    // dynamic resolution goes first: effects are only turned off once it is at its floor
    const drsLeft = Game.settings.gfx.drs && DRS.k > DRS.MIN + 1e-3;
    AQ.low = fps < target * 0.87 && !drsLeft && !CPU.bound ? AQ.low + 1 : 0;
    const s = Game.settings.autoStep || 0;
    if (AQ.low >= 2 && s < LADDER.length - 1) {
      Game.settings.autoStep = s + 1; AQ.low = 0; AQ.wait = 7.5;
      if (R3ok) R3.setQuality(autoGfx());
      saveSettings();
      if (!AQ.told) { AQ.told = true; HUD.message('GRAPHICS LOWERED', 'blue', 'TO KEEP THE FRAME RATE UP', 2.2); }
    }
  }
  Game.autoQ = AQ; Game.autoGfx = autoGfx;

  function saveSettings() { store.set('slip_settings', Game.settings); }
  Game.saveSettings = saveSettings;
  Game.applySettings = () => {
    const s = Game.settings;
    Audio.setVolumes({ master: Game.muted ? 0 : s.master, sfx: s.sfx, music: s.music });
    if (Audio.setEngineMode) Audio.setEngineMode(s.engineSound);
    if (R3ok) R3.setQuality(autoGfx());
    document.documentElement.style.setProperty('--hud-k', s.hudSize || 1);
    document.body.classList.toggle('line-safe', s.lineSafe === true);
    if (R3ok) R3.linePalette(s.lineSafe === true);
    if (Game.race) { Game.race.physLod = !!s.gfx.physLod; Game.race.physLodDist = s.gfx.physLodDist; }
    if (R3ok && F1.R3Dirt) F1.R3Dirt.budget(s.gfx.skids, s.gfx.particles);
    if (FX.skidN > s.gfx.skids) { FX.skidN = Math.max(0, s.gfx.skids | 0); FX.skidHead = 0; }
    saveSettings();
  };
  Game.menuMusic = () => Audio.musicStart();
  Game.onScreen = (id) => {
    const sh = document.getElementById('shade');
    // (team and driver select show the car on its turntable; a skin says which screens do, and how it stands there)
    const v = F1.Skin ? F1.Skin.showroom(id) : id === 'team' || id === 'driver' ? {} : null;
    if (Game.state === 'menu') sh.className = v ? 'on show' : 'on';
    if (F1.R3Show && F1.Skin && (F1.Skin.active || Game.showView)) { Game.showView = F1.Skin.active; F1.R3Show.view(F1.Skin.active ? v : null); }
    if (!v) Game.showcase(null);
    else if (id !== 'team' && id !== 'driver') { const L = Game.lastRun && Game.lastRun(); Game.showcase(v.team != null ? v.team : L ? L.team : Game.flow.team || 0, v.driver != null ? v.driver : L ? L.driver : 0); }
  };

  // ---------- boot ----------
  // in steps, each in its own task, so the boot screen shows what is happening before the next
  // step holds the page (building the first circuit and its 3D world takes a few seconds)
  {
    const boot = (p, t, n) => { if (G.__boot) G.__boot(p, t, n); };
    const MB = b => (b / 1048576).toFixed(1);
    let carsP = null;
    // The shaders counted on the boot screen, "84 / 212": built, of all of them. The number in all is known
    // only once every one is asked for; until then the last start's number stands in, or on a first start
    // the number so far. Then each is drawn once (on Direct3D it is only finished then), counted in
    // batches. Returns what ends the counting.
    const countShaders = () => {
      if (!R3ok || !R3.shaderCount) return () => {};
      const last = +store.get('slip_shaders', 0) || 0;
      let on = true, p = 0.95, drawing = false;
      const show = () => {
        if (!on) return;
        const c = R3.shaderCount(), all = Math.max(c.made, c.listed ? 0 : last);
        drawing = drawing || (c.draws > 0 && c.ready >= c.made);
        if (drawing) boot(p = Math.max(p, 0.97 + 0.02 * c.drawn / c.draws), 'Finishing shaders', c.drawn + ' / ' + c.draws);
        else if (all) boot(p = Math.max(p, 0.95 + 0.02 * c.ready / all), 'Compiling shaders', c.ready + ' / ' + all);
        U.later(show, 100);
      };
      show();
      return () => { on = false; store.set('slip_shaders', R3.shaderCount().made); };
    };
    const steps = [
      // the game's files against the offline cache (js/offline.js): changed code is fetched now,
      // everything else in the background once the menu is up (offlineRest)
      [0.88, 'Checking game files', () => F1.Offline.sync((done, total, left) => {
        boot(0.88 * done / Math.max(1, total), left ? 'Updating the game' : 'Game files ready', MB(done) + ' / ' + MB(total) + ' MB');
      }).then(r => {
        // new code was downloaded: run it (once; the cache now holds it)
        // (sessionStorage can be blocked; the game still runs)
        try {
          if (r && r.codeChanged && !sessionStorage.getItem('sgpReloaded')) { sessionStorage.setItem('sgpReloaded', '1'); location.reload(); return new Promise(() => {}); }
          sessionStorage.removeItem('sgpReloaded');
        } catch (e) { /* no session storage */ }
        offlineRest = r && r.rest;
      }, () => {})],
      // GPU-compressed photo textures where the browser can take them, else the JPEG copies
      // (and the EZ-Tree models, js/r3-eztree.js, and the kit's assets, js/r3-kit.js, fetched alongside:
      // the circuit is built with them)
      [0.885, 'Preparing textures', () => (R3ok && F1.R3T && F1.R3T.ready ? Promise.all([F1.R3T.ready(R3.renderer), F1.R3EzTree ? F1.R3EzTree.load() : null, F1.Kit ? F1.Kit.load() : null]) : null)],
      // the cars load (fetched, unpacked and decoded off the page) while the menus and the likely
      // circuit are built; the shaders wait for them
      [0.89, 'Preparing the cars', () => { const t0 = performance.now(); carsP = F1.CarModels.loadAll([...new Set(F1.Data.TEAMS.map(t => t.car).filter(Boolean))]).then(() => U.measure('boot: cars', t0)); }],
      [0.9, 'Preparing the menus', () => { HUD.init(); UIm.init(); setState('menu'); return F1.Skin ? F1.Skin.ready.then(() => F1.Skin.start()) : null; }],
      // the sound, built here behind the loading screen (about 0.3 s: its rooms' echoes and their
      // reverbs); it waits, paused, for the first click or key, which then only starts it. Built on
      // that click it was a 0.3 s freeze, in the race when the race was the first thing touched
      [0.905, 'Preparing the sound', () => { try { Audio.init(); } catch (e) { console.warn('audio init:', e); } }],
      // (the player's graphics level is set before: until 2026-12-25 it came a step later, so this circuit was built for the
      // presets above Low for everybody, and the first race on Low, Potato or Rock ran with High's scenery. With no circuit
      // standing yet it only sets the values; no shaders are built)
      [0.91, 'Building the circuit', () => { if (R3ok) R3.setQuality(autoGfx()); return prebuild.build(); }],
      [0.93, 'Preparing the scene', () => { document.getElementById('shade').className = 'on'; UIm.go('title'); Game.applySettings(); }],
      // the team select showroom's cars and the likely circuit's whole scene, their shaders compiled
      // by the GPU in the background while this screen keeps moving
      [0.95, 'Compiling shaders', () => { const done = countShaders(); return carsP.then(() => Promise.all([prebuild.warm(), R3ok && F1.R3Show ? F1.R3Show.warm() : null])).finally(done); }],
      [0.99, 'Almost there', () => firstPics()],
    ];
    G.__bootLog = [['scripts', Math.round(performance.now())]]; // how long each step took (ms since the page opened)
    const run = k => {
      if (k >= steps.length) return;
      boot(steps[k][0], steps[k][1]);
      U.later(() => {
        // a step may hand back a promise (the shader compile); the next waits for it
        const t0 = performance.now();
        Promise.resolve().then(steps[k][2]).then(() => { U.measure('boot: ' + steps[k][1], t0); G.__bootLog.push([steps[k][1], Math.round(performance.now()), R3ok && R3.renderer ? R3.renderer.info.programs.length : 0]); run(k + 1); }).catch(err => {
          console.error(err);
          boot(steps[k][0], 'Could not start. Reload the page to try again.');
        });
      }, 40);
    };
    run(0);
  }

  // test hook: drive the game from automation even when rAF is throttled
  window.__game = {
    Game, keys, cam, FX, perf,
    tick: (n = 1, dt = 1 / 60) => { for (let k = 0; k < n; k++) tick(dt); },
    press: c => { keys.add(c); onKey(c, false); },
    release: c => keys.delete(c),
    quick: (o = {}) => { Object.assign(Game.flow, { kind: 'race', mode: 'arcade', track: Tracks.CIRCUITS[0].id, team: 0, driver: 0 }, o.flow || {}); Object.assign(Game.raceDefaults, o.race || {}); Game.startFromFlow(); },
  };
})(typeof window !== 'undefined' ? window : globalThis);
