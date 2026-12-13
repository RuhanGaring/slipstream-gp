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
  const SPEC_CLASSIC = {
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
    pColdF: 21.5, pColdR: 19.5, pOptF: 25.5, pOptR: 23.5, camberF: -3.2, camberR: -2.0, camberGain: 0.8,
    // the car setup's own effects (js/setup.js): static toe against the base car (rad, front out and
    // rear in), tyre wear and heat from camber and toe, and each wheel's cold pressure if set apart
    toeF: 0, toeR: 0, wearF: 1, wearR: 1, pCold: null, toeGain: 0,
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
    diffPre: 80, diffPower: 0.35, diffCoast: 0.25, diffK: 200,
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
    diffPre: 0, diffPower: 0.18, diffCoast: 0.25, lockF: 0.40, steerRateLow: 1.75,
    gears: [11.756, 9.665, 8.091, 6.959, 6.169, 5.521, 5.042, 4.639], rpmPeak: 10500, rpmLimit: 13000, rpmShift: 11500,
    pwr: [[4000, 0.394], [5000, 0.542], [6000, 0.681], [7000, 0.776], [8000, 0.865], [9000, 0.933], [10000, 0.987], [10500, 1], [11000, 0.992], [11500, 0.98], [12000, 0.932], [12500, 0.815], [13000, 0.628], [13500, 0.378], [14000, 0.212]],
    // (the reference's base 0.56 plus its balance maps' offset: 0.59 at full pedal, which a 1.7 g stop at low speed
    // needs for the fronts to lock first; 0.03 rearward as the pedal comes off)
    brakeMax: 33600, brakeBias: 0.59, brakeMig: 0, brakeMigP: 0.02,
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
  // the default car is the overhaul (owner, 2026-12-02); the classic one only when a race asks for it (cfg.phys 'classic')
  const SPEC = Object.assign({}, SPEC_CLASSIC, SPEC_V2);
  const muFit = (c3, Fz) => { const q = Math.min(16, Math.max(0.06, Fz / 1000)); return c3[0] + c3[1] * q + c3[2] * q * q; };
  // grip against camber (degrees), the reference's shape: a gain peaking at camOpt, less for positive camber
  function camberGrip(cam, front) {
    if (cam <= 0) { const x = -cam / (front ? 2.5 : 2.25); return 1 + (front ? 0.054 : 0.042) * x * Math.exp(1 - x); }
    return 1 - 0.02 * (1 - Math.exp(-cam / 0.7)) - 0.0024 * cam;
  }
  // grip against temperature, flatter than the current model's (the reference: 1 per cent 12 degrees off
  // the window, 2 at 20, 5 at 37 hot or 32 cold, levelling at 11 to 14 per cent far off)
  const TW2_COLD = { L: 0.115, s2: 1850 }, TW2_HOT = { L: 0.14, s2: 5200 };
  function tempGrip2(dT) { const w = dT < 0 ? TW2_COLD : TW2_HOT; return 1 - w.L * (1 - Math.exp(-dT * dT / w.s2)); }
  // carbon brakes' bite against temperature, the reference's curve
  const BRAKE2_T = [0, 400, 950, 1150, 1600], BRAKE2_E = [0.625, 1, 1, 0.932, 0.386];
  function brakeEff2(t) {
    if (t <= 0) return BRAKE2_E[0];
    for (let i = 1; i < BRAKE2_T.length; i++) if (t < BRAKE2_T[i]) return BRAKE2_E[i - 1] + (BRAKE2_E[i] - BRAKE2_E[i - 1]) * (t - BRAKE2_T[i - 1]) / (BRAKE2_T[i] - BRAKE2_T[i - 1]);
    return Math.max(0.3, BRAKE2_E[BRAKE2_E.length - 1] - (t - 1600) / 2000);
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
  let CAMBER_THRUST = 0.6, BRAKE_TO_TYRE = 0.0012, CAM_OPT_F = -2.5, CAM_OPT_R = -1.5;
  // Steering geometry of the front wheels. Each front wheel turns about a kingpin axis leaning back
  // by CASTER and in by KPI (degrees; F1 25's handling file has 9.5 and 17), so steering also leans and
  // lifts it:
  //  - camber: caster leans the outside wheel's top into the turn and the inside wheel's out, by about
  //    CASTER x sin(steer); kingpin inclination leans both tops outward by KPI x (1 - cos(steer));
  //  - jacking: about the caster axis the inside wheel is pushed down and the outside one rises
  //    relative to the body, by TRAIL x sin(steer) (TRAIL, m: where the axis meets the road ahead of
  //    the contact patch). Through the springs that moves load onto the inside front and the outside
  //    rear (the diagonal: why touring cars lift an inside rear wheel), which shares the front's load
  //    more evenly and helps it turn in slow corners;
  //  - Ackermann: the inside wheel turns ACKER of the true Ackermann difference more than the outside
  //    one (F1 runs it slightly reversed, so the loaded outside tyre takes more slip angle).
  // (steerGeometry sets each front wheel's angle w.dl, camber change w.steerCam and lift w.jack.)
  let CASTER = 9.5, KPI = 17, TRAIL = 0.02, ACKER = -0.15;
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
    const d = c.steer, ad = Math.abs(d), sd = Math.sin(ad), cd = Math.cos(d);
    for (let k = 0; k < 2; k++) {
      const w = c.wheels[k];
      const inner = d !== 0 && Math.sign(w.y) === Math.sign(d) ? 1 : -1;
      w.dl = d + Math.sign(w.y) * ACKER * sp.trackF * d * d / (2 * sp.wb);
      w.steerCam = (inner > 0 ? CASTER : -CASTER) * sd + KPI * (1 - cd);
      w.jack = d === 0 ? 0 : -inner * TRAIL * sd; // (body lower over the inside wheel: more load on it)
    }
  }
  let TREAD_CAM = 0.16, TREAD_FY = 0.55, TREAD_SPREAD = 0.45;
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
  // The most a car may recover in a lap is set per circuit by the FIA (5 MJ at Monza, 6 in Austria,
  // 8 in Melbourne, up to 9 where the stops are many): tr.harvestCap, js/raceline.js harvestCapOf;
  // HARVEST_LAP where a circuit has none. Overtake mode adds HARVEST_OT to that lap's allowance. On a
  // lift the regeneration's drag on the rear axle is held to LIFT_GRIP of the rears' grip: at speed the
  // downforce leaves room for the full 350 kW, a lift in a slower corner takes less; and it eases off
  // as the rears use their grip sideways.
  // (feedback 2026-11-30 from an F1 sim racer: a lift in 8th should put some 30 per cent of the store
  // back in 4 seconds; it put 22. The drag cap was a flat 4.2 kN, short of 350 kW below 300 km/h, and
  // any steer over 6 degrees cut it off.)
  let SOC0 = 0.85; // (the battery's charge at the start)
  // the steering's own geometry for the steering torque (c.steerT, force feedback): trail (m) of the pneumatic
  // trail at 5 kN, slide: the combined slip (1 = the peak) where it is gone, tneg: its floor sliding (share),
  // mech: mechanical (caster) trail, m; scrub: scrub radius, m; jack: centring from kingpin lean and caster, m;
  // ratio: steering wheel turns per road wheel turn; assist: the power steering's share
  const FFBK = { trail: 0.035, slide: 1.25, tneg: -0.12, mech: 0.024, scrub: 0.012, jack: 0.01, ratio: 6.5, assist: 0.72 };
  // how the charge is used and made (the F7 panel's 'ERS: charge and deploy logic'): deployment fades from topV (km/h)
  // over topW (Overtake: otTopV, otTopW) and reaches full at deployFull of the pedal; Overtake may drain to otFloor
  // (fading over otBand); super-clipping on a near-flat battery harvests sclipP (W) above sclipV; end-of-straight
  // clipping takes up to eclipP over eclipRamp km/h past the mode's top, the pedal past eclipThr and the charge under
  // eclipSoc; part-throttle charging under partThr of the pedal above partV km/h; lift-off harvest from liftV km/h
  // (full at twice that), eased as the rears use more than 1 - liftSide sideways; the most regen torque at the axle
  // regenT (Nm); engine braking ebT (Nm at the axle); drive: the driveline's efficiency
  const E2 = { topV: 345, topW: 55, otTopV: 355, otTopW: 18, deployFull: 0.97, otFloor: 0.03, otBand: 0.1, sclipP: 200000, sclipV: 270,
    eclipP: 250000, eclipRamp: 35, eclipThr: 0.85, eclipSoc: 0.9, partThr: 0.9, partV: 60, liftV: 40, liftSide: 0.4, regenT: 3600, ebT: 550, drive: 0.93 };
  let HARVEST_LAP = 7.0e6, HARVEST_OT = 0.5e6, DEPLOY_MIN = 0.03, ETA = 0.95, LIFT_GRIP = 0.45;
  // Energy modes (the driver's choice, c.ersMode). floor and band: the charge below which deployment
  // is metered back (it reaches nothing at floor, full at floor + band); deploy: a cap on it; clip:
  // the charge below which the car super-clips at speed; part: the charge below which part throttle
  // (under 90 per cent) recharges instead of deploying, the engine running harder than the pedal asks
  // and the MGU-K taking the difference; lift: how hard it harvests lifting off; top: the speed (km/h)
  // from which it clips at the end of a straight.
  const ERS_MODES = [
    { id: 'balanced', name: 'BALANCED', floor: 0.3, band: 0.25, deploy: 1, clip: 0.3, part: 0.4, lift: 1, top: 285 },
    { id: 'hotlap', name: 'HOTLAP', floor: 0.03, band: 0.08, deploy: 1, clip: 0.04, part: 0, lift: 0.8, top: 0 },
    { id: 'charge', name: 'CHARGE', floor: 0.45, band: 0.3, deploy: 0.45, clip: 0.6, part: 1.01, lift: 1, top: 250 },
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
  const harvestCap = (c, tr) => ((tr && tr.harvestCap) || HARVEST_LAP) + (c.otLap === c.lap ? HARVEST_OT : 0);

  const COMPOUNDS = {
    // wl / wq: grip lost as the track gets wet, linearly and quadratically (aquaplaning). A slick
    // is at its best dry and falls apart in the rain; the intermediate is best on a damp track and
    // the full wet in standing water. wet: 1 marks the rain tyres (they wear fast on a dry track).
    S: { id: 'S', name: 'SOFT', color: '#ff2d2d', mu: 1.0, wear: 1.7, topt: 98, warm: 1.25, wl: 0.45, wq: 0.2 },
    M: { id: 'M', name: 'MEDIUM', color: '#ffd400', mu: 0.972, wear: 1.0, topt: 104, warm: 1.0, wl: 0.45, wq: 0.2 },
    H: { id: 'H', name: 'HARD', color: '#f2f2f2', mu: 0.945, wear: 0.58, topt: 110, warm: 0.8, wl: 0.45, wq: 0.2 },
    I: { id: 'I', name: 'INTER', color: '#2bd66b', mu: 0.90, wear: 1.15, topt: 78, warm: 1.1, wl: 0.12, wq: 0.12, wet: 1 },
    W: { id: 'W', name: 'WET', color: '#2b7bff', mu: 0.80, wear: 0.8, topt: 66, warm: 1.1, wl: 0.02, wq: 0.06, wet: 1 },
  };
  // grip multiplier of a compound on a track that is `wet` (0 dry to 1 flooded)
  function wetGrip(cp, wet) { return wet > 0 ? Math.max(0.15, 1 - cp.wl * wet - cp.wq * wet * wet) : 1; }
  // the road surfaces: kerbs and paint turn to ice in the rain, grass and gravel get greasy
  function surfWet(surf, wet) {
    return wet > 0 ? (surf === SURF.KERB ? 1 - 0.3 * wet : surf === SURF.GRASS || surf === SURF.GRAVEL ? 1 - 0.18 * wet : 1 - 0.04 * wet) : 1;
  }

  function makeCar(opts) {
    const classic = opts.phys === 'classic' || !!(opts.spec && opts.spec.phys === 'classic');
    const spec = Object.assign({}, classic ? SPEC_CLASSIC : SPEC, opts.spec || {});
    if (classic) delete spec.phys;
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
      assist: Object.assign({ abs: true, tc: 1, autoGear: true, stability: 0, steerAssist: 1, gripMul: 1, tyreSim: true, damage: true }, opts.assist || {}),
      compound: COMPOUNDS[opts.compound || 'M'],
      fuel: opts.fuel != null ? opts.fuel : spec.fuelMax * 0.5,
      wingDmg: 0, // 0..1 front wing damage
      dragMul: 1, dfMul: 1, drsOpen: false, aeroX: false, xm: 0,
      limiter: false, limitSpeed: 80 / 3.6,
      loc: { i: -1, s: 0, d: 0 },
      wheels: [],
      surfMask: 0, onKerb: 0, offTrack: 0, sparks: 0,
      steerT: 0, ffbN: 0, ffbBuf: new Float32Array(16), // (steering column torque, N m, and the last 16 steps of it: js/ffb.js)
      slipLat: 0, slipLong: 0,
      // vertical model (relative to the road plane under the car)
      zh: 0, zhv: 0, pitch: 0, pitchv: 0, roll: 0, rollv: 0, rhF: spec.rh0F, rhR: spec.rh0R, ahF: spec.rh0F, ahR: spec.rh0R, aeroG: 1, chq: new Float64Array(Q_N), chqN: 0, bottoming: 0,
      soc: SOC0, deploy: 0, harvest: 0, overtake: false, tcMod: 1, Fsum: [0, 0],
    };
    const tf = spec.trackF / 2, trr = spec.trackR / 2;
    const pos = [[lf, -tf], [lf, tf], [-lr, -trr], [-lr, trr]]; // FL FR RL RR (x fwd, y right)
    for (let k = 0; k < 4; k++) {
      const front = k < 2;
      c.wheels.push({
        x: pos[k][0], y: pos[k][1], front, Fz: 0, alpha: 0, Fx: 0, Fy: 0, kappa: 0, omega: 0,
        slide: 0, lock: 0, spin: 0, surf: SURF.ASPHALT, temp: 85, tS: 85, tC: 85, wear: 0, wz: [0, 0, 0], grain: 0, blister: 0, wx: 0, wy: 0,
        press: spec.pCold ? spec.pCold[k] : front ? spec.pColdF : spec.pColdR, camber: front ? spec.camberF : spec.camberR,
        brakeT: 300, bmod: 1, comp: 0, road: 0, roadPrev: 0, roadF: 0, zw: 0, mk: 0,
        // (the hub: its height zu and speed vu against its place at rest, m and m/s; d0 the tyre's squash at
        // rest, m; Fs the suspension's push on the body, N)
        zu: 0, vu: 0, d0: 0, Fs: 0, pack: 0,
      });
    }
    settle(c);
    return c;
  }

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

  function setTyreTemp(w, t) { w.temp = w.tS = w.tC = t; }
  // wheels rolling at the car's speed (after the car is moved or launched by code)
  function syncWheels(c) { const u = c.vx * Math.cos(c.h) + c.vy * Math.sin(c.h); for (const w of c.wheels) { w.omega = u / c.spec.R; w.kappa = 0; } }

  function place(c, x, y, h) {
    c.x = x; c.y = y; c.h = h; c.vx = c.vy = c.r = 0; c.u = c.v = c.speed = 0;
    c.steer = 0; c.gear = 1; c.rpm = c.spec.rpmIdle; c.ax = c.ay = 0;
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

  // Grip-limited steering angle at the current speed, for human drivers.
  function steerLimit(c) {
    const sp = c.spec;
    const v = Math.max(4, Math.abs(c.u));
    const down = 0.5 * RHO * sp.ClA * v * v;
    const aMax = sp.mu * c.assist.gripMul * (GRAV + down / (sp.mass + c.fuel));
    const kin = Math.atan(sp.wb * aMax / (v * v));
    // (the front tyres' own peak at their load, js tyre step w.aPk: since the peak moved with the load
    // a light front in a slow corner peaks at three quarters of SPEC's alphaPk, and a cap from the fixed
    // value sent keys and pads well past it, the fronts scrubbing wide)
    const W = c.wheels, peakAlpha = W && W[0].aPk && W[1].aPk ? (W[0].aPk + W[1].aPk) / 2 : sp.alphaPk;
    // assisted: stop short of peak front slip, which keeps the rear planted on a keyboard (all or
    // nothing). With analogue steering (mouse, stick) the driver modulates the angle, and a cap
    // at 60 % of the peak made every medium-speed corner understeer: the cap is the peak itself
    // (the assisted cap was 0.6 of the peak, which pushed every mid-speed corner wide; 0.75 keeps
    // the rear planted on keys without the understeer)
    const capMul = sp.steerCapMul || 1;
    const k0 = (c.assist.stability ? 0.85 : c.assist.steerAssist ? 0.85 : 1.4) * capMul;
    const k = c.ctl.analog ? Math.max(k0, 1.0 * capMul) : k0;
    let lim = Math.min(sp.lockF, kin + peakAlpha * k);
    // Closed on the fronts' own slip, as a driver steers to the feel of the front: the angle the front
    // axle is already travelling at (the steering less its tyres' slip) plus KF of their peak. The
    // estimate above alone put the fronts at two to five times their peak in slow and fast corners
    // alike on keys and pads, once the peak moved with the load (2026-12-01): they scrubbed wide.
    if (W && W[0].aPk && c.ctl.steer * c.steer > 0 && Math.abs(c.u) > 8) {
      let KF = (c.assist.stability ? 0.92 : c.assist.steerAssist ? 1.02 : c.ctl.analog ? 1.2 : 1.15) * capMul;
      // (and unwound as a driver unwinds once the rear steps out, the steering still into the corner: a key
      // held through a lift at speed otherwise spun the car)
      const rS = Math.max(Math.abs(W[2].alpha || 0) / (W[2].aPk || sp.alphaPk), Math.abs(W[3].alpha || 0) / (W[3].aPk || sp.alphaPk));
      if (rS > 1 && c.ctl.steer * (c.beta || 0) < 0) KF *= U.clamp(1.6 - 0.6 * rS, 0.3, 1);
      const aF = (Math.abs(W[0].alpha || 0) + Math.abs(W[1].alpha || 0)) / 2;
      lim = Math.min(lim, Math.max(0, Math.abs(c.steer) - aF) + KF * peakAlpha);
    }
    return lim;
  }

  let SHIFT_T = 0.045; // (s: a gear change)
  function shift(c, dir) {
    if (c.shiftT > 0) return;
    if (c.dm && c.dm.stuck) return; // a broken gearbox stays in the gear it has
    const g = c.gear + dir;
    if (g < 1 || g > c.spec.gears.length) return;
    if (dir < 0 && wheelRpm(c, g) > c.spec.rpmLimit + 200) return;
    c.gear = g; c.shiftT = SHIFT_T * (c.dm ? c.dm.shiftK : 1); c.shiftDir = dir;
    if (c.onShift) c.onShift(dir);
    return true;
  }

  // tyre force for a slip state (combined, normalised slip vector), against this wheel's peak slips
  // (kPk: slip ratio, tPk: tangent of the slip angle)
  function tyreForce(kappa, tanA, Dx, Dy, kPk, tPk, out, v2) {
    const sx = kappa / kPk, sy = tanA / tPk;
    const s2 = sx * sx + sy * sy, s = Math.sqrt(s2);
    if (s < 1e-6) { out[0] = 0; out[1] = 0; out[2] = 0; return out; }
    const f = mf(s, sy * sy / s2, v2);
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
  function step(c, tr, dt) {
    const sp = c.spec, a = c.assist, ctl = c.ctl;
    const m = sp.mass + c.fuel;
    if (c.loc.i < 0) Tracks.locate(tr, c.x, c.y, -1, c.loc);
    const ch = Math.cos(c.h), sh = Math.sin(c.h);
    // body-frame velocity
    c.u = c.vx * ch + c.vy * sh;
    c.v = -c.vx * sh + c.vy * ch;
    const speed = c.speed = Math.hypot(c.vx, c.vy);
    const W = c.wheels;
    const lowK = U.clamp((sp.lowV1 - speed) / (sp.lowV1 - sp.lowV0), 0, 1); // 1 in 1st and 2nd gear corners, 0 at speed

    // --- steering ---
    let target;
    if (ctl.steerDirect != null) target = U.clamp(ctl.steerDirect, -sp.lockF, sp.lockF);
    else {
      // Opposite lock is never capped short of the slide: steering into a slide on keys, pad or
      // touch may go as far as the car's body slip plus the tyre's peak, so a rear that steps out
      // can be caught (the grip cap held it to a few degrees, and the car spun with full opposite lock)
      // (only once the rear is past its peak, a real slide: a slow corner's own body slip, the front
      // running wide of the rear by the geometry alone, met the old test and wound the steering on to
      // full lock, the fronts scrubbing at four or five times their peak, 2026-12-01)
      // (only with steering assist or stability on: with both off the keys, pad and touch reach the full lock at
      // any speed, as a wheel does; the speed-based cap applied with the assist off too until 2026-12-02, owner)
      let lim = a.steerAssist || a.stability ? steerLimit(c) : sp.lockF;
      const beta = c.beta || 0, rSlide = Math.max(Math.abs(W[2].alpha || 0) / (W[2].aPk || sp.alphaPk), Math.abs(W[3].alpha || 0) / (W[3].aPk || sp.alphaPk));
      if (ctl.steer * beta > 0 && Math.abs(beta) > 0.03 && speed > 8 && rSlide > 1) lim = Math.max(lim, Math.min(sp.lockF, Math.abs(beta) + sp.alphaPk));
      target = ctl.steer * lim;
    }
    if (a.stability > 0 && speed > 8 && ctl.steerDirect == null) {
      const beta = Math.atan2(c.v, Math.abs(c.u));
      target += beta * 0.7 * a.stability;
    }
    // (the low speed factor is the quicker turn-in of a human on keys, pad or touch; direct steering already has it)
    const quick = ctl.steerDirect != null ? 1.6 : U.lerp(sp.steerRateLow, 1, U.clamp((speed - sp.lowV0) / (sp.lowV1 - sp.lowV0), 0, 1));
    const rate = (Math.abs(target) < Math.abs(c.steer) ? 3.2 : 2.2) * quick * (sp.steerRateMul || 1);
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
        const thr = brake > 0.1 ? sp.rpmShift - 550 : sp.rpmShift - 2250;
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
    const grade = tr.dz[i0], bank = tr.bank[i0];
    const uT = c.vx * tx + c.vy * ty; // speed along the track

    // --- aero (ground effect on ride height, active aero mode, dirty air) ---
    const q = 0.5 * RHO * speed * speed;
    if (--c.chqN < 0) chassisConsts(c);
    const Q = c.chq;
    // the active aero: how far open the flaps are, 0 (cornering) to 1 (straight-line), moving at their own pace
    const xOpen = c.aeroX && c.wingDmg < 0.5 && brake < 0.05 && throttle > 0.2; // (a lift: under a fifth of the pedal)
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
    balF = balF * (1 - c.wingDmg * 0.45) - 0.03 * xm;
    const D = c.dm; // full damage model (js/damage.js), when it is on
    const wingK = D ? 0 : c.wingDmg;
    const downF = down * balF * (1 - dirty * 1.5) * (1 - wingK * 0.4) * (D ? D.kDownF : 1), downR = down * Math.min(1 - balF, balR0 + 0.03 * xm) * (1 - dirty * 0.55) * (D ? D.kDownR : 1);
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
    const roadC = c.zRoad = Tracks.surfZ(tr, i0, c.loc.d);
    for (let k = 0; k < 4; k++) {
      const w = W[k];
      const wxw = c.x + ch * w.x - sh * w.y, wyw = c.y + sh * w.x + ch * w.y;
      w.wx = wxw; w.wy = wyw;
      const along = (wxw - c.x) * tx + (wyw - c.y) * ty;
      const dW = c.loc.d + (wxw - c.x) * nx + (wyw - c.y) * ny;
      w.surf = Tracks.surfaceAt(tr, i0, dW);
      const S = SURF_PROPS[w.surf];
      mask |= 1 << w.surf;
      if (S.bump) kerb++;
      if (w.surf >= SURF.TARMAC && w.surf !== SURF.PIT) off++;
      w.outside = Math.abs(dW) > tr.hwA[i0] + 0.1 && w.surf !== SURF.PIT ? 1 : 0;
      // road height relative to the plane through the car's contact point
      const h = Tracks.roadZ(tr, i0, along, dW, w.surf, c.loc.s + along);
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
    const aRoad = uT * uT * tr.ddz[i0]; // the road curving up (compression) or away (crest)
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
    if (g1) rpm = Math.max(rpmW, sp.rpmIdle + throttle * 5200); // clutch slip at launch
    rpm = Math.max(sp.rpmIdle, rpm);
    const kScale = sp.power / SPEC.power;
    let Pice = 0, Pk = 0;
    const kmh = speed * 3.6;
    // Brake migration: the brake-by-wire moves the balance forward as the car slows (by brakeMig at
    // 100 km/h and below, from nothing at 250), as the teams map it: with the downforce gone the rears
    // would otherwise lock before the fronts.
    const bias = sp.brakeBias + (sp.brakeMig || 0) * U.clamp((250 - kmh) / 150, 0, 1) - (sp.brakeMigP || 0) * (1 - U.clamp(brake, 0, 1));
    if (c.shiftT <= 0 && throttle > 0) {
      Pice = sp.power * sp.iceShare * powerFrac(rpm, sp) * throttle * (D ? D.power : 1);
      if (rpm >= sp.rpmLimit) Pice *= 0.05;
      // MGU-K deployment at full throttle, tapering above 290 km/h (Overtake keeps it to 337)
      const taper = c.overtake ? U.clamp((E2.otTopV - kmh) / E2.otTopW, 0, 1) : U.clamp((E2.topV - kmh) / E2.topW, 0, 1);
      // (an AI energy plan may hold the deployment back above a speed, keeping charge for the exits)
      const cut = c.ersCut && !c.overtake ? U.clamp((c.ersCut - kmh) / 20, 0, 1) : 1;
      // energy management meters deployment against the charge left (Overtake opens it up). The
      // driver's energy mode (c.ersMode: ERS_MODES) sets how low it may go and how much it deploys.
      const EM = ERS_MODES[c.ersMode || 0];
      const budget = c.overtake ? U.clamp((c.soc - E2.otFloor) / E2.otBand, 0, 1) : U.clamp((c.soc - EM.floor) / EM.band, 0, 1) * EM.deploy;
      // The MGU-K deploys with the pedal, from DEPLOY_MIN to full power at 97 per cent, as the engine's
      // own power follows it. (It deployed only above 75 per cent and recharged below: a sim racer's
      // Assetto Corsa F1 car deploys from 3 per cent, and the rules ask only that the torque the driver
      // asks for rise with the pedal.)
      // (none on the grid: a car held on its brakes before the start keeps its charge however the
      // throttle is pressed; launch revs come from the engine alone)
      if (throttle > DEPLOY_MIN && !(speed < 1 && brake > 0.5)) Pk = sp.kMax * kScale * U.clamp((throttle - DEPLOY_MIN) / (E2.deployFull - DEPLOY_MIN), 0, 1) * taper * cut * budget * (D && D.failed === 'ENGINE' ? 0 : 1);
      const canHarvest = c.soc < 1 && (c.lapHarv || 0) < harvestCap(c, tr);
      // super-clipping: with an almost flat battery the MGU-K harvests at full throttle at speed
      if (c.soc < EM.clip && !c.overtake && kmh > E2.sclipV && canHarvest) Pk = -E2.sclipP * kScale;
      // End-of-straight clipping: near the top speed, where the deployment has tapered away anyway,
      // the MGU-K turns round and harvests with the pedal still flat, up to 250 kW (the 2026 rules'
      // super-clipping allowance); off below EM.top or with a full battery
      else if (EM.top && !c.overtake && kmh > EM.top && throttle > E2.eclipThr && c.soc < E2.eclipSoc && canHarvest) Pk = Math.min(Pk, -E2.eclipP * kScale * U.clamp((kmh - EM.top) / E2.eclipRamp, 0, 1));
      // Part-throttle harvesting, when the mode asks for charge (the battery under EM.part): the engine
      // runs harder than the driver asks and the MGU-K takes the difference as charge, so the wheels get
      // exactly what the pedal says (2026 power units recharge this way through corners and on exits).
      // It grows as the pedal comes back from 90 per cent, up to the MGU-K's 350 kW.
      else if (throttle > 0.05 && throttle < E2.partThr && kmh > E2.partV && canHarvest && c.soc < EM.part) {
        const full = sp.power * sp.iceShare * powerFrac(rpm, sp) * (D ? D.power : 1);
        const extra = Math.min(sp.kMax * kScale, full * (1 - throttle)) * U.clamp((E2.partThr - throttle) / 0.1, 0, 1);
        Pice += extra; Pk = -extra;
      }
    }
    let Tengine = 0;
    if (Pice + Pk !== 0) {
      const omegaE = Math.max(rpm, 3000) * 2 * Math.PI / 60;
      Tengine = (Pice + Pk) / omegaE * ratio * E2.drive; // at the axle
    }
    // engine braking and regeneration off the throttle; brake-by-wire regen under braking
    let regenP = 0;
    // (the maps scale lift-off harvesting back in slow and turning phases to keep the rear stable)
    // Regen torque is capped by the MGU-K and fades at low wheel speed; on the rear axle ABS
    // throttles it together with the friction brakes (otherwise regen alone can lock the rears).
    let regenAxleT = 0, ebAxleT = 0;
    const omA = Math.abs(omAxle);
    if (throttle < 0.05 && omA > 8) {
      const EM = ERS_MODES[c.ersMode || 0];
      // Lifting off: the MGU-K recharges at up to its full 350 kW at the battery (lift and coast), the
      // drag on the rear axle held to LIFT_GRIP of the rears' grip and eased as they turn the car
      // (their sideways use of last step, 0 to 1: full harvest under 0.6, none at the limit)
      const rearGrip = (W[2].Fz + W[3].Fz) * sp.mu * (sp.muRear || 1), sideUse = Math.max(W[2].use || 0, W[3].use || 0);
      const liftHarvest = Math.min(sp.kMax * kScale / ETA, LIFT_GRIP * rearGrip * speed) * EM.lift * U.clamp((kmh - E2.liftV) / E2.liftV, 0, 1) * U.clamp((1 - sideUse) / E2.liftSide, 0, 1);
      // (under braking the MGU-K takes all it can, up to its full power: brake-by-wire takes it out of
      // what the rear brakes were asked for, so the braking itself is the same)
      const want = (brake > 0.05 ? sp.kMax * kScale / ETA : liftHarvest) * (c.soc < 1 && (c.lapHarv || 0) < harvestCap(c, tr) ? 1 : 0);
      // (under braking only as much as the rear brakes were asked for: ABS trims the friction brakes,
      // which is what stops a rear lock, and the regen comes out of what they would have done)
      const Tdem = brake > 0.05 ? sp.brakeMax * brake * (1 - bias) * sp.R * Math.min(W[2].bmod, W[3].bmod) : 1e9;
      regenAxleT = Math.min(E2.regenT, want / Math.max(30, omA), Tdem) * U.clamp((omA - 8) / 30, 0, 1);
      regenP = regenAxleT * omA;
      ebAxleT = E2.ebT * U.clamp(omA / 40, 0, 1);
      Tengine -= (ebAxleT + regenAxleT) * Math.sign(omAxle);
    }
    if (c.gear < 0) Tengine = -Math.abs(Tengine) * 0.35 * (throttle > 0 ? 1 : 0);
    // battery
    // deploying drains the battery; clipping and regeneration charge it at ETA (at most kMax at the battery)
    const inP = Math.min(sp.kMax * kScale, ((Pk < 0 ? -Pk : 0) + regenP) * ETA);
    c.soc = U.clamp(c.soc + ((Pk > 0 ? -Pk : 0) + inP) * dt / sp.battery, 0, 1);
    // energy recovered this lap (at the battery, as the rules count it), against the circuit's allowance
    if (c.harvLap !== c.lap) { c.harvLap = c.lap; c.lapHarv = 0; }
    c.lapHarv += inP * dt;
    if (c.overtake) c.otLap = c.lap; // (Overtake mode on this lap: its extra allowance)
    c.harvCap = harvestCap(c, tr); // (read by the HUD)
    c.deploy = Pk > 0 ? Pk / sp.kMax : 0; c.harvest = regenP > 0 || Pk < 0 ? 1 : 0;
    // traction control trims engine torque when the rears slip past the peak
    if (a.tc > 0 && Tengine > 0) Tengine *= c.tcMod;
    // limited-slip differential: a clutch pack resists speed difference up to a locking torque
    const Tlock = sp.diffPre + (Tengine >= 0 ? sp.diffPower : sp.diffCoast) * Math.abs(Tengine);
    const Tbias = U.clamp(sp.diffK * (W[2].omega - W[3].omega), -Tlock, Tlock);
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
    const brkF = sp.brakeMax * brake;
    // per rear wheel, taken off the friction brake (brake-by-wire); the overhaul's also takes the engine's own
    // braking off, as the reference's brake-by-wire keeps the set balance (without it a light stop at low
    // speed locked the rears first)
    const regenT = (regenAxleT + (c.v2 && brake > 0.05 ? ebAxleT : 0)) / 2;

    // --- tyres ---
    let Fx = 0, Fy = 0, Mz = 0, FxT = 0, FyT = 0, FyAxF = 0, FyAxR = 0;
    let latSlipSum = 0, longSlipSum = 0, gripF = 0, gripR = 0;
    const tyreSim = a.tyreSim;
    const lineOff = tr.line ? tr.line.off[i0] : 0;
    const topt = toptOf(c, tr);
    const rub = tr.rubber ? tr.rubber[i0] : 0.6;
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
      let condF = 1;
      if (tyreSim) {
        const cp = c.compound;
        const fT = (c.v2 ? tempGrip2 : tempGrip)(TBULK * w.tC + (1 - TBULK) * w.tS - topt) * (1 - GRAIN_LOSS * (w.grain || 0)) * (1 - BLISTER_LOSS * (w.blister || 0));
        let fW = 1 - 0.09 * w.wear;
        if (w.wear > 0.7) fW -= 1.4 * (w.wear - 0.7) * (w.wear - 0.7);
        const pOpt = w.front ? sp.pOptF : sp.pOptR;
        const fP = 1 - 0.003 * (w.press - pOpt) * (w.press - pOpt);
        const wg = wetT > 0 ? wetGrip(cp, wetT) : 1;
        condF = cp.mu * fT * fW * Math.max(0.9, fP) * wg;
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
      const muY = c.v2 ? mu * camberGrip(w.camber, w.front) : mu * (1 - 0.005 * (w.camber - cOpt) * (w.camber - cOpt)) * (w.front ? turnF : 1);
      const muXc = c.v2 ? mu * muLX * (1 - 0.001 * w.camber * w.camber) : mu * sp.muX * (1 - 0.004 * w.camber * w.camber);
      const Dy = muY * Fz, Dx = muXc * Fz;
      // this wheel's peak slips at its load (w.kPk and w.aPk are read by ABS, TC and the HUD's slide)
      const kPk = w.kPk = sp.kappaPk * peakScale(Fz, PK_QK), aPk = w.aPk = (sp.alphaPkF ? (w.front ? sp.alphaPkF : sp.alphaPkR) : sp.alphaPk) * peakScale(Fz, sp.pkQA || PK_QA), tPk = Math.tan(aPk);

      // contact patch velocity in the wheel frame
      const vxb = c.u - c.r * w.y, vyb = c.v + c.r * w.x;
      let vxw = vxb, vyw = vyb;
      const toe = (D ? (D.toe ? D.toe[k] : D.p[F1.Damage.CORNER[k]] * 0.07 * D.toeSign[k]) : 0) + (w.front ? sp.toeF : -sp.toeR) * Math.sign(w.y) + (w.front && sp.toeGain ? sp.toeGain * c.steer * Math.max(0, 1 - Math.abs(c.steer) / 0.15) : 0);
      let cw = w.front ? Math.cos(w.dl) : cs, sw = w.front ? Math.sin(w.dl) : ss;
      // a wheel whose track rod (or toe link) has broken is no longer held: it swivels freely on its
      // upright and trails the way that corner is going, so it takes no side load and no steering;
      // the other front wheel still steers through the rack
      const flop = !!(D && D.noSteer && D.noSteer[k]);
      if (flop) { const ang = U.clamp(Math.atan2(vyb, Math.max(Math.abs(vxb), 1)) * Math.sign(vxb || 1), -0.6, 0.6); w.flop = ang; cw = Math.cos(ang); sw = Math.sin(ang); }
      else if (toe) { const ang = (w.front ? w.dl : 0) + toe; cw = Math.cos(ang); sw = Math.sin(ang); }
      if (w.front || toe || flop) { vxw = vxb * cw + vyb * sw; vyw = -vxb * sw + vyb * cw; }
      // slip angle with relaxation length
      const alphaKin = Math.atan2(vyw, Math.max(Math.abs(vxw), 2.5));
      w.alpha += (alphaKin - w.alpha) * Math.min(1, (Math.abs(vxw) + 3) * dt / (sp.relaxF ? (w.front ? sp.relaxF : sp.relaxR) : sp.relax));
      const tanA = Math.tan(U.clamp(w.alpha, -1.3, 1.3));
      const vDen = Math.max(Math.abs(vxw), 3);

      // wheel spin: drive, brake and tyre torques, solved implicitly (stiff at low speed)
      const I = (w.front ? sp.IwF : sp.IwR) + (w.front ? 0 : Ieng);
      const bshare = w.front ? bias / 2 : (1 - bias) / 2;
      const bEff = c.v2 ? brakeEff2(w.brakeT) : brakeEff(w.brakeT);
      let Tb = brkF * bshare * sp.R * bEff;
      if (a.abs) Tb *= w.bmod;
      if (!w.front) Tb = Math.max(0, Tb - regenT);
      Tb += S.roll * Fz * sp.R * 0.3; // rolling resistance as a drag torque
      const kap0 = (w.omega * sp.R - vxw) / vDen;
      tyreForce(kap0, tanA, Dx, Dy, kPk, tPk, TF, c.v2);
      tyreForce(kap0 + 0.004, tanA, Dx, Dy, kPk, tPk, TF2, c.v2);
      const slope = Math.max(0, (TF2[0] - TF[0]) / 0.004);
      const denom = I / dt + sp.R * sp.R * slope / vDen;
      const Tnet = Tdrive[k] - sp.R * TF[0];
      let om = w.omega + Tnet / denom;
      // friction brake: can stop the wheel but never spin it backwards
      const dB = Tb / denom;
      if (Math.abs(om) <= dB) om = 0; else om -= Math.sign(om) * dB;
      w.omega = om;
      // forces at the new wheel speed
      w.kappa = (w.omega * sp.R - vxw) / vDen;
      if (Math.abs(vxw) < 0.5 && Math.abs(w.omega) < 1 && Tdrive[k] === 0) w.kappa *= Math.abs(vxw) / 0.5; // parked
      tyreForce(w.kappa, tanA, Dx, Dy, kPk, tPk, TF, c.v2);
      let fx = TF[0], fy = TF[1];
      // camber thrust: a wheel leaning in pushes inboard, CAMBER_THRUST of its load per radian (about 1
      // per cent per degree, a wide slick's share), fading as the tyre slides. Left and right cancel on a
      // straight; in a corner the loaded outside wheel's lean helps the car turn.
      fy += (c.v2 ? (w.front ? sp.camThrF : sp.camThrR) : CAMBER_THRUST) * (w.camber / 57.3) * Fz * Math.sign(w.y) * Math.max(0, 1 - TF[2]);
      // rolling resistance and dirt drag
      fx -= S.roll * Fz * 0.7 * Math.sign(vxw) * Math.min(1, Math.abs(vxw));
      if (S.dig) fy -= S.dig * Fz * U.clamp(vyw / 2, -1, 1);
      if (D && D.puncture[k]) fx -= FLAT_ROLL * Fz * Math.sign(vxw) * Math.min(1, Math.abs(vxw)); // a flat tyre's carcass flexing
      // ABS and TC controllers act on slip, like the real systems
      const over = w.kappa / kPk;
      // ABS as a slip controller: pressure eases off in proportion as the slip approaches the
      // peak, before the wheel overshoots into a lock (rears held shorter, to keep side grip)
      if (brake > 0.05) {
        // (in a slow corner the fronts are turning too, so they give up braking slip to keep steering)
        const lim = (w.front ? 0.92 : 0.72) * (w.front ? 1 - sp.lowAbs * lowK * Math.min(1, Math.abs(tanA) / tPk) : 1), start = lim - 0.15;
        const target = U.clamp(1 - (-over - start) / (lim - start) * 0.6 - Math.max(0, -over - lim) * 3, 0.12, 1);
        w.bmod += (target - w.bmod) * Math.min(1, (target < w.bmod ? 45 : 12) * dt);
      } else w.bmod = Math.min(1, w.bmod + 7 * dt);
      w.lock = U.clamp((-over - 1.05) * 2, 0, 1);
      w.spin = U.clamp((over - 1.05) * 2, 0, 1);
      w.slide = U.clamp((TF[2] - 1.0) * 1.5, 0, 1);
      w.use = TF[2]; // (how much of the tyre's grip is in use, 1 at the peak: read by the AI, no effect here)
      w.Fx = fx; w.Fy = fy;
      // Steering torque (force feedback): each front wheel's moment about its kingpin. The cornering force acts
      // behind the contact centre by the pneumatic trail, which is about a sixth of the contact patch (so grows
      // as the square root of the load) and shrinks as the tyre nears its peak, reaching nothing a little past
      // it (FFBK.slide of the peak slip) and going slightly negative sliding (FFBK.tneg): the wheel goes light
      // before the front lets go, which is what a driver feels. The caster puts the contact patch a further
      // mechanical trail behind the kingpin (the whole force, camber thrust included); braking and drive forces
      // act at the scrub radius outboard of it (a locked or spinning wheel tugs the rim); and the kingpin's
      // lean and caster lift the car as the wheels turn, a centring that grows with load. In N m at the wheel.
      if (k < 2) {
        const t0 = FFBK.trail * Math.sqrt(Fz / 5000), tp = t0 * Math.max(FFBK.tneg, 1 - TF[2] / FFBK.slide);
        w.mk = -(tp * TF[1] + FFBK.mech * fy) - Math.sign(w.y) * FFBK.scrub * fx - Fz * FFBK.jack * Math.sin(w.dl || 0);
        // the column: both kingpins through the steering ratio, less the power steering's share (N m at the driver's hands)
        if (k === 1) {
          // (slip terms fade out at walking pace, where the slip angles mean nothing; every step's value is kept in
          // a small ring for the force feedback's 2 ms player, js/ffb.js)
          c.steerT = (W[0].mk + w.mk) / FFBK.ratio * (1 - FFBK.assist) * U.clamp((Math.abs(vxw) - 0.4) / 0.8, 0, 1);
          if (c.ffbBuf) c.ffbBuf[(++c.ffbN) & 15] = c.steerT;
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
        const flex = Fz * Math.abs(vxw) * (1 + 0.044 * ((w.front ? SPEC.pColdF : SPEC.pColdR) - pCold)), wearK = w.front ? sp.wearF : sp.wearR;
        const warm = w.temp < topt ? c.compound.warm : 1;
        const amb = c.ambient || 32;
        const hK = w.front ? 1 : c.v2 ? sp.heatFlexR : 1 - REAR_AERO * U.clamp(downR / 2 / Math.max(Fz, 1), 0, 1), hS = c.v2 && !w.front ? sp.heatSlipR : 1;
        w.tS += ((pSlip * wearK / 4200 * hS + flex * 5e-6 * hK) * warm - (0.035 + 0.0013 * speed) * (w.tS - amb) - 0.9 * (w.tS - w.tC)) * dt;
        // (and from the brakes: the disc heats the rim and the rim the tyre's inside, which is what keeps
        // fronts warm at stop-start circuits; BRAKE_TO_TYRE per second per degree of difference)
        w.tC += ((flex * 8e-6) * warm * hK + 0.45 * (w.tS - w.tC) - 0.006 * (w.tC - amb) + BRAKE_TO_TYRE * Math.max(0, w.brakeT - w.tC)) * dt;
        w.temp = 0.6 * w.tS + 0.4 * w.tC;
        w.press = pCold * (w.tC + 273) / 298;
        // rain tyres on a dry track overheat and chew themselves up
        const dryK = c.compound.wet ? 1 + 3.2 * Math.pow(Math.max(0, 1 - (c.wetness || 0) / 0.4), 2) : 1;
        const dWear = pSlip * wearK * c.compound.wear * dryK * (c.wearRate || 1) * (1 + 1.5 * (w.blister || 0)) * 3.0e-10 * dt * 60;
        w.wear = Math.min(1, w.wear + dWear);
        // Where across the tread it wears (w.wz: inner shoulder, middle, outer shoulder; their mean is
        // w.wear): the work goes where the contact patch presses hardest. Negative camber leans the
        // tyre onto its inner shoulder (the usual place for an F1 tyre to grain and wear); the cornering
        // force rolls the tread toward the outer shoulder of a loaded tyre, and a locked or spinning
        // wheel scrubs the middle. TREAD_CAM and TREAD_FY say how far each moves the centre of pressure
        // (-1 the inner edge, +1 the outer). Read by the renderer for the scuffed band, graining and
        // blisters (js/r3-tyre.js).
        if (dWear > 0) {
          const fyIn = -fy * Math.sign(w.y), useY = Fz > 50 ? U.clamp(fyIn / Math.max(1, mu * Fz), -1, 1) : 0;
          const b = U.clamp(TREAD_CAM * w.camber + TREAD_FY * useY, -1, 1), z = w.wz || (w.wz = [w.wear, w.wear, w.wear]);
          const g0 = Math.exp(-(b + 1) * (b + 1) / TREAD_SPREAD), g1 = Math.exp(-b * b / TREAD_SPREAD), g2 = Math.exp(-(b - 1) * (b - 1) / TREAD_SPREAD), gs = 3 * dWear / (g0 + g1 + g2);
          z[0] = Math.min(1, z[0] + g0 * gs); z[1] = Math.min(1, z[1] + g1 * gs); z[2] = Math.min(1, z[2] + g2 * gs);
        }
        // graining builds with sliding power on a cold bulk, and is scrubbed off once it is warm;
        // blistering builds while the bulk is far over its window, and stays
        const cold = topt - GRAIN_COLD - w.tC;
        if (cold > 0) w.grain = Math.min(1, (w.grain || 0) + pSlip * Math.min(1, cold / 15) * 1.2e-7 * dt);
        else if (w.grain) w.grain = Math.max(0, w.grain - (0.004 + 2e-9 * pSlip) * dt);
        const hot = w.tC - topt - BLISTER_HOT;
        if (hot > 0) w.blister = Math.min(1, (w.blister || 0) + Math.min(1, hot / 15) * 0.006 * dt);
      }
      // carbon brakes: heat from braking power, cooled by airflow
      w.brakeT += (Tb * Math.abs(w.omega) / 1100 - (0.5 + 0.07 * speed) * (w.brakeT - 60) * 0.011) * dt;
    }
    // traction control: trim engine torque while the rears are over the slip peak
    // Traction control reads the rear tyres' combined slip, wheelspin and sideways slide together:
    // on wheelspin alone it let full lock and full throttle at 60 to 90 km/h spin the car, the
    // power pushing a rear already near its cornering limit past it without the wheels spinning
    const comb = w => Math.hypot(Math.max(0, w.kappa) / (w.kPk || sp.kappaPk), (w.alpha || 0) / (w.aPk || sp.alphaPk));
    const rearOver = Math.max(comb(W[2]), comb(W[3]));
    // (and a rear stepping out: body slip growing on the throttle)
    const stepping = Math.abs(c.beta || 0) > (a.tc > 1 ? 0.05 : 0.08) && (c.beta || 0) * (c.r || 0) < 0;
    if (a.tc > 0 && (rearOver > (a.tc > 1 ? 0.85 : 1.0) || stepping)) c.tcMod = Math.max(stepping ? 0 : 0.15, c.tcMod - 12 * dt);
    else c.tcMod = Math.min(1, c.tcMod + 5 * dt);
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
    // steering assist on keys, pad or touch: a mild damper on yaw beyond what the steering asks for,
    // only while the car rotates faster than that (oversteer). On/off keys cannot meter the steering
    // a rear slide needs; a wheel can, and gets none of this.
    if (a.steerAssist && !(a.stability > 0) && ctl.steerDirect == null && speed > 5) {
      const rKin = c.u * Math.tan(c.steer) / sp.wb, over = c.r - rKin;
      if (over * c.r > 0) Mz -= over * sp.Iz * 0.6;
    }
    // arcade stability: yaw damping beyond what the steering asks for
    if (a.stability > 0 && speed > 5) {
      const rKin = c.u * Math.tan(c.steer) / sp.wb;
      Mz -= (c.r - rKin) * sp.Iz * 2.4 * a.stability;
    }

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

    // rubber goes down where the cars run
    if (tr.rubber && speed > 20 && Math.abs(c.loc.d - lineOff) < 1.8) tr.rubber[i0] = Math.min(1, tr.rubber[i0] + 0.0009);
    // fuel burn
    if (a.tyreSim) c.fuel = Math.max(0, c.fuel - throttle * 0.026 * (c.fuelRate || 1) * dt);
    Tracks.locate(tr, c.x, c.y, c.loc.i, c.loc);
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
  const GOBJ = { E2, FFBK, MF_X, MF_Y, MF2, TW_COLD, TW_HOT, TW2_COLD, TW2_HOT, BRAKE_E, BRAKE2_E, SURF: SURF_PROPS, ERS: ERS_MODES, CMP: COMPOUNDS };
  const GSCAL = {
    RHO: [() => RHO, v => { RHO = v; }], GRAV: [() => GRAV, v => { GRAV = v; }],
    BODY_TILT: [() => BODY_TILT, v => { BODY_TILT = v; }], BUMP: [() => BUMP, v => { BUMP = v; }], ROAD_ENV: [() => ROAD_ENV, v => { ROAD_ENV = v; }],
    STUB_DROP: [() => STUB_DROP, v => { STUB_DROP = v; }], STUB_K: [() => STUB_K, v => { STUB_K = v; }], STUB_C: [() => STUB_C, v => { STUB_C = v; }],
    STUB_MU: [() => STUB_MU, v => { STUB_MU = v; }], FLAT_KT: [() => FLAT_KT, v => { FLAT_KT = v; }], FLAT_ROLL: [() => FLAT_ROLL, v => { FLAT_ROLL = v; }],
    PK_FZ: [() => PK_FZ, v => { PK_FZ = v; }], PK_QA: [() => PK_QA, v => { PK_QA = v; }], PK_QK: [() => PK_QK, v => { PK_QK = v; }],
    TBULK: [() => TBULK, v => { TBULK = v; }], REAR_AERO: [() => REAR_AERO, v => { REAR_AERO = v; }],
    CAMBER_THRUST: [() => CAMBER_THRUST, v => { CAMBER_THRUST = v; }], BRAKE_TO_TYRE: [() => BRAKE_TO_TYRE, v => { BRAKE_TO_TYRE = v; }],
    CAM_OPT_F: [() => CAM_OPT_F, v => { CAM_OPT_F = v; }], CAM_OPT_R: [() => CAM_OPT_R, v => { CAM_OPT_R = v; }],
    CASTER: [() => CASTER, v => { CASTER = v; }], KPI: [() => KPI, v => { KPI = v; }], TRAIL: [() => TRAIL, v => { TRAIL = v; }], ACKER: [() => ACKER, v => { ACKER = v; }],
    MIG_V0: [() => MIG_V0, v => { MIG_V0 = v; }], MIG_V1: [() => MIG_V1, v => { MIG_V1 = v; }],
    TREAD_CAM: [() => TREAD_CAM, v => { TREAD_CAM = v; }], TREAD_FY: [() => TREAD_FY, v => { TREAD_FY = v; }], TREAD_SPREAD: [() => TREAD_SPREAD, v => { TREAD_SPREAD = v; }],
    GRAIN_LOSS: [() => GRAIN_LOSS, v => { GRAIN_LOSS = v; }], BLISTER_LOSS: [() => BLISTER_LOSS, v => { BLISTER_LOSS = v; }],
    GRAIN_COLD: [() => GRAIN_COLD, v => { GRAIN_COLD = v; }], BLISTER_HOT: [() => BLISTER_HOT, v => { BLISTER_HOT = v; }],
    HARVEST_LAP: [() => HARVEST_LAP, v => { HARVEST_LAP = v; }], HARVEST_OT: [() => HARVEST_OT, v => { HARVEST_OT = v; }],
    DEPLOY_MIN: [() => DEPLOY_MIN, v => { DEPLOY_MIN = v; }], ETA: [() => ETA, v => { ETA = v; }], LIFT_GRIP: [() => LIFT_GRIP, v => { LIFT_GRIP = v; }],
    SHIFT_T: [() => SHIFT_T, v => { SHIFT_T = v; }], SOC0: [() => SOC0, v => { SOC0 = v; }],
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
    add(g, 'g:E2.topV', 'Deployment fades out toward (km/h)', 250, 400, 1);
    add(g, 'g:E2.topW', 'Deployment fade width (km/h)', 5, 150, 1);
    add(g, 'g:E2.otTopV', 'Overtake: deployment fades out toward (km/h)', 250, 420, 1);
    add(g, 'g:E2.otTopW', 'Overtake: fade width (km/h)', 5, 150, 1);
    add(g, 'g:E2.otFloor', 'Overtake: may drain the battery down to (%)', 0, 50, 0.5, 100);
    add(g, 'g:E2.otBand', 'Overtake: fade band above that (%)', 1, 50, 0.5, 100);
    add(g, 'g:E2.sclipP', 'Super-clip harvest on a near-flat battery (kW)', 0, 400, 5, 1e-3);
    add(g, 'g:E2.sclipV', 'Super-clip only above (km/h)', 100, 340, 1);
    add(g, 'g:E2.eclipP', 'End-of-straight clipping harvest (kW)', 0, 400, 5, 1e-3);
    add(g, 'g:E2.eclipRamp', 'End-of-straight clipping: full this far past the mode’s top (km/h)', 1, 100, 1);
    add(g, 'g:E2.eclipThr', 'End-of-straight clipping: pedal above (%)', 50, 100, 0.5, 100);
    add(g, 'g:E2.eclipSoc', 'End-of-straight clipping: only with charge under (%)', 10, 100, 0.5, 100);
    add(g, 'g:E2.partThr', 'Part-throttle charging: pedal below (%)', 20, 100, 0.5, 100);
    add(g, 'g:E2.partV', 'Part-throttle charging: only above (km/h)', 0, 200, 1);
    add(g, 'g:E2.liftV', 'Lift-off harvest: starts at (km/h; full at twice)', 5, 150, 1);
    add(g, 'g:E2.liftSide', 'Lift-off harvest: eased once the rears corner past (1 - this) of grip', 0.05, 1, 0.01);
    add(g, 'g:E2.regenT', 'Most regen torque at the rear axle (Nm)', 500, 8000, 50);
    add(g, 'g:E2.ebT', 'Engine braking torque at the axle, off throttle (Nm)', 0, 2000, 10);
    add(g, 'g:E2.drive', 'Driveline efficiency (share of power reaching the axle)', 0.7, 1, 0.005);
    for (let i = 0; i < ERS_MODES.length; i++) {
      const n = ERS_MODES[i].name, gg = 'ERS mode ' + n;
      add(gg, 'g:ERS.' + i + '.floor', 'Charge where deployment stops (%)', 0, 90, 0.5, 100);
      add(gg, 'g:ERS.' + i + '.band', 'Deployment fade band above that (%)', 1, 60, 0.5, 100);
      add(gg, 'g:ERS.' + i + '.deploy', 'Deployment cap (%)', 0, 100, 1, 100);
      add(gg, 'g:ERS.' + i + '.clip', 'Super-clip at speed below charge (%)', 0, 100, 0.5, 100);
      add(gg, 'g:ERS.' + i + '.part', 'Part throttle recharges below charge (%)', 0, 101, 0.5, 100);
      add(gg, 'g:ERS.' + i + '.lift', 'Lift-off harvest strength (x)', 0, 1.5, 0.01);
      add(gg, 'g:ERS.' + i + '.top', 'Clips from (km/h; 0 never)', 0, 350, 1);
    }
    g = 'Brakes';
    add(g, 's:brakeMig', 'Forward migration as speed falls (earlier model, % front)', 0, 15, 0.25, 100);
    add(g, 'g:BRAKE_TO_TYRE', 'Brake heat soaking into the tyre', 0, 0.005, 0.00005);
    BRAKE2_T.forEach((t, i) => add(g, 'g:BRAKE2_E.' + i, 'Carbon bite at ' + t + ' \u00b0C (share)', 0.2, 1.1, 0.005));
    BRAKE_T.forEach((t, i) => add(g, 'g:BRAKE_E.' + i, 'Earlier model: bite at ' + t + ' \u00b0C (share)', 0.2, 1.1, 0.005));
    add(g, 's:lowAbs', 'ABS: front slip given up in slow corners (share)', 0, 1, 0.01);
    g = 'Differential';
    add(g, 's:diffK', 'Lock stiffness (Nm per rad/s of wheel speed difference)', 10, 1000, 5);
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
    add(g, 's:relaxF', 'Front relaxation length (m; slip build-up lag)', 0.02, 0.6, 0.005);
    add(g, 's:relaxR', 'Rear relaxation length (m)', 0.02, 0.6, 0.005);
    add(g, 'g:MF2.C', 'Force curve C: grip kept past the peak (lower keeps more)', 1.0, 2.0, 0.01);
    add(g, 'g:MF2.E', 'Force curve E: roundness of the knee', -2, 1, 0.01);
    add(g, 's:camThrF', 'Front camber thrust (share of load per rad)', 0, 1, 0.005);
    add(g, 's:camThrR', 'Rear camber thrust (share of load per rad)', 0, 1, 0.005);
    g = 'Tyres: pressure, camber & toe';
    add(g, 's:pColdF', 'Front cold pressure (psi)', 15, 30, 0.1);
    add(g, 's:pColdR', 'Rear cold pressure (psi)', 15, 30, 0.1);
    add(g, 's:pOptF', 'Front optimum hot pressure (psi)', 18, 32, 0.1);
    add(g, 's:pOptR', 'Rear optimum hot pressure (psi)', 18, 32, 0.1);
    add(g, 's:camberF', 'Front static camber (deg)', -5, 1, 0.05);
    add(g, 's:camberR', 'Rear static camber (deg)', -5, 1, 0.05);
    add(g, 's:camberGain', 'Camber gain with body roll (deg per deg)', 0, 2, 0.01);
    add(g, 's:toeF', 'Front toe (deg, + out)', -1, 1, 0.01, D);
    add(g, 's:toeR', 'Rear toe (deg, + in)', -1, 1, 0.01, D);
    add(g, 's:toeGain', 'Toe effect on wear and heat (x)', 0, 3, 0.01);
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
    add(g, 'g:TREAD_SPREAD', 'Tread heat shared across zones', 0, 1, 0.01);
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
      add(gg, 'g:CMP.' + id + '.wq', 'Wet grip loss (aquaplaning, squared)', 0, 1, 0.005);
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
    add(g, 's:mu', 'Base grip \u03bc (also the steering assist\u2019s grip estimate)', 1, 2.6, 0.005);
    add(g, 's:muLoadK', 'Load sensitivity', 0, 0.4, 0.002);
    add(g, 's:Fz0', 'Load sensitivity reference load (N)', 1000, 10000, 50);
    add(g, 's:muX', 'Braking/traction grip against cornering (x)', 0.7, 1.4, 0.005);
    add(g, 's:muRear', 'Rear grip (x front)', 0.8, 1.3, 0.005);
    add(g, 's:alphaPk', 'Peak slip angle (deg; also the steering assist\u2019s estimate)', 3, 12, 0.05, D);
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
    add(g, 'g:FFBK.slide', 'Pneumatic trail gone at this share of peak slip', 0.6, 3, 0.01);
    add(g, 'g:FFBK.tneg', 'Pneumatic trail floor when sliding (share; below 0 pulls in)', -0.5, 0.3, 0.01);
    add(g, 'g:FFBK.mech', 'Mechanical (caster) trail (mm)', 0, 80, 0.5, 1000);
    add(g, 'g:FFBK.scrub', 'Scrub radius (mm; braking and drive tug)', -40, 60, 0.5, 1000);
    add(g, 'g:FFBK.jack', 'Kingpin and caster weight centring (mm)', 0, 60, 0.5, 1000);
    add(g, 'g:FFBK.ratio', 'Steering ratio (steering wheel turns per road wheel turn)', 3, 20, 0.1);
    add(g, 'g:FFBK.assist', 'Power steering assist (share taken off the driver)', 0, 0.95, 0.01);
    g = 'World';
    add(g, 'g:RHO', 'Air density (kg/m\u00b3)', 0.9, 1.4, 0.005);
    add(g, 'g:GRAV', 'Gravity (m/s\u00b2)', 5, 15, 0.01);
    // defaults, keys and readers
    for (const t of TUNE) {
      const a = t.key.split(':');
      t.kind = a[0]; t.f = a[1]; t.i = a.length > 2 ? +a[2] : -1;
      t.id = 'px_' + t.key.replace(/[:.]/g, '_');
      t.base = t.kind === 'g' ? getGlobal(t.f) : t.f === 'pwr' ? SPEC.pwr[t.i][1] : t.i >= 0 ? SPEC[t.f][t.i] : SPEC[t.f];
      t.def = +(t.base * t.sc).toPrecision(6);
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
    for (const k of ['muYF', 'muYR', 'muXF', 'muXR', 'gears', 'pCold']) if (Array.isArray(s[k])) o[k] = s[k].slice();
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
  function applyTuneAll(race, vals, defs, scope) {
    if (vals && defs) { tuneState.vals = vals; tuneState.defs = defs; if (scope) tuneState.scope = scope; }
    if (tuneState.vals && tuneState.defs) tuneGlobals(tuneState.vals, tuneState.defs);
    if (!race || !race.cars || !tuneState.vals || !tuneState.defs) return;
    const sc = scope || tuneState.scope || 'player';
    for (const c of race.cars) {
      if (sc === 'all' || c === race.player) applyTune(c, tuneState.vals, tuneState.defs);
      else if (c._baseSpec) { const was = geoSig(c); Object.assign(c.spec, cloneSpec(c._baseSpec)); rederive(c, was); }
    }
  }

  F1.Car = { SPEC, SPEC_CLASSIC, COMPOUNDS, toptOf, tempGrip, ERS_MODES, SURF_PROPS, makeCar, place, step, shift, steerLimit, powerFrac, setTyreTemp, syncWheels, applyTune, applyTuneAll, tuneState, TUNE, getGlobal, setGlobal, RHO, GRAV };
  F1.Car.WAKE = WAKE;
})(typeof window !== 'undefined' ? window : globalThis);
