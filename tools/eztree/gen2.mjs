// Tree generator, second generation (2026-12-18, owner: "the trees arent realistic enough, i want
// quality like on real AAA games"). Replaces EZ-Tree's leaf scatter with the way a SpeedTree / Forza
// tree is built:
//  - a real branch hierarchy: a trunk with a root flare (buttress lobes) at the ground, scaffold limbs
//    leaving it at the crown base, secondary branches along the limbs (broadleaf); whorls of drooping
//    branches with up-turned tips (spruce); a tall bare bole with a crooked, flat-topped crown (Scots pine);
//  - foliage as FRONDS: each card one leafy branch end painted from scanned leaves (atlas6.py), laid
//    along the secondary branches, pointing outward and bent under its own weight (three rows of
//    vertices), so a crown is clumps of twigs with sky between them, not a noisy ball;
//  - every clump (a secondary branch's fronds) its own tint and its own rounded normal mixed with the
//    crown's, so clumps read as lit and shaded masses as in a photograph;
//  - wind weight per vertex grows from the trunk out along the limbs to the frond tips (continuous, so
//    a limb and its fronds move together).
// Output: out/eztrees<TAG>.bin in the game's format (js/r3-eztree.js parse): per variant one vertex set
// (position f32, normal i8, uv u16, colour u8, wind u8 as w / 1.5) and three uint16 index sets (full,
// mid, far), gzip; plus out/prev<TAG>/<name>.json for the Blender preview (blender_prev.py).
//   node gen2.mjs [TAG] [only-name,...]
import * as THREE from 'three';
import fs from 'fs';
import zlib from 'zlib';

const TAG = process.argv[2] || '6';
const ONLY = (process.argv[3] || '').split(',').filter(Boolean);
const t0 = Date.now();

// ---------------------------------------------------------------- atlas (atlas6.py layout, uv v up)
const AT = 2048;
const cellUV = (x, y, w, h, inset = 0) => [(x + inset) / AT, 1 - (y + h) / AT, (x + w - inset) / AT, 1 - y / AT]; // u0, v0 (bottom), u1, v1 (top)
const FROND = { oak: cellUV(0, 0, 512, 1024), beech: cellUV(512, 0, 512, 1024), ash: cellUV(1024, 0, 512, 1024), lime: cellUV(1536, 0, 512, 1024),
  spruce: cellUV(0, 1024, 512, 1024), pine: cellUV(512, 1024, 512, 1024) };
