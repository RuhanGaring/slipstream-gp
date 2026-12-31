// Circuit definitions and the geometry builder.
// A circuit is authored as a turtle path (straights and constant-radius arcs, the
// way real circuits are surveyed). The builder closes the loop exactly, smooths
// curvature transitions, then derives everything the game needs from the
// centreline: kerbs, run-off bands, barriers, pit lane, grid, sectors, DRS zones.
(function simModule(G) {
  'use strict';
  (G.F1simMods = G.F1simMods || []).push(simModule); // the learning workers rebuild the sim from these
  const F1 = G.F1;
  const U = F1.U;

  const DS = 2; // final sample spacing in metres

  // Each def: v = corner vertices [x, y, radius] in metres (y down). The circuit
  // runs straight between vertices and each vertex is rounded with a tangent arc,
  // which is how real circuits are drawn: straights, then a corner of known radius.
  const DEFS = [
    // (2026-12-06: every circuit but Hakone Ridge is a premade generated one, built by a frozen
    // copy of the generator from its seed and candidate: js/trackgen2-fixed2.js, layout version 6
    // since 2026-12-12 (each its own character, widths and run-off; ed 3),
    // for the open circuits (fixed.v 2), js/trackgen2-fixed.js for the town ones. ed 2: rebuilt on
    // new ground under the old id, so best laps, ghosts and learned lines saved on the hand-made
    // circuit are not used: Tracks.saveId)
    {
      id: 'kestrel', name: 'Kestrel Park', country: 'United Kingdom', flag: 'GB',
      blurb: 'Old airfield circuit. A long runway straight, fast open sweepers round the perimeter and a tight infield of slow corners that reward a late brake.',
      width: 14, style: 'park', look: 'kestrel', seed: 251, ed: 4, kit: 1, landmark: 'wheel',
    },
    {
      id: 'varenna', name: 'Autodromo di Varenna', country: 'Italy', flag: 'IT',
      blurb: 'Royal park circuit among the trees. Low downforce: long straights into heavy stops, one endless bend along the park wall and another round the fountain.',
      width: 14, style: 'park', look: 'varenna', seed: 232, ed: 4, kit: 1, landmark: 'castle',
    },
    {
      id: 'lucerne', name: 'Port Lucerne', country: 'Riviera', flag: 'MC',
      blurb: 'Harbourfront street circuit. Walls a hand-width away, no room for mistakes, qualifying is everything.',
      width: 10, style: 'street', look: 'lucerne', seed: 310, ed: 2,
      fixed: { style: 'city', seed: 310, cand: 7 },
    },
    {
      id: 'hakone', name: 'Hakone Ridge', country: 'Japan', flag: 'JP',
      blurb: 'A true driver\'s circuit. Rhythm through the esses, a brave fast left, and a hairpin that rewards patience.',
      width: 14, style: 'park', seed: 41,
      startAt: 0.5, pit: { side: -1, entry: -380, exit: 230, offset: 22, lane: 12 },
      v: [[1100, 0, 110], [1080, -190, 90], [1170, -350, 90], [1080, -510, 90], [1160, -670, 80],
        [1060, -880, 55], [760, -940, 160], [520, -860, 45], [-40, -900, 13], [300, -640, 70],
        [260, -330, 90], [80, -200, 45], [-120, 0, 60]],
    },
    {
      id: 'rimal', name: 'Qasr Al Rimal', country: 'Arabian Gulf', flag: 'AE',
      blurb: 'Modern desert venue. Long straights into big stops, acres of paved run-off, and one long tightening bend round the old fort on its rock.',
      width: 15, style: 'modern', look: 'rimal', seed: 234, ed: 4, kit: 1, landmark: 'hotel',
    },
    {
      id: 'ileverte', name: 'Circuit Île Verte', country: 'Canada', flag: 'CA', trees: 'broad',
      blurb: 'A lap of a river island. Long straights end in hard stops, a slow hairpin at the far end and a tight chicane on the way back.',
      width: 15, style: 'park', look: 'ileverte', seed: 286, ed: 4, walls: 1, // (ed 4: walled as Montreal, 2026-12-12; saved bests and ghosts from the open layout are not comparable)
      fixed: { style: 'park', seed: 286, cand: 0, v: 2 }, landmark: 'tower',
    },
    {
      id: 'sierra', name: 'Sierra Alta', country: 'Spain', flag: 'ES',
      blurb: 'An old pass road closed into a lap. Two hairpins one above the other on the climb, a crest against the sky, then a long drop through opening bends to the olive terraces.',
      width: 12, style: 'park', look: 'sierra', seed: 202, ed: 4, kit: 1, landmark: 'mast',
    },
    {
      id: 'bahia', name: 'Autódromo Bahia Dourada', country: 'Brazil', flag: 'BR', trees: 'broad',
      blurb: 'In a bowl above the bay. A long start straight, a fast sweeping arc round the back and a slow infield that climbs and loops back on itself.',
      width: 15, style: 'park', look: 'bahia', seed: 260, ed: 3,
      fixed: { style: 'park', seed: 260, cand: 2, v: 2 }, landmark: 'wheel',
    },
    {
      id: 'nordwald', name: 'Nordwald Ring', country: 'Germany', flag: 'DE', trees: 'fir',
      blurb: 'Deep in the pine forest on a narrow old road. Down the valley through long corners, a tight twisting section at the bottom and back up through the trees.',
      width: 13, style: 'park', look: 'nordwald', seed: 255, ed: 3,
      fixed: { style: 'mountain', seed: 255, cand: 0, v: 2 }, landmark: 'castle',
    },
    {
      id: 'lonestar', name: 'Lone Star Motor Course', country: 'United States', flag: 'US', trees: 'broad',
      blurb: 'Big modern venue on the prairie. A wide first corner, a long back straight and a twisting stadium section in front of the stands.',
      width: 15, style: 'modern', look: 'lonestar', seed: 215, ed: 3,
      fixed: { style: 'modern', seed: 215, cand: 1, v: 2 }, landmark: 'tower',
    },
    {
      id: 'montaurele', name: 'Circuit de Mont-Aurele', country: 'Riviera', flag: 'MC',
      blurb: 'A harbour town on a hillside, raced on its own streets. Up from the quay, round the town and down to the seafront, between the barriers the town puts up every year, its side streets closed and its road paint left as it is.',
      width: 10, style: 'street', look: 'lucerne', seed: 212,
      // (built by the frozen generator, js/trackgen2-fixed.js: seed 212, candidate 0)
      fixed: { style: 'city', seed: 212, cand: 0 },
    },
  ];

  // ---------- filleted polygon ----------
  function fillet(v) {
    const n = v.length;
    const dirs = [];
    for (let i = 0; i < n; i++) {
      const a = v[i], b = v[(i + 1) % n];
      const l = Math.hypot(b[0] - a[0], b[1] - a[1]);
      dirs.push([(b[0] - a[0]) / l, (b[1] - a[1]) / l, l]);
    }
    const arcs = [];
    let warn = 0, turn = 0;
    for (let i = 0; i < n; i++) {
      const din = dirs[(i - 1 + n) % n], dout = dirs[i];
      const th = Math.atan2(din[0] * dout[1] - din[1] * dout[0], din[0] * dout[0] + din[1] * dout[1]);
      turn += th;
      arcs.push({ th, r: v[i][2] });
    }
    // shrink radii whose tangent lengths overlap on a shared straight
    for (let it = 0; it < 20; it++) for (let i = 0; i < n; i++) {
      const a = arcs[i], b = arcs[(i + 1) % n];
      const ta = a.r * Math.tan(Math.abs(a.th) / 2), tb = b.r * Math.tan(Math.abs(b.th) / 2);
      const l = dirs[i][2];
      if (ta + tb > l * 0.98) { const k = l * 0.98 / (ta + tb); a.r *= k; b.r *= k; warn++; }
    }
    const pts = [];
    const step = 0.5;
    for (let i = 0; i < n; i++) {
      const a = arcs[i], din = dirs[(i - 1 + n) % n], dout = dirs[i];
      const t = a.r * Math.tan(Math.abs(a.th) / 2);
      const sx = v[i][0] - din[0] * t, sy = v[i][1] - din[1] * t;
      // arc
      const sg = Math.sign(a.th) || 1;
      const h0 = Math.atan2(din[1], din[0]);
      const cx = sx - Math.sin(h0) * a.r * sg, cy = sy + Math.cos(h0) * a.r * sg;
      const m = Math.max(2, Math.round(Math.abs(a.th) * a.r / step));
      for (let k = 0; k < m; k++) {
        const hh = h0 + a.th * k / m;
        pts.push([cx + Math.sin(hh) * a.r * sg, cy - Math.cos(hh) * a.r * sg]);
      }
      // straight to the next arc
      const b = arcs[(i + 1) % n];
      const ex = v[i][0] + dout[0] * t, ey = v[i][1] + dout[1] * t;
      const tb = b.r * Math.tan(Math.abs(b.th) / 2);
      const len = dirs[i][2] - t - tb;
      const ms = Math.max(1, Math.round(len / step));
      for (let k = 0; k < ms; k++) pts.push([ex + dout[0] * len * k / ms, ey + dout[1] * len * k / ms]);
    }
    return { pts, warn, dir: Math.sign(turn), startSeg: [arcs.length] };
  }

  function smoothClosed(pts, sigmaM, spacing) {
    const n = pts.length, sig = sigmaM / spacing, R = Math.ceil(sig * 3);
    const w = [];
    let ws = 0;
    for (let k = -R; k <= R; k++) { const v = Math.exp(-0.5 * (k / sig) ** 2); w.push(v); ws += v; }
    const out = new Array(n);
    // (a surveyed centreline carries its height as a third number, smoothed with it)
    const hz = pts[0].length > 2;
    for (let i = 0; i < n; i++) {
      let sx = 0, sy = 0, sz = 0;
      for (let k = -R; k <= R; k++) {
        const p = pts[(i + k + n) % n];
        sx += p[0] * w[k + R]; sy += p[1] * w[k + R]; if (hz) sz += p[2] * w[k + R];
      }
      out[i] = hz ? [sx / ws, sy / ws, sz / ws] : [sx / ws, sy / ws];
    }
    return out;
  }

  function resample(pts, ds) {
    const n = pts.length;
    const cum = [0];
    for (let i = 1; i <= n; i++) {
      const a = pts[i - 1], b = pts[i % n];
      cum.push(cum[i - 1] + Math.hypot(b[0] - a[0], b[1] - a[1]));
    }
    const L = cum[n];
    const m = Math.round(L / ds);
    const step = L / m;
    const out = [];
    let j = 0;
    for (let k = 0; k < m; k++) {
      const s = k * step;
      while (cum[j + 1] < s) j++;
      const a = pts[j], b = pts[(j + 1) % n];
      const t = (s - cum[j]) / (cum[j + 1] - cum[j] || 1);
      out.push(a.length > 2 ? [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t] : [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]);
    }
    return { out, L, step };
  }

  // ---------- the pit lane's places ----------
  // The teams' places in the pit lane, metres round the lap: ten 16 m apart, the first 40 m before the line, and the eleventh
  // in front of them, or behind them where the lane ends there. All have to lie inside the speed limit, on the lane proper: a city
  // lane is too short for that, so there they sit closer together and run on past the line.
  const TEAM_PLACES = 11, PLACE_GAP = 16, PLACE_CLEAR = 10; // (metres between two, and from either end of the speed limit)
  function teamPlaces(pit, L) {
    const from = (a, b) => (b - a + L) % L, room = from(pit.limitIn, pit.limitOut) - 2 * PLACE_CLEAR;
    const row = n => {
      const gap = Math.min(PLACE_GAP, room / (n - 1)), shift = Math.max(0, 50 + (n - 1) * gap - (L - pit.limitIn) % L);
      return { gap, at: Array.from({ length: n }, (_, b) => (L - 40 + shift - b * gap) % L) };
    };
    const ten = row(TEAM_PLACES - 1), first = ten.at[0], last = ten.at[ten.at.length - 1];
    if (from(first, pit.limitOut) >= ten.gap + PLACE_CLEAR) return [...ten.at, (first + ten.gap) % L];
    if (from(pit.limitIn, last) >= ten.gap + PLACE_CLEAR) return [...ten.at, (last - ten.gap + L) % L];
    return row(TEAM_PLACES).at;
  }
  // where a row of places begins and ends along the lane
  function rowEnds(places, L) {
    const by = places.map(s => ({ s, u: ((s - places[0]) % L + L * 1.5) % L - L / 2 })).sort((p, q) => p.u - q.u);
    return [by[0].s, by[by.length - 1].s];
  }

  // ---------- spatial hash for proximity queries ----------
  // A dense grid over the points' bounds, each cell's points in one flat list (in index order, so
  // the callbacks see the points in the same order as ever). Building a circuit's scenery asks it
  // millions of times: a Map keyed by 'cx,cy' strings spent seconds of every load making keys.
  function makeHash(xs, ys, cell) {
    const n = xs.length;
    let gx0 = Infinity, gy0 = Infinity, gx1 = -Infinity, gy1 = -Infinity;
    const cx = new Int32Array(n), cy = new Int32Array(n), ok = new Uint8Array(n);
    for (let i = 0; i < n; i++) {
      const a = Math.floor(xs[i] / cell), b = Math.floor(ys[i] / cell);
      if (!Number.isFinite(a) || !Number.isFinite(b)) continue; // (a point that is not one is never near anything)
      ok[i] = 1; cx[i] = a; cy[i] = b;
      if (a < gx0) gx0 = a; if (a > gx1) gx1 = a;
      if (b < gy0) gy0 = b; if (b > gy1) gy1 = b;
    }
    const W = gx1 >= gx0 ? gx1 - gx0 + 1 : 0, H = W ? gy1 - gy0 + 1 : 0;
    const start = new Int32Array(W * H + 1), list = new Int32Array(n);
    for (let i = 0; i < n; i++) if (ok[i]) start[(cx[i] - gx0) * H + (cy[i] - gy0) + 1]++;
    for (let k = 0; k < W * H; k++) start[k + 1] += start[k];
    const fill = start.slice(0, W * H);
    for (let i = 0; i < n; i++) if (ok[i]) list[fill[(cx[i] - gx0) * H + (cy[i] - gy0)]++] = i;
    return {
      near(x, y, r, fn) {
        const c0 = Math.max(gx0, Math.floor((x - r) / cell)), c1 = Math.min(gx1, Math.floor((x + r) / cell));
        const r0 = Math.max(gy0, Math.floor((y - r) / cell)), r1 = Math.min(gy1, Math.floor((y + r) / cell));
        for (let a = c0; a <= c1; a++) for (let b = r0; b <= r1; b++) {
          const k = (a - gx0) * H + (b - gy0);
          for (let j = start[k], e = start[k + 1]; j < e; j++) fn(list[j]);
        }
      },
    };
  }

  // ---------- the samples that decide, square by square ----------
  // The ground at a point follows from the lap's samples near it, 150 and more, and building a circuit asks for it at a
  // hundred thousand points and more. In any one square only some of those samples can ever have a say, so they are picked
  // once for each square and kept. Picked with the square's half diagonal to spare: no distance changes by more than that
  // between the middle and any point of it, so none that matters is left out, and the heights are the same to the last bit.
  // The squares are the cells of tr.hash, so what the hash finds for one is the same set all over it.
  const TILE = 40, TILE_R = TILE * Math.SQRT1_2 + 1e-6, TILES_KEPT = 4096;
  // pick(x, y): the samples for the square with this middle. Returns the lookup by any point (js/circuitkit.js, js/surround.js)
  function byTile(pick) {
    let tiles = new Map(), i0 = NaN, j0 = NaN, last = null;
    return (x, y) => {
      const i = Math.floor(x / TILE), j = Math.floor(y / TILE);
      if (i === i0 && j === j0) return last;
      const key = i * 0x200000 + j;
      let found = tiles.get(key);
      if (!found) {
        if (tiles.size >= TILES_KEPT) tiles = new Map();
        found = pick((i + 0.5) * TILE, (j + 0.5) * TILE);
        tiles.set(key, found);
      }
      i0 = i;
      j0 = j;
      return (last = found);
    };
  }

  const SURF = F1.SURF = { ASPHALT: 0, KERB: 1, TARMAC: 2, GRASS: 3, GRAVEL: 4, PIT: 5, WALL: 6 };

  // A walled park circuit (def.walls, Montreal's island: 2026-12-12 owner and judges): a strip of grass
  // 2.5 to 5 m wide, then a concrete wall topped by a fence, all round the lap; no gravel. Paved escape
  // run-off is kept only on the outside of the slow corners (radius under 45 m: the hairpin, the first
  // corner and the final chicane), as it stood. Applied after the frozen generator built the circuit:
  // its ground was cut to the old walls and keeps them (barrG), the racing line and the AI's learned
  // grip are measured inside the white lines and do not change. The physics reads runT and barr.
  function walled(tr, def) {
    if (!def.walls || !tr) return tr;
    const N = tr.N, ds = tr.ds, kap = tr.kap, ps = tr.pit.side > 0 ? 1 : 0;
    const keep = n => { const r = Math.round(n / ds), out = new Uint8Array(N);
      for (let i = 0; i < N; i++) for (let side = 0; side < 2; side++) {
        // the outside of a slow corner within 60 m ahead or 20 m behind: its escape run-off stays
        let kk = 0; for (let k = -Math.round(20 / ds); k <= r; k++) { const v = kap[(i + k + N) % N]; if (Math.abs(v) > Math.abs(kk)) kk = v; }
        if (Math.abs(kk) > 1 / 45 && Math.sign(kk) !== (side ? 1 : -1) && tr.runT[side][i] !== SURF.GRASS) out[i] |= 1 << side;
      }
      return out; };
    const esc = keep(60), seed = (def.seed || 1) * 0.37;
    for (let side = 0; side < 2; side++) {
      const b = tr.barr[side], T = tr.runT[side], W = tr.runW[side], S = tr.runS[side], kb0 = side ? tr.kerbR : tr.kerbL;
      const want = new Float64Array(N);
      for (let i = 0; i < N; i++) {
        if (esc[i] & (1 << side)) { T[i] = SURF.TARMAC; S[i] = 0; want[i] = b[i]; continue; }
        const kb = kb0[i] ? tr.kerbW : 0, g = 2.5 + 2.5 * (0.5 + 0.5 * Math.sin(i * ds / 97 + seed + side * 1.7));
        T[i] = SURF.GRASS; S[i] = 0; W[i] = kb + g; want[i] = tr.hwA[i] + kb + g + 0.6;
        // (the pit lane keeps the room it needs)
        if (side === ps && !isNaN(tr.pit.off[i])) want[i] = Math.max(want[i], Math.min(b[i], Math.abs(tr.pit.off[i]) + tr.pit.lane / 2 + 1.0));
      }
      // walls run in long lines and close in no faster than 0.7 m a metre, as the build's own
      const m = 0.7 * ds;
      for (let pass = 0; pass < 2; pass++) {
        for (let i = 0; i < N; i++) { const j = (i + 1) % N; if (want[j] > want[i] + m) want[j] = want[i] + m; }
        for (let i = N - 1; i >= 0; i--) { const j = (i + 1) % N; if (want[i] > want[j] + m) want[i] = want[j] + m; }
      }
      for (let i = 0; i < N; i++) { b[i] = Math.min(b[i], want[i]); if (T[i] !== SURF.GRASS) W[i] = Math.min(W[i], b[i] - tr.hwA[i] - 0.5); else W[i] = Math.min(W[i], b[i] - tr.hwA[i] - 0.4); }
    }
    // escape roads ran across gravel traps that are gone
    tr.esc = []; tr.escI = new Int16Array(N);
    tr.walled = true;
    return tr;
  }
  // Where the land beside the track ends at a barrier, as real circuits build it (2026-12-15, owner:
  // "make the barrier walls of the grassland closer to the road, like Monza or Spa"; and "circuits with
  // flat wall barriers don't have kerbs there"). Applied after a circuit is built, by whichever
  // generator, so every saved circuit keeps its own ground (cut to the old barriers, barrG) and its
  // racing line: the line and its speeds are measured against the kerbs as built (kerbL0/kerbR0).
  //  - Grassland: along the straights and the insides of bends the barrier stands a few metres beyond
  //    a strip of grass, nearer or further with the lie of the land (EDGE below); the run-off on the
  //    outside of the corners stays as it was.
  //  - A wall at the road's edge (the streets, any barrier nearer than a kerb and a hand): no kerb on
  //    that side. Kerbs are kept on the insides of the corners' apexes, where the wall stands back.
  const EDGE = { min: 2.5, span: 12, pow: 2.4, close: 0.25, zone: 0.5, pre: 40, post: 60 };
  function edges(tr, def) {
    if (!tr || tr.__edges) return tr;
    tr.__edges = true;
    const N = tr.N, ds = tr.ds, kap = tr.kap;
    tr.kerbL0 = tr.kerbL; tr.kerbR0 = tr.kerbR;
    const grass = def.style !== 'street' && def.style !== 'modern' && !tr.walled && !(tr.gen2 && tr.gen2.city) && !tr.s12; // (s12: js/surround.js has set the barrier out itself)
    const sid = [...String(def.id || '')].reduce((h, ch) => (h * 31 + ch.charCodeAt(0)) % 9973, 29) + (def.seed || 0);
    const lieOf = (i, side) => { const s = i * ds, a = sid * 0.517 + side * 1.9, b = sid * 1.337 + side * 3.1;
      return U.clamp(0.5 + 0.5 * (0.6 * Math.sin(s / 211 + a) + 0.4 * Math.sin(s / 83 + b)), 0, 1); };
    const ps = tr.pit.side > 0 ? 1 : 0;
    // the corners' reach: 40 m before a bend tighter than 400 m to 60 m after it
    const zone = new Uint8Array(N);
    if (grass) {
      const pre = Math.round(EDGE.pre / ds), post = Math.round(EDGE.post / ds);
      for (let i = 0; i < N; i++) if (Math.abs(kap[i]) > 1 / 400) for (let k = -pre; k <= post; k++) zone[(i + k + N) % N] = 1;
    }
    if (grass) for (let side = 0; side < 2; side++) {
      const b = tr.barr[side], T = tr.runT[side], W = tr.runW[side], kb0 = side ? tr.kerbR : tr.kerbL;
      const want = new Float64Array(N);
      for (let i = 0; i < N; i++) {
        if (T[i] !== SURF.GRASS) { want[i] = b[i]; continue; }
        const kb = kb0[i] ? tr.kerbW : 0, g = EDGE.min + EDGE.span * Math.pow(lieOf(i, side), EDGE.pow);
        want[i] = tr.hwA[i] + kb + g;
        if (side === ps && !isNaN(tr.pit.off[i])) want[i] = Math.max(want[i], Math.min(b[i], Math.abs(tr.pit.off[i]) + tr.pit.lane / 2 + 1.0));
      }
      // (in long lines, closing in on the road no faster than a quarter metre a metre)
      const m = EDGE.close * ds;
      for (let pass = 0; pass < 2; pass++) {
        for (let i = 0; i < N; i++) { const j = (i + 1) % N; if (want[j] > want[i] + m) want[j] = want[i] + m; }
        for (let i = N - 1; i >= 0; i--) { const j = (i + 1) % N; if (want[i] > want[j] + m) want[i] = want[j] + m; }
      }
      // (round a corner, from 40 m before it to 60 m after it, the wall stays where it was built: the
      // nine surveyed circuits have it 15 to 22 m back on the inside of the apex and 25 to 29 m off
      // the outside of the exit, where the straights' rule had pinched it to 6 to 16; away from a
      // corner it comes back in toward the road at up to half a metre a metre, a wall angled in at 27
      // degrees as the real ones at the end of a run-off are)
      const mz = EDGE.zone * ds;
      for (let i = 0; i < N; i++) if (zone[i]) want[i] = b[i];
      for (let pass = 0; pass < 2; pass++) {
        for (let i = 0; i < N; i++) { const j = (i + 1) % N; if (!zone[j]) want[j] = Math.min(b[j], Math.max(want[j], want[i] - mz)); }
        for (let i = N - 1; i >= 0; i--) { const j = (i + 1) % N; if (!zone[i]) want[i] = Math.min(b[i], Math.max(want[i], want[j] - mz)); }
      }
      // (a pit lane that leaves the road faster than a quarter metre a metre: the closing rule above drew the wall in
      // across the lane, up to 6 m inside its edge. The wall clears the lane by a metre, easing to it from beyond its ends.
      // Generated circuits only: the shipped ones stay as they are)
      if (side === ps && def.gen2 && def.gen2.cand != null && !def.fixed) {
        const need = Float64Array.from(tr.pit.off, o => (isNaN(o) ? -1e9 : Math.abs(o) + tr.pit.lane / 2 + 1.0));
        for (let pass = 0; pass < 2; pass++) {
          for (let i = 0; i < N; i++) { const j = (i + 1) % N; if (isNaN(tr.pit.off[j])) need[j] = Math.max(need[j], need[i] - m); }
          for (let i = N - 1; i >= 0; i--) { const j = (i + 1) % N; if (isNaN(tr.pit.off[i])) need[i] = Math.max(need[i], need[j] - m); }
        }
        for (let i = 0; i < N; i++) if (T[i] === SURF.GRASS) want[i] = Math.max(want[i], Math.min(b[i], need[i]));
      }
      for (let i = 0; i < N; i++) if (want[i] < b[i]) { b[i] = want[i]; W[i] = Math.min(W[i], b[i] - tr.hwA[i] - 0.4); }
    }
    // kerbs against a wall
    const kl = Uint8Array.from(tr.kerbL), kr = Uint8Array.from(tr.kerbR);
    let cut = 0;
    for (let side = 0; side < 2; side++) {
      const K = side ? kr : kl, sg = side ? 1 : -1, b = tr.barr[side];
      for (let i = 0; i < N; i++) {
        if (!K[i] || b[i] - tr.hwA[i] >= tr.kerbW + 1.0) continue;
        // (the inside of a bend near its apex keeps its kerb)
        let kk = 0; for (let k = -Math.round(12 / ds); k <= Math.round(12 / ds); k++) { const v = kap[(i + k + N) % N]; if (Math.abs(v) > Math.abs(kk)) kk = v; }
        if (Math.abs(kk) > 1 / 120 && Math.sign(kk) === sg) continue;
        K[i] = 0; cut++;
      }
    }
    // Not every corner has kerbs on both sides (measured on nine Assetto Corsa surveys, 2026-12-15:
    // apex kerbs on 86 % of the corners at the median, exit kerbs on 76 %; ours had both on every
    // one). A kerb on the outside of a bend goes one time in five; one on the inside of a fast bend
    // (no tighter than 150 m) two times in five. Slow corners keep their apex kerbs. Which ones is
    // fixed by the circuit's id, so a circuit looks the same every time it loads.
    for (let side = 0; side < 2; side++) {
      const K = side ? kr : kl, sg = side ? 1 : -1;
      let s0 = 0; while (s0 < N && K[s0]) s0++;
      if (s0 >= N) continue;
      for (let q = 1; q <= N; q++) {
        const i0 = (s0 + q) % N;
        if (!K[i0] || K[(i0 - 1 + N) % N]) continue;
        let n = 0, kk = 0;
        while (n < N && K[(i0 + n) % N]) { const v = kap[(i0 + n) % N]; if (Math.abs(v) > Math.abs(kk)) kk = v; n++; }
        const inside = Math.sign(kk) === sg, h = ((sid * 7919 + i0 * 104729 + side * 15485863) % 1000003) / 1000003;
        const drop = inside ? (Math.abs(kk) < 1 / 150 && h < 0.4) : h < 0.2;
        if (drop) { for (let k = 0; k < n; k++) K[(i0 + k) % N] = 0; cut++; }
      }
    }
    if (cut) { tr.kerbL = kl; tr.kerbR = kr; }
    return tr;
  }
  // (a generator's own working builds, def.gen2 true, are left as they were: it lays its ground and town
  // out from them, and the finished circuit it hands back comes through here again)
  function build(def) {
    // A real circuit (js/realtracks.js): built from its survey, its kerbs, run-off and walls where the
    // surveyed ones are, so it skips the post-pass above (the line is measured against those kerbs, as
    // built). One known only by its centreline comes back null and is built below like ours.
    if (def.real && F1.RealTracks) { const tr = F1.RealTracks.build(def); if (tr) { tr.kerbL0 = tr.kerbL; tr.kerbR0 = tr.kerbR; return tr; } }
    const tr = build0(def);
    // (a default circuit, js/defaults.js: the generator's own map with a name of its own; its post-pass reads what the
    // generator knows of it, so it is the very circuit its id makes)
    if (def.light && tr) { const d = tr.def; tr.name = d.name = def.name; d.country = def.country; d.blurb = def.blurb; if (def.far && tr.plan) tr.plan.far = def.far; return edges(tr, d); }
    return def.gen2 === true ? tr : edges(tr, def);
  }
  function build0(def) {
    // a premade generated circuit comes from the frozen generator its AI data was learned on
    // (v 2: the open circuits of layout version 5, js/trackgen2-fixed2.js)
    if (def.fixed && def.fixed.v === 2 && F1.TrackGenFixed2) return walled(F1.TrackGenFixed2.premade(def), def);
    if (def.fixed && !def.fixed.v && F1.TrackGenFixed) return F1.TrackGenFixed.premade(def);
    // a finished elevation-aware circuit comes from its generator, profile, ground and town
    // (the tenth layout first, js/trackgen3.js: it knows its own ids)
    if (def.gen2 && def.gen2.cand != null && F1.TrackGen3 && F1.TrackGen3.parseId(def.id)) return F1.TrackGen3.trackById(def.id);
    if (def.gen2 && def.gen2.cand != null && F1.TrackGen2) return F1.TrackGen2.trackById(def.id);
    // a circuit written by hand (js/circuits.js), put up with the circuit kit (js/circuitkit.js)
    if (def.kit && F1.CircuitKit) return F1.CircuitKit.build(F1.Circuits[def.id], def);
    // (def.pts: a surveyed centreline, x, y and height, index 0 on the start line, instead of corner vertices)
    const tt = def.pts ? { pts: resample(def.pts, 0.5).out, warn: 0, dir: 1 } : fillet(def.v);
    const sm = smoothClosed(tt.pts, def.pts ? (def.smooth || 4) : def.style === 'street' ? 3 : 5, 0.5);
    let { out: P, L } = resample(sm, DS);
    const N = P.length;
    const ds = L / N;
    // Rotate so index 0 is the start line: a fraction along the straight that
    // ends at the first vertex (the last straight of the vertex loop).
    let startIdx = 0;
    if (!def.pts) {
      const vl = def.v[def.v.length - 1], v0 = def.v[0];
      const sx = U.lerp(vl[0], v0[0], def.startAt), sy = U.lerp(vl[1], v0[1], def.startAt);
      let best = 1e18;
      for (let i = 0; i < N; i++) { const d = (P[i][0] - sx) ** 2 + (P[i][1] - sy) ** 2; if (d < best) { best = d; startIdx = i; } }
    }
    P = P.slice(startIdx).concat(P.slice(0, startIdx));

    const x = new Float64Array(N), y = new Float64Array(N);
    const tx = new Float64Array(N), ty = new Float64Array(N);
    const nx = new Float64Array(N), ny = new Float64Array(N);
    const kap = new Float64Array(N);
    for (let i = 0; i < N; i++) { x[i] = P[i][0]; y[i] = P[i][1]; }
    for (let i = 0; i < N; i++) {
      const a = (i - 1 + N) % N, b = (i + 1) % N;
      let dx = x[b] - x[a], dy = y[b] - y[a];
      const l = Math.hypot(dx, dy); dx /= l; dy /= l;
      tx[i] = dx; ty[i] = dy; nx[i] = -dy; ny[i] = dx; // n points to the driver's right
    }
    for (let i = 0; i < N; i++) {
      const a = (i - 1 + N) % N, b = (i + 1) % N;
      const h1 = Math.atan2(ty[a], tx[a]), h2 = Math.atan2(ty[b], tx[b]);
      kap[i] = U.wrapAngle(h2 - h1) / (2 * ds);
    }
    const w = def.width, hw = w / 2;
    // The road's half width at every sample. A real circuit is not one width all the way round:
    // measured on the surveys (E:/f1/env/variation), Sakhir runs 12 to 23 m (its start straight and
    // first corner the widest), Monza 8 to 15, Monaco 8 to 13 (wide on the harbour front, narrow up
    // the hill). def.widths, when a circuit has it, is a list of points [fraction of the lap, width in
    // metres] in order round the lap: between two points the width eases from one to the next (two
    // points of one width hold it). Without it the road is def.width all the way, as before.
    const hwA = new Float64Array(N).fill(hw);
    const WP = Array.isArray(def.widths) && def.widths.length ? def.widths : null;
    if (WP) {
      const n = WP.length;
      for (let i = 0; i < N; i++) {
        const f = i * ds / L;
        // (the last point at or before f, round the lap)
        let k = n - 1;
        for (let q = 0; q < n; q++) if (WP[q][0] <= f) k = q;
        const a = WP[k], b = WP[(k + 1) % n], span = ((b[0] - a[0]) % 1 + 1) % 1 || 1, t = (((f - a[0]) % 1 + 1) % 1) / span;
        hwA[i] = Math.max(3.6, U.lerp(a[1], b[1], U.smooth(t)) / 2);
      }
    }

    // --- kerbs: anywhere the corner is tighter than ~300 m radius ---
    const kerbL = new Uint8Array(N), kerbR = new Uint8Array(N);
    {
      const corner = new Uint8Array(N);
      const cityK = def.gen2 && def.style2 === 'city';
      for (let i = 0; i < N; i++) if (Math.abs(kap[i]) > (cityK ? 1 / 70 : 1 / 300)) corner[i] = 1;
      const pre = Math.round(10 / ds), post = Math.round(22 / ds);
      // A circuit's kerbs as real Grand Prix circuits lay them (measured on surveys of Sakhir, Monza
      // and Monaco): the inside kerb runs the whole arc and on, from about 20 m before the apex to
      // 22 m past it; on the outside there is no kerb on the way in, but a long exit kerb, from
      // around 25 m past the apex for 80 to 110 m, where the cars run out wide on the power.
      const realK = def.style !== 'street' && !cityK;
      if (realK) {
        let start = 0; while (start < N && corner[start]) start++;
        const runsK = [];
        for (let q = 0; q < N; q++) {
          const i = (start + q) % N;
          if (!corner[i]) continue;
          const sg = Math.sign(kap[i]), last = runsK[runsK.length - 1];
          if (last && last.sg === sg && (last.b + 1) % N === i) { last.b = i; if (Math.abs(kap[i]) > last.kp) { last.kp = Math.abs(kap[i]); last.m = i; } }
          else runsK.push({ a: i, b: i, m: i, kp: Math.abs(kap[i]), sg });
        }
        const M = Math.round, fwdI = (a, b) => (b - a + N) % N;
        runsK.forEach((r, k) => {
          const ins = r.sg > 0 ? kerbR : kerbL, out = r.sg > 0 ? kerbL : kerbR;
          const from = -Math.max(fwdI(r.a, r.m) + M(8 / ds), M(20 / ds));
          const to = Math.max(fwdI(r.m, r.b) + M(8 / ds), M(22 / ds));
          for (let q = from; q <= to; q++) ins[(r.m + q + N) % N] = 1;
          if (r.kp > 1 / 220) {
            const R = 1 / r.kp, next = runsK[(k + 1) % runsK.length], room = runsK.length > 1 ? fwdI(r.m, next.a) - M(12 / ds) : N;
            const s0 = Math.max(M(15 / ds), M(fwdI(r.m, r.b) * 0.8)), s1 = Math.min(room, fwdI(r.m, r.b) + M((45 + Math.min(45, R * 0.4)) / ds));
            for (let q = s0; q <= s1; q++) out[(r.m + q) % N] = 1;
          }
        });
      }
      if (!realK) for (let i = 0; i < N; i++) if (corner[i]) {
        const inside = kap[i] > 0 ? 1 : -1; // right-hand corner: inside is the right
        for (let k = -pre; k <= post; k++) {
          const j = (i + k + N) % N;
          // inside kerb around the apex, outside kerb on entry and exit
          if (k <= Math.round(8 / ds)) (inside > 0 ? kerbR : kerbL)[j] = 1;
          (inside > 0 ? kerbL : kerbR)[j] = 1;
        }
      }
    }
    const kerbW = def.style === 'street' ? 0.9 : 1.3; // (real circuits' kerbs: 1.0 to 1.5 m)

    // --- run-off and barriers, per side ---
    const runT = [new Uint8Array(N), new Uint8Array(N)]; // 0 = left, 1 = right
    const runW = [new Float64Array(N), new Float64Array(N)];
    const barr = [new Float64Array(N), new Float64Array(N)];
    const absK = new Float64Array(N);
    // corner intensity looking 60 m around the sample, used to size gravel traps
    for (let i = 0; i < N; i++) {
      let m = 0;
      for (let k = -Math.round(40 / ds); k <= Math.round(70 / ds); k++) m = Math.max(m, Math.abs(kap[(i - k + N) % N]));
      absK[i] = m;
    }
    // kerb heights: refined from the corner speeds once the racing line exists (Raceline.prepare)
    const kerbH = new Float32Array(N).fill(0.015);
    // Surveyed Grand Prix circuits (Sakhir, Monza, Monaco, from their Assetto Corsa track files) put
    // the barrier along a straight anywhere from 2 to 28 m beyond the track's edge (Monza: a tenth
    // nearer than 2 m, half nearer than 5 m, a tenth beyond 19 m; Sakhir 7.5, 11 and 29 m), never at
    // one fixed distance; ours stood at 12 m round every lap. Now it wanders with the lie of the land
    // over a few hundred metres, from 5 m (no nearer: the racing line keeps clear of a wall by more
    // than that, js/raceline.js lineLimits) to 18 m in a park, 8 to 24 m at a modern venue.
    const sid = [...String(def.id || '')].reduce((h, ch) => (h * 31 + ch.charCodeAt(0)) % 9973, 17) + (def.seed || 0);
    // (hand-made circuits only: a generated circuit's ground is cut to its barriers, js/trackgen2.js
    // groundFn, so moving them would change, or fail to rebuild, every circuit already generated and saved)
    const fixedB = !!def.gen2 || /^gen/.test(String(def.id || ''));
    // (and only where no other part of the lap runs within 70 m: there two barriers wandering out
    // met in the middle and crossed, as in Rimal's hairpin infield)
    const crowd = new Uint8Array(N);
    if (!fixedB) {
      const h0 = makeHash(x, y, 40);
      for (let i = 0; i < N; i++) h0.near(x[i], y[i], 70, j => { let sep = Math.abs(i - j); sep = Math.min(sep, N - sep) * ds; if (sep > 60 && Math.hypot(x[j] - x[i], y[j] - y[i]) < 70) crowd[i] = 1; });
    }
    const lie = (i, side) => {
      const s = i * ds, a = sid * 0.731 + side * 2.3, b = sid * 1.913 + side * 0.7;
      return U.clamp(0.5 + 0.5 * (0.62 * Math.sin(s / 173 + a) + 0.38 * Math.sin(s / 61 + b)), 0, 1);
    };
    // Between the kerb and a gravel trap real circuits keep a strip of tarmac, 1 to 2.5 m wide (the
    // surveys: gravel begins a metre out from the edge at the median, 7 m at the tenth farthest), so
    // a car that runs wide puts its wheels on to paving first and the gravel is not dragged on to the
    // track. ours began at the white line. runS: where the strip ends, measured like runW from the edge.
    const runS = [new Float64Array(N), new Float64Array(N)];
    // A circuit's run-off policy and room (sixth-layout circuits; older ones have neither and build as
    // before): real circuits differ widely here, Monza and Suzuka gravel, Sakhir and Abu Dhabi paved,
    // most a mix; the barrier stands 1 to 2 m out at Monaco, about 21 m at Monza, 33 at Sakhir.
    // ROOM scales a corner's run-off depth and the barrier's distance beyond it.
    const RO = def.runoff || null, ROOM = def.room || 1;
    for (let i = 0; i < N; i++) {
      for (let side = 0; side < 2; side++) {
        const sgn = side ? 1 : -1;
        // signed curvature of the corner we are in or approaching (scan ahead + behind)
        let kk = 0;
        for (let k = -Math.round(20 / ds); k <= Math.round(70 / ds); k++) {
          const v = kap[(i - k + N) % N]; if (Math.abs(v) > Math.abs(kk)) kk = v;
        }
        const outside = Math.abs(kk) > 1 / 500 && Math.sign(kk) !== sgn;
        const kb = (side ? kerbR : kerbL)[i] ? kerbW : 0;
        let t, rw, extra;
        if (def.style === 'street') {
          t = SURF.TARMAC; rw = 0.6; extra = 0;
        } else if (def.style === 'modern') {
          // (def.runoff 'mixed', sixth-layout circuits: gravel back on the outside of the fast
          // corners, as Lusail and Yas Marina keep it, the slow ones paved)
          if (outside && RO === 'mixed' && absK[i] > 1 / 260 && absK[i] < 1 / 90) { t = SURF.GRAVEL; rw = 12 + Math.min(26, absK[i] * 900) * ROOM; extra = 4 * ROOM; runS[side][i] = kb + 1.5; }
          else if (outside) { t = SURF.TARMAC; rw = 14 + Math.min(26, absK[i] * 900) * ROOM; extra = 6 * ROOM; }
          else { t = SURF.TARMAC; rw = 5; extra = fixedB || crowd[i] ? 8 * ROOM : 3 + 16 * Math.pow(lie(i, side), 1.3); }
        } else {
          if (outside && absK[i] > 1 / 260) {
            // (def.runoff: 'tarmac' paves every trap, 'mixed' the slow corners' only, where the heavy
            // braking is, as most circuits rebuilt since 2000 do; old circuits keep gravel)
            const paved = RO === 'tarmac' || (RO === 'mixed' && absK[i] > 1 / 70);
            const st = 1.0 + 1.5 * lie(i * 3, side + 4);
            if (paved) { t = SURF.TARMAC; rw = 12 + Math.min(26, absK[i] * 900) * ROOM; extra = 5 * ROOM; }
            else { t = SURF.GRAVEL; rw = (fixedB ? 0 : st) + 12 + Math.min(26, absK[i] * 900) * ROOM; extra = 4 * ROOM; runS[side][i] = kb + st; }
          } else { t = SURF.GRASS; rw = 4; extra = fixedB || crowd[i] ? 8 * ROOM : 1 + 13 * Math.pow(lie(i, side), 1.4); }
        }
        runT[side][i] = t; runW[side][i] = kb + rw;
        barr[side][i] = hwA[i] + kb + rw + extra;
      }
    }
    // (run-off set corner by corner by a designed circuit, js/circuitkit.js: def.runs, each [from, to (fractions of the
    // lap), side, surface, depth, room behind it, wedge]; over its first and last 15 m it eases from what is there by rule. wedge:
    // 0 the same depth all along, to 1 deepest two fifths of the way round and a third of it at the exit)
    if (def.runs) for (const r of def.runs) {
      const a = Math.round((((r[0] % 1) + 1) % 1) * N), n = Math.max(1, Math.round((((r[1] - r[0]) % 1 + 1) % 1) * N)), side = r[2], e = Math.max(1, Math.round(15 / ds));
      for (let q = 0; q <= n; q++) {
        const i = (a + q) % N, kb = (side ? kerbR : kerbL)[i] ? kerbW : 0, u = U.smooth(Math.min(1, Math.min(q, n - q) / e));
        const st = r[3] === SURF.GRAVEL ? 1.0 + 1.5 * lie(i * 3, side + 4) : 0, w0 = runW[side][i] - kb, b0 = barr[side][i] - hwA[i] - runW[side][i];
        runT[side][i] = r[3]; runS[side][i] = st ? kb + st : 0;
        const wq = q / n, wd = r[6] ? r[4] * (1 - r[6] * (1 - (wq < 0.42 ? U.lerp(0.5, 1, U.smooth(wq / 0.42)) : U.lerp(1, 0.3, U.smooth((wq - 0.42) / 0.58))))) : r[4];
        runW[side][i] = kb + U.lerp(w0, wd, u);
        // (the painted strip before a trap runs out to a point at both ends: cut square, its corner stood in the gravel)
        if (st && r[6]) runS[side][i] = kb + Math.max(0.05, st * U.smooth(Math.min(1, Math.min(q, n - q) * ds / 16)));
        barr[side][i] = hwA[i] + runW[side][i] + U.lerp(b0, r[5], u);
      }
    }
    // Where a bend's curvature only just touches the trap's threshold (260 m), the rule above laid a trap 2 to 14 m long, or a designed
    // run-off beside a trap left that much of it over.
    // Drawn, its ends taper over 14 m each: a small sand coloured triangle in the grass, with the wear along the white
    // line broken off either side of it. Nobody digs a trap shorter than 16 m: it is grass. The barrier stays where it was.
    for (let side = 0; side < 2; side++) {
      const T = runT[side], g = i => T[(i + N) % N] === SURF.GRAVEL, cut = [];
      for (let i = 0; i < N; i++) if (g(i) && !g(i - 1)) { let n = 1; while (n < N && g(i + n)) n++; if (n * ds < 16) cut.push([i, n]); }
      for (const [i, n] of cut) for (let q = 0; q < n; q++) { const k = (i + q) % N; T[k] = SURF.GRASS; runW[side][k] = ((side ? kerbR : kerbL)[k] ? kerbW : 0) + 4; runS[side][k] = 0; }
    }
    // Smooth barrier distance (max-filter then box blur) so walls run in long lines.
    for (let side = 0; side < 2; side++) {
      const b = barr[side];
      const r = Math.round((def.style === 'street' ? 10 : 30) / ds);
      const mx = new Float64Array(N);
      for (let i = 0; i < N; i++) { let m = 0; for (let k = -r; k <= r; k++) m = Math.max(m, b[(i + k + N) % N]); mx[i] = m; }
      for (let i = 0; i < N; i++) { let s = 0; for (let k = -r; k <= r; k++) s += mx[(i + k + N) % N]; b[i] = s / (2 * r + 1); }
    }

    // --- pit lane geometry (offset curve on one side of the centreline) ---
    const pit = Object.assign({}, def.pit);
    pit.sIn = (pit.entry + L) % L; pit.sOut = pit.exit; pit.len = (pit.sOut - pit.sIn + L) % L;
    // (how long the lane takes to leave and to rejoin: a def may give each, bIn and bOut, as real
    // lanes differ, from a sharp split off the last corner to a long shallow merge; 140 m otherwise)
    const blend = 140, bIn = pit.bIn || blend, bOut = pit.bOut || blend;
    const pitOff = new Float64Array(N).fill(NaN);
    for (let i = 0; i < N; i++) {
      const s = i * ds;
      const u = (s - pit.sIn + L) % L; // distance along the pit lane
      if (u > pit.len) continue;
      let o = pit.offset;
      if (u < bIn) o = U.lerp(hwA[i] - 1, pit.offset, U.smooth(u / bIn));
      else if (u > pit.len - bOut) o = U.lerp(pit.offset, hwA[i] - 1, U.smooth((u - (pit.len - bOut)) / bOut));
      // (a swing: where the lane runs further out than its boxes for a stretch, round whatever stands
      // between it and the track, as at Silverstone or Spa; s0 and s1 are metres from the line, signed,
      // easing out and back over sw.ease metres, 50 when not given)
      const sw = pit.swing;
      if (sw) { const r = ((s + L / 2) % L) - L / 2, e = Math.min(r - sw.s0, sw.s1 - r); if (e > 0) o += sw.extra * U.smooth(Math.min(1, e / (sw.ease || 50))); }
      pitOff[i] = o * pit.side;
    }
    // (where the lane joins or leaves on the inside of a tight bend it may not run out towards the
    // bend's centre, or the lane, its walls and kerbs fold back over themselves: there it joins sooner)
    const insideK = (i, sg) => { let c = 0; for (let q = -3; q <= 3; q++) c = Math.max(c, kap[(i + q + N) % N] * sg); return c; };
    {
      let cut = false;
      for (let i = 0; i < N; i++) {
        if (isNaN(pitOff[i])) continue;
        const u = (i * ds - pit.sIn + L) % L;
        if (u >= bIn && u <= pit.len - bOut) continue;
        const c = insideK(i, pit.side);
        if (c > 1e-4) { const lim = Math.max(hwA[i] - 1, 0.8 / c - pit.lane / 2 - 1); if (Math.abs(pitOff[i]) > lim) { pitOff[i] = lim * pit.side; cut = true; } }
      }
      // (and eases to that: no faster than 0.3 m sideways a metre)
      if (cut) for (let pass = 0; pass < 2; pass++) {
        for (let i = 0; i < N; i++) { const j = (i + 1) % N; if (!isNaN(pitOff[i]) && !isNaN(pitOff[j]) && Math.abs(pitOff[j]) > Math.abs(pitOff[i]) + 0.3 * ds) pitOff[j] = (Math.abs(pitOff[i]) + 0.3 * ds) * pit.side; }
        for (let i = N - 1; i >= 0; i--) { const j = (i + 1) % N; if (!isNaN(pitOff[i]) && !isNaN(pitOff[j]) && Math.abs(pitOff[i]) > Math.abs(pitOff[j]) + 0.3 * ds) pitOff[i] = (Math.abs(pitOff[j]) + 0.3 * ds) * pit.side; }
      }
    }
    pit.off = pitOff;
    // (the ground a swinging lane bends round, for js/render.js to build on: see js/trackgen2.js pitSwing)
    pit.pocket = pit.swing && pit.swing.obj ? Object.assign({ side: pit.side }, pit.swing.obj) : null;
    pit.limit = 80 / 3.6;
    pit.limitIn = (pit.sIn + bIn * 0.7) % L; pit.limitOut = (pit.sOut - bOut * 0.6 + L) % L;
    pit.boxS = teamPlaces(pit, L);
    pit.boxEnds = rowEnds(pit.boxS, L);
    // Barriers beside the pit: outer barrier beyond the garages, pit wall between.
    const ps = pit.side > 0 ? 1 : 0;
    const pitWall = new Float64Array(N).fill(NaN);
    for (let i = 0; i < N; i++) {
      if (isNaN(pitOff[i])) continue;
      const o = Math.abs(pitOff[i]);
      barr[ps][i] = Math.max(barr[ps][i], o + pit.lane / 2 + 1.0);
      // (where the lane swings out to leave a corner its run-off, the pit wall goes beside the lane and
      // the run-off keeps its surface)
      const sw = pit.swing, rs = sw && sw.cause === 'runoff' ? ((i * ds + L / 2) % L) - L / 2 : NaN, ro = !!sw && rs >= sw.s0 && rs <= sw.s1;
      if (o > hwA[i] + pit.lane / 2 + 1.5) pitWall[i] = ro ? o - pit.lane / 2 - 0.4 : Math.min(o - pit.lane / 2 - 0.4, hwA[i] + 4.5);
      if (!ro) runT[ps][i] = def.style === 'street' ? SURF.TARMAC : SURF.GRASS;
    }
    pit.wall = pitWall;

    // --- clamp barriers so neighbouring parts of the circuit never overlap ---
    const hash = makeHash(x, y, 40);
    for (let i = 0; i < N; i++) {
      for (let side = 0; side < 2; side++) {
        const sgn = side ? 1 : -1;
        let lim = barr[side][i];
        hash.near(x[i], y[i], 160, j => {
          let sep = Math.abs(i - j); sep = Math.min(sep, N - sep) * ds;
          if (sep < 120) return;
          const dx = x[j] - x[i], dy = y[j] - y[i];
          const along = dx * tx[i] + dy * ty[i];
          if (Math.abs(along) > 25) return;
          const lat = (dx * nx[i] + dy * ny[i]) * sgn;
          if (lat <= 0) return;
          const half = lat / 2;
          if (half < lim) lim = Math.max(hwA[i] + 1.2, half);
        });
        barr[side][i] = lim;
        runW[side][i] = Math.min(runW[side][i], lim - hwA[i] - 0.5);
      }
    }
    // --- on the inside of a tight bend no wall stands out past two thirds of its radius ---
    // (beyond the bend's centre an offset line folds back on itself: the wall, its kerb and its
    // run-off would be drawn as a crumpled loop; the pit lane keeps the room it needs)
    for (let side = 0; side < 2; side++) {
      const sgn = side ? 1 : -1;
      for (let i = 0; i < N; i++) {
        const c = insideK(i, sgn);
        if (c <= 1e-4) continue;
        const need = side === ps && !isNaN(pitOff[i]) ? Math.abs(pitOff[i]) + pit.lane / 2 + 0.3 : hwA[i] + 0.3;
        const lim = Math.max(need, 0.65 / c);
        if (barr[side][i] > lim) { barr[side][i] = lim; runW[side][i] = Math.min(runW[side][i], lim - hwA[i] - 0.5); }
      }
    }
    // --- and a wall closes in on the road no faster than 0.7 m a metre ---
    // (between two bends a wall that stood 50 m out beyond one bend's gravel had to come in to
    // 15 m on the inside of the next within a few metres: drawn, that step ran across the bend and
    // looped back over itself. Now it angles in, as a real wall does at a chicane. A generated
    // circuit's ground was cut to the walls as they stood before, so it keeps those, barrG, to
    // build the same: js/trackgen2.js groundFn)
    const barrG = fixedB ? [Float64Array.from(barr[0]), Float64Array.from(barr[1])] : null;
    const keep0 = [Float64Array.from(barr[0]), Float64Array.from(barr[1])];
    // (the two legs of a hairpin are under 120 m apart along the lap, so the clamp above let their
    // inside walls both stand 20 m out across a gap of 25: they crossed. Here they meet halfway)
    for (let i = 0; i < N; i++) {
      for (let side = 0; side < 2; side++) {
        const sgn = side ? 1 : -1;
        let lim = barr[side][i];
        hash.near(x[i], y[i], 90, j => {
          let sep = Math.abs(i - j); sep = Math.min(sep, N - sep) * ds;
          if (sep < 30 || sep >= 120) return;
          const dx = x[j] - x[i], dy = y[j] - y[i], d = Math.hypot(dx, dy);
          if (d > sep * 0.75) return;
          if (Math.abs(dx * tx[i] + dy * ty[i]) > 25) return;
          const lat = (dx * nx[i] + dy * ny[i]) * sgn;
          if (lat <= 0) return;
          if (lat / 2 < lim) lim = Math.max(hwA[i] + 1.2, lat / 2);
        });
        barr[side][i] = lim;
      }
    }
    for (let side = 0; side < 2; side++) {
      const b = barr[side], m = 0.7 * ds, keep = keep0[side];
      for (let pass = 0; pass < 2; pass++) {
        for (let i = 0; i < N; i++) { const j = (i + 1) % N; if (b[j] > b[i] + m) b[j] = b[i] + m; }
        for (let i = N - 1; i >= 0; i--) { const j = (i + 1) % N; if (b[i] > b[j] + m) b[i] = b[j] + m; }
      }
      for (let i = 0; i < N; i++) {
        // (the pit lane keeps the room it needs)
        if (side === ps && !isNaN(pitOff[i])) b[i] = Math.max(b[i], Math.min(keep[i], Math.abs(pitOff[i]) + pit.lane / 2 + 1.0));
        if (b[i] < keep[i]) runW[side][i] = Math.min(runW[side][i], b[i] - hwA[i] - 0.5);
      }
    }
    // (a lane drawn by the eighth layout, which may swing out further than any wall stood: the wall on
    // its far side always clears it, whatever the passes above did; on the lanes before that it does)
    if (pit.bIn) for (let i = 0; i < N; i++) if (!isNaN(pitOff[i])) barr[ps][i] = Math.max(barr[ps][i], Math.abs(pitOff[i]) + pit.lane / 2 + 1.0);
    // Deep paved run-off ends in gravel (2026-12-18, alive judges: the slow corners opened onto bare asphalt
    // pads 30 to 40 m deep; the rebuilt circuits pave the first 20 to 30 m, then a gravel bed to the tyre wall,
    // as Barcelona's T1 and the Red Bull Ring's T1). runG: where that bed begins, measured like runW from the
    // edge, 0 where there is none. It never touches runT, runW, runS or the barrier: the racing line, the AI's
    // soft run-off and the barrier's face stay as they were; only a car more than 22 m off the road meets it.
    const runG = [new Float32Array(N), new Float32Array(N)];
    if (def.style !== 'street') for (let side = 0; side < 2; side++) {
      const Gs = runG[side], T = runT[side], W = runW[side], kb0 = side ? kerbR : kerbL, e = Math.round(12 / ds), m0 = Math.round(24 / ds);
      for (let i = 0; i < N; i++) {
        if (T[i] !== SURF.TARMAC || (side === ps && !isNaN(pitOff[i]))) continue;
        const st = (kb0[i] ? kerbW : 0) + 22 + 6 * lie(i * 5, side + 7);
        if (W[i] - st > 6) Gs[i] = st;
      }
      // (none shorter than 24 m along the lap; the bed's inner edge swings out to the run-off's own edge over its first and last 12 m)
      const On = Uint8Array.from(Gs, v => (v > 0 ? 1 : 0));
      for (let i = 0; i < N; i++) {
        if (!On[i]) continue;
        let a = 0, b = 0;
        while (a < N && On[(i - a - 1 + N) % N]) a++;
        while (b < N && On[(i + b + 1) % N]) b++;
        if (a + b + 1 < m0) { Gs[i] = 0; continue; }
        const k = U.smooth(Math.min(a, b, e) / e);
        Gs[i] = Gs[i] + (W[i] - 0.5 - Gs[i]) * (1 - k);
        if (W[i] - Gs[i] < 1) Gs[i] = 0;
      }
    }
    // the tarmac strip: only in front of gravel, easing to nothing over the trap's first and last 10 m
    // (where the trap's own drawn edge narrows in, js/render3d.js runGw), never past the trap's far side
    for (let side = 0; side < 2; side++) {
      const S = runS[side], T = runT[side], e = Math.round(10 / ds);
      for (let i = 0; i < N; i++) if (T[i] !== SURF.GRAVEL) S[i] = 0;
      for (let i = 0; i < N; i++) {
        if (!S[i]) continue;
        let a = 0, b = 0;
        while (a < e && T[(i - a - 1 + N) % N] === SURF.GRAVEL) a++;
        while (b < e && T[(i + b + 1) % N] === SURF.GRAVEL) b++;
        const kb = (side ? kerbR : kerbL)[i] ? kerbW : 0;
        S[i] = Math.min(runW[side][i] - 1, kb + (S[i] - kb) * U.smooth(Math.min(a, b) / e));
        if (S[i] <= kb + 0.05) S[i] = 0;
      }
    }

    // --- sectors, DRS zones ---
    const sectors = [0, L * (def.s1 || 0.33), L * (def.s2 || 0.68)];
    const straightRuns = [], city = def.gen2 && def.style2 === 'city';
    {
      let i0 = -1;
      // find a starting index inside a corner so runs do not wrap awkwardly
      let start = 0;
      for (let i = 0; i < N; i++) if (Math.abs(kap[i]) > 1 / 300) { start = i; break; }
      for (let k = 0; k <= N; k++) {
        const i = (start + k) % N;
        // (a town street bends: a real street circuit's overtaking stretch is not ruler straight)
        const st = Math.abs(kap[i]) < (city ? 1 / 250 : 1 / 700);
        if (st && i0 < 0) i0 = k;
        if ((!st || k === N) && i0 >= 0) {
          const len = (k - i0) * ds;
          if (len > (city ? 300 : 380)) straightRuns.push({ s0: ((start + i0) % N) * ds, len });
          i0 = -1;
        }
      }
    }
    straightRuns.sort((a, b) => b.len - a.len);
    const drs = straightRuns.slice(0, 2).map(r => ({
      act: (r.s0 + 90) % L,
      end: (r.s0 + r.len - 60) % L,
      det: (r.s0 - 140 + L) % L,
    }));

    // --- grid slots (s measured backwards from the start line) ---
    const grid = [];
    for (let k = 0; k < 22; k++) {
      const back = 14 + k * 8;
      grid.push({ s: L - back, d: (k % 2 === 0 ? -1 : 1) * 3.2 * (def.poleSide || -pit.side) });
    }

    const tr = {
      def, id: def.id, name: def.name, N, L, ds, x, y, tx, ty, nx, ny, kap, zline: def.pts ? P.map(p => p[2]) : null,
      w, hw, hwA, kerbL, kerbR, kerbW, kerbH, runT, runW, runS, runG, barr, barrG, pit, sectors, drs, grid,
      filletWarn: tt.warn, dir: tt.dir,
      corners: 0,
    };
    // corner count for the menu card
    {
      let n = 0, inC = false;
      for (let i = 0; i < N; i++) {
        const c = Math.abs(kap[i]) > 1 / 220;
        if (c && !inC) n++;
        inC = c;
      }
      tr.corners = n;
    }
    // apexes for corner numbering: local curvature peaks, merged when close
    {
      const ap = [];
      const r = Math.round(30 / ds);
      for (let i = 0; i < N; i++) {
        const k = Math.abs(kap[i]);
        if (k < 1 / 260) continue;
        let peak = true;
        for (let q = -r; q <= r && peak; q++) if (q && Math.abs(kap[(i + q + N) % N]) > k) peak = false;
        if (peak) ap.push({ i, k: kap[i] });
      }
      const merged = [];
      for (const a of ap) {
        const last = merged[merged.length - 1];
        if (last && (a.i - last.i) * ds < 70 && Math.sign(a.k) === Math.sign(last.k)) { if (Math.abs(a.k) > Math.abs(last.k)) merged[merged.length - 1] = a; }
        else merged.push(a);
      }
      tr.apexes = merged;
      tr.corners = merged.length;
    }
    // Escape roads. Where a long straight ends in a hairpin or a chicane, real circuits pave a lane
    // straight on across the gravel, so a car that misses its braking point runs on to tarmac and
    // comes to a stop, not into the trap (Monza's first chicane and Turn 4, the Red Bull Ring's
    // Turn 3, Imola's Variante Tamburello; the study, E:/f1/env/circuitstudy RULES.md 6.6). The lane
    // leaves the lap where the corner begins and runs on along the straight's line, about as wide
    // as the track; it is tarmac only inside the run-off (the barriers and the rest stay as they
    // were). Parkland circuits only: a modern venue's run-off is all tarmac anyway.
    // (2026-12-13, the FIA's 2024 circuit maps and the surveyed circuits: a parkland lap has two to four, where a
    // straight of 500 m or so ends in a hairpin or a chicane; the longest approaches first, any from 450 m, topped up
    // to two from 250 m. It took every one from 300 m: Varenna and Bahia had seven, Ile Verte and Sierra none.)
    tr.esc = []; tr.escI = new Int16Array(N);
    const escCand = [];
    if (def.style !== 'street' && def.style !== 'modern') {
      const A = tr.apexes, straightK = 1 / 400;
      for (let q = 0; q < A.length; q++) {
        const a = A[q], R = 1 / Math.abs(a.k), nxt = A[(q + 1) % A.length];
        const chic = R < 160 && nxt && Math.sign(nxt.k) !== Math.sign(a.k) && ((nxt.i - a.i + N) % N) * ds < 95 && 1 / Math.abs(nxt.k) < 160;
        if (!(R < 80 || chic)) continue;
        // where the corner begins, and the straight before it
        let e0 = a.i, n = 0;
        while (n++ < N && Math.abs(kap[(e0 - 1 + N) % N]) > straightK) e0 = (e0 - 1 + N) % N;
        let app = 0; for (let k = e0 - 1; app < 600 && Math.abs(kap[(k + N) % N]) <= straightK * 1.6; k--) app += ds;
        if (app < 250) continue;
        // (on the corner's outside, and only where that side is a trap)
        const side = a.k > 0 ? 0 : 1, sg = side ? 1 : -1;
        if (runT[side][a.i] !== SURF.GRAVEL) continue;
        if (escCand.some(c => Math.abs(c.e0 - e0) * ds < 60 || Math.abs(c.e0 - e0) * ds > tr.L - 60)) continue;
        escCand.push({ e0, app, side, sg });
      }
      escCand.sort((p, q) => q.app - p.app);
      const pick = escCand.filter((c, n) => n < 4 && (c.app >= 450 || n < 2));
      for (const { e0, side, sg } of pick) {
        const w = Math.max(5, hwA[e0] * 0.85), off = sg * hwA[e0] * 0.35;
        const e = { side, ux: tx[e0], uy: ty[e0], ex: x[e0] + nx[e0] * off, ey: y[e0] + ny[e0] * off, len: 170, w };
        const id = tr.esc.push(e);
        for (let k = e0 - Math.round(10 / ds); k <= e0 + Math.round(240 / ds); k++) {
          const kk = (k + N) % N, sp = escSpan(tr, e, kk);
          if (sp && !tr.escI[kk]) tr.escI[kk] = id;
        }
      }
    }
    // A street circuit's escape roads (Monaco's Ste Devote, Mirabeau and the Nouvelle chicane, Baku's Turns 1 and 3,
    // the FIA's 2024 maps): three to six a lap, where the approach to a slow corner lines up with a side street. A lane
    // 8 m wide runs straight on from where the corner begins, 25 to 45 m long and closed at its end: the wall on the
    // corner's outside opens round it, and its floor is the street's tarmac. (tr.escStreet: for the renderer)
    // (not in a generated town, tr.gen2.city: its walls are the town's own, built from its streets by the frozen
    // generator, and an opening here would be in the physics only)
    tr.escStreet = [];
    if (def.style === 'street' && !(tr.gen2 && tr.gen2.city) && !def.gen2) {
      const A = tr.apexes, cand = [];
      for (let q = 0; q < A.length; q++) {
        const a = A[q]; if (1 / Math.abs(a.k) > 70) continue;
        let e0 = a.i, n = 0;
        while (n++ < N && Math.abs(kap[(e0 - 1 + N) % N]) > 1 / 300) e0 = (e0 - 1 + N) % N;
        let app = 0; for (let k = e0 - 1; app < 600 && Math.abs(kap[(k + N) % N]) <= 1 / 250; k--) app += ds;
        if (app < 120) continue;
        const side = a.k > 0 ? 0 : 1;
        if (!isNaN(tr.pit.off[e0]) && side === (tr.pit.side > 0 ? 1 : 0)) continue;
        if (cand.some(c => Math.abs(c.e0 - e0) * ds < 80)) continue;
        cand.push({ e0, app, side });
      }
      cand.sort((p, q) => q.app - p.app);
      for (const c of cand.slice(0, 5)) {
        const { e0, side } = c, sg = side ? 1 : -1, W = 8, len = 25 + Math.min(20, c.app / 20);
        // the lane: from the track's outside edge where the corner begins, straight on along the approach
        const ux = tx[e0], uy = ty[e0], cx0 = x[e0] + nx[e0] * sg * hwA[e0] * 0.45, cy0 = y[e0] + ny[e0] * sg * hwA[e0] * 0.45;
        const lo = Math.max(0, e0 - Math.round(15 / ds)), hi = e0 + Math.round((len + 60) / ds), b = tr.barr[side], open = [];
        for (let a2 = 0; a2 <= len; a2 += 1) for (let c2 = -W / 2; c2 <= W / 2; c2 += 1) {
          const px = cx0 + ux * a2 - uy * c2, py = cy0 + uy * a2 + ux * c2;
          let bj = -1, bd = 1e18;
          for (let k = lo; k <= hi; k++) { const kk = k % N, q2 = (px - x[kk]) ** 2 + (py - y[kk]) ** 2; if (q2 < bd) { bd = q2; bj = kk; } }
          const dd = (px - x[bj]) * nx[bj] + (py - y[bj]) * ny[bj];
          if (Math.sign(dd) !== sg) continue;
          const need = Math.abs(dd) + 0.6;
          if (need > b[bj]) { open.push(bj); b[bj] = need; }
        }
        if (!open.length) continue;
        // (its floor: the street's tarmac out to the opened wall)
        for (const j of open) { runT[side][j] = SURF.TARMAC; tr.runW[side][j] = Math.max(tr.runW[side][j], b[j] - hwA[j] - 0.5); }
        tr.escStreet.push({ side, i0: Math.min(...open), i1: Math.max(...open), e0, len, w: W, x: cx0, y: cy0, ux, uy });
      }
    }
    tr.hash = hash;
    topography(tr);
    return tr;
  }

  // ---------- topography ----------
  // Each venue sits on a smooth terrain height field; the circuit is draped over it and
  // smoothed the way a road is graded. Corners get banking toward the inside, kerbs get
  // a raised profile with ridges, and every surface gets its own roughness. The physics
  // reads all of this through roadZ(); the renderer through surfZ() and groundAt().
  const TERRAIN = {
    kestrel: { amp: 3.5, wl: 1100, bank: 0.03 },              // old airfield, gently rolling
    varenna: { amp: 5, wl: 1300, bank: 0.035 },               // parkland
    lucerne: { amp: 3, wl: 900, climb: 0.03, base: 3.5, bank: 0.012 }, // climbs away from the harbour
    hakone: { amp: 12, wl: 950, bank: 0.04 },                 // hillside
    rimal: { amp: 1.2, wl: 1500, bank: 0.025 },               // desert flat
    ileverte: { amp: 1.2, wl: 1300, bank: 0.012 },            // river island, nearly flat
    sierra: { amp: 22, wl: 1500, bank: 0.04 },                // mountainside
    bahia: { amp: 14, wl: 1100, bank: 0.045 },                // a natural bowl
    nordwald: { amp: 6, wl: 1400, bank: 0.03 },               // forest, rolling
    lonestar: { amp: 9, wl: 1600, bank: 0.03 },               // prairie hill
  };
  function terrainFn(def, minY) {
    const T = def.terrain || TERRAIN[def.id] || { amp: 2, wl: 1200 };
    const r = U.rng(def.seed * 7 + 3);
    const waves = [];
    for (let k = 0; k < 4; k++) {
      const a = r() * Math.PI * 2, f = 2 * Math.PI / (T.wl * (1 - k * 0.17));
      waves.push([Math.cos(a) * f, Math.sin(a) * f, r() * 6.283, 1 / (1 + k * 0.7)]);
    }
    const norm = waves.reduce((s, w) => s + w[3], 0);
    return (x, y) => {
      let h = 0;
      for (const [fx, fy, ph, w] of waves) h += Math.sin(x * fx + y * fy + ph) * w;
      h = h / norm * T.amp + (T.base || 0);
      if (T.climb) h += Math.max(0, y - minY) * T.climb;
      return h;
    };
  }
  function smoothLoop(a, sigmaSamples) {
    const n = a.length, R = Math.ceil(sigmaSamples * 3), w = [];
    let ws = 0;
    for (let k = -R; k <= R; k++) { const v = Math.exp(-0.5 * (k / sigmaSamples) ** 2); w.push(v); ws += v; }
    const out = new Float64Array(n);
    for (let i = 0; i < n; i++) { let s = 0; for (let k = -R; k <= R; k++) s += a[(i + k + n) % n] * w[k + R]; out[i] = s / ws; }
    return out;
  }
  // smooth value noise (deterministic)
  function hash1(i) { let h = (i * 374761393) ^ 0x5bd1e995; h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; }
  function vnoise(x) { const i = Math.floor(x), f = x - i, t = f * f * (3 - 2 * f); return hash1(i) * (1 - t) + hash1(i + 1) * t - 0.5; }

  function topography(tr) {
    const def = tr.def, N = tr.N, T = def.terrain || TERRAIN[def.id] || { bank: 0.02 };
    let minY = 1e9; for (let i = 0; i < N; i++) minY = Math.min(minY, tr.y[i]);
    // (a surveyed centreline brings its own heights, and its land from them: def.Hof)
    tr.H = def.Hof ? def.Hof(tr) : terrainFn(def, minY);
    tr.waterY = def.style === 'street' ? minY - 34 : null;
    const raw = new Float64Array(N);
    for (let i = 0; i < N; i++) raw[i] = tr.zline ? tr.zline[i] : tr.H(tr.x[i], tr.y[i]);
    const z = smoothLoop(raw, 30 / tr.ds);
    const dz = new Float64Array(N), ddz0 = new Float64Array(N), bank0 = new Float64Array(N);
    for (let i = 0; i < N; i++) {
      const a = z[(i - 1 + N) % N], b = z[(i + 1) % N];
      dz[i] = (b - a) / (2 * tr.ds);
      ddz0[i] = (b - 2 * z[i] + a) / (tr.ds * tr.ds);
      // banking toward the inside of real corners
      const k = tr.kap[i], g = U.smooth((Math.abs(k) - 1 / 450) / (1 / 130 - 1 / 450));
      bank0[i] = -Math.sign(k) * T.bank * g;
    }
    tr.z = z; tr.dz = dz; tr.ddz = smoothLoop(ddz0, 8 / tr.ds); tr.bank = smoothLoop(bank0, 25 / tr.ds);
    tr.rough = def.style === 'street' ? 0.007 : 0.004; // asphalt bump amplitude (m)
    // straight-line (X-mode) aero zones: no real corner within the next 120 m
    tr.xzone = new Uint8Array(N);
    const look = Math.round(120 / tr.ds);
    for (let i = 0; i < N; i++) {
      let ok = 1;
      for (let k = 0; k <= look && ok; k++) if (Math.abs(tr.kap[(i + k) % N]) > 1 / 600) ok = 0;
      tr.xzone[i] = ok;
    }
    tr.rubber = new Float32Array(N).fill(0.3);         // grip build-up on the racing line
  }

  // cross-slope with banking, tapering back to level beyond the kerbs
  function crossZ(tr, i, d) {
    if (tr.survey) return F1.RealTracks.profH(tr, i, d); // (a surveyed circuit: its measured ground across, camber and kerbs included)
    const E = tr.hwA[i] + tr.kerbW, b = tr.bank[i], ad = Math.abs(d);
    if (ad <= E) return b * d;
    const e = Math.min(ad - E, 12);
    return Math.sign(d) * b * (E + e - e * e / 24);
  }
  // A modern circuit's kerb is almost flat: it starts flush with the track, rises gently across its inner half (the
  // FIA describes the first part of the Red Bull Ring's kerbs as "almost flat") to a low crown, and its outer edge
  // eases back down to meet the run-off flush, so nothing a car runs onto is a step. Tall kerbs launch cars, which
  // is why the FIA keeps them low. kerbH is the crown, 8 mm in fast corners to 22 mm in slow ones (js/raceline.js).
  // (Until 2026-12-13 it climbed to its full height over the inner 30 per cent, 12 to 35 mm, and dropped off in the
  // last 10 cm: a step that looked and rode like a raised block.)
  function kerbZ(tr, i, d) {
    if (tr.survey) return 0; // (the survey's heights carry its kerbs already)
    const side = d > 0 ? tr.kerbR : tr.kerbL;
    if (!side[i]) return 0;
    const e = Math.abs(d) - tr.hwA[i];
    if (e < -0.05 || e > tr.kerbW) return 0;
    const kw = tr.kerbW, u = Math.min(1, Math.max(0, (e + 0.05) / (0.55 * kw + 0.05)));
    const out = e > kw - 0.3 ? Math.max(0, (kw - e) / 0.3) : 1;
    return (tr.kerbH ? tr.kerbH[i] : 0.015) * u * u * (3 - 2 * u) * out * out * (3 - 2 * out);
  }
  function surfZ(tr, i, d) { return tr.z[i] + crossZ(tr, i, d) + kerbZ(tr, i, d); }
  // the same surface, interpolated continuously along the lap (for anything that moves)
  function surfS(tr, s, d) {
    const f = (((s % tr.L) + tr.L) % tr.L) / tr.ds, i = Math.floor(f) % tr.N, j = (i + 1) % tr.N, t = f - Math.floor(f);
    const a = tr.z[i] + crossZ(tr, i, d), b = tr.z[j] + crossZ(tr, j, d);
    return a + (b - a) * t + kerbZ(tr, t < 0.5 ? i : j, d);
  }
  // The road under a point, for drawing what stands on it: height, grade and banking, all continuous as the point
  // moves. The lap's samples stand 2 m apart; taking the nearest one's values, or the distance along its
  // tangent (which runs long or short off the centre of a bend), made a drawn car step up and down as
  // it passed from one to the next, by centimetres on a steep hairpin. Here the point is placed on the very
  // patch of road it is over: between which two samples' cross lines, and how far across from one to the other.
  // out: { z, dz, bank, tx, ty, d, i, t }; null where the point is off the lap's reach (the caller falls back).
  // An imported circuit's pit lane where it is out of the lap's reach (js/realtracks.js ownLane): the height, the slope
  // along the lane and the tilt across it at a point on it; null anywhere else.
  function laneAt(tr, px, py, i, out) {
    const F = tr.pit.farI; if (!F || !F[i]) return null;
    const W = tr.pit.path; let k = -1, bd = 200;
    for (let q = Math.max(0, F[i] - 9), z = Math.min(W.n, tr.pit.farE[i] + 8); q < z; q++) if (W.far[q]) { const d = (W.x[q] - px) ** 2 + (W.y[q] - py) ** 2; if (d < bd) { bd = d; k = q; } }
    if (k < 0) return null;
    const a = Math.max(0, k - 1), b = Math.min(W.n - 1, k + 1), u = (px - W.x[k]) * W.tx[k] + (py - W.y[k]) * W.ty[k], e = -(px - W.x[k]) * W.ty[k] + (py - W.y[k]) * W.tx[k];
    out = out || {};
    out.k = k; out.e = e; out.u = u;
    out.dz = (W.z[b] - W.z[a]) / Math.max(1, b - a); out.bank = W.b[k]; out.z = W.z[k] + out.dz * u + out.bank * e; out.tx = W.tx[k]; out.ty = W.ty[k]; out.d = 0; out.i = i; out.t = 0;
    return out;
  }
  function roadUnder(tr, px, py, hint, out) {
    if (tr.pit.farI) {
      const i = ((hint % tr.N) + tr.N) % tr.N, q = laneAt(tr, px, py, i, out);
      // (on the road beside it, or before and after that part of the lane, the lap's own ground holds)
      if (q) { const dx = px - tr.x[i], dy = py - tr.y[i]; if ((Math.abs(q.e) < 3 && Math.abs(q.u) < 2) || Math.abs(dy * tr.tx[i] - dx * tr.ty[i]) > tr.hwA[i] + 0.5 || Math.abs(dx * tr.tx[i] + dy * tr.ty[i]) > 6) return q; }
    }
    const N = tr.N, X = tr.x, Y = tr.y, TX = tr.tx, TY = tr.ty;
    // how far ahead of sample j's cross line the point is
    const g = j => (px - X[j]) * TX[j] + (py - Y[j]) * TY[j];
    let i = ((hint % N) + N) % N, j = (i + 1) % N, a = g(i), b = g(j), n = 0;
    for (; n < 12 && !(a >= 0 && b < 0); n++) {
      if (a < 0) { j = i; b = a; i = (i - 1 + N) % N; a = g(i); } else { i = j; a = b; j = (j + 1) % N; b = g(j); }
    }
    if (n === 12) return null;
    // where between the two the cross line through the point lies (the tangent turns on the way)
    const f = t => (px - X[i] - (X[j] - X[i]) * t) * (TX[i] + (TX[j] - TX[i]) * t) + (py - Y[i] - (Y[j] - Y[i]) * t) * (TY[i] + (TY[j] - TY[i]) * t);
    let lo = 0, hi = 1, t = a / (a - b);
    for (let k = 0; k < 6; k++) {
      const v = f(t);
      if (Math.abs(v) < 1e-5) break;
      if (v > 0) { lo = t; a = v; } else { hi = t; b = v; }
      t = lo + (hi - lo) * a / (a - b);
    }
    const L = (A) => A[i] + (A[j] - A[i]) * t, tx = L(TX), ty = L(TY), l = Math.hypot(tx, ty) || 1;
    // (the normals are the tangents turned, so the same blend serves)
    const d = ((px - L(X)) * L(tr.nx) + (py - L(Y)) * L(tr.ny)) / l;
    const za = tr.z[i] + crossZ(tr, i, d) + kerbZ(tr, i, d), zb = tr.z[j] + crossZ(tr, j, d) + kerbZ(tr, j, d);
    out = out || {};
    out.z = za + (zb - za) * t; out.dz = L(tr.dz); out.bank = L(tr.bank);
    // (an imported circuit: the slopes of the ground right there, over a car's length and width, not the road's as a whole)
    if (tr.survey && tr.survey.exact) {
      const p = (i - 1 + N) % N, q = (j + 1) % N, h = k => tr.z[k] + crossZ(tr, k, d), w = k => (crossZ(tr, k, d + 0.8) - crossZ(tr, k, d - 0.8)) / 1.6, c = 1 / (2 * tr.ds);
      out.dz = ((h(j) - h(p)) * (1 - t) + (h(q) - h(i)) * t) * c; out.bank = w(i) * (1 - t) + w(j) * t;
    }
    out.tx = tx / l; out.ty = ty / l; out.d = d; out.i = i; out.t = t;
    return out;
  }
  // The road's fine unevenness (2026-12-13), laid out over distance the way ISO 8608 measures roads: a displacement
  // spectrum Gd(n) = Gd(n0) (n / n0)^-2 with n0 = 0.1 cycles per metre, built here from five octaves of noise at
  // 16, 8, 4, 2 and 1 m wavelengths, each octave's height the spectrum's share of it (n0 sqrt(0.71 Gd wavelength)).
  // gd 5.7e-6 m^3 for a circuit's asphalt keeps the old texture's height (1.1 mm RMS), smooth for ISO class A
  // (up to 32e-6, typical 16e-6); street circuits 17e-6, class A's middle, as their old texture was 1.75 times
  // rougher. A tyre feels the road averaged over its contact patch (patch, 0.2 m long), which takes out what is
  // shorter: each octave is scaled by the patch's own average over a wave, sin(x) / x with x = pi patch / wavelength
  // (0.76 at 1 m). The car's end of it, the tyre enveloping a kerb edge over distance, is js/car.js ROAD_ENV.
  const ROAD = { gd: 5.7e-6, gdStreet: 17e-6, patch: 0.2 };
  const ROAD_WL = [16, 8, 4, 2, 1], ROAD_SIG = 0.2487; // (the noise's own RMS, measured)
  function roadOct(tr) {
    const key = ROAD.gd + ROAD.gdStreet * 7 + ROAD.patch * 13 + (tr.rough || 0);
    if (tr.roadOct && tr.roadKey === key) return tr.roadOct;
    const gd = (tr.def && tr.def.style === 'street') || tr.rough > 0.005 ? ROAD.gdStreet : ROAD.gd, o = new Float64Array(ROAD_WL.length);
    for (let k = 0; k < o.length; k++) {
      const wl = ROAD_WL[k], x = Math.PI * ROAD.patch / wl;
      o[k] = 0.1 * Math.sqrt(0.707 * gd * wl) / ROAD_SIG * (x > 1e-6 ? Math.sin(x) / x : 1);
    }
    tr.roadOct = o; tr.roadKey = key;
    return o;
  }
  // what a tyre feels: surface height plus fine roughness by surface type (physics only)
  function roadZ(tr, i, along, d, surf, s) {
    const j = (i + 1) % tr.N, f = U.clamp(along / tr.ds, -1, 1);
    let h = surfZ(tr, i, d) + (f > 0 ? (tr.z[j] - tr.z[i]) * f : (tr.z[i] - tr.z[(i - 1 + tr.N) % tr.N]) * f);
    let amp = 0, wl = 7;
    if (surf === SURF.KERB) { h += 0.0025 * Math.sin(s * Math.PI * 2 / 0.9); amp = 0.003; } // (the cast ribs, a few mm)
    else if (surf === SURF.GRASS) { amp = 0.02; wl = 3; }
    else if (surf === SURF.GRAVEL) { amp = 0.028; wl = 1.6; }
    if (amp) h += amp * (vnoise(s / wl + d * 0.17) + 0.5 * vnoise(s / (wl * 0.37) - d * 0.29 + 40));
    else {
      const o = roadOct(tr);
      h += o[0] * vnoise(s / 16 + d * 0.04) + o[1] * vnoise(s / 8 - d * 0.09 + 40) + o[2] * vnoise(s / 4 + d * 0.17 + 80)
        + o[3] * vnoise(s / 2 - d * 0.29 + 120) + o[4] * vnoise(s + d * 0.53 + 160);
    }
    return h;
  }
  // the fine unevenness alone, for ground whose height comes from elsewhere (js/acmesh.js): as roadZ lays it
  function roughZ(tr, surf, s, d) {
    let amp = 0, wl = 7, h = 0;
    if (surf === SURF.KERB) { h = 0.0025 * Math.sin(s * Math.PI * 2 / 0.9); amp = 0.003; } else if (surf === SURF.GRASS) { amp = 0.02; wl = 3; } else if (surf === SURF.GRAVEL) { amp = 0.028; wl = 1.6; }
    if (amp) return h + amp * (vnoise(s / wl + d * 0.17) + 0.5 * vnoise(s / (wl * 0.37) - d * 0.29 + 40));
    const o = roadOct(tr); // (its two longest waves are the mesh's own shape)
    return o[2] * vnoise(s / 4 + d * 0.17 + 80) + o[3] * vnoise(s / 2 - d * 0.29 + 120) + o[4] * vnoise(s + d * 0.53 + 160);
  }
  // ground height anywhere: the road surface near the circuit, blended out to the terrain
  // the renderer's gentle undulation of the land out past the barriers (js/render3d.js undGrid), read
  // bilinearly; 0 where it has none (the simulation never sets it)
  function undAt(g, x, y) {
    const u = (x - g.x0) / g.cell, v = (y - g.z0) / g.cell, i = Math.floor(u), j = Math.floor(v);
    if (i < 0 || j < 0 || i >= g.nx - 1 || j >= g.nz - 1) return 0;
    const fu = u - i, fv = v - j, k = j * g.nx + i, h = g.h;
    return (h[k] * (1 - fu) + h[k + 1] * fu) * (1 - fv) + (h[k + g.nx] * (1 - fu) + h[k + g.nx + 1] * fu) * fv;
  }
  function groundAt(tr, x, y) {
    return tr.und ? groundAt0(tr, x, y) + undAt(tr.und, x, y) : groundAt0(tr, x, y);
  }
  function groundAt0(tr, x, y) {
    if (tr.H2) return tr.H2(x, y); // an elevation-aware circuit's own cut-and-filled ground
    let best = -1, bd = 1e18;
    tr.hash.near(x, y, 160, i => { const dd = (x - tr.x[i]) ** 2 + (y - tr.y[i]) ** 2; if (dd < bd) { bd = dd; best = i; } });
    const Ht = tr.H(x, y);
    if (best < 0) return Ht;
    const d = (x - tr.x[best]) * tr.nx[best] + (y - tr.y[best]) * tr.ny[best];
    const side = d > 0 ? 1 : 0;
    const edge = Math.max(tr.barr[side][best], Math.abs(tr.pit.off[best]) + tr.pit.lane || 0) + 6;
    const road = tr.z[best] + crossZ(tr, best, d);
    const e = Math.abs(d) - edge, w = U.smooth(e / 60);
    // def.banks (m): the circuit runs in a cutting through wooded hills, as at Spa or the old
    // Nurburgring: earth banks climb from just past the barriers, higher in some stretches
    // than others, and ease back into the terrain further out
    const bank = tr.def.banks ? tr.def.banks * (0.35 + 0.65 * (0.5 + 0.5 * vnoise(best * tr.ds / 260 + side * 17))) * U.smooth(e / 28) * (1 - U.smooth((e - 70) / 110)) : 0;
    return U.lerp(road, Ht, w) + bank;
  }

  // ---------- queries ----------
  // Project a world point onto the centreline starting from a hint index.
  // Returns {i, s, d, u} where d is signed lateral offset (+ right).
  function locate(tr, px, py, hint, out) {
    const N = tr.N, x = tr.x, y = tr.y;
    let i = hint;
    if (i == null || i < 0) {
      let best = 1e18;
      for (let j = 0; j < N; j += 2) {
        const d = (x[j] - px) ** 2 + (y[j] - py) ** 2;
        if (d < best) { best = d; i = j; }
      }
    }
    const dist2 = j => (x[j] - px) ** 2 + (y[j] - py) ** 2;
    let d0 = dist2(i);
    for (let it = 0; it < 400; it++) {
      const a = (i + 1) % N, b = (i - 1 + N) % N;
      const da = dist2(a), db = dist2(b);
      if (da < d0 && da <= db) { i = a; d0 = da; }
      else if (db < d0) { i = b; d0 = db; }
      else break;
    }
    // refine on the segment toward the next sample
    const dx = px - x[i], dy = py - y[i];
    const along = dx * tr.tx[i] + dy * tr.ty[i];
    const d = dx * tr.nx[i] + dy * tr.ny[i];
    let s = i * tr.ds + along;
    if (s < 0) s += tr.L; else if (s >= tr.L) s -= tr.L;
    out = out || {};
    out.i = i; out.s = s; out.d = d; out.along = along;
    return out;
  }

  function surfaceAt(tr, i, d) {
    const ad = Math.abs(d);
    const side = d > 0 ? 1 : 0;
    const po = tr.pit.off[i];
    if (!isNaN(po) && Math.abs(d - po) < tr.pit.lane / 2) return SURF.PIT;
    if (ad <= tr.hwA[i]) return SURF.ASPHALT;
    const e = ad - tr.hwA[i];
    const kerb = side ? tr.kerbR[i] : tr.kerbL[i];
    if (kerb && e < tr.kerbW) return SURF.KERB;
    if (tr.escI && tr.escI[i] && e < tr.runW[side][i]) {
      const sp = escSpan(tr, tr.esc[tr.escI[i] - 1], i);
      if (sp && d >= sp[0] && d <= sp[1]) return SURF.TARMAC;
    }
    if (e < tr.runW[side][i]) return tr.runS && e < tr.runS[side][i] ? SURF.TARMAC : tr.runG && tr.runG[side][i] > 0 && e >= tr.runG[side][i] ? SURF.GRAVEL : tr.runT[side][i];
    return tr.def.style === 'street' ? SURF.TARMAC : (tr.def.style === 'modern' ? SURF.GRAVEL : SURF.GRASS);
  }

  // An escape road's span across the lap's cross-section at sample i: [d0, d1] (signed, as d), or
  // null where it does not cross. The lane is a straight strip (Tracks.build: tr.esc), the section a
  // line through the centreline along its normal; both of the strip's bounds are linear in d.
  function escSpan(tr, e, i) {
    if (!e) return null;
    const px = tr.x[i] - e.ex, py = tr.y[i] - e.ey, nx = tr.nx[i], ny = tr.ny[i];
    let lo = -1e9, hi = 1e9;
    const lim = (c, g, a, b) => { // a <= c + g d <= b
      if (Math.abs(g) < 1e-9) { if (c < a || c > b) { lo = 1; hi = 0; } return; }
      let d0 = (a - c) / g, d1 = (b - c) / g; if (d0 > d1) { const t = d0; d0 = d1; d1 = t; }
      lo = Math.max(lo, d0); hi = Math.min(hi, d1);
    };
    lim(px * e.ux + py * e.uy, nx * e.ux + ny * e.uy, 0, e.len);
    lim(-px * e.uy + py * e.ux, -nx * e.uy + ny * e.ux, -e.w, e.w);
    // (only on the escape's own side, beyond the track and its kerb, inside the run-off)
    const sg = e.side ? 1 : -1, kb = (e.side ? tr.kerbR[i] : tr.kerbL[i]) ? tr.kerbW : 0;
    const a0 = tr.hwA[i] + kb, a1 = tr.hwA[i] + tr.runW[e.side][i];
    if (sg > 0) { lo = Math.max(lo, a0); hi = Math.min(hi, a1); } else { lo = Math.max(lo, -a1); hi = Math.min(hi, -a0); }
    return hi - lo > 0.3 ? [lo, hi] : null;
  }

  function pointAt(tr, s, d) {
    const L = tr.L;
    s = ((s % L) + L) % L;
    const f = s / tr.ds;
    const i = Math.floor(f) % tr.N, j = (i + 1) % tr.N, t = f - Math.floor(f);
    const px = U.lerp(tr.x[i], tr.x[j], t), py = U.lerp(tr.y[i], tr.y[j], t);
    const nxv = U.lerp(tr.nx[i], tr.nx[j], t), nyv = U.lerp(tr.ny[i], tr.ny[j], t);
    return [px + nxv * d, py + nyv * d, Math.atan2(U.lerp(tr.ty[i], tr.ty[j], t), U.lerp(tr.tx[i], tr.tx[j], t))];
  }

  // Forward distance from s1 to s2 around the lap.
  const fwd = (tr, s1, s2) => ((s2 - s1) % tr.L + tr.L) % tr.L;
  const inRange = (tr, s, a, b) => fwd(tr, a, s) <= fwd(tr, a, b);

  // the default circuits first (js/defaults.js: what the menus and the calendars show), then the eleven before them
  // (DEFS: in no list any more, kept for what was saved on them), the real ones (js/realtracks.js adds them here, not
  // listed either, but for a track the player imported), then generated ones (made on demand from the seed in the id)
  const REAL = [];
  const GEN = new Map();
  function byId(id) {
    const d = findDef(id), n = d && !d.light && F1.MapNames && F1.MapNames[d.id]; // the player's own name for a saved circuit
    if (n) d.name = n;
    return d;
  }
  function findDef(id) {
    const d = F1.Tracks.CIRCUITS.find(x => x.id === id) || DEFS.find(x => x.id === id) || REAL.find(x => x.id === id) || GEN.get(id);
    if (d) return d;
    const m = /^gen-(\d+)$/.exec(id || '');
    if (m && F1.TrackGen) { const g = F1.TrackGen.make(+m[1]); GEN.set(g.id, g); return g; }
    // the elevation-aware generator (js/trackgen2.js): gen2-<style>-<seed>-<candidate>
    if (/^gen2-/.test(id || '') && F1.TrackGen3 && F1.TrackGen3.parseId(id)) return F1.TrackGen3.defById(id);
    if (/^gen2-/.test(id || '') && F1.TrackGen2) return F1.TrackGen2.defById(id);
    return null;
  }
  // the scenery and sky set a circuit borrows (generated circuits reuse a venue's)
  const lookOf = tr => (tr.def && tr.def.look) || tr.id;
  // which trees line the circuit: firs, quiver trees or broadleaf
  const treesOf = tr => (tr.def && tr.def.trees) || ({ hakone: 'fir', rimal: 'quiver' })[lookOf(tr)] || 'broad';

  // the name a circuit's saves go under (best laps, ghosts, learned lines): a circuit rebuilt on new
  // ground under its old id carries an edition (def.ed), so saves made on the old one are not used
  const saveId = id => { const d = DEFS.find(t => t.id === id); return d && d.ed ? id + '@' + d.ed : id; };
  F1.Tracks = { DEFS, REAL, CIRCUITS: [], list: () => DEFS.concat(REAL), byId, saveId, lookOf, treesOf, build, makeHash, byTile, TILE_R, locate, surfaceAt, escSpan, pointAt, fwd, inRange, DS, surfZ, surfS, roadUnder, laneAt, roadZ, roughZ, groundAt, crossZ, ROAD, TEAM_PLACES, rowEnds };
})(typeof window !== 'undefined' ? window : globalThis);
