// The shaders counted on a loading screen, "84 / 212": built, of all of them. The number in all is known only once every one
// is asked for; until then the last load's number stands in, or on a first load the number so far. Then each is drawn once
// (on Direct3D it is only finished then), counted in batches.
(function (G) {
  'use strict';
  const F1 = G.F1 = G.F1 || {}, KEY = 'slip_shaders', EVERY = 100; // ms

  function last() {
    try { return +localStorage.getItem(KEY) || 0; } catch (e) { return 0; }
  }
  function keep(n) {
    try { localStorage.setItem(KEY, n); } catch (e) { /* storage unavailable */ }
  }

  // show(text, done, all), ten times a second, until the function it returns is called
  function watch(show) {
    const before = last();
    let on = true, drawing = false;
    (function look() {
      if (!on) return;
      const c = F1.R3.shaderCount(), all = Math.max(c.made, c.listed ? 0 : before);
      drawing = drawing || (c.draws > 0 && c.ready >= c.made);
      if (drawing) show('Finishing shaders', c.drawn, c.draws);
      else if (all) show('Compiling shaders', c.ready, all);
      F1.U.later(look, EVERY);
    })();
    return () => {
      on = false;
      keep(F1.R3.shaderCount().made);
    };
  }

  F1.ShaderCount = { watch };
})(typeof window !== 'undefined' ? window : globalThis);
