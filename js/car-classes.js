// The classes of car besides the 2026 F1 car: what each one's body, tyres, engine and brakes are, as differences from
// it (js/car.js SPEC and KIT say what every field means). A race is run in one of them by its id (cfg.car, js/race.js).
// The numbers are published and measured figures of cars of the class, not of one maker's car; the grip, the brakes
// and the engine are set so that the car corners, stops and accelerates as those do (tools/classcheck.js).
(function simModule(G) {
  'use strict';
  (G.F1simMods = G.F1simMods || []).push(simModule); // the race worker rebuilds the sim from these
  const { Car } = G.F1;
  const { COMPOUNDS } = Car;
  const RAD_PER_KN = 1 / 57.29578 / 1000; // a degree of toe for a kilonewton at the tyre, as rad per N
  const tyre = (id, own) => Object.assign({}, COMPOUNDS[id], own);

  // A GT3 car: 1.5 t on wide radial slicks, about 355 kW after its power cap, a splitter, floor and wing whose downforce
  // hardly changes with the ride height, iron discs, a pedal straight to all four of them, and ABS and traction control
  // of its own. No battery, no flaps, no tyre blankets.
  Car.addClass('gt3', 'GT3', {
    mass: 1470, fuelMax: 35, wb: 2.65, cgFront: 0.482, cgH: 0.368, trackF: 1.75, trackR: 1.72, len: 4.75, wid: 2.05,
    Iz: 2518, Iyy: 1900, Ixx: 495, R: 0.347, IwF: 1.9, IwR: 2.1, Ie: 0.148,
    mHubF: 45, mHubR: 49, kTF: 300e3, kTR: 320e3, pTF: 26, pTR: 26,
    // aero: gentle to height, and nothing moves with speed
    ClA: 2.65, CdA: 1.08, aeroBal: 0.44, aeroMig: 0,
    aeroHF: 0.055, aeroHR: 0.070, aeroSF: 0.6, aeroSR: 0.6, aeroPkF: 0.030, aeroPkR: 0.030,
    aeroBF: 0.3, aeroBR: 0.3, aeroBMax: 0.03, aeroCdK: 0.1, rh0F: 0.060, rh0R: 0.078,
    // the engine: torque from low down, flat out held to the class's power
    power: 354000, iceShare: 1, kMax: 0, kGear: null, iceGear: null, rpmIdle: 2100, rpmPeak: 6600, rpmShift: 7250, rpmLimit: 7450,
    pwr: [[2100, 0.26], [3000, 0.426], [4000, 0.627], [5000, 0.843], [5750, 0.985], [6000, 1], [7000, 1], [7450, 0.952], [8000, 0.8]],
    gears: [9.3, 6.588, 5.168, 4.281, 3.745, 3.357],
    diffPre: 98, diffPower: 0.15, diffCoast: 0.3,
    brakeMax: 33000, brakeBias: 0.64, brakeMig: 0, brakeMigP: 0,
    brkCapF: 6700, brkCapR: 5000, brkCoolF: 2.6, brkCoolR: 1.6, brkRadF: 0.2, brkRadR: 0.17,
    // tyres: more sensitive to load than the F1's, and slower to answer. The rear is the wider one, and the car needs it:
    // with the front's grip there as well it came round on every light touch of the brakes into a corner
    muYF: [2.057, -0.1323, 0.0055], muYR: [2.1824, -0.1403, 0.0058],
    muXF: [2.10322, -0.13484, 0.00561], muXR: [2.10322, -0.13484, 0.00561],
    mu: 1.68, alphaPkF: 0.117, alphaPkR: 0.107, relaxF: 0.155, relaxR: 0.10, heatSlipR: 1, heatFlexR: 1,
    pColdF: 20.3, pColdR: 20.3, pOptF: 26.3, pOptR: 26.3, camberF: -3.2, camberR: -2.3,
    // suspension: corner springs and bars alone, more roll than a formula car's
    kF: 168e3, kR: 132e3, kHF: 0, kHR: 0, arbF: 73e3, arbR: 36e3, cF: 12000, cR: 10500, dHiF: 0.45, dHiR: 0.45,
    brGapF: 0.035, brGapR: 0.040, pkGapF: 0.050, pkGapR: 0.050, rcF: 0.049, rcR: 0.060, lockF: 0.3735,
  }, {
    hybrid: false, motor: 0, byWire: false, flaps: '', flapShift: 0,
    engine: { iceUp: 0.03, iceDn: 0.02, ebC0: 20, ebC1: 10, drive: 0.92, fuelFull: 0.028, fuelIdle: 0.0006 },
    launchRpm: 2900, lowRpm: 1500, shiftUp: 0.07, shiftDown: 0.10, downBrake: 1500, downDrive: 2300,
    disc: { T: [0, 48, 150, 300, 600, 700, 790, 900, 1020], E: [0.78, 0.89, 0.97, 1, 1, 0.95, 0.79, 0.62, 0.58] }, // (iron)
    keyBrake: [[25, 0.8], [70, 0.85], [160, 0.94], [200, 1]],
    caster: 11, trail: 0.025, acker: -0.1, comply: 0.22 * RAD_PER_KN, rimTurn: 540,
    slideK: 0.0004, halfTyreF: 0.1575, halfTyreR: 0.1625, pRefF: 20.3, pRefR: 20.3, heat: 0.85,
    tyres: { S: tyre('S', { mu: 0.989, topt: 78 }), M: tyre('M', { topt: 88 }), H: tyre('H', { mu: 0.945, topt: 93 }) },
    startT: 60, freshT: 45, aids: { absL: 5, tcL: 3 }, box: { half: 2.375, wide: 1.02, ahead: 0.05 }, fuelLap: 2.4,
    plan: { mass: 1520, slow: 15, launch: 5000, load: 0.9, lift: [0.9, 0.0005], tyreT: 88, brakeT: 350 },
  });

  // An F1 car of 2007: 605 kg, a V8 that turns 19000 with nothing beside it, no moving wings, grooved tyres, and a wake
  // that costs the car behind twice what the 2026 cars' does.
  Car.addClass('f1-2007', 'F1 2007', {
    mass: 605, fuelMax: 40, wb: 3.131, cgFront: 0.46, cgH: 0.267, trackF: 1.444, trackR: 1.39, len: 4.6, wid: 1.8,
    Iz: 901, Iyy: 480, Ixx: 90, R: 0.33, IwF: 1.1, IwR: 1.35, Ie: 0.045, mHubF: 27, mHubR: 33,
    ClA: 4.8, CdA: 1.5, aeroBal: 0.42, aeroMig: 0.03, aeroHF: 0.0235, aeroHR: 0.067, rh0F: 0.040, rh0R: 0.082,
    power: 584000, iceShare: 1, kMax: 0, kGear: null, iceGear: null, rpmIdle: 4000, rpmPeak: 18600, rpmShift: 18600, rpmLimit: 19000,
    pwr: [[4000, 0.13], [7000, 0.28], [10000, 0.46], [13000, 0.66], [15000, 0.8],
      [17000, 0.955], [18500, 1], [19000, 1], [19500, 0.9]],
    gears: [17.5, 14.2, 12.0, 10.4, 9.2, 8.25, 7.47],
    diffPre: 15, diffPower: 0.05, diffCoast: 0.2, brakeMax: 29000, brakeBias: 0.59, brakeMig: 0, brakeMigP: 0, brkCoolR: 0.45,
    muYF: [1.91301, -0.09077, 0.00195], muYR: [1.9716, -0.09077, 0.00195],
    muXF: [1.7756, -0.08428, 0.00178], muXR: [1.8298, -0.08428, 0.00178],
    alphaPkF: 0.0995, alphaPkR: 0.0907, relaxF: 0.098, relaxR: 0.098, camberF: -3.2, camberR: -2.0,
    kF: 120e3, kR: 60e3, kHF: 60e3, kHR: 50e3, arbF: 130e3, arbR: 20e3, rcF: 0.025, rcR: 0.066, lockF: 0.328,
  }, {
    hybrid: false, motor: 0, byWire: false, flaps: '', flapShift: 0, dirty: 2.2,
    engine: { iceUp: 0.03, iceDn: 0.02, ebC0: 10, ebC1: 6.3, drive: 0.92, fuelFull: 0.045, fuelIdle: 0.0008 },
    launchRpm: 9000, lowRpm: 4000, shiftUp: 0.025, shiftDown: 0.03, downBrake: 800, downDrive: 3500,
    rimTurn: 450, slideK: 0.006, fallOff: 0.7, halfTyreF: 0.135, halfTyreR: 0.1625,
    aids: { tcL: 4 }, box: { half: 2.3, wide: 0.9, ahead: 0.15 }, fuelLap: 2.6,
    plan: { mass: 655, slow: 24, launch: 14000, load: 0.8, lift: [2, 0.0015] },
  });
})(typeof window !== 'undefined' ? window : globalThis);
