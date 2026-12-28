// The buildings of a town circuit (2026-12-22, owner: "overhaul the city buildings too, do it ur own realistic way
// based on monaco"). Measured from photographs of the streets the race runs on: most of Monaco is 1960s to 80s flats,
// each floor a slab and a balustrade standing 1.2 to 1.8 m in front of a recessed glass wall, closed at the ends by a
// blank gable with a column or two of windows; between them the Belle Epoque blocks, tall french windows in moulded
// surrounds, shutters, iron balconies on alternate bays, a cornice and a tiled roof; on top a floor set back behind a
// planted terrace, lift housings, chimneys.
//
// Every building is real geometry at every distance (slabs, balustrades, recessed walls: a few hundred triangles), so
// nothing changes shape as the car comes near. One material draws them all, from two texture arrays
// (tools/city_cells.py): a layer is one bay by one floor, and every bay and floor picks its own, so no tile repeats.
// What geometry this light cannot hold the shader works out:
//   the sun's shade of a slab on the wall behind it, and of the balustrade, exactly, at any distance and any hour;
//   the sky a wall sees under its slab and between the houses opposite (worked out here from the town's own heights);
//   what stands behind a railing (the ray is followed to the wall, floor or ceiling behind it, so an iron
//   balustrade needs no transparency and no sorting); the rooms behind clear glass.
// The sun's shadow on everything else is cast by plain boxes inside the walls, a few triangles a building.
//
// A quad's data, 36 bytes a corner: cUv (bays, floors), cT the wall's reflectance (its square root) and in w how much
// sky it sees, cA (first layer, layers to pick from, seed, kind), cB (bay width / 0.05, floor height / 0.025,
// depth / 0.02, balustrade). Kinds: 0 a wall of cells, 1 a balcony's front (slab edge and balustrade), 2 a tiling
// surface, 3 a balustrade seen side on or against the sky.
//   F1.R3City.buildG(tr, W2, { gfx, root })  (a generator: yields while it builds)
(function (G) {
  'use strict';
  const F1 = G.F1, THREE = G.THREE;
  if (!F1 || !THREE) return;
  const C = {}, U = F1.U, SLAB = 0.24, GF = 4.6;
  // the layers' order: tools/city_cells.py (LAY)
  const L = { A: [0, 8], B0: [8, 2], B1: [10, 2], B2: [12, 4], C0: [16, 4], C1: [20, 4], D: [24, 6], E: [30, 2], F: [32, 2], T0: 40, tile: 41, flat: 42, leaf: 43, cloth: 44, stripe: 45, stone: 46, S: [48, 8] };
  C.L = L;

  // ---------- the texture arrays ----------
  const one = () => { const t = new THREE.DataArrayTexture(new Uint8Array([200, 196, 188, 255]), 1, 1, 1); t.needsUpdate = true; return t; };
  const CU = C.U = { cyC: { value: null }, cyD: { value: null }, cyL: { value: null }, cyEnv: { value: null }, cyCube: { value: new THREE.Vector3(1 / 768, 1 / 512, 7) }, cyLit: { value: 0.45 }, cyNt: { value: new THREE.Vector3(1, 1, 0) }, cyAcc: { value: null } };
  // the lite presets read one small array (city_cells_l: 256 pixels, the occlusion and the panes' sheen drawn in),
  // the others colour and relief
  // (Medium: the colour at half size too, js/r3-textures.js T.array: 9 MB of video memory for 23)
  let lev = null, loadP = null;
  C.load = lv => lev === lv ? loadP : (lev = lv, loadP = (async () => {
    if (lv === 'l') { CU.cyL.value = one(); CU.cyL.value = await F1.R3T.array('city_cells_l'); return; }
    if (!CU.cyC.value) { CU.cyC.value = one(); CU.cyD.value = one(); }
    const [c, d] = await Promise.all([F1.R3T.array('city_cells_c', lv === 'm' ? 1 : 0), F1.R3T.array('city_cells_d')]);
    if (lev !== lv) return; CU.cyC.value = c; CU.cyD.value = d;
  })().catch(e => console.warn('Slipstream: city cells', e)));
  C.usable = () => !!(F1.R3T && F1.R3T.array && F1.R3T.compressed() && F1.AssetsK && F1.AssetsK.city_cells_l && !G.__oldCity);

  // ---------- the material ----------
  // shutters, awnings and shop signs: the colours one meets there, all weathered
  const ACC = ['#5d6b57', '#8a8d88', '#6e5a48', '#c9c5ba', '#4f5d66', '#6f453b', '#b8a27a', '#39463c'];
  const SL = SLAB.toFixed(2);
  const VERT = 'attribute vec2 cUv; attribute vec4 cT, cA, cB; varying vec2 vCu; varying vec4 vCt; flat varying vec4 vCa, vCb; flat varying vec3 vCn, vCx;\n';
  const FRAG = `precision highp sampler2DArray;
uniform sampler2DArray cyC, cyD; uniform float cyLit; uniform vec3 cyNt; uniform vec3 cyAcc[8];
varying vec2 vCu; varying vec4 vCt; flat varying vec4 vCa, vCb; flat varying vec3 vCn, vCx;
float cyH(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
float cyShopK() { return max(step(47.5, vCa.x), step(0.001, cyNt.z) * step(23.5, vCa.x) * step(vCa.x, 29.5)); }   // (a shop's front; where cyNt says so the six fronts with a trade too)
// what the lighting needs of this point, set by cyMain
vec3 cyN = vec3(0.0, 0.0, 1.0), cyEm = vec3(0.0); float cyR = 0.86, cyAO = 1.0, cyOpen = 1.0, cyGl = 0.0, cyFront = 0.0, cyY = 0.0, cyDp = 0.0, cyFh = 3.0, cyBal = 9.0, cyIn = 0.0;
// one cell of a wall, p in bays and floors: the reflectance, normal, occlusion, surface, glass
struct CyS { vec3 c; vec2 n; float ao, m, gl; };
CyS cyCell(vec2 p, vec2 dx, vec2 dy, vec3 wall, vec3 acc) {
  CyS s; vec2 id = floor(p), f = p - id; float h = cyH(id + vCa.z * vec2(1.37, 2.11)), lay = vCa.x + min(floor(h * vCa.y), vCa.y - 1.0); vec2 fl = vec2(1.0);
  // (every other bay mirrored, by chance)
  if (vCa.y > 1.5 && vCa.x < 24.0 && fract(h * 7.31) > 0.5) { f.x = 1.0 - f.x; fl.x = -1.0; }
  vec4 c = textureGrad(cyC, vec3(f, lay), dx * fl, dy * fl), d = textureGrad(cyD, vec3(f, lay), dx * fl, dy * fl);
  s.c = c.rgb * mix(vec3(1.0), wall * 1.25, c.a) * mix(vec3(1.0), acc * 1.3, smoothstep(0.62, 0.95, d.a)); s.m = d.a;
  s.n = (d.xy * 2.0 - 1.0) * fl; s.ao = d.b; s.gl = 1.0 - smoothstep(0.3, 0.42, d.a);
  return s;
}
// the room behind clear glass, by interior mapping: v the view ray in the wall's frame (right, up, in). Its walls take
// what daylight comes in through the window; a share of the rooms have a lamp on.
vec3 cyRoom(vec2 p, vec3 v, float W, float H, float clear, float dist, inout vec3 c) {
  vec2 id = floor(p), f = p - id; id += vCa.z * vec2(3.1, 1.7);
  vec3 d = vec3(v.x / W, v.y / H, max(v.z, 0.02) / 4.2); d += vec3(1e-4) * (step(0.0, d) * 2.0 - 1.0); vec3 o = vec3(f, 0.0), tv = (step(0.0, d) - o) / d;
  float t = min(tv.x, min(tv.y, tv.z)), r1 = cyH(id), r2 = cyH(id + 7.3), r3 = cyH(id + 13.1);
  vec3 h = o + d * t, w = mix(vec3(0.6, 0.55, 0.46), vec3(0.45, 0.48, 0.5), r1), rc;
  if (t == tv.z) { rc = w * 0.9 * (1.0 - 0.45 * step(abs(h.x - 0.3 - r2 * 0.4), 0.12) * step(h.y, 0.68)); rc = mix(rc, vec3(0.25, 0.28, 0.33) * (0.6 + r3), step(abs(h.x - 0.72 + r2 * 0.3), 0.09) * step(abs(h.y - 0.55), 0.1) * step(r1, 0.6)); }
  else if (t == tv.y) rc = d.y < 0.0 ? mix(vec3(0.26, 0.17, 0.1), vec3(0.4, 0.38, 0.35), r2) : vec3(0.74, 0.73, 0.7);
  else rc = w * 0.8;
  rc *= 1.0 - 0.5 * step(h.z, 0.98) * step(0.66, h.z) * step(h.y, 0.3) * step(r3, 0.7);
  float near = smoothstep(190.0, 110.0, dist);
  rc = mix(vec3(0.3), rc, near) * (1.0 - 0.62 * mix(0.6, h.z, near));
  // (a window lets a few per cent of the sky's light reach the back of a room)
  c = mix(c, rc * 0.17, clear);
  // (its lamp, hung or standing, in front of the back wall; shops keep their windows lit)
  float shop = cyShopK(); vec2 lq = abs(h.xy - vec2(0.3 + 0.4 * r1, r2 > 0.5 ? 0.78 : 0.44)) * vec2(W, H); float lamp = t == tv.z ? near * (1.0 - shop) * 4.0 * smoothstep(0.03, 0.0, max(lq.x - 0.16 + lq.y * 0.3, lq.y - 0.11)) : 0.0;
  // (goods on shelves, softened with distance)
  if (shop > 0.5 && t == tv.z) { vec2 g = h.xy * vec2(W * 2.2, H * 2.0), gf = abs(fract(g) - 0.5); rc *= mix(0.62, (0.25 + 0.9 * cyH(floor(g) + id)) * (1.0 - 0.7 * step(0.42, gf.y)), smoothstep(90.0, 40.0, dist)); }
  return (rc + lamp) * step(1.0 - mix(cyLit, 0.85, shop), r3) * mix(mix(vec3(1.0, 0.72, 0.42), vec3(1.0, 0.84, 0.64), shop), vec3(0.95, 0.9, 0.8), r2) * (0.6 + 0.8 * r1) * mix(0.3, 0.8, shop);
}
void cyMain(vec3 wp, inout vec3 col) {
  float kind = vCa.w, lay = vCa.x, bal = mod(vCb.w, 16.0); vec3 N = vCn, T = vCx, B = cross(N, T), vd = wp - cameraPosition; float dist = length(vd); vd /= dist;
  vec3 wall = vCt.rgb * vCt.rgb, acc = cyAcc[int(mod(vCa.z, 8.0))], pale = vec3(0.66, 0.645, 0.61), dirt = vec3(1.0); vec2 dx = dFdx(vCu), dy = dFdy(vCu), n = vec2(0.0);
  float W = vCb.x * 0.05, H = vCb.y * 0.025, D = vCb.z * 0.02; cyOpen = vCt.a; cyAO = vCt.a; cyFh = H; cyDp = D; cyFront = 1.0;
  // (rain and soot: broad patches and streaks, by the place in the town, so no two walls weather alike)
  if (abs(N.y) < 0.5) dirt = mix(vec3(0.84, 0.815, 0.775), vec3(1.03), smoothstep(0.12, 0.7, texture(cyC, vec3(dot(wp, T) * 0.085 + vCa.z * 0.37, wp.y * 0.06, 47.0)).r));
  if (kind < 0.5) {
    CyS s = cyCell(vCu, dx, dy, wall * dirt, acc); col = s.c; n = s.n; cyGl = s.gl; cyAO *= s.ao; cyFront = 0.0; cyY = fract(vCu.y) * H; cyBal = bal;
    float clear = 1.0 - smoothstep(0.06, 0.2, s.m); if (clear > 0.01) { cyEm = cyRoom(vCu, vec3(dot(vd, T), vd.y, -dot(vd, N)), W, H, clear, dist, col) * clear; cyIn = clear; }
    cyEm += col * s.gl * (1.0 - clear) * step(1.0 - cyLit, cyH(floor(vCu) + vCa.z * vec2(3.1, 1.7) + 13.1)) * vec3(0.3, 0.21, 0.12);
  } else if (kind < 1.5) {
    // a balcony's front: the slab's edge, then the balustrade, and through it and over it whatever stands behind
    // (near the lap the quad is the slab and the balustrade alone; further off it covers the whole floor, the open
    // part followed back the same way, so the depth is there without the geometry)
    float n0 = floor(vCu.y + ${SL} / H), y = (vCu.y - n0) * H;
    if (y < 0.0) col = mix(wall, pale, 0.45) * dirt * (1.0 - 0.3 * smoothstep(0.75, 1.0, -y / ${SL}));
    else {
      vec2 q = vec2(vCu.x * W / 2.4, y), qx = vec2(dx.x * W / 2.4, dx.y * H), qy = vec2(dy.x * W / 2.4, dy.y * H);
      vec4 c = textureGrad(cyC, vec3(q, 34.0 + bal), qx, qy), d = textureGrad(cyD, vec3(q, 34.0 + bal), qx, qy);
      vec3 rc = bal == 2.0 || bal == 5.0 ? c.rgb * mix(wall, pale, 0.35) * 1.25 * dirt : c.rgb, bc = wall * 0.3; float cv = c.a * step(y, 1.0); n = d.xy * 2.0 - 1.0; cyGl = (bal == 3.0 || bal == 4.0) && y < 1.0 ? 1.0 - smoothstep(0.3, 0.42, d.a) : 0.0;
      if (cv < 0.995) {
        float vn = max(-dot(vd, N), 0.03), t = D / vn, ut = dot(vd, T) / W, Hc = H - ${SL}, ba; vec2 bn = vec2(0.0);
        // (a divider between two flats, every second bay, closer than the wall)
        float td = vCb.w > 15.5 ? ((ut > 0.0 ? ceil(vCu.x * 0.5) : floor(vCu.x * 0.5)) * 2.0 - vCu.x) / (abs(ut) < 1e-4 ? 1e-4 : ut) : 1e3; bool dv = td < t; t = min(t, td); float y2 = y + vd.y * t;
        if (y2 > Hc) { bc = vec3(0.6, 0.58, 0.54); ba = 0.42; }
        else if (y2 < 0.0) { bc = vec3(0.34, 0.31, 0.27); ba = 0.5; }
        else if (dv) { bc = pale; ba = 0.45; }
        else {
          vec2 p2 = vec2(vCu.x + dot(vd, T) * t / W, n0 + y2 / H); CyS s = cyCell(p2, dx, dy, wall * dirt, acc); bc = s.c; bn = s.n; float cl = 1.0 - smoothstep(0.06, 0.2, s.m), hh = Hc - y2;
          if (cl > 0.01) cyEm = cyRoom(p2, vec3(dot(vd, T), vd.y, vn), W, H, cl, dist, bc) * cl * (1.0 - cv);
          ba = s.ao * mix(0.25, 0.92, hh / sqrt(hh * hh + D * D)); cyGl = max(cyGl, s.gl * (1.0 - cv) * 0.6);
        }
        cyY = clamp(y2, 0.0, Hc); cyBal = bal; cyFront = cv; cyIn = dv ? 0.8 * (1.0 - cv) : cyIn; cyAO *= mix(ba, 1.0, cv); n = mix(bn, n, cv);
        // (tinted glass takes its colour out of what stands behind it)
        if (y < 1.0) { if (bal == 3.0) bc *= vec3(0.78, 0.84, 0.82); if (bal == 4.0) bc *= vec3(0.5, 0.42, 0.36); }
      }
      col = mix(bc, rc, cv);
    }
  } else if (kind < 2.5) {
    vec4 c = textureGrad(cyC, vec3(vCu, lay), dx, dy), d = textureGrad(cyD, vec3(vCu, lay), dx, dy);
    col = c.rgb * mix(vec3(1.0), wall * 1.25, c.a) * mix(dirt, vec3(1.0), step(42.5, lay)) * mix(vec3(1.0), acc * 1.3, smoothstep(0.62, 0.95, d.a)); n = d.xy * 2.0 - 1.0; cyAO *= d.b;
  } else {
    vec4 c = texture(cyC, vec3(vCu.x * W / 2.4, max(vCu.y, 0.0), 34.0 + bal)); vec3 rc = bal == 2.0 || bal == 5.0 ? c.rgb * wall * 1.25 : c.rgb;
    col = vCu.y < 0.0 ? mix(wall, pale, 0.45) : mix(wall * 0.45, rc, c.a);
  }
  cyR = mix(0.86, 0.06, cyGl);
  cyN = normalize(N + (T * n.x + B * n.y) * (1.0 - smoothstep(60.0, 260.0, dist) * 0.6));
}
// the sun at this point: under the slab above, over the balustrade in front
float cySun(vec3 Lw) {
  if (vCa.w > 1.5 || cyDp < 0.05) return 1.0 - cyIn;
  float ln = max(dot(Lw, vCn), 1e-3), k = cyDp * Lw.y / ln, pw = 0.04 + 0.012 * cyDp / ln, s = smoothstep(-pw, pw, cyFh - ${SL} - cyY - k);
  float cov = cyBal < 0.5 ? 0.24 : cyBal < 1.5 ? 0.34 : cyBal < 2.5 ? 0.6 : cyBal < 3.5 ? 0.18 : cyBal < 4.5 ? 0.62 : cyBal < 5.5 ? 0.86 : 0.0;
  s *= 1.0 - cov * (1.0 - smoothstep(1.0 - pw, 1.0 + pw, cyY + k));
  return mix(s, 1.0, cyFront) * (1.0 - cyIn);
}
`;
  // The lite presets (integrated graphics): Lambert light, two reads of one array, four of the shadow map, the sky's
  // light worked out at the corners. The slabs' shade and what stands behind a balustrade are kept: they are what
  // makes the fronts deep.
  const VERT_L = `uniform sampler2D cyEnv; uniform vec3 cyCube; varying vec3 vCi;
#define ENVMAP_TYPE_CUBE_UV
#define CUBEUV_TEXEL_WIDTH cyCube.x
#define CUBEUV_TEXEL_HEIGHT cyCube.y
#define CUBEUV_MAX_MIP cyCube.z
#include <cube_uv_reflection_fragment>
`;
  const FRAG_L = `precision highp sampler2DArray;
uniform sampler2DArray cyL; uniform float cyLit; uniform vec3 cyNt; uniform vec3 cyAcc[8];
varying vec2 vCu; varying vec4 vCt; flat varying vec4 vCa, vCb; flat varying vec3 vCn, vCx; varying vec3 vCi;
float cyH(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
float cyShopK() { return max(step(47.5, vCa.x), step(0.001, cyNt.z) * step(23.5, vCa.x) * step(vCa.x, 29.5)); }
vec3 cyEm = vec3(0.0); float cyAO = 1.0, cyFront = 1.0, cyY = 0.0, cyDp = 0.0, cyFh = 3.0, cyBal = 9.0;
// (accent paint is stored as its lightness in red and blue with no green: filtering keeps it apart from the rest)
vec4 cyFetch(vec2 p, float lay) { vec4 c = texture(cyL, vec3(p, lay)); float w = max(min(c.r, c.b) - c.g, 0.0); c.rgb += w * (cyAcc[int(mod(vCa.z, 8.0))] - vec3(1.0, 0.0, 1.0)); return c; }
void cyMain(vec3 wp, inout vec3 col) {
  float kind = vCa.w, bal = mod(vCb.w, 16.0), W = vCb.x * 0.05, H = vCb.y * 0.025, D = vCb.z * 0.02; vec3 wall = vCt.rgb * vCt.rgb, pale = vec3(0.66, 0.645, 0.61); cyFh = H; cyDp = D; cyAO = vCt.a;
  bool front = kind > 0.5 && kind < 1.5; vec2 p = vCu; float y = 0.0, y2 = 0.0, Hc = H - ${SL}; vec3 vd = vec3(0.0, 0.0, 1.0);
  if (front) {
    float n0 = floor(vCu.y + ${SL} / H); y = (vCu.y - n0) * H; vd = wp - cameraPosition; float t = D / max(-dot(vd, vCn), 0.03 * length(vd)); y2 = y + vd.y * t; p = vec2(vCu.x + dot(vd, vCx) * t / W, n0 + y2 / H);
  }
  float h = cyH(floor(p) + vCa.z * vec2(1.37, 2.11));
  vec4 c = cyFetch(p, kind < 1.5 ? vCa.x + min(floor(h * vCa.y), vCa.y - 1.0) : kind < 2.5 ? vCa.x : 34.0 + bal), r = cyFetch(vec2(vCu.x * W / 2.4, y), 34.0 + bal);
  float pane = smoothstep(0.006, 0.024, c.b - c.r) * (1.0 - c.a);
  c.rgb *= mix(vec3(1.0), wall * 1.25, kind > 2.5 ? 0.0 : c.a);
  if (kind < 0.5) { cyFront = 0.0; cyY = fract(vCu.y) * H; float hh = Hc - cyY; if (D > 0.05) cyAO *= mix(0.25, 0.92, hh / sqrt(hh * hh + D * D)); }
  else if (front) {
    if (y < 0.0) c.rgb = mix(wall, pale, 0.45) * (1.0 - 0.3 * smoothstep(0.75, 1.0, -y / ${SL}));
    else {
      float cv = r.a * step(y, 1.0), hh = Hc - y2, ba = mix(0.25, 0.92, hh / sqrt(hh * hh + D * D));
      if (y2 > Hc) { c.rgb = vec3(0.6, 0.58, 0.54); ba = 0.42; } else if (y2 < 0.0) { c.rgb = vec3(0.34, 0.31, 0.27); ba = 0.5; }
      if (y < 1.0 && bal > 2.5 && bal < 4.5) c.rgb *= bal < 3.5 ? vec3(0.78, 0.84, 0.82) : vec3(0.5, 0.42, 0.36);
      c.rgb = mix(c.rgb, bal == 2.0 || bal == 5.0 ? r.rgb * mix(wall, pale, 0.35) * 1.25 : r.rgb, cv); cyY = clamp(y2, 0.0, Hc); cyBal = bal; cyFront = cv; cyAO *= mix(ba, 1.0, cv);
    }
  } else if (kind > 2.5) c.rgb = mix(wall * 0.45, c.rgb, c.a);
  col = c.rgb;
  // (a lit room now and then: the panes, the one bluish thing in the array, glow)
  if (kind < 1.5) cyEm = vec3(0.3, 0.21, 0.12) * (cyShopK() > 0.5 ? 2.6 * step(0.15, fract(h * 17.3)) : step(1.0 - cyLit, fract(h * 17.3))) * pane * (front ? step(0.0, y) * step(0.0, y2) * step(y2, Hc) * (1.0 - cyFront) : 1.0);
}
SUN
`;
  // Lit rooms and shops in the scene's own units (one is 28 000 cd/m2): a room lamp gives its walls 100 to 200 cd/m2,
  // nothing beside a front in daylight and plain to see at night. uSelfK is taken back out: it holds lamps and
  // screens at one brightness in the picture, and by day a third of the town had yellow windows.
  // (cyNt: by night, how much stronger the rooms, the shops and the cloth over a shop's window shine; 1, 1, 0 everywhere but in
  // Harbour City from layout 13 on, where the houses stand at the wall and the road's own lamps outshone every room)
  const EMK = '0.02', NTK = ' * mix(1.0, cyShopK() > 0.5 ? cyNt.y : cyNt.x, uFloodOn)', CLOTH = '\n  if (cyNt.z > 0.0 && vCa.w > 1.5 && vCa.w < 2.5 && vCa.x > 43.5 && vCa.x < 45.5) totalEmissiveRadiance += diffuseColor.rgb * vec3(1.0, 0.8, 0.58) * (cyNt.z * uFloodOn);';
  // (the floodlit road sends some of its light up again: 3000 lux on asphalt, paint and pavements of 0.15 at the
  // most lights a slab's underside with some 150; without it they were black)
  // (by day what hides the sky from a wall is the street and the houses opposite, a third of them in the sun at a
  // reflectance of 0.4: as much light in a narrow street as its strip of sky gives, and warm where that is blue. The sun is the last light:
  // three puts the shadow cascades first)
  const BNC = '\n  irradiance += vec3(0.0064, 0.0061, 0.0057) * vFloodM * uFloodOn * (1.0 - 0.6 * vCn.y);\n#if NUM_DIR_LIGHTS > 0\n  irradiance += directionalLights[NUM_DIR_LIGHTS - 1].color * vec3(0.15, 0.137, 0.118) * ((1.0 - vCt.a) * (1.0 - uFloodOn) * clamp(1.6 * dot(directionalLights[NUM_DIR_LIGHTS - 1].direction, viewMatrix[1].xyz), 0.0, 1.0));\n#endif';
  const SUNL = 'directLight.color *= mix(r3SunVis, max(r3SunVis, 0.55), uFloodOn)';
  const PCF_L = `#if defined( USE_SHADOWMAP ) && NUM_DIR_LIGHT_SHADOWS > 0
float cyPcf(sampler2D m, vec2 size, float bias, float r, vec4 sc) {
  vec3 c = sc.xyz / sc.w; if (c.x < 0.0 || c.x > 1.0 || c.y < 0.0 || c.y > 1.0 || c.z + bias > 1.0) return 1.0;
  vec2 o = 0.75 / size; float z = c.z + bias;
  return 0.25 * (step(z, unpackRGBAToDepth(textureLod(m, c.xy + o * vec2(-1.0, -0.4), 0.0))) + step(z, unpackRGBAToDepth(textureLod(m, c.xy + o * vec2(0.4, -1.0), 0.0))) + step(z, unpackRGBAToDepth(textureLod(m, c.xy + o * vec2(1.0, 0.4), 0.0))) + step(z, unpackRGBAToDepth(textureLod(m, c.xy + o * vec2(-0.4, 1.0), 0.0))));
}
#endif
`;
  function patchL(sh) {
    Object.assign(sh.uniforms, CU);
    sh.vertexShader = VERT_L + VERT + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n  vCu = cUv; vCt = cT; vCa = cA; vCb = cB; vCn = normalize(normal); vCx = abs(vCn.y) > 0.95 ? vec3(1.0, 0.0, 0.0) : normalize(vec3(vCn.z, 0.0, -vCn.x)); vCi = PI * textureCubeUV(cyEnv, vCn, 1.0).rgb;');
    if (!sh.fragmentShader.includes(SUNL)) console.warn('r3-city: the sun line was not found');
    const sunF = FRAG.slice(FRAG.indexOf('// the sun at this point')).replace(/cyIn/g, '0.0');
    sh.fragmentShader = FRAG_L.replace('SUN\n', sunF) + sh.fragmentShader
      .replace('void main() {', PCF_L + 'void main() {')
      .replace('#include <color_fragment>', '#include <color_fragment>\n  { vec3 cw = diffuseColor.rgb; cyMain(vFogWorld, diffuseColor.rgb); diffuseColor.rgb *= cw * (1.0 - 0.22 * uWet); }')
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n  totalEmissiveRadiance += cyEm * (' + EMK + ' / uSelfK)' + NTK + ';' + CLOTH)
      .replace(SUNL, 'r3SunVis *= cySun(inverseTransformDirection(directLight.direction, viewMatrix));\n    ' + SUNL)
      .replace(/= r3PCSS\( directional/g, '= cyPcf( directional').replace(/= r3Pcf\( directional/g, '= cyPcf( directional')
      .replace('#include <lights_fragment_maps>', '#include <lights_fragment_maps>\n  irradiance += vCi;' + BNC)
      .replace('#include <aomap_fragment>', '  reflectedLight.indirectDiffuse *= cyAO;\n#include <aomap_fragment>');
    if (!/uniform float uWet\b/.test(sh.fragmentShader)) sh.fragmentShader = 'uniform float uWet;\n' + sh.fragmentShader;
  }
  function patch(sh) {
    Object.assign(sh.uniforms, CU);
    sh.vertexShader = VERT + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n  vCu = cUv; vCt = cT; vCa = cA; vCb = cB; vCn = normalize(normal); vCx = abs(vCn.y) > 0.95 ? vec3(1.0, 0.0, 0.0) : normalize(vec3(vCn.z, 0.0, -vCn.x));');
    const sun = 'directLight.color *= mix(r3SunVis, max(r3SunVis, 0.55), uFloodOn)';
    if (!sh.fragmentShader.includes(sun)) console.warn('r3-city: the sun line was not found');
    sh.fragmentShader = FRAG + sh.fragmentShader
      .replace('#include <color_fragment>', '#include <color_fragment>\n  { vec3 cw = diffuseColor.rgb; cyMain(vFogWorld, diffuseColor.rgb); diffuseColor.rgb *= cw; }')
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = cyR;')
      .replace('#include <lights_fragment_maps>', '#include <lights_fragment_maps>' + BNC)
      .replace('#include <normal_fragment_maps>', 'normal = normalize((viewMatrix * vec4(cyN, 0.0)).xyz);')
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n  totalEmissiveRadiance += cyEm * (' + EMK + ' / uSelfK)' + NTK + ';' + CLOTH)
      .replace(sun, 'r3SunVis *= cySun(inverseTransformDirection(directLight.direction, viewMatrix));\n    ' + sun)
      // (the sky's light by how much of it this point sees; a pane mirrors the houses opposite where they stand
      // higher than the ray leaves, not the open sky)
      .replace('#include <aomap_fragment>', `{ float h2 = cyFh - ${SL} - cyY, sl = cyDp > 0.05 && vCa.w < 0.5 ? mix(0.25, 0.92, h2 / sqrt(h2 * h2 + cyDp * cyDp)) : 1.0;
    vec3 rW = inverseTransformDirection(reflect(-geometryViewDir, normal), viewMatrix); float op = mix(0.32, 1.0, smoothstep(-0.12, 0.18, rW.y - (1.0 - cyOpen) * 1.1)) * mix(0.55, 1.0, sl);
    reflectedLight.indirectDiffuse *= cyAO * sl; reflectedLight.indirectSpecular *= mix(cyAO * sl, op, cyGl); }\n#include <aomap_fragment>`);
  }
  // (the lite material reads the sky's probe itself: Lambert has none from the scene)
  C.envHook = (r, scene) => { const e = scene.environment, h = e && e.image && e.image.height; if (!h) return; CU.cyEnv.value = e; if (CU.cyCube.h !== h) { const mm = Math.log2(h) - 2; CU.cyCube.h = h; CU.cyCube.value.set(1 / (3 * Math.max(Math.pow(2, mm), 112)), 1 / h, mm); } };
  const mats = {};
  C.material = lite => {
    const k = lite ? 'l' : 'f'; if (mats[k]) return mats[k];
    if (!CU.cyAcc.value) CU.cyAcc.value = ACC.map(h => { const c = new THREE.Color(h); return new THREE.Vector3(c.r, c.g, c.b); });
    const m = lite ? new THREE.MeshLambertMaterial({ color: '#ffffff' }) : new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.86, metalness: 0 });
    if (!lite) m.userData.wetK = [0.25, 0.2];
    m.userData.patchKey = 'city' + k; m.userData.patchExtra = lite ? patchL : patch;
    return (mats[k] = m);
  };

  // ---------- quads into chunks ----------
  const MAXQ = 16000;
  function Buf() { this.q = 0; this.cap = 256; this.f = new Float32Array(this.cap * 20); this.b = new Uint8Array(this.cap * 64); }
  function grow(b) { if (b.q < b.cap) return; b.cap *= 2; const f = new Float32Array(b.cap * 20), u = new Uint8Array(b.cap * 64); f.set(b.f); u.set(b.b); b.f = f; b.b = u; }
  function sharedIndex() {
    if (C.idx) return C.idx;
    const a = new Uint16Array(MAXQ * 6); for (let q = 0, o = 0; q < MAXQ; q++) { const v = q * 4; a[o++] = v; a[o++] = v + 1; a[o++] = v + 2; a[o++] = v; a[o++] = v + 2; a[o++] = v + 3; }
    return (C.idx = new THREE.BufferAttribute(a, 1));
  }
  function meshesOf(b, mat, out) {
    for (let q0 = 0; q0 < b.q; q0 += MAXQ) {
      const nq = Math.min(MAXQ, b.q - q0), n = nq * 4, F = b.f, S = b.b, P = new Float32Array(n * 3), UV = new Float32Array(n * 2), Nn = new Int8Array(n * 4), T = new Uint8Array(n * 4), A = new Uint8Array(n * 4), B = new Uint8Array(n * 4);
      const bb = new THREE.Box3();
      let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9, z0 = 1e9, z1 = -1e9;
      for (let k = 0; k < n; k++) {
        const o = q0 * 4 + k, f = o * 5, u = o * 16, x = F[f], y = F[f + 1], z = F[f + 2];
        P[k * 3] = x; P[k * 3 + 1] = y; P[k * 3 + 2] = z; UV[k * 2] = F[f + 3]; UV[k * 2 + 1] = F[f + 4];
        for (let c = 0; c < 4; c++) { Nn[k * 4 + c] = (S[u + c] << 24) >> 24; T[k * 4 + c] = S[u + 4 + c]; A[k * 4 + c] = S[u + 8 + c]; B[k * 4 + c] = S[u + 12 + c]; }
        if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; if (z < z0) z0 = z; if (z > z1) z1 = z;
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(P, 3)); g.setAttribute('normal', new THREE.BufferAttribute(Nn, 4, true)); g.setAttribute('cUv', new THREE.BufferAttribute(UV, 2));
      g.setAttribute('cT', new THREE.BufferAttribute(T, 4, true)); g.setAttribute('cA', new THREE.BufferAttribute(A, 4)); g.setAttribute('cB', new THREE.BufferAttribute(B, 4));
      g.setIndex(sharedIndex()); g.setDrawRange(0, nq * 6);
      bb.min.set(x0, y0, z0); bb.max.set(x1, y1, z1); g.boundingBox = bb; g.boundingSphere = bb.getBoundingSphere(new THREE.Sphere());
      const m = new THREE.Mesh(g, mat); m.receiveShadow = true; m.castShadow = false; m.userData.noSplit = true; m.userData.noProxy = true; m.userData.city = 1;
      out.push(m);
    }
  }

  // ---------- colours: reflectances (linear), the pale, sun-bleached render of the Riviera ----------
  // (off the photographs, against the white shutters beside them: most walls 0.45 to 0.7. PAINT the painted stucco,
  // cream, ochre, salmon, pale yellow, rose; SLABC the bare or white concrete of one block in four at the most)
  const PAINT = [[0.68, 0.61, 0.48], [0.62, 0.48, 0.30], [0.64, 0.45, 0.35], [0.70, 0.60, 0.41], [0.67, 0.51, 0.43], [0.70, 0.66, 0.57], [0.66, 0.51, 0.37], [0.61, 0.53, 0.41], [0.60, 0.43, 0.36], [0.71, 0.68, 0.61], [0.66, 0.56, 0.38]];
  const SLABC = [[0.64, 0.62, 0.57], [0.70, 0.69, 0.65], [0.55, 0.52, 0.46], [0.61, 0.58, 0.52]];
  const WHITE = [0.66, 0.645, 0.61], STONE = [0.55, 0.53, 0.49];

  // ---------- the build ----------
  C.buildG = function* (tr, W2, o) {
    const t0 = performance.now(), detail = o.gfx.cityDetail, lite = F1.GfxDetail.plainCity(o.gfx), Tracks = F1.Tracks;
    // What is built as geometry, by the distance of a building from the lap (fixed, so nothing changes shape as the cars
    // come by): REAL balconies as slabs, soffits and balustrades (past it one quad a side carries them: kind 1);
    // FINE dividers, awnings, banners, brackets, floors seen from above, roof clutter.
    const MED = detail === 'medium', own = !!(F1.R3Harbour && F1.R3Harbour.of(tr)), // (Harbour City from layout 13 on has its houses at the wall: they hide what is behind them)
      REAL = detail === 'blocks' ? 0 : lite ? 36 : MED ? 70 : own ? 105 : 170, FINE = lite ? 0 : MED ? 55 : own ? 75 : 110;
    CU.cyLit.value = own ? 0.58 : 0.45; if (own) CU.cyNt.value.set(3.2, 5, 0.05); else CU.cyNt.value.set(1, 1, 0);
    C.load(lite ? 'l' : MED ? 'm' : 'f');
    const list = W2.decor.filter(d => d.type === 'building'); if (!list.length) return null;
    // the town's roofs on a 2 m raster: what stands beside a wall, and how much sky it leaves
    let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9;
    for (const it of list) { const r = Math.hypot(it.w, it.h) / 2; x0 = Math.min(x0, it.x - r); x1 = Math.max(x1, it.x + r); z0 = Math.min(z0, it.y - r); z1 = Math.max(z1, it.y + r); }
    const CE = 2; x0 -= 4; z0 -= 4; const nx = Math.ceil((x1 + 4 - x0) / CE), nz = Math.ceil((z1 + 4 - z0) / CE), RT = new Float32Array(nx * nz).fill(-1e3), gnd = new Map();
    for (const it of list) {
      const ca = Math.cos(it.a || 0), sa = Math.sin(it.a || 0), hw = it.w / 2, hh = it.h / 2, H = it.hgt || 10 + (it.seed % 27);
      // (on a slope it stands on its lowest corner)
      let g = it.base; if (g == null) { g = 1e9; for (const [qx, qz] of [[0, 0], [-1, -1], [1, -1], [1, 1], [-1, 1]]) g = Math.min(g, Tracks.groundAt(tr, it.x + qx * hw * ca - qz * hh * sa, it.y + qx * hw * sa + qz * hh * ca)); }
      gnd.set(it, [g, H]); const top = g + H, R = Math.hypot(hw, hh);
      const i0 = Math.max(0, Math.floor((it.x - R - x0) / CE)), i1 = Math.min(nx - 1, Math.ceil((it.x + R - x0) / CE)), j0 = Math.max(0, Math.floor((it.y - R - z0) / CE)), j1 = Math.min(nz - 1, Math.ceil((it.y + R - z0) / CE));
      for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) { const dx = x0 + (i + 0.5) * CE - it.x, dz = z0 + (j + 0.5) * CE - it.y; if (Math.abs(dx * ca + dz * sa) <= hw + 0.4 && Math.abs(-dx * sa + dz * ca) <= hh + 0.4) { const k = j * nx + i; if (top > RT[k]) RT[k] = top; } }
    }
    yield 'city raster';
    // Who stands beside whom: concrete slab blocks never next to each other and one in four at the most, the painted
    // ones never in a neighbour's colour.
    const plan = new Map(), PG = new Map(), PC = 48;
    for (const it of list) {
      const R = Math.hypot(it.w, it.h) / 2, ci = Math.floor(it.x / PC), cj = Math.floor(it.y / PC), h = (Math.imul(it.seed >>> 3, 2654435761) >>> 0) / 4294967296, by1 = [];
      for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (const q of PG.get((ci + a) + ',' + (cj + b)) || []) if (Math.hypot(q.x - it.x, q.y - it.y) < (R + q.R) * 0.95 + 4) by1.push(q);
      const slab = h < 0.27 && !by1.some(q => q.slab); let c = Math.floor(h * 977) % PAINT.length; if (!slab) for (let k = 0; k < PAINT.length && by1.some(q => !q.slab && q.c === c); k++) c = (c + 3) % PAINT.length;
      const e = { x: it.x, y: it.y, R, slab, c }, k = ci + ',' + cj; plan.set(it, e); if (!PG.has(k)) PG.set(k, []); PG.get(k).push(e);
    }
    // (points of the lap: a side no point of it stands in front of, by 25 m, is seen from the air at most: one quad)
    const LP = []; for (let i = 0; i < tr.N; i += Math.max(1, Math.round(20 / tr.ds))) LP.push(tr.x[i], tr.y[i]);
    const roofAt = (x, z) => { const i = Math.floor((x - x0) / CE), j = Math.floor((z - z0) / CE); return i < 0 || j < 0 || i >= nx || j >= nz ? -1e3 : RT[j * nx + i]; };

    const chunks = new Map(), hulls = new Map(), stats = { b: 0, q: 0 }, clamp1 = v => Math.min(1, Math.max(0, v));
    // race day: people out on the balconies along the lap (x, y, z, the way they look, in groups; js/render3d.js draws
    // them with the crowd's figures); a flat in three has asked its friends round
    const people = [];
    let cur = null, nb = 0;
    const nrm = v => Math.round(v * 127) & 255, by = v => Math.max(0, Math.min(255, Math.round(v))), sq = v => by(Math.sqrt(Math.max(0, v)) * 255);
    // a quad, its corners from the lower left going round as seen from in front; a0, a1 the sky seen at its foot and head
    const quad = (p, n, u0, v0, u1, v1, col, a0, a1, A, B) => {
      const b = cur; grow(b); const f = b.f, u = b.b, q = b.q++; stats.q++;
      for (let k = 0; k < 4; k++) {
        const o = (q * 4 + k) * 5, w = (q * 4 + k) * 16, c0 = k > 1 && col.top ? col.top : col; f[o] = p[k][0]; f[o + 1] = p[k][1]; f[o + 2] = p[k][2]; f[o + 3] = k === 1 || k === 2 ? u1 : u0; f[o + 4] = k > 1 ? v1 : v0;
        u[w] = nrm(n[0]); u[w + 1] = nrm(n[1]); u[w + 2] = nrm(n[2]); u[w + 4] = sq(c0[0]); u[w + 5] = sq(c0[1]); u[w + 6] = sq(c0[2]); u[w + 7] = by((k > 1 ? a1 : a0) * 255);
        for (let c = 0; c < 4; c++) { u[w + 8 + c] = by(A[c]); u[w + 12 + c] = by(B[c]); }
      }
    };
    for (const it of list) {
      if ((++nb & 15) === 0) yield 'city buildings';
      const r = U.rng((it.seed | 0) * 13 + 5), ca = Math.cos(it.a || 0), sa = Math.sin(it.a || 0), w = it.w, d = it.h, [gy, H] = gnd.get(it), seed = (it.seed >> 2) & 255, solo = it.base != null;
      let dT = 1e12, tx = 0, tz = 0; tr.hash.near(it.x, it.y, 260, i => { const a = (tr.x[i] - it.x) ** 2 + (tr.y[i] - it.y) ** 2; if (a < dT) { dT = a; tx = tr.x[i]; tz = tr.y[i]; } }); dT = Math.sqrt(dT);
      const far0 = dT - Math.max(w, d) / 2, near = far0 < FINE, real = far0 < REAL, mid = !lite && dT < 300, CS = (dT < 300 ? 160 : 360) * (lite ? 1.6 : 1), key = (dT < 300 ? 'n' : 'f') + Math.floor(it.x / CS) + ',' + Math.floor(it.y / CS);
      cur = chunks.get(key); if (!cur) chunks.set(key, cur = new Buf());
      stats.b++;
      // local to world: along x, up, z of the block
      const Wd = (lx, y, lz) => [it.x + lx * ca - lz * sa, gy + y, it.y + lx * sa + lz * ca], Nw = (a, b, c) => [a * ca - c * sa, b, a * sa + c * ca];
      // the four sides, each a frame: n out, t to the right as seen from in front, len, off (its plane from the middle)
      const S = [[0, 1, 1, 0, w, d / 2], [0, -1, -1, 0, w, d / 2], [1, 0, 0, -1, d, w / 2], [-1, 0, 0, 1, d, w / 2]].map(([a, b, c, e, len, off]) => ({ n: [a, b], t: [c, e], len, off, nw: Nw(a, 0, b) }));
      // (the sides that stand at each one's left and right end)
      S[0].l = S[3]; S[0].r = S[2]; S[1].l = S[2]; S[1].r = S[3]; S[2].l = S[0]; S[2].r = S[1]; S[3].l = S[1]; S[3].r = S[0];
      // a point of side s: u metres along (from its middle), y up, out metres in front of its plane
      const at = (s, u, y, out) => Wd(s.n[0] * (s.off + out) + s.t[0] * u, y, s.n[1] * (s.off + out) + s.t[1] * u);
      const top = gy + H;
      for (const s of S) {
        let cov = 0, low = 1e9, m = 0;
        for (let u = -s.len / 2 + 0.6; u <= s.len / 2 - 0.5; u += 1.6) { const p = at(s, u, 0, 2.0), h = roofAt(p[0], p[2]); m++; if (h > gy + 2.5) cov++; low = Math.min(low, h); }
        s.cov = cov / Math.max(1, m); s.low = m && low > gy ? low - gy : 0; // (built against, all along, up to there)
        s.hid = s.low >= H - 0.4;
        if (dT > 60) { const p = at(s, 0, 0, 0), q = 25 + p[0] * s.nw[0] + p[2] * s.nw[2]; s.back = true; for (let i = 0; i < LP.length; i += 2) if (LP[i] * s.nw[0] + LP[i + 1] * s.nw[2] + q > 0) { s.back = false; break; } }
        // the houses opposite: the sine of their height above the wall's foot and head, over three directions; the free width in front
        let sf = 0, sh = 0; s.free = 60;
        for (const an of [-0.6, 0, 0.6]) {
          const c = Math.cos(an), q = Math.sin(an), p = at(s, 0, 0, 0.5), dx = s.nw[0] * c - s.nw[2] * q, dz = s.nw[2] * c + s.nw[0] * q; let mf = 0, mh = 0;
          for (let t = 3; t < 70; t += 3) { const h = roofAt(p[0] + dx * t, p[2] + dz * t); if (h < gy + 2) continue; if (an === 0) s.free = Math.min(s.free, t); mf = Math.max(mf, (h - gy - 2) / Math.hypot(t, h - gy - 2)); if (h > top - 2) mh = Math.max(mh, (h - top + 2) / Math.hypot(t, h - top + 2)); }
          sf += mf / 3; sh += mh / 3;
        }
        // (what the sky does not light the houses opposite and the street give back, about a third of it)
        s.a0 = 1 - 0.66 * sf; s.a1 = 1 - 0.66 * sh;
        s.face = ((tx - it.x) * s.nw[0] + (tz - it.y) * s.nw[2]) / Math.max(1, dT); // (toward the lap)
        s.score = (s.cov > 0.25 ? -50 : 0) + Math.min(s.free, 40) + (dT < 90 ? 30 * Math.max(0, s.face) : 0) + s.len * 0.3;
      }
      const ao = (s, y) => s.a0 + (s.a1 - s.a0) * clamp1(y / H), main = S.slice().sort((a, b) => b.score - a.score)[0];

      // ---- what it is ----
      const p0 = r(), tower = it.tower || H >= 38;
      const pl = plan.get(it), kind = tower ? 'tower' : H < 7 ? 'low' : solo ? 'belle' : pl.slab ? (p0 > 0.75 ? 'office' : 'modern') : H <= 27 && p0 < 0.62 ? 'belle' : 'modern';
      const kc = 0.93 + r() * 0.12, wall = (pl.slab ? SLABC[pl.c % SLABC.length] : PAINT[pl.c]).map(v => v * kc), paleW = wall.map(v => Math.min(0.68, v * 1.12 + 0.03));
      const gf = H < 7 ? H : GF, nf = Math.max(0, Math.round((H - gf) / (kind === 'belle' ? 3.3 : 3.0))), fh = nf ? (H - gf) / nf : 3, V = y => (y - gf) / fh, FLAT = [60, 120, 0, 0], RL = [48, 120, 0, 0];
      // a wall of cells from u0 to u1 along side s, y0 to y1, `out` in front of its plane
      const cells = (s, u0, u1, y0, y1, out, grp, bay, q = {}) => {
        if (u1 - u0 < 0.05 || y1 - y0 < 0.05) return; const nB = q.n || Math.max(1, Math.round((u1 - u0) / bay)), k0 = Math.floor(r() * 40), fH = q.fh || fh;
        quad([at(s, u0, y0, out), at(s, u1, y0, out), at(s, u1, y1, out), at(s, u0, y1, out)], s.nw, k0, q.v0 != null ? q.v0 : V(y0), k0 + nB, q.v1 != null ? q.v1 : V(y1), q.col || wall, ao(s, y0), ao(s, y1), [grp[0], grp[1], q.seed != null ? q.seed : seed, 0], [(u1 - u0) / nB / 0.05, fH / 0.025, (q.dep || 0) / 0.02, 9]);
      };
      // a plain surface of layer `lay`, `sc` metres a repeat, on side s
      const plain = (s, u0, u1, y0, y1, out, lay, sc, col = wall, k = 1) => { if (u1 - u0 > 0.02 && y1 - y0 > 0.02) quad([at(s, u0, y0, out), at(s, u1, y0, out), at(s, u1, y1, out), at(s, u0, y1, out)], s.nw, u0 / sc, y0 / sc, u1 / sc, y1 / sc, col, ao(s, y0) * k, ao(s, y1) * k, [lay, 1, seed, 2], FLAT); };
      // a level surface along side s from o0 to o1 out, seen from above or below
      const level = (s, u0, u1, y, o0, o1, up, lay, sc, col, a) => { const p = up ? [at(s, u0, y, o1), at(s, u1, y, o1), at(s, u1, y, o0), at(s, u0, y, o0)] : [at(s, u0, y, o0), at(s, u1, y, o0), at(s, u1, y, o1), at(s, u0, y, o1)]; quad(p, [0, up ? 1 : -1, 0], u0 / sc, o0 / sc, u1 / sc, o1 / sc, col, a, a, [lay, 1, seed, 2], FLAT); };
      // the end of something that stands out from side s, at u, facing along it (sg +1 to the right)
      const cheek = (s, u, y0, y1, o0, o1, sg, lay, sc, col, a) => { const p = sg > 0 ? [at(s, u, y0, o1), at(s, u, y0, o0), at(s, u, y1, o0), at(s, u, y1, o1)] : [at(s, u, y0, o0), at(s, u, y0, o1), at(s, u, y1, o1), at(s, u, y1, o0)]; quad(p, Nw(s.t[0] * sg, 0, s.t[1] * sg), 0, y0 / sc, Math.abs(o1 - o0) / sc, y1 / sc, col, a, a, [lay, 1, seed, 2], FLAT); };
      // a bar along side s: front, underside, top, ends
      const bar = (s, u0, u1, y0, y1, out, o0, col, k = 1) => { const a = ao(s, y0) * k; plain(s, u0, u1, y0, y1, out, L.T0, 3, col, k); if (far0 > 120) return; level(s, u0, u1, y0, o0, out, false, L.T0, 3, col, a * 0.5); if (near) level(s, u0, u1, y1, o0, out, true, L.T0, 3, col, a); if (lite && !real) return; cheek(s, u1, y0, y1, o0, out, 1, L.T0, 3, col, a * 0.85); cheek(s, u0, y0, y1, o0, out, -1, L.T0, 3, col, a * 0.85); };
      // a free box, in the block's frame
      const box = (cx, cz, y0, y1, bw, bd, lay, sc, col, topLay = lay) => {
        for (const [a, b, c, e, len, off] of [[0, 1, 1, 0, bw, bd / 2], [0, -1, -1, 0, bw, bd / 2], [1, 0, 0, -1, bd, bw / 2], [-1, 0, 0, 1, bd, bw / 2]]) { const P = (u, y) => Wd(cx + a * off + c * u, y, cz + b * off + e * u); quad([P(-len / 2, y0), P(len / 2, y0), P(len / 2, y1), P(-len / 2, y1)], Nw(a, 0, b), 0, 0, len / sc, (y1 - y0) / sc, col, 0.9, 1, [lay, 1, seed, 2], FLAT); }
        flatRoof(y1, cx - bw / 2, cx + bw / 2, cz - bd / 2, cz + bd / 2, topLay, col);
      };
      const flatRoof = (y, a, b, c, e, lay = L.flat, col = WHITE) => quad([Wd(a, y, e), Wd(b, y, e), Wd(b, y, c), Wd(a, y, c)], [0, 1, 0], a / 6, c / 6, b / 6, e / 6, col, 1, 1, [lay, 1, seed, 2], FLAT);
      // a balustrade against the sky: along the edge of a terrace or a roof
      const railing = (s, u0, u1, y, out, bal) => quad([at(s, u0, y, out), at(s, u1, y, out), at(s, u1, y + 0.95, out), at(s, u0, y + 0.95, out)], s.nw, u0 / 2.4, 0.01, u1 / 2.4, 1, WHITE, ao(s, y), ao(s, y), [L.T0, 1, seed, 3], [48, 120, 0, bal]);
      const awning = (s, u0, u1, y, o0, o1, drop, sd, lay) => { if (u1 - u0 < 0.6) return;
        const l = Math.hypot(o1 - o0, drop), ny = (o1 - o0) / l, no = drop / l, n = [s.nw[0] * no, ny, s.nw[2] * no], A = [lay, 1, sd & 255, 2], c = [0.6, 0.6, 0.6], a = ao(s, y), e = (u1 - u0) / 1.2, y1 = y - drop;
        const P = [at(s, u0, y1, o1), at(s, u1, y1, o1), at(s, u1, y, o0), at(s, u0, y, o0)];
        quad(P, n, 0, 0, e, l / 1.2, c, a, a, A, FLAT); quad([P[3], P[2], P[1], P[0]], [-n[0], -n[1], -n[2]], 0, l / 1.2, e, 0, c, a * 0.7, a * 0.7, A, FLAT);
        quad([at(s, u0, y1 - 0.2, o1), at(s, u1, y1 - 0.2, o1), at(s, u1, y1, o1), at(s, u0, y1, o1)], s.nw, 0, 0, e, 0.17, c, a, a, A, FLAT);
      };

      const back = s => { if (!s.hid) cells(s, -s.len / 2, s.len / 2, -2, H, 0, L.B2, 3.4); };
      // ---- the ground floor: shops where a street passes, plain elsewhere ----
      const ground = (s, dep) => {
        const u0 = -s.len / 2, u1 = s.len / 2;
        if (s.hid || s.back) return;
        if (solo) { plain(s, u0, u1, -1.5, gf, 0, L.T0, 3); return; }
        // (down past the lowest ground along the side, in front of it too: a street that falls away leaves no gap)
        let lo = -1; for (let q = 0; q <= 4; q++) for (const o1 of [0, 2.5]) { const p = at(s, (q / 4 - 0.5) * s.len, 0, o1); lo = Math.min(lo, Tracks.groundAt(tr, p[0], p[2]) - gy - 0.6); }
        if (dT < 200 || lo < -1.8) plain(s, u0, u1, Math.max(-14, lo), 0, 0, L.stone, 3, wall, 0.8);
        if (s.low >= gf) return;
        const GQ = (n, dp) => ({ n, fh: gf, v0: 0, v1: 1, dep: dp });
        if (s.cov >= 0.3 || s.free <= 5) { plain(s, u0, u1, 0, gf, 0, L.T0, 3); return; }
        if (kind === 'low') { if (s.len > 4 && s.face > 0) cells(s, u0, u1, 0, gf, 0, r() < 0.4 ? [L.D[0] + 4, 1] : L.D, 4.4, GQ(0, 0.3)); else plain(s, u0, u1, 0, gf, 0, r() < 0.4 ? L.stone : L.T0, 3); return; }
        if (!(s === main || s.face > 0 || r() < 0.35)) { cells(s, u0, u1, 0, gf, 0, kind === 'belle' ? L.E : [L.D[0] + 4, 2], 4, GQ(0, dep)); return; }
        if (far0 > 120) { cells(s, u0, u1, 0, gf, 0, kind === 'belle' && r() < 0.4 ? L.E : L.S, 4.3, GQ(0, dep)); return; }
        const rust = kind === 'belle' && r() < 0.4, n = Math.max(1, Math.round(s.len / (rust ? 3.2 : 4.3))), bw = s.len / n;
        // (a run of the same cloth over some of the shops, let out by different amounts)
        let last = -1;
        for (let i = 0; i < n; i++) {
          // (six fronts with a trade in three, eight more; not the same twice running, the joinery in a dark paint)
          let g = -1; do g = r() < 0.36 ? L.D[0] + Math.floor(r() * 6) : L.S[0] + Math.floor(r() * 8); while (g === last); last = g;
          const a = u0 + i * bw, aw = !rust && (near || far0 < 25) && r() < 0.42, ad = aw ? 1.1 + r() * 0.5 : 0;
          cells(s, a, a + bw, 0, gf, 0, rust ? L.E : [g, 1], bw, Object.assign(GQ(1, Math.max(dep, ad)), g >= 48 ? { seed: (seed & 248) + [0, 2, 4, 5, 7][Math.floor(r() * 5)] } : null));
          if (aw) awning(s, a + 0.2, a + bw - 0.2, 3.5, 0.05, ad, 0.6, seed + (i >> 1), r() < 0.3 ? L.stripe : L.cloth);
        }
      };
      // ---- a wall without balconies: a few columns of windows, the rest blank, as a gable is ----
      // (a blank stretch: the render patched in another mix up to some floor, rain stains under the roof's edge, a
      // rainwater pipe, vents)
      const party0 = (s, a, b, y0, y1, n) => {
        const bw = (b - a) / n, h = y1 - y0; if (far0 > (lite ? 45 : 120) || h < 3) { cells(s, a, b, y0, y1, 0, L.B0, bw, { n }); return; }
        const st = Math.min(2.4, h * 0.3), nF = Math.floor((h - st) / fh), ym = nF > 1 && r() < 0.55 ? y0 + fh * (1 + Math.floor(r() * (nF - 1))) : 0, m = 0.35 + r() * 0.4, k = 0.86 + r() * 0.1, c2 = wall.map((v, q) => (v + (STONE[q] - v) * m) * k), foul = wall.slice(); foul.top = wall.map((v, q) => v * (0.62 + 0.02 * (1 - q)));
        if (ym) cells(s, a, b, y0, ym, 0, L.B0, bw, { n, col: c2 }); cells(s, a, b, ym || y0, y1 - st, 0, L.B0, bw, { n }); cells(s, a, b, y1 - st, y1, 0, L.B0, bw, { n, col: foul });
        if (lite || far0 > 70) return;
        const pc = r() < 0.5 ? [0.4, 0.39, 0.37] : wall.map(v => v * 0.8), u = r() < 0.5 ? a + 0.25 : b - 0.25; plain(s, u - 0.055, u + 0.055, y0, y1, 0.13, L.T0, 3, pc); for (const sg of [-1, 1]) cheek(s, u + sg * 0.055, y0, y1, 0, 0.13, sg, L.T0, 3, pc, ao(s, y1) * 0.8);
        for (let q = Math.floor(r() * 4 * n / 2); q > 0; q--) { const x = a + 0.8 + r() * Math.max(0, b - a - 1.6), y = y0 + 0.6 + Math.floor(r() * h / fh) * fh; if (y < y1 - 1) plain(s, x - 0.17, x + 0.17, y, y + 0.26, 0.04, L.T0, 3, r() < 0.6 ? [0.17, 0.165, 0.155] : WHITE); }
      };
      const gable = (s, y0, y1, blank) => {
        if (s.back) return back(s); if (s.hid) return; y0 = Math.max(y0, Math.min(y1, s.low)); if (y1 - y0 < 0.3) return;
        const u0 = -s.len / 2, u1 = s.len / 2, tight = s.cov > 0.6 || s.free < 4;
        if (s.len < 3 || (tight && (y1 - y0 < 3.2 || far0 > 120))) { plain(s, u0, u1, y0, y1, 0, L.T0, 3); return; }
        if (tight) blank = 0.72;
        const n = Math.max(1, Math.round(s.len / 3.3 + 0.2)), bw = s.len / n, seq = []; let run = 0, lone = 0;
        // (never more than three blank bays side by side)
        for (let i = 0; i < n; i++) { const q = lone > 2 ? 1 : r(), g = q < blank ? L.B0 : q < blank + 0.13 || (tight && r() < 0.7) ? L.B1 : L.B2; lone = g === L.B0 ? lone + 1 : 0; seq.push(g); }
        // (equal neighbours in one quad; every floor of a column has the same opening, its state its own)
        for (let i = 1; i <= n; i++) if (i === n || seq[i] !== seq[run]) { if (seq[run] === L.B0) party0(s, u0 + run * bw, u0 + i * bw, y0, y1, i - run); else cells(s, u0 + run * bw, u0 + i * bw, y0, y1, 0, seq[run], bw, { n: i - run }); run = i; }
      };
      // ---- floors of deep balconies on side s: the wall set back R, the slabs out P, for the nT floors over the ground
      // floor; at an end where the next side has balconies too they run round the corner, else a gable fin closes them ----
      const decks = (s, nT, R, P, bal, on, lay, bay) => {
        const wl = on.has(s.l), wr = on.has(s.r), u0 = -s.len / 2, u1 = s.len / 2, y1 = gf + nT * fh, a0 = u0 + (wl ? R : 0.24), a1 = u1 - (wr ? R : 0.24), nB = Math.max(1, Math.round((a1 - a0) / bay + 0.15)), bw = (a1 - a0) / nB, k0 = 8 + 2 * Math.floor(r() * 20);
        const e0 = wl ? u0 - P : u0 + 0.24, e1 = wr ? u1 + P : u1 - 0.24, k = u => k0 + (u - a0) / bw, B = [bw / 0.05, fh / 0.025, (R + P) / 0.02, bal + (near ? 16 : 0)];
        if (!real) {
          const v0 = -SLAB / fh, v1 = nT - SLAB / fh; quad([at(s, e0, gf - SLAB, P), at(s, e1, gf - SLAB, P), at(s, e1, y1 - SLAB, P), at(s, e0, y1 - SLAB, P)], s.nw, k(e0), v0, k(e1), v1, wall, ao(s, gf), ao(s, y1), [lay[0], lay[1], seed, 1], B);
          for (const [wrap, u, sg] of [[wl, u0, -1], [wr, u1, 1]]) if (!wrap) { const i = u - sg * 0.24; plain(s, Math.min(u, i), Math.max(u, i), gf - SLAB, y1 + 0.3, P + 0.05, L.T0, 3); cheek(s, u, gf - SLAB, y1 + 0.3, 0, P + 0.05, sg, L.T0, 3, wall, ao(s, y1)); }
          level(s, e0, e1, gf - SLAB, 0, P, false, L.T0, 3, WHITE, ao(s, gf) * 0.5);
          return;
        }
        quad([at(s, a0, gf, -R), at(s, a1, gf, -R), at(s, a1, y1, -R), at(s, a0, y1, -R)], s.nw, k(a0), 0, k(a1), nT, wall, ao(s, gf), ao(s, y1), [lay[0], lay[1], seed, 0], B);
        for (let f = 0; f <= nT; f++) {
          const y = gf + f * fh, a = ao(s, y);
          if (f < nT) folk(s, a0, a1, y, P - 0.32);
          if (f < nT) quad([at(s, e0, y - SLAB, P), at(s, e1, y - SLAB, P), at(s, e1, y + 1.0, P), at(s, e0, y + 1.0, P)], s.nw, k(e0), f - SLAB / fh, k(e1), f + 1.0 / fh, wall, a, a, [lay[0], lay[1], seed, 1], B);
          level(s, e0, e1, y - SLAB, -R, P, false, L.T0, 3, WHITE, a * 0.5);
          if ((near || y < 12) && f < nT) level(s, e0, e1, y, -R, P, true, L.flat, 6, WHITE, a * 0.6);
        }
        for (const [wrap, u, sg] of [[wl, u0, -1], [wr, u1, 1]]) if (!wrap) {
          const i = u - sg * 0.24, a = Math.min(u, i), b = Math.max(u, i), o1 = P + 0.05;
          plain(s, a, b, gf - SLAB, y1 + 0.3, o1, L.T0, 3); cheek(s, u, gf - SLAB, y1 + 0.3, 0, o1, sg, L.T0, 3, wall, ao(s, y1)); cheek(s, i, gf, y1, -R, o1, -sg, L.T0, 3, wall, 0.55); level(s, a, b, gf - SLAB, 0, o1, false, L.T0, 3, wall, 0.5);
        }
        // the dividers between the flats, every second bay; a flag or a banner over a railing here and there
        if (near) for (let f = 0; f < nT; f++) { const y = gf + f * fh, a = ao(s, y) * 0.55; for (let b = 2; b < nB; b += 2) for (const sg of [-1, 1]) cheek(s, a0 + b * bw + sg * 0.03, y + 0.9, y + fh - SLAB, -R, P - 0.08, sg, L.T0, 3, WHITE, a); if (r() < 0.16) { const l = 1.4 + r() * 2.4, u = a0 + 0.3 + r() * Math.max(0, a1 - a0 - l - 0.6); plain(s, u, Math.min(a1, u + l), y + 0.12, y + 0.98, P + 0.03, r() < 0.5 ? L.stripe : L.cloth, 1.2 + r(), [0.6, 0.6, 0.6]); } }
        if (near) for (let f = 0; f < nT; f++) for (let b = 0; b < nB; b++) if (r() < 0.12) { const m = r() < 0.4 ? 2 : 1; if (b + m <= nB) awning(s, a0 + b * bw + 0.05, a0 + (b + m) * bw - 0.05, gf + (f + 1) * fh - SLAB - 0.05, -R + 0.1, P + 0.3, 0.6 + r() * 0.5, seed + (r() < 0.85 ? 0 : 3), seed % 3 ? L.cloth : L.stripe); b += m - 1; }
      };
      const party = r() < 0.4 ? 0.55 : 0.07;
      const folk = (s, u0, u1, y, out) => { if (!near || dT > 75 || s.face < -0.2) return; for (let u = u0 + 0.4; u < u1 - 0.4; u += 3.2) if (r() < party) for (let q = 1 + Math.floor(r() * 3.4), v = u + r() * 1.2; q > 0 && v < u1 - 0.3; q--, v += 0.5 + r() * 0.35) { const p = at(s, v, y, out - r() * 0.12); people.push([p[0], p[1], p[2], Math.atan2(s.nw[0], s.nw[2]) + (r() - 0.5) * 0.9]); } };
      // ---- what stands on a flat roof ----
      const plant = (y, a, b, c, e) => {
        const mw = b - a, md = e - c, cx = (a + b) / 2, cz = (c + e) / 2; if (mw < 5 || md < 5) return;
        box(cx + (r() - 0.5) * mw * 0.4, cz + (r() - 0.5) * md * 0.3, y, y + 2.5, 3.2, Math.min(md * 0.5, 4.4), L.T0, 3, STONE, L.flat);
        if (!mid || far0 > 200) return;
        const px = () => a + 1 + r() * (mw - 2), pz = () => c + 1 + r() * (md - 2);
        for (let q = 1 + Math.floor(r() * 3); q > 0; q--) box(px(), pz(), y, y + 1.0 + r() * 0.7, 0.55, 0.55 + r() * 1.4, L.T0, 3, STONE);
        if (near) { for (let q = Math.floor(r() * 4); q > 0; q--) box(px(), pz(), y, y + 0.9, 1.1, 0.5, L.T0, 3, [0.5, 0.5, 0.49]); if (r() < 0.5) box(cx + r() * 2, cz + r() * 2, y + 2, y + 5.5, 0.06, 0.06, L.T0, 3, [0.2, 0.2, 0.2]); }
      };
      const hedge = (s, u0, u1, y, out, hh) => { for (let u = u0; u < u1 - 0.6;) { const l = Math.min(u1 - u, 0.8 + r() * 2.6), h = hh * (0.6 + r() * 0.6), g = [0.5, 0.5, 0.5]; if (r() < 0.62) { plain(s, u, u + l, y, y + h, out, L.leaf, 1.6, g); level(s, u, u + l, y + h, out - 0.55, out, true, L.leaf, 1.6, g, 1); cheek(s, u, y, y + h, out - 0.55, out, -1, L.leaf, 1.6, g, 0.8); cheek(s, u + l, y, y + h, out - 0.55, out, 1, L.leaf, 1.6, g, 0.8); } u += l + r() * 0.8; } };

      const X0 = -w / 2, X1 = w / 2, Z0 = -d / 2, Z1 = d / 2, in0 = new Map(S.map(s => [s, 0.3])); // (how far inside each side the shadow's box stands)
      if (kind === 'low' || nf < 1) {
        for (const s of S) { ground(s, 0); if (s.back) back(s); else if (!s.hid) bar(s, -s.len / 2 - 0.1, s.len / 2 + 0.1, H - 0.1, H + 0.35, 0.12, -0.1, WHITE); }
        flatRoof(H + 0.02, X0, X1, Z0, Z1); if (near && main.len > 6 && r() < 0.6) hedge(main, -main.len / 2 + 0.3, main.len / 2 - 0.3, H + 0.3, 0, 0.9);
      } else if (kind === 'modern' || kind === 'tower') {
        // which sides carry balconies: the street front; sometimes round the corner; most of a tower's
        const can = s => !s.hid && !s.back && s.cov < 0.2 && s.free > (tower ? 3 : 6) && s.low < gf + 1 && s.len > 5, on = new Set(), wrap = r() < 0.38;
        if (can(main)) on.add(main); for (const s of S) if (s !== main && can(s) && r() < (tower ? 0.86 : main.l === s || main.r === s ? (wrap ? 1 : 0) : 0.55)) on.add(s);
        const R = 0.75 + r() * 0.5, P = Math.min(main.free > 14 ? 0.9 : 0.55, 0.35 + r() * 0.75), bT = r(), shut = !pl.slab && !tower && r() < 0.5, bal = shut ? (bT < 0.45 ? 1 : bT < 0.8 ? 0 : 5) : bT < 0.32 ? 5 : bT < 0.56 ? 3 : bT < 0.82 ? 0 : 4, bay = 3.1 + r() * 0.9, blank = 0.35 + r() * 0.35, lay = tower && r() < 0.35 ? L.F : shut ? (r() < 0.5 ? L.C0 : L.C1) : L.A; // (shut: french windows with shutters behind the balconies)
        const setb = nf >= 4 && r() < 0.62 ? 1 : 0, nT = nf - setb, yT = gf + nT * fh;
        for (const s of S) { ground(s, on.has(s) ? P : 0); if (on.has(s)) { decks(s, nT, R, P, bal, on, lay, bay); in0.set(s, R + 0.35); } else gable(s, gf, yT, blank); }
        flatRoof(yT + 0.02, X0, X1, Z0, Z1);
        // the main roof's edge: over the balconies the last slab, elsewhere a low upstand
        for (const s of S) { if (s.hid || s.back) continue; const q = on.has(s) ? P : 0; bar(s, -s.len / 2 - (on.has(s.l) ? P : 0) - 0.02, s.len / 2 + (on.has(s.r) ? P : 0) + 0.02, yT - SLAB, yT + (setb ? 0.2 : 0.42), q + 0.08, q ? 0 : -0.15, q ? WHITE : wall); if (q) level(s, -s.len / 2 - (on.has(s.l) ? P : 0), s.len / 2 + (on.has(s.r) ? P : 0), yT + 0.03, 0, q, true, L.flat, 6, WHITE, 1); }
        if (setb) {
          // a floor set back behind a terrace, its balustrade and its planting
          const ins = s => on.has(s) ? 2.2 : s.cov > 0.4 ? 0 : 0.9, a = X0 + ins(S[3]), b = X1 - ins(S[2]), c = Z0 + ins(S[1]), e = Z1 - ins(S[0]);
          if (b - a > 3 && e - c > 3) {
            for (const s of S) {
              const g = on.has(s), u0 = -s.len / 2 + ins(s.l), u1 = s.len / 2 - ins(s.r), out = -ins(s);
              cells(s, u0, u1, yT, H, out, g ? L.A : L.B0, bay, { dep: g ? 0.9 : 0, col: WHITE });
              bar(s, u0 - 0.1, u1 + 0.1, H - 0.2, H + 0.12, out + (g ? 0.9 : 0.15), out, WHITE);
              if (g) { railing(s, -s.len / 2 - (on.has(s.l) ? P : 0), s.len / 2 + (on.has(s.r) ? P : 0), yT + 0.2, P - 0.05, bal === 5 ? 0 : bal); if (near || tower) hedge(s, -s.len / 2 + 0.3, s.len / 2 - 0.3, yT + 0.2, P - 0.25, 1.3); }
            }
            flatRoof(H + 0.02, a, b, c, e); plant(H, a, b, c, e);
          }
        } else plant(yT, X0, X1, Z0, Z1);
      } else if (kind === 'office') {
        for (const s of S) { ground(s, 0); if (s.back) back(s); if (s.hid || s.back) continue; if (s.cov > 0.5 || s.free < 4) gable(s, gf, H, 0.7); else cells(s, -s.len / 2, s.len / 2, gf, H, 0, L.F, 3.4); bar(s, -s.len / 2 - 0.12, s.len / 2 + 0.12, H - 0.1, H + 0.5, 0.14, -0.1, wall); }
        flatRoof(H, X0, X1, Z0, Z1); plant(H, X0, X1, Z0, Z1);
      } else {
        // ---- Belle Epoque ----
        const orn = r() < 0.6 ? L.C0 : L.C1, tiled = r() < 0.6, every = r() < 0.35 ? 1 : 2, off = r() < 0.5 ? 0 : 1, longF = r() < 0.4 ? 0 : -1, stoneB = r() < 0.18 ? 2 : 1;
        for (const s of S) {
          ground(s, 0); if (s.back) back(s); if (s.hid || s.back) continue;
          const street = s.cov < 0.3 && s.free > 5 && s.low < gf, u0 = -s.len / 2, e = s.len / 2;
          if (!street || (s !== main && s.face < 0 && r() < 0.5)) gable(s, gf, H, 0.42);
          else {
            // (the top floor stands in the cornice's shade)
            const n = Math.max(1, Math.round(s.len / 3.1)), bw = s.len / n;
            if (nf > 1) cells(s, u0, e, gf, H - fh, 0, orn, bw, { n, v0: 0, v1: nf - 1 }); cells(s, u0, e, H - fh, H, 0, orn, bw, { n, v0: nf - 1, v1: nf, dep: 0.5 });
            if (real) for (let f = 0; f < nf; f++) {
              const y = gf + f * fh + 0.06, long = f === longF && n > 2, set = [];
              if (long) set.push([u0 + 0.5, e - 0.5]); else if (f < nf - (nf > 3 && off ? 1 : 0)) for (let i = 0; i < n; i++) if ((i + off) % every === 0) set.push([u0 + (i + 0.5) * bw - 1.0, u0 + (i + 0.5) * bw + 1.0]);
              for (const [a, b] of set) {
                const P = long ? 0.95 : 0.72, k = u => 8 + (u - u0) / bw, q = ao(s, y), ys = y - 0.2;
                quad([at(s, a, ys, P), at(s, b, ys, P), at(s, b, y + 1.0, P), at(s, a, y + 1.0, P)], s.nw, k(a), f - 0.2 / fh, k(b), f + 1.0 / fh, wall, q, q, [orn[0], orn[1], seed, 1], [bw / 0.05, fh / 0.025, P / 0.02, stoneB]);
                if (long || r() < 0.25) folk(s, a, b, y, P - 0.3);
                level(s, a, b, ys, 0, P, false, L.T0, 3, paleW, q * 0.5); if (near) level(s, a, b, y, 0, P, true, L.T0, 3, paleW, q * 0.7);
                for (const sg of [-1, 1]) { const u = sg < 0 ? a : b, p = sg > 0 ? [at(s, u, ys, P), at(s, u, ys, 0), at(s, u, y + 1, 0), at(s, u, y + 1, P)] : [at(s, u, ys, 0), at(s, u, ys, P), at(s, u, y + 1, P), at(s, u, y + 1, 0)]; quad(p, Nw(s.t[0] * sg, 0, s.t[1] * sg), 0, -0.2, P / 2.4, 1, wall, q * 0.8, q * 0.8, [L.T0, 1, seed, 3], [48, 120, 0, stoneB]); }
                if (near) { const nk = Math.max(2, Math.round((b - a) / 2.6) + 1); for (let i = 0; i < nk; i++) { const u = a + 0.25 + (b - a - 0.5) * i / (nk - 1); plain(s, u - 0.09, u + 0.09, y - 0.5, ys, 0.42, L.T0, 3, paleW, 0.6); cheek(s, u + 0.09, y - 0.5, ys, 0, 0.42, 1, L.T0, 3, paleW, q * 0.6); cheek(s, u - 0.09, y - 0.5, ys, 0, 0.42, -1, L.T0, 3, paleW, q * 0.6); } }
              }
            }
          }
          // the first floor's ledge, a string course under the top floor, and the cornice in two steps
          if (far0 < 200 && s.low < gf) bar(s, u0 - 0.1, e + 0.1, gf - 0.16, gf + 0.06, 0.2, 0, paleW); if (near && nf > 2 && s.low < gf + fh) bar(s, u0 - 0.06, e + 0.06, H - fh - 0.12, H - fh + 0.06, 0.12, 0, paleW);
          if (far0 < 80) bar(s, u0 - 0.14, e + 0.14, H - 0.42, H - 0.16, 0.2, 0, paleW); bar(s, u0 - 0.5, e + 0.5, H - 0.16, H + 0.1, tiled ? 0.62 : 0.5, 0, paleW);
        }
        if (tiled) {
          // a hipped roof of canal tiles
          const ov = 0.72, a = X0 - ov, b = X1 + ov, c = Z0 - ov, e = Z1 + ov, y = H + 0.1, al = b - a > e - c, h2 = Math.min(b - a, e - c) / 2, rise = h2 * 0.42, sl = Math.hypot(h2, rise), cs = h2 / sl, sn = rise / sl;
          const P = [Wd(a, y, e), Wd(b, y, e), Wd(b, y, c), Wd(a, y, c)], Q = al ? [Wd(a + h2, y + rise, (c + e) / 2), Wd(b - h2, y + rise, (c + e) / 2)] : [Wd((a + b) / 2, y + rise, c + h2), Wd((a + b) / 2, y + rise, e - h2)];
          const slope = (p, nX, nZ, l) => quad(p, Nw(nX * sn, cs, nZ * sn), 0, 0, l / 2.4, sl / 2.4, WHITE, 1, 1, [L.tile, 1, seed, 2], RL), lx = b - a, lz = e - c;
          if (al) { slope([P[0], P[1], Q[1], Q[0]], 0, 1, lx); slope([P[2], P[3], Q[0], Q[1]], 0, -1, lx); slope([P[1], P[2], Q[1], Q[1]], 1, 0, lz); slope([P[3], P[0], Q[0], Q[0]], -1, 0, lz); }
          else { slope([P[0], P[1], Q[1], Q[1]], 0, 1, lx); slope([P[2], P[3], Q[0], Q[0]], 0, -1, lx); slope([P[1], P[2], Q[0], Q[1]], 1, 0, lz); slope([P[3], P[0], Q[1], Q[0]], -1, 0, lz); }
          if (mid) for (let q = 1 + Math.floor(r() * 3); q > 0; q--) box((r() - 0.5) * w * 0.6, (r() - 0.5) * d * 0.6, H + 0.4, H + rise * 0.6 + 1.5, 0.6, 0.6 + r() * 1.2, L.T0, 3, paleW);
        } else {
          flatRoof(H + 0.1, X0 - 0.4, X1 + 0.4, Z0 - 0.4, Z1 + 0.4); plant(H + 0.1, X0 + 1, X1 - 1, Z0 + 1, Z1 - 1);
          for (const s of S) if (!s.hid && s.cov < 0.5) railing(s, -s.len / 2, s.len / 2, H + 0.1, 0.1, 2);
        }
      }
      // ---- landmarks, a few to a town: a hall crowned by a drum and a copper dome gone green, a church's bell tower ----
      const hall = !solo && !tower && w * d > 380 ? (it.seed >> 2) % 23 : -1;
      if (hall === 0 && mid) {
        const R = Math.min(w, d) * 0.22, y0 = H + 0.1, NS = 20, cu = [0.17, 0.27, 0.225];
        const ring = (r0, y1, r2, y2, lay, sc, c) => { const sl = Math.hypot(r2 - r0, y2 - y1), nh = (y2 - y1) / sl, nv = (r0 - r2) / sl; for (let i = 0; i < NS; i++) { const a = i / NS * Math.PI * 2, b = (i + 1) / NS * Math.PI * 2, m = (a + b) / 2, P = (an, q, y) => Wd(Math.sin(an) * q, y, Math.cos(an) * q); quad([P(a, r0, y1), P(b, r0, y1), P(b, r2, y2), P(a, r2, y2)], Nw(Math.sin(m) * nh, nv, Math.cos(m) * nh), i * 0.4, 0, (i + 1) * 0.4, sl / sc, c, 1, 1, [lay, 1, seed, 2], FLAT); } };
        ring(R * 1.08, y0, R * 1.08, y0 + 3.4, L.T0, 3, paleW); ring(R * 1.2, y0 + 3.4, R * 1.2, y0 + 3.8, L.T0, 3, paleW); ring(R * 1.2, y0 + 3.8, R, y0 + 3.85, L.T0, 3, paleW);
        for (let q = 0; q < 6; q++) { const a = q / 6 * Math.PI / 2, b = (q + 1) / 6 * Math.PI / 2; ring(R * Math.cos(a), y0 + 3.85 + R * 0.95 * Math.sin(a), Math.max(0.5, R * Math.cos(b)), y0 + 3.85 + R * 0.95 * Math.sin(b), L.T0, 3, cu); }
        const yt = y0 + 3.85 + R * 0.95; ring(0.6, yt - 0.3, 0.55, yt + 1.6, L.T0, 3, paleW); ring(0.75, yt + 1.6, 0.05, yt + 2.9, L.T0, 3, cu);
      } else if (hall === 1) {
        const cx = X1 - 3.2, cz = Z1 - 3.2, tH = H + 13, c = paleW; box(cx, cz, 0, tH, 5.2, 5.2, L.T0, 3, c); box(cx, cz, tH - 6.4, tH - 6, 5.6, 5.6, L.T0, 3, WHITE); box(cx, cz, tH, tH + 0.35, 5.8, 5.8, L.T0, 3, WHITE);
        // (the bells' arches, one on each face, and a tiled cap)
        for (const [a, b, c2, e2] of [[0, 1, 1, 0], [0, -1, -1, 0], [1, 0, 0, -1], [-1, 0, 0, 1]]) { const P = (u, y, o1) => Wd(cx + a * o1 + c2 * u, y, cz + b * o1 + e2 * u); quad([P(-1.7, tH - 5.8, 2.63), P(1.7, tH - 5.8, 2.63), P(1.7, tH - 0.6, 2.63), P(-1.7, tH - 0.6, 2.63)], Nw(a, 0, b), 0, 0, 1, 1, paleW, 1, 1, [L.E[0], 1, seed, 0], [68, 184, 0, 9]); quad([P(-2.9, tH + 0.35, 2.9), P(2.9, tH + 0.35, 2.9), P(0, tH + 4.2, 0), P(0, tH + 4.2, 0)], Nw(a * 0.8, 0.6, b * 0.8), 0, 0, 2.4, 2, WHITE, 1, 1, [L.tile, 1, seed, 2], RL); }
      }
      // ---- the box that casts its shadow ----
      const HS = lite ? 400 : 200, hk = Math.floor(it.x / HS) + ',' + Math.floor(it.y / HS); let h = hulls.get(hk); if (!h) hulls.set(hk, h = { p: [], i: [] });
      const a = X0 + in0.get(S[3]), b = X1 - in0.get(S[2]), c = Z0 + in0.get(S[1]), e = Z1 - in0.get(S[0]);
      if (b > a && e > c) { const k = h.p.length / 3; for (const y of [-3, H - 0.1]) for (const [x, z] of [[a, c], [b, c], [b, e], [a, e]]) h.p.push(...Wd(x, y, z)); for (const [p, q, s, t] of [[0, 1, 2, 3], [7, 6, 5, 4], [0, 4, 5, 1], [1, 5, 6, 2], [2, 6, 7, 3], [3, 7, 4, 0]]) h.i.push(k + p, k + q, k + s, k + p, k + s, k + t); }
    }
    yield 'city meshes';
    const mat = C.material(lite), out = [], SH = F1.R3Shadow;
    for (const b of chunks.values()) { meshesOf(b, mat, out); yield 'city chunk'; }
    if (SH) for (const h of hulls.values()) {
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(h.p, 3)); g.setIndex(h.i); g.computeBoundingSphere();
      const m = new THREE.Mesh(g, C.hullMat || (C.hullMat = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide, colorWrite: false, depthWrite: false })));
      m.castShadow = true; m.receiveShadow = false; m.layers.set(SH.SHADOW_ONLY); m.userData.noSplit = true; m.userData.noProxy = true; m.userData.shadowProxy = true; out.push(m);
    }
    for (const m of out) { if (lite && !m.userData.shadowProxy) m.onBeforeRender = C.envHook; o.root.add(m); }
    out.people = people; C.stats = Object.assign(stats, { people: people.length, chunks: chunks.size, hulls: hulls.size, ms: Math.round(performance.now() - t0), MB: +(stats.q * 4 * 36 / 1048576).toFixed(1) });
    return out;
  };
  F1.R3City = C;
})(typeof window !== 'undefined' ? window : globalThis);
