// Team and driver select: the team's car alone on a turntable in a small studio.
// The screen used to be a whole race behind the menus: a circuit built at start-up and again after
// every race, twenty cars simulated and drawn through the race's full picture, held in memory only
// to be looked at past the team list. It was slow to open and slow to browse. The studio is a
// backdrop, a floor, three lights and a reflection map of soft boxes; the car is drawn twice (itself
// and its reflection in the floor) into a multisampled target, then tone mapped onto the game's
// canvas with the race's own curve. Each team's car is made once (js/render3d.js showCarG: the
// race's car, its materials shared with the race) and kept, so changing team or driver swaps one
// object. Nothing here needs a circuit.
(function (G) {
  'use strict';
  const F1 = G.F1, THREE = G.THREE;
  if (!THREE) return;

  // the studio's colours (linear, before the tone curve): a charcoal room, darker at the floor
  const ROOM = { top: [0.034, 0.038, 0.046], low: [0.011, 0.012, 0.015], floor: [0.020, 0.021, 0.025] };
  const SPIN = 0.2; // the turntable, radians a second
  // How the car is shown. A menu skin (js/skins.js, SKINS.md) sets its own with view(): any of these fields.
  //   pos, at, fov   the camera, metres, the car at the origin, its nose along +x when ang is 0
  //   ang, spin      the turntable's angle now (radians; null leaves it turning on) and its speed (rad/s, 0 stands still)
  //   shift          [x, y], the picture moved by that share of the screen (+x right, +y down); null: as the present
  //                  screens have it (right of the team list, above the card; centred on a narrow screen)
  //   room           { top, low, floor } linear colours; glow, ring: strength of the team colour on the wall and floor
  //   exp, vignette  exposure and the darkening to the corners
  //   paint          function (ctx, w, h, team, driver): the wall is this 2D picture instead of the room, and the car
  //                  stands before it with its shade and a reflection of strength `mirror` (0 to 1)
  const VIEW = { pos: [-3.1, 2.75, 11.9], at: [0, 0.5, 0], fov: 29, ang: null, spin: SPIN, shift: null, room: ROOM, glow: 1, ring: 1, exp: 1.15, vignette: 0.55, paint: null, mirror: 0.13, shade: 1 };
  let V = Object.assign({}, VIEW);
  const S = { R: null, scene: null, cam: null, table: null, back: null, floor: null, rt: null, out: null, outCam: null, cars: new Map(), car: null, making: '', ang: 2.35, glow: new THREE.Color(), seen: false };

  const BACK_VS = 'varying vec3 vDir; void main(){ vDir = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }';
  const BACK_FS = `
uniform vec3 uTop, uLow, uGlow, uBack; uniform float uGlowK;
varying vec3 vDir;
void main(){
  vec3 d = normalize(vDir);
  vec3 c = mix(uLow, uTop, smoothstep(-0.02, 0.55, d.y));
  // the team's colour, a soft wash on the wall behind the car
  float b = max(dot(normalize(vec3(d.x, 0.0, d.z)), uBack), 0.0);
  c += uGlow * pow(b, 6.0) * exp(-max(d.y - 0.04, 0.0) * 5.0) * smoothstep(-0.04, 0.06, d.y) * 0.08 * uGlowK;
  gl_FragColor = vec4(c, 1.0);
}`;
  const FLOOR_VS = 'varying vec3 vW; void main(){ vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }';
  const FLOOR_FS = `
uniform vec3 uBase, uEdge, uGlow; uniform float uYaw, uRingK; uniform vec4 uBox;
varying vec3 vW;
float box(vec2 p, vec2 b){ vec2 d = abs(p) - b; return length(max(d, 0.0)) + min(max(d.x, d.y), 0.0); }
void main(){
  float r = length(vW.xz);
  // the pool of light under the soft box overhead
  vec3 c = uBase * (0.45 + 1.1 * exp(-r * r / 14.0));
  // the turntable's edge: a fine ring in the team's colour
  c += uGlow * 0.045 * (1.0 - smoothstep(0.0, 0.03, abs(r - 3.3))) * uRingK;
  // the car's shade on the floor: its footprint, softened (car frame: x forward, z across)
  float cs = cos(uYaw), sn = sin(uYaw);
  vec2 q = vec2(cs * vW.x - sn * vW.z, sn * vW.x + cs * vW.z) - uBox.xy;
  float d = box(q, uBox.zw);
  float sh = 1.0 - 0.72 * exp(-max(d, 0.0) * 4.5) * (0.55 + 0.45 * smoothstep(0.25, -0.35, d));
  c *= sh;
  // into the backdrop at its edge; the reflection of the car shows near it and fades with distance
  float e = smoothstep(4.5, 15.0, r);
  c = mix(c, uEdge, e);
  float a = mix(0.87, 1.0, smoothstep(1.0, 4.5, r));
  gl_FragColor = vec4(c, a);
}`;
  // Before a painted wall there is no floor to draw, only what the car does to it: first the car's mirror image
  // is let down to its strength (this picture multiplies what is there), then its shade is laid over it.
  const DIM_FS = `
uniform float uMirror; varying vec3 vW;
void main(){ gl_FragColor = vec4(0.0, 0.0, 0.0, uMirror * (1.0 - smoothstep(1.0, 4.5, length(vW.xz)))); }`;
  const SHADE_FS = `
uniform float uYaw, uShade; uniform vec4 uBox;
varying vec3 vW;
float box(vec2 p, vec2 b){ vec2 d = abs(p) - b; return length(max(d, 0.0)) + min(max(d.x, d.y), 0.0); }
void main(){
  float cs = cos(uYaw), sn = sin(uYaw);
  vec2 q = vec2(cs * vW.x - sn * vW.z, sn * vW.x + cs * vW.z) - uBox.xy;
  float d = box(q, uBox.zw);
  gl_FragColor = vec4(0.0, 0.0, 0.0, uShade * 0.72 * exp(-max(d, 0.0) * 4.5) * (0.55 + 0.45 * smoothstep(0.25, -0.35, d)));
}`;
  // (uCut 1: the car alone, over the painted wall tWall, or see-through for a photograph: uWall 0)
  const OUT_FS = () => `
uniform sampler2D tScene, tWall; uniform float uExp, uVig, uCut, uWall; varying vec2 vUv;
${F1.R3Post.TONE}
void main(){
  vec4 s = texture2D(tScene, vUv);
  vec2 q = vUv - 0.5;
  if (uCut > 0.5) {
    float a = clamp(s.a, 0.0, 1.0);
    vec3 c = toSRGB(agx(s.rgb / max(a, 1e-3) * uExp));
    if (uWall > 0.5) gl_FragColor = vec4(mix(texture2D(tWall, vUv).rgb * (1.0 - uVig * dot(q, q)), c, a), 1.0);
    else gl_FragColor = vec4(c, a);
    return;
  }
  vec3 c = agx(s.rgb * uExp);
  c *= 1.0 - uVig * dot(q, q);
  c = toSRGB(c);
  // (a dither, so the dark gradients of the room do not band)
  c += (fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453) - 0.5) / 255.0;
  gl_FragColor = vec4(c, 1.0);
}`;

  // A room of soft boxes for the paint to mirror: a broad one overhead, strips either side, a
  // smaller one behind, against dark walls. Rendered once into the scene's reflection map.
  function studioEnv(R) {
    const room = new THREE.Scene();
    const box = new THREE.BoxGeometry(1, 1, 1);
    const lit = k => new THREE.MeshBasicMaterial({ color: new THREE.Color(k, k, k * 1.04), side: THREE.DoubleSide });
    const walls = new THREE.Mesh(box, new THREE.MeshBasicMaterial({ color: new THREE.Color(0.018, 0.019, 0.022), side: THREE.BackSide }));
    walls.scale.set(30, 14, 30); walls.position.y = 6; room.add(walls);
    const panel = (k, sx, sy, sz, x, y, z) => { const m = new THREE.Mesh(box, lit(k)); m.scale.set(sx, sy, sz); m.position.set(x, y, z); room.add(m); };
    panel(5.5, 9, 0.1, 5, 0, 12.5, 0);       // overhead
    panel(2.6, 0.1, 2.2, 12, -14.5, 4, 0);   // strips left and right
    panel(2.0, 0.1, 2.2, 12, 14.5, 4, 0);
    panel(1.4, 8, 3, 0.1, 0, 5, -14.5);      // behind
    panel(0.08, 30, 0.1, 30, 0, -0.9, 0);    // the floor's faint bounce
    const pm = new THREE.PMREMGenerator(R);
    const t = pm.fromScene(room, 0.03).texture;
    pm.dispose(); box.dispose();
    room.traverse(o => { if (o.material) o.material.dispose(); });
    return t;
  }

  function build() {
    const R = S.R = F1.R3 && F1.R3.renderer;
    if (!R || !F1.R3.showCarG) return false;
    const sc = S.scene = new THREE.Scene();
    sc.userData.ofPicture = true; // (js/r3-firstuse.js)
    sc.environment = studioEnv(R);
    sc.add(new THREE.HemisphereLight('#dfe6f0', '#101114', 0.55));
    const dir = (c, k, x, y, z) => { const l = new THREE.DirectionalLight(c, k); l.position.set(x, y, z); sc.add(l, l.target); };
    dir('#fff6ec', 2.4, -6, 9, 7);   // key, from the front left and above
    dir('#e4ecff', 2.0, 7, 6, -8);   // rim, from behind
    dir('#ffffff', 0.5, 9, 3, 6);    // fill
    const col = a => new THREE.Color(a[0], a[1], a[2]);
    S.back = new THREE.Mesh(new THREE.SphereGeometry(40, 48, 24), new THREE.ShaderMaterial({
      uniforms: { uTop: { value: col(ROOM.top) }, uLow: { value: col(ROOM.low) }, uGlow: { value: S.glow }, uBack: { value: new THREE.Vector3(0, 0, -1) }, uGlowK: { value: 1 } },
      vertexShader: BACK_VS, fragmentShader: BACK_FS, side: THREE.BackSide, depthWrite: false,
    }));
    S.back.renderOrder = -2;
    const fg = new THREE.CircleGeometry(16, 128); fg.rotateX(-Math.PI / 2);
    S.floor = new THREE.Mesh(fg, new THREE.ShaderMaterial({
      uniforms: { uBase: { value: col(ROOM.floor) }, uEdge: { value: col(ROOM.low) }, uGlow: { value: S.glow }, uYaw: { value: 0 }, uRingK: { value: 1 }, uBox: { value: new THREE.Vector4(0, 0, 2.6, 0.8) } },
      vertexShader: FLOOR_VS, fragmentShader: FLOOR_FS, transparent: true,
    }));
    S.floor.renderOrder = -1; // (first of the see-through things: the decals on the car go over it)
    // (before a painted wall: the two steps above, on the same disc)
    const fu = S.floor.material.uniforms;
    S.dim = new THREE.Mesh(fg, new THREE.ShaderMaterial({
      uniforms: { uMirror: { value: VIEW.mirror } }, vertexShader: FLOOR_VS, fragmentShader: DIM_FS, transparent: true, depthWrite: false,
      blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.ZeroFactor, blendDst: THREE.SrcAlphaFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.SrcAlphaFactor,
    }));
    S.dim.renderOrder = -1;
    S.shade = new THREE.Mesh(fg, new THREE.ShaderMaterial({
      uniforms: { uYaw: fu.uYaw, uBox: fu.uBox, uShade: { value: 1 } }, vertexShader: FLOOR_VS, fragmentShader: SHADE_FS, transparent: true, depthWrite: false,
    }));
    S.shade.renderOrder = -0.5;
    S.dim.visible = S.shade.visible = false;
    S.table = new THREE.Group();
    sc.add(S.back, S.floor, S.dim, S.shade, S.table);
    S.cam = new THREE.PerspectiveCamera(29, 16 / 9, 0.3, 120);
    S.out = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({
      uniforms: { tScene: { value: null }, tWall: { value: null }, uExp: { value: VIEW.exp }, uVig: { value: VIEW.vignette }, uCut: { value: 0 }, uWall: { value: 0 } },
      vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
      fragmentShader: OUT_FS(), depthTest: false, depthWrite: false,
    }));
    S.out.frustumCulled = false;
    S.outScene = new THREE.Scene(); S.outScene.add(S.out);
    S.outCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    return true;
  }

  // one team's car with one driver's number and helmet, made the first time it is asked for
  function carFor(team, driver) {
    const it = carForG(team, driver);
    for (;;) {
      const r = it.next();
      if (r.done) return r.value;
    }
  }
  function* carForG(team, driver) {
    const key = team.id + '|' + driver;
    if (S.cars.has(key)) return S.cars.get(key);
    const o = yield* F1.R3.showCarG(team, team.drivers[driver][3]);
    if (S.cars.has(key)) return S.cars.get(key); // (asked for meanwhile, by a visit to team select)
    const body = o.userData.body;
    F1.R3Car.setLod(body, 0, false); // full detail; of the cockpit only the helmet, as from outside any car
    const b = new THREE.Box3().setFromObject(body);
    o.userData.box = new THREE.Vector4((b.min.x + b.max.x) / 2, (b.min.z + b.max.z) / 2, (b.max.x - b.min.x) / 2 * 0.9, (b.max.z - b.min.z) / 2 * 0.82);
    o.userData.mats = new Set();
    o.traverse(m => { if (m.isMesh) for (const q of Array.isArray(m.material) ? m.material : [m.material]) o.userData.mats.add(q); });
    S.cars.set(key, o);
    return o;
  }
  // What stands on the turntable for this team and driver: their car, or, while it is still being made, whatever stood there
  // before (nothing, when the models themselves are still loading: the menu is up before they are, js/startup.js)
  const FAR_BOX = new THREE.Vector4(1e9, 1e9, 1, 1), nobody = new THREE.Object3D();
  nobody.userData.box = FAR_BOX;
  function carOrLast(team, driver) {
    const key = team.id + '|' + driver;
    if (S.cars.has(key)) return S.cars.get(key);
    if (S.making !== key && (!team.car || F1.CarModels.has(team.car))) {
      S.making = key;
      F1.R3.stepG(carForG(team, driver)).catch(e => console.error('showroom car', e));
    }
    return S.car || nobody;
  }
  // Some of a car's programs asked for; true once all are. Its first time takes a few pictures: asked for in one go they held
  // the page for a twentieth of a second.
  const ASK_SLICE = 10; // ms
  function askPart(o) {
    const u = o.userData, end = performance.now() + ASK_SLICE;
    if (!u.toAsk) {
      u.toAsk = [];
      o.traverse(m => { if (m.isMesh) u.toAsk.push(m); });
    }
    while (u.toAsk.length && performance.now() < end) {
      const mesh = u.toAsk.pop(), alone = Object.assign(Object.create(mesh), { children: [] });
      try { S.R.compile(alone, S.cam, S.scene); } catch (e) { /* drawn as it is */ }
    }
    return !u.toAsk.length;
  }
  // A car is drawn once every program it needs is built. They are built off the main thread where
  // the browser allows (the materials are shared with the race, whose night or tunnel versions change
  // them), so the screen never waits on the compiler: a car still being built shows a moment later.
  // (called with the studio's target bound: a program is made for the target it draws into)
  function ready(o) {
    let sig = 0;
    for (const m of o.userData.mats) sig += m.version;
    const u = o.userData;
    if (u.sig === sig && !u.waiting) return true;
    if (u.sig !== sig) {
      if (u.sig === undefined && !askPart(o)) return false;
      u.sig = sig;
      try { S.R.compile(o, S.cam, S.scene); } catch (e) { /* drawn as it is */ }
      u.waiting = [...u.mats].map(m => S.R.properties.get(m).currentProgram).filter(Boolean);
    }
    u.waiting = u.waiting.filter(p => { try { return p.isReady && !p.isReady(); } catch (e) { return false; } });
    if (u.waiting.length) return false;
    u.waiting = null;
    return true;
  }

  // The patched car shaders (js/r3-shaders.js) read the race's shared uniforms: the floodlights,
  // the tunnel, fog, wet paint, the occlusion boxes of the cars near the race camera. While the
  // studio is drawn they hold studio values; the race's own come back after.
  const HALO = new THREE.Vector2(0, 0.4);
  let swaps = null;
  function studioUniforms(on) {
    if (!swaps) {
      const U3 = F1.R3S.U, SH = F1.R3Shadow.U;
      swaps = [[U3.uFloodOn, 0], [U3.uFogDensity, 0], [U3.uWet, 0], [U3.uTunBox, FAR_BOX], [U3.uHalo, HALO], [U3.uCarNight, 1], [U3.uDispK, 1], [SH.r3SunA, 0], [SH.uOccN, 0]]
        .filter(([u]) => u).map(([u, v]) => ({ u, v, was: null }));
    }
    for (const s of swaps) { if (on) { s.was = s.u.value; s.u.value = s.v; } else s.u.value = s.was; }
  }

  const V2 = new THREE.Vector2(), CLEAR = new THREE.Color();
  function size() {
    const R = S.R, v = R.getDrawingBufferSize(V2), w = Math.max(2, v.x), h = Math.max(2, v.y);
    if (!S.rt || S.rt.width !== w || S.rt.height !== h) {
      if (S.rt) S.rt.dispose();
      S.rt = new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType, samples: 4 });
      S.out.material.uniforms.tScene.value = S.rt.texture;
    }
    // the camera: a low three-quarter view, the frame shifted so the car sits right of the team list
    // and above the team card (on a narrow screen, centred over the list)
    aim(w, h, V);
  }
  function aim(w, h, v) {
    const cam = S.cam, sh = v.shift || (w / h > 1.25 ? [0.15, -0.1] : null);
    cam.fov = v.fov;
    cam.aspect = w / h;
    cam.position.set(v.pos[0], v.pos[1], v.pos[2]);
    cam.lookAt(v.at[0], v.at[1], v.at[2]);
    if (sh && (sh[0] || sh[1])) cam.setViewOffset(w, h, -w * sh[0], -h * sh[1], w, h); else cam.clearViewOffset();
    cam.updateProjectionMatrix();
    const b = S.back.material.uniforms, f = S.floor.material.uniforms, o = S.out.material.uniforms;
    b.uBack.value.set(-cam.position.x, 0, -cam.position.z).normalize();
    b.uTop.value.setRGB(...v.room.top); b.uLow.value.setRGB(...v.room.low); f.uBase.value.setRGB(...v.room.floor); f.uEdge.value.setRGB(...v.room.low);
    b.uGlowK.value = v.glow; f.uRingK.value = v.ring;
    o.uExp.value = v.exp; o.uVig.value = v.vignette;
    S.dim.material.uniforms.uMirror.value = v.mirror; S.shade.material.uniforms.uShade.value = v.shade;
  }

  // a skin's view of the car, or null for the game's own
  function view(v) {
    V = Object.assign({}, VIEW, v || {});
    if (V.ang != null) S.ang = V.ang;
    S.wallKey = null;
  }
  // the painted wall: drawn again only when the team, the driver or the screen changes (or repaint() asks)
  function wall(w, h, team, driver) {
    const key = w + 'x' + h + '|' + team.id + '|' + driver;
    if (S.wallKey === key) return;
    if (!S.wallTex || S.wallTex.image.width !== w || S.wallTex.image.height !== h) {
      if (S.wallTex) S.wallTex.dispose();
      const c = document.createElement('canvas'); c.width = w; c.height = h;
      S.wallTex = new THREE.CanvasTexture(c); // (its bytes go to the screen as they are: no colour conversion)
      S.wallTex.generateMipmaps = false; S.wallTex.minFilter = THREE.LinearFilter;
    }
    const x = S.wallTex.image.getContext('2d');
    x.setTransform(1, 0, 0, 1, 0, 0); x.clearRect(0, 0, w, h);
    try { V.paint(x, w, h, team, driver); } catch (e) { console.error('showroom paint', e); }
    S.wallTex.needsUpdate = true;
    S.wallKey = key;
  }
  // the car (and its image in the floor) into the bound target: `cut` on nothing, else in the room; no shade on the floor while the car is not `shown` yet
  function drawCar(cut, shown) {
    const R = S.R, ac = R.autoClear, ca = R.getClearAlpha();
    R.getClearColor(CLEAR);
    studioUniforms(true);
    S.back.visible = !cut; S.dim.visible = S.shade.visible = false;
    if (cut) R.setClearColor(0x000000, 0);
    try {
      // the car's reflection: the turntable mirrored under the floor, with the room behind it
      S.floor.visible = false; S.table.scale.y = -1;
      R.render(S.scene, S.cam);
      // then the floor over it, and the car
      S.floor.visible = !cut; S.dim.visible = S.shade.visible = cut && shown; S.back.visible = false; S.table.scale.y = 1;
      R.autoClear = false; R.clearDepth();
      R.render(S.scene, S.cam);
    } finally {
      S.back.visible = S.floor.visible = true; S.dim.visible = S.shade.visible = false; R.autoClear = ac;
      if (cut) R.setClearColor(CLEAR, ca);
      studioUniforms(false);
    }
  }

  // the frame: dt seconds since the last, team and driver to show
  const tint = new Map();
  function render(dt, team, driver) {
    if (!S.scene && !build()) return;
    const R = S.R;
    if (F1.R3.busy) return;
    size();
    // (the car before stays until the next one can be drawn)
    const next = carOrLast(team, driver), fit = next !== nobody && alone(next, drawable), want = fit || !S.car ? next : S.car;
    if (S.car !== want) { if (S.car) S.table.remove(S.car); S.car = want; S.table.add(want); }
    // the turntable turns; the team's colour comes up on the wall and the ring
    dt = Math.min(dt, 0.1);
    S.ang += V.spin * dt;
    S.table.rotation.y = S.ang;
    if (!tint.has(team)) tint.set(team, new THREE.Color(team.base === '#121417' ? team.accent : team.base).convertSRGBToLinear());
    S.glow.lerp(tint.get(team), S.seen ? 1 - Math.exp(-dt * 6) : 1);
    S.seen = true;
    const fu = S.floor.material.uniforms;
    fu.uYaw.value = S.ang; fu.uBox.value.copy(want.userData.box);
    const tm = R.toneMapping, prev = R.getRenderTarget();
    R.toneMapping = THREE.NoToneMapping;
    R.setRenderTarget(S.rt);
    want.visible = want === next ? fit : want !== nobody && ready(want);
    // (shown: the car asked for really stands there; until then a skin may keep its photograph)
    F1.R3Show.shown = want.visible && want === S.cars.get(team.id + '|' + driver);
    const cut = !!V.paint, o = S.out.material.uniforms;
    if (cut) wall(S.rt.width, S.rt.height, team, driver);
    drawCar(cut, want.visible);
    o.uCut.value = cut ? 1 : 0; o.uWall.value = cut ? 1 : 0; o.tWall.value = cut ? S.wallTex : null;
    R.setRenderTarget(null);
    R.render(S.outScene, S.outCam);
    R.toneMapping = tm; R.setRenderTarget(prev);
  }

  // `work` done with this car alone on the turntable and the studio's target bound; whatever the player is looking at stands
  // there again afterwards.
  function alone(o, work) {
    const R = S.R, prev = R.getRenderTarget(), others = S.table.children.slice(), shown = o.visible;
    size();
    S.table.clear();
    S.table.add(o);
    o.visible = true;
    try {
      R.setRenderTarget(S.rt);
      return work(o);
    } finally {
      R.setRenderTarget(prev);
      S.table.remove(o);
      for (const other of others) S.table.add(other);
      o.visible = shown;
    }
  }
  function drawOnce() {
    studioUniforms(true);
    try { S.R.render(S.scene, S.cam); } catch (e) { /* drawn on first show instead */ } finally { studioUniforms(false); }
  }

  // A car's first picture, drawn a few programs at a time where nobody sees it: on Direct3D a program is only finished at its
  // first draw, and the menu stood still for 1.7 s when a car first came onto the turntable.
  const met = new WeakMap();
  async function firstDraw(o, stopped) {
    const u = o.userData;
    if (u.drawn) return;
    u.drawing = true;
    await F1.R3FirstUse.learn(S.R, stopped);
    await F1.R3FirstUse.inPortions(S.R, () => alone(o, drawOnce), stopped, met);
    u.drawn = !stopped();
    u.drawing = false;
  }
  const left = () => !S.seen;
  function drawable(o) {
    if (!ready(o)) return false;
    if (!o.userData.drawn && !o.userData.drawing) {
      firstDraw(o, left).catch(() => { o.userData.drawn = true; /* drawn as it is */ });
    }
    return !!o.userData.drawn;
  }

  // Every team's car made and its programs built and drawn once.
  // One car a task, for the menu to answer between them. `stopped` says that a race is loading: what is not done by then is
  // done when that car is first seen.
  const BUILD_WAIT = 30000;
  async function warm(stopped) {
    if (!S.scene && !build()) return;
    const cars = [], t0 = performance.now(), pause = () => new Promise(res => { F1.U.later(res, 0); });
    for (const team of F1.Data.TEAMS) {
      const car = await F1.R3.stepG(carForG(team, 0), 8, stopped);
      if (stopped()) return;
      cars.push(car);
    }
    for (const car of cars) {
      alone(car, ready);
      await pause();
    }
    for (const car of cars) {
      while (!stopped() && !alone(car, ready) && performance.now() - t0 < BUILD_WAIT) await F1.U.wait(15);
      if (stopped()) return;
      await firstDraw(car, stopped);
      await pause();
    }
  }

  // Team select is open: the teams not looked at yet are made ready behind the one that is, once the next race's own things
  // are. Not before anybody looks: their programs are a quarter of all the game has, and the default menus show photographs.
  let warming = false;
  async function opened(stopped) {
    if (warming) return;
    warming = true;
    await F1.Startup.finished;
    await warm(stopped);
    warming = false;
  }

  // A photograph of a car on nothing (its own shade under it): RGBA bytes, top row first, w by h. For the menus'
  // still pictures (tools/skincars.py); v is a view as above, `ang` the angle it is taken from.
  function photo(team, driver, v, w, h) {
    if (!S.scene && !build()) return null;
    const R = S.R, view = Object.assign({}, VIEW, { mirror: 0, shift: [0, 0] }, v), car = carFor(team, driver);
    const tm = R.toneMapping, prev = R.getRenderTarget(), o = S.out.material.uniforms, was = S.car, ang = S.table.rotation.y;
    const rt = new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType, samples: 4 }), out = new THREE.WebGLRenderTarget(w, h);
    if (was) S.table.remove(was);
    S.table.add(car); car.visible = true;
    aim(w, h, view);
    S.table.rotation.y = view.ang || 0;
    const fu = S.floor.material.uniforms; fu.uYaw.value = view.ang || 0; fu.uBox.value.copy(car.userData.box);
    const px = new Uint8Array(w * h * 4);
    R.toneMapping = THREE.NoToneMapping;
    try {
      R.setRenderTarget(rt); drawCar(true, true);
      o.tScene.value = rt.texture; o.uCut.value = 1; o.uWall.value = 0;
      R.setRenderTarget(out); R.render(S.outScene, S.outCam);
      R.readRenderTargetPixels(out, 0, 0, w, h, px);
    } finally {
      R.toneMapping = tm; R.setRenderTarget(prev);
      o.tScene.value = S.rt ? S.rt.texture : null; o.uCut.value = 0;
      S.table.remove(car); if (was) S.table.add(was);
      S.table.rotation.y = ang; rt.dispose(); out.dispose();
    }
    const top = new Uint8Array(px.length), row = w * 4;
    for (let y = 0; y < h; y++) top.set(px.subarray(y * row, (y + 1) * row), (h - 1 - y) * row);
    return top;
  }

  // off screen: the studio's picture goes (the cars stay, for next time)
  function hide() {
    if (S.rt) { S.rt.dispose(); S.rt = null; }
    if (S.wallTex) { S.wallTex.dispose(); S.wallTex = null; S.wallKey = null; S.out.material.uniforms.tWall.value = null; }
    S.seen = false;
  }

  F1.R3Show = { render, opened, hide, view, photo, VIEW, repaint: () => { S.wallKey = null; } };
})(typeof window !== 'undefined' ? window : globalThis);
