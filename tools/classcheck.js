// What a class of car does on the flat pad (js/car-classes.js): cornering and braking by speed, acceleration, top speed
// and the temperatures it settles at. node tools/classcheck.js [id ...]   (none: every class; 2026: the default car)
const F1 = require('./load')(['util.js', 'tracks.js', 'car.js']), flat = require('./flat')(F1);
const { Car } = F1, DT = 1 / 240, G = 9.81, KMH = 3.6;
const { log } = console;

function make(id, kmh, assist) {
  const car = id === '2026' ? '' : id, { plan } = Car.kitOf(Car.baseSpec({ car }));
  const c = Car.makeCar({ id: 0, car, compound: 'M', fuel: 40, assist: Object.assign({ abs: true, tc: 1, autoGear: true }, assist) });
  Car.place(c, 0, 0, 0);
  c.vx = c.u = c.speed = kmh / KMH;
  const k = c.spec.gears.findIndex(r => c.speed / c.spec.R * r * 60 / (2 * Math.PI) < c.spec.rpmShift - 300);
  c.gear = k < 0 ? c.spec.gears.length : k + 1;
  Car.syncWheels(c);
  for (const w of c.wheels) {
    Car.setTyreTemp(w, plan.tyreT);
    w.brakeT = plan.brakeT;
  }
  return c;
}
function drive(c, throttle, brake, steer) {
  Object.assign(c.ctl, { throttle, brake, steer: 0, steerDirect: steer });
  Car.step(c, flat, DT);
}
// steering wound on slowly at a held speed: the most it corners with, g, and how far round the car had turned to the road there
function corner(id, kmh) {
  const c = make(id, kmh), v = kmh / KMH;
  let best = 0, slip = 0;
  for (let t = 0; t < 7; t += DT) {
    const throttle = Math.max(0, Math.min(1, 0.3 + (v - c.speed) * 0.6));
    drive(c, throttle, 0, c.spec.lockF * Math.min(1, t / 7) * Math.min(1, 26 / v));
    const g = Math.abs(c.r) * c.speed / G;
    if (g > best && Math.abs(c.speed - v) < 4) {
      best = g;
      slip = Math.abs(Math.atan2(c.v, c.u)) * 57.3;
    }
  }
  return { g: best, slip, spun: Math.abs(Math.atan2(c.v, c.u)) > 0.5 };
}
// a stop: metres and seconds, and the mean braking (g) as it passes each of the speeds
function stop(id, from, marks) {
  const c = make(id, from), g = {};
  for (let t = 0; t < 0.6; t += DT) drive(c, 0.5, 0, 0);
  c.vx = c.u = c.speed = from / KMH;
  Car.syncWheels(c);
  const x0 = c.x;
  let t = 0;
  while (c.speed > 0.5 && t < 12) {
    const v0 = c.speed;
    drive(c, 0, 1, 0);
    t += DT;
    for (const m of marks) if (Math.abs(c.speed * KMH - m) < 6) (g[m] = g[m] || []).push((v0 - c.speed) / DT / G);
  }
  const mean = a => a.reduce((x, y) => x + y, 0) / a.length;
  return { m: c.x - x0, s: t, g: marks.map(m => mean(g[m] || [0])), disc: c.wheels.map(w => Math.round(w.brakeT)) };
}
function sprint(id) {
  const c = make(id, 0), at = {};
  c.gear = 1;
  let t = 0;
  for (; t < 60; t += DT) {
    drive(c, 1, 0, 0);
    for (const m of [100, 200]) if (!at[m] && c.speed * KMH >= m) at[m] = t;
  }
  return { at, top: c.speed * KMH };
}
const two = v => (v == null ? '  - ' : v.toFixed(2));
const ids = process.argv.slice(2), speeds = [60, 120, 200, 250];
for (const id of ids.length ? ids : Object.keys(Car.CLASSES)) {
  const turns = speeds.map(v => corner(id, v)), spun = speeds.filter((v, k) => turns[k].spun);
  const s = sprint(id), far = stop(id, 250, speeds), near = stop(id, 200, []);
  log(`${id}: km/h ${speeds.join(' / ')}`);
  log(`  cornering g ${turns.map(r => two(r.g)).join(' / ')}   body slip ${turns.map(r => r.slip.toFixed(1)).join(' / ')} deg`);
  if (spun.length) log(`  SPUN at ${spun.join(', ')}`);
  log(`  braking g   ${far.g.map(two).join(' / ')}`);
  log(`  250-0 in ${far.m.toFixed(0)} m, ${far.s.toFixed(1)} s; 200-0 in ${near.m.toFixed(0)} m, ${near.s.toFixed(1)} s`);
  log(`  discs after it ${far.disc.join(' ')} C`);
  log(`  0-100 ${two(s.at[100])} s, 0-200 ${two(s.at[200])} s, top ${s.top.toFixed(0)} km/h`);
}
