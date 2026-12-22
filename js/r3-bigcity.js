// The buildings of the two big night cities (js/trackcity.js lays the streets and the plots, this puts up what stands on
// them): 'boulevard', a dry desert strip of huge hotels on wide podiums, car parks, malls and motels under big lit signs,
// and 'bay', a humid downtown of office towers, hotels and flats close together with planting on their podiums.
//
// Drawn as js/r3-city.js draws its town (read its notes first): every wall is a quad, a texture-array layer is one bay by
// one floor (tools/bigcity_cells.py) and each bay and floor picks its own, with a room worked out behind clear glass. What
// is new here:
//   shapes   any plan (slab, bent slab, three wings, rounded box) drawn up as a prism; a building is a podium, one or more
//            prisms, a crown and what stands on the roofs, all from the plot's seed, never like its neighbour
//   rooms    whole lit office floors with their ceiling lights, hotel rooms, shops and lobbies, car park decks
//   glass    coated: mirrors by its own tint, each pane a little out of true, and what stands across the street stands in it
//   night    light thrown up the fronts from their foot (cC: colour and strength), lines of light, the street's glow
//   signs    one more material and one more atlas (tools/bigcity_signs.py): letters, screens, planting cut-outs. The street
//            pieces' lamps and screens (js/r3-kit.js, part 'ad') use the same one: F1.BigCity.signMat()
// How much is geometry is settled by the plot's distance from the circuit and never changes while driving, so nothing pops:
// level 0 columns, fins, ledges, soffits, roof plant; 1 the same without the small parts; 2 plain prisms with the same cells.
//   F1.BigCity.buildG({ tr, list, root, gfx, kind })   a generator; list as E:/f1/env/look/gen/CONTRACT.md says
//   F1.BigCity.load(gfx), .usable(), .signMat(gfx)
(function (G) {
  'use strict';
  const F1 = G.F1, THREE = G.THREE;
  if (!F1 || !THREE) return;
  const C = {}, U = F1.U;
  // layers: tools/bigcity_cells.py (LAY)
  const L = { G0: [0, 4], G1: [4, 3], G2: [7, 3], G3: [10, 3], P: [13, 4], H: [17, 4], K: [21, 3], F: [24, 3], B0: [27, 1], B1: [28, 1], B2: [29, 1], B3: [30, 1], L: [31, 3], S: [34, 8], C: [42, 3], D: [45, 1], V: [46, 1], R: 47, T0: 51, roof: 52, leaf: 53, soffit: 54, stone: 55, dirt: 56, site: [57, 1] };
  C.L = L;

  // ---------- textures ----------
  const one = () => { const t = new THREE.DataArrayTexture(new Uint8Array([150, 150, 150, 255]), 1, 1, 1); t.needsUpdate = true; return t; };
  const V3 = (r, g, b) => new THREE.Vector3(r, g, b);
  // what coated glass mirrors, head on: clear, silver blue, green, bronze, smoke, gold, deep blue, pale
  const TINT = [V3(0.07, 0.075, 0.08), V3(0.17, 0.2, 0.235), V3(0.1, 0.155, 0.14), V3(0.19, 0.145, 0.1), V3(0.095, 0.1, 0.11), V3(0.33, 0.245, 0.125), V3(0.075, 0.125, 0.21), V3(0.14, 0.155, 0.165)];
  const ACC = ['#7d8488', '#a99c88', '#2f3a40', '#8a6f4e', '#c4c2bb', '#5d3a34', '#3b4f4a', '#96793f'].map(h => { const c = new THREE.Color(h); return V3(c.r, c.g, c.b); });
  const CU = C.U = { cyC: { value: null }, cyD: { value: null }, cyL: { value: null }, cyEnv: { value: null }, cyCube: { value: V3(1 / 768, 1 / 512, 7) }, bcTint: { value: TINT }, bcAcc: { value: ACC }, bcG: { value: 0 }, bcGlow: { value: V3(0.2, 0.15, 0.1) }, bcT: { value: 0 } };
  let lev = null, loadP = null;
  const level = gfx => { gfx = gfx || {}; return gfx.lite || gfx.potato || gfx.rock ? 'l' : gfx.ssao ? 'f' : 'm'; };
  C.load = gfx => { const lv = level(gfx); if (lev === lv) return loadP; lev = lv; return (loadP = (async () => {
    if (lv === 'l') { CU.cyL.value = one(); CU.cyL.value = await F1.R3T.array('bigcity_l'); return; }
    if (!CU.cyC.value) { CU.cyC.value = one(); CU.cyD.value = one(); }
    const [c, d] = await Promise.all([F1.R3T.array('bigcity_c', lv === 'm' ? 1 : 0), F1.R3T.array('bigcity_d')]);
    if (lev !== lv) return; CU.cyC.value = c; CU.cyD.value = d;
  })().catch(e => console.warn('Slipstream: big city cells', e))); };
  C.usable = () => !!(F1.R3T && F1.R3T.array && F1.R3T.compressed() && F1.AssetsK && F1.AssetsK.bigcity_l);
  C.setNight = () => {}; // (the material reads the hour from the shared uniforms)

  // ---------- the material ----------
  const SLAB = 0.24, SL = '0.24';
  const VERT = 'attribute vec2 cUv; attribute vec4 cT, cA, cB, cC; varying vec2 vCu; varying vec4 vCt, vCc; flat varying vec4 vCa, vCb; flat varying vec3 vCn;\n';
  const VSET = '\n  vCu = cUv; vCt = cT; vCa = cA; vCb = cB; vCc = cC; vCn = normalize(normal);';
  const COMMON = `varying vec2 vCu; varying vec4 vCt, vCc; flat varying vec4 vCa, vCb; flat varying vec3 vCn;
uniform vec3 bcAcc[8], bcTint[8]; uniform vec3 bcGlow; uniform float bcG;
float cyH(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
// cyEm in the scene's own light (a lamp by day is nothing beside the sun), bcEp in the picture's
vec3 cyEm = vec3(0.0), bcEp = vec3(0.0); float cyAO = 1.0, cyGl = 0.0, cyFront = 1.0, cyY = 0.0, cyDp = 0.0, cyFh = 3.0, cyIn = 0.0, cyCov = 0.0;
float bcFan(float u, float k) { float b = 0.5 + 0.5 * cos(u * 0.9); return mix(1.0, 0.5 + 1.1 * b * b, smoothstep(0.25, 0.85, k)); }
// no two rooms are lit alike: by the lamp in it (some white, a few deep amber), and here and there a whole floor is dark
vec3 bcVar(vec2 id, float ty) {
  if (ty > 1.5 && ty < 3.5 || ty > 4.5) return vec3(1.0);
  if (cyH(vec2(id.y * 1.7 + 0.9, vCa.z * 0.31 + 2.3)) < (ty < 0.5 ? 0.05 : 0.1)) return vec3(0.04);
  float h = cyH(id * 1.13 + vec2(5.3, 9.1) + vCa.z), g = fract(h * 37.0); if (ty < 0.5) return vec3(0.82 + 0.36 * g);
  return (0.5 + 1.1 * g * g) * (h < 0.16 ? vec3(0.92, 1.1, 1.4) : h > 0.88 ? vec3(1.15, 0.82, 0.55) : vec3(1.0));
}
// a car park's blades and sheets of mesh fill its openings and end at the floors' edges: over the parapet every bay is the plain one
float bcDeck(float lay, float y) { return vCa.x == 42.0 && abs(y - 0.6117) > 0.2617 ? 42.0 : lay; }
float bcShare() { float l = floor(vCb.w / 64.0); return l < 0.5 ? 0.12 : l < 1.5 ? 0.3 : l < 2.5 ? 0.52 : 0.85; }
`;
  // The room behind clear glass, by interior mapping: v the view ray in the wall's frame (right, up, in). ty: 0 an office
  // floor (three bays, whole floors on or off), 1 a hotel room, 2 a shop or a lobby, 3 a car park's deck, 4 a flat.
  const ROOM = `vec3 bcRoom(vec2 p, vec3 v, float W, float H, float ty, float clear, float dist, inout vec3 c) {
  float k = ty < 0.5 || ty > 2.5 && ty < 3.5 ? 3.0 : ty > 1.5 && ty < 2.5 ? 2.0 : 1.0, D = ty < 0.5 ? 8.0 : ty > 2.5 && ty < 3.5 ? 16.0 : ty > 1.5 && ty < 2.5 ? 9.0 : 5.0, sh = bcShare();
  vec2 q = vec2(p.x / k, p.y), id = floor(q), f = q - id; id += vCa.z * vec2(3.1, 1.7); W *= k;
  vec3 d = vec3(v.x / W, v.y / H, max(v.z, 0.02) / D); d += vec3(1e-4) * (step(0.0, d) * 2.0 - 1.0); vec3 o = vec3(f, 0.0), tv = (step(0.0, d) - o) / d;
  float t = min(tv.x, min(tv.y, tv.z)), r1 = cyH(id), r2 = cyH(id + 7.3), r3 = cyH(id + 13.1), rf = cyH(vec2(id.y * 1.3 + 3.7, 5.1)), fine = smoothstep(420.0, 160.0, dist);
  vec3 h = o + d * t, rc, li, e; bool back = t == tv.z, up = t == tv.y && d.y > 0.0, dn = t == tv.y && d.y < 0.0;
  if (ty < 0.5) {
    float on = step(r3, sh * (0.25 + 1.5 * rf));
    vec2 g = fract(vec2(h.x * W / 2.4, h.z * D / 2.0)); float pan = up ? mix(0.12, step(abs(g.x - 0.5), 0.27) * step(abs(g.y - 0.5), 0.16), fine) : 0.0;
    rc = up ? vec3(0.72) : dn ? vec3(0.2, 0.21, 0.23) : mix(vec3(0.55, 0.54, 0.5), vec3(0.36, 0.42, 0.47), r1);
    if (back) rc *= 1.0 - 0.55 * step(h.y, 0.34) * step(0.35, fract(h.x * W / 1.7 + r2)) - 0.3 * step(0.8, fract(h.x * 3.0 + r1));
    li = mix(vec3(1.0, 0.9, 0.74), vec3(0.88, 0.96, 1.0), step(0.3, r2)); e = (rc * (0.42 - 0.16 * h.z) + pan * 1.9) * li * on;
  } else if (ty > 1.5 && ty < 2.5) {
    vec2 g = fract(vec2(h.x * W, h.z * D) / 1.6) - 0.5; float dl = up ? mix(0.05, step(dot(g, g), 0.012), fine) : 0.0;
    rc = up ? vec3(0.66, 0.62, 0.55) : dn ? mix(vec3(0.4, 0.34, 0.27), vec3(0.5), r2) : mix(vec3(0.62, 0.5, 0.36), vec3(0.6, 0.6, 0.58), r1);
    float wl = up || dn ? 1.0 : 0.3 + 0.95 * exp(-3.2 * (1.0 - h.y));
    if (!up && !dn) { vec2 s = vec2(back ? h.x * W : h.z * D, h.y * H) / vec2(0.55, 0.62), si = floor(s), sf = fract(s) - 0.5; float g0 = cyH(si + id), g1 = cyH(si.yx + id + 4.0), sv = step(0.6, r1) * step(h.y, 0.4 + 0.25 * r2) * fine; vec3 gd = mix(vec3(0.5 + 0.6 * g0), clamp(abs(fract(r2 * 3.0 + 0.3 * g1 + vec3(0.0, 0.67, 0.33)) * 6.0 - 3.0) - 1.0, 0.0, 1.0), 0.32) * (0.12 + 0.7 * g0); if (r1 < 0.35) { vec2 a = abs(vec2(fract(h.x * W / 2.7 + r2) - 0.5, h.y * H - 1.9)); rc *= 1.0 - (back ? 1.0 : 0.0) * fine * step(max(a.x * 2.7, a.y), 0.7 + 0.3 * r2) * vec3(0.25 + 0.4 * r3, 0.4, 0.62 - 0.4 * r3); } rc = mix(rc, gd * step(abs(sf.x), 0.3 + 0.2 * g1) * step(sf.y, 0.3 * g1) + step(0.42, sf.y) * vec3(0.5, 0.42, 0.3) + 0.04, sv); }
    { float tp = 0.32 / d.z; vec2 pp = vec2((f.x + d.x * tp) * W / 1.1, (f.y + d.y * tp) * H); float pr = cyH(vec2(floor(pp.x), id.x + id.y * 7.0)), px = (fract(pp.x) - 0.3 - 0.4 * pr) * 1.1, w1 = pp.y > 1.42 ? 0.1 : pp.y > 0.85 ? 0.21 : 0.15; if (tp < t && pr > 0.72 && pp.y > 0.0 && pp.y < 1.68 && abs(px) < w1 && dist < 160.0) { rc = mix(vec3(0.05, 0.05, 0.07), vec3(0.3, 0.16, 0.12), step(1.42, pp.y)); wl = 1.0; dl = 0.0; } }
    rc *= 1.0 - 0.6 * step(h.z, 0.995) * step(0.3, h.z) * step(h.z, 0.7) * step(h.y, 0.19) * step(0.4, r2);
    li = mix(vec3(1.0, 0.78, 0.5), vec3(1.0, 0.93, 0.84), r2); e = (rc * wl * (0.8 + 0.5 * r3) * (1.0 - 0.3 * h.z) + dl * 3.0) * li;
  } else if (ty > 2.5 && ty < 3.5) {
    float tb = up ? mix(0.05, step(abs(fract(h.z * 3.0) - 0.5), 0.035) * step(fract(h.x * W / 3.0), 0.5), fine) : 0.0;
    rc = up ? vec3(0.4) : dn ? vec3(0.24) : vec3(0.42, 0.41, 0.39); float tc = 0.1 / d.z; vec2 cp = vec2((f.x + d.x * tc) * W / 2.6, (f.y + d.y * tc) * H), cf = vec2(fract(cp.x) - 0.5, cp.y); float cr = cyH(vec2(floor(cp.x), id.y) + id.x);
    if (tc < t && cr > 0.25 && cp.y > 0.0 && (abs(cf.x) < 0.36 && cp.y < 0.95 || abs(cf.x) < 0.3 && cp.y < 1.5)) { rc = cp.y > 0.95 ? vec3(0.03) : mix(vec3(0.05), vec3(0.5, 0.52, 0.55), fract(cr * 17.0)); if (fract(cr * 7.0) > 0.8) rc = vec3(0.3, 0.05, 0.04); tb = 0.0; }
    e = (rc * (0.1 + 0.3 * exp(-22.0 * pow(abs(fract(h.z * 3.0) - 0.5), 2.0)) + (back ? 0.05 : 0.0)) * (0.7 + 0.6 * cyH(vec2(id.y, 3.0))) + tb * 2.0) * mix(vec3(0.9, 1.0, 0.95), vec3(1.0, 0.86, 0.66), step(0.5, fract(vCa.z * 0.37))); c = mix(c, rc * 0.16 * (1.0 - 0.7 * h.z), clear); return e;
  } else {
    rc = up ? vec3(0.7) : dn ? vec3(0.22, 0.17, 0.13) : mix(vec3(0.62, 0.54, 0.44), vec3(0.42, 0.44, 0.47), r1);
    if (back) rc *= 1.0 - 0.5 * step(h.y, 0.42) * step(abs(h.x - 0.35 - 0.3 * r2), 0.24); vec2 lq = abs(h.xy - vec2(0.2 + 0.6 * r1, 0.4)) * vec2(W, H); float lamp = back ? smoothstep(0.05, 0.0, max(lq.x - 0.2, lq.y - 0.15)) * fine : 0.0;
    li = mix(vec3(1.0, 0.66, 0.36), vec3(1.0, 0.85, 0.64), r2); if (r2 > 0.93) li = vec3(0.45, 0.6, 1.0); if (ty > 3.5 && r2 < 0.3) li = vec3(0.92, 0.97, 1.0);
    e = (rc * (0.3 + 0.35 * r1) + lamp * 2.0) * li * step(r3, sh);
  }
  c = mix(c, rc * 0.07 * (1.0 - 0.5 * h.z), clear); return e;
}
`;
  const FRAG = `precision highp sampler2DArray;
uniform sampler2DArray cyC, cyD;
` + COMMON + `vec3 cyN = vec3(0.0, 0.0, 1.0), bcF0 = vec3(0.04); float cyR = 0.82, cyOpen = 1.0;
` + ROOM + `
struct CyS { vec3 c; vec2 n; float ao, m, gl; };
CyS cyCell(vec2 p, vec2 dx, vec2 dy, vec3 wall, vec3 acc) {
  CyS s; vec2 id = floor(p), f = p - id; float h = cyH(id + vCa.z * vec2(1.37, 2.11)), lay = bcDeck(vCa.x + min(floor(h * vCa.y), vCa.y - 1.0), f.y);
  vec4 c = textureGrad(cyC, vec3(f, lay), dx, dy), d = textureGrad(cyD, vec3(f, lay), dx, dy);
  s.c = c.rgb * mix(vec3(1.0), wall * 1.25, c.a) * mix(vec3(1.0), acc * 1.3, smoothstep(0.62, 0.95, d.a)); s.m = d.a; s.n = d.xy * 2.0 - 1.0; s.ao = d.b; s.gl = 1.0 - smoothstep(0.3, 0.42, d.a);
  // (no two panes hang quite alike: each mirrors its own piece of the sky)
  s.c *= 1.0 - 0.62 * s.gl;
  vec2 pi = floor(vec2(p.x * 2.0, p.y)) + vCa.z; s.n += s.gl * (vec2(cyH(pi), cyH(pi + 3.7)) - 0.5) * 0.022;
  return s;
}
void cyMain(vec3 wp, inout vec3 col, float nk) {
  float kind = mod(vCa.w, 8.0), bal = floor(vCa.w / 8.0), lay = vCa.x, ty = mod(vCb.w, 8.0); vec3 N = vCn, T = abs(N.y) > 0.95 ? vec3(1.0, 0.0, 0.0) : normalize(vec3(N.z, 0.0, -N.x)), B = cross(N, T), vd = wp - cameraPosition; float dist = length(vd); vd /= dist;
  vec3 wall = vCt.rgb * vCt.rgb, acc = bcAcc[int(mod(vCa.z, 8.0))], dirt = vec3(1.0); vec2 dx = dFdx(vCu), dy = dFdy(vCu), n = vec2(0.0);
  float W = vCb.x * 0.05, H = vCb.y * 0.025, D = vCb.z * 0.02; cyOpen = cyAO = vCt.a; cyFh = H; cyDp = D; bcF0 = bcTint[int(mod(floor(vCb.w / 8.0), 8.0))];
  if (abs(N.y) < 0.5) dirt = mix(vec3(0.82, 0.8, 0.77), vec3(1.03), smoothstep(0.1, 0.7, texture(cyC, vec3(dot(wp, T) * 0.072 + vCa.z * 0.37, wp.y * 0.05, 56.0)).r));
  if (kind < 0.5) {
    CyS s = cyCell(vCu, dx, dy, wall * dirt, acc); col = s.c; n = s.n; cyGl = s.gl; cyAO *= s.ao; cyFront = 0.0; cyY = fract(vCu.y) * H;
    float clear = 1.0 - smoothstep(0.06, 0.2, s.m); if (clear > 0.01) { cyEm = bcRoom(vCu, vec3(dot(vd, T), vd.y, -dot(vd, N)), W, H, ty, clear, dist, col) * clear; cyIn = clear; }
    if (ty > 2.5 && ty < 3.5) cyGl = 0.0;
    // (a drawn curtain or a blind with the lamp on behind it)
    else { vec2 id = floor(vec2(vCu.x / (ty < 0.5 ? 3.0 : 1.0), vCu.y)) + vCa.z * vec2(3.1, 1.7); float rf = cyH(vec2(id.y * 1.3 + 3.7, 5.1)); cyEm += col * s.gl * (1.0 - clear) * step(cyH(id + 13.1), bcShare() * (ty < 0.5 ? 0.25 + 1.5 * rf : 1.0)) * step(0.025, col.r) * (0.6 + 0.8 * fract(vCu.y)) * (0.75 + 0.5 * cyH(floor(vCu) + 3.3)) * (ty < 0.5 ? vec3(1.15, 1.2, 1.18) : vec3(2.2, 1.4, 0.75)); }
    cyEm *= bcVar(floor(vCu), ty);
  } else if (kind < 1.5) {
    // a deep balcony's front: the slab's edge, the rail, and past them the wall behind, followed back along the ray
    float n0 = floor(vCu.y + ${SL} / H), y = (vCu.y - n0) * H;
    if (y < 0.0) col = wall * dirt * (1.0 - 0.35 * smoothstep(0.75, 1.0, -y / ${SL}));
    else {
      vec2 q = vec2(vCu.x * W / 2.4, y), qx = vec2(dx.x * W / 2.4, dx.y * H), qy = vec2(dy.x * W / 2.4, dy.y * H);
      vec4 c = textureGrad(cyC, vec3(q, 47.0 + bal), qx, qy), d = textureGrad(cyD, vec3(q, 47.0 + bal), qx, qy);
      vec3 rc = bal == 2.0 ? c.rgb * wall * 1.25 * dirt : c.rgb, bc = wall * 0.3; float cv = c.a * step(y, 1.0), rg = (bal == 0.0 || bal == 3.0) && y < 1.0 ? 1.0 - smoothstep(0.3, 0.42, d.a) : 0.0; n = d.xy * 2.0 - 1.0; cyGl = rg;
      if (cv < 0.995) {
        float vn = max(-dot(vd, N), 0.03), t = D / vn, ut = dot(vd, T) / W, Hc = H - ${SL}, ba; vec2 bn = vec2(0.0);
        float td = ((ut > 0.0 ? ceil(vCu.x * 0.5) : floor(vCu.x * 0.5)) * 2.0 - vCu.x) / (abs(ut) < 1e-4 ? 1e-4 : ut); bool dv = td < t; t = min(t, td); float y2 = y + vd.y * t, on = step(cyH(floor(vec2(vCu.x, n0)) + vCa.z + 2.2), 0.3) * step(ty, 1.5);
        if (y2 > Hc) { bc = vec3(0.6, 0.59, 0.56); ba = 0.42; }
        else if (y2 < 0.0) { bc = vec3(0.32, 0.3, 0.27); ba = 0.5; }
        else if (dv) { bc = wall * 0.9; ba = 0.45; }
        else {
          vec2 p2 = vec2(vCu.x + dot(vd, T) * t / W, n0 + y2 / H); CyS s = cyCell(p2, dx, dy, wall * dirt, acc); bc = s.c; bn = s.n; float cl = 1.0 - smoothstep(0.06, 0.2, s.m), hh = Hc - y2;
          if (cl > 0.01) cyEm = bcRoom(p2, vec3(dot(vd, T), vd.y, vn), W, H, ty, cl, dist, bc) * cl * (1.0 - cv);
          cyEm += s.c * s.gl * (1.0 - cl) * (1.0 - cv) * step(cyH(floor(p2) + vCa.z * vec2(3.1, 1.7) + 13.1), bcShare()) * step(0.025, s.c.r) * vec3(2.4, 1.6, 0.9); cyEm *= bcVar(floor(p2), ty);
          ba = s.ao * mix(0.25, 0.92, hh / sqrt(hh * hh + D * D)); cyGl = max(rg, s.gl * (1.0 - cv) * 0.6);
        }
        cyEm += bc * on * (1.0 - cv) * vec3(0.5, 0.36, 0.22);
        cyY = clamp(y2, 0.0, Hc); cyFront = cv; cyIn = dv ? 0.8 * (1.0 - cv) : cyIn; cyAO *= mix(ba, 1.0, cv); n = mix(bn, n, cv); if (rg > 0.0) bc *= vec3(0.74, 0.82, 0.83);
      }
      col = mix(bc, rc, cv);
    }
  } else if (kind < 2.5) {
    vec4 c = textureGrad(cyC, vec3(vCu, lay), dx, dy), d = textureGrad(cyD, vec3(vCu, lay), dx, dy);
    col = c.rgb * (lay == 52.0 ? wall * 3.0 : mix(vec3(1.0), wall * 1.25, c.a)) * mix(dirt, vec3(1.0), step(51.5, lay) * step(lay, 53.5)); n = d.xy * 2.0 - 1.0; cyAO *= d.b; cyR = lay == 55.0 ? 0.5 : 0.85;
    if (lay == 54.0) bcEp += vec3(1.0, 0.86, 0.66) * mix(0.09, 1.0, smoothstep(0.86, 0.96, c.b) * smoothstep(0.5, 0.0, max(length(dx), length(dy)) * 8.0) + 0.0) * mix(0.1, 1.0, nk);
  } else if (kind < 3.5) {
    vec4 c = texture(cyC, vec3(vCu.x * W / 2.4, max(vCu.y, 0.0), 47.0 + bal)); if (c.a < 0.5 && bal == 1.0) col = wall * 0.4; else col = mix(wall * 0.45, bal == 2.0 ? c.rgb * wall * 1.25 : c.rgb, c.a); cyR = 0.5;
  } else { col = vec3(0.3); bcEp += wall * mix(0.35, 1.7, nk); cyR = 0.4; }
  // (light thrown up a front from its foot, and the street's own glow on whatever stands low over it)
  if (kind < 3.5) bcEp += (col + bcF0 * cyGl * 0.13) * nk * (vCc.rgb * vCc.rgb * vCc.a * 2.4 * bcFan(dot(wp, T), vCc.a) + bcGlow * exp(-max(wp.y - bcG, 0.0) / 16.0) * (1.0 - 0.4 * N.y)) * (1.0 - 0.75 * cyIn * step(kind, 0.5) * (1.0 - 0.6 * cyGl)) * mix(1.0, cyAO, 0.6);
  cyR = mix(cyR, 0.07, cyGl); cyN = normalize(N + (T * n.x + B * n.y) * (1.0 - smoothstep(60.0, 260.0, dist) * 0.6));
}
// what a pane mirrors low down: the fronts across the street, each its own height, their windows lit at night
vec4 bcOpp(vec3 wp, vec3 R) {
  vec3 N = vCn, T = normalize(vec3(N.z, 0.0, -N.x)); float t = 38.0 / max(dot(R, N), 0.12), u = dot(wp, T) + dot(R, T) * t, y = wp.y - bcG + R.y * t, bi = floor(u / 34.0), r = cyH(vec2(bi, vCa.z)), hB = 14.0 + 95.0 * r * r, in1 = smoothstep(1.5, -1.5, y - hB) * step(0.06, abs(fract(u / 34.0) - 0.5) * 2.0);
  vec2 g = vec2(u / 3.4, y / 3.6), gf = fract(g); float w = step(0.18, gf.x) * step(0.3, gf.y), l = step(0.66, cyH(floor(g) + bi)) * w; vec2 fw = fwidth(g); float av = smoothstep(0.35, 1.0, max(fw.x, fw.y)); l = mix(l, 0.2, av); w = mix(w, 0.57, av);
  return vec4(mix(vec3(1.0, 0.72, 0.42), vec3(0.85, 0.94, 1.0), step(0.45, r)) * l * (0.6 + 0.8 * r) + step(y, 6.0) * vec3(0.5, 0.4, 0.28) * step(0.0, y), in1 * mix(0.75, 0.9, w));
}
SUN
`;
  // the sun at this point: under the slab above, over the rail in front
  const SUNF = `float cySun(vec3 Lw) {
  if (mod(vCa.w, 8.0) > 1.5 || cyDp < 0.05) return 1.0 - cyIn;
  float ln = max(dot(Lw, vCn), 1e-3), k = cyDp * Lw.y / ln, pw = 0.04 + 0.012 * cyDp / ln, s = smoothstep(-pw, pw, cyFh - ${SL} - cyY - k), bal = floor(vCa.w / 8.0);
  float cov = mod(vCa.w, 8.0) < 0.5 ? 0.0 : bal < 0.5 ? 0.2 : bal < 1.5 ? 0.3 : bal < 2.5 ? 0.85 : 0.45;
  s *= 1.0 - cov * (1.0 - smoothstep(1.0 - pw, 1.0 + pw, cyY + k));
  return mix(s, 1.0, cyFront) * (1.0 - cyIn);
}
`;
  const VERT_L = `uniform sampler2D cyEnv; uniform vec3 cyCube; varying vec3 vCi, vCh, vCz;
#define ENVMAP_TYPE_CUBE_UV
#define CUBEUV_TEXEL_WIDTH cyCube.x
#define CUBEUV_TEXEL_HEIGHT cyCube.y
#define CUBEUV_MAX_MIP cyCube.z
#include <cube_uv_reflection_fragment>
`;
  const FRAG_L = `precision highp sampler2DArray;
uniform sampler2DArray cyL; varying vec3 vCi, vCh, vCz;
` + COMMON + `vec3 bcRef = vec3(0.0);
void cyMain(vec3 wp, inout vec3 col, float nk) {
  float kind = mod(vCa.w, 8.0), bal = floor(vCa.w / 8.0), ty = mod(vCb.w, 8.0), W = vCb.x * 0.05, H = vCb.y * 0.025, D = vCb.z * 0.02; vec3 wall = vCt.rgb * vCt.rgb, N = vCn, T = abs(N.y) > 0.95 ? vec3(1.0, 0.0, 0.0) : normalize(vec3(N.z, 0.0, -N.x)), vd = normalize(wp - cameraPosition); cyFh = H; cyDp = D; cyAO = vCt.a;
  if (kind > 3.5) { col = vec3(0.3); bcEp = wall * mix(0.35, 1.7, nk); return; }
  bool front = kind > 0.5 && kind < 1.5; vec2 p = vCu; float y = 0.0, y2 = 0.0, Hc = H - ${SL};
  if (front) { float n0 = floor(vCu.y + ${SL} / H); y = (vCu.y - n0) * H; float t = D / max(-dot(vd, N), 0.03); y2 = y + vd.y * t; p = vec2(vCu.x + dot(vd, T) * t / W, n0 + y2 / H); }
  vec2 id = floor(p); float h = cyH(id + vCa.z * vec2(1.37, 2.11)); vec2 dx = dFdx(vCu), dy = dFdy(vCu);
  vec4 c = textureGrad(cyL, vec3(kind > 2.5 ? vec2(vCu.x * W / 2.4, vCu.y) : p, kind < 1.5 ? bcDeck(vCa.x + min(floor(h * vCa.y), vCa.y - 1.0), p.y - id.y) : kind < 2.5 ? vCa.x : 47.0 + bal), dx, dy);
  // (the panes are the one bluish thing in the array)
  float pane = kind < 1.5 ? smoothstep(0.004, 0.02, c.b - c.r) * (1.0 - c.a) : 0.0; c.rgb = mix(c.rgb, dot(c.rgb, vec3(0.34)) * vec3(0.88, 1.0, 1.12), pane); bool soff = kind > 1.5 && vCa.x == 54.0;
  if (soff) bcEp = vec3(1.0, 0.86, 0.66) * mix(0.09, 1.0, smoothstep(0.75, 0.95, c.b)) * mix(0.1, 1.0, nk);
  c.rgb *= vCa.x == 52.0 && kind < 2.5 ? wall * 3.0 : mix(vec3(1.0), wall * 1.25, kind > 2.5 && bal != 2.0 ? 0.0 : c.a);
  if (kind < 0.5) { cyFront = 0.0; cyY = fract(vCu.y) * H; float hh = Hc - cyY; if (D > 0.05) cyAO *= mix(0.25, 0.92, hh / sqrt(hh * hh + D * D)); }
  else if (front) {
    if (y < 0.0) c.rgb = wall * (1.0 - 0.35 * smoothstep(0.75, 1.0, -y / ${SL}));
    else {
      float cv = (bal == 1.0 ? 0.25 : bal == 0.0 ? 0.3 : bal == 2.0 ? step(y, 0.8) : 0.8) * step(y, 1.0), hh = Hc - y2, ba = mix(0.25, 0.92, hh / sqrt(hh * hh + D * D)); cv = max(cv, step(abs(y - 0.97), 0.03));
      if (y2 > Hc) { c.rgb = vec3(0.6, 0.59, 0.56); ba = 0.42; } else if (y2 < 0.0) { c.rgb = vec3(0.32, 0.3, 0.27); ba = 0.5; }
      c.rgb = mix(c.rgb, bal == 2.0 ? wall : bal == 1.0 ? vec3(0.16) : vec3(0.2, 0.25, 0.26), cv); cyY = clamp(y2, 0.0, Hc); cyFront = cv; cyAO *= mix(ba, 1.0, cv); pane *= 1.0 - cv;
    }
  } else if (kind > 2.5) c.rgb = mix(wall * 0.45, c.rgb, c.a);
  col = c.rgb;
  if (kind < 1.5) {
    vec2 r = floor(vec2(p.x / (ty < 0.5 ? 3.0 : 1.0), p.y)) + vCa.z * vec2(3.1, 1.7); float rf = cyH(vec2(r.y * 1.3 + 3.7, 5.1)), r3 = cyH(r + 13.1), on = ty > 1.5 && ty < 3.5 ? 1.0 : step(r3, bcShare() * (ty < 0.5 ? 0.25 + 1.5 * rf : 1.0));
    // (a lit floor seen from below shows its ceiling, bright at the head of the pane, and from above its floor)
    float g = clamp(fract(p.y) + 1.6 * vd.y, 0.0, 1.0);
    cyEm = pane * on * (ty < 0.5 ? mix(vec3(1.0, 0.9, 0.74), vec3(0.88, 0.96, 1.0), step(0.3, fract(r3 * 41.0))) * (0.1 + 0.42 * g * g) : ty < 1.5 ? mix(vec3(0.42, 0.27, 0.15), vec3(0.4, 0.33, 0.24), fract(r3 * 23.0)) * (0.35 + 0.8 * g) * (0.7 + 0.6 * cyH(floor(p * vec2(2.0, 1.0)) + vCa.z)) : ty < 2.5 ? mix(vec3(0.72, 0.5, 0.28), vec3(0.62, 0.58, 0.5), fract(r3 * 7.0)) * (0.3 + 0.75 * g) * (0.75 + 0.5 * cyH(vec2(floor(p.x * 5.0), floor(p.y * 3.0 + 3.0 * vd.y)) + vCa.z)) : ty < 3.5 ? mix(vec3(0.16, 0.18, 0.17), vec3(0.19, 0.16, 0.12), step(0.5, fract(vCa.z * 0.37))) * (0.25 + 0.9 * g * g) : vec3(0.36, 0.28, 0.19) * (0.4 + 0.7 * g)) * 0.72 * bcVar(floor(p), ty);
    if (ty < 2.5 || ty > 3.5) { vec3 R = reflect(vd, N); vec3 F0 = bcTint[int(mod(floor(vCb.w / 8.0), 8.0))]; float f5 = pow(1.0 - clamp(-dot(vd, N), 0.0, 1.0), 5.0), tl = 0.9 + 0.2 * cyH(floor(vec2(p.x * 2.0, p.y))); bcRef = mix(vCh, vCz, smoothstep(0.02, 0.75, R.y)) * mix(0.35, 1.0, smoothstep(-0.1, 0.2, R.y - (1.0 - vCt.a) * 0.9)) * (F0 + (1.0 - F0) * f5) * tl * pane; col *= 1.0 - 0.5 * pane; }
  }
  bcEp += col * nk * (vCc.rgb * vCc.rgb * vCc.a * 1.7 * bcFan(dot(wp, T), vCc.a) + bcGlow * exp(-max(wp.y - bcG, 0.0) / 16.0) * (1.0 - 0.4 * N.y)) * mix(1.0, cyAO, 0.6);
}
SUN
`;
  const EMK = '0.02', NK = '(1.0 - smoothstep(0.03, 0.45, uSelfK))';
  const BNC = '\n  irradiance += vec3(0.0064, 0.0061, 0.0057) * vFloodM * uFloodOn * (1.0 - 0.6 * vCn.y);\n#if NUM_DIR_LIGHTS > 0\n  irradiance += directionalLights[NUM_DIR_LIGHTS - 1].color * vec3(0.15, 0.139, 0.122) * ((1.0 - vCt.a) * (1.0 - uFloodOn) * clamp(1.6 * dot(directionalLights[NUM_DIR_LIGHTS - 1].direction, viewMatrix[1].xyz), 0.0, 1.0));\n#endif';
  const SUNL = 'directLight.color *= mix(r3SunVis, max(r3SunVis, 0.55), uFloodOn)';
  const PCF_L = `#if defined( USE_SHADOWMAP ) && NUM_DIR_LIGHT_SHADOWS > 0
float cyPcf(sampler2D m, vec2 size, float bias, float r, vec4 sc) {
  vec3 c = sc.xyz / sc.w; if (c.x < 0.0 || c.x > 1.0 || c.y < 0.0 || c.y > 1.0 || c.z + bias > 1.0) return 1.0;
  vec2 o = 0.75 / size; float z = c.z + bias;
  return 0.25 * (step(z, unpackRGBAToDepth(textureLod(m, c.xy + o * vec2(-1.0, -0.4), 0.0))) + step(z, unpackRGBAToDepth(textureLod(m, c.xy + o * vec2(0.4, -1.0), 0.0))) + step(z, unpackRGBAToDepth(textureLod(m, c.xy + o * vec2(1.0, 0.4), 0.0))) + step(z, unpackRGBAToDepth(textureLod(m, c.xy + o * vec2(-0.4, 1.0), 0.0))));
}
#endif
`;
  const sunLine = sh => { if (!sh.fragmentShader.includes(SUNL)) console.warn('r3-bigcity: the sun line was not found'); };
  const EMI = '#include <emissivemap_fragment>\n  totalEmissiveRadiance += cyEm * (' + EMK + ' / uSelfK) + bcEp;';
  function patchL(sh) {
    Object.assign(sh.uniforms, CU); sunLine(sh);
    sh.vertexShader = VERT_L + VERT + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>' + VSET + ' vCi = PI * textureCubeUV(cyEnv, vCn, 1.0).rgb; { vec3 hd = normalize(vec3(vCn.x, 0.12, vCn.z)); vCh = textureCubeUV(cyEnv, hd, 0.4).rgb; vCz = textureCubeUV(cyEnv, normalize(vec3(vCn.x * 0.6, 1.0, vCn.z * 0.6)), 0.4).rgb; }');
    sh.fragmentShader = FRAG_L.replace('SUN\n', SUNF) + sh.fragmentShader
      .replace('void main() {', PCF_L + 'void main() {')
      .replace('#include <color_fragment>', '#include <color_fragment>\n  { vec3 cw = diffuseColor.rgb; cyMain(vFogWorld, diffuseColor.rgb, ' + NK + '); diffuseColor.rgb *= cw * (1.0 - 0.22 * uWet); }')
      .replace('#include <emissivemap_fragment>', EMI)
      .replace(SUNL, 'r3SunVis *= cySun(inverseTransformDirection(directLight.direction, viewMatrix));\n    ' + SUNL)
      .replace(/= r3PCSS\( directional/g, '= cyPcf( directional').replace(/= r3Pcf\( directional/g, '= cyPcf( directional')
      .replace('#include <lights_fragment_end>', '  irradiance += vCi;' + BNC + '\n#include <lights_fragment_end>')
      .replace('#include <aomap_fragment>', '  reflectedLight.indirectDiffuse *= cyAO; reflectedLight.directDiffuse += bcRef;\n#include <aomap_fragment>');
    if (!/uniform float uWet\b/.test(sh.fragmentShader)) sh.fragmentShader = 'uniform float uWet;\n' + sh.fragmentShader;
  }
  function patch(sh) {
    Object.assign(sh.uniforms, CU); sunLine(sh);
    sh.vertexShader = VERT + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>' + VSET);
    sh.fragmentShader = FRAG.replace('SUN\n', SUNF) + sh.fragmentShader
      .replace('#include <color_fragment>', '#include <color_fragment>\n  { vec3 cw = diffuseColor.rgb; cyMain(vFogWorld, diffuseColor.rgb, ' + NK + '); diffuseColor.rgb *= cw; }')
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = cyR;')
      .replace('#include <lights_physical_fragment>', '#include <lights_physical_fragment>\n  material.specularColor = mix(material.specularColor, bcF0, cyGl);')
      .replace('#include <lights_fragment_end>', BNC + '\n#include <lights_fragment_end>')
      .replace('#include <normal_fragment_maps>', 'normal = normalize((viewMatrix * vec4(cyN, 0.0)).xyz);')
      .replace('#include <emissivemap_fragment>', EMI)
      .replace(SUNL, 'r3SunVis *= cySun(inverseTransformDirection(directLight.direction, viewMatrix));\n    ' + SUNL)
      .replace('#include <aomap_fragment>', `{ float h2 = cyFh - ${SL} - cyY, sl = cyDp > 0.05 && mod(vCa.w, 8.0) < 0.5 ? mix(0.25, 0.92, h2 / sqrt(h2 * h2 + cyDp * cyDp)) : 1.0;
    vec3 rW = inverseTransformDirection(reflect(-geometryViewDir, normal), viewMatrix); float op = mix(0.55, 1.0, sl);
    if (cyGl > 0.3 && mod(vCa.w, 8.0) < 1.5) { vec4 bo = bcOpp(vFogWorld, rW); op *= 1.0 - bo.a * mix(0.6, 1.0, ${NK}); float fr = pow(1.0 - clamp(dot(geometryViewDir, normal), 0.0, 1.0), 5.0); totalEmissiveRadiance += bo.rgb * bo.a * (bcF0 + (1.0 - bcF0) * fr) * cyGl * ${NK} * 0.9 * uSelfK * sl; }
    reflectedLight.indirectDiffuse *= cyAO * sl; reflectedLight.indirectSpecular *= mix(cyAO * sl, op, cyGl); }\n#include <aomap_fragment>`);
  }
  C.envHook = (r, scene) => { const e = scene.environment, h = e && e.image && e.image.height; if (!h) return; CU.cyEnv.value = e; if (CU.cyCube.h !== h) { const mm = Math.log2(h) - 2; CU.cyCube.h = h; CU.cyCube.value.set(1 / (3 * Math.max(Math.pow(2, mm), 112)), 1 / h, mm); } };
  // ---------- the street's light on the trees ----------
  // The trees along these cities' roads (js/r3-eztree.js) take a little of the lamps' and the signs' light at night: warm on the
  // boulevard, cool on the bay, in pools as the lamps stand, up to the lamps' height and as far from the road as the floodlight
  // map reaches. bcTree is black, and adds nothing, wherever no big city stands in the scene.
  const TREE = { boulevard: [1, 0.6, 0.27], bay: [0.43, 0.53, 0.6] }, treeOn = new THREE.Vector3(); let treeRoot = null;
  CU.bcTree = { value: V3(0, 0, 0) }; C.treeK = 2;
  const TREEF = '#include <emissivemap_fragment>\n  { float tH = max(vFogWorld.y - vFloodG, 0.0), tM = vFloodM > 0.0 ? smoothstep(0.02, 0.6, vFloodM) : 0.0; totalEmissiveRadiance += diffuseColor.rgb * bcTree * (tM * ' + NK + ' * exp(-max(tH - 5.0, 0.0) / 6.0) * (0.55 + 0.45 * sin(vFogWorld.x * 0.19 + 1.3) * sin(vFogWorld.z * 0.19)) * (0.4 + 0.6 * clamp(normal.z, 0.0, 1.0)) * mix(0.35, 1.0, lfAO)); }';
  if (F1.R3EzTree && F1.R3EzTree.material) {
    const mk = F1.R3EzTree.material, done = new Set();
    F1.R3EzTree.material = (kind, std) => {
      const m = mk(kind, std); if (done.has(kind) || /^pre_/.test(kind)) return m; done.add(kind);
      const ex = m.userData.patchExtra;
      m.userData.patchExtra = sh => { ex(sh); sh.uniforms.bcTree = CU.bcTree; sh.fragmentShader = 'uniform vec3 bcTree;\n' + sh.fragmentShader.replace('#include <emissivemap_fragment>', TREEF); };
      m.onBeforeRender = () => { if (treeRoot && treeRoot.parent) CU.bcTree.value.copy(treeOn).multiplyScalar(C.treeK); else CU.bcTree.value.set(0, 0, 0); };
      return m;
    };
  }
  const mats = {};
  C.material = lite => {
    const k = lite ? 'l' : 'f'; if (mats[k]) return mats[k];
    const m = lite ? new THREE.MeshLambertMaterial({ color: '#ffffff' }) : new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.82, metalness: 0 });
    if (!lite) m.userData.wetK = [0.25, 0.2];
    m.userData.patchKey = 'bigcity' + k; m.userData.patchExtra = lite ? patchL : patch;
    return (mats[k] = m);
  };

  // ---------- the signs: letters, screens, lines of bulbs, cut-out planting (tools/bigcity_signs.py) ----------
  // aSg: 0 gives light (also where a mesh has no such attribute: the street kit's 'ad' parts), 1 is only lit
  // (tubes, lines and panes of plain light stand unlit by day, sgL; screens and lettering stay on)
  function signPatch(sh) {
    sh.vertexShader = 'attribute float aSg; varying float vSg;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n  vSg = aSg;');
    sh.fragmentShader = 'varying float vSg;\n' + sh.fragmentShader
      .replace('#include <alphatest_fragment>', '  float sgN = ' + NK + '; diffuseColor.a *= mix(smoothstep(0.4, 0.6, diffuseColor.a), 1.0, sgN);\n#include <alphatest_fragment>')
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n  float sgL = max(step(vMapUv.y, 0.0625), step(0.75, vMapUv.x) * step(0.125, vMapUv.y) * step(vMapUv.y, 0.1875)); totalEmissiveRadiance += diffuseColor.rgb * (1.0 - vSg) * mix(0.55 - 0.42 * sgL, 1.5, sgN); diffuseColor.rgb *= mix(0.5, 0.62, vSg);');
  }
  // (each city its own words on the same sheet: the bay has no casinos. Only the city being driven keeps its sheet on the card)
  const SIGNS = { boulevard: 'bigcity_signs', bay: 'bigcity_signs_bay' }, sMats = {}; let signCity = 'boulevard';
  const signTex = () => F1.R3T.photo(SIGNS[signCity], 1, true);
  function signsOf(city) { if (city === signCity) return; signCity = city; for (const k in sMats) { const t = sMats[k].map; sMats[k].map = signTex(); if (t) t.dispose(); } }
  // (the street pieces are the kit's, js/r3-kit.js, one sheet for both cities: the desert's copy of it has words of its own on
  // the road signs. Where the compressed copies do not run the shared one stays)
  function streetOf(city) {
    const K = F1.Kit, T = F1.R3T, dryS = 'bigcity_street_dry'; if (!K || !K.idx || !K.idx.groups || !K.idx.groups.bc_street || !F1.AssetsK || !F1.AssetsK[dryS] || !T.compressed || !T.compressed()) return;
    K.material('bc_street').map = T.photo(city === 'bay' ? 'kit_bc_street_c' : dryS, 1, true);
  }
  C.signMat = gfx => {
    const lite = lev === 'l' || level(gfx || {}) === 'l' && !!gfx, k = lite ? 'l' : 'f'; if (sMats[k]) return sMats[k];
    const map = signTex(), m = lite ? new THREE.MeshLambertMaterial({ map, transparent: true, alphaTest: 0.03 }) : new THREE.MeshStandardMaterial({ map, transparent: true, alphaTest: 0.03, roughness: 0.55, metalness: 0 });
    m.depthWrite = true; m.userData.patchKey = 'bcsign' + k; m.userData.patchExtra = signPatch;
    return (sMats[k] = m);
  };
  const RC = (x, y, w, h) => [(x + 2) / 2048, 1 - (y + h - 2) / 2048, (x + w - 2) / 2048, 1 - (y + 2) / 2048];
  const SG = { letter: i => RC((i % 4) * 512, Math.floor(i / 4) * 128, 512, 128), screen: i => RC((i % 4) * 512, 640 + Math.floor(i / 4) * 256, 512, 256), blade: i => RC(i * 128, 1152, 128, 512), tall: i => i < 4 ? RC(1024 + i * 256, 1152, 256, 512) : i === 4 ? RC(1360, 640, 148, 256) : i === 5 ? RC(304, 896, 142, 256) : RC(572, 896, 128, 256), spons: i => RC((i % 4) * 256, 1664 + Math.floor(i / 4) * 128, 256, 128), leaf: i => RC(1024 + i * 256, 1664, 256, 256), sw: i => RC(1536 + (i % 8) * 64 + 8, 1664 + Math.floor(i / 8) * 64 + 8, 48, 48), strip: i => RC(0, 1920 + i * 32, 2048, 32) };
  C.SG = SG;
  // ---------- quads into chunks ----------
  const MAXQ = 16000;
  // positions, texture places and five words of four bytes a corner, each in an array of its own, as the card wants them
  function Buf() { this.q = 0; this.cap = 512; this.p = new Float32Array(this.cap * 12); this.t = new Float32Array(this.cap * 8); this.d = [0, 1, 2, 3, 4].map(() => new Uint32Array(this.cap * 4)); }
  function grow(b) { b.cap *= 2; const m = (a, k) => { const n = new a.constructor(b.cap * k); n.set(a); return n; }; b.p = m(b.p, 12); b.t = m(b.t, 8); b.d = b.d.map(a => m(a, 4)); }
  function sharedIndex() {
    if (C.idx) return C.idx;
    const a = new Uint16Array(MAXQ * 6); for (let q = 0, o = 0; q < MAXQ; q++) { const v = q * 4; a[o++] = v; a[o++] = v + 1; a[o++] = v + 2; a[o++] = v; a[o++] = v + 2; a[o++] = v + 3; }
    return (C.idx = new THREE.BufferAttribute(a, 1));
  }
  const bound = (g, P) => { const bb = new THREE.Box3(); bb.setFromArray(P); g.boundingBox = bb; g.boundingSphere = bb.getBoundingSphere(new THREE.Sphere()); };
  function meshesOf(b, mat, out) {
    for (let q0 = 0; q0 < b.q; q0 += MAXQ) {
      const nq = Math.min(MAXQ, b.q - q0), P = b.p.slice(q0 * 12, (q0 + nq) * 12), UV = b.t.slice(q0 * 8, (q0 + nq) * 8), D = b.d.map(a => new Uint8Array(a.slice(q0 * 4, (q0 + nq) * 4).buffer));
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(P, 3)); g.setAttribute('normal', new THREE.BufferAttribute(new Int8Array(D[0].buffer), 4, true)); g.setAttribute('cUv', new THREE.BufferAttribute(UV, 2));
      g.setAttribute('cT', new THREE.BufferAttribute(D[1], 4, true)); g.setAttribute('cA', new THREE.BufferAttribute(D[2], 4)); g.setAttribute('cB', new THREE.BufferAttribute(D[3], 4)); g.setAttribute('cC', new THREE.BufferAttribute(D[4], 4, true));
      g.setIndex(sharedIndex()); g.setDrawRange(0, nq * 6); bound(g, P);
      const m = new THREE.Mesh(g, mat); m.receiveShadow = true; m.castShadow = false; m.userData.noSplit = true; m.userData.noProxy = true; m.userData.city = 1;
      out.push(m);
    }
  }

  // ---------- colours: reflectances (linear) ----------
  const PAL = {
    boulevard: [[0.6, 0.49, 0.33], [0.66, 0.58, 0.45], [0.5, 0.36, 0.23], [0.7, 0.67, 0.59], [0.43, 0.35, 0.26], [0.6, 0.42, 0.29], [0.33, 0.22, 0.14], [0.64, 0.55, 0.44], [0.28, 0.21, 0.17], [0.56, 0.47, 0.35]],
    bay: [[0.62, 0.62, 0.6], [0.48, 0.49, 0.49], [0.34, 0.36, 0.37], [0.68, 0.67, 0.64], [0.55, 0.52, 0.47], [0.2, 0.215, 0.23], [0.44, 0.42, 0.39], [0.58, 0.6, 0.62]]
  };
  const WASH = { boulevard: [[1, 0.66, 0.28], [1, 0.72, 0.36], [1, 0.6, 0.22], [1, 0.8, 0.5], [1, 0.7, 0.32], [1, 0.86, 0.66], [0.9, 0.28, 0.5], [0.42, 0.3, 1], [0.22, 0.5, 1], [1, 0.42, 0.16]], bay: [[1, 0.9, 0.74], [0.8, 0.92, 1], [1, 0.84, 0.6], [0.4, 0.75, 1], [0.6, 1, 0.85]] };
  const TUBE = [[1, 0.2, 0.12], [1, 0.25, 0.6], [0.2, 0.75, 1], [0.3, 0.4, 1], [1, 0.62, 0.2], [0.65, 0.25, 1], [1, 0.9, 0.75], [0.2, 1, 0.75]];
  // what lies on a roof: white sheet, gravel, sand, bitumen, painted sheet
  const ROOF = { boulevard: [[0.62, 0.6, 0.56], [0.46, 0.4, 0.31], [0.35, 0.33, 0.29], [0.56, 0.48, 0.37], [0.2, 0.19, 0.18], [0.68, 0.67, 0.64], [0.42, 0.35, 0.27]], bay: [[0.52, 0.53, 0.52], [0.33, 0.34, 0.34], [0.22, 0.23, 0.24], [0.36, 0.41, 0.37], [0.62, 0.62, 0.6], [0.42, 0.4, 0.37]] };
  const CONC = [0.42, 0.41, 0.385], WHITE = [0.64, 0.635, 0.61], DARK = [0.09, 0.095, 0.1], STEEL = [0.33, 0.34, 0.35], BRONZE = [0.38, 0.27, 0.16], GREEN = [0.5, 0.5, 0.5];
  // a front's build: its layers, one bay's width, a floor's height, the rooms behind it
  const SK = { G0: [L.G0, 3, 3.9, 0], G1: [L.G1, 3, 3.9, 0], G2: [L.G2, 3.6, 3.6, 0], G3: [L.G3, 3, 3.6, 0], P: [L.P, 3.6, 3.3, 4], PO: [L.P, 3.6, 3.5, 0], H: [L.H, 4, 3, 1], HG: [L.G1, 3, 3.1, 1], F: [L.F, 3.4, 3, 4], C: [L.C, 5, 3, 3], site: [L.site, 5, 3.6, 5] };
  const NOLIGHT = [0, 0, 0, 0];

  // ---------- the build ----------
  C.buildG = function* (o) {
    const t0 = performance.now(), gfx = o.gfx || {}, lv = level(gfx), lite = lv === 'l', list = o.list || [], city = o.kind === 'bay' ? 'bay' : 'boulevard', dry = city === 'boulevard';
    if (!list.length) return null;
    treeRoot = o.root; treeOn.set(...TREE[city]); signsOf(city); streetOf(city); C.load(gfx); CU.bcGlow.value.set(...(dry ? [0.3, 0.2, 0.11] : [0.28, 0.27, 0.23]));
    const chunks = new Map(), hulls = new Map(), signs = new Map(), stats = { b: 0, q: 0, s: 0 }, clamp = (v, a, b) => Math.min(b, Math.max(a, v));
    let base0 = 0; for (const it of list) base0 += it.base || 0; CU.bcG.value = base0 / list.length;
    const NEAR = lite ? 14 : lv === 'm' ? 35 : 70, MID = lite ? 70 : lv === 'm' ? 150 : 260;
    // how much of its sky the town takes from a wall: the plots' roofs on an 8 m raster
    const CE = 8; let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9;
    for (const it of list) { const r = Math.hypot(it.w, it.d) / 2; x0 = Math.min(x0, it.x - r); x1 = Math.max(x1, it.x + r); z0 = Math.min(z0, it.z - r); z1 = Math.max(z1, it.z + r); }
    x0 -= 16; z0 -= 16; const nx = Math.ceil((x1 + 16 - x0) / CE), nz = Math.ceil((z1 + 16 - z0) / CE), RT = new Float32Array(nx * nz);
    const podOf = it => it.use === 'hotel' || it.use === 'casino' || it.use === 'office' || it.use === 'flats' ? Math.min(it.h, 16 + 0.35 * it.h) : it.h; // (a tower covers a part of its plot: its podium's height and some)
    for (const it of list) { const ca = Math.cos(it.a), sa = Math.sin(it.a), R = Math.hypot(it.w, it.d) / 2, H = podOf(it); for (let j = Math.floor((it.z - R - z0) / CE); j <= (it.z + R - z0) / CE; j++) for (let i = Math.floor((it.x - R - x0) / CE); i <= (it.x + R - x0) / CE; i++) { const dx = x0 + (i + 0.5) * CE - it.x, dz = z0 + (j + 0.5) * CE - it.z; if (Math.abs(dx * ca + dz * sa) < it.w / 2 && Math.abs(-dx * sa + dz * ca) < it.d / 2) { const k = j * nx + i; if (H > RT[k]) RT[k] = H; } } }
    const roofAt = (x, z) => { const i = Math.floor((x - x0) / CE), j = Math.floor((z - z0) / CE); return i < 0 || j < 0 || i >= nx || j >= nz ? 0 : RT[j * nx + i]; };
    yield 'big city raster';

    let cur = null, sg = null, it = null, r = null, rr = null, roofC = WHITE, ca = 1, sa = 0, seed = 0, lod = 2, wash = null, H0 = 1, sky = null;
    const nrm = v => Math.round(v * 127) & 255, by = v => v > 0 ? v < 255 ? v + 0.5 | 0 : 255 : 0, sq = v => v > 0 ? by(Math.sqrt(v) * 255) : 0, w4 = (a, b, c, d) => a | b << 8 | c << 16 | d << 24;
    const Wd = (x, y, z) => [it.x + x * ca - z * sa, (it.base || 0) + y, it.z + x * sa + z * ca], Nw = (a, b, c) => [a * ca - c * sa, b, a * sa + c * ca];
    // corners p from the lower left going round as seen from in front; a0, a1 the sky at foot and head; c0, c1 light thrown on it
    const quad = (p, n, u0, v0, u1, v1, col, a0, a1, A, B, c0, c1) => {
      const b = cur; if (b.q >= b.cap) grow(b); const q = b.q++, P = b.p, T = b.t, [d0, d1, d2, d3, d4] = b.d, i = q * 4, f = q * 12, t = q * 8; stats.q++;
      for (let k = 0; k < 4; k++) { const e = p[k], o = f + k * 3; P[o] = e[0]; P[o + 1] = e[1]; P[o + 2] = e[2]; }
      T[t] = T[t + 6] = u0; T[t + 2] = T[t + 4] = u1; T[t + 1] = T[t + 3] = v0; T[t + 5] = T[t + 7] = v1;
      const rgb = w4(sq(col[0]), sq(col[1]), sq(col[2]), 0), x0 = c0 ? w4(sq(c0[0]), sq(c0[1]), sq(c0[2]), by(c0[3] * 255)) : 0, x1 = c1 ? w4(sq(c1[0]), sq(c1[1]), sq(c1[2]), by(c1[3] * 255)) : 0;
      d0[i] = d0[i + 1] = d0[i + 2] = d0[i + 3] = w4(nrm(n[0]), nrm(n[1]), nrm(n[2]), 0); d1[i] = d1[i + 1] = rgb | by(a0 * 255) << 24; d1[i + 2] = d1[i + 3] = rgb | by(a1 * 255) << 24;
      d2[i] = d2[i + 1] = d2[i + 2] = d2[i + 3] = w4(by(A[0]), by(A[1]), by(A[2]), by(A[3])); d3[i] = d3[i + 1] = d3[i + 2] = d3[i + 3] = w4(by(B[0]), by(B[1]), by(B[2]), by(B[3])); d4[i] = d4[i + 1] = x0; d4[i + 2] = d4[i + 3] = x1;
    };
    const FL = [60, 120, 0, 0], ao = y => { const t = clamp(y / Math.max(12, sky.h), 0, 1); return sky.a + (1 - sky.a) * t * (2 - t) * 0.95; };
    // light from a wash at height y: strongest at its foot
    const lit = (w, y) => w ? [w.c[0], w.c[1], w.c[2], w.k * (w.y0 != null && y < w.y0 - 0.1 ? 0 : Math.exp(-Math.max(0, y - (w.y0 || 0)) / w.L))] : NOLIGHT;
    // A strip hotel's floodlights stand on its podium and throw their light up the tower: bright at its foot, gone with the
    // height, each house its own way. Half are lit over the lowest third or so, a quarter most of the way up, some keep dark but
    // for a glow at the foot and the lines of their crown, a few are not lit at all. q, a, b: three throws of the dice, T the tower's height
    const upLight = (q, a, b, T, c, y0) => q > 0.91 ? null : q < 0.52 ? { c, k: 0.86 + 0.14 * a, L: T * (0.28 + 0.2 * b), y0 } : q < 0.77 ? { c, k: 0.75 + 0.25 * a, L: T * (0.42 + 0.25 * b), y0 } : { c, k: 0.5 + 0.3 * a, L: Math.min(22, T * 0.2), y0 };
    // an edge from P to Q (local x, z; the building on the left of the way, seen from in front Q is to the right)
    const edge = (P, Q) => { const dx = Q[0] - P[0], dz = Q[1] - P[1], len = Math.hypot(dx, dz) || 1e-6, t = [dx / len, dz / len], n = [-t[1], t[0]]; return { P, Q, len, t, n, nw: Nw(n[0], 0, n[1]) }; };
    const at = (e, u, y, out) => Wd(e.P[0] + e.t[0] * u + e.n[0] * out, y, e.P[1] + e.t[1] * u + e.n[1] * out);
    const rectOn = (e, u0, u1, y0, y1, out, uv, col, A, B, w) => quad([at(e, u0, y0, out), at(e, u1, y0, out), at(e, u1, y1, out), at(e, u0, y1, out)], e.nw, uv[0], uv[1], uv[2], uv[3], col, ao(y0), ao(y1), A, B, lit(w, y0), lit(w, y1));
    // a wall of cells: g its layers, bw by fh one bay by one floor; q: { room, tint, share, dep, seed, col, wash, kind, bal, n }
    const cells = (e, u0, u1, y0, y1, out, g, bw, fh, q = {}) => {
      if (u1 - u0 < 0.3 || y1 - y0 < 0.3) return; const nb = q.n || Math.max(1, Math.round((u1 - u0) / bw)), nf = q.nf || Math.max(1, Math.round((y1 - y0) / fh)), k0 = Math.floor(r() * 40);
      const f1 = (y1 - y0) / nf, W = (u1 - u0) / nb, fr = q.kind === 1 ? -SLAB / f1 : 0, wy = q.wash === undefined ? wash : q.wash;
      // (a washed front is cut into three, two on Low, so the light falls off along a curve)
      const cut = wy && wy.k > 0.05 && y1 - y0 > 30 ? lite ? [0, Math.max(1, Math.round(nf * 0.3)), nf] : [0, Math.max(1, Math.round(nf * 0.12)), Math.max(2, Math.round(nf * 0.34)), nf] : [0, nf];
      for (let c = 0; c + 1 < cut.length; c++) if (cut[c + 1] > cut[c]) rectOn(e, u0, u1, y0 + cut[c] * f1 + fr * f1, y0 + cut[c + 1] * f1 + fr * f1, out, [k0, cut[c] + fr, k0 + nb, cut[c + 1] + fr], q.col || CONC, [g[0], g[1], q.seed != null ? q.seed : seed, (q.kind || 0) + 8 * (q.bal || 0)], [W / 0.05, f1 / 0.025, (q.dep || 0) / 0.02, (q.room || 0) + 8 * (q.tint || 0) + 64 * (q.share == null ? 1 : q.share)], wy);
    };
    const plain = (e, u0, u1, y0, y1, out, lay, sc, col, w = null) => {
      if (u1 - u0 <= 0.02 || y1 - y0 <= 0.02) return; const ys = w && w.k > 0.05 && y1 - y0 > 30 && u1 - u0 > 2 ? lite ? [y0, y0 + (y1 - y0) * 0.3, y1] : [y0, y0 + (y1 - y0) * 0.12, y0 + (y1 - y0) * 0.34, y1] : [y0, y1];
      for (let c = 0; c + 1 < ys.length; c++) rectOn(e, u0, u1, ys[c], ys[c + 1], out, [u0 / sc, ys[c] / sc, u1 / sc, ys[c + 1] / sc], col, [lay, 1, seed, 2], FL, w);
    };
    const level2 = (e, u0, u1, y, o0, o1, up, lay, sc, col, a) => { const p = up ? [at(e, u0, y, o1), at(e, u1, y, o1), at(e, u1, y, o0), at(e, u0, y, o0)] : [at(e, u0, y, o0), at(e, u1, y, o0), at(e, u1, y, o1), at(e, u0, y, o1)]; quad(p, [0, up ? 1 : -1, 0], u0 / sc, o0 / sc, u1 / sc, o1 / sc, col, a, a, [lay, 1, seed, 2], FL, NOLIGHT, NOLIGHT); };
    const cheek = (e, u, y0, y1, o0, o1, s, lay, sc, col, w = null) => { const p = s > 0 ? [at(e, u, y0, o1), at(e, u, y0, o0), at(e, u, y1, o0), at(e, u, y1, o1)] : [at(e, u, y0, o0), at(e, u, y0, o1), at(e, u, y1, o1), at(e, u, y1, o0)]; quad(p, Nw(e.t[0] * s, 0, e.t[1] * s), 0, y0 / sc, Math.abs(o1 - o0) / sc, y1 / sc, col, ao(y0), ao(y1), [lay, 1, seed, 2], FL, lit(w, y0), lit(w, y1)); };
    // a bar standing out from an edge: front, underside, top, ends
    const bar = (e, u0, u1, y0, y1, out, col, lay = L.T0, w = null, o0 = 0) => { plain(e, u0, u1, y0, y1, out, lay, 3, col, w); if (lod > 1) return; level2(e, u0, u1, y0, o0, out, false, lay, 3, col, ao(y0) * 0.5); if (y1 < 40 && lod < 1) level2(e, u0, u1, y1, o0, out, true, lay, 3, col, ao(y1)); cheek(e, u1, y0, y1, o0, out, 1, lay, 3, col, w); cheek(e, u0, y0, y1, o0, out, -1, lay, 3, col, w); };
    const glow = (e, u0, u1, y0, y1, out, c) => { if (u1 > u0) quad([at(e, u0, y0, out), at(e, u1, y0, out), at(e, u1, y1, out), at(e, u0, y1, out)], e.nw, 0, 0, 1, 1, c, 1, 1, [L.T0, 1, 0, 4], FL, NOLIGHT, NOLIGHT); };
    const tubeUp = (e, u, y0, y1, c) => { for (const s of [1, -1]) { const p = s > 0 ? [at(e, u, y0, 0.45), at(e, u, y0, 0.05), at(e, u, y1, 0.05), at(e, u, y1, 0.45)] : [at(e, u, y0, 0.05), at(e, u, y0, 0.45), at(e, u, y1, 0.45), at(e, u, y1, 0.05)]; quad(p, Nw(e.t[0] * s, 0, e.t[1] * s), 0, 0, 1, 1, c, 1, 1, [L.T0, 1, 0, 4], FL, NOLIGHT, NOLIGHT); } glow(e, u - 0.16, u + 0.16, y0, y1, 0.45, c); };
    const flat = (a, b, c, d, y, lay = L.roof, col = WHITE) => { if (b - a > 0.2 && d - c > 0.2) quad([Wd(a, y, d), Wd(b, y, d), Wd(b, y, c), Wd(a, y, c)], [0, 1, 0], a / 6, c / 6, b / 6, d / 6, col, ao(y), ao(y), [lay, 1, seed, 2], FL, NOLIGHT, NOLIGHT); };
    const rectP = (a, b, c, d) => [[a, d], [b, d], [b, c], [a, c]]; // (front, right, back, left)
    const box = (a, b, c, d, y0, y1, lay, col, top = lay) => { const p = rectP(a, b, c, d); for (let i = 0; i < 4; i++) { const e = edge(p[i], p[(i + 1) % 4]); plain(e, 0, e.len, y0, y1, 0, lay, 3, col); } flat(a, b, c, d, y1, top, col); };
    const hull = (p, y0, y1) => { const S = lite ? 800 : 400, k = Math.floor(it.x / S) + ',' + Math.floor(it.z / S); let h = hulls.get(k); if (!h) hulls.set(k, h = { p: [], i: [] }); const n = p.length, b = h.p.length / 3; let mx = 0, mz = 0; for (const q of p) { mx += q[0] / n; mz += q[1] / n; } for (const y of [y0, y1]) for (const q of p) { const d = Math.hypot(q[0] - mx, q[1] - mz) || 1, s = Math.max(0, 1 - 0.35 / d); h.p.push(...Wd(mx + (q[0] - mx) * s, y, mz + (q[1] - mz) * s)); } for (let i = 0; i < n; i++) { const j = (i + 1) % n; h.i.push(b + i, b + j, b + n + j, b + i, b + n + j, b + n + i); } return [h, b, n]; };
    // ---- signs ----
    const sign = (p, n, rc, dull = 0) => { let s = sg; const k = s.p.length / 3; for (let i = 0; i < 4; i++) { s.p.push(p[i][0], p[i][1], p[i][2]); s.n.push(n[0], n[1], n[2]); s.s.push(dull); } s.u.push(rc[0], rc[1], rc[2], rc[1], rc[2], rc[3], rc[0], rc[3]); s.i.push(k, k + 1, k + 2, k, k + 2, k + 3); stats.s++; };
    const board = (e, u, y, w, h, out, rc, dull = 0) => sign([at(e, u - w / 2, y, out), at(e, u + w / 2, y, out), at(e, u + w / 2, y + h, out), at(e, u - w / 2, y + h, out)], e.nw, rc, dull);
    // letters on a front, clear of its fins; on a dressed wall on a panel of their own
    const words = (e, u, y, w, rc, panel) => { if (panel) { plain(e, u - w / 2 - 0.5, u + w / 2 + 0.5, y - 0.3, y + w / 4 + 0.3, 0.6, L.B1[0], 3, DARK); if (lod < 2) { cheek(e, u + w / 2 + 0.5, y - 0.3, y + w / 4 + 0.3, 0, 0.6, 1, L.B1[0], 3, DARK); cheek(e, u - w / 2 - 0.5, y - 0.3, y + w / 4 + 0.3, 0, 0.6, -1, L.B1[0], 3, DARK); } } board(e, u, y, w, w / 4, 0.66, rc); };
    // a screen in its frame on a front
    const screen = (e, u, y, w, h, rc, out = 0.7) => { board(e, u, y, w, h, out + 0.05, rc); const f = 0.35; plain(e, u - w / 2 - f, u + w / 2 + f, y - f, y + h + f, out, L.B1[0], 3, DARK); if (lod < 2) { cheek(e, u + w / 2 + f, y - f, y + h + f, 0, out, 1, L.B1[0], 3, DARK); cheek(e, u - w / 2 - f, y - f, y + h + f, 0, out, -1, L.B1[0], 3, DARK); level2(e, u - w / 2 - f, u + w / 2 + f, y - f, 0, out, false, L.B1[0], 3, DARK, 0.5); } };
    let letN = 0; const letter = () => SG.letter(cnt('L', 20)), cn = {}, cnt = (k, n) => { const A = cn[k] || (cn[k] = Array.from({ length: n }, () => [])); let bv = 0, bm = -1; const v0 = (letN++ * 5) % n; for (let i = 0; i < n; i++) { const v = (v0 + i) % n, l = A[v]; let m = 1e9; for (let j = l.length - 2; j >= 0; j -= 2) { const q = (l[j] - it.x) ** 2 + (l[j + 1] - it.z) ** 2; if (q < m) m = q; } if (m > bm) { bm = m; bv = v; } if (m > 250000) break; } A[bv].push(it.x, it.z); return bv; };
    // a blade standing out from an edge, read from along the street, both faces
    const blade = (e, u, y, w, h, rc) => { for (const s of [1, -1]) { const p = s > 0 ? [at(e, u + 0.2, y, w + 0.4), at(e, u + 0.2, y, 0.4), at(e, u + 0.2, y + h, 0.4), at(e, u + 0.2, y + h, w + 0.4)] : [at(e, u - 0.2, y, 0.4), at(e, u - 0.2, y, w + 0.4), at(e, u - 0.2, y + h, w + 0.4), at(e, u - 0.2, y + h, 0.4)]; sign(p, Nw(e.t[0] * s, 0, e.t[1] * s), rc); } plain(e, u - 0.2, u + 0.2, y, y + h, w + 0.4, L.B1[0], 3, DARK); };
    // planting along an edge of a terrace: a hedge of uneven lumps, cut-out shrubs over it close by
    const hedge = (e, u0, u1, y, out, hh) => { for (let u = u0; u < u1 - 0.8;) { const l = Math.min(u1 - u, 1.2 + r() * 4), h = hh * (0.55 + r() * 0.7); if (r() < 0.75) { plain(e, u, u + l, y, y + h, out, L.leaf, 1.6, GREEN); if (lod < 2) { level2(e, u, u + l, y + h, out - 1, out, true, L.leaf, 1.6, GREEN, 1); cheek(e, u, y, y + h, out - 1, out, -1, L.leaf, 1.6, GREEN); cheek(e, u + l, y, y + h, out - 1, out, 1, L.leaf, 1.6, GREEN); } if (lod < 1 || lod < 2 && r() < 0.4) board(e, u + l / 2, y + h * 0.5, 2.2 + r() * 1.6, 2 + r() * 1.6, out + 0.1, SG.leaf(r() < 0.5 ? 0 : 1), 1); } u += l + r() * 1.5; } };

    const RES = (len, h) => { const sh = Math.min(h, len * 0.22), lw = Math.min(len * 0.4, 20); return len > sh * 2 + lw + 8 ? sh * 2 + lw + 4 : sh * 2 + 2; };
    const dress = (e, y0, y1, w) => {
      const h = y1 - y0, end = e.len - RES(e.len, h - 1.1); if (h < 3 || end < 8) return; let u = 1.5 + r() * 4, last = -1;
      while (u < end - 4) {
        let k; do k = Math.floor(r() * 5); while (k === last); last = k; const m = Math.min(end - 1.5 - u, k === 0 ? Math.min(h * 0.42, 5) : k === 4 ? 3 + r() * 3 : 6 + r() * 12); if (m < 2) break;
        if (k === 0) { const n = 1 + Math.floor(r() * 3), ph = Math.min(h - 1.2, m * 2); for (let i = 0; i < n && u + ph / 2 < end - 1; i++, u += ph / 2 + 1.2) { const t = SG.tall(cnt('T', 7)); board(e, u + ph / 4, y0 + (h - ph) / 2, ph / 2, ph, 0.32, t, dry ? 0 : r() < 0.5 ? 1 : 0); plain(e, u - 0.12, u + ph / 2 + 0.12, y0 + (h - ph) / 2 - 0.12, y0 + (h + ph) / 2 + 0.12, 0.26, L.B1[0], 3, DARK); } }
        else if (k === 1) { cells(e, u, u + m, y0 + h * 0.2, y0 + h * 0.85, 0.08, L.G1, 3, h * 0.65, { nf: 1, col: DARK, tint: 2, room: 2, share: 3, dep: 0.1, wash: null }); u += m; }
        else if (k === 2) { if (dry) { const n = Math.floor(m / 1.6); for (let i = 0; i < n; i++) { const v = u + i * 1.6; plain(e, v, v + 0.3, y0 + 0.3, y1 - 0.3, 0.55, L.T0, 3, WHITE, w); if (lod < 2) { cheek(e, v + 0.3, y0 + 0.3, y1 - 0.3, 0, 0.55, 1, L.T0, 3, WHITE, w); cheek(e, v, y0 + 0.3, y1 - 0.3, 0, 0.55, -1, L.T0, 3, WHITE, w); } } } else plain(e, u, u + m, y0 + 0.4, y1 - 0.4, 0.22, L.leaf, 1.6, GREEN, { c: [1, 0.95, 0.8], k: 0.45, L: 7, y0 }); u += m; }
        else if (k === 3) { cells(e, u, u + m, y0 + h * 0.35, y0 + h * 0.75, 0.05, L.V, 4, h * 0.4, { nf: 1, col: STEEL, room: 0, share: 0 }); u += m; }
        else u += m;
        u += 1 + r() * 3;
      }
    };

    // ---- a prism on any plan ----
    // p its corners; q: { skin(i, e) or skin: { s: SK key, col, tint, share, wash, dep, bal, blank }, par: parapet height, roof: 'fan' or 'strip', col }
    const face = (e, y0, y1, k) => {
      const [g, bw, fh, room] = SK[k.s] || SK.G0, y = y0;
      if (k.blank) { plain(e, 0, e.len, y, y1, 0, k.blank[0], 3.6, k.col, k.wash === undefined ? wash : k.wash); if (y1 - y > 34 && e.len > 11 && r() < (dry ? 0.55 : 0.15)) { const bw = Math.min(e.len * 0.7, (y1 - y) * 0.4, 22), by0 = y + (y1 - y) * (0.18 + 0.2 * r()); board(e, e.len / 2, by0, bw, bw * 2, 0.3, SG.tall(cnt('T', 7))); plain(e, e.len / 2 - bw / 2 - 0.3, e.len / 2 + bw / 2 + 0.3, by0 - 0.3, by0 + bw * 2 + 0.3, 0.2, L.B1[0], 3, DARK); } return; }
      if (k.bal != null) { // deep balconies the whole length between end walls
        const R = 1.5, q = { col: k.col, room, tint: k.tint, share: k.share, dep: R, kind: 1, bal: k.bal, wash: k.wash }; cells(e, 0.3, e.len - 0.3, y, y1, 0, L.K, 4, 3, q); for (const [a, b] of [[0, 0.3], [e.len - 0.3, e.len]]) plain(e, a, b, y, y1, 0.05, L.T0, 3, k.col); return;
      }
      cells(e, 0, e.len, y, y1, 0, g, k.bw || bw, fh, { col: k.col, room: k.room != null ? k.room : room, tint: k.tint, share: k.share, dep: k.dep, wash: k.wash });
      if (lod < 2 && k.fin && e.len > 6) { const st = k.fin, n = Math.max(1, Math.round(e.len / st)), top = lod < 1 ? y1 : y1; for (let i = 0; i <= n; i++) { const u = clamp(i * e.len / n, 0.15, e.len - 0.15); plain(e, u - 0.13, u + 0.13, y, top, 0.5, L.T0, 3, k.fc || k.col, k.wash); cheek(e, u + 0.13, y, top, 0, 0.5, 1, L.T0, 3, k.fc || k.col, k.wash); cheek(e, u - 0.13, y, top, 0, 0.5, -1, L.T0, 3, k.fc || k.col, k.wash); } }
      if (lod < 1 && k.ledge) { const nf = Math.max(1, Math.round((y1 - y) / fh)), f1 = (y1 - y) / nf; for (let i = 1; i < nf && y + i * f1 < 60; i++) { const h = y + i * f1; plain(e, 0, e.len, h - 0.12, h + 0.1, 0.45, L.T0, 3, k.fc || k.col, k.wash); level2(e, 0, e.len, h - 0.12, 0, 0.45, false, L.T0, 3, k.fc || k.col, ao(h) * 0.5); } }
    };
    const prism = (p, y0, y1, q) => {
      const n = p.length, col = q.col || CONC; for (let i = 0; i < n; i++) { const e = edge(p[i], p[(i + 1) % n]), k = typeof q.skin === 'function' ? q.skin(i, e) : q.skin; if (!k) continue; face(e, y0, y1, k); const ph = q.par == null ? 1.1 : q.par; if (ph) { plain(e, -0.1, e.len + 0.1, y1 - 0.35, y1 + ph, 0.12, q.parL || L.T0, 3, q.pc || k.pc || col, k.wash); if (lod < 1) level2(e, -0.1, e.len + 0.1, y1 + ph, -0.25, 0.12, true, L.T0, 3, q.pc || col, 1); } }
      if (q.roof !== null) { const N2 = [0, 1, 0], t = (a, b, c, d) => quad([Wd(a[0], y1, a[1]), Wd(b[0], y1, b[1]), Wd(c[0], y1, c[1]), Wd(d[0], y1, d[1])], N2, a[0] / 6, a[1] / 6, c[0] / 6, c[1] / 6, roofC, 0.95, 0.95, [L.roof, 1, seed, 2], FL, NOLIGHT, NOLIGHT); if (q.roof === 'strip') for (let i = 0; i + 1 < n / 2; i++) t(p[i], p[i + 1], p[n - 2 - i], p[n - 1 - i]); else for (let i = 1; i + 1 < n; i += 2) t(p[0], p[i], p[i + 1], p[Math.min(i + 2, n - 1)]); }
      const [h, b, m] = hull(p, y0 - (y0 < 1 ? 3 : 0), y1 - 0.2); if (q.roof === 'strip') for (let i = 0; i + 1 < m / 2; i++) h.i.push(b + m + i, b + m + i + 1, b + m + m - 2 - i, b + m + i, b + m + m - 2 - i, b + m + m - 1 - i); else for (let i = 1; i + 1 < m; i++) h.i.push(b + m, b + m + i, b + m + i + 1);
    };
    // plans, all inside w by d round (cx, cz)
    const rnd = (a, b, c, d, R, s = 3) => { const o1 = []; for (const [x, z, t] of [[a + R, d - R, Math.PI], [b - R, d - R, Math.PI / 2], [b - R, c + R, 0], [a + R, c + R, -Math.PI / 2]]) for (let i = 0; i <= s; i++) { const g = t - i / s * Math.PI / 2; o1.push([x + Math.cos(g) * R, z + Math.sin(g) * R]); } return o1; };
    const arc = (cx, cz, len, th, sag, s, side) => { const out = [], inn = [], R = (len * len / 4 + sag * sag) / (2 * sag), am = Math.asin(clamp(len / 2 / R, -1, 1)); for (let i = 0; i <= s; i++) { const g = -am + 2 * am * i / s, x = Math.sin(g), z = Math.cos(g); out.push([cx + x * R, cz + (z * R - R + sag / 2) * side + (side > 0 ? th / 2 : th / 2)]); inn.push([cx + x * (R - th * 0), cz + (z * R - R + sag / 2) * side - th / 2]); } return out.concat(inn.reverse()); };

    // ---- the ground floor and the podium, on a rectangle [a, b] by [c, d] ----
    // sides in the plot's order (front, right, back, left); rc: how far the ground floor stands back behind columns on each
    const podium = (a, b, c, d, gf, top, q) => {
      const rcs = q.rec || [0, 0, 0, 0], inr = [a + rcs[3], b - rcs[1], c + rcs[2], d - rcs[0]], po = rectP(a, b, c, d), pi = rectP(...inr), road = it.road || [1, 1, 1, 1];
      for (let i = 0; i < 4; i++) {
        const e = edge(po[i], po[(i + 1) % 4]), g = edge(pi[i], pi[(i + 1) % 4]), rec = rcs[i], street = road[i];
        plain(e, 0, e.len, -3, 0, rec ? 0 : -0.02, L.T0, 3, CONC); if (rec) flatRec(e, rec);
        if (!street) { cells(g, 0, g.len, 0, gf, 0, r() < 0.5 ? L.D : L.B0, 5, gf, { n: Math.max(1, Math.round(g.len / 5)), nf: 1, col: q.col, room: 3, share: 1 }); }
        else {
          const lob = q.lobby != null ? q.lobby : -1, m = lob >= 0 ? 6 : 5, n = Math.max(1, Math.round(g.len / m)), bw = g.len / n; let last = -1;
          if (lod > 1) cells(g, 0, g.len, 0, gf, 0, lob >= 0 ? L.L : L.S, m, gf, { nf: 1, col: q.col, room: 2, share: 3 });
          else for (let j = 0; j < n; j++) {
            const shopHere = lob < 0 || (q.mix && r() < q.mix); let k; do k = Math.floor(r() * 8); while (k === last); last = k;
            cells(g, j * bw, (j + 1) * bw, 0, gf, 0, shopHere ? [L.S[0] + k, 1] : [L.L[0] + lob, 1], bw, gf, { n: 1, nf: 1, col: q.col, room: r() < 0.06 ? 5 : 2, share: 3, dep: rec ? Math.min(5, rec) : 0.4, seed: (seed + j * 37) & 255 });
          }
          if (rec) {
            // the columns, and the lit soffit over the way in
            const nc = Math.max(1, Math.round(e.len / (rec > 4 ? 9 : 6.5))), cw = rec > 4 ? 0.55 : 0.4; if (lod < 2) for (let j = 0; j <= nc; j++) { const u = clamp(j * e.len / nc, cw, e.len - cw); plain(e, u - cw, u + cw, 0, gf, 0, L.stone, 3, q.cc || q.col, null); cheek(e, u + cw, 0, gf, -2 * cw, 0, 1, L.stone, 3, q.cc || q.col); cheek(e, u - cw, 0, gf, -2 * cw, 0, -1, L.stone, 3, q.cc || q.col); }
            level2(e, 0, e.len, gf, -rec, 0, false, L.soffit, 3, WHITE, 0.5);
          } else if (lod < 2) {
            for (let j = 0; j <= n; j++) { const u = clamp(j * bw, 0.35, e.len - 0.35); if (j % 2 === 0) { plain(e, u - 0.35, u + 0.35, 0, gf, 0.35, L.stone, 3, q.cc || q.col); cheek(e, u + 0.35, 0, gf, 0, 0.35, 1, L.stone, 3, q.cc || q.col); cheek(e, u - 0.35, 0, gf, 0, 0.35, -1, L.stone, 3, q.cc || q.col); } }
            // a canopy over the doors, over five metres up
            if (gf > 5.2 && r() < 0.8) { const cl = Math.min(e.len * 0.7, 8 + r() * 18), u0 = clamp((e.len - cl) * r(), 0.5, e.len), u1 = u0 + cl, D = 2.2 + r() * 1.3; plain(e, u0, u1, gf - 0.1, gf + 0.45, D, L.B1[0], 3, q.fc || STEEL); level2(e, u0, u1, gf - 0.1, 0, D, false, L.soffit, 3, WHITE, 0.5); level2(e, u0, u1, gf + 0.45, 0, D, true, L.roof, 6, STEEL, 0.8); cheek(e, u1, gf - 0.1, gf + 0.45, 0, D, 1, L.B1[0], 3, q.fc || STEEL); cheek(e, u0, gf - 0.1, gf + 0.45, 0, D, -1, L.B1[0], 3, q.fc || STEEL); if (dry && r() < 0.6) { const k = SG.strip(r() < 0.7 ? 0 : 3), l = cl / 64; board(e, (u0 + u1) / 2, gf + 0.02, cl, 0.34, D + 0.06, [k[0], k[1], k[0] + (k[2] - k[0]) * Math.min(1, l), k[3]]); } }
          }
        }
        // the band over the ground floor, then the floors up to the podium's roof
        bar(e, 0, e.len, gf - 0.05, gf + 0.7, 0.18, q.fc || q.col, L.T0);
        if (top > gf + 1) { const k = q.up(i, e, street); if (k) face(e, gf + 0.7, top, k); if (k && k.blank && street && lod < 2) dress(e, gf + 0.7, top - 0.3, k.wash || null); }
        plain(e, -0.1, e.len + 0.1, top - 0.3, top + 1.1, 0.14, L.T0, 3, q.fc || q.col); if (lod < 1) level2(e, -0.1, e.len + 0.1, top + 1.1, -0.3, 0.14, true, L.T0, 3, q.col, 1);
      }
      (q.deck && lod < 2 ? deckOf : roofOf)(a, b, c, d, top); const [h, k] = hull(po, -3, top - 0.2); h.i.push(k + 4, k + 5, k + 6, k + 4, k + 6, k + 7);
      return po.map((p, i) => edge(p, po[(i + 1) % 4]));
    };
    // (a large roof was laid and mended in parts: up to four of them, each its own tone, their joints under roofKit's low walls)
    let joints = [];
    const roofOf = (a, b, c, d, y) => {
      const w = b - a, l = d - c, al = w >= l, n = Math.min(4, Math.max(1, Math.round(Math.max(w, l) / 34))); joints = []; let t = 0; const k = i => { const o = i && rr() < 0.35 ? ROOF[city][Math.floor(rr() * ROOF[city].length)] : roofC, q = 0.82 + 0.36 * rr(); return o.map(v => v * q); };
      for (let i = 0; i < n; i++) { const t1 = i === n - 1 ? 1 : (i + 1 + (rr() - 0.5) * 0.5) / n; if (al) flat(a + w * t, a + w * t1, c, d, y, L.roof, k(i)); else flat(a, b, c + l * t, c + l * t1, y, L.roof, k(i)); if (i < n - 1) joints.push(t1); t = t1; }
    };
    // (a car park's top deck: the lanes worn dark between the pale rows of bays, along its longer side)
    const deckOf = (a, b, c, d, y) => {
      const al = b - a >= d - c, V0 = al ? c : a, V1 = al ? d : b, n = Math.max(1, Math.round((V1 - V0) / 16)), m = (V1 - V0) / n, k = 0.9 + rr() * 0.25, pale = CONC.map(v => v * k * 0.95), dark = CONC.map(v => v * k * 0.52);
      const st = (v0, v1, q) => al ? flat(a, b, v0, v1, y, L.roof, q) : flat(v0, v1, c, d, y, L.roof, q);
      for (let i = 0; i < n; i++) { const v = V0 + i * m; st(v + m * 0.31, v + m * 0.69, dark); if (!i) st(v, v + m * 0.31, pale); st(v + m * 0.69, v + m * (i < n - 1 ? 1.31 : 1), pale); }
    };
    const flatRec = (e, rec) => level2(e, 0, e.len, 0.04, -rec, 0, true, L.stone, 3, [0.4, 0.39, 0.37], 0.5);
    // what stands on a roof
    const plant = (a, b, c, d, y, big = 1, only = false) => {
      const w = b - a, l = d - c; if (w < 5 || l < 5) return; const cx = (a + b) / 2, cz = (c + d) / 2;
      const bw = Math.min(w * 0.5, 6 + r() * 8), bl = Math.min(l * 0.5, 5 + r() * 6), h = 2.8 + r() * 2.4 * big; box(cx - bw / 2, cx + bw / 2, cz - bl / 2, cz + bl / 2, y, y + h, r() < 0.5 ? L.V[0] : L.B0[0], r() < 0.5 ? STEEL : CONC, L.roof);
      if (lod > 1) return; const n = only ? 0 : lod < 1 ? 3 + Math.floor(r() * 5) : 2;
      for (let i = 0; i < n; i++) { const x = a + 1.5 + r() * (w - 5), z = c + 1.5 + r() * (l - 5), s = 1 + r() * 2; box(x, x + s, z, z + s * (0.6 + r()), y, y + 1 + r() * 1.4, r() < 0.4 ? L.V[0] : L.B1[0], STEEL, L.roof); }
      if (lod < 1 || big > 1) { const x = cx + (r() - 0.5) * bw * 0.6, z = cz + (r() - 0.5) * bl * 0.6; if (r() < 0.5) box(x - 0.09, x + 0.09, z - 0.09, z + 0.09, y + h, y + h + 4 + r() * 9 * big, L.T0, STEEL); }
    };

    // A roof of its size, in the middle and near detail: low walls between its parts, rows of air handlers on their duct,
    // rooflights, a screened plant. All in the building's own lines. no: a rectangle to keep free (a tower on its podium)
    const roofKit = (a, b, c, d, y, no, kind) => {
      const w = b - a, l = d - c, area = w * l; if (lod > 1 || area < 500 || w < 14 || l < 14) return;
      const got = []; // (nothing stands in anything else)
      const free = (x0, x1, z0, z1) => !got.some(q => x1 > q[0] - 0.2 && x0 < q[1] + 0.2 && z1 > q[2] - 0.2 && z0 < q[3] + 0.2) && x0 > a + 0.8 && x1 < b - 0.8 && z0 > c + 0.8 && z1 < d - 0.8 && !(no && x1 > no[0] - 1.5 && x0 < no[1] + 1.5 && z1 > no[2] - 1.5 && z0 < no[3] + 1.5);
      const put = (x0, x1, z0, z1, h0, h1, lay, col, top) => { if (free(x0, x1, z0, z1)) { box(x0, x1, z0, z1, y + h0, y + h1, lay, col, top); got.push([x0, x1, z0, z1]); } };
      const al = w >= l, U0 = al ? a : c, U1 = al ? b : d, V0 = al ? c : a, V1 = al ? d : b, uv = (u0, u1, v0, v1, ...q) => al ? put(u0, u1, v0, v1, ...q) : put(v0, v1, u0, u1, ...q), Lu = U1 - U0, Lv = V1 - V0;
      if (kind !== 'pod') { const all = no; no = null; for (const t of joints) { const u = U0 + Lu * t; uv(u - 0.2, u + 0.2, V0 + 0.9, V1 - 0.9, 0, 0.55, L.T0, CONC); } no = all; got.length = 0; }
      if (area > 1500) { const w1 = 6 + rr() * 6, u = U0 + 3 + rr() * Math.max(0, Lu - w1 - 6), v = V0 + 2.5 + rr() * Math.max(0, Lv - 9.5); uv(u, u + w1, v, v + 4.5 + rr() * 2, 0, 2.6 + rr() * 1.2, L.V[0], STEEL); }
      const rows = Math.min(lod ? 2 : 4, Math.max(1, Math.round(area / (lod ? 1500 : 900)))), per = lod ? 3 : 5;
      for (let j = 0; j < rows; j++) {
        const v = V0 + Lv * (j + 0.3 + rr() * 0.4) / rows, st = 4.2 + rr() * 2.4, n = 2 + Math.floor(rr() * (per - 1)), u0 = U0 + 2 + rr() * Math.max(0, Lu - 4 - n * st), sz = 1.9 + rr() * 1.1, hh = 1.5 + rr() * 1.1, q = rr();
        if (q < 0.24 && kind !== 'pod') { for (let i = 0; i < n; i++) uv(u0 + i * st, u0 + i * st + st * 0.7, v - 1.1, v + 1.1, 0, 0.6, L.B1[0], WHITE, L.G1[0]); continue; }
        for (let i = 0; i < n; i++) uv(u0 + i * st, u0 + i * st + sz * 1.4, v - sz / 2, v + sz / 2, 0.25, hh, i % 2 ? L.B1[0] : L.V[0], rr() < 0.6 ? STEEL : WHITE, L.V[0]);
        uv(u0 - 1, u0 + (n - 1) * st + sz * 1.4 + 1, v + sz / 2 + 0.3, v + sz / 2 + 1.1, 0.5, 1.2, L.B1[0], [0.5, 0.5, 0.49]);
      }
    };
    // a hotel's pool on the roof of its podium, lit from below at night
    const pool = (a, b, c, d, y, no) => {
      if (lod > 1) return; const S = [[a + 4, no[0] - 3, c + 5, d - 5], [no[1] + 3, b - 4, c + 5, d - 5], [a + 5, b - 5, no[3] + 3, d - 4], [a + 5, b - 5, c + 4, no[2] - 3]].filter(q => q[1] - q[0] > 9 && q[3] - q[2] > 9).sort((p, q) => (q[1] - q[0]) * (q[3] - q[2]) - (p[1] - p[0]) * (p[3] - p[2]))[0]; if (!S) return null;
      const w = Math.min(S[1] - S[0], 13 + rr() * 16), l = Math.min(S[3] - S[2], 9 + rr() * 14), x = S[0] + (S[1] - S[0] - w) / 2, z = S[2] + (S[3] - S[2] - l) / 2; flat(x, x + w, z, z + l, y + 0.05, L.stone, [0.55, 0.5, 0.42]);
      const g = 2.2, X0 = x + g, X1 = x + w - g, Z0 = z + g, Z1 = z + l - g; quad([Wd(X0, y + 0.12, Z1), Wd(X1, y + 0.12, Z1), Wd(X1, y + 0.12, Z0), Wd(X0, y + 0.12, Z0)], [0, 1, 0], 0, 0, 1, 1, [0.07, 0.4, 0.46], 1, 1, [L.T0, 1, 0, 4], FL, NOLIGHT, NOLIGHT);
      return [x, x + w, z, z + l];
    };

    // ---- a tower: plan, front, crown ----
    // region a..b by c..d, y0 to y1; fronts long side to z
    const tower = (a, b, c, d, y0, y1, k, style) => {
      const w = b - a, l = d - c, H = y1 - y0, cx = (a + b) / 2, cz = (c + d) / 2, along = w >= l, L1 = Math.max(w, l), T1 = Math.min(w, l), tops = [];
      const col = k.col, endK = Object.assign({}, k, k.end || {}), skinE = min => (i, e) => e.len < min ? endK : k;
      const turn = p => along ? p : p.map(([x, z]) => [cx + (z - cz), cz - (x - cx)]).reverse().reverse(), par = 1.3;
      const add = (p, h0, h1, q) => { prism(turn(p), h0, h1, q); };
      let sh = style; if (sh === 'Y' && T1 < 48) sh = 'arc'; if (sh === 'arc' && L1 < 45) sh = 'round'; if (sh === 'twin' && L1 < 50) sh = 'step'; if (sh === 'slab' && L1 < 30) sh = 'box';
      const X = [cx - L1 / 2, cx + L1 / 2], Z = [cz - T1 / 2, cz + T1 / 2];
      if (sh === 'Y') {
        const th = clamp(T1 * 0.24, 15, 21), R = Math.min(L1 / 2, T1 * 0.56), oz = -T1 * 0.06, a0 = r() < 0.5 ? Math.PI / 2 : -Math.PI / 2; for (let i = 0; i < 3; i++) { const g = a0 + i * Math.PI * 2 / 3, u = [Math.cos(g), Math.sin(g)], v = [-u[1], u[0]], Rr = i ? Math.min(R, T1 * 0.5 / Math.max(0.5, Math.abs(u[1]) + th / T1 * 0.5)) : Math.min(R, T1 / 2 - 0.5), P = (s, t) => [cx + u[0] * s + v[0] * t, cz + oz + u[1] * s + v[1] * t]; const p = [P(-3, -th / 2), P(-3, th / 2), P(Rr, th / 2), P(Rr, -th / 2)]; prism(p, y0, y1 - (i === 1 ? 3 : 0), { skin: (j, e) => j === 0 ? null : e.len < th + 1 ? endK : k, col, par, pc: k.pc }); tops.push([p, y1 - (i === 1 ? 3 : 0)]); }
        tops.box = [cx - 6, cx + 6, cz + oz - 5, cz + oz + 5];
      } else if (sh === 'arc') {
        const th = clamp(T1 * 0.42, 15, 22), sag = clamp(T1 - th, 4, L1 * 0.2), n = L1 > 90 ? 12 : 8, p = arc(cx, cz, L1, th, sag, n, r() < 0.5 ? 1 : -1); add(p, y0, y1, { skin: skinE(0), col, par, roof: 'strip', pc: k.pc }); tops.push([turn(p), y1]); tops.box = [cx - 8, cx + 8, cz - 4, cz + 4];
      } else if (sh === 'round') { const R = clamp(T1 * (0.18 + r() * 0.3), 3, T1 / 2 - 0.5), p = rnd(X[0], X[1], Z[0], Z[1], R, R > 8 ? 5 : 3); add(p, y0, y1, { skin: skinE(0), col, par, pc: k.pc }); tops.push([turn(p), y1]);
      } else if (sh === 'twin') { // two slabs side by side, slid past each other, one higher
        const gp = T1 * 0.12, h2 = y1 - H * (0.12 + r() * 0.2), m = Z[0] + T1 / 2, s = L1 * (0.08 + r() * 0.12); const p1 = rectP(X[0], X[1] - s, m - gp * 0, Z[1]), p2 = rectP(X[0] + s, X[1], Z[0], m); add(p1, y0, r() < 0.5 ? y1 : h2, { skin: skinE(T1 / 2 + 1), col, par, pc: k.pc }); add(p2, y0, y1, { skin: skinE(T1 / 2 + 1), col, par, pc: k.pc }); tops.push([turn(p2), y1]);
      } else if (sh === 'step') { let q = 0, h = y0; const n = 2 + Math.floor(r() * 2), up = r() < 0.65 ? [1, 0.93, 0.8] : null; for (let i = 0; i < n; i++) { const h1 = i === n - 1 ? y1 : y0 + H * (0.5 + 0.28 * i + r() * 0.08), p = rectP(X[0] + q, X[1] - q, Z[0] + q * 0.7, Z[1] - q * 0.7); add(p, h, h1, { skin: i && up ? Object.assign({}, k, { wash: { c: up, k: 0.95, L: 16, y0: h } }) : skinE(0), col, par, pc: k.pc }); if (!dry && i < n - 1) { const t = turn(p); for (let j = 0; j < 4; j++) { const e = edge(t[j], t[(j + 1) % 4]); hedge(e, 0.5, e.len - 0.5, h1 + 0.5, -0.3, 1.8); } } if (i === n - 1) tops.push([turn(p), y1]); h = h1; q += clamp(T1 * (0.08 + r() * 0.06), 2, 6); }
      } else if (sh === 'cham') { const R = T1 * (0.15 + r() * 0.12), p = rnd(X[0], X[1], Z[0], Z[1], R, 1); add(p, y0, y1, { skin: skinE(0), col, par, pc: k.pc }); tops.push([turn(p), y1]);
      } else { // slab or box, its ends a little proud, a groove down the middle of a long one
        if (sh === 'slab' && L1 > 60 && r() < 0.7) { const g = 3, m = cx + (r() - 0.5) * L1 * 0.3, h2 = y1 + (r() < 0.5 ? 0 : -6); add(rectP(X[0], m - g, Z[0], Z[1]), y0, y1, { skin: skinE(T1 + 1), col, par, pc: k.pc }); add(rectP(m + g, X[1], Z[0], Z[1]), y0, h2, { skin: skinE(T1 + 1), col, par, pc: k.pc }); add(rectP(m - g, m + g, Z[0] + 2, Z[1] - 2), y0, y1 + 3, { skin: (i, e) => i % 2 ? null : Object.assign({}, k, { s: 'G1', bal: null, fin: 0, ledge: 0, share: 3 }), col, par, pc: k.pc }); }
        else add(rectP(X[0], X[1], Z[0], Z[1]), y0, y1, { skin: skinE(T1 + 1), col, par, pc: k.pc });
        tops.push([turn(rectP(X[0], X[1], Z[0], Z[1])), y1]);
      }
      tops.L = L1; tops.T = T1; tops.along = along; tops.c = [cx, cz]; return tops;
    };
    // the crown on a tower's top plan: a set-back plant storey behind louvres or glass, a screen wall, a line of light
    const crown = (tops, k, lc) => {
      const [p, y] = tops[tops.length - 1], T = Math.min(tops.T, 40), n = p.length, sc = (s, dy = 0) => { let mx = 0, mz = 0; for (const q of p) { mx += q[0] / n; mz += q[1] / n; } void dy; return p.map(q => [mx + (q[0] - mx) * s, mz + (q[1] - mz) * s]); };
      const kd = r(), h = clamp(T * 0.16 + r() * 4, 3.5, 11), strip = tops.box, q = strip ? rectP(...tops.box) : sc(kd < 0.4 ? 0.72 : 0.55 + r() * 0.2);
      prism(q, y, y + h, { skin: { blank: kd < 0.45 ? L.V : kd < 0.75 ? L.B1 : L.B3, col: k.pc || k.col, wash: lc ? { c: lc, k: dry ? 0.4 : 0.8, L: 5, y0: y } : null }, par: 0.6, roof: strip || n < 9 ? undefined : undefined });
      if (lc && lod < 3) for (let i = 0; i < n; i++) { const e = edge(p[i], p[(i + 1) % n]); if (e.len > 2) glow(e, 0, e.len, y + 0.95, y + 1.3, 0.16, lc); }
      if (r() < 0.35) { const x = q[0][0] * 0.5 + q[Math.floor(q.length / 2)][0] * 0.5, z = q[0][1] * 0.5 + q[Math.floor(q.length / 2)][1] * 0.5, m = 8 + r() * 16; box(x - 0.25, x + 0.25, z - 0.25, z + 0.25, y + h, y + h + m, L.T0, STEEL); box(x - 0.1, x + 0.1, z - 0.1, z + 0.1, y + h + m, y + h + m * 1.6, L.T0, WHITE); }
      return y + h;
    };
    // big letters near a tower's top on the faces that look at the circuit
    const topSign = (tops, y, rc) => { const [p] = tops[tops.length - 1], n = p.length; let best = null, bs = -1e9; for (let i = 0; i < n; i++) { const e = edge(p[i], p[(i + 1) % n]), m = at(e, e.len / 2, 0, 0), s = e.len > 9 ? (face2 ? (face2[0] - m[0]) * e.nw[0] + (face2[1] - m[2]) * e.nw[2] : e.n[1] * 50) * 0.02 + Math.min(e.len, 40) * 0.1 : -1e9; if (s > bs) { bs = s; best = e; } } if (!best) return; const w = Math.min(best.len * 0.8, 34), h = w / 4; plain(best, best.len / 2 - w / 2 - 0.6, best.len / 2 + w / 2 + 0.6, y - h * 0.15, y + h * 1.1, 0.3, L.B1[0], 3, DARK); board(best, best.len / 2, y, w, h, 0.45, rc); };

    // ---- what stands where ----
    // (the boulevard's washes: of all that stand within 210 m at least two in five are violet, magenta or blue, never amber alone)
    const hueOf = (it, k) => { const me = placed[placed.length - 1]; if (dry) { const n = [0, 0, 0]; let all = 0, cool = 0; for (const q of placed) if (q !== me && q.wk != null && (q.x - it.x) ** 2 + (q.z - it.z) ** 2 < 44100) { all++; if (q.wk > 5 && q.wk < 9) { cool++; n[q.wk - 6]++; } } if (all && cool < all * 0.4) k = 6 + n.indexOf(Math.min(...n)); } return (me.wk = k); };
    const placed = []; let face2 = null, nb = 0; const pal = PAL[city], LP = []; if (o.tr) for (let i = 0; i < o.tr.N; i += Math.max(1, Math.round(30 / (o.tr.ds || 4)))) LP.push(o.tr.x[i], o.tr.y[i]);
    // A low block on a plot of more than some 60 by 60 m is two or three volumes of different height, the last of them short, and a
    // walled service yard in the corner it leaves: at the back, on the side with no street if there is one
    const rows = []; for (const q of list) {
      if (!(q.use === 'lowrise' || q.use === 'retail' || q.use === 'mall') || Math.min(q.w, q.d) < 48 || q.w * q.d < 3600) { rows.push(q); continue; }
      const g = U.rng((q.seed | 0) * 7 + 3), rd = q.road || [1, 1, 1, 1], c0 = Math.cos(q.a || 0), s0 = Math.sin(q.a || 0), yr = !rd[1] === !rd[3] ? g() < 0.5 : !rd[1], hw = q.w / 2, hd = q.d / 2, st = q.use === 'mall' ? 5 : 3.2, kin = {}, n = q.w > 74 && g() < 0.65 ? 3 : 2;
      // (local x to the right, z to the front; mir: the yard on the left. m: the wall's own set-back, taken off again where two volumes meet)
      const sub = (x0, x1, z0, z1, h, road, use = q.use, k = 0) => { if (!yr) { const t = x0; x0 = -x1; x1 = -t; road = [road[0], road[3], road[2], road[1]]; } const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2; rows.push(Object.assign({}, q, { x: q.x + cx * c0 - cz * s0, z: q.z + cx * s0 + cz * c0, w: x1 - x0, d: z1 - z0, h, use, road, kin, seed: (q.seed | 0) + 101 * (k + 1), near: q.near + (k ? hd * 0.6 : 0) })); };
      const R = yr ? rd : [rd[0], rd[3], rd[2], rd[1]], m = 1, z1 = hd - q.d * (0.5 + 0.12 * g()), x1 = -hw + q.w * (0.4 + 0.2 * g()), up = g() < 0.5 ? 1 : -1, hb = Math.max(4.6, q.h + (q.h < 9 ? 1 : up) * st), hf = q.h;
      if (n === 3) { const xs = -hw + q.w * (0.45 + 0.2 * g()), hs = Math.max(4.6, hf + (hf < 9 || up < 0 ? st : -st)); sub(-hw, xs + m, z1 - m, hd, hf, [R[0], 0, 0, R[3]]); sub(xs - m, hw, z1 - m, hd, hs, [R[0], R[1], 0, 0], q.use, 2); } else sub(-hw, hw, z1 - m, hd, hf, [R[0], R[1], 0, R[3]]);
      sub(-hw, x1 + m, -hd, z1 + m, hb, [0, 0, R[2], R[3]], q.use, 1); sub(x1, hw, -hd, z1, 3, [0, R[1], R[2], 0], 'yard', 3); rows[rows.length - 1].inn = yr ? 3 : 1;
    }
    for (it of rows) {
      if ((++nb & 3) === 0) yield 'big city buildings';
      const w = it.w, d = it.d, h = it.h, use = it.use, era = it.era | 0, road = it.road || [1, 1, 1, 1]; if (w < 5 || d < 5) continue;
      r = U.rng((it.seed | 0) * 13 + 7); ca = Math.cos(it.a || 0); sa = Math.sin(it.a || 0); seed = Math.floor(r() * 250); lod = it.near < NEAR ? 0 : it.near < MID ? 1 : 2; H0 = h; wash = null; stats.b++; rr = U.rng((it.seed | 0) * 31 + 5); roofC = ROOF[city][Math.floor(rr() * ROOF[city].length)]; { const k = 0.85 + rr() * 0.25; roofC = roofC.map(v => v * k); }
      const CS = (lod < 2 ? 280 : 700) * (lite ? 1.7 : 1), key = (lod < 2 ? 'n' : 'f') + Math.floor(it.x / CS) + ',' + Math.floor(it.z / CS); cur = chunks.get(key); if (!cur) chunks.set(key, cur = new Buf());
      const SC = lite ? 1000 : 600, sk = Math.floor(it.x / SC) + ',' + Math.floor(it.z / SC); sg = signs.get(sk); if (!sg) signs.set(sk, sg = { p: [], n: [], u: [], s: [], i: [] });
      let bd = 1e12; face2 = null; for (let i = 0; i < LP.length; i += 2) { const q = (LP[i] - it.x) ** 2 + (LP[i + 1] - it.z) ** 2; if (q < bd) { bd = q; face2 = [LP[i], LP[i + 1]]; } }
      { let s = 0; const R = Math.max(w, d) / 2; for (let i = 0; i < 8; i++) { const g = i * Math.PI / 4, c = Math.cos(g), q = Math.sin(g); let m = 0; for (const t of [14, 26, 42]) { const hh = roofAt(it.x + c * (R + t), it.z + q * (R + t)); m = Math.max(m, hh / Math.hypot(hh, t)); } s += m / 8; } sky = { a: clamp(1 - 0.6 * s, 0.5, 1), h: Math.min(60, 14 + 60 * s) }; }
      // colour, glass and front unlike every neighbour's
      let ci, ti, sty; const near = placed.filter(q => (q.x - it.x) ** 2 + (q.z - it.z) ** 2 < (110 + Math.max(w, d) / 2) ** 2);
      const T2 = dry ? [1, 3, 5, 6, 3, 4, 7] : [1, 2, 6, 7, 4, 1, 0], ST = h > 34 ? (use === 'office' ? ['box', 'round', 'step', 'cham', 'twin', 'slab'] : use === 'flats' ? ['slab', 'twin', 'step', 'slab'] : dry ? ['arc', 'Y', 'slab', 'twin', 'arc', 'round'] : ['slab', 'round', 'twin', 'step', 'arc']) : ['box'];
      for (let t = 0; t < 8; t++) { ci = Math.floor(r() * pal.length); ti = T2[Math.floor(r() * T2.length)]; sty = ST[Math.floor(r() * ST.length)]; if (!near.some(q => q.ci === ci || (q.sty === sty && q.ti === ti))) break; }
      if (it.kin) { if (it.kin.ci == null) it.kin.ci = ci; else if (use === 'mall' || r() < 0.5) ci = it.kin.ci; }
      placed.push({ x: it.x, z: it.z, ci, ti, sty }); const kc = 0.9 + r() * 0.16, col = pal[ci].map(v => v * kc), pc = r() < 0.5 ? col.map(v => Math.min(0.7, v * 1.15)) : dry ? BRONZE : STEEL, wc = WASH[city][hueOf(it, Math.floor(r() * WASH[city].length))];
      const m = Math.min(1, w * 0.04), a = -w / 2 + m, b = w / 2 - m, c = -d / 2 + m, e0 = d / 2 - m, W = b - a, D = e0 - c, share = lite ? 1 : r() < (dry ? 0.25 : 0.1) ? 0 : r() < (dry ? 0.7 : 0.6) ? 1 : 2;
      const recF = v => road.map((q, i) => q && (i % 2 ? W : D) > 24 && r() < v ? (dry && i === 0 && (use === 'hotel' || use === 'casino') && D > 40 ? 7 : 3) : 0);
      const lp = Math.floor(r() * 3); let lowTop = 0;
      if (use === 'yard') {
        // the wall and its gate on the outer sides, a dock's canopy, containers and bins along the building
        const po = rectP(-w / 2, w / 2, -d / 2, d / 2), wl = r() < 0.5 ? CONC : col; for (let i = 1; i < 4; i++) if (i !== it.inn) { const e = edge(po[i], po[(i + 1) % 4]), f = edge(po[(i + 1) % 4], po[i]), g0 = e.len * 0.5 - 3.5, g1 = g0 + 7;
          for (const [u0, u1] of [[1, g0], [g1, e.len - 1]]) if (u1 - u0 > 1) { plain(e, u0, u1, 0, 2.7, -1, L.B0[0], 3, wl); plain(f, e.len - u1, e.len - u0, 0, 2.7, 1.2, L.B0[0], 3, wl); level2(e, u0, u1, 2.7, -1.2, -1, true, L.T0, 3, CONC, 0.9); }
          plain(e, g0, g1, 0.1, 2.3, -1.1, L.V[0], 3, STEEL); plain(f, e.len - g1, e.len - g0, 0.1, 2.3, 1.1, L.V[0], 3, STEEL); }
        if (lod < 2) { box(-w * 0.3, w * 0.25, d / 2 - 4, d / 2 - 0.2, 4.1, 4.5, L.T0, STEEL, L.B3[0]); const cc = [[0.45, 0.13, 0.08], [0.1, 0.22, 0.36], [0.5, 0.5, 0.48], [0.13, 0.27, 0.18]]; for (let i = 0; i < (lod ? 3 : 6); i++) { const lng = r() < 0.5, x = -w / 2 + 3 + r() * Math.max(1, w - 16), z = -d / 2 + 3 + r() * Math.max(1, d - 16), k = r(); if (k < 0.7) box(x, x + (lng ? 6.1 : 2.4), z, z + (lng ? 2.4 : 6.1), 0, 2.6, L.V[0], cc[Math.floor(r() * 4)], L.V[0]); else box(x, x + 2, z, z + 1.4, 0, 1.4, L.B1[0], [0.12, 0.2, 0.15]); } }
        continue;
      }
      if ((use === 'hotel' || use === 'casino' || use === 'office' || use === 'flats') && h > 24 && Math.min(W, D) > 13) {
        const small = Math.min(W, D) < 26 || W * D < 1100, gf = use === 'flats' ? 5 : 6, ph = small ? gf + 4 : clamp((use === 'casino' ? 15 : 10) + r() * 9, gf + 4, h * 0.4), pt = gf + Math.max(4, Math.round((ph - gf) / 4) * 4) + 0.7;
        // the podium's upper floors: car decks, stone and glass, metal with screens
        const pk = r(), pcol = r() < 0.5 ? col : pal[(ci + 3) % pal.length], uk = use === 'flats' ? 0 : pk < 0.3 ? 0 : pk < 0.62 ? 1 : 2, lets = use === 'hotel' || use === 'casino' ? letter() : null; wash = null;
        const upW = dry && use !== 'office' ? { c: wc, k: 0.75, L: 8, y0: gf + 0.7 } : null;
        const es = podium(a, b, c, e0, gf, pt, { rec: small ? [0, 0, 0, 0] : recF(dry ? 0.75 : 0.7), lobby: use === 'flats' ? -1 : lp, mix: use === 'office' ? 0.25 : dry ? 0.12 : 0.35, col: pcol, cc: r() < 0.5 ? [0.3, 0.28, 0.26] : pcol, fc: r() < 0.4 ? DARK : pc, up: (i, e, st) => uk === 0 ? { s: 'C', col: pcol, room: 3, share: 3, wash: null } : uk === 1 ? { s: era === 2 ? 'G0' : 'G3', col: pcol, tint: ti, share: 2, room: 0, fin: st ? 6 : 0, wash: upW } : { blank: r() < 0.5 ? L.B1 : dry ? L.B2 : L.B3, col: pcol, wash: upW || { c: wc, k: 0.35, L: 8, y0: gf + 0.7 } } });
        for (let i = 0; i < 4; i++) if (road[i] && es[i].len > 18) {
          const e = es[i], ph2 = pt - gf - 1.6; if (dry && use !== 'office' && r() < (i === 0 ? 0.95 : 0.5)) { const sh = Math.min(ph2, e.len * 0.22), sw = sh * 2, u = e.len * (0.25 + r() * 0.5); screen(e, uk === 2 ? e.len - sw / 2 - 1 : clamp(u, sw / 2 + 1, e.len - sw / 2 - 1), gf + 1.2, sw, sh, SG.screen(cnt('S', 8))); const lw = uk === 2 ? Math.min(e.len * 0.4, 20) : Math.min(e.len - sw - 6, 22); if ((uk === 2 ? e.len > sw + lw + 8 : e.len > sw + 24) && lets) { const lu = uk === 2 ? e.len - sw - lw / 2 - 2.6 : u > e.len / 2 ? lw / 2 + 2 : e.len - lw / 2 - 2; words(e, lu, gf + 1.4 + Math.max(0, ph2 - lw / 4) / 2, lw, lets, uk > 0); } }
          else if (lets || r() < 0.35) { const lw = Math.min(e.len * 0.4, 16); words(e, uk === 2 ? e.len - lw / 2 - 1.2 : e.len * (0.3 + 0.4 * r()), gf + 1.4, lw, lets || letter(), uk > 0); }
          if (!dry && uk !== 2 && r() < 0.8) hedge(e, 0.5, e.len - 0.5, pt + 0.6, 0.0, 1.6); if (dry && uk && r() < 0.5) { glow(e, 0, e.len, pt + 0.75, pt + 1.0, 0.18, wc); }
        }
        // the tower, set back from the streets, its long side to the front
        const ins = small ? 0.6 : clamp(Math.min(W, D) * 0.1, 2.5, 9), TT = use === 'office' ? 46 : 24; let ta = a + ins, tb = b - ins, tc = c + ins, td = e0 - ins; const TW = tb - ta, TD = td - tc;
        if (use !== 'office' && sty !== 'Y') { if (TW >= TD) { const t = Math.min(TD, sty === 'arc' ? TT * 2 : TT), q = tc + (TD - t) * (r() < 0.6 ? 0.25 : r()); tc = q; td = q + t; } else { const t = Math.min(TW, sty === 'arc' ? TT * 2 : TT), q = ta + (TW - t) * r(); ta = q; tb = q + t; } if (sty !== 'arc' && Math.max(tb - ta, td - tc) > 120) { if (tb - ta > 120) { ta += (tb - ta - 120) / 2; tb = ta + 120; } } }
        else if (use === 'office') { if (TW > 58) { const q = (TW - 58) * r(); ta += q; tb = ta + 58; } if (TD > 50) { const q = (TD - 50) * r(); tc += q; td = tc + 50; } }
        const hw = dry && (use === 'hotel' || use === 'casino'), wa = hw ? upLight(r(), r(), r(), h - pt, wc, pt) : !dry && r() < 0.4 ? { c: wc, k: 0.45, L: Math.min(40, (h - pt) * (0.2 + r() * 0.3)), y0: pt } : null; wash = wa; const shH = lite ? 0 : r() < 0.55 ? 0 : 1;
        let k; const f = r();
        if (use === 'office') k = era === 2 ? { s: f < 0.6 ? 'G0' : 'G1', col: f < 0.3 ? DARK : pc, tint: ti, share, fin: r() < 0.35 ? 6 : 0, fc: r() < 0.5 ? WHITE : STEEL } : era === 1 ? { s: f < 0.5 ? 'G3' : f < 0.75 ? 'PO' : 'G0', col, tint: ti, share, dep: 0.25 } : { s: f < 0.7 ? 'G2' : 'PO', col, tint: 4, share, ledge: r() < 0.5, dep: 0.25 };
        else if (use === 'flats') k = r() < 0.6 ? { s: 'F', bal: [0, 2, 1, 0][Math.floor(r() * 4)], col, tint: 0, share: 1, end: { s: 'F', bal: null } } : { s: 'F', col, tint: 0, share: 1, dep: 0.2, end: { blank: L.B0 } };
        else k = era === 2 && (!dry || f < 0.45) ? { s: 'HG', col: f < (dry ? 0.15 : 0.5) ? DARK : pc, tint: ti, share: dry ? shH : share, room: 1, end: f < 0.5 ? { blank: L.B1, col: pc } : {} } : f < 0.4 ? { s: 'H', bal: f < 0.2 ? 0 : 1, col, tint: 0, share: dry ? shH : 1, end: { blank: era ? L.B2 : L.B0, bal: null } } : { s: 'H', col, tint: dry ? [3, 5, 4, 3][Math.floor(r() * 4)] : 4, share: dry ? shH : share, dep: 0.15, fin: r() < 0.5 ? 8 : 0, end: { blank: era ? L.B2 : L.B0, fin: 0 } };
        k.pc = pc;
        // (one tower in three of the bay has a garden floor half way up, open and lit)
        const gd = !dry && h > 70 && r() < 0.4 && sty !== 'Y' && sty !== 'step' ? Math.round((h - pt) * (0.35 + r() * 0.3) / 4) * 4 + pt : 0; let tops;
        if (gd) { tower(ta, tb, tc, td, pt, gd, k, 'box'); const q = 3; const p = rectP(ta + q, tb - q, tc + q, td - q); prism(p, gd, gd + 8, { skin: Object.assign({}, k, { s: 'G1', bal: null, fin: 0, share: 3, room: 2 }), par: 0, roof: null, col }); const op = rectP(ta + 1, tb - 1, tc + 1, td - 1); for (let i = 0; i < 4; i++) { const e = edge(op[i], op[(i + 1) % 4]); hedge(e, 1, e.len - 1, gd + 1, -0.6, 2.6); level2(e, 0, e.len, gd + 8, -3, 0, false, L.soffit, 3, WHITE, 0.5); if (lod < 2) for (let u = 3; u < e.len; u += 9) { plain(e, u - 0.4, u + 0.4, gd, gd + 8, -0.4, L.T0, 3, col); cheek(e, u + 0.4, gd, gd + 8, -1.2, -0.4, 1, L.T0, 3, col); cheek(e, u - 0.4, gd, gd + 8, -1.2, -0.4, -1, L.T0, 3, col); } } tops = tower(ta, tb, tc, td, gd + 8, h, k, 'box'); }
        else tops = tower(ta, tb, tc, td, pt, h, k, sty);
        const lc = dry ? (use === 'office' ? (r() < 0.4 ? [1, 0.9, 0.75] : null) : wc) : r() < 0.7 ? wc : null; crown(tops, k, lc);
        if (r() < (hw ? 0.6 : dry ? 0.25 : 0.14)) { const [p, y] = tops[tops.length - 1], c = hw ? TUBE[Math.floor(r() * TUBE.length)] : [1, 0.95, 0.88], n = p.length, y00 = gd ? gd + 8 : pt; let k = 0; for (let i = 0; i < n && k < 8; i++) { const e = edge(p[i], p[(i + 1) % n]), q = edge(p[(i + n - 1) % n], p[i]); if (e.len > 5 && e.t[0] * q.t[0] + e.t[1] * q.t[1] < 0.5) { k++; tubeUp(e, 0.3, y00, y, c); } } }
        if (hw || r() < (dry ? 0.5 : 0.3)) topSign(tops, h - Math.min(tops.L * 0.2, 9) - 1, lets || letter());
        if (hw && r() < 0.45 && road[0]) { const e = es[0]; blade(e, r() < 0.5 ? 2 : e.len - 2, 5.5 + gf * 0.2, 2.6, Math.min(pt + 6, 15), SG.blade(cnt('B', 8))); }
        if (!small) { const no = [ta, tb, tc, td], P = hw && rr() < 0.7 ? pool(a, b, c, e0, pt, no) : null; roofKit(a, b, c, e0, pt, P ? [Math.min(ta, P[0]), Math.max(tb, P[1]), Math.min(tc, P[2]), Math.max(td, P[3])] : no, 'pod'); }
      } else if (use === 'carpark') {
        const gf = 5, n = Math.max(1, Math.round((h - gf - 0.7) / 3)), top = gf + 0.7 + n * 3, cp = r() < 0.5 ? col : CONC, es = podium(a, b, c, e0, gf, top, { deck: true, rec: [0, 0, 0, 0], lobby: -1, col: cp, fc: pc, up: () => ({ s: 'C', col: cp, room: 3, share: 3 }) });
        const s = 5.5, sx = r() < 0.5 ? a : b - s; box(sx, sx + s, e0 - s, e0 + 0.4, 0, top + 4, L.B0[0], cp, L.roof); { const e = edge([sx, e0 + 0.4], [sx + s, e0 + 0.4]); cells(e, 1, s - 1, 3, top + 3, 0.02, [L.G1[0], 1], 3.5, 3, { col: STEEL, room: 2, share: 3 }); }
        if (es[0].len > 14) board(es[0], es[0].len / 2, top - 2.4, 10, 2.5, 0.5, letter()); if (lod < 2) for (let i = 0; i < 5; i++) { const x = a + 6 + r() * (W - 12), z = c + 6 + r() * (D - 12); box(x - 0.1, x + 0.1, z - 0.1, z + 0.1, top, top + 5, L.T0, STEEL); }
        // (long shades over the top deck's bays, on some)
        if (lod < 2 && dry && W > 26 && D > 26 && rr() < 0.6) { const n = Math.min(lod ? 3 : 5, Math.floor((D - 14) / 11)), dk = rr() < 0.5 ? [0.05, 0.06, 0.1] : [0.6, 0.58, 0.53]; for (let i = 0; i < n; i++) { const z = c + 5 + i * (D - 15) / n; box(a + 7, b - 7, z, z + 5, top + 2.7, top + 2.95, L.T0, dk, L.B3[0]); if (lod < 1) for (let x = a + 9; x < b - 8; x += 9) box(x - 0.09, x + 0.09, z + 2.4, z + 2.6, top, top + 2.7, L.T0, STEEL); } }
      } else if (use === 'site') {
        const n = Math.max(2, Math.round(h * 0.72 / 3.6)), y = n * 3.6, q = 3, p = rectP(a + q, b - q, c + q, e0 - q); prism(p, 0, y, { skin: { s: 'site', col: CONC, share: 0, room: 5 }, par: 0, col: CONC }); const cx = (a + b) / 2, cz = (c + e0) / 2; box(cx - 4, cx + 4, cz - 4, cz + 4, y, y + 6, L.B0[0], CONC);
        const po = rectP(a, b, c, e0); for (let i = 0; i < 4; i++) { const e = edge(po[i], po[(i + 1) % 4]); plain(e, 0, e.len, 0, 2.6, 0, L.B3[0], 3, [0.5, 0.52, 0.53]); if (road[i]) for (let u = 8; u < e.len - 5; u += 14) board(e, u, 0.5, 4, 2, 0.06, SG.spons(cnt('P', 8)), 1); }
        const X = a + 4, Z = c + 4, y1 = Math.max(h + 8, y + 16); box(X - 0.9, X + 0.9, Z - 0.9, Z + 0.9, 0, y1, L.site[0], [0.62, 0.42, 0.08]); const jl = Math.min(34, W * 0.9); box(X - 9, X + jl, Z - 0.6, Z + 0.6, y1, y1 + 1.3, L.V[0], [0.62, 0.42, 0.08]); box(X - 9, X - 6, Z - 1, Z + 1, y1 - 2.4, y1, L.B0[0], CONC); box(X - 0.4, X + 0.4, Z - 0.4, Z + 0.4, y1, y1 + 7, L.T0, [0.62, 0.42, 0.08]);
      } else if (use === 'civic') {
        const gf = 6, top = Math.max(gf + 4.7, Math.min(h, 40)), sc = era === 0 ? [0.42, 0.41, 0.38] : [0.58, 0.55, 0.49]; wash = { c: wc, k: 0.55, L: 18, y0: 0 }; podium(a, b, c, e0, gf, top, { rec: road.map((q, i) => q ? 4 : 0), lobby: era === 2 ? 2 : 1, mix: 0, col: sc, cc: sc, fc: sc, up: () => ({ s: era === 2 ? 'G0' : 'G3', col: sc, tint: 4, share: 1, fin: 4.5, fc: sc }) }); const ov = 0; box(a + 3 + ov, b - 3, c + 3, e0 - 3, top, top + 3.5, L.B2[0], sc, L.roof);
      } else {
        // shops, malls, motels and other low blocks
        const big = use === 'mall' || (use === 'casino' && h > 9), motel = use === 'hotel' || (use === 'flats') || (use === 'lowrise' && r() < (dry ? 0.35 : 0.25)), gf = big ? 6 : h < 6 ? Math.max(3.8, h - 1) : 5, fh = big ? 5 : 3.2, n = Math.max(0, Math.round((h - gf - 0.7) / fh)), top = n ? gf + 0.7 + n * fh : gf + 0.7, cl = letter(), ub = r(); lowTop = top; const lw = dry && r() < 0.8 ? { c: wc, k: 0.7, L: 6, y0: gf + 0.7 } : null;
        const es = podium(a, b, c, e0, gf, top, { rec: big ? recF(0.7) : !dry && r() < 0.6 ? road.map(q => q && Math.min(W, D) > 16 ? 2.5 : 0) : [0, 0, 0, 0], lobby: big ? lp : -1, mix: big ? 0.5 : 0, col, cc: r() < 0.5 ? col : WHITE, fc: r() < 0.35 ? DARK : pc, up: (i, e, st) => big ? (st && ub < 0.55 ? { s: 'G0', col: pc, tint: ti, share: 3, room: 2, fin: 6, wash: lw } : { blank: ub < 0.3 ? L.B1 : ub < 0.7 ? L.B3 : L.B2, col, wash: lw }) : motel ? { s: 'H', bal: r() < 0.6 ? 1 : 2, col, tint: 0, share: 1, wash: null } : ub < 0.35 ? { s: 'G2', col, tint: 4, share: 1, dep: 0.2, wash: lw } : ub < 0.75 ? { s: 'P', col, tint: 0, share: 1, room: 4, dep: 0.25, wash: lw } : { s: 'G3', col, tint: ti, share: 1, wash: lw } });
        for (let i = 0; i < 4; i++) if (road[i] && es[i].len > 9) { const e = es[i];
          if (big) { const bl = ub >= 0.55, sh = Math.min(top - gf - 1.6, e.len * 0.2), l2 = Math.min(e.len * 0.4, 18), sc = sh > 2.5 && (r() < 0.8 || bl), us = bl ? e.len - sh - 1 : clamp(e.len * (0.2 + 0.6 * r()), sh + 1, e.len - sh - 1); if (sc) screen(e, us, gf + 1.2, sh * 2, sh, SG.screen(cnt('S', 8))); if (!sc || e.len > sh * 2 + l2 + 6) words(e, bl ? e.len - (sc ? sh * 2 + 2 : 0.6) - l2 / 2 - 0.6 : us > e.len / 2 ? l2 / 2 + 1.5 : e.len - l2 / 2 - 1.5, top - l2 / 4 - 0.8, l2, cl, 1); }
          else if (r() < 0.55) { const l2 = Math.min(e.len * 0.6, 11); if (r() < 0.5 || top < gf + 2) { plain(e, e.len / 2 - l2 / 2 - 0.3, e.len / 2 + l2 / 2 + 0.3, top + 0.9, top + 1.1 + l2 / 4 + 0.2, 0.05, L.B3[0], 3, pc); board(e, e.len / 2, top + 1.05, l2, l2 / 4, 0.2, i ? letter() : cl); } else board(e, e.len / 2, gf + 0.9, l2 * 0.8, l2 * 0.2, 0.45, cl); }
          else if (r() < 0.6 && top > 9) blade(e, 1.2 + r() * (e.len - 2.4), 5.3, 1.6, Math.min(6.4, top - 4), SG.blade(cnt('B', 8))); if (!dry && r() < 0.4) hedge(e, 0.4, e.len - 0.4, top + 0.5, 0.05, 1.3); if (dry && r() < 0.35) glow(e, 0, e.len, top + 0.8, top + 1.0, 0.17, wc); }
        // a hoarding on some low roofs
        if (r() < (dry ? 0.3 : 0.15) && W > 12 && face2) { const e = es[0], u = e.len / 2, y = top + 2.4; for (const s of [-4, 0, 4]) box(a + u + s - 0.15, a + u + s + 0.15, e0 - 2.4, e0 - 2.1, top, y + 5.4, L.T0, STEEL); screen(e, u, y, 10.5, 5.25, r() < 0.5 ? SG.screen(cnt('S', 8)) : SG.spons(cnt('P', 8)), -1.6); }
      }
      if (lowTop) { plant(a + 1, b - 1, c + 1, e0 - 1, lowTop, 1, W * D > 500 && W > 14 && D > 14); roofKit(a, b, c, e0, lowTop, W * D > 500 ? [(a + b) / 2 - 7, (a + b) / 2 + 7, (c + e0) / 2 - 5.5, (c + e0) / 2 + 5.5] : null, use); }
    }
    yield 'big city meshes';
    const mat = C.material(lite), out = [], SH = F1.R3Shadow;
    for (const b of chunks.values()) { meshesOf(b, mat, out); yield 'big city chunk'; }
    for (const s of signs.values()) if (s.i.length) { const g = new THREE.BufferGeometry(), P = new Float32Array(s.p); g.setAttribute('position', new THREE.BufferAttribute(P, 3)); g.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(s.n), 3)); g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(s.u), 2)); g.setAttribute('aSg', new THREE.BufferAttribute(new Float32Array(s.s), 1)); g.setIndex(s.i); bound(g, P); const m = new THREE.Mesh(g, C.signMat(gfx)); m.castShadow = false; m.receiveShadow = false; m.userData.noSplit = true; m.userData.noProxy = true; m.userData.bcSign = 1; out.push(m); }
    if (SH) for (const h of hulls.values()) {
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(h.p, 3)); g.setIndex(h.i); g.computeBoundingSphere();
      const m = new THREE.Mesh(g, C.hullMat || (C.hullMat = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide, colorWrite: false, depthWrite: false })));
      m.castShadow = true; m.receiveShadow = false; m.layers.set(SH.SHADOW_ONLY); m.userData.noSplit = true; m.userData.noProxy = true; m.userData.shadowProxy = true; out.push(m);
    }
    for (const m of out) { m.name = m.userData.city ? 'bigHouses' : m.userData.shadowProxy ? 'bigHulls' : 'bigSigns'; if (lite && m.userData.city) m.onBeforeRender = C.envHook; o.root.add(m); }
    C.stats = Object.assign(stats, { chunks: chunks.size, signs: signs.size, hulls: hulls.size, ms: Math.round(performance.now() - t0), MB: +(stats.q * 4 * 40 / 1048576).toFixed(1) });
    return out;
  };
  F1.BigCity = C;
})(typeof window !== 'undefined' ? window : globalThis);
