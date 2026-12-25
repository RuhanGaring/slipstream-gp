// Is camber a real choice? What each end of the range does against the car as it comes: side force, braking, pull, the lap
// on a fast and on a stop and go circuit, and the inner edge of the tyres after a run of laps.
//   node tools/cambertest.js        two to three minutes
// The laps are worked out, not driven: a point on the racing line at what the car can do at each speed. They tell settings
// apart; they are not lap times, and they do not see what a steadier rear is worth to a driver.
'use strict';
process.env.GEN2 = '1';
global.window = global;
const F1 = require('./load')([
  'util.js', 'tracks.js', 'car.js', 'setup.js', 'damage.js', 'softbody.js', 'raceline.js', 'lines.js', 'limits.js', 'data.js',
  'ai.js', 'stewards.js', 'race.js',
]);
const flat = require('./flat')(F1);
const { Car, Setup, U } = F1;

const DT = 1 / 240;
const FAST_CIRCUIT = 'gen2-airfield-615-0-12-c2e1h0l2r2s2w2';
const SLOW_CIRCUIT = 'baku';
const SPEEDS = [50, 70, 90, 120, 150, 190, 230, 270, 310]; // km/h
const PEDALS = [-1, -0.6, -0.3, 0, 0.15, 0.3, 0.5, 0.7, 1]; // full brakes to full throttle
const ANGLES = Array.from({ length: 49 }, (_, k) => (k / 48 - 0.5) * Math.PI); // directions of force, from braking to pull
const SPUN = 0.2; // rad: a car standing this far across its way is past the limit
const MEAN = 24; // steps a force is averaged over

// ---------- what the car can do ----------
function testCar(setup, speed) {
  const spec = Setup.apply(Car.SPEC, Object.assign({}, Setup.BASE, setup));
  const car = Car.makeCar({ id: 0, compound: 'M', fuel: 30, spec, assist: { abs: true, tc: 1, autoGear: true, tyreSim: true } });
  Car.place(car, 0, 0, 0);
  car.loc.i = 0;
  car.vx = speed;
  Car.syncWheels(car);
  car.gear = speed > 70 ? 7 : speed > 45 ? 5 : speed > 28 ? 3 : 2;
  return car;
}

// One pedal held, the steering wound on slowly, the speed held from outside, the tyres at their best temperature. `reach`
// keeps the furthest the car got in each direction of ANGLES (m/s2).
function windOn(setup, kmh, pedal, reach) {
  const speed = kmh / 3.6, car = testCar(setup, speed);
  const steerRate = kmh > 180 ? 0.018 : kmh > 100 ? 0.03 : 0.06; // rad/s
  const steps = (kmh > 180 ? 7 : 6) / DT;
  let along = 0, across = 0;
  for (let k = 0; k < steps; k++) {
    if (k % MEAN === 0) for (const w of car.wheels) Car.setTyreTemp(w, car.compound.topt);
    car.ctl.steerDirect = Math.max(0, k * DT - 1) * steerRate;
    car.ctl.throttle = k < 2 ? 0 : Math.max(0, pedal);
    car.ctl.brake = k < 2 ? 0 : Math.max(0, -pedal);
    car.soc = 1;
    car.fuel = 30;
    const vx = car.vx, vy = car.vy, before = Math.hypot(vx, vy);
    Car.step(car, flat, DT);
    const after = Math.hypot(car.vx, car.vy);
    along += (after - before) / DT / MEAN;
    across += Math.abs(vx * car.vy - vy * car.vx) / before / DT / MEAN;
    car.vx *= speed / after;
    car.vy *= speed / after;
    if (Math.abs(Math.atan2(car.v, car.u)) > SPUN) return;
    if ((k + 1) % MEAN) continue;
    if (k * DT > 0.5) ANGLES.forEach((a, i) => { reach[i] = Math.max(reach[i], across * Math.cos(a) + along * Math.sin(a)); });
    along = across = 0;
  }
}
function limits(setup) {
  return SPEEDS.map(kmh => {
    const reach = new Float64Array(ANGLES.length).fill(-Infinity);
    for (const pedal of PEDALS) windOn(setup, kmh, pedal, reach);
    return reach;
  });
}
// the most side force
function sideMost(reach) {
  let most = Infinity;
  ANGLES.forEach((a, i) => { if (Math.abs(a) < 0.9) most = Math.min(most, reach[i] / Math.cos(a)); });
  return most;
}
// the most force along the road beside this much side force: way 1 pull, -1 braking
function alongMost(reach, side, way) {
  let most = Infinity;
  ANGLES.forEach((a, i) => {
    const share = Math.sin(a) * way;
    if (share > 0.02) most = Math.min(most, (reach[i] - side * Math.cos(a)) / share);
  });
  return most;
}

