// The venues' sky photos made ready as backdrops (js/render3d.js skyBg): the sun taken out, the clouds set white, the air
// put back. Plain arithmetic on up to four million pixels, most of a second of it, so it is done on a thread of its own
// while a circuit loads (prepare); a sky wanted before that is made on the page (make). The same pixels either way.
(function (G) {
  'use strict';
  const F1 = G.F1 = G.F1 || {};

  // ---------- the arithmetic ----------
  // d: the photo's pixels, w and h: its size, hz0: the rows above the horizon. These functions use nothing but each other
  // and LIN: the worker is built from their own text (ARITHMETIC).
  const LIN = linearTable();
  function linearTable() {
    const table = new Float32Array(256);
    for (let i = 0; i < 256; i++) {
      const v = i / 255;
      table[i] = v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
    }
    return table;
  }
  // linear light, 0 to 1, as the photo's own bytes (rounded by the byte array it goes into)
  function toByte(v) {
    const c = v <= 0.0031308 ? v * 12.92 : 1.055 * Math.pow(v, 1 / 2.4) - 0.055;
    return c <= 0 ? 0 : c >= 1 ? 255 : c * 255 + 0.5;
  }
  function byteTable(size, most) {
    const table = new Uint8ClampedArray(size);
    for (let i = 0; i < size; i++) table[i] = toByte(i / most);
    return table;
  }
  function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }
  function smooth(t) { return t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t); }
  function light(r, g, b) { return 0.2126 * r + 0.7152 * g + 0.0722 * b; }
  function middle(values) { return values.sort((a, b) => a - b)[values.length >> 1]; }

  // The sky in cells of 2.8 degrees: their colour C, brightness L, direction V and share of the sky M
  function skyCells(d, w, hz0) {
    const NX = 128, NY = 32, N = NX * NY, skip = Math.max(1, w >> 10), cw = w / NX, ch = hz0 / NY;
    const colour = [0, 1, 2].map(() => new Float32Array(N));
    const S = { NX, NY, N, cw, ch, C: colour, L: new Float32Array(N), V: new Float32Array(N * 3), M: new Float32Array(N) };
    for (let k = 0; k < N; k++) {
      const x = k % NX, y = Math.floor(k / NX);
      let r = 0, g = 0, b = 0, n = 0;
      for (let v = Math.floor(y * ch); v < Math.floor((y + 1) * ch); v += skip) {
        for (let u = Math.floor(x * cw), i = (v * w + u) * 4; u < (x + 1) * cw; u += skip, i += 4 * skip) {
          r += LIN[d[i]];
          g += LIN[d[i + 1]];
          b += LIN[d[i + 2]];
          n++;
        }
      }
      S.C[0][k] = r / n;
      S.C[1][k] = g / n;
      S.C[2][k] = b / n;
      S.L[k] = light(S.C[0][k], S.C[1][k], S.C[2][k]);
      const el = (0.5 - (y + 0.5) / NY * 0.5) * Math.PI, az = (x + 0.5) / NX * 2 * Math.PI;
      S.V.set([Math.cos(el) * Math.cos(az), Math.sin(el), Math.cos(el) * Math.sin(az)], k * 3);
      S.M[k] = Math.hypot(S.V[k * 3], S.V[k * 3 + 2]);
    }
    return S;
  }
  // Where the photo's sun is: the middle of the brightest cells. Null for an even sky, which has none in it.
  function sunOf({ N, L, V }) {
    const sorted = Float32Array.from(L).sort(), brightest = sorted[Math.floor(N * 0.99)];
    if (!(brightest > sorted[N >> 1] * 1.8)) return null;
    let x = 0, y = 0, z = 0;
    for (let k = 0; k < N; k++) {
      if (L[k] < brightest) continue;
      x += V[k * 3];
      y += V[k * 3 + 1];
      z += V[k * 3 + 2];
    }
    const l = Math.hypot(x, y, z) || 1;
    return { x: x / l, y: y / l, z: z / l, az: Math.atan2(z / l, x / l) };
  }
  function degreesFrom(sun, V, k) {
    return Math.acos(clamp(V[k * 3] * sun.x + V[k * 3 + 1] * sun.y + V[k * 3 + 2] * sun.z, -1, 1)) * 180 / Math.PI;
  }
  // each row's colour on the side away from the sun, one part (red, green or blue) of it
  function farSide(c, { NX, NY }, sun) {
    const rows = new Float32Array(NY);
    for (let y = 0; y < NY; y++) {
      const values = [];
      for (let x = 0; x < NX; x++) if (Math.cos((x + 0.5) / NX * 2 * Math.PI - sun.az) < -0.5) values.push(c[y * NX + x]);
      rows[y] = Math.max(1e-3, middle(values));
    }
    return rows.map((q, y) => (rows[Math.max(0, y - 1)] + 2 * q + rows[Math.min(NY - 1, y + 1)]) / 4);
  }
  // The share of light to keep in the cells t0 to t1 degrees from the sun, each step-th one: how much brighter than its
  // row's far side (Q) the sky round it is
  function sharesToKeep(S, sun, Q, step, t0, t1) {
    const { NX, NY, N, V, M } = S, K = [0, 1, 2].map(() => new Float32Array(N).fill(1));
    for (let y0 = 0; y0 < NY; y0 += step) for (let x0 = 0; x0 < NX; x0 += step) {
      const k = y0 * NX + x0, vx = V[k * 3], vy = V[k * 3 + 1], vz = V[k * 3 + 2], t = degreesFrom(sun, V, k);
      if (t < t0 || t > t1) continue;
      const round = Math.min(15, 2.5 + 0.2 * t) * Math.PI / 180, q2 = 1 / (round * round), cut = 1 - 3 * round * round;
      const dy = Math.ceil(2.5 * round / (Math.PI / 2) * NY / step) * step, on = 1 - smooth((t - 60) / 50);
      let r = 0, g = 0, b = 0, n = 0;
      for (let y = Math.max(0, y0 - dy); y <= Math.min(NY - 1, y0 + dy); y += step) {
        for (let x = 0, j = y * NX; x < NX; x += step, j += step) {
          const c = vx * V[j * 3] + vy * V[j * 3 + 1] + vz * V[j * 3 + 2];
          if (c < cut) continue;
          const m = Math.exp((c - 1) * q2) * M[j];
          r += m * Q[0][j];
          g += m * Q[1][j];
          b += m * Q[2][j];
          n += m;
        }
      }
      K[0][k] = 1 + (n / r - 1) * on;
      K[1][k] = 1 + (n / g - 1) * on;
      K[2][k] = 1 + (n / b - 1) * on;
    }
    return K;
  }
  // near: worked out for every cell, wide: for every second one, blended between 22 and 30 degrees from the sun
  function blendShares({ NX, NY, N, V }, sun, near, wide) {
    const out = new Float32Array(N), at = (x, y) => wide[Math.min(NY - 2, y) * NX + x % NX];
    for (let k = 0; k < N; k++) {
      const x = k % NX, y = Math.floor(k / NX), z = smooth((degreesFrom(sun, V, k) - 22) / 8);
      const x0 = x & ~1, y0 = y & ~1, fx = (x & 1) / 2, fy = (y & 1) / 2;
      const across = row => at(x0, row) * (1 - fx) + at(x0 + 2, row) * fx;
      const f = z > 0 ? across(y0) * (1 - fy) + across(y0 + 2) * fy : 0;
      out[k] = near[k] * (1 - z) + f * z;
    }
    return out;
  }
  // The shares laid over the photo's pixels, between the cells' middles
  function dimSun(d, w, h, S, sun, far, K) {
    const { NX, NY, cw, ch } = S, E = byteTable(4097, 4096), row = [0, 1, 2].map(() => new Float32Array(NX)), [kr, kg, kb] = row;
    const X0 = new Int16Array(w), X1 = new Int16Array(w), XF = new Float32Array(w), cs = new Float32Array(w);
    const flat = Math.hypot(sun.x, sun.z), c0 = Math.cos(5 * Math.PI / 180), c1 = Math.cos(11 * Math.PI / 180);
    for (let x = 0; x < w; x++) {
      const u = (x + 0.5) / cw - 0.5, f = Math.floor(u);
      X0[x] = (f + NX) % NX;
      X1[x] = (f + 1) % NX;
      XF[x] = u - f;
      cs[x] = Math.cos((x + 0.5) / w * 2 * Math.PI - sun.az) * flat;
    }
    for (let y = 0; y < Math.ceil(h / 2); y++) {
      const v = clamp((y + 0.5) / ch - 0.5, 0, NY - 1), a = Math.floor(v), b = Math.min(NY - 1, a + 1), f = v - a;
      const el = (0.5 - (y + 0.5) / h) * Math.PI, ce = Math.cos(el), se = Math.sin(el) * sun.y;
      const [fr, fg, fb] = far.map(c => c[a] + (c[b] - c[a]) * f);
      for (let q = 0; q < 3; q++) for (let x = 0; x < NX; x++) row[q][x] = 4096 * (K[q][a * NX + x] * (1 - f) + K[q][b * NX + x] * f);
      for (let x = 0, i = y * w * 4; x < w; x++, i += 4) {
        const p = X0[x], q = X1[x], z = XF[x], co = ce * cs[x] + se;
        let r = LIN[d[i]] * (kr[p] + (kr[q] - kr[p]) * z);
        let g = LIN[d[i + 1]] * (kg[p] + (kg[q] - kg[p]) * z);
        let bb = LIN[d[i + 2]] * (kb[p] + (kb[q] - kb[p]) * z);
        // (over the photo's sun itself, where its yellow disc stayed as a green spot, the row's own colour at the light left)
        if (co > c1) {
          const m = smooth((co - c1) / (c0 - c1)), l = light(r, g, bb) / light(fr, fg, fb);
          r += (fr * l - r) * m;
          g += (fg * l - g) * m;
          bb += (fb * l - bb) * m;
        }
        d[i] = E[Math.min(4096, r) | 0];
        d[i + 1] = E[Math.min(4096, g) | 0];
        d[i + 2] = E[Math.min(4096, bb) | 0];
      }
    }
  }
  // The photo's own sun taken out of it (2026-12-22). A sky photo has its sun where it stood when it was taken, and the
  // race's sun is somewhere else at any other hour: at Sierra at 13:00 the photo's glow, pressed flat with the rest of its
  // highlights, stood 18 degrees up as a dull yellow patch while the light came from 60. Each row of sky keeps the colour it
  // has on the far side from the sun: how much brighter the sky is than that round each point, averaged over a few degrees
  // near the sun and over 15 far from it (so the clouds keep their shape), is divided out, out to 110 degrees. The race's
  // sun gets its glow from sunGlow (js/render3d.js), at its own place.
  function unSun(d, w, h) {
    const S = skyCells(d, w, Math.ceil(h / 2)), sun = sunOf(S);
    if (!sun) return;
    const far = S.C.map(c => farSide(c, S, sun)), Q = S.C.map((c, q) => c.map((v, k) => v / far[q][Math.floor(k / S.NX)]));
    // near the sun from every cell, farther out, where the average is wide, from every second one and for every second one
    // (a tenth of the work)
    const near = sharesToKeep(S, sun, Q, 1, 0, 32), wide = sharesToKeep(S, sun, Q, 2, 14, 110);
    dimSun(d, w, h, S, sun, far, near.map((n, q) => blendShares(S, sun, n, wide[q])));
  }

  // Clouds are white, their shaded sides grey, a little blue. The sky photos were graded as pictures (Hakone's clouds
  // yellow, Kestrel's pink, Nordwald's lilac) and the picture's own saturation makes twice as much of it. What is not
  // clearly blue sky, blue over red under about 1.5, is set to that grey at its own brightness.
  function whiteClouds(d, w, hz0) {
    const E = byteTable(4096, 4095);
    for (let i = 0, n = w * hz0 * 4; i < n; i += 4) {
      const r = LIN[d[i]], g = LIN[d[i + 1]], b = LIN[d[i + 2]], q = b / Math.max(r, 1e-4);
      if (q >= 1.9) continue;
      const t = clamp((1.9 - q) / 0.6, 0, 1), k = 0.88 * t * t * (3 - 2 * t), l = light(r, g, b) * 4095;
      d[i] = E[Math.min(4095, r * 4095 * (1 - k) + 0.965 * l * k) | 0];
      d[i + 1] = E[Math.min(4095, g * 4095 * (1 - k) + l * k) | 0];
      d[i + 2] = E[Math.min(4095, b * 4095 * (1 - k) + 1.07 * l * k) | 0];
    }
  }

  // A harbour town's sky, made from the venue's sky photo once it has arrived. Monaco's race-day
  // sky in the onboard pictures is pale grey-blue with thin cloud in every direction; the photo is
  // cobalt with hard white cumulus, and only looked right toward the sun. Half the photo's size (a
  // soft sky needs no more): the blue drawn most of the way to grey and lifted, the clouds'
  // contrast with it flattened, and the lowest 35 degrees whitened into the haze all the way round.
  function pale(d, w, h) {
    const SATURATION = 0.4, PALE = [196, 208, 222], TO_PALE = 0.52, HAZE = [222, 227, 233];
    unSun(d, w, h);
    for (let y = 0; y < h; y++) {
      const el = (0.5 - (y + 0.5) / h) * 180, hz = 0.88 * (1 - smooth(Math.max(0, el) / 35));
      for (let x = 0, i = y * w * 4; x < w; x++, i += 4) {
        const l = d[i] * 0.3 + d[i + 1] * 0.59 + d[i + 2] * 0.11;
        for (let q = 0; q < 3; q++) {
          let v = l + (d[i + q] - l) * SATURATION;
          v += (PALE[q] - v) * TO_PALE;
          d[i + q] = v + (HAZE[q] - v) * hz;
        }
      }
    }
  }

  // the horizon's colour: the band 2 to 8 degrees up, all round
  function horizonColour(d, w, h) {
    let r = 0, g = 0, b = 0, n = 0;
    for (let y = Math.floor(h * (0.5 - 8 / 180)); y < Math.floor(h * (0.5 - 2 / 180)); y++) {
      for (let x = 0, i = y * w * 4; x < w; x++, i += 4) {
        r += LIN[d[i]];
        g += LIN[d[i + 1]];
        b += LIN[d[i + 2]];
        n++;
      }
    }
    return [r / n, g / n, b / n];
  }
  // the veil's share at a height above the horizon (degrees)
  function veilAt(el, veil) {
    return Math.min(0.9, veil + (1 - veil) * 0.55 * Math.exp(-el / 9)) * smooth(Math.min(1, el / 1.5));
  }
  // The middle of blue over red, 10 to 60 degrees up under the veil, with the saturation times q
  function blueOverRed(d, w, h, horizon, veil, q) {
    const values = [];
    for (let y = Math.floor(h * (0.5 - 60 / 180)); y < Math.floor(h * (0.5 - 10 / 180)); y += 24) {
      const a = veilAt((0.5 - (y + 0.5) / h) * 180, veil);
      for (let x = 0, i = y * w * 4; x < w; x += 24, i += 96) {
        const [r, g, b] = horizon.map((c, p) => LIN[d[i + p]] + (c - LIN[d[i + p]]) * a), l = light(r, g, b);
        values.push((l + (b - l) * q) / Math.max(1e-4, l + (r - l) * q));
      }
    }
    return middle(values);
  }
  // The photo's sun taken out, its glow's white no longer pales the whole sky: the blue over red went from 2.3 to 3.2 at
  // Varenna and 2.5 to 3.1 at Lonestar. A sky bluer than 2.3, Varenna's matched to F1 25's Monza, is made as much paler, at
  // the same light, as brings it there; a hazier one stays as it is.
  function saturationFor(d, w, h, horizon, veil) {
    const WANT = 2.3;
    if (!(blueOverRed(d, w, h, horizon, veil, 1) > WANT)) return 1;
    let lo = 0.3, hi = 1, q = 1;
    for (let n = 0; n < 7; n++) {
      q = (lo + hi) / 2;
      if (blueOverRed(d, w, h, horizon, veil, q) > WANT) hi = q;
      else lo = q;
    }
    return q;
  }
  // the veil depends only on the row, so each row is three 256-entry tables (about 50 ms for a 4096 photo, not a second)
  function layVeil(d, w, h, horizon, veil) {
    const T = [0, 1, 2].map(() => new Uint8ClampedArray(256)), [TR, TG, TB] = T;
    for (let y = 0; y < Math.ceil(h / 2); y++) {
      const el = (0.5 - (y + 0.5) / h) * 180;
      if (el <= 0) break;
      const a = veilAt(el, veil);
      for (let q = 0; q < 3; q++) for (let i = 0; i < 256; i++) T[q][i] = toByte(LIN[i] + (horizon[q] - LIN[i]) * a);
      for (let x = 0, i = y * w * 4; x < w; x++, i += 4) {
        d[i] = TR[d[i]];
        d[i + 1] = TG[d[i + 1]];
        d[i + 2] = TB[d[i + 2]];
      }
    }
  }
  // The sun's side of the photo held back (F7 skyHiKnee, skyHiMax, times the median of the clear sky 10 to 60 degrees up):
  // the panoramas burn white for a quarter of the sky around the sun, where EA's F1 25 keeps it light blue (toward the sun
  // 1.3 to 1.7 times the sky away from it, ours 2.4, 2026-12-21). Done here in the photo, not in the picture, so tree edges
  // and anything else blended over the sky blend with the same sky (a mask on depth left halos).
  // (2026-12-22: with the photo's sun taken out this holds the clouds only, and they may be twice the blue)
  function holdSunSide(d, w, h, knee, most, saturation) {
    const values = [];
    for (let y = Math.floor(h * (0.5 - 60 / 180)); y < Math.floor(h * (0.5 - 10 / 180)); y += 4) {
      for (let x = 0, i = y * w * 4; x < w; x += 8, i += 32) values.push(light(LIN[d[i]], LIN[d[i + 1]], LIN[d[i + 2]]));
    }
    const sky = middle(values) || 0.5, from = knee * sky, top = Math.max(most, knee + 0.01) * sky, E = byteTable(4096, 4095);
    for (let i = 0, n = w * Math.ceil(h / 2) * 4; i < n; i += 4) {
      const r = LIN[d[i]], g = LIN[d[i + 1]], b = LIN[d[i + 2]], l = light(r, g, b);
      const f = l <= from ? 1 : (from + (top - from) * (1 - Math.exp(-(l - from) / (top - from)))) / l;
      if (f === 1 && saturation === 1) continue;
      d[i] = E[Math.min(4095, Math.max(0, l + (r - l) * saturation) * f * 4095) | 0];
      d[i + 1] = E[Math.min(4095, Math.max(0, l + (g - l) * saturation) * f * 4095) | 0];
      d[i + 2] = E[Math.min(4095, Math.max(0, l + (b - l) * saturation) * f * 4095) | 0];
    }
  }

  // (2026-12-20) The open circuits' sky photos with the air put back. Against F1 25's footage (Albert Park,
  // Spa, Melbourne T-cam and cockpit) the photos are polarised-looking: clear sky 20 to 35 degrees up is blue
  // 2.4 times its luminance and under a third as bright as the horizon, where F1 25's is 1.3 to 1.6 times and
  // about three quarters as bright, a hazy summer sky. A veil of the horizon's own colour over the sky
  // (airlight, in linear light): a share, veil, everywhere above the horizon, more toward it, and nothing below.
  // As wide as the graphics settings have it (GFX.skySize); the pale one is 2048 wide.
  function haze(d, w, h, { veil, knee, most }) {
    whiteClouds(d, w, Math.ceil(h / 2));
    const horizon = horizonColour(d, w, h);
    unSun(d, w, h);
    const saturation = saturationFor(d, w, h, horizon, veil);
    layVeil(d, w, h, horizon, veil);
    if (knee > 0) holdSunSide(d, w, h, knee, most, saturation);
  }

  // the photo as shot, for a clouded race: its clouds set white
  function grey(d, w, h) { whiteClouds(d, w, Math.ceil(h / 2)); }

  const PIXELS = { pale, haze, grey };
  const ARITHMETIC = [
    linearTable, toByte, byteTable, clamp, smooth, light, middle, skyCells, sunOf, degreesFrom, farSide, sharesToKeep, blendShares,
    dimSun, unSun, whiteClouds, pale, horizonColour, veilAt, blueOverRed, saturationFor, layVeil, holdSunSide, haze, grey,
  ].join('\n');

  // ---------- on the page and beside it ----------
  // how wide each kind is made at most, and the share of its rows that is worked on (below the horizon nothing changes)
  const KINDS = {
    pale: { width: () => 2048, share: 1 },
    grey: { width: () => 2048, share: 0.5 },
    haze: { width: set => set.size, share: 0.5 },
  };
  const keyOf = (kind, set) => (kind === 'haze' ? `${set.veil}|${set.knee}|${set.most}|${set.size}` : kind);
  const keptOf = photo => photo.userData.backdrops || (photo.userData.backdrops = {});

  // The photo on a canvas and the pixels to work on
  function open(photo, kind, set) {
    const image = photo.image, canvas = document.createElement('canvas');
    canvas.width = Math.min(KINDS[kind].width(set), image.width);
    canvas.height = canvas.width >> 1;
    const pen = canvas.getContext('2d', { willReadFrequently: true });
    pen.drawImage(image, 0, 0, canvas.width, canvas.height);
    return { canvas, pen, data: pen.getImageData(0, 0, canvas.width, Math.ceil(canvas.height * KINDS[kind].share)) };
  }
  function keep(photo, kind, set, canvas) {
    const kept = keptOf(photo), sky = new THREE.CanvasTexture(canvas);
    sky.colorSpace = THREE.SRGBColorSpace;
    sky.mapping = THREE.EquirectangularReflectionMapping;
    sky.wrapS = THREE.RepeatWrapping;
    sky.wrapT = THREE.ClampToEdgeWrapping;
    if (kind === 'haze') sky.anisotropy = photo.anisotropy || 1;
    if (kept[kind]) kept[kind].sky.dispose();
    kept[kind] = { key: keyOf(kind, set), sky };
    return sky;
  }

  function has(photo, kind, set) {
    const kept = keptOf(photo)[kind];
    return !!kept && kept.key === keyOf(kind, set);
  }
  // The backdrop at once, made here if it is not there yet. set: { size, veil, knee, most }
  function make(photo, kind, set) {
    if (has(photo, kind, set)) return keptOf(photo)[kind].sky;
    const { canvas, pen, data } = open(photo, kind, set);
    PIXELS[kind](data.data, canvas.width, canvas.height, set);
    pen.putImageData(data, 0, 0);
    return keep(photo, kind, set, canvas);
  }

  const WORKER = `${ARITHMETIC}
    const LIN = linearTable(), PIXELS = { pale, haze, grey };
    self.onmessage = ({ data: { kind, bytes, w, h, set } }) => {
      PIXELS[kind](bytes, w, h, set);
      self.postMessage(bytes, [bytes.buffer]);
    };`;
  function inWorker(message) {
    return new Promise((resolve, reject) => {
      const url = URL.createObjectURL(new Blob([WORKER], { type: 'text/javascript' })), worker = new Worker(url);
      const end = (settle, value) => {
        worker.terminate();
        URL.revokeObjectURL(url);
        settle(value);
      };
      worker.onmessage = e => end(resolve, e.data);
      worker.onerror = e => end(reject, e);
      worker.postMessage(message, [message.bytes.buffer]);
    });
  }
  // The same beside the page: make finds it there once this is through. One at a time for each photo and kind.
  const jobs = new Map();
  function prepare(photo, kind, set) {
    const name = `${photo.uuid}|${kind}|${keyOf(kind, set)}`;
    if (has(photo, kind, set)) return Promise.resolve();
    if (!jobs.has(name)) jobs.set(name, work(photo, kind, set).catch(e => console.warn('sky photo:', e)).then(() => jobs.delete(name)));
    return jobs.get(name);
  }
  async function work(photo, kind, set) {
    if (photo.image.decode) await photo.image.decode();
    const { canvas, pen, data } = open(photo, kind, set);
    const bytes = await inWorker({ kind, bytes: data.data, w: canvas.width, h: canvas.height, set });
    if (has(photo, kind, set)) return; // (made on the page meanwhile)
    pen.putImageData(new ImageData(bytes, canvas.width), 0, 0);
    keep(photo, kind, set, canvas);
  }

  F1.R3SkyPhoto = { has, make, prepare, PIXELS }; // (PIXELS: for the tests)
})(typeof window !== 'undefined' ? window : globalThis);
