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
    mpc: 0, mpcTrig: 60, mpcCorner: 3.5, mpcCare: 1.6, mpcKeep: 1.5, mpcPass: 8, hitK: 0.5, trafK: 0.975, lap1K: 0.99, lap1T: 35, lap1Gap: 1, lap1Brk: 0.8, launchT: 0, launchGap: 0.6, capClose: 0, crawlK: 0, sepLook: 0.5, sepHard: 1, gapV: 0.12, gapBrk: 0.14, trafBrk: 1,
    // race starts: reaction from lights out to the clutch, seconds (a quickest base, a spread from driver
    // to driver and start to start, more for a lower difficulty) and the revs held on the grid. Real
    // F1 getaways are 0.15 to 0.3 s (the player's own reaction counts too: js/race.js startClutch); the old
    // 0.18 to 0.43 s at Legend (0.4 to 0.7 s at Beginner) left every AI car 20 m down by 5 s.
    reactMin: 0.12, reactVar: 0.12, reactDiff: 0.25, launchRev: 0.9,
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
    // (yellowM metres before a stopped or spun car: lift to yellowK and no passing), and the pass that
    // cannot get alongside before the corner left alone (feasK: the share of the stop counted on)
    errK: 8, knockP: 3, knockT0: 0.12, knockTs: 0.14, cautionT: 20, yellowM: 350, yellowK: 0.94, feasK: 0.6,
    // the marshals' yellows (race.flags, js/race.js flagStep): through a waved zone the car lifts to yellowZK of
    // its pace, to yellowDK under a double yellow (the car is on the road: be ready to stop), and does not pass
    // or defend; following another car there it holds a gap of yellowGap metres rather than closing on it
    yellowZK: 0.95, yellowDK: 0.8, yellowGap: 10,
    // blue flags: braking for the next corner a little early while conceding its inside to the lapping car
    yieldBrk: 0.94,
    // racecraft over several corners (2026-12-13): stuck behind a car (exitStuck s) into a corner that opens onto
    // a run of over exitStr m, or a move there just called off (the cutback), a driver drops back exitK * v
    // metres more through it for a clean exit and the run down the straight; side by side into a corner, the
    // car on the inside whose nose is up to its middle owns it and the outside car gives way (cede).
    // Both OFF: measured on abrace NOTHINK=1 against flags-only (cebae04), the exit setup cost passes in the duel
    // lab (3.5 to 2.5 a run) and ownership doubled contacts at Hakone and Lone Star over 9 seeds (0.4 to 0.9 a
    // race, recoveries 0.2 to 0.6), so they stay here as switches only
    // defending by the rules (2026-12-13): one move per straight, made on the throttle before the braking point,
    // never across a car already alongside, and the line held through the braking zone to the turn-in (defHold;
    // it used to give the inside up 25 m before the braking point and drift back across under braking)
    defHold: 1,
    // following by the time between the cars (see follow): the seconds kept on top of a car's length and a margin, the
    // share of speed to lose at which the throttle is shut, and the share of the brakes a car about to be run into takes
    // before they go on at once (the same on the first lap)
    folNow: 1, folG: 4, folE: 0.6, folSee: 1, folHitT: 0.8, sideFree: 1.9, keepD: 1, own: 1, ownOff: 1.3, wallG: 4, wallT: 0.4, folAll: 1, folAb: 1, folCrawl: 6, ownEvery: 4, gridHold: 1.6, folT: 0.05, folZone: 0.06, folSoft: 0.95, // the pedals (2026-12-23, against real telemetry: 7 to 13 presses a lap, ours made 55 of them at Lone Star): once on, the
    // brake stays on down to brkOff of what the car can do; a press lighter than footOn that has not done footT of work is a
    // lift; it is let go after footOff s without need, or at once when footErr m/s under the plan; errOn m/s over the plan is
    // braked for, to within errOff; off the road the car slows by lifting (offLift)
    offLift: 2, footOn: 0.5, footOff: 0.35, footErr: 2.5, footT: 0.08, errOn: 2.2, errOff: 0.4, brkOff: 0.3, thrCirc: 0, thrMin: 0.35, thrUp: 3, horNear: 4, folEase: 1.6, folHit: 2, folLift: 0.06, folBrk: 0.7, folBrk1: 0.6,
    exitStr: 300, exitK: 0, exitStuck: 3, cede: 0,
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
      bias: 0, mode: 'race', side: 0, passT: 0, defended: -1,
      ahead: null, gapAhead: 1e9, behind: null, gapBehind: 1e9, alongside: null,
      senseT: 0, react: opts.react || 0.25, startT: 0,
      stuckT: 0, noise: 1, noiseT: 0,
      pit: null, // {phase, box, serviceT}
      brkK: 1, zoneK: null,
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

  // The speed a car's own way allows, where that is not the line: beside another car, on its grid lane, coming back from a pass.
  // The way it will go is laid out over the next few seconds as `control` steers it, toward the line within the room it has, and
  // where that bends tighter than the line does, the plan's own grip says how fast it can be driven. A driver on the outside
  // of the first corner lifts; ours came at the racing line's speed and ran 13 m wide. Station q ahead of o.i has o.v[q / o.st]
  function ownWay(tr, b, car, v) {
    const i = car.loc.i, d0 = car.loc.d, line = tr.line.off, N = tr.N, lo = b.lo == null ? -99 : b.lo, hi = b.hi == null ? 99 : b.hi, gone = b.own ? (i - b.own.i + N) % N : 0;
    if (Math.abs(d0 - line[i]) < P.ownOff && line[i] > lo - P.ownOff && line[i] < hi + P.ownOff) return (b.own = null);
    if (b.own && gone * tr.ds < P.ownEvery) return b.own;
    const st = Math.max(1, Math.round(4 / tr.ds)), h = st * tr.ds, n = Math.min(80, Math.ceil((v * v / 24 + 40) / h)), E = edgeOf(tr), r = 5 * h / Math.max(8, v), prof = b.prof, K = tr.line.kap;
    const o = b.own || { v: new Float32Array(84), x: new Float64Array(100), y: new Float64Array(100), d: new Float64Array(100), s: new Float64Array(101) }, X = o.x, Y = o.y, D = o.d, S = o.s, M = n + 12; o.i = i; o.st = st; o.n = n;
    // (from behind the car, along the way it has come: no kink where it is now)
    const ch = Math.cos(car.h), sh = Math.sin(car.h), sl = U.clamp((ch * tr.nx[i] + sh * tr.ny[i]) / Math.max(0.3, ch * tr.tx[i] + sh * tr.ty[i]), -0.3, 0.3);
    let y = d0, w = line[i];
    for (let q = -6; q <= 0; q++) D[q + 6] = d0 + sl * q * h;
    for (let q = 1; q < n + 6; q++) {
      const j = (i + q * st) % N, L = line[j];
      const a = E.clamp(j, y + L - w), T = E.lane(j, U.clamp(E.clamp(j, L), lo, hi)); D[q + 6] = y = U.clamp(T, a - r, a + r); w = L;
    }
    // (a car moves across in a curve, not in corners: the mean over 28 m, twice)
    for (let u = 0; u < 2; u++) { S[0] = 0; for (let q = 0; q < M; q++) S[q + 1] = S[q] + D[q]; for (let q = 3 * (u + 1); q < M - 3 * (u + 1); q++) D[q] = (S[q + 4] - S[q - 3]) / 7; }
    for (let q = 0; q < n; q++) { const j = (i + q * st) % N; X[q] = tr.x[j] + tr.nx[j] * D[q + 6]; Y[q] = tr.y[j] + tr.ny[j] * D[q + 6]; }
    for (let q = 0; q < n; q++) {
      const j = (i + q * st) % N, c = U.clamp(q, 3, n - 4), ax = X[c] - X[c - 3], ay = Y[c] - Y[c - 3], bx = X[c + 3] - X[c], by = Y[c + 3] - Y[c], la = Math.hypot(ax, ay), lb = Math.hypot(bx, by), lc = Math.hypot(ax + bx, ay + by);
      const k = la > 0.1 && lb > 0.1 && lc > 0.1 ? 2 * Math.abs(ax * by - ay * bx) / (la * lb * lc) : 0, mu = prof.mu * (prof.muAt ? prof.muAt[j] : 1), den = k - mu * prof.kA;
      o.v[q] = k > Math.abs(K[j]) * 1.05 && den > 1e-6 ? Math.min(prof[j], Math.sqrt(9.81 * mu / den)) : prof[j];
    }
    return (b.own = o);
  }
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
  // the braking zone the field meets first from the grid, if there is one within 900 m of the line; or the corner before it that
  // the tyres are leant on in without braking (fast), from where the line sets off for it: a lane held at one distance from the
  // road's middle through Silverstone's first corner asks for 5.8 g at 250 km/h, and the field cut and ran wide into each other
  function firstZone(tr, prof) {
    if (tr.zone1 !== undefined) return tr.zone1;
    let z = null; for (const q of tr.brakeZones || []) if (q.s0 > 60 && q.s0 < 900 && (!z || q.s0 < z.s0)) z = q;
    for (let i = Math.round(60 / tr.ds), n = Math.round((z ? z.s0 : 900) / tr.ds) - Math.round(80 / tr.ds); i < n; i++) if (loadAt(prof, i) > 0.5 && Math.abs(tr.kap[i % tr.N]) > 1 / 400) { z = { s0: Math.max(60, i * tr.ds - 70), fast: true }; break; }
    return (tr.zone1 = z);
  }

  function laneFree(b, car, lat, exclude, ahead) {
    for (let k = 0; k < b.near.length; k++) {
      const o = b.near[k];
      if (o === exclude) continue;
      const ds = b.nds[k];
      if (ds > -7 && ds < ahead && Math.abs(o.loc.d - lat) < 2.7) return false;
    }
    return true;
  }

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

  // Looking ahead. In traffic a driver tries a handful of lanes and two speeds, each run forward
  // a few seconds on a simple model of the car against where the cars nearby will be, and takes
  // the one that scores best: road covered, places gained, and contact all but ruled out. Passing,
  // covering, tucking into a tow and backing out are not separate rules: they are what comes out.
  // Cars with nobody near skip it, and each car thinks a few times a second, on its own beat.
  const MPC_N = 12, MPC_DT = 0.2, MPC_R = 6;
  const mpcS = new Float64Array(MPC_R * (MPC_N + 1)), mpcD = new Float64Array(MPC_R), mpcS0 = new Float64Array(MPC_R), mpcL = new Float64Array(14);
  function predict(race, car, b, limL, limR, v, cur) {
    const tr = race.track, N = tr.N, i = car.loc.i, ds = tr.ds, off = tr.line.off, kap = tr.line.kap;
    let n = 0;
    for (let k = 0; k < b.near.length && n < MPC_R; k++) {
      const o = b.near[k], g = b.nds[k];
      if (g < -22 || g > 70 || o.inPit || o.incident) continue;
      // where this car will be: on its own plan from its own speed, in its own lane
      const pr = o.brain && o.brain.prof, row = n * (MPC_N + 1);
      let so = g, vo = Math.max(0, o.speed);
      mpcS[row] = so; mpcS0[n] = g;
      for (let t = 1; t <= MPC_N; t++) {
        const q = (o.loc.i + Math.round((so - g) / ds)) % N, pv = pr ? pr[q] : vo;
        vo += U.clamp(pv - vo, -35 * MPC_DT, 9 * MPC_DT); so += vo * MPC_DT; mpcS[row + t] = so;
      }
      mpcD[n] = o.brain && o.brain.desired != null ? 0.5 * (o.loc.d + o.brain.desired) : o.loc.d;
      n++;
    }
    if (!n) { b.mpcL = null; b.mpcK = 1; return; }
    const lead = (i + Math.round(v * 1.2 / ds)) % N, line = off[lead], E = edgeOf(tr);
    // (into a corner the road decides: a lane far off the line there runs out of grip and road)
    let bend = false;
    for (let q = 0, n2 = Math.round((v * 2 + 30) / ds); q < n2 && !bend; q += 3) if (Math.abs(kap[(i + q) % N]) > 1 / 180) bend = true;
    let m = 0;
    const add = x => { if (bend) x = U.clamp(x, line - P.mpcCorner, line + P.mpcCorner); x = U.clamp(E.clamp(lead, x), -limL, limR); for (let q = 0; q < m; q++) if (Math.abs(mpcL[q] - x) < 0.5) return; if (m < 14) mpcL[m++] = x; };
    if (cur != null) add(cur);
    if (P.mpc !== 3) { add(line); add(car.loc.d); }
    if (P.mpc !== 3) for (let r = 0; r < n; r++) { const g = mpcS0[r]; if (g > -12) { add(mpcD[r] + 3.35); add(mpcD[r] - 3.35); } if (g > 8) add(mpcD[r]); else if (g < -8) add(mpcD[r]); }
    const st = b.style, nerve = st ? U.clamp(st.nerve, 0, 1) : 0.5, care = P.mpcCare * (1.25 - 0.5 * nerve);
    let best = 1e18, bL = line, bK = 1, riskCur = 0;
    for (let c = 0; c < m; c++) for (let kk = 1; kk >= (P.mpc === 3 ? 0.9 : 0.965); kk -= 0.035) {
      const L = mpcL[c];
      let sv = 0, d = car.loc.d, vv = v, cost = 0.25 * Math.abs(L - car.loc.d), w = 1, risk = 0;
      if (b.mpcL != null && Math.abs(L - b.mpcL) < 0.6) cost -= P.mpcKeep;
      if (kk < 1) cost += 0.6;
      for (let t = 1; t <= MPC_N; t++) {
        const q = (i + Math.round(sv / ds)) % N, tight = Math.abs(kap[q]);
        let pv = b.prof[q] * kk * (tight > 1 / 200 ? 1 - 0.012 * Math.abs(d - off[q]) : 1);
        for (let r = 0; r < n; r++) {
          const gap = mpcS[r * (MPC_N + 1) + t] - sv, dl = Math.abs(mpcD[r] - d);
          if (gap > 7 && gap < 45 && dl < 1.5 && tight < 1 / 400) pv *= 1.03; // the tow
          if (Math.abs(gap) < 6.2) { if (dl < 2.15) { cost += 320 * w * care; risk += 320 * w * care; } else if (dl < 2.8) cost += 7 * w * care; }
        }
        vv += U.clamp(pv - vv, -35 * MPC_DT, 9 * MPC_DT);
        sv += vv * MPC_DT;
        d += U.clamp(L - d, -4.5 * MPC_DT, 4.5 * MPC_DT);
        w *= 0.94;
      }
      if (c === 0 && kk === 1) riskCur = risk;
      cost -= sv;
      for (let r = 0; r < n; r++) if (mpcS0[r] > 0 && sv > mpcS[r * (MPC_N + 1) + MPC_N] + 1) cost -= P.mpcPass * (0.5 + nerve);
      cost += 0.35 * Math.abs(d - off[(i + Math.round(sv / ds)) % N]);
      if (cost < best) { best = cost; bL = L; bK = kk; }
    }
    // (as a guard over the racing rules it only steps in when the way they chose ends in contact)
    if (P.mpc >= 2 && riskCur < P.mpcTrig) { b.mpcL = null; b.mpcK = 1; return; }
    b.mpcL = P.mpc === 3 ? null : bL; b.mpcK = bK;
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
    const limL = halfOf(tr, 0, i) - 1.25, limR = halfOf(tr, 1, i) - 1.25, fits = (x, more) => x > -limL - (more || 0) && x < limR + (more || 0);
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
    if (b.style && br.z !== b.zoneK) {
      b.zoneK = br.z;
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
    const SEP = 3.35;
    // refresh longitudinal distances to the cars we are tracking
    b.nds = b.nds || [];
    for (let k = 0; k < b.near.length; k++) b.nds[k] = relS(tr, car, b.near[k]);
    const dsOf = o => { const k = b.near.indexOf(o); return k < 0 ? relS(tr, car, o) : b.nds[k]; };

    // attack. On a straight that runs to a braking zone, a car catching another first sits
    // in its tow (straight behind it, closing up), then pulls out late enough to keep the
    // tow's speed and early enough to be alongside before the braking point. Elsewhere a
    // pass is only tried with a real run on the car ahead. The side: the inside of the next
    // corner; the outside only out of the braking zone and when it pays, either because the
    // corner after bends the other way (the outside of one is the inside of the next) or
    // because the run is so big the car will be past before the turn-in.
    b.coolT = Math.max(0, (b.coolT || 0) - dt);
    if (P.mpc !== 1 && (b.mode === 'race' || b.mode === 'tow') && sinceStart > 1.5 && !b.coolT) {
      let o = null, ods = 1e9;
      for (let k = 0; k < b.near.length; k++) {
        const c = b.near[k], ds = b.nds[k];
        if (ds > 0 && ds < 45 && Math.abs(c.loc.d - car.loc.d) < 2.6 && ds < ods) { o = c; ods = ds; }
      }
      if (b.mode === 'tow' && b.target !== o) { b.mode = 'race'; b.target = null; }
      if (o) {
        const yields = yieldsTo(race, o, car);
        const closing = closingOn(tr, car, o, ods);
        const theirProf = o.brain ? Math.min(o.brain.prof[i], v - closing + 3) : v - closing;
        const fasterPace = b.prof[i] > theirProf + 0.4;
        // flat out all the way to the braking zone (or no braking zone in range at all): kinks
        // taken flat count as straight
        let straight = true;
        for (let q = 0; straight && q * tr.ds < Math.min(br.room, 400); q += 2) if (Math.abs(tr.line.kap[(i + q) % tr.N]) > 1 / 300 || tr.brk[(i + q) % tr.N]) straight = false;
        const braking = br.room < v * v / (2 * 38) + 30 || tr.brk[i];
        let go = false;
        if (straight && !braking && (closing > -1 || fasterPace)) {
          // into the tow; pull out when the rest of the straight is just enough to get by
          if (b.mode !== 'tow') { b.mode = 'tow'; b.target = o; }
          // the run it will really have once out of the tow: most of the closing speed, plus DRS
          const gain = ods + 2, run = Math.max(0, closing) * 0.8 + (car.drsOpen ? 2.5 : 0);
          const travel = run > 0.1 ? v * gain / run : 1e9;
          // out when the remaining straight just covers it; right on the gearbox it has to go
          // anyway (or lift), and then aims to be overlapped down the inside by the braking point
          // (from further back the tow is still doing its work, so it waits for the last moment)
          go = (run > 0.6 && travel < br.room - 15 && (ods < 12 || travel > br.room - 90)) || ods - car.spec.len < 1.2 || (br.room > 1e8 && ods < 10 && run > 0.5);
          if (!go && br.room < 70) { b.mode = 'race'; b.target = null; b.coolT = 1; } // ran out of straight
        } else if (b.mode === 'tow') { b.mode = 'race'; b.target = null; }
        else {
          // through the twisty parts: any real run on the car ahead. The longer a driver has
          // been stuck behind, and the braver they are, the smaller the run they will go on
          const st = b.style, urge = st ? st.nerve + Math.min(0.45, (b.stuckBehind || 0) / 25) : 0.55;
          go = ods < 30 && (closing > Math.max(0.35, 1.5 - urge) || (fasterPace && ods < 14));
          // only a pass that can get alongside before the corner: at this closing speed, up to the braking
          // point and a share of the stop (braking later than the car ahead), the gap to level must be made
          // up (2026-12-13; a lunge from too far back ended in the side of the car ahead or in a queue)
          if (go && !yields) {
            const stop = v * v / (2 * 38) * (1 - (br.z ? br.z.vOut * br.z.vOut / Math.max(1, v * v) : 1)), reach = br.room > 1e8 ? 1e9 : br.room + P.feasK * stop;
            if ((ods + 1) / Math.max(0.05, closing) * v > reach) go = false;
          }
        }
        // after causing contact, or under a local yellow: no attacking
        if ((b.cautionT > 0 && !yields) || ((b.yellow != null || b.noPass) && !yields && !hazard(b, o))) go = false;
        // (waved through: no run needed, only road)
        if (yields && !braking) go = true;
        if (go) {
          const pitting = o.brain && o.brain.pit, inside = pitting ? -tr.pit.side : yields && o.brain.yieldSide ? -o.brain.yieldSide : nextCornerSign(tr, i, 260) || (lineOff > 0 ? -1 : 1);
          const after = nextCornerSign(tr, (i + Math.round(260 / tr.ds)) % tr.N, 260);
          const latIn = o.loc.d + inside * SEP, latOut = o.loc.d - inside * SEP;
          const okIn = fits(latIn) && laneFree(b, car, latIn, o, ods + 25);
          const pays = after === -inside || closing > 5 || br.room > 1e8;
          const okOut = !braking && (pays || yields) && (b.aggr > 0.35 || yields) && fits(latOut) && laneFree(b, car, latOut, o, ods + 25);
          b.side = okIn ? inside : okOut ? -inside : 0;
          // set passes up on the approach: never ask for a big sidestep mid-corner
          const midCorner = Math.abs(tr.line.kap[i]) > 1 / 250;
          if (b.side && midCorner && Math.abs((b.side === inside ? latIn : latOut) - car.loc.d) > 2.5) b.side = 0;
          if (b.side) {
            b.mode = 'pass'; b.passT = 0; b.target = o; b.passDs = ods; b.inside = inside; b.flipped = false;
            // (no dummy thrown for its own sake, 2026-12-13: the switch comes when the car ahead covers
            // the side picked, below)
          }
        }
      }
      else if (b.mode === 'tow') { b.mode = 'race'; b.target = null; }
    }
    if (b.mode === 'tow') {
      // straight behind the car ahead, for the most tow
      const o = b.target, t = U.clamp(o.loc.d, -limL, limR);
      lo = Math.max(lo, t - 0.8); hi = Math.min(hi, t + 0.8);
    }
    if (b.mode === 'pass') {
      const o = b.target;
      b.passT += dt;
      const ds = o ? dsOf(o) : -99;
      const yields = o && yieldsTo(race, o, car);
      let lat = o ? o.loc.d + b.side * SEP : 0;
      const needBrake = v * v / (2 * 38) * (1 - (br.z ? br.z.vOut * br.z.vOut / Math.max(1, v * v) : 1));
      // a run that has died: back in line rather than sitting out of the tow
      const stalled = !yields && b.passT > 2.5 && ds > b.passDs + 2;
      // up the inside into the stop: this is where a driver leaves it late, as far as they dare
      if (b.style && b.side === b.inside && ds < 9) b.brkK = Math.max(b.brkK, U.clamp(b.style.brk * (1 + 0.05 * b.style.nerve), 0.95, 1.08));
      // the door shut on this side (the car ahead moved across to cover it): switch to the
      // other side if that one is open and there is still road before the braking point
      if (o && !b.flipped && ds > 3 && (!fits(lat, 0.3) || !laneFree(b, car, lat, o, Math.max(5, ds + 8))) && br.room > needBrake + 60) {
        const lat2 = o.loc.d - b.side * SEP;
        if (fits(lat2) && laneFree(b, car, lat2, o, ds + 25)) { b.side = -b.side; b.flipped = true; b.passT = Math.min(b.passT, 4); lat = lat2; }
      }
      // into the braking zone: overlapped down the inside the move is on (the car ahead must
      // leave room); otherwise not far enough up to stay there
      // (a car letting us by is slower into the corner as well: alongside, the move is on)
      const late = br.room < needBrake + 15 && ds > (yields ? 6 : b.side === b.inside ? 4.5 : 2.5);
      // (a yellow waved, or the restart line still to come: a move not yet alongside is called off)
      const flagged = b.noPass && !yields && o && !hazard(b, o) && ds > 1.5;
      if (!o || ds < -7 || ds > 45 || b.passT > (yields ? 14 : 9) || !fits(lat, 0.3) || late || stalled || flagged || !laneFree(b, car, lat, o, Math.max(5, ds + 8))) {
        if (o && ds > -7) b.coolT = 1.5; // not past: no fresh lunge straight away
        if (late && br.z) b.calledOff = br.z; // (then the cutback: this corner for the exit)
        b.mode = 'race'; b.target = null;
      } else if (b.side > 0) lo = Math.max(lo, Math.min(limR, lat));
      else hi = Math.min(hi, Math.max(-limL, lat));
    }
    // the exit: stuck behind into a corner that opens onto a long straight, or a move there just called off,
    // this corner is driven for the exit from a little further back (drive: the gap kept) and the run comes on
    // the straight after it, in the tow (the cutback when the car ahead has covered the inside)
    if (P.exitK && br.z && b.exitZ !== br.z && b.ahead && b.gapAhead < 30 && !b.noPass && !b.yield && !b.hazard
      && ((b.stuckBehind || 0) > P.exitStuck || b.calledOff === br.z) && runAfter(tr, br.z) > P.exitStr) b.exitZ = br.z;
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
    if (P.mpc !== 1 && b.mode === 'race' && b.behind && !b.yield && !b.noPass && !b.alongside && b.gapBehind < 16 && b.aggr > 0.3 && sinceStart > 4) {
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
        if (Math.abs(k) > 0.002 && (!b.style || threatOf(b, car, v) >= 1 - 0.5 * U.clamp(b.style.nerve, 0, 1))) { b.mode = 'defend'; b.defSide = Math.sign(k); b.defZone = z; b.defLat = null; }
      }
    }
    // cover: an attacker with a run who pulls out of the tow gets the door shut on the side
    // he picked, once, while he is still behind (moving across a car already alongside is a crash)
    if (P.mpc !== 1 && b.mode === 'race' && b.behind && !b.yield && !b.noPass && b.aggr > 0.3 && sinceStart > 4 && br.z && b.defended !== br.z.s0) {
      const a = b.behind, rel = a.loc.d - car.loc.d;
      if (b.gapBehind > car.spec.len + 1.5 && b.gapBehind < 14 && Math.abs(rel) > 1.5 && b.closeBehind > 0.5 && br.room > 60 && br.room < 450 && !b.alongside && car.ctl.brake < 0.05
        && br.room > v * v / (2 * 38) * (1 - (br.z.vOut * br.z.vOut) / Math.max(1, v * v)) + 15) {
        b.defended = br.z.s0;
        if (!b.style || threatOf(b, car, v) >= 0.9 - 0.5 * U.clamp(b.style.nerve, 0, 1)) { b.mode = 'defend'; b.defSide = Math.sign(rel); b.defZone = br.z; b.defLat = U.clamp(a.loc.d, -limL, limR); }
      }
    }
    if (b.mode === 'defend') {
      if (b.alongside && Math.sign(b.alongside.loc.d - car.loc.d) === b.defSide) b.mode = 'race';
      else if (b.defLat != null) { lo = Math.max(lo, b.defLat - 0.8); hi = Math.min(hi, b.defLat + 0.8); }
      else if (b.defSide > 0) lo = Math.max(lo, halfOf(tr, 1, i) - 3.4); else hi = Math.min(hi, 3.4 - halfOf(tr, 0, i));
      // hold the inside until the braking point, then drive the corner normally
      const toZone = Tracks.fwd(tr, car.loc.s, b.defZone.s0);
      let bend = false;
      for (let q = 0; q < Math.round(40 / tr.ds); q += 2) if (Math.abs(tr.line.kap[(i + q) % tr.N]) > 1 / 600) bend = true;
      const past = Tracks.fwd(tr, b.defZone.s0, car.loc.s);
      if (bend || (P.defHold ? past < tr.L / 2 && past > 250 : toZone > tr.L - 40 || toZone < 25)) b.mode = 'race';
    }
    // side by side into a corner with the inside car's nose up to this one's middle: its corner. The car on the
    // outside gives way (brakes a touch early and tucks in behind, see drive) instead of turning in on it
    b.cede = null;
    if (P.cede && b.alongside && sinceStart > 2 && (tr.brk[i] || br.room < 50)) {
      const al = b.alongside, ins = nextCornerSign(tr, i, 150);
      if (ins && Math.sign(al.loc.d - car.loc.d) === ins && relS(tr, car, al) > -car.spec.len * 0.5) {
        b.cede = al;
        if (b.mode === 'pass' || b.mode === 'defend') { b.mode = 'race'; b.target = null; }
      }
    }
    // the run to the first corner: hold the grid lane, then fan out
    // (two rows of cars go down to it side by side, as a real field does, and sort themselves out in it: merging into one
    // file on the straight had the back half brake from 400 m out. P.gridHold: how far from the grid lane, m)
    const z1 = P.gridHold && car.gridD != null && sinceStart < 40 && !b.runDone ? firstZone(tr, b.prof) : null;
    if (z1) {
      const past = relTo(tr, car.loc.s, z1.s0), w = past < 0 ? Math.min(P.gridHold, sinceStart < 4 ? 0.8 : 0.8 + (sinceStart - 4) * 0.4) : P.gridHold + past * (z1.fast ? 0.12 : 0.03);
      if (past > 0.5 * tr.L / 4 || w > 6) b.runDone = true;
      lo = Math.max(lo, car.gridD - w); hi = Math.min(hi, car.gridD + w);
    } else if (sinceStart < 8 && car.gridD != null && !b.runDone) {
      const w = sinceStart < 4 ? 0.8 : 0.8 + (sinceStart - 4) * 2;
      lo = Math.max(lo, car.gridD - w); hi = Math.min(hi, car.gridD + w);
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
          if (b.mode === 'tow' || b.mode === 'pass') { b.mode = 'race'; b.target = null; }
          const lat = hz.loc.d + sg * Math.min(room - 0.2, 3);
          if (sg > 0) { lo = Math.max(lo, Math.min(lat, hi)); hi = Math.max(hi, lat); } else { hi = Math.min(hi, Math.max(lat, lo)); lo = Math.min(lo, lat); }
        }
      }
    }
    // looking ahead in traffic (see predict)
    b.mpcK = b.mpcK || 1;
    if (P.mpc && b.style && !b.hazard && sinceStart > 2 && !(b.pit && b.pit.phase === 'approach')) {
      b.mpcT = (b.mpcT == null ? b.rng() * MPC_DT : b.mpcT) - dt;
      if (b.mpcT <= 0) { b.mpcT = MPC_DT * (1 + (1 - b.style.skill) * 0.8); predict(race, car, b, limL, limR, v, P.mpc >= 2 ? U.clamp(edgeOf(tr).clamp(i, lineOff), lo, hi) : null); }
      if (b.mpcL != null) { lo = Math.max(lo, Math.min(hi, b.mpcL - 0.5)); hi = Math.min(hi, Math.max(lo, b.mpcL + 0.5)); }
    } else { b.mpcL = null; b.mpcK = 1; }
    // keep a car's width plus margin to anyone alongside (P.sepLook: from that many seconds before
    // the cars overlap, at the speed they close; P.sepHard: that room is kept at once, not eased
    // into by the lane's rate limit below, which left a moment wheel to wheel as a car arrived)
    b.squeezed = false;
    let sepLo = -1e9, sepHi = 1e9;
    for (let k = 0; k < b.near.length; k++) {
      const o = b.near[k], ds = b.nds[k], cl = Math.abs(ds > 0 ? closingOn(tr, car, o, ds) : closingOn(tr, o, car, -ds));
      if (Math.abs(ds) > 7.5 + P.sepLook * cl) continue;
      const dd = o.loc.d - car.loc.d;
      // (nose to tail in the same tracks is following, not side by side: no room to give there. A car 10 m behind
      // another used to be pushed off the line by it into every corner)
      if (Math.abs(dd) > 4.8 || Math.abs(ds) > car.spec.len + 0.4 && Math.abs(dd) < 1.6) continue;
      if (dd > 0) { hi = Math.min(hi, o.loc.d - SEP); sepHi = Math.min(sepHi, o.loc.d - SEP); } else { lo = Math.max(lo, o.loc.d + SEP); sepLo = Math.max(sepLo, o.loc.d + SEP); }
    }
    // never past the edge of the road here, whoever is alongside: a squeezed car lifts (below)
    // rather than being pushed onto the grass
    { const E = edgeOf(tr); lo = Math.max(lo, -E.LL[i]); hi = Math.min(hi, E.RL[i]); }
    // (between a car and a wall the wall is the harder of the two: halfway between them is in it)
    if (lo > hi) { const m = (lo + hi) / 2, E = edgeOf(tr); lo = hi = U.clamp(m, -Math.min(limL, E.LL[i]), Math.min(limR, E.RL[i])); b.squeezed = true; }
    // the lane can only move so fast: no decision may yank the car across the track
    const lrate = 5 * dt;
    b.loS = b.loS == null ? lo : (lo > b.loS ? Math.min(lo, b.loS + lrate) : lo);
    b.hiS = b.hiS == null ? hi : (hi < b.hiS ? Math.max(hi, b.hiS - lrate) : hi);
    lo = b.loS; hi = b.hiS;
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
  const STOPD = new Map();
  function stopTable(sc, phys) {
    const key = phys + '|' + Math.round(sc.A0 * 100) + '|' + Math.round(sc.A1 * 1e6);
    let D = STOPD.get(key);
    if (!D) {
      if (STOPD.size > 64) STOPD.clear();
      D = new Float64Array(102); const g = sc.A0 / (sc.mu0 * 9.81);
      for (let u = 1; u <= 101; u++) { const um = u - 0.5, a = Math.min(sc.A0 + sc.A1 * um * um, F1.GGV.brk(phys, um) * g); D[u] = D[u - 1] + um / Math.max(1, a); }
      STOPD.set(key, D);
    }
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
    if (b && (!b.pit || toPit > pitRun(tr) + 40) && outBy(tr, car.loc.i, car.loc.d) < 1) {
      // (but no further than the road goes: where the line comes across to a car beside it, that car was carried along ten metres
      // over in the first corner at Silverstone, and off the inside)
      let with0 = tr.line.off[j] + car.loc.d - tr.line.off[i]; const d0 = car.loc.d;
      if (P.keepD === 1) with0 = edgeOf(tr).clamp(j, with0);
      const maxShift = 0.4 + 5 * look / Math.max(8, v);
      lat = U.clamp(lat, Math.min(with0, P.keepD === 2 ? d0 : with0) - maxShift, Math.max(with0, P.keepD === 2 ? d0 : with0) + maxShift);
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
        if (ds > 0 && ds < 25 && (oq && oq.u != null ? Math.abs(oq.e - p.e) < 2.6 : Math.abs(rel(o) - rel(car)) < 3.2)) { vt = Math.min(vt, o.speed + Math.max(0, ds - 7) * 1.2); if (o.speed < 1) b.stuckT = 0; }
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
      if (p.serviceT <= 0) {
        race.servicePit(car);
        p.served = true; p.phase = 'in';
      }
    } else if (p.phase === 'out') {
      car.limiter = false;
      let vt = profAt(b, tr, s) * 0.9;
      if (W) vt = Math.min(vt, pitLaneV(tr)[car.loc.i]);
      // do not drive into the path of a car already on the racing line
      const toEnd = Tracks.fwd(tr, s, pit.sOut);
      if (toEnd < 160 && toEnd > 5) {
        for (const o of race.cars) {
          if (o === car || o.inPit || o.ghostT > 0) continue;
          const ds = relS(tr, car, o);
          if (ds > -60 && ds < 8 && Math.abs(o.loc.d - car.loc.d) < 4.5 && o.speed > car.speed) vt = Math.min(vt, Math.max(12, o.speed - 25));
        }
      }
      control(race, car, i => (isNaN(pit.off[i]) ? tr.line.off[i] : pit.off[i]), vt, dt, aim);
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
      return;
    }
    if (race.time < race.startTime + b.react) { car.ctl.brake = 1; car.ctl.throttle = race.mode === 'tt' ? 0 : P.launchRev; car.ctl.steerDirect = 0; return; }

    if (car.incident) { F1.Race.incidentDrive(race, car, dt, control); return; }
    if (b.pit && b.pit.phase !== 'approach') { pitDrive(race, car, dt); return; }

    b.senseT -= dt;
    if (b.senseT <= 0) { b.senseT = 1 / 30; sense(race, car); }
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
    const own = P.own && b.prof.mu ? ownWay(tr, b, car, v) : null;
    if (own) vt *= Math.min(1, ownAt(own, tr.N, leadIdx) / Math.max(1, b.prof[leadIdx])); else vt *= 1 - Math.min(0.22, dev * cornerK * 0.035);
    if (car.dm) { if (tr.brk[leadIdx] || kl > 1 / 500) vt *= car.dm.paceK; }
    else vt *= 1 - car.wingDmg * 0.3 * Math.max(cornerK, tr.brk[leadIdx] ? 0.8 : 0);
    const vtA = vt; // (what follows is what grip costs, see below where it is weighed)
    // racing in traffic: nobody drives qualifying limits with a car inches away
    if (((b.ahead && b.gapAhead < 40) || b.alongside) && (tr.brk[leadIdx] || kl > 1 / 500)) vt *= P.trafK;
    // the first lap is all elbows: everyone leaves a little more
    const lap1 = b.style && race.time - race.startTime < P.lap1T;
    if (b.mpcK < 1 && (P.mpc === 3 || tr.brk[leadIdx] || kl > 1 / 500)) vt *= b.mpcK;
    if (b.mpcL != null && kl > 1 / 300) vt *= 1 - 0.01 * Math.min(4, Math.abs(car.loc.d - tr.line.off[leadIdx])); // less grip off the line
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
    // a local yellow: a car stopped, spun or crawling on the road ahead; lift through the zone
    if (b.yZone) vt *= b.yZone.dbl ? P.yellowDK : P.yellowZK;
    else if (b.yellow != null && b.yellow < 150) vt *= P.yellowK;
    const vtP = vt; // (this driver's own pace: what the road ahead is judged by. What other cars ask for from here on is about now)
    // no passing under a yellow or before the restart line: behind a car that is racing, hold station
    // (v up to the car ahead's speed plus what a gentle 6 m/s^2 closes over the gap beyond yellowGap)
    if (b.noPass && b.ahead && !hazard(b, b.ahead) && !yieldsTo(race, b.ahead, car) && b.gapAhead < 60 && Math.abs(b.ahead.loc.d - car.loc.d) < 4)
      vt = Math.min(vt, b.ahead.speed + Math.sqrt(2 * 6 * Math.max(0, b.gapAhead - P.yellowGap)));
    // giving the corner to the car on the inside: until tucked in behind it
    if (b.cede && relS(tr, car, b.cede) > -car.spec.len - 1) vt = Math.min(vt, b.cede.speed - 1.5);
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
      if (blk) {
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
          if (!owns && (alds > -half || b.squeezed) && (!onIn || turnIn)) vt = Math.min(vt, al.speed - 0.5);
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
      const scale = (P.folNow && vt === vtT ? vtP : vt) / Math.max(1, own ? Math.min(b.prof[leadIdx], ownAt(own, tr.N, leadIdx)) : b.prof[leadIdx]) * dmK;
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
        if (own) vj = Math.min(vj, ownAt(own, N, j) * kk);
        else if (offj > 1) vj *= 1 - Math.min(0.22, offj * Math.min(1, Math.abs(tr.line.kap[j]) * 60) * 0.035);
        if (v > vj) {
          const a = (vv - vj * vj) / (2 * d); if (a > aReq) aReq = a;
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
    if (car.scCap != null && !car.inPit) vt = Math.min(vt, car.scCap);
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

  F1.AI = { P, makeBrain, drive, onContact, pitDrive, sense, relS, upcomingZone, wetPlan, pitOpen, edgeOf, pitLaneV, canJoinLane };
})(typeof window !== 'undefined' ? window : globalThis);
