// The page side of tools/skinshot.py: runs inside the game, opens each screen and each state of the HUD with
// made-up but believable data, and looks at what is on it. Loaded by the test server just before js/game.js,
// so it can stand in for what a picture of the menus does not need (car models, the offline copy).
(function (G) {
  'use strict';
  const F1 = G.F1, T = G.__T = { ready: false };
  F1.CarModels.loadAll = () => Promise.resolve();
  F1.Offline.sync = () => Promise.resolve(null);
  if (F1.R3Show) F1.R3Show.opened = () => Promise.resolve();
  const wait = ms => new Promise(r => setTimeout(r, ms));
  const frame = () => new Promise(r => requestAnimationFrame(r));
  const $ = id => document.getElementById(id);

  T.boot = async () => {
    for (let k = 0; k < 600; k++) { if (F1.UI && F1.UI.UI.cur && G.__game && F1.Game.state === 'menu') break; await wait(50); }
    if (!F1.UI.UI.cur) throw new Error('the game did not start');
    const s = document.createElement('style'); s.textContent = '#boot,#skin-pick{display:none!important}'; document.head.appendChild(s);
    await document.fonts.ready;
    F1.Audio.ui = new Proxy({}, { get: () => () => {} });
    T.ready = true;
    // (a commit from before the HUD was a choice of its own: the skin's)
    return F1.Skin ? [F1.Skin.id, 'hud' in F1.Skin ? F1.Skin.hud : F1.Skin.id] : [null, null];
  };

  // ---------- made-up data ----------
  const D = F1.Data, TK = F1.Tracks;
  let R = null;
  function race() {
    if (R) return R;
    R = F1.Race.create({ track: TK.list()[0].id, mode: 'sim', laps: 12, field: 20, grid: 6, difficulty: 2, team: 1, driver: 0, compound: 'M', weather: 'dry', safetyCar: 'on',
      assists: { abs: true, absL: 7, tc: 6, tcL: 6, autoGear: true, steerAssist: 0, stability: 0, damage: 'full', gripMul: 1 } });
    const L = R.track.L, N = R.track.N;
    // mid-race: the field strung out over the lap, the player sixth, three laps done
    R.phase = 'race'; R.green = true; R.time = 312.4; R.startTime = 8; R.lightsOn = 0;
    const cars = R.cars, me = R.player, others = cars.filter(c => c !== me), order = others.slice(0, 5).concat([me], others.slice(5));
    const gaps = [0, 1.4, 0.8, 3.9, 2.2, 0.7, 0.9, 5.3, 1.1, 12.6, 0.4, 2.7, 3.3, 8.8, 1.9, 0.6, 14.2, 4.4, 21.7, 6.0];
    let g = 0;
    order.forEach((c, k) => {
      g += gaps[k];
      const s = (L * 0.62 - g * 62 + 4 * L) % L, i = Math.floor(s / L * N) % N;
      c.pos = k + 1; c.interval = gaps[k]; c.gapLeader = g; c.lap = 4; c.dist = 3 * L + s - (g * 62 > L * 0.62 ? L : 0);
      c.loc.s = s; c.loc.i = i; c.loc.d = 0; c.x = R.track.x[i]; c.y = R.track.y[i]; c.h = Math.atan2(R.track.ty[i], R.track.tx[i]);
      c.speed = 62; c.lapsDown = 0; c.gridPos = ((k * 7 + 5) % 20) + 1;
      c.lapTimes = [{ t: 84.912 + k * 0.11, valid: true }, { t: 82.604 + k * 0.09, valid: true }, { t: 82.118 + k * 0.1, valid: k % 5 !== 3 }];
      c.lastLap = 82.118 + k * 0.1; c.bestLap = 82.118 + k * 0.1;
      const id = ['M', 'M', 'S', 'M', 'H', 'M', 'S', 'M', 'H', 'M', 'M', 'S', 'M', 'H', 'M', 'M', 'S', 'I', 'M', 'H'][k];
      c.compound = F1.Car.COMPOUNDS[id]; c.tyreHist = [id];
    });
    R.order = order;
    R.fastest = { car: order[1], t: 82.0184 }; order[1].bestLap = 82.0184;
    order[8].inPit = true; order[19].lapsDown = 1;
    Object.assign(me, { speed: 81.4, v2: 81.4, gear: 7, rpm: 11240, throttleOut: 1, soc: 0.63, deploy: 0.6, harvest: false, ersMode: 0, harvCap: 8.5, lapHarv: 3.2, aeroX: true, drsAvail: false, drsOpen: false, limiter: false,
      lapStart: R.time - 48.317, lastLap: 82.618, bestLap: 82.618, bestSecs: [26.41, 30.022, 25.904], secCls: ['green', 'purple', ''], penalty: 5, warnings: 1, pitStops: 0, fuel: 58.4 });
    me.ctl.throttle = 1; me.ctl.brake = 0;
    me.wheels.forEach((w, k) => { w.temp = [103, 109, 97, 99][k]; w.wear = [0.24, 0.31, 0.19, 0.22][k]; });
    return R;
  }
  const settle = () => { const s = F1.Game.settings; s.units = 'kmh'; s.gapMode = 'interval'; s.mobile = 'auto'; };
  function result() {
    const r = race();
    r.result = r.order.slice(); let t = 0;
    r.result.forEach((c, k) => { c.finished = k < 18; c.retired = k >= 18; c.total = 1001.442 + c.gapLeader * 1.3 + k * 0.3; c.points = [25, 18, 15, 12, 10, 8, 6, 4, 2, 1][k] || 0; c.pitStops = k % 6 === 0 ? 2 : 1; });
    r.stats = { walls: 1, hits: 2 };
    return r;
  }
  function champ(career, round) {
    const table = {}, F = F1.Game.flow;
    D.TEAMS.forEach((t, ti) => t.drivers.forEach((d, i) => { const k = ti * 2 + i; table[d[2]] = { name: d[0] + ' ' + d[1], team: t.name, color: t.base === '#121417' ? t.accent : t.base, pts: Math.max(0, Math.round(Math.max(0, 20 - k) ** 1.7 * (round + 1) / 6)), wins: k < 3 ? 3 - k : 0, pods: Math.max(0, 7 - k), poles: k < 2 ? 2 : 0, player: ti === F.team && i === F.driver }; }));
    F1.Game.champ = { round, table, quali: true, career: career ? { season: 2, rep: 41, last: { target: 9, pos: 7, gain: 4, dnf: false } } : null };
    return F1.Game.champ;
  }
  function saves(on) {
    localStorage.clear();
    for (const k of Object.keys(F1.Game.flow)) delete F1.Game.flow[k];
    Object.assign(F1.Game.flow, { kind: 'race', mode: 'sim', track: TK.list()[0].id, team: 1, driver: 0, genSeed: 1, genStyle: 'classic' });
    const P = F1.Profile.get();
    Object.assign(P, { races: 0, wins: 0, podiums: 0, poles: 0, fastest: 0, dnf: 0, laps: 0, km: 0, gained: 0, flashbacks: 0, tracks: {}, trophies: {}, log: [], daily: {}, streak: 0 });
    if (!on) return;
    const set = (k, v) => localStorage.setItem(k, JSON.stringify(v)), ids = TK.list().map(d => d.id);
    set('slip_last', { kind: 'race', mode: 'sim', track: ids[2], team: 1, driver: 0 });
    ids.slice(0, 6).forEach((id, k) => { set('slip_best_' + TK.saveId(id) + '_sim', 81.204 + k * 3.71); if (k % 2) set('slip_best_' + TK.saveId(id) + '_arcade', 79.118 + k * 3.2); });
    Object.assign(P, { races: 47, wins: 9, podiums: 21, poles: 6, fastest: 11, dnf: 4, laps: 412, km: 1846.2, gained: 133, flashbacks: 28, streak: 2,
      tracks: Object.fromEntries(ids.slice(0, 7).map((id, k) => [id, { races: 9 - k, best: k + 1, wins: k < 3 ? 1 : 0 }])),
      trophies: Object.fromEntries(['finish', 'podium', 'win', 'charge', 'clean', 'pro', 'rain', 'km100', 'km1000'].map(k => [k, 1])),
      log: ids.slice(0, 6).map((id, k) => ({ t: Date.now() - k * 864e5, track: id, pos: k * 2 + 1, field: 20, diff: 2, mode: 'sim', dnf: k === 4 })) });
    F1.Game.flow.team = 9; F1.Game.flow.driver = 1;
    const c = champ(true, 4), one = champ(false, 2);
    set('slip_career', { v: 1, round: c.round, table: c.table, quali: true, flow: Object.assign({}, F1.Game.flow, { kind: 'champ', career: true }), career: c.career, offers: false });
    set('slip_champ', { v: 1, round: one.round, table: one.table, quali: true, flow: Object.assign({}, F1.Game.flow, { kind: 'champ', team: 1, driver: 0 }), career: null, offers: false });
    F1.Game.flow.team = 1; F1.Game.flow.driver = 0;
  }
  // saved circuits, as the game itself writes them down (js/ui.js genRecord; a build from before it was handed out has none)
  const maps = () => {
    if (!F1.UI.genRecord) return;
    const pre = Object.keys(F1.Premade || {}).slice(0, 5), names = ['Harbour Loop', 'Ridge Pass', 'The Very Long Name Of A Circuit', 'Parkland Sprint', 'Autodrome Nine'];
    const list = pre.map((_, k) => { const id = 'gen-' + (k + 3); return F1.UI.genRecord({ id, name: names[k] }, F1.Race.getTrack(id), ['city', 'mountain', 'park', 'modern', 'classic'][k], k + 3); });
    localStorage.setItem('slip_maps', JSON.stringify(list));
  };

  // the themes page: the ones not in use are still to be downloaded; one stops at `at`, or fails ('net')
  function themes(at) {
    const S = F1.Skin; if (!S.about) return;
    S.about = k => Promise.resolve(k === S.id || k === S.DEFAULT ? { here: true, bytes: 0 } : { here: false, bytes: 512000 + 317000 * S.LIST.findIndex(t => t.id === k) });
    S.fetchAnd = (k, onP) => { if (typeof at === 'number') { onP(at); return new Promise(r => { stop = r; }); } return Promise.resolve(at || 'late'); };
  }
  let stop = null;
  const themeCard = () => { if (stop) { stop('late'); stop = null; } const U = F1.UI.UI, k = U.items.findIndex(i => i.el.parentElement.closest('.th-ui') && !i.el.classList.contains('use')); F1.UI.setFocus(k); return U.items[k]; };
  // ---------- the screens ----------
  const go = (id, o) => F1.UI.go(id, o);
  const main = k => { F1.UI.UI.mainTab = k; F1.UI.UI.lastMainName = null; go('main'); };
  const flow = o => Object.assign(F1.Game.flow, o);
  const qrows = (cut, practice) => race().order.map((c, k) => ({ pos: k + 1, out: cut && k >= cut, name: c.driver.first + ' ' + c.driver.last, team: c.team, t: k === 19 ? null : 81.402 + k * 0.137, me: c.isPlayer }));
  // (the generator: one map of the marina, taken once it stands; gen-build is the wait for one)
  const made = details => (F1.GenMenu ? { genStyle: 'bay', genSeed: 1, genAny: false, genId: null, genSets: {}, genDetails: details } : { genStyle: 'classic', genSeed: 7 });
  // the notice about the graphics card, as on this chip and in this browser
  function graphics(renderer, agent) {
    localStorage.setItem('slip_card', 'NVIDIA GeForce RTX 3060 Laptop GPU');
    go('gpucard', { notice: F1.GpuCard.notice(agent, renderer) });
  }
  T.screens = {
    title: () => go('title'),
    welcome: () => { saves(false); go('welcome'); },
    // multiplayer: the player's own car and tyres
    netcar: async () => {
      const mine = () => document.querySelector('.mp-pick');
      go('net');
      for (let k = 0; k < 100 && !mine(); k++) await wait(100);
      mine().click();
    },
    gpuoff: () => graphics('swiftshader', 'Firefox/'),
    gpuidle: () => graphics('ANGLE (Intel, Intel(R) UHD Graphics (0x00009BC4) Direct3D11, D3D11)', 'Windows Edg/'),
    'main-new': () => { saves(false); main(0); },
    'main-home': () => { saves(true); main(0); },
    'main-race': () => { saves(true); main(1); },
    'main-seasons': () => { saves(true); main(2); },
    'main-options': () => { saves(true); main(3); },
    profile: () => { saves(true); go('profile', { back: 'main' }); },
    mode: () => { flow({ kind: 'race' }); go('mode'); },
    track: () => { saves(true); flow({ kind: 'race', track: TK.list()[3].id }); go('track'); },
    gen: () => { flow(Object.assign({ kind: 'race' }, made(false))); go('gen'); },
    'gen-details': () => { flow(Object.assign({ kind: 'race' }, made(true), { genSets: { bay: { l: 1 } } })); go('gen', { focus: 1 }); },
    'gen-any': () => { flow(Object.assign({ kind: 'race' }, made(false), { genAny: true })); go('gen', { focus: 0 }); },
    'gen-build': () => { flow(Object.assign({ kind: 'race' }, made(false), { genSeed: 9000 + Math.floor(Math.random() * 900) })); go('gen'); },
    'gen-saved': () => { maps(); go('genSaved'); },
    'gen-empty': () => { localStorage.removeItem('slip_maps'); go('genSaved'); },
    team: () => { flow({ kind: 'race', track: TK.list()[0].id, team: 1 }); go('team'); },
    driver: () => { flow({ team: 3, driver: 0 }); go('driver'); },
    setup: () => { flow({ kind: 'race', mode: 'sim', team: 1 }); go('setup'); },
    'setup-weekend': () => { flow({ kind: 'weekend', mode: 'sim' }); go('setup'); },
    'setup-arcade': () => { flow({ kind: 'race', mode: 'arcade' }); go('setup'); },
    'setup-tt': () => { flow({ kind: 'tt', mode: 'sim' }); go('setup'); },
    'setup-spectate': () => { flow({ kind: 'spectate', mode: 'sim' }); go('setup'); },
    carsetup: () => { flow({ kind: 'race', mode: 'sim' }); F1.Game.raceDefaults.setupOn = true; go('carsetup'); },
    'settings-audio': () => go('settings', { back: 'main', tab: 'audio' }),
    'settings-display': () => go('settings', { back: 'main', tab: 'display' }),
    'settings-aids': () => go('settings', { back: 'main', tab: 'aids' }),
    'settings-controls': () => go('settings', { back: 'main', tab: 'controls' }),
    'settings-graphics': () => go('settings', { back: 'main', tab: 'graphics' }),
    themes: () => { themes(); go('themes', { back: 'main' }); },
    'themes-busy': () => { themes(0.43); go('themes', { back: 'main' }); themeCard().activate(); },
    'themes-fail': () => { themes('net'); go('themes', { back: 'main' }); themeCard().activate(); },
    gfxadv: () => go('gfxadv', { back: 'settings' }),
    controls: () => go('controls', { back: 'main' }),
    keys: () => go('keys', { back: 'controls' }),
    wheel: () => go('wheel', { back: 'controls' }),
    wheelmap: () => go('wheelmap', { back: 'wheel' }),
    wheelcal: () => go('wheelcal', { back: 'wheel' }),
    'loading-start': () => { saves(true); shade('load'); go('loading', load(false)); },
    loading: () => { shade('load'); go('loading', load(true)); },
    pause: () => { shade('pause'); F1.Game.race = race(); go('pause', { race: race() }); },
    ttend: () => { const r = race(); shade('pause'); r.player.lapTimes = [{ t: 84.2, valid: true }, { t: 83.1, valid: false }, { t: 82.618, valid: true }]; go('ttend', { race: r }); },
    results: () => { shade('full'); flow({ kind: 'race' }); go('results', { race: result(), flashbacks: 2, stats: { walls: 1, hits: 2 }, scored: { got: [{ id: 'podium', name: 'Champagne', text: 'Finish on the podium' }], best: true } }); },
    standings: () => { shade('full'); flow({ kind: 'champ', team: 1, driver: 0, career: false }); champ(false, 2); go('standings', { final: false }); },
    'standings-career': () => { shade('full'); flow({ kind: 'champ', team: 7, driver: 1, career: true }); champ(true, 4); go('standings', { final: false }); },
    'standings-final': () => { shade('full'); flow({ kind: 'champ', team: 1, driver: 0, career: false }); champ(false, F1.Game.nextCalendar().length - 1); go('standings', { final: true }); },
    offers: () => { shade('full'); flow({ kind: 'champ', team: 7, driver: 1, career: true }); champ(true, 4); go('offers'); },
    quali: () => { shade('full'); go('quali', { track: 'Kestrel Park', name: 'Q1', rows: qrows(15), cut: 15, pole: 81.402, round: 3, next: { label: 'CONTINUE TO Q2', fn() {} } }); },
    practice: () => { shade('full'); go('quali', { track: 'Kestrel Park', name: 'FP', practice: true, rows: qrows(0), cut: null, pole: 81.402, next: { label: 'CONTINUE TO Q1', fn() {} } }); },
  };
  const shade = c => { $('shade').className = c; };
  const load = full => ({ def: TK.list()[0], tr: full ? F1.Race.getTrack(TK.list()[0].id) : null, round: 3, total: F1.Game.nextCalendar().length, mode: 'sim', laps: 12, best: 82.618, team: D.TEAMS[1], driver: D.TEAMS[1].drivers[0] });
  T.open = async name => {
    settle(); F1.Game.race = null; F1.Game.state = 'menu'; shade('on');
    F1.UI.UI.setTab = null;
    await T.screens[name]();
    await frame(); await frame(); await wait(name === 'track' ? 1500 : name.startsWith('gen') || name.startsWith('main') ? 700 : 430);
    if (/^gen(-details|-any)?$/.test(name)) { const t = performance.now(); while (performance.now() - t < 45000 && document.querySelector('#scr-gen .gx-map.busy')) await wait(200); await wait(900); }
    if (name === 'loading') { const el = document.querySelector('#scr-loading'); if (el) el.classList.remove('ready'); }
  };

  // ---------- the HUD ----------
  let hudOn = false;
  async function hudOpen() {
    const r = race();
    if (hudOn) return r;
    hudOn = true;
    F1.UI.hide(); shade('');
    G.__hold = true; await wait(450); // (the game's own loop stands still from here: the test drives the HUD)
    F1.Game.state = 'race'; F1.Game.paused = false; F1.Game.race = r;
    if (F1.MenuBg) F1.MenuBg.set(null);
    F1.Render.drawWorld = F1.Render.drawUpperDecor = F1.Render.drawBarriers = () => {};
    const back = document.createElement('div'); back.id = 't-back';
    back.style.cssText = 'position:fixed;inset:0;background:#445 url(/__back/' + (T.backdrop || 'day_chase_clean.jpg') + ') center/cover';
    $('shade').before(back); $('world').style.visibility = 'hidden';
    F1.Game.showTouch();
    if (!F1.Game.world) F1.Game.world = F1.Render.build(r.track, $('world').getContext('2d'));
    F1.HUD.setup(r, F1.Game.settings);
    $('hud').classList.remove('off');
    return r;
  }
  // some frames of the HUD: enough for its slower parts
  function run(delta, n = 40, dt = 1 / 30) {
    const r = race();
    for (let k = 0; k < n; k++) { F1.HUD.update(r, r.player, dt, F1.Game.settings, { delta }); r.time += 0; }
    if (F1.HUD.map) F1.HUD.map(F1.Game.world, r, true); else { const c = $('minimap'); F1.Render.drawMini(c.getContext('2d'), F1.Game.world, r, 220, c.width / 220); }
  }
  const press = c => { G.__game.press(c); G.__game.release(c); };
  T.huds = {
    race: r => { run(-0.183); },
    // (later on: the list of keys is gone)
    later: r => { run(-0.183, 4, 5); run(-0.183); },
    full: r => { F1.HUD.toggleTower(); run(0.412); F1.HUD.toggleTower(); },
    overtake: r => { Object.assign(r.player, { drsAvail: true, drsOpen: true, soc: 0.34, rpm: 11300, gear: 8, speed: 93.3 }); run(-0.02); },
    boost: r => {
      Object.assign(r.player, { ersMode: 1, soc: 0.15, rpm: 11787, gear: 4, speed: 50, aeroX: false });
      run(-0.02);
    },
    // (the place where the wings open is 36 m on)
    wings: r => {
      const p = r.player, { xzone, ds } = r.track, far = Math.round(36 / ds);
      const to = xzone.findIndex((open, k) => open && k >= far && !xzone[k - 1]);
      Object.assign(p, { soc: 0.88, rpm: 10900, gear: 5, speed: 58, aeroX: false });
      p.loc.i = to - far;
      run(-0.02);
    },
    harvest: r => { Object.assign(r.player, { drsAvail: true, soc: 0.21, deploy: 0, harvest: true, ersMode: 2, speed: 31.2, gear: 3, rpm: 9100, throttleOut: 0, aeroX: false }); r.player.ctl.throttle = 0; r.player.ctl.brake = 0.82; run(0.95); },
    lights: r => { r.phase = 'lights'; r.green = false; r.lightsOn = 3; Object.assign(r.player, { speed: 0, gear: 1, rpm: 9800, aeroX: false, lastLap: null, bestLap: null, secCls: null }); run(null); },
    go: r => { r.startTime = r.time - 0.4; Object.assign(r.player, { speed: 12, gear: 1, rpm: 10900, aeroX: false }); run(null); F1.HUD.big('GO', '#2bd66b'); },
    yellow: r => { const c = r.order[3]; c.speed = 0; c.loc.s = (r.player.loc.s + 180) % r.track.L; run(0.1); },
    blue: r => { const c = r.order[0]; c.dist = r.player.dist + r.track.L * 0.98; c.loc.s = (r.player.loc.s - 40 + r.track.L) % r.track.L; run(0.1); },
    safety: r => { r.sc = { state: 'out' }; run(null); },
    pit: r => { run(0.2); press('KeyP'); run(0.2, 4); },
    // the starting tyre, before the lights
    tyres: r => {
      r.phase = 'grid';
      r.green = false;
      F1.Game.tyres.askStart();
      F1.Game.tyres.waits();
      run(0.2, 4);
    },
    boxing: r => { r.player.brain.pit = { phase: 'approach' }; r.player.limiter = true; r.player.speed = 22.2; run(0.2); },
    messages: r => { run(-0.1); F1.HUD.message('TRACK LIMITS', 'yellow', 'STRIKE 2 OF 3', 9); F1.HUD.message('5 SECOND PENALTY', 'red', 'TRACK LIMITS', 9); F1.HUD.message('FASTEST LAP', 'purple', '1:22.018', 9); },
    damage: r => { const p = r.player; p.dm = F1.Damage && F1.Damage.create ? p.dm : p.dm; if (p.dm) { p.dm.p.fwL = 0.62; p.dm.off.fwR = true; p.dm.puncture[1] = true; } else p.wingDmg = 0.62; p.wheels.forEach((w, k) => { w.wear = [0.71, 0.86, 0.55, 0.6][k]; w.temp = [128, 141, 118, 84][k]; w.blister = 0.4; }); run(1.9); },
    spotter: r => { const p = r.player, c = r.order[6]; c.x = p.x + Math.cos(p.h) * 1 + Math.sin(p.h) * 2.2; c.y = p.y + Math.sin(p.h) * 1 - Math.cos(p.h) * 2.2; run(0.05); },
    mouse: r => { G.__game.Game.mouse.on = true; $('msteer').classList.add('show'); if (F1.HUD.mouse) F1.HUD.mouse({ locked: true, raw: 0.42, out: 0.35, dead: 0.04 }); else { document.querySelector('#msteer .raw').style.left = '71%'; document.querySelector('#msteer .out').style.cssText = 'left:50%;width:17.5%'; document.querySelector('#msteer .dz').style.width = '4%'; document.querySelector('#msteer .mode').textContent = 'MOUSE STEERING'; } run(0.05); },
    hint: r => { run(0.05); const h = $('hint'); h.innerHTML = 'Hold <b>SPACE</b> on the straight for overtake power'; h.classList.add('on'); },
    flashback: r => { run(0.05); $('fb').classList.add('on'); document.body.classList.add('rewinding'); $('fb').querySelector('i').style.transform = 'scaleX(.4)'; $('fb').querySelector('b').textContent = '-6.4 S'; },
    timetrial: r => { r.mode = 'tt'; F1.HUD.setup(r, F1.Game.settings); run(-0.31); },
    manual: r => { r.player.assist.autoGear = false; F1.HUD.setup(r, F1.Game.settings); run(-0.31); },
    // the first seconds of a race: new tyres (100 of 100), no times yet, everybody close together
    start: r => { const p = r.player; r.cars.forEach((c, k) => { c.lap = 1; c.interval = k ? 0.1 : 0; c.lastLap = null; c.bestLap = null; c.lapsDown = 0; c.inPit = false; }); r.fastest = null; Object.assign(p, { lap: 1, bestSecs: [], secCls: null, penalty: 0, warnings: 0, fuel: 31.1, lapStart: r.time - 1.229, speed: 9.2, gear: 1, rpm: 9200, soc: 0.85 }); p.wheels.forEach(w => { w.wear = 0; w.temp = 71; }); F1.HUD.setup(r, F1.Game.settings); run(null); },
    // the largest figures a race can show: is there room for them
    most: r => { const p = r.player, o = r.order.filter(c => c !== p); o.push(p); r.order = o; r.laps = 78; o.forEach((c, k) => { c.pos = k + 1; c.lap = 78; c.interval = k ? 100.8 + k : 0; c.gapLeader = k * 101.3; c.lapsDown = k > 15 ? 12 : 0; c.lastLap = 754.218; c.bestLap = 754.218; }); Object.assign(p, { lap: 78, lapsDown: 0, bestSecs: [226.41, 230.022, 225.904], penalty: 35, warnings: 3, pitStops: 11, fuel: 110, lapStart: r.time - 1754.217, speed: 97.8, gear: 8, rpm: 13500, soc: 1 }); p.wheels.forEach(w => { w.wear = 0; w.temp = 141; }); F1.HUD.setup(r, F1.Game.settings); run(118.412); },
  };
  let kept = null;
  const KEYS = ['speed', 'gear', 'rpm', 'throttleOut', 'soc', 'deploy', 'harvest', 'ersMode', 'aeroX', 'drsAvail', 'drsOpen', 'limiter', 'lastLap', 'bestLap', 'secCls', 'wingDmg', 'bestSecs', 'penalty', 'warnings', 'pitStops', 'fuel', 'lapStart'];
  const CAR = ['pos', 'lap', 'interval', 'gapLeader', 'lapsDown', 'lastLap', 'bestLap', 'inPit'];
  T.hud = async name => {
    const r = await hudOpen(), p = r.player;
    if (!kept) kept = { p: Object.fromEntries(KEYS.map(k => [k, p[k]])), w: p.wheels.map(w => [w.temp, w.wear, w.blister]), pos: r.cars.map(c => [c.x, c.y, c.speed, c.dist, c.loc.s, c.loc.i]), start: r.startTime, sc: r.sc, order: r.order, laps: r.laps, fastest: r.fastest, car: r.cars.map(c => Object.fromEntries(CAR.map(k => [k, c[k]]))), off: p.dm ? JSON.stringify([p.dm.p, p.dm.off, p.dm.puncture]) : null };
    // back to the middle of an ordinary race
    Object.assign(p, kept.p); p.ctl.throttle = 1; p.ctl.brake = 0; p.brain.pit = null; p.assist.autoGear = true;
    p.wheels.forEach((w, k) => { [w.temp, w.wear, w.blister] = kept.w[k]; });
    r.cars.forEach((c, k) => { [c.x, c.y, c.speed, c.dist, c.loc.s, c.loc.i] = kept.pos[k]; });
    r.cars.forEach((c, k) => Object.assign(c, kept.car[k])); Object.assign(r, { order: kept.order, laps: kept.laps, fastest: kept.fastest });
    if (kept.off) { const [a, b, c] = JSON.parse(kept.off); p.dm.p = a; p.dm.off = b; p.dm.puncture = c; }
    Object.assign(r, { phase: 'race', green: true, lightsOn: 0, startTime: kept.start, sc: kept.sc, mode: 'sim' });
    F1.Game.tyres.forget(); F1.Game.pitMenu = false; $('pitpanel').classList.remove('show'); $('msteer').classList.remove('show'); $('hint').classList.remove('on'); $('fb').classList.remove('on'); document.body.classList.remove('rewinding'); G.__game.Game.mouse.on = false;
    if (F1.HUD.mouse) F1.HUD.mouse(null);
    if (F1.HUD.pit) F1.HUD.pit(null);
    $('center-big').classList.remove('show');
    F1.HUD.setup(r, F1.Game.settings);
    T.huds[name](r);
    await frame(); await frame(); await wait(420);
  };
  // ---------- what is wrong with what one sees ----------
  // Every piece of text on show: is all of it there, does it lie on other text, how large is it, is it a letter
  // standing in for an icon. The colours are compared outside, on the picture (tools/skinshot.py): `texts` is for that.
  // (data-deco on an element: text that is only decoration, left out of all this)
  const SIGNS = /[\u2190-\u21ff\u2300-\u23ff\u25a0-\u25ff\u2600-\u27bf\u2b00-\u2bff\ufe0f]|[\ud83c-\ud83e][\udc00-\udfff]/;
  const scrolls = e => { const c = getComputedStyle(e); return (/auto|scroll/.test(c.overflowY) && e.scrollHeight > e.clientHeight + 1) || (/auto|scroll/.test(c.overflowX) && e.scrollWidth > e.clientWidth + 1); };
  const name = e => { const L = []; for (let x = e; x && L.length < 3 && x.id !== 'screens' && x !== document.body; x = x.parentElement) L.unshift(x.id ? '#' + x.id : '.' + [...x.classList].join('.') || x.tagName.toLowerCase()); return L.map((n, k) => n === '.' ? 'i' : n).join(' '); };
  T.look = isHud => {
    const st = document.createElement('style'); st.textContent = '* { pointer-events: auto !important; }'; document.head.appendChild(st);
    const roots = (isHud ? ['hud', 'hint', 'fb', 'touch', 'viewer'].map($) : [document.querySelector('.scr.on') || F1.UI.UI.cur.el]).filter(Boolean);
    const min = document.body.classList.contains('compact') ? 11 : 12, bad = [], texts = [], W = innerWidth, H = innerHeight;
    const say = (kind, el, text, more = '') => bad.push({ kind, where: name(el), text: String(text).trim().slice(0, 60), more });
    const seen = new Map();
    // is the element drawn at all, how strongly, and what may scroll it
    const state = e => {
      if (seen.has(e)) return seen.get(e);
      const c = getComputedStyle(e), up = e.parentElement && !roots.includes(e) ? state(e.parentElement) : { o: 1, on: true, scr: [], deco: false };
      const r = { c, o: up.o * +c.opacity, on: up.on && c.display !== 'none', scr: scrolls(e) ? [...up.scr, e] : up.scr, deco: up.deco || e.hasAttribute('data-deco') };
      seen.set(e, r); return r;
    };
    const inScroll = (s, x, y) => s.scr.some(e => { const b = e.getBoundingClientRect(); return x < b.left + 1 || x > b.right - 1 || y < b.top + 1 || y > b.bottom - 1; });
    // what lies over element e at a point: a surface one cannot see through
    const solid = q => { const m = /rgba?\(([^)]+)\)/.exec(getComputedStyle(q).backgroundColor), a = m ? m[1].split(',') : []; return a.length === 3 || +a[3] > 0.8; };
    const cover = (e, hit) => { for (const q of hit) { if (q === e || q.contains(e) || e.contains(q)) return null; if (solid(q) && state2(q) > 0.8) return q; } return null; };
    const state2 = q => { let o = 1; for (let x = q; x; x = x.parentElement) o *= +getComputedStyle(x).opacity; return o; };
    const dots = e => { for (let q = e, k = 0; q && k < 3; q = q.parentElement, k++) if (getComputedStyle(q).textOverflow === 'ellipsis' && q.scrollWidth > q.clientWidth + 1) return true; return false; };
    for (const root of roots) {
      const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
      while (w.nextNode()) {
        const n = w.currentNode, t = n.data.trim(), e = n.parentElement;
        if (!t || /^(style|script|title|option)$/i.test(e.tagName) || e.closest('svg')) continue;
        const s = state(e);
        if (!s.on || s.o < 0.08 || s.c.visibility !== 'visible' || s.deco) continue;
        const range = document.createRange(); range.selectNodeContents(n);
        const rects = [...range.getClientRects()].filter(r => r.width > 1 && r.height > 1);
        if (!rects.length) continue;
        const k = e.offsetWidth ? e.getBoundingClientRect().width / e.offsetWidth : 1, fs = parseFloat(s.c.fontSize) * (k > 0.05 && Math.abs(k - 1) > 0.03 ? k : 1), cut = dots(e);
        if (cut) say('shortened', e, t);
        if (SIGNS.test(t)) say('sign', e, t);
        let any = false;
        for (const r of rects) {
          let shown = false;
          // (three points on the line: each must belong to this text, unless it is scrolled out of its list)
          const y = r.top + r.height / 2;
          for (const x of [r.left + 2, r.left + r.width / 2, r.right - 2]) {
            if (inScroll(s, x, y)) continue;
            if (x < 0 || x > W || y < 0 || y > H) { if (!s.scr.length) { say('off the screen', e, t); break; } continue; }
            const hit = document.elementsFromPoint(x, y);
            if (!hit.some(q => q === e || e.contains(q))) { if (!cut) say('cut off', e, t); break; }
            const over = cover(e, hit);
            // (a list that runs under a bar that stays is how a phone screen works)
            if (over) { if (!s.scr.length) say('covered', e, t, 'by ' + name(over)); shown = false; break; }
            shown = true;
          }
          // (top and bottom of the letters against whatever cuts them)
          for (let q = e; q && !roots.includes(q); q = q.parentElement) {
            const c = getComputedStyle(q); if (!/hidden|clip/.test(c.overflowY + c.overflowX) || scrolls(q)) continue;
            const b = q.getBoundingClientRect(), v = r.height * 0.2;
            if (/hidden|clip/.test(c.overflowY) && (r.top + v < b.top - 1 || r.bottom - v > b.bottom + 1)) { if (!inScroll(s, r.left + 2, r.top + r.height / 2)) say('cut off', e, t, 'in height'); break; }
          }
          if (shown) any = true;
          if (shown) texts.push({ e, t: t.slice(0, 60), c: s.c.webkitTextFillColor || s.c.color, o: s.o, fs, b: +s.c.fontWeight >= 700, x: r.left, y: r.top, w: r.width, h: r.height, dis: !!e.closest('.dis,.off,.dim,[disabled],.out') });
        }
        if (any && fs < min - 0.05) say('small', e, t, fs.toFixed(1) + ' px');
      }
      for (const e of root.querySelectorAll('*')) for (const p of ['::before', '::after']) { const c = getComputedStyle(e, p).content; if (c && c !== 'none' && c !== 'normal' && SIGNS.test(c) && state(e).on && state(e).o > 0.08) say('sign', e, c, p); }
    }
    // text on text: the letters' own height, not the whole line's
    for (let i = 0; i < texts.length; i++) for (let j = i + 1; j < texts.length; j++) {
      const a = texts[i], b = texts[j];
      if (a.e === b.e) continue;
      const x = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x), y = Math.min(a.y + a.h * 0.78, b.y + b.h * 0.78) - Math.max(a.y + a.h * 0.24, b.y + b.h * 0.24);
      if (x < 2 || y < 1.5) continue;
      const px = Math.max(a.x, b.x) + x / 2, py = Math.max(a.y + a.h * 0.24, b.y + b.h * 0.24) + y / 2, hit = document.elementsFromPoint(px, py);
      if ([a, b].every(q => hit.some(z => z === q.e || q.e.contains(z)))) say('on other text', a.e, a.t, 'and "' + b.t + '"');
    }
    // the items: each somewhere one can reach, and the one in focus in sight
    if (!isHud) {
      const cur = F1.UI.UI.cur, items = F1.UI.UI.items, tab = cur.tabs && cur.tabs.get();
      items.forEach((it, k) => {
        if (it.tab != null && tab != null && it.tab !== tab) return;
        const b = it.el.getBoundingClientRect(), s = document.contains(it.el) ? state(it.el) : null;
        const hidden = !s || !s.on || !b.width || !b.height;
        // (a phone's bar carries the main action in place of its button)
        if (hidden && it.gone) return; // (an option of the race setup that does not apply now)
        if (hidden) { if (!(document.body.classList.contains('compact') && it.el.matches('.go,.gx-go,.wl-skip'))) say('item gone', it.el, it.el.textContent || k); return; }
        const cx = b.left + b.width / 2, cy = b.top + b.height / 2;
        if ((cx < 0 || cx > W || cy < 0 || cy > H) && !s.scr.length) say('item off the screen', it.el, it.el.textContent);
        if (k === F1.UI.UI.focus && (cx < 0 || cx > W || cy < 0 || cy > H)) say('focus out of sight', it.el, it.el.textContent);
      });
    }
    for (const f of document.fonts) if (f.status === 'error') bad.push({ kind: 'font missing', where: f.family + ' ' + f.weight, text: '', more: '' });
    st.remove();
    return { bad, texts: texts.map(({ e, ...q }) => Object.assign(q, { where: name(e) })) };
  };
  // the same picture without its letters, for the colours behind them
  T.bare = on => { let s = $('no-letters'); if (on && !s) { s = document.createElement('style'); s.id = 'no-letters'; s.textContent = '* { -webkit-text-fill-color: transparent !important; text-shadow: none !important; -webkit-text-stroke-color: transparent !important; transition: none !important; }'; document.head.appendChild(s); } else if (!on && s) s.remove(); };
  // the screen's elements as an outline: tag, classes, the attributes that matter, the first words; repeats are counted
  T.outline = () => {
    const out = [], ITEM = new Set(F1.UI.UI.items.map(i => i.el)), cur = F1.UI.UI.cur;
    const sig = e => e.tagName.toLowerCase() + (e.id ? '#' + e.id : '') + [...e.classList].filter(c => c !== 'f' && c !== 'scr').map(c => '.' + c).join('') + [...e.attributes].filter(a => /^data-/.test(a.name)).map(a => '[' + a.name + ']').join('');
    const walk = (e, d) => {
      let last = null, n = 0;
      const more = () => { if (n) out.push('  '.repeat(d) + `(and ${n} more like it)`); n = 0; };
      for (const c of e.children) {
        if (c.tagName.toLowerCase() === 'svg') continue;
        const s = sig(c) + (ITEM.has(c) ? ' *item' : '');
        if (s === last) { n++; continue; }
        more(); last = s;
        const t = [...c.childNodes].filter(x => x.nodeType === 3).map(x => x.data.trim()).filter(Boolean).join(' ');
        out.push('  '.repeat(d) + s + (c.getAttribute('style') ? ` style="${c.getAttribute('style')}"` : '') + (t ? `  "${t.slice(0, 48)}"` : '')); walk(c, d + 1);
      }
      more();
    };
    walk(cur.el, 1);
    return `#${cur.el.id}   ${F1.UI.UI.items.length} items, nav ${cur.nav || 'v'}${cur.primary ? ', primary ' + cur.primary.label : ''}\n` + out.join('\n');
  };
  // the HUD's own time per frame, ms: the race changing as it would
  T.cost = async (frames = 1500) => {
    await T.hud('race');
    const r = race(), p = r.player, s = F1.Game.settings, v = [];
    // (and how often it touches the page: that is what the browser then has to style, lay out and paint)
    let writes = 0; const eye = new MutationObserver(L => { writes += L.length; }); eye.observe($('hud'), { subtree: true, childList: true, characterData: true, attributes: true });
    for (let k = 0; k < frames; k++) {
      r.time += 1 / 60; p.speed = 60 + 25 * Math.sin(k / 40); p.rpm = 9000 + (k * 37) % 3300; p.gear = 3 + (k >> 5) % 6; p.soc = 0.5 + 0.4 * Math.sin(k / 300); p.ctl.throttle = p.throttleOut = 0.5 + 0.5 * Math.sin(k / 25);
      if (k % 15 === 0) r.order.forEach(c => { c.interval = Math.max(0.1, c.interval + 0.1 * Math.sin(k + c.pos)); });
      const t0 = performance.now(); F1.HUD.update(r, p, 1 / 60, s, { delta: Math.sin(k / 90) }); v.push(performance.now() - t0);
      if (k % 30 === 29) await frame();
    }
    writes += eye.takeRecords().length; eye.disconnect();
    const q = v.slice(100).sort((a, b) => a - b);
    return { mean: q.reduce((a, b) => a + b, 0) / q.length, p50: q[q.length >> 1], p99: q[Math.floor(q.length * 0.99)], max: q[q.length - 1], writes: writes / frames };
  };
})(window);
