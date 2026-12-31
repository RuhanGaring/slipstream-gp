// Steering and pedals to a place on the road and a speed: control, and where it aims.
(function simModule(G) {
  'use strict';
  (G.F1simMods = G.F1simMods || []).push(simModule);
  const F1 = G.F1;
  const { stopsAt } = F1.AIPedals;
  const U = F1.U;
  const Tracks = F1.Tracks;
  const { P } = F1.AITune;
  const { pitRun, edgeOf, halfOf, outBy } = F1.AIRoad;

  const REJOIN = 0.15; // (sideways per metre ahead, rejoining from off the road: about 8 degrees)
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
    let aCap = (P.aCapG && F1.GGV ? P.aCapG * F1.GGV.brk(F1.Car.paceKey(car.spec), Math.max(0, u)) : stopsAt(car, u)) * Math.min(1, F1.Car.kitOf(car.spec).plan.mass / (car.spec.mass + car.fuel));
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

  F1.AIWheel = { aimAt, shallow, control };
})(typeof window !== 'undefined' ? window : globalThis);
