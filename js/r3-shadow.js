// Cascaded sun shadows for the 3D renderer (after the cascaded shadow maps of three.js's CSM
// add-on, MIT licence, reworked for this renderer).
//
// The view is cut into three slices by distance, each with its own shadow map: a dense one
// for the few metres around the camera (where a tyre meets the road and a floor sits three
// centimetres off it, so the car's own shadow reaches right into the contact), a middle one,
// and a wide one for the scenery. Each slice's shadow camera is fitted to a sphere around
// its part of the view frustum (a sphere does not change size as the camera turns, so the
// shadows do not shimmer) and snapped to whole texels. Neighbouring slices overlap and
// cross-fade. Depth bias is set in metres per slice, small near the camera, so shadows sit
// on their casters instead of floating off them.
//
// The cascade lights cast shadows but give no light. The sun is still the one ordinary
// directional light; the patched lit materials (js/r3-shaders.js) read the cascades, put the
// shadow on the sun, and also write how much sun reaches the surface (0 to 1) into the alpha
// of the HDR scene target, where the ambient occlusion pass (js/r3-post.js) reads it: AO is
// sky light being blocked, so it shows fully in shade and only faintly in direct sun. A
// material that misses the patch falls back to the plain chunk: lit by the sun, unshadowed.
(function (G) {
  'use strict';
  const F1 = G.F1, THREE = G.THREE;

  const N = 3;
  // per quality: shadow map size and the far edge (m of view depth) of each slice
  const Q = {
    // one slice: a single shadow pass and one map lookup per pixel, for integrated GPUs
    low: { n: 1, size: [2048], ends: [55] },
    medium: { n: 3, size: [2048, 1024, 1024], ends: [11, 55, 190] },
    high: { n: 3, size: [4096, 2048, 2048], ends: [11, 60, 260] },
    ultra: { n: 3, size: [4096, 4096, 2048], ends: [12, 70, 380] },
  };
  // The light version of the materials (js/r3-shaders.js R3_LITE) reads a single slice. Above Low that slice reaches
  // further, on a larger map: a texel stays about 5 cm on the ground.
  const ONE_SLICE = {
    low: Q.low,
    medium: { n: 1, size: [3072], ends: [80] },
    high: { n: 1, size: [4096], ends: [110] },
    ultra: { n: 1, size: [6144], ends: [150] },
  };
  // depth bias (m) and PCF radius (texels) per slice
  const BIAS = [0.004, 0.025, 0.09], RADIUS = [1.6, 1.3, 1.1];
  const MAXMAP = 6144; // (the largest map: 8192 was 3 mm a texel near the camera, finer than any pixel)
  const BACK = 260; // how far toward the sun the shadow cameras reach for casters (stands, trees)

  const S = { lights: [], cars: [], on: false, q: Q.high };

  // uniforms shared by every patched material (merged into R3S.U)
  const U = {
    r3Casc: { value: [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()] },
    r3ShadowEnd: { value: 260 },
    // the near slice for the contact-hardening search: its depth range (m) and texel size (m)
    r3Pcss: { value: new THREE.Vector2(100, 0.01) },
    // 1 while the scene is drawn into the post stack's HDR target (alpha carries the direct-sun
    // share there); 0 when drawing straight to the screen, where alpha is left alone (Edge
    // composites a WebGL canvas with the alpha written into it, and the page behind is black)
    r3SunA: { value: 0 },
    // the sun shadow's filter taps turn by a new angle each frame while TAA runs (js/r3-post.js sets
    // it), so the temporal pass averages them into a smooth edge; r3ShRot 0 is three's fixed grid
    r3ShFrame: { value: 0 }, r3ShRot: { value: 1 },
    // Low (one slice): the map's own depth, read through the GPU's comparison filter
    r3ShMap: { value: null },
  };

  // Cost control. The near slice draws every caster in full (it holds the cockpit, the hands
  // and the cars alongside, where shadow detail shows), every frame. The outer two hold only
  // the still scenery, and are re-rendered less often: the middle one on even frames and the far
  // one on every other odd frame (every fourth), so no frame pays for both; between renders each
  // keeps sampling its last map through the matrix it was drawn with, so the shadows stay put.
  // Any jump (a camera cut, a quality change) re-renders everything at once.
  // The cars cannot wait like that: at 80 m/s a car is a metre and more past a map drawn a frame
  // earlier, and its shadow would jump back and forth under it. So each outer slice has a second
  // map of the same size and reach for the cars alone, drawn every frame from each car's
  // one-mesh stand-in (its merged far model; at that scale a car is a few texels, and its full
  // detail costs more than the rest of the scene). The slices are rendered one at a time by the
  // shadow-map wrapper in js/render3d.js, which routes each light to what it should draw.
  const EVERY = [1, 12, 40], PHASE = [0, 3, 11], lastDir = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()], _d = new THREE.Vector3();
  let frame = 0, force = true;
  const lastPos = [new THREE.Vector3(1e9, 0, 0), new THREE.Vector3(1e9, 0, 0), new THREE.Vector3(1e9, 0, 0)];
  const lastSun = new THREE.Vector3();
  // a layer drawn only into the shadow maps (js/render3d.js shadowProxies)
  const SHADOW_ONLY = 2, CAR_SH = 9; // (CAR_SH: the cars' shadow casters alone, for the floodlight towers' lights, js/render3d.js towerLights)
  function init(scene) {
    for (let i = 0; i < N; i++) {
      const l = new THREE.DirectionalLight(0xffffff, 0);
      l.castShadow = true;
      l.shadow.autoUpdate = false;
      l.shadow.camera.layers.enable(SHADOW_ONLY); // (the scenery's merged shadow casters live on that layer)
      scene.add(l, l.target);
      S.lights.push(l);
    }
    // the cars' maps for the outer slices; added after the cascades, so three numbers their
    // shadows 3 and 4 (the shader below reads them by those numbers)
    for (let i = 1; i < N; i++) {
      const l = new THREE.DirectionalLight(0xffffff, 0);
      l.castShadow = true;
      l.shadow.autoUpdate = false;
      scene.add(l, l.target);
      S.cars.push(l);
    }
  }

  // o (advanced graphics): res, dist and soft multiply the level's map sizes, slice reach and
  // filter radius
  // a race at a fixed night hour (js/render3d.js precompile): no sun, so no cascades compiled in at all;
  // their texture units go to the floodlight towers' own shadows
  function setNightOnly(b) { if (!!S.nightOnly === !!b) return; S.nightOnly = !!b; if (S.lastQ) setQuality(...S.lastQ); }
  function setQuality(level, o = {}) {
    S.lastQ = [level, o];
    const table = o.oneSlice ? ONE_SLICE : Q, q0 = table[level];
    S.on = !!q0 && !S.nightOnly;
    const base = q0 || Q.high, res = o.res || 1, dist = o.dist || 1, soft = o.soft || 1;
    S.q = { n: base.n, size: base.size.map(z => Math.max(256, Math.min(MAXMAP, Math.round(z * res)))), ends: base.ends.map(e => e * dist) };
    S.all = S.lights.concat(S.cars);
    let changed = false;
    S.all.forEach((l, j) => {
      const car = j >= N, i = car ? j - N + 1 : j;
      l.castShadow = S.on && i < S.q.n;
      // (one that casts nothing must not be in the scene: three hands it to the shaders as a light without a shadow, and at Low,
      // or in a race held at night, every pixel worked out four or five lamps of no brightness)
      l.visible = l.castShadow;
      // (a cars' map holds a handful of cars at twelve metres and more, as one-mesh stand-ins: half
      // the still scenery's map is as many texels as they can show, from 2048 up)
      const full = S.q.size[i] || 512, sz = car && full > 2048 ? Math.max(2048, full >> 1) : full;
      if (l.shadow.mapSize.x !== sz) { l.shadow.mapSize.set(sz, sz); changed = true; }
      // (its filter is in texels: half as many texels are the same width on the ground)
      l.shadow.radius = RADIUS[i] * soft * (sz / full) * Math.min(1, MAXMAP / (base.size[i] * res));
    });
    if (changed || S.mapsOn !== S.on || S.mapsN !== S.q.n) maps();
    S.radius = S.all.map(l => l.shadow.radius);
    force = true;
  }
  // The maps themselves, made here rather than by three: maps of one size share a depth buffer. Each
  // is cleared and drawn whole before the next, and only its colour (the packed depth) is read
  // later, so nothing is kept in the depth buffer between them. At Ultra the five maps had one each:
  // with the 8192 maps it was 1.9 GB of video memory for the shadows alone.
  function maps() {
    S.mapsOn = S.on; S.mapsN = S.q.n;
    for (const l of S.all) if (l.shadow.map) { l.shadow.map.dispose(); l.shadow.map = null; }
    U.r3ShMap.value = null; // (js/r3-contactshade.js would go on reading the picture just thrown away)
    const depth = new Map();
    for (const l of S.all) {
      if (!l.castShadow) continue;
      const sz = l.shadow.mapSize.x;
      if (!depth.has(sz)) {
        const t = new THREE.DepthTexture(sz, sz, THREE.UnsignedIntType);
        // (one slice, so its depth stays after it is drawn: the light shaders read that, four texels compared and blended in one step)
        if (S.q.n === 1) { t.compareFunction = THREE.LessEqualCompare; t.magFilter = t.minFilter = THREE.LinearFilter; U.r3ShMap.value = t; }
        depth.set(sz, t);
      }
      l.shadow.map = new THREE.WebGLRenderTarget(sz, sz, { minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, depthTexture: depth.get(sz) });
      l.shadow.map.texture.name = 'sun';
    }
  }
  // under cloud the sun is a bright patch of sky, not a point: what shadow is left is wide and soft
  function setSoften(k) { if (S.radius) S.all.forEach((l, i) => { l.shadow.radius = S.radius[i] * k; }); }

  const _m = new THREE.Matrix4(), _mi = new THREE.Matrix4(), _c = new THREE.Vector3(), _o = new THREE.Vector3(), _up = new THREE.Vector3();
  // fit the slices to the camera; sunDir points toward the sun
  // night under the floodlights (js/render3d.js applyTod): no sun to cast a shadow, so the maps are not
  // drawn at all and every point reads as lit (r3ShadowEnd ~0: past the shadows' reach everywhere)
  function setOff(b) { if (S.off === !!b) return; S.off = !!b; force = true; }
  // Long lenses. The slices are counted from the camera, which is right for one in or behind a car. A trackside camera films
  // a car from as far as 420 m through a lens a few degrees wide, and the sun's shadows ended at 260 m (fading from 221):
  // cars further off than that, and the ground, fences and trees round them, had none (found 2026-12-24). So for a camera
  // that films from far off (focus, m) the two outer slices are laid over what it sees instead: the middle one from the
  // nearest ground in the picture (low, m: where the lower edge of the view meets the ground) to well behind the car, the
  // wide one behind that. The near one has nothing to do there (drawn once at the cut). Such a camera stands still, so the scenery is drawn into
  // them again only when the car has come a seventh nearer or the camera has turned past what they hold, not on a count of frames.
  const LENS = [[-1, 0, 0], [0, 0, 0], [0, 0, 0]], TURN = [0.997, 0.997, 0.9925], PAD = [0.08, 0.08, 0.12]; // (each slice's r3Casc: where it starts, where it is in full, where it ends; how far the view may turn (cosine), and the room its maps have for that (tangent))
  let lens = 0, lensAt = 0; // (the distance they are laid for, 0 the usual way, and the frame that was set on)
  function longLens(D, low, moved) {
    const e = S.q.ends, n = S.q.n;
    if (!(D > e[n - 1] * (n === 1 ? 0.75 : 0.4) * (lens ? 0.9 : 1)) || D > 520) return 0; // (further off, the map view: a shadow is less than a pixel)
    const q = Math.pow(1.15, Math.round(Math.log(D) / Math.log(1.15)));
    if (q === lens && !moved) return q;
    const a = Math.min(q * 0.55, low > 0 ? low * 0.85 : 1e9), b = q + Math.min(q * 0.45 + 20, 110);
    if (n === 1) { LENS[0][0] = Math.max(a, q - 60); LENS[0][2] = q + Math.min(q * 0.3, 45); return q; }
    LENS[1][0] = -1; LENS[1][1] = 0; LENS[1][2] = b; LENS[1][3] = a;
    LENS[2][0] = LENS[2][3] = b - (b - a) * 0.35; LENS[2][1] = b; LENS[2][2] = b + e[n - 1];
    return q;
  }
  function update(camera, sunDir, focus, low) {
    if (S.off || S.nightOnly) {
      for (const l of S.all) if (l.shadow) l.shadow.needsUpdate = false;
      U.r3ShadowEnd.value = 0.001;
      return;
    }
    if (!S.on || !camera.isPerspectiveCamera) return;
    { const l0 = S.lights[0], sc = l0.shadow.camera; U.r3Pcss.value.set(Math.max(1, sc.far - sc.near), Math.max(1e-4, (sc.right - sc.left) / l0.shadow.mapSize.x)); }
    const ends = S.q.ends;
    const ty = Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2), tx = ty * camera.aspect;
    // light space: looking along -sunDir
    _up.set(0, 1, 0); if (Math.abs(sunDir.y) > 0.99) _up.set(0, 0, 1);
    _m.lookAt(_o.set(0, 0, 0), _c.copy(sunDir).negate(), _up);
    _mi.copy(_m).invert();
    let start = camera.near;
    frame++;
    if (lastSun.distanceToSquared(sunDir) > 1e-6) { force = true; lastSun.copy(sunDir); }
    { const far = lens > 0 && lastPos[S.q.n > 1 ? 1 : 0].distanceToSquared(camera.position) > (lens * 0.08) ** 2, q = longLens(G.__noLens ? 0 : focus || 0, low || 0, far);
      if (q !== lens || (far && q)) { if (!q || !lens) force = true; lens = q; lensAt = frame; } }
    if (lens) {
      camera.getWorldDirection(_d);
      for (let i = 0; i < S.q.n; i++) {
        const T = LENS[i], one = S.q.n === 1, l0 = S.lights[i], d0 = Math.max(camera.near, i ? T[3] : one ? T[0] : 0), d1 = i || one ? T[2] : ends[0];
        U.r3Casc.value[i].set(T[0], T[1], T[2]);
        if (i) { S.cars[i - 1].shadow.needsUpdate = true; fitLens(S.cars[i - 1], i, d0, d1, camera, tx, ty, sunDir); }
        // (each map a frame after the one before, so no frame pays for two; until then its last picture still covers the ground.
        // Again half a second after a cut: the scenery round the new camera is put in place over the first frames)
        const age = frame - lensAt, due = force || one || (i > 0 && (lastPos[i].distanceToSquared(camera.position) > (lens * 0.16) ** 2 || lastDir[i].dot(_d) < TURN[i] || age === i - 1 || age === 30 + i));
        l0.shadow.needsUpdate = due;
        if (due) { lastPos[i].copy(camera.position); lastDir[i].copy(_d); fitLens(l0, i, d0, d1, camera, one ? tx : tx + PAD[i], one ? ty : ty + 0.05, sunDir); }
      }
      U.r3ShadowEnd.value = LENS[S.q.n - 1][2];
      force = false;
      return;
    }
    for (let i = 0; i < S.q.n; i++) {
      const end = ends[i];
      // the slice reaches back over the last third of the previous one, where they cross-fade: a wide
      // band, so the step from the sharp near map to the coarser one beyond is never seen as an edge
      const over = i ? (ends[i - 1] - (i > 1 ? ends[i - 2] : 0)) * 0.35 : 0;
      const d0 = Math.max(camera.near, start - over), d1 = end;
      U.r3Casc.value[i].set(i ? d0 : -1, i ? start : 0, end);
      // the cars' map of an outer slice follows the camera every frame
      if (i) { S.cars[i - 1].shadow.needsUpdate = true; fit(S.cars[i - 1], i, d0, d1, camera, tx, ty, sunDir); }
      // due this frame? (a camera that jumped further than a tenth of the slice re-renders it now)
      camera.getWorldDirection(_d);
      const l0 = S.lights[i], jump = lastPos[i].distanceToSquared(camera.position) > (end * 0.1) ** 2 || (i > 0 && lastDir[i].dot(_d) < 0.985);
      const EV = G.__shEvery || EVERY, due = force || (jump && !G.__shNoJump) || G.__shFull || frame % EV[i] === PHASE[i];
      l0.shadow.needsUpdate = due;
      if (due) G.__shMask = (G.__shMask || 0) | (1 << i) | (jump ? 8 : 0);
      if (due) { lastPos[i].copy(camera.position); lastDir[i].copy(_d); fit(l0, i, d0, d1, camera, tx, ty, sunDir); }
      start = end;
    }
    U.r3ShadowEnd.value = ends[S.q.n - 1];
    force = false;
  }

  // fit light l to slice i (view depth d0 to d1)
  // A long lens sees a strip of ground, a few dozen metres wide and hundreds long, and sees it nearly edge on. A square map
  // round it gave every texel 11 cm, twelve pixels of the picture under a car, and the cars' shadows were soft smears. Laid
  // along the view the same map has its 11 cm where they are foreshortened to nothing, and 3 cm across the picture.
  const _x = new THREE.Vector3(), _y = new THREE.Vector3(), _p = new THREE.Vector3();
  function fitLens(l, i, d0, d1, camera, tx, ty, sunDir) {
    camera.getWorldDirection(_y); _y.addScaledVector(sunDir, -_y.dot(sunDir));
    if (_y.lengthSq() < 0.02) return fit(l, i, d0, d1, camera, tx, ty, sunDir); // (looking along the sun: no long side)
    _y.normalize(); _x.crossVectors(_y, sunDir);
    let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9, z0 = 1e9, z1 = -1e9;
    for (let k = 0; k < 8; k++) {
      const d = k & 1 ? d1 : d0; _p.set(k & 2 ? d * tx : -d * tx, k & 4 ? d * ty : -d * ty, -d).applyMatrix4(camera.matrixWorld);
      const x = _p.dot(_x), y = _p.dot(_y), z = _p.dot(sunDir);
      x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); z0 = Math.min(z0, z); z1 = Math.max(z1, z);
    }
    const size = l.shadow.mapSize.x, hx = (x1 - x0) / 2, hy = (y1 - y0) / 2, hz = (z1 - z0) / 2, ux = 2 * hx / size, uy = 2 * hy / size, texel = Math.max(ux, uy);
    _c.set(0, 0, 0).addScaledVector(_x, Math.round((x0 + x1) / 2 / ux) * ux).addScaledVector(_y, Math.round((y0 + y1) / 2 / uy) * uy).addScaledVector(sunDir, (z0 + z1) / 2);
    const cam = l.shadow.camera; cam.up.copy(_y);
    cam.right = hx; cam.left = -hx; cam.top = hy; cam.bottom = -hy; cam.near = 0.5; cam.far = 2 * hz + BACK;
    cam.updateProjectionMatrix();
    l.target.position.copy(_c); l.position.copy(_c).addScaledVector(sunDir, hz + BACK);
    l.updateMatrixWorld(); l.target.updateMatrixWorld();
    l.shadow.bias = -Math.max(BIAS[i], texel * 0.4) / cam.far; l.shadow.normalBias = texel * 0.6;
  }
  function fit(l, i, d0, d1, camera, tx, ty, sunDir) {
    // bounding sphere of the slice: centred on the view axis, radius to its far corners
    const cz = (d0 + d1) / 2;
    const rN = Math.hypot(d0 * tx, d0 * ty, d0 - cz), rF = Math.hypot(d1 * tx, d1 * ty, d1 - cz);
    const r = Math.max(rN, rF);
    _c.set(0, 0, -cz).applyMatrix4(camera.matrixWorld);
    // snap the centre to whole shadow texels in light space
    const size = l.shadow.mapSize.x, texel = 2 * r / size;
    _c.applyMatrix4(_mi);
    _c.x = Math.round(_c.x / texel) * texel; _c.y = Math.round(_c.y / texel) * texel;
    _c.applyMatrix4(_m);
    const cam = l.shadow.camera; cam.up.set(0, 1, 0);
    cam.left = cam.bottom = -r; cam.right = cam.top = r;
    cam.near = 0.5; cam.far = r + BACK + r;
    cam.updateProjectionMatrix();
    l.target.position.copy(_c);
    l.position.copy(_c).addScaledVector(sunDir, r + BACK);
    l.updateMatrixWorld(); l.target.updateMatrixWorld();
    // bias in metres, converted to the depth range; normal offset about half a texel
    l.shadow.bias = -(lens ? Math.max(BIAS[i], texel * 0.4) : BIAS[i]) / cam.far;
    l.shadow.normalBias = texel * 0.6;
  }

  // the directional-light part of three's lights_fragment_begin, rewritten: the cascade
  // lights (the shadow casters, which three lists first) are only sampled for the shadow; the
  // remaining directional light (the sun) takes it
  const DIR = [
    '#if ( NUM_DIR_LIGHTS > 0 ) && defined( RE_Direct )',
    '  DirectionalLight directionalLight;',
    '  #if defined( USE_SHADOWMAP ) && ( NUM_DIR_LIGHT_SHADOWS > 0 )',
    '#ifdef R3_LITE',
    '  if ( receiveShadow && vViewPosition.z < r3ShadowEnd ) {',
    '    vec3 r3q = vDirectionalShadowCoord[ 0 ].xyz / vDirectionalShadowCoord[ 0 ].w; r3q.z += directionalLightShadows[ 0 ].shadowBias;',
    '    if ( r3q.x > 0.0 && r3q.x < 1.0 && r3q.y > 0.0 && r3q.y < 1.0 && r3q.z < 1.0 ) r3SunVis = mix( r3LiteSun( r3q ), 1.0, smoothstep( r3ShadowEnd * 0.85, r3ShadowEnd, vViewPosition.z ) );',
    '  }',
    '#else',
    '  if ( receiveShadow ) {',
    '    float r3D = vViewPosition.z, r3s, r3w;',
    '    DirectionalLightShadow r3Sh;',
    '    #pragma unroll_loop_start',
    '    for ( int i = 0; i < 3; i ++ ) {',
    '      #if ( UNROLLED_LOOP_INDEX < NUM_DIR_LIGHT_SHADOWS )',
    '      if ( r3D >= r3Casc[ i ].x && r3D < r3Casc[ i ].z ) {',
    '        r3Sh = directionalLightShadows[ i ];',
    '        #if ( UNROLLED_LOOP_INDEX == 0 )',
    '        r3s = r3PCSS( directionalShadowMap[ i ], r3Sh.shadowMapSize, r3Sh.shadowBias, r3Sh.shadowRadius, vDirectionalShadowCoord[ i ] );',
    '        #else',
    '        r3s = r3Pcf( directionalShadowMap[ i ], r3Sh.shadowMapSize, r3Sh.shadowBias, r3Sh.shadowRadius, vDirectionalShadowCoord[ i ] );',
    '        #endif',
    '        r3w = r3Casc[ i ].x < r3Casc[ i ].y ? smoothstep( r3Casc[ i ].x, r3Casc[ i ].y, r3D ) : 1.0;',
    '        r3SunVis = mix( r3SunVis, r3s, r3w );',
    '      }',
    '      #endif',
    '    }',
    '    #pragma unroll_loop_end',
    // the cars' maps of the outer slices (shadows 3 and 4), cross-faded the same way; the near
    // slice already holds the cars, so it counts as lit here
    '    #if NUM_DIR_LIGHT_SHADOWS > 4',
    '    float r3C = 1.0;',
    '    if ( r3D >= r3Casc[ 1 ].x && r3D < r3Casc[ 1 ].z ) {',
    '      r3Sh = directionalLightShadows[ 3 ];',
    '      r3s = r3CarShadow( directionalShadowMap[ 3 ], r3Sh.shadowMapSize, r3Sh.shadowBias, r3Sh.shadowRadius, vDirectionalShadowCoord[ 3 ] );',
    '      r3C = mix( r3C, r3s, smoothstep( r3Casc[ 1 ].x, r3Casc[ 1 ].y, r3D ) );',
    '    }',
    '    if ( r3D >= r3Casc[ 2 ].x && r3D < r3Casc[ 2 ].z ) {',
    '      r3Sh = directionalLightShadows[ 4 ];',
    '      r3s = r3CarShadow( directionalShadowMap[ 4 ], r3Sh.shadowMapSize, r3Sh.shadowBias, r3Sh.shadowRadius, vDirectionalShadowCoord[ 4 ] );',
    '      r3C = mix( r3C, r3s, smoothstep( r3Casc[ 2 ].x, r3Casc[ 2 ].y, r3D ) );',
    '    }',
    '    r3SunVis *= r3C;',
    '    #endif',
    '    r3SunVis = mix( r3SunVis, 1.0, smoothstep( r3ShadowEnd * 0.85, r3ShadowEnd, r3D ) );',
    '  }',
    '#endif',
    '  #endif',
    // Under a tunnel's roof no sun on Low and below, also where no shadow map holds the roof: potato has none, Low's one map ends.
    // The camera opens up in a tunnel for its lamps, and with the sun let in the road, walls and barriers stood white.
    // (not for the floodlights' share of this light, uFloodOn: they end at the tunnel by themselves, r3FloodK)
    '#ifdef R3_LITE',
    '  float r3Roof = vRoofK * ( 1.0 - uFloodOn );',
    '  #if defined( USE_SHADOWMAP ) && ( NUM_DIR_LIGHT_SHADOWS > 0 )',
    '  r3SunVis = min( r3SunVis, 1.0 - r3Roof * smoothstep( r3ShadowEnd * 0.85, r3ShadowEnd, vViewPosition.z ) );',
    '  #else',
    '  r3SunVis = 1.0 - r3Roof;',
    '  #endif',
    '#endif',
    '  #pragma unroll_loop_start',
    '  for ( int i = 0; i < NUM_DIR_LIGHTS; i ++ ) {',
    '    #if ( UNROLLED_LOOP_INDEX >= NUM_DIR_LIGHT_SHADOWS )',
    '    directionalLight = directionalLights[ i ];',
    '    getDirectionalLightInfo( directionalLight, directLight );',
    '    directLight.color *= mix(r3SunVis, max(r3SunVis, 0.55), uFloodOn) * r3FloodK();', // (at night the key is the floodlights: it lights only where they reach, and the other towers fill its shadows)
    '    r3Lit = r3SunVis * smoothstep( 0.0, 0.3, dot( geometryNormal, directLight.direction ) );',
    '    RE_Direct( directLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight );',
    '    #endif',
    '  }',
    '  #pragma unroll_loop_end',
    '#endif',
  ].join('\n');
  let chunk = null;
  function lightsChunk() {
    if (chunk) return chunk;
    const src = THREE.ShaderChunk.lights_fragment_begin;
    const a = src.indexOf('#if ( NUM_DIR_LIGHTS > 0 ) && defined( RE_Direct )'), b = src.indexOf('#if ( NUM_RECT_AREA_LIGHTS > 0 )');
    if (a < 0 || b < 0) { console.warn('r3-shadow: unexpected lights chunk'); return (chunk = src); }
    chunk = 'float r3SunVis = 1.0; float r3Lit = 1.0;\n' + src.slice(0, a) + DIR + '\n' + src.slice(b);
    return chunk;
  }
  // Every read of a shadow map names its level (there is only one): an ordinary read works its level
  // out from the neighbouring pixels, which a branch that differs pixel to pixel does not allow, so
  // Direct3D's compiler dropped the branches above and every lit pixel paid for all three slices and
  // both cars' maps, some hundred reads, whichever one it needed.
  {
    const C = THREE.ShaderChunk, was = C.shadowmap_pars_fragment;
    C.shadowmap_pars_fragment = was.replace(/texture2D\( depths, uv \)/g, 'textureLod( depths, uv, 0.0 )').replace(/texture2D\( shadow, uv \)/g, 'textureLod( shadow, uv, 0.0 )');
    if (C.shadowmap_pars_fragment === was) console.warn('r3-shadow: unexpected shadow chunk');
  }
  // A cars' map is empty except where a car stands, so most pixels need not pay for the full
  // filter: five probes over the filter's square (its corners and centre) that find no car mean
  // the pixel is lit. (Cleared texels unpack to depth 1; a car is never near the far plane.)
  const CAR_FN = [
    // The shadow edge. three's filter reads 17 points on a fixed square grid around the pixel, each
    // a hard in-or-out against a map read without interpolation, so an edge came out in texel steps
    // (30 cm ones in the far slice: the stands' and trees' shadows looked pixelated). Here the same
    // budget, 16 reads, on a disc (Vogel's spiral, evenly spread) turned by a different angle at
    // every pixel and, with TAA, every frame: the steps become a fine grain that the temporal pass
    // and the next frames average out into a smooth edge of the same width.
    '#if defined( USE_SHADOWMAP ) && NUM_DIR_LIGHT_SHADOWS > 0',
    'uniform float r3ShFrame; uniform float r3ShRot;',
    'float r3Ign( vec2 p ) { return fract( 52.9829189 * fract( dot( p, vec2( 0.06711056, 0.00583715 ) ) ) ); }',
    'float r3Pcf( sampler2D m, vec2 size, float bias, float radius, vec4 sc ) {',
    '  if ( r3ShRot < 0.5 ) return getShadow( m, size, bias, radius, sc );',
    '  vec3 c = sc.xyz / sc.w; float zr = c.z + bias;',
    '  if ( c.x < 0.0 || c.x > 1.0 || c.y < 0.0 || c.y > 1.0 || zr > 1.0 ) return 1.0;',
    '  float a = r3Ign( gl_FragCoord.xy + r3ShFrame * 5.588238 ) * 6.2831853;',
    // (the disc 1.25 times the grid's half width: the same spread of light to dark across the edge)
    '  vec2 t = 1.25 * radius / size; mat2 R = mat2( cos( a ), sin( a ), -sin( a ), cos( a ) ); float s = 0.0;',
    '  for ( int k = 0; k < 16; k ++ ) {',
    '    float fk = float( k ), th = fk * 2.3999632;',
    '    vec2 o = R * ( vec2( cos( th ), sin( th ) ) * sqrt( ( fk + 0.5 ) / 16.0 ) ) * t;',
    '    s += step( zr, unpackRGBAToDepth( textureLod( m, c.xy + o, 0.0 ) ) );',
    '  }',
    '  return s / 16.0;',
    '}',
    '#endif',
    // Contact-hardening sun shadow for the near slice (PCSS): the sun is half a degree across, so
    // a shadow blurs by about 9 mm for every metre between the thing casting it and the surface
    // it falls on. Nine taps find the depth of what stands in front of this point; the filter is
    // then as wide as that gap makes the sun's blur (in texels): sharp where a tyre meets the
    // road, softer under a high wing or a roof. Never sharper than a third of the slice's own
    // filter, so an overcast day (a wide filter) stays soft.
    '#if defined( USE_SHADOWMAP ) && NUM_DIR_LIGHT_SHADOWS > 0',
    'float r3PCSS( sampler2D m, vec2 size, float bias, float radius, vec4 sc ) {',
    '  vec3 c = sc.xyz / sc.w; float zr = c.z + bias, sum = 0.0, n = 0.0; vec2 o = 3.0 / size;',
    '  for ( int k = 0; k < 9; k ++ ) {',
    '    vec2 off = vec2( float( k - ( k / 3 ) * 3 ) - 1.0, float( k / 3 ) - 1.0 ) * o;',
    '    float z = unpackRGBAToDepth( textureLod( m, c.xy + off, 0.0 ) );',
    '    if ( z < zr ) { sum += z; n += 1.0; }',
    '  }',
    '  if ( n < 0.5 ) return 1.0;',
    '  float gap = ( zr - sum / n ) * r3Pcss.x;',
    // (never under one texel: the near slice's texel is about 5 mm, six screen pixels on the cockpit
    // at arm's length, and an edge narrower than that came out in visible steps)
    '  float rad = clamp( gap * 0.0093 / r3Pcss.y, max( radius * 0.35, 1.0 ), radius * 2.5 );',
    '  return r3Pcf( m, size, bias, rad, sc );',
    '}',
    '#endif',
    '#if defined( USE_SHADOWMAP ) && NUM_DIR_LIGHT_SHADOWS > 4',
    'float r3CarShadow( sampler2D m, vec2 size, float bias, float radius, vec4 sc ) {',
    '  vec3 c = sc.xyz / sc.w; vec2 o = radius / size;',
    '  float z = min( min( unpackRGBAToDepth( textureLod( m, c.xy, 0.0 ) ), unpackRGBAToDepth( textureLod( m, c.xy + o, 0.0 ) ) ),',
    '    min( min( unpackRGBAToDepth( textureLod( m, c.xy - o, 0.0 ) ), unpackRGBAToDepth( textureLod( m, c.xy + vec2( o.x, -o.y ), 0.0 ) ) ),',
    '      unpackRGBAToDepth( textureLod( m, c.xy + vec2( -o.x, o.y ), 0.0 ) ) ) );',
    '  return z > 0.999 ? 1.0 : r3Pcf( m, size, bias, radius, sc );',
    '}',
    '#endif',
  ].join('\n');
  // Low's sun at a place of the shadow map: one look, with its hard edge. A material that is seen from a hand's breadth
  // (R3_SOFT_SUN: the gloves) takes four two centimetres round the place. Its own steps in the coarse map would cut the light
  // there, so the looks stand off it, up to one and a half texels nearer the sun, no two alike: an edge fades in four steps.
  const LITE_SUN = `
uniform highp sampler2DShadow r3ShMap;
float r3LiteSun( vec3 at ) {
  #ifdef R3_SOFT_SUN
    float texel = r3Pcss.y / r3Pcss.x;
    vec2 across = vec2( 0.02 / ( r3Pcss.y * float( textureSize( r3ShMap, 0 ).x ) ), 0.0 ), along = across.yx;
    vec2 a = across + 0.4 * along, b = along - 0.4 * across;
    return 0.25 * ( textureLod( r3ShMap, at + vec3( a, -0.5 * texel ), 0.0 )
      + textureLod( r3ShMap, at - vec3( a, 1.5 * texel ), 0.0 )
      + textureLod( r3ShMap, at + vec3( b, 0.0 ), 0.0 )
      + textureLod( r3ShMap, at - vec3( b, 1.0 * texel ), 0.0 ) );
  #else
    return textureLod( r3ShMap, at, 0.0 );
  #endif
}
`;
  const PARS = 'uniform vec3 r3Casc[3]; uniform float r3ShadowEnd; uniform float r3SunA; uniform vec2 r3Pcss;\n#ifdef R3_LITE\n' + LITE_SUN + '#endif\n';

  // ---------- sky occlusion under the cars ----------
  // The road under a car is in deep shade: the car hides most of the sky above it. Screen-space
  // AO cannot see that (it reaches a metre or so, and only what is on screen), so each car near
  // the camera is also described by a few boxes in its own frame (body and sidepods, nose, front
  // wing, gearbox and rear wing, the four tyres), and every lit surface around it works out how
  // much of its sky those boxes cover, exactly: the cosine-weighted solid angle of each visible
  // box face, integrated around its edges (box occlusion after Inigo Quilez, MIT). Only the sky
  // and bounce light is reduced (it is evaluated per pixel in the AO pass, js/r3-post.js, which
  // only scales the light that is not direct sun), so the shade shows where the sun does not
  // reach and stays out of direct sunlight. (Compiled into every lit material instead, it cost
  // the GPU shader compiler about a minute at start-up.)
  const MAXC = 8;
  U.uOccCar = { value: Array.from({ length: MAXC }, () => new THREE.Vector4()) }; // x, ground y, z, heading
  U.uOccN = { value: 0 };
  U.uOccSt = { value: new Array(MAXC).fill(0) }; // each car's front-wheel steer angle (rad)
  // box centre and half size in the car's frame (x forward, y up from the road, z right)
  // Each tyre (radius 0.36 m, its centre 0.38 m up) is three boxes stepped like its round side
  // view: a narrow one down to the contact patch, a middle one and a wide one, each reaching only
  // as low as the tyre does at its ends, so the shade under the tyre rises off the road the way
  // the tyre does and has no hard edge.
  // As one square box it shaded the road under the tyre's front and back, which are well off
  // the ground, as if the tyre stood on it: dark rectangles round each wheel.
  const TYRES = [[1.964, -0.81, 0.16], [1.964, 0.81, 0.16], [-1.57, -0.80, 0.2], [-1.57, 0.80, 0.2]]; // x, z, half width
  const BOXES = [
    [-0.05, 0.365, 0, 1.55, 0.265, 0.78], // floor, tub and sidepods (from 0.10 m: the floor's edge is
                                          // thin and the body rises off it, so its shade fades out)
    [2.2, 0.40, 0, 0.75, 0.17, 0.28],     // nose
    [2.9, 0.20, 0, 0.32, 0.12, 0.97],     // front wing
    [-1.95, 0.30, 0, 0.36, 0.18, 0.32],   // gearbox and diffuser, 0.12 to 0.48 m (the rear wing is its own
                                          // box at the end: as one block down to the road, the open
                                          // space under the wing threw a hard dark rectangle behind the car)
    ...TYRES.map(t => [t[0], 0.38, t[1], 0.12, 0.36, t[2]]), // tyres: 0.02 to 0.74 m, through the contact patch
    ...TYRES.map(t => [t[0], 0.38, t[1], 0.25, 0.30, t[2]]), // 0.08 to 0.68 m
    ...TYRES.map(t => [t[0], 0.38, t[1], 0.36, 0.18, t[2]]), // 0.20 to 0.56 m, across the middle
    [-2.15, 0.86, 0, 0.22, 0.11, 0.50],   // rear wing, 0.75 to 0.97 m
  ];
  const NB = BOXES.length;
  U.uOccBC = { value: BOXES.map(b => new THREE.Vector3(b[0], b[1], b[2])) };
  U.uOccBR = { value: BOXES.map(b => new THREE.Vector3(b[3], b[4], b[5])) };
  const OCC_PARS = [
    'uniform vec4 uOccCar[' + MAXC + ']; uniform int uOccN; uniform float uOccSt[' + MAXC + '];',
    // cosine-weighted occlusion of one face (corners a b c d, relative to the point, any winding)
    'float r3Face(vec3 n, vec3 a, vec3 b, vec3 c, vec3 d) {',
    '  a = normalize(a); b = normalize(b); c = normalize(c); d = normalize(d);',
    '  float s = acos(clamp(dot(a, b), -1.0, 1.0)) * dot(n, normalize(cross(a, b)))',
    '          + acos(clamp(dot(b, c), -1.0, 1.0)) * dot(n, normalize(cross(b, c)))',
    '          + acos(clamp(dot(c, d), -1.0, 1.0)) * dot(n, normalize(cross(c, d)))',
    '          + acos(clamp(dot(d, a), -1.0, 1.0)) * dot(n, normalize(cross(d, a)));',
    '  return abs(s) / 6.2831853;',
    '}',
    // a box (half size r) seen from point p (box frame) with normal n: the faces turned toward p
    'float r3Box(vec3 p, vec3 n, vec3 r) {',
    '  if (all(lessThan(abs(p), r))) return 0.0;',
    '  float o = 0.0;',
    '  vec3 q0 = vec3(-r.x, -r.y, -r.z) - p, q1 = vec3(r.x, -r.y, -r.z) - p, q2 = vec3(-r.x, r.y, -r.z) - p, q3 = vec3(r.x, r.y, -r.z) - p;',
    '  vec3 q4 = vec3(-r.x, -r.y, r.z) - p, q5 = vec3(r.x, -r.y, r.z) - p, q6 = vec3(-r.x, r.y, r.z) - p, q7 = vec3(r.x, r.y, r.z) - p;',
    '  if (p.x > r.x) o += r3Face(n, q1, q3, q7, q5); else if (p.x < -r.x) o += r3Face(n, q0, q4, q6, q2);',
    '  if (p.y > r.y) o += r3Face(n, q2, q6, q7, q3); else if (p.y < -r.y) o += r3Face(n, q0, q1, q5, q4);',
    '  if (p.z > r.z) o += r3Face(n, q4, q5, q7, q6); else if (p.z < -r.z) o += r3Face(n, q0, q2, q3, q1);',
    '  return o;',
    '}',
    // the boxes come in as uniforms and are walked in one plain loop (no constant-array
    // constructors, no continue: the most portable form across GPU shader compilers)
    'uniform vec3 uOccBC[' + NB + ']; uniform vec3 uOccBR[' + NB + '];',
    // How much sky reaches the ground beside or under the cars (1 all of it): points facing up,
    // under 0.2 m. The cars' own surfaces, the tyres included, are not shaded by the boxes:
    // on a tyre, the edges of the boxes showed as hard bands across the rubber.
    // a vector in the car's frame turned into a steered front wheel's frame
    'vec3 r3Steer(vec3 v, float c, float s) { return vec3(v.x * c + v.z * s, v.y, -v.x * s + v.z * c); }',
    'float r3CarSky(vec3 wp, vec3 wn) {',
    '  float vis = 1.0;',
    '  for (int i = 0; i < ' + MAXC + '; i++) {',
    '    if (i < uOccN) {',
    '      vec4 cr = uOccCar[i];',
    '      vec2 dxz = wp.xz - cr.xz;',
    '      if (dot(dxz, dxz) < 36.0) {', // within 6 m: the car can cover some of this sky
    '        float ch = cos(cr.w), sh = sin(cr.w);',
    '        vec3 lp = vec3(dxz.x * ch + dxz.y * sh, wp.y - cr.y, -dxz.x * sh + dxz.y * ch);',
    '        vec3 ln = vec3(wn.x * ch + wn.z * sh, wn.y, -wn.x * sh + wn.z * ch);',
    // the ground (and kerbs) under and round the car, facing up. The front tyres turn with the
    // steering, so their boxes are turned with them (in the car's frame, about each tyre's
    // centre): fixed to the car, a steered tyre's shade on the road pointed straight ahead
    '        float sc = cos(uOccSt[i]), ss = sin(uOccSt[i]);',
    '        float gw = (1.0 - smoothstep(0.06, 0.2, lp.y)) * smoothstep(0.3, 0.7, ln.y);',
    '        float cv = 1.0;',
    '        if (gw > 0.0) for (int j = 0; j < ' + NB + '; j++) {',
    '          vec3 q = lp - uOccBC[j], qn = ln;',
    '          int t = j - 4 - ((j - 4) / 4) * 4;', // which tyre a tyre box belongs to (0 and 1: the front ones)
    '          if (j >= 4 && j < 16 && t < 2) { q = r3Steer(q, sc, ss); qn = r3Steer(ln, sc, ss); }',
    '          cv *= 1.0 - clamp(r3Box(q, qn, uOccBR[j]), 0.0, 1.0);',
    '        }',
    '        vis *= mix(1.0, cv, gw);',
    // a point just above the road that does not face up (the foot of a tyre, a low endplate)
    // takes the shade of the road under it, fading out by 0.12 m: at the foot of a tyre the
    // edge pixels hold both rubber and road, at almost the same depth, and lit as rubber they
    // drew a faint light line between the wheel and its shadow
    '        float lw = (1.0 - smoothstep(0.02, 0.12, lp.y)) * (1.0 - smoothstep(0.3, 0.7, ln.y));',
    '        if (lw > 0.0) {',
    '          vec3 gp = vec3(lp.x, 0.0, lp.z); float cg = 1.0;',
    '          for (int j = 0; j < ' + NB + '; j++) {',
    '            vec3 q = gp - uOccBC[j], qn = vec3(0.0, 1.0, 0.0);',
    '            int t = j - 4 - ((j - 4) / 4) * 4;',
    '            if (j >= 4 && j < 16 && t < 2) { q = r3Steer(q, sc, ss); }',
    '            cg *= 1.0 - clamp(r3Box(q, qn, uOccBR[j]), 0.0, 1.0);',
    '          }',
    '          vis *= mix(1.0, cg, lw);',
    '        }',
    '      }',
    '    }',
    '  }',
    '  return vis;',
    '}',
  ].join('\n');
  // the cars nearest the camera: [{ x, y (ground), z, h, steer }]
  function setCars(list) {
    const n = Math.min(MAXC, list.length);
    for (let i = 0; i < n; i++) { U.uOccCar.value[i].set(list[i].x, list[i].y, list[i].z, list[i].h); U.uOccSt.value[i] = list[i].steer || 0; }
    U.uOccN.value = n;
  }

  // shadow-casting lights in use; their count is baked into every lit shader
  // how many shadow lights the quality level has, by day: what render3d.js setQuality tells one level's shaders from another's by.
  // (not none of them in a race held at night, setNightOnly: any setting touched there, the volume, the automatic quality's step,
  // read as a change of level, and every shader of the circuit was gone through again with no picture drawn meanwhile)
  function casters() { return S.lastQ && Q[S.lastQ[0]] ? S.q.n + (S.q.n > 1 ? S.q.n - 1 : 0) : 0; }
  F1.R3Shadow = { SHADOW_ONLY, CAR_SH, CAR_FN, setSoften, setOff, setNightOnly, casters, init, setQuality, update, lightsChunk, PARS, U, S, OCC_PARS, setCars };
})(typeof window !== 'undefined' ? window : globalThis);
