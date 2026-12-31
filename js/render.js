// World renderer. The circuit is pre-built into 100 m chunks of Path2D geometry
// (asphalt, kerbs, run-off, lines, barriers, pit lane) so each frame only fills the
// chunks on screen. Scenery is bucketed on a grid and culled the same way.
(function (G) {
  'use strict';
  const F1 = G.F1;
  const U = F1.U, Tracks = F1.Tracks, SURF = F1.SURF, Sprites = F1.Sprites;

  const THEMES = {
    park: {
      grassA: '#4f7d36', grassB: '#568640', grassN: ['#47722f', '#5c8c45', '#4a7832'],
      gravel: '#cdb88e', gravelN: ['#bba578', '#dccaa2', '#c4ad82', '#a99470'],
      asphalt: '#3a3d42', asphaltN: ['#33363a', '#41444a', '#2f3236', '#46494e'],
      runoff: '#474a4f', runoffN: ['#404347', '#4e5156'],
      ground: '#4f7d36', groundN: ['#47722f', '#5c8c45'], bg: 'grass',
      tree: ['#2f5a24', '#36652a', '#2a5120'], treeHi: '#4b7d39',
    },
    modern: {
      grassA: '#6c8f3e', grassB: '#73974a', grassN: ['#62853a', '#7aa04e'],
      gravel: '#d9c08f', gravelN: ['#cfb27d', '#e2cc9f', '#c9ab76'],
      asphalt: '#36393e', asphaltN: ['#2f3236', '#3d4045', '#2b2e32'],
      runoff: '#6d7072', runoffN: ['#646769', '#77797b'],
      ground: '#dcc496', groundN: ['#d2b886', '#e6d1a8', '#cdb27f', '#e9d7b4'], bg: 'ground',
      tree: ['#4d6b2c', '#56763a'], treeHi: '#7c9a50', palms: true,
    },
    street: {
      grassA: '#5b7e3c', grassB: '#628544', grassN: ['#557739'],
      gravel: '#cdb88e', gravelN: ['#bba578'],
      asphalt: '#3c3f44', asphaltN: ['#35383c', '#43464b', '#303337'],
      runoff: '#55585d', runoffN: ['#4e5156', '#5c5f64'],
      ground: '#9b978e', groundN: ['#928e85', '#a4a097', '#8b877e', '#aaa69d'], bg: 'ground',
      water: '#1f5873',
      tree: ['#3c6a2c', '#447432'], treeHi: '#5e8f45', city: true,
    },
  };

  const CHUNK = 50;

  // (built in steps: each yield a place where it may stop for the page to draw, js/game.js buildWorldAsync;
  // build runs it whole)
  const build = (tr, ctx) => { const it = buildG(tr, ctx); for (;;) { const r = it.next(); if (r.done) return r.value; } };
  function* buildG(tr, ctx) {
    const style = tr.def.style;
    const theme = THEMES[style];
    const W = { tr, theme, chunks: [], decor: [], buckets: new Map(), pats: Sprites.makePatterns(ctx, theme) };
    const N = tr.N;
    const P = (i, d) => { i = (i + N) % N; return [tr.x[i] + tr.nx[i] * d, tr.y[i] + tr.ny[i] * d]; };

    for (let a = 0; a < N; a += CHUNK) {
      yield '2d chunks';
      const b = Math.min(N, a + CHUNK); // inclusive end index b (wraps)
      const ch = { a, b, minx: 1e9, miny: 1e9, maxx: -1e9, maxy: -1e9 };
      const strip = (fo, fi, i0 = a, i1 = b + 1) => { // polygon between two offset functions (1 sample overlap hides seams)
        const p = new Path2D();
        let first = true;
        for (let i = i0; i <= i1; i++) { const q = P(i, fo(i % N)); if (first) { p.moveTo(q[0], q[1]); first = false; } else p.lineTo(q[0], q[1]); }
        for (let i = i1; i >= i0; i--) { const q = P(i, fi(i % N)); p.lineTo(q[0], q[1]); }
        p.closePath();
        return p;
      };
      for (let i = a; i <= b; i++) {
        for (const sd of [-1, 1]) {
          const q = P(i, sd * (tr.barr[sd > 0 ? 1 : 0][i % N] + 6));
          ch.minx = Math.min(ch.minx, q[0]); ch.maxx = Math.max(ch.maxx, q[0]);
          ch.miny = Math.min(ch.miny, q[1]); ch.maxy = Math.max(ch.maxy, q[1]);
        }
        const po = tr.pit.off[i % N];
        if (!isNaN(po)) {
          const q = P(i, po + Math.sign(po) * 40);
          ch.minx = Math.min(ch.minx, q[0]); ch.maxx = Math.max(ch.maxx, q[0]);
          ch.miny = Math.min(ch.miny, q[1]); ch.maxy = Math.max(ch.maxy, q[1]);
        }
      }
      ch.asphalt = strip(k => -tr.hwA[k], k => tr.hwA[k]);
      // run-off bands by surface, per side, as runs
      ch.gravel = new Path2D(); ch.tarmac = new Path2D(); ch.verge = new Path2D();
      for (const side of [0, 1]) {
        const sg = side ? 1 : -1;
        let i = a;
        while (i < b) {
          const t = tr.runT[side][i % N];
          let j = i;
          while (j < b && tr.runT[side][j % N] === t) j++;
          const path = t === SURF.GRAVEL ? ch.gravel : t === SURF.TARMAC ? ch.tarmac : ch.verge;
          if (path !== ch.verge || style !== 'park') {
            path.addPath(strip(k => sg * (tr.hwA[k] + 0.2), k => sg * (tr.hwA[k] + tr.runW[side][k]), i, Math.min(b, j)));
          }
          i = j;
        }
      }
      // kerbs (alternating 2 m blocks)
      ch.kerbR = new Path2D(); ch.kerbW = new Path2D();
      for (const side of [0, 1]) {
        const sg = side ? 1 : -1, kb = side ? tr.kerbR : tr.kerbL;
        for (let i = a; i < b; i++) {
          if (!kb[i % N]) continue;
          const h0 = tr.hwA[i % N], h1 = tr.hwA[(i + 1) % N], p1 = P(i, sg * (h0 - 0.05)), p2 = P(i + 1, sg * (h1 - 0.05)), p3 = P(i + 1, sg * (h1 + tr.kerbW)), p4 = P(i, sg * (h0 + tr.kerbW));
          const path = (i % 2) ? ch.kerbR : ch.kerbW;
          path.moveTo(p1[0], p1[1]); path.lineTo(p2[0], p2[1]); path.lineTo(p3[0], p3[1]); path.lineTo(p4[0], p4[1]); path.closePath();
        }
      }
      // white edge lines
      ch.lines = new Path2D();
      ch.lines.addPath(strip(k => -tr.hwA[k] + 0.05, k => -tr.hwA[k] + 0.32));
      ch.lines.addPath(strip(k => tr.hwA[k] - 0.32, k => tr.hwA[k] - 0.05));
      // rubbered-in racing line
      if (tr.line) ch.rubber = strip(k => tr.line.off[k] - 1.15, k => tr.line.off[k] + 1.15);
      // barriers
      ch.wall = new Path2D(); ch.tyres = new Path2D();
      for (const side of [0, 1]) {
        const sg = side ? 1 : -1;
        let first = true;
        for (let i = a; i <= b; i++) {
          const q = P(i, sg * (tr.barr[side][i % N] + 0.45));
          if (first) { ch.wall.moveTo(q[0], q[1]); first = false; } else ch.wall.lineTo(q[0], q[1]);
        }
        // tyre walls where there is a gravel trap
        let on = false;
        for (let i = a; i <= b; i++) {
          const g = tr.runT[side][i % N] === SURF.GRAVEL;
          const q = P(i, sg * (tr.barr[side][i % N] - 0.6));
          if (g && !on) { ch.tyres.moveTo(q[0], q[1]); on = true; } else if (g) ch.tyres.lineTo(q[0], q[1]); else on = false;
        }
      }
      // pit lane
      ch.pit = new Path2D(); ch.pitLines = new Path2D(); ch.pitWall = new Path2D();
      let pitAny = false;
      {
        let i = a;
        while (i < b) {
          if (isNaN(tr.pit.off[i % N])) { i++; continue; }
          let j = i;
          while (j < b && !isNaN(tr.pit.off[(j + 1) % N])) j++;
          if (j > i) {
            const L2 = tr.pit.lane / 2;
            ch.pit.addPath(strip(k => tr.pit.off[k] - L2, k => tr.pit.off[k] + L2, i, j));
            ch.pitLines.addPath(strip(k => tr.pit.off[k] - L2 + 0.05, k => tr.pit.off[k] - L2 + 0.3, i, j));
            ch.pitLines.addPath(strip(k => tr.pit.off[k] + L2 - 0.3, k => tr.pit.off[k] + L2 - 0.05, i, j));
            pitAny = true;
          }
          i = j + 1;
        }
        let first = true;
        for (let k = a; k <= b; k++) {
          const pw = tr.pit.wall[k % N];
          if (isNaN(pw)) { first = true; continue; }
          const q = P(k, tr.pit.side * (pw + 0.3));
          if (first) { ch.pitWall.moveTo(q[0], q[1]); first = false; } else ch.pitWall.lineTo(q[0], q[1]);
        }
      }
      ch.hasPit = pitAny;
      W.chunks.push(ch);
    }

    // start line, grid boxes, DRS lines, braking boards
    W.marks = new Path2D(); W.checker = [];
    {
      const hw = tr.hwA[0];
      // start / finish: chequered band
      for (let r = 0; r < 2; r++) for (let k = 0; k < Math.ceil(2 * hw / 0.8); k++) {
        if ((k + r) % 2) continue;
        const d0 = -hw + k * 0.8, d1 = Math.min(hw, d0 + 0.8);
        const s0 = r * 0.8 - 0.8;
        const q1 = Tracks.pointAt(tr, s0, d0), q2 = Tracks.pointAt(tr, s0 + 0.8, d0), q3 = Tracks.pointAt(tr, s0 + 0.8, d1), q4 = Tracks.pointAt(tr, s0, d1);
        W.checker.push([q1, q2, q3, q4]);
      }
      // grid boxes: an open-backed bracket per slot
      for (let k = 0; k < 20; k++) {
        const g = tr.grid[k];
        const a1 = Tracks.pointAt(tr, g.s + 2.9, g.d - 1.15), a2 = Tracks.pointAt(tr, g.s + 2.9, g.d + 1.15);
        const b1 = Tracks.pointAt(tr, g.s + 1.9, g.d - 1.15), b2 = Tracks.pointAt(tr, g.s + 1.9, g.d + 1.15);
        W.marks.moveTo(b1[0], b1[1]); W.marks.lineTo(a1[0], a1[1]); W.marks.lineTo(a2[0], a2[1]); W.marks.lineTo(b2[0], b2[1]);
      }
      W.drsLines = new Path2D();
      for (const z of tr.drs) {
        for (const s of [z.act, z.det]) {
          for (let k = 0; k < 8; k++) {
            const hs = tr.hwA[Math.round(s / tr.ds) % tr.N], d0 = -hs + (k + 0.25) * 2 * hs / 8, d1 = d0 + 2 * hs / 16;
            const q1 = Tracks.pointAt(tr, s, d0), q2 = Tracks.pointAt(tr, s, d1);
            W.drsLines.moveTo(q1[0], q1[1]); W.drsLines.lineTo(q2[0], q2[1]);
          }
        }
      }
      // braking boards (3 / 2 / 1 stripes at 150 / 100 / 50 m before the braking point)
      W.boards = [];
      for (const z of tr.brakeZones) {
        if (z.vIn - z.vOut < 18) continue;
        const i0 = Math.floor(z.s0 / tr.ds) % tr.N;
        let k = 0;
        for (let q = 0; q < 60; q++) k += tr.kap[(i0 + q) % tr.N];
        const side = k > 0 ? -1 : 1; // outside of the corner
        [150, 100, 50].forEach((m, n) => {
          const s = (z.s0 - m + 40 + tr.L) % tr.L;
          const i = Math.floor(s / tr.ds) % tr.N;
          const d = side * (tr.hwA[i] + tr.kerbW + 2.2);
          const [x, y, h] = Tracks.pointAt(tr, s, d);
          W.boards.push({ x, y, h, n: 3 - n, i, side });
        });
      }
    }

    yield* buildSceneryG(W);
    yield '2d minimap';
    // minimap
    W.mini = buildMini(tr);
    return W;
  }

  // ---------- scenery ----------
  function clearance(tr, x, y, extra, W) {
    // true if the point is clear of the circuit (beyond barriers + extra) and of buildings
    let ok = true;
    if (W && W.solid) for (const b of W.solid) if ((x - b.x) ** 2 + (y - b.y) ** 2 < b.r * b.r) return false;
    if (W && W.roadCells && W.roadCells.has(Math.floor(x / 4) * 65536 + Math.floor(y / 4))) return false;
    tr.hash.near(x, y, 80, i => {
      if (!ok) return;
      const dx = x - tr.x[i], dy = y - tr.y[i];
      const along = dx * tr.tx[i] + dy * tr.ty[i];
      if (Math.abs(along) > tr.ds * 2.5) return;
      const d = dx * tr.nx[i] + dy * tr.ny[i];
      const side = d > 0 ? 1 : 0;
      let lim = tr.barr[side][i] + extra;
      const po = tr.pit.off[i];
      if (!isNaN(po) && Math.sign(po) === Math.sign(d)) lim = Math.max(lim, Math.abs(po) + tr.pit.lane / 2 + 26 + extra);
      if (Math.abs(d) < lim) ok = false;
    });
    return ok;
  }

  // true if the point lies inside the loop the centreline draws (even-odd rule)
  function inLoopOf(tr, x, y) {
    let c = false;
    for (let i = 0, j = tr.N - 1; i < tr.N; j = i++) { const yi = tr.y[i], yj = tr.y[j]; if ((yi > y) !== (yj > y) && x < (tr.x[j] - tr.x[i]) * (y - yi) / (yj - yi) + tr.x[i]) c = !c; }
    return c;
  }
  // Where the crowd stands and the recovery cranes park: the outside of every corner tighter than
  // 400 m radius, from 85 m before its apex to 130 m past it (js/render3d.js buildFansG puts the
  // spectators there, behind their own fence 4 m behind the barrier, and marshalLayout a crane by
  // the post past the apex). [side][sample] = 1 there; the trees near the track keep out of it.
  function crowdZone(tr) {
    const N = tr.N, ds = tr.ds, z = [new Uint8Array(N), new Uint8Array(N)];
    for (const c of tr.apexes || []) {
      if (Math.abs(c.k) < 1 / 400) continue;
      const oS = c.k > 0 ? 0 : 1;
      for (let q = -Math.round(85 / ds); q <= Math.round(130 / ds); q++) z[oS][((c.i + q) % N + N) % N] = 1;
    }
    return z;
  }

  // How far a point lies behind the circuit's walls (m, negative: on the road side of them), against
  // every part of the lap nearby, not only the nearest point: at a hairpin or beside a parallel
  // straight a point can be well clear of its own stretch and on another.
  function wallGap(tr, x, y) {
    let g = 1e9;
    tr.hash.near(x, y, 60, i => {
      const dx = x - tr.x[i], dy = y - tr.y[i];
      if (Math.abs(dx * tr.tx[i] + dy * tr.ty[i]) > tr.ds * 0.75) return;
      const d = dx * tr.nx[i] + dy * tr.ny[i];
      g = Math.min(g, Math.abs(d) - tr.barr[d > 0 ? 1 : 0][i]);
    });
    return g;
  }
  // the least wallGap over a box (centre x, y; w along angle a, h across), its edges every 2 m
  function boxGap(tr, x, y, w, h, a) {
    const ca = Math.cos(a), sa = Math.sin(a);
    let g = 1e9;
    const at = (u, v) => { g = Math.min(g, wallGap(tr, x + u * ca - v * sa, y + u * sa + v * ca)); };
    for (let u = -w / 2; u <= w / 2 + 1e-6; u += Math.max(0.5, w / Math.ceil(w / 2))) { at(u, -h / 2); at(u, h / 2); }
    for (let v = -h / 2; v <= h / 2 + 1e-6; v += Math.max(0.5, h / Math.ceil(h / 2))) { at(-w / 2, v); at(w / 2, v); }
    return g;
  }
  // On a town circuit the trees stand close behind the walls, and a crown must not reach out over
  // the road at a driver's eye: past the wall by 0.6 m at most (a palm's fronds sit high, 2 m). A
  // tree too close for its crown gets a smaller one (not under 2.4 m), and one with no room for even
  // that is left out. (Fitted after the tree is drawn from the dice, so no other tree changes place.)
  function crownFits(W, it) {
    const g = wallGap(W.tr, it.x, it.y);
    if (g > 60) return true;
    // (along the tunnel no crown may reach over its wall at all, or the leaves show inside it)
    const tr = W.tr, T = F1.R3Tunnel && F1.R3Tunnel.of(tr);
    let inTun = false;
    if (T) tr.hash.near(it.x, it.y, 40, i => { const rel = ((i - T.i0) % tr.N + tr.N) % tr.N; if (rel <= T.i1 - T.i0 + 8 || rel >= tr.N - 8) inTun = true; });
    const reach = inTun ? g - 0.8 : g + (it.type === 'palm' ? 2 : 0.6);
    if (it.r <= reach) return true;
    if (reach < 2.4) return false;
    it.r = reach;
    return true;
  }

  // which way the pit lane itself runs at lap distance s (from its line 7 m either side, a garage's width); NaN off its ends
  function laneHeading(tr, s) {
    const at = q => { const f = (((q % tr.L) + tr.L) % tr.L) / tr.ds, i = Math.floor(f) % tr.N, j = (i + 1) % tr.N; return Tracks.pointAt(tr, q, tr.pit.off[i] + (tr.pit.off[j] - tr.pit.off[i]) * (f - Math.floor(f))); };
    const a = at(s - 7), b = at(s + 7);
    return Math.atan2(b[1] - a[1], b[0] - a[0]);
  }
  function addDecor(W, item) {
    if (W.crownGuard && (item.type === 'tree' || item.type === 'palm') && !crownFits(W, item)) return;
    W.decor.push(item);
    const r = item.r || Math.hypot(item.w || 0, item.h || 0);
    const c0 = Math.floor((item.x - r) / 200), c1 = Math.floor((item.x + r) / 200);
    const r0 = Math.floor((item.y - r) / 200), r1 = Math.floor((item.y + r) / 200);
    for (let cx = c0; cx <= c1; cx++) for (let cy = r0; cy <= r1; cy++) {
      const k = cx + ',' + cy;
      let a = W.buckets.get(k); if (!a) W.buckets.set(k, a = []);
      a.push(item);
    }
  }

  function* buildSceneryG(W) {
    const tr = W.tr, th = W.theme, rnd = U.rng(tr.def.seed || 1);
    let mnx = 1e9, mny = 1e9, mxx = -1e9, mxy = -1e9;
    for (let i = 0; i < tr.N; i++) { mnx = Math.min(mnx, tr.x[i]); mny = Math.min(mny, tr.y[i]); mxx = Math.max(mxx, tr.x[i]); mxy = Math.max(mxy, tr.y[i]); }
    const pad = 260;
    W.bounds = { x0: mnx - pad, y0: mny - pad, x1: mxx + pad, y1: mxy + pad };

    W.solid = [];
    // a generated harbour town (js/trackgen2.js) brings its own coastline, streets and buildings
    const town = tr.gen2 && tr.gen2.city ? tr.gen2 : null;
    // harbour for the street circuit: water north of the main straight
    if (th.city && !town) {
      W.water = { y: Math.min(...Array.from(tr.y)) - 34 };
    }
    // garages and pit building behind the pit lane
    {
      const pit = tr.pit;
      for (let b = 0; b < pit.boxS.length; b++) {
        const s = pit.boxS[b];
        const i = Math.floor(s / tr.ds) % tr.N;
        if (isNaN(pit.off[i])) continue;
        const off = pit.off[i] + pit.side * (pit.lane / 2 + 5.5);
        let [x, y, h] = Tracks.pointAt(tr, s, off);
        const team = F1.Data.TEAMS[b];
        // (an imported circuit's own place for the team; its garage, where ours is drawn, behind it)
        if (pit.spots) {
          const q = pit.spots[b], g = pit.workSide * 8.7;
          addDecor(W, { type: 'garage', x: q.x - Math.sin(q.h) * g, y: q.y + Math.cos(q.h) * g, h: q.h, w: 14, d: 9, team, r: 10 });
          addDecor(W, { type: 'box', x: q.x, y: q.y, h: q.h, team, r: 4 });
          continue;
        }
        // (a garage and its crew stand square to the lane, not to the lap: where the lane is still swinging out from the
        // track beside them, as along a whole short street lane, the row stood in steps, each garage turned 5 degrees to
        // the cars in front of it)
        const hl = laneHeading(tr, s);
        if (hl === hl && Math.abs(F1.U.wrapAngle(hl - h)) > 0.006) {
          const [qx, qy] = Tracks.pointAt(tr, s, pit.off[i]), g = pit.side * (pit.lane / 2 + 5.5);
          h = hl; x = qx - Math.sin(h) * g; y = qy + Math.cos(h) * g;
        }
        addDecor(W, { type: 'garage', x, y, h, w: 14, d: 9, team, r: 10 });
        const [bx, by] = Tracks.pointAt(tr, s, pit.off[i] + pit.side * 2.6);
        addDecor(W, { type: 'box', x: bx, y: by, h, team, r: 4 });
      }
      // pit building roof spanning the garages
      const s0 = pit.boxEnds[0] - 12, s1 = pit.boxEnds[1] + 12 + (pit.boxEnds[1] < pit.boxEnds[0] ? tr.L : 0);
      const pts = [];
      if (!pit.path) for (let s = s0; s <= s1; s += 6) {
        const i = Math.floor(((s % tr.L) + tr.L) % tr.L / tr.ds) % tr.N;
        if (isNaN(pit.off[i])) continue;
        const o = pit.off[i] + pit.side * (pit.lane / 2 + 10);
        pts.push(Tracks.pointAt(tr, s, o).slice(0, 2), Tracks.pointAt(tr, s, o + pit.side * 16).slice(0, 2));
      }
      if (pts.length > 4) {
        const left = pts.filter((_, k) => k % 2 === 0), right = pts.filter((_, k) => k % 2 === 1);
        const poly = left.concat(right.reverse());
        let cx = 0, cy = 0; for (const p of poly) { cx += p[0]; cy += p[1]; }
        addDecor(W, { type: 'poly', pts: poly, x: cx / poly.length, y: cy / poly.length, r: 160, fill: '#c9cdd2', edge: '#9aa0a8', roof: true, seed: 5 });
        for (const q of poly) W.solid.push({ x: q[0], y: q[1], r: 20 });
      }
    }
    // grandstands: along the main straight (opposite the pits) and at the slow and medium corners
    // (def.crowd, sixth-layout circuits: how built up the venue is. Real ones range from a few stands
    // along the start and two corners (Spa, Imola) to stands all round the stadium sections and the
    // main straight (Silverstone, COTA, Mexico City). Without it: as before, 12 stands at most)
    const CR = tr.def.crowd || 'normal', lenK = CR === 'big' ? 1.5 : CR === 'sparse' ? 0.7 : 1, nMax = CR === 'big' ? 15 : CR === 'sparse' ? 6 : 12;
    const stands = [{ s: tr.L - 120, len: 180 * lenK, side: -tr.pit.side }];
    for (const z of tr.brakeZones) if (z.vOut < 45) {
      let k = 0;
      const i0 = Math.floor(z.s1 / tr.ds);
      for (let q = -10; q < 20; q++) k += tr.kap[(i0 + q + tr.N) % tr.N];
      stands.push({ s: z.s1 - 30, len: 90 * lenK, side: k > 0 ? -1 : 1 });
    }
    // Infield stands: where two parts of the lap pass 75 to 220 m apart with open ground between,
    // real circuits put a stand there that watches both (the Red Bull Ring's middle sector, Suzuka's
    // chicane, inside La Source at Spa; the study, R5.5). Up to two, by a slow corner, 600 m apart.
    if (!W.town && tr.def.style2 !== 'city' && tr.def.style !== 'street' && tr.hash) {
      const inf = [], N = tr.N, ds = tr.ds, step = Math.max(1, Math.round(10 / ds)), r150 = Math.round(150 / ds);
      const slowNear = i => { for (let q = -r150; q <= r150; q += step) if (Math.abs(tr.kap[(i + q + N) % N]) > 1 / 120) return true; return false; };
      for (let i = 0; i < N && inf.length < 2; i += step) {
        if (!isNaN(tr.pit.off[i])) continue;
        let best = null;
        tr.hash.near(tr.x[i], tr.y[i], 220, j => { let sep = Math.abs(i - j); sep = Math.min(sep, N - sep) * ds; if (sep < 500) return; const d = Math.hypot(tr.x[j] - tr.x[i], tr.y[j] - tr.y[i]); if (d < 75 || d > 220) return; if (!best || d < best.d) best = { j, d }; });
        if (!best || !slowNear(i)) continue;
        const dl = (tr.x[best.j] - tr.x[i]) * tr.nx[i] + (tr.y[best.j] - tr.y[i]) * tr.ny[i], side = dl > 0 ? 1 : -1;
        if (Math.abs(dl) - tr.barr[side > 0 ? 1 : 0][i] - Math.max(tr.barr[0][best.j], tr.barr[1][best.j]) < 40) continue;
        if (inf.some(o => Math.abs(o.s - i * ds) < 600)) continue;
        inf.push({ s: i * ds, len: 60, side });
      }
      stands.splice(1, 0, ...inf);
      W.infield = inf;
    }
    // (a town has room for a few temporary stands only: the start, and the three slowest corners)
    // A stand is built along the barrier line in 8 m segments, so it bends with the track as the
    // stands round a real circuit's corners do, and runs as long as the ground allows: its length is
    // drawn per site (main straight 145 to 270 m, a corner 40 to 140 m), a site's line breaks where a
    // segment would reach the road (its own stretch curving away, another part of the lap) and a long
    // line is sometimes split by an access gap. Every segment of a stand carries its run number and
    // place (it.run, it.seq), and render3d.js builds each run as one continuous stand. (They were
    // straight 28 m boxes every 30 m, alike in length, each with its own end walls.)
    // (a circuit written by hand, js/circuits.js, names its stands: the first is the main one, each as long as given)
    // (layout 12: what stands where is worked out in js/surround-plan.js; its stands come below, whole)
    if (tr.s12) yield* F1.Surround.planG(tr);
    const PL = tr.plan || null;
    if (PL && PL.stands.length) { stands.length = 0; for (const q of PL.stands) stands.push({ s: q.s, len: q.len, side: q.side, back: q.back, kind: q.kind, rows: q.rows, fix: 1 }); W.infield = []; }
    // (Harbour City from layout 13 on: the generator has kept ground free for its stands, js/trackharbour.js)
    const own = town && town.site && town.site.stands; if (own) { stands.length = 0; for (const q of own) stands.push({ s: q.s, len: q.len, side: q.side, fix: 1 }); }
    const sel = tr.s12 ? [] : own || PL && PL.stands.length ? stands : town && town.big ? stands.slice(0, 1).concat(stands.slice(1).sort((a, b) => a.s - b.s).slice(0, 8)) : W.town || tr.def.style2 === 'city' ? stands.slice(0, 1).concat(stands.slice(1).sort((a, b) => a.s - b.s).filter((_, k) => k % 2 === 0).slice(0, 3)) : stands.slice(0, nMax);
    const dryAt = (x, y) => !(town && town.big) || town.big.inland(x, y) > 11; // (none on a big city's quay)
    // (the scenery dice: the old boxes drew one number each, and the trees and the rest after them
    // keep their places only if as many are drawn here)
    for (const st of sel) for (let s = st.s - st.len / 2; s < st.s + st.len / 2; s += 30) {
      const i = Math.floor(((s % tr.L) + tr.L) % tr.L / tr.ds) % tr.N, side = st.side > 0 ? 1 : 0;
      const [x, y] = Tracks.pointAt(tr, s, st.side * (tr.barr[side][i] + 9));
      if (clearance(tr, x, y, 4)) rnd();
    }
    const SEG = 8, wrap = s => ((s % tr.L) + tr.L) % tr.L;
    let runN = 0;
    for (let si = 0; si < sel.length; si++) {
      const st = sel[si], sr = U.rng(Math.floor(st.s * 7 + 101 * (tr.def.seed || 1)) + si), side = st.side > 0 ? 1 : 0;
      // (a fifth longer than the stands once were: the gaps between the units below take about that
      // much of the line, so the site seats about as many as before)
      const len = st.fix ? st.len : 1.2 * st.len * (si === 0 ? 0.8 + 0.7 * sr() : 0.45 + 1.1 * sr());
      const n = Math.max(3, Math.round(len / SEG)), s0 = st.s - n * SEG / 2;
      // the line: 9 m behind the barrier, held at the deepest barrier within 24 m and eased, so the
      // stand steps back smoothly where the run-off widens instead of in jumps
      const base = [];
      for (let k = 0; k < n; k++) { const ss = s0 + (k + 0.5) * SEG, i = Math.floor(wrap(ss) / tr.ds) % tr.N; base.push(tr.barr[side][i] + 9 + (st.back || 0)); }
      const held = base.map((_, k) => { let m = 0; for (let q = -3; q <= 3; q++) m = Math.max(m, base[Math.min(n - 1, Math.max(0, k + q))]); return m; });
      const line = held.map((_, k) => { let a = 0, c = 0; for (let q = -2; q <= 2; q++) { a += held[Math.min(n - 1, Math.max(0, k + q))]; c++; } return Math.max(base[k], a / c); });
      // each segment: the least extra set-back (0 to 6 m) that clears it, eased over its neighbours
      const need = line.map((o, k) => {
        const ss = s0 + (k + 0.5) * SEG;
        for (let back = 0; back <= 6; back += 1.5) {
          const [bx, by, h] = Tracks.pointAt(tr, ss, st.side * (o + back));
          if (!clearance(tr, bx, by, 4) || !dryAt(bx, by)) continue;
          if (boxGap(tr, bx + 0.15 * st.side * -Math.sin(h), by + 0.15 * st.side * Math.cos(h), SEG + 0.6, 12.5, h) >= 1) return back;
        }
        return null;
      });
      const back = need.map((_, k) => { let m = need[k]; if (m == null) return null; for (let q = -2; q <= 2; q++) { const v = need[k + q]; if (v != null) m = Math.max(m, v); } return m; });
      // runs of clear segments, each cut into units: a real stand is built in units of 35 to 110 m
      // (p50 about 40 m) with an access gap between them, several in a row where the site is long
      // (the study of nine circuits' 3D models, E:/f1/real/study ENVIRONMENT.md R7). Here 5 to 7
      // segments (40 to 56 m) a unit at a corner, 7 to 9 (56 to 72 m) along the main straight, the
      // run shared out evenly among them with a gap of two segments (16 m) between neighbours.
      // (Each unit is a run of its own to js/render3d.js, so it picks its own kind and height.)
      const runs = []; let cur = null;
      for (let k = 0; k < n; k++) { if (back[k] == null) { cur = null; continue; } if (!cur) runs.push(cur = []); cur.push(k); }
      const parts = [], GAP = 2;
      for (const r of runs) {
        const want = si === 0 ? 7 + 2 * sr() : 5 + 2 * sr();
        const m = Math.max(1, Math.round((r.length + GAP) / (want + GAP))), u = (r.length - (m - 1) * GAP) / m;
        for (let q = 0; q < m; q++) parts.push(r.slice(Math.round(q * (u + GAP)), Math.round(q * (u + GAP) + u)));
      }
      for (const r of parts) {
        if (r.length < 3) continue;
        const run = ++runN, seed = Math.floor(sr() * 1e6);
        // (the stand's line, eased over 64 m so it bends and steps back as one; never nearer the
        // track than a segment needs: segments set back by different amounts had made a sawtooth)
        const o = r.map(k => line[k] + back[k]), L = o.length;
        const mx = o.map((_, q) => { let m = 0; for (let d = -4; d <= 4; d++) m = Math.max(m, o[Math.min(L - 1, Math.max(0, q + d))]); return m; });
        const sm = mx.map((_, q) => { let a = 0; for (let d = -4; d <= 4; d++) a += mx[Math.min(L - 1, Math.max(0, q + d))]; return Math.max(o[q], a / 9); });
        // (each segment faces along the stand's own line, prev to next: where the line steps back it
        // runs at an angle to the track, and segments square to the track made a staircase)
        const P = r.map((k, q) => Tracks.pointAt(tr, s0 + (k + 0.5) * SEG, st.side * sm[q]));
        const head = q => { const A = P[Math.max(0, q - 1)], B = P[Math.min(L - 1, q + 1)]; return Math.atan2(B[1] - A[1], B[0] - A[0]); };
        // (a generator's own stands: measured once more as they will stand, and none at all rather than one on the road)
        if (own && P.some(([x, y], q) => boxGap(tr, x, y, SEG + 0.6, 12.5, head(q)) < 0.5)) continue;
        // (every stand: measured as it is drawn, with a stair tower 4.25 m wide past each end. The segments were cleared before the line
        // was
        // eased, and without the towers: one of Lucerne's stood 6 m over the wall on the lap behind it. A piece over the wall at an end is
        // left
        // off, and a stand with one in its middle, or with fewer than three left, is not built)
        const over = (q, e) => {
          const h = head(q);
          return boxGap(tr, P[q][0] + Math.cos(h) * e * 2.125, P[q][1] + Math.sin(h) * e * 2.125, SEG + Math.abs(e) * 4.25, 12.5, h)
            < -0.15;
        };
        let q0 = 0, q1 = L - 1;
        while (q1 - q0 > 1 && over(q0, -1)) q0++;
        while (q1 - q0 > 1 && over(q1, 1)) q1--;
        if (q1 - q0 < 2 || P.some((_, q) => q > q0 && q < q1 && over(q, 0))) continue;
        P.forEach(([x, y], q) => {
          if (q < q0 || q > q1) return;
          const h = head(q);
          addDecor(W, { type: 'stand', x, y, h, w: SEG, d: 12, side: st.side, seed: seed + q, r: 10, run, seq: q, n: r.length, main: si === 0, kind: st.kind || null, rows: st.rows || 0 });
          W.solid.push({ x, y, r: 13 });
        });
      }
    }
    if (tr.s12) for (const st of tr.s12.stands) { const run = ++runN; st.segs.forEach((e, q) => { addDecor(W, { type: 'stand', x: e.x, y: e.y, h: e.h, w: SEG, d: 12, side: st.side, seed: st.seed + q, r: 10, run, seq: q, n: st.n, main: st.main, kind: st.kind, rows: st.rows }); W.solid.push({ x: e.x, y: e.y, r: 13 }); }); }
    // The ground a swinging pit lane bends round (js/tracks.js tr.pit.pocket, js/trackgen2.js
    // pitSwing 'around'): a group of the circuit's ordinary units between the pit wall and the lane,
    // built as the rest of the venue is, so the bend has something real to go round. Stands are the
    // usual 8 m segments, one unit to each 40 to 60 m slot of the pocket with a 5 to 15 m gap to the
    // next; hospitality, media and paddock blocks are the pit building's own glass blocks (the poly
    // decor, 13 m, three storeys), one to a slot with a 6 m alley between. Each unit follows the track
    // round, its front at the pocket's track-side edge (d0, 2 m behind the pit wall), facing the track.
    // Trees, tents and the rest already keep out of the pit lane's band (clearance); the units also
    // join W.solid.
    const pk = tr.pit && tr.pit.pocket;
    if (pk && pk.units > 0 && pk.s1 > pk.s0) {
      const u = (pk.s1 - pk.s0) / pk.units, sd = pk.side > 0 ? 1 : -1;
      for (let q = 0; q < pk.units; q++) {
        const a = pk.s0 + q * u;
        if (pk.kind === 'stands') {
          const m = Math.max(3, Math.floor((u - 5) / SEG)), b0 = a + (u - m * SEG) / 2, run = ++runN, seed = 7919 * (q + 1) + (tr.def.seed || 1);
          const P = []; for (let k = 0; k < m; k++) P.push(Tracks.pointAt(tr, b0 + (k + 0.5) * SEG, sd * (pk.d0 + 6.4)));
          P.forEach(([x, y], k) => {
            const A = P[Math.max(0, k - 1)], B = P[Math.min(m - 1, k + 1)], h = Math.atan2(B[1] - A[1], B[0] - A[0]);
            addDecor(W, { type: 'stand', x, y, h, w: SEG, d: 12, side: sd, seed: seed + k, r: 10, run, seq: k, n: m, pocket: 1 });
            W.solid.push({ x, y, r: 13 });
          });
        } else {
          const e0 = a + 3, e1 = a + u - 3, inner = [], outer = [];
          for (let s = e0; s <= e1 + 1e-6; s += Math.min(4, (e1 - e0) / 2)) { inner.push(Tracks.pointAt(tr, s, sd * pk.d0).slice(0, 2)); outer.push(Tracks.pointAt(tr, s, sd * (pk.d0 + pk.depth)).slice(0, 2)); }
          const poly = inner.concat(outer.reverse());
          let cx = 0, cy = 0; for (const p of poly) { cx += p[0]; cy += p[1]; }
          cx /= poly.length; cy /= poly.length;
          addDecor(W, { type: 'poly', pts: poly, x: cx, y: cy, r: Math.hypot(u, pk.depth) / 2 + 4, fill: '#c9cdd2', edge: '#9aa0a8', roof: true, seed: 11 + q, pocket: pk.kind });
          for (const p of poly) W.solid.push({ x: p[0], y: p[1], r: 6 });
          W.solid.push({ x: cx, y: cy, r: Math.max(8, pk.depth / 2 + 2) });
        }
      }
    }
    // The service roads: on every real circuit a road runs right behind the barriers and fences, on
    // both sides, for nearly the whole lap (median 100 % of the lap has one within 100 m, about 27 m
    // from the centreline; the study of 13 permanent F1 circuits, E:/f1/env/circuitstudy RULES.md
    // R9.2): marshals, recovery trucks and ambulances use it, and the marshal posts stand on it. Laid
    // 8 m behind the barrier (past the fence and the posts), broken where something stands in the way
    // (the pits and paddock, a grandstand, another part of the lap). Trees and the rest keep off it.
    // One road, on the outside of the loop: a second one on the infield side kept every tree 12 m
    // or more behind both barriers, where the real ones start 5 to 8 m behind (p10; the study of nine
    // circuits' 3D models, E:/f1/real/study ENVIRONMENT.md R6). The infield side now has its trees
    // close; the road still passes within 100 m of the whole lap, as the surveyed roads do.
    W.service = [];
    if (PL) planGround(W, PL);
    if (tr.s12) surroundGround(W, tr.s12);
    else if (!town && !th.city && tr.def.style !== 'street' && !(PL && !PL.service)) {
      const N = tr.N, step = Math.max(1, Math.round(4 / tr.ds));
      // (the loop's inside: the side a point 40 m out lies in the loop on, at most samples)
      let inR = 0, tot = 0;
      for (let i = 0; i < N; i += Math.max(1, Math.round(20 / tr.ds))) { const [x, y] = Tracks.pointAt(tr, i * tr.ds, 40); tot++; if (inLoopOf(tr, x, y)) inR++; }
      W.roadSide = inR * 2 > tot ? 0 : 1;
      for (const side of [W.roadSide]) {
        const sg = side ? 1 : -1;
        let cur = null;
        for (let i = 0; i <= N + step; i += step) {
          const k = i % N, [x, y] = Tracks.pointAt(tr, k * tr.ds, sg * (tr.barr[side][k] + 8));
          if (i <= N && clearance(tr, x, y, 4.5, W)) { if (!cur) W.service.push(cur = { side, pts: [] }); cur.pts.push([x, y, k]); }
          else cur = null;
        }
      }
      // (the ring's two ends meet at the lap's start: one piece)
      for (const side of [0, 1]) {
        const P = W.service.filter(r => r.side === side);
        if (P.length > 1) { const a = P[0], z = P[P.length - 1]; if (a.pts[0][2] === 0 && z.pts[z.pts.length - 1][2] >= tr.N - step) { z.pts.push(...a.pts); W.service.splice(W.service.indexOf(a), 1); } }
      }
      W.service = W.service.filter(r => r.pts.length * 4 >= 40);
      W.roadCells = W.roadCells || new Set();
      for (const r of W.service) for (const [x, y] of r.pts) for (let dx = -4; dx <= 4; dx += 4) for (let dy = -4; dy <= 4; dy += 4) W.roadCells.add(Math.floor((x + dx) / 4) * 65536 + Math.floor((y + dy) / 4));
    }
    // trees / palms / city blocks
    const area = (W.bounds.x1 - W.bounds.x0) * (W.bounds.y1 - W.bounds.y0);
    W.crownGuard = !!(town || th.city);
    if (town && town.big) yield* F1.CityFloor.dressG(W, town); // (the two big cities: js/r3-cityfloor.js)
    else if (town) yield* townSceneryG(W, town, rnd);
    else if (tr.s12) { W.service.push(...W.planRoads); let n = 0; for (const t of tr.s12.trees) { if ((++n & 1023) === 0) yield '2d trees'; addDecor(W, { type: t.v === 'palm' ? 'palm' : 'tree', x: t.x, y: t.y, r: t.shrub ? 1.2 : Math.min(7, t.H * 0.3), c: th.tree[n % th.tree.length], a: n * 2.4, forest: 1, v: t.v, H: t.H, shrub: t.shrub ? true : undefined }); } }
    else if (PL) yield* planGrowthG(W, PL, rnd);
    else if (th.city) {
      const cell = 34;
      for (let gx = W.bounds.x0; gx < W.bounds.x1; gx += cell) for (let gy = W.bounds.y0; gy < W.bounds.y1; gy += cell) {
        if (W.water && gy < W.water.y) continue;
        if (rnd() < 0.12) continue;
        const w = cell - 6 - rnd() * 6, h = cell - 6 - rnd() * 6;
        const x = gx + cell / 2, y = gy + cell / 2;
        if (!clearance(tr, x, y, 14, W)) continue;
        const roofs = ['#c9a27a', '#b9805a', '#d8cfc2', '#a7a39b', '#c4b59f', '#9c6b4e', '#e3ddd2'];
        const it = { type: 'building', x, y, w, h, h0: 0, col: roofs[Math.floor(rnd() * roofs.length)], seed: Math.floor(rnd() * 1e6), r: 30 };
        // (the centre test above is not the corners': a block whose corner crosses the wall line goes)
        if (boxGap(tr, x, y, w, h, 0) >= 1) addDecor(W, it);
      }
      // marina boats
      if (W.water) for (let k = 0; k < 70; k++) {
        const x = W.bounds.x0 + rnd() * (W.bounds.x1 - W.bounds.x0), y = W.water.y - 25 - rnd() * 180;
        addDecor(W, { type: 'boat', x, y, h: rnd() < 0.5 ? 0 : Math.PI, l: 10 + rnd() * 22, r: 20, col: rnd() < 0.7 ? '#f4f5f2' : '#e8e1cf' });
      }
      for (let k = 0; k < area / 3000; k++) {
        const x = W.bounds.x0 + rnd() * (W.bounds.x1 - W.bounds.x0), y = W.bounds.y0 + rnd() * (W.bounds.y1 - W.bounds.y0);
        if (W.water && y < W.water.y + 4) continue;
        if (!clearance(tr, x, y, 3, W)) continue;
        // only along the street edges: keep trees out of building blocks
        let nearRoad = false;
        tr.hash.near(x, y, 30, () => { nearRoad = true; });
        if (!nearRoad) continue;
        addDecor(W, { type: 'tree', x, y, r: 3 + rnd() * 2.5, c: th.tree[Math.floor(rnd() * th.tree.length)] });
      }
    } else {
      const n = Math.floor(area / (th.palms ? 16000 : 520));
      const grove = (x, y) => Math.sin(x / 190 + 1.3) * Math.sin(y / 150 + 0.7) + 0.5 * Math.sin((x + y) / 95) + 0.35 * Math.sin((x - y * 0.6) / 40);
      for (let k = 0; k < (th.palms ? n : n * 2); k++) {
        if ((k & 63) === 63) yield '2d trees';
        // clumps
        const cx = W.bounds.x0 + rnd() * (W.bounds.x1 - W.bounds.x0), cy = W.bounds.y0 + rnd() * (W.bounds.y1 - W.bounds.y0);
        if (!th.palms && grove(cx, cy) < 0.15) continue;   // (woods and copses with open fields between)
        if (th.palms && tr.def.style === 'modern' && rnd() > 0.14) continue;   // (oases, not an orchard across the sand)
        const m = th.palms ? 3 + Math.floor(rnd() * 4) : 1 + Math.floor(rnd() * 6);
        for (let q = 0; q < m; q++) {
          const x = cx + (rnd() - 0.5) * 26, y = cy + (rnd() - 0.5) * 26;
          if (!clearance(tr, x, y, 8, W)) continue;
          addDecor(W, th.palms ? { type: 'palm', x, y, r: 4 + rnd() * 2, a: rnd() * 6 } : { type: 'tree', x, y, r: 4.8 + rnd() * 5, c: th.tree[Math.floor(rnd() * th.tree.length)] });
        }
      }
      // a treeline round the edge of the venue, a few rows deep, so the ground plane never
      // runs out flat to the horizon behind the last trackside clumps
      if (!th.palms) {
        const B = W.bounds, per = [[B.x0, B.y0, B.x1, B.y0], [B.x1, B.y0, B.x1, B.y1], [B.x1, B.y1, B.x0, B.y1], [B.x0, B.y1, B.x0, B.y0]];
        for (const [ax, ay, bx, by] of per) {
          const L = Math.hypot(bx - ax, by - ay), ux = (bx - ax) / L, uy = (by - ay) / L, ix = -uy, iy = ux; // inward normal (bounds wind clockwise on screen)
          // (rows 4 to 6 stand well outside, so even an elevated view sees woods at the horizon)
          for (let s = 0; s < L; s += 5 + rnd() * 4) for (let row = 0; row < 7; row++) {
            if (rnd() < (row < 4 ? 0.25 : 0.45)) continue;
            const o = row < 4 ? row * 9 + rnd() * 8 - 20 : -150 - (row - 4) * 14 - rnd() * 10, x = ax + ux * s + ix * o, y = ay + uy * s + iy * o;
            if (W.water && y < W.water.y + 4) continue;
            if (!clearance(tr, x, y, 8, W)) continue;
            addDecor(W, { type: 'tree', x, y, r: 3.5 + rnd() * 4, c: th.tree[Math.floor(rnd() * th.tree.length)], deep: row > 0 });
          }
        }
      }
      // The trees near the track: real ones start 5 to 8 m behind the barrier (p10) and stand 14 to
      // 22 m behind it at the median, about 260 a km within 40 m of the asphalt (the study of nine
      // circuits' 3D models, E:/f1/real/study ENVIRONMENT.md R6). Ours started 10 to 12 m back and
      // were kept 12 m clear of every barrier. Now they come to 5 m behind the barrier (7 m for a
      // spruce, whose lowest boughs spread widest) except where the crowd stands at a corner's
      // outside (18 m), and the service road, the stands and the pits keep them off as before.
      const crowd = crowdZone(tr), nearFrom = (side, i, base) => crowd[side][i] ? 18 : base;
      // conifer venues sit in forest, like Spa or the Nurburgring: a closed wall of trees a
      // few tens of metres behind the barriers, broken by clearings, instead of scattered clumps
      if (Tracks.treesOf(tr) === 'fir' && Tracks.lookOf(tr) !== 'sierra') {
        const taken = new Set(), cell = 6.5;
        const vn = (x, y) => { // smooth value noise, 0..1
          const ix = Math.floor(x), iy = Math.floor(y), fx = x - ix, fy = y - iy;
          const h = (a, b) => { const s = Math.sin(a * 127.1 + b * 311.7) * 43758.5453; return s - Math.floor(s); };
          const sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy);
          return (h(ix, iy) * (1 - sx) + h(ix + 1, iy) * sx) * (1 - sy) + (h(ix, iy + 1) * (1 - sx) + h(ix + 1, iy + 1) * sx) * sy;
        };
        for (let i = 0; i < tr.N; i += Math.max(1, Math.round(6 / tr.ds))) for (let side = 0, _yj = side === 0 && (i & 15) === 0 ? yield '2d edge' : 0; side < 2; side++) {
          const sg = side ? 1 : -1, b0 = tr.barr[side][i], o0 = nearFrom(side, i, 7);
          for (let o = 0; o < 90; o += 8 + rnd() * 3.5) {
            const x0 = tr.x[i] + tr.nx[i] * sg * (b0 + o0 + o), y0 = tr.y[i] + tr.ny[i] * sg * (b0 + o0 + o);
            const x = x0 + (rnd() - 0.5) * 5, y = y0 + (rnd() - 0.5) * 5;
            // clearings and a ragged forest edge: the wall starts 7 to 15 m back
            const n = vn(x / 140, y / 140) * 0.7 + vn(x / 40, y / 40) * 0.3;
            if (n < 0.33 || o < vn(x / 30, y / 30) * 16 - 8) continue;
            const k = Math.floor(x / cell) + ',' + Math.floor(y / cell);
            if (taken.has(k)) continue;
            if (!clearance(tr, x, y, 5, W)) continue;
            taken.add(k);
            addDecor(W, { type: 'tree', x, y, r: 2.4 + Math.pow(rnd(), 0.8) * 6, c: th.tree[Math.floor(rnd() * th.tree.length)], deep: o > 14, forest: 1 });
          }
        }
      }
      // broadleaf parkland venues as Monza's: belts of tall trees 5 to 30 m behind the barriers,
      // three or four rows deep, broken by clearings, closing the view (the surveyed park lined 38 %
      // of its lap with trees within 40 m and 68 % within 80 m; ours stood as single trees on open
      // lawn; tall ones, for the frame time: the crowns' triangles are what a tree costs)
      if (!th.palms && Tracks.treesOf(tr) !== 'fir' && !W.town && tr.def.style === 'park') {
        const taken = new Set(), cell = 6;
        // (only where trees stand already, by the 900 m tiles js/render3d.js draws them in: a tree in a
        // tile of its own is a draw call more for each of its kinds, and a generated park's frame time
        // rose by a millisecond)
        const TS = 900, has = new Map();
        for (const it of W.decor) if (it.type === 'tree') { const k = Math.floor(it.x / TS) + ',' + Math.floor(it.y / TS); has.set(k, (has.get(k) || 0) + 1); }
        const vn = (x, y) => {
          const ix = Math.floor(x), iy = Math.floor(y), fx = x - ix, fy = y - iy;
          const h = (a, b) => { const s = Math.sin(a * 127.1 + b * 311.7) * 43758.5453; return s - Math.floor(s); };
          const sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy);
          return (h(ix, iy) * (1 - sx) + h(ix + 1, iy) * sx) * (1 - sy) + (h(ix, iy + 1) * (1 - sx) + h(ix + 1, iy + 1) * sx) * sy;
        };
        for (let i = 0; i < tr.N; i += Math.max(1, Math.round(7 / tr.ds))) for (let side = 0, _yj = side === 0 && (i & 15) === 0 ? yield '2d edge' : 0; side < 2; side++) {
          const sg = side ? 1 : -1, b0 = tr.barr[side][i], o0 = nearFrom(side, i, 5);
          for (let o = 0; o < 25; o += 6 + rnd() * 3) {
            const x = tr.x[i] + tr.nx[i] * sg * (b0 + o0 + o) + (rnd() - 0.5) * 4, y = tr.y[i] + tr.ny[i] * sg * (b0 + o0 + o) + (rnd() - 0.5) * 4;
            const n = vn(x / 160, y / 160) * 0.7 + vn(x / 45, y / 45) * 0.3;
            if (n < 0.5 || o < vn(x / 30, y / 30) * 10 - 7.5) continue; // (a ragged edge: the front row in places, the next rows nearly everywhere)
            const k = Math.floor(x / cell) + ',' + Math.floor(y / cell);
            if (taken.has(k)) continue;
            if (W.water && y < W.water.y + 4) continue;
            if ((has.get(Math.floor(x / TS) + ',' + Math.floor(y / TS)) || 0) < 6) continue;
            if (!clearance(tr, x, y, 4.5, W)) continue;
            taken.add(k);
            addDecor(W, { type: 'tree', x, y, r: 4.5 + rnd() * 4.5, c: th.tree[Math.floor(rnd() * th.tree.length)], deep: o > 9, forest: 1 });
          }
        }
      }
      // desert and prairie venues (Sakhir, Austin): a few clumps of palms or trees 10 to 25 m behind
      // the barrier, where the ground is watered, none where the crowd stands (the hot modern
      // circuits had none within 40 m of the asphalt but for rows of palms; the surveyed Sakhir has
      // about 50 a km). Only in the 900 m tiles js/render3d.js already draws trees in (no new draws).
      if (th.palms && !W.town) {
        const rc = U.rng((tr.def.seed || 1) * 977 + 13), TS = 900, has = new Set();
        for (const it of W.decor) if (it.type === 'tree' || it.type === 'palm') has.add(Math.floor(it.x / TS) + ',' + Math.floor(it.y / TS));
        for (let i = 0; i < tr.N; i += Math.max(1, Math.round(45 / tr.ds))) for (let side = 0; side < 2; side++) {
          const go = rc() < 0.3, sg = side ? 1 : -1, b0 = tr.barr[side][i], o = 10 + rc() * 15, m = 2 + Math.floor(rc() * 3);
          if (!go || crowd[side][i]) continue;
          for (let q = 0; q < m; q++) {
            const x = tr.x[i] + tr.nx[i] * sg * (b0 + o) + (rc() - 0.5) * 12, y = tr.y[i] + tr.ny[i] * sg * (b0 + o) + (rc() - 0.5) * 12, r = rc(), a = rc();
            if (W.water && y < W.water.y + 4) continue;
            if (!has.has(Math.floor(x / TS) + ',' + Math.floor(y / TS)) || !clearance(tr, x, y, 8, W)) continue;
            addDecor(W, { type: 'palm', x, y, r: 4 + r * 2, a: a * 6 });
          }
        }
      }
      // Car parks: every permanent circuit has them, about 22 ha in all, as a band 150 to 600 m out
      // along the circuit, nearly all of it outside the loop (12 % inside, staff and VIP only; the
      // study of 13 F1 circuits, R9.4). Laid 150 to 250 m behind the barriers (our ground reaches
      // 260 m past the circuit), outside the loop, apart from each other; trees under one go.
      {
        const inLoop = (x, y) => { let c = false; for (let i = 0, j = tr.N - 1; i < tr.N; j = i++) { const yi = tr.y[i], yj = tr.y[j]; if ((yi > y) !== (yj > y) && x < (tr.x[j] - tr.x[i]) * (y - yi) / (yj - yi) + tr.x[i]) c = !c; } return c; };
        const want = th.palms ? 8 : 5;
        let made = 0;
        for (let k = 0; k < 120 && made < want; k++) {
          const i = Math.floor(rnd() * tr.N), side = rnd() < 0.5 ? 0 : 1, sg = side ? 1 : -1, back = 150 + rnd() * 100;
          const [x, y] = Tracks.pointAt(tr, i * tr.ds, sg * (tr.barr[side][i] + back));
          const w = 70 + rnd() * 60, h = 45 + rnd() * 35;
          if (x - w / 2 < W.bounds.x0 + 10 || x + w / 2 > W.bounds.x1 - 10 || y - h / 2 < W.bounds.y0 + 10 || y + h / 2 > W.bounds.y1 - 10) continue;
          if (W.water && y - h / 2 < W.water.y + 6) continue;
          if (inLoop(x, y) || !clearance(tr, x, y, Math.max(w, h) * 0.6 + 20, W)) continue;
          if (W.decor.some(d => d.type === 'lot' && Math.hypot(d.x - x, d.y - y) < 150)) continue;
          for (const d of W.decor) if ((d.type === 'tree' || d.type === 'palm') && Math.abs(d.x - x) < w / 2 + 5 && Math.abs(d.y - y) < h / 2 + 5) d.type = 'gone';
          addDecor(W, { type: 'lot', x, y, w, h, seed: Math.floor(rnd() * 1e6), r: Math.hypot(w, h) / 2 });
          W.solid.push({ x, y, r: Math.hypot(w, h) / 2 });
          made++;
          // its access road: from the car park's nearest edge to the nearest point of the service road,
          // straight across the field (trees on the way go), unless something stands in the way
          let best = null;
          for (const r of W.service || []) for (const p of r.pts) { const d = Math.hypot(p[0] - x, p[1] - y); if (!best || d < best.d) best = { d, p }; }
          if (best && best.d < 420) {
            const dx = best.p[0] - x, dy = best.p[1] - y, L = Math.hypot(dx, dy), ux = dx / L, uy = dy / L;
            const e = Math.min(Math.abs(ux) > 1e-6 ? w / 2 / Math.abs(ux) : 1e9, Math.abs(uy) > 1e-6 ? h / 2 / Math.abs(uy) : 1e9);
            const pts = [];
            for (let q = e; q <= L; q += 4) pts.push([x + ux * q, y + uy * q, -1]);
            const blocked = pts.some(([px, py]) => W.solid.some(b => b.r < 60 && Math.hypot(b.x - px, b.y - py) < b.r) || !clearance(tr, px, py, 2));
            if (!blocked && pts.length > 2) {
              // (the trees within 5 m of the road go: only those inside its box are tested point by point,
              // the decor holds tens of thousands of trees and the road a hundred points)
              let bx0 = 1e9, by0 = 1e9, bx1 = -1e9, by1 = -1e9;
              for (const [px, py] of pts) { bx0 = Math.min(bx0, px - 5); by0 = Math.min(by0, py - 5); bx1 = Math.max(bx1, px + 5); by1 = Math.max(by1, py + 5); }
              for (const d of W.decor) if ((d.type === 'tree' || d.type === 'palm') && d.x > bx0 && d.x < bx1 && d.y > by0 && d.y < by1 && pts.some(([px, py]) => (d.x - px) ** 2 + (d.y - py) ** 2 < 25)) d.type = 'gone';
              W.service.push({ side: -1, pts, access: true });
              for (const [px, py] of pts) for (let ddx = -4; ddx <= 4; ddx += 4) for (let ddy = -4; ddy <= 4; ddy += 4) W.roadCells && W.roadCells.add(Math.floor((px + ddx) / 4) * 65536 + Math.floor((py + ddy) / 4));
            }
          }
        }
      }
    }
  }

  // ---- a circuit's own site plan (tr.plan, js/circuitkit.js): what a designer drew round the lap ----
  const inPoly = (P, x, y) => { let c = false; for (let i = 0, j = P.length - 1; i < P.length; j = i++) { const a = P[i], b = P[j]; if ((a[1] > y) !== (b[1] > y) && x < (b[0] - a[0]) * (y - a[1]) / (b[1] - a[1]) + a[0]) c = !c; } return c; };
  const inBox = (o, x, y, m) => { const c = Math.cos(o.a || 0), s = Math.sin(o.a || 0), dx = x - o.x, dy = y - o.y; return Math.abs(dx * c + dy * s) < o.w / 2 + m && Math.abs(-dx * s + dy * c) < o.h / 2 + m; };
  // The hard things first, so all that grows keeps off them: car parks, buildings and the roads. A road stops at the
  // circuit's barriers (it goes on beyond, as a road cut by the circuit does); each piece is drawn by js/render3d.js as
  // the service roads are, by its width and kind.
  function planGround(W, PL) {
    const tr = W.tr;
    W.boxes = [];
    for (const o of PL.lots) { const it = { type: 'lot', x: o.xy[0], y: o.xy[1], w: o.w, h: o.h, a: (o.a || 0) * Math.PI / 180, seed: 101 + W.boxes.length * 37, r: Math.hypot(o.w, o.h) / 2, plan: 1 }; addDecor(W, it); W.boxes.push(it); }
    for (const o of PL.blocks) { const it = { type: 'house', x: o.xy[0], y: o.xy[1], w: o.w || 12, h: o.h || 9, a: (o.a || 0) * Math.PI / 180, hgt: o.hgt || 5.4, kind: o.kind || 'house', kit: o.kit || null, v: o.v || 0, seed: 31 + W.boxes.length * 53, r: Math.hypot(o.w || 12, o.h || 9) / 2 }; addDecor(W, it); W.boxes.push(it); }
    for (const [k, m] of Object.entries(PL.marks)) if (m) W.boxes.push({ x: m.x, y: m.y, a: m.a, w: k === 'hamlet' ? 180 : k === 'wheel' ? 50 : 130, h: k === 'hamlet' ? 130 : k === 'wheel' ? 24 : 80 });
    W.roadCells = new Set();
    const cell = (x, y, r, S) => { for (let dx = -r; dx <= r; dx += 4) for (let dy = -r; dy <= r; dy += 4) { const k = Math.floor((x + dx) / 4) * 65536 + Math.floor((y + dy) / 4); if (S && !W.roadCells.has(k)) S.add(k); W.roadCells.add(k); } };
    W.planRoads = [];
    for (const o of PL.roads) {
      const w = o.w || (o.kind === 'public' ? 7 : 5); let cur = null;
      for (const [x, y] of o.pts) {
        if (wallGap(tr, x, y) > w / 2 + 1.5 && clearance(tr, x, y, w / 2 + 1)) { if (!cur) W.planRoads.push(cur = { side: -1, access: true, plan: 1, kind: o.kind, w, pts: [] }); cur.pts.push([x, y, -1]); } else cur = null;
      }
    }
    W.planRoads = W.planRoads.filter(r => r.pts.length > 3);
    for (const r of W.planRoads) for (const [x, y] of r.pts) cell(x, y, Math.max(4, Math.ceil(r.w / 2 / 4) * 4 + 4));
    W.runwayCells = new Set(); // (a runway's own cells: js/render3d.js runways lays it there)
    for (const R of PL.runways) { const [a, b] = R, l = Math.hypot(b[0] - a[0], b[1] - a[1]); for (let s = 0; s <= l; s += 4) cell(a[0] + (b[0] - a[0]) * s / l, a[1] + (b[1] - a[1]) * s / l, 28, W.runwayCells); }
  }
  // Layout 12's marshals' roads, and every paved piece as cells the grass and the crowd keep off
  function surroundGround(W, S) {
    // (drawn with the rest of the paved ground, js/r3-surround.js: `s12`)
    W.service.push(...S.service.map(r => ({ side: r.side, w: r.w, pts: r.pts, s12: 1 }))); const C = W.roadCells; for (const it of F1.R3Surround ? F1.R3Surround.decor(W.tr) : []) addDecor(W, it);
    for (const r of S.service) for (const [x, y] of r.pts) for (let dx = -4; dx <= 4; dx += 4) for (let dy = -4; dy <= 4; dy += 4) C.add(Math.floor((x + dx) / 4) * 65536 + Math.floor((y + dy) / 4));
    for (const o of S.pave) for (let k = 0; k + 1 < o.L.length; k++) {
      const a = o.L[k], b = o.L[k + 1], c = o.R[k + 1], d = o.R[k], n = Math.ceil(Math.max(Math.hypot(b[0] - a[0], b[1] - a[1]), Math.hypot(c[0] - d[0], c[1] - d[1])) / 3), m = Math.ceil(Math.max(Math.hypot(d[0] - a[0], d[1] - a[1]), Math.hypot(c[0] - b[0], c[1] - b[1])) / 3);
      for (let i = 0; i <= n; i++) for (let j = 0; j <= m; j++) { const u = i / n, v = j / m, x = (a[0] * (1 - u) + b[0] * u) * (1 - v) + (d[0] * (1 - u) + c[0] * u) * v, y = (a[1] * (1 - u) + b[1] * u) * (1 - v) + (d[1] * (1 - u) + c[1] * u) * v; C.add(Math.floor(x / 4) * 65536 + Math.floor(y / 4)); }
    }
  }
  // What grows: the woods, rows and hedges the plan draws, single trees on the open land, trees close behind the
  // barrier along part of the lap, and woodland beyond the site to the edge of the ground
  function* planGrowthG(W, PL, rnd) {
    const tr = W.tr, th = W.theme, palm = !!th.palms, B = W.bounds, crowd = crowdZone(tr), taken = new Set(), q = 4.2;
    W.service.push(...W.planRoads);
    const fir = Tracks.treesOf(tr) === 'fir';
    const vn = (x, y) => { const ix = Math.floor(x), iy = Math.floor(y), fx = x - ix, fy = y - iy, h = (a, b) => { const s = Math.sin(a * 127.1 + b * 311.7) * 43758.5453; return s - Math.floor(s); }, sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy); return (h(ix, iy) * (1 - sx) + h(ix + 1, iy) * sx) * (1 - sy) + (h(ix, iy + 1) * (1 - sx) + h(ix + 1, iy + 1) * sx) * sy; };
    const open = (x, y) => { for (const c of PL.clear) if (c.only !== 'fields' && inPoly(c.poly, x, y)) return false; for (const c of PL.fields || []) if (inPoly(c.poly, x, y)) return false; for (const c of PL.water) if (inPoly(c.poly, x, y)) return false; for (const b of W.boxes) if (Math.abs(b.x - x) < 130 && Math.abs(b.y - y) < 130 && inBox(b, x, y, 4)) return false; return true; };
    const crowdAt = (x, y) => { let bi = -1, bd = 1600; tr.hash.near(x, y, 40, i => { const d = (tr.x[i] - x) ** 2 + (tr.y[i] - y) ** 2; if (d < bd) { bd = d; bi = i; } }); if (bi < 0) return false; const sd = (x - tr.x[bi]) * tr.nx[bi] + (y - tr.y[bi]) * tr.ny[bi] > 0 ? 1 : 0; return !!crowd[sd][bi]; };
    // (o: how far it must stand behind a barrier; deep: inside a wood, where only the crowns show)
    const put = (x, y, r, o, deep) => {
      const k = Math.floor(x / q) * 65536 + Math.floor(y / q);
      if (taken.has(k) || !clearance(tr, x, y, o, W) || !open(x, y)) return false;
      if (o < 18 && crowdAt(x, y)) return false;
      taken.add(k);
      addDecor(W, palm ? { type: 'palm', x, y, r: Math.min(6, r), a: rnd() * 6 } : { type: 'tree', x, y, r, c: th.tree[Math.floor(rnd() * th.tree.length)], deep: !!deep, forest: 1 });
      return true;
    };
    let n = 0;
    for (const w of PL.woods) {
      const P = w.poly, g = w.gap || 8, R = w.r || 6; let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
      for (const p of P) { x0 = Math.min(x0, p[0]); y0 = Math.min(y0, p[1]); x1 = Math.max(x1, p[0]); y1 = Math.max(y1, p[1]); }
      if (w.grid != null) {
        // (an orchard: rows, each tree a little off its place, one missing now and then)
        const ga = w.grid * Math.PI / 180, ca = Math.cos(ga), sa = Math.sin(ga), cx = (x0 + x1) / 2, cy = (y0 + y1) / 2, m = Math.ceil(Math.hypot(x1 - x0, y1 - y0) / 2 / g);
        for (let i = -m; i <= m; i++) for (let j = -m; j <= m; j++) { const x = cx + (i * ca - j * sa) * g + (rnd() - 0.5) * g * 0.16, y = cy + (i * sa + j * ca) * g + (rnd() - 0.5) * g * 0.16; if (inPoly(P, x, y) && rnd() > 0.06) put(x, y, R * (0.8 + 0.4 * rnd()), 6, false); }
        continue;
      }
      for (let y = y0; y <= y1; y += g * 0.87) for (let x = x0 + (Math.round((y - y0) / g) % 2) * g / 2; x <= x1; x += g) {
        if ((++n & 255) === 0) yield '2d trees';
        const px = x + (rnd() - 0.5) * g * 0.9, py = y + (rnd() - 0.5) * g * 0.9, e = (vn(px / 26, py / 26) - 0.5) * 22;
        // (a wood's edge is ragged: the outline moves in and out by some 10 m; a thin place here and there inside)
        if (!inPoly(P, px + e, py + e * 0.7) || vn(px / 55 + 9, py / 55) < 0.2) continue;
        const z = Math.pow(rnd(), 0.8);
        put(px, py, R * (0.6 + 0.65 * z), fir ? 7 : 5, inPoly(P, px + 12, py) && inPoly(P, px - 12, py) && inPoly(P, px, py + 12) && inPoly(P, px, py - 12));
      }
    }
    // (a hedge round a field: 1.5 m outside its edge, low and close, a taller tree here and there)
    const hedges = (PL.fields || []).filter(f => f.hedge).map(f => { const cx = f.poly.reduce((s, p) => s + p[0], 0) / f.poly.length, cy = f.poly.reduce((s, p) => s + p[1], 0) / f.poly.length, P = f.poly.map(p => { const l = Math.hypot(p[0] - cx, p[1] - cy) || 1; return [p[0] + (p[0] - cx) / l * 3, p[1] + (p[1] - cy) / l * 3]; }); return { pts: P.concat([P[0]]), gap: 6.5, r: 2.6 }; });
    // (the hedges between fields end where the fields do: at the site's own ground, and nowhere inside the lap)
    const noHedge = (x, y) => { for (const c of PL.clear) if (inPoly(c.poly, x, y)) return true; return inLoopOf(tr, x, y); };
    for (const w of PL.rows.concat(hedges, PL.hedges || [])) {
      const g = w.gap || 11, R = w.r || 6; let left = 0;
      for (let k = 0; k + 1 < w.pts.length; k++) {
        const a = w.pts[k], b = w.pts[k + 1], l = Math.hypot(b[0] - a[0], b[1] - a[1]);
        for (left -= l; left < 0; left += g * (0.8 + 0.4 * rnd())) { const t = 1 + left / l; if (t < 0 || rnd() < 0.07 || (w.own === 0 && noHedge(a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t))) continue; put(a[0] + (b[0] - a[0]) * t + (rnd() - 0.5) * 1.6, a[1] + (b[1] - a[1]) * t + (rnd() - 0.5) * 1.6, R * (0.8 + 0.4 * rnd()), 4, false); }
      }
    }
    yield '2d trees';
    // trees close behind the barrier, in runs of 60 to 200 m with open ground between
    if (PL.belt > 0) for (let i = 0; i < tr.N; i += Math.max(1, Math.round(7 / tr.ds))) for (let side = 0; side < 2; side++) {
      if (vn(i * tr.ds / 110 + side * 40, 3.7) > PL.belt) continue;
      const sg = side ? 1 : -1;
      for (let o = 0, m = 14 + 18 * vn(i * tr.ds / 60, 8 + side); o < m; o += 6.5 + rnd() * 3) put(tr.x[i] + tr.nx[i] * sg * (tr.barr[side][i] + 6 + o) + (rnd() - 0.5) * 5, tr.y[i] + tr.ny[i] * sg * (tr.barr[side][i] + 6 + o) + (rnd() - 0.5) * 5, 3.6 + rnd() * 4.4, fir ? 7 : 5, o > 12);
    }
    const area = (B.x1 - B.x0) * (B.y1 - B.y0) / 1e6;
    for (let k = 0; k < PL.scatter * area; k++) {
      const x = B.x0 + rnd() * (B.x1 - B.x0), y = B.y0 + rnd() * (B.y1 - B.y0), m = rnd() < 0.6 ? 1 : 2 + Math.floor(rnd() * 4);
      for (let c = 0; c < m; c++) put(x + (c ? (rnd() - 0.5) * 22 : 0), y + (c ? (rnd() - 0.5) * 22 : 0), 4 + rnd() * 4.5, 14, false);
    }
    // beyond the site: patches of wood and hedges between fields, out to where the ground ends
    const far = 200;
    if (PL.rim > 0 && !palm) for (let y = B.y0 - far; y <= B.y1 + far; y += 11) for (let x = B.x0 - far; x <= B.x1 + far; x += 11) {
      if ((++n & 255) === 0) yield '2d trees';
      const d = Math.max(B.x0 + 90 - x, x - B.x1 + 90, B.y0 + 90 - y, y - B.y1 + 90); if (d < 0) continue;
      const w = vn(x / 170 + 5, y / 170) * 0.75 + vn(x / 48, y / 48 + 3) * 0.25, hedge = Math.abs(vn(x / 230 + 31, y / 230 + 17) - 0.5) < 0.012;
      if (!(w < PL.rim * (0.75 + Math.min(0.5, d / 400))) && !hedge) continue;
      put(x + (rnd() - 0.5) * 8, y + (rnd() - 0.5) * 8, 3.5 + rnd() * 4.5, 12, !hedge && d > 30);
    }
  }

  // A generated town: its buildings (turned to their streets), trees along the pavements, palms
  // on the seafront and quays, yachts at the marina's berths and along the outer quays. The sea,
  // the streets, the quays and the tunnel are the 3D renderer's (render3d buildTown).
  function* townSceneryG(W, town, rnd) {
    const tr = W.tr, site = town.site;
    W.town = town;
    const roofs = ['#c9a27a', '#b9805a', '#d8cfc2', '#a7a39b', '#c4b59f', '#9c6b4e', '#e3ddd2', '#b4775a'];
    const bgrid = new Map(), bk = (x, y) => Math.floor(x / 40) + ',' + Math.floor(y / 40);
    // (only those over the detailed ground the 3D view lays round the circuit)
    const B = W.bounds, far = 880;
    for (const b of town.city.buildings) {
      yield '2d buildings';
      if (b.c[0] < B.x0 - far || b.c[0] > B.x1 + far || b.c[1] < B.y0 - far || b.c[1] > B.y1 + far) continue;
      let front = false;
      tr.hash.near(b.c[0], b.c[1], 40 + b.rad, () => { front = true; });
      const col = roofs[Math.floor(rnd() * roofs.length)], seed = Math.floor(rnd() * 1e6);
      // (an L, T or U block as the boxes it is made of)
      for (const p of b.parts || [b.poly]) {
        let w = Math.hypot(p[1][0] - p[0][0], p[1][1] - p[0][1]), d = Math.hypot(p[2][0] - p[1][0], p[2][1] - p[1][1]);
        const cx = (p[0][0] + p[1][0] + p[2][0] + p[3][0]) / 4, cy = (p[0][1] + p[1][1] + p[2][1] + p[3][1]) / 4;
        const it = { type: 'building', x: cx, y: cy, w, h: d, a: Math.atan2(p[1][1] - p[0][1], p[1][0] - p[0][0]), hgt: b.h, col, seed, r: Math.hypot(w, d) / 2, front, tower: b.tower, poly: p };
        // (a crooked plot drawn as an upright box can reach over the lap's wall, by up to 2.4 m: made smaller until it does not)
        if (front && site.quay) { let q = 0; while (q++ < 8 && boxGap(tr, cx, cy, w, d, it.a) < 0.6) { w *= 0.88; d *= 0.88; } if (q > 8) continue; it.w = w; it.h = d; it.r = Math.hypot(w, d) / 2; }
        addDecor(W, it);
        const k = bk(it.x, it.y); if (!bgrid.has(k)) bgrid.set(k, []); bgrid.get(k).push(it);
      }
    }
    const inBuilding = (x, y, m) => {
      const k0 = Math.floor(x / 40), k1 = Math.floor(y / 40);
      for (let a = -1; a <= 1; a++) for (let c = -1; c <= 1; c++) for (const it of bgrid.get((k0 + a) + ',' + (k1 + c)) || []) {
        const ca = Math.cos(it.a), sa = Math.sin(it.a), dx = x - it.x, dy = y - it.y;
        if (Math.abs(dx * ca + dy * sa) < it.w / 2 + m && Math.abs(-dx * sa + dy * ca) < it.h / 2 + m) return true;
      }
      return false;
    };
    // nothing grows on a carriageway, whichever street it was planted along
    const onStreet = (() => {
      const g = new Map(), key = (x, y) => Math.floor(x / 20) + ',' + Math.floor(y / 20);
      for (const rd of site.roads) {
        if (rd.kind === 'rail' || rd.kind === 'steps') continue;
        for (let k = 0; k < rd.pts.length - 1; k++) {
          const a = rd.pts[k], c = rd.pts[k + 1], l = Math.hypot(c[0] - a[0], c[1] - a[1]);
          for (let t = 0; t <= l; t += 3) { const x = a[0] + (c[0] - a[0]) * t / (l || 1), y = a[1] + (c[1] - a[1]) * t / (l || 1), q = key(x, y); if (!g.has(q)) g.set(q, []); g.get(q).push([x, y, rd.w / 2 + 2]); }
        }
      }
      // (the corners of a junction are carriageway too: the kerb swings out round them)
      if (site.net) site.net.nodes.forEach((nd, ni) => {
        const es = site.net.edges.filter(e => e.a === nd || e.b === nd || e.a === ni || e.b === ni);
        if (es.length < 2) return;
        const q = key(nd.x, nd.y); if (!g.has(q)) g.set(q, []);
        g.get(q).push([nd.x, nd.y, Math.max(...es.map(e => e.w)) / 2 + 8]);
      });
      // the pit lane and its apron
      return (x, y) => {
        let bi = -1, bd = 1e18;
        tr.hash.near(x, y, 60, i => { const q = (x - tr.x[i]) ** 2 + (y - tr.y[i]) ** 2; if (q < bd) { bd = q; bi = i; } });
        if (bi >= 0 && !isNaN(tr.pit.off[bi])) { const dl = (x - tr.x[bi]) * tr.nx[bi] + (y - tr.y[bi]) * tr.ny[bi]; if (dl * tr.pit.side > 0 && Math.abs(dl) < Math.abs(tr.pit.off[bi]) + tr.pit.lane / 2 + 14) return true; }

        const i0 = Math.floor(x / 20), j0 = Math.floor(y / 20);
        for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (const q of g.get((i0 + i) + ',' + (j0 + j)) || []) if (Math.hypot(x - q[0], y - q[1]) < q[2]) return true;
        return false;
      };
    })();
    const inWall = (x, y) => {
      let bi = -1, bd = 1e18;
      tr.hash.near(x, y, 36, i => { const q = (x - tr.x[i]) ** 2 + (y - tr.y[i]) ** 2; if (q < bd) { bd = q; bi = i; } });
      if (bi < 0) return false;
      const dl = (x - tr.x[bi]) * tr.nx[bi] + (y - tr.y[bi]) * tr.ny[bi];
      return Math.abs(dl) < tr.barr[dl > 0 ? 1 : 0][bi] + 1.6;
    };
    // (Harbour City from layout 13 on: nothing grows between the lap and the harbour; the trees stand on the town's side)
    const bare = site.quay ? (x, y) => { let bi = -1, bd = 1e18; tr.hash.near(x, y, 62, i => { const q = (x - tr.x[i]) ** 2 + (y - tr.y[i]) ** 2; if (q < bd) { bd = q; bi = i; } }); return bi >= 0 && !!site.quay[(x - tr.x[bi]) * tr.nx[bi] + (y - tr.y[bi]) * tr.ny[bi] > 0 ? 1 : 0][bi]; } : () => false;
    // street trees on the pavements; palms within a block of the shore
    for (const rd of site.roads) {
      yield '2d roads';
      if (rd.kind === 'rail' || rd.kind === 'steps') continue;
      for (let k = 0; k < rd.pts.length - 1; k++) {
        const a = rd.pts[k], b = rd.pts[k + 1], l = Math.hypot(b[0] - a[0], b[1] - a[1]);
        if (l < 0.5) continue;
        const ux = (b[0] - a[0]) / l, uy = (b[1] - a[1]) / l;
        for (let t = rnd() * 12; t < l; t += 10 + rnd() * 8) for (const sd of [-1, 1]) {
          if (rnd() < 0.35) continue;
          const o = rd.w / 2 + 2.4, x = a[0] + ux * t - uy * sd * o, y = a[1] + uy * t + ux * sd * o;
          const u = site.inland(x, y);
          if (u < 4 || bare(x, y) || !clearance(tr, x, y, 2, W) || inBuilding(x, y, 1.2) || onStreet(x, y) || inWall(x, y)) continue;
          if (u < 70 && rnd() < 0.15) addDecor(W, { type: 'palm', x, y, r: 3.5 + rnd() * 2, a: rnd() * 6 });
          else addDecor(W, { type: 'tree', x, y, r: 2.8 + rnd() * 2.2, c: W.theme.tree[Math.floor(rnd() * W.theme.tree.length)] });
        }
      }
    }
    // trees along the circuit itself, on the pavement behind its barriers: plane trees, and palms
    // near the water, every 15 to 25 m, their crowns reaching out over the road
    {
      const tun = i => F1.R3Tunnel.inside(tr, i, 6);
      for (let i = 0; i < tr.N; i += Math.max(1, Math.round((15 + rnd() * 10) / tr.ds))) for (const sd of [-1, 1]) {
        if (rnd() < 0.45 || tun(i)) continue;
        const o = (sd > 0 ? tr.barr[1][i] : tr.barr[0][i]) + 3.6 + rnd() * 1.6, x = tr.x[i] + tr.nx[i] * o * sd, y = tr.y[i] + tr.ny[i] * o * sd, u = site.inland(x, y);
        if (u < 4 || bare(x, y) || inBuilding(x, y, 1.5) || onStreet(x, y) || inWall(x, y)) continue;
        if (u < 70 && rnd() < (site.quay && site.quay[sd > 0 ? 0 : 1][i] ? 0.5 : 0.12)) addDecor(W, { type: 'palm', x, y, r: 3.5 + rnd() * 2, a: rnd() * 6 });
        else addDecor(W, { type: 'tree', x, y, r: 3.4 + rnd() * 2.4, c: W.theme.tree[Math.floor(rnd() * W.theme.tree.length)] });
      }
    }
    // (Harbour City from layout 13 on: the climb's open side, where the ground falls away to the harbour, has its row of trees,
    // set down the bank so that their crowns stand at the wall and the water shows between the trunks)
    if (site.open) for (const sd of [0, 1]) for (let i = 0; i < tr.N; i += Math.max(1, Math.round((8 + rnd() * 9) / tr.ds))) {
      if (!site.open[sd][i] || F1.R3Tunnel.inside(tr, i, 6)) continue; const o = (tr.barr[sd][i] + 3.4 + rnd() * rnd() * 9) * (sd ? 1 : -1), x = tr.x[i] + tr.nx[i] * o, y = tr.y[i] + tr.ny[i] * o;
      if (site.inland(x, y) < 8 || inBuilding(x, y, 1.5) || onStreet(x, y) || inWall(x, y) || !clearance(tr, x, y, 3, W)) continue;
      addDecor(W, { type: 'tree', x, y, r: 3.2 + rnd() * 2.6, c: W.theme.tree[Math.floor(rnd() * W.theme.tree.length)] });
    }
    // gardens and scrub on the unbuilt ground (ravine walls, parks): umbrella pines and broadleaf
    // trees, kept off the streets and the buildings
    {
      const rg = new Map(), rk = (x, y) => Math.floor(x / 20) + ',' + Math.floor(y / 20);
      for (const rd of site.roads) for (let k = 0; k < rd.pts.length - 1; k++) {
        const a = rd.pts[k], c = rd.pts[k + 1], l = Math.hypot(c[0] - a[0], c[1] - a[1]);
        for (let t = 0; t < l; t += 4) { const x = a[0] + (c[0] - a[0]) * t / l, y = a[1] + (c[1] - a[1]) * t / l, kk = rk(x, y); if (!rg.has(kk)) rg.set(kk, []); rg.get(kk).push([x, y, rd.w / 2 + 3]); }
      }
      const onRoad = (x, y) => { const i0 = Math.floor(x / 20), j0 = Math.floor(y / 20); for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (const q of rg.get((i0 + i) + ',' + (j0 + j)) || []) if (Math.hypot(x - q[0], y - q[1]) < q[2]) return true; return false; };
      const B = W.bounds;
      for (let y = B.y0 - 860; y < B.y1 + 860; y += 9) for (let x = B.x0 - 860; x < B.x1 + 860; x += 9) {
        const px = x + (rnd() - 0.5) * 7, py = y + (rnd() - 0.5) * 7;
        if (site.inland(px, py) < 8) continue;
        const e = 3, g = Math.hypot(site.H(px + e, py) - site.H(px - e, py), site.H(px, py + e) - site.H(px, py - e)) / (2 * e);
        if (!(g > 0.35 || (site.park && site.park(px, py)))) continue;
        if (rnd() < 0.4 || bare(px, py) || inBuilding(px, py, 2) || onRoad(px, py) || onStreet(px, py) || inWall(px, py) || !clearance(tr, px, py, 3, W)) continue;
        addDecor(W, { type: 'tree', x: px, y: py, r: 3 + rnd() * 2.8, c: W.theme.tree[Math.floor(rnd() * W.theme.tree.length)] });
      }
    }
    // yachts: at the pontoons' berths, and the big ones along the breakwaters
    yield '2d fingers';
    for (const f of site.fingers || []) {
      if (rnd() < 0.15) continue;
      const [a, b] = f, l = Math.hypot(b[0] - a[0], b[1] - a[1]), ux = (b[0] - a[0]) / l, uy = (b[1] - a[1]) / l;
      const L = 8 + rnd() * 10 + (rnd() < 0.15 ? 10 : 0), o = 2.2 + L * 0.16, sd = rnd() < 0.5 ? 1 : -1;
      const x = a[0] + ux * (L * 0.5 + 0.5) - uy * sd * o, y = a[1] + uy * (L * 0.5 + 0.5) + ux * sd * o;
      W.boats = W.boats || [];
      W.boats.push({ x, y, h: Math.atan2(uy, ux) + (rnd() < 0.5 ? Math.PI : 0), l: L, col: rnd() < 0.75 ? '#f4f5f2' : rnd() < 0.5 ? '#e8e1cf' : '#1d2a3a' });
    }
    for (const pl of site.piers) for (let k = 0; k < pl.length - 1; k++) {
      const a = pl[k], b = pl[k + 1], l = Math.hypot(b[0] - a[0], b[1] - a[1]), ux = (b[0] - a[0]) / l, uy = (b[1] - a[1]) / l;
      // on the sheltered side: the side facing the basin's middle
      for (let t = 20; t < l - 20; t += 0) {
        const L = 25 + rnd() * 45;
        for (const sd of [-1, 1]) {
          const o = site.pierW / 2 + 0.35 * L / 2.6 + 2, x = a[0] + ux * (t + L / 2) - uy * sd * o, y = a[1] + uy * (t + L / 2) + ux * sd * o;
          if (site.inland(x, y) > -6) continue;
          W.boats = W.boats || [];
          if (rnd() < 0.55) W.boats.push({ x, y, h: Math.atan2(uy, ux), l: L, col: rnd() < 0.8 ? '#f6f7f5' : '#20262e', big: true });
        }
        t += L + 6 + rnd() * 20;
      }
    }
    // The hotel over the tunnel (js/trackgen2.js cityTunnel), as at Monaco: a block of stucco
    // and balconies standing on the tunnel's roof, wider than the road, in segments that follow
    // its bend. Last, so nothing placed before it moves; its own dice.
    yield '2d tunnel';
    const T = F1.R3Tunnel.of(tr);
    if (T) {
      F1.R3Tunnel.seaView(W, tr, T);
      const N = tr.N, hr = U.rng(4211 + T.i0);
      const seg = Math.max(4, Math.round(16 / tr.ds)); let hgt = 15 + Math.floor(hr() * 4) * 3.3, left = 0;
      for (let i = T.i0 - 2; i <= T.i1 + 2; i += seg) {
        // (a long tunnel carries a row of houses, not one hotel half a kilometre long: two to five segments each, of five to
        // nine storeys, a terrace open to the sky between some of them)
        if (T.low) { if (left <= 0) { left = 2 + Math.floor(hr() * 4); hgt = 15 + Math.floor(hr() * 5) * 3.3; if (i > T.i0 && i + 3 * seg < T.i1 && hr() < 0.4) { left = 0; continue; } } left--; }
        const k = ((i % N) + N) % N, k2 = ((Math.min(i + seg, T.i1 + 2) % N) + N) % N;
        const xa = tr.x[k], ya = tr.y[k], xb = tr.x[k2], yb = tr.y[k2], len = Math.hypot(xb - xa, yb - ya) + 1.2;
        const wl = tr.barr[0][k] + 3.2, wr = tr.barr[1][k] + 3.2, mid = (wr - wl) / 2;
        const cx = (xa + xb) / 2 + tr.nx[k] * mid, cy = (ya + yb) / 2 + tr.ny[k] * mid;
        addDecor(W, { type: 'building', x: cx, y: cy, w: len, h: wl + wr, a: Math.atan2(yb - ya, xb - xa), hgt, base: tr.z[k] + F1.R3Tunnel.TOP, front: false, tunnelTop: true, seed: 7700 + i, col: F1.R3Tunnel.STYLES[T.style].stucco, r: Math.max(len, wl + wr) / 2 });
      }
    }
    // A row of big yachts moored stern-to along the quay nearest the lap, as in Monaco's harbour on
    // a race weekend, where the decks stand wall to wall behind the barrier. Wherever the lap runs
    // within 75 m of the water (not along the pits, whose building stands between): out from the
    // lap to the shore, the stern three metres off the quay, the bow to sea. Last, with its own
    // dice, so nothing placed before it moves; nothing is put where a pontoon, a breakwater or
    // another boat lies.
    {
      const qr = U.rng(9173 + tr.N), N = tr.N, obs = [];
      const along = (a, b, st, r) => { const l = Math.hypot(b[0] - a[0], b[1] - a[1]), n = Math.max(1, Math.ceil(l / st)); for (let q = 0; q <= n; q++) obs.push([a[0] + (b[0] - a[0]) * q / n, a[1] + (b[1] - a[1]) * q / n, r]); };
      for (const pl of site.piers || []) for (let k = 0; k < pl.length - 1; k++) along(pl[k], pl[k + 1], 3, site.pierW / 2 + 1.5);
      for (const pl of site.pontoons || []) along(pl[0], pl[1], 3, 2.3);
      for (const pl of site.fingers || []) along(pl[0], pl[1], 3, 1.5);
      const hullPts = b => { const w = b.l * (b.big ? 0.19 : 0.3), n = Math.max(2, Math.ceil(b.l / Math.max(2, w))), out = []; for (let q = 0; q <= n; q++) { const t = (q / n - 0.5) * (b.l - w); out.push([b.x + Math.cos(b.h) * t, b.y + Math.sin(b.h) * t, w / 2 + 0.7]); } return out; };
      for (const b of W.boats || []) for (const p of hullPts(b)) obs.push(p);
      const free = b => { for (const p of hullPts(b)) for (const o of obs) if ((p[0] - o[0]) ** 2 + (p[1] - o[1]) ** 2 < (p[2] + o[2]) ** 2) return false; return true; };
      const st = Math.max(1, Math.round(4 / tr.ds)), most = site.quay ? 120 : 70;
      let made = 0; const v2 = q => q < 0.7 ? '#f6f7f5' : q < 0.85 ? '#1c2a40' : '#7a1f22';
      for (let i = 0; i < N && made < most; i += st) {
        if (!isNaN(tr.pit.off[i])) continue;
        const x0 = tr.x[i], y0 = tr.y[i], d0 = site.inland(x0, y0);
        if (!(d0 < 75 && d0 > 4)) continue;
        const e = 3, gx = site.inland(x0 + e, y0) - site.inland(x0 - e, y0), gy = site.inland(x0, y0 + e) - site.inland(x0, y0 - e), gl = Math.hypot(gx, gy);
        if (gl < 1e-3) continue;
        const sx = -gx / gl, sy = -gy / gl, col = qr() < 0.72 ? '#f6f7f5' : qr() < 0.6 ? '#1c2a40' : '#ece6d6'; let L = 30 + qr() * 24, kind = null, tall = 1;
        // (Harbour City from layout 13 on: a mixed row, from the great white ones to the masts and the runabouts between them)
        if (site.quay) { const q = qr(), v = qr(); [kind, L] = q < 0.4 ? ['megaW', 38 + 22 * v] : q < 0.72 ? ['yachtW', 18 + 16 * v] : q < 0.9 ? ['sailW', 13 + 14 * v] : ['launchW', 7.5 + 3.5 * v]; tall = 0.9 + 0.24 * qr(); }
        let t = Math.max(0, d0 - 2); for (let q = 0; q < 40 && site.inland(x0 + sx * t, y0 + sy * t) > -3; q++) t += 1.5;
        const qx = x0 + sx * t, qy = y0 + sy * t;
        if (site.inland(qx, qy) > -3 || t > d0 + 45) continue;
        const b = { x: qx + sx * L / 2, y: qy + sy * L / 2, h: Math.atan2(sy, sx), l: L, col, big: !kind || L > 17 }; if (kind) { b.kind = kind; b.tall = tall; if (kind !== 'megaW' && kind !== 'yachtW') { b.big = false; b.col = v2(qr()); } }
        // (open water under the whole hull, and beyond the bow)
        if (site.inland(b.x, b.y) > -L * 0.35 || site.inland(qx + sx * L, qy + sy * L) > -L * 0.5 || !free(b)) continue;
        W.boats = W.boats || []; W.boats.push(b); for (const p of hullPts(b)) obs.push(p); made++;
      }
    }
  }

  function buildMini(tr) {
    let mnx = 1e9, mny = 1e9, mxx = -1e9, mxy = -1e9;
    for (let i = 0; i < tr.N; i++) { mnx = Math.min(mnx, tr.x[i]); mny = Math.min(mny, tr.y[i]); mxx = Math.max(mxx, tr.x[i]); mxy = Math.max(mxy, tr.y[i]); }
    return { mnx, mny, mxx, mxy };
  }

  // ---------- drawing ----------
  function patFill(ctx, P, key, scale) {
    const p = P[key];
    const k = p.m / 256 * (key === 'grass' ? 0.5 : 1);
    if (p.pat.setTransform) p.pat.setTransform(new DOMMatrix([k, 0, 0, k, 0, 0]));
    ctx.fillStyle = p.pat;
  }

  function drawTree(ctx, it) {
    ctx.fillStyle = 'rgba(0,0,0,0.22)';
    ctx.beginPath(); ctx.arc(it.x + it.r * 0.35, it.y + it.r * 0.5, it.r, 0, 6.283); ctx.fill();
    ctx.fillStyle = it.c;
    ctx.beginPath(); ctx.arc(it.x, it.y, it.r, 0, 6.283); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.07)';
    ctx.beginPath(); ctx.arc(it.x - it.r * 0.25, it.y - it.r * 0.25, it.r * 0.55, 0, 6.283); ctx.fill();
  }

  function drawPalm(ctx, it) {
    ctx.save(); ctx.translate(it.x, it.y);
    ctx.fillStyle = 'rgba(0,0,0,0.2)';
    ctx.beginPath(); ctx.arc(it.r * 0.4, it.r * 0.5, it.r * 0.8, 0, 6.283); ctx.fill();
    ctx.strokeStyle = '#4f7a2c'; ctx.lineWidth = 0.9; ctx.lineCap = 'round';
    for (let k = 0; k < 7; k++) {
      const a = it.a + k * 0.9;
      ctx.beginPath(); ctx.moveTo(0, 0); ctx.quadraticCurveTo(Math.cos(a + 0.3) * it.r * 0.6, Math.sin(a + 0.3) * it.r * 0.6, Math.cos(a) * it.r, Math.sin(a) * it.r); ctx.stroke();
    }
    ctx.fillStyle = '#6b5a3a'; ctx.beginPath(); ctx.arc(0, 0, 0.6, 0, 6.283); ctx.fill();
    ctx.restore();
  }

  function drawStand(ctx, it) {
    ctx.save(); ctx.translate(it.x, it.y); ctx.rotate(it.h);
    const w = it.w, d = it.d;
    ctx.fillStyle = 'rgba(0,0,0,0.25)'; ctx.fillRect(-w / 2 + 1, -d / 2 + 1.5, w, d);
    ctx.fillStyle = '#7d828a'; ctx.fillRect(-w / 2, -d / 2, w, d);
    // seat rows with crowd
    const rnd = U.rng(it.seed);
    const cols = ['#e64545', '#2f6fd6', '#f2c230', '#f4f4f4', '#222', '#2c9c62', '#e07a1f', '#b84ad6'];
    const rows = 7;
    for (let r = 0; r < rows; r++) {
      const y = -d / 2 + 1 + r * (d - 2) / rows;
      ctx.fillStyle = '#5c6169'; ctx.fillRect(-w / 2 + 0.6, y, w - 1.2, 0.4);
      for (let x = -w / 2 + 0.9; x < w / 2 - 0.9; x += 0.75) {
        if (rnd() < 0.18) continue;
        ctx.fillStyle = cols[Math.floor(rnd() * cols.length)];
        ctx.fillRect(x, y + 0.45, 0.5, 0.55);
      }
    }
    // roof edge on the far side
    ctx.fillStyle = '#e8eaed';
    ctx.fillRect(-w / 2, (it.side > 0 ? d / 2 - 1.2 : -d / 2), w, 1.2);
    ctx.restore();
  }

  function drawBuilding(ctx, it) {
    ctx.fillStyle = 'rgba(0,0,0,0.28)';
    ctx.fillRect(it.x - it.w / 2 + 2.5, it.y - it.h / 2 + 3.5, it.w, it.h);
    ctx.fillStyle = it.col;
    ctx.fillRect(it.x - it.w / 2, it.y - it.h / 2, it.w, it.h);
    ctx.strokeStyle = 'rgba(0,0,0,0.18)'; ctx.lineWidth = 0.5;
    ctx.strokeRect(it.x - it.w / 2 + 0.8, it.y - it.h / 2 + 0.8, it.w - 1.6, it.h - 1.6);
    const rnd = U.rng(it.seed);
    ctx.fillStyle = 'rgba(255,255,255,0.35)';
    for (let k = 0; k < 3; k++) ctx.fillRect(it.x - it.w / 2 + 2 + rnd() * (it.w - 6), it.y - it.h / 2 + 2 + rnd() * (it.h - 6), 2 + rnd() * 2, 1.5 + rnd() * 1.5);
  }

  function drawBoat(ctx, it) {
    ctx.save(); ctx.translate(it.x, it.y); ctx.rotate(it.h);
    const l = it.l, w = l * 0.32;
    ctx.fillStyle = 'rgba(0,0,0,0.25)';
    ctx.beginPath(); ctx.moveTo(-l / 2 + 1, -w / 2 + 1); ctx.lineTo(l / 2 - l * 0.25 + 1, -w / 2 + 1); ctx.lineTo(l / 2 + 1, 1); ctx.lineTo(l / 2 - l * 0.25 + 1, w / 2 + 1); ctx.lineTo(-l / 2 + 1, w / 2 + 1); ctx.closePath(); ctx.fill();
    ctx.fillStyle = it.col;
    ctx.beginPath(); ctx.moveTo(-l / 2, -w / 2); ctx.lineTo(l / 2 - l * 0.25, -w / 2); ctx.lineTo(l / 2, 0); ctx.lineTo(l / 2 - l * 0.25, w / 2); ctx.lineTo(-l / 2, w / 2); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#c9ced4'; ctx.fillRect(-l * 0.2, -w * 0.3, l * 0.35, w * 0.6);
    ctx.fillStyle = '#2b4a5c'; ctx.fillRect(l * 0.05, -w * 0.22, l * 0.08, w * 0.44);
    ctx.restore();
  }

  function drawGarage(ctx, it) {
    ctx.save(); ctx.translate(it.x, it.y); ctx.rotate(it.h);
    ctx.fillStyle = '#c3c7cd'; ctx.fillRect(-it.w / 2, -it.d / 2, it.w, it.d);
    ctx.fillStyle = it.team.base; ctx.fillRect(-it.w / 2 + 0.5, -it.d / 2 + 0.5, it.w - 1, it.d - 1);
    ctx.fillStyle = it.team.accent; ctx.fillRect(-it.w / 2 + 0.5, -0.4, it.w - 1, 0.8);
    ctx.restore();
  }

  function drawBox(ctx, it) {
    ctx.save(); ctx.translate(it.x, it.y); ctx.rotate(it.h);
    ctx.strokeStyle = it.team.base === '#121417' ? '#d8b45a' : it.team.base; ctx.lineWidth = 0.25;
    ctx.strokeRect(-3.2, -1.4, 6.4, 2.8);
    ctx.fillStyle = 'rgba(255,255,255,0.55)';
    ctx.fillRect(-1.75, -1.0, 0.18, 2.0); ctx.fillRect(1.55, -1.0, 0.18, 2.0);
    ctx.restore();
  }

  function drawLot(ctx, it) {
    ctx.fillStyle = '#6f6f6c'; ctx.fillRect(it.x - it.w / 2, it.y - it.h / 2, it.w, it.h);
    ctx.strokeStyle = 'rgba(255,255,255,0.4)'; ctx.lineWidth = 0.15;
    const rnd = U.rng(it.seed);
    const cols = ['#e6e6e6', '#202020', '#9aa3ad', '#b33', '#2a4d8f', '#d9c27a'];
    for (let x = it.x - it.w / 2 + 2; x < it.x + it.w / 2 - 3; x += 2.8) {
      for (const yy of [it.y - it.h / 2 + 2, it.y + it.h / 2 - 7]) {
        ctx.beginPath(); ctx.moveTo(x, yy); ctx.lineTo(x, yy + 5); ctx.stroke();
        if (rnd() < 0.65) { ctx.fillStyle = cols[Math.floor(rnd() * cols.length)]; ctx.fillRect(x + 0.45, yy + 0.4, 1.9, 4.2); }
      }
    }
  }

  function drawPoly(ctx, it) {
    ctx.save();
    ctx.translate(2.5, 3.5);
    ctx.beginPath();
    it.pts.forEach((p, k) => (k ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1])));
    ctx.closePath();
    ctx.fillStyle = 'rgba(0,0,0,0.25)'; ctx.fill();
    ctx.restore();
    ctx.beginPath();
    it.pts.forEach((p, k) => (k ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1])));
    ctx.closePath();
    ctx.fillStyle = it.fill; ctx.fill();
    ctx.strokeStyle = it.edge; ctx.lineWidth = 0.8; ctx.stroke();
    if (it.roof) {
      // roof panel seams and plant units along the building
      const n = it.pts.length / 2;
      ctx.strokeStyle = 'rgba(0,0,0,0.12)'; ctx.lineWidth = 0.25;
      for (let k = 0; k < n; k++) {
        const a = it.pts[k], b = it.pts[it.pts.length - 1 - k];
        ctx.beginPath(); ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]); ctx.stroke();
      }
      const rnd = U.rng(it.seed);
      for (let k = 1; k < n - 1; k += 2) {
        const a = it.pts[k], b = it.pts[it.pts.length - 1 - k];
        const t = 0.3 + rnd() * 0.4;
        const x = a[0] + (b[0] - a[0]) * t, y = a[1] + (b[1] - a[1]) * t;
        ctx.fillStyle = '#a9afb7'; ctx.fillRect(x - 1.6, y - 1.6, 3.2, 3.2);
        ctx.fillStyle = '#8c939c'; ctx.fillRect(x - 0.9, y - 0.9, 1.8, 1.8);
      }
      // a band of glazing on the pit-lane side
      ctx.strokeStyle = '#5d7d96'; ctx.lineWidth = 1.2;
      ctx.beginPath();
      for (let k = 0; k < n; k++) { const a = it.pts[k]; k ? ctx.lineTo(a[0], a[1]) : ctx.moveTo(a[0], a[1]); }
      ctx.stroke();
    }
  }

  function drawDecor(ctx, it) {
    switch (it.type) {
      case 'tree': drawTree(ctx, it); break;
      case 'palm': drawPalm(ctx, it); break;
      case 'stand': drawStand(ctx, it); break;
      case 'building': drawBuilding(ctx, it); break;
      case 'boat': drawBoat(ctx, it); break;
      case 'garage': drawGarage(ctx, it); break;
      case 'box': drawBox(ctx, it); break;
      case 'lot': drawLot(ctx, it); break;
      case 'poly': drawPoly(ctx, it); break;
    }
  }

  // view: {x0,y0,x1,y1} world AABB
  function drawWorld(ctx, W, view, opts) {
    const th = W.theme, P = W.pats;
    // background
    patFill(ctx, P, th.bg === 'grass' ? 'grass' : 'ground');
    ctx.fillRect(view.x0, view.y0, view.x1 - view.x0, view.y1 - view.y0);
    if (W.water && view.y0 < W.water.y) {
      patFill(ctx, P, 'water');
      ctx.fillRect(view.x0, view.y0, view.x1 - view.x0, W.water.y - view.y0);
      ctx.fillStyle = '#c9c3b5';
      ctx.fillRect(view.x0, W.water.y - 2, view.x1 - view.x0, 2);
    }
    // decor that sits on the ground (lots, buildings under trees)
    const items = [];
    const seen = new Set();
    for (let cx = Math.floor(view.x0 / 200); cx <= Math.floor(view.x1 / 200); cx++) {
      for (let cy = Math.floor(view.y0 / 200); cy <= Math.floor(view.y1 / 200); cy++) {
        const a = W.buckets.get(cx + ',' + cy);
        if (a) for (const it of a) if (!seen.has(it)) { seen.add(it); items.push(it); }
      }
    }
    for (const it of items) if (it.type === 'lot' || it.type === 'boat') drawDecor(ctx, it);

    const vis = [];
    for (const ch of W.chunks) {
      if (ch.maxx < view.x0 || ch.minx > view.x1 || ch.maxy < view.y0 || ch.miny > view.y1) continue;
      vis.push(ch);
    }
    // grass verges for non-park venues
    if (th.bg !== 'grass') {
      patFill(ctx, P, 'grass');
      for (const ch of vis) ctx.fill(ch.verge);
    }
    patFill(ctx, P, 'gravel');
    for (const ch of vis) ctx.fill(ch.gravel);
    patFill(ctx, P, 'runoff');
    for (const ch of vis) ctx.fill(ch.tarmac);
    // painted run-off stripes for the modern circuit
    patFill(ctx, P, 'asphalt');
    for (const ch of vis) { ctx.fill(ch.asphalt); if (ch.hasPit) ctx.fill(ch.pit); }
    if (opts.rubber !== false) {
      ctx.fillStyle = 'rgba(15,15,18,0.22)';
      for (const ch of vis) if (ch.rubber) ctx.fill(ch.rubber);
    }
    ctx.fillStyle = '#eceff1';
    for (const ch of vis) { ctx.fill(ch.lines); if (ch.hasPit) ctx.fill(ch.pitLines); }
    ctx.fillStyle = '#d32424';
    for (const ch of vis) ctx.fill(ch.kerbR);
    ctx.fillStyle = '#f1f1f1';
    for (const ch of vis) ctx.fill(ch.kerbW);
    // start line + grid
    ctx.fillStyle = '#f5f5f5';
    for (const q of W.checker) { ctx.beginPath(); ctx.moveTo(q[0][0], q[0][1]); ctx.lineTo(q[1][0], q[1][1]); ctx.lineTo(q[2][0], q[2][1]); ctx.lineTo(q[3][0], q[3][1]); ctx.closePath(); ctx.fill(); }
    ctx.strokeStyle = 'rgba(245,245,245,0.9)'; ctx.lineWidth = 0.22; ctx.lineCap = 'butt';
    ctx.stroke(W.marks);
    ctx.strokeStyle = 'rgba(245,245,245,0.75)'; ctx.lineWidth = 0.3;
    ctx.stroke(W.drsLines);
  }

  function drawBarriers(ctx, W, view) {
    const th = W.theme;
    ctx.lineJoin = 'round'; ctx.lineCap = 'butt';
    for (const ch of W.chunks) {
      if (ch.maxx < view.x0 || ch.minx > view.x1 || ch.maxy < view.y0 || ch.miny > view.y1) continue;
      ctx.strokeStyle = 'rgba(0,0,0,0.25)'; ctx.lineWidth = th.city ? 2.2 : 1.6; ctx.stroke(ch.wall);
      ctx.strokeStyle = th.city ? '#d9dbde' : '#b9bcc0'; ctx.lineWidth = th.city ? 1.3 : 0.9; ctx.stroke(ch.wall);
      if (th.city) {
        // armco rail on top of the concrete, with sponsor-red debris fencing posts
        ctx.strokeStyle = '#8f959c'; ctx.lineWidth = 0.35; ctx.stroke(ch.wall);
        ctx.setLineDash([0.4, 5]); ctx.strokeStyle = '#c8242a'; ctx.lineWidth = 1.3; ctx.stroke(ch.wall); ctx.setLineDash([]);
      }
      ctx.strokeStyle = '#1b1c1f'; ctx.lineWidth = 1.3; ctx.stroke(ch.tyres);
      ctx.setLineDash([1.3, 1.3]);
      ctx.strokeStyle = '#d23a2a'; ctx.lineWidth = 0.5; ctx.stroke(ch.tyres);
      ctx.setLineDash([]);
      if (ch.hasPit) { ctx.strokeStyle = '#d6d8db'; ctx.lineWidth = 0.9; ctx.stroke(ch.pitWall); }
    }
    // braking boards
    for (const b of W.boards) {
      if (b.x < view.x0 || b.x > view.x1 || b.y < view.y0 || b.y > view.y1) continue;
      ctx.save(); ctx.translate(b.x, b.y); ctx.rotate(b.h);
      ctx.fillStyle = '#f7f7f7'; ctx.fillRect(-0.9, -1.1, 1.8, 2.2);
      ctx.fillStyle = '#111';
      for (let k = 0; k < b.n; k++) ctx.fillRect(-0.7 + k * 0.5, -0.9, 0.24, 1.8);
      ctx.restore();
    }
  }

  function drawUpperDecor(ctx, W, view) {
    const items = [];
    const seen = new Set();
    for (let cx = Math.floor(view.x0 / 200); cx <= Math.floor(view.x1 / 200); cx++) {
      for (let cy = Math.floor(view.y0 / 200); cy <= Math.floor(view.y1 / 200); cy++) {
        const a = W.buckets.get(cx + ',' + cy);
        if (a) for (const it of a) if (!seen.has(it)) { seen.add(it); items.push(it); }
      }
    }
    for (const it of items) if (it.type !== 'lot' && it.type !== 'boat') drawDecor(ctx, it);
  }

  // --- cars ---
  function drawCarShadow(ctx, car) {
    const spr = Sprites.carSprite(car.team);
    ctx.save();
    ctx.translate(car.x + 0.45, car.y + 0.65); ctx.rotate(car.h);
    ctx.globalAlpha = 0.42 * (car.ghostT > 0 && car.ghostT < 1000 ? 0.4 : 1);
    ctx.drawImage(spr.shadow, -spr.ox, -spr.oy, spr.img.width / spr.px, spr.img.height / spr.px);
    ctx.restore();
  }

  function drawCar(ctx, car, alpha) {
    const spr = Sprites.carSprite(car.team);
    ctx.save();
    ctx.translate(car.x, car.y); ctx.rotate(car.h);
    if (alpha < 1) ctx.globalAlpha = alpha;
    // steering front wheels
    for (const sd of [-0.8, 0.8]) {
      ctx.save(); ctx.translate(1.95, sd); ctx.rotate(car.steer);
      Sprites.wheelPath(ctx, 0, 0, 0.68, 0.34);
      ctx.restore();
    }
    ctx.drawImage(spr.img, -spr.ox, -spr.oy, spr.img.width / spr.px, spr.img.height / spr.px);
    // DRS flap open: a gap in the rear wing
    if (car.drsOpen) { ctx.fillStyle = '#0d0e10'; ctx.fillRect(-2.46, -0.48, 0.07, 0.96); }
    // rain light: blinks in the pit lane limiter / when harvesting at low throttle
    const blink = car.limiter ? (Math.floor(performance.now() / 120) % 2) : 0;
    ctx.fillStyle = blink ? '#ff3030' : '#4a1010';
    ctx.fillRect(-2.7, -0.07, 0.1, 0.14);
    // damaged front wing: missing endplate
    if (car.wingDmg > 0.35) { ctx.fillStyle = '#2a2a2a'; ctx.fillRect(2.62, car.id % 2 ? -0.98 : 0.5, 0.36, 0.48); }
    ctx.restore();
  }

  function drawGhost(ctx, g) {
    ctx.save(); ctx.translate(g.x, g.y); ctx.rotate(g.h); ctx.globalAlpha = 0.38;
    ctx.fillStyle = '#9fd3ff';
    ctx.fillRect(-2.6, -0.95, 5.5, 1.9);
    ctx.globalAlpha = 0.7; ctx.strokeStyle = '#d8eeff'; ctx.lineWidth = 0.12; ctx.strokeRect(-2.6, -0.95, 5.5, 1.9);
    ctx.restore();
  }

  // --- racing line assist ---
  function drawAssistLine(ctx, tr, car, mode, prof, marks) {
    prof = prof || tr.prof;
    if (mode === 'off') return;
    const i0 = car.loc.i;
    const v = car.speed;
    const n = Math.round(260 / tr.ds);
    ctx.lineWidth = 0.55; ctx.lineCap = 'round';
    let last = null;
    for (let k = 2; k < n; k++) {
      const i = (i0 + k) % tr.N, j = (i + 1) % tr.N;
      const brk = prof[(i + 1) % tr.N] < prof[i] - 0.05;
      const slower = prof[i] < v - 3; // must be slower than we are now by the time we get here
      let col;
      if (brk || slower) {
        // distance-aware: red if braking is needed right now
        const dist = k * tr.ds;
        const need = F1.Raceline.brakeDist(car.spec && car.spec.phys, v, prof[i]);
        col = need > dist - 10 ? 'rgba(255,58,48,0.85)' : 'rgba(255,196,0,0.75)';
      } else col = mode === 'brake' ? null : 'rgba(64,220,120,0.55)';
      if (!col) { last = null; continue; }
      if (col !== last) { if (last) ctx.stroke(); ctx.beginPath(); ctx.strokeStyle = col; ctx.moveTo(tr.x[i] + tr.nx[i] * tr.line.off[i], tr.y[i] + tr.ny[i] * tr.line.off[i]); last = col; }
      ctx.lineTo(tr.x[j] + tr.nx[j] * tr.line.off[j], tr.y[j] + tr.ny[j] * tr.line.off[j]);
    }
    if (last) ctx.stroke();
    // reference points: brake (red bar), turn-in (yellow), apex (blue), track-out (green)
    if (marks) {
      const ahead = i => ((i - i0) % tr.N + tr.N) % tr.N * tr.ds;
      const P = i => [tr.x[i] + tr.nx[i] * tr.line.off[i], tr.y[i] + tr.ny[i] * tr.line.off[i]];
      const dot = (i, col, r) => { const p = P(i); ctx.fillStyle = 'rgba(10,12,16,0.7)'; ctx.beginPath(); ctx.arc(p[0], p[1], r + 0.35, 0, 6.283); ctx.fill(); ctx.fillStyle = col; ctx.beginPath(); ctx.arc(p[0], p[1], r, 0, 6.283); ctx.fill(); };
      for (const m of marks) {
        const dA = ahead(m.apex);
        if (dA > 330 && ahead(m.exit) > 330) continue;
        // (the bar where the braking curve meets the speed this car will really have there: js/raceline.js liveBar)
        const bI = m.brake >= 0 ? F1.Raceline.liveBar(tr, prof, m, car, performance.now() / 1000) : -1;
        if (bI >= 0 && ahead(bI) < 330 && ahead(bI) < ahead(m.apex)) {
          const p = F1.Raceline.linePoint(tr, bI, []);
          ctx.save(); ctx.translate(p[0], p[1]); ctx.rotate(p[3]);
          ctx.fillStyle = 'rgba(10,12,16,0.7)'; ctx.fillRect(-0.75, -2.75, 1.5, 5.5);
          ctx.fillStyle = '#ff3b30'; ctx.fillRect(-0.5, -2.5, 1.0, 5.0);
          ctx.restore();
        }
        if (mode !== 'full') continue;
        const far = i => Math.abs(i - m.apex) * tr.ds > 14; // a kink: only the apex matters
        if (ahead(m.turnIn) < 330 && far(m.turnIn)) dot(m.turnIn, '#ffcc1f', 1.05);
        if (dA < 330) dot(m.apex, '#3aa0ff', 1.2);
        if (ahead(m.exit) < 330 && far(m.exit)) dot(m.exit, '#2bd66b', 1.05);
      }
    }
  }

  // --- minimap ---
  // (look: a skin's own colours and sizes over these, SKINS.md; pad is the room round the circuit)
  const MINI = { pad: 12, edge: 'rgba(0,0,0,0.5)', edgeW: 9, line: 'rgba(235,238,242,0.92)', lineW: 4, start: '#ff3b30', startL: 12, me: '#ffffff', meEdge: '#ff3b30', meR: 5.2, meW: 2.5, carR: 3.6, carW: 1.4, carEdge: 'rgba(0,0,0,0.6)' };
  function drawMini(ctx, W, race, size, dpr, look) {
    const L = look ? Object.assign({}, MINI, look) : MINI;
    const tr = W.tr, m = W.mini;
    const w = m.mxx - m.mnx, h = m.mxy - m.mny;
    const k = (size - 2 * L.pad) / Math.max(w, h);
    const ox = (size - w * k) / 2 - m.mnx * k, oy = (size - h * k) / 2 - m.mny * k;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, size, size);
    if (!W.miniPath) {
      W.miniPath = new Path2D();
      for (let i = 0; i <= tr.N; i++) { const q = i % tr.N; i ? W.miniPath.lineTo(tr.x[q], tr.y[q]) : W.miniPath.moveTo(tr.x[q], tr.y[q]); }
    }
    // the circuit never changes, so it is stroked once and copied after that
    const outline = g => {
      g.setTransform(dpr * k, 0, 0, dpr * k, dpr * ox, dpr * oy);
      g.lineJoin = 'round';
      if (L.edge) { g.strokeStyle = L.edge; g.lineWidth = L.edgeW / k; g.stroke(W.miniPath); }
      g.strokeStyle = L.line; g.lineWidth = L.lineW / k; g.stroke(W.miniPath);
    };
    const key = L.edge + L.edgeW + L.line + L.lineW + L.pad;
    if (!W.miniBg || W.miniBg.width !== ctx.canvas.width || W.miniKey !== key) {
      const c = document.createElement('canvas'); c.width = ctx.canvas.width; c.height = ctx.canvas.height;
      const g = c.getContext('2d');
      if (g) { outline(g); W.miniBg = c; W.miniKey = key; }
    }
    ctx.save();
    if (W.miniBg) { ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.drawImage(W.miniBg, 0, 0); } else outline(ctx);
    ctx.restore();
    const S = (x, y) => [ox + x * k, oy + y * k];
    // start line
    {
      const [x, y] = S(tr.x[0], tr.y[0]);
      ctx.save(); ctx.translate(x, y); ctx.rotate(Math.atan2(tr.ty[0], tr.tx[0]));
      ctx.fillStyle = L.start; ctx.fillRect(-1.5, -L.startL / 2, 3, L.startL); ctx.restore();
    }
    const cars = race.order.slice().reverse(), net = race.net;
    if (net) { const z = c => (!net.man(c) ? 0 : c === race.player ? 2 : 1); cars.sort((a, b) => z(a) - z(b)); }
    for (const c of cars) {
      const [x, y] = S(c.x, c.y);
      const isP = net ? c === race.player && net.man(c) : c.isPlayer;
      // (another person in a multiplayer race: a larger dot in the team's colour with a ring)
      if (net && !isP && net.man(c)) {
        const r = Math.max(L.carR * 1.3, L.meR * 0.8), w = Math.max(1.6, r * 0.38);
        ctx.beginPath(); ctx.arc(x, y, r + w * 0.5, 0, 6.283); ctx.fillStyle = c.team.base === '#121417' ? c.team.accent : c.team.base; ctx.fill();
        ctx.strokeStyle = '#0b0d12'; ctx.lineWidth = w + 2; ctx.stroke(); ctx.strokeStyle = '#fff'; ctx.lineWidth = w; ctx.stroke(); continue;
      }
      ctx.fillStyle = isP ? L.me : c.team.base;
      ctx.strokeStyle = isP ? L.meEdge : (c.team.base === '#121417' || c.team.base === '#eef2f7' ? c.team.accent : L.carEdge);
      ctx.lineWidth = isP ? L.meW : L.carW;
      ctx.beginPath(); ctx.arc(x, y, isP ? L.meR : L.carR, 0, 6.283); ctx.fill(); ctx.stroke();
    }
  }

  F1.Render = { THEMES, build, buildG, drawWorld, drawBarriers, drawUpperDecor, drawCar, drawCarShadow, drawGhost, drawAssistLine, drawMini };
})(typeof window !== 'undefined' ? window : globalThis);
