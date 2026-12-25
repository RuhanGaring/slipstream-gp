// The 2026 slick, built here rather than taken from the car models (whose tyres are the old, wider
// size and carry the old markings). Sizes from the 2026 rules: front 280 mm wide and 705 mm across,
// rear 375 mm wide and 710 mm across, on the same 18 inch rim.
//
// The shape is a lathe: the cross-section turned about the axle. The tread is flat across its middle
// and rolls over a big round shoulder into a sidewall that is one convex curve all the way down:
// widest about half way (the section's full width, the rules' 280 and 375 mm), then curling in to the
// bead behind the rim's flange, as a balloon of an 18 inch tyre does. (Until 2026-12-01 the sidewall
// stood straight from the shoulder to near the bead: the photos show it bowed.)
// Normals come from the section's own tangent, so the tyre shades as one smooth surface at every
// detail level. Three levels: 64, 28 and 20 facets round, 2 x 11, 2 x 5 and 2 x 4 bands across
// (about 2800, 560 and 320 triangles: the full level as many as the model's own tyre had, in one
// draw instead of two).
//
// The sidewall's markings are one shared texture used as masks (red: the compound's colour, painted;
// green: the white barcode label; blue: moulded lettering and the shoulder's ticks, lighter rubber),
// so a compound change only changes a colour. The texture is laid flat over the side of the wheel,
// read from the wheel's own coordinates (u turned over on the inner side, so the lettering reads
// the right way round from either side). Layout after the 2026 tyre: a thin line hugging the rim, a
// thick arc down the leading side, the brand across the top and the tyre's name across the bottom,
// letter tops outward, a barcode label and the forest mark low on the leading side.
// Dimensions in metres; the wheel spins about its z axis.
(function (G) {
  'use strict';
  const F1 = G.F1, THREE = G.THREE, TAU = Math.PI * 2;
  const SIZE = { F: { R: 0.3525, hw: 0.14 }, R: { R: 0.355, hw: 0.1875 } };
  const ART_R = 0.36, TYK = 1 / (2 * ART_R); // the texture spans the wheel out to ART_R
  const LEVEL = [{ n: 64, up: 22, lo: 5 }, { n: 28, up: 10, lo: 2 }, { n: 20, up: 7, lo: 1 }];
  // The section, fitted to the 2026 rear tyre's photo seen end on (its outline measured at six heights,
  // matched within about 2 px of 250): the top of the tread as traced from the photo (smoothed), then
  // from ARC_FROM of the half width the shoulder falls away in one arc (CROWN lower at the edge in
  // all), the edge at EDGE of the half width.
  // There the tread meets the sidewall at an angle, a crease rounded over FILLET metres: the sidewall
  // (the glossy moulded face with the lettering) is one even arc, a circle's, from the crease out to
  // the full width and back in to the bead, its curve the same all the way (not bunched in the middle),
  // as the 2026 photos show it. (Until 2026-12-02 a superellipse: a flat tread and a tight corner, no crease.)
  // (the top of the tread traced from the photo and smoothed: TOP_A x (z / half width)^TOP_P lower,
  // 13 mm down at 0.72 of the half width on the rear; past ARC_FROM the shoulder's arc adds the rest)
  const EDGE = 0.88, CROWN = 0.034, TOP_A = 0.0336, TOP_P = 2.8, ARC_FROM = 0.718, P_ARC = 2, FILLET = 0.005;

  // the half section from the middle of the tread out to the bead: [rho, z, nRho, nZ]
  function section(R, hw, rb, zr, up, lo) {
    const k = hw / 0.1875, zE = EDGE * hw, cr = CROWN * k;
    const E = [R - cr, zE];
    // the sidewall's circle: through the crease and the bead, its outermost point at the full width
    // (centre [rc, hw - rad]; rc found by halving between the bead and the crease)
    const radOf = (P, rc) => ((P[0] - rc) ** 2 + (hw - P[1]) ** 2) / (2 * (hw - P[1]));
    let lo0 = rb, hi0 = E[0];
    for (let it = 0; it < 60; it++) { const m = (lo0 + hi0) / 2; if (radOf(E, m) > radOf([rb, zr], m)) lo0 = m; else hi0 = m; }
    const rm = (lo0 + hi0) / 2, rad = radOf(E, rm), zc = hw - rad;
    const aE = Math.atan2(E[1] - zc, E[0] - rm), aB = Math.atan2(zr - zc, rb - rm);
    const onArc = a => [rm + rad * Math.cos(a), zc + rad * Math.sin(a)];
    // the upper part, densely: the crowned tread, then the sidewall's arc out to the full width
    const D = 240, DT = 120, raw = [];
    const ta = TOP_A * k, extra = cr - ta * Math.pow(EDGE, TOP_P);
    const dropAt = zs => ta * Math.pow(zs, TOP_P) + (zs > ARC_FROM ? extra * Math.pow((zs - ARC_FROM) / (EDGE - ARC_FROM), P_ARC) : 0);
    for (let i = 0; i < DT; i++) { const u = i / DT; raw.push([R - dropAt(EDGE * u), zE * u]); }
    for (let i = 0; i <= D - DT; i++) raw.push(onArc(aE + (Math.PI / 2 - aE) * (i / (D - DT))));
    // the crease rounded: points within FILLET of it (along the section) averaged with their neighbours
    const sl = [0]; for (let i = 1; i < raw.length; i++) sl.push(sl[i - 1] + Math.hypot(raw[i][0] - raw[i - 1][0], raw[i][1] - raw[i - 1][1]));
    const sE = sl[DT], fil = FILLET * k, pts = raw.map((p, i) => {
      const off = Math.abs(sl[i] - sE); if (off > fil) return p;
      let x = 0, y = 0, ws = 0;
      for (let j = 0; j < raw.length; j++) { const q = Math.abs(sl[j] - sl[i]); if (q > fil - off + 1e-9) continue; const wt = 1 - q / (fil - off + 1e-9) + 1e-6; x += raw[j][0] * wt; y += raw[j][1] * wt; ws += wt; }
      return [x / ws, y / ws];
    });
    const w = [0];
    for (let i = 1; i <= D; i++) {
      const ds = Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
      const a0 = i > 1 ? Math.atan2(pts[i - 1][1] - pts[i - 2][1], pts[i - 1][0] - pts[i - 2][0]) : Math.PI / 2;
      const a1 = Math.atan2(pts[i][1] - pts[i - 1][1], pts[i][0] - pts[i - 1][0]);
      let da = Math.abs(a1 - a0); if (da > Math.PI) da = TAU - da;
      w.push(w[i - 1] + ds + 0.15 * da);
    }
    // rows picked out evenly by length plus turning, with three always on the crease (its middle and
    // the two ends of its rounding), so the edge is as crisp at every detail level
    const at = (arr, wt) => { let i = 0; while (i < D && arr[i + 1] < wt) i++; const f = i < D ? (wt - arr[i]) / Math.max(1e-9, arr[i + 1] - arr[i]) : 0, j = Math.min(D, i + 1); return [pts[i][0] + (pts[j][0] - pts[i][0]) * f, pts[i][1] + (pts[j][1] - pts[i][1]) * f]; };
    const wOf = s => { let i = 0; while (i < D && sl[i + 1] < s) i++; const f = i < D ? (s - sl[i]) / Math.max(1e-9, sl[i + 1] - sl[i]) : 0; return w[i] + (w[Math.min(D, i + 1)] - w[i]) * f; };
    const keep = [wOf(sE - fil), wOf(sE), wOf(sE + fil)], gap = (keep[2] - keep[0]) * 0.15;
    const goals = [];
    for (let q = 0; q <= up - 3; q++) { const g = (q / (up - 3)) * w[D]; if (g < keep[0] - gap || g > keep[2] + gap || q === 0 || q === up - 3) goals.push(g); }
    goals.push(...keep); goals.sort((a, b) => a - b);
    const out = goals.map(g => at(w, g));
    out[0] = [R, 0]; out[out.length - 1] = [rm, hw];
    // the lower sidewall: the same arc on, from the full width in to the bead behind the rim flange
    for (let q = 1; q <= lo; q++) out.push(onArc(Math.PI / 2 + (aB - Math.PI / 2) * (q / lo)));
    // normals from the tangent (central differences), pointing out of the tyre
    return out.map((p, i) => {
      const a = out[Math.max(0, i - 1)], b = out[Math.min(out.length - 1, i + 1)];
      let tr = b[0] - a[0], tz = b[1] - a[1];
      if (i === 0) { tr = 0; tz = 1; }
      const l = Math.hypot(tr, tz) || 1;
      return [p[0], p[1], tz / l, -tr / l];
    });
  }

  const geoCache = new Map();
  // one tyre: outer radius R, half width hw, bead radius rb, bead half width zr; level 0..2
  function geometry(R, hw, rb, zr, level) {
    const key = [R, hw, rb, zr, level].map(x => x.toFixed(4)).join();
    if (geoCache.has(key)) return geoCache.get(key);
    const L = LEVEL[level], sec = section(R, hw, rb, zr, L.up, L.lo), rows = sec.length, n = L.n;
    const nv = 2 * rows * n, pos = new Float32Array(nv * 3), nor = new Float32Array(nv * 3), uv = new Float32Array(nv * 2), idx = [];
    let v = 0;
    for (const s of [1, -1]) {
      const base = v;
      for (let r = 0; r < rows; r++) {
        const [rho, z, nr, nz] = sec[r];
        for (let j = 0; j < n; j++, v++) {
          const a = (j / n) * TAU, c = Math.cos(a), sn = Math.sin(a), x = rho * c, y = rho * sn;
          pos.set([x, y, s * z], v * 3);
          nor.set([nr * c, nr * sn, s * nz], v * 3);
          uv.set([0.5 + s * x * TYK, 0.5 + y * TYK], v * 2);
        }
      }
      for (let r = 0; r < rows - 1; r++) for (let j = 0; j < n; j++) {
        const a = base + r * n + j, b = base + r * n + (j + 1) % n, c = a + n, d = b + n;
        // (front faces outward on both halves: three turns a double-sided material's normals round
        // on back faces, so a mesh wound inside out is lit and self-shadowed from the inside)
        if (s > 0) idx.push(a, b, c, b, d, c); else idx.push(a, c, b, b, c, d);
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
    g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    g.setIndex(idx);
    g.computeBoundingSphere();
    geoCache.set(key, g);
    return g;
  }

  // ---- the sidewall markings ----
  let art = null;
  function texture() {
    if (art) return art;
    const N = 1024, S = N / (2 * ART_R), cv = document.createElement('canvas');
    cv.width = cv.height = N;
    const x = cv.getContext('2d'), C = N / 2;
    x.fillStyle = '#000'; x.fillRect(0, 0, N, N);
    const P = (r, a) => [C + r * Math.cos(a) * S, C - r * Math.sin(a) * S];
    const deg = d => (d * Math.PI) / 180;
    const RED = 'rgb(255,0,0)', BLUE = 'rgb(0,0,255)';
    x.globalCompositeOperation = 'lighter';
    // a ring segment from angle a0 to a1 (degrees, counter-clockwise, 0 to the right)
    const band = (r0, r1, a0, a1, col) => {
      x.fillStyle = col; x.beginPath();
      x.arc(C, C, r1 * S, -deg(a0), -deg(a1), true);
      x.arc(C, C, r0 * S, -deg(a1), -deg(a0), false);
      x.closePath(); x.fill();
    };
    // text along the circle, letter tops outward, reading clockwise, centred on angle ac (degrees)
    const arcText = (str, r, cap, ac, col, font, track = 0) => {
      const px = cap * S / 0.72;
      x.font = font.replace('#', px.toFixed(1) + 'px'); x.fillStyle = col; x.textAlign = 'left'; x.textBaseline = 'alphabetic';
      const ws = [...str].map(ch => x.measureText(ch).width + track * px), total = ws.reduce((s, w) => s + w, 0);
      let a = deg(ac) + total / 2 / (r * S);
      [...str].forEach((ch, i) => {
        const am = a - ws[i] / 2 / (r * S), [px0, py0] = P(r, am);
        x.save(); x.translate(px0, py0); x.rotate(Math.PI / 2 - am);
        x.fillText(ch, -x.measureText(ch).width / 2, 0);
        x.restore();
        a -= ws[i] / (r * S);
      });
    };
    const BOLD = 'italic 900 # "Arial Black", "Arial", sans-serif', PLAIN = '700 # "Arial", sans-serif';
    // the thin line round the rim, all the way
    band(0.2508, 0.2558, 0, 359.99, RED);
    // the thick arc down the leading side
    band(0.2605, 0.2735, 118, 212, RED);
    // brand across the top, the tyre's name across the bottom (letter tops outward); the game's own tyre brand
    // (VELOCE), not the real supplier's marks
    arcText('VELOCE', 0.2870, 0.026, 72, RED, BOLD, 0.02);
    arcText('V ZERO', 0.2830, 0.030, 292, RED, BOLD, 0.08);
    arcText('TM', 0.2985, 0.006, 254, RED, PLAIN);
    // the forest mark: a small tree and its letters
    { const [tx, ty] = P(0.2905, deg(226)); x.fillStyle = RED; x.beginPath(); x.arc(tx, ty, 0.005 * S, 0, TAU); x.fill(); }
    arcText('ECO', 0.2785, 0.005, 226, RED, PLAIN);
    // moulded lettering, small, in rubber
    arcText('MADE IN ITALY   280/705 R18   TUBELESS', 0.2985, 0.0042, 160, BLUE, PLAIN, 0.05);
    arcText('VELOCE  F1  2026   DOT 2026', 0.2985, 0.0048, 345, BLUE, PLAIN, 0.08);
    arcText('V ZERO   SLICK', 0.2655, 0.0042, 20, BLUE, PLAIN, 0.06);
    // the shoulder band, the glossy strip just under the crease (where the tread's rubber ends): short
    // radial ticks all round between two fine mould rings, as on the 2026 tyre
    x.strokeStyle = BLUE; x.lineWidth = 0.0012 * S;
    for (const r of [0.3035, 0.3185]) { x.beginPath(); x.arc(C, C, r * S, 0, TAU); x.stroke(); }
    x.lineWidth = 0.0016 * S;
    for (let k = 0; k < 120; k++) {
      const a = (k / 120) * TAU, [x0, y0] = P(0.3065, a), [x1, y1] = P(0.3160, a);
      x.beginPath(); x.moveTo(x0, y0); x.lineTo(x1, y1); x.stroke();
    }
    // the barcode label: white paper, black bars (drawn over the masks)
    x.globalCompositeOperation = 'source-over';
    {
      const a = deg(238), [lx, ly] = P(0.2820, a);
      x.save(); x.translate(lx, ly); x.rotate(Math.PI / 2 - a);
      const w = 0.012 * S, h = 0.03 * S;
      x.fillStyle = 'rgb(0,255,0)'; x.fillRect(-w / 2, -h / 2, w, h);
      x.fillStyle = '#000';
      let yy = -h / 2 + 0.0015 * S;
      for (let k = 0; yy < h / 2 - 0.0015 * S; k++) { const t = (0.0003 + ((k * 7919) % 5) * 0.00022) * S; x.fillRect(-w / 2 + 0.0012 * S, yy, w - 0.0024 * S, t); yy += t + 0.00045 * S; }
      x.restore();
    }
    art = new THREE.CanvasTexture(cv);
    art.colorSpace = THREE.NoColorSpace; // masks, read as numbers
    art.anisotropy = 8;
    art.userData = { tyMask: true };
    return art;
  }

  // ---- the material ----
  // Every number the tyre's shader uses, by group, with its range for the tuning panel (js/r3-tyretune.js,
  // F7 on a local build). Colours are sRGB hex; the shader gets them in linear. A value changes live:
  // each is one shared uniform, so every car's tyres take it at once.
  const SCHEMA = [
    // Rubber as measured (2026-12-21): carbon-black rubber keeps 3 to 5 per cent of the light that enters it,
    // reflects 4 per cent head on (F0 0.04, all of it at a glancing angle, never more) and is rough (0.55
    // moulded, about 0.8 once scuffed: photographs of F1 slicks show a matte tread, softly lighter on top,
    // and the gloss on the sidewall, which is blacker and never touches the road). The sun's highlight and the sky's reflection are the same reflection,
    // so both are x1: with the sun's at x1.5 and the sky's at x0.4 the tyre changed with the weather.
    ['Surface', 'rough', 'Roughness, new tread', 0.2, 1, 0.01, 0.4],
    ['Surface', 'roughDust', 'Sidewall dust: rougher by', 0, 0.4, 0.01, 0.12],
    ['Surface', 'spec', 'Specular strength, tread (F0 x)', 0, 2, 0.01, 1],
    // (a smooth surface mirrors everything at a glancing look; torn, dusty rubber hides itself in its own grain there. At 1
    // the lamps ahead laid a milky sheet over the top of the tyres at night)
    ['Surface', 'graze', 'Worn tread: reflection at a glancing look (1 as when new)', 0, 1, 0.01, 0.35],
    // the sidewall, the glossy moulded rubber past the crease, set on its own (an older saved
    // roughSide, an offset from the tread's roughness, is read into sideRough by set())
    ['Sidewall', 'sideRough', 'Roughness', 0.04, 1, 0.005, 0.5],
    ['Sidewall', 'specSide', 'Specular strength (F0 x)', 0, 3, 0.01, 1],
    ['Sidewall', 'envSide', 'Reflection brightness (sky and surroundings)', 0, 3, 0.01, 1],
    ['Surface', 'envSpec', 'Sky reflection (tread)', 0, 3, 0.01, 1],
    // The light on the rubber (2026-12-21, owner: the tyres looked chalk-white on one circuit and black on the next).
    // It is the light every other surface gets, nothing added for the tyres alone: the sky and the sun as
    // they fall, and the light the road throws back up at the sidewalls and the tread's lower half, worked
    // out from what the road itself receives there (sun where the road is in sun, the sky, the
    // floodlights' fill), so a tyre is as bright against the road in every weather and hour.
    // (Replaced: a sky-only boost (sky light x1.5, then the car's shade light x2.5) and a grazing sheen
    // proportional to the sky alone. Both scaled the sky and not the sun, so a circuit whose sky photo
    // held most of the light (Kestrel, any overcast) lit the rubber up to chalk while a sunny one left it black.)
    ['Surface', 'skyK', 'Sky light on the rubber (x what any surface gets)', 0, 3, 0.01, 1],
    ['Surface', 'bounce', 'Light bounced up off the road (x physical)', 0, 3, 0.01, 1],
    // (1: what the road and the car beside it get. It stood at 5 to beat the old tone curve, whose toe made shaded rubber
    // black; in sun that hardly showed, but under cloud all the light is shade light, and the tyre turned to pale grey
    // plastic. The curve keeps shade in proportion now (js/r3-post.js acesT), so rubber needs no light of its own.
    // The key is a new one: 'fill' in older saved files was an amount added to the light, and must not be read as this)
    ['Surface', 'shadeK', 'Light in shade (x what any surface gets)', 0.2, 10, 0.05, 1],
    ['Surface', 'fillSat', 'Shade: sky colour kept (0 neutral grey)', 0, 1, 0.01, 1],
    ['Surface', 'gndAlb', 'Road reflectance for that bounce', 0, 0.4, 0.005, 0.12],
    // the satin of warm rubber at a glancing angle: a share of all the light the spot receives (sun,
    // sky, bounce alike), strongest toward the silhouette
    ['Surface', 'sheenK', 'Grazing sheen (share of the light it gets)', 0, 1, 0.01, 0],
    ['Surface', 'sheenPow', 'Grazing sheen tightness', 0.5, 12, 0.1, 3],
    // on a wet track (the road's own wetness, uWet): the water fills the scuffed skin and darkens it, and smooths it to
    // a satin, not a mirror: a spinning tyre throws the standing film off. The rubber is soaked by a thin film, long
    // before the road floods (a full rain race stands at 0.69 of uWet), so it is all wet from wetFull on, and
    // exactly the dry tyre at 0 (owner's pick of the rain look, 2026-12-21: 'i prefer b in rain')
    ['Wet', 'wetDark', 'Darker when wet (share)', 0, 0.9, 0.01, 0.55],
    ['Wet', 'wetRough', 'Roughness when wet', 0.04, 1, 0.01, 0.5],
    ['Wet', 'wetFull', 'Soaked from this road wetness on', 0.05, 1, 0.01, 0.6],
    // (judge rounds 0 to 2 on 2026-12-21 moved the rubber's colour and shade values back and forth, chalk in one
    // condition and black in the next; the cause was the sky-only terms above, not the values)
    // the tyre in shade (under a building, the car's own shadow): its own copies of the car's shade values
    ['Shade', 'ao', 'Ground occlusion on the tyre', 0, 1.5, 0.01, 0.2],
    ['Shade', 'foot', 'Dark toward the contact with the road (x real)', 0, 1, 0.01, 1],
    ['Shade', 'self', 'Tyre self-shade (the car covering its sky)', 0, 1, 0.01, 0.35],
    // (the tread's matte rubber reaches the crease and no further: past it is the glossy moulded sidewall)
    ['Surface', 'creaseSoft', 'Tread/sidewall boundary at the crease: softness (m)', 0.0002, 0.01, 0.0001, 0.0002],
    // (reflectances of 0.024 for the tread, carbon black rubber, and 0.045 for the scuffed, dusty sidewall, linear)
    ['Rubber colour', 'treadNew', 'Tread, new', 'c', 0, 0, '#2b2b2b'],
    ['Rubber colour', 'treadWorn', 'Tread, worn', 'c', 0, 0, '#2b2b2b'],
    ['Rubber colour', 'side', 'Sidewall', 'c', 0, 0, '#3c3c3c'],
    ['Rubber colour', 'dust', 'Sidewall dust (added)', 'c', 0, 0, '#171717'],
    ['Rubber colour', 'dustNew', 'Dust on a new tyre (share)', 0, 1, 0.01, 0],
    // Tread wear, from the physics (js/car.js w.wz: how hard the inner shoulder, the middle and the
    // outer shoulder have worked; camber loads the inner one). It shows as a change of surface, not
    // of colour: the moulded skin goes, the rubber turns rough and dull with a fine torn texture
    ['Wear: amount', 'scrubK', 'Wear shows after (higher: sooner)', 1, 30, 0.5, 30],
    ['Wear: amount', 'scrub', 'Overall strength', 0, 2, 0.01, 2],
    // where across the tread the wear shows: -1 the inner shoulder (toward the car), 0 the middle,
    // 1 the outer shoulder; full wear between the two edges, fading out past them over the softness
    ['Wear: amount', 'wearInner', 'Worn area: inner edge (-1 inner shoulder, 0 middle, 1 outer)', -1, 1, 0.01, -1],
    ['Wear: amount', 'wearOuter', 'Worn area: outer edge (-1 inner shoulder, 0 middle, 1 outer)', -1, 1, 0.01, -0.05],
    ['Wear: amount', 'wearSoft', 'Worn area: border smoothness', 0.01, 1.5, 0.01, 0.5],
    ['Wear: amount', 'wearSpread', 'Spread across the tread (0 follows the physics, 1 even)', 0, 1, 0.01, 0],
    ['Wear: amount', 'wearPatch', 'Patchiness (0 smooth)', 0, 1, 0.01, 0],
    ['Wear: amount', 'kWearPatch', 'Patches (per turn)', 2, 200, 1, 2],
    ['Wear: surface', 'wearRough', 'Rougher by', 0, 0.6, 0.01, 0.16],
    ['Wear: surface', 'wearRoughVar', 'Blotches 1: roughness variation', 0, 0.4, 0.01, 0],
    ['Wear: surface', 'kWearRough', 'Blotches 1: size (per turn)', 10, 1500, 5, 1020],
    ['Wear: surface', 'wearRoughFrom', 'Blotches 1: show from wear level', 0, 1, 0.01, 0],
    ['Wear: surface', 'wearRoughVar2', 'Blotches 2: roughness variation', 0, 0.4, 0.01, 0.4],
    ['Wear: surface', 'kWearRough2', 'Blotches 2: size (per turn)', 10, 1500, 5, 580],
    ['Wear: surface', 'wearRoughFrom2', 'Blotches 2: show from wear level', 0, 1, 0.01, 0.86],
    ['Wear: surface', 'wearRoughFade', 'Blotches: fade-in width (wear level)', 0.01, 0.5, 0.01, 0.5],
    ['Wear: surface', 'wearSpec', 'Loses shine (highlight cut, share)', 0, 1, 0.01, 0],
    ['Wear: surface', 'wearEnv', 'Loses sky reflection (share)', 0, 1, 0.01, 0],
    ['Wear: surface', 'wearTint', 'Colour change (share toward worn colour)', 0, 1, 0.01, 0],
    ['Wear: surface', 'scrubCol', 'Worn rubber colour', 'c', 0, 0, '#696969'],
    ['Wear: surface', 'wearBump', 'Torn texture: relief', 0, 4, 0.01, 1],
    ['Wear: surface', 'kWearTex', 'Torn texture (per turn)', 100, 4000, 10, 900],
    ['Wear: surface', 'wearTexStretch', 'Torn texture: stretched round the tyre (0 even, 1 streaks)', 0, 1, 0.01, 0.4],
    ['Wear: surface', 'wearTexRough', 'Torn texture too fine to see: rougher by', 0, 0.4, 0.01, 0.1],
    ['Wear: graining', 'grainDepth', 'Ridges: colour contrast', 0, 1.5, 0.01, 0.4],
    ['Wear: graining', 'grainBump', 'Ridges: relief', 0, 4, 0.01, 1.5],
    ['Wear: graining', 'grainRough', 'Rougher by', 0, 0.5, 0.01, 0.15],
    ['Wear: graining', 'grainWhere', 'Spread (0 hottest part only, 1 whole worn area)', 0, 1, 0.01, 0.4],
    ['Wear: blisters', 'blisterDark', 'Pits: darkness', 0, 1, 0.01, 0.5],
    ['Wear: blisters', 'blisterBump', 'Pits: depth', 0, 4, 0.01, 2],
    ['Wear: blisters', 'blisterRough', 'Rougher by', 0, 0.5, 0.01, 0.12],
    ['Wear: blisters', 'blisterFollow', 'Where (0 its own band below, 1 where the tread works hardest)', 0, 1, 0.01, 0],
    ['Wear: blisters', 'blisterInner', 'Own band: inner edge (-1 inner shoulder, 0 middle, 1 outer)', -1, 1, 0.01, -0.72],
    ['Wear: blisters', 'blisterOuter', 'Own band: outer edge', -1, 1, 0.01, 0],
    ['Wear: blisters', 'blisterSoft', 'Own band: soft edge', 0.01, 1, 0.01, 0.35],
    ['Wear: graining', 'grainInner', 'Kept between: inner edge (-1 inner shoulder, 0 middle, 1 outer)', -1, 1, 0.01, -1],
    ['Wear: graining', 'grainOuter', 'Kept between: outer edge', -1, 1, 0.01, 1],
    ['Wear: graining', 'grainSoft', 'Soft edge', 0.01, 1, 0.01, 0.2],
    ['Flat spots', 'flatDark', 'Darkness', 0, 1, 0.01, 0.3],
    ['Flat spots', 'flatRough', 'Duller (rougher by)', -0.3, 0.5, 0.01, 0.25],
    ['Flat spots', 'flatSize', 'Size (x)', 0.3, 2.5, 0.01, 1],
    ['Flat spots', 'flatBump', 'Hard front edge: relief', 0, 3, 0.01, 1],
    ['Marbles', 'marbFollow', 'Where (0 its own band below, 1 where the tread works hardest)', 0, 1, 0.01, 0],
    ['Marbles', 'marbInner', 'Own band: inner edge (-1 inner shoulder, 0 middle, 1 outer)', -1, 1, 0.01, -0.95],
    ['Marbles', 'marbOuter', 'Own band: outer edge', -1, 1, 0.01, 0.15],
    ['Marbles', 'marbSoft', 'Own band: ragged edge', 0.01, 1, 0.01, 0.35],
    ['Marbles', 'marbCover', 'Covered at full pick-up (share)', 0, 1, 0.01, 1],
    ['Marbles', 'marbSize', 'Slab size (x, in whole repeats round the tyre: 2, 1, 0.67, 0.5)', 0.4, 2, 0.01, 1],
    ['Marbles', 'marbBump', 'Relief', 0, 3, 0.01, 1],
    ['Marbles', 'marbDark', 'Cracks: darkness', 0, 1, 0.01, 0.75],
    ['Marbles', 'marbRough', 'Slab tops: gloss (smoother by)', -0.2, 0.5, 0.01, 0],
    ['Marbles', 'marbChips', 'Stone chips stuck in (share)', 0, 1, 0.01, 0.5],
    ['Dirt', 'dirtCover', 'Coverage (x)', 0, 2, 0.01, 1],
    ['Dirt', 'dirtBump', 'Relief', 0, 3, 0.01, 1],
    ['Dirt', 'dustCol', 'Gravel dust', 'c', 0, 0, '#48443f'],
    ['Dirt', 'turfCol', 'Soil and grass, dry', 'c', 0, 0, '#25281a'],
    ['Dirt', 'mudCol', 'Mud, wet', 'c', 0, 0, '#231e18'],
    // over the whole stint (the tyre's wear, all across the tread)
    ['Wear: whole stint', 'band', 'Scuffed bands', 0, 1.5, 0.01, 0],
    ['Wear: whole stint', 'grain', 'Grain lines', 0, 1, 0.01, 0],
    ['Wear: whole stint', 'pick', 'Picked-up rubber', 0, 1, 0.01, 0],
    ['Wear: whole stint', 'pickFrom', 'Picked-up rubber: coverage (lower more)', 0.4, 0.95, 0.01, 0.4],
    ['Wear: whole stint', 'wRoughOfs', 'Roughness offset', -0.4, 0.4, 0.01, 0],
    ['Wear: whole stint', 'wRoughBand', 'Roughness by band', 0, 0.6, 0.01, 0.19],
    ['Wear: whole stint', 'wRoughPick', 'Roughness by pick-up', 0, 1, 0.01, 0],
    ['Pattern sizes', 'kDust', 'Dust speckle (per turn)', 40, 2000, 1, 383],
    ['Pattern sizes', 'kBand', 'Scuff bands (per turn)', 1, 80, 0.5, 30],
    ['Pattern sizes', 'kGrain', 'Grain lines (per turn)', 200, 4000, 10, 820],
    ['Pattern sizes', 'kPick', 'Pick-up spots (per turn)', 50, 4000, 5, 1500],
    ['Markings', 'paint', 'Compound paint brightness', 0, 1.5, 0.01, 1],
    ['Markings', 'paintRough', 'Paint roughness', 0, 1, 0.01, 0.42],
    ['Markings', 'paintDust', 'Paint dulled by wear', 0, 1, 0.01, 1],
    ['Markings', 'label', 'Barcode label brightness', 0, 1, 0.01, 0.7],
    ['Markings', 'emboss', 'Moulded lettering: lighter by', 0, 2, 0.01, 0.4],
    ['Markings', 'embossRough', 'Moulded lettering: smoother by', -0.3, 0.3, 0.01, 0.05],
    ['Markings', 'artLo', 'Markings fade on the shoulder: from', 0, 1, 0.01, 0.25],
    ['Markings', 'artHi', 'Markings fade on the shoulder: to', 0, 1, 0.01, 0.6],
    ['Pinholes', 'holeShare', 'Share of cells with a hole', 0, 1, 0.01, 0.3],
    ['Pinholes', 'holeSize', 'Hole radius (m)', 0, 0.004, 0.0001, 0.0015],
    ['Pinholes', 'holeDark', 'Hole darkness', 0, 1, 0.01, 0.55],
    // the mould's seam round the middle of a new tread: a fine ridge, worn off in the first laps
    // (fading out between two levels of the tyre's wear, 0 new to 1 spent)
    // fine moulded rings round the tyre either side of the crease, where the tread meets the sidewall:
    // by default one 19 mm (three quarters of an inch) up on the tread and one 19 mm down the sidewall (distances
    // along the section from the crease, below 0 up on the tread, above 0 down the sidewall)
    ['Crease rings', 'ringN', 'Number of rings (0 off)', 0, 6, 1, 2],
    ['Crease rings', 'ringFirst', 'First ring from the crease (mm)', -40, 40, 0.1, -19],
    ['Crease rings', 'ringGap', 'Spacing (mm)', 0.5, 80, 0.1, 38],
    ['Crease rings', 'ringWidth', 'Width (mm)', 0.1, 6, 0.05, 2.2],
    ['Crease rings', 'ringDepth', 'Groove depth (mm)', 0, 1.5, 0.01, 0.3],
    ['Crease rings', 'ringCol', 'Ring colour', 'c', 0, 0, '#000000'],
    ['Crease rings', 'ringShade', 'Ring colour strength', 0, 1, 0.01, 0.45],
    ['Crease rings', 'ringRough', 'Roughness change (below 0 shinier, above 0 duller)', -0.6, 0.6, 0.01, 0.15],
    ['Seam', 'seamOn', 'Centre seam strength (0 off)', 0, 1, 0.01, 1],
    ['Seam', 'seamWidth', 'Width (mm)', 0.2, 8, 0.1, 3],
    ['Seam', 'seamBump', 'Ridge height (mm)', 0, 2, 0.01, 0.45],
    ['Seam', 'seamTone', 'Shade (below 0 darker, above lighter)', -1, 1, 0.01, 0.23],
    ['Seam', 'seamRough', 'Roughness change (below 0 shinier)', -0.5, 0.5, 0.01, -0.08],
    ['Seam', 'seamFadeFrom', 'Starts fading at wear', 0, 0.5, 0.001, 0.001],
    ['Seam', 'seamFadeTo', 'Gone at wear (about 0.012 a lap)', 0, 0.5, 0.001, 0.003],
  ].map(([group, key, label, a, b, c, def]) => (a === 'c' ? { group, key, label, type: 'c', def } : { group, key, label, type: 'f', min: a, max: b, step: c, def }));
  const DEFAULTS = Object.fromEntries(SCHEMA.map(d => [d.key, d.def]));
  const U = Object.fromEntries(SCHEMA.map(d => ['uT_' + d.key, { value: d.type === 'c' ? new THREE.Color(d.def) : d.def }]));
  const values = Object.assign({}, DEFAULTS);
  const SHADE = { value: new THREE.Vector2(1, 1) }; // (in place of the body's uCarAmb, see patch)
  // set some or all values (unknown keys ignored); the tyres change at once
  function set(o) {
    if (o && o.roughSide != null && o.sideRough == null) o = Object.assign({}, o, { sideRough: Math.max(0.04, (o.rough != null ? +o.rough : values.rough) + +o.roughSide) });
    for (const d of SCHEMA) {
      if (!o || o[d.key] == null) continue;
      values[d.key] = d.type === 'c' ? String(o[d.key]) : +o[d.key];
      if (d.type === 'c') U['uT_' + d.key].value.set(values[d.key]); else U['uT_' + d.key].value = values[d.key];
    }
  }
  // (the exposure the tunnel adds, undone for the fill: in there the lamps' light is opened up about
  // fourfold past the open air's, and the fill rode up with it; render3d sets it each frame)
  // uT_dbg: test tools only, 1 paints the sidewall red and the tread green, unlit, for a pixel mask; uT_wet: the road's wetness, shared
  U.uT_dbg = { value: 0 }; U.uT_wet = F1.R3S && F1.R3S.U.uWet ? F1.R3S.U.uWet : { value: 0 };
  const DECL = SCHEMA.map(d => `uniform ${d.type === 'c' ? 'vec3' : 'float'} uT_${d.key};`).join(' ') + ' uniform float uT_dbg; uniform float uT_wet; uniform vec2 uCarSky;';

  const COMP = { S: 0xff2d2d, M: 0xffd400, H: 0xf2f2f2 };
  const compColor = id => new THREE.Color(COMP[id] || COMP.M);
  const TY_NEW = { value: new THREE.Vector4() }, TY_COMP = { value: compColor('M') };
  // Across the tread, per wheel (FL FR RL RR in x y z w): how far the inner shoulder, the middle and
  // the outer shoulder are scrubbed (0 new to 1), graining and blisters, a flat spot (how deep and where round
  // the wheel), the dirt on it (how much, the share that is turf, how wet), the rubber crumbs picked up off the track, and the sign that turns the
  // wheel's axle (its z) toward the outside of the car. One set per car (js/r3-car.js), filled each
  // frame from the physics by setTread (js/render3d.js).
  const TREAD_KEYS = ['uTySw', 'uTyZi', 'uTyZm', 'uTyZo', 'uTyGr', 'uTyBl', 'uTyOut', 'uTyFl', 'uTyFa', 'uTyDi', 'uTyDt', 'uTyDw', 'uTyMa'];
  function treadUniforms(out) {
    const u = Object.fromEntries(TREAD_KEYS.map(k => [k, { value: new THREE.Vector4() }]));
    u.uTyOut.value.fromArray(out || [1, 1, 1, 1]);
    return { u };
  }
  const TREAD_NONE = treadUniforms();
  // the physics' wheels (js/car.js: w.wz, w.grain, w.blister) into a car's tread uniforms; pv: the
  // F7 panel's preview (js/r3-tyretune.js): wear (drawn as a negative-camber tyre would wear it),
  // graining and blisters, each null for the physics' own
  function setTread(T, PW, pv) {
    const v = values, k = v.scrubK, sc = z => 1 - Math.exp(-k * z), U2 = T.u, pin = pv && pv.wear;
    const gp = pv && pv.grain, bp = pv && pv.blister, fp = pv && pv.flat, du = pv && pv.dust, tu = pv && pv.turf, dirty = du != null || tu != null;
    for (let i = 0; i < 4; i++) {
      const w = PW[i] || {}, z = pin != null ? [pin * 1.4, pin * 0.8, pin * 0.45] : w.wz || [0, 0, 0];
      U2.uTySw.value.setComponent(i, Math.min(6, Math.abs(w.omega || 0) / 120)); // (how far it turns while a camera's shutter is open, 1/120 s)
      U2.uTyZi.value.setComponent(i, sc(z[0])); U2.uTyZm.value.setComponent(i, sc(z[1])); U2.uTyZo.value.setComponent(i, sc(z[2]));
      U2.uTyGr.value.setComponent(i, gp != null ? gp : pin != null ? 0 : Math.min(1, (w.grain || 0) * 1.5));
      U2.uTyBl.value.setComponent(i, bp != null ? bp : pin != null ? 0 : Math.min(1, (w.blister || 0) * 1.5));
      // (the physics' angle when the locked patch was down is the wheel's drawn turn: that patch stood a quarter turn under its x axis)
      U2.uTyFl.value.setComponent(i, fp != null ? fp : w.flatSev || 0); U2.uTyFa.value.setComponent(i, fp != null ? 0.6 : (w.flatAng || 0) - Math.PI / 2);
      const di = dirty ? Math.min(1, (du || 0) + (tu || 0)) : w.dirt || 0;
      U2.uTyDi.value.setComponent(i, di); U2.uTyDt.value.setComponent(i, dirty ? (tu || 0) / Math.max(1e-6, (du || 0) + (tu || 0)) : w.dirtT || 0); U2.uTyDw.value.setComponent(i, dirty ? Math.min(1, U.uT_wet.value / 0.4) : w.dirtM || 0);
      U2.uTyMa.value.setComponent(i, pv && pv.marb != null ? pv.marb : w.marb || 0);
    }
  }
  // Damage to the tread, as a level a spot's damage has to pass before it shows: a quarter of the way round the
  // tyre by 0.28 m across, about 1 mm a texel, made once. r: blisters, half the level (a crater's middle opens
  // first and its torn edge moves out with the damage; past 1 it never opens, so the edge of a full grown one
  // still stands). g: the rubble on a blister's floor. b: graining, the height of the rolls of torn rubber lying
  // across the tread. a: the level each roll appears at.
  let dmgT = null; const DMG = { value: null };
  function damageTex() {
    if (dmgT) return dmgT;
    const W = 512, H = 256, MM = 1.09, n = W * H, lv = new Float32Array(n).fill(2), px = new Uint8Array(n * 4);
    let sd = 20261222; const r = () => { sd = (sd + 0x6D2B79F5) | 0; let t = Math.imul(sd ^ (sd >>> 15), 1 | sd); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
    // (value noise that repeats with the texture)
    const grid = (gx, gy) => { const v = Float32Array.from({ length: gx * gy }, r); return (x, y) => { const fx = x / W * gx, fy = y / H * gy, i = Math.floor(fx), j = Math.floor(fy), s = (fx - i) ** 2 * (3 - 2 * (fx - i)), t = (fy - j) ** 2 * (3 - 2 * (fy - j)), a = (p, q) => v[((q % gy + gy) % gy) * gx + (p % gx + gx) % gx]; return (a(i, j) * (1 - s) + a(i + 1, j) * s) * (1 - t) + (a(i, j + 1) * (1 - s) + a(i + 1, j + 1) * s) * t; }; };
    const n1 = grid(170, 85), n2 = grid(64, 32), n3 = grid(12, 6), ns = new Float32Array(n);
    for (let y = 0, k = 0; y < H; y++) for (let x = 0; x < W; x++, k++) { ns[k] = n1(x, y) * 0.55 + n2(x, y) * 0.45; px[k * 4 + 1] = 255 * Math.min(1, Math.max(0, 0.5 + (n1(x, y) * 0.5 + n2(x, y) * 0.3 + r() * 0.2 - 0.5) * 1.6)); px[k * 4 + 3] = 255; }
    for (let c = 0; c < 105; c++) {
      const q = r(), R = (6 + 15 * q * q) / MM, b = 0.04 + 0.74 * r(), cx = r() * W, cy = r() * H, p1 = r() * 6.28, p2 = r() * 6.28, p3 = r() * 6.28, st = 0.8 + 0.45 * r(), m = Math.ceil(R * 1.9);
      for (let j = -m; j <= m; j++) for (let i = -m; i <= m; i++) {
        const x = (Math.floor(cx) + i + W * 2) % W, y = (Math.floor(cy) + j + H * 2) % H, k = y * W + x, a = Math.atan2(j, i);
        const d = Math.hypot(i / st, j * st) / R * (1 + 0.09 * Math.sin(a * 2 + p1) + 0.06 * Math.sin(a * 3 + p2) + 0.04 * Math.sin(a * 7 + p3)) + (ns[k] - 0.5) * 0.3;
        const t = d < 1 ? b + (1 - b) * Math.max(0, (d - 0.25) / 0.75) : 1 + (d - 1) * 1.3; if (t < lv[k]) lv[k] = t;
      }
    }
    for (let c = 0; c < 5200; c++) {
      const cx = r() * W, cy = r() * H, L = (3 + 8 * r() * r()) / MM, w = 0.9 + 0.8 * r(), tl = (r() - 0.5) * 0.5, bd = (r() - 0.5) * 0.03, h0 = 0.5 + 0.5 * r(), b = Math.min(0.95, Math.max(0.03, 0.15 + 0.55 * r() + 0.75 * (n3(cx, cy) - 0.5))), m = Math.ceil(w * 2.2);
      for (let j = -Math.ceil(L); j <= L; j++) { const mx = cx + j * tl + j * j * bd, x0 = Math.floor(mx), e = 1 - (j / (L + 1)) ** 2; for (let i = -m; i <= m; i++) {
        const h = h0 * e * Math.exp(-(((x0 + i - mx) / w) ** 2)), k = ((Math.floor(cy) + j + H * 2) % H) * W + (x0 + i + W * 2) % W, v = 255 * h;
        if (v > px[k * 4 + 2]) { px[k * 4 + 2] = v; px[k * 4 + 3] = 255 * b; } } }
    }
    for (let k = 0; k < n; k++) px[k * 4] = Math.min(255, lv[k] * 127.5);
    dmgT = new THREE.DataTexture(px, W, H); dmgT.wrapS = dmgT.wrapT = THREE.RepeatWrapping; dmgT.generateMipmaps = true; dmgT.minFilter = THREE.LinearMipmapLinearFilter; dmgT.magFilter = THREE.LinearFilter; dmgT.anisotropy = 4; dmgT.needsUpdate = true;
    dmgT.name = 'tyre damage'; return dmgT;
  }
  // Marbling: rubber picked up off the track and rolled onto the tread (w.marb): slabs of 1 to 6 cm smeared over one
  // another, rounded on top with torn lips and dark cracks between, shreds and crumbs among them. Baked by
  // tools/marb_bake.py: half the way round the tyre by 0.56 m, about 1 mm a texel. r: height. g: where across
  // the tyre the middle of the slab lies from here (0.5 + mm / 80), so a slab is there whole or not at all. b: half the
  // pick-up at which it is there. a: 0 the few deep gaps, 0.5 rubber, 1 a stone chip. Read only where w.marb is over
  // zero; not loaded at all on Low and below. Bare (b at 1) until it has come.
  const marbT = new THREE.DataTexture(new Uint8Array([0, 128, 255, 128]), 1, 1); marbT.needsUpdate = true;
  const MARB = { value: marbT }; let marbP = null;
  function loadMarb() {
    return marbP || (marbP = (async () => {
      const bm = await createImageBitmap(await F1.Offline.get('assets/tyre_marbling2.webp'), { premultiplyAlpha: 'none', colorSpaceConversion: 'none' }), t = new THREE.Texture(bm);
      t.flipY = false; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.anisotropy = 4; t.needsUpdate = true; t.name = 'tyre marbling';
      MARB.value = t;
    })().catch(e => { console.warn('tyre marbling', e); }));
  }
  // wear: per wheel FL FR RL RR, 0 new to 1 spent (js/render3d.js updateCars); comp: the compound's colour
  function patch(sh, wear, comp) {
    sh.uniforms.uTyWear = wear || TY_NEW;
    sh.uniforms.uTyComp = comp || TY_COMP;
    Object.assign(sh.uniforms, U, TREAD_NONE.u); sh.uniforms.uTyMarb = MARB; sh.uniforms.uTyDmg = DMG; if (!(F1.R3S && F1.R3S.lite && F1.R3S.lite.on)) { DMG.value = damageTex(); loadMarb(); } // (DMG on Low too: js/r3-shaders.js, r3Lut)
    // (the tyres' reflections were matched to F1 25 with the cube at the light's level: the bodywork's lift to the sky
    // in view, js/r3-shaders.js uCarSkyShow, is left off the rubber)
    sh.fragmentShader = sh.fragmentShader.replace('mix(1.0, uCarSkyShow, r3Up)', '1.0');
    // (the car's shade values, for this material alone: its shader reads them by these names)
    sh.uniforms.uCarAOK = U.uT_ao; sh.uniforms.uCarSelfK = U.uT_self;
    // The light in shade. The car body's step for it (uCarAmb, F7 carAmbSat and carFill) comes after every lamp has
    // been added and takes most of the colour out of all of it: the tunnel's orange lamps lit the rubber grey. So
    // here it is passed over, and the sky's own part gets its step (fill, fillSat) before any lamp is added.
    sh.uniforms.uCarAmb = SHADE; sh.uniforms.uCarSky = F1.R3S ? F1.R3S.U.uCarSky : { value: new THREE.Vector2(1, 0) };
    if (F1.R3S && F1.R3S.U.uWet) U.uT_wet = F1.R3S.U.uWet;
    sh.uniforms.uT_wet = U.uT_wet;
    sh.vertexShader = 'attribute vec3 aWc; attribute float aWi; attribute vec2 aTyS; varying vec3 vTyP; varying vec3 vTyN; varying float vTyWi; varying vec2 vTyS; varying float vTyR; varying float vTyGy;\n'
      + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n  vTyP = position - aWc; vTyN = normal; vTyWi = aWi; vTyS = aTyS; vTyR = length(vTyP.xy); vTyGy = (modelMatrix * vec4(aWc, 1.0)).y - aTyS.x;');
    sh.fragmentShader = [
      'varying vec3 vTyP; varying vec3 vTyN; varying float vTyWi; varying vec2 vTyS; varying float vTyR; varying float vTyGy; uniform vec4 uTyWear; uniform vec3 uTyComp;',
      // (the shadow cascades' matrices, for the sun on the road beside the tyre: three declares them for the vertex stage only)
      '#if defined( USE_SHADOWMAP ) && ( NUM_DIR_LIGHT_SHADOWS > 0 )',
      'uniform mat4 directionalShadowMatrix[ NUM_DIR_LIGHT_SHADOWS ];',
      '#endif',
      'uniform vec4 uTySw; uniform vec4 uTyZi; uniform vec4 uTyZm; uniform vec4 uTyZo; uniform vec4 uTyGr; uniform vec4 uTyBl; uniform vec4 uTyOut; uniform vec4 uTyFl; uniform vec4 uTyFa; uniform vec4 uTyDi; uniform vec4 uTyDt; uniform vec4 uTyDw; uniform vec4 uTyMa;',
      '#ifndef R3_LITE\nuniform sampler2D uTyDmg; uniform sampler2D uTyMarb;\n#endif',
      DECL,
      'float tyH(vec3 p) { return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453); }',
      'float tyN(vec3 p) { vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);',
      '  return mix(mix(mix(tyH(i), tyH(i + vec3(1, 0, 0)), f.x), mix(tyH(i + vec3(0, 1, 0)), tyH(i + vec3(1, 1, 0)), f.x), f.y),',
      '             mix(mix(tyH(i + vec3(0, 0, 1)), tyH(i + vec3(1, 0, 1)), f.x), mix(tyH(i + vec3(0, 1, 1)), tyH(i + vec3(1, 1, 1)), f.x), f.y), f.z); }',
      // noise k times round the tyre (a circle in noise space, so it closes with no seam), w along a third axis
      'float tyC(vec2 cs, float k, float w) { return tyN(vec3(cs * (k * 0.159155), w)); }',
      // The worn tread's roughness blotches: an integer hash (exact at any coordinate: the sine hash above
      // loses its precision once the coordinates run into the tens, and at a fine blotch size repeated in
      // stripes) and three octaves at irrational ratios, each turned on its own axes, so no lattice lines up
      // and nothing repeats; rescaled to the one-octave contrast the tuning was set on
      'uvec3 tyPcg(uvec3 v) { v = v * 1664525u + 1013904223u; v.x += v.y * v.z; v.y += v.z * v.x; v.z += v.x * v.y; v ^= v >> 16u; v.x += v.y * v.z; v.y += v.z * v.x; v.z += v.x * v.y; return v; }',
      'float tyH2(vec3 i) { uvec3 u = uvec3(ivec3(i) + 1048576); return float(tyPcg(u).x >> 8u) * (1.0 / 16777216.0); }',
      'float tyN2(vec3 p) { vec3 i = floor(p), f = fract(p); f = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);',
      '  return mix(mix(mix(tyH2(i), tyH2(i + vec3(1, 0, 0)), f.x), mix(tyH2(i + vec3(0, 1, 0)), tyH2(i + vec3(1, 1, 0)), f.x), f.y),',
      '             mix(mix(tyH2(i + vec3(0, 0, 1)), tyH2(i + vec3(1, 0, 1)), f.x), mix(tyH2(i + vec3(0, 1, 1)), tyH2(i + vec3(1, 1, 1)), f.x), f.y), f.z); }',
      'float tyR(vec2 cs, float k, float w) {',
      '  const mat3 RA = mat3(0.80, 0.36, -0.48, -0.60, 0.48, -0.64, 0.0, 0.80, 0.60), RB = mat3(0.36, -0.48, 0.80, 0.48, -0.64, -0.60, 0.80, 0.60, 0.0);',
      '  vec3 p = vec3(cs * (k * 0.159155), w);',
      '  float n = tyN2(p) * 0.57 + tyN2(RA * p * 1.618 + vec3(17.3, 5.1, 9.7)) * 0.29 + tyN2(RB * p * 2.718 + vec3(3.9, 31.7, 13.1)) * 0.14;',
      '  return clamp(0.5 + (n - 0.5) * 1.55, 0.0, 1.0); }',
    ].join('\n') + '\n' + sh.fragmentShader
      .replace('#include <map_fragment>', [
        '  vec4 tyDbgA = vec4(0.0); float tyRho = length(vTyP.xy); vec3 tyNl = normalize(vTyN);',
        `  float tyZe = ${EDGE.toFixed(4)} * vTyS.y, tySide = smoothstep(tyZe - uT_creaseSoft, tyZe + uT_creaseSoft, abs(vTyP.z)), tyTread = 1.0 - tySide;`,
        '  vec2 tyCs = vTyP.xy / max(tyRho, 1e-4); float tyZn = vTyP.z / max(vTyS.y, 0.05);',
        // the markings, laid flat over the side (u turned over on the inner side)
        `  float tySg = vTyP.z < 0.0 ? -1.0 : 1.0; const float TYK = ${TYK.toFixed(5)};`,
        '  vec2 tyUv = vec2(0.5 + tySg * vTyP.x * TYK, 0.5 + vTyP.y * TYK), tyDx = dFdx(vTyP.xy) * TYK, tyDy = dFdy(vTyP.xy) * TYK;',
        '  vec4 tyA = textureGrad(map, tyUv, vec2(tySg * tyDx.x, tyDx.y), vec2(tySg * tyDy.x, tyDy.y)) * smoothstep(uT_artLo, max(uT_artHi, uT_artLo + 0.001), abs(tyNl.z));',
        // A turning tyre smears round itself: what repeats k times round it is gone once the shutter sees it pass by
        // (tyB), leaving its mean. So at speed most of the noise below is not
        // even worked out. (Frozen specks and pinholes on a wheel at 300 km/h read as a printed texture)
        '  vec4 tySel = vec4(equal(vec4(floor(vTyWi + 0.5)), vec4(0.0, 1.0, 2.0, 3.0)));',
        '  float tySp = dot(uTySw, tySel); bool tySlow = tySp < 0.5;',
        '#define tyB(k) (1.0 - smoothstep(0.3, 1.0, tySp * (k) * 0.159155))',
        '  float tyDust = 0.5, tyBand = 0.5, tyGrain = 0.5, tyPick = 0.0;',
        '  if (tySlow) { tyDust = mix(0.5, tyC(tyCs, uT_kDust, tyRho * 140.0) * 0.6 + tyC(tyCs, uT_kDust * 3.46, tyRho * 500.0) * 0.4, tyB(uT_kDust));',
        '    tyBand = mix(0.5, tyC(tyCs, uT_kBand, vTyP.z * 55.0) * 0.6 + tyC(tyCs, uT_kBand * 3.0, vTyP.z * 140.0 + 7.0) * 0.4, tyB(uT_kBand));',
        '    if (uT_grain > 0.0) tyGrain = mix(0.5, tyC(tyCs, uT_kGrain, vTyP.z * 22.0), tyB(uT_kGrain));',
        '    if (uT_pick > 0.0 || uT_wRoughPick > 0.0) tyPick = tyB(uT_kPick) * smoothstep(uT_pickFrom, min(uT_pickFrom + 0.18, 1.0), tyC(tyCs, uT_kPick, vTyP.z * 180.0 + 3.0)); }',
        '  float tyW = clamp(dot(uTyWear, tySel), 0.0, 1.0);',
        // across the tread: -1 the inner edge, +1 the outer; the wear there, a smooth curve through the
        // three zones (no edges between them), eased toward the even mean, broken into soft patches
        '  float tyX = clamp(tyZn * dot(uTyOut, tySel), -1.0, 1.0), tzI = dot(uTyZi, tySel), tzM = dot(uTyZm, tySel), tzO = dot(uTyZo, tySel);',
        '  float tyScr = max(tzM + 0.5 * tyX * (tzO - tzI) + 0.5 * tyX * tyX * (tzO + tzI - 2.0 * tzM), 0.0);',
        '  tyScr = mix(tyScr, (tzI + tzM + tzO) / 3.0, uT_wearSpread);',
        // (the worn area the panel sets: full between its edges, a soft fall past them. tyFd multiplies what the wear
        // does, after its strength and its limit: put on the wear itself, the limit cut the fall's upper half off and
        // left a narrow border with a corner in it, and each blotch layer's threshold drew a line of its own there)
        '  float tyWl = min(uT_wearInner, uT_wearOuter), tyWh = max(uT_wearInner, uT_wearOuter);',
        '  float tyFd = smoothstep(tyWl - uT_wearSoft, tyWl, tyX) * (1.0 - smoothstep(tyWh, tyWh + uT_wearSoft, tyX));',
        '  float tyPz = vTyP.z * uT_kWearPatch * 0.44;',
        '  if (uT_wearPatch > 0.0) { float tyPn = mix(0.5, tyC(tyCs, uT_kWearPatch, tyPz + 13.0) * 0.65 + tyC(tyCs, uT_kWearPatch * 2.3, tyPz * 2.3 + 17.0) * 0.35, tyB(uT_kWearPatch));',
        '  tyScr *= mix(1.0, smoothstep(0.2, 0.8, tyPn) * 2.0, uT_wearPatch); }',
        '  float tyScrA = clamp(tyScr * uT_scrub, 0.0, 1.0) * tyFd;',
        // (a band across the tread between two edges, as the panel sets them)
        '#define tyInX(x, a, b, s) (smoothstep(min(a, b) - s, min(a, b), x) * (1.0 - smoothstep(max(a, b), max(a, b) + s, x)))\n#define tyIn(a, b, s) tyInX(tyX, a, b, s)',
        // (graining and blisters gather where the tread works hardest)
        '  float tyHot = tyScr / max(max(tzI, tzO), max(tzM, 0.05));',
        '  float tyGrA = clamp(dot(uTyGr, tySel), 0.0, 1.0) * smoothstep(0.85 - 0.8 * uT_grainWhere, 1.0, tyHot) * tyFd * tyIn(uT_grainInner, uT_grainOuter, uT_grainSoft), tyBlA = clamp(dot(uTyBl, tySel), 0.0, 1.0) * mix(tyIn(uT_blisterInner, uT_blisterOuter, uT_blisterSoft), smoothstep(0.6, 1.0, tyHot) * tyFd, uT_blisterFollow);',
        // the torn surface of worn rubber (fine, stretched round the tyre as it slid); graining and blisters, from the
        // damage texture (damageTex above): what shows of it is what this spot's damage has passed the level of, so a
        // blister grows from its middle out and more of them open. Each fades to its mean where it is finer than a
        // pixel or turns too fast to be seen; the light version has the means alone
        '  float tyFp = length(fwidth(vTyP)), tyCirc = 6.2831853 * tyRho;',
        '  float tyKt = uT_kWearTex * (1.0 - 0.85 * uT_wearTexStretch);',
        '  float tyTex = 0.5, tyPit = tyBlA * tyBlA * (0.1 + 0.2 * tyBlA), tyLip = 0.0, tyPd = tyPit, tyRub = 0.5, tyRid = 0.3 * tyGrA; if (tySlow) tyTex = tyC(tyCs, tyKt, vTyP.z * uT_kWearTex * 0.44 + 31.0) * 0.65 + tyC(tyCs, tyKt * 2.2, vTyP.z * uT_kWearTex * 0.97 + 37.0) * 0.35;',
        '  float tyFt = (1.0 - smoothstep(0.35, 1.0, tyFp * uT_kWearTex / tyCirc)) * tyB(tyKt);',
        '  float tyFg = 0.0, tyFb = 0.0;',
        '#ifndef R3_LITE',
        '  vec2 tyCx = dFdx(tyCs), tyCy = dFdy(tyCs); if (tySlow && tyGrA + tyBlA > 0.003) {',
        '    tyFg = (1.0 - smoothstep(0.0012, 0.004, tyFp)) * tyB(600.0); tyFb = (1.0 - smoothstep(0.005, 0.016, tyFp)) * tyB(110.0);',
        '    vec2 tyDu = vec2(atan(tyCs.y, tyCs.x) * 0.63662 + vTyWi * 0.37, vTyP.z * 3.58 + vTyWi * 0.21);',
        '    vec4 tyDm = textureGrad(uTyDmg, tyDu, vec2((tyCs.x * tyCx.y - tyCs.y * tyCx.x) * 0.63662, dFdx(vTyP.z) * 3.58), vec2((tyCs.x * tyCy.y - tyCs.y * tyCy.x) * 0.63662, dFdy(vTyP.z) * 3.58));',
        '    float bk = tyBlA - tyDm.r * 2.0; tyRub = tyDm.g;',
        '    tyPit = mix(tyPit, smoothstep(-0.02, 0.2, bk), tyFb); tyLip = tyFb * smoothstep(0.03, 0.15, tyBlA) * smoothstep(-0.22, -0.02, bk) * (1.0 - smoothstep(-0.02, 0.05, bk)) * (0.45 + 1.1 * tyRub); tyPd = mix(tyPit, smoothstep(-0.03, 0.3, bk), tyFb);',
        '    tyRid = mix(tyRid, tyDm.b * smoothstep(0.0, 0.15, tyGrA - tyDm.a), tyFg); }',
        '#endif',
        // A flat spot (js/car.js w.flatAng, w.flatSev): one patch of tread slid along the road, ground smooth in an oval
        // as long as the contact, scored in lines the way it slid, its texture gone and the rubber dragged off its end
        '  float tyFl = dot(uTyFl, tySel), tyFs = 0.5, tyFe = 0.0; if (tyFl > 0.01 && tySlow) {',
        '    float fa = dot(uTyFa, tySel); vec2 fd = vec2(cos(fa), sin(fa)); float ax = atan(fd.x * tyCs.y - fd.y * tyCs.x, dot(fd, tyCs)) * tyRho;',
        '    float fk = tyB(9.0) * smoothstep(0.0, 0.3, tyFl), fn = tyN(vec3(vTyP.z * 90.0, ax * 60.0, 5.0)), fe = length(vec2(ax / (0.06 + 0.035 * tyFl), tyX / (0.62 + 0.3 * tyFl)) / uT_flatSize) + (fn - 0.5) * mix(0.34, 0.1, smoothstep(-0.02, 0.03, ax));',
        '    tyFs = mix(0.5, tyN(vec3(vTyP.z * 520.0, ax * 9.0, 8.0)) * 0.6 + tyN(vec3(vTyP.z * 170.0, ax * 5.0, 2.0)) * 0.4, 1.0 - smoothstep(0.001, 0.004, tyFp));',
        '    float ff = smoothstep(0.0, 0.03, ax); tyFl = fk * (1.0 - smoothstep(mix(0.68, 0.94, ff), 1.02, fe)); tyFe = fk * smoothstep(0.93, 1.0, fe) * (1.0 - smoothstep(1.04, 1.2, fe)) * ff * (0.5 + fn); } else tyFl = 0.0;',
        // two blotch layers, each fading in once the tread's local wear passes its own level
        '  float tyRv = 0.0; if (tySlow) tyRv = (tyR(tyCs, uT_kWearRough, vTyP.z * uT_kWearRough * 0.44 + 43.0) - 0.5) * 2.0 * uT_wearRoughVar * smoothstep(uT_wearRoughFrom, uT_wearRoughFrom + uT_wearRoughFade, tyScr)',
        '    + (tyR(tyCs, uT_kWearRough2, vTyP.z * uT_kWearRough2 * 0.44 + 91.0) - 0.5) * 2.0 * uT_wearRoughVar2 * smoothstep(uT_wearRoughFrom2, uT_wearRoughFrom2 + uT_wearRoughFade, tyScr);',
        '  float tyHt = (uT_wearBump * tyScrA * (tyTex - 0.5) * tyFt * (1.0 - tyFl) + uT_grainBump * tyRid * tyFg * 0.8 + uT_blisterBump * (tyLip * 0.75 - tyPit * tyFb * (1.5 + 1.1 * (tyRub - 0.5))) + uT_flatBump * (2.2 * tyFe - 1.2 * tyFl + 1.1 * tyFl * (tyFs - 0.5))) * 0.0004;',
        // Marbles (marbling, loadMarb above): slabs of picked-up rubber smeared into one another in a band toward one
        // shoulder, more and closer as the pick-up grows, single ones and crumbs past its edge; the tread beside them
        // left gritty. They lie over the graining and the blisters. Their relief does the work, with no shine on the
        // lips. Turning too fast to be seen they leave their mean
        '  float tyMa = dot(uTyMa, tySel) * tyTread, tyMk = 0.0, tyMt = 0.0, tyMc = 0.0, tyMh = 0.0, tyMg = 0.0; vec2 tyMd2 = vec2(0.0); if (tyMa > 0.004) {',
        '    float mh = smoothstep(0.45, 1.0, tyHot), md = tyMa * uT_marbCover * (0.08 + 0.95 * mix(tyIn(uT_marbInner, uT_marbOuter, uT_marbSoft), mh, uT_marbFollow)); tyMk = 0.84 * smoothstep(0.1, 1.0, md); tyMg = -0.06 * tyMk;',
        '    float mb = smoothstep(0.0, 0.25, tyMa);',
        '#ifdef R3_LITE',
        '    if (tySlow) tyHt += (tyC(tyCs, 170.0, vTyP.z * 76.0 + 5.0) - 0.5) * 0.0018 * uT_marbBump * tyMk * (1.0 - smoothstep(0.004, 0.01, tyFp)) * tyB(170.0);',
        '#else',
        '    float mf = tySlow ? (1.0 - smoothstep(0.004, 0.014, tyFp)) * tyB(70.0) : 0.0; if (mf > 0.0) {',
        '      float mr = max(1.0, floor(2.0 / uT_marbSize + 0.5)), mu = mr * 0.159155, mv = mr * 0.896;',
        '      vec2 mq = vec2(atan(tyCs.y, tyCs.x) * mu + vTyWi * 0.43, vTyP.z * mv + 0.5 + vTyWi * 0.27), mx = vec2((tyCs.x * tyCx.y - tyCs.y * tyCx.x) * mu, dFdx(vTyP.z) * mv), my = vec2((tyCs.x * tyCy.y - tyCs.y * tyCy.x) * mu, dFdy(vTyP.z) * mv);',
        '      vec4 m = textureGrad(uTyMarb, mq, mx, my), m1 = textureGrad(uTyMarb, mq + mx, mx, my), m2 = textureGrad(uTyMarb, mq + my, mx, my); float mo = 0.16 / mr * dot(uTyOut, tySel) / max(vTyS.y, 0.05);',
        // (a slab comes in over a tenth of the pick-up, rising as it does: cut off sharply, the 8 bit places above showed as a
        // fine hatching in one that was just coming)
        '      #define tyMK(q) smoothstep(0.0, 0.12, tyMa * uT_marbCover * (0.1 + 0.98 * mix(tyInX(tyX + ((q).g - 0.502) * mo, uT_marbInner, uT_marbOuter, uT_marbSoft), mh, uT_marbFollow)) - (q).b * 2.0)',
        // (its slope from this pixel's own neighbours: the relief below takes one for every block of 2 x 2 pixels, and the
        // lips stood in steps)
        '      float mk = tyMK(m), mm = mk * mf, ms = mf * uT_marbBump * 0.0118 / mr; tyMd2 = (vec2(m1.r * tyMK(m1), m2.r * tyMK(m2)) - m.r * mk) * ms; tyMc = clamp(1.0 - m.a * 2.0, 0.0, 1.0) * mm; tyMt = 0.3 * (m.r - 0.4) * mm;',
        '      tyMh = smoothstep(0.7, 1.0, m.a) * mm * step(1.0 - uT_marbChips, tyH(vec3(floor(vTyP.xyz * 160.0)))); tyMg = mix(tyMg, uT_marbRough * mk - 0.1 * tyMc, mf);',
        '      tyMk = mix(tyMk, mk, mf); tyHt *= 1.0 - 0.8 * mm; mm = 1.0 - mm; tyPit *= mm; tyPd *= mm; tyLip *= mm; tyRid *= mm; tyFl *= mm; tyFe *= mm; }',
        '#endif',
        '    mb *= 1.0 - tyMk; tyHt *= 1.0 - 0.5 * mb; if (tySlow) tyHt += (tyC(tyCs, 2100.0, vTyP.z * 940.0 + 17.0) - 0.5) * 0.00032 * mb * (1.0 - smoothstep(0.0006, 0.002, tyFp)) * tyB(2100.0); tyMg -= 0.24 * mb;',
        '  }',
        // Dirt off the grass and the gravel (js/car.js w.dirt, its share of turf and how wet it was): the rubber shows through
        // all of it. A thin pale film of dust; off the grass, smears of soil and crushed juice drawn out the way the
        // tyre rolls, with torn blades caught in clumps, dull green to straw; in the wet, clods of dark mud
        '  float tyDi = min(dot(uTyDi, tySel) * uT_dirtCover, 1.6), tyDk = 0.0, tyMd = 0.0; vec3 tyDc = uT_dustCol; if (tyDi > 0.004) {',
        '    float dt = dot(uTyDt, tySel), dw = dot(uTyDw, tySel), n = 0.5, bl = 0.0;',
        '    vec3 soil = mix(uT_turfCol, uT_mudCol, dw), bc = soil;',
        '#ifdef R3_LITE',
        '    tyDk = tyDi * mix(0.34, 0.3, dt); tyMd = dt; tyDc = mix(tyDc, soil, dt);',
        '#else',
        '    float gv = tyDi * (1.0 - dt), tf = tyDi * dt;',
        '    if (tySlow) { float fs = 1.0 - smoothstep(0.0015, 0.005, tyFp), sm = tyC(tyCs, 16.0, vTyP.z * 95.0 + 51.0) * 0.5 + mix(0.5, tyC(tyCs, 60.0, vTyP.z * 290.0 + 53.0), fs) * 0.32 + mix(0.5, tyC(tyCs, 300.0, vTyP.z * 260.0 + 57.0), fs) * 0.18;',
        '      n = sm; if (dt * dw > 0.01) n = mix(sm, tyC(tyCs, 90.0, vTyP.z * 50.0 + 61.0) * 0.6 + tyC(tyCs, 330.0, vTyP.z * 170.0 + 67.0) * 0.4, dw * 0.75); n = mix(0.5, clamp(0.5 + (n - 0.5) * 1.6, 0.0, 1.0), tyB(60.0)); }',
        '    float kg = min(gv, 1.6) * (0.14 + 0.42 * smoothstep(0.25, 0.85, n)), th = 1.06 - 0.44 * tf, sf = 0.2 + 0.15 * (1.0 - tyB(60.0)), kt = smoothstep(0.0, 0.12, tf) * smoothstep(th - sf, th + sf, n) * mix(0.55, 0.9, dw) * mix(smoothstep(0.42, 0.6, tyN(vec3(vTyP.z * 13.0, atan(tyCs.y, tyCs.x) * 2.2, 4.0))), 1.0, dw);',
        '    if (tf > 0.02 && tySlow && tyFp < 0.004) { vec2 q0 = vec2(atan(tyCs.y, tyCs.x) * tyRho, vTyP.z); float cl = smoothstep(0.56, 0.7, tyN(vec3(q0 * vec2(11.0, 15.0), 9.0)) + 0.16 * (tf - 1.0));',
        '      if (cl > 0.0) { for (int i = 0; i < 2; i++) { vec2 q = q0 * vec2(26.0, 52.0) + float(i) * vec2(7.31, 3.77), c = floor(q), f = (fract(q) - 0.5) * vec2(2.0, 1.0); float h1 = tyH(vec3(c, 1.3 + float(i))), h2 = tyH(vec3(c, 5.9)), h3 = fract(h1 * 17.0), an = (h2 - 0.5) * (h3 > 0.75 ? 2.6 : 0.9);',
        '        vec2 d = vec2(cos(an), sin(an)), p = f - (vec2(h3, fract(h2 * 13.0)) - 0.5) * 0.3; float al = dot(p, d), ln = 0.13 + 0.3 * h3 * abs(d.x), ac = p.x * d.y - p.y * d.x + al * al * (h2 - 0.5) * 0.9, px = tyFp * 52.0, wd = 0.06 * (1.0 - 0.7 * smoothstep(0.0, ln, abs(al)));',
        '        float b1 = cl * step(0.5, h1) * (1.0 - smoothstep(wd, wd + px, abs(ac))) * (1.0 - smoothstep(ln - 0.05, ln, abs(al))) * min(1.0, 0.12 / px); if (b1 > bl) { bl = b1; bc = mix(mix(vec3(0.02, 0.029, 0.0115), vec3(0.036, 0.034, 0.019), h2 * h2), vec3(0.015, 0.018, 0.0095), dw); } } bl *= tyB(200.0); } }',
        '    if (tf > 0.02 && tySlow) { float cr = smoothstep(0.84 - 0.08 * tf, 0.9 - 0.08 * tf, tyC(tyCs, 620.0, vTyP.z * 290.0 + 71.0)) * smoothstep(0.45, 0.65, n + 0.1) * tf * (1.0 - smoothstep(0.0015, 0.004, tyFp)) * tyB(200.0); kt = max(kt, cr * 0.9); n = max(n, cr); soil = mix(soil, vec3(0.017, 0.0125, 0.0085), cr); }',
        '    float ka = max(kt, bl * 0.85); tyDk = 1.0 - (1.0 - kg) * (1.0 - ka); tyDc = mix(tyDc * (0.85 + 0.3 * n), mix(soil * (0.7 + 0.6 * n), bc, bl), ka / max(tyDk, 1e-3)); tyMd = ka;',
        '    tyHt = tyHt * (1.0 - 0.5 * min(tyDk, 1.0)) + uT_dirtBump * (kt * n * mix(0.00015, 0.0012, dw) + bl * 0.0003) * (1.0 - smoothstep(0.002, 0.008, tyFp)) * tyB(110.0);',
        '#endif',
        '  }',
        // the mould's centre seam: a fine raised ridge round the middle of the tread, there while the tyre
        // is new and worn off as its wear passes the panel's two levels; shade and shine as a hairline
        // where it is finer than a pixel, its relief only where it is wide enough to show
        '  float tySw0 = max(uT_seamWidth * 0.0005, 1e-5), tySa = abs(vTyP.z) / tySw0, tySaa = fwidth(vTyP.z) / tySw0;',
        '  float tySeam = uT_seamOn * tyTread * (1.0 - smoothstep(uT_seamFadeFrom, max(uT_seamFadeTo, uT_seamFadeFrom + 0.001), tyW));',
        '  float tySeamC = tySeam * (1.0 - smoothstep(1.0 - tySaa, 1.0 + tySaa, tySa)) / max(1.0, tySaa);',
        '  tyHt += uT_seamBump * 0.001 * tySeam * max(0.0, 1.0 - tySa * tySa) * (1.0 - smoothstep(0.5, 1.5, tySaa));',
        // the crease's rings: distance along the section from the crease (its circle at the tread's edge),
        // negative up on the shoulder, positive down the sidewall (vTyR: the radius as the section has it,
        // not the flat facets', whose half millimetre of sag made the rings dashed); each ring a fine
        // groove, fading where it is finer than a pixel
        `  float tyKs = vTyS.y / 0.1875, tyRe = vTyS.x - ${CROWN.toFixed(4)} * tyKs, tyAz = abs(vTyP.z);`,
        '  float tySc = (tyAz >= tyZe ? 1.0 : -1.0) * length(vec2(vTyR - tyRe, tyAz - tyZe)) * 1000.0, tySca = max(fwidth(tySc), 1e-4), tyRing = 0.0;',
        '  for (int i = 0; i < 6; i++) { if (float(i) >= uT_ringN) break; float d = abs(tySc - uT_ringFirst - float(i) * uT_ringGap);',
        '    tyRing += (1.0 - smoothstep(uT_ringWidth * 0.5 - tySca * 0.5, uT_ringWidth * 0.5 + tySca * 0.5, d)) * min(1.0, uT_ringWidth / tySca); }',
        '  tyRing = min(tyRing, 1.0); float tyRingB = tyRing * (1.0 - smoothstep(0.12, 0.3, tySca / uT_ringWidth));', // (relief only where a ring is several pixels wide: thinner, it shimmered in a dotted line)
        // the tread's pinholes (vents from the mould): a few in every cell of a grid round the tyre
        '  vec2 tyQ = vec2(atan(vTyP.y, vTyP.x) * 19.0986, tyZn * 5.0), tyI = floor(tyQ), tyF = fract(tyQ) - 0.5;',
        '  vec2 tyO = vec2(tyH(vec3(tyI, 7.7)), tyH(vec3(tyI, 9.3))) - 0.5;',
        '  vec2 tyDd = (tyF - tyO * 0.6) * vec2(6.2831853 * tyRho / 120.0, 0.4 * vTyS.y);',
        // (the lips of slabs and blisters are torn, not polished: rougher and with less shine the steeper they stand)
        '  float tySt = smoothstep(0.15, 0.8, (fwidth(tyHt) + abs(tyMd2.x) + abs(tyMd2.y)) / max(tyFp, 1e-5)) * clamp(tyMk + tyLip + tyPit + tyFe, 0.0, 1.0); tyMg -= 0.25 * tySt;',
        '  float tyHole = step(1.0 - uT_holeShare, tyH(vec3(tyI, 3.1))) * (1.0 - smoothstep(uT_holeSize * 0.53, uT_holeSize, length(tyDd))) * tyTread * tyB(120.0);',
        // the rubber: new, one even charcoal; worn, the scuffed bands, grain and picked-up rubber
        '  vec3 tySw = uT_side + uT_dust * smoothstep(0.55, 0.95, tyDust) * mix(uT_dustNew, 1.0, tyW);',
        '  vec3 tyTr = mix(uT_treadNew, uT_treadWorn * (1.0 - uT_band + 2.0 * uT_band * tyBand) * (1.0 - uT_grain + 2.0 * uT_grain * tyGrain) * (1.0 - uT_pick * tyPick), tyW);',
        '  tyTr = mix(tyTr, uT_scrubCol, tyScrA * uT_wearTint);',
        '  tyTr *= 1.0 + uT_grainDepth * (tyRid - 0.35 * tyGrA) * tyFg;',
        '  tyTr *= (1.0 - uT_blisterDark * tyPd * mix(1.0, 1.25 - 0.5 * tyRub, tyFb));',
        '  tyTr *= 1.0 - tyFl * uT_flatDark * (1.0 - 4.5 * (tyFs - 0.5));',
        '  tyTr = mix(tyTr * (1.0 - 0.1 * tyMk + tyMt) * (1.0 - uT_marbDark * tyMc), vec3(0.15, 0.14, 0.125), tyMh);',
        '  tyTr *= 1.0 + uT_seamTone * tySeamC;',
        '  vec3 tyCol = mix(tySw, tyTr, tyTread) * (1.0 + uT_emboss * tyA.b) * (1.0 - uT_holeDark * tyHole);',
        '  tyCol = mix(tyCol, uT_ringCol, uT_ringShade * tyRing);',
        // the compound's paint (dulled by dust as the tyre wears) and the label
        '  tyCol = mix(tyCol, uTyComp * uT_paint * (1.0 - uT_paintDust * tyW * tyDust), clamp(tyA.r, 0.0, 1.0));',
        '  tyCol = mix(tyCol, vec3(uT_label), clamp(tyA.g, 0.0, 1.0));',
        // (the dirt over all of it, thin on the sidewall)
        '  tyDk *= mix(1.0, 0.3 * smoothstep(0.24, 0.33, tyRho), tySide); tyCol = mix(tyCol, tyDc, tyDk);',
        '  float tyWet = smoothstep(0.0, uT_wetFull, uT_wet); diffuseColor.rgb = tyCol * (1.0 - uT_wetDark * tyWet);',
      ].join('\n'))
      .replace('#include <roughnessmap_fragment>', [
        '#include <roughnessmap_fragment>',
        // (a new tread's roughness; the sidewall a little rougher, a worn tread patchy)
        '  roughnessFactor = mix(uT_sideRough + uT_roughDust * tyDust, mix(uT_rough, uT_rough + uT_wRoughOfs + uT_wRoughBand * tyBand + uT_wRoughPick * tyPick, tyW) + tyScrA * (uT_wearRough + tyRv + uT_wearTexRough * (1.0 - tyFt)) + uT_grainRough * tyGrA + uT_blisterRough * tyPit * 1.5 + tyFl * uT_flatRough * (1.0 - 0.6 * (tyFs - 0.5)) - tyMg, tyTread);',
        '  roughnessFactor = clamp(mix(roughnessFactor + uT_seamRough * tySeamC + uT_ringRough * tyRing, uT_paintRough, clamp(tyA.r + tyA.g, 0.0, 1.0)) - uT_embossRough * tyA.b, 0.04, 1.0);',
        '  roughnessFactor = mix(roughnessFactor, min(roughnessFactor, uT_wetRough), tyWet);',
        '  roughnessFactor = mix(roughnessFactor, mix(0.96, 0.6, tyMd * tyWet), tyDk);',
      ].join('\n'))
      // the worn surface's relief (Mikkelsen's screen-space bump, as the drivers' sleeves)
      .replace('#include <normal_fragment_maps>', [
        '#include <normal_fragment_maps>',
        '  { float tyHs = tyHt * tyTread - uT_ringDepth * 0.001 * tyRingB; vec3 sX = dFdx(-vViewPosition), sY = dFdy(-vViewPosition);',
        '    vec3 R1 = cross(sY, normal), R2 = cross(normal, sX); float det = dot(sX, R1) * faceDirection;',
        '    normal = normalize(abs(det) * normal - sign(det) * ((dFdx(tyHs) + tyMd2.x * tyTread) * R1 + (dFdy(tyHs) + tyMd2.y * tyTread) * R2)); }',
      ].join('\n'))
      // (rubber is a plain dielectric: F0 about 0.04, scaled here; worn rubber loses its moulded skin's shine)
      .replace('#include <lights_physical_fragment>', '#include <lights_physical_fragment>\n  { float tyWs = 1.0 - uT_wearSpec * tyScrA * tyTread; float tySp = mix(uT_spec * tyWs * (1.0 - uT_marbDark * tyMc) * (1.0 - 0.7 * tySt), uT_specSide, tySide); material.specularColor *= tySp; material.specularF90 = min(1.0, material.specularF90 * tySp) * mix(mix(1.0, uT_graze, min(tyScrA * 3.0, 1.0)), 1.0, tySide); }')
      .replace('#include <lights_fragment_maps>', '#include <lights_fragment_maps>\n#ifdef RE_IndirectSpecular\n  radiance *= mix(uT_envSpec * (1.0 - uT_wearEnv * tyScrA), uT_envSide, tySide);\n#endif\n  iblIrradiance *= uT_skyK;')
      // The light that strikes a second facet before it leaves: the usual model (one bounce) loses it. A
      // facet of rubber reflects only F0 of what strikes it and takes in the rest, so only that share comes
      // back (1 + F0 (1 / Ess - 1), Ess what a white surface would keep). It was given back whole, as from
      // polished metal, which made rough rubber's highlight up to twice as bright as rubber's can be.
      .replace('#include <lights_fragment_end>', [
        '#include <lights_fragment_end>',
        '  { vec2 tyFab = DFGApprox(geometryNormal, geometryViewDir, material.roughness); float tyEc = 1.0 / max(tyFab.x + tyFab.y, 0.08) - 1.0;',
        '    reflectedLight.directSpecular *= 1.0 + tyEc * material.specularColor;',
        '  }',
        // The road's light thrown back up: what a level patch of road beside the tyre receives (the sun where
        // that patch is in sun, read from the shadow cascades at two places, 35 cm and 1.6 m out along the
        // surface's facing, which stand for the 60 and 40 per cent of its light that come from within and beyond
        // 80 cm: beside a shaded tyre the near patch lies in the car's own shadow, the road behind it in the sun;
        // the sky; the hemisphere; the floodlights' fill), times the road's reflectance,
        // reaching the surface by how much it faces down (none on top, all of it facing straight down)
        // The foot of the tyre. Tyre and road close to a wedge at the contact, and the road in it lies in the tyre's own
        // shade, so the lower a spot sits the less comes up at it, nothing at the contact itself. tyGl: the light on the
        // road a tread spot sees, against open road, traced for a 0.72 m tyre 0.3 to 0.4 m wide (0.95 at axle height, 0.81
        // at 60 degrees round from the contact, 0.49 at 35, 0.18 at 18, 0.02 at 4); this curve is within 0.05 of it. A
        // sidewall stands upright beside the road: at its foot that road sees half the sky, from 35 cm up nearly all.
        // tyGs: the same for the sun, which on its own side lights the road up to where the tyre stands in its way.
        // (the road's light was taken from open road at every height, so the foot, facing it, got the most of all)
        '  float tyGl = 1.0, tyIb = 1.0;',
        '  vec3 tyBnc = vec3(0.0); { vec3 tyNw = inverseTransformDirection(normal, viewMatrix), tyUpV = normalize((viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz);',
        '    float tyDn = clamp(0.5 - 0.5 * tyNw.y, 0.0, 1.0), tyGv = 1.0;',
        '    tyGl = mix(1.0, (1.0 - 0.98 * pow(tyDn, 6.0)) * mix(1.0, mix(0.6, 1.0, smoothstep(0.0, 0.35, vFogWorld.y - vTyGy)), tySide), uT_foot);',
        '    float tyGs = mix(1.0, min(1.0, sqrt((1.0 - tyDn) / max(tyDn, 1e-3)) * (1.0 + sqrt(max(1.0 - uSunDir.y * uSunDir.y, 0.0))) / max(uSunDir.y, 0.02)), uT_foot);',
        '#if defined( USE_SHADOWMAP ) && ( NUM_DIR_LIGHT_SHADOWS > 0 )',
        '    { vec2 tyOut = tyNw.xz; float tyOl = length(tyOut); tyOut = tyOl > 0.05 ? tyOut / tyOl : vec2(0.0);',
        '      vec3 tyGp = vec3(vFogWorld.x + tyOut.x * 0.35, vTyGy + 0.03, vFogWorld.z + tyOut.y * 0.35), tyGq = vec3(vFogWorld.x + tyOut.x * 1.6, vTyGy + 0.03, vFogWorld.z + tyOut.y * 1.6); float tyDz = vViewPosition.z;',
        '      #pragma unroll_loop_start',
        '      for ( int i = 0; i < 3; i ++ ) {',
        '        #if ( UNROLLED_LOOP_INDEX < NUM_DIR_LIGHT_SHADOWS )',
        '        if ( tyDz >= r3Casc[ i ].x && tyDz < r3Casc[ i ].z ) { DirectionalLightShadow tyS = directionalLightShadows[ i ];',
        '          tyGv = mix( r3Pcf( directionalShadowMap[ i ], tyS.shadowMapSize, tyS.shadowBias, tyS.shadowRadius, directionalShadowMatrix[ i ] * vec4(tyGp + vec3(0.0, tyS.shadowNormalBias, 0.0), 1.0) ),',
        '            r3Pcf( directionalShadowMap[ i ], tyS.shadowMapSize, tyS.shadowBias, tyS.shadowRadius, directionalShadowMatrix[ i ] * vec4(tyGq + vec3(0.0, tyS.shadowNormalBias, 0.0), 1.0) ), 0.4 * tyGl ); }', // (the foot sees only the road close by)
        '        #endif',
        '      }',
        '      #pragma unroll_loop_end',
        '      tyGv = mix( tyGv, 1.0, smoothstep( r3ShadowEnd * 0.85, r3ShadowEnd, tyDz ) ); }',
        '#endif',
        '    vec3 tyEg = vec3(0.0);',
        '#if defined( USE_ENVMAP ) && defined( ENVMAP_TYPE_CUBE_UV )',
        '    tyEg += getIBLIrradiance(tyUpV);',
        '#endif',
        '#if NUM_HEMI_LIGHTS > 0',
        '    tyEg += getHemisphereLightIrradiance(hemisphereLights[0], tyUpV);',
        '#endif',
        '    tyEg *= uAmbK * uCarSky.x; vec3 tyEs = uSunCol * max(uSunDir.y, 0.0) * tyGv * r3FloodK();',
        // (and what the reflection map holds of the road, below the horizon: its share of the light this spot gets)
        '    { const vec3 tyW = vec3(0.2126, 0.7152, 0.0722); float tySk = max(dot(tyEg, tyW), 1e-6), tySu = dot(tyEs, tyW), tyRd = tyDn * uT_gndAlb; tyIb = ((1.0 - tyDn) * tySk + tyRd * (tySk * tyGl + tySu * tyGs)) / ((1.0 - tyDn) * tySk + tyRd * (tySk + tySu)); }',
        '    tyEg = tyEg * tyGl + tyEs * tyGs;',
        '    if (uFloodOn > 0.0) tyEg += uFloodAmb * r3FloodM() * tyGl;',
        '    tyBnc = uT_bounce * uT_gndAlb * tyEg * 0.5 * (1.0 - tyNw.y) * BRDF_Lambert(diffuseColor.rgb); tyDbgA = vec4(tyGv, tyNw.y * 0.5 + 0.5, dot(tyEg, vec3(0.2126, 0.7152, 0.0722)), 1.0); }',
      ].join('\n'))
      // (after the light's last changes, the tunnel's: under the roof the sky's share is cut and the lamps'
      // added, js/r3-shaders.js; the road there throws the lamps' light up at the tyre, as the sky's outside)
      .replace('#include <aomap_fragment>', [
        '  if (vTunK > 0.003) reflectedLight.indirectDiffuse += uT_bounce * uT_gndAlb * uTunIrr * 2.45 * vTunK * 0.5 * (1.0 - inverseTransformDirection(normal, viewMatrix).y) * BRDF_Lambert(diffuseColor.rgb);',
        // (what the foot mirrors is that shaded road)
        '  reflectedLight.indirectSpecular *= mix(tyGl, 1.0, smoothstep(-0.35, 0.05, inverseTransformDirection(reflect(-geometryViewDir, normal), viewMatrix).y));',
        // the satin sheen: a grey share of all the light the spot receives, toward the silhouette
        '  reflectedLight.indirectSpecular += uT_sheenK * pow(1.0 - saturate(dot(geometryNormal, geometryViewDir)), uT_sheenPow) * (reflectedLight.directDiffuse + reflectedLight.indirectDiffuse) / max(diffuseColor.rgb, vec3(0.004));',
        '#include <aomap_fragment>'].join('\n'))
      // Between the sky's light and the lamps' (js/r3-shaders.js, the block after lights_fragment_end). There the
      // cube's light is brought to the table's level (uCarSky; the sky keeps its own colour), and the road's
      // light is added, in the sun's own colour: added before, the shade's sky tint painted it blue.
      .replace('  if (uFloodOn > 0.0) { reflectedLight.directSpecular *=', m => '  reflectedLight.indirectDiffuse = mix(vec3(dot(reflectedLight.indirectDiffuse, vec3(0.2126, 0.7152, 0.0722))), reflectedLight.indirectDiffuse, uT_fillSat) * uT_shadeK * uCarSky.x * tyIb + tyBnc;\n' + m)
      // (the cars' own cube holds the walls, the lamps and the roof as they are: no sky tint on what it shows in
      // shade, and none of the cut the plain sky probe needs under the tunnel's roof)
      .replace('r3Sl * uAmbTint, (1.0 - r3Lit', 'mix(r3Sl * uAmbTint, reflectedLight.indirectSpecular, uCarSky.y), (1.0 - r3Lit')
      .replace('reflectedLight.indirectSpecular *= 1.0 - 0.96 * vRoofK;', 'reflectedLight.indirectSpecular *= 1.0 - 0.96 * vRoofK * (1.0 - uCarSky.y);')
      // The last few centimetres above the contact lose every light, whatever its source: there the squashed carcass turns
      // under and the wedge between rubber and road closes. (tyGl above shades only what comes off the road: at noon and
      // under cloud the foot is dark by itself, but a low sun or a lamp shone on it down to the road, and the car floated)
      .replace('#include <opaque_fragment>', '  outgoingLight *= mix(1.0, 0.1 + 0.9 * smoothstep(-0.06, 0.24, vFogWorld.y - vTyGy), uT_foot);\n#include <opaque_fragment>')
      .replace('#include <dithering_fragment>', '#include <dithering_fragment>\n  if (uT_dbg > 1.5) gl_FragColor = uT_dbg > 2.5 ? vec4(vec3(tyDbgA.z * 0.1), 1.0) : vec4(tyDbgA.xy, 0.0, 1.0); else if (uT_dbg > 0.5) gl_FragColor = vec4(vec3(tySide, tyTread, 0.0) * 0.2, 1.0);');
  }
  // the material every car model's tyres share (each car takes its own copy, for its wear and compound)
  function material() {
    const m = new THREE.MeshPhysicalMaterial({ map: texture(), roughness: 0.6, metalness: 0, side: THREE.DoubleSide, envMapIntensity: 1, specularIntensity: 1 });
    m.name = 'tyre26';
    // (the shadow map takes the far side of the tyre, so its lit side cannot shade itself in streaks
    // where the sun grazes the shoulder)
    m.shadowSide = THREE.BackSide;
    m.userData.tyMask = true;
    m.userData.patchKey = 'wtyre26';
    m.userData.patchExtra = sh => patch(sh, null, null);
    return m;
  }

  F1.R3Tyre = { damageTex, SIZE, geometry, texture, material, patch, compColor, treadUniforms, setTread, SCHEMA, DEFAULTS, values, set, setDbg: k => { U.uT_dbg.value = k; } };
})(window);
