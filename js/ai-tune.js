// The drivers' tuning values, and the steps of their look ahead. js/ai.js says how the parts fit together.
(function simModule(G) {
  'use strict';
  (G.F1simMods = G.F1simMods || []).push(simModule);
  const F1 = G.F1;

  // The driving technique's constants, tuned over many circuits (tools/drivetune.js):
  // steering lookahead, slip and yaw compensation, how hard and how early to brake, how the
  // pedal is bled off into the corner, how fast the throttle goes back on.
  // (tuned 2026-10-31 on 8 circuits until 80 tries in a row found nothing faster; 0.2 to
  // 1.5% quicker on 6 circuits it never saw, with no more offs or track-limit breaches)
  const P = {
    look0: 6.364, lookV: 0.2455, slipComp: 0.001863, yawDamp: 0.05257, frontCap: 0.105,
    aCap0: 33.24, aCapV: 0.0047, brkOn: 0.7192, brkFull: 0.9499, errBrk: 0.22, bleed: 2.878,
    trailOn: 0.25, underWide: 0.6, ersCut: 260, horEvery: 1,
    // braking on the car's real stopping power (see stopCap): share of the model it trusts, how far
    // ahead the pedal goes on (s), where the pedal ramps in (share of the room the stop needs), and
    // how far over the plan's corner speed it lets itself arrive (the plan is conservative there).
    // ggvStop: the stop check also holds the decel to the car's measured braking (js/ggv.js); without
    // it the model promised 53 m/s^2 at 250 km/h against a real 36, and at Mont-Aurele the field
    // braked too late for the hairpin at 815 m and lost wheels in the wall, 18 retirements a race.
    // ggvPlan (the speed plan on the table) lost 2.6 s over the circuits on their current coaching,
    // and aCapG (the brake threshold on it) gained nothing (tools/sololab.js): both off.
    stopK: 1, stopAero: 1, ggvStop: 1, ggvPlan: 0, aCapG: 0, stopLead: 0.06, stopRamp: 0.97, stopTol: 1.15, trailA: 1.2, trailB: 1.163, thr0: 0.2568, thrErr: 0.5, rearThr: 1.4,
    thrRamp: 1.997, thrLoad: 0.2654, leadT: 0.09159,
    // wet track: the share of the tyres' grip the plan uses, a margin on top, and how far in from
    // the edge (metres, at full wet) the car keeps (tuned on heavy-rain races: recoveries 151 to 22)
    wetK: 0.82, wetMargin: 0.05, wetEdge: 0.6, wetBay: 0.14,
    // racecraft margins, tuned on full 20-car races (tools/racetune.js)
    hitK: 0.5, trafK: 0.975, lap1K: 0.99, lap1T: 35, lap1Gap: 1, lap1Brk: 0.8, launchT: 0, launchGap: 0.6, capClose: 0, crawlK: 0, sepLook: 0.5, sepMeet: 0.8, sepHard: 1, gapV: 0.12, gapBrk: 0.14, trafBrk: 1,
    // race starts: reaction from lights out to the clutch, seconds (a quickest base, a spread from driver
    // to driver and start to start, more for a lower difficulty) and the revs held on the grid. Real
    // F1 getaways are 0.15 to 0.3 s (the player's own reaction counts too: js/race.js startClutch); the old
    // 0.18 to 0.43 s at Legend (0.4 to 0.7 s at Beginner) left every AI car 20 m down by 5 s.
    reactMin: 0.12, reactVar: 0.12, reactDiff: 0.25, launchRev: 0.9, giveMin: 0.7, passOn: 0.8, offAng: 0.06, offT: 8, sameA: 1.1,
    // (giveMin: giving way he keeps this much of his own pace. passOn: m clear of a car he is passing from which he keeps his foot in behind it. offAng: how steeply
    // he moves over off the grid, for offT s. sameA: the most a forecast turns, in turns the plan holds)
    // the field's spread: how much of a driver's rating (js/data.js) shows in his corner speed, and the
    // share of the gap between teams' cars that is kept (js/race.js teamSpec)
    skillK: 0.75, teamK: 1,
    dirtyK: 0.5, // how much of the downforce lost in dirty air the corner speed allows for
    // live grip reading: on, tyre load that counts as past the limit, metres off line that count as
    // running wide, load below which there is grip to spare, the step down and up, the limits
    // 2026-12-13 racecraft overhaul (awareness and causes, after LibreCorsa's design notes, docs/race-ai.md
    // there; ideas only, no code): a mistake comes only from a cause (errK: its rate per unit of cause),
    // the reaction after a knock (knockT0 + knockTs * (1 - skill) s of the wheel held and the throttle off,
    // from a contact over knockP m/s), the caution after causing one (cautionT s), a local yellow ahead
    // (yellowM metres before a stopped or spun car: lift to yellowK and no passing),
    errK: 8, knockP: 3, knockT0: 0.12, knockTs: 0.14, cautionT: 20, yellowM: 350, yellowK: 0.94,
    // the marshals' yellows (race.flags, js/race.js flagStep): through a waved zone the car lifts to yellowZK of
    // its pace, to yellowDK under a double yellow (the car is on the road: be ready to stop), and does not pass
    // or defend; following another car there it holds a gap of yellowGap metres rather than closing on it
    yellowZK: 0.95, yellowDK: 0.8, yellowGap: 10, yelSlow: 16.7,
    // out of the pits: the share of the tyres' grip speed he takes the first bend at, and how hard he brakes for it (exitV)
    // behind the safety car: the share of his racing speed a driver uses
    scEase: 0.9,
    outK: 0.93, outB: 13,
    // blue flags: braking for the next corner a little early while conceding its inside to the lapping car
    yieldBrk: 0.94,
    // racecraft over several corners (2026-12-13): stuck behind a car (exitStuck s) into a corner that opens onto
    // a run of over exitStr m, a driver drops back exitK * v
    // metres more through it for a clean exit and the run down the straight.
    // OFF: measured on abrace NOTHINK=1 against flags-only (cebae04), the exit setup cost passes in the duel
    // lab (3.5 to 2.5 a run), so it stays here as a switch only
    // defending by the rules (2026-12-13): one move per straight, made on the throttle before the braking point,
    // never across a car already alongside, and the line held through the braking zone to the turn-in (defHold;
    // it used to give the inside up 25 m before the braking point and drift back across under braking)
    defHold: 1,
    // following by the time between the cars (see follow): the seconds kept on top of a car's length and a margin, the
    // share of speed to lose at which the throttle is shut, and the share of the brakes a car about to be run into takes
    // before they go on at once (the same on the first lap)
    // (trueK, trueW: his own way held to what the road itself bends within his room, trueK times that, as a mean over trueW places either way: 1 is the
    // place and its neighbours. 0.8 and 4 averaged a quick right and left to nearly nothing, and 160 to 235 km/h went where 110 to 130 was the most.
    // rowK, rowT: m and s of the gap he gives away behind a car that brakes, so that a row of cars does not stop sooner with each.
    // catchK, catchA: the wheel against a slide, from this angle of the rear axle)
    folNow: 1, folG: 4, folE: 0.6, folSee: 1, folHitT: 0.8, sideFree: 1.9, keepD: 1, own: 1, ownOff: 1.3, wallG: 4, wallT: 0.4, folAll: 1, folAb: 1, folCrawl: 6, trueK: 1, trueW: 1, rowK: 0.5, catchK: 1.5, catchA: 0.13, rowT: 0.05, ownEvery: 4, ownBrk: 0.8, feltM: 18, backK: 2, folT: 0.05, folZone: 0.06, folSoft: 0.95, // the pedals (2026-12-23, against real telemetry: 7 to 13 presses a lap, ours made 55 of them at Lone Star): once on, the
    // brake stays on down to brkOff of what the car can do; a press lighter than footOn that has not done footT of work is a
    // lift; it is let go after footOff s without need, or at once when footErr m/s under the plan; errOn m/s over the plan is
    // braked for, to within errOff; off the road the car slows by lifting (offLift)
    offLift: 2, footOn: 0.5, footOff: 0.35, footErr: 2.5, footT: 0.08, errOn: 2.2, errOff: 0.4, brkOff: 0.3, thrCirc: 0, thrMin: 0.35, thrUp: 3, horNear: 4, ownNear: 0.25, folEase: 1.6, folHit: 2, folLift: 0.06, folBrk: 0.7, folBrk1: 0.6,
    exitStr: 300, exitK: 0, exitStuck: 3,
    // weighing the ways on in traffic (see weigh), in seconds: how often (wayT), what a place at the next turn-in is worth
    // (wayPos), a touch (wayHit), too little room (wayNear: its chance), the gap kept behind a car (wayGap) and the chance a
    // second of running into it from right behind (wayStop), changing one's mind (wayKeep), the brakes late (wayLate). The share
    // of the brakes at which he goes on them for a car ahead (wayBrk), for one whose tracks he is in while he means to go by
    // (wayOut), and at once between two looks (wayLast). The room beside a car grows with the speed the two come together
    // sideways (sepLead) and with the angle between them (sepYaw). sepStop: m to spare behind a car ahead for it to count by its place
    // beside the line (see plan)
    wayT: 0.2, wayFar: 8.5, wayOn: 2.5, wayPos: 0.8, wayHit: 5, wayNear: 0.1, wayMove: 0.03, wayGap: 0.4, wayStop: 0.08, wayKeep: 0.1, wayBrk: 0.55, wayHead: 0.08, wayClear: 0.1, wayLast: 0.6, wayOut: 0.8, sepLead: 0.3, sepYaw: 2.5, sepStop: 1, wayLead: 0.13, wayLate: 0.08, wayPace: 20,
    live: 1, gripHot: 1.12, gripWide: 2, gripRoom: 0.92, gripDn: 0.008, gripUp: 0.004, gripMin: 0.95, gripMax: 1.04,
  };
  // (a rollout: WN steps, the first WF of them WH seconds long, the rest as long as it takes to reach a second past the next
  // turn-in; WR cars reckoned with; cars within WL metres along the road are level)
  const WN = 34, WF = 20, WH = 0.125, WR = 8, WL = 6.2, WQ = [2, 4, 8, 12, 16];

  // How they race, as the player sets it on the F7 panel's AI drivers tab.
  const DRIVERS = {
    // around a person's car (js/ai-care.js). you: how much of the rest of this row there is. youRoom: m more beside it,
    // youGap: s more behind it, youClose: m from middle to middle that are too few beside it, youEase: m/s slower than it to
    // drop back, youLate: braking late to pass it is worth this many times less
    you: 1, youRoom: 0.35, youGap: 0.05, youClose: 2.6, youEase: 3, youLate: 4,
    // with every car: what a touch is feared, m more beside one, the gap behind one; what a place is worth, how ready he is to
    // brake late for it (0 never), how soon he defends
    others: 1, room: 0, gap: 1, attack: 1, dive: 1, defend: 1,
    // his share of the plan's corner speed, mistakes, how much he differs from lap to lap, m more from the road's edge
    pace: 1, slips: 1, form: 1, wall: 0,
  };
  const tunes = (group, name, obj, rows) => F1.Car.addTunes('AI drivers: ' + group, name, obj, rows);
  tunes('around you', 'DRIVERS', DRIVERS, [
    ['you', 'Care around you, overall (1 normal, 0 none)', 0, 3, 0.05],
    ['youRoom', 'More room beside you (m)', 0, 1.5, 0.05],
    ['youGap', 'Longer gap behind you (s)', 0, 0.5, 0.01],
    ['youClose', 'Back out when closer beside you than (m)', 2, 4, 0.05],
    ['youEase', 'How hard they drop back (km/h slower than you)', 0, 40, 0.1, 3.6],
    ['youLate', 'Avoid diving late at you (0 no different)', 0, 20, 0.5],
  ]);
  tunes('with every car', 'DRIVERS', DRIVERS, [
    ['others', 'Fear of contact (1 normal)', 0, 3, 0.05],
    ['room', 'More room beside other cars (m)', 0, 1.5, 0.05],
    ['gap', 'Gap to the car ahead (1 normal)', 0.5, 3, 0.05],
  ]);
  tunes('with every car', 'AI', P, [['cautionT', 'Careful after causing a crash, for (s)', 0, 120, 1]]);
  tunes('attack and defence', 'DRIVERS', DRIVERS, [
    ['attack', 'Keen to overtake (1 normal)', 0, 2, 0.05],
    ['dive', 'Brake late for a pass (1 normal, 0 never)', 0, 4, 0.05],
    ['defend', 'Quick to defend (1 normal, 0 never)', 0, 3, 0.05],
  ]);
  tunes('pace and mistakes', 'DRIVERS', DRIVERS, [
    ['pace', 'Cornering pace (% of normal)', 85, 103, 0.5, 100],
    ['slips', 'Mistakes (1 normal, 0 none)', 0, 10, 0.1],
    ['form', 'Good and bad laps: how much they differ (1 normal)', 0, 5, 0.1],
  ]);
  tunes('start and first lap', 'AI', P, [
    ['reactMin', 'Quickest reaction at the lights (s, from the next race)', 0, 1, 0.01],
    ['lap1K', 'Cornering pace at the start (% of their own)', 80, 100, 0.5, 100],
    ['lap1T', 'The start\u2019s care lasts (s)', 0, 120, 1],
  ]);
  tunes('walls, rain and flags', 'DRIVERS', DRIVERS, [['wall', 'Further from walls and the edge of the road (m)', 0, 1.5, 0.05]]);
  tunes('walls, rain and flags', 'AI', P, [
    ['wetMargin', 'Care in the rain (% slower than the grip allows)', 0, 25, 0.5, 100],
    ['yellowZK', 'Pace past a yellow flag (% of their own)', 50, 100, 1, 100],
  ]);

  F1.AITune = { P, DRIVERS, WN, WF, WH, WR, WL, WQ };
})(typeof window !== 'undefined' ? window : globalThis);
