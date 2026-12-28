// Shader system for the 3D renderer: one patcher that every scene material goes through.
// It replaces three.js' distance fog with exponential height fog (denser in the valleys,
// glowing toward the sun), adds world-space macro variation where a material asks for it,
// and keeps all of this driven by shared uniforms so a venue change updates every shader.
(function (G) {
  'use strict';
  const F1 = G.F1;

  // shared uniform objects: the same {value} is referenced by every patched program
  const U = {
    // grass lit by the sun is brighter with the sun behind the camera and darker looking into it
    // (each blade's lit side faces the sun: into a low sun the camera sees their shaded sides, and
    // the turf reads dark under a bright sky, as in every photograph against the light. Measured
    // canopy reflectance runs some two to three times higher in the backscatter than forward.)
    // The sun's direct light on the lawn is scaled by 1 + k * cos(phase), held to +k/4 with the sun behind.
    uGrassHot: { value: 0.5 },
    // the circuit's traced sky shade on the road (js/r3-carshade.js bakeRoad): lap length, the
    // grid's first lateral offset and width; off until a circuit has one
    uRoadShade: { value: null }, uRoadShadeP: { value: new THREE.Vector3(1, -8, 16) }, uRoadShadeOn: { value: 0 },
    // how much of that shade, and of the rubber and wear, the racing road shows (a harbour town's
    // circuit is its public streets: it looks like the side streets, only its barriers mark it)
    uRoadShadeK: { value: 1 }, uRubK: { value: 1 },
    // the road's look, live from the F7 panel's Road tab (js/r3-tyretune.js): brightness (the photo's
    // lift), colour left in it, a tint, rubber, marbles, patches and their tar seal, the slow drift of
    // tone, and roughness
    // (2026-12-15: the road photo now carries its grain, colour and brightness itself, fitted to nine
    // circuits' measured asphalt, so gain, colour and grain are 1)
    uRdGain: { value: 1 }, uRdSat: { value: 1 }, uRdTint: { value: new THREE.Color(1, 1, 1) }, uRdRub: { value: 1 }, uRdMarb: { value: 1 }, uMarbK: { value: 0 },
    uRdPatch: { value: 1 }, uRdSeal: { value: 1 }, uRdDrift: { value: 1 }, uRdRough: { value: 1 }, uRdGrain: { value: 1 }, uRdMottle: { value: 0.5 }, uRdTrax: { value: 1 }, uRdPatchP: { value: 0.05 },
    // (2026-12-12, from road photos: the dust that lies along the road's edges, off the cars' paths, and the
    // joints between the paver's lanes running along the lap with each lane's own shade)
    uRdEdge: { value: 1 }, uRdLane: { value: 1 }, uRdStreak: { value: 1 },
    // the baked tyre marks (tools/marks_bake.py: R lock-ups, G corner paths, B wheelspin, A faint pairs, in
    // racing-line coordinates, 128 m along by 16 m across) and where on the lap each kind lies
    // (js/render3d.js markZones: braking, cornering, accelerating out of slow corners, one texel a sample)
    uMarks: { value: null }, uZones: { value: null }, uZoneL: { value: 1 }, uRdMarks: { value: 1 },
    uKerbRidge: { value: 1 }, // the cast ridges across a circuit's kerbs, 0 on a town's flat ones
    uKerbBlk: { value: 1.5 }, // metres per kerb block along the kerb (uv.x counts blocks; js/render3d.js kerbPal blk)
    uSunDir: { value: new THREE.Vector3(0, 1, 0) },
    // Night: the circuit's floodlights (render3d.js time of day). uFloodMap holds, seen from above,
    // where their light falls (1 on the track and its run-off, fading to 0 beyond); uFloodBox its world
    // rectangle (x0, z0, 1/width, 1/depth). uFloodOn is the floodlights' share of the key light (the
    // directional light is the floodlights' key at night, the sun by day): that share of it only lights
    // where the map says. uFloodAmb is the floodlights' fill from many towers at once, as irradiance.
    // (the big night cities: what their signs, shop fronts and street lamps throw on the ground round them, seen from above in
    // a map of their own, uCityBox: js/r3-cityfloor.js lightMap. uCityG: the ground's height where the flood map ends. uCityK: that light in the picture)
    uCityMap: { value: null }, uCityK: { value: 0 }, uCityBox: { value: new THREE.Vector4(0, 0, 1, 1) }, uCityG: { value: 0 },
    uFloodMap: { value: null }, uFloodBox: { value: new THREE.Vector4(0, 0, 1, 1) }, uFloodOn: { value: 0 }, uFloodAmb: { value: new THREE.Color(0, 0, 0) },
    // the floodlight towers as lights (js/render3d.js floodBuild towerGrid): uTowerTex holds, for each
    // cell of a grid over the circuit, its four nearest towers (two texels each: the lamp head, and the
    // way it is aimed); uTowerGrid (x0, z0, cell size, cells across); uTowerI their share of the fill: the
    // floodlight map says how much falls at a place, they say from where; uFloodBounce the share left as even fill.
    // (uTowerWay: the direction their light comes from, ready made for each cell, for Low and below: js/r3-lampway.js)
    uTowerWay: { value: null },
    uTowerTex: { value: null }, uTowerGrid: { value: new THREE.Vector4(0, 0, 1, 0) }, uTowerI: { value: new THREE.Color(0, 0, 0) }, uTowerCone: { value: new THREE.Vector2(0.15, 0.75) }, uFloodBounce: { value: 1 },
    // The tunnel (render3d.js tunMask): where it is, seen from above (r: how far inside, g: the road's height
    // there), so its lamp light belongs to the place and not to where the camera is; uTunIrr the lamps' light.
    uTunMap: { value: null }, uTunBox: { value: new THREE.Vector4(0, 0, 1, 1) }, uTunH: { value: new THREE.Vector2(0, 1) }, uTunIrr: { value: new THREE.Color(0, 0, 0) },
    uFloodH: { value: new THREE.Vector3(0, 1, 26) }, // (the light map's ground height: lowest, range; and the lamps' height)
    uNtOff: { value: 0 }, uNtTrkS: { value: 1 / 2.12 }, // (1: the road's no-repeat photo reads off, one plain read; a switch for timing it in a running race)
    uFloodGain: { value: 1 }, // (the light map's red times this: the baked pools reach past 1, js/render3d.js floodBuild ampK)
    uFloodEnv: { value: 0 }, uGNight: { value: new THREE.Vector2(1, 0) }, uTNight: { value: new THREE.Vector2(1, 0) }, // (uTNight: the same for the trees' leaves) // (night: the probe's light kept to the floodlit area; the grass's brightness and grey)
    // (1 by day, 0 under floodlights: how much of the reflection map's diffuse light the cars take on what faces up. The
    // map holds the lamps at their real brightness, for their glints; their diffuse light comes from the towers' own
    // terms, as the road's does, and taken from both the tyres stood at 0.6 of the road where by day they are at 0.4)
    uCarNight: { value: 1 },
    uFloodCar: { value: 1 }, // (night: the cars' share of the floodlights' fill, raised)
    uLitK: { value: 1 }, // (the light on level ground against a clear midday's: what a flat, unlit colour is drawn at)
    uSelfK: { value: 1 }, // (everything a surface gives out of itself, over the camera's exposure: render3d.js frame)
    uDispK: { value: 1 }, // (self-lit screens, js/r3-car.js: held down under the night's exposure)
    uLiftK: { value: 1 }, uLiftF: { value: 0 }, // (a surface's own light lift, such as the leaves' inside a crown: the sky's share, and the floodlights' where they reach)
    uSunCol: { value: new THREE.Color(1, 1, 1) },
    uSunOnly: { value: new THREE.Color(1, 1, 1) }, // (the sun's own light, without the night's floodlights: for what lies beyond their reach, the hills and the scenery copy)
    uCarSelfK: { value: 0.7 }, uCarAOK: { value: 0.7 }, uCarAmb: { value: new THREE.Vector2(0.15, 2.5) }, uCarDeep: { value: 0.9 }, uCarDeepR: { value: new THREE.Vector4(0.35, 0.75, 0.55, 0.95) }, // (the car's shade light: x how much of the sky's colour it keeps, y its strength) // (how much of a car's own shade and of the road's occlusion on it shows)
    uCkAlb: { value: 0.05 }, // the bare carbon inside the cockpit: satin, a twentieth of the light comes back (js/r3-car.js)
    uCkShown: { value: 5 }, // how much lighter the camera shows the cockpit's deepest shade than it is (js/r3-cockpitlight.js)
    uCkNight: { value: 5.5 }, // the same by night
    uCkVeil: { value: 0.005 }, // and what the camera's glass scatters over that shade, a share of the light outside
    uCkFlat: { value: 0 }, // and how much lighter still by day (render3d.js lightLevels)
    uCkCloud: { value: 0 }, // the cloud's light in the open, in place of the sun's
    uCkSky: { value: new THREE.Color(1, 1, 1) }, // the sky's colour in the cockpit's shade (render3d.js cockpitSky)
    uCkBounce: { value: 1 }, // the light sunlit suit, gloves and paint throw into the cockpit (js/r3-cockpitlight.js)
    // (the sky in a wet road, wxSky below: uSkyAll the whole sky over the probe's share of it, the rest being the hemisphere's
    // even light, which has no reflection; uSkyEven the cloud drawn over the photographed sky, its level against the probe's
    // and, in w, how much of the photo it covers: a road under full cloud does not mirror the photo's low sun)
    uSkyAll: { value: 1 }, uSkyEven: { value: new THREE.Vector4(0, 0, 0, 0) },
    uWetPost: { value: 0 }, // (1 while the picture is drawn whose wet road js/r3-post.js wetPass gives its reflections)
    uSkyK: { value: 1 }, uCarSpec: { value: 1 }, uCarSkyShow: { value: 1 }, uCarSky: { value: new THREE.Vector2(1, 0) }, // (the weather's share of the sky probe's reflections, and what the cars' own cube takes back out of it: render3d.js lightLevels, applyCarSky; uCarSky, for the tyres: x the same for the cube's light, y 1 while the cars have a cube of their own)
    uAmbK: { value: 1.4 }, uAmbAdd: { value: 0 }, // (the shade light's strength and a lift, SCENE below)
    uGnd: { value: new THREE.Vector4(1, 1, 1, 0.4) }, // (the light the ground throws back up: its colour, and its strength against the sky's: js/render3d.js groundLight)
    uAmbTint: { value: new THREE.Color(1, 1, 1) }, // (the shade light's colour: the sky's, js/render3d.js ambTint)
    // (the cloud's share, js/render3d.js applyWeather: under cloud every surface is lit by the cloud, not by the photographed
    // sky, so the sky light takes the shade light's colour (grey under cloud) on the sunlit side too, as it always did in shade.
    // A clear probe's blue then no longer reaches the road under 'Cloudy', and the camera need not balance it out)
    uSkyGrey: { value: 0 },
    uFogCol: { value: new THREE.Color(0.5, 0.5, 0.5) },
    uFogDensity: { value: 0.0003 }, uFogNear: { value: new THREE.Vector2(600, 600) },
    uFogFalloff: { value: 0.004 },
    // how much of the sun's colour the haze scatters toward the eye when looking at the sun (a venue
    // under a low sun in thick haze sets it lower: at 0.12 the whole frame went white there)
    uFogGold: { value: new THREE.Vector4(1, 1, 1, 0) }, uFogSun: { value: 0.12 },
    macroMap: { value: null },
    // lawn: xy the direction the mower laid the stripes, z stripe width (m), w stripe strength
    uLawn: { value: new THREE.Vector4(1, 0, 10, 0) },
    uWet: { value: 0 }, // how wet the road is, 0..1
    uWaterTex: { value: null }, uWaterP: { value: new THREE.Vector4(1, 0, 0, 1) }, // (the water on the track: js/render3d.js waterUpdate; P: lap length, mm off the line, rain, the line's mean share)
    uWetDark: { value: new THREE.Vector3(1, 0.3, 0.4) }, // (wet road: x how much darker than the old wet tone, y the least blur of the sky's reflection; F7 Road: rain)
    uRooms: { value: 1 }, // rooms behind town windows, 1 on, 0 off
    // the venue's turf map (render3d.js turfMap): r how dry the site is (0.5 neutral), g wear
    // beside the track, b metres from the tarmac edge (x4), a how much wheels and feet wear it into
    // dead patches; uTurfB its world rectangle (x0, z0, width, depth)
    uTurf: { value: null },
    uTurfB: { value: new THREE.Vector4(0, 0, 1, 1) },
    // where the turf is dead and why (js/r3-grass.js deadMap): r how trodden, g metres across from the middle of a car's
    // track, b how deep its ruts are; uDeadB its world rectangle
    uDeadMap: { value: null }, uDeadB: { value: new THREE.Vector4(0, 0, 1, 1) },
    uWindT: { value: 0 }, // seconds, for the wind's gusts over the field
    uLawnK: { value: 2 },
    // the venue's light on the turf: rgb a tint, w how far toward a grey olive (overcast skies)
    uLawnGrade: { value: new THREE.Vector4(1, 1, 1, 0) },
    uFarLawn: { value: new THREE.Vector4(0, 0, 0, 0) },
    uFarTex: { value: null },
    uRingH: { value: new THREE.Vector4(0, 0, 1e9, 0) },
    uFootT: { value: new THREE.Vector3(1, 1, 1) },
    uLodJit: { value: 0 },
    // the halo seen from the driver's seat (Settings: Halo): x 0 shown, 2 hidden (y unused). Set only
    // for the onboard cameras (render3d).
    uHalo: { value: new THREE.Vector2(0, 0.4) },
    uFieldK: { value: 0.7 },
    // the gravel's coarse stones, clumps and raked relief (groundRunWear 'G'): 1 on, 0 the old trap (G.__aliveOff), set per circuit
    uGravelK: { value: 1 }, uGrain: { get value() { return grainTex(); } }, uGrainK: { value: 1.6 }, // (js: the stones' specks, a texture made once; their contrast)
    // the lawn's broad patches of 50 to 200 m, drier and lusher (lawnTint): 1 on a generated circuit, 0 on the real ones and under G.__aliveOff
    uLawnMacK: { value: 0 },
    // ceiling on the light the road mirrors (sun and sky together), for a venue whose low sun turned
    // half the road into one white sheet; 50 or more leaves the road as it is
    uRoadGlare: { value: 100 },
    // the 3D grass map (js/r3-grass.js), so the ground can wear where the turf meets other surfaces
    // grass tuning (F7, js/r3-tyretune.js): uGHue x hue turn (degrees, + toward blue-green, - toward
    // yellow), y saturation, z brightness, w warmth (toward a dry, yellowed green); uGTint a colour
    // multiplier; uGAlgA species and spots (meadow grass, fescue, clover, yellow patches); uGAlgB
    // condition (drought stress, wear by the track, the worn edge strip, the field's big patches);
    // uGAlgC sizes and stripes (clump size x, yellow patch size x, mowing stripes, overall variation);
    // uGFar the field seen from afar (tuft contrast, wind gust bands, low-sun sheen, moisture swing)
    uGHue: { value: new THREE.Vector4(0, 1, 1, 0) }, uTHue: { value: new THREE.Vector4(0, 1, 1, 0) }, /* (the same for the trees' leaves, js/r3-eztree.js) */ uGSatTrk: { value: 1 }, uGTint: { value: new THREE.Color(1, 1, 1) },
    uGAlgA: { value: new THREE.Vector4(1, 1, 1, 1) }, uGAlgB: { value: new THREE.Vector4(1, 1, 1, 1) },
    uGAlgC: { value: new THREE.Vector4(1, 1, 1, 1) }, uGFar: { value: new THREE.Vector4(1, 1, 1, 1) },
    // dead patches (F7 'Grass patterns'): x amount, y patch size (x)
    uGDead: { value: new THREE.Vector4(1, 1, 0, 0) },
    // the sward (js/r3-grass.js, tools/grass_sward.py): x the share of its blades that are straw at this venue on
    // ordinary ground, y how light straw is against the green, z the relief of tufts seen from afar, w the brightness of the
    // whole against the picture's own (set so a verge is as bright as before the sward: see lawnTint)
    uSward: { value: new THREE.Vector4(0.1, 1.2, 0.35, 0.42) },
    uGrassMask: { value: null }, uGrassMaskB: { value: new THREE.Vector4(0, 0, 1, 1) }, // strength of the lawn colour variation (debug: larger exaggerates it to inspect the pattern)
  };
  { const t = new THREE.DataTexture(new Uint8Array([128, 0, 0, 0]), 1, 1); t.needsUpdate = true; U.uTurf.value = t; }
  { const t = new THREE.DataTexture(new Uint8Array([0, 255, 0, 255]), 1, 1); t.needsUpdate = true; U.uDeadMap.value = t; U.uDeadMap.def = t; } // (no dead ground)
  { const t = new THREE.DataTexture(new Uint8Array([255, 0, 255, 255]), 1, 1); t.needsUpdate = true; U.uGrassMask.value = t; U.uGrassMask.def = t; } // (green: the feet of standing things, none)
  // value noise for the lawn: random texels, read with bilinear filtering
  {
    const n = 256, d = new Uint8Array(n * n * 4), r = F1.U.rng(1187);
    for (let k = 0; k < d.length; k += 4) d[k] = Math.floor(r() * 256);
    // (green: a second, independent noise, so one read gives the dead patches' warp both its axes)
    { const r2 = F1.U.rng(2293); for (let k = 1; k < d.length; k += 4) d[k] = Math.floor(r2() * 256); }
    // (blue and alpha: two more, for the lawn, which asks for four at each size; they were nought until 2026-12-22)
    { const r3 = F1.U.rng(3371), r4 = F1.U.rng(4517); for (let k = 2; k < d.length; k += 4) { d[k] = Math.floor(r3() * 256); d[k + 1] = Math.floor(r4() * 256); } }
    const t = new THREE.DataTexture(d, n, n, THREE.RGBAFormat);
    t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.needsUpdate = true;
    U.uTfTex = { value: t }; U.uGwTf = { value: t }; // (uGwTf: the same, under a name of its own for the run-off's shader)
  }
  // The crashed cars' structures (js/softbody.js, js/r3-damage.js): one texel per node, row 0 the
  // rest shape, each further row one damaged car's present shape (xyz in the model's frame) and,
  // in w, how damaged the bodywork round that node is (0..1). A car's row reaches its draws
  // through the normal matrix (F1.R3Car lodHook), so the materials stay shared.
  const SOFT_W = 512, SOFT_H = 33; // (512 nodes: the dense crash structure has about 400)
  {
    const t = new THREE.DataTexture(new Float32Array(SOFT_W * SOFT_H * 4), SOFT_W, SOFT_H, THREE.RGBAFormat, THREE.FloatType);
    t.magFilter = t.minFilter = THREE.NearestFilter; t.generateMipmaps = false; t.needsUpdate = true;
    U.uSoftTex = { value: t };
  }
  if (F1.R3Shadow) Object.assign(U, F1.R3Shadow.U); // the cascaded sun shadow (js/r3-shadow.js)

  // Lawn shading shared by the park ground and the 3D grass (js/r3-grass.js), so the two always agree.
  // (2026-12-22: rebuilt on a modelled sward, tools/grass_sward.py. A real verge is not one green tinted here
  // and there: seen close it is green blades among straw ones, and what changes from place to place is how many
  // are straw. The ground texture holds every blade green, its second map each blade's rank (which dries first),
  // and lawnTint works out the share that is straw here, lawnDry: the shader turns those blades and no others.
  // Fifty-odd noise reads became seven, one for each size of thing.)
  // lawnTint returns gentle multipliers on the green and sets lawnDry, from what varies turf at a circuit:
  // - the venue (uSward.x: lush in a wet valley, half straw in a dry one) and broad stretches of it
  // - water: the site's drainage from the turf map (crests, steep and sun-facing slopes dry out,
  //   hollows stay wet) plus soil variation over metres to tens of metres
  // - species: perennial ryegrass (the base), annual meadow grass (yellower), fescue (finer, blue-green), one shading
  //   into another over metres, and small spots of clover
  // - at the dry venues a few yellowed stretches; wear beside the track, a tired strip at its edge
  // - dead ground, laid out from what kills turf at a circuit (js/r3-grass.js deadMap): wheel ruts where cars ran wide,
  //   trodden ground at the marshal posts, stands and service roads, dry crowns; no outline to it, see below
  // - mowing stripes: blades laid in alternate directions read light along their lay and dark against it.
  // lawnFeet: the strip where the turf meets something else, and the uncut ring round what stands on it.
  // lawnFar (the ground only): the gusts and the sheen seen from afar, where the ground stands in for the 3D grass.
  // lawnSun: how the turf answers the sun by the angle between it and the eye (backscatter, light through the blades).
  const LAWN_ROUGH = 0.78;
  const LAWN = [
    'uniform sampler2D uGrassMask; uniform vec4 uGrassMaskB; uniform vec4 uGDead; uniform vec4 uGHue; uniform float uGSatTrk; uniform vec3 uGTint; uniform vec4 uGAlgA; uniform vec4 uGAlgB; uniform vec4 uGAlgC; uniform vec4 uGFar;',
    'uniform vec4 uLawn; uniform sampler2D uTurf; uniform vec4 uTurfB; uniform sampler2D uDeadMap; uniform vec4 uDeadB; uniform float uLawnK; uniform float uWindT; uniform vec4 uLawnGrade; uniform vec4 uFarLawn; uniform sampler2D uFarTex; uniform vec4 uRingH; uniform vec3 uFootT; uniform float uFieldK; uniform float uLawnMacK;',
    // set by lawnTint: the share of the blades that are straw or dead, how much of that is dead, how bare the soil, a wheel's
    // rut; the clump noise, the tufts' tilt
    'float lawnDry = 0.0, lawnDeadK = 0.0, lawnSoil = 0.0, lawnRut = 0.0, lawnFes = 0.0, lawnClov = 0.0; vec4 lawnNz = vec4(0.5); vec2 lawnTilt = vec2(0.0); uniform vec4 uSward; uniform float uGrassHot;',
    // the venue grade: tint, then part of the way toward a grey olive of the same brightness
    'uniform vec2 uGNight;\nvec3 lawnTune(vec3 c) { const vec3 LW = vec3(0.2126, 0.7152, 0.0722); float l;',
    // (the tuning: warmth keeps the brightness, the hue turns in YIQ, which keeps it too)
    '  l = dot(c, LW); vec3 cw = c * vec3(1.0 + 0.18 * uGHue.w, 1.0 + 0.02 * uGHue.w, 1.0 - 0.45 * uGHue.w); c = max(cw * l / max(dot(cw, LW), 1e-5), 0.0);',
    '  { float a = radians(uGHue.x), cs = cos(a), sn = sin(a); vec3 q = mat3(0.299, 0.596, 0.211, 0.587, -0.274, -0.523, 0.114, -0.322, 0.312) * c;',
    '    q.yz = vec2(q.y * cs - q.z * sn, q.y * sn + q.z * cs) * uGHue.y * uGSatTrk; c = max(mat3(1.0, 1.0, 1.0, 0.956, -0.272, -1.106, 0.621, -0.647, 1.703) * q, 0.0); }',
    '  c *= uGTint * uGHue.z; l = dot(c, LW); return mix(c, vec3(l), uGNight.y) * uGNight.x; }',
    'vec3 lawnGreen(vec3 c) { float l = dot(c, vec3(0.2126, 0.7152, 0.0722)); return lawnTune(mix(c * uLawnGrade.rgb, vec3(l) * vec3(0.98, 1.04, 0.80), uLawnGrade.w)); }',
    // straw for a green blade of this brightness: lighter, warm; browner and darker toward the core of a dead patch
    'vec3 lawnStraw(vec3 g) { float t = smoothstep(0.14, 0.27, uSward.x); return dot(g, vec3(0.2126, 0.7152, 0.0722)) * uSward.y * (1.0 + 0.45 * t) * mix(mix(vec3(1.12, 1.0, 0.64), vec3(1.085, 1.0, 0.76), t), vec3(1.0), uGNight.y); }', // (at a dry circuit most of it is bleached: far paler than green turf, straw yellow and not brown, as Greenwich Park and Pleinfeld in the drought of 2022),
    // Dead turf (lawnDeadK of what is not green): many colours at once, never one brown. Olive where it is going, yellow-tan,
    // grey-tan where it has stood dead a while, a dusty pink-brown where the thatch is worn thin, mixed within a few
    // centimetres. It is hardly lighter than the live grass beside it (measured at Barcelona: a tenth to a quarter)
    'vec3 lawnThatch(vec3 g) { float t = clamp(lawnDeadK * 0.55 + (lawnNz.z - 0.5) * 1.5 + (lawnNz.x - 0.5) * 0.6, 0.0, 1.0);',
    '  vec3 dc = t < 0.4 ? mix(vec3(1.02, 1.01, 0.72) * 1.04, vec3(1.09, 0.99, 0.74) * 1.22, t / 0.4) : mix(vec3(1.09, 0.99, 0.74) * 1.22, mix(vec3(1.06, 1.0, 0.80) * 1.20, vec3(1.10, 0.985, 0.80) * 1.05, smoothstep(0.35, 0.65, lawnNz.y)), (t - 0.4) / 0.6);',
    '  return dot(g, vec3(0.2126, 0.7152, 0.0722)) * (1.0 + 0.45 * smoothstep(0.14, 0.27, uSward.x)) * mix(dc, vec3(dot(dc, vec3(0.2126, 0.7152, 0.0722))), uGNight.y); }',
    'vec3 lawnGone(vec3 g) { return lawnDeadK > 0.0 ? mix(lawnStraw(g), lawnThatch(g), lawnDeadK) : lawnStraw(g); }',
    // rank: which blade this is (0 the first to dry); soft where a pixel holds many blades, so the share stays the same
    'vec3 lawnGrade(vec3 c, float rank, float soft) { c = lawnGreen(c); return mix(c, lawnGone(c), clamp((lawnDry - rank) / mix(0.22, 1.0, soft) + 0.5, 0.0, 1.0)); }',
    'float tfH(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }',
    'uniform sampler2D uTfTex;',
    'vec4 tf4(vec2 p) { return texture2D(uTfTex, p / 256.0); }',
    'float lawnFarK(vec3 wp, vec3 eye) { vec3 v = normalize(eye - wp); return smoothstep(5.0, 32.0, distance(wp.xz, eye.xz)) * (0.45 + 0.55 * (1.0 - clamp(v.y, 0.0, 1.0))); }',
    'vec3 lawnFar(vec2 w, vec3 wp, vec3 eye, vec3 sunDir) {',
    '  float k = lawnFarK(wp, eye), graze = 1.0 - clamp(normalize(eye - wp).y, 0.0, 1.0);',
    '  float tf = mix(1.0, mix(0.9, 1.1, lawnNz.y), uGFar.x);',
    // the gusts that bend the 3D grass, seen from afar as lighter bands rolling across the field
    '  vec2 gd = vec2(0.8, 0.6); float gg = 0.5 + 0.5 * sin(dot(w, gd) * 0.16 - uWindT * 2.1 + sin(dot(w, vec2(-gd.y, gd.x)) * 0.05 + uWindT * 0.3) * 2.4);',
    // and the pale sheen of the blades looking toward the sun at a low angle
    '  vec3 v = normalize(wp - eye); float sh = pow(clamp(dot(v, sunDir), 0.0, 1.0), 2.0) * pow(graze, 3.0);',
    '  return mix(vec3(1.0), tf * (1.0 + 0.06 * uGFar.y * gg * graze + 0.12 * uGFar.z * sh) * mix(vec3(1.0), vec3(1.05, 1.08, 0.93), graze), k);',
    '}',
    'vec3 lawnTint(vec2 w, vec3 eye) {',
    '  vec4 site = texture2D(uTurf, clamp((w - uTurfB.xy) / uTurfB.zw, 0.0, 1.0)); const mat2 rA = mat2(0.8, -0.6, 0.6, 0.8), rB = mat2(0.28, 0.96, -0.96, 0.28);',
    // four independent noises at each size, each size bent by the one above it and turned (their square lattice never shows)
    '#ifdef R3_LITE',
    '  vec4 n20 = tf4(w / 21.0 + 2.7), n60 = n20.barg, n7 = tf4(rA * (w + (n20.rg - 0.5) * 10.0) / 7.3), n2 = tf4(rB * (w + (n7.rg - 0.5) * 3.6) / 2.6), n1 = n2.agrb, n03 = vec4(0.5), n01 = vec4(0.5);',
    '#else',
    '  vec4 n60 = tf4(w / 61.0 + 2.7), n20 = tf4((w + (n60.rg - 0.5) * 30.0) / 21.0), n7 = tf4(rA * (w + (n20.rg - 0.5) * 10.0) / 7.3), n2 = tf4(rB * (w + (n7.rg - 0.5) * 3.6) / 2.6);',
    '  vec4 n1 = tf4(rA * (w + (n2.rg - 0.5) * 1.3) / (4.5 * uGAlgC.y)), n03 = tf4(rB * (w + (n1.rg - 0.5) * 0.45) / (1.6 * uGAlgC.x)), n01 = tf4(rA * (w + (n03.rg - 0.5) * 0.16) / (0.6 * uGAlgC.x));',
    '#endif',
    '  lawnNz = vec4(n1.b, n03.b * 0.6 + n01.b * 0.4, n03.a * 0.6 + n01.a * 0.4, n2.b); lawnTilt = (n1.rg - 0.5) * 0.5 + (n03.rg - 0.5) * 0.9 + (n01.rg - 0.5) * 0.9;',
    // water: the site's drainage and the soil (positive wet, negative dry)
    '  float moist = (0.5 - site.r) * 1.6 + (n20.b * 0.5 + n7.b * 0.3 + n2.b * 0.2 - 0.5) * 1.5 * uGFar.w;',
    '  float wet = clamp(moist, 0.0, 1.0), dry = clamp(-moist, 0.0, 1.0);',
    // How many blades are straw: the venue's own share, a little more where it is dry or worn, less where it is wet, and
    // drifting slowly over five to sixty metres. Never by the finer noises: under that size straw is single blades
    // among the green ones, by their ranks (driven by decimetre noises it came out as same-sized yellow spots, which no verge has)
    '  float K = uLawnK * uGAlgC.w * 0.43, F = uFieldK * uGAlgB.w * 2.7;', // (0.43, 2.7: at the panel's own defaults both are 1)
    '  float dS = 0.5 * uSward.x * max(1.0 + K * (0.7 * clamp(dry * uGAlgB.x * 0.5, 0.0, 1.0) - 0.5 * wet) + F * (1.1 * (n60.b * 0.5 + n20.a * 0.5 - 0.5) + 0.6 * (n7.a - 0.5)), 0.2);',
    // What breaks the green up is its own tone: ryegrass, yellower meadow grass and bluer, darker fescue taking over from one
    // another in stretches of three to thirty metres with soft edges, and small dark spots of clover
    '  float sp = n20.r * 0.40 + n7.r * 0.35 + n2.r * 0.25, poa = smoothstep(0.48, 0.74, sp); lawnFes = 1.0 - smoothstep(0.28, 0.50, sp);',
    '  lawnClov = smoothstep(0.58, 0.74, n03.a * 0.5 + n2.a * 0.5) * smoothstep(0.42, 0.7, n7.b);',
    '  vec3 c = vec3(1.0);',
    '  c *= mix(vec3(1.0), vec3(1.24, 1.08, 0.80), clamp(poa * uGAlgA.x, 0.0, 1.0));',
    '  c *= mix(vec3(1.0), vec3(0.74, 0.90, 1.05), clamp(lawnFes * uGAlgA.y, 0.0, 1.0));',
    '  c *= mix(vec3(1.0), vec3(0.88, 0.99, 0.95), clamp(lawnClov * uGAlgA.z, 0.0, 1.0));',
    '  c *= 1.0 + F * (0.16 * (n20.b - 0.5) + 0.14 * (n7.b - 0.5) + 0.10 * (n2.b - 0.5) + 0.10 * (n1.b - 0.5) + 0.14 * (n03.b - 0.5) + 0.22 * (n01.b - 0.5));',
    // at a dry circuit the green itself is thirsty, olive and dull; anywhere, a damp hollow is darker and bluer
    '  { float th = smoothstep(0.14, 0.27, uSward.x); c *= mix(vec3(1.0), vec3(1.50, 1.52, 1.22), th * (0.75 + 0.5 * n20.b)); dS += th * (0.02 + 0.52 * smoothstep(0.40, 0.72, n60.g * 0.40 + n20.g * 0.40 + n7.b * 0.20)) * mix(0.55, 1.15, smoothstep(5.0, 26.0, site.b * 63.75 + (n20.r - 0.5) * 10.0)); c *= mix(vec3(1.0), vec3(0.80, 0.93, 0.96), smoothstep(0.30, 0.90, wet)); }',
    // (rain runs off the tarmac onto the turf beside it: there, in some stretches, a dry venue's grass is still green)
    '  { float th = smoothstep(0.14, 0.27, uSward.x), se = site.b * 63.75; dS *= 1.0 - 0.7 * th * (1.0 - smoothstep(1.5, 9.0, se + (n7.r - 0.5) * 6.0)) * smoothstep(0.38, 0.56, n20.a * 0.6 + n7.a * 0.4); }',
    // yellowed stretches a few metres across, only in some areas and only where the venue is dry
    '  dS += 0.20 * smoothstep(0.16, 0.34, uSward.x) * uGAlgA.w * smoothstep(0.50, 0.80, n7.g * 0.5 + n2.a * 0.5) * smoothstep(0.45, 0.75, n60.a);',
    // a generated circuit's turf dries out on the rises and stays lush in the hollows, in stretches of fifty to two hundred metres
    '  if (uLawnMacK > 0.0) { float mA = smoothstep(0.3, 0.7, tf4(rA * w / 150.0 + 8.1).b * 0.65 + n60.r * 0.35); dS *= 1.0 + uLawnMacK * 0.5 * (mA - 0.5); c *= mix(vec3(1.0), mix(vec3(0.90, 0.96, 1.0), vec3(1.09, 1.03, 0.96), mA), uLawnMacK); }',
    // past the mown strip (fifteen to thirty metres out) it is cut less often
    '  { float rg = smoothstep(14.0, 34.0, site.b * 63.75 + (n7.r - 0.5) * 12.0); dS *= 1.0 + 0.4 * rg; c *= 1.0 - 0.05 * rg; }',
    // beside the track, where wheels run wide and the mower turns, thinner and more tired
    '  float sd = site.b * 63.75, ew = (1.0 - smoothstep(0.1, 1.4 + 2.0 * n2.r, sd)) * (0.4 + 0.6 * n7.a); dS += 0.05 * uGAlgB.y * site.g * n7.a + 0.06 * uGAlgB.z * ew;',
    // Dead ground. What killed it says where (uDeadMap: trodden ground and wheel ruts; the turf map's a: dry crowns, shallow
    // soil), and noises from ten metres down to a hand break it up, so it has no outline: green thins blade by blade into a
    // mix, the mix into matted straw, and only the worst of it to bare soil, over anything from a hand to two metres.
    '  if (uGDead.x > 0.0) { vec4 dm = texture2D(uDeadMap, clamp((w - uDeadB.xy) / uDeadB.zw, 0.0, 1.0)); float dryV = smoothstep(0.09, 0.26, uSward.x);',
    '    float P = 1.0 - (1.0 - dm.r) * (1.0 - site.a * mix(0.55, 0.95, dryV) * (0.55 + 0.9 * n20.g)); P = 1.0 - pow(max(1.0 - P, 0.0), uGDead.x * uGDead.y);', // (F7: amount, and size, which spreads each from its middle)
    // (a car's two tyres, 1.6 m apart and a hand and a half wide, their line wavering a little; the car's floor brushes what is between)
    '    if (dm.b > 0.01) { float rs = (dm.g - 0.502) * 10.04 + (n1.g - 0.5) * 0.22, rd = abs(abs(rs) - 0.80), rk = min(dm.b * (1.15 + 0.6 * n2.b) * min(uGDead.x, 1.5), 1.0);',
    // (the low presets skip the finest noise, and a rut came out as a ruled stripe: here, and only here, they read one of it)
    '#ifdef R3_LITE\n      n03 = textureLod(uTfTex, rB * (w + (n2.rg - 0.5) * 1.3) / (1.1 * uGAlgC.x * 256.0), 0.0); n01 = n03.agrb; rk *= 0.35 + 0.65 * smoothstep(0.35, 0.65, n03.b * 0.45 + n1.a * 0.55);\n#endif',
    '      lawnRut = rk * (1.0 - smoothstep(0.04, 0.20 + 0.16 * n1.r, rd + (n03.r - 0.5) * 0.20 + (n01.r - 0.5) * 0.16)); P = max(P, max(lawnRut * 1.25, 0.42 * rk * (1.0 - smoothstep(0.7, 1.5, abs(rs))))); }',
    '    if (P > 0.02) { float br = (n7.r - 0.5) * 0.9 + (n2.g - 0.5) * 1.0 + (n1.a - 0.5) * 0.8 + (n03.g - 0.5) * 0.55 + (n01.g - 0.5) * 0.35, dv = P + br * 0.75 * smoothstep(0.0, 0.35, P) * (1.0 - 0.6 * lawnRut);',
    '      float sh = smoothstep(0.24, 0.95, dv); lawnSoil = max(smoothstep(0.85, 1.45, dv) * max(dm.r, 0.3), smoothstep(0.42, 1.0, lawnRut + (n1.b - 0.5) * 0.5 + (n03.a - 0.5) * 0.7));',
    // (round it the grass is tired: yellower and thinner, before any of it is dead)
    '      c *= mix(vec3(1.0), vec3(1.16, 1.03, 0.84), smoothstep(0.03, 0.40, P + br * 0.25) * (1.0 - 0.5 * sh)); float all = dS + sh * (1.0 - dS); lawnDeadK = sh * (1.0 - dS) / max(all, 1e-3); dS = all; } }',
    // (where most of it is straw, a few tufts with deeper roots are still green)
    '  dS *= 1.0 - 0.7 * smoothstep(0.60, 0.72, n03.r * 0.35 + n01.b * 0.33 + n2.r * 0.32) * smoothstep(0.45, 0.75, dS) * (1.0 - lawnSoil); lawnDry = clamp(dS, 0.0, 1.08);',
    // mowing stripes: the mower runs alongside the track, so the bands lie at constant distances from its edge
    // (site.b, quarter metres from the tarmac up to 63 m), 4 m wide, fading out past 40 m
    '  float sband = smoothstep(-0.25, 0.25, sin((sd + (n20.r - 0.5) * 0.8) * 3.14159 / 4.0)) * 2.0 - 1.0;',
    '  c *= 1.0 + sband * step(sd, 60.0) * smoothstep(0.0, 1.2, sd) * (1.0 - smoothstep(40.0, 60.0, sd)) * (1.0 - 0.8 * min(lawnDry * 1.4, 1.0)) * (1.0 - 0.7 * smoothstep(0.14, 0.27, uSward.x)) * uGAlgC.z * vec3(0.12, 0.095, 0.045);',
    '  return max(c, vec3(0.05)) * uSward.w;',
    '}',
    // where the turf meets another surface (the grass map's red falls) it is thin, dry and dusty; round the feet of what
    // stands on it (green: 1 on a footprint, 0 three metres out) the mower keeps clear: a ragged ring of longer,
    // darker grass with dry stalks in it, returned as its strength
    'float lawnFeet(inout vec3 c, vec4 gm) { float e = 1.0 - smoothstep(0.15, 0.75, gm.r); lawnDry += (0.05 + 0.4 * uSward.x) * e * (1.0 - gm.g); c *= 1.0 - 0.10 * e;',
    '  float ring = smoothstep(0.72, 1.00, gm.g + (lawnNz.y - 0.5) * 0.4); c *= mix(vec3(1.0), vec3(0.80, 0.86, 0.74), ring * 0.7); lawnDry += ring * (0.06 + 0.3 * uSward.x) * lawnNz.w; return ring; }',
    // The sun on turf. k: cosine between the way to the eye and the way to the sun. With the sun behind, the eye sees the
    // blades' lit sides; toward it, their shaded ones, and the light that comes through them, stronger the lower the sun
    // (a standing blade takes a low sun full on, level ground hardly any): thin 0..1 how much of a blade's thin upper part this is
    // (and a low sun is caught by standing blades, not by level ground: a sward sends back more of it, most of that toward
    // the sun, two to three times what it does overhead)
    'float lawnSun(float k, float ndl, float thin) { float t = max(-k, 0.0), b = max(k, 0.0), low = 1.0 - smoothstep(0.1, 0.6, ndl); return 1.0 + uGrassHot * clamp(k, -1.0, 0.25) + low * (0.75 + 1.1 * b * b) + thin * 0.20 * t * t * t * t / max(ndl, 0.12); }'].join('\n');

  const FOG_VERT_PARS = 'varying vec3 vFogWorld; varying float vTunK; varying float vRoofK;\n#ifdef R3_TUN\nvarying vec4 vTunX; uniform sampler2D uTunMap; uniform vec4 uTunBox; uniform vec2 uTunH;\n#endif\nuniform float uFloodOn; varying float vFloodM; varying float vFloodG;\n#ifdef R3_FLOOD\nuniform sampler2D uFloodMap; uniform vec4 uFloodBox; uniform vec3 uFloodH; uniform float uFloodGain;\n#endif\n#ifdef R3_CITYL\nuniform sampler2D uCityMap; uniform vec4 uCityBox; uniform float uCityG; varying vec3 vCityL;\n#endif\n';
  // (the map holds the root of the light, and in its alpha how high up it reaches: 4 to 34 m)
  const CITYL = 'vec3 r3CityL(vec4 c, float h) { return c.rgb * c.rgb * exp(-max(h - 1.5, 0.0) / (4.0 + 30.0 * c.a)); }\n';
  const FOG_VERT = [
    '#include <fog_vertex>',
    '#ifdef USE_INSTANCING',
    '  vFogWorld = (modelMatrix * instanceMatrix * vec4(transformed, 1.0)).xyz;',
    '#else',
    '  vFogWorld = (modelMatrix * vec4(transformed, 1.0)).xyz;',
    '#endif',
    // (where the floodlights' light falls, read per vertex: the fragment stage has no texture unit to
    // spare on some materials, and the map is soft over tens of metres)
    '  vFloodM = 0.0; vFloodG = -1e4;',
    '#ifdef R3_CITYL',
    '  vCityL = vec3(0.0);',
    '#endif',
    '#ifdef R3_FLOOD',
    '  if (uFloodOn > 0.0) { vec2 fq = (vFogWorld.xz - uFloodBox.xy) * uFloodBox.zw; if (fq.x >= 0.0 && fq.y >= 0.0 && fq.x <= 1.0 && fq.y <= 1.0) { vec3 fm = texture2D(uFloodMap, fq).rgb; vFloodM = fm.r * uFloodGain;',
    // (fading out above the lamps: their beams are aimed down at the track)
    '    vFloodG = uFloodH.x + fm.g * uFloodH.y - fm.b * 30.0;', // (a grandstand: lit up its rows)
    '    } }',
    '#ifdef R3_CITYL',
    // (R3_LH: a crown stands at the height of the street lamps' heads, so their light fades slower up a tree than up a wall, js/r3-eztree.js)
    '#ifndef R3_LH', '#define R3_LH 1.0', '#endif',
    '  { vec2 cq = (vFogWorld.xz - uCityBox.xy) * uCityBox.zw; if (cq.x >= 0.0 && cq.y >= 0.0 && cq.x <= 1.0 && cq.y <= 0.5) { vec4 cl = texture2D(uCityMap, cq); vCityL = uCityG < -50.0 ? r3CityL(vec4(cl.rgb, 0.4), R3_LH * (vFogWorld.y + cl.a * uCityG)) : r3CityL(cl, R3_LH * (vFogWorld.y - (vFloodG < -9e3 ? uCityG : vFloodG))); } }',
    '#endif',
    '#endif',
    // (inside the tunnel: its footprint seen from above, and between its road and its roof)
    '  vTunK = 0.0; vRoofK = 0.0;',
    '#ifdef R3_TUN',
    '  vTunX = vec4(1.0, 0.0, 0.0, 0.0);',
    '  { vec2 tq = (vFogWorld.xz - uTunBox.xy) * uTunBox.zw; if (tq.x >= 0.0 && tq.y >= 0.0 && tq.x <= 1.0 && tq.y <= 1.0) { vec4 tm = texture2D(uTunMap, tq); float gh = uTunH.x + tm.g * uTunH.y; float hf = smoothstep(gh - 1.2, gh - 0.4, vFogWorld.y) * (1.0 - smoothstep(5.7, 6.1, vFogWorld.y - gh)); vTunK = clamp((tm.r - 0.1) / 0.8, 0.0, 1.0) * hf; vRoofK = clamp((tm.b - 0.1) / 0.8, 0.0, 1.0) * hf;',
    // (the way across, from the slope of the map's sideways coordinate over 3 m; how far across, the walls at 7.2; and the height over the road)
    '    if (vTunK + vRoofK > 0.0) { vec2 te = 1.5 * uTunBox.zw; vec2 tg = vec2(texture2D(uTunMap, tq + vec2(te.x, 0.0)).a - texture2D(uTunMap, tq - vec2(te.x, 0.0)).a, texture2D(uTunMap, tq + vec2(0.0, te.y)).a - texture2D(uTunMap, tq - vec2(0.0, te.y)).a); vTunX = vec4(tg / max(length(tg), 1e-4), (tm.a - 0.5) * 18.0, vFogWorld.y - gh); } } }',
    '#endif'].join('\n');
  // The haze's own colour in a direction. It is the sky low down, so at golden hour it is gold where the sky is, by the sky's
  // rule (js/render3d.js SKY_FS gold): full toward the sun, a quarter across, a tenth behind. Grey haze over a gold sky
  // made far towers white. (The mountains and the skyline have shaders of their own and take it from here too)
  // (r3FogD: how far the haze counts. The air in front of the near things is the circuit's own, uFogNear.x / uFogNear.y of the density; what is
  // laid on top of it to give the distance its depth, two to six times that, comes in with the distance itself, half of it at
  // uFogNear.y metres. In full from the first metre it was a film over the whole picture through a long lens: black tyres 200 m
  // off stood at 0.05 of white at midday, where photographs have 0.01)
  const FOG_GOLD = 'uniform vec2 uFogNear;\nfloat r3FogD(float d){ return d * (uFogNear.x + d) / (uFogNear.y + d); }\nuniform vec4 uFogGold;\nvec3 r3Haze(vec3 hz, vec3 d, vec3 sd){ if (uFogGold.a <= 0.0) return hz; float gz = dot(normalize(d.xz + vec2(1e-5)), normalize(sd.xz + vec2(1e-5))), g2 = 0.5 + 0.5 * gz, g4 = max(gz, 0.0); g4 *= g4; return mix(hz, uFogGold.rgb * (0.95 + 0.75 * g4 * g4), uFogGold.a * mix(0.1, 1.0, g2 * g2)); }\n';
  // The tunnel's own light (js/r3-tunnel.js): two rows of lamps, one along the top of each wall, taken as endless lines
  // in the cross-section, each fitting aimed in and down. n: the surface's normal in that section (across, up), p its
  // place there. Bright on the wall just under a row, even on the road between them, and nothing direct on the slab,
  // which has only what the walls and the road send back (the 0.4). 2.45 on the road, on average.
  // r3TunS: the rows' reflection in glazed tiles and paint (a line's light spread over the surface's roughness).
  const TUN_LIGHT = ['#ifdef R3_TUN', 'varying vec4 vTunX;',
    'vec3 r3TunR(float sg, vec2 p) { vec2 r = vec2(sg * 6.75, 5.12) - p; float d = max(length(r), 0.1); r /= d; return vec3(r, max(r.x * sg * 0.74 + r.y * 0.67, 0.0) / max(d, 0.75)); }',
    'float r3TunE(vec3 nw) { vec2 n = vec2(dot(nw.xz, vTunX.xy), nw.y); vec3 a = r3TunR(1.0, vTunX.zw), b = r3TunR(-1.0, vTunX.zw); return 0.4 + 15.0 * (max(dot(n, a.xy), 0.0) * a.z + max(dot(n, b.xy), 0.0) * b.z); }',
    'float r3TunS(vec3 nw, vec3 vw, float rough) { vec3 r = reflect(-vw, nw); vec2 q = vec2(dot(r.xz, vTunX.xy), r.y); q /= max(length(q), 1e-3); float s = 0.03 + 0.8 * rough * rough, f = 0.04 + 0.96 * pow(1.0 - clamp(dot(nw, vw), 0.0, 1.0), 5.0) * (1.0 - rough); vec3 a = r3TunR(1.0, vTunX.zw), b = r3TunR(-1.0, vTunX.zw); vec2 e = vec2(acos(clamp(dot(q, a.xy), -1.0, 1.0)), acos(clamp(dot(q, b.xy), -1.0, 1.0))) / s; return f * 9.0 / (s * 2.507) * (a.z * exp(-0.5 * e.x * e.x) + b.z * exp(-0.5 * e.y * e.y)); }',
    '#endif\n'].join('\n');
  const FOG_FRAG_PARS = TUN_LIGHT + '#ifdef R3_TOWERS\nuniform vec4 uTowerGrid;\n#ifdef R3_LITE\n' + F1.R3LampWay.GLSL + '\n#else\nuniform highp sampler2D uTowerTex;\n#endif\n uniform vec3 uTowerI; uniform vec2 uTowerCone;\n#endif\nuniform float uFloodBounce;\nvarying vec3 vFogWorld;\nvarying float vTunK; varying float vRoofK; uniform vec3 uTunIrr;\nvarying float vFloodM; varying float vFloodG; uniform vec3 uFloodH; uniform float uFloodOn; uniform float uFloodEnv; uniform float uFloodCar; uniform vec3 uFloodAmb; uniform float uLiftK; uniform float uLiftF;\nfloat r3FloodM(){ return (1.0 - vRoofK) * vFloodM * max(1.0 - smoothstep(uFloodH.z * 0.7, uFloodH.z * 1.8, vFogWorld.y - vFloodG), 0.06); }\nfloat r3FloodK(){ return uFloodOn > 0.0 ? mix(1.0, r3FloodM(), uFloodOn) : 1.0; }\nuniform vec3 uSunDir; uniform vec3 uSunCol; uniform vec3 uFogCol; uniform float uFogDensity; uniform float uFogFalloff; uniform float uFogSun;\n' + FOG_GOLD;
  // Exponential height fog: density(y) = d * exp(-k * y), integrated analytically along the
  // view ray. Inscattered light is the horizon colour plus a forward-scattering sun lobe.
  const FOG_FRAG = [
    '#ifdef USE_FOG',
    '  vec3 fRay = vFogWorld - cameraPosition;',
    '  float fDist = length(fRay);',
    '  float fk = uFogFalloff * fRay.y;',
    '  float fLine = abs(fk) > 1e-4 ? (1.0 - exp(-fk)) / fk : 1.0;',
    '  float fAmt = 1.0 - exp(-uFogDensity * exp(-uFogFalloff * cameraPosition.y) * r3FogD(fDist) * fLine);',
    '  vec3 fDir = fRay / max(fDist, 1e-3);',
    '  float fSun = max(dot(fDir, uSunDir), 0.0); fSun *= fSun; fSun *= fSun * fSun;',
    '  vec3 fCol = r3Haze(uFogCol, fDir, uSunDir) + uSunCol * fSun * uFogSun;',
    '  gl_FragColor.rgb = mix(gl_FragColor.rgb, fCol, clamp(fAmt, 0.0, 1.0));',
    '#endif'].join('\n');

  // (light version: the same haze worked out at the corners and blended across, js/r3-shaders.js LITE. It turns slowly with
  // distance and direction, and no triangle here is long enough to show it. A shader whose haze is its own, as the far
  // forests', does not hold these lines and keeps it per pixel)
  const FOG_MIX = FOG_FRAG.slice(FOG_FRAG.indexOf('  vec3 fRay'), FOG_FRAG.lastIndexOf('#endif')), EZ_HAZE = '(1.0 - exp(-distance(vFogWorld, cameraPosition) / uEzFog.x)) * uEzFog.y * (1.0 - 0.6 * pow(max(dot(normalize(vFogWorld - cameraPosition), uSunDir), 0.0), 4.0))';
  function liteFog(sh) {
    if (!sh.fragmentShader.includes(FOG_MIX) || !sh.vertexShader.includes(FOG_VERT)) return;
    const ez = sh.fragmentShader.includes(EZ_HAZE), D = 'varying vec4 vLFog;\n' + (ez ? 'varying float vLHaze;\n' : '');
    sh.fragmentShader = D + sh.fragmentShader.replace(FOG_MIX, '  gl_FragColor.rgb = mix(gl_FragColor.rgb, vLFog.rgb, vLFog.a);\n').replace(EZ_HAZE, 'vLHaze');
    let v = sh.vertexShader, U1 = '';
    for (const [t, n] of [['vec3', 'uFogCol'], ['vec3', 'uSunDir'], ['vec3', 'uSunCol'], ['float', 'uFogSun'], ['float', 'uFogDensity'], ['float', 'uFogFalloff']].concat(ez ? [['vec2', 'uEzFog']] : [])) if (!new RegExp('uniform[^;]*\\b' + n + '\\b').test(v)) U1 += 'uniform ' + t + ' ' + n + ';\n';
    sh.vertexShader = D + U1 + (v.includes('r3Haze(') ? '' : FOG_GOLD) + v.replace(FOG_VERT, FOG_VERT + '\n  {\n' + FOG_MIX.replace('  gl_FragColor.rgb = mix(gl_FragColor.rgb, fCol, clamp(fAmt, 0.0, 1.0));', '  vLFog = vec4(fCol, clamp(fAmt, 0.0, 1.0));') + (ez ? '  vLHaze = ' + EZ_HAZE + ';\n' : '') + '  }');
  }
  // What is known not to be there while a race is on is not asked for in every pixel: no floodlights compiled in (setFlood),
  // no tunnel on the circuit (setTun). The compiler then drops all of their light
  function deadLights(sh) {
    let f = sh.fragmentShader;
    if (!FLOOD.on) { let k = 0; f = f.replace(/uniform float uFloodOn;/g, () => k++ ? '' : 'const float uFloodOn = 0.0;').replace('varying float vFloodM; varying float vFloodG;', 'const float vFloodM = 0.0, vFloodG = -1e4;'); }
    if (!TUN.on) f = f.replace('varying float vTunK; varying float vRoofK;', 'const float vTunK = 0.0, vRoofK = 0.0;');
    sh.fragmentShader = f;
  }
  // (the probe's texels are read at their one level: asked for with gradients of nothing, the read is a slow path on
  // integrated graphics. The specular widening is one, ours, where the light version has it)
  { const SC = THREE.ShaderChunk, a = 'texture2DGradEXT( envMap, uv, vec2( 0.0 ), vec2( 0.0 ) )', b = 'vec3 dxy = max( abs( dFdx( nonPerturbedNormal ) ), abs( dFdy( nonPerturbedNormal ) ) );';
    SC.cube_uv_reflection_fragment = SC.cube_uv_reflection_fragment.replace(a, 'textureLod( envMap, uv, 0.0 )');
    SC.lights_physical_fragment = SC.lights_physical_fragment.replace(b, '#if defined( R3_LITE ) && defined( USE_NORMALMAP )\nvec3 dxy = vec3( 0.0 );\n#else\n' + b + '\n#endif'); }

  function patchShader(sh, mac, ao, wk, opaque, cut) {
    Object.assign(sh.uniforms, U);
    // (a material's own numbers are its own uniforms, not constants in the source: written in, each
    // set of them was a program of its own, and the program cache key left some of them out)
    if (mac) sh.uniforms.uMacP = { value: new THREE.Vector3(mac.scale, mac.amt, mac.ramt) };
    if (ao) { sh.uniforms.uAOLift = { value: ao.lift }; sh.uniforms.uAOk = { value: ao.k }; }
    if (wk) sh.uniforms.uWetK = { value: new THREE.Vector2(wk[0], wk[1]) };
    // Ambient (shade) light, for every lit surface: the sky's and the bounce light, which is what a
    // surface in shade, and a car under a building, is lit by. uAmbK scales it, uAmbAdd lifts it
    // by a share of the surface's own colour, uAmbTint gives it the sky's colour (js/r3-tyretune.js has the sliders)
    // (2026-12-24: that colour goes by where the surface faces. What looks up is lit by the sky and takes its blue; what looks
    // down or sideways is lit in part by the ground, which gives back the sun's warm light: r3Su is the sky's half, uGnd the ground's)
    // only where the sun does not reach (r3Lit, js/r3-shadow.js: in a shadow or turned away from the sun), so
    // sunlit surfaces keep their own colour.
    // (2026-12-21: a rough surface's reflection of the sky in shade takes the same shade colour as its diffuse light. The
    // raw probe's sky is deep blue (blue/red about 2.5 at Lucerne), and once the clear sky's fill came down (skyFill) the
    // asphalt's blurred reflection of it was most of the light in a street's shade: blue/red 2.2, cobalt. Smooth surfaces
    // (paint, glass, wet road) keep the sky as it is.)
    // (2026-12-24: under cloud nothing keeps it: the photographed sky's blue stood in every smooth thing under a grey deck, and
    // galvanised rails and posts came out sky blue in the rain. The cars mirror a cube of their own, drawn with the cloud in it)
    if (sh.fragmentShader.includes('#include <lights_fragment_end>') && sh.fragmentShader.includes('totalEmissiveRadiance') && !/uSelfK/.test(sh.fragmentShader))
      sh.fragmentShader = 'uniform float uSelfK;\n' + sh.fragmentShader.replace('#include <lights_fragment_end>', '#include <lights_fragment_end>\n  totalEmissiveRadiance *= uSelfK;');
    if (sh.fragmentShader.includes('#include <lights_fragment_end>') && !/uAmbK/.test(sh.fragmentShader))
      // (2026-12-20: the shade's light takes the sky's colour in place of the colour it already had. The probe's and the
      // hemisphere's light were the sky's colour already, so multiplying by uAmbTint put the blue in twice and shaded
      // asphalt came out cobalt, blue 2.9 to 3.7 times its luminance, where F1 25's car shadows measure 1.3 to 1.65.
      // The irradiance is recovered by dividing out the albedo; near-black albedos keep the old multiply.)
      // (r3Matt: what of a surface the lamps of the night and of the tunnel light as matt. A metal has no matt colour and only mirrors;
      // a rough one spreads that so wide that it adds like matt light, a smooth one does not. With its full colour here a car's
      // mirror glass, white and smooth metal, stood under every lamp like white paper)
      sh.fragmentShader = 'uniform float uSkyK; uniform float uAmbK; uniform float uAmbAdd; uniform vec3 uAmbTint; uniform float uSkyGrey; uniform vec4 uGnd;\n' + sh.fragmentShader.replace('#include <lights_fragment_end>', '#include <lights_fragment_end>\n  float r3Su = 0.5 + 0.5 * dot(normal, viewMatrix[1].xyz); float r3Sd = r3Su + (1.0 - r3Su) * uGnd.w + 1e-3; vec3 r3At = mix(uGnd.rgb, uAmbTint, r3Su / r3Sd);\n#ifdef STANDARD\n  reflectedLight.indirectSpecular *= uSkyK;\n#ifdef USE_CLEARCOAT\n  clearcoatSpecularIndirect *= uSkyK;\n#endif\n  { float r3Sl = dot(reflectedLight.indirectSpecular, vec3(0.2126, 0.7152, 0.0722)); reflectedLight.indirectSpecular = mix(reflectedLight.indirectSpecular, r3Sl * uAmbTint, (1.0 - r3Lit * (1.0 - uSkyGrey)) * ' + (ao ? 'smoothstep(0.35, 0.7, material.roughness)' : 'mix(smoothstep(0.35, 0.7, material.roughness), 1.0, uSkyGrey)') + '); }\n#endif\n  { float r3IrL = dot(reflectedLight.indirectDiffuse / max(diffuseColor.rgb, vec3(1e-3)), vec3(0.2126, 0.7152, 0.0722)); reflectedLight.indirectDiffuse = mix(reflectedLight.indirectDiffuse, r3At * (min(diffuseColor.r, min(diffuseColor.g, diffuseColor.b)) >= 0.004 ? diffuseColor.rgb * r3IrL : reflectedLight.indirectDiffuse), 1.0 - r3Lit * (1.0 - uSkyGrey)) * uAmbK + diffuseColor.rgb * uAmbAdd; }\n  vec3 r3Matt = diffuseColor.rgb;\n#ifdef STANDARD\n  r3Matt = mix(material.diffuseColor, r3Matt, smoothstep(0.1, 0.4, material.roughness));\n#endif\n  if (uFloodOn > 0.0) { reflectedLight.directSpecular *= 1.0 - 0.97 * uFloodOn; /* (the floodlights are many lamps, not one light overhead: their key gives no highlight; the lamps themselves are in the reflection map) */ float r3Fe = mix(1.0, r3FloodM(), uFloodEnv); reflectedLight.indirectDiffuse *= r3Fe; reflectedLight.indirectSpecular *= r3Fe; vec3 r3F0 = reflectedLight.indirectDiffuse; vec3 r3Nw = inverseTransformDirection(normal, viewMatrix); reflectedLight.indirectDiffuse += uFloodAmb * r3FloodM() * max(0.4 + 0.6 * r3Nw.y, 0.0) * BRDF_Lambert(r3Matt) * uFloodBounce;\n#ifdef R3_TOWERS\n#ifdef R3_LITE\n  reflectedLight.indirectDiffuse += uTowerI * r3FloodM() * r3TowerShare(r3Nw, vFogWorld.xz, (vFogWorld.y - vFloodG) / uFloodH.z) * BRDF_Lambert(r3Matt);\n#else\n  { /* (the map says how much light falls here, the lamps only where it comes from: level ground gets all of it whatever stands near) */ float r3Tk = max(0.4 + 0.6 * r3Nw.y, 0.0); vec2 r3Tc = (vFogWorld.xz - uTowerGrid.xy) / uTowerGrid.z; if (uTowerGrid.w > 0.0 && r3Tc.x >= 0.0 && r3Tc.y >= 0.0 && r3Tc.x < uTowerGrid.w) { ivec2 r3C = ivec2(floor(r3Tc)); float r3Ts = 0.0, r3Tu = 0.0; for (int k = 0; k < 4; k++) { vec4 r3P = texelFetch(uTowerTex, ivec2(r3C.x * 8 + k * 2, r3C.y), 0); vec4 r3A = texelFetch(uTowerTex, ivec2(r3C.x * 8 + k * 2 + 1, r3C.y), 0); if (r3P.w > 0.5) { vec3 r3L = r3P.xyz - vFogWorld; float r3D2 = max(dot(r3L, r3L), 36.0); vec3 r3l = r3L * inversesqrt(r3D2); float r3W = (0.25 + 0.75 * smoothstep(uTowerCone.x, uTowerCone.y, dot(-r3l, r3A.xyz))) / r3D2; r3l = normalize(vec3(r3l.x, max(r3l.y, 0.9), r3l.z)); r3Ts += r3W * max(dot(r3Nw, r3l), 0.0); r3Tu += r3W * r3l.y; } } if (r3Tu > 0.0) r3Tk = r3Ts / r3Tu; } reflectedLight.indirectDiffuse += uTowerI * r3FloodM() * r3Tk * BRDF_Lambert(r3Matt); }\n#endif\n#endif\n#ifdef R3_LEAF_AO\n  reflectedLight.indirectDiffuse = mix(r3F0, reflectedLight.indirectDiffuse, R3_LEAF_AO); /* (a crown shades its own leaves from the lamps as it does from the sky) */\n#endif\n }\n  if (vTunK > 0.003 || vRoofK > 0.003) { reflectedLight.indirectSpecular *= 1.0 - 0.96 * vRoofK; vec3 r3Tn = inverseTransformDirection(normal, viewMatrix); reflectedLight.indirectDiffuse = reflectedLight.indirectDiffuse * (1.0 - vRoofK) + uTunIrr * R3_TUNE * BRDF_Lambert(r3Matt) * vTunK;\n#if defined(R3_TSPEC) && defined(R3_TUN)\n  reflectedLight.indirectSpecular += uTunIrr * vTunK * r3TunS(r3Tn, normalize(cameraPosition - vFogWorld), material.roughness);\n#endif\n }'.replace('R3_TUNE', TUN.on ? 'r3TunE(r3Tn)' : '0.0')); // (the tunnel's lamps last, after the night probe's mask; r3Amb; and the floodlights' fill at night)
    // the sun's shadow from the cascades; opaque surfaces also write how much sun reaches them
    // into the scene's alpha, for the ambient occlusion pass
    if (F1.R3Shadow && sh.fragmentShader.includes('#include <lights_fragment_begin>')) {
      sh.fragmentShader = F1.R3Shadow.PARS + sh.fragmentShader.replace('#include <lights_fragment_begin>', F1.R3Shadow.lightsChunk())
        .replace('#include <shadowmap_pars_fragment>', '#include <shadowmap_pars_fragment>\n' + F1.R3Shadow.CAR_FN);
      // the share of the surface's light that comes straight from the sun: ambient occlusion
      // can only take away the rest (sky and bounce light)
      if (opaque) sh.fragmentShader = sh.fragmentShader.replace('#include <opaque_fragment>', '#include <opaque_fragment>\n' +
        '  { vec3 r3L = vec3(0.2126, 0.7152, 0.0722); float r3Dir = dot(reflectedLight.directDiffuse + reflectedLight.directSpecular, r3L), r3Ind = dot(reflectedLight.indirectDiffuse + reflectedLight.indirectSpecular, r3L);\n' +
        '    gl_FragColor.a = mix(gl_FragColor.a, r3Dir / max(r3Dir + r3Ind, 1e-5), r3SunA); }');
    }
    // (no sun pass on this surface: the shade tint above takes it as fully sunlit, so untinted)
    if (sh.fragmentShader.includes('r3Lit') && !sh.fragmentShader.includes('float r3Lit')) sh.fragmentShader = 'const float r3Lit = 1.0;\n' + sh.fragmentShader;
    // Every lit surface hands the post stack a sane colour: never NaN, never below zero, never
    // past 32 times white. Measured in a race: a few hundred pixels a frame came out of the scene
    // negative (down to -22 on the asphalt) or blown (a sun glint on car paint or a fence wire up
    // to 30000), single pixels that tone mapping and bloom turned into one-frame flashes, green,
    // yellow or white with a purple fringe, on the road ahead.
    if (sh.fragmentShader.includes('#include <dithering_fragment>'))
      sh.fragmentShader = sh.fragmentShader.replace('#include <dithering_fragment>', '#include <dithering_fragment>\n' +
        '  gl_FragColor.rgb = (gl_FragColor.r == gl_FragColor.r && gl_FragColor.g == gl_FragColor.g && gl_FragColor.b == gl_FragColor.b) ? clamp(gl_FragColor.rgb, 0.0, 32.0) : vec3(0.0);\n' +
        // (and an alpha outside 0..1 blends as an amplifier: the road under a tyre mark came out
        // five times too bright where the mark's alpha went negative)
        '  gl_FragColor.a = gl_FragColor.a == gl_FragColor.a ? clamp(gl_FragColor.a, 0.0, 1.0) : 0.0;' +
        // (the wet track marks itself for its reflections: 4 over its share, js/r3-post.js wetPass takes it out again)
        (wk && wk[1] >= 1 && opaque && !cut ? '\n#ifdef R3_TRK\n  gl_FragColor.a += 4.0 * step(0.03, uWet) * r3SunA;\n#endif' : ''));
    // (light version, R3_LITE: the camera's curve and the grade are one read of a table that holds them, js/r3-post.js
    // gradeTable, already in display values; into a target, a mirror or a probe, nothing is graded, as before.
    // r3Vig: the lens's light falling off toward the corners, js/r3-post.js gradeInit)
    // (the table is given to the full shader too, which does not read it: three keeps one set of values a material, that of the
    // last shader made, and goes back to an earlier shader with it. Low, High and Low again in one sitting left the light shader
    // without its table: the card refused those draws, and the cars' bodies and the stands' frames were gone)
    if (F1.R3Post && F1.R3Post.LUT) sh.uniforms.r3Lut = F1.R3Post.LUT;
    if (LITE.on && F1.R3Post && F1.R3Post.LUT && sh.fragmentShader.includes('#include <tonemapping_fragment>')) {
      sh.fragmentShader = 'uniform mediump sampler3D r3Lut;\n' + sh.fragmentShader.replace('#include <tonemapping_fragment>', '').replace('#include <colorspace_fragment>', [
        '#if defined( TONE_MAPPING )',
        '  { vec3 lc = max(gl_FragColor.rgb * (toneMappingExposure * r3Vig()), vec3(0.0)); gl_FragColor.rgb = texture(r3Lut, sqrt(lc / (lc + ' + F1.R3Post.LUT.k.toFixed(3) + ')) * ' + ((F1.R3Post.LUT.n - 1) / F1.R3Post.LUT.n).toFixed(6) + ' + ' + (0.5 / F1.R3Post.LUT.n).toFixed(6) + ').rgb; }',
        '#else',
        '#include <colorspace_fragment>',
        '#endif'].join('\n'));
    }
    // Specular anti-aliasing: where the shading normal (the normal maps included) turns faster
    // than a pixel can show, as on asphalt and kerbs far ahead or a distant car's wheel rim, the
    // gloss is widened by the normal's spread over the pixel (Kaplanyan's filtered roughness), so a
    // sub-pixel bump no longer flashes a highlight on one frame and not the next (the shimmer on
    // the road ahead). Close up, where the normal changes slowly, nothing changes.
    if (sh.fragmentShader.includes('#include <lights_physical_fragment>')) {
      sh.fragmentShader = sh.fragmentShader.replace('#include <lights_physical_fragment>', [
        '#include <lights_physical_fragment>',
        '#if !defined( R3_LITE ) || defined( USE_NORMALMAP )',
        '  { vec3 r3dx = dFdx(normal), r3dy = dFdy(normal);',
        '    float r3k = min(0.5 * (dot(r3dx, r3dx) + dot(r3dy, r3dy)), 0.18), r3a = material.roughness * material.roughness;',
        '    material.roughness = min(1.0, sqrt(sqrt(r3a * r3a + r3k)));',
        '#ifdef USE_CLEARCOAT',
        '    vec3 r3cx = dFdx(clearcoatNormal), r3cy = dFdy(clearcoatNormal);',
        '    float r3ck = min(0.5 * (dot(r3cx, r3cx) + dot(r3cy, r3cy)), 0.18), r3ca = material.clearcoatRoughness * material.clearcoatRoughness;',
        '    material.clearcoatRoughness = min(1.0, sqrt(sqrt(r3ca * r3ca + r3ck)));',
        '#endif',
        '  }',
        '#endif'].join('\n'));
    }
    // (light version: a rough, dull surface's reflection of the sky is the sky's light all round, which the diffuse light has
    // just read; and paint under a clear coat takes the coat's own reflection)
    if (LITE.on && sh.fragmentShader.includes('#include <lights_fragment_maps>')) sh.fragmentShader = sh.fragmentShader.replace('#include <lights_fragment_maps>', THREE.ShaderChunk.lights_fragment_maps
      .replace('radiance += getIBLRadiance( geometryViewDir, geometryNormal, material.roughness );', [
        '#ifdef USE_CLEARCOAT',
        '  clearcoatRadiance += getIBLRadiance( geometryViewDir, geometryClearcoatNormal, material.clearcoatRoughness ); radiance += clearcoatRadiance;',
        '#else',
        '  if (material.roughness > 0.62) radiance += iblIrradiance * RECIPROCAL_PI; else radiance += getIBLRadiance( geometryViewDir, geometryNormal, material.roughness );',
        '#endif'].join('\n'))
      .replace(/#ifdef USE_CLEARCOAT\s+clearcoatRadiance \+= getIBLRadiance\( geometryViewDir, geometryClearcoatNormal, material.clearcoatRoughness \);\s+#endif/, ''));
    sh.vertexShader = FOG_VERT_PARS + (mac ? 'varying vec2 vMacroW;\n' : '') + sh.vertexShader.replace('#include <fog_vertex>', FOG_VERT);
    sh.fragmentShader = FOG_FRAG_PARS + (mac ? 'uniform sampler2D macroMap; varying vec2 vMacroW; uniform vec3 uMacP;\n' : '') + (mac && mac.lawn ? LAWN + '\n' : '') + sh.fragmentShader.replace('#include <fog_fragment>', FOG_FRAG);
    if (wk) {
      // a wet surface: darker, and glassy where water collects in puddles (low spots are
      // noise in world space), so the sky and the lights reflect in it
      const WF = [
        'uniform float uWet; uniform vec2 uWetK; uniform vec3 uWetDark; uniform float uSkyAll; uniform vec4 uSkyEven; uniform float uWetPost; uniform sampler2D uWaterTex; uniform vec4 uWaterP;',
        OC_SKY,
        // (up: how high the mirrored sky stands, the height of the eye over the film)
        'vec3 wxSky(vec3 p, float k, float u, float post, float up){ return mix(p, mix(p * uSkyAll, uSkyEven.rgb * ocSky(up), uSkyEven.w) * (mix(uWetDark.z * ' + WET_SKY.toFixed(2) + ', 1.0, u) * (1.0 - post)), k); }',
        'float wxH(vec2 p){ vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }',
        'float wxN(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(wxH(i), wxH(i + vec2(1.0, 0.0)), f.x), mix(wxH(i + vec2(0.0, 1.0)), wxH(i + vec2(1.0, 1.0)), f.x), f.y); }', WX_FIELD,
      ].join('\n');
      sh.fragmentShader = WF + '\n' + sh.fragmentShader
        .replace('#include <map_fragment>', ['#include <map_fragment>',
          // The track's own asphalt (R3_TRK, js/r3-shaders.js asphaltWear: it has the track coordinates) reads the water
          // on it (js/race.js water, 2026-12-12): the depth off the line (uWaterP.y, mm), the line's share of it here
          // (uWaterTex g, from the cars clearing it), and where it stands (r: dips along the lap; the edges, where
          // the camber carries it; broad and fine patches in the surface). Three stages, as wet asphalt goes:
          // damp (darker, still matt, patchy), a film (the texture filled, glossy), standing water (puddles,
          // a mirror), the deepest hollows filling first as the depth rises.
          // (wet asphalt sends back about half the light dry asphalt does, all told (judges round 5: 40 to 50 per cent less),
          // and that half includes the water's own reflection of the sky, which the wet pass adds (js/r3-post.js) and which
          // alone comes to about the dry road's sheen. So the stone under the film keeps a fifth: WET_ALB a step of the
          // F7 row, 0.79 gone at its 2.2. Measured on Kestrel in rain at a fixed exposure, the wet road is 0.53 of the dry
          // one. The exposure meter reads the stone as dry, js/r3-post.js aeMat: it opened up on the dark road and gave
          // it its grey back)
          '#ifdef R3_LITE',
          '  float wxMm = 0.0, wxW = 0.0, wxP = 0.0, wxK = 0.0, wxFilm = 0.0, wxPost = 0.0;',
          '  if (uWet > 0.0) {',
          '#ifdef R3_TRK',
          '    vec4 wxQ = texture2D(uWaterTex, vec2(vTrk.x / uWaterP.x, 0.5)); float wxDl = vTrk.y - vTrk.z;',
          '    vec2 wxA = texture2D(uTfTex, vFogWorld.xz * 0.11 / 256.0).rg, wxC = texture2D(uTfTex, vec2(vTrk.y * 0.8, (vFogWorld.x * 0.73 + vFogWorld.z * 0.31) * 0.13 + 11.0) / 256.0).rg, wxD = texture2D(uTfTex, vFogWorld.xz * 0.5 / 256.0).rg;',
          '    float wxRt = (abs(wxDl) - 0.8) / 0.35, wxFd = clamp(0.2 + 1.75 * smoothstep(0.3, 0.7, 0.3 * wxC.r + 0.2 * wxC.g + 0.25 * wxD.r + 0.25 * wxA.g), 0.1, 2.3) * (1.0 - 0.35 * exp(-wxRt * wxRt));',
          '    wxMm = uWaterP.y * (1.0 - exp(-wxDl * wxDl / 8.8) * (1.0 - wxQ.g)) * wxFd * (1.0 - 0.85 * vRoofK);',
          '    float wxB = wxA.r - 0.5, wxF = wxD.g - 0.5;',
          '    wxW = 1.0 - exp(-wxMm / 0.4); wxW = clamp(wxW * (1.0 + (0.44 * wxB + 0.16 * wxF) * (1.0 - wxW)), 0.0, 1.0);',
          '    float wxLv = clamp((wxMm - 0.35) / 2.05, 0.0, 1.0), wxSh = max(1.05 - 0.45 * wxLv, 1.25 - 5.45 * wxLv);',
          '    float wxRel = max(wxQ.r, 0.85 * smoothstep(0.66, 0.98, abs(vTrk.y) / min(vHw, 1000.0))) + 0.16 * wxB + 0.07 * wxF;',
          '    wxP = wxMm > 0.02 ? smoothstep(wxSh - 0.04, wxSh + 0.08, wxRel) : 0.0;',
          '    wxFilm = smoothstep(0.15, 2.0, wxMm); wxK = smoothstep(0.0, 0.85, wxW);',
          '    diffuseColor.rgb *= max(1.0 - uWetK.x * (wxK * ' + WET_ALB.toFixed(4) + ' * uWetDark.x + 0.12 * wxP), 0.05);',
          '#else',
          '    wxP = smoothstep(0.5 - 0.14 * uWet, 0.74, wxN(vFogWorld.xz * 0.28)); wxK = clamp(uWet * 1.4, 0.0, 1.0);',
          '    diffuseColor.rgb *= max(1.0 - uWet * uWetK.x * uWetDark.x * (' + WET_ALB.toFixed(4) + ' + 0.24 * wxP), 0.05);',
          '#endif',
          '  }',
          '#else',
          '#ifdef R3_TRK',
          '  vec4 wxQ = texture2D(uWaterTex, vec2(vTrk.x / uWaterP.x, 0.5));',
          '  float wxDl = vTrk.y - vTrk.z, wxOn = exp(-wxDl * wxDl / 8.8);',
          '  float wxMm = uWaterP.y * (1.0 - wxOn * (1.0 - wxQ.g)) * wxField(vFogWorld.xz, vTrk.y, wxDl) * (1.0 - 0.85 * vRoofK);', // (no rain falls in a tunnel: its road has only what the cars carry in)
          '  float wxB = wxN(vFogWorld.xz * 0.11) - 0.5, wxF = wxN(vFogWorld.xz * 0.43) - 0.5;',
          '  float wxW = 1.0 - exp(-wxMm / 0.4); wxW = clamp(wxW * (1.0 + (0.44 * wxB + 0.16 * wxF) * (1.0 - wxW)), 0.0, 1.0);',
          '  float wxLv = clamp((wxMm - 0.35) / 2.05, 0.0, 1.0), wxSh = max(1.05 - 0.45 * wxLv, 1.25 - 5.45 * wxLv);',
          '  float wxRel = max(wxQ.r, 0.85 * smoothstep(0.66, 0.98, abs(vTrk.y) / min(vHw, 1000.0))) + 0.16 * wxB + 0.07 * wxF;',
          '  float wxP = wxMm > 0.02 ? smoothstep(wxSh - 0.04, wxSh + 0.08, wxRel) : 0.0;', // (a soft shore: a hard one drew each puddle as an outlined sheet)
          '  float wxPost = ' + (wk[1] >= 1 && opaque && !cut ? 'uWetPost' : '0.0') + ';', // (js/r3-post.js wetPass gives this road its reflections: the mark in the alpha above, the same condition)
          '  float wxFilm = smoothstep(0.15, 2.0, wxMm), wxK = smoothstep(0.0, 0.85, wxW);', // (over the whole range of depths: at 1.1 mm all of a rain race's road was as wet as it could be, and even)
          '  diffuseColor.rgb *= max(1.0 - uWetK.x * (wxK * ' + WET_ALB.toFixed(4) + ' * uWetDark.x + 0.12 * wxP), 0.05);',
          '#else',
          '  float wxPost = 0.0;',
          '  float wxP = smoothstep(0.5 - 0.14 * uWet, 0.74, wxN(vFogWorld.xz * 0.28) * 0.6 + wxN(vFogWorld.xz * 1.1) * 0.4), wxK = clamp(uWet * 1.4, 0.0, 1.0);',
          '  diffuseColor.rgb *= max(1.0 - uWet * uWetK.x * uWetDark.x * (' + WET_ALB.toFixed(4) + ' + 0.24 * wxP), 0.05);',
          '#endif',
          '#endif'].join('\n'))
        .replace('#include <roughnessmap_fragment>', ['#include <roughnessmap_fragment>',
          '#ifdef R3_TRK',
          // (2026-12-21, owner: a wet road is not a distorted mirror. A film a millimetre deep over stones that stand
          // out of it is still a rough surface, damp 0.46 and wet 0.34, more in rain, the drops pitting it; it was
          // 0.08, as smooth as a car's paint. Only standing water is smooth, and rain ruffles that too)
          '  roughnessFactor = mix(roughnessFactor, 0.46, smoothstep(0.05, 0.5, wxW) * uWetK.y);',
          '  roughnessFactor = mix(roughnessFactor, 0.27 + 0.05 * uWaterP.z, wxFilm * uWetK.y);',
          '  roughnessFactor = mix(roughnessFactor, 0.1 + 0.06 * uWaterP.z, wxP);',
          '#else',
          '  roughnessFactor = mix(roughnessFactor, mix(max(roughnessFactor * 0.45, 0.3), 0.14, wxP), clamp(uWet * uWetK.y * 1.4, 0.0, 1.0));',
          '#endif'].join('\n'))
        // (water sends back half of what bare stone does, 2 % face on: the sun's glare on a damp road, spread as wide as a
        // damp road spreads it, was twice what it should be, and the road ahead stood pale and warm)
        .replace('#include <lights_physical_fragment>', '#include <lights_physical_fragment>\n  material.specularColor = mix(material.specularColor, vec3(0.02), wxK);')
        .replace('#include <normal_fragment_maps>', ['#include <normal_fragment_maps>',
          // (the water fills the stones: the surface's bumps go flat in puddles and mostly under a film)
          '#if defined( R3_TRK ) && !defined( FLAT_SHADED )',
          '  normal = normalize(mix(normal, normalize(vNormal) * faceDirection, clamp(0.9 * wxP + 0.45 * wxFilm * wxW, 0.0, 1.0)));',
          '#endif'].join('\n'));
    }
    if (ao) {
      // skylight occlusion near the road: height above the car's own ground (the mesh's origin
      // sits at the car's ground, or at the wheel centre for tyres, hence ao.lift)
      // (plus the car's own shade, traced once per model: aSky, js/r3-carshade.js; 1 where a mesh has none)
      sh.vertexShader = 'varying float vAOh; attribute vec2 aSky; varying vec2 vSky; uniform float uAOLift;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n  vSky = aSky;\n  vAOh = (modelMatrix * vec4(transformed, 1.0)).y - modelMatrix[3].y + uAOLift;');
      sh.fragmentShader = 'varying float vAOh; varying vec2 vSky; uniform float uCarSelfK; uniform float uCarAOK; uniform float uAOk; uniform float uCarDeep; uniform vec4 uCarDeepR; uniform vec2 uCarAmb; uniform float uCarSpec; uniform float uCarSkyShow;\n' + sh.fragmentShader.replace('#include <aomap_fragment>', [
        '#include <aomap_fragment>',
        '  {',
        '    float aoUp = 2.0 * r3Su - 1.0;',
        '    float aoAmt = 0.6 + 0.4 * (1.0 - clamp(aoUp, 0.0, 1.0));', // surfaces that face up still see the sky
        '    float aoG = 1.0 - aoAmt * uAOk * uCarAOK * (1.0 - smoothstep(0.0, 0.8, vAOh));',
        '    reflectedLight.indirectDiffuse *= aoG; reflectedLight.indirectSpecular *= aoG;',
        // the car's own shade: the sky light, and the sky's reflection a little more (a reflection
        // comes from one direction, more often a hidden one where the surface is shut in)
        // (low down and shut in, the diffuser, the floor's underside, the ducts behind the wheels: the road they face lies in the
        // car's own shadow, so no light comes back off it and the shade counts in full. F7's under-car shade, 0.9 by default (the owner's, 2026-12-22):
        // at 0 all of this is as it was)
        '    float r3Dp = uCarDeep * (1.0 - smoothstep(uCarDeepR.x, uCarDeepR.y, vAOh)) * (1.0 - smoothstep(uCarDeepR.z, uCarDeepR.w, vSky.y));',
        // (what the open ground throws back up, uGnd, does not reach the car's low parts, wings and floor: the road they face lies in
        // the car's own shadow. There the ground gives no more than the 0.4 of the sky's light it always did, each surface by how far it faces down)
        '    float r3Gs = mix((r3Su + (1.0 - r3Su) * min(uGnd.w, 0.4)) / r3Sd, 1.0, smoothstep(0.45, 0.95, vAOh));',
        // (0.06: what the parts pass between themselves, so the darkest corner keeps its shape)
        '    float sk = mix(mix(1.0, clamp(vSky.x, 0.0, 1.0), uCarSelfK), 0.06 + 0.94 * clamp(vSky.y, 0.0, 1.0), r3Dp);',
        '    reflectedLight.indirectDiffuse *= sk; reflectedLight.indirectSpecular *= sk * sqrt(sk);',
        // (judge round 3: shaded tyres and the underbody went navy, B/R 1.9 against F1 25's 1.0 to 1.4, and
        // near black (tyre sidewall Y 0.015 in the chase view against 0.07 to 0.10). The light the car
        // gets in shade keeps only part of the sky's blue (uCarAmb.x) and is stronger (uCarAmb.y): the
        // road and the car's own paint bounce a neutral light into it that the sky probe does not hold)
        // (its colour is taken out above, before the lamps: uCarAmb.x)
        // (a mirror shows the sky as it is seen: the reflection map holds it at the level of the light it gives, and a clear
        // sky is shown brighter than that (render3d.js skyShow, F7 skyClear), so what a surface mirrors from above the
        // horizon is brought up to the sky in view. Judge round 5: the car's top surfaces were near black under a bright sky)
        '    float r3Up = smoothstep(0.0, 0.25, inverseTransformDirection(reflect(-geometryViewDir, normal), viewMatrix).y), r3Ss = uCarSpec * mix(1.0, uCarSkyShow, r3Up);',
        '    reflectedLight.indirectDiffuse *= r3Gs * mix(uCarAmb.y, min(uCarAmb.y, 1.0), r3Dp); reflectedLight.indirectSpecular *= r3Gs * r3Ss;',
        '#ifdef USE_CLEARCOAT',
        // (the coat over the carbon down there mirrors the same dark: it took none of the shade)
        '    clearcoatSpecularIndirect *= r3Ss * mix(1.0, sk * sqrt(sk), r3Dp);',
        '#endif',
        '  }'].join('\n'))
        // The shade's light on a car keeps only part of the sky's blue (uCarAmb.x). It is the light that loses its colour, not
        // the paint it falls on: the paint is divided out first, and it is done before any lamp is added. (It used to be done
        // last, on light and paint together. By day the sun's own light hid it; at night all of a car's light went through it,
        // so a red car under the floodlights kept 15 per cent of its red and came out grey pink. 2026-12-23)
        // A channel the paint has next to nothing of says nothing about the light, so it is left out of the light's mean.
        .replace('  if (uFloodOn > 0.0) { reflectedLight.directSpecular *=', m => [
          '  { vec3 caK = step(vec3(0.004), diffuseColor.rgb) * vec3(0.2126, 0.7152, 0.0722); float caW = caK.x + caK.y + caK.z;',
          '    if (caW > 0.0) { vec3 caI = reflectedLight.indirectDiffuse / max(diffuseColor.rgb, vec3(0.004)); reflectedLight.indirectDiffuse = mix(diffuseColor.rgb * dot(caI, caK) / caW, reflectedLight.indirectDiffuse, uCarAmb.x); } }',
        ].join('\n') + '\n' + m);
    }
    if (mac) {
      sh.vertexShader = sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n  vMacroW = (modelMatrix * vec4(transformed, 1.0)).xz;');
      const f = n => n.toFixed(3);
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <map_fragment>', '#include <map_fragment>\n' + FAR_AVG + '\n' +
          (mac.lawn ? '  float mcr = 0.5;\n' : `  float mcr = texture2D(macroMap, vMacroW / uMacP.x).r * 0.6 + texture2D(macroMap, vMacroW / (uMacP.x * 0.21)).g * 0.4;\n`) +
          `  diffuseColor.rgb *= mix(1.0 - uMacP.y, 1.0 + uMacP.y, mcr);` +
          (mac.lawn ? '\n  diffuseColor.rgb *= lawnTint(vMacroW, cameraPosition) * lawnFar(vMacroW, vFogWorld, cameraPosition, uSunDir);\n'
            + '  { vec4 gmT = texture2D(uGrassMask, (vMacroW - uGrassMaskB.xy) / uGrassMaskB.zw); lawnFeet(diffuseColor.rgb, gmT);\n'
            // (how many blades a pixel holds: the finer way across it, held by the filter's sixteen steps along it)
            + '    vec2 pA = dFdx(vMacroW), pB = dFdy(vMacroW); float fa = length(pA), fb = length(pB), fp = max(min(fa, fb), max(fa, fb) / 16.0);\n'
            + '\n#ifdef USE_AOMAP\n    float rank = texture2D(aoMap, vAoMapUv).g;\n#else\n    float rank = 0.5;\n#endif\n    diffuseColor.rgb = lawnGrade(diffuseColor.rgb, rank, smoothstep(0.002, 0.03, fp));\n'
            // bare soil: the core of a dead patch, and right at the foot of a post or a wall, where the strimmer, rain splash and feet wear it
            + '    float foot = smoothstep(0.94, 1.16, gmT.g + (lawnNz.z - 0.5) * 0.6) * 0.5, bare = clamp(max(foot, lawnSoil) * 1.6 - rank * 0.6, 0.0, 1.0);\n'
            + '    diffuseColor.rgb = mix(diffuseColor.rgb, mix(vec3(0.108, 0.094, 0.071), vec3(0.185, 0.166, 0.125), smoothstep(0.14, 0.27, uSward.x)) * (0.75 + 0.5 * lawnNz.y) * (1.0 - 0.22 * lawnRut), bare);\n'
            // daisies in loose clusters on the lush circuits, a centimetre and a bit across; past what a pixel can hold, their share of white
            + '#ifndef R3_LITE\n    if (uSward.x < 0.24) { float dc = smoothstep(0.58, 0.76, lawnNz.w * 0.55 + lawnNz.x * 0.45) * (1.0 - bare); if (dc > 0.0) {\n'
            + '      vec2 dw = vMacroW * 13.0, di = floor(dw); float dh = tfH(di), dr = 0.075 + 0.03 * tfH(di + 7.7), da = fp * 13.0; vec2 dq = fract(dw) - 0.5 - (vec2(tfH(di + 3.1), tfH(di + 5.3)) - 0.5) * 0.7;\n'
            + '      float dn = 1.0 - smoothstep(dr - da, dr + da, length(dq)), dk = mix(step(1.0 - 0.07 * dc, dh) * dn, 0.07 * dc * 0.025, smoothstep(0.10, 0.35, da));\n'
            + '      diffuseColor.rgb = mix(diffuseColor.rgb, mix(vec3(0.62, 0.62, 0.58), vec3(0.55, 0.40, 0.03), (1.0 - smoothstep(0.02, 0.035, length(dq))) * step(da, 0.05)) * mix(1.0, 0.35, uFloodOn), dk); } }\n#endif\n }\n'
            + '#ifdef USE_FOG\n  float fFar = smoothstep(110.0, 520.0, length(vFogWorld - cameraPosition));\n  if (fFar > 0.001) {\n    vec2 fW = vFogWorld.xz;\n    float fA = textureLod(uFarTex, fW / 1500.0, 2.0).g, fB = textureLod(uFarTex, fW / 530.0 + 0.4, 1.0).g;\n    vec3 fC = mix(diffuseColor.rgb, lawnTune(uFarLawn.rgb) * 0.45 * (0.5 + dot(diffuseColor.rgb, vec3(1.2))), uFarLawn.a);\n    fC *= 0.64 + fA * 0.76 + smoothstep(0.34, 0.16, fB) * 0.08;\n    fC = mix(fC, fC * vec3(1.16, 1.03, 0.72), smoothstep(0.3, 0.6, fB) * uFarLawn.a);\n    fC = mix(fC, fC * vec3(0.56, 0.6, 0.54), smoothstep(0.34, 0.62, fA * 0.65 + fB * 0.5));\n    fC = mix(fC, vec3(0.74, 0.68, 0.46) * (0.9 + fA * 0.3), smoothstep(650.0, 1500.0, length(vFogWorld - cameraPosition)) * uFarLawn.a * 0.6);\n    diffuseColor.rgb = mix(diffuseColor.rgb, fC, fFar);\n  }\n#endif' : ''))
        .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\n' +
          `  roughnessFactor = clamp(roughnessFactor * mix(1.0 - uMacP.z, 1.0 + uMacP.z, 1.0 - mcr), 0.04, 1.0);` +
          // turf is a matte tangle of blades: the photo's own 0.55 left a glassy sky sheen on it
          (mac.lawn ? `\n  roughnessFactor = ${f(LAWN_ROUGH)};` : ''));
      if (mac.lawn) {
        // (the sward's own shade is in its picture; its second map is each blade's rank, neither occlusion nor metal)
        sh.fragmentShader = sh.fragmentShader.replace('#include <aomap_fragment>', '').replace('#include <metalnessmap_fragment>', 'float metalnessFactor = 0.0;');
        // turf is a matte tangle: no mirror-like glancing reflection off it toward a low sun
        sh.fragmentShader = sh.fragmentShader.replace('#include <opaque_fragment>', '#include <opaque_fragment>\n#ifdef USE_FOG\n  if (uRingH.w > 0.0) { float rP = textureLod(uFarTex, vFogWorld.xz / 2300.0, 2.0).g, rQ = textureLod(uFarTex, vFogWorld.xz / 640.0 + 0.3, 1.0).g; vec3 rC = uFogCol * uFootT * (0.82 + rP * 0.2 + rQ * 0.2); rC = mix(rC, rC * vec3(0.84, 0.84, 0.8), smoothstep(0.36, 0.72, rP * 0.6 + rQ * 0.6)); rC = mix(rC, vec3(0.03, 0.042, 0.026), smoothstep(0.53, 0.62, rP * 0.7 + rQ * 0.46) * step(0.75, uRingH.w)); gl_FragColor.rgb = mix(gl_FragColor.rgb, rC, smoothstep(uRingH.z * 0.62, uRingH.z * 0.86, length(vFogWorld.xz - uRingH.xy))); }\n#endif');
        sh.fragmentShader = sh.fragmentShader.replace('#include <lights_fragment_end>', '#include <lights_fragment_end>\n  reflectedLight.directSpecular *= 0.06 + 0.5 * diffuseColor.rgb; reflectedLight.indirectSpecular *= 0.15 + 0.6 * diffuseColor.rgb;\n  { vec3 gV = normalize(cameraPosition - vFogWorld); reflectedLight.directDiffuse *= mix(1.0, lawnSun(dot(gV, uSunDir), uSunDir.y, 0.85 * (1.0 - 0.6 * gV.y) * (1.0 - uFloodOn)), smoothstep(-0.02, 0.1, uSunDir.y)); }');
        // the tufts tilt the surface: the gradient of the tuft field, in world space, into the view-space normal
        sh.fragmentShader = sh.fragmentShader.replace('#include <normal_fragment_maps>', [
          '#include <normal_fragment_maps>',
          // (a low sun: blades let light through and the picture's own hollows are dark already, so the relief is eased, or every
          // blade turned a little from the sun went black; and blades stand up on a slope too: ground that falls a few degrees
          // away from a sun as low as that is not dark, as js/r3-grass.js has it for the 3D ones)
          '  { float lowS = mix(0.22, 1.0, smoothstep(0.1, 0.6, uSunDir.y)); normal = normalize(mix(mix((viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz, nonPerturbedNormal, 0.5 + 0.5 * lowS), normal, lowS) + (viewMatrix * vec4(lawnTilt.x, 0.0, lawnTilt.y, 0.0)).xyz * uSward.z * lowS * lawnFarK(vFogWorld, cameraPosition)); }'].join('\n'));
      }
    }
  }

  // A car's detail levels dissolve into one another: the fade value comes down the normal matrix's
  // scale (F1.R3Car lodHook: 0 steady, 0 to 1 coming in, 1 to 2 going out). Going and coming keep
  // exactly opposite pixels, so nothing shows through. Interleaved gradient noise, moved each frame.
  const LOD_CUT = [
    '  if (vLodF > 0.004) {',
    '    float lodN = fract(52.9829189 * fract(dot(gl_FragCoord.xy + uLodJit, vec2(0.06711056, 0.00583715))));',
    '    if (vLodF <= 1.002 ? lodN > vLodF : lodN < vLodF - 1.0) discard;',
    '  }'].join('\n');
  // The halo from the driver's seat, when the player asks for it gone (Settings: Halo): cut only within
  // arm's reach of the camera, so every other car keeps its halo. The centre pillar, foot and all, is its own
  // draw on the full-detail body (HALO_PILLAR, js/r3-car.js splitHalo) and goes whole; the hoop's sides round
  // the cockpit opening and its top go by their place in the car's own frame (much the same on every model),
  // as does the pillar on the lower detail levels.
  const HALO_CUT = [
    '  if (uHalo.x > 1.5 && length(vViewPosition) < 1.7) {',
    '#ifdef HALO_PILLAR',
    '    discard;',
    '#else',
    '    vec3 hp = vHaloP; float az = abs(hp.z), py = 0.97 - 0.69 * (hp.x - 0.75);',
    // (all of the car above 0.8 m ahead of the driver's head; beside and behind it only the hoop's
    // sides, so the airbox and the driver's own helmet stay; and the pillar down toward the nose)
    '    float hoop = step(0.8, hp.y) * step(0.1, hp.x) * step(hp.x, 1.3) * max(step(0.5, hp.x), step(0.15, az) * step(az, 0.45));',
    '    float front = step(0.55, hp.x) * step(hp.x, 1.2) * step(az, 0.09) * step(max(0.75, py - 0.08), hp.y);',
    '    if (hoop + front > 0.5) discard;',
    '#endif',
    '  }'].join('\n');
  // (the scale also carries the car's row in the soft-body texture, three per row: fade + 3 x row)
  function patchLodFade(sh) {
    sh.uniforms.uLodJit = U.uLodJit; sh.uniforms.uHalo = U.uHalo;
    sh.vertexShader = 'varying float vLodF; varying vec3 vHaloP; varying vec3 vHaloN;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n  vHaloP = position; vHaloN = normal;\n  { float lodS = length(normalMatrix[0]) - 1.0; vLodF = lodS - 3.0 * floor(lodS / 3.0 + 0.25); }');
    // (only where the shader has the view position: the lit materials)
    const halo = /varying vec3 vViewPosition/.test(sh.fragmentShader) ? '\n' + HALO_CUT : '';
    sh.fragmentShader = 'varying float vLodF; varying vec3 vHaloP; varying vec3 vHaloN; uniform float uLodJit; uniform vec2 uHalo;\n' + sh.fragmentShader.replace('#include <clipping_planes_fragment>', '#include <clipping_planes_fragment>\n' + LOD_CUT + halo);
  }

  // Crash damage on the GPU. Every body vertex is tied to the two nearest pieces of the car's
  // structure (aSkI: node pairs, aSkT: the place along each beam and its weight; js/r3-damage.js
  // bindGeo) and moves with them; its normal turns as its beam turned, so a bent panel shades as
  // bent. Where the structure was strained the panel crumples (a small ripple along the normal,
  // with the normal tilted to match, sharpened to facets per pixel), and the paint is scraped
  // through to the carbon under it, ragged at the edge. A car with no row (every undamaged car)
  // skips all of it on one test per draw; the CPU no longer reshapes or re-uploads the model.
  const SOFT_NOISE = [
    'float sfH(vec3 p) { return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453); }',
    'float sfN(vec3 p) { vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);',
    '  return mix(mix(mix(sfH(i), sfH(i + vec3(1, 0, 0)), f.x), mix(sfH(i + vec3(0, 1, 0)), sfH(i + vec3(1, 1, 0)), f.x), f.y),',
    '             mix(mix(sfH(i + vec3(0, 0, 1)), sfH(i + vec3(1, 0, 1)), f.x), mix(sfH(i + vec3(0, 1, 1)), sfH(i + vec3(1, 1, 1)), f.x), f.y), f.z); }'].join('\n');
  const SOFT_VERT_PARS = [
    'uniform highp sampler2D uSoftTex;',
    'attribute vec4 aSkI; attribute vec4 aSkT;',
    'varying float vSoftD; varying vec3 vSoftP;',
    SOFT_NOISE,
    // turn n by the rotation that takes unit vector r to unit vector c
    'vec3 sfRot(vec3 n, vec3 r, vec3 c) { vec3 k = cross(r, c); float d = dot(r, c); return n * d + cross(k, n) + k * (dot(k, n) / max(1.0 + d, 1e-3)); }',
    'void sfBeam(int a, int b, float t, float w, int row, vec3 n0, inout vec3 off, inout float dm, inout vec3 ns) {',
    '  vec4 Ra = texelFetch(uSoftTex, ivec2(a, 0), 0), Rb = texelFetch(uSoftTex, ivec2(b, 0), 0);',
    '  vec4 Pa = texelFetch(uSoftTex, ivec2(a, row), 0), Pb = texelFetch(uSoftTex, ivec2(b, row), 0);',
    '  off += w * mix(Pa.xyz - Ra.xyz, Pb.xyz - Rb.xyz, t); dm += w * mix(Pa.w, Pb.w, t);',
    '  vec3 r = Rb.xyz - Ra.xyz, c = Pb.xyz - Pa.xyz; float rl = length(r), cl = length(c);',
    '  ns += w * (rl > 1e-4 && cl > 1e-4 ? sfRot(n0, r / rl, c / cl) : n0); }'].join('\n');
  const SOFT_VERT = [
    '#include <beginnormal_vertex>',
    '  vec3 sfOff = vec3(0.0); vSoftD = 0.0; vSoftP = position;',
    '  { float sfS = length(normalMatrix[0]) - 1.0; int sfRow = int(floor(sfS / 3.0 + 0.25));',
    '    if (sfRow > 0 && aSkT.y + aSkT.w > 0.0) {',
    '      vec3 sfN0 = objectNormal, sfNs = vec3(0.0);',
    '      if (aSkT.y > 0.0) sfBeam(int(aSkI.x), int(aSkI.y), aSkT.x, aSkT.y, sfRow, sfN0, sfOff, vSoftD, sfNs);',
    '      if (aSkT.w > 0.0) sfBeam(int(aSkI.z), int(aSkI.w), aSkT.z, aSkT.w, sfRow, sfN0, sfOff, vSoftD, sfNs);',
    '      objectNormal = dot(sfNs, sfNs) > 1e-8 ? normalize(sfNs) : sfN0;',
    '      float sfC = smoothstep(0.15, 0.85, vSoftD);',
    '      if (sfC > 0.0) {',
    '        vec3 q = position * 15.0; float e = 0.3, n0 = sfN(q);',
    '        vec3 g = vec3(sfN(q + vec3(e, 0.0, 0.0)), sfN(q + vec3(0.0, e, 0.0)), sfN(q + vec3(0.0, 0.0, e))) - n0;',
    '        g *= 15.0 / e; float amp = 0.02 * sfC;',
    '        sfOff += objectNormal * (n0 - 0.5) * amp;',
    '        objectNormal = normalize(objectNormal - (g - objectNormal * dot(g, objectNormal)) * amp);',
    '      }',
    '    }',
    '  }'].join('\n');
  const SOFT_FRAG_PARS = 'varying float vSoftD; varying vec3 vSoftP; float sfScr = 0.0;\n' + SOFT_NOISE;
  // (derivatives are taken outside any branch: inside one that differs pixel to pixel they are undefined)
  const SOFT_SURF = [
    '#include <metalnessmap_fragment>',
    '  float sfDmg = vSoftD; vec2 sfW = vec2(vSoftP.x + vSoftP.y, vSoftP.z - vSoftP.y) * 140.0; float sfWf = max(fwidth(sfW.x), fwidth(sfW.y));',
    '  if (sfDmg > 0.02) {',
    '    float sfA = sfN(vSoftP * 11.0) * 0.6 + sfN(vSoftP * 41.0) * 0.4;',
    '    roughnessFactor = mix(roughnessFactor, max(roughnessFactor, 0.55), smoothstep(0.03, 0.4, sfDmg) * 0.6);',
    '    sfScr = smoothstep(0.0, 0.06, sfDmg * 1.25 - 0.42 - sfA * 0.5);',
    '    float sfEdge = sfScr * (1.0 - sfScr) * 4.0;',
    // a 2/2 twill of 3 mm tows, faded to its average where a pixel holds several
    '    float sfTw = mod(floor(sfW.x) + floor(sfW.y), 4.0) < 2.0 ? 1.0 : 0.0;',
    '    vec3 sfCf = vec3(0.028) * (1.0 + (sfTw - 0.5) * 0.55 * (1.0 - smoothstep(0.35, 1.0, sfWf)));',
    '    diffuseColor.rgb = mix(diffuseColor.rgb, sfCf, sfScr);',
    '    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.32), sfEdge * 0.4);',
    '    roughnessFactor = mix(roughnessFactor, 0.45, sfScr);',
    '    metalnessFactor = mix(metalnessFactor, 0.0, sfScr);',
    '  }'].join('\n');
  const SOFT_NORMAL = [
    '#include <normal_fragment_maps>',
    '  { vec3 sfF = normalize(cross(dFdx(vViewPosition), dFdy(vViewPosition))); sfF *= dot(sfF, normal) < 0.0 ? -1.0 : 1.0;',
    '    float sfK = smoothstep(0.2, 0.9, vSoftD) * 0.5;',
    '    if (sfK > 0.0) normal = normalize(mix(normal, sfF, sfK)); }'].join('\n');
  function patchSoft(sh) {
    if (!sh.vertexShader.includes('#include <beginnormal_vertex>')) return;
    sh.uniforms.uSoftTex = U.uSoftTex;
    sh.vertexShader = SOFT_VERT_PARS + '\n' + sh.vertexShader
      .replace('#include <beginnormal_vertex>', SOFT_VERT)
      .replace('#include <begin_vertex>', '#include <begin_vertex>\n  transformed += sfOff;');
    let f = SOFT_FRAG_PARS + '\n' + sh.fragmentShader;
    if (f.includes('#include <metalnessmap_fragment>')) f = f.replace('#include <metalnessmap_fragment>', SOFT_SURF);
    if (f.includes('#include <normal_fragment_maps>')) f = f.replace('#include <normal_fragment_maps>', SOFT_NORMAL);
    f = f.replace('#include <lights_physical_fragment>', '#include <lights_physical_fragment>\n#ifdef USE_CLEARCOAT\n  material.clearcoat *= 1.0 - sfScr;\n#endif');
    sh.fragmentShader = f;
  }

  // The car's shaders read per-vertex attributes some meshes do not carry: aSky (the car's traced
  // shade, js/r3-carshade.js; not on the wheels) and, on the tyres, aWc (the wheel centre in a
  // merged set of wheels). WebGL gives a missing attribute whatever value the last draw left in
  // its slot, not one of its own (three sets a material's defaults only when a mesh's vertex
  // setup is first made), so a tyre read the shade of whatever was drawn before it and flickered
  // between bright and dark. Each car mesh gets the real attributes when its tree is patched:
  // aSky 1 (open sky; the bake replaces it where it runs) and aWc 0 (a single wheel's centre).
  // Debris pieces copy their part's attributes, so they carry them too.
  // (and the soft-body binding, js/r3-damage.js: none until the body is bound, weight 0 moves nothing)
  function fillCarAttrs(geo, tyre) {
    const P = geo.attributes.position;
    if (!P) return;
    if (!geo.attributes.aSky) geo.setAttribute('aSky', new THREE.BufferAttribute(new Uint8Array(P.count * 2).fill(255), 2, true));
    if (!geo.attributes.aSkI) geo.setAttribute('aSkI', new THREE.BufferAttribute(new Uint16Array(P.count * 4), 4));
    if (!geo.attributes.aSkT) geo.setAttribute('aSkT', new THREE.BufferAttribute(new Uint8Array(P.count * 4), 4, true));
    if (tyre && !geo.attributes.aWc) geo.setAttribute('aWc', new THREE.BufferAttribute(new Float32Array(P.count * 3), 3));
    if (tyre && !geo.attributes.aWi) geo.setAttribute('aWi', new THREE.BufferAttribute(new Uint8Array(P.count), 1));
    if (tyre && !geo.attributes.aTyS) geo.setAttribute('aTyS', new THREE.BufferAttribute(new Float32Array(P.count * 2), 2)); // (zero: no rounded shoulder)
  }
  // Patch a lit material once. Basic/shader materials (sky, particles, UI decals) keep theirs.
  const FLOOD = { on: false }, PATCHED = new Set();
  function setFlood(on) {
    on = !!on;
    if (FLOOD.on === on) return;
    FLOOD.on = on;
    for (const m of PATCHED) m.needsUpdate = true;
  }
  // The floodlight towers' own fill (uTowerTex) costs one more texture unit in every lit shader. With
  // the sun's cascades also compiled in (a race that runs on into the night) the lawn's shader is past
  // the 16 a GPU gives and fails to link (the grass went black): the towers' fill is only compiled into
  // a race held at a night hour (render3d precompile, with R3Shadow.setNightOnly); otherwise the fill
  // stays the even uFloodAmb.
  // (The 16 are the fragment stage's own. What the vertex stage reads, the floodlight, city light, tunnel and zone maps, has 16 more and
  // counts only toward the two together, 32 at least. three.js held the sum of both against the 16 and warned at every draw of a town's
  // road, which reads 14 in the one and up to 4 in the other: in js/vendor/three.min.js its count is held against the 32 now. A shader
  // that does go past its own 16 still says so, it does not link.)
  const TOWER = { on: false };
  function setTowerFill(on) {
    on = !!on;
    if (TOWER.on === on) return;
    TOWER.on = on;
    for (const m of PATCHED) m.needsUpdate = true;
  }
  // Low and below (integrated graphics): every lit material compiled in its light version (R3_LITE). The same light, colours
  // and surfaces, worked out in far fewer steps: the grade read from a table, the sun's shadow from one filtered read, the
  // sky's reflection from one level of the probe, the ground's wear from fewer noises, the leaves lit at their corners.
  const LITE = { on: false };
  function setLite(on) {
    on = !!on;
    if (LITE.on === on) return;
    LITE.on = on;
    for (const m of PATCHED) m.needsUpdate = true;
  }
  // (a circuit in one of the big night cities: the city's light map is read)
  const CITYL_ON = { on: false };
  function setCityL(on) {
    on = !!on;
    if (CITYL_ON.on === on) return;
    CITYL_ON.on = on;
    for (const m of PATCHED) m.needsUpdate = true;
  }
  const TUN = { on: false };
  function setTun(on) {
    on = !!on;
    if (TUN.on === on) return;
    TUN.on = on;
    for (const m of PATCHED) m.needsUpdate = true;
  }
  function patch(m) {
    if (!m || m.userData.r3s || !(m.isMeshStandardMaterial || m.isMeshLambertMaterial || m.isMeshPhongMaterial)) return m;
    m.userData.r3s = true;
    PATCHED.add(m); m.addEventListener('dispose', () => PATCHED.delete(m));
    const mac = m.userData.macro || null, gr = m.userData.grass || null, ao = m.userData.carAO || null, wk = m.userData.wetK || null;
    if (mac && !U.macroMap.value) U.macroMap.value = F1.R3T.macro();
    const ex = m.userData.patchExtra || null, exKey = m.userData.patchKey || '', lf = !!m.userData.lodFade;
    const opaque = !m.transparent, sf = lf && !!ao;
    // One packed AO/rough/metal texture bound to three sampler slots costs two texture units for nothing;
    // read rough and metal through the aoMap sampler (the ground shader needed 17 units of 16).
    const armK = () => (m.aoMap && m.roughnessMap === m.aoMap ? 'R' : '') + (m.aoMap && m.metalnessMap === m.aoMap ? 'M' : '');
    m.onBeforeCompile = sh => { const ak = armK();
      if (ak.includes('R')) sh.fragmentShader = sh.fragmentShader.replace('#include <roughnessmap_pars_fragment>', '#define roughnessMap aoMap');
      if (ak.includes('M')) sh.fragmentShader = sh.fragmentShader.replace('#include <metalnessmap_pars_fragment>', '#define metalnessMap aoMap');
      patchShader(sh, mac, ao, wk, opaque, m.alphaTest > 0); if (ao) sh.fragmentShader = sh.fragmentShader.replace('reflectedLight.indirectDiffuse += uFloodAmb', 'reflectedLight.indirectDiffuse += uFloodCar * uFloodAmb').replace('#include <lights_fragment_maps>', '#include <lights_fragment_maps>\n#if defined( USE_ENVMAP ) && defined( RE_IndirectDiffuse )\n  iblIrradiance *= mix(mix(0.1, 1.0, 0.5 - 0.5 * inverseTransformDirection(normal, viewMatrix).y), 1.0, uCarNight);\n#endif').replace('uniform float uAmbK;', 'uniform float uCarNight; uniform float uAmbK;'); if (FLOOD.on) { sh.vertexShader = '#define R3_FLOOD\n' + sh.vertexShader; sh.fragmentShader = '#define R3_FLOOD\n' + (TOWER.on ? '#define R3_TOWERS\n' : '') + sh.fragmentShader; } if (TUN.on) { sh.vertexShader = '#define R3_TUN\n' + sh.vertexShader; sh.fragmentShader = '#define R3_TUN\n' + sh.fragmentShader; } if (gr) F1.R3Grass.patchShader(sh, gr); if (ex) ex(sh); if (lf) patchLodFade(sh); if (sf) patchSoft(sh);
      // (r3CityE: the map again per pixel, on the ground whose corners stand too far apart to hold a pool of light)
      if (CITYL_ON.on && FLOOD.on && !ao && !m.userData.noCity) { sh.vertexShader = '#define R3_CITYL\n' + CITYL + sh.vertexShader; const px = m.userData.cityPx; sh.fragmentShader = (px ? CITYL + 'uniform sampler2D uCityMap; uniform vec4 uCityBox; uniform float uFloodGain; vec4 cyT;\n' : '') + 'varying vec3 vCityL; uniform float uCityK;\n' + sh.fragmentShader.replace(/vec3 (totalDiffuse|outgoingLight) = reflectedLight\.directDiffuse/, q => '  reflectedLight.indirectDiffuse += ' + (px ? 'r3CityL(cyT, 0.0)' : 'vCityL') + ' * uCityK * BRDF_Lambert(diffuseColor.rgb); // (after all that dims the sky\'s light by night; at the sum itself, as the ground\'s textures bring their own occlusion step)\n  ' + q);
        // (the map's second half holds the race's own light, js/r3-cityfloor.js raceLight: a street's corners stand too far apart to carry its edge)
        if (px) sh.fragmentShader = sh.fragmentShader.replace('float r3FloodM(){ return (1.0 - vRoofK) * vFloodM * max(1.0 - smoothstep(uFloodH.z * 0.7, uFloodH.z * 1.8, vFogWorld.y - vFloodG), 0.06); }', 'float r3FloodM(){ return (1.0 - vRoofK) * cyT.a * uFloodGain; }').replace('void main() {', 'void main() {\n  cyT = texture2D(uCityMap, (vFogWorld.xz - uCityBox.xy) * uCityBox.zw + vec2(0.0, 0.5));'); }
      deadLights(sh);
      if (LITE.on) { liteFog(sh); const d = '#define R3_LITE\n'; sh.vertexShader = d + sh.vertexShader; sh.fragmentShader = d + sh.fragmentShader; } };
    m.customProgramCacheKey = () => 'r3s4' + armK() + (FLOOD.on ? 'F' + (TOWER.on ? 'W' : '') : '') + (TUN.on ? 'T' : '') + (CITYL_ON.on && FLOOD.on && !m.userData.noCity ? 'C' + (m.userData.cityPx ? 'p' : '') : '') + (LITE.on ? 'Z' : '') + (sf ? 's' : '') +(opaque ? 'o' : 't') + (mac ? '_m' + (mac.lawn ? 'L' : '') : '') + (gr ? '_grass' + (gr.uGBlade ? 'B' : '') + (gr.uGShell ? 'S' : '') : '') + (ao ? '_ao' : '') + (wk ? '_wet' + (wk[1] >= 1 && !(m.alphaTest > 0) ? 'R' : '') : '') + (ex ? '_x' + exKey : '') + (lf ? '_lf' : '');
    m.needsUpdate = true;
    return m;
  }
  // An unlit material holds one brightness whatever the light is, and the camera opens up seventy times from noon to a
  // floodlit night: skid marks went white, no entry signs and lamps blew out. A lamp is drawn over the camera's exposure
  // (uSelfK, one brightness in the picture), a painted thing at the light that falls on it (uLitK).
  function unlit(m, lamp) {
    const u = lamp ? 'uSelfK' : 'uLitK';
    m.onBeforeCompile = sh => { sh.uniforms[u] = U[u]; sh.fragmentShader = 'uniform float ' + u + ';\n' + sh.fragmentShader.replace('#include <color_fragment>', '#include <color_fragment>\n  diffuseColor.rgb *= ' + u + ';'); };
    m.customProgramCacheKey = () => 'unlit' + u;
    return m;
  }
  function patchTree(obj) {
    obj.traverse(o => {
      if (!o.material) return;
      const ms = Array.isArray(o.material) ? o.material : [o.material];
      ms.forEach(patch);
      if (o.isMesh && o.geometry) for (const m of ms) if (m.userData.carAO) fillCarAttrs(o.geometry, /^wtyre/.test(m.userData.patchKey || ''));
    });
  }

  // Radiance RGBE bytes (from tools/hdr_prep.py) to a half-float equirectangular texture
  function hdrTexture(a, k = 1, gd = null) { // (k: scales the light, render3d.js buildProbe; gd: the light of the ground, its groundOf, in place of the photo's own)
    const bin = atob(a.rgbe), n = a.w * a.h, half = a.w * (a.h >> 1);
    const data = new Uint16Array(n * 4), toHalf = THREE.DataUtils.toHalfFloat;
    for (let i = 0; i < n; i++) {
      const e = bin.charCodeAt(i * 4 + 3);
      const f = e ? k * Math.pow(2, e - 136) : 0;
      data[i * 4] = toHalf(bin.charCodeAt(i * 4) * f);
      data[i * 4 + 1] = toHalf(bin.charCodeAt(i * 4 + 1) * f);
      data[i * 4 + 2] = toHalf(bin.charCodeAt(i * 4 + 2) * f);
      data[i * 4 + 3] = toHalf(1);
      if (gd && i < half) { const v = gd.k * gd.sky * k * Math.min(1.8, Math.max(0.4, (bin.charCodeAt(i * 4) * 0.2126 + bin.charCodeAt(i * 4 + 1) * 0.7152 + bin.charCodeAt(i * 4 + 2) * 0.0722) * f / k / Math.max(1e-6, gd.L))); for (let q = 0; q < 3; q++) data[i * 4 + q] = toHalf(v * gd.c[q]); }
    }
    const t = new THREE.DataTexture(data, a.w, a.h, THREE.RGBAFormat, THREE.HalfFloatType);
    t.mapping = THREE.EquirectangularReflectionMapping;
    t.colorSpace = THREE.LinearSRGBColorSpace;
    t.magFilter = t.minFilter = THREE.LinearFilter;
    t.wrapS = THREE.RepeatWrapping;
    t.needsUpdate = true;
    return t;
  }

  // ---------- wear: a raced-on circuit, not a new one ----------
  // value noise on a hash (stable at world coordinates of kilometres)
  // (value noise read from a tiling texture: the road shaders ask for it many times a pixel)
  const NOISE = 'uniform sampler2D uTfTex;\nfloat wNoise(vec2 p) { return texture2D(uTfTex, p / 256.0).r; }';
  const LUM = 'vec3(0.2126, 0.7152, 0.0722)';
  // Far ahead the ground is seen so edge-on that a pixel covers a strip of a photo many times
  // longer than it is wide, beyond what anisotropic filtering samples (16 taps): the asphalt's
  // light stones and the kerbs' paint edges were caught on one frame and missed on the next, a
  // shimmer over the road ahead. There the photo is read once more, averaged over the strip's
  // full length, and blended in as the stretch grows.
  // (on every ground photo with macro variation, and on the asphalt and kerbs; once per shader,
  // always straight after three's map_fragment, where diffuseColor is still the material colour
  // times the photo: the averaged read replaces the photo there. The first version swapped them
  // by dividing by the photo, and a near-black texel made a pixel hundreds of times too bright
  // for a frame, which the bloom spread into a green, yellow or white flash on the road ahead)
  const FAR_AVG = [
    '#if defined( USE_MAP ) && !defined( R3_FARAVG )',
    '#define R3_FARAVG',
    '  { vec2 aDx = dFdx(vMapUv), aDy = dFdy(vMapUv); float aLx = length(aDx), aLy = length(aDy);',
    '    float aSt = smoothstep(6.0, 20.0, max(aLx, aLy) / max(min(aLx, aLy), 1e-7));',
    '    if (aSt > 0.0) { vec2 aM = aLx > aLy ? aDx : aDy, aN = vec2(-aM.y, aM.x);',
    '      diffuseColor.rgb = mix(diffuseColor.rgb, diffuse * textureGrad(map, vMapUv, aM, aN).rgb, aSt); } }',
    '#endif'].join('\n');
  const ext = (m, key, fn) => { m.userData.patchExtra = fn; m.userData.patchKey = key; return m; };

  // Track asphalt. The geometry carries trk = (distance along the lap, lateral offset, the
  // racing line's offset, braking/cornering load). The photo is a dark, brownish fresh
  // asphalt: it is lifted to the mid grey of a used circuit, then the racing line is
  // rubbered in, and tyre streaks run along the lap, densest on the line and heaviest where
  // cars brake and turn (with short skid marks there), while the edges stay dusty.
  // (the film's sky against the probe's, at the F7 row's 0.4: the material and js/r3-post.js wetPass use the same)
  const WET_SKY = 2.5;
  // An overcast sky is not even: the CIE standard one rises from 3/7 of its mean at the horizon to 9/7 overhead (the mean
  // being what it puts on level ground over pi). ocSky: its level by d.y, the height looked at. The deck and the haze under it
  // (js/render3d.js) and the wet road's mirror (wxSky here, js/r3-post.js wBase) all take it from here. Drawn even, the bright
  // band over the horizon closed the camera down, and the road under cloud with it.
  const OC_HORIZON = 3 / 7;
  const OC_SKY = 'float ocSky(float y){ return (3.0 + 6.0 * max(y, 0.0)) / 7.0; }';
  // How the water lies on the road: its depth here as a share of the lane's mean (0.1 to 2.3, about 1 on the whole). w the place,
  // d metres across from the centre line, dl metres from the racing line. A road is laid in passes some 3.6 m wide, each at
  // a level of its own, rolled in bands along the lap: so water lies in sheets and ribbons that run with the road, breaks
  // over the prouder stone, and stands along the joints; the wheels keep two tracks thinner than what lies between
  // (photographs of Silverstone and Spa in the wet). The road's shader and the reflections' (js/r3-post.js) take the same
  // field, so what is dark is what shines. (needs wxN, wxH)
  const WX_FIELD = 'float wxField(vec2 w, float d, float dl){ float al = (w.x * 0.73 + w.y * 0.31) * 0.13, u = d + 1.6 * (wxN(w * 0.045) - 0.5) + 0.9 * (wxN(w * 0.17 + 7.0) - 0.5);'
    + ' float ps = u / 3.6 + 0.35, pf = fract(ps), lv = mix(wxH(vec2(floor(ps), 3.0)), wxH(vec2(floor(ps) + 1.0, 3.0)), smoothstep(0.9, 1.0, pf)), jn = 1.0 - smoothstep(0.02, 0.08, abs(pf - 0.95));'
    + ' float b = 0.5 * wxN(vec2(u * 0.8, al + 11.0)) + 0.32 * wxN(vec2(u * 2.3, al * 2.1 + 5.0)) + 0.18 * wxN(vec2(u * 5.5, al * 4.7));'
    + ' float p = 0.45 * wxN(w * 0.23 + 3.0) + 0.33 * wxN(w * 0.61) + 0.22 * wxN(w * 2.1), rt = (abs(dl) - 0.8) / 0.35;'
    + ' return clamp((0.2 + 1.75 * smoothstep(0.3, 0.7, 0.5 * (b + p))) * (0.75 + 0.5 * lv) + 0.4 * jn * smoothstep(0.35, 0.6, p), 0.1, 2.3) * (1.0 - 0.35 * exp(-rt * rt)); }\n';
  // (wet stone's own light against dry, per step of the F7 wetDark row: the material above and the meter in js/r3-post.js)
  const WET_ALB = 0.36;
  // The same road for integrated graphics: the photo, its brightness and tint, the racing line's rubber with the baked tyre
  // marks, the cut and sealed repairs, the paver's lanes with their joints, the long bands of tone along the lap and the
  // dust at the edges, from four noise reads in place of some twenty. Left out: the mottle, the marbles, the finest breaks.
  const ASPH_LITE = [
    '#if defined( USE_MAP )',
    '  { vec2 aDx = dFdx(vMapUv), aDy = dFdy(vMapUv); vec3 aAvg = diffuse * textureLod(map, vMapUv, 12.0).rgb; float aSt = smoothstep(6.0, 20.0, max(length(aDx), length(aDy)) / max(min(length(aDx), length(aDy)), 1e-7)) * smoothstep(0.03, 0.3, max(length(aDx), length(aDy)));',
    '    diffuseColor.rgb = max(aAvg + (diffuseColor.rgb - aAvg) * uRdGrain * (1.0 - 0.7 * aSt), vec3(0.0)); }',
    '#endif',
    '  float aLum = dot(diffuseColor.rgb, ' + LUM + ');',
    '  diffuseColor.rgb = mix(vec3(aLum), diffuseColor.rgb, uRdSat) * uRdGain * uRdTint;',
    '  float aL = vTrk.y - vTrk.z, aW = vTrk.w, aQ = aL * aL, aCirc = clamp((uRubK - 0.3) / 0.7, 0.0, 1.0), aLoad = 0.3 + 0.7 * aW;',
    '  vec2 n1 = texture2D(uTfTex, vec2(vTrk.y * 4.0, vTrk.x * 0.09) / 256.0).rg, n2 = texture2D(uTfTex, vec2(vTrk.x * 0.025, vTrk.y * 0.55) / 256.0 + 0.121).rg, n3 = texture2D(uTfTex, vFogWorld.xz * 0.14 / 256.0).rg;',
    '  float aT = (abs(aL) - 0.82), aBand = exp(-aQ / 1.1), aWide = exp(-aQ / 7.0), aWider = exp(-aQ / 22.0);',
    '  float aTr = exp(-aT * aT / 0.07) * 0.87, aBreak = 0.55 + 0.45 * smoothstep(0.25, 0.8, n1.r);',
    '  vec4 aMk = texture2D(uMarks, vec2(vTrk.x / 128.0, clamp(aL / 16.0 + 0.5, 0.01, 0.99))) * step(abs(aL), 7.9);',
    '  float aRub = aTr * aBreak * (0.28 + 0.5 * aLoad) + aBand * (0.14 * aLoad + 0.08 * aCirc) + aWide * (0.1 + 0.05 * aCirc) + aWider * 0.05 + aMk.a * (0.6 + 0.6 * aLoad);',
    '  float aMkD = clamp((aMk.r * vZone.x + aMk.g * vZone.y + aMk.b * vZone.z) * uRdMarks * (0.55 + 0.45 * aCirc), 0.0, 0.8);',
    '  float aTx = clamp((aMk.a * (0.7 + 0.3 * aLoad) + 0.6 * texture2D(uMarks, vec2(0.37 - vTrk.x / 173.0, vTrk.y / 21.0 + 0.5)).a * step(abs(vTrk.y), 10.4)) * uRdTrax * (0.3 + 0.7 * aCirc), 0.0, 0.35);',
    '  float aTone = (1.0 - clamp(aRub * uRubK * uRdRub, 0.0, 0.5)) * (1.0 - aMkD) * (1.0 - aTx);',
    '  float pIn = 0.0, pSeal = 0.0;',
    '  if (aCirc < 0.5) { float pN = wNoise(vFogWorld.xz * 0.045) * 0.6 + n3.g * 0.4; pIn = smoothstep(0.61, 0.62, pN); pSeal = 1.0 - smoothstep(0.0, 0.01, abs(pN - 0.615)); }',
    '  else { float cL = floor(vTrk.x / 37.0), hR = fract(sin(cL * 12.9898 + 4.1) * 43758.5453); if (hR <= uRdPatchP && abs(vTrk.x) + abs(vTrk.y) > 0.5) {',
    '    float h2 = fract(hR * 91.7), h3 = fract(hR * 53.3), h4 = fract(hR * 17.1), h5 = fract(hR * 7.7), len = 6.0 + h3 * 18.0, xc = cL * 37.0 + 2.0 + h2 * (33.0 - len) + len * 0.5;',
    '    vec2 dd = vec2(abs(vTrk.x - xc) - len * 0.5, abs(vTrk.y - (h4 - 0.5) * 5.0) - (1.7 + h5 * 1.8)); float sd = max(dd.x, dd.y);',
    '    pIn = 1.0 - smoothstep(-0.03, 0.03, sd); pSeal = (1.0 - smoothstep(0.0, 0.07, abs(sd))) * 0.8; } }',
    '  aTone *= mix(1.0, 0.86, pIn * uRdPatch) * (1.0 - clamp(0.3 * pSeal * uRdSeal, 0.0, 1.0));',
    '  aTone *= 1.0 + uRdStreak * ((n2.r - 0.5) * 0.38 + (n3.r - 0.5) * 0.25);',
    '  float eD = vHw - abs(vTrk.y), eDu = 0.0;',
    '  if (eD < 50.0) { float lq = vHw + vTrk.y - 1.5, lI = floor(lq / 4.4), lJ = abs(lq - 4.4 * floor(lq / 4.4 + 0.5)), lFw = max(fwidth(vTrk.y), 1e-4);',
    '    float lLine = (1.0 - smoothstep(0.0, max(0.03, lFw), lJ)) * clamp(0.06 / lFw, 0.0, 1.0) * smoothstep(0.8, 1.2, eD) * 0.8;',
    '    aTone *= (1.0 + uRdLane * (fract(lI * 0.618 + 0.3) - 0.5) * 0.07) * (1.0 - 0.2 * uRdLane * lLine);',
    '    eDu = clamp((1.0 - smoothstep(0.1, 0.9 + 1.4 * n2.g, eD)) * (0.5 + 0.5 * n2.g) * uRdEdge, 0.0, 1.0); }',
    '  diffuseColor.rgb *= aTone * mix(vec3(1.0), vec3(1.3, 1.25, 1.16), eDu);'].join('\n');
  function asphaltWear(m, gain) {
    if (!U.uMarks.value) U.uMarks.value = F1.R3T.photo('marks', 1, false);
    return ext(m, 'asph', sh => {
      // (vHw: the road's half width, its two edge vertices sit at -hw and +hw; none on the pit lane, whose
      // line offset is 40 m out, nor on the run-off and side streets, offLine's lateral 11)
      sh.vertexShader = 'attribute vec4 trk; varying vec4 vTrk; varying float vHw; varying vec3 vZone; varying vec2 vMarb; uniform sampler2D uZones; uniform float uZoneL;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n  vTrk = trk; vHw = (abs(trk.z) > 20.0 || trk.y == 11.0) ? 1e4 : abs(trk.y);\n  vZone = texture2D(uZones, vec2(trk.x / uZoneL, 0.25)).rgb; vMarb = texture2D(uZones, vec2(trk.x / uZoneL, 0.75)).rg;');
      // (the circuit's traced sky shade on the racing road, js/r3-carshade.js bakeRoad: the sky
      // light and its reflection dimmed at the foot of walls, under bridges, between buildings;
      // side streets carry a lateral 11 m, outside the grid, and are left alone)
      sh.fragmentShader = sh.fragmentShader.replace('#include <aomap_fragment>', [
        '#include <aomap_fragment>',
        '  if (uRoadShadeOn > 0.5 && abs(vTrk.y - uRoadShadeP.y - uRoadShadeP.z * 0.5) < uRoadShadeP.z * 0.5) {',
        '    float rsk = max(mix(1.0, texture2D(uRoadShade, vec2(vTrk.x / uRoadShadeP.x, (vTrk.y - uRoadShadeP.y) / uRoadShadeP.z)).r, uRoadShadeK), 0.85 * vTunK);',
        '    reflectedLight.indirectDiffuse *= rsk; reflectedLight.indirectSpecular *= rsk;',
        '  }'].join('\n'));
      sh.fragmentShader = '#define R3_TRK\nvarying vec4 vTrk; varying float vHw; varying vec3 vZone; varying vec2 vMarb; uniform float uMarbK; uniform float uRdEdge; uniform float uRdLane; uniform float uRdStreak; uniform sampler2D uMarks; uniform float uRdMarks;\nuniform sampler2D uRoadShade; uniform vec3 uRoadShadeP; uniform float uRoadShadeOn; uniform float uRoadShadeK; uniform float uRubK;\nuniform float uRdGain; uniform float uRdSat; uniform vec3 uRdTint; uniform float uRdRub; uniform float uRdMarb; uniform float uRdPatch; uniform float uRdSeal; uniform float uRdDrift; uniform float uRdRough; uniform float uRdGrain; uniform float uRdMottle; uniform float uRdTrax; uniform float uRdPatchP;\n' + NOISE + '\n' + sh.fragmentShader
        .replace('#include <map_fragment>', [
          '#include <map_fragment>',
          '#ifdef R3_LITE', ASPH_LITE, '#else',
          FAR_AVG,
          // (uRdGrain: the photo's grain, its light and dark stones round its own average, 1 as photographed)
          '#ifdef USE_MAP',
          '  { vec3 aAvg = diffuse * textureLod(map, vMapUv, 12.0).rgb; diffuseColor.rgb = max(aAvg + (diffuseColor.rgb - aAvg) * uRdGrain, vec3(0.0)); }',
          '#endif',
          '  float aLum = dot(diffuseColor.rgb, ' + LUM + ');',
          '  diffuseColor.rgb = mix(vec3(aLum), diffuseColor.rgb, uRdSat) * uRdGain * uRdTint;',
          '  float aL = vTrk.y - vTrk.z, aW = vTrk.w;',
          // Real rubber follows the racing line: two tyre tracks (the car's wheels run about 0.8 m
          // either side of the line), laid down hardest where the cars brake and turn, broken up
          // along their length. Round them a wide polished band, and loose marbles (pale, dusty
          // grey) collect outside it, mostly in corners where cars are pushed off the line.
          '  float aT1 = exp(-pow(aL - 0.82, 2.0) / 0.07), aT2 = exp(-pow(aL + 0.82, 2.0) / 0.07);',
          '  float aTr = max(aT1, aT2) * (0.75 + 0.25 * wNoise(vec2(vTrk.y * 9.0, vTrk.x * 0.5)));',
          '  float aBand = exp(-aL * aL / 1.1), aWide = exp(-aL * aL / 7.0), aWider = exp(-aL * aL / 22.0);',
          '  float aBreak = 0.55 + 0.45 * smoothstep(0.25, 0.8, wNoise(vec2(vTrk.y * 4.0, vTrk.x * 0.09)) * 0.65 + wNoise(vec2(vTrk.y * 13.0, vTrk.x * 0.3) + 9.0) * 0.35);',
          '  float aLoad = 0.3 + 0.7 * aW;',
          '  float aSkid = smoothstep(0.72, 0.95, wNoise(vec2(vTrk.y * 3.2, vTrk.x * 0.03) + 41.0)) * aW * aWide;',
          // the tyre marks, baked (tools/marks_bake.py) and laid where each kind belongs on the lap
          // (vZone: braking, cornering, wheelspin). Many separate tyre-track pairs, each a car's own
          // path, the faint ones (a) everywhere: what tools/rubber_bake.py's texture did, now from this one
          '  vec4 aMk = texture2D(uMarks, vec2(vTrk.x / 128.0, clamp(aL / 16.0 + 0.5, 0.01, 0.99))) * step(abs(aL), 7.9);',
          '  float aMany = aMk.a * 1.2;',
          // (aCirc: 1 on a circuit, 0 on a town's streets, which keep the faint rubber they had. On a
          // circuit the line is rubbered down the straights too: a band darker than the road, where it
          // was a paler one, the polished strip mirroring the sky more than the rubber darkened it)
          '  float aCirc = clamp((uRubK - 0.3) / 0.7, 0.0, 1.0);',
          '  float aRub = aTr * aBreak * (0.28 + 0.5 * aLoad) + aBand * (0.14 * aLoad + 0.08 * aCirc) + aWide * (0.1 + 0.05 * aCirc) + aWider * 0.05 + aSkid * 0.35 + aMany * (0.5 + 0.5 * aLoad);',
          '  diffuseColor.rgb *= (1.0 - clamp(aRub * uRubK * uRdRub, 0.0, 0.5));',
          '  float aMkD = clamp((aMk.r * vZone.x + aMk.g * vZone.y + aMk.b * vZone.z) * uRdMarks * (0.55 + 0.45 * aCirc), 0.0, 0.8);',
          '  diffuseColor.rgb *= 1.0 - aMkD;',
          // (what a real circuit's surface shows most, up close: long thin tyre tracks along the lap, a few
          // per cent darker than the road, crossing one another at shallow angles over its whole width. The
          // faint pairs above, till 2026-12-22 lost under the rubber's own slider; and the same set again,
          // the other way round and wider, laid on the road's middle, so the two cross and never repeat together)
          '  if (uRdTrax > 0.0) { float tB = texture2D(uMarks, vec2(0.37 - vTrk.x / 173.0, vTrk.y / 21.0 + 0.5)).a * step(abs(vTrk.y), 10.4);',
          '    diffuseColor.rgb *= 1.0 - clamp((aMk.a * (0.7 + 0.3 * aLoad) + 0.6 * tB) * uRdTrax * (0.3 + 0.7 * aCirc), 0.0, 0.35); }',
          '  float mD = smoothstep(0.45, 0.85, wNoise(vec2(vTrk.y * 5.0, vTrk.x * 0.35) + 3.0)), aMar = smoothstep(2.4, 4.5, abs(aL)) * (0.35 + 0.65 * aW) * mD;',
          '  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.34, 0.33, 0.32) * dot(diffuseColor.rgb, vec3(0.333)) * 3.0, clamp(aMar * 0.28 * uRubK * uRdMarb, 0.0, 1.0));',
          // The marbles themselves, where the physics has them (js/car.js marbAcross, vMarb its marbZone, uMarbK how
          // far they have built up): crumbs and short rolled shreds of rubber 5 to 30 mm long, thicker in drifts, one
          // to a 45 mm cell at most, each with a little shade round its foot. Drawn while a pixel is smaller than a
          // crumb (their number grows as the 0.7th power of the density, so that a few show early on); farther off they are the shade their share of the ground makes, so nothing changes as they fade.
          '  { vec2 mF = fwidth(vTrk.xy);',
          '    float mX = abs(aL), mk = uMarbK * uRdMarb * uRubK * (aL > 0.0 ? vMarb.x : vMarb.y) * smoothstep(1.8, 3.2, mX) * (1.0 - smoothstep(5.5, 8.5, mX)) * smoothstep(0.0, 1.0, vHw - abs(vTrk.y)) * step(vHw, 1e3);',
          '    if (mk > 0.004) {',
          '      float mP = clamp(pow(mk, 0.7) * (0.3 + 0.9 * mD), 0.0, 0.92), mPx = sqrt(mF.x * mF.y), mN = 1.0 - smoothstep(0.02, 0.075, max(mF.x, mF.y)), mA = mP * 0.055;',
          '      if (mN > 0.0) {',
          '        vec2 mc = vTrk.xy / 0.045, mi = floor(mc); vec4 mh = fract(vec4(mod(mi, 1024.0).xyxy) * vec4(0.1031, 0.1030, 0.0973, 0.1099)); mh += dot(mh, mh.wzxy + 33.33); mh = fract((mh.xxyz + mh.yzzw) * mh.zywx);',
          '        float ma = mix(0.0025, 0.0145, mh.w * mh.w), mb = ma * mix(0.85, 0.27, fract(mh.w * 13.7)), mt = mh.y * 6.2832; vec2 md = (fract(mc) - 0.5) * 0.045 - (mh.yz - 0.5) * (0.045 - 2.0 * ma);',
          '        md = vec2(cos(mt) * md.x + sin(mt) * md.y, cos(mt) * md.y - sin(mt) * md.x); md.y += 0.22 * mb * sin(md.x / ma * 4.0 + mh.z * 9.0);',
          '        float mr = length(md / vec2(ma, mb)), mw = clamp(0.7 * mPx / mb, 0.08, 1.5), mOn = step(mh.x, mP) * step(1.0, abs(vTrk.x) + abs(vTrk.y));',
          '        float mC = mOn * (1.0 - smoothstep(1.0 - mw, 1.0 + mw, mr)) * min(1.0, mb / max(0.5 * mPx, 1e-5)), mS = mOn * (1.0 - smoothstep(0.9, 1.9 + mw, mr));',
          '        vec3 mR = vec3(0.021, 0.021, 0.022) * (0.75 + 0.9 * fract(mh.x * 41.3) * (1.0 - 0.6 * min(mr, 1.0)));',
          '        diffuseColor.rgb = mix(diffuseColor.rgb, mix(diffuseColor.rgb * (1.0 - 0.32 * mS), mR, mC), mN);',
          '      }',
          '      diffuseColor.rgb *= 1.0 - mA * (1.0 - mN);',
          '    } }',
          // A street that has been dug up and patched for decades: irregular repairs of darker,
          // newer asphalt, each ringed by its strip of tar seal, and a slow drift of tone between
          // them (on every road, the circuit and the side streets alike: world position, not lap)
          '  vec2 pW = vFogWorld.xz;',
          '  float pN = wNoise(pW * 0.045) * 0.6 + wNoise(pW * 0.11 + 7.0) * 0.4;',
          '  float pFw = max(fwidth(pN), 1e-4);',
          '  float pIn = smoothstep(0.615 - pFw, 0.615 + pFw, pN);',
          '  float pSeal = 1.0 - smoothstep(0.0, 0.006 + pFw, abs(pN - 0.615));',
          // (a circuit is resurfaced in rectangles, a lane or two wide and 6 to 24 m long, cut square
          // along the lap and sealed round the cut, about one stretch in six: the round blobs above
          // read as diamonds and lozenges on a circuit. Town streets keep them)
          '  { float cL = floor(vTrk.x / 37.0), hR = fract(sin(cL * 12.9898 + 4.1) * 43758.5453);',
          '    float h2 = fract(hR * 91.7), h3 = fract(hR * 53.3), h4 = fract(hR * 17.1), h5 = fract(hR * 7.7);',
          '    float len = 6.0 + h3 * 18.0, xc = cL * 37.0 + 2.0 + h2 * (33.0 - len) + len * 0.5;',
          '    vec2 dd = vec2(abs(vTrk.x - xc) - len * 0.5, abs(vTrk.y - (h4 - 0.5) * 5.0) - (1.7 + h5 * 1.8));',
          '    float sd = max(dd.x, dd.y), sw = max(fwidth(sd), 1e-3), on = step(hR, uRdPatchP) * step(0.5, aCirc) * step(0.5, abs(vTrk.x) + abs(vTrk.y));',
          '    pIn = mix(pIn, on * (1.0 - smoothstep(-sw, sw, sd)), step(0.5, aCirc));',
          '    pSeal = mix(pSeal, on * (1.0 - smoothstep(0.0, 0.04 + sw, abs(sd))) * (0.55 + 0.45 * wNoise(vTrk.xy * vec2(0.7, 2.0) + 17.0)), step(0.5, aCirc)); }',
          '  diffuseColor.rgb *= mix(1.0, 0.82 + 0.08 * wNoise(pW * 0.35 + 3.0), pIn * uRdPatch) * (1.0 - clamp(0.3 * pSeal * uRdSeal, 0.0, 1.0));',
          '  diffuseColor.rgb *= 1.0 + uRdDrift * (0.12 * wNoise(pW * 0.012 + 11.0) - 0.06);',
          // (2026-12-21, owner: "it feels too repeating". Beyond the racing line a circuit's asphalt is not one
          // grey: traffic, rain and sun leave long bands of tone along the lap, a lane or so wide and tens of
          // metres long, over the whole width, and softer blotches a few metres across. F1 25's Spa and Albert
          // Park show both; ours had only the 80 m drift and the 15 cm mottle, so between them every metre
          // looked the same. Stretched along the lap in track coordinates; procedural, no texture unit.)
          '  { float sN = wNoise(vec2(vTrk.x * 0.025, vTrk.y * 0.55) + 31.0) * 0.65 + wNoise(vec2(vTrk.x * 0.07, vTrk.y * 1.4) + 41.0) * 0.35;',
          '    float bN = wNoise(pW * 0.14 + 53.0);',
          '    diffuseColor.rgb *= 1.0 + uRdStreak * ((sN - 0.5) * 0.45 + (bN - 0.5) * 0.25); }',
          // (light and dark mottle, the unevenness left in the mix: a per cent or so, drawn out along the lap as the
          // paver leaves it. Until 2026-12-22 it was four times this and as wide as it was long, and read as cloudy
          // noise over the whole road (owner). Faded out where a cell is under a pixel, so it cannot shimmer)
          '  if (uRdMottle > 0.0) { vec2 mP = abs(vTrk.x) + abs(vTrk.y) > 0.5 ? vec2(vTrk.x * 1.9, vTrk.y * 6.67) : pW * 6.67;',
          '    diffuseColor.rgb *= 1.0 + uRdMottle * (wNoise(mP + 17.0) - 0.5) * 0.12 * clamp(1.5 - fwidth(mP.y), 0.0, 1.0); }',
          // The paver lays a circuit in lanes about 4.4 m wide along the lap: each lane a shade of its own
          // and a sealed joint between them, a thin dark line (off within 0.8 m of the edges). By the
          // edges, where no car runs, dust settles: paler and warmer, broken up along the lap.
          '  float eD = vHw - abs(vTrk.y);',
          '  if (eD < 50.0) {',
          '    float lq = vHw + vTrk.y - 1.5, lI = floor(lq / 4.4), lJ = abs(lq - 4.4 * floor(lq / 4.4 + 0.5)), lFw = max(fwidth(lq), 1e-4);',
          '    float lLine = (1.0 - smoothstep(0.0, max(0.03, lFw), lJ)) * clamp(0.06 / lFw, 0.0, 1.0) * smoothstep(0.8, 1.2, eD) * (0.6 + 0.4 * wNoise(vec2(vTrk.x * 0.4, lI * 7.0)));',
          '    diffuseColor.rgb *= (1.0 + uRdLane * (wNoise(vec2(lI * 13.0 + 5.0, vTrk.x * 0.004)) - 0.5) * 0.11) * (1.0 - 0.2 * uRdLane * lLine);',
          '    float eN = wNoise(vec2(vTrk.x * 0.21, vTrk.y * 1.3) + 23.0);',
          '    float eDust = (1.0 - smoothstep(0.1, 0.9 + 1.4 * eN, eD)) * (0.5 + 0.5 * eN);',
          '    diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(1.3, 1.25, 1.16), clamp(eDust * uRdEdge, 0.0, 1.0));',
          '  }',
          '#endif',
        ].join('\n'))
        // (the sky in the road: dry asphalt holds no picture of the clouds. At the road's own roughness,
        // brought down on the polished line, the sky's reflection kept the cloud bands of an overcast
        // sky as dark stripes across the road ahead; its reflection of the sky is read at least this
        // blurred, the sun's sheen on the line keeps the road's roughness; wet, less blurred, but still no
        // mirror: a wet road's sky is a soft sheen in photos of wet races, and at the dry road's 0.9 the
        // glassy film took an even blur of the whole bright sky at full strength and the track went white)
        .replace(LITE.on ? '~' : '#include <lights_fragment_maps>', THREE.ShaderChunk.lights_fragment_maps.replace('getIBLRadiance( geometryViewDir, geometryNormal, material.roughness )', 'wxSky( getIBLRadiance( geometryViewDir, geometryNormal, max( material.roughness, mix( mix( 0.9, max( uWetDark.y, 0.36 ), wxK ), 0.12, wxP ) ) ), wxK, wxP, wxPost, inverseTransformDirection( geometryViewDir, viewMatrix ).y )'))
        .replace('if (material.roughness > 0.62) radiance += iblIrradiance * RECIPROCAL_PI; else radiance += getIBLRadiance( geometryViewDir, geometryNormal, material.roughness );',
          'if (uWet <= 0.0) radiance += iblIrradiance * RECIPROCAL_PI; else radiance += wxSky( getIBLRadiance( geometryViewDir, geometryNormal, max( material.roughness, mix( mix( 0.9, max( uWetDark.y, 0.36 ), wxK ), 0.12, wxP ) ) ), wxK, wxP, wxPost, inverseTransformDirection( geometryViewDir, viewMatrix ).y );')
        .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\n  roughnessFactor = clamp(roughnessFactor * (1.0 + 0.25 * aMkD) * (1.0 - (0.28 - 0.18 * aCirc) * aBand * uRubK * uRdRub) * (1.0 - 0.12 * pIn * uRdPatch + 0.1 * pSeal * uRdSeal) * uRdRough, 0.02, 1.0);');
    });
  }
  // Kerbs, from close-up photos of modern circuits' kerbs: precast blocks painted in an anti-slip
  // paint whose grit catches the light, cast ribs across the kerb that throw their own shading,
  // a dark joint between blocks, paint chipped back to the concrete along the lip that tyres hit
  // and at the block edges, black rubber laid in curved tracks where cars cut across the kerb and
  // in streaks along its road side, and dust gathered toward the back.
  // uv.x counts blocks along the kerb (a block is about 1.5 m), uv.y runs across it, 1/1.5 per
  // fraction of its width. The ribs and the grit are put into the lighting as relief (the normal),
  // not painted on as lines, and each fades out where a pixel is too coarse to hold it.
  function kerbWear(m) {
    return ext(m, 'kerb', sh => {
      // (uRoadGlare: the kerb beside a road whose glare is rolled off takes the same ceiling)
      sh.fragmentShader = 'uniform float uKerbRidge; uniform float uKerbBlk; uniform float uRoadGlare;\n' + NOISE + '\n' +
        'float kSs(float a, float b, float x) { float t = clamp((x - a) / (b - a), 0.0, 1.0); return t * t * (3.0 - 2.0 * t); }\n' +
        'float kDs(float a, float b, float x) { float t = clamp((x - a) / (b - a), 0.0, 1.0); return 6.0 * t * (1.0 - t) / (b - a); }\n' +
        'float kHash(vec2 c) { return textureLod(uTfTex, (c + 0.5) / 256.0, 0.0).r; }\n' + sh.fragmentShader
        .replace('#include <map_fragment>', '#include <map_fragment>\n' + FAR_AVG)
        .replace('#include <lights_fragment_end>', '#include <lights_fragment_end>\n  if (uRoadGlare < 50.0) { vec3 kgS = reflectedLight.directSpecular + reflectedLight.indirectSpecular; float kgL = max(kgS.r, max(kgS.g, kgS.b)), kgK = uRoadGlare * (1.0 - exp(-kgL / uRoadGlare)) / max(kgL, 1e-4); reflectedLight.directSpecular *= kgK; reflectedLight.indirectSpecular *= kgK; }')
        .replace('#include <color_fragment>', [
        '#include <color_fragment>',
        '  vec2 kW = vFogWorld.xz;',
        '#if defined( USE_NORMALMAP )',
        '  vec2 kU = vNormalMapUv;',
        '#else',
        '  vec2 kU = kW / 1.5;',
        '#endif',
        // metres along, fraction across (0 at the road's lip, 1 at the back), ground per pixel (m)
        '  float kA = kU.x * uKerbBlk, kC = clamp(kU.y * 1.5, 0.0, 1.0), kPx = max(length(fwidth(kW)), 1e-5);',
        '  bool kRed = diffuseColor.r > diffuseColor.g + 0.3;',
        // block edges: the paint of the next block bleeds over a ragged line a centimetre or two
        // wide, and a thin dark joint runs between the precast blocks
        '  float kBf = fract(kU.x), kBe = min(kBf, 1.0 - kBf) * uKerbBlk;',
        '  diffuseColor.rgb *= 1.0 - 0.2 * (1.0 - kSs(0.0, 0.003 + kPx * 1.5, kBe)) * (1.0 - kSs(0.01, 0.05, kPx));',
        // the paint itself: a little uneven in tone, as a hand-rolled coat is
        // (and a season old: faded in broad patches, vivid where it was touched up; each block was cast and painted by itself, a
        // shade lighter, darker, warmer or cooler than the next)
        '  { float kOld = 0.02 + 0.2 * kSs(0.45, 0.8, wNoise(kW * 0.21 + 9.0)); diffuseColor.rgb = mix(diffuseColor.rgb, vec3(dot(diffuseColor.rgb, vec3(0.2126, 0.7152, 0.0722))), kOld) * (1.0 - 0.5 * kOld); float kB1 = kHash(vec2(floor(kU.x), 5.0)), kB2 = kHash(vec2(floor(kU.x), 23.0)); diffuseColor.rgb *= (0.84 + 0.2 * kB1) * mix(vec3(1.02, 1.0, 0.96), vec3(0.97, 1.0, 1.05), kB2); }',
        '  diffuseColor.rgb *= 0.94 + 0.08 * wNoise(kW * 3.1) + 0.04 * wNoise(kW * 17.0);',
        '  float kGrit = wNoise(kW * 140.0) * 0.6 + wNoise(kW * 410.0 + 31.0) * 0.4;',
        '  diffuseColor.rgb *= 0.88 + 0.24 * kGrit;',
        // the cast relief as measured on nine surveyed circuits (2026-12-15, E:/f1/real/study/KERBS.md): no small ribs
        // (none in their kerbs' shapes or normal maps), but each precast element one long shallow ramp up and a short
        // drop to the next, rising over 60-80 % of it: 0.8 m long at Zandvoort, Monza and Spa, 1.0-1.15 m at Jeddah,
        // Monaco and Silverstone, 18 mm peak to peak at the median (drawn 12: about half the real kerbs have none).
        // One to a painted block of up to 1.4 m, two or more to a longer one. Its slope goes to the normal below; the
        // drop's face holds dirt and shade.
        '  float kRn = max(1.0, floor(uKerbBlk / 0.95 + 0.5)), kRp = fract(kU.x * kRn), kRfw = fwidth(kU.x * kRn);',
        '  float kRk = uKerbRidge * kSs(0.02, 0.12, kC) * (1.0 - kSs(0.84, 0.98, kC)) * (1.0 - kSs(0.08, 0.25, kRfw));',
        '  float kRise = 1.0 - kSs(0.825, 0.85, kRp), kRh = kRp < 0.84 ? kRp / 0.84 : (1.0 - kRp) / 0.16;',
        '  float kRd = kRise / 0.84 - (1.0 - kRise) / 0.16;',
        '  float kRibS = kRk * 0.025 * kRd * kRn / uKerbBlk, kEdgS = uKerbRidge * 0.025 * kRh * (kDs(0.02, 0.12, kC) - kDs(0.84, 0.98, kC)) / 1.3;',   // (m of height per m, along and across: a 25 mm ramp, its step a sixth of it, and the bevels down to the road and the back; as in the mesh, js/render3d.js KERB_H, KERB_F)
        '  diffuseColor.rgb *= 1.0 - 0.04 * kRk * (1.0 - kRh) - 0.42 * kRk * (1.0 - kSs(0.0, 0.07, kRp));', // (shade only at the foot of the next ramp: the step's face is the cleanest paint there is)
        // the concrete under the paint: pits the size of a pea where air sat in the mould, hairline cracks across a few
        // blocks, a skin that is never flat (its slopes are below, with the grit)
        '  float kNr = 1.0 - kSs(0.004, 0.018, kPx), kPitN = wNoise(kW * 62.0), kPit = kSs(0.74, 0.86, kPitN) * kSs(0.35, 0.6, wNoise(kW * 3.7 + 21.0)) * kNr;',
        '  float kCrk = (1.0 - kSs(0.004, 0.016 + kPx * 2.0, abs(wNoise(kW * 1.9 + wNoise(kW * 9.0) * 0.25) - 0.5))) * kSs(0.56, 0.7, wNoise(kW * 0.45 + 33.0)) * (1.0 - kSs(0.006, 0.025, kPx));',
        '  diffuseColor.rgb *= (1.0 - 0.6 * kPit) * (1.0 - 0.55 * kCrk);',
        // chips: paint broken back to grey concrete, mostly on the lip and the first third, where
        // tyres strike it, and along the block edges
        '  float kChW = (1.0 - kSs(0.15, 0.45, kC)) * 0.7 + 0.3 * kSs(0.55, 0.8, wNoise(kW * 0.6 + 7.0)) + (1.0 - kSs(0.02, 0.09, kBe)) * 0.5;',
        '  float kChN = wNoise(kW * 34.0) * 0.6 + wNoise(kW * 90.0) * 0.4, kChF = 0.012 + kPx * 20.0;',
        '  float kChip = kSs(0.9 - 0.16 * kChW, 0.9 - 0.16 * kChW + kChF, kChN) * (1.0 - kSs(0.006, 0.03, kPx) * 0.6);',
        '  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.3, 0.295, 0.28) * (0.8 + 0.4 * wNoise(kW * 40.0)), kChip);',
        // rubber, 1: streaks along the road side of the kerb, in bands a tyre wide
        '  float kNear = 1.0 - kSs(0.1, 0.45, kC);',
        '  float kBand = kSs(0.5, 0.72, wNoise(vec2(kC * 6.0, kA * 0.07) + 3.0));',
        '  float kS = wNoise(vec2(kC * 47.0, kA * 0.2)) * 0.6 + wNoise(vec2(kC * 113.0, kA * 0.6)) * 0.4;',
        '  float kRub = kBand * (0.3 + 0.7 * kNear) * kSs(0.3, 0.7, kS) * 0.55;',
        // rubber, 2: the tracks of tyres that cut across the kerb, each a shallow arc from the
        // road's edge in to a depth and back out, a tyre wide, broken along its length by the tread
        '  float kTr = 0.0;',
        '  for (int q = -1; q <= 1; q++) {',
        '    float kCell = floor(kA / 4.0) + float(q), h1 = kHash(vec2(kCell, 3.0)), h2 = kHash(vec2(kCell, 11.0)), h3 = kHash(vec2(kCell, 19.0)), h4 = kHash(vec2(kCell, 29.0));',
        '    if (h4 > 0.6) continue;',   // (2026-12-15: arcs in 60 % of 4 m cells, was 72 %)
        '    float a0 = (kCell + h1) * 4.0, H = 1.6 + 2.6 * h2, cm = 0.25 + 0.65 * h3, x = (kA - a0) / H;',
        '    float cT = cm * (1.0 - x * x);',
        '    if (cT <= 0.0) continue;',
        '    float d = (kC - cT) * 1.3, w = 0.11 + 0.05 * h1;',
        '    float tr = 1.0 - kSs(w * 0.25, w + kPx, abs(d));',
        '    tr *= 0.6 + 0.4 * wNoise(vec2(d * 90.0, kA * 0.8) + kCell * 13.0);',
        '    tr *= 0.7 + 0.3 * wNoise(vec2(kA * 0.9, kCell * 5.0));',
        '    kTr = max(kTr, tr * (0.4 + 0.35 * h2) * (1.0 - 0.7 * kSs(0.3, 1.0, abs(x))));',
        '  }',
        // rubber, 3: the stain of a season. Read off photographs at full size (Yas Marina, Barcelona, the Red Bull Ring): the
        // tyres stain the paint, they do not cover it, so red goes to a dark maroon, a third to a seventh as bright, and white
        // to a cool grey (blue over red 1.08), in long smears the way the cars go. It lies over the whole top of each cast
        // ramp and ends at the step, whose face no tyre touches: that, the block's edges and the back lip stay the clean,
        // bright paint. Where the line crosses the kerb the tops are nearly black; elsewhere they are smudged a little.
        '  float kUse = kSs(0.22, 0.72, wNoise(vec2(kA * 0.031, 41.0)) * 0.7 + wNoise(vec2(kA * 0.13, 7.0)) * 0.3);',
        '  float kFr = 0.05 * (wNoise(vec2(kA * 6.0, kC * 5.0)) - 0.5), kLie = kSs(0.02, 0.12, kC + kFr) * (1.0 - kSs(mix(0.4, 0.86, kUse), mix(0.85, 0.96, kUse), kC + kFr));',
        '  float kFace = kRk * (1.0 - kRise), kTop = mix(0.85, (0.72 + 0.28 * kSs(0.0, 0.5, kRp)), kRk) * (1.0 - 0.93 * kFace);',
        '  float kSm = wNoise(vec2(kC * 9.0, kA * 0.33 + 5.0)) * 0.45 + wNoise(vec2(kC * 31.0, kA * 0.5 + 9.0)) * 0.35 + wNoise(vec2(kC * 97.0, kA * 0.9)) * 0.2;',
        '  float kFilm = clamp(kLie * kTop * (mix(0.12, 0.72, kUse) + mix(0.5, 0.42, kUse) * (kSs(0.2, 0.75, kSm) * 1.6 - 0.6) + 0.4 * (kHash(vec2(floor(kU.x * kRn), 37.0)) - 0.5) + 0.35 * (wNoise(kW * 1.9 + 3.0) - 0.5)) * mix(1.0, 0.25 + 0.75 * kSs(0.012, 0.045, kBe), 1.0 - kSs(0.02, 0.08, kPx)), 0.0, 0.95);',
        // (laid down by thousands of passes, scraped off again by the next: cloudy, broken, with bare scratches along it)
        '  { float kM = wNoise(vec2(kA * 1.3, kC * 9.0) + 3.0) * 0.4 + wNoise(vec2(kA * 4.6, kC * 31.0) + 7.0) * 0.34 + wNoise(vec2(kA * 17.0, kC * 104.0)) * 0.26, kSc = kSs(0.7, 0.86, wNoise(vec2(kC * 150.0, kA * 1.6) + 19.0)) * (1.0 - kSs(0.004, 0.02, kPx));',
        '    kFilm = clamp(kFilm * (0.42 + 1.05 * kSs(0.2, 0.78, kM)), 0.0, 0.92) * (1.0 - 0.6 * kSc); }',
        '  diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(0.15, 0.155, 0.17) + vec3(0.011, 0.0112, 0.0122) * (0.8 + 0.4 * kGrit), kFilm);',
        '  kRub = max(kRub, kTr) + 0.03 + 0.05 * kNear;',
        '  diffuseColor.rgb *= 1.0 - kRub;',
        '  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.06, 0.058, 0.056), kSs(0.2, 0.6, kTr) * 0.25);',
        // dust and grit gathered at the back of the kerb and on its rounded back edge, and a
        // general grime that varies over a few metres
        '  float kDust = kSs(0.75, 1.0, kC) * (0.35 + 0.65 * wNoise(kW * 2.2 + 5.0)) * (kRed ? 0.25 : 1.0);',
        // (dust only darkens: on red, grey dust brightened the back edge to 1.09-1.22 x the kerb's median luma, where the
        // surveyed kerbs' back tenth sits at 0.94-0.97, E:/f1/real/study/KERBS.md)
        '  diffuseColor.rgb = mix(diffuseColor.rgb, min(diffuseColor.rgb, vec3(0.34, 0.325, 0.3) * (0.85 + 0.3 * wNoise(kW * 30.0))), kDust * 0.4);',
        '  float kGrime = wNoise(kW * 0.35) * 0.6 + wNoise(kW * 1.3) * 0.4;',
        '  diffuseColor.rgb *= mix(0.86, 1.06, kGrime);',
      ].join('\n'))
        // the paint is a satin coat; rubber, chips and dust are duller, the grooves dullest
        .replace('#include <roughnessmap_fragment>', [
        '#include <roughnessmap_fragment>',
        '  roughnessFactor = mix(0.36, 0.52, kGrime) + 0.08 * (1.0 - kRh) * kRk + 0.12 * (kGrit - 0.5);',
        '  roughnessFactor = mix(roughnessFactor, 0.86, max(kChip, kDust * 0.8));',
        '  roughnessFactor = mix(roughnessFactor, mix(0.46, 0.74, wNoise(kW * 7.0)), clamp(max(kRub * 1.4, kFilm), 0.0, 1.0));',
      ].join('\n'))
        // the relief: ribs (along) and the paint's grit (both ways) as slopes in the kerb's own
        // frame, the grit read from the noise a few centimetres and a few millimetres across
        .replace('#include <normal_fragment_maps>', [
        '#include <normal_fragment_maps>',
        '#if defined( USE_NORMALMAP_TANGENTSPACE )',
        '  {',
        '    vec2 kG = vec2(-kRibS, -kEdgS);',
        '    float kGk = 1.0 - kSs(0.006, 0.026, kPx), kGk2 = 1.0 - kSs(0.0012, 0.004, kPx);',
        '    if (kGk > 0.0) {',
        '      vec2 p1 = vec2(kA, kC * 1.3) * 70.0;',
        '      float n0 = wNoise(p1), nx = wNoise(p1 + vec2(0.5, 0.0)), ny = wNoise(p1 + vec2(0.0, 0.5));',
        '      kG -= vec2(nx - n0, ny - n0) * 140.0 * 0.0019 * kGk;',
        // (and the skin's own waves, a hand and a finger across, a millimetre or two deep, drawn out along the kerb)
        '      vec2 p0 = vec2(kA * 0.7, kC * 1.3) * 9.0; float w0 = wNoise(p0) + 0.4 * wNoise(p0 * 2.7), wx = wNoise(p0 + vec2(0.5, 0.0)) + 0.4 * wNoise((p0 + vec2(0.5, 0.0)) * 2.7), wy = wNoise(p0 + vec2(0.0, 0.5)) + 0.4 * wNoise((p0 + vec2(0.0, 0.5)) * 2.7);',
        '      kG -= vec2(wx - w0, wy - w0) * 18.0 * 0.0035 * kGk;',
        '      if (kGk2 > 0.0) { vec2 p2 = p1 * 3.7 + 17.0; float m0 = wNoise(p2), mx = wNoise(p2 + vec2(0.5, 0.0)), my = wNoise(p2 + vec2(0.0, 0.5));',
        '        kG -= vec2(mx - m0, my - m0) * 518.0 * 0.0005 * kGk2; }',
        '    }',
        '    normal = normalize(normal + tbn[0] * kG.x + tbn[1] * kG.y);',
        '  }',
        '#endif',
      ].join('\n'));
    });
  }
  // Run-off paint (the green strip behind the kerbs, the red and white bands): a coat rolled onto
  // asphalt, so it takes the road's own grain: the stones' tops carry the paint, the gaps between
  // them stay dark, and the asphalt's relief lights through it. Over that: a tone that varies as a
  // hand-rolled coat does, paint faded and greyed in patches by sun and tyres, rubber from cars
  // running wide, and dust gathered toward its outer edge. No holes punched through (the road
  // paint's pits read as confetti over a strip this wide).
  // The geometry's uv is world x/9, z/9 and the asphalt maps repeat 9/2: the road's own 2 m tile.
  function runPaintWear(m) {
    return ext(m, 'runpaint', sh => {
      sh.vertexShader = '#define R3_ZK 1.006\n' + sh.vertexShader;
      sh.fragmentShader = NOISE + '\n' + sh.fragmentShader
        .replace('#include <logdepthbuf_fragment>', '#include <logdepthbuf_fragment>\n#if defined( USE_LOGDEPTHBUF ) && defined( USE_LOGDEPTHBUF_EXT )\n  gl_FragDepthEXT -= 0.0012;\n#endif')
        .replace('#include <map_fragment>', [
        '#ifdef USE_MAP',
        // (the photo is read for its light and dark only: where the stones stand and where the gaps are)
        '  float rpL = dot(texture2D(map, vMapUv).rgb, ' + LUM + ');',
        '#else',
        '  float rpL = 0.3;',
        '#endif',
      ].join('\n'))
        .replace('#include <color_fragment>', [
        '#include <color_fragment>',
        '  vec2 rpW = vFogWorld.xz;',
        // (paint on a run-off is weathered: dust and rubber take half its colour. Fresh from the tin, and through the
        // picture's own saturation, Rimal's aqua was neon by day and full cyan under the lamps)
        '  diffuseColor.rgb = mix(vec3(dot(diffuseColor.rgb, ' + LUM + ')), diffuseColor.rgb, 0.42) * 0.78;',
        '  diffuseColor.rgb *= mix(0.38, 1.12, smoothstep(0.04, 0.36, rpL));',
        '  diffuseColor.rgb *= 0.92 + 0.1 * wNoise(rpW * 0.9) + 0.05 * wNoise(rpW * 4.0);',
        // faded and greyed by sun and wear, in drifts a few metres long
        '  float rpFade = smoothstep(0.45, 0.85, wNoise(rpW * 0.22 + 4.0) * 0.6 + wNoise(rpW * 1.1) * 0.4);',
        '  float rpLum = dot(diffuseColor.rgb, ' + LUM + ');',
        '  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(rpLum) * 1.25 + 0.02, rpFade * 0.35);',
        // rubber: streaks and smears where cars run wide over it
        '  float rpR = smoothstep(0.62, 0.82, wNoise(rpW * 0.35 + 17.0)) * (0.5 + 0.5 * wNoise(rpW * 7.0));',
        '  diffuseColor.rgb *= 1.0 - rpR * 0.45;',
        // grit and dust: fine pale speckle, heavier in patches
        '  float rpD = smoothstep(0.55, 0.9, wNoise(rpW * 0.5 + 9.0)) * 0.3 + 0.12 * smoothstep(0.7, 0.9, wNoise(rpW * 160.0));',
        '  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.38, 0.36, 0.32), rpD);',
      ].join('\n'))
        .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\n  roughnessFactor = clamp(0.58 + 0.25 * rpFade + 0.2 * rpD + 0.12 * rpR + 0.15 * (0.3 - rpL), 0.45, 0.95);');
    });
  }
  // Artificial grass, as laid behind the kerbs of park circuits: synthetic blades tufted in rows a
  // couple of centimetres apart, a bluish green less even than a lawn, dark rubber and sand infill
  // showing between the tufts, blades combed flat and paler where cars run over it, and the seams
  // between rolls. All of it from noise read in world space; the noise texture's own mip levels
  // blur the finest of it away with distance, so it never sparkles. uv.y runs across the strip,
  // a unit to 2 m.
  // Run-off ground: gravel traps and sealed run-off. The ribbons carry gtk = (distance along the lap,
  // lateral offset, the road's half width there, how far out the ribbon's outer edge lies from the
  // road's edge) and gtx (how much this spot is the outside of a corner exit or a braking zone,
  // where cars run wide or go straight on). Judged against the Assetto Corsa traps (2026-12-16):
  // ours were one flat fill of colour. A trap is raked in lines along the lap, its stones lie in
  // looser and packed drifts, it is dirtier along both edges (the road's dust and rubber on the inside,
  // the soil and weeds of the verge on the outside), and here and there a pair of ruts runs out from
  // the road where a car went in and slowed, curving as the car did. Sealed run-off is patched with
  // asphalt of different ages and carries the black marks of cars that ran wide. Arithmetic noise only
  // (no texture unit: the ground shaders are close to the sixteen).
  // specks for the gravel: 1024 texels of 7 mm, every mip level fresh noise of the same contrast, softened a little so a
  // speck is a texel or two wide (sd about 0.2 round 0.5)
  let _grain = null;
  function grainTex() {
    if (_grain) return _grain;
    let sd = 1234567;
    const rnd = () => { sd = (sd * 1664525 + 1013904223) >>> 0; return sd / 4294967296; }, mips = [];
    for (let n = 1024; n >= 1; n >>= 1) {
      const a = new Float32Array(n * n), d = new Uint8Array(n * n), m = n - 1;
      for (let i = 0; i < a.length; i++) a[i] = rnd() + rnd() - 1;
      for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
        const c = a[y * n + x] + 0.35 * (a[y * n + ((x + 1) & m)] + a[y * n + ((x - 1) & m)] + a[((y + 1) & m) * n + x] + a[((y - 1) & m) * n + x]);
        d[y * n + x] = Math.max(0, Math.min(255, 127.5 + (n < 4 ? 0 : c * 103)));
      }
      mips.push({ data: d, width: n, height: n });
    }
    const t = _grain = new THREE.DataTexture(mips[0].data, 1024, 1024, THREE.RedFormat, THREE.UnsignedByteType);
    t.mipmaps = mips; t.generateMipmaps = false; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter;
    t.anisotropy = 16; t.unpackAlignment = 1; t.needsUpdate = true;
    return t;
  }
  const GW_NOISE = [
    'float gwH1(float n) { return fract(sin(n * 12.9898 + 4.1) * 43758.5453); }',
    'float gwH2(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }',
    '#ifdef R3_LITE',
    'uniform sampler2D uGwTf; float gwN(vec2 p) { return texture2D(uGwTf, p / 256.0).r; }',
    '#else',
    'float gwN(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(gwH2(i), gwH2(i + vec2(1.0, 0.0)), f.x), mix(gwH2(i + vec2(0.0, 1.0)), gwH2(i + vec2(1.0, 1.0)), f.x), f.y); }',
    '#endif',
    // ruts: x the rut's floor, y the stones pushed up either side of it. A car's path out from the road:
    // it leaves at a shallow angle and turns back toward the road as it slows (pairs 1.6 m apart). In
    // cells of 26 m along the lap, a hash decides whether a car went off there; dens rises at exits.
    'vec2 gwRuts(float s, float e, float side, float dens, float pw, float wid, float slK, float lK, float bk) {',
    '  vec2 r = vec2(0.0); float c0 = floor(s / 26.0);',
    '  for (int q = -2; q <= 0; q++) {',
    '    float c = c0 + float(q), sd = side * 31.0, h1 = gwH1(c * 1.7 + sd), h2 = gwH1(c * 2.3 + 5.0 + sd), h3 = gwH1(c * 3.1 + 9.0 + sd), h4 = gwH1(c * 4.7 + 2.0 + sd);',
    '    float on = smoothstep(0.0, 0.08, dens - h1); if (on <= 0.0) continue;',
    '    float L = (16.0 + 38.0 * h3) * lK, t = s - (c + h2) * 26.0; if (t < 0.0 || t > L) continue;',
    '    float u = t / L, sl = (0.1 + 0.22 * h4) * slK, e0 = -1.5 + 2.5 * gwH1(c * 5.3 + sd + 1.0);',
    '    float ec = e0 + sl * t * (1.0 - u * (0.35 + 0.6 * h2) * bk);',
    '    float fa = on * smoothstep(0.0, 0.06, u) * (1.0 - smoothstep(0.5, 1.0, u)) * (0.55 + 0.45 * gwN(vec2(t * 0.4, c)));',
    '    float pair = step(0.3, gwH1(c * 6.1 + sd));',
    '    for (int w = 0; w < 2; w++) { if (w == 1 && pair < 0.5) break;',
    '      float de = abs(e - ec - float(w) * 1.6 * (h2 > 0.5 ? 1.0 : -1.0));',
    '      r = max(r, vec2(1.0 - smoothstep(wid * 0.45, wid * 0.55 + pw, de), smoothstep(wid * 0.5, wid * 0.6 + pw, de) * (1.0 - smoothstep(wid * 0.75, wid + pw, de))) * fa); }',
    '  }',
    '  return r;',
    '}'].join('\n');
  function groundRunWear(m, kind) {
    const prev = m.userData.patchExtra || null, key = (m.userData.patchKey || '') + '_gw' + kind;
    m.userData.patchKey = key;
    m.userData.patchExtra = sh => {
      sh.vertexShader = 'attribute vec4 gtk; attribute float gtx; varying vec4 vGtk; varying float vGtx;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n  vGtk = gtk; vGtx = gtx;');
      const gravel = kind === 'G';
      sh.fragmentShader = '#define GW_' + kind + '\nvarying vec4 vGtk; varying float vGtx; float gwRough = 0.0; uniform float uGravelK; uniform float uGrainK; uniform sampler2D uGrain;\n' + GW_NOISE + '\n' + sh.fragmentShader
        .replace('#include <color_fragment>', ['#include <color_fragment>',
          '  { vec2 gW = vFogWorld.xz; float gS = vGtk.x, gSide = vGtk.y > 0.0 ? 1.0 : 0.0, gE = abs(vGtk.y) - vGtk.z, gEo = vGtk.w - gE;',
          '    float gFw = max(fwidth(gE), 1e-4), gL = dot(diffuseColor.rgb, ' + LUM + ');',
          '    float gM1 = gwN(gW * 0.9), gM2 = gwN(gW * 3.1 + 7.0), gM3 = gwN(gW * 0.16 + 3.0), gM4 = gwN(gW * 0.045 + 11.0);',
          ...(gravel ? [
            // stones in drifts: looser, paler heaps and packed, greyer stretches, at metres and tens of metres
            // (2026-12-22, against a photograph of Imola's: up close the gaps between the stones are near black and the stones
            // pale, sd over mean 0.55; ten metres on 0.28; thirty metres on nearly even, 0.11, with only faint broad drifts. The
            // bed had it the other way round: soft stones close up, and dark blotches metres across far off)
            '    { float gPx = length(fwidth(gW)), gc = clamp(gL / max(dot(diffuse, ' + LUM + ') * 0.405, 1e-3), 0.05, 3.0);',
            '      diffuseColor.rgb *= mix(1.0, 0.99 * pow(gc, 0.2), 1.0 - smoothstep(0.01, 0.05, gPx));',
            // (the photo's small mip levels came out of compression with hues of their own: greener at 64 to 128 texels'
            // width, pinker below that, so the bed turned pink toward the horizon. Far off it keeps the full photo's mean hue)
            '      vec3 gHue = diffuse * vec3(0.424, 0.403, 0.343); diffuseColor.rgb = mix(diffuseColor.rgb, gHue * (dot(diffuseColor.rgb, ' + LUM + ') / max(dot(gHue, ' + LUM + '), 1e-4)), smoothstep(0.006, 0.03, gPx)); }',
            '    diffuseColor.rgb *= 0.96 + 0.05 * gM1 + 0.03 * gM2;',
            '    diffuseColor.rgb *= mix(vec3(1.0), vec3(0.92, 0.915, 0.905), smoothstep(0.45, 0.8, gM3 * 0.65 + gM1 * 0.35));',
            '    diffuseColor.rgb *= mix(vec3(1.0), vec3(0.95, 0.93, 0.89), smoothstep(0.58, 0.82, gwN(gW * 0.33 + 17.0) * 0.7 + gM2 * 0.3) * 0.8);',
            '    diffuseColor.rgb *= mix(vec3(1.03, 1.02, 1.0), vec3(0.97, 0.965, 0.955), gM4);',
            // the stones as grain, at every distance (2026-12-22, three photographs of cars in traps: sd over mean 0.35 to 0.4 near
            // the camera, 0.24 at twenty metres, 0.17 to 0.23 at fifty, each speck one or two pixels wide and nothing larger in
            // it). The photo holds its stones only close up; from there a texture of specks takes over, each of its mip levels
            // with specks of its own at full contrast, one or two texels wide (grainTex). The card's own anisotropic filter
            // picks the level by the pixel's narrow side and averages along its long one, as a lens does, so they stay
            // round on the picture and fixed to the ground, and thin out by themselves toward the horizon. (Noise drawn at the
            // pixel's mean size came out as dashes lying across the view, longer the further off.) Read twice, turned and at
            // another scale, so its 7 m repeat never shows. Stones drawn one to a cell, before both, looked like cobbles
            '    { float gA = min(length(dFdx(gW)), length(dFdy(gW)));',
            '      float gn = texture2D(uGrain, gW / 7.17).r + texture2D(uGrain, mat2(0.8, 0.6, -0.6, 0.8) * gW / 5.03 + 0.37).r - 1.0;',
            '      float ga = uGravelK * uGrainK * smoothstep(0.0015, 0.006, gA);',
            '      diffuseColor.rgb *= exp(ga * gn - 0.03 * ga * ga); }',
            // raked in lines along the lap (a tractor's harrow), the lines wavering and worn away in places
            '    { float rq = gE / 0.34 + (gwN(vec2(gS * 0.04, gE * 0.1)) - 0.5) * 2.0, rw = max(fwidth(rq), 1e-4);',
            '      float rk = (abs(fract(rq) - 0.5) * 2.0 - 0.5) * (1.0 - smoothstep(0.25, 0.7, rw)) * smoothstep(0.35, 0.65, gwN(vec2(gS * 0.03, gE * 0.05) + 5.0));',
            '      diffuseColor.rgb *= 1.0 + 0.07 * rk;',
            // (and the grader's long passes, broad and sweeping with the corner)
            '      float rp = gE / 1.9 + (gwN(vec2(gS * 0.018, gE * 0.05) + 9.0) - 0.5) * 3.0, rv = 1.0 - smoothstep(0.2, 0.6, fwidth(rp));',
            '      diffuseColor.rgb *= 1.0 + 0.055 * (smoothstep(0.0, 0.75, abs(fract(rp) - 0.5) * 2.0) - 0.6) * rv; }',
            // the inner edge: road dust and rubber blown in, greyer and darker over the first metres
            '    diffuseColor.rgb *= mix(vec3(1.0), vec3(0.8, 0.8, 0.81), (1.0 - smoothstep(0.0, 2.5 + 2.0 * gM1, gE)) * 0.4);',
            // the outer edge: soil washed in from the verge, and weeds rooting in it
            '    { float eo = 1.0 - smoothstep(0.0, 1.0 + 1.4 * gM2, gEo);',
            '      diffuseColor.rgb *= mix(vec3(1.0), vec3(0.74, 0.68, 0.56), eo * 0.6);',
            '      float wd = smoothstep(0.62, 0.8, gwN(gW * 2.3 + 1.0) * 0.6 + gwN(gW * 7.0) * 0.4) * (eo * 0.9 + 0.08 * smoothstep(0.7, 0.9, gM3));',
            '      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.16, 0.2, 0.09) * (0.8 + 0.4 * gM2), wd * 0.75); }',
            // ruts: the floor dark (the damp, finer layer under the stones turned up), stones heaped either side
            '    { vec2 rr = gwRuts(gS, gE, gSide, 0.15 + 0.6 * vGtx, gFw, 0.42, 2.0, 0.45, 0.15);',
            '      diffuseColor.rgb *= mix(vec3(1.0), vec3(0.6, 0.56, 0.5), rr.x * 0.9) * (1.0 - 0.1 * rr.y);',
            '      gwRough = rr.x; }',
          ] : [
            // sealed run-off: laid in sections at different times, a few a shade darker or paler, with straight seams
            '    { float cL = floor(gS / 33.0), hr = gwH1(cL * 7.1 + gSide * 3.0), h2 = gwH1(cL * 2.9 + gSide), h3 = gwH1(cL * 5.7 + 1.0 + gSide);',
            '      float sc = (cL + 0.15 + 0.3 * h2) * 33.0, len = 8.0 + 22.0 * h3, e0 = vGtk.w * (0.15 + 0.4 * h2), e1 = e0 + 3.0 + vGtk.w * 0.6 * h3;',
            '      float sb = (gM2 - 0.5) * 0.8, inR = smoothstep(sc - 0.6, sc + 0.6, gS + sb) * (1.0 - smoothstep(sc + len - 0.6, sc + len + 0.6, gS + sb)) * smoothstep(e0 - 0.4, e0 + 0.4, gE + sb) * (1.0 - smoothstep(e1 - 0.4, e1 + 0.4, gE + sb)) * step(hr, 0.55);',
            '      diffuseColor.rgb *= mix(1.0, mix(0.92, 1.07, step(0.5, gwH1(cL * 9.3 + gSide))), inR); }',
            '    diffuseColor.rgb *= (0.93 + 0.08 * gM1 + 0.04 * gM2) * (0.92 + 0.16 * gM4) * (1.0 - 0.07 * smoothstep(0.55, 0.8, gM3));',
            // rubber dust by the road, pale dust toward the outer edge
            '    diffuseColor.rgb *= 1.0 - 0.14 * (1.0 - smoothstep(0.0, 4.0 + 3.0 * gM1, gE));',
            '    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(gL * 1.25 + 0.03) * vec3(1.03, 1.0, 0.95), (1.0 - smoothstep(0.0, 2.5 + 2.5 * gM2, gEo)) * 0.35 * smoothstep(0.35, 0.65, gM3));',
            // the black marks of cars that ran wide, thinner than ruts, more of them at the exits
            '    { vec2 rr = gwRuts(gS, gE, gSide, 0.15 + 0.6 * vGtx, gFw, 0.3, 1.0, 1.0, 1.0);',
            '#ifdef R3_LITE',
            '      vec2 rr2 = vec2(0.0);',
            '#else',
            '      vec2 rr2 = gwRuts(gS + 13.0, gE + 0.7, gSide + 2.0, 0.06 + 0.4 * vGtx, gFw, 0.26, 1.5, 0.8, 0.8);',
            '#endif',
            '      diffuseColor.rgb *= (1.0 - 0.6 * max(rr.x, rr2.x * 0.75)) * (1.0 - 0.12 * max(rr.y, rr2.y)); gwRough = -max(rr.x, rr2.x); }',
            // where cars run wide most, the rubber smeared into a grey-black haze over the first metres
            '    diffuseColor.rgb *= 1.0 - 0.22 * vGtx * (1.0 - smoothstep(0.0, 3.0 + 6.0 * gM3, gE)) * smoothstep(0.3, 0.7, gwN(vec2(gS * 0.06, gE * 0.25) + 3.0));',
          ]),
          '  }'].join('\n'))
        .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\n  roughnessFactor = clamp(roughnessFactor + (gwRough > 0.0 ? -0.08 * gwRough : 0.1 * gwRough), 0.3, 1.0);');
      if (prev) prev(sh);
    };
    m.needsUpdate = true;
    return m;
  }
  function astroWear(m) {
    return ext(m, 'astro', sh => {
      sh.fragmentShader = NOISE + '\n' + sh.fragmentShader.replace('#include <color_fragment>', [
        '#include <color_fragment>',
        '#ifdef R3_LITE',
        // (the same carpet: its two greens, the pile's grain, the infill, the faded stretches and the seams, from four reads)
        '  vec2 asW = vFogWorld.xz; vec2 as1 = texture2D(uTfTex, asW * 0.25 / 256.0).rg, as2 = texture2D(uTfTex, asW * 230.0 / 256.0).rg, as3 = texture2D(uTfTex, vec2(vMapUv.y * 9.0, vMapUv.x * 0.6) / 256.0 + 0.02).rg, as4 = texture2D(uTfTex, vec2(vMapUv.y * 440.0, vMapUv.x * 120.0) / 256.0).rg;',
        '  float asB = as2.r; vec3 asC = mix(vec3(0.052, 0.112, 0.06), vec3(0.09, 0.2, 0.1), as1.r) * (0.5 + 1.0 * asB) * (0.6 + 0.8 * as4.r);',
        '  asC = mix(asC, vec3(0.018), smoothstep(0.72, 0.84, as2.g) * 0.6);',
        '  float asNear = 1.0 - smoothstep(0.1, 0.7, vMapUv.y * 2.0), asF = smoothstep(0.5, 0.8, as3.r) * (0.4 + 0.6 * asNear);',
        '  asC = mix(asC, vec3(0.06, 0.1, 0.065), asF * 0.35) * (1.0 - 0.3 * smoothstep(0.7, 0.88, as3.g) * asNear);',
        '  diffuseColor.rgb = mix(vec3(dot(asC, vec3(0.2126, 0.7152, 0.0722))), asC, 0.55) * 0.75;',
        '#else',
        '  vec2 asW = vFogWorld.xz; float asPx = max(length(fwidth(asW)), 1e-5);',
        '  float asM = wNoise(asW * 0.25) * 0.55 + wNoise(asW * 0.9 + 3.0) * 0.45;',
        // (judge round 3: the strip read near black in the chase view, 1/12 of the sunlit grass beside it,
        // a hard-edged band nothing cast. Its green was 0.022 to 0.11, darker than any lawn; artificial
        // turf is about as light as grass, a little bluer. Twice as light, a touch less saturated)
        '  vec3 asC = mix(vec3(0.052, 0.112, 0.06), vec3(0.09, 0.2, 0.1), asM);',
        // the blades: fine bright and dark flecks, finer still close up
        '  float asB = wNoise(asW * 180.0) * 0.55 + wNoise(asW * 520.0 + 7.0) * 0.45;',
        '  float asL = wNoise(vec2(vMapUv.y * 2.0 * 220.0, vMapUv.x * 4.0 * 30.0)) * 0.6 + wNoise(vec2(vMapUv.y * 2.0 * 610.0, vMapUv.x * 4.0 * 70.0) + 9.0) * 0.4;',
        '  asC *= (0.5 + 1.0 * asB) * (0.6 + 0.8 * asL);',
        // tufted rows along the roll (uv.x along the strip), fading where a pixel cannot hold one
        '  float asRow = fract(vMapUv.y * 2.0 / 0.019), asRk = 1.0 - smoothstep(0.004, 0.012, asPx);',
        '  asC *= 1.0 - 0.18 * asRk * (1.0 - smoothstep(0.0, 0.35, min(asRow, 1.0 - asRow)));',
        // infill between the tufts: black rubber crumb and pale sand
        '  float asI = wNoise(asW * 260.0 + 13.0);',
        '  asC = mix(asC, vec3(0.018), smoothstep(0.72, 0.84, asI) * 0.6);',
        '  asC = mix(asC, vec3(0.22, 0.2, 0.15), smoothstep(0.8, 0.92, wNoise(asW * 140.0 + 41.0)) * 0.35);',
        // combed flat and pale where cars run over it (most near the kerb), with tyre tracks
        '  float asNear = 1.0 - smoothstep(0.1, 0.7, vMapUv.y * 2.0);',
        '  float asF = smoothstep(0.5, 0.8, wNoise(vec2(vMapUv.y * 9.0, vMapUv.x * 0.6) + 5.0)) * (0.4 + 0.6 * asNear);',
        '  asC = mix(asC, vec3(0.06, 0.1, 0.065), asF * 0.35);',
        '  asC *= 1.0 - 0.3 * smoothstep(0.7, 0.88, wNoise(vec2(vMapUv.y * 14.0, vMapUv.x * 0.25) + 23.0)) * asNear;',
        // a seam between rolls every 2 m across, a thin darker line
        '  float asS = abs(fract(vMapUv.y + 0.37) - 0.5) * 2.0;',
        '  asC *= 1.0 - 0.25 * (1.0 - smoothstep(0.0, 0.006 + asPx * 0.6, asS)) * (1.0 - smoothstep(0.02, 0.06, asPx));',
        // (2026-12-22: duller and a little darker. Beside turf of its real brightness it stood out as a flat, vivid green)
        '  diffuseColor.rgb = mix(vec3(dot(asC, vec3(0.2126, 0.7152, 0.0722))), asC, 0.55) * 0.75;',
        '#endif',
      ].join('\n'))
        .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\n  roughnessFactor = clamp(0.94 - 0.12 * asF + 0.06 * (asB - 0.5), 0.7, 1.0);');
    });
  }
  // Where tarmac ends and grass begins (render3d.js M.verge): a strip along the edge, its uv metres along the lap and
  // metres out from the drawn edge of the tarmac. From photographs of Spa: past the white line the same tarmac runs on
  // bare for 8 to 40 cm, wider and narrower over tens of metres; then the grass begins at once, not in a fade, its edge
  // ragged by the tuft, a tuft standing out over the tarmac here and there and a thin shade at its foot. The tarmac's
  // colour is the circuit's own (diffuse: roadEnvK). Behind a kerb there is no strip: the grass grows up to it.
  function vergeWear(m) {
    return ext(m, 'verge', sh => {
      sh.fragmentShader = NOISE + '\n' + sh.fragmentShader.replace('#include <map_fragment>', '').replace('#include <color_fragment>', [
        '  float vL = vMapUv.x, vD = vMapUv.y, vPx = max(length(fwidth(vMapUv)), 1e-5), vF = 1.0 - smoothstep(0.02, 0.09, vPx);', // (vF: near enough to hold the fine grain)
        '  float vA = wNoise(vec2(vL * 0.06, 3.0)) * 0.6 + wNoise(vec2(vL * 0.31, 17.0)) * 0.4, vB = wNoise(vec2(vL * 1.7, 11.0)), vT = wNoise(vec2(vL * 9.0, 2.0)), vU = wNoise(vec2(vL * 31.0, 5.0)), vG = wNoise(vMapUv * 61.0);',
        // the grass's edge: the strip's slow width, a hand's wander, then tufts a decimetre and blades a few centimetres wide
        '  float vE = 0.05 + 0.36 * smoothstep(0.2, 0.8, vA) + 0.09 * (vB - 0.5) + 0.08 * (wNoise(vec2(vL * 4.3, 23.0)) - 0.5) + 0.06 * (vT - 0.5) + (0.05 * (vU - 0.5) + 0.05 * (wNoise(vMapUv * vec2(57.0, 19.0)) - 0.5)) * vF;',
        '  float vS = vE - vD, vO = smoothstep(-0.006 - vPx * 0.5, 0.006 + vPx * 0.5, vS);',
        // old tarmac, dustier outward, moss and dirt in its last centimetres; the foot of the grass shades it
        '  float vK = wNoise(vMapUv * vec2(2.3, 7.0)); diffuseColor.rgb *= 1.12 * (0.8 + 0.34 * mix(0.5, vG, vF)) * (0.9 + 0.16 * vK) * mix(vec3(1.0), vec3(1.0, 0.985, 0.96), smoothstep(0.0, 0.3, vD));',
        '  diffuseColor.rgb *= mix(vec3(0.62, 0.64, 0.55), vec3(1.0), smoothstep(0.0, 0.02 + 0.06 * vT * vB + vPx, vS));',
        // on the lane's own last centimetres only a little dust, in patches
        '  float vI = smoothstep(-0.12, 0.0, vD) * 0.3 * smoothstep(0.4, 0.8, vK * 0.6 + vB * 0.4);',
        '  diffuseColor.a = vO * mix(vI, 1.0, smoothstep(-0.02, 0.02, vD));',
        '#include <color_fragment>'].join('\n'));
    });
  }
  // Road paint: worn through to the asphalt where wheels cross it, with dirt and rubber.
  function paintWear(m) {
    return ext(m, 'paint', sh => {
      sh.vertexShader = '#define R3_ZK 1.006\n' + sh.vertexShader;
      sh.fragmentShader = NOISE + '\n' + sh.fragmentShader.replace('#include <logdepthbuf_fragment>', '#include <logdepthbuf_fragment>\n#if defined( USE_LOGDEPTHBUF ) && defined( USE_LOGDEPTHBUF_EXT )\n  gl_FragDepthEXT -= 0.0012;\n#endif').replace('#include <color_fragment>', [
        '#include <color_fragment>',
        '  vec2 pW = vFogWorld.xz;',
        // how much ground one pixel covers here (m): far ahead a line is only a pixel or two across
        '  vec2 pFw = fwidth(pW); float pFp = max(pFw.x, pFw.y);',
        // fine pitting, thin in places, a little dirt: paint stays paint, it does not go patchy
        '#ifdef R3_LITE',
        '  float pN = wNoise(pW * 13.0); if (pFp < 0.025 && wNoise(pW * 47.0) * 0.6 + pN * 0.4 > 0.82) discard;',
        '#else',
        '  float pN = wNoise(pW * 9.0) * 0.5 + wNoise(pW * 31.0) * 0.5;',
        // (the pits are a few centimetres: only cut where a pixel can hold one, or far ahead they
        // flickered as holes caught on one frame and missed on the next)
        '  if (pFp < 0.025 && wNoise(pW * 53.0) * 0.6 + wNoise(pW * 17.0) * 0.4 > 0.9 - 0.16 * wNoise(pW * 1.1 + 9.0)) discard;',
        '#endif',
        '  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.14), smoothstep(0.62, 0.86, pN) * 0.4);',
        '  diffuseColor.rgb *= (1.0 - smoothstep(0.5, 0.9, wNoise(pW * 0.5 + 5.0)) * 0.14) * 0.9;',
        // a line thinner than a few pixels shows mostly its edges, and they crawl as the car moves:
        // there the paint is toned toward the asphalt it lies on, as the eye sees a far line anyway
        '  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.2), smoothstep(0.03, 0.3, pFp) * 0.5);',
      ].join('\n'));
    });
  }
  // Galvanised steel. The metal photo averages rust brown, which read as rotten railings:
  // keep only 30% of its brightness variation, on a zinc grey with a faint warm trace.
  function zincTone(m, mean) {
    return ext(m, 'zinc', sh => {
      sh.fragmentShader = sh.fragmentShader.replace('#include <map_fragment>', [
        '#include <map_fragment>',
        '  float zL = dot(diffuseColor.rgb, ' + LUM + ') / ' + mean.toFixed(5) + ';',
        '  diffuseColor.rgb = vec3(0.5, 0.51, 0.53) * (1.0 + (zL - 1.0) * 0.3) * mix(vec3(1.0), vec3(1.06, 1.0, 0.92), clamp(zL - 1.0, 0.0, 1.0));',
      ].join('\n'));
    });
  }

  // ---------- photo tiles that do not repeat ----------
  // A photo tile repeated over a field shows its blotches in a grid however good the photo. Here
  // every sample is taken twice, from two copies of the tile shifted by amounts picked by a slow
  // noise over the surface, and the two are blended where the noise moves from one pick to the
  // next (favouring whichever is darker, so the seam follows the grains instead of a soft fade);
  // the texture's own gradients are kept so filtering stays sharp (after Inigo Quilez,
  // "texture repetition", technique 3). bump: relief from the photo itself (its brightness as
  // height), sampled the same way, for a photo that comes without a normal map.
  const NOTILE = [
    'float ntH(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }',
    'float ntN(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);',
    '  return mix(mix(ntH(i), ntH(i + vec2(1.0, 0.0)), f.x), mix(ntH(i + vec2(0.0, 1.0)), ntH(i + vec2(1.0, 1.0)), f.x), f.y); }',
    'vec4 noTile(sampler2D s, vec2 uv) {',
    '  float k = ntN(uv * 0.55) * 0.65 + ntN(uv * 1.9 + 5.3) * 0.35;',
    '  vec2 gx = dFdx(uv), gy = dFdy(uv);',
    '  float l = k * 9.0, f = fract(l), ia = floor(l);',
    '  vec2 oa = sin(vec2(3.0, 7.0) * ia), ob = sin(vec2(3.0, 7.0) * (ia + 1.0));',
    '  vec4 a = textureGrad(s, uv + oa, gx, gy), b = textureGrad(s, uv + ob, gx, gy);',
    '  return mix(a, b, smoothstep(0.2, 0.8, f - 0.1 * dot(a - b, vec4(1.0))));',
    '}'].join('\n');
  // The same, for a material whose photo maps all share one repeat (pbr): the noise, the two shifts
  // and the gradients worked out once per pixel at the top of main (ntPrep) instead of once per map,
  // and the packed occlusion/roughness/metal photo, one texture under three names, read once (ntArm)
  // instead of three times.
  const NOTILE_ONE = [
    'vec2 ntGX, ntGY, ntOA, ntOB; float ntF, ntK; vec4 ntArm;',
    // (NT_TRK, the racing road: its photo laid in the track's own frame, metres along the lap and across,
    // instead of the world's x and z. The ribbon's uv is the world's, so the photo's faint streaks ran one
    // compass way on every straight and corner, a pattern at a fixed angle across the road that the owner
    // saw at once (2026-12-21). A circuit is paved in lanes along the lap, so its grain runs with the road.
    // ntNM turns the normal map's slopes from the track frame back into the uv frame its tangents use)
    'vec2 ntUVt; float ntT = 0.0; mat2 ntNM = mat2(1.0); uniform float uNtTrkS;',
    // (d: the pixel's distance from the eye. The shifted copies apply at every distance: they once
    // faded in only from 10 to 18 m, on the idea that a tile nearer fills the view, but the asphalt's
    // tile is 2 m, so from the cockpit six identical copies stood side by side across the road at
    // 3 to 10 m, the part of the track seen most (2026-12-21, owner: "it feels too repeating").
    // Cost: a second read only in the seams, a fifth of those pixels)
    'uniform float uNtOff;',
    'void ntPrep(vec2 uv, float d) {',
    '  ntK = uNtOff > 0.5 ? 0.0 : 1.0;',
    '#ifdef R3_LITE',
    '  float k = ntN(uv * 0.55) * 0.65 + 0.175;',
    '#else',
    '  float k = ntN(uv * 0.55) * 0.65 + ntN(uv * 1.9 + 5.3) * 0.35;',
    '#endif',
    '  ntGX = dFdx(uv); ntGY = dFdy(uv);',
    '  float l = k * 9.0, ia = floor(l); ntF = fract(l);',
    '  ntOA = sin(vec2(3.0, 7.0) * ia); ntOB = sin(vec2(3.0, 7.0) * (ia + 1.0)); }',
    // (two reads only in the seam between one shifted copy and the next, a fifth of the surface;
    // elsewhere one, the copy that would have won the blend anyway. Reading both everywhere cost
    // 1.7 ms at 1080p: on the road at a low angle every read is a full anisotropic one. Explicit
    // gradients, so a read inside the branch filters as it would outside it)
    'vec4 noTile2(sampler2D s, vec2 uv) {',
    '  if (ntF < 0.38) return textureGrad(s, uv + ntOA, ntGX, ntGY);',
    '  if (ntF > 0.62) return textureGrad(s, uv + ntOB, ntGX, ntGY);',
    '  vec4 a = textureGrad(s, uv + ntOA, ntGX, ntGY), b = textureGrad(s, uv + ntOB, ntGX, ntGY);',
    '  return mix(a, b, smoothstep(0.42, 0.58, ntF - 0.04 * dot(a - b, vec4(1.0))));',
    '}',
    'vec4 noTile1(sampler2D s, vec2 uv) {',
    '#ifdef NT_TRK',
    '  if (ntT > 0.5) uv = ntUVt;',
    '#endif',
    '  if (ntK <= 0.0) return textureGrad(s, uv, ntGX, ntGY);',
    '  if (ntK >= 1.0) return noTile2(s, uv);',
    '  return mix(textureGrad(s, uv, ntGX, ntGY), noTile2(s, uv), ntK);',
    '}',
    'vec4 noTile1N(sampler2D s, vec2 uv) {',
    '  vec4 t = noTile1(s, uv);',
    '#ifdef NT_TRK',
    '  if (ntT > 0.5) t.xy = ((t.xy * 2.0 - 1.0) * ntNM) * 0.5 + 0.5;',
    '#endif',
    '  return t;',
    '}'].join('\n');
  // (do the maps line up: the same repeat, offset, rotation and uv channel)
  const sameUv = ts => ts.every(t => t.repeat.equals(ts[0].repeat) && t.offset.equals(ts[0].offset) && t.rotation === ts[0].rotation && t.center.equals(ts[0].center) && (t.channel | 0) === (ts[0].channel | 0));
  // (in main, for NT_TRK: the track frame where the road has one, the lap and the pit lane; a town's streets have
  // none and keep the world's uv. Their lateral is one constant, offLine's 11 (vHw 1e4, line offset 0): taken for
  // a frame, nA held only the rounding noise of that constant's derivatives, and scaled up to a turn it threw the
  // normal map's slopes many times too steep, a black hatching beside the lap in every harbour city).
  // nA is how the map's uv maps to the track's metres on this triangle, from the screen derivatives of
  // both; scaled to a pure turn, its transpose carries the normal map's slopes back. (A mesh with no trk at all reads 0, 0 and keeps the world's uv too)
  const NT_TRK_MAIN = [
    '#if defined( NT_TRK ) && defined( R3_TRK )',
    '  if (abs(vTrk.x) + abs(vTrk.y) > 0.5 && (vHw < 1e3 || abs(vTrk.z) > 20.0)) {',
    '    ntT = 1.0; ntUVt = vTrk.xy * uNtTrkS;',
    '    mat2 nJ = mat2(dFdx(vMapUv), dFdy(vMapUv));',
    '    if (abs(determinant(nJ)) > 1e-12) { mat2 nA = mat2(dFdx(vTrk.xy), dFdy(vTrk.xy)) * inverse(nJ); float nS = sqrt(abs(determinant(nA)));',
    '      if (nS > 1e-6) ntNM = nA / nS; }',
    '  }',
    '#endif', ''].join('\n');
  function noTile(m, bump) {
    const prev = m.userData.patchExtra || null, key = m.userData.patchKey || '';
    if (bump) { m.bumpMap = m.map; m.bumpScale = bump; }
    const maps = [m.map, m.normalMap, m.roughnessMap, m.aoMap, m.metalnessMap].filter(Boolean);
    const arm = m.aoMap && m.aoMap === m.roughnessMap && m.aoMap === m.metalnessMap;
    if (!bump && m.map && sameUv(maps)) {
      m.userData.patchKey = key + '_nt1' + (arm ? 'a' : '');
      m.userData.patchExtra = sh => {
        if (prev) prev(sh);
        const C = THREE.ShaderChunk, swap = (chunk, from, to) => C[chunk].split(from).join(to);
        sh.fragmentShader = (/asph/.test(key) ? '#define NT_TRK\n' : '') + NOTILE + '\n' + NOTILE_ONE + '\n' + sh.fragmentShader
          .replace('void main() {', 'void main() {\n' + NT_TRK_MAIN + '  ntPrep(ntT > 0.5 ? ntUVt : vMapUv, length(vViewPosition));' + (arm ? LITE.on ? ' ntArm = textureLod(aoMap, vAoMapUv, 12.0);' : ' ntArm = noTile1(aoMap, vAoMapUv);' : ''))
          .replace('#include <map_fragment>', swap('map_fragment', 'texture2D( map,', 'noTile1( map,'))
          // (light version: the surface's mean gloss and shade, and no relief: the photo holds its own light and dark)
          .replace('#include <normal_fragment_maps>', LITE.on ? '' : swap('normal_fragment_maps', 'texture2D( normalMap,', 'noTile1N( normalMap,'))
          .replace('#include <roughnessmap_fragment>', arm ? swap('roughnessmap_fragment', 'texture2D( roughnessMap, vRoughnessMapUv )', 'ntArm') : swap('roughnessmap_fragment', 'texture2D( roughnessMap,', 'noTile1( roughnessMap,'))
          .replace('#include <metalnessmap_fragment>', arm ? swap('metalnessmap_fragment', 'texture2D( metalnessMap, vMetalnessMapUv )', 'ntArm') : swap('metalnessmap_fragment', 'texture2D( metalnessMap,', 'noTile1( metalnessMap,'))
          .replace('#include <aomap_fragment>', arm ? swap('aomap_fragment', 'texture2D( aoMap, vAoMapUv )', 'ntArm') : swap('aomap_fragment', 'texture2D( aoMap,', 'noTile1( aoMap,'));
      };
      m.needsUpdate = true;
      return m;
    }
    m.userData.patchKey = key + '_nt' + (bump || '');
    m.userData.patchExtra = sh => {
      if (prev) prev(sh);
      const C = THREE.ShaderChunk, swap = (chunk, from, to) => C[chunk].split(from).join(to);
      sh.fragmentShader = NOTILE + '\n' + sh.fragmentShader
        .replace('#include <map_fragment>', swap('map_fragment', 'texture2D( map,', 'noTile( map,'))
        .replace('#include <roughnessmap_fragment>', swap('roughnessmap_fragment', 'texture2D( roughnessMap,', 'noTile( roughnessMap,'))
        .replace('#include <normal_fragment_maps>', swap('normal_fragment_maps', 'texture2D( normalMap,', 'noTile( normalMap,'))
        .replace('#include <bumpmap_pars_fragment>', swap('bumpmap_pars_fragment', 'texture2D( bumpMap,', 'noTile( bumpMap,'))
        // (the ARM photo's occlusion and metal too, read through the same shifted copies: left as they
        // were, the occlusion's dark pits stayed on the 2 m grid while the colour moved off it)
        .replace('#include <metalnessmap_fragment>', swap('metalnessmap_fragment', 'texture2D( metalnessMap,', 'noTile( metalnessMap,'))
        .replace('#include <aomap_fragment>', swap('aomap_fragment', 'texture2D( aoMap,', 'noTile( aoMap,'));
    };
    m.needsUpdate = true;
    return m;
  }

  // three draws a transparent double-sided material in two passes (back faces, then front), and
  // switches the material's side between them with needsUpdate, which makes it look the shader up
  // again, twice per mesh per frame (the car decals, glass and lights: about fifty a frame, 4% of
  // the main thread). Each such mesh is split instead into a back-side mesh (the original, so it
  // keeps its place in the draw order) and a front-side copy as its child (same place, same depth
  // in the sort, a later id, so it draws right after): the same two passes in the same order,
  // and no material ever changes side. The copy casts no shadow (the original still does).
  const splitOf = new WeakMap();
  function splitTwoSided(root) {
    const todo = [];
    root.traverse(o => {
      if (!o.isMesh || o.userData.twoSidedCopy || Array.isArray(o.material)) return;
      const m = o.material;
      if ((m.transparent && m.side === THREE.DoubleSide && !m.forceSinglePass) || splitOf.has(m)) todo.push(o);
    });
    for (const o of todo) {
      const m = o.material;
      let pair = splitOf.get(m);
      if (!pair) {
        // (userData is shared, not copied: three's clone copies it through JSON, and ours holds
        // shader uniforms and textures)
        const ud = m.userData; m.userData = {};
        const back = m.clone(), front = m.clone();
        m.userData = ud;
        for (const x of [back, front]) { x.userData = ud; x.defaultAttributeValues = m.defaultAttributeValues; x.onBeforeRender = m.onBeforeRender; x.onBeforeCompile = m.onBeforeCompile; if (m.customProgramCacheKey !== THREE.Material.prototype.customProgramCacheKey) x.customProgramCacheKey = m.customProgramCacheKey; }
        back.side = THREE.BackSide; front.side = THREE.FrontSide;
        pair = { back, front };
        splitOf.set(m, pair); splitOf.set(back, pair); splitOf.set(front, pair);
      }
      o.material = pair.back;
      const c = new THREE.Mesh(o.geometry, pair.front);
      c.userData.twoSidedCopy = true; c.castShadow = false; c.receiveShadow = o.receiveShadow;
      c.renderOrder = o.renderOrder; c.frustumCulled = o.frustumCulled; c.layers.mask = o.layers.mask;
      if (o.lodS) c.lodS = o.lodS;
      if (!o.matrixAutoUpdate) { c.matrixAutoUpdate = false; c.updateMatrix(); }
      o.add(c);
    }
    return todo.length;
  }

  // Barrier walls (the printed hoardings): a street circuit's concrete blocks have joints every
  // couple of metres, road grime climbing from the foot, black tyre scuffs at wheel height where
  // cars have touched, and weathering over the print. uv.y runs from the foot (0) to the top (about
  // 1) of the face, uv.x along it; the top of the block is told apart by the surface's own slope.
  function barrierWear(m) {
    return ext(m, 'barrier', sh => {
      sh.fragmentShader = NOISE + '\n' + sh.fragmentShader.replace('#include <map_fragment>', [
        '#include <map_fragment>',
        '#ifdef USE_MAP',
        '  { vec3 bN = normalize(cross(dFdx(vFogWorld), dFdy(vFogWorld)));',
        '    float bSide = 1.0 - smoothstep(0.5, 0.8, abs(bN.y));',
        '    float bV = vMapUv.y, bU = vMapUv.x;',
        '    float bDirt = (1.0 - smoothstep(0.0, 0.38, bV)) * (0.5 + 0.5 * wNoise(vFogWorld.xz * 0.6 + vFogWorld.y * 2.0));',
        '    float bScuff = smoothstep(0.1, 0.18, bV) * (1.0 - smoothstep(0.36, 0.48, bV)) * smoothstep(0.62, 0.86, wNoise(vec2(bU * 3.0, 4.0) + vFogWorld.xz * 0.03)) * (0.6 + 0.4 * wNoise(vec2(bU * 40.0, bV * 12.0)));',
        '    float bJw = fwidth(bU * 2.0) * 1.5 + 0.004;',
        '    float bJoint = 1.0 - smoothstep(0.0, bJw, abs(fract(bU * 2.0 + 0.5) - 0.5));',
        '    float bWx = 0.92 + 0.08 * wNoise(vFogWorld.xz * 0.25 + vFogWorld.y);',
        // each board a slightly different age (printed at different times, washed differently)
        '    float bPan = fract(sin(floor(bU * 2.0 + 0.5) * 12.9898 + floor(vFogWorld.x * 0.01) * 4.1) * 43758.5453);',
        '    bWx *= 0.9 + 0.1 * bPan;',
        // black tyre rubber smeared along the lower face where wheels have kissed it
        '    float bRub = (1.0 - smoothstep(0.05, 0.3, bV)) * smoothstep(0.55, 0.8, wNoise(vec2(bU * 1.3, 0.0) + vFogWorld.xz * 0.05)) * (0.5 + 0.5 * wNoise(vec2(bU * 60.0, bV * 3.0)));',
        // printed whites are never paper white in sun: keep them under about 0.75 albedo
        '    float bL = dot(diffuseColor.rgb, vec3(0.2126, 0.7152, 0.0722));',
        '    diffuseColor.rgb *= mix(1.0, min(1.0, 0.75 / max(bL, 1e-3)), bSide);',
        '    diffuseColor.rgb *= mix(1.0, bWx * (1.0 - 0.45 * bDirt) * (1.0 - 0.62 * bScuff) * (1.0 - 0.7 * bRub) * (1.0 - 0.45 * bJoint), bSide);',
        '  }',
        '#endif'].join('\n'));
    });
  }
  F1.R3S = { FOG_GOLD, WX_FIELD, unlit, WET_SKY, OC_HORIZON, OC_SKY, WET_ALB, setFlood, flood: FLOOD, setTowerFill, tower: TOWER, setTun, tun: TUN, setCityL, setLite, lite: LITE, U, SOFT_W, SOFT_H, patch, patchTree, splitTwoSided, noTile, hdrTexture, LAWN, LAWN_ROUGH, wear: { verge: vergeWear, asphalt: asphaltWear, kerb: kerbWear, paint: paintWear, runPaint: runPaintWear, astro: astroWear, zinc: zincTone, barrier: barrierWear, ground: groundRunWear } };
})(typeof window !== 'undefined' ? window : globalThis);
