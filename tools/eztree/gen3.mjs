// Tree generator, third generation (2026-12-22, owner: "I want full AAA level trees"; gen2.mjs, 2026-12-18, is kept
// beside it). The skeletons are gen2's (trunk with root flare, scaffold limbs, clump branches, twigs). New:
//  - cards from atlas8.py: each one a whole small branch of 6 to 11 cm leaves grown in three dimensions, twice the
//    leaf area of gen2's fronds, so a crown needs under half as many; every card is cut to its picture's outline
//    (t8_hull.json) and domed across as well as along, so it is neither a flat sheet nor half empty;
//  - depth from the crown itself: the leaves are put in a voxel grid and every vertex is given the share of the sky
//    it can see through them (openness), so the heart and the underside go dark and the outer clumps stand free;
//  - branches end inside the leaves (cut back to the crown's outline), the leader too;
//  - bushes of their own (many stems, leaves to the ground), not a small tree squashed;
//  - cards are written outermost first, so the depth test turns away the crown's inside.
// Output: out/trees<TAG>.bin: gzip; per variant one vertex set (position f32, normal i8, uv u16 with v down the
// atlas, colour u8, wind u8) and index sets i (full), mid (also what casts the shadows of near trees).
//   node gen3.mjs [TAG] [only-name,...]
import * as THREE from 'three';
import fs from 'fs';
import zlib from 'zlib';

const TAG = process.argv[2] || '20';
const ONLY = (process.argv[3] || '').split(',').filter(Boolean);
const t0 = Date.now();

// ---------------------------------------------------------------- atlas (atlas6.py layout, uv v up)
const AT = 2048, AH = 2560;
const HULL = JSON.parse(fs.readFileSync('out/t8_hull.json'));
const barkUV = k => [(1024 + 256 * k + 2) / AT, 1026 / AH, (1280 + 256 * k - 2) / AT, 2046 / AH];
const BARK = { oak: barkUV(0), plane: barkUV(1), pine: barkUV(2), beech: barkUV(3) };
// a card's rows (t from the stem end up): the picture's leaf edges there, a straight line between rows never inside them
function cardRows(c, ts) {
  const R = c.rows, n = R.length, at = t => R[Math.min(n - 1, Math.max(0, Math.floor((1 - t) * n)))];
  const e = ts.map((t, i) => { let l = 1, r = 0; const a = i ? (ts[i - 1] + t) / 2 : t, b = i < ts.length - 1 ? (t + ts[i + 1]) / 2 : t; for (let q = 0; q <= 8; q++) { const h = at(a + (b - a) * q / 8); l = Math.min(l, h[0]); r = Math.max(r, h[1]); } return [l, r]; });
  for (let i = 0; i < ts.length - 1; i++) for (let q = 1; q < 8; q++) { const f = q / 8, h = at(ts[i] + (ts[i + 1] - ts[i]) * f); const l = e[i][0] * (1 - f) + e[i + 1][0] * f, r = e[i][1] * (1 - f) + e[i + 1][1] * f; const dl = Math.max(0, l - h[0]), dr = Math.max(0, h[1] - r); e[i][0] -= dl; e[i + 1][0] -= dl; e[i][1] += dr; e[i + 1][1] += dr; }
  return e.map(([l, r]) => [Math.max(0, l), Math.min(1, r)]);
}
for (const k in HULL) { const c = HULL[k]; c.r3 = cardRows(c, [0, 0.5, 1]); c.r2 = cardRows(c, [0, 1]); c.asp = c.h / c.w; c.len = c.m * c.asp; }

