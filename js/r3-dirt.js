// What a car leaves on the ground and takes away from it: tyre marks, thrown gravel and grass, the
// dust and stones on the car. One module, three things drawn:
//
//   marks   one ring of quads, one draw. A mark is never lit: it multiplies what is already in the
//           picture (rubber darkens the road it lies on, dust lightens it, a rut in the gravel is
//           shaded by its own slopes), so it is right in sun, shade, a tunnel and at night with no
//           light worked out for it. Each end of a segment keeps the edge of the one before, so a
//           mark is one unbroken band; its strength rides on every end, so it fades in and out.
//   stones  one ring of instances, one draw. A stone's launch is written once; the vertex shader
//           works out its flight, one bounce and where it comes to rest, so the page does nothing
//           for it afterwards. It lies where it fell until the ring comes round to it.
//   dust    up to four dirty cars near the camera as uniforms (where, how much gravel, how much
//           turf); the bodywork's shader (js/r3-car.js bodyPatch) finds its own car among them.
//
// js/game.js calls car() for each car near the camera each frame and step() with the time that has
// passed; js/render3d.js calls build(), look(), ride(), update() and clear(). The physics' own dirt on a
// tyre (its grip, js/car.js w.dirt, w.dirtT, and the rubber crumbs w.marbOn, w.marb) is read here, never written.
(function (G) {
  'use strict';
  const F1 = G.F1, THREE = G.THREE;
  if (!THREE) return;
  const cl = (v, a, b) => (v < a ? a : v > b ? b : v), sm = (a, b, v) => { const t = cl((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
  const rnd = Math.random;

  // ---------- marks ----------
  const MAXQ = 9000; // (segments the ring can hold; the skid budget, Advanced graphics, uses the first part)
  const RUBBER = 0, GRASS = 1, GRAVEL = 2, DIRT = 3; // (DIRT + 0 to 0.9: gravel dust to turf)
  const LIFT = 0.018; // (metres over the ground, as the marks before it)
  const MK = { cap: MAXQ, head: 0, n: 0, d0: -1, d1: -1, whole: false, mesh: null, pos: null, aM: null, aN: null };
  const MU = { uMkSun: { value: new THREE.Vector4(0, 1, 0, 0) }, uMkEnc: { value: 1 }, uMkWet: { value: 0 } };
  const MARK_VS = [
    'attribute vec4 aM; attribute vec4 aN; varying vec4 vM; varying vec2 vN; varying vec3 vW;',
    '#include <common>', '#include <logdepthbuf_pars_vertex>',
    'void main() { vM = aM; vN = aN.xy; vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w;',
    '#include <logdepthbuf_vertex>', '}'].join('\n');
  const MARK_FS = [
    'varying vec4 vM; varying vec2 vN; varying vec3 vW; uniform vec4 uMkSun; uniform float uMkEnc; uniform float uMkWet;',
    '#include <common>', '#include <logdepthbuf_pars_fragment>',
    'float mh(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }',
    'float mn(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(mh(i), mh(i + vec2(1.0, 0.0)), f.x), mix(mh(i + vec2(0.0, 1.0)), mh(i + vec2(1.0, 1.0)), f.x), f.y); }',
    'void main() {', '#include <logdepthbuf_fragment>',
    '  float u = vM.x, au = abs(u), s = vM.y, a = clamp(vM.z, 0.0, 1.0), kd = vM.w;',
    // (what is finer than a pixel is left at its mean: across, px of the band's half width; along, the metres a pixel covers)
    '  float px = fwidth(u), pz = length(fwidth(vW.xz)), f1 = 1.0 - smoothstep(0.12, 0.45, px), f2 = 1.0 - smoothstep(0.02, 0.09, px);',
    '  float edge = 1.0 - smoothstep(0.86 - 0.5 * min(px, 1.0), 1.0, au), nr = 1.0 - smoothstep(0.004, 0.02, pz);',
    '  vec3 f = vec3(1.0);',
    '  if (kd < 0.5) {',
    // rubber scraped off a locked or sliding tyre: more under the shoulders, which carry the load, in lines
    // the length of the slide, laid on the stones' tops first, so a light mark is broken by the hollows
    // (the darkest it gets: smeared rubber gives back some 4 to 5 per cent of the light and worn asphalt 10 to 11)
    '    float n1 = mix(0.5, mn(vec2(u * 5.0 + 40.0, s * 0.35)), f1), n2 = mix(0.5, mn(vec2(u * 17.0 + 90.0, s * 1.1)), f2), n3 = mix(0.5, mn(vW.xz * 85.0), nr);',
    '    float st = (0.7 + 0.3 * au * au) * (0.52 + 0.55 * n1 + 0.41 * n2), k = a * edge * st; k = clamp(k * (1.0 + (n3 - 0.5) * 1.1 * (1.0 - k)), 0.0, 1.0);',
    '    f = mix(vec3(1.0), vec3(0.42, 0.42, 0.43), k * (1.0 - 0.6 * uMkWet));',
    '  } else if (kd < 1.5) {',
    // grass pressed flat, and where the tyre slid, torn to the soil
    '    float n1 = mix(0.5, mn(vec2(u * 3.0 + 7.0, s * 1.7)), f1), n2 = mix(0.5, mn(vW.xz * 31.0), nr);',
    '    float soil = smoothstep(0.42, 0.9, a) * smoothstep(0.25, 0.75, n1 * 0.6 + n2 * 0.4 + (a - 0.6) * 0.6);',
    '    f = mix(vec3(1.0), mix(vec3(0.8, 0.84, 0.72), vec3(0.66, 0.5, 0.42) * (0.8 + 0.4 * n2), soil), edge * smoothstep(0.0, 0.3, a) * (0.7 + 0.3 * n1));',
    '  } else if (kd < 2.5) {',
    // a rut: a trough with the gravel heaped along both sides. Its slopes take more or less of the sun
    // than level gravel (vN: across the rut; uMkSun: the sun's direction, w its share of the light), its floor less sky
    '    float t = au / 0.62, dep = t < 1.0 ? -(1.0 - t * t) : 0.0, r = (au - 0.78) / 0.2, hp = exp(-r * r);',
    '    float dh = (t < 1.0 ? 2.0 * t / 0.62 : 0.0) * 0.55 + hp * -2.0 * r / 0.2 * 0.16; dh *= sign(u) * a * 0.42;',
    '    float n2 = mn(vW.xz * 38.0) * 0.6 + mn(vW.xz * 90.0) * 0.4;',
    '    float lit = 1.0 - dh * dot(vN, uMkSun.xz) / max(uMkSun.y, 0.25), g = mix(1.0, clamp(lit, 0.25, 1.7), uMkSun.w) * (1.0 + dep * 0.3 * a);',
    '    f = mix(vec3(1.0), vec3(g) * (1.0 + (n2 - 0.5) * 0.45 * nr) * mix(vec3(1.0), vec3(0.93, 0.9, 0.87), -dep), (1.0 - smoothstep(0.8, 1.0, au)) * smoothstep(0.0, 0.25, a));',
    '  } else {',
    // dust or turf coming off a tyre back on the road: pale and dry, or a dark smear of soil and torn grass. It comes
    // off in patches, some metres long and some a hand's width, more of it from the shoulders and the grooves between
    // than the middle of the tread; the last of it only here and there
    '    float tf = (kd - 3.0) / 0.9, n1 = mix(0.5, mn(vec2(u * 6.0 + 13.0, s * 0.8)), f1), n2 = mix(0.5, mn(vW.xz * 24.0), 1.0 - smoothstep(0.015, 0.06, pz));',
    '    float n0 = mn(vec2(s * 0.8, u * 0.7 + 31.0)) * 0.55 + mn(vec2(s * 2.7 + 7.0, u * 1.6)) * 0.45, sh = 0.45 + 0.55 * smoothstep(0.15, 0.75, au);',
    '    float k = edge * sh * smoothstep(1.0 - a, 1.45 - a, n0 * 0.62 + n1 * 0.23 + n2 * 0.23) * (0.35 + 0.65 * a);',
    '    f = mix(vec3(1.0), mix(vec3(1.95, 1.87, 1.76), mix(vec3(0.66, 0.63, 0.5), vec3(0.42, 0.37, 0.3), smoothstep(0.62, 0.7, n2 * 0.6 + n1 * 0.4)), tf) * mix(1.0, 0.75, uMkWet), k * 0.85);',
    '  }',
    '  float d = distance(vW, cameraPosition); f = mix(f, vec3(1.0), smoothstep(260.0, 620.0, d));',
    // (drawn with no post stack the picture is already in display values: the same ratio, in those. Halved:
    // the blend is 2 x this x what is there, so a mark can lighten in an 8 bit picture too)
    '  gl_FragColor = vec4(0.5 * pow(max(f, 0.0), vec3(uMkEnc)), 1.0);', '}'].join('\n');
  function buildMarks() {
    const g = new THREE.BufferGeometry(), n = MAXQ * 4, dyn = a => a.setUsage(THREE.DynamicDrawUsage);
    MK.pos = dyn(new THREE.BufferAttribute(new Float32Array(n * 3), 3)); MK.aM = dyn(new THREE.BufferAttribute(new Float32Array(n * 4), 4)); MK.aN = dyn(new THREE.BufferAttribute(new Int8Array(n * 4), 4, true));
    g.setAttribute('position', MK.pos); g.setAttribute('aM', MK.aM); g.setAttribute('aN', MK.aN);
    const ix = new Uint32Array(MAXQ * 6);
    for (let k = 0; k < MAXQ; k++) { const b = k * 4; ix.set([b, b + 1, b + 2, b, b + 2, b + 3], k * 6); }
    g.setIndex(new THREE.BufferAttribute(ix, 1)); g.setDrawRange(0, 0);
    const m = new THREE.ShaderMaterial({ uniforms: MU, vertexShader: MARK_VS, fragmentShader: MARK_FS, transparent: true, depthWrite: false, side: THREE.DoubleSide, forceSinglePass: true, toneMapped: false,
      polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
      // (the picture's alpha, the sun's share for the post stack, is left as it is)
      blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.DstColorFactor, blendDst: THREE.SrcColorFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor });
    m.name = 'marks';
    MK.mesh = new THREE.Mesh(g, m); MK.mesh.frustumCulled = false; MK.mesh.renderOrder = 2; MK.mesh.matrixAutoUpdate = false; MK.mesh.name = 'tyre marks'; MK.mesh.userData.noProxy = true;
  }
  // one segment, from the last end P (x, y, z, nx, ny, s, a, hw) to Q
  function quad(P, Q, kind) {
    if (MK.cap <= 0) return;
    if (MK.head >= MK.cap) MK.head = 0;
    const k = MK.head, b = k * 4, p = MK.pos.array, m = MK.aM.array, N = MK.aN.array;
    for (let e = 0; e < 4; e++) {
      const E = e < 2 ? P : Q, sd = e === 0 || e === 3 ? 1 : -1, w = E.hw * sd, i = b + e;
      p[i * 3] = E.x + E.nx * w; p[i * 3 + 1] = E.z; p[i * 3 + 2] = E.y + E.ny * w;
      m[i * 4] = sd; m[i * 4 + 1] = E.s; m[i * 4 + 2] = E.a; m[i * 4 + 3] = kind;
      N[i * 4] = Math.round(E.nx * 127); N[i * 4 + 1] = Math.round(E.ny * 127);
    }
    if (MK.d0 < 0) MK.d0 = k; else if (k < MK.d0) MK.whole = true;
    MK.d1 = k; MK.head = (k + 1) % MK.cap; MK.n = Math.min(MK.cap, MK.n + 1);
  }

  // ---------- stones, clippings and clods ----------
  const MAXS = 1200, G9 = 9.81, SA = ['aSA', 'aSV', 'aSB'];
  const ST = { cap: MAXS, k: 1, head: 0, n: 0, d0: -1, d1: -1, whole: false, mesh: null, geo: null, mat: null, t: 0, ray: false };
  const SU = { uStT: { value: 0 }, uStTone: { value: new THREE.Color(0.6, 0.5, 0.4) }, uStPx: { value: 0.001 } };
  const MUD = { uMudP: { value: [0, 1, 2, 3].map(() => new THREE.Vector4(1e9, 1e9, 0, 0)) }, uMudN: { value: 0 }, uMudC: { value: new THREE.Color(0.5, 0.42, 0.33) }, uMudT: { value: new THREE.Color(0.085, 0.075, 0.035) }, uMudK: { value: 1 } };
  // (A: where it leaves the ground from and when; V: its speed and size; B: the height it lands at, its kind
  // (0 stone, 1 blade of grass, 2 clod, 3 crumb of rubber), its tone and its turn)
  const STONE_VS = [
    'attribute vec4 aSA; attribute vec4 aSV; attribute vec4 aSB; uniform float uStT; uniform float uStPx; varying vec2 vSt;',
    'mat3 stRot(vec3 a) { vec3 c = cos(a), s = sin(a); return mat3(c.y, 0.0, -s.y, 0.0, 1.0, 0.0, s.y, 0.0, c.y) * mat3(1.0, 0.0, 0.0, 0.0, c.x, s.x, 0.0, -s.x, c.x) * mat3(c.z, s.z, 0.0, -s.z, c.z, 0.0, 0.0, 0.0, 1.0); }',
    'mat3 stR; vec3 stP; vec3 stS;',
    'void stAt() {',
    '  float t = max(uStT - aSA.w, 0.0), kd = aSB.y, h = aSA.y - aSB.x, sp = 0.0; bool blade = kd > 0.5 && kd < 1.5;',
    '  vec3 p = aSA.xyz;',
    '  if (blade) {', // a clipping: the air stops it within a couple of metres, then it drifts down
    '    float k = 5.0, e = 1.0 - exp(-k * t), y = (aSV.y + 1.4) / k * e - 1.4 * t; p.xz += aSV.xz / k * e * 2.2; p.y = max(aSA.y + y, aSB.x); if (p.y > aSB.x + 0.001) { sp = t * 9.0; p.x += sin(t * 7.0 + aSB.w * 20.0) * 0.05; }',
    '  } else {',
    '    float t1 = (aSV.y + sqrt(max(aSV.y * aSV.y + 19.62 * max(h, 0.0), 0.0))) / 9.81, vl = aSV.y - 9.81 * t1, v2 = -vl * (kd > 1.5 && kd < 2.5 ? 0.12 : 0.32), t2 = 2.0 * v2 / 9.81, q = min(t, t1), r = clamp(t - t1, 0.0, t2);',
    '    p.xz += aSV.xz * (q + 0.4 * r); p.y = t < t1 ? aSA.y + aSV.y * t - 4.905 * t * t : aSB.x + v2 * r - 4.905 * r * r;',
    // (the last of its speed as a roll of a few centimetres)
    '    float ro = clamp(t - t1 - t2, 0.0, 0.4); p.xz += aSV.xz * 0.12 * (ro - ro * ro * 1.25); sp = min(t, t1 + t2 + 0.3) * 17.0;',
    '  }',
    '  float px = distance((modelMatrix * vec4(p, 1.0)).xyz, cameraPosition) * uStPx, sz = max(aSV.w, min(px, aSV.w * 2.5));',
    '  vec3 an = vec3(aSB.w * 40.0, aSB.w * 91.0, aSB.w * 17.0) + sp * vec3(1.0, 0.3, 0.7); if (blade && sp == 0.0) an.xz = vec2(0.12, 0.1);',
    '  stR = stRot(an); stP = p; stS = blade ? vec3(sz * 2.6, sz * 0.12, sz * 0.42) : kd > 2.5 ? vec3(sz * 1.25, sz * 0.42, sz * (0.45 + 0.3 * fract(aSB.w * 7.0))) : vec3(sz, sz * (0.62 + 0.3 * fract(aSB.w * 7.0)), sz * (0.75 + 0.25 * fract(aSB.w * 13.0)));',
    '  stP.y += stS.y * 0.55; vSt = vec2(aSB.y, aSB.z);',
    '}'].join('\n');
  function stonePatch(sh) {
    Object.assign(sh.uniforms, SU, { uMudT: MUD.uMudT });
    sh.vertexShader = STONE_VS + '\n' + sh.vertexShader
      .replace('#include <beginnormal_vertex>', '#include <beginnormal_vertex>\n  stAt(); objectNormal = normalize(stR * (normal / max(stS, vec3(1e-5))));')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\n  transformed = stP + stR * (position * stS);');
    sh.fragmentShader = 'varying vec2 vSt; uniform vec3 uStTone; uniform vec3 uMudT;\n' + sh.fragmentShader.replace('#include <color_fragment>', [
      '#include <color_fragment>',
      '  diffuseColor.rgb = vSt.x < 0.5 ? uStTone * (0.45 + 0.85 * vSt.y) : vSt.x < 1.5 ? mix(vec3(0.05, 0.085, 0.018), vec3(0.19, 0.17, 0.06), vSt.y * vSt.y) : vSt.x < 2.5 ? uMudT * (0.6 + 0.8 * vSt.y) : vec3(0.014 + 0.022 * vSt.y);'].join('\n'));
  }
  // an eight sided pebble, its corners pulled about so it is no crystal
  let PEB = null;
  function pebble() {
    const g = new THREE.OctahedronGeometry(1, 0), p = g.attributes.position, K = {};
    for (let i = 0; i < p.count; i++) {
      const k = [p.getX(i), p.getY(i), p.getZ(i)].map(v => Math.round(v)).join(), j = K[k] || (K[k] = [0.8 + rnd() * 0.4, (rnd() - 0.5) * 0.5, (rnd() - 0.5) * 0.5, (rnd() - 0.5) * 0.5]);
      p.setXYZ(i, p.getX(i) * j[0] + j[1], p.getY(i) * j[0] + j[2], p.getZ(i) * j[0] + j[3]);
    }
    // (rounded off: half its faces' own directions, half a ball's)
    g.computeVertexNormals(); const q = g.attributes.normal, v = new THREE.Vector3(), w = new THREE.Vector3();
    for (let i = 0; i < p.count; i++) { v.fromBufferAttribute(p, i).normalize(); w.fromBufferAttribute(q, i).multiplyScalar(0.6).add(v).normalize(); q.setXYZ(i, w.x, w.y, w.z); }
    return g;
  }
  function stoneGeo(n) {
    PEB = PEB || pebble();
    const g = new THREE.InstancedBufferGeometry(); g.setAttribute('position', PEB.attributes.position); g.setAttribute('normal', PEB.attributes.normal);
    for (const k of SA) g.setAttribute(k, new THREE.InstancedBufferAttribute(new Float32Array(n * 4), 4).setUsage(THREE.DynamicDrawUsage));
    g.instanceCount = 0; g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e6); return g;
  }
  function stoneMat() {
    if (ST.mat) return ST.mat;
    const m = new THREE.MeshStandardMaterial({ roughness: 0.95, metalness: 0 });
    m.name = 'stones'; m.userData.patchKey = 'stones'; m.userData.patchExtra = stonePatch;
    return (ST.mat = F1.R3S.patch(m) || m);
  }
  function setStone(g, k, x, y, z, t0, vx, vy, vz, size, yl, kind, tone, turn) {
    const A = g.attributes.aSA.array, V = g.attributes.aSV.array, B = g.attributes.aSB.array, i = k * 4;
    A[i] = x; A[i + 1] = y; A[i + 2] = z; A[i + 3] = t0; V[i] = vx; V[i + 1] = vy; V[i + 2] = vz; V[i + 3] = size; B[i] = yl; B[i + 1] = kind; B[i + 2] = tone; B[i + 3] = turn;
  }
  let TR = null; // the circuit shown (its ground, for where things land)
  const groundY = (x, z, d) => { if (!TR) return d; const y = F1.Tracks.groundAt(TR, x, z); return y === y ? y : d; };
  // throw one: from (x, z) at height h over ground y0, with the world velocity given
  function toss(x, y0, z, h, vx, vy, vz, size, kind) {
    if (ST.cap <= 0) return;
    if (ST.head >= ST.cap) ST.head = 0;
    // (where it comes down: the ground there, one look)
    const T = kind === 1 ? 0.45 : (vy + Math.sqrt(vy * vy + 2 * G9 * h)) / G9, yl = groundY(x + vx * T, z + vz * T, y0);
    const k = ST.head; if (Math.abs(yl - y0) >= 3) return; // (a car whose height is not known yet)
    setStone(ST.geo, k, x, y0 + h, z, ST.t, vx, vy, vz, size, yl, kind, rnd(), rnd());
    if (ST.d0 < 0) ST.d0 = k; else if (k < ST.d0) ST.whole = true;
    ST.d1 = k; ST.head = (k + 1) % ST.cap; ST.n = Math.min(ST.cap, ST.n + 1);
  }

  // ---------- the cars ----------
  // Per car, on this page only (never in the race's own state, which goes to and from the race's worker):
  // each wheel's open mark, the dust on the bodywork (g gravel, t turf, 0 to 1), the stones lying on it.
  let CARS = new Map();
  const HALF = [0.123, 0.123, 0.165, 0.165]; // (half the width of tread on the road: js/r3-tyre.js, to the crease)
  const stateOf = c => { let s = CARS.get(c); if (!s) CARS.set(c, s = { w: [0, 1, 2, 3].map(() => ({ on: false, fresh: true, kind: 0, x: 0, y: 0, z: 0, nx: 0, ny: 0, s: rnd() * 50, a: 0, hw: 0, lv: 0 })), g: 0, t: 0, st: null, d: 1e9, on: 0, cd: 0, c }); return s; };
  const Q = { x: 0, y: 0, z: 0, nx: 0, ny: 0, s: 0, a: 0, hw: 0 };
  function wheelMark(c, w, k, W, dt, wet, F) {
    const SF = F1.SURF, sp = c.speed, grass = w.surf === SF.GRASS, grav = w.surf === SF.GRAVEL, off = grass || grav;
    let kind = RUBBER, a = 0;
    const slip = Math.max(w.lock || 0, 0.85 * (w.spin || 0), 0.6 * sm(0.7, 1, w.slide || 0));
    if (sp > 2.5 || (w.spin || 0) > 0.35) {
      if (grass) { kind = GRASS; a = sp > 3 ? 0.32 + 0.6 * slip + 0.2 * wet : 0; }
      else if (grav) { kind = GRAVEL; a = 0.6 + 0.4 * slip; }
      else {
        a = sm(0.12, 0.85, slip) * (1 - 0.6 * wet);
        const d = w.dirt || 0;
        if (d > 0.06 && 0.8 * Math.pow(d, 1.5) > a) { kind = DIRT + 0.9 * (w.dirtT || 0); a = 0.95 * Math.pow(d, 1.5) * (1 - 0.5 * wet); }
      }
    }
    // (the strength follows over about a tenth of a second: a mark swells and thins, it has no steps in it)
    const base = kind | 0;
    if (base !== W.kind) { W.on = false; W.kind = base; W.lv = base ? a * 0.5 : 0; }
    W.lv += (a - W.lv) * Math.min(1, dt * (a > W.lv ? 16 : 11));
    if (W.lv < 0.035) { W.on = false; return slip; }
    // (a jump too long for the speed, a car put back on the road, a flashback, starts a new mark: 3 m or three
    // frames of travel, whichever is more, so a slow machine keeps its marks at full speed)
    const dx = w.wx - W.x, dy = w.wy - W.y, d2 = dx * dx + dy * dy, step = cl(sp * 0.03, 0.45, 2.2), far = Math.max(3, Math.min(14, sp * Math.max(dt, 1 / 20) * 3 + step));
    if (!W.on || d2 > far * far) { W.x = w.wx; W.y = w.wy; W.on = true; W.fresh = true; W.a = 0; return slip; }
    if (d2 < step * step) return slip;
    const l = Math.sqrt(d2), tx = dx / l, ty = dy / l, h = c.h + (k < 2 ? c.steer || 0 : 0);
    // (the footprint across the way it moves: a tyre sliding sideways leaves the length of its contact, not its width)
    const cb = Math.abs(Math.cos(h) * tx + Math.sin(h) * ty);
    const lift = LIFT - (grav ? 0.035 : w.surf === SF.TARMAC ? 0.02 : 0); // (the run-off is drawn that much under the road's level)
    Q.x = w.wx; Q.y = w.wy; Q.nx = -ty; Q.ny = tx; Q.s = W.s + l; Q.a = W.lv;
    // (a rear tyre sliding along the front one's fresh mark finds the rubber already down: rubber on rubber is no
    // darker, and the two marks multiply. Beside it, in a slide, it draws its own)
    if (F && F.on && !base && !F.kind) Q.a *= 1 - 0.9 * Math.min(1, F.lv / Math.max(W.lv, 0.05)) * (1 - sm(0.08, 0.3, Math.abs((c.wheels[k - 2].wx - w.wx) * ty - (c.wheels[k - 2].wy - w.wy) * tx)));
    Q.z = groundY(Q.x, Q.y, c.zRoad || 0) + lift;
    Q.hw = (HALF[k] * cb + 0.07 * Math.sqrt(Math.max(0, 1 - cb * cb))) * (grav ? 1.65 : grass ? 1.05 : 1);
    if (W.fresh) { W.nx = Q.nx; W.ny = Q.ny; W.hw = Q.hw; W.a = off ? W.lv : 0; W.z = groundY(W.x, W.y, c.zRoad || 0) + lift; W.fresh = false; }
    quad(W, Q, kind);
    W.x = Q.x; W.y = Q.y; W.z = Q.z; W.nx = Q.nx; W.ny = Q.ny; W.s = Q.s > 400 ? Q.s - 400 : Q.s; W.a = Q.a; W.hw = Q.hw;
    return slip;
  }
  // what the wheel throws up. A stone leaves the tread some way round from the road, so it goes up and
  // a little forward, much slower than the car: seen from the car it flies back. A tyre sliding or
  // stopped ploughs it out ahead and to the side instead
  function wheelThrow(c, w, k, dt, slip, q, wet) {
    const SF = F1.SURF, sp = c.speed; if (sp < 3) return;
    const grass = w.surf === SF.GRASS, grav = w.surf === SF.GRAVEL, dirt = w.dirt || 0;
    let rate = 0, src = 0;
    if (grav) rate = Math.min(240, sp * 6) * (k < 2 ? 0.5 : 1) * (0.75 + 0.6 * slip);
    else if (grass) { rate = Math.min(32, sp * 0.8) * (0.4 + 1.2 * slip + 0.4 * wet); src = 1; }
    else if (dirt > 0.08 && sp > 6) { rate = Math.min(34, sp * 0.8) * dirt * (0.5 + slip); src = 2; }
    // (crumbs of rubber off the line: a few from a tyre running over them, fewer from a covered tread cleaning itself)
    if (!rate && sp > 8 && ((w.marbOn || 0) > 0.05 || (w.marb || 0) > 0.05)) { rate = Math.min(1, sp / 45) * (9 * (w.marbOn || 0) + 5 * (w.marb || 0) * (1 + slip)); src = 3; }
    rate *= q * dt; if (!(rate > 0)) return;
    let n = Math.floor(rate); if (rnd() < rate - n) n++;
    const ix = c.vx / sp, iy = c.vy / sp, y0 = c.zRoad || 0, ch = Math.cos(c.h), sh = Math.sin(c.h), tw = HALF[k];
    for (let j = 0; j < Math.min(n, 16); j++) {
      const turf = src === 1 || (src === 2 && rnd() < (w.dirtT || 0)), kind = src === 3 ? 3 : !turf ? 0 : rnd() < 0.2 + 0.4 * wet + 0.35 * slip ? 2 : 1;
      const r = rnd(), pl = rnd() < slip * 0.7, up = pl ? 0.6 + rnd() * 1.8 : Math.min(8.5, sp * (0.03 + 0.13 * r * r) + 0.6), fw = pl ? sp * (0.3 + 0.5 * rnd()) : sp * (0.02 + 0.3 * r * r);
      const lat = (rnd() - 0.5) * (pl ? 0.5 : 0.09) * sp + (rnd() - 0.5) * 1.2, a = (rnd() - 0.5) * 2 * tw;
      toss(w.wx - ch * 0.12 - sh * a, y0, w.wy - sh * 0.12 + ch * a, 0.03 + 0.12 * r, ix * fw - iy * lat, up, iy * fw + ix * lat,
        kind === 0 ? 0.008 + 0.015 * rnd() * rnd() + (rnd() < 0.1 ? 0.008 : 0) : kind === 1 ? 0.012 + 0.012 * rnd() : kind === 3 ? 0.0035 + 0.0065 * rnd() * rnd() : 0.008 + 0.016 * rnd() * rnd(), kind);
    }
  }
  // one car, one frame: near the camera only (js/game.js carEffects). d: metres to the camera; wet: 0 to 1
  function car(c, dt, d, wet) {
    if (!MK.mesh || !(dt > 0) || !c.wheels) return;
    const S = stateOf(c), SF = F1.SURF, q = ST.k * (d < 45 ? 1 : d < 110 ? 0.4 : 0.12);
    let g = 0, t = 0;
    for (let k = 0; k < c.wheels.length && k < 4; k++) {
      const w = c.wheels[k]; if (c.dm && c.dm.wheelOff && c.dm.wheelOff[k]) { S.w[k].on = false; continue; }
      const slip = wheelMark(c, w, k, S.w[k], dt, wet, k > 1 ? S.w[k - 2] : null);
      if (d < 160) wheelThrow(c, w, k, dt, slip, q, wet);
      if (w.surf === SF.GRAVEL) g += 0.25 * (1 + slip); else if (w.surf === SF.GRASS) t += 0.25 * (0.35 + 0.65 * wet + 0.6 * slip);
    }
    // the dust: most of it within some 30 m of gravel; the wind takes it off again over a couple of
    // kilometres in the dry, the rain within a few hundred metres
    const m = c.speed * dt;
    if (g) S.g = Math.min(1, S.g + g * m / 28); if (t) S.t = Math.min(1, S.t + t * m / 110);
    if (!g && !t && (S.g > 0 || S.t > 0)) { const e = Math.exp(-m * (1 / 2600 + wet / 450)); S.g = S.g * e < 0.01 ? 0 : S.g * e; S.t = S.t * e < 0.01 ? 0 : S.t * e; }
    S.d = d; S.on = g;
  }
  // (out of the camera's reach: its marks end)
  const gone = c => { const S = CARS.get(c); if (S) { S.on = 0; S.d = 1e9; for (const w of S.w) w.on = false; } };

  // ---------- stones lying on the car ----------
  // Where a stone could lie is read off the car's own low-detail body once per model, a slice of it a frame while
  // the first car of that model is in the gravel: points spread over its triangles, kept where they are near level
  // and nothing of the car is above them (nor the floor's own top, for those of its underside). (A ray per stone took 5 ms.)
  const NC = 44, _o = new THREE.Vector3(), _a = new THREE.Vector3(), _b = new THREE.Vector3(), _c = new THREE.Vector3(), SPOTS = new WeakMap();
  function* findSpots(lod) {
    const P = [], top = new Map(), cell = (x, z) => (Math.round(x * 20) + 200) * 1000 + Math.round(z * 20) + 200; let n = 0;
    for (const m of lod.children) {
      if (!m.isMesh || m.userData.shOnly || !m.geometry.index) continue;
      const p = m.geometry.attributes.position, ix = m.geometry.index;
      for (let i = 0; i < ix.count; i += 3) {
        if (++n % 900 === 0) yield null;
        _a.fromBufferAttribute(p, ix.getX(i)); _b.fromBufferAttribute(p, ix.getX(i + 1)).sub(_a); _c.fromBufferAttribute(p, ix.getX(i + 2)).sub(_a);
        _o.crossVectors(_b, _c); const l = _o.length(); if (!(l > 0)) continue;
        const level = Math.abs(_o.y) / l > 0.86, q = l / 2 / 0.0012, k = Math.min(60, Math.floor(q) + (rnd() < q % 1 ? 1 : 0));
        for (let j = 0; j < k; j++) {
          let u = rnd(), v = rnd(); if (u + v > 1) { u = 1 - u; v = 1 - v; }
          const x = _a.x + _b.x * u + _c.x * v, y = _a.y + _b.y * u + _c.y * v, z = _a.z + _b.z * u + _c.z * v, e = cell(x, z), h = top.get(e);
          if (h === undefined || y > h) top.set(e, y);
          // (not in the cockpit)
          if (level && y > 0.02 && y < 0.8 && x > -2.5 && !(Math.abs(z) < 0.34 && x > -0.7 && x < 1)) P.push(x, y, z);
        }
      }
    }
    yield null;
    const out = [];
    for (let i = 0; i < P.length; i += 3) {
      if (i % 1500 === 1497) yield null;
      const e = cell(P[i], P[i + 2]); let h = -9; for (let a = -1000; a <= 1000; a += 1000) for (let b = -1; b <= 1; b++) { const t = top.get(e + a + b); if (t > h) h = t; }
      if (P[i + 1] > h - 0.05 && P[i + 1] > top.get(e) - 0.03) out.push(P[i], P[i + 1], P[i + 2]);
    }
    return new Float32Array(out);
  }
  // (the points once they are all found, else null)
  function spotsOf(lod) {
    const m = lod.children.find(q => q.isMesh && !q.userData.shOnly); if (!m) return null;
    let S = SPOTS.get(m.geometry); if (!S) SPOTS.set(m.geometry, S = { job: findSpots(lod), at: null });
    if (S.job && !ST.ray) { ST.ray = true; const r = S.job.next(); if (r.done) { S.at = r.value; S.job = null; } } // (one slice a frame)
    return S.at;
  }
  function ride(c, body, lod, dt) {
    const S = CARS.get(c); if (!S || !(dt > 0)) return;
    const sp = c.speed || 0;
    if (S.on > 0 && lod && sp > 2 && ST.k > 0 && S.d < (ST.k < 0.5 ? 12 : 30) && (!S.st || S.st.n < (ST.k < 1 ? 16 : NC))) {
      const at = spotsOf(lod);
      if (at && at.length && rnd() < dt * 14 * Math.min(1, S.on)) {
        if (!S.st) { const g = stoneGeo(NC), q = new THREE.Mesh(g, stoneMat()); q.frustumCulled = false; q.receiveShadow = true; q.name = 'stones on car'; q.userData.noProxy = true; q.raycast = () => {}; S.st = { mesh: q, geo: g, n: 0 }; }
        const T = S.st, i = Math.floor(rnd() * at.length / 3) * 3;
        setStone(T.geo, T.n, at[i], at[i + 1] + 0.003, at[i + 2], -1e4, 0, 0, 0, 0.008 + 0.009 * rnd(), at[i + 1], rnd() < 0.12 && S.t > 0.1 ? 2 : 0, rnd(), rnd());
        T.n++; T.geo.instanceCount = T.n; for (const k of SA) T.geo.attributes[k].needsUpdate = true;
      }
    }
    const T = S.st; if (!T) return;
    if (T.mesh.parent !== body) body.add(T.mesh);
    T.mesh.visible = T.n > 0 && S.d < 40;
    // (the wind, the bumps and the corners take them off again: most are gone within ten seconds at speed)
    if (T.n && sp > 14 && rnd() < dt * T.n * (S.on ? 0.05 : 0.3) * (sp / 60) * (sp / 60)) {
      const k = Math.floor(rnd() * T.n), A = T.geo.attributes, a = A.aSA.array;
      _o.set(a[k * 4], a[k * 4 + 1], a[k * 4 + 2]).applyMatrix4(body.matrixWorld); const y0 = c.zRoad || 0;
      toss(_o.x, y0, _o.z, Math.max(0.05, _o.y - y0), c.vx * 0.8 + (rnd() - 0.5) * 2, 0.6 + rnd(), c.vy * 0.8 + (rnd() - 0.5) * 2, A.aSV.array[k * 4 + 3], 0);
      T.n--; for (const q of SA) { A[q].array.copyWithin(k * 4, T.n * 4, T.n * 4 + 4); A[q].needsUpdate = true; } T.geo.instanceCount = T.n;
    }
  }

  // ---------- each frame ----------
  function step(dt) { ST.t += dt; }
  // the budget (Advanced graphics: Skid marks; stones from Smoke and sparks)
  function budget(skids, parts) {
    const c = cl(skids | 0, 0, MAXQ); if (c < MK.cap && MK.head >= c) MK.head = 0; MK.cap = c; MK.n = Math.min(MK.n, c);
    ST.cap = parts >= 900 ? MAXS : parts > 0 ? Math.round(cl(75 + parts * 0.15, 0, 400)) : 0; ST.k = ST.cap >= MAXS ? 1 : ST.cap / 500; // (Low 150, the two below it about 100)
    if (ST.cap < ST.n) { ST.n = ST.cap; ST.head = 0; }
  }
  // cam: the camera's place; o: { sun, sunF (its share of the light), enc, wet, px (metres a pixel covers a metre off) }
  const DN = [], byD = (a, b) => a.cd - b.cd;
  function part(A, off, n) { A.updateRange.offset = off; A.updateRange.count = n; A.needsUpdate = true; }
  function update(cam, o) {
    if (!MK.mesh) return;
    MU.uMkSun.value.set(o.sun.x, o.sun.y, o.sun.z, o.sunF); MU.uMkEnc.value = o.enc; MU.uMkWet.value = o.wet; SU.uStPx.value = o.px * 1.05;
    if (MK.d0 >= 0) {
      const n = MK.d1 - MK.d0 + 1;
      for (const A of [MK.pos, MK.aM, MK.aN]) { const q = A.itemSize * 4; if (MK.whole) part(A, 0, -1); else part(A, MK.d0 * q, n * q); }
      MK.d0 = -1; MK.whole = false;
    }
    MK.mesh.geometry.setDrawRange(0, MK.n * 6);
    if (ST.d0 >= 0) {
      const n = ST.d1 - ST.d0 + 1;
      for (const k of SA) { const A = ST.geo.attributes[k]; if (ST.whole) part(A, 0, -1); else part(A, ST.d0 * 4, n * 4); }
      ST.d0 = -1; ST.whole = false;
    }
    ST.geo.instanceCount = ST.n; SU.uStT.value = ST.t; ST.ray = false;
    DN.length = 0;
    for (const s of CARS.values()) if (s.g > 0.015 || s.t > 0.015) { s.cd = (s.c.x - cam.x) ** 2 + (s.c.y - cam.z) ** 2; if (s.cd < 150 * 150) DN.push(s); }
    if (DN.length > 4) DN.sort(byD);
    const n = Math.min(4, DN.length); MUD.uMudN.value = n;
    for (let k = 0; k < n; k++) MUD.uMudP.value[k].set(DN[k].c.x, DN[k].c.y, DN[k].g, DN[k].t);
  }
  // the circuit: its ground, and the tone of its gravel (linear, js/render3d.js)
  function look(tr, tone) { TR = tr; if (tone) { SU.uStTone.value.copy(tone); MUD.uMudC.value.copy(tone).multiplyScalar(0.95); } }
  function clear() {
    for (const s of CARS.values()) if (s.st) { if (s.st.mesh.parent) s.st.mesh.parent.remove(s.st.mesh); s.st.geo.dispose(); }
    CARS.clear(); MK.head = MK.n = 0; MK.d0 = -1; MK.whole = false; ST.head = ST.n = 0; ST.d0 = -1; ST.whole = false; ST.t = 0; MUD.uMudN.value = 0;
    if (MK.mesh) MK.mesh.geometry.setDrawRange(0, 0); if (ST.geo) ST.geo.instanceCount = 0;
  }
  function build(scene) {
    if (!MK.mesh) buildMarks();
    if (!ST.mesh) { ST.geo = stoneGeo(MAXS); ST.mesh = new THREE.Mesh(ST.geo, stoneMat()); ST.mesh.frustumCulled = false; ST.mesh.receiveShadow = true; ST.mesh.matrixAutoUpdate = false; ST.mesh.name = 'stones'; ST.mesh.userData.noProxy = true; }
    scene.add(MK.mesh, ST.mesh);
  }

  // ---------- the dust in the bodywork's shader ----------
  // (js/r3-car.js bodyPatch, every level of the car). vMud: this car's gravel and turf, 0 on a clean car, whose
  // pixels then do nothing here. Thickest low down, behind the front wheels, across the tail and on what faces up
  const BODY_VS = '#include <begin_vertex>\n  vMud = vec2(0.0); vMudP = transformed; for (int i = 0; i < 4; i++) { if (i >= uMudN) break; vec2 mq = modelMatrix[3].xz - uMudP[i].xy; if (dot(mq, mq) < 0.6) vMud = uMudP[i].zw; }';
  const BODY_FS = [
    '  float mudK = 0.0; if (vMud.x + vMud.y > 0.01) {',
    '    float my = vMudP.y, mz = abs(vMudP.z), fx = (vMudP.x - 0.75) / 0.75, hi = 1.0 - smoothstep(0.1, 0.9, my), fr = exp(-fx * fx) * smoothstep(0.25, 0.7, mz), rr = 1.0 - smoothstep(-2.5, -1.7, vMudP.x);',
    '    float up = smoothstep(0.35, 0.95, abs(inverseTransformDirection(normalize(vNormal), viewMatrix).y));',
    '    float n = mudN(vMudP * 9.0) * 0.5 + mudN(vMudP * 31.0) * 0.3 + mudN(vMudP * 95.0) * 0.2, wh = clamp(0.16 + 0.74 * hi + 0.45 * fr * (1.0 - smoothstep(0.4, 0.95, my)) + 0.5 * rr + 0.2 * up * hi, 0.0, 1.0);',
    // a thin even film the paint and the carbon still show through, and spatter in patches where most of it lands (as a near
    // solid coat it turned the black diffuser and its fences stone-coloured, and they stood out pale under the car)
    '    float gv = vMud.x * wh, tf = vMud.y * wh; float kg = uMudK * gv * (0.26 + 0.5 * smoothstep(0.62 - 0.35 * gv, 0.8, n)), kt = uMudK * 0.85 * smoothstep(0.74 - 0.4 * tf, 0.84 - 0.3 * tf, n) * smoothstep(0.02, 0.2, tf);',
    '    diffuseColor.rgb = mix(mix(diffuseColor.rgb, uMudC, kg), uMudT, kt); mudK = max(kg, kt); }'].join('\n');
  function bodyDust(sh) {
    Object.assign(sh.uniforms, MUD);
    sh.vertexShader = 'uniform vec4 uMudP[4]; uniform int uMudN; varying vec2 vMud; varying vec3 vMudP;\n' + sh.vertexShader.replace('#include <begin_vertex>', BODY_VS);
    sh.fragmentShader = ['varying vec2 vMud; varying vec3 vMudP; uniform vec3 uMudC; uniform vec3 uMudT; uniform float uMudK;',
      'float mudH(vec3 p) { p = fract(p * 0.1031); p += dot(p, p.zyx + 31.32); return fract((p.x + p.y) * p.z); }',
      'float mudN(vec3 p) { vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(mix(mudH(i), mudH(i + vec3(1, 0, 0)), f.x), mix(mudH(i + vec3(0, 1, 0)), mudH(i + vec3(1, 1, 0)), f.x), f.y), mix(mix(mudH(i + vec3(0, 0, 1)), mudH(i + vec3(1, 0, 1)), f.x), mix(mudH(i + vec3(0, 1, 1)), mudH(i + vec3(1, 1, 1)), f.x), f.y), f.z); }',
    ].join('\n') + '\n' + sh.fragmentShader
      .replace('#include <roughnessmap_fragment>', BODY_FS + '\n#include <roughnessmap_fragment>')
      .replace('#include <lights_physical_fragment>', '  roughnessFactor = mix(roughnessFactor, 0.95, mudK); metalnessFactor *= 1.0 - mudK;\n#include <lights_physical_fragment>')
      .replace('#include <lights_fragment_begin>', '#ifdef USE_CLEARCOAT\n  material.clearcoat *= 1.0 - mudK;\n#endif\n#include <lights_fragment_begin>');
  }

  F1.R3Dirt = { build, look, budget, clear, step, car, gone, ride, update, bodyDust, MUD, marks: MK, stones: ST, state: c => CARS.get(c) };
})(window);
