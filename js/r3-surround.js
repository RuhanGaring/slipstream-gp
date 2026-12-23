// Draws what js/surround.js sets out round a circuit of layout 12: the barrier in its pieces, the lines behind it, the
// paved ground, the things that stand on it, the poles and their wires. Called from js/render3d.js buildTrackG.
//
// Everything here is instanced or merged by squares of the map, one material a square where it can be: some 300 barrier
// pieces and a few hundred things cost fewer draws than the ribbons of the layouts before.
(function (G) {
  'use strict';
  const F1 = G.F1, U = F1.U, Tracks = F1.Tracks, mod = (k, n) => ((k % n) + n) % n;

  // ---------- the barrier ----------
  // X: js/render3d.js's own tools (KB: is this kit asset there; its materials; its drawn walls for when it is not)
  function* walls(root, tr, W2, GFX, X) {
    const S = tr.s12, N = tr.N, K = F1.Kit, GRAVEL = F1.SURF.GRAVEL, jobs = new Map(), r = F1.Surround.stream(tr.id, 'barrier looks'), ends = [], blocks = [];
    // (runs of one asset and one print go to the kit together: a draw a square of the map, not one a piece)
    const run = (asset, pts, o) => { const key = asset + '|' + (o && o.slot != null ? o.slot : '') + '|' + (o && o.belt ? 'b' : ''); (jobs.get(key) || jobs.set(key, { asset, o: o || {}, list: [] }).get(key)).list.push(pts); };
    // (points along the lap at the distances of `d` from sample i0; lift: on top of a wall. Past the level ground: on the ground)
    const line = (sd, i0, n, dOf, lift, free) => { const sg = sd ? 1 : -1, out = []; for (let e = 0; e <= n; e++) { const k = mod(i0 + e, N), d = dOf(e, k), x = tr.x[k] + tr.nx[k] * sg * d, z = tr.y[k] + tr.ny[k] * sg * d; out.push({ x, z, y: (free ? Tracks.groundAt(tr, x, z) : Tracks.surfZ(tr, k, sg * d)) + (lift || 0), fx: -tr.nx[k] * sg, fz: -tr.ny[k] * sg }); } return out; };
    // the kinds a circuit uses: two or three beams, plain or stepped concrete, belted tyres or bare ones
    const beam = r.yes(0.7) ? 'armco_double' : 'armco_triple', beam2 = beam === 'armco_double' ? 'armco_triple' : 'armco_double', conc = r.yes(0.75) ? 'concrete_vertical' : 'concrete_jersey', band = r.yes(0.4);
    const wallH = 1.1, pieces = [];
    for (const sd of [0, 1]) {
      const sg = sd ? 1 : -1, W = S.walls[sd], FN = S.fences[sd]; let sponsor = 0;
      W.forEach((p, x) => {
        // the stretches of the piece that are not the garages' own walls
        const d = p.lap || p.d, lead = p.lead || 0, n = p.i1 - p.i0 + lead, a0 = p.i0 - lead; let a = -1;
        for (let e = 0; e <= n + 1; e++) {
          const on = e <= n && !X.skip(sd, mod(a0 + e, N)); if (on && a < 0) a = e; if (on || a < 0) continue; const b = Math.min(n, e - 1), f = a; a = -1; if (b - f < 1) continue;
          const slow = X.slowNear[mod(a0 + ((f + b) >> 1), N)], gravel = tr.runT[sd][mod(a0 + ((f + b) >> 1), N)] === GRAVEL, L = (g, lift) => line(sd, a0 + f, b - f, (q, k) => d[f + q] + g, lift);
          pieces.push({ sd, i0: a0 + f, n: b - f, d: d.slice ? Array.from(d).slice(f, b + 1) : d, kind: p.kind });
          if (p.kind === 'concrete') {
            const s = mod(a0 + f, N) * tr.ds, main = s < 230 || s > tr.L - 300, ad = X.KB('concrete_vertical_ad') && (main ? (sponsor++ % 3 < 2) : X.branded && slow && r.yes(0.4));
            if (ad) run('concrete_vertical_ad', L(0.45), { slot: X.adPal[Math.floor(r.r() * X.adPal.length)] });
            else if (X.KB(conc)) run(conc === 'concrete_vertical' && slow ? 'concrete_vertical_scuff' : conc, L(0.45));
            else X.wallRun(X.conc, tr, a0 + f, a0 + b, k => sg * (d[f + mod(k - a0 - f, N)] + 0.45), -0.07, 1.05, 8, 1.12, 0.55);
          } else if (p.kind === 'tecpro') {
            if (X.KB('tecpro')) run(p.hit && X.KB('tecpro_2row') ? 'tecpro_2row' : 'tecpro', L(0.45)); else X.wallRun(X.tp, tr, a0 + f, a0 + b, k => sg * (d[f + mod(k - a0 - f, N)] + 0.45), -0.07, 1.2, 3, 1.27, 0.6, undefined, true);
          } else {
            // tyres stand in front of a rail; their face where the race has the barrier's (js/race.js barrierFace)
            const ty = p.kind === 'tyre', back = ty ? (gravel ? 0.75 : 1.6) : 0.45, name = !ty && p.alt ? beam2 : beam;
            if (ty) { const t = p.hit ? (band ? 'tyre_wall_belted_ad' : 'tyre_wall_belted') : 'tyre_wall', g = gravel ? -0.5 : 0.4; if (X.KB(t)) run(t, L(g), t === 'tyre_wall_belted_ad' ? { belt: 1 } : null); else { X.wallRun(X.tyr, tr, a0 + f, a0 + b, k => sg * (d[f + mod(k - a0 - f, N)] + g), -0.05, 1.6, 4, 1, 0.9); X.wallRun(X.belt, tr, a0 + f, a0 + b, k => sg * (d[f + mod(k - a0 - f, N)] + g - 0.03), -0.02, 1.55, 3, 1.9, 0); } }
            if (X.KB(name)) { if (!ty && X.branded && slow && X.KB('armco_double_ad') && r.yes(0.35)) run('armco_double_ad', L(back), { slot: X.adPal[Math.floor(r.r() * X.adPal.length)] }); else run(name, L(back)); }
            else X.wallRun(X.arm, tr, a0 + f, a0 + b, k => sg * (d[f + mod(k - a0 - f, N)] + back), 0.42, 0.95, 4, 0.53, 0);
            // (a rail that stops short of the next one ends in a rounded end piece)
            const last = b === n && p.step > 1, first = f === 0 && lead; for (const q of [first ? 0 : -1, last ? b - f : -1]) if (q >= 0) { const P = L(back), v = P[q], w = P[q ? q - 1 : 1]; ends.push({ x: v.x, y: v.y, z: v.z, h: K && K.heading ? K.heading(v.x - w.x, v.z - w.z) : 0, s: 1, right: (v.x - w.x) * v.fz - (v.z - w.z) * v.fx > 0 }); }
          }
          // the debris fence, on a wall's top or behind a rail
          let c = -1; const at = q => FN.F[mod(a0 + q, N)];
          for (let q = f; q <= b + 1; q++) {
            const o = q <= b && (q >= lead ? at(q) : 0); if (o && c < 0) c = q; if (o || c < 0) continue; const z = Math.min(b, q), c0 = c; c = -1; if ((z - c0) * tr.ds < 5) continue;
            const tall = FN.tall[mod(a0 + ((c0 + z) >> 1), N)], top = p.kind === 'concrete' && conc === 'concrete_vertical', g = top ? 0.6 : p.kind === 'tecpro' ? 2.4 : p.kind === 'tyre' ? 2.7 : 1.5, P = line(sd, a0 + c0, z - c0, (e2, k) => d[c0 + e2] + g, top ? wallH : 0), name = top ? 'debris_fence_25' : tall ? 'debris_fence_37' : 'debris_fence_33';
            if (X.KB(name)) run(name, P, { fence: 1 }); else X.wallRun(X.fen, tr, a0 + c0, a0 + z, k => sg * (d[c0 + mod(k - a0 - c0, N)] + g), top ? 1.1 : 0, top ? 3.6 : 3.3, 1.6, 1.6, 0);
          }
        }
      });
    }
    // the lines behind the first
    for (const q of S.second) {
      const P = line(q.side, q.i0, q.n, e => q.d[e], 0, true);
      if (q.kind === 'armco') { const nm = q.old ? 'armco_double' : beam; if (X.KB(nm)) run(nm, P); for (const e of [0, P.length - 1]) { const v = P[e], w = P[e ? e - 1 : 1]; ends.push({ x: v.x, y: v.y, z: v.z, h: K && K.heading ? K.heading(v.x - w.x, v.z - w.z) : 0, s: 1, right: (v.x - w.x) * v.fz - (v.z - w.z) * v.fx > 0 }); } }
      else if (q.kind === 'concrete') { if (X.KB('concrete_jersey')) run('concrete_jersey', P); }
      else if (q.kind === 'fence') { if (X.KB('debris_fence_25')) run('debris_fence_25', P, { fence: 1 }); }
      else if (q.kind === 'tyre') { if (X.KB('tyre_wall')) run('tyre_wall', P); }
      else { let left = 0; for (let e = 0; e + 1 < P.length; e++) { const a = P[e], b = P[e + 1], l = Math.hypot(b.x - a.x, b.z - a.z); left -= l; if (left > 0) continue; const w = q.kind === 'water'; left = w ? 2.15 : 1.9 + r.r() * 0.5; blocks.push({ a: w ? 'water_barrier' : 'concrete_block', x: a.x, y: a.y, z: a.z, h: K && K.heading ? K.heading(b.x - a.x, b.z - a.z) + (w ? 0 : (r.r() - 0.5) * 0.12) : 0, v: Math.floor(r.r() * 2) }); } }
    }
    if (!K) return;
    for (const { asset, o, list } of jobs.values()) {
      const opt = { seed: 17, cell: GFX.lite ? 260 : 190 };
      if (o.slot != null) opt.adMat = X.slotMat(o.slot); if (o.belt) opt.adMat = X.beltMat(); if (o.fence) { opt.adMat = X.fence(); opt.adCast = false; }
      yield* K.runsG(root, asset, list, opt);
    }
    if (ends.length && X.KB('armco_end')) K.instances(root, 'armco_end', ends.map(e => (e.right ? e : Object.assign({}, e, { s: [1, 1, -1] }))), { cell: 240, far: 260, cast: false });
    if (blocks.length && X.KB('concrete_block')) K.merge(root, blocks, { cell: 300, far: 420 });
  }

  F1.R3Surround = { walls };
})(typeof window !== 'undefined' ? window : globalThis);
