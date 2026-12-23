// The city round a town circuit (2026-12-18, owner: "for the circuits set in cities I want more buildings and
// structures in the background", under a millisecond of the GPU). The streets beside the lap are the town's
// own (render3d's town block); past them the land was bare up to the hills. This fills it as a real city
// goes on: blocks of flats and offices on street grids turned to the slope (along the contours on a hillside,
// as Monaco's are), a district of towers, churches with domes and bell towers, cranes over building sites,
// a motorway on viaducts across the hill, the coast's port with its sheds, containers and gantry cranes,
// yachts at anchor off the town, and the plant, tanks and aerials on the roofs; the far suburbs thin out
// up the hills and along the coast. By region: the Riviera's stucco and tiles, a North American city's
// brick and glass towers round its downtown, Sao Paulo's sea of concrete towers, a Gulf corniche, Baku.
//
// How it is drawn: no textures at all. Every face carries its colour, its place on the facade in metres
// (along, up), the building's seed and a style, and the one shader draws the windows from those: floors and
// bays as box-filtered pulses (so far off they fade to the facade's mean, no shimmer), glass that mirrors
// the sky, shutters, shopfronts at street level, a sun glint on the towers, and at night lit windows (a
// share per style, warm and cool), shops and a warm glow at the foot of the walls, red lights on the
// towers and cranes. Lit as the backdrop's hills are (the same uniforms: sun, sky, haze and fog), so the
// city sits in the same air. No shadows cast or received. Merged into a few meshes per sector and band
// round the circuit (frustum culled), built once at load, nothing done per frame on the CPU.
//   F1.R3Skyline.buildG(tr, root, { W2, gfx, tvCams })  (a generator: yields while it builds)
//   F1.R3Skyline.set(root, on)                           show or hide it (tests)
(function (G) {
  'use strict';
  const F1 = G.F1, THREE = G.THREE;
  if (!F1 || !THREE) return;
  const R = {};

  // ---------- regions ----------
  // walls, flat roofs, tiled roofs (share), shutters, glass, office stone; floors of the ordinary blocks; the
  // towers' share and floors; the style numbers the shader knows (1 stucco flats, 2 office bands, 3 glass,
  // 4 brick, 5 concrete tower, 6 villa, 7 shed, 8 stone)
  const REG = {
    riviera: {
      wall: ['#d9d0be', '#dcd6c8', '#cfc0a2', '#dedad0', '#c6b18e', '#cdb79c', '#d6c8ae', '#c4a487', '#d8d2c5', '#cbc1ae', '#b7ab96', '#dcd4c0', '#cfc4b3', '#c09a84'],
      flat: ['#cfc8bb', '#bdb5a8', '#d7d1c5', '#a9a399', '#c4bcae'], tile: ['#a5664a', '#9a5f48', '#b0735a', '#8f5d4a', '#a87058', '#986452', '#b27a5c'], tileK: 0.55,
      glass: ['#58798a', '#3a4d5a', '#8ea2ad', '#6b8088', '#4e6470'], office: ['#e3ded3', '#d2cdc2', '#ece7dc', '#c8c2b6'],
      floors: [4, 9], tower: 0.06, towerF: [14, 42], aptStyle: 1, villa: 1, villaWall: ['#f2e8d6', '#ead6b4', '#f4ece0', '#e6c9a2', '#e9dcc8'],
      church: 'dome', crane: '#d9b21f', R: 6500, hillTop: 800, grid: 0,
    },
    nam: {
      wall: ['#8a4b3a', '#9b5a44', '#7c4636', '#a0644c', '#b08a6a', '#c9b9a0', '#d8cfc0', '#6f4a3c', '#9e8f7c', '#b9a48a'],
      flat: ['#57595c', '#6a6b6d', '#4c4e52', '#77777a'], tile: ['#4a4d52', '#55504c'], tileK: 0.12,
      glass: ['#4d6a80', '#2c3b48', '#7d93a3', '#5b6f7a', '#3d5566', '#8aa0ad'], office: ['#cfcbc2', '#b9b5ad', '#a7a39b', '#dcd8cf'],
      floors: [3, 7], tower: 0.03, towerF: [18, 62], aptStyle: 4, villa: 0, church: 'spire', crane: '#d9541f', R: 9000, hillTop: 260, grid: 1,
      downtown: { th: 3.32, r: 3100, rad: 1100, towers: 0.75 },   // (Montreal's downtown under Mount Royal, west across the river)
    },
    brazil: {
      wall: ['#e8e4dc', '#d9d4ca', '#cfc8bb', '#ece6d6', '#bdb8ae', '#d8cdb8', '#c7bca8', '#a9a59c', '#e6d9c2', '#c9c2b4'],
      flat: ['#8f8c86', '#a19d95', '#7b7873', '#b3aea5'], tile: ['#9c5a3c', '#a8663f', '#8a5038'], tileK: 0.3,
      glass: ['#506d7d', '#36464f', '#7f95a0'], office: ['#d8d4cc', '#c4c0b8'],
      floors: [2, 4], tower: 0.38, towerF: [11, 30], aptStyle: 5, lowStyle: 8, villa: 0, church: 'spire', crane: '#e0c020', R: 12000, hillTop: 400, grid: 0,
      downtown: { th: -1.57, r: 11500, rad: 1700, towers: 0.9 },  // (Sao Paulo's centre and Paulista, far to the north)
    },
    gulf: {
      wall: ['#e9e1d0', '#efe7d6', '#ddd2bb', '#f2ede2', '#d8c9ac', '#e4dccb'], flat: ['#d8cfbd', '#cfc5b0', '#e0d8c8'], tile: ['#d8cfbd'], tileK: 0,
      glass: ['#4f7488', '#2f4656', '#88a4b2', '#5f8796'], office: ['#ece6da', '#d9d2c3'],
      floors: [2, 6], tower: 0.1, towerF: [18, 60], aptStyle: 8, villa: 0, church: 'minaret', crane: '#e0c020', R: 9000, hillTop: 200, grid: 1,
    },
    caspian: {
      wall: ['#d9c7a2', '#e2d3b2', '#cdb68c', '#e9dfc8', '#c9ae86', '#ddd0b8'], flat: ['#bdb4a4', '#a9a092', '#c9c0b0'], tile: ['#8d6a52', '#7b5d48'], tileK: 0.15,
      glass: ['#4d6c80', '#2d3e4c', '#7f98a8'], office: ['#ddd5c4', '#cbc2b0'],
      floors: [3, 8], tower: 0.06, towerF: [14, 40], aptStyle: 8, villa: 0, church: 'minaret', crane: '#e0c020', R: 8000, hillTop: 260, grid: 0,
    },
    // (a generic southern European city: Milan past Monza, Barcelona past Montmelo; stucco and stone, tiled
    // roofs, the newer towers of a business district)
    euro: {
      wall: ['#e6d6b8', '#dcc8a4', '#efe3cc', '#d2b48e', '#e8d2b0', '#c9ad8a', '#ebe0cc', '#d8c3a5', '#bfa385', '#e2cdb5'],
      flat: ['#bdb5a8', '#a9a399', '#c9c2b4', '#9d978d'], tile: ['#a5664a', '#9a5f48', '#b0735a', '#8f5d4a'], tileK: 0.45,
      glass: ['#56798c', '#384c5a', '#8aa0ad', '#61808e'], office: ['#e3ded3', '#d2cdc2', '#c8c2b6'],
      floors: [4, 8], tower: 0.02, towerF: [16, 48], aptStyle: 1, villa: 0, church: 'dome', crane: '#d9b21f', R: 12500, hillTop: 300, grid: 0,
    },
    // (a northern European city: brick terraces, grey slate, flat roofed blocks of flats)
    euroN: {
      wall: ['#8a4b3a', '#9b5b44', '#7b4636', '#a8705a', '#c9bfae', '#d8d2c4', '#b9a58a', '#6f4a3c'],
      flat: ['#6a6b6d', '#57595c', '#7a7a7c'], tile: ['#4a4d52', '#55504c', '#3d3f44', '#6b4436'], tileK: 0.55,
      glass: ['#4d6a80', '#2c3b48', '#7d93a3'], office: ['#cfcbc2', '#b9b5ad', '#dcd8cf'],
      floors: [3, 6], tower: 0.02, towerF: [14, 40], aptStyle: 4, villa: 0, church: 'spire', crane: '#d9541f', R: 12500, hillTop: 260, grid: 1,
    },
    // (a modern Asian city: pale concrete slabs and glass, the towers close together)
    asia: {
      wall: ['#e6e3dc', '#d9d6cf', '#c9c6bf', '#b3b0a8', '#ecebe6', '#cfd2d4'], flat: ['#9fa3a6', '#8d9194', '#b3b6b8'], tile: ['#4b5560', '#3e4650'], tileK: 0.08,
      glass: ['#5a7d90', '#36505f', '#8fa9b6', '#6c8b99'], office: ['#e3e2dc', '#d0cfc8'],
      floors: [4, 12], tower: 0.12, towerF: [20, 60], aptStyle: 5, villa: 0, church: 'spire', crane: '#e0c020', R: 12500, hillTop: 300, grid: 1,
    },
  };
  // ---------- which circuits have a city, and where it stands ----------
  // mode 'town': the circuit is in the town (a street circuit; the city round its own streets);
  // 'ring': a park inside the city (Montreal's island, Interlagos): all round past the venue, the downtown the region's;
  // 'park': a park circuit with the city right past its trees on two or three sides;
  // 'far': a permanent circuit out of town with the city on the horizon in one or two directions,
  //   th (0 east, pi/2 south) toward the downtown, r its distance.
  // Not here (no city in sight, the towns ring of render3d.js is theirs): Silverstone, Spa, Zandvoort and the
  // country circuits Kestrel, Nordwald, Hakone, and the generated mountain circuits.
  const CITY = {
    varenna: { reg: 'euro', th: 1.9, r: 9000 },             // (Milan, south-south-west of Monza)
    monza: { reg: 'euro', th: 1.9, r: 9500 },
    sierra: { reg: 'euro', th: 2.36, r: 9000 },             // (Barcelona, south-west of Montmelo)
    barcelona: { reg: 'euro', th: 2.36, r: 9500 },
    rimal: { reg: 'gulf', th: -1.4, r: 9500 },              // (Manama, north of Sakhir)
    bahrain: { reg: 'gulf', th: -1.4, r: 10000 },
    lonestar: { reg: 'nam', th: -2.36, r: 10500, two: 0 },  // (Austin's downtown, north-west of the circuit)
    hungaroring: { reg: 'euro', th: 2.9, r: 11000, light: 1 }, // (Budapest, far off to the west)
  };
  const LOOKREG = { kestrel: 'euroN', varenna: 'euro', sierra: 'euro', hakone: 'asia', nordwald: 'euroN', ileverte: 'nam', bahia: 'brazil', rimal: 'gulf', lonestar: 'nam' };
  const cityOf = tr => {
    const def = tr.def || {}, id = tr.id, look = def.look || id;
    if (tr.gen2 && tr.gen2.big) return { reg: tr.gen2.big.kind === 'bay' ? 'asia' : 'gulf', mode: 'town' };
    if (tr.gen2 && tr.gen2.city) return { reg: 'riviera', mode: 'town' };
    if (def.style === 'street') return { reg: id === 'jeddah' || look === 'rimal' ? 'gulf' : id === 'baku' ? 'caspian' : 'riviera', mode: 'town' };
    if (id === 'ileverte') return { reg: 'nam', mode: 'ring' };
    if (id === 'bahia') return { reg: 'brazil', mode: 'ring' };
    if (CITY[id]) return Object.assign({ mode: 'far' }, CITY[id]);
    if (/^gen2-/.test(id)) {
      // (a generated circuit: the city's side picked from its seed)
      const s2 = def.style2 || def.style, r = F1.U.rng(((def.gen || def.seed || 1) * 2654435761) | 0), reg = LOOKREG[look] || 'euro';
      if (s2 === 'park' || s2 === 'classic') return { reg, mode: 'park', th: r() * Math.PI * 2, sides: 2 + (r() < 0.5 ? 1 : 0) };
      if (s2 === 'modern') return { reg, mode: 'far', th: r() * Math.PI * 2, r: 7000 + r() * 4000, two: r() < 0.5 ? 1 : 0 };
    }
    return null;
  };
  R.cityOf = cityOf;
  const regionOf = tr => { const c = cityOf(tr); return c ? c.reg : null;
  };
  R.regionOf = regionOf;

  // ---------- geometry: one growable vertex store per chunk ----------
  // position (3 floats), normal (3 bytes), colour (3 bytes, sRGB), aW (along, up, seed, style)
  function Store() {
    this.n = 0; this.cap = 4096; this.ni = 0; this.icap = 8192;
    this.p = new Float32Array(this.cap * 3); this.nr = new Int8Array(this.cap * 3); this.c = new Uint8Array(this.cap * 3); this.w = new Float32Array(this.cap * 4);
    this.i = new Uint32Array(this.icap);
  }
  Store.prototype.grow = function (nv, ni) {
    if (this.n + nv > this.cap) { let c = this.cap; while (this.n + nv > c) c *= 2; const g = (a, k) => { const b = new a.constructor(c * k); b.set(a); return b; }; this.p = g(this.p, 3); this.nr = g(this.nr, 3); this.c = g(this.c, 3); this.w = g(this.w, 4); this.cap = c; }
    if (this.ni + ni > this.icap) { let c = this.icap; while (this.ni + ni > c) c *= 2; const b = new Uint32Array(c); b.set(this.i); this.i = b; this.icap = c; }
  };
  Store.prototype.v = function (x, y, z, nx, ny, nz, cr, u, vv, seed, st) {
    const k = this.n++;
    this.p[k * 3] = x; this.p[k * 3 + 1] = y; this.p[k * 3 + 2] = z;
    this.nr[k * 3] = Math.round(nx * 127); this.nr[k * 3 + 1] = Math.round(ny * 127); this.nr[k * 3 + 2] = Math.round(nz * 127);
    this.c[k * 3] = cr[0]; this.c[k * 3 + 1] = cr[1]; this.c[k * 3 + 2] = cr[2];
    this.w[k * 4] = u; this.w[k * 4 + 1] = vv; this.w[k * 4 + 2] = seed; this.w[k * 4 + 3] = st;
    return k;
  };
  // a quad a b c d (counter-clockwise seen from its front), flat normal, u/v per corner
  Store.prototype.quad = function (a, b, c, d, cr, uv, seed, st) {
    this.grow(4, 6);
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = d[0] - a[0], vy = d[1] - a[1], vz = d[2] - a[2];
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx; const l = Math.hypot(nx, ny, nz) || 1; nx /= l; ny /= l; nz /= l;
    const k = this.n;
    this.v(a[0], a[1], a[2], nx, ny, nz, cr, uv[0], uv[1], seed, st); this.v(b[0], b[1], b[2], nx, ny, nz, cr, uv[2], uv[3], seed, st);
    this.v(c[0], c[1], c[2], nx, ny, nz, cr, uv[4], uv[5], seed, st); this.v(d[0], d[1], d[2], nx, ny, nz, cr, uv[6], uv[7], seed, st);
    const I = this.i; let q = this.ni; I[q++] = k; I[q++] = k + 1; I[q++] = k + 2; I[q++] = k; I[q++] = k + 2; I[q++] = k + 3; this.ni = q;
  };
  Store.prototype.tri = function (a, b, c, cr, seed, st) {
    this.grow(3, 3);
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx; const l = Math.hypot(nx, ny, nz) || 1; nx /= l; ny /= l; nz /= l;
    const k = this.n;
    this.v(a[0], a[1], a[2], nx, ny, nz, cr, 0, 0, seed, st); this.v(b[0], b[1], b[2], nx, ny, nz, cr, 0, 0, seed, st); this.v(c[0], c[1], c[2], nx, ny, nz, cr, 0, 0, seed, st);
    const I = this.i; I[this.ni++] = k; I[this.ni++] = k + 1; I[this.ni++] = k + 2;
  };
  Store.prototype.geometry = function () {
    const g = new THREE.BufferGeometry(), n = this.n;
    g.setAttribute('position', new THREE.BufferAttribute(this.p.slice(0, n * 3), 3));
    g.setAttribute('normal', new THREE.BufferAttribute(this.nr.slice(0, n * 3), 3, true));
    g.setAttribute('color', new THREE.BufferAttribute(this.c.slice(0, n * 3), 3, true));
    g.setAttribute('aW', new THREE.BufferAttribute(this.w.slice(0, n * 4), 4));
    g.setIndex(new THREE.BufferAttribute(n < 65536 ? Uint16Array.from(this.i.subarray(0, this.ni)) : this.i.slice(0, this.ni), 1));
    g.computeBoundingSphere(); g.computeBoundingBox();
    return g;
  };
  const rgbOf = hex => { const v = parseInt(hex.slice(1), 16); return [(v >> 16) & 255, (v >> 8) & 255, v & 255]; };
  const shadeRGB = (c, k) => [Math.min(255, Math.round(c[0] * k)), Math.min(255, Math.round(c[1] * k)), Math.min(255, Math.round(c[2] * k))];

  // A box turned by ang (its local u along (cos, sin) on the ground plane x/z), half sizes hu, hv, from y0 (its
  // foundation, under the ground) to y1, its walls' heights counted from gy (the ground at its foot). Walls in
  // style st, the top (when top is set) plain in the roof colour. Faces seen from outside.
  function box(S, x, z, ang, hu, hv, y0, y1, gy, wc, rc, seed, st, top) {
    const ca = Math.cos(ang), sa = Math.sin(ang);
    const P = (a, b, y) => [x + ca * a - sa * b, y, z + sa * a + ca * b];
    const cs = [[-hu, -hv], [-hu, hv], [hu, hv], [hu, -hv]], L = [2 * hv, 2 * hu, 2 * hv, 2 * hu];
    let u0 = 0;
    for (let f = 0; f < 4; f++) {
      const [a0, b0] = cs[f], [a1, b1] = cs[(f + 1) % 4], l = L[f];
      // (each face's windows start a half bay in from its corner, from seed)
      S.quad(P(a0, b0, y0), P(a1, b1, y0), P(a1, b1, y1), P(a0, b0, y1), wc, [u0, y0 - gy, u0 + l, y0 - gy, u0 + l, y1 - gy, u0, y1 - gy], seed, st);
      u0 += l;
    }
    if (top) S.quad(P(-hu, hv, y1), P(hu, hv, y1), P(hu, -hv, y1), P(-hu, -hv, y1), rc, [0, 0, 0, 0, 0, 0, 0, 0], seed, 0);
  }
  // (a big city's walls carry their height with their seed, for the lights on their heads: the seed in steps, as a number that
  // large loses its last places between two corners, and the windows' chance made noise of that)
  const sdH = (seed, H, big) => big ? Math.floor(H) + (Math.floor(Math.min(0.999, seed) * 1024) + 0.5) / 1024 : seed;
  // a hipped roof over a box (its ridge along the longer side), from y to y + h, eaves out by e
  function hip(S, x, z, ang, hu, hv, y, h, rc, seed) {
    const ca = Math.cos(ang), sa = Math.sin(ang), P = (a, b, yy) => [x + ca * a - sa * b, yy, z + sa * a + ca * b];
    const e = 0.5, U2 = hu + e, V2 = hv + e, r = Math.max(0, U2 - V2), q = Math.max(0, V2 - U2);
    const A = P(-U2, -V2, y), B = P(U2, -V2, y), C = P(U2, V2, y), D = P(-U2, V2, y);
    const rc2 = shadeRGB(rc, 0.92);
    const Rp = P(r, q, y + h), Rm = P(-r, -q, y + h), Z = [0, 0, 0, 0, 0, 0, 0, 0];
    if (hu >= hv) { S.quad(B, A, Rm, Rp, rc, Z, seed, 0); S.quad(D, C, Rp, Rm, rc2, Z, seed, 0); S.tri(C, B, Rp, rc, seed, 0); S.tri(A, D, Rm, rc2, seed, 0); }
    else { S.quad(C, B, Rm, Rp, rc, Z, seed, 0); S.quad(A, D, Rp, Rm, rc2, Z, seed, 0); S.tri(B, A, Rm, rc, seed, 0); S.tri(D, C, Rp, rc2, seed, 0); }
  }
  // a dome on a drum: n sides, k rings, its foot at y (radius rr), height hh
  function dome(S, x, z, y, rr, hh, rc, n) {
    n = n || 10; const K = 4;
    for (let j = 0; j < K; j++) {
      const t0 = j / K * Math.PI / 2, t1 = (j + 1) / K * Math.PI / 2, r0 = Math.cos(t0) * rr, r1 = Math.cos(t1) * rr, y0 = y + Math.sin(t0) * hh, y1 = y + Math.sin(t1) * hh;
      for (let i = 0; i < n; i++) {
        const a0 = i / n * Math.PI * 2, a1 = (i + 1) / n * Math.PI * 2, c0 = Math.cos(a0), s0 = Math.sin(a0), c1 = Math.cos(a1), s1 = Math.sin(a1);
        if (j === K - 1) S.tri([x + c1 * r0, y0, z + s1 * r0], [x + c0 * r0, y0, z + s0 * r0], [x, y1, z], rc, 0, 0);
        else S.quad([x + c1 * r0, y0, z + s1 * r0], [x + c0 * r0, y0, z + s0 * r0], [x + c0 * r1, y1, z + s0 * r1], [x + c1 * r1, y1, z + s1 * r1], rc, [0, 0, 0, 0, 0, 0, 0, 0], 0, 0);
      }
    }
  }
  // a square spire or pyramid cap
  function spire(S, x, z, ang, hw, y, h, rc) {
    const ca = Math.cos(ang), sa = Math.sin(ang), P = (a, b) => [x + ca * a - sa * b, y, z + sa * a + ca * b], T = [x, y + h, z];
    const cs = [P(-hw, -hw), P(hw, -hw), P(hw, hw), P(-hw, hw)];
    for (let f = 0; f < 4; f++) S.tri(cs[(f + 1) % 4], cs[f], T, f & 1 ? shadeRGB(rc, 0.9) : rc, 0, 0);
  }

  // ---------- the shader ----------
  const VS = `#include <common>
#include <logdepthbuf_pars_vertex>
attribute vec3 color; attribute vec4 aW; varying vec3 vW, vN, vC; varying vec4 vA;
void main() {
  vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; vN = normal; vC = pow(color, vec3(2.2)); vA = aW;
  gl_Position = projectionMatrix * viewMatrix * w;
  #include <logdepthbuf_vertex>
}`;
  const FS = `#include <common>
#include <logdepthbuf_pars_fragment>
varying vec3 vW, vN, vC; varying vec4 vA;
${F1.R3S.FOG_GOLD}uniform vec3 uHaze, uSunDir, uSunCol, uAmb, uAmbTint, uTint; uniform float uHazeD, uHazeH, uBase, uFogD, uFogK, uFogSun, uNight, uDisp;
uniform vec4 uSky;   // x brightness, y lit windows, z street glow, w shade fill
uniform vec3 uForA, uForB; uniform float uSkyGrey;   // the hills' woods, and how grey the sky is
uniform vec2 uBig;   // the two big night cities: x 1, y the share of warm windows; Harbour City from layout 13 on: x -1
float h21(vec2 p) { p = fract(p * vec2(233.34, 851.73)); p += dot(p, p + 23.45); return fract(p.x * p.y); }
// the integral of a pulse [a, b) repeating every 1, and its box filter over w: a window row's coverage of a pixel
float pint(float x, float a, float b) { return floor(x) * (b - a) + clamp(fract(x), a, b) - a; }
float fpul(float x, float w, float a, float b) { w = max(w, 1e-4); return (pint(x + 0.5 * w, a, b) - pint(x - 0.5 * w, a, b)) / w; }
// one lit window of Harbour City's hill, s bays wide and s floors high: on or off, its lamp warm (one in eight cool), weak or strong
vec3 hbWin(vec2 cu, float s, float seed, float share) {
  vec2 c = floor(cu / s); float h = h21(c + seed * 113.0), g = h21(c.yx + seed * 71.0 + 3.1), k = fract(g * 37.7 + h * 11.3);
  return (g < 0.87 ? mix(vec3(1.0, 0.62, 0.32), vec3(1.0, 0.8, 0.55), k) : vec3(0.8, 0.9, 1.0)) * step(h, share) * (0.2 + 1.5 * k * k);
}
void main() {
  #include <logdepthbuf_fragment>
  vec3 N = normalize(vN), V = normalize(cameraPosition - vW);
  float st = floor(vA.w + 0.5), seed = uBig.x > 0.5 ? floor(fract(vA.z) * 1024.0) / 1024.0 : fract(vA.z), top = floor(vA.z), up = vA.y;   // (top: the wall's height in metres, where it is a big city's)
  vec3 alb = vC, em = vec3(0.0);
  float ndl = max(dot(N, uSunDir), 0.0);
  vec3 amb = uAmb * mix(vec3(1.0), uAmbTint, (1.0 - smoothstep(0.0, 0.3, ndl)) * 0.6) * (0.82 + 0.18 * N.y) * uSky.w;
  // the street's shade: the lower floors of a wall see less sky (as the town's own blocks are baked)
  float wall = 1.0 - step(0.6, abs(N.y));
  float ao = mix(1.0, 0.7 + 0.3 * smoothstep(0.0, 16.0, up), wall * step(0.5, st));
  vec3 light = uSunCol * 0.3183 * ndl + amb * ao;
  vec3 col;
  if (st > 8.5 && st < 9.5) {   // a red warning light
    col = alb * light; em = vec3(1.0, 0.06, 0.03) * 6.0 * uNight;
  } else if (st > 0.5 && wall > 0.5) {
    // bays and floors by style: (bay, floor, lit share), window x0 x1 y0 y1, shopfront height, shutters, glass
    vec3 bf = vec3(3.4, 3.05, 0.36); vec4 rc = vec4(0.32, 0.68, 0.22, 0.8); float shop = 4.2, shut = 1.0, gk = 0.0;
    if (st < 1.5) {}
    else if (st < 2.5) { bf = vec3(1.7, 3.7, 0.55); rc = vec4(0.05, 0.95, 0.3, 0.88); shop = 5.0; shut = 0.0; gk = 0.3; }
    else if (st < 3.5) { bf = vec3(1.5, 3.8, 0.45); rc = vec4(0.03, 0.97, 0.05, 0.97); shop = 6.0; shut = 0.0; gk = 1.0; }
    else if (st < 4.5) { bf = vec3(2.9, 3.3, 0.4); rc = vec4(0.3, 0.7, 0.25, 0.78); shop = 0.0; shut = 0.0; }
    else if (st < 5.5) { bf = vec3(3.1, 2.9, 0.42); rc = vec4(0.12, 0.88, 0.32, 0.76); shop = 0.0; shut = 0.0; }
    else if (st < 6.5) { bf = vec3(3.8, 3.3, 0.3); rc = vec4(0.34, 0.66, 0.25, 0.78); shop = 0.0; }
    else if (st < 7.5) { bf = vec3(7.0, 9.0, 0.12); rc = vec4(0.1, 0.9, 0.72, 0.86); shop = 0.0; shut = 0.0; }
    else if (st < 8.5) { bf = vec3(3.6, 3.4, 0.4); rc = vec4(0.3, 0.7, 0.22, 0.8); shop = 4.0; shut = 0.0; }
    else { bf = vec3(6.0, 3.4, 0.0); rc = vec4(0.04, 0.96, 0.14, 0.96); shop = 0.0; shut = 0.0; }
    // (by night a floor's edge stays a dark band between two lit rows, on a front all of glass too)
    if (uBig.x > 0.5 && uNight > 0.5) { rc.z = max(rc.z, 0.24); rc.w = min(rc.w, 0.84); }
    float inShop = step(up, shop) * step(0.0, up);
    if (inShop > 0.5) { bf = vec3(5.0, shop, 0.7); rc = vec4(0.07, 0.93, 0.06, 0.76); shut = 0.0; }
    vec2 cu = vec2(vA.x / bf.x, (up - shop * (1.0 - inShop)) / bf.y), fw = fwidth(cu);
    float far = smoothstep(0.3, 0.9, max(fw.x, fw.y));
    // (the foundations below the ground line are plain stone)
    float m = fpul(cu.x, fw.x, rc.x, rc.y) * fpul(cu.y, fw.y, rc.z, rc.w) * step(0.0, up);
    vec2 cell = floor(cu); float hc = h21(cell + seed * 113.0), h2 = h21(cell.yx + seed * 71.0 + 3.1);
    // closed shutters on some of the old town's windows (green, brown or blue-grey by the building)
    float sh = shut * mix(step(hc, 0.38), 0.38, far);
    vec3 shC = vec3(0.16, 0.24, 0.15); if (fract(seed * 7.0) > 0.5) shC = vec3(0.24, 0.17, 0.11); if (fract(seed * 13.0) > 0.7) shC = vec3(0.15, 0.2, 0.24);
    vec3 R = reflect(-V, N);
    float fres = pow(1.0 - max(dot(N, V), 0.0), 4.0);
    vec3 sky = uHaze * (0.62 + 0.5 * smoothstep(-0.1, 0.5, R.y));
    vec3 tint = gk > 0.5 ? alb : vec3(1.0);
    vec3 glass = mix(vec3(0.05) * light * (0.7 + 0.6 * h2), sky * tint * mix(1.0, 1.5, gk), 0.16 + 0.5 * gk + 0.62 * fres);
    glass += uSunCol * pow(max(dot(R, uSunDir), 0.0), 60.0) * (0.12 + 0.5 * gk);
    vec3 wallC = (gk > 0.5 ? mix(alb, vec3(0.62, 0.64, 0.66), 0.7) : alb) * light;
    // (a stone ledge at every floor of the old town's blocks and a balcony slab on the concrete towers, the line of
    // shade under each; gone with the windows far off)
    float ledge = (st < 1.5 || (st > 5.5 && st < 6.5) || (st > 7.5 && st < 8.5)) ? 0.07 : (st > 4.5 && st < 5.5) ? 0.13 : 0.0;
    if (ledge > 0.0 && inShop < 0.5) { float lg = fpul(cu.y, fw.y, 0.0, ledge) * step(0.0, up), ls = fpul(cu.y, fw.y, 1.0 - ledge * 0.7, 1.0) * step(0.0, up); wallC *= 1.0 + (0.14 * lg - 0.22 * ls) * (1.0 - far); }
    // most of the Riviera's flats are balcony blocks (as the town's own, js/r3-city.js): on their open sides each floor is
    // a pale band, slab and balustrade, and over it the wall set back a metre and a half in the slab's shade, the sun
    // reaching in as far as it does; their other sides blank gables with few windows
    float deck = st < 1.5 && inShop < 0.5 && up > 0.0 ? step(fract(seed * 29.31), 0.66) : 0.0, sideH = h21(floor(N.xz * 2.0 + 0.5) + seed * 37.0);
    if (deck > 0.5 && sideH > 0.42) {
      float bd = fpul(cu.y, fw.y, 0.0, 0.4), reach = 1.0 - 0.5 * uSunDir.y / max(ndl, 0.05), li = fpul(cu.y, fw.y, 0.4, clamp(reach, 0.4, 1.0)), gw = fpul(cu.x, fw.x, 0.1, 0.72);
      vec3 rs = uSunCol * 0.3183 * ndl, ra = amb * ao * 0.42; float rc2 = max(1.0 - bd, 1e-3);
      vec3 rw = alb * (ra * rc2 + rs * li), rg = mix(vec3(0.045) * (0.6 + 0.8 * h2) * (ra + rs * 0.3) * rc2, vec3(0.42) * (ra * rc2 + rs * li), step(hc, 0.3));
      vec3 bw = mix(alb, vec3(0.62, 0.6, 0.56), 0.4) * light * (fract(seed * 53.7) < 0.3 ? 0.62 : 1.0);
      col = bw * bd + mix(rw, rg, gw); m = gw * rc2; sh = 0.0;
    } else {
    if (deck > 0.5) { m *= mix(step(0.55, h21(vec2(cell.x, seed * 91.0))), 0.45, far); }
    col = mix(wallC, mix(glass, shC * light, sh), m);
    }
    // at night: a share of the windows lit, warm or cool, the shops brighter
    // (each building its own share: some nearly dark, some mostly lit, so far off the city is not one even glow)
    if (uBig.x > 0.5) {
      // A big night city's far towers, as one sees them over the water: a third nearly dark, most with thin rows of lit windows, some
      // with their head in floodlight, a few with a crown in colour. Far off the rows keep a coarse pattern of four floors, so no
      // tower fades into one even glowing stick. (up: from its foot, top: its whole height; no lift of anything dark)
      float cl = fract(seed * 23.17), tall = step(34.0, top), wing = floor(cu.x / 5.0) + floor(N.x * 2.0) * 3.0;
      float mood = h21(vec2(floor(cu.y / 4.0), wing) + seed * 57.0), row = h21(vec2(floor(cu.y), seed * 91.0)), sh = (cl < 0.35 ? 0.04 : 0.13) * (mood < 0.4 ? 0.3 : mood < 0.8 ? 0.9 : 1.6) * (row < 0.45 ? 0.3 : row < 0.8 ? 1.0 : 2.4) + 0.5 * step(0.93, row) * step(0.35, cl);
      float on = mix(step(h21(vec2(floor(cu.x / (2.0 + floor(row * 4.0))), cell.y) + seed * 113.0), sh), sh, far);
      vec3 wc = h21(vec2(seed * 31.0, row * 7.0)) < uBig.y ? vec3(1.0, 0.74, 0.46) : vec3(0.84, 0.94, 1.0);
      // (a solid pier at every fifth bay)
      float pier = mix(fpul(cu.x / 5.0, fw.x / 5.0, 0.14, 1.0), 1.0, inShop); m *= pier;
      em = wc * on * m * (0.35 + 1.1 * h2 * h2) * (1.0 + 0.8 * inShop) * uSky.y;
      // (the town's glow on the wall, as on the near ones, js/r3-bigcity.js bcBase: a shade less on every other side, so that a
      // tower keeps its edges, and less on glass, so that it keeps its floors)
      em += (0.45 * alb + 0.17) * vec3(0.03, 0.029, 0.029) * mix(vec3(0.78, 0.8, 0.86), vec3(1.4, 1.25, 1.05), exp(-max(up, 0.0) / 38.0)) * (1.0 - 0.65 * m) * (0.7 + 0.5 * step(0.5, fract(floor(N.x * 2.0 + N.z + 0.5) * 0.5 + 0.25)));
      float hd = top - up;
      if (cl > 0.8 && tall > 0.5) {
        vec3 lc = cl < 0.95 ? mix(vec3(1.0, 0.84, 0.6), vec3(0.9, 0.96, 1.0), step(0.5, fract(seed * 5.3))) : fract(seed * 7.7) < 0.4 ? vec3(0.2, 0.4, 1.0) : fract(seed * 7.7) < 0.7 ? vec3(0.1, 0.8, 0.9) : vec3(0.8, 0.2, 0.9);
        float ht = cl < 0.95 ? min(top * 0.3, 26.0) : 7.0, b = ht - hd; em += (0.12 + 0.5 * alb) * (1.0 - 0.75 * m) * lc * step(0.0, b) * exp(-max(b, 0.0) / (ht * 0.55)) * (cl < 0.95 ? 0.75 : 1.1);
      }
      em += vec3(1.0, 0.8, 0.58) * uSky.z * 0.45 * (1.0 - smoothstep(0.0, 12.0, up)) * step(0.0, up);
      em *= uNight;
    } else if (uBig.x < -0.5) {
      // Harbour City by night: a wall of single lights from the quay up to the woods. About a third of the windows are lit, by the
      // building more or fewer. Far off the bays and floors are joined by twos until one is a pixel and a half wide, so that a front
      // stays a scatter of windows and never turns into one glowing slab.
      float lv = log2(max(max(fw.x, fw.y) * 1.5, 1.0)), l0 = floor(lv), share = 0.12 + 0.4 * fract(seed * 17.31); share = mix(share, 0.85, inShop);
      vec3 w0 = hbWin(cu, exp2(l0), seed, share), w1 = hbWin(cu, exp2(l0 + 1.0), seed, share);
      em = mix(w0, w1, smoothstep(0.5, 1.0, lv - l0)) * m * (1.0 - 0.6 * sh) * mix(1.0, gk > 0.5 ? 0.4 : gk > 0.1 ? 0.8 : 1.9, far) * uSky.y * (1.0 + 0.5 * inShop) * uNight;
      em += vec3(1.0, 0.62, 0.32) * uSky.z * 0.7 * uNight * (1.0 - smoothstep(0.0, 14.0, up)) * (1.0 - smoothstep(0.0, 3.0, -up)) * step(st, 8.5);
    } else {
    float bz = bf.z * (0.35 + 1.3 * fract(seed * 17.31));
    float lit = mix(step(hc, bz), bz, far) * (1.0 - sh);
    vec3 lc = mix(vec3(1.0, 0.66, 0.36), vec3(0.78, 0.86, 1.0), step(0.62 + 0.25 * gk, h2)) * (0.6 + 0.8 * fract(h2 * 7.3 + seed));
    em = lc * lit * m * uSky.y * (1.0 + inShop) * uNight;
    em += vec3(1.0, 0.62, 0.32) * uSky.z * uNight * (1.0 - smoothstep(0.0, 14.0, up)) * (1.0 - smoothstep(0.0, 3.0, -up)) * step(st, 8.5);
    }
  } else {
    col = alb * light;
  }
  // (Harbour City's hill by day: from a kilometre off a house is its shaded side, its windows and the trees in front of it as much as
  // its bright wall, so its colour comes down toward the hillside's as it gets smaller, and its foot stands in the green)
  if (uBig.x < -0.5) {
    float q = smoothstep(280.0, 1000.0, length(vW - cameraPosition)), g = dot(col, vec3(0.3, 0.59, 0.11));
    col = mix(col, mix(vec3(g), col, 0.8) * vec3(0.56, 0.53, 0.47), q) * (st > 0.5 ? mix(0.5, 1.0, smoothstep(0.0, 9.0, up)) : 1.0);
    // (farther still it is a touch of warm wall or tile in the slope's green, no more: the shade's blue goes out of it, and more than
    // half of it is the wood it stands in)
    float q2 = st < 0.5 && top > 6.5 && top < 7.5 ? 0.22 + 0.3 * smoothstep(150.0, 600.0, length(vW - cameraPosition)) : smoothstep(650.0, 1700.0, length(vW - cameraPosition)); vec3 L0 = vec3(dot(light, vec3(0.3, 0.59, 0.11)));
    col = mix(col, mix(alb * vec3(0.52, 0.47, 0.4) * L0, mix(uForA, uForB, 0.4) * light * (st < 0.5 && top > 6.5 && top < 7.5 ? 1.3 : 1.0), st < 0.5 && top > 6.5 && top < 7.5 ? 0.66 : 0.58), q2);
  }
  vec3 col0 = col; col = col * uSky.x + em * uDisp;
  // the air, as on the hills: blue scattered first, thinner higher up, then the valley fog
  float d = length(vW - cameraPosition), hk = pow(d / uHazeD, 1.45) * mix(1.1, 0.7, clamp((vW.y - uBase) / uHazeH, 0.0, 1.0));
  vec3 T = exp(-hk * vec3(0.62, 0.86, 1.34));
  col = col * T + uHaze * mix(vec3(1.0), uTint, smoothstep(2000.0, 8000.0, d) * 0.5) * (1.0 - T);
  float fk = uFogK * (vW.y - cameraPosition.y), fLine = abs(fk) > 1e-4 ? (1.0 - exp(-fk)) / fk : 1.0;
  float fSun = pow(max(dot(normalize(vW - cameraPosition), uSunDir), 0.0), 6.0);
  // (Harbour City's houses and its road stand on the hill, so they lie in the hill's own air, js/render3d.js: it thins the valley's fog
  // by half up there. With the plain's fog on them they were paler than the slope behind them, in blue-white dashes.)
  if (uBig.x < -0.5) {
    float vH = vW.y - uBase, fHi = smoothstep(20.0, 260.0, vH), blue = 1.0 - uSkyGrey;
    vec3 c = (col0 * uSky.x + em * uDisp) * T + uHaze * mix(vec3(1.0), uTint, blue * smoothstep(2000.0, 8000.0, d) * smoothstep(40.0, 420.0, vH)) * (1.0 - T);
    gl_FragColor = vec4(mix(c, r3Haze(uHaze * mix(vec3(1.0), vec3(0.86, 0.94, 1.06), blue * fHi * smoothstep(1500.0, 6000.0, d)), vW - cameraPosition, uSunDir) + uSunCol * fSun * uFogSun, clamp(1.0 - exp(-uFogD * exp(-uFogK * cameraPosition.y) * d * fLine * mix(1.0, 0.5, fHi)), 0.0, 1.0)), 1.0);
  } else
  gl_FragColor = vec4(mix(col, r3Haze(uHaze, vW - cameraPosition, uSunDir) + uSunCol * fSun * uFogSun, clamp(1.0 - exp(-uFogD * exp(-uFogK * cameraPosition.y) * d * fLine), 0.0, 1.0)), 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;
  R.U = { uSky: { value: new THREE.Vector4(1, 1.0, 0.12, 1.25) } };
  function material(hz, big) {
    const S3 = F1.R3S && F1.R3S.U;
    const u = {
      uHaze: hz.uHaze, uSunDir: hz.uSunDir, uSunCol: hz.uSunCol, uAmb: hz.uAmb, uAmbTint: hz.uAmbTint, uTint: hz.uTint, uSkyGrey: hz.uSkyGrey || { value: 0 }, uForA: hz.uForA || { value: new THREE.Color(0.05, 0.06, 0.03) }, uForB: hz.uForB || { value: new THREE.Color(0.05, 0.06, 0.03) },
      uHazeD: hz.uHazeD, uHazeH: hz.uHazeH, uBase: hz.uBase, uFogD: hz.uFogD, uFogK: hz.uFogK, uFogSun: hz.uFogSun, uFogGold: F1.R3S.U.uFogGold,
      // (night: the floodlights' own measure of the dark, js/render3d.js todStep; lit things kept from blowing out under the night's exposure)
      uNight: S3 && S3.uFloodEnv ? S3.uFloodEnv : { value: 0 }, uDisp: S3 && S3.uDispK ? S3.uDispK : { value: 1 },
      uSky: R.U.uSky, uBig: { value: new THREE.Vector2(big === 'hill' ? -1 : big ? 1 : 0, big === 'bay' ? 0.25 : 0.4) },
    };
    const m = new THREE.ShaderMaterial({ uniforms: u, vertexShader: VS, fragmentShader: FS });
    m.userData.skyline = 1;
    m.color = new THREE.Color(0.42, 0.38, 0.34);   // (the average a reflection copy, js/r3-reflect.js, paints these walls)
    return m;
  }

  // ---------- the land ----------
  function landOf(tr, bd, W2, dTr) {
    const Tracks = F1.Tracks, U = F1.U, gd = bd.grid, Ri = bd.Ri, Ro = bd.Ro, { pos, A, NR } = gd, sea = gd.sea;
    const ringIdx = (x, z, out) => {
      const dx = x - bd.cx, dz = z - bd.cz, rho = Math.hypot(dx, dz), t = Math.min(1, (rho - Ri) / (Ro - Ri)), fj = Math.pow(Math.max(0, t), 1 / 1.35) * (NR - 1), j = Math.min(NR - 2, Math.floor(fj));
      const fi = ((Math.atan2(dz, dx) / (Math.PI * 2) + 1) % 1) * A, i = Math.floor(fi) % A;
      out[0] = j; out[1] = i; out[2] = fi - Math.floor(fi); out[3] = fj - j; return out;
    };
    const tmp = [0, 0, 0, 0];
    const ringH = (x, z) => {
      ringIdx(x, z, tmp); const j = tmp[0], i = tmp[1], fu = tmp[2], fv = tmp[3], i1 = (i + 1) % A;
      const ya = pos[(j * A + i) * 3 + 1], yb = pos[(j * A + i1) * 3 + 1], yc = pos[((j + 1) * A + i) * 3 + 1], yd = pos[((j + 1) * A + i1) * 3 + 1];
      return fu + fv < 1 ? ya + (yb - ya) * fu + (yc - ya) * fv : yd + (yc - yd) * (1 - fu) + (yb - yd) * (1 - fv);
    };
    const ringSea = (x, z) => {
      if (!sea) return false;
      ringIdx(x, z, tmp); const j = tmp[0], i = tmp[1], i1 = (i + 1) % A;
      return !!(sea[j * A + i] || sea[j * A + i1] || sea[(j + 1) * A + i] || sea[(j + 1) * A + i1]);
    };
    const site = W2 && W2.town && W2.town.site;
    const water = W2 && W2.water;
    const seaY = site ? 0.15 : (tr.waterY != null ? tr.waterY : null);
    // the visible ground: the venue's own land, and past the ring's inner edge whichever of it and the ring lies higher
    // (far from the track the venue's ground is its natural land, tr.H: Tracks.groundAt searches the track first)
    const und = tr.und, outU = (x, z) => !und || x < und.x0 || z < und.z0 || x > und.x0 + und.cell * (und.nx - 1) || z > und.z0 + und.cell * (und.nz - 1);
    const gAt = (x, z) => (!tr.H2 && tr.H && dTr(x, z) > 240 && outU(x, z) ? tr.H(x, z) : Tracks.groundAt(tr, x, z));
    const top = (x, z) => { const rho = Math.hypot(x - bd.cx, z - bd.cz), g = gAt(x, z); return rho < Ri ? g : Math.max(g, ringH(x, z)); };
    const low = (x, z) => { const rho = Math.hypot(x - bd.cx, z - bd.cz), g = gAt(x, z); return rho < Ri ? g : Math.min(g, ringH(x, z)); };
    // water: the ring's sea, a town's sea (its distance inland), the old flat harbours (their quay line), or under the sea level
    const wet = (x, z, m) => {
      const rho = Math.hypot(x - bd.cx, z - bd.cz);
      if (rho >= Ri - 50 && ringSea(x, z)) return true;
      if (site && rho < Ri + 400 && site.inland(x, z) < (m || 0)) return true;
      if (water && z < water.y + (m || 0) && rho < Ri) return true;
      if (seaY != null && top(x, z) < seaY + 1.2) return true;
      return false;
    };
    // the inland distance where the town says it (negative out at sea), else null
    const inland = (x, z) => site ? site.inland(x, z) : null;
    return { top, low, wet, ringH, ringSea, inland, site, seaY: seaY != null ? seaY : null, U };
  }

  // ---------- distance from the track: a chamfer field on a 20 m raster over the lap's box ----------
  function trackField(tr, pad) {
    let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9;
    for (let i = 0; i < tr.N; i++) { x0 = Math.min(x0, tr.x[i]); x1 = Math.max(x1, tr.x[i]); z0 = Math.min(z0, tr.y[i]); z1 = Math.max(z1, tr.y[i]); }
    const C = 20; x0 -= pad; z0 -= pad; x1 += pad; z1 += pad;
    const nx = Math.ceil((x1 - x0) / C) + 1, nz = Math.ceil((z1 - z0) / C) + 1, D = new Float32Array(nx * nz).fill(1e9);
    for (let i = 0; i < tr.N; i++) { const gx = Math.round((tr.x[i] - x0) / C), gz = Math.round((tr.y[i] - z0) / C); if (gx >= 0 && gz >= 0 && gx < nx && gz < nz) D[gz * nx + gx] = 0; }
    const a = C, b = C * Math.SQRT2;
    for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) { const k = j * nx + i; let v = D[k]; if (i > 0) v = Math.min(v, D[k - 1] + a); if (j > 0) { v = Math.min(v, D[k - nx] + a); if (i > 0) v = Math.min(v, D[k - nx - 1] + b); if (i < nx - 1) v = Math.min(v, D[k - nx + 1] + b); } D[k] = v; }
    for (let j = nz - 1; j >= 0; j--) for (let i = nx - 1; i >= 0; i--) { const k = j * nx + i; let v = D[k]; if (i < nx - 1) v = Math.min(v, D[k + 1] + a); if (j < nz - 1) { v = Math.min(v, D[k + nx] + a); if (i < nx - 1) v = Math.min(v, D[k + nx + 1] + b); if (i > 0) v = Math.min(v, D[k + nx - 1] + b); } D[k] = v; }
    return (x, z) => { const fx = (x - x0) / C, fz = (z - z0) / C; if (fx < 0 || fz < 0 || fx > nx - 1 || fz > nz - 1) { const ox = Math.max(0, x0 - x, x - x1), oz = Math.max(0, z0 - z, z - z1); return pad + Math.hypot(ox, oz); } return D[Math.round(fz) * nx + Math.round(fx)]; };
  }

  // ---------- what is already there: an occupancy raster (8 m) of the town's buildings, the venue and our own ----------
  function Occ(cx, cz, R, C) {
    this.C = C; this.x0 = cx - R; this.z0 = cz - R; this.n = Math.ceil(2 * R / C); this.b = new Uint8Array(this.n * this.n);
  }
  Occ.prototype.mark = function (x, z, r) {
    const C = this.C, n = this.n, i0 = Math.max(0, Math.floor((x - r - this.x0) / C)), i1 = Math.min(n - 1, Math.floor((x + r - this.x0) / C)), j0 = Math.max(0, Math.floor((z - r - this.z0) / C)), j1 = Math.min(n - 1, Math.floor((z + r - this.z0) / C));
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) { const px = this.x0 + (i + 0.5) * C - x, pz = this.z0 + (j + 0.5) * C - z; if (px * px + pz * pz <= (r + C * 0.71) ** 2) this.b[j * n + i] = 1; }
  };
  // a turned rectangle, grown by g
  Occ.prototype.rect = function (x, z, ang, hu, hv, g) {
    const C = this.C, n = this.n, ca = Math.cos(ang), sa = Math.sin(ang), R0 = Math.hypot(hu, hv) + g;
    const i0 = Math.max(0, Math.floor((x - R0 - this.x0) / C)), i1 = Math.min(n - 1, Math.floor((x + R0 - this.x0) / C)), j0 = Math.max(0, Math.floor((z - R0 - this.z0) / C)), j1 = Math.min(n - 1, Math.floor((z + R0 - this.z0) / C));
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) { const px = this.x0 + (i + 0.5) * C - x, pz = this.z0 + (j + 0.5) * C - z, a = px * ca + pz * sa, b = -px * sa + pz * ca; if (Math.abs(a) <= hu + g && Math.abs(b) <= hv + g) this.b[j * n + i] = 1; }
  };
  Occ.prototype.hitRect = function (x, z, ang, hu, hv, g) {
    const C = this.C, n = this.n, ca = Math.cos(ang), sa = Math.sin(ang), R0 = Math.hypot(hu, hv) + g;
    const i0 = Math.floor((x - R0 - this.x0) / C), i1 = Math.floor((x + R0 - this.x0) / C), j0 = Math.floor((z - R0 - this.z0) / C), j1 = Math.floor((z + R0 - this.z0) / C);
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      if (i < 0 || j < 0 || i >= n || j >= n) continue;
      if (!this.b[j * n + i]) continue;
      const px = this.x0 + (i + 0.5) * C - x, pz = this.z0 + (j + 0.5) * C - z, a = px * ca + pz * sa, b = -px * sa + pz * ca;
      if (Math.abs(a) <= hu + g + C * 0.5 && Math.abs(b) <= hv + g + C * 0.5) return true;
    }
    return false;
  };

  // ---------- smooth noise ----------
  const vnoise = seed => {
    const hash = (ix, iz) => { let h = (Math.imul(ix, 374761393) + Math.imul(iz, 668265263) + Math.imul(seed, 982451653)) | 0; h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
    return (x, z) => { const ix = Math.floor(x), iz = Math.floor(z), fx = x - ix, fz = z - iz, u = fx * fx * (3 - 2 * fx), v = fz * fz * (3 - 2 * fz), a = hash(ix, iz), b = hash(ix + 1, iz), c = hash(ix, iz + 1), d = hash(ix + 1, iz + 1); return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v; };
  };

  // ---------- the build ----------
  R.buildG = function* (tr, root, o) {
    if (root.userData.skyline !== undefined) return root.userData.skyline;
    root.userData.skyline = null;
    const CY = cityOf(tr), reg = CY && CY.reg, gfx = (o && o.gfx) || {}, W2 = o && o.W2;
    const bd = root.userData.backdrop, gd = bd && bd.grid;
    if (!reg || !gd || G.__skyOff) return null;
    // (the lite presets keep only the cities round street circuits and parks in a city)
    const mode = CY.mode, far = mode === 'far', park = mode === 'park';
    if (gfx.lite && (far || park)) return null;
    const U = F1.U, Tracks = F1.Tracks, P = REG[reg], t0 = performance.now(), lite = !!gfx.lite;
    const seed0 = ((tr.def && tr.def.seed) || 7) * 7919 + tr.id.length * 131 + (tr.gen2 && tr.gen2.seed ? tr.gen2.seed * 17 : 0);
    const rn = U.rng(seed0 | 0), noise = vnoise(seed0 | 0), noise2 = vnoise((seed0 * 3 + 11) | 0), pick = a => a[Math.floor(rn() * a.length)];
    const dTr = trackField(tr, 700), L = landOf(tr, bd, W2, dTr), cx = bd.cx, cz = bd.cz, Ri = bd.Ri;
    const town = !!(W2 && W2.town) || (tr.def && tr.def.style === 'street');
    const Rmax = Math.min(bd.Ro - 600, P.R, far ? CY.r + 3000 : park ? Ri + 4800 : 1e9);
    // where the city stands round a circuit out of town: the parts (x, z, radius) of a far city, the sides of a park's
    const thC = CY.th || 0, parts = [], sides = [];
    if (far) {
      const r = Math.min(CY.r, Rmax - 1800);
      parts.push([cx + Math.cos(thC) * r, cz + Math.sin(thC) * r, r * (CY.light ? 0.3 : 0.42)]);
      if (CY.two) { const t2 = thC + (rn() < 0.5 ? -1 : 1) * (0.9 + rn() * 0.5), r2 = Math.max(Ri + 2500, r * 0.75); parts.push([cx + Math.cos(t2) * r2, cz + Math.sin(t2) * r2, r * 0.17]); }
    }
    if (park) for (let q = 0; q < CY.sides; q++) sides.push([thC + q * Math.PI * 2 / CY.sides + (rn() - 0.5) * 0.5, 0.55 + rn() * 0.3]);
    const r0Far = Math.max(Ri + 400, 1500);
    // the share of the city a place has from where it is, before its land: 0 outside the city
    const area = (x, z) => {
      if (far) {
        let k = 0;
        for (const [px, pz, pr] of parts) { const d = Math.hypot(x - px, z - pz) / pr; if (d < 1) k = Math.max(k, Math.pow(1 - U.smooth(d), 0.6)); }
        return Math.hypot(x - cx, z - cz) < r0Far ? 0 : k;
      }
      if (park) {
        const th = Math.atan2(z - cz, x - cx), rho = Math.hypot(x - cx, z - cz);
        let k = 0;
        for (const [t, w] of sides) { const d = Math.abs(((th - t) % (Math.PI * 2) + Math.PI * 3) % (Math.PI * 2) - Math.PI); k = Math.max(k, 1 - U.smooth((d - w * 0.6) / (w * 0.4 + 1e-6))); }
        return k * (1 - 0.6 * U.smooth((rho - Ri - 1500) / 3000));
      }
      return 1;
    };
    yield 'skyline land';
    // what is there already: the town's buildings and boats, the venue (stands, paddock), the far towns
    const occ = new Occ(cx, cz, Rmax + 200, 8);
    let nOld = 0;
    if (W2 && W2.decor) for (const it of W2.decor) {
      if (it.type === 'building') { occ.rect(it.x, it.y, it.a || 0, it.w / 2, it.h / 2, 10); nOld++; }
      else if (it.type === 'boat') occ.mark(it.x, it.y, (it.l || 20) * 0.6 + 8);
      else if (it.type === 'tree' || it.type === 'palm') occ.mark(it.x, it.y, (it.r || 3) + 2);
    }
    for (const f of root.userData.forestAvoid || []) occ.mark(f.x, f.y, (f.r || 10) + 8);
    // (the town's whole street graph: roads run on out of the town where no building stands beside them)
    { const net = W2 && W2.town && W2.town.site && W2.town.site.net;
      if (net && net.edges) for (const e of net.edges) { const w = (e.w || 10) / 2 + 5, P2 = e.pts || []; for (let q = 0; q < P2.length; q++) { const a0 = P2[q], a1 = P2[Math.min(P2.length - 1, q + 1)]; const l = Math.hypot(a1[0] - a0[0], a1[1] - a0[1]); for (let s = 0; s <= l; s += 6) occ.mark(a0[0] + (a1[0] - a0[0]) * s / (l || 1), a0[1] + (a1[1] - a0[1]) * s / (l || 1), w); } } }
    if (W2 && W2.town && W2.town.site && W2.town.site.piers) for (const pr of W2.town.site.piers) { const pts = pr.pts || pr; if (Array.isArray(pts)) for (const q of pts) if (Array.isArray(q)) occ.mark(q[0], q[1], 40); }
    // (the far villages the backdrop already drew, so the city does not stand on them)
    { const hills = root.userData.backdropMesh; if (hills) hills.traverse(m => { if (m.isMesh && m.userData.cat === 'towns') { const p = m.geometry.attributes.position.array; for (let k = 0; k < p.length; k += 3 * 24) occ.mark(p[k], p[k + 2], 30); } }); }
    yield 'skyline occupancy';
    // where the cameras look from: keep every building out of a TV camera's view of the track
    const cams = (o && o.tvCams) || [];
    // the share of the full city that stands at (x, z); 0 keeps it clear
    const dT0 = town ? 150 : 0, ringOnly = !town;
    // (the two big cities stand on their own blocks, js/trackcity.js: this city begins where those end, and keeps off the streets)
    const BG = tr.gen2 && tr.gen2.big, BF = BG && BG.field, own = !BG ? null : (x, z, m) => {
      const q = BF.from(x, z), us = BF.us, vs = BF.vs, nu = us.length - 1, nv = vs.length - 1; if (q[0] < us[0] - m || q[0] > us[nu] + m || q[1] < vs[0] - m || q[1] > vs[nv] + m) return false;
      let i = 0, j = 0; while (i < nu - 1 && q[0] > us[i + 1]) i++; while (j < nv - 1 && q[1] > vs[j + 1]) j++;
      if (BG.blocks && BG.blocks.has(j * nu + i)) return true;
      return Math.min(q[0] - us[i] - BG.RANK[BF.colR[i]].hw, us[i + 1] - q[0] - BG.RANK[BF.colR[i + 1]].hw, q[1] - vs[j] - BG.RANK[BF.rowR[j]].hw, vs[j + 1] - q[1] - BG.RANK[BF.rowR[j + 1]].hw) < m;
    };
    const hillTop = P.hillTop, base = L.seaY != null ? L.seaY : (tr.H ? tr.H(cx, cz) : 0);
    // (Harbour City from layout 13 on climbs its hill, as every town on a steep Riviera coast does: blocks of flats in rows one
    // above the other to some two hundred metres over the sea, villas among the trees above them, the ridge left to the woods)
    const hill = town && !lite && !!(F1.R3Harbour && F1.R3Harbour.of(tr));
    const dens = (x, z, y, slope) => {
      const rho = Math.hypot(x - cx, z - cz);
      if (rho > Rmax) return 0;
      if (ringOnly && rho < Ri + 80) return 0;
      const dt = dTr(x, z); if (dt < dT0) return 0;
      if (own && own(x, z, 22)) return 0;
      let k = town ? U.smooth((dt - dT0) / 80) : 1;
      if (far || park) { k *= area(x, z); if (k <= 0) return 0; }
      // up the hills: thinner with height, only villas on the high slopes
      const hf = hill ? (y - base) / 420 : (y - base) / hillTop; k *= 1 - U.smooth((hf - 0.25) / 0.75);
      if (slope > (hill ? 2 : 0.8)) return 0;
      k *= 1 - U.smooth((slope - (hill ? 1.55 : 0.45)) / 0.35);
      // far out, thinner (suburbs, then towns along the roads)
      if (!far) k *= rho < 2600 ? 1 : 0.25 + 0.75 * (1 - U.smooth((rho - 2600) / (Rmax - 2600)));
      // gaps: parks, ravines, rail yards (a low-frequency noise)
      const n = noise(x / 520, z / 520) * 0.65 + noise2(x / 190, z / 190) * 0.35;
      k *= U.smooth((n - (hill ? 0.3 - 0.16 * (1 - U.smooth((y - base - 60) / 160)) : 0.3)) / 0.16);
      return k;
    };
    // the downtown (towers), if the region has one; else a tower district picked on low, flat, dry land near the town
    let DT = null;
    if (own) {
      // (a big city's far towers: behind its pit straight, past the last of its own blocks)
      const i = Math.floor((tr.L - 40) / tr.ds) % tr.N, sd = tr.pit.side, nx = tr.nx[i] * sd, nz = tr.ny[i] * sd; let r = 300; while (r < 2600 && (own(tr.x[i] + nx * r, tr.y[i] + nz * r, 40) || L.wet(tr.x[i] + nx * r, tr.y[i] + nz * r, 20))) r += 60;
      if (r < 2600) DT = { x: tr.x[i] + nx * (r + 420), z: tr.y[i] + nz * (r + 420), rad: 760, k: 0.8 };
    }
    if (DT) ; else if (P.downtown && mode === 'ring') { const d = P.downtown; DT = { x: cx + Math.cos(d.th) * d.r, z: cz + Math.sin(d.th) * d.r, rad: d.rad, k: d.towers }; }
    else if (far) DT = { x: parts[0][0], z: parts[0][1], rad: Math.min(1500, parts[0][2] * 0.35), k: CY.light ? 0.5 : 0.8 };
    else if (park) { const t = sides[0][0], r = Ri + 1100 + rn() * 1300; DT = { x: cx + Math.cos(t) * r, z: cz + Math.sin(t) * r, rad: 520, k: 0.55 }; }
    else {
      let best = null;
      for (let q = 0; q < 60; q++) {
        const th = rn() * Math.PI * 2, rr = Ri * 0.5 + rn() * 1800, x = cx + Math.cos(th) * rr, z = cz + Math.sin(th) * rr;
        if (L.wet(x, z, 10) || dTr(x, z) < 260) continue;
        const y = L.top(x, z), sl = Math.abs(L.top(x + 30, z) - y) / 30 + Math.abs(L.top(x, z + 30) - y) / 30;
        const sc = -sl * 600 - (y - base) * 0.8 - Math.abs(rr - 1400) * 0.05 + rn() * 40;
        if (!best || sc > best.sc) best = { x, z, sc };
      }
      if (best) DT = { x: best.x, z: best.z, rad: 380, k: 0.45 };
    }
    yield 'skyline downtown';

    // ---- chunks: sectors round the circuit in three bands ----
    const bands = [Math.max(Ri, 1200), 3400, 1e9], secN = [16, 12, 8], chunks = new Map();
    const chunkOf = (x, z) => {
      const rho = Math.hypot(x - cx, z - cz), b = rho < bands[0] ? 0 : rho < bands[1] ? 1 : 2, th = (Math.atan2(z - cz, x - cx) / (Math.PI * 2) + 1) % 1, s = Math.floor(th * secN[b]) % secN[b], k = b * 100 + s;
      let S = chunks.get(k); if (!S) chunks.set(k, S = new Store()); S.band = b; return S;
    };
    const cn = { blocks: 0, towers: 0, villas: 0, churches: 0, cranes: 0, boats: 0, sheds: 0, viaduct: 0 };
    const C = {}; const rgb = h => C[h] || (C[h] = rgbOf(h));
    const plain = rgb('#cfcac0'), concrete = rgb('#b8b4ac'), dark = rgb('#55585c'), stone = rgb('#d9cfbd');

    // ---- a motorway across the hill on viaducts (the A8 above Monaco), where the land rises behind a town ----
    if (town && !lite) {
      // a contour some way up the land behind the town: start where the ground is at the height wanted
      const want = base + Math.min(160, hillTop * 0.32);
      let st = null;
      for (let q = 0; q < 200 && !st; q++) {
        const th = rn() * Math.PI * 2, rr = Ri * 0.7 + rn() * Math.min(2500, Rmax * 0.4), x = cx + Math.cos(th) * rr, z = cz + Math.sin(th) * rr;
        if (L.wet(x, z, 20) || dTr(x, z) < 350) continue;
        const y = L.top(x, z); if (Math.abs(y - want) < 25) st = [x, z];
      }
      if (st) {
        const line = [st], stepL = 14;
        for (const dir of [1, -1]) {
          let [x, z] = st, px = 0, pz = 0;
          for (let s = 0; s < 260; s++) {
            const h = L.top(x, z), gx = (L.top(x + 6, z) - L.top(x - 6, z)) / 12, gz = (L.top(x, z + 6) - L.top(x, z - 6)) / 12, gl = Math.hypot(gx, gz) || 1e-6;
            let tx = -gz / gl * dir, tz = gx / gl * dir;
            if (s > 0 && tx * px + tz * pz < 0) { tx = -tx; tz = -tz; }
            // (smooth: a motorway does not follow every fold of the hill; it bridges them)
            if (s > 0) { tx = tx * 0.25 + px * 0.75; tz = tz * 0.25 + pz * 0.75; const l2 = Math.hypot(tx, tz); tx /= l2; tz /= l2; }
            x += tx * stepL; z += tz * stepL; px = tx; pz = tz;
            // (pulled back toward its height a little, as the road keeps its grade)
            const e = (want - L.top(x, z)) / (gl * gl + 0.02);
            x += U.clamp(gx * e * 0.08, -3, 3); z += U.clamp(gz * e * 0.08, -3, 3);
            if (L.wet(x, z, 10) || dTr(x, z) < 300 || Math.hypot(x - cx, z - cz) > Rmax) break;
            if (dir > 0) line.push([x, z]); else line.unshift([x, z]);
            void h;
          }
        }
        if (hill && line.length > 30) {
          // (Harbour City from layout 13 on: no motorway on stilts but a corniche, as those coasts have: a bench in the slope that rises and
          // falls with it, a stone wall under its outer edge down to the ground, a cut in the rock above its inner one, the colour of
          // the hill's own stone. Where it would have to stand high over a gully or run deep in a spur the slope hides it)
          const G = line.map(p => L.top(p[0], p[1])), Y = G.map((_, k) => { let s = 0, w = 0; for (let q = -5; q <= 5; q++) { const v = G[k + q]; if (v != null) { s += v * (6 - Math.abs(q)); w += 6 - Math.abs(q); } } return s / w; }), Z = [0, 0, 0, 0, 0, 0, 0, 0], HW = 3.4;
          const side = line.map((p, k) => { const a = line[Math.max(0, k - 1)], b = line[Math.min(line.length - 1, k + 1)], l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, nx = -(b[1] - a[1]) / l, nz = (b[0] - a[0]) / l; return [nx, nz, L.top(p[0] + nx * 8, p[1] + nz * 8) - L.top(p[0] - nx * 8, p[1] - nz * 8)]; });
          let up = 0; for (const s of side) up += s[2]; const o = up > 0 ? -1 : 1;   // (o: the side that falls away)
          const at = (k, d, y) => [line[k][0] + side[k][0] * o * d, y, line[k][1] + side[k][1] * o * d], wallC = rgb('#6d6a57'), cutC = rgb('#79705b'), road = rgb('#5b5a50');
          for (let k = 0; k < line.length - 1; k++) {
            const mx = (line[k][0] + line[k + 1][0]) / 2, mz = (line[k][1] + line[k + 1][1]) / 2; occ.rect(mx, mz, Math.atan2(line[k + 1][1] - line[k][1], line[k + 1][0] - line[k][0]), 9, 9, 6);
            const y0 = Y[k], y1 = Y[k + 1], d0 = y0 - G[k], d1 = y1 - G[k + 1]; if (Math.max(d0, d1) > 7 || Math.min(d0, d1) < -6) continue; const S = chunkOf(mx, mz), t = shadeRGB(wallC, 0.86 + 0.26 * noise(mx / 40, mz / 40)), t2 = shadeRGB(cutC, 0.8 + 0.4 * noise2(mx / 30, mz / 30));
            const low = q => { const p = at(q, HW + 0.4, 0); return Math.min(Y[q] - 1.2, L.low(p[0], p[2]) - 2); }, high = q => { const p = at(q, -HW - 1.6, 0); return Math.max(Y[q] + 0.4, Math.min(Y[q] + 5, L.top(p[0], p[2]) + 0.3)); };
            const put = (a, b, c, d, col) => (o > 0 ? S.quad(b, a, d, c, col, Z, 7.5, 0) : S.quad(a, b, c, d, col, Z, 7.5, 0)); // (7.5: the road, for the shader's far tone)
            put(at(k + 1, HW + 0.4, low(k + 1)), at(k, HW + 0.4, low(k)), at(k, HW, y0 + 0.9), at(k + 1, HW, y1 + 0.9), t);
            put(at(k + 1, HW, y1), at(k, HW, y0), at(k, -HW, y0), at(k + 1, -HW, y1), road);
            put(at(k + 1, -HW, y1), at(k, -HW, y0), at(k, -HW - 1.6, high(k)), at(k + 1, -HW - 1.6, high(k + 1)), t2);
            cn.viaduct++;
          }
        } else if (line.length > 30) {
          const deckY = want + 2;
          for (let k = 0; k < line.length - 1; k++) {
            const [x0, z0] = line[k], [x1, z1] = line[k + 1], mx = (x0 + x1) / 2, mz = (z0 + z1) / 2, ang = Math.atan2(z1 - z0, x1 - x0), l = Math.hypot(x1 - x0, z1 - z0), g = L.top(mx, mz);
            occ.rect(mx, mz, ang, l / 2 + 2, 9, 6);
            if (g > deckY + 4) continue;   // (in a tunnel)
            const S = chunkOf(mx, mz);
            box(S, mx, mz, ang, l / 2 + 0.3, 6.5, deckY - 1.6, deckY, deckY, concrete, rgb('#5d5f61'), 0, 0, true);
            // parapets
            for (const sd of [-1, 1]) box(S, mx - Math.sin(ang) * sd * 6.2, mz + Math.cos(ang) * sd * 6.2, ang, l / 2 + 0.3, 0.3, deckY, deckY + 1.1, deckY, stone, stone, 0, 0, true);
            // a pier every third span where it stands clear of the ground
            if (g < deckY - 5 && k % 3 === 0) { const low = L.low(mx, mz); box(S, mx, mz, ang, 1.8, 3.2, low - 3, deckY - 1.6, low, concrete, concrete, 0, 0, false); }
            cn.viaduct++;
          }
          // (a tunnel's mouths: a portal where the deck meets rising ground)
          for (let k = 1; k < line.length - 1; k++) {
            const a = L.top(line[k][0], line[k][1]) > deckY + 4, b = L.top(line[k + 1][0], line[k + 1][1]) > deckY + 4;
            if (a !== b) { const [x0, z0] = line[k], [x1, z1] = line[k + 1], ang = Math.atan2(z1 - z0, x1 - x0); box(chunkOf(x0, z0), (x0 + x1) / 2, (z0 + z1) / 2, ang, 2, 8, deckY - 2, deckY + 8, deckY, stone, stone, 0, 0, true); }
          }
        }
      }
      yield 'skyline viaduct';
    }
    // ---- an elevated expressway past the downtown, a steel bridge where it crosses water (Montreal's,
    // Sao Paulo's marginal roads) ----
    if (DT && !town && !lite) {
      const dth = Math.atan2(DT.z - cz, DT.x - cx), dr0 = Math.hypot(DT.x - cx, DT.z - cz), mr = Math.max(Ri + 250, dr0 - DT.rad - 250);
      const mx0 = cx + Math.cos(dth) * mr, mz0 = cz + Math.sin(dth) * mr, ex = -Math.sin(dth), ez = Math.cos(dth), half = Math.min(2600, DT.rad * 2.2);
      const pts = [];
      for (let s = -half; s <= half; s += 20) {
        // (a long gentle curve, not a ruler line)
        const bend = Math.sin(s / half * 1.4 + seed0) * 160, x = mx0 + ex * s + Math.cos(dth) * bend, z = mz0 + ez * s + Math.sin(dth) * bend;
        if (Math.hypot(x - cx, z - cz) < Ri + 60) { pts.push(null); continue; }
        pts.push([x, z, L.top(x, z), L.wet(x, z, 0)]);
      }
      // the deck: 9 m over the land, held level over water at the banks' height and 14 m clear
      const dy = pts.map((p, k) => { if (!p) return null; let m = -1e9; for (let q = Math.max(0, k - 5); q <= Math.min(pts.length - 1, k + 5); q++) if (pts[q]) m = Math.max(m, pts[q][3] ? (L.seaY != null ? L.seaY : p[2]) + 14 : pts[q][2] + 9); return m; });
      const ok = (k) => pts[k] && pts[k + 1];
      for (let k = 0; k < pts.length - 1; k++) {
        if (!ok(k)) continue;
        const [x0, z0] = pts[k], [x1, z1] = pts[k + 1], mx = (x0 + x1) / 2, mz = (z0 + z1) / 2, ang = Math.atan2(z1 - z0, x1 - x0), l = Math.hypot(x1 - x0, z1 - z0), y = (dy[k] + dy[k + 1]) / 2, S = chunkOf(mx, mz);
        occ.rect(mx, mz, ang, l / 2 + 2, 12, 4);
        box(S, mx, mz, ang, l / 2 + 0.2, 9, y - 1.8, y, y, concrete, rgb('#4d4f52'), 0, 0, true);
        for (const sd of [-1, 1]) box(S, mx - Math.sin(ang) * sd * 8.7, mz + Math.cos(ang) * sd * 8.7, ang, l / 2 + 0.2, 0.3, y, y + 1.0, y, stone, stone, 0, 0, true);
        const g = L.low(mx, mz);
        if (k % 2 === 0) box(S, mx, mz, ang, 1.6, 4.5, g - 3, y - 1.8, g, concrete, concrete, 0, 0, false);
        // (over water a through truss: its top chords and posts in grey-green steel)
        if (pts[k][3] || pts[k + 1][3]) {
          const sc = rgb('#5f7068');
          for (const sd of [-1, 1]) { const ox = -Math.sin(ang) * sd * 9.2, oz = Math.cos(ang) * sd * 9.2; box(S, mx + ox, mz + oz, ang, l / 2 + 0.2, 0.4, y + 11, y + 12.2, y, sc, sc, 0, 0, true); box(S, mx + ox, mz + oz, ang, 0.35, 0.35, y, y + 11, y, sc, sc, 0, 0, false); }
          box(S, mx, mz, ang, 0.3, 9.4, y + 11.4, y + 12, y, sc, sc, 0, 0, true);
        }
        cn.viaduct++;
      }
      yield 'skyline expressway';
    }

    // ---- the blocks: districts on a 300 m jittered grid, each a street grid turned to its slope ----
    const DS = 300, list = [];
    const nD = Math.ceil(Rmax / DS) + 1, dc = new Map();
    for (let gj = -nD; gj <= nD; gj++) for (let gi = -nD; gi <= nD; gi++) {
      const r1 = U.rng(((gi * 7349 + gj * 3181) ^ seed0) | 0);
      dc.set(gi * 1000 + gj, [cx + (gi + 0.15 + r1() * 0.7) * DS, cz + (gj + 0.15 + r1() * 0.7) * DS, r1()]);
    }
    const owner = (x, z) => { const gi = Math.floor((x - cx) / DS), gj = Math.floor((z - cz) / DS); let best = null, bd2 = 1e18; for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) { const k = (gi + a) * 1000 + gj + b, d = dc.get(k); if (!d) continue; const q = (d[0] - x) ** 2 + (d[1] - z) ** 2; if (q < bd2) { bd2 = q; best = k; } } return best; };
    const gAng = rn() * Math.PI;
    let yn = 0;
    for (const [key, d] of dc) {
      if ((++yn & 7) === 0) yield 'skyline districts';
      const [dx, dz, dr] = d, rho = Math.hypot(dx - cx, dz - cz);
      if (rho > Rmax + DS) continue;
      if ((far || park) && area(dx, dz) <= 0 && area(dx + DS * 0.5, dz) <= 0 && area(dx - DS * 0.5, dz) <= 0 && area(dx, dz + DS * 0.5) <= 0 && area(dx, dz - DS * 0.5) <= 0) continue;
      // turned to the slope: along the contour where the land climbs, else the region's grid (or its own)
      const y0 = L.top(dx, dz), gx = (L.top(dx + 25, dz) - L.top(dx - 25, dz)) / 50, gz = (L.top(dx, dz + 25) - L.top(dx, dz - 25)) / 50, sl = Math.hypot(gx, gz);
      const ang = sl > 0.08 ? Math.atan2(gx, -gz) : P.grid ? gAng + (dr - 0.5) * 0.15 : dr * Math.PI;
      const ca = Math.cos(ang), sa = Math.sin(ang), steep = sl > 0.18;
      // block and street sizes: hillsides in long narrow terraces
      // (far out the blocks are larger and fewer: at kilometres a block is a few pixels)
      const fk = 1 + 0.6 * U.smooth((rho - 3000) / 4000);
      const bu = (steep ? 54 + dr * 30 : 40 + dr * 26) * fk, cliff = hill && sl > 0.5, bv = (cliff ? 14 + dr * 4 : steep ? 24 + dr * 8 : 30 + dr * 16) * fk, st = (cliff ? 13 : steep ? 9 : 11 + dr * 5) * fk;   // (where the hill is as steep as a roof: houses a dozen metres deep, a road and a garden wall between two rows)
      const inDT = DT && Math.hypot(dx - DT.x, dz - DT.z) < DT.rad;
      const nu = Math.ceil(DS * 0.85 / (bu + st)), nv = Math.ceil(DS * 0.85 / (bv + st)), ou = rn() * (bu + st), ov = rn() * (bv + st);
      for (let iu = -nu; iu <= nu; iu++) for (let iv = -nv; iv <= nv; iv++) {
        const lu = iu * (bu + st) + ou, lv = iv * (bv + st) + ov, bx = dx + ca * lu - sa * lv, bz = dz + sa * lu + ca * lv;
        if (owner(bx, bz) !== key) continue;
        // the block: one to four buildings along its length (a terrace of party walls on the hills)
        // (an old town's block is a row of narrow buildings back to back, each its own height; a newer city's a few big ones)
        const narrow = reg === 'riviera' || reg === 'caspian';
        const nb = narrow ? Math.max(2, Math.round(bu / (cliff ? 19 + rn() * 14 : 12 + rn() * 10))) : steep ? 2 + Math.floor(rn() * 3) : 1 + Math.floor(rn() * 3), pl = bu / nb, rows = narrow && !steep && bv > 26 ? 2 : 1;
        for (let q = 0; q < nb * rows; q++) {
          const qq = q % nb, row = Math.floor(q / nb), ul = -bu / 2 + pl * (qq + 0.5), vl = rows > 1 ? (row ? 1 : -1) * bv / 4 : 0, x = bx + ca * ul - sa * vl, z = bz + sa * ul + ca * vl;
          const hu = pl / 2 - (steep ? 0.2 : narrow ? 0.15 : 1 + rn() * 2), hv = bv / 2 / rows - (steep ? 0.5 + rn() * 3 : narrow ? 0.3 + rn() * 1.5 : 1 + rn() * 4);
          if (hu < 3.5 || hv < 4) continue;
          const rho = Math.hypot(x - cx, z - cz); if (rho > Rmax || (ringOnly && rho < (far ? r0Far : Ri + 80)) || dTr(x, z) < dT0) continue;
          list.push({ x, z, ang, hu, hv, dt: inDT ? Math.hypot(x - DT.x, z - DT.z) / DT.rad : 9, steep, rho });
        }
      }
    }
    yield 'skyline lots';
    // ---- each lot: on dry land, clear of what is there, at the share the land takes ----
    const cap = lite ? 3000 : far ? 1800 : 9000;   // (a city on the horizon is a few pixels a building: fewer, kept toward its downtown)
    let kept = [];
    for (let k = 0; k < list.length; k++) {
      if ((k & 255) === 255) yield 'skyline fit';
      const b = list[k], { x, z, ang, hu, hv } = b;
      // (the cheap tests first: the share at its middle, what is there, the water; then its corners)
      const yc = L.top(x, z), d0 = dens(x, z, yc, 0), r0 = rn();
      if (d0 <= 0 || r0 > d0) continue;
      if (occ.hitRect(x, z, ang, hu, hv, 4) || L.wet(x, z, 12)) continue;
      const ca = Math.cos(ang), sa = Math.sin(ang);
      const cs = [[hu, hv], [-hu, hv], [hu, -hv], [-hu, -hv]].map(([a, c]) => [x + ca * a - sa * c, z + sa * a + ca * c]);
      if (cs.some(p => L.wet(p[0], p[1], 6))) continue;
      const ys = cs.map(p => L.top(p[0], p[1])), ymin = Math.min(yc, ...ys), ymax = Math.max(yc, ...ys);
      const slope = (ymax - ymin) / (2 * Math.hypot(hu, hv));
      if (r0 > dens(x, z, yc, slope)) continue;
      // (not between a TV camera and the track: none stands within 60 m of one)
      if (cams.length && b.rho < Ri + 400 && cams.some(c => (c.x - x) ** 2 + (c.z - z) ** 2 < 3600)) continue;
      b.ymin = ymin; b.ymax = ymax; b.yc = yc; b.lows = Math.min(ymin, L.low(x, z)); b.slope = slope;
      kept.push(b);
    }
    if (kept.length > cap) { for (const b of kept) b.w = (far ? rn() * (0.3 + area(b.x, b.z)) : rn() / (1 + (b.rho / 2500) ** 2)) + (b.dt < 1 ? 1 : 0); kept.sort((a, c) => c.w - a.w); kept = kept.slice(0, cap); }
    yield 'skyline kept';

    // ---- landmarks: a few blocks become churches, building sites with cranes ----
    const nChurch = lite ? 2 : 3 + Math.floor(rn() * 4), nCrane = lite ? 2 : 3 + Math.floor(rn() * 5);
    const cand = kept.filter(b => !b.steep && b.hu > 9 && b.hv > 7 && (far || b.rho < 4200) && b.slope < 0.15);
    for (let q = 0; q < nChurch && cand.length; q++) { const i = Math.floor(rn() * cand.length); cand[i].kind = 'church'; cand.splice(i, 1); }
    for (let q = 0; q < nCrane && cand.length; q++) { const i = Math.floor(rn() * cand.length); cand[i].kind = 'site'; cand.splice(i, 1); }

    // ---- build ----
    let nk = 0; const beac = []; // (a big city's red lights, drawn as points: F1.BigCity.beacons)
    for (const b of kept) {
      if ((++nk & 127) === 0) yield 'skyline build';
      const { x, z, ang, hu, hv } = b, S = chunkOf(x, z), seed = rn(), gy = b.ymin, y0 = b.lows - 4 - b.slope * 8;
      const near = S.band < 2, ca = Math.cos(ang), sa = Math.sin(ang);
      const W = (a, c) => [x + ca * a - sa * c, z + sa * a + ca * c];
      if (b.kind === 'church') {
        const wc = rgb(pick(['#efe7d8', '#e6dcc8', '#d9ccb2', '#cbbfa8'])), rc = rgb(reg === 'nam' ? '#5d7f74' : pick(P.tile));
        const nh = 13 + rn() * 5;
        box(S, x, z, ang, hu, Math.min(hv, 8), y0, gy + nh, gy, wc, wc, seed, 0, false);
        hip(S, x, z, ang, hu, Math.min(hv, 8), gy + nh, 5, rc, seed);
        if (P.church === 'dome' || (P.church === 'spire' && rn() < 0.3)) {
          const dr2 = Math.min(hv, 8) * 0.9, dy = gy + nh + 3;
          box(S, x, z, 0, dr2 * 0.75, dr2 * 0.75, gy + nh - 1, dy + 4, gy, wc, wc, seed, 0, false);
          dome(S, x, z, dy + 4, dr2, dr2 * 1.15, rgb(reg === 'riviera' ? pick(['#6f9a86', '#b5613c', '#7d9d8f']) : '#6f9a86'), 12);
          box(S, x, z, 0, 0.6, 0.6, dy + 4 + dr2 * 1.1, dy + 8 + dr2 * 1.15, gy, wc, wc, seed, 0, true);
        }
        // the bell tower (a spire in the north, a minaret in the Gulf and Baku)
        const [tx, tz] = W(hu - 3.5, 0), th = nh + (P.church === 'spire' ? 22 : 16) + rn() * 8;
        if (P.church === 'minaret') { box(S, tx, tz, ang, 1.8, 1.8, y0, gy + th + 14, gy, wc, wc, seed, 0, true); dome(S, tx, tz, gy + th + 14, 2.0, 2.4, wc, 8); }
        else { box(S, tx, tz, ang, 3.2, 3.2, y0, gy + th, gy, wc, wc, seed, 0, true); spire(S, tx, tz, ang, 3.5, gy + th, P.church === 'spire' ? 18 + rn() * 10 : 5, rgb(P.church === 'spire' ? '#7e8c8a' : pick(P.tile))); }
        occ.rect(x, z, ang, hu, hv, 2); cn.churches++;
        continue;
      }
      // the building: its type by where it stands
      const inDT = b.dt < 1, up = gy - base, villa = P.villa && (b.steep || up > hillTop * 0.35) && rn() < (hill ? 0.12 + 0.75 * U.smooth((up - 90) / 130) : 0.7);
      let floors, style, wc, rc, tile = false, tower = false;
      if (b.kind === 'site') { floors = 6 + Math.floor(rn() * 12); style = 10; wc = concrete; rc = concrete; }
      else if (villa) { floors = 2 + Math.floor(rn() * 2); style = 6; wc = rgb(pick(P.villaWall || P.wall)); rc = rgb(pick(P.tile)); tile = rn() < 0.85; cn.villas++; }
      else if ((inDT && rn() < DT.k * (1 - b.dt * 0.6)) || (!inDT && rn() < P.tower * (b.rho < 3000 ? 1 : 0.5))) {
        tower = true; floors = Math.round(P.towerF[0] + (P.towerF[1] - P.towerF[0]) * Math.pow(rn(), inDT ? 1.2 - (1 - b.dt) * 0.6 : 2.2));
        if (!inDT) floors = Math.min(floors, 24);   // (the tall ones stand together, downtown)
        const glassy = reg === 'brazil' ? rn() < 0.18 : rn() < (inDT ? 0.65 : 0.4);
        style = glassy ? 3 : reg === 'brazil' ? 5 : 2; wc = rgb(glassy ? pick(P.glass) : style === 5 ? pick(P.wall) : pick(P.office)); rc = rgb(pick(P.flat)); cn.towers++;
      } else {
        floors = P.floors[0] + Math.floor(rn() * (P.floors[1] - P.floors[0] + 1));
        if (inDT) floors += 2 + Math.floor(rn() * 4);
        // (the far suburbs lower)
        if (b.rho > 3500) floors = Math.max(2, Math.round(floors * 0.7));
        style = reg === 'brazil' && rn() < 0.55 ? P.lowStyle || 8 : P.aptStyle; wc = rgb(pick(P.wall)); rc = rgb(pick(P.flat)); tile = rn() < P.tileK;
        if (reg === 'nam' && rn() < 0.25) { style = 2; wc = rgb(pick(P.office)); }
        if (reg === 'riviera' && rn() < 0.1) { style = 2; wc = rgb(pick(P.office)); tile = false; }
        cn.blocks++;
      }
      // (on the hill no block stands out over the ridge, and one cut into a slope is as much higher as its back wall is buried)
      if (hill && b.kind !== 'site') { floors = Math.min(floors, up > 150 ? 2 : up > 95 ? 3 : up > 55 ? 5 : up > 30 ? 9 : 24) + Math.round((b.ymax - b.ymin) * 0.2); if (tower && floors < 12) tower = false; }
      const fh = style === 3 || style === 2 ? 3.75 : style === 5 ? 2.9 : 3.1;
      let H = floors * fh + (style === 1 || style === 8 ? 1.2 : 0.6);
      // a tower: narrower than its block, on a podium of two or three floors
      let tu = hu, tv = hv;
      if (tower) {
        const s = Math.min(hu, hv, 16 + rn() * 8); tu = Math.max(9, Math.min(hu, s * (0.9 + rn() * 0.5))); tv = Math.max(9, Math.min(hv, s));
        if (rn() < 0.6) box(S, x, z, ang, hu, hv, y0, gy + 7.5, gy, wc, rc, sdH(seed, 7.5, BG), style === 3 ? 2 : style, true);
      }
      if (style === 10) {
        // a building site: the frame up so far, the crane beside it
        box(S, x, z, ang, tu * 0.8, tv * 0.8, y0, gy + H, gy, concrete, concrete, seed, 10, true);
        const [kx, kz] = W(tu * 0.8 + 4, 0), mH = H + 18 + rn() * 20, ja = rn() * Math.PI * 2, jl = 40 + rn() * 25, cc = rgb(P.crane);
        box(S, kx, kz, 0, 1.0, 1.0, y0, gy + mH, gy, cc, cc, 0, 0, false);
        const jx = Math.cos(ja), jz = Math.sin(ja);
        box(S, kx + jx * (jl / 2 - 8), kz + jz * (jl / 2 - 8), ja, jl / 2, 0.8, gy + mH, gy + mH + 1.8, gy, cc, cc, 0, 0, true);
        box(S, kx - jx * 9, kz - jz * 9, ja, 4.5, 1.8, gy + mH - 0.6, gy + mH + 1.4, gy, rgb('#8d8f92'), rgb('#8d8f92'), 0, 0, true);
        box(S, kx, kz, ja, 1.6, 1.6, gy + mH + 1.8, gy + mH + 6, gy, cc, cc, 0, 0, true);
        box(S, kx, kz, 0, 0.35, 0.35, gy + mH + 6, gy + mH + 6.7, gy, rgb('#ff2a1a'), rgb('#ff2a1a'), 0, 9, true);
        cn.cranes++;
        continue;
      }
      box(S, x, z, ang, tu, tv, y0, gy + H, gy, wc, rc, sdH(seed, H, BG), style, !tile);
      if (tile) hip(S, x, z, ang, tu, tv, gy + H, 1.4 + Math.min(tu, tv) * 0.3, rc, seed);
      // a tower's crown: set back upper floors, plant, a mast and its red light
      if (tower) {
        if (floors > 22 && rn() < 0.6) { const k2 = 0.62 + rn() * 0.2, H2 = H + (4 + Math.floor(rn() * 8)) * fh; box(S, x, z, ang, tu * k2, tv * k2, gy + H - 1, gy + H2, gy, wc, rc, sdH(seed, H2, BG), style, true); H = H2; tu *= k2; tv *= k2; }
        box(S, x, z, ang, tu * 0.45, tv * 0.4, gy + H, gy + H + 4.5, gy, rgb('#b9b6af'), rgb('#9a9792'), 0, 0, true);
        if (floors > 26) { box(S, x, z, 0, 0.3, 0.3, gy + H + 4.5, gy + H + 16, gy, dark, dark, 0, 0, false); box(S, x, z, 0, 0.45, 0.45, gy + H + 16, gy + H + 17, gy, rgb('#ff2a1a'), rgb('#ff2a1a'), 0, 9, true); }
        if (BG && floors > 19) beac.push(x, gy + H + (floors > 26 ? 17.6 : 5.2), z);
      } else if (!tile && near && (hu * hv) > 60) {
        // what stands on a flat roof: plant, a tank on its frame, the stair head, an aerial (merged: no draws)
        const top = gy + H, rr = U.rng((seed * 1e6) | 0), nAC = 1 + Math.floor(rr() * 3), ac = rgb('#d4d2cc');
        for (let q = 0; q < nAC; q++) { const [ax, az] = W((rr() - 0.5) * tu * 1.2, (rr() - 0.5) * tv * 1.2); box(S, ax, az, ang, 0.8, 0.6, top - 0.2, top + 0.9, top, ac, ac, 0, 0, true); }
        if (rr() < (reg === 'brazil' ? 0.95 : 0.4)) { const [hx, hz] = W((rr() - 0.5) * tu, (rr() - 0.5) * tv); box(S, hx, hz, ang, 2.2, 1.8, top - 0.2, top + 2.8, top, rgb('#bdbab3'), rgb('#a8a59f'), 0, 0, true); }
        if (rr() < 0.35) { const [tx, tz] = W((rr() - 0.5) * tu, (rr() - 0.5) * tv); box(S, tx, tz, 0, 0.9, 0.9, top + 0.8, top + 2.6, top, rgb('#c3c6c8'), rgb('#aeb1b3'), 0, 0, true); }
        if (rr() < 0.4) { const [nx2, nz2] = W((rr() - 0.5) * tu, (rr() - 0.5) * tv); box(S, nx2, nz2, 0, 0.06, 0.06, top, top + 3.5, top, dark, dark, 0, 0, false); }
      }
      occ.rect(x, z, ang, hu, hv, 2);
    }
    yield 'skyline buildings';

    // ---- the coast: yachts at anchor off the town, a port with sheds, containers and cranes ----
    if (town && (L.site || L.seaY != null) && !lite) {
      const hull = rgb('#f3f3f0'), deck = rgb('#e2e4e6'), glassD = rgb('#2a3440');
      const yachts = 18 + Math.floor(rn() * 14);
      for (let q = 0, tries = 0; q < yachts && tries < 900; tries++) {
        const th = rn() * Math.PI * 2, rr = 400 + rn() * Math.min(2600, Rmax * 0.5), x = cx + Math.cos(th) * rr, z = cz + Math.sin(th) * rr;
        const u = L.inland(x, z);
        if (u != null ? (u > -140 || u < -1300) : (!L.wet(x, z) || !L.wet(x + 150, z) || !L.wet(x - 150, z) || !L.wet(x, z + 150) || !L.wet(x, z - 150))) continue;
        if (!L.wet(x, z)) continue;
        if (occ.hitRect(x, z, 0, 40, 40, 0)) continue;
        const l = 25 + rn() * rn() * 70, w = l * 0.19, a = rn() * Math.PI, S = chunkOf(x, z), sy = L.seaY != null ? L.seaY : 0;
        box(S, x, z, a, l / 2, w / 2, sy - 1.2, sy + l * 0.05 + 0.8, sy, hull, deck, 0, 0, true);
        const ca = Math.cos(a), sa = Math.sin(a), dk = (k, h, f) => box(S, x - ca * l * f, z - sa * l * f, a, l * k / 2, w * 0.36, sy + l * 0.05 + 0.8 + h, sy + l * 0.05 + 0.8 + h + 2.4, sy, deck, hull, 0, 7, true);
        dk(0.55, 0, 0.04); if (l > 45) dk(0.38, 2.4, 0.08); if (l > 70) dk(0.22, 4.8, 0.1);
        void glassD;
        occ.mark(x, z, l * 0.6 + 30); cn.boats++; q++;
      }
      // the port: a straight stretch of coast clear of the town, flat behind
      if (L.site) {
        let best = null;
        for (let q = 0; q < 1500; q++) {
          const th = rn() * Math.PI * 2, rr = Ri * 0.5 + rn() * 1800, x = cx + Math.cos(th) * rr, z = cz + Math.sin(th) * rr, u = L.inland(x, z);
          if (u == null || u < 4 || u > 40 || dTr(x, z) < 350 || L.wet(x, z, 0)) continue;
          const gx = L.inland(x + 10, z) - L.inland(x - 10, z), gz = L.inland(x, z + 10) - L.inland(x, z - 10), gl = Math.hypot(gx, gz) || 1, nx = gx / gl, nz = gz / gl;
          // (along the shore 300 m: all land, flat, empty)
          let ok = 0;
          for (let s = -150; s <= 150; s += 30) { const px = x - nz * s + nx * 40, pz = z + nx * s + nz * 40, uu = L.inland(px, pz); if (uu > 12 && uu < 110 && !L.wet(px, pz, 0) && !occ.hitRect(px, pz, 0, 15, 15, 0) && Math.abs(L.top(px, pz) - L.top(x + nx * 40, z + nz * 40)) < 9) ok++; }
          if (ok >= 8 && (!best || ok > best.ok)) best = { x, z, nx, nz, ok };
        }
        if (best) {
          const { x, z, nx, nz } = best, ang = Math.atan2(nx, -nz), S = chunkOf(x, z);
          // (sheds in a row behind the quay, containers stacked in front of them, two gantry cranes on the quay edge)
          for (let s = -130; s <= 130; s += 52) {
            const px = x - nz * s + nx * 70, pz = z + nx * s + nz * 70, gy = L.top(px, pz), hc = 9 + rn() * 4;
            box(S, px, pz, ang, 22, 14, gy - 4, gy + hc, gy, rgb(pick(['#c8ccce', '#b9c3c9', '#d6d2c8', '#9fb0ba'])), rgb('#8a9298'), rn(), 7, false);
            hip(S, px, pz, ang, 22, 14, gy + hc, 2.2, rgb(pick(['#7f8b94', '#9aa3a8', '#6f7c86'])), 0);
            occ.rect(px, pz, ang, 22, 14, 2); cn.sheds++;
          }
          const CC = ['#b8392b', '#2a5b8c', '#d9a32b', '#3c7a4a', '#8a8f94', '#e2e2de', '#a04a2a', '#2d6e7a'];
          for (let s = -120; s <= 120; s += 14) for (let r2 = 0; r2 < 3; r2++) {
            if (rn() < 0.25) continue;
            const px = x - nz * s + nx * (30 + r2 * 3.2), pz = z + nx * s + nz * (30 + r2 * 3.2), gy = L.top(px, pz), ht = 1 + Math.floor(rn() * 3);
            for (let h = 0; h < ht; h++) { const c = rgb(pick(CC)); box(S, px, pz, ang + Math.PI / 2, 6.1, 1.25, gy + h * 2.6, gy + h * 2.6 + 2.55, gy, c, c, 0, 0, true); }
          }
          for (const s of [-70, 40]) {
            const px = x - nz * s + nx * 12, pz = z + nx * s + nz * 12, gy = L.top(px, pz), cc = rgb('#c0392b');
            for (const [a2, b2] of [[-8, -6], [8, -6], [-8, 6], [8, 6]]) { const lx = px + Math.cos(ang) * a2 - Math.sin(ang) * b2, lz = pz + Math.sin(ang) * a2 + Math.cos(ang) * b2; box(S, lx, lz, ang, 0.7, 0.7, gy - 1, gy + 34, gy, cc, cc, 0, 0, false); }
            box(S, px - nx * 10, pz - nz * 10, ang + Math.PI / 2, 38, 1.4, gy + 34, gy + 37, gy, cc, cc, 0, 0, true);
            box(S, px, pz, ang, 9, 7, gy + 30, gy + 34, gy, cc, cc, 0, 0, true);
          }
          // boats along the quay
          for (let s = -120; s <= 120; s += 60) { const px = x - nz * s - nx * 22, pz = z + nx * s - nz * 22; if ((L.inland(px, pz) || 0) > -8) continue; const l = 40 + rn() * 50; box(S, px, pz, ang + Math.PI / 2, l / 2, 6, -1.5, 3.5, 0, rgb(pick(['#2b3a4a', '#8a2a24', '#e9e9e4'])), rgb('#c9c6bf'), 0, 0, true); box(S, px - (-nz) * l * 0.35, pz - nx * l * 0.35, ang + Math.PI / 2, 4, 5, 3.5, 11, 0, rgb('#f0f0ea'), rgb('#f0f0ea'), 0, 7, true); cn.boats++; }
        }
      }
      yield 'skyline coast';
    }

    // ---- the meshes ----
    const mat = material(gd.mat.uniforms, hill ? 'hill' : BG && BG.kind), grp = new THREE.Group();
    grp.name = 'skyline'; grp.userData.cat = 'skyline';
    let tris = 0, verts = 0;
    for (const S of chunks.values()) {
      if (!S.n) continue;
      const m = new THREE.Mesh(S.geometry(), mat);
      m.castShadow = false; m.receiveShadow = false; m.matrixAutoUpdate = false; m.userData.noSplit = true; m.userData.noProxy = true; m.userData.cat = 'skyline';
      grp.add(m); tris += S.ni / 3; verts += S.n;
      yield 'skyline mesh';
    }
    grp.matrixAutoUpdate = false;
    root.add(grp);
    if (hill) yield* F1.R3Harbour.hill(tr, grp, L, base, dTr);
    if (BG && beac.length && F1.BigCity && F1.BigCity.beacons) { const n = beac.length / 3, st = Math.max(1, n / (lite ? 100 : 260)), P2 = []; for (let i = 0; i < n; i += st) { const k = Math.floor(i) * 3; P2.push(beac[k], beac[k + 1], beac[k + 2]); } F1.BigCity.beacons(P2, grp); }
    const res = { group: grp, mat, region: reg, draws: grp.children.length, tris: Math.round(tris), verts, kept: kept.length, lots: list.length, old: nOld, ms: Math.round(performance.now() - t0), lite, mode, counts: cn, downtown: DT };
    root.userData.skyline = res;
    tr.__skyline = Object.assign({}, res, { group: undefined, mat: undefined }); // (for the test tools)
    return res;
  };
  R.set = (root, on) => { const s = root && root.userData.skyline; if (s) s.group.visible = !!on; return !!s; };
  F1.R3Skyline = R;
})(window);
