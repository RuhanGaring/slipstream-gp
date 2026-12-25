// Who is driving: a driver's style, his pace and his mistakes, the grip he feels and the plan he makes for a wet road.
(function simModule(G) {
  'use strict';
  (G.F1simMods = G.F1simMods || []).push(simModule);
  const F1 = G.F1;
  const U = F1.U;
  const { P } = F1.AITune;
  const { nextCornerSign } = F1.AIRoad;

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

  function wetPlan(race, car, b) {
    if (race.profFor && car.profPace) {
      const gk = car.grip == null ? 1 : car.grip / 0.972;
      const want = car.wetness > 0.05 ? U.clamp(Math.round(gk * (1 - (1 - P.wetK) * Math.min(1, car.wetness * 1.5)) / 0.04) * 0.04, 0.2, 1) : 1;
      if (want !== (b.profK || 1)) { b.profK = want; b.prof = race.profFor(car.team, car.profPace, want); }
    }
  }

  F1.AIDriver = { cornerMap, readGrip, gripAt, misjudge, makeBrain, paceOf, wetPlan };
})(typeof window !== 'undefined' ? window : globalThis);
