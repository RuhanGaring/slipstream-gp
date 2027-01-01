// Vehicle dynamics. A planar chassis (x, y, yaw) carried on a vertical model (heave,
// pitch, roll) over a 3D road surface:
//  - four wheels with their own spin speed and inertia, driven and braked by torques;
//    tyre forces come from longitudinal slip ratio and slip angle through a combined-slip
//    magic formula (normalised slip vector), so traction, braking and cornering share
//    one grip budget and wheelspin and lockups build progressively
//  - suspension: a spring, damper and anti-roll bar at each corner between the body and
//    the corner's hub (unsprung mass), which rides on the tyre's own vertical spring; wheel
//    loads come out of the tyres, so load transfer has its real lag, kerbs and bumps unsettle
//    the car and can hop a wheel, crests unload it and compressions press it down
//  - ground-effect aero: downforce depends on ride height (with a stall when the floor
//    gets too close), balance moves with pitch, the plank scrapes when it bottoms, and
//    dirty air costs the front more than the rear. Active aero: Z-mode in corners,
//    low-drag X-mode on the straights
//  - 2026 power unit: about 400 kW combustion plus a 350 kW MGU-K fed from a battery,
//    deployment tapering at top speed, harvesting under braking and lift, super-clipping
//    when the battery runs low, and an Overtake mode for extra deployment
//  - clutch-type limited-slip differential, launch clutch, engine inertia in the driveline
//  - carbon brakes with temperature (cold and overheated discs lose bite), brake-by-wire
//    blending friction braking with regeneration on the rear axle
//  - tyres: surface and core temperatures, pressure rising with heat, camber changing
//    with roll, wear, compound, and grip that builds as rubber goes down on the line
//  - gravity along grades and across banking
// Steering for keyboard drivers is limited to the angle that reaches peak tyre slip,
// so tapping A/D gives a usable car without hiding the physics.
(function simModule(G) {
  'use strict';
  (G.F1simMods = G.F1simMods || []).push(simModule); // the learning workers rebuild the sim from these
  const F1 = G.F1;
  const U = F1.U;
  const Tracks = F1.Tracks;
  const SURF = F1.SURF;

  let RHO = 1.225, GRAV = 9.81; // (let, as every constant below: the F7 panel's Physics tab can change them, setGlobal)

  // Broken corners (full damage): with a wheel gone, the corner rests on its upright and the floor's
  // edge once it has dropped STUB_DROP (m) from its static height, on a stiff contact (N/m, N s/m)
  // that drags with carbon-and-titanium-on-asphalt friction. A flat tyre's carcass is a soft spring
  // (FLAT_KT, N/m: about 3.5 cm more under a corner's static load) and rolls with about four
  // times a racing tyre's resistance.
  let BODY_TILT = 0.6, BUMP = 0.075; // (rad, m: see the vertical model)
  // (m) the tyre envelops a step in the road (a kerb's edge) over about this much rolling: the road it feels follows
  // the true one with this distance constant, so the same at any speed (the patch's average of the road texture is
  // js/tracks.js ROAD). Until 2026-12-13 a 12 ms time filter: 0.8 m of road at 250 km/h, 0.17 m at 50
  let ROAD_ENV = 0.25;
  let STUB_DROP = 0.07, STUB_K = 4e5, STUB_C = 6e3, STUB_MU = 0.5, FLAT_KT = 7e4, FLAT_ROLL = 0.05;
  // (the earlier tuned car: the default until 2026-12-02, kept as the 'classic' physics; SPEC, the car every
  // planner and tool uses, is now the overhaul, below)
  // the tyre gas law on absolute pressure: P_ATM (psi) is the air's own pressure, T_COLD and T_BLANKET (C) the
  // temperatures the cold and the blanket pressures are quoted at
  let P_ATM = 14.7;
  const T_COLD = 25, T_BLANKET = 70;
  function hotPress(pCold, t) { return (pCold + P_ATM) * (t + 273.15) / (T_COLD + 273.15) - P_ATM; }
  function blanketToCold(p) { return (p + P_ATM) * (T_COLD + 273.15) / (T_BLANKET + 273.15) - P_ATM; }
  const SPEC_CLASSIC = {
    car: '', // the class of car, one of CLASSES below by its id; none: the 2026 F1 car
    // 2026 car: 3.4 m wheelbase and 1.9 m wide (track 1.54 / 1.48 m); centre of mass about 27 cm up
    mass: 768, fuelMax: 40, wb: 3.4, cgFront: 0.455, cgH: 0.27, trackF: 1.54, trackR: 1.48,
    // (inertias, kg m^2: yaw of the whole car, as the plane motion turns everything; pitch and roll of the sprung
    // body alone, since the hubs are their own masses. Roll 260 and pitch 940 until 2026-12-13 counted the wheels
    // in. Roll: the reference car's inertia box (car.ini INERTIA 0.88 x 0.63 x 3.608 m, 770 kg) gives 75; a
    // breakdown of the body (tub, engine, gearbox, fuel and driver in a core some 0.6 m square, about 30; sidepods,
    // floor, wings and the inner links out at the sides, about 30; the airbox and driver's head up high, about 10)
    // gives 70 to 80: 80. Pitch: the whole car 860 (the box) to about 1100 (a parts breakdown), of which the four
    // hubs at the axles carry 433: 600 for the body. Yaw 890 is the whole car, as the plane motion turns the hubs too:
    // the reference's box gives 885, so it stays.)
    Iz: 890, Iyy: 600, Ixx: 80, R: 0.36, len: 5.6, wid: 2.0,
    // aero (Z-mode, cornering); X-mode on straights is lower drag and lower downforce
    // (aeroBal: the front's share of the downforce. 0.465 until 2026-12-01: with the slow-corner grip
    // helps gone and the rear bar stiffer it left the car neutral at speed, so a fast corner taken past
    // the limit spun it where it should push wide; 0.42, inside the 40 to 45 per cent teams run, gives
    // the mild high-speed understeer that keeps a car stable: E:/f1/env/hiturn.js)
    // (aeroMig: how far the balance moves forward in slow corners, as an F1 car's does: the floor and
    // the front wing load up at the higher ride height of a slow corner and the car turns in, while at
    // speed the platform settles and the balance goes rearward for stability. Full below MIG_V0, none
    // above MIG_V1 (m/s), so the fast corners keep aeroBal. Without it (2026-12-01) the car pushed
    // wide in the 90 to 150 km/h corners: skidpad front/rear saturation 1.41 / 1.61 / 1.73 at 90 / 120 /
    // 150 km/h, now 1.10 / 1.38 / 1.59, 200 and 250 km/h unchanged near 1.9.)
    ClA: 4.53, aeroBal: 0.42, aeroMig: 0.055, CdA: 1.12, xModeCl: 0.74, xModeCd: 0.68,
    // (the straight-line mode moves its flaps over xModeT, 0.25 s, opening on a straight at full throttle and
    // closing the moment the driver brakes or lifts, as the 2026 rules have it (FIA: the flaps return to the
    // cornering position on braking). Its 0.68 drag with the cornering mode's 1.12 CdA is 0.76, for the FIA's
    // stated aim of about 55 per cent less drag than a 2025 car with the flaps open (a 2025 car's CdA of about
    // 1.5, a drag coefficient near 1 on 1.5 m^2, less 55 per cent is about 0.7); 0.74 of the downforce kept.)
    xModeT: 0.25,
    rh0F: 0.045, rh0R: 0.085,
    // The floor's ride-height map (2026-12-13; it was one gain on the mean height with a stall below 12 mm, a step
    // that dropped 28 per cent of the downforce over a few millimetres). Now each axle's height has its own effect,
    // in the shape wind-tunnel maps of ground-effect cars have (LibreCorsa's 2026 map, the reference car's floor
    // tables aero_FRONTGHCL / aero_REARGHCL):
    //  - ClA and aeroBal are the values at the reference heights aeroHF / aeroHR (30 / 70 mm: the old 50 mm
    //    reference mean, at the car's own 40 mm of rake), so at those heights nothing changed;
    //  - lowering the front gains 0.55 per cent of the total a millimetre (LibreCorsa); lowering the rear gains 0.15
    //    per cent a millimetre (the reference's rear table: 2.30 at 60 mm to 2.89 at the road, about a quarter of
    //    the front's rate);
    //  - the balance moves with rake: forward 0.12 points for each millimetre the front comes down or the rear goes
    //    up, the old model's figure. LibreCorsa's map moves it 0.29 a millimetre of front and 0.20 of rear; its
    //    difference, a forward shift as the whole car comes down at speed, is left out, as this car's slow-corner
    //    shift (aeroMig) already sets how the balance moves with speed and hiturn.js spun with it (250 km/h, full
    //    throttle). The soft limit aeroBMax replaces the old hard 5 points;
    //  - each axle's gain peaks smoothly (no cliff) near the road: the front at 6 mm, where the reference's table
    //    flattens and the plank is about to touch, the rear at 30 mm (LibreCorsa's peak), and below a peak the gain
    //    falls back at the same rate it rose, the floor's flow choking as the gap closes;
    //  - the air takes time to answer a change of height: 45 ms at the front, 30 ms at the rear (LibreCorsa's
    //    first-order lags), so a kerb or a bump does not flick the downforce on and off within a step;
    //  - drag changes by a quarter of the floor's share change in downforce: with the car's ClA over CdA near 4,
    //    that is a lift-to-drag of about 16 on the margin, as a ground-effect floor makes its load cheaply.
    aeroHF: 0.030, aeroHR: 0.070, aeroSF: 5.5, aeroSR: 1.5, aeroPkF: 0.006, aeroPkR: 0.030,
    aeroBF: 1.2, aeroBR: 1.2, aeroBMax: 0.07, aeroLagF: 0.045, aeroLagR: 0.030, aeroCdK: 0.25,
    // power unit: spec.power is the nominal total used by the speed planner
    // (rpmLimit 12300 until 2026-12-01: a manual shifter hit the cut where a 2026 engine keeps pulling; the
    // rules allow 15000 but the fuel-flow cap flattens the power past 10500, so the teams cut far below it.
    // The automatic box still changes up at rpmShift, where the drivers do)
    power: 750000, iceShare: 0.533, rpmPeak: 11200, rpmLimit: 13000, rpmShift: 11950, rpmIdle: 4000,
    battery: 4.0e6, kMax: 350000,
    // gears: top gear reaches the limiter at about 350 km/h (a low-drag setup with Overtake), so the
    // car's own top speed (some 320 km/h) falls near the engine's peak in 8th; the upper gears stand
    // closer together than they did
    gears: [16.7, 12.4, 10.12, 8.56, 7.42, 6.47, 5.6, 4.78], rev: 15,
    Ie: 0.07, IwF: 0.9, IwR: 1.15,
    // brakes: the line force at full pedal (setup's brake pressure scales it), the front's share, and
    // the brake-by-wire's migration forward as the car slows. Sized so full pedal from 320 km/h on
    // warm brakes sits at the edge of a front lock (2026-11-30: it locked from 83 per cent, where an F1
    // sim racer expects 100 at top speed; tools in E:/f1/env/lockup.js)
    // (2026-12-01 evening, from a sim racer: an F1 car lets you stand on the brakes at speed and trail off
    // as the downforce goes; full pedal had to come off almost at once, a fresh stop from 250 km/h locking
    // from 78 per cent. Now full pedal from top speed is under the tyres' limit and holds without a lock
    // to about 210 km/h, the first second of a big stop, as onboard and iRacing traces show, and a stop
    // from 250 locks from 96 per cent. The front share 0.57 (teams run 54 to 58) migrating forward by 0.08
    // as the downforce goes keeps the fronts locking first at every speed. 4.3 g from 320 km/h, a 2026
    // car's downforce. E:/f1/env/brakecurve.js and lockup.js)
    brakeMax: 30000, brakeBias: 0.57, brakeMig: 0.08,
    // tyres
    mu: 1.78, muLoadK: 0.11, Fz0: 4000, muX: 1.04,
    alphaPk: 0.105, kappaPk: 0.1, relax: 0.35, muRear: 1.07,
    B: 15.5, C: 1.45, // legacy lateral shape, kept for the speed planner's calibration
    // Tyre pressures (psi, gauge). pCold is the pressure at 25 C; the tyre is set on its blanket at 70 C to the
    // setup's 24.7 / 22.4 (js/setup.js BASE; Pirelli's 2026 minimum starting pressures run 24 to 29 front, 24 to 28
    // rear, FIA event notes). The gas law acts on the absolute pressure (gauge + P_ATM), so a tyre warming from 25 to
    // 104 C gains 9 psi, not the 5.6 the gauge law gave. (Until 2026-12-13 the law was applied to gauge pressure with
    // pCold 21.5 / 19.5 and the optimum 25.5 / 23.5; the optimum is re-centred so a tyre at its window, 104 C, keeps
    // the grip it had: 26.9 / 24.9 hot.)
    pColdF: blanketToCold(24.7), pColdR: blanketToCold(22.4), pOptF: 26.9, pOptR: 24.9, camberF: -3.2, camberR: -2.0, camberGain: 0.8,
    // the car setup's own effects (js/setup.js): static toe against the base car (rad, front out and
    // rear in), tyre wear and heat from camber and toe, and each wheel's cold pressure if set apart
    toeF: 0, toeR: 0, wearF: 1, wearR: 1, pCold: null,
    // suspension (wheel rates, N/m) and anti-roll bars
    // (rear bar 95k to 170k in the 2026-12-01 steering-geometry rework: with the slow-corner grip help
    // gone, the stiffer rear bar is the setup that balances the car, skidpad front/rear saturation 0.8
    // at 60 km/h, 1.0 to 1.1 from 90 to 250)
    // (2026-12-01 evening: bars 45k / 135k with the slow-corner aero shift, aeroMig: 50k / 170k cost the rear
    // its grip under power from 140 to 160 km/h, E:/f1/env/balsweep.sh)
    kF: 220e3, kR: 190e3, cF: 6500, cR: 6000, arbF: 45e3, arbR: 135e3,
    // Unsprung corners: each wheel's hub (wheel, tyre, upright, brakes and the outer part of the links)
    // is a mass of its own (mHubF, mHubR, kg) between the suspension above it and the tyre below. The
    // tyre is a vertical spring of kTF / kTR (N/m) at the cold pressure pTF / pTR (psi), stiffening by
    // kTPF / kTPR per psi as it heats and swells, with a little damping (cTF / cTR, N s/m). The wheel's
    // load is what the squashed tyre pushes back with, nothing once it leaves the road. All from the
    // detailed 2026 reference car (E:/f1/env/vrc suspensions.ini HUB_MASS, tyres.ini RATE, DAMP,
    // PRESSURE_STATIC and PRESSURE_SPRING_GAIN of its medium compound); LibreCorsa's 2026 car runs
    // 29 / 33 kg hubs on a tyre of about 317 kN/m at 25 psi, the same family of numbers. An F1 tyre is
    // about as soft as the suspension, so it carries a good part of the car's squat at speed (10 to 15
    // mm under full downforce) and is what lets a wheel hop off a kerb and land again.
    mHubF: 34.65, mHubR: 40.68, kTF: 251900, kTR: 272100, kTPF: 7190, kTPR: 7673, pTF: 22, pTR: 20, cTF: 571, cTR: 592,
    // Travel limits that come in progressively (2026-12-13), rates from the reference car (suspensions.ini). Gaps
    // are wheel travel past the static position.
    //  - bump rubbers at each corner (brK: BUMP_STOP_RATE 86790 / 75398 N/m at the wheel), touching the corner
    //    alone, so they stiffen the loaded outside wheel in fast corners and a corner over a kerb. Gaps 24 / 28 mm:
    //    the reference's PACKER_RANGE (34 / 37) less the static compression of the springs here (about 10 mm);
    //  - heave packers on each axle's heave element (pkK: the share each wheel sees of its 176984 / 154123), which
    //    act only as the two wheels go up together: the aero load at speed and the dive under braking, holding the
    //    floor off the road (the platform an F1 car runs on at the end of a straight). Teams set these gaps so the
    //    car lands on them at speed; 8 / 14 mm here hold the floor where the car without its tyre spring ran it
    //    (front 12 mm at 300 km/h in the cornering mode, 21 mm at 250), and the downforce at 250 km/h at 14.4 kN
    //    (14.2 before). With the reference's own gaps (24 / 34) the plank rode on the road from 280 km/h;
    //  - both come in softly over the first rubSoft of contact (k x^2 / (x + rubSoft): no rate at the touch) and
    //    then stiffen with travel, the rate doubling every rubProg (rubber in compression, and stacked packers).
    brGapF: 0.024, brGapR: 0.028, brKF: 86790, brKR: 75398, pkGapF: 0.008, pkGapR: 0.014, pkKF: 88490, pkKR: 77060, rubSoft: 0.003, rubProg: 0.006,
    // Dampers in two stages (2026-12-13), as the reference's: cF / cR stay the low-speed rate (the mean of bump and
    // rebound: the reference's 3938 / 5147 front and 4970 / 6744 rear average 4540 and 5860, these 4500 / 5800);
    // rebound is dReb times bump (5147 / 3938 = 1.31 front, 6744 / 4970 = 1.36 rear); past dKnee (0.05 m/s, its
    // DAMP_FAST_BUMPTHRESHOLD) the rate falls to dHi of the slow one (2192 / 3938 and 3018 / 5147 average 0.57 front;
    // 2242 / 4970 and 4046 / 6744 average 0.53 rear), so kerbs and bumps hit through the damper much less hard
    // while the body's slow movements keep their control.
    dRebF: 1.31, dRebR: 1.36, dHiF: 0.57, dHiR: 0.53, dKnee: 0.05,
    // differential
    diffPre: 80, diffPower: 0.35, diffCoast: 0.25,
    sideGrip: 1, // cornering grip against the default car's, for the plans made on what was learned with that one
    liftShare: 1, // how much of the energy mode's lift-off harvest the car uses (its drag on the rears off the throttle)
    lockF: 0.41, // steering lock (front wheel, rad)
    // slow-corner helps, all off since the 2026-12-01 tyre and steering-geometry rework: lowTurn was
    // extra front cornering grip below lowV1 (m/s), standing in for the steering geometry the model
    // did not have (steerGeometry now does it from caster, kingpin and Ackermann); lowGrip and lowDown
    // were extra grip and downforce on every wheel with no physical cause. Skidpad 60 km/h: 1.87 g, was
    // 2.06 with them. (Kept as settings for tests.) lowAbs is the ABS letting the fronts give up
    // braking slip in slow corners, and steerRateLow the quicker steering there: controls, not grip.
    lowTurn: 0, lowGrip: 0, lowDown: 0, lowAbs: 0.7, lowV0: 20, lowV1: 42, steerRateLow: 1.6,
    // the front's slow-corner help fades out by turnV1 (m/s), and the throttle takes lowTurnThr of it
    turnV1: 55, lowTurnThr: 0.3,
  };
  // ---------- the overhauled physics (debug switch: Settings > Advanced graphics > Physics model) ----------
  // A second model of the whole car, built from a detailed 2026 F1 reference car for Assetto Corsa (its
  // tyre, brake, engine, gearbox, differential and suspension data read off the car's own files and
  // refitted here, E:/f1/env/vrc): chosen per race (cfg.phys 'v2'), the current model untouched beside it.
  //  - tyres: grip against load per axle and per direction, fitted to the reference's curves (a quadratic
  //    in kN, each within 0.02 of it over 0 to 14 kN); the rear a size bigger (6 per cent more grip at a
  //    load, a 5.8 degree peak slip angle against the front's 6.6, its rolling and sliding heat 0.8 and 0.9
  //    of the front's); longitudinal grip less load-sensitive than lateral (so braking at speed has more in
  //    hand); grip against temperature far flatter (2 per cent 20 degrees off the window either way); camber
  //    worth up to 5 per cent at its best angle (-2.5 front, -2.25 rear); camber thrust 0.14 to 0.15 of the
  //    load per radian; a sliding or locked tyre keeps 0.87 of its peak; relaxation 0.10 / 0.12 m;
  //  - brakes: 33.6 kN at full pedal, 59 per cent front, the brake-by-wire moving it rearward by brakeMigP as
  //    the pedal comes off (forward at full pedal at speed, as the reference's migration maps); carbon brakes
  //    at full bite from 400 to 950 C, 0.63 stone cold;
  //  - engine: the reference's power curve (peak at 10500 rpm, down 7 per cent by 12000 and 37 by 13000),
  //    the gearbox's change up at 11500; its eight gears (wheel speed at the cut 148 km/h in 1st, 375 in 8th);
  //  - differential 0.18 on power, 0.45 off it, no preload;
  //  - suspension: corner springs plus heave springs per axle (kHF, kHR: the share each wheel sees), the anti-roll
  //    bars 107.5k / 13.5k (roll stiffness about 77 per cent front, as F1 cars run for the aero platform),
  //    static camber -2.7 / -0.9, tracks 1.567 / 1.481, weight 46 per cent front, steering lock 20 degrees.
  //    (the bars ran 70k / 50k until 2026-12-13; 117k / 40k since the roll centres came down to the reference's
  //    49 / 116 mm, so the front's share of the cornering load transfer, links, springs and bars together with
  //    the tyres' own spring in series, stays where it was: 50 per cent)
  const SPEC_V2 = {
    phys: 'v2', mass: 770, cgFront: 0.46, trackF: 1.567, trackR: 1.481, R: 0.355, IwF: 1.37, IwR: 1.534, Ie: 0.08,
    camberF: -2.7, camberR: -0.9, kF: 101.8e3, kR: 66.8e3, kHF: 44.75e3, kHR: 113.1e3, cF: 4500, cR: 5800, arbF: 117e3, arbR: 40e3,
    // (diffPre 45 Nm, the clutch pack's preload in the 2026 reference mods' data as LibreCorsa reads it: 0 until the
    // differential became a real clutch pack, 2026-12-13, when a viscous model needed none. diffPower 0.08 since
    // then, from 0.18: a real clutch pack at 0.18 holds the rears locked through a whole corner on power, and the
    // inside tyre, nearly unloaded, then breaks away: E:/f1/env/hitrans.js lift-off at 200 km/h went from 6 to
    // 14 degrees of slip. 0.08 gives 4.7, and slow-corner exits put the power down better (keypad.js). The mods'
    // 0.20 is a ramp on a different tyre model and is not a number to copy.)
    diffPre: 45, diffPower: 0.08, diffCoast: 0.25, lockF: 0.40, steerRateLow: 1.75,
    gears: [11.756, 9.665, 8.091, 6.959, 6.169, 5.521, 5.042, 4.639], rpmPeak: 10500, rpmLimit: 13000, rpmShift: 11500,
    // (the team's traction map: the share of the MGU-K's power it deploys in each gear. Not a rule but every
    // 2026 team runs one, since the rears cannot use 750 kW in the low gears; the Assetto Corsa 2026 reference
    // mods map it 33, 67 and 90 per cent in 1st to 3rd, full from 4th, numbers as read in LibreCorsa's lc26 data)
    kGear: [0.33, 0.67, 0.9, 1, 1, 1, 1, 1],
    // (and the engine's own torque map by gear: the share of the ICE's torque the pedal can ask for. The teams cap
    // 1st to 3rd, since the rears cannot take the full 400-odd kW from 60 to 150 km/h on low downforce and a full
    // map makes each slow exit a wheelspin fight; 2026-12-21, from a sim racer's note that it pulled like a GT3 car
    // out of slow corners, with full torque from the ICE in every gear)
    iceGear: [0.7, 0.8, 0.9, 1, 1, 1, 1, 1],
    pwr: [[4000, 0.394], [5000, 0.542], [6000, 0.681], [7000, 0.776], [8000, 0.865], [9000, 0.933], [10000, 0.987], [10500, 1], [11000, 0.992], [11500, 0.98], [12000, 0.932], [12500, 0.815], [13000, 0.628], [13500, 0.378], [14000, 0.212]],
    // (the reference's base 0.56 plus its balance maps' offset: 0.59 at full pedal, which a 1.7 g stop at low speed
    // needs for the fronts to lock first; 0.03 rearward as the pedal comes off)
    brakeMax: 33600, brakeBias: 0.59, brakeMig: 0, brakeMigP: 0.02,
    // Carbon discs by axle: heat capacity (J/K), how open the cooling ducts are (share of the front's airflow) and
    // the area radiating heat (m2, emissivity 0.88 applied in the step). Braking in 2026 puts nearly all the rear
    // axle's work into the MGU-K (up to 350 kW): over a lap at Kestrel a rear disc takes 0.17 MJ to a front's
    // 2.4 (E:/f1/env/_brkheat.js), so with front-size ducts the rears sat near 100 C and bit at 70 per cent.
    // Teams run the rear ducts nearly shut for this: brkCoolR 0.08 keeps the rears in the carbon window (400 to
    // 950 C), 450 to 550 over a lap at Kestrel and Varenna (E:/f1/env/braketemp2.js), hotter at Hakone (to 640 by
    // the 4th lap) where the lap's recharge allowance runs out before the last stops and the friction brakes
    // then do all the rear's work. Radiation took the fronts down by about 40 C. The rear disc is the smaller and
    // lighter one (heat capacity and area here are estimates scaled from the front's); radiation from the faces and
    // vanes, emissivity 0.88 and 0.135 m2 a front disc, the figures LibreCorsa's brake model uses.
    brkCapF: 1100, brkCapR: 750, brkCoolF: 1, brkCoolR: 0.08, brkRadF: 0.135, brkRadR: 0.09,
    relaxF: 0.10, relaxR: 0.12, alphaPkF: 0.1157, alphaPkR: 0.1019, pkQA: 0.15, camThrF: 0.143, camThrR: 0.153,
    // grip against load, kN (mu0 + mu1 q + mu2 q^2, medium compound): lateral front, rear; longitudinal front, rear
    muYF: [1.9950, -0.05451, -0.000642], muYR: [2.0854, -0.05121, -0.001065], muXF: [1.9372, -0.05087, 0.000081], muXR: [2.0173, -0.04617, -0.000317],
    // (aero: the reference's ride-height maps give 4.2 to 4.7 at the heights a car runs, 43 to 47 per cent front:
    // the current model's 4.53 total kept, its balance 0.445 with 0.045 slow-corner forward shift so mid-low speed
    // corners turn in cleanly while fast corners stay planted)
    // (rear heat: the reference's ratios are 0.83 sliding and 0.6 rolling, set for its own thermal model; in this one
    // they ran the rears 15 to 25 degrees under the fronts, so 0.9 and 0.8: rears level with the fronts at Kestrel)
    heatSlipR: 0.9, heatFlexR: 0.8, aeroBal: 0.445, aeroMig: 0.045,
    // roll centre heights (m), from the reference's wishbone points (suspensions.ini WBCAR / WBTYRE, x inboard
    // and y up from the wheel centre): each wishbone's plane cut at the axle gives a line in the front view, the
    // two meet at the instant centre, and the line from the contact patch to it crosses the car's centre line at
    // 49 mm front and 116 mm rear (the same construction on LibreCorsa's moved points gives its quoted 45 / 80).
    // Was 154 / 147 until 2026-12-13, more than half the side load through the links; now 18 and 43 per cent
    // of each axle's, the springs and bars carrying the rest
    rcF: 0.049, rcR: 0.116,
    // anti-dive (share): under braking the front wishbones' side-view slope carries this much of the car's
    // pitch-wise load transfer to the front tyres directly, without pitching the body (the front link force is the
    // front brake force times antiDive cgH / (wb brakeBias)). 22 per cent, LibreCorsa's 2026 figure; the reference
    // car's raw hardpoints give an implausible 300 per cent (its wishbone points are not drawn for side-view
    // geometry), so they were not used. 0 until 2026-12-13. The spring and damper rates (kF, kR, cF, cR, the bars,
    // heave springs, rubbers and packers) are all wheel rates, the motion ratios already in them as the
    // reference's are, so no motion ratio is applied anywhere.
    antiDive: 0.22,

  };
  // the overhaul; the classic car only when a race asks for it (cfg.phys 'classic')
  const SPEC = Object.assign({}, SPEC_CLASSIC, SPEC_V2);
  // The overhaul with a freer car off the throttle ('free'), matched to measurements of LibreCorsa's 2026 car in the
  // same manoeuvres. The answer to the wheel was already level with it; these were not:
  //  - the differential hardly locks off the throttle, so braking into a corner no longer pushes the rear braking onto
  //    the outside wheel, which held the car straight;
  //  - the energy mode harvests a fifth as hard on a lift, so the car rolls on instead of braking by itself;
  //  - the brakes: a tyre braked past its peak lets go (kit.locks), the brake balance goes forward with the pedal, from
  //    56 per cent at a touch to 62, the rear discs make up for the engine's inertia (kit.byWire), and there is 5 per
  //    cent more braking grip.
  // And one thing measured against the real pole laps of 2026 (public speed traces, on circuits of the same shape):
  // the car lacked about 12 per cent of their cornering force, while its top speed was level.
  const SIDE_GRIP = 1.12, BRAKE_GRIP = 1.05;
  const stronger = (fit, by) => fit.map(v => v * by);
  const FREER = {
    diffCoast: 0.05, liftShare: 0.2,
    sideGrip: SIDE_GRIP, muYF: stronger(SPEC.muYF, SIDE_GRIP), muYR: stronger(SPEC.muYR, SIDE_GRIP),
    muXF: stronger(SPEC.muXF, BRAKE_GRIP), muXR: stronger(SPEC.muXR, BRAKE_GRIP),
    brakeBias: 0.62, brakeMigP: 0.06, brakeMax: 34900,
  };
  const PHYSICS = { v2: SPEC, classic: SPEC_CLASSIC }; // (and 'free', once there are kits)
  // what the game is played with unless a player chose another (owner, 2026-12-31), and what every room of several players
  // runs. A race that names no physics still runs SPEC, which the learned lines were driven on.
  const DEFAULT_PHYSICS = 'free';
  // the car of a physics model by its setting's name; SPEC for a name it does not know
  const specOf = phys => PHYSICS[phys] || SPEC;
  const muFit = (c3, Fz) => { const q = Math.min(16, Math.max(0.06, Fz / 1000)); return c3[0] + c3[1] * q + c3[2] * q * q; };
  // grip against camber (degrees), the reference's shape: a gain peaking at camOpt, less for positive camber
  const CAM_BEST_F = 2.5;
  const CAM_BEST_R = 2.25;
  function camberGrip(cam, front) {
    if (cam <= 0) { const x = -cam / (front ? CAM_BEST_F : CAM_BEST_R); return 1 + (front ? 0.054 : 0.042) * x * Math.exp(1 - x); }
    return 1 - 0.02 * (1 - Math.exp(-cam / 0.7)) - 0.0024 * cam;
  }
  // A setup's camber (js/setup.js) against the car's own. The curve above holds at one load: its best lean puts the tread
  // flat on the road there. More load means more side force, which rolls the tread onto its outer shoulder, and a tyre
  // squashed deeper, which a degree of lean tilts less. So the best lean grows with the load, and a fast corner, pushed
  // down by the air, wants more of it than a slow one.
  // The reference does not say which load. At CAM_LOAD_F (N) a fast lap wants more front camber than the car's own and a
  // stop and go lap less. The rear follows from it: the height between the tread's edges against the depth the tyre is
  // squashed, lean x width x spring rate / load, is taken as the same at the best lean of both axles.
  const TREAD_WIDTH_F = 0.275; // m, the reference's tyres
  const TREAD_WIDTH_R = 0.375;
  const CAM_LOAD_F = 2500;
  const CAM_LOAD_R = CAM_LOAD_F * (CAM_BEST_R * TREAD_WIDTH_R * SPEC.kTR) / (CAM_BEST_F * TREAD_WIDTH_F * SPEC.kTF);
  const CAM_LOAD_MIN = 200; // N, a wheel almost off the road
  function camberScale(Fz, front) {
    return (front ? CAM_LOAD_F : CAM_LOAD_R) / Math.max(CAM_LOAD_MIN, Fz);
  }
  // Side grip at `lean` where the car's own camber would stand at `ownLean` (degrees, negative into the side force).
  function setupSideGrip(ownLean, lean, Fz, front) {
    const scale = camberScale(Fz, front);
    const change = camberGrip(lean * scale, front) / camberGrip(ownLean * scale, front);
    return camberGrip(ownLean, front) * change;
  }
  // Braking and driving grip at a lean `off` degrees away from the one the side force asks for: the curve past its best.
  function offBestGrip(off, scale, front) {
    return camberGrip(-(front ? CAM_BEST_F : CAM_BEST_R) - Math.abs(off) * scale, front);
  }
  // Braking and driving grip at `lean` over that at `ownLean` (degrees, positive towards +y as the side force is).
  // sideUse: the side force now over the most there is, -1 to 1. On a straight it is 0 and the best is an upright wheel.
  function setupLongGrip(ownLean, lean, sideUse, Fz, front) {
    const scale = camberScale(Fz, front);
    const best = (front ? CAM_BEST_F : CAM_BEST_R) / scale * sideUse;
    return offBestGrip(lean - best, scale, front) / offBestGrip(ownLean - best, scale, front);
  }
  // grip against temperature, flatter than the current model's (the reference: 1 per cent 12 degrees off
  // the window, 2 at 20, 5 at 37 hot or 32 cold, levelling at 11 to 14 per cent far off)
  const TW2_COLD = { L: 0.115, s2: 1850 }, TW2_HOT = { L: 0.14, s2: 5200 };
  function tempGrip2(dT) { const w = dT < 0 ? TW2_COLD : TW2_HOT; return 1 - w.L * (1 - Math.exp(-dT * dT / w.s2)); }
  // carbon brakes' bite against temperature, the reference's curve
  const BRAKE2_T = [0, 400, 950, 1150, 1600], BRAKE2_E = [0.625, 1, 1, 0.932, 0.386];
  // a disc's bite at t C: its curve T, E, and past the end of it a straight fall
  function discBite(disc, t) {
    const { T, E } = disc, last = T.length - 1;
    if (t <= 0) return E[0];
    for (let i = 1; i <= last; i++) if (t < T[i]) return E[i - 1] + (E[i] - E[i - 1]) * (t - T[i - 1]) / (T[i] - T[i - 1]);
    return Math.max(0.3, E[last] - (t - T[last]) / 2000);
  }

  // The tyre's force curve: Pacejka's magic formula, normalised so the peak is 1 at s = 1 (s is the
  // slip over the peak slip, braking and cornering combined). Braking and driving (x) and cornering
  // (y) have their own shape: C sets how far the force falls once the tyre slides, E how round the
  // knee is. Pacejka recommends C about 1.65 longitudinal and 1.3 lateral; racing slicks hold more
  // past the lateral peak (the plateau that lets a slide be caught), and a locked or spinning wheel
  // keeps about seven tenths of its peak (x: 0.94 at twice the peak slip, 0.71 locked; y: 0.97 at
  // twice, 0.91 sliding). A slip in between blends the two by its direction. (Was one shape for both,
  // C 1.35: a lock kept 0.88 of the peak.)
  const MF_X = { C: 1.6, E: 0.5 }, MF_Y = { C: 1.3, E: -0.5 };
  function mfB(C, E) { // B that puts the peak at s = 1
    const tgt = Math.tan(Math.PI / (2 * C)); let lo = 0.01, hi = 50;
    for (let i = 0; i < 60; i++) { const m = (lo + hi) / 2; if (m - E * (m - Math.atan(m)) < tgt) lo = m; else hi = m; }
    return (lo + hi) / 2;
  }
  const MF_N = 16, MF_TAB = new Float64Array((MF_N + 1) * 3); // C, E, B against the lateral share of the slip
  function mfBuild() {
    for (let i = 0; i <= MF_N; i++) {
      const w = i / MF_N, C = MF_X.C + (MF_Y.C - MF_X.C) * w, E = MF_X.E + (MF_Y.E - MF_X.E) * w;
      MF_TAB[i * 3] = C; MF_TAB[i * 3 + 1] = E; MF_TAB[i * 3 + 2] = mfB(C, E);
    }
    MF2_B = mfB(MF2.C, MF2.E);
  }
  // (the overhaul's: C 1.34 both ways, the reference's falloff: 0.97 at twice the peak slip, 0.87 sliding or locked)
  const MF2 = { C: 1.34, E: -0.2 }; let MF2_B = 1;
  mfBuild();
  function mf(s, wy, v2) {
    if (v2) { const Bs = MF2_B * s; return Math.sin(MF2.C * Math.atan(Bs - MF2.E * (Bs - Math.atan(Bs)))); }
    const j = Math.round(wy * MF_N) * 3, C = MF_TAB[j], E = MF_TAB[j + 1], Bs = MF_TAB[j + 2] * s;
    return Math.sin(C * Math.atan(Bs - E * (Bs - Math.atan(Bs))));
  }
  // The peak slip moves with the load: a tyre pressed harder needs more slip to reach its peak (its
  // stiffness grows less than its grip does). The peak slip angle goes as the load to PK_QA and the
  // peak slip ratio to PK_QK, from SPEC's alphaPk and kappaPk at PK_FZ newtons (a tyre's load in a
  // medium-speed corner, where the old fixed peaks were set). So the heavily loaded outside front in a
  // fast downforce corner wants more lock, and a light inside wheel lets go sooner.
  let PK_FZ = 5000, PK_QA = 0.3, PK_QK = 0.15;
  function peakScale(Fz, q) { return Math.pow(U.clamp(Fz / PK_FZ, 0.25, 3), q); }

  // Grip against tyre temperature. The rubber's grip follows its bulk temperature more than the
  // surface's (the surface swings 30 degrees down a long straight, the bulk hardly moves): the
  // temperature that sets the grip is TBULK of the core and the rest the surface. Around the
  // compound's window the loss is about 1 per cent 5 degrees off the peak and 3 to 4 per cent 10
  // off (Pat Symonds and Pirelli's Mario Isola), and it levels out further away: a tyre 35 degrees cold
  // has about three quarters of its grip, one 20 degrees hot about nine tenths. The cold side is the
  // steeper. (Was a parabola worth 3 per cent at 20 degrees either way, five times too forgiving.)
  // (hot side: L 0.25 until 2026-12-01 evening, so a rear 20 degrees over lost 9 per cent and the car let go in a
  // run of fast corners; an overheated slick fades by a few per cent and slides progressively: 0.14, 5 per cent
  // at 20 over, 9 at 30)
  let TBULK = 0.7; const TW_COLD = { L: 0.3, s2: 750 }, TW_HOT = { L: 0.14, s2: 780 };
  // The rear tyres are a size bigger than the fronts and built to carry the downforce, so the load the
  // downforce puts on them flexes them less than the car's own weight does: their flexing heat is cut by
  // REAR_AERO of the share of their load that is downforce. Built as one with the fronts, the rears carrying
  // most of the downforce ran 25 degrees hotter than the fronts at a fast circuit and let go in a run of
  // fast corners (E:/f1/env/stint.js); at a slow circuit, where there is little downforce, they keep
  // their heat (a flat cut ran them cold there).
  let REAR_AERO = 0.35;
  function tempGrip(dT) {
    const w = dT < 0 ? TW_COLD : TW_HOT;
    return 1 - w.L * (1 - Math.exp(-dT * dT / w.s2));
  }
  // The window for a compound at a circuit: Pirelli brings softer compounds (lower windows) to the
  // slow, low-energy circuits and harder ones where the tyres work hardest, in steps of a compound
  // (about 5 degrees). tr.tyreShift, js/raceline.js tyreShiftOf. Rain tyres keep theirs.
  function toptOf(c, tr) { return c.compound.topt + (c.compound.wet ? 0 : (tr && tr.tyreShift) || 0); }
  // Graining: rubber loaded and slid while its bulk is cold and stiff tears at the surface and rolls
  // into grains that ride on the tread (w.grain, 0 to 1, up to GRAIN_LOSS of the grip); once the bulk
  // is up to temperature the tread scrubs them off again in a couple of laps. Blistering: a bulk far
  // over its window boils gas out through the surface (w.blister, 0 to 1): it stays, costs up to
  // BLISTER_LOSS of the grip and wears the tyre faster.
  let CAMBER_THRUST = 0.6, CAM_OPT_F = -2.5, CAM_OPT_R = -1.5;
  // Steering geometry of the front wheels. Each front wheel turns about a kingpin axis leaning back
  // by its caster and in by its kpi (degrees; F1 25's handling file has 9.5 and 17), so steering also leans and
  // lifts it:
  //  - camber: caster leans the outside wheel's top into the turn and the inside wheel's out, by about
  //    caster x sin(steer); kingpin inclination leans both tops outward by kpi x (1 - cos(steer));
  //  - jacking: about the caster axis the inside wheel is pushed down and the outside one rises
  //    relative to the body, by trail x sin(steer) (trail, m: where the axis meets the road ahead of
  //    the contact patch). Through the springs that moves load onto the inside front and the outside
  //    rear (the diagonal: why touring cars lift an inside rear wheel), which shares the front's load
  //    more evenly and helps it turn in slow corners;
  //  - Ackermann: the inside wheel turns acker of the true Ackermann difference more than the outside
  //    one (F1 runs it slightly reversed, so the loaded outside tyre takes more slip angle).
  //  - compliance: the rack, column and uprights are not rigid, so each front wheel's own side force turns it back
  //    toward straight ahead by comply (rad per N; 0.05 deg per kN, LibreCorsa's figure for a 2026 car: about
  //    0.25 deg a wheel at 3 g). A physical understeer gradient that grows with the load, read from the last
  //    step's force (one 240 Hz step late; its loop gain is under a tenth, so it cannot ring).
  // (These are the car's own: caster, kpi, trail, acker and comply in its kit, below. steerGeometry sets each front
  // wheel's angle w.dl, camber change w.steerCam and lift w.jack.)
  let MIG_V0 = 25, MIG_V1 = 52; // (aeroMig: full below 90 km/h, gone by 187)
  // The wake behind a car (2026-12-13; js/race.js aeroMods sums it over every car ahead). Until then only the nearest
  // car ahead within 60 m and 3 m to the side counted, with linear edges: 30 per cent less drag fading to none at
  // 60 m, 14 per cent less downforce fading to none at 30 m. Now each car ahead leaves a smooth field; the tows of a
  // train of cars multiply (it pulls harder than one car), the dirty air is the worst single wake:
  //  - tow: drag down by towK e^(-gap / towL) on the wake's centre line, fitted to the old figures where it mattered
  //    (25 per cent less at 10 m, 15 at 30 m), so 9 per cent is left at 50 m and 7 at 60 instead of a cut;
  //  - dirty air: downforce down by dirtK e^(-gap / dirtL), fitted to the old 9 per cent at 10 m and 5 at 20 m
  //    (13 per cent at 5 m), the front losing more than the rear as before (js/car.js aero);
  //  - across the track both fall off as a bell curve whose width grows with the gap, as a wake spreads: tow
  //    w0 + wSpread gap (1.2 m at 10 m), the turbulent air wider, dw0 + dwSpread gap (1.7 m at 10 m);
  //  - a car alongside (under 1 m ahead) leaves no wake on this one, fading in over the next 3 m, and the field
  //    ends smoothly over the last 20 m before range.
  const WAKE = { towK: 0.32, towL: 39, dirtK: 0.18, dirtL: 15, w0: 1.0, wSpread: 0.02, dw0: 1.5, dwSpread: 0.02, range: 90 };
  function steerGeometry(c, sp) {
    const { caster, kpi, trail, acker, comply } = kitOf(sp);
    const d = c.steer, ad = Math.abs(d), sd = Math.sin(ad), cd = Math.cos(d);
    for (let k = 0; k < 2; k++) {
      const w = c.wheels[k];
      const inner = d !== 0 && Math.sign(w.y) === Math.sign(d) ? 1 : -1;
      w.dl = d + Math.sign(w.y) * acker * sp.trackF * d * d / (2 * sp.wb) - comply * w.Fy;
      w.steerCam = (inner > 0 ? caster : -caster) * sd + kpi * (1 - cd);
      w.jack = d === 0 ? 0 : -inner * trail * sd; // (body lower over the inside wheel: more load on it)
    }
  }
  // Relaxation length (tyre step): its growth with load saturates at RELAX_PTY2 x RELAX_FZ (N; MF 6.1's PTY2,
  // about 2 in published passenger and racing tyre fits), it is RELAX_SMALL times the spec's value at small slip,
  // and RELAX_V0 (m/s) keeps a slow wheel's lag finite (as before)
  let RELAX_FZ = 4000, RELAX_PTY2 = 2, RELAX_SMALL = 2, RELAX_V0 = 3;
  let CAM_V0 = 3; // (m/s: the overhaul's camber thrust fades in over the first CAM_V0 of rolling)
  let TREAD_CAM = 0.16, TREAD_FY = 0.55, TREAD_SPREAD = 0.45, TREAD_CROWN = 0.04, TREAD_COND = 0.17;
  // wear per joule of sliding work (x the compound's and the setup's factors), its growth per degree over the
  // window, and its floor share on a cold tyre
  let WEAR_K = 1.8e-8, WEAR_T = 0.02, WEAR_T_LO = 0.75;
  // flat spots: a lock is the wheel turning under FLAT_LOCK of the road speed above FLAT_V m/s; severity 1 at
  // FLAT_FULL of the tread worn deeper in one patch; at full severity the patch costs FLAT_GRIP of the grip, the
  // tyre's load ripples by FLAT_FZ once a turn and each front kingpin shakes by FLAT_VIB N m
  let FLAT_LOCK = 0.35, FLAT_V = 4, FLAT_FULL = 0.03, FLAT_GRIP = 0.02, FLAT_FZ = 0.08, FLAT_VIB = 25;
  const TWO_PI = 2 * Math.PI;
  // aquaplaning (each compound's aq: the depth cleared at AQ_V) and the water's cooling
  // the racing line's rubber: build-up per car passing (of the 0.3 green to 1 fully rubbered range's scale), and the
  // time (s) a full downpour takes to wash the line most of the way back to green (lighter rain in proportion slower)
  let RUBBER_PASS = 0.008, RUBBER_WASH = 1200;
  // dirt on the tyres after an off, and the heat history (see the tyre loop)
  // (by kind: DIRT_LOSS is gravel dust's, dry grass and wet grass or mud have their own; dry grass comes off in
  // SHED_TURF of gravel's distance, mud in SHED_MUD of it, about 250 and 500 m against 350; a tyre sliding,
  // locked or spinning scrubs itself up to SHED_SLIP times quicker. MUD_WET: the road's wetness that makes it mud)
  let DIRT_GRASS = 0.08, DIRT_MUD = 0.18; const SHED_TURF = 5 / 7, SHED_MUD = 10 / 7, SHED_SLIP = 3, MUD_WET = 0.35;
  // Marbles: the crumbs of rubber the tyres shed as they slide roll off the line and lie beside it, from about 2 m
  // off, thickest at 3 to 5.5 m, swept off before the road's edge; most of them in the corners and the 120 m after
  // (marbZone, marbAcross), more with every car that passes (tr.marbK, 0 to 1: js/race.js marbStep), none in the
  // wet. A tyre run through them picks them up (w.marb, 0 to 1: MARB_PICK metres of thick marbles, e-folding, a
  // third of the way to covered) and loses up to MARB_LOSS of its grip until they are scrubbed off (MARB_SHED, m,
  // a third of the way to clean). w.marbOn is how thick they lie under it now, 0 to 1.
  let MARB_PICK = 20, MARB_SHED = 133, MARB_LOSS = 0.05;
  const marbZ = new WeakMap();
  // how much of the marbles lies at each sample of the lap, 0.1 on a straight to 1 in and just after a tight corner:
  // [i] on the side d > the line, [N + i] on the other. The cars throw them to a corner's outside, MARB_IN of it inside.
  const MARB_IN = 0.4;
  function marbZone(tr) {
    let z = marbZ.get(tr);
    if (z) return z;
    const N = tr.N, ds = tr.L / N, n = Math.min(N - 1, Math.round(120 / ds)), h = Math.max(1, Math.round(10 / ds)), kap = tr.kap;
    z = new Float32Array(2 * N);
    if (kap && kap.length === N) {
      const raw = [new Float32Array(N), new Float32Array(N)];
      let m = 0, left = false; // (left: the corner turns toward d > 0, whose outside is d < 0)
      for (let i = -n; i < N; i++) {
        const k = (i + N) % N, q = Math.min(1, Math.abs(kap[k]) * 55); m -= 1 / n;
        if (q >= m) { m = q; left = kap[k] > 0; }
        if (i >= 0) { raw[0][i] = left ? m * MARB_IN : m; raw[1][i] = left ? m : m * MARB_IN; }
      }
      for (let e = 0; e < 2; e++) {
        const r = raw[e]; let s = 0;
        for (let q = -h; q <= h; q++) s += r[(q + N * 9) % N];
        for (let i = 0; i < N; i++) { z[e * N + i] = 0.1 + 0.9 * s / (2 * h + 1); s += r[(i + h + 1) % N] - r[(i - h + N * 9) % N]; }
      }
    }
    marbZ.set(tr, z);
    return z;
  }
  // across the road: x metres off the line, e metres in from the road's edge
  function marbAcross(x, e) { return x < 1.8 || x > 8.5 || e <= 0 ? 0 : U.smooth((x - 1.8) / 1.4) * (1 - U.smooth((x - 5.5) / 3)) * U.smooth(e); }
  let DIRT_PICK = 20, DIRT_SHED = 120, DIRT_LOSS = 0.12, COOK_OVER = 12, COOK_K = 0.0025, COOK_MAX = 0.08;
  let AQ_V = 83.3, AQ_EXP = 0.7, AQ_ON = 0.7, AQ_W = 0.8, AQ_LOSS = 0.8, AQ_TREAD = 0.5, WET_COOL = 0.6, WET_DRYHEAT = 0.4;
  // grip against a tread strip's wear (0 new to 1 gone): 0.9 per cent per tenth, then a cliff past 70 per cent
  function wearGrip(z) { return z > 0.7 ? 1 - 0.09 * z - 1.4 * (z - 0.7) * (z - 0.7) : 1 - 0.09 * z; }
  let GRAIN_LOSS = 0.07, BLISTER_LOSS = 0.08, GRAIN_COLD = 12, BLISTER_HOT = 26;

  const SURF_PROPS = [];
  SURF_PROPS[SURF.ASPHALT] = { mu: 1.0, roll: 0.012 };
  SURF_PROPS[SURF.PIT] = { mu: 0.98, roll: 0.012 };
  SURF_PROPS[SURF.KERB] = { mu: 0.9, roll: 0.02, bump: 1 };
  SURF_PROPS[SURF.TARMAC] = { mu: 0.9, roll: 0.016 };
  // Off the road a tyre also ploughs: turf and gravel heap up against a wheel sliding sideways and
  // push back on it (dig, a share of the wheel's load at a sideways slide of 2 m/s or more). That
  // resistance does not fall away the way a tyre's grip does past its peak, so a car sliding over
  // grass or gravel is pulled straight rather than spun, as a real one is.
  SURF_PROPS[SURF.GRASS] = { mu: 0.48, roll: 0.1, dirt: 1, dig: 0.14 };
  SURF_PROPS[SURF.GRAVEL] = { mu: 0.5, roll: 0.42, dirt: 2, dig: 0.4 };

  // The 2026 power unit's energy. The MGU-K's 350 kW (kMax) is power at the battery, both ways;
  // recharging, the machine and inverter lose some 5 per cent (ETA). Deployment follows the pedal as
  // the engine's power does, from DEPLOY_MIN up (the driver's torque demand rises with the pedal and the
  // power unit fills it from both; deployment from 3 per cent, as the simulators' deploy maps do).
  // The most a car may recover in a lap is set per circuit and session by the FIA from the rules' 8.5 MJ
  // (C5.2.10: 7 to 8.5 in a race, as little as 4.5 in qualifying at a Monza-like circuit): tr.harvestCap,
  // harvestCapQ and harvestCapP, js/raceline.js energyRulesOf; HARVEST_LAP where a circuit has none. Overtake mode adds HARVEST_OT to that lap's allowance. On a
  // lift the regeneration's drag on the rear axle is held to LIFT_GRIP of the rears' grip: at speed the
  // downforce leaves room for the full 350 kW, a lift in a slower corner takes less; and it eases off
  // as the rears use their grip sideways.
  // (feedback 2026-11-30 from an F1 sim racer: a lift in 8th should put some 30 per cent of the store
  // back in 4 seconds; it put 22. The drag cap was a flat 4.2 kN, short of 350 kW below 300 km/h, and
  // any steer over 6 degrees cut it off.)
  let SOC0 = 0.85; // (the battery's charge at the start)
  // The steering torque (c.steerT, N m at the driver's hands: the force feedback's source, js/ffb.js).
  // Each front wheel's moment about its kingpin:
  //  - the cornering force acts behind the contact centre by the pneumatic trail. With no slip it is a third of the
  //    contact patch's half-length (a brush tyre's result; FFBK.trail at 5 kN, about 35 mm for an F1 front, and the
  //    patch length grows as the square root of the load). As the slip grows the rear of the patch slides first and
  //    the trail shrinks as the brush model's (1 - u)^3 / (1 - u + u^2 / 3), u the combined slip over FFBK.slide of
  //    the peak: the aligning moment peaks at about a third of the peak slip and is all but gone by three quarters
  //    of it, so the wheel goes light before the front lets go, which is what a driver feels. Past the slide point
  //    the trail turns slightly negative (FFBK.tneg, reached half a peak further on), the sliding patch pulling in;
  //  - the caster puts the contact patch a further mechanical trail behind the kingpin (FFBK.mech, the whole side
  //    force, camber thrust included; 12 mm, LibreCorsa's figure where a car's data has none: F1 uprights keep it
  //    short, so the pneumatic trail dominates and the weight really drops at the limit. 24 mm until 2026-12-13
  //    kept 59 per cent of the peak torque with the front sliding at 120 km/h);
  //  - braking and drive forces act at the scrub radius outboard of it (a locked or spinning wheel tugs the rim);
  //  - the kingpin's lean and caster lift the car as the wheels turn, a centring that grows with load.
  // The column: both kingpins over the steering ratio (FFBK.ratio, or with 0 the car's real ratio: the player's
  // wheel rotation over the lock, steerRatio, 7.9:1 at the defaults; a fixed 6.5 until 2026-12-13 made the torque a
  // fifth heavier than the rim the player turns), then the hydraulic power steering. Its valve boosts the driver's
  // effort by FFBK.assist at low force, but the pump and ram can add at most FFBK.boost (N m at the rim), so the
  // help saturates: hairpins and slow corners are light, fast corners keep their weight (the 2026 rules allow only
  // a hydraulic, engine-driven assist). Taken off smoothly: boost x tanh(assist x T / boost).
  const FFBK = { trail: 0.035, slide: 1.0, tneg: -0.2, mech: 0.012, scrub: 0.012, jack: 0.01, ratio: 0, assist: 0.72, boost: 20 };
  function kingpinMoment(w, Fz, Fy, fy, fx, s) {
    const u = s / FFBK.slide;
    const sh = u < 1 ? (1 - u) * (1 - u) * (1 - u) / (1 - u + u * u / 3) : FFBK.tneg * Math.min(1, (u - 1) / 0.5);
    return -(FFBK.trail * Math.sqrt(Fz / 5000) * sh * Fy + FFBK.mech * fy) - Math.sign(w.y) * FFBK.scrub * fx - Fz * FFBK.jack * Math.sin(w.dl || 0);
  }
  function columnTorque(c, W, vxw) {
    const T = (W[0].mk + W[1].mk) / (FFBK.ratio > 0 ? FFBK.ratio : steerRatio(c));
    const B = Math.max(1e-3, FFBK.boost);
    // (slip terms fade out at walking pace, where the slip angles mean nothing; every step's value is kept in a small
    // ring for the force feedback's 2 ms player, js/ffb.js)
    c.steerT = (T - B * Math.tanh(FFBK.assist * T / B)) * U.clamp((Math.abs(vxw) - 0.4) / 0.8, 0, 1);
    if (c.ffbBuf) c.ffbBuf[(++c.ffbN) & 15] = c.steerT;
  }
  // how the charge is used and made (the F7 panel's 'ERS: charge and deploy logic'): deployment reaches full at
  // deployFull of the pedal; Overtake may drain to otFloor (fading over otBand); super-clipping on a near-flat battery
  // harvests sclipP (W) above sclipV; end-of-straight clipping takes up to eclipP, ramped in at clipRamp (W per s), past the mode's
  // top, the pedal past eclipThr and the charge under eclipSoc; part-throttle charging under partThr of the pedal above
  // partV km/h; lift-off harvest from liftV km/h (full at twice that), eased as the rears use more than 1 - liftSide
  // sideways; the most regen torque at the axle regenT (Nm); engine braking ebT (Nm at the axle, earlier physics);
  // drive: the driveline's efficiency.
  // The engine's own drag with the throttle shut (friction and pumping), at the crank: ebC0 + ebC1 per 1000 rpm, so
  // about 25 Nm at 4000 rpm and 60 at 15000 (an estimate for a 1.6 litre V6, the figures LibreCorsa's 2026 model
  // uses), times the gear's ratio at the axle: about 450 Nm in 2nd at 10000 rpm, 230 in 8th at 11000 (it was 550
  // in every gear). Its torque follows the pedal with a lag, iceUp seconds rising (the turbo spooling: there is
  // no MGU-H from 2026 to spin it up) and iceDn falling, about 80 and 50 ms. The MGU-K cannot cover the rise: at
  // full pedal it is already at the rules' limit.
  // Fuel: the 2026 rules cap the fuel's energy flow at 3000 MJ/h (PU Technical Regulations 5.4.3; less below
  // 10500 rpm, 5.4.4), which a power unit uses at full power: at about 43 MJ/kg (a petrol's lower heating value,
  // the 2026 sustainable fuels' is close) that is 70 kg/h, fuelFull 0.0194 kg/s, the engine's power out of it
  // about 48 per cent. Burn follows the engine's power, including what it makes for part-throttle charging;
  // fuelIdle (an estimate) is what it burns at idle and on the overrun.
  // The 2026 rules on the MGU-K (FIA 2026 F1 Regulations, Section C: Technical; PU Technical Regulations issue 6 of
  // 29 March 2024 numbers them 5.4.6 to 5.4.12 and 5.14.6 to 5.14.9, the merged Section C as C5.2.7 to C5.2.12 and
  // C5.12.4 to C5.12.7):
  //  - C5.2.8 (5.4.7): the electrical DC power used to propel the car may not exceed k1A - k1B v kW (1800 - 5 v, v in
  //    km/h) below kKnee (340 km/h), k2A - k2B v (6900 - 20 v) from there, nothing from topV (345): the full 350 kW up
  //    to 290 km/h, 300 at 300, 100 at 340. In Overtake ("override" in issue 6): otA - otB v (7100 - 20 v), nothing
  //    from otTopV (355), so the full 350 kW to 337.5 km/h.
  //  - C5.2.11 (5.4.10): at most ktMax (500 Nm) of MGU-K torque, referred to the crankshaft, with a fixed efficiency
  //    kConv (0.97) between the DC power and the shaft (the same 0.97 C5.2.21 uses to convert electrical and
  //    mechanical power). So below some 6500 rpm the MGU-K cannot give its full 350 kW, either way.
  //  - C5.2.12 (5.4.11): from a standing start the MGU-K may only be used once the car has reached ssV (50 km/h).
  //  - C5.12.4 to C5.12.7 (5.14.6 to 5.14.9): with the driver flat out (pedal past plFlat) above plV (210 km/h), the
  //    power unit may not take deployment away faster than the rules allow: a cut that starts a power-limited period
  //    drops at most plStep (150 kW) at once and holds it plHold (1 s), then falls no faster than plRate (100 kW per
  //    second; plRateL, 50, where the FIA finds over 3.5 km of the lap power limited: tr.plLong, js/raceline.js),
  //    and drops freely once under plFree (100 kW). Not in a gearshift, and nothing cut is given back until the
  //    driver lifts (or uses Overtake). The speed curve above is not a cut: it applies at once.
  // (the 210 km/h, the 150 kW step and its 1 s hold are the merged Section C's figures as LibreCorsa quotes them,
  // Section C issue 21; issue 6 had the 100 and 50 kW per second rates and the 3500 m test word for word)
  // Super-clipping (harvesting with the pedal flat) at up to 350 kW since the FIA's Miami 2026 changes (250 before: FIA,
  // 20 April 2026), ramped in at clipRamp (about 0.7 s to full, so the reversal from driving to braking the rear axle
  // never slams the driveline), and only once the power-limited cut has taken deployment away. Clipping and
  // part-throttle charging leave room in the lap's allowance for what the braking zones still to come will recover
  // (resK of the circuit's estimate, tr.brkRem: braking recovers about four fifths of it, E:/f1/env/soc.js).
  const E2 = { otTopV: 355, deployFull: 0.97, otFloor: 0.03, otBand: 0.1, sclipP: 350000, sclipV: 270,
    eclipP: 350000, clipRamp: 500000, resK: 0.8, eclipThr: 0.85, eclipSoc: 0.9, partThr: 0.9, partV: 60, liftV: 40, liftSide: 0.4, regenT: 3600, ebT: 550, drive: 0.93,
    ebC0: 12.3, ebC1: 3.18, iceUp: 0.08, iceDn: 0.05, fuelFull: 0.0194, fuelIdle: 0.0004,
    k1A: 1800, k1B: 5, kKnee: 340, k2A: 6900, k2B: 20, topV: 345, otA: 7100, otB: 20,
    ktMax: 500, kConv: 0.97, ssV: 50, plV: 210, plFlat: 0.95, plStep: 150000, plHold: 1, plRate: 100000, plRateL: 50000, plFree: 100000 };
  // C5.2.8: the most DC power (W) the MGU-K may use to propel the car at a speed (km/h), Overtake or not
  function kCurve(kmh, ot) {
    const kw = ot ? (kmh >= E2.otTopV ? 0 : E2.otA - E2.otB * kmh)
      : kmh >= E2.topV ? 0 : kmh >= E2.kKnee ? E2.k2A - E2.k2B * kmh : E2.k1A - E2.k1B * kmh;
    return Math.max(0, kw * 1000);
  }
  let HARVEST_LAP = 7.0e6, HARVEST_OT = 0.5e6, DEPLOY_MIN = 0.03, ETA = 0.95, LIFT_GRIP = 0.45;
  // Energy modes (the driver's choice, c.ersMode). floor and band: the charge below which deployment
  // is metered back (it reaches nothing at floor, full at floor + band); deploy: a cap on it; clip:
  // the charge below which the car super-clips at speed; part: the charge below which part throttle
  // (under 90 per cent) recharges instead of deploying, the engine running harder than the pedal asks
  // and the MGU-K taking the difference; lift: how hard it harvests lifting off; top: the speed (km/h)
  // from which it may clip at the end of a straight.
  // dv and cv: the energy management's bars on what a joule is worth where the car is (s of lap time per MJ). A
  // joule deployed at speed v (m/s) adds speed that lasts to the next braking zone d metres on, worth about
  // d / (m v^3) seconds (1e6 d / (m v^3) per MJ): most out of a slow corner onto a long straight, least at the top of
  // a straight just before the brakes. The management deploys where that is over dv and cuts the deployment (at the
  // rules' pace) where it falls under; where it falls under cv it super-clips. That is the shape of the 2026 cars'
  // speed traces: full power off the corners, the speed flattening and falling with the pedal flat at the end of
  // the long straights. (The value and the idea of bars on it as in LibreCorsa's ers-2026; ours are set on our laps.)
  const ERS_MODES = [
    { id: 'balanced', name: 'BALANCED', floor: 0.3, band: 0.25, deploy: 1, clip: 0.3, part: 0.4, lift: 1, top: 240, dv: 0.8, cv: 0.4 },
    { id: 'hotlap', name: 'HOTLAP', floor: 0.03, band: 0.08, deploy: 1, clip: 0.04, part: 0, lift: 0.8, top: 0, dv: 0, cv: 0 },
    { id: 'charge', name: 'CHARGE', floor: 0.45, band: 0.3, deploy: 0.45, clip: 0.6, part: 1.01, lift: 1, top: 210, dv: 2, cv: 1.2 },
  ];
  // the most a car may recover this lap (the circuit's allowance, and Overtake's extra on a lap it was used)
  // Carbon brake friction against disc temperature (C): F1 25's handling file for its cars (a tenth
  // down from cold, full between 675 and 900, fading past 1100). Mild when cold because the pads bite
  // from the first application; the fade at the top is what punishes cooking the brakes.
  const BRAKE_T = [0, 225, 450, 675, 900, 1125, 1350, 1575], BRAKE_E = [0.9, 0.96, 0.99, 0.999, 1, 0.98, 0.88, 0.7];
  function brakeEff(t) {
    if (t <= 0) return BRAKE_E[0];
    for (let i = 1; i < BRAKE_T.length; i++) if (t < BRAKE_T[i]) return BRAKE_E[i - 1] + (BRAKE_E[i] - BRAKE_E[i - 1]) * (t - BRAKE_T[i - 1]) / (BRAKE_T[i] - BRAKE_T[i - 1]);
    return Math.max(0.55, BRAKE_E[BRAKE_E.length - 1] - (t - 1575) / 1000);
  }
  // (by session, c.ersSess: 0 a race, 1 qualifying or a time trial, 2 practice; js/race.js drsLogic sets it. The 0.5 MJ
  // of Overtake is a race lap's only, C5.2.10 iii and B7.2.1 b v)
  const harvestCap = (c, tr) => ((tr && (c.ersSess === 1 ? tr.harvestCapQ : c.ersSess === 2 ? tr.harvestCapP : tr.harvestCap)) || HARVEST_LAP) + (c.otLap === c.lap && !c.ersSess ? HARVEST_OT : 0);

  const COMPOUNDS = {
    // wl / wq: grip lost as the track gets wet, linearly and quadratically (aquaplaning). A slick
    // is at its best dry and falls apart in the rain; the intermediate is best on a damp track and
    // the full wet in standing water. wet: 1 marks the rain tyres (they wear fast on a dry track).
    // aq: the water depth (mm) the tread clears at 300 km/h before the tyre starts to ride up on it. Pirelli give
    // the full wet as moving 85 litres a second and the intermediate 30 at that speed: over a tread about 30 cm
    // wide at 83 m/s those clear 3.4 and 1.2 mm. A slick has no grooves; the asphalt's own texture drains about
    // half a millimetre (racing surfaces run about 0.5 to 1 mm of macrotexture).
    // The dry spread, against Pirelli's 2026 race previews (soft to medium 0.3 to 0.8 s a lap: Hungary 0.8,
    // Monza about 0.5, Monaco 0.3; medium to hard 0.2 to 0.5: Monza 0.2, Monaco 0.5; coffeecornermotorsport.com
    // Italian and Monaco GP 2026 tyre strategy, f1technical.net news 29017) and their tread life (about 4, 7 and
    // 10 km of a race distance's work, so soft 1.75 and hard 0.7 of the medium's wear). The grip steps are
    // smaller than they were (soft 1.0, hard 0.945): with the hard now warming to its running temperature
    // (warm, below), the Kestrel stint gives soft 0.4 to 0.5 s and hard 0.6 to 0.8 s a lap off the medium.
    S: { id: 'S', name: 'SOFT', color: '#ff2d2d', mu: 0.990, wear: 1.7, topt: 98, warm: 1.25, wl: 0.45, wq: 0.2, aq: 0.5 },
    M: { id: 'M', name: 'MEDIUM', color: '#ffd400', mu: 0.972, wear: 1.0, topt: 104, warm: 1.0, wl: 0.45, wq: 0.2, aq: 0.5 },
    H: { id: 'H', name: 'HARD', color: '#f2f2f2', mu: 0.962, wear: 0.70, topt: 110, warm: 0.8, wl: 0.45, wq: 0.2, aq: 0.5 },
    I: { id: 'I', name: 'INTER', color: '#2bd66b', mu: 0.90, wear: 1.15, topt: 78, warm: 1.1, wl: 0.12, wq: 0.12, aq: 1.2, wet: 1 },
    W: { id: 'W', name: 'WET', color: '#2b7bff', mu: 0.80, wear: 0.8, topt: 66, warm: 1.1, wl: 0.02, wq: 0.06, aq: 3.4, wet: 1 },
  };
  // grip multiplier of a compound on a track that is `wet` (0 dry to 1 flooded)
  function wetGrip(cp, wet) { return wet > 0 ? Math.max(0.15, 1 - cp.wl * wet - cp.wq * wet * wet) : 1; }
  // the road surfaces: kerbs and paint turn to ice in the rain, grass and gravel get greasy
  function surfWet(surf, wet) {
    return wet > 0 ? (surf === SURF.KERB ? 1 - 0.3 * wet : surf === SURF.GRASS || surf === SURF.GRAVEL ? 1 - 0.18 * wet : 1 - 0.04 * wet) : 1;
  }

  const AIDS_WITHOUT_ASKING = { abs: true, tc: 1, autoGear: true, stability: 0, steerAssist: 1, gripMul: 1, tyreSim: true, damage: true };
  function makeCar(opts) {
    const classic = opts.phys === 'classic' || !!(opts.spec && opts.spec.phys === 'classic');
    const spec0 = Object.assign({}, classic ? SPEC_CLASSIC : baseSpec(opts), opts.spec || {});
    if (classic) delete spec0.phys;
    const spec = packSpec(spec0);
    const v2 = spec.phys === 'v2';
    const lf = spec.wb * (1 - spec.cgFront), lr = spec.wb * spec.cgFront;
    const c = {
      id: opts.id, spec, lf, lr, v2,
      x: 0, y: 0, h: 0, vx: 0, vy: 0, r: 0,
      u: 0, v: 0, speed: 0,
      ax: 0, ay: 0, // filtered body accelerations
      steer: 0, // actual front wheel angle
      ctl: { steer: 0, throttle: 0, brake: 0, steerDirect: null, drs: false },
      gear: 1, rpm: spec.rpmIdle, shiftT: 0, shiftDir: 0, revT: 0,
      assist: fitted(kitOf(spec).aids, aidLevels(Object.assign({}, AIDS_WITHOUT_ASKING, opts.assist))),
      compound: compoundOf(spec, opts.compound || 'M'),
      fuel: opts.fuel != null ? opts.fuel : spec.fuelMax * 0.5,
      wingDmg: 0, // 0..1 front wing damage
      dragMul: 1, dfMul: 1, drsOpen: false, aeroX: false, xm: 0,
      limiter: false, limitSpeed: 80 / 3.6,
      loc: { i: -1, s: 0, d: 0 },
      wheels: [],
      surfMask: 0, onKerb: 0, offTrack: 0, sparks: 0,
      waterMm: 0, steerT: 0, ffbN: 0, ffbVib: 0, ffbBuf: new Float32Array(16), // (steering column torque, N m, and the last 16 steps of it: js/ffb.js)
      slipLat: 0, slipLong: 0,
      // vertical model (relative to the road plane under the car)
      zh: 0, zhv: 0, pitch: 0, pitchv: 0, roll: 0, rollv: 0, rhF: spec.rh0F, rhR: spec.rh0R, ahF: spec.rh0F, ahR: spec.rh0R, aeroG: 1, chq: new Float64Array(Q_N), chqN: 0, bottoming: 0,
      soc: SOC0, deploy: 0, harvest: 0, overtake: false, tcMod: 1, Fsum: [0, 0], diffLock: 0,
      // (the 2026 rules' state: ssLock 1 from a standing start until ssV, kLvl the power unit's own deployment
      // ceiling (DC W) under the power-limited rules, kHold the 1 s hold of a cut's first step, kCut 1 inside a cut)
      ssLock: 1, kLvl: 0, kHold: 0, kCut: 0, iceLvl: 0,
      // (kSc: the super-clipping harvest as it ramps in, W; ersSess: the session, for the recharge allowance and
      // Overtake's curve, which is on all the time outside a race, B7.2.3; kVal: what a joule is worth here, s per MJ)
      kSc: 0, ersSess: 0, kVal: 0,
    };
    const tf = spec.trackF / 2, trr = spec.trackR / 2;
    const pos = [[lf, -tf], [lf, tf], [-lr, -trr], [-lr, trr]]; // FL FR RL RR (x fwd, y right)
    for (let k = 0; k < 4; k++) {
      const front = k < 2;
      c.wheels.push({
        x: pos[k][0], y: pos[k][1], front, Fz: 0, alpha: 0, Fx: 0, Fy: 0, kappa: 0, omega: 0,
        slide: 0, lock: 0, spin: 0, surf: SURF.ASPHALT, temp: 85, tS: 85, tC: 85, tz: [85, 85, 85], tp: [1 / 3, 1 / 3, 1 / 3], use: 0, rot: 0, flat: new Float32Array(16), flatSev: 0, flatAng: 0, flatVib: 0, dirt: 0, cook: 0, wear: 0, wz: [0, 0, 0], grain: 0, blister: 0, wx: 0, wy: 0,
        press: spec.pCold ? spec.pCold[k] : front ? spec.pColdF : spec.pColdR, camber: front ? spec.camberF : spec.camberR,
        brakeT: 300, bmod: 1, comp: 0, road: 0, roadPrev: 0, roadF: 0, zw: 0, mk: 0, den: 0, tq: 0, tb: 0,
        // (the hub: its height zu and speed vu against its place at rest, m and m/s; d0 the tyre's squash at
        // rest, m; Fs the suspension's push on the body, N)
        zu: 0, vu: 0, d0: 0, Fs: 0, pack: 0,
      });
    }
    settle(c);
    warmNum(c); warmNum(c.ctl); warmNum(c.loc); for (const w of c.wheels) warmNum(w);
    return c;
  }
  // (V8 keeps a field that has only held whole numbers as a small integer; the first fraction
  // written to it changes the object's shape, which retires the shape of every car built the same
  // way and throws away the compiled code of each function that used one: ~6000 such changes in a
  // minute of racing, the physics, render and sound code sent back to slow code that makes garbage
  // of every number. Each whole number here is given a fraction once, then its value back, so the
  // change is made while the car is built)
  function warmNum(o) {
    for (const k in o) {
      if (!Object.prototype.hasOwnProperty.call(o, k)) continue;
      const v = o[k];
      if (typeof v === 'number' && Number.isInteger(v)) { o[k] = 0.5; o[k] = v; }
    }
  }

  // (V8 keeps an object with more than 128 fields put together one by one as a table it searches by name at
  // every read, and a car's spec has 146, read some hundreds of times a step. Made by a constructor that
  // names them all, the same object has a fixed place for each, the same for every car)
  let SpecOf = null, specKeys = '';
  function packSpec(o) {
    const K = Object.keys(o), key = K.join();
    if (key !== specKeys) {
      const at = k => (/^[A-Za-z_$][\w$]*$/.test(k) ? '.' + k : '[' + JSON.stringify(k) + ']');
      SpecOf = new Function('o', K.map(k => (typeof o[k] === 'number' ? 'this' + at(k) + '=0.5;' : '') + 'this' + at(k) + '=o' + at(k) + ';').join(''));
      SpecOf.prototype = Object.prototype; specKeys = key; // (a plain object still, to the code that copies or sends one)
    }
    return new SpecOf(o);
  }
  // The fields a race adds to its cars as it goes, put there while the car is built. Each one added later, in
  // whatever order a car came to it, gave that car a layout of its own: twenty cars had twenty, and
  // every read of any field in the physics and the AI had to look up which (about a quarter of a race step's time).
  // Numbers start as NaN, which every reader of these takes as it takes a missing one (0 by its || 0,
  // false in a comparison), and stay plain numbers in memory; a field somebody tests for null starts undefined.
  const LATE = {
    car: ['harvLap lapHarv harvCap lapsDown launch outT backT flagSlowT flagRetT scPos scPenT', 'ersCut offLimit secCls incident scCap rubT wallJ stuckT bogT startSt limpSaid wallLimp pitThisLap helped adSeen wxT otLap pSec inLane'],
    brain: ['paceF lineF turnD gripC hotRear kNow folF folN folH fcNow horN stopR under onT offT brkPrev brkNow manage gripPk gripWide stuckBehind knockT knockSteer cautionT yieldSide defSide defL defR',
      'think near nds yellow yZone noPass closeBehind turnB target yield yieldLift hazard squeezed loS hiS sepIn lo hi gripK own folO closeFollow closeHard followBrake aReq dPrev brkHold thrPrev gripDirty owns onBrk defZone defLat dRate fcW fc launched helpOnly mergeLat exitZ thrCutT profK paceMem lineMem secBest paceBest lineBest secI secT0 secDirty thinkT thinkUntil thinkAt cutS wideA'],
    wheel: ['flop dirtT dirtM dl steerCam jack marb marbOn Fst dW outside kPk aPk x0 y0', ''],
  };
  // (each put there by its written-out name: through o[k] the browser gives up after a dozen and makes the object a table again)
  const LATE_ALL = new Set(), ADD = {}, isLate = k => LATE_ALL.has(k); // (isLate: for code that takes fields away: these are emptied instead)
  for (const k in LATE) {
    const [num, any] = LATE[k].map(s => s.split(' ').filter(Boolean));
    for (const q of num.concat(any)) LATE_ALL.add(q);
    ADD[k] = new Function('o', num.map(q => `if (o.${q} === undefined) o.${q} = NaN;`).join('') + any.map(q => `if (o.${q} === undefined) o.${q} = undefined;`).join(''));
  }
  function lateFields(c) { ADD.car(c); if (c.brain) ADD.brain(c.brain); for (const w of c.wheels) { ADD.wheel(w); w.x0 = w.x; w.y0 = w.y; } } // (x0, y0: the wheel's place before damage moves it, kept up by rederive)

  // the tyre's vertical rate (N/m) at its present pressure: a hotter, fuller tyre is stiffer
  function tyreRate(sp, w) {
    return w.front ? sp.kTF + sp.kTPF * (w.press - sp.pTF) : sp.kTR + sp.kTPR * (w.press - sp.pTR);
  }
  // A corner at rest: the springs hold the body's share of the corner's weight (the hub's own weight
  // rests on the tyre alone), and the tyre carries the lot: s0 the spring compression and d0 the
  // tyre's squash that hold the car still at its static ride heights.
  function restCorner(c, w, m) {
    const sp = c.spec, axle = w.front ? m * GRAV * c.lr / sp.wb : m * GRAV * c.lf / sp.wb;
    const hubW = (w.front ? sp.mHubF : sp.mHubR) * GRAV;
    w.s0 = (axle / 2 - hubW) / ((w.front ? sp.kF : sp.kR) + ((w.front ? sp.kHF : sp.kHR) || 0));
    w.d0 = axle / 2 / tyreRate(sp, w);
    return axle / 2;
  }
  // static equilibrium: spring compressions that hold the car at rest
  function settle(c) {
    const sp = c.spec, m = sp.mass + c.fuel;
    const W = c.wheels;
    for (const w of W) {
      const load = restCorner(c, w, m);
      w.comp = w.s0; w.Fz = load; w.Fs = load - (w.front ? sp.mHubF : sp.mHubR) * GRAV; w.zu = w.vu = 0;
    }
    c.zh = c.zhv = c.pitch = c.pitchv = c.roll = c.rollv = 0;
    c.rhF = c.ahF = sp.rh0F; c.rhR = c.ahR = sp.rh0R;
    if (c.chq) chassisConsts(c);
  }

  // The floor's gain on one axle against that axle's height h (m): sens per metre down from the reference height
  // h0, peaking at pk and falling back below it at the same rate, smoothly (a parabola through the peak)
  function floorGain(h, h0, sens, pk) {
    if (h >= pk) return sens * (h0 - h);
    const d = Math.min(pk - h, 2 * pk + 0.01);
    return sens * (h0 - pk) + sens * d - sens * d * d / pk;
  }

  // a tread as new: no wear, graining, blisters, flat spot or heat history
  function freshTread(w) {
    w.wear = w.grain = w.blister = w.flatSev = w.flatVib = w.cook = 0;
    if (w.wz) w.wz[0] = w.wz[1] = w.wz[2] = 0; else w.wz = [0, 0, 0];
    if (w.flat) w.flat.fill(0);
  }
  // a new set of tyres on a wheel, with nothing picked up off the road either (pit stops, js/race.js; test laps)
  function freshTyres(w) {
    freshTread(w);
    w.dirt = w.dirtT = w.dirtM = w.marb = w.marbOn = 0;
  }
  // rain washes the rubber off the racing line, back toward a green track (0.3): in RUBBER_WASH seconds at full
  // rain, slower in lighter rain (js/race.js calls it every half second or so with the time since)
  function washRubber(tr, rain, dt) {
    const R = tr && tr.rubber; if (!R || !(rain > 0.02)) return;
    const k = 1 - Math.exp(-rain * dt / RUBBER_WASH);
    for (let i = 0; i < R.length; i++) R[i] += (0.3 - R[i]) * k;
  }
  // a time trial's tyre (c.steadyTyres): always as new and in the middle of its window. What it picks up off the road stays
  function holdTyre(w, topt) {
    freshTread(w);
    setTyreTemp(w, topt);
  }
  function setTyreTemp(w, t) { w.temp = w.tS = w.tC = t; if (w.tz) w.tz[0] = w.tz[1] = w.tz[2] = t; else w.tz = [t, t, t]; }
  // wheels rolling at the car's speed (after the car is moved or launched by code)
  function syncWheels(c) { const u = c.vx * Math.cos(c.h) + c.vy * Math.sin(c.h); for (const w of c.wheels) { w.omega = u / c.spec.R; w.kappa = 0; } }

  function place(c, x, y, h) {
    c.x = x; c.y = y; c.h = h; c.vx = c.vy = c.r = 0; c.u = c.v = c.speed = 0;
    c.steer = 0; c.gear = 1; c.rpm = c.spec.rpmIdle; c.ax = c.ay = 0;
    c.kLvl = c.kHold = c.kCut = c.kSc = c.iceLvl = 0; // (ssLock stays as it was: a car recovered onto the road rolling is no standing start)
    c.loc.i = -1;
    for (const w of c.wheels) { w.alpha = 0; w.slide = w.lock = w.spin = 0; w.omega = 0; w.kappa = 0; w.bmod = 1; }
    settle(c);
  }

  // Combustion engine power fraction vs rpm: broad turbo plateau, falls off near the limiter.
  function powerFrac(rpm, spec) {
    const P = spec.pwr;
    if (P) {
      if (rpm <= P[0][0]) return Math.max(0.12, P[0][1] * rpm / P[0][0]);
      for (let i = 1; i < P.length; i++) if (rpm < P[i][0]) return P[i - 1][1] + (P[i][1] - P[i - 1][1]) * (rpm - P[i - 1][0]) / (P[i][0] - P[i - 1][0]);
      return 0;
    }
    const x = rpm / spec.rpmPeak;
    if (x < 1) return Math.max(0.12, 1 - 1.15 * (1 - x) * (1 - x) - 0.05 * (1 - x));
    return Math.max(0, 1 - 2.2 * (x - 1) * (x - 1));
  }

  function gearRatio(c, gear) { return gear < 0 ? c.spec.rev : c.spec.gears[gear - 1]; }
  // engine rpm the driven wheels imply in a given gear
  function wheelRpm(c, gear) {
    const W = c.wheels, om = Math.abs(W[2].omega + W[3].omega) / 2;
    const vRef = Math.max(om * c.spec.R, Math.abs(c.u) * 0.98);
    return vRef / c.spec.R * gearRatio(c, gear) * 60 / (2 * Math.PI);
  }

  // ---------- steering input from keys and pads (js/controls.js feeds ctl.steer through these; a wheel goes to the rack) ----------
  // A key is on or off, so it is shaped before it reaches the car: a linear ramp toward full input followed by a
  // first-order smoother, which together make an S-curve. A short tap only nudges the steering (a 90 ms tap at
  // 200 km/h stays under 0.9 g, the bound LibreCorsa's keyboard tests hold), and a held key rolls smoothly onto
  // the assist's limit. SIN.rise: seconds from centre to full input at the reference speed; ret: seconds back to
  // centre (a driver lets go faster than he winds on); tau: the smoother's time constant (s). The rise is quicker
  // in slow corners and slower at speed, as a driver turns in: slowK x the rate at or below slowV km/h, fastK x at
  // or above fastV, blended geometrically over a smoothstep between (the 2026 open-wheelers' profile in
  // LibreCorsa's keyboard-steer, numbers only: 1.3 and 0.8 at 60 and 200 km/h, rise 0.22 s). A stick is smoothed
  // with padTau (s), so a flick reaches the car as a quick roll rather than a step.
  // The rack itself (keys, pad, mouse and touch; never a wheel rim or the AI) turns no faster than rimRate degrees
  // a second at the steering wheel, through the car's steering ratio (rot: the rim's rotation lock to lock that
  // keys and pads stand for, the wheel settings' default 360 degrees; with the lock of 22.9 degrees a 7.9:1
  // ratio, so about 2 rad/s at the road wheels; 900 deg/s is a quick driver's hands, LibreCorsa's rack limit)
  const SIN = { rise: 0.22, ret: 0.12, tau: 0.05, slowK: 1.3, fastK: 0.8, slowV: 60, fastV: 200, padTau: 0.045, rot: 360, rimRate: 900 };
  // keys: st {lin, out} carried between steps; key -1, 0 or 1; mul: the player's steering speed setting
  // The brake key with ABS off (2026-12-14, owner on a keyboard): a key is all or nothing, where a driver
  // stands on the pedal at the top of the straight and lets it off as the speed, and the downforce with it,
  // falls. Held, the key follows that: the most pedal that keeps the fronts from locking on a straight (from
  // E:/f1/env/brkguide: a stop from 330 km/h at each fixed pedal, where a front first locks), set back 25 km/h
  // for the wheel's lag and to 98.5 per cent (98.5 at the top too). It stops 6 to 7 per cent longer than ABS and never locks on a
  // straight; braking while turning, on a kerb or a bump, on cold tyres or in the wet still locks them.
  // km/h, pedal. Below 11 km/h the full pedal, as a stopped car reverses on it.
  const KEY_BRAKE = [[25,0.443],[69,0.492],[122,0.591],[137,0.64],[156,0.69],[176,0.739],[192,0.788],[207,0.837],[220,0.886],[231,0.936],[241,0.985]];
  function keyBrake(speed, car) {
    const k = speed * 3.6, T = car ? kitOf(car.spec).keyBrake : KEY_BRAKE;
    if (k < 11) return 1;
    if (k >= T[T.length - 1][0]) return T[T.length - 1][1];
    if (k <= T[0][0]) return T[0][1];
    for (let i = 1; i < T.length; i++) if (k < T[i][0]) return T[i - 1][1] + (T[i][1] - T[i - 1][1]) * (k - T[i - 1][0]) / (T[i][0] - T[i - 1][0]);
    return 1;
  }
  // With the freer car's brakes a locked wheel stays locked, so there the key watches the tyres too, as a driver feels
  // them: it lets the pedal off as the hardest worked one nears its peak, turning and braking together, and comes back
  // more slowly. st {share, use}: carried between frames, share of keyBrake's pedal.
  // room: where it starts, of the peak slip. lead: s it looks ahead. cut: per second and slip over that. back: per second.
  // least: of the share. slow: m/s, under it the full share, as a stopped car reverses on the brake.
  const EASE = { room: 0.85, lead: 0.045, cut: 28, back: 3, least: 0.3, slow: 3 };
  function keyEase(st, car, dt) {
    if (car.speed < EASE.slow) return 1;
    const use = Math.max(...car.wheels.map(w => w.use || 0)), ahead = use + (use - st.use) / dt * EASE.lead;
    const change = ahead > EASE.room ? (EASE.room - ahead) * EASE.cut : EASE.back;
    st.use = use;
    st.share = U.clamp(st.share + change * dt, EASE.least, 1);
    return st.share;
  }
  // An analogue brake pedal or trigger: softer at the start, so the pedals that brake at the limit, from a slow corner's
  // to a straight's end, are spread over the middle of its travel.
  const analogBrake = (travel, car) => Math.pow(travel, kitOf(car.spec).brakeCurve);
  function keySteer(st, key, speed, dt, mul) {
    const q = U.smooth(U.clamp((speed * 3.6 - SIN.slowV) / (SIN.fastV - SIN.slowV), 0, 1));
    const k = Math.pow(SIN.slowK, 1 - q) * Math.pow(SIN.fastK, q) * (mul || 1);
    let lin = st.lin || 0, out = st.out != null ? st.out : st.v || 0;
    if (key !== 0 && lin * key >= 0) lin = U.approach(lin, key, k / SIN.rise * dt);
    else lin = U.approach(lin, 0, (mul || 1) / SIN.ret * dt);
    out += (lin - out) * (1 - Math.exp(-dt / Math.max(1e-3, SIN.tau)));
    if (Math.abs(out) < 1e-5 && lin === 0) out = 0;
    st.lin = lin; st.out = st.v = out;
    return out;
  }
  // a stick: x the stick's steering (-1 to 1, after its deadzone, curve and sensitivity); mul: the smoothing setting
  function padSteer(cur, x, dt, mul) {
    const tau = SIN.padTau * (mul == null ? 1 : mul);
    return tau > 1e-4 ? cur + (x - cur) * (1 - Math.exp(-dt / tau)) : x;
  }
  // the steering ratio (steering wheel turns per road wheel turn): a wheel's own soft lock (ctl.wheelLock, degrees
  // either way) over the car's lock, or the default rotation for keys and pads
  function steerRatio(c) { return Math.max(3, (c.ctl.wheelLock || (kitOf(c.spec).rimTurn || SIN.rot) / 2) / (c.spec.lockF * 57.29578)); }

  // ---------- the steering assist for keys, pads, mouse and touch (driver input only) ----------
  // It works only on the steering the driver asks for, never on the car: the physics is the same for keys, pad,
  // wheel and AI (until 2026-12-13 the assist also put a yaw torque on the body, which no real car has).
  //  - full input reaches a limit, not the lock: each front wheel's own travel angle (where its contact patch is
  //    going, from the body's sideways speed and yaw rate) plus SAS.kf* of that wheel's peak slip angle at its load
  //    (w.aPk, exact from the tyre model, so nothing has to be learned), less its Ackermann and toe on top of the
  //    rack. So the fronts sit just under their peak in any corner at any speed, and opposite lock opens up by
  //    itself as the front axle's travel swings into a slide;
  //  - a yaw-rate guard: yawing toward the steering faster than yawK x the lateral grip over the speed (the most a
  //    car can turn steadily) shrinks the limit by yawCut x the steering angle that excess is worth;
  //  - self-steer: with the input centred the front wheels turn toward the rear axle's direction of travel (then
  //    the fronts only push against the rotation, as a driver catching a slide does), plus selfDamp of the yaw
  //    rate, held to selfMax; it fades as the driver steers;
  //  - slide catch (keys; any input with the arcade stability): with the rear sliding out past catch0 to catch1 of
  //    its peak while the steering is into the turn, the input hands over to the self-steer until the rear grips.
  // (an idea from LibreCorsa's steering assist, after the MIT AC-Advanced-Gamepad-Assist, numbers only)
  const SAS = { kfKeys: 0.95, kfPad: 1.0, kfStab: 0.9, yawK: 1.1, yawCut: 2.5, self: 1, selfDamp: 0.3, selfMax: 0.35, catch0: 1.0, catch1: 1.5, stabSelf: 0.5 };
  // the tyres' cornering grip now, over the mass (m/s^2): the fitted grip against load at each wheel's load (the
  // classic car: its mu and load sensitivity), times the compound, temperature, wear and wet (c.grip) and the
  // arcade grip. (Was spec.mu 1.78, the classic tyre's, on every car.)
  function latAccMax(c) {
    const sp = c.spec, W = c.wheels; let F = 0;
    for (let k = 0; k < 4; k++) {
      const w = W[k], Fz = Math.max(0, w.Fz);
      F += (c.v2 ? muFit(w.front ? sp.muYF : sp.muYR, Fz) / 0.972 : sp.mu * (w.front ? 1 : sp.muRear) * (1 - sp.muLoadK * (Math.max(Fz, 60) / sp.Fz0 - 1))) * Fz;
    }
    return F * c.assist.gripMul * (c.grip > 0 ? c.grip : 0.972) / (sp.mass + c.fuel);
  }
  // the most the rack may be turned toward side dir (+1 or -1; the input's side when left out), for human drivers
  function steerLimit(c, dir) {
    const sp = c.spec, W = c.wheels, ctl = c.ctl, a = c.assist, D = c.dm;
    const d = dir || (ctl.steer < 0 ? -1 : 1), u = c.u;
    if (!(u > 4) || !W[0].aPk) return sp.lockF; // (parking, backwards or before the first step: the full lock)
    const KF = (a.stability ? SAS.kfStab : ctl.analog ? SAS.kfPad : SAS.kfKeys) * (sp.steerCapMul || 1);
    let lim = sp.lockF;
    for (let k = 0; k < 2; k++) {
      const w = W[k];
      if (D && D.noSteer && D.noSteer[k]) continue;
      const th = Math.atan2(c.v + c.r * w.x, Math.max(Math.abs(u - c.r * w.y), 2.5));
      const off = (w.dl != null ? w.dl - c.steer : 0) + sp.toeF * Math.sign(w.y) + (D && D.toe ? D.toe[k] : 0);
      lim = Math.min(lim, d * (th - off) + KF * w.aPk);
    }
    // the yaw-rate guard
    const ex = d * c.r - SAS.yawK * latAccMax(c) / u;
    if (ex > 0) lim -= SAS.yawCut * ex * sp.wb / u;
    // (and the full lock again as the car slows to walking pace)
    return U.lerp(sp.lockF, U.clamp(lim, 0, sp.lockF), U.smooth((u - 4) / 4));
  }
  // the rack angle the assist asks for, input in (-1 to 1) from keys, pad, mouse or touch
  function steerAssisted(c, inp) {
    const sp = c.spec, W = c.wheels, a = c.assist, u = c.u;
    const d = inp < 0 ? -1 : 1;
    let x = inp, self = 0;
    if (u > 4) {
      const th = Math.atan2(c.v - c.r * c.lr, Math.max(Math.abs(u), 2.5)); // the rear axle's travel
      self = U.clamp(th - SAS.selfDamp * c.r * sp.wb / u, -SAS.selfMax, SAS.selfMax) * SAS.self * U.smooth((u - 4) / 6);
      // slide catch: the rear out past its peak, the steering still into the turn
      if (inp !== 0 && (!c.ctl.analog || a.stability) && d * th < 0) {
        const pkR = ((W[2].aPk || sp.alphaPk) + (W[3].aPk || sp.alphaPk)) / 2;
        x *= 1 - U.smooth((Math.abs(th) / pkR - SAS.catch0) / (SAS.catch1 - SAS.catch0));
      }
    }
    const ax = Math.abs(x), keep = a.stability ? Math.max(1 - ax, SAS.stabSelf * a.stability) : 1 - ax;
    return U.clamp((x !== 0 ? x * steerLimit(c, d) : 0) + keep * self, -sp.lockF, sp.lockF);
  }

  // ---------- ABS and traction control: levels on one scale for every car ----------
  // Each level is a share of the tyre's own peak slip at its load (w.kPk, w.aPk from the tyre model), so a level
  // means the same on every car, compound and load. 0 is off. (The idea of one universal scale is LibreCorsa's,
  // tc-levels and abs-levels; the shares here are ours, set so the old settings carry on exactly: ABS on was
  // level 7, 0.92 of the peak braking slip at the fronts; TC 1 was level 6, the rears' combined slip at its peak,
  // and TC 2 level 8, 0.85 of it.)
  //  - ABS, per wheel: the brake pressure eases off over absBand (a share of the target) below the target braking
  //    slip, and falls fast past it, as before. The rears are held to absRear of the fronts' share (a locked rear
  //    spins the car; 0.72 of the peak until 2026-12-13 left much of their braking unused), and the fronts give up
  //    braking slip in slow corners to keep steering (s:lowAbs). On a wet track the share counts the cornering slip
  //    too (combined slip: the tyre's grip budget is one circle, and in the wet there is little to spare) and the
  //    pressure comes back at absWet of its dry rate.
  //  - TC: the engine torque is trimmed while the rears' combined slip (wheelspin and slide together) passes the
  //    level's share, or while the rear steps out on the throttle (body slip past a level's tcBeta against the
  //    yaw). It never cuts below tcFloor of the torque: a dead throttle out of a slide (it went to zero when the
  //    rear stepped out until 2026-12-13) is worse than a little drive. The floor is 5 per cent: with 15, full
  //    throttle at full lock in second gear (E:/f1/env/keypad.js at 50 to 90 km/h) still spun the car, where the
  //    old cut to zero held it at 8 degrees; 5 holds it at 2 to 7. On a wet track the torque comes back at
  //    tcWet of its dry rate and the share is tcWetK lower when flooded.
  const AIDS = {
    absShare: [0, 1.5, 1.3, 1.15, 1.05, 1.0, 0.96, 0.92, 0.88, 0.84, 0.8],
    tcShare: [0, 2.0, 1.6, 1.35, 1.2, 1.1, 1.0, 0.93, 0.85, 0.78, 0.7],
    absRear: 0.9, absBand: 0.163, absFloor: 0.12, absDrop: 45, absBack: 12, absWet: 0.5,
    tcFloor: 0.05, tcCut: 12, tcBack: 5, tcWet: 0.33, tcWetK: 0.1, tcBeta6: 0.08, tcBetaStep: 0.015,
  };
  const ABS_ON = 7, TC_OLD = [0, 6, 8], AID_MAX = 10;
  // the levels from an assist object, old saves included (abs true or false, tc 0, 1 or 2): absL and tcL, with the
  // old fields kept in step for anything that reads them (abs on or off, tc 0 off)
  function aidLevels(a) {
    if (a.absL == null) a.absL = a.abs === true ? ABS_ON : typeof a.abs === 'number' ? U.clamp(Math.round(a.abs), 0, AID_MAX) : 0;
    if (a.tcL == null) a.tcL = a.tc === true ? TC_OLD[1] : typeof a.tc === 'number' ? (TC_OLD[a.tc] != null ? TC_OLD[a.tc] : U.clamp(Math.round(a.tc), 0, AID_MAX)) : 0;
    a.abs = a.absL > 0; a.tc = a.tcL;
    return a;
  }
  // one wheel's ABS (sx: braking slip over its peak, sy: cornering slip over its peak). With ABS off the pressure
  // share is still worked out at level 7 for the brake-by-wire's regeneration on the rears, as before.
  function absWheel(c, w, sx, sy, brake, lowK, dt) {
    if (!(brake > 0.05)) { w.bmod = Math.min(1, w.bmod + 7 * dt); return; }
    const sp = c.spec, L = c.assist.absL > 0 ? Math.min(AID_MAX, c.assist.absL | 0) : ABS_ON, wet = U.clamp((c.wetness || 0) / 0.3, 0, 1);
    // (in a slow corner the fronts are turning too, so they give up braking slip to keep steering)
    let lim = AIDS.absShare[L] * (w.front ? 1 - sp.lowAbs * lowK * Math.min(1, Math.abs(sy)) : AIDS.absRear);
    if (wet > 0) lim = Math.sqrt(Math.max(0.09 * lim * lim, lim * lim - wet * sy * sy));
    const start = lim * (1 - AIDS.absBand);
    const target = U.clamp(1 - (sx - start) / (lim - start) * 0.6 - Math.max(0, sx - lim) * 3, AIDS.absFloor, 1);
    w.bmod += (target - w.bmod) * Math.min(1, (target < w.bmod ? AIDS.absDrop : AIDS.absBack * (1 - (1 - AIDS.absWet) * wet)) * dt);
  }
  // the traction control's torque share (c.tcMod), after the tyre step
  function tcUpdate(c, dt) {
    const sp = c.spec, W = c.wheels, L = Math.min(AID_MAX, c.assist.tcL | 0), wet = U.clamp((c.wetness || 0) / 0.3, 0, 1);
    if (!(L > 0)) { c.tcMod = Math.min(1, c.tcMod + AIDS.tcBack * dt); return; }
    // (the rear tyres' combined slip, wheelspin and sideways slide together: on wheelspin alone full lock and full
    // throttle at 60 to 90 km/h spun the car, the power pushing a rear already near its cornering limit past it)
    const comb = w => Math.hypot(Math.max(0, w.kappa) / (w.kPk || sp.kappaPk), (w.alpha || 0) / (w.aPk || sp.alphaPk));
    const over = Math.max(comb(W[2]), comb(W[3])) > AIDS.tcShare[L] * (1 - AIDS.tcWetK * wet);
    // (and a rear stepping out: body slip growing on the throttle)
    const stepping = Math.abs(c.beta || 0) > Math.max(0.02, AIDS.tcBeta6 - AIDS.tcBetaStep * (L - 6)) && (c.beta || 0) * (c.r || 0) < 0;
    if (over || stepping) c.tcMod = Math.max(AIDS.tcFloor, c.tcMod - AIDS.tcCut * dt);
    else c.tcMod = Math.min(1, c.tcMod + AIDS.tcBack * (1 - (1 - AIDS.tcWet) * wet) * dt);
  }

  // (s: a gear change's torque gap. A seamless-shift box overlaps the gears and cuts drive for 15 to 20 ms
  // (teams' figures as quoted in LibreCorsa's 2026 model); 45 ms until 2026-12-13)
  const SHIFT_T = 0.02;
  const MOST_DISC = 1.2; // (the rear discs' torque at most, over what the pedal asks of the rear axle)
  function shift(c, dir) {
    if (c.shiftT > 0) return;
    if (c.dm && c.dm.stuck) return; // a broken gearbox stays in the gear it has
    const g = c.gear + dir;
    if (g < 1 || g > c.spec.gears.length) return;
    if (dir < 0 && wheelRpm(c, g) > c.spec.rpmLimit + 200) return;
    const { shiftUp, shiftDown } = kitOf(c.spec);
    c.gear = g;
    c.shiftT = (dir > 0 ? shiftUp : shiftDown) * (c.dm ? c.dm.shiftK : 1);
    c.shiftDir = dir;
    if (c.onShift) c.onShift(dir);
    return true;
  }

  // tyre force for a slip state (combined, normalised slip vector), against this wheel's peak slips
  // (kPk: slip ratio, tPk: tangent of the slip angle; vx: the wheel's forward speed the slips are taken over)
  // Rubber's friction falls as it slides faster (Grosch's master curves: past its peak, a few per cent per
  // ten m/s on rough asphalt, more as the flash temperature rises), so past the peak the curve is divided by
  // 1 + SLIDE_K x the sliding speed beyond what the peak slip itself slides (vs (1 - 1 / s), m/s). At and
  // below the peak the force is the fitted curve's, which the reference tyre data already holds (its own
  // speed sensitivity is 0.0001): so a slow drift keeps 0.87 of the peak and a lock at 250 km/h about 0.75.
  // SLIDE_K 0.0025 per m/s is the post-peak value Assetto Corsa F1 tyre sets use (0.0018 to 0.0025).
  const SLIDE_K = 0.0025;
  // A tyre braked past its peak lets go: its grip falls towards what a locked tyre has, most of the way by twice the peak
  // slip, and the sooner the faster the rubber slides. So a lock snaps, and frees only at about half the pedal that
  // caused it. s: slip over the peak's, vx: m/s, wet: 0 dry to 1.
  const LOCKED = 0.7, STILL_TURNING = 0.06, LOCKED_WET = 0.6; // shares of the peak
  const LET_GO = 3, LET_GO_WET = 8, FIRST_SLIP = 8; // m/s
  function brakedPastPeak(kappa, tanA, s, vx, wet) {
    const sliding = vx * Math.sqrt(kappa * kappa + tanA * tanA), tread = vx * Math.max(0, 1 + kappa);
    const dry = LOCKED + STILL_TURNING * tread / (tread + sliding), least = dry + (LOCKED_WET - dry) * wet;
    const first = FIRST_SLIP * (1 - wet) * sliding / (sliding + 1), past = 1 - 1 / s;
    const felt = Math.sqrt(sliding * sliding + first * first) / (LET_GO + (LET_GO_WET - LET_GO) * wet);
    return least + (1 - least) * Math.exp(-felt * past * past);
  }
  function tyreForce(kappa, tanA, Dx, Dy, kPk, tPk, out, v2, vx, kit, wet) {
    const sx = kappa / kPk, sy = tanA / tPk;
    const s2 = sx * sx + sy * sy, s = Math.sqrt(s2);
    if (s < 1e-6) { out[0] = 0; out[1] = 0; out[2] = 0; return out; }
    let f = mf(s, sy * sy / s2, v2);
    if (s > 1 && kit.fallOff !== 1) f = 1 - (1 - f) * kit.fallOff;
    if (s > 1) f /= 1 + kit.slideK * vx * Math.sqrt(kappa * kappa + tanA * tanA) * (1 - 1 / s);
    // (only as far as it is braking that it slides with: a tyre sliding sideways keeps its grip)
    if (s > 1 && kappa < 0 && kit.locks) f += (brakedPastPeak(kappa, tanA, s, vx, wet) - f) * sx * sx / s2;
    out[0] = Dx * f * sx / s;
    out[1] = -Dy * f * sy / s;
    out[2] = s;
    return out;
  }
  const TF = [0, 0, 0], TF2 = [0, 0, 0];
  // (the suspension's per-corner work arrays, reused every step)
  const DZB = new Float64Array(4), VB = new Float64Array(4), RDOT = new Float64Array(4), KS = new Float64Array(4), CDM = new Float64Array(4), KT = new Float64Array(4), CT = new Float64Array(4),
    LINK = new Float64Array(4), OFF = new Uint8Array(4), COMP = new Float64Array(4), CB = new Float64Array(4), CR = new Float64Array(4),
    BRG = new Float64Array(4), BRK = new Float64Array(4);
  // a rubber (bump rubber or packer) x past its touch (x > 0): k x^2 / (x + soft), the rate rising further by the
  // travel over prog (1 + x / prog: twice the rate prog in), and its slope against x
  function rubF(x, k, soft, prog) { return k * x * x / (x + soft) * (1 + x / prog); }
  function rubS(x, k, soft, prog) { const d = x + soft; return k * x * (x + 2 * soft) / (d * d) * (1 + x / prog) + k * x * x / d / prog; }
  // a two-stage damper at v (m/s, compression positive): rate cb in bump and cr in rebound up to knee, hi times
  // those past it, and nothing more past 3 m/s (the old limit); its force and its slope against v
  function dampF(v, cb, cr, hi, knee) {
    const c = v >= 0 ? cb : cr, a = Math.min(3, v >= 0 ? v : -v), f = a <= knee ? c * a : c * (knee + hi * (a - knee));
    return v >= 0 ? f : -f;
  }
  function dampS(v, cb, cr, hi, knee) { const a = v >= 0 ? v : -v, c = v >= 0 ? cb : cr; return a <= knee ? c : a <= 3 ? c * hi : 0; }

  // The chassis and aero values the step reads, copied out of the car's spec into a fixed array (c.chq) every eighth
  // of a second and at settle(). A spec holds 140 fields, so V8 keeps it as a dictionary and every sp.field read is
  // a hash lookup; the hub solve and the ride-height map read about 90 of them a step, which cost 15 per cent of
  // Car.step until 2026-12-13. A change in the F7 panel or the setup reaches the car within 1/8 s.
  // Per axle (front at 0, rear at QA): spring, damper, tyre damping, bump rubber gap and rate, tyre rate, its gain
  // per psi and its pressure, rebound ratio, hub mass, heave spring, bar, high-speed damper share, packer rate and
  // gap, roll centre over track. Then the scalars.
  const QA = 16, Q_KAD = 32, Q_SOFT = 33, Q_PROG = 34, Q_KNEE = 35, Q_LAGF = 36, Q_LAGR = 37, Q_HF = 38, Q_HR = 39, Q_SF = 40, Q_SR = 41,
    Q_PKF = 42, Q_PKR = 43, Q_BF = 44, Q_BR = 45, Q_BMAX = 46, Q_CDK = 47, Q_XT = 48, Q_XCL = 49, Q_XCD = 50, Q_N = 51;
  function chassisConsts(c) {
    const sp = c.spec, Q = c.chq;
    for (let a = 0; a < 2; a++) {
      const o = a * QA, f = a === 0;
      Q[o] = f ? sp.kF : sp.kR; Q[o + 1] = f ? sp.cF : sp.cR; Q[o + 2] = f ? sp.cTF : sp.cTR;
      Q[o + 3] = f ? sp.brGapF : sp.brGapR; Q[o + 4] = f ? sp.brKF : sp.brKR; Q[o + 5] = f ? sp.kTF : sp.kTR;
      Q[o + 6] = f ? sp.kTPF : sp.kTPR; Q[o + 7] = f ? sp.pTF : sp.pTR; Q[o + 8] = f ? sp.dRebF : sp.dRebR;
      Q[o + 9] = f ? sp.mHubF : sp.mHubR; Q[o + 10] = (f ? sp.kHF : sp.kHR) || 0; Q[o + 11] = f ? sp.arbF : sp.arbR;
      Q[o + 12] = f ? sp.dHiF : sp.dHiR; Q[o + 13] = f ? sp.pkKF : sp.pkKR; Q[o + 14] = f ? sp.pkGapF : sp.pkGapR;
      Q[o + 15] = f ? (sp.rcF || 0) / sp.trackF : (sp.rcR || 0) / sp.trackR;
    }
    Q[Q_KAD] = (sp.antiDive || 0) * sp.cgH / (sp.wb * Math.max(0.3, sp.brakeBias));
    Q[Q_SOFT] = sp.rubSoft; Q[Q_PROG] = sp.rubProg; Q[Q_KNEE] = sp.dKnee;
    Q[Q_LAGF] = sp.aeroLagF; Q[Q_LAGR] = sp.aeroLagR; Q[Q_HF] = sp.aeroHF; Q[Q_HR] = sp.aeroHR; Q[Q_SF] = sp.aeroSF; Q[Q_SR] = sp.aeroSR;
    Q[Q_PKF] = sp.aeroPkF; Q[Q_PKR] = sp.aeroPkR; Q[Q_BF] = sp.aeroBF; Q[Q_BR] = sp.aeroBR; Q[Q_BMAX] = sp.aeroBMax; Q[Q_CDK] = sp.aeroCdK;
    Q[Q_XT] = sp.xModeT; Q[Q_XCL] = sp.xModeCl; Q[Q_XCD] = sp.xModeCd;
    c.chqN = 30;
  }

  // The suspension and the hubs for one step (see step(): the hub solve), its own function so the step's optimiser
  // keeps its budget for the rest. Leaves each wheel's Fz (tyre load), Fs (push on the body), comp and hub state.
  function hubs(c, sp, W, D, dt, uT, aRoad) {
    const Q = c.chq;
    const rcKF = c.FyAx ? c.FyAx[0] * Q[15] : 0, rcKR = c.FyAx ? c.FyAx[1] * Q[QA + 15] : 0, kAD = Q[Q_KAD];
    // (the road the tyre feels, over distance; at a standstill a slow settle in time, so a car put down somewhere new finds the road)
    const fRoad = Math.min(1, Math.max(Math.abs(uT) * dt / ROAD_ENV, dt / 0.05));
    for (let k = 0; k < 4; k++) {
      const w = W[k], front = k < 2, o = front ? 0 : QA;
      DZB[k] = c.zh + c.pitch * w.x - c.roll * w.y + (front ? w.jack : 0);
      VB[k] = c.zhv + c.pitchv * w.x - c.rollv * w.y;
      // the tyre's own enveloping rounds off sharp inputs (kerb edges)
      const r0 = w.roadF;
      w.roadF = r0 + (w.road - r0) * fRoad;
      RDOT[k] = (w.roadF - r0) / dt;
      KS[k] = Q[o]; CDM[k] = Q[o + 1]; CT[k] = Q[o + 2];
      BRG[k] = w.s0 + Q[o + 3]; BRK[k] = Q[o + 4];
      KT[k] = Q[o + 5] + Q[o + 6] * (w.press - Q[o + 7]);
      if (KT[k] < 5e4) KT[k] = 5e4; // (a guard against a tuned-down rate going soft or negative)
      // (the links' share of the axle's side force, through its roll centre: the outside wheel is loaded and the
      // inside one lifted at once, outside the springs; the body rolls only on what is left, cgH less the roll centre)
      LINK[k] = -(front ? rcKF : rcKR) * (w.y > 0 ? 1 : -1);
      if (front && w.Fx < 0) LINK[k] -= kAD * w.Fx; // (anti-dive: the brake's reaction through the front links)
      OFF[k] = 0;
      if (D) {
        const bent = D.p[F1.Damage.CORNER[k]];
        KS[k] *= 1 - 0.45 * bent; CDM[k] *= 1 - 0.5 * bent;
        // a deflated tyre's carcass is a soft spring: the corner settles a few centimetres lower, more so under downforce
        if (D.puncture[k]) { KT[k] = FLAT_KT; CDM[k] *= 0.6; }
        // (with the wheel gone the hub is gone with it: the corner's springs act on nothing, and the corner rests on
        // its upright once it is low enough, below)
        if (D.wheelOff[k]) { OFF[k] = 1; w.zu = w.roadF; w.vu = RDOT[k]; }
      }
      { const reb = Q[o + 8]; CB[k] = 2 * CDM[k] / (1 + reb); CR[k] = CB[k] * reb; }
      COMP[k] = w.s0 - DZB[k] + w.zu;
    }
    const h = dt, soft = Q[Q_SOFT], prog = Q[Q_PROG], knee = Q[Q_KNEE];
    for (let i = 0; i < 4; i += 2) {
      const j = i + 1, wi = W[i], wj = W[j];
      const o = i ? QA : 0, mu = Q[o + 9], kH = Q[o + 10], arbK = Q[o + 11], gm = mu * (GRAV + aRoad);
      const hi = Q[o + 12], pkK = Q[o + 13], pkG = (wi.s0 + wj.s0) / 2 + Q[o + 14];
      // the forces now, and their slopes against each hub's height (K) and speed (C)
      const ci = COMP[i], cj = COMP[j], hv = kH * (ci + cj) / 2, ar = arbK * (ci - cj);
      const xp = (ci + cj) / 2 - pkG, xi = ci - BRG[i], xj = cj - BRG[j], vi = wi.vu - VB[i], vj = wj.vu - VB[j];
      const pk = xp > 0 ? rubF(xp, pkK, soft, prog) : 0, pkS = xp > 0 ? rubS(xp, pkK, soft, prog) : 0;
      const bri = xi > 0 ? rubF(xi, BRK[i], soft, prog) : 0, brSi = xi > 0 ? rubS(xi, BRK[i], soft, prog) : 0;
      const brj = xj > 0 ? rubF(xj, BRK[j], soft, prog) : 0, brSj = xj > 0 ? rubS(xj, BRK[j], soft, prog) : 0;
      const dmi = dampF(vi, CB[i], CR[i], hi, knee), dSi = dampS(vi, CB[i], CR[i], hi, knee);
      const dmj = dampF(vj, CB[j], CR[j], hi, knee), dSj = dampS(vj, CB[j], CR[j], hi, knee);
      const di = wi.d0 + wi.roadF - wi.zu, dj = wj.d0 + wj.roadF - wj.zu, oni = di > 0 && !OFF[i], onj = dj > 0 && !OFF[j];
      const Fi = KS[i] * ci + dmi + ar + hv + pk + bri + LINK[i];
      const Fj = KS[j] * cj + dmj - ar + hv + pk + brj + LINK[j];
      const Ti = oni ? Math.max(0, KT[i] * di + CT[i] * (RDOT[i] - wi.vu)) : 0, Tj = onj ? Math.max(0, KT[j] * dj + CT[j] * (RDOT[j] - wj.vu)) : 0;
      const Ci = (oni ? CT[i] : 0) + dSi, Cj = (onj ? CT[j] : 0) + dSj;
      const kX = kH / 2 + pkS / 2;
      // (mu + h C + h^2 K) v' = mu v + h F0 + h C v for each hub, the two coupled by the bar, the heave spring and the packers
      let A11 = mu + h * Ci + h * h * ((oni ? KT[i] : 0) + KS[i] + arbK + kX + brSi), A22 = mu + h * Cj + h * h * ((onj ? KT[j] : 0) + KS[j] + arbK + kX + brSj);
      let A12 = h * h * (kX - arbK), A21 = A12;
      let b1 = (mu + h * Ci) * wi.vu + h * (Ti - Fi - gm), b2 = (mu + h * Cj) * wj.vu + h * (Tj - Fj - gm);
      if (OFF[i]) { A11 = 1; A12 = 0; b1 = wi.vu; }
      if (OFF[j]) { A22 = 1; A21 = 0; b2 = wj.vu; }
      const det = A11 * A22 - A12 * A21, v1 = (b1 * A22 - A12 * b2) / det, v2 = (A11 * b2 - A21 * b1) / det;
      // (the forces at the new place from the same slopes the solve used: what it assumed, without working them out again)
      const dzi = OFF[i] ? 0 : h * v1, dzj = OFF[j] ? 0 : h * v2, dvi = v1 - wi.vu, dvj = v2 - wj.vu;
      wi.vu = v1; wj.vu = v2; wi.zu += dzi; wj.zu += dzj;
      COMP[i] = wi.s0 - DZB[i] + wi.zu; COMP[j] = wj.s0 - DZB[j] + wj.zu;
      // the suspension's push on the body (the rubbers never pull: they only ever leave the road)
      const pk2 = Math.max(0, pk + pkS * (dzi + dzj) / 2), bri2 = Math.max(0, bri + brSi * dzi), brj2 = Math.max(0, brj + brSj * dzj);
      const kc = kH / 2 - arbK;
      wi.Fs = OFF[i] ? 0 : Fi - pk - bri + (KS[i] + arbK + kH / 2) * dzi + kc * dzj + dSi * dvi + pk2 + bri2;
      wj.Fs = OFF[j] ? 0 : Fj - pk - brj + (KS[j] + arbK + kH / 2) * dzj + kc * dzi + dSj * dvj + pk2 + brj2;
      wi.pack = pk2 + bri2; wj.pack = pk2 + brj2;
      const di2 = wi.d0 + wi.roadF - wi.zu, dj2 = wj.d0 + wj.roadF - wj.zu;
      wi.Fz = OFF[i] || di2 <= 0 ? 0 : Math.max(0, KT[i] * di2 + CT[i] * (RDOT[i] - v1));
      wj.Fz = OFF[j] || dj2 <= 0 ? 0 : Math.max(0, KT[j] * dj2 + CT[j] * (RDOT[j] - v2));
    }
    for (let k = 0; k < 4; k++) {
      const w = W[k];
      w.comp = COMP[k];
      // with the wheel gone the corner sinks until the upright and the floor's edge reach the road,
      // which then carry that corner (and drag along it, below)
      w.Fst = 0;
      if (OFF[k]) { const pen = COMP[k] - w.s0 - STUB_DROP; if (pen > 0) w.Fst = Math.max(0, STUB_K * pen + STUB_C * U.clamp(RDOT[k] - VB[k], -3, 3)); }
      w.zw = w.zu; // (the hub's height against the road plane, for the renderer)
    }
  }

  // One physics step.
  // ---------- an imported circuit's own ground (js/acmesh.js) ----------
  // The plane the car stands on, c.mp: its height z at (x, y) and its slopes gx, gy in the world. Each wheel
  // finds the driving mesh under it (heights MH, surfaces MS); the plane through the four is followed over
  // FOLLOW metres of road, and what is quicker than that, a kerb or a bump, each wheel feels for itself.
  const MX = new Float64Array(4), MY = new Float64Array(4), MZ = new Float64Array(4), MH = new Float64Array(4), MS = new Int8Array(4), MU = {};
  function meshPlane(c, tr, dt) {
    const ch = Math.cos(c.h), sh = Math.sin(c.h), W = c.wheels, AM = F1.ACMesh;
    let P = c.mp, T = null;
    // (the lap's own tables: where a car is put down, and over a hole in the driving surface)
    const table = () => T || (T = Tracks.roadUnder(tr, c.x, c.y, c.loc.i, MU) || Object.assign(MU, { z: Tracks.surfZ(tr, c.loc.i, c.loc.d), dz: 0, bank: 0, tx: tr.tx[c.loc.i], ty: tr.ty[c.loc.i] }));
    const fresh = !P || Math.abs(c.x - P.x) > 4 || Math.abs(c.y - P.y) > 4 || !(P.z === P.z);
    if (fresh) {
      const o = table(); if (!P) P = c.mp = { x: 0, y: 0, z: 0, gx: 0, gy: 0 };
      P.z = o.z; P.gx = o.dz * o.tx - o.bank * o.ty; P.gy = o.dz * o.ty + o.bank * o.tx;
    } else P.z += P.gx * (c.x - P.x) + P.gy * (c.y - P.y);
    P.x = c.x; P.y = c.y;
    for (let k = 0; k < 4; k++) { const w = W[k], dx = ch * w.x - sh * w.y, dy = sh * w.x + ch * w.y; MX[k] = c.x + dx; MY[k] = c.y + dy; MZ[k] = P.z + P.gx * dx + P.gy * dy; }
    AM.under(tr.mesh, MZ, MX, MY, MH, MS);
    for (let k = 0; k < 4; k++) if (MS[k] < 0) {
      const o = table(), dx = MX[k] - c.x, dy = MY[k] - c.y, h = o.z + o.dz * (dx * o.tx + dy * o.ty) + o.bank * (dy * o.tx - dx * o.ty);
      MH[k] = Math.abs(h - MZ[k]) < 0.6 ? h : MZ[k];
    }
    const a = W[0], b = W[1], d = W[2], e = W[3], lx = a.x + b.x - d.x - e.x, ly = b.y + e.y - a.y - d.y;
    const gl = U.clamp((MH[0] + MH[1] - MH[2] - MH[3]) / lx, -0.6, 0.6), gr = U.clamp((MH[1] + MH[3] - MH[0] - MH[2]) / ly, -0.6, 0.6);
    const zc = (MH[0] + MH[1] + MH[2] + MH[3] - gl * (a.x + b.x + d.x + e.x) - gr * (a.y + b.y + d.y + e.y)) / 4;
    const f = fresh ? 1 : 1 - Math.exp(-c.speed * dt / AM.FOLLOW);
    P.z += (zc - P.z) * f; P.gx += (ch * gl - sh * gr - P.gx) * f; P.gy += (sh * gl + ch * gr - P.gy) * f;
    return P;
  }
  // the mesh's surface as the game knows it: asphalt past the road's edge is run-off, all of it in the lane is the pit lane's
  function meshSurf(c, tr, i, d, s) {
    if (s !== SURF.ASPHALT && s !== SURF.TARMAC) return s;
    if (c.inPit) return SURF.PIT;
    if (tr.edge) return Math.max(-d - tr.edge[0][i], d - tr.edge[1][i]) <= (s === SURF.ASPHALT ? 0.3 : -0.3) ? SURF.ASPHALT : SURF.TARMAC;
    return Math.abs(d) <= tr.hwA[i] + (s === SURF.ASPHALT ? 1.2 : -0.3) ? SURF.ASPHALT : SURF.TARMAC;
  }
  // Track limits, a tyre's own part: is the whole of it past the outer edge of the white line? (The rules' measure: a car is
  // off when no part of it touches the track, and the lines are track, the kerbs are not.) The wheel is a metres along the lap
  // from sample i and d across it, half its width h; the line is read where the wheel is, with the road's bend between the two.
  // On our own circuits the line is painted 5 cm inside the road's edge (js/render3d.js), on an imported one where its maker put
  // it (js/acedge.js), each side for itself: there the lane at the pit's mouths is no way off the track either.
  // ---------- how a car is built ----------
  // What a class of car has that is no number of one car's spec: its engine's manners, its gearbox, discs, front end and
  // tyres' build, and which systems there are at all. KIT is the 2026 F1 car's, whose values are what they always were
  // (the F7 panel's global values are these); the other cars' are in js/car-classes.js. A car names its class in
  // spec.car; one that names none is the 2026 car.
  //  hybrid: a motor on the rear axle and its battery; motor: its power as a share of the 2026 car's. byWire: the rear
  //  brakes give way to the motor's and the engine's drag ('full': and make up for the engine's inertia).
  //  flaps: wings that open on the straights, 'zones' for every car or 'drs' for one close behind another; flapShift: the
  //  share of the downforce that goes from front to rear with them. dirty: how much of the wake's loss of downforce it takes.
  //  launchRpm: how far over idle the clutch slips at full throttle. lowRpm: the least the engine turns under load.
  //  downBrake, downDrive: how far under the change up the automatic goes down, on the brakes and off them.
  //  fallOff: what a sliding tyre loses past its peak, against the F1 tyre's (0: nothing, it slides at full grip).
  //  locks: a tyre braked past its peak lets go (brakedPastPeak).
  //  keyBrake: the pedal a held brake key gives without ABS, by speed. keyEases: and less
  //  as a tyre nears its peak (keyEase). brakeCurve: a trigger's travel to this power is the pedal.
  //  rimTurn: the steering wheel's degrees lock to lock for keys and pads (none: the setting's, SIN.rot).
  //  pRefF, pRefR: cold psi the tyres' flexing heat is quoted at. heat: that and the sliding heat, against the F1 tyres'.
  //  tyres: the class's own dry compounds by the usual letters. startT, freshT: C, its tyres at the start of a session and
  //  as they come on at a stop. aids: the least level of ABS (absL) and traction control (tcL) it runs with, as they are
  //  built into the car. box: its body in contact, half its length and width and how far its middle is ahead of the centre
  //  of mass, m. fuelLap: kg a lap.
  //  plan: for the drivers and their speed plans. mass: what their marks are for, kg. slow: how hard they count on slowing
  //  when they look ahead, m/s^2. launch: rpm the engine is held at off the line. load: what a newton of downforce is worth
  //  to them against the 2026 car's. lift: slowing off the throttle, m/s^2 and that per (m/s)^2. tyreT, brakeT: C, for the
  //  measurements in js/ggv.js.
  const KIT = {
    hybrid: true, motor: 1, byWire: true, flaps: 'zones', flapShift: 0.03, dirty: 1,
    engine: E2, launchRpm: 5200, lowRpm: 3000, shiftUp: SHIFT_T, shiftDown: SHIFT_T, downBrake: 550, downDrive: 2250,
    disc: { T: BRAKE2_T, E: BRAKE2_E }, brakeToTyre: 0.0012, keyBrake: KEY_BRAKE, keyEases: false, brakeCurve: 1,
    caster: 9.5, kpi: 17, trail: 0.02, acker: -0.15, comply: 0.05 / 57.29578 / 1000, rimTurn: 0,
    slideK: SLIDE_K, fallOff: 1, locks: false, halfTyreF: 0.1525, halfTyreR: 0.2025, // (m, half their widths)
    pRefF: SPEC.pColdF, pRefR: SPEC.pColdR, heat: 1,
    tyres: null, startT: 78, freshT: 90, aids: null, box: { half: 2.8, wide: 1.0, ahead: 0.25 }, fuelLap: 1.6,
    plan: { mass: 820, slow: 24, launch: 9000, load: 1, lift: [2, 0.001], tyreT: 98, brakeT: 550 },
  };
  const CLASSES = {}; // by id: { id, name, spec, kit }
  const ALL_COMPOUNDS = Object.assign({}, COMPOUNDS); // every class's, by a name of its own (js/simworker.js sends that)
  function kitOf(sp) { return sp.car ? CLASSES[sp.car].kit : KIT; }
  // spec: what differs from the 2026 car's, kit: from its kit
  function addClass(id, name, spec, kit) {
    const own = Object.assign({}, KIT, kit);
    own.engine = Object.assign({}, KIT.engine, kit.engine);
    own.plan = Object.assign({}, KIT.plan, kit.plan);
    CLASSES[id] = { id, name, spec: Object.assign({}, SPEC, spec, { car: id }), kit: own };
    for (const k in own.tyres) ALL_COMPOUNDS[id + '.' + k] = own.tyres[k];
  }
  // (the brake key: 98 per cent of the pedal that locks a front, tools/brakewindow.js)
  addClass('free', 'Freer', FREER, {
    byWire: 'full', locks: true, brakeCurve: 1.4, keyEases: true,
    keyBrake: [[25, 0.42], [70, 0.475], [100, 0.51], [120, 0.543], [160, 0.62], [200, 0.71], [250, 0.843], [300, 0.98]],
  });
  PHYSICS.free = CLASSES.free.spec;
  // which of the tables measured for the drivers a car goes by (js/ggv.js)
  const paceKey = sp => sp.car || sp.phys;
  // a class whose cars leave the factory with ABS or traction control never runs with less
  function fitted(aids, a) {
    if (!aids) return a;
    a.absL = Math.max(a.absL, aids.absL || 0);
    a.tcL = Math.max(a.tcL, aids.tcL || 0);
    a.abs = a.absL > 0;
    a.tc = a.tcL;
    return a;
  }
  // the car a race asks for: a class by its id, or the 2026 car with the physics model chosen
  function baseSpec(cfg) {
    if (!cfg.car) return specOf(cfg.phys);
    if (!CLASSES[cfg.car]) throw new Error('no such car: ' + cfg.car);
    return CLASSES[cfg.car].spec;
  }
  function compoundOf(sp, id) {
    const { tyres } = kitOf(sp);
    return (tyres && tyres[id]) || COMPOUNDS[id];
  }
  function overLine(tr, i, a, d, h) {
    const N = tr.N, k = tr.kap[i], q = Math.max(0.3, 1 - k * d), f = a / (q * tr.ds), n = Math.floor(f), t = f - n, j = ((i + n) % N + N) % N, m = j + 1 < N ? j + 1 : 0, E = tr.edge;
    d -= k * a * a / (2 * q);
    if (!E) return Math.abs(d) - h > tr.hwA[j] + (tr.hwA[m] - tr.hwA[j]) * t - 0.05;
    const sd = d - E[1][i] > -d - E[0][i] ? 1 : 0, e = E[sd], v = sd ? d : -d;
    if (v - h <= e[j] + (e[m] - e[j]) * t + (tr.slack ? tr.slack[sd][j] : 0)) return false; // (slack: where no paint could be read)
    const po = tr.pit.off[i]; return !(Math.abs(d - po) < tr.pit.lane / 2);
  }

  function step(c, tr, dt) {
    const sp = c.spec, a = c.assist, ctl = c.ctl;
    const m = sp.mass + c.fuel;
    if (c.loc.i < 0) Tracks.locate(tr, c.x, c.y, -1, c.loc);
    const ch = Math.cos(c.h), sh = Math.sin(c.h);
    // body-frame velocity
    c.u = c.vx * ch + c.vy * sh;
    c.v = -c.vx * sh + c.vy * ch;
    const speed = c.speed = Math.hypot(c.vx, c.vy);
    const W = c.wheels, kit = kitOf(sp), { engine } = kit;
    const lowK = U.clamp((sp.lowV1 - speed) / (sp.lowV1 - sp.lowV0), 0, 1); // 1 in 1st and 2nd gear corners, 0 at speed

    // --- steering ---
    let target;
    if (ctl.steerDirect != null) target = U.clamp(ctl.steerDirect, -sp.lockF, sp.lockF);
    // keys, pad, mouse and touch through the steering assist; with steering assist and stability both off they reach
    // the full lock at any speed, as a wheel does (owner, 2026-12-02)
    else target = a.steerAssist || a.stability ? steerAssisted(c, ctl.steer) : ctl.steer * sp.lockF;
    // (the low speed factor is the quicker turn-in of a human on keys, pad or touch; direct steering already has it)
    const quick = ctl.steerDirect != null ? 1.6 : U.lerp(sp.steerRateLow, 1, U.clamp((speed - sp.lowV0) / (sp.lowV1 - sp.lowV0), 0, 1));
    let rate = (Math.abs(target) < Math.abs(c.steer) ? 3.2 : 2.2) * quick * (sp.steerRateMul || 1);
    // (keys, pad, mouse and touch: the rack's own rate, a driver's hands at the rim through the steering ratio)
    if (ctl.steerDirect == null) rate = Math.min(rate, SIN.rimRate / 57.29578 / steerRatio(c));
    c.steer = U.approach(c.steer, target, rate * dt);

    // --- gearbox ---
    if (c.shiftT > 0) c.shiftT -= dt;
    let throttle = ctl.throttle, brake = ctl.brake;
    const reversing = c.gear < 0;
    if (a.autoGear && !reversing) {
      const r = wheelRpm(c, c.gear);
      // (and when the car has stopped gaining speed past the engine's peak, as at its top speed in a
      // gear without the straight-line aero mode: the revs settled just under the shift point and
      // the car sat in 7th at 285 km/h, never reaching 8th)
      const plateau = r > sp.rpmPeak && Math.abs(c.ax) < 0.4 && c.gear < sp.gears.length && wheelRpm(c, c.gear + 1) > sp.rpmPeak * 0.8;
      c.upHold = Math.max(0, (c.upHold || 0) - dt);
      if ((r > sp.rpmShift || plateau) && c.gear < sp.gears.length && throttle > 0.1) { if (shift(c, 1)) c.upHold = 0.8; }
      else if (c.gear > 1) {
        const down = wheelRpm(c, c.gear - 1);
        const thr = sp.rpmShift - (brake > 0.1 ? kit.downBrake : kit.downDrive);
        // On the throttle it only goes down when the engine is labouring, and never just after going
        // up: with the rears spinning (traction control off) the revs rose to the shift point, the
        // wheels bit in the next gear, the revs fell and it went straight back down, ten times over
        // between 1st and 2nd on a full-throttle start
        const lug = throttle > 0.5 ? r < sp.rpmPeak * 0.5 && c.upHold <= 0 : r < sp.rpmPeak * 0.83;
        if (down < thr && lug) shift(c, -1);
      }
    }
    if (!reversing && speed < 0.6 && brake > 0.5 && throttle < 0.1) {
      c.revT += dt;
      if (c.revT > 0.45) { c.gear = -1; c.revT = 0; }
    } else if (reversing && speed < 0.6 && throttle > 0.3) {
      c.gear = 1;
    } else if (!(brake > 0.5)) c.revT = 0;
    if (c.gear < 0) { const t = throttle; throttle = brake; brake = t; }
    if (c.limiter && c.u > c.limitSpeed - 0.5) throttle = Math.min(throttle, Math.max(0, (c.limitSpeed - c.u) * 0.4));
    if (c.limiter && c.u > c.limitSpeed + 1) brake = Math.max(brake, 0.3);

    // --- road plane under the car ---
    const i0 = c.loc.i;
    const tx = tr.tx[i0], ty = tr.ty[i0], nx = tr.nx[i0], ny = tr.ny[i0];
    // (in an imported circuit's pit lane where the lap's tables do not reach: level asphalt at the lane's own height)
    const lane = c.inPit && tr.pit.farI && tr.pit.farI[i0];
    // (an imported circuit with its driving meshes: the car stands on those, js/acmesh.js, wherever on the lap it is)
    const mp = tr.mesh ? meshPlane(c, tr, dt) : null;
    const far = !mp && lane ? Tracks.laneAt(tr, c.x, c.y, i0) : null;
    const grade = mp ? mp.gx * tx + mp.gy * ty : far ? 0 : tr.dz[i0], bank = mp ? mp.gx * nx + mp.gy * ny : far ? 0 : tr.bank[i0];
    const uT = c.vx * tx + c.vy * ty; // speed along the track

    // --- aero (ground effect on ride height, active aero mode, dirty air) ---
    const q = 0.5 * RHO * speed * speed;
    if (--c.chqN < 0) chassisConsts(c);
    const Q = c.chq;
    // the active aero: how far open the flaps are, 0 (cornering) to 1 (straight-line), moving at their own pace
    const xOpen = kit.flaps && c.aeroX && c.wingDmg < 0.5 && brake < 0.05 && throttle > 0.2; // (a lift: under a fifth of the pedal)
    const xm = c.xm = xOpen ? Math.min(1, c.xm + dt / Q[Q_XT]) : Math.max(0, c.xm - dt / Q[Q_XT]);
    // the heights the air is answering, each axle's a little behind the car's (the lags, at SPEC_CLASSIC)
    c.ahF += (c.rhF - c.ahF) * Math.min(1, dt / Q[Q_LAGF]);
    c.ahR += (c.rhR - c.ahR) * Math.min(1, dt / Q[Q_LAGR]);
    const ge = c.aeroG = Math.max(0.3, 1 + floorGain(c.ahF, Q[Q_HF], Q[Q_SF], Q[Q_PKF]) + floorGain(c.ahR, Q[Q_HR], Q[Q_SR], Q[Q_PKR]));
    const ClA = sp.ClA * (1 - xm * (1 - Q[Q_XCL])) * ge * (1 + sp.lowDown * lowK);
    const down = ClA * q;
    const dirty = 1 - c.dfMul; // wake from a car ahead costs the front more than the rear
    const mV0 = sp.migV0 || MIG_V0, mV1 = sp.migV1 || MIG_V1, mig = (sp.aeroMig || 0) * (1 - U.smooth(U.clamp((speed - mV0) / (mV1 - mV0), 0, 1)));
    // (the balance: forward as the front comes down or the rear goes up, held within aeroBMax by a soft limit)
    const bm = Q[Q_BMAX], bx = Q[Q_BF] * (Q[Q_HF] - c.ahF) + Q[Q_BR] * (c.ahR - Q[Q_HR]);
    let balF = sp.aeroBal + mig + bm * Math.tanh(bx / bm);
    const balR0 = 1 - balF;
    balF = balF * (1 - c.wingDmg * 0.45) - kit.flapShift * xm;
    const D = c.dm; // full damage model (js/damage.js), when it is on
    const wingK = D ? 0 : c.wingDmg;
    const downF = down * balF * (1 - dirty * 1.5) * (1 - wingK * 0.4) * (D ? D.kDownF : 1), downR = down * Math.min(1 - balF, balR0 + kit.flapShift * xm) * (1 - dirty * 0.55) * (D ? D.kDownR : 1);
    const drag = sp.CdA * (1 - xm * (1 - Q[Q_XCD])) * (1 + Q[Q_CDK] * (ge - 1)) * (1 + wingK * 0.07) * c.dragMul * q * (D ? D.kDrag : 1);
    // a bent corner moves its wheel: the hub stands where the damaged structure has put it
    // (js/damage.js D.hub, x forward and y right in metres; all zero on a car that has not been hit)
    if (D && D.hub) for (let k = 0; k < 4; k++) { const w = W[k]; if (w.x0 == null) { w.x0 = w.x; w.y0 = w.y; } w.x = w.x0 + D.hub[k * 2]; w.y = w.y0 + D.hub[k * 2 + 1]; }

    // --- suspension: loads from springs, dampers and bars over the road surface ---
    const cs = Math.cos(c.steer), ss = Math.sin(c.steer);
    // (the help fades smoothly through the speed window, and the throttle takes only a small part
    // of it: picking up the throttle at an apex no longer takes the front's grip away at once)
    const turnK = U.clamp((sp.turnV1 - speed) / (sp.turnV1 - sp.lowV0), 0, 1);
    const turnF = 1 + sp.lowTurn * (1 - sp.lowTurnThr * throttle) * (1 - 0.4 * a.stability) * turnK * turnK * (3 - 2 * turnK);
    let mask = 0, kerb = 0, off = 0;
    const roadC = c.zRoad = mp ? mp.z : far ? far.z : Tracks.surfZ(tr, i0, c.loc.d);
    for (let k = 0; k < 4; k++) {
      const w = W[k];
      const wxw = c.x + ch * w.x - sh * w.y, wyw = c.y + sh * w.x + ch * w.y;
      w.wx = wxw; w.wy = wyw;
      const along = (wxw - c.x) * tx + (wyw - c.y) * ty;
      const dW = c.loc.d + (wxw - c.x) * nx + (wyw - c.y) * ny;
      w.surf = mp && MS[k] >= 0 ? meshSurf(c, tr, i0, dW, MS[k]) : far ? SURF.PIT : Tracks.surfaceAt(tr, i0, dW); w.dW = dW;
      const S = SURF_PROPS[w.surf];
      mask |= 1 << w.surf;
      if (S.bump) kerb++;
      if (w.surf >= SURF.TARMAC && w.surf !== SURF.PIT) off++;
      w.outside = w.surf !== SURF.PIT && !(mp && c.inPit) && overLine(tr, i0, c.loc.along + along, dW, k < 2 ? kit.halfTyreF : kit.halfTyreR) ? 1 : 0;
      // road height relative to the plane through the car's contact point
      const h = mp ? MH[k] + Tracks.roughZ(tr, w.surf, c.loc.s + along, dW) : far ? roadC : Tracks.roadZ(tr, i0, along, dW, w.surf, c.loc.s + along);
      const plane = roadC + grade * along + bank * (dW - c.loc.d);
      w.roadPrev = w.road; w.road = h - plane;
    }
    // --- suspension: each corner's hub between its spring and its tyre ---
    // The hub (unsprung mass) is pushed down by the suspension above it (spring, damper, anti-roll bar,
    // heave spring and the links' share of the side force) and up by the tyre, a stiff spring on the road.
    // Its own bounce (wheel hop, about 20 Hz) is too quick for an explicit step at 120 Hz (the far cars'
    // rate), so each axle's two hubs are solved together implicitly (backward Euler, a 2 x 2 linear solve:
    // the bar and heave spring couple them), with the body held where it is for the step. The body then
    // moves on the suspension's push. The wheel's load is the tyre's force, nothing once it leaves the road.
    steerGeometry(c, sp);
    const aRoad = mp && lane ? 0 : uT * uT * tr.ddz[i0]; // the road curving up (compression) or away (crest)
    hubs(c, sp, W, D, dt, uT, aRoad);
    // ride heights and the plank
    c.rhF = sp.rh0F + c.zh + c.pitch * c.lf;
    c.rhR = sp.rh0R + c.zh - c.pitch * c.lr;
    let floorF = 0;
    const rhMin = Math.min(c.rhF, c.rhR);
    if (rhMin < 0.004) floorF = 2.0e6 * (0.004 - rhMin);
    c.bottoming = floorF > 0 ? Math.min(1, floorF / 20000) : 0;

    // --- driveline: engine, battery, differential ---
    const ratio = gearRatio(c, c.gear);
    const omAxle = (W[2].omega + W[3].omega) / 2;
    const rpmW = Math.abs(omAxle) * ratio * 60 / (2 * Math.PI);
    const g1 = c.gear === 1 || c.gear < 0;
    let rpm = rpmW;
    if (g1) rpm = Math.max(rpmW, sp.rpmIdle + throttle * kit.launchRpm); // clutch slip at launch
    rpm = Math.max(sp.rpmIdle, rpm);
    const kScale = sp.power / SPEC.power * kit.motor;
    let Pice = 0, Pk = 0;
    const kmh = speed * 3.6;
    // Brake migration: the brake-by-wire moves the balance forward as the car slows (by brakeMig at
    // 100 km/h and below, from nothing at 250), as the teams map it: with the downforce gone the rears
    // would otherwise lock before the fronts.
    const bias = sp.brakeBias + (sp.brakeMig || 0) * U.clamp((250 - kmh) / 150, 0, 1) - (sp.brakeMigP || 0) * (1 - U.clamp(brake, 0, 1));
    // the MGU-K's torque, referred to the crank (C5.2.11), caps its power at this engine speed (W, at the shaft)
    const omegaE = Math.max(rpm, kit.lowRpm) * 2 * Math.PI / 60, kTorqueW = E2.ktMax * omegaE;
    if (c.ssLock && kmh >= E2.ssV) c.ssLock = 0; // (C5.2.12: deployment from a standing start only from 50 km/h)
    // (c.fullBattery, a time trial: the store never runs down, so nothing is saved or metered, whatever the mode; what
    // slows the car off the pedal stays as it is with a battery that has room)
    const endless = !!c.fullBattery, EM = ERS_MODES[endless ? 0 : c.ersMode || 0];
    // (the engine's torque lags the pedal: iceUp rising, iceDn falling; a gearshift's cut is the ignition's, not this)
    if (c.v2) c.iceLvl += (throttle - c.iceLvl) * Math.min(1, dt / (throttle > c.iceLvl ? engine.iceUp : engine.iceDn));
    else c.iceLvl = throttle;
    if (c.shiftT <= 0 && throttle > 0) {
      Pice = sp.power * sp.iceShare * powerFrac(rpm, sp) * c.iceLvl * (D ? D.power : 1);
      if (sp.iceGear && c.gear > 0) Pice *= sp.iceGear[Math.min(c.gear, sp.iceGear.length) - 1];
      if (rpm >= sp.rpmLimit) Pice *= 0.05;
      if (kit.hybrid) {
        // The power unit's own deployment ceiling (DC W): what the energy management wants of the MGU-K. It meters
        // deployment against the charge left (Overtake opens it up): the driver's energy mode (c.ersMode: ERS_MODES)
        // sets how low it may go and how much it deploys; an AI energy plan may hold it back above a speed, keeping
        // charge for the exits (c.ersCut). The store is never run so low that a cut at the rules' rate could not
        // finish before it empties: the ceiling stays under sqrt(plFree^2 + 2 rate E), E the charge above the floor.
        // Where a joule is worth less than the mode's bar (EM.dv) it deploys nothing, and with the battery under the
        // mode's clip level at speed it stops deploying to clip.
        const floor = c.overtake ? E2.otFloor : EM.floor;
        const budget = c.overtake ? U.clamp((c.soc - E2.otFloor) / E2.otBand, 0, 1)
          : U.clamp((c.soc - EM.floor) / EM.band, 0, 1) * EM.deploy;
        const cut = c.ersCut && !c.overtake ? U.clamp((c.ersCut - kmh) / 20, 0, 1) : 1;
        const rate = tr.plLong ? E2.plRateL : E2.plRate, eAbove = (c.soc - floor) * sp.battery;
        const safe = eAbove > 0 ? Math.sqrt(E2.plFree * E2.plFree + 2 * rate * eAbove) : 0;
        const val = c.kVal = tr.brkNext ? 1e6 * tr.brkNext[c.loc.i] / (m * Math.pow(Math.max(5, speed), 3)) : 1e9;
        const starved = !c.overtake && c.soc < EM.clip && kmh > E2.sclipV;
        const most = endless ? sp.kMax * kScale : Math.min(sp.kMax * kScale * budget * cut, safe);
        const want = endless || c.overtake || (val >= EM.dv && !starved) ? most : 0;
        // The power-limited rules (C5.12.4 to C5.12.7): flat out above plV the ceiling may only come down at their
        // pace (a first step of at most plStep held plHold, then plRate, free under plFree); off the pedal or slower it
        // follows the management at once. Overtake may raise it (C5.12.5); in a gearshift it may drop at once.
        if (throttle < E2.plFlat || kmh < E2.plV || c.overtake) { c.kLvl = want; c.kCut = 0; c.kHold = 0; }
        else if (want < c.kLvl - 1) {
          if (c.shiftT > 0) c.kLvl = want;
          else if (!c.kCut) { c.kLvl = Math.max(want, c.kLvl - E2.plStep); c.kHold = E2.plHold; }
          else if (c.kHold > 0) c.kHold -= dt;
          else c.kLvl = Math.max(want, c.kLvl - rate * dt);
          c.kCut = 1;
          if (c.kLvl < E2.plFree) c.kLvl = want;
        } else if (!c.kCut) c.kLvl = want; // (inside a cut nothing is given back until the driver lifts)
        // The MGU-K deploys with the pedal, from DEPLOY_MIN to full power at 97 per cent, as the engine's
        // own power follows it. (It deployed only above 75 per cent and recharged below: a sim racer's
        // Assetto Corsa F1 car deploys from 3 per cent, and the rules ask only that the torque the driver
        // asks for rise with the pedal.) Under the rules' speed curve (Overtake's all the time outside a race),
        // the crank torque cap and the team's traction map for the gear (sp.kGear), and nothing from a standing
        // start until 50 km/h.
        // (none on the grid: a car held on its brakes before the start keeps its charge however the
        // throttle is pressed; launch revs come from the engine alone)
        const kGear = sp.kGear && c.gear > 0 ? sp.kGear[Math.min(c.gear, sp.kGear.length) - 1] : 1;
        const kCap = Math.min(kCurve(kmh, c.overtake || c.ersSess > 0) * kScale, c.kLvl, kTorqueW / E2.kConv) * kGear;
        if (throttle > DEPLOY_MIN && !(speed < 1 && brake > 0.5) && !c.ssLock)
          Pk = kCap * U.clamp((throttle - DEPLOY_MIN) / (E2.deployFull - DEPLOY_MIN), 0, 1) * (D && D.failed === 'ENGINE' ? 0 : 1);
        // the room the lap's allowance leaves for clipping and part-throttle charging, after the braking still to come (J)
        const room = harvestCap(c, tr) - (c.lapHarv || 0) - (tr.brkRem ? E2.resK * tr.brkRem[c.loc.i] : 0);
        const canClip = c.soc < 1 && room > 0;
        // Super-clipping, flat out once the cut is done: with an almost flat battery at speed (starved), or at the end of
        // a straight where a joule is worth under the mode's clip bar (above the mode's top speed, the charge under
        // eclipSoc). Ramped in at clipRamp; at most what the room leaves this step.
        const clipOn = canClip && !c.overtake && throttle > E2.eclipThr && c.kLvl <= 0 && Pk <= 0 && kmh >= E2.plV &&
          (starved || (EM.top && kmh > EM.top && val < EM.cv && c.soc < E2.eclipSoc));
        c.kSc = clipOn ? Math.min(starved ? E2.sclipP : E2.eclipP, c.kSc + E2.clipRamp * dt) : Math.max(0, c.kSc - E2.clipRamp * dt);
        if (c.kSc > 0 && canClip && throttle > E2.eclipThr) Pk = -Math.min(c.kSc * kScale, kTorqueW, room / ETA / dt);
        // Part-throttle harvesting, when the mode asks for charge (the battery under EM.part): the engine
        // runs harder than the driver asks and the MGU-K takes the difference as charge, so the wheels get
        // exactly what the pedal says (2026 power units recharge this way through corners and on exits).
        // It grows as the pedal comes back from 90 per cent, up to the MGU-K's 350 kW.
        else if (throttle > 0.05 && throttle < E2.partThr && kmh > E2.partV && canClip && c.soc < EM.part) {
          const full = sp.power * sp.iceShare * powerFrac(rpm, sp) * (D ? D.power : 1);
          const extra = Math.min(sp.kMax * kScale, kTorqueW, full * (1 - throttle), room / ETA / dt)
            * U.clamp((E2.partThr - throttle) / 0.1, 0, 1);
          Pice += extra;
          Pk = -extra;
        }
      }
    } else if (throttle <= 0) { c.kLvl = 0; c.kCut = 0; c.kHold = 0; c.kSc = 0; } // (a gearshift keeps a cut under way)
    let Tengine = 0;
    // (deploying, Pk is the battery's DC power and the shaft gets kConv of it; harvesting, Pk is the shaft's)
    const PkM = Pk > 0 ? Pk * E2.kConv : Pk;
    if (Pice + PkM !== 0) Tengine = (Pice + PkM) / omegaE * ratio * engine.drive; // at the axle
    // engine braking and regeneration off the throttle; brake-by-wire regen under braking
    let regenP = 0;
    // (the maps scale lift-off harvesting back in slow and turning phases to keep the rear stable)
    // Regen torque is capped by the MGU-K and fades at low wheel speed; on the rear axle ABS
    // throttles it together with the friction brakes (otherwise regen alone can lock the rears).
    let regenAxleT = 0, ebAxleT = 0;
    const omA = Math.abs(omAxle);
    if (throttle < 0.05 && omA > 8) {
      // Lifting off: the MGU-K recharges at up to its full 350 kW at the battery (lift and coast), the
      // drag on the rear axle held to LIFT_GRIP of the rears' grip and eased as they turn the car
      // (their sideways use of last step, 0 to 1: full harvest under 0.6, none at the limit)
      const rearGrip = (W[2].Fz + W[3].Fz) * sp.mu * (sp.muRear || 1), sideUse = Math.max(W[2].use || 0, W[3].use || 0);
      const liftHarvest = Math.min(sp.kMax * kScale / ETA, LIFT_GRIP * rearGrip * speed) * EM.lift * sp.liftShare
        * U.clamp((kmh - E2.liftV) / E2.liftV, 0, 1) * U.clamp((1 - sideUse) / E2.liftSide, 0, 1);
      // (under braking the MGU-K takes all it can, up to its full power: brake-by-wire takes it out of
      // what the rear brakes were asked for, so the braking itself is the same)
      const room = endless || (c.soc < 1 && (c.lapHarv || 0) < harvestCap(c, tr));
      const want = !room || !kit.hybrid ? 0 : brake > 0.05 ? sp.kMax * kScale / ETA : liftHarvest;
      // (under braking only as much as the rear brakes were asked for: ABS trims the friction brakes,
      // which is what stops a rear lock, and the regen comes out of what they would have done)
      const Tdem = brake > 0.05 ? sp.brakeMax * brake * (1 - bias) * sp.R * Math.min(W[2].bmod, W[3].bmod) : 1e9;
      // (and never past the MGU-K's 500 Nm at the crank, C5.2.11: ktMax through this gear's ratio)
      regenAxleT = Math.min(E2.regenT, E2.ktMax * ratio, want / Math.max(30, omA), Tdem) * U.clamp((omA - 8) / 30, 0, 1);
      regenP = regenAxleT * omA;
      ebAxleT = (c.v2 ? (engine.ebC0 + engine.ebC1 * rpm / 1000) * ratio : E2.ebT) * U.clamp(omA / 40, 0, 1);
      Tengine -= (ebAxleT + regenAxleT) * Math.sign(omAxle);
    }
    if (c.gear < 0) Tengine = -Math.abs(Tengine) * 0.35 * (throttle > 0 ? 1 : 0);
    // battery
    // deploying drains the battery; clipping and regeneration charge it at ETA (at most kMax at the battery)
    const inP = Math.min(sp.kMax * kScale, ((Pk < 0 ? -Pk : 0) + regenP) * ETA);
    if (kit.hybrid) c.soc = endless ? 1 : U.clamp(c.soc + ((Pk > 0 ? -Pk : 0) + inP) * dt / sp.battery, 0, 1);
    // energy recovered this lap (at the battery, as the rules count it), against the circuit's allowance
    if (c.harvLap !== c.lap) { c.harvLap = c.lap; c.lapHarv = 0; }
    if (!endless) c.lapHarv += inP * dt;
    if (c.overtake) c.otLap = c.lap; // (Overtake mode on this lap: its extra allowance)
    c.harvCap = harvestCap(c, tr); // (read by the HUD)
    c.deploy = Pk > 0 ? Pk / sp.kMax : 0; c.harvest = regenP > 0 || Pk < 0 ? 1 : 0;
    // traction control trims engine torque when the rears slip past the peak
    if (a.tcL > 0 && Tengine > 0) Tengine *= c.tcMod;
    // Limited-slip differential, a clutch pack (as F1 cars run, with ramps setting the lock): the clutches hold the
    // two rear wheels together until the torque it takes to do so passes their capacity, Tlock = diffPre + diffPower
    // (on power) or diffCoast (off it, the engine and MGU-K braking) times the torque through the differential. Under
    // it the wheels turn as one (the diff is locked, c.diffLock 1); past it they slip and the clutches pass exactly
    // Tlock from the faster wheel to the slower. The torque that would hold them together this step comes from each
    // wheel's own implicit spin solve of the last step (w.den: its inertia over the step plus its tyre's stiffness,
    // w.tq the tyre's torque on it, w.tb its brake), so a locked diff holds without chatter. (Was a viscous coupling
    // clipped at Tlock, 200 Nm per rad/s of difference: it never locked, so diffPower and diffCoast only mattered
    // once a wheel was spinning, and the corner's own speed difference dragged on the car even with no preload.)
    const Tlock = sp.diffPre + (Tengine >= 0 ? sp.diffPower : sp.diffCoast) * Math.abs(Tengine);
    let Tbias = 0;
    {
      const a2 = W[2], a3 = W[3], d2 = a2.den || 1e9, d3 = a3.den || 1e9, Th = Tengine / 2;
      const f2 = a2.omega + (Th - a2.tq - Math.sign(a2.omega) * a2.tb) / d2, f3 = a3.omega + (Th - a3.tq - Math.sign(a3.omega) * a3.tb) / d3;
      const Tx = (f2 - f3) / (1 / d2 + 1 / d3); // (moved from the left rear to the right to bring them to one speed)
      c.diffLock = Math.abs(Tx) <= Tlock ? 1 : 0;
      Tbias = c.diffLock ? Tx : Math.sign(Tx) * Tlock;
    }
    const Tdrive = [0, 0, Tengine / 2 - Tbias, Tengine / 2 + Tbias];
    // A rear wheel gone leaves its driveshaft turning nothing. The clutch pack can then pass the
    // wheel still on the road only the torque it holds across the two sides (pre + k T, the input
    // all going that way: at most pre / (1 - k), a few hundred newtons at the tyre); the rest just
    // spins the free side up, and the engine with it. So the car barely creeps, as a real one does.
    if (D && D.wheelOff[2] !== D.wheelOff[3]) {
      const g = D.wheelOff[2] ? 3 : 2, cap = sp.diffPre / (1 - (Tengine >= 0 ? sp.diffPower : sp.diffCoast));
      const Tg = U.clamp(Tengine, -cap, cap);
      Tdrive[g] = Tg; Tdrive[5 - g] = Tengine - Tg;
    }
    const Ieng =sp.Ie * ratio * ratio * 0.5 * (c.shiftT > 0 ? 0 : 1);
    c.rpm = U.expDamp(c.rpm, Math.min(sp.rpmLimit + 80, rpm), 25, dt);
    c.throttleOut = throttle;

    // --- brakes (brake-by-wire: rear friction torque tops up what regen does not take) ---
    const brkF = sp.brakeMax * brake, soaked = U.clamp((c.wetness || 0) / 0.3, 0, 1);
    // per rear wheel, taken off the friction brake (brake-by-wire); the overhaul's also takes the engine's own
    // braking off, as the reference's brake-by-wire keeps the set balance (without it a light stop at low
    // speed locked the rears first)
    // (full: and gives back what goes into slowing the engine down with the wheels, up to MOST_DISC)
    const regenT = kit.byWire ? (regenAxleT + (c.v2 && brake > 0.05 ? ebAxleT : 0)) / 2 : 0;
    const engineT = kit.byWire === 'full' ? Ieng * Math.max(0, -c.ax) / sp.R : 0;

    // --- tyres ---
    let Fx = 0, Fy = 0, Mz = 0, FxT = 0, FyT = 0, FyAxF = 0, FyAxR = 0;
    let latSlipSum = 0, longSlipSum = 0, gripF = 0, gripR = 0;
    const tyreSim = a.tyreSim;
    const lineOff = tr.line ? tr.line.off[i0] : 0;
    const topt = toptOf(c, tr);
    const rub = tr.rubber ? tr.rubber[i0] : 0.6;
    const marbK = tyreSim && tr.marbK > 0 ? tr.marbK * Math.max(0, 1 - 8 * (c.wetness || 0)) : 0, marbZs = marbK > 0 ? marbZone(tr) : null;
    for (let k = 0; k < 4; k++) {
      const w = W[k];
      const S = SURF_PROPS[w.surf];
      const Fz = Math.max(0, w.Fz);
      // grip: load sensitivity, surface, compound, temperature, wear, pressure, camber, rubber
      const wetT = c.wetness || 0;
      // (the overhaul: this axle's own lateral curve against load, its longitudinal one below as muLX;
      // the fits are the medium compound, set against the compounds' grip by its 0.972)
      const muLX = c.v2 ? muFit(w.front ? sp.muXF : sp.muXR, Fz) / muFit(w.front ? sp.muYF : sp.muYR, Fz) : 1;
      let mu = (c.v2 ? muFit(w.front ? sp.muYF : sp.muYR, Fz) / 0.972 : sp.mu * (1 + sp.lowGrip * lowK) * (w.front ? 1 : sp.muRear) * (1 - sp.muLoadK * (Math.max(Fz, 60) / sp.Fz0 - 1))) * S.mu * (wetT > 0 ? surfWet(w.surf, wetT) : 1) * a.gripMul;
      mu = Math.max(sp.mu * 0.55 * S.mu, mu);
      if (D && D.puncture[k]) mu *= 0.35; // a deflated tyre rolls on its rim edge
      let condF = 1, rip = 1;
      if (tyreSim) {
        const cp = c.compound;
        // the three tread strips (inner shoulder, middle, outer shoulder), each weighted by its share of the
        // contact pressure (w.tp, set in the thermal model below from camber, side force and pressure): the
        // surface temperature the grip reads is the pressed strips', and the wear grip each strip's own, so
        // the strip the camber leans on reaches the wear cliff first. (The window is flat over a few degrees,
        // so the grip of the weighted temperature stands in for the weighted grip of the three.)
        const tz = w.tz || (w.tz = [w.tS, w.tS, w.tS]), tp = w.tp || (w.tp = [1 / 3, 1 / 3, 1 / 3]), wz = w.wz || (w.wz = [w.wear, w.wear, w.wear]);
        // (w.wear is the strips' mean; a tool or an old save that set w.wear alone moves the strips with it)
        const wm = (wz[0] + wz[1] + wz[2]) / 3;
        if (w.wear !== wm) { if (wm > 0) { const r = w.wear / wm; wz[0] *= r; wz[1] *= r; wz[2] *= r; } else wz[0] = wz[1] = wz[2] = w.wear; }
        const fT = (c.v2 ? tempGrip2 : tempGrip)(TBULK * w.tC + (1 - TBULK) * (tp[0] * tz[0] + tp[1] * tz[1] + tp[2] * tz[2]) - topt) * (1 - GRAIN_LOSS * (w.grain || 0)) * (1 - BLISTER_LOSS * (w.blister || 0));
        const fW = tp[0] * wearGrip(wz[0]) + tp[1] * wearGrip(wz[1]) + tp[2] * wearGrip(wz[2]);
        const pOpt = w.front ? sp.pOptF : sp.pOptR;
        const fP = 1 - 0.003 * (w.press - pOpt) * (w.press - pOpt);
        const wg = wetT > 0 ? wetGrip(cp, wetT) : 1;
        condF = cp.mu * fT * fW * Math.max(0.9, fP) * wg;
        // Dirt picked up off the road (w.dirt, 0 to 1, below) costs grip by what it is (w.dirtT, w.dirtM, below) until it is
        // scrubbed off; and a tyre cooked over its window for long (w.cook, kelvin seconds over the window's top)
        // has lost some grip for good: COOK_K per root of 1000 K s, at most COOK_MAX (a multi-band racing tyre
        // model's figures, 0.25 per cent and 8 per cent).
        if (w.dirt > 0) condF *= 1 - (DIRT_LOSS + ((DIRT_GRASS + (DIRT_MUD - DIRT_GRASS) * (w.dirtM || 0)) - DIRT_LOSS) * (w.dirtT || 0)) * w.dirt;
        if (w.marb > 0) condF *= 1 - MARB_LOSS * w.marb;
        if (w.cook > 0) condF *= 1 - Math.min(COOK_MAX, COOK_K * Math.sqrt(w.cook / 1000));
        // Aquaplaning: water deeper than the tread can clear lifts the tyre on a wedge of water. What it clears
        // falls with speed (the water has less time to get out of the way; AQ_EXP, between no change and the
        // inverse of speed, as the hydroplaning speed rises only with the root of the tyre pressure), and a rain
        // tyre's grooves shrink as it wears. Past AQ_ON of that depth grip fades out, AQ_LOSS of it gone at AQ_ON +
        // AQ_W. (The wl/wq loss above is the thin film on the surface; this is the standing water on top.)
        if (wetT > 0) {
          const mm = c.waterMm || wetT * 2.3, v = Math.max(Math.abs(c.u), 10);
          const cap = (cp.aq || 0.5) * Math.pow(AQ_V / v, AQ_EXP) * (cp.wet ? 1 - AQ_TREAD * w.wear : 1);
          const x = U.clamp((mm / cap - AQ_ON) / AQ_W, 0, 1);
          if (x > 0) condF *= 1 - AQ_LOSS * x * x * (3 - 2 * x);
        }
        // A flat spot (from a lock-up, below): the worn patch's rubber is glazed (FLAT_GRIP of the grip at full
        // severity), and once a turn the shallower patch comes round and the tyre's load drops, then returns
        // (FLAT_FZ of the load, felt in the tyre's force only: the suspension is not shaken). w.flatVib is that
        // ripple, -1 to 1 times the severity, for the force feedback: FLAT_VIB of it is added to the wheel's
        // kingpin moment, the same way on both sides (a real car's two flat spots are never in step, so their
        // shakes do not cancel at the rack the way two identical locks in the model would).
        if (w.flatSev > 0) {
          const cph = Math.cos(w.rot - w.flatAng);
          w.flatVib = w.flatSev * cph; rip = 1 - FLAT_FZ * w.flatVib;
          condF *= 1 - FLAT_GRIP * w.flatSev;
        }
        mu *= condF;
        if (w.front) gripF += cp.mu * fT * fW * wg; else gripR += cp.mu * fT * fW * wg;
      } else {
        // arcade: the car's tyres are always the right ones, but the road is still slick
        const wa = 1 - 0.24 * wetT;
        mu *= wa;
        if (w.front) gripF += wa; else gripR += wa;
      }
      // rubbered line vs marbles off it
      if (w.surf === SURF.ASPHALT) {
        const dl = Math.abs(c.loc.d - lineOff);
        mu *= dl < 1.8 ? 0.975 + 0.035 * rub : 1 - 0.025 * Math.max(0, rub - 0.4);
      }
      // camber: body roll tilts the wheels; the loaded outside tyre likes about -1 degree
      w.camber = (w.front ? sp.camberF + w.steerCam : sp.camberR) + c.roll * 57.3 * sp.camberGain * Math.sign(w.y) + (D ? (D.camber ? D.camber[k] : D.p[F1.Damage.CORNER[k]] * 5 * Math.sign(w.y)) : 0);
      // (cornering grip peaks with the wheel leaning in by CAM_OPT: wide F1 slicks roll their tread onto
      // the outer shoulder under load, so teams run the most negative static camber Pirelli allows; the
      // optimum was -1, which cost the outside front 7 per cent at hairpin lock once caster leaned it)
      const cOpt = w.front ? CAM_OPT_F : CAM_OPT_R;
      let muXc = c.v2 ? mu * muLX * (1 - 0.001 * w.camber * w.camber) : mu * sp.muX * (1 - 0.004 * w.camber * w.camber);
      // gam: the lean, its top toward +y (right) positive, and ownGam what it would be without the setup's change
      const leanSide = w.y < 0 ? -1 : 1, gam = w.camber * leanSide;
      const camSet = c.v2 && (w.front ? sp.camSetF : sp.camSetR) || 0, ownGam = (w.camber - camSet) * leanSide;
      if (camSet) muXc *= setupLongGrip(ownGam, gam, U.clamp((w.Fy || 0) / Math.max(1, mu * Fz), -1, 1), Fz, w.front);
      const Dx = muXc * Fz * rip;
      // this wheel's peak slips at its load (w.kPk and w.aPk are read by ABS, TC and the HUD's slide)
      const kPk = w.kPk = sp.kappaPk * peakScale(Fz, PK_QK), aPk = w.aPk = (sp.alphaPkF ? (w.front ? sp.alphaPkF : sp.alphaPkR) : sp.alphaPk) * peakScale(Fz, sp.pkQA || PK_QA), tPk = Math.tan(aPk);

      // contact patch velocity in the wheel frame
      const vxb = c.u - c.r * w.y, vyb = c.v + c.r * w.x;
      let vxw = vxb, vyw = vyb;
      const toe = (D ? (D.toe ? D.toe[k] : D.p[F1.Damage.CORNER[k]] * 0.07 * D.toeSign[k]) : 0) + (w.front ? sp.toeF : -sp.toeR) * Math.sign(w.y);
      let cw = w.front ? Math.cos(w.dl) : cs, sw = w.front ? Math.sin(w.dl) : ss;
      // a wheel whose track rod (or toe link) has broken is no longer held: it swivels freely on its
      // upright and trails the way that corner is going, so it takes no side load and no steering;
      // the other front wheel still steers through the rack
      const flop = !!(D && D.noSteer && D.noSteer[k]);
      if (flop) { const ang = U.clamp(Math.atan2(vyb, Math.max(Math.abs(vxb), 1)) * Math.sign(vxb || 1), -0.6, 0.6); w.flop = ang; cw = Math.cos(ang); sw = Math.sin(ang); }
      else if (toe) { const ang = (w.front ? w.dl : 0) + toe; cw = Math.cos(ang); sw = Math.sin(ang); }
      if (w.front || toe || flop) { vxw = vxb * cw + vyb * sw; vyw = -vxb * sw + vyb * cw; }
      // Slip angle with relaxation length: the tread must roll this far before its side force catches up with
      // a new slip angle (a first-order lag in distance, so its time constant is sigma / speed). Integrated
      // exactly over the step (1 - exp(-x)): the old explicit factor min(1, x) saturated above about 75 km/h
      // at 240 Hz, so the lag vanished at speed. The length (Pacejka, Tyre and Vehicle Dynamics ch. 7 and
      // MF 6.1's sin(2 atan(Fz / (PTY2 Fz0)))) grows with load as the contact patch lengthens and saturates
      // at RELAX_PTY2 x RELAX_FZ; written as the same curve without trig, 2x / (1 + x^2), and scaled so the
      // spec's relaxF / relaxR hold at RELAX_FZ. It also shrinks as the tyre slides, with the local slope of
      // the force curve (a brush tyre's falls as (1 - s)^2, s the slip over the peak): RELAX_SMALL times the
      // spec's length at small slip, the spec's own at the peak and past it (a sliding tread follows at once;
      // the reference tyre's 0.10 / 0.12 m is that sliding value, and twice it at small slip is the usual
      // racing-slick figure). Lateral only: the longitudinal slip comes out of the implicit wheel-speed solve
      // below. (w.use is last step's combined slip over the peak.)
      const sig0 = sp.relaxF ? (w.front ? sp.relaxF : sp.relaxR) : sp.relax, xr = Fz / (RELAX_PTY2 * RELAX_FZ), xr0 = 1 / RELAX_PTY2;
      const sl1 = 1 - Math.min(1, w.use || 0), sig = Math.max(0.004, sig0 * (xr / (1 + xr * xr)) * ((1 + xr0 * xr0) / xr0) * (1 + (RELAX_SMALL - 1) * sl1 * sl1));
      const alphaKin = Math.atan2(vyw, Math.max(Math.abs(vxw), 2.5));
      w.alpha += (alphaKin - w.alpha) * (1 - Math.exp(-(Math.abs(vxw) + RELAX_V0) * dt / sig));
      const tanA0 = Math.tan(U.clamp(w.alpha, -1.3, 1.3));
      // Camber, the overhaul's: what matters is the wheel's lean against the way its side force pushes (the
      // reference tyre's DCAMBER grip and CAMBER_GAIN thrust are both taken that way).
      // dirF: the side force's direction from the slip, full at a quarter of the peak slip. A wheel leaning into
      // its force (the loaded outside one, its top toward the corner) gets camberGrip's gain; the inside wheel,
      // leaning away, gets the loss for the other side, where before every wheel got the gain of its lean toward
      // the car. On a straight (no side force) the lean gives nothing.
      // The camber thrust is inside the slip curve, as an equivalent slip angle (the thrust over the cornering
      // stiffness): it shares the tyre's grip with the slip, and moves the peak to a smaller slip angle on the
      // side the wheel leans (it was a separate force, faded by hand to nothing at the peak). Faded in over the
      // first CAM_V0 m/s, so a parked car's wheels do not push against each other.
      let muY, tanA = tanA0;
      if (c.v2) {
        const dirF = U.clamp(-4 * tanA0 / tPk, -1, 1);
        muY = mu * (camSet ? setupSideGrip(-ownGam * dirF, -gam * dirF, Fz, w.front) : camberGrip(-gam * dirF, w.front));
        tanA = tanA0 - (w.front ? sp.camThrF : sp.camThrR) * (gam / 57.3) * tPk / (muY * MF2_B * MF2.C) * Math.min(1, Math.abs(vxw) / CAM_V0);
      } else muY = mu * (1 - 0.005 * (w.camber - cOpt) * (w.camber - cOpt)) * (w.front ? turnF : 1);
      const Dy = muY * Fz * rip;
      const vDen = Math.max(Math.abs(vxw), 3);

      // wheel spin: drive, brake and tyre torques, solved implicitly (stiff at low speed)
      const I = (w.front ? sp.IwF : sp.IwR) + (w.front ? 0 : Ieng);
      const bshare = w.front ? bias / 2 : (1 - bias) / 2;
      const bEff = c.v2 ? discBite(kit.disc, w.brakeT) : brakeEff(w.brakeT);
      let Tb = brkF * bshare * sp.R * bEff;
      if (a.abs) Tb *= w.bmod;
      if (!w.front) Tb = Math.max(0, Math.min(Tb + engineT - regenT, MOST_DISC * Tb));
      Tb += S.roll * Fz * sp.R * 0.3; // rolling resistance as a drag torque
      const kap0 = (w.omega * sp.R - vxw) / vDen;
      tyreForce(kap0, tanA, Dx, Dy, kPk, tPk, TF, c.v2, vDen, kit, soaked);
      tyreForce(kap0 + 0.004, tanA, Dx, Dy, kPk, tPk, TF2, c.v2, vDen, kit, soaked);
      const slope = Math.max(0, (TF2[0] - TF[0]) / 0.004);
      const denom = I / dt + sp.R * sp.R * slope / vDen;
      const Tnet = Tdrive[k] - sp.R * TF[0];
      let om = w.omega + Tnet / denom;
      // friction brake: can stop the wheel but never spin it backwards
      const dB = Tb / denom;
      if (Math.abs(om) <= dB) om = 0; else om -= Math.sign(om) * dB;
      w.omega = om; w.den = denom; w.tb = Tb; // (the differential's next solve reads them)
      // (the wheel's turn, radians, for where a flat spot is: the angle of the tread now on the road)
      w.rot = (w.rot || 0) + om * dt; if (w.rot >= TWO_PI || w.rot < 0) w.rot -= TWO_PI * Math.floor(w.rot / TWO_PI);
      // forces at the new wheel speed
      w.kappa = (w.omega * sp.R - vxw) / vDen;
      if (Math.abs(vxw) < 0.5 && Math.abs(w.omega) < 1 && Tdrive[k] === 0) w.kappa *= Math.abs(vxw) / 0.5; // parked
      tyreForce(w.kappa, tanA, Dx, Dy, kPk, tPk, TF, c.v2, vDen, kit, soaked);
      let fx = TF[0], fy = TF[1];
      w.tq = sp.R * fx;
      // camber thrust: a wheel leaning in pushes inboard, CAMBER_THRUST of its load per radian (about 1
      // per cent per degree, a wide slick's share), fading as the tyre slides. Left and right cancel on a
      // straight; in a corner the loaded outside wheel's lean helps the car turn.
      // (the earlier model's; the overhaul's is inside the slip curve, above)
      if (!c.v2) fy += CAMBER_THRUST * (w.camber / 57.3) * Fz * Math.sign(w.y) * Math.max(0, 1 - TF[2]);
      // rolling resistance and dirt drag
      fx -= S.roll * Fz * 0.7 * Math.sign(vxw) * Math.min(1, Math.abs(vxw));
      if (S.dig) fy -= S.dig * Fz * U.clamp(vyw / 2, -1, 1);
      if (D && D.puncture[k]) fx -= FLAT_ROLL * Fz * Math.sign(vxw) * Math.min(1, Math.abs(vxw)); // a flat tyre's carcass flexing
      // ABS and TC controllers act on slip, like the real systems
      const over = w.kappa / kPk;
      absWheel(c, w, -over, tanA / tPk, brake, lowK, dt); // (ABS, by level: absWheel)
      w.lock = U.clamp((-over - 1.05) * 2, 0, 1);
      w.spin = U.clamp((over - 1.05) * 2, 0, 1);
      w.slide = U.clamp((TF[2] - 1.0) * 1.5, 0, 1);
      w.use = TF[2]; // (how much of the tyre's grip is in use, 1 at the peak: read by the AI, no effect here)
      w.Fx = fx; w.Fy = fy;
      // Steering torque (force feedback): each front wheel's moment about its kingpin (kingpinMoment), and the
      // column through the steering ratio and the power steering (columnTorque)
      if (k < 2) {
        w.mk = kingpinMoment(w, Fz, TF[1], fy, fx, TF[2]) + FLAT_VIB * (w.flatVib || 0);
        if (k === 1) {
          columnTorque(c, W, vxw);
          c.ffbVib = Math.max(Math.abs(W[0].flatVib || 0), Math.abs(w.flatVib || 0)); // (the front flat spots' shake now, 0 to 1)
        }
      }
      latSlipSum += Math.abs(vyw);
      longSlipSum += Math.abs(w.kappa) * Math.abs(vxw);

      // back to the body frame
      let bx = fx, by = fy;
      if (w.front || toe || flop) { bx = fx * cw - fy * sw; by = fx * sw + fy * cw; }
      Fx += bx; Fy += by;
      FxT += bx; FyT += by;
      if (w.front) FyAxF += by; else FyAxR += by;
      Mz += w.x * by - w.y * bx;

      // tyre thermal model: surface heats from slip, core from flexing; they exchange heat
      if (tyreSim) {
        const vSlip = Math.hypot(w.kappa * Math.abs(vxw), vyw);
        const pSlip = Math.hypot(fx, fy) * vSlip;
        const pCold = sp.pCold ? sp.pCold[k] : w.front ? sp.pColdF : sp.pColdR;
        // an under-inflated tyre flexes more, and a stiffer one less
        const flex = Fz * Math.abs(vxw) * (1 + 0.044 * ((w.front ? kit.pRefF : kit.pRefR) - pCold)), wearK = w.front ? sp.wearF : sp.wearR;
        // (warm, below the window: how quickly the compound comes up to temperature. It scales the whole rate of
        // change, heating and cooling alike, so a slow-warming compound takes longer to reach the same running
        // temperature; it used to scale only the heating, which also made a hard tyre settle 20 per cent of its
        // heat short of where a medium would, 20 to 30 degrees under its window at Kestrel)
        const warm = w.temp < topt ? c.compound.warm : 1, dtW = dt * warm;
        const amb = c.ambient || 32;
        const hK = w.front ? 1 : c.v2 ? sp.heatFlexR : 1 - REAR_AERO * U.clamp(downR / 2 / Math.max(Fz, 1), 0, 1), hS = c.v2 && !w.front ? sp.heatSlipR : 1;
        // Three tread strips (w.tz: inner shoulder, middle, outer shoulder surface temperatures; w.tS their
        // mean). The contact pressure across the tread (w.tp, shares summing to 1) is a Gaussian about a centre
        // b (-1 the inner edge, +1 the outer): negative camber leans the tyre onto its inner shoulder (TREAD_CAM
        // per degree), the cornering force rolls the tread toward the outer shoulder of a loaded tyre (TREAD_FY
        // per unit of grip used sideways), and pressure over the optimum crowns the middle (TREAD_CROWN per psi).
        // The sliding heat goes into each strip by its share, the flexing heat evenly; each strip cools to the
        // air and passes heat to the core, and a little sideways to its neighbours (TREAD_COND per second: the
        // ratio of band-to-band to surface-to-bulk conductance in multi-band tyre models, about a fifth).
        const tz = w.tz, tp = w.tp, t0 = tz[0], t1 = tz[1], t2 = tz[2];
        const fyIn = -fy * Math.sign(w.y), useY = Fz > 50 ? U.clamp(fyIn / Math.max(1, mu * Fz), -1, 1) : 0;
        const b = U.clamp(TREAD_CAM * w.camber + TREAD_FY * useY, -1, 1);
        const pOptW = w.front ? sp.pOptF : sp.pOptR, crown = U.clamp(1 + TREAD_CROWN * (w.press - pOptW), 0.5, 2);
        const g0 = Math.exp(-(b + 1) * (b + 1) / TREAD_SPREAD), g1 = Math.exp(-b * b / TREAD_SPREAD) * crown, g2 = Math.exp(-(b - 1) * (b - 1) / TREAD_SPREAD), gn = 1 / (g0 + g1 + g2);
        tp[0] = g0 * gn; tp[1] = g1 * gn; tp[2] = g2 * gn;
        // (water on the track cools the tread: WET_COOL more at full wet, the spray and film carrying heat away;
        // and a rain tyre on a dry track overheats, its soft tread blocks squirming: WET_DRYHEAT more slip heat)
        const wetC = c.wetness || 0, dryH = c.compound.wet ? 1 + WET_DRYHEAT * Math.pow(Math.max(0, 1 - wetC / 0.4), 2) : 1;
        const qS = 3 * pSlip * wearK / 4200 * hS * dryH * kit.heat, qF = flex * 5e-6 * hK * kit.heat, cool = (0.035 + 0.0013 * speed) * (1 + WET_COOL * wetC);
        tz[0] = t0 + (qS * tp[0] + qF - cool * (t0 - amb) - 0.9 * (t0 - w.tC) + TREAD_COND * (t1 - t0)) * dtW;
        tz[1] = t1 + (qS * tp[1] + qF - cool * (t1 - amb) - 0.9 * (t1 - w.tC) + TREAD_COND * (t0 + t2 - 2 * t1)) * dtW;
        tz[2] = t2 + (qS * tp[2] + qF - cool * (t2 - amb) - 0.9 * (t2 - w.tC) + TREAD_COND * (t1 - t2)) * dtW;
        w.tS = (tz[0] + tz[1] + tz[2]) / 3;
        // (and from the brakes: the disc heats the rim and the rim the tyre's inside, which is what keeps
        // fronts warm at stop-start circuits; the kit's brakeToTyre per second per degree of difference)
        w.tC += ((flex * 8e-6) * hK * kit.heat + 0.45 * (w.tS - w.tC) - 0.006 * (w.tC - amb) + kit.brakeToTyre * Math.max(0, w.brakeT - w.tC)) * dtW;
        w.temp = 0.6 * w.tS + 0.4 * w.tC;
        w.press = hotPress(pCold, w.tC);
        // rain tyres on a dry track overheat and chew themselves up
        const dryK = c.compound.wet ? 1 + 3.2 * Math.pow(Math.max(0, 1 - (c.wetness || 0) / 0.4), 2) : 1;
        // Wear: the sliding work, shared over the strips by their contact pressure, each strip wearing faster
        // the hotter its rubber (WEAR_T per degree over the window: about 2 per cent, Veith's measurements of
        // tread wear against temperature; at least WEAR_T_LO of the rate when cold, at most 3 times). w.wear is
        // the strips' mean; w.wz is also what the renderer draws (js/r3-tyre.js). WEAR_K per joule is the old
        // constant (3e-10 x 60): a medium in its window wears per lap as before (Kestrel 5 laps 28.3 vs 28.8 %).
        const dWear = pSlip * wearK * c.compound.wear * dryK * (c.wearRate || 1) * (1 + 1.5 * (w.blister || 0)) * WEAR_K * dt;
        if (dWear > 0) {
          const z = w.wz, tb = TBULK * w.tC - topt, k3 = 3 * dWear, s1 = 1 - TBULK;
          z[0] = Math.min(1, z[0] + k3 * tp[0] * U.clamp(1 + WEAR_T * (tb + s1 * tz[0]), WEAR_T_LO, 3));
          z[1] = Math.min(1, z[1] + k3 * tp[1] * U.clamp(1 + WEAR_T * (tb + s1 * tz[1]), WEAR_T_LO, 3));
          z[2] = Math.min(1, z[2] + k3 * tp[2] * U.clamp(1 + WEAR_T * (tb + s1 * tz[2]), WEAR_T_LO, 3));
          w.wear = (z[0] + z[1] + z[2]) / 3;
          // Flat spot: a wheel locked (turning at under FLAT_LOCK of the road speed, above FLAT_V) slides on one
          // patch, so that patch takes the whole tyre's wear. w.flat holds the extra depth worn in each of 16
          // sectors round the tread (a patch is about a sixteenth of the circumference, so the patch's depth grows
          // 16 times the tyre's mean: half in its own sector, a quarter in each neighbour, as the lock-up is rarely
          // at one exact angle). The severity w.flatSev is the deepest sector over the shallowest, against FLAT_FULL;
          // it stays until the tyre is changed (freshTyres).
          if (Math.abs(vxw) > FLAT_V && Math.abs(w.omega * sp.R) < FLAT_LOCK * Math.abs(vxw)) {
            const f = w.flat || (w.flat = new Float32Array(16)), j = Math.floor(w.rot * 16 / TWO_PI) & 15, d = 16 * dWear;
            f[j] += 0.5 * d; f[(j + 1) & 15] += 0.25 * d; f[(j + 15) & 15] += 0.25 * d;
            let hi = 0, lo = 1, jh = 0;
            for (let q = 0; q < 16; q++) { if (f[q] > hi) { hi = f[q]; jh = q; } if (f[q] < lo) lo = f[q]; }
            w.flatSev = Math.min(1, (hi - lo) / FLAT_FULL); w.flatVib = w.flatVib || 0; w.flatAng = (jh + 0.5) * TWO_PI / 16;
          }
        }
        // Dirt: grass and gravel coat the tread (full after DIRT_PICK metres of grass, gravel twice as fast; the
        // surface's dirt), and it scrubs off on the road, most of it within three DIRT_SHED (an e-folding distance,
        // m: about 350 m to clean, the figure a racing tyre model uses). Heat history: kelvin seconds of the bulk
        // over the window's top (topt + COOK_OVER).
        // What it is: w.dirtT the share of it that is turf (0 gravel dust, 1 grass; what is driven over now covers
        // what was there), w.dirtM how wet that turf was, 0 dry grass to 1 mud.
        const dS = Math.abs(vxw) * dt;
        if (S.dirt) {
          const add = S.dirt * dS / DIRT_PICK, d = Math.min(1, (w.dirt || 0) + add), q = d > 0 ? Math.min(1, add / d) : 0, turf = w.surf === SURF.GRASS;
          w.dirt = d; w.dirtT = (w.dirtT || 0) + ((turf ? 1 : 0) - (w.dirtT || 0)) * q;
          if (turf) w.dirtM = (w.dirtM || 0) + (Math.min(1, (c.wetness || 0) / MUD_WET) - (w.dirtM || 0)) * q;
        } else if (w.dirt > 0) {
          const kS = 1 + ((SHED_TURF + (SHED_MUD - SHED_TURF) * (w.dirtM || 0)) - 1) * (w.dirtT || 0), slip = Math.max(w.lock || 0, w.spin || 0, w.slide || 0);
          w.dirt = w.dirt > 1e-3 ? w.dirt * Math.exp(-dS * (1 + (SHED_SLIP - 1) * slip) / (DIRT_SHED * kS)) : 0;
        }
        // marbles: picked up faster by a hot, sticky tread, and thrown off faster by a hot or sliding one
        if (marbK > 0 || w.marb > 0) {
          const on = w.marbOn = marbK > 0 && w.surf === SURF.ASPHALT ? marbK * marbZs[w.dW > lineOff ? i0 : tr.N + i0] * marbAcross(Math.abs(w.dW - lineOff), tr.hwA[i0] - Math.abs(w.dW)) : 0;
          const hotM = U.clamp(0.5 + (w.tS - 70) / 60, 0.4, 1.5), m = w.marb || 0;
          const up = on > 0 ? (1 - m) * (1 - Math.exp(-dS * on * hotM / MARB_PICK)) : 0;
          const off = m > 0 ? m * (1 - on) * (1 - Math.exp(-dS * hotM * (1 + 2 * Math.max(w.lock || 0, w.spin || 0, w.slide || 0)) / MARB_SHED)) : 0;
          w.marb = m + up - off; if (w.marb < 1e-3 && !on) w.marb = 0;
        } else if (w.marbOn) w.marbOn = 0;
        const cookT = TBULK * w.tC + (1 - TBULK) * w.tS - topt - COOK_OVER;
        if (cookT > 0) w.cook = (w.cook || 0) + cookT * dt;
        // graining builds with sliding power on a cold bulk, and is scrubbed off once it is warm;
        // blistering builds while the bulk is far over its window, and stays
        const cold = topt - GRAIN_COLD - w.tC;
        if (cold > 0) w.grain = Math.min(1, (w.grain || 0) + pSlip * Math.min(1, cold / 15) * 1.2e-7 * dt);
        else if (w.grain) w.grain = Math.max(0, w.grain - (0.004 + 2e-9 * pSlip) * dt);
        const hot = w.tC - topt - BLISTER_HOT;
        if (hot > 0) w.blister = Math.min(1, (w.blister || 0) + Math.min(1, hot / 15) * 0.006 * dt);
        if (c.steadyTyres) holdTyre(w, topt);
      }
      // carbon brakes: heat from braking power, cooled by airflow
      if (!c.v2) w.brakeT += (Tb * Math.abs(w.omega) / 1100 - (0.5 + 0.07 * speed) * (w.brakeT - 60) * 0.011) * dt;
      else {
        // (by axle: the ducts' airflow, 12.1 W/K per (0.5 + 0.07 v) at full duct, and radiation, sigma 5.67e-8
        // times emissivity 0.88 times the disc's area, to surroundings at 60 C)
        const fr = k < 2, tK = w.brakeT + 273, tK2 = tK * tK;
        w.brakeT += (Tb * Math.abs(w.omega) - 12.1 * (fr ? sp.brkCoolF : sp.brkCoolR) * (0.5 + 0.07 * speed) * (w.brakeT - 60)
          - 4.99e-8 * (fr ? sp.brkRadF : sp.brkRadR) * (tK2 * tK2 - 1.23e10)) / (fr ? sp.brkCapF : sp.brkCapR) * dt;
      }
    }
    tcUpdate(c, dt); // (traction control, by level)
    // axle slide, weighted by load: a light inside wheel spinning up over a kerb or on exit
    // is not the car sliding; the loaded tyres are what hold it
    const axleSlide = (a2, b2) => (a2.slide * a2.Fz + b2.slide * b2.Fz) / Math.max(1, a2.Fz + b2.Fz);
    c.slideF = axleSlide(W[0], W[1]); c.slideR = axleSlide(W[2], W[3]);
    // lateral saturation of each axle (slip angle over its peak, load weighted) and body slip:
    // these say whether the car is sliding sideways, which is what a driver feels
    const latSat = (a2, b2) => (Math.abs(a2.alpha) / (a2.aPk || sp.alphaPk) * a2.Fz + Math.abs(b2.alpha) / (b2.aPk || sp.alphaPk) * b2.Fz) / Math.max(1, a2.Fz + b2.Fz);
    c.satF = latSat(W[0], W[1]); c.satR = latSat(W[2], W[3]);
    c.beta = Math.atan2(c.v, Math.max(1, Math.abs(c.u)));
    c.surfMask = mask; c.onKerb = kerb; c.offTrack = off;
    c.grip = Math.min(gripF, gripR) / 2;
    c.slipLat = latSlipSum / 4; c.slipLong = longSlipSum / 4;

    if (D) {
      for (let k = 0; k < 4; k++) {
        if (!D.wheelOff[k]) continue;
        const w = W[k], vxb = c.u - c.r * w.y, vyb = c.v + c.r * w.x, vv = Math.hypot(vxb, vyb);
        if (vv < 0.05) continue;
        // the upright and the floor scraping on the road: friction on the load that corner rests on
        const f = STUB_MU * w.Fst * Math.min(1, vv / 2);
        const bx = -vxb / vv * f, by = -vyb / vv * f;
        Fx += bx; Fy += by; Mz += w.x * by - w.y * bx;
      }
      Mz += D.pull * downF * 0.12;
    }
    // aero drag, plank friction, gravity along grades and across banking
    if (speed > 0.01) {
      const dragT = drag + floorF * 0.35;
      Fx -= dragT * c.u / speed; Fy -= dragT * c.v / speed;
    }
    const gxW = -GRAV * (grade * tx + bank * nx), gyW = -GRAV * (grade * ty + bank * ny);
    Fx += m * (gxW * ch + gyW * sh); Fy += m * (-gxW * sh + gyW * ch);
    // --- vertical model: heave, pitch and roll on the suspension ---
    // (the body is the sprung mass: the car less its four hubs, carried by the suspension; the hubs' own weight
    // rests on the tyres, and the sprung mass's centre sits where the hubs' weights leave it, hence the last term)
    const ms = m - 2 * Q[9] - 2 * Q[QA + 9];
    let Fs = floorF, pm = 0, rm = 0;
    for (let k = 0; k < 4; k++) { const w = W[k], Fv = w.Fs + w.Fst; Fs += Fv; pm += Fv * w.x; rm -= Fv * w.y; }
    c.zhv += ((Fs - ms * GRAV - downF - downR - ms * aRoad) / ms) * dt;
    pm += floorF * 0.2 + FxT * sp.cgH - downF * c.lf + downR * c.lr + 2 * GRAV * (Q[9] * c.lf - Q[QA + 9] * c.lr);
    rm += -FyT * sp.cgH;
    c.FyAx = c.FyAx || [0, 0]; c.FyAx[0] = FyAxF; c.FyAx[1] = FyAxR; // (the overhaul's roll centres use them next step)
    c.pitchv += (pm / sp.Iyy) * dt;
    c.rollv += (rm / sp.Ixx) * dt;
    c.zh += c.zhv * dt; c.pitch += c.pitchv * dt; c.roll += c.rollv * dt;
    // The body is a rigid mass on four springs that can only push (a tyre that rises off the road
    // carries nothing). The limits here are for a car standing on its nose or tail, which the plane
    // simulation cannot follow; they are far outside anything a race reaches, and a car thrown up
    // by a hit (js/race.js liftAt) flies, turns and lands on its own springs well within them.
    // (A smaller cap here once held the body inside its normal travel: a kick that should have
    // lifted a corner was simply lost.)
    // Bump stops: a corner pressed BUMP past its static compression is solid (spring coil-bound, tyre
    // flat on its rim, floor on the road). There the ground simply stops it: a contact solved as an
    // impulse on the rigid body at that corner, which takes away the corner's downward speed and can
    // add no energy. (Without it the springs were linear to any depth: a car tipped back by a kick at
    // its nose drove its rear corners most of a metre into the road in one step, and the springs
    // fired it tens of metres up.) Clean driving never comes near: 46 mm at most, measured.
    for (let it = 0; it < 2; it++) for (let k = 0; k < 4; k++) {
      const w = W[k];
      if (D && D.wheelOff[k]) continue;
      const over = w.zu - (c.zh + c.pitch * w.x - c.roll * w.y) - BUMP;
      if (over <= 0) continue;
      const K = 1 / ms + w.x * w.x / sp.Iyy + w.y * w.y / sp.Ixx;
      // (eased out of the ground over a few steps; its downward speed stopped at once)
      const fix = over * 0.5 / K;
      c.zh += fix / ms; c.pitch += fix * w.x / sp.Iyy; c.roll -= fix * w.y / sp.Ixx;
      const vk = c.zhv + c.pitchv * w.x - c.rollv * w.y - w.vu;
      if (vk < 0) { const J = -vk / K; c.zhv += J / ms; c.pitchv += J * w.x / sp.Iyy; c.rollv -= J * w.y / sp.Ixx; }
    }
    if (c.zh < -0.12) { c.zh = -0.12; if (c.zhv < 0) c.zhv = 0; }
    if (c.pitch > BODY_TILT) { c.pitch = BODY_TILT; if (c.pitchv > 0) c.pitchv = 0; } else if (c.pitch < -BODY_TILT) { c.pitch = -BODY_TILT; if (c.pitchv < 0) c.pitchv = 0; }
    if (c.roll > BODY_TILT) { c.roll = BODY_TILT; if (c.rollv > 0) c.rollv = 0; } else if (c.roll < -BODY_TILT) { c.roll = -BODY_TILT; if (c.rollv < 0) c.rollv = 0; }

    // --- integrate the plane motion ---
    const axb = Fx / m, ayb = Fy / m;
    c.ax = U.expDamp(c.ax, axb, 12, dt);
    c.ay = U.expDamp(c.ay, ayb, 12, dt);
    const awx = axb * ch - ayb * sh, awy = axb * sh + ayb * ch;
    c.vx += awx * dt; c.vy += awy * dt;
    c.r += Mz / sp.Iz * dt;
    // keep a stopped car stopped
    if (speed < 0.5 && throttle < 0.05) {
      c.vx *= 1 - Math.min(1, 6 * dt); c.vy *= 1 - Math.min(1, 6 * dt); c.r *= 1 - Math.min(1, 6 * dt);
    }
    c.x += c.vx * dt; c.y += c.vy * dt; c.h += c.r * dt;
    if (c.h > Math.PI) c.h -= 2 * Math.PI; else if (c.h < -Math.PI) c.h += 2 * Math.PI;

    // Rubber goes down where the cars run: RUBBER_PASS of the build-up per car passing over a stretch of the line,
    // laid by the metre (it was a fixed amount per physics step, so a slow corner, where a car spends more steps
    // per metre, rubbered in up to three times as fast as a fast one; at 200 km/h the two agree). None on a wet
    // track: the water carries the rubber dust away (and rain washes the line, washRubber). (Not while an AI's
    // look-ahead tries its futures on the real track, tr.noRubber: those passes never happen.)
    // fuel burn: by the engine's power (fuelFull kg/s at full power, fuelIdle with none), where it was by the pedal
    // (0.026 kg/s flat out, 94 kg/h: more than the rules let through)
    if (a.tyreSim) c.fuel = Math.max(0, c.fuel - (c.v2 ? engine.fuelFull * Math.max(0, Pice) / (sp.power * sp.iceShare) + engine.fuelIdle : throttle * 0.026) * (c.fuelRate || 1) * dt);
    Tracks.locate(tr, c.x, c.y, c.loc.i, c.loc);
  }

  // A car another machine drives (multiplayer, js/netsim.js): only moved, so just what the road does under it is worked
  // out here: its height, what each wheel stands on, whether it is on a kerb.
  function follow(c, tr, dt) {
    const i0 = c.loc.i, ch = Math.cos(c.h), sh = Math.sin(c.h), W = c.wheels, nx = tr.nx[i0], ny = tr.ny[i0];
    const lane = c.inPit && tr.pit.farI && tr.pit.farI[i0], mp = tr.mesh ? meshPlane(c, tr, dt) : null, far = !mp && lane ? Tracks.laneAt(tr, c.x, c.y, i0) : null;
    c.zRoad = mp ? mp.z : far ? far.z : Tracks.surfZ(tr, i0, c.loc.d);
    let mask = 0, kerb = 0, off = 0;
    for (let k = 0; k < 4; k++) {
      const w = W[k], wx = c.x + ch * w.x - sh * w.y, wy = c.y + sh * w.x + ch * w.y, dW = c.loc.d + (wx - c.x) * nx + (wy - c.y) * ny;
      w.wx = wx; w.wy = wy; w.dW = dW;
      w.surf = mp && MS[k] >= 0 ? meshSurf(c, tr, i0, dW, MS[k]) : far ? SURF.PIT : Tracks.surfaceAt(tr, i0, dW);
      mask |= 1 << w.surf; if (SURF_PROPS[w.surf].bump) kerb++; if (w.surf >= SURF.TARMAC && w.surf !== SURF.PIT) off++;
      w.rot += w.omega * dt;
    }
    c.surfMask = mask; c.onKerb = kerb; c.offTrack = off;
  }

  // Live physics tuning from the F7 panel (js/r3-tyretune.js Physics tab): each car keeps its base
  // spec (including team and garage setup offsets) in _baseSpec, and deltas/multipliers from the
  // panel's defaults are applied cleanly on top so sliders never drift or compound.
  // ---------- every physics value on the F7 panel's Physics tab ----------
  // TUNE lists each value the engine has: the car's own spec ('s:field', 's:field:i' for a list's i-th entry, 's:pwr:i'
  // the power curve's share at its i-th rpm) and the engine's global constants ('g:NAME', 'g:OBJ.path'). A spec value
  // moves as a delta on top of each car's own (team and garage setup kept); a global moves for every car. sc is the
  // panel's unit against the engine's (57.3: radians shown in degrees, 100: shares in per cent, 1000: m in mm).
  // (2026-12-13, owner: "add ALL physics parameters to the f7 tab")
  const GOBJ = { E2, FFBK, SIN, SAS, AIDS, MF_X, MF_Y, MF2, TW_COLD, TW_HOT, TW2_COLD, TW2_HOT, BRAKE_E, BRAKE2_E, SURF: SURF_PROPS, ERS: ERS_MODES, CMP: COMPOUNDS };
  const GSCAL = {
    RHO: [() => RHO, v => { RHO = v; }], GRAV: [() => GRAV, v => { GRAV = v; }],
    BODY_TILT: [() => BODY_TILT, v => { BODY_TILT = v; }], BUMP: [() => BUMP, v => { BUMP = v; }], ROAD_ENV: [() => ROAD_ENV, v => { ROAD_ENV = v; }],
    STUB_DROP: [() => STUB_DROP, v => { STUB_DROP = v; }], STUB_K: [() => STUB_K, v => { STUB_K = v; }], STUB_C: [() => STUB_C, v => { STUB_C = v; }],
    STUB_MU: [() => STUB_MU, v => { STUB_MU = v; }], FLAT_KT: [() => FLAT_KT, v => { FLAT_KT = v; }], FLAT_ROLL: [() => FLAT_ROLL, v => { FLAT_ROLL = v; }],
    PK_FZ: [() => PK_FZ, v => { PK_FZ = v; }], PK_QA: [() => PK_QA, v => { PK_QA = v; }], PK_QK: [() => PK_QK, v => { PK_QK = v; }],
    TBULK: [() => TBULK, v => { TBULK = v; }], REAR_AERO: [() => REAR_AERO, v => { REAR_AERO = v; }],
    CAMBER_THRUST: [() => CAMBER_THRUST, v => { CAMBER_THRUST = v; }], BRAKE_TO_TYRE: [() => KIT.brakeToTyre, v => { KIT.brakeToTyre = v; }],
    CAM_OPT_F: [() => CAM_OPT_F, v => { CAM_OPT_F = v; }], CAM_OPT_R: [() => CAM_OPT_R, v => { CAM_OPT_R = v; }],
    CASTER: [() => KIT.caster, v => { KIT.caster = v; }], KPI: [() => KIT.kpi, v => { KIT.kpi = v; }], TRAIL: [() => KIT.trail, v => { KIT.trail = v; }], ACKER: [() => KIT.acker, v => { KIT.acker = v; }], COMPLY: [() => KIT.comply, v => { KIT.comply = v; }],
    MIG_V0: [() => MIG_V0, v => { MIG_V0 = v; }], MIG_V1: [() => MIG_V1, v => { MIG_V1 = v; }],
    TREAD_CAM: [() => TREAD_CAM, v => { TREAD_CAM = v; }], TREAD_FY: [() => TREAD_FY, v => { TREAD_FY = v; }], TREAD_SPREAD: [() => TREAD_SPREAD, v => { TREAD_SPREAD = v; }],
    TREAD_CROWN: [() => TREAD_CROWN, v => { TREAD_CROWN = v; }], TREAD_COND: [() => TREAD_COND, v => { TREAD_COND = v; }],
    FLAT_LOCK: [() => FLAT_LOCK, v => { FLAT_LOCK = v; }], FLAT_V: [() => FLAT_V, v => { FLAT_V = v; }], FLAT_FULL: [() => FLAT_FULL, v => { FLAT_FULL = v; }],
    FLAT_GRIP: [() => FLAT_GRIP, v => { FLAT_GRIP = v; }], FLAT_FZ: [() => FLAT_FZ, v => { FLAT_FZ = v; }], FLAT_VIB: [() => FLAT_VIB, v => { FLAT_VIB = v; }],
    AQ_V: [() => AQ_V, v => { AQ_V = v; }], AQ_EXP: [() => AQ_EXP, v => { AQ_EXP = v; }], AQ_ON: [() => AQ_ON, v => { AQ_ON = v; }], AQ_W: [() => AQ_W, v => { AQ_W = v; }],
    AQ_LOSS: [() => AQ_LOSS, v => { AQ_LOSS = v; }], AQ_TREAD: [() => AQ_TREAD, v => { AQ_TREAD = v; }], WET_COOL: [() => WET_COOL, v => { WET_COOL = v; }], WET_DRYHEAT: [() => WET_DRYHEAT, v => { WET_DRYHEAT = v; }],
    RUBBER_PASS: [() => RUBBER_PASS, v => { RUBBER_PASS = v; }], RUBBER_WASH: [() => RUBBER_WASH, v => { RUBBER_WASH = v; }],
    DIRT_PICK: [() => DIRT_PICK, v => { DIRT_PICK = v; }], DIRT_SHED: [() => DIRT_SHED, v => { DIRT_SHED = v; }], DIRT_LOSS: [() => DIRT_LOSS, v => { DIRT_LOSS = v; }], DIRT_GRASS: [() => DIRT_GRASS, v => { DIRT_GRASS = v; }], DIRT_MUD: [() => DIRT_MUD, v => { DIRT_MUD = v; }],
    MARB_PICK: [() => MARB_PICK, v => { MARB_PICK = v; }], MARB_SHED: [() => MARB_SHED, v => { MARB_SHED = v; }], MARB_LOSS: [() => MARB_LOSS, v => { MARB_LOSS = v; }],
    COOK_OVER: [() => COOK_OVER, v => { COOK_OVER = v; }], COOK_K: [() => COOK_K, v => { COOK_K = v; }], COOK_MAX: [() => COOK_MAX, v => { COOK_MAX = v; }],
    WEAR_K: [() => WEAR_K, v => { WEAR_K = v; }], WEAR_T: [() => WEAR_T, v => { WEAR_T = v; }], WEAR_T_LO: [() => WEAR_T_LO, v => { WEAR_T_LO = v; }],
    GRAIN_LOSS: [() => GRAIN_LOSS, v => { GRAIN_LOSS = v; }], BLISTER_LOSS: [() => BLISTER_LOSS, v => { BLISTER_LOSS = v; }],
    GRAIN_COLD: [() => GRAIN_COLD, v => { GRAIN_COLD = v; }], BLISTER_HOT: [() => BLISTER_HOT, v => { BLISTER_HOT = v; }],
    HARVEST_LAP: [() => HARVEST_LAP, v => { HARVEST_LAP = v; }], HARVEST_OT: [() => HARVEST_OT, v => { HARVEST_OT = v; }],
    DEPLOY_MIN: [() => DEPLOY_MIN, v => { DEPLOY_MIN = v; }], ETA: [() => ETA, v => { ETA = v; }], LIFT_GRIP: [() => LIFT_GRIP, v => { LIFT_GRIP = v; }],
    SHIFT_T: [() => KIT.shiftUp, v => { KIT.shiftUp = KIT.shiftDown = v; }], SOC0: [() => SOC0, v => { SOC0 = v; }],
    P_ATM: [() => P_ATM, v => { P_ATM = v; }], CAM_V0: [() => CAM_V0, v => { CAM_V0 = v; }], SLIDE_K: [() => KIT.slideK, v => { KIT.slideK = v; }],
    RELAX_FZ: [() => RELAX_FZ, v => { RELAX_FZ = v; }], RELAX_PTY2: [() => RELAX_PTY2, v => { RELAX_PTY2 = v; }],
    RELAX_SMALL: [() => RELAX_SMALL, v => { RELAX_SMALL = v; }], RELAX_V0: [() => RELAX_V0, v => { RELAX_V0 = v; }],
  };
  function gPath(path) { const a = path.split('.'); let o = GOBJ[a[0]]; for (let i = 1; i < a.length - 1; i++) o = o[a[i]]; return [o, a[a.length - 1]]; }
  function getGlobal(path) { if (GSCAL[path]) return GSCAL[path][0](); const [o, k] = gPath(path); return o[k]; }
  function setGlobal(path, v) {
    if (!isFinite(v)) return;
    if (GSCAL[path]) GSCAL[path][1](v); else { const [o, k] = gPath(path); o[k] = v; }
    if (/^MF/.test(path)) mfBuild();
  }
  GOBJ.WAKE = WAKE; GOBJ.ROAD = Tracks.ROAD;
  const TUNE = [];
  {
    const D = 57.29578;
    const add = (group, key, label, min, max, step, sc) => TUNE.push({ group: 'Physics+: ' + group, key, label, min, max, step, sc: sc || 1 });
    // car body
    let g = 'Chassis & mass (car spec)';
    add(g, 's:fuelMax', 'Fuel tank capacity (kg)', 10, 120, 1);
    add(g, 's:wb', 'Wheelbase (m)', 2.8, 4.0, 0.01);
    add(g, 's:cgH', 'Centre of mass height (m)', 0.15, 0.45, 0.005);
    add(g, 's:trackF', 'Front track width (m)', 1.3, 1.8, 0.005);
    add(g, 's:trackR', 'Rear track width (m)', 1.3, 1.8, 0.005);
    add(g, 's:Iz', 'Yaw inertia (kg m\u00b2; lower = rotates quicker)', 300, 2000, 10);
    add(g, 's:Iyy', 'Pitch inertia (kg m\u00b2)', 250, 1500, 10);
    add(g, 's:Ixx', 'Roll inertia (kg m\u00b2)', 30, 400, 5);
    add(g, 's:len', 'Body length for contact and gaps (m)', 4.5, 6.5, 0.05);
    g = 'Wheels & drivetrain inertia';
    add(g, 's:R', 'Tyre rolling radius (m)', 0.3, 0.42, 0.001);
    add(g, 's:IwF', 'Front wheel inertia (kg m\u00b2)', 0.3, 3, 0.01);
    add(g, 's:IwR', 'Rear wheel inertia (kg m\u00b2)', 0.3, 3, 0.01);
    add(g, 's:Ie', 'Engine and crank inertia (kg m\u00b2, through the gears)', 0.02, 0.3, 0.005);
    g = 'Aero details';
    add(g, 's:xModeCl', 'Straight mode (X-mode / DRS): downforce kept (share)', 0.3, 1, 0.01);
    add(g, 's:xModeCd', 'Straight mode (X-mode / DRS): drag kept (share)', 0.3, 1, 0.01);
    add(g, 's:xModeT', 'Straight mode: flaps open or close in (ms)', 20, 1000, 5, 1000);
    g = 'Aero: wake, tow and dirty air';
    add(g, 'g:WAKE.towK', 'Tow: drag cut right behind a car (%)', 0, 60, 0.5, 100);
    add(g, 'g:WAKE.towL', 'Tow: fades by e every (m)', 5, 150, 1);
    add(g, 'g:WAKE.dirtK', 'Dirty air: downforce lost right behind a car (%)', 0, 50, 0.5, 100);
    add(g, 'g:WAKE.dirtL', 'Dirty air: fades by e every (m)', 2, 80, 0.5);
    add(g, 'g:WAKE.w0', 'Tow wake half-width at the car (m)', 0.3, 4, 0.05);
    add(g, 'g:WAKE.wSpread', 'Tow wake widens per metre behind (m)', 0, 0.2, 0.002);
    add(g, 'g:WAKE.dw0', 'Dirty air half-width at the car (m)', 0.3, 5, 0.05);
    add(g, 'g:WAKE.dwSpread', 'Dirty air widens per metre behind (m)', 0, 0.2, 0.002);
    add(g, 'g:WAKE.range', 'Wake ends at (m)', 30, 200, 1);
    add(g, 's:rh0F', 'Static front ride height (mm)', 15, 90, 0.5, 1000);
    add(g, 's:rh0R', 'Static rear ride height (mm)', 30, 140, 0.5, 1000);
    add(g, 's:lowDown', 'Extra slow-corner downforce (aid, 0 = none)', 0, 0.5, 0.01);
    add(g, 'g:MIG_V0', 'Slow-corner aero shift: full below (km/h)', 30, 250, 1, 3.6);
    add(g, 'g:MIG_V1', 'Slow-corner aero shift: gone above (km/h)', 60, 330, 1, 3.6);
    g = 'Aero: ride-height map';
    add(g, 's:aeroHF', 'Map reference front ride height (mm)', 10, 60, 0.5, 1000);
    add(g, 's:aeroHR', 'Map reference rear ride height (mm)', 30, 110, 0.5, 1000);
    add(g, 's:aeroSF', 'Downforce gained per mm lower at the front (%)', 0, 1.5, 0.01, 0.1);
    add(g, 's:aeroSR', 'Downforce gained per mm lower at the rear (%)', 0, 1.0, 0.01, 0.1);
    add(g, 's:aeroPkF', 'Front floor peaks at (mm)', 0, 30, 0.5, 1000);
    add(g, 's:aeroPkR', 'Rear floor peaks at (mm)', 0, 60, 0.5, 1000);
    add(g, 's:aeroBF', 'Balance forward per mm lower at the front (points)', 0, 0.8, 0.01, 0.1);
    add(g, 's:aeroBR', 'Balance forward per mm higher at the rear (points)', 0, 0.8, 0.01, 0.1);
    add(g, 's:aeroBMax', 'Most the ride heights move the balance (points)', 0, 15, 0.5, 100);
    add(g, 's:aeroLagF', 'Front downforce lag behind ride height (ms)', 1, 150, 1, 1000);
    add(g, 's:aeroLagR', 'Rear downforce lag behind ride height (ms)', 1, 150, 1, 1000);
    add(g, 's:aeroCdK', 'Share of the floor\u2019s downforce change seen in drag', 0, 1, 0.01);
    g = 'Engine, torque curve & gearbox';
    add(g, 's:iceShare', 'Combustion engine share of total power (rest is MGU-K)', 0.3, 0.8, 0.005);
    add(g, 's:rpmPeak', 'Peak power rpm', 8000, 13000, 50);
    add(g, 's:rpmLimit', 'Rev limiter (rpm)', 10000, 15500, 50);
    add(g, 's:rpmShift', 'Automatic upshift (rpm)', 9000, 15000, 50);
    add(g, 's:rpmIdle', 'Idle / launch floor (rpm)', 2000, 8000, 50);
    SPEC.pwr.forEach((p, i) => add(g, 's:pwr:' + i, 'Power (torque x rpm) at ' + p[0] + ' rpm (share of peak)', 0, 1.3, 0.005));
    SPEC.gears.forEach((r, i) => add(g, 's:gears:' + i, 'Gear ' + (i + 1) + ' overall ratio (engine turns per wheel turn)', 2, 25, 0.01));
    add(g, 's:rev', 'Reverse overall ratio', 5, 30, 0.1);
    add(g, 'g:SHIFT_T', 'Gear change time (ms)', 10, 300, 1, 1000);
    g = 'ERS & battery';
    add(g, 's:battery', 'Battery usable store (MJ)', 1, 8, 0.05, 1e-6);
    add(g, 's:kMax', 'MGU-K power both ways (kW)', 100, 600, 5, 1e-3);
    add(g, 'g:SOC0', 'Battery charge at the start (%; new cars and the next race)', 0, 100, 1, 100);
    add(g, 'g:HARVEST_LAP', 'Recovery allowed per lap, circuits without their own (MJ)', 2, 12, 0.1, 1e-6);
    add(g, 'g:HARVEST_OT', 'Overtake mode: extra recovery that lap (MJ)', 0, 3, 0.05, 1e-6);
    add(g, 'g:DEPLOY_MIN', 'Deployment starts at pedal (%)', 0, 40, 0.5, 100);
    add(g, 'g:ETA', 'MGU-K and inverter efficiency recharging', 0.7, 1, 0.005);
    add(g, 'g:LIFT_GRIP', 'Lift-off regen drag cap (share of rear grip)', 0, 1, 0.01);
    g = 'ERS: charge and deploy logic';
    add(g, 'g:E2.deployFull', 'Full deployment reached at pedal (%)', 30, 100, 0.5, 100);
    add(g, 'g:E2.otFloor', 'Overtake: may drain the battery down to (%)', 0, 50, 0.5, 100);
    add(g, 'g:E2.otBand', 'Overtake: fade band above that (%)', 1, 50, 0.5, 100);
    add(g, 'g:E2.sclipP', 'Super-clip harvest on a near-flat battery (kW)', 0, 400, 5, 1e-3);
    add(g, 'g:E2.sclipV', 'Super-clip only above (km/h)', 100, 340, 1);
    add(g, 'g:E2.eclipP', 'End-of-straight clipping harvest (kW)', 0, 400, 5, 1e-3);
    add(g, 'g:E2.clipRamp', 'Super-clipping ramps in at (kW per s)', 50, 5000, 10, 1e-3);
    add(g, 'g:E2.resK', 'Clipping leaves room for this share of the braking still to come', 0, 1.5, 0.01);
    add(g, 'g:E2.eclipThr', 'End-of-straight clipping: pedal above (%)', 50, 100, 0.5, 100);
    add(g, 'g:E2.eclipSoc', 'End-of-straight clipping: only with charge under (%)', 10, 100, 0.5, 100);
    add(g, 'g:E2.partThr', 'Part-throttle charging: pedal below (%)', 20, 100, 0.5, 100);
    add(g, 'g:E2.partV', 'Part-throttle charging: only above (km/h)', 0, 200, 1);
    add(g, 'g:E2.liftV', 'Lift-off harvest: starts at (km/h; full at twice)', 5, 150, 1);
    add(g, 'g:E2.liftSide', 'Lift-off harvest: eased once the rears corner past (1 - this) of grip', 0.05, 1, 0.01);
    add(g, 'g:E2.regenT', 'Most regen torque at the rear axle (Nm)', 500, 8000, 50);
    add(g, 'g:E2.ebT', 'Earlier physics: engine braking torque at the axle, off throttle (Nm)', 0, 2000, 10);
    g = 'Power: engine response';
    add(g, 'g:E2.ebC0', 'Engine braking at the crank, base (Nm)', 0, 100, 0.5);
    add(g, 'g:E2.ebC1', 'Engine braking at the crank, per 1000 rpm (Nm)', 0, 15, 0.05);
    add(g, 'g:E2.iceUp', 'Engine torque lag, pedal going down (ms)', 0, 400, 1, 1000);
    add(g, 'g:E2.iceDn', 'Engine torque lag, pedal coming up (ms)', 0, 400, 1, 1000);
    add(g, 'g:E2.fuelFull', 'Fuel burn at full engine power (kg/h)', 20, 150, 0.5, 3600);
    add(g, 'g:E2.fuelIdle', 'Fuel burn at idle and on the overrun (kg/h)', 0, 10, 0.1, 3600);
    g = 'ERS: charge and deploy logic';
    add(g, 'g:E2.drive', 'Driveline efficiency (share of power reaching the axle)', 0.7, 1, 0.005);
    g = 'ERS rules (FIA 2026)';
    add(g, 'g:E2.k1A', 'Speed curve: power limit k1A - k1B v below the knee (kW at 0 km/h)', 1000, 3000, 10);
    add(g, 'g:E2.k1B', 'Speed curve: k1B, kW less per km/h below the knee', 0, 20, 0.1);
    add(g, 'g:E2.kKnee', 'Speed curve: knee (km/h)', 250, 360, 1);
    add(g, 'g:E2.k2A', 'Speed curve: power limit k2A - k2B v past the knee (kW at 0 km/h)', 3000, 12000, 10);
    add(g, 'g:E2.k2B', 'Speed curve: k2B, kW less per km/h past the knee', 0, 50, 0.1);
    add(g, 'g:E2.topV', 'Speed curve: no deployment from (km/h)', 250, 420, 1);
    add(g, 'g:E2.otA', 'Overtake curve: power limit otA - otB v (kW at 0 km/h)', 3000, 12000, 10);
    add(g, 'g:E2.otB', 'Overtake curve: otB, kW less per km/h', 0, 50, 0.1);
    add(g, 'g:E2.otTopV', 'Overtake curve: no deployment from (km/h)', 250, 420, 1);
    add(g, 'g:E2.ktMax', 'MGU-K torque limit at the crank (Nm)', 100, 1500, 5);
    add(g, 'g:E2.kConv', 'MGU-K: shaft power per watt of battery power deploying', 0.8, 1, 0.005);
    add(g, 'g:E2.ssV', 'Standing start: no deployment until (km/h)', 0, 150, 1);
    add(g, 'g:E2.plV', 'Power-limited rules: apply above (km/h)', 0, 330, 1);
    add(g, 'g:E2.plFlat', 'Power-limited rules: flat out past pedal (%)', 50, 100, 0.5, 100);
    add(g, 'g:E2.plStep', 'Power-limited cut: first step at most (kW)', 0, 400, 5, 1e-3);
    add(g, 'g:E2.plHold', 'Power-limited cut: first step held (s)', 0, 3, 0.05);
    add(g, 'g:E2.plRate', 'Power-limited cut: then at most (kW per s)', 10, 1000, 5, 1e-3);
    add(g, 'g:E2.plRateL', 'Power-limited cut on long power-limited laps (kW per s)', 10, 1000, 5, 1e-3);
    add(g, 'g:E2.plFree', 'Power-limited cut: free below (kW)', 0, 350, 5, 1e-3);
    g = 'Power: traction map';
    SPEC.kGear.forEach((r, i) => add(g, 's:kGear:' + i, 'MGU-K deployment in gear ' + (i + 1) + ' (%)', 0, 100, 1, 100));
    if (SPEC.iceGear) SPEC.iceGear.forEach((r, i) => add(g, 's:iceGear:' + i, 'Engine torque in gear ' + (i + 1) + ' (%)', 0, 100, 1, 100));
    for (let i = 0; i < ERS_MODES.length; i++) {
      const n = ERS_MODES[i].name, gg = 'ERS mode ' + n;
      add(gg, 'g:ERS.' + i + '.floor', 'Charge where deployment stops (%)', 0, 90, 0.5, 100);
      add(gg, 'g:ERS.' + i + '.band', 'Deployment fade band above that (%)', 1, 60, 0.5, 100);
      add(gg, 'g:ERS.' + i + '.deploy', 'Deployment cap (%)', 0, 100, 1, 100);
      add(gg, 'g:ERS.' + i + '.clip', 'Super-clip at speed below charge (%)', 0, 100, 0.5, 100);
      add(gg, 'g:ERS.' + i + '.part', 'Part throttle recharges below charge (%)', 0, 101, 0.5, 100);
      add(gg, 'g:ERS.' + i + '.lift', 'Lift-off harvest strength (x)', 0, 1.5, 0.01);
      add(gg, 'g:ERS.' + i + '.top', 'Clips from (km/h; 0 never)', 0, 350, 1);
      add(gg, 'g:ERS.' + i + '.dv', 'Deploys where a joule buys over (s per MJ)', 0, 10, 0.05);
      add(gg, 'g:ERS.' + i + '.cv', 'Super-clips where a joule buys under (s per MJ)', 0, 10, 0.05);
    }
    g = 'Brakes';
    add(g, 's:brakeMig', 'Forward migration as speed falls (earlier model, % front)', 0, 15, 0.25, 100);
    add(g, 'g:BRAKE_TO_TYRE', 'Brake heat soaking into the tyre', 0, 0.005, 0.00005);
    BRAKE2_T.forEach((t, i) => add(g, 'g:BRAKE2_E.' + i, 'Carbon bite at ' + t + ' \u00b0C (share)', 0.2, 1.1, 0.005));
    BRAKE_T.forEach((t, i) => add(g, 'g:BRAKE_E.' + i, 'Earlier model: bite at ' + t + ' \u00b0C (share)', 0.2, 1.1, 0.005));
    add(g, 's:lowAbs', 'ABS: front slip given up in slow corners (share)', 0, 1, 0.01);
    g = 'Brakes: disc temperature';
    add(g, 's:brkCoolF', 'Front duct opening (share of full airflow)', 0, 2, 0.01);
    add(g, 's:brkCoolR', 'Rear duct opening (share of the front\u2019s airflow)', 0, 1, 0.005);
    add(g, 's:brkCapF', 'Front disc heat capacity (J/K)', 300, 3000, 10);
    add(g, 's:brkCapR', 'Rear disc heat capacity (J/K)', 300, 3000, 10);
    add(g, 's:brkRadF', 'Front disc radiating area (m2)', 0, 0.4, 0.005);
    add(g, 's:brkRadR', 'Rear disc radiating area (m2)', 0, 0.4, 0.005);
    g = 'Suspension details';
    add(g, 's:kHF', 'Front heave spring (kN/m)', 0, 250, 0.5, 1e-3);
    add(g, 's:kHR', 'Rear heave spring (kN/m)', 0, 250, 0.5, 1e-3);
    add(g, 's:cF', 'Front damper (N s/m)', 1000, 15000, 50);
    add(g, 's:cR', 'Rear damper (N s/m)', 1000, 15000, 50);
    add(g, 's:rcF', 'Front roll centre height (mm)', 0, 300, 1, 1000);
    add(g, 's:rcR', 'Rear roll centre height (mm)', 0, 300, 1, 1000);
    add(g, 's:antiDive', 'Front anti-dive under braking (%)', 0, 80, 1, 100);
    add(g, 'g:BODY_TILT', 'Body tilt limit (deg)', 5, 60, 0.5, D);
    add(g, 'g:BUMP', 'Bump stop: travel past static (mm)', 20, 200, 1, 1000);
    g = 'Chassis: road texture';
    add(g, 'g:ROAD.gd', 'Circuit asphalt roughness, ISO 8608 Gd(n0) (10\u207b\u2076 m\u00b3)', 0, 64, 0.1, 1e6);
    add(g, 'g:ROAD.gdStreet', 'Street circuit roughness, ISO 8608 Gd(n0) (10\u207b\u2076 m\u00b3)', 0, 64, 0.1, 1e6);
    add(g, 'g:ROAD.patch', 'Tyre contact patch length the texture is averaged over (mm)', 0, 400, 5, 1000);
    add(g, 'g:ROAD_ENV', 'Tyre envelops a step over (mm of rolling)', 20, 1000, 5, 1000);
    g = 'Chassis: hubs & tyre spring';
    add(g, 's:mHubF', 'Front unsprung mass per corner (kg)', 15, 60, 0.1);
    add(g, 's:mHubR', 'Rear unsprung mass per corner (kg)', 15, 60, 0.1);
    add(g, 's:kTF', 'Front tyre vertical rate at its reference pressure (kN/m)', 100, 500, 1, 1e-3);
    add(g, 's:kTR', 'Rear tyre vertical rate at its reference pressure (kN/m)', 100, 500, 1, 1e-3);
    add(g, 's:pTF', 'Front tyre rate reference pressure (psi)', 15, 30, 0.1);
    add(g, 's:pTR', 'Rear tyre rate reference pressure (psi)', 15, 30, 0.1);
    add(g, 's:kTPF', 'Front tyre rate gain per psi (kN/m per psi)', 0, 20, 0.05, 1e-3);
    add(g, 's:kTPR', 'Rear tyre rate gain per psi (kN/m per psi)', 0, 20, 0.05, 1e-3);
    add(g, 's:cTF', 'Front tyre vertical damping (N s/m)', 0, 3000, 10);
    add(g, 's:cTR', 'Rear tyre vertical damping (N s/m)', 0, 3000, 10);
    g = 'Chassis: bump rubbers, packers & dampers';
    add(g, 's:brGapF', 'Front bump rubber: gap from static (mm of wheel travel)', 2, 60, 0.5, 1000);
    add(g, 's:brGapR', 'Rear bump rubber: gap from static (mm)', 2, 60, 0.5, 1000);
    add(g, 's:brKF', 'Front bump rubber rate at the wheel (kN/m)', 0, 400, 1, 1e-3);
    add(g, 's:brKR', 'Rear bump rubber rate at the wheel (kN/m)', 0, 400, 1, 1e-3);
    add(g, 's:pkGapF', 'Front heave packer: gap from static (mm of axle travel)', 0, 60, 0.5, 1000);
    add(g, 's:pkGapR', 'Rear heave packer: gap from static (mm)', 0, 60, 0.5, 1000);
    add(g, 's:pkKF', 'Front heave packer rate, each wheel\u2019s share (kN/m)', 0, 500, 1, 1e-3);
    add(g, 's:pkKR', 'Rear heave packer rate, each wheel\u2019s share (kN/m)', 0, 500, 1, 1e-3);
    add(g, 's:rubSoft', 'Rubbers and packers: soft first contact (mm)', 0.5, 10, 0.1, 1000);
    add(g, 's:rubProg', 'Rubbers and packers: rate doubles every (mm)', 1, 50, 0.5, 1000);
    add(g, 's:dRebF', 'Front dampers: rebound over bump (ratio)', 0.5, 3, 0.01);
    add(g, 's:dRebR', 'Rear dampers: rebound over bump (ratio)', 0.5, 3, 0.01);
    add(g, 's:dHiF', 'Front dampers: high-speed rate over low-speed (ratio)', 0.1, 1.5, 0.01);
    add(g, 's:dHiR', 'Rear dampers: high-speed rate over low-speed (ratio)', 0.1, 1.5, 0.01);
    add(g, 's:dKnee', 'Dampers: low to high-speed knee (mm/s)', 10, 300, 1, 1000);
    g = 'Steering geometry & slow-corner aids';
    add(g, 'g:CASTER', 'Caster angle (deg)', 0, 20, 0.1);
    add(g, 'g:KPI', 'Kingpin inclination (deg)', 0, 25, 0.1);
    add(g, 'g:TRAIL', 'Mechanical trail / jacking (mm)', 0, 80, 0.5, 1000);
    add(g, 'g:ACKER', 'Ackermann (share of true; below 0 anti)', -1, 1, 0.01);
    add(g, 'g:COMPLY', 'Steering compliance (deg per kN of side force)', 0, 0.3, 0.005, 57.29578 * 1000);
    add(g, 's:lowV0', 'Slow-corner aids: full below (km/h)', 20, 200, 1, 3.6);
    add(g, 's:lowV1', 'Slow-corner aids: gone above (km/h)', 40, 260, 1, 3.6);
    add(g, 's:turnV1', 'Slow-corner front bite: gone above (km/h)', 60, 300, 1, 3.6);
    add(g, 's:lowTurnThr', 'Slow-corner front bite: throttle takes (share)', 0, 1, 0.01);
    add(g, 's:lowGrip', 'Extra slow-corner grip, all wheels (aid, 0 = none)', 0, 0.4, 0.01);
    g = 'Tyres: grip against load (fitted curves)';
    for (const [k, n] of [['muYF', 'Front cornering'], ['muYR', 'Rear cornering'], ['muXF', 'Front braking/traction'], ['muXR', 'Rear braking/traction']]) {
      add(g, 's:' + k + ':0', n + ' grip: base \u03bc', 1, 3, 0.005);
      add(g, 's:' + k + ':1', n + ' grip: change per kN of load', -0.15, 0.05, 0.0005);
      add(g, 's:' + k + ':2', n + ' grip: change per kN\u00b2 of load', -0.005, 0.003, 0.00002);
    }
    g = 'Tyres: slip, stiffness & force curve';
    add(g, 's:kappaPk', 'Peak slip ratio braking/traction (%)', 4, 25, 0.1, 100);
    add(g, 's:pkQA', 'Peak slip angle growth with load (exponent)', 0, 0.6, 0.01);
    add(g, 'g:PK_QK', 'Peak slip ratio growth with load (exponent)', 0, 0.6, 0.01);
    add(g, 'g:PK_FZ', 'Reference load for the peak slips (N)', 1000, 12000, 50);
    add(g, 's:relaxF', 'Front relaxation length at the peak (m; slip build-up lag)', 0.02, 0.6, 0.005);
    add(g, 's:relaxR', 'Rear relaxation length at the peak (m)', 0.02, 0.6, 0.005);
    add(g, 'g:MF2.C', 'Force curve C: grip kept past the peak (lower keeps more)', 1.0, 2.0, 0.01);
    add(g, 'g:MF2.E', 'Force curve E: roundness of the knee', -2, 1, 0.01);
    add(g, 'g:SLIDE_K', 'Grip lost per m/s of sliding past the peak (per mille)', 0, 10, 0.05, 1000);
    add(g, 's:camThrF', 'Front camber thrust (share of load per rad)', 0, 1, 0.005);
    add(g, 's:camThrR', 'Rear camber thrust (share of load per rad)', 0, 1, 0.005);
    add(g, 'g:CAM_V0', 'Camber thrust fades in over the first (m/s)', 0.5, 10, 0.1);
    g = 'Tyres: pressure, camber & toe';
    add(g, 's:pColdF', 'Front cold pressure (psi)', 15, 30, 0.1);
    add(g, 's:pColdR', 'Rear cold pressure (psi)', 15, 30, 0.1);
    add(g, 's:pOptF', 'Front optimum hot pressure (psi)', 18, 32, 0.1);
    add(g, 's:pOptR', 'Rear optimum hot pressure (psi)', 18, 32, 0.1);
    add(g, 'g:P_ATM', 'Atmospheric pressure for the tyre gas law (psi; 14.7 at sea level)', 10, 16, 0.05);
    add(g, 's:camberF', 'Front static camber (deg)', -5, 1, 0.05);
    add(g, 's:camberR', 'Rear static camber (deg)', -5, 1, 0.05);
    add(g, 's:camberGain', 'Camber gain with body roll (deg per deg)', 0, 2, 0.01);
    add(g, 's:toeF', 'Front toe (deg, + out)', -1, 1, 0.01, D);
    add(g, 's:toeR', 'Rear toe (deg, + in)', -1, 1, 0.01, D);
    add(g, 'g:CAM_OPT_F', 'Earlier model: best front camber for grip (deg)', -5, 0, 0.05);
    add(g, 'g:CAM_OPT_R', 'Earlier model: best rear camber for grip (deg)', -5, 0, 0.05);
    g = 'Tyres: temperature, wear, graining';
    add(g, 'g:TBULK', 'Grip follows core temperature (share; rest surface)', 0, 1, 0.01);
    add(g, 'g:TW2_COLD.L', 'Grip lost far under the window (share)', 0, 0.6, 0.005);
    add(g, 'g:TW2_COLD.s2', 'Cold side width (\u00b0C\u00b2; higher = flatter)', 100, 8000, 25);
    add(g, 'g:TW2_HOT.L', 'Grip lost far over the window (share)', 0, 0.6, 0.005);
    add(g, 'g:TW2_HOT.s2', 'Hot side width (\u00b0C\u00b2)', 100, 12000, 25);
    add(g, 'g:TW_COLD.L', 'Earlier model: cold loss (share)', 0, 0.6, 0.005);
    add(g, 'g:TW_COLD.s2', 'Earlier model: cold width (\u00b0C\u00b2)', 100, 8000, 25);
    add(g, 'g:TW_HOT.L', 'Earlier model: hot loss (share)', 0, 0.6, 0.005);
    add(g, 'g:TW_HOT.s2', 'Earlier model: hot width (\u00b0C\u00b2)', 100, 8000, 25);
    add(g, 's:heatSlipR', 'Rear sliding heat (x front)', 0.3, 1.5, 0.01);
    add(g, 's:heatFlexR', 'Rear flexing heat (x front)', 0.3, 1.5, 0.01);
    add(g, 'g:REAR_AERO', 'Rear flex heat cut by the downforce share', 0, 1, 0.01);
    add(g, 's:wearF', 'Front wear rate (x)', 0, 3, 0.01);
    add(g, 's:wearR', 'Rear wear rate (x)', 0, 3, 0.01);
    add(g, 'g:TREAD_CAM', 'Tread zone spread from camber', 0, 0.6, 0.005);
    add(g, 'g:TREAD_FY', 'Tread zone spread from cornering force', 0, 1.5, 0.01);
    add(g, 'g:TREAD_SPREAD', 'Contact pressure spread across the tread (higher = more even)', 0.05, 1, 0.01);
    g = 'Tyres: tread strips & wear';
    add(g, 'g:TREAD_CROWN', 'Over-inflation crowns the middle strip (share per psi)', 0, 0.2, 0.002);
    add(g, 'g:TREAD_COND', 'Heat passed between neighbouring strips (per s)', 0, 2, 0.01);
    add(g, 'g:WEAR_K', 'Wear per joule of sliding work (x 1e-9, medium)', 1, 60, 0.1, 1e9);
    add(g, 'g:WEAR_T', 'Wear growth per degree over the window (%)', 0, 6, 0.05, 100);
    add(g, 'g:WEAR_T_LO', 'Wear on a cold tyre: at least (share of the rate)', 0.1, 1, 0.01);
    g = 'Tyres: flat spots';
    add(g, 'g:FLAT_LOCK', 'Locked: wheel turning under (share of road speed)', 0.05, 0.9, 0.01);
    add(g, 'g:FLAT_V', 'Locked: only above (m/s)', 0, 30, 0.5);
    add(g, 'g:FLAT_FULL', 'Full flat spot at extra patch wear (%)', 0.5, 20, 0.1, 100);
    add(g, 'g:FLAT_GRIP', 'Grip lost at full flat spot (%)', 0, 10, 0.1, 100);
    add(g, 'g:FLAT_FZ', 'Load ripple at full flat spot (%)', 0, 30, 0.5, 100);
    add(g, 'g:FLAT_VIB', 'Steering shake at full flat spot (N m per kingpin)', 0, 100, 1);
    g = 'Tyres: aquaplaning & rain';
    add(g, 'g:AQ_V', 'Compound clearing depths are at (km/h)', 100, 400, 1, 3.6);
    add(g, 'g:AQ_EXP', 'Clearing falls with speed (power)', 0, 1.5, 0.01);
    add(g, 'g:AQ_ON', 'Aquaplaning starts at (share of clearing depth)', 0.2, 2, 0.01);
    add(g, 'g:AQ_W', 'Aquaplaning complete over (share more)', 0.1, 3, 0.01);
    add(g, 'g:AQ_LOSS', 'Grip lost fully aquaplaning (%)', 0, 100, 1, 100);
    add(g, 'g:AQ_TREAD', 'Rain tyre clearing lost when worn out (%)', 0, 100, 1, 100);
    add(g, 'g:WET_COOL', 'Extra tread cooling on a fully wet track (x)', 0, 8, 0.05);
    add(g, 'g:WET_DRYHEAT', 'Rain tyre on a dry track: extra slip heat (x)', 0, 3, 0.01);
    add(g, 'g:RUBBER_PASS', 'Rubber laid on the line per car passing (per mille)', 0, 40, 0.1, 1000);
    add(g, 'g:RUBBER_WASH', 'Downpour washes the line back to green in (min)', 1, 120, 0.5, 1 / 60);
    g = 'Tyres: dirt & heat history';
    add(g, 'g:DIRT_PICK', 'Tyres fully dirty after (m of grass)', 2, 200, 1);
    add(g, 'g:DIRT_SHED', 'Dirt scrubs off over (m, e-folding)', 10, 1000, 5);
    add(g, 'g:DIRT_LOSS', 'Grip lost fully dirty: gravel (%)', 0, 40, 0.5, 100);
    add(g, 'g:DIRT_GRASS', 'Grip lost fully dirty: dry grass (%)', 0, 40, 0.5, 100);
    add(g, 'g:DIRT_MUD', 'Grip lost fully dirty: wet grass or mud (%)', 0, 40, 0.5, 100);
    add(g, 'g:MARB_PICK', 'Marbles stick to the tyres over (m, e-folding)', 5, 200, 1);
    add(g, 'g:MARB_SHED', 'Marbles come off over (m, e-folding)', 20, 1000, 5);
    add(g, 'g:MARB_LOSS', 'Grip lost fully covered in marbles (%)', 0, 30, 0.5, 100);
    add(g, 'g:COOK_OVER', 'Heat history counts above the window by (\u00b0C)', 0, 40, 0.5);
    add(g, 'g:COOK_K', 'Grip lost per root of 1000 K s cooked (%)', 0, 2, 0.01, 100);
    add(g, 'g:COOK_MAX', 'Grip lost to heat history at most (%)', 0, 30, 0.5, 100);
    add(g, 'g:GRAIN_LOSS', 'Graining: grip lost at full (share)', 0, 0.3, 0.005);
    add(g, 'g:GRAIN_COLD', 'Graining: starts this far under the window (\u00b0C)', 0, 40, 0.5);
    add(g, 'g:BLISTER_LOSS', 'Blistering: grip lost at full (share)', 0, 0.3, 0.005);
    add(g, 'g:BLISTER_HOT', 'Blistering: starts this far over the window (\u00b0C)', 5, 60, 0.5);
    for (const id of Object.keys(COMPOUNDS)) {
      const gg = 'Compound ' + COMPOUNDS[id].name;
      add(gg, 'g:CMP.' + id + '.mu', 'Grip (x)', 0.5, 1.3, 0.002);
      add(gg, 'g:CMP.' + id + '.wear', 'Wear rate (x)', 0, 4, 0.01);
      add(gg, 'g:CMP.' + id + '.topt', 'Window centre (\u00b0C)', 40, 140, 0.5);
      add(gg, 'g:CMP.' + id + '.warm', 'Warm-up speed (x)', 0.2, 3, 0.01);
      add(gg, 'g:CMP.' + id + '.wl', 'Wet grip loss (linear)', 0, 1, 0.005);
      add(gg, 'g:CMP.' + id + '.wq', 'Wet grip loss (thin film, squared)', 0, 1, 0.005);
      add(gg, 'g:CMP.' + id + '.aq', 'Water cleared before aquaplaning (mm)', 0, 6, 0.05);
    }
    const SN = []; for (const k in SURF) SN[SURF[k]] = k.charAt(0) + k.slice(1).toLowerCase();
    SURF_PROPS.forEach((p, i) => {
      if (!p) return;
      const gg = 'Surface ' + (SN[i] || i);
      add(gg, 'g:SURF.' + i + '.mu', 'Grip (x)', 0.1, 1.3, 0.005);
      add(gg, 'g:SURF.' + i + '.roll', 'Rolling resistance (share of load)', 0, 0.8, 0.001);
      if (p.dig != null) add(gg, 'g:SURF.' + i + '.dig', 'Ploughing drag on a sideways wheel (share of load)', 0, 1, 0.005);
    });
    g = 'Earlier (classic) tyre model and helpers';
    add(g, 's:mu', 'Base grip \u03bc (classic car; also its steering assist grip)', 1, 2.6, 0.005);
    add(g, 's:muLoadK', 'Load sensitivity', 0, 0.4, 0.002);
    add(g, 's:Fz0', 'Load sensitivity reference load (N)', 1000, 10000, 50);
    add(g, 's:muX', 'Braking/traction grip against cornering (x)', 0.7, 1.4, 0.005);
    add(g, 's:muRear', 'Rear grip (x front)', 0.8, 1.3, 0.005);
    add(g, 's:alphaPk', 'Peak slip angle (deg)', 3, 12, 0.05, D);
    add(g, 's:relax', 'Relaxation length (m)', 0.05, 1, 0.005);
    add(g, 'g:CAMBER_THRUST', 'Camber thrust (share of load per rad)', 0, 1.5, 0.01);
    add(g, 'g:MF_X.C', 'Force curve C, braking/traction', 1, 2, 0.01);
    add(g, 'g:MF_X.E', 'Force curve E, braking/traction', -2, 1, 0.01);
    add(g, 'g:MF_Y.C', 'Force curve C, cornering', 1, 2, 0.01);
    add(g, 'g:MF_Y.E', 'Force curve E, cornering', -2, 1, 0.01);
    g = 'Damage: broken corners & flats';
    add(g, 'g:STUB_DROP', 'Corner drop before the upright touches (mm)', 10, 200, 1, 1000);
    add(g, 'g:STUB_K', 'Upright contact stiffness (kN/m)', 50, 2000, 10, 1e-3);
    add(g, 'g:STUB_C', 'Upright contact damping (N s/m)', 500, 30000, 100);
    add(g, 'g:STUB_MU', 'Upright scraping friction', 0.1, 1.2, 0.01);
    add(g, 'g:FLAT_KT', 'Flat tyre carcass stiffness (kN/m)', 10, 300, 1, 1e-3);
    add(g, 'g:FLAT_ROLL', 'Flat tyre rolling resistance (share of load)', 0, 0.3, 0.002);
    g = 'Steering torque (force feedback source)';
    add(g, 'g:FFBK.trail', 'Pneumatic trail at 5 kN load (mm)', 0, 100, 0.5, 1000);
    add(g, 'g:FFBK.slide', 'Pneumatic trail fully gone at this share of peak slip', 0.5, 3, 0.01);
    add(g, 'g:FFBK.tneg', 'Pneumatic trail when sliding (share; below 0 pulls in)', -0.6, 0.3, 0.01);
    add(g, 'g:FFBK.mech', 'Mechanical (caster) trail (mm)', 0, 80, 0.5, 1000);
    add(g, 'g:FFBK.scrub', 'Scrub radius (mm; braking and drive tug)', -40, 60, 0.5, 1000);
    add(g, 'g:FFBK.jack', 'Kingpin and caster weight centring (mm)', 0, 60, 0.5, 1000);
    add(g, 'g:FFBK.ratio', 'Steering ratio override (0 = the wheel rotation over the lock)', 0, 20, 0.1);
    add(g, 'g:FFBK.assist', 'Power steering: share of the effort it takes at low force', 0, 0.95, 0.01);
    add(g, 'g:FFBK.boost', 'Power steering: most it can take off (Nm at the rim)', 1, 80, 0.5);
    g = 'Assists: ABS and traction control levels';
    for (let i = 1; i < AIDS.absShare.length; i++) add(g, 'g:AIDS.absShare.' + i, 'ABS level ' + i + ': braking slip allowed (share of peak)', 0.3, 2.5, 0.01);
    for (let i = 1; i < AIDS.tcShare.length; i++) add(g, 'g:AIDS.tcShare.' + i, 'TC level ' + i + ': rear slip allowed (share of peak)', 0.3, 3, 0.01);
    add(g, 'g:AIDS.absRear', 'ABS: rears held to (x the fronts\u2019 share)', 0.5, 1.2, 0.01);
    add(g, 'g:AIDS.absBand', 'ABS: pressure starts easing this far below the target (share)', 0.02, 0.5, 0.005);
    add(g, 'g:AIDS.absFloor', 'ABS: least brake pressure kept (share)', 0, 0.6, 0.01);
    add(g, 'g:AIDS.absDrop', 'ABS: pressure release rate (per s)', 5, 200, 1);
    add(g, 'g:AIDS.absBack', 'ABS: pressure reapply rate (per s)', 1, 80, 0.5);
    add(g, 'g:AIDS.absWet', 'ABS: reapply rate on a wet track (x dry)', 0.1, 1, 0.01);
    add(g, 'g:AIDS.tcFloor', 'TC: least engine torque kept (share)', 0, 0.8, 0.01);
    add(g, 'g:AIDS.tcCut', 'TC: torque cut rate (per s)', 1, 60, 0.5);
    add(g, 'g:AIDS.tcBack', 'TC: torque return rate (per s)', 0.5, 30, 0.1);
    add(g, 'g:AIDS.tcWet', 'TC: torque return on a wet track (x dry)', 0.1, 1, 0.01);
    add(g, 'g:AIDS.tcWetK', 'TC: slip allowed tightened when flooded (share)', 0, 0.5, 0.01);
    add(g, 'g:AIDS.tcBeta6', 'TC: body slip that counts as stepping out, level 6 (deg)', 0.5, 15, 0.1, D);
    add(g, 'g:AIDS.tcBetaStep', 'TC: that body slip smaller per level above 6 (deg)', 0, 3, 0.05, D);
    g = 'Steering assist (keys, pad, mouse, touch)';
    add(g, 'g:SAS.kfKeys', 'Keys: front slip at full input (share of peak)', 0.5, 1.5, 0.01);
    add(g, 'g:SAS.kfPad', 'Stick, mouse, touch: front slip at full input (share of peak)', 0.5, 1.5, 0.01);
    add(g, 'g:SAS.kfStab', 'Arcade stability: front slip at full input (share of peak)', 0.5, 1.5, 0.01);
    add(g, 'g:SAS.yawK', 'Yaw guard: allowed yaw rate (x steady-state grip limit)', 0.8, 2, 0.01);
    add(g, 'g:SAS.yawCut', 'Yaw guard: steering taken off per unit of excess (x)', 0, 8, 0.05);
    add(g, 'g:SAS.self', 'Self-steer toward the rear axle\u2019s travel (x)', 0, 2, 0.01);
    add(g, 'g:SAS.selfDamp', 'Self-steer: yaw damping (share of yaw rate x wheelbase / speed)', 0, 2, 0.01);
    add(g, 'g:SAS.selfMax', 'Self-steer: most angle (deg)', 0, 30, 0.1, D);
    add(g, 'g:SAS.catch0', 'Slide catch: starts at rear slip (x its peak)', 0.5, 3, 0.01);
    add(g, 'g:SAS.catch1', 'Slide catch: full at rear slip (x its peak)', 0.6, 4, 0.01);
    add(g, 'g:SAS.stabSelf', 'Arcade stability: self-steer kept at full input (share)', 0, 1, 0.01);
    g = 'Steering input (keys, pad, rack)';
    add(g, 'g:SIN.rise', 'Key: centre to full input (s, at the reference speed)', 0.05, 0.8, 0.005);
    add(g, 'g:SIN.ret', 'Key: back to centre on release (s)', 0.03, 0.5, 0.005);
    add(g, 'g:SIN.tau', 'Key: S-curve smoothing time (s)', 0, 0.2, 0.002);
    add(g, 'g:SIN.slowK', 'Key: turn-in quicker in slow corners (x rate)', 0.5, 2.5, 0.01);
    add(g, 'g:SIN.fastK', 'Key: turn-in slower at speed (x rate)', 0.3, 1.5, 0.01);
    add(g, 'g:SIN.slowV', 'Key: slow-corner rate up to (km/h)', 20, 150, 1);
    add(g, 'g:SIN.fastV', 'Key: high-speed rate from (km/h)', 100, 320, 1);
    add(g, 'g:SIN.padTau', 'Stick: smoothing time (s)', 0, 0.2, 0.002);
    add(g, 'g:SIN.rot', 'Keys and pad: steering wheel rotation they stand for (deg lock to lock)', 180, 1080, 10);
    add(g, 'g:SIN.rimRate', 'Keys and pad: fastest rack, as hands at the rim (deg/s)', 200, 2500, 10);
    g = 'Tyres: relaxation (transient lag)';
    add(g, 'g:RELAX_SMALL', 'Lag at small slip (x the length at the peak)', 1, 4, 0.05);
    add(g, 'g:RELAX_FZ', 'Load where the relaxation lengths hold (N)', 1000, 10000, 50);
    add(g, 'g:RELAX_PTY2', 'Lag growth with load saturates at (x that load)', 0.5, 5, 0.05);
    add(g, 'g:RELAX_V0', 'Lag floor speed (m/s; keeps a slow wheel responsive)', 0.5, 10, 0.1);
    g = 'World';
    add(g, 'g:RHO', 'Air density (kg/m\u00b3)', 0.9, 1.4, 0.005);
    add(g, 'g:GRAV', 'Gravity (m/s\u00b2)', 5, 15, 0.01);
    // defaults, keys and readers
    TUNE.forEach(finishTune);
  }
  function finishTune(t) {
    const a = t.key.split(':');
    t.kind = a[0]; t.f = a[1]; t.i = a.length > 2 ? +a[2] : -1;
    t.id = 'px_' + t.key.replace(/[:.]/g, '_');
    t.base = t.kind === 'g' ? getGlobal(t.f) : t.f === 'pwr' ? SPEC.pwr[t.i][1] : t.i >= 0 ? SPEC[t.f][t.i] : SPEC[t.f];
    t.def = +(t.base * t.sc).toPrecision(6);
  }
  // values of another part of the game for the same panel: the numbers in obj, known as name.
  // rows: [field, label, least, most, step, the panel's unit against obj's (1)]
  function addTunes(group, name, obj, rows) {
    GOBJ[name] = obj;
    for (const [field, label, min, max, step, sc = 1] of rows) {
      const t = { group, key: 'g:' + name + '.' + field, label, min, max, step, sc };
      finishTune(t);
      TUNE.push(t);
    }
  }
  // a spec value with its delta: the car's base value (or one the curated rows above set) plus (panel - default) / sc
  function tuneSpec(c, P, D) {
    const sp = c.spec;
    for (const t of TUNE) {
      if (t.kind !== 's') continue;
      const v = P[t.id], d0 = D[t.id];
      if (v == null || d0 == null || v === d0) continue;
      const dl = (v - d0) / t.sc;
      if (t.f === 'pwr') { if (sp.pwr && sp.pwr[t.i]) { if (sp.pwr === c._baseSpec.pwr) sp.pwr = sp.pwr.map(p => p.slice()); sp.pwr[t.i][1] = Math.max(0, sp.pwr[t.i][1] + dl); } }
      else if (t.i >= 0) { if (Array.isArray(sp[t.f]) && sp[t.f][t.i] != null) sp[t.f][t.i] += dl; }
      else if (typeof sp[t.f] === 'number') sp[t.f] += dl;
    }
  }
  function tuneGlobals(P, D) {
    for (const t of TUNE) {
      if (t.kind !== 'g') continue;
      const v = P && P[t.id], d0 = D && D[t.id];
      setGlobal(t.f, v != null && d0 != null ? t.base + (v - d0) / t.sc : t.base);
    }
  }
  // geometry and the static spring compression follow the spec (wheelbase, weight split, tracks, mass, springs)
  const geoSig = c => { const s = c.spec; return [s.wb, s.cgFront, s.trackF, s.trackR, s.mass, s.kF, s.kR, s.kHF, s.kHR, s.mHubF, s.mHubR, s.kTF, s.kTR, s.kTPF, s.kTPR, s.pTF, s.pTR].join(); };
  function rederive(c, was) {
    if (geoSig(c) === was) return;
    const sp = c.spec, m = sp.mass + (c.fuel || 0);
    c.lf = sp.wb * (1 - sp.cgFront); c.lr = sp.wb * sp.cgFront;
    const tf = sp.trackF / 2, trr = sp.trackR / 2, pos = [[c.lf, -tf], [c.lf, tf], [-c.lr, -trr], [-c.lr, trr]];
    c.wheels.forEach((w, k) => {
      w.x = pos[k][0]; w.y = pos[k][1]; if (w.x0 != null) { w.x0 = w.x; w.y0 = w.y; }
      restCorner(c, w, m);
    });
  }
  const tuneState = { vals: null, defs: null, scope: 'player' };
  const D2R = Math.PI / 180;
  function cloneSpec(s) {
    const o = Object.assign({}, s);
    for (const k of ['muYF', 'muYR', 'muXF', 'muXR', 'gears', 'pCold', 'kGear', 'iceGear']) if (Array.isArray(s[k])) o[k] = s[k].slice();
    return o;
  }
  function applyTune(c, vals, defs) {
    if (!c || !c.spec || !vals || !defs) return;
    if (!c._baseSpec) c._baseSpec = cloneSpec(c.spec);
    const b = c._baseSpec, sp = c.spec, P = vals, D = defs, was = geoSig(c);
    Object.assign(sp, cloneSpec(b)); // (from the base each time, so no value compounds)
    const d = k => (P[k] != null && D[k] != null) ? (P[k] - D[k]) : 0;
    const m = k => (P[k] != null && D[k]) ? (P[k] / D[k]) : 1;
    // steering & turn-in
    sp.lockF = U.clamp(b.lockF + d('physLock') * D2R, 0.22, 0.65);
    sp.steerRateMul = P.physSteerRate != null ? P.physSteerRate : 1;
    sp.steerRateLow = U.clamp(b.steerRateLow + d('physSteerLow'), 0.8, 3.0);
    sp.steerCapMul = P.physSteerCap != null ? P.physSteerCap : 1;
    sp.lowTurn = U.clamp((b.lowTurn || 0) + d('physLowTurn'), 0, 0.5);
    // tyre grip & balance
    const gF = P.physGripF != null ? P.physGripF : 1, gR = P.physGripR != null ? P.physGripR : 1;
    const lS = P.physLoadSens != null ? P.physLoadSens : 1;
    if (b.muYF) {
      sp.muYF = [b.muYF[0] * gF, b.muYF[1] * gF * lS, b.muYF[2] * gF * lS];
      sp.muXF = [b.muXF[0] * gF, b.muXF[1] * gF * lS, b.muXF[2] * gF * lS];
      sp.muYR = [b.muYR[0] * gR, b.muYR[1] * gR * lS, b.muYR[2] * gR * lS];
      sp.muXR = [b.muXR[0] * gR, b.muXR[1] * gR * lS, b.muXR[2] * gR * lS];
    } else {
      sp.mu = b.mu * gF;
      sp.muRear = b.muRear * (gR / Math.max(0.1, gF));
      sp.muLoadK = b.muLoadK * lS;
    }
    if (b.alphaPkF) {
      sp.alphaPkF = U.clamp(b.alphaPkF + d('physSlipF') * D2R, 0.05, 0.22);
      sp.alphaPkR = U.clamp(b.alphaPkR + d('physSlipR') * D2R, 0.05, 0.22);
    } else {
      sp.alphaPk = U.clamp(b.alphaPk + d('physSlipF') * D2R, 0.05, 0.22);
    }
    // aero
    sp.ClA = U.clamp(b.ClA * m('physDownforce'), 1.5, 8.0);
    sp.aeroBal = U.clamp(b.aeroBal + d('physAeroBal') / 100, 0.25, 0.65);
    sp.aeroMig = U.clamp((b.aeroMig || 0) + d('physAeroMig') / 100, -0.1, 0.18);
    sp.CdA = U.clamp(b.CdA * m('physDrag'), 0.5, 2.0);
    // suspension & roll balance
    sp.arbF = U.clamp(b.arbF + d('physArbF') * 1000, 5000, 250000);
    sp.arbR = U.clamp(b.arbR + d('physArbR') * 1000, 5000, 250000);
    sp.kF = U.clamp(b.kF + d('physSpringF') * 1000, 30000, 350000);
    sp.kR = U.clamp(b.kR + d('physSpringR') * 1000, 30000, 350000);
    sp.cgFront = U.clamp(b.cgFront + d('physCgFront') / 100, 0.38, 0.54);
    // differential
    sp.diffCoast = U.clamp(b.diffCoast + d('physDiffCoast') / 100, 0, 1);
    sp.diffPower = U.clamp(b.diffPower + d('physDiffPower') / 100, 0, 1);
    sp.diffPre = U.clamp(b.diffPre + d('physDiffPre'), 0, 300);
    // brakes & power & mass
    sp.brakeMax = U.clamp(b.brakeMax * m('physBrakeMax'), 15000, 55000);
    sp.brakeBias = U.clamp(b.brakeBias + d('physBrakeBias') / 100, 0.45, 0.72);
    if (b.phys === 'v2') sp.brakeMigP = U.clamp((b.brakeMigP || 0) + d('physBrakeMig') / 100, 0, 0.12);
    else sp.brakeMig = U.clamp((b.brakeMig || 0) + d('physBrakeMig') / 100, 0, 0.15);
    sp.power = b.power * (P.physPower != null ? P.physPower : 1);
    sp.mass = U.clamp(b.mass + d('physMass'), 600, 1000);
    tuneSpec(c, P, D);
    rederive(c, was);
  }
  // (in a multiplayer race everybody drives the game's own physics: of a player's own values only how the wheel feels and
  // how keys and stick turn it, never the cars or the world. The race built last says which: a value changed in the panel
  // while a multiplayer race loads or runs waits for the next race of one's own)
  const OWN_FEEL = /^px_g_(FFBK|SIN)_/;
  function applyTuneAll(race, vals, defs, scope) {
    if (vals && defs) { tuneState.vals = vals; tuneState.defs = defs; if (scope) tuneState.scope = scope; }
    else if (race) tuneState.net = !!(race.cfg && (race.cfg.net || race.cfg.std));
    const net = !!tuneState.net;
    if (tuneState.vals && tuneState.defs) tuneGlobals(net ? Object.fromEntries(Object.entries(tuneState.vals).filter(([k]) => OWN_FEEL.test(k))) : tuneState.vals, tuneState.defs);
    if (!race || !race.cars || !tuneState.vals || !tuneState.defs) return;
    const sc = net ? '' : scope || tuneState.scope || 'player';
    for (const c of race.cars) {
      if (!net && (sc === 'all' || c === race.player)) applyTune(c, tuneState.vals, tuneState.defs);
      else if (c._baseSpec) { const was = geoSig(c); Object.assign(c.spec, cloneSpec(c._baseSpec)); rederive(c, was); }
    }
  }

  F1.Car = { addClass, CLASSES, ALL_COMPOUNDS, paceKey, KIT, kitOf, baseSpec, compoundOf, marbZone, marbAcross, SPEC, SPEC_CLASSIC, PHYSICS, DEFAULT_PHYSICS, specOf, COMPOUNDS, toptOf, tempGrip, ERS_MODES, SURF_PROPS, makeCar, warmNum, lateFields, isLate, place, step, follow, shift, steerLimit, steerAssisted, analogBrake, keyEase, latAccMax, aidLevels, AIDS, keySteer, keyBrake, padSteer, steerRatio, SIN, powerFrac, setTyreTemp, syncWheels, applyTune, applyTuneAll, addTunes, tuneState, TUNE, getGlobal, setGlobal, RHO, GRAV, hotPress, blanketToCold, freshTyres, washRubber };
  F1.Car.WAKE = WAKE;
})(typeof window !== 'undefined' ? window : globalThis);