// ---------- a lap at those limits ----------
function circuit(id) {
  const tr = F1.Race.create({
    track: id, mode: 'sim', laps: 1, difficulty: 4, team: 2, driver: 0, grid: 1, field: 1, seed: 5, spectate: true, assists: {},
  }).track;
  const N = tr.N, line = tr.line, wrap = i => (i + N) % N;
  const at = i => [tr.x[i] + tr.nx[i] * line.off[i], tr.y[i] + tr.ny[i] * line.off[i]];
  const bend = [], step = [];
  for (let i = 0; i < N; i++) {
    const a = at(i), b = at(wrap(i + 1));
    step.push(Math.hypot(b[0] - a[0], b[1] - a[1]));
    let sum = 0;
    for (let q = -2; q <= 2; q++) sum += line.kap[wrap(i + q)];
    bend.push(Math.abs(sum / 5));
  }
  return { bend, step };
}
function lapTime(table, { bend, step }) {
  const N = bend.length, most = table.map(sideMost), v = new Float64Array(N);
  // (f between the two speeds of the table either side of v)
  const between = (speed, f) => {
    const kmh = U.clamp(speed * 3.6, SPEEDS[0], SPEEDS[SPEEDS.length - 1]);
    let i = 1;
    while (i < SPEEDS.length - 1 && kmh > SPEEDS[i]) i++;
    const share = (kmh - SPEEDS[i - 1]) / (SPEEDS[i] - SPEEDS[i - 1]);
    return f(i - 1) * (1 - share) + f(i) * share;
  };
  const side = speed => between(speed, i => most[i]);
  const along = (speed, k, way) => Math.max(0, between(speed, i => alongMost(table[i], Math.min(speed * speed * bend[k], most[i]), way)));
  for (let i = 0; i < N; i++) {
    let low = 5, high = 95;
    for (let q = 0; q < 26; q++) {
      const mid = (low + high) / 2;
      if (mid * mid * bend[i] < side(mid)) low = mid; else high = mid;
    }
    v[i] = low;
  }
  // (twice round each way: what is braked for or pulled out of may lie across the line)
  for (let k = 2 * N - 1; k >= 0; k--) {
    const i = k % N, next = (i + 1) % N;
    v[i] = Math.min(v[i], Math.sqrt(v[next] * v[next] + 2 * step[i] * along(v[next], next, -1)));
  }
  for (let k = 0; k < 2 * N; k++) {
    const i = k % N, next = (i + 1) % N;
    v[next] = Math.min(v[next], Math.sqrt(v[i] * v[i] + 2 * step[i] * along(v[i], i, 1)));
  }
  let time = 0;
  for (let i = 0; i < N; i++) time += 2 * step[i] / (v[i] + v[(i + 1) % N]);
  return time;
}

