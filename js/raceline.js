// Racing line and speed profile.
// The line is a minimum-curvature path found by relaxing lateral offsets inside the
// track width (wheels allowed onto the kerbs). The speed profile is the classic
// quasi-steady-state lap: corner speed from grip plus downforce, then forward
// (traction / power) and backward (braking) passes around the loop.
(function simModule(G) {
  'use strict';
  (G.F1simMods = G.F1simMods || []).push(simModule); // the learning workers rebuild the sim from these
  const F1 = G.F1;
  const U = F1.U;
  const Car = F1.Car;
  const SURF = F1.SURF;

  function computeLine(tr) {
    const N = tr.N;
    const hwA = tr.hwA; // car centre limit, hwA[i] - 0.55: outer wheels just onto the kerb
    const off = new Float64Array(N);
    const px = new Float64Array(N), py = new Float64Array(N);
    const strides = [24, 12, 6, 3, 2, 1];
    for (const h of strides) {
      const iters = h > 3 ? 120 : 220;
      for (let it = 0; it < iters; it++) {
        for (let i = 0; i < N; i++) { px[i] = tr.x[i] + tr.nx[i] * off[i]; py[i] = tr.y[i] + tr.ny[i] * off[i]; }
        for (let i = 0; i < N; i++) {
          const a = (i - h + N) % N, b = (i + h) % N;
          const mx = (px[a] + px[b]) / 2, my = (py[a] + py[b]) / 2;
          const o = (mx - tr.x[i]) * tr.nx[i] + (my - tr.y[i]) * tr.ny[i];
          off[i] = U.clamp(off[i] + (o - off[i]) * 0.9, 0.55 - hwA[i], hwA[i] - 0.55);
          px[i] = tr.x[i] + tr.nx[i] * off[i]; py[i] = tr.y[i] + tr.ny[i] * off[i];
        }
      }
    }
    // gentle smoothing so the line has no kinks where the clamp bites
    for (let pass = 0; pass < 3; pass++) {
      const o2 = new Float64Array(N);
      for (let i = 0; i < N; i++) o2[i] = (off[(i - 1 + N) % N] + 2 * off[i] + off[(i + 1) % N]) / 4;
      for (let i = 0; i < N; i++) off[i] = U.clamp(o2[i], 0.55 - hwA[i], hwA[i] - 0.55);
    }
    return lineFromOffsets(tr, off);
  }

  // Where the car centre may go on each side. Where there is a kerb the line may put two
  // wheels right over it, as F1 drivers do through chicanes and at apexes: the car centre
  // up to 0.45 m past the white line leaves the other two wheels inside it (the car is off
  // the track only with all four out), the outer pair still on the kerb. That much only in
  // slow corners and chicanes (the tightest radius within 40 m under 40 m); by a 90 m radius
  // it is back to the outer wheels on the kerb, since a faster car drifts over half a metre
  // wide of its line on the exit. (The radius, not a speed: it is known before any line is.)
  // Whether a kerb pays is the optimiser's call: kerbGrip() below charges for it.
  // Elsewhere all four wheels stay on the asphalt, as on a real lap: the kerbs are for the
  // corners only.
  // own: for a search of the game's own (js/learncore.js) on an imported track: inside its white lines and clear of its walls
  // as they really stand, wherever the map's line goes
  function lineLimits(tr, own) {
    const N = tr.N, L = new Float64Array(N), R = new Float64Array(N), M = !own && tr.mapLine && tr.mapLine.length ? tr.mapLine : null, WF = own && tr.mapLine ? facesOf(tr) : null;
    const over0 = Math.max(-0.05, Math.min(0.45, tr.kerbW - 1.15));
    const W = Math.max(1, Math.round(40 / tr.ds)), kmax = new Float64Array(N);
    for (let i = 0; i < N; i++) { let k = 0; for (let q = -W; q <= W; q++) k = Math.max(k, Math.abs(tr.kap[(i + q + N) % N])); kmax[i] = k; }
    // a kerb counts only where it runs under the whole car (2.5 m either way), so the line
    // does not hang a wheel off its end into the grass
    const C = Math.max(1, Math.round(2.5 / tr.ds));
    const under = (K, i) => { for (let q = -C; q <= C; q++) if (!K[(i + q + N) % N]) return false; return true; };
    for (let i = 0; i < N; i++) {
      const slow = U.clamp((90 - 1 / Math.max(1e-6, kmax[i])) / 50, 0, 1);
      const over = -0.05 + (over0 + 0.05) * slow;
      // (off the kerbs the wheels stay on the asphalt: next to grass or gravel the car centre
      // keeps 1.45 m in from the edge, so the whole outer tyre stays inside the painted white
      // line even running a little wide; next to paved run-off or a street wall 0.55 m)
      const soft = side => { const t = tr.runT && tr.runT[side] ? tr.runT[side][i] : SURF.GRASS; return t === SURF.GRASS || t === SURF.GRAVEL; };
      const wL = tr.edge ? tr.edge[0][i] : tr.hwA[i], wR = tr.edge ? tr.edge[1][i] : tr.hwA[i]; // (an imported track's own painted lines)
      L[i] = under(tr.kerbL0 || tr.kerbL, i) ? wL + over : wL - (soft(0) ? 1.45 : 0.55);
      R[i] = under(tr.kerbR0 || tr.kerbR, i) ? wR + over : wR - (soft(1) ? 1.45 : 0.55);
      // (and never so near a street's barrier that the car brushes it: half its width and a hand)
      if (tr.barr) { const g = tr.def && tr.def.imported ? 1.7 : 1.3; L[i] = Math.min(L[i], tr.barr[0][i] - g); R[i] = Math.min(R[i], tr.barr[1][i] - g); } // (an imported wall stands at its line, ours 0.4 m beyond)
      // (where a map's own racing line goes, its drivers go: the road's width here is a measured one, and pulling the line in
      // to it bent it round every waver of the road's edge, corners the AI then braked for at 290 km/h. Never so far over
      // the painted line that all four wheels would be past it)
      if (WF) { L[i] = Math.min(L[i], WF[0][i] - 1.5); R[i] = Math.min(R[i], WF[1][i] - 1.5); }
      if (M) { const f = i / 2, k = Math.floor(f) % M.length, o = M[k] + (M[(k + 1) % M.length] - M[k]) * (f - Math.floor(f)), e = tr.edge; if (o < -L[i]) L[i] = e ? Math.min(-o, e[0][i] + 0.6) : -o; else if (o > R[i]) R[i] = e ? Math.min(o, e[1][i] + 0.6) : o; }
    }
    return { L, R, clamp: (i, o) => (o < -L[i] ? -L[i] : o > R[i] ? R[i] : o) };
  }

  // Grip left with the car centre at offset o: the wheels on a kerb have less grip
  // (painted concrete, a tenth less) and the ridges unsettle the car, more so on the tall
  // kerbs of slow corners. The loss counts by the share of the load those wheels carry:
  // over an apex kerb they are the light inside pair, over an exit kerb the loaded outer
  // pair. kap is the line's curvature there (positive: a right-hander, inside on the right).
  // Used by the line optimiser so kerbs are only taken where they save time.
  const HALF_TRACK = 0.8;
  function kerbGrip(tr, i, o, kap) {
    const a = Math.abs(o), kb = o > 0 ? (tr.kerbR0 || tr.kerbR)[i] : (tr.kerbL0 || tr.kerbL)[i]; // (as built: the line's own costs)
    if (!kb) return 1;
    const hw = tr.edge ? tr.edge[o > 0 ? 1 : 0][i] : tr.hwA[i], fo = U.clamp((a + HALF_TRACK - hw) / 0.35, 0, 1), fi = U.clamp((a - HALF_TRACK - hw) / 0.35, 0, 1);
    const h = tr.kerbH ? tr.kerbH[i] / 0.022 : 1; // (0.35 to 1 of the tallest, 22 mm: the line keeps its old kerb costs)
    const inside = kap != null && Math.abs(kap) > 1 / 1500 && Math.sign(kap) === Math.sign(o);
    const share = kap == null || Math.abs(kap) <= 1 / 1500 ? 0.5 : inside ? 0.35 : 0.65;
    const loss = 0.1 + 0.06 * h;
    return 1 - loss * (share * fo + (1 - share) * fi);
  }

  // Corners of the circuit from centreline curvature: start, end, peak, direction,
  // turn angle, and the straight that follows (which decides how late to apex).
  function cornersOf(tr) {
    const N = tr.N, ds = tr.ds;
    const k = new Float64Array(N);
    for (let i = 0; i < N; i++) { let a = 0; for (let q = -5; q <= 5; q++) a += tr.kap[(i + q + N) % N]; k[i] = a / 11; }
    const TH = 1 / 450;
    let st = 0;
    while (Math.abs(k[st]) > TH && st < N - 1) st++;
    const out = [];
    let cur = null;
    for (let q = 0; q < N; q++) {
      const i = (st + q) % N;
      if (Math.abs(k[i]) <= TH) continue;
      const sg = Math.sign(k[i]);
      if (cur && cur.sg === sg && (q - cur.endQ) * ds < 30) cur.endQ = q;
      else { if (cur) out.push(cur); cur = { sg, startQ: q, endQ: q, peakQ: q, peakK: 0, angle: 0 }; }
      if (Math.abs(k[i]) > cur.peakK) { cur.peakK = Math.abs(k[i]); cur.peakQ = q; }
      cur.angle += k[i] * ds;
    }
    if (cur) out.push(cur);
    for (let n = 0; n < out.length; n++) {
      const c = out[n], nx = out[(n + 1) % out.length];
      let gap = nx.startQ - c.endQ;
      if (gap <= 0) gap += N;
      c.straightAfter = gap * ds;
      c.len = (c.endQ - c.startQ) * ds;
      c.start = (st + c.startQ) % N; c.end = (st + c.endQ) % N; c.peak = (st + c.peakQ) % N;
      c.q0 = c.startQ; c.q1 = c.endQ; c.st = st;
    }
    return out;
  }

  // A line built the way a driver lays out a corner: turn in from the outside, clip a
  // late apex on the inside kerb, let the car run out to the exit kerb. The apex moves
  // later the longer the straight that follows (exit speed is worth more there), and
  // linked corners (esses, chicanes, double apexes) drop the outside points between
  // them so the car runs apex to apex. tools/optline.js then refines it for lap time.
  function techniqueLine(tr) {
    const N = tr.N, ds = tr.ds, lim = lineLimits(tr);
    const cs = cornersOf(tr);
    const keys = []; // {q, off, kind, c}
    for (const c of cs) {
      const deg = Math.abs(c.angle) * 180 / Math.PI;
      if (deg < 12) continue; // a kink: flat and straight through
      const late = c.straightAfter > 450 ? 0.3 : c.straightAfter > 250 ? 0.2 : c.straightAfter > 120 ? 0.1 : 0.0;
      const f = Math.min(0.85, (deg > 120 ? 0.6 : 0.5) + late);
      const apexQ = Math.round(c.startQ + (c.endQ - c.startQ) * f);
      const entry = Math.min(120, 12 + c.len * 0.35 + deg * 0.25) / ds;
      const exit = Math.min(180, 20 + c.len * 0.5 + deg * 0.35 + late * 120) / ds;
      const iA = (c.st + apexQ) % N;
      keys.push({ q: c.startQ - entry, side: -c.sg, kind: 'in', c });
      keys.push({ q: apexQ, side: c.sg, kind: 'apex', c, i: iA });
      keys.push({ q: c.endQ + exit, side: -c.sg, kind: 'out', c });
    }
    keys.sort((a, b) => a.q - b.q);
    // linked corners: an outside point that falls inside the neighbouring corner's run is dropped
    const keep = keys.filter((k, n) => {
      if (k.kind === 'apex') return true;
      const prevA = keys.slice(0, n).reverse().find(x => x.kind === 'apex');
      const nextA = keys.slice(n + 1).find(x => x.kind === 'apex');
      if (k.kind === 'out' && nextA && nextA.c !== k.c && nextA.q - k.q < 25 / ds) return false;
      if (k.kind === 'in' && prevA && prevA.c !== k.c && k.q - prevA.q < 25 / ds) return false;
      // outside point overtaken by the next corner's turn-in
      if (k.kind === 'out') { const nIn = keys.slice(n + 1).find(x => x.kind === 'in' && x.c !== k.c); if (nIn && nIn.q < k.q) return false; }
      return true;
    });
    const st = cs.length ? cs[0].st : 0;
    const pts = keep.map(k => {
      const i = ((st + Math.round(k.q)) % N + N) % N;
      const o = k.side > 0 ? lim.R[i] : -lim.L[i];
      return { i, o };
    }).sort((a, b) => a.i - b.i);
    const off = new Float64Array(N);
    if (pts.length < 2) return computeLine(tr).off;
    for (let n = 0; n < pts.length; n++) {
      const a = pts[n], b = pts[(n + 1) % pts.length];
      let span = b.i - a.i; if (span <= 0) span += N;
      for (let q = 0; q <= span; q++) {
        const t = q / span, w = 0.5 - 0.5 * Math.cos(Math.PI * t);
        const i = (a.i + q) % N;
        off[i] = lim.clamp(i, a.o + (b.o - a.o) * w);
      }
    }
    for (let pass = 0; pass < 4; pass++) {
      const o2 = new Float64Array(N);
      for (let i = 0; i < N; i++) o2[i] = (off[(i - 2 + N) % N] + 2 * off[(i - 1 + N) % N] + 3 * off[i] + 2 * off[(i + 1) % N] + off[(i + 2) % N]) / 9;
      for (let i = 0; i < N; i++) off[i] = lim.clamp(i, o2[i]);
    }
    return off;
  }

  // The driver's reference points for each corner on a given line and speed plan:
  // where braking starts, where the car turns in, where it clips the apex (closest to
  // the inside edge) and where it runs out to the exit (closest to the outside edge).
  // The guide drawn for the speed the car really has (2026-12-14). The plan's own approach speed comes from an
  // acceleration model that runs past the real car (350 km/h at the end of Kestrel's main straight, where the car
  // makes about 305, the power unit clipping), so a bar fixed where the plan starts braking stood up to 50 m
  // early. brakeDist: metres to slow from v to vt as the car really brakes in a braking zone (js/ggv.js
  // brkZone; the AI's table where there is none).
  function brakeDist(phys, v, vt) {
    if (!(v > vt)) return 0;
    const G2 = F1.GGV, f = G2 && (G2.brkZone || G2.brk);
    let d = 0;
    for (let k = 0; k < 8; k++) { const a = v - (v - vt) * k / 8, b = v - (v - vt) * (k + 1) / 8, m = (a + b) / 2, acc = f ? f(phys, m) : 38; d += (a * a - b * b) / (2 * Math.max(5, acc)); }
    return d;
  }
  // The red bar for corner mark m, as a place along the lap in samples, with its fraction (-1: none). It stands where the
  // braking curve ahead meets the speed the car will have by then: its speed now and what the throttle still adds on
  // the way, worked out metre by metre, so that at full throttle the bar hardly moves. What does change (a lift, a tow)
  // moves it smoothly: the throttle counts as its mean over a moment and the bar runs on a critically damped spring.
  // While the car brakes the bar stays where it is, and once reached it is done with. now: s, any clock that runs on.
  const BAR = { throttle: 0.4, spring: 9, gap: 0.3, again: 25 }; // s; 1/s; s without a call after which it starts anew; m ahead at which a bar already passed is worth showing again
  function barAt(tr, prof, m, car, here, share) { // samples from m.brake
    const N = tr.N, ds = tr.ds, span = ((m.minI - m.brake) % N + N) % N, G2 = F1.GGV, phys = car.spec && Car.paceKey(car.spec);
    const acc = share > 0.02 && G2 && G2.acc ? G2.acc : null, v0 = car.speed;
    let w = v0 * v0, x = 0, last = 0; // (w: the car's speed squared, x samples ahead of it)
    const to = here > 0 ? here : 0; // (up to the braking point nothing can meet; from a place behind the car nothing is asked)
    if (acc) for (; x < -here; x += 4) w += 8 * ds * share * Math.max(0, acc(phys, Math.sqrt(w)));
    for (let q = Math.floor(to); q <= span; q++) {
      const v = prof[(m.brake + q) % N], f = v * v - w;
      if (f <= 0) return q === Math.floor(to) || last <= 0 ? Math.max(to, q) : q - 1 + last / (last - f);
      last = f; if (acc) w += 2 * ds * share * Math.max(0, acc(phys, Math.sqrt(w)));
    }
    return span;
  }
  function liveBar(tr, prof, m, car, now) {
    if (m.brake < 0) return -1;
    const N = tr.N, ds = tr.ds, pedal = car.ctl || {}, th = U.clamp(pedal.throttle || 0, 0, 1);
    const here = (((car.loc.s / ds - m.brake) % N) + N * 1.5) % N - N / 2; // the car, in samples from m.brake
    let g = m.bar; const dt = g ? now - g.t : -1;
    if (!g || g.car !== car || !(dt >= 0 && dt < BAR.gap) || Math.abs(here - g.here) * ds > 5 + 150 * dt) {
      g = m.bar = { car, t: now, here, share: th, q: 0, v: 0, done: false }; g.q = barAt(tr, prof, m, car, here, th); g.done = g.q <= here;
    } else {
      g.t = now; g.here = here; g.share += (th - g.share) * (1 - Math.exp(-dt / BAR.throttle));
      if (!(pedal.brake > 0.1)) {
        const to = barAt(tr, prof, m, car, here, g.share);
        if (!g.done) { const k = BAR.spring, e = Math.exp(-k * dt), d = g.q - to, c = g.v + k * d; g.q = to + (d + c * dt) * e; g.v = (g.v - k * c * dt) * e; }
        else if (th > 0.5 && (to - here) * ds > BAR.again) { g.q = to; g.v = 0; g.done = false; }
      } else g.v = 0;
      if (g.q <= here) g.done = true;
    }
    return (((m.brake + g.q) % N) + N) % N;
  }
  // a place on the racing line between two samples: [x, y, its offset from the middle, heading]
  function linePoint(tr, f, out) {
    const N = tr.N, i = Math.floor(f) % N, j = (i + 1) % N, t = f - Math.floor(f), a = tr.line.off[i], b = tr.line.off[j];
    out[0] = U.lerp(tr.x[i] + tr.nx[i] * a, tr.x[j] + tr.nx[j] * b, t); out[1] = U.lerp(tr.y[i] + tr.ny[i] * a, tr.y[j] + tr.ny[j] * b, t);
    out[2] = U.lerp(a, b, t); out[3] = Math.atan2(U.lerp(tr.ty[i], tr.ty[j], t), U.lerp(tr.tx[i], tr.tx[j], t));
    return out;
  }
  function cornerMarks(tr, line, prof) {
    const N = tr.N, ds = tr.ds, out = [];
    for (const c of cornersOf(tr)) {
      const deg = Math.abs(c.angle) * 180 / Math.PI;
      if (deg < 12) continue;
      const sg = c.sg, w = i => (i % N + N) % N;
      // apex: deepest point toward the inside around the corner
      let apex = c.peak, best = -1e9;
      for (let q = -Math.round(c.len / ds) - 10; q <= Math.round(c.len / ds) + 10; q++) {
        const i = w(c.peak + q), v = line.off[i] * sg;
        if (v > best + 0.02) { best = v; apex = i; }
      }
      // turn-in: last point before the apex still out toward the outside edge
      // turn-in / track-out: the point nearest the apex where the car is (within 0.4 m)
      // as far out as it gets on that side of the corner
      const edge = (dir, range) => {
        let ext = 1e9;
        for (let q = 1; q < Math.round(range / ds); q++) ext = Math.min(ext, line.off[w(apex + dir * q)] * sg);
        for (let q = 1; q < Math.round(range / ds); q++) { const i = w(apex + dir * q); if (line.off[i] * sg <= ext + 0.4) return i; }
        return apex;
      };
      const turnIn = edge(-1, 160), exit = edge(1, 220);
      // braking point: where the speed plan starts falling toward this corner
      let minV = 1e9, minI = apex;
      for (let q = -Math.round(60 / ds); q <= Math.round(30 / ds); q++) { const i = w(apex + q); if (prof[i] < minV) { minV = prof[i]; minI = i; } }
      // walk back up the braking curve to its top (small ripples in the plan are ignored)
      let brake = -1, top = minV, topI = minI;
      for (let q = 1; q < Math.round(450 / ds); q++) {
        const i = w(minI - q), v = prof[i];
        if (v > top + 0.01) { top = v; topI = i; }
        else if (v < top - 2) break; // past the top: that is the previous corner
      }
      if (top - minV > 6) brake = topI;
      const prev = out[out.length - 1];
      if (prev && Math.abs(prev.apex - apex) < 12) continue; // one corner seen twice
      out.push({ brake, turnIn, apex, exit, side: sg, minV, minI, deg });
    }
    out.sort((a, b) => a.apex - b.apex);
    // a braking point belongs to the first corner it feeds, and comes before its turn-in
    const fwdI = (a, b) => ((b - a) % N + N) % N;
    const used = new Set();
    for (const m of out) {
      if (m.brake < 0) continue;
      if (fwdI(m.brake, m.turnIn) > fwdI(m.brake, m.apex) || used.has(m.brake)) { m.brake = -1; continue; }
      used.add(m.brake);
    }
    // the bar goes where the fastest driver was measured going for the pedal (tools/brakemarks.js),
    // which is later than where the plan starts to fall: the speed comes off slowly at first
    const on = G.F1.Limits && G.F1.Limits[tr.id] && G.F1.Limits[tr.id].simOn;
    if (on) for (const m of out) {
      if (m.brake < 0) continue;
      let best = -1, bd = 1e9;
      for (const s of on) { const d = fwdI(m.brake, Math.round(s / ds) % N) * ds; if (d < 130 && d < bd) { bd = d; best = Math.round(s / ds) % N; } }
      if (best >= 0 && fwdI(best, m.apex) < fwdI(m.brake, m.apex)) m.brake = best;
    }
    return out;
  }

  // Minimum-curvature line, solved as a box-constrained quadratic program (the method of TUM's
  // global race trajectory optimisation, Heilmeier et al. 2019, written afresh here). Each point
  // of the line is the centreline point moved along its normal by an offset; the bend of the line at
  // a point is its second difference, which is linear in the offsets, so the sum of squared bends is
  // a quadratic in them and has one minimum inside the track's limits (lineLimits). Solved by
  // projected Gauss-Seidel: each offset in turn set to its own exact minimum and clamped, on a coarse
  // grid first (the long sweeps of a lap settle slowly on the fine one) and then on every sample.
  // The second difference stands in for curvature where the samples are evenly spaced, as they are
  // here; TUM re-linearises a few times to correct the rest, which the iterate option repeats.
  function minCurvature(tr, opt = {}) {
    const N = tr.N, lim = opt.lim || lineLimits(tr);
    const off = new Float64Array(N);
    if (opt.from) off.set(opt.from);
    const solve = (h, sweeps) => {
      const n = Math.floor(N / h), idx = i => ((i % n) + n) % n * h;
      // centreline second differences and normals at this spacing
      const cx = new Float64Array(n), cy = new Float64Array(n), nx = new Float64Array(n), ny = new Float64Array(n), o = new Float64Array(n), lo = new Float64Array(n), hi = new Float64Array(n);
      for (let j = 0; j < n; j++) {
        const i = idx(j), a = idx(j - 1), b = idx(j + 1);
        cx[j] = tr.x[a] - 2 * tr.x[i] + tr.x[b]; cy[j] = tr.y[a] - 2 * tr.y[i] + tr.y[b];
        nx[j] = tr.nx[i]; ny[j] = tr.ny[i]; o[j] = off[i]; lo[j] = -lim.L[i]; hi[j] = lim.R[i];
      }
      // the bend at j: r_j = c_j + n_{j-1} o_{j-1} - 2 n_j o_j + n_{j+1} o_{j+1}
      const rx = new Float64Array(n), ry = new Float64Array(n);
      for (let j = 0; j < n; j++) {
        const a = (j - 1 + n) % n, b = (j + 1) % n;
        rx[j] = cx[j] + nx[a] * o[a] - 2 * nx[j] * o[j] + nx[b] * o[b];
        ry[j] = cy[j] + ny[a] * o[a] - 2 * ny[j] * o[j] + ny[b] * o[b];
      }
      for (let s = 0; s < sweeps; s++) {
        for (let j = 0; j < n; j++) {
          // o_j appears in bends j-1 (coef n_j), j (-2 n_j), j+1 (n_j)
          const a = (j - 1 + n) % n, b = (j + 1) % n;
          const g = nx[j] * (rx[a] - 2 * rx[j] + rx[b]) + ny[j] * (ry[a] - 2 * ry[j] + ry[b]);
          let v = o[j] - g / 6, d;
          v = v < lo[j] ? lo[j] : v > hi[j] ? hi[j] : v;
          d = v - o[j];
          if (d !== 0) {
            o[j] = v;
            rx[a] += nx[j] * d; ry[a] += ny[j] * d; rx[j] -= 2 * nx[j] * d; ry[j] -= 2 * ny[j] * d; rx[b] += nx[j] * d; ry[b] += ny[j] * d;
          }
        }
      }
      // back to every sample, linear between grid points
      for (let j = 0; j < n; j++) {
        const i0 = j * h, i1 = j + 1 < n ? (j + 1) * h : N, o1 = o[(j + 1) % n];
        for (let i = i0; i < i1; i++) { const t = (i - i0) / (i1 - i0); off[i] = Math.max(-lim.L[i], Math.min(lim.R[i], o[j] + (o1 - o[j]) * t)); }
      }
    };
    for (const [h, sw] of opt.grids || [[16, 4000], [8, 3000], [4, 3000], [2, 3000], [1, 3000]]) if (N / h >= 8) solve(h, sw);
    return lineFromOffsets(tr, off);
  }

  // Geometry of a line given its lateral offsets: points, segment lengths, curvature.
  function lineFromOffsets(tr, off) {
    const N = tr.N;
    const px = new Float64Array(N), py = new Float64Array(N);
    for (let i = 0; i < N; i++) { px[i] = tr.x[i] + tr.nx[i] * off[i]; py[i] = tr.y[i] + tr.ny[i] * off[i]; }
    const dsl = new Float64Array(N), kap = new Float64Array(N);
    for (let i = 0; i < N; i++) {
      const b = (i + 1) % N;
      dsl[i] = Math.hypot(px[b] - px[i], py[b] - py[i]);
    }
    for (let i = 0; i < N; i++) {
      const a = (i - 2 + N) % N, b = (i + 2) % N;
      const h1 = Math.atan2(py[i] - py[a], px[i] - px[a]);
      const h2 = Math.atan2(py[b] - py[i], px[b] - px[i]);
      const l = Math.hypot(px[i] - px[a], py[i] - py[a]) + Math.hypot(px[b] - px[i], py[b] - py[i]);
      kap[i] = U.wrapAngle(h2 - h1) / (l / 2);
    }
    return { off, px, py, dsl, kap };
  }

  // Straight-line acceleration capability (m/s^2) as a function of speed, from the
  // same engine, gearing and traction numbers the physics uses.
  function accelTable(spec, mu, vmax = 110) {
    const tab = [], { launch } = Car.kitOf(spec).plan;
    const m = spec.mass + 20;
    for (let v = 0; v <= vmax; v += 1) {
      let best = 0;
      for (let g = 1; g <= spec.gears.length; g++) {
        const rpm = Math.max(v / spec.R * spec.gears[g - 1] * 60 / (2 * Math.PI), g === 1 ? launch : 0);
        if (rpm > (spec.rpmShift ? spec.rpmShift + 350 : spec.rpmLimit)) continue; // (where the gearbox changes up, not the cut)
        const P = spec.power * Car.powerFrac(rpm, spec);
        const F = P / (rpm * 2 * Math.PI / 60) * spec.gears[g - 1] * 0.92 / spec.R;
        best = Math.max(best, F);
      }
      const q = 0.5 * Car.RHO * v * v;
      const down = spec.ClA * q;
      // (cgFront is the front axle's share of the weight: the rear carries the rest)
      const rearLoad = m * Car.GRAV * (1 - spec.cgFront) +down * (1 - spec.aeroBal) + m * 0.4 * Car.GRAV * spec.cgH / spec.wb;
      best = Math.min(best, rearLoad * mu * 0.95);
      const drag = spec.CdA * q;
      tab.push((best - drag - 0.012 * m * Car.GRAV) / m);
    }
    return tab;
  }

  // How much of the modelled acceleration the car really finds flat out, by speed (every
  // 4 m/s from 0): measured from the AI's own laps by tools/accelcal.js. The model above has
  // no shift losses, deployment limits or tyre slip, and at 300 km/h finds about four times
  // the push the car has. Used when timing a lap to compare lines (opt.real), so the search
  // values a fast exit for what it is really worth; the AI's own speed targets keep the plain
  // model, so it never lifts on a straight where the car (with a tow, DRS) could go faster.
  const ACC_CAL = [0.68, 0.68, 0.68, 0.679, 0.71, 0.699, 0.684, 0.672, 0.646, 0.624, 0.655, 0.727, 0.706, 0.72, 0.66, 0.67, 0.631, 0.532, 0.43, 0.367, 0.317, 0.242, 0.187, 0.1, 0, 0, 0]; // (tools/accelcal.js on the 2026-12-13 physics; the top bins kept from before, too few samples)
  const accCal = v => { const f = U.clamp((v - 2) / 4, 0, ACC_CAL.length - 1), k = Math.floor(f), t = f - k; return ACC_CAL[k] + ((ACC_CAL[k + 1] == null ? ACC_CAL[k] : ACC_CAL[k + 1]) - ACC_CAL[k]) * t; };

  // Speed profile along the racing line. pace scales the grip used (0.85..1.0).
  // Grip model fitted to the physics on a skidpad (tools/calib.js): load
  // sensitivity makes downforce worth less than its raw newtons.
  const MU_G = 0.873, MU_A = 0.788; // fitted to tools/calib.js on the current physics
  // How bent the road is, as a car feels it. Curvature read at a single point takes a short wiggle
  // in the road data for a hairpin, and the plan brakes for a chicane a car can take flat; averaged
  // along the road, a real hairpin blurs into something easier than it is. What tells them
  // apart is how far the bend turns the car: each bend of the line is measured from where it starts
  // to where it ends. One that turns the car a little is a wiggle and takes the average. One
  // that truly turns it (WIGGLE to CORNER degrees between the two) keeps its real tightness.
  // A hand-made circuit keeps point curvature until its plan has been coached on this reading
  // (js/limits.js: felt).
  function feltKap(tr, line, opt) {
    const L = G.F1.Limits && G.F1.Limits[tr.id], W = opt.reach != null ? opt.reach : L && L.simB && !L.felt ? 0 : F1.Raceline.REACH;
    if (!W) return line.kap;
    const key = 'felt' + W;
    if (line[key]) return line[key];
    const N = tr.N, avg = new Float64Array(N), near = new Float64Array(N), real = new Float64Array(N), K = line.kap, ds = tr.ds;
    for (let i = 0; i < N; i++) {
      let s = 0; for (let q = -W; q <= W; q++) s += K[(i + q + N) % N]; avg[i] = s / (2 * W + 1);
      s = 0; for (let q = -2; q <= 2; q++) s += K[(i + q + N) % N]; near[i] = s / 5;
    }
    // bends: runs of the same sign, from a sample that is on neither
    const R = F1.Raceline, sg = i => (Math.abs(near[i]) > 1 / 400 ? Math.sign(near[i]) : 0);
    let st = 0; while (st < N - 1 && sg(st)) st++;
    for (let q = 0; q < N;) {
      const s0 = sg((st + q) % N);
      if (!s0) { q++; continue; }
      let e = q, turn = 0;
      while (e < N && sg((st + e) % N) === s0) { turn += K[(st + e) % N] * ds; e++; }
      const deg = Math.abs(turn) * 57.3, t = Math.max(0, Math.min(1, (deg - R.WIGGLE) / (R.CORNER - R.WIGGLE))), m = t * t * (3 - 2 * t);
      if (m > 0) for (let p = q - W; p < e + W; p++) { const i = (st + p + N * 2) % N, edge = p < q ? (p - q + W) / W : p >= e ? (e + W - 1 - p) / W : 1; real[i] = Math.max(real[i], m * edge); }
      q = e;
    }
    const k = new Float64Array(N);
    for (let i = 0; i < N; i++) k[i] = avg[i] + (near[i] - avg[i]) * real[i];
    return (line[key] = k);
  }
  function speedProfile(tr, line0, spec, opt = {}) {
    const N = tr.N, line = { kap: feltKap(tr, line0, opt), dsl: line0.dsl };
    const pace = opt.pace || 0.96;
    const mu = spec.mu * MU_G * pace;
    // per-sample grip the AI has learned it can actually use (tools/learn.js)
    const g = opt.grip;
    const muAt = i => (g ? mu * g[i] : mu);
    // (the grip it brakes on, where that differs from what it corners on)
    const muB = spec.mu * MU_G * (opt.brakePace || pace), gB = opt.gripB || g, muBrk = i => (gB ? muB * gB[i] : muB);
    const m = spec.mass + 20;
    const kA = 0.5 * Car.RHO * spec.ClA / m * (MU_A / MU_G) * Car.kitOf(spec).plan.load, paceKey = Car.paceKey(spec);
    const acc = accelTable(spec, mu);
    const vtop = 105;
    const v = new Float64Array(N);
    // the road in 3D: crests take load off the tyres (v^2 times the vertical curvature),
    // compressions add it, banking into a corner helps, and grades help or hurt
    const ddz = i => (tr.ddz ? U.clamp(tr.ddz[i], -0.004, 0.004) : 0);
    const grade = i => (tr.dz ? tr.dz[i] : 0);
    const bankHelp = i => (tr.bank ? -tr.bank[i] * Math.sign(line.kap[i]) : 0);
    const gN = (i, vv) => Math.max(0.35 * Car.GRAV, Car.GRAV + vv * vv * ddz(i));
    for (let i = 0; i < N; i++) {
      const k = Math.abs(line.kap[i]);
      const mi = muAt(i);
      const den = k - mi * kA - mi * ddz(i);
      v[i] = den <= 1e-6 ? vtop : Math.min(vtop, Math.sqrt(Car.GRAV * (mi + bankHelp(i)) / den));
    }
    const brakeEff = opt.brake || 0.92;
    const ggvOn = F1.GGV && (opt.ggv != null ? opt.ggv : !(F1.AI && F1.AI.P && F1.AI.P.ggvPlan === 0));
    for (let loop = 0; loop < 3; loop++) {
      // forward: acceleration
      for (let k = 0; k < N; k++) {
        const i = k, j = (k + 1) % N;
        const vi = v[i];
        const aGrip = muAt(i) * (gN(i, vi) + kA * vi * vi);
        const aLat = vi * vi * Math.abs(line.kap[i]);
        const left = Math.sqrt(Math.max(0, aGrip * aGrip - aLat * aLat));
        const a0 = acc[Math.min(acc.length - 1, Math.round(vi))];
        const aP = (opt.real ? Math.max(0, a0) * accCal(vi) : a0) - Car.GRAV * grade(i);
        const a = Math.max(opt.real ? 0 : 0.5, Math.min(aP, left));
        const vn = Math.sqrt(Math.max(0, vi * vi + 2 * a * line.dsl[i]));
        if (vn < v[j]) v[j] = vn;
      }
      // backward: braking
      for (let k = N - 1; k >= 0; k--) {
        const i = k, j = (k + 1) % N;
        const vj = v[j];
        const aGrip = muBrk(j) * (gN(j, vj) + kA * vj * vj);
        const aLat = vj * vj * Math.abs(line.kap[j]);
        const left = Math.sqrt(Math.max(0, aGrip * aGrip - aLat * aLat));
        const drag = 0.5 * Car.RHO * spec.CdA * vj * vj / m;
        let a = Math.max(2, left * brakeEff + drag + Car.GRAV * grade(j));
        // never harder than the car really stops at this speed (js/ggv.js, measured: the grip formula
        // above counts all the downforce, but the fixed brake balance runs one axle out of grip first,
        // 36 m/s^2 at 250 km/h against the 53 it promised), scaled by the share of the grip the plan
        // brakes on here and by what the cornering leaves
        if (opt.zone && F1.GGV && F1.GGV.brkZone && aGrip > 0) {
          // the player's guide (js/game.js guideProfile): the braking the car really makes in a braking zone
          // (js/ggv.js brkZone, measured), less what the bend takes. The formula above runs about 15 per cent
          // under it below 200 km/h and far over it above, and the AI's table (brk) was read before the
          // downforce loads the tyres
          a = Math.max(2, F1.GGV.brkZone(paceKey, vj) * (left / aGrip) + Car.GRAV * grade(j));
        } else if (ggvOn && aGrip > 0) a = Math.min(a, Math.max(2, F1.GGV.brk(paceKey, vj) * (left / aGrip) * Math.min(1, muBrk(j) / (spec.mu * MU_G)) + Car.GRAV * grade(j)));
        const vn = Math.sqrt(vj * vj + 2 * a * line.dsl[i]);
        if (vn < v[i]) v[i] = vn;
      }
    }
    // how close the plan runs to its cornering grip at each point, 1 at the limit (the AI reads
    // it to tell a corner on the limit from a kink taken flat; the plan itself does not use it)
    const load = new Float32Array(N);
    for (let i = 0; i < N; i++) { const aG = muAt(i) * (gN(i, v[i]) + kA * v[i] * v[i]); load[i] = aG > 0 ? v[i] * v[i] * Math.abs(line.kap[i]) / aG : 0; }
    v.load = load;
    // (and what it reckons with, for a car on another path than the line: js/ai.js ownWay)
    v.kA = kA; v.mu = mu; v.muAt = g || null;
    return v;
  }

  // One press of the pedal for one braking zone (the player's guide, 2026-12-25). On the way down to a bend the plan
  // stands still or rises a little wherever the road straightens for a moment, and falls again just after: the line went
  // red, clear and red again within 2 to 30 m, on 23 of the 26 circuits, and asked for the brakes twice. A driver keeps
  // some pressure on there. So the speed goes on falling through such a gap, gently, until it meets the plan again; that
  // costs up to a few hundredths. A longer gap, or one that gains more speed, is a piece of road of its own and stays.
  // Never slower in the bend itself: where the plan ahead falls gently, so does this.
  const GAP = { len: 30, rise: 3, dec: 8, min: 2, rest: 1 }; // m; m/s; m/s2 through the gap, most (about a fifth of full braking) and least; m/s still to lose after it
  function onePress(tr, prof) {
    const N = tr.N, dsl = tr.line.dsl, w = i => ((i % N) + N) % N, falls = i => prof[w(i + 1)] < prof[w(i)] - 0.05;
    let st = 0; while (st < N && falls(st)) st++;
    for (let pass = 0, n = 1; n && pass < 4; pass++) { // (a gap closed can leave the next one in reach)
      n = 0;
      for (let q = 1; q <= N; q++) {
        const a = st + q; if (falls(a) || !falls(a - 1)) continue; // (a: the braking has just ended)
        let b = a, m = 0; while (!falls(b) && m <= GAP.len) { m += dsl[w(b)]; b++; }
        if (m > GAP.len || prof[w(b)] - prof[w(a)] > GAP.rise) continue;
        const v0 = prof[w(a)]; let e = b, d = 0; // d: the steepest even slowing from here that still meets the plan before its low point
        for (; falls(e) && e < b + N; e++) { m += dsl[w(e)]; const v1 = prof[w(e + 1)]; d = Math.max(d, (v0 * v0 - v1 * v1) / (2 * m)); }
        if (v0 - prof[w(e)] < GAP.rest || d < GAP.min) continue;
        d = Math.min(d, GAP.dec); let v = v0;
        for (let i = a; i < e; i++) { v = Math.sqrt(Math.max(1, v * v - 2 * d * dsl[w(i)])); if (prof[w(i + 1)] <= v + 1e-6) break; prof[w(i + 1)] = v; }
        n++;
      }
    }
    return prof;
  }

  // Braking zones (for distance boards and the racing-line colouring).
  // The most energy a car may recover in a lap on this circuit (J), by session, and the other per-circuit energy
  // figures the power unit reads (FIA 2026 F1 Regulations, C5.2.10 and C5.12.6; the FIA's Race Director gives them to
  // the teams before each event in its Power Unit Information, B7.2.1 b).
  //  - The rule is 8.5 MJ a lap (PU Technical Regulations issue 6, 5.4.10, down from the 9 of earlier drafts), which the
  //    FIA may lower where a lap cannot harvest that much, plus 0.5 MJ on a race lap with Overtake. Since the Miami 2026
  //    changes it may set it under 7 MJ at up to twelve events, and qualifying's usual figure fell from 8 to 7 MJ (FIA,
  //    20 April 2026). The 2026 events' documents run from Monaco (8.5 race, 9.0 qualifying and practice: Document 4,
  //    3 June 2026) through the Red Bull Ring (8.0 race, 6.0 qualifying, 8.5 practice: Document 5, 25 June 2026) to the
  //    low-braking Monza class (7 in the race, qualifying near the 4 MJ floor), as LibreCorsa's f1-energy-circuits
  //    quotes them.
  //  - Here the class comes from how the lap is driven, on the model line: the share of it at full power (the speed
  //    rising, or within a tenth of the lap's top) and the time spent braking. (The earlier figures, 5 MJ at Monza and
  //    6 in Austria, were early or qualifying-style figures; Austria's race figure is 8.0.)
  //  - plLong: over 3.5 km of the lap power limited, where the power-limited cut may fall only 50 kW per second
  //    (C5.12.6 a; 5.14.8 a in issue 6). The FIA's power-limited distance runs some 16 per cent under the model's
  //    full-power distance (LibreCorsa's comparison of the two at Monaco and the Red Bull Ring).
  function energyRulesOf(tr, prof, zones) {
    const N = tr.N, ds = tr.ds; let top = 0;
    for (let i = 0; i < N; i++) top = Math.max(top, prof[i]);
    let flatM = 0, brakingS = 0;
    for (let i = 0; i < N; i++) {
      const dv = prof[(i + 1) % N] - prof[i];
      if (dv > 0.002 || (Math.abs(dv) <= 0.002 && prof[i] > 0.9 * top)) flatM += ds;
      if (dv < -0.05) brakingS += ds / Math.max(1, prof[i]);
    }
    const flatShare = flatM / (N * ds);
    let r;
    if (flatShare < 0.58) r = [8.5, 9.0, 9.0]; // Monaco, Hungary, Singapore class
    else if (flatShare < 0.7) r = [8.5, 7.0, 9.0]; // Suzuka, Barcelona class (qualifying at the post-Miami 7)
    else if (flatShare < 0.8) r = [8.0, 6.0, 8.5]; // the Red Bull Ring class
    else if (brakingS < 16) r = [7.0, 4.5, 7.5]; // Monza class: little braking to recover from
    else r = [8.0, 6.0, 8.5]; // long straights into heavy stops (Las Vegas)
    return { race: r[0] * 1e6, quali: r[1] * 1e6, practice: r[2] * 1e6, flatShare, brakingS, plLong: 0.84 * flatM > 3500 ? 1 : 0 };
  }
  // (kept for the tools: the race figure)
  function harvestCapOf(tr, prof, zones) { return energyRulesOf(tr, prof, zones).race; }
  // Per sample, for the power unit's energy management: the distance to the next braking zone (m; what a joule
  // deployed here is worth depends on how long the speed it adds lasts) and the energy the braking zones still to
  // come this lap will recover (J at the battery: the MGU-K's 350 kW over the time spent slowing in each, at some 4 g,
  // the same estimate the allowance used to come from), which clipping and part-throttle charging leave room for.
  function energyMaps(tr, zones) {
    const N = tr.N, ds = tr.ds, L = N * ds, next = new Float32Array(N), rem = new Float32Array(N);
    if (!zones.length) { next.fill(1e6); return { next, rem }; }
    const starts = zones.map(z => z.s0).sort((a, b) => a - b);
    for (let i = 0; i < N; i++) {
      const s = i * ds; let d = 1e9;
      for (const z of starts) { const dd = (z - s + L) % L; if (dd < d) d = dd; }
      next[i] = d;
      let e = 0;
      for (const z of zones) if (z.s0 >= s) e += 350e3 * (z.vIn - z.vOut) / 40;
      rem[i] = e;
    }
    return { next, rem };
  }

  // How far this circuit moves the tyres' temperature window, the way Pirelli picks softer or harder
  // compounds for it (degrees, in steps of 5, about one compound). The tyres' bulk settles with the
  // lap's average speed on the model line (measured with E:/f1/env/stint.js over Mont-Aurele, Lucerne,
  // Kestrel and Varenna, both axles, with brake heat reaching the tyres: 71.8 + 0.482 x average m/s,
  // 88 to 120 C); the choice takes four fifths of the gap to the medium's own window, so a circuit can
  // still run its tyres a little off.
  function tyreShiftOf(tr) {
    if (!tr.refLap || !tr.L) return 0;
    const bulk = 71.8 + 0.482 * tr.L / tr.refLap;
    return U.clamp(Math.round(0.8 * (bulk - 104) / 5) * 5, -20, 15) + 0; // (+ 0: no minus zero)
  }

  function brakingZones(tr, prof) {
    const N = tr.N, out = [];
    const brk = new Uint8Array(N);
    for (let i = 0; i < N; i++) if (prof[(i + 1) % N] < prof[i] - 0.05) brk[i] = 1;
    // find runs
    let start = 0;
    while (brk[start] && start < N) start++;
    for (let k = 0; k < N; k++) {
      const i = (start + k) % N;
      if (brk[i] && !brk[(i - 1 + N) % N]) {
        let j = i, n = 0;
        while (brk[j] && n < N) { j = (j + 1) % N; n++; }
        const dv = prof[i] - prof[j];
        if (dv > 12) out.push({ s0: i * tr.ds, s1: j * tr.ds, vIn: prof[i], vOut: prof[j], len: n * tr.ds });
      }
    }
    return { zones: out, brk };
  }

  // Lap time of a line under the quasi-steady model (used by tools/optline.js).
  function lapTime(tr, line, spec, opt) {
    const v = speedProfile(tr, line, spec, opt);
    let t = 0;
    for (let i = 0; i < tr.N; i++) t += line.dsl[i] / Math.max(3, v[i]);
    return t;
  }

  // Final pass over an optimised line. The lap-time model treats any curve gentler than
  // ~200 m radius as free (downforce outgrows the cornering load) and has no yaw inertia,
  // so a random-bump optimiser leaves ripples on the straights and sudden flicks across
  // the track that a real car would never drive (and the guide line shows them). This
  // keeps the line's shape but: 1) smooths the whole lap as far as that still helps,
  // 2) irons out local ripples that earn (almost) nothing, 3) spreads sharp crossings of
  // the track on a straight over a longer run, for at most a few hundredths of a second.
  // evalT(off) -> lap time. Returns { off, t }.
  function straighten(tr, off0, evalT) {
    const N = tr.N, lim = lineLimits(tr), ds = tr.ds;
    const blur = (a, sig) => {
      const R = Math.ceil(sig * 3), w = [];
      let ws = 0;
      for (let q = -R; q <= R; q++) { const k = Math.exp(-0.5 * (q / sig) ** 2); w.push(k); ws += k; }
      const o = new Float64Array(N);
      for (let i = 0; i < N; i++) { let s = 0; for (let q = -R; q <= R; q++) s += a[(i + q + N) % N] * w[q + R]; o[i] = lim.clamp(i, s / ws); }
      return o;
    };
    let off = Float64Array.from(off0), t = evalT(off);
    // 1. whole-lap smoothing
    for (;;) {
      let best = null, bt = t;
      for (const m of [3, 5, 8, 12, 16]) { const o = blur(off, m / ds), tt = evalT(o); if (tt < bt) { bt = tt; best = o; } }
      if (!best) break;
      off = best; t = bt;
    }
    // 2. local ripples
    const sm = blur(off, 10 / ds), win = Math.round(30 / ds), step = Math.round(12 / ds);
    let budget = 0.03;
    for (let pass = 0; pass < 2; pass++) for (let c = 0; c < N; c += step) {
      const cand = Float64Array.from(off);
      for (let q = -3 * win; q <= 3 * win; q++) { const i = (c + q + N) % N, w = Math.exp(-0.5 * (q / win) ** 2); cand[i] = lim.clamp(i, off[i] + (sm[i] - off[i]) * w); }
      const tt = evalT(cand);
      if (tt <= t + 0.0005 && tt - t <= budget) { budget -= Math.max(0, tt - t); off = cand; t = tt; }
    }
    // 3. sharp crossings on a straight
    const look = Math.round(25 / ds);
    const flicks = o => {
      const out = [];
      for (let i = 0; i < N; i++) {
        if (Math.abs((o[(i + 1) % N] - o[(i - 1 + N) % N]) / (2 * ds)) < 0.18) continue;
        let kt = 0;
        for (let q = -look; q <= look; q++) kt = Math.max(kt, Math.abs(tr.kap[(i + q + N) % N]));
        if (kt < 1 / 250) out.push(i);
      }
      return out;
    };
    let fb = 0.25;
    for (let it = 0; it < 40; it++) {
      const fl = flicks(off);
      let done = false;
      for (const c of fl) {
        for (const m of [20, 30, 45]) {
          const sig = m / ds, bl = blur(off, sig * 0.6), cand = Float64Array.from(off), R = Math.round(sig * 2.5);
          for (let q = -R; q <= R; q++) { const i = (c + q + N) % N, w = Math.exp(-0.5 * (q / sig) ** 2); cand[i] = lim.clamp(i, off[i] + (bl[i] - off[i]) * w); }
          const tt = evalT(cand);
          if (tt - t <= Math.min(0.05, fb)) { fb -= Math.max(0, tt - t); off = cand; t = tt; done = true; break; }
        }
        if (done) break;
      }
      if (!done) break;
    }
    return { off, t };
  }

  // Optimised minimum-time offsets (js/lines.js, from tools/optline.js), stored every
  // `stride` samples; falls back to the minimum-curvature line.
  function storedOffsets(tr) {
    const S = G.F1.Lines && G.F1.Lines[tr.id];
    if (!S || !S.length) return null;
    const st = G.F1.Lines.stride, off = new Float64Array(tr.N);
    for (let i = 0; i < tr.N; i++) {
      const f = i / st, k = Math.floor(f) % S.length, t = f - Math.floor(f);
      off[i] = S[k] + (S[(k + 1) % S.length] - S[k]) * t;
    }
    return off;
  }

  // The racing line an imported circuit brought with it (js/accore.js), every second sample as learned lines are
  // stored: kept as the map has it, only never with a wheel over a wall or in the grass
  function mapLine(tr) {
    const S = tr.mapLine; if (!S || !S.length) return null;
    const N = tr.N, lim = lineLimits(tr), off = new Float64Array(N), out = [];
    for (let i = 0; i < N; i++) { const f = i / 2, k = Math.floor(f) % S.length, t = f - Math.floor(f); off[i] = lim.clamp(i, S[k] + (S[(k + 1) % S.length] - S[k]) * t); }
    // (where it was held off an edge, eased in and out over some 8 m)
    const W = [0.06, 0.12, 0.2, 0.24, 0.2, 0.12, 0.06];
    for (let i = 0; i < N; i += 2) { let s = 0; for (let q = -3; q <= 3; q++) s += off[(i + q + N) % N] * W[q + 3]; out.push(+s.toFixed(4)); } // (a hundredth of a metre here is a bend of 800 m there)
    return out;
  }
  function prepare(tr) {
    // (an imported circuit: what its drivers made of the map's own line, js/learnjob.js, and until they have, that line,
    // worked out afresh each time)
    let stored = storedOffsets(tr); const map = !stored && tr.mapLine && mapLine(tr);
    if (map) { stored = new Float64Array(tr.N); for (let i = 0; i < tr.N; i++) { const k = i >> 1; stored[i] = i & 1 ? (map[k] + map[(k + 1) % map.length]) / 2 : map[k]; } }
    // (a real circuit is never learned and has no stored line. computeLine pulls a line taut, which is the short way
    // round: 4 to 11 s a lap slower there than the widest bends)
    const fresh = () => (tr.def.real && !tr.def.imported ? minCurvature(tr) : computeLine(tr));
    return applyLine(tr, stored ? lineFromOffsets(tr, stored) : fresh());
  }
  // True hairpins, by the apex principles: the car comes in from the outside of the road, turns in
  // late, clips the inside at a late apex and runs back out to the outside, which opens the corner to
  // the widest arc the road allows and gets it on the throttle soonest. A line from the optimiser can
  // cut one down to a radius tighter than the car can turn (about 8 m at full lock). A hairpin
  // is a bend of the road itself that turns the car more than 100 degrees.
  const smooth01 = t => { t = Math.max(0, Math.min(1, t)); return t * t * (3 - 2 * t); };
  function hairpinsOf(tr) {
    if (tr.pins) return tr.pins;
    const N = tr.N, sm = new Float64Array(N), out = [];
    for (let i = 0; i < N; i++) { let s = 0; for (let q = -4; q <= 4; q++) s += tr.kap[(i + q + N) % N]; sm[i] = s / 9; }
    let st = 0; while (st < N - 1 && Math.abs(sm[st]) > 1 / 120) st++;
    let cur = null;
    for (let q = 0; q < N; q++) {
      const i = (st + q) % N, g = Math.abs(sm[i]) > 1 / 120 ? Math.sign(sm[i]) : 0;
      if (g && cur && cur.sg === g) { cur.e = st + q; cur.th += sm[i] * tr.ds; } else if (g) { cur = { sg: g, b: st + q, e: st + q, th: sm[i] * tr.ds }; out.push(cur); } else cur = null;
    }
    return (tr.pins = out.filter(b => Math.abs(b.th) * 57.3 > 100));
  }
  function apexHairpins(tr, off0) {
    const pins = hairpinsOf(tr);
    if (!pins.length) return off0;
    const N = tr.N, ds = tr.ds, E = lineLimits(tr), w = i => (i + N * 3) % N;
    let off = off0;
    const K = lineFromOffsets(tr, off0).kap;
    for (const B of pins) {
      // (only where the line has cut it too tight: a hairpin the line already drives well is left alone)
      let pk = 0; for (let i = B.b - 10; i <= B.e + 10; i++) pk = Math.max(pk, Math.abs(K[w(i)]));
      if (pk < 1 / 14) continue;
      const o = Float64Array.from(off), n = B.e - B.b, ai = Math.round(B.b + n * 0.6), blend = Math.round(50 / ds);
      const inner = i => (B.sg > 0 ? E.R[w(i)] - 0.15 : -E.L[w(i)] + 0.15), outer = i => (B.sg > 0 ? -E.L[w(i)] + 0.3 : E.R[w(i)] - 0.3);
      const t0 = B.b - Math.round(40 / ds), t1 = B.b, xo = B.e + Math.round(30 / ds), x1 = B.e + Math.round(60 / ds);
      for (let i = t0 - blend; i <= x1 + blend; i++) {
        const j = w(i);
        if (i < t0) o[j] = off[j] + (outer(i) - off[j]) * smooth01((i - t0 + blend) / blend);
        else if (i <= t1) o[j] = outer(i);
        else if (i <= ai) o[j] = outer(i) + (inner(i) - outer(i)) * smooth01((i - t1) / Math.max(1, ai - t1));
        else if (i <= xo) o[j] = inner(i) + (outer(i) - inner(i)) * smooth01((i - ai) / Math.max(1, xo - ai));
        else if (i <= x1) o[j] = outer(i);
        else o[j] = outer(i) + (off[j] - outer(i)) * smooth01((i - x1) / blend);
      }
      off = o;
    }
    return off;
  }
  // Street walls and a car crossing the road at an angle. Square to the road the car reaches
  // 0.95 m either side of its centre, but crossing at 20 degrees its front wing corner reaches
  // 2 m out; and a driver looks a dozen metres up the road, so a car is already part way to
  // where the line is heading. A generated street circuit's line can flick across its 9 m
  // road right beside a wall, and the AI brushed the same walls every lap on the line itself
  // (Harbour City: over 100 hits a race, 70 pit stops with damage on, cars out of the race).
  // So the line is pulled in wherever the car's corner, on the line or cutting toward it, would
  // come within a hand's width of a wall. (On the hand-made circuits too since 2026-12-31: Lucerne's
  // line did the same at 2320 m, and bent the suspension of 14 cars in 20 in the first laps. Those with
  // room beside the road keep the line their coaching drew.)
  const WS_FRONT = 3.29, WS_REAR = 2.34, WS_HALF = 0.95, WS_GAP = 0.35, WS_CUT = 0.7;
  function wallSafe(tr, off0) {
    if (!tr.barr || !tr.runT) return off0;
    const N = tr.N, ds = tr.ds, w = i => ((i % N) + N) % N, E = lineLimits(tr);
    const WF = tr.mapLine ? facesOf(tr) : null, face = (side, i) => WF ? WF[side][i] : tr.barr[side][i] + (tr.def && tr.def.imported ? 0 : tr.runT[side][i] === SURF.GRAVEL ? -0.5 : 0.4); // (as race.js barrierFace)
    const v = speedProfile(tr, lineFromOffsets(tr, off0), Car.SPEC);
    const B = Math.max(1, Math.round(10 / ds));
    // (a map's own line is driven on the line itself, js/ai.js onLine, not cut toward: as if it were cut, a line swinging
    // out into a corner was held 8 m short of its maker's, with a kink where it was let go)
    const CUT = tr.mapLine ? 0.1 : WS_CUT;
    let off = off0, changed = false;
    for (let pass = 0; pass < 4; pass++) {
      // how far out the line may sit here for the car's corner to clear each wall
      const hi = new Float64Array(N), lo = new Float64Array(N);
      for (let i = 0; i < N; i++) {
        const sl = (off[w(i + 2)] - off[w(i - 2)]) / (4 * ds), c = 1 / Math.sqrt(1 + sl * sl), s = Math.abs(sl) * c;
        // (heading toward the right-hand wall, offsets rising: the nose leads on that side)
        hi[i] = face(1, i) - ((sl > 0 ? WS_FRONT : WS_REAR) * s + WS_HALF * c + WS_GAP);
        lo[i] = -(face(0, i) - ((sl < 0 ? WS_FRONT : WS_REAR) * s + WS_HALF * c + WS_GAP));
      }
      // a point of the line the car reaches early must also clear the walls it passes on the
      // way there; where both walls are too near to clear, the middle of the road
      const need = new Float64Array(N);
      let any = false;
      for (let j = 0; j < N; j++) {
        const look = Math.round(CUT * (6.36 + 0.2455 * v[j]) / ds);
        let h = hi[j], l = lo[j];
        for (let q = 1; q <= look; q++) { const i = w(j - q); if (hi[i] < h) h = hi[i]; if (lo[i] > l) l = lo[i]; }
        const t = l > h ? (l + h) / 2 : Math.min(h, Math.max(l, off[j]));
        need[j] = t - off[j];
        if (Math.abs(need[j]) > 0.01) any = true;
      }
      if (!any) break;
      // each move eased in and out over 10 m either way, so the line stays smooth
      const shift = new Float64Array(N);
      for (let k = 0; k < N; k++) {
        if (Math.abs(need[k]) <= 0.01) continue;
        for (let q = -B; q <= B; q++) {
          const j = w(k + q), x = need[k] * 0.5 * (1 + Math.cos(Math.PI * q / (B + 1)));
          if (Math.abs(x) > Math.abs(shift[j])) shift[j] = x;
        }
      }
      if (!changed) off = Float64Array.from(off0);
      for (let i = 0; i < N; i++) if (shift[i]) off[i] = Math.max(-E.L[i], Math.min(E.R[i], off[i] + shift[i]));
      changed = true;
    }
    return off;
  }
  // Beside a map's own line: how far a car may be from it, either way, with every wall it passes in the next 20 m cleared and
  // those up to 120 m on in reach of an easy move across, 4 cm a metre (a wall may stand into the road, as at a chicane
  // between barriers, where the road's width says there is room)
  // The walls' real faces beside a map's lap: tr.barr is smoothed and never stands inside the road, but a street
  // circuit's wall may (Monaco's harbour chicane has one ending a metre from the middle of the road). For each station,
  // either side, the nearest wall of the track's own meshes a car's body would touch, or the table where there is none
  // of the track's meshes (as from the map's own line, which may lie well off the middle of a road that opens out)
  // (the workers that learn a track have no meshes: they are sent the faces, with the rest of its data)
  function facesOf(tr) {
    if (tr.wallFace) return tr.wallFace;
    const D = F1.RealData && F1.RealData[tr.id]; if (!tr.mesh && D && D.face) return (tr.wallFace = D.face);
    tr.wallFace = wallFaces(tr); if (tr.mesh && D) D.face = tr.wallFace;
    return tr.wallFace;
  }
  function wallFaces(tr) {
    const M = tr.mesh, N = tr.N, S = tr.mapLine; if (!M || !M.w || !M.w.length || !S || !S.length) return [Float32Array.from(tr.barr[0]), Float32Array.from(tr.barr[1])];
    const out = [new Float32Array(N).fill(40), new Float32Array(N).fill(40)], w = M.w, g = M.wg, h = tr.ds / 2 + 0.05, z = {};
    for (let i = 0; i < N; i++) {
      const X = tr.x[i], Y = tr.y[i], tx = tr.tx[i], ty = tr.ty[i], nx = tr.nx[i], ny = tr.ny[i], seen = new Set();
      const f = i / 2, sk = Math.floor(f) % S.length, own = S[sk] + (S[(sk + 1) % S.length] - S[sk]) * (f - Math.floor(f));
      const Z = M.ground(X + nx * own, Y + ny * own, tr.z[i] + 0.5, 1.5, z) ? z.z : tr.z[i];
      for (let q = Math.floor(own) - 14; q <= own + 14; q += 2) {
        const ci = Math.floor((X + nx * q - g.x0) / g.c), cj = Math.floor((Y + ny * q - g.y0) / g.c);
        for (let a = ci - 1; a <= ci + 1; a++) for (let b = cj - 1; b <= cj + 1; b++) {
          if (a < 0 || b < 0 || a >= g.nx || b >= g.ny) continue;
          for (let e = g.at[b * g.nx + a]; e < g.at[b * g.nx + a + 1]; e++) {
            const k = g.id[e]; if (seen.has(k)) continue; seen.add(k); const o = k * 8;
            let ax = (w[o] - X) * tx + (w[o + 1] - Y) * ty, ad = (w[o] - X) * nx + (w[o + 1] - Y) * ny, bx = (w[o + 2] - X) * tx + (w[o + 3] - Y) * ty, bd = (w[o + 2] - X) * nx + (w[o + 3] - Y) * ny;
            if (Math.max(ax, bx) < -h || Math.min(ax, bx) > h) continue;
            // (standing on the road here: its foot no higher than a car's body, its top over a kerb's height)
            const lo = Math.min(w[o + 4], w[o + 6]), hi = Math.max(w[o + 5], w[o + 7]); if (lo > Z + 0.9 || hi < Z + 0.3) continue;
            const at = s => ad + (bd - ad) * (Math.abs(bx - ax) < 1e-6 ? 0 : U.clamp((s - ax) / (bx - ax), 0, 1)), d0 = at(-h), d1 = at(h);
            if (d0 > own && d1 > own) out[1][i] = Math.min(out[1][i], d0, d1); else if (d0 < own && d1 < own) out[0][i] = Math.min(out[0][i], -d0, -d1);
          }
        }
      }
    }
    return out;
  }
  function wallRoom(tr, off) {
    const face = facesOf(tr);
    const N = tr.N, w = i => ((i % N) + N) % N, raw = [new Float32Array(N), new Float32Array(N)], out = [new Float32Array(N), new Float32Array(N)], M = Math.ceil(120 / tr.ds), B = Math.ceil(3 / tr.ds);
    for (let i = 0; i < N; i++) {
      const sl = (off[w(i + 2)] - off[w(i - 2)]) / (4 * tr.ds), c = 1 / Math.sqrt(1 + sl * sl), s = Math.abs(sl) * c;
      for (let sd = 0; sd < 2; sd++) raw[sd][i] = Math.max(0, face[sd][i] + (sd ? -off[i] : off[i]) - (((sd ? sl > 0 : sl < 0) ? WS_FRONT : WS_REAR) * s + WS_HALF * c + WS_GAP));
    }
    for (let sd = 0; sd < 2; sd++) for (let i = 0; i < N; i++) { let m = 1e9; for (let k = -B; k <= M; k++) m = Math.min(m, raw[sd][w(i + k)] + Math.max(0, k * tr.ds - 20) * 0.04); out[sd][i] = m; }
    return out;
  }
  // set a circuit's racing line and everything derived from it
  function applyLine(tr, line0) {
    // (the hand-made circuits have coached lines of their own)
    const L = G.F1.Limits && G.F1.Limits[tr.id], off = L && L.simB && !L.felt ? line0.off : wallSafe(tr, tr.mapLine ? line0.off : apexHairpins(tr, line0.off)); // (a map's own line is driven as its maker drew it, hairpins too)
    const line = off === line0.off ? line0 : lineFromOffsets(tr, off);
    tr.line = line;
    tr.lineRoom = tr.mapLine && tr.barr ? wallRoom(tr, off) : null;
    tr.prof = speedProfile(tr, tr.line, Car.SPEC);
    // kerb height follows the speed through the corner: tall ridged kerbs where the cars
    // are slow, low flat ones in the fast sweepers (as real circuits build them)
    if (tr.kerbH) {
      const W = Math.round(40 / tr.ds);
      for (let i = 0; i < tr.N; i++) {
        let v = 1e9;
        for (let k = -W; k <= W; k++) v = Math.min(v, tr.prof[(i + k + tr.N) % tr.N]);
        tr.kerbH[i] = 0.008 + 0.014 * Math.min(1, Math.max(0, (230 - v * 3.6) / 120)); // (8 mm fast to 22 mm slow; was 12 to 35)
      }
    }
    const bz = brakingZones(tr, tr.prof);
    tr.brakeZones = bz.zones; tr.brk = bz.brk;
    const er = energyRulesOf(tr, tr.prof, bz.zones), em = energyMaps(tr, bz.zones);
    tr.harvestCap = er.race; tr.harvestCapQ = er.quali; tr.harvestCapP = er.practice; tr.plLong = er.plLong;
    tr.brkNext = em.next; tr.brkRem = em.rem;
    let t = 0;
    for (let i = 0; i < tr.N; i++) t += tr.line.dsl[i] / Math.max(5, tr.prof[i]);
    tr.refLap = t;
    tr.tyreShift = tyreShiftOf(tr);
    return tr;
  }

  F1.Raceline = { onePress, feltKap, mapLine, apexHairpins, REACH: 10, WIGGLE: 45, CORNER: 70, computeLine, cornerMarks, brakeDist, liveBar, linePoint, lineFromOffsets, lineLimits, kerbGrip, cornersOf, techniqueLine, lapTime, storedOffsets, speedProfile, accelTable, brakingZones, harvestCapOf, energyRulesOf, energyMaps, tyreShiftOf, minCurvature, prepare, applyLine, straighten };
})(typeof window !== 'undefined' ? window : globalThis);
