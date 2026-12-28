// The first use of shader programs while the menu is up. On Direct3D a program is only finished at its first draw, and three
// asks the driver about it just before; asked behind a queue of other work, the page stood still for up to two seconds.
//   cardDone    waits, the page free, until the graphics card has done all it was sent
//   learn       has three ask about every program that is built, while the card has nothing else to do
//   inPortions  draws a picture nobody sees a few new programs at a time
//
// Only draws of the picture itself are ever left out: its scenes carry userData.ofPicture. Whatever else is drawn on the way (a
// texture's mean colour, a filtered sky, a car seen from afar) has a scene of its own, is often kept for good, and is drawn whole.
// What is taken from the picture's own scene and kept has to ask partial() and wait for a whole picture.
(function (G) {
  'use strict';
  const F1 = G.F1 = G.F1 || {};

  const CARD_POLL = 4, CARD_LONGEST = 60000; // ms
  const SLICE = 10; // ms of the page's time in one go
  const NEW_PROGRAMS = 3; // first drawn in one portion: the menu's own picture waits for them too

  async function cardDone(renderer) {
    const gl = renderer.getContext();
    if (!gl.fenceSync) return;
    const sent = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0), t0 = performance.now();
    gl.flush();
    while (sent && performance.now() - t0 < CARD_LONGEST) {
      await F1.U.wait(CARD_POLL);
      if (gl.clientWaitSync(sent, 0, 0) !== gl.TIMEOUT_EXPIRED) break; // (done, or the context is lost)
    }
    gl.deleteSync(sent);
  }

  const learnt = new WeakSet();
  async function learn(renderer, stopped) {
    const open = renderer.info.programs.filter(program => !learnt.has(program) && program.isReady());
    if (!open.length) return;
    await cardDone(renderer);
    let t0 = performance.now();
    for (const program of open) {
      if (stopped()) return;
      learnt.add(program);
      if (!program.program) continue; // (deleted meanwhile)
      program.getUniforms();
      program.getAttributes();
      if (performance.now() - t0 < SLICE) continue;
      await F1.U.wait(0);
      t0 = performance.now();
    }
  }

  const drawn = new WeakSet();
  let partial = false; // a portion is being drawn: half a picture, nothing to measure or to keep

  // Whether this shape has not been drawn with this material yet, as far as `met` knows. (a program is finished for the
  // shape's layout too, and the shape and the material's pictures go to the card; drawn again they do nothing new)
  function isNew(met, geometry, material, object) {
    if (!met.has(geometry)) met.set(geometry, new Set());
    const seen = met.get(geometry), key = material.uuid + (object.isInstancedMesh ? 'I' : '') + (object.isSkinnedMesh ? 'S' : '');
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  }

  // One portion of `draw`: what is new in it from draw number `from` on, until enough of it was a program's first or the
  // time is up. Returns the number of the first draw left out, or -1 when none was.
  function portion(renderer, draw, from, met) {
    const real = renderer.renderBufferDirect;
    let at = 0, fresh = 0, next = -1, end = Infinity;
    renderer.renderBufferDirect = function (camera, scene, geometry, material, object) {
      // (shadow maps are drawn without a scene: they are the picture's)
      if (scene && !scene.userData.ofPicture) {
        real.apply(this, arguments);
        return;
      }
      const number = at++;
      if (number < from || next >= 0 || !isNew(met, geometry, material, object)) return;
      if (end === Infinity) end = performance.now() + SLICE; // (from the first draw: what comes before is the same each time)
      real.apply(this, arguments);
      const program = renderer.properties.get(material).currentProgram;
      if (program && !drawn.has(program)) {
        drawn.add(program);
        fresh++;
      }
      if (fresh >= NEW_PROGRAMS || performance.now() > end) next = number + 1;
    };
    partial = true;
    try { draw(); } finally {
      partial = false;
      renderer.renderBufferDirect = real;
    }
    return next < at ? next : -1;
  }

  // `draw` is called as often as it takes and has to make the same draws every time. met: what earlier pictures of the same
  // kind have drawn already.
  async function inPortions(renderer, draw, stopped, met = new WeakMap()) {
    for (let from = 0; from >= 0 && !stopped();) {
      from = portion(renderer, draw, from, met);
      await cardDone(renderer);
    }
  }

  F1.R3FirstUse = { cardDone, learn, inPortions, partial: () => partial };
})(typeof window !== 'undefined' ? window : globalThis);
