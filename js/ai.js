// AI drivers. Each AI follows the racing line with a pure-pursuit steering law and
// targets its own speed profile (built from its team's car and its pace). On top
// of that a small planner decides when to follow, attack (picks a side, preferring
// the inside of the next corner), defend (one move to the inside before a braking
// zone), give room to a car alongside, and drive the pit lane.
// The same pit-lane routine doubles as the player's pit autopilot.
// The parts, each resting only on those before it (js/ai.js comes last and drives):
//   ai-tune.js    the tuning values
//   ai-road.js    distances, edges, corners and lanes
//   ai-driver.js  style, pace, mistakes and the grip he feels
//   ai-pedals.js  what brakes and engine give, and the room a stop needs
//   ai-wheel.js   steering and pedals to a place and a speed
//   ai-own.js     the path beside the line he is on
//   ai-look.js    the other cars, and following one
//   ai-care.js    what he does for a person's car and for no other
//   ai-ways.js    the ways on, each tried a few seconds ahead
//   ai-pit.js     the pit lane
//   ai-plan.js    the planner: where on the road he wants to be
(function simModule(G) {
  'use strict';
  (G.F1simMods = G.F1simMods || []).push(simModule); // the learning workers rebuild the sim from these
  const F1 = G.F1;
  const U = F1.U;
  const Tracks = F1.Tracks;
  const { P, DRIVERS } = F1.AITune;
  const { pitRun, HOT_LOAD, loadAt, relS, insideOf, bucket10, nextCornerSign, edgeOf } = F1.AIRoad;
  const { laneTable, forgetLanes, halfOf, outBy, upcomingZone } = F1.AIRoad;
  const { cornerMap, readGrip, gripAt, makeBrain, wetPlan } = F1.AIDriver;
  const { hurtV, brakesOf, brakesAt, liftOf, lift, tight, stopCap, stopDist, forgetStops } = F1.AIPedals;
  const { control } = F1.AIWheel;
  const { ownWay, ownD, ownAt, ways } = F1.AIOwn;
  const { yieldsTo, trails, sense, hazard, follow } = F1.AILook;
  const { moreGap, backOut } = F1.AICare;
  const { pedalsOf } = F1.AIWays;
  const { canJoinLane, pitW, pitTarget, pitLaneV, pitSoon, pitOpen, pitDrive } = F1.AIPit;
  const { plan } = F1.AIPlan;

  // (the race's clock went back: what was seen after that has not happened)
  function forget(race) { for (const c of race.cars) { trails.delete(c); ways.delete(c); } }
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
      const lat = x => (x.vx * tr.nx[x.loc.i] + x.vy * tr.ny[x.loc.i]) * Math.sign(x === a ? dd : -dd);
      const la = lat(a), lc = lat(c);
      if (Math.max(la, lc) > 0.6) fault = la > lc ? a : c;
    }
    if (fault && fault.brain && fault.brain.style) fault.brain.cautionT = P.cautionT;
  }

  // How he is going today: the start, the lap's form, a cut corner made good.
  function rhythm(race, car, dt) {
    const b = car.brain, tr = race.track;
    if (b.style) {
      const st = b.style;
      if (!b.launched) { b.launched = true; if (b.rng() < st.err * 4) b.thrCutT = 0.7 + b.rng() * 0.8; }
      // how the driver is going today: a new rhythm each lap. Time behind a car is what makes them
      // try something
      b.stuckBehind = b.gapAhead < 30 ? (b.stuckBehind || 0) + dt : Math.max(0, (b.stuckBehind || 0) - dt * 3);
      if (st.formLap !== car.lap) {
        st.formLap = car.lap;
        const g = b.rng() + b.rng() + b.rng() - 1.5;
        st.form = 1 + g * st.rhythm * DRIVERS.form;
      }
      if (b.cutS != null && Tracks.fwd(tr, b.cutS, car.loc.s) < 30) { b.cutS = null; b.thrCutT = 0.5 + b.rng() * 0.5; }
    }
  }

  // What takes from his pace in the corners: a mistake, the fuel on board, worn or hot tyres, and saving them.
  function wearAndFuel(race, car, leadIdx, vt, kl) {
    const b = car.brain, tr = race.track;
    // in too hot, this one corner
    if (b.hot) { if (Tracks.fwd(tr, b.hotS, car.loc.s) < 40) b.hot = 0; else vt *= b.hot; }
    // fuel load: a heavier car brakes later and corners slower than the reference
    // (limits are learned at 20 kg); the AI adjusts its marks as the fuel burns off
    const mass = car.spec.mass + car.fuel, full = F1.Car.kitOf(car.spec).plan.mass;
    if (mass > full + 2 && (tr.brk[leadIdx] || kl > 1 / 500)) vt *= Math.pow(full / mass, 0.45);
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
    return vt;
  }

  // drive to the conditions: tyre temperature / wear and dirty air cost grip (beyond what the
  // plan already allows for, see above)
  function gripToday(race, car, leadIdx, vt, kl, vtA) {
    const b = car.brain, tr = race.track;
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
    return vt;
  }

  // no passing under a yellow or before the restart line: he stays behind every car ahead that is racing, wherever it is across the
  // road. (It used to be the one in his own tracks only: going round a stopped car they spread over 10 m, and he drove by the
  // others.) By easing off, not by standing on the brakes: if he would run into one, the rule for the car ahead below brakes. A
  // car that crawls, or does under half his speed, may be passed: nobody queues behind a car in trouble
  function stayBehind(race, car, v, vt) {
    const b = car.brain;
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
    return vt;
  }

  // The gap to the car ahead, blk, bds metres on: by time when racing, by speed and distance else.
  function keepGap(race, car, v, leadIdx, vt, lap1, blk, bds, inLane) {
    const b = car.brain, tr = race.track, i = car.loc.i;
    const gap = bds - car.spec.len;
    // more room into a braking zone: dirty air costs braking grip and the car ahead may brake early
    const nearBrake = tr.brk[i] || tr.brk[(i + Math.round(60 / tr.ds)) % tr.N];
    // (sitting in a tow on a straight, a driver closes right up to the gearbox)
    // (with no run to try, a driver hangs back a little and saves his tyres)
    const wary = (b.cautionT > 0 ? 0.08 : 0) + moreGap(race, blk); // (s)
    const wait = (b.style && v - blk.speed < 0.5 ? 2.5 * (1 - Math.min(1, b.style.nerve)) : 0) + wary * v;
    // (P.launchT > 0: off the grid the field runs nose to tail for that long, closer gaps by
    // P.launchGap. Off: 0.6 for 8 s gave 22% more ground in the first 10 s with no more lap 1
    // contacts, but over whole 20-car races it cost contacts, retirements and 2 s to the winner,
    // and gentler settings were no better: tools/startlab.js, tools/abrace.js NOTHINK=1)
    const launchPh = race.time - race.startTime < P.launchT;
    // (setting up the exit: further back through the corner, see plan)
    const exitW = b.exitZ && (nearBrake || Math.abs(tr.line.kap[i]) > 1 / 500) ? P.exitK * v : 0;
    const want = (b.mode === 'tow' && blk === b.target && !nearBrake ? 1.2 + 0.03 * v : 1.5 + P.gapV * v + wait + exitW + (nearBrake && !P.folT ? P.gapBrk * v : 0)) * (launchPh ? P.launchGap : lap1 ? P.lap1Gap : 1) * DRIVERS.gap;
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
        b.folF = follow(tr, b, car, blk, bds, Math.min(1.02, b.kNow), (towing ? 0.8 : 1.5 + wait) * (lap1 ? P.lap1Gap : 1), towing ? 0.02 : P.folT * DRIVERS.gap * (lap1 ? P.lap1Gap : 1) + (b.cautionT > 0 ? 0.08 : 0), trouble);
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
    return vt;
  }

  // Following and avoiding: the nearest car ahead in his lane, now or where he is heading, and the speed it leaves him.
  function carAhead(race, car, v, leadIdx, vt, lap1) {
    const b = car.brain, tr = race.track, i = car.loc.i;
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
      vt = Math.min(vt, ped.v); const aB = brakesOf(car, v); if (ped.a > lift(v, liftOf(car))) b.followBrake = Math.min(1, ped.a / aB);
      const need = tight(car, b, v), can = brakesAt(car, v, b.prof, i); if (need > P.wayLast * can) b.followBrake = Math.max(b.followBrake, Math.min(1, need / can));
    } else if (blk) {
      vt = keepGap(race, car, v, leadIdx, vt, lap1, blk, bds, inLane);
    } else { b.closeFollow = b.closeHard = false; b.followBrake = 0; b.folF = 1; b.folO = null; }
    return vt;
  }

  // Alongside into a corner: whose corner it is (2026-12-13). The car on the inside owns it when its
  // nose is at least at the other car's middle; otherwise the car ahead on the outside does. The
  // other one gives way: lifts and tucks in behind, rather than turning in on a car it cannot beat to
  // the apex. (Before, only the car behind on the outside lifted; one behind on the inside kept
  // its foot in and was turned in on.)
  function whoseCorner(race, car, vt, vtP) {
    const b = car.brain, tr = race.track, i = car.loc.i;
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
    return vt;
  }

  // a broken front wing cannot wait for the strategy call: box at the next entry
  function boxForWing(race, car) {
    const b = car.brain;
    if (race.sim && !car.isPlayer && car.wingDmg > 0.3 && !b.pit && !car.finished) {
      b.pit = { phase: 'approach', service: 2.4 + b.rng() * 0.6, served: false };
      car.pitPlan = { compound: race.mandatory && new Set(car.tyreHist).size < 2 && !car.compound.wet ? (car.compound.id === 'S' ? 'M' : 'S') : car.compound.id };
    }
  }

  // The way he drives, metres across the road for every place: the line or his own way, within the room he has.
  function laneToDrive(race, car, own) {
    const b = car.brain, tr = race.track, i = car.loc.i;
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
    return latFn;
  }

  // and back on only when the way is clear (2026-12-13): a car off the road checks over its shoulder, and
  // with a car coming past within the next two seconds it stays on the verge, alongside the road, until
  // that car has gone by, instead of rejoining across its nose
  function waitOnVerge(race, car, v, latFn) {
    const b = car.brain, tr = race.track, i = car.loc.i;
    if (outBy(tr, i, car.loc.d) > 0.8 && !car.inPit && b.near) {
      let clear = true;
      for (let k = 0; k < b.near.length && clear; k++) {
        const o = b.near[k], g = -relS(tr, car, o);
        if (g > -4 && g < 8 + 2 * Math.max(0, o.speed - v) && o.speed > v + 3) clear = false;
      }
      if (!clear) { const sg = Math.sign(car.loc.d), hold = sg * Math.max(halfOf(tr, sg > 0 ? 1 : 0, i) + 0.9, Math.abs(car.loc.d) - 0.3); const base = latFn; latFn = j => sg > 0 ? Math.max(base(j), hold) : Math.min(base(j), hold); }
    }
    return latFn;
  }

  // The hardest braking the road ahead asks for, and the room its stops need.
  function brakingAhead(race, car, v, leadIdx, paceAt, vt, kl, own, hurtK, vtP, vtT) {
    const b = car.brain, tr = race.track, i = car.loc.i;
    // (a damaged car brakes for the corner it can take now, not for the one it had before)
    const dmK = car.dm && !(tr.brk[leadIdx] || kl > 1 / 500) ? car.dm.paceK : 1;
    // (never by a speed asked for by the car next to us or ahead: that is a speed for now, not for the corners. A car easing
    // off by a twentieth behind another used to want every corner from 4 m ahead of it that much slower, which is a full
    // stop on the brakes, and the car behind it more so: whole fields piled up that way on the way to the first corner)
    // (nor by what the damage takes in the bend he is in: every place ahead has its own limit, see hurtV below)
    const scale = (P.folNow && vt === vtT ? vtP / hurtK : vt) / Math.max(1, own ? Math.min(b.prof[leadIdx], ownAt(own, tr.N, leadIdx)) : b.prof[leadIdx]) * dmK;
    const { slow } = F1.Car.kitOf(car.spec).plan;
    const horizon = v * v / (car.wetness > 0.02 ? slow * Math.min(1, (car.grip == null ? 0.972 : car.grip) / 0.972) : slow) + 15;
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

  // stuck detection
  function watchStuck(race, car, dt) {
    const b = car.brain, tr = race.track, i = car.loc.i;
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
    rhythm(race, car, dt);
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
    let vt = b.prof[leadIdx] * b.noise * gripAt(b, tr, leadIdx) * paceAt(leadIdx) * DRIVERS.pace;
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
    vt = wearAndFuel(race, car, leadIdx, vt, kl);
    vt = gripToday(race, car, leadIdx, vt, kl, vtA);
    b.kNow = vt / Math.max(1, b.prof[leadIdx]); // (this driver's share of the plan just now: what the car behind reckons with, see follow)
    if (tr.brk[leadIdx] || kl > 1 / 500) b.kCor = U.clamp(b.kNow / ownK / Math.sqrt(1 - (1 - car.dfMul) * P.dirtyK), 0.8, 1.02); // (and in the corners, off the line or on it: see weigh)
    // a local yellow: a car stopped, spun or crawling on the road ahead; lift through the zone
    if (b.yZone) vt *= b.yZone.dbl ? P.yellowDK : P.yellowZK;
    else if (b.yellow != null && b.yellow < 150) vt *= P.yellowK;
    const vtP = vt; // (this driver's own pace: what the road ahead is judged by. What other cars ask for from here on is about now)
    vt = stayBehind(race, car, v, vt);
    // (in behind a car it is level with: ease off until it is past)
    if (b.way === 1 && b.target && relS(tr, car, b.target) < car.spec.len + 1) vt = Math.min(vt, Math.max(b.target.speed - 1.5, P.giveMin * vtP));
    // running out of road on the exit: lift
    const kNow = tr.line.kap[i];
    // (past where the line itself goes: it may use the exit kerb on purpose)
    if (Math.abs(kNow) > 1 / 400 && Math.sign(car.loc.d) === -Math.sign(kNow) && Math.abs(car.loc.d) > Math.max(halfOf(tr, car.loc.d > 0 ? 1 : 0, i) - 0.4, Math.abs(tr.line.off[i]) + 0.35)) vt = Math.min(vt, v * 0.96);

    // follow / avoid: the nearest car ahead that sits in our lane (now or where we are heading)
    if (b.near) {
      vt = carAhead(race, car, v, leadIdx, vt, lap1);
      vt = whoseCorner(race, car, vt, vtP);
      vt = backOut(race, car, vt);
    }
    const vtT = vt;
    boxForWing(race, car);
    let latFn = laneToDrive(race, car, own);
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
    latFn = waitOnVerge(race, car, v, latFn);
    // look down the road for the hardest braking this approach needs (same modifiers
    // as the target speed: pace noise, line offset, damage, tyre condition)
    // (every P.horEvery steps: the answer moves slowly and this is the costliest part of driving)
    b.horN = (b.horN || 0) + 1;
    if (b.horN >= P.horEvery || b.aReq == null) {
      b.horN = 0;
      brakingAhead(race, car, v, leadIdx, paceAt, vt, kl, own, hurtK, vtP, vtT);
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
    watchStuck(race, car, dt);
  }

  // What the drivers work out once and share is worked out with the numbers of whoever asks first (what a lane costs through
  // the bends, how far a car needs to stop): a race starts without that of the race before it.
  function newRace(tr) {
    forgetLanes(tr);
    forgetStops();
  }

  F1.AI = {
    P, makeBrain, drive, newRace, forget, onContact, pitDrive, sense, relS, upcomingZone, wetPlan, pitOpen, edgeOf, pitLaneV, canJoinLane,
  };
})(typeof window !== 'undefined' ? window : globalThis);
