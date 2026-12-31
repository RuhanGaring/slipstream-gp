// What the car does with the pedals: brakes and engine as measured, the room a stop needs, and what damage leaves of it.
(function simModule(G) {
  'use strict';
  (G.F1simMods = G.F1simMods || []).push(simModule);
  const F1 = G.F1;
  const { Car } = F1;
  const { P } = F1.AITune;
  const { loadAt, lineBend, gripV } = F1.AIRoad;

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
  // The car on the road, for the rollouts: the engine (less drag in a tow) and the brakes as measured (js/ggv.js) over h
  // seconds, and where a driver goes for the brakes (control: the plan's own curve at the pedal's trigger, or the stop to a
  // little over the corner's speed at what the brakes really have, whichever comes first), once for each speed plan
  const brakesOf = (car, v) =>
    0.95 * (F1.GGV ? F1.GGV.brkZone(Car.paceKey(car.spec), v) : 18 + 0.0045 * v * v) * (car.wetness > 0.05 ? 0.7 : 1);
  const brakesAt = (car, v, prof, j) => { const u = loadAt(prof, j) * (v / Math.max(5, prof[j])) ** 2; return brakesOf(car, v) * Math.sqrt(Math.max(0.06, 1 - u ** 4)); }; // (the tyres shared with the corner)
  // how hard the pedal's marks take the car to stop at a speed: tuned for the 2026 car (the hybrid), measured for the others
  // (air: what the speed adds for the 2026 car, where the caller has it already)
  const stopsAt = (car, v, air = P.aCapV * v * v) => (Car.kitOf(car.spec).hybrid ? P.aCap0 + air : F1.GGV.brk(car.spec.car, v));
  const ENG = [9, 9, 9, 10.7, 11.3, 11.7, 11.4, 10, 9.5, 11.2, 10, 7, 5, 4.4, 2.4, 1.9, 1.5, 1.3, 0.9, 0, 0]; // (m/s^2 every 5 m/s, battery and all)
  const engineOf = car => (Car.kitOf(car.spec).hybrid ? ENG : F1.GGV.T[car.spec.car].acc);
  const pull = (v, cap, tow, h, aB, eng) => { if (v > cap) return Math.max(cap, v - h * aB); const f = Math.min(19.99, v / 5), i = Math.floor(f); return Math.min(cap, v + h * Math.min(12, eng[i] + (eng[i + 1] - eng[i]) * (f - i) + (1 - tow) * 0.0018 * v * v)); };
  const liftOf = car => Car.kitOf(car.spec).plan.lift;
  const lift = (v, L) => L[0] + L[1] * v * v;
  const towOf = (gap, dy) => 1 - 0.32 * Math.exp(-gap / 39 - dy * dy / 2.6);
  const envs = new WeakMap();
  function envOf(tr, car, prof) {
    let E = envs.get(prof); if (E) return E;
    const N = tr.N, h = tr.ds, C = new Float32Array(N); E = new Float32Array(N); let a = 99, c = 99;
    for (let p = 2 * N - 1; p >= 0; p--) {
      const j = p % N; a = Math.min(prof[j], Math.sqrt(a * a + 2 * h * 0.95 * P.brkOn * stopsAt(car, a)));
      c = Math.min(P.stopTol * prof[j], Math.sqrt(c * c + 2 * h * 0.97 * brakesOf(car, c))); E[j] = a; C[j] = c;
    }
    for (let j = 0; j < N; j++) E[j] = Math.min(E[j], C[(j + Math.round(P.stopLead * C[j] / h)) % N]);
    envs.set(prof, E); return E;
  }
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
    STOP.mu0 = mu; STOP.D = P.ggvStop && F1.GGV ? stopTable(STOP, Car.paceKey(sp)) : null;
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
      if (STOPD.size > 64) forgetStops();
      const B = STOPB.a; if (STOPB.of !== F1.GGV || STOPB.phys !== phys) { STOPB.of = F1.GGV; STOPB.phys = phys; for (let u = 1; u <= 101; u++) B[u] = F1.GGV.brk(phys, u - 0.5); }
      D = new Float64Array(102); const g = sc.A0 / (sc.mu0 * 9.81);
      for (let u = 1; u <= 101; u++) { const um = u - 0.5, a = Math.min(sc.A0 + sc.A1 * um * um, B[u] * g); D[u] = D[u - 1] + um / Math.max(1, a); }
      STOPD.set(key, D);
    }
    Q.a = a0; Q.b = a1; Q.phys = phys; Q.D = D;
    return D;
  }
  function forgetStops() {
    STOPD.clear();
    for (const q of STOPQ) q.a = NaN;
  }
  const dAt = (D, v) => { const f = Math.max(0, Math.min(100.999, v)), i = Math.floor(f); return D[i] + (D[i + 1] - D[i]) * (f - i); };
  function stopDist(sc, v, w) {
    if (sc.D) return (dAt(sc.D, v) - dAt(sc.D, w)) / sc.k;
    return Math.log((sc.A0 + sc.A1 * v * v) / (sc.A0 + sc.A1 * w * w)) / (2 * sc.k * sc.A1);
  }

  F1.AIPedals = { hurtV, brakesOf, brakesAt, stopsAt, engineOf, pull, liftOf, lift, towOf, envOf, tight, stopCap, stopDist, forgetStops };
})(typeof window !== 'undefined' ? window : globalThis);
