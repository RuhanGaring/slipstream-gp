// The detail settings: what the graphics levels change beside the plain knobs in js/game.js ADV. The code that builds and
// draws asks its own setting here (gfx.water, gfx.trackside ...), never which level is on; js/ui.js has a row for each.
//
// This file owns their names, their values from the lightest to the richest, what each level gives them, and what a setting
// saved before they existed (2026-12-27) meant: then one switch, lite, and the level's own name decided all of them.
(function (G) {
  'use strict';
  const F1 = G.F1 = G.F1 || {};

  // Each setting's values, the lightest first.
  //   depthMode    the depth buffer: plain keeps to 3 km of view and starts the picture further from the eye. Made with the
  //                page's graphics context, so a change restarts the game
  //   materials    simple compiles every lit material in its light version (js/r3-shaders.js R3_LITE)
  //   treeModels   simple: the light model from the camera on, flat pictures from 80 m (js/r3-eztree.js)
  //   forests      the woods on the hills: how many of their trees, and how far out (FORESTS)
  //   trackside    barriers, stands, pit buildings, lamps and tunnels: how soon they take their lighter models (KIT_LOD)
  //   crowdDist    metres to which a stand's spectators are figures and not painted rows
  //   cityDetail   houses, streets and quays of a town. blocks: no balconies either
  //   skyline      the towers behind a circuit
  //   countryside  fields, farms, yards, poles
  //   water        the shore's picture in a harbour, its ripples, the boats
  //   imported     an imported track without a choice of its own: light races it in the game's scenery, and all but full
  //                keep its pictures to 512 pixels
  //   skySize      pixels across the sky's photograph
  //   carModels    simple thins the meshes of the cars and, sooner, those of the pit crews
  //   carNearMax   cars drawn with their full model at once
  //   trackCache   megabytes of circuits driven before that stay on the graphics card
  const VALUES = {
    depthMode: ['plain', 'fine'],
    materials: ['simple', 'full'],
    treeModels: ['simple', 'full'],
    forests: ['off', 'sparse', 'reduced', 'medium', 'full'],
    trackside: ['minimal', 'sparse', 'reduced', 'full'],
    crowdDist: [0, 60, 90, 120],
    cityDetail: ['blocks', 'simple', 'medium', 'full'],
    skyline: ['simple', 'full'],
    countryside: ['simple', 'full'],
    water: ['simple', 'full'],
    imported: ['light', 'medium', 'full'],
    skySize: [2048, 4096],
    carModels: ['simple', 'full'],
    carNearMax: [2, 5, 10, 20],
    trackCache: [0, 250, 700],
  };
  const KEYS = Object.keys(VALUES);

  const FULL = {
    depthMode: 'fine', materials: 'full', treeModels: 'full', forests: 'full', trackside: 'full', crowdDist: 120, cityDetail: 'full',
    skyline: 'full', countryside: 'full', water: 'full', imported: 'full', skySize: 4096, carModels: 'full', carNearMax: 5, trackCache: 700,
  };
  // what the automatic quality's last step comes down to (js/game.js LADDER)
  const LIGHT = {
    materials: 'simple', treeModels: 'simple', forests: 'reduced', trackside: 'reduced', crowdDist: 60, cityDetail: 'simple',
    skyline: 'simple', countryside: 'simple', water: 'simple', carModels: 'simple', carNearMax: 2,
  };
  const LOW = Object.assign({}, FULL, LIGHT, { imported: 'light', skySize: 2048, trackCache: 250 });
  const POTATO = Object.assign({}, LOW, {
    depthMode: 'plain', forests: 'sparse', trackside: 'sparse', cityDetail: 'blocks', trackCache: 0,
  });
  const PRESETS = {
    rock: Object.assign({}, POTATO, { forests: 'off', trackside: 'minimal' }),
    potato: POTATO,
    low: LOW,
    medium: Object.assign({}, FULL, { forests: 'medium', crowdDist: 60, cityDetail: 'medium', imported: 'medium', skySize: 2048 }),
    high: Object.assign({}, FULL, { crowdDist: 90 }),
    ultra: FULL,
  };

  // share: of the trees planted; far: metres out to the last of them
  const FORESTS = {
    off: { share: 0, far: 0 },
    sparse: { share: 0.15, far: 2500 },
    reduced: { share: 0.45, far: 3500 },
    medium: { share: 0.7, far: 4500 },
    full: { share: 1, far: 7000 },
  };
  // the share of its usual distance at which a piece of the kit goes over to its lighter models (js/r3-kit.js K.lodK)
  const KIT_LOD = { minimal: 0.16, sparse: 0.2, reduced: 0.27, full: 1 };

  // ---------- settings saved before 2026-12-27 ----------
  // (boot: the level the page's graphics context was made for, kept when the player changed something else since)
  const bootLevel = old => (old.boot != null ? old.boot : old.preset);

  // What the renderer made of an old setting, switch by switch. For the six levels this is PRESETS (tools/gfxtest.js).
  function meaningOf(old) {
    const rock = bootLevel(old) === 'rock', plain = rock || bootLevel(old) === 'potato';
    const light = old.lite == null ? plain || old.preset === 'low' : !!old.lite;
    const lower = (rockValue, potatoValue, lowValue, above) => (rock ? rockValue : plain ? potatoValue : light ? lowValue : above);
    const sharpSky = old.preset === 'high' || old.preset === 'ultra', two = light ? 'simple' : 'full';
    return {
      depthMode: plain ? 'plain' : 'fine',
      materials: two, treeModels: two, skyline: two, countryside: two, water: two, carModels: two,
      forests: lower('off', 'sparse', 'reduced', old.preset === 'medium' || (!old.ssao && !sharpSky) ? 'medium' : 'full'),
      trackside: lower('minimal', 'sparse', 'reduced', 'full'),
      crowdDist: old.shadows === 'ultra' ? 120 : old.shadows === 'high' ? 90 : 60,
      cityDetail: lower('blocks', 'blocks', 'simple', old.ssao ? 'full' : 'medium'),
      imported: light ? 'light' : old.preset === 'medium' ? 'medium' : 'full',
      skySize: sharpSky ? 4096 : 2048,
      carNearMax: light ? 2 : 5,
      trackCache: plain ? 0 : old.preset === 'low' ? 250 : 700,
    };
  }

  // Gives saved graphics settings the detail settings they lack or hold a wrong value for, and takes the old switches out.
  function complete(saved) {
    const meant = meaningOf(saved);
    // (the road's shade was never traced beside a plain depth buffer, whatever its row said)
    if (saved.depthMode === undefined && meant.depthMode === 'plain') saved.roadShade = false;
    for (const key of KEYS) if (!VALUES[key].includes(saved[key])) saved[key] = meant[key];
    for (const old of ['lite', 'potato', 'rock', 'boot']) delete saved[old];
  }

  // the level whose values stand in for what a player's own mix was saved without
  function nearestLevel(saved) {
    if (saved.potato) return 'potato';
    return (saved.materials || meaningOf(saved).materials) === 'simple' ? 'low' : 'high';
  }

  // The depth buffer to start with. js/render3d.js makes its context before js/game.js has read the settings.
  // coarse: a touch screen, which starts on the potato level when nothing is saved.
  function savedDepth(saved, coarse) {
    if (!saved) return coarse ? 'plain' : 'fine';
    return VALUES.depthMode.includes(saved.depthMode) ? saved.depthMode : meaningOf(saved).depthMode;
  }

  // ---------- asking ----------
  // the lighter of two values of one setting
  const lighter = (key, a, b) => (VALUES[key].indexOf(b) < VALUES[key].indexOf(a) ? b : a);
  // a town in its light build: one small picture for all its walls, no lamps of its own in a harbour
  const plainCity = gfx => gfx.cityDetail === 'blocks' || gfx.cityDetail === 'simple';
  // what of the settings is built into a circuit: one that stands was built for these, and is built again when they have changed
  function builtFor(gfx, isTown) {
    return [gfx.materials, gfx.trackside === 'full', gfx.skyline, gfx.countryside, gfx.water, isTown ? gfx.cityDetail : ''].join(' ');
  }

  F1.GfxDetail = { VALUES, KEYS, PRESETS, LIGHT, FORESTS, KIT_LOD, complete, nearestLevel, savedDepth, lighter, plainCity, builtFor };
})(typeof window !== 'undefined' ? window : globalThis);
