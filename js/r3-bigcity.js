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
//   night    lamps on the fronts' foot and ledges that throw their light up the wall (cC: colour and strength, cD: where they stand
//            and how), windows lit by zones and floors, lines of light, the street's glow, a faint halo round every sign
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
  const CU = C.U = { cyC: { value: null }, cyD: { value: null }, cyL: { value: null }, cyEnv: { value: null }, cyCube: { value: V3(1 / 768, 1 / 512, 7) }, bcTint: { value: TINT }, bcAcc: { value: ACC }, bcG: { value: 0 }, bcGlow: { value: V3(0.2, 0.15, 0.1) }, bcTown: { value: V3(0.04, 0.04, 0.04) }, bcTail: { value: 0 }, bcT: { value: 0 } };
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
  const VERT = 'attribute vec2 cUv; attribute vec4 cT, cA, cB, cC, cD; varying vec2 vCu; varying vec4 vCt; flat varying vec4 vCa, vCb, vCc, vCd; flat varying vec3 vCn;\n';
  // (a line of light is a third of a metre wide: far off it is kept near a pixel wide and gets dimmer instead, so it does not break up)
  const VSET = `\n  vCu = cUv; vCt = cT; vCa = cA; vCb = cB; vCc = cC; vCd = cD; vCn = normalize(normal);
  if (mod(cA.w, 8.0) > 3.5 && cB.z > 0.5) { float tw = max(0.0, distance((modelMatrix * vec4(transformed, 1.0)).xyz, cameraPosition) * 0.0011 / projectionMatrix[1][1] - 0.16); transformed += (cB.z > 1.5 ? vec3(0.0, cUv.y - 0.5, 0.0) : vec3(vCn.z, 0.0, -vCn.x) * (cUv.x - 0.5)) * 2.0 * tw; vCt.a = 0.16 / (0.16 + tw); }`;
  const COMMON = `varying vec2 vCu; varying vec4 vCt; flat varying vec4 vCa, vCb, vCc, vCd; flat varying vec3 vCn;
uniform vec3 bcAcc[8], bcTint[8]; uniform vec3 bcGlow, bcTown; uniform float bcG, bcTail;
float cyH(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
// cyEm in the scene's own light (a lamp by day is nothing beside the sun), bcEp in the picture's
vec3 cyEm = vec3(0.0), bcEp = vec3(0.0); float cyAO = 1.0, cyGl = 0.0, cyFront = 1.0, cyY = 0.0, cyDp = 0.0, cyFh = 3.0, cyIn = 0.0, cyCov = 0.0;
// The lamps on a front. They stand on its foot, or on a ledge every so many floors, one at every pier, and each throws a cone of
// light up the wall: scallops at first, run together a few metres up, and gone after ten or twenty. vCc: their colour and
// strength. vCd: x where they stand (metres over the town's ground), y from ledge to ledge (floors on a front of bays, quarter
// metres on a plain wall), z how far the light reaches (half metres), w: 1 they hang there and shine down, 2 one even wash,
// 4 only on every second or third pier, 8 no lamps but a line of light at the floors, and 16 more: lamps at the head as well as at
// the foot (y then the wall's height in metres), so that a tower is bright low down and at its crown and dark between
// (paint pales under a floodlight: it is the lamp's colour one sees by night, and a tan wall under a white lamp is a white wall)
vec3 bcPale(vec3 c) { return mix(c, vec3(dot(c, vec3(0.3, 0.5, 0.2))), 0.65); }
// A town lights its own walls a little, all the way up: warmer and stronger low down. Dark stone and glass get their share too (a
// wall is never as black as its paint), glass less than stone, so that windows stay the dark holes in a wall
vec3 bcBase(vec3 c, float gl, float h) { return mix(0.45 * bcPale(c) + 0.17, vec3(0.17, 0.2, 0.24), gl) * bcTown * mix(vec3(0.78, 0.8, 0.86), vec3(1.4, 1.25, 1.05), exp(-max(h, 0.0) / 38.0)); }
// (a roof looks at the sky: hardly any of the street's light gets up there, and what lies on it is old and dark)
float bcRoof(vec3 wp, vec3 n) { return step(0.5, n.y) * smoothstep(2.0, 5.0, wp.y - bcG); }
float bcLamp(vec3 wp, float t, float W, float H, bool bay) {
  if (vCc.a < 0.004) return 0.0; // (flat over the wall, so the pixels round one all take the same way)
  float m = vCd.w, h = wp.y - bcG - vCd.x, k = 0.0; vec2 fd = fwidth(vCu); bool two = m > 15.5; if (two) m -= 16.0;
  if (m > 7.5) { if (h < 0.0 || !bay) return 0.0; float fw = fd.y, y = vCu.y / max(vCd.y, 1.0), w = 0.16 / (H * max(vCd.y, 1.0)), a = fw / max(vCd.y, 1.0); y = abs(fract(y + 0.5) - 0.5); return smoothstep(w + a, max(w - a, 0.0), y) * min(1.0, w / max(a, 1e-4) + 0.25) * 1.5; }
  if (mod(m, 2.0) > 0.5) h = -h; else if (!two && vCd.y > 0.5 && h > -1.0) { float p = bay ? vCu.y / vCd.y : max(h, 0.0) / (vCd.y * 0.25), i = floor(p); h = (p - i) * vCd.y * (bay ? H : 0.25) - (i > 0.5 ? 0.45 : 0.0); k = cyH(vec2(i, vCa.z)); }
  if (h < 0.0) return 0.0;
  float u = bay ? vCu.x : t / 3.4, w = bay ? W : 3.4, q = bay && W < 3.4 ? 0.5 : 1.0; u *= q; w /= q;
  float j = floor(u + 0.5), d = abs(u - j) * w, fall = mix(exp(-h / (vCd.z * 0.5)), 1.0, two ? 0.45 * bcTail : bcTail) * (1.0 - 0.3 * k); // (bcTail: what of the light goes on up the whole wall)
  if (two) fall = min(fall + 0.6 * exp((h - vCd.y) / 3.5), 1.1);
  if (mod(m, 8.0) > 3.5) { float a = bay ? fd.x * W : 0.05; return fall * smoothstep(0.42 + a, max(0.42 - a, 0.0), d) * min(1.0, 0.42 / max(a, 0.01)); }
  if (mod(m, 4.0) > 1.5) return fall * 0.8;
  // (one lamp in sixteen is out: only its neighbours' light reaches there)
  float c = 0.45 + 0.4 * h, e = d - w * step(cyH(vec2(j, k * 7.0 + vCa.z)), 0.06); return fall * (0.12 + 0.95 * exp(-e * e / (c * c)));
}
// Which rooms are lit. A front is not dotted evenly: blocks of three to six floors by some bays share a mood, nearly dark or
// mostly lit, in an office some floors burn from end to end and the rest is lit by runs of rooms. ty as the room's (below)
// a hotel behind a glass front: its rooms are lit in runs along a floor, each window two panes wide and three high over a dark
// sill, brightest under the ceiling
// the lamp by a balcony's door, one door in three: two bays share a balcony, x in bays, y over the slab, z how far before the wall
// behind; round on the wall, the ceiling and the floor
vec3 bcDoor(float x, float y, float z, float fl, float W) {
  float i = floor(x * 0.5), r = cyH(vec2(i, fl) + vCa.z + 2.2); if (r > 0.64) return vec3(0.0);
  vec3 d = vec3((x - i * 2.0 - (r < 0.32 ? 0.88 : 1.88)) * W, y - 2.1, z - 0.12); float q = dot(d, d); return vec3(1.0, 0.64, 0.34) * max(1.0 / (1.0 + 3.0 * q) - 0.07, 0.0);
}
bool bcSheer(float ty) { return vCa.x == ${L.G1[0]}.0 && ty > 0.5 && ty < 1.5; }
float bcPanes(vec2 p) { vec2 f = fract(p), fw = fwidth(vCu) * 0.7, q = vec2(f.x * 2.0, (f.y - 0.24) * 3.95), e = abs(fract(q + 0.5) - 0.5), w = vec2(0.05, 0.07); vec2 l = smoothstep(w - fw * vec2(2.0, 3.95), w + fw * vec2(2.0, 3.95) + 0.001, e); return smoothstep(0.22 - fw.y, 0.24 + fw.y, f.y) * l.x * l.y * (0.45 + 0.85 * f.y * f.y); }
float bcShare() { float l = floor(vCb.w / 64.0); return l < 0.5 ? 0.07 : l < 1.5 ? 0.2 : l < 2.5 ? 0.42 : 0.85; }
float bcOn(vec2 p, float ty) {
  if (ty > 1.5 && ty < 3.5) return 1.0; if (ty > 4.5) return 0.0;
  float s = vCa.z, sh = bcShare(); vec2 c = floor(vec2(ty < 0.5 ? p.x / 3.0 : p.x, p.y)), z = floor((c + s * vec2(1.7, 2.9)) / (vec2(ty < 0.5 ? 2.0 : 3.0, 3.0) + floor(vec2(fract(s * 0.37) * 3.0, fract(s * 0.61) * 4.0))));
  float m = cyH(z + s), k = sh * (m < 0.34 ? 0.2 : m < 0.74 ? 0.8 : 1.6), f = cyH(vec2(c.y * 1.3 + 3.7, s + 5.1));
  if (ty < 0.5) { if (f < sh * 0.3) k = 0.9; else c.x = floor((c.x + f * 31.0) / (1.0 + floor(3.0 * fract(f * 17.0)))); } else { k *= f < 0.3 ? 0.35 : f < 0.8 ? 1.0 : 1.9; if (bcSheer(ty)) c.x = floor((c.x + f * 31.0) / (2.0 + floor(3.0 * fract(f * 17.0)))); }
  // (each half of a room's window has its own curtain, drawn down some way, and its own share of the light)
  vec2 w = vec2(floor(p.x * (ty < 0.5 ? 1.0 : 2.0)), c.y) + s; float q = cyH(w * 1.31 + 7.7), b = cyH(w + 4.9), y = fract(p.y);
  return step(cyH(c + s * vec2(3.1, 1.7) + 13.1), max(k, 0.012)) * (ty < 0.5 ? 0.65 + 0.6 * q : (0.25 + 1.05 * q) * mix(1.0, 0.45, smoothstep(-0.03, 0.03, y - 1.0 + 0.75 * b * b)) * (bcSheer(ty) ? 1.5 * bcPanes(p) : 1.0));
}
// the stone ledge the lamps stand on, half a metre high: 1 on it (y the floors up a front of bays), and the shade under it
vec2 bcLedge(float y, float H) { if (vCd.y < 0.5 || vCd.w > 6.5 || y < 0.5) return vec2(0.0, 1.0); float h = fract(y / vCd.y) * vCd.y * H; return vec2(step(h, 0.45), 1.0 - 0.45 * smoothstep(0.9, 0.0, vCd.y * H - h)); }
// no two rooms are lit alike: a hotel's lamps are warm, some neutral, some one lamp behind a curtain, some a television; an
// office's go by the floor, mostly a cool white
vec3 bcHue(vec2 p, float ty) {
  if (ty > 1.5 && ty < 3.5) return vec3(1.0);
  vec2 c = floor(vec2(ty < 0.5 ? p.x / 3.0 : p.x, p.y)); float h = cyH((ty < 0.5 ? vec2(4.0, c.y) : c) * 1.13 + vec2(5.3, 9.1) + vCa.z), g = cyH(c * 1.7 + vCa.z + 2.2); if (bcSheer(ty)) h *= 0.66;
  if (ty < 0.5) return (h < 0.52 ? vec3(0.7, 0.9, 1.0) : h < 0.72 ? vec3(0.82, 1.0, 0.95) : h < 0.92 ? vec3(1.0, 0.94, 0.8) : vec3(1.0, 0.76, 0.46)) * (0.55 + 0.6 * g);
  return (h < 0.3 ? vec3(1.0, 0.75, 0.47) : h < 0.66 ? vec3(1.0, 0.92, 0.79) : h < 0.85 ? vec3(0.84, 0.94, 1.0) : h < 0.94 ? vec3(0.45, 0.32, 0.2) : vec3(0.4, 0.52, 0.8)) * (0.2 + 1.35 * g * g * g);
}
// a car park's blades and sheets of mesh fill its openings and end at the floors' edges: over the parapet every bay is the plain one
vec3 bcLeaf(vec2 p, vec3 t) { t = mix(vec3(dot(t, vec3(0.34))), t, 0.6) * vec3(1.0, 0.96, 0.8); return (t + 0.02) * (0.75 + 0.45 * sin(p.x * 1.3 + 2.0 * sin(p.y * 0.9)) * sin(p.y * 1.7 + 0.6 * p.x)); } // (planting behind the glass of a garden hall, lit from its foot)
float bcDeck(float lay, float y) { return vCa.x == 42.0 && abs(y - 0.6117) > 0.2617 ? 42.0 : lay; }
`;
  // The room behind clear glass, by interior mapping: v the view ray in the wall's frame (right, up, in). ty: 0 an office
  // floor (three bays, whole floors on or off), 1 a hotel room, 2 a shop or a lobby, 3 a car park's deck, 4 a flat.
  const ROOM = `vec3 bcRoom(vec2 p, vec3 v, float W, float H, float ty, float clear, float dist, inout vec3 c) {
  float on = bcOn(p, ty); vec3 li = bcHue(p, ty);
  float k = ty < 0.5 || ty > 2.5 && ty < 3.5 ? 3.0 : ty > 1.5 && ty < 2.5 ? 2.0 : 1.0, D = ty < 0.5 ? 8.0 : ty > 2.5 && ty < 3.5 ? 16.0 : ty > 1.5 && ty < 2.5 ? 9.0 : 5.0;
  vec2 q = vec2(p.x / k, p.y), id = floor(q), f = q - id; id += vCa.z * vec2(3.1, 1.7); W *= k;
  vec3 d = vec3(v.x / W, v.y / H, max(v.z, 0.02) / D); d += vec3(1e-4) * (step(0.0, d) * 2.0 - 1.0); vec3 o = vec3(f, 0.0), tv = (step(0.0, d) - o) / d;
  float t = min(tv.x, min(tv.y, tv.z)), r1 = cyH(id), r2 = cyH(id + 7.3), r3 = cyH(id + 13.1), fine = smoothstep(420.0, 160.0, dist);
  vec3 h = o + d * t, rc, e; bool back = t == tv.z, up = t == tv.y && d.y > 0.0, dn = t == tv.y && d.y < 0.0;
  if (ty < 0.5) {
    vec2 g = fract(vec2(h.x * W / 2.4, h.z * D / 2.0)); float pan = up ? mix(0.12, step(abs(g.x - 0.5), 0.27) * step(abs(g.y - 0.5), 0.16), fine) : 0.0;
    rc = up ? vec3(0.72) : dn ? vec3(0.2, 0.21, 0.23) : mix(vec3(0.55, 0.54, 0.5), vec3(0.36, 0.42, 0.47), r1);
    if (back) rc *= 1.0 - 0.55 * step(h.y, 0.34) * step(0.35, fract(h.x * W / 1.7 + r2)) - 0.3 * step(0.8, fract(h.x * 3.0 + r1));
    e = (rc * (0.42 - 0.16 * h.z) + pan * 1.9) * li * on;
  } else if (ty > 1.5 && ty < 2.5) {
    vec2 g = fract(vec2(h.x * W, h.z * D) / 1.6) - 0.5; float dl = up ? mix(0.05, step(dot(g, g), 0.012), fine) : 0.0;
    rc = up ? vec3(0.66, 0.62, 0.55) : dn ? mix(vec3(0.4, 0.34, 0.27), vec3(0.5), r2) : mix(vec3(0.62, 0.5, 0.36), vec3(0.6, 0.6, 0.58), r1);
    float wl = up || dn ? 1.0 : 0.3 + 0.95 * exp(-3.2 * (1.0 - h.y));
    if (!up && !dn) { vec2 s = vec2(back ? h.x * W : h.z * D, h.y * H) / vec2(0.55, 0.62), si = floor(s), sf = fract(s) - 0.5; float g0 = cyH(si + id), g1 = cyH(si.yx + id + 4.0), sv = step(0.6, r1) * step(h.y, 0.4 + 0.25 * r2) * fine; vec3 gd = mix(vec3(0.5 + 0.6 * g0), clamp(abs(fract(r2 * 3.0 + 0.3 * g1 + vec3(0.0, 0.67, 0.33)) * 6.0 - 3.0) - 1.0, 0.0, 1.0), 0.32) * (0.12 + 0.7 * g0); if (r1 < 0.35) { vec2 a = abs(vec2(fract(h.x * W / 2.7 + r2) - 0.5, h.y * H - 1.9)); rc *= 1.0 - (back ? 1.0 : 0.0) * fine * step(max(a.x * 2.7, a.y), 0.7 + 0.3 * r2) * vec3(0.25 + 0.4 * r3, 0.4, 0.62 - 0.4 * r3); } rc = mix(rc, gd * step(abs(sf.x), 0.3 + 0.2 * g1) * step(sf.y, 0.3 * g1) + step(0.42, sf.y) * vec3(0.5, 0.42, 0.3) + 0.04, sv); }
    { float tp = 0.32 / d.z; vec2 pp = vec2((f.x + d.x * tp) * W / 1.1, (f.y + d.y * tp) * H); float pr = cyH(vec2(floor(pp.x), id.x + id.y * 7.0)), px = (fract(pp.x) - 0.3 - 0.4 * pr) * 1.1, w1 = pp.y > 1.42 ? 0.1 : pp.y > 0.85 ? 0.21 : 0.15; if (tp < t && pr > 0.72 && pp.y > 0.0 && pp.y < 1.68 && abs(px) < w1 && dist < 160.0) { rc = mix(vec3(0.05, 0.05, 0.07), vec3(0.3, 0.16, 0.12), step(1.42, pp.y)); wl = 1.0; dl = 0.0; } }
    rc *= 1.0 - 0.6 * step(h.z, 0.995) * step(0.3, h.z) * step(h.z, 0.7) * step(h.y, 0.19) * step(0.4, r2);
    li = mix(vec3(1.0, 0.82, 0.58), vec3(0.95, 0.97, 1.0), r2); if (r3 > 0.94) li = r3 > 0.965 ? vec3(0.42, 0.62, 1.0) : vec3(1.0, 0.36, 0.62); e = (rc * wl * (0.8 + 0.5 * r3) * (1.0 - 0.3 * h.z) + dl * 3.0) * li;
  } else if (ty > 2.5 && ty < 3.5) {
    float tb = up ? mix(0.05, step(abs(fract(h.z * 3.0) - 0.5), 0.035) * step(fract(h.x * W / 3.0), 0.5), fine) : 0.0;
    rc = up ? vec3(0.4) : dn ? vec3(0.24) : vec3(0.42, 0.41, 0.39); float tc = 0.1 / d.z; vec2 cp = vec2((f.x + d.x * tc) * W / 2.6, (f.y + d.y * tc) * H), cf = vec2(fract(cp.x) - 0.5, cp.y); float cr = cyH(vec2(floor(cp.x), id.y) + id.x);
    if (tc < t && cr > 0.25 && cp.y > 0.0 && (abs(cf.x) < 0.36 && cp.y < 0.95 || abs(cf.x) < 0.3 && cp.y < 1.5)) { rc = cp.y > 0.95 ? vec3(0.03) : mix(vec3(0.05), vec3(0.5, 0.52, 0.55), fract(cr * 17.0)); if (fract(cr * 7.0) > 0.8) rc = vec3(0.3, 0.05, 0.04); tb = 0.0; }
    e = (rc * (0.1 + 0.3 * exp(-22.0 * pow(abs(fract(h.z * 3.0) - 0.5), 2.0)) + (back ? 0.05 : 0.0)) * (0.7 + 0.6 * cyH(vec2(id.y, 3.0))) + tb * 2.0) * mix(vec3(0.9, 1.0, 0.95), vec3(1.0, 0.86, 0.66), step(0.5, fract(vCa.z * 0.37))); c = mix(c, rc * 0.16 * (1.0 - 0.7 * h.z), clear); return e;
  } else {
    rc = up ? vec3(0.7) : dn ? vec3(0.22, 0.17, 0.13) : mix(vec3(0.62, 0.54, 0.44), vec3(0.42, 0.44, 0.47), r1);
    if (back) rc *= 1.0 - 0.5 * step(h.y, 0.42) * step(abs(h.x - 0.35 - 0.3 * r2), 0.24); vec2 lq = abs(h.xy - vec2(0.2 + 0.6 * r1, 0.4)) * vec2(W, H); float lamp = back ? smoothstep(0.05, 0.0, max(lq.x - 0.2, lq.y - 0.15)) * fine : 0.0;
    e = (rc * (0.34 + 0.35 * r1) + lamp * 2.0) * li * on;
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
    else cyEm += col * s.gl * (1.0 - clear) * step(0.025, col.r) * bcOn(vCu, ty) * bcHue(vCu, ty) * (0.6 + 0.8 * fract(vCu.y)) * (0.5 + cyH(floor(vCu * vec2(3.0, 1.0)) + 3.3)) * (ty < 0.5 ? 1.25 : 2.3);
    { vec2 lg = bcLedge(vCu.y, H); float o = 1.0 - lg.x; col = mix(col, wall * dirt, lg.x); cyEm *= o; cyGl *= o; cyIn *= o; n *= o; cyAO *= lg.y; }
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
        float td = ((ut > 0.0 ? ceil(vCu.x * 0.5) : floor(vCu.x * 0.5)) * 2.0 - vCu.x) / (abs(ut) < 1e-4 ? 1e-4 : ut); bool dv = td < t; t = min(t, td); float y2 = y + vd.y * t;
        if (y2 > Hc) { bc = vec3(0.6, 0.59, 0.56); ba = 0.42; }
        else if (y2 < 0.0) { bc = vec3(0.32, 0.3, 0.27); ba = 0.5; }
        else if (dv) { bc = wall * 0.9; ba = 0.45; }
        else {
          vec2 p2 = vec2(vCu.x + dot(vd, T) * t / W, n0 + y2 / H); CyS s = cyCell(p2, dx, dy, wall * dirt, acc); bc = s.c; bn = s.n; float cl = 1.0 - smoothstep(0.06, 0.2, s.m), hh = Hc - y2;
          if (cl > 0.01) cyEm = bcRoom(p2, vec3(dot(vd, T), vd.y, vn), W, H, ty, cl, dist, bc) * cl * (1.0 - cv);
          cyEm += s.c * s.gl * (1.0 - cl) * (1.0 - cv) * step(0.025, s.c.r) * bcOn(p2, ty) * bcHue(p2, ty) * 2.4;
          ba = s.ao * mix(0.25, 0.92, hh / sqrt(hh * hh + D * D)); cyGl = max(rg, s.gl * (1.0 - cv) * 0.6);
        }
        if (ty < 1.5 || ty > 3.5) { float t2 = y2 > Hc ? (Hc - y) / vd.y : y2 < 0.0 ? -y / vd.y : t; cyEm += bc * (1.0 - cv) * bcDoor(vCu.x + ut * t2, clamp(y2, 0.0, Hc), D - vn * t2, n0, W); }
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
  } else { col = vec3(0.3); bcEp += wall * mix(0.35, 1.7, nk) * sqrt(vCt.a); cyR = 0.4; }
  // (the lamps on the front light its wall, glass sends hardly any of it back; the street's own glow lies on whatever stands low
  // over it. A line of light at the floors is a lamp itself)
  if (kind < 3.5) { vec3 lc = vCc.rgb * vCc.rgb * vCc.a, pl = bcPale(col); float lk = nk > 0.0 ? bcLamp(wp, dot(wp, T), W, H, kind < 1.5) : 0.0; float ll = step(7.5, vCd.w) * step(vCd.w, 15.5); bcEp += nk * (lc * lk * ll + ((ty > 4.5 && kind < 0.5 ? mix(col, bcLeaf(vCu, texture(cyC, vec3(vCu * vec2(0.9, 1.3), ${L.leaf}.0), -0.5).rgb), cyGl) : pl * (1.0 - 0.84 * cyGl)) * lc * (2.4 * lk * (1.0 - ll)) + (pl + bcF0 * cyGl * 0.13) * bcGlow * exp(-max(wp.y - bcG, 0.0) / 16.0) * (1.0 - 0.4 * N.y) * (1.0 - 0.9 * bcRoof(wp, N))) * (1.0 - 0.75 * cyIn * step(kind, 0.5)) * mix(1.0, cyAO, 0.6) + bcBase(col, cyGl, wp.y - bcG) * mix(1.0, cyAO, 0.4) * (1.0 - 0.65 * bcRoof(wp, N))); col *= 1.0 - 0.82 * nk * bcRoof(wp, N); }
  cyR = mix(cyR, 0.07, cyGl); cyN = normalize(N + (T * n.x + B * n.y) * (1.0 - smoothstep(60.0, 260.0, dist) * 0.6));
}
// what a pane mirrors low down: the fronts across the street, each its own height, their windows lit at night
vec4 bcOpp(vec3 wp, vec3 vd) {
  // (each pane is a flat mirror hung a hair out of true: the glass's own ripples, seen over forty metres, broke the far windows
  // into blotches. How fine to draw them comes from the wall without the tilt, so no pane's edge shows as a line)
  vec3 N = vCn, T = normalize(vec3(N.z, 0.0, -N.x)), R0 = reflect(vd, N); vec2 pi = floor(vec2(vCu.x * 2.0, vCu.y)) + vCa.z, tl = (vec2(cyH(pi), cyH(pi + 3.7)) - 0.5) * 0.016;
  vec3 R = reflect(vd, normalize(N + T * tl.x + vec3(0.0, tl.y, 0.0))); float t0 = 38.0 / max(dot(R0, N), 0.12), t = 38.0 / max(dot(R, N), 0.12);
  vec2 g0 = vec2((dot(wp, T) + dot(R0, T) * t0) / 3.4, (wp.y + R0.y * t0) / 3.6), fw = fwidth(g0); float u = dot(wp, T) + dot(R, T) * t, y = wp.y - bcG + R.y * t, bi = floor(u / 34.0), r = cyH(vec2(bi, vCa.z)), hB = 14.0 + 95.0 * r * r, in1 = smoothstep(1.5, -1.5, y - hB) * step(0.06, abs(fract(u / 34.0) - 0.5) * 2.0);
  vec2 g = vec2(u / 3.4, y / 3.6), gf = fract(g), e = max(fw, vec2(0.05)); float w = smoothstep(0.2 - e.x, 0.2 + e.x, gf.x) * smoothstep(1.0, 1.0 - 2.0 * e.x, gf.x) * smoothstep(0.34 - e.y, 0.34 + e.y, gf.y) * smoothstep(1.0, 1.0 - 2.0 * e.y, gf.y), h = cyH(floor(g) + bi), l = step(0.72, h) * w * (0.25 + 0.75 * gf.y * gf.y) * (0.4 + 2.2 * (h - 0.72)), av = smoothstep(0.3, 0.8, max(fw.x, fw.y)); l = mix(l, 0.07, av); w = mix(w, 0.5, av);
  return vec4(mix(vec3(1.0, 0.72, 0.42), vec3(0.85, 0.94, 1.0), step(0.45, r)) * l * (0.6 + 0.8 * r) + smoothstep(8.0, 3.0, y) * vec3(0.4, 0.32, 0.22) * smoothstep(-1.0, 1.0, y), in1 * mix(0.75, 0.9, w));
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
  if (kind > 3.5) { col = vec3(0.3); bcEp = wall * mix(0.35, 1.7, nk) * sqrt(vCt.a); return; }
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
  if (kind < 0.5) { vec2 lg = bcLedge(vCu.y, H); c.rgb = mix(c.rgb, wall, lg.x); pane *= 1.0 - lg.x; cyAO *= lg.y; }
  col = c.rgb; vec3 door = front && y > 0.0 && (ty < 1.5 || ty > 3.5) ? col * (1.0 - cyFront) * bcDoor(p.x, cyY, 0.12, floor(p.y), W) : vec3(0.0);
  if (kind < 1.5) {
    vec2 r = floor(vec2(p.x / (ty < 0.5 ? 3.0 : 1.0), p.y)) + vCa.z * vec2(3.1, 1.7); float r3 = cyH(r + 13.1), on = bcOn(p, ty);
    // (a lit floor seen from below shows its ceiling, bright at the head of the pane, and from above its floor)
    float g = clamp(fract(p.y) + 1.6 * vd.y, 0.0, 1.0);
    cyEm = pane * on * (ty < 0.5 ? vec3(0.1 + 0.42 * g * g) : ty < 1.5 ? vec3(0.42) * (0.35 + 0.8 * g) * (0.5 + cyH(floor(p * vec2(3.0, 1.0)) + vCa.z)) : ty < 2.5 ? mix(vec3(0.72, 0.5, 0.28), vec3(0.62, 0.58, 0.5), fract(r3 * 7.0)) * (0.3 + 0.75 * g) * (0.75 + 0.5 * cyH(vec2(floor(p.x * 5.0), floor(p.y * 3.0 + 3.0 * vd.y)) + vCa.z)) : ty < 3.5 ? mix(vec3(0.16, 0.18, 0.17), vec3(0.19, 0.16, 0.12), step(0.5, fract(vCa.z * 0.37))) * (0.25 + 0.9 * g * g) : vec3(0.38) * (0.4 + 0.7 * g)) * 0.72 * bcHue(p, ty) + door;
    if (ty < 2.5 || ty > 3.5) { vec3 R = reflect(vd, N); vec3 F0 = bcTint[int(mod(floor(vCb.w / 8.0), 8.0))]; float f5 = pow(1.0 - clamp(-dot(vd, N), 0.0, 1.0), 5.0), tl = 0.9 + 0.2 * cyH(floor(vec2(p.x * 2.0, p.y))); bcRef = mix(vCh, vCz, smoothstep(0.02, 0.75, R.y)) * mix(0.35, 1.0, smoothstep(-0.1, 0.2, R.y - (1.0 - vCt.a) * 0.9)) * (F0 + (1.0 - F0) * f5) * tl * pane; col *= 1.0 - 0.5 * pane; }
  }
  if (nk > 0.0) { vec3 lc = vCc.rgb * vCc.rgb * vCc.a; float lk = bcLamp(wp, dot(wp, T), W, H, kind < 1.5), ll = step(7.5, vCd.w) * step(vCd.w, 15.5); bcEp += nk * (lc * lk * ll + bcPale(col) * (lc * (2.4 * lk * (1.0 - ll)) * (ty > 4.5 && kind < 0.5 ? 1.0 + 2.2 * pane : 1.0 - 0.84 * pane) + bcGlow * exp(-max(wp.y - bcG, 0.0) / 16.0) * (1.0 - 0.4 * N.y) * (1.0 - 0.9 * bcRoof(wp, N))) * mix(1.0, cyAO, 0.6) + bcBase(col, pane, wp.y - bcG) * mix(1.0, cyAO, 0.4) * (1.0 - 0.65 * bcRoof(wp, N))); col *= 1.0 - 0.82 * nk * bcRoof(wp, N); }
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
    if (cyGl > 0.3 && mod(vCa.w, 8.0) < 1.5) { vec4 bo = bcOpp(vFogWorld, normalize(vFogWorld - cameraPosition)); op *= 1.0 - bo.a * mix(0.6, 1.0, ${NK}); float fr = pow(1.0 - clamp(dot(geometryViewDir, normal), 0.0, 1.0), 5.0); totalEmissiveRadiance += bo.rgb * bo.a * (bcF0 + (1.0 - bcF0) * fr) * cyGl * ${NK} * 0.9 * uSelfK * sl; }
    reflectedLight.indirectDiffuse *= cyAO * sl; reflectedLight.indirectSpecular *= mix(cyAO * sl, op, cyGl); }\n#include <aomap_fragment>`);
  }
  C.envHook = (r, scene) => { const e = scene.environment, h = e && e.image && e.image.height; if (!h) return; CU.cyEnv.value = e; if (CU.cyCube.h !== h) { const mm = Math.log2(h) - 2; CU.cyCube.h = h; CU.cyCube.value.set(1 / (3 * Math.max(Math.pow(2, mm), 112)), 1 / h, mm); } };
  // ---------- the street's light on the trees ----------
  // The trees along these cities' roads (js/r3-eztree.js) take the white of the race's lamps at night (the city's own light
  // reaches them through its map: js/r3-cityfloor.js lightMap), in pools as the lamps stand, up to the lamps' height and as far from the road as the floodlight
  // map reaches. bcTree is black, and adds nothing, wherever no big city stands in the scene.
  const TREE = { boulevard: [0.62, 0.64, 0.54], bay: [0.52, 0.58, 0.55] }, treeOn = new THREE.Vector3(); let treeRoot = null;
  CU.bcTree = { value: V3(0, 0, 0) }; CU.bcPalm = { value: 0 }; C.treeK = 2;
  // Above the lamps a crown is dark, and what is lit is a grey green: leaves under white lamps, seen against the night. A palm on the
  // boulevard has a lamp at its foot (every other one or so): the trunk and the heart of its crown gold, the tips dark.
  const TREEF = `#include <emissivemap_fragment>
  { float tN = step(1e-4, bcTree.r) * ${NK}, tH = vFloodG < -9e3 ? 0.0 : max(vFogWorld.y - vFloodG, 0.0), tU = exp(-max(tH - 4.5, 0.0) / 3.2), tM = vFloodM > 0.0 ? smoothstep(0.02, 0.6, vFloodM) : 0.0;
    if (bcPalm > 0.0 && distance(vFogWorld.xz, vTreeO) < 0.62 && tH < 14.0) { float tL = dot(diffuseColor.rgb, vec3(0.2126, 0.7152, 0.0722)); diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.5, 0.43, 0.35) * pow(tL, 0.55), smoothstep(0.0, 0.05, diffuseColor.r - diffuseColor.g)); }
    diffuseColor.rgb = mix(diffuseColor.rgb, mix(vec3(dot(diffuseColor.rgb, vec3(0.2126, 0.7152, 0.0722))), diffuseColor.rgb, 0.55) * mix(0.12, 1.0, tU), tN);
    totalEmissiveRadiance += diffuseColor.rgb * bcTree * (tM * tN * (0.55 + 0.45 * sin(vFogWorld.x * 0.19 + 1.3) * sin(vFogWorld.z * 0.19)) * (0.4 + 0.6 * clamp(normal.z, 0.0, 1.0)) * mix(0.35, 1.0, lfAO));
    float tP = fract(sin(dot(floor(vTreeO * 4.0), vec2(12.9898, 78.233))) * 43758.5453); if (bcPalm > 0.0 && tP < 0.6) totalEmissiveRadiance += (diffuseColor.rgb * 0.5 + 0.06) * vec3(1.0, 0.7, 0.36) * bcPalm * tN * uSelfK * exp(-distance(vFogWorld.xz, vTreeO) / 0.85) / mix(0.12, 1.0, tU) * 0.5; }`;
  if (F1.R3EzTree && F1.R3EzTree.material) {
    const mk = F1.R3EzTree.material, done = new Set();
    F1.R3EzTree.material = (kind, std) => {
      const m = mk(kind, std); if (done.has(kind) || /^pre_/.test(kind)) return m; done.add(kind);
      const ex = m.userData.patchExtra;
      m.userData.patchExtra = sh => { ex(sh); sh.uniforms.bcTree = CU.bcTree; sh.uniforms.bcPalm = CU.bcPalm; sh.vertexShader = 'varying vec2 vTreeO;\n' + sh.vertexShader.replace('#include <fog_vertex>', '#include <fog_vertex>\n#ifdef USE_INSTANCING\n  vTreeO = (modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xz;\n#else\n  vTreeO = vec2(1e6);\n#endif'); sh.fragmentShader = 'uniform vec3 bcTree; uniform float bcPalm; varying vec2 vTreeO;\n' + (/uniform float uSelfK/.test(sh.fragmentShader) ? '' : 'uniform float uSelfK;\n') + sh.fragmentShader.replace('#include <emissivemap_fragment>', TREEF); };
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
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n  float sgL = max(step(vMapUv.y, 0.0625), step(0.75, vMapUv.x) * step(0.125, vMapUv.y) * step(vMapUv.y, 0.1875)); float sgS = step(0.4375, vMapUv.y) * step(vMapUv.y, 0.6875) + step(0.5, vMapUv.x) * step(0.1875, vMapUv.y) * step(vMapUv.y, 0.4375); totalEmissiveRadiance += diffuseColor.rgb * (1.0 - vSg) * mix(0.55 - 0.42 * sgL, 1.5 + 0.6 * sgS, sgN); diffuseColor.rgb *= mix(0.5, 0.62, vSg);');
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
  // the light every sign gives, averaged over its face (the root of the linear colour, two digits each: letters, screens, blades,
  // tall screens, sponsors, in the sheet's order). tools/bigcity_signs.py prints them
  const SGA = { boulevard: '7254225d5a5599332b56534e457a8369491b6b6862652647305e699896934682602a5b3d253c6c5e25446f6d68386e4e6845186e201a918e8957270eb68e85746e6ac1705a8769595b4752605e5b914f21b78f47957b70917742825c37737b6e91406079596aaf82694a7980a05e64998a83d77c3d2d5b53b9896a8044665a5c5b4a4c54504325c7424951958b522f40efe8e8594e7e617963',
    bay: '706d685a1f3d7f262056534e66635e6444186b68626526472f5c679896934682602a5b3d263e705e25446e6c67386e4e376974691c17918e89632f12424b5a716a68c1705a406e725b475262615f535258b78f477b797b7c596a8c9587a57c53536254795670af836c99aaa2a05e64988781d77c3d2c5953b9896a80446664686a4a4c54504325c7424951958b522f40efe8e8594e7e617963' };
  { let k = 0; for (const [n, c] of [['letter', 20], ['screen', 8], ['blade', 8], ['tall', 7], ['spons', 8]]) { const f = SG[n], k0 = k; SG[n] = i => Object.assign(f(i), { sa: k0 + i }); k += c; } }
  const signAvg = i => { const h = SGA[signCity], v = j => (parseInt(h.substr((i * 3 + j) * 2, 2), 16) / 255) ** 2; return [v(0), v(1), v(2)]; };

  // ---------- halos and warning lights: one additive draw each, at night only ----------
  const LOGV = '#include <common>\n#include <logdepthbuf_pars_vertex>\n', LOGF = '#include <common>\n#include <logdepthbuf_pars_fragment>\n', OFF = ' if (uSelfK > 0.45) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);\n#include <logdepthbuf_vertex>\n', OUT = '\n  #include <tonemapping_fragment>\n  #include <colorspace_fragment>\n}';
  const addMat = o => new THREE.ShaderMaterial(Object.assign({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false }, o));
  // What a lit sign puts on the wall and into the air round it: a soft card round each, a little in front of it, brightest at the
  // sign's edge and nothing at its own. It never gets thinner than a few pixels, so a street of far signs still glows.
  // list: { x, y, z, nx, nz, w, h, c: [r, g, b] }
  C.halos = (list, root, lite) => {
    const S3 = F1.R3S && F1.R3S.U; if (!S3 || !list.length || !root.add) return null;
    const g = new THREE.InstancedBufferGeometry(), n = list.length, a = new Float32Array(n * 3), b = new Float32Array(n * 4), c = new Float32Array(n * 3);
    list.forEach((q, i) => { a.set([q.x, q.y, q.z], i * 3); b.set([q.nx, q.nz, q.w / 2, q.h / 2], i * 4); c.set(q.c, i * 3); });
    g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3)); g.setIndex([0, 1, 2, 0, 2, 3]); g.setAttribute('iP', new THREE.InstancedBufferAttribute(a, 3)); g.setAttribute('iS', new THREE.InstancedBufferAttribute(b, 4)); g.setAttribute('iC', new THREE.InstancedBufferAttribute(c, 3)); g.instanceCount = n;
    const m = addMat({ uniforms: { uSelfK: S3.uSelfK, uK: { value: lite ? 0.05 : 0.11 } },
      vertexShader: LOGV + 'attribute vec3 iP, iC; attribute vec4 iS; varying vec2 vP; flat varying vec3 vS; varying vec3 vC; uniform float uSelfK;\nvoid main(){ float d = distance(iP, cameraPosition), m = max(0.8 + 0.5 * sqrt(iS.z * iS.w), d * 0.0045 / projectionMatrix[1][1]); vS = vec3(iS.zw, m); vP = position.xy * (iS.zw + m); vC = iC * (1.0 - smoothstep(900.0, 2600.0, d)); vec3 p = iP + vec3(iS.y, 0.0, -iS.x) * vP.x + vec3(iS.x * 0.12, vP.y, iS.y * 0.12); gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);' + OFF + '}',
      fragmentShader: LOGF + 'uniform float uSelfK, uK; varying vec2 vP; flat varying vec3 vS; varying vec3 vC;\nvoid main(){\n#include <logdepthbuf_fragment>\n  float d = 1.0 - length(max(abs(vP) - vS.xy, 0.0)) / vS.z; if (d <= 0.0) discard;\n  gl_FragColor = vec4(vC * (uK * d * d * (0.35 + 0.65 * d) * uSelfK * ' + NK + '), 1.0);' + OUT });
    const o = new THREE.Mesh(g, m); o.name = 'bigHalos'; o.renderOrder = 3; o.frustumCulled = false; o.matrixAutoUpdate = false; o.userData.noSplit = true; o.userData.noProxy = true; root.add(o); return o;
  };
  // the red lights that warn aircraft, on the corners of whatever stands high: small, steady or breathing slowly
  C.beacons = (P, root) => {
    const S3 = F1.R3S && F1.R3S.U; if (!S3 || !P.length || !root.add) return null; const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
    const m = addMat({ uniforms: { uSelfK: S3.uSelfK, uT: S3.uWindT },
      vertexShader: LOGV + 'varying float vK; uniform float uSelfK, uT;\nvoid main(){ vec4 mv = viewMatrix * vec4(position, 1.0); float d = max(1.0, -mv.z), s = 560.0 * projectionMatrix[1][1] / d, h = fract(position.x * 0.137 + position.z * 0.071); gl_PointSize = clamp(s, 2.6, 7.0); vK = (h < 0.5 ? 1.0 : 0.25 + 0.75 * smoothstep(-0.2, 0.6, sin(uT * 2.1 + h * 40.0))) * (0.45 + 0.55 * min(1.0, s / 2.6)) * (1.0 - smoothstep(3500.0, 7000.0, d)); gl_Position = projectionMatrix * mv;' + OFF + '}',
      fragmentShader: LOGF + 'uniform float uSelfK; varying float vK;\nvoid main(){\n#include <logdepthbuf_fragment>\n  vec2 q = gl_PointCoord * 2.0 - 1.0; float d = dot(q, q); if (d > 1.0) discard; gl_FragColor = vec4(vec3(1.0, 0.07, 0.035) * ((1.0 - d) * 1.6 * vK * uSelfK * ' + NK + '), 1.0);' + OUT });
    const o = new THREE.Points(g, m); o.name = 'bigBeacons'; o.frustumCulled = false; o.matrixAutoUpdate = false; o.renderOrder = 4; root.add(o); return o;
  };
  // ---------- the drum of screens (a landmark) ----------
  // aLed: round it (its angle times 40, every wave a whole number of times round, so the picture closes) and metres up it. A slow drifting picture of its own, no two moments alike; close by the tiles of the wall show
  const LED = `varying vec2 vLed; uniform float uLedT;
vec3 ledPic(vec2 p, float t) {
  float a = sin(p.x * 0.05 + 1.7 * sin(p.y * 0.07 + t * 0.21) + t * 0.12), b = sin(p.y * 0.13 - t * 0.24 + 1.8 * sin(p.x * 0.025 - t * 0.09)), h = 0.5 + 0.5 * sin(t * 0.045);
  vec3 c = mix(mix(vec3(0.02, 0.05, 0.42), vec3(0.16, 0.02, 0.4), h), mix(vec3(0.72, 0.03, 0.3), vec3(0.8, 0.2, 0.02), h), smoothstep(-0.5, 1.0, a));
  c = mix(c, vec3(0.03, 0.4, 0.62), 0.8 * smoothstep(0.3, 1.0, b)); float d = sin(p.x * 0.2 + p.y * 0.34 + 3.0 * a + t * 0.3) * sin(p.y * 0.42 - p.x * 0.1 + 2.0 * b);
  return c * (0.45 + 0.55 * smoothstep(-0.7, 0.6, d)) + vec3(0.9, 0.5, 0.2) * 0.4 * smoothstep(0.6, 1.0, d) * smoothstep(0.0, 1.0, a);
}
`;
  C.ledMat = lite => {
    const k = lite ? 'dl' : 'df'; if (mats[k]) return mats[k]; const S3 = F1.R3S && F1.R3S.U, m = lite ? new THREE.MeshLambertMaterial({ color: '#0a0b0d' }) : new THREE.MeshStandardMaterial({ color: '#0a0b0d', roughness: 0.4, metalness: 0 });
    m.userData.patchKey = 'bcled' + k; m.userData.patchExtra = sh => {
      sh.uniforms.uLedT = S3 ? S3.uWindT : { value: 0 }; sh.vertexShader = 'attribute vec2 aLed; varying vec2 vLed;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n  vLed = aLed;');
      sh.fragmentShader = LED + sh.fragmentShader.replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n  { vec2 g = abs(fract(vLed / 1.60081) - 0.5), w = fwidth(vLed / 1.6); float ln = 1.0 - 0.22 * max(smoothstep(0.47 - w.x, 0.5, g.x), smoothstep(0.47 - w.y, 0.5, g.y)) * smoothstep(0.35, 0.05, max(w.x, w.y)); totalEmissiveRadiance += ledPic(vLed, uLedT) * ln * mix(0.5, 0.95, ' + NK + '); }');
    };
    return (mats[k] = m);
  };
  // ---------- quads into chunks ----------
  const MAXQ = 16000;
  // positions, texture places and six words of four bytes a corner, each in an array of its own, as the card wants them
  function Buf() { this.q = 0; this.cap = 512; this.p = new Float32Array(this.cap * 12); this.t = new Float32Array(this.cap * 8); this.d = [0, 1, 2, 3, 4, 5].map(() => new Uint32Array(this.cap * 4)); }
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
      g.setAttribute('cT', new THREE.BufferAttribute(D[1], 4, true)); g.setAttribute('cA', new THREE.BufferAttribute(D[2], 4)); g.setAttribute('cB', new THREE.BufferAttribute(D[3], 4)); g.setAttribute('cC', new THREE.BufferAttribute(D[4], 4, true)); g.setAttribute('cD', new THREE.BufferAttribute(D[5], 4));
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
  // light (linear): what a house shows its colour in (its crown, an end wall, lines along its edges; on the boulevard 6 to 9 are
  // the cool ones)
  const WASH = { boulevard: [[1, 0.5, 0.14], [1, 0.66, 0.3], [1, 0.11, 0.07], [1, 0.86, 0.66], [0.1, 0.62, 0.36], [1, 0.8, 0.52], [1, 0.15, 0.5], [0.42, 0.2, 1], [0.12, 0.34, 1], [0.16, 0.72, 1]], bay: [[0.85, 0.95, 1], [0.18, 0.55, 1], [0.12, 0.8, 0.85], [0.45, 0.32, 1], [1, 0.88, 0.7]] };
  // A house is lit in one colour: [its share of the town, its walls' light, its crown and edges]. Gold never stands beside gold (see
  // lightOf); the last kind burns no lamps at all. PALE: what lights a podium's stone
  const LIGHT = { boulevard: [[0.33, [1, 0.6, 0.2], [1, 0.7, 0.34]], [0.22, [0.82, 0.93, 1], [0.86, 0.95, 1]], [0.23, [0.07, 0.29, 1], [0.05, 0.5, 1]], [0.07, [1, 0.07, 0.42], [1, 0.08, 0.42]], [0.06, [0.34, 0.11, 1], [0.34, 0.12, 1]], [0.09]],
    bay: [[0.14, [1, 0.8, 0.46]], [0.42, [1, 0.91, 0.74]], [0.34, [0.84, 0.94, 1]], [0.1]] };
  const PALE = { boulevard: [[1, 0.94, 0.85], [1, 0.9, 0.77], [0.94, 0.97, 1]], bay: [[1, 0.91, 0.75], [0.78, 0.92, 1], [0.86, 0.96, 1], [1, 0.95, 0.86]] };
  // what lies on a roof: white sheet, gravel, sand, bitumen, painted sheet
  const ROOF = { boulevard: [[0.62, 0.6, 0.56], [0.46, 0.4, 0.31], [0.35, 0.33, 0.29], [0.56, 0.48, 0.37], [0.2, 0.19, 0.18], [0.68, 0.67, 0.64], [0.42, 0.35, 0.27]], bay: [[0.52, 0.53, 0.52], [0.33, 0.34, 0.34], [0.22, 0.23, 0.24], [0.36, 0.41, 0.37], [0.62, 0.62, 0.6], [0.42, 0.4, 0.37]] };
  const CONC = [0.42, 0.41, 0.385], WHITE = [0.64, 0.635, 0.61], DARK = [0.09, 0.095, 0.1], STEEL = [0.33, 0.34, 0.35], BRONZE = [0.38, 0.27, 0.16], GREEN = [0.36, 0.26, 0.4]; // (the leaf picture is a sunlit green: a wall of plants is dark and dull)
  // a front's build: its layers, one bay's width, a floor's height, the rooms behind it
  const SK = { G0: [L.G0, 3, 3.9, 0], G1: [L.G1, 3, 3.9, 0], G2: [L.G2, 3.6, 3.6, 0], G3: [L.G3, 3, 3.6, 0], P: [L.P, 3.6, 3.3, 4], HP: [L.P, 3.6, 3.1, 1], PO: [L.P, 3.6, 3.5, 0], H: [L.H, 4, 3, 1], HG: [L.G1, 3, 3.1, 1], F: [L.F, 3.4, 3, 4], C: [L.C, 5, 3, 3], site: [L.site, 5, 3.6, 5] };
  
  // ---------- the build ----------
  C.buildG = function* (o) {
    const t0 = performance.now(), gfx = o.gfx || {}, lv = level(gfx), lite = lv === 'l', list = o.list || [], city = o.kind === 'bay' ? 'bay' : 'boulevard', dry = city === 'boulevard';
    if (!list.length) return null;
    treeRoot = o.root; treeOn.set(...TREE[city]); CU.bcPalm.value = dry ? 1 : 0; signsOf(city); streetOf(city); C.load(gfx); CU.bcGlow.value.set(...(dry ? [0.27, 0.215, 0.15] : [0.28, 0.27, 0.23])); CU.bcTown.value.set(...(dry ? [0.046, 0.042, 0.038] : [0.043, 0.042, 0.041])); CU.bcTail.value = dry ? 0.05 : 0.012;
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
    // corners p from the lower left going round as seen from in front; a0, a1 the sky at foot and head; w the lamps that light it
    // (see below), fh a floor's height where it is a front of bays
    const quad = (p, n, u0, v0, u1, v1, col, a0, a1, A, B, w, fh) => {
      const b = cur; if (b.q >= b.cap) grow(b); const q = b.q++, P = b.p, T = b.t, [d0, d1, d2, d3, d4, d5] = b.d, i = q * 4, f = q * 12, t = q * 8; stats.q++;
      for (let k = 0; k < 4; k++) { const e = p[k], o = f + k * 3; P[o] = e[0]; P[o + 1] = e[1]; P[o + 2] = e[2]; }
      T[t] = T[t + 6] = u0; T[t + 2] = T[t + 4] = u1; T[t + 1] = T[t + 3] = v0; T[t + 5] = T[t + 7] = v1;
      const rgb = w4(sq(col[0]), sq(col[1]), sq(col[2]), 0), x0 = w ? w4(sq(w.c[0]), sq(w.c[1]), sq(w.c[2]), by(w.k * 255)) : 0, x1 = w ? w4(by(w.y0 || 0), by(w.H ? w.H : w.p ? fh ? Math.max(1, Math.round(w.p / fh)) : w.p * 4 : 0), by((w.L || 8) * 2), w.m || 0) : 0;
      d0[i] = d0[i + 1] = d0[i + 2] = d0[i + 3] = w4(nrm(n[0]), nrm(n[1]), nrm(n[2]), 0); d1[i] = d1[i + 1] = rgb | by(a0 * 255) << 24; d1[i + 2] = d1[i + 3] = rgb | by(a1 * 255) << 24;
      d2[i] = d2[i + 1] = d2[i + 2] = d2[i + 3] = w4(by(A[0]), by(A[1]), by(A[2]), by(A[3])); d3[i] = d3[i + 1] = d3[i + 2] = d3[i + 3] = w4(by(B[0]), by(B[1]), by(B[2]), by(B[3])); d4[i] = d4[i + 1] = d4[i + 2] = d4[i + 3] = x0; d5[i] = d5[i + 1] = d5[i + 2] = d5[i + 3] = x1;
    };
    const FL = [60, 120, 0, 0], ao = y => { const t = clamp(y / Math.max(12, sky.h), 0, 1); return sky.a + (1 - sky.a) * t * (2 - t) * 0.95; };
    // The lamps on a front, w: { c colour (linear), k strength, y0 where they stand, L how many metres their light reaches, p metres
    // from ledge to ledge (0: only the foot), m: 1 shining down, 2 an even wash, 4 on the piers, 8 lines of light at the floors,
    // 16 more: at the foot and at the head, H the wall's height }
    // an edge from P to Q (local x, z; the building on the left of the way, seen from in front Q is to the right)
    const edge = (P, Q) => { const dx = Q[0] - P[0], dz = Q[1] - P[1], len = Math.hypot(dx, dz) || 1e-6, t = [dx / len, dz / len], n = [-t[1], t[0]]; return { P, Q, len, t, n, nw: Nw(n[0], 0, n[1]) }; };
    const at = (e, u, y, out) => Wd(e.P[0] + e.t[0] * u + e.n[0] * out, y, e.P[1] + e.t[1] * u + e.n[1] * out);
    const rectOn = (e, u0, u1, y0, y1, out, uv, col, A, B, w, fh) => quad([at(e, u0, y0, out), at(e, u1, y0, out), at(e, u1, y1, out), at(e, u0, y1, out)], e.nw, uv[0], uv[1], uv[2], uv[3], col, ao(y0), ao(y1), A, B, w, fh);
    // a wall of cells: g its layers, bw by fh one bay by one floor; q: { room, tint, share, dep, seed, col, wash, kind, bal, n }
    const cells = (e, u0, u1, y0, y1, out, g, bw, fh, q = {}) => {
      if (u1 - u0 < 0.3 || y1 - y0 < 0.3) return; const nb = q.n || Math.max(1, Math.round((u1 - u0) / bw)), nf = q.nf || Math.max(1, Math.round((y1 - y0) / fh)), k0 = Math.floor(r() * 40);
      const f1 = (y1 - y0) / nf, W = (u1 - u0) / nb, fr = q.kind === 1 ? -SLAB / f1 : 0, wy = q.wash === undefined ? wash : q.wash;
      rectOn(e, u0, u1, y0 + fr * f1, y1 + fr * f1, out, [k0, fr, k0 + nb, nf + fr], q.col || CONC, [g[0], g[1], q.seed != null ? q.seed : seed, (q.kind || 0) + 8 * (q.bal || 0)], [W / 0.05, f1 / 0.025, (q.dep || 0) / 0.02, (q.room || 0) + 8 * (q.tint || 0) + 64 * (q.share == null ? 1 : q.share)], wy, f1);
    };
    const plain = (e, u0, u1, y0, y1, out, lay, sc, col, w = null) => {
      if (u1 - u0 <= 0.02 || y1 - y0 <= 0.02) return; rectOn(e, u0, u1, y0, y1, out, [u0 / sc, y0 / sc, u1 / sc, y1 / sc], col, [lay, 1, seed, 2], FL, w);
    };
    const level2 = (e, u0, u1, y, o0, o1, up, lay, sc, col, a) => { const p = up ? [at(e, u0, y, o1), at(e, u1, y, o1), at(e, u1, y, o0), at(e, u0, y, o0)] : [at(e, u0, y, o0), at(e, u1, y, o0), at(e, u1, y, o1), at(e, u0, y, o1)]; quad(p, [0, up ? 1 : -1, 0], u0 / sc, o0 / sc, u1 / sc, o1 / sc, col, a, a, [lay, 1, seed, 2], FL); };
    const cheek = (e, u, y0, y1, o0, o1, s, lay, sc, col, w = null) => { const p = s > 0 ? [at(e, u, y0, o1), at(e, u, y0, o0), at(e, u, y1, o0), at(e, u, y1, o1)] : [at(e, u, y0, o0), at(e, u, y0, o1), at(e, u, y1, o1), at(e, u, y1, o0)]; quad(p, Nw(e.t[0] * s, 0, e.t[1] * s), 0, y0 / sc, Math.abs(o1 - o0) / sc, y1 / sc, col, ao(y0), ao(y1), [lay, 1, seed, 2], FL, w); };
    // a bar standing out from an edge: front, underside, top, ends
    const bar = (e, u0, u1, y0, y1, out, col, lay = L.T0, w = null, o0 = 0) => { plain(e, u0, u1, y0, y1, out, lay, 3, col, w); if (lod > 1) return; level2(e, u0, u1, y0, o0, out, false, lay, 3, col, ao(y0) * 0.5); if (y1 < 40 && lod < 1) level2(e, u0, u1, y1, o0, out, true, lay, 3, col, ao(y1)); cheek(e, u1, y0, y1, o0, out, 1, lay, 3, col, w); cheek(e, u0, y0, y1, o0, out, -1, lay, 3, col, w); };
    const glow = (e, u0, u1, y0, y1, out, c, up) => { if (u1 > u0) quad([at(e, u0, y0, out), at(e, u1, y0, out), at(e, u1, y1, out), at(e, u0, y1, out)], e.nw, 0, 0, 1, 1, c, 1, 1, [L.T0, 1, 0, 4], up ? [60, 120, 1, 0] : [60, 120, 2, 0]); };
    const tubeUp = (e, u, y0, y1, c) => { for (const s of [1, -1]) { const p = s > 0 ? [at(e, u, y0, 0.45), at(e, u, y0, 0.05), at(e, u, y1, 0.05), at(e, u, y1, 0.45)] : [at(e, u, y0, 0.05), at(e, u, y0, 0.45), at(e, u, y1, 0.45), at(e, u, y1, 0.05)]; quad(p, Nw(e.t[0] * s, 0, e.t[1] * s), 0, 0, 1, 1, c, 1, 1, [L.T0, 1, 0, 4], FL); } glow(e, u - 0.16, u + 0.16, y0, y1, 0.45, c, 1); };
    const flat = (a, b, c, d, y, lay = L.roof, col = WHITE) => { if (b - a > 0.2 && d - c > 0.2) quad([Wd(a, y, d), Wd(b, y, d), Wd(b, y, c), Wd(a, y, c)], [0, 1, 0], a / 6, c / 6, b / 6, d / 6, col, ao(y), ao(y), [lay, 1, seed, 2], FL); };
    const rectP = (a, b, c, d) => [[a, d], [b, d], [b, c], [a, c]]; // (front, right, back, left)
    const box = (a, b, c, d, y0, y1, lay, col, top = lay) => { const p = rectP(a, b, c, d); for (let i = 0; i < 4; i++) { const e = edge(p[i], p[(i + 1) % 4]); plain(e, 0, e.len, y0, y1, 0, lay, 3, col); } flat(a, b, c, d, y1, top, col); };
    const hull = (p, y0, y1, ph = p) => { const S = lite ? 800 : 400, k = Math.floor(it.x / S) + ',' + Math.floor(it.z / S); let h = hulls.get(k); if (!h) hulls.set(k, h = { p: [], i: [] }); const n = p.length, b = h.p.length / 3; for (const y of [y0, y1]) { const p1 = y === y1 ? ph : p; let mx = 0, mz = 0; for (const q of p1) { mx += q[0] / n; mz += q[1] / n; } for (const q of p1) { const d = Math.hypot(q[0] - mx, q[1] - mz) || 1, s = Math.max(0, 1 - 0.35 / d); h.p.push(...Wd(mx + (q[0] - mx) * s, y, mz + (q[1] - mz) * s)); } } for (let i = 0; i < n; i++) { const j = (i + 1) % n; h.i.push(b + i, b + j, b + n + j, b + i, b + n + j, b + n + i); } return [h, b, n]; };
    // ---- signs ----
    const sign = (p, n, rc, dull = 0) => { let s = sg; const k = s.p.length / 3; for (let i = 0; i < 4; i++) { s.p.push(p[i][0], p[i][1], p[i][2]); s.n.push(n[0], n[1], n[2]); s.s.push(dull); } s.u.push(rc[0], rc[1], rc[2], rc[1], rc[2], rc[3], rc[0], rc[3]); s.i.push(k, k + 1, k + 2, k, k + 2, k + 3); stats.s++;
      if (dull || rc.sa == null) return; const w = Math.hypot(p[1][0] - p[0][0], p[1][2] - p[0][2]), h = p[3][1] - p[0][1]; if (w * h < 4) return; const c = signAvg(rc.sa).map(v => v * (rc.sa > 19 && rc.sa < 28 || rc.sa > 35 && rc.sa < 43 ? 2.1 : 1.5)), q = [0, 1, 2].map(j => (p[0][j] + p[2][j]) / 2);
      if (w * h > (lite ? 20 : 4)) halo.push({ x: q[0], y: q[1], z: q[2], nx: n[0], nz: n[2], w, h, c }); shine(q, n, w, h, c, 0); };
    const board = (e, u, y, w, h, out, rc, dull = 0) => { if (!dull && w > 2.4 && y < 26) (e.sp || (e.sp = [])).push(u - w / 2 - 1, u + w / 2 + 1); sign([at(e, u - w / 2, y, out), at(e, u + w / 2, y, out), at(e, u + w / 2, y + h, out), at(e, u - w / 2, y + h, out)], e.nw, rc, dull); };
    // letters on a front, clear of its fins; on a dressed wall on a panel of their own
    const words = (e, u, y, w, rc, panel) => { if (panel) { plain(e, u - w / 2 - 0.5, u + w / 2 + 0.5, y - 0.3, y + w / 4 + 0.3, 0.6, L.B1[0], 3, DARK); if (lod < 2) { cheek(e, u + w / 2 + 0.5, y - 0.3, y + w / 4 + 0.3, 0, 0.6, 1, L.B1[0], 3, DARK); cheek(e, u - w / 2 - 0.5, y - 0.3, y + w / 4 + 0.3, 0, 0.6, -1, L.B1[0], 3, DARK); } } board(e, u, y, w, w / 4, 0.66, rc); };
    // a screen in its frame on a front
    const screen = (e, u, y, w, h, rc, out = 0.7) => { board(e, u, y, w, h, out + 0.05, rc); const f = 0.35; plain(e, u - w / 2 - f, u + w / 2 + f, y - f, y + h + f, out, L.B1[0], 3, DARK); if (lod < 2) { cheek(e, u + w / 2 + f, y - f, y + h + f, 0, out, 1, L.B1[0], 3, DARK); cheek(e, u - w / 2 - f, y - f, y + h + f, 0, out, -1, L.B1[0], 3, DARK); level2(e, u - w / 2 - f, u + w / 2 + f, y - f, 0, out, false, L.B1[0], 3, DARK, 0.5); } };
    let letN = 0; const letter = () => SG.letter(cnt('L', 20)), cn = {}, cnt = (k, n) => { const A = cn[k] || (cn[k] = Array.from({ length: n }, () => [])); let bv = 0, bm = -1; const v0 = (letN++ * 5) % n; for (let i = 0; i < n; i++) { const v = (v0 + i) % n, l = A[v]; let m = 1e9; for (let j = l.length - 2; j >= 0; j -= 2) { const q = (l[j] - it.x) ** 2 + (l[j + 1] - it.z) ** 2; if (q < m) m = q; } if (m > bm) { bm = m; bv = v; } if (m > 250000) break; } A[bv].push(it.x, it.z); return bv; };
    // a blade standing out from an edge, read from along the street, both faces
    const blade = (e, u, y, w, h, rc) => { (e.sp || (e.sp = [])).push(u - 4, u + 4); for (const s of [1, -1]) { const p = s > 0 ? [at(e, u + 0.2, y, w + 0.4), at(e, u + 0.2, y, 0.4), at(e, u + 0.2, y + h, 0.4), at(e, u + 0.2, y + h, w + 0.4)] : [at(e, u - 0.2, y, 0.4), at(e, u - 0.2, y, w + 0.4), at(e, u - 0.2, y + h, w + 0.4), at(e, u - 0.2, y + h, 0.4)]; sign(p, Nw(e.t[0] * s, 0, e.t[1] * s), rc); } plain(e, u - 0.2, u + 0.2, y, y + h, w + 0.4, L.B1[0], 3, DARK); };
    // planting along an edge of a terrace: a hedge of uneven lumps, cut-out shrubs over it close by
    const hedge = (e, u0, u1, y, out, hh) => { for (let u = u0; u < u1 - 0.8;) { const l = Math.min(u1 - u, 1.2 + r() * 4), h = hh * (0.55 + r() * 0.7); if (r() < 0.75) { plain(e, u, u + l, y, y + h, out, L.leaf, 1.6, GREEN); if (lod < 2) { level2(e, u, u + l, y + h, out - 1, out, true, L.leaf, 1.6, GREEN, 1); cheek(e, u, y, y + h, out - 1, out, -1, L.leaf, 1.6, GREEN); cheek(e, u + l, y, y + h, out - 1, out, 1, L.leaf, 1.6, GREEN); } if (lod < 1 || lod < 2 && r() < 0.4) board(e, u + l / 2, y + h * 0.5, 2.2 + r() * 1.6, 2 + r() * 1.6, out + 0.1, SG.leaf(r() < 0.5 ? 0 : 1), 1); } u += l + r() * 1.5; } };

    // what gives light: every lit sign for its halo, and for the ground's light map (js/r3-cityfloor.js) all that shines into a street
    const halo = [], lights = [], beac = [], shine = (p, n, w, h, c, k) => { if (it.near < 260 && p[1] - (it.base || 0) < 45) lights.push({ x: p[0], y: p[1], z: p[2], nx: n[0], nz: n[2], w, h, r: c[0], g: c[1], b: c[2], k }); };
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
      const kw = k.wash === undefined ? wash : k.wash, fw = kw && !(kw.m & 8) ? Object.assign({}, kw, { m: (kw.m || 0) & 1 | 2 }) : null;
      if (kw && !(kw.m & 9) && e.len > 6 && (kw.y0 || 0) >= y0 - 1.5) { const h = Math.min(kw.L * 1.5, y1 - y0), c = k.col || CONC; shine(at(e, e.len / 2, y0 + h / 2, 0.3), e.nw, e.len, h, kw.c.map((v, j) => v * kw.k * c[j] * (k.blank ? 0.8 : 0.4)), 2); }
      const [g, bw, fh, room] = SK[k.s] || SK.G0, y = y0;
      if (k.blank) { plain(e, 0, e.len, y, y1, 0, k.blank[0], 3.6, k.col, k.wash === undefined ? wash : k.wash); if (y1 - y > 34 && e.len > 11 && r() < (dry ? 0.55 : 0.15)) { const bw = Math.min(e.len * 0.7, (y1 - y) * 0.4, 22), by0 = y + (y1 - y) * (0.18 + 0.2 * r()); board(e, e.len / 2, by0, bw, bw * 2, 0.3, SG.tall(cnt('T', 7))); plain(e, e.len / 2 - bw / 2 - 0.3, e.len / 2 + bw / 2 + 0.3, by0 - 0.3, by0 + bw * 2 + 0.3, 0.2, L.B1[0], 3, DARK); } return; }
      if (k.bal != null) { // deep balconies the whole length between end walls
        const R = 1.5, q = { col: k.col, room, tint: k.tint, share: k.share, dep: R, kind: 1, bal: k.bal, wash: k.wash }; cells(e, 0.3, e.len - 0.3, y, y1, 0, L.K, 4, 3, q); for (const [a, b] of [[0, 0.3], [e.len - 0.3, e.len]]) plain(e, a, b, y, y1, 0.05, L.T0, 3, k.col); return;
      }
      cells(e, 0, e.len, y, y1, 0, g, k.bw || bw, fh, { col: k.col, room: k.room != null ? k.room : room, tint: k.tint, share: k.share, dep: k.dep, wash: k.wash });
      if (lod < 2 && k.fin && e.len > 6) { const st = k.fin, n = Math.max(1, Math.round(e.len / st)), top = lod < 1 ? y1 : y1; for (let i = 0; i <= n; i++) { const u = clamp(i * e.len / n, 0.15, e.len - 0.15); plain(e, u - 0.13, u + 0.13, y, top, 0.5, L.T0, 3, k.fc || k.col, fw); cheek(e, u + 0.13, y, top, 0, 0.5, 1, L.T0, 3, k.fc || k.col, fw); cheek(e, u - 0.13, y, top, 0, 0.5, -1, L.T0, 3, k.fc || k.col, fw); } }
      if (lod < 1 && k.ledge) { const nf = Math.max(1, Math.round((y1 - y) / fh)), f1 = (y1 - y) / nf; for (let i = 1; i < nf && y + i * f1 < 60; i++) { const h = y + i * f1; plain(e, 0, e.len, h - 0.12, h + 0.1, 0.45, L.T0, 3, k.fc || k.col, fw); level2(e, 0, e.len, h - 0.12, 0, 0.45, false, L.T0, 3, k.fc || k.col, ao(h) * 0.5); } }
    };
    const prism = (p, y0, y1, q) => {
      const n = p.length, col = q.col || CONC; for (let i = 0; i < n; i++) { const e = edge(p[i], p[(i + 1) % n]), k = typeof q.skin === 'function' ? q.skin(i, e) : q.skin; if (!k) continue; face(e, y0, y1, k); const ph = q.par == null ? 1.1 : q.par; if (ph) { plain(e, -0.1, e.len + 0.1, y1 - 0.35, y1 + ph, 0.12, q.parL || L.T0, 3, q.pc || k.pc || col, k.wash); if (lod < 1) level2(e, -0.1, e.len + 0.1, y1 + ph, -0.25, 0.12, true, L.T0, 3, q.pc || col, 1); } }
      if (q.roof !== null) { const N2 = [0, 1, 0], t = (a, b, c, d) => quad([Wd(a[0], y1, a[1]), Wd(b[0], y1, b[1]), Wd(c[0], y1, c[1]), Wd(d[0], y1, d[1])], N2, a[0] / 6, a[1] / 6, c[0] / 6, c[1] / 6, roofC, 0.95, 0.95, [L.roof, 1, seed, 2], FL); if (q.roof === 'strip') for (let i = 0; i + 1 < n / 2; i++) t(p[i], p[i + 1], p[n - 2 - i], p[n - 1 - i]); else for (let i = 1; i + 1 < n; i += 2) t(p[0], p[i], p[i + 1], p[Math.min(i + 2, n - 1)]); }
      const [h, b, m] = hull(p, y0 - (y0 < 1 ? 3 : 0), y1 - 0.2); if (q.roof === 'strip') for (let i = 0; i + 1 < m / 2; i++) h.i.push(b + m + i, b + m + i + 1, b + m + m - 2 - i, b + m + i, b + m + m - 2 - i, b + m + m - 1 - i); else for (let i = 1; i + 1 < m; i++) h.i.push(b + m, b + m + i, b + m + i + 1);
    };
    // A front that does not stand upright: p0 its plan at y0, p1 the same corners at y1 (a lean, a taper, a slope). The bays keep
    // their number on the way up and the floors stay level. o: { W the sides' widths the bays are counted by, k0, v the first floor }
    const skew = (p0, p1, y0, y1, skin, o = {}) => {
      const n = p0.length; for (let i = 0; i < n; i++) {
        const j = (i + 1) % n, a = p0[i], b = p0[j], c = p1[j], d = p1[i], k = typeof skin === 'function' ? skin(i, edge(a, b)) : skin; if (!k) continue;
        const l0 = Math.hypot(b[0] - a[0], b[1] - a[1]), l1 = Math.hypot(c[0] - d[0], c[1] - d[1]); if (Math.max(l0, l1) < 0.3) continue;
        const tx = b[0] - a[0] + c[0] - d[0], tz = b[1] - a[1] + c[1] - d[1], l = Math.hypot(tx, tz) || 1, hx = -tz / l, hz = tx / l, up = y1 - y0, s = ((d[0] + c[0] - a[0] - b[0]) * hx + (d[1] + c[1] - a[1] - b[1]) * hz) / 2, m = Math.hypot(up, s) || 1;
        const q = [Wd(a[0], y0, a[1]), Wd(b[0], y0, b[1]), Wd(c[0], y1, c[1]), Wd(d[0], y1, d[1])], N = Nw(hx * up / m, -s / m, hz * up / m), w = k.wash === undefined ? wash : k.wash, col = k.col || CONC;
        if (k.blank) { quad(q, N, 0, y0 / 3.6, (l0 + l1) / 7.2, y1 / 3.6, col, ao(y0), ao(y1), [k.blank[0], 1, seed, 2], FL, w); continue; }
        const [g, bw, fh, room] = SK[k.s] || SK.G0, nb = Math.max(1, Math.round((o.W ? o.W[i] : Math.max(l0, l1)) / bw)), nf = Math.max(1, Math.round(up / fh)), k0 = o.k0 || 0, v = o.v || 0;
        quad(q, N, k0, v, k0 + nb, v + nf, col, ao(y0), ao(y1), [g[0], g[1], seed, 0], [(l0 + l1) / 2 / nb / 0.05, up / nf / 0.025, (k.dep || 0) / 0.02, (k.room != null ? k.room : room) + 8 * (k.tint || 0) + 64 * (k.share == null ? 1 : k.share)], w, up / nf);
      }
    };
    // a tower of such parts: ps its plans, ys their heights; k.edge: a line of light up its corners
    const loft = (ps, ys, k, skin, par = 1.2) => {
      const n = ps[0].length, side = (p, i) => Math.hypot(p[(i + 1) % n][0] - p[i][0], p[(i + 1) % n][1] - p[i][1]), W = ps[0].map((_, i) => Math.max(...ps.map(p => side(p, i)))), k0 = Math.floor(r() * 40), fh = (SK[k.s] || SK.G0)[2]; let v = 0; const e1 = ps.length - 1;
      for (let j = 0; j < e1; j++) {
        skew(ps[j], ps[j + 1], ys[j], ys[j + 1], skin || k, { W, k0, v }); v += Math.max(1, Math.round((ys[j + 1] - ys[j]) / fh)); hull(ps[j], ys[j], ys[j + 1] - (j === e1 - 1 ? 0.2 : 0), ps[j + 1]);
        if (k.edge) for (let i = 0; i < n; i++) for (const s of [0, 1]) { const e = edge(ps[j][(i + n - s) % n], ps[j][(i + 1 + n - s) % n]), f = edge(ps[j + 1][(i + n - s) % n], ps[j + 1][(i + 1 + n - s) % n]); if (Math.min(e.len, f.len) < 4) continue; const u = s ? e.len - 0.35 : 0, u1 = s ? f.len - 0.35 : 0; quad([at(e, u, ys[j], 0.1), at(e, u + 0.35, ys[j], 0.1), at(f, u1 + 0.35, ys[j + 1], 0.1), at(f, u1, ys[j + 1], 0.1)], e.nw, 0, 0, 1, 1, k.edge, 1, 1, [L.T0, 1, 0, 4], [60, 120, 1, 0]); }
      }
      capOf(ps[e1], ys[e1], k, par);
    };
    const capOf = (p, y, k, par) => { const n = p.length; if (par) for (let i = 0; i < n; i++) { const e = edge(p[i], p[(i + 1) % n]); plain(e, -0.1, e.len + 0.1, y - 0.35, y + par, 0.12, L.T0, 3, k.pc || k.col, k.wash); } for (let i = 1; i + 1 < n; i += 2) { const t = [p[0], p[i], p[i + 1], p[Math.min(i + 2, n - 1)]]; quad(t.map(q => Wd(q[0], y, q[1])), [0, 1, 0], t[0][0] / 6, t[0][1] / 6, t[2][0] / 6, t[2][1] / 6, roofC, 0.95, 0.95, [L.roof, 1, seed, 2], FL); } };
    const under = (a, b, c, d, y, lay = L.soffit) => quad([Wd(a, y, c), Wd(b, y, c), Wd(b, y, d), Wd(a, y, d)], [0, -1, 0], a / 3, c / 3, b / 3, d / 3, WHITE, 0.6, 0.6, [lay, 1, seed, 2], FL);
    // a face through any four points (x, y, z), turned to look the way h points; ab: { A, B } the cells' words, or a plain layer
    const facet = (p, h, u, col, lay, w = null, AB = null) => {
      const a = p[0], b = p[1], d = p[3], e = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], f = [d[0] - a[0], d[1] - a[1], d[2] - a[2]]; let N = [e[1] * f[2] - e[2] * f[1], e[2] * f[0] - e[0] * f[2], e[0] * f[1] - e[1] * f[0]]; const l = Math.hypot(...N) || 1; N = N.map(v => v / l);
      if (N[0] * h[0] + N[1] * h[1] + N[2] * h[2] < 0) { p = [p[1], p[0], p[3], p[2]]; N = N.map(v => -v); u = [u[2], u[1], u[0], u[3]]; }
      quad(p.map(q => Wd(...q)), Nw(...N), u[0], u[1], u[2], u[3], col, ao(p[0][1]), ao(p[2][1]), AB ? AB[0] : [lay, 1, seed, 2], AB ? AB[1] : FL, w);
    };
    // a square bar from one point to another
    const strut = (a, b, w, col, lamp) => {
      const d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], l = Math.hypot(...d) || 1, h = Math.hypot(d[0], d[2]), s = h > 0.05 * l ? [-d[2] / h, 0, d[0] / h] : [1, 0, 0], t = [(d[1] * s[2] - d[2] * s[1]) / l, (d[2] * s[0] - d[0] * s[2]) / l, (d[0] * s[1] - d[1] * s[0]) / l], c = (p, i, j) => [p[0] + (s[0] * i + t[0] * j) * w / 2, p[1] + (s[1] * i + t[1] * j) * w / 2, p[2] + (s[2] * i + t[2] * j) * w / 2];
      for (const [i, j, m, n, hx] of [[-1, 1, 1, 1, t], [1, -1, -1, -1, t.map(v => -v)], [1, 1, 1, -1, s], [-1, -1, -1, 1, s.map(v => -v)]]) facet([c(a, i, j), c(a, m, n), c(b, m, n), c(b, i, j)], hx, [0, 0, w / 3, l / 3], col, L.T0, lamp);
    };
    // a hall's glass roof: a barrel over [a, b] by [c, d], its rooms lit, white ribs over it, both gables glazed
    const vault = (a, b, c, d, y, rise, tint, lamp) => {
      const al = b - a >= d - c, U0 = al ? a : c, U1 = al ? b : d, vm = al ? (c + d) / 2 : (a + b) / 2, hv = (al ? d - c : b - a) / 2, n = lod > 1 || lite ? 6 : 10, pt = i => { const g = Math.PI * i / n; return [vm - Math.cos(g) * hv, y + Math.sin(g) * rise]; }, xyz = (u, q) => al ? [u, q[1], q[0]] : [q[0], q[1], u], out = (v, h) => al ? [0, h, v] : [v, h, 0];
      const nb = Math.max(1, Math.round((U1 - U0) / 3)), AB = (w, h) => [[L.G1[0], L.G1[1], seed, 0], [w / 0.05, h / 0.025, 0, 2 + 8 * tint + 192]];
      for (let i = 0; i < n; i++) { const p = pt(i), q = pt(i + 1), h = Math.hypot(q[0] - p[0], q[1] - p[1]), m = (i + 0.5) / n * Math.PI, o = out(-Math.cos(m), Math.sin(m) + 0.01), dn = i >= n / 2, lo = dn ? q : p, hi = dn ? p : q; facet([xyz(U0, lo), xyz(U1, lo), xyz(U1, hi), xyz(U0, hi)], o, [0, 0, nb, 1], STEEL, 0, null, AB((U1 - U0) / nb, h));
        if (lod < 2) { const st = lite ? 14 : 7, m2 = Math.max(1, Math.round((U1 - U0) / st)); for (let j = 0; j <= m2; j++) { const u = U0 + (U1 - U0) * j / m2, k = 0.35, g = v => [v[0] + (v[0] - vm) / hv * k, v[1] + k]; facet([xyz(u - 0.22, g(lo)), xyz(u + 0.22, g(lo)), xyz(u + 0.22, g(hi)), xyz(u - 0.22, g(hi))], o, [0, 0, 0.2, 1], WHITE, L.T0, lamp); } } }
      for (const u of [U0, U1]) for (let i = 0; i < n / 2; i++) { const p = pt(i), q = pt(i + 1), p2 = pt(n - i), q2 = pt(n - i - 1), W = p2[0] - p[0], t = (q[0] - p[0]) / 3, m = W / 3; if (W < 0.5) continue; const o = al ? [u === U0 ? -1 : 1, 0, 0] : [0, 0, u === U0 ? -1 : 1], h = q[1] - p[1]; if (q2[0] - q[0] < 0.4) { facet([xyz(u, p), xyz(u, p2), xyz(u, q2), xyz(u, q)], o, [0, 0, m, 1], WHITE, L.T0, lamp); continue; } facet([xyz(u, p), xyz(u, p2), xyz(u, q2), xyz(u, q)], o, [t, 0, m - t, 1], STEEL, 0, null, AB(3, Math.max(1, h))); }
    };
    // ---- landmarks: one or two to a city, forms of our own ----
    const GLOW = [[L.T0, 1, 0, 4], FL], extra = [], mixc = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);
    // a wheel to ride on, turned half towards the road, its rim a ring of light
    const wheel = (cx, cz, y, R) => {
      const g = 0.62, n = [Math.cos(g), Math.sin(g)], E = [-n[1], n[0]], hc = y + R + 5, pt = (q, a, o, t = 0) => [cx + E[0] * (Math.cos(a) * q - Math.sin(a) * t) + n[0] * o, hc + Math.sin(a) * q + Math.cos(a) * t, cz + E[1] * (Math.cos(a) * q - Math.sin(a) * t) + n[1] * o], S = lite ? 32 : 60, W2 = WASH[city], hue = a => mixc(W2[7], W2[6], 0.5 + 0.5 * Math.sin(a * 2));
      const cab = { c: [1, 0.86, 0.7], k: 0.14, L: 127, y0: y, m: 2 }; for (let i = 0; i < S; i++) { const a0 = i / S * Math.PI * 2, a1 = (i + 1) / S * Math.PI * 2, c = hue(a0), up = pt(1, (a0 + a1) / 2, 0), o = [up[0] - cx, up[1] - hc, up[2] - cz]; for (const s2 of [1, -1]) facet([pt(R, a0, s2 * 1.5), pt(R, a1, s2 * 1.5), pt(R + 0.8, a1, s2 * 1.5), pt(R + 0.8, a0, s2 * 1.5)], [n[0] * s2, 0, n[1] * s2], [0, 0, 1, 1], c, 0, null, GLOW);
        for (const k of [1, -1]) facet([pt(R + 0.4 + 0.4 * k, a0, -1.5), pt(R + 0.4 + 0.4 * k, a1, -1.5), pt(R + 0.4 + 0.4 * k, a1, 1.5), pt(R + 0.4 + 0.4 * k, a0, 1.5)], o.map(v => v * k), [0, 0, 1, 1], c.map(v => v * 0.3), 0, null, GLOW); }
      for (let i = 0, K = lite ? 14 : 28; i < K; i++) { const a = i / K * Math.PI * 2, c = hue(a).map(v => v * 0.16); for (const s2 of [1, -1]) facet([pt(2, a, s2 * 1.1, -0.1), pt(2, a, s2 * 1.1, 0.1), pt(R, a, s2 * 0.3, 0.1), pt(R, a, s2 * 0.3, -0.1)], [n[0] * s2, 0, n[1] * s2], [0, 0, 1, 1], c, 0, null, GLOW);
        const q = pt(R + 3, a + Math.PI / K, 0), po = rectP(q[0] - 1.6, q[0] + 1.6, q[2] - 1.6, q[2] + 1.6); for (let j = 0; j < 4; j++) { const e = edge(po[j], po[(j + 1) % 4]); plain(e, 0, e.len, q[1] - 1.7, q[1] - 0.9, 0, L.B1[0], 3, WHITE, cab); quad([at(e, 0, q[1] - 0.9, 0), at(e, e.len, q[1] - 0.9, 0), at(e, e.len, q[1] + 1.3, 0), at(e, 0, q[1] + 1.3, 0)], e.nw, 0, 0, 1, 1, [0.2, 0.165, 0.12], 1, 1, ...GLOW); plain(e, 0, e.len, q[1] + 1.3, q[1] + 1.7, 0, L.B1[0], 3, WHITE, cab); } }
      for (const s2 of [1, -1]) for (const k of [1, -1]) strut([cx + E[0] * k * R * 0.46 + n[0] * s2 * 10, y, cz + E[1] * k * R * 0.46 + n[1] * s2 * 10], [cx + n[0] * s2 * 2.6, hc, cz + n[1] * s2 * 2.6], 1.7, WHITE, { c: hue(k), k: 0.5, L: 40, y0: y }); strut(pt(0, 0, -4), pt(0, 0, 4), 4.4, WHITE, { c: [1, 0.95, 0.9], k: 0.5, L: 60, y0: y, m: 2 });
    };
    // a drum all of screens on a ring of glass
    const drum = (cx, cz, y, R, H) => {
      const n = lite ? 28 : 44, m = lite ? 5 : 8, ring = q => Array.from({ length: n }, (_, i) => { const g = -Math.PI * 2 * i / n; return [cx + Math.cos(g) * q, cz + Math.sin(g) * q]; }), rad = t => R * (0.88 + 0.12 * Math.sin(Math.PI * (0.06 + 0.86 * t))), P = [], N = [], D = [], I = [], y1 = y + 3;
      prism(ring(R * 0.8), y, y1, { skin: { s: 'G1', col: STEEL, tint: 4, room: 2, share: 3, wash: null }, par: 0, roof: null, col: STEEL }); const p0 = ring(rad(0)); for (let i = 0; i < n; i++) { const e = edge(p0[i], p0[(i + 1) % n]); level2(e, 0, e.len, y1, -R * 0.12, 0, false, L.soffit, 3, WHITE, 0.6); }
      for (let j = 0; j <= m; j++) for (let i = 0; i <= n; i++) { const g = -Math.PI * 2 * i / n, t = j / m, q = rad(t); P.push(...Wd(cx + Math.cos(g) * q, y1 + H * t, cz + Math.sin(g) * q)); N.push(...Nw(Math.cos(g), 0, Math.sin(g))); D.push(i / n * Math.PI * 80, H * t); if (j < m && i < n) { const a = j * (n + 1) + i, b = a + n + 1; I.push(a, a + 1, b + 1, a, b + 1, b); } }
      const G = new THREE.BufferGeometry(); G.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); G.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3)); G.setAttribute('aLed', new THREE.Float32BufferAttribute(D, 2)); G.setIndex(I); G.computeBoundingSphere(); const o = new THREE.Mesh(G, C.ledMat(lite)); o.castShadow = o.receiveShadow = false; o.userData.noSplit = true; o.userData.noProxy = true; o.name = 'bigLed'; extra.push(o);
      capOf(ring(rad(1)), y1 + H, { col: DARK, pc: DARK, wash: null }, 0.8); hull(ring(R * 0.88), y, y1 + H); for (const [i, j] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) shine(Wd(cx + i * R, y1 + H * 0.45, cz + j * R), Nw(i, 0, j), R * 1.4, H, [0.32, 0.16, 0.34], 0);
    };
    // a glass hall over a garden: ribs of light along a hump that rises to one end
    const garden = (a, b, c, d) => {
      const al = b - a >= d - c, U0 = (al ? a : c) + 2, U1 = (al ? b : d) - 2, vm = al ? (c + d) / 2 : (a + b) / 2, V = (al ? d - c : b - a) / 2 - 2, m = lite ? 8 : 14, n = lite ? 6 : 10, fl = r() < 0.5, hw = t => V * (0.5 + 0.5 * Math.sin(Math.PI * (0.12 + 0.76 * t))), ht = t => { if (fl) t = 1 - t; return 7 + clamp(V * 1.15, 15, 27) * Math.pow(Math.sin(Math.PI * (0.1 + 0.68 * t)), 1.4); };
      const pt = (t, j, k = 0) => { const g = Math.PI * j / n, v = vm - Math.cos(g) * (hw(t) + k), y = Math.pow(Math.sin(g), 0.8) * (ht(t) + k), u = U0 + (U1 - U0) * t; return al ? [u, y, v] : [v, y, u]; }, out = j => { const g = Math.PI * j / n; return al ? [0, Math.sin(g) + 0.01, -Math.cos(g)] : [-Math.cos(g), Math.sin(g) + 0.01, 0]; }, lamp = { c: [0.78, 1, 0.9], k: 0.8, L: 17, y0: 0, m: 2 }, inner = { c: [1, 0.95, 0.72], k: 1, L: 26, y0: 0, m: 2 };
      flat(a, b, c, d, 0.06, L.stone, [0.4, 0.39, 0.37]); const bw = Math.max(1, Math.round((U1 - U0) / m / 2.2));
      for (let i = 0; i <= m; i++) for (let j = 0; j < n; j++) { const t0 = i / m, t1 = (i + 1) / m, lo = j < n / 2 ? j : j + 1, hi = j < n / 2 ? j + 1 : j, o = out(j + 0.5); if (i < m) { const p = [pt(t0, lo), pt(t1, lo), pt(t1, hi), pt(t0, hi)], h = Math.hypot(p[3][0] - p[0][0], p[3][1] - p[0][1], p[3][2] - p[0][2]); facet(p, o, [i * bw, j, (i + 1) * bw, j + 1], STEEL, 0, inner, [[L.G1[0], L.G1[1], seed, 0], [(U1 - U0) / m / bw / 0.05, h / 0.025, 0, 5 + 8 * 2]]); }
        const e = 0.24 / (U1 - U0), q = [pt(t0 - e, lo, 0.4), pt(t0 + e, lo, 0.4), pt(t0 + e, hi, 0.4), pt(t0 - e, hi, 0.4)]; facet(q, o, [0, 0, 0.2, 1], WHITE, L.T0, lamp); if (lod < 2) for (const k of [-1, 1]) facet([pt(t0 + k * e, lo, 0), pt(t0 + k * e, lo, 0.4), pt(t0 + k * e, hi, 0.4), pt(t0 + k * e, hi, 0)], al ? [k, 0, 0] : [0, 0, k], [0, 0, 0.2, 1], WHITE, L.T0, lamp); }
      for (const t of [0, 1]) for (let j = 0; j < n / 2; j++) { const p = [pt(t, j), pt(t, n - j), pt(t, n - j - 1), pt(t, j + 1)], w = Math.hypot(p[1][0] - p[0][0], p[1][2] - p[0][2]), w2 = Math.hypot(p[2][0] - p[3][0], p[2][2] - p[3][2]), h = p[3][1] - p[0][1]; facet(p, al ? [t ? 1 : -1, 0, 0] : [0, 0, t ? 1 : -1], [0, 0, w / 3, 1], w2 < 0.5 ? WHITE : STEEL, L.T0, w2 < 0.5 ? lamp : inner, w2 < 0.5 ? null : [[L.G1[0], L.G1[1], seed, 0], [3 / 0.05, Math.max(1, h) / 0.025, 0, 5 + 16]]); }
      const po = rectP(a, b, c, d); for (let i = 0; i < 4; i++) { const e = edge(po[i], po[(i + 1) % 4]); hedge(e, 1, e.len - 1, 0, -0.4, 1.5); shine(at(e, e.len / 2, 5, -4), e.nw, e.len * 0.8, 9, [0.24, 0.3, 0.25], 1); } hull(rectP(a + 4, b - 4, c + 4, d - 4), 0, 11);
    };
    // a mast of three twisting legs that thins to a needle, lit from ring to ring
    const needle = (cx, cz, y, R, H) => {
      const m = lite ? 8 : 13, a0 = r() * 6, C1 = [0.16, 0.6, 0.95], C2 = [0.62, 0.36, 1], tt = i => Math.pow(i / m, 0.88), nd = (i, k) => { const t = tt(i), q = R * Math.pow(1 - t, 1.2) + 1.1, g = a0 + t * 1.25 + k * Math.PI * 2 / 3; return [cx + Math.cos(g) * q, y + H * t, cz + Math.sin(g) * q]; };
      for (let i = 0; i < m; i++) { const t = tt(i), lamp = { c: mixc(C1, C2, t), k: 0.55, L: 1.6 * H / m, y0: y + H * t - 1 }, w = 0.5 + 0.8 * (1 - t); for (let k = 0; k < 3; k++) { const a = nd(i, k), b = nd(i + 1, k), c = nd(i + 1, k + 1), d = nd(i, k + 1); strut(a, b, w, WHITE, lamp); strut(b, c, w * 0.5, WHITE, lamp); strut(a, c, w * 0.36, WHITE, lamp); if (!lite) strut(d, b, w * 0.36, WHITE, lamp); } }
      const e = nd(m, 0); strut([cx, y, cz], [cx, y + H, cz], 0.8, [0.5, 0.5, 0.5], { c: [0.9, 0.95, 1], k: 0.8, L: H * 2, y0: y, m: 2 }); strut([cx, y + H, cz], [cx, y + H + 16, cz], 0.5, WHITE, { c: [1, 0.96, 0.9], k: 1, L: 40, y0: y + H, m: 2 }); void e;
      const p = Array.from({ length: 10 }, (_, i) => { const g = -Math.PI * 2 * i / 10; return [cx + Math.cos(g) * R * 0.72, cz + Math.sin(g) * R * 0.72]; }), h0 = y + H * 0.62; prism(p, h0, h0 + 4.6, { skin: { s: 'G1', col: STEEL, tint: 1, room: 2, share: 3, wash: null, bw: 2.4 }, par: 0.8, col: WHITE, pc: WHITE }); for (let i = 0; i < 10; i++) { const f = edge(p[i], p[(i + 1) % 10]); level2(f, 0, f.len, h0, -R * 0.7, 0, false, L.soffit, 3, WHITE, 0.6); glow(f, 0, f.len, h0 - 0.1, h0 + 0.25, 0.1, C1); }
      beac.push(...Wd(cx, y + H + 16.4, cz), ...Wd(cx, y + H, cz));
    };
    // plans, all inside w by d round (cx, cz)
    const rnd = (a, b, c, d, R, s = 3) => { const o1 = []; for (const [x, z, t] of [[a + R, d - R, Math.PI], [b - R, d - R, Math.PI / 2], [b - R, c + R, 0], [a + R, c + R, -Math.PI / 2]]) for (let i = 0; i <= s; i++) { const g = t - i / s * Math.PI / 2; o1.push([x + Math.cos(g) * R, z + Math.sin(g) * R]); } return o1; };
    const arc = (cx, cz, len, th, sag, s, side) => { const out = [], inn = [], R = (len * len / 4 + sag * sag) / (2 * sag), am = Math.asin(clamp(len / 2 / R, -1, 1)); for (let i = 0; i <= s; i++) { const g = -am + 2 * am * i / s, x = Math.sin(g), z = Math.cos(g); out.push([cx + x * R, cz + (z * R - R + sag / 2) * side + (side > 0 ? th / 2 : th / 2)]); inn.push([cx + x * (R - th * 0), cz + (z * R - R + sag / 2) * side - th / 2]); } return out.concat(inn.reverse()); };

    // ---- the ground floor and the podium, on a rectangle [a, b] by [c, d] ----
    // sides in the plot's order (front, right, back, left); rc: how far the ground floor stands back behind columns on each
    const lodK = l => l != null && l >= 0 ? [0.8, 0.62, 0.4] : [0.72, 0.56, 0.36]; // (a lobby's and a shop's glass front: its rooms, and the lamps over the door that light the pavement)
    // (eight fronts are drawn; ten more names hang as lit letters over a front's own board. Every shop takes the name whose last
    // use is farthest from it, so none comes twice within ten doors)
    const SHOPS = [5, 7, 9, 10, 11, 13, 15, 17, 18, 19], FAS = [DARK, [0.16, 0.03, 0.03], [0.03, 0.09, 0.08], [0.04, 0.05, 0.12], [0.1, 0.07, 0.05]], used = Array.from({ length: 8 + SHOPS.length }, () => []); let nSho = 0;
    const shopName = p => { const n = used.length, v0 = nSho++ * 5 % n; let b = 0, bm = -1; for (let i = 0; i < n; i++) { const v = (v0 + i) % n, l = used[v]; let m = 1e9; for (let j = l.length - 2; j >= 0; j -= 2) { const q = (l[j] - p[0]) ** 2 + (l[j + 1] - p[2]) ** 2; if (q < m) m = q; } if (m > bm) { bm = m; b = v; } if (m > 40000) break; } used[b].push(p[0], p[2]); return b; };
    const podium = (a, b, c, d, gf, top, q) => {
      const hs = Math.abs((it.seed | 0) * 0.6180339) % 1, W0 = PALE[city], pl = { c: dry && hs < 0.2 && placed[placed.length - 1].wc || W0[Math.floor(hs * 97) % W0.length], k: 0.3, L: 4.5, y0: gf, m: 3 };
      const rcs = q.rec || [0, 0, 0, 0], inr = [a + rcs[3], b - rcs[1], c + rcs[2], d - rcs[0]], po = rectP(a, b, c, d), pi = rectP(...inr), road = it.road || [1, 1, 1, 1];
      for (let i = 0; i < 4; i++) {
        const e = edge(po[i], po[(i + 1) % 4]), g = edge(pi[i], pi[(i + 1) % 4]), rec = rcs[i], street = road[i];
        plain(e, 0, e.len, -3, 0, rec ? 0 : -0.02, L.T0, 3, CONC); if (rec) flatRec(e, rec);
        if (!street) { cells(g, 0, g.len, 0, gf, 0, r() < 0.5 ? L.D : L.B0, 5, gf, { n: Math.max(1, Math.round(g.len / 5)), nf: 1, col: q.col, room: 3, share: 1 }); }
        else {
          shine(at(g, g.len / 2, gf / 2, 0.2), g.nw, g.len, gf, lodK(q.lobby), 1);
          const lob = q.lobby != null ? q.lobby : -1, m = lob >= 0 ? 6 : 5, n = Math.max(1, Math.round(g.len / m)), bw = g.len / n; let last = -1;
          if (lod > 1) cells(g, 0, g.len, 0, gf, 0, lob >= 0 ? L.L : L.S, m, gf, { nf: 1, col: q.col, room: 2, share: 3 });
          else for (let j = 0; j < n; j++) {
            const shopHere = lob < 0 || (q.mix && r() < q.mix); let k; do k = Math.floor(r() * 8); while (k === last); last = k; const um = (j + 0.5) * bw, nm = shopHere ? shopName(at(g, um, 0, 0)) : 0; if (nm < 8) k = nm;
            else { const h = gf * 0.215, w = Math.min(h * 4, bw * 0.86), y = gf * 0.655; plain(g, um - bw * 0.47, um + bw * 0.47, y, y + h, 0.07, L.T0, 3, FAS[nm % 5]); sign([at(g, um - w / 2, y + h / 2 - w / 8, 0.12), at(g, um + w / 2, y + h / 2 - w / 8, 0.12), at(g, um + w / 2, y + h / 2 + w / 8, 0.12), at(g, um - w / 2, y + h / 2 + w / 8, 0.12)], g.nw, Object.assign(SG.letter(SHOPS[nm - 8]), { sa: null })); }
            cells(g, j * bw, (j + 1) * bw, 0, gf, 0, shopHere ? [L.S[0] + k, 1] : [L.L[0] + lob, 1], bw, gf, { n: 1, nf: 1, col: q.col, room: r() < 0.06 ? 5 : 2, share: 3, dep: rec ? Math.min(5, rec) : 0.4, seed: (seed + j * 37) & 255 });
          }
          if (rec) {
            // the columns, and the lit soffit over the way in
            const nc = Math.max(1, Math.round(e.len / (rec > 4 ? 9 : 6.5))), cw = rec > 4 ? 0.55 : 0.4; if (lod < 2) for (let j = 0; j <= nc; j++) { const u = clamp(j * e.len / nc, cw, e.len - cw); plain(e, u - cw, u + cw, 0, gf, 0, L.stone, 3, q.cc || q.col, pl); cheek(e, u + cw, 0, gf, -2 * cw, 0, 1, L.stone, 3, q.cc || q.col, pl); cheek(e, u - cw, 0, gf, -2 * cw, 0, -1, L.stone, 3, q.cc || q.col, pl); }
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
    // the boulevard's pavement: signs standing out all along a front, no two alike next to each other
    const street = (e, y, top, g) => { if (!dry || lod > 1 || e.len < 16) return; for (let u = 3 + g() * 9; u < e.len - 2; u += 13 + g() * 20) { const h = Math.min(top - y + 2.5, 5 + g() * 7), S = e.sp || []; let k = 0; while (k < S.length && (u < S[k] || u > S[k + 1])) k += 2; if (h > 3.4 && g() < 0.85 && k >= S.length) blade(e, u, y, h / 4 * (0.9 + 0.2 * g()), h, SG.blade(cnt('B', 8))); } };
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
      const g = 2.2, X0 = x + g, X1 = x + w - g, Z0 = z + g, Z1 = z + l - g; quad([Wd(X0, y + 0.12, Z1), Wd(X1, y + 0.12, Z1), Wd(X1, y + 0.12, Z0), Wd(X0, y + 0.12, Z0)], [0, 1, 0], 0, 0, 1, 1, [0.07, 0.4, 0.46], 1, 1, [L.T0, 1, 0, 4], FL);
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
      if (H < 45 && (sh === 'sail' || sh === 'tier' || sh === 'lean')) sh = 'round'; if (sh === 'lean' && L1 < 46) sh = 'sail'; if (sh === 'sail' && T1 < 15) sh = 'box'; if (sh === 'tier' && T1 < 20) sh = 'cham'; if (sh === 'drum' && T1 < 28) sh = 'round'; if ((sh === 'pier' || sh === 'mans') && (L1 < 34 || T1 < 12)) sh = 'box';
      const X = [cx - L1 / 2, cx + L1 / 2], Z = [cz - T1 / 2, cz + T1 / 2];
      const fhs = (SK[k.s] || SK.G0)[2], snap = t => y0 + Math.round(H * t / fhs) * fhs, kf = Object.assign({}, k, { bal: null, fin: 0, ledge: 0 });
      if (sh === 'sail') { // one long side bends in towards the head, like a sail in the wind
        const n = lod > 1 || lite ? 4 : 8, sd = r() < 0.5 ? 1 : -1, c0 = 0.42 + r() * 0.16, ps = [], ys = []; for (let i = 0; i <= n; i++) { const t = i / n, D = T1 * (1 - c0 * Math.pow(t, 2.3)), l2 = L1 / 2 * (1 - 0.14 * t * t); ps.push(turn(sd > 0 ? rectP(cx - l2, cx + l2, Z[0], Z[0] + D) : rectP(cx - l2, cx + l2, Z[1] - D, Z[1]))); ys.push(i === n ? y1 : snap(t)); }
        loft(ps, ys, kf); tops.push([ps[n], y1]); tops.loft = 1;
      } else if (sh === 'lean') { // two towers leaning away from each other, a glass bridge between them
        const g = Math.max(4, L1 * 0.08), w2 = L1 * 0.35, dx = (L1 - g - 2 * w2) / 2, T2 = Math.min(T1, 27), z0 = cz - T2 / 2, z1 = cz + T2 / 2, hB = snap(0.52 + r() * 0.12), yb = snap(0.86); for (const q of [-1, 1]) { const f = cx + q * g / 2, x0 = q < 0 ? f - w2 : f, h1 = q < 0 ? y1 : yb, m = (h1 - y0) / H; loft([turn(rectP(x0, x0 + w2, z0, z1)), turn(rectP(x0 + q * dx * m, x0 + w2 + q * dx * m, z0, z1))], [y0, h1], kf); if (q < 0) tops.push([turn(rectP(x0 + q * dx, x0 + w2 + q * dx, z0, z1)), y1]); }
        { const m = (hB - y0) / H, a2 = cx - g / 2 - dx * (m + 0.1) - 0.5, b2 = cx + g / 2 + dx * (m + 0.1) + 0.5, zq = T2 * 0.24, p = rectP(a2, b2, cz - zq, cz + zq); add(p, hB, hB + 7.8, { skin: Object.assign({}, kf, { s: 'G1', room: 0, share: 3 }), par: 0.8, col, pc: k.pc }); if (along) under(a2, b2, cz - zq, cz + zq, hB); else under(cx - zq, cx + zq, cz - (b2 - cx), cz - (a2 - cx), hB); } tops.loft = 1;
      } else if (sh === 'tier') { // set back again and again near its head, lamps on every step
        const S = [0, 0.6 + r() * 0.06, 0.76, 0.88, 1], n = 4, R = T1 * 0.17, up = k.ww || [1, 0.93, 0.8]; for (let i = 0; i < n; i++) { const q = Math.min(T1 * 0.105 * i, T1 / 2 - 5), h0 = i ? snap(S[i]) : y0, h1 = i === n - 1 ? y1 : snap(S[i + 1]), p = rnd(X[0] + q, X[1] - q, Z[0] + q, Z[1] - q, R * (1 - 0.12 * i), 1); add(p, h0, h1, { skin: i ? Object.assign({}, kf, { s: k.s[0] === 'H' ? 'HP' : 'PO', col: k.tc || WHITE, wash: { c: up, k: 1, L: 4 + 0.09 * (h1 - h0), y0: h0 } }) : k, col, par: 1.6, pc: i ? WHITE : k.pc }); if (i === n - 1) tops.push([turn(p), y1]); }
      } else if (sh === 'pier') { // a slab between tall end piers, the light on them
        const pw = clamp(L1 * 0.1, 4.5, 9), pk = { blank: L.B1, col: WHITE, wash: dry && k.end && k.end.wash || (dry ? { c: shaft(k.wc || k.ww), k: 1, L: clamp(H * 0.15, 6, 18), y0, m: 16, H } : { c: k.ww, k: 0.95, L: Math.min(26, H * 0.3), y0, p: 60 }) }, yp = y1 + 5.5; add(rectP(X[0] + pw, X[1] - pw, Z[0] + 1.2, Z[1] - 1.2), y0, y1, { skin: i => i % 2 ? null : k, col, par, pc: k.pc });
        for (const x of [X[0], X[1] - pw]) { const p = rectP(x, x + pw, Z[0], Z[1]); add(p, y0, yp, { skin: pk, col: WHITE, par: 0.7, pc: WHITE }); if (dry && lod < 2) { const t = turn(p), bw = pw * 0.62, bh = Math.min(bw * 5.5, H * 0.4); for (const j of [0, 2]) { const e = edge(t[j], t[(j + 1) % 4]); if (Math.abs(e.len - pw) < 0.1) board(e, pw / 2, yp - bh - 2, bw, bh, 0.3, SG.blade((it.seed | 0) % 8)); } } }
        if (L1 > 85) add(rectP(cx - 2.5, cx + 2.5, Z[0], Z[1]), y0, y1 + 3, { skin: pk, col: WHITE, par: 0.7, pc: WHITE });
        tops.push([turn(rectP(X[0] + pw, X[1] - pw, Z[0] + 1.2, Z[1] - 1.2)), y1]); tops.sign = -12; tops.mid = L1 > 85;
      } else if (sh === 'mans') { // a grand hotel: cornices, steep roofs with dormers, a pavilion at either end
        const rh = clamp(T1 * 0.4, 8, 12), ye = y1 - rh, sl = r() < 0.5 ? [0.16, 0.18, 0.21] : [0.2, 0.34, 0.29], roofK = { blank: L.B2, col: sl, wash: { c: k.ww || [1, 0.85, 0.6], k: 0.65, L: 9, y0: ye } }, pw = clamp(T1 * 0.95, 14, 24), hat = (a, b, c, d, y, h, q) => { loft([turn(rectP(a - 0.5, b + 0.5, c - 0.5, d + 0.5)), turn(rectP(a + q, b - q, c + q, d - q))], [y, y + h], roofK, null, 0.5); };
        add(rectP(X[0], X[1], Z[0], Z[1]), y0, ye, { skin: k, col, par: 0.6, pc: k.pc }); hat(X[0], X[1], Z[0], Z[1], ye, rh, rh * 0.42);
        for (const x of [X[0] - 0.8, X[1] - pw + 0.8]) { add(rectP(x, x + pw, Z[0] - 1.4, Z[1] + 1.4), y0, ye + 3.4, { skin: k, col, par: 0.6, pc: k.pc }); hat(x, x + pw, Z[0] - 1.4, Z[1] + 1.4, ye + 3.4, rh + 3, rh * 0.62); }
        const pm = turn(rectP(X[0], X[1], Z[0], Z[1])); if (lod < 2) for (let i = 0; i < 4; i++) { const e = edge(pm[i], pm[(i + 1) % 4]); if (e.len < L1 - 1) continue; bar(e, 0, e.len, ye - 0.9, ye + 0.2, 0.9, col, L.T0, k.wash); bar(e, 0, e.len, ye - 9.6, ye - 9.1, 0.6, col, L.T0, k.wash); if (lod < 1) for (let u = pw + 3; u < e.len - pw - 4; u += 8) { cells(e, u, u + 2.4, ye + 0.8, ye + 3.7, -0.5, SK.H[0], 2.4, 2.9, { col, room: 1, share: 2, wash: null }); cheek(e, u + 2.4, ye + 0.6, ye + 3.9, -3, -0.5, 1, L.B2[0], 3, col); cheek(e, u, ye + 0.6, ye + 3.9, -3, -0.5, -1, L.B2[0], 3, col); level2(e, u - 0.2, u + 2.6, ye + 3.9, -3, -0.3, true, L.roof, 6, sl, 1); } }
        tops.push([turn(rectP(X[0] + pw + 6, X[1] - pw - 6, cz - T1 * 0.14, cz + T1 * 0.14)), y1]); tops.sign = -rh - 1; tops.plain = 1;
      } else if (sh === 'drum') { // a round tower with a lit glass storey hanging over its head
        const n = lod > 1 || lite ? 12 : 20, R = T1 / 2 - 0.5, ring = q => { const p = []; for (let i = 0; i < n; i++) { const g = Math.PI / 2 + Math.PI / n + Math.PI * 2 * i / n; p.push([cx + Math.cos(g + Math.PI / 2 - Math.PI / 2) * q, cz + Math.sin(g) * q]); } return p.reverse(); }, R0 = R * 0.84, yd = y1 - 9.4;
        prism(ring(R0), y0, yd, { skin: kf, col, par: 0, roof: null }); const p = ring(R); prism(p, yd, y1, { skin: Object.assign({}, kf, { s: 'G1', room: 2, share: 3, bw: 3 }), col, par: 1.6, pc: WHITE }); for (let i = 0; i < n; i++) { const e = edge(p[i], p[(i + 1) % n]); level2(e, 0, e.len, yd, -(R - R0) - 0.4, 0, false, L.soffit, 3, WHITE, 0.6); if (k.wc) glow(e, 0, e.len, yd - 0.1, yd + 0.25, 0.1, k.wc); }
        tops.push([p, y1]); tops.sign = 2.2;
      } else if (sh === 'Y') {
        const th = clamp(T1 * 0.24, 15, 21), R = Math.min(L1 / 2, T1 * 0.56), oz = -T1 * 0.06, a0 = r() < 0.5 ? Math.PI / 2 : -Math.PI / 2; for (let i = 0; i < 3; i++) { const g = a0 + i * Math.PI * 2 / 3, u = [Math.cos(g), Math.sin(g)], v = [-u[1], u[0]], Rr = i ? Math.min(R, T1 * 0.5 / Math.max(0.5, Math.abs(u[1]) + th / T1 * 0.5)) : Math.min(R, T1 / 2 - 0.5), P = (s, t) => [cx + u[0] * s + v[0] * t, cz + oz + u[1] * s + v[1] * t]; const p = [P(-3, -th / 2), P(-3, th / 2), P(Rr, th / 2), P(Rr, -th / 2)]; prism(p, y0, y1 - (i === 1 ? 3 : 0), { skin: (j, e) => j === 0 ? null : e.len < th + 1 ? endK : k, col, par, pc: k.pc }); tops.push([p, y1 - (i === 1 ? 3 : 0)]); }
        tops.box = [cx - 6, cx + 6, cz + oz - 5, cz + oz + 5];
      } else if (sh === 'arc') {
        const th = clamp(T1 * 0.42, 15, 22), sag = clamp(T1 - th, 4, L1 * 0.2), n = L1 > 90 ? 12 : 8, p = arc(cx, cz, L1, th, sag, n, r() < 0.5 ? 1 : -1); add(p, y0, y1, { skin: i => i === n || i === 2 * n + 1 ? endK : k, col, par, roof: 'strip', pc: k.pc }); tops.push([turn(p), y1]); tops.box = [cx - 8, cx + 8, cz - 4, cz + 4];
      } else if (sh === 'round') { const R = clamp(T1 * (0.18 + r() * 0.3), 3, T1 / 2 - 0.5), p = rnd(X[0], X[1], Z[0], Z[1], R, R > 8 ? 5 : 3); add(p, y0, y1, { skin: skinE(0), col, par, pc: k.pc }); tops.push([turn(p), y1]);
      } else if (sh === 'twin') { // two slabs side by side, slid past each other, one higher
        const gp = T1 * 0.12, h2 = y1 - H * (0.12 + r() * 0.2), m = Z[0] + T1 / 2, s = L1 * (0.08 + r() * 0.12); const p1 = rectP(X[0], X[1] - s, m - gp * 0, Z[1]), p2 = rectP(X[0] + s, X[1], Z[0], m); add(p1, y0, r() < 0.5 ? y1 : h2, { skin: skinE(T1 / 2 + 1), col, par, pc: k.pc }); add(p2, y0, y1, { skin: skinE(T1 / 2 + 1), col, par, pc: k.pc }); tops.push([turn(p2), y1]);
      } else if (sh === 'step') { let q = 0, h = y0; const n = 2 + Math.floor(r() * 2), up = r() < 0.65 ? k.ww || [1, 0.93, 0.8] : null; for (let i = 0; i < n; i++) { const h1 = i === n - 1 ? y1 : y0 + H * (0.5 + 0.28 * i + r() * 0.08), p = rectP(X[0] + q, X[1] - q, Z[0] + q * 0.7, Z[1] - q * 0.7); add(p, h, h1, { skin: i && up ? Object.assign({}, k, { wash: { c: up, k: 0.95, L: 6, y0: h } }) : skinE(0), col, par, pc: k.pc }); if (!dry && i < n - 1) { const t = turn(p); for (let j = 0; j < 4; j++) { const e = edge(t[j], t[(j + 1) % 4]); hedge(e, 0.5, e.len - 0.5, h1 + 0.5, -0.3, 1.8); } } if (i === n - 1) tops.push([turn(p), y1]); h = h1; q += clamp(T1 * (0.08 + r() * 0.06), 2, 6); }
      } else if (sh === 'cham') { const R = T1 * (0.15 + r() * 0.12), p = rnd(X[0], X[1], Z[0], Z[1], R, 1); add(p, y0, y1, { skin: skinE(0), col, par, pc: k.pc }); tops.push([turn(p), y1]);
      } else { // slab or box, its ends a little proud, a groove down the middle of a long one
        if (sh === 'slab' && L1 > 60 && r() < 0.7) { const g = 3, m = cx + (r() - 0.5) * L1 * 0.3, h2 = y1 + (r() < 0.5 ? 0 : -6); add(rectP(X[0], m - g, Z[0], Z[1]), y0, y1, { skin: skinE(T1 + 1), col, par, pc: k.pc }); add(rectP(m + g, X[1], Z[0], Z[1]), y0, h2, { skin: skinE(T1 + 1), col, par, pc: k.pc }); add(rectP(m - g, m + g, Z[0] + 2, Z[1] - 2), y0, y1 + 3, { skin: (i, e) => i % 2 ? null : Object.assign({}, k, { s: 'G1', bal: null, fin: 0, ledge: 0, share: 3 }), col, par, pc: k.pc }); }
        else add(rectP(X[0], X[1], Z[0], Z[1]), y0, y1, { skin: skinE(T1 + 1), col, par, pc: k.pc });
        tops.push([turn(rectP(X[0], X[1], Z[0], Z[1])), y1]);
      }
      tops.L = L1; tops.T = T1; tops.along = along; tops.c = [cx, cz]; return tops;
    };
    // the crown on a tower's top plan: a set-back plant storey behind louvres or glass, a screen wall, a line of light
    const crown = (tops, k, lc, line = lc) => {
      const [p, y] = tops[tops.length - 1], T = Math.min(tops.T, 40), n = p.length, sc = (s, dy = 0) => { let mx = 0, mz = 0; for (const q of p) { mx += q[0] / n; mz += q[1] / n; } void dy; return p.map(q => [mx + (q[0] - mx) * s, mz + (q[1] - mz) * s]); };
      const kd = r(), h = clamp(T * 0.16 + r() * 4, 3.5, 11), strip = tops.box, q = strip ? rectP(...tops.box) : sc(kd < 0.4 ? 0.72 : 0.55 + r() * 0.2);
      prism(q, y, y + h, { skin: { blank: kd < 0.45 ? L.V : kd < 0.75 ? L.B1 : L.B3, col: k.pc || k.col, wash: lc ? { c: lc, k: 0.9, L: 5, y0: y } : null }, par: 0.6, roof: strip || n < 9 ? undefined : undefined });
      if (line) for (let i = 0; i < n; i++) { const e = edge(p[i], p[(i + 1) % n]); if (e.len > 2) glow(e, 0, e.len, y + 0.95, y + 1.27, 0.16, line); }
      if (r() < 0.35) { const x = q[0][0] * 0.5 + q[Math.floor(q.length / 2)][0] * 0.5, z = q[0][1] * 0.5 + q[Math.floor(q.length / 2)][1] * 0.5, m = 8 + r() * 16; box(x - 0.25, x + 0.25, z - 0.25, z + 0.25, y + h, y + h + m, L.T0, STEEL); box(x - 0.1, x + 0.1, z - 0.1, z + 0.1, y + h + m, y + h + m * 1.6, L.T0, WHITE); }
      return y + h;
    };
    // How a tower is lit, thrown apart from its shape: g the dice, T its height from y0 to y1, ww its white, wc its colour. Most
    // walls are dark or lit in white from their ledges; the colour lies on a part of a house, hardly ever on all of it
    // (a shaft of light up a tower's end: two in five near the lap burn red or magenta, whatever the tower's own colour)
    const SHAFT = [[1, 0.06, 0.4], null, null, [1, 0.035, 0.05], null]; let nSh = 0; const shaft = c => dry && it.near < 260 && SHAFT[nSh++ % 5] || c;
    const lamps = (g, use, T, y0, y1, ww, wc) => {
      const q = g(), a = g(), b = g(), c = g(), lp = 3 * Math.round(9 + 6 * c), ledge = { c: ww, k: 0.8 + 0.25 * a, L: (dry ? 8 : 5) + 7 * b, y0: dry ? y0 : Math.max(y0, y1 - lp * (b < 0.4 ? 1.7 : 0.8)), p: lp }, foot = { c: ww, k: 0.65, L: (dry ? 12 : 4) + (dry ? 10 : 3) * b, y0 };
      // (two: bright in its lowest sixth and at its head, dark between, as the great hotels are)
      const two = (c0, k = 1, m = 0, f = 0.105) => ({ c: c0, k, L: clamp(T * f, 5, 16), y0, m: 16 + m, H: T });
      if (dry && (use === 'hotel' || use === 'casino')) {
        if (q < 0.2) return { main: two(ww), crown: wc, line: wc, tube: b < 0.4 ? wc : null };
        if (q < 0.29) return { main: { c: ww, k: 1.1, L: 11 + 6 * b, y0, p: 3 * Math.round(6 + 3 * c) }, crown: ww, line: null }; // (lit from foot to head)
        if (q < 0.6) return { main: two(ww, 1, 0, 0.09 + 0.05 * b), crown: c < 0.5 ? ww : wc, line: wc };
        if (q < 0.74) return { main: two(a < 0.6 ? ww : wc, 1, 4, 0.15), end: two(shaft(wc), 1, 0, 0.14), crown: wc, line: null };
        if (q < 0.92) return { main: two(ww, 0.8), end: two(shaft(wc), 1, 0, 0.12 + 0.08 * a), crown: wc, line: wc, tube: c < 0.35 ? wc : null };
        return { main: two(a < 0.75 ? ww : wc, 0.9, b < 0.6 ? 0 : 2, 0.17), crown: a < 0.5 ? ww : wc, line: ww };
      }
      if (dry) return q < 0.35 ? { main: null, crown: a < 0.3 ? ww : null, line: a > 0.8 ? wc : null } : q < 0.6 ? { main: two(ww, 0.9), crown: a < 0.5 ? ww : wc, line: null } : q < 0.78 ? { main: two(ww), crown: ww, line: null } : { main: { c: ww, k: 0.9, L: 7, y0: y1 - 12 - 8 * b }, crown: ww, line: null };
      if (use === 'office') {
        if (q < 0.45) return { main: null, crown: a < 0.35 ? wc : null, line: a > 0.7 ? wc : null };
        if (q < 0.7) return { main: { c: ww, k: 1, L: 9 + 4 * b, y0: y1 - 14 - 16 * c }, crown: ww, line: null };
        if (q < 0.82) return { main: { c: a < 0.5 ? [0.18, 0.13, 1] : [0.45, 0.78, 1], k: 0.9, y0: b < 0.5 ? y0 : y1 - T * 0.35, p: 3.9 * (1 + Math.floor(c * 3)), m: 8 }, crown: wc, line: wc };
        if (q < 0.92) return { main: null, crown: wc, line: wc, tube: wc };
        return { main: ledge, crown: ww, line: null };
      }
      return q < 0.4 ? { main: null, crown: a < 0.5 ? wc : null, line: b < 0.3 ? wc : null } : q < 0.72 ? { main: ledge, crown: ww, line: null } : q < 0.86 ? { main: foot, crown: wc, line: wc, tube: c < 0.5 ? wc : null } : { main: foot, end: { c: a < 0.5 ? wc : ww, k: 0.75, L: Math.min(30, T * 0.3), y0: y1, m: 1 }, crown: wc, line: wc };
    };
    // big letters near a tower's top on the faces that look at the circuit
    const topSign = (tops, y, rc) => { const [p] = tops[tops.length - 1], n = p.length; let best = null, bs = -1e9; for (let i = 0; i < n; i++) { const e = edge(p[i], p[(i + 1) % n]), m = at(e, e.len / 2, 0, 0), s = e.len > 9 ? (face2 ? (face2[0] - m[0]) * e.nw[0] + (face2[1] - m[2]) * e.nw[2] : e.n[1] * 50) * 0.02 + Math.min(e.len, 40) * 0.1 : -1e9; if (s > bs) { bs = s; best = e; } } if (!best) return; const mid = tops.mid && best.len > 40, um = best.len * (mid ? 0.25 : 0.5), w = Math.min(best.len * (mid ? 0.4 : 0.8), 34), h = w / 4; // (mid: a pier stands before the middle, the sign goes beside it)
      plain(best, um - w / 2 - 0.6, um + w / 2 + 0.6, y - h * 0.15, y + h * 1.1, 0.3, L.B1[0], 3, DARK); board(best, um, y, w, h, 0.45, rc); };

    // ---- what stands where ----
    // (which light a tower burns: the kind its town is furthest short of, not the one its neighbours have, and never gold by gold; a low
    // house takes any but gold)
    const LT0 = LIGHT[city], lit = LT0.map(() => 0); let nLit = 0;
    const lightOf = (near, x, me) => { const gold = placed.some(p => p !== me && p.li === 0 && (p.x - me.x) ** 2 + (p.z - me.z) ** 2 < Math.max(260, p.s + me.s + 60) ** 2); if (!me.tall) return 1 + Math.floor(x * (LT0.length - 2)); let b = LT0.length - 1, bs = -1e9; nLit++; LT0.forEach((q, i) => { const by = near.some(p => p.li === i), v = q[0] * nLit - lit[i] + 0.6 * ((x * 7.13 + i * 0.381) % 1) - (i ? (by ? 0.7 : 0) : gold ? 1e6 : 0); if (v > bs) { bs = v; b = i; } }); lit[b]++; return b; };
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
    // (the landmarks' plots: wide ones by the road that much of the lap looks at, far from each other. On its own the wheel, the drum
    // and the mast stand on a low hall)
    { const got = [], near2 = (q, R) => { let n = 0; for (let i = 0; i < LP.length; i += 2) if ((LP[i] - q.x) ** 2 + (LP[i + 1] - q.z) ** 2 < R * R) n++; return n; };
      // (how many places of the lap have it in view ahead, nothing high enough standing between)
      const inView = (q, H) => { const B = rows.filter(p => p !== q && p.use !== 'yard' && (p.x - q.x) ** 2 + (p.z - q.z) ** 2 < 220000), m = LP.length; let n = 0;
        for (let i = 0; i < m; i += 4) { const x = LP[i], z = LP[i + 1], hx = LP[(i + 2) % m] - x, hz = LP[(i + 3) % m] - z, dx = q.x - x, dz = q.z - z, d = Math.hypot(dx, dz); if (d < 60 || d > 460 || (hx * dx + hz * dz) < 0.84 * d * Math.hypot(hx, hz)) continue;
          if (!B.some(p => { const t = ((p.x - x) * dx + (p.z - z) * dz) / (d * d); return t > 0.03 && t < 1 && p.h > H * 0.62 * t + 2 && Math.abs((p.x - x) * dz - (p.z - z) * dx) < d * 0.42 * (p.w + p.d) / 2; })) n++; } return n; };
      for (const [m, H, w0, ap] of dry ? [['wheel', 110, 84, 700], ['led', 48, 76, 700]] : [['needle', 150, 34, 400], ['garden', 30, 42, 400]]) {
        const C2 = []; rows.forEach((q, i) => { const w = Math.min(q.w, q.d); if (!q.lm && !q.kin && !q.form && q.use !== 'yard' && q.near >= 5 && q.near <= 260 && w >= w0 && !got.some(g => (g.x - q.x) ** 2 + (g.z - q.z) ** 2 < ap * ap)) C2.push([Math.min(w, 120) * 0.3 + near2(q, 420) * 0.6, i]); });
        let b = -1, bs = -1e9; C2.sort((p, q) => q[0] - p[0]); for (const [k, i] of C2.slice(0, 60)) { const v = k * 0.3 + inView(rows[i], H) * 4 - Math.abs(rows[i].near - 40) * 0.1; if (v > bs) { bs = v; b = i; } }
        if (b >= 0) { got.push(rows[b]); (stats.lm = stats.lm || []).push([m, Math.round(rows[b].x), Math.round(rows[b].z), inView(rows[b], H)]); rows[b] = Object.assign({}, rows[b], { lm: m, use: 'mall', h: 10 }); } }
      if (list[0].lm) for (const q of rows) if (q.lm) q.use = 'mall'; }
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
      const T2 = dry ? [1, 3, 5, 6, 3, 4, 7] : [1, 2, 6, 7, 4, 1, 0], ST = h > 34 ? (use === 'office' ? (dry ? ['box', 'sail', 'tier', 'cham', 'twin', 'lean', 'round'] : ['box', 'sail', 'tier', 'round', 'step', 'cham', 'twin', 'lean', 'sail']) : use === 'flats' ? ['slab', 'twin', 'step', 'pier'] : dry ? ['arc', 'Y', 'pier', 'mans', 'drum', 'lean', 'twin', 'step', 'mans'] : ['slab', 'sail', 'twin', 'tier', 'arc', 'drum', 'pier']) : ['box'];
      for (let t = 0; t < 8; t++) { ci = Math.floor(r() * pal.length); ti = T2[Math.floor(r() * T2.length)]; sty = ST[Math.floor(r() * ST.length)]; if (!near.some(q => q.ci === ci || (q.sty === sty && (t < 5 || q.ti === ti)))) break; } // (no form twice among neighbours, if it can be had)
      if (it.form) sty = it.form; // (a plot may ask for a form: tests)
      if (it.kin) { if (it.kin.ci == null) it.kin.ci = ci; else if (use === 'mall' || r() < 0.5) ci = it.kin.ci; }
      placed.push({ x: it.x, z: it.z, s: Math.max(w, d) / 2, tall: h > 24 && use !== 'mall' && use !== 'carpark' && use !== 'site' && use !== 'civic', ci, ti, sty }); const kc = 0.9 + r() * 0.16, col = pal[ci].map(v => v * kc), pc = r() < 0.5 ? col.map(v => Math.min(0.7, v * 1.15)) : dry ? BRONZE : STEEL, w0 = Math.floor(r() * WASH[city].length), rl = U.rng((it.seed | 0) * 17 + 3), li = lightOf(near, rl(), placed[placed.length - 1]), LI = LT0[li], dim = !LI[1], pale = PALE[city][li % PALE[city].length], ww = LI[1] || pale, wc = LI[2] || (dry ? pale : WASH[city][w0]); Object.assign(placed[placed.length - 1], { li, wc: li > 1 && LI[2] }); // (rl: a house's lamps, thrown apart from its shape)
      const m = Math.min(1, w * 0.04), a = -w / 2 + m, b = w / 2 - m, c = -d / 2 + m, e0 = d / 2 - m, W = b - a, D = e0 - c, sh0 = r() < (dry ? 0.25 : 0.1) ? 0 : r() < (dry ? 0.7 : 0.6) ? 1 : 2, share = lite ? 1 : sh0; // (drawn on Low too, or everything after it falls out otherwise there)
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
      if (it.lm === 'garden') { garden(a, b, c, e0); continue; }
      if ((use === 'hotel' || use === 'casino' || use === 'office' || use === 'flats') && h > 24 && Math.min(W, D) > 13) {
        const small = Math.min(W, D) < 26 || W * D < 1100, gf = use === 'flats' ? 5 : 6, ph = small ? gf + 4 : clamp((use === 'casino' ? 15 : 10) + r() * 9, gf + 4, h * 0.4), pt = gf + Math.max(4, Math.round((ph - gf) / 4) * 4) + 0.7;
        // the podium's upper floors: car decks, stone and glass, metal with screens
        const pk = r(), pcol = r() < 0.5 ? col : pal[(ci + 3) % pal.length], uk = use === 'flats' ? 0 : pk < 0.3 ? 0 : pk < 0.62 ? 1 : 2, lets = use === 'hotel' || use === 'casino' ? letter() : null; wash = null;
        const upW = dry && use !== 'office' ? { c: rl() < 0.5 && li > 1 ? wc : pale, k: 0.7 + 0.2 * rl(), L: 4 + 4 * rl(), y0: gf + 0.7 } : null;
        const lq = rl(), led = lq < (dry ? 0.7 : 0.35) ? { c: lq < 0.45 ? wc : ww, k: 0.8, L: 3, y0: gf + 0.7, p: lq < 0.25 ? 3 : 6, m: 8 } : null; // (lines of light along a car deck's floors)
        const es = podium(a, b, c, e0, gf, pt, { rec: small ? [0, 0, 0, 0] : recF(dry ? 0.75 : 0.7), lobby: use === 'flats' ? -1 : lp, mix: use === 'office' ? 0.25 : dry ? 0.12 : 0.35, col: pcol, cc: r() < 0.5 ? [0.3, 0.28, 0.26] : pcol, fc: r() < 0.4 ? DARK : pc, up: (i, e, st) => uk === 0 ? { s: 'C', col: pcol, room: 3, share: 3, wash: led } : uk === 1 ? { s: era === 2 ? 'G0' : 'G3', col: pcol, tint: ti, share: 2, room: 0, fin: st ? 6 : 0, wash: upW } : { blank: r() < 0.5 ? L.B1 : dry ? L.B2 : L.B3, col: pcol, wash: upW || { c: pale, k: 0.4, L: 5, y0: gf + 0.7 } } });
        for (let i = 0; i < 4; i++) if (road[i] && es[i].len > 18) {
          const e = es[i], ph2 = pt - gf - 1.6; if (dry && use !== 'office' && r() < (i === 0 ? 0.95 : 0.5)) { const sh = Math.min(ph2, e.len * 0.22), sw = sh * 2, u = e.len * (0.25 + r() * 0.5); screen(e, uk === 2 ? e.len - sw / 2 - 1 : clamp(u, sw / 2 + 1, e.len - sw / 2 - 1), gf + 1.2, sw, sh, SG.screen(cnt('S', 8))); const lw = uk === 2 ? Math.min(e.len * 0.4, 20) : Math.min(e.len - sw - 6, 22); if ((uk === 2 ? e.len > sw + lw + 8 : e.len > sw + 24) && lets) { const lu = uk === 2 ? e.len - sw - lw / 2 - 2.6 : u > e.len / 2 ? lw / 2 + 2 : e.len - lw / 2 - 2; words(e, lu, gf + 1.4 + Math.max(0, ph2 - lw / 4) / 2, lw, lets, uk > 0); } }
          else if (lets || r() < 0.35) { const lw = Math.min(e.len * 0.4, 16); words(e, uk === 2 ? e.len - lw / 2 - 1.2 : e.len * (0.3 + 0.4 * r()), gf + 1.4, lw, lets || letter(), uk > 0); }
          if (!dry && uk !== 2 && r() < 0.8) hedge(e, 0.5, e.len - 0.5, pt + 0.6, 0.0, 1.6); if (dry && uk && r() < 0.5) { glow(e, 0, e.len, pt + 0.75, pt + 1.0, 0.18, wc); }
        }
        // the tower, set back from the streets, its long side to the front
        const ins = small ? 0.6 : clamp(Math.min(W, D) * 0.1, 2.5, 9), TT = use === 'office' ? 46 : 24, TK = { arc: TT * 2, drum: 46, sail: 30, tier: 36, lean: 27 }[sty] || TT; let ta = a + ins, tb = b - ins, tc = c + ins, td = e0 - ins; const TW = tb - ta, TD = td - tc;
        if (use !== 'office' && sty !== 'Y') { if (TW >= TD) { const t = Math.min(TD, TK), q = tc + (TD - t) * (r() < 0.6 ? 0.25 : r()); tc = q; td = q + t; } else { const t = Math.min(TW, TK), q = ta + (TW - t) * r(); ta = q; tb = q + t; } if (sty !== 'arc' && Math.max(tb - ta, td - tc) > 120) { if (tb - ta > 120) { ta += (tb - ta - 120) / 2; tb = ta + 120; } } }
        else if (use === 'office') { if (TW > 58) { const q = (TW - 58) * r(); ta += q; tb = ta + 58; } if (TD > 50) { const q = (TD - 50) * r(); tc += q; td = tc + 50; } }
        const hw = dry && (use === 'hotel' || use === 'casino'); r(); r(); r(); const TH = h - pt, LT = lamps(rl, use, TH, pt, h, ww, wc); if (dim) LT.main = LT.end = LT.crown = LT.line = LT.tube = null;
        // (one tower in four of the bay wears its own strong colour: up its ends from the podium, on its crown and along its edges)
        const hue4 = !dry && h > 45 ? ((it.seed | 0) * 0.6180339887 % 1 + 1) % 1 : 1; if (hue4 < 0.27) { const c4 = [[0.3, 0.06, 1], [0.02, 0.62, 0.8], [0.08, 0.16, 1], [0.95, 0.05, 0.42], [0.02, 0.75, 0.42]][Math.floor(hue4 / 0.054)]; LT.end = { c: c4, k: 1, L: clamp(TH * 0.16, 7, 20), y0: pt, m: 16, H: TH }; LT.crown = LT.line = LT.tube = c4; if (hue4 < 0.16) LT.main = { c: c4, k: 0.95, L: clamp(TH * 0.14, 6, 16), y0: pt, m: 20, H: TH }; }
        // (every other tower without lamps of its own shows its walls in the light of the town, up to a lit line round its roof)
        if (!LT.main && ((it.seed | 0) * 0.7548777 % 1 + 1) % 1 < 0.5) { LT.main = { c: pale, k: 0.012, L: 120, y0: pt, m: 2 }; LT.line = LT.line || pale; } wash = LT.main; const shH = r() < 0.25 ? 0 : 1;
        let k; const f = r();
        if (use === 'office') k = era === 2 ? { s: f < 0.6 ? 'G0' : 'G1', col: f < 0.3 ? DARK : pc, tint: ti, share, fin: r() < 0.35 ? 6 : 0, fc: r() < 0.5 ? WHITE : STEEL } : era === 1 ? { s: f < 0.5 ? 'G3' : f < 0.75 ? 'PO' : 'G0', col, tint: ti, share, dep: 0.25 } : { s: f < 0.7 ? 'G2' : 'PO', col, tint: 4, share, ledge: r() < 0.5, dep: 0.25 };
        else if (use === 'flats') k = r() < 0.6 ? { s: 'F', bal: [0, 2, 1, 0][Math.floor(r() * 4)], col, tint: 0, share: 1, end: { s: 'F', bal: null } } : { s: 'F', col, tint: 0, share: 1, dep: 0.2, end: { blank: L.B0 } };
        else k = era === 2 && (!dry || f < 0.45) ? { s: 'HG', col: f < (dry ? 0.15 : 0.5) ? DARK : pc, tint: ti, share: dry ? shH : share, room: 1, end: f < 0.5 ? { blank: L.B1, col: pc } : {} } : f < 0.4 ? { s: 'H', bal: f < 0.2 ? 0 : 1, col, tint: 0, share: dry ? shH : 1, end: { blank: era ? L.B2 : L.B0, bal: null } } : { s: 'H', col, tint: dry ? [3, 5, 4, 3][Math.floor(r() * 4)] : 4, share: dry ? shH : share, dep: 0.15, fin: r() < 0.5 ? 8 : 0, end: { blank: era ? L.B2 : L.B0, fin: 0 } };
        // (a grand hotel is a stone wall with windows in it, not a grid of glass: that is what its lamps light)
        if (dry && use !== 'office' && use !== 'flats' && k.bal == null && (sty === 'mans' || sty === 'tier' || k.s === 'H' && rl() < 0.6)) Object.assign(k, { s: 'HP', dep: 0.25, fin: 0 });
        k.pc = pc; k.ww = ww; k.wc = wc; k.edge = !dry && rl() < 0.6 || rl() < 0.3 ? (dry ? wc : rl() < 0.6 ? [0.15, 0.1, 0.85] : wc.map(v => v * 0.8)) : null; if (LT.end) k.end = Object.assign({ blank: L.B1, col: pc, bal: null, fin: 0 }, k.end, { wash: LT.end });
        // (one tower in three of the bay has a garden floor half way up, open and lit)
        const gd = !dry && h > 70 && r() < 0.4 && ['box', 'slab', 'round', 'twin', 'cham', 'arc'].includes(sty) ? Math.round((h - pt) * (0.35 + r() * 0.3) / 4) * 4 + pt : 0; let tops;
        if (gd) { tower(ta, tb, tc, td, pt, gd, k, 'box'); const q = 3; const p = rectP(ta + q, tb - q, tc + q, td - q); prism(p, gd, gd + 8, { skin: Object.assign({}, k, { s: 'G1', bal: null, fin: 0, share: 3, room: 2 }), par: 0, roof: null, col }); const op = rectP(ta + 1, tb - 1, tc + 1, td - 1); for (let i = 0; i < 4; i++) { const e = edge(op[i], op[(i + 1) % 4]); hedge(e, 1, e.len - 1, gd + 1, -0.6, 2.6); level2(e, 0, e.len, gd + 8, -3, 0, false, L.soffit, 3, WHITE, 0.5); if (lod < 2) for (let u = 3; u < e.len; u += 9) { plain(e, u - 0.4, u + 0.4, gd, gd + 8, -0.4, L.T0, 3, col); cheek(e, u + 0.4, gd, gd + 8, -1.2, -0.4, 1, L.T0, 3, col); cheek(e, u - 0.4, gd, gd + 8, -1.2, -0.4, -1, L.T0, 3, col); } } tops = tower(ta, tb, tc, td, gd + 8, h, k, 'box'); }
        else tops = tower(ta, tb, tc, td, pt, h, k, sty);
        r(); if (!tops.plain) crown(tops, k, LT.crown, tops.loft ? null : LT.line);
        { const [p, y] = tops[tops.length - 1], hi = it.base + h; if (hi > (dry ? 62 : 84) && rl() < 0.8) { const n = p.length, m = hi > 130 && !lite ? 4 : 2, y1 = y + 1.9; for (let i = 0; i < m; i++) { const q = p[Math.floor((i + 0.5) * n / m) % n]; beac.push(...Wd(q[0] * 0.98, y1, q[1] * 0.98)); } } }
        if (LT.tube && !tops.loft && !tops.sign) { const [p, y] = tops[tops.length - 1], c = LT.tube, n = p.length, y00 = gd ? gd + 8 : pt; let k = 0; for (let i = 0; i < n && k < 8; i++) { const e = edge(p[i], p[(i + 1) % n]), q = edge(p[(i + n - 1) % n], p[i]); if (e.len > 5 && e.t[0] * q.t[0] + e.t[1] * q.t[1] < 0.5) { k++; tubeUp(e, 0.3, y00, y, c); } } }
        if (hw || r() < 0.5) topSign(tops, tops.loft ? h + 1.6 : tops.sign ? h + tops.sign : h - Math.min(tops.L * 0.2, 9) - 1, lets || letter());
        if (hw && r() < 0.45 && road[0]) { const e = es[0], u = r() < 0.5 ? 2 : e.len - 2; if (!(e.sp || []).some((v, i) => i % 2 === 0 && u > v && u < e.sp[i + 1])) blade(e, u, 5.5 + gf * 0.2, 2.6, Math.min(pt + 6, 15), SG.blade(cnt('B', 8))); }
        if (use !== 'flats') for (let i = 0; i < 4; i++) if (road[i]) street(es[i], gf - 0.6, pt, rl);
        if (!small) { const no = [ta, tb, tc, td], P = hw && rr() < 0.7 ? pool(a, b, c, e0, pt, no) : null; roofKit(a, b, c, e0, pt, P ? [Math.min(ta, P[0]), Math.max(tb, P[1]), Math.min(tc, P[2]), Math.max(td, P[3])] : no, 'pod'); }
      } else if (use === 'carpark') {
        const rl0 = rl(), gf = 5, n = Math.max(1, Math.round((h - gf - 0.7) / 3)), top = gf + 0.7 + n * 3, cp = r() < 0.5 ? col : CONC, es = podium(a, b, c, e0, gf, top, { deck: true, rec: [0, 0, 0, 0], lobby: -1, col: cp, fc: pc, up: () => ({ s: 'C', col: cp, room: 3, share: 3, wash: rl0 < (dry ? 0.65 : 0.3) ? { c: wc, k: 0.8, L: 3, y0: gf + 0.7, p: rl0 < 0.3 ? 3 : 6, m: 8 } : null }) }); for (let i = 0; i < 4; i++) if (road[i]) street(es[i], gf - 0.4, top, rl);
        if (dry && lod < 2) for (let i = 0; i < 4; i++) if (road[i] && es[i].len > 44) { const e = es[i], h2 = Math.min(top - gf - 1.6, 9), u = e.len * (i % 2 ? 0.78 : 0.2); if (h2 > 4) screen(e, clamp(u, h2 + 1, e.len - h2 - 1), gf + 1.2, h2 * 2, h2, SG.screen(cnt('S', 8))); }
        const s = 5.5, sx = r() < 0.5 ? a : b - s; box(sx, sx + s, e0 - s, e0 + 0.4, 0, top + 4, L.B0[0], cp, L.roof); { const e = edge([sx, e0 + 0.4], [sx + s, e0 + 0.4]); cells(e, 1, s - 1, 3, top + 3, 0.02, [L.G1[0], 1], 3.5, 3, { col: STEEL, room: 2, share: 3 }); }
        if (es[0].len > 14) board(es[0], es[0].len / 2, top - 2.4, 10, 2.5, 0.5, letter()); if (lod < 2) for (let i = 0; i < 5; i++) { const x = a + 6 + r() * (W - 12), z = c + 6 + r() * (D - 12); box(x - 0.1, x + 0.1, z - 0.1, z + 0.1, top, top + 5, L.T0, STEEL); }
        // (long shades over the top deck's bays, on some)
        if (lod < 2 && dry && W > 26 && D > 26 && rr() < 0.6) { const n = Math.min(lod ? 3 : 5, Math.floor((D - 14) / 11)), dk = rr() < 0.5 ? [0.05, 0.06, 0.1] : [0.6, 0.58, 0.53]; for (let i = 0; i < n; i++) { const z = c + 5 + i * (D - 15) / n; box(a + 7, b - 7, z, z + 5, top + 2.7, top + 2.95, L.T0, dk, L.B3[0]); if (lod < 1) for (let x = a + 9; x < b - 8; x += 9) box(x - 0.09, x + 0.09, z + 2.4, z + 2.6, top, top + 2.7, L.T0, STEEL); } }
      } else if (use === 'site') {
        const n = Math.max(2, Math.round(h * 0.72 / 3.6)), y = n * 3.6, q = 3, p = rectP(a + q, b - q, c + q, e0 - q); prism(p, 0, y, { skin: { s: 'site', col: CONC, share: 0, room: 5, wash: { c: [1, 0.93, 0.8], k: 0.55, L: 7, y0: 2.7, p: 10.8 } }, par: 0, col: CONC }); const cx = (a + b) / 2, cz = (c + e0) / 2; box(cx - 4, cx + 4, cz - 4, cz + 4, y, y + 6, L.B0[0], CONC);
        const po = rectP(a, b, c, e0); for (let i = 0; i < 4; i++) { const e = edge(po[i], po[(i + 1) % 4]); plain(e, 0, e.len, 0, 2.6, 0, L.B3[0], 3, [0.5, 0.52, 0.53]); if (road[i]) for (let u = 8; u < e.len - 5; u += 14) board(e, u, 0.5, 4, 2, 0.06, SG.spons(cnt('P', 8)), dry ? 0 : 1); }
        const X = a + 4, Z = c + 4, y1 = Math.max(h + 8, y + 16); box(X - 0.9, X + 0.9, Z - 0.9, Z + 0.9, 0, y1, L.site[0], [0.62, 0.42, 0.08]); const jl = Math.min(34, W * 0.9); box(X - 9, X + jl, Z - 0.6, Z + 0.6, y1, y1 + 1.3, L.V[0], [0.62, 0.42, 0.08]); box(X - 9, X - 6, Z - 1, Z + 1, y1 - 2.4, y1, L.B0[0], CONC); box(X - 0.4, X + 0.4, Z - 0.4, Z + 0.4, y1, y1 + 7, L.T0, [0.62, 0.42, 0.08]);
      } else if (use === 'civic') {
        const gf = 6, top = Math.max(gf + 4.7, Math.min(h, 40)), sc = era === 0 ? [0.42, 0.41, 0.38] : [0.58, 0.55, 0.49]; wash = { c: ww, k: 0.8, L: 9, y0: 0 }; podium(a, b, c, e0, gf, top, { rec: road.map((q, i) => q ? 4 : 0), lobby: era === 2 ? 2 : 1, mix: 0, col: sc, cc: sc, fc: sc, up: () => ({ s: era === 2 ? 'G0' : 'G3', col: sc, tint: 4, share: 1, fin: 4.5, fc: sc }) }); const ov = 0; box(a + 3 + ov, b - 3, c + 3, e0 - 3, top, top + 3.5, L.B2[0], sc, L.roof);
      } else {
        // shops, malls, motels and other low blocks
        const big = use === 'mall' || (use === 'casino' && h > 9), motel = use === 'hotel' || (use === 'flats') || (use === 'lowrise' && r() < (dry ? 0.35 : 0.25)), gf = big ? 6 : h < 6 ? Math.max(3.8, h - 1) : 5, fh = big ? 5 : 3.2, n = Math.max(0, Math.round((h - gf - 0.7) / fh)), top = n ? gf + 0.7 + n * fh : gf + 0.7, cl = letter(), ub = r(); lowTop = top; const lw = (dry && r() < 0.8) || rl() < 0.35 ? { c: dry && rl() < 0.45 && li > 1 ? wc : pale, k: dry ? 0.75 : 0.5, L: 3.5 + 3 * rl(), y0: gf + 0.7 } : null;
        const es = podium(a, b, c, e0, gf, top, { rec: big ? recF(0.7) : !dry && r() < 0.6 ? road.map(q => q && Math.min(W, D) > 16 ? 2.5 : 0) : [0, 0, 0, 0], lobby: big ? lp : -1, mix: big ? 0.5 : 0, col, cc: r() < 0.5 ? col : WHITE, fc: r() < 0.35 ? DARK : pc, up: (i, e, st) => big ? (st && ub < 0.55 ? { s: 'G0', col: pc, tint: ti, share: 3, room: 2, fin: 6, wash: lw } : { blank: ub < 0.3 ? L.B1 : ub < 0.7 ? L.B3 : L.B2, col, wash: lw }) : motel ? { s: 'H', bal: r() < 0.6 ? 1 : 2, col, tint: 0, share: 1, wash: null } : ub < 0.35 ? { s: 'G2', col, tint: 4, share: 1, dep: 0.2, wash: lw } : ub < 0.75 ? { s: 'P', col, tint: 0, share: 1, room: 4, dep: 0.25, wash: lw } : { s: 'G3', col, tint: ti, share: 1, wash: lw } });
        for (let i = 0; i < 4; i++) if (road[i] && es[i].len > 9) { const e = es[i];
          if (big) { const bl = ub >= 0.55, sh = Math.min(top - gf - 1.6, e.len * 0.2), l2 = Math.min(e.len * 0.4, 18), sc = sh > 2.5 && (r() < 0.8 || bl), us = bl ? e.len - sh - 1 : clamp(e.len * (0.2 + 0.6 * r()), sh + 1, e.len - sh - 1); if (sc) screen(e, us, gf + 1.2, sh * 2, sh, SG.screen(cnt('S', 8))); if (!sc || e.len > sh * 2 + l2 + 6) words(e, bl ? e.len - (sc ? sh * 2 + 2 : 0.6) - l2 / 2 - 0.6 : us > e.len / 2 ? l2 / 2 + 1.5 : e.len - l2 / 2 - 1.5, top - l2 / 4 - 0.8, l2, cl, 1); }
          else if (r() < 0.55) { const l2 = Math.min(e.len * 0.6, 11); if (r() < 0.5 || top < gf + 2) { plain(e, e.len / 2 - l2 / 2 - 0.3, e.len / 2 + l2 / 2 + 0.3, top + 0.9, top + 1.1 + l2 / 4 + 0.2, 0.05, L.B3[0], 3, pc); board(e, e.len / 2, top + 1.05, l2, l2 / 4, 0.2, i ? letter() : cl); } else board(e, e.len / 2, gf + 0.9, l2 * 0.8, l2 * 0.2, 0.45, cl); }
          else if (r() < 0.6 && top > 9) blade(e, 1.2 + r() * (e.len - 2.4), 5.3, 1.6, Math.min(6.4, top - 4), SG.blade(cnt('B', 8))); if (!dry && r() < 0.4) hedge(e, 0.4, e.len - 0.4, top + 0.5, 0.05, 1.3); if (dry && r() < 0.35) glow(e, 0, e.len, top + 0.8, top + 1.0, 0.17, wc); }
        if (big || !motel) for (let i = 0; i < 4; i++) if (road[i]) street(es[i], gf - 0.6, top, rl);
        // a hoarding on some low roofs
        if (r() < (dry ? 0.3 : 0.15) && W > 12 && face2) { const e = es[0], u = e.len / 2, y = top + 2.4; for (const s of [-4, 0, 4]) box(a + u + s - 0.15, a + u + s + 0.15, e0 - 2.4, e0 - 2.1, top, y + 5.4, L.T0, STEEL); screen(e, u, y, 10.5, 5.25, r() < 0.5 ? SG.screen(cnt('S', 8)) : SG.spons(cnt('P', 8)), -1.6); }
      }
      if (it.lm) { const cx = (a + b) / 2, cz = (c + e0) / 2, q = Math.min(W, D) / 2; if (it.lm === 'wheel') wheel(cx, cz, lowTop, Math.min(52, q * 0.98)); else if (it.lm === 'led') drum(cx, cz, lowTop, Math.min(40, q - 4), Math.min(34, q * 0.8)); else needle(cx, cz, lowTop, Math.min(11, q * 0.55), 142); }
      else if (lowTop && (use === 'mall' || use === 'casino' || use === 'civic') && Math.min(W, D) > 30 && lod < 2 && rl() < 0.65) { const al = W >= D, L2 = Math.max(W, D), T2 = Math.min(W, D), v = Math.min(T2 * 0.3, 15), s = T2 * (rl() - 0.5) * 0.2, m = al ? (c + e0) / 2 + s : (a + b) / 2 + s, u0 = (al ? a : c) + L2 * 0.08, u1 = (al ? b : e0) - L2 * 0.08, q = al ? [u0, u1, m - v, m + v] : [m - v, m + v, u0, u1]; vault(q[0], q[1], q[2], q[3], lowTop + 1, v * 0.85, dry ? 7 : 2, { c: ww, k: 0.8, L: 14, y0: lowTop + 1 }); roofKit(a, b, c, e0, lowTop, q, use); }
      else if (lowTop) { plant(a + 1, b - 1, c + 1, e0 - 1, lowTop, 1, W * D > 500 && W > 14 && D > 14); roofKit(a, b, c, e0, lowTop, W * D > 500 ? [(a + b) / 2 - 7, (a + b) / 2 + 7, (c + e0) / 2 - 5.5, (c + e0) / 2 + 5.5] : null, use); }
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
    for (const m of extra) o.root.add(m);
    C.halos(halo, o.root, lite); C.beacons(beac, o.root); if (o.tr && o.tr.gen2 && o.tr.gen2.big) o.tr.gen2.big.lights = lights;
    for (const m of out) { m.name = m.userData.city ? 'bigHouses' : m.userData.shadowProxy ? 'bigHulls' : 'bigSigns'; if (lite && m.userData.city) m.onBeforeRender = C.envHook; o.root.add(m); }
    C.stats = Object.assign(stats, { lit, chunks: chunks.size, signs: signs.size, halos: halo.length, lights: lights.length, beacons: beac.length / 3, hulls: hulls.size, ms: Math.round(performance.now() - t0), MB: +(stats.q * 4 * 44 / 1048576).toFixed(1) });
    return out;
  };
  F1.BigCity = C;
})(typeof window !== 'undefined' ? window : globalThis);
