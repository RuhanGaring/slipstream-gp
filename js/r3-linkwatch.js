// Whether a shader program is finished, asked in a way that lets the browser keep it.
// The game asks before it draws, or the page stands still until the program is built (KHR_parallel_shader_compile, three's
// isReady). Chrome seems to answer for the last 128 programs linked from a note made at their linking, and a program that is
// finished by way of that note is not written to its store on the disk: it was built again on every visit after the browser
// had been closed. For an older program the driver itself is asked, and what is finished then is kept.
// So 128 empty programs are linked before the question, which takes a fifth of a millisecond and makes every real one older.
//
// 128 is no promise of Chrome's. It was found by counting what the store held after a visit: never asked, 8 of 8 programs
// were kept; asked, 0 of 8; asked behind 132 empty programs, 8 of 8; behind 64, 0 of 8. Should the number grow, the answers
// are as right as before and only the store misses programs again. The empty ones are made once and linked over and over.
(function (G) {
  'use strict';
  const F1 = G.F1 = G.F1 || {};

  const NOTES = 128;
  const LOOK = 16, REST = 10; // ms: the longest look at what is still being built, and the rest after it
  const NOT_YET = 4;          // programs still being built, one after the other: those behind them are not asked about

  let count = () => 0;

  function watch(gl) {
    const parallel = gl.getExtension('KHR_parallel_shader_compile');
    if (!parallel) return;
    const FINISHED = parallel.COMPLETION_STATUS_KHR;
    const link = gl.linkProgram, ask = gl.getProgramParameter, remove = gl.deleteProgram;
    const empty = Array.from({ length: NOTES }, () => gl.createProgram());
    const building = new Set(); // in the order of linking, which is about the order they are finished in
    let noted = false, rested = 0;

    // (the link status is what puts a program into the store; asked of a finished one it waits for nothing)
    function look() {
      if (noted) for (const program of empty) link.call(gl, program);
      noted = false;
      const end = performance.now() + LOOK;
      let notYet = 0;
      for (const program of building) {
        if (ask.call(gl, program, FINISHED)) {
          ask.call(gl, program, gl.LINK_STATUS);
          building.delete(program);
        } else notYet++;
        if (notYet === NOT_YET || performance.now() > end) break;
      }
      rested = performance.now() + REST;
    }

    count = () => {
      if (building.size && performance.now() >= rested) look();
      return building.size;
    };
    gl.linkProgram = program => {
      link.call(gl, program);
      building.add(program);
      noted = true;
    };
    gl.deleteProgram = program => {
      building.delete(program);
      remove.call(gl, program);
    };
    gl.getProgramParameter = (program, what) => {
      if (what !== FINISHED) return ask.call(gl, program, what);
      if (building.has(program) && performance.now() >= rested) look();
      return !building.has(program);
    };
  }

  // building: how many programs the browser is still at, as far as is known (0 where it cannot be asked)
  F1.R3LinkWatch = { watch, building: () => count() };
})(typeof window !== 'undefined' ? window : globalThis);
