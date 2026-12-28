// The start of the game, in two halves. First what the menu needs, behind the boot screen: the files' check, the menus, the
// sound. Then, with the menu up and answering, what the next race needs: textures, cars, the likely circuit, its shaders.
// Until 2026-12-27 the menu waited for both, half a minute on every start.
// A race started meanwhile waits for what cannot be left half done (busy) and has the rest left out (standAside): it makes
// its own circuit and shaders.
(function (G) {
  'use strict';
  const F1 = G.F1 = G.F1 || {}, U = F1.U;
  const IDLE_BEFORE_DOWNLOAD = 2000; // ms: the offline copy goes on this long after the last of the race's things is ready

  const bar = (p, text, right) => { if (G.__boot) G.__boot(p, text, right); };
  const megabytes = bytes => (bytes / 1048576).toFixed(1);

  let game = null;          // what js/game.js hands over (begin)
  let downloadRest = null;  // the offline copy's background half (js/offline.js sync)
  let up = false;           // the menu is on the screen
  let aside = false;        // a race is loading: what is not begun yet is left out
  let through = false;      // nothing is made behind the menu any more
  let unbreakable = null;   // the part under way that a race has to wait for
  let progress = null;      // how far that part is: { text, done, all }, all 0 where there is nothing to count
  let finish = null;        // ends `finished`
  const finished = new Promise(resolve => { finish = resolve; }); // the next race's things are ready, or left to the race itself

  // The game's files against the offline cache (js/offline.js): changed code is fetched now and the page opened again with
  // it, once; all else comes in the background later.
  async function checkFiles() {
    const found = await F1.Offline.sync((done, total, left) => {
      const text = left ? 'Updating the game' : 'Game files ready';
      bar(0.88 * done / Math.max(1, total), text, `${megabytes(done)} / ${megabytes(total)} MB`);
    }).catch(() => null);
    try { // (sessionStorage can be blocked; the game still runs)
      if (found && found.codeChanged && !sessionStorage.getItem('sgpReloaded')) {
        sessionStorage.setItem('sgpReloaded', '1');
        location.reload();
        await new Promise(() => {});
      }
      sessionStorage.removeItem('sgpReloaded');
    } catch (e) { /* no session storage */ }
    downloadRest = found && found.rest;
  }

  // The sound is built here behind the boot screen (about 0.3 s: its rooms' echoes); it waits, paused, for the first click or
  // key. Built on that click it was a freeze, in the race when the race was the first thing touched.
  function buildSound() {
    try { F1.Audio.init(); } catch (e) { console.warn('audio init:', e); }
  }

  // the small line in the menu's corner
  function making(text) {
    document.getElementById('making').textContent = text;
  }
  // (also for the loading screen of a race that has to wait for it)
  function tell(text, done = 0, all = 0) {
    progress = { text, done, all };
    if (!aside) making(all ? `${text}  ${done} / ${all}` : text);
  }
  function countedShaders(work) {
    const done = F1.ShaderCount.watch(tell);
    return Promise.resolve(work()).finally(done);
  }

  const beforeMenu = () => [
    [0.88, 'Checking game files', checkFiles],
    [0.9, 'Preparing the menus', game.menus],
    [0.92, 'Preparing the sound', buildSound],
    [0.94, 'Preparing the circuit', game.circuit.plan],
    [0.95, 'Preparing the scene', game.title],
    [0.99, 'Almost there', game.pictures],
  ];

  const log = name => G.__bootLog.push([name, Math.round(performance.now()), game.renderer ? game.renderer.info.programs.length : 0]);

  async function begin(from) {
    game = from;
    G.__bootLog = [['scripts', Math.round(performance.now())]]; // (when each part was done, ms since the page opened)
    if (game.renderer) F1.R3Painters.ahead();
    for (const [p, text, work] of beforeMenu()) {
      bar(p, text);
      await U.wait(20); // (the boot screen shows what comes before it holds the page)
      const t0 = performance.now();
      try { await work(); } catch (e) {
        console.error(e);
        bar(p, 'Could not start. Reload the page to try again.');
        return;
      }
      U.measure('boot: ' + text, t0);
      log(text);
    }
  }

  // GPU-compressed photo textures where the browser can take them, else the JPEG copies, and the models a circuit is built
  // with: the trees (js/r3-eztree.js) and the kit (js/r3-kit.js)
  const loadTextures = () => (game.renderer ? [F1.R3T.ready(game.renderer), F1.R3EzTree.load(), F1.Kit.load()] : []);

  function loadPictures() {
    const cars = [...new Set(F1.Data.TEAMS.map(t => t.car).filter(Boolean))], textures = loadTextures();
    let done = 0;
    const one = () => tell('Loading textures and cars', ++done, textures.length + cars.length);
    return Promise.all([...textures.map(job => job.then(one)), F1.CarModels.loadAll(cars, one)]);
  }

  // needed: no race goes without it. whole: a race waits until it is through; what is neither ends by itself when a race loads
  const behindMenu = () => [
    { name: 'textures and cars', line: 'Loading textures and cars', work: loadPictures, needed: true, whole: true },
    { name: 'circuit', line: 'Building the circuit', work: game.circuit.build, whole: true },
    { name: 'shaders', work: () => (game.renderer ? countedShaders(game.circuit.warm) : null) },
    { name: 'skies', work: () => (game.renderer ? F1.R3T.venuesLater() : null) },
  ];

  async function menuShown() {
    up = true;
    for (const { name, line, work, needed, whole } of behindMenu()) {
      if (aside && !needed) break;
      if (line) tell(line); else making('');
      const t0 = performance.now(), job = Promise.resolve().then(work).catch(e => console.warn('start:', name, e));
      unbreakable = whole ? job : null;
      await job;
      unbreakable = null;
      U.measure('boot: ' + name, t0);
      log(name);
    }
    making('');
    through = true;
    finish();
    if (G.__game) G.__game.ready = true;
    await U.wait(IDLE_BEFORE_DOWNLOAD);
    if (downloadRest) downloadRest().catch(e => console.warn('offline download:', e));
  }

  F1.Startup = {
    begin, menuShown, finished,
    menuUp: () => up,
    through: () => through,
    // whether what can wait may have most of the processor: behind a loading screen, which nobody plays on, and in the menu
    // once nothing is made behind it any more
    spare: () => game.state() === 'loading' || (through && game.state() === 'menu'),
    standAside() {
      aside = true;
      making('');
    },
    // (null: nothing a race would have to wait for)
    busy: () => unbreakable,
    progress: () => (unbreakable ? progress : null),
  };
})(typeof window !== 'undefined' ? window : globalThis);
