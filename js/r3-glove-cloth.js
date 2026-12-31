// The cloth of the driver's gloves and sleeves (posed by js/r3-glove.js), after real F1 gloves: a fine matt
// knit on the back, suede with printed silicone on the palm, low moulded bars over the first finger joints,
// piping along the seams, and a long soft cuff over the end of the race suit's sleeve.
// Two pictures (1024) carry the relief, the prints and the masks; the colours are the team's own.
(function (G) {
  'use strict';
  const F1 = G.F1, THREE = G.THREE;

  const PICTURE = 1024; // their size, in pixels
  const RELIEF_FILE = 'assets/glove_n_1024.webp'; // slope (r, g), hollows (b), prints as a distance field (alpha)
  const MASK_FILE = 'assets/glove_m_1024.webp'; // bars (r), stripe (g), piping (b), suede and silicone (alpha)

  // ---------- the teams' colours ----------
  // Every team's own pair, to go with its suit. BASE, ACCENT and THIRD are the team's three colours. num: the
  // driver's number, where it differs from print. The silicone on the palm is dark on dark, a difference in
  // shine more than in colour.
  const BASE = 'base', ACCENT = 'accent', THIRD = 'third';
  const KITS = {
    vanta: {
      main: '#343539', panel: '#343539', tips: '#343539', cuff: '#343539', hem: THIRD, palm: '#1e1f23',
      grip: '#111215', bars: THIRD, stripe: THIRD, pipe: THIRD, print: ACCENT,
    },
    ferro: {
      main: BASE, panel: BASE, tips: '#141416', cuff: BASE, hem: '#141416', palm: '#1b1b1e',
      grip: '#0f0f11', bars: ACCENT, stripe: ACCENT, pipe: '#141416', print: ACCENT,
    },
    meridian: {
      main: '#2d3836', panel: '#2d3836', tips: BASE, cuff: BASE, hem: '#2d3836', palm: '#1a2122',
      grip: '#0e1415', bars: BASE, stripe: ACCENT, pipe: BASE, print: '#e6ecec',
    },
    halcyon: {
      main: '#33353a', panel: BASE, tips: '#33353a', cuff: '#33353a', hem: BASE, palm: '#1c1d21',
      grip: '#101114', bars: BASE, stripe: BASE, pipe: '#0b0c0e', print: '#eef0f2',
    },
    norrland: {
      main: BASE, panel: BASE, tips: BASE, cuff: BASE, hem: THIRD, palm: '#15201b',
      grip: '#0a130f', bars: THIRD, stripe: THIRD, pipe: '#08291b', print: ACCENT,
    },
    solenne: {
      main: '#e4e8ec', panel: BASE, tips: '#e4e8ec', cuff: BASE, hem: ACCENT, palm: '#1a2342',
      grip: '#0e1530', bars: BASE, stripe: ACCENT, pipe: BASE, print: '#eef2f5', num: BASE,
    },
    kodiak: {
      main: BASE, panel: BASE, tips: ACCENT, cuff: BASE, hem: THIRD, palm: '#171b30',
      grip: '#0d101f', bars: THIRD, stripe: ACCENT, pipe: '#0c1640', print: THIRD,
    },
    tessera: {
      main: '#e9ebef', panel: '#e9ebef', tips: '#e9ebef', cuff: '#e9ebef', hem: '#14227a', palm: '#1a2040',
      grip: '#10142a', bars: '#de1820', stripe: '#14227a', pipe: '#14227a', print: '#14227a', num: '#14227a',
    },
    brightwater: {
      main: BASE, panel: BASE, tips: '#1a1c20', cuff: BASE, hem: THIRD, palm: '#1c1e22',
      grip: '#101114', bars: THIRD, stripe: '#1a1c20', pipe: '#1a1c20', print: '#1a1c20',
    },
    aurex: {
      main: '#3a3c40', panel: '#3a3c40', tips: ACCENT, cuff: '#3a3c40', hem: ACCENT, palm: '#1f2023',
      grip: '#121315', bars: ACCENT, stripe: BASE, pipe: '#101113', print: BASE,
    },
    mistral: {
      main: '#c894b3', panel: '#c894b3', tips: '#16181d', cuff: '#c894b3', hem: BASE, palm: '#141b2b',
      grip: '#0c111c', bars: BASE, stripe: BASE, pipe: '#181b48', print: '#181b48',
    },
  };
  // the order of the colours in the shader, where each is called GC_ and its name
  const PARTS = ['main', 'panel', 'tips', 'cuff', 'hem', 'palm', 'grip', 'bars', 'stripe', 'pipe', 'print', 'num'];
  const WHITEST = 0.62; // dyed cloth never sends back all of the light, the brightest colour about six tenths
  // (and white Nomex is not bleached: with half of the light its knit and folds still show in full sun)
  const WHITEST_LUMA = 0.48;
  const SUIT_WHITEST_LUMA = 0.4; // (a suit's heavier weave less: a thigh in the sun is not brighter than the glove above it)
  // A dye is never as pure as a paint: the fibres' own surfaces send some light back undyed, about three hundredths of
  // it, and the shade between the threads takes a quarter of the rest.
  const DYE = 0.75, UNDYED = 0.03;
  const SUIT_SHEEN = 0.55;
  const CLOTH_TILE = '0.1'; // metres the scanned cloth covers: the glove's knit has a stitch every 0.8 mm
  const HOLLOW_DEPTH = 0.3; // how dark the hollows between the seams and folds are, of what the picture holds

  function dyed(colour, team, whitest = WHITEST_LUMA) {
    const c = new THREE.Color(team[colour] || colour), brightest = Math.max(c.r, c.g, c.b);
    if (brightest > WHITEST) c.multiplyScalar(WHITEST / brightest);
    const luma = 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b;
    if (luma > whitest) c.multiplyScalar(whitest / luma);
    return c.multiplyScalar(DYE).addScalar(UNDYED);
  }
  // Loose fibres standing off the cloth scatter light at a grazing look: a pale rim, half in the cloth's own colour.
  const FIBRES = 0.12, BRIGHTEST_RIM = 0.4;
  function rimColour(dye) {
    return new THREE.Color(...dye.toArray().map(v => (FIBRES + Math.min(v, BRIGHTEST_RIM)) / 2));
  }
  // the race suit's cloth: its colour, and its sheen's away from the arms
  function suitColours(team) {
    const dye = dyed(BASE, team, SUIT_WHITEST_LUMA);
    return { dye, sheen: rimColour(dye).multiplyScalar(SUIT_SHEEN) };
  }
  function kitColours(team) {
    const kit = KITS[team.id] || KITS.vanta;
    return PARTS.map(part => dyed(kit[part] || kit.print, team));
  }

  // ---------- the pictures ----------
  const relief = { value: null }, mask = { value: null };
  let loading = null;

  function onePixel(r, g, b, a) {
    const t = new THREE.DataTexture(new Uint8Array([r, g, b, a]), 1, 1);
    t.needsUpdate = true;
    return t;
  }
  async function loadPicture(file, uniform) {
    if (!(F1.Offline && F1.Offline.get)) return;
    const blob = await F1.Offline.get(file);
    const t = new THREE.Texture(await createImageBitmap(blob, { premultiplyAlpha: 'none', colorSpaceConversion: 'none' }));
    t.flipY = false;
    t.colorSpace = THREE.NoColorSpace;
    t.anisotropy = 8;
    t.minFilter = THREE.LinearMipmapLinearFilter;
    t.needsUpdate = true;
    uniform.value = t;
    if (F1.BC7) F1.BC7.upgrade(t, file, blob, false);
  }
  function loadPictures() {
    if (loading) return;
    relief.value = onePixel(128, 128, 158, 102); // (a plain glove until they are here)
    mask.value = onePixel(0, 0, 0, 102);
    loading = Promise.all([loadPicture(RELIEF_FILE, relief), loadPicture(MASK_FILE, mask)])
      .catch(e => console.warn('Slipstream: glove pictures unavailable, plain gloves', e));
  }

  // ---------- the prints ----------
  // The team's word on the cuff and the driver's number on the back of the hand are cut out of the relief
  // picture's print sheet. For each print: u and v, the rows that take a place in the pictures to one in the
  // sheet, and box, the print's edges there.
  const NOWHERE = { u: new THREE.Vector3(0, 0, -1), v: new THREE.Vector3(0, 0, -1), box: new THREE.Vector4() };
  const DIGIT_SHIFT = 0.47; // how far each of two digits stands off the middle, in digit widths

  // toMm: pictures to millimetres (across, toward the fingers); size: the print's, in millimetres; rect: its
  // place in the sheet (x, y, width, height), pixels; shift: across the hand, millimetres
  function placePrint(side, toMm, size, rect, shift = 0) {
    const [x, y, w, h] = rect.map(v => v / PICTURE), perMm = w / size[0];
    // on the left hand, the mirrored one, the print runs the other way, so that it still reads
    const across = -side * perMm, along = -h / size[1];
    return {
      u: new THREE.Vector3(toMm[0][0] * across, toMm[0][1] * across, toMm[0][2] * across + x + w / 2 - shift * perMm),
      v: new THREE.Vector3(toMm[1][0] * along, toMm[1][1] * along, toMm[1][2] * along + y + h / 2),
      box: new THREE.Vector4(x, y, x + w, y + h),
    };
  }
  function placePrints(sheet, teamId, side, number) {
    const digits = String(number == null ? '' : number).slice(-2).split('').map(Number), two = digits.length > 1;
    const word = placePrint(side, sheet.word, sheet.wsize, sheet.wr[Math.max(0, sheet.teams.indexOf(teamId))]);
    const digit = (k, shift) => placePrint(side, sheet.mark, sheet.msize, sheet.mr[digits[k]], shift * sheet.msize[0]);
    const first = digits.length ? digit(0, two ? -DIGIT_SHIFT : 0) : NOWHERE;
    const prints = [word, first, two ? digit(1, DIGIT_SHIFT) : NOWHERE];
    // which of the two digits a place belongs to: below zero, the first
    const middle = two ? new THREE.Vector3(...sheet.mark[0]).multiplyScalar(-side) : new THREE.Vector3(0, 0, -1);
    return { u: prints.map(p => p.u), v: prints.map(p => p.v), box: prints.map(p => p.box), middle };
  }

  // ---------- the shader ----------
  const VERTEX_HEAD = `
    attribute vec4 aGl;
    attribute float aAO;
    varying vec4 vGlove; // finger end, thumb panel, height up the arm, glove (1) or sleeve (0)
    varying vec3 vGlovePic; // place in the pictures, open sky
  `;
  const VERTEX_BEGIN = `
    #include <begin_vertex>
    vGlove = aGl;
    vGlovePic = vec3(uv, aAO);
  `;
  // The sun shadow is looked up 8 mm off the cloth, not 3: a hand is all steep slopes to the shadow map, and
  // came out speckled.
  const VERTEX_SHADOW = THREE.ShaderChunk.shadowmap_vertex.replace(
    /directionalLightShadows\[ i \]\.shadowNormalBias/g, '( 2.6 * directionalLightShadows[ i ].shadowNormalBias )');

  const FRAGMENT_HEAD = `
    #define R3_SOFT_SUN
    ${PARTS.map((part, i) => `#define GC_${part.toUpperCase()} uGloveCol[${i}]`).join('\n')}
    varying vec4 vGlove;
    varying vec3 vGlovePic;
    uniform vec3 uGloveCol[${PARTS.length}];
    uniform vec3 uSuitCol;
    uniform sampler2D uFabric; // the scanned cloth of js/r3-car.js: suit weave (r), knit (g), suede nap (b)
    uniform sampler2D uGloveRelief;
    uniform sampler2D uGloveMask;
    uniform vec3 uPrintU[3];
    uniform vec3 uPrintV[3];
    uniform vec4 uPrintBox[3];
    uniform vec3 uPrintMiddle;
    float gvOpen, gvSpec, gvSheen;

    // how much of the word on the cuff or of the number on the hand's back covers this place
    float glovePrint(vec2 pic, bool onCuff) {
      vec3 at = vec3(pic, 1.0), u, v;
      vec4 box;
      if (onCuff) { u = uPrintU[0]; v = uPrintV[0]; box = uPrintBox[0]; }
      else if (dot(uPrintMiddle, at) < 0.0) { u = uPrintU[1]; v = uPrintV[1]; box = uPrintBox[1]; }
      else { u = uPrintU[2]; v = uPrintV[2]; box = uPrintBox[2]; }
      vec2 p = vec2(dot(u, at), dot(v, at));
      float inside = step(box.x, p.x) * step(p.x, box.z) * step(box.y, p.y) * step(p.y, box.w);
      float field = (texture2D(uGloveRelief, p).a - 0.4) / 0.6;
      float edge = clamp(fwidth(field), 0.02, 0.3);
      return inside * smoothstep(0.5 - edge, 0.5 + edge, field);
    }
    // soft folds of the sleeve, deeper by the cuff and at the elbow; mm: up the arm, around: radians round it
    // (whole turns only, so that no seam shows)
    float sleeveFolds(float mm, float around) {
      float rings = sin(mm * 0.105 + 1.9 * sin(around + mm * 0.011) + 0.8 * sin(2.0 * around - mm * 0.031));
      float slants = sin(mm * 0.061 - around + 1.6 * sin(mm * 0.027 + 2.0 * around));
      float depth = 0.45 + 0.55 * max(1.0 - smoothstep(84.0, 135.0, mm), smoothstep(170.0, 240.0, mm));
      return (0.55 * rings * abs(rings) + 0.45 * slants) * depth;
    }
  `;
  const FRAGMENT_COLOUR = `
    float gvGlove = step(0.5, vGlove.w);
    float gvUp = vGlove.z * 255.0 - 120.0; // millimetres up the arm from the wrist
    vec2 gvSleeve = vGlovePic.xy * 0.8 - 0.2; // round the sleeve and up it, metres
    vec2 gvAt = gvGlove > 0.5 ? vGlovePic.xy * 0.353 : gvSleeve; // place on the cloth, metres
    vec4 gvRelief = texture2D(uGloveRelief, vGlovePic.xy);
    vec4 gvMask = texture2D(uGloveMask, vGlovePic.xy);
    vec4 gvWeave = texture2D(uFabric, gvAt / ${CLOTH_TILE});
    float gvPalm = (gvMask.a - 0.4) / 0.6; // (alpha runs from 0.4: a clear pixel's colour does not survive decoding)
    float gvSuede = smoothstep(0.12, 0.38, gvPalm), gvSilicone = smoothstep(0.62, 0.88, gvPalm);

    vec3 gvCol = mix(GC_MAIN, GC_PANEL, smoothstep(0.47, 0.53, vGlove.y) * step(gvUp, 16.0));
    gvCol = mix(gvCol, GC_TIPS, smoothstep(0.49, 0.51, vGlove.x));
    gvCol = mix(gvCol, GC_CUFF, smoothstep(15.4, 16.0, gvUp));
    gvCol = mix(gvCol, GC_HEM, smoothstep(58.7, 59.3, gvUp));
    gvCol = mix(gvCol, GC_STRIPE, smoothstep(0.3, 0.7, gvMask.g));
    gvCol = mix(gvCol, GC_BARS, smoothstep(0.3, 0.7, gvMask.r));
    gvCol = mix(gvCol, GC_PIPE, smoothstep(0.35, 0.65, gvMask.b));
    gvCol = mix(gvCol, GC_PALM, gvSuede);
    gvCol = mix(gvCol, GC_GRIP, gvSilicone);
    bool gvOnCuff = gvUp > 5.0;
    float gvPrint = glovePrint(vGlovePic.xy, gvOnCuff) * (1.0 - gvSuede);
    gvCol = mix(gvCol, gvOnCuff ? GC_PRINT : GC_NUM, gvPrint);

    // the suit: its own cuff under the glove's, stitched seams round the forearm
    float gvSuitUp = gvSleeve.y * 1000.0, gvSeam = fract(gvSuitUp / 85.0);
    float gvStitch = step(100.0, gvSuitUp) * (step(gvSeam, 0.012) + step(0.03, gvSeam) * step(gvSeam, 0.04));
    vec3 gvSuitCol = uSuitCol * (1.0 - 0.45 * gvStitch);
    float gvFolds = gvGlove > 0.5 ? 0.0 : sleeveFolds(gvSuitUp, gvSleeve.x * 23.8);

    // the weave fades out as it gets finer than the screen can show, or it would shimmer
    float gvPixel = max(length(dFdx(gvAt)), length(dFdy(gvAt)));
    float gvNear = 1.0 - smoothstep(0.0003, 0.0009, gvPixel);
    // (in relief a stitch takes four pixels at least: with fewer its slopes are guesses, and dark dots stand on the lit cloth)
    float gvStitches = 1.0 - smoothstep(0.00012, 0.00025, gvPixel);
    // (the thicker and thinner yarns of the suit's weave run through the knit too: seen from further off they are what
    // tells cloth from rubber)
    float gvYarn = (gvWeave.r - 0.42) * 1.3;
    float gvThread = mix(gvWeave.r, mix(gvWeave.g + gvYarn, gvWeave.b, gvSuede), gvGlove);
    gvThread = mix(0.5, gvThread, 0.35 + 0.65 * gvNear);

    gvSuitCol *= mix(0.74, 1.12, gvThread) * (1.0 + 0.16 * gvFolds);
    gvCol *= mix(mix(0.70, 1.14, gvThread), 1.0, max(gvSilicone, gvPrint * 0.6));
    gvCol = mix(gvSuitCol, gvCol, gvGlove);
    gvCol *= mix(1.0, mix(0.45, 1.1, gvRelief.b), gvGlove * 0.8 * ${HOLLOW_DEPTH});

    gvOpen = vGlovePic.z * mix(1.0, smoothstep(0.0, 0.62, gvRelief.b), gvGlove * ${HOLLOW_DEPTH});
    gvSpec = mix(0.35, mix(mix(0.3, 0.2, gvSuede), 0.9, gvSilicone), gvGlove);
    gvSheen = mix(${SUIT_SHEEN}, mix(mix(0.5, 0.8, gvSuede), 0.0, max(gvSilicone, gvPrint)), gvGlove);
    diffuseColor.rgb = gvCol;
  `;
  const FRAGMENT_ROUGHNESS = `
    #include <roughnessmap_fragment>
    roughnessFactor = mix(0.9, mix(mix(0.9, 0.96, gvSuede), 0.56, gvSilicone), gvGlove);
  `;
  const FRAGMENT_NORMAL = `
    #include <normal_fragment_maps>
    {
      // the picture's relief on its own axes, found from how it runs across the screen
      vec3 alongX = dFdx(-vViewPosition), alongY = dFdy(-vViewPosition);
      vec2 picX = dFdx(vGlovePic.xy), picY = dFdy(vGlovePic.xy);
      vec3 r1 = cross(alongY, normal), r2 = cross(normal, alongX);
      vec3 tangent = r1 * picX.x + r2 * picY.x, bitangent = r1 * picX.y + r2 * picY.y;
      float unit = inversesqrt(max(max(dot(tangent, tangent), dot(bitangent, bitangent)), 1e-20));
      vec2 slope = (gvRelief.xy * 2.0 - 1.0) * gvGlove;
      vec3 bump = (tangent * slope.x + bitangent * slope.y) * unit;
      // the cloth's own weave and folds as relief, from their slope on the screen (Mikkelsen)
      float weave = mix(0.0008, 0.0006 * (1.0 - gvSilicone), gvGlove);
      float height = gvThread * gvStitches * weave + gvFolds * 0.0016;
      float det = dot(alongX, r1);
      vec3 rise = (dFdx(height) * r1 + dFdy(height) * r2) / max(abs(det), 1e-12);
      normal = normalize(normal + (bump - rise) * sign(det) * faceDirection);
    }
  `;
  // (rimColour as above; there are no loose fibres on silicone)
  const FRAGMENT_LIGHTS = `
    #include <lights_physical_fragment>
    material.sheenColor *= mix(vec3(${FIBRES}), min(diffuseColor.rgb, ${BRIGHTEST_RIM}), 0.5) * gvSheen;
    material.specularColor *= gvSpec;
    material.specularF90 *= gvSpec;
  `;
  const FRAGMENT_AO = `
    #include <aomap_fragment>
    // (only what the hand's own relief hides beyond the traced light of the whole cockpit, js/r3-cockpitlight.js)
    float gvFine = min(1.0, gvOpen / max(vCk.a, 0.05));
    reflectedLight.indirectDiffuse *= gvFine;
    reflectedLight.indirectSpecular *= gvFine * gvFine;
    reflectedLight.directSpecular *= mix(0.4, 1.0, gvOpen);
  `;

  function patchShader(shader, uniforms) {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = VERTEX_HEAD + shader.vertexShader
      .replace('#include <begin_vertex>', VERTEX_BEGIN)
      .replace('#include <shadowmap_vertex>', VERTEX_SHADOW);
    shader.fragmentShader = FRAGMENT_HEAD + shader.fragmentShader
      .replace('#include <color_fragment>', FRAGMENT_COLOUR)
      .replace('#include <roughnessmap_fragment>', FRAGMENT_ROUGHNESS)
      .replace('#include <normal_fragment_maps>', FRAGMENT_NORMAL)
      .replace('#include <lights_physical_fragment>', FRAGMENT_LIGHTS)
      .replace('#include <aomap_fragment>', FRAGMENT_AO);
  }

  // One arm's cloth. side: 1 right, -1 left; fabric: the scanned cloth the suit uses too; sheet: where the
  // prints are, from the baked data.
  function material(team, side, fabric, number, sheet) {
    loadPictures();
    const prints = placePrints(sheet, team.id, side, number);
    const uniforms = {
      uGloveCol: { value: kitColours(team) },
      uSuitCol: { value: suitColours(team).dye },
      uFabric: { value: fabric },
      uGloveRelief: relief,
      uGloveMask: mask,
      uPrintU: { value: prints.u },
      uPrintV: { value: prints.v },
      uPrintBox: { value: prints.box },
      uPrintMiddle: { value: prints.middle },
    };
    const m = new THREE.MeshPhysicalMaterial({
      roughness: 0.9, metalness: 0,
      sheen: 1, sheenRoughness: 0.7, sheenColor: new THREE.Color(0xffffff),
    });
    m.name = 'glove';
    m.userData.patchKey = 'glove';
    m.userData.patchExtra = shader => patchShader(shader, uniforms);
    return F1.R3CockpitLight.receive(m);
  }

  F1.R3GloveCloth = { material, suitColours };
})(typeof window !== 'undefined' ? window : globalThis);
