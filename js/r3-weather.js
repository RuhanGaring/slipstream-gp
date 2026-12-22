// Weather for the 3D renderer: falling rain as streaks that stretch with the relative speed
// between the drops and the camera, and an overcast storm sky laid over the venue's sky.
// The track's wetness, the dimmer light and the heavier fog live in render3d and r3-shaders.
(function (G) {
  'use strict';
  const F1 = G.F1, THREE = G.THREE;

  const N = 14000, BOX = [56, 24, 56], FALL = 9.5;

  // (2026-12-12, rebuilt: one-pixel lines of one length and one brightness, white at night, read as
  // scratches on the picture.) Each drop is now a soft ribbon facing the camera: as wide as the drop
  // (1 to 4 mm; never under about a pixel, its light spread thinner instead), as long as the drop moves
  // against the camera in a 1/100 s exposure, its fall speed set by its size (small drops 4 m/s, large
  // 9). Drops near the lens are out of focus: wider and fainter. A drop's light is the light round it
  // (uCol: the fog's colour, which the renderer keeps to the scene's light, a little lifted): it reads
  // pale against shade and the dark trees, near invisible against the sky, as in footage.
  const RAIN_VS = [
    '#include <common>',
    '#include <logdepthbuf_pars_vertex>',
    'attribute vec3 aSeed; attribute vec2 aCorner;',
    'uniform vec3 uCam; uniform vec3 uCamV; uniform float uTime; uniform vec3 uBox; uniform float uFall; uniform vec2 uRes;',
    'varying float vA; varying vec2 vQ;',
    'float h1(float x){ return fract(sin(x * 91.3458) * 47453.5453); }',
    'void main(){',
    '  float hs = h1(aSeed.x * 17.0 + aSeed.y * 31.0 + aSeed.z * 7.0), dia = mix(0.0012, 0.004, hs * hs);',
    '  float fall = uFall * mix(0.45, 1.0, sqrt(hs));',
    // a fixed field of drops falling and wrapping round the camera
    '  vec3 b = aSeed * uBox + vec3(0.0, -fall * uTime, 0.0);',
    '  vec3 head = uCam + mod(b - uCam + uBox * 0.5, uBox) - uBox * 0.5;',
    '  vec3 rel = vec3(0.0, -fall, 0.0) - uCamV;',
    '  vec3 tail = head - rel * 0.01;',
    '  vec4 c0 = projectionMatrix * viewMatrix * vec4(head, 1.0), c1 = projectionMatrix * viewMatrix * vec4(tail, 1.0);',
    '  float dc = length(head - uCam);',
    '  if (c0.w < 0.3 || c1.w < 0.3) { gl_Position = vec4(0.0, 0.0, -2.0, 1.0); vA = 0.0; vQ = vec2(0.0); return; }',
    '  vec2 s0 = c0.xy / c0.w * 0.5 * uRes, s1 = c1.xy / c1.w * 0.5 * uRes, dv = s1 - s0; float L = length(dv);',
    '  vec2 dir = L > 1e-3 ? dv / L : vec2(0.0, 1.0), nrm = vec2(-dir.y, dir.x);',
    // the drop's width in pixels, and the blur of a drop off the focus (focused some 8 m out)
    '  float f = projectionMatrix[1][1] * 0.5 * uRes.y, wd = dia * f / c0.w, coc = 1.6 * abs(1.0 / dc - 1.0 / 8.0) * f * 0.004;',
    '  float wpx = max(1.2, wd + coc);',
    '  vec4 c = mix(c0, c1, aCorner.x);',
    '  vec2 off = nrm * aCorner.y * wpx * 0.5 + dir * (aCorner.x * 2.0 - 1.0) * wpx * 0.5;',
    '  c.xy += off / (0.5 * uRes) * c.w;',
    '  vQ = vec2(aCorner.x, aCorner.y);',
    // its light, spread over the streak (thinner for a long or blurred one), faded out near and far
    // (a drop is far brighter than its share of a pixel: it gathers the sky's light, and its highlight
    // carries; sub-pixel drops count as a third of a pixel, as the streaks in footage read)
    '  vA = clamp((wd + 0.35) / wpx, 0.0, 1.0) * 12.0 / (12.0 + L) * (1.0 - smoothstep(9.0, 30.0, dc)) * smoothstep(0.6, 2.0, dc);',
    '  gl_Position = c;',
    '  #include <logdepthbuf_vertex>',
    '}'].join('\n');
  const RAIN_FS = [
    '#include <logdepthbuf_pars_fragment>',
    'uniform float uAlpha; uniform vec3 uCol; varying float vA; varying vec2 vQ;',
    'void main(){',
    '  #include <logdepthbuf_fragment>',
    '  float a = (1.0 - vQ.y * vQ.y) * smoothstep(0.0, 0.25, vQ.x) * (1.0 - smoothstep(0.75, 1.0, vQ.x));',
    '  gl_FragColor = vec4(uCol, clamp(vA * a * uAlpha, 0.0, 1.0));',
    '  #include <tonemapping_fragment>',
    '  #include <colorspace_fragment>',
    '}'].join('\n');

  const STORM_FS = [
    'uniform float uRain; uniform vec3 uFog; uniform float uTime; varying vec3 vDir;',
    'float h21(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }',
    'float vn(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);',
    '  return mix(mix(h21(i), h21(i + vec2(1.0, 0.0)), f.x), mix(h21(i + vec2(0.0, 1.0)), h21(i + vec2(1.0, 1.0)), f.x), f.y); }',
    'float fbm(vec2 p){ float s = 0.0, a = 0.5; for (int k = 0; k < 5; k++){ s += a * vn(p); p *= 2.03; a *= 0.5; } return s; }',
    'void main(){',
    '  vec3 d = normalize(vDir); float y = max(d.y, 0.0);',
    '  vec2 uv = d.xz / (y + 0.18) * 1.2 + vec2(uTime * 0.004, uTime * 0.0015);',
    '  float n = fbm(uv);',
    '  vec3 low = uFog * 0.95, high = uFog * mix(0.42, 0.62, n);',
    '  vec3 c = mix(low, high, pow(clamp(y, 0.0, 1.0), 0.45));',
    '  c *= 0.82 + 0.3 * fbm(uv * 3.0 + 4.0);',
    '  gl_FragColor = vec4(c, clamp(uRain * 1.15, 0.0, 0.96));',
    '  #include <tonemapping_fragment>',
    '  #include <colorspace_fragment>',
    '}'].join('\n');

  function create(scene) {
    // rain: a quad a drop (corners: x 0 at the head, 1 at the tail; y across)
    const pos = new Float32Array(N * 4 * 3), seed = new Float32Array(N * 4 * 3), cor = new Float32Array(N * 4 * 2), idx = new Uint32Array(N * 6);
    for (let i = 0; i < N; i++) {
      const a = Math.random(), b = Math.random(), c = Math.random();
      for (let k = 0; k < 4; k++) { seed.set([a, b, c], (i * 4 + k) * 3); cor.set([k >> 1, (k & 1) ? 1 : -1], (i * 4 + k) * 2); }
      idx.set([i * 4, i * 4 + 1, i * 4 + 3, i * 4, i * 4 + 3, i * 4 + 2], i * 6);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('aSeed', new THREE.BufferAttribute(seed, 3));
    g.setAttribute('aCorner', new THREE.BufferAttribute(cor, 2));
    g.setIndex(new THREE.BufferAttribute(idx, 1));
    const m = new THREE.ShaderMaterial({
      uniforms: { uCam: { value: new THREE.Vector3() }, uCamV: { value: new THREE.Vector3() }, uTime: { value: 0 }, uBox: { value: new THREE.Vector3(...BOX) }, uFall: { value: FALL }, uAlpha: { value: 0.4 }, uRes: { value: new THREE.Vector2(1280, 720) }, uCol: { value: new THREE.Color(0.7, 0.72, 0.76) } },
      vertexShader: RAIN_VS, fragmentShader: RAIN_FS, transparent: true, depthWrite: false, fog: false,
    });
    const rain = new THREE.Mesh(g, m);
    rain.frustumCulled = false; rain.renderOrder = 8; rain.visible = false;
    scene.add(rain);
    // storm sky
    const sm = new THREE.ShaderMaterial({
      uniforms: { uRain: { value: 0 }, uFog: { value: new THREE.Color(0.5, 0.53, 0.58) }, uTime: { value: 0 } },
      vertexShader: 'varying vec3 vDir; void main(){ vDir = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: STORM_FS, side: THREE.BackSide, transparent: true, depthWrite: false, depthTest: true, fog: false,
    });
    const storm = new THREE.Mesh(new THREE.SphereGeometry(8800, 24, 12), sm);
    storm.renderOrder = -9; storm.frustumCulled = false; storm.visible = false;
    scene.add(storm);
    const lastCam = new THREE.Vector3(); let have = false; const vel = new THREE.Vector3();
    return {
      rain, storm,
      // k: rain intensity 0..1; cam: the camera; dt in seconds; fog: the venue's fog colour (linear)
      update(k, cam, dt, time, fog) {
        rain.visible = k > 0.03; storm.visible = k > 0.03;
        if (!rain.visible) { have = false; return; }
        if (have && dt > 0) vel.lerp(new THREE.Vector3().subVectors(cam.position, lastCam).divideScalar(dt), Math.min(1, dt * 12));
        else if (!have) vel.set(0, 0, 0);
        have = true; lastCam.copy(cam.position);
        const u = m.uniforms;
        u.uCam.value.copy(cam.position); u.uCamV.value.copy(vel); u.uTime.value = time; u.uAlpha.value = (0.35 + 0.65 * k) * (this.alphaK == null ? 1 : this.alphaK); // (2026-12-12: 0.1 + 0.3 k drew a field of white needles over the grass from the TV cameras; photos of wet races show the rain only faintly)
        g.setDrawRange(0, Math.floor(N * (0.25 + 0.75 * k) * Math.min(1, this.density == null ? 1 : this.density)) * 6); // density: advanced graphics
        if (this.res) u.uRes.value.copy(this.res);
        if (fog) u.uCol.value.copy(fog).multiplyScalar(1.35).addScalar(0.08 * (this.light == null ? 0.375 : this.light)); // (and a share of the light on the ground, floodlights too: a fixed 0.03 drew white needles once the camera opened up at night)
        storm.position.copy(cam.position);
        sm.uniforms.uRain.value = k; sm.uniforms.uTime.value = time; if (fog) sm.uniforms.uFog.value.copy(fog).multiplyScalar(0.8);
      },
    };
  }

  F1.R3W = { create };
})(typeof window !== 'undefined' ? window : globalThis);
