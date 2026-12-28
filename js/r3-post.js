// Post-processing for the 3D renderer. The scene renders into a multisampled half-float
// target in linear radiance (white ground = 1.0); everything below works in that space
// and only the final composite applies exposure, tone mapping and the sRGB transfer.
//   SSAO        Alchemy-style ambient obscurance from the log depth buffer, depth-aware blur
//   bloom       soft-threshold prefilter + 6-level downsample / upsample chain
//   sun shafts  screen-space radial scattering of the visible sky around the sun
//   motion blur camera reprojection for the static world; cars (and the ground their shadows
//               fall on) carry their own screen velocity from a velocity pass, so a car running
//               alongside at your speed stays sharp
//   TAA         temporal anti-aliasing: the camera is jittered by a fraction of a pixel each
//               frame and the frames are blended along their motion (camera reprojection for the
//               world, the velocity pass for cars), with the history clipped to the colours
//               around each pixel so nothing smears; the composite sharpens it back a little
//   wet road    on a wet road, the cars, scenery, lamps and spray on the screen, traced and spread by the
//               water film's roughness, added to the sky the road's own material reflects
//   lens rain   in a wet race, drops on the lens of an onboard or chase camera, bending what is
//               behind them, blown back into streaks at speed
//   composite   AgX or ACES tone mapping, vignette, chromatic aberration, grain dither
//   FXAA        on the finished picture: edges found by their contrast are smoothed along their
//               direction (the classic FXAA of Timothy Lottes); the grain goes on after it
(function (G) {
  'use strict';
  const F1 = G.F1, OC = F1.R3OnboardCam;

  let R = null, W = 2, H = 2;
  const Q = { on: true, taa: true, fxaa: true, scale: 1, msaa: 4, ssao: true, aoSamples: 12, aoK: 0.85, bloom: true, bloomK: 0.06, shafts: true, shaftK: 0.45, motion: true, shutter: 180, lens: true, grain: true, tone: 'agx', autoExp: 0.6, aeKey: 0.2, aeMin: 0.6, aeMax: 3.2, aeSpeed: 1.2, aeCenter: 0.6, aeSky: 0.35, aeSun: 1, aeNear: 4, aeSkyKey: 0.8,
    // The camera (Settings: lens distortion, glare and lens flare, halation, sensor noise; the F7 panel's
    // Picture tab holds the amounts, keys cam*): what a real camera does to the light on its way to the picture.
    lensDist: true, flare: true, halation: true,
    camStarRot: 0.3,
    // the lens: real lenses measured for the Lensfun database (LENSES below); 1 = as measured
    camDist: 1, camTca: 1, camVig: 0.4, // distortion, colour fringing (lateral CA), vignetting (the rest is the camera's own shading correction)
    // the sensor (Brooks et al. 2019, "Unprocessing Images for Learned Raw Denoising"): shot noise at unit
    // gain in raw units, the read noise as a share of their fit to real cameras, the raw white point in scene units
    camNoiseShot: 0.00002, camNoiseRead: 1, camNoiseWhite: 2,
    camHal: 0.12, camHalR: 1, camHalG: 0.32, camHalB: 0.12, // halation: strength and tint
    // flare: ghosts (1 = as the lens's coatings give), the star, its length, the veil, the sun's
    // blown core, lens dirt, and the sun's brightness against the sky round it (sets everything's scale)
    camGhost: 0.5, camStar: 1.4, camStarLen: 0.35, camVeil: 0.01, camCore: 0.35, camDirt: 0.006, camGrad: 0, // (camGrad: the onboard cameras' graduated ND, stops at the top. Off since 2026-12-20: F1 25's T-cam has none, its sky stays pale to the top of the picture, and at 1.7 stops ours read navy)
    camSunRatio: 20000,
    onboardCam: 'broadcast', onboardK: 1 }; // the broadcast's camera on the car ('clean': none), js/r3-onboardcam.js
  // Lenses measured for the Lensfun database (lensfun.github.io, data/db): ptlens distortion (a, b, c), poly3
  // lateral chromatic aberration (vr, br, vb, bb), pa vignetting (k1, k2, k3) at its widest measured aperture,
  // and the aspect of the sensor it was measured on (Lensfun's unit radius is half its shorter side)
  const LENSES = {
    // Sony DT 16-50mm f/2.8 SSM at 16 mm (APS-C): a wide zoom, for the onboard cameras
    wide: { d: [0.0313950, -0.0812810, 0.0164699], t: [1.0005348, 0.0000214, 1.0000420, -0.0000256], v: [-0.5400, 0.3424, -0.1866], as: 1.5 },
    // DJI MFT 15mm f/1.7 ASPH (Micro Four Thirds): the chase cameras
    mid: { d: [0.0155789, -0.065273, 0.0103711], t: [1.0002528, -0.0001022, 0.9999074, 0.0001266], v: [-0.3124699, 0.0160399, -0.0638997], as: 4 / 3 },
    // DJI FC3411 (a drone's built-in camera, 1/2.3 inch): the free and orbit cameras
    drone: { d: [0.014878, -0.0317787, -0.000777849], t: [1.0003052, -0.0000204, 1.0000320, -0.0000365], v: [-1.3024, 0.0998, 0.3900], as: 4 / 3 },
  };
  // the kind of camera behind each view: its lens (none: a long broadcast zoom, straight lines stay
  // straight), its sensor (a single sensor behind a Bayer filter, or a broadcast camera's three, one
  // per colour, behind a prism) and how noisy it is (a small onboard sensor gathers less light)
  // (flare: the prescription its ghosts come from; blades: the iris (0: a fixed round aperture, no
  // star); dirt: how dirty the front of the lens gets)
  const CAMS = { onboard: { lens: 'wide', bayer: 1, iso: 1.1, flare: 'wide', dirt: 1 }, chase: { lens: 'mid', bayer: 1, iso: 1, flare: 'mid', dirt: 0.6 }, drone: { lens: 'drone', bayer: 1, iso: 1.5, flare: 'mid', blades: 0, dirt: 0.3 }, broadcast: { lens: null, bayer: 0, iso: 0.6, flare: 'tele', dirt: 0.15 } };
  // FLARE-BEGIN (tools/flaregen.py)
  const FLARE = {"wide":{"f":21.727,"fnum":5.6,"blades":0,"round":1.0,"n":14,"g":[[2.2399,1.6948,0.3414,0.0442],[-0.1048,-0.4208,0.1566,-0.0085],[1.6607,0.3595,0.8336,0.0388],[1.6607,0.3343,0.8336,0.036],[-0.4959,-0.5576,0.9649,0.0696],[-3.0428,-2.5362,0.3173,-0.041],[-0.4959,-0.4911,0.9649,0.0613],[-0.9283,-1.3666,0.2745,0.0355],[-2.9213,0.6122,2.213,-0.2862],[-1.475,-1.4551,1.189,0.2238],[-1.4537,-0.2726,0.6895,0.0243],[-2.2955,0.8456,1.9673,-0.2544],[0.5479,-0.2713,0.3865,-0.0136],[-0.647,1.155,1.1286,-0.146]],"c":[[0.0001895,0.0002726,0.001048],[0.003013,0.002008,0.002661],[0.0004269,0.0003898,0.0004803],[0.0004239,0.0003898,0.0004845],[0.0002356,0.0001699,0.0002457],[0.000372,0.0001438,0.000393],[0.0002339,0.0001699,0.0002478],[0.0002568,5.815e-05,0.0004001],[5.662e-07,4.87e-06,3.488e-05],[4.09e-05,2.378e-05,3.653e-05],[9.949e-06,5.864e-05,0.0002821],[9.13e-07,4.267e-06,2.383e-05],[0.0004372,0.0002485,0.0003566],[3.979e-05,1.745e-05,2.296e-05]],"s":[[1.0584,0.9345],[0.7685,1.2543],[1.0499,0.9444],[1.0536,0.9404],[0.9989,0.9986],[1.1411,0.8448],[1.0024,0.9944],[0.9213,1.0882],[0.9957,1.005],[0.9993,1.0001],[1.0721,0.9193],[0.9894,1.0117],[0.8655,1.1469],[0.9893,1.0119]]},"mid":{"f":49.9,"fnum":8,"blades":7,"round":0.25,"n":14,"g":[[-1.1675,-1.1932,0.0162,0.004],[1.2992,1.2979,0.0008,0.0002],[0.9478,1.0825,0.085,-0.021],[0.7935,1.1574,0.1864,-0.0534],[-0.9175,-0.9992,0.0516,0.0128],[-1.1057,-1.29,0.1162,0.0288],[-0.6458,-1.0053,0.2267,0.0561],[0.4282,0.9121,0.2542,-0.0574],[-1.0992,-0.9068,0.1414,0.0317],[-0.5999,-1.0646,0.2929,0.0725],[0.0773,1.1537,0.4812,-0.1374],[-0.3663,-1.0281,0.4173,0.1033],[-0.3249,-1.0694,0.4694,0.1162],[0.4565,1.058,0.3792,-0.0939]],"c":[[0.006433,0.009941,0.04337],[0.1775,0.03385,0.05263],[0.0001832,0.0002499,0.00153],[4.019e-05,9.927e-05,0.0005175],[0.001711,0.001189,0.002158],[6.472e-05,0.0001143,0.0008828],[2.807e-05,7.058e-05,0.0003741],[1.541e-05,4.803e-05,0.0003082],[0.0001587,0.0001975,0.0004796],[1.18e-05,2.5e-05,0.0001784],[4.572e-06,1.072e-05,6.911e-05],[8.815e-06,1.666e-05,8.87e-05],[4.857e-06,7.789e-06,5.623e-05],[2.687e-05,2.31e-05,5.117e-05]],"s":[[0.8237,1.1966],[4.9858,3.4228],[0.9252,1.0823],[0.9619,1.0419],[0.8758,1.1369],[0.9473,1.0578],[0.9958,1.0048],[0.9977,1.0026],[1.0256,0.9715],[0.9832,1.0184],[0.9889,1.0121],[0.9868,1.0145],[0.9777,1.0245],[0.9993,1.0009]]},"tele":{"f":247.07,"fnum":8,"blades":9,"round":0.45,"n":14,"g":[[0.935,0.9943,0.0922,-0.0599],[-2.7338,-0.6123,0.4882,0.1943],[0.0983,3.2751,0.9596,-2.0434],[-3.7915,-0.4584,0.7085,0.2112],[4.8558,-0.2894,1.2181,-0.5198],[7.1364,-0.2185,1.5866,-0.5112],[1.6095,0.8066,0.9609,0.5039],[0.0624,-2.084,1.639,2.2208],[-9.5316,-0.4669,2.0535,0.6234],[-13.6217,-0.348,2.7988,0.6332],[-3.8505,-3.5995,0.3905,-0.2539],[7.8062,7.3432,0.7201,0.4682],[9.7896,0.2843,0.8123,0.1501],[-32.4967,0.1311,2.7943,-0.5417]],"c":[[6.235e-05,7.852e-05,0.0002512],[2.247e-06,3.84e-06,1.259e-05],[1.097e-06,1.252e-06,2.381e-06],[1.048e-06,1.515e-06,4.937e-06],[6.663e-07,6.822e-07,1.316e-06],[3.857e-07,3.341e-07,6.408e-07],[3.876e-08,5.324e-08,9.518e-08],[2.45e-08,2.024e-08,2.138e-08],[8.312e-09,1.023e-08,1.854e-08],[4.394e-09,4.576e-09,8.248e-09],[4.38e-09,5.464e-09,1.005e-08],[1.26e-09,1.335e-09,2.452e-09],[1.031e-09,1.438e-09,2.619e-09],[1.599e-10,1.344e-10,1.45e-10]],"s":[[0.9965,1.0042],[1.0049,0.9945],[0.9956,1.0049],[1.0055,0.9938],[1.0012,0.9986],[1.0018,0.9979],[0.9973,1.003],[0.9954,1.0051],[1.0023,0.9973],[1.0031,0.9965],[1.009,0.9899],[1.0115,0.9871],[1.0052,0.9939],[1.0043,0.9949]]}};
  // FLARE-END
  // each lens's ghosts as typed arrays for the shader, the f-number folded in: a ghost's brightness
  // against the sky's image is (sun/sky) x the sun's solid angle x R_i R_j / C^2 x 4 N^2 / pi
  const FL = {};
  function flareOf(k) {
    if (FL[k]) return FL[k];
    const t = FLARE[k], n = Math.min(14, t.n), gh = new Float32Array(56), gc = new Float32Array(42), gs = new Float32Array(28), K = 4 * t.fnum * t.fnum / Math.PI;
    // (the coatings' tints kept at a third: judge round 5 saw a large magenta ghost where F1 25's are faint and near neutral)
    for (let i = 0; i < n; i++) { const m = (t.c[i][0] + t.c[i][1] + t.c[i][2]) / 3; gh.set(t.g[i], i * 4); gc.set(t.c[i].map(v => (m + (v - m) / 3) * K), i * 3); gs.set(t.s[i], i * 2); }
    return (FL[k] = { gh, gc, gs, n, blades: t.blades, round: t.round });
  }
  // (cameras on the car, whose meter leaves out the car itself: aeNear, the auto exposure pass)
  const ONBOARD_AE = ['cockpit', 'helmet', 'tcam', 'nose', 'side'];
  // A camera meets less light by opening its iris and its shutter, which gathers more of it, and turns its gain up only when
  // both are open. From a noon's setting (exposure NOON_EXP, js/render3d.js CAM.exp) that is about seven stops: the grey
  // filter of a bright day taken out, f/11 to f/2.8, a 1/1000 s shutter to 1/250. (The noise dates from when every hour's exposure stood near 1. Since the light is in
  // real units, 2026-12-21, a floodlit race's is about 85, all of which was taken for gain: a night race was
  // covered in coloured speckle, 20 of 255 deep on the road, where one on television is all but clean)
  const NOON_EXP = 0.9, CAM_OPEN = 128;
  const camOf = m => ['cockpit', 'helmet', 'tcam', 'nose', 'side'].includes(m) ? CAMS.onboard : m === 'chase' || m === 'far' ? CAMS.chase : m === 'orbit' || m === 'free' ? CAMS.drone : CAMS.broadcast;
  // the colour matrix between sRGB (linear) and a camera's raw colours (Brooks et al.: an xyz2cam matrix
  // of a real camera times sRGB to XYZ, rows normalised so white stays white), its inverse, and the
  // white balance gains a daylight raw needs (red and blue: the middle of their measured ranges)
  const CAM_R2C = [0.6337, 0.2249, 0.1414, 0.0788, 0.7403, 0.1809, 0.0058, 0.2224, 0.7718];
  const CAM_C2R = new THREE.Matrix3().set(...CAM_R2C).invert(), CAM_WB = [2.15, 1, 1.7];
  const RT = {};
  const quadCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const quadGeo = new THREE.BufferGeometry();
  quadGeo.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));
  quadGeo.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 2, 0, 0, 2], 2));
  const quad = new THREE.Mesh(quadGeo); quad.frustumCulled = false;
  const qScene = new THREE.Scene(); qScene.add(quad);
  qScene.userData.ofPicture = true; // (js/r3-firstuse.js)
  function pass(mat, target) {
    quad.material = mat; R.setRenderTarget(target || null); R.render(qScene, quadCam);
    // a pass whose shader failed to compile on this GPU is switched off (once, with a warning)
    // rather than leaving its target empty, which could black out the picture
    if (!mat.userData.checked) {
      const p = R.properties.get(mat).currentProgram;
      if (p) {
        mat.userData.checked = true;
        if (p.diagnostics && p.diagnostics.runnable === false) { mat.userData.broken = true; console.warn('Slipstream: a post-processing shader failed to compile on this GPU and was switched off', p.diagnostics); }
      }
    }
  }
  const _cc = new THREE.Color();
  function clearTo(target, hex) {
    const a = R.getClearAlpha(); R.getClearColor(_cc);
    R.setRenderTarget(target); R.setClearColor(hex, 1); R.clear(true, false, false);
    R.setClearColor(_cc, a);
  }

  const VS = 'varying vec2 vUv;\nvoid main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }';
  const DEPTH = [
    'uniform sampler2D tDepth; uniform float uLogFar; uniform vec2 uProj;',
    // log depth buffer: d = log2(1 + w) / log2(far + 1), so the view distance w = 2^(d * log2(far + 1)) - 1
    // (or reversed depth: uLogFar < 0 and d = near / w, uLogFar holding -near)
    'float viewW(vec2 uv){ float d = texture2D(tDepth, uv).x; return uLogFar < 0.0 ? -uLogFar / max(d, 1e-7) : exp2(d * uLogFar) - 1.0; }',
    'vec3 viewPos(vec2 uv){ float w = viewW(uv); vec2 n = uv * 2.0 - 1.0; return vec3(n.x * w / uProj.x, n.y * w / uProj.y, -w); }'].join('\n');
  const ALL = []; // every pass material, for precompile()
  const mk = (frag, uniforms, o = {}) => { const m = new THREE.ShaderMaterial(Object.assign({ vertexShader: VS, fragmentShader: frag, uniforms, depthTest: false, depthWrite: false, toneMapped: false }, o)); ALL.push(m); return m; };
  let revNear = 0;
  // (the depth the smoke layer's particles are hidden by: shared with js/render3d.js pointsLayer)
  const FXU = { tDepth: { value: null }, uLogFar: { value: 0 }, uProj: { value: new THREE.Vector2(1, 1) }, uFxRes: { value: new THREE.Vector2(1, 1) } };
  const depthU = () => ({ tDepth: { value: null }, uLogFar: { value: 1 }, uProj: { value: new THREE.Vector2(1, 1) } });

  // ---------- SSAO ----------
  // (plus the sky the cars hide from the road under them, js/r3-shadow.js, evaluated per pixel)
  const ssaoMat = mk([
    'varying vec2 vUv;', DEPTH,
    'uniform vec2 uTexel; uniform float uRadius; uniform float uFar; uniform int uSamples; uniform mat4 uInvView; uniform float uFrame;',
    F1.R3Shadow ? F1.R3Shadow.OCC_PARS : 'uniform int uOccN; float r3CarSky(vec3 p, vec3 n) { return 1.0; }',
    'float ign(vec2 p){ return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715)))); }',
    'void main(){',
    '  float w = viewW(vUv);',
    '  if (w > uFar * 0.8) { gl_FragColor = vec4(1.0); return; }',
    // (the surface's normal from the depth of the pixel and its neighbours, read at a depth texel's
    // centre: this pass runs at half size, its pixel centres on the corners between depth texels,
    // and on some rows the neighbour one texel away rounded to the same texel. A zero step made the
    // normal nothing, the road read as fully occluded there: thin dark stripes across the road
    // ahead, one every few rows. A step under a tenth of the larger one is never taken either)
    '  vec2 uc = (floor(vUv / uTexel) + 0.5) * uTexel;',
    '  vec3 p = viewPos(uc);',
    '  vec3 dx1 = viewPos(uc + vec2(uTexel.x, 0.0)) - p, dx2 = p - viewPos(uc - vec2(uTexel.x, 0.0));',
    '  vec3 dy1 = viewPos(uc + vec2(0.0, uTexel.y)) - p, dy2 = p - viewPos(uc - vec2(0.0, uTexel.y));',
    '  float lx1 = dot(dx1, dx1), lx2 = dot(dx2, dx2), ly1 = dot(dy1, dy1), ly2 = dot(dy2, dy2);',
    '  vec3 dx = (lx1 < lx2 && lx1 > 0.01 * lx2) || lx2 < 0.01 * lx1 ? dx1 : dx2, dy = (ly1 < ly2 && ly1 > 0.01 * ly2) || ly2 < 0.01 * ly1 ? dy1 : dy2;',
    '  vec3 n = normalize(cross(dx, dy) + vec3(0.0, 0.0, 1e-12));',
    '  if (dot(n, p) > 0.0) n = -n;',
    // inside the cockpit a 1.5 m radius spans the whole tub and blacks it out: the radius shrinks
    // with distance under a couple of metres, so close surfaces keep only their own creases
    '  float R = min(uRadius, max(0.1, w * 0.22));',
    '  float rad = R * uProj.y / w * 0.5;', // world radius projected to uv
    '  float a0 = ign(gl_FragCoord.xy + uFrame * 5.588238) * 6.2831853, sum = 0.0;', // (turns each frame with TAA: the temporal pass averages the pattern away)
    '  for (int i = 0; i < 16; i++) {',
    '    if (i >= uSamples) break;',
    '    float t = (float(i) + 0.5) / float(uSamples);',
    '    float a = a0 + float(i) * 2.3999632;',
    '    vec2 off = vec2(cos(a), sin(a)) * rad * sqrt(t);',
    '    vec3 v = viewPos(vUv + off) - p;',
    '    float vv = dot(v, v);',
    '    float fall = 1.0 - smoothstep(R * R * 0.5, R * R * 2.0, vv);',
    '    sum += max(0.0, dot(v, n) - 0.02 * w * 0.01) / (vv + 0.01) * fall;',
    '  }',
    '  float ao = uSamples > 0 ? max(0.0, 1.0 - 3.6 * sum / float(uSamples)) : 1.0;', // strong enough that the shade under a car reads as a contact shadow
    '  ao *= ao;',
    '  ao = mix(1.0, ao, smoothstep(0.3, 2.5, w) * 0.5 + 0.5);',
    // (g, once the cars' sky occlusion, is now worked out at full size in the composite)
    '  gl_FragColor = vec4(ao, 1.0, 1.0, 1.0);',
    '}'].join('\n'), Object.assign(depthU(), { uTexel: { value: new THREE.Vector2() }, uRadius: { value: 1.5 }, uFar: { value: 14000 }, uSamples: { value: 12 }, uInvView: { value: new THREE.Matrix4() }, uFrame: { value: 0 } },
    F1.R3Shadow ? { uOccCar: F1.R3Shadow.U.uOccCar, uOccN: F1.R3Shadow.U.uOccN, uOccBC: F1.R3Shadow.U.uOccBC, uOccBR: F1.R3Shadow.U.uOccBR } : {}));

  const blurAOMat = mk([
    'varying vec2 vUv;', DEPTH, 'uniform sampler2D tAO; uniform vec2 uDir;',
    'void main(){',
    '  float w0 = viewW(vUv), ws = 0.0; vec2 s = vec2(0.0);',
    '  for (int i = -3; i <= 3; i++) {',
    '    vec2 uv = vUv + uDir * float(i);',
    '    float wd = abs(viewW(uv) - w0) / (w0 * 0.03 + 0.05);',
    '    float k = exp(-wd * wd) * (1.0 - abs(float(i)) / 4.5);',
    '    s += texture2D(tAO, uv).rg * k; ws += k;',
    '  }',
    '  gl_FragColor = vec4(s / max(ws, 1e-4), 1.0, 1.0);',
    '}'].join('\n'), Object.assign(depthU(), { tAO: { value: null }, uDir: { value: new THREE.Vector2() } }));

  // AO over time: this frame's (noisy, fewer samples) obscurance blended with last frame's,
  // reprojected by the camera and clipped to the range around the pixel. Only the screen-space
  // term (r): the cars' sky occlusion (g) moves with the cars and is exact each frame anyway.
  // The history keeps each pixel's view depth (b), and a carried-over value whose depth is not
  // where this surface was last frame came from something else and is dropped. Without that, in
  // the chase camera (the car still on screen, the road sliding under it) the road beside the car
  // took the car's own unshadowed value: a pale outline between the car and its shadow
  // (tools/halocheck.py checks for it).
  const aoTMat = mk([
    'varying vec2 vUv;', DEPTH, 'uniform sampler2D tAO; uniform sampler2D tHist; uniform mat4 uInvView; uniform mat4 uPrevVP; uniform vec2 uTexel; uniform float uReset;',
    'void main(){',
    '  vec2 c = texture2D(tAO, vUv).rg; float mn = c.r, mx = c.r;',
    '  for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) { float a = texture2D(tAO, vUv + vec2(float(i), float(j)) * uTexel).r; mn = min(mn, a); mx = max(mx, a); }',
    '  vec4 pc = uPrevVP * (uInvView * vec4(viewPos(vUv), 1.0)); vec2 pu = pc.xy / pc.w * 0.5 + 0.5;',
    '  float off = uReset + step(pc.w, 0.0) + step(1.0, max(abs(pu.x - 0.5), abs(pu.y - 0.5)) * 2.0);',
    '  vec4 hh = texture2D(tHist, pu);',
    '  off += step(0.04 * pc.w + 0.15, abs(hh.b - pc.w));',
    '  float h = clamp(hh.r, mn, mx);',
    '  gl_FragColor = vec4(off > 0.5 ? c.r : mix(h, c.r, 0.3), c.g, viewW(vUv), 1.0);',
    '}'].join('\n'), Object.assign(depthU(), { tAO: { value: null }, tHist: { value: null }, uInvView: { value: new THREE.Matrix4() }, uPrevVP: { value: new THREE.Matrix4() }, uTexel: { value: new THREE.Vector2() }, uReset: { value: 1 } }));

  // ---------- temporal anti-aliasing ----------
  // Colours are compared in YCoCg after a soft tone curve (so one bright sparkle does not widen
  // the clip box for everything round it); the history is read with a 5-tap Catmull-Rom filter,
  // which keeps it sharp under sub-pixel motion. Pixels within uStatic metres of the eye (the
  // cockpit, the hands) move with the camera and are not reprojected. As with the AO, the history
  // keeps its view depth (alpha) and a camera-reprojected value from another surface is dropped:
  // the variance clip alone let a car's colours stay on the road along its outline.
  const taaMat = mk([
    'varying vec2 vUv;', DEPTH,
    'uniform sampler2D tCur; uniform sampler2D tHist; uniform sampler2D tVel; uniform mat4 uInvView; uniform mat4 uPrevVP;',
    'uniform vec2 uTexel; uniform vec2 uJit; uniform float uReset; uniform float uStatic;',
    'vec3 tm(vec3 c){ return c / (1.0 + max(c.r, max(c.g, c.b))); }',
    'vec3 itm(vec3 c){ return c / max(1e-4, 1.0 - max(c.r, max(c.g, c.b))); }',
    'vec3 yc(vec3 c){ return vec3(0.25 * c.r + 0.5 * c.g + 0.25 * c.b, 0.5 * c.r - 0.5 * c.b, -0.25 * c.r + 0.5 * c.g - 0.25 * c.b); }',
    'vec3 rgb(vec3 y){ float t = y.x - y.z; return vec3(t + y.y, y.x + y.z, t - y.y); }',
    'vec3 cur(vec2 o){ return yc(tm(min(texture2D(tCur, vUv + o * uTexel).rgb, vec3(512.0)))); }',
    'vec3 hist(vec2 uv){',
    '  vec2 sz = 1.0 / uTexel, p = uv * sz, t1 = floor(p - 0.5) + 0.5, f = p - t1;',
    '  vec2 w0 = f * (-0.5 + f * (1.0 - 0.5 * f)), w1 = 1.0 + f * f * (-2.5 + 1.5 * f), w2 = f * (0.5 + f * (2.0 - 1.5 * f)), w3 = f * f * (-0.5 + 0.5 * f);',
    '  vec2 w12 = w1 + w2, tc0 = (t1 - 1.0) * uTexel, tc3 = (t1 + 2.0) * uTexel, tc12 = (t1 + w2 / w12) * uTexel;',
    '  vec3 c = texture2D(tHist, vec2(tc12.x, tc0.y)).rgb * (w12.x * w0.y) + texture2D(tHist, vec2(tc0.x, tc12.y)).rgb * (w0.x * w12.y)',
    '    + texture2D(tHist, tc12).rgb * (w12.x * w12.y) + texture2D(tHist, vec2(tc3.x, tc12.y)).rgb * (w3.x * w12.y) + texture2D(tHist, vec2(tc12.x, tc3.y)).rgb * (w12.x * w3.y);',
    '  float ws = w12.x * w0.y + w0.x * w12.y + w12.x * w12.y + w3.x * w12.y + w12.x * w3.y;',
    '  return max(c / ws, vec3(0.0));',
    '}',
    'void main(){',
    '  vec3 c0 = cur(vec2(0.0));',
    '  vec3 m1 = c0, m2 = c0 * c0, s;',
    '  s = cur(vec2(-1.0, 0.0)); m1 += s; m2 += s * s; s = cur(vec2(1.0, 0.0)); m1 += s; m2 += s * s;',
    '  s = cur(vec2(0.0, -1.0)); m1 += s; m2 += s * s; s = cur(vec2(0.0, 1.0)); m1 += s; m2 += s * s;',
    '  s = cur(vec2(-1.0, -1.0)); m1 += s; m2 += s * s; s = cur(vec2(1.0, -1.0)); m1 += s; m2 += s * s;',
    '  s = cur(vec2(-1.0, 1.0)); m1 += s; m2 += s * s; s = cur(vec2(1.0, 1.0)); m1 += s; m2 += s * s;',
    '  vec3 mu = m1 / 9.0, sg = sqrt(max(m2 / 9.0 - mu * mu, 0.0));',
    // where this pixel was last frame: its own velocity for a car, else the camera's reprojection
    '  float w = viewW(vUv); vec2 u0 = vUv - uJit, n = u0 * 2.0 - 1.0;',
    '  vec3 p = vec3(n.x * w / uProj.x, n.y * w / uProj.y, -w);',
    '  vec4 pc = uPrevVP * (uInvView * vec4(p, 1.0)); vec2 pu = pc.xy / pc.w * 0.5 + 0.5;',
    '  vec4 mv = texture2D(tVel, vUv);',
    '  bool car = mv.a > 0.5 && abs(mv.b - w) < 0.3 + 0.02 * mv.b;',
    '  if (car) pu = u0 - mv.xy;',
    '  if (w < uStatic) pu = u0;',
    '  vec2 dp = (u0 - pu) / uTexel;',
    '  float off = uReset + step(pc.w, 0.0) + step(1.0, max(abs(pu.x - 0.5), abs(pu.y - 0.5)) * 2.0);',
    '  if (!car && w >= uStatic) off += step(0.04 * pc.w + 0.15, abs(texture2D(tHist, pu).a - pc.w));',
    '  vec3 h = yc(tm(min(hist(pu), vec3(512.0))));',
    // clip toward the middle of the box (variance clipping, a little tighter when it moves)
    '  float g = mix(1.25, 0.85, clamp(length(dp) / 24.0, 0.0, 1.0));',
    '  vec3 lo = min(mu - g * sg, c0), hi = max(mu + g * sg, c0);',
    '  vec3 ctr = 0.5 * (hi + lo), ext = 0.5 * (hi - lo) + 1e-5, d = h - ctr, a = abs(d / ext);',
    '  float m = max(a.x, max(a.y, a.z)); if (m > 1.0) h = ctr + d / m;',
    '  float k = off > 0.5 ? 1.0 : mix(0.09, 0.22, clamp(length(dp) / 30.0, 0.0, 1.0));',
    // Back out of the compressed space, safely. The blend is done on colours squeezed below 1
    // (tm) and expanded again by c / (1 - max): the clip toward the box, made in YCoCg, could
    // hand back a channel at or past 1 (or below 0) for a bright pixel, a glint of sun on a car
    // or on the road far ahead, and the expansion then made it thousands of times too bright for
    // a frame (or negative), which the bloom spread into a green and purple blob and, smaller,
    // into the sparkle over the road ahead. So the result is kept inside the space it lives in
    // (at most 99 times white, as tm(99) = 0.99), and a NaN falls back to this frame's colour.
    '  vec3 o = rgb(mix(h, c0, k));',
    '  if (!(o.r == o.r && o.g == o.g && o.b == o.b)) o = rgb(c0);',
    '  gl_FragColor = vec4(itm(clamp(o, 0.0, 0.99)), w);', // (alpha: this pixel's depth, for the next frame's test)
    '}'].join('\n'), Object.assign(depthU(), { tCur: { value: null }, tHist: { value: null }, tVel: { value: null }, uInvView: { value: new THREE.Matrix4() }, uPrevVP: { value: new THREE.Matrix4() },
    uTexel: { value: new THREE.Vector2() }, uJit: { value: new THREE.Vector2() }, uReset: { value: 1 }, uStatic: { value: 0 } }));
  // ---------- FXAA ----------
  // The tone-mapped picture (sRGB, 8 bit) in, the canvas out. Only pixels on an edge (local
  // contrast over an eighth of the brightest, and over a small floor) are touched, so textures
  // stay sharp. Then the grain, which the composite leaves out when this pass runs.
  const fxaaMat = mk([
    'varying vec2 vUv; uniform sampler2D tSrc; uniform vec2 uTexel; uniform float uGrain; uniform float uLens; uniform float uTime; uniform vec2 uRes;',
    'float lum(vec3 c){ return dot(c, vec3(0.299, 0.587, 0.114)); }',
    'float hash(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }',
    'void main(){',
    '  vec3 cM = texture2D(tSrc, vUv).rgb;',
    '  float lM = lum(cM);',
    '  float lNW = lum(texture2D(tSrc, vUv + vec2(-1.0, -1.0) * uTexel).rgb), lNE = lum(texture2D(tSrc, vUv + vec2(1.0, -1.0) * uTexel).rgb);',
    '  float lSW = lum(texture2D(tSrc, vUv + vec2(-1.0, 1.0) * uTexel).rgb), lSE = lum(texture2D(tSrc, vUv + vec2(1.0, 1.0) * uTexel).rgb);',
    '  float lMin = min(lM, min(min(lNW, lNE), min(lSW, lSE))), lMax = max(lM, max(max(lNW, lNE), max(lSW, lSE)));',
    '  vec3 c = cM;',
    '  if (lMax - lMin > max(0.0312, lMax * 0.125)) {',
    // the edge runs across the steepest change; sample along it, at most 8 pixels each way
    '    vec2 dir = vec2(-((lNW + lNE) - (lSW + lSE)), (lNW + lSW) - (lNE + lSE));',
    '    float red = max((lNW + lNE + lSW + lSE) * 0.03125, 0.0078125);',
    '    dir = clamp(dir / (min(abs(dir.x), abs(dir.y)) + red), -8.0, 8.0) * uTexel;',
    '    vec3 a = 0.5 * (texture2D(tSrc, vUv + dir * (1.0 / 3.0 - 0.5)).rgb + texture2D(tSrc, vUv + dir * (2.0 / 3.0 - 0.5)).rgb);',
    '    vec3 b = a * 0.5 + 0.25 * (texture2D(tSrc, vUv - dir * 0.5).rgb + texture2D(tSrc, vUv + dir * 0.5).rgb);',
    '    float lb = lum(b);',
    '    c = lb < lMin || lb > lMax ? a : b;',
    '  }',
    '  c += (hash(vUv * uRes + fract(uTime) * 61.0) - 0.5) * (uLens > 0.5 ? 0.016 : 0.006) * uGrain;',
    '  gl_FragColor = vec4(c, 1.0);',
    '}'].join('\n'), { tSrc: { value: null }, uTexel: { value: new THREE.Vector2() }, uGrain: { value: 0 }, uLens: { value: 0 }, uTime: { value: 0 }, uRes: { value: new THREE.Vector2() } });

  const HALTON = (i, b) => { let f = 1, r = 0; while (i > 0) { f /= b; r += f * (i % b); i = Math.floor(i / b); } return r; };

  // ---------- wet road reflections ----------
  // Wet asphalt is a rough surface under a thin film, not a mirror: it scatters what it reflects into a
  // lobe, tall and narrow at a glancing angle. The base of it is the sky probe at the film's roughness, and
  // the road's own material draws that (js/r3-shaders.js, wet block). This adds only what the probe does not
  // know: the cars, walls, trees, lamps and spray on the screen, as the difference between what a ray from the
  // road meets and what the probe gives in that direction. A ray that meets nothing, or that is not sure
  // (behind something, off the screen, far away), adds nothing, so there is no second picture of the sky and
  // no edge where the rays stop finding things.
  //   wetTraceMat  film: at half the width and a quarter of the height (the lobe is tall, so the height is
  //                smeared anyway); standing water: again at half size, only in the puddles, kept fairly sharp
  //   wetBlurMat   the film's lobe: two passes over the road's own pixels (never a car's), as long as the
  //                roughness and the distance to the thing reflected make it, so it is sharp where a tyre
  //                touches and a long soft streak under a lamp
  //   wetMixMat    at full size: the Fresnel of water, added on pixels the road itself marked
  // Which pixels are road is the scene's alpha: a wet ground material writes 4 + its share of direct light
  // there (the rest stays within 0..1), so a car's edge is exact, antialiased, in any camera and paused or
  // not. (It was the cars' velocity hulls, coarse, at half size and only there with motion blur on.)
  // Nothing here is random and nothing changes from frame to frame: TAA is off by default.
  // (r3Dry: the tunnel's roof keeps the rain off the road under it, as the road's own shader has it: js/r3-tunnel.js mask, b)
  const WET_PARS = 'uniform sampler2D uTunMap; uniform vec4 uTunBox;\nfloat r3Dry(vec2 p){ return 1.0 - 0.85 * clamp((texture2D(uTunMap, (p - uTunBox.xy) * uTunBox.zw).b - 0.1) / 0.8, 0.0, 1.0); }\nuniform vec2 uAx; uniform float uSig; uniform vec3 uUp;\n' +
    // (alpha of the film's buffers: 0 no road; else how far the lobe opens, 0..1, and the road's own slope along the ray)
    'float wPack(float sl, float sz){ return floor(clamp(sl + 0.155, 0.0, 0.31) * 100.0) + 1.0 + 0.96 * clamp(sz, 0.0, 1.0) + 0.02; }\n' +
    // how much water of roughness r sends back at an angle, as the materials have it (three's DFGApprox): a rough film
    // comes to some 0.3 at a glance, its stones shade each other, where a smooth sheet would come to a mirror
    'float wFr(float r, float nv){ vec4 k = r * vec4(-1.0, -0.0275, -0.572, 0.022) + vec4(1.0, 0.0425, 1.04, -0.04); float a = min(k.x * k.x, exp2(-9.28 * nv)) * k.x + k.y; return 0.02 * (-1.04 * a + k.z) + 1.04 * a + k.w; }\n' +
    'vec2 wUnpack(float a){ return vec2((floor(a) - 1.0) / 100.0 - 0.15, (fract(a) - 0.02) / 0.96); }';
  const wetTraceMat = mk([
    'varying vec2 vUv;', DEPTH, WET_PARS,
    'uniform sampler2D tScene; uniform sampler2D tFx; uniform float uFxOn; uniform sampler2D tMask; uniform vec4 uMaskB; uniform mat4 uInvView; uniform mat4 uView; uniform mat4 uProjM; uniform float uK; uniform vec3 uWaterQ; uniform float uPud; uniform float uTime;',
    'uniform sampler2D tEnv; uniform vec3 uEnvP; uniform float uEnvI; uniform vec4 uEven; uniform vec2 uSky;',
    'uniform float uOcG;', F1.R3S.OC_SKY, // (how far the sky is an overcast one, js/r3-shaders.js ocSky)
    '#define ENVMAP_TYPE_CUBE_UV\n#define CUBEUV_TEXEL_WIDTH uEnvP.x\n#define CUBEUV_TEXEL_HEIGHT uEnvP.y\n#define CUBEUV_MAX_MIP uEnvP.z\n#include <common>\n#include <cube_uv_reflection_fragment>',
    'float wxH(vec2 p){ vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }',
    'float wxN(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(wxH(i), wxH(i + vec2(1.0, 0.0)), f.x), mix(wxH(i + vec2(0.0, 1.0)), wxH(i + vec2(1.0, 1.0)), f.x), f.y); }',
    'uniform vec2 uFog; uniform vec2 uFogNear; uniform float uLampL; uniform sampler2D tTrk;', F1.R3S.WX_FIELD,
    // What the road mirrors where the screen does not show it: the surroundings, not a bare sky (owner, 2026-12-22: the
    // reflections were cut off where the thing itself left the picture). With live reflections on, the cube drawn round
    // the car from the circuit's low-detail copy (js/render3d.js probeStep), its buildings, stands, trees, lamps and sky;
    // its alpha holds how far off each thing is, so the direction is put right for a road point away from the car.
    // Without it, the sky probe and the cloud over it, behind what stands beside the road (uHf, tHf: js/r3-carshade.js heights)
    'uniform float uLive; uniform samplerCube tCube; uniform vec3 uCubeC; uniform sampler2D tHf; uniform vec4 uHfB; uniform vec3 uHfC;',
    'vec3 wBase(vec3 wp, vec3 d, float rg){',
    '  if (uLive > 0.5) { vec3 q = wp - uCubeC, u = d; float l = length(q), b = dot(q, d);',
    '    for (int i = 0; i < 2; i++) { float a = textureCube(tCube, u).a, r = a > 0.99 ? 1e4 : max(a * 300.0, l + 1.0); u = normalize(q + d * (sqrt(b * b + r * r - l * l) - b)); }',
    '    return textureCubeUV(tEnv, u, rg).rgb; }',
    // (the cloud as js/render3d.js DECK_FS draws it: thin haze low down, under it the deck)
    '  float hi = smoothstep(0.0, 0.22, d.y); vec3 E = mix(textureCubeUV(tEnv, d, rg).rgb * uEnvI, uEven.rgb * mix(1.0, ocSky(d.y), uOcG) * mix(1.0, 0.85, hi), uEven.w * mix(mix(0.55, 0.97, uOcG), 0.97, hi));',
    '  if (uHfB.z > 0.0) { vec2 h = normalize(d.xz + 1e-5); float el = d.y / max(length(d.xz), 1e-3), top = 0.0, t = 6.0;',
    '    for (int i = 0; i < 9; i++) { vec4 s = texture2D(tHf, (wp.xz + h * t - uHfB.xy) * uHfB.zw); top = max(top, (s.r - s.a * wp.y) / t * exp(-t * t * uFog.x * uFog.x)); t *= 1.45; }',
    '    E = mix(E, uHfC, smoothstep(el - 0.3 * rg, el + 0.6 * rg, top)); }',
    '  return E; }',
    'vec2 toUv(vec3 q){ vec4 c = uProjM * vec4(q, 1.0); return c.xy / c.w * 0.5 + 0.5; }',
    'void main(){',
    '  gl_FragColor = vec4(0.0);',
    // (one whole texel of the picture: its depth, its mark and its place belong together)
    '  ivec2 sz = textureSize(tScene, 0), ip = ivec2(vUv * vec2(sz)); vec2 uv0 = (vec2(ip) + 0.5) / vec2(sz);',
    '  if (texelFetch(tScene, ip, 0).a < 2.0) return;',
    '  float w = viewW(uv0);',
    '  vec3 p = viewPos(uv0), wp = (uInvView * vec4(p, 1.0)).xyz;',
    '  vec3 wm = texture2D(tMask, (wp.xz - uMaskB.xy) / uMaskB.zw).rgb;',
    // the water here, as the road's own shader has it (js/r3-shaders.js R3_TRK; js/race.js water): the depth off
    // the line (uWaterQ.x mm), the line's share of it (y), standing water where the mask's b says it collects
    // (the road shader's own max(dips, camber edge), js/render3d.js wetMask), the deepest hollows filling first
    // (its depth varies as the road's does, by the same field: tTrk holds how far across the road and from the line a place is)
    '  vec2 tk = texture2D(tTrk, (wp.xz - uMaskB.xy) / uMaskB.zw).rg; float wfd = abs(tk.x) < 40.0 ? wxField(wp.xz, tk.x, tk.y) : 1.0;',
    '  float wmm = uWaterQ.x * (1.0 - wm.g * (1.0 - uWaterQ.y)) * wfd * r3Dry(wp.xz), ww = 1.0 - exp(-wmm / 0.4);',
    '  float wlv = clamp((wmm - 0.35) / 2.05, 0.0, 1.0), wsh = max(1.05 - 0.45 * wlv, 1.25 - 5.45 * wlv);',
    '  if (uPud > 0.5 && wm.b < wsh - 0.155) return;', // (nowhere near a hollow, whatever the noise below adds)
    '  float nB = wxN(wp.xz * 0.11) - 0.5, nF = wxN(wp.xz * 0.43) - 0.5;',
    '  float pud = wmm > 0.02 ? smoothstep(wsh - 0.04, wsh + 0.08, wm.b + 0.16 * nB + 0.07 * nF) : 0.0;',
    '  if (uPud > 0.5 && pud < 0.02) return;',
    '  float cov = uPud > 0.5 ? 1.0 : smoothstep(0.0, 0.6, clamp(ww * (1.0 + (0.44 * nB + 0.16 * nF) * (1.0 - ww)), 0.0, 1.0));',
    // the road's slope here, from road pixels a few texels away (a hill's road mirrors about itself, not the level)
    '  vec3 V = normalize(p), N = uUp; float dq = 3.0;',
    '  { vec2 e = dq / vec2(sz); ivec2 d = ivec2(int(dq), 0);',
    '    float ax = texelFetch(tScene, ip + d.xy, 0).a, bx = texelFetch(tScene, ip - d.xy, 0).a, ay = texelFetch(tScene, ip + d.yx, 0).a, by = texelFetch(tScene, ip - d.yx, 0).a;',
    '    if (max(ax, bx) > 3.9 && max(ay, by) > 3.9) { vec3 dx = ax > 3.9 ? viewPos(uv0 + vec2(e.x, 0.0)) - p : p - viewPos(uv0 - vec2(e.x, 0.0)), dy = ay > 3.9 ? viewPos(uv0 + vec2(0.0, e.y)) - p : p - viewPos(uv0 - vec2(0.0, e.y));',
    '      vec3 g = normalize(cross(dx, dy) + vec3(0.0, 0.0, 1e-9)); if (dot(g, uUp) > 0.96) N = g; } }',
    '  float rise = max(-dot(V, N), 0.002), slope = rise - max(-dot(V, uUp), 0.0);',
    // standing water: rings from the rain, a few centimetres across, gone (into the smear below) where they are finer than a pixel
    '  vec3 Nr = N; float rip = 0.0;',
    '  if (uPud > 0.5) { float px = w * 2.0 / (uProj.y * float(sz.y)) / max(rise, 0.05); rip = 1.0 - smoothstep(0.02, 0.09, px);',
    '    vec2 q = wp.xz * 11.0; float tt = uTime * 1.7; vec2 r2 = vec2(wxN(q + vec2(tt, 3.0)) - wxN(q.yx * 1.3 - vec2(tt, 9.0)), wxN(q.yx + vec2(5.0, tt)) - wxN(q * 1.3 - vec2(17.0, tt)));',
    '    Nr = normalize(N + (uView * vec4(r2.x, 0.0, r2.y, 0.0)).xyz * 0.012 * rip * (0.3 + 0.7 * uWaterQ.z) * uSig); }',
    '  vec3 R = reflect(V, Nr); if (dot(R, N) < 0.01) R = normalize(R + N * (0.012 - dot(R, N)));',
    // the march: growing steps, the crossing refined, and taken only if the surface there is really met (a ray passing
    // behind a car in front finds the car's depth metres nearer than itself, and goes on)
    // (where the steps fall differs from pixel to pixel, in a pattern fixed on the screen: stepped alike, neighbours
    // all found or all missed a wing or a lamp thinner than a step, in curved bands; the film's two blurs average the
    // pattern away. In a puddle, hardly blurred, the steps are finer instead)
    '  int n = uPud > 0.5 ? 34 : 18; float gr = uPud > 0.5 ? 1.21 : 1.47;',
    '  float t = (0.1 + 0.004 * w) * (uPud > 0.5 ? 1.0 : 1.0 + (gr - 1.0) * fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))))), t0 = 0.0, conf = 0.0, rr = dot(R, N); vec2 hit = vec2(0.5), last = uv0;',
    '  for (int i = 0; i < 34; i++) {',
    '    if (i >= n || w > 400.0) break;',
    '    vec3 q = p + R * t; if (q.z > -0.05) break;',
    '    vec2 uv = toUv(q); if (uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0) break;',
    '    last = uv; float sw = viewW(uv), df = -q.z - sw;',
    '    if (t * rr > 0.05 && df > 0.01 && df < 0.7 + 0.03 * sw + 1.5 * (t - t0) * (abs(R.z) + 0.1)) {',
    '      float a = t0, b = t;',
    '      for (int j = 0; j < 5; j++) { float m = 0.5 * (a + b); vec3 qm = p + R * m; if (-qm.z > viewW(toUv(qm))) b = m; else a = m; }',
    '      vec3 qh = p + R * b; vec2 hu = toUv(qh); float gap = abs(-qh.z - viewW(hu)), th = 0.25 + 0.012 * -qh.z;',
    '      float c = 1.0 - smoothstep(th, 3.0 * th, gap);',
    '      if (c > 0.0) { hit = hu; t = b; conf = c; break; }',
    '    }',
    '    t0 = t; t = t * gr + 0.1;',
    '  }',
    '  float sz1 = 1.0; vec4 fx = uFxOn > 0.5 ? texture2D(tFx, last) : vec4(0.0);',
    // (the film's surroundings a good deal sharper than the film: its blur passes below spread them like the hits on the
    // screen, and spread twice, the sky over a street's roofs lit the road wherever its walls had left the picture)
    '  float rgE = uPud > 0.5 ? 0.12 : 0.7 * uSky.x, sky = uPud > 0.5 ? 1.0 : uSky.y;',
    '  vec3 d = wBase(wp, (uInvView * vec4(normalize(mix(R, N, rgE * rgE)), 0.0)).xyz, rgE);',
    '  if (conf > 0.0) {',
    '    sz1 = t / (t + w); last = hit;',
    // (what the screen shows only refines the surroundings: its weight is gone before every edge, sooner the wider the
    // lobe there, and soonest at the top, where tall things leave the picture first)
    '    vec2 f0 = vec2(0.14, 0.05) + 0.12 * sz1, f1 = vec2(0.14, 0.26) + vec2(0.12, 0.2) * sz1, e = smoothstep(vec2(0.0), f0, hit) * smoothstep(vec2(0.0), f1, 1.0 - hit);',
    '    conf *= e.x * e.y * (1.0 - smoothstep(200.0, 420.0, t));',
    // (a lamp on the screen is only past white, where its real light is hundreds of times that: uLampL, its level there,
    // tells it, and the surroundings, which hold it as bright as it is, stand)
    // (the thing met, over the height this texel stands for; in a puddle over the small lobe of rippled water.
    // A tap on something well in front of the thing met, the car the camera follows, is left out)
    '    float sp = uPud > 0.5 ? max(1.0 / float(sz.y), 0.007 * uSig * (0.4 + 0.6 * uWaterQ.z) * uProj.y * sz1) : 1.5 / float(sz.y), dh = viewW(hit); vec3 L = vec3(0.0); float ws = 0.0;',
    '    for (int i = 0; i < 7; i++) { float o = float(i) - 3.0; if (uPud < 0.5 && abs(o) > 2.5) continue; vec2 u = clamp(hit + normalize(uAx) * sp * o, vec2(0.001), vec2(0.999)); float g = (1.0 - 0.09 * o * o) * step(0.8 * dh, viewW(u)); L += g * min(texture2D(tScene, u).rgb, vec3(32.0)); ws += g; }',
    '    if (ws > 0.0) { L /= ws; if (uLampL > 0.0) conf *= 1.0 - smoothstep(0.35, 0.7, L.g / uLampL); d = mix(d, L, conf); }',
    '  }',
    // (the spray, smoke and dust are a layer of their own, js/render3d.js fx.layer, not in the scene yet)
    '  if (fx.a > 0.0) { vec4 f = fx; float fa = clamp(f.a, 0.0, 1.0), fe = smoothstep(0.0, 0.06, last.x) * smoothstep(0.0, 0.06, 1.0 - last.x) * smoothstep(0.0, 0.1, 1.0 - last.y); d = d * (1.0 - fa * fe) + fe * max(f.rgb, vec3(0.0)); }',
    // (and through the haze between the road and the eye, as the road's own light comes, js/r3-shaders.js FOG_FRAG)
    '  { float fk = uFog.y * (wp.y - uInvView[3].y); d *= exp(-uFog.x * exp(-uFog.y * uInvView[3].y) * length(p) * (uFogNear.x + length(p)) / (uFogNear.y + length(p)) * (abs(fk) > 1e-4 ? (1.0 - exp(-fk)) / fk : 1.0)); }',
    '  d *= cov * sky * uK;',
    '  if (!(d.r + d.g + d.b < 1e4)) d = vec3(0.0);',
    '  gl_FragColor = uPud > 0.5 ? vec4(d * pud, pud) : vec4(d, wPack(slope, sz1));',
    '}'].join('\n'), Object.assign(depthU(), { uTunMap: F1.R3S.U.uTunMap, uTunBox: F1.R3S.U.uTunBox, tScene: { value: null }, tFx: { value: null }, uFxOn: { value: 0 }, tMask: { value: null }, tTrk: { value: null }, uMaskB: { value: new THREE.Vector4(0, 0, 1, 1) }, uInvView: { value: new THREE.Matrix4() },
    uView: { value: new THREE.Matrix4() }, uProjM: { value: new THREE.Matrix4() }, uK: { value: 1 }, uLampL: { value: 0 }, uWaterQ: { value: new THREE.Vector3() }, uPud: { value: 0 }, uTime: { value: 0 },
    tEnv: { value: null }, uEnvP: { value: new THREE.Vector3(1, 1, 8) }, uEnvI: { value: 1 }, uEven: { value: new THREE.Vector4() }, uOcG: { value: 0 }, uSky: { value: new THREE.Vector2(0.3, 1) }, uLive: { value: 0 }, tCube: { value: null }, uCubeC: { value: new THREE.Vector3() }, tHf: { value: null }, uHfB: { value: new THREE.Vector4() }, uHfC: { value: new THREE.Color() }, uFog: { value: new THREE.Vector2() }, uFogNear: F1.R3S.U.uFogNear, uAx: { value: new THREE.Vector2(0, 1) }, uSig: { value: 1 }, uUp: { value: new THREE.Vector3(0, 1, 0) } }));
  // The lobe. uAx: one unit of angle along the road's up on the screen, in uv. Five taps down the streak by three
  // across, then five by five that fill the gaps between those exactly, so a lamp comes out as one even streak and
  // not as rows of beads. Across, the lobe is narrower by the sine of the angle the road is seen at. Out of the
  // second pass the alpha is the slope along the ray alone, and a pixel that is not road carries its road
  // neighbours' light, for the full-size pixels beside a car's edge.
  const wetBlurMat = mk([
    'varying vec2 vUv;', DEPTH, WET_PARS, 'uniform sampler2D tIn; uniform float uSecond;',
    'void main(){',
    '  ivec2 sz = textureSize(tIn, 0), ip = ivec2(gl_FragCoord.xy); vec2 fs = vec2(sz);',
    '  float a0 = texelFetch(tIn, ip, 0).a, size = 0.0;',
    // (the lobe's size from the pixels round it too: a ray that just misses a lamp beside one that finds it would each blur its own way, and a streak came out in beads)
    '  if (a0 > 0.5) { vec2 z = vec2(wUnpack(a0).y, 1.0); if (uSecond < 0.5) for (int i = 0; i < 4; i++) { float a = texelFetch(tIn, clamp(ip + ivec2((i & 1) * 4 - 2, (i & 2) * 2 - 2), ivec2(0), sz - 1), 0).a; if (a > 0.5) z += vec2(wUnpack(a).y, 1.0); } size = z.x / z.y; }',
    '  else if (uSecond < 0.5) { gl_FragColor = vec4(0.0); return; }',
    '  vec3 V = normalize(vec3((vUv * 2.0 - 1.0) / uProj, -1.0)); float rise = clamp(-dot(V, uUp), 0.0, 1.0);',
    '  float sg = 0.042 * uSig * size; vec2 v = uAx * fs * sg * 0.95, h = vec2(uAx.y * uProj.x / uProj.y, -uAx.x * uProj.y / uProj.x) * fs * sg * (1.3 * rise + 0.05) * 1.1;',
    '  vec4 s = vec4(0.0); float ws = 0.0, sl = 0.0;',
    // (a very bright tap counts for a little less, so one texel of a lamp is no firefly)
    '  if (uSecond < 0.5) {',
    '    for (int j = -1; j <= 1; j++) for (int i = -2; i <= 2; i++) { float o = float(i), k = float(j); vec4 c = texelFetch(tIn, clamp(ip + ivec2(floor(v * o + h * k + 0.5)), ivec2(0), sz - 1), 0); if (c.a < 0.5) continue; float g = exp(-0.45 * o * o - 0.5 * k * k) / (1.0 + 0.12 * max(0.0, max(c.r, max(c.g, c.b)))); s.rgb += c.rgb * g; sl += wUnpack(c.a).x * g; ws += g; }',
    '    gl_FragColor = ws > 0.0 ? vec4(s.rgb / ws, wPack(sl / ws, size)) : vec4(0.0);',
    '  } else {',
    '    h /= 5.0; h *= max(1.0, 1.0 / max(length(h), 1e-4)); v /= 5.0;',
    // (not road: the nearest road's light, two texels round, for the full-size pixels beside an edge)
    // (and nothing at all in the sky and the verges, where the four corners of that find none)
    '    if (a0 < 0.5) { float n = 0.0; for (int i = 0; i < 4; i++) n += texelFetch(tIn, clamp(ip + ivec2((i & 1) * 4 - 2, (i & 2) * 2 - 2), ivec2(0), sz - 1), 0).a; if (n < 0.5) { gl_FragColor = vec4(0.0); return; } v = vec2(0.0, 1.0); h = vec2(1.0, 0.0); }',
    '    for (int j = -2; j <= 2; j++) for (int i = -2; i <= 2; i++) { float o = float(j); vec4 c = texelFetch(tIn, clamp(ip + ivec2(floor(v * float(i) + h * o + 0.5)), ivec2(0), sz - 1), 0); if (c.a < 0.5) continue; float g = exp(-0.06 * (o * o + float(i * i))) / (1.0 + 0.12 * max(0.0, max(c.r, max(c.g, c.b)))); s.rgb += c.rgb * g; sl += wUnpack(c.a).x * g; ws += g; }',
    '    gl_FragColor = ws > 0.0 ? vec4(s.rgb / ws, sl / ws) : vec4(0.0);',
    '  }',
    '}'].join('\n'), Object.assign(depthU(), { tIn: { value: null }, uSecond: { value: 0 }, uAx: { value: new THREE.Vector2(0, 1) }, uSig: { value: 1 }, uUp: { value: new THREE.Vector3(0, 1, 0) } }));
  const wetMixMat = mk([
    'varying vec2 vUv;', DEPTH, WET_PARS,
    'float wxH(vec2 p){ vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }',
    'float wxN(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(wxH(i), wxH(i + vec2(1.0, 0.0)), f.x), mix(wxH(i + vec2(0.0, 1.0)), wxH(i + vec2(1.0, 1.0)), f.x), f.y); }',
    F1.R3S.WX_FIELD, 'uniform sampler2D tMask; uniform sampler2D tTrk; uniform vec4 uMaskB; uniform mat4 uInvView; uniform vec3 uWaterQ;',
    'uniform sampler2D tScene; uniform sampler2D tFilm; uniform sampler2D tPud; uniform int uDbg;',
    'void main(){',
    '  vec4 c = texture2D(tScene, vUv); float tag = smoothstep(1.0, 2.2, c.a);',
    '  c.a = c.a > 1.0 ? clamp(c.a - 4.0, 0.0, 1.0) : c.a;',
    '  if (tag > 0.0) {',
    // (four taps, each a blend of four texels and half a texel to one side: they join the last gaps between the lobe's
    // taps and take out the trace's own pattern, two texels wide, which stood as a fine comb in a lit city's streaks)
    '    vec2 fe = 0.5 / vec2(textureSize(tFilm, 0)); vec4 f = 0.25 * (texture2D(tFilm, vUv + fe * vec2(1.0, 3.0)) + texture2D(tFilm, vUv + fe * vec2(-1.0, 1.0)) + texture2D(tFilm, vUv + fe * vec2(1.0, -1.0)) + texture2D(tFilm, vUv + fe * vec2(-1.0, -3.0))), q = vec4(0.0); vec2 e = 1.0 / vec2(textureSize(tPud, 0));',
    '    q = 0.25 * (texture2D(tPud, vUv + e * vec2(0.4, 1.1)) + texture2D(tPud, vUv + e * vec2(1.1, -0.4)) + texture2D(tPud, vUv - e * vec2(0.4, 1.1)) + texture2D(tPud, vUv - e * vec2(1.1, -0.4)));',
    '    vec3 V = normalize(vec3((vUv * 2.0 - 1.0) / uProj, -1.0)); float nv = clamp(-dot(V, uUp) + f.a, 0.0, 1.0);',
    // (the road's own material leaves its sky out where the film lies while this pass draws it, uWetPost)
    // How deep the film is just here (the road's own field, js/r3-shaders.js WX_FIELD): a deep ribbon lies smooth over the
    // stone and shines, a thin one leaves it standing out, rough and dull. Done here, at full size and after the lobe's
    // blur: in the trace the blur smeared it away and the road ahead of the car was one even sheet. Far off, where a
    // pixel spans the ribbons, their mean.
    '    float pw = viewW(vUv); vec3 wp = (uInvView * vec4(viewPos(vUv), 1.0)).xyz; vec2 mu = (wp.xz - uMaskB.xy) / uMaskB.zw, tk = texture2D(tTrk, mu).rg;',
    '    float fd = abs(tk.x) < 40.0 && pw < 260.0 ? mix(wxField(wp.xz, tk.x, tk.y), 1.0, smoothstep(90.0, 260.0, pw)) : 1.0;',
    '    float dp = smoothstep(0.15, 2.0, uWaterQ.x * (1.0 - texture2D(tMask, mu).g * (1.0 - uWaterQ.y)) * fd * r3Dry(wp.xz));',
    // (every place is wet through in the rain, so the thin film's roughness is damp stone's in the road's own material. At the 0.58
    // and the 0.6 of its light it had, it sent back a tenth of what the deep one does at a flat angle, and lay as black tongues
    // on the road ahead, like oil; on real wet roads the darkest tenth has 0.64 to 0.86 of the middle's light)
    '    vec3 d = f.rgb * (1.0 - q.a) * wFr(mix(0.40, 0.28, dp), nv) + q.rgb * wFr(0.12, nv);',
    '    if (uDbg == 1) c.rgb = d; else if (uDbg == 3) c.rgb = vec3(tag, q.a, 0.0); else c.rgb += d * tag;',
    '  } else if (uDbg > 0) c.rgb = vec3(0.0);',
    '  gl_FragColor = c;',
    '}'].join('\n'),
    Object.assign(depthU(), { uTunMap: F1.R3S.U.uTunMap, uTunBox: F1.R3S.U.uTunBox, tMask: { value: null }, tTrk: { value: null }, uMaskB: { value: new THREE.Vector4(0, 0, 1, 1) }, uInvView: { value: new THREE.Matrix4() }, uWaterQ: { value: new THREE.Vector3() }, tScene: { value: null }, tFilm: { value: null }, tPud: { value: null }, uDbg: { value: 0 }, uProj: { value: new THREE.Vector2(1, 1) }, uAx: { value: new THREE.Vector2(0, 1) }, uSig: { value: 1 }, uUp: { value: new THREE.Vector3(0, 1, 0) } }));
  // the passes in order; returns the picture with the reflections in it, or null when they could not be drawn
  const _wUp = new THREE.Vector3(), _wAx = new THREE.Vector2();
  const wetReady = scene => { const e = scene.environment; return WET.k > 0.03 && WET.mask && e && e.image && e.image.height && !wetTraceMat.userData.broken && !wetBlurMat.userData.broken && !wetMixMat.userData.broken; };
  function wetPass(src, scene, camera, setDepth, proj, fxOn, w, h) {
    // (the cube round the car when there is one: scene light as it stands; else the sky's probe, at its level)
    const B = WET.base || {}, live = B.lp && B.lp.ready && B.lp.out ? B.lp : null, env = live ? live.out.texture : scene.environment, img = live ? { height: live.out.height } : env.image;
    if (!RT.wet) { RT.wetA = target(w >> 1, h >> 2); RT.wetB = target(w >> 1, h >> 2); RT.wetP = target(w >> 1, h >> 1); RT.wet = target(w, h); }
    const sc = F1.TyreTune && F1.TyreTune.sc, blur = sc && sc.wetBlur != null ? sc.wetBlur : 2.6, str = sc && sc.wetRefl != null ? sc.wetRefl : 1.1, W3 = F1.R3S.U.uWetDark.value;
    const ve = camera.matrixWorldInverse.elements, up = _wUp.set(ve[4], ve[5], ve[6]), l = Math.hypot(up.x, up.y) || 1, ax = _wAx.set(up.x / l * proj.x * 0.5, up.y / l * proj.y * 0.5);
    for (const m of [wetTraceMat, wetBlurMat, wetMixMat]) { m.uniforms.uUp.value.copy(up); m.uniforms.uAx.value.copy(ax); m.uniforms.uSig.value = blur; m.uniforms.uProj.value.copy(proj); }
    const u = wetTraceMat.uniforms, mip = Math.log2(img.height) - 2;
    setDepth(wetTraceMat); setDepth(wetBlurMat); setDepth(wetMixMat);
    u.tScene.value = src; u.tFx.value = fxOn ? RT.fx.texture : black; u.uFxOn.value = fxOn; u.tMask.value = WET.mask.tex; u.tTrk.value = WET.mask.trk; u.uMaskB.value.copy(WET.mask.b); u.uWaterQ.value.set(WET.mm, WET.line, WET.rain); u.uK.value = str / 1.1; u.uTime.value = performance.now() / 1000 % 600;
    u.uInvView.value.copy(camera.matrixWorld); u.uView.value.copy(camera.matrixWorldInverse); u.uProjM.value.copy(camera.projectionMatrix);
    u.tEnv.value = env; u.uEnvP.value.set(1 / (3 * Math.max(Math.pow(2, mip), 112)), 1 / img.height, mip); u.uEnvI.value = B.env || 1; u.uLive.value = live ? 1 : 0; u.tCube.value = live ? live.rt.texture : null; if (live) u.uCubeC.value.copy(live.cam.position);
    { const hf = !live && B.hf; u.tHf.value = hf ? hf.tex : black; if (hf) { u.uHfB.value.copy(hf.b); u.uHfC.value.copy(hf.c); } else u.uHfB.value.z = 0; }
    u.uOcG.value = F1.R3S.U.uSkyGrey.value;
    { const q = F1.R3S.U.uSkyEven.value, a = F1.R3S.U.uSkyK.value; u.uEven.value.set(q.x * a, q.y * a, q.z * a, q.w); } u.uSky.value.set(W3.y, W3.z * F1.R3S.WET_SKY);
    { u.uFog.value.set(F1.R3S.U.uFogDensity.value, F1.R3S.U.uFogFalloff.value); }
    u.uLampL.value = live ? B.lamp || 0 : 0; u.uPud.value = 0; pass(wetTraceMat, RT.wetA);
    if (WET.mm > 0.36) { u.uPud.value = 1; pass(wetTraceMat, RT.wetP); } // (under that no hollow holds standing water)
    const b = wetBlurMat.uniforms;
    b.tIn.value = RT.wetA.texture; b.uSecond.value = 0; pass(wetBlurMat, RT.wetB);
    b.tIn.value = RT.wetB.texture; b.uSecond.value = 1; pass(wetBlurMat, RT.wetA);
    const x = wetMixMat.uniforms; x.tMask.value = WET.mask.tex; x.tTrk.value = WET.mask.trk; x.uMaskB.value.copy(WET.mask.b); x.uInvView.value.copy(camera.matrixWorld); x.uWaterQ.value.copy(u.uWaterQ.value);
    x.tScene.value = src; x.tFilm.value = RT.wetA.texture; x.tPud.value = WET.mm > 0.36 ? RT.wetP.texture : null; x.uDbg.value = G.__ssrDbg || 0;
    pass(wetMixMat, RT.wet);
    return wetTraceMat.userData.broken || wetBlurMat.userData.broken || wetMixMat.userData.broken ? null : RT.wet.texture;
  }
  const WET = { k: 0, mask: null, mm: 0, line: 1, rain: 0, base: null };

  // ---------- bloom ----------
  const preMat = mk([
    'varying vec2 vUv; uniform sampler2D tSrc; uniform vec2 uTexel; uniform float uThresh;',
    // (a texel that is not a number, or below zero, would bloom into a coloured blob: dropped; and
    // none counts for more than 16, so one sunlit white wall cannot spread into a blob over the frame)
    'vec3 tap(vec2 o){ vec3 c = texture2D(tSrc, vUv + o * uTexel).rgb; if (!(c.r == c.r && c.g == c.g && c.b == c.b)) c = vec3(0.0); return clamp(c, 0.0, 16.0); }',
    'void main(){',
    // 4-tap Karis-weighted average suppresses fireflies from specular sparkles
    '  vec3 a = tap(vec2(-1, -1)), b = tap(vec2(1, -1)), c = tap(vec2(-1, 1)), d = tap(vec2(1, 1));',
    '  float wa = 1.0 / (1.0 + max(a.r, max(a.g, a.b))), wb = 1.0 / (1.0 + max(b.r, max(b.g, b.b)));',
    '  float wc = 1.0 / (1.0 + max(c.r, max(c.g, c.b))), wd = 1.0 / (1.0 + max(d.r, max(d.g, d.b)));',
    '  vec3 col = (a * wa + b * wb + c * wc + d * wd) / (wa + wb + wc + wd);',
    '  float br = max(col.r, max(col.g, col.b)), knee = uThresh * 0.5;',
    '  float soft = clamp(br - uThresh + knee, 0.0, 2.0 * knee); soft = soft * soft / (4.0 * knee + 1e-5);',
    '  gl_FragColor = vec4(col * max(soft, br - uThresh) / max(br, 1e-5), 1.0);',
    '}'].join('\n'), { tSrc: { value: null }, uTexel: { value: new THREE.Vector2() }, uThresh: { value: 1.5 } });
  const downMat = mk([
    'varying vec2 vUv; uniform sampler2D tSrc; uniform vec2 uTexel;',
    'vec3 s(vec2 o){ return texture2D(tSrc, vUv + o * uTexel).rgb; }',
    'void main(){',
    // 13-tap downsample (box of boxes) keeps the bloom stable as the camera moves
    '  vec3 c = s(vec2(0)) * 0.125;',
    '  c += (s(vec2(-1, -1)) + s(vec2(1, -1)) + s(vec2(-1, 1)) + s(vec2(1, 1))) * 0.125;',
    '  c += (s(vec2(-2, -2)) + s(vec2(2, -2)) + s(vec2(-2, 2)) + s(vec2(2, 2))) * 0.03125;',
    '  c += (s(vec2(0, -2)) + s(vec2(0, 2)) + s(vec2(-2, 0)) + s(vec2(2, 0))) * 0.0625;',
    '  gl_FragColor = vec4(c, 1.0);',
    '}'].join('\n'), { tSrc: { value: null }, uTexel: { value: new THREE.Vector2() } });
  const upMat = mk([
    'varying vec2 vUv; uniform sampler2D tSrc; uniform vec2 uTexel;',
    'vec3 s(vec2 o){ return texture2D(tSrc, vUv + o * uTexel).rgb; }',
    'void main(){',
    '  vec3 c = s(vec2(0)) * 4.0 + (s(vec2(-1, 0)) + s(vec2(1, 0)) + s(vec2(0, -1)) + s(vec2(0, 1))) * 2.0;',
    '  c += s(vec2(-1, -1)) + s(vec2(1, -1)) + s(vec2(-1, 1)) + s(vec2(1, 1));',
    '  gl_FragColor = vec4(c / 16.0, 1.0);',
    '}'].join('\n'), { tSrc: { value: null }, uTexel: { value: new THREE.Vector2() } }, { blending: THREE.AdditiveBlending, transparent: true });

  // ---------- the camera: halation ----------
  // Read from the bloom's first three levels before the upsample adds the wider ones in: B0 the
  // highlights at half size, B1 and B2 the same blurred by a few and by a dozen pixels.
  // Halation: light through the film's emulsion bounces off its base and comes back into the red
  // layer, so the brightest things get a soft red-orange rim OUTSIDE them, their own core left
  // white: the wide blur less the sharp highlight, a ring. Quarter size.
  const halCopyMat = mk([
    'varying vec2 vUv; uniform sampler2D tB0; uniform sampler2D tB1; uniform sampler2D tB2;',
    'void main(){',
    '  vec3 h = 0.6 * texture2D(tB1, vUv).rgb + 0.4 * texture2D(tB2, vUv).rgb;',
    '  gl_FragColor = vec4(max(h - 0.85 * texture2D(tB0, vUv).rgb, 0.0), 1.0);',
    '}'].join('\n'), { tB0: { value: null }, tB1: { value: null }, tB2: { value: null } });
  // How much of the sun's disc is open sky, and how bright it is there (clouds dim it): 32 taps of
  // the depth and the scene round the sun's place, into one pixel the composite reads (no readback).
  const sunVisMat = mk([
    'varying vec2 vUv;', DEPTH, 'uniform sampler2D tScene; uniform vec2 uSun; uniform float uFar; uniform float uAsp; uniform sampler2D tSun; uniform float uOwnCar;',
    'void main(){',
    '  float sky = 0.0, L = 0.0, lit = 0.0;',
    '  for (int i = 0; i < 32; i++) {',
    '    float t = (float(i) + 0.5) / 32.0, a = float(i) * 2.3999632;',
    '    vec2 uv = uSun + vec2(cos(a), sin(a)) * sqrt(t) * 0.01 / vec2(uAsp, 1.0);',
    '    if (uv.x < 0.0 || uv.y < 0.0 || uv.x > 1.0 || uv.y > 1.0) continue;',
    '    float s = step(uFar * 0.8, viewW(uv));',
    '    sky += s; L += s * min(dot(texture2D(tScene, uv).rgb, vec3(0.2126, 0.7152, 0.0722)), 64.0);',
    '  }',
    // (b: an onboard camera's cover is lit when the car round it is, the halo and the cockpit's rim, which stand still in its
    // picture. With the sun outside the picture that also says how much of the sun there is, against a common sky)
    '  if (uOwnCar > 0.5) {',
    '    for (int i = 0; i < 12; i++) {',
    '      vec2 onCar = vec2(0.3 + 0.4 * float(i) / 11.0, 0.18 + 0.12 * float(i % 3));',
    '      lit += clamp(texture2D(tSun, onCar).a, 0.0, 1.0);',
    '    }',
    '    lit = smoothstep(0.05, 0.3, lit / 12.0);',
    '    if (max(abs(uSun.x - 0.5), abs(uSun.y - 0.5)) > 0.5) { sky = 32.0 * lit; L = sky; }',
    '  }',
    '  gl_FragColor = vec4(sky / 32.0, L / max(sky, 1.0), lit, 1.0);',
    '}'].join('\n'), Object.assign(depthU(), { tScene: { value: null }, uSun: { value: new THREE.Vector2() }, uFar: { value: 14000 }, uAsp: { value: 1 }, tSun: { value: null }, uOwnCar: { value: 0 } }));

  // ---------- sun shafts ----------
  const shaftMaskMat = mk([
    'varying vec2 vUv;', DEPTH, 'uniform sampler2D tScene; uniform vec2 uSun; uniform float uFar; uniform float uAspect;',
    'void main(){',
    '  float sky = step(uFar * 0.8, viewW(vUv));',
    '  vec2 d = (vUv - uSun) * vec2(uAspect, 1.0);',
    '  float near = 1.0 - smoothstep(0.0, 0.55, length(d));',
    '  vec3 c = min(texture2D(tScene, vUv).rgb, vec3(8.0));',
    '  gl_FragColor = vec4(c * sky * near, 1.0);',
    '}'].join('\n'), Object.assign(depthU(), { tScene: { value: null }, uSun: { value: new THREE.Vector2() }, uFar: { value: 14000 }, uAspect: { value: 1 } }));
  const shaftBlurMat = mk([
    'varying vec2 vUv; uniform sampler2D tSrc; uniform vec2 uSun; uniform float uStep;',
    'float ign(vec2 p){ return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715)))); }',
    'void main(){',
    '  vec2 dl = (uSun - vUv) * uStep / 24.0;',
    '  vec2 uv = vUv + dl * ign(gl_FragCoord.xy);',
    '  vec3 c = vec3(0.0); float decay = 1.0, wsum = 0.0;',
    '  for (int i = 0; i < 24; i++) { c += texture2D(tSrc, uv).rgb * decay; wsum += decay; uv += dl; decay *= 0.965; }',
    '  gl_FragColor = vec4(c / wsum, 1.0);',
    '}'].join('\n'), { tSrc: { value: null }, uSun: { value: new THREE.Vector2() }, uStep: { value: 1 } });

  // ---------- motion blur ----------
  // (every read by textureLod: the pass's textures have one level, and an ordinary read needs the
  // neighbouring pixels' coordinates, so Direct3D's compiler flattened the wheels' loops and ran all
  // eight wheels' sixteen reads on every pixel of the screen, two milliseconds of it)
  const motionMat = mk([
    '#undef texture2D', '#define texture2D(s, u) textureLod(s, u, 0.0)',
    'varying vec2 vUv;', DEPTH, 'uniform sampler2D tScene; uniform sampler2D tVel; uniform mat4 uInvView; uniform mat4 uPrevVP; uniform float uScale; uniform float uCamK; uniform float uMaxLen; uniform vec2 uRes;',
    // the followed car's box (its own frame: x forward, y up, z across), which the camera moves with
    // (uFocInv: from the camera's frame straight to the car's, so no coordinate is a circuit's size)
    'uniform mat4 uFocInv; uniform vec3 uFocMin; uniform vec3 uFocMax; uniform float uFocOn;',
    'bool inFocus(vec3 q) { if (uFocOn < 0.5) return false; vec3 lp = (uFocInv * vec4(q, 1.0)).xyz; return all(greaterThan(lp, uFocMin)) && all(lessThan(lp, uFocMax)); }',
    // spinning wheels: centre (world) and radius, axle (world, unit) and the angle turned while
    // the shutter is open, for the wheels of the nearest cars
    'uniform vec4 uWh[8]; uniform vec4 uWa[8]; uniform int uWn; uniform mat4 uVP; uniform vec2 uPace;',
    'float ign(vec2 p){ return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715)))); }',
    'void main(){',
    '  vec3 p = viewPos(vUv);',
    '  vec4 wp = uInvView * vec4(p, 1.0);',
    // a pixel on a spinning wheel is blurred along its own circle round the axle: the point is
    // turned about the axle in eight steps over the shutter's angle and each step is looked up
    // where it falls on the screen (an arc, not a straight smear)
    '  for (int i = 0; i < 8; i++) {',
    '    if (i >= uWn) break;',
    '    vec3 d = wp.xyz - uWh[i].xyz, ax = uWa[i].xyz; float al = dot(d, ax); vec3 rd = d - ax * al;',
    // (the sidewall and the rim only, inside the tread's radius: the tread is plain rubber, and
    // the light on it stays where it is while the wheel turns, so turning the lit picture of it
    // smeared its shading into one flat grey block with a stepped edge)
    '    if (abs(al) < 0.26 && dot(rd, rd) < uWh[i].w * uWh[i].w * 0.81) {',
    '      float ang = uWa[i].w, j0 = ign(gl_FragCoord.xy) - 0.5; vec3 c = vec3(0.0), cr = cross(ax, rd), base = uWh[i].xyz + ax * al;',
    // (a step that turns the point round to the hidden side lands on whatever is in front there:
    // only the steps where the depth there is the wheel's own are used, so no road shows through)
    '      float nn = 0.0;',
    '      for (int k = 0; k < 8; k++) { float a = ((float(k) + j0) / 7.0 - 0.5) * ang; vec4 cp = uVP * vec4(base + rd * cos(a) + cr * sin(a), 1.0); vec2 u2 = cp.xy / cp.w * 0.5 + 0.5;',
    '        if (u2.x > 0.0 && u2.x < 1.0 && u2.y > 0.0 && u2.y < 1.0 && abs(viewW(u2) - cp.w) < 0.05 + 0.01 * cp.w) { c += texture2D(tScene, u2).rgb; nn += 1.0; } }',
    '      gl_FragColor = vec4(nn > 0.0 ? c / nn : texture2D(tScene, vUv).rgb, 0.0); return;',
    '    }',
    '  }',
    '  vec4 pc = uPrevVP * wp;',
    '  vec2 prev = pc.xy / pc.w * 0.5 + 0.5;',
    '  vec2 vel = (vUv - prev) * uScale * uCamK;',
    // a car drawn at this pixel (same depth): its own velocity instead. Only the cars' hulls (alpha 1): the
    // patch of road under each car (alpha 0.6, for the wet road) took the car's motion too, so the road
    // round the car you follow, the part of the picture that streams past fastest, was left sharp
    '  vec4 mv = texture2D(tVel, vUv);',
    '  if (mv.a > 0.8 && abs(mv.b + p.z) < 0.3 + 0.02 * mv.b) vel = mv.xy * uScale;',
    // the car you follow moves with the camera: everything inside its box stays sharp (it was every pixel
    // nearer than 9.5 m in the chase cameras and 3.5 m on board, which took the near road with it)
    '  if (inFocus(p)) vel = vec2(0.0);',
    // (alpha: how far the picture moves here in a fiftieth of a second, in picture heights, for the onboard camera's
    // link, js/r3-onboardcam.js)
    '  float pace = length(vel * uPace);',
    '  float l = length(vel); if (l > uMaxLen) { vel *= uMaxLen / l; l = uMaxLen; }',
    '  if (l * max(uRes.x, uRes.y) < 0.5) { gl_FragColor = vec4(texture2D(tScene, vUv).rgb, pace); return; }',
    // the taps along the streak, about one per 3 pixels of it (8 to 24); a tap that lands on the car you
    // follow (anything in its box, by the picture's own depth) or on another car nearer than this pixel is
    // left out, so no car is smeared into the road round it. (The velocity hull alone is the car's coarsest
    // model: the edges of the mirrors, the wings and the tyres drawn outside its outline left a pale halo)
    '  float n = clamp(floor(l * max(uRes.x, uRes.y) / 3.0), 8.0, 24.0), w0 = -p.z, wt = 0.0;',
    '  vec3 c = vec3(0.0); float j = ign(gl_FragCoord.xy) - 0.5;',
    '  for (int i = 0; i < 24; i++) { if (float(i) >= n) break; float t = (float(i) + 0.5 + j) / n - 0.5; vec2 u2 = vUv - vel * t;',
    '    vec3 q = viewPos(u2); float k = inFocus(q) || mv.a < 0.8 && texture2D(tVel, u2).a > 0.8 && -q.z < w0 - 0.3 - 0.05 * w0 ? 0.0 : 1.0; c += texture2D(tScene, u2).rgb * k; wt += k; }',
    '  gl_FragColor = vec4(wt > 0.0 ? c / wt : texture2D(tScene, vUv).rgb, pace);',
    '}'].join('\n'), Object.assign(depthU(), { tScene: { value: null }, tVel: { value: null }, uInvView: { value: new THREE.Matrix4() }, uPrevVP: { value: new THREE.Matrix4() }, uScale: { value: 0.5 }, uCamK: { value: 1 }, uMaxLen: { value: 0.06 }, uRes: { value: new THREE.Vector2(1, 1) }, uPace: { value: new THREE.Vector2() },
    uFocInv: { value: new THREE.Matrix4() }, uFocMin: { value: new THREE.Vector3() }, uFocMax: { value: new THREE.Vector3() }, uFocOn: { value: 0 },
    uWh: { value: [0, 1, 2, 3, 4, 5, 6, 7].map(() => new THREE.Vector4()) }, uWa: { value: [0, 1, 2, 3, 4, 5, 6, 7].map(() => new THREE.Vector4()) }, uWn: { value: 0 }, uVP: { value: new THREE.Matrix4() } }));

  // velocity pass: moving objects only (their own small scene of merged hulls), screen motion since the last frame from
  // each mesh's previous world matrix; b holds the view depth for the occlusion test
  const velMat = new THREE.ShaderMaterial({
    uniforms: { uPrevMVP: { value: new THREE.Matrix4() }, uA: { value: 1 } },
    vertexShader: [
      'uniform mat4 uPrevMVP; varying vec4 vCur; varying vec4 vPrev; varying float vZ;',
      'void main(){ vec4 mv = modelViewMatrix * vec4(position, 1.0); vCur = projectionMatrix * mv; vPrev = uPrevMVP * vec4(position, 1.0); vZ = -mv.z; gl_Position = vCur; }'].join('\n'),
    fragmentShader: [
      // (alpha: 1 on a car, 0.6 on the patch of road under it, which the wet-road pass must not skip)
      'varying vec4 vCur; varying vec4 vPrev; varying float vZ; uniform float uA;',
      'void main(){ vec2 a = vCur.xy / vCur.w * 0.5 + 0.5, b = vPrev.xy / vPrev.w * 0.5 + 0.5; gl_FragColor = vec4(a - b, vZ, uA); }'].join('\n'),
    side: THREE.DoubleSide,
  });
  const CC = new THREE.Color();
  velMat.onBeforeRender = (r, sc, cam, geo, obj) => {
    const pw = obj.userData.prevMW || obj.matrixWorld;
    velMat.uniforms.uPrevMVP.value.multiplyMatrices(prevVP, pw);
    velMat.uniforms.uA.value = obj.userData.velGround ? 0.6 : 1;
    velMat.uniformsNeedUpdate = true;
  };
  // the velocity pass's program, built on the loading screen (render3d's warm-up): the pass draws
  // its own small scene with velMat over it, which the scene's warm-up never sees, so it was built on
  // the race's first moving frame, a stall of 120 to 250 ms just after the start
  let velWarm = null;
  function warmVel(camera) {
    if (!R) return;
    if (!velWarm) { velWarm = new THREE.Scene(); velWarm.add(new THREE.Mesh(new THREE.PlaneGeometry(1, 1), velMat)); }
    try { R.compile(velWarm, camera); } catch (e) { /* best effort */ }
  }
  function velocityPass(vel, camera) {
    vel.sync();
    const scene = vel.scene;
    scene.overrideMaterial = velMat; scene.updateMatrixWorld();
    const cc = R.getClearColor(CC), ca = R.getClearAlpha();
    // three.js redraws the shadow map on every render call: not for this pass
    const au = R.shadowMap.autoUpdate; R.shadowMap.autoUpdate = false;
    R.setRenderTarget(RT.vel); R.setClearColor(0x000000, 0); R.clear(true, true, false);
    R.render(scene, camera);
    R.setClearColor(cc, ca); R.shadowMap.autoUpdate = au;
    scene.overrideMaterial = null;
  }
  // remember this frame's matrices for the next velocity pass
  function storeMovers(meshes) {
    for (const m of meshes) (m.userData.prevMW || (m.userData.prevMW = new THREE.Matrix4())).copy(m.matrixWorld);
  }

  // ---------- composite ----------
  // ---------- auto exposure ----------
  // One pass into a 1x1 target, ping-ponged: it takes a grid of samples of the scene (before
  // exposure), the log-average of their brightness, weighted toward the middle of the picture and
  // with very bright spots (sun, sky) held to 8 so they do not steer it, works out the multiplier
  // that would bring that average to aeKey, limits it to [aeMin, aeMax] and moves the stored value
  // toward it (rate: blend per frame, from the frame's time). The composite reads the stored value.
  // No readback: it stays on the GPU. (Q.autoExp is the strength, 0 off.)
  // (aeSky: the weight of the top of the picture, where the sky mostly is. A broadcast camera's
  // operator sets the iris for the track and the cars and lets the sky go pale; metered with the
  // sky at full weight, a midday frame half sky came out with the tarmac and grass too dark.)
  // (aeSun: the sun in the frame. Its glare and flare are added after this measure, so the meter never
  // saw them and opened up on a dark cockpit with the sun over the halo, drowning the frame in glare; a
  // real camera's meter takes that light in and closes down. With the sun in view the ceiling comes
  // down toward the circuit's own exposure, by how much of the sun shows.)
  let skyHoldK = 1, warmK = 1, aeNightK = 1, aeNightMax = 1, aeNightW = 0, aeNightMin = 1; // (night: the floodlit circuit's brightness the exposure aims for, as a share of the day's; js/render3d.js)
  const aeMat = mk([
    'varying vec2 vUv; uniform sampler2D tScene; uniform sampler2D tPrev; uniform float uKey; uniform float uMin; uniform float uMax; uniform float uRate; uniform float uBase; uniform float uCenter; uniform float uSkyW; uniform sampler2D tSunV; uniform float uSunAE; uniform float uNear; uniform float uSkyKey; uniform sampler2D tMark; uniform float uWetDry; uniform vec2 uServo;', DEPTH,
    'void main() {',
    '  float sum = 0.0, wsum = 0.0, sumF = 0.0, wsumF = 0.0, sumS = 0.0, sqS = 0.0, nS = 0.0;',
    // (the floor under the darkest samples, and the cap on the brightest, are levels in the picture, so they go down as
    // the camera opens up: fixed in the scene's light, the floor alone stood at 0.37 of white at dusk, over the 0.2 the
    // meter aims for, and the meter sat on its lower limit whatever it saw)
    '  float eps = 0.002 / max(1.0, uBase);',
    '  for (int j = 0; j < 9; j++) for (int i = 0; i < 16; i++) {',
    '    vec2 uv = (vec2(float(i), float(j)) + 0.5) / vec2(16.0, 9.0);',
    '    vec2 d = (uv - 0.5) * vec2(1.0, 0.7);',
    '    float w = mix(1.0, exp(-dot(d, d) * 9.0), uCenter) * mix(1.0, uSkyW, smoothstep(0.5, 0.8, uv.y));',
    '    vec3 c = texture2D(tScene, uv).rgb;',
    '    if (uWetDry > 1.0) { vec4 mk = texture2D(tMark, uv); if (mk.a >= 2.0) c = mk.rgb * uWetDry; }',
    '    float l = min(dot(c, vec3(0.2126, 0.7152, 0.0722)), 8.0 / max(1.0, uBase));',
    '    sum += w * log2(l + eps); wsum += w;',
    '    if (uNear > 0.0 || uSkyKey > 0.0) { float dz = texture2D(tDepth, uv).x, vw = viewW(uv);',
    '      if (uNear > 0.0 && vw > uNear) { sumF += w * log2(l + eps); wsumF += w; }',
    '      if (uLogFar < 0.0 ? dz < 1e-7 : dz > 0.9999999) { float ls = log2(l + eps); sumS += ls; sqS += ls * ls; nS += 1.0; } }',
    '  }',
    // (uWetDry: the wet road, marked in the scene's alpha, is metered as it would be dry: its stone as drawn before the
    // wet pass (tMark, the scene without the film's reflection) over the share the water takes. The water takes the
    // stone's own light down by half, not the light falling on it, and a meter that opened up for it lifted the sky
    // and the haze with it into a milky sheet and gave the road its grey back, judges round 5)
    // (uNear: on the car's own cameras the meter leaves out what is within uNear metres, the car
    // itself, the halo, the wheel and the hands, and measures the circuit; a frame that is nearly all
    // car falls back to every sample)
    '  if (uNear > 0.0 && wsumF > 0.02 * wsum) { sum = sumF; wsum = wsumF; }',
    '  float avg = exp2(sum / wsum) * uBase;',
    '  float sv = uSunAE > 0.0 ? texture2D(tSunV, vec2(0.5)).r * uSunAE : 0.0;',
    '  float k = clamp(uKey / max(avg, 1e-4), uMin, max(uMin, mix(uMax, 1.0, sv)));',
    // (uSkyKey, the car's own cameras: a small window between halo, mirrors and tree crowns metered
    // to the circuit's mid grey came out half again brighter than the T-cam at the same spot and the
    // sky burnt to white, 15-40% of the top of the frame; F1 25's cockpit keeps its sky blue, under
    // 1% clipped. So the exposure there is held to what keeps the bright end of the sky (the log
    // mean plus one spread: a clear sky's pale horizon; an overcast sky, even, is barely held back)
    // at uSkyKey)
    '  if (uSkyKey > 0.0 && nS >= 3.0) { float mS = sumS / nS, sdS = sqrt(max(sqS / nS - mS * mS, 0.0));',
    '    k = max(uMin, min(k, uSkyKey / max(exp2(mS + sdS) * uBase, 1e-4))); }',
    '  vec4 was = texture2D(tPrev, vec2(0.5)); float prev = log2(max(was.r, 0.05)), next = mix(prev, log2(k), uRate), speed = 0.0;',
    // (uServo: an onboard camera's iris, js/r3-onboardcam.js: seconds, and how stiff. It has weight: it starts late and
    // runs a little past its mark. Its speed, in stops a second, is kept in the alpha, 1 for none)
    '  if (uServo.x > 0.0 && uRate < 1.0) {',
    '    speed = was.a - 1.0; speed += uServo.x * uServo.y * (uServo.y * (log2(k) - prev) - 1.7 * speed);',
    '    next = prev + speed * uServo.x;',
    '  }',
    '  gl_FragColor = vec4(exp2(next), avg, k, 1.0 + speed);',
    '}'].join('\n'), { tScene: { value: null }, tPrev: { value: null }, uKey: { value: 0.2 }, uMin: { value: 0.6 }, uMax: { value: 2.2 }, uRate: { value: 0 }, uBase: { value: 1 }, uCenter: { value: 0.6 }, uSkyW: { value: 1 }, tSunV: { value: null }, uSunAE: { value: 0 }, uNear: { value: 0 }, uSkyKey: { value: 0 }, tMark: { value: null }, uWetDry: { value: 1 }, uServo: { value: new THREE.Vector2() }, tDepth: { value: null }, uLogFar: { value: 1 }, uProj: { value: new THREE.Vector2(1, 1) } });
  // the tone curves (AgX and ACES) and the sRGB encoding, shared with the team select showroom (js/r3-showroom.js)
  const TONE = [
    'const mat3 SRGB_2020 = mat3(vec3(0.6274, 0.0691, 0.0164), vec3(0.3293, 0.9195, 0.0880), vec3(0.0433, 0.0113, 0.8956));',
    'const mat3 R2020_SRGB = mat3(vec3(1.6605, -0.1246, -0.0182), vec3(-0.5876, 1.1329, -0.1006), vec3(-0.0728, -0.0083, 1.1187));',
    'vec3 agxCurve(vec3 x){ vec3 x2 = x * x, x4 = x2 * x2; return 15.5 * x4 * x2 - 40.14 * x4 * x + 31.96 * x4 - 6.868 * x2 * x + 0.4298 * x2 + 0.1191 * x - 0.00232; }',
    // AgX (Troy Sobotka): a log encoding with a sigmoid, so bright saturated colours roll off to
    // white the way film does instead of skewing hue
    // (k: the player's AgX contrast, Graphics settings. A slope in the log domain about mid grey
    // (0.18 sits at 0.606), so mid grey keeps its brightness while shadows deepen and highlights
    // reach white sooner, the way a film's contrast grade works. 0 is the default look.)
    'vec3 agxK(vec3 c, float k){',
    '  const mat3 inset = mat3(vec3(0.856627153315983, 0.137318972929847, 0.11189821299995), vec3(0.0951212405381588, 0.761241990602591, 0.0767994186031903), vec3(0.0482516061458583, 0.101439036467562, 0.811302368396859));',
    '  const mat3 outset = mat3(vec3(1.1271005818144368, -0.1413297634984383, -0.14132976349843826), vec3(-0.11060664309660323, 1.157823702216272, -0.11060664309660294), vec3(-0.016493938717834573, -0.016493938717834257, 1.2519364065950405));',
    '  c = inset * (SRGB_2020 * c);',
    '  c = clamp((log2(max(c, 1e-10)) + 12.47393) / 16.5, 0.0, 1.0);',
    '  c = clamp(0.606 + (c - 0.606) * (1.0 + k), 0.0, 1.0);',
    '  c = agxCurve(c);',
    // "punchy" look in the AgX log domain: a power curve for contrast plus saturation
    '  float l = dot(c, vec3(0.2126, 0.7152, 0.0722));',
    // (the punch is for the mid tones: full strength in the shadows crushed foliage to black)
    // (owner, against F1 25 footage: the picture was too contrasty. The punch is 0.1, was 0.3)
    '  vec3 tSh = smoothstep(vec3(0.12), vec3(0.42), max(c, 0.0)); c = pow(max(c, 0.0), 1.0 + 0.1 * tSh);',
    '  l = dot(c, vec3(0.2126, 0.7152, 0.0722));',
    // (1.1, was 1.3: the extra saturation on top of AgX read as a video game, neon grass and kerbs;
    // broadcast and the F1 games keep colour close to the camera's own)
    '  c = l + 1.0 * (c - l);',
    '  c = outset * c;',
    '  c = pow(max(c, 0.0), vec3(2.2));',
    '  return clamp(R2020_SRGB * c, 0.0, 1.0);',
    '}',
    'vec3 agx(vec3 c){ return agxK(c, 0.0); }',
    // (k: how true the darks are. The fitted curve's toe makes dark values about their square, channel by channel: a shadow
    // a fifth as bright as the sunlit road came out a tenth, near black, and a dark blue or green deeper in colour than
    // it is. EA's F1 25 keeps the scene's own ratio there (Albert Park: a car's shadow 0.19 of the sunlit road; the sky's
    // share of a clear noon's light is 0.16). At 1 the toe is straight, black still at black, and from the mid tones
    // up it stays within 4 per cent of the fitted curve; so the picture needs neither a lift of the blacks nor a
    // black point set to take the lift back out)
    'vec3 acesT(vec3 c, float k){',
    '  const mat3 i = mat3(vec3(0.59719, 0.07600, 0.02840), vec3(0.35458, 0.90834, 0.13383), vec3(0.04823, 0.01566, 0.83777));',
    '  const mat3 o = mat3(vec3(1.60475, -0.10208, -0.00327), vec3(-0.53108, 1.10813, -0.07276), vec3(-0.07367, -0.00605, 1.07602));',
    '  c = i * (c / 0.6);',
    '  vec3 a = (c * (c + 0.0245786) - 0.000090537) / (c * (0.983729 * c + 0.4329510) + 0.238081), b = c * (c + 0.25) / (c * (c + 0.4329510) + 0.5728);',
    '  return clamp(o * mix(a, b, k), 0.0, 1.0);',
    '}',
    'vec3 aces(vec3 c){',
    '  const mat3 i = mat3(vec3(0.59719, 0.07600, 0.02840), vec3(0.35458, 0.90834, 0.13383), vec3(0.04823, 0.01566, 0.83777));',
    '  const mat3 o = mat3(vec3(1.60475, -0.10208, -0.00327), vec3(-0.53108, 1.10813, -0.07276), vec3(-0.07367, -0.00605, 1.07602));',
    '  c = i * (c / 0.6);',
    '  c = (c * (c + 0.0245786) - 0.000090537) / (c * (0.983729 * c + 0.4329510) + 0.238081);',
    '  return clamp(o * c, 0.0, 1.0);',
    '}',
    'vec3 toSRGB(vec3 c){ return mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c)); }'].join('\n');
  const compMat = mk([
    'varying vec2 vUv;', DEPTH,
    'uniform sampler2D tScene; uniform sampler2D tAO; uniform sampler2D tBloom; uniform sampler2D tShaft; uniform sampler2D tSun; uniform sampler2D tFx; uniform float uFxOn;',
    // The haze between the eye and a point, as js/r3-shaders.js FOG_FRAG laid it over the scene: its light comes from the air
    // in front of a shadow, so no shade below takes any of it away. Multiplied over the whole pixel, the shadow under a
    // distant car in rain stayed black while its tyres had already gone grey.
    'uniform mat4 uInvView;', F1.R3S.FOG_GOLD, 'uniform vec3 uFogCol; uniform vec3 uSunDir; uniform vec3 uSunCol; uniform float uFogSun; uniform float uFogDensity; uniform float uFogFalloff;',
    'vec3 hazeAt(vec2 uv) {',
    '  vec3 r = (uInvView * vec4(viewPos(uv), 0.0)).xyz; float d = length(r), fk = uFogFalloff * r.y;',
    '  float a = 1.0 - exp(-uFogDensity * exp(-uFogFalloff * uInvView[3].y) * r3FogD(d) * (abs(fk) > 1e-4 ? (1.0 - exp(-fk)) / fk : 1.0));',
    '  r /= max(d, 1e-3); float g = max(dot(r, uSunDir), 0.0); g *= g; g *= g * g;',
    '  return (r3Haze(uFogCol, r, uSunDir) + uSunCol * g * uFogSun) * clamp(a, 0.0, 1.0);',
    '}',
    // The shade under and around the cars (the sky their bodies and tyres hide from the road,
    // js/r3-shadow.js r3CarSky). It is exact and free of noise, so it is evaluated here for every
    // pixel at full size. It used to ride in the half-size AO target, where the blur and the
    // upsample mixed the tyre's own unshaded value into the road where the tyre stands: a pale
    // gap between each tyre and its contact shadow, and a softer, smeared shade under the floor.
    F1.R3Shadow ? F1.R3Shadow.OCC_PARS : 'uniform int uOccN; float r3CarSky(vec3 p, vec3 n) { return 1.0; }',
    F1.R3CarShade ? F1.R3CarShade.GLSL : 'float r3CarShade(vec3 p, vec3 n) { return 1.0; }',
    'uniform float uShadeOn; uniform float uShadeAmt; uniform float uShadeFloor; uniform float uShadeK;',
    // (the traced or baked shade of js/r3-carshade.js; the boxes of js/r3-shadow.js where there is none)
    'float carSky(vec2 uv, vec2 tx, float w) {', // (w: the depth there, read once for the whole of the last pass)
    '  if (uOccN == 0) return 1.0;',
    '  if (w > 150.0) return 1.0;',
    '  vec2 n0 = uv * 2.0 - 1.0; vec3 p = vec3(n0.x * w / uProj.x, n0.y * w / uProj.y, -w), wp = (uInvView * vec4(p, 1.0)).xyz;',
    '  bool near = false;',
    '  for (int i = 0; i < 8; i++) { if (i < uOccN) { vec2 d = wp.xz - uOccCar[i].xz; if (dot(d, d) < 36.0) near = true; } }',
    '  if (!near) return 1.0;',
    // the surface normal from the depth: of the two neighbours each way, the nearer in depth, so
    // the normal at the foot of a tyre is the road's, not a blend with the tyre's side
    '  vec3 dx1 = viewPos(uv + vec2(tx.x, 0.0)) - p, dx2 = p - viewPos(uv - vec2(tx.x, 0.0));',
    '  vec3 dy1 = viewPos(uv + vec2(0.0, tx.y)) - p, dy2 = p - viewPos(uv - vec2(0.0, tx.y));',
    '  vec3 n = normalize(cross(dot(dx1, dx1) < dot(dx2, dx2) ? dx1 : dx2, dot(dy1, dy1) < dot(dy2, dy2) ? dy1 : dy2));',
    '  if (dot(n, p) > 0.0) n = -n;',
    '  vec3 wn = normalize((uInvView * vec4(n, 0.0)).xyz);',
    '  float k = uShadeOn > 0.5 ? r3CarShade(wp, wn) : r3CarSky(wp, wn);',
    // A pixel on the edge of a tyre (or any car part) against the road behind it holds some of
    // that road's colour (MSAA and TAA blend across the edge) but only the near surface's depth,
    // so it would take the near surface's (unshaded) value and its road share stays bright: a
    // faint light line between the wheel and its shadow. Where a neighbour lies well behind,
    // that neighbour's road value is worked out too and the darker of the two is used.
    '  vec3 fx = dot(dx1, dx1) > dot(dx2, dx2) ? p + dx1 : p - dx2, fy = dot(dy1, dy1) > dot(dy2, dy2) ? p + dy1 : p - dy2;',
    '  vec3 f = -fx.z > -fy.z ? fx : fy;',
    '  if (-f.z > w + 0.05 + 0.02 * w) { vec3 fw = (uInvView * vec4(f, 1.0)).xyz; k = min(k, uShadeOn > 0.5 ? r3CarShade(fw, vec3(0.0, 1.0, 0.0)) : r3CarSky(fw, vec3(0.0, 1.0, 0.0))); }',
    // (uShadeAmt: how much of the shade under a car shows; uShadeFloor: the least light it leaves)
    '  return mix(1.0, uShadeFloor + (1.0 - uShadeFloor) * k, uShadeAmt * uShadeK);',
    '}',
    'uniform vec3 uWxWB; uniform sampler2D tAE; uniform float uAE; uniform float uBlackLift; uniform float uToe; uniform float uContrast; uniform float uPivot; uniform float uExposure; uniform float uAO; uniform float uBloom; uniform float uShaft; uniform vec3 uShaftCol; uniform int uDbg;',
    'uniform float uLens; uniform float uTime; uniform int uTone; uniform float uAgxK; uniform vec2 uRes; uniform float uGrain; uniform vec3 uGrade; uniform vec4 uLumSat; uniform vec4 uLook;',
    // The AO target is half size. Read plainly (bilinear), along a silhouette it mixes the near
    // surface's value into the far one's: the road beside a car took the car's own (unoccluded)
    // value, a pale outline round the car against its shadow. Each of the four half-size texels
    // round the pixel is weighted by how near its depth is to the pixel's own.
    'uniform vec2 uAOSize; uniform float uSunK; uniform float uSharp; uniform vec2 uSrcTexel;',
    // lens rain: how much (0 none), the car's speed (m/s), the time
    'uniform float uRain; uniform float uRainV;',
    // The lens, from a real lens's Lensfun profile. Distortion (ptlens): a point at radius r on a
    // perfect (rectilinear) picture lands at r (a r^3 + b r^2 + c r + 1 - a - b - c), r in units of
    // half the sensor's shorter side. The scene is drawn perfect, so each pixel of the picture looks
    // up where its light came from: that polynomial inverted, by Newton's method (two steps from the
    // pixel's own radius: the distortion is a few per cent). The picture is a 16:9 crop of the sensor,
    // and the lens's magnification m keeps its corners on the scene's corners.
    // (uLfA: a, b, c, m; uLfS: the picture's half size in Lensfun units, 1 / the sensor's half
    // diagonal, on; uTca: red's and blue's magnification against green, v + b r^2)
    'uniform vec4 uLfA; uniform vec4 uLfS; uniform vec4 uTca; uniform vec4 uVig;',
    'float lfF(float r){ return r * (((uLfA.x * r + uLfA.y) * r + uLfA.z) * r + 1.0 - uLfA.x - uLfA.y - uLfA.z); }',
    'float lfD(float r){ return ((4.0 * uLfA.x * r + 3.0 * uLfA.y) * r + 2.0 * uLfA.z) * r + 1.0 - uLfA.x - uLfA.y - uLfA.z; }',
    'vec2 lfUV(vec2 p){ return clamp(0.5 + p * 0.5 / uLfS.xy, vec2(0.0005), vec2(0.9995)); }',
    // (green, then red and blue: lateral chromatic aberration, each colour's image a touch larger or
    // smaller than green's, a Newton step on from green's answer)
    'void lensUV3(vec2 uv, out vec2 uG, out vec2 uR, out vec2 uB){',
    '  if (uLfS.w < 0.5) { uG = uv; uR = uv; uB = uv; return; }',
    '  vec2 p = (uv - 0.5) * 2.0 * uLfS.xy; float l = max(length(p), 1e-6), rd = l * uLfA.w, ru = rd;',
    '  ru -= (lfF(ru) - rd) / lfD(ru); ru -= (lfF(ru) - rd) / lfD(ru);',
    '  float dd = 1.0 / lfD(ru), rr = ru + (rd / (uTca.x + uTca.y * rd * rd) - rd) * dd, rb = ru + (rd / (uTca.z + uTca.w * rd * rd) - rd) * dd;',
    '  vec2 e = p / l; uG = lfUV(e * ru); uR = lfUV(e * rr); uB = lfUV(e * rb);',
    '}',
    // vignetting (pa): the light falling off toward the corners, 1 + k1 r^2 + k2 r^4 + k3 r^6 with r
    // a share of the sensor's half diagonal; w: how much of it is left after the camera's own correction
    'float lensVig(vec2 uv){',
    '  vec2 p = (uv - 0.5) * 2.0 * uLfS.xy; float r2 = dot(p, p) * uLfA.w * uLfA.w * uLfS.z * uLfS.z;',
    '  return mix(1.0, max(1.0 + r2 * (uVig.x + r2 * (uVig.y + r2 * uVig.z)), 0.0), uVig.w);',
    '}',
    // halation (tint times strength) and the lens ghosts
    'uniform sampler2D tHal; uniform vec3 uHalT;',
    // Catmull-Rom in five bilinear reads (Jimenez): the lens's resampling without the blur of a plain bilinear read
    'vec3 sharpTap(vec2 uv){',
    '  vec2 sz = 1.0 / uSrcTexel, p = uv * sz, t1 = floor(p - 0.5) + 0.5, f = p - t1;',
    '  vec2 w0 = f * (-0.5 + f * (1.0 - 0.5 * f)), w1 = 1.0 + f * f * (-2.5 + 1.5 * f), w2 = f * (0.5 + f * (2.0 - 1.5 * f)), w3 = f * f * (-0.5 + 0.5 * f);',
    '  vec2 w12 = w1 + w2, t0 = (t1 - 1.0) * uSrcTexel, t3 = (t1 + 2.0) * uSrcTexel, t12 = (t1 + w2 / w12) * uSrcTexel;',
    '  vec3 r = texture2D(tScene, vec2(t12.x, t0.y)).rgb * w12.x * w0.y + texture2D(tScene, vec2(t0.x, t12.y)).rgb * w0.x * w12.y',
    '    + texture2D(tScene, t12).rgb * w12.x * w12.y + texture2D(tScene, vec2(t3.x, t12.y)).rgb * w3.x * w12.y + texture2D(tScene, vec2(t12.x, t3.y)).rgb * w12.x * w3.y;',
    '  return max(r / (w12.x * w0.y + w0.x * w12.y + w12.x * w12.y + w3.x * w12.y + w12.x * w3.y), 0.0);',
    '}',
    // ---------- the sun's flare, from real lenses (tools/flaregen.py) ----------
    // Ghosts: the sun reflected twice inside the lens, once per pair of reflecting surfaces, traced
    // through a real prescription. Each lands where two images overlap: the front element's clear
    // disc and the iris (a polygon of its blades), each centred on the line through the sun and the
    // middle of the picture at its own place: the clipped, lens-shaped ghosts of real footage. Its
    // brightness is the coatings' reflectances over the beam's spread (R_i R_j / C^2, per colour,
    // so each ghost takes its coatings' residual tint, and dispersion gives each colour its own size).
    // (uGh: centre of the disc, centre of the iris image, disc radius, iris scale, signed (an inverted
    // image), in half frames at tan(half field) 1; uGc: per colour brightness; uGs: red's and blue's size)
    'uniform sampler2D tSunV; uniform vec2 uSunUV; uniform float uSunOn; uniform vec3 uSunC;',
    'uniform vec4 uGh[14]; uniform vec3 uGc[14]; uniform vec2 uGs[14]; uniform int uGn; uniform float uTanH;',
    // (uIris: blades (0 round), rounding, turn; uStarK: lines through the sun, strength, length, veil;
    // uFlK: ghosts, the sun's core and scatter, lens dirt, the sun-to-sky ratio)
    'uniform vec4 uIris; uniform vec4 uStarK; uniform vec4 uFlK; uniform vec4 uGrad;',
    // (distance to the iris image: a regular polygon of circumradius R, its blades a little rounded)
    'float irisD(vec2 q, float R){',
    '  float l = length(q);',
    '  if (uIris.x < 0.5) return l - R;',
    '  float sec = 6.2831853 / uIris.x, a = mod(atan(q.y, q.x) - uIris.z + 0.5 * sec, sec) - 0.5 * sec;',
    '  return mix(l * cos(a) / cos(0.5 * sec) - R, l - R, uIris.y);',
    '}',
    // returns the flare (rgb, scene light before exposure) and how strongly the sun lights the front of the lens (a)
    'vec4 sunGlare(vec2 uv){',
    '  vec4 sv = texture2D(tSunV, vec2(0.5));',
    '  float I = sv.r * uSunOn;', // (the share of the sun's disc in open sky)
    '  if (I <= 0.001) return vec4(0.0);',
    '  float Ls = sv.g * I;', // (the sky's light round the sun: clouds and haze dim the sun with it)
    '  vec2 asp = vec2(uRes.x / uRes.y, 1.0), S = (uSunUV - 0.5) * 2.0 * asp, p = (uv - 0.5) * 2.0 * asp;',
    '  float px = 2.0 / uRes.y; vec3 acc = vec3(0.0);',
    '  for (int i = 0; i < 14; i++) {',
    '    if (i >= uGn) break;',
    '    vec4 g = uGh[i]; float rA = g.z / uTanH, rB = g.w / uTanH, ra = abs(rB), m = min(rA, ra);',
    '    vec2 qA = p - S * g.x, qB = p - S * g.y;',
    '    float soft = 0.05 * m + 1.5 * px;',
    // (most of the picture is nowhere near a ghost: two circle tests and on)
    '    if (dot(qA, qA) > (rA + soft) * (rA + soft) || dot(qB, qB) > (ra + soft) * (ra + soft)) continue;',
    '    float d = max(length(qA) - rA, irisD(rB < 0.0 ? -qB : qB, ra));',
    '    vec3 dc = d - m * (vec3(uGs[i].x, 1.0, uGs[i].y) - 1.0);', // (red's image a touch larger: colour on the edges)
    '    acc += (1.0 - smoothstep(-soft, soft, dc)) * uGc[i] * (0.85 + 0.15 * smoothstep(-0.25 * m, 0.0, d));', // (the rim a little brighter, as a real ghost's caustic)
    '  }',
    // The star: light diffracting off the iris's straight blade edges, a thin line through the sun
    // across each edge (an even number of blades: as many spikes; odd: twice as many). Along a line
    // it fades as 1/r^2 and reaches further the longer the wavelength (diffraction grows with it),
    // so the tips run warm. Rounded blades spread it into a glow, so they weaken it.
    '  vec2 d = p - S; float r = length(d) + 1e-5; vec3 st = vec3(0.0);',
    '  if (uStarK.x > 0.0 && r < uStarK.z * 12.0) {',
    '    float w = 0.0;',
    '    for (int i = 0; i < 9; i++) {',
    '      if (float(i) >= uStarK.x) break;',
    '      float a = uIris.z + 1.5707963 + float(i) * 3.1415927 / uStarK.x;',
    '      float across = dot(d, vec2(-sin(a), cos(a))) / px; w += exp(-across * across * 0.7);',
    '    }',
    '    st = w * uStarK.y / (1.0 + r * r / (uStarK.z * uStarK.z * vec3(1.37, 1.0, 0.77))) * smoothstep(0.004, 0.02, r);',
    '  }',
    // the sun's own image: clipped far past white on any sensor, a blown core wider than the disc,
    // and the lens's scatter round it (falling as about 1/r^2), then a veil over the whole frame
    '  float core = uFlK.y * (exp(-r / 0.014) + 0.06 / (1.0 + r * r / 0.0016));',
    '  float veil = uStarK.w * (0.04 + 0.96 / (1.0 + r * r * 16.0));', // (scatter in glass falls with the square of the angle; until 2026-12-24 half of it lay over the whole picture)
    '  vec3 halo = uHalT * 0.5 * exp(-max(r - 0.02, 0.0) / 0.014) * smoothstep(0.012, 0.024, r);', // (halation: the sky's sun is under the bloom's threshold)
    '  vec3 col = uSunC * Ls * uFlK.w * (acc * uFlK.x + st + core + veil) + halo * I;',
    '  return vec4(col, Ls * uFlK.w * (0.06 + exp(-r * 3.0)));',
    '}',
    // The sensor's noise, as a real camera makes it (Brooks et al. 2019, fitted to real raw files).
    // In the raw colours, each photosite's noise has variance x * shot + read: shot noise from
    // counting photons, read noise from the electronics. Both grow with the gain (the part of the exposure
    // that is not gathered light, CAM_OPEN, and the auto exposure lifting a dark scene), and the read noise follows
    // the shot noise by their fit, log read = 2.18 log shot + 1.20. A single sensor sees one colour
    // per photosite behind its Bayer filter (red, green, green, blue) and the camera fills in the
    // other two from the neighbours (bilinear demosaicing), so the colours' noise is shared between
    // neighbours and softer. Then the white balance (raw red and blue need about twice the gain of
    // green: their noise grows with it) and the colour matrix, whose negative terms turn it into the
    // familiar magenta and green speckle. A broadcast camera has three sensors behind a prism, one
    // per colour: each pixel's three colours are its own, and independent.
    // (uNz: shot noise at unit gain, read noise share of the fit, raw white in scene units, Bayer)
    'uniform vec4 uNz; uniform mat3 uR2C; uniform mat3 uC2R; uniform vec3 uWB; uniform float uFrameN;',
    'uvec3 pcg3(uvec3 v){ v = v * 1664525u + 1013904223u; v.x += v.y * v.z; v.y += v.z * v.x; v.z += v.x * v.y; v ^= v >> 16u; v.x += v.y * v.z; v.y += v.z * v.x; v.z += v.x * v.y; return v; }',
    // (a unit normal from three uniforms summed, per photosite and frame)
    'float gn(uvec2 q, uint f){ uvec3 h = pcg3(uvec3(q, f)); return float((h.x & 0xffffu) + (h.y & 0xffffu) + (h.z & 0xffffu)) * (2.0 / 65535.0) - 3.0; }',
    'vec3 sensorNoise(vec3 c, float gain){',
    '  float shot = uNz.x * gain, rdn = uNz.y * exp(2.18 * log(shot) + 1.20);',
    '  vec3 sg = sqrt(max(uR2C * c, 0.0) / (uWB * uNz.z) * shot + rdn);', // (each raw colour's spread, from this pixel's light)
    '  uvec2 q = uvec2(gl_FragCoord.xy); uint f = uint(uFrameN) * 3u; vec3 n;',
    '  if (uNz.w < 0.5) n = vec3(gn(q, f), gn(q, f + 1u), gn(q, f + 2u));',
    '  else {',
    '    float n0 = gn(q, f), nl = gn(q - uvec2(1u, 0u), f), nr = gn(q + uvec2(1u, 0u), f), nd = gn(q - uvec2(0u, 1u), f), nu = gn(q + uvec2(0u, 1u), f);',
    '    float dg = 0.25 * (gn(q - uvec2(1u, 1u), f) + gn(q + uvec2(1u, 1u), f) + gn(uvec2(q.x + 1u, q.y - 1u), f) + gn(uvec2(q.x - 1u, q.y + 1u), f));',
    '    float cr = 0.25 * (nl + nr + nd + nu), hz = 0.5 * (nl + nr), vt = 0.5 * (nd + nu);',
    '    bool ex = (q.x & 1u) == 0u, ey = (q.y & 1u) == 0u;', // (R at even, even; B at odd, odd; G between)
    '    n = ex && ey ? vec3(n0, cr, dg) : (!ex && !ey) ? vec3(dg, cr, n0) : ey ? vec3(hz, n0, vt) : vec3(vt, n0, hz);',
    '  }',
    '  return max(c + uC2R * (n * sg * uWB) * uNz.z, 0.0);',
    '}',
    'float rh(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }',
    // the drops over this pixel: the offset they bend the view by (xy) and how much drop is here (z).
    // Three layers of cells; each cell may hold a drop that lands, sits and fades, sliding down,
    // and at speed is stretched along the wind (out from the middle of the picture) into a streak.
    'vec3 lensDrops(vec2 uv, float t) {',
    '  vec3 acc = vec3(0.0); float asp = uRes.x / uRes.y, wind = clamp(uRainV / 60.0, 0.0, 1.0);',
    '  vec2 dirW = normalize(vec2((uv.x - 0.5) * asp, uv.y - 0.42) + 1e-4);',
    '  t = mod(t, 977.0);',
    '  for (int L = 0; L < 3; L++) {',
    '    float fl = float(L), n = 5.0 + fl * 4.0;',
    '    vec2 q = vec2(uv.x * asp, uv.y) * n, id = floor(q), f = fract(q) - 0.5;',
    '    float r = rh(id + fl * 17.0);',
    '    if (r > uRain * (0.24 - fl * 0.05)) continue;',
    '    float life = fract(t * (0.12 + 0.25 * rh(id + 3.1)) + r * 7.0);',
    '    float fade = smoothstep(0.0, 0.05, life) * (1.0 - smoothstep(0.5, 1.0, life));',
    // a drop lands, then slides: down when slow, out from the middle with the airflow when fast
    '    vec2 c = (vec2(rh(id + 1.7), rh(id + 5.3)) - 0.5) * 0.5 + dirW * wind * life * 0.45 - vec2(0.0, (1.0 - wind) * life * 0.15);',
    '    vec2 dd = f - c;',
    '    float along = dot(dd, dirW), across = dd.x * dirW.y - dd.y * dirW.x;',
    '    float rad = 0.07 + 0.09 * rh(id + 9.2), d = length(vec2(along / (1.0 + wind * 1.5), across)) / rad;',
    // (a drop on the lens is far out of focus: a soft lens of water whose bending, the slope of (1 - d^2)^2, falls to
    // nothing at its edge, and is a share of the drop's own size, as a thin lens of water bends. It was the slope of a
    // hemisphere, steepest at the rim, and the same 2 per cent of the picture for a small drop as a large one: a small
    // drop showed a view from well outside itself, squeezed into a sharp ring, the bubble outlines the judges saw
    // floating by the fence, round 5)
    '    if (d < 1.0) { float h = 1.0 - d * d; acc.xy += vec2(dd.x / asp, dd.y) * h * 0.7 / n * fade; acc.z = max(acc.z, h * h * fade); }',
    '  }',
    '  return acc;',
    '}',
    // Dirt on the front of the lens (or its window): specks and smears, invisible until the sun
    // lights them from the side, then soft bright blobs (out of focus, so wide and soft). Two sizes
    // of cells, most of them clean; p in half frames.
    'float lensDirt(vec2 p){',
    '  float acc = 0.0;',
    '  for (int L = 0; L < 2; L++) {',
    '    float fl = float(L), sc = 4.5 + fl * 7.0; vec2 q = p * sc + fl * 17.3, id = floor(q), f = fract(q) - 0.5;',
    '    if (rh(id + fl * 7.1) < 0.78) continue;',
    '    vec2 c = (vec2(rh(id + 1.3), rh(id + 4.7)) - 0.5) * 0.45; float rz = rh(id + 9.9), rad = 0.06 + 0.32 * rz * rz;',
    '    acc += (1.0 - smoothstep(rad * 0.45, rad, length(f - c))) * (0.35 + 0.65 * rh(id + 2.2)) * (1.0 - 0.4 * fl);',
    '  }',
    '  return acc;',
    '}',
    'vec2 aoUp(vec2 uv, float w0) {',
    '  vec2 g = uv * uAOSize - 0.5, b = floor(g), f = g - b; float ws = 0.0; vec2 s = vec2(0.0);',
    '  for (int j = 0; j < 2; j++) for (int i = 0; i < 2; i++) {',
    '    vec2 t = (b + vec2(float(i), float(j)) + 0.5) / uAOSize;',
    '    float bw = (i == 0 ? 1.0 - f.x : f.x) * (j == 0 ? 1.0 - f.y : f.y);',
    '    float dw = abs(viewW(t) - w0) / (w0 * 0.02 + 0.03);',
    '    float k = bw * exp(-dw * dw) + 1e-4 * bw;',
    '    s += texture2D(tAO, t).rg * k; ws += k;',
    '  }',
    '  return s / ws;',
    '}',
    TONE,
    'float hash(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }',
    OC.GLSL,
    'void main(){',
    '  vec2 d = vUv - 0.5;',
    '  vec3 c;',
    '  vec2 uvL, uvR, uvB; lensUV3(obShaken(vUv), uvL, uvR, uvB);', // (where this pixel's light comes from through the lens: every read of the scene goes there)
    '  vec2 suv = uvL; float drop = 0.0;',
    '  if (uRain > 0.01) { vec3 ld = lensDrops(vUv, uTime); suv = clamp(uvL - ld.xy, vec2(0.001), vec2(0.999)); uvR -= ld.xy; uvB -= ld.xy; drop = ld.z; }',
    // (through a profiled lens: its own colour fringing; the sharp read for green, which carries most
    // of the detail, as resampling through the distortion would soften it; red and blue plainly)
    '  if (uLfS.w > 0.5) c = vec3(texture2D(tScene, uvR).r, sharpTap(suv).g, texture2D(tScene, uvB).b);',
    '  else if (uLens > 0.5) {', // lateral chromatic aberration, strongest toward the corners
    '    vec2 ca = d * dot(d, d) * 0.0015;', // (a third of what it was: thin posts carried red and cyan edges well inside the frame)
    '    c = vec3(texture2D(tScene, suv - ca).r, texture2D(tScene, suv).g, texture2D(tScene, suv + ca).b);',
    '  } else c = texture2D(tScene, suv).rgb;',
    // (no pixel below zero or not a number reaches the tone curve, whatever drew it)
    '  c = (c.r == c.r && c.g == c.g && c.b == c.b) ? max(c, vec3(0.0)) : vec3(0.0);',
    // after TAA: a light unsharp mask, kept inside the range of the pixel and its four
    // neighbours, so it never overshoots: at a dark edge (a tyre against the road) an unbounded
    // one drew a thin light line on the road beside it
    '  if (uSharp > 0.0) {',
    '    vec3 s1 = texture2D(tScene, suv + vec2(uSrcTexel.x, 0.0)).rgb, s2 = texture2D(tScene, suv - vec2(uSrcTexel.x, 0.0)).rgb;',
    '    vec3 s3 = texture2D(tScene, suv + vec2(0.0, uSrcTexel.y)).rgb, s4 = texture2D(tScene, suv - vec2(0.0, uSrcTexel.y)).rgb;',
    '    vec3 nb = (s1 + s2 + s3 + s4) * 0.25, lo = min(c, min(min(s1, s2), min(s3, s4))), hi = max(c, max(max(s1, s2), max(s3, s4)));',
    '    c = clamp(c + uSharp * (c - nb), lo, hi);',
    '  }',
    // (through a drop the view is out of focus as well as bent: four taps round it, as wide as the drop is deep; and the
    // water gathers a little light. No dark rim: it drew each drop as an outlined bubble)
    '  if (drop > 0.02) { vec2 o = vec2(0.006, 0.0105) * drop; vec3 bl = texture2D(tScene, suv + o).rgb + texture2D(tScene, suv - o).rgb + texture2D(tScene, suv + vec2(o.y, -o.x)).rgb + texture2D(tScene, suv - vec2(o.y, -o.x)).rgb;',
    '    bl = bl == bl ? max(bl, vec3(0.0)) : c; c = mix(c, 0.25 * bl, min(1.0, 1.5 * drop)) * (1.0 + 0.06 * drop); }',
    // AO is sky light being blocked, so it scales only the share of the light that is not
    // direct sun (the scene alpha, written by the lit materials): full in shade or overcast,
    // faint in bright sun
    // (never more than 80% of the sky light: a crease still sees some bounce light)
    // only the light that is not direct sun is occluded: the screen-space term (r, limited) and the cars' sky occlusion (g, full depth)
    '  float wL = viewW(uvL);',
    '  { float dirS = clamp(texture2D(tSun, uvL).a, 0.0, 1.0) * uSunK; vec2 o = aoUp(uvL, wL); float cs = carSky(uvL, uSrcTexel, wL), fsh = 0.25 + 0.75 * smoothstep(0.02, 0.22, cs); float occ = dirS * fsh + (1.0 - dirS) * min(mix(1.0, max(o.r, 0.2), uAO), cs); c = c * occ + (occ < 0.995 && uDbg != 5 ? min(c, hazeAt(uvL)) * (1.0 - occ) : vec3(0.0));', // (the darker of the two, not both: beside a car the screen's guess and the traced shade are the same car hiding the same sky, and multiplied they took it twice)
    // (within a hand's width of a tyre's contact, cs under 0.2, the sun's own light goes too: the wedge there is closed)
    // (uLook.x: the sun's warmth, on the direct sun's share of each pixel's light only, never the sky's.
    // EA's F1 25 at Albert Park: sunlit asphalt b* +8, the car's shadow on it b* -6 to -9. A white balance
    // over the whole picture warmed the shade with the sun; this keeps the shade the sky's blue)
    '    if (uLook.x != 0.0) { float dW = texture2D(tDepth, uvL).x, skW = uLogFar < 0.0 ? 1.0 - step(1e-7, dW) : step(0.9999999, dW); vec3 wb = vec3(1.0 + 0.10 * uLook.x, 1.0 + 0.012 * uLook.x, 1.0 - 0.16 * uLook.x); c *= mix(vec3(1.0), wb / dot(wb, vec3(0.2126, 0.7152, 0.0722)), dirS * (1.0 - skW)); } }',
    // (the smoke and spray layer, over the shade: premultiplied, its alpha the share it covers)
    '  if (uFxOn > 0.5) { vec4 fv = texture2D(tFx, uvL); c = c * (1.0 - clamp(fv.a, 0.0, 1.0)) + max(fv.rgb, vec3(0.0)); }',
    '  c += texture2D(tBloom, uvL).rgb * uBloom;',
    // (the shafts are light scattered by the air between the eye and what is seen: a long way to the trees and the sky, next to
    // none to the halo or the road ahead. Added in full to every pixel they lay as a brown film over all of the near dark:
    // into a sun 6 degrees up the shaded road stood at 0.155 linear, where photographs have 0.015 to 0.046, 2026-12-24)
    '  if (uShaft > 0.0) c += texture2D(tShaft, uvL).rgb * uShaftCol * uShaft * (1.0 - exp(wL * -0.0025));',
    '  c += texture2D(tHal, uvL).rgb * uHalT;',
    // (auto exposure: the multiplier the measuring pass has eased to, mixed in by its strength)
    '  float aeM = mix(1.0, texture2D(tAE, vec2(0.5)).r, uAE);',
    '  c *= uExposure * aeM * uWxWB;', // (uWxWB: the camera's white balance for the weather, setWxWB: under cloud it takes out the clear probe's blue)
    '  if (uSunOn > 0.0) { vec4 sg = sunGlare(uvL); c += (sg.rgb + uSunC * sg.a * uFlK.z * lensDirt((vUv - 0.5) * 2.0 * vec2(uRes.x / uRes.y, 1.0))) * uExposure * aeM; }',
    '  if (uObMist > 0.0) c = obCoverMist(c, vUv, texture2D(tAE, vec2(0.5)).g * aeM);',
    '  if (uObHaze.x > 0.0) {',
    '    vec4 sunV = texture2D(tSunV, vec2(0.5)); vec2 frameShape = 2.0 * vec2(uRes.x / uRes.y, 1.0);',
    '    vec3 onCover = obCoverHaze(vUv) * sunV.b + obGhosts((vUv - 0.5) * frameShape, (uSunUV - 0.5) * frameShape) * sunV.r;',
    '    c += onCover * uExposure * aeM;',
    '  }',
    '  if (uLfS.w > 0.5) c *= lensVig(vUv);',
    // F1's onboard cameras carry a graduated ND filter that darkens the sky and keeps the car's
    // own exposure (motorsinside.com on FOM's onboards): a soft fade over the top of the picture
    '  if (uGrad.x > 0.0) c *= mix(1.0, uGrad.y, smoothstep(uGrad.z, uGrad.w, vUv.y));', // (the lens's own vignetting, on the light before it reaches the sensor)
    '  if (uGrain > 0.0 && uNz.x > 0.0) c = sensorNoise(c, uExposure * aeM);',
    // (a lift of the darkest values, before tone mapping: the scene's deep shade sits at 0.003 to 0.03 linear and the tone curve crushed it to flat black, where real footage never goes below about 12 of 255)
    '  c += (1.0 - uToe) * uBlackLift * exp(-dot(c, vec3(0.3333)) * 24.0);', // (fades out by about 0.1: the shadows come up, the mid tones stay)
    // The look measured on EA's F1 25 and F1 26 race footage (2026-12-19, 40 frames from four videos against
    // ours at five circuits): their mid tones lean warm (b* +3 to +6) where ours leaned blue (-6 to -15), their
    // skies are paler (b* -7 to -17 on a clear day, ours -26 to -34), and their brightest values reach near
    // white (L* 92 to 98, ours stopped at 80 to 90). uLook: x the sun's warmth (applied with the AO above),
    // y highlight lift (after the tone curve), z the sky's saturation (where nothing was drawn: depth cleared).
    '  if (uLook.z != 1.0) { float dS = texture2D(tDepth, vUv).x, sk = uLogFar < 0.0 ? 1.0 - step(1e-7, dS) : step(0.9999999, dS), sl = dot(c, vec3(0.2126, 0.7152, 0.0722)); c = mix(c, max(sl + uLook.z * (c - sl), 0.0), sk); }',
    '  if (uLens > 0.5 && uLfS.w < 0.5) c *= mix(1.0, smoothstep(1.0, 0.3, length(d * vec2(1.0, 0.8))), 0.18);', // optical vignetting (a profiled lens has its own)
    '  c = uTone == 1 ? acesT(c, uToe) : agxK(c, uAgxK);',
    // a circuit's own grade (Q.grade, off by default): the black point set a little deeper,
    // saturation, and an S-curve on the display values for mid-tone contrast
    '  { float bp = uGrade.z * (1.0 - uToe); c = max(c - bp, 0.0) / (1.0 - bp); }',
    // (the boost eases off as a colour nears the edge of the gamut, so it never clips a channel: at the
    // owner's 1.6 a clear blue sky lost all its red and turned teal, 2026-12-12. sMax is the most this
    // pixel takes before its lowest channel reaches zero; a soft minimum of the boost and 0.9 of that
    // headroom leaves grass, kerbs and paint near their full boost and keeps the sky's own hue)
    '  { float gL = dot(c, vec3(0.2126, 0.7152, 0.0722)), mn = min(c.r, min(c.g, c.b)), sg = uGrade.y;',
    '    if (sg > 1.0) { float hd = max(0.9 * gL / max(gL - mn, 1e-5) - 1.0, 1e-4), k = sg - 1.0, k4 = k * k * k * k, h4 = hd * hd * hd * hd; sg = 1.0 + k * hd / pow(k4 + h4, 0.25); }',
    '    c = max(gL + sg * (c - gL), 0.0); }',
    '  c = toSRGB(c);',
    // contrast about a low pivot (display values), so the lifted shadows stay lifted and the mids and highlights open up
    '  c = clamp((c - uPivot) * uContrast + uPivot, 0.0, 1.0);',
    '  c = mix(c, c * c * (3.0 - 2.0 * c), uGrade.x);',
    '  c += uLook.y * smoothstep(0.7, 1.0, c) * (1.0 - c);', // (the shoulder opened: the brightest values brought toward white, the mid tones untouched)
    // split tone, as a broadcast camera's grade: the sunlit highlights a touch warm, the shade a
    // touch cool (sky-lit), so light and shadow separate by colour as well as by level
    '  { float sL = dot(c, vec3(0.2126, 0.7152, 0.0722)); c += vec3(0.016, 0.006, -0.014) * smoothstep(0.45, 0.95, sL) + vec3(-0.01, -0.003, 0.012) * (1.0 - smoothstep(0.05, 0.4, sL)) * smoothstep(0.0, 0.05, sL); }',
    // luminance-saturation curve on the display values: colour drains as light falls, the way
    // the eye (rods take over in dim light) and film (the toe) both lose it, full saturation
    // from the knee up, and a gentle roll-off in the brightest values where film's dyes run out
    // (x: loss at black, y: knee, z: loss at white, w: where the highlight roll-off starts)
    '  { float lL = dot(c, vec3(0.2126, 0.7152, 0.0722));',
    '    float lw = 1.0 - smoothstep(0.0, max(uLumSat.y, 0.001), lL);',
    '    float ls = (1.0 - uLumSat.x * lw * (2.0 - lw)) * (1.0 - uLumSat.z * smoothstep(uLumSat.w, 1.0, lL));',
    '    c = clamp(lL + ls * (c - lL), 0.0, 1.0); }',
    // grain doubles as dither, which also hides 8-bit banding in skies and fog
    '  float g = hash(vUv * uRes + fract(uTime) * 61.0) - 0.5;',
    // (with the sensor noise on, the grain is only the dither: the noise is the camera's own now)
    '  c += g * (uNz.x > 0.0 || uObLink > 0.5 ? 1.0 / 255.0 : (uLens > 0.5 ? 0.016 : 0.006)) * uGrain;',
    '  if (uDbg == 1) c = vec3(texture2D(tAO, vUv).r); else if (uDbg == 2) c = vec3(texture2D(tSun, vUv).a); else if (uDbg == 3) c = vec3(carSky(vUv, uSrcTexel, viewW(vUv))); else if (uDbg == 4) c = vec3(drop, abs(suv - vUv) * 20.0); else if (uDbg == 6) c = vec3(texture2D(tScene, suv).a * 10.0);', // debug views (window.__postDbg; 5: the haze darkened with the shade, as it was)
    '  gl_FragColor = vec4(c, uObLink > 1.5 ? min(texture2D(tScene, suv).a * uObPace, 1.0) : 1.0);',
    '}'].join('\n'), {
    ...OC.uniforms, tFx: { value: null }, uFxOn: { value: 0 },
    tScene: { value: null }, tAO: { value: null }, tBloom: { value: null }, tShaft: { value: null }, tSun: { value: null }, uDbg: { value: 0 }, uAOSize: { value: new THREE.Vector2(1, 1) }, uSunK: { value: 1 }, uSharp: { value: 0 }, uSrcTexel: { value: new THREE.Vector2(1, 1) }, uRain: { value: 0 }, uRainV: { value: 0 },
    tDepth: { value: null }, uLogFar: { value: 1 }, uProj: { value: new THREE.Vector2(1, 1) }, uInvView: { value: new THREE.Matrix4() },
    ...(F1.R3Shadow ? { uOccCar: F1.R3Shadow.U.uOccCar, uOccN: F1.R3Shadow.U.uOccN, uOccSt: F1.R3Shadow.U.uOccSt, uOccBC: F1.R3Shadow.U.uOccBC, uOccBR: F1.R3Shadow.U.uOccBR } : {}),
    ...(F1.R3CarShade ? F1.R3CarShade.U : { uShadeOn: { value: 0 } }),
    uShadeAmt: { value: 0.7 }, uShadeFloor: { value: 0.03 }, uShadeK: { value: 1 },
    ...Object.fromEntries(['uFogCol', 'uFogGold', 'uFogNear', 'uFogSun', 'uFogDensity', 'uFogFalloff', 'uSunDir', 'uSunCol'].map(k => [k, F1.R3S.U[k]])), // (shared: the scene's own haze)
    uWxWB: { value: new THREE.Vector3(1, 1, 1) }, tAE: { value: null }, uAE: { value: 0 }, uBlackLift: { value: 0.03 }, uToe: { value: 1 }, uContrast: { value: 1.03 }, uPivot: { value: 0.3 }, uExposure: { value: 1 }, uAO: { value: 0 }, uBloom: { value: 0 }, uShaft: { value: 0 }, uShaftCol: { value: new THREE.Color(1, 1, 1) },
    uLfA: { value: new THREE.Vector4() }, uLfS: { value: new THREE.Vector4() }, uTca: { value: new THREE.Vector4(1, 0, 1, 0) }, uVig: { value: new THREE.Vector4() }, tHal: { value: null }, uHalT: { value: new THREE.Vector3() },
    tSunV: { value: null }, uSunUV: { value: new THREE.Vector2() }, uSunOn: { value: 0 }, uSunC: { value: new THREE.Color(1, 1, 1) },
    uGh: { value: new Float32Array(56) }, uGc: { value: new Float32Array(42) }, uGs: { value: new Float32Array(28) }, uGn: { value: 0 }, uTanH: { value: 1 },
    uIris: { value: new THREE.Vector4() }, uGrad: { value: new THREE.Vector4() }, uStarK: { value: new THREE.Vector4() }, uFlK: { value: new THREE.Vector4() },
    uNz: { value: new THREE.Vector4() }, uR2C: { value: new THREE.Matrix3().set(...CAM_R2C) }, uC2R: { value: CAM_C2R }, uWB: { value: new THREE.Vector3(...CAM_WB) }, uFrameN: { value: 0 },
    uLens: { value: 1 }, uGrain: { value: 1 }, uTime: { value: 0 }, uTone: { value: 0 }, uAgxK: { value: 0 }, uRes: { value: new THREE.Vector2() }, uGrade: { value: new THREE.Vector3(0, 1, 0) }, uLook: { value: new THREE.Vector4(0, 0, 1, 0) }, uLumSat: { value: new THREE.Vector4(0.45, 0.42, 0.15, 0.8) },
  });

  // the onboard camera's detail enhancer and its link, on the finished picture
  const linkMat = mk(OC.LINK, OC.linkUniforms);

  // ---------- targets ----------
  const black = new THREE.DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1); black.needsUpdate = true;
  const white = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1); white.needsUpdate = true;
  let aeI = 0;
  function target(w, h, o = {}) {
    return new THREE.WebGLRenderTarget(Math.max(1, w), Math.max(1, h), Object.assign({ type: THREE.HalfFloatType, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, depthBuffer: false }, o));
  }
  // The targets are kept as sets, one per size: dynamic resolution moves between a few sizes it
  // has had made while the race loaded (prewarm), so a step in the middle of a race makes
  // nothing. Making them there, some fifteen targets in one frame, held the GPU for 0.3 to 0.6
  // seconds now and then, a freeze of the game each time.
  const SETS = new Map(); // size -> its targets
  let setOf = '', setBase = '';
  const each = (o, f) => { for (const k in o) { const v = o[k]; if (Array.isArray(v)) v.forEach(f); else if (v && v.dispose) f(v); } };
  function build() {
    const w = Math.max(2, Math.round(W * Q.scale)), h = Math.max(2, Math.round(H * Q.scale));
    const base = W + 'x' + H + '|' + Q.msaa + '|' + !!Q.taa, key = w + 'x' + h;
    if (RT.scene) SETS.set(setOf, Object.assign({}, RT));
    if (base !== setBase) { const ae = RT.ae || []; for (const s of SETS.values()) each(s, t => { if (!ae.includes(t)) t.dispose(); }); ae.forEach(t => t.dispose()); delete RT.ae; SETS.clear(); setBase = base; }
    const ae = RT.ae, aeWas = aeI;
    for (const k in RT) delete RT[k];
    setOf = key;
    if (SETS.has(key)) { Object.assign(RT, SETS.get(key)); if (ae) RT.ae = ae; return; }
    make(w, h);
    // (the measured exposure is one pixel and goes on as it was)
    if (ae) { RT.ae.forEach(t => t.dispose()); RT.ae = ae; aeI = aeWas; }
    SETS.set(key, Object.assign({}, RT));
  }
  // make the sets for these shares of the chosen render scale now, and put each on the GPU
  function prewarm(list) {
    if (!R || !RT.scene || dirty || Q.on === false) return;
    const was = Q.scale, prev = R.getRenderTarget(), ar = R.autoClear;
    for (const k of list) {
      Q.scale = Math.round(was * k * 1000) / 1000;
      build();
      each(RT, t => { if (!t.isWebGLRenderTarget || RT.ae.includes(t)) return; /* (the measured exposure is left as it is) */ R.setRenderTarget(t); R.clear(true, !!t.depthBuffer, false); });
    }
    Q.scale = was; build();
    R.setRenderTarget(prev); R.autoClear = ar;
    hadPrev = false; histOK = false;
  }
  function make(w, h) {
    const dt = new THREE.DepthTexture(w, h, THREE.FloatType);
    RT.scene = target(w, h, { depthBuffer: true, depthTexture: dt, samples: Q.msaa });
    RT.motion = target(w, h);
    RT.vel = target(w >> 1, h >> 1, { depthBuffer: true, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter });
    RT.ao = target(w >> 1, h >> 1, { type: THREE.UnsignedByteType });
    RT.ao2 = target(w >> 1, h >> 1, { type: THREE.UnsignedByteType });
    RT.bloom = [];
    for (let k = 1; k <= 6; k++) RT.bloom.push(target(w >> k, h >> k));
    RT.shaftA = target(w >> 2, h >> 2); RT.shaftB = target(w >> 2, h >> 2);
    RT.hal = target(w >> 2, h >> 2);
    RT.fx = target(w >> 1, h >> 1); // (the smoke, dust and spray, js/render3d.js fx.layer)
    RT.sunv = target(1, 1, { minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter });
    RT.taa = Q.taa ? [target(w, h), target(w, h)] : [];
    RT.aoH = Q.taa ? [target(w >> 1, h >> 1), target(w >> 1, h >> 1)] : []; // (half float: b holds the depth)
    RT.ae = [target(1, 1, { minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter }), target(1, 1, { minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter })]; aeI = 0;
    clearTo(RT.ae[0], 0xff0000); clearTo(RT.ae[1], 0xff0000); // (1: no change, until it has measured)
    RT.w = w; RT.h = h;
  }

  // the finished picture in 8 bits, for a pass after the last one (not in RT: it has the canvas's size, whatever the scale)
  let ldr = null;
  function ldrTarget(w, h) {
    if (ldr && ldr.width === w && ldr.height === h) return ldr;
    if (ldr) ldr.dispose();
    ldr = target(w, h, { type: THREE.UnsignedByteType });
    return ldr;
  }
  // The composite writes finished colours itself, so one program serves the screen and a target. three builds two when the
  // renderer's own output colours differ between them, and on Direct3D it is the longest build of the whole game: a change
  // from the cockpit's view to the T-cam would wait for it.
  function asWritten(draw) {
    const colours = R.outputColorSpace;
    R.outputColorSpace = THREE.LinearSRGBColorSpace;
    const result = draw();
    R.outputColorSpace = colours;
    return result;
  }
  const composite = to => asWritten(() => pass(compMat, to));

  // Sets the composite to a camera of the broadcast on the car (js/r3-onboardcam.js). The noise reduction of its link leaves
  // no noise, so the sensor's is not drawn
  function onboardCamera(view, w, h, moves, sunOn, linked) {
    const u = compMat.uniforms;
    OC.frame(view, w, h, moves, sunOn, Q.onboardK, linked);
    u.uNz.value.x = 0;
    u.uRain.value *= OC.K.drops;
    // (its own ghosts and the film on its cover stand in for those of the lens the other cameras share)
    u.uGn.value = 0;
    u.uFlK.value.z = 0;
    if (Q.halation) u.uHalT.value.fromArray(OC.K.glow).multiplyScalar(Q.camHal);
  }
  // (the link leaves no jagged edge either: no FXAA)
  function linkedPicture(w, h) {
    composite(ldrTarget(w, h));
    linkMat.uniforms.tSrc.value = ldr.texture;
    pass(linkMat, null);
  }

  let dirty = true;
  function init(renderer) { R = renderer; }
  function setSize(w, h) { if (w !== W || h !== H) { W = w; H = h; dirty = true; } }
  function setQuality(o) {
    const need = o.scale !== Q.scale || o.msaa !== Q.msaa || (o.taa != null && !!o.taa !== !!Q.taa);
    if (o.fxaa != null) o.fxaa = !!o.fxaa;
    const passes = fxaaOn != null && o.fxaa != null && o.fxaa !== Q.fxaa;
    Object.assign(Q, o);
    if (need) dirty = true;
    if (passes) precompile();
  }

  const prevVP = new THREE.Matrix4(), curVP = new THREE.Matrix4(), _pvp = new THREE.Matrix4(), SUN = new THREE.Vector3();
  let hadPrev = false, lastCam = null, lastMode = '', frame = 0, hi = 0, histOK = false;
  const lastPos = new THREE.Vector3(), lastDir = new THREE.Vector3(), _dir = new THREE.Vector3();
  const _proj = new THREE.Vector2(), _fw = new THREE.Vector3(), _su = new THREE.Vector2(); // (reused each frame: no garbage)

  // view: { exposure, sunDir (world), sunCol, dt }
  function render(scene, camera, view) {
    if (dirty || !RT.scene) { build(); dirty = false; hadPrev = false; histOK = false; }
    const w = RT.w, h = RT.h;
    camera.updateMatrixWorld();
    const taa = Q.taa && RT.taa.length > 0 && !taaMat.userData.broken;
    frame = (frame + 1) % 4096;
    if (F1.R3Shadow) F1.R3Shadow.U.r3ShFrame.value = taa ? frame % 64 : 0; // (the sun shadow's filter turns with TAA, before the scene is drawn)
    // a camera cut (a new TV camera, a replay jump) starts the history again
    _dir.set(0, 0, -1).applyQuaternion(camera.quaternion);
    // (a change of camera mode is a cut even when the new camera is close by: chase to T camera)
    const cut = !hadPrev || lastCam !== camera || camera.position.distanceToSquared(lastPos) > 144 || _dir.dot(lastDir) < 0.9 || (view.mode || '') !== lastMode;
    lastPos.copy(camera.position); lastDir.copy(_dir); lastMode = view.mode || '';
    // 1. scene in linear HDR (with TAA, from a camera moved by a fraction of a pixel: Halton 2,3)
    let jx = 0, jy = 0;
    const pe = camera.projectionMatrix.elements;
    if (taa) { const k = (frame % 8) + 1; jx = HALTON(k, 2) - 0.5; jy = HALTON(k, 3) - 0.5; pe[8] += 2 * jx / w; pe[9] += 2 * jy / h; }
    const wetOn = wetReady(scene); F1.R3S.U.uWetPost.value = wetOn ? 1 : 0; // (this picture's wet road gets its reflections from wetPass)
    R.setRenderTarget(RT.scene);
    R.render(scene, camera); F1.R3S.U.uWetPost.value = 0;
    if (taa) { pe[8] -= 2 * jx / w; pe[9] -= 2 * jy / h; }
    const logFar = revNear ? -revNear : Math.log2(camera.far + 1), proj = _proj.set(camera.projectionMatrix.elements[0], camera.projectionMatrix.elements[5]);
    const setDepth = m => { m.uniforms.tDepth.value = RT.scene.depthTexture; m.uniforms.uLogFar.value = logFar; m.uniforms.uProj.value.copy(proj); };
    let src = RT.scene.texture;
    // Smoke, dust and spray (view.fx, a scene of their own: js/render3d.js fx.layer) are drawn at half
    // size into a layer of their own, laid over the picture after the ambient occlusion, the cars' shade
    // on the road and the wet road's reflections: drawn into the scene, all of those were worked out
    // from the road's depth behind the spray and laid over it, so the dark under a car showed through
    // the mist. The scene's depth hides them behind the cars, softly where they meet the road.
    let fxOn = 0;
    if (view.fx) {
      FXU.tDepth.value = RT.scene.depthTexture; FXU.uLogFar.value = logFar; FXU.uProj.value.copy(proj); FXU.uFxRes.value.set(RT.fx.width, RT.fx.height);
      const a = R.getClearAlpha(); R.getClearColor(_cc);
      R.setRenderTarget(RT.fx); R.setClearColor(0x000000, 0); R.clear(true, false, false);
      const ac = R.autoClear; R.autoClear = false; R.render(view.fx, camera); R.autoClear = ac;
      R.setClearColor(_cc, a); fxOn = 1;
    }
    curVP.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    // the cars' screen motion, for TAA and motion blur
    // (not on the frame of a camera cut: the jump from the last camera's place read as a huge
    // movement and smeared the whole picture, the car's own bodywork included, for a frame)
    const moving = hadPrev && lastCam === camera && view.dt > 0 && !cut;
    let velTex = black;
    if (view.vel && (Q.motion && moving || taa && !cut)) { velocityPass(view.vel, camera); velTex = RT.vel.texture; }
    // wet road: the cars, scenery, lamps and spray in it, added before TAA (wetPass above; it also takes the
    // road's mark out of the alpha, which the composite reads as the share of direct light)
    let sunTex = RT.scene.texture;
    if (wetOn) { const t = wetPass(src, scene, camera, setDepth, proj, fxOn, w, h); if (t) src = sunTex = t; }
    // 2. temporal anti-aliasing
    if (taa) {
      const u = taaMat.uniforms, H0 = RT.taa[hi], H1 = RT.taa[1 - hi];
      setDepth(taaMat);
      u.tCur.value = src; u.tHist.value = H0.texture; u.tVel.value = velTex;
      u.uInvView.value.copy(camera.matrixWorld); u.uPrevVP.value.copy(prevVP);
      u.uTexel.value.set(1 / w, 1 / h); u.uJit.value.set(-jx / w, -jy / h);
      u.uReset.value = cut || !histOK ? 1 : 0; u.uStatic.value = view.staticNear || 0;
      pass(taaMat, H1);
      if (!taaMat.userData.broken) { src = H1.texture; hi = 1 - hi; histOK = true; }
    } else histOK = false;
    // 3. motion blur from camera movement
    if (Q.motion && moving) {
      setDepth(motionMat);
      motionMat.uniforms.tScene.value = src;
      motionMat.uniforms.tVel.value = velTex;
      motionMat.uniforms.uInvView.value.copy(camera.matrixWorld);
      motionMat.uniforms.uPrevVP.value.copy(prevVP);
      const sh = view.shutter != null ? view.shutter : Q.shutter, mu = motionMat.uniforms;
      mu.uScale.value = Math.min(1, sh / 360 / 60 / view.dt); // shutter angle, 180 degrees by default
      // (the camera's own motion blurs nothing in the cameras off the cars (tv, heli...): view.motionNear
      // 1e6 there, as before; on and behind a car it blurs everything but the car itself, view.focusBox)
      mu.uCamK.value = (view.motionNear || 0) > 1e5 ? 0 : 1;
      mu.uMaxLen.value = view.blurMax != null ? view.blurMax : 0.06; mu.uRes.value.set(w, h);
      const perFiftieth = 0.02 / view.dt / Math.max(1e-4, mu.uScale.value);
      mu.uPace.value.set(perFiftieth * w / h, perFiftieth);
      const fb = view.focusBox;
      if (fb && fb.mw) { mu.uFocOn.value = 1; mu.uFocInv.value.copy(fb.mw).invert().multiply(camera.matrixWorld); mu.uFocMin.value.copy(fb.min); mu.uFocMax.value.copy(fb.max); } else mu.uFocOn.value = 0;
      // the wheels: the angle each turns while the shutter is open (shutter angle of a 60 Hz frame)
      { const W = view.wheels || [], u = motionMat.uniforms, n = Q.wheelBlur === false ? 0 : Math.min(8, W.length), open = sh / 360 / 60;
        for (let i = 0; i < n; i++) { const w = W[i]; u.uWh.value[i].set(w.c.x, w.c.y, w.c.z, w.r); u.uWa.value[i].set(w.ax.x, w.ax.y, w.ax.z, Math.max(-3, Math.min(3, w.w * open))); }
        u.uWn.value = n; u.uVP.value.copy(curVP); }
      pass(motionMat, RT.motion);
      src = RT.motion.texture;
    }
    const prevForAO = _pvp.copy(prevVP);
    prevVP.copy(curVP); hadPrev = true; lastCam = camera;
    if (view.vel) storeMovers(view.vel.meshes);
    // 3. ambient obscurance
    let ao = white;
    // (the pass runs only with screen-space AO on: with it off, ao stays white)
    if (Q.ssao && !ssaoMat.userData.broken && !blurAOMat.userData.broken) {
      // start from "nothing occluded": should the pass not run (a shader this GPU will not
      // compile) the scene keeps its sky light instead of going black
      clearTo(RT.ao, 0xffffff); clearTo(RT.ao2, 0xffffff);
      setDepth(ssaoMat);
      ssaoMat.uniforms.uTexel.value.set(1 / w, 1 / h);
      ssaoMat.uniforms.uFar.value = camera.far;
      // (all the samples, TAA or not: 60% of them, blended over time, left visible grain on the road)
      ssaoMat.uniforms.uSamples.value = Q.aoSamples;
      ssaoMat.uniforms.uFrame.value = taa ? frame % 64 : 0;
      ssaoMat.uniforms.uInvView.value.copy(camera.matrixWorld);
      pass(ssaoMat, RT.ao);
      setDepth(blurAOMat);
      blurAOMat.uniforms.tAO.value = RT.ao.texture; blurAOMat.uniforms.uDir.value.set(2 / w, 0); pass(blurAOMat, RT.ao2);
      blurAOMat.uniforms.tAO.value = RT.ao2.texture; blurAOMat.uniforms.uDir.value.set(0, 2 / h); pass(blurAOMat, RT.ao);
      ao = ssaoMat.userData.broken || blurAOMat.userData.broken ? white : RT.ao.texture;
      if (taa && Q.ssao && ao !== white && !aoTMat.userData.broken) {
        const A0 = RT.aoH[(frame & 1) ^ 1], A1 = RT.aoH[frame & 1], u = aoTMat.uniforms;
        setDepth(aoTMat);
        u.tAO.value = RT.ao.texture; u.tHist.value = A0.texture; u.uInvView.value.copy(camera.matrixWorld); u.uPrevVP.value.copy(prevForAO);
        u.uTexel.value.set(2 / w, 2 / h); u.uReset.value = cut ? 1 : 0;
        pass(aoTMat, A1);
        if (!aoTMat.userData.broken) ao = A1.texture;
        if (G.__aoProbe) aoProbe(RT.ao, A1);
      }
    }
    // 4. bloom
    let bloom = black, hal = black;
    if (Q.bloom) {
      const B = RT.bloom;
      preMat.uniforms.tSrc.value = src; preMat.uniforms.uTexel.value.set(1 / w, 1 / h);
      preMat.uniforms.uThresh.value = 1.6 / view.exposure;
      pass(preMat, B[0]);
      for (let k = 1; k < B.length; k++) { downMat.uniforms.tSrc.value = B[k - 1].texture; downMat.uniforms.uTexel.value.set(1 / B[k - 1].width, 1 / B[k - 1].height); pass(downMat, B[k]); }
      // (the camera: the highlights at quarter size, before the upsample adds the wide levels in)
      if (Q.halation) { const hu = halCopyMat.uniforms; hu.tB0.value = B[0].texture; hu.tB1.value = B[1].texture; hu.tB2.value = B[2].texture; pass(halCopyMat, RT.hal); hal = RT.hal.texture; }
      R.autoClear = false;
      for (let k = B.length - 1; k > 0; k--) { upMat.uniforms.tSrc.value = B[k].texture; upMat.uniforms.uTexel.value.set(1 / B[k].width, 1 / B[k].height); pass(upMat, B[k - 1]); }
      R.autoClear = true;
      bloom = B[0].texture;
    }
    // 5. sun shafts when the sun is in front of the camera
    let shaft = black, shaftK = 0;
    if (Q.shafts && view.sunDir) {
      SUN.copy(view.sunDir).multiplyScalar(5000).add(camera.position).project(camera);
      const facing = _fw.set(0, 0, -1).applyQuaternion(camera.quaternion).dot(view.sunDir);
      if (SUN.z < 1 && facing > 0.1) {
        const su = _su.set(SUN.x * 0.5 + 0.5, SUN.y * 0.5 + 0.5);
        shaftK = Math.min(1, (facing - 0.1) * 2) * (1 - Math.min(1, Math.max(0, Math.max(Math.abs(SUN.x), Math.abs(SUN.y)) - 1) * 2));
        if (shaftK > 0.01) {
          setDepth(shaftMaskMat);
          shaftMaskMat.uniforms.tScene.value = src; shaftMaskMat.uniforms.uSun.value.copy(su);
          shaftMaskMat.uniforms.uFar.value = camera.far; shaftMaskMat.uniforms.uAspect.value = w / h;
          pass(shaftMaskMat, RT.shaftA);
          shaftBlurMat.uniforms.uSun.value.copy(su);
          shaftBlurMat.uniforms.tSrc.value = RT.shaftA.texture; shaftBlurMat.uniforms.uStep.value = 1; pass(shaftBlurMat, RT.shaftB);
          shaftBlurMat.uniforms.tSrc.value = RT.shaftB.texture; shaftBlurMat.uniforms.uStep.value = 0.35; pass(shaftBlurMat, RT.shaftA);
          shaft = RT.shaftA.texture;
        }
      }
    }
    // 5a. the sun's glare: where it is on the screen, and how much of it shows
    let sunOn = 0, sunIn = true;
    const film = Q.onboardCam !== 'clean' && !linkMat.userData.broken && OC.films(view.mode);
    const reach = film ? OC.SUN_REACH : 1.1;
    if (!film) OC.still();
    if (Q.flare && view.sunDir && !sunVisMat.userData.broken) {
      SUN.copy(view.sunDir).multiplyScalar(5000).add(camera.position).project(camera);
      const facing = _fw.set(0, 0, -1).applyQuaternion(camera.quaternion).dot(view.sunDir);
      if (SUN.z < 1 && facing > 0.1 && Math.abs(SUN.x) < reach && Math.abs(SUN.y) < reach) {
        _su.set(SUN.x * 0.5 + 0.5, SUN.y * 0.5 + 0.5);
        setDepth(sunVisMat);
        sunVisMat.uniforms.tScene.value = src; sunVisMat.uniforms.uSun.value.copy(_su); sunVisMat.uniforms.uFar.value = camera.far; sunVisMat.uniforms.uAsp.value = w / h;
        sunVisMat.uniforms.tSun.value = sunTex;
        sunVisMat.uniforms.uOwnCar.value = film ? 1 : 0;
        pass(sunVisMat, RT.sunv);
        if (!sunVisMat.userData.broken) { sunOn = Math.min(1, (facing - 0.1) * 4); compMat.uniforms.uSunUV.value.copy(_su); }
        const out = Math.max(Math.abs(SUN.x), Math.abs(SUN.y));
        sunIn = out < 1.1;
        if (!sunIn) sunOn *= 1 - (out - 1.1) / (reach - 1.1);
      }
    }
    // 5b. auto exposure: measure, then ease the stored multiplier toward the target
    let aeOn = 0;
    // (not from half a picture: its pixel went to 0, and the race faded up from black over three seconds)
    if (Q.autoExp > 0 && RT.ae && !aeMat.userData.broken && !F1.R3FirstUse.partial()) {
      const a = aeMat.uniforms, speed = Q.aeSnap ? 1 : view.dt > 0 ? 1 - Math.exp(-Math.min(view.dt, 0.1) * Q.aeSpeed) : 0; // (aeSnap: a still-frame tool, E:/f1/env/studio, settles the meter at once on a paused race)
      a.tScene.value = src; a.tPrev.value = RT.ae[aeI].texture; a.uKey.value = Q.aeKey * aeNightK; a.uMin.value = Q.aeMin * aeNightK * (1 - aeNightW) + aeNightMin * aeNightW; a.uMax.value = Math.max(Q.aeMax * aeNightMax, a.uMin.value);
      a.uServo.value.set(film ? Math.min(view.dt, 0.05) : 0, OC.K.iris);
      a.uRate.value = speed; a.uBase.value = view.exposure; a.uCenter.value = Q.aeCenter; a.uSkyW.value = Q.aeSky; a.tSunV.value = RT.sunv ? RT.sunv.texture : null; a.uSunAE.value = RT.sunv && sunIn ? sunOn * Q.aeSun : 0;
      // (every camera measures the circuit and holds the sky, as the car's own do: following a car, the meter read its dark
      // tail and tyres, opened up, and a noon road came out half again brighter than from the T-cam at the same spot,
      // under a white sky)
      const onb = ONBOARD_AE.includes(view.mode); a.uNear.value = onb ? Q.aeNear : Q.aeNear * 2; a.uSkyKey.value = Q.aeSkyKey * skyHoldK; setDepth(aeMat);
      { const ww = 1 - Math.exp(-WET.mm / 0.4), wk = WET.k > 0.03 ? Math.min(1, ww / 0.6) : 0, wd = 1 - Math.min(0.8, F1.R3S.WET_ALB * F1.R3S.U.uWetDark.value.x) * wk * wk * (3 - 2 * wk);
        a.tMark.value = RT.scene.texture; a.uWetDry.value = 1 / Math.max(0.2, wd); }
      pass(aeMat, RT.ae[1 - aeI]); aeI = 1 - aeI; aeOn = Math.min(1, Q.autoExp);
    }
    // 6. composite to the canvas
    const u = compMat.uniforms;
    u.tAE.value = RT.ae ? RT.ae[aeI].texture : null; u.uAE.value = aeOn;
    setDepth(compMat); u.uAOSize.value.set(RT.ao.width, RT.ao.height);
    u.tFx.value = fxOn ? RT.fx.texture : black; u.uFxOn.value = fxOn;
    u.tScene.value = src; u.tAO.value = ao; u.tBloom.value = bloom; u.tShaft.value = shaft; u.tSun.value = sunTex;
    u.uDbg.value = G.__postDbg || 0; u.uInvView.value.copy(camera.matrixWorld);
    // lens rain: only cameras on or behind a car get drops on their lens (not the TV cameras)
    u.uRain.value = Q.lensRain === false ? 0 : (view.lensRain || 0); u.uRainV.value = view.speed || 0;
    u.uSharp.value = taa ? (G.__taaSharp != null ? G.__taaSharp : 0.22) : 0; u.uSrcTexel.value.set(1 / w, 1 / h);
    u.uExposure.value = view.exposure; u.uAO.value = Q.ssao ? Q.aoK * (view.aoK != null ? view.aoK : 1) : 0; u.uBloom.value = Q.bloom ? Q.bloomK * (view.bloomK != null ? view.bloomK : 1) : 0;
    u.uShaft.value = shaftK * Q.shaftK * (view.shaftK != null ? view.shaftK : 1); if (view.sunCol) u.uShaftCol.value.copy(view.sunCol);
    u.uGrain.value = view.dt > 0 && Q.grain ? 1 : 0; // no grain on the frozen frame behind the pause menu
    { const gr = view.grade || [0, 1, 0]; u.uGrade.value.set(gr[0], gr[1], gr[2]); }
    u.uLens.value = Q.lens ? 1 : 0; u.uTime.value = performance.now() / 1000; u.uTone.value = (view.tone || Q.tone) === 'aces' ? 1 : 0; u.uAgxK.value = Q.agxK || 0;
    u.uRes.value.set(R.domElement.width, R.domElement.height);
    // the camera: distortion by the kind of camera (TV cameras are long lenses: none), halation,
    // ghosts, the sun's glare and the sensor's noise
    const cam = (G.__camKind && CAMS[G.__camKind]) || camOf(view.mode || ''), lens = Q.lensDist && cam.lens ? LENSES[cam.lens] : null;
    if (lens) {
      // the picture: the sensor's full width, cropped to the screen's shape (or its full height, on a narrower screen)
      const asp = R.domElement.width / R.domElement.height, hx = asp >= lens.as ? lens.as : asp, hy = asp >= lens.as ? lens.as / asp : 1;
      const k = Q.camDist, a = lens.d[0] * k, b = lens.d[1] * k, c0 = lens.d[2] * k, rc = Math.hypot(hx, hy);
      const fr = r => r * (((a * r + b) * r + c0) * r + 1 - a - b - c0);
      u.uLfA.value.set(a, b, c0, fr(rc) / rc); u.uLfS.value.set(hx, hy, 1 / Math.hypot(lens.as, 1), 1);
      const t = Q.camTca; u.uTca.value.set(1 + (lens.t[0] - 1) * t, lens.t[1] * t, 1 + (lens.t[2] - 1) * t, lens.t[3] * t);
      u.uVig.value.set(lens.v[0], lens.v[1], lens.v[2], Q.camVig);
    } else u.uLfS.value.w = 0;
    u.tHal.value = hal; u.uHalT.value.set(Q.camHalR, Q.camHalG, Q.camHalB).multiplyScalar(Q.halation && hal !== black ? Q.camHal : 0);
    { const m = view.mode || '', on = Q.camGrad > 0 && (m === 'tcam' || m === 'nose' || m === 'side' || G.__camKind === 'onboard'); u.uGrad.value.set(on ? 1 : 0, Math.pow(2, -Q.camGrad), 0.5, 0.92); }
    u.tSunV.value = RT.sunv.texture; u.uSunOn.value = sunOn; if (view.sunCol) u.uSunC.value.copy(view.sunCol);
    if (sunOn > 0) {
      // the flare of this camera's lens (the tables are typed arrays: three sends them as they are)
      const fl = flareOf(cam.flare), bl = cam.blades != null ? cam.blades : fl.blades, rd = cam.blades != null ? 0 : fl.round;
      u.uGh.value = fl.gh; u.uGc.value = fl.gc; u.uGs.value = fl.gs; u.uGn.value = fl.n; u.uTanH.value = Math.tan(camera.fov * Math.PI / 360) / (camera.zoom || 1);
      u.uIris.value.set(bl, rd, Q.camStarRot, 0);
      u.uStarK.value.set(bl < 1 ? 0 : bl % 2 ? bl : bl / 2, Q.camStar * (1 - rd) * (cam.star != null ? cam.star : 1), Q.camStarLen * 0.1, Q.camVeil);
      u.uFlK.value.set(Q.camGhost, Q.camCore, Q.camDirt * cam.dirt, Q.camSunRatio * 6.8e-5);
    }
    u.uNz.value.set(Q.camNoiseShot * cam.iso / Math.min(CAM_OPEN, Math.max(1, view.exposure / NOON_EXP)), Q.camNoiseRead, Q.camNoiseWhite, cam.bayer); u.uFrameN.value = frame;
    const cw = R.domElement.width, ch = R.domElement.height;
    // (the link wipes out what moves: without the motion pass, on Medium, there is nothing for it to go by)
    const linked = film && Q.motion && !motionMat.userData.broken;
    if (film) onboardCamera(view, cw, ch, linked && moving, sunOn, linked);
    if (linked) {
      linkedPicture(cw, ch);
      return;
    }
    // 7. FXAA on the finished picture (the composite then draws into an 8-bit target, without grain)
    if ((fxaaOn == null ? Q.fxaa : fxaaOn) && !fxaaMat.userData.broken) {
      const grain = u.uGrain.value; u.uGrain.value = 0;
      composite(ldrTarget(cw, ch));
      const f = fxaaMat.uniforms;
      f.tSrc.value = ldr.texture; f.uTexel.value.set(1 / cw, 1 / ch); f.uGrain.value = grain; f.uLens.value = u.uLens.value; f.uTime.value = u.uTime.value; f.uRes.value.set(cw, ch);
      pass(fxaaMat, null);
      if (fxaaMat.userData.broken) { u.uGrain.value = grain; composite(null); } // (a GPU that cannot compile it: the picture as before)
    } else composite(null);
  }

  // Hands these passes to the browser to build, for the target they will draw into (null: the screen, whose colours are
  // written another way, so it is another program), and returns their programs.
  function compileFor(mats, target) {
    const sc = new THREE.Scene(), g = new THREE.PlaneGeometry(2, 2), prev = R.getRenderTarget();
    for (const m of mats) sc.add(new THREE.Mesh(g, m));
    R.setRenderTarget(target);
    try { R.compile(sc, quadCam); } catch (e) { /* built when first drawn */ }
    R.setRenderTarget(prev);
    g.dispose();
    return mats.map(m => R.properties.get(m).currentProgram).filter(Boolean);
  }
  // Whether the picture is drawn with FXAA (null: the passes were not built ahead yet). A change in the settings waits here
  // until its pass is built.
  let fxaaOn = null;
  // Compile the passes' shaders in the background before the first frame (see R3.precompile). The last ones write to the
  // screen. Until 2026-12-26 they were built for a target like the others: a program nothing ever drew with, so the browser
  // did not keep it and every start waited for it anew, and the one needed was built on the first frame.
  async function precompile() {
    if (!R || !R.compileAsync) return;
    const fxaa = Q.fxaa && !fxaaMat.userData.broken, toScreen = fxaa ? [fxaaMat, linkMat] : [linkMat];
    const rt = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType });
    const toTargets = ALL.filter(m => m !== compMat && m !== fxaaMat && m !== linkMat);
    const programs = compileFor(toTargets, rt).concat(compileFor(toScreen, null), asWritten(() => compileFor([compMat], null)));
    rt.dispose();
    while (programs.some(p => !p.isReady())) await F1.U.wait(10);
    if (fxaa === Q.fxaa) fxaaOn = fxaa;
  }
  // which passes this GPU could not compile (switched off), for the graphics report
  function status() { const b = ALL.filter(m => m.userData.broken).length; return { on: Q.on, ssao: Q.ssao && !ssaoMat.userData.broken, taa: Q.taa && !taaMat.userData.broken, fxaa: Q.fxaa && !fxaaMat.userData.broken, wet: WET.k, lensRain: +compMat.uniforms.uRain.value.toFixed(2), brokenPasses: b }; }
  // Regression probe for the pale outline round a car against its shadow (tools/halocheck.py):
  // with window.__aoProbe set, each frame compares the occlusion carried over from earlier frames
  // with this frame's own, over the lower part of the screen (the road). A carried-over value far
  // brighter than this frame's is a car's unshadowed value left on the road beside it.
  // window.__aoProbeOut collects [share of such pixels, pixels looked at] per frame.
  // (half-float targets cannot be read back everywhere: each is copied into an 8-bit one first)
  const _rd = {}, copyMat = mk('varying vec2 vUv; uniform sampler2D tSrc; void main(){ gl_FragColor = vec4(texture2D(tSrc, vUv).r, 0.0, 0.0, 1.0); }', { tSrc: { value: null } });
  function readR(rt) {
    const w = rt.width, h = rt.height, k = w + 'x' + h;
    const tmp = _rd[k] || (_rd[k] = { t: target(w, h, { type: THREE.UnsignedByteType, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter }), b: new Uint8Array(w * h * 4) });
    copyMat.uniforms.tSrc.value = rt.texture; pass(copyMat, tmp.t);
    R.readRenderTargetPixels(tmp.t, 0, 0, w, h, tmp.b);
    const out = new Float32Array(w * h);
    for (let i = 0; i < out.length; i++) out[i] = tmp.b[i * 4] / 255;
    return out;
  }
  function aoProbe(cur, hist) {
    const c = readR(cur), t = readR(hist), w = cur.width, h = cur.height;
    let bad = 0, n = 0, sc = 0, st = 0;
    for (let y = 0; y < Math.floor(h * 0.6); y++) for (let x = 0; x < w; x++) { const i = y * w + x; n++; sc += c[i]; st += t[i]; if (t[i] - c[i] > 0.3) bad++; }
    // (the mean of each, so the check can tell a failed read, all zeros, from a clean frame)
    (G.__aoProbeOut || (G.__aoProbeOut = [])).push([bad / n, n, sc / n, st / n]);
  }
  // how wet the road is (0..1) and where the road is (see wetMask in js/render3d.js)
  // (base: what the film mirrors beyond the screen, js/render3d.js: the live cube LP, the sky probe's level, the horizon map)
  function setWet(k, mask, mm, line, rain, base) { WET.k = k; WET.base = base || null; WET.mask = mask || null; WET.mm = mm != null ? mm : k * 2.3; WET.line = line != null ? line : 1; WET.rain = rain || 0; }
  // (the F1 25/26 look's values, and the night's share: the warmth is a daylight white balance, so it fades as the
  // floodlights take over, whose own colour the night grade sets)
  const look = [0, 0, 1, 0];
  // ---------- the grade without the post stack ----------
  // With post off (Low and below) there is no composite to grade the picture in, and it went out through three's plain ACES
  // curve: pale, cool and flat beside the other presets. The composite's curve and grade are three's custom tone mapping
  // here, so each material applies them as it draws, with no pass and no target of its own. Not in it: what needs the
  // finished picture (bloom, shade, distortion, metering). Its values are the composite's own uniforms, handed to every program as
  // it comes up; a program drawn before that has the defaults written into it.
  const GV = { a: new THREE.Vector4(), b: new THREE.Vector4(), c: new THREE.Vector4(), s: 1, v: 1, last: '' };
  // (the lens's light falling off toward the corners, lensVig above, does not need it: a few sums a pixel in each material.
  // Without it Low's corners stood up to twice as light as High's, and with them the road beside the car, the wall and the
  // trees overhead. VG: from gl_FragCoord to the sensor, VK: the lens's three terms times the share left of them)
  const VG = new THREE.Vector4(), VK = new THREE.Vector3();
  const VIG = 'uniform vec4 r3Vg; uniform vec3 r3Vk;\nfloat r3Vig() { vec2 p = gl_FragCoord.xy * r3Vg.xy - r3Vg.zw; float d = dot(p, p); return max(1.0 + d * (r3Vk.x + d * (r3Vk.y + d * r3Vk.z)), 0.0); }\n';
  function vigVals(renderer, mode) {
    const cam = (G.__camKind && CAMS[G.__camKind]) || camOf(mode || ''), L = Q.lensDist && cam.lens ? LENSES[cam.lens] : null, w = renderer.domElement.width, h = renderer.domElement.height;
    if (!L || !w || !h) { VG.set(0, 0, 0, 0); VK.set(0, 0, 0); return; }
    const asp = w / h, z = 1 / Math.hypot(L.as, 1), x = z * (asp >= L.as ? L.as : asp), y = z * (asp >= L.as ? L.as / asp : 1);
    VG.set(2 * x / w, 2 * y / h, x, y); VK.set(L.v[0], L.v[1], L.v[2]).multiplyScalar(Q.camVig);
  }
  const f4 = v => 'vec4(' + v.toArray().map(x => x.toFixed(4)).join(', ') + ')';
  function gradeVals(satG, curve) {
    const u = compMat.uniforms, w = u.uWxWB.value;
    GV.a.set(satG, curve, u.uContrast.value, u.uPivot.value); GV.b.set(w.x, w.y, w.z, u.uLook.value.y); GV.c.copy(u.uLumSat.value); GV.s = u.uLook.value.z;
  }
  // what the meter would add to the exposure (aeMat), for the frame it does not measure: its own readings by the brightness it
  // aims for (aeNightK: 1 a clear noon, 0.9 a low sun or rain, 0.8 floodlights, 0.6 just after sunset), averaged over
  // Varenna and Kestrel, 2026-12-22, at the panel's strength
  const AE_K = [[0.59, 0.98], [0.8, 1.35], [0.9, 1.2], [1, 2]];
  const AE_CLOUD = 1.9, AE_LAMPS = 0.82, AE_DAY = 0.86;
  function gradeAe() {
    let m = AE_K[0][1];
    for (let i = 1; i < AE_K.length; i++) { const a = AE_K[i - 1], b = AE_K[i]; if (aeNightK > a[0]) m = a[1] + (b[1] - a[1]) * Math.min(1, (aeNightK - a[0]) / (b[0] - a[0])); }
    // (under cloud the meter opens further than at a low sun with as much light on the road: no part of the picture stands in
    // the sun. By floodlight, under AE_LAMPS, the cloud says nothing)
    const day = Math.min(1, Math.max(0, (aeNightK - AE_LAMPS) / (AE_DAY - AE_LAMPS)));
    m += (AE_CLOUD - m) * day * F1.R3S.U.uSkyGrey.value;
    return 1 + Math.min(1, Math.max(0, Q.autoExp)) * (m - 1);
  }
  let gradeIn = false;
  function gradeInit() {
    const C = THREE.ShaderChunk, was = 'vec3 CustomToneMapping( vec3 color ) { return color; }';
    if (gradeIn || !C.tonemapping_pars_fragment.includes(was)) return;
    gradeIn = true; gradeVals(2.1, 0.1);
    C.tonemapping_pars_fragment = C.tonemapping_pars_fragment.replace(was, () => [
      VIG + 'uniform vec4 r3Ga; uniform vec4 r3Gb; uniform vec4 r3Gc; uniform float r3Gs;',
      'vec3 CustomToneMapping(vec3 c) {',
      '  bool on = r3Ga.z > 0.0; vec4 a = on ? r3Ga : ' + f4(GV.a) + ', b = on ? r3Gb : ' + f4(GV.b) + ', l = on ? r3Gc : ' + f4(GV.c) + ';',
      '  c = max(c, vec3(0.0)) * toneMappingExposure * r3Vig() * b.rgb;',
      '#ifdef R3_SKY',
      '  { float sl = dot(c, vec3(0.2126, 0.7152, 0.0722)); c = max(sl + (on ? r3Gs : ' + GV.s.toFixed(4) + ') * (c - sl), 0.0); }',
      '#endif',
      '  const mat3 mi = mat3(vec3(0.59719, 0.07600, 0.02840), vec3(0.35458, 0.90834, 0.13383), vec3(0.04823, 0.01566, 0.83777)), mo = mat3(vec3(1.60475, -0.10208, -0.00327), vec3(-0.53108, 1.10813, -0.07276), vec3(-0.07367, -0.00605, 1.07602));',
      '  c = mi * (c / 0.6); c = clamp(mo * (c * (c + 0.25) / (c * (c + 0.4329510) + 0.5728)), 0.0, 1.0);',
      // (from here line for line the composite's: saturation held inside the gamut, contrast, curve, highlights, split tone,
      // the colour lost in the dark)
      '  float gL = dot(c, vec3(0.2126, 0.7152, 0.0722)), mn = min(c.r, min(c.g, c.b)), sg = a.x;',
      '  if (sg > 1.0) { float hd = max(0.9 * gL / max(gL - mn, 1e-5) - 1.0, 1e-4), k = sg - 1.0, k2 = k * k, h2 = hd * hd; sg = 1.0 + k * hd / sqrt(sqrt(k2 * k2 + h2 * h2)); }',
      '  c = max(gL + sg * (c - gL), 0.0);',
      '  c = mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c));',
      '  c = clamp((c - a.w) * a.z + a.w, 0.0, 1.0);',
      '  c = mix(c, c * c * (3.0 - 2.0 * c), a.y);',
      '  c += b.w * smoothstep(0.7, 1.0, c) * (1.0 - c);',
      '  float sL = dot(c, vec3(0.2126, 0.7152, 0.0722)); c += vec3(0.016, 0.006, -0.014) * smoothstep(0.45, 0.95, sL) + vec3(-0.01, -0.003, 0.012) * (1.0 - smoothstep(0.05, 0.4, sL)) * smoothstep(0.0, 0.05, sL);',
      '  float lL = dot(c, vec3(0.2126, 0.7152, 0.0722)), lw = 1.0 - smoothstep(0.0, max(l.y, 0.001), lL);',
      '  c = clamp(lL + (1.0 - l.x * lw * (2.0 - lw)) * (1.0 - l.z * smoothstep(l.w, 1.0, lL)) * (c - lL), 0.0, 1.0);',
      // (back to linear light: three writes the display values itself)
      '  return mix(c / 12.92, pow((c + 0.055) / 1.055, vec3(2.4)), step(0.04045, c));',
      '}'].join('\n'));
    // Haze lies between the eye and the thing seen, so it goes on before the camera's curve. three adds it after, to the
    // finished display values: with post off a wet or misty distance stood clear and too dark.
    for (const k in THREE.ShaderLib) {
      const L = THREE.ShaderLib[k], T = '#include <tonemapping_fragment>', CS = '#include <colorspace_fragment>', F = '#include <fog_fragment>', s = L.fragmentShader;
      if (s && s.includes(T) && s.includes(CS) && s.indexOf(F) > s.indexOf(T)) L.fragmentShader = s.replace(T, '').replace(CS, '').replace(F, F + '\n' + T + '\n' + CS);
    }
    // (the photographed sky's own saturation, uLook.z: known by its material here, by the empty depth in the composite)
    for (const k of ['background', 'backgroundCube']) THREE.ShaderLib[k].fragmentShader = '#define R3_SKY\n' + THREE.ShaderLib[k].fragmentShader;
    // (the glow round the sun, added to the photo's light before the camera's curve. With post on it is a sphere of its own laid
    // over the sky in the scene's light, js/render3d.js sunGlow; drawn to the screen that sphere added two finished pictures: a
    // pale patch with a hard edge 60 degrees from the sun)
    { const L = THREE.ShaderLib.backgroundCube, a = 'texColor.rgb *= backgroundIntensity;'; if (L.fragmentShader.includes(a)) L.fragmentShader = L.fragmentShader.replace('void main() {', '#ifdef TONE_MAPPING\nuniform vec3 r3Wd; uniform vec3 r3Wc;\n#endif\nvoid main() {').replace(a, a + '\n#ifdef TONE_MAPPING\n\tif (r3Wc.g > 0.0) texColor.rgb += r3Wc * max(exp(-3.0 * acos(clamp(dot(normalize(vWorldDirection), r3Wd), -1.0, 1.0))) - 0.0432, 0.0);\n#endif'); }
  }
  gradeInit();
  // The same grade as a table, for the light materials of Low and below (js/r3-shaders.js R3_LITE): what the lines above make of
  // a colour, in display values, at 32 steps a channel spaced as x = sqrt(c / (c + k)), blended between by the texture filter.
  // Nine powers and two matrices a pixel became one read. It follows GV: a new table is worked out an eighth a frame and shown
  // when it is whole.
  const LUT_N = 32, LUT = { value: null, n: LUT_N, k: 0.6, key: '', z: -1 };
  const lutCol = (r, g, b, A, B, L, out, o) => {
    const ss = (e0, e1, x) => { const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0))); return t * t * (3 - 2 * t); }, cl = x => Math.min(1, Math.max(0, x)), Y = c => c[0] * 0.2126 + c[1] * 0.7152 + c[2] * 0.0722;
    r *= B.x / 0.6; g *= B.y / 0.6; b *= B.z / 0.6;
    const c = [0.59719 * r + 0.35458 * g + 0.04823 * b, 0.076 * r + 0.90834 * g + 0.01566 * b, 0.0284 * r + 0.13383 * g + 0.83777 * b].map(x => x * (x + 0.25) / (x * (x + 0.432951) + 0.5728));
    let q = [1.60475 * c[0] - 0.53108 * c[1] - 0.07367 * c[2], -0.10208 * c[0] + 1.10813 * c[1] - 0.00605 * c[2], -0.00327 * c[0] - 0.07276 * c[1] + 1.07602 * c[2]].map(cl);
    const gL = Y(q), mn = Math.min(q[0], q[1], q[2]); let sg = A.x;
    if (sg > 1) { const hd = Math.max(0.9 * gL / Math.max(gL - mn, 1e-5) - 1, 1e-4), k = sg - 1; sg = 1 + k * hd / Math.sqrt(Math.sqrt(k ** 4 + hd ** 4)); }
    q = q.map(x => { x = Math.max(gL + sg * (x - gL), 0); x = x < 0.0031308 ? x * 12.92 : 1.055 * Math.pow(x, 1 / 2.4) - 0.055; x = cl((x - A.w) * A.z + A.w); x += (x * x * (3 - 2 * x) - x) * A.y; return x + B.w * ss(0.7, 1, x) * (1 - x); });
    const sL = Y(q), hi = ss(0.45, 0.95, sL), lo = (1 - ss(0.05, 0.4, sL)) * ss(0, 0.05, sL);
    q[0] += 0.016 * hi - 0.01 * lo; q[1] += 0.006 * hi - 0.003 * lo; q[2] += -0.014 * hi + 0.012 * lo;
    const lL = Y(q), lw = 1 - ss(0, Math.max(L.y, 0.001), lL), f = (1 - L.x * lw * (2 - lw)) * (1 - L.z * ss(L.w, 1, lL));
    for (let i = 0; i < 3; i++) out[o + i] = cl(lL + f * (q[i] - lL)) * 1023 + 0.5;
  };
  // (10 bits a channel: 8 band in a clear sky, half floats are twice the read)
  let lutBuf = null;
  function gradeTable(all) {
    if (!LUT.value) {
      const t = new THREE.Data3DTexture(new Uint32Array(LUT_N ** 3), LUT_N, LUT_N, LUT_N);
      t.format = THREE.RGBAFormat; t.type = 'UNSIGNED_INT_2_10_10_10_REV'; t.internalFormat = 'RGB10_A2'; t.minFilter = t.magFilter = THREE.LinearFilter; t.unpackAlignment = 4; t.generateMipmaps = false; // (three takes a packed type by its WebGL name)
      LUT.value = t; all = true;
    }
    if (LUT.z < 0) { if (LUT.key === GV.last && !all) return; LUT.key = GV.last; LUT.z = 0; LUT.v = [GV.a.clone(), GV.b.clone(), GV.c.clone()]; }
    if (!lutBuf) { lutBuf = new Uint32Array(LUT_N ** 3); LUT.x = Float32Array.from({ length: LUT_N }, (_, i) => { const x = Math.min(i / (LUT_N - 1), 0.9995); return LUT.k * x * x / (1 - x * x); }); }
    const N = LUT_N, x = LUT.x, end = all ? N : Math.min(N, LUT.z + 4), o = [0, 0, 0];
    for (let z = LUT.z; z < end; z++) for (let y = 0; y < N; y++) for (let i = 0; i < N; i++) { lutCol(x[i], x[y], x[z], LUT.v[0], LUT.v[1], LUT.v[2], o, 0); lutBuf[(z * N + y) * N + i] = ((o[0] | 0) | (o[1] | 0) << 10 | (o[2] | 0) << 20 | 3 << 30) >>> 0; }
    LUT.z = end;
    if (end >= N) { LUT.value.image.data.set(lutBuf); LUT.value.needsUpdate = true; LUT.z = -1; }
  }
  gradeTable(true);
  // before a frame without post: the values, to each program that has not had them (and is ready: asking sooner waits for it)
  const _gdone = new WeakMap(), SG = { d: new THREE.Vector3(0, 1, 0), c: new THREE.Color(0, 0, 0) };
  function gradeFrame(renderer, g, mode) {
    gradeVals(g[1], g[0]); vigVals(renderer, mode);
    const lut = [GV.a, GV.b, GV.c].map(v => v.x.toFixed(4) + v.y.toFixed(4) + v.z.toFixed(4) + v.w.toFixed(4)).join() + GV.s.toFixed(4), key = lut + [SG.d.x, SG.d.y, SG.d.z, SG.c.r, SG.c.g, SG.c.b].map(v => v.toPrecision(4)).join() + VG.toArray().join() + VK.toArray().join();
    if (key !== GV.key) { GV.last = lut; GV.key = key; GV.v++; }
    if (F1.R3S && F1.R3S.lite.on) gradeTable();
    const gl = renderer.getContext(), P = renderer.info.programs;
    for (let i = 0; i < P.length; i++) {
      const p = P[i]; if (_gdone.get(p) === GV.v || !p.program || !p.isReady()) continue;
      _gdone.set(p, GV.v);
      const U = p.getUniforms(); if (!U.map.r3Ga && !U.map.r3Vg) continue;
      renderer.state.useProgram(p.program);
      if (U.map.r3Vg) { U.setValue(gl, 'r3Vg', VG); U.setValue(gl, 'r3Vk', VK); } if (!U.map.r3Ga) continue;
      U.setValue(gl, 'r3Ga', GV.a); U.setValue(gl, 'r3Gb', GV.b); U.setValue(gl, 'r3Gc', GV.c); if (U.map.r3Gs) U.setValue(gl, 'r3Gs', GV.s); if (U.map.r3Wc) { U.setValue(gl, 'r3Wd', SG.d); U.setValue(gl, 'r3Wc', SG.c); }
    }
  }
  // the sun's warmth (uLook.x) on the sun's own light, for that frame: k multiplies its colour
  const _gw = new THREE.Vector3();
  function gradeWarm() { const x = compMat.uniforms.uLook.value.x; _gw.set(1 + 0.10 * x, 1 + 0.012 * x, 1 - 0.16 * x); return _gw.multiplyScalar(1 / (_gw.x * 0.2126 + _gw.y * 0.7152 + _gw.z * 0.0722)); }
  // what the grade shows of a grey of light v (exposure in it), in display values: for the few things that multiply the finished
  // picture (js/render3d.js layContactShade)
  const _shown = [0, 0, 0];
  function shown(v) {
    lutCol(v, v, v, GV.a, GV.b, GV.c, _shown, 0);
    return (_shown[0] * 0.2126 + _shown[1] * 0.7152 + _shown[2] * 0.0722) / 1023;
  }

  F1.R3Post = { shown, skyGlow: SG, gradeFrame, LUT, lutCol, gradeWarm, gradeAe, setWarmK: k => { warmK = k; compMat.uniforms.uLook.value.x = look[0] * (1 - look[3]) * k; }, FXU, _comp: () => compMat, _ssr: () => wetTraceMat, _aeK: () => aeNightK, setAeNight: (k, mx, w, mn) => { aeNightK = k; aeNightMax = mx == null ? 1 : mx; aeNightW = w || 0; aeNightMin = mn || 1; }, prewarm, warmVel, setShadeK: k => { compMat.uniforms.uShadeK.value = k; }, setWxWB: (r, g, b) => { compMat.uniforms.uWxWB.value.set(r, g, b); }, setWet, setReversed: n => { revNear = n; }, setToe: v => { compMat.uniforms.uToe.value = v; }, setBlackLift: v => { compMat.uniforms.uBlackLift.value = v; }, setLook: (w, h, s) => { look[0] = w; look[1] = h; look[2] = s; compMat.uniforms.uLook.value.set(w * (1 - look[3]) * warmK, h, s, 0); }, lookNight: n => { look[3] = n; compMat.uniforms.uLook.value.x = look[0] * (1 - n) * warmK; }, setLumSat: (a, k, h, s) => { compMat.uniforms.uLumSat.value.set(a, k, h, s); }, setContrast: (k, p) => { if (k != null) compMat.uniforms.uContrast.value = k; if (p != null) compMat.uniforms.uPivot.value = p; }, setAutoExposure: o => { Object.assign(Q, o); }, sunVis: () => { if (!RT.sunv) return null; const b = new Uint16Array(4); R.readRenderTargetPixels(RT.sunv, 0, 0, 1, 1, b); const H = THREE.DataUtils.fromHalfFloat; return { sky: H(b[0]), lum: H(b[1]) }; }, autoExposureValue: () => { if (!RT.ae) return null; const b = new Uint16Array(4); R.readRenderTargetPixels(RT.ae[aeI], 0, 0, 1, 1, b); const H = THREE.DataUtils.fromHalfFloat; return { mult: H(b[0]), avg: H(b[1]), target: H(b[2]) }; }, setSunK: k => { compMat.uniforms.uSunK.value = k; }, carShade: () => ({ amount: compMat.uniforms.uShadeAmt.value, floor: compMat.uniforms.uShadeFloor.value }), setCarShade: (a, f) => { if (a != null) compMat.uniforms.uShadeAmt.value = a; if (f != null) compMat.uniforms.uShadeFloor.value = f; }, init, setSize, setQuality, render, precompile, status, Q, TONE, get height() { return RT.h || H; }, setSkyHold: k => { skyHoldK = k; },
    // the scene's own HDR target (made if need be), for a warm-up draw off screen (js/render3d.js precompile)
    sceneTarget: () => { if (dirty || !RT.scene) { build(); dirty = false; hadPrev = false; histOK = false; } return RT.scene; } };
})(typeof window !== 'undefined' ? window : globalThis);
