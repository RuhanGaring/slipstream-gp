// Shader programs outlive the materials that asked for them. three.js deletes a program with its last material and builds the
// same one again for the next: every race brings new cars, so two dozen programs were deleted and built again at each start.
//   keep   what there is now stays, whoever lets go of it
//   tidy   once a load has all its programs: what nothing uses any more is deleted, the rest is kept
(function (G) {
  'use strict';
  const F1 = G.F1 = G.F1 || {};

  // three counts a program's users in usedTimes and deletes it at none: being kept is one user more.
  const kept = new Set();

  function keep(renderer) {
    for (const program of renderer.info.programs) {
      if (kept.has(program)) continue;
      program.usedTimes++;
      kept.add(program);
    }
  }

  // As three's own releaseProgram, which it does not hand out.
  function remove(program, programs) {
    const at = programs.indexOf(program);
    programs[at] = programs[programs.length - 1];
    programs.pop();
    program.destroy();
  }

  function tidy(renderer) {
    for (const program of kept) {
      if (program.usedTimes > 1) continue;
      kept.delete(program);
      remove(program, renderer.info.programs);
    }
    keep(renderer);
  }

  F1.R3Programs = { keep, tidy };
})(typeof window !== 'undefined' ? window : globalThis);