const BARK = { oak: cellUV(1024, 1024, 256, 1024, 2), plane: cellUV(1280, 1024, 256, 1024, 2), pine: cellUV(1536, 1024, 256, 1024, 2), beech: cellUV(1792, 1024, 256, 1024, 2) };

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
    fronds.push({ p: p.clone(), d, s: best, F, clump, w, b: curB });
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
        const F = S.frond * lerp(1.0, 0.65, yr) * U(0.85, 1.1), nf = Math.max(1, Math.round(len / (F * S.frondStep)));
        for (let j = 0; j < nf; j++) {
          const tt = lerp(0.12, 0.98, (j + U(0, 0.6)) / nf), B = at(b, tt), side = V().crossVectors(B.d, UP).normalize();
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
    const T = at(trunk, 1); for (let k = 0; k < 3; k++) addFrond(T.p.clone().addScaledVector(UP, -H * 0.04 * k), V(U(-0.3, 0.3), 1, U(-0.3, 0.3)).normalize(), H * S.frond / H * 0.9, [0, 0], T.w, false);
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
  // the budget: thinned at random, the crown's inside first
  if (F2.length > S.maxF) { F2.forEach(f => { f.key = rnd() * 0.7 + nd(f).d * 0.6; }); F2.sort((a, b) => b.key - a.key); F2.length = S.maxF; }

  { const live = new Set(F2.map(f => f.b)); for (let k = br.length - 1; k >= 0; k--) if (br[k].level === 3 && !live.has(br[k])) br.splice(k, 1); }
  // ---------------- geometry
  const N = { p: [], n: [], u: [], c: [], w: [] }, I = [], Imid = [], Ifar = [];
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
      const y = b.pts[i].y, row = [];
      for (let j = 0; j <= seg; j++) {
        const a = j / seg * Math.PI * 2, cn = nrm.clone().multiplyScalar(Math.cos(a)).addScaledVector(bin, Math.sin(a));
        let r = b.rad[i];
        if (b.flare) { const fy = Math.max(0, 1 - (y + 0.25) / (H * 0.07)); r *= 1 + b.flare * fy * fy * (0.55 + 0.45 * Math.cos(5 * a + S.seed)); }
        const p = b.pts[i].clone().addScaledVector(cn, r);
        // occlusion: dark at the foot (the grass and the trunk's own shade) and inside the crown
        const ao = (0.5 + 0.5 * sm(-0.2, H * 0.12, y)) * (b.level >= 1 ? lerp(0.62, 0.95, sm(0.3, 1.0, crownD(p))) : lerp(1, 0.8, sm(C.y - Rv, C.y, y)));
        row.push(vert(p, cn, lerp(bark[0], bark[2], j / seg), lerp(bark[1], bark[3], 0.01 + 0.98 * vv), [ao, ao, ao], b.w0 + b.wk * i / (b.pts.length - 1)));
      }
      ring.push(row);
    }
    for (let i = 0; i < ring.length - 1; i++) for (let j = 0; j < seg; j++) { const a = ring[i][j], b2 = ring[i][j + 1], c = ring[i + 1][j], d = ring[i + 1][j + 1]; tris.push(a, c, b2, b2, c, d); }
    return tris;
  };
  // fronds: three rows of two vertices (stem end, middle, tip), bent down by their weight
  const cell = FROND[S.leaf], fv = [];
  const clumpC = new Map();
  for (const f of F2) { const k = f.clump; const c = clumpC.get(k) || { s: V(), n: 0 }; c.s.add(f.p.clone().addScaledVector(f.d, f.F * 0.5)); c.n++; clumpC.set(k, c); }
  for (const f of F2) {
    const cc = clumpC.get(f.clump), cm = cc.s.clone().multiplyScalar(1 / cc.n);
    const nCard = V().crossVectors(f.s, f.d).normalize(); // the card's face (up for a level frond)
    const droop = S.droop2 * f.F, half = f.F * 0.25, rows = [];
    const tk = f.clump ? f.clump : [0, 0];
    // (each frond its own shade on top of its clump's: in hard noon sun a crown of evenly lit cards read as cut paper)
    const fk = 1 + (rnd() - 0.6) * 0.24, fh = (rnd() - 0.5) * 0.06;
    const tint = [(1 + tk[0] * 0.09 - tk[1] * 0.03 + fh) * fk, (1 + tk[1] * 0.06) * fk, (1 - tk[0] * 0.1 - tk[1] * 0.02 - fh) * fk];
    for (let r = 0; r < 3; r++) {
      const t = r / 2, c = f.p.clone().addScaledVector(f.d, f.F * t).addScaledVector(UP, -droop * t * t).addScaledVector(nCard, f.F * S.cup * (t - t * t));
      const row = [];
      for (const sx of [-1, 1]) {
        const p = c.clone().addScaledVector(f.s, sx * half * (r === 0 ? 0.6 : 1));
        const co = crownOut(p), cl = p.clone().sub(cm).normalize(), cn = nCard.dot(co) < 0 ? nCard.clone().negate() : nCard.clone();
        const n = co.multiplyScalar(S.nCrown).addScaledVector(cl, S.nClump).addScaledVector(cn, 1 - S.nCrown - S.nClump).normalize();
        const d = crownD(p), hf = (p.y - (C.y - Rv)) / (2 * Rv);
        const ao = (0.34 + 0.66 * sm(0.2, 1.0, d)) * (0.74 + 0.26 * hf) * (0.82 + 0.18 * t) * (0.9 + 0.1 * sm(0, 1, p.distanceTo(cm) / (f.F * 1.2)));
        const u = sx < 0 ? cell[0] : cell[2], v = lerp(cell[1], cell[3], t);
        row.push(vert(p, n, u, v, [ao * tint[0], ao * tint[1], ao * tint[2]], f.w + 0.15 + 0.3 * t));
      }
      rows.push(row);
    }
    fv.push({ f, rows });
    for (let r = 0; r < 2; r++) { const a = rows[r][0], b = rows[r][1], c = rows[r + 1][0], d = rows[r + 1][1]; I.push(a, b, d, a, d, c); }
  }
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
  const grown = (sel, k, out, pull = 0) => {
    for (const { f, rows } of sel) {
      const base = f.p.clone().lerp(C, pull), ids = [rows[0][0], rows[0][1], rows[2][1], rows[2][0]].map(i => {
        const p = V(N.p[i * 3], N.p[i * 3 + 1], N.p[i * 3 + 2]).sub(f.p).multiplyScalar(k).add(base);
        return vert(p, V(N.n[i * 3], N.n[i * 3 + 1], N.n[i * 3 + 2]), N.u[i * 2], N.u[i * 2 + 1], [N.c[i * 3], N.c[i * 3 + 1], N.c[i * 3 + 2]], N.w[i]);
      });
      out.push(ids[0], ids[1], ids[2], ids[0], ids[2], ids[3]);
    }
  };
  // (mid: the outer fronds first, the crown's inside is hidden at that range anyway)
  const outer = fv.slice().sort((a, b) => crownD(b.f.p) - crownD(a.f.p));
  const nMid = Math.round(fv.length * S.midShare);
  grown(pickSpread(outer.slice(0, Math.round(fv.length * Math.min(1, S.midShare * 1.6))), nMid), S.midK, Imid);
  for (const { b, t } of tubes) if (b.level <= S.midLvl) Imid.push(...t);
  grown(pickSpread(outer.slice(0, Math.round(fv.length * 0.5)), S.farN), S.farK, Ifar, S.farPull ?? 0.35);
  // the far model's trunk: three sides, three sections, along the real trunk's line
  {
    const T = br[0], top = Math.max(2, T.pts.findIndex(p => p.y > C.y) - 1 >>> 0 || T.pts.length - 1), idx = [0, Math.round(top * 0.33), Math.round(top * 0.66), top].map(i => Math.min(T.pts.length - 1, i)), rings = [];
    for (const [ri, i] of idx.entries()) { const row = []; for (let j = 0; j <= 3; j++) { const a = j / 3 * Math.PI * 2, n = V(Math.cos(a), 0, Math.sin(a)), ao = 0.55 + 0.45 * Math.min(1, T.pts[i].y / (H * 0.3)); row.push(vert(T.pts[i].clone().addScaledVector(n, T.rad[i] * 1.15), n, lerp(bark[0], bark[2], j / 3), lerp(bark[1], bark[3], 0.02 + 0.3 * ri), [ao, ao, ao], 0)); } rings.push(row); }
    for (let r = 0; r < 3; r++) for (let j = 0; j < 3; j++) { const a = rings[r][j], b = rings[r][j + 1], c = rings[r + 1][j], d = rings[r + 1][j + 1]; Ifar.push(a, c, b, b, c, d); }
  }
  // unit height, base at the origin
  const Ht = yTop;
  for (let k = 0; k < N.p.length; k++) N.p[k] /= Ht;
  return { name: S.name, kind: S.kind, p: N.p, n: N.n, u: N.u, c: N.c, w: N.w, i: I, mid: Imid, far: Ifar, nv: N.p.length / 3, tris: I.length / 3, leafTris, midTris: Imid.length / 3, farTris: Ifar.length / 3, fronds: F2.length, aspect: 2 * Rh / Ht };
}

