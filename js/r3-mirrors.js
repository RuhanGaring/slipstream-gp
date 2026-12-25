// What the cars mirror where there is no live cube (Low and below, and Medium). They mirrored the sky photo alone there: blue
// under a grey sky, bright where stands, trees and houses are, and nearly black under floodlights. A race keeps one hour and
// one weather, so the surroundings are drawn once, at a few places round the lap and one in the tunnel, filtered as the live
// cube is, and kept. The cars read one small map: the two places the car is between, mixed, with the floodlights it sees now
// laid over them (js/r3-mirrorlamps.js). It is drawn again only when that has changed enough to show.
//
// All of them are made behind the loading screen (warm), once for a circuit, an hour and a weather. Only where the light changes
// during a race, or the preset does, are they made in the race: in small steps, FRAME_COST a frame, in driving order, and where a
// circuit has none yet the last place that is done stands for the ones to come.
//
// js/render3d.js owns the light, the scenery and the cube, and hands over what is needed of them (host, see mirrorHost there).
(function () {
  'use strict';
  const F1 = window.F1 || (window.F1 = {}), THREE = window.THREE, U = F1.U;
  if (!THREE) return;

  const PLACES = 6;                      // round the lap, evenly; the tunnel has its own
  // a face, in pixels: 1.6 MB a place. By night the sky map is painted at 256, and six of those are 40 MB
  const MAX_SIZE = 128;
  const DRAW_COST = 1500;                // triangles one draw counts as
  const PART_COST = 20000, FRAME_COST = 20000; // triangles: one part of a picture, and what a frame of the race gives
  const FRAME_MS = 1;                    // and no more of this thread than that
  const OTHER_HOUR = 0.5;                // hours from the pictures' own before they show another time of day
  const ALONE = Infinity;                // the cost of a step that takes no other with it
  // new pictures come up; other light must have stood that long; how often it is looked at
  const FADE_MS = 1000, SETTLE_MS = 1500, LOOK_MS = 250;
  const PHOTO_MS = 4000;                 // the longest the loading screen waits for the sky's photo
  const MOVED = 0.2;                     // m the car moves before its lamps are laid anew
  const MIX_STEP = 0.02, ROOF_STEP = 0.03; // changes of the mix too small to show
  const SHADOW_SIZE = 1024, SHADOW_REACH = 260, SHADOW_HEIGHT = 800; // the sun's shadow round a place: pixels, m

  // ---------- drawing the scenery a part at a time ----------
  const sphere = new THREE.Sphere(), frustum = new THREE.Frustum(), viewProjection = new THREE.Matrix4();
  function costOf(mesh) {
    const g = mesh.geometry, corners = g.index ? g.index.count : g.attributes.position.count;
    return corners / 3 * (mesh.isInstancedMesh ? mesh.count : g.isInstancedBufferGeometry ? g.instanceCount : 1) + DRAW_COST;
  }
  function inView(mesh) {
    const holder = mesh.isInstancedMesh ? mesh : mesh.geometry;
    if (!holder.boundingSphere) holder.computeBoundingSphere();
    return !mesh.frustumCulled || frustum.intersectsSphere(sphere.copy(holder.boundingSphere).applyMatrix4(mesh.matrixWorld));
  }
  // The scenery as one camera sees it, in one draw or, during a race, some meshes at a time
  class PartedDraw {
    constructor(renderer, scenery, whole) {
      this.renderer = renderer;
      this.scenery = scenery;
      this.whole = whole;
      this.parts = null;
      this.drawn = 0;
      this.done = false;
    }
    split(camera) {
      camera.updateMatrixWorld();
      frustum.setFromProjectionMatrix(
        viewProjection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse), this.renderer.coordinateSystem
      );
      const parts = [new Set()];
      let filled = 0;
      for (const mesh of this.scenery.children) {
        if (mesh.userData.keep || !mesh.visible || !inView(mesh)) continue;
        const cost = costOf(mesh);
        if (filled && filled + cost > PART_COST) {
          parts.push(new Set());
          filled = 0;
        }
        filled += cost;
        parts[parts.length - 1].add(mesh);
      }
      return parts;
    }
    measured(camera) {
      const info = this.renderer.info, calls = info.autoReset ? 0 : info.render.calls,
        triangles = info.autoReset ? 0 : info.render.triangles;
      this.renderer.render(this.scenery, camera);
      return (info.render.calls - calls) * DRAW_COST + info.render.triangles - triangles;
    }
    // draws the next part and says what it cost
    draw(camera) {
      if (this.whole) {
        this.done = true;
        return this.measured(camera);
      }
      if (!this.parts) this.parts = this.split(camera);
      const { renderer, scenery, parts } = this, first = this.drawn === 0, last = this.drawn >= parts.length - 1,
        part = parts[this.drawn++];
      this.done = last;
      // (what is laid over all of it, cloud, roof and lamps, goes with the first or the last part, by its place in the order)
      const out = o => (o.userData.keep ? (o.renderOrder < 0 ? !first : !last) : !part.has(o));
      const hidden = scenery.children.filter(o => o.visible && out(o)), autoClear = renderer.autoClear, background = scenery.background;
      for (const o of hidden) o.visible = false;
      if (!first) {
        renderer.autoClear = false;
        scenery.background = null;
      }
      try { return this.measured(camera); } finally {
        renderer.autoClear = autoClear;
        scenery.background = background;
        for (const o of hidden) o.visible = true;
      }
    }
  }

  // The sun's shadow of the scenery round one place
  class PlaceShadow {
    constructor(renderer, sunDir) {
      this.renderer = renderer;
      this.sunDir = sunDir.clone();
      this.target = new THREE.WebGLRenderTarget(SHADOW_SIZE, SHADOW_SIZE);
      this.camera = new THREE.OrthographicCamera(-SHADOW_REACH, SHADOW_REACH, SHADOW_REACH, -SHADOW_REACH, 1, SHADOW_HEIGHT * 2);
      this.depth = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, side: THREE.DoubleSide });
    }
    aim(position) {
      const camera = this.camera, steep = Math.abs(this.sunDir.y) > 0.95;
      camera.position.copy(position).addScaledVector(this.sunDir, SHADOW_HEIGHT);
      camera.up.set(steep ? 1 : 0, steep ? 0 : 1, 0);
      camera.lookAt(position);
      camera.updateMatrixWorld(true);
      camera.updateProjectionMatrix();
    }
    draw(pass) {
      const { renderer } = this, scenery = pass.scenery, background = scenery.background;
      const hidden = scenery.children.filter(o => o.visible && (o.userData.crown || o.userData.keep));
      for (const o of hidden) o.visible = false;
      scenery.background = null;
      scenery.overrideMaterial = this.depth;
      try {
        renderer.setRenderTarget(this.target);
        renderer.setClearColor(0xffffff, 1);
        if (!pass.drawn) renderer.clear();
        return pass.draw(this.camera);
      } finally {
        scenery.overrideMaterial = null;
        scenery.background = background;
        for (const o of hidden) o.visible = true;
      }
    }
    // as the scenery's material reads it
    map() {
      const toTexture = new THREE.Matrix4().set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1);
      return {
        texture: this.target.texture, matrix: toTexture.multiply(this.camera.projectionMatrix).multiply(this.camera.matrixWorldInverse)
      };
    }
    dispose() {
      this.target.dispose();
      this.depth.dispose();
    }
  }

  // ---------- the map the cars read ----------
  // a cube's side: which of u, v, 1 goes along x, y, z, and its sign
  const FACES = [
    [2, 1, 0, 1, 1, 1], [0, 2, 1, -1, 1, -1], [0, 1, 2, -1, 1, 1], [2, 1, 0, -1, 1, -1], [0, 2, 1, -1, -1, 1], [0, 1, 2, 1, 1, -1]
  ];
  // The filtered map's layout as one mesh (three's PMREMGenerator: its levels' planes, sizes and blurs), every corner with the
  // direction it stands for and its level's blur. The last and widest level, the only one the surfaces' diffuse light is read from
  // (three's getIBLIrradiance), says 0: see the lamps in MIX_FRAGMENT
  function filterLayout(filter, width, height) {
    const corners = [], directions = [];
    filter._lodPlanes.forEach((plane, level) => {
      const size = filter._sizeLods[level], x0 = 3 * size * Math.max(0, level - filter._lodMax + 4), y0 = 4 * (filter._cubeSize - size),
        blur = level === filter._lodPlanes.length - 1 ? 0 : filter._sigmas[level] || 0.6 / size;
      const { position, uv, faceIndex } = plane.attributes;
      for (let i = 0; i < position.count; i++) {
        corners.push((x0 + (position.getX(i) + 1) * 1.5 * size) / width * 2 - 1, (y0 + (position.getY(i) + 1) * size) / height * 2 - 1, 0);
        const on = [2 * uv.getX(i) - 1, 2 * uv.getY(i) - 1, 1], [a, b, c, sa, sb, sc] = FACES[faceIndex.getX(i)];
        directions.push(on[a] * sa, on[b] * sb, on[c] * sc, blur);
      }
    });
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(corners, 3));
    g.setAttribute('aDir', new THREE.Float32BufferAttribute(directions, 4));
    return g;
  }
  const MIX_VERTEX = `
attribute vec4 aDir; varying vec3 vDir; flat varying float vBlur;
void main() { vDir = aDir.xyz; vBlur = aDir.w * aDir.w; gl_Position = vec4(position.xy, 0.0, 1.0); }`;
  const MIX_FRAGMENT = `
uniform sampler2D uFrom, uTo, uTunnel; uniform vec2 uMix; uniform float uAlpha;
uniform int uLights; uniform vec3 uLightCol; uniform vec4 uLight[${F1.R3MirrorLamps.MAX}]; uniform float uSpread[${F1.R3MirrorLamps.MAX}];
varying vec3 vDir; flat varying float vBlur;
void main() {
  ivec2 p = ivec2(gl_FragCoord.xy);
  vec4 c = mix(texelFetch(uFrom, p, 0), texelFetch(uTo, p, 0), uMix.x);
  if (uMix.y > 0.0) c = mix(c, texelFetch(uTunnel, p, 0), uMix.y);
  // (not into the level that gives diffuse light: the floodlights light every surface themselves, js/r3-shaders.js, and counted
  // again here they made black tyres grey)
  if (uLights > 0 && vBlur > 0.0) {
    vec3 d = normalize(vDir); float light = 0.0;
    for (int i = 0; i < uLights; i++) {
      float sharp = 1.0 / (vBlur + uSpread[i]);
      light += uLight[i].w * sharp * exp(-(1.0 - dot(d, uLight[i].xyz)) * sharp);
    }
    c.rgb += uLightCol * light;
  }
  gl_FragColor = vec4(c.rgb, uAlpha);
}`;
  class Mixer {
    constructor() {
      const n = F1.R3MirrorLamps.MAX;
      this.uniforms = {
        uFrom: { value: null }, uTo: { value: null }, uTunnel: { value: null }, uMix: { value: new THREE.Vector2() }, uAlpha: { value: 1 },
        uLights: { value: 0 }, uLightCol: { value: new THREE.Color() },
        uLight: { value: Array.from({ length: n }, () => new THREE.Vector4()) }, uSpread: { value: new Array(n).fill(0) } };
      this.sheet = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.ShaderMaterial({
        depthTest: false, depthWrite: false, toneMapped: false, transparent: true, side: THREE.DoubleSide, uniforms: this.uniforms,
        vertexShader: MIX_VERTEX, fragmentShader: MIX_FRAGMENT
      }));
      this.sheet.frustumCulled = false;
      this.scene = new THREE.Scene();
      this.scene.add(this.sheet);
      this.camera = new THREE.Camera();
      this.size = 0;
    }
    fit(size, filter, out) {
      if (this.size === size) return;
      this.sheet.geometry.dispose();
      this.sheet.geometry = filterLayout(filter, out.width, out.height);
      this.size = size;
    }
    draw(renderer, out) {
      const target = renderer.getRenderTarget(), shadows = renderer.shadowMap.autoUpdate, autoClear = renderer.autoClear;
      out.viewport.set(0, 0, out.width, out.height);
      out.scissorTest = false;
      renderer.shadowMap.autoUpdate = false;
      renderer.autoClear = false;
      renderer.setRenderTarget(out);
      renderer.render(this.scene, this.camera);
      renderer.setRenderTarget(target);
      renderer.shadowMap.autoUpdate = shadows;
      renderer.autoClear = autoClear;
    }
  }

  // ---------- the pictures ----------
  const letGo = places => { for (const p of places) if (p && p.map) p.map.dispose(); };

  class Mirrors {
    constructor(host) {
      this.host = host;
      this.failed = false;
      // (the pictures being made, for which light and hour, and whether each is drawn in one go)
      this.job = null;
      this.jobLight = '';
      this.jobHour = 0;
      this.whole = true;
      this.scenery = null;
      this.sceneryOf = null;
      this.sceneryMat = null;
      this.mixer = null;
      this.smallFilter = null;
      this.empty();
    }
    empty() {
      // (the pictures, the circuit, the light and the hour they are of)
      this.places = [];
      this.tunnel = null;
      this.root = null;
      this.light = '';
      this.hour = 0;
      // (the light there is now, since when, and when it was looked at)
      this.wanted = '';
      this.wantedAt = 0;
      this.lookedAt = 0;
      this.mixed = null;
      this.lit = 0;
      this.litAt = new THREE.Vector3();
      this.fadeEnd = this.fadeFrom = 0;
    }
    showing(root) { return !!root && this.root === root; }

    dropPictures() {
      letGo(this.places);
      letGo([this.tunnel]);
      this.empty();
    }
    dropScenery() {
      if (this.scenery) this.scenery.userData.free();
      this.scenery = this.sceneryOf = this.sceneryMat = null;
    }
    stop() {
      if (this.job) this.job.return();
      this.job = null;
    }
    free() {
      if (!this.root && !this.job && !this.scenery) return;
      this.stop();
      this.dropPictures();
      this.dropScenery();
      if (this.smallFilter) this.smallFilter.dispose();
      this.smallFilter = null;
    }

    size() { return Math.min(this.host.skySize(), MAX_SIZE); }
    filter() {
      if (this.size() === this.host.skySize()) return this.host.skyFilter();
      return this.smallFilter || (this.smallFilter = new THREE.PMREMGenerator(this.host.renderer));
    }

    // One step of the work. The frame it runs in keeps its target and settings
    step(work) {
      const { renderer } = this.host, target = renderer.getRenderTarget(), colour = renderer.getClearColor(new THREE.Color()),
        alpha = renderer.getClearAlpha();
      const shadows = renderer.shadowMap.autoUpdate, autoClear = renderer.autoClear;
      renderer.shadowMap.autoUpdate = false;
      try { return work(); } finally {
        renderer.setRenderTarget(target);
        renderer.setClearColor(colour, alpha);
        renderer.shadowMap.autoUpdate = shadows;
        renderer.autoClear = autoClear;
      }
    }
    // (kept with the pictures: it shares the scenery's meshes, and its few shaders are not built again when the weather turns)
    takeScenery(root) {
      const material = this.host.sceneryMaterial();
      if (this.scenery && this.sceneryOf === root && this.sceneryMat === material) return false;
      this.dropScenery();
      this.scenery = F1.R3Reflect.direct(this.host.renderer, root, this.host.leftOut, material);
      this.sceneryOf = root;
      this.sceneryMat = material;
      return true;
    }
    placeAt(track, sample, roof) {
      const i = (sample % track.N + track.N) % track.N;
      return {
        s: i / track.N, position: new THREE.Vector3(track.x[i], track.z ? track.z[i] : 0, track.y[i]), roof, visible: true, map: null,
        shadow: null, face: 0, draw: null
      };
    }
    *drawShadow(place, shadow) {
      const pass = new PartedDraw(this.host.renderer, this.scenery, this.whole);
      shadow.aim(place.position);
      while (!pass.done) yield this.step(() => shadow.draw(pass));
      place.shadow = shadow.map();
    }
    *drawFaces(place) {
      for (place.face = 0; place.face < 6; place.face++) {
        const pass = new PartedDraw(this.host.renderer, this.scenery, this.whole);
        while (!pass.done) {
          let cost = 0;
          place.draw = camera => { cost = pass.draw(camera); };
          this.step(() => this.host.drawFace(place, this.scenery, this.sceneryOf));
          yield cost;
        }
      }
      place.shadow = place.draw = null;
    }
    // (the filter in three steps during a race: its levels come one from the other, so in order, and nothing is cleared after
    // the first, js/vendor/three.min.js _applyPMREM. The place has its picture only when all of them are there)
    *filterFaces(place, cube) {
      const filter = this.filter(), steps = this.whole ? 1 : 3, stepOf = level => (level < 3 ? 0 : level < 5 ? 1 : 2);
      let map = null;
      try {
        for (let k = 0; k < steps; k++) {
          this.step(() => {
            filter._r3skip = steps > 1 ? level => stepOf(level) !== k : null;
            if (k) this.host.renderer.autoClear = false;
            try { map = filter.fromCubemap(cube.texture, map); } finally { filter._r3skip = null; }
          });
          if (k === steps - 1) place.map = map;
          yield ALONE;
        }
      } finally {
        if (map && !place.map) map.dispose();
      }
    }
    // The pictures of the whole lap, in steps; each yields its cost. A circuit's first ones are used as they come. Where there
    // were some before, those stay in use until the last new one is done, and the new ones come up over a second
    *make(root, light) {
      const { host } = this, track = host.state.tr, cube = host.openCube(this.size());
      if (this.takeScenery(root)) yield ALONE;
      const lap = Array.from({ length: PLACES }, (_, k) => this.placeAt(track, Math.round(k / PLACES * track.N), 0));
      const T = F1.R3Tunnel.of(track), tunnel = T ? this.placeAt(track, Math.round((T.i0 + T.i1) / 2), 1) : null;
      const order = tunnel ? [...lap, tunnel].sort((a, b) => a.s - b.s) : lap;
      const shadow = host.sunShines() ? new PlaceShadow(host.renderer, host.state.sunDir) : null, fresh = !this.showing(root);
      let done = false;
      try {
        for (const place of order) {
          if (shadow && !place.roof) yield* this.drawShadow(place, shadow);
          yield* this.drawFaces(place);
          yield* this.filterFaces(place, cube);
          if (fresh) {
            this.step(() => this.use(lap, tunnel, root, light, cube));
            yield ALONE;
          }
        }
        done = true;
        if (!fresh) this.step(() => this.use(lap, tunnel, root, light, cube));
      } finally {
        if (shadow) shadow.dispose();
        for (const o of this.scenery.children.filter(m => m.userData.keep)) this.scenery.remove(o);
        host.closeCube(cube);
        if (!done) letGo(order);
      }
    }
    use(lap, tunnel, root, light, cube) {
      const target = this.host.cube, before = this.places;
      if (!target.out) target.out = this.filter().fromCubemap(cube.texture);
      if (before !== lap) {
        letGo(before);
        letGo([this.tunnel]);
      }
      if (target.ready && this.showing(root)) {
        this.fadeFrom = performance.now();
        this.fadeEnd = this.fadeFrom + FADE_MS;
      }
      if (!this.mixer) this.mixer = new Mixer();
      this.mixer.fit(this.size(), this.filter(), target.out);
      if (before !== lap) this.wanted = light;
      this.places = lap;
      this.tunnel = tunnel && tunnel.map ? tunnel : null;
      this.root = root;
      this.light = light;
      this.hour = this.jobHour;
      this.mixed = null;
      target.ready = true;
    }
    // Steps until they have cost that much or taken FRAME_MS. A fault ends it for good: the cars mirror the sky map then
    work(cost) {
      const t = performance.now();
      try {
        for (let spent = 0; spent < cost && (!spent || performance.now() - t < FRAME_MS);) {
          if (!this.job) {
            this.jobLight = this.host.light();
            this.jobHour = this.host.hour();
            this.job = this.make(this.host.state.root, this.jobLight);
          }
          const step = this.job.next();
          if (step.done) {
            this.job = null;
            return;
          }
          spent += step.value || 1;
        }
      } catch (e) {
        console.warn('mirrors:', e);
        this.job = null;
        this.failed = true;
        this.host.cube.ready = false;
      }
    }

    // Behind the loading screen, once the race's first picture has been drawn (js/game.js firstFrames): only then does the light
    // stand as the race has it. Taken while the shaders were built, a night race's cars mirrored the daylight and were white.
    // The page is free between the steps. False: the sky's photo has only now come, so draw a picture and ask again
    async warm() {
      const { host } = this, root = host.state.root;
      if (this.failed || !host.wanted() || !host.ready()) return true;
      if (await this.photoCame(root)) return false;
      const light = host.light();
      if (this.job && (this.sceneryOf !== root || this.jobLight !== light) || this.root && this.root !== root) this.free();
      // (the same circuit at another hour or in other weather: nobody sees the change here, so it starts from the first place again)
      else if (this.showing(root) && this.light !== light && !this.job) this.dropPictures();
      this.whole = true;
      let t = performance.now();
      while (host.state.root === root && !this.failed && (this.job || !this.showing(root) || this.light !== host.light())) {
        this.work(1);
        if (performance.now() - t > 12) {
          await new Promise(r => U.later(r, 0));
          t = performance.now();
        }
      }
      return true;
    }
    async photoCame(root) {
      const { host } = this, before = host.state.skyReady, t = performance.now();
      while (host.state.root === root && host.state.sky && !host.state.skyReady && performance.now() - t < PHOTO_MS) {
        host.takePhoto();
        if (!host.state.skyReady) await new Promise(r => U.later(r, 50));
      }
      return host.state.skyReady !== before;
    }

    // Every frame of a race: the next bit of work where some is due, and the map the cars read
    frame(car) {
      if (this.failed || !this.host.ready() || this.host.building()) return;
      this.keepUp();
      if (!this.places.length || !this.places[0].map || !this.host.cube.out) return;
      this.host.cube.ready = !this.ofOtherHour();
      if (this.host.cube.ready) this.mix(car);
    }
    // The hour moved on in a race (the F7 panel does it): a bright day's surroundings on a car seen through the evening's open
    // camera are chrome, so the cars mirror the sky map, which is of the new hour at once, until the new pictures are done
    ofOtherHour() { return Math.abs(this.host.hour() - this.hour) > OTHER_HOUR; }
    keepUp() {
      const { host } = this, root = host.state.root, now = performance.now();
      if (this.root && this.root !== root || this.job && this.sceneryOf && this.sceneryOf !== root) this.free();
      if (!this.job && this.root && now - this.lookedAt < LOOK_MS) return;
      this.lookedAt = now;
      const light = this.job ? this.wanted : host.light();
      if (light !== this.wanted) {
        this.wanted = light;
        this.wantedAt = now;
      }
      if (this.job || !this.root || light !== this.light && now - this.wantedAt > SETTLE_MS) {
        this.whole = false;
        this.work(FRAME_COST);
      }
    }
    placeFor(k) {
      const n = this.places.length;
      for (let back = 0; back < n; back++) {
        const place = this.places[(k - back + n) % n];
        if (place.map) return place;
      }
      return null;
    }
    mix(car) {
      const { host, mixer, mixed } = this, n = this.places.length, u = mixer.uniforms;
      const lap = car && car.loc ? car.loc.i / host.state.tr.N : mixed ? mixed.lap : 0, k = Math.floor(lap * n),
        toNext = U.smooth(lap * n - k), roof = this.tunnel ? host.state.carRoofE || 0 : 0;
      // (what changed too little to show is not drawn: the mix, and the lamps while the car stands)
      const same = !!mixed && mixed.k === k % n && Math.abs(mixed.toNext - toNext) < MIX_STEP && Math.abs(mixed.roof - roof) < ROOF_STEP
        && !(roof === 0 && mixed.roof > 0);
      const eye = host.positionOf(car), moved = !!eye && this.litAt.distanceToSquared(eye) > MOVED * MOVED;
      if (same && !this.fadeEnd && !moved) return;
      const before = this.lit;
      this.lit = host.placeLamps(eye, u);
      if (eye) this.litAt.copy(eye);
      if (same && !this.fadeEnd && !this.lit && !before) return;
      if (!same) this.mixed = { k: k % n, toNext, roof, lap };
      u.uAlpha.value = this.fade();
      u.uFrom.value = this.placeFor(k % n).map.texture;
      u.uTo.value = this.placeFor((k + 1) % n).map.texture;
      u.uTunnel.value = (this.tunnel || this.places[0]).map.texture;
      u.uMix.value.set(toNext, roof);
      mixer.draw(host.renderer, host.cube.out);
    }
    // how much of the new pictures this frame lays over what is there: equal steps up to all of it
    fade() {
      if (!this.fadeEnd) return 1;
      const now = performance.now(), passed = now - this.fadeFrom, left = this.fadeEnd - now;
      this.fadeFrom = now;
      if (left > 0) return passed / (passed + left);
      this.fadeEnd = 0;
      return 1;
    }
  }

  F1.R3Mirrors = { create: host => new Mirrors(host) };
})();
