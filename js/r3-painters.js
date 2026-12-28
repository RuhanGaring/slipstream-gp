// Pictures of the circuit's surfaces that are drawn stone by stone and leaf by leaf, or reckoned point by point. Each takes
// the page 50 to 450 ms, and they are the same on every circuit and every start. So a worker draws them ahead while the menu
// comes up (ahead), and the circuit's build takes them ready made (pixels). Without a worker, or before it is through, the
// page draws them itself.
(function (G) {
  'use strict';
  const F1 = G.F1 = G.F1 || {};

  // Each painter draws on a canvas of its size and gives back its pixels, four bytes a point. In the worker they run from
  // their own text, so they use nothing but each other and what they are given.

  // Loose gravel for the spill over a trap's edges: stones (the trap's own pale tones, some darker, each with a shadow)
  // thick at v = 0 and thinning out to none at v = 1. 4 m along a repeat.
  function paintSpill(pen, w, h) {
    const r = shiftRandom(907), tones = ['#d9c8b6', '#cbb9a6', '#bfae9c', '#e4d6c4', '#a89886', '#8f8173'];
    for (let n = 0; n < 20000; n++) {
      const v = Math.pow(r(), 1.5), x = r() * w, y = v * 250, size = 1.3 + r() * r() * 3.8;
      if (r() < v * 0.9) continue;
      pen.fillStyle = 'rgba(40,32,24,0.35)';
      pen.beginPath();
      pen.ellipse(x + 0.6, y + 0.8, size, size * 0.75, 0, 0, 6.283);
      pen.fill();
      pen.fillStyle = tones[Math.floor(r() * tones.length)];
      pen.beginPath();
      pen.ellipse(x, y, size, size * (0.6 + r() * 0.4), r() * 3, 0, 6.283);
      pen.fill();
    }
    const data = pen.getImageData(0, 0, w, h).data;
    stoneUnderClear(data);
    return data;
  }
  // (stones a few pixels across: from a canvas, whose clear pixels are black, the mipmaps drew them dark. So the clear
  // pixels take the stones' own colour, alpha untouched)
  function stoneUnderClear(px) {
    const STONE = [203, 188, 170];
    for (let q = 0; q < px.length; q += 4) {
      if (px[q + 3] >= 250) continue;
      const a = px[q + 3] / 255;
      for (let c = 0; c < 3; c++) px[q + c] = Math.round(px[q + c] * a + STONE[c] * (1 - a));
    }
  }

  // The leaves of the modelled trees: broadleaf clumps (left half), conifer branches (right half), bark below
  function paintLeaves(pen, w, h) {
    const rnd = weylRandom(77);
    leafClump(pen, rnd);
    pen.save();
    pen.translate(512, 0);
    coniferBranch(pen, rnd);
    pen.restore();
    bark(pen, rnd, w);
    const data = pen.getImageData(0, 0, w, h).data;
    leafUnderClear(data, w, h);
    return data;
  }
  // a leaf clump as twigs, each a spray of small leaves, with sky between them (about half the card is leaf); an irregular
  // outline so no card edge reads as a circle
  function leafClump(pen, rnd) {
    for (let k = 0; k < 170; k++) {
      const a = rnd() * Math.PI * 2, r = Math.pow(rnd(), 0.62) * 205, tx = 256 + Math.cos(a) * r, ty = 256 + Math.sin(a) * r * 0.9;
      const da = a + (rnd() - 0.5) * 1.2, len = 30 + rnd() * 50;
      pen.strokeStyle = 'rgba(60,48,34,0.9)';
      pen.lineWidth = 2;
      stroke(pen, tx, ty, tx + Math.cos(da) * len, ty + Math.sin(da) * len);
      const leaves = 16 + Math.floor(rnd() * 10), depth = 0.62 + 0.38 * Math.min(1, r / 200);
      for (let j = 0; j < leaves; j++) leaf(pen, rnd, tx, ty, da, len, depth);
    }
  }
  function leaf(pen, rnd, tx, ty, da, len, depth) {
    const q = rnd(), px = tx + Math.cos(da) * len * q + (rnd() - 0.5) * 22, py = ty + Math.sin(da) * len * q + (rnd() - 0.5) * 22;
    const g = (0.7 + rnd() * 0.5) * depth, yellow = rnd() * 0.2;
    pen.fillStyle = 'rgb(' + Math.round((96 + yellow * 80) * g) + ',' + Math.round(128 * g) + ',' + Math.round(70 * g) + ')';
    pen.save();
    pen.translate(px, py);
    pen.rotate(rnd() * 6.3);
    pen.beginPath();
    pen.ellipse(0, 0, 6 + rnd() * 4, 3 + rnd() * 1.6, 0, 0, Math.PI * 2);
    pen.fill();
    pen.restore();
  }
  // a conifer branch, the stem along v (bottom to top), needles out to both sides
  function coniferBranch(pen, rnd) {
    for (let s = 0; s < 6; s++) {
      const sx = 256 + (s - 2.5) * 30 * (s % 2 ? 1 : -1) * 0.2, top = 20 + s * 6;
      pen.strokeStyle = 'rgb(70,52,36)';
      pen.lineWidth = 5;
      stroke(pen, 256, 500, sx, top);
      for (let k = 0; k < 900; k++) {
        const t = rnd(), py = 500 - t * (500 - top), px = 256 + (sx - 256) * t, side = rnd() < 0.5 ? -1 : 1;
        const reach = (1 - t * 0.55) * (170 + rnd() * 60) * (0.55 + 0.45 * Math.sin(t * 3.14)), g = 55 + rnd() * 45;
        pen.strokeStyle = `rgb(${Math.round(g * 0.5)},${Math.round(g * 0.9)},${Math.round(g * 0.42)})`;
        pen.lineWidth = 2 + rnd() * 1.5;
        stroke(pen, px, py, px + side * reach * (0.6 + rnd() * 0.4), py + 18 + rnd() * 30);
      }
    }
  }
  // grey-brown with vertical fissures (trunks and limbs are drawn with this part)
  function bark(pen, rnd, w) {
    pen.fillStyle = 'rgb(92,80,68)';
    pen.fillRect(0, 640, w, 128);
    for (let k = 0; k < 900; k++) {
      const px = rnd() * w, py = 640 + rnd() * 128, g = 50 + rnd() * 70;
      pen.strokeStyle = 'rgb(' + Math.round(g * 1.05) + ',' + Math.round(g * 0.92) + ',' + Math.round(g * 0.78) + ')';
      pen.lineWidth = 1 + rnd() * 3;
      stroke(pen, px, py, px + (rnd() - 0.5) * 6, py + 10 + rnd() * 40);
    }
  }
  function stroke(pen, x0, y0, x1, y1) {
    pen.beginPath();
    pen.moveTo(x0, y0);
    pen.lineTo(x1, y1);
    pen.stroke();
  }
  // the empty pixels take the colour of the leaves next to them (spread out a few times), so the filtered and mipmapped
  // edges blend to green, not to the canvas's black: no dark halo round a crown
  function leafUnderClear(d, w, h) {
    for (let pass = 0; pass < 6; pass++) spreadColour(d, w, h, 1 << pass);
    for (let i = 0; i < d.length; i += 4) {
      if (d[i + 3] === 1) d[i + 3] = 0;
      else if (d[i + 3] < 8 && !d[i] && !d[i + 1]) {
        d[i] = 70;
        d[i + 1] = 96;
        d[i + 2] = 48;
      }
    }
  }
  function spreadColour(d, w, h, far) {
    const src = new Uint8ClampedArray(d), beside = [[far, 0], [-far, 0], [0, far], [0, -far]];
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      if (src[i + 3] > 8) continue;
      let r = 0, g = 0, b = 0, n = 0;
      for (const [ox, oy] of beside) {
        const X = x + ox, Y = y + oy;
        if (X < 0 || Y < 0 || X >= w || Y >= h) continue;
        const j = (Y * w + X) * 4;
        if (src[j + 3] <= 8) continue;
        r += src[j];
        g += src[j + 1];
        b += src[j + 2];
        n++;
      }
      if (!n) continue;
      d[i] = r / n;
      d[i + 1] = g / n;
      d[i + 2] = b / n;
      d[i + 3] = 1;
    }
  }

  // The small waves on open water, as a normal map
  function paintWaves(pen, w, h) {
    const data = pen.createImageData(w, h).data;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const dx = wave(x + 1, y) - wave(x - 1, y), dy = wave(x, y + 1) - wave(x, y - 1), l = Math.hypot(dx, dy, 1), i = (y * w + x) * 4;
      data[i] = (-dx / l * 0.5 + 0.5) * 255;
      data[i + 1] = (-dy / l * 0.5 + 0.5) * 255;
      data[i + 2] = (1 / l * 0.5 + 0.5) * 255;
      data[i + 3] = 255;
    }
    return data;
  }
  function wave(x, y) {
    return Math.sin(x * 0.098 + y * 0.031) * 0.6 + Math.sin(x * 0.047 - y * 0.12) * 0.5
      + Math.sin((x + y) * 0.21) * 0.25 + Math.sin(x * 0.31 - y * 0.17) * 0.15;
  }

  // A palm's leaf, its midrib along the middle; the clear parts keep the leaf's green
  function paintPalm(pen, w, h) {
    const rnd = shiftRandom(5);
    pen.fillStyle = '#000000';
    pen.fillRect(0, 0, w, h);
    pen.strokeStyle = '#ffffff';
    pen.lineCap = 'round';
    for (let k = 0; k < 70; k++) {
      const t = k / 70, x = 6 + t * 240, l = 44 * (1 - t * 0.72) * (0.86 + rnd() * 0.2), side = k % 2 ? 1 : -1;
      // (wide enough that the leaflets close up into a blade with a toothed edge: single thin
      // leaflets against the sky were sharpened by the post stack into a purple stipple)
      pen.lineWidth = 7.4 * (1 - t * 0.4);
      stroke(pen, x, 48, x + l * 0.62, 48 + side * l);
    }
    pen.lineWidth = 5;
    stroke(pen, 0, 48, w, 48);
    const drawn = pen.getImageData(0, 0, w, h).data, d = new Uint8Array(w * h * 4);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      // leaflets a sunlit palm green, yellower along the midrib and toward the tip
      const i = (y * w + x) * 4, rib = Math.max(0, 1 - Math.abs(y - 48) / 5), v = 0.84 + 0.32 * rnd(), tip = x / w;
      d[i] = (62 + 26 * tip + 64 * rib) * v;
      d[i + 1] = (108 + 20 * tip + 30 * rib) * v;
      d[i + 2] = (42 + 8 * tip + 12 * rib) * v;
      d[i + 3] = drawn[i];
    }
    return d;
  }

  // What a tyre's damage shows (js/r3-tyre.js damageTex says what the four channels hold), 1.09 mm a point
  const DAMAGE_MM = 1.09;
  function paintDamage(pen, w, h) {
    const r = weylRandom(20261222), px = new Uint8Array(w * h * 4);
    const level = new Float32Array(w * h).fill(2), rough = new Float32Array(w * h);
    const fine = repeatNoise(r, w, h, 170, 85), middle = repeatNoise(r, w, h, 64, 32), broad = repeatNoise(r, w, h, 12, 6);
    for (let y = 0, k = 0; y < h; y++) for (let x = 0; x < w; x++, k++) {
      rough[k] = fine(x, y) * 0.55 + middle(x, y) * 0.45;
      px[k * 4 + 1] = 255 * Math.min(1, Math.max(0, 0.5 + (fine(x, y) * 0.5 + middle(x, y) * 0.3 + r() * 0.2 - 0.5) * 1.6));
      px[k * 4 + 3] = 255;
    }
    for (let c = 0; c < 105; c++) blister(r, w, h, rough, level);
    for (let c = 0; c < 5200; c++) tornRoll(r, w, h, broad, px);
    for (let k = 0; k < w * h; k++) px[k * 4] = Math.min(255, level[k] * 127.5);
    return px;
  }
  // value noise of gx by gy cells that repeats with the picture
  function repeatNoise(r, w, h, gx, gy) {
    const v = Float32Array.from({ length: gx * gy }, r), at = (p, q) => v[((q % gy + gy) % gy) * gx + (p % gx + gx) % gx];
    return (x, y) => {
      const fx = x / w * gx, fy = y / h * gy, i = Math.floor(fx), j = Math.floor(fy);
      const s = (fx - i) ** 2 * (3 - 2 * (fx - i)), t = (fy - j) ** 2 * (3 - 2 * (fy - j));
      return (at(i, j) * (1 - s) + at(i + 1, j) * s) * (1 - t) + (at(i, j + 1) * (1 - s) + at(i + 1, j + 1) * s) * t;
    };
  }
  // one blister with its torn edge: the damage at which each point of it opens
  function blister(r, w, h, rough, level) {
    const q = r(), R = (6 + 15 * q * q) / DAMAGE_MM, b = 0.04 + 0.74 * r(), cx = r() * w, cy = r() * h;
    const p1 = r() * 6.28, p2 = r() * 6.28, p3 = r() * 6.28, st = 0.8 + 0.45 * r(), m = Math.ceil(R * 1.9);
    for (let j = -m; j <= m; j++) for (let i = -m; i <= m; i++) {
      const x = (Math.floor(cx) + i + w * 2) % w, y = (Math.floor(cy) + j + h * 2) % h, k = y * w + x, a = Math.atan2(j, i);
      const edge = 1 + 0.09 * Math.sin(a * 2 + p1) + 0.06 * Math.sin(a * 3 + p2) + 0.04 * Math.sin(a * 7 + p3);
      const d = Math.hypot(i / st, j * st) / R * edge + (rough[k] - 0.5) * 0.3;
      const opens = d < 1 ? b + (1 - b) * Math.max(0, (d - 0.25) / 0.75) : 1 + (d - 1) * 1.3;
      if (opens < level[k]) level[k] = opens;
    }
  }
  // one roll of torn rubber across the tread
  function tornRoll(r, w, h, broad, px) {
    const cx = r() * w, cy = r() * h, long = (3 + 8 * r() * r()) / DAMAGE_MM, wide = 0.9 + 0.8 * r();
    const tilt = (r() - 0.5) * 0.5, bend = (r() - 0.5) * 0.03, high = 0.5 + 0.5 * r();
    const from = Math.min(0.95, Math.max(0.03, 0.15 + 0.55 * r() + 0.75 * (broad(cx, cy) - 0.5))), m = Math.ceil(wide * 2.2);
    for (let j = -Math.ceil(long); j <= long; j++) {
      const mx = cx + j * tilt + j * j * bend, x0 = Math.floor(mx), e = 1 - (j / (long + 1)) ** 2;
      for (let i = -m; i <= m; i++) {
        const v = 255 * (high * e * Math.exp(-(((x0 + i - mx) / wide) ** 2)));
        const k = ((Math.floor(cy) + j + h * 2) % h) * w + (x0 + i + w * 2) % w;
        if (v <= px[k * 4 + 2]) continue;
        px[k * 4 + 2] = v;
        px[k * 4 + 3] = 255 * from;
      }
    }
  }

  // The stones' specks (js/r3-shaders.js grainTex), one byte a point: w by h, then every smaller picture of it down to one
  // point, each with specks of its own at full contrast.
  function paintSpecks(pen, w) {
    let seed = 1234567;
    const next = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 4294967296;
    };
    const sizes = [];
    for (let n = w; n >= 1; n >>= 1) sizes.push(n);
    const all = new Uint8Array(sizes.reduce((sum, n) => sum + n * n, 0));
    let at = 0;
    for (const n of sizes) {
      specksOf(next, n, all.subarray(at, at + n * n));
      at += n * n;
    }
    return all;
  }
  function specksOf(next, n, out) {
    const a = new Float32Array(n * n), m = n - 1;
    for (let i = 0; i < a.length; i++) a[i] = next() + next() - 1;
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
      const beside = a[y * n + ((x + 1) & m)] + a[y * n + ((x - 1) & m)] + a[((y + 1) & m) * n + x] + a[((y - 1) & m) * n + x];
      out[y * n + x] = Math.max(0, Math.min(255, 127.5 + (n < 4 ? 0 : (a[y * n + x] + 0.35 * beside) * 103)));
    }
  }

  const PICTURES = {
    spill: { w: 512, h: 256, paint: paintSpill },
    leaves: { w: 1024, h: 768, paint: paintLeaves },
    waves: { w: 256, h: 256, paint: paintWaves },
    palm: { w: 256, h: 96, paint: paintPalm },
    tyreDamage: { w: 512, h: 256, paint: paintDamage },
    specks: { w: 1024, h: 1024, paint: paintSpecks },
  };
  const shiftRandom = F1.U.rng;
  function weylRandom(seed) {
    let s = seed >>> 0;
    return () => {
      s = (s + 0x6D2B79F5) >>> 0;
      let t = s;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  const HELPERS = [
    stoneUnderClear, leafClump, leaf, coniferBranch, bark, stroke, leafUnderClear, spreadColour, wave,
    repeatNoise, blister, tornRoll, specksOf,
  ];

  const done = new Map(); // a picture's name -> its pixels, once the worker has drawn it

  function source() {
    const sizes = Object.entries(PICTURES).map(([name, { w, h, paint }]) => `${name}: { w: ${w}, h: ${h}, paint: ${paint} }`);
    return `${HELPERS.join('\n')}
      const shiftRandom = ${shiftRandom}, weylRandom = ${weylRandom}, DAMAGE_MM = ${DAMAGE_MM}, PICTURES = { ${sizes.join(', ')} };
      for (const name in PICTURES) {
        const { w, h, paint } = PICTURES[name], pixels = paint(new OffscreenCanvas(w, h).getContext('2d'), w, h);
        self.postMessage({ name, pixels }, [pixels.buffer]);
      }`;
  }
  // All of them, drawn beside the page
  function ahead() {
    if (typeof OffscreenCanvas === 'undefined') return;
    const url = URL.createObjectURL(new Blob([source()], { type: 'text/javascript' })), worker = new Worker(url);
    let left = Object.keys(PICTURES).length;
    const end = () => {
      worker.terminate();
      URL.revokeObjectURL(url);
    };
    worker.onmessage = ({ data: { name, pixels } }) => {
      done.set(name, pixels);
      if (--left === 0) end();
    };
    worker.onerror = end;
  }

  // A picture's pixels: the worker's, or drawn here and now
  function pixels(name) {
    if (done.has(name)) return done.get(name);
    const { w, h, paint } = PICTURES[name], canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    done.set(name, paint(canvas.getContext('2d'), w, h));
    return done.get(name);
  }

  F1.R3Painters = { ahead, pixels, weylRandom, PICTURES };
})(typeof window !== 'undefined' ? window : globalThis);
