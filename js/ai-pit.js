// The pit lane: the way in, the lane's speeds, the box and the way out. It doubles as the player's pit autopilot.
(function simModule(G) {
  'use strict';
  (G.F1simMods = G.F1simMods || []).push(simModule);
  const F1 = G.F1;
  const U = F1.U;
  const Tracks = F1.Tracks;
  const { P } = F1.AITune;
  const { pitRun, relS, profAt } = F1.AIRoad;
  const { control } = F1.AIWheel;
  const { ownWay } = F1.AIOwn;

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

  F1.AIPit = { canJoinLane, pitW, pitTarget, pitLaneV, pitSoon, pitOpen, pitDrive };
})(typeof window !== 'undefined' ? window : globalThis);