// ---------------------------------------------------------------- the species (H metres; sizes as shares of H)
const BROAD = { form: 'broad', kind: 'broad', envP: 2.8, gnarl0: 0.025, gnarl1: 0.09, gnarl2: 0.14, flare: 0.9, barkV: 1.0, lump: 0.16, core: 0.45, coreThin: 0.55,
  droop2: 0.22, cup: 0.12, nCrown: 0.4, nClump: 0.3, midShare: 0.5, midK: 1.3, midLvl: 1, farN: 48, farK: 2.3, frondStart: 0.15, frondPair: 0.5, frondAng: [25, 60], frondStep: 0.26, frondUp: 0.35, limbFronds: 8, topLimbs: 2, l3: 8, sec2Start: 0.12, sec2Ang: 45, sec2Up: 0.25, sec2Trop: 0.03, sec2Len: 0.42, limbTrop: 0.035 };
const SP = [
  // oak: a broad dome on a short stout bole, crooked spreading limbs, leaves crowded at the shoot tips
  { ...BROAD, name: 'oak_large', seed: 11, H: 17, leaf: 'oak', bark: 'oak', trunkR: 0.032, leader: 0.62, cb: 0.24, ce: 0.58, limbs: 6, limbAng: [62, 38], limbLen: [1.05, 0.7], crownR: 0.4, sec2: 8, frond: 1.75, maxF: 4200, gnarl1: 0.13 },
  { ...BROAD, name: 'oak_young', seed: 12, H: 11, leaf: 'oak', bark: 'oak', trunkR: 0.026, leader: 0.75, cb: 0.24, ce: 0.68, limbs: 6, limbAng: [60, 32], limbLen: [1.05, 0.7], crownR: 0.4, sec2: 7, frond: 1.35, maxF: 4400 },
  // beech: smooth grey bole, a tall dense oval crown, level layered sprays
  { ...BROAD, name: 'beech', seed: 21, H: 19, leaf: 'beech', bark: 'beech', trunkR: 0.025, leader: 0.8, cb: 0.2, ce: 0.72, limbs: 8, limbAng: [62, 34], limbLen: [1.05, 0.7], crownR: 0.42, sec2: 9, frond: 1.7, maxF: 5400, frondUp: 0.1, sec2Up: 0.05, droop2: 0.28, flare: 1.1 },
  // ash: an open, airy, upright crown of long compound leaves
  { ...BROAD, name: 'ash', seed: 31, H: 18, leaf: 'ash', bark: 'beech', trunkR: 0.024, leader: 0.78, cb: 0.25, ce: 0.72, limbs: 7, limbAng: [56, 30], limbLen: [1.0, 0.7], crownR: 0.4, sec2: 8, frond: 1.8, maxF: 4800, coreThin: 0.7, lump: 0.22, frondUp: 0.45 },
  // lime / linden: a tall, full, egg-shaped crown, heart-shaped leaves
  { ...BROAD, name: 'lime', seed: 41, H: 20, leaf: 'lime', bark: 'oak', trunkR: 0.024, leader: 0.84, cb: 0.18, ce: 0.76, limbs: 9, limbAng: [60, 32], limbLen: [1.0, 0.65], crownR: 0.38, sec2: 8, frond: 1.75, maxF: 5400, gnarl1: 0.07 },
  // plane / poplar: a pale patchy bole, tall and narrow, crown high
  { ...BROAD, name: 'plane', seed: 51, H: 22, leaf: 'lime', bark: 'plane', trunkR: 0.023, leader: 0.85, cb: 0.26, ce: 0.78, limbs: 8, limbAng: [48, 26], limbLen: [1.0, 0.65], crownR: 0.35, sec2: 8, frond: 1.75, maxF: 5000, frondUp: 0.5, sec2Up: 0.5 },
];
const FIR = [
  { form: 'spruce', kind: 'fir', name: 'spruce_large', seed: 61, H: 24, leaf: 'spruce', bark: 'pine', trunkR: 0.017, flare: 0.8, barkV: 1.2, cb: 0.06, crownR: 0.21, cone: 0.95, whorl: 5, whorlStep: 0.036, brAng: [108, 62], droop: 0.07, tipUp: 0.14, frond: 2.8, frondStep: 0.22, curtain: 0.6,
    lump: 0.08, core: 0.3, coreThin: 0.3, droop2: 0.18, cup: 0.08, nCrown: 0.6, nClump: 0.2, midShare: 0.6, midK: 1.32, midLvl: 0, farN: 48, farK: 2.1, maxF: 4000 },
  { form: 'spruce', kind: 'fir', name: 'spruce_young', seed: 62, H: 13, leaf: 'spruce', bark: 'pine', trunkR: 0.018, flare: 0.6, barkV: 1.2, cb: 0.04, crownR: 0.25, cone: 0.9, whorl: 5, whorlStep: 0.05, brAng: [100, 55], droop: 0.04, tipUp: 0.12, frond: 1.9, frondStep: 0.26, curtain: 0.35,
    lump: 0.08, core: 0.3, coreThin: 0.3, droop2: 0.15, cup: 0.08, nCrown: 0.6, nClump: 0.2, midShare: 0.6, midK: 1.32, midLvl: 0, farN: 48, farK: 2.1, maxF: 3200 },
  { form: 'spruce', kind: 'fir', name: 'fir', seed: 63, H: 20, leaf: 'spruce', bark: 'beech', trunkR: 0.018, flare: 0.7, barkV: 1.2, cb: 0.1, crownR: 0.2, cone: 1.1, whorl: 5, whorlStep: 0.04, brAng: [95, 60], droop: 0.02, tipUp: 0.1, frond: 2.5, frondStep: 0.22, curtain: 0.3,
    lump: 0.06, core: 0.3, coreThin: 0.3, droop2: 0.1, cup: 0.06, nCrown: 0.6, nClump: 0.2, midShare: 0.6, midK: 1.32, midLvl: 0, farN: 48, farK: 2.1, maxF: 3600 },
  // Scots pine: a tall bare bole, a high irregular crown of tufts
  { form: 'pine', kind: 'fir', name: 'scots_pine', seed: 71, H: 21, leaf: 'pine', bark: 'pine', trunkR: 0.02, flare: 0.5, barkV: 1.0, gnarl0: 0.03, gnarl1: 0.12, leader: 0.95, cb: 0.45, crownR: 0.28, limbs: 14, limbAng: [80, 42], tuft: 26, frond: 1.8,
    lump: 0.2, core: 0.35, coreThin: 0.4, droop2: 0.08, cup: 0.1, nCrown: 0.45, nClump: 0.35, midShare: 0.45, midK: 1.3, midLvl: 1, farN: 48, farK: 2.1, maxF: 3000 },
];
let SPECS = [...SP, ...FIR];
if (ONLY.length) SPECS = SPECS.filter(s => ONLY.includes(s.name));

