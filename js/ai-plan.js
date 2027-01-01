// The planner: where on the road a driver wants to be. It follows, attacks, defends, gives room and lets by.
(function simModule(G) {
  'use strict';
  (G.F1simMods = G.F1simMods || []).push(simModule);
  const F1 = G.F1;
  const U = F1.U;
  const Tracks = F1.Tracks;
  const { P, DRIVERS } = F1.AITune;
  const { relS, runAfter, nextCornerSign, brakeRoom, relTo, edgeOf, latV, isPerson, halfOf } = F1.AIRoad;
  const { misjudge, paceOf } = F1.AIDriver;
  const { brakesOf } = F1.AIPedals;
  const { besideAt } = F1.AIOwn;
  const { closingOn, threatOf, hazard } = F1.AILook;
  const { moreRoom } = F1.AICare;
  const { SEP, LN, laneNew, laneCar, laneSet, pulledOut, weigh } = F1.AIWays;
  const { pitSoon } = F1.AIPit;

  // How far across the road the line goes over the next 60 m, for every place of the circuit.
  function reachOfLine(race, LL) {
    const tr = race.track;
    LL.cLo = new Float64Array(tr.N); LL.cHi = new Float64Array(tr.N);
    for (let p = 0, n = Math.round(60 / tr.ds); p < tr.N; p++) {
      let a = 1e9, z = -1e9;
      for (let q = 0; q <= n; q += 2) { const j = (p + q) % tr.N, o = LL.clamp(j, tr.line.off[j]); if (o > z) z = o; if (o < a) a = o; }
      LL.cLo[p] = a; LL.cHi[p] = z;
    }
  }

  // A new braking zone ahead: how late he brakes for it, and whether he gets it wrong.
  function nextBraking(race, car, v, sinceStart, br, zk) {
    const b = car.brain, tr = race.track;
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
      if (cause > 0.05 && b.rng() < st.err * P.errK * DRIVERS.slips * cause * (b.cautionT > 0 ? 0.5 : 1)) misjudge(race, car, b, br.z, c);
    }
  }

  // the edges of his room across the road, as the steps of plan hand them back
  const ROOM = { lo: 0, hi: 0 };

  // which way on among the cars round it (see weigh)
  function wayOn(race, car, dt, limL, limR, lo, hi, v, br, dsOf) {
    const b = car.brain, tr = race.track, i = car.loc.i;
    if (b.mode === 'pass' || b.mode === 'tow') b.mode = 'race';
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
    ROOM.lo = lo;
    ROOM.hi = hi;
  }

  // Letting a faster car by. A car about to be lapped (blue flags), or one too slow to race (damage,
  // or far off the pace of the car behind), does not fight: on a straight it moves off the line to
  // the side the faster car is not on and lifts once it is alongside, so the pass is done before the
  // next braking zone instead of a queue forming behind it. In the corners it drives its own line.
  // (Not on the way into the pits: that car is moving over anyway.)
  function letBy(race, car, lineOff, limL, limR, lo, hi, sinceStart, br) {
    const b = car.brain, tr = race.track, i = car.loc.i;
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
    ROOM.lo = lo;
    ROOM.hi = hi;
  }

  // defend: one move to the inside when someone is close before a braking zone
  function shutTheDoor(race, car, limL, limR, v, sinceStart, br) {
    const b = car.brain, tr = race.track, i = car.loc.i;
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
        if (Math.abs(k) > 0.002 && (!b.style || DRIVERS.defend * threatOf(b, car, v) >= 1 - 0.5 * U.clamp(b.style.nerve, 0, 1))) { b.mode = 'defend'; b.defSide = Math.sign(k); b.defZone = z.s0; b.defLat = null; }
      }
    }
    // cover: an attacker with a run who pulls out of the tow gets the door shut on the side
    // he picked, once, while he is still behind (moving across a car already alongside is a crash)
    if (b.mode === 'race' && b.behind && !b.yield && !b.noPass && b.aggr > 0.3 && sinceStart > 4 && br.z && b.defended !== br.z.s0) {
      const a = b.behind, rel = a.loc.d - car.loc.d;
      if (b.gapBehind > car.spec.len + 1.5 && b.gapBehind < 14 && Math.abs(rel) > 1.5 && b.closeBehind > 0.5 && br.room > 60 && br.room < 450 && !b.alongside && car.ctl.brake < 0.05
        && br.room > v * v / (2 * 38) * (1 - (br.z.vOut * br.z.vOut) / Math.max(1, v * v)) + 15) {
        b.defended = br.z.s0;
        if (!b.style || DRIVERS.defend * threatOf(b, car, v) >= 0.9 - 0.5 * U.clamp(b.style.nerve, 0, 1)) { b.mode = 'defend'; b.defSide = Math.sign(rel); b.defZone = br.z.s0; b.defLat = U.clamp(a.loc.d, -limL, limR); }
      }
    }
  }

  // Defending: the lane kept until the braking point.
  function holdTheDoor(race, car, lo, hi) {
    const b = car.brain, tr = race.track, i = car.loc.i;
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
    ROOM.lo = lo;
    ROOM.hi = hi;
  }

  // A car stopped or crawling on the road ahead: pick the side with more road and take it, at the
  // distance a car needs to do that at this speed. Nothing else above may veto this: no run is
  // needed to go round a parked car, and waiting behind it is how a whole field stops.
  function roundHazard(race, car, lo, hi, v, sinceStart) {
    const b = car.brain, tr = race.track;
    b.hazard = null;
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
    ROOM.lo = lo;
    ROOM.hi = hi;
  }

  // keep a car's width plus margin to anyone alongside (P.sepLook: from that many seconds before
  // the cars overlap, at the speed they close; P.sepMeet: a car coming across from further off counts by where it is
  // that many seconds on; P.sepHard: that room is kept at once, not eased
  // into by the lane's rate limit below, which left a moment wheel to wheel as a car arrived)
  function roomBeside(race, car, v) {
    const b = car.brain, tr = race.track, i = car.loc.i;
    laneNew();
    for (let k = 0; k < b.near.length; k++) {
      const o = b.near[k], ds = b.nds[k]; if (Math.abs(ds) > 40) continue;
      const sep = SEP + DRIVERS.room + moreRoom(race, o);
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
        const sg = Math.sign(dd), T = P.sepMeet, mine = latV(tr, car) * sg, to = isPerson(race, o) ? o.loc.d + latV(tr, o) * T * 0.6 : besideAt(tr, race.time, o, T, (o.loc.i + Math.round(o.speed * T / tr.ds)) % tr.N);
        const comes = Math.max(0, (o.loc.d - to) * sg); if ((comes > 0.3 || mine > 0.5) && Math.abs(dd) - comes - Math.max(0, mine) * T <= 4.8) meet = comes + sep;
      }
      if (Math.abs(dd) > 4.8 && !meet || Math.abs(ds) > car.spec.len + 0.4 && Math.abs(dd) < 1.6) continue;
      // (more while the two are coming together, by what they cover until the steering bites, and for a car at an angle to this
      // one, which is wider than it is straight)
      let room = sep + P.sepLead * Math.max(0, (latV(tr, car) - latV(tr, o)) * Math.sign(dd)) + P.sepYaw * Math.abs(Math.sin(car.h - o.h));
      // (that extra stops the two coming together, it does not send him off: with a car's width between them already he stays where he is. One crossing
      // the road ahead of him at 24 m/s asked for fourteen metres, and he turned for the far edge)
      room = Math.min(room, Math.max(sep, Math.abs(dd)));
      // (what lies between the two is shared: each comes over as far as the other leaves room, and never further than its half)
      if (meet) room = Math.max(room, Math.min(meet, Math.max(sep, (Math.abs(dd) + sep) / 2)));
      laneCar(ds, at, dd > 0, ds > 0 ? closingOn(tr, car, o, ds) : closingOn(tr, o, car, -ds), car.spec.len, room);
    }
  }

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
      reachOfLine(race, LL);
    }
    let lo = Math.min(-limL, LL.cLo[i]), hi = Math.max(limR, LL.cHi[i]);
    if (tr.lineRoom) { lo = Math.max(lo, lineOff - tr.lineRoom[0][i]); hi = Math.min(hi, lineOff + tr.lineRoom[1][i]); }
    // in the wet, off the painted kerbs (near ice) and a metre clear of the edge: the car runs
    // wide on less grip, and a wheel on the grass or in the gravel there is a spin
    if (car.wetness > 0.05) {
      const wl = 0.55 + P.wetEdge * Math.min(1, car.wetness * 1.5);
      lo = Math.max(lo, wl - halfOf(tr, 0, i)); hi = Math.min(hi, halfOf(tr, 1, i) - wl);
    }
    if (DRIVERS.wall > 0) {
      lo = Math.max(lo, DRIVERS.wall - halfOf(tr, 0, i));
      hi = Math.min(hi, halfOf(tr, 1, i) - DRIVERS.wall);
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
      nextBraking(race, car, v, sinceStart, br, zk);
    }
    // refresh longitudinal distances to the cars we are tracking
    b.nds = b.nds || [];
    for (let k = 0; k < b.near.length; k++) b.nds[k] = relS(tr, car, b.near[k]);
    const dsOf = o => { const k = b.near.indexOf(o); return k < 0 ? relS(tr, car, o) : b.nds[k]; };
    wayOn(race, car, dt, limL, limR, lo, hi, v, br, dsOf);
    lo = ROOM.lo;
    hi = ROOM.hi;
    // the exit: stuck behind into a corner that opens onto a long straight,
    // this corner is driven for the exit from a little further back (drive: the gap kept) and the run comes on
    // the straight after it, in the tow
    if (P.exitK && br.z && b.exitZ !== br.z && b.ahead && b.gapAhead < 30 && !b.noPass && !b.yield && !b.hazard
      && (b.stuckBehind || 0) > P.exitStuck && runAfter(tr, br.z) > P.exitStr) b.exitZ = br.z;
    if (b.exitZ) { const past = Tracks.fwd(tr, b.exitZ.s1, car.loc.s); if (past < tr.L / 2 && past > 80) b.exitZ = null; }
    letBy(race, car, lineOff, limL, limR, lo, hi, sinceStart, br);
    lo = ROOM.lo;
    hi = ROOM.hi;
    shutTheDoor(race, car, limL, limR, v, sinceStart, br);
    holdTheDoor(race, car, lo, hi);
    lo = ROOM.lo;
    hi = ROOM.hi;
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
    roundHazard(race, car, lo, hi, v, sinceStart);
    lo = ROOM.lo;
    hi = ROOM.hi;
    roomBeside(race, car, v);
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

  F1.AIPlan = { plan };
})(typeof window !== 'undefined' ? window : globalThis);
