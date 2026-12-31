// The car's measured longitudinal limits (tools/ggv.js): full braking and full-throttle acceleration,
// m/s^2, every 5 m/s from 0 to 100 m/s, straight, tyres and brakes at race temperature, 40 kg of fuel.
// The AI's speed plan (js/raceline.js) and its stop check (js/ai.js) brake on these instead of the
// grip-and-downforce formula, which promised 54 m/s^2 at 250 km/h where the car makes 36. brkZone is the
// braking in a real braking zone, after a second at speed (the player's racing-line guide brakes on it).
(function simModule(G) {
  'use strict';
  (G.F1simMods = G.F1simMods || []).push(simModule); // the race and learning workers rebuild the sim from these
  const F1 = G.F1 = G.F1 || {};
  const T = {"v2":{"brk":[16.62,16.62,18.81,19.15,19.96,21.05,22.58,24.42,26.4,28.47,29.51,30.55,31.66,32.49,33.2,33.97,35.11,36.39,37.62,38.97,40.47],"acc":[10.97,10.97,11.68,11.9,12.16,12.46,12.15,11.9,7.17,6.19,5.14,4.47,3.64,2.8,0.97,0.42,-0.28,-1.03,-1.76,-2.98,-3.86],"brkZone":[18.18,18.41,18.88,19.69,20.82,22.3,24.07,26.21,28.68,31.62,35.04,37.72,40.03,41.38,42.43,43.06,44.03,45.32,45.76,46.2,46.64]},"classic":{"brk":[15.52,15.52,18.35,19.17,20.13,21.42,22.67,23.86,24.96,25.98,27.12,28.2,29.2,29.92,30.6,31.22,31.92,32.9,33.9,34.87,35.86],"acc":[8.13,8.13,9.15,9.6,9.93,9.89,13.85,12.75,8.53,7.42,6.38,5.48,4.59,3.69,1.73,1.04,0.27,-0.39,-1.1,-2.46,-3.28],"brkZone":[16.87,18.5,19.06,19.86,20.93,21.63,24.19,26.18,28.83,31.58,34.59,37.29,38.84,39.92,40.5,41.45,42.09,42.92,43.34,43.76,44.18]},"gt3":{"brk":[14.59,14.59,15.54,15.8,16.13,16.49,16.85,17.48,18.18,18.8,19.47,20.19,20.82,21.39,21.96,22.61,23.33,24.06,24.79,25.49,26.08],"acc":[8.13,8.13,8.11,8.11,8.1,6.85,5.66,4.85,4.05,3.39,2.79,2.22,1.69,1.2,0.68,0.19,-2.83,-3.18,-3.56,-3.95,-4.37],"brkZone":[15.24,15.53,15.68,15.91,16.22,16.64,17.12,17.7,18.36,19.11,19.94,20.85,21.84,22.73,23.26,23.63,24,24.35,24.8,24.77,24.74]},"f1-2007":{"brk":[14.69,14.69,16.21,16.94,17.98,19.43,21.2,23.33,25.76,28.41,31.32,33.8,35.83,37.71,40.18,43.82,47.78,51.53,55.52,58.5,61.58],"acc":[9.69,9.78,10.12,10.59,11.16,11.88,12.59,12.38,12.16,10.12,9.28,7.52,6.09,4.67,3,1.91,0.34,-0.87,-9.45,-12.64,-14.74],"brkZone":[14.92,16.27,17.07,18.04,19.4,21.16,23.31,25.86,28.86,32.46,36.01,39.98,44.36,48.6,50.12,51.9,52.14,52.38,52.62,52.86,53.1]}};
  const at = (a, v) => { const f = Math.max(0, Math.min(a.length - 1.001, v / 5)), i = Math.floor(f); return a[i] + (a[i + 1] - a[i]) * (f - i); };
  const of = key => T[key] || T.classic; // (key: js/car.js paceKey)
  F1.GGV = { T, step: 5, brk: (key, v) => at(of(key).brk, v), brkZone: (key, v) => { const t = of(key); return at(t.brkZone || t.brk, v); }, acc: (key, v) => at(of(key).acc, v) };
})(typeof window !== 'undefined' ? window : globalThis);
