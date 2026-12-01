// Team and driver select: the team's car alone on a turntable in a small studio.
// The screen used to be a whole race behind the menus: a circuit built at start-up and again after
// every race, twenty cars simulated and drawn through the race's full picture, held in memory only
// to be looked at past the team list. It was slow to open and slow to browse. The studio is a
// backdrop, a floor, three lights and a reflection map of soft boxes; the car is drawn twice (itself
// and its reflection in the floor) into a multisampled target, then tone mapped onto the game's
// canvas with the race's own curve. Each team's car is made once (js/render3d.js showCar: the
// race's car, its materials shared with the race) and kept, so changing team or driver swaps one
// object. Nothing here needs a circuit.
(function (G) {
  'use strict';
  const F1 = G.F1, THREE = G.THREE;
  if (!THREE) return;

  // the studio's colours (linear, before the tone curve): a charcoal room, darker at the floor
  const ROOM = { top: [0.034, 0.038, 0.046], low: [0.011, 0.012, 0.015], floor: [0.020, 0.021, 0.025] };
  const SPIN = 0.2; // the turntable, radians a second
  const S = { R: null, scene: null, cam: null, table: null, back: null, floor: null, rt: null, out: null, outCam: null, cars: new Map(), car: null, ang: 2.35, glow: new THREE.Color(), seen: false };

  const BACK_VS = 'varying vec3 vDir; void main(){ vDir = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }';
  const BACK_FS = `
uniform vec3 uTop, uLow, uGlow, uBack;
varying vec3 vDir;
void main(){
  vec3 d = normalize(vDir);
  vec3 c = mix(uLow, uTop, smoothstep(-0.02, 0.55, d.y));
  // the team's colour, a soft wash on the wall behind the car
  float b = max(dot(normalize(vec3(d.x, 0.0, d.z)), uBack), 0.0);
  c += uGlow * pow(b, 6.0) * exp(-max(d.y - 0.04, 0.0) * 5.0) * smoothstep(-0.04, 0.06, d.y) * 0.08;
  gl_FragColor = vec4(c, 1.0);
}`;
  const FLOOR_VS = 'varying vec3 vW; void main(){ vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }';
  const FLOOR_FS = `
uniform vec3 uBase, uEdge, uGlow; uniform float uYaw; uniform vec4 uBox;
varying vec3 vW;
float box(vec2 p, vec2 b){ vec2 d = abs(p) - b; return length(max(d, 0.0)) + min(max(d.x, d.y), 0.0); }
void main(){
  float r = length(vW.xz);
  // the pool of light under the soft box overhead
  vec3 c = uBase * (0.45 + 1.1 * exp(-r * r / 14.0));
  // the turntable's edge: a fine ring in the team's colour
  c += uGlow * 0.045 * (1.0 - smoothstep(0.0, 0.03, abs(r - 3.3)));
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
  const OUT_FS = () => `
uniform sampler2D tScene; uniform float uExp; varying vec2 vUv;
${F1.R3Post.TONE}
void main(){
  vec3 c = agx(texture2D(tScene, vUv).rgb * uExp);
  vec2 q = vUv - 0.5;
  c *= 1.0 - 0.55 * dot(q, q);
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
    if (!R || !F1.R3.showCar) return false;
    const sc = S.scene = new THREE.Scene();
    sc.environment = studioEnv(R);
    sc.add(new THREE.HemisphereLight('#dfe6f0', '#101114', 0.55));
    const dir = (c, k, x, y, z) => { const l = new THREE.DirectionalLight(c, k); l.position.set(x, y, z); sc.add(l, l.target); };
    dir('#fff6ec', 2.4, -6, 9, 7);   // key, from the front left and above
    dir('#e4ecff', 2.0, 7, 6, -8);   // rim, from behind
    dir('#ffffff', 0.5, 9, 3, 6);    // fill
    const col = a => new THREE.Color(a[0], a[1], a[2]);
    S.back = new THREE.Mesh(new THREE.SphereGeometry(40, 48, 24), new THREE.ShaderMaterial({
      uniforms: { uTop: { value: col(ROOM.top) }, uLow: { value: col(ROOM.low) }, uGlow: { value: S.glow }, uBack: { value: new THREE.Vector3(0, 0, -1) } },
      vertexShader: BACK_VS, fragmentShader: BACK_FS, side: THREE.BackSide, depthWrite: false,
    }));
    S.back.renderOrder = -2;
    const fg = new THREE.CircleGeometry(16, 128); fg.rotateX(-Math.PI / 2);
    S.floor = new THREE.Mesh(fg, new THREE.ShaderMaterial({
      uniforms: { uBase: { value: col(ROOM.floor) }, uEdge: { value: col(ROOM.low) }, uGlow: { value: S.glow }, uYaw: { value: 0 }, uBox: { value: new THREE.Vector4(0, 0, 2.6, 0.8) } },
      vertexShader: FLOOR_VS, fragmentShader: FLOOR_FS, transparent: true,
    }));
    S.floor.renderOrder = -1; // (first of the see-through things: the decals on the car go over it)
    S.table = new THREE.Group();
    sc.add(S.back, S.floor, S.table);
    S.cam = new THREE.PerspectiveCamera(29, 16 / 9, 0.3, 120);
    S.out = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({
      uniforms: { tScene: { value: null }, uExp: { value: 1.15 } },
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
    const key = team.id + '|' + driver;
    let o = S.cars.get(key);
    if (o) return o;
    o = F1.R3.showCar(team, team.drivers[driver][3]);
    const body = o.userData.body;
    F1.R3Car.setLod(body, 0, false); // full detail; of the cockpit only the helmet, as from outside any car
    const b = new THREE.Box3().setFromObject(body);
    o.userData.box = new THREE.Vector4((b.min.x + b.max.x) / 2, (b.min.z + b.max.z) / 2, (b.max.x - b.min.x) / 2 * 0.9, (b.max.z - b.min.z) / 2 * 0.82);
    o.userData.mats = new Set();
    o.traverse(m => { if (m.isMesh) for (const q of Array.isArray(m.material) ? m.material : [m.material]) o.userData.mats.add(q); });
    S.cars.set(key, o);
    return o;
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
  const FAR_BOX = new THREE.Vector4(1e9, 1e9, 1, 1), HALO = new THREE.Vector2(0, 0.4), DAY = new THREE.Vector2(1, 1);
  let swaps = null;
  function studioUniforms(on) {
    if (!swaps) {
      const U3 = F1.R3S.U, SH = F1.R3Shadow.U;
      swaps = [[U3.uFloodOn, 0], [U3.uFogDensity, 0], [U3.uWet, 0], [U3.uTunBox, FAR_BOX], [U3.uHalo, HALO], [U3.uCarNight, DAY], [U3.uDispK, 1], [SH.r3SunA, 0], [SH.uOccN, 0]]
        .filter(([u]) => u).map(([u, v]) => ({ u, v, was: null }));
    }
    for (const s of swaps) { if (on) { s.was = s.u.value; s.u.value = s.v; } else s.u.value = s.was; }
  }

  const V2 = new THREE.Vector2();
  function size() {
    const R = S.R, v = R.getDrawingBufferSize(V2), w = Math.max(2, v.x), h = Math.max(2, v.y);
    if (!S.rt || S.rt.width !== w || S.rt.height !== h) {
      if (S.rt) S.rt.dispose();
      S.rt = new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType, samples: 4 });
      S.out.material.uniforms.tScene.value = S.rt.texture;
    }
    // the camera: a low three-quarter view, the frame shifted so the car sits right of the team list
    // and above the team card (on a narrow screen, centred over the list)
    const cam = S.cam, wide = w / h > 1.25;
    cam.aspect = w / h;
    cam.position.set(-3.1, 2.75, 11.9);
    cam.lookAt(0, 0.5, 0);
    if (wide) cam.setViewOffset(w, h, -w * 0.15, h * 0.1, w, h); else cam.clearViewOffset();
    cam.updateProjectionMatrix();
    S.back.material.uniforms.uBack.value.set(-cam.position.x, 0, -cam.position.z).normalize();
  }

  // the frame: dt seconds since the last, team and driver to show
  const tint = new Map();
  function render(dt, team, driver) {
    if (!S.scene && !build()) return;
    const R = S.R;
    if (F1.R3.busy) return;
    size();
    const want = carFor(team, driver);
    if (S.car !== want) { if (S.car) S.table.remove(S.car); S.car = want; S.table.add(want); }
    // the turntable turns; the team's colour comes up on the wall and the ring
    dt = Math.min(dt, 0.1);
    S.ang += SPIN * dt;
    S.table.rotation.y = S.ang;
    if (!tint.has(team)) tint.set(team, new THREE.Color(team.base === '#121417' ? team.accent : team.base).convertSRGBToLinear());
    S.glow.lerp(tint.get(team), S.seen ? 1 - Math.exp(-dt * 6) : 1);
    S.seen = true;
    const fu = S.floor.material.uniforms;
    fu.uYaw.value = S.ang; fu.uBox.value.copy(want.userData.box);
    const tm = R.toneMapping, ac = R.autoClear, prev = R.getRenderTarget();
    R.toneMapping = THREE.NoToneMapping;
    R.setRenderTarget(S.rt);
    want.visible = true;
    want.visible = ready(want);
    studioUniforms(true);
    try {
      // the car's reflection: the turntable mirrored under the floor, with the room behind it
      S.floor.visible = false; S.table.scale.y = -1;
      R.render(S.scene, S.cam);
      // then the floor over it, and the car
      S.floor.visible = true; S.back.visible = false; S.table.scale.y = 1;
      R.autoClear = false; R.clearDepth();
      R.render(S.scene, S.cam);
    } finally {
      S.back.visible = true; R.autoClear = ac;
      studioUniforms(false);
    }
    R.setRenderTarget(null);
    R.render(S.outScene, S.outCam);
    R.toneMapping = tm; R.setRenderTarget(prev);
  }

  // At start-up: every team's car made and its programs built and drawn once (on Direct3D a
  // program is only finished at its first draw), so the first visit to team select waits on nothing.
  function warm() {
    if (!S.scene && !build()) return Promise.resolve();
    const R = S.R, cars = F1.Data.TEAMS.map(t => carFor(t, 0));
    size();
    for (const o of cars) S.table.add(o);
    { const prev = R.getRenderTarget(); R.setRenderTarget(S.rt); cars.forEach(ready); R.setRenderTarget(prev); }
    return new Promise(res => {
      const t0 = performance.now();
      const poll = () => {
        if (!cars.every(ready) && performance.now() - t0 < 30000) { F1.U.later(poll, 15); return; }
        // (one car drawn per task, so the boot screen moves between them: on Direct3D each first
        // draw finishes its programs, and the whole grid in one draw held the page for seconds)
        let k = 0;
        const draw = () => {
          const prev = R.getRenderTarget();
          studioUniforms(true);
          cars.forEach((o, i) => { o.visible = i === k; });
          try { R.setRenderTarget(S.rt); R.render(S.scene, S.cam); } catch (e) { /* drawn on first show instead */ } finally { studioUniforms(false); R.setRenderTarget(prev); }
          if (++k < cars.length) { F1.U.later(draw, 0); return; }
          for (const o of cars) { o.visible = true; S.table.remove(o); }
          S.car = null;
          res();
        };
        draw();
      };
      poll();
    });
  }

  // off screen: the studio's picture goes (the cars stay, for next time)
  function hide() {
    if (S.rt) { S.rt.dispose(); S.rt = null; }
    S.seen = false;
  }

  F1.R3Show = { render, warm, hide };
})(typeof window !== 'undefined' ? window : globalThis);
