// The car's real longitudinal limits, measured from the physics (a "ggv" table in the TUM sense, the
// longitudinal half): for each speed, full braking (ABS on, as the AI drives) and full throttle
// (traction control on, auto gears), wheels straight, tyres and brakes at race temperature, race fuel.
// Each sample: the car put on Kestrel's main straight at that speed, settled 0.12 s, then the mean
// over the next 0.1 s. Prints both tables next to the AI's old formulas, and with WRITE=1 stores
// them in js/ggv.js (per physics, v2 and classic, and per class of car, js/car-classes.js), 5 m/s apart from 0 to
// 100 m/s. Only those named are measured again; the others stay as they are in the file.
//   node tools/ggv.js [team index] [name ...]
const fs = require('fs'), path = require('path');
const F1 = require('./load')(['util.js', 'tracks.js', 'car.js', 'damage.js', 'softbody.js', 'raceline.js', 'lines.js', 'limits.js', 'data.js', 'ai.js', 'race.js']);
const team = +(process.argv[2] || 0);
const VS = []; for (let v = 0; v <= 100; v += 5) VS.push(v);
const { CLASSES } = F1.Car, named = process.argv.slice(3), out = F1.GGV.T;
for (const phys of named.length ? named : ['v2', 'classic', ...Object.keys(CLASSES)]) {
  // (a class not measured yet: made with the default car's table until its own is there)
  const car = CLASSES[phys] ? phys : '', { tyreT, brakeT } = F1.Car.kitOf(F1.Car.baseSpec({ car })).plan;
  if (!out[phys]) out[phys] = out.v2;
  const race = F1.Race.create({ track: 'kestrel', mode: 'sim', laps: 3, difficulty: 4, team, driver: 0, grid: 1, field: 1, seed: 300, spectate: true, car, phys: phys === 'classic' ? phys : undefined, assists: { abs: true, tc: 1, autoGear: true, damage: false }, safetyCar: 'off', mandatory: false });
  const c = race.player; race.autoPlayer = false;
  while (!race.green) F1.Race.step(race, 1 / 240);
  const tr = race.track;
  // the middle of the longest straight
  let best = 0, at = 0, run = 0;
  for (let i = 0; i < 2 * tr.N; i++) { const k = i % tr.N; run = Math.abs(tr.line.kap[k]) < 1 / 2000 ? run + 1 : 0; if (run > best) { best = run; at = k; } }
  const i0 = (at - Math.floor(best / 2) + tr.N) % tr.N;
  const x0 = tr.x[i0], y0 = tr.y[i0], h0 = Math.atan2(tr.ty[i0], tr.tx[i0]);
  const measure = (v, brake) => {
    if (v < 1) return null;
    F1.Car.place(c, x0, y0, h0); c.vx = Math.cos(h0) * v; c.vy = Math.sin(h0) * v; c.r = 0; c.u = v; c.v = 0; c.speed = v;
    F1.Car.syncWheels ? F1.Car.syncWheels(c) : c.wheels.forEach(w => { w.omega = v / c.spec.R; });
    c.wheels.forEach(w => { F1.Car.setTyreTemp(w, tyreT); w.brakeT = brakeT; });
    c.fuel = 40; c.soc = 0.6; c.tcMod = 1;
    if (!brake) { c.gear = 1; for (let g = 1; g <= c.spec.gears.length; g++) { const rpm = v / c.spec.R * c.spec.gears[g - 1] * 60 / (2 * Math.PI); if (rpm < (c.spec.rpmShift || c.spec.rpmLimit) - 200) { c.gear = g; break; } } }
    let t = 0, v0 = null, t0 = 0;
    while (t < 0.22) {
      c.ctl.throttle = brake ? 0 : 1; c.ctl.brake = brake ? 1 : 0; c.ctl.steer = 0; c.ctl.steerDirect = 0;
      F1.Race.step(race, 1 / 240); t += 1 / 240;
      if (v0 == null && t >= 0.12) { v0 = c.u; t0 = t; }
    }
    return +(((brake ? v0 - c.u : c.u - v0) / (t - t0))).toFixed(2);
  };
  const brk = VS.map(v => measure(v, true)), acc = VS.map(v => measure(v, false));
  brk[0] = brk[1]; acc[0] = acc[1];
  // (a reading that fell into a gearshift, on a car whose shifts take longer: between its neighbours')
  if (car) for (let k = 1; k < VS.length - 1; k++) if (acc[k] < acc[k + 1]) acc[k] = +((acc[k - 1] + acc[k + 1]) / 2).toFixed(2);
  // (2026-12-14) brk above is read 0.12 s after the car is put down at speed, before its downforce has the tyres
  // loaded: above 180 km/h it is 20 to 30 per cent short of what the car stops at in a real braking zone. brkZone
  // is that: a full stop from 360 km/h on the flat pad after a second at speed (as tools/physsuite.js's braking
  // rigs), ABS on, the mean deceleration in each 5 m/s band. The player's racing-line guide brakes on it; the
  // AI's plan keeps brk.
  const flat = require('./flat.js')(F1), DT = 1 / 240, bins = {};
  F1.Car.place(c, 0, 0, 0); c.vx = c.u = c.speed = 100.5; c.vy = c.v = 0; c.r = 0; c.h = 0; F1.Car.syncWheels(c); c.gear = c.spec.gears.length;
  c.wheels.forEach(w => { F1.Car.setTyreTemp(w, tyreT); w.brakeT = brakeT; }); c.fuel = 40; c.soc = 0.6; c.tcMod = 1;
  for (let t = 0; t < 1; t += DT) { c.ctl.throttle = 1; c.ctl.brake = 0; c.ctl.steer = 0; c.ctl.steerDirect = 0; F1.Car.step(c, flat, DT); }
  for (let t = 0; t < 12 && c.speed > 2; t += DT) {
    const u0 = c.u; c.ctl.throttle = 0; c.ctl.brake = 1; c.ctl.steer = 0; c.ctl.steerDirect = 0; F1.Car.step(c, flat, DT);
    if (t < 0.15) continue;
    const b = Math.round(c.speed / 5); (bins[b] = bins[b] || []).push((u0 - c.u) / DT);
  }
  const brkZone = VS.map((v, k) => bins[k] ? +(bins[k].reduce((a, b) => a + b) / bins[k].length).toFixed(2) : null);
  for (let k = 0; k < VS.length; k++) if (brkZone[k] == null && k > 0 && brkZone[k - 1] != null) brkZone[k] = +(brkZone[k - 1] + (brkZone[k - 1] - (brkZone[k - 2] || brkZone[k - 1]))).toFixed(2);
  if (brkZone[0] == null) brkZone[0] = brkZone[1];
  out[phys] = { brk, acc, brkZone };
  console.log(phys, 'brkZone', JSON.stringify(brkZone));
  const sp = c.spec, m = sp.mass + c.fuel, mu = sp.mu * (sp.muX || 1);
  const A0 = mu * 9.81, A1 = (mu * 0.5 * 1.225 * sp.ClA + 0.5 * 1.225 * sp.CdA) / m;
  const tab = F1.Raceline.accelTable ? F1.Raceline.accelTable(sp, sp.mu * 1.0) : null;
  console.log(`${phys}: speed  real brake  AI stop model  AI aCap  |  real accel  plan accel table`);
  VS.forEach((v, k) => console.log(`  ${String(v).padStart(3)}  ${String(brk[k]).padStart(6)}  ${(A0 + A1 * v * v).toFixed(1).padStart(6)}  ${(33.24 + 0.0047 * v * v).toFixed(1).padStart(6)}  |  ${String(acc[k]).padStart(6)}  ${tab ? tab[Math.min(tab.length - 1, v)].toFixed(1).padStart(6) : '--'}`));
}
if (process.env.WRITE === '1') {
  const P = path.join(__dirname, '..', 'js', 'ggv.js');
  fs.writeFileSync(P, `// The car's measured longitudinal limits (tools/ggv.js): full braking and full-throttle acceleration,
// m/s^2, every 5 m/s from 0 to 100 m/s, straight, tyres and brakes at race temperature, 40 kg of fuel.
// The AI's speed plan (js/raceline.js) and its stop check (js/ai.js) brake on these instead of the
// grip-and-downforce formula, which promised 54 m/s^2 at 250 km/h where the car makes 36. brkZone is the
// braking in a real braking zone, after a second at speed (the player's racing-line guide brakes on it).
(function simModule(G) {
  'use strict';
  (G.F1simMods = G.F1simMods || []).push(simModule); // the race and learning workers rebuild the sim from these
  const F1 = G.F1 = G.F1 || {};
  const T = ${JSON.stringify(out)};
  const at = (a, v) => { const f = Math.max(0, Math.min(a.length - 1.001, v / 5)), i = Math.floor(f); return a[i] + (a[i + 1] - a[i]) * (f - i); };
  const of = key => T[key] || T.classic; // (key: js/car.js paceKey)
  F1.GGV = { T, step: 5, brk: (key, v) => at(of(key).brk, v), brkZone: (key, v) => { const t = of(key); return at(t.brkZone || t.brk, v); }, acc: (key, v) => at(of(key).acc, v) };
})(typeof window !== 'undefined' ? window : globalThis);
`);
  console.log('wrote', P);
}
setTimeout(() => process.exit(0), 50);
