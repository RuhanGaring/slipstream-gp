// What a driver sees of the others: who is ahead, behind and beside him, how fast they close, who is a hazard or a threat,
// and following the car in front.
(function simModule(G) {
  'use strict';
  (G.F1simMods = G.F1simMods || []).push(simModule);
  const F1 = G.F1;
  const U = F1.U;
  const { P } = F1.AITune;
  const { relS } = F1.AIRoad;
  const { ownAt } = F1.AIOwn;

  // is car o letting car c by? (never assumed of a player who is driving)
  const yieldsTo = (race, o, c) => !!(o.brain && o.brain.yield === c && !(o.isPlayer && !race.autoPlayer && !o.brain.pit));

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

  F1.AILook = { yieldsTo, trails, closingOn, threatOf, sense, hazard, follow };
})(typeof window !== 'undefined' ? window : globalThis);
