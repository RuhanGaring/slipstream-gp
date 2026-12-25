// AI drivers. Each AI follows the racing line with a pure-pursuit steering law and
// targets its own speed profile (built from its team's car and its pace). On top
// of that a small planner decides when to follow, attack (picks a side, preferring
// the inside of the next corner), defend (one move to the inside before a braking
// zone), give room to a car alongside, and drive the pit lane.
// The same pit-lane routine doubles as the player's pit autopilot.
(function simModule(G) {
  'use strict';
  (G.F1simMods = G.F1simMods || []).push(simModule); // the learning workers rebuild the sim from these
  const F1 = G.F1;
  const U = F1.U;
  const Tracks = F1.Tracks;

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

  // Reading the grip. A driver does not trust a stored plan: each time through a corner they feel how
  // close the tyres came to letting go, and take that into the next lap. Here each car keeps a speed
  // factor per corner, for this car on these tyres with this fuel on this track today. A corner taken
  // with the tyres past their peak, a slide or a run wide brings it down at once; one taken with grip
  // to spare lets it creep up. Traffic teaches nothing: a car in dirty air or fighting is not
  // showing what the tyres have. The better the driver, the finer the feel.
  function cornerMap(tr) {
    if (tr.aiCorners) return tr.aiCorners;
    const M = new Int16Array(tr.N).fill(-1), cs = F1.Raceline.cornersOf(tr), back = Math.round(70 / tr.ds);
    cs.forEach((c, k) => { for (let q = c.startQ - back; q <= c.endQ; q++) M[(c.st + q + tr.N * 2) % tr.N] = k; });
    M.n = cs.length;
    return (tr.aiCorners = M);
  }
  function readGrip(car, b, tr, i) {
    const M = cornerMap(tr), c = M[i];
    if (!b.gripK) { b.gripK = new Float32Array(M.n).fill(1); b.gripC = -1; }
    if (c !== b.gripC) {
      if (b.gripC >= 0 && !b.gripDirty) {
        const k = b.gripC, hot = b.gripPk > P.gripHot || b.gripWide > P.gripWide, q = 0.5 + 0.5 * (b.style ? b.style.skill : 1);
        if (hot) b.gripK[k] = Math.max(P.gripMin, b.gripK[k] * (1 - P.gripDn));
        else if (b.gripPk < P.gripRoom) b.gripK[k] = Math.min(P.gripMax, b.gripK[k] * (1 + P.gripUp * q));
      }
      b.gripC = c; b.gripPk = 0; b.gripWide = 0; b.gripDirty = false;
    }
    if (c >= 0) {
      b.gripPk = Math.max(b.gripPk, car.satF || 0, (car.satR || 0) * 0.82);
      b.gripWide = Math.max(b.gripWide, Math.abs(car.loc.d - tr.line.off[i]));
      if ((b.ahead && b.gapAhead < 30) || b.alongside || b.mode !== 'race') b.gripDirty = true;
    }
  }
  const gripAt = (b, tr, j) => { if (!P.live || !b.gripK) return 1; const c = cornerMap(tr)[j]; return c >= 0 ? b.gripK[c] : 1; };

  // How a driver differs from the plan. The plan is the fastest lap the car can do (tools/coach.js),
  // and driving it alone every car would brake at the same metre and hold the same line. A driver
  // has habits: where to brake, whether slow corners or fast ones suit them, how long they will sit
  // behind a car before trying something, how hard they defend. They have a rhythm from lap to lap
  // and now and then get one wrong, more often under pressure. skill is 0
  // to 1: the better the driver, the closer to the plan and the less often they miss it.
  // The habits are small, as in real racing: every driver takes much the same line (a field runs
  // single file through the corners, each car in the tracks of the one ahead), brakes within a few
  // metres of the same mark and seldom gets a corner wrong. A driver leaves the line to attack, to
  // defend, to let a faster car by or to miss trouble, not to look different. (Until 2026-11-29 the
  // own line drifted up to 0.85 m either side, a close follower sat 0.6 m to the inside, and a weak
  // driver got one stop in twenty wrong: the field wandered all over the road.)
  function styleOf(b, skill, aggr) {
    const r = b.rng, g = () => r() + r() + r() - 1.5, nerve = U.clamp(aggr * (0.75 + r() * 0.5), 0, 1.2);
    return {
      skill, nerve,
      brk: U.clamp(1 + g() * 0.03 * (1.3 - skill), 0.95, 1.04),       // share of P.brkOn: over 1 is later
      brkVar: 0.03 - 0.02 * skill,                                    // corner to corner
      // (no wander either side of the line: 2026-12-13, a driver takes the line, and leaves it for a reason)
      slow: 1 + g() * 0.008 * (1.2 - skill), fast: 1 + g() * 0.008 * (1.2 - skill), // corner speed by kind of corner
      rhythm: 0.005 * (1.25 - skill),                                 // lap to lap
      err: 0.001 + 0.012 * (1 - skill) ** 1.6,                        // a stop that goes wrong
      latK: 0, a: null, b: null, c: 1, s: 0, lap: -1, form: 1,
    };
  }
  // one corner gone wrong, chosen as the car arrives: nothing the driver chose, and nothing they cannot
  // recover from in the next hundred metres
  // The kind of mistake follows from its cause (2026-12-13): pressure from behind makes a driver brake too
  // late, dirty air from the car ahead takes the front and the car runs wide of the apex, a car alongside
  // has them brake early, worn or hot rears snap on the throttle, a wet road locks a wheel. c holds the
  // weight of each cause, which picks the kind.
  function misjudge(race, car, b, z, c) {
    const st = b.style, tr = race.track;
    let r = b.rng();
    if (c) { const tot = c.push + c.dirty + c.side + c.rear + c.wet + c.cold || 1, x = r * tot; r = x < c.push + c.wet * 0.7 + c.cold * 0.5 ? 0.1 : x < c.push + c.wet * 0.7 + c.cold * 0.5 + c.side ? 0.4 : x < tot - c.rear - c.wet * 0.3 ? 0.7 : 0.9; }
    if (r < 0.34) { b.hot = 1.03 + b.rng() * 0.05 * (1.3 - st.skill); b.hotS = (z.s1 + 25) % tr.L; } // in too hot: locks up, runs wide
    else if (r < 0.58) b.brkK *= 0.84 + b.rng() * 0.06;       // early: the car ahead draws away
    else if (r < 0.8) {                                        // misses the apex
      const sg = nextCornerSign(tr, Math.floor(z.s1 / tr.ds) % tr.N, 60) || nextCornerSign(tr, car.loc.i, 300);
      b.wide = -sg * (1.4 + b.rng() * 1.4 * (1.2 - st.skill)); b.wideA = (z.s1 - 40 + tr.L) % tr.L;
    } else b.cutS = (z.s1 + 15) % tr.L;                        // too much throttle on the way out
  }
  function makeBrain(car, prof, opts) {
    const b = {
      prof, pace: opts.pace || 1, aggr: opts.aggr == null ? 0.6 : opts.aggr,
      rng: U.rng(opts.seed || 1),
      bias: 0, mode: 'race', side: 0, defended: -1,
      ahead: null, gapAhead: 1e9, behind: null, gapBehind: 1e9, alongside: null,
      senseT: 0, react: opts.react || 0.25, startT: 0,
      stuckT: 0, noise: 1, noiseT: 0,
      pit: null, // {phase, box, serviceT}
      brkK: 1, zoneK: null,
      way: 0, late: 0, kCor: 0.93, wayN: (car.id % 5) / 5 * P.wayT, // the way on it has chosen (see weigh), and when it next thinks about it
    };
    if (opts.skill != null) b.style = styleOf(b, opts.skill, b.aggr);
    if (F1.Car && F1.Car.warmNum) F1.Car.warmNum(b); // (whole numbers given a fraction once: js/car.js warmNum)
    return b;
  }

  // How fast a car can lap as it is now: its speed plan's average (time-weighted, so the
  // harmonic mean), less what damage costs it. Used to tell a car too slow to race from a rival.
  function paceOf(c) {
    const p = c.brain && c.brain.prof;
    if (!p) return 0;
    if (p.hm == null) { let s = 0; for (let k = 0; k < p.length; k++) s += 1 / Math.max(5, p[k]); p.hm = p.length / s; }
    return p.hm * (c.dm ? c.dm.paceK : 1 - (c.wingDmg || 0) * 0.3);
  }

  // Whether a car here can still turn into the pit lane: on the open stretch after the entry
  // line, or already on the lane's side of the pit wall. A car that missed the opening and called
  // itself in further on steered into the end of the wall and stuck there on full throttle.
  function canJoinLane(tr, c) {
    const past = Tracks.fwd(tr, tr.pit.sIn, c.loc.s);
    if (past < pitOpen(tr)) return true;
    const pw = tr.pit.wall[c.loc.i];
    return !isNaN(pw) && c.loc.d * tr.pit.side > pw + 0.5;
  }

  // The way into the pit lane, as a speed plan for a car on its way in: the lane swings off the
  // track (Sierra's moves 14 m sideways in 110 m), and on that curve a car still at its braking-
  // board speed spun and sat in the entry backwards. The car's path in is the racing line, eased
  // across to the pit side over the straight before the entry (pitW), then the lane. Along the
  // lane its curvature meets a cornering limit with no help from downforce (PIT_LAT); before the
  // entry only the extra turning of the crossing counts (the racing line's own corners are the
  // plan's), at a gentle PIT_ACROSS sideways; then braked back from there at PIT_DEC. drive()
  // brakes for it ahead of time like any corner: applied on the spot, it braked a car in the middle
  // of the esses before. (The crossing used to be judged from the racing line's distance to the
  // pit side at every point, as if the car never moved over before it: that held a car to 80 km/h
  // at the entry line already on the pit side, two seconds a stop.)
  const PIT_LAT = 9, PIT_DEC = 11, PIT_ACROSS = 7, PIT_VMIN = 12;
  const REJOIN = 0.15; // (sideways per metre ahead, rejoining from off the road: about 8 degrees)
  // The straight before the pit entry, where a car crosses to the pit side. Only the straight: a
  // car that headed for the pit side a fixed 120 m out went across the grass when those 120 m
  // began in a fast chicane (gen-777: nearly every in-lap reset there).
  const PIT_RUN_MIN = 40;
  function pitRun(tr) {
    if (tr.pit.run == null) {
      let run = 0, kk = Math.floor(tr.pit.sIn / tr.ds);
      while (run < 260 && Math.abs(tr.line.kap[((kk % tr.N) + tr.N) % tr.N]) < 1 / 200) { run += tr.ds; kk--; }
      tr.pit.run = Math.max(PIT_RUN_MIN, run);
    }
    return tr.pit.run;
  }
  const ease01 = t => { t = Math.max(0, Math.min(1, t)); return t * t * (3 - 2 * t); };
  // how far over to the pit side a car on its way in is at point j: none at the start of the run,
  // all of it at the entry and along the lane. Eased in and out: a car that snapped across the
  // moment the run began, still turning out of the corner before it, spun (Lucerne).
  function pitW(tr, j) {
    const s = j * tr.ds, past = Tracks.fwd(tr, tr.pit.sIn, s);
    if (past < tr.pit.len) return 1;
    return ease01(1 - Tracks.fwd(tr, s, tr.pit.sIn) / pitRun(tr));
  }
  const pitTarget = (tr, j) => { const o = tr.pit.off[j]; return isNaN(o) ? tr.pit.side * (tr.hwA[j] - 1.8) : o; };
  function pitLaneV(tr) {
    const pit = tr.pit;
    if (pit.vLane) return pit.vLane;
    const N = tr.N, ds = tr.ds, v = new Float32Array(N).fill(1e3);
    // (the whole lane, not only up to the speed limit: a lane that swings far out from the track
    // inside its limit, as Monaco's does round the Rascasse, has bends the limit alone does not
    // make safe; there the speed may fall below the limit)
    const i0 = Math.floor(pit.sIn / ds), i1 = Math.floor((pit.sOut != null ? pit.sOut : pit.limitIn) / ds), iL = Math.floor(pit.limitIn / ds);
    const span = ((i1 - i0 + N) % N) + 2, spanL = ((iL - i0 + N) % N);
    const back = Math.round(pitRun(tr) / ds);
    const path = Float64Array.from(tr.line.off), W = new Float64Array(N);
    for (let k = -back; k <= span; k++) {
      const j = (i0 + k + N) % N, w = pitW(tr, j);
      W[j] = w; path[j] = tr.line.off[j] + (pitTarget(tr, j) - tr.line.off[j]) * w;
    }
    const kp = F1.Raceline.lineFromOffsets(tr, path).kap;
    // (an imported circuit's lane bends as its own line does)
    if (pit.path) { const W = pit.path; for (let k = 0; k <= span; k++) kp[(i0 + k) % N] = 0; for (let k = 0; k < W.n; k++) { const j = W.i[k]; if (Math.abs(W.kap[k]) > Math.abs(kp[j])) kp[j] = W.kap[k]; } }
    for (let k = -back; k <= span; k++) {
      const j = (i0 + k + N) % N;
      if (k >= 0) v[j] = Math.max(k <= spanL ? pit.limit : 7, Math.min(1e3, Math.sqrt(PIT_LAT / Math.max(Math.abs(kp[j]), 1e-5))));
      else if (W[j] > 0.01) v[j] = Math.max(PIT_VMIN, Math.min(1e3, Math.sqrt(PIT_ACROSS / Math.max(Math.abs(kp[j] - tr.line.kap[j]), 1e-5))));
    }
    // braked back from each point (and on to 400 m before the entry)
    for (let k = span; k > -Math.round(400 / ds); k--) {
      const j = (i0 + k + N) % N, n = (j + 1) % N;
      v[j] = Math.min(v[j], Math.sqrt(v[n] * v[n] + 2 * PIT_DEC * ds));
    }
    return (pit.vLane = v);
  }

  // overheated rear tyres are eased in curves the plan takes above this share of its grip
  // (Nordwald's spins came at 0.67 to 0.94; most of Varenna's flat curves run under 0.6)
  const HOT_LOAD = 0.35;
  const loadAt = (prof, i) => (prof && prof.load ? prof.load[i] : 1);

  // How far past the pit entry line the lane can still be joined: up to a little before the wall
  // between lane and track begins. A car that has not merged by then carries on round the lap.
  // whether a car on its way in is about to turn in to the pits (or level with the entry still): before that it is racing, and
  // the lane's own speeds, which run on beside the road past the entry, are not for it. A car called in on the start straight
  // used to crawl past the pits at the lane's speed with the whole field behind it
  const pitSoon = (tr, car) => Tracks.fwd(tr, car.loc.s, tr.pit.sIn) < 500 || Tracks.fwd(tr, tr.pit.sIn, car.loc.s) < pitOpen(tr);
  function pitOpen(tr) {
    if (tr.pit.openU == null) {
      let u = 0;
      while (u < 300) { const i = Math.floor(((tr.pit.sIn + u) % tr.L) / tr.ds) % tr.N; if (!isNaN(tr.pit.wall[i])) break; u += tr.ds; }
      tr.pit.openU = Math.max(0, Math.min(150, u - 15));
    }
    return tr.pit.openU;
  }
  // is car o letting car c by? (never assumed of a player who is driving)
  const yieldsTo = (race, o, c) => !!(o.brain && o.brain.yield === c && !(o.isPlayer && !race.autoPlayer && !o.brain.pit));

  // forward distance along the lap from car a to car b (centre to centre)
  function relS(tr, a, b) {
    let d = b.loc.s - a.loc.s;
    if (d > tr.L / 2) d -= tr.L; else if (d < -tr.L / 2) d += tr.L;
    return d;
  }

  // which way is the inside of the bend at each point (+1 left, -1 right, 0 straight): the racing line's
  // curvature over the next 80 m and the last 20, weighted toward here
  function insideOf(tr) {
    if (tr.insideSgn) return tr.insideSgn;
    const N = tr.N, o = new Float32Array(N), a = Math.round(20 / tr.ds), f = Math.round(80 / tr.ds);
    for (let i = 0; i < N; i++) {
      let acc = 0;
      for (let k = -a; k <= f; k++) acc += tr.line.kap[(i + k + N) % N] * (1 - Math.abs(k) / (f + 1));
      o[i] = U.clamp(acc / 0.02, -1, 1);
    }
    return (tr.insideSgn = o);
  }
  // the 10 m learning bucket of each sample (js/race.js THINK), worked out once per circuit
  function bucket10(tr, n) {
    if (tr.bk10 && tr.bk10.n === n) return tr.bk10;
    const o = new Int32Array(tr.N); for (let j = 0; j < tr.N; j++) o[j] = Math.floor(j * tr.ds / 10) % n;
    o.n = n; return (tr.bk10 = o);
  }
  // the flat run after a braking zone: from its end to the next braking point (worked out once per zone)
  function runAfter(tr, z) {
    if (z.runAfter != null) return z.runAfter;
    const n = upcomingZone(tr, (z.s1 + 1) % tr.L, tr.L);
    return (z.runAfter = n && n !== z ? Tracks.fwd(tr, z.s1, n.s0) : tr.L);
  }
  function nextCornerSign(tr, i, range) {
    const n = Math.round(range / tr.ds);
    let acc = 0;
    for (let k = 4; k < n; k++) acc += tr.line.kap[(i + k) % tr.N] * (1 - k / n);
    return Math.abs(acc) < 0.02 ? 0 : Math.sign(acc);
  }

  // How fast car b is really catching car a, ds metres ahead of it: its speed now against the speed a had at this same
  // place. Their speeds at the same moment say little: a car already on its brakes is 60 km/h slower than the one a
  // second behind it and is not being caught at all, and drivers who took that for a run dived for gaps from 30 m back.
  // Each car's speed is kept per 10 m of the lap as the others look round (sense)
  const trails = new WeakMap();
  function trailOf(tr, c) { const n = Math.ceil(tr.L / 10); let t = trails.get(c); if (!t || t.length !== n) trails.set(c, t = new Float32Array(n)); return t; }
  // (the race's clock went back: what was seen after that has not happened)
  function forget(race) { for (const c of race.cars) { trails.delete(c); ways.delete(c); } }
  function closingOn(tr, b, a, ds) {
    const now = b.speed - a.speed; if (ds < 7) return now;
    const t = trails.get(a), was = t ? t[Math.floor(b.loc.s / 10) % t.length] : 0;
    return was > 0 ? U.lerp(now, b.speed - was, Math.min(1, (ds - 7) / 6)) : now;
  }

  // How real the threat from the car behind is (0 none, 1 a pass on): close, closing, in the tow or with
  // DRS. A driver covers when the threat beats what their nerve lets go (no dice: the same situation
  // gets the same answer)
  function threatOf(b, car, v) {
    const a = b.behind; if (!a) return 0;
    const gT = b.gapBehind / Math.max(10, v), cl = b.closeBehind == null ? a.speed - v : b.closeBehind;
    return U.clamp(1 - gT / 0.8, 0, 1) * 0.6 + (cl > 2 ? 0.4 : cl > 0.3 ? 0.25 : 0) + (a.drsOpen ? 0.2 : 0) + (Math.abs(a.loc.d - car.loc.d) < 1.5 ? 0.1 : 0);
  }
  // A contact between two cars (js/race.js): each AI driver hit hard enough reacts, after a human
  // reaction time (above, in drive); and the one who caused it drives with more care for a while:
  // into the back of a car still in line, the car behind; side by side, the one that moved across.
  function onContact(race, a, c, power) {
    if (power < P.knockP) return;
    const tr = race.track;
    for (const x of [a, c]) { const b = x.brain; if (!b || !b.style || x.isPlayer && !race.autoPlayer) continue; b.knockT = P.knockT0 + P.knockTs * (1 - b.style.skill); b.knockSteer = x.ctl.steerDirect || 0; }
    const ds = relS(tr, a, c), dd = c.loc.d - a.loc.d;
    let fault = null;
    if (Math.abs(ds) > 0.75 * a.spec.len && Math.abs(dd) < 1.7) fault = ds > 0 ? a : c;
    else {
      const i = a.loc.i, lat = x => (x.vx * tr.nx[x.loc.i] + x.vy * tr.ny[x.loc.i]) * Math.sign(x === a ? dd : -dd);
      const la = lat(a), lc = lat(c);
      if (Math.max(la, lc) > 0.6) fault = la > lc ? a : c;
    }
    if (fault && fault.brain && fault.brain.style) fault.brain.cautionT = P.cautionT;
  }

  function sense(race, car) {
    const b = car.brain, tr = race.track;
    b.ahead = null; b.gapAhead = 1e9; b.behind = null; b.gapBehind = 1e9; b.alongside = null;
    b.near = b.near || [];
    b.near.length = 0;
    let along = 1e9;
    b.yellow = null;
    // (the marshals' flags: in a waved yellow zone, or not yet across the line after a safety car restart)
    const yz = F1.Race.yellowAt ? F1.Race.yellowAt(race, car.loc.s) : null;
    b.yZone = yz && yz.car !== car.id ? yz : null;
    b.noPass = !!b.yZone || !!(race.flags && car.lap < race.flags.restartLap);
    if (b.yZone) b.yellow = (b.yZone.s - car.loc.s + tr.L) % tr.L;
    for (const o of race.cars) {
      if (!o.retired) trailOf(tr, o)[Math.floor(o.loc.s / 10) % Math.ceil(tr.L / 10)] = o.speed;
      if (o === car || o.retired || o.ghostT > 0) continue;
      if (o.inLane !== car.inLane && !isNaN(tr.pit.wall[o.loc.i])) continue; // the pit wall separates us
      const ds = relS(tr, car, o);
      // (a local yellow: a car spun or stopped on the road within yellowM ahead, or 40 m behind)
      if (!o.inPit && !car.inPit && race.green && race.time - race.startTime > 10 && hazard(b, o) && (o.incident || Math.abs(o.loc.d) < tr.hwA[o.loc.i] + 3)) {
        const dy = ds >= -40 ? ds : ds + tr.L;
        if (dy < P.yellowM && (b.yellow == null || dy < b.yellow)) b.yellow = dy;
      }
      if (ds < -30 || ds > (o.speed < 40 ? 280 : 110)) continue;
      b.near.push(o);
      if (ds > 0 && ds < b.gapAhead) { b.gapAhead = ds; b.ahead = o; }
      if (ds < 0 && -ds < b.gapBehind) { b.gapBehind = -ds; b.behind = o; }
      if (Math.abs(ds) < 7.5 && Math.abs(o.loc.d - car.loc.d) < 4.8 && Math.abs(ds) < along) { along = Math.abs(ds); b.alongside = o; }
    }
    b.closeBehind = b.behind ? closingOn(tr, b.behind, car, b.gapBehind) : 0;
  }

  // a hazard, not a car racing: crashed, retired or crawling (the stopped car a yellow is waved for is passed,
  // on the clear side, never followed or held behind)
  // (crawling for the place it is in: under 12 m/s and under half of what the corner there is driven at, and not picking
  // up speed. Any car under 12 m/s used to count, which is every car in a street circuit's hairpin)
  function hazard(b, o) { return o.incident || o.retired || o.speed < Math.min(12, 0.5 * b.prof[o.loc.i]) && !(o.ax > 1.5); }

  // Following a car. A driver does not match the speed of the car ahead, which is already in the corner: he brakes where
  // it braked, a moment later. What has to be right is the time between the two cars at each place. So both are run on
  // over the road ahead, each at its own pace on the plan with the same engine and brakes, and at every place from where
  // the car ahead is now the time between them is held against what a car needs there (its length, a base margin, and
  // `head` seconds). The answer is the share of its own speed this car has to keep to: 1 when nothing need change.
  function follow(tr, b, car, o, ds, kMe, base, head, trouble) {
    const N = tr.N, prof = b.prof, ob = P.folSee && o.brain, op = o.brain && o.brain.prof || prof, fc = ob && ob.fc && ob.fc.t > b.fcNow - 0.1 && ob.folO != null ? ob.fc : null, kO = (o.brain && o.brain.kNow || 0.95) * (!fc && o.brain && o.brain.folF < 1 ? Math.max(0.6, o.brain.folF) : 1), st = Math.max(1, Math.round(5 / tr.ds)), h = st * tr.ds;
    const on = (v, cap, ab = 1) => v > cap ? Math.max(cap, Math.sqrt(Math.max(4, v * v - 2 * h * ab * (14 + 0.0045 * v * v))))
      : Math.min(cap, Math.sqrt(v * v + 2 * h * Math.min(11, 780 / Math.max(10, v) * Math.max(0, 1 - (v / 96) ** 3))));
    let v = Math.max(3, car.u), u = Math.max(3, o.speed), t = 0, j = car.loc.i, f = 1, h1 = 1;
    const n1 = Math.round(ds / h), n2 = Math.ceil(U.clamp(2.2 * v, 40, 160) / h), len = car.spec.len;
    // what each is going to do: this car on the way it has (ownWay), the one ahead on its own, and behind the car it follows itself,
    // as it reckons (b.fc). Drivers look past the car in front: two abreast a first corner goes at 70 km/h, not the line's 110, and
    // a field that found that out one gearbox at a time ran into itself
    const mine = P.folSee ? b.own : null, his = ob ? ob.own : null, F = P.folSee ? b.fcW || (b.fcW = { v: new Float32Array(90), i: 0, st: 1, n: 0, t: -9 }) : null;
    const cap = k => mine ? Math.min(prof[k], ownAt(mine, N, k)) * kMe : prof[k] * kMe;
    const capO = k => { let c = op[k] * kO; if (his) c = Math.min(c, ownAt(his, N, k) * kO); if (fc) { const q = Math.round(((k - fc.i + N) % N) / fc.st); if (q < fc.n) c = Math.min(c, fc.v[q]); } return c; };
    let fq = 0; if (F) { F.i = j; F.st = st; }
    // (the part of a step left over between the two cars' places, at this car's speed now)
    t = (ds - n1 * h) / v;
    for (let q = 0; q < n1; q++) { const w = on(v, cap(j), P.folAb); if (F && fq < 90) F.v[fq++] = v; t += 2 * h / (v + w); v = w; j += st; if (j >= N) j -= N; }
    let to = 0;
    for (let q = 0; q < n2; q++) {
      // (a gap that is only tighter than liked is opened over the next P.folEase seconds; one about to close altogether,
      // in the time there is. Putting every gap right at once made each car in a train brake harder than the last)
      const gap = t - to, like = (len + base) / u + head + (tr.brk[j] ? P.folZone : 0) - gap, hit = (len + P.folHit) / u - gap;
      if (like > 0) { const T = Math.max(P.folEase, t), k = T / (T + like); if (k < f) f = k; }
      if (hit > 0) { const T = Math.max(P.folHitT, t), k = T / (T + P.folG * hit); if (k < h1) h1 = k; }
      const x = trouble ? Math.min(u, capO(j)) : on(u, Math.max(capO(j), 3)), w = on(v, cap(j), P.folAb);
      if (F && fq < 90) F.v[fq++] = hit > 0 ? Math.min(v, u) : v; // (up against it, it will go as the car ahead goes)
      t += 2 * h / (v + w); to += 2 * h / (u + x); v = w; u = Math.max(3, x); j += st; if (j >= N) j -= N;
    }
    // (a gap tighter than liked is let run: it costs a little speed into the next corner, a few metres of its braking, and
    // never the throttle on a straight. Real drivers under half a second behind lift on 2 per cent of the road the field takes
    // flat and lose 8 km/h in a corner, OpenF1, Monza 2026; ours lifted on 24 and lost 21. The pedals are for a gap that would
    // close: b.folH)
    b.folH = h1;
    if (F) { F.n = fq; F.t = b.fcNow; b.fc = F; }
    return Math.min(h1, Math.max(P.folSoft, f));
  }

  const HURT_MARGIN = 0.93; // share of the speed its tyres allow that a car with a broken front wing uses

  // The speed a car with a broken front wing can take the bend at j. The plan is flat through a fast one because a whole car is
  // far from its limit there; with the wing gone the nose washes out in it, and it went off into the wall on its own, half a
  // minute after the touch that broke it. (The front end keeps what js/car.js leaves it.) Any speed for a car in one piece.
  // The bend is the one the plan reads (lineBend), not the line's own at that point: through a quick left and right the line bends to
  // a radius of 30 m where the car cuts to one of 126, and a car with a tenth of its wing gone braked from 254 to 40 km/h there
  function hurtV(tr, b, car, j) {
    const plan = b.prof;
    if (!car.dm || !(car.wingDmg > 0.05) || !plan.mu) return Infinity;
    const downforce = plan.kA * (1 - 0.45 * car.wingDmg) * car.dm.kDownF;
    return HURT_MARGIN * gripV(plan, j, Math.abs(lineBend(tr).k[j]), downforce);
  }

  // The speed a car's own way allows, where that is not the line: beside another car, on its grid lane, coming back from a pass.
  // The way it will go is laid out over the next few seconds as `control` steers it, toward the line within the room it has, and
  // where that bends tighter than the line does, the plan's own grip says how fast it can be driven. A driver on the outside
  // of the first corner lifts; ours came at the racing line's speed and ran 13 m wide. Station q ahead of o.i has o.v[q / o.st]
  // The crew let him go only when nobody is coming: a car on its way down the lane that would be beside him within the next
  // second and a half, or is turning in to a place further on. Not one stopping short of him, nor his team mate waiting
  // behind. (own: his place on an imported circuit's lane, null on the others)
  function laneClear(race, tr, car, p, own) {
    const pit = tr.pit, boxes = pit.boxS;
    for (const o of race.cars) {
      if (o === car || !o.inPit || o.retired || o.team === car.team || o.speed < 2) continue;
      const q = o.brain && o.brain.pit, g = own && q && q.u != null ? p.u - q.u : -relS(tr, car, o);
      if (g < -6 || g > 7 + o.speed * 1.5) continue;
      const stops = q && !q.served && (!o.isPlayer || race.autoPlayer);
      if (stops && (own ? own.u - pit.spots[o.team.idx].u : Tracks.fwd(tr, boxes[o.team.idx], boxes[car.team.idx])) > 3 && (own || Tracks.fwd(tr, boxes[o.team.idx], boxes[car.team.idx]) < tr.L / 2)) continue;
      return false;
    }
    return true;
  }
  // where across the road the pit lane ends (NaN: it has no marked end)
  function laneEnd(tr) {
    const pit = tr.pit, i = Math.round(pit.sOut / tr.ds) % tr.N;
    for (let q = 0; q < 12; q++) { const d = pit.off[(i - q + tr.N) % tr.N]; if (!isNaN(d)) return d; }
    return NaN;
  }
  // Leaving the pits: the speed he may have now, left metres short of the lane's end, to get round what comes after it. He
  // comes out at the edge of the road and stays there (see mergeLat), so a bend close behind the exit is driven on its own
  // tight way, not on the line, and he has to brake for it while still in the lane. (Monaco's first corner is 25 m past the
  // end: cars came out at 150 km/h, saw it there, and every one of them ended in the wall on the outside.)
  function exitV(tr, b, left) {
    const pit = tr.pit, W = pit.path;
    if (!b.prof.mu || !(left < 260)) return 1e3;
    if (!b.exit || b.exit.prof !== b.prof) {
      let i = Math.round(pit.sOut / tr.ds) % tr.N, d = W ? W.lat[W.n - 1] * pit.side : NaN;
      for (let q = 0; q < 12 && isNaN(d); q++) { const j = (i - q + tr.N) % tr.N; if (!isNaN(pit.off[j])) { d = pit.off[j]; i = j; } }
      if (isNaN(d)) return 1e3;
      const o = ownWay(tr, { prof: b.prof, lo: d - 0.6, hi: d + 0.6 }, { loc: { i, d }, h: Math.atan2(tr.ty[i], tr.tx[i]) }, 60);
      b.exit = { prof: b.prof, v: o && o.v.slice(0, o.n), h: o && o.st * tr.ds };
    }
    const E = b.exit; let vt = 1e3; if (!E.v) return vt;
    for (let q = 0; q < E.v.length; q++) { const v = E.v[q] * P.outK; vt = Math.min(vt, Math.sqrt(v * v + 2 * P.outB * Math.max(0, left + q * E.h - 4))); }
    return vt;
  }
  // How bent a way beside the racing line is, as the car feels it. The plan reads the bends of the line smoothed (Raceline.feltKap),
  // and a way beside it is that bend and what moving about beside the line adds to it (turnOf: over the stretch the plan's own bend
  // is a mean of, P.feltM metres to either side). The bend of the bare road was read before, at its sharpest point: a car with the
  // whole road to itself, 2 m off the line, was held to 123 km/h in a fast S where the plan does 215. sgn: which way a bend grows as
  // the place across the road does
  function lineBend(tr) {
    const L = tr.line; if (L.felt) return L.felt; let sgn = 0; for (let i = 0; i < tr.N; i += 7) sgn += tr.tx[i] * tr.ny[i] - tr.ty[i] * tr.nx[i];
    return (L.felt = { k: F1.Raceline.feltKap(tr, L, {}), sgn: Math.sign(sgn) });
  }
  const turnOf = (e, c, from, n, h) => { const W = Math.max(1, Math.round(P.feltM / h)), a = Math.max(from, c - W), z = Math.min(n - 2, c + W); return ((e[z + 1] - e[z - 1]) - (e[a + 1] - e[a - 1])) / (2 * h * Math.max(1, z - a) * h); };
  // the speed the tyres allow in a bend of k at place j with downforce kA; any speed where the downforce alone holds the car
  const gripV = (prof, j, k, kA) => {
    const mu = prof.mu * (prof.muAt ? prof.muAt[j] : 1), den = k - mu * kA;
    return den > 1e-6 ? Math.sqrt(9.81 * mu / den) : Infinity;
  };
  // the same on the way he has, no more than the plan's there; F: the plan's own bend
  const bendV = (prof, j, k, F) => (k > F + 2e-5 ? Math.min(prof[j], gripV(prof, j, k, prof.kA)) : prof[j]);
  // Within the room there is, the way that turns least: e, metres beside the line at n places h apart, between lo and hi, from place a to z.
  // A car kept to one side of the road does not copy the road's shape there, it sweeps from edge to edge of its own lane as the line
  // does over the whole road. What counts is the tightest place and not the sum of all turning, so each place weighs by how tight it is:
  // the way comes out as one even arc, not as two gentle ones with a sharp bend between them. Coarse places first, the finer ones
  // only round it off (k: the line's bend, sgn: lineBend)
  const swK = new Float64Array(600), swW = new Float64Array(600), swC = new Float64Array(600);
  function sweepIn(n, e, lo, hi, k, sgn, h, a, z, its) {
    const big = Math.ceil(n) + 4, K = big > 600 ? new Float64Array(big) : swK, W = big > 600 ? new Float64Array(big) : swW, C = big > 600 ? new Float64Array(big) : swC;
    for (let s = 4; s >= 1; s >>= 1) {
      const H = sgn * h * h * s * s, m = Math.floor((z - a) / s) - 2; if (m < 3) continue;
      for (let c = 0; c <= m + 1; c++) { const p = a + c * s; let g = 0, u = 0; for (let w = -s; w <= s; w++) if (p + w >= 0 && p + w < n) { g += k[p + w]; u++; } K[c] = g / u; }
      const turn = c => { const p = a + c * s; return K[c] + (e[p - s] - 2 * e[p] + e[p + s]) / H; };
      W.fill(1, 0, m + 2);
      for (let u = 0; u < (s === 4 ? its * 4 : 8); u++) {
        const even = s === 4 && u >= its * 2, step = even ? 0.7 : 1.3;
        if (even) for (let c = 0; c <= m + 1; c++) { const t = turn(c) * 100, w = (t * t + 0.04) ** 2; W[c] += (w - W[c]) * (u === its * 2 ? 1 : 0.3); }
        for (let c = 0; c <= m + 1; c++) C[c] = turn(c);
        for (let c = 1; c <= m; c++) {
          const p = a + c * s, A = W[c - 1], B = W[c], D = W[c + 1], y = Math.max(lo[p], Math.min(hi[p], e[p] - step * H * (A * C[c - 1] - 2 * B * C[c] + D * C[c + 1]) / (A + 4 * B + D))), d = (y - e[p]) / H;
          e[p] = y; C[c - 1] += d; C[c] -= 2 * d; C[c + 1] += d;
        }
      }
      if (s > 1) for (let c = 0; c <= m; c++) { const p = a + c * s; for (let w = 1; w < s; w++) { const y = e[p] + (e[p + s] - e[p]) * w / s; e[p + w] = Math.max(lo[p + w], Math.min(hi[p + w], y)); } }
    }
  }
  // Where the car beside this one will be across the road T seconds on, at place j: where it means to go, if it has decided so just now, or on
  // its way to the line. The room beside it is not what it is this moment: it moves out to the edge for the bend as well
  function besideAt(tr, now, o, T, j) {
    const d = o.loc.d, W = o.isPlayer ? null : ways.get(o), age = W ? now - W.t : 9;
    if (age >= 0 && age < 0.5) { const R = WN + 1, A = W.T, f = age + T; let q = 0; while (q < WN - 1 && A[q + 1] < f) q++; const w = Math.min(1, (f - A[q]) / (A[q + 1] - A[q])); return W.p[R + q] + (W.p[R + q + 1] - W.p[R + q]) * w; }
    return d + U.clamp(tr.line.off[j] - d, -3.5 * T, 3.5 * T);
  }
  const owL = new Float64Array(100), owR = new Float64Array(100), owK = new Float64Array(100), owD = new Float64Array(100);
  function ownWay(tr, b, car, v, now) {
    const i = car.loc.i, d0 = car.loc.d, line = tr.line.off, N = tr.N, lo = b.lo == null ? -99 : b.lo, hi = b.hi == null ? 99 : b.hi, gone = b.own ? (i - b.own.i + N) % N : 0;
    // (and, with a car beside him, the line stays in his lane over the next second: where it is about to cross to the other side of the car beside him he
    // has his own bend to drive, a tighter one on the inside, and the speed to come down for it before it starts)
    let in1 = true; if (b.sepIn) for (let q = 1; in1 && q <= 5; q++) { const L = line[(i + Math.round(v * 0.2 * q / tr.ds)) % N]; in1 = L > lo - 0.5 && L < hi + 0.5; }
    if (in1 && Math.abs(d0 - line[i]) < P.ownOff && line[i] > lo - P.ownOff && line[i] < hi + P.ownOff) return (b.own = null);
    if (b.own && gone * tr.ds < P.ownEvery) return b.own;
    const st = Math.max(1, Math.round(4 / tr.ds)), h = st * tr.ds, n = Math.min(80, Math.ceil((v * v / 24 + 40) / h)), E = edgeOf(tr), r = 5 * h / Math.max(8, v), prof = b.prof, FB = lineBend(tr);
    const o = b.own && b.own.k ? b.own : { v: new Float32Array(84), k: new Float32Array(84), d: new Float64Array(100), s: new Float64Array(101), y: new Float64Array(100) }, D = o.d, S = o.s, M = n + 12; o.i = i; o.st = st; o.n = n;
    // (from behind the car, along the way it has come: no kink where it is now)
    const ch = Math.cos(car.h), sh = Math.sin(car.h), sl = U.clamp((ch * tr.nx[i] + sh * tr.ny[i]) / Math.max(0.3, ch * tr.tx[i] + sh * tr.ty[i]), -0.3, 0.3);
    // (the cars level with him, the nearer one on either side: the room goes where they go)
    let sA = null, sB = null; if (b.sepIn && b.near) for (let k = 0; k < b.near.length; k++) {
      const c = b.near[k], g = Math.abs(b.nds[k]), dd = c.loc ? c.loc.d - d0 : 0; if (g > 15 || Math.abs(dd) > 4.8 || g > car.spec.len + 0.4 && Math.abs(dd) < 1.6) continue;
      if (dd > 0) { if (!sB || c.loc.d < sB.loc.d) sB = c; } else if (!sA || c.loc.d > sA.loc.d) sA = c;
    }
    let y = d0, w = line[i];
    for (let q = -6; q <= 0; q++) { D[q + 6] = d0 + sl * q * h; owL[q + 6] = lo; owR[q + 6] = hi; }
    for (let q = 1; q < n + 6; q++) {
      const j = (i + q * st) % N, L = line[j];
      const t = q * h / Math.max(8, v), l = owL[q + 6] = sA ? Math.min(lo, lo + besideAt(tr, now, sA, t, j) - sA.loc.d) : lo, m = owR[q + 6] = sB ? Math.max(hi, Math.min(hi + 9, hi + besideAt(tr, now, sB, t, j) - sB.loc.d)) : hi;
      // (over from where he is on the road or from where he is beside the line, whichever is the shorter way)
      const a = E.clamp(j, y + L - w), T = E.lane(j, U.clamp(E.clamp(j, L), l, m)); D[q + 6] = y = U.clamp(T, Math.min(a, y) - r, Math.max(a, y) + r); w = L;
    }
    // (from here on by how far it is from the line. A car moves across in a curve, not in corners: the mean over 28 m, twice, and then the best way
    // there is in the room he has)
    for (let q = 0; q < M; q++) D[q] -= line[(i + (q - 6) * st + N) % N];
    for (let u = 0; u < 2; u++) { S[0] = 0; for (let q = 0; q < M; q++) S[q + 1] = S[q] + D[q]; for (let q = 3 * (u + 1); q < M - 3 * (u + 1); q++) D[q] = (S[q + 4] - S[q - 3]) / 7; }
    // (it starts where he is and the way he is moving: the mean had it begin up to 2.5 m beside him, already past the turn he still had to make)
    { const vx = car.u * ch - car.v * sh, vy = car.u * sh + car.v * ch, sm = v > 5 ? U.clamp((vx * tr.nx[i] + vy * tr.ny[i]) / Math.max(1, vx * tr.tx[i] + vy * tr.ty[i]), -0.5, 0.5) : sl; for (let q = 0; q <= 6; q++) D[q] = d0 + sm * (q - 6) * h - line[(i + (q - 6) * st + N) % N]; }
    for (let q = 0; q < M; q++) { const j = (i + (q - 6) * st + N) % N, L = line[j]; owL[q] = Math.min(D[q], Math.max(owL[q], -E.LL[j]) - L); owR[q] = Math.max(D[q], Math.min(owR[q], E.RL[j]) - L); owK[q] = FB.k[j]; }
    sweepIn(M, D, owL, owR, owK, FB.sgn, h, 6, M - 5, 6);
    for (let q = 0; q < n; q++) { const j = (i + q * st) % N, k = o.k[q] = Math.abs(FB.k[j] + FB.sgn * turnOf(D, q + 6, 6, M, h)); o.v[q] = bendV(prof, j, k, Math.abs(FB.k[j])); }
    // (the line's felt bend is a mean over 40 m: true for a car with the road's whole width to straighten a quick left and right in. One kept to the
    // edge has not, so the way through the road as it lies, as even as his room lets it be, counts as well)
    if (P.trueK) {
      for (let q = 0; q < M; q++) {
        const p = i + (q - 6) * st + N, L = line[p % N], y = owD[q] = D[q] + L; owL[q] += L; owR[q] += L;
        let g = 0; for (let w = 0; w < st; w++) g += tr.kap[(p + w - (st >> 1)) % N]; owK[q] = g / st / Math.max(0.4, 1 - g / st * y);
      }
      sweepIn(M, owD, owL, owR, owK, FB.sgn, h, 6, M - 5, 6); o.y.set(owD);
      for (let q = 0; q < n; q++) {
        const j = (i + q * st) % N, c = q + 6, a = Math.max(6, c - P.trueW), z = Math.min(M - 2, c + P.trueW); let g = 0; for (let w = a; w <= z; w++) g += owK[w];
        const k = P.trueK * Math.abs(g / (z - a + 1) + FB.sgn * ((owD[z + 1] - owD[z - 1]) - (owD[a + 1] - owD[a - 1])) / (2 * h * Math.max(1, z - a) * h));
        if (k > o.k[q]) { o.k[q] = k; o.v[q] = Math.min(o.v[q], bendV(prof, j, k, Math.abs(FB.k[j]))); }
      }
    }
    // (and he can only come down to a tighter part ahead with the grip the bend he is in leaves for the brakes: held out of the line in a
    // bend that tightens, he has to slow for the end of it before it starts. Only back from where his way is slower than the line: the plan
    // for the line has its own braking in it)
    for (let q = n - 2; q >= 0 && P.ownBrk; q--) {
      const j = (i + q * st) % N, w1 = o.v[q + 1] * o.v[q + 1]; if (o.v[q + 1] >= prof[(j + st) % N] - 0.01 || o.v[q] * o.v[q] <= w1) continue;
      const use = Math.min(1, o.k[q] * w1 / ((prof.mu * (prof.muAt ? prof.muAt[j] : 1)) * (9.81 + prof.kA * w1)));
      o.v[q] = Math.min(o.v[q], Math.sqrt(w1 + 2 * h * P.ownBrk * (P.aCap0 + P.aCapV * w1) * Math.sqrt(1 - use * use)));
    }
    return (b.own = o);
  }
  // where that way is across the road at place j
  const ownD = (o, N, j) => { const x = Math.min(o.n + 1, ((j - o.i + N) % N) / o.st) + 6, q = Math.floor(x); return o.y[q] + (o.y[q + 1] - o.y[q]) * (x - q); };
  const ownAt = (o, N, j) => { const q = ((j - o.i + N) % N) / o.st; return q < o.n ? o.v[Math.round(q)] : 1e3; };

  // Distance until we must start braking for the next corner.
  function brakeRoom(tr, car) {
    const z = upcomingZone(tr, car.loc.s, 600);
    if (!z) return { room: 1e9, z: null };
    const d = Tracks.fwd(tr, car.loc.s, z.s0);
    return { room: d, z };
  }

  // how far place s is past place s0, the short way round (m, less than none before it)
  function relTo(tr, s, s0) { const d = Tracks.fwd(tr, s0, s); return d > tr.L / 2 ? d - tr.L : d; }
  // Where the car may be across the road at each point: over a kerb in the corners, all four
  // wheels on the asphalt everywhere else (Raceline.lineLimits). A stored line that strays
  // past it is pulled back in as it is driven. A kerb is worth its reach only at a kerb-worthy
  // speed: through a chicane taken fast (the road's radius is tight, the line's is not) the car
  // drifts half a metre to a metre wide of its line, and from the kerb's outer edge that is all four
  // wheels off and the lap deleted (two fast chicanes on a generated circuit did it every lap). So
  // the reach onto a kerb shrinks from all of it at 150 km/h until, by 230, the car aims 0.4 m
  // inside the white line: a full metre of drift still leaves the inner wheels on the asphalt.
  // (Not on the hand-made circuits: their coached lines already keep a wheel on at speed, and
  // trimming them only cost time.)
  function edgeOf(tr) {
    if (tr.aiEdge && tr.aiEdge.line === tr.line) return tr.aiEdge;
    const E = F1.Raceline.lineLimits(tr), coached = F1.Limits && F1.Limits[tr.id] && F1.Limits[tr.id].simB;
    let v = null;
    // (speeds from the Arcade plan, the quicker of the two, with its extra grip)
    if (!coached) try { v = F1.Raceline.speedProfile(tr, tr.line, F1.Car.SPEC, F1.Race.planOpts(tr, false, 1.12)); } catch (e) { v = tr.prof || null; }
    if (v) for (let i = 0; i < tr.N; i++) {
      const kmh = v[i] * 3.6;
      if (kmh <= KERB_V0) continue;
      const cap = 0.45 - KERB_TRIM * Math.min(1, (kmh - KERB_V0) / (KERB_V1 - KERB_V0)), cl = halfOf(tr, 0, i) + cap, cr = halfOf(tr, 1, i) + cap;
      if (E.L[i] > cl) E.L[i] = cl;
      if (E.R[i] > cr) E.R[i] = cr;
    }
    E.line = tr.line;
    // (off the line, beside another car, a third of a metre more from a wall than the line itself may leave: no driver threads a
    // gap at the wall as finely with a car next to it as alone. E.lane is E.clamp for them)
    const M = 0.35, WF = tr.wallFace, LL = Float32Array.from(E.L), RL = Float32Array.from(E.R), O = tr.line.off;
    if (WF) for (let i = 0; i < tr.N; i++) {
      // (a map's own line may brush a wall that stands closer to the road there than half a car and a hand: nobody else does)
      if (WF[0]) LL[i] = Math.min(LL[i], Math.max(-O[i], WF[0][i] - 1.25));
      if (WF[1]) RL[i] = Math.min(RL[i], Math.max(O[i], WF[1][i] - 1.25));
      if (WF[0] && WF[0][i] - LL[i] < 1.6) LL[i] = Math.max(-O[i], LL[i] - M);
      if (WF[1] && WF[1][i] - RL[i] < 1.6) RL[i] = Math.max(O[i], RL[i] - M);
    }
    // (where a wall sticks out into the road, a metre and more within a dozen metres, the room beside the line closes in ahead of
    // it, a metre in 25: steering for a point past the end of it takes the car through it, and a pass down that side is seen to
    // have no room before it is begun. Only there: held to that before every corner the line cuts, no two cars had room for one)
    const n = tr.N, w12 = Math.round(12 / tr.ds), w30 = Math.round(30 / tr.ds);
    if (WF) for (const [A, s, F] of [[LL, -1, WF[0]], [RL, 1, WF[1]]]) if (F) {
      const tip = []; for (let i = 0; i < n; i++) if (F[i] - 1.25 <= A[i] + 0.36 && F[(i + n - w12) % n] - F[i] > 1.2 && F[i] <= F[(i + n - 1) % n]) tip.push(i);
      for (const p of tip) { const r = Math.max(0, A[p] - s * O[p]); for (let q = 1; q <= w30; q++) { const i = (p + n - q) % n; A[i] = Math.min(A[i], s * O[i] + r + 0.04 * q * tr.ds); } }
    }
    E.LL = LL; E.RL = RL; E.WF = WF;
    E.lane = (j, y) => E.clamp(j, U.clamp(y, -LL[j], RL[j]));
    return (tr.aiEdge = E);
  }
  const KERB_V0 = 150, KERB_V1 = 230; // km/h
  const KERB_TRIM = 0.85; // m taken off the kerb reach by KERB_V1 (0.5 still lost laps at 1 m of drift)

  // Weighing the ways on. In traffic a driver has a handful of ways to go on: his own line, in behind a car, down either side of
  // one, each on the brakes at his mark or a little late. A few times a second he runs each of them on over the next seconds
  // against where the cars round him will be, and takes the one worth most to him, all of it in seconds: the road covered and
  // the speed at the end of it, the places he has at the next turn-in, and the risk of a touch by his nerve. Side by side, a
  // tow, a dive, backing out and single file are none of them rules here: they are what comes out.
  // What the road gives to a car kept to one side of it: the way round to the right (0) or the left (1) of a car at one of LANES
  // places across the road is laid out for the lap, the best one in that room as in ownWay, and driven at the plan's grip and brakes. k: share of the
  // plan's speed. A narrow road, a tight inside or a long way round the outside is all in there
  const LANES = 6, LANE_M = 4;
  function laneTable(tr, prof) {
    if (tr.aiLanes && tr.aiLanes.line === tr.line) return tr.aiLanes;
    const st = Math.max(1, Math.round(LANE_M / tr.ds)), n = Math.floor(tr.N / st), h = tr.L / n, O = tr.line.off, K = tr.line.kap, T = { line: tr.line, st, n, k: [] };
    // (G: the lap runs on over its start for that many places, to have it closed)
    const FB = lineBend(tr), E = edgeOf(tr), G = 64, R = n + 2 * G, [e, B, lo, hi, F] = [0, 1, 2, 3, 4].map(() => new Float64Array(R)), V = new Float64Array(n);
    for (let sd = 0; sd < 2; sd++) for (let q = 0; q < LANES; q++) {
      for (let p = 0; p < R; p++) {
        const j = ((p - G + n) % n) * st, l = 1.25 - halfOf(tr, 0, j), m = l + (halfOf(tr, 1, j) - 1.25 - l) * q / (LANES - 1); let x = (sd ? -E.LL[j] : Math.min(m, E.RL[j])) - O[j], y = (sd ? Math.max(m, -E.LL[j]) : E.RL[j]) - O[j];
        if (x > y) x = y = (x + y) / 2; lo[p] = x; hi[p] = y; e[p] = Math.max(x, Math.min(y, 0)); F[p] = FB.k[j];
      }
      sweepIn(R, e, lo, hi, F, FB.sgn, h, 4, R - 4, 60);
      for (let p = 1; p < R - 1; p++) B[p] = (e[p - 1] + e[p] + e[p + 1]) / 3; e.set(B);
      for (let p = 0; p < n; p++) { const j = p * st; V[p] = Math.abs(e[p + G]) > 0.05 ? bendV(prof, j, Math.abs(F[p + G] + FB.sgn * turnOf(e, p + G, 1, R, h)), Math.abs(F[p + G])) : prof[j]; }
      for (let p = 2 * n - 1; p >= 0; p--) { const c = p % n, w = V[(p + 1) % n]; V[c] = Math.min(V[c], Math.sqrt(w * w + 2 * h * (20 + 0.005 * w * w))); }
      const k = new Float32Array(n); for (let p = 0; p < n; p++) k[p] = Math.min(1, V[p] / prof[p * st]); T.k.push(k);
    }
    // (whose corner it will be, for two cars level: which side the next one's inside is, where it is one the cars slow for or lean
    // on their tyres in, and whether the turn-in is within 25 m: drive)
    T.cs = new Int8Array(n); T.ti = new Uint8Array(n);
    for (let p = 0; p < n; p++) {
      const j = p * st; let real = false; for (let q = 0, m = Math.round(80 / tr.ds); q <= m && !real; q += 3) { const u = (j + q) % tr.N; real = !!tr.brk[u] || Math.abs(K[u]) > 1 / 500 && loadAt(prof, u) > 0.5; }
      if (real) T.cs[p] = nextCornerSign(tr, j, 120);
      for (let q = 0, m = Math.round(25 / tr.ds); q <= m && !T.ti[p]; q += 2) if (Math.abs(K[(j + q) % tr.N]) > 1 / 250) T.ti[p] = 1;
    }
    return (tr.aiLanes = T);
  }
  const laneK = (tr, T, sd, m, j) => {
    const l = 1.25 - halfOf(tr, 0, j), r = halfOf(tr, 1, j) - 1.25, f = U.clamp((m - l) / Math.max(0.5, r - l), 0, 1) * (LANES - 1), q = Math.min(LANES - 2, Math.floor(f)), p = Math.min(T.n - 1, Math.floor(j / T.st)), a = T.k[sd * LANES + q][p];
    return a + (T.k[sd * LANES + q + 1][p] - a) * (f - q);
  };
  // (a car on the inside of a hairpin is 7 m long measured along the middle of the road, and the gap to the next one that much shorter)
  const along = (tr, i, y) => Math.max(0.55, Math.min(1.5, 1 - tr.kap[i] * y));
  const SEP = 3.35; // a car's width and a margin, middle to middle (m)
  // (a rollout: WN steps, the first WF of them WH seconds long, the rest as long as it takes to reach a second past the next
  // turn-in; WR cars reckoned with; cars within WL metres along the road are level)
  const WN = 34, WF = 20, WH = 0.125, WR = 8, WL = 6.2, WQ = [2, 4, 8, 12, 16];
  const wT = new Float64Array(WN + 1);
  const wS = new Float64Array(WR * (WN + 1)), wY = new Float64Array(WR * (WN + 1)), wV = new Float64Array(WR * (WN + 1)), wO = new Array(WR).fill(null), wW = new Float64Array(WR), wLag = new Float64Array(WR), wGap = new Float64Array(WR), wCut = new Float64Array(WR), wDy = new Float64Array(WR), wK = new Int32Array(WR);
  // (the way being tried, the best so far, and what each driver last decided: the others see him set off on it and count on it,
  // and his own pedals follow it. Place, side, speed and the braking a car ahead asks for, at each step)
  let wNow = new Float64Array(4 * (WN + 1)), wBest = new Float64Array(4 * (WN + 1)), wMine = new Float64Array(4 * (WN + 1)), wRisk = 0; const ways = new WeakMap();
  // The lane beside other cars, the same for the car on the road (plan) and for the rollouts: a car's width and a margin to
  // each. The cars that are level now come first, then those that are about to be, then where he would like to be: a wish to be
  // to the right of the car ahead never moves him over into the one beside him. Between two that leave too little he keeps to the middle
  const LN = { a: 0, b: 0, c: 0, d: 0, lo: 0, hi: 0, sq: false };
  const laneNew = () => { LN.a = LN.c = -1e9; LN.b = LN.d = 1e9; };
  // (another car at y, g metres ahead, on the driver's left or right, closing at cl; room: what it is left)
  function laneCar(g, y, right, cl, len, room) {
    // (cl: how fast the two come together. One going away is not arriving beside him: a leader still flat out at 275 km/h had his lane closed by a car 15 m
    // behind that was braking already, turned back across the road, slid and missed the corner)
    if (Math.abs(g) > 7.5 + P.sepLook * Math.max(0, cl)) return;
    if (Math.abs(g) < len + 0.6) { if (right) LN.b = Math.min(LN.b, y - room); else LN.a = Math.max(LN.a, y + room); }
    else if (right) LN.d = Math.min(LN.d, y - room); else LN.c = Math.max(LN.c, y + room);
  }
  function laneSet(lo, hi) {
    let { a, b, c, d } = LN; LN.sq = false;
    if (a > b) { a = b = (a + b) / 2; LN.sq = true; }
    c = Math.max(a, Math.min(c, b)); d = Math.min(b, Math.max(d, a)); if (c > d) { c = d = (c + d) / 2; LN.sq = true; }
    lo = Math.max(c, Math.min(lo, d)); hi = Math.min(d, Math.max(hi, c)); if (lo > hi) lo = hi = (lo + hi) / 2;
    LN.a = c; LN.b = d; LN.lo = lo; LN.hi = hi;
  }
  // The car on the road, for the rollouts: the engine (less drag in a tow) and the brakes as measured (js/ggv.js) over h
  // seconds, and where a driver goes for the brakes (control: the plan's own curve at the pedal's trigger, or the stop to a
  // little over the corner's speed at what the brakes really have, whichever comes first), once for each speed plan
  const brakesOf = (car, v) => 0.95 * (F1.GGV ? F1.GGV.brkZone(car.spec.phys, v) : 18 + 0.0045 * v * v) * (car.wetness > 0.05 ? 0.7 : 1);
  const brakesAt = (car, v, prof, j) => { const u = loadAt(prof, j) * (v / Math.max(5, prof[j])) ** 2; return brakesOf(car, v) * Math.sqrt(Math.max(0.06, 1 - u ** 4)); }; // (the tyres shared with the corner)
  const ENG = [9, 9, 9, 10.7, 11.3, 11.7, 11.4, 10, 9.5, 11.2, 10, 7, 5, 4.4, 2.4, 1.9, 1.5, 1.3, 0.9, 0, 0]; // (m/s^2 every 5 m/s, battery and all)
  const pull = (v, cap, tow, h, aB) => { if (v > cap) return Math.max(cap, v - h * aB); const f = Math.min(19.99, v / 5), i = Math.floor(f); return Math.min(cap, v + h * Math.min(12, ENG[i] + (ENG[i + 1] - ENG[i]) * (f - i) + (1 - tow) * 0.0018 * v * v)); };
  const lift = v => 2 + 0.001 * v * v;
  const towOf = (gap, dy) => 1 - 0.32 * Math.exp(-gap / 39 - dy * dy / 2.6);
  const envs = new WeakMap();
  function envOf(tr, car, prof) {
    let E = envs.get(prof); if (E) return E;
    const N = tr.N, h = tr.ds, C = new Float32Array(N); E = new Float32Array(N); let a = 99, c = 99;
    for (let p = 2 * N - 1; p >= 0; p--) {
      const j = p % N; a = Math.min(prof[j], Math.sqrt(a * a + 2 * h * 0.95 * P.brkOn * (P.aCap0 + P.aCapV * a * a)));
      c = Math.min(P.stopTol * prof[j], Math.sqrt(c * c + 2 * h * 0.97 * brakesOf(car, c))); E[j] = a; C[j] = c;
    }
    for (let j = 0; j < N; j++) E[j] = Math.min(E[j], C[(j + Math.round(P.stopLead * C[j] / h)) % N]);
    envs.set(prof, E); return E;
  }
  // Behind another car: the braking it takes, from step t on, not to be into the back of car q at any of the next moments,
  // where the two will be in the same tracks by then (bY: where this one will be across the road, after bT seconds). A driver
  // brakes for where the car ahead will be, not for its brake lights
  // (Where this one will be is the same for every car ahead: ownTrack works it out once a step, before the first of them. i, s:
  // where it is on the road, at least so many places on; e: its place beside the line, turn: how far it means to move from that)
  // Where a car is across the road a moment on, on its way to its place w beside the line (O, w at the new place; f: the share of the way it
  // makes by then). It moves over by most at the most, from the place it has on the road (y) or from the one it has beside the line (e),
  // whichever is the shorter way. Beside the line only, a car 8 m to the right of it was carried along as the line swept across the road
  // ahead of a corner, and out over the edge: every way on was reckoned on the grass, and the whole field braked for it
  const across = (y, e, w, O, f, most) => {
    const a = O + e + U.clamp((w - O - e) * f, -most, most), c = y + U.clamp((w - y) * f, -most, most);
    return (a - w) * (c - w) <= 0 ? w : Math.abs(a - w) < Math.abs(c - w) ? a : c;
  };
  // The same way across the road for a forecast: h seconds on from y, sloping p across the road, at v, in the lane lo to hi; at: the place on the road.
  // He steers a circle to the place he aims at (aimAt), which in the road's own terms is a spring and a damper: y'' = 2 (A - y - L y') / L^2, solved as it stands,
  // plus what the road ahead bends more or less than here, and never more of a turn than the tyres hold (P.sameA of the plan's)
  const SW = { y: 0, p: 0 }; let wSince = 1e9; // (wSince: how long ago the race started, for the shallow way off the grid)
  function sideStep(tr, prof, at, y, p, v, h, lo, hi, beside, T) {
    const N = tr.N, off = tr.line.off, K = tr.kap, E = edgeOf(tr), L = P.look0 + P.lookV * v; let D = v * h; const m = Math.min(4, Math.ceil(D / (0.7 * L))) || 1; D /= m;
    for (let q = 0; q < m; q++, at += D / tr.ds) {
      const a0 = Math.max(0, Math.round(at)), n = L / tr.ds, i = a0 % N, j = (a0 + Math.round(n)) % N, want = U.clamp(U.clamp(off[j], lo, hi), -E.LL[j], E.RL[j]); let A = aimAt(tr, want, i, j, y, L, v, beside, shallow(wSince + T)); const free = A === want;
      const k0 = K[i], kr = 0.4375 * K[(a0 + Math.round(n / 8)) % N] + 0.3125 * K[(a0 + Math.round(n * 3 / 8)) % N] + 0.1875 * K[(a0 + Math.round(n * 5 / 8)) % N] + 0.0625 * K[(a0 + Math.round(n * 7 / 8)) % N];
      const k = 2 * (A - y - L * p) / (L * L) + kr, km = P.sameA * prof.mu * (prof.muAt ? prof.muAt[i] : 1) * (9.81 + prof.kA * v * v) / Math.max(25, v * v);
      if (k > km || k < -km) { const a = (k > 0 ? km : -km) - k0; y += p * D + a * D * D / 2; p += a * D; continue; }
      A += (kr - k0) * L * L / 2; const x = D / L;
      if (free) { const e = Math.exp(-x), c = Math.cos(x) * e, d = Math.sin(x) * e, w = y - A, u = L * p; y = A + w * c + (w + u) * d; p = (u * c - (2 * w + u) * d) / L; }
      else { const c = (A - y) / L, e = Math.exp(-2 * x); y += c * D + (p - c) * (1 - e) * L / 2; p = c + (p - c) * e; } // (as far over as he goes at a time: the place moves on with him)
    }
    SW.y = y; SW.p = p;
  }
  const slopeOf = (tr, o) => { const i = o.loc.i, u = o.vx * tr.tx[i] + o.vy * tr.ty[i]; return u > 3 ? U.clamp((o.vx * tr.nx[i] + o.vy * tr.ny[i]) / u, -0.6, 0.6) : 0; };
  const bT = new Float64Array(WQ.length), bY = new Float64Array(WQ.length); let bY0 = 0;
  function ownTrack(t, off, N, ds, i, least, s, v, e, turn) {
    const t0 = wT[t], y = off[(i + Math.max(least, Math.round(s / ds))) % N] + e;
    for (let k = 0; k < WQ.length; k++) { const u = t + WQ[k]; if (u > WN) break; const T = bT[k] = wT[u] - t0, O = off[(i + Math.max(least, Math.round((s + v * T) / ds))) % N]; bY[k] = across(y, e, O + e + turn, O, 1, 3.5 * T); }
    bY0 = off[(i + Math.max(least, Math.round(s / ds))) % N] + e + U.clamp(turn, 0, 0);
  }
  function brakeFor(q, t, s, v, len, margin, brk) {
    const x = q * (WN + 1), t0 = wT[t]; let a = 0;
    for (let k = 0; k < WQ.length; k++) {
      const u = t + WQ[k]; if (u > WN) break;
      const T = bT[k]; if (Math.abs(bY[k] - wY[x + u]) > 2.1) continue;
      const D = Math.max(0.2, wS[x + u] - wLag[q] - s - len - Math.min(margin, 2 + 0.05 * wV[x + u])); let n = 2 * (v * T - D) / (T * T);
      if (n * T > v) n = v * v / (2 * D); if (n > a) a = n;
    }
    // (still in his tracks: whatever he means to do, he goes no nearer than he could brake for if the way past does not open)
    if (Math.abs(bY0 - wY[x + t]) < 2.1) {
      const c = v - wV[x + t], D = wS[x + t] - wLag[q] - s - len - 0.5; let n = c > 0 ? Math.max(0, wV[x + t] - wV[x + t + 2]) / (wT[t + 2] - t0) + c * c / (2 * Math.max(0.3, D)) : 0; if (c > 0 && wV[x + t] > wV[x + t + 2]) {
        // (not as hard as he does and at the same moment, a row of cars doing that stops a car's length earlier with each: hard enough not to be on him where he is at his slowest)
        const aq = (wV[x + t] - wV[x + t + 2]) / (wT[t + 2] - t0); let w = wV[x + t + 2]; for (let u = t + 3; u <= WN && wV[x + u] < w; u++) w = wV[x + u];
        n = Math.min(n, (v * v - w * w) / (2 * Math.max(0.3, D - P.rowT * v + (wV[x + t] * wV[x + t] - w * w) / (2 * aq))));
      } if (n > P.wayOut * brk && n > a) a = n;
    }
    return a;
  }
  // where the cars round this one will be: as each has decided, or else on its own plan, in the room it keeps now, behind
  // whoever is ahead of it in its lane
  function reckon(race, car, b, T, nerve) {
    const tr = race.track, N = tr.N, off = tr.line.off, E = edgeOf(tr), R = WN + 1, near = d => (d < 0 ? -1.5 * d : d); let n = 0;
    // (the nearest, front to back)
    for (let q = 0; q < b.near.length; q++) {
      const d = b.nds[q]; if (d > 90 || d < -28 || b.near[q].inPit) continue;
      let p = n < WR ? n++ : WR; for (; p > 0 && near(b.nds[wK[p - 1]]) > near(d); p--) if (p < WR) wK[p] = wK[p - 1];
      if (p < WR) wK[p] = q;
    }
    wK.subarray(0, n).sort((x, y) => b.nds[y] - b.nds[x]);
    for (let r = 0; r < n; r++) wO[r] = b.near[wK[r]];
    for (let r = 0; r < n; r++) {
      const o = wO[r], c = o.brain, g = b.nds[wK[r]], row = r * R, human = o.isPlayer && !race.autoPlayer, i = o.loc.i, stop = hazard(b, o), pr = c && c.prof || b.prof, kO = stop ? 1 : human ? 0.95 : c.kCor; let len = o.spec.len / along(tr, i, o.loc.d);
      let s = g, y = o.loc.d, v = Math.max(0, o.speed); wLag[r] = 0; wS[row] = s; wY[row] = y; wV[row] = v;
      // (what being ahead of it is worth: the place, and the time a slower car would cost from behind it. Nothing for a car on another
      // lap, one that waves this one by or one that is stopped)
      wW[r] = stop || Math.abs(o.dist - car.dist) > tr.L * 0.5 || yieldsTo(race, o, car) ? 0 : P.wayPos * (0.6 + 0.8 * nerve) + (P.wayPos ? P.wayPace * U.clamp(paceOf(car) / Math.max(1, paceOf(o)) - 1, 0, 0.04) : 0);
      const W = !human && !stop && ways.get(o), age = W ? race.time - W.t : 9;
      if (age >= 0 && age < 2.5 * P.wayT) {
        const M = W.p, A = W.T; let q = 0; while (q < WN - 1 && A[q + 1] < age) q++;
        const w0 = (age - A[q]) / (A[q + 1] - A[q]), s0 = M[q] + (M[q + 1] - M[q]) * w0, dy = y - M[R + q] - (M[R + q + 1] - M[R + q]) * w0, dv = v - M[2 * R + q] - (M[2 * R + q + 1] - M[2 * R + q]) * w0; let back = 0;
        for (let t = 1; t <= WN; t++) {
          const f = age + wT[t]; while (q < WN - 1 && A[q + 1] < f) q++;
          const w = Math.min(1, (f - A[q]) / (A[q + 1] - A[q])), x = row + t;
          wS[x] = g - s0 + M[q] + (M[q + 1] - M[q]) * w + Math.max(0, f - A[WN]) * M[2 * R + WN]; wY[x] = M[R + q] + (M[R + q + 1] - M[R + q]) * w + dy * Math.max(0, 1 - wT[t]); wV[x] = M[2 * R + q] + (M[2 * R + q + 1] - M[2 * R + q]) * w;
          // (it is a little quicker or slower than it meant to be; and what the cars ahead of it have done since it last looked
          // comes down the row at once: nobody is where the car in front of him still is)
          { const k = Math.exp(-wT[t]); wS[x] += dv * (1 - k) - back; wV[x] = Math.max(0, wV[x] + dv * k); }
          for (let p = 0; p < r; p++) { const z = p * R + t; if (wS[p * R] > g && Math.abs(wY[z] - wY[x]) < 2) { const over = wS[x] - wS[z] + len + Math.min(1, 0.5 * Math.max(0, wS[p * R] - g - len)); if (over > 0) { back += over; wS[x] -= over; wV[x] = Math.min(wV[x], wV[z]); } } }
        }
        continue;
      }
      // (a driver sees the side another car keeps to; of one that nobody drives for him, only where it is)
      const lo = !human && c.lo != null ? c.lo : -99, hi = !human && c.hi != null ? c.hi : 99, EV = envOf(tr, o, pr), same = !human && !stop; let e = y - off[i], p1 = same ? slopeOf(tr, o) : 0;
      for (let t = 1; t <= WN; t++) {
        const h = wT[t] - wT[t - 1], j = (i + Math.max(0, Math.round((s - g + v * h) / tr.ds))) % N, O = off[j], slow = tr.brk[j] || Math.abs(tr.line.kap[j]) > 1 / 500, aB = brakesAt(o, v, pr, j); len = o.spec.len / along(tr, j, y);
        let cp = stop ? v : Math.min(EV[(j + Math.round(P.wayLead * v / tr.ds)) % N], slow ? pr[j] * kO : 99), tow = 1, w = v;
        if (!stop) { if (lo > O) cp *= laneK(tr, T, 0, lo, j); if (hi < O) cp *= laneK(tr, T, 1, hi, j); }
        const eT = stop ? e : human ? e * Math.max(0, 1 - h / 2) : U.clamp(U.clamp(O, lo, hi), -E.LL[j], E.RL[j]) - O;
        w = pull(v, cp, 1, h, aB); let own = false;
        for (let p = 0; p < r; p++) {
          const x = p * R + t - 1, gp = wS[x] - s, dy = Math.abs(wY[x] - y); if (gp <= 0 || gp > 90) continue;
          if (!own) { own = true; ownTrack(t - 1, off, N, tr.ds, i, 0, s - g, v, e, eT - e); }
          const a = brakeFor(p, t - 1, s, v, len, Math.max(0.3, 0.8 * (gp - len)), aB);
          if (a > P.wayBrk * aB) w = Math.min(w, Math.max(0, v - h * Math.min(aB, a))); else if (a > lift(v)) w = Math.min(w, Math.max(0, v - h * lift(v)));
          if (gp < 25 && dy < 2.2) { const vs = wV[x + 1] + (gp - len - 1.5 - P.wayHead * v) / 0.8; if (w > vs) w = Math.min(w, Math.max(vs, v - h * lift(v), 0)); }
        }
        if (same) { const s0 = s; s += (v + w) / 2 * h / Math.max(0.6, 1 - tr.kap[j] * y); sideStep(tr, pr, i + (s0 - g) / tr.ds, y, p1, (v + w) / 2, h, lo, hi, c.sepIn, wT[t - 1]); y = SW.y; p1 = SW.p; v = w; e = y - off[(i + Math.max(0, Math.round((s - g) / tr.ds))) % N]; }
        else { s += (v + w) / 2 * h / Math.max(0.6, 1 - tr.kap[j] * y); v = w; const O2 = off[(i + Math.max(0, Math.round((s - g) / tr.ds))) % N]; y = across(y, e, O2 + eT, O2, 1 - Math.exp(-h * v / (P.look0 + P.lookV * v + 0.01)), 5 * h); e = y - O2; }
        wS[row + t] = s; wY[row + t] = y; wV[row + t] = v;
      }
    }
    return n;
  }
  // the next turn-in: how far ahead, how far to its braking zone, and which side is the inside
  function turnIn(tr, s) {
    let z = null, d = 500; for (const q of tr.brakeZones) { const u = Tracks.fwd(tr, s, (q.s1 - 10 + tr.L) % tr.L); if (u < d) { d = u; z = q; } }
    if (z && z.ins == null) { const a = Math.floor(((z.s1 + 10) % tr.L) / tr.ds); let k = 0; for (let q = -15; q <= 15; q++) k += tr.line.kap[(a + q + tr.N) % tr.N]; z.ins = Math.abs(k) > 0.002 ? Math.sign(k) : 0; }
    return z ? { d, ins: z.ins, brk: relTo(tr, z.s0, s) } : null;
  }
  // whether a car g behind another it means to go by, closing at cl, is out of its tracks yet: from as far back as the move
  // across takes, and always before the brakes go on (brk m ahead): nobody moves across under braking
  const pulledOut = (g, cl, brk, v) => g < 9 + 1.3 * Math.max(0, cl) || brk < v;
  // What a lane beside another car costs: that lane goes where the car goes. Two cars level through a bend sweep across the road together,
  // each beside the other's own way, and lose what the road's width does not leave them; a lane held where it is now, all the way
  // round (laneTable), is another and far slower thing. For every car round this one and either side of it (0 to its right, 1 to its
  // left), at each step: the share of the plan's speed there
  const shK = new Float64Array(WR * 2 * (WN + 1)), shE = new Float64Array(WN + 1), shV = new Float64Array(WN + 1);
  function besideK(tr, prof, i, n) {
    const FB = lineBend(tr), N = tr.N, off = tr.line.off, E = edgeOf(tr), R = WN + 1;
    for (let q = 0; q < n; q++) for (let sd = 0; sd < 2; sd++) {
      const x = q * R, o = (q * 2 + sd) * R, at = t => (i + Math.round(wS[x + t] / tr.ds) + N) % N;
      for (let t = 0; t <= WN; t++) { const j = at(t), y = U.clamp(wY[x + t] + (sd ? -SEP : SEP), -E.LL[j], E.RL[j]) - off[j]; shE[t] = sd ? Math.min(0, y) : Math.max(0, y); }
      for (let t = 0; t <= WN; t++) {
        const s = wS[x + t], j = at(t); let a = Math.max(0, t - 1), z = Math.min(WN, t + 1); while (a > 0 && s - wS[x + a] < P.feltM) a--; while (z < WN && wS[x + z] - s < P.feltM) z++;
        const d1 = wS[x + a + 1] - wS[x + a], d2 = wS[x + z] - wS[x + z - 1]; let c = 0;
        if (z - a > 1 && d1 > 0.5 && d2 > 0.5) c = ((shE[z] - shE[z - 1]) / d2 - (shE[a + 1] - shE[a]) / d1) / Math.max(1, (wS[x + z] + wS[x + z - 1] - wS[x + a] - wS[x + a + 1]) / 2);
        shV[t] = bendV(prof, j, Math.abs(FB.k[j] + FB.sgn * c), Math.abs(FB.k[j]));
      }
      for (let t = WN; t >= 0; t--) { if (t < WN) { const w = shV[t + 1] ** 2; shV[t] = Math.min(shV[t], Math.sqrt(w + 2 * Math.max(0, wS[x + t + 1] - wS[x + t]) * (20 + 0.005 * w))); } shK[o + t] = Math.min(1, shV[t] / prof[at(t)]); }
    }
  }
  // one way on, driven for WN steps: what it is worth (s). way 0 the line, 1 in behind car r, 2 past it on side sg,
  // 4 covering the inside. (Straight on beside the line to the turn-in used to be one too: its forecast put the car through the bend from
  // out there at 190 km/h where it managed 95 to 140, and cars with nobody near went in 8 m off the line)
  function worth(tr, b, car, T, n, way, r, sg, late, z, v0, care, vE) {
    const N = tr.N, off = tr.line.off, K = tr.line.kap, FB = lineBend(tr), E = tr.aiEdge, prof = b.prof, EV = envOf(tr, car, prof), i = car.loc.i, kMe = b.kCor, R = WN + 1, L0 = car.spec.len; let len = L0 / along(tr, i, car.loc.d);
    let s = 0, y = car.loc.d, e = y - off[i], v = v0, val = late ? -P.wayLate : 0, fade = 1, done = false, safe = 1, moved = 0, p1 = slopeOf(tr, car);
    for (let q = 0; q < n; q++) { wLag[q] = wCut[q] = 0; wGap[q] = wS[q * R]; wDy[q] = y - wY[q * R]; }
    wNow[0] = 0; wNow[R] = y; wNow[2 * R] = v; wNow[3 * R] = 0;
    const place = turn => { done = true; for (let q = 0; q < n; q++) { if (!wW[q]) continue; let rel = -wGap[q]; if (turn && z.ins && Math.abs(rel) < WL && Math.abs(wDy[q]) > 1.6) rel += wDy[q] * z.ins > 0 ? 2.8 : -2.8; val += wW[q] * U.clamp(0.5 + rel / 11, 0, 1); } };
    for (let t = 1; t <= WN; t++) {
      const h = wT[t] - wT[t - 1], j = (i + Math.round((s + v * h) / tr.ds)) % N, O = off[j], bend = Math.abs(K[j]), slow = bend > 1 / 500 || tr.brk[j], aB = brakesAt(car, v, prof, j); len = L0 / along(tr, j, y);
      let lo = -99, hi = 99, first = -1, stack = 0, cap = Math.min(EV[(j + Math.round(P.wayLead * v / tr.ds)) % N] * (late ? 1.02 : 1), slow ? prof[j] * kMe * (late && tr.brk[j] ? 1.03 : 1) : 99), tow = 1, ask = 0;
      // the lane this way keeps to
      if (way === 4) { if (!z || s < z.d) { lo = b.defL; hi = b.defR; } }
      else if (way) {
        const g = wGap[r], yr = y - wDy[r];
        if (way === 2 && g > -7 && pulledOut(g, v - wV[r * R + t - 1], z ? z.brk - s : 1e3, v)) { if (sg > 0) lo = yr + SEP; else hi = yr - SEP; }
        else if (way === 2 && g > -7 && sg * wDy[r] > 2) { lo = y - 0.4; hi = y + 0.4; }
        else if (g > len + 1 && bend < 1 / 300) { lo = yr - 0.8; hi = yr + 0.8; }
        else if (way === 1 && g > -len) cap = Math.min(cap, Math.max(P.giveMin * cap, wV[r * R + t] - 1.5));
      }
      const put = way === 2 && (lo > -99 || hi < 99); let beside = 1; // (put: out of the tracks of the car he is going by)
      laneNew();
      for (let q = 0; q < n; q++) {
        const g = wGap[q], dy = wDy[q], a = Math.abs(dy), cl = g > 0 ? v - wV[q * R + t - 1] : wV[q * R + t - 1] - v;
        if (a < 4.8 && (Math.abs(g) < len + 0.4 || a > 1.6)) laneCar(g, y - dy, dy < 0, cl, len, SEP);
        if (a < 4.8 && a > 1.6 && Math.abs(g) <= 7.5 + P.sepLook * Math.max(0, cl) || q === r && put) beside = Math.min(beside, shK[(q * 2 + (a > 1.6 ? dy < 0 : sg < 0)) * R + t]);
        if (g > 0 && g < 40 && a < 2.2) { tow = Math.min(tow, towOf(g, a)); stack++; first = q; if (slow) cap *= 1 - 0.045 * Math.exp(-g / 15); }
      }
      laneSet(lo, hi); lo = LN.lo; hi = LN.hi;
      // (what keeps him off the line costs its speed: another car, or, defending, a lane held where it is. A car free to go
      // back to the line has only the bend of the way back on top of the line's own, and not a lane held out there all the way round)
      if (way !== 4) cap *= beside; else { if (lo > O) cap *= laneK(tr, T, 0, lo, j); if (hi < O) cap *= laneK(tr, T, 1, hi, j); }
      if (lo <= O && hi >= O) { const u = P.backK * (P.look0 + P.lookV * v), k = Math.abs(FB.k[j] + FB.sgn * e / (u * u)), mu = prof.mu * (prof.muAt ? prof.muAt[j] : 1), den = k - mu * prof.kA; if (k > Math.abs(FB.k[j]) && den > 1e-6) cap = Math.min(cap, Math.sqrt(9.81 * mu / den)); }
      let want = U.clamp(O, lo, hi); want = U.clamp(want, -E.LL[j], E.RL[j]);
      // (level with a car into a corner: the one whose corner it is not gives way, as drive has it)
      { const p = Math.min(T.n - 1, Math.floor(j / T.st)), ins = T.cs[p]; if (ins) {
        let al = -1, ag = 7.5; for (let q = 0; q < n; q++) if (Math.abs(wGap[q]) < ag && Math.abs(wDy[q]) < 4.8 && (Math.abs(wDy[q]) > 1.6 || wGap[q] < 0)) { al = q; ag = Math.abs(wGap[q]); }
        if (al >= 0) { const g = wGap[al], onIn = wDy[al] * ins > 0; if (!(onIn ? g <= len / 2 : g < -len / 2) && (g > -len / 2 || LN.sq) && (!onIn || T.ti[p])) cap = Math.min(cap, Math.max(P.giveMin * cap, wV[al * R + t - 1] - 0.5)); }
      } }
      const eT = want - O; let w = pull(v, cap, tow, h, aB), own = false;
      // behind a car: on the brakes in time for where it will be, and easing off to open a gap that is tighter than he likes.
      // (The risk is there until it is: with the square of the speed, and with every car stacked up ahead in the same tracks,
      // whose braking comes down the row)
      for (let q = 0; q < n; q++) {
        const g = wGap[q], a0 = Math.abs(wDy[q]); if (g <= 0 || g > 90 || g < WL && a0 > 1.6) continue;
        if (!own) { own = true; ownTrack(t - 1, off, N, tr.ds, i, -Infinity, s, v, e, eT - e); }
        const a = brakeFor(q, t - 1, s, v, len, Math.max(0.3, 0.8 * (g - len)), aB);
        if (a > P.wayBrk * aB) { const u = Math.max(0, v - h * Math.min(aB, a)); if (u < w) { w = u; ask = Math.min(aB, a); } } else if (a > lift(v)) { const u = Math.max(0, v - h * lift(v)); if (u < w) { w = u; ask = Math.max(ask, 0.01); } }
        // (on his way past it he keeps his foot in and takes the tow: the gap he likes is for a car he means to stay behind. What would run into it
        // is braked for above all the same)
        if (g < 25 && a0 < 2.2 && !(way === 2 && q === r && g > len + P.passOn)) { const vs = wV[q * R + t] + (g - len - 1.5 - P.wayHead * v) / 0.8; if (w > vs) { w = Math.min(w, Math.max(vs, v - h * lift(v), 0)); ask = Math.max(ask, 0.01); } }
      }
      if (first >= 0) safe *= 1 - Math.min(0.9, P.wayStop * h * stack * (v / 80) ** 2 * U.clamp(1 - (wGap[first] - len) / Math.max(1, P.wayGap * v), 0, 1));
      const s0 = s, v1 = (v + w) / 2; s += v1 * h / Math.max(0.6, 1 - tr.kap[j] * y); v = w;
      { const O2 = off[(i + Math.round(s / tr.ds)) % N], f = 1 - Math.exp(-h * v / (P.look0 + P.lookV * v + 0.01)); if (Math.abs(eT) >= Math.abs(e)) moved += Math.min(5 * h, Math.abs(eT - e) * f); // (going back to the line is no move to pay for)
        sideStep(tr, prof, i + s0 / tr.ds, y, p1, v1, h, lo, hi, LN.a > -1e8 || LN.b < 1e8, wT[t - 1]); y = SW.y; p1 = SW.p; e = y - O2; }
      const turn = 2.6 * Math.abs(y - wNow[R + t - 1]) / Math.max(1, s - wNow[t - 1]);
      fade *= Math.exp(-0.2 * h); wNow[t] = s; wNow[R + t] = y; wNow[2 * R + t] = v; wNow[3 * R + t] = ask;
      for (let q = 0; q < n; q++) {
        const x = q * R + t, g0 = wGap[q], dy0 = wDy[q]; let g = wS[x] - wLag[q] - s, yq = wY[x];
        if (g < WL && g > -WL) {
          // (level already: the other car leaves its room as well)
          if (Math.abs(dy0) > 1.6 && Math.abs(g0) < WL + 2) { const m = dy0 > 0 ? Math.min(yq, y - SEP) : Math.max(yq, y + SEP); if (m !== yq) yq = U.clamp(m, -E.LL[j], E.RL[j]); }
          // (a car crossing the road is turned across it, and wider by that)
          const a = Math.abs(y - yq) - (Math.abs(dy0) > 1.6 ? Math.min(1.2, turn + 2.6 * Math.abs(wY[x] - wY[x - 1]) / Math.max(1, wS[x] - wS[x - 1])) : 0);
          if (a < 2.1) { if (g0 < -WL + 1) {
            // (it has to get its speed down to this one's by then, with what brakes it is not using already: a way across the nose
            // of a car that cannot is a crash like any other)
            const c = wV[x] - v; if (c > 0) wCut[q] = Math.max(wCut[q], U.clamp(c / (Math.max(4, brakesOf(car, wV[x]) - Math.max(0, wV[x - 1] - wV[x]) / h) * Math.max(0.1, wT[t] - 0.25)) - 0.6, 0, 1));
            wLag[q] += g + WL; g = -WL;
          } else if (Math.abs(g) < len + 0.3) safe *= 1 - fade * (0.4 + 0.6 * Math.min(1, (2.1 - a) / 2.1)); } // (one coming up from behind stays there)
          else if (a < 3) safe *= 1 - P.wayNear * fade * Math.min(1, h * 4) * (3 - a) / 0.9;
        }
        wGap[q] = g; wDy[q] = y - yq;
      }
      if (!done && z && s >= z.d) place(true);
    }
    if (!done) place(false);
    for (let q = 0; q < n; q++) safe *= 1 - wCut[q];
    wRisk = 1 - safe;
    return val + (s + 0.8 * v) / vE - P.wayHit * care * (1 - safe) - P.wayMove * moved;
  }
  function weigh(race, car, b, v, br) {
    const tr = race.track, st = b.style, nerve = st ? U.clamp(st.nerve, 0, 1) : 0.5, T = laneTable(tr, b.prof), z = turnIn(tr, car.loc.s), care = (1.3 - 0.6 * nerve) * (b.cautionT > 0 ? 2 : 1);
    const far = z ? U.clamp(z.d / Math.max(8, v, 0.5 * (v + Math.min(85, Math.sqrt(v * v + 16 * z.d)))) + P.wayOn, 3.6, P.wayFar) : 4.5, h2 = Math.max(WH, (far - WF * WH) / (WN - WF));
    for (let t = 1; t <= WN; t++) wT[t] = wT[t - 1] + (t <= WF ? WH : h2);
    b.turnD = z ? z.d : 1e3; b.turnB = z ? (car.loc.s + z.brk + tr.L) % tr.L : null;
    wSince = race.time - race.startTime; const n = reckon(race, car, b, T, nerve); besideK(tr, b.prof, car.loc.i, n); const vE = U.clamp(b.prof[(car.loc.i + Math.round(v * far * 0.8 / tr.ds)) % tr.N], 15, 90), brake = br.room < v * far * 0.6, old = b.way, oldO = b.target, oldS = b.side; let best = -1e9, bestR = 0, mine = -1e9, mineR = 0, mineL = 0;
    const judge = (way, r, sg) => { for (let late = 0; late <= (brake && way === 2 ? 1 : 0); late++) {
      const w = worth(tr, b, car, T, n, way, r, sg, late, z, v, care, vE), o = r < 0 ? null : wO[r];
      if (way === old && sg === oldS && (o === oldO || way === 0)) { if (w > mine) { mine = w; mineR = wRisk; mineL = late; const x = wMine; wMine = wNow; wNow = x; } }
      else if (w > best) { best = w; bestR = wRisk; b.way = way; b.target = o; b.side = sg; b.late = late; const x = wBest; wBest = wNow; wNow = x; }
    } };
    for (let q = 0; q < n; q++) wGap[q] = wS[q * (WN + 1)];
    const g0 = Array.from(wGap.subarray(0, n)); b.way = 0;
    if (b.mode === 'defend') judge(4, -1, 0); else judge(0, -1, 0);
    // (the cars level with this one and the nearest ahead)
    for (let q = n - 1, m = b.mode === 'defend' ? 3 : 0; q >= 0 && m < 3; q--) {
      const g = g0[q]; if (g < -WL || g > 60) continue; m++;
      const o = wO[q], dy = car.loc.d - o.loc.d, lev = g < WL && Math.abs(dy) > 1.6;
      judge(1, q, 0);
      // (flags: no move that is not alongside already)
      if (b.noPass || b.yellow != null) { if (g > 1.5 && !yieldsTo(race, o, car) && !hazard(b, o)) continue; }
      // (nor across the road under braking: a car not on that side of it by now stays where it is)
      for (const sg of [1, -1]) if (lev ? dy * sg > 0 : !(z && z.brk < 0) || dy * sg > SEP - 1.5) judge(2, q, sg);
    }
    // (the cars round him count on the way he is on: he leaves it for one that is worth clearly more and clear of all of them as they
    // are going now, or for one that is half the risk. Otherwise he stays on it, and brakes on it)
    if (mine > -1e9 && (best < mine + P.wayKeep || bestR > P.wayClear && bestR > 0.5 * mineR)) { b.way = old; b.target = oldO; b.side = oldS; b.late = mineL; const x = wBest; wBest = wMine; wMine = x; best = mine; }
    for (let q = 0; q < n; q++) wO[q] = null;
    let W = ways.get(car); if (!W) ways.set(car, W = { p: new Float64Array(4 * (WN + 1)), T: new Float64Array(WN + 1) }); W.t = race.time; W.T.set(wT); W.p.set(wBest);
  }
  // what the way it has chosen asks of the pedals now, for the car ahead: the speed a moment on, and the braking, held to the
  // way's own speed and place. Null when it has not weighed anything lately (alone, defending, in a queue behind the safety car)
  const PED = { v: 0, a: 0 };
  function pedalsOf(race, car, v) {
    const W = ways.get(car), age = W ? race.time - W.t : 9; if (!(age >= 0 && age < 1.5 * P.wayT)) return null;
    const M = W.p, A = W.T, R = WN + 1;
    let k = 1; while (k < WN - 1 && A[k] < age) k++;
    const ask = Math.max(M[3 * R + k], M[3 * R + k + 1]); PED.v = 1e3; PED.a = 0;
    if (ask > 0) { PED.v = wayV(M, A, k - 1, age + 0.15); if (ask > 0.01) PED.a = Math.max(0, ask + 3 * (v - wayV(M, A, k - 1, age))); }
    return PED;
  }
  // (the way's own speed at f seconds on, looked for from its step q)
  function wayV(M, A, q, f) { while (q < WN - 1 && A[q + 1] < f) q++; const w = Math.min(1, (f - A[q]) / (A[q + 1] - A[q])), x = 2 * (WN + 1) + q; return M[x] + (M[x + 1] - M[x]) * w; }

  // Between two looks he still has his eyes on the cars within reach, as they are at this moment: the braking it takes now not to
  // be into the back of one of them, which is what that car is braking with itself (or has to, for the one ahead of it: it
  // comes down the row at once) and the speed between them lost over what is left of the gap
  const latV = (tr, o) => o.vx * tr.nx[o.loc.i] + o.vy * tr.ny[o.loc.i];
  function tight(car, b, v) {
    let need = 0;
    for (let k = 0; k < b.near.length; k++) {
      const o = b.near[k], ds = b.nds[k], c = v - o.speed; if (ds <= 0 || ds > 25 || o.inPit || c <= 0.3) continue;
      // (as the two bodies lie and move, not along the road: in a hairpin that is metres out)
      const ch = Math.cos(car.h), sh = Math.sin(car.h), rx = o.x - car.x, ry = o.y - car.y, dh = o.h - car.h, sd = Math.abs(Math.sin(dh)), cd = Math.abs(Math.cos(dh)), hl = car.spec.len / 2;
      const u = (car.vx - o.vx) * ch + (car.vy - o.vy) * sh, G = rx * ch + ry * sh - hl - hl * cd - 0.97 * sd, z = ry * ch - rx * sh, w = 0.97 + hl * sd + 0.97 * cd; if (u <= 0.3 || G < -1.5) continue;
      const D = Math.max(0.2, G - 0.3), t = Math.min(1, 2 * D / u), z1 = z + ((o.vy - car.vy) * ch - (o.vx - car.vx) * sh) * t;
      if (z * z1 > 0 && Math.min(Math.abs(z), Math.abs(z1)) > w + 0.1 + 0.2 * t) continue; // (clear of it to one side all the way)
      const aL = Math.min(brakesOf(car, o.speed), Math.max(0, -o.ax, o.brain && o.brain.brkNow || 0)); let a = aL + u * u / (2 * D);
      // (braking just as hard and at the same moment gives away the whole gap at the end of it, and down a row each car stops that much sooner than
      // the one ahead: hard enough not to be into it if it went on braking to a stop is what it takes)
      if (aL > 1) a = Math.min(a, v * v / (2 * (Math.max(0.2, D - P.rowK) + o.speed * o.speed / (2 * aL))));
      if (a > need) need = a;
    }
    return (b.brkNow = need);
  }

  // The road's edge either side (sd 0 the driver's left, 1 the right), metres from its middle: an imported track's painted line,
  // each side for itself, on our own circuits half the width. outBy: how far a place across the road is past it (under 0: on it)
  const halfOf = (tr, sd, i) => (tr.edge ? tr.edge[sd][i] : tr.hwA[i]);
  const outBy = (tr, i, d) => (tr.edge ? Math.max(d - tr.edge[1][i], -d - tr.edge[0][i]) : Math.abs(d) - tr.hwA[i]);

  // The planner outputs a lateral corridor [lo, hi] (absolute offsets from the
  // centreline). The driver follows the racing line clamped into that corridor.
  function plan(race, car, dt) {
    const b = car.brain, tr = race.track, i = car.loc.i;
    const lineOff = tr.line.off[i];
    // where another car's lane may be aimed for when passing, to the left and to the right
    const limL = halfOf(tr, 0, i) - 1.25, limR = halfOf(tr, 1, i) - 1.25;
    // the corridor reaches out as far as the racing line does over the next stretch, so the
    // line is never trimmed where it uses a kerb (see Raceline.lineLimits), while a car
    // squeezed by another is not pushed past the asphalt where there is no kerb
    // (the stretch's reach depends on the place alone, so it is worked out once per circuit point:
    // every car did this scan every step, and the look-ahead's rollouts ten thousand times more)
    const LL = edgeOf(tr);
    if (!LL.cLo) {
      LL.cLo = new Float64Array(tr.N); LL.cHi = new Float64Array(tr.N);
      for (let p = 0, n = Math.round(60 / tr.ds); p < tr.N; p++) {
        let a = 1e9, z = -1e9;
        for (let q = 0; q <= n; q += 2) { const j = (p + q) % tr.N, o = LL.clamp(j, tr.line.off[j]); if (o > z) z = o; if (o < a) a = o; }
        LL.cLo[p] = a; LL.cHi[p] = z;
      }
    }
    let lo = Math.min(-limL, LL.cLo[i]), hi = Math.max(limR, LL.cHi[i]);
    if (tr.lineRoom) { lo = Math.max(lo, lineOff - tr.lineRoom[0][i]); hi = Math.min(hi, lineOff + tr.lineRoom[1][i]); }
    // in the wet, off the painted kerbs (near ice) and a metre clear of the edge: the car runs
    // wide on less grip, and a wheel on the grass or in the gravel there is a spin
    if (car.wetness > 0.05) {
      const wl = 0.55 + P.wetEdge * Math.min(1, car.wetness * 1.5);
      lo = Math.max(lo, wl - halfOf(tr, 0, i)); hi = Math.min(hi, halfOf(tr, 1, i) - wl);
    }
    const v = Math.max(0, car.u);
    const sinceStart = race.time - race.startTime;
    const br = brakeRoom(tr, car);
    // a new braking zone: where this driver goes for the pedal this time
    // (kept by where it starts, not as the zone itself: that is a piece of the circuit's own table, and a car's
    // state is written over in place when a flashback comes back, js/simworker.js put: the zone the driver had
    // been in was overwritten with another, and nobody braked for it for the rest of the race)
    const zk = br.z ? br.z.s0 : br.z;
    if (b.style && zk !== b.zoneK) {
      b.zoneK = zk;
      const g = b.rng() + b.rng() + b.rng() - 1.5, st = b.style;
      b.brkK = U.clamp(st.brk * (1 + g * st.brkVar), 0.92, 1.08);
      // A mistake needs a cause (2026-12-13; it used to come at a base rate on an empty road too): someone
      // on the gearbox, dirty air off a car close ahead, a car alongside, worn or hot rears, a wet road,
      // cold tyres. Alone on the road, on good tyres in the dry, a driver does not get a stop wrong.
      if (br.z && sinceStart > 6) {
        const vv = Math.max(10, v), wr = Math.max(car.wheels[0].wear, car.wheels[1].wear, car.wheels[2].wear, car.wheels[3].wear);
        const cold = Math.max(0, Math.min(1, (F1.Car.toptOf ? F1.Car.toptOf(car, tr) - 25 - Math.min(car.wheels[0].temp, car.wheels[2].temp) : 0) / 30));
        const c = {
          push: b.behind && b.gapBehind / vv < 1 ? 0.9 * (1 - b.gapBehind / vv) : 0,
          dirty: b.ahead && b.gapAhead / vv < 0.8 ? 0.7 * (1 - b.gapAhead / vv / 0.8) : 0,
          side: b.alongside ? 0.8 : 0,
          rear: Math.max(0, wr - 0.3) * 1.6 + (b.hotRear || 0) * 0.6,
          wet: Math.min(1, car.wetness) * 1.6,
          cold: cold * 0.8,
        };
        const cause = c.push + c.dirty + c.side + c.rear + c.wet + c.cold;
        if (cause > 0.05 && b.rng() < st.err * P.errK * cause * (b.cautionT > 0 ? 0.5 : 1)) misjudge(race, car, b, br.z, c);
      }
    }
    // refresh longitudinal distances to the cars we are tracking
    b.nds = b.nds || [];
    for (let k = 0; k < b.near.length; k++) b.nds[k] = relS(tr, car, b.near[k]);
    const dsOf = o => { const k = b.near.indexOf(o); return k < 0 ? relS(tr, car, o) : b.nds[k]; };

    // which way on among the cars round it (see weigh)
    if (b.mode === 'pass' || b.mode === 'tow') b.mode = 'race';
    {
      let any = false; for (let k = 0; k < b.near.length && !any; k++) any = b.nds[k] > -12 && b.nds[k] < 60 && !b.near[k].inPit;
      if (!any || b.mode !== 'race' && b.mode !== 'defend' || b.pit && (b.pit.phase !== 'approach' || pitSoon(tr, car)) || b.yield || b.mergeLat != null || race.sc && race.sc.state !== 'none') { b.way = 0; b.target = null; b.late = 0; b.wayN = (car.id % 5) / 5 * P.wayT; }
      else { b.turnD -= v * dt; if ((b.wayN -= dt) <= 0) { b.wayN = P.wayT; weigh(race, car, b, v, br); } }
      const o = b.target;
      if (o) {
        const ds = dsOf(o), straight = Math.abs(tr.line.kap[i]) < 1 / 300;
        if (o.retired || ds < -7 || ds > 75) { b.way = 0; b.target = null; b.late = 0; }
        else if (b.way === 2 && pulledOut(ds, v - o.speed, b.turnB == null ? 1e3 : relTo(tr, b.turnB, car.loc.s), v)) {
          b.mode = 'pass';
          if (b.side > 0) lo = Math.max(lo, Math.min(limR, o.loc.d + SEP)); else hi = Math.min(hi, Math.max(-limL, o.loc.d - SEP));
        } else if (b.way === 2 && b.side * (car.loc.d - o.loc.d) > 2) { b.mode = 'pass'; lo = Math.max(lo, Math.min(limR, car.loc.d - 0.4)); hi = Math.min(hi, Math.max(-limL, car.loc.d + 0.4)); } // (out already: he stays there)
        else if (ds > car.spec.len + 1 && straight) {
          // straight behind the car ahead, for the most tow
          b.mode = 'tow'; const t = U.clamp(o.loc.d, -limL, limR); lo = Math.max(lo, t - 0.8); hi = Math.min(hi, t + 0.8);
        }
      }
      // on the brakes late: as far as they dare
      if (b.late && b.style) b.brkK = Math.max(b.brkK, U.clamp(b.style.brk * (1 + 0.05 * b.style.nerve), 0.95, 1.08));
    }
    // the exit: stuck behind into a corner that opens onto a long straight,
    // this corner is driven for the exit from a little further back (drive: the gap kept) and the run comes on
    // the straight after it, in the tow
    if (P.exitK && br.z && b.exitZ !== br.z && b.ahead && b.gapAhead < 30 && !b.noPass && !b.yield && !b.hazard
      && (b.stuckBehind || 0) > P.exitStuck && runAfter(tr, br.z) > P.exitStr) b.exitZ = br.z;
    if (b.exitZ) { const past = Tracks.fwd(tr, b.exitZ.s1, car.loc.s); if (past < tr.L / 2 && past > 80) b.exitZ = null; }
    // Letting a faster car by. A car about to be lapped (blue flags), or one too slow to race (damage,
    // or far off the pace of the car behind), does not fight: on a straight it moves off the line to
    // the side the faster car is not on and lifts once it is alongside, so the pass is done before the
    // next braking zone instead of a queue forming behind it. In the corners it drives its own line.
    // (Not on the way into the pits: that car is moving over anyway.)
    {
      const fb = b.behind;
      let y = null;
      if (fb && b.gapBehind < 70 && sinceStart > 8 && !car.inPit && !b.pit && !fb.inPit && !fb.finished && !car.finished && !(race.sc && race.sc.state !== 'none')) {
        const lapping = fb.dist > car.dist + tr.L * 0.5;
        const slower = fb.isPlayer && !race.autoPlayer
          ? car.bestLap && fb.bestLap && fb.bestLap < car.bestLap * 0.95
          : paceOf(car) < paceOf(fb) * 0.95;
        if (lapping || slower) y = fb;
      }
      if (y !== b.yield) { b.yield = y; b.yieldSide = y ? (Math.abs(y.loc.d - car.loc.d) > 1 ? -Math.sign(y.loc.d - car.loc.d) : -(Math.sign(lineOff) || 1)) : 0; }
      b.yieldLift = false;
      if (y) {
        if (b.mode === 'defend') b.mode = 'race';
        // a much faster car closing in: never drift across into its path (in a corner or out of
        // one, where the line would take this car back over), only away from it
        const yds0 = relS(tr, car, y), cl = y.speed - car.speed;
        if (yds0 > -70 && yds0 < 4 && cl > 6) {
          if (y.loc.d > car.loc.d) hi = Math.min(hi, Math.max(lo, car.loc.d + 0.15)); else lo = Math.max(lo, Math.min(hi, car.loc.d - 0.15));
        }
        let straightNow = true;
        for (let q = 0; straightNow && q * tr.ds < 70; q += 2) if (Math.abs(tr.line.kap[(i + q) % tr.N]) > 1 / 400) straightNow = false;
        if (straightNow && br.room > 40) {
          const yl = b.yieldSide * Math.max(1.2, halfOf(tr, b.yieldSide > 0 ? 1 : 0, i) - 2.4);
          // (only into a lane nobody else is using or about to use)
          let free = true;
          for (let k = 0; k < b.near.length && free; k++) { const o = b.near[k]; if (o !== y && b.nds[k] > -30 && b.nds[k] < 20 && Math.abs(o.loc.d - yl) < 3) free = false; }
          if (free) { if (b.yieldSide > 0) lo = Math.max(lo, Math.min(hi, yl - 0.6)); else hi = Math.min(hi, Math.max(lo, yl + 0.6)); }
          // (the lift once it is beside, not while it is still lined up behind)
          b.yieldLift = yds0 > -12 && yds0 < 6 && Math.abs(y.loc.d - car.loc.d) > 1.2;
        } else if (yds0 > -30 && yds0 < 2 && br.room < 160) {
          // into a corner with it right behind: the inside of the corner is conceded (the outside held to
          // the apex, the brakes a touch early), so it is by on the way in instead of a queue to the next
          // straight (blue flags: let the leaders by within the next few corners)
          const ins = nextCornerSign(tr, i, 200);
          if (ins > 0) hi = Math.min(hi, Math.max(lo, U.clamp(car.loc.d, -limL, limR), -0.3));
          else if (ins < 0) lo = Math.max(lo, Math.min(hi, U.clamp(car.loc.d, -limL, limR), 0.3));
          b.brkK = Math.min(b.brkK || 1, P.yieldBrk);
        }
      }
    }
    // defend: one move to the inside when someone is close before a braking zone
    if (b.mode === 'race' && b.behind && !b.yield && !b.noPass && !b.alongside && b.gapBehind < 16 && b.aggr > 0.3 && sinceStart > 4) {
      const z = br.z;
      // only on a true straight that runs all the way to the braking zone
      let onStraight = br.room < 300;
      for (let q = 0; onStraight && q * tr.ds < br.room; q += 2) if (Math.abs(tr.line.kap[(i + q) % tr.N]) > 1 / 700) onStraight = false;
      if (z && onStraight && br.room < 300 && br.room > 90 && b.defended !== z.s0 && b.closeBehind > -2) {
        // inside of the corner this braking zone feeds
        const apex = Math.floor(((z.s1 + 10) % tr.L) / tr.ds);
        let k = 0;
        for (let q = -15; q <= 15; q++) k += tr.line.kap[(apex + q + tr.N) % tr.N];
        b.defended = z.s0;
        if (Math.abs(k) > 0.002 && (!b.style || threatOf(b, car, v) >= 1 - 0.5 * U.clamp(b.style.nerve, 0, 1))) { b.mode = 'defend'; b.defSide = Math.sign(k); b.defZone = z.s0; b.defLat = null; }
      }
    }
    // cover: an attacker with a run who pulls out of the tow gets the door shut on the side
    // he picked, once, while he is still behind (moving across a car already alongside is a crash)
    if (b.mode === 'race' && b.behind && !b.yield && !b.noPass && b.aggr > 0.3 && sinceStart > 4 && br.z && b.defended !== br.z.s0) {
      const a = b.behind, rel = a.loc.d - car.loc.d;
      if (b.gapBehind > car.spec.len + 1.5 && b.gapBehind < 14 && Math.abs(rel) > 1.5 && b.closeBehind > 0.5 && br.room > 60 && br.room < 450 && !b.alongside && car.ctl.brake < 0.05
        && br.room > v * v / (2 * 38) * (1 - (br.z.vOut * br.z.vOut) / Math.max(1, v * v)) + 15) {
        b.defended = br.z.s0;
        if (!b.style || threatOf(b, car, v) >= 0.9 - 0.5 * U.clamp(b.style.nerve, 0, 1)) { b.mode = 'defend'; b.defSide = Math.sign(rel); b.defZone = br.z.s0; b.defLat = U.clamp(a.loc.d, -limL, limR); }
      }
    }
    if (b.mode === 'defend') {
      if (b.alongside && Math.sign(b.alongside.loc.d - car.loc.d) === b.defSide) b.mode = 'race';
      else if (b.defLat != null) { lo = Math.max(lo, b.defLat - 0.8); hi = Math.min(hi, b.defLat + 0.8); }
      else if (b.defSide > 0) lo = Math.max(lo, halfOf(tr, 1, i) - 3.4); else hi = Math.min(hi, 3.4 - halfOf(tr, 0, i));
      b.defL = lo; b.defR = hi;
      // hold the inside until the braking point, then drive the corner normally
      const toZone = Tracks.fwd(tr, car.loc.s, b.defZone);
      let bend = false;
      for (let q = 0; q < Math.round(40 / tr.ds); q += 2) if (Math.abs(tr.line.kap[(i + q) % tr.N]) > 1 / 600) bend = true;
      const past = Tracks.fwd(tr, b.defZone, car.loc.s);
      if (bend || (P.defHold ? past < tr.L / 2 && past > 250 : toZone > tr.L - 40 || toZone < 25)) b.mode = 'race';
    }
    // just out of the pits: ease across to the racing line instead of diving for it
    if (b.mergeLat != null) {
      const target = U.clamp(lineOff, lo, hi);
      // always aim a little across from where the car really is, never far away
      b.mergeLat = car.loc.d + U.clamp(target - car.loc.d, -1.5, 1.5);
      if (Math.abs(car.loc.d - target) < 0.4) b.mergeLat = null;
      else {
        lo = Math.max(lo, b.mergeLat - 0.6); hi = Math.min(hi, b.mergeLat + 0.6);
        if (lo > hi) lo = hi = b.mergeLat;
        b.mode = 'race';
        b.lo = lo; b.hi = hi; b.squeezed = false;
        b.desired = U.clamp(lineOff, lo, hi); b.bias = b.desired - lineOff;
        return;
      }
    }
    // A car stopped or crawling on the road ahead: pick the side with more road and take it, at the
    // distance a car needs to do that at this speed. Nothing else above may veto this: no run is
    // needed to go round a parked car, and waiting behind it is how a whole field stops.
    b.hazard = null;
    {
      const reach = v * v / 40 + 30;
      let hz = null, hzd = 1e9;
      // (P.crawlK: a car far under the speed the road allows there, a damaged one limping round, is
      // a hazard too, and stays one while this car waits behind it: judged against the road, not
      // against this car's own speed, which drops to the crawler's once it has caught it)
      for (let k = 0; k < b.near.length; k++) {
        const o = b.near[k], ds = b.nds[k];
        if (!(ds > 0 && ds < reach && ds < hzd) || o.inPit) continue;
        // (not off the grid, where every car is still slow against the road)
        const crawl = P.crawlK > 0 && race.time - race.startTime > 8 && o.speed < P.crawlK * b.prof[o.loc.i] && ds < 80;
        // (slow for the place it is in, that is. It used to be any car under 72 km/h, or 65 km/h slower than this one:
        // every car ahead in a slow corner or already on its brakes, and the field swerved round cars driving normally,
        // at Monaco's harbour chicane into the end of a wall)
        const slow = hazard(b, o) || sinceStart > 8 && !(race.sc && race.sc.state !== 'none') && o.speed < 0.45 * b.prof[o.loc.i] && !(o.ax > 1.5)
          && !(o.brain && o.brain.ahead && o.brain.gapAhead < 14 && !hazard(b, o.brain.ahead)); // (nor a car waiting in a queue)
        if (crawl || slow && v > o.speed + 4) { hz = o; hzd = ds; }
      }
      if (hz) {
        const E = edgeOf(tr), j = hz.loc.i, rR = E.R[j] - hz.loc.d, rL = hz.loc.d + E.L[j], sg = rR >= rL ? 1 : -1, room = Math.max(rR, rL);
        if (room > 2.4) {
          b.hazard = hz;
          if (b.mode === 'tow' || b.mode === 'pass') { b.mode = 'race'; b.target = null; b.way = 0; }
          const lat = hz.loc.d + sg * Math.min(room - 0.2, 3);
          if (sg > 0) { lo = Math.max(lo, Math.min(lat, hi)); hi = Math.max(hi, lat); } else { hi = Math.min(hi, Math.max(lat, lo)); lo = Math.min(lo, lat); }
        }
      }
    }
    // keep a car's width plus margin to anyone alongside (P.sepLook: from that many seconds before
    // the cars overlap, at the speed they close; P.sepMeet: a car coming across from further off counts by where it is
    // that many seconds on; P.sepHard: that room is kept at once, not eased
    // into by the lane's rate limit below, which left a moment wheel to wheel as a car arrived)
    laneNew();
    for (let k = 0; k < b.near.length; k++) {
      const o = b.near[k], ds = b.nds[k]; if (Math.abs(ds) > 40) continue;
      // (a car further on counts by its place beside the line, which crosses the road on the way there: one 10 m ahead in the same tracks
      // looked as if it were beside him, and he braked from 175 to 103 km/h to leave it room. But only if he could still stop behind it
      // with both on the brakes: from one he will be level with first he keeps clear, on the side he is on)
      const far = U.clamp((Math.abs(ds) - car.spec.len - Math.max(0, (v * v - o.speed * o.speed) * Math.sign(ds)) / (2 * brakesOf(car, v)) - P.sepStop) / 2, 0, 1);
      const at = o.loc.d - far * (tr.line.off[o.loc.i] - tr.line.off[i]), dd = at - car.loc.d;
      // (nose to tail in the same tracks is following, not side by side: no room to give there. A car 10 m behind
      // another used to be pushed off the line by it into every corner)
      // (Two cars coming together from both sides of the road, each for the same free lane, had a third of a second from the 4.8 m at which
      // they first made room to the touch. An AI car goes where it has decided to, a player's as it moves now)
      let meet = 0; if (Math.abs(ds) < 20 && Math.abs(dd) > 1.6) {
        const sg = Math.sign(dd), T = P.sepMeet, mine = latV(tr, car) * sg, to = o.isPlayer && !race.autoPlayer ? o.loc.d + latV(tr, o) * T * 0.6 : besideAt(tr, race.time, o, T, (o.loc.i + Math.round(o.speed * T / tr.ds)) % tr.N);
        const comes = Math.max(0, (o.loc.d - to) * sg); if ((comes > 0.3 || mine > 0.5) && Math.abs(dd) - comes - Math.max(0, mine) * T <= 4.8) meet = comes + SEP;
      }
      if (Math.abs(dd) > 4.8 && !meet || Math.abs(ds) > car.spec.len + 0.4 && Math.abs(dd) < 1.6) continue;
      // (more while the two are coming together, by what they cover until the steering bites, and for a car at an angle to this
      // one, which is wider than it is straight)
      let room = SEP + P.sepLead * Math.max(0, (latV(tr, car) - latV(tr, o)) * Math.sign(dd)) + P.sepYaw * Math.abs(Math.sin(car.h - o.h));
      // (that extra stops the two coming together, it does not send him off: with a car's width between them already he stays where he is. One crossing
      // the road ahead of him at 24 m/s asked for fourteen metres, and he turned for the far edge)
      room = Math.min(room, Math.max(SEP, Math.abs(dd)));
      // (what lies between the two is shared: each comes over as far as the other leaves room, and never further than its half)
      if (meet) room = Math.max(room, Math.min(meet, Math.max(SEP, (Math.abs(dd) + SEP) / 2)));
      laneCar(ds, at, dd > 0, ds > 0 ? closingOn(tr, car, o, ds) : closingOn(tr, o, car, -ds), car.spec.len, room);
    }
    laneSet(lo, hi); lo = LN.lo; hi = LN.hi; b.squeezed = LN.sq; const sepLo = LN.a, sepHi = LN.b;
    // never past the edge of the road here, whoever is alongside: a squeezed car lifts (below) rather than being pushed onto the
    // grass (and between a car and a wall the wall is the harder of the two: halfway between them is in it)
    { const E = edgeOf(tr); lo = Math.max(lo, -E.LL[i]); hi = Math.min(hi, E.RL[i]); if (lo > hi) { lo = hi = U.clamp((lo + hi) / 2, -Math.min(limL, E.LL[i]), Math.min(limR, E.RL[i])); b.squeezed = true; } }
    // the lane can only move so fast: no decision may yank the car across the track
    const lrate = 5 * dt;
    b.loS = b.loS == null ? lo : (lo > b.loS ? Math.min(lo, b.loS + lrate) : lo);
    b.hiS = b.hiS == null ? hi : (hi < b.hiS ? Math.max(hi, b.hiS - lrate) : hi);
    lo = b.loS; hi = b.hiS;
    b.sepIn = sepLo > -1e8 || sepHi < 1e8;
    if (P.sepHard) { if (sepLo > lo) lo = b.loS = Math.min(sepLo, hi); if (sepHi < hi) hi = b.hiS = Math.max(sepHi, lo); }
    if (lo > hi) { const m = (lo + hi) / 2; lo = hi = m; }
    // (a wall does not wait for the lane to come over)
    { const E = edgeOf(tr), a = -E.LL[i], z = E.RL[i]; if (lo < a) { lo = a; if (hi < a) hi = a; } if (hi > z) { hi = z; if (lo > z) lo = z; } }
    b.lo = lo; b.hi = hi;
    b.desired = U.clamp(edgeOf(tr).clamp(i, lineOff), lo, hi);
    b.bias = b.desired - lineOff;
  }

  function upcomingZone(tr, s, range) {
    let best = null, bd = 1e9;
    for (const z of tr.brakeZones) {
      const d = Tracks.fwd(tr, s, z.s0);
      if (d < range && d < bd) { bd = d; best = z; }
    }
    return best;
  }

  // The car's real stopping power: tyre grip on its weight and downforce plus drag, a = k (A0 + A1 v^2).
  // The plan's braking curve came from coaching and asks for 60-80 m/s^2 into slow corners, where the
  // car can make 35: it arrived 25 km/h hot and ran into the wall. A driver's habit (brkK) and the tyres'
  // state scale it. Stopping distance from v to w: ln((A0 + A1 v^2) / (A0 + A1 w^2)) / (2 k A1).
  // It only overrides the tuned trigger where that would arrive more than 15 per cent over the plan,
  // as at the street hairpins (Mont-Aurele: 6 wall touches a lap to none).
  const STOP = { A0: 0, A1: 0, k: 0 };
  function stopCap(car, b) {
    const sp = car.spec, m = sp.mass + car.fuel, mu = sp.mu * (sp.muX || 1);
    const g = (car.grip == null ? 0.972 : car.grip) / 0.972;
    STOP.A0 = mu * 9.81 * g;
    STOP.A1 = (P.stopAero * mu * g * 0.5 * 1.225 * sp.ClA * (car.dfMul == null ? 1 : car.dfMul) + 0.5 * 1.225 * sp.CdA) / m;
    STOP.k = P.stopK * (b.brkK || 1) * (b.gapAhead < 40 ? P.trafBrk : 1) * (car.wetness > 0.02 ? 0.92 : 1);
    STOP.mu0 = mu; STOP.D = P.ggvStop && F1.GGV ? stopTable(STOP, sp.phys) : null;
    return STOP;
  }
  // With P.ggvStop the decel is also held to what the car was measured to make (js/ggv.js), so the
  // distance is summed from a table: D[u] = metres from u m/s down to a stop, for this grip, downforce
  // and physics (cached; most cars share one)
  // (in front of it: the table last found at each of 256 places by the same three parts of the key, so the key's text is made
  // only for one not found there; both are emptied together. And the measured braking at the half metres, once for each physics)
  const STOPD = new Map(), STOPQ = Array.from({ length: 256 }, () => ({ phys: '', a: NaN, b: NaN, D: null })), STOPB = { of: null, phys: null, a: new Float64Array(102) };
  function stopTable(sc, phys) {
    const a0 = Math.round(sc.A0 * 100), a1 = Math.round(sc.A1 * 1e6), Q = STOPQ[(a0 * 7 + a1) & 255];
    if (Q.a === a0 && Q.b === a1 && Q.phys === phys) return Q.D;
    const key = phys + '|' + a0 + '|' + a1;
    let D = STOPD.get(key);
    if (!D) {
      if (STOPD.size > 64) { STOPD.clear(); for (const q of STOPQ) q.a = NaN; }
      const B = STOPB.a; if (STOPB.of !== F1.GGV || STOPB.phys !== phys) { STOPB.of = F1.GGV; STOPB.phys = phys; for (let u = 1; u <= 101; u++) B[u] = F1.GGV.brk(phys, u - 0.5); }
      D = new Float64Array(102); const g = sc.A0 / (sc.mu0 * 9.81);
      for (let u = 1; u <= 101; u++) { const um = u - 0.5, a = Math.min(sc.A0 + sc.A1 * um * um, B[u] * g); D[u] = D[u - 1] + um / Math.max(1, a); }
      STOPD.set(key, D);
    }
    Q.a = a0; Q.b = a1; Q.phys = phys; Q.D = D;
    return D;
  }
  const dAt = (D, v) => { const f = Math.max(0, Math.min(100.999, v)), i = Math.floor(f); return D[i] + (D[i + 1] - D[i]) * (f - i); };
  function stopDist(sc, v, w) {
    if (sc.D) return (dAt(sc.D, v) - dAt(sc.D, w)) / sc.k;
    return Math.log((sc.A0 + sc.A1 * v * v) / (sc.A0 + sc.A1 * w * w)) / (2 * sc.k * sc.A1);
  }
  // What a car exactly on the racing line, aiming look samples ahead, would steer wrong: the line's own bend
  // there (a tenth of a second on, the time the car takes to answer) less the bend its aim gives it
  function onLine(tr, loc, look, v) {
    const N = tr.N, X = tr.line.px, Y = tr.line.py, K = tr.line.kap, lead = Math.round(v * 0.1 / tr.ds), f = U.clamp(loc.along / tr.ds, -1, 1), w = q => ((q % N) + N) % N;
    const at = i => {
      const a = w(i - 1), c = w(i + 1), j = w(i + look), hx = X[c] - X[a], hy = Y[c] - Y[a], l = Math.hypot(hx, hy) || 1, dx = X[j] - X[i], dy = Y[j] - Y[i];
      const k = K[w(i + lead)] * 0.4 + (K[w(i + lead - 1)] + K[w(i + lead + 1)]) * 0.3;
      return k - 2 * (dy * hx - dx * hy) / l / Math.max(1, dx * dx + dy * dy);
    };
    const a = at(loc.i);
    return Math.abs(f) < 0.05 ? a : a + (at(w(loc.i + (f > 0 ? 1 : -1))) - a) * Math.abs(f);
  }
  // Steering + pedals toward lateral offset `lat` and speed `vt`.
  // The place across the road a driver steers for, look metres on (place j), when he would like to be at lat there, from d at place i: he moves over
  // progressively. The wheel (control) and every forecast (sideStep) go by this one rule
  // (no further than the road goes: where the line comes across to a car beside it, that car was carried along ten metres over in the first corner at
  // Silverstone, and off the inside. With a car beside him his place on the road counts as well: the line crossing over ahead of a corner
  // carried him along with it, out of his lane and into that car. slow: off the grid straight on first, and over the road at a shallow angle: with the
  // wheel turned hard at walking pace the inside rear has no load on it, spins, and the car is thirty metres down at the first corner)
  function aimAt(tr, lat, i, j, d, look, v, beside, slow) {
    let with0 = tr.line.off[j] + d - tr.line.off[i];
    if (P.keepD) with0 = edgeOf(tr).clamp(j, with0); const dk = beside ? edgeOf(tr).clamp(j, d) : with0;
    let maxShift = 0.4 + 5 * look / Math.max(8, v); if (slow) maxShift = Math.min(maxShift, P.offAng * look);
    return U.clamp(lat, Math.min(with0, dk) - maxShift, Math.max(with0, dk) + maxShift);
  }
  const shallow = t => t < P.offT;
  function control(race, car, latAt, vt, dt, aim) {
    const tr = race.track, b = car.brain;
    const v = Math.max(0, car.u);
    const look = P.look0 + v * P.lookV;
    const i = car.loc.i;
    const j = (i + Math.round(look / tr.ds)) % tr.N;
    let lat = latAt(j);
    // moving off or back onto the line happens progressively: a driver drifts across a
    // straight over a second or two instead of flinging the car 10 m sideways at 250 km/h.
    // Following the line itself is never limited, only the change in distance from it
    // (a car on its way to the pits too, until its last run to the entry: half the resets at
    // Bahia were cars on an in-lap)
    const toPit = b && b.pit && b.pit.phase === 'approach' && !car.inPit ? Tracks.fwd(tr, car.loc.s, tr.pit.sIn) : -1;
    if (b && !latAt.own && (!b.pit || toPit > pitRun(tr) + 40) && outBy(tr, car.loc.i, car.loc.d) < 1) {
      lat = aimAt(tr, lat, i, j, car.loc.d, look, v, b.sepIn, shallow(race.time - race.startTime));
    }
    // back onto the road from the grass at a shallow angle, not straight for the line: on the
    // low grip out there a sharp turn back is a spin into the traffic
    if (b && !car.inPit && outBy(tr, car.loc.i, car.loc.d) >= 1) lat = car.loc.d + U.clamp(lat - car.loc.d, -REJOIN * look, REJOIN * look);
    // (never aimed closer to a wall than the car clears on the way there, whoever it is making room for)
    if (tr.lineRoom && b && !aim && (!b.pit || toPit > pitRun(tr) + 40)) lat = tr.line.off[j] + U.clamp(lat - tr.line.off[j], -tr.lineRoom[0][i], tr.lineRoom[1][i]);
    // (carried on toward a wall: a driver sees where the car will be half a second on and winds off before it gets there)
    if (P.wallG && b && !aim && edgeOf(tr).WF) {
      const WF = tr.aiEdge.WF, ch = Math.cos(car.h), sh = Math.sin(car.h), vd = (car.u * ch - car.v * sh) * tr.nx[i] + (car.u * sh + car.v * ch) * tr.ny[i], k = (i + Math.round(v * P.wallT / tr.ds)) % tr.N, d = car.loc.d + vd * P.wallT;
      if (vd < -0.3 && WF[0]) lat += P.wallG * U.clamp(-d - Math.max(-tr.line.off[k], WF[0][k] - 1.2), 0, 1); else if (vd > 0.3 && WF[1]) lat -= P.wallG * U.clamp(d - Math.max(tr.line.off[k], WF[1][k] - 1.2), 0, 1);
    }
    let px = tr.x[j] + tr.nx[j] * lat, py = tr.y[j] + tr.ny[j] * lat;
    if (aim) { const q = aim(look); px = q[0]; py = q[1]; }
    const dx = px - car.x, dy = py - car.y;
    const ch = Math.cos(car.h), sh = Math.sin(car.h);
    const bx = dx * ch + dy * sh, by = -dx * sh + dy * ch;
    const L2 = Math.max(1, bx * bx + by * by);
    let kap = 2 * by / L2;
    // (sliding, a car goes where it moves, not where it points: the way to the place he looks at is steered from there, and no tighter than the tyres hold)
    if (P.catchK && b && car.u > 6) { const bR = Math.abs(Math.atan2(car.v - car.r * car.lr, car.u)); if (bR > P.catchA) { const w = Math.min(1, (bR - P.catchA) / 0.05), g = Math.atan2(car.v, car.u), k1 = 2 * (by * Math.cos(g) - bx * Math.sin(g)) / L2, km = 0.8 * (P.aCap0 + P.aCapV * car.u * car.u) / (car.u * car.u); kap += (U.clamp(k1, -km, km) - kap) * w; } }
    // (steering at a point up the road cuts every bend on its inside, by a metre in a tight one. The game's own lines
    // were coached with that in them; a line that came with a map, js/realtracks.js mapLine, is one to be driven where it lies)
    if (tr.mapLine && bx > 0 && b) kap += !aim ? onLine(tr, car.loc, Math.round(look / tr.ds), v) : aim.bend ? aim.bend(look, v) : 0;
    let delta = Math.atan(car.spec.wb * kap);
    // slip compensation: lateral acceleration needs extra front slip angle
    delta += kap * v * v * P.slipComp;
    // yaw-rate damping
    delta += (v * kap - car.r) * P.yawDamp;
    // a driver keeps the front tyres near peak slip instead of winding on more lock
    if (v > 8) {
      const betaF = Math.atan2(car.v + car.r * car.lf, Math.max(1, car.u));
      const cap = P.frontCap;
      // (the rear going past its grip: the wheel goes the other way by as much, at once, as a driver catches it. Without it the front was held at its
      // own peak into the turn while the car came round, and it spun in front of the whole field)
      if (P.catchK && b) { const bR = Math.atan2(car.v - car.r * car.lr, car.u), pk = P.catchA; if (Math.abs(bR) > pk) delta += P.catchK * (bR - Math.sign(bR) * pk); }
      delta = U.clamp(delta, betaF - cap, betaF + cap);
    }
    const behind = bx < 0;
    if (behind) delta = Math.sign(by) * car.spec.lockF; // target behind us: full lock
    car.ctl.steerDirect = delta;
    if (behind || Math.abs(car.v) > 4 && car.speed < 25) vt = Math.min(vt, 8); // spun: pick it up gently

    const u = car.u;
    const err = vt - u;
    if (err < -0.4 && car.brain && car.brain.closeHard) { car.ctl.throttle = 0; car.ctl.brake = U.clamp(-err * 0.3, 0.1, 1); return; }
    // the rear is stepping out when its tyres pass their lateral peak (TC handles plain wheelspin)
    const rearSlide = car.satR != null ? U.clamp((car.satR - 1.1) * 1.6, 0, 1) : Math.max(car.wheels[2].slide, car.wheels[3].slide);
    // Braking technique: stay flat until the decel the corner demands approaches what
    // the car can do, then hit the brakes hard in a straight line. As speed bleeds off
    // the demand falls, so the pedal comes off progressively into the apex (trail
    // braking) while the steering takes over the grip.
    // (P.aCapG: the same scale on the car's measured braking at this speed instead, js/ggv.js)
    let aCap = (P.aCapG && F1.GGV ? P.aCapG * F1.GGV.brk(car.spec.phys, Math.max(0, u)) : P.aCap0 + P.aCapV * u * u) * Math.min(1, 820 / (car.spec.mass + car.fuel));
    if (car.wetness > 0.02) aCap *= Math.min(1, (car.grip == null ? 0.972 : car.grip) / 0.972); // wet brakes bite less
    const aReq = b && b.aReq != null ? b.aReq : 0;
    let thr = 0, brk = 0;
    // (once on, the pedal stays on and follows what the corner asks for until that is little: one press to a corner, as drivers
    // brake. It used to go off as the car dropped under the plan's curve and on again as it caught it up, 50 stabs a lap)
    const hold = b && b.brkHold;
    if (aReq > (hold ? Math.min(P.brkOff, P.brkOn) : P.brkOn * (b ? b.brkK * (b.gapAhead < 40 ? P.trafBrk : 1) : 1)) * aCap) brk = U.clamp(aReq / (P.brkFull * aCap), 0, 1);
    // the plan's braking curve can ask for more than the tyres have (into slow corners, where the
    // downforce is gone): once the stop to the next corner needs nearly all the road there is, the
    // pedal goes on harder, to full when it needs it all (ABS holds the tyres at their peak)
    if (b && b.stopR > P.stopRamp) brk = Math.max(brk, U.clamp((b.stopR - P.stopRamp) / (1 - P.stopRamp), 0, 1));
    else if (err < -(hold ? P.errOff : P.errOn)) brk = Math.max(hold ? brk : 0, U.clamp((1.2 - P.errOn - err) * P.errBrk, hold ? 0.03 : 0, 1)); // (a touch over the plan is lifted off, not braked)
    // once on the brakes, stay on them and bleed the pedal off (no on/off chatter): the
    // tyres now build slip progressively, so a held, smoothly released pedal is quicker
    if (b) {
      const held = b.brkPrev || 0;
      if (brk < held && err < 0) brk = Math.max(brk, held - P.bleed * dt);
      // trail braking: the pedal comes off as the cornering load builds, so the tyres
      // always have side grip left for the turn
      const lat0 = Math.abs(car.ay) / aCap;
      if (lat0 > P.trailOn) brk = Math.min(brk, Math.max(0, P.trailA - lat0 * P.trailB));
      // understeer: the fronts are at their peak and the car is still running wide toward
      // the outside edge. Wind no more throttle in; if the edge is close, a touch of brake
      // loads the nose and scrubs speed so the radius tightens
      b.under = 0;
      if (car.satF != null && car.satF > 0.95 && v > 12) {
        const dNow = car.loc.d;
        const dRate = b.dPrev == null ? 0 : (dNow - b.dPrev) / dt;
        b.dRate = b.dRate == null ? dRate : b.dRate + (dRate - b.dRate) * Math.min(1, dt * 20);
        const kl = tr.line.kap[i];
        if (Math.abs(kl) > 1 / 300) {
          const out = -Math.sign(kl);
          const room = halfOf(tr, out > 0 ? 1 : 0, car.loc.i) - 0.9 - dNow * out, toward = b.dRate * out;
          // (only when it is running wide of the line: on the exit the line itself heads for the
          // outside kerb, and braking there for the planned drift out cost 60 km/h at Kestrel)
          // (and wide of where this driver means to be: holding a lane down to the first corner, or beside another car,
          // is not running wide)
          const wideOf = b.desired == null ? (dNow - tr.line.off[i]) * out : Math.min((dNow - tr.line.off[i]) * out, (dNow - b.desired) * out);
          if (toward > 0.3 && wideOf > P.underWide) {
            const tEdge = Math.max(0, room) / toward;
            if (tEdge < 1.1) { b.under = U.clamp((1.1 - tEdge) * 0.8, 0.12, 0.55); brk = Math.max(brk, b.under); }
          }
        }
      }
      b.dPrev = car.loc.d;
      // the rear is going on the brakes: come off the pedal so it can grip again
      if (rearSlide > 0.3) brk *= Math.max(0.25, 1 - (rearSlide - 0.3) * 1.2);
      b.brkHold = brk > 0;
      // the foot: a press too light and short to slow the car is a lift instead, and one under way is not let go for the
      // blink the corner's load takes the rest of the grip
      if (P.footOn && b.closeHard !== true) {
        if (b.onBrk) { if (brk < 0.04) { b.offT += dt; if (b.offT < P.footOff && err < P.footErr) brk = 0.04; else { b.onBrk = false; b.onT = 0; } } else b.offT = 0; }
        else if (brk > 0) { b.onT = (b.onT || 0) + dt * brk; if (brk > P.footOn || b.onT > P.footT) { b.onBrk = true; b.offT = 0; } else brk = 0; }
        else b.onT = 0;
      }
      b.brkPrev = brk;
    }
    if (brk > 0) thr = 0;
    else if (err > 0) thr = U.clamp(P.thr0 + err * P.thrErr + u * 0.006, 0, 1);
    else if (err > -1.2) thr = U.clamp(0.25 + err * 0.25, 0, 1);
    // (the foot goes down as the wheel is unwound: what the side of the tyres does not use, and no faster than a foot moves)
    if (b && P.thrCirc) { const q = Math.min(1, Math.abs(car.ay) / (aCap * 0.95) * P.thrCirc); thr = Math.min(thr, Math.max(P.thrMin, Math.sqrt(1 - q * q)), (b.thrPrev == null ? thr : b.thrPrev) + P.thrUp * dt); }
    // throttle technique: squeeze it on while the car is still loaded in the corner
    // the rear is stepping out: get off the throttle and let the steering catch it
    if (rearSlide > 0.3) thr *= Math.max(0, 1 - (rearSlide - 0.3) * P.rearThr);
    // wheelspin: a bad launch, or a boot full of throttle on the way out of a corner
    if (b && b.thrCutT > 0) { b.thrCutT -= dt; thr *= 0.55; }
    // pushing at the front: more throttle would only push it wider
    if (b && car.satF != null && car.satF > 0.97 && b.thrPrev != null) thr = Math.min(thr, b.thrPrev * 0.97);
    const latLoad = Math.abs(car.ay) / (aCap * 0.95);
    if (b && latLoad > P.thrLoad) {
      b.thrPrev = b.thrPrev == null ? thr : b.thrPrev;
      thr = Math.max(0, Math.min(thr, b.thrPrev + Math.max(0.8, P.thrRamp + 4 * (1 - latLoad)) * dt));
    }
    // told to stand still: the foot stays on the brake (left to itself in first gear it creeps at a walking pace)
    if (vt < 0.5 && u < 4) { thr = 0; brk = Math.max(brk, 0.35); }
    if (b) b.thrPrev = thr;
    car.ctl.throttle = thr; car.ctl.brake = brk;
  }

  function profAt(b, tr, s) {
    const f = ((s % tr.L) + tr.L) % tr.L / tr.ds;
    const i = Math.floor(f) % tr.N;
    return b.prof[i];
  }

  // ---- pit lane driving (AI and player autopilot) ----
  function pitDrive(race, car, dt) {
    const tr = race.track, b = car.brain, pit = tr.pit, p = b.pit;
    b.aReq = 0; // pit speeds come from the lane logic, not the racing-line brake planner
    const s = car.loc.s;
    const box = pit.boxS[car.team.idx];
    const toLimit = Tracks.fwd(tr, s, pit.limitIn);
    const inLimit = Tracks.inRange(tr, s, pit.limitIn, pit.limitOut);
    const workLat = i => (isNaN(pit.off[i]) ? pit.side * (tr.hwA[i] - 2) : pit.off[i] + pit.side * 2.6);
    const laneLat = i => (isNaN(pit.off[i]) ? pit.side * (tr.hwA[i] - 2) : pit.off[i] - pit.side * 1.8);
    // A car at rest or facing backwards on its way in or out, spun by a touch on the entry road say.
    // drive() never runs for it, so without this it sits there for good and the field, which queues
    // behind a stopped car rather than call itself stuck, sits behind it and the race never ends.
    if (p.phase === 'stop') b.stuckT = 0;
    else {
      const wrongWay = Math.abs(U.wrapAngle(car.h - Math.atan2(tr.ty[car.loc.i], tr.tx[car.loc.i]))) > 1.9;
      b.stuckT = car.speed < 1.5 || wrongWay ? b.stuckT + dt : Math.max(0, b.stuckT - dt);
      if (b.stuckT > (inLimit ? 8 : 3)) { race.recover(car); b.stuckT = 0; return; }
    }
    // On an imported circuit the lane is a line in the world (js/realtracks.js ownLane): u the metres along it, and the
    // car's place on the lap taken from it, since behind a bend the nearest part of the lap is not the one it is by.
    const W = pit.path, own = W && pit.spots[car.team.idx];
    let aim = null, toOwn = 0;
    if (W) {
      const d2 = k => (W.x[k] - car.x) ** 2 + (W.y[k] - car.y) ** 2;
      let k = p.u == null ? -1 : Math.floor(p.u);
      if (k < 0) { k = 0; for (let q = 1; q < W.n; q++) if (d2(q) < d2(k)) k = q; }
      else { let b = k; for (let q = Math.max(0, k - 6); q <= Math.min(W.n - 1, k + 12); q++) if (d2(q) < d2(b)) b = q; k = b; }
      p.u = U.clamp(k + (car.x - W.x[k]) * W.tx[k] + (car.y - W.y[k]) * W.ty[k], 0, W.n - 1);
      p.e = -(car.x - W.x[k]) * W.ty[k] + (car.y - W.y[k]) * W.tx[k];
      const gap = Math.abs(W.i[k] - car.loc.i); if (Math.min(gap, tr.N - gap) * tr.ds > 10) Tracks.locate(tr, car.x, car.y, W.i[k], car.loc);
      toOwn = own.u - p.u;
      // across to the team's place and back over a length that goes with how far off the lane it is
      const run = 10 + 2.6 * Math.abs(own.e), pt = [0, 0];
      const across = u => { const g = own.u - u; return p.served ? (g > -run && g < 6 ? own.e * (1 - U.smooth(Math.max(0, -g - 2) / (run - 2))) : 0) : g < run && g > -8 ? own.e * (1 - U.smooth(Math.max(0, g - 5) / (run - 5))) : 0; };
      aim = look => {
        const u = p.u + look, q = Math.min(W.n - 1, Math.floor(u)), over = u - (W.n - 1), e = across(u);
        if (over > 0) { const j = (W.i[W.n - 1] + Math.round(over / tr.ds)) % tr.N, o = p.phase === 'out' || over > 25 ? tr.line.off[j] : pit.side * (tr.hwA[j] - 1.8), w = Math.min(1, over / 40), l = W.lat[W.n - 1] * pit.side, d = l + (o - l) * w; pt[0] = tr.x[j] + tr.nx[j] * d; pt[1] = tr.y[j] + tr.ny[j] * d; return pt; }
        pt[0] = W.x[q] + W.tx[q] * (u - q) - W.ty[q] * e; pt[1] = W.y[q] + W.ty[q] * (u - q) + W.tx[q] * e; return pt;
      };
    }
    // (and its own bends steered for, as on the lap: see onLine)
    if (W) aim.bend = (look, v) => {
      const k = Math.min(W.n - 1, Math.round(p.u)), j = Math.min(W.n - 1, k + Math.round(look)), f = Math.min(W.n - 1, k + Math.round(v * 0.1)), dx = W.x[j] - W.x[k], dy = W.y[j] - W.y[k];
      return j - k < look * 0.8 ? 0 : W.kap[f] - 2 * (dy * W.tx[k] - dx * W.ty[k]) / Math.max(1, dx * dx + dy * dy);
    };
    let vt;
    if (p.phase === 'in') {
      vt = toLimit < 400 && !inLimit ? Math.sqrt(pit.limit ** 2 + 2 * 9 * toLimit) : pit.limit;
      if (!inLimit && toLimit > 400) vt = profAt(b, tr, s);
      vt = Math.min(vt, pitLaneV(tr)[car.loc.i]);
      car.limiter = inLimit;
      const toBox = W ? (toOwn > -4 ? Math.max(0, toOwn) : 1e4) : Tracks.fwd(tr, s, box);
      // (across the lane measured from its line, so where a surveyed lane swings out and back a car
      // that has run a little wide of it is still the car in front)
      const rel = c2 => c2.loc.d - (isNaN(pit.off[c2.loc.i]) ? 0 : pit.off[c2.loc.i]);
      for (const o of race.cars) {
        // (a car retired in the lane is pushed into its garage, race.js incidentDrive: nobody queues behind it)
        if (o === car || !o.inPit || o.retired) continue;
        const oq = W && o.brain && o.brain.pit, ds = oq && oq.u != null ? oq.u - p.u : relS(tr, car, o);
        // (nor turns in to his own place while his team mate still stands in it)
        if (ds > 0 && ds < 25 && (o.team === car.team && !p.served || (oq && oq.u != null ? Math.abs(oq.e - p.e) < 2.6 : Math.abs(rel(o) - rel(car)) < 3.2))) { vt = Math.min(vt, Math.max(0, o.speed * Math.min(1, ds / 7.5)) + Math.max(0, ds - 8) * 1.2); if (o.speed < 1) b.stuckT = 0; }
      }
      if (toBox < 60 && !p.served) {
        vt = Math.min(vt, Math.sqrt(2 * 4.5 * Math.max(0, toBox - 0.5)));
        control(race, car, toBox < 20 ? workLat : laneLat, vt, dt, aim);
        if (toBox < 1.6 || (toBox > tr.L - 3)) {
          p.phase = 'stop'; p.serviceT = p.service;
          car.vx = car.vy = 0; car.r = 0;
        }
        return;
      }
      control(race, car, laneLat, vt, dt, aim);
      // (past the end of the limit, served or not: 'in' has no braking plan and cannot drive a lap)
      if (!inLimit && Tracks.fwd(tr, pit.limitOut, s) < 300) p.phase = 'out';
    } else if (p.phase === 'stop') {
      car.ctl.throttle = 0; car.ctl.brake = 1; car.ctl.steerDirect = 0;
      car.vx *= 0.8; car.vy *= 0.8;
      p.serviceT -= dt;
      if (p.serviceT <= 0 && ((p.held = (p.held || 0) + dt) > 8 || laneClear(race, tr, car, p, own))) {
        race.servicePit(car);
        p.served = true; p.phase = 'in';
      }
    } else if (p.phase === 'out') {
      car.limiter = false;
      let vt = profAt(b, tr, s) * 0.9;
      if (W) vt = Math.min(vt, pitLaneV(tr)[car.loc.i]);
      vt = Math.min(vt, exitV(tr, b, W ? W.n - 1 - p.u : Tracks.fwd(tr, s, pit.sOut)));
      // (nor into the back of the car in front of him, in the lane or just out of it and still at the edge of the road)
      for (const o of race.cars) {
        if (o === car || o.retired || !o.inPit && !(o.brain && o.brain.mergeLat != null)) continue;
        const oq = W && o.inPit && o.brain && o.brain.pit, ds = oq && oq.u != null ? oq.u - p.u : relS(tr, car, o);
        if (ds > 0 && ds < 70 && Math.abs(o.loc.d - car.loc.d) < 2.8) vt = Math.min(vt, Math.sqrt(o.speed * o.speed * Math.min(1, ds / 8) + 2 * 9 * Math.max(0, ds - 9)));
      }
      // do not drive into the path of a car already on the racing line
      const toEnd = Tracks.fwd(tr, s, pit.sOut);
      if (toEnd < 160 && toEnd > 5) {
        for (const o of race.cars) {
          if (o === car || o.inPit || o.ghostT > 0) continue;
          const ds = relS(tr, car, o);
          if (ds > -60 && ds < 8 && Math.abs(o.loc.d - car.loc.d) < 4.5 && o.speed > car.speed) vt = Math.min(vt, Math.max(12, o.speed - 25));
        }
      }
      // (looking past the end of the lane he aims at the place where it ends, and moves over to the line once he is on the road, see
      // mergeLat. He used to aim at the line at once: with the line on the far side there, 9 m across, he swung out of the lane
      // and had to turn back for the first bend, and on Tanjara Bay every second car leaving the pits spun)
      const end = laneEnd(tr);
      control(race, car, i => (isNaN(pit.off[i]) ? (isNaN(end) ? tr.line.off[i] : end) : pit.off[i]), vt, dt, aim);
      if (W ? p.u > W.n - 3 : isNaN(pit.off[car.loc.i])) { b.pit = null; car.inPit = false; b.bias = car.loc.d - tr.line.off[car.loc.i]; b.mergeLat = car.loc.d; }
    }
  }

  function wetPlan(race, car, b) {
    if (race.profFor && car.profPace) {
      const gk = car.grip == null ? 1 : car.grip / 0.972;
      const want = car.wetness > 0.05 ? U.clamp(Math.round(gk * (1 - (1 - P.wetK) * Math.min(1, car.wetness * 1.5)) / 0.04) * 0.04, 0.2, 1) : 1;
      if (want !== (b.profK || 1)) { b.profK = want; b.prof = race.profFor(car.team, car.profPace, want); }
    }
  }

  function drive(race, car, dt) {
    const b = car.brain, tr = race.track;
    car.ctl.steer = 0;
    // pre-start: hold on the brakes with launch revs
    if (!race.green) {
      car.ctl.steerDirect = 0; car.ctl.brake = 1; car.ctl.throttle = race.lightsOn > 0 ? P.launchRev : 0;
      if (race.cars.length > 1 && b.prof && b.prof.mu) laneTable(tr, b.prof); // (laid out here, once: it takes a tenth of a second, and not one just as they all get away)
      return;
    }
    if (race.time < race.startTime + b.react) { car.ctl.brake = 1; car.ctl.throttle = race.mode === 'tt' ? 0 : P.launchRev; car.ctl.steerDirect = 0; return; }

    if (car.incident) { F1.Race.incidentDrive(race, car, dt, control); return; }
    if (b.pit && b.pit.phase !== 'approach') { pitDrive(race, car, dt); return; }

    b.senseT -= dt;
    // (no list of the cars round it yet: a race the page takes over from its thread mid-race comes without it)
    if (b.senseT <= 0 || !b.near) { b.senseT = 1 / 30; sense(race, car); }
    plan(race, car, dt);

    const i = car.loc.i;
    const v = Math.max(0, car.u);
    if (b.style) {
      const st = b.style;
      if (!b.launched) { b.launched = true; if (b.rng() < st.err * 4) b.thrCutT = 0.7 + b.rng() * 0.8; }
      // how the driver is going today: a new rhythm each lap. Time behind a car is what makes them
      // try something
      b.stuckBehind = b.gapAhead < 30 ? (b.stuckBehind || 0) + dt : Math.max(0, (b.stuckBehind || 0) - dt * 3);
      if (st.formLap !== car.lap) { st.formLap = car.lap; const g = b.rng() + b.rng() + b.rng() - 1.5; st.form = 1 + g * st.rhythm; }
      if (b.cutS != null && Tracks.fwd(tr, b.cutS, car.loc.s) < 30) { b.cutS = null; b.thrCutT = 0.5 + b.rng() * 0.5; }
    }
    // Conditions: on a wet track the speed plan is remade for
    // the grip the tyres have now, in steps of 4 per cent, so the braking points move back and
    // the corner speeds come down as the physics has them (with downforce, a wet corner is
    // slower than the square root of the grip lost). The dry plan comes back as it dries.
    wetPlan(race, car, b);
    // per-lap braking noise: small variations so AI lap times are not identical
    // (no speed jitter every few seconds, 2026-12-13: the variation is the driver's lap-to-lap form and
    // the mistakes that pressure, traffic, tyres and the weather bring)
    if (P.live && race.green) readGrip(car, b, tr, i);
    const leadIdx = (i + Math.round((v * P.leadT + 2) / tr.ds)) % tr.N;
    // pace learned live (js/race.js THINK): a speed factor per 10 m the look-ahead has found the car can
    // carry, and the one it is trying now
    const paceAt = j => (b.paceF || 1) * (b.paceMem ? b.paceMem[Math.floor(j * tr.ds / 10) % b.paceMem.length] : 1);
    let vt = b.prof[leadIdx] * b.noise * gripAt(b, tr, leadIdx) * paceAt(leadIdx);
    if (b.style) { const st = b.style, slow = U.clamp((70 - vt) / 40, 0, 1); if (tr.brk[leadIdx] || Math.abs(tr.line.kap[leadIdx]) > 1 / 500) vt *= st.form * (st.slow * slow + st.fast * (1 - slow)); }
    // off-line penalty in corners, and a slower car with a damaged front wing
    const kl = Math.abs(tr.line.kap[leadIdx]);
    const cornerK = Math.min(1, kl * 60);
    const dev = Math.max(Math.abs(b.bias), Math.abs(car.loc.d - tr.line.off[leadIdx]));
    const own = P.own && b.prof.mu ? ownWay(tr, b, car, v, race.time) : null;
    const ownK = own ? Math.min(1, ownAt(own, tr.N, leadIdx) / Math.max(1, b.prof[leadIdx])) : 1 - Math.min(0.22, dev * cornerK * 0.035);
    // (his share of the plan before his own way takes from it: a damaged car's limit is weighed against that way, not taken off it again)
    const share = Math.min(1, vt / Math.max(1, b.prof[leadIdx]));
    let hurtK = 1;
    vt *= ownK;
    if (car.dm) {
      if (tr.brk[leadIdx] || kl > 1 / 500) vt *= car.dm.paceK;
      const limit = share * Math.min(hurtV(tr, b, car, leadIdx), hurtV(tr, b, car, i));
      if (limit < vt) { hurtK = limit / vt; vt = limit; }
    }
    else vt *= 1 - car.wingDmg * 0.3 * Math.max(cornerK, tr.brk[leadIdx] ? 0.8 : 0);
    const vtA = vt; // (what follows is what grip costs, see below where it is weighed)
    // racing in traffic: nobody drives qualifying limits with a car inches away
    if (((b.ahead && b.gapAhead < 40) || b.alongside) && (tr.brk[leadIdx] || kl > 1 / 500)) vt *= P.trafK;
    // the first lap is all elbows: everyone leaves a little more
    const lap1 = b.style && race.time - race.startTime < P.lap1T;
    if (lap1 && (tr.brk[leadIdx] || kl > 1 / 500)) vt *= P.lap1K;
    // in too hot, this one corner
    if (b.hot) { if (Tracks.fwd(tr, b.hotS, car.loc.s) < 40) b.hot = 0; else vt *= b.hot; }
    // fuel load: a heavier car brakes later and corners slower than the reference
    // (limits are learned at 20 kg); the AI adjusts its marks as the fuel burns off
    const mass = car.spec.mass + car.fuel;
    if (mass > 822 && (tr.brk[leadIdx] || kl > 1 / 500)) vt *= Math.pow(820 / mass, 0.45);
    // worn tyres past the cliff: nurse them, there is far less grip than the numbers say
    {
      const wr = Math.max(car.wheels[0].wear, car.wheels[1].wear, car.wheels[2].wear, car.wheels[3].wear);
      if (wr > 0.5 && (tr.brk[leadIdx] || kl > 1 / 500)) vt *= 1 - Math.min(0.15, (wr - 0.5) * 0.3);
    }
    // overheated rears: the car gets loose on the exits, so a driver eases off until they cool
    // (a rear 50 degrees over its window has a fifth less grip, and the plan knows nothing of it;
    // at Legend pace in a simulation race this was a field spinning at the same exit on lap 4).
    // Only where it bites: corners it brakes for, and curves the plan takes near the grip limit.
    // Soft rears run this hot all race, and easing in every curve cost the AI throttle through
    // flat-out kinks, where the tyres have grip to spare. (The rear lets go with no warning in
    // the tyre itself, so this has to come from the plan: easing on rear slip came too late.)
    {
      const over = Math.max(car.wheels[2].temp, car.wheels[3].temp) - F1.Car.toptOf(car, tr);
      b.hotRear = over > 15 ? Math.min(1, (over - 15) / 25) : 0;
      if (b.hotRear && (tr.brk[leadIdx] || (kl > 1 / 500 && loadAt(b.prof, leadIdx) > HOT_LOAD))) vt *= 1 - 0.06 * b.hotRear;
    }
    // tyre saving: a slightly earlier lift and gentler corner speed when told to manage
    if (b.manage && b.manage < 1 && (tr.brk[leadIdx] || kl > 1 / 500)) vt *= b.manage;
    // drive to the conditions: tyre temperature / wear and dirty air cost grip (beyond what the
    // plan already allows for, see above)
    if (tr.brk[leadIdx] || kl > 1 / 500) {
      const gf = (car.grip == null ? 0.972 : car.grip) / 0.972 / (b.profK || 1) * (1 - (1 - car.dfMul) * P.dirtyK);
      // (the plan was coached on mediums: softer tyres in good shape have a little more in them)
      vt *= Math.sqrt(Math.min(gf, 1.03));
      if (car.wetness > 0.05) vt *= 1 - (P.wetMargin + (tr.def && tr.def.big === 'bay' ? P.wetBay : 0)) * Math.min(1, car.wetness * 1.2); // a careful margin on a slippery road (and more between the marina city's tight walls)
    }
    // (a bend taken flat out asks little of the tyres: what cold tyres or traffic take away does not matter there. These
    // shares used to come in whole wherever the road bent tighter than 500 m, so on cold tyres a car alone at 290 km/h
    // on a straight with a kink in it stabbed its brakes)
    if (!tr.brk[leadIdx] && kl > 1 / 500 && !(car.wetness > 0.05)) { const w = U.clamp((loadAt(b.prof, leadIdx) - 0.35) / 0.3, 0, 1); if (w < 1) vt = vtA * Math.pow(vt / vtA, w); }
    b.kNow = vt / Math.max(1, b.prof[leadIdx]); // (this driver's share of the plan just now: what the car behind reckons with, see follow)
    if (tr.brk[leadIdx] || kl > 1 / 500) b.kCor = U.clamp(b.kNow / ownK / Math.sqrt(1 - (1 - car.dfMul) * P.dirtyK), 0.8, 1.02); // (and in the corners, off the line or on it: see weigh)
    // a local yellow: a car stopped, spun or crawling on the road ahead; lift through the zone
    if (b.yZone) vt *= b.yZone.dbl ? P.yellowDK : P.yellowZK;
    else if (b.yellow != null && b.yellow < 150) vt *= P.yellowK;
    const vtP = vt; // (this driver's own pace: what the road ahead is judged by. What other cars ask for from here on is about now)
    // no passing under a yellow or before the restart line: he stays behind every car ahead that is racing, wherever it is across the
    // road. (It used to be the one in his own tracks only: going round a stopped car they spread over 10 m, and he drove by the
    // others.) By easing off, not by standing on the brakes: if he would run into one, the rule for the car ahead below brakes. A
    // car that crawls, or does under half his speed, may be passed: nobody queues behind a car in trouble
    if (b.noPass) {
      let cap = 1e9; const len = car.spec.len;
      for (let k = 0; k < b.near.length; k++) {
        const o = b.near[k], g = b.nds[k];
        if (g <= 0 || g > 60 || o.inPit || o.speed < Math.max(P.yelSlow, 0.5 * v) || hazard(b, o) || yieldsTo(race, o, car)) continue;
        // (level with it, he is the one behind by the nose and drops in, if nobody is where he drops to)
        let drop = g < len + 1;
        for (let q = 0; q < b.near.length && drop; q++) { const h = -b.nds[q]; if (h > 0 && h < 2 * len + 3 - g && Math.abs(b.near[q].loc.d - car.loc.d) < 2.4) drop = false; }
        // (ahead: up to its speed and what a gentle 3 m/s^2 closes over the gap beyond yellowGap)
        cap = Math.min(cap, o.speed + (drop ? -1.5 : Math.sqrt(2 * 3 * Math.max(0, g - P.yellowGap))));
      }
      if (cap < vt) vt = Math.max(cap, Math.min(vt, v - 1.5));
    }
    // (in behind a car it is level with: ease off until it is past)
    if (b.way === 1 && b.target && relS(tr, car, b.target) < car.spec.len + 1) vt = Math.min(vt, Math.max(b.target.speed - 1.5, P.giveMin * vtP));
    // running out of road on the exit: lift
    const kNow = tr.line.kap[i];
    // (past where the line itself goes: it may use the exit kerb on purpose)
    if (Math.abs(kNow) > 1 / 400 && Math.sign(car.loc.d) === -Math.sign(kNow) && Math.abs(car.loc.d) > Math.max(halfOf(tr, car.loc.d > 0 ? 1 : 0, i) - 0.4, Math.abs(tr.line.off[i]) + 0.35)) vt = Math.min(vt, v * 0.96);

    // follow / avoid: the nearest car ahead that sits in our lane (now or where we are heading)
    if (b.near) {
      const myLat = car.loc.d, planLat = b.desired == null ? myLat : b.desired;
      let blk = null, bds = 1e9, inLane = false;
      for (let k = 0; k < b.near.length; k++) {
        const o = b.near[k], ds = b.nds[k];
        // (the bigger the closing speed the sooner it counts, and the wider: a slow car may be crossing)
        const cl = Math.max(0, v - o.speed), side = 2.35 + Math.min(1.8, cl * 0.05);
        if (ds <= 0 || ds > (o.speed < 20 ? 280 : Math.max(80, cl * cl / 18 + 40))) continue;
        if (o === b.hazard && Math.abs(o.loc.d - car.loc.d) > 2.4) continue; // round it already
        // (wheel to wheel, each with its own lane: that is settled by the room each has and by whose corner it is, below,
        // not by standing on the brakes next to the other car)
        if (P.sideFree && ds < car.spec.len && Math.abs(o.loc.d - car.loc.d) > P.sideFree && b.lo != null && (o.loc.d > car.loc.d ? b.hi < o.loc.d - 1.6 : b.lo > o.loc.d + 1.6)) continue;
        // where our own line takes us by the time we get there: a car beside our lane
        // now is in it if the line swings across before we reach it
        const there = ds < 40 ? U.clamp(tr.line.off[o.loc.i], b.lo == null ? -halfOf(tr, 0, o.loc.i) : b.lo, b.hi == null ? halfOf(tr, 1, o.loc.i) : b.hi) : planLat;
        if ((Math.abs(o.loc.d - myLat) < side || Math.abs(o.loc.d - planLat) < side || Math.abs(o.loc.d - there) < side) && ds < bds) { blk = o; bds = ds; inLane = Math.abs(o.loc.d - myLat) < 2.35 || Math.abs(o.loc.d - planLat) < 2.35; }
      }
      // (in traffic the pedals follow the way he has chosen, which has the car ahead in it: see weigh. Past that only the brakes at
      // once for a car whose back he is about to be in whatever it was he had in mind)
      const ped = !b.hazard && !(blk && hazard(b, blk)) ? pedalsOf(race, car, v) : null;
      if (ped) {
        b.closeFollow = !!(blk && bds < car.spec.len + 8); b.closeHard = false; b.folF = 1; b.folO = null; b.followBrake = 0;
        vt = Math.min(vt, ped.v); const aB = brakesOf(car, v); if (ped.a > lift(v)) b.followBrake = Math.min(1, ped.a / aB);
        const need = tight(car, b, v), can = brakesAt(car, v, b.prof, i); if (need > P.wayLast * can) b.followBrake = Math.max(b.followBrake, Math.min(1, need / can));
      } else if (blk) {
        const gap = bds - car.spec.len;
        // more room into a braking zone: dirty air costs braking grip and the car ahead may brake early
        const nearBrake = tr.brk[i] || tr.brk[(i + Math.round(60 / tr.ds)) % tr.N];
        // (sitting in a tow on a straight, a driver closes right up to the gearbox)
        // (with no run to try, a driver hangs back a little and saves his tyres)
        const wait = (b.style && v - blk.speed < 0.5 ? 2.5 * (1 - Math.min(1, b.style.nerve)) : 0) + (b.cautionT > 0 ? 0.08 * v : 0);
        // (P.launchT > 0: off the grid the field runs nose to tail for that long, closer gaps by
        // P.launchGap. Off: 0.6 for 8 s gave 22% more ground in the first 10 s with no more lap 1
        // contacts, but over whole 20-car races it cost contacts, retirements and 2 s to the winner,
        // and gentler settings were no better: tools/startlab.js, tools/abrace.js NOTHINK=1)
        const launchPh = race.time - race.startTime < P.launchT;
        // (setting up the exit: further back through the corner, see plan)
        const exitW = b.exitZ && (nearBrake || Math.abs(tr.line.kap[i]) > 1 / 500) ? P.exitK * v : 0;
        const want = (b.mode === 'tow' && blk === b.target && !nearBrake ? 1.2 + 0.03 * v : 1.5 + P.gapV * v + wait + exitW + (nearBrake && !P.folT ? P.gapBrk * v : 0)) * (launchPh ? P.launchGap : lap1 ? P.lap1Gap : 1);
        const closing = v - blk.speed;
        // (the car ahead braking caps this one to its speed; P.capClose: only while this one is
        // actually closing on it, so a queue does not brake in a cascade, earlier and earlier down
        // the grid, behind brake lights alone)
        if (!P.folT && blk.ctl.brake > 0.25 && gap < want + 25 && (!P.capClose || closing > 0)) vt = Math.min(vt, blk.speed + Math.max(0, gap - want) * 0.5);
        // (in a tow the run is the point: it may close right up before easing off)
        const towing = b.mode === 'tow' && blk === b.target && !nearBrake;
        // a car driving normally is followed by the time between the two (see follow); one in trouble, one beside our
        // lane that the road will bring across, or any car at the crawl of a start or a queue, by its speed and distance
        const racing = P.folT && (inLane || P.folAll) && Math.min(v, blk.speed) > P.folCrawl && !hazard(b, blk) && blk !== b.hazard;
        if (racing) {
          b.folN = (b.folN || 0) + 1;
          if (b.folN % 3 === 1 || b.folO !== blk.id) {
            const trouble = race.time - race.startTime > 8 && blk.speed < 0.8 * b.prof[blk.loc.i] * Math.min(1, b.kNow) && !(blk.ax > 1);
            b.fcNow = race.time;
            b.folF = follow(tr, b, car, blk, bds, Math.min(1.02, b.kNow), (towing ? 0.8 : 1.5 + wait) * (lap1 ? P.lap1Gap : 1), towing ? 0.02 : P.folT * (lap1 ? P.lap1Gap : 1) + (b.cautionT > 0 ? 0.08 : 0), trouble);
          }
          b.folO = blk.id;
          // slower through the corners by that share; on the way out of them, less throttle (below)
          // (by easing off, that is: the brakes are for a gap that would close, b.folH)
          if (b.folF < 1) vt = Math.min(vt, Math.max(P.folNow ? v - 1.5 : 0, b.prof[leadIdx] * b.kNow * Math.max(0.6, b.folF)));
        } else { b.folF = 1; b.folO = null; }
        if (closing > 0 && !racing) {
          const need = closing * closing / (2 * Math.max(0.5, gap - want));
          if (need > (towing ? 9 : 3)) vt = Math.min(vt, blk.speed - 0.3);
        }
        if (racing) { if (gap < 1.5) vt = Math.min(vt, blk.speed - (1.5 - gap)); } // (nearly touching)
        else if (gap < want) vt = Math.min(vt, blk.speed - (want - gap) * 1.2);
        b.closeFollow = gap < want + 6; b.closeHard = b.closeFollow && !racing;
        // stop-distance check including the leader's own deceleration
        const room = Math.max(0.3, gap - 1.0);
        const aLead = Math.max(0, -(blk.ax || 0));
        // (racing: the car ahead's own braking is in the time between them already; what is left is the car that would be
        // run into even so)
        const aReq = racing ? (closing > 0 ? closing * closing / (2 * room) : 0) : closing > 0 ? closing * closing / (2 * room) + aLead * 0.9 : (gap < want ? aLead : 0);
        // (on the opening lap a driver allows for less: cold tyres and brakes, dirty air, a car ahead
        // that brakes early in the pack. The start's contacts were nearly all rear-ends into the first
        // braking zones, closing at 40 to 90 km/h: P.lap1Brk is the share of the braking counted on then)
        const aMax = (14 + 0.0045 * v * v) * (lap1 ? P.lap1Brk : 0.85);
        b.followBrake = aReq > (racing ? (lap1 ? P.folBrk1 : P.folBrk) : lap1 ? 0.25 : 0.35) * aMax ? U.clamp(aReq / aMax * 1.15, 0, 1) : 0;
      } else { b.closeFollow = b.closeHard = false; b.followBrake = 0; b.folF = 1; b.folO = null; }
      // Alongside into a corner: whose corner it is (2026-12-13). The car on the inside owns it when its
      // nose is at least at the other car's middle; otherwise the car ahead on the outside does. The
      // other one gives way: lifts and tucks in behind, rather than turning in on a car it cannot beat to
      // the apex. (Before, only the car behind on the outside lifted; one behind on the inside kept
      // its foot in and was turned in on.)
      const al = b.alongside;
      const alds = al ? relS(tr, car, al) : 0;
      if (al) {
        const inside = nextCornerSign(tr, i, 120), half = 0.5 * car.spec.len;
        // (a corner, that is, which the cars slow for or lean on their tyres in: two cars go through a flat-out kink side
        // by side, and one of them used to brake for it at 270 km/h)
        let real = false;
        for (let q = 0, n = Math.round(80 / tr.ds); q <= n && !real; q += 3) { const j = (i + q) % tr.N; real = !!tr.brk[j] || Math.abs(tr.line.kap[j]) > 1 / 500 && loadAt(b.prof, j) > 0.5; }
        if (inside && real) {
          const onIn = Math.sign(al.loc.d - car.loc.d) === -inside;
          const owns = onIn ? alds <= half : alds < -half;
          // (judged at the turn-in: down the inside under braking a car may still get its nose there; the
          // car behind on the outside gives way at once, as before)
          let turnIn = false;
          for (let q = 0, n = Math.round(25 / tr.ds); q <= n && !turnIn; q += 2) if (Math.abs(tr.line.kap[(i + q) % tr.N]) > 1 / 250) turnIn = true;
          // (giving way is easing off, not stopping: two cars that each stayed a touch slower than the other one came to a stand
          // in the middle of the first corner, and the field behind them with them)
          if (!owns && (alds > -half || b.squeezed) && (!onIn || turnIn)) vt = Math.min(vt, Math.max(al.speed - 0.5, P.giveMin * vtP));
          b.owns = owns;
        }
      }
    }
    const vtT = vt;
    // a broken front wing cannot wait for the strategy call: box at the next entry
    if (race.sim && !car.isPlayer && car.wingDmg > 0.3 && !b.pit && !car.finished) {
      b.pit = { phase: 'approach', service: 2.4 + b.rng() * 0.6, served: false };
      car.pitPlan = { compound: race.mandatory && new Set(car.tyreHist).size < 2 && !car.compound.wet ? (car.compound.id === 'S' ? 'M' : 'S') : car.compound.id };
    }
    // pit approach: get over to the pit side before the entry
    const lo = b.lo == null ? -halfOf(tr, 0, i) : b.lo, hi = b.hi == null ? halfOf(tr, 1, i) : b.hi;
    const LL = edgeOf(tr);
    // off the line by habit, his own line within a hand's width of it, and by mistake, a missed apex. (Close
    // behind another car a driver stays in its tracks: dirty air costs the same anywhere within a car's
    // width of it, js/race.js aeroMods, and a car half a lane over loses the tow and blocks the road)
    let miss = 0;
    if (b.wideA != null) { const w = Tracks.fwd(tr, b.wideA, car.loc.s); if (w < 110) miss = b.wide * Math.sin(Math.PI * w / 110); else if (w < tr.L - 220) b.wideA = null; }
    // the line learned live (js/race.js THINK): metres toward the inside of the bend, per 10 m, and the
    // shift being tried now
    const lineK = b.lineF || b.lineMem ? insideOf(tr) : null;
    const lineAt = lineK ? j => ((b.lineF || 0) + (b.lineMem ? b.lineMem[Math.floor(j * tr.ds / 10) % b.lineMem.length] : 0)) * lineK[j] : () => 0;
    // (the room beside the other cars, but the road's own limits last: where it narrows, or a wall comes in, a car holding its
    // lane next to another drove into the wall of Monaco's harbour chicane)
    let latFn = j => LL.lane(j, U.clamp(LL.clamp(j, tr.line.off[j] + miss + lineAt(j)), lo, hi));
    // (with a way of his own he drives that way, the one his speed is for. The wheel went by the line's own move across the road instead: held on
    // the far side of a quick right and left, a car carried on across it as fast as the line does, and into the wall)
    if (own && P.trueK) { latFn = j => LL.lane(j, U.clamp(LL.clamp(j, ownD(own, tr.N, j)), lo, hi)); latFn.own = true; }
    if (b.pit && b.pit.phase === 'approach') {
      const d = Tracks.fwd(tr, car.loc.s, tr.pit.sIn);
      const past = Tracks.fwd(tr, tr.pit.sIn, car.loc.s), near = past < pitOpen(tr);
      // across to the pit side over the straight before the entry, eased (pitW, as pitLaneV plans it)
      if (d < pitRun(tr) || near) {
        const base = latFn;
        latFn = j => { const w = pitW(tr, j), pt = pitTarget(tr, j); if (w >= 1) return pt; const o = base(j); return o + (pt - o) * w; };
      }
      // slow enough for the lane's curve and to get across to it (pitLaneV; the brake look-ahead
      // below reads it too)
      if (d < 500 || near) vt = Math.min(vt, pitLaneV(tr)[i]);
      if (!isNaN(tr.pit.off[i]) && Tracks.fwd(tr, tr.pit.sIn, car.loc.s) < 150 && Math.abs(car.loc.d - tr.pit.off[i]) < tr.pit.lane / 2 + 1 && canJoinLane(tr, car)) {
        b.pit.phase = 'in'; car.inPit = true; b.mode = 'race';
      }
    }
    // recovering from an off: slow down until we are back on the asphalt, braking gently (on the
    // grass a full stop, wheels locked, with the car turning back, spun it)
    if (outBy(tr, i, car.loc.d) > 1.2 && !car.inPit) vt = Math.min(vt, Math.max(30, car.u - P.offLift));
    // and back on only when the way is clear (2026-12-13): a car off the road checks over its shoulder, and
    // with a car coming past within the next two seconds it stays on the verge, alongside the road, until
    // that car has gone by, instead of rejoining across its nose
    if (outBy(tr, i, car.loc.d) > 0.8 && !car.inPit && b.near) {
      let clear = true;
      for (let k = 0; k < b.near.length && clear; k++) {
        const o = b.near[k], g = -relS(tr, car, o);
        if (g > -4 && g < 8 + 2 * Math.max(0, o.speed - v) && o.speed > v + 3) clear = false;
      }
      if (!clear) { const sg = Math.sign(car.loc.d), hold = sg * Math.max(halfOf(tr, sg > 0 ? 1 : 0, i) + 0.9, Math.abs(car.loc.d) - 0.3); const base = latFn; latFn = j => sg > 0 ? Math.max(base(j), hold) : Math.min(base(j), hold); }
    }
    // look down the road for the hardest braking this approach needs (same modifiers
    // as the target speed: pace noise, line offset, damage, tyre condition)
    // (every P.horEvery steps: the answer moves slowly and this is the costliest part of driving)
    b.horN = (b.horN || 0) + 1;
    if (b.horN >= P.horEvery || b.aReq == null) {
      b.horN = 0;
      // (a damaged car brakes for the corner it can take now, not for the one it had before)
      const dmK = car.dm && !(tr.brk[leadIdx] || kl > 1 / 500) ? car.dm.paceK : 1;
      // (never by a speed asked for by the car next to us or ahead: that is a speed for now, not for the corners. A car easing
      // off by a twentieth behind another used to want every corner from 4 m ahead of it that much slower, which is a full
      // stop on the brakes, and the car behind it more so: whole fields piled up that way on the way to the first corner)
      // (nor by what the damage takes in the bend he is in: every place ahead has its own limit, see hurtV below)
      const scale = (P.folNow && vt === vtT ? vtP / hurtK : vt) / Math.max(1, own ? Math.min(b.prof[leadIdx], ownAt(own, tr.N, leadIdx)) : b.prof[leadIdx]) * dmK;
      const horizon = v * v / (car.wetness > 0.02 ? 24 * Math.min(1, (car.grip == null ? 0.972 : car.grip) / 0.972) : 24) + 15;
      let aReq = 0, stopR = 0;
      const sc = stopCap(car, b);
      const lat = car.loc.d, pitV = b.pit && b.pit.phase === 'approach' && !car.inPit && pitSoon(tr, car) ? pitLaneV(tr) : null;
      let offRun = 0;
      // (what does not change along the loop, worked out once: this loop runs every step of every
      // look-ahead try, and was a third of their cost)
      const kLead = Math.min(scale / paceAt(leadIdx), b.hot ? b.hot : 1.02) / Math.max(0.5, gripAt(b, tr, leadIdx));
      const pm = b.paceMem, pmN = pm ? pm.length : 0, pF = b.paceF || 1, live = P.live && b.gripK, cmap = live ? cornerMap(tr) : null;
      const vv = v * v, stopTol = P.stopTol, lead = v * P.stopLead;
      const bk = pm ? bucket10(tr, pmN) : null, prof = b.prof, kk = kLead * pF, N = tr.N, dsI = 1 / tr.ds;
      // (behind a car: a touch earlier on the brakes for the corners, by as much as opens the gap over the next moments)
      const hurt = car.dm && car.wingDmg > 0.05;
      const fE = P.folNow ? Math.max(P.folE, b.folF) : 1, fD = 1 / Math.max(10, v * P.folEase);
      for (let d = P.horNear; d < horizon; d += 4) {
        let j = i + Math.round(d * dsI); if (j >= N) j -= N;
        const cj = live ? cmap[j] : -1;
        let vj = prof[j] * kk * (pm ? pm[bk[j]] : 1) * (cj >= 0 ? b.gripK[cj] : 1);
        if (fE < 1) vj *= 1 - (1 - fE) * Math.min(1, d * fD);
        if (pitV) vj = Math.min(vj, pitV[j]);
        // still off the racing line when we get there? that corner is slower: brake earlier.
        // The worst gap on the way in counts, not just the one at the corner: a car that
        // skipped the swing out to the far side arrives on the line but pointing the wrong
        // way, on a much tighter radius
        offRun = Math.max(offRun, Math.abs(lat - tr.line.off[j]));
        const offj = offRun * (1 - 0.5 * d / horizon);
        const vLine = vj; if (own) vj = Math.min(vj, ownAt(own, N, j) * kk);
        if (hurt) vj = Math.min(vj, hurtV(tr, b, car, j) * Math.min(1, kk));
        else if (offj > 1) vj *= 1 - Math.min(0.22, offj * Math.min(1, Math.abs(tr.line.kap[j]) * 60) * 0.035);
        if (v > vj) {
          // (a hair over what his way beside the line allows a few metres on is no reason to stand on the brakes: he has ownNear s for it)
          const a = (vv - vj * vj) / (2 * (vj < vLine ? Math.max(d, v * P.ownNear) : d)); if (a > aReq) aReq = a;
          // the distance this car really needs to get down to vj, against what is left
          // (the pedal's lead only counts for a stop still some way off: a point a few metres ahead
          // that the car is a touch over is the steering's and the throttle's business)
          const vs = vj * stopTol, r = v > vs + 0.5 ? stopDist(sc, v, vs) / Math.max(0.7 * d, d - lead) : 0;
          if (r > stopR) stopR = r;
        }
      }
      b.aReq = aReq; b.stopR = stopR;
    }
    // safety car queue: never faster than the cap that keeps us off the car in front
    // (and nowhere near the limit: slow laps leave the tyres cold, and a driver catching the queue has nothing to win)
    if (car.scCap != null && !car.inPit) vt = Math.min(vt * P.scEase, car.scCap);
    // energy: no deployment past 260 km/h, where it buys little and flattens the battery into
    // super-clipping on every straight; the charge goes into the corner exits instead
    if (car.ersCut == null) car.ersCut = P.ersCut;
    control(race, car, latFn, vt, dt);
    // waving a faster car through: easing off the throttle while it goes by (a lift, never the brakes,
    // so nobody behind is caught out)
    if (b.yieldLift) car.ctl.throttle = 0;
    // following: the gap is made with the throttle first, a touch less of it or none, and with the brakes only when
    // that will not do
    if (b.folF < 1 && b.folH < 1) {
      car.ctl.throttle = Math.min(car.ctl.throttle, U.clamp(1 - (1 - b.folH) / P.folLift, 0, 1));
      if (b.folH < 1 - 1.6 * P.folLift) { car.ctl.throttle = 0; car.ctl.brake = Math.max(car.ctl.brake, U.clamp((1 - 1.6 * P.folLift - b.folH) * 4, 0, 1)); }
    }
    // A knock from another car (onContact): for a human reaction time the driver holds the wheel where it
    // was and comes off the throttle; only then does the correction come
    if (b.knockT > 0) { b.knockT -= dt; car.ctl.steerDirect = b.knockSteer; car.ctl.throttle = 0; }
    if (b.cautionT > 0) b.cautionT -= dt;
    // (and with hot rears, a gentler foot on the way out of a corner)
    if (b.hotRear > 0 && Math.abs(tr.line.kap[car.loc.i]) > 1 / 600 && loadAt(b.prof, car.loc.i) > HOT_LOAD) car.ctl.throttle = Math.min(car.ctl.throttle, 1 - 0.6 * b.hotRear);
    if (b.followBrake > 0) {
      // emergency braking for the car ahead, eased if the rear is already stepping out
      const rs = car.satR != null ? U.clamp((car.satR - 1.1) * 1.6, 0, 1) : 0;
      car.ctl.brake = Math.max(car.ctl.brake, b.followBrake * (rs > 0.3 ? Math.max(0.4, 1 - (rs - 0.3)) : 1)); car.ctl.throttle = 0;
    }

    // stuck detection
    const head = Math.atan2(tr.ty[i], tr.tx[i]);
    const wrongWay = Math.abs(U.wrapAngle(car.h - head)) > 1.9;
    // lost = well off the circuit (not merely far from the racing line: on a wide straight a
    // car passing on the other side is 12 m from it and perfectly fine)
    const lost = outBy(tr, i, car.loc.d) > 4;
    // (a car waiting in a queue, behind another that is stopped or crawling, is not stuck)
    const queued = car.speed < 2.5 && !wrongWay && !lost && b.ahead && b.gapAhead < 22 && b.ahead.speed < 5;
    if ((car.speed < 2.5 || wrongWay || lost) && !car.finished && !queued) b.stuckT += dt; else b.stuckT = Math.max(0, b.stuckT - dt);
    // a car stopped on the racing line is a hazard: clear it quickly
    const onLine = outBy(tr, i, car.loc.d) < 0;
    if (b.stuckT > (car.speed < 1.5 && onLine ? 1.2 : 3) && !b.helpOnly) { race.recover(car); b.stuckT = 0; }
  }

  F1.AI = { P, makeBrain, drive, forget, onContact, pitDrive, sense, relS, upcomingZone, wetPlan, pitOpen, edgeOf, pitLaneV, canJoinLane };
})(typeof window !== 'undefined' ? window : globalThis);
