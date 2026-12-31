// How a car brakes at the limit on the flat pad, without aids: at each speed the hardest braking there is, the pedal it
// takes, the pedal that locks a wheel, and how far the pedal has to come up before a locked wheel turns again. Then stops
// with ABS and without, on the best pedal. node tools/brakewindow.js [id ...]   (2026, free or a class of js/car-classes.js)
const F1 = require('./load')(['util.js', 'tracks.js', 'car.js']), flat = require('./flat')(F1);
const { Car } = F1, DT = 1 / 240, G = 9.81, KMH = 3.6, LOCKED = -0.3;
const OFF = { abs: false, absL: 0, tc: 0, tcL: 0, autoGear: true };
const { log } = console;

function make(id, kmh, assist) {
  const cfg = id === '2026' ? {} : id === 'free' ? { phys: id } : { car: id }, { plan } = Car.kitOf(Car.baseSpec(cfg));
  const c = Car.makeCar(Object.assign({ id: 0, compound: 'M', fuel: 40, assist: Object.assign({}, assist) }, cfg));
  Car.place(c, 0, 0, 0);
  const warm = () => {
    for (const w of c.wheels) {
      Car.setTyreTemp(w, plan.tyreT);
      w.brakeT = plan.brakeT;
    }
  };
  // (rolling for a moment first, for the downforce to press the car down)
  const hold = () => {
    c.vx = c.u = c.speed = kmh / KMH;
    const k = c.spec.gears.findIndex(r => c.speed / c.spec.R * r * 60 / (2 * Math.PI) < c.spec.rpmShift - 300);
    c.gear = k < 0 ? c.spec.gears.length : k + 1;
    Car.syncWheels(c);
  };
  hold();
  for (let t = 0; t < 1; t += DT) {
    drive(c, 0.3, 0);
    if (Math.abs(c.speed * KMH - kmh) > 2) hold();
  }
  hold();
  warm();
  return c;
}
function drive(c, throttle, brake) {
  Object.assign(c.ctl, { throttle, brake, steer: 0, steerDirect: 0 });
  Car.step(c, flat, DT);
}
const lockedWheel = c => c.wheels.findIndex(w => w.kappa < LOCKED);

// the pedal held for half a second: the braking over its second half (g), and which wheel locked, if any
function press(id, kmh, pedal) {
  const c = make(id, kmh, OFF);
  let from = 0, wheel = -1;
  for (let k = 0; k < 120; k++) {
    if (k === 60) from = c.speed;
    drive(c, 0, pedal);
    if (wheel < 0) wheel = lockedWheel(c);
  }
  return { g: (from - c.speed) / (60 * DT) / G, wheel };
}
// the most pedal for which `holds` is true, between 0.02 and 1
function most(holds) {
  let low = 0.02, high = 1;
  if (holds(high)) return high;
  while (high - low > 0.002) {
    const mid = (low + high) / 2;
    if (holds(mid)) low = mid;
    else high = mid;
  }
  return low;
}
// does a wheel locked for a tenth of a second turn again within 0.3 s at this pedal
function letsGo(id, kmh, pedal) {
  const c = make(id, kmh, OFF);
  let k = 0;
  while (lockedWheel(c) < 0 && k++ < 200) drive(c, 0, 1);
  for (k = 0; k < 24; k++) drive(c, 0, 1);
  const wheel = lockedWheel(c);
  for (k = 0; k < 72; k++) {
    drive(c, 0, pedal);
    if (c.wheels[wheel].kappa > LOCKED) return true;
  }
  return false;
}
function window(id, kmh) {
  const lock = most(p => press(id, kmh, p).wheel < 0), best = press(id, kmh, lock);
  const free = lock < 1 ? most(p => letsGo(id, kmh, p)) : null;
  return { g: best.g, lock, free, first: lock < 1 ? press(id, kmh, lock + 0.004).wheel : -1 };
}
// metres to a standstill with the pedal `of` the speed (km/h), and the share of the time a wheel was locked
function stop(id, from, assist, of) {
  const c = make(id, from, assist), x = c.x;
  let steps = 0, locked = 0;
  for (; c.speed > 1 && steps < 3000; steps++) {
    drive(c, 0, of(c.speed * KMH));
    if (c.speed > 5 && lockedWheel(c) >= 0) locked++;
  }
  return { m: c.x - x, locked: locked / steps };
}
const between = (rows, v) => {
  const k = rows.findIndex(r => r.kmh > v);
  if (k <= 0) return rows[k < 0 ? rows.length - 1 : 0].lock;
  const a = rows[k - 1], b = rows[k];
  return a.lock + (b.lock - a.lock) * (v - a.kmh) / (b.kmh - a.kmh);
};

for (const id of process.argv.length > 2 ? process.argv.slice(2) : ['2026', 'free']) {
  const rows = [70, 100, 120, 160, 200, 250].map(kmh => Object.assign({ kmh }, window(id, kmh)));
  log(`${id}\n  km/h   best g   lock pedal  first  free pedal  free/lock`);
  for (const r of rows) {
    const wheel = r.first < 0 ? 'none' : r.first < 2 ? 'front' : 'rear';
    const [free, share] = r.free == null ? ['-', '-'] : [r.free.toFixed(3), (r.free / r.lock).toFixed(2)];
    const cells = [[r.kmh, 6], [r.g.toFixed(2), 8], [r.lock.toFixed(3), 11], [wheel, 6], [free, 11], [share, 0]];
    log('  ' + cells.map(([text, wide]) => String(text).padEnd(wide)).join(' '));
  }
  for (const from of [100, 200, 300]) {
    const show = s => `${s.m.toFixed(1)} m (${(100 * s.locked).toFixed(0)} % locked)`;
    const abs = stop(id, from, { abs: true, tc: 1, autoGear: true }, () => 1), stamped = stop(id, from, OFF, () => 1);
    const best = stop(id, from, OFF, v => 0.97 * between(rows, v));
    log(`  ${from}-0: ABS ${show(abs)}, best pedal ${show(best)}, stamped ${show(stamped)}`);
  }
}