// ---------------------------------------------------------------- bake and write
const out = [];
SPECS.forEach((s, k) => {
  const r = makeTree(s); out.push(r);
  if (r.nv >= 65536) throw new Error(`${r.name}: ${r.nv} vertices, over the uint16 limit`);
  const el = (Date.now() - t0) / 1000;
  console.log(`[${k + 1}/${SPECS.length}] ${r.name.padEnd(13)} verts ${r.nv} tris ${r.tris} (leaves ${r.leafTris}, fronds ${r.fronds}) mid ${r.midTris} far ${r.farTris} aspect ${r.aspect.toFixed(2)}  ${el.toFixed(1)}s, eta ${(el / (k + 1) * (SPECS.length - k - 1)).toFixed(1)}s`);
});
const parts = [], head = []; let off = 0;
const put = (e, key, arr) => { const b = Buffer.from(arr.buffer, arr.byteOffset, arr.byteLength), pad = (4 - b.length % 4) % 4; e[key] = [off, arr.length]; parts.push(b); if (pad) parts.push(Buffer.alloc(pad)); off += b.length + pad; };
for (const r of out) {
  const e = { name: r.name, kind: r.kind, nv: r.nv, aspect: r.aspect };
  put(e, 'p', Float32Array.from(r.p));
  put(e, 'n', Int8Array.from(r.n, x => Math.max(-127, Math.min(127, Math.round(x * 127)))));
  put(e, 'u', Uint16Array.from(r.u, x => Math.max(0, Math.min(65535, Math.round(x * 65535)))));
  put(e, 'c', Uint8Array.from(r.c, x => Math.max(0, Math.min(255, Math.round(x * 255)))));
  put(e, 'w', Uint8Array.from(r.w, x => Math.max(0, Math.min(255, Math.round(x / 1.5 * 255)))));
  for (const k of ['i', 'mid', 'far']) put(e, k, Uint16Array.from(r[k]));
  head.push(e);
}
let hj = Buffer.from(JSON.stringify(head)); const hp = (4 - (hj.length + 4) % 4) % 4; hj = Buffer.concat([hj, Buffer.alloc(hp, 32)]);
const hl = Buffer.alloc(4); hl.writeUInt32LE(hj.length);
const raw = Buffer.concat([hl, hj, ...parts]), gz = zlib.gzipSync(raw, { level: 9 });
if (!ONLY.length) { fs.writeFileSync(`out/eztrees${TAG}.bin`, gz); }
fs.mkdirSync(`out/prev${TAG}`, { recursive: true });
for (const r of out) fs.writeFileSync(`out/prev${TAG}/${r.name}.json`, JSON.stringify({ name: r.name, kind: r.kind, p: r.p.map(x => +x.toFixed(5)), n: r.n.map(x => +x.toFixed(3)), u: r.u.map(x => +x.toFixed(5)), c: r.c.map(x => +x.toFixed(3)), i: r.i, mid: r.mid, far: r.far }));
console.log(`bin ${(raw.length / 1024) | 0} KB raw, ${(gz.length / 1024) | 0} KB gz${ONLY.length ? ' (not written: partial run)' : ''}  ${((Date.now() - t0) / 1000).toFixed(1)}s`);