// ---------- a run of laps ----------
// One car alone, tyres wearing. Gives the wear of the inner edge, front and rear, on the worse side of the car.
function innerWear(id, setup, laps) {
  const race = F1.Race.create({
    track: id, mode: 'tt', laps: 9999, difficulty: 4, team: 0, driver: 0, seed: 7, field: 1, spectate: true, assists: {},
    setup: Object.assign({}, Setup.BASE, setup),
  });
  race.autoPlayer = true;
  race.thinkOff = true;
  const car = race.player;
  for (let k = 0; k < 3000 / DT && car.lapTimes.length < laps; k++) {
    F1.Race.step(race, DT);
    race.fx.length = race.events.length = 0;
  }
  const inner = car.wheels.map(w => w.wz[0]);
  return { front: Math.max(inner[0], inner[1]), rear: Math.max(inner[2], inner[3]) };
}

// ---------- the checks ----------
let bad = 0;
function check(name, ok, what) {
  if (!ok) bad++;
  console.log((ok ? 'ok   ' : 'FAIL ') + name.padEnd(56), what);
}
const percent = (a, b) => ((b / a - 1) * 100).toFixed(2) + ' %';
const at = kmh => SPEEDS.indexOf(kmh);
const base = limits({});
const front = { more: limits({ camF: -3.5 }), less: limits({ camF: -2.5 }) };
const rear = { more: limits({ camR: -2.2 }), less: limits({ camR: -0.7 }) };

function checkNoStep(axle, field) {
  const TOUCH = 1e-6, SMALL = 1e-4; // (degrees, share: next to no change, so only a step could show)
  const share = (a, b) => Math.abs(a / b - 1);
  let most = 0;
  for (const change of [-TOUCH, TOUCH]) {
    limits({ [field]: Setup.BASE[field] + change }).forEach((reach, i) => {
      most = Math.max(most, share(sideMost(reach), sideMost(base[i])), share(alongMost(reach, 0, -1), alongMost(base[i], 0, -1)));
    });
  }
  check(axle + ': no step at the car\'s own camber', most < SMALL, (most * 100).toFixed(3) + ' %');
}
// (more: does more negative raise it?)
function checkWays(name, axle, kmh, measure, more) {
  const own = measure(base[at(kmh)]), up = measure(axle.more[at(kmh)]), down = measure(axle.less[at(kmh)]);
  check(name, more ? up > own && down < own : up < own && down > own, 'more negative ' + percent(own, up) + ', less ' + percent(own, down));
}
function checkLap(name, id, moreIsQuicker) {
  const course = circuit(id), own = lapTime(base, course);
  const more = lapTime(front.more, course) - own, less = lapTime(front.less, course) - own;
  const ok = moreIsQuicker ? more < 0 && more < less : less < 0 && less < more;
  check(name, ok, 'more negative ' + more.toFixed(3) + ' s, less ' + less.toFixed(3) + ' s');
}

const oneAxle = Setup.apply(Car.SPEC, Object.assign({}, Setup.BASE, { camR: -2.2 }));
check('the rear moved leaves the front the car\'s own', oneAxle.camSetF === undefined && oneAxle.camberF === Car.SPEC.camberF, '');
checkNoStep('front', 'camF');
checkNoStep('rear', 'camR');
checkWays('front, side force at 230: more', front, 230, sideMost, true);
checkWays('front, side force at 50: less', front, 50, sideMost, false);
checkWays('front, braking at 150: less', front, 150, reach => alongMost(reach, 0, -1), false);
checkWays('rear, pull at 90: less', rear, 90, reach => alongMost(reach, 0, 1), false);
checkLap('fast circuit: more negative front is quicker', FAST_CIRCUIT, true);
checkLap('stop and go circuit: less negative front is quicker', SLOW_CIRCUIT, false);
const worn = innerWear('bahrain', {}, 6), wornMore = innerWear('bahrain', { camF: -3.5, camR: -2.2 }, 6);
const wear = axle => worn[axle].toFixed(3) + ' to ' + wornMore[axle].toFixed(3);
check('front inner edge after 6 laps: more worn', wornMore.front > worn.front * 1.1, wear('front'));
check('rear inner edge after 6 laps: more worn', wornMore.rear > worn.rear * 1.1, wear('rear'));
console.log(bad ? bad + ' wrong' : 'all ok');
process.exit(bad ? 1 : 0);
