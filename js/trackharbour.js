// Harbour City, thirteenth layout (2026-12-23, owner: "overhaul the harbour city layouting, ensure it feels like monaco"),
// a place of the generator's front door (js/trackgen3.js). The towns made before (js/trackgen2.js, ids up to -12)
// rebuild from there as they were.
//
// Measured on the old maps: 4.4 to 5.1 km, one long quay road and a staircase of jogs behind it, 7 to 32 m of height,
// the tunnel up in the town. A lap of the old principality is another thing: 3.3 km folded round the corner of a
// harbour basin. A low road runs along the water, a high one along the hillside above it, a climb joins them at the
// town's end and a steep descent with a hairpin at the other, and where the hill comes down to the sea the low road
// goes through a tunnel. So here the lap is laid first, from passages that belong together, and the shore, the hill
// and the town grow round it:
//   quay, side quay  the low road round two sides of the basin, with fast esses round a pool on one of them
//   end pair         two slow corners round a small block, from the side quay back to the street behind it
//   climb            a street up between the houses, with kinks one takes flat
//   square           a long bend over the crest and a corner the other way, the highest ground of the lap
//   descent          four ways down (DOWN below), each with one very slow hairpin
//   tunnel           a long bend along the sea, flat out, and a chicane on the quay after it
// The start straight stands in one of four places among these and the lap runs either way round, so the passages come
// in a different order from map to map; the angles of the basin, the lengths and the shape of every corner are drawn.
//
// Everything is laid in a flat frame of its own first: the basin's corner at 0, 0, the head quay along +x, inland +y.
(function simModule(G) {
  'use strict';
  (G.F1simMods = G.F1simMods || []).push(simModule);
  const F1 = G.F1, U = F1.U;
  if (!F1.TrackGen3 || !F1.CircuitKit) return;
  const clamp = U.clamp, lerp = U.lerp, sm = U.smooth, RAD = Math.PI / 180;
  const dir = a => [Math.cos(a * RAD), Math.sin(a * RAD)];
  const go = (p, a, l) => { const d = dir(a); return [p[0] + d[0] * l, p[1] + d[1] * l]; };
  const head = (a, b) => Math.atan2(b[1] - a[1], b[0] - a[0]) / RAD;
  const wrap = a => ((a + 180) % 360 + 360) % 360 - 180;
  const dist = (a, b) => Math.hypot(b[0] - a[0], b[1] - a[1]);

  // what a lap of this kind measures (from the surveys and the maps of the real one; a drawn lap outside is thrown away)
  const WANT = { len: [3080, 3680], range: [36, 47], climb: 0.098, down: 0.105, tunnel: [350, 700], sep: 25, corners: [15, 24], longest: 700, turns: [17, 23], slow: 14, free: 680 };

  // ---------- the lap ----------
  // A turn of more than 130 degrees is drawn with two points, its size set by the distance between them.
  // Forward means: from the town's end up the hill, down at the far end, back along the sea.
  function layLap(r, o) {
    const R = (a, b) => a + (b - a) * r(), pick = a => a[Math.floor(r() * a.length)], V = [];
    const put = (name, p, shape, ex) => { V.push(Object.assign({ name, p, shape }, ex)); return p; };
    const S = o.start;   // 0 behind the side quay, 1 on the head quay, 2 on the open seafront, 3 on the side quay
    // the coast: 0 a harbour in the crook of the shore and a headland beyond it, 1 the bay runs on round and the lap goes
    // round three sides of the water, 2 the town stands on a cape and the sea road goes round its point
    const G = o.coast;
    // the form: 0 slim, two roads close above each other; 1 broad, with blocks of the town inside the lap; 2 the climb goes
    // up by switchbacks; 3 short at the town's end, the lap turns back right behind the basin
    const M = o.form, broad = M === 1;
    // (o.q and o.b: the laps before this one came out too long or too short, with too many corners or too few; the parts
    // that can give way take their length and their number from that, js findLap)
    const q0 = o.q || 0, few = o.b || 0, X = (a, b) => R(a, b) * (1 + 0.5 * q0), odds = p => r() < p * (1 - few);
    // the sea leg, from the basin's corner outward: the head quay, the chicane, the tunnel
    // (the shore's corner is a wide one or a sharp one, never the square one of the circuit everybody knows)
    const beta = G === 2 ? -(r() < 0.6 ? R(44, 66) : R(100, 112)) : G === 0 ? (r() < 0.5 ? R(46, 64) : R(106, 122)) : S === 1 ? R(66, 104) : R(56, 108), a1 = 180 + beta, nl = 90 + beta;
    const Lb = S === 1 ? R(490, 560) : S === 3 || M === 3 ? Math.max(284, X(290, 370)) : Math.max(150, X(S === 0 ? 210 : 170, 310));
    const La = S === 0 ? Math.max(384, X(390, 480)) : S === 3 ? R(470, 530) : M === 3 ? Math.max(96, X(104, 190)) : Math.max(250, X(250, 350));
    const Lt = lerp(WANT.tunnel[0], S === 0 ? 660 : S === 2 ? 430 : 500, clamp(o.tunnel + R(-0.12, 0.12), 0.03, 1));
    const pool = [], sea = [];     // (outward from the basin's corner; turned round below)
    const add = (name, p, shape, ex) => { sea.push(Object.assign({ name, p, shape }, ex)); return p; };
    // esses round a pool: out of the quay's line and back, between two points of it
    const esses = (a, h, side, tag) => {
      const n1 = R(38, 56), n2 = R(46, 64), d1 = R(17, 25), gap = R(58, 96), w1 = d1 / Math.tan(n1 * RAD), w2 = d1 / Math.tan(n2 * RAD), sd = h + 90 * side;
      const q = [a, go(go(a, h, w1), sd, d1), go(go(a, h, w1 + gap), sd, d1), go(a, h, w1 + gap + w2)], slow = r() < 0.5;
      const rr = slow ? [R(24, 34), R(26, 38), R(36, 52), R(38, 56)] : [R(36, 50), R(38, 54), R(22, 32), R(24, 36)];
      pool.push({ a: go(a, h, w1 * 0.5), b: go(a, h, w1 * 1.5 + gap), side, d: d1 });
      return { pts: q.map((p, i) => ({ name: tag + (i + 1), p, shape: rr[i] })), len: w1 + gap + w2 };
    };
    // a street along the slope from a to b: it follows the hill in one long bend (or two, the second the other way) instead
    // of running straight from kink to kink; sg says to which side it swings, n is how many points draw it
    const bow = (a, b, tag, n, sg, two) => {
      const L = dist(a, b), h = head(a, b), l = two ? L / 2 : L, am = sg * Math.min(l * l / (8 * R(170, 360)), l * (n === 1 ? 0.15 : 0.17)), k = two && n > 1 ? n + 1 : n, u = R(-0.05, 0.05), out = [];
      for (let i = 1; i <= k; i++) { const f = i / (k + 1) + u * (1 - Math.abs(2 * i / (k + 1) - 1)); out.push({ name: tag + i, p: go(go(a, h, L * f), h + 90, am * (two ? 0.8 * Math.sin(2 * Math.PI * f) : Math.sin(Math.PI * f)) + R(-2.5, 2.5)), shape: i === Math.ceil(k / 2) ? R(165, 235) : R(220, 400), flat: 1, long: 1 }); }
      return out;
    };
    const kink = R(34, 48), kd = R(11.5, 17), kw = kd / Math.tan(kink * RAD), kside = r() < 0.7 ? 1 : -1;
    const Kb = [Lb, 0], Ka = [Lb + kw, kd * kside];
    if (S === 3 || (M === 3 && S !== 1)) { let e = null, a0 = 0; for (let k = 0; k < 6 && (!e || a0 + e.len > Lb - 60); k++) { pool.length = 0; a0 = R(66, 106); e = esses([a0, 0], 0, r() < 0.5 ? 1 : -1, 'p'); } if (a0 + e.len > Lb - 60) return 'pool'; e.pts.forEach(q => add(q.name, q.p, q.shape)); }
    if (S === 1) add('Sb', [Lb * R(0.42, 0.56), R(-1, 1) * 9], R(520, 900), { soft: 1 });
    if (S !== 1 && S !== 3 && M !== 3 && Lb > 215 && odds(1)) add('Kc', [Lb * R(0.44, 0.6), kside * -R(8, 15)], R(50, 105), { flat: 1 });
    add('Kb', Kb, R(21, 40)); add('Ka', Ka, r() < 0.4 ? [R(20, 26), R(32, 44)] : R(27, 44));
    // (the coast bends one way round the headland, sometimes after a slight turn the other way)
    let h = wrap(head(Kb, Ka) - kink * kside * R(0.72, 1.1)), p = Ka;
    const total = Lt + R(96, 130), gam = (G === 0 ? R(40, 88) : G === 1 ? -R(32, clamp(126 - beta, 36, 80)) : r() < 0.4 ? -R(28, 46) : R(30, 52)) * (S === 2 ? 0.8 : 1), cuts = [], back = G === 0 && r() < 0.35, nT = Lt > 520 || Math.abs(gam) > 50 || r() < 0.4 ? 3 : 2;
    for (let i = 0; i < nT; i++) cuts.push((i + R(0.62, 0.92)) / (nT + 0.35));
    let s = 0; cuts.forEach((c, i) => { const l = c * total - s; p = go(p, h, l); s = c * total; const t = back && i === 0 ? -R(7, 14) : gam / nT * (i === 1 ? R(1.1, 1.4) : R(0.6, 1.1)) + (back ? 5 : 0); add('t' + (i + 1), p, i === 1 ? R(165, 235) : R(250, 420), { turn: t, flat: 1, long: 1 }); h += t; });
    if (S === 2) {
      // (beyond the tunnel the open seafront: an esse into the tunnel, and the start straight before it)
      p = go(p, h, total - s + R(4, 26)); const e = R(38, 58), d1 = R(16, 26), sd = r() < 0.65 ? 1 : -1;
      add('N2', p, R(24, 40)); p = go(p, h + e * sd, d1 / Math.sin(e * RAD)); add('N1', p, r() < 0.5 ? [R(22, 28), R(34, 48)] : R(22, 34)); h += R(-3, 8);
      const l = R(470, 520), f = R(0.42, 0.58); p = go(p, h, l * f); add('Sb', p, R(520, 900), { soft: 1 }); h += R(5, 11); p = go(p, h, l * (1 - f));
    } else p = go(p, h, total - s);
    const E = p, phi = h;
    if (G === 1 && phi + 180 - beta < 44) return 'bay';
    sea.reverse().forEach(q => 0); // (kept in forward order from here on)

    // the descent, forward: turns (right positive) with the way to the next one, worked back from where it meets the sea road
    // (all its turns together make the half turn from the high street, h0 off the sea road's direction, back on to it)
    const turns = [], th = (name, t, R0, len, ex) => turns.push({ name, t, R0, len, ex });
    const kindD = o.down; let fits = false;
    for (let go1 = 0; go1 < 8 && !fits; go1++) { turns.length = 0; fits = true;
    if (kindD === 0) { // round to the right, back along the slope, the hairpin, and two rights down to the sea
      const e = R(84, 112), f = R(62, 98), hp = R(164, 182), h0 = R(-66, -14), mm = 180 + h0 + hp - e - f;
      if (mm < 95 || mm > 176) { fits = false; continue; }
      th('M', mm, R(15, 22), R(62, 120)); th('H', -hp, R(9.5, 12.5), R(34, 84)); th('F', f, R(17, 34), R(46, 82)); th('E', e, R(17, 32), 0);
    } else if (kindD === 1) { // the hairpin at the far end of the high street, a long way back below it, left and right to the sea
      const e = R(72, 102), n = R(70, 100), h0 = R(-22, 8), x = 180 + h0 + n - e; if (x < 150 || x > 200) { fits = false; continue; }
      th('H', x, R(10, 13.5), R(110, 190)); th('F', -n, R(17, 32), R(44, 76)); th('E', e, R(16, 30), 0);
    } else if (kindD === 2) { // straight down the slope and along it by turns, the hairpin low down, a quick left and right on to the sea road
      const e2 = R(28, 44), e1 = R(26, 46), hp = R(160, 186), n = R(66, 92), h0 = R(-22, 14), x = 180 + h0 + n - hp + e1 - e2; if (x < 60 || x > 118) { fits = false; continue; }
      th('M', x, R(17, 27), R(46, 72)); th('F', -n, R(17, 34), R(70, 120)); th('H', hp, R(9.5, 12.5), R(58, 104)); th('E1', -e1, R(28, 48), R(38, 62)); th('E', e2, R(30, 55), 0);
    } else { // a zigzag of long legs: two hairpins, the second the slower, and a wide right at the bottom
      const e = R(82, 104), f = R(74, 96), hp = R(170, 184), h0 = R(-12, 4), x = 180 + h0 + hp - e - f;
      if (x < 160 || x > 194) { fits = false; continue; }
      th('M', x, R(12.5, 16), R(92, 150)); th('H', -hp, R(9.5, 12), R(70, 120)); th('F', f, R(17, 26), R(44, 66)); th('E', e, R(20, 30), 0);
    }
    }
    if (!fits) return 'descent' + kindD;
    // (the hill between the two roads is not equally deep everywhere: what the lap has to spare is spent on the way down)
    const deep = Math.max(0.85, broad ? X(1.4, 2.5) : S === 2 ? X(0.95, 1.3) : X(1, 1.75)); for (const t of turns) t.len *= deep;
    // (out of a hairpin the two roads lie side by side only for a car's braking distance: then the lower one bends away from
    // the upper, with part of the next corner's turn, as a street on a slope does; the next corner always goes the other way)
    for (let i = 0; i < turns.length - 1; i++) {
      const t = turns[i], nx = turns[i + 1]; if (Math.abs(t.t) < 130) continue; const leg = t.len, s1 = Math.sign(nx.t), a = Math.min(R(26, 42), Math.abs(nx.t) - 26);
      t.len = Math.min(leg, R(40, 66)); if (a > 14 && Math.sign(t.t) !== s1) { nx.t -= s1 * a; turns.splice(i + 1, 0, { name: t.name + 'x', t: s1 * a, R0: R(60, 110), len: clamp(leg - t.len, 42, 118), flat: 1 }); i++; }
    }
    const down = []; let q = E, hd = phi + 180;
    for (let i = turns.length - 1; i >= 0; i--) {
      const t = turns[i], sg = Math.sign(t.t), a = Math.abs(t.t);
      if (a > 130) { // (its two points, the one it leaves by first)
        const cap = 2.32 * t.R0 * Math.tan(a / 4 * RAD), mid = hd + t.t / 2, p2 = q, p1 = go(p2, mid + 180, cap);
        down.push({ name: t.name + 'b', p: p2, second: 1 }, { name: t.name, p: p1, shape: r() < 0.5 ? [t.R0, t.R0 * R(1.05, 1.35)] : t.R0, pair: 1 }); q = p1;
      } else down.push({ name: t.name, p: q, shape: t.flat ? t.R0 : r() < 0.45 ? [t.R0, t.R0 * R(1.15, 1.7)] : t.R0, flat: t.flat });
      hd += t.t;
      if (i > 0) q = go(q, hd + 180, turns[i - 1].len + (Math.abs(turns[i - 1].t) > 130 ? turns[i - 1].R0 * 0.6 : 0));
    }
    down.reverse();
    // the square at the top, before the high street that leads to the descent
    const hs = hd, PM = down[0].p, lenT = Math.max(96, S === 2 ? X(290, 420) : S === 3 ? X(170, 300) : X(120, 250)), Qb = go(PM, hs + 180, lenT);
    if (lenT > 150) down.unshift(...bow(Qb, PM, 'd', lenT > 230 ? 2 : 1, r() < 0.5 ? 1 : -1, false));
    const kindQ = o.top, top = [];
    // the town's end: the street behind the side quay, the end pair, and where the climb begins
    const wb = broad ? (S === 0 && G === 0 ? R(145, 215) : R(108, 190)) : S === 0 ? R(66, 92) : R(52, 84), dl = R(-0.85, 0.3) * wb, d1 = S === 0 ? R(425, 560) - La - dl : (G === 2 ? -1 : 1) * (broad ? X(120, 215) : G === 2 ? X(46, 120) : S === 1 ? X(118, 165) : X(74, 135)), lean = R(-4, 4);
    const T1 = go(go([0, 0], a1 + 180, d1), nl, wb + d1 * Math.tan(lean * RAD));
    // (the one asked for if the way up to it allows, or another)
    let kq = kindQ; for (let q = 0; q < 6 && !top.length; q++) { kq = (kindQ + (q >> 1)) % 3;
    if (kq === 0) { // the long bend one way, then the corner the other way
      const tb = R(56, 84), Qa = go(Qb, hs + tb + 180, R(92, 124)), ta = wrap(head(Qa, Qb) - head(T1, Qa));
      if (ta < 52 || ta > 122) continue;
      top.push({ name: 'Qa', p: Qa, shape: r() < 0.5 ? [R(44, 58), R(52, 70)] : [R(42, 52), R(70, 96), R(42, 52)] }, { name: 'Qb', p: Qb, shape: R(27, 46) });
    } else if (kq === 1) { // one long right over the crest, and a kink after it
      const tb = wrap(head(T1, Qb) - hs); if (tb < 28 || tb > 112) continue;
      top.push({ name: 'Qb', p: Qb, shape: tb > 60 ? [R(44, 56), R(62, 84), R(40, 50)] : R(60, 90) });
    } else { // three sides of a garden: right, left, and right again
      const g = R(58, 86), k1 = R(58, 80), k2 = R(56, 82), P2 = go(Qb, hs + 180, 0), P1 = go(P2, hs + k2 + 180, g), P0 = go(P1, hs + k2 - k1 + 180, g * R(1, 1.25)), t0 = wrap(head(T1, P0) - (hs + k2 - k1));
      if (Math.abs(t0) < 16 || Math.abs(t0) > 96) continue;
      top.push({ name: 'Qc', p: P0, shape: R(24, 40) }, { name: 'Qa', p: P1, shape: R(24, 36) }, { name: 'Qb', p: P2, shape: R(28, 44) });
    }
    }
    if (!top.length) return 'square';
    // the climb: its kinks, a few metres off the straight way up
    const Q0 = top[0].p, lc = dist(T1, Q0), hc = head(T1, Q0), climb = [];
    if (lc < 230) return 'climb';
    if (M === 2) {
      // (up the first street, back above it, and on again a terrace higher: two hairpins, their streets a row of houses apart)
      // (their legs short and at an angle to each other, the street between them a slanting one)
      if (lc < 290) return 'climb'; const w1 = R(27, 36), w2 = R(27, 36), op = R(13, 26), leg = clamp(R(0.2, 0.34) * lc, 72, 132), wide = w1 + leg * Math.tan(op * RAD) + w2;
      const up1 = hc - Math.asin(Math.min(0.9, wide / lc)) / RAD, f1 = R(0.52, 0.76) * lc, f2 = f1 - leg, at = (f, w) => go(go(T1, up1, f), up1 + 90, w), rz = w => w / (2.32 * Math.tan((180 - op) / 4 * RAD)) * R(0.98, 1.08);
      climb.push(...bow(T1, at(f1, 0), 'c', 1, r() < 0.5 ? 1 : -1, false));
      climb.push({ name: 'Z1', p: at(f1, 0), shape: rz(w1), pair: 1 }, { name: 'Z1b', p: at(f1, w1), second: 1 }, { name: 'Z2', p: at(f2, wide - w2), shape: rz(w2), pair: 1 }, { name: 'Z2b', p: at(f2, wide), second: 1 });
      climb.push(...bow(at(f2, wide), Q0, 'e', lc - f2 > 260 ? 2 : 1, r() < 0.5 ? 1 : -1, false));
    } else climb.push(...bow(T1, Q0, 'c', lc > 400 ? 3 : 2, r() < 0.65 ? 1 : -1, r() < 0.5));
    // the end pair, round its block
    const Ra = go([0, 0], a1, La), Rb = go(go([0, 0], a1, La + dl), nl, wb), arm = [];
    if (M === 3) { if (r() < 0.7) arm.push({ name: 'Rk', p: go(go([0, 0], a1, La * R(0.42, 0.55)), nl + 180, R(9, 14)), shape: R(50, 90), flat: 1 }); }
    else if (S !== 3) { let e = null, a0 = 0; const sd = r() < (broad || S === 0 ? 0.5 : 0.25) ? -1 : 1; for (let k = 0; k < 8 && (!e || a0 + e.len > La - 58); k++) { pool.length = 0; a0 = R(50, 106 - k * 6); e = esses(go([0, 0], a1, a0), a1, sd, 'p'); } if (a0 + e.len > La - 58) return 'esses'; arm.push(...e.pts); }
    else arm.push({ name: 'Sb', p: go(go([0, 0], a1, La * R(0.42, 0.56)), nl, R(-1, 1) * 9), shape: R(520, 900), soft: 1 });
    const pe = arm.length ? arm[arm.length - 1].p : [0, 0]; if (S !== 3 && M !== 3 && odds(0.8) && La - dist([0, 0], pe) > 96) { const b = go(go([0, 0], a1, La - R(34, 48)), nl + 180, R(10, 16)); arm.push({ name: 'Rk', p: b, shape: R(50, 90), flat: 1 }); }
    const end = [{ name: 'Ra', p: Ra, shape: r() < 0.6 ? R(12.5, 16) : [R(12.5, 15), R(17, 22)] }, { name: 'Rb', p: Rb, shape: R(18, 34) }];
    const inl = dist(Rb, T1), str = [];
    if (S === 0) str.push({ name: 'Sb', p: go(go(Rb, head(Rb, T1), inl * R(0.4, 0.55)), nl, R(-1, 1) * R(5, 9)), shape: R(520, 900), soft: 1 });
    else if (inl > 200) str.push(...bow(Rb, T1, 'i', inl > 380 ? 3 : 2, r() < 0.5 ? 1 : -1, r() < 0.5));

    // all of it in forward order, from the climb's first corner on
    const B = { name: 'B', p: [0, 0], shape: S === 1 ? R(20, 30) : r() < 0.6 ? R(34, 48) : [R(28, 38), R(44, 62)] };
    const all = [{ name: 'T1', p: T1, shape: r() < 0.5 ? R(20, 36) : [R(19, 26), R(27, 42)] }, ...climb, ...top, ...down, ...sea, B, ...arm, ...end, ...str];
    // (the wide bends of the tunnel and the kinks: as wide as the straights either side leave room for)
    const n = all.length; for (let i = 0; i < n; i++) { const v = all[i]; if (!v.flat) continue; const a = all[(i - 1 + n) % n].p, b = all[(i + 1) % n].p, t = Math.abs(wrap(head(v.p, b) - head(a, v.p))); if (t > 44) return 'bends'; const most = (v.long ? 0.44 : 0.4) * Math.min(dist(a, v.p), dist(v.p, b)) / Math.tan(Math.max(t, 2) / 2 * RAD); v.shape = Math.max(60, Math.min(v.shape, most)); if (v.name[0] === 't' && v.shape < 118) return 'x11'; }
    return { all, S, G, M, kq, beta, a1, nl, phi, E, La, Lb, Lt, wb, gam, pool };
  }
  // the design for js/circuitkit.js, from the first corner after the start line on, one way round or the other
  function designOf(P, xf, rev) {
    const L = P.all.slice(); if (rev) L.reverse();
    const n = L.length, i0 = L.findIndex(q => q.name === 'Sb'), out = [];
    for (let k = 1; k <= n; k++) {
      const q = L[(i0 + k) % n], nx = L[(i0 + k + 1) % n], w = xf(q.p); let shape = q.shape, name = q.name, o = {};
      if (rev && Array.isArray(shape)) shape = shape.slice().reverse();
      // (of a hairpin's two points the first met carries it)
      if (q.pair && !rev) o.join = 1; if (q.second) { if (rev) { shape = Array.isArray(nx.shape) ? nx.shape.slice().reverse() : nx.shape; name = nx.name; o.join = 1; } else { shape = 10; name = null; } } if (q.pair && rev) { shape = 10; name = null; }
      if (q.soft) o.ease = [0.1, 0.1, 0.1]; else if (q.flat) o.ease = [0.2, 0.2, 0.2]; else o.ease = [0.4, 0.3, 0.5];
      out.push([w[0], w[1], shape, name, o]);
    }
    return { v: out };
  }

  // ---------- one candidate ----------
  const area = p => { let s = 0; for (let i = 0; i < p.length; i++) { const a = p[i], b = p[(i + 1) % p.length]; s += a[0] * b[1] - b[0] * a[1]; } return s / 2; };
  // corners a driver would count (more than 16 degrees where the road bends tighter than 200 m), and the longest way
  // without one tighter than that
  function count(pts, L) {
    const n = pts.length, st = Math.max(1, Math.round(2.4 / (L / n))), m = Math.floor(n / st), ds = L / m, h = new Float64Array(m), k = new Float64Array(m), W = Math.round(5 / ds), s = new Float64Array(m); let c = 0, best = 0, run = 0;
    for (let i = 0; i < m; i++) { const a = pts[i * st], b = pts[((i + 1) % m) * st]; h[i] = Math.atan2(b[1] - a[1], b[0] - a[0]); }
    for (let i = 0; i < m; i++) k[i] = wrap((h[(i + 1) % m] - h[i]) / RAD) * RAD / ds; for (let i = 0; i < m; i++) { let t = 0; for (let q = -W; q <= W; q++) t += k[(i + q + m) % m]; s[i] = t / (2 * W + 1); }
    let i0 = 0; while (i0 < m && Math.abs(s[i0]) > 1 / 200) i0++; let was = 0, th = 0, gap = 99; const end = () => { if (Math.abs(th) > 16 * RAD) c++; th = 0; was = 0; };
    for (let j = 0; j < m; j++) { const v = s[(i0 + j) % m], g = Math.abs(v) > 1 / 200 ? Math.sign(v) : 0; if (g) { if (was && (g !== was || gap > 16)) end(); was = g; th += v * ds; gap = 0; } else gap += ds; } end();
    for (let j = 0; j < 2 * m; j++) { run = Math.abs(s[j % m]) < 1 / 200 ? run + ds : 0; best = Math.max(best, Math.min(run, L)); } return { n: c, st: best };
  }
  // the laps drawn for a candidate until one fits: its measures (WANT) and its own room
  function findLap(r, o, xf, why, most) {
    const no = k => { why[k] = (why[k] || 0) + 1; };
    // (what was wrong with one lap steers the next: its length and its number of corners)
    o = Object.assign({}, o, { q: 0, b: o.form === 2 ? 0.6 : 0 }); const longer = d => { o.q = clamp(o.q + d, -0.9, 0.9); }, fewer = d => { o.b = clamp(o.b + d, 0, 1); };
    for (let t = 0; t < (most || 420); t++) {
      const P = layLap(r, o); if (typeof P === 'string') { no(P); continue; }
      const A = P.all; let bad = 0; for (let i = 0; i < A.length && !bad; i++) if (dist(A[i].p, A[(i + 1) % A.length].p) < 15) bad = 1; if (bad) { no('close'); continue; }
      // (the points' own way round is a little longer than the lap through them: most misfits show before it is drawn)
      { let p = 0; for (let i = 0; i < A.length; i++) p += dist(A[i].p, A[(i + 1) % A.length].p); if (p < WANT.len[0] || p * 0.93 > WANT.len[1]) { no(p < WANT.len[0] ? 'short' : 'long'); longer(p < WANT.len[0] ? 0.05 : -0.05); continue; } }
      const D = designOf(P, xf, o.rev), lap = F1.CircuitKit.centreline(D);
      if (lap.warn.length) { no('fit'); continue; }
      if (lap.L < WANT.len[0] || lap.L > WANT.len[1]) { no(lap.L < WANT.len[0] ? 'short' : 'long'); longer(lap.L < WANT.len[0] ? 0.04 : -0.04); continue; }
      if (lap.corners.some(c => c.R < (/^H/.test(c.name || '') ? 8.6 : 11.5))) { no('radius'); continue; }
      { let n = 0, sl = 0, hp = 0, was = ''; for (const c of lap.corners) { const a = Math.abs(c.th) / RAD, one = /^[cdeit]\d/.test(c.name || '') ? c.name[0] + Math.sign(c.th) : ''; if (a > 17 && (!one || one !== was)) n++; was = a > 9 ? one : '';   // (a long bend drawn with several points is one corner)
          if (a > 17 && c.R < 30) sl++; if (a > 140) hp++; } if (n < WANT.turns[0] || n > WANT.turns[1] + (P.M === 2 ? 3 : 0) || sl > WANT.slow + (P.M === 2 ? 1 : 0) || hp > (P.M === 2 ? 4 : 3)) { fewer(n < WANT.turns[0] ? -0.2 : n > WANT.turns[1] ? 0.1 : 0); no(n < WANT.turns[0] ? 'few' : n > WANT.turns[1] + (P.M === 2 ? 3 : 0) ? 'many' : hp > 3 ? 'hairpins' : 'slow'); continue; }
        const B = lap.corners.filter(c => c.R < 240 && Math.abs(c.th) > 0.2); if (B.some((c, i) => ((B[(i + 1) % B.length].in - c.out + 1) % 1) * lap.L > WANT.free)) { no('straight'); continue; } }
      const C = lap.corners, first = C.find(c => c.name === D.v[0][3]), last = C.find(c => c.name === 'Sb'), kl = C.indexOf(last), prev = C[(kl - 1 + C.length) % C.length], fr = (a, b) => (((b - a) % 1) + 1) % 1 * lap.L;
      const free = fr(prev.out, first.in); if (free < 372 || free > 545) { no('grid'); continue; }
      // (no two parts of it nearer than a block; the legs of a hairpin may be)
      const pts = lap.pts, m = pts.length, st = 12, q = []; for (let i = 0; i < m; i += st) q.push(pts[i]); const ds = lap.L / q.length; let cross = 0;
      for (let i = 0; i < q.length && !cross; i++) for (let j = i + 1; j < q.length; j++) { let s = j - i; s = Math.min(s, q.length - s) * ds; if (s < 62) continue; const d = dist(q[i], q[j]); if (d < (s < 150 ? 19 : WANT.sep + (s > 400 ? 9 : 0))) { cross = 1; break; } }
      if (cross) { no('apart'); continue; }
      { const q = count(lap.pts, lap.L); if (q.n < WANT.corners[0]) { fewer(-0.1); no('count'); continue; } if (q.st > WANT.longest) { no('fast'); continue; } }
      const at = f => ((f % 1) + 1) % 1, nm = k => C.find(c => c.name === k), way = (a, b) => (o.rev ? fr(nm(b).apex, nm(a).apex) : fr(nm(a).apex, nm(b).apex));
      // the heights: the sea road, the square, and even grades between
      const top = nm('Qa') ? 'Qa' : 'Qb', up = way('T1', top), dn = way('Qb', 'E'), zt = lerp(5, 8, r()), z1 = P.S === 0 ? 5 : clamp(3 + way('Rb', 'T1') * 0.02, 5, 9);
      const range = Math.min(lerp(WANT.range[0] + 2, WANT.range[1] - 1, o.hill), z1 + up * WANT.climb * 0.86, zt + dn * WANT.down * 0.84 + 1.5); if (range < WANT.range[0] + 1) { no('height'); continue; }
      return { P, D, lap, free, range, zt, z1, at, nm, way, top, up, dn, tries: t + 1 };
    }
    return null;
  }

  // where the shore runs: along the sea road, a promenade's width off, then out round the rock at the town's end and
  // away along the open coast at the other
  function shoreOf(F, tr, r, xf, rev) {
    const R = (a, b) => a + (b - a) * r(), P = F.P, N = tr.N, idx = f => Math.round(((f % 1) + 1) % 1 * N) % N, L = tr.L;
    const nE = F.nm('E'), nR = F.nm('Ra'), i0 = idx(nE.apex), i1 = idx(nR.apex), step = rev ? -1 : 1, n = rev ? (i0 - i1 + N) % N : (i1 - i0 + N) % N;
    const c = xf(go([0, 0], (P.a1 + 360 + P.phi) / 2, 400)), pts = [];
    // (the sea side of the road: the side the middle of the bay lies on, seen from the basin's corner)
    const b = idx(F.nm('B').apex), sg = (c[0] - tr.x[b]) * tr.nx[b] + (c[1] - tr.y[b]) * tr.ny[b] > 0 ? 1 : -1;
    const T0 = F.tun[0], T1 = F.tun[1], inT = i => { const s = i * tr.ds; return s > T0 - 25 && s < T1 + 25; };
    const wq = R(19, 27), wt = R(10.5, 13.5), off = [], raw = [];
    for (let k = 0; k <= n; k += 2) { const i = (i0 + step * k + N * 2) % N; raw.push(i); off.push(inT(i) ? wt : wq + 4 * Math.sin(k * tr.ds / 90)); }
    const sO = off.map((_, i) => { let s = 0, w = 0; for (let q = -14; q <= 14; q++) { const v = off[clamp(i + q, 0, off.length - 1)]; s += v; w++; } return s / w; });
    let P0 = raw.map((i, k) => [tr.x[i] + tr.nx[i] * sg * sO[k], tr.y[i] + tr.ny[i] * sg * sO[k]]);
    // (a quay is built straight: it does not follow the esses, it keeps clear of them)
    const lo = P0.map(p => p.slice()), W = 11; for (let pass = 0; pass < 2; pass++) { const a = P0.map(p => p.slice()); P0 = a.map((_, i) => { let x = 0, y = 0, w = 0; for (let q = -W; q <= W; q++) { const p = a[clamp(i + q, 0, a.length - 1)]; x += p[0]; y += p[1]; w++; } return [x / w, y / w]; }); } void lo;
    // (where the road swings out over it, at an esse, the quay is built out a little further, over 40 m each way)
    { const need = raw.map(i => tr.hwA[i] + 6.5), push = new Float64Array(P0.length), nq = raw.map(i => [tr.nx[i] * sg, tr.ny[i] * sg]);
      raw.forEach((i, k) => { const p = P0[k], d = (p[0] - tr.x[i]) * nq[k][0] + (p[1] - tr.y[i]) * nq[k][1], e = need[k] - d; if (e > 0) for (let q = -20; q <= 20; q++) if (P0[k + q]) push[k + q] = Math.max(push[k + q], e * (1 - sm((Math.abs(q) - 6) / 14))); });
      P0 = P0.map((p, k) => [p[0] + nq[k][0] * push[k], p[1] + nq[k][1] * push[k]]); }
    P0 = P0.filter((_, i) => i % 3 === 0 || i === P0.length - 1);
    const loc = q => xf(q), mid = (P.a1 + 360 + P.phi) / 2, near = p0 => loc(p0);
    // the open coast beyond the far end
    const far = [], fs = R(0, 6.28); { const e = go(P.E, P.phi - 90, 14); for (let k = 1; k <= 24; k++) { const l = k * 45; far.push(near(go(go(e, P.phi + l * 0.012 * R(0.4, 1.6), l), P.phi + 90, 26 * Math.sin(l / 150 + fs) + 9 * Math.sin(l / 61 + fs) + l * 0.05))); } }
    // the town's end: a rock across the basin's mouth, or the shore running on
    const town = [], end = go([0, 0], P.a1, P.La), rock = r() < 0.72 ? { len: R(210, 340), w: R(120, 190), h: R(38, 58) } : null, out1 = P.nl + 180;
    if (rock) {
      const a = go(go(end, P.a1, R(34, 60)), out1, 22), h = out1 + R(-14, 12); let q = a; town.push(near(q));
      const w = rock.w, l = rock.len; const wob = [1, 2, 3].map(() => [R(0.03, 0.075), R(0, 6.28)]), edge = t => 1 + wob.reduce((q, [m, f], k) => q + m * Math.sin((2 * k + 3) * t + f), 0);
      for (let k = 0; k <= 26; k++) { const t = k / 26 * Math.PI, e = edge(t); town.push(near(go(go(a, h, l * Math.pow(Math.max(0, Math.sin(t)), 0.42) * e), h - 90, w * (0.5 - 0.52 * Math.cos(t) * (2 - e)) + (k > 20 ? (k - 20) * w * 0.02 : 0)))); }
      rock.a = near(go(go(a, h, l * 0.1), h - 90, w / 2)); rock.b = near(go(go(a, h, l * 0.86), h - 90, w / 2));
      const base = go(go(a, h, 0), h - 90, w * 1.15); for (let k = 1; k <= 18; k++) town.push(near(go(go(base, P.a1, k * 45), P.nl, 20 * Math.sin(k * 0.4 + fs) + k * 4)));
    } else { const a = go(end, out1, 22); for (let k = 1; k <= 22; k++) town.push(near(go(go(a, P.a1, k * 45), P.nl, 24 * Math.sin(k * 0.33 + fs) - 6 + k * 3))); }
    // (the open sea: from the town's end round by the bay to the far coast's end, on a circle beyond everything one sees)
    const line = far.slice().reverse().concat(P0, town), ring = []; for (let q = 0; q <= 12; q++) ring.push(xf(go([0, 0], lerp(P.a1, P.phi + 360, q / 12), 9000)));
    return { line, poly: line.concat(ring), rock, sg, i0: P0.length ? far.length : 0, quay: P0, far, town };
  }

  // the ground as a raster: how far inland every point lies (negative: out at sea), and its height
  function landOf(F, tr, sh, r) {
    const N = tr.N, C = 5, s = 1 + Math.floor(r() * 1e6), { fbm, ridged } = F1.TrackGen2.noise, M = 820; let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
    for (let i = 0; i < N; i += 4) { x0 = Math.min(x0, tr.x[i]); x1 = Math.max(x1, tr.x[i]); y0 = Math.min(y0, tr.y[i]); y1 = Math.max(y1, tr.y[i]); }
    const X0 = Math.floor((x0 - M) / C) * C, Y0 = Math.floor((y0 - M) / C) * C, nx = Math.ceil((x1 + M - X0) / C) + 1, ny = Math.ceil((y1 + M - Y0) / C) + 1, n = nx * ny, sea = new Uint8Array(n), P = sh.poly;
    for (let j = 0; j < ny; j++) { // (a row at a time: where it crosses the shore)
      const y = Y0 + j * C + 0.013, X = []; for (let i = 0, k = P.length - 1; i < P.length; k = i++) if ((P[i][1] > y) !== (P[k][1] > y)) X.push(P[i][0] + (P[k][0] - P[i][0]) * (y - P[i][1]) / (P[k][1] - P[i][1]));
      X.sort((a, b) => a - b); for (let q = 0; q + 1 < X.length; q += 2) for (let i = Math.max(0, Math.ceil((X[q] - X0) / C)); i < nx && X0 + i * C < X[q + 1]; i++) sea[j * nx + i] = 1;
    }
    const chamfer = inside => {
      const d = new Float32Array(n), a = C, b = C * Math.SQRT2; for (let k = 0; k < n; k++) d[k] = inside(k) ? 1e9 : 0;
      for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) { const k = j * nx + i; if (!d[k]) continue; let v = d[k]; if (i > 0) v = Math.min(v, d[k - 1] + a); if (j > 0) { v = Math.min(v, d[k - nx] + a); if (i > 0) v = Math.min(v, d[k - nx - 1] + b); if (i < nx - 1) v = Math.min(v, d[k - nx + 1] + b); } d[k] = v; }
      for (let j = ny - 1; j >= 0; j--) for (let i = nx - 1; i >= 0; i--) { const k = j * nx + i; if (!d[k]) continue; let v = d[k]; if (i < nx - 1) v = Math.min(v, d[k + 1] + a); if (j < ny - 1) { v = Math.min(v, d[k + nx] + a); if (i < nx - 1) v = Math.min(v, d[k + nx + 1] + b); if (i > 0) v = Math.min(v, d[k + nx - 1] + b); } d[k] = v; }
      return d;
    };
    const dl = chamfer(k => !sea[k]), dw = chamfer(k => sea[k]), u0 = new Float32Array(n), u = new Float32Array(n); for (let k = 0; k < n; k++) u0[k] = sea[k] ? -dw[k] + C / 2 : dl[k] - C / 2;
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) { let t = 0; for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) t += u0[clamp(j + b, 0, ny - 1) * nx + clamp(i + a, 0, nx - 1)]; u[j * nx + i] = t / 9; }
    const bil = (f, x, y) => { const fx = clamp((x - X0) / C, 0, nx - 1.001), fy = clamp((y - Y0) / C, 0, ny - 1.001), i = Math.floor(fx), j = Math.floor(fy), a = fx - i, b = fy - j, k = j * nx + i; return (f[k] * (1 - a) + f[k + 1] * a) * (1 - b) + (f[k + nx] * (1 - a) + f[k + nx + 1] * a) * b; };
    const inland = (x, y) => bil(u, x, y);
    // (the hill: level along the water, then steep, terraces and gullies in it, and the mountain behind the town)
    const ub = Float32Array.from(u), tmp = new Float32Array(n), W = 9;
    for (let p = 0; p < 2; p++) {
      for (let j = 0; j < ny; j++) { let acc = 0; const q = i => ub[j * nx + clamp(i, 0, nx - 1)]; for (let i = -W; i <= W; i++) acc += q(i); for (let i = 0; i < nx; i++) { tmp[j * nx + i] = acc / (2 * W + 1); acc += q(i + W + 1) - q(i - W); } }
      for (let i = 0; i < nx; i++) { let acc = 0; const q = j => tmp[clamp(j, 0, ny - 1) * nx + i]; for (let j = -W; j <= W; j++) acc += q(j); for (let j = 0; j < ny; j++) { ub[j * nx + i] = acc / (2 * W + 1); acc += q(j + W + 1) - q(j - W); } }
    }
    const steep = 0.2 + 0.09 * r(), hill = (x, y) => { const us = Math.max(0, bil(ub, x, y)); return steep * Math.max(0, us - 22) * (1 + 0.16 * fbm(x / 420, y / 420, s, 2)) + (190 + 170 * ridged(x / 520, y / 520, s + 9, 3)) * sm((us - 380) / 620) + 5 * fbm(x / 130, y / 130, s + 13, 3) * sm((us - 60) / 160); };
    let a = 0, b = 0; for (let i = 0; i < N; i += 8) { a += tr.z[i] - 2.6; b += hill(tr.x[i], tr.y[i]); } const k = clamp(a / Math.max(1, b), 0.45, 1.8);
    const near = F1.CircuitKit.land(tr, { far: (x, y) => 2.6 + hill(x, y) * lerp(k, 1, sm((bil(ub, x, y) - 260) / 300)), reach: 230, lift: 0 }), rk = sh.rock, h = new Float32Array(n);
    const seg = (x, y, p, q) => { const vx = q[0] - p[0], vy = q[1] - p[1], t = clamp(((x - p[0]) * vx + (y - p[1]) * vy) / (vx * vx + vy * vy), 0, 1); return Math.hypot(x - p[0] - vx * t, y - p[1] - vy * t); };
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
      const q = j * nx + i, x = X0 + i * C, y = Y0 + j * C, d = u[q]; if (d < 0) { h[q] = Math.max(-14, d * 0.08) - 1; continue; }
      let z = near(x, y);
      if (rk) { const e = seg(x, y, rk.a, rk.b), f = 1 - sm((e - rk.w * 0.3) / (rk.w * 0.32)); if (f > 0) z = lerp(z, rk.h * (0.8 + 0.2 * fbm(x / 140, y / 140, s + 3, 2) + 0.3 * fbm(x / 62, y / 62, s + 5, 2)) * sm((d - 2 - 9 * Math.max(0, fbm(x / 34, y / 34, s + 7, 2))) / (13 + 9 * sm(0.5 + fbm(x / 80, y / 80, s + 8, 1)))) + 2, f); }   // (its top in knolls and hollows, its face in ribs and gullies, here sheer and there a slope)
      h[q] = Math.round(Math.max(z * sm((d + 6) / 14), 2.1 + 0.012 * d) * 256) / 256;
    }
    const H = (x, y) => bil(h, x, y);
    return { H, inland, grad: (x, y) => [(H(x + 6, y) - H(x - 6, y)) / 12, (H(x, y + 6) - H(x, y - 6)) / 12], X0, X1: X0 + (nx - 1) * C, Y0, Y1: Y0 + (ny - 1) * C, C, nx, ny, u, h, s };
  }

  // The walls: at the kerb, about a metre from the road as there, and only where a car arrives fast with nowhere to go does
  // the street beyond stay open. (Not less: the racing line uses the road to within a metre and a half of its edge, and a car
  // set up for a corner half a metre wide of that must not meet the wall: at half a metre it did, two or three in every race.)
  function walls(tr, lap, v, r, inland) {
    const N = tr.N, ds = tr.ds, W = q => ((q % N) + N) % N;
    for (const side of [0, 1]) {
      const sg = side ? 1 : -1, b = new Float64Array(N), ph = r() * 6.28;
      for (let i = 0; i < N; i++) b[i] = tr.hwA[i] + 1.02 + 0.12 * Math.sin(i * ds / 83 + ph) + 0.06 * Math.sin(i * ds / 37 + ph * 2);
      for (const c of lap.corners) {
        const th = Math.abs(c.th); if (th < 0.3 || (c.th > 0 ? 0 : 1) !== side) continue;   // (its outside)
        const a = Math.round(c.in * N), z = Math.round(c.apex * N), e = Math.round(c.out * N), nz = W(z - a), ne = W(e - a); let top = 0; for (let q = 0; q < 70; q++) top = Math.max(top, v[W(a - q)]);
        const deep = th < 0.5 ? 0 : clamp((top - v[W(z)] - 24) * 0.34, 0.4, 11) * Math.min(1, th / 1.1), q0 = -Math.round(6 / ds), q1 = nz + Math.round((ne - nz) * 0.5), pk = Math.round(nz * 0.55);
        for (let q = q0; q <= q1; q++) { const t = q < pk ? (q - q0) / Math.max(1, pk - q0) : 1 - (q - pk) / Math.max(1, q1 - pk); b[W(a + q)] += deep * sm(clamp(t * 1.5, 0, 1)); }
        { const e0 = nz, e1 = ne + Math.round(26 / ds), up = Math.max(1, Math.round(14 / ds)); for (let q = e0 - up; q <= e1 + up; q++) b[W(a + q)] += 1.2 * sm(clamp(Math.min((q - e0 + up) / up, (e1 + up - q) / up), 0, 1)); }   // (its way out: a car a little too fast slides wide there)
      }
      const lim = i => { let c = 0; for (let q = -3; q <= 3; q++) c = Math.max(c, tr.kap[W(i + q)] * sg); return c > 1e-4 ? Math.max(tr.hwA[i] + 0.85, 0.65 / c) : 1e9; };
      const L = new Float64Array(N); for (let i = 0; i < N; i++) { L[i] = lim(i); b[i] = Math.min(b[i], L[i]); }
      if (side === (tr.pit.side > 0 ? 1 : 0)) for (let i = 0; i < N; i++) {
        if (isNaN(tr.pit.off[i])) continue; b[i] = Math.max(b[i], tr.barr[side][i]);
        for (const d of [-1, 1]) if (isNaN(tr.pit.off[W(i + d)])) for (let q = 1; q * ds < 60; q++) { const j = W(i + d * q); b[j] = Math.min(L[j], Math.max(b[j], tr.barr[side][i] - q * ds / 7)); }
      }
      for (let i = 0; i < N; i++) tr.hash.near(tr.x[i], tr.y[i], 50, j => { let s = Math.abs(i - j); s = Math.min(s, N - s) * ds; if (s < 60) return; const dx = tr.x[j] - tr.x[i], dy = tr.y[j] - tr.y[i], l = (dx * tr.nx[i] + dy * tr.ny[i]) * sg; if (l > 0) b[i] = Math.min(b[i], Math.max(tr.hwA[i] + 0.85, Math.hypot(dx, dy) / 2 - 1.5)); });
      for (let i = 0; i < N; i++) { const lo = tr.hwA[i] + 0.8, at = q => inland(tr.x[i] + tr.nx[i] * sg * q, tr.y[i] + tr.ny[i] * sg * q); if (at(b[i]) >= 2) continue; let q = lo; while (q < b[i] && at(q + 0.5) >= 2) q += 0.5; b[i] = Math.min(b[i], q); }
      for (let p = 0; p < 2; p++) { for (let i = 0; i < N; i++) b[W(i + 1)] = Math.min(b[W(i + 1)], b[i] + 0.5 * ds); for (let i = N - 1; i >= 0; i--) b[i] = Math.min(b[i], b[W(i + 1)] + 0.5 * ds); }
      for (let i = 0; i < N; i++) { let m = 0; for (let q = -3; q <= 3; q++) m += b[W(i + q)]; const w = Math.max(tr.hwA[i] + 0.8, Math.min(m / 7, L[i])); if (isNaN(tr.pit.off[i]) || side !== (tr.pit.side > 0 ? 1 : 0)) { tr.barr[side][i] = w; if (tr.barrG) tr.barrG[side][i] = w; tr.runT[side][i] = F1.SURF.TARMAC; tr.runW[side][i] = Math.max(0, w - tr.hwA[i]); } }
    }
  }
  function speeds(tr) {
    const N = tr.N, ds = tr.ds, v = new Float64Array(N); for (let i = 0; i < N; i++) v[i] = Math.min(82, Math.sqrt(32 / Math.max(1e-5, Math.abs(tr.kap[i]))));
    for (let p = 0; p < 2; p++) { for (let k = 1; k <= N; k++) { const i = k % N; v[i] = Math.min(v[i], Math.sqrt(v[k - 1] ** 2 + 2 * Math.max(1.5, 12 - v[k - 1] * 0.12) * ds)); } for (let k = N - 1; k >= 0; k--) v[k] = Math.min(v[k], Math.sqrt(v[(k + 1) % N] ** 2 + 2 * 34 * ds)); }
    let t = 0; for (let i = 0; i < N; i++) t += ds / v[i]; return { v, t };
  }
  function pitClear(tr, need) {
    const N = tr.N, ds = tr.ds, p = tr.pit; let ok = true;
    for (let i = 0; i < N && ok; i += 2) { if (isNaN(p.off[i])) continue; const x = tr.x[i] + tr.nx[i] * p.off[i], y = tr.y[i] + tr.ny[i] * p.off[i]; tr.hash.near(x, y, need + p.lane, j => { let s = Math.abs(i - j); s = Math.min(s, N - s); if (s * ds > 120 && Math.hypot(tr.x[j] - x, tr.y[j] - y) < need + p.lane / 2) ok = false; }); }
    return ok;
  }

  // the moles across the basin's mouth, the pontoons in it
  function harbourOf(F, sh, T, r, xf) {
    const R = (a, b) => a + (b - a) * r(), P = F.P, piers = [], pontoons = [], fingers = [], sea = (p, d) => T.inland(p[0], p[1]) < -d;
    // (each mole: out from the shore, then along the line between the two heads, to where the mouth is)
    { const cape = P.G === 2, out = (p, h) => { let q = p; for (let i = 0; i < 40 && !sea(xf(q), 0); i++) q = go(q, h, 3); return q; }, onArm = cape && P.S !== 1 && P.S !== 3;
      const A = onArm ? out([0, 0], P.nl + 180) : out([P.Lb + 6, 0], -90), hA = onArm ? P.nl + 180 : -90, C = cape && !onArm ? out([0, 0], -90) : out(go([0, 0], P.a1, P.La - 24), P.nl + 180), hC = cape && !onArm ? -90 : P.nl + 180;
      const dA = cape ? R(112, 140) : R(44, 90), dC = cape ? R(104, 134) : sh.rock ? R(30, 60) : R(50, 90), a1 = go(A, hA, dA), c1 = go(C, hC, dC), D = dist(a1, c1), m = R(0.52, 0.7), gap = R(34, 48), h = head(a1, c1);
      const mole = (p, h0, d, q, h1, l) => { const P1 = [p]; for (let k = 1; k <= 3; k++) P1.push(go(p, h0, d * 0.74 * k / 3)); const c0 = P1[3], e = go(q, h1, d * 0.3); for (let k = 1; k <= 3; k++) { const t = k / 3; P1.push([lerp(lerp(c0[0], q[0], t), lerp(q[0], e[0], t), t), lerp(lerp(c0[1], q[1], t), lerp(q[1], e[1], t), t)]); } const n = Math.max(1, Math.round((l - d * 0.3) / 30)); for (let k = 1; k <= n; k++) P1.push(go(e, h1, (l - d * 0.3) * k / n)); const w = [], o = []; for (const s of P1) { const v = xf(s); if (w.length > 1 && !sea(v, 3)) break; w.push(v); o.push(s); } return w; };
      if (D > 130) { const l1 = (D - gap) * m, l2 = (D - gap) * (1 - m), p = mole(A, hA, dA, a1, h, l1), q = mole(C, hC, dC, c1, h + 180, l2); if (p.length > 3) piers.push(p); if (q.length > 3) piers.push(q); } }
    for (const [o, h, l, n] of [[[0, 0], P.a1, P.La, P.nl + 180], [[0, 0], 0, P.Lb, -90]]) for (let t = R(50, 74); t < l - 40; t += R(40, 62)) {
      let p = go(go([0, 0], h, t), n, 14); void o; for (let i = 0; i < 20 && !sea(xf(p), 0); i++) p = go(p, n, 3);
      const len = R(52, 104), q = go(p, n + R(-3, 3), len), a = xf(p), b = xf(q); if (!sea(b, 14) || !sea(xf(go(p, n, len / 2)), 8) || piers.some(M => M.some(v => Math.min(dist(v, a), dist(v, b), dist(v, [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2])) < 34))) continue;
      if (pontoons.some(([c, d]) => Math.min(dist(b, d), dist(a, d), dist(b, c), dist([(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], [(c[0] + d[0]) / 2, (c[1] + d[1]) / 2])) < 34)) continue;
      pontoons.push([a, b]); const L = dist(a, b), ux = (b[0] - a[0]) / L, uy = (b[1] - a[1]) / L, fl = R(9, 14); for (let k = 14; k < L - 4; k += R(12, 16)) for (const sd of [-1, 1]) { const c = [a[0] + ux * k, a[1] + uy * k]; fingers.push([c, [c[0] - uy * sd * fl, c[1] + ux * sd * fl]]); }
    }
    return { piers, pontoons, fingers };
  }

  // Start, coast and shape as this seed's laps are drawn. Some do not go together: a start behind or beside the harbour
  // needs that quay long, so its lap is never the short one; and a slim lap round a harbour in the crook of the shore is
  // what the best known street circuit is, and ours is never that. What the player chose stands; what was only dealt to
  // the seed gives way, the shape first, then the coast, then the start. The menu asks here too (chosen, below), so it
  // names what is built.
  function planOf(seed, opt, k) {
    const o = key => F1.TrackGen3.option('city', seed, opt, key), by = key => (opt && opt[key] != null ? 9 : 1), a = o('a'), start = a % 4, coast = o('c'), form = o('f');
    const fits = (s, c, f) => !(f === 3 && (s === 0 || s === 3)) && !(f === 0 && (c === 0 || s === 0)) && !(f === 2 && (s === 0 && c === 2 || s === 2 && c === 1));
    let best = null; for (let s = 0; s < 4; s++) for (let c = 0; c < 3; c++) for (let f = 0; f < 4; f++) {
      if (!fits(s, c, f)) continue; const w = (s === start ? 0 : 1.7 * by('a')) + (c === coast ? 0 : 1.3 * by('c')) + (f === form ? 0 : by('f')) + 0.2 * (((seed * 7 + s * 5 + c * 11 + f * 3) % 13) / 13 + (f === 1 ? 0.5 : 0));
      if (!best || w < best.w) best = { w, start: s, coast: c, form: f, rev: a >= 4 };
    }
    // (a last way out, which no seed tried so far needed)
    if (k >= 60) best.form = best.start === 3 || best.start === 0 ? 1 : k % 2 ? 1 : 3; return best;
  }

  // The houses that stand right at the lap, and what the town's own builder (js/trackgen2.js cityBlocks) is told about the
  // rest. On the real one a house stands within five metres of the wall over a quarter of the lap, always on the hill's
  // side: four to six storeys at the pavement, and behind them, up the slope, flats of ten to sixteen. The valley side of
  // the climb is left open to the harbour, for its trees and the view.
  function houses(F, tr, T, sh, site, r, xf) {
    const N = tr.N, ds = tr.ds, L = (a, b) => a + (b - a) * r(), W = q => ((q % N) + N) % N, first = [], open = [new Uint8Array(N), new Uint8Array(N)], { fbm } = F1.TrackGen2.noise;
    const T0 = Math.round(F.tun[0] / ds), T1 = Math.round(F.tun[1] / ds), inT = (i, m) => W(i - T0 + m) <= T1 - T0 + 2 * m, ps = tr.pit.side > 0 ? 1 : 0;
    const at = (i, sd, d) => [tr.x[i] + tr.nx[i] * (sd ? d : -d), tr.y[i] + tr.ny[i] * (sd ? d : -d)], b = (i, sd) => (tr.barrG || tr.barr)[sd][i];
    // open ground: where the land falls away beside a road well above the sea, in long runs
    for (const sd of [0, 1]) for (let i = 0; i < N; i++) { const z = tr.z[i], q = at(i, sd, b(i, sd) + 24), q2 = at(i, sd, b(i, sd) + 9); if (z > 9 && T.H(q[0], q[1]) < z - 2.2 && T.H(q2[0], q2[1]) < z + 0.6 && fbm(i * ds / 150, sd * 9 + 3, T.s + 51, 2) > -0.22) open[sd][i] = 1; }
    // The harbour's side of the quay: wherever the water is within 45 metres of the wall, nothing stands or grows between them
    // but a stand or the pool here and there. Masts, yachts and the town across the water are what one sees from there.
    const quay = [new Uint8Array(N), new Uint8Array(N)];
    for (const sd of [0, 1]) {
      for (let i = 0; i < N; i++) { if (tr.z[i] > 9 || inT(i, 0) || (sd === ps && !isNaN(tr.pit.off[i]))) continue; for (let d = 1; d <= 45; d += 2) { const q = at(i, sd, b(i, sd) + d); if (T.inland(q[0], q[1]) < 0) { quay[sd][i] = 1; break; } } }
      const gap = Math.round(36 / ds); for (let i = 0; i < N; i++) if (quay[sd][i] && !quay[sd][W(i + 1)]) for (let q = 2; q <= gap; q++) if (quay[sd][W(i + q)]) { for (let e = 1; e < q; e++) if (!inT(W(i + e), 0)) quay[sd][W(i + e)] = 1; break; }
    }
    // the streets that are not the lap, as points with their half width
    const cell = 16, grid = new Map(), key = (x, y) => Math.floor(x / cell) + ',' + Math.floor(y / cell);
    for (const rd of site.roads) if (!rd.lap) for (let k = 0; k < rd.pts.length - 1; k++) { const p = rd.pts[k], q = rd.pts[k + 1], l = dist(p, q); for (let t = 0; t <= l; t += 2.5) { const x = lerp(p[0], q[0], t / (l || 1)), y = lerp(p[1], q[1], t / (l || 1)), c = key(x, y); if (!grid.has(c)) grid.set(c, []); grid.get(c).push([x, y, rd.w / 2 + 0.9]); } }
    const street = (x, y) => { const i = Math.floor(x / cell), j = Math.floor(y / cell); for (let p = -1; p <= 1; p++) for (let q = -1; q <= 1; q++) for (const s of grid.get((i + p) + ',' + (j + q)) || []) if ((x - s[0]) ** 2 + (y - s[1]) ** 2 < s[2] * s[2]) return true; return false; };
    const lapGap = (x, y) => { let bi = -1, bd = 1e18; tr.hash.near(x, y, 40, i => { const q = (x - tr.x[i]) ** 2 + (y - tr.y[i]) ** 2; if (q < bd) { bd = q; bi = i; } }); if (bi < 0) return 40; const dl = (x - tr.x[bi]) * tr.nx[bi] + (y - tr.y[bi]) * tr.ny[bi], sd = dl > 0 ? 1 : 0; let w = b(bi, sd); if (sd === ps && !isNaN(tr.pit.off[bi])) w = Math.max(w, Math.abs(tr.pit.off[bi]) + tr.pit.lane / 2 + 14); return Math.abs(dl) - w; };
    // What the race weekend brings, first, so that no house stands in its way: the main stand over the line, stands on the
    // town's side of the quay corners, and the pool the esses go round, where they go round one on land.
    const keep = [], kept = (x, y, m) => { for (const q of keep) if ((x - q[0]) ** 2 + (y - q[1]) ** 2 < (q[2] + m) ** 2) return true; return false; }, stands = [], pools = [];
    for (const q of F.P.pool || []) {
      const a = xf(q.a), c = xf(q.b), mx = (a[0] + c[0]) / 2, my = (a[1] + c[1]) / 2; let bi = -1, bd = 1e18; tr.hash.near(mx, my, 60, i => { const d = (mx - tr.x[i]) ** 2 + (my - tr.y[i]) ** 2; if (d < bd) { bd = d; bi = i; } }); if (bi < 0) continue;
      const sd = (mx - tr.x[bi]) * tr.nx[bi] + (my - tr.y[bi]) * tr.ny[bi] > 0 ? 1 : 0, half = Math.min(27, dist(a, c) / 2 - 4); if (half < 13) continue;
      for (const w of [15, 12, 9]) { const o = b(bi, sd) + 3.4 + w, p = at(bi, sd, o), ux = tr.tx[bi], uy = tr.ty[bi]; let bad = false; for (let u = -half; u <= half && !bad; u += 3) for (const v of [-w, 0, w]) { const x = p[0] + ux * u + tr.nx[bi] * v, y = p[1] + uy * u + tr.ny[bi] * v; if (T.inland(x, y) < 4 || street(x, y) || lapGap(x, y) < 1.6) { bad = true; break; } } if (bad) continue; pools.push({ x: p[0], y: p[1], a: Math.atan2(uy, ux), l: half * 2, w: w * 2, z: tr.z[bi] }); for (let u = -half; u <= half; u += 7) keep.push([p[0] + ux * u, p[1] + uy * u, w + 3]); break; }
    }
    { const L0 = tr.L, W1 = s => ((s % L0) + L0) % L0, okAt = (s, sd) => { const i = Math.floor(W1(s) / ds) % N, o = b(i, sd); if (inT(i, 10)) return false;
        // (inside a tight bend the stand's line, some 16 m behind the wall, would fold up on itself and out over the road)
        for (let e = -8; e <= 8; e += 2) { const j = W(i + Math.round(e / ds)), e2 = W(j + 2), e0 = W(j - 2), o2 = (sd ? 1 : -1) * (b(j, sd) + 16), dx = tr.x[e2] + tr.nx[e2] * o2 - tr.x[e0] - tr.nx[e0] * o2, dy = tr.y[e2] + tr.ny[e2] * o2 - tr.y[e0] - tr.ny[e0] * o2; if (dx * tr.tx[j] + dy * tr.ty[j] < 0.5 * Math.hypot(tr.tx[j], tr.ty[j]) * 4 * ds) return false; }
        for (const d of [3.5, 9, 15.5]) { const q = at(i, sd, o + d); if (street(q[0], q[1]) || T.inland(q[0], q[1]) < 9 || kept(q[0], q[1], 1) || lapGap(q[0], q[1]) < 2.5 || Math.abs(T.H(q[0], q[1]) - tr.z[i]) > 2.6) return false; } return !(sd === ps && !isNaN(tr.pit.off[i])); };
      const grow = (s, sd, most) => { let a = s, c = s; if (!okAt(s, sd)) return null; while (c - a < most) { const u = okAt(a - 4, sd), v = okAt(c + 4, sd); if (!u && !v) break; if (u) a -= 4; if (v && c - a < most) c += 4; } return c - a >= 26 ? { s: (a + c) / 2, len: c - a, side: sd ? 1 : -1 } : null; };
      const take = q => { stands.push(q); for (let s = q.s - q.len / 2; s <= q.s + q.len / 2; s += 5) { const i = Math.floor(W1(s) / ds) % N, p = at(i, q.side > 0 ? 1 : 0, b(i, q.side > 0 ? 1 : 0) + 9.5); keep.push([p[0], p[1], 9.5]); } };
      for (const s of [L0 - 90, L0 - 40, L0 - 140, L0 - 190]) { const q = grow(s, 1 - ps, L(90, 150)); if (q) { take(q); break; } }
      // (then the slowest stretches down by the water, the side a stand fits on)
      const cand = []; for (let i = 0; i < N; i += 4) if (tr.z[i] < 9.5 && T.inland(tr.x[i], tr.y[i]) < 130) { let k = 0; for (let q = -8; q <= 8; q++) k = Math.max(k, Math.abs(tr.kap[W(i + q * 2)])); cand.push([k * (0.7 + 0.6 * r()), i]); } cand.sort((p, q) => q[0] - p[0]);
      for (const [k, i] of cand) { if (stands.length >= 5 || k < 1 / 90) break; const s = i * ds; if (stands.some(q => { const d = Math.abs(W1(q.s) - s); return Math.min(d, L0 - d) < q.len / 2 + 85; })) continue; const A = grow(s, 0, L(44, 84)), B1 = grow(s, 1, L(44, 84)), town = quay[0][i] ? B1 : quay[1][i] ? A : null, q = town && r() < 0.75 ? town : A && B1 ? (A.len > B1.len ? A : B1) : A || B1; if (q) take(q); } // (on the quay mostly on the town's side: the other is for the view)
    }
    const bg = new Map(), bk = (x, y) => Math.floor(x / 40) + ',' + Math.floor(y / 40);
    const cut = (p, q) => { for (const o of [p, q]) for (let k = 0; k < 4; k++) { const a = o[k], c = o[(k + 1) % 4], ax = c[1] - a[1], ay = a[0] - c[0], l = Math.hypot(ax, ay) || 1; let a0 = 1e9, a1 = -1e9, b0 = 1e9, b1 = -1e9; for (const v of p) { const d = (v[0] * ax + v[1] * ay) / l; a0 = Math.min(a0, d); a1 = Math.max(a1, d); } for (const v of q) { const d = (v[0] * ax + v[1] * ay) / l; b0 = Math.min(b0, d); b1 = Math.max(b1, d); } if (a1 <= b0 + 0.12 || b1 <= a0 + 0.12) return false; } return true; };
    const taken = (poly, c, rad) => { const i = Math.floor(c[0] / 40), j = Math.floor(c[1] / 40); for (let p = -1; p <= 1; p++) for (let q = -1; q <= 1; q++) for (const o of bg.get((i + p) + ',' + (j + q)) || []) if (Math.hypot(o.c[0] - c[0], o.c[1] - c[1]) < o.rad + rad && cut(o.poly, poly)) return true; return false; };
    for (const sd of [0, 1]) {
      const n0 = Math.floor(L(0, N)); let k = 0;
      while (k < N - 6) {
        const i = W(n0 + k), at1 = at(i, sd, b(i, sd) + 8);
        if (inT(i, 6) || open[sd][i] || quay[sd][i] || T.inland(at1[0], at1[1]) < 17 || (sd === ps && !isNaN(tr.pit.off[i]))) { k += 3; continue; }
        // (the pavement in front, a garden or a small square now and then)
        const run = fbm(i * ds / 120, sd * 7 + 40, T.s + 31, 2); if (run < -0.36) { k += 6; continue; }
        const front = clamp(13 * Math.exp(L(-0.35, 0.75)), 9, 30), m = Math.max(4, Math.round(front / ds)), j = W(i + m), set = L(2.1, 3.1), slim = Math.abs(tr.kap[i]) > 1 / 45; let put = null;
        for (const dep of slim ? [12, 9] : [L(13, 18), 11, 8.5]) {
          let p = at(i, sd, b(i, sd) + set), q = at(j, sd, b(j, sd) + set); const l = dist(p, q); if (l < 7) break; const ux = (q[0] - p[0]) / l, uy = (q[1] - p[1]) / l; let ox = -uy, oy = ux; if ((p[0] - tr.x[i]) * ox + (p[1] - tr.y[i]) * oy < 0) { ox = -ox; oy = -oy; }
          // (a straight front beside a bending wall: set back until its nearest point keeps the pavement)
          let need = 0; for (let t = 0; t <= 1.001; t += 0.125) need = Math.max(need, set - lapGap(p[0] + ux * l * t, p[1] + uy * l * t)); if (need > 6) break; p = [p[0] + ox * need, p[1] + oy * need]; q = [q[0] + ox * need, q[1] + oy * need];
          const P = sd ? [p, q, [q[0] + ox * dep, q[1] + oy * dep], [p[0] + ox * dep, p[1] + oy * dep]] : [q, p, [p[0] + ox * dep, p[1] + oy * dep], [q[0] + ox * dep, q[1] + oy * dep]], c = [(P[0][0] + P[2][0]) / 2, (P[0][1] + P[2][1]) / 2], rad = Math.hypot(l, dep) / 2; let bad = Math.hypot(c[0] - site.plaza[0], c[1] - site.plaza[1]) < 24 + rad;
          const hs = []; for (let e = 0; e < 4 && !bad; e++) { const a = P[e], z = P[(e + 1) % 4], w = dist(a, z); hs.push(T.H(a[0], a[1])); for (let t = 0; t < w; t += 2.2) { const x = lerp(a[0], z[0], t / w), y = lerp(a[1], z[1], t / w); if (T.inland(x, y) < 12 || street(x, y) || lapGap(x, y) < 1.4 || kept(x, y, 0) || (site.squares || []).some(s => Math.hypot(x - s[0], y - s[1]) < s[2])) { bad = true; break; } } }
          if (bad || Math.max(...hs) - Math.min(...hs) > 15 || taken(P, c, rad)) continue;
          const high = r() < 0.2 && l > 13 && dep > 10, lv = high ? 9 + Math.floor(r() * 6) : 3 + Math.floor(r() * 4 + (tr.z[i] < 9 ? 0.8 : 0)); put = { poly: P, h: Math.round(lv * 3.1 + 1.5), tone: r(), c, rad, tower: false, levels: lv, whole: 1 }; break;
        }
        if (put) { first.push(put); const c = bk(put.c[0], put.c[1]); if (!bg.has(c)) bg.set(c, []); bg.get(c).push(put); k += m + (r() < 0.12 ? Math.round(L(3, 9) / ds) : 0); } else k += 2;
      }
    }
    const rk = sh.rock, onRock = (x, y) => { if (!rk) return false; const vx = rk.b[0] - rk.a[0], vy = rk.b[1] - rk.a[1], t = clamp(((x - rk.a[0]) * vx + (y - rk.a[1]) * vy) / (vx * vx + vy * vy), 0, 1); return Math.hypot(x - rk.a[0] - vx * t, y - rk.a[1] - vy * t) < rk.w * 0.62; };
    return {
      first, open, quay, stands, pools,
      // (nothing on the open side within sight of the road, and nothing that would stand up into the view from further down)
      shut: (poly, cx, cy) => { for (const p of poly.concat([[cx, cy]])) { let bi = -1, bd = 1e18; tr.hash.near(p[0], p[1], 60, i => { const q = (p[0] - tr.x[i]) ** 2 + (p[1] - tr.y[i]) ** 2; if (q < bd) { bd = q; bi = i; } }); if (bi < 0) continue; const sd = (p[0] - tr.x[bi]) * tr.nx[bi] + (p[1] - tr.y[bi]) * tr.ny[bi] > 0 ? 1 : 0; if (open[sd][bi] || quay[sd][bi]) return true; } if (kept(cx, cy, 0)) return true; for (let e = 0; e < poly.length; e++) { const p = poly[e], q = poly[(e + 1) % poly.length], w = dist(p, q); for (let t = 0; t < w; t += 3) if (kept(lerp(p[0], q[0], t / w), lerp(p[1], q[1], t / w), 0)) return true; } return (site.squares || []).some(s => poly.some(p => Math.hypot(p[0] - s[0], p[1] - s[1]) < s[2]) || Math.hypot(cx - s[0], cy - s[1]) < s[2] + 6); },
      levels: (poly, cx, cy, lv, r) => {
        if (onRock(cx, cy)) return Math.min(lv, 2 + Math.floor(r() * 3)); let mn = Infinity, bd = 1e18; poly.forEach((a, k) => { mn = Math.min(mn, dist(a, poly[(k + 1) % poly.length])); }); tr.hash.near(cx, cy, 120, i => { bd = Math.min(bd, (cx - tr.x[i]) ** 2 + (cy - tr.y[i]) ** 2); }); const dt = Math.sqrt(bd), z = T.H(cx, cy);
        // (up the hill and behind the front row, flats of ten to sixteen storeys, as many as have room; by the water lower)
        if (lv <= 2) return lv; const odds = mn < 9 || dt < 14 ? 0 : dt < 70 ? 0.62 : dt < 160 ? 0.4 : 0.18; if (r() < odds * (z > 6 ? 1 : 0.5)) return 11 + Math.floor(r() * (mn > 13 ? 8 : 5)); return Math.min(lv, dt < 120 ? 9 : 8);
      },
    };
  }

  function attempt(seed, k, opt, r, lv) {
    const T3 = F1.TrackGen3, G2 = F1.TrackGen2, KIT = F1.CircuitKit, R = (a, b) => a + (b - a) * r(), o = key => T3.option('city', seed, opt, key);
    const pl = planOf(seed, opt, k), want = { start: pl.start, rev: pl.rev, coast: pl.coast, form: pl.form, tunnel: [0.12, 0.5, 0.92][o('t')], hill: [0.1, 0.5, 0.92][o('h')], down: Math.floor(((seed * 0.41421356 + k * 0.27) % 1) * 4), top: Math.floor(((seed * 0.73205081 + k * 0.61) % 1) * 3) };
    const m = r() < 0.5 ? 1 : -1, ang = r() * 360, ca = Math.cos(ang * RAD), sa = Math.sin(ang * RAD), Q = v => Math.round(v * 100) / 100, xf = p => [Q(ca * m * p[0] - sa * p[1]), Q(sa * m * p[0] + ca * p[1])];
    const why = {}, F = findLap(r, want, xf, why); if (!F) return { fail: 'no lap', detail: JSON.stringify(why) };
    const P = F.P, start = clamp(F.free - 246, 122, 205); F.D.start = start;
    const lap = KIT.centreline(F.D); F.lap = lap; const C = lap.corners; F.nm = q => C.find(c => c.name === q);
    // how wide each street is: narrow up the hill and in the tunnel, wide on the start straight and at its end
    const wS = R(11.8, 12.8), wH = R(9, 9.5), wQ = R(9.2, 9.9), widths = [], wOf = c => { const q = c.name || ''; return q === 'Sb' ? wS : q === 'Ra' || q === 'Rb' ? 11.6 : /^[MHFdZ]/.test(q) ? 10.2 : /^E/.test(q) ? 10.6 : /^[cQ]/.test(q) ? wH : /^t/.test(q) ? 9.2 : /^[pKB]/.test(q) ? 10 : q === 'T1' || /^N/.test(q) ? 12 : wQ; };
    const first = F.D.v[0][3]; for (const c of C) { const w = c.name === first ? 12.6 : wOf(c), l = ((c.out - c.in + 1) % 1) * lap.L, e = Math.min(8, l / 4) / lap.L; widths.push([(c.in + e) % 1, w], [(c.out - e + 1) % 1, w]); }
    widths.sort((a, b) => a[0] - b[0]);
    const def = {
      id: 'gen2-city-' + seed, gen2: true, seed: seed % 100000 + 101, gen: seed, style: 'street', style2: 'city', name: 'Harbour', width: 10, look: 'lucerne', pts: lap.pts, smooth: 2, Hof: () => () => 0, terrain: { amp: 0, wl: 1000, bank: 0.015 }, widths, crowd: 'big',
      pit: { side: 1, entry: -200, exit: Math.round(clamp(start - 4, 112, 150)), offset: 15, lane: 9, ease: 1, bIn: 62, bOut: 62 },
    };
    // (the pits stand on the land's side of the start straight, or on the block behind the quay)
    let tr = null, fail = 'pit lane'; const seaL = () => 0; void seaL;
    { const bs = lap.pts, i = Math.round(lap.L > 0 ? 0 : 0), a = bs[i], b = bs[i + 40], mid = xf([0, 0]), g = xf(P.S === 2 ? go(P.E, P.phi + 90, 200) : P.S === 1 ? [P.Lb / 2, 200] : go(go([0, 0], P.a1, P.La / 2), P.nl, 300)), cr = (b[0] - a[0]) * (g[1] - a[1]) - (b[1] - a[1]) * (g[0] - a[0]), land = cr > 0 ? 1 : -1; void mid;
      const sides = P.S === 0 && P.wb > 78 && r() < 0.6 ? [-land, land] : P.S === 0 ? [land, -land] : [land];
      for (const side of sides) { def.pit = Object.assign({}, def.pit, { side }); try { tr = F1.Tracks.build(def); } catch (e) { tr = null; fail = 'build: ' + e.message; continue; } if (pitClear(tr, P.S === 0 && side !== land ? 14 : 22)) break; tr = null; fail = 'pit lane'; } }
    if (!tr) return { fail };
    const N = tr.N, ds = tr.ds; { let t = 0; for (const c of C) t += c.th; tr.dir = Math.sign(t); }
    // (level until its own heights are set, below: the lap's shape is checked first)
    tr.z.fill(0); tr.dz.fill(0); tr.bank.fill(0);
    const st = Object.assign({}, G2.STYLES.city, { len: WANT.len, corners: [WANT.corners[0], 36], sep: 18 }), g = G2.verify({ tr, st, style: 'city', lv: 8, geomOnly: true }); if (!g.ok) return { fail: g.fails[0].split(':')[0], detail: g.fails.join(' | ') };
    // the heights at the corners, and the road's profile through them
    const zq = R(2.1, 2.9), top = F.range, zs = [], z = (n, v) => { if (F.nm(n)) zs.push([n, v]); }, slope = (a, h0, h1, len, g, late) => { const l = Math.min(len * 0.96, Math.abs(h1 - h0) / g), s0 = (len - l) * late, sa = F.nm(a).apex * lap.L; for (let s = 25; s < len - 24; s += 42) zs.push([Math.round(((want.rev ? sa - s : sa + s) + 2 * lap.L) % lap.L), lerp(h0, h1, clamp((s - s0) / l, 0, 1))]); };
    F.way = ((a, b) => { const x = F.nm(a), y = F.nm(b); return x && y ? (want.rev ? ((x.apex - y.apex + 1) % 1) : ((y.apex - x.apex + 1) % 1)) * lap.L : 0; });
    z('T1', F.z1); if (F.top === 'Qa') { if (F.nm('Qc')) z('Qc', top - 2.4); z('Qa', top - 1); } z('Qb', top + 0.4); z('E', F.zt);
    // (the climb at one even grade, as long as it takes, the street level before or after it; the descent the same)
    slope('T1', F.z1, top - (F.nm('Qc') ? 2.4 : 1), F.nm('Qc') ? F.way('T1', 'Qc') : F.up, R(0.078, 0.09), R(0.15, 0.8)); slope('Qb', top + 0.4, F.zt, F.dn, R(0.076, 0.09), R(0.3, 0.8));
    if (P.S === 2) { z('Sb', lerp(F.zt, 3.4, 0.6)); z('N1', 3.6); z('N2', 4.2); }
    z('t3', F.zt - (P.S === 2 ? 1.5 : 0.4)); z('t2', F.zt - (P.S === 2 ? 1 : 0.5)); z('t1', F.zt - 0.9); z('Ka', zq + 0.3); z('Kb', zq); z('B', zq); z('p1', zq - 0.2); z('p4', zq); if (P.S === 1 || P.S === 3) z('Sb', zq + 0.2); z('Ra', zq + 0.4); z('Rb', P.S === 0 ? zq + 1.6 : 4.2); if (P.S === 0) z('Sb', zq + 1.2); for (const c of ['i1', 'i2']) z(c, lerp(4.2, F.z1, clamp(F.way('Rb', c) / Math.max(1, F.way('Rb', 'T1')), 0, 1)));
    const pr = KIT.profile(tr, lap, zs), zr = pr.z, dz = new Float64Array(N), dd = new Float64Array(N); let zmin = 1e9, zmax = -1e9, gm = 0;
    for (let i = 0; i < N; i++) { const a = zr[(i - 1 + N) % N], b = zr[(i + 1) % N]; dz[i] = (b - a) / (2 * ds); dd[i] = (b - 2 * zr[i] + a) / (ds * ds); zmin = Math.min(zmin, zr[i]); zmax = Math.max(zmax, zr[i]); gm = Math.max(gm, Math.abs(dz[i])); }
    if (gm > 0.128) return { fail: 'gradient', detail: (gm * 100).toFixed(1) }; if (pr.lo < 0.3 || pr.hi > 3) return { fail: 'crest' }; if (zmax - zmin < 33) return { fail: 'height', detail: (zmax - zmin).toFixed(0) };
    tr.z = zr; tr.dz = dz; tr.ddz = KIT.smoothLoop(dd, 8 / ds); tr.waterY = null; tr.zline = null;
    // the tunnel: from past the corner at its one end to the braking zone before the quay
    { const a = P.S === 2 ? F.nm('N2') : F.nm('E'), b = F.nm('Ka'), W = f => ((f % 1) + 1) % 1; let s0 = (want.rev ? b.out : a.out) * lap.L + (want.rev ? 64 : 30), s1 = (want.rev ? a.in : b.in) * lap.L - (want.rev ? 34 : 72); void W; if (s1 < s0) return { fail: 'tunnel over the line' };
      if (s1 - s0 > WANT.tunnel[1]) { if (want.rev) s1 = s0 + WANT.tunnel[1]; else s0 = s1 - WANT.tunnel[1]; } if (s1 - s0 < WANT.tunnel[0]) return { fail: 'tunnel', detail: Math.round(s1 - s0) }; F.tun = [s0, s1]; }
    const tunnel = { i0: Math.round(F.tun[0] / ds), i1: Math.round(F.tun[1] / ds) }; for (let i = tunnel.i0; i <= tunnel.i1; i++) if (!isNaN(tr.pit.off[i % N])) return { fail: 'tunnel in the pits' };
    const sp = speeds(tr), sh = shoreOf(F, tr, r, xf, want.rev), T = landOf(F, tr, sh, r);
    for (let i = 0; i < N; i += 2) if (T.inland(tr.x[i], tr.y[i]) < tr.hwA[i] + 2.4) return { fail: 'in the water', detail: Math.round(i * ds) + ' ' + T.inland(tr.x[i], tr.y[i]).toFixed(1) };
    walls(tr, lap, sp.v, r, T.inland);
    for (const c of C) c.o = Object.assign({}, c.o, { bank: c.R < 40 ? 1.2 : 2 });
    tr.bank = KIT.camber(tr, lap, null); tr.H = T.H; tr.H2 = KIT.ground(tr, T.H, st.slope, st.slope); tr.lap = lap;
    // ---------- the town ----------
    const hb = harbourOf(F, sh, T, r, xf), plaza = (() => { const c = F.nm(F.top), i = Math.round(c.apex * N) % N, sd = c.th > 0 ? 1 : -1; return [tr.x[i] + tr.nx[i] * sd * 34, tr.y[i] + tr.ny[i] * sd * 34]; })();
    const site = { H: T.H, inland: T.inland, roads: [], net: null, piers: hb.piers, pierW: R(12, 18), pontoons: hb.pontoons, fingers: hb.fingers, plaza, townEdge: 900, rail: [], squares: [], xf: { toWorld: p => p, toLocal: (x, y) => [x, y] }, park: (x, y) => F1.TrackGen2.noise.fbm(x / 230, y / 230, T.s + 21, 2) < -0.42 && T.inland(x, y) > 60, sea: (x, y) => T.inland(x, y) < 0, shore: sh.line, rock: sh.rock };
    // The tunnel's own say (js/r3-tunnel.js of): the long one's low ceiling with beams; closed on both sides but for a gallery
    // over the water, and now and then a second, shorter one; its walls of light concrete panels.
    { const n = tunnel.i1 - tunnel.i0, m = Math.round(R(90, 170) / ds), a = Math.round(n * R(0.3, 0.46)); tunnel.low = true; tunnel.style = r() < 0.55 ? 'promenade' : 'cape'; tunnel.open = [[a, Math.min(n - Math.round(40 / ds), a + m)]]; if (n * ds > 420 && r() < 0.6) { const b = a + m + Math.round(R(30, 60) / ds), c = b + Math.round(R(36, 60) / ds); if (c < n - 30 / ds) tunnel.open.push([b, c]); } }
    const role = new Array(N).fill('street'); for (let i = tunnel.i0; i <= tunnel.i1; i++) role[i % N] = 'tunnel';
    const res = { def, tr, site, style: 'city', st, city: { buildings: [], roads: [] }, role, tunnel, features: [], character: null, harbour: { S: P.S, coast: P.G, form: P.M, rev: want.rev, down: want.down, top: want.top, beta: P.beta, marks: C.filter(c => c.name).map(c => ({ n: c.name, s: c.apex * lap.L })) } };
    if (!F1.roadOnly) {
      const net = streetsOf(F, tr, T, sh, r, want.rev); G2._city.roadMarks(net, T.s + 77);
      const kinds = e => (e.kind === 'coast' ? 'coast' : e.kind === 'boulevard' ? 'boulevard' : 'street');
      // (the lap's own streets are painted with plain dashes: no line of single studs, and no solid line for a kilometre)
      for (const m of new Set(net.edges.map(e => e.mark))) if (m.type < 0.18 || m.type >= 0.78) m.type = 0.2 + (m.type * 7.3 % 1) * 0.5;
      site.roads = net.edges.map(e => ({ pts: e.pts, w: e.w, kind: kinds(e), lap: !!e.lap, cls: e.cls === 0 ? 'primary' : e.cls === 1 ? 'secondary' : 'tertiary' }));
      const ids = new Map(), eid = new Map(); net.nodes.forEach((q, i) => ids.set(q, i)); net.edges.forEach((e, i) => eid.set(e, i));
      site.net = { nodes: net.nodes.map(q => ({ x: q.x, y: q.y, through: q.through && eid.has(q.through[0]) && eid.has(q.through[1]) ? [eid.get(q.through[0]), eid.get(q.through[1])] : null })), edges: net.edges.map(e => ({ a: ids.get(e.a), b: ids.get(e.b), pts: e.pts, w: e.w, cls: e.cls, lap: !!e.lap, mark: e.mark, zeb: e.zeb })) };
      site.own = houses(F, tr, T, sh, site, r, xf); let B = G2._city.cityBuildings(r, tr, site); site.open = site.own.open; site.quay = site.own.quay; site.stands = site.own.stands; site.pools = site.own.pools; site.own = null; if (B.length > 1650) { const far = b => { let d = Infinity; for (let i = 0; i < N; i += 8) d = Math.min(d, (tr.x[i] - b.poly[0][0]) ** 2 + (tr.y[i] - b.poly[0][1]) ** 2); return d; }; B = B.map(b => [far(b), b]).sort((p, q) => p[0] - q[0]).slice(0, 1650).map(p => p[1]); }
      res.city = { buildings: B, roads: site.roads };
    }
    tr.gen2 = res; res.info = { corners: tr.apexes.length, range: zmax - zmin, gMax: gm, t: sp.t, tries: F.tries, tunnel: F.tun[1] - F.tun[0], buildings: res.city.buildings.length };
    res.report = { ok: true, fails: [], info: res.info }; res.note = 'Street circuit round the harbour of a hillside town';
    return res;
  }

  // The town's streets: the lap's own first (their kerbs stand where its walls do), the others grown from them by the
  // tracer every harbour town uses (js/trackgen2.js roadSystem). No street opens on to the tunnel or the pit lane.
  function streetsOf(F, tr, T, sh, r, rev) {
    const N = tr.N, ds = tr.ds, QP = v => Math.round(v * 256) / 256; let cx = 0, cy = 0; for (let i = 0; i < N; i++) { cx += tr.x[i] / N; cy += tr.y[i] / N; }
    const near = (i, a, b) => { const s = i * ds; return a <= b ? s >= a && s <= b : s >= a || s <= b; }, seaA = Math.round(F.nm(rev ? 'Ra' : 'E').apex * N), seaB = Math.round(F.nm(rev ? 'E' : 'Ra').apex * N);
    const kind = i => { const sea = seaA < seaB ? i > seaA && i < seaB : i > seaA || i < seaB, shut = near(i, F.tun[0] - 12, F.tun[1] + 12) || !isNaN(tr.pit.off[i]); return (sea ? 'coast' : 'boulevard') + (shut ? '!' : ''); };
    const own = ({ addNode, addEdge }) => {
      // (cut where the kind of street changes, and at most every 260 m)
      const cuts = []; let last = -1e9; for (let i = 0; i < N; i++) if (i === 0 || kind(i) !== kind(i - 1) || (i - last) * ds > 260) { if (cuts.length && (i - last) * ds < 24) continue; if ((N - i) * ds < 24) break; cuts.push(i); last = i; }
      const nodes = cuts.map(i => Object.assign(addNode(QP(tr.x[i]), QP(tr.y[i])), { fix: 1 }));
      cuts.forEach((a, q) => {
        const b = q + 1 < cuts.length ? cuts[q + 1] : N, A = nodes[q], B = nodes[(q + 1) % nodes.length], pts = [[A.x, A.y]]; let w = 0, l = 0, i = a;
        for (let j = a + 1; j < b; j++) { l += ds; const kp = Math.abs(tr.kap[j]); if (l >= (kp > 1 / 40 ? 3 : kp > 1 / 140 ? 5 : 8) - 0.01 && (b - j) * ds > 2.5) { pts.push([QP(tr.x[j]), QP(tr.y[j])]); l = 0; i = j; } w += tr.hwA[j]; } void i;
        pts.push([B.x, B.y]); const kd = kind(Math.floor((a + b) / 2) % N); const e = addEdge(A, B, pts, Math.round((2 * w / Math.max(1, b - a - 1) + 1.9) * 2) / 2, 0, kd.replace('!', '')); e.lap = true; e.shut = kd.endsWith('!');
      });
      // (the old town on the rock: a ring of lanes on its top and the way up to it)
      if (sh.rock) {
        const k = sh.rock, ux = (k.b[0] - k.a[0]), uy = (k.b[1] - k.a[1]), l = Math.hypot(ux, uy), e = [ux / l, uy / l], c = [(k.a[0] + k.b[0]) / 2, (k.a[1] + k.b[1]) / 2], n = 12, rA = l * 0.5 + k.w * 0.06, rB = k.w * 0.24, at = t => [QP(c[0] + e[0] * rA * Math.cos(t) - e[1] * rB * Math.sin(t)), QP(c[1] + e[1] * rA * Math.cos(t) + e[0] * rB * Math.sin(t))];
        const ring = [0, 1, 2, 3].map(q => { const p = at(Math.PI * (1 + q / 2)); return Object.assign(addNode(p[0], p[1]), { fix: 1 }); });
        for (let q = 0; q < 4; q++) { const pts = [[ring[q].x, ring[q].y]]; for (let j = 1; j < n; j++) pts.push(at(Math.PI * (1 + (q + j / n) / 2))); const b = ring[(q + 1) % 4]; pts.push([b.x, b.y]); addEdge(ring[q], b, pts, 6, 1, 'street'); }
        let bn = null, bd = 1e9; for (const q of nodes) { const d = Math.hypot(q.x - ring[0].x, q.y - ring[0].y); if (d < bd) { bd = d; bn = q; } }
        const pts = [], m = Math.max(2, Math.round(bd / 12)); let ok = bd < 320; for (let j = 0; j <= m && ok; j++) { const t = j / m, x = QP(lerp(ring[0].x, bn.x, t)), y = QP(lerp(ring[0].y, bn.y, t)); if (T.inland(x, y) < 5) ok = false; pts.push([x, y]); } if (ok) addEdge(ring[0], bn, pts, 7, 1, 'street');
      }
    };
    return F1.TrackGen2._city.roadSystem(Object.assign({ Wb: 2 * cx, D: -cy / 0.3 }, T), r, 8, own);
  }

  const OPT = [
    { key: 'a', name: 'Start', values: [{ id: 'back', name: 'Behind the harbour', weight: 1.2 }, { id: 'quay', name: 'On the quay' }, { id: 'front', name: 'On the seafront', weight: 0.8 }, { id: 'side', name: 'By the marina' }, { id: 'back2', name: 'Behind the harbour, the other way', weight: 0.5 }, { id: 'quay2', name: 'On the quay, the other way', weight: 0.4 }, { id: 'front2', name: 'On the seafront, the other way', weight: 0.3 }, { id: 'side2', name: 'By the marina, the other way', weight: 0.4 }] },
    { key: 'c', name: 'Coast', values: [{ id: 'crook', name: 'Harbour in the corner', weight: 1 }, { id: 'bay', name: 'Round the bay', weight: 0.9 }, { id: 'cape', name: 'Round a cape', weight: 0.9 }] },
    { key: 'f', name: 'Shape', values: [{ id: 'slim', name: 'Slim', weight: 0.8 }, { id: 'broad', name: 'Broad', weight: 0.9 }, { id: 'switch', name: 'Switchbacks', weight: 1 }, { id: 'short', name: 'Short quay', weight: 0.9 }] },
    { key: 't', name: 'Tunnel', values: [{ id: 'short', name: 'Shorter' }, { id: 'medium', name: 'Long' }, { id: 'long', name: 'Longest' }] },
    { key: 'h', name: 'Hill', values: [{ id: 'low', name: 'Lower' }, { id: 'medium', name: 'Medium' }, { id: 'high', name: 'Higher' }] },
  ];
  F1.TrackGen3.register('city', { title: 'Harbour City', about: 'An old harbour town on a hillside: a climb, a hairpin, a long tunnel by the sea.', options: OPT, lv: 13, from: 13, attempt, chosen: (seed, set, key) => { const p = planOf(seed, set, 0); return key === 'a' ? p.start + (p.rev ? 4 : 0) : key === 'c' ? p.coast : key === 'f' ? p.form : F1.TrackGen3.option('city', seed, set, key); }, names: { suf: ['Harbour Circuit', 'Street Circuit', 'Riviera Circuit', 'Marina Circuit'], regions: ['Riviera Coast', 'Harbour Coast', 'Corniche', 'Bay Province'], kind: 'Street circuit through a harbour town' } });
  F1.TrackHarbour = { WANT, layLap, designOf, findLap, attempt };
})(typeof window !== 'undefined' ? window : globalThis);
