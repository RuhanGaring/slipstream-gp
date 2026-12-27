// The order in which a frame's solid things are drawn, where three.js's own order is too dear. What is drawn first and
// painted over later has run its shader for nothing, so the two largest surfaces of a frame wait for the things in front,
// and the cars, which stand in front of the road, go before it:
//   the cars  first
//   the sea   after the town, before the open ground and the hills
//   the sky   last of all, on Low and below
// The picture stays the same. Everything else keeps its place (renderOrder: roads and paint 0 to 2, ground 4 and 5, hills 6).
(function (G) {
  'use strict';
  const F1 = G.F1, THREE = G.THREE;

  // Most of the sea's sheet lies under the town. After the ground as well was slower: that lies under the water and has
  // the dearer shader.
  const SEA_ORDER = 3.5;
  const CARS_ORDER = -1;
  // The photographed sky, the painted one, the cloud deck, and the reflection probe's copy of the deck.
  const MAX_SKIES = 4;

  let renderer = null, scene = null, isSky = null, farDepth = 1;
  let skiesToCome = 0;
  const skies = new Array(MAX_SKIES).fill(null), prepared = new WeakSet();

  // A car's glass and decals blend with what is behind them and keep their place.
  function carFirst(body) {
    body.traverse(part => {
      if (part.isMesh && !part.renderOrder && [].concat(part.material).every(hidesWhatIsBehind)) part.renderOrder = CARS_ORDER;
    });
  }

  // Where the sea stands at exactly the depth of a hull or a wall, that one stays, as when it was drawn over the sea.
  function seaAfterTown(mesh) {
    mesh.renderOrder = SEA_ORDER;
    mesh.onBeforeRender = (r, s, c, g, material) => { material.depthFunc = THREE.LessDepth; };
    mesh.onAfterRender = (r, s, c, g, material) => { material.depthFunc = THREE.LessEqualDepth; };
  }

  // isSky(material): whether it paints the sky. farDepth: the depth buffer's value infinitely far away.
  // Not called where the shaders write the depth themselves (logarithmic depth): there skyLast does nothing.
  function init(o) {
    renderer = o.renderer;
    scene = o.scene;
    isSky = o.isSky;
    farDepth = o.farDepth;
  }

  function skyLast(on) {
    if (!renderer) return;
    skiesToCome = 0;
    renderer.orderSolids = on ? skyAfterSolids : null;
  }

  // three.js hands over the solid things in drawing order (renderer.orderSolids, added to js/vendor/three.min.js). The sky
  // goes in before the first thing that blends with what is behind it or leaves no depth. Runs every frame: no garbage.
  function skyAfterSolids(items, drawnScene) {
    skiesToCome = 0;
    if (drawnScene !== scene) return items;
    const count = takeSkies(items), end = endOfSolids(items, count);
    if (count && end > count) {
      for (let i = count; i < end; i++) items[i - count] = items[i];
      for (let i = 0; i < count; i++) items[end - count + i] = skies[i];
      skiesToCome = count;
    }
    skies.fill(null);
    return items;
  }

  function takeSkies(items) {
    let n = 0;
    while (n < MAX_SKIES && n < items.length && isSky(items[n].material)) {
      prepareSky(items[n].object);
      skies[n] = items[n];
      n++;
    }
    return n;
  }

  function endOfSolids(items, from) {
    let i = from;
    while (i < items.length && hidesWhatIsBehind(items[i].material)) i++;
    return i;
  }

  function hidesWhatIsBehind(m) {
    return m.depthWrite && m.depthTest && !m.transparent && (m.blending === THREE.NormalBlending || m.blending === THREE.NoBlending);
  }

  // A late sky is drawn with a depth range of one point, infinitely far, so the depth test leaves it only the pixels that
  // nothing has touched.
  function prepareSky(mesh) {
    if (prepared.has(mesh)) return;
    prepared.add(mesh);
    const gl = renderer.getContext(), before = mesh.onBeforeRender;
    mesh.onBeforeRender = function (r, s, c, g, material, group) {
      before.call(this, r, s, c, g, material, group);
      if (!skiesToCome) return;
      material.depthTest = true;
      gl.depthRange(farDepth, farDepth);
    };
    mesh.onAfterRender = (r, s, c, g, material) => {
      if (!skiesToCome) return;
      skiesToCome--;
      material.depthTest = false;
      gl.depthRange(0, 1);
    };
  }

  F1.R3DrawOrder = { init, carFirst, seaAfterTown, skyLast };
})(window);
