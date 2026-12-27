// The surroundings of the twelfth layout (2026-12-23): what stands along a generated circuit, each side of the road on
// its own, as nine surveyed real circuits have it (E:/f1/env/realenv/REPORT.md, rules 1 to 11).
//
// Why: against those nine, 23 to 28 of 28 measures gave a generated lap away. Its barrier was one smooth line at an even
// distance, of one kind for hundreds of metres; left and right were mirror images; nothing stood behind the barrier but
// grass and evenly thrown trees; no yard, no second rail, no lane out. On a real circuit every hundred metres of a side
// is something: a stand, a yard, a wood, a bank, or nothing at all, and it changes there and not opposite.
//
// Order of work, all of it on plain data (js/r3-surround.js and js/render3d.js draw it):
//   1. begin()  before the ground is cut: the circuit's own character, the zones of each side, the barrier's line in
//               straight pieces with their kinds, openings and second lines, the shelf and the banks behind it
//   2. plan()   once the ground is there: stands, yards, service roads, buildings, woods, props, poles and boards
// Everything is drawn from streams of its own, by the circuit's id and the part's name: nothing here moves a number any
// older layout draws. Only circuits of layout 12 and later come here (js/circuitkit.js build).
//
// Coordinates as everywhere in the generators: metres, x right, y down. side 0 is the left of the road, 1 the right.
(function simModule(G) {
  'use strict';
  (G.F1simMods = G.F1simMods || []).push(simModule);
  const F1 = G.F1, U = F1.U;
  const GRASS = 3, TARMAC = 2, GRAVEL = 4;

  // ---------- random streams ----------
  function stream(id, name) {
    let h = 2166136261; for (const ch of id + '|' + name) h = Math.imul(h ^ ch.charCodeAt(0), 16777619) >>> 0;
    const r = U.rng(h % 2147483646 + 1); for (let k = 0; k < 5; k++) r();
    const gauss = () => Math.sqrt(-2 * Math.log(Math.max(1e-9, r()))) * Math.cos(6.2831853 * r());
    return {
      r, R: (a, b) => a + (b - a) * r(), yes: p => r() < p, sign: () => (r() < 0.5 ? -1 : 1),
      // (log-normal: half the draws above m, a few far above it, as counts and lengths on real circuits spread)
      ln: (m, s, lo, hi) => U.clamp(m * Math.exp(s * gauss()), lo == null ? 0 : lo, hi == null ? 1e9 : hi),
      pick: W => { let t = 0; for (const k in W) t += W[k]; t *= r(); for (const k in W) { t -= W[k]; if (t < 0) return k; } return Object.keys(W)[0]; },
      of: A => A[Math.min(A.length - 1, Math.floor(r() * A.length))],
    };
  }

  // ---------- the places ----------
  // share of the two sides each kind of zone takes; rail: the barrier's kinds away from the impact zones; base: how far
  // the barrier stands on a straight (m); shelf, bank: how the ground leaves the barrier; wood: the recipes a circuit's
  // woods are drawn from (js/r3-eztree.js variant names, the main kind first)
  const DECID = [['beech', 'oak_large', 'ash'], ['oak_large', 'ash', 'lime'], ['ash', 'lime', 'oak_young'], ['lime', 'beech', 'plane'], ['plane', 'lime', 'ash'], ['oak_young', 'beech', 'scots_pine'], ['beech', 'spruce_large', 'oak_large']];
  const CONIF = [['spruce_large', 'fir', 'beech'], ['fir', 'spruce_large', 'oak_young'], ['scots_pine', 'oak_young', 'spruce_large'], ['spruce_large', 'scots_pine', 'ash'], ['scots_pine', 'fir', 'beech']];
  const PLACE = {
    park: { z: { stand: 0.15, yard: 0.12, build: 0.06, wood: 0.2, trees: 0.14 }, rail: { armco: 6, concrete: 2.4, tyre: 0.6 }, base: 6.5, land: 1, wood: DECID },
    classic: { z: { stand: 0.07, yard: 0.115, build: 0.07, wood: 0.11, trees: 0.14 }, rail: { armco: 7, concrete: 1.8, tyre: 1 }, base: 6, land: 0.8, wood: DECID },
    mountain: { z: { stand: 0.09, yard: 0.1, build: 0.05, wood: 0.34, trees: 0.12 }, rail: { armco: 6, concrete: 2.2, tyre: 0.6 }, base: 5, land: 1.5, wood: CONIF },
    modern: { z: { stand: 0.17, yard: 0.17, build: 0.07, wood: 0, trees: 0.08 }, rail: { concrete: 5, armco: 3, tecpro: 0.8 }, base: 9, land: 0.45, wood: [['palm']] },
    airfield: { z: { stand: 0.09, yard: 0.15, build: 0.08, wood: 0.03, trees: 0.07 }, rail: { armco: 5, concrete: 2.6, tyre: 1.4 }, base: 8, land: 0.3, wood: DECID },
    dunes: { z: { stand: 0.07, yard: 0.1, build: 0.05, wood: 0.04, trees: 0.06 }, rail: { armco: 7, concrete: 1.4, tyre: 0.8 }, base: 5.5, land: 1.3, wood: [['scots_pine', 'oak_young', 'fir'], ['scots_pine', 'ash', 'oak_young']] },
    forest: { z: { stand: 0.09, yard: 0.1, build: 0.05, wood: 0.38, trees: 0.12 }, rail: { armco: 7, concrete: 1.8, tyre: 0.6 }, base: 5, land: 1.1, wood: CONIF.concat(DECID.slice(0, 2)) },
    lakeside: { z: { stand: 0.13, yard: 0.115, build: 0.07, wood: 0.24, trees: 0.14 }, rail: { armco: 6, concrete: 2.4, tyre: 0.6 }, base: 6, land: 0.9, wood: [CONIF[0], CONIF[3], CONIF[4], DECID[6], DECID[5]] },
  };

  // What sets one circuit of a place apart from the next: how much of everything it has (the real ones differ by five to
  // thirty times in boards, cabins and lorries a kilometre), how far its barrier stands, how old it is.
  function character(tr, q) {
    const r = stream(tr.id, 'character'), P = PLACE[q.place] || PLACE.park, old = q.era === 0 ? 1 : q.era === 1 ? 0.5 : 0;
    const f = s => r.ln(1, s, 0.35, 2.8);
    const z = {}; for (const k in P.z) z[k] = P.z[k] * r.ln(1, 0.22, 0.65, 1.5);
    return {
      place: q.place, P, era: q.era, old, z, base: P.base * r.ln(1, 0.18, 0.75, 1.4) * (old ? 0.92 : 1.05), rail: Object.fromEntries(Object.entries(P.rail).map(([k, v]) => [k, v * r.ln(1, 0.5, 0.35, 3)])),
      jump: r.ln(9, 0.18, 7.2, 12), open: r.ln(0.95, 0.35, 0.5, 1.7), fence: r.R(0.48, 0.86), second: r.R(0.19, 0.29),
      boards: r.ln(8, 0.55, 3, 16), cabins: r.ln(10, 0.6, 4, 30), trucks: r.ln(6, 0.5, 2.5, 14), poles: r.ln(11, 0.45, 5.5, 22), flags: r.ln(3, 0.7, 0, 10), cranes: r.R(0.9, 2.6), clutter: f(0.5),
      service: [r.R(0.24, 0.45), r.R(0.34, 0.48)], land: P.land * r.ln(1, 0.25, 0.6, 1.7), wood: r.of(P.wood), standKind: r.pick(old ? { open: 4, roof: 4, canopy: 1 } : { open: 3, roof: 4, canopy: 2 }), paint: r.of(['white', 'grey', 'green', 'cream', 'blue']),
    };
  }

  // ---------- helpers over the lap ----------
  const mod = (k, N) => ((k % N) + N) % N;
  // metres beyond the barrier of whatever part of the lap is nearest (negative: on the circuit's side of one)
  function clear(tr, x, y, reach) {
    let m = reach || 90; const half = tr.ds * 0.5 + 0.6;
    tr.hash.near(x, y, (reach || 90) + 70, i => {
      const dx = x - tr.x[i], dy = y - tr.y[i], a = Math.abs(dx * tr.tx[i] + dy * tr.ty[i]) - half; if (a > m) return;
      const d = dx * tr.nx[i] + dy * tr.ny[i], sd = d > 0 ? 1 : 0, b = Math.abs(d) - Math.max(tr.barr[sd][i], sd === tr.s12.ps && !isNaN(tr.pit.off[i]) ? Math.abs(tr.pit.off[i]) + tr.pit.lane / 2 + 1 : 0);
      const e = a <= 0 ? b : b <= 0 ? a : Math.sqrt(a * a + b * b); if (e < m) m = e;
    });
    return m;
  }
  const inside = U.inside;
  const at = (tr, side, i, d) => { const sg = side ? 1 : -1, k = mod(i, tr.N); return [tr.x[k] + tr.nx[k] * sg * d, tr.y[k] + tr.ny[k] * sg * d]; };

  // ---------- 1. the zones ----------
  // Each side cut into stretches with one thing on them, in bins of 10 m. Stands stand where cars brake and turn slowly,
  // yards beside the stands and near the public road, buildings by the paddock, woods on the steep ground and where the
  // old woods were; what is left is open grass. Nothing begins or ends opposite where something else does.
  function zones(tr, q, ch) {
    const r = stream(tr.id, 'zones'), nb = Math.round(tr.L / 10), N = tr.N, ps = q.ps, Z = [new Array(nb).fill(''), new Array(nb).fill('')], id = [new Int16Array(nb), new Int16Array(nb)], list = [[], []];
    const ib = b => mod(Math.round((b + 0.5) * 10 / tr.ds), N), ab = s => mod(Math.floor(s / 10), nb);
    // free: metres of ground behind the barrier before another part of the lap, the water or the cliff; steep: its slope
    const free = [new Float32Array(nb), new Float32Array(nb)], steep = [new Float32Array(nb), new Float32Array(nb)], wood = [new Uint8Array(nb), new Uint8Array(nb)], kp = new Float32Array(nb), gate = [new Uint8Array(nb), new Uint8Array(nb)];
    const wet = (x, y) => q.water.some(w => inside(w.poly, x, y) && tr.H(x, y) < w.z + 0.4);
    for (let b = 0; b < nb; b++) for (const sd of [0, 1]) {
      const i = ib(b), sg = sd ? 1 : -1, B = tr.barr[sd][i]; let f = 170;
      tr.hash.near(tr.x[i], tr.y[i], 230, j => { const sep = Math.min(Math.abs(i - j), N - Math.abs(i - j)) * tr.ds; if (sep < 100) return; const dx = tr.x[j] - tr.x[i], dy = tr.y[j] - tr.y[i]; if (Math.abs(dx * tr.tx[i] + dy * tr.ty[i]) > 25) return; const l = (dx * tr.nx[i] + dy * tr.ny[i]) * sg; if (l > 0) f = Math.min(f, l - B - 14); });
      for (let d = 12; d < f; d += 12) { const p = at(tr, sd, i, B + d); if (wet(p[0], p[1])) { f = d - 8; break; } }
      free[sd][b] = f; kp[b] = tr.kap[i];
      const p = at(tr, sd, i, B + 8), p2 = at(tr, sd, i, B + 48); steep[sd][b] = (tr.H(p2[0], p2[1]) - tr.H(p[0], p[1])) / 40;
      const m = at(tr, sd, i, B + 34); wood[sd][b] = q.woods.some(w => inside(w, m[0], m[1])) ? 1 : 0; gate[sd][b] = q.roads.some(o => o.some(e => Math.hypot(e[0] - m[0], e[1] - m[1]) < 90)) ? 1 : 0;
    }
    // the pit side of the start straight belongs to the paddock
    for (let b = 0; b < nb; b++) { const i = ib(b), s = b * 10; if (!isNaN(tr.pit.off[i]) || s > tr.L - 330 || s < 150) Z[ps][b] = 'pit'; }
    let nz = 0;
    const lay = (sd, k, b0, n, o) => {
      // (only on what is still empty, clear of the ends of what stands opposite)
      let a = b0, e = b0 + n; const free1 = b => !Z[sd][mod(b, nb)]; while (a < e && !free1(a)) a++; while (e > a && !free1(e - 1)) e--; for (let b = a; b < e; b++) if (!free1(b)) { if (b - a > e - b) e = b; else a = b + 1; }
      const cutAt = b => Z[1 - sd][mod(b, nb)] !== Z[1 - sd][mod(b - 1, nb)] && Z[1 - sd][mod(b, nb)] !== 'pit';
      for (let t = 0; t < 4 && [a - 1, a, a + 1].some(cutAt); t++) a++; for (let t = 0; t < 4 && [e - 1, e, e + 1].some(cutAt); t++) e--;
      const need = (o && o.min) || 4; if (e - a < need) return null;
      // (two of one kind end to end are one long one: a gap between them)
      if (Z[sd][mod(a - 1, nb)] === k) a += 3; if (Z[sd][mod(e, nb)] === k) e -= 3; if (e - a < need) return null;
      nz++; const z = Object.assign({ k, side: sd, a, n: e - a, id: nz }, o || {}); for (let b = a; b < e; b++) { Z[sd][mod(b, nb)] = k; id[sd][mod(b, nb)] = nz; } list[sd].push(z); return z;
    };
    const roomFor = (sd, b0, n, w) => { let ok = 0; for (let b = b0; b < b0 + n; b++) if (free[sd][mod(b, nb)] >= w) ok++; return ok >= n * 0.9; };
    const total = 2 * nb, used = {}; let left = ch.z;
    // stands: the main one opposite the pits, then the slow corners by how long the way to them is
    const opp = 1 - ps, n0 = Math.round(r.R(13, 27)), z0 = lay(opp, 'stand', nb - Math.round(r.R(6, 17)), n0, { main: 1 }); used.stand = z0 ? z0.n : 0;
    const C = q.lap.corners, sites = [];
    C.forEach((c, k) => { const pr = C[(k + C.length - 1) % C.length], g = mod(c.in - pr.out, 1) * tr.L; sites.push({ c, g, v: U.clamp(g / 500, 0.1, 1) * 1.2 + U.clamp((110 - c.R) / 80, 0, 1) + r.r() * 0.9 }); });
    sites.sort((a, b) => b.v - a.v);
    for (const o of sites) {
      if (used.stand >= left.stand * total) break;
      const os = o.c.th > 0 ? 0 : 1, sd = r.yes(0.68) ? os : 1 - os, n = Math.round(r.ln(11, 0.4, 6, 24)), s = sd === os ? o.c.in * tr.L - r.R(20, 110) : o.c.in * tr.L + r.R(-60, 20), b0 = ab(s);
      if (!roomFor(sd, b0, n, 34)) continue; const z = lay(sd, 'stand', b0, n, { corner: 1, min: 5 }); if (z) used.stand += z.n;
    }
    // the rest, each where it has the best reason to be (a draw of its own keeps it from being always the same reason)
    const why = {
      yard: (sd, b) => (free[sd][b] < 45 || Math.abs(steep[sd][b]) > 0.16 ? -9 : 0) + gate[sd][b] * 0.8 + ([-6, 6].some(e => Z[sd][mod(b + e, nb)] === 'stand') ? 1.1 : 0) + (Math.abs(kp[b]) > 1 / 300 ? 0.3 : 0),
      build: (sd, b) => (free[sd][b] < 42 || Math.abs(steep[sd][b]) > 0.2 ? -9 : 0) + gate[sd][b] * 0.9 + (b < 60 || b > nb - 60 ? 0.5 : 0) + ([-7, 7].some(e => Z[sd][mod(b + e, nb)] === 'yard') ? 0.6 : 0),
      wood: (sd, b) => (free[sd][b] < 26 ? -9 : 0) + wood[sd][b] * 1.6 + U.clamp((Math.abs(steep[sd][b]) - 0.06) * 6, 0, 1),
      trees: (sd, b) => (free[sd][b] < 18 ? -9 : 0) + wood[sd][b] * 0.5,
    };
    const len = { yard: [8, 0.38, 5, 15], build: [8, 0.4, 5, 16], wood: [12, 0.6, 5, 46], trees: [9, 0.5, 4, 22] };
    for (const k of ['yard', 'build', 'wood', 'trees']) {
      used[k] = 0; const want = left[k] * total, nearO = (sd, b) => (Z[1 - sd][mod(b, nb)] === k ? 1 : 0);
      for (let t = 0; t < 90 && used[k] < want; t++) {
        let best = null; const n = Math.round(r.ln(...len[k]));
        for (let c = 0; c < 14; c++) { const sd = r.yes(0.5) ? 1 : 0, b = Math.floor(r.r() * nb); if (Z[sd][b]) { continue; } const v = why[k](sd, b) - 1.6 * nearO(sd, b) + r.r() * 1.2; if (v > -5 && (!best || v > best[0])) best = [v, sd, b]; }
        if (!best) continue; const [, sd, b] = best, b0 = b - Math.floor(n / 2);
        if (!roomFor(sd, b0, n, k === 'wood' ? 26 : k === 'trees' ? 18 : 42)) continue; const z = lay(sd, k, b0, n, k === 'yard' || k === 'build' ? { min: 5 } : null); if (z) used[k] += z.n;
      }
    }
    // what is left over is open; the slivers go to it too
    for (const sd of [0, 1]) { let b = 0; while (b < nb && Z[sd][b] === Z[sd][mod(b - 1, nb)] && id[sd][b] === id[sd][mod(b - 1, nb)]) b++; for (let t = 0, a = b; t < nb;) { let n = 1; while (t + n < nb && !Z[sd][mod(a, nb)] && !Z[sd][mod(a + n, nb)]) n++; if (!Z[sd][mod(a, nb)]) { list[sd].push({ k: 'open', side: sd, a, n, id: ++nz }); for (let e = 0; e < n; e++) id[sd][mod(a + e, nb)] = nz; } a += n; t += n; } }
    for (const sd of [0, 1]) for (const z of list[sd]) { z.a = mod(z.a, nb); z.s0 = z.a * 10; z.len = z.n * 10; }
    return { nb, Z, id, list, free, steep, wood, gate, ib };
  }

  // ---------- 2. the barrier ----------
  // Straight pieces, each a rail or a wall put up in one go: 30 to 120 m on a straight, 12 to 40 in a corner. A piece
  // draws slowly in toward the road and the next begins one or two metres further out (so a car sliding along it never
  // meets an end); the larger steps are the ways through, the next piece begun behind the end of the last. Outside a
  // corner the line opens at 8 to 20 degrees to its deepest a little past the apex and closes again at 9 to 16.
  function line(tr, q, ch, Z) {
    const r = stream(tr.id, 'line'), N = tr.N, ds = tr.ds, ms = m => Math.round(m / ds), ps = q.ps, hw = tr.hwA, kap = tr.kap, C = q.lap.corners, out = { walls: [[], []], openings: [], deep: [], fix: null };
    const modern = q.place === 'modern', oldB = [Float64Array.from(tr.barr[0]), Float64Array.from(tr.barr[1])], W0 = [Float64Array.from(tr.runW[0]), Float64Array.from(tr.runW[1])];
    const fix = new Uint8Array(N), lane = new Float64Array(N).fill(-1e9);
    for (let i = 0; i < N; i++) if (!isNaN(tr.pit.off[i])) { fix[i] = 1; lane[i] = Math.abs(tr.pit.off[i]) + tr.pit.lane / 2 + 1; }
    { const m = 0.25 * ds; for (let p = 0; p < 2; p++) { for (let i = 0; i < N; i++) { const j = (i + 1) % N; if (!fix[j]) lane[j] = Math.max(lane[j], lane[i] - m); } for (let i = N - 1; i >= 0; i--) { const j = (i + 1) % N; if (!fix[i]) lane[i] = Math.max(lane[i], lane[j] - m); } } }
    const kmax = new Float64Array(N); { const w = ms(14); for (let i = 0; i < N; i++) { let m = 0; for (let e = -w; e <= w; e += 2) m = Math.max(m, Math.abs(kap[mod(i + e, N)])); kmax[i] = m; } }
    for (const sd of [0, 1]) {
      const sg = sd ? 1 : -1, kerb = sd ? tr.kerbR : tr.kerbL, lo = new Float64Array(N), hi = new Float64Array(N), T = new Float64Array(N), B = tr.barr[sd], wedge = new Uint8Array(N), imp = new Uint8Array(N);
      // how near and how far it may stand
      for (let i = 0; i < N; i++) {
        let l = hw[i] + (kerb[i] ? tr.kerbW : 0) + 2.5, h = 68, c = 0; for (let e = -3; e <= 3; e++) c = Math.max(c, kap[mod(i + e, N)] * sg); if (c > 1e-4) h = Math.min(h, 0.65 / c);
        tr.hash.near(tr.x[i], tr.y[i], 160, j => {
          const a = Math.min(Math.abs(i - j), N - Math.abs(i - j)) * ds; if (a < 30) return; const dx = tr.x[j] - tr.x[i], dy = tr.y[j] - tr.y[i], d = Math.hypot(dx, dy); if (a < 120 && d > a * 0.75) return;
          if (Math.abs(dx * tr.tx[i] + dy * tr.ty[i]) > 25) return; const lat = (dx * tr.nx[i] + dy * tr.ny[i]) * sg; if (lat > 0) h = Math.min(h, lat / 2 - 1.2);
        });
        h = Math.max(h, hw[i] + 1.2); l = Math.min(l, h); if (sd === ps && lane[i] > 0) { l = Math.max(l, Math.min(lane[i], fix[i] ? 1e9 : Math.max(h, l))); h = Math.max(h, l); }
        lo[i] = l; hi[i] = h;
      }
      // straights: a distance of its own every 70 to 250 m
      { let i = 0; while (i < N) { const n = Math.min(N - i, ms(r.ln(130, 0.45, 60, 280))), g = r.ln(ch.base, 0.42, 3.2, 17); for (let e = 0; e < n; e++) T[i + e] = hw[i + e] + g; i += n; } }
      // corners: the inside by how fast it is, the outside a wedge as deep as its run-off was laid out, each its own
      C.forEach((c, k) => {
        const i0 = Math.round(c.in * N), ia = Math.round(c.apex * N), n = Math.round(mod(c.out - c.in, 1) * N), os = c.th > 0 ? 0 : 1, fast = c.R >= 120, D0 = (() => { let m = 0; for (let e = -ms(10); e <= n + ms(20); e++) { const j = mod(i0 + e, N); m = Math.max(m, oldB[sd][j] - hw[j]); } return m; })();
        if (sd !== os) {
          const g = modern ? r.ln(fast ? 19 : 15, 0.25, 11, 28) : fast ? r.ln(6, 0.35, 3.8, 11) : r.ln(11, 0.42, 5, 22);
          for (let e = -ms(20); e <= n + ms(10); e++) { const j = mod(i0 + e, N); T[j] = hw[j] + g; } return;
        }
        const t = tr.runT[sd][mod(ia, N)], cls = t === TARMAC ? 'rebuilt' : t === GRAVEL ? 'trap' : 'plain'; let D = D0 * r.ln(1, 0.36, 0.72, 2.1);
        if (cls === 'plain') D = fast ? r.ln(8, 0.35, 5, 17) : Math.max(r.ln(13, 0.3, 9, 24), D0 * 0.8);
        D = Math.min(D, 70); const deep = ia + ms(r.R(0, Math.min(60, 12 + 0.5 * n * ds))), up = Math.tan(r.R(9, 19) * Math.PI / 180), dn = Math.tan(r.R(9.5, 15) * Math.PI / 180);
        out.deep.push({ k, side: sd, i: mod(deep, N), D, cls });
        for (let e = 0; ; e++) { const v = D - e * ds * up; if (v < 2 || e > N / 3) break; const j = mod(deep - e, N); if (hw[j] + v > T[j]) { T[j] = hw[j] + v; if (v > 9) wedge[j] = 1; } }
        for (let e = 0; ; e++) { const v = D - e * ds * dn; if (v < 2 || e > N / 3) break; const j = mod(deep + e, N); if (hw[j] + v > T[j]) { T[j] = hw[j] + v; if (v > 9) wedge[j] = 1; } }
        if (cls !== 'plain' && c.R < 130) { const a = ms(r.R(14, 36)), b = ms(r.R(16, 48)); for (let e = -a; e <= b; e++) imp[mod(deep + e, N)] = 1; }
      });
      for (let i = 0; i < N; i++) T[i] = U.clamp(T[i], lo[i], hi[i]);
      { const m = 0.2 * ds, m2 = 0.36 * ds; for (let p = 0; p < 2; p++) { for (let i = N - 1; i >= 0; i--) { const j = (i + 1) % N; if (T[i] > T[j] + m) T[i] = Math.max(lo[i], T[j] + m); } for (let i = 0; i < N; i++) { const j = (i + 1) % N; if (T[j] > T[i] + m2 && wedge[j]) T[j] = Math.max(lo[j], T[i] + m2); } } }
      // cut into pieces, from where the pit lane ends (or the lap begins)
      let i0 = 0; if (sd === ps) for (let i = 0; i < N; i++) if (fix[i] && !fix[(i + 1) % N]) i0 = i + 1;
      const pieces = [], isFix = i => sd === ps && fix[mod(i, N)]; let i = i0, A = T[mod(i0, N)]; const pj = ch.jump / 20.5;
      while (i < i0 + N) {
        if (isFix(i)) { let j = i; while (j < i0 + N && isFix(j)) j++; pieces.push({ i0: i, i1: j, fix: 1 }); i = j; A = T[mod(j, N)]; continue; }
        const c = Math.max(kmax[mod(i, N)], kmax[mod(i + ms(18), N)]), tight = c > 1 / 420, l = tight ? U.clamp(Math.sqrt(8 * (1 / c + T[mod(i, N)]) * r.R(0.35, 1)), 12, 40) : r.ln(56, 0.45, 26, 120);
        let j = Math.min(i0 + N, i + Math.max(4, ms(l))); if (!tight) for (let e = i + 4; e < j; e++) if (kmax[mod(e, N)] > 1 / 420 || isFix(e)) { j = Math.max(i + 4, e); break; }
        for (let e = i + 1; e < j; e++) if (isFix(e)) { j = e; break; } if (i0 + N - j < 5) j = i0 + N;
        const e = mod(j, N), slope = Math.abs(T[mod(j + ms(8), N)] - T[mod(j - ms(8), N)]) / (16 * 1), flat = slope < 0.07, last = j === i0 + N || isFix(j); let b = T[e], a2 = b, h = 0;
        if (!last && r.yes(flat ? pj * 1.35 : pj * 0.55)) { h = r.yes(0.14) ? r.R(2.8, 4.4) : r.R(1.75, 2.6); const u = r.R(0.3, 0.7); b = Math.max(lo[e], T[e] - h * u); a2 = Math.min(hi[e], b + h); h = a2 - b; if (h < 1.6) { b = a2 = T[e]; h = 0; } }
        else if (!last) b = a2 = U.clamp(T[e] + r.R(-0.5, 0.5), lo[e], hi[e]); else if (isFix(j)) b = a2 = T[e];
        pieces.push({ i0: i, i1: j, A, B: b, step: h }); i = j; A = a2;
      }
      // the last piece closes the ring
      const p0 = pieces[0], pl = pieces[pieces.length - 1]; if (!p0.fix && !pl.fix) pl.B = p0.A;
      // each piece a chord between its two ends in the world, moved out as a whole where it would stand too near
      const D = new Float64Array(N);
      for (const p of pieces) {
        const n = p.i1 - p.i0; p.d = new Float64Array(n + 1);
        if (p.fix) { for (let e = 0; e <= n; e++) p.d[e] = T[mod(p.i0 + e, N)]; for (let e = 0; e < n; e++) D[mod(p.i0 + e, N)] = p.d[e]; continue; }
        let up = 0;
        for (let t = 0; t < 3; t++) {
          const a = at(tr, sd, p.i0, p.A + up), b = at(tr, sd, p.i1, p.B + up), vx = b[0] - a[0], vy = b[1] - a[1]; let worst = 0;
          for (let e = 0; e <= n; e++) { const k = mod(p.i0 + e, N), nx = tr.nx[k] * sg, ny = tr.ny[k] * sg, den = nx * vy - ny * vx; let v = Math.abs(den) > 1e-6 ? ((a[0] - tr.x[k]) * vy - (a[1] - tr.y[k]) * vx) / den : p.A; if (!(v > 0 && v < 90)) v = U.lerp(p.A, p.B, e / n); p.d[e] = v; worst = Math.max(worst, lo[k] - v); }
          if (worst < 0.05) break; up += Math.min(worst, 2.5);
        }
        for (let e = 0; e <= n; e++) { const k = mod(p.i0 + e, N); p.d[e] = U.clamp(p.d[e], lo[k], hi[k]); } for (let e = 0; e < n; e++) D[mod(p.i0 + e, N)] = p.d[e];
      }
      // never closing on the road by more than 15 degrees in the driving direction; the pieces follow what that left
      { const m = 0.265 * ds; for (let p = 0; p < 2; p++) for (let i = N - 1; i >= 0; i--) { const j = (i + 1) % N; if (D[i] > D[j] + m && !(sd === ps && fix[i])) D[i] = Math.max(lo[i], D[j] + m); } }
      pieces.forEach((p, x) => { const n = p.i1 - p.i0; for (let e = 0; e < n; e++) p.d[e] = D[mod(p.i0 + e, N)]; const nx = D[mod(p.i1, N)], ex = n > 2 ? 2 * p.d[n - 1] - p.d[n - 2] : p.d[n - 1]; p.d[n] = Math.abs(nx - ex) < 0.7 ? nx : ex; p.step = Math.max(0, nx - p.d[n]); });
      // the run-off reaches to the new line: less a strip of grass or none, as each corner was built
      const RT = tr.runT[sd], RW = tr.runW[sd];
      for (let i = 0; i < N; i++) if (RT[i] === GRASS) RW[i] = Math.min(RW[i], D[i] - hw[i] - 0.5);
      for (const t of [TARMAC, GRAVEL]) { let s = 0; while (s < N && RT[s] === t) s++; if (s >= N) continue; for (let e = 1; e <= N;) { if (RT[mod(s + e, N)] !== t) { e++; continue; } let n = 0; while (n < N && RT[mod(s + e + n, N)] === t) n++;
        const gap = t === TARMAC ? r.pick({ 0.6: 3, 1.5: 2, 4: 2 }) * 1 : r.R(0.6, 2.4);
        for (let v = 0; v < n; v++) { const j = mod(s + e + v, N), full = D[j] - hw[j] - gap, u = U.smooth(Math.min(1, Math.min(v, n - 1 - v) * ds / 18)), w = U.lerp(Math.min(W0[sd][j], full), full, u); RW[j] = Math.max(0.3, Math.min(w, D[j] - hw[j] - 0.5)); } e += n; } }
      // the bed of gravel at the far end of a deep paved run-off, by js/tracks.js's own rule for the new depths
      const Gs = tr.runG[sd]; Gs.fill(0); { const e = Math.round(12 / ds), g = r.R(20, 27); for (let i = 0; i < N; i++) if (RT[i] === TARMAC && !(sd === ps && fix[i])) { const st = (kerb[i] ? tr.kerbW : 0) + g; if (RW[i] - st > 6) Gs[i] = st; }
        const On = Uint8Array.from(Gs, v => (v > 0 ? 1 : 0)); for (let i = 0; i < N; i++) if (On[i]) { let a = 0, b = 0; while (a < N && On[mod(i - a - 1, N)]) a++; while (b < N && On[mod(i + b + 1, N)]) b++; if (a + b + 1 < ms(24)) { Gs[i] = 0; continue; } const k = U.smooth(Math.min(a, b, e) / e); Gs[i] += (RW[i] - 0.5 - Gs[i]) * (1 - k); if (RW[i] - Gs[i] < 1) Gs[i] = 0; } }
      { const S = tr.runS[sd]; for (let i = 0; i < N; i++) if (S[i]) S[i] = Math.min(S[i], RW[i] - 1) > 0.3 ? Math.min(S[i], RW[i] - 1) : 0; }
      for (let i = 0; i < N; i++) B[i] = D[i];
      kinds(tr, q, ch, Z, sd, pieces, imp, wedge, r); out.walls[sd] = pieces;
    }
    out.fix = fix; tr.barrG = [Float64Array.from(tr.barr[0]), Float64Array.from(tr.barr[1])];
    return out;
  }
  // What each piece is made of. Tyres or foam blocks where a car would hit, concrete along the main straight, and else the
  // circuit's own mix, one kind for a piece or two and then another, as they were put up over the years.
  function kinds(tr, q, ch, Z, sd, P, imp, wedge, r) {
    const N = tr.N, ds = tr.ds; let k = 'armco', left = 0;
    let alt = 0; const main = i => { const s = mod(i, N) * ds; return s < 230 || s > tr.L - 300; }, hit = q.place === 'modern' ? { tecpro: 4, tyre: 1 } : ch.old ? { tyre: 5, tecpro: 0.4 } : { tyre: 3, tecpro: 2 }, mainK = r.pick({ concrete: 5, armco: ch.old ? 2 : 0.5 });
    for (const p of P) {
      const m = (p.i0 + p.i1) >> 1, l = (p.i1 - p.i0) * ds;
      if (p.fix) { p.kind = 'concrete'; continue; }
      let n = 0; for (let i = p.i0; i < p.i1; i++) n += imp[mod(i, N)];
      if (n > (p.i1 - p.i0) * 0.45) { p.kind = p.hit = P.hitK && P.hitN-- > 0 ? P.hitK : (P.hitN = 4, P.hitK = r.pick(hit)); left = 0; continue; } P.hitK = null;
      if (main(m)) { p.kind = mainK; k = mainK; left = 0; continue; }
      if (left <= 0) { const o = Object.assign({}, ch.rail); if (r.yes(0.72)) delete o[k]; k = r.pick(o); alt = r.yes(0.28) ? 1 : 0; left = k === 'tyre' ? r.R(12, 40) : r.ln(66, 0.55, 20, 230); }
      p.kind = k; p.alt = alt; left -= l;
    }
  }

  // ---------- the lines behind the first ----------
  // Overlaps at the ways through, old rails left standing when the line was moved in, and the fences on their own runs.
  function behind(tr, q, ch, Z, ln, sv) {
    const r = stream(tr.id, 'behind'), N = tr.N, ds = tr.ds, ms = m => Math.round(m / ds), ps = q.ps, km = tr.L / 1000, second = [], fences = [], openings = [];
    const free = (sd, i) => Z.free[sd][Math.min(Z.nb - 1, Math.floor(mod(i, N) * ds / 10))];
    // a line of its own: straight between corner points set off the barrier, never nearer the road than `min` behind it
    const lineOf = (sd, i0, n, g0, g1, min) => {
      const d = new Float64Array(n + 1), B = tr.barr[sd], sg = sd ? 1 : -1, k1 = Math.max(...[0, 0.25, 0.5, 0.75, 1].map(f => Math.abs(tr.kap[mod(i0 + Math.round(f * n), N)]))), m = Math.max(1, Math.ceil(n * ds / (k1 > 1 / 400 ? 26 : 130)));
      for (let t = 0; t < m; t++) {
        const e0 = Math.round(t * n / m), e1 = Math.round((t + 1) * n / m), ga = U.lerp(g0, g1, t / m), gb = U.lerp(g0, g1, (t + 1) / m), a = at(tr, sd, i0 + e0, B[mod(i0 + e0, N)] + ga), b = at(tr, sd, i0 + e1, B[mod(i0 + e1, N)] + gb), vx = b[0] - a[0], vy = b[1] - a[1]; let up = 0;
        for (let e = e0; e <= e1; e++) { const k = mod(i0 + e, N), nx = tr.nx[k] * sg, ny = tr.ny[k] * sg, den = nx * vy - ny * vx, v = Math.abs(den) > 1e-6 ? ((a[0] - tr.x[k]) * vy - (a[1] - tr.y[k]) * vx) / den : 0; d[e] = v > 0 && v < 110 ? v : B[k] + ga; up = Math.max(up, B[k] + min - d[e]); }
        if (up > 0) for (let e = e0; e <= e1; e++) d[e] += up;
      }
      // (one that would wander off, or run into what lies behind, is not built)
      for (let e = 0; e <= n; e++) { const k = mod(i0 + e, N); if (d[e] - B[k] > Math.max(g0, g1) + 7 || d[e] - B[k] > free(sd, i0 + e) - 3 || (e && Math.abs(d[e] - d[e - 1]) > 1.6 * ds) || tr.kap[k] * sg * d[e] > 0.8 || Math.abs(d[e] - B[k] - sv.off[sd][k]) < sv.wd[sd][k] / 2 + 0.7) return null; }
      return d;
    };
    for (const sd of [0, 1]) {
      // ways through: the larger steps, the rear piece begun 6 to 10 m before the end of the one in front
      const P = ln.walls[sd], cand = []; P.forEach((p, x) => { const z = P[(x + 1) % P.length]; if (!p.fix && !z.fix && p.step >= 1.9 && !p.hit) cand.push([p.step + r.r() * 1.2, x]); }); cand.sort((a, b) => b[0] - a[0]);
      let no = Math.round(ch.open * km); const taken = [];
      for (const [, x] of cand) {
        if (no <= 0) break; const p = P[x], z = P[(x + 1) % P.length], i = p.i1; if (taken.some(t => Math.abs(t - i) * ds < 220)) continue; taken.push(i); no--;
        const n = ms(r.R(6, 10)), d = new Float64Array(z.d.length + n), ex = z.d[Math.min(3, z.d.length - 1)] - z.d[0]; for (let e = 0; e < n; e++) d[e] = Math.max(z.d[0] - ex / 3 * (n - e) * 0.5, tr.barr[sd][mod(i - n + e, N)] + 1.9); d.set(z.d, n); z.lead = n; z.lap = d; openings.push({ side: sd, i: mod(i, N), d: z.d[0], w: p.step, lead: n });
      }
      // old rails and second rows, until enough of the lap has one
      let want = ch.second * tr.L - openings.filter(o => o.side === sd).length * 8, tries = 0; const used = new Uint8Array(N);
      while (want > 0 && tries++ < 170) {
        const kind = r.pick({ near: 4, old: 5, row: 1.6, far: 1.4 }), l = kind === 'near' ? r.ln(42, 0.5, 14, 110) : kind === 'old' ? r.ln(68, 0.4, 30, 130) : kind === 'row' ? r.R(12, 34) : r.ln(80, 0.3, 40, 150), i0 = Math.floor(r.r() * N), n = ms(l);
        let ok = 1; for (let e = -8; e <= n + 8; e++) { const k = mod(i0 + e, N); if (used[k] || (sd === ps && ln.fix[k])) ok = 0; } if (!ok || free(sd, i0) < 18 || free(sd, i0 + n) < 18) continue;
        const g = kind === 'near' ? r.R(2.9, 4.4) : kind === 'old' ? r.R(6.5, 11.5) : kind === 'row' ? r.R(4, 9) : r.R(12, 20), d = lineOf(sd, i0, n, g, g + r.R(-0.35, 0.6) * (kind === 'near' ? 0.8 : 4), kind === 'near' ? 2.7 : 3.6); if (!d) continue;
        for (let e = -8; e <= n + 8; e++) used[mod(i0 + e, N)] = 1; want -= l;
        const kd = kind === 'row' ? r.pick({ blocks: 2, tyre: 2, water: 1 }) : kind === 'far' ? r.pick({ fence: 2, armco: 1, blocks: 1 }) : r.pick({ armco: 6, concrete: 1.4, fence: kind === 'near' ? 0.6 : 0 }); second.push({ side: sd, i0, n, d, kind: kd, old: kind === 'old' ? 1 : 0 });
      }
      // the debris fence: before every stand, else in runs of 50 to 800 m until the circuit's share is fenced
      const F = new Uint8Array(N), tall = new Uint8Array(N); let have = 0; const put = (a, n, t) => { for (let e = 0; e < n; e++) { const k = mod(a + e, N); if (!F[k]) { F[k] = 1; have++; } if (t) tall[k] = 1; } };
      for (const z of Z.list[sd]) if (z.k === 'stand') put(ms(z.s0 - 25), ms(z.len + 50), 1);
      if (sd !== ps) put(ms(tr.L - 260), ms(430), 1); if (sd === ps) for (let i = 0; i < N; i++) if (ln.fix[i] && !F[i]) { F[i] = 1; have++; }
      for (let t = 0; t < 40 && have < ch.fence * N; t++) put(Math.floor(r.r() * N), ms(r.ln(170, 0.7, 50, 800)), 0);
      fences.push({ F, tall });
    }
    return { second, fences, openings };
  }

  // ---------- the marshals' road ----------
  // Not a ribbon at one distance all round: it is there for a part of each side, straight from one corner point to the next,
  // now close behind the rail and now twenty metres off, and at places wide enough to park on.
  function service(tr, q, ch, Z, ln) {
    const r = stream(tr.id, 'service'), N = tr.N, ds = tr.ds, ms = m => Math.round(m / ds), out = [], off = [new Float32Array(N).fill(NaN), new Float32Array(N).fill(NaN)], wd = [new Float32Array(N), new Float32Array(N)];
    const f = r.yes(0.5) ? [0, 1] : [1, 0], zoneAt = (sd, i) => Z.Z[sd][Math.min(Z.nb - 1, Math.floor(mod(i, N) * ds / 10))], free = (sd, i) => Z.free[sd][Math.min(Z.nb - 1, Math.floor(mod(i, N) * ds / 10))];
    // (a stretch belongs to a yard, a stand or a run of buildings first: that is what the road is for)
    for (const sd of [0, 1]) {
      const want = ch.service[0] * N + (f[sd] ? ch.service[1] * N * 0.9 : ch.service[1] * N * 0.1), sg = sd ? 1 : -1, B = tr.barr[sd], on = new Uint8Array(N); let have = 0;
      const seeds = Z.list[sd].filter(z => z.k === 'yard' || z.k === 'build' || (z.k === 'stand' && r.yes(0.5))).map(z => z.s0 + z.len / 2);
      for (let t = 0; t < 60 && have < want; t++) { const l = r.ln(330, 0.55, 110, 1100), c = seeds.length ? seeds.splice(Math.floor(r.r() * seeds.length), 1)[0] : r.r() * tr.L, a = ms(c - l * r.R(0.25, 0.75)); for (let e = 0; e < ms(l); e++) { const k = mod(a + e, N); if (!on[k]) { on[k] = 1; have++; } } }
      for (let i = 0; i < N; i++) if (free(sd, i) < 16 || (sd === q.ps && ln.fix[i])) on[i] = 0;
      let s0 = 0; while (s0 < N && on[s0]) s0++; if (s0 >= N) s0 = 0;
      for (let e = 1; e <= N;) {
        if (!on[mod(s0 + e, N)]) { e++; continue; } let n = 0; while (e + n <= N && on[mod(s0 + e + n, N)]) n++; const a = s0 + e; e += n; if (n * ds < 70) continue;
        // corner points every 40 to 120 m, each its own distance behind the rail
        const V = [], w = Math.round(r.R(4, 6) * 10) / 10; let g = r.ln(8, 0.5, 4.4, 20);
        for (let k = a; ;) { const z = zoneAt(sd, k), lim = Math.min(free(sd, k) - w - 2, z === 'stand' ? 7 : z === 'wood' ? 9 : 24); V.push([k, U.clamp(g, w / 2 + 1.9, Math.max(w / 2 + 2, lim))]); if (k >= a + n - 1) break; const c = Math.abs(tr.kap[mod(k + ms(12), N)]) > 1 / 350; k = Math.min(a + n - 1, k + ms(c ? r.R(16, 30) : r.R(40, 120))); if (r.yes(0.62)) g = r.ln(8.5, 0.6, 4.4, 22); }
        const d = new Float64Array(n), pts = []; let bad = 0;
        for (let v = 0; v + 1 < V.length; v++) {
          let up = 0; const [k0, g0] = V[v], [k1, g1] = V[v + 1];
          for (let t = 0; t < 2; t++) { const p = at(tr, sd, k0, B[mod(k0, N)] + g0 + up), z = at(tr, sd, k1, B[mod(k1, N)] + g1 + up), vx = z[0] - p[0], vy = z[1] - p[1]; let more = 0;
            for (let k = k0; k <= k1; k++) { const j = mod(k, N), nx = tr.nx[j] * sg, ny = tr.ny[j] * sg, den = nx * vy - ny * vx, x = Math.abs(den) > 1e-6 ? ((p[0] - tr.x[j]) * vy - (p[1] - tr.y[j]) * vx) / den : 0; d[k - a] = x > 0 && x < 120 ? x : B[j] + g0; more = Math.max(more, B[j] + w / 2 + 1.6 - d[k - a]); }
            if (more < 0.02) break; up += more; if (up > 14) { bad = 1; break; } }
          V[v][2] = up;
        }
        for (let k = 0; k < n; k++) { const j = mod(a + k, N); if (d[k] - B[j] > free(sd, a + k) || tr.kap[j] * sg * d[k] > 0.75) bad = 1; } if (bad) continue;
        // (one smooth turn at each corner point, as a lorry takes it)
        const m = ms(7), D = new Float64Array(n); for (let k = 0; k < n; k++) { let q2 = 0, c = 0; for (let e2 = -m; e2 <= m; e2++) if (k + e2 >= 0 && k + e2 < n) { q2 += d[k + e2] - B[mod(a + k + e2, N)]; c++; } D[k] = Math.max(w / 2 + 1.5, q2 / c); }
        for (let k = 0; k < n; k++) { const j = mod(a + k, N), v = B[j] + D[k]; off[sd][j] = D[k]; wd[sd][j] = w; const p = at(tr, sd, a + k, v); if (!(k % 2) || k === n - 1) pts.push([p[0], p[1], j]); }
        out.push({ side: sd, w, pts, i0: a, n });
      }
    }
    return { list: out, off, wd };
  }

  // how far a point lies outside what the barriers enclose beside sample i of the lap, dx and dy from it (less than none: inside)
  const outsideBarriers = (tr, half) => (i, dx, dy) => {
    const sd = dx * tr.nx[i] + dy * tr.ny[i], a = Math.abs(sd) - tr.barrG[sd > 0 ? 1 : 0][i], b = Math.abs(dx * tr.tx[i] + dy * tr.ty[i]) - half;
    return a > 0 && b > 0 ? Math.sqrt(a * a + b * b) : Math.max(a, b);
  };
  // the samples that can be the nearest, or the least outside, anywhere in a square of the ground (js/tracks.js byTile)
  const RELIEF_REACH = 120;
  function decidingRelief(tr, outside) {
    const N = tr.N, { byTile, TILE_R } = F1.Tracks;
    const seen = new Int32Array(N), out = new Float64Array(N), away = new Float64Array(N);
    return byTile((x, y) => {
      let n = 0, least = 95, nearest = Infinity;
      tr.hash.near(x, y, RELIEF_REACH, i => {
        const dx = x - tr.x[i], dy = y - tr.y[i];
        seen[n] = i;
        out[n] = outside(i, dx, dy);
        away[n] = Math.hypot(dx, dy);
        least = Math.min(least, out[n] + TILE_R);
        nearest = Math.min(nearest, away[n]);
        n++;
      });
      return seen.slice(0, n).filter((i, k) => out[k] - TILE_R <= least || away[k] <= nearest + 2 * TILE_R);
    });
  }

  // ---------- the ground behind the barrier ----------
  // How far the road's own level reaches past the barrier, and what the ground does there: a cutting, a bank thrown up for
  // the crowd, a fall, a terrace for a yard. Each zone its own, eased over 15 to 30 m at its ends, the two sides apart.
  function shape(tr, q, ch, Z, sv) {
    const r = stream(tr.id, 'ground'), N = tr.N, ds = tr.ds, ms = m => Math.round(m / ds), shelf = [new Float32Array(N), new Float32Array(N)], R = [0, 1].map(() => [0, 1, 2, 3, 4].map(() => new Float32Array(N))), K = ch.land;
    for (const sd of [0, 1]) {
      const raw = new Float32Array(N).fill(4);
      for (const z of Z.list[sd]) {
        const a = ms(z.s0), n = ms(z.len), fr = Math.min(...Array.from({ length: z.n }, (_, e) => Z.free[sd][mod(z.a + e, Z.nb)])), half = Math.max(4, fr * 0.5);
        const lev = z.k === 'yard' || z.k === 'build' ? r.R(48, 66) : z.k === 'stand' ? r.R(9, 30) : r.yes(0.42) ? r.R(3, 8) : r.yes(0.7) ? r.R(10, 25) : 4; z.lev = Math.min(lev, half); for (let e = 0; e < n; e++) raw[mod(a + e, N)] = z.lev;
        if (z.k === 'yard' || z.k === 'build' || fr < 34) continue;
        // what the ground does, and how high (m)
        const st = Z.steep[sd][mod(z.a + (z.n >> 1), Z.nb)], t = z.k === 'stand' ? r.pick({ bank: 3, level: 4 }) : r.pick({ cut: 2 + U.clamp(st * 12, -1.5, 3), fill: 1.6 + U.clamp(-st * 12, -1.2, 3), bank: z.k === 'open' ? 2.4 : 0.6, level: 1.6 }); z.rel = t; if (t === 'level') continue;
        // (a long zone takes only a part of it)
        const m = Math.min(n, ms(r.R(80, 330))), b = a + Math.floor(r.r() * (n - m)), h = (t === 'cut' ? r.R(1.8, 6) : t === 'fill' ? -r.R(1.8, 5.2) : r.R(2.4, 5)) * Math.min(1.25, K), ez = ms(r.R(15, 30)); if (Math.abs(h) < 0.4) continue;
        const foot = t === 'bank' ? r.R(6, 12) : t === 'cut' ? r.R(1.2, 5) : r.R(2.5, 8), sl = t === 'bank' ? r.R(1.9, 2.8) : t === 'cut' ? r.R(1.5, 2.5) : r.R(2, 3.2), top = t === 'bank' ? r.R(4, 8) : r.R(12, 34), back = t === 'bank' ? sl * 1.2 : r.R(5, 9);
        for (let e = 0; e < m; e++) { const k = mod(b + e, N), u = U.smooth(Math.min(1, Math.min(e, m - 1 - e) / ez)), o = sv.off[sd][k], f0 = isNaN(o) ? foot : Math.max(foot, o + sv.wd[sd][k] / 2 + 1.2); let hh = h; const need = f0 + Math.abs(hh) * sl + top + Math.abs(hh) * back; if (need > fr - 2) hh *= Math.max(0, (fr - 2 - f0 - top * 0.5) / (need - f0 - top * 0.5)); if (z.k === 'stand') hh *= 0.75; R[sd][0][k] = hh * u; R[sd][1][k] = f0; R[sd][2][k] = sl; R[sd][3][k] = top; R[sd][4][k] = back; }
      }
      // the paddock is level with the garages' own floor, as deep as it may become: cut into the hill, or carried out over
      // the fall behind it (before, the ground climbed two metres up the back of the garages)
      if (sd === q.ps && tr.pit.boxS && tr.pit.boxS.length) { const L = tr.L, bs = tr.pit.boxS.map(s => (s > L / 2 ? s - L : s)), a = ms(Math.min(...bs) - 145), b = ms(Math.max(...bs) + 130); for (let i = a; i <= b; i++) { const k = mod(i, N), f = Z.free[sd][Math.min(Z.nb - 1, Math.floor(k * ds / 10))], w = U.smooth(Math.min(1, Math.min(i - a, b - i) / ms(38))); raw[k] = Math.max(raw[k] * (1 - w), w * U.clamp(f * 0.6, 8, 92)); R[sd][0][k] *= 1 - w; } }
      // the road and its verge are level with the lap; the reach changes over 20 m or so
      for (let i = 0; i < N; i++) if (!isNaN(sv.off[sd][i])) raw[i] = Math.max(raw[i], sv.off[sd][i] + sv.wd[sd][i] / 2 + 1);
      const m = ms(12); let sum = 0; for (let e = -m; e <= m; e++) sum += raw[mod(e, N)]; for (let i = 0; i < N; i++) { shelf[sd][i] = sum / (2 * m + 1); sum += raw[mod(i + m + 1, N)] - raw[mod(i - m, N)]; }
      for (const a of R[sd].slice(1)) { const c = Float32Array.from(a); for (let i = 0; i < N; i++) if (!c[i]) { let v = 0; for (let e = 1; e < m && !v; e++) v = c[mod(i + e, N)] || c[mod(i - e, N)]; a[i] = v || 4; } }
    }
    // (two parts of the lap side by side: the level ground of both leaves room for the slope from one's height to the other's)
    const own = (sd, i) => Math.max(tr.barr[sd][i], sd === q.ps && !isNaN(tr.pit.off[i]) ? Math.abs(tr.pit.off[i]) + tr.pit.lane / 2 + 1 : 0);
    for (let i = 0; i < N; i += 2) tr.hash.near(tr.x[i], tr.y[i], 170, j => {
      if (j <= i || j % 2) return; const a = Math.min(j - i, N - j + i) * ds, dx = tr.x[j] - tr.x[i], dy = tr.y[j] - tr.y[i], d = Math.hypot(dx, dy); if (a < 1.15 * d + 15) return;
      const u = dx * tr.nx[i] + dy * tr.ny[i] > 0 ? 1 : 0, v = -dx * tr.nx[j] - dy * tr.ny[j] > 0 ? 1 : 0, m = Math.max(3.6, (d - own(u, i) - own(v, j) - (Math.abs(tr.z[i] - tr.z[j]) + 0.2) / q.slope) / 2 - 0.4);
      for (const e of [-1, 0, 1]) { const p = mod(i + e, N), w = mod(j + e, N); if (shelf[u][p] > m) shelf[u][p] = m; if (shelf[v][w] > m) shelf[v][w] = m; }
    });
    const sd0 = stream(tr.id, 'bumps'), p1 = sd0.R(0, 9), p2 = sd0.R(0, 9), amp = 0.42 * Math.min(1.1, 0.35 + K * 0.6), half = ds * 0.5 + 0.01;
    const outside = outsideBarriers(tr, half), deciding = decidingRelief(tr, outside);
    // height added to the graded ground at a point: nothing on the circuit's side of the barrier or on its first metre
    const relief = (x, y) => {
      let bi = -1, bd = 1e9, fr = 95;
      const X = tr.x, Y = tr.y;
      for (const i of deciding(x, y)) {
        const dx = x - X[i], dy = y - Y[i], e = outside(i, dx, dy), d2 = dx * dx + dy * dy;
        if (e < fr) fr = e;
        if (d2 < bd) { bd = d2; bi = i; }
      }
      if (bi < 0 || fr <= 1) return 0;
      const sd = (x - tr.x[bi]) * tr.nx[bi] + (y - tr.y[bi]) * tr.ny[bi] > 0 ? 1 : 0, Q = R[sd], h = Q[0][bi], o = sv.off[sd][bi]; let v = 0;
      if (h) { const e = fr - Q[1][bi], w = Math.abs(h) * Q[2][bi]; if (e > 0) { const u = e < w ? e / w : e < w + Q[3][bi] ? 1 : 1 - (e - w - Q[3][bi]) / (Math.abs(h) * Q[4][bi]); if (u > 0) v = h * (u * u * (3 - 2 * u) * 0.5 + u * 0.5); } }
      // (the small unevenness of ground nobody has levelled: long humps and hollows, a ditch line)
      const lev = Math.max(shelf[sd][bi] > 30 ? 40 : 1, isNaN(o) ? 1 : o + 4), g = U.smooth(U.clamp((fr - lev) / 7, 0, 1)); if (g > 0) v += g * amp * (Math.sin(x * 0.19 + p1 + 1.3 * Math.sin(y * 0.071 + p2)) * Math.sin(y * 0.23 - p1) + 0.7 * Math.sin((x + y) * 0.083 + p2) * Math.sin((x - y) * 0.061 + p1));
      return v;
    };
    return { shelf, relief, R };
  }

  F1.Surround = {
    PLACE, stream, clear, inside,
    // before the ground is cut (js/circuitkit.js build). o: { place, era, plan: the site plan's outlines as drawn }
    begin(tr, lap, o) {
      const P = o.plan || {}, num = a => (a || []).map(w => (w.poly || w.pts || []).filter(p => typeof p[0] === 'number' && p.length === 2)).filter(p => p.length > 1);
      const q = { place: o.place, era: o.era, slope: o.slope || 0.5, lap, ps: tr.pit.side > 0 ? 1 : 0, woods: num(P.woods).filter(p => p.length > 2), roads: num((P.roads || []).filter(w => w.kind === 'public')), water: (P.water || []).filter(w => w.poly && w.poly.every(p => typeof p[0] === 'number')) };
      const S = tr.s12 = { ps: q.ps, q }; S.ch = character(tr, q); S.zones = zones(tr, q, S.ch); const ln = line(tr, q, S.ch, S.zones); S.walls = ln.walls; S.deep = ln.deep; S.fix = ln.fix; S.sv = service(tr, q, S.ch, S.zones, ln); Object.assign(S, behind(tr, q, S.ch, S.zones, ln, S.sv)); S.ground = shape(tr, q, S.ch, S.zones, S.sv); S.service = S.sv.list;
      return S;
    },
  };
})(typeof window !== 'undefined' ? window : globalThis);
