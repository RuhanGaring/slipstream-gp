// The car's measured longitudinal limits (tools/ggv.js): full braking and full-throttle acceleration,
// m/s^2, every 5 m/s from 0 to 100 m/s, straight, tyres and brakes at race temperature, 40 kg of fuel.
// The AI's speed plan (js/raceline.js) and its stop check (js/ai.js) brake on these instead of the
// grip-and-downforce formula, which promised 54 m/s^2 at 250 km/h where the car makes 36.
(function simModule(G) {
  'use strict';
  (G.F1simMods = G.F1simMods || []).push(simModule); // the race and learning workers rebuild the sim from these
  const F1 = G.F1 = G.F1 || {};
  const T = {"v2":{"brk":[17.52,17.52,18.55,19.27,20.38,21.65,22.99,24.63,26.73,29.13,31.4,32.87,34.03,35.01,35.91,36.87,37.97,39.05,40.22,41.85,43.32],"acc":[9.63,9.63,9.48,9.72,10.31,10.62,12.42,14.48,15.49,14.52,13.17,11.62,10.53,9.28,8.09,7.12,1.35,-0.88,-2.78,-5.06,-5.63]},"classic":{"brk":[12.21,12.21,18.41,19.15,20.28,21.54,22.79,23.99,25.35,26.82,28.25,29.79,31.19,32.13,33.13,33.89,34.75,35.43,36.09,36.91,37.66],"acc":[10.58,10.58,11.4,12.03,12.1,11.58,13.54,15.41,6.96,14.81,13.5,11.88,10.6,9.46,8.25,7.18,1.28,-0.88,-2.75,-5.12,-5.67]}};
  const at = (a, v) => { const f = Math.max(0, Math.min(a.length - 1.001, v / 5)), i = Math.floor(f); return a[i] + (a[i + 1] - a[i]) * (f - i); };
  F1.GGV = { T, step: 5, brk: (phys, v) => at(T[phys === 'v2' ? 'v2' : 'classic'].brk, v), acc: (phys, v) => at(T[phys === 'v2' ? 'v2' : 'classic'].acc, v) };
})(typeof window !== 'undefined' ? window : globalThis);