// ---------------------------------------------------------------- helpers
const rngOf = s => () => { s = (s + 0x6D2B79F5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const sm = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const lerp = (a, b, t) => a + (b - a) * t;
const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const UP = V(0, 1, 0);
const perp = d => { const a = Math.abs(d.y) < 0.9 ? UP : V(1, 0, 0); return V().crossVectors(d, a).normalize(); };
// a smooth lumpy field for the crown's outline (a few sines: deterministic, cheap)
const lump = (d, ph) => 0.5 * Math.sin(d.x * 2.3 + ph[0]) * Math.sin(d.y * 1.9 + ph[1]) + 0.35 * Math.sin(d.z * 3.1 + d.x * 1.3 + ph[2]) + 0.25 * Math.sin(d.y * 4.2 + d.z * 2.2 + ph[3]);

function makeTree(S) {
  const rnd = rngOf(S.seed * 7919 + 17), U = (a, b) => a + (b - a) * rnd();
  const ranU = () => { const z = U(-1, 1), a = U(0, Math.PI * 2), r = Math.sqrt(1 - z * z); return V(r * Math.cos(a), z, r * Math.sin(a)); };
  const H = S.H; // metres, rescaled to unit height at the end
  const br = []; // branches: { pts, rad, level, wind (per point), clump }
  // grow a branch: n sections of a polyline with a wandering direction and a tropism
  function grow(o, dir, len, r0, level, o2) {
    const n = o2.sec, pts = [o.clone()], rad = [r0], d = dir.clone().normalize(), step = len / n;
    for (let i = 1; i <= n; i++) {
      const t = i / n;
      d.addScaledVector(ranU(), o2.gnarl || 0);
      if (o2.trop) d.addScaledVector(UP, typeof o2.trop === 'function' ? o2.trop(t) : o2.trop);
      if (o2.out) { const h = V(pts[i - 1].x, 0, pts[i - 1].z); if (h.lengthSq() > 1e-6) d.addScaledVector(h.normalize(), o2.out); }
      d.normalize();
      pts.push(pts[i - 1].clone().addScaledVector(d, step));
      rad.push(r0 * Math.max(0.04, 1 - (o2.taper ?? 0.8) * Math.pow(t, o2.tpow || 1)));
    }
    const b = { pts, rad, level, len, seg: o2.seg, w0: o2.w0 || 0, wk: o2.wk || 0.3, tint: o2.tint, kids: 0 };
    br.push(b); return b;
  }
  // a point, direction and radius at fraction t along a branch
  const at = (b, t) => { const f = Math.min(b.pts.length - 1.001, Math.max(0, t * (b.pts.length - 1))), i = Math.floor(f), a = f - i;
    return { p: b.pts[i].clone().lerp(b.pts[i + 1], a), d: b.pts[i + 1].clone().sub(b.pts[i]).normalize(), r: lerp(b.rad[i], b.rad[i + 1], a), w: b.w0 + b.wk * t }; };
  // a child's direction: the parent's turned by ang about a random axis round it, picked from a few
  // tries by how well it points outward (and up or level, per species)
  const childDir = (pd, p, ang, score, tries = 3) => {
    let best = null, bs = -1e9;
    for (let k = 0; k < tries; k++) {
      const ax = perp(pd).applyAxisAngle(pd, U(0, Math.PI * 2)), d = pd.clone().applyAxisAngle(ax, ang);
      const s = score(d, p) + U(0, 0.35); if (s > bs) { bs = s; best = d; }
    }
    return best;
  };
  const outH = p => { const h = V(p.x, 0, p.z); return h.lengthSq() > 1e-8 ? h.normalize() : V(1, 0, 0); };
  const fronds = []; // { p (base), d (axis), s (side), F (length), clump, w }
  let curB = null; const addFrond = (p, d, F, clump, w, flat) => {
    d = d.clone().normalize();
    let s0 = V().crossVectors(d, UP); if (s0.lengthSq() < 1e-4) s0 = perp(d); s0.normalize();
    // the card's roll about its axis: picked from a few tries to face out of the crown (seen from the
    // track a level card is edge on, and dissolves) and a little up, with plenty of randomness
    // (2026-12-18: the target leans down for the crown's lower half and up for its top, so from under the
    // crown, as the track sees it, the lower fronds show their faces, not edges; a level card scored well before)
    let best = s0, bs = -1e9; const oh = outH(p), ty = Math.max(-0.7, Math.min(0.7, (p.y / H - (S.cMid ?? 0.62)) * 1.6)), tg = oh.clone().setY(ty).normalize();
    for (let k = 0; k < 4; k++) {
      const s = s0.clone().applyAxisAngle(d, U(-1, 1) * (flat ? S.rollFlat || 0.9 : 1.4)), n = V().crossVectors(s, d);
      const sc = Math.abs(n.dot(tg)) + U(0, 0.35);
      if (sc > bs) { bs = sc; best = s; }
    }
    const cell = HULL[S.cells[Math.floor(rnd() * S.cells.length)]]; fronds.push({ p: p.clone(), d, s: best, F, clump, w, b: curB, cell });
  };

  // ---------------- skeletons
  if (S.form === 'broad') {
    const trunkLen = H * S.leader, r0 = H * S.trunkR;
    const trunk = grow(V(0, -0.25, 0), V(U(-0.04, 0.04), 1, U(-0.04, 0.04)), trunkLen, r0, 0, { sec: 12, seg: 10, gnarl: S.gnarl0, taper: 0.82, tpow: 0.8, w0: 0, wk: 0.15 });
    trunk.flare = S.flare;
    const nL = S.limbs + Math.floor(U(0, 2)), crownR = H * S.crownR, a0 = U(0, 6.28);
    const limbs = [];
    for (let i = 0; i < nL; i++) {
      const t = lerp(S.cb, S.ce, (i + U(0.1, 0.9)) / nL), A = at(trunk, t), tpos = (t - S.cb) / (S.ce - S.cb);
      const th = lerp(S.limbAng[0], S.limbAng[1], tpos) * Math.PI / 180 + U(-0.12, 0.12), ph = a0 + i * 2.39996 + U(-0.35, 0.35);
      const d = V(Math.sin(th) * Math.cos(ph), Math.cos(th), Math.sin(th) * Math.sin(ph));
      const len = crownR * lerp(S.limbLen[0], S.limbLen[1], tpos) * U(0.85, 1.12) / Math.max(0.6, Math.sin(th) * 0.9 + 0.1);
      limbs.push(grow(A.p, d, len, A.r * lerp(0.78, 0.5, tpos), 1, { sec: 8, seg: 7, gnarl: S.gnarl1, trop: S.limbTrop, taper: 0.85, w0: A.w, wk: 0.35, tint: null }));
    }
    // the leader's top: a few upright limbs so the crown has a top
    for (let i = 0; i < S.topLimbs; i++) { const A = at(trunk, U(0.85, 0.98)); limbs.push(grow(A.p, V(U(-0.4, 0.4), 1, U(-0.4, 0.4)), crownR * U(0.45, 0.7), A.r * 0.7, 1, { sec: 6, seg: 6, gnarl: S.gnarl1, trop: 0.02, taper: 0.85, w0: A.w, wk: 0.35 })); }
    // secondary branches: the clumps
    for (const L of limbs) {
      const n = Math.max(2, Math.round(S.sec2 * U(0.8, 1.2) * L.len / (crownR * 0.8)));
      for (let k = 0; k < n; k++) {
        const t = lerp(S.sec2Start, 0.97, (k + U(0.1, 0.9)) / n), A = at(L, t);
        const d = childDir(A.d, A.p, (S.sec2Ang + U(-10, 10)) * Math.PI / 180, (d, p) => d.dot(outH(p)) * 0.8 + d.y * S.sec2Up);
        const len = crownR * S.sec2Len * U(0.7, 1.15) * (1 - 0.45 * t);
        const tint = [U(-1, 1), U(-1, 1)];
        const b = curB = grow(A.p, d, len, A.r * 0.6, 2, { sec: 4, seg: 4, gnarl: S.gnarl2, trop: S.sec2Trop, taper: 0.9, w0: A.w, wk: 0.35, tint });
        // fronds along the clump branch's outer part, and its tip
        const nf = Math.max(2, Math.round(len / (S.frond * S.frondStep)));
        for (let j = 0; j < nf; j++) {
          const tt = lerp(S.frondStart, 1.0, (j + U(0, 0.8)) / nf), B = at(b, tt);
          for (let m = 0; m < (rnd() < S.frondPair ? 2 : 1); m++) {
            const fd = childDir(B.d, B.p, U(S.frondAng[0], S.frondAng[1]) * Math.PI / 180, (d, p) => d.dot(outH(p)) * 0.6 + d.y * S.frondUp, 2);
            addFrond(B.p, fd, S.frond * U(0.8, 1.15), tint, B.w);
          }
        }
        const E = at(b, 1); addFrond(E.p, E.d.clone().addScaledVector(UP, 0.2).normalize(), S.frond * U(0.95, 1.2), tint, E.w);
        // third-order twigs off the clump branch, each with its own fronds: the clump's body
        const n3 = Math.max(1, Math.round(S.l3 * U(0.8, 1.2) * len / (crownR * S.sec2Len)));
        for (let q = 0; q < n3; q++) {
          const t3 = lerp(0.2, 0.92, (q + U(0.1, 0.9)) / n3), C3 = at(b, t3);
          const d3 = childDir(C3.d, C3.p, U(35, 60) * Math.PI / 180, (d, p) => d.dot(outH(p)) * 0.6 + d.y * S.frondUp);
          const l3 = len * U(0.35, 0.55) * (1 - 0.4 * t3);
          const b3 = curB = grow(C3.p, d3, l3, C3.r * 0.55, 3, { sec: 1, seg: 3, gnarl: S.gnarl2, trop: S.sec2Trop, taper: 0.9, w0: C3.w, wk: 0.3, tint });
          const nf3 = Math.max(1, Math.round(l3 / (S.frond * S.frondStep)));
          for (let j = 0; j < nf3; j++) {
            const tt = lerp(0.2, 1.0, (j + U(0, 0.8)) / nf3), B = at(b3, tt);
            for (let m = 0; m < (rnd() < S.frondPair ? 2 : 1); m++) addFrond(B.p, childDir(B.d, B.p, U(S.frondAng[0], S.frondAng[1]) * Math.PI / 180, (d, p) => d.dot(outH(p)) * 0.6 + d.y * S.frondUp, 2), S.frond * U(0.8, 1.15), tint, B.w);
          }
          const E3 = at(b3, 1); addFrond(E3.p, E3.d, S.frond * U(0.9, 1.15), tint, E3.w);
        }
      }
      // a few fronds on the limb's outer part itself
      const tintL = [U(-1, 1), U(-1, 1)]; curB = null;
      for (let j = 0; j < S.limbFronds; j++) { const B = at(L, U(0.55, 1)); addFrond(B.p, childDir(B.d, B.p, U(30, 60) * Math.PI / 180, (d, p) => d.dot(outH(p)) * 0.6 + d.y * S.frondUp, 2), S.frond * U(0.8, 1.1), tintL, B.w); }
    }
  } else if (S.form === 'spruce') {
    const trunk = grow(V(0, -0.25, 0), V(U(-0.02, 0.02), 1, U(-0.02, 0.02)), H * 0.99, H * S.trunkR, 0, { sec: 14, seg: 8, gnarl: 0.01, taper: 0.96, tpow: 1.0, w0: 0, wk: 0.25 });
    trunk.flare = S.flare;
    let y = S.cb, wi = 0;
    while (y < 0.97) {
      const A = at(trunk, y), yr = (y - S.cb) / (1 - S.cb), nW = S.whorl + Math.floor(U(0, 2)), a0 = U(0, 6.28);
      for (let i = 0; i < nW; i++) {
        const ph = a0 + i * 6.283 / nW + U(-0.3, 0.3), th = lerp(S.brAng[0], S.brAng[1], yr) * Math.PI / 180 + U(-0.1, 0.1);
        const d = V(Math.sin(th) * Math.cos(ph), Math.cos(th), Math.sin(th) * Math.sin(ph));
        const len = H * S.crownR * Math.pow(1 - yr, S.cone) * U(0.8, 1.12) + H * 0.02;
        const tint = [U(-1, 1), U(-1, 1)];
        const b = grow(A.p, d, len, Math.max(H * 0.0025, A.r * 0.45), 1, { sec: 5, seg: 3, gnarl: 0.04, trop: t => (t < 0.55 ? -S.droop : S.tipUp), taper: 0.9, w0: A.w, wk: 0.5, tint });
        const F = S.frond * lerp(1.0, 0.36, Math.pow(yr, 1.4)) * U(0.85, 1.1), nf = Math.max(1, Math.round(len / (F * S.frondStep)));
        for (let j = 0; j < nf; j++) {
          const tt = lerp(0.02, 0.98, (j + U(0, 0.6)) / nf), B = at(b, tt), side = V().crossVectors(B.d, UP).normalize();
          for (const sg of [-1, 1]) {
            if (rnd() < 0.1) continue;
            const fd = B.d.clone().applyAxisAngle(UP, sg * U(0.6, 1.0)).addScaledVector(UP, -U(0.1, 0.35)).normalize();
            addFrond(B.p.clone().addScaledVector(side, sg * B.r), fd, F * U(0.75, 1.0), tint, B.w, true);
          }
          // the hanging curtain of a mature spruce's second-order branches
          if (rnd() < S.curtain * (1 - yr)) addFrond(B.p, B.d.clone().multiplyScalar(0.35).addScaledVector(UP, -1).normalize(), F * U(0.7, 1.0), tint, B.w, false);
        }
        const E = at(b, 1); addFrond(E.p, E.d.clone().setY(E.d.y * 0.4 + 0.1).normalize(), F * U(0.9, 1.1), tint, E.w, true);
      }
      y += S.whorlStep * U(0.8, 1.2) * lerp(1, 0.7, yr); wi++;
    }
    // the leader's top spray
    const T = at(trunk, 1); for (let k = 0; k < 3; k++) addFrond(T.p.clone().addScaledVector(UP, -H * 0.04 * k), V(U(-0.3, 0.3), 1, U(-0.3, 0.3)).normalize(), S.frond * 0.42, [0, 0], T.w, false);
  } else if (S.form === 'bush') {
    // (a stub for the foot, then stems leaning out all round it)
    grow(V(0, -0.2, 0), V(0, 1, 0), 0.3, H * S.trunkR, 0, { sec: 2, seg: 4, w0: 0, wk: 0.1 });
    for (let i = 0; i < S.stems; i++) {
      const a = i * 2.39996 + U(-0.3, 0.3), lean = S.spread * Math.sqrt((i + 0.5) / S.stems) * 1.25, d = V(Math.cos(a) * lean, 1, Math.sin(a) * lean), tint = [U(-1, 1), U(-1, 1)];
      const b = grow(V(Math.cos(a) * 0.12, -0.15, Math.sin(a) * 0.12), d, H * U(0.7, 1.0), H * 0.007, 1, { sec: 5, seg: 3, gnarl: 0.1, trop: -0.03 * lean, taper: 0.9, w0: 0.1, wk: 0.6, tint });
      const nf = Math.round(S.maxF * 1.5 / S.stems);
      for (let j = 0; j < nf; j++) { const B = at(b, lerp(0.05, 1, (j + rnd()) / nf)); addFrond(B.p, childDir(B.d, B.p, U(25, 75) * Math.PI / 180, (d, p) => d.dot(outH(p)) * 0.7 + d.y * 0.25, 2), S.frond * U(0.75, 1.15), tint, B.w); }
    }
  } else if (S.form === 'pine') {
    const trunk = grow(V(0, -0.25, 0), V(U(-0.06, 0.06), 1, U(-0.06, 0.06)), H * S.leader, H * S.trunkR, 0, { sec: 12, seg: 8, gnarl: S.gnarl0, taper: 0.8, w0: 0, wk: 0.25 });
    trunk.flare = S.flare;
    const nL = S.limbs + Math.floor(U(0, 3)), crownR = H * S.crownR, a0 = U(0, 6.28);
    for (let i = 0; i < nL; i++) {
      const t = lerp(S.cb, 0.98, (i + U(0.1, 0.9)) / nL), A = at(trunk, t), tpos = (t - S.cb) / (1 - S.cb);
      const th = lerp(S.limbAng[0], S.limbAng[1], tpos) * Math.PI / 180 + U(-0.15, 0.15), ph = a0 + i * 2.39996 + U(-0.4, 0.4);
      const d = V(Math.sin(th) * Math.cos(ph), Math.cos(th), Math.sin(th) * Math.sin(ph));
      const len = crownR * lerp(1.0, 0.45, tpos) * U(0.75, 1.2);
      const L = grow(A.p, d, len, A.r * 0.55, 1, { sec: 6, seg: 5, gnarl: S.gnarl1, trop: 0.05, taper: 0.85, w0: A.w, wk: 0.4 });
      const nk = 3 + Math.floor(U(0, 3));
      for (let k = 0; k < nk; k++) {
        const B = at(L, U(0.35, 0.9)), tint = [U(-1, 1), U(-1, 1)];
        const d2 = childDir(B.d, B.p, U(30, 55) * Math.PI / 180, (d, p) => d.dot(outH(p)) * 0.5 + d.y * 0.6);
        const b = grow(B.p, d2, len * U(0.3, 0.5), B.r * 0.6, 2, { sec: 4, seg: 3, gnarl: S.gnarl1, trop: 0.08, taper: 0.9, w0: B.w, wk: 0.35, tint });
        // tufts: fronds crowded at the end, pointing up and out (a pine's needles sit at its twig ends)
        for (let j = 0; j < S.tuft; j++) { const E = at(b, U(0.55, 1)); addFrond(E.p, childDir(E.d, E.p, U(15, 70) * Math.PI / 180, (d, p) => d.y * 0.8 + d.dot(outH(p)) * 0.4, 3), S.frond * U(0.8, 1.15), tint, E.w); }
      }
      const tintL = [U(-1, 1), U(-1, 1)];
      for (let j = 0; j < S.tuft; j++) { const E = at(L, U(0.7, 1)); addFrond(E.p, childDir(E.d, E.p, U(10, 60) * Math.PI / 180, (d, p) => d.y * 0.8 + d.dot(outH(p)) * 0.4, 3), S.frond * U(0.85, 1.2), tintL, E.w); }
    }
  }

  // ---------------- crown envelope: fronds poking out of a lumpy hull are trimmed back, the crown's
  // shaded heart thinned (few leaves grow where no light reaches)
  let cmin = V(1e9, 1e9, 1e9), cmax = V(-1e9, -1e9, -1e9);
  for (const f of fronds) { const e = f.p.clone().addScaledVector(f.d, f.F * 0.6); cmin.min(e); cmax.max(e); }
  const C = cmin.clone().add(cmax).multiplyScalar(0.5); C.x = 0; C.z = 0;
  const Rh = Math.max(cmax.x, -cmin.x, cmax.z, -cmin.z) * 0.98, Rv = (cmax.y - cmin.y) / 2 * 0.98;
  const ph = [U(0, 6), U(0, 6), U(0, 6), U(0, 6)];
  // (a superellipsoid, P over 2: a broadleaf crown keeps its width low down, a full skirt of leaves seen
// from the track, not an egg on a pole; conifers keep P 2)
  const P = S.envP ?? 2;
  const nd = f => { const e = f.p.clone().addScaledVector(f.d, f.F * 0.6).sub(C); return { e, d: Math.pow(Math.pow(Math.hypot(e.x / Rh, e.z / Rh), P) + Math.pow(Math.abs(e.y / Rv), P), 1 / P) }; };
  let F2 = fronds.filter(f => { const { e, d } = nd(f); const env = 1 + S.lump * lump(e.clone().normalize(), ph); return d < env * 1.0 && !(d < S.core && rnd() < S.coreThin); });
  // the crown filled out: a tree sends a shoot wherever light comes through. Points in the crown's outer shell with no
  // leaves near get a twig from the nearest limb and a branch of leaves at its end
  if (S.fill) {
    const bp = []; for (const b of br) if (b.level >= 1 && b.level < 3) b.pts.forEach((p, i) => { if (i) bp.push([p, b, i]); }); br[0].pts.forEach((p, i) => { if (p.y > C.y - Rv) bp.push([p, br[0], i]); });
    const cen = F2.map(f => f.p.clone().addScaledVector(f.d, f.F * 0.5)); let added = 0; const gap = S.frond * 0.52;
    for (let k = 0; k < 9000 && added < S.maxF * S.fill; k++) {
      const u = ranU(), r = 0.5 + 0.42 * Math.sqrt(rnd()), env = 1 + S.lump * lump(u, ph), q = V(u.x * Rh, u.y * Rv, u.z * Rh);
      const sup = Math.pow(Math.pow(Math.hypot(u.x, u.z), P) + Math.pow(Math.abs(u.y), P), 1 / P); q.multiplyScalar(r * env / sup).add(C);
      if (cen.some(c => c.distanceToSquared(q) < gap * gap)) continue;
      let best = null, bd = (S.frond * 2.2) ** 2; for (const e of bp) { const dd = e[0].distanceToSquared(q); if (dd < bd && dd > 0.04) { bd = dd; best = e; } }
      if (!best) continue;
      const [bp0, b, i] = best, d = q.clone().sub(bp0), L = d.length(); d.normalize(); const F = S.frond * U(0.85, 1.15), base = q.clone().addScaledVector(d, -F * 0.5), w = b.w0 + b.wk * i / (b.pts.length - 1), tint = b.tint || (b.ft || (b.ft = [U(-1, 1), U(-1, 1)]));
      if (L > F * 0.6) { curB = grow(bp0, d, L - F * 0.5, Math.max(H * 0.0012, b.rad[i] * 0.4), 3, { sec: 2, seg: 3, gnarl: 0.08, trop: 0.02, taper: 0.8, w0: w, wk: 0.2, tint }); } else curB = null;
      const n0 = fronds.length; addFrond(base, d.addScaledVector(V(u.x, u.y * 0.6, u.z), 0.5), F, tint, w + 0.1); for (const f of fronds.splice(n0)) { F2.push(f); cen.push(q); } added++;
    }
  }
  // the budget: thinned at random, the crown's inside first
  if (F2.length > S.maxF) { F2.forEach(f => { f.key = rnd() * 0.7 + nd(f).d * 0.6; }); F2.sort((a, b) => b.key - a.key); F2.length = S.maxF; }

  { const live = new Set(F2.map(f => f.b)); for (let k = br.length - 1; k >= 0; k--) if (br[k].level === 3 && !live.has(br[k])) br.splice(k, 1); }
  // (branches end inside the leaves: a limb is cut where it leaves the crown's outline)
  const outl = p => { const e = p.clone().sub(C); const dd = Math.pow(Math.pow(Math.hypot(e.x / Rh, e.z / Rh), P) + Math.pow(Math.abs(e.y / Rv), P), 1 / P); return dd / (1 + S.lump * lump(e.normalize(), ph)); };
  for (const b of br) if (b.level >= 1 || b === br[0]) for (let i = 2; i < b.pts.length; i++) if (b.pts[i].y > C.y - Rv * 0.6 && outl(b.pts[i]) > (S.cutB ?? 0.86)) { b.pts.length = i; b.rad.length = i; b.rad[i - 1] *= 0.3; break; }
  // ---------------- the leaves on a grid: how much sky each point sees through them
  const VX = Math.max(0.35, H / 40), gk = (x, y, z) => (Math.floor(x / VX) + 512) * 1048576 + (Math.floor(y / VX) + 512) * 1024 + Math.floor(z / VX) + 512, grid = new Map();
  for (const f of F2) { const LA = f.F * f.F / f.cell.asp * 0.45; for (let q = 0; q < 9; q++) { const a = (q % 3 - 1) * 0.3, t = 0.2 + 0.3 * Math.floor(q / 3), g = f.p.clone().addScaledVector(f.d, f.F * t).addScaledVector(f.s, a * f.F / f.cell.asp), k = gk(g.x, g.y, g.z); grid.set(k, (grid.get(k) || 0) + LA / 9 / (VX * VX * VX)); } }
  const DIRS = []; for (let q = 0; q < 26; q++) { const z = -0.35 + 1.33 * (q + 0.5) / 26, a = q * 2.39996, r = Math.sqrt(1 - z * z); DIRS.push([V(r * Math.cos(a), z, r * Math.sin(a)), 0.35 + 0.65 * Math.max(0, z)]); }
  const openness = p => { let s = 0, w = 0; for (const [d, k] of DIRS) { let od = 0; for (let t = VX * 0.7; t < H * 0.7 && od < 6; t += VX) { const v = grid.get(gk(p.x + d.x * t, p.y + d.y * t, p.z + d.z * t)); if (v) od += v * VX * 0.5; } s += k * Math.exp(-od * (S.aoK ?? 0.62)); w += k; } return s / w; };
  // ---------------- geometry
  const N = { p: [], n: [], u: [], c: [], w: [] }, I = [], Imid = [], Icast = [];
  const putW = w => { let q = Math.round(Math.min(1.49, Math.max(0, w)) / 1.5 * 255); if (q === 89) q = 90; return q / 255 * 1.5; };
  const vert = (p, n, u, v, c, w) => { N.p.push(p.x, p.y, p.z); N.n.push(n.x, n.y, n.z); N.u.push(u, v); N.c.push(c[0], c[1], c[2]); N.w.push(putW(w)); return N.p.length / 3 - 1; };
  const crownOut = p => V((p.x - C.x) / Rh, (p.y - C.y) / Rv * 0.8 + 0.25, (p.z - C.z) / Rh).normalize();
  const crownD = p => Math.hypot((p.x - C.x) / Rh, (p.y - C.y) / Rv, (p.z - C.z) / Rh);
  const yTop = Math.max(cmax.y, ...br[0].pts.map(p => p.y));
  // bark tubes (parallel transported rings), u once round, v along the length mirrored back and forth
  // (the strip does not wrap in the atlas; a mirror is seamless)
  const bark = BARK[S.bark];
  const tubeTris = b => {
    const seg = b.seg, ring = [], tris = [];
    let nrm = perp(b.pts[1].clone().sub(b.pts[0]).normalize()), arc = 0;
    const circ0 = 2 * Math.PI * b.rad[0], vScale = 1 / Math.max(0.15, circ0 * S.barkV);
    for (let i = 0; i < b.pts.length; i++) {
      const d = (i < b.pts.length - 1 ? b.pts[i + 1].clone().sub(b.pts[i]) : b.pts[i].clone().sub(b.pts[i - 1])).normalize();
      nrm = V().crossVectors(d, V().crossVectors(nrm, d)).normalize();
      const bin = V().crossVectors(d, nrm);
      if (i > 0) arc += b.pts[i].distanceTo(b.pts[i - 1]);
      let vv = (arc * vScale) % 2; vv = vv < 1 ? vv : 2 - vv;
      const y = b.pts[i].y, row = [], aoRing = openness(b.pts[i]);
      for (let j = 0; j <= seg; j++) {
        const a = j / seg * Math.PI * 2, cn = nrm.clone().multiplyScalar(Math.cos(a)).addScaledVector(bin, Math.sin(a));
        let r = b.rad[i];
        if (b.flare) { const fy = Math.max(0, 1 - (y + 0.25) / (H * 0.07)); r *= 1 + b.flare * fy * fy * (0.55 + 0.45 * Math.cos(5 * a + S.seed)); }
        const p = b.pts[i].clone().addScaledVector(cn, r);
        // occlusion: dark at the foot (the grass and the trunk's own shade) and inside the crown
        const ao = Math.max(0.22, (0.55 + 0.45 * sm(-0.2, H * 0.1, y)) * Math.pow(aoRing, 0.8));
        row.push(vert(p, cn, lerp(bark[0], bark[2], j / seg), lerp(bark[1], bark[3], 0.01 + 0.98 * vv), [ao, ao, ao], b.w0 + b.wk * i / (b.pts.length - 1)));
      }
      ring.push(row);
    }
    for (let i = 0; i < ring.length - 1; i++) for (let j = 0; j < seg; j++) { const a = ring[i][j], b2 = ring[i][j + 1], c = ring[i + 1][j], d = ring[i + 1][j + 1]; tris.push(a, c, b2, b2, c, d); }
    return tris;
  };
  // cards: three rows of three vertices cut to the picture's outline, bent down by their weight, domed across
  const fv = [], clumpC = new Map();
  for (const f of F2) { const k = f.clump; const c = clumpC.get(k) || { s: V(), n: 0 }; c.s.add(f.p.clone().addScaledVector(f.d, f.F * 0.5)); c.n++; clumpC.set(k, c); }
  F2.sort((a, b) => crownD(b.p.clone().addScaledVector(b.d, b.F * 0.5)) - crownD(a.p.clone().addScaledVector(a.d, a.F * 0.5)));
  const card = (f, rowsT, cols, k, out) => {
    const cc = clumpC.get(f.clump), cm = cc.s.clone().multiplyScalar(1 / cc.n), cell = f.cell, F = f.F * k, W = F / cell.asp;
    const nc0 = V().crossVectors(f.s, f.d).normalize(), mid = f.p.clone().addScaledVector(f.d, f.F * 0.5), co0 = crownOut(mid), sg = nc0.dot(co0) < 0 ? -1 : 1;
    const tk = f.clump ? f.clump : [0, 0], fk = f.fk ?? (f.fk = 1 + (rnd() - 0.55) * 0.26), fh = f.fh ?? (f.fh = (rnd() - 0.5) * 0.07);
    const tint = [(1 + tk[0] * 0.08 - tk[1] * 0.03 + fh) * fk, (1 + tk[1] * 0.05) * fk, (1 - tk[0] * 0.1 - tk[1] * 0.02 - fh) * fk];
    // (grown about the card's own middle, so a lighter model's crown is no larger than the full one's)
    const org = mid.clone().addScaledVector(f.d, -F * 0.5), ed = rowsT.length === 3 ? cell.r3 : cell.r2, rows = [];
    rowsT.forEach((t, r) => {
      const c = org.clone().addScaledVector(f.d, F * t).addScaledVector(UP, -S.droop2 * F * t * t).addScaledVector(nc0, sg * F * S.cup * (t - t * t)), row = [];
      for (let q = 0; q < cols; q++) {
        const u = lerp(ed[r][0], ed[r][1], q / (cols - 1)), x = u - 0.5;
        const p = c.clone().addScaledVector(f.s, x * W).addScaledVector(nc0, sg * W * S.dome * (0.25 - x * x));
        const cn = nc0.clone().multiplyScalar(sg).addScaledVector(f.s, x * 0.9).addScaledVector(f.d, (t - 0.5) * 0.5).normalize(), cl = p.clone().sub(cm).normalize();
        const n = crownOut(p).multiplyScalar(S.nCrown).addScaledVector(cl, S.nClump).addScaledVector(cn, 1 - S.nCrown - S.nClump).normalize();
        const ao = Math.min(1, Math.max(0.17, S.aoG * openness(p.clone().addScaledVector(co0, VX * 0.6))));
        row.push(vert(p, n, (cell.x + u * cell.w) / AT, (cell.y + (1 - t) * cell.h) / AH, [ao * tint[0], ao * tint[1], ao * tint[2]], f.w + 0.15 + 0.3 * t));
      }
      rows.push(row);
    });
    for (let r = 0; r < rows.length - 1; r++) for (let q = 0; q < cols - 1; q++) { const a = rows[r][q], b = rows[r][q + 1], c = rows[r + 1][q], d = rows[r + 1][q + 1]; out.push(a, b, d, a, d, c); }
  };
  for (const f of F2) { card(f, [0, 0.5, 1], 3, 1, I); fv.push({ f }); }
  const leafTris = I.length / 3;
  const tubes = br.map(b => ({ b, t: tubeTris(b) }));
  for (const { t } of tubes) I.push(...t);
  // lighter models: a share of the fronds as single grown cards (new vertices: the stem end's and the
  // tip's corners pushed out from the stem end), picked spread out (farthest-point sampling)
  const pickSpread = (list, n) => {
    n = Math.min(n, list.length); const sel = [Math.floor(rnd() * list.length)], dmin = new Float32Array(list.length).fill(1e9);
    const cen = list.map(x => x.f.p.clone().addScaledVector(x.f.d, x.f.F * 0.5));
    while (sel.length < n) { const l = cen[sel[sel.length - 1]]; let bi = 0, bd = -1; for (let q = 0; q < list.length; q++) { const d = cen[q].distanceToSquared(l); if (d < dmin[q]) dmin[q] = d; if (dmin[q] > bd) { bd = dmin[q]; bi = q; } } sel.push(bi); }
    return sel.map(i => list[i]);
  };
  const grown = (sel, k, out) => { sel = sel.slice().sort((p, q) => fv.indexOf(p) - fv.indexOf(q)); for (const { f } of sel) card(f, [0, 1], 2, k, out); };
  const outer = fv.slice(), nMid = Math.round(fv.length * S.midShare); // (already outermost first)
  grown(pickSpread(outer.slice(0, Math.round(fv.length * (S.midPool || Math.min(1, S.midShare * 1.7)))), nMid), S.midK, Imid);
  // (the trunk keeps its rings, its foot follows the flare: with half of them the mid trunk stood outside the full one
  // there and, casting its shadow, blackened it)
  Icast.push(...Imid);
  // (what casts the shadow has a trunk of its own inside the ones that are seen: a coarse tube at full size stands out
  // through a finer one's faces and striped it with its own shade)
  const less = (b, seg, k) => { const keep = (_, i) => !b.level || i % 2 === 0 || i === b.pts.length - 1; return Object.assign({}, b, { seg, pts: b.pts.filter(keep), rad: b.rad.filter(keep).map(r => r * k) }); };
  for (const { b } of tubes) if (b.level <= S.midLvl) { const q = less(b, b.level ? 3 : Math.max(5, b.seg >> 1), 1), c = less(b, b.level ? 3 : 4, 0.62); if (q.pts.length > 1) { Imid.push(...tubeTris(q)); Icast.push(...tubeTris(c)); } }
  // unit height, base at the origin
  const Ht = yTop;
  for (let k = 0; k < N.p.length; k++) N.p[k] /= Ht;
  return { name: S.name, kind: S.kind, p: N.p, n: N.n, u: N.u, c: N.c, w: N.w, i: I, mid: Imid, cast: Icast, nv: N.p.length / 3, tris: I.length / 3, leafTris, midTris: Imid.length / 3, fronds: F2.length, aspect: 2 * Rh / Ht };
}

// ---------------------------------------------------------------- date palms: a trunk of cut leaf bases, a crown of long
// arching pinnate leaves from upright spears to drooping old ones, a skirt of dead ones hanging under them
function makePalm(S) {
  const rnd = rngOf(S.seed * 7919 + 17), U = (a, b) => a + (b - a) * rnd(), N = { p: [], n: [], u: [], c: [], w: [] }, I = [], Imid = [], Icast = [], H = S.H;
  const putW = w => Math.min(1.49, Math.max(0, w)), vert = (p, n, u, v, c, w) => { N.p.push(p.x, p.y, p.z); N.n.push(n.x, n.y, n.z); N.u.push(u, v); N.c.push(c[0], c[1], c[2]); N.w.push(putW(w)); return N.p.length / 3 - 1; };
  const lean = V(U(-1, 1), 0, U(-1, 1)).normalize().multiplyScalar(S.lean * H), axis = t => V(lean.x * t * t, -0.25 + (H + 0.25) * t, lean.z * t * t);
  const trunk = (rings, seg, k, out) => { const R = []; for (let i = 0; i <= rings; i++) { const t = i / rings, c = axis(t), y = c.y, r = S.r * k * (1 + 0.45 * Math.exp(-Math.max(0, y) / 0.5) + 0.3 * sm(0.86, 0.95, t) - 1.05 * sm(0.95, 1, t) + (k < 1 ? 0 : U(-0.04, 0.04))), row = []; let vv = (y + 0.25) / 5.2 % 2; vv = vv < 1 ? vv : 2 - vv;
      for (let j = 0; j <= seg; j++) { const a = j / seg * Math.PI * 2, n = V(Math.cos(a), 0, Math.sin(a)), ao = (0.6 + 0.4 * sm(-0.1, 0.8, y)) * (1 - 0.55 * sm(H - 1.6, H, y)); row.push(vert(c.clone().addScaledVector(n, r), n, (1026 + 1020 * vv) / AT, (2306 + 252 * j / seg) / AH, [ao, ao, ao], 0.12 * t)); } R.push(row); }
    for (let i = 0; i < rings; i++) for (let j = 0; j < seg; j++) { const a = R[i][j], b = R[i][j + 1], c = R[i + 1][j], d = R[i + 1][j + 1]; out.push(a, c, b, b, c, d); } };
  const top = axis(1), leaves = [];
  for (let k = 0; k < S.leaves; k++) { const q = (k + 0.5) / S.leaves; leaves.push({ az: k * 2.39996 + U(-0.2, 0.2), el: lerp(84, -28, Math.pow(q, 0.8)) + U(-6, 6), bend: lerp(38, 78, q) * U(0.85, 1.15), F: S.F * lerp(0.72, 1, sm(0, 0.35, q)) * U(0.88, 1.08), y: 0.05 - 0.6 * q, tw: U(-0.35, 0.35), cell: HULL[rnd() < 0.5 ? 'palmA' : 'palmB'], ao: lerp(1, 0.62, q), tint: [U(0.9, 1.12), U(0.94, 1.08), U(0.85, 1.1)] }); }
  for (let k = 0; k < S.dead; k++) leaves.push({ az: k * 2.39996 + 1, el: U(-52, -32), bend: U(34, 50), F: S.F * U(0.5, 0.75), y: -0.7 - 0.7 * rnd(), tw: U(-0.6, 0.6), cell: HULL.palmD, ao: 0.6, dead: 1, tint: [U(0.8, 1.15), U(0.8, 1.1), U(0.8, 1.1)] });
  const leaf = (f, n, cols, k, out) => {
    const h = V(Math.cos(f.az), 0, Math.sin(f.az)), s0 = V(-h.z, 0, h.x), W = f.F * k / 4, rows = []; let p = top.clone().addScaledVector(h, S.r * 0.7).addScaledVector(UP, f.y);
    for (let i = 0; i <= n; i++) {
      const t = i / n, e = (f.el - f.bend * Math.pow(t, 1.15)) * Math.PI / 180, d = h.clone().multiplyScalar(Math.cos(e)).addScaledVector(UP, Math.sin(e)); if (i) p = p.clone().addScaledVector(d, f.F / n);
      const s = s0.clone().applyAxisAngle(d, f.tw * (0.4 + t)), up = V().crossVectors(s, d).normalize(); if (up.dot(UP) < 0 && !f.dead) up.negate(); const row = [], R = f.cell.rows, rr = q => R[Math.min(15, Math.max(0, Math.floor((1 - q) * 16)))], a = [t - 0.5 / n, t, t + 0.5 / n].map(rr), x0 = Math.min(...a.map(x => x[0])), x1 = Math.max(...a.map(x => x[1]));
      for (let q = 0; q < cols; q++) { const u = lerp(x0, x1, q / (cols - 1)), x = u - 0.5, pt = p.clone().addScaledVector(s, x * W).addScaledVector(up, Math.abs(x) * W * (f.dead ? 0.7 : 0.5) * (1 - 0.5 * t)), nn = up.clone().multiplyScalar(0.75).addScaledVector(UP, 0.35).addScaledVector(h, 0.25).normalize(), ao = f.ao * lerp(0.5, 1, sm(0, 0.45, t));
        row.push(vert(pt, nn, (f.cell.x + t * f.cell.h) / AT, (f.cell.y + u * f.cell.w) / AH, f.tint.map(c => Math.min(1, c * ao * 0.92)), 0.15 + 0.75 * t)); }
      rows.push(row);
    }
    for (let i = 0; i < n; i++) for (let q = 0; q < cols - 1; q++) { const a = rows[i][q], b = rows[i][q + 1], c = rows[i + 1][q], d = rows[i + 1][q + 1]; out.push(a, b, d, a, d, c); }
  };
  for (const f of leaves) leaf(f, 7, 3, 1, I);
  const lt = I.length / 3; trunk(Math.round(H / 0.8), 9, 1, I);
  leaves.forEach((f, k) => { if (f.dead ? k % 2 : k % 5 < 3) { leaf(f, 4, 3, f.dead ? 1.2 : 1.25, Imid); leaf(f, 3, 2, 1.25, Icast); } });
  trunk(4, 5, 1, Imid); trunk(3, 4, 0.62, Icast);
  let yT = 0; for (let k = 1; k < N.p.length; k += 3) yT = Math.max(yT, N.p[k]); for (let k = 0; k < N.p.length; k++) N.p[k] /= yT;
  return { name: S.name, kind: 'palm', p: N.p, n: N.n, u: N.u, c: N.c, w: N.w, i: I, mid: Imid, cast: Icast, nv: N.p.length / 3, tris: I.length / 3, leafTris: lt, midTris: Imid.length / 3, fronds: leaves.length, aspect: 2 * S.F * 0.8 / yT, h: +yT.toFixed(2) };
}
const PALMS = [
  { form: 'palm', name: 'palm_tall', seed: 91, H: 11.5, r: 0.21, lean: 0.07, F: 4.3, leaves: 46, dead: 12 },
  { form: 'palm', name: 'palm_mid', seed: 92, H: 7.6, r: 0.23, lean: 0.05, F: 4.5, leaves: 50, dead: 16 },
  { form: 'palm', name: 'palm_young', seed: 93, H: 4.2, r: 0.25, lean: 0.02, F: 4.2, leaves: 44, dead: 8 },
];

// ---------------------------------------------------------------- the species (H metres; sizes as shares of H; frond: a card's length, m)
const BROAD = { form: 'broad', kind: 'broad', envP: 2.6, gnarl0: 0.03, gnarl1: 0.09, gnarl2: 0.14, flare: 0.9, barkV: 1.0, lump: 0.2, core: 0.42, coreThin: 0.6, aoG: 1.5, dome: 0.5, cup: 0.3,
  droop2: 0.16, nCrown: 0.34, nClump: 0.3, midShare: 0.52, midK: 1.32, midLvl: 1, frondStart: 0.25, frondPair: 0.35, frondAng: [25, 65], frondStep: 0.42, frondUp: 0.35, limbFronds: 6, topLimbs: 4, l3: 5, fill: 0.5, sec2Start: 0.15, sec2Ang: 45, sec2Up: 0.25, sec2Trop: 0.03, sec2Len: 0.42, limbTrop: 0.035 };
const SP = [
  // oak: a broad dome on a short stout bole, crooked spreading limbs
  { ...BROAD, name: 'oak_large', seed: 11, H: 17, cells: ['oakA', 'oakB'], bark: 'oak', trunkR: 0.032, leader: 0.66, cb: 0.2, ce: 0.62, limbs: 7, limbAng: [72, 36], limbLen: [1.1, 0.75], crownR: 0.42, sec2: 8, frond: 1.9, maxF: 900, gnarl1: 0.13, lump: 0.26 },
  { ...BROAD, name: 'oak_young', seed: 12, H: 11, cells: ['oakB', 'oakA'], bark: 'oak', trunkR: 0.024, leader: 0.78, cb: 0.16, ce: 0.74, limbs: 8, limbAng: [68, 30], limbLen: [1.05, 0.7], crownR: 0.36, sec2: 6, frond: 1.6, maxF: 520 },
  // beech: smooth grey bole, a tall dense oval crown, level layered sprays
  { ...BROAD, name: 'beech', seed: 21, H: 20, cells: ['beechA', 'beechB'], bark: 'beech', trunkR: 0.024, leader: 0.86, cb: 0.14, ce: 0.8, limbs: 11, limbAng: [74, 30], limbLen: [1.05, 0.6], crownR: 0.34, sec2: 8, frond: 1.95, maxF: 960, frondUp: 0.12, sec2Up: 0.1, droop2: 0.22, flare: 1.1 },
  // ash: an open, airy, upright crown of long compound leaves
  { ...BROAD, name: 'ash', seed: 31, H: 18, cells: ['ashA'], bark: 'beech', trunkR: 0.023, leader: 0.8, cb: 0.2, ce: 0.76, limbs: 8, limbAng: [58, 28], limbLen: [1.0, 0.75], crownR: 0.36, sec2: 7, frond: 1.9, maxF: 760, coreThin: 0.75, lump: 0.32, frondUp: 0.45 },
  // lime / linden: a tall, full, egg-shaped crown, heart-shaped leaves
  { ...BROAD, name: 'lime', seed: 41, H: 21, cells: ['limeA', 'limeB'], bark: 'oak', trunkR: 0.023, leader: 0.88, cb: 0.12, ce: 0.84, limbs: 13, limbAng: [78, 26], limbLen: [1.05, 0.5], crownR: 0.3, sec2: 7, frond: 2.0, maxF: 960, gnarl1: 0.07 },
  // hornbeam / poplar habit: tall and narrow, upright limbs, leaves low down
  { ...BROAD, name: 'plane', seed: 51, H: 23, cells: ['hornA', 'beechB'], bark: 'plane', trunkR: 0.021, leader: 0.92, cb: 0.1, ce: 0.9, limbs: 17, limbAng: [48, 18], limbLen: [1.0, 0.5], crownR: 0.21, sec2: 5, frond: 1.9, maxF: 880, frondUp: 0.55, sec2Up: 0.5, lump: 0.24 },
];
const CON = { form: 'spruce', kind: 'fir', aoG: 1.5, dome: 0.35, cup: 0.12, nCrown: 0.5, nClump: 0.2, midShare: 0.5, midPool: 1, midK: 1.38, midLvl: 0, core: 0.2, coreThin: 0.3, lump: 0.1, cutB: 0.8 };
const FIR = [
  { ...CON, name: 'spruce_large', seed: 61, H: 25, cells: ['spruceA', 'spruceA', 'spruceB'], bark: 'pine', trunkR: 0.016, flare: 0.8, barkV: 1.2, cb: 0.05, crownR: 0.19, cone: 0.9, whorl: 7, whorlStep: 0.027, brAng: [112, 40], droop: 0.09, tipUp: 0.12, frond: 2.5, frondStep: 0.5, curtain: 0.75, droop2: 0.26, maxF: 1200 },
  { ...CON, name: 'spruce_young', seed: 62, H: 13, cells: ['spruceB', 'spruceA'], bark: 'pine', trunkR: 0.016, flare: 0.6, barkV: 1.2, cb: 0.03, crownR: 0.23, cone: 0.9, whorl: 6, whorlStep: 0.036, brAng: [104, 35], droop: 0.05, tipUp: 0.12, frond: 1.8, frondStep: 0.5, curtain: 0.5, droop2: 0.2, maxF: 760 },
  { ...CON, name: 'fir', seed: 63, H: 21, cells: ['spruceA'], bark: 'beech', trunkR: 0.017, flare: 0.7, barkV: 1.2, cb: 0.07, crownR: 0.15, cone: 0.8, whorl: 7, whorlStep: 0.028, brAng: [100, 40], droop: 0.04, tipUp: 0.1, frond: 2.2, frondStep: 0.5, curtain: 0.45, droop2: 0.18, maxF: 1150 },
  // Scots pine: a tall bare bole, a high irregular crown of tufts
  { form: 'pine', kind: 'fir', name: 'scots_pine', seed: 71, H: 21, cells: ['pine'], bark: 'pine', trunkR: 0.019, flare: 0.5, barkV: 1.0, gnarl0: 0.03, gnarl1: 0.12, leader: 0.95, cb: 0.42, crownR: 0.27, limbs: 16, limbAng: [82, 38], tuft: 12, frond: 1.5, aoG: 1.45, dome: 0.5, cup: 0.3,
    lump: 0.28, core: 0.35, coreThin: 0.5, droop2: 0.06, nCrown: 0.36, nClump: 0.34, midShare: 0.55, midK: 1.28, midLvl: 1, maxF: 620 },
];
// bushes at the wood's edge: many stems from one foot, leaves to the ground
const BU = { form: 'bush', kind: 'bush', envP: 2.4, flare: 0, barkV: 1, bark: 'beech', lump: 0.3, core: 0.3, coreThin: 0.6, aoG: 1.5, dome: 0.5, cup: 0.3, droop2: 0.12, nCrown: 0.34, nClump: 0.3, midShare: 0.5, midK: 1.35, midLvl: -1, trunkR: 0.012, cutB: 0.75 };
const BUSH = [
  { ...BU, name: 'bush_hazel', seed: 81, H: 3.6, cells: ['hornA', 'beechB'], stems: 13, spread: 0.55, frond: 1.15, maxF: 130 },
  { ...BU, name: 'bush_elder', seed: 82, H: 2.8, cells: ['ashA'], stems: 11, spread: 0.75, frond: 1.05, maxF: 105 },
  { ...BU, name: 'bush_thorn', seed: 83, H: 2.2, cells: ['oakB', 'hornA'], stems: 12, spread: 0.95, frond: 0.95, maxF: 100 },
];
let SPECS = [...SP, ...FIR, ...BUSH, ...PALMS];
if (ONLY.length) SPECS = SPECS.filter(s => ONLY.includes(s.name));

// ---------------------------------------------------------------- bake and write
const out = [];
SPECS.forEach((s, k) => {
  const r = s.form === 'palm' ? makePalm(s) : makeTree(s); out.push(r);
  if (r.nv >= 65536) throw new Error(`${r.name}: ${r.nv} vertices, over the uint16 limit`);
  const el = (Date.now() - t0) / 1000;
  console.log(`[${k + 1}/${SPECS.length}] ${r.name.padEnd(13)} verts ${r.nv} tris ${r.tris} (leaves ${r.leafTris}, fronds ${r.fronds}) mid ${r.midTris} aspect ${r.aspect.toFixed(2)}  ${el.toFixed(1)}s, eta ${(el / (k + 1) * (SPECS.length - k - 1)).toFixed(1)}s`);
});
const parts = [], head = []; let off = 0;
const put = (e, key, arr) => { const b = Buffer.from(arr.buffer, arr.byteOffset, arr.byteLength), pad = (4 - b.length % 4) % 4; e[key] = [off, arr.length]; parts.push(b); if (pad) parts.push(Buffer.alloc(pad)); off += b.length + pad; };
for (const r of out) {
  const e = { name: r.name, kind: r.kind, nv: r.nv, aspect: r.aspect, h: r.h };
  put(e, 'p', Float32Array.from(r.p, x => Math.round(x * 16384) / 16384));
  put(e, 'n', Int8Array.from(r.n, x => Math.max(-127, Math.min(127, Math.round(x * 127)))));
  put(e, 'u', Uint16Array.from(r.u, x => Math.max(0, Math.min(65535, Math.round(x * 65535)))));
  put(e, 'c', Uint8Array.from(r.c, x => Math.max(0, Math.min(255, Math.round(x * 255)))));
  put(e, 'w', Uint8Array.from(r.w, x => Math.max(0, Math.min(255, Math.round(x / 1.5 * 255)))));
  for (const k of ['i', 'mid', 'cast']) put(e, k, Uint16Array.from(r[k]));
  head.push(e);
}
let hj = Buffer.from(JSON.stringify(head)); const hp = (4 - (hj.length + 4) % 4) % 4; hj = Buffer.concat([hj, Buffer.alloc(hp, 32)]);
const hl = Buffer.alloc(4); hl.writeUInt32LE(hj.length);
const raw = Buffer.concat([hl, hj, ...parts]), gz = zlib.gzipSync(raw, { level: 9 });
if (!ONLY.length) { fs.writeFileSync(`out/trees${TAG}.bin`, gz); }
console.log(`bin ${(raw.length / 1024) | 0} KB raw, ${(gz.length / 1024) | 0} KB gz${ONLY.length ? ' (not written: partial run)' : ''}  ${((Date.now() - t0) / 1000).toFixed(1)}s`);
