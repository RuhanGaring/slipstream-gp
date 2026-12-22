// Studio: a team's own hall at night. A dark floor runs into a wall, and three painted stripes come from the front
// corner across the floor, turn up the wall and leave at the top: two in the chosen team's colours and one white. The
// car stands on them. Everything the player picks is a paint job; the interface itself stays white on navy.
//
// The hall is a real room: a floor and a wall in metres, seen by the same camera as the showroom's car
// (js/r3-showroom.js), so paint, car, shade and lettering share one perspective. It is drawn in 2D: flat colours
// first, the paint on them, then the room's light over both, so the paint is lit as the floor it lies on.
(function (G) {
  'use strict';
  const F1 = G.F1, Skin = F1.Skin, doc = document;
  const clamp = (v, a, b) => (v < a ? a : v > b ? b : v), mix = (a, b, t) => a + (b - a) * t;
  const smooth = (a, b, x) => { x = clamp((x - a) / (b - a), 0, 1); return x * x * (3 - 2 * x); };

  // ================= the paint =================
  // Two colours for each team, mixed as paint is: a black, navy or white livery gets a tone that shows on a dark
  // floor and stays apart from the white stripe beside it. (none: before a team is chosen)
  const PAINT = {
    none: ['#b23a2e', '#2f6f7c'],
    vanta: ['#c39a4c', '#6b655b'], ferro: ['#c3202c', '#6e1a24'], meridian: ['#17a396', '#8b9da3'], halcyon: ['#ee7a14', '#35566f'],
    norrland: ['#1f7f5c', '#b08d42'], solenne: ['#2456c4', '#3fa3dc'], kodiak: ['#2b48b8', '#cf2a33'], tessera: ['#6b3bc0', '#c469e6'],
    brightwater: ['#c41f30', '#7d8794'], aurex: ['#e4472a', '#97a0ac'],
  };
  const WHITE = '#e9edf3';
  const rgb = h => { const n = parseInt(h.slice(1), 16); return [n >> 16, (n >> 8) & 255, n & 255]; };
  const hex = c => '#' + c.map(v => Math.round(clamp(v, 0, 255)).toString(16).padStart(2, '0')).join('');
  const lum = h => { const c = rgb(h).map(v => { v /= 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }); return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]; };
  // (a team that is not in the table: its own two colours, brought into the range paint has here)
  function asPaint(h) {
    let c = rgb(h), k = 0;
    while (lum(hex(c)) < 0.10 && k++ < 40) c = c.map(v => v + (255 - v) * 0.05 + 2);
    while (lum(hex(c)) > 0.42 && k++ < 80) c = c.map(v => v * 0.96);
    return hex(c);
  }
  const paintOf = t => (!t ? PAINT.none : PAINT[t.id] || (PAINT[t.id] = [asPaint(t.base), asPaint(t.accent)]));

  // ================= the hall =================
  // The camera: pos, at (metres, the car at the origin with its nose along +x), fov, shift: as the showroom has it.
  // The hall is laid out on it: u to the right along the wall, y up, d from the car toward the camera; the wall
  // stands at d = -WALL.
  const WALL = 5.2;
  function lens(v, w, h) {
    const [px, py, pz] = v.pos, [ax, ay, az] = v.at;
    let fx = ax - px, fy = ay - py, fz = az - pz; const fl = Math.hypot(fx, fy, fz); fx /= fl; fy /= fl; fz /= fl;
    let rx = -fz, rz = fx; const rl = Math.hypot(rx, rz); rx /= rl; rz /= rl;            // right, level
    const ux = -rz * fy, uy = rz * fx - rx * fz, uz = rx * fy;                              // up
    const cl = Math.hypot(px, pz) || 1, cx = px / cl, cz = pz / cl;                        // from the car to the camera, level
    const T = Math.tan(v.fov * Math.PI / 360), sh = v.shift || [0, 0];
    const world = (u, y, d) => [rx * u + cx * d, y, rz * u + cz * d];
    const at = (X, Y, Z) => { const a = X - px, b = Y - py, c = Z - pz, z = a * fx + b * fy + c * fz; return [w * (0.5 + sh[0]) + (a * rx + c * rz) / (z * T) * h / 2, h * (0.5 + sh[1]) - (a * ux + b * uy + c * uz) / (z * T) * h / 2, z]; };
    return {
      w, h, at, p: (u, y, d) => { const q = world(u, y, d); return at(q[0], q[1], q[2]); },
      // where the ray through a point of the picture lands: [on the wall?, u, y, d]
      hit(sx, sy) {
        const X = (sx - w * (0.5 + sh[0])) * 2 / h * T, Y = (h * (0.5 + sh[1]) - sy) * 2 / h * T;
        const dx = fx + rx * X + ux * Y, dy = fy + uy * Y, dz = fz + rz * X + uz * Y;
        const du = dx * rx + dz * rz, dd = dx * cx + dz * cz, u0 = px * rx + pz * rz, d0 = px * cx + pz * cz;
        const tw = dd < 0 ? (-WALL - d0) / dd : Infinity, tf = dy < 0 ? -py / dy : Infinity;
        return tf < tw ? [false, u0 + du * tf, 0, d0 + dd * tf] : [true, u0 + du * tw, py + dy * tw, -WALL];
      },
    };
  }
  // Where the stripes run: u at the foot of the wall for the first stripe's left edge, how far they lean on the floor
  // (u per metre toward the camera) and on the wall (u per metre up), and their widths.
  const RUN = { u: 2.0, floor: -0.68, wall: 0.40, k: 1 };
  const BANDS = [[0, 0.74], [0.93, 1.67], [1.86, 2.04]];
  const NEAR = 9.4, HIGH = 7.5;
  // one stripe, painted from t0 to t1 of its way (0 the front corner, 1 off the top of the wall)
  function band(g, L, run, n, t0, t1) {
    const [a, b] = BANDS[n], k = run.k, e = [run.u + a * k, run.u + b * k], F = 0.62; // (the floor's share of the way as the eye has it)
    const put = P => { g.beginPath(); P.forEach((q, i) => (i ? g.lineTo(q[0], q[1]) : g.moveTo(q[0], q[1]))); g.closePath(); g.fill(); };
    // (depth is even along the picture, not along the floor: the near half would be over in a blink)
    const dep = t => { const z = 1 / mix(1 / 1.6, 1 / (WALL + NEAR + 1.6), clamp(t / F, 0, 1)); return NEAR - (z - 1.6); };
    if (t0 < F) { const d0 = dep(t0), d1 = t1 >= F ? -WALL : dep(t1), x = (q, d) => L.p(q + run.floor * (d + WALL), 0, d); put([x(e[0], d0), x(e[1], d0), x(e[1], d1), x(e[0], d1)]); }
    if (t1 > F) { const y0 = Math.max(0, (t0 - F) / (1 - F)) * HIGH, y1 = (t1 - F) / (1 - F) * HIGH, x = (q, y) => L.p(q + run.wall * y, y, -WALL); put([x(e[0], y0), x(e[1], y0), x(e[1], y1), x(e[0], y1)]); }
  }

  const FLOOR = '#474f66', SIDE = '#3b4258';
  // smooth noise over the floor and the wall: it is concrete, not a gradient
  const rnd = (a, b) => { const s = Math.sin(a * 127.1 + b * 311.7) * 43758.5453; return s - Math.floor(s); };
  const cloud = (x, y) => { const i = Math.floor(x), j = Math.floor(y), a = smooth(0, 1, x - i), b = smooth(0, 1, y - j); return mix(mix(rnd(i, j), rnd(i + 1, j), a), mix(rnd(i, j + 1), rnd(i + 1, j + 1), a), b); };
  // the room's light, worked out at a small size: [0 to 1], warm nowhere, coldest far from the lamps
  function lightAt(o, wall, u, y, d) {
    let k;
    if (wall) k = 0.17 + 0.66 * smooth(0.1, 4.0, y) * (0.35 + 0.65 * Math.exp(-((u - o.lu) ** 2) / 34)) + 0.10 * smooth(3.5, 8, y);
    else {
      const w = d + WALL; // metres from the wall
      k = 0.10 + 0.50 * smooth(0.2, 6.0, w) * (0.45 + 0.55 * Math.exp(-(u * u) / 30)) + 0.42 * Math.exp(-(u * u) / 9 - ((d - 0.6) ** 2) / 9);
      k *= 1 - 0.25 * smooth(4, 9, d);
      if (o.even) k = Math.max(k, 0.52); // (a circuit lies all over this floor: its far end must read too)
    }
    return k * (0.93 + 0.14 * cloud(u * 0.7 + 40, (wall ? y : d) * 0.7 + 9)) * (0.97 + 0.06 * cloud(u * 3 + 7, (wall ? y : d) * 3));
  }
  function lightMap(L, o) {
    const W = 240, H = Math.max(2, Math.round(W * L.h / L.w)), c = doc.createElement('canvas'); c.width = W; c.height = H;
    const g = c.getContext('2d'), im = g.createImageData(W, H), q = im.data;
    for (let j = 0, n = 0; j < H; j++) for (let i = 0; i < W; i++, n += 4) {
      const sx = (i + 0.5) / W * L.w, sy = (j + 0.5) / H * L.h, t = L.hit(sx, sy);
      let k = lightAt(o, t[0], t[1], t[2], t[3]);
      const vx = i / W - 0.5, vy = j / H - 0.5; k *= 1 - 0.55 * (vx * vx + vy * vy);
      k *= o.level == null ? 1 : o.level;
      const cold = 0.08 * (1 - Math.min(1, k * 1.6)); // (what little light the far corners get is blue)
      q[n] = 255 * clamp(k * (0.97 - cold), 0, 1); q[n + 1] = 255 * clamp(k, 0, 1); q[n + 2] = 255 * clamp(k * (1.06 + cold), 0, 1); q[n + 3] = 255;
    }
    g.putImageData(im, 0, 0);
    return c;
  }
  let grain = null;
  function grainTile() {
    if (grain) return grain;
    const c = doc.createElement('canvas'); c.width = c.height = 256; const g = c.getContext('2d'), im = g.createImageData(256, 256);
    for (let i = 0; i < im.data.length; i += 4) { const v = Math.random(); im.data[i] = im.data[i + 1] = im.data[i + 2] = v < 0.5 ? 0 : 255; im.data[i + 3] = 2 + 9 * Math.abs(v - 0.5); }
    g.putImageData(im, 0, 0); return (grain = c);
  }
  // Lettering on the wall: painted before the stripes, so they run over it. A size and a place in metres.
  function sign(g, L, s) {
    const a = L.p(s.u, s.y, -WALL), b = L.p(s.u + 1, s.y, -WALL), c = L.p(s.u, s.y + 1, -WALL);
    g.save(); g.setTransform(b[0] - a[0], b[1] - a[1], a[0] - c[0], a[1] - c[1], a[0], a[1]);
    g.font = `${s.weight || 800} 100px "Exo 2"`; g.textAlign = s.align || 'left'; g.textBaseline = 'alphabetic';
    if ('letterSpacing' in g) g.letterSpacing = '-2px';
    const k = Math.min(s.size / 100, s.wide ? s.wide / Math.max(1, g.measureText(s.text).width) : 1); g.scale(k, k);
    g.fillStyle = s.color || '#6a748e'; g.globalAlpha = s.alpha == null ? 1 : s.alpha; g.fillText(s.text, 0, 0); g.restore();
  }
  // The whole picture. o: view, paint [a, b], from [a, b] (what the new paint runs over), t (0 to 1: how far it has run),
  // run (the stripes' way), sign, level, and extra(g, L): more paint on the floor (the circuit)
  const lights = new Map();
  function hall(g, w, h, o) {
    const L = lens(o.view, w, h), run = o.run === null ? null : Object.assign({}, RUN, o.run), fold = L.p(0, 0, -WALL)[1];
    g.setTransform(1, 0, 0, 1, 0, 0); g.globalAlpha = 1; g.globalCompositeOperation = 'source-over'; g.imageSmoothingEnabled = true; g.imageSmoothingQuality = 'high';
    g.fillStyle = SIDE; g.fillRect(0, 0, w, h);
    g.fillStyle = FLOOR; g.fillRect(0, fold, w, h - fold);
    // the joints: slabs of 3 metres on the floor, panels on the wall
    const line = (a, b) => { g.beginPath(); g.moveTo(a[0], a[1]); g.lineTo(b[0], b[1]); g.stroke(); };
    const joints = () => {
      g.lineWidth = Math.max(1, h / 1080);
      g.strokeStyle = 'rgba(4,6,14,.34)';
      for (let u = -13.5; u <= 13.5; u += 3) line(L.p(u, 0, -WALL), L.p(u, 0, NEAR));
      for (let d = -WALL + 3; d < 8; d += 3) line(L.p(-14, 0, d), L.p(14, 0, d));
      g.strokeStyle = 'rgba(4,6,14,.26)';
      for (let u = -15; u <= 15; u += 3) line(L.p(u, 0, -WALL), L.p(u, HIGH, -WALL));
      for (const y of [2.4, 4.8]) line(L.p(-16, y, -WALL), L.p(16, y, -WALL));
    };
    if (o.sign) for (const s of [].concat(o.sign)) sign(g, L, s);
    if (run) {
      const c = o.paint.concat(WHITE), was = o.from && o.from.concat(WHITE), t = o.t == null ? 1 : o.t;
      for (let n = 0; n < 3; n++) {
        // (one after another: each starts a fifth of the way behind the last)
        const p = o.parts ? o.parts[n] : clamp((t * 1.44 - n * 0.22), 0, 1), e = 1 - (1 - p) ** 2;
        if (was && e < 1) { g.fillStyle = was[n]; band(g, L, run, n, 0, 1); }
        if (e > 0) { g.fillStyle = c[n]; band(g, L, run, n, 0, e); }
      }
    }
    if (o.extra) { g.save(); o.extra(g, L); g.restore(); g.globalAlpha = 1; g.globalCompositeOperation = 'source-over'; }
    joints();
    // the light
    const key = [w, h, o.view.pos, o.view.at, o.view.fov, o.view.shift, o.level, o.even, o.lu].join();
    let lm = lights.get(key);
    if (!lm) { if (lights.size > 5) lights.delete(lights.keys().next().value); lights.set(key, lm = lightMap(L, { lu: o.lu == null ? 1.5 : o.lu, level: o.level, even: o.even })); }
    g.globalCompositeOperation = 'multiply'; g.drawImage(lm, 0, 0, w, h);
    // the floor is polished a little: it gives back the paint on the wall, soft and short
    if (run && fold < h) {
      const s = 1 / 24, m = mirror(Math.ceil(w * s), Math.ceil(h * s)), q = m.getContext('2d'), M = lens(o.view, m.width, m.height), c = o.paint.concat(WHITE);
      q.setTransform(1, 0, 0, 1, 0, 0); q.clearRect(0, 0, m.width, m.height);
      const t = o.t == null ? 1 : o.t;
      if (!o.parts) for (let n = 0; n < 3; n++) {
        const [a, b] = BANDS[n], e = [run.u + a * run.k, run.u + b * run.k], top = 1.7, p = clamp((t * 1.44 - n * 0.22 - 0.6) / 0.4, 0, 1);
        if (p <= 0) continue;
        const x = (u, y) => M.p(u + run.wall * y, -y, -WALL), P = [x(e[0], 0), x(e[1], 0), x(e[1], top), x(e[0], top)], G1 = q.createLinearGradient(0, P[0][1], 0, P[2][1]), C = rgb(c[n]);
        G1.addColorStop(0, `rgba(${C},${0.15 * p})`); G1.addColorStop(1, `rgba(${C},0)`);
        q.fillStyle = G1; q.beginPath(); P.forEach((z, i) => (i ? q.lineTo(z[0], z[1]) : q.moveTo(z[0], z[1]))); q.closePath(); q.fill();
      }
      g.globalCompositeOperation = 'lighter'; g.drawImage(m, 0, 0, w, h);
    }
    g.globalCompositeOperation = 'source-over';
    g.fillStyle = g.createPattern(grainTile(), 'repeat'); g.fillRect(0, 0, w, h);
    return L;
  }
  let mir = null;
  const mirror = (w, h) => { if (!mir) mir = doc.createElement('canvas'); if (mir.width !== w || mir.height !== h) { mir.width = w; mir.height = h; } return mir; };

  // a photograph of a car (assets/ui/cars), stood in the hall where the live one would stand. The pictures share one
  // frame: taken from FRONT, cut to CUT (its corner in the uncut picture of 1640 by 760)
  const FRONT = { pos: [6.9, 1.75, 7.6], at: [0.3, 0.38, 0.1], fov: 18.6 };

  const CUT = [241, 180];
  function stand(g, L, v, img, alpha) {
    const s = (L.h / 2 / Math.tan(v.fov * Math.PI / 360)) / (380 / Math.tan(FRONT.fov * Math.PI / 360)), sh = v.shift || [0, 0];
    const x = L.w * (0.5 + sh[0]) + (CUT[0] - 820) * s, y = L.h * (0.5 + sh[1]) + (CUT[1] - 380) * s, w = img.naturalWidth * s, h = img.naturalHeight * s;
    g.save(); g.beginPath(); g.rect(0, 0, L.w, L.h); g.clip();
    g.globalAlpha = alpha == null ? 1 : alpha; g.drawImage(img, x, y, w, h); g.restore();
  }
  // What the car's weight does to the floor: shade under it, and a dark contact where each tyre stands. Drawn small and
  // laid over large, which is all the softness it needs. (metres in the car's own frame, its nose along +x)
  let sml = null;
  function contact(g, L) {
    const lay = (n, k, list) => {
      const w = Math.ceil(L.w / n), h = Math.ceil(L.h / n); if (!sml) sml = doc.createElement('canvas'); sml.width = w; sml.height = h;
      const q = sml.getContext('2d'); q.fillStyle = '#04060c';
      for (const [x0, x1, z0, z1, a] of list) { q.globalAlpha = a; q.beginPath(); [[x0, z0], [x1, z0], [x1, z1], [x0, z1]].forEach(([x, z], i) => { const p = L.at(x, 0, z); i ? q.lineTo(p[0] / n, p[1] / n) : q.moveTo(p[0] / n, p[1] / n); }); q.closePath(); q.fill(); }
      g.globalAlpha = k; g.drawImage(sml, 0, 0, w * n, h * n); g.globalAlpha = 1;
    };
    const s = L.w / 1920, T4 = [[2.07, 0.80], [2.07, -0.80], [-1.33, 0.76], [-1.33, -0.76]];
    lay(Math.max(12, Math.round(26 * s)), 0.9, [[-2.5, 2.95, -0.95, 0.95, 0.5], [-1.7, 1.5, -0.8, 0.8, 0.6], [1.9, 3.1, -0.95, 0.95, 0.45]]);
    lay(Math.max(4, Math.round(9 * s)), 1, T4.map(([x, z]) => [x - 0.34, x + 0.30, z - 0.24, z + 0.24, 0.85]));
    lay(Math.max(2, Math.round(4 * s)), 1, T4.map(([x, z]) => [x - 0.17, x + 0.15, z - 0.19, z + 0.19, 0.9]));
  }

  // A circuit painted on the floor: drawn flat, as from above, then laid down line by line (a line of the picture is a
  // line on the floor, so this is true perspective). F: the flat picture, over u0 to u1 and d0 to d1 metres.
  function lay(g, L, F, u0, u1, d0, d1) {
    const top = Math.max(0, Math.ceil(L.p(0, 0, d0)[1])), ku = F.width / (u1 - u0), kd = F.height / (d1 - d0);
    let last = null;
    for (let y = L.h - 1; y >= top; y--) {
      const a = L.hit(0, y + 0.5), b = L.hit(L.w, y + 0.5); if (a[0]) break;
      const d = a[3], sy = (d - d0) * kd, sh = last == null ? 1 : Math.max(1, last - sy); last = sy;
      if (sy < 0 || sy >= F.height) continue;
      const x0 = Math.max(0, (u0 - a[1]) / (b[1] - a[1]) * L.w), x1 = Math.min(L.w, (u1 - a[1]) / (b[1] - a[1]) * L.w); if (x1 <= x0) continue;
      const s0 = (a[1] + (b[1] - a[1]) * x0 / L.w - u0) * ku, s1 = (a[1] + (b[1] - a[1]) * x1 / L.w - u0) * ku;
      g.drawImage(F, s0, sy, s1 - s0, Math.min(sh, F.height - sy), x0, y, x1 - x0, 1);
    }
  }

  // ================= the hall behind the menus =================
  const D = () => F1.Data, T = () => F1.Tracks, $ = (s, e) => (e || doc).querySelector(s), $$ = (s, e) => [...(e || doc).querySelectorAll(s)];
  const h = Skin.h, icon = Skin.icon, esc = Skin.esc;
  const rem = () => parseFloat(getComputedStyle(doc.documentElement).fontSize) || 10;
  // the car's place on the picture: centre and width as shares of the screen, and how low its wheels stand
  function camera(w, hh, cx, wide, foot) {
    const tan = 0.2373 * hh / (wide * w), fov = clamp(2 * Math.atan(tan) * 180 / Math.PI, 12, 75);
    return { pos: FRONT.pos, at: FRONT.at, fov, shift: [cx - 0.5 - 0.066 / 0.578 * wide, foot - 0.627 + (tan - 0.2309) * -0.13] };
  }
  const phone = () => doc.body.classList.contains('compact');
  // One camera for nearly every screen, so the hall stands still while the desk in front of it changes. at: where the
  // lettering on the wall goes: left, right (or the first stripe, if that comes first), base line, height, in shares
  const DESK = /^(settings|gfxadv|setup|carsetup|wheel|wheelcal|wheelmap|keys|controls|mode|welcome)$/, TABLE = /^(results|standings|quali|ttend|offers)$/, FLOOR_MAP = /^(track|gen|genSaved|loading)$/;
  function sceneOf(name, w, hh) {
    const p = phone(), up = hh > w;
    const s = { view: p ? (up ? camera(w, hh, 0.5, 0.9, /^(team|driver)$/.test(name) ? 0.385 : 0.36) : camera(w, hh, 0.72, 0.5, 0.60)) : camera(w, hh, 0.633, 0.575, name === 'team' ? 0.755 : 0.72), level: 1, car: true, sign: 'team', at: up ? [0.05, 0.95, 0.142, 0.062] : [0.325, 0.95, 0.385, 0.235] };
    if (p) { s.sign = TABLE.test(name) ? 'wall' : 'team'; if (up) s.run = { u: 2.9 }; else s.at = [0.46, 0.95, 0.34, 0.16]; if (!/^(title|main|team|driver)$/.test(name) && !TABLE.test(name)) { s.car = false; s.sign = ''; s.level = 0.8; } if (!up && (name === 'main' || TABLE.test(name))) { s.car = false; s.sign = ''; } }
    if (name === 'title') { s.view = up ? camera(w, hh, 0.5, 0.96, 0.66) : camera(w, hh, 0.60, 0.56, p ? 0.72 : 0.80); s.sign = 'game'; s.at = up ? [0.05, 0.95, 0.385, 0.2] : [0.05, 0.955, 0.385, 0.30]; s.run = { u: up ? 2.9 : 3.1 }; }
    else if (name === 'driver') s.sign = 'number';
    else if (/^(wheelmap|wheel)$/.test(name) && !p && !st.wall) { s.car = false; s.sign = ''; s.run = { u: 2.5 }; }
    else if (/^wheel/.test(name) && !p) { s.view = camera(w, hh, 0.765, 0.40, 0.70); s.car = false; s.sign = 'wall'; s.at = [0.555, 0.95, 0.40, 0.22]; s.run = { u: 2.5 }; }
    else if (DESK.test(name) && !p) { const high = /^(carsetup|controls|wheel)$/.test(name); s.view = camera(w, hh, 0.765, high ? 0.37 : 0.40, high ? 0.572 : 0.70); s.sign = 'wall'; s.at = high ? [0.555, 0.95, 0.31, 0.165] : [0.555, 0.95, 0.40, 0.22]; s.run = { u: 2.5 }; }
    else if (name === 'offers' && !p) { s.view = camera(w, hh, 0.63, 0.55, 0.60); s.sign = 'wall'; s.at = [0.05, 0.95, 0.335, 0.215]; s.run = { u: 1.9 }; }
    else if (name === 'profile') { s.car = false; s.sign = ''; }
    else if (TABLE.test(name) && !p) { s.view = camera(w, hh, 0.245, 0.40, 0.60); s.sign = 'wall'; s.at = [0.05, 0.5, 0.335, 0.2]; s.run = { u: 1.1, wall: 0.55, floor: -0.62 }; s.lu = 0; }
    else if (FLOOR_MAP.test(name) && !(p && name !== 'loading' && (up || name !== 'track'))) { s.car = false; s.sign = 'wall'; s.lap = true; s.level = 1.12; s.even = true; s.at = up ? [0.05, 0.95, 0.12, 0.05] : [0.325, 0.95, 0.205, 0.075]; s.free = true;
      s.view = up ? { pos: [9.4, 14.6, 10.3], at: [0, 0, 0], fov: 60, shift: [0, 0.1] } : p ? { pos: [7.4, 11.6, 8.1], at: [0, 0, 0], fov: name === 'track' ? 52 : 40, shift: name === 'track' ? [0.17, -0.125] : [0.2, -0.05] } : { pos: [7.4, 11.6, 8.1], at: [0, 0, 0], fov: 37, shift: [name === 'genSaved' ? 0.245 : name === 'gen' && F1.GenMenu ? 0.17 : 0.135, name === 'loading' ? 0 : -0.075] }; }
    return s;
  }
  const st = { cv: null, g: null, own: null, kind: null, screen: '', team: null, was: null, turn: false, t: 1, at: 0, driver: 0, img: new Map(), raf: 0, p: 0, wall: '', lap: null, flat: null };
  const teamAt = k => (k == null ? null : D().TEAMS[k] || null);
  // whose hall it is: the team being looked at, else the season under way, else the last race's
  function homeTeam() {
    const G1 = F1.Game, c = G1.champSaved && (G1.champSaved('career') || G1.champSaved('champ')), l = G1.lastRun && G1.lastRun();
    return teamAt(c && c.flow && c.flow.team != null ? c.flow.team : l ? l.team : null);
  }
  function teamFor(name) {
    const f = F1.Game.flow || {};
    if (name === 'team') return teamAt(f.teamFocus != null ? f.teamFocus : f.team || 0);
    if (/^(driver|setup|carsetup|pause|ttend|results|standings|offers|quali|loading)$/.test(name) && f.team != null) return teamAt(f.team);
    return homeTeam();
  }
  function vars(t) { const p = paintOf(t), r = doc.documentElement.style; r.setProperty('--pa', p[0]); r.setProperty('--pb', p[1]); }
  function photo(t) {
    const k = t ? t.id : 'vanta';
    let i = st.img.get(k);
    if (!i) { i = new Image(); i.src = Skin.car(k, 'front34'); i.decode().then(() => { i.ok = true; draw(); }, () => {}); st.img.set(k, i); }
    return i;
  }
  const first = t => t.name.split(' ')[0];
  const ruler = doc.createElement('canvas').getContext('2d');
  const wideOf = (text, weight) => { ruler.font = `${weight || 800} 100px "Exo 2"`; if ('letterSpacing' in ruler) ruler.letterSpacing = '-2px'; return ruler.measureText(text).width / 100; };
  // the lettering: every letter whole, between the left edge and the first stripe
  function signs(s, L, team) {
    if (!s.sign) return [];
    const w = L.w, hh = L.h, run = Object.assign({}, RUN, s.run), [x0, x1, base, high] = s.at;
    let text = s.sign === 'game' ? 'SLIPSTREAM' : s.sign === 'number' && team ? String(team.drivers[st.driver || 0][3]) : s.sign === 'wall' ? st.wall || (s.lap ? '' : team ? first(team).toUpperCase() : '') : team ? first(team).toUpperCase() : 'SLIPSTREAM';
    if (!text) return [];
    const a = L.hit(x0 * w, base * hh), stripe = L.p(run.u + run.wall * a[2], a[2], -WALL)[0] + 0.006 * w, end = L.hit(s.free ? x1 * w : Math.min(x1 * w, stripe), base * hh)[1];
    const up = L.hit(x0 * w, (base - high) * hh)[2] - a[2], wide = end - a[1], color = s.sign === 'team' ? '#6a748e' : s.sign === 'game' ? '#97a2bd' : '#8e99b4';
    // (a long one with a space in it stands in two lines, if that makes it larger)
    const cap = (t, n) => Math.min(up / (n > 1 ? 2.25 : 1) / 0.7, wide / wideOf(t)), cut = [];
    const words = text.split(' ');
    for (let i = 1; i < words.length; i++) cut.push([words.slice(0, i).join(' '), words.slice(i).join(' ')]);
    let best = [[text], cap(text, 1)];
    for (const c of cut) { const z = Math.min(cap(c[0], 2), cap(c[1], 2)); if (z > best[1] * 1.08) best = [c, z]; }
    const z = best[1];
    return best[0].map((t, i, A) => ({ text: t, u: a[1], y: a[2] + (A.length - 1 - i) * z * 0.7 * 1.25, size: z, color, weight: 800 }));
  }
  function paintHall(g, w, hh, team, o) {
    const s = sceneOf(st.screen, w, hh), L0 = lens(s.view, w, hh), circuit = s.lap && st.lap;
    const L = hall(g, w, hh, Object.assign({ view: s.view, paint: paintOf(team), from: st.turn ? paintOf(st.was) : null, t: st.t, sign: signs(s, L0, team), level: s.level, even: s.even, lu: s.lu, extra: circuit ? (g2, L1) => floorLap(g2, L1, st.lap) : null, run: s.lap ? null : s.run }, o));
    if (s.car && !(o && o.empty)) contact(g, L);
    return { s, L };
  }
  // the circuit on the floor (while it loads: all of it in old paint, and the fresh paint running round it)
  function floorLap(g, L, id) {
    const tr = typeof id === 'string' ? peek(id) : id, load = st.screen === 'loading', run = load ? st.p : 1, base = (tr.id || id) + paintOf(st.team).join();
    const flat = (n, part) => {
      const F = st[n] || (st[n] = doc.createElement('canvas')), key = base + load + part.toFixed(2); if (F.key === key) return F;
      const q = F.getContext('2d'), M = 120; F.width = 11 * M; F.height = 9.2 * M; F.key = key;
      try { lapLines(q, tr, [0.8 * M, 0.75 * M, 9.4 * M, 7.6 * M], { w: 0.18 * M, corners: !load, part }); } catch (x) { F.key = ''; return null; }
      return F;
    };
    const all = flat('flat', 1), now = load && run < 1 ? flat('wet', Math.max(0.004, run)) : null;
    if (!all) return;
    if (load && run < 1) g.globalAlpha = 0.38;
    lay(g, L, all, -5.5, 5.5, -4.6, 4.6); g.globalAlpha = 1;
    if (now) lay(g, L, now, -5.5, 5.5, -4.6, 4.6);
  }
  function draw() {
    if (!st.raf) st.raf = requestAnimationFrame(now => { st.raf = 0; frame(now); });
  }
  function picture(cv, load) {
    const d = Math.min(1.5, G.devicePixelRatio || 1), w = Math.round(innerWidth * d), hh = Math.round(innerHeight * d), g = cv._g || (cv._g = cv.getContext('2d'));
    if (cv.width !== w || cv.height !== hh) { cv.width = w; cv.height = hh; }
    const lone = load && !st.lap; // (loading without a circuit to paint yet: the three stripes run instead)
    const { s, L } = paintHall(g, w, hh, st.team, lone ? { view: sceneOf('', w, hh).view, run: {}, t: 1, from: null, parts: runs(st.p || 0), sign: [], empty: true } : photo(st.team).ok ? null : { empty: true });
    if (!s.car || load) return;
    const a = photo(st.team), b = st.turn && st.t < 1 ? photo(st.was) : null, k = smooth(0.25, 0.8, st.t);
    if (b && b.ok) stand(g, L, s.view, b, 1 - k);
    if (a.ok) stand(g, L, s.view, a, b ? k : 1);
  }
  function frame(now) {
    if (st.t < 1) st.t = Skin.still() ? 1 : clamp((now - st.at) / 350, 0, 1);
    if (st.own && !st.own.isConnected && st.own.parentNode == null) st.own = null;
    if (st.own) picture(st.own);
    else if (st.kind === 'show') { if (F1.R3Show) F1.R3Show.repaint(); } else if (st.cv && (st.kind === 'menu' || st.kind === 'load')) picture(st.cv, st.kind === 'load');
    if (st.t < 1) draw(); else { st.was = null; st.turn = false; }
  }
  // loading: the three run one after another with what is loaded
  const runs = p => [clamp(p * 1.5, 0, 1), clamp(p * 1.5 - 0.25, 0, 1), clamp(p * 1.5 - 0.5, 0, 1)];
  function setTeam(t) {
    if (t === st.team) return;
    vars(t);
    if (st.kind || st.own) { st.was = st.team; st.turn = true; st.t = 0; st.at = performance.now(); }
    st.team = t; draw();
  }
  // what the wall says (a value, a place, a circuit)
  function wall(text) { text = String(text == null ? '' : text).toUpperCase().trim(); if (text === st.wall) return; st.wall = text; draw(); }
  const bg = {
    mount(host) { st.cv = h('canvas'); st.kind = null; host.appendChild(st.cv); addEventListener('resize', draw); if (doc.fonts) doc.fonts.load('800 20px "Exo 2"').then(draw); },
    unmount() { removeEventListener('resize', draw); cancelAnimationFrame(st.raf); st.raf = 0; st.cv = st.own = null; st.kind = null; lights.clear(); },
    screen(name) { draw(); },
    set(kind) { st.kind = kind; st.p = 0; if (st.cv) st.cv.style.display = kind === 'show' ? 'none' : ''; if (!kind && st.cv) setTimeout(() => { if (!st.kind && st.cv) { st.cv.width = st.cv.height = 1; } }, 400); draw(); },
    progress(p) { if (p < 1 && Math.abs(p - st.p) < 0.012) return; st.p = p; draw(); },
  };
  // The hall under a screen that stands over a race (results, settings from the pause): a picture of its own
  function under(scr) { const c = h('canvas', 'hall'); scr.el.insertBefore(c, scr.el.firstChild); st.own = c; }
  // the live car (team and driver select): the same camera, and the hall as its wall
  function showroom(name) {
    if (name !== 'team' && name !== 'driver') return null;
    const v = sceneOf(name, innerWidth, innerHeight).view;
    return { pos: v.pos, at: v.at, fov: v.fov, shift: v.shift, ang: 0, spin: 0, glow: 0, ring: 0, exp: 1.15, vignette: 0, mirror: 0.16, shade: 1.2, paint: (g, w, hh, team, driver) => {
      const t = typeof team === 'number' ? teamAt(team) : team || st.team; if (typeof driver === 'number') st.driver = driver;
      paintHall(g, w, hh, t);
    } };
  }

  // ================= pieces =================
  const MARK = '<svg viewBox="0 0 44 36" aria-hidden="true" fill="none" stroke-width="6"><path class="a" d="M1 34L15 21L22 1"/><path class="b" d="M10 34L23.5 21L30.5 1"/><path class="c" d="M17.5 34L30.2 21L37.2 1" stroke-width="2.6"/></svg>';
  const wordmark = sub => h('div', 'mark', `${MARK}<span>SLIPSTREAM</span>${sub ? `<small>${sub}</small>` : ''}`);
  const flag = d => { const c = typeof d === 'string' ? d : d.flag; return `<span class="flg">${F1.UI.FLAGS[c] || `<em>${c}</em>`}</span>`; };
  const short = n => n.replace(/^(Autodromo (di|Nazionale)|Aut\u00f3dromo|Circuit de|Circuit) /, '').replace(/( International| Corniche| City| Street| Motor)? (Circuit|Course)$/, '');
  const peek = id => (F1.Premade && F1.Premade[id]) || F1.Race.getTrack(id);
  const best = id => { const m = F1.Game.flow && F1.Game.flow.mode === 'sim' ? 'sim' : 'arcade', a = F1.Game.bestLap(id, m) || F1.Game.bestLap(id, m === 'sim' ? 'arcade' : 'sim'); return a ? F1.U.fmtTime(a) : ''; };
  const low = s => { s = String(s).toLowerCase(); return s.charAt(0).toUpperCase() + s.slice(1); };

  // A circuit is three stripes along its lap, in the paint's colours. (small: the same three, thin)
  function lapLines(g, tr, box, o) {
    const n = tr.N, stepBy = Math.max(1, Math.floor(n / 420)), P = [];
    let a = 1e9, b = 1e9, c = -1e9, d = -1e9;
    for (let i = 0; i < n; i += stepBy) { P.push(i); a = Math.min(a, tr.x[i]); b = Math.min(b, tr.y[i]); c = Math.max(c, tr.x[i]); d = Math.max(d, tr.y[i]); }
    const [x0, y0, w, hh] = box, W = o.w, pad = W * (o.pad || 2.2), k = Math.min((w - pad * 2) / (c - a), (hh - pad * 2) / (d - b));
    const ox = x0 + (w - (c - a) * k) / 2 - a * k, oy = y0 + (hh - (d - b) * k) / 2 - b * k;
    const at = (i, off) => [ox + tr.x[i] * k + tr.nx[i] * off, oy + tr.y[i] * k + tr.ny[i] * off], C = o.colors || paintOf(st.team).concat(WHITE);
    // (a line pushed sideways knots itself in a hairpin. So: broad strokes along the lap, cut to the inside or the
    // outside of it, and what lies between the stripes taken out again. For this the canvas must be empty here)
    const path = new Path2D(); P.forEach((i, j) => { const q = at(i, 0); j ? path.lineTo(q[0], q[1]) : path.moveTo(q[0], q[1]); }); path.closePath();
    const run = o.part == null || o.part >= 1 ? path : new Path2D(); if (run !== path) P.slice(0, Math.ceil(P.length * o.part)).forEach((i, j) => { const q = at(i, 0); j ? run.lineTo(q[0], q[1]) : run.moveTo(q[0], q[1]); });
    const out = new Path2D(); out.rect(x0 - 9, y0 - 9, w + 18, hh + 18); out.addPath(path);
    const side = (clip, L) => {
      g.save(); g.clip(clip, 'evenodd'); g.lineJoin = 'round';
      for (const [r, col] of L) { g.globalCompositeOperation = col ? 'source-over' : 'destination-out'; g.strokeStyle = col || '#000'; g.lineWidth = r * 2 * W; g.stroke(run); }
      g.restore();
    };
    side(out, [[1.2, C[0]], [0.16, null]]); side(path, [[1.9, C[2]], [1.46, null], [1.2, C[1]], [0.16, null]]);
    if (o.corners) {
      // the overtaking zones beside it, and the corners' numbers
      const near = i => Math.round(i / stepBy), zone = [];
      g.strokeStyle = '#2fd17a'; g.lineWidth = W * 0.36; g.lineCap = 'butt';
      for (const z of tr.drs || []) { const i0 = near(z.act / tr.ds), i1 = near(z.end / tr.ds), e1 = i1 < i0 ? i1 + P.length : i1; g.beginPath(); for (let j = i0; j <= e1; j++) { const q = at(P[j % P.length], W * 2.7); zone.push(q); j === i0 ? g.moveTo(q[0], q[1]) : g.lineTo(q[0], q[1]); } g.stroke(); }
      g.font = `700 ${W * 2.1}px "Exo 2"`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillStyle = '#e9edf3';
      const put = [], room = o.pad ? 3.3 : 2.6; const mid = P.map(i => at(i, 0)); // (a number that would stand on the paint is left out)
      (tr.apexes || []).forEach((x, n) => { const q = at(x.i, (x.k > 0 ? -1 : 1) * W * 3.9); if (put.some(p => Math.hypot(q[0] - p[0], q[1] - p[1]) < W * room) || mid.some(p => Math.hypot(p[0] - q[0], p[1] - q[1]) < W * (o.pad ? 3 : 2.5)) || o.pad && zone.some(p => Math.hypot(p[0] - q[0], p[1] - q[1]) < W * 1.6)) return; put.push(q); g.fillText(n + 1, q[0], q[1]); });
    }
    // the line
    const s = at(0, 0); g.save(); g.translate(s[0], s[1]); g.rotate(Math.atan2(tr.ty[0], tr.tx[0])); g.fillStyle = '#fff'; g.fillRect(-W * 0.45, -W * 2.4, W * 0.9, W * 4.8); g.restore();
    return { k, at, P };
  }
  // drawn when it comes on the screen, and again when its size or the paint changes
  const seen = typeof IntersectionObserver !== 'undefined' ? new IntersectionObserver(L => { for (const e of L) if (e.isIntersecting) lapNow(e.target); }) : null;
  function lapNow(cv) {
    const o = cv._lap, r = [Math.round(cv.clientWidth), Math.round(cv.clientHeight)]; if (!o || !r[0] || !r[1]) return;
    const key = r.join() + paintOf(st.team).join() + o.id; if (cv._key === key) return; cv._key = key;
    const d = Math.min(2, G.devicePixelRatio || 1); cv.width = r[0] * d; cv.height = r[1] * d;
    const g = cv.getContext('2d'); g.setTransform(d, 0, 0, d, 0, 0);
    if (o.paint) { o.paint(g, r[0], r[1]); return; }
    try { lapLines(g, o.tr || peek(o.id), [0, 0, r[0], r[1]], { w: (o.w || 0.4) * rem(), corners: o.corners, pad: o.corners ? 5.1 : 0 }); } catch (e) { /* no map of this one */ }
  }
  function lap(cv, id, w) { cv._lap = { id, w }; if (seen) seen.observe(cv); else requestAnimationFrame(() => lapNow(cv)); return cv; }
  // (a phone has the circuit in a panel of its own, in the same paint)
  function plan(host) { const own = h('canvas', 'mine'); $('canvas', host).classList.add('not'); host.appendChild(own); return id => { own._lap = id ? { id, w: 0.66, corners: true } : null; own._key = null; if (id) requestAnimationFrame(() => lapNow(own)); else own.width = 1; }; }
  const lapsIn = el => $$('canvas[data-lap]', el).forEach(c => lap(c, c.dataset.lap, +c.dataset.w || 0.35));

  // ================= the screens =================
  const S = {};
  // (before a screen's own arrangement: whose hall it is, what the wall says, and a hall of its own over a race)
  S['*'] = (scr, c) => {
    st.screen = c.id; st.own = null; st.wall = ''; st.driver = (F1.Game.flow && F1.Game.flow.driver) || 0;
    if (st.end) st.end(); st.end = null; st.lap = null; watch(null);
    if ((TABLE.test(c.id) || DESK.test(c.id)) && F1.Game.state !== 'menu') under(scr);
    setTeam(teamFor(c.id));
    if (c.compact) requestAnimationFrame(() => $$('.m-bar .m-btn', scr.el).forEach(b => b.childNodes.forEach(n => { if (n.nodeType === 3 && n.data === n.data.toUpperCase()) n.data = low(n.data); })));
  };
  const parts = {
    foot(el, { prompts }) {
      const name = s => (/^[A-Z ]+$/.test(s) ? low(s) : s.charAt(0).toUpperCase() + s.slice(1));
      $$('span', el).forEach(e => { const t = e.lastChild; if (t && t.nodeType === 3 && t.data.trim()) t.data = name(t.data); });
    },
    // the event as the page's top: the way there as tabs, and what is chosen so far
    header(el, { steps, at, kind, mode, step }) {
      const f = F1.Game.flow, KIND = { career: 'Career', champ: 'Championship', weekend: 'Grand Prix weekend', tt: 'Time trial', spectate: 'Spectate' };
      el.className = 'top hdr'; el.textContent = '';
      el.appendChild(wordmark(''));
      const ol = h('ol', 'steps'); el.appendChild(ol);
      const ids = { HANDLING: 'mode', CIRCUIT: 'track', TEAM: 'team', DRIVER: 'driver', SETUP: 'setup' };
      steps.forEach((s, k) => { const li = h('li', k < at ? 'done' : k === at ? 'cur' : '', low(s)); if (k < at) li.addEventListener('click', () => { F1.Audio.ui.back(); F1.UI.go(ids[s]); }); ol.appendChild(li); });
      const so = [`<span>${KIND[kind] || 'Quick race'}</span>`];
      if (mode && step !== 'mode') so.push(`<span>${mode === 'sim' ? 'Simulation' : 'Arcade'}</span>`);
      const d = at > steps.indexOf('CIRCUIT') && steps.includes('CIRCUIT') && f.track && T().byId(f.track); if (d) so.push(`<span>${flag(d)}${esc(short(d.name))}</span>`);
      const t = at > steps.indexOf('TEAM') && steps.includes('TEAM') && teamAt(f.team); if (t) so.push(`<span><i class="chip"></i>${esc(t.name)}</span>`);
      el.appendChild(h('div', 'sofar', so.join('')));
    },
  };

  S.main = (scr, c) => {
    const hub = $('.hub', scr.el), G1 = F1.Game, by = (id, tab) => scr.items.find(i => i.id === id && (tab == null || i.tab === tab));
    const career = G1.champSaved('career'), champ = G1.champSaved('champ'), last = G1.lastRun && G1.lastRun(), day = G1.daily(), P = F1.Profile.get(), TR = F1.Profile.TROPHIES, DEFS = T().DEFS, N = DEFS.length;
    const name = id => { const d = T().byId(id); return d ? d.name : ''; }, use = (it, el) => { if (it) it.el = el; return el; };
    const say = it => { const e = it.el; return { title: $('.t-title', e) ? $('.t-title', e).textContent : '', text: $('.t-text', e) ? $('.t-text', e).textContent.replace(/\.$/, '') : '' }; };
    // the top
    hub.classList.remove('stage');
    const top = h('div', 'top'), tabs = $('.hub-tabs', hub);
    top.appendChild(wordmark('')); top.appendChild(tabs); scr.tabs.buttons.forEach(b => { b.textContent = low(b.textContent); });
    $('.hub-top', hub).replaceWith(top);
    const panes = scr.tabs.panes, old = panes.map(p => [...p.children]);
    const fresh = k => { old[k].forEach(e => e.remove()); return panes[k]; };

    // ---- home: the season's next event, then the rounds after it; the car; today's race and the ways in along the bottom
    {
      const items = scr.items.filter(i => i.tab === 0), hero = items[0], sv = hero.id === 'career' ? career : hero.id === 'champ' ? champ : null, pane = panes[0];
      const info = say(hero), rest = items.slice(1).filter(i => i.id !== 'profile' && i.id !== 'daily'), text = new Map(rest.map(i => [i, say(i)]));
      const cal = h('div', 'cal sheet'), cur = sv && DEFS[sv.round], trackId = sv ? (sv.offers ? null : cur.id) : last ? last.track : DEFS[0].id, d = trackId && T().byId(trackId);
      const head = sv ? (sv.career ? `Career<span>Season ${sv.career.season}</span>` : 'Championship<span></span>') : 'Next race<span></span>';
      const nx = h('div', 'next pic', (sv && sv.offers
        ? `<div class="n1"><span>Season complete</span></div><h3>Contract offers</h3><p>${esc(info.text)}</p>`
        : `<div class="n1">${d ? flag(d) : ''}<span>${sv ? `Round ${sv.round + 1} of ${N}` : last ? esc(D().TEAMS[last.team].name) : 'Any circuit, any team'}</span></div><h3>${esc(d ? short(d.name) : info.title)}</h3>${d ? `<canvas data-lap="${d.id}" data-w=".7"></canvas>` : ''}`)
        + `<div class="bar"><span>${sv ? (sv.offers ? 'See the offers' : 'Go racing') : last && hero.id === 'last' ? 'Race again' : 'Quick race'}</span>${icon('go')}</div>`);
      if (sv) { const hd = head.replace(/^([^<]+)/, '<h2>$1</h2>'); cal.appendChild(h('div', 'cal-h', hd)); }
      cal.appendChild(use(hero, nx));
      const from = sv ? sv.round + 1 : 0, L = sv && sv.offers ? [] : DEFS.slice(from);
      if (!sv) { const ci = by('career', 0) || by('champ', 0); if (ci) { const r = h('div', 'row way', `<span><b>${low(text.get(ci) ? text.get(ci).title : 'Career')}</b><small>${ci.id === 'career' ? 'Start in the slowest car, earn a better seat' : N + ' rounds, one title'}</small></span>`); r.dataset.k = ci.id; use(ci, r); rest.splice(rest.indexOf(ci), 1); cal.appendChild(r); } }
      if (L.length) cal.appendChild(h('ol', 'rounds', L.map((x, k) => `<li><span>${from + k + 1}</span>${flag(x)}<b>${esc(short(x.name))}</b></li>`).join('')));
      const strip = h('div', 'strip');
      const done = P.daily[day.key], dd = T().byId(day.track), di = by('daily', 0);
      const mins = () => { const n = new Date(), m = Math.max(1, Math.ceil((new Date(n.getFullYear(), n.getMonth(), n.getDate() + 1) - n) / 6e4)); return `${m >= 60 ? Math.floor(m / 60) + ' h ' : ''}${m % 60} min`; };
      strip.appendChild(use(di, h('div', 'cell day', `<div><div class="when">Daily race, ${new Date().toLocaleDateString('en-GB', { day: 'numeric', month: 'long' })}</div><h4>${esc(short(dd.name))}</h4><p>${esc(day.teamName)}, ${day.laps} laps from P${day.grid}</p><div class="end">${done ? 'Your best today: P' + done : 'Not raced yet'}</div></div><canvas data-lap="${day.track}" data-w=".42"></canvas>`)));
      di.el.title = `New race in ${mins()}`;
      const SAY = { last: () => [`Race again`, `${name(last.track)}, ${D().TEAMS[last.team].name}`], quick: () => ['Quick race', 'Any circuit, any team'], weekend: () => ['Grand Prix weekend', 'Practice, qualifying, race'], tt: () => ['Time trial', 'Against your own ghost'],
        champ: () => ['Championship', champ ? `Round ${champ.round + 1} of ${N}, ${short(DEFS[champ.round].name)}` : `${N} rounds, one title`], career: () => ['Career', career ? `Season ${career.career.season}, round ${career.round + 1} of ${N}` : 'Start in the slowest car'] };
      for (const i of rest) { const s = SAY[i.id] ? SAY[i.id]() : [text.get(i).title, text.get(i).text]; strip.appendChild(use(i, h('div', 'cell', `<h4>${esc(s[0])}</h4><p>${esc(s[1])}</p>`))); }
      const won = TR.filter(t => P.trophies[t[0]]).length;
      const stat = use(by('profile', 0), h('div', 'stat', `${icon('person')}<span><b>${P.races}</b>races</span><span><b>${P.wins}</b>wins</span><span><b>${P.podiums}</b>podiums</span><span><b>${won}/${TR.length}</b>trophies</span>`));
      fresh(0); pane.appendChild(cal); pane.appendChild(strip); pane.appendChild(stat);
      // (as many rounds as the page has room for, and how many follow)
      const ro = $('.rounds', cal);
      if (ro && !c.compact && typeof ResizeObserver !== 'undefined') {
        const li = [...ro.children], end = h('li', 'after not', '<span></span><i></i><b></b>'); ro.appendChild(end);
        new ResizeObserver(() => { const one = li[0].getBoundingClientRect().height || 0, room = pane.clientHeight - [...cal.children].reduce((n, e) => n + (e === ro ? 0 : e.offsetHeight), 0); if (!one || !pane.clientHeight) return; const fit = Math.floor(room / one + 0.02), all = li.length <= fit, n = all ? li.length : Math.max(0, fit - 1); li.forEach((e, k) => e.classList.toggle('not', k >= n)); end.classList.toggle('not', all || !fit); end.lastChild.textContent = `${li.length - n} more rounds`; }).observe(pane);
      }
    }
    // ---- race: the kinds down the left, the circuits as an atlas
    const list = (k, ids) => {
      const el = h('div', 'kinds sheet');
      scr.items.filter(i => i.tab === k && (!ids || ids(i))).forEach(i => { const s = say(i); el.appendChild(use(i, h('div', 'row', `<b>${esc(TITLES[s.title] || low(s.title))}</b><small>${esc(LINE[i.id] || s.text)}</small>`))); });
      return el;
    };
    const LINE = { 'quick-r': 'Pick a circuit and a team', 'weekend-r': 'Practice, knockout qualifying, race', 'tt-r': 'Hot laps against your own ghost', spectate: 'A full race from every camera', 'last-r': last ? `${name(last.track)}, ${D().TEAMS[last.team].name}` : '', 'profile-s': `${P.races} races, ${P.wins} wins, ${P.podiums} podiums`,
      'career-s': career ? (career.offers ? 'Your contract offers are waiting' : `Season ${career.career.season}, round ${career.round + 1} of ${N}`) : 'Start in the slowest car, earn a better seat', 'champ-s': champ ? `Round ${champ.round + 1} of ${N}, ${short(DEFS[champ.round].name)}` : `${N} rounds, points for the top ten, one title`, 'career-new': 'Start again in the slowest car', 'champ-new': 'A fresh title fight', 'daily-r': `${day.name}, ${day.laps} laps from P${day.grid}` };
    {
      const left = list(1, i => !/^trk-/.test(i.id)), at = h('div', 'atlas sheet'), grid = h('div', 'grid');
      for (const i of scr.items.filter(x => /^trk-/.test(x.id))) {
        const id = i.id.slice(4), dd = T().byId(id);
        grid.appendChild(use(i, id === 'gen' ? h('div', 'plot pic gen', `<div class="more">${icon('plus')}</div><div class="bar"><b>New circuit</b><small>From any seed</small></div>`)
          : h('div', 'plot pic', `<canvas data-lap="${id}" data-w=".26"></canvas><div class="bar"><b>${flag(dd)}<i>${esc(short(dd.name))}</i></b><small>${best(id) || 'No time yet'}</small></div>`)));
      }
      at.appendChild(grid); const pane = fresh(1); pane.appendChild(left); pane.appendChild(at);
    }
    // ---- seasons
    {
      const left = list(2), sv = career || champ, pane = fresh(2), two = h('div', 'two-up'), at = sv ? sv.round : -1;
      two.appendChild(h('div', 'sheet', `<div class="cal-h"><h2>Calendar</h2><span>${sv ? (sv.offers ? 'Season complete' : `Round ${sv.round + 1} of ${N}`) : N + ' rounds'}</span></div><table class="lines">${DEFS.map((x, k) => `<tr class="${sv && (k < at || sv.offers) ? 'done' : k === at ? 'now' : ''}"><td>${k + 1}</td><td>${flag(x)}</td><td class="nm">${esc(short(x.name))}</td><td>${sv && (k < at || sv.offers) ? icon('check') : `<canvas data-lap="${x.id}" data-w=".16"></canvas>`}</td></tr>`).join('')}</table>`));
      let rows, head;
      if (sv) {
        const L = Object.values(sv.table).sort((a, b) => b.pts - a.pts || b.wins - a.wins), me = L.findIndex(r => r.player), show = L.slice(0, 11); if (me > 10) show[10] = L[me];
        head = ['Standings', 'Points']; rows = show.map(r => `<tr class="${r.player ? 'me' : ''}"><td>${L.indexOf(r) + 1}</td><td class="nm"><i class="c" style="background:${r.color}"></i>${esc(r.name)}</td><td>${r.pts}</td></tr>`).join('');
      } else { head = ['The field', 'Car rating']; rows = D().TEAMS.map((x, k) => `<tr><td>${k + 1}</td><td class="nm"><i class="c" style="background:${F1.HUD.teamColor(x)}"></i>${esc(x.name)}</td><td>${x.rating}</td></tr>`).join(''); }
      two.appendChild(h('div', 'sheet', `<div class="cal-h"><h2>${head[0]}</h2><span>${head[1]}</span></div><table class="lines">${rows}</table>`));
      pane.appendChild(left); pane.appendChild(two);
    }
    // ---- options
    {
      const cells = $$('.bd-stats > div', old[3].find(e => e.classList.contains('band'))).map(e => [$('b', e).textContent, $('span', e).textContent]), left = list(3), pane = fresh(3);
      pane.appendChild(left); pane.appendChild(h('div', 'asis sheet', cells.map(x => `<div><b>${esc(/^(KM\/H|MPH)$/.test(x[0]) ? x[0].toLowerCase() : low(x[0]))}</b><span>${esc(x[1])}</span></div>`).join('')));
    }
    lapsIn(scr.el);
  };
  const TITLES = { 'GRAND PRIX WEEKEND': 'Grand Prix weekend' };

  // team select: the garage doors along the bottom, one card of numbers, the car in its own paint
  S.team = (scr) => {
    const el = scr.el, line = h('div', 'lineup'), TM = D().TEAMS;
    $('.wk-body', el).replaceWith(line);
    scr.items.forEach((it, k) => {
      const t = TM[k], e = h('div', 'tr-row pic', `<img alt="" src="${Skin.car(k, 'side')}"><div class="bar"><span>${esc(first(t))}</span><b>${t.rating}</b></div>`), was = it.onFocus;
      it.el = e; line.appendChild(e);
      it.onFocus = () => { was(); setTeam(t); };
    });
    scr.nav = 'h'; steer(scr);
    footKeys(el, 'side');
  };
  // (the row runs across, so up and down go along it as well)
  function steer(scr) { const was = scr.onKey; scr.onKey = c => { const U1 = F1.UI.UI; if (c === 'ArrowUp' || c === 'KeyW') { F1.UI.setFocus(U1.focus - 1); return true; } if (c === 'ArrowDown' || c === 'KeyS') { F1.UI.setFocus(U1.focus + 1); return true; } return was ? was(c) : false; }; }
  function footKeys(el) { const k = $('.foot .key', el); if (k && !F1.Game.usingPad) k.innerHTML = `<span class="gl">${icon('back')}${icon('go')}</span>`; }
  S.driver = scr => {
    const el = scr.el, t = teamAt(F1.Game.flow.team), list = h('div', 'dr-list'), wide = v => Math.round(100 * (v || 0));
    $('.wk-body', el).replaceWith(list);
    const old = $('.rate', el); if (old) { old.className = 'tm-card not'; old.textContent = ''; } // (the game looks for it a frame later)
    scr.items.forEach((it, k) => {
      const d = t.drivers[k], e = h('div', 'dr-card pic', `<div class="bar"><span><small>${esc(d[0])}</small>${esc(d[1])}</span><i class="chip"></i></div><div class="nums"><div><b class="no">${d[3]}</b><span>Number</span></div><div><b>${d[2]}</b><span>On the board</span></div><div><b>${d[4] != null ? wide(d[4]) : ''}</b><span>${d[4] != null ? 'Pace' : ''}</span></div></div>`), was = it.onFocus;
      it.el = e; list.appendChild(e);
      it.onFocus = () => { st.driver = k; was(); if (st.kind === 'show' && F1.R3Show) F1.R3Show.repaint(); draw(); };
    });
  };
  // the rating card: one large number, four small
  parts.teamcard = (el, { team: t }) => {
    const pace = i => Math.round(100 * (t.drivers[i][4] || 0));
    el.className = 'rate sheet'; el.removeAttribute('style');
    el.innerHTML = `<div class="r1"><h2>${esc(t.name)}</h2><p>${esc(t.engine)} power unit</p></div><div class="r2"><b>${t.rating}</b><span>Car<br>rating</span></div>
      <div class="r3"><div><b>${(t.power * 100).toFixed(1)}</b><span>Power</span></div><div><b>${(t.aero * 100).toFixed(1)}</b><span>Aero</span></div>${t.drivers.map((d, i) => `<div><b>${pace(i)}</b><span>${esc(d[1])}, ${d[3]}</span></div>`).join('')}</div>`;
  };

  // ================= the desk =================
  // Every page of settings is one desk: the list of what can be changed on the left, the car in its hall on the right,
  // what is being changed painted on the wall behind it in letters as large as the wall allows, and under the car what
  // it means.
  let eye = null;
  function watch(el, fn) { if (eye) eye.disconnect(); eye = null; if (!el) return; eye = new MutationObserver(fn); eye.observe(el, { childList: true, characterData: true, subtree: true }); }
  const words = s => String(s).replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();
  // the prompts of a page that has none of its own
  function prompts(list) {
    const pad = F1.Game.usingPad, P = { Enter: 'A', Esc: 'B', M: null }, X = { side: [icon('back'), icon('go')], up: [icon('aup'), icon('adown')], all: [icon('aup'), icon('adown'), icon('back'), icon('go')] };
    return h('div', 'foot', list.map(([k, t]) => { const n = X[k] ? `<span class="gl">${X[k].join('')}</span>` : pad ? P[k] || k : k; return pad && P[k] === null ? '' : `<span><span class="key">${n}</span>${t}</span>`; }).join(''));
  }
  // the top of a page below another: the way back to it, and this page's name
  function bar(scr, from, name, right) {
    const t = h('div', 'top'), ol = h('ol', 'steps'); t.appendChild(wordmark('')); t.appendChild(ol);
    if (from) { const b = h('li', 'done', icon('back') + esc(from)); b.addEventListener('click', () => { F1.Audio.ui.back(); scr.back(); }); ol.appendChild(b); }
    ol.appendChild(h('li', 'cur', esc(name)));
    if (right) t.appendChild(h('div', 'sofar', right));
    return t;
  }
  const page = (cls, ...els) => { const p = h('div', 'page ' + (cls || '')); els.forEach(e => e && p.appendChild(e)); $$('.desk:not(.maps) > .opts, .gx-rail, .gx-grid, .pf-tbl, .pf-tro', p).forEach(o => whole(o, p)); return p; };
  // A list longer than its page ends on a whole row, and a line under it says how many are below (or, at its end, above)
  function whole(o, p) {
    if (phone() || typeof ResizeObserver === 'undefined') return;
    if (o.parentNode === p) { const w = h('div', 'sheet holds'); o.classList.remove('sheet'); o.replaceWith(w); w.appendChild(o); }
    const box = o.parentNode, ln = h('div', 'below not', '<span></span><i></i>'), R1 = () => [...$$('.opt:not(.sec), .in-list, .btn, .gx-style, .gx-seed, .li, .gx-card', o)].filter(e => e.offsetParent), rows = () => { const L = R1(); return L.length ? L : [...(o.tagName === 'TABLE' ? $$('tr', o) : $$('tr', o).length ? $$('tr', o) : o.children)]; };
    box.insertBefore(ln, o.nextSibling); o.classList.add('whole');
    let was = '';
    const count = () => {
      if (ln.classList.contains('not')) return;
      const r = o.getBoundingClientRect(), L = rows().map(e => e.getBoundingClientRect()), under = L.filter(b => b.bottom > r.bottom + 2).length, over = L.filter(b => b.top < r.top - 2).length, say = under ? under + ' more' : over + ' above';
      if (say !== was) { was = say; ln.firstChild.textContent = say; ln.lastChild.innerHTML = icon(under ? 'adown' : 'aup'); }
    };
    const fit = () => {
      if (!o.clientHeight) return;
      const room = p.clientHeight - [...box.children].reduce((n, e) => n + (e === o || e === ln ? 0 : e.offsetHeight), 0), over = o.scrollHeight > room + 1;
      ln.classList.toggle('not', !over);
      if (!over) { o.style.maxHeight = ''; return; }
      const top = o.getBoundingClientRect().top - o.scrollTop, left = room - ln.offsetHeight; let m = 0;
      for (const e of rows()) { const b = e.getBoundingClientRect().bottom - top; if (b <= left + 0.5 && b > m) m = b; }
      o.style.maxHeight = m + 'px'; count();
    };
    ln.addEventListener('click', () => o.scrollBy({ top: /above/.test(was) ? -o.scrollHeight : o.clientHeight * 0.8, behavior: Skin.still() ? 'auto' : 'smooth' }));
    o.addEventListener('scroll', count, { passive: true }); new ResizeObserver(fit).observe(p); new MutationObserver(fit).observe(o, { childList: true });
  }
  const heads = el => { let was = ''; $$('.opt.sec', el).forEach(e => { if (!e.children.length) { const s = words(e.textContent); e.textContent = s === s.toUpperCase() ? low(s) : s; } if (e.textContent === was) e.classList.add('twice'); was = e.textContent; }); };
  // The page under the list: what the row in focus is for, and where its value stands. host gets .asks while a row
  // with a value is in focus; rest(item) says what the wall reads otherwise
  function notes(scr, host, rest) {
    const nt = h('div', 'note sheet'); host.insertBefore(nt, host.firstChild);
    const show = it => {
      let d = it.el._opt;
      if (!d && rest === 'first') { const f = scr.items.find(x => x.el._opt); d = f && f.el._opt; } // (on the tabs: the first row of the page they open)
      host.classList.toggle('asks', !!d);
      if (!d) { wall(typeof rest === 'function' ? rest(it) : ''); return; }
      const at = d.at(), n = d.values.length, val = words(d.text());
      wall(val);
      nt.innerHTML = `<h3>${d.label}</h3>${d.sub ? `<p>${d.sub}</p>` : ''}` + (d.fine
        ? `<div class="scale fine"><i style="left:${(100 * Math.max(0, at) / (n - 1)).toFixed(1)}%"></i></div>`
        : `<div class="scale">${d.values.map((v, k) => `<i class="${k === at ? 'on' : ''}"></i>`).join('')}</div>`);
    };
    scr.items.forEach(it => { const was = it.onFocus; it.onFocus = () => { if (was) was(); show(it); watch(it.el._opt ? $('.v', it.el) : null, () => show(it)); }; });
    return nt;
  }
  // the last buttons of a list, side by side under it
  const acts = (...L) => { const a = h('div', 'acts'); L.forEach(e => e && a.appendChild(e)); return a; };
  // quarters: Q and E (or LB and RB) go from one section to the next
  const flip = (scr, set) => { const was = scr.onKey; scr.onKey = c => { const d = c === 'KeyQ' || c === 'PageUp' ? -1 : c === 'KeyE' || c === 'PageDown' ? 1 : 0; if (d) { set(d); return true; } return was ? was(c) : false; }; };
  // a text the game keeps writing in capitals, kept as a sentence
  function asWords(e, f) { const go1 = () => { const t = e.textContent; if (t && t === t.toUpperCase() && /[A-Z]{2}/.test(t)) { const n = f(t); if (n !== t) e.textContent = n; } }; go1(); new MutationObserver(go1).observe(e, { childList: true, characterData: true, subtree: true }); }
  const keycap = s => `<span class="key">${s}</span>`;

  parts.opt = (el, d) => { el._opt = d; el.classList.add('val-row'); if (d.fine) el.classList.add('is-fine'); };

  S.settings = (scr, c) => {
    const wrap = $('.menu-wrap', scr.el), opts = $('.opts', wrap), sec = scr.sections, first1 = scr.items[0], pad = F1.Game.usingPad;
    const tabs = h('div', 'tabs'); sec.names.forEach((n, k) => { const b = h('div', 'tab' + (k === sec.at ? ' on' : ''), low(n)); b.addEventListener('click', e => { e.stopPropagation(); if (k !== sec.at) sec.set(k); }); tabs.appendChild(b); });
    first1.el.remove(); first1.el = tabs;
    const top = h('div', 'top'); top.appendChild(wordmark('')); const row = h('div', 'tabs-of', keycap(pad ? 'LB' : 'Q')); row.appendChild(tabs); row.insertAdjacentHTML('beforeend', keycap(pad ? 'RB' : 'E')); top.appendChild(row);
    const ap = $('.btn.apply', opts), back = $$('.btn', opts).pop(), side = h('div', 'side');
    heads(opts); $$('.btn', opts).forEach(b => { if (b !== ap && b !== back) b.classList.add('in-list'); });
    const desk = h('div', 'desk sheet'); desk.appendChild(opts);
    wrap.replaceWith(top, page('', desk, side)); side.appendChild(acts(ap, back));
    flip(scr, d => sec.set(sec.at + d));
    notes(scr, side, 'first');
    if (!c.opts.keep && !c.compact) scr.focus = Math.max(0, scr.items.findIndex(i => i.el._opt));
    if (st.own) scr.el.insertBefore(st.own, scr.el.firstChild);
  };
  S.gfxadv = scr => {
    const wrap = $('.menu-wrap', scr.el), [c1, c2] = $$('.opts', wrap), pre = $('.opt.sec', c1), ap = $('.btn.apply', c2), back = $$('.btn', c2).pop(), side = h('div', 'side'), desk = h('div', 'desk sheet');
    const from = [...c2.children].filter(e => e !== ap && e !== back); pre.remove(); from.forEach(e => c1.appendChild(e)); desk.appendChild(c1);
    pre.className = 'adv-now'; pre.firstChild.data = 'Preset ';
    const top = h('div', 'top'); top.appendChild(wordmark('')); const tabs = h('div', 'tabs small');
    const S1 = $$('.opt.sec', c1), go1 = k => { k = clamp(k, 0, S1.length - 1); const n = scr.items.findIndex(i => i.el === S1[k].nextElementSibling); F1.UI.setFocus(n); S1[k].scrollIntoView({ block: 'start', behavior: 'auto' }); };
    const NAME = { 'RESOLUTION AND FRAME RATE': 'Resolution', 'LIGHTING AND SHADOWS': 'Lighting' };
    const B = S1.map((s, k) => { const b = h('div', 'tab', NAME[words(s.textContent)] || low(words(s.textContent))); b.addEventListener('click', () => go1(k)); tabs.appendChild(b); return b; });
    top.appendChild(tabs); const so = h('div', 'sofar'); so.appendChild(pre); top.appendChild(so);
    heads(c1);
    wrap.replaceWith(top, page('', desk, side)); side.appendChild(acts(ap, back));
    const inSec = it => { let n = 0; for (let e = it.el; e; e = e.previousElementSibling) if (S1.includes(e)) { n = S1.indexOf(e); break; } return n; };
    let at = 0; scr.items.forEach(it => { it.onFocus = () => { if (!c1.contains(it.el)) return; at = inSec(it); B.forEach((b, k) => b.classList.toggle('on', k === at)); }; });
    flip(scr, d => go1(at + d));
    notes(scr, side, () => 'Graphics');
  };
  S.setup = (scr, c) => {
    const el = scr.el, opts = $('.opts', el), side = $('.weekend', el), desk = h('div', 'desk sheet'), f = F1.Game.flow, d = f.kind === 'champ' ? null : T().byId(f.track);
    heads(opts); const ed = $('.cs-open', opts); if (ed) { ed.classList.add('in-list'); $('.cs-go', ed).innerHTML = icon('go'); }
    desk.appendChild(opts); side.className = 'side weekend'; side.removeAttribute('style'); $('.wk-body', el).replaceWith(page('', desk, side));
    notes(scr, side, it => (it.el.classList.contains('cs-open') ? 'Car setup' : d ? short(d.name) : 'Championship'));
    if (c.compact) scr.focus = 0;
  };
  // what is about to be raced: the circuit in stripes, and the numbers of it
  parts.raceinfo = (el, { kind, track, team: t, driver, options }) => {
    const L = $$('.wk-grid > div', el).map(x => [$('span', x).textContent, $('b', x).textContent]), D1 = t.drivers[driver];
    el.className = 'wk-info sheet';
    el.innerHTML = `${track ? `<canvas data-lap="${track.id}" data-w=".55"></canvas>` : ''}<div class="wi-t"><h3>${track ? esc(short(track.name)) : `${T().DEFS.length} rounds`}</h3><p>${kind === 'spectate' ? 'Every car, every camera' : `${esc(D1[0])} ${esc(D1[1])}, ${esc(t.name)}`}</p></div><dl>${L.map(([a, b]) => `<div><dt>${a}</dt><dd>${esc(b.charAt(0).toUpperCase() + b.slice(1))}</dd></div>`).join('')}</dl>`;
    lapsIn(el);
  };
  S.carsetup = scr => {
    const el = scr.el, opts = $('.opts', el), side = $('.weekend', el), desk = h('div', 'desk sheet'), pn = $('.cs-panel', side);
    heads(opts); desk.appendChild(opts); side.className = 'side weekend cs'; side.removeAttribute('style'); pn.classList.add('sheet');
    side.appendChild(acts($('.cs-reset', side), $('.btn.go', side)));
    $('.wk-body', el).replaceWith(page('', desk, side));
    notes(scr, side, () => 'Car setup'); $('.note', side).remove();
  };
  S.keys = scr => {
    const wrap = $('.menu-wrap', scr.el), opts = $('.opts', wrap), B = $$('.btn', wrap), desk = h('div', 'desk sheet'), side = h('div', 'side');
    desk.appendChild(opts); wrap.replaceWith(bar(scr, 'Controls', 'Keyboard'), page('', desk, side)); side.appendChild(acts(...B));
    scr.items.forEach(it => { const k = $('.km-k', it.el); it.onFocus = () => { const say = () => wall(k ? words(k.textContent) : 'Keyboard'); say(); watch(k, say); }; });
  };
  S.controls = scr => {
    const wrap = $('.menu-wrap', scr.el), B = $$('.btn', wrap), side = h('div', 'side'), desk = h('div', 'desk sheet ctls'), G1 = [];
    $$('.ctl-grid > div > *', wrap).forEach(e => { if (e.classList.contains('crumbs')) G1.push([words(e.textContent), []]); else G1[G1.length - 1][1].push(e); });
    const col = ([n, L]) => { const d = h('div', 'ctls-g', `<h3>${low(n)}</h3>`); L.forEach(e => { $$('.key', e).forEach(k => { const t = words(k.textContent); if (t.length > 5) k.textContent = low(t); }); d.appendChild(e); }); return d; };
    const by = n => G1.find(g => g[0] === n), rest = h('div', 'sheet pads');
    G1.filter(g => !/GAMEPAD|RACING WHEEL/.test(g[0])).forEach(g => desk.appendChild(col(g)));
    if (by('GAMEPAD')) rest.appendChild(col(by('GAMEPAD')));
    side.appendChild(rest); side.appendChild(acts(...B));
    wrap.replaceWith(bar(scr, F1.Game.state === 'menu' ? 'Options' : 'Paused', 'Controls'), page('', desk, side), prompts([['side', 'Select'], ['Enter', 'Confirm'], ['Esc', 'Back']]));
    scr.nav = 'h'; st.wall = 'Controls'.toUpperCase();
    if (st.own) scr.el.insertBefore(st.own, scr.el.firstChild);
  };
  // ---- the wheel pages: the player's own wheel, drawn large and turning with the real one, its pedals behind it.
  // In units of a hundredth of the wheel's width, its middle at 0, 0
  const curve = (g, P) => { g.beginPath(); g.moveTo(P[0], P[1]); for (let i = 2; i < P.length; i += 6) g.bezierCurveTo(P[i], P[i + 1], P[i + 2], P[i + 3], P[i + 4], P[i + 5]); };
  const plate = (g, x, y, w, hh, r) => { g.beginPath(); if (g.roundRect) g.roundRect(x, y, w, hh, r); else g.rect(x, y, w, hh); };
  function wheelBody(g, P) {
    const GRIP = [26, -21.5, 40, -26, 49, -15, 47.4, -2, 46.2, 9, 43, 24, 32, 26.4, 28, 27, 25, 25, 23, 21];
    for (const sd of [-1, 1]) {
      g.save(); g.scale(sd, 1);
      // the paddle behind, then the grip with its stitched seam and three rings of paint
      g.beginPath(); g.moveTo(27, -14); g.lineTo(38.5, -15); g.quadraticCurveTo(41.6, -14, 41.4, -10.5); g.lineTo(40, 4); g.quadraticCurveTo(39.4, 7.6, 35.6, 7.6); g.lineTo(27, 6); g.closePath();
      let c = g.createLinearGradient(0, -15, 0, 8); c.addColorStop(0, '#59637a'); c.addColorStop(1, '#262c39'); g.fillStyle = c; g.fill();
      g.lineCap = 'round'; g.lineJoin = 'round'; curve(g, GRIP); g.strokeStyle = '#05070b'; g.lineWidth = 10.4; g.stroke();
      c = g.createLinearGradient(26, -20, 50, 14); c.addColorStop(0, '#4a5264'); c.addColorStop(0.45, '#2a303d'); c.addColorStop(1, '#12161f'); g.strokeStyle = c; g.lineWidth = 9.4; g.stroke();
      g.lineCap = 'butt'; [[P[0], 3.6, 21], [P[1], 3.6, 25.4], ['#e9edf3', 1, 29.8]].forEach(([col, n, at]) => { g.setLineDash([n, 400]); g.lineDashOffset = -at; g.strokeStyle = col; g.lineWidth = 9.4; g.stroke(); });
      g.setLineDash([]); g.save(); g.translate(-1.7, -1.5); g.strokeStyle = 'rgba(255,255,255,.13)'; g.lineWidth = 1.5; g.stroke(); g.restore();
      g.save(); g.translate(2.4, 1.6); g.setLineDash([0.8, 0.9]); g.strokeStyle = 'rgba(233,237,243,.3)'; g.lineWidth = 0.3; g.stroke(); g.restore();
      g.restore();
    }
    // the plate
    const body = () => { g.beginPath(); g.moveTo(-23, -28); g.quadraticCurveTo(0, -31, 23, -28); g.quadraticCurveTo(30, -27, 31, -20); g.lineTo(32, -8); g.quadraticCurveTo(32, 4, 29, 14); g.lineTo(26, 23); g.quadraticCurveTo(24, 28.5, 17.5, 28.5); g.lineTo(-17.5, 28.5); g.quadraticCurveTo(-24, 28.5, -26, 23); g.lineTo(-29, 14); g.quadraticCurveTo(-32, 4, -32, -8); g.lineTo(-31, -20); g.quadraticCurveTo(-30, -27, -23, -28); g.closePath(); };
    body(); let c = g.createLinearGradient(0, -30, 0, 29); c.addColorStop(0, '#465066'); c.addColorStop(0.3, '#2b3242'); c.addColorStop(1, '#161a24'); g.fillStyle = c; g.fill();
    g.save(); g.clip(); g.strokeStyle = 'rgba(0,0,0,.13)'; g.lineWidth = 0.7; for (let x = -64; x < 64; x += 1.5) { g.beginPath(); g.moveTo(x, -32); g.lineTo(x + 62, 30); g.stroke(); } g.restore();
    body(); g.strokeStyle = 'rgba(214,224,245,.34)'; g.lineWidth = 0.45; g.stroke();
    // the screen's frame and the lamps' bed
    plate(g, -16.2, -20.6, 32.4, 22, 1.8); g.fillStyle = '#05070b'; g.fill(); g.strokeStyle = 'rgba(214,224,245,.26)'; g.lineWidth = 0.3; g.stroke();
    plate(g, -16.2, -26, 32.4, 3.6, 1.8); g.fillStyle = '#05070b'; g.fill();
    // buttons, five a side
    const cap = (x, y, r, col) => { g.beginPath(); g.arc(x, y + 0.5, r + 1.1, 0, 7); g.fillStyle = 'rgba(0,0,0,.45)'; g.fill(); g.beginPath(); g.arc(x, y, r + 0.8, 0, 7); g.fillStyle = '#0a0d13'; g.fill(); const q = g.createLinearGradient(0, y - r, 0, y + r), C = rgb(col); q.addColorStop(0, `rgb(${C.map(v => Math.min(255, v * 1.18 + 14) | 0)})`); q.addColorStop(1, `rgb(${C.map(v => v * 0.68 | 0)})`); g.beginPath(); g.arc(x, y, r, 0, 7); g.fillStyle = q; g.fill(); };
    const B = [[21.4, -22.4], [26.8, -17], [21.6, -13], [27.2, -8], [21.8, -3.6]], L = [P[1], '#dfe5f0', '#39435a', P[0], '#39435a'], R1 = [P[0], '#39435a', '#dfe5f0', P[1], '#39435a'];
    B.forEach(([x, y], n) => { cap(x, y, 2.3, R1[n]); cap(-x, y, 2.3, L[n]); });
    // rotary switches along the foot
    [[-20.6, 7, 3.4, -0.7], [20.6, 7, 3.4, 0.5], [-10.4, 13.6, 4.6, -1.1], [10.4, 13.6, 4.6, 0.9], [0, 18.8, 3.4, 0]].forEach(([x, y, r, a], n) => {
      g.save(); g.translate(x, y); g.strokeStyle = 'rgba(233,237,243,.6)'; g.lineWidth = 0.28; for (let t = -5; t <= 5; t++) { const z = t * 0.42; g.beginPath(); g.moveTo(Math.sin(z) * (r + 1.1), -Math.cos(z) * (r + 1.1)); g.lineTo(Math.sin(z) * (r + 1.9), -Math.cos(z) * (r + 1.9)); g.stroke(); }
      const q = g.createLinearGradient(0, -r, 0, r); q.addColorStop(0, '#59637a'); q.addColorStop(1, '#1b202b'); g.beginPath(); g.arc(0, 0, r, 0, 7); g.fillStyle = q; g.fill(); g.strokeStyle = '#07090e'; g.lineWidth = 0.5; g.stroke();
      g.rotate(a); g.strokeStyle = n === 2 ? P[0] : n === 3 ? P[1] : '#e9edf3'; g.lineWidth = 0.95; g.beginPath(); g.moveTo(0, -r * 0.25); g.lineTo(0, -r * 0.9); g.stroke(); g.restore();
    });
    // the mark
    g.save(); g.translate(-2, 23.4); g.scale(0.1, 0.1); [['M1 34L15 21L22 1', P[0], 6], ['M10 34L23.5 21L30.5 1', P[1], 6], ['M17.5 34L30.2 21L37.2 1', '#fff', 2.6]].forEach(([d, col, w]) => { g.strokeStyle = col; g.lineWidth = w; g.stroke(new Path2D(d)); }); g.restore();
  }
  // s: { on, deg, thr, brk, clu, big, sub, way (-1 left, 1 right: where to turn it), lit (the pedal asked for) }. unit: px
  function paintRig(cv, s, o) {
    const d = Math.min(2, G.devicePixelRatio || 1), W = cv.clientWidth, H = cv.clientHeight, over = Math.max(0, -cv.offsetTop), g = cv._g || (cv._g = cv.getContext('2d')), P = paintOf(st.team), U = Math.min(W / 108, (H - over) / o.tall), cx = W / 2, cy = over + U * o.mid; // (over: room above the page, for a wheel standing on end)
    if (cv.width !== Math.round(W * d) || cv.height !== Math.round(H * d)) { cv.width = Math.round(W * d); cv.height = Math.round(H * d); }
    const key = [U, d, P].join(); let b = cv._b; const n = Math.ceil(108 * U * d);
    if (!b || b.key !== key) { b = cv._b = doc.createElement('canvas'); b.key = key; b.width = n; b.height = Math.ceil(68 * U * d); const q = b.getContext('2d'); q.setTransform(U * d, 0, 0, U * d, n / 2, 34 * U * d); wheelBody(q, P); }
    g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, cv.width, cv.height);
    const text = (t, x, y, z, w, col, wide) => { g.font = `${w} ${z}px "Exo 2"`; const m = g.measureText(t).width; if (wide && m > wide) g.font = `${w} ${z * wide / m}px "Exo 2"`; g.fillStyle = col; g.fillText(t, x, y); };
    g.textAlign = 'center'; g.textBaseline = 'alphabetic';
    if (o.pedals) {
      g.setTransform(U * d, 0, 0, U * d, cx * d, (cy + 36 * U) * d);
      plate(g, -41, -3, 82, 27, 1.4); g.fillStyle = 'rgba(16,22,37,.96)'; g.fill();
      [['Clutch', s.clu, -28], ['Brake', s.brk, 0], ['Throttle', s.thr, 28]].forEach(([name, v, x], k) => {
        const w = k === 1 ? 19 : 14, hh = 17, on = s.lit === k, a = s.on ? 1 : 0.6;
        plate(g, x - w / 2, 0, w, hh, 1.4); const q = g.createLinearGradient(0, 0, 0, hh); q.addColorStop(0, a < 1 ? '#262d3e' : '#3b455c'); q.addColorStop(1, a < 1 ? '#151a27' : '#1d2331'); g.fillStyle = q; g.fill();
        g.save(); g.clip(); g.fillStyle = '#fff'; g.fillRect(x - w / 2, hh * (1 - clamp(v || 0, 0, 1)), w, hh); g.restore();
        g.fillStyle = 'rgba(6,9,16,.62)'; const cols = k === 1 ? 5 : 3; for (let i = 0; i < cols; i++) for (let j = 0; j < 4; j++) { g.beginPath(); g.arc(x + (i - (cols - 1) / 2) * 3.4, 3 + j * 3.6, 0.8, 0, 7); g.fill(); }
        plate(g, x - w / 2, 0, w, hh, 1.4); g.strokeStyle = on ? '#fff' : 'rgba(214,224,245,.3)'; g.lineWidth = on ? 0.9 : 0.3; g.stroke(); g.globalAlpha = 1;
        text(s.on ? `${name} ${Math.round(100 * clamp(v || 0, 0, 1))}%` : name, x, hh + 4.4, Math.max(2.5, 11.5 / U), 600, on ? '#fff' : '#b9c2d5');
      });
    }
    // which way to turn it
    if (s.way) { g.setTransform(U * d, 0, 0, U * d, cx * d, cy * d); const e = s.way * 0.75, a0 = -Math.PI / 2 + s.way * 0.12; g.strokeStyle = '#fff'; g.fillStyle = '#fff'; g.lineWidth = 1.1; g.beginPath(); g.arc(0, 0, 51, a0, a0 + e, s.way < 0); g.stroke(); g.save(); g.rotate(a0 + e); g.translate(51, 0); g.beginPath(); g.moveTo(-2.6, 0); g.lineTo(2.6, 0); g.lineTo(0, s.way * 4); g.closePath(); g.fill(); g.restore(); }
    // the wheel, turned as the real one is
    g.setTransform(U * d, 0, 0, U * d, cx * d, cy * d); g.rotate((s.deg || 0) * Math.PI / 180);
    g.globalAlpha = 0.5; g.fillStyle = '#04060c'; g.beginPath(); g.ellipse(0, 2.5, 46, 28, 0, 0, 7); g.globalAlpha = 0.22; g.fill(); g.globalAlpha = 1;
    g.drawImage(b, -54, -34, 108, 68);
    if (s.on) {
      for (let i = 0; i < 15; i++) { g.beginPath(); g.arc((i - 7) * 2.05, -24.2, 0.72, 0, 7); g.fillStyle = i < Math.round((s.thr || 0) * 15) ? (i < 5 ? '#2fd17a' : i < 10 ? '#ff5c4f' : '#5fb2ff') : '#273044'; g.fill(); }
      plate(g, -15, -19.4, 30, 19.6, 1); g.fillStyle = '#0d1424'; g.fill();
      text(s.big, 0, -6.6, 9.6, 700, '#fff', 25); text(s.sub, 0, -1.9, 2.6, 600, '#b9c2d5', 25);
      // (brake up the left edge of the screen, throttle up the right)
      for (const [x, v, col] of [[-14.2, s.brk, '#ff5c4f'], [13.2, s.thr, '#2fd17a']]) { g.fillStyle = 'rgba(201,214,242,.2)'; g.fillRect(x, -18.4, 1, 17.6); g.fillStyle = col; const y = 17.6 * clamp(v || 0, 0, 1); g.fillRect(x, -0.8 - y, 1, y); }
    }
  }
  // (at most 30 pictures a second, and none while nothing moves)
  function rig(host, o) {
    const cv = h('canvas', 'rig'); host.insertBefore(cv, host.firstChild); let at = 0, key = '';
    const go1 = now => { if (cv._was && !cv.isConnected) return; if (cv.isConnected) cv._was = true; requestAnimationFrame(go1); if (now - at < 32 || !cv.clientWidth) return; at = now; const s = o.state(), k = JSON.stringify([s, cv.clientWidth, cv.clientHeight, paintOf(st.team), doc.fonts && doc.fonts.status]); if (k === key) return; key = k; paintRig(cv, s, o); };
    requestAnimationFrame(go1); return cv;
  }
  const degText = v => (Math.round(v) > 0 ? '+' : '') + Math.round(v) + '\u00b0';
  // what the wheel does now (pedals only count once they are calibrated)
  function wheelNow() { const W = F1.Wheel, d = W.find(W.pads()); if (!d) return null; const r = W.read(d); return { on: true, deg: Math.round(r.deg * 2) / 2, thr: r.thrR, brk: r.brkR, clu: r.cluR }; }
  const OFF = { on: false, deg: 0, thr: 0, brk: 0, clu: 0 };

  S.wheel = scr => {
    const wrap = $('.menu-wrap', scr.el), [c1, c2] = $$('.opts', wrap), dev = $('.wh-dev', c1), none = dev.classList.contains('none'), B = $$('.btn', c1), side = h('div', 'side'), desk = h('div', 'desk sheet');
    const nm = $('.wh-name', dev);
    dev.classList.add('sheet');
    $$('.arrow', c1).forEach(a => { if (/\u2194/.test(a.textContent)) a.innerHTML = icon('go'); });
    if (none) {
      nm.textContent = 'No wheel found'; $$('.wh-steer, .wh-m, .wh-ffb', dev).forEach(e => e.remove());
      const show = h('div', 'rigs'); rig(show, { tall: 98, mid: 36, pedals: true, state: () => OFF });
      side.classList.add('lone'); side.appendChild(dev); const L = [...c1.children].filter(e => !B.includes(e)); if (L.length) { const o = h('div', 'opts sheet'); L.forEach(e => o.appendChild(e)); heads(o); side.appendChild(o); } side.appendChild(acts(...B));
      wrap.replaceWith(bar(scr, 'Controls', 'Wheel'), page('wh-p', show, side)); wall('No wheel'); return;
    }
    heads(c2); desk.appendChild(c2); side.appendChild(dev); const g = h('div', 'wh-acts sheet'); B.forEach(b => g.appendChild(b)); side.appendChild(g); scr.nav = 'spatial';
    // (on its screen: the value being changed, or the angle while it turns)
    let now = null, last = 0, moved = -1e9;
    const top = h('div', 'rigs up'); rig(top, { tall: 100, mid: 37, state: () => {
      const s = wheelNow() || Object.assign({}, OFF), t = performance.now(), d = now && now.el._opt; if (Math.abs(s.deg - last) > 2) { last = s.deg; moved = t; }
      const v = d && t - moved > 900; s.big = v ? words(d.text()) : degText(s.deg); s.sub = v ? d.label : 'Steering'; return s;
    } });
    const p = page('dev', desk, side); p.appendChild(top); wrap.replaceWith(bar(scr, 'Controls', 'Wheel'), p);
    scr.items.forEach(it => { const was = it.onFocus; it.onFocus = () => { if (was) was(); now = it; }; });
    wall('');
  };
  S.wheelcal = scr => {
    const wrap = $('.menu-wrap', scr.el), W = F1.Wheel, stp = $('.wc-steps', wrap), t = $('.wc-t', wrap), live = $('.wc-live', wrap), desk = h('div', 'sheet cal-d'), top = h('div', 'top'), side = h('div', 'side'), show = h('div', 'rigs'), ax = h('div', 'axs');
    [...stp.children].forEach(e => { e.className += ' tab'; e.textContent = low(e.textContent); }); stp.classList.add('tabs', 'small');
    top.appendChild(wordmark('')); top.appendChild(stp); live.classList.add('not');
    [t, $('.wc-s', wrap), $('.wc-hold', wrap), ax, live].forEach(e => desk.appendChild(e)); side.appendChild(desk);
    // Its own reading of the axes, for the picture: at rest when the first step is confirmed, then the one the game has found
    let step = -1, rest = null, at = {}, rows = '';
    const val = c => { const gp = W.pads().find(x => W.ids(x).name.toUpperCase() === c.dev || W.ids(x).key === c.dev); return gp ? gp.axes[c.a] : c.rest; };
    const part = c => (c ? clamp(Math.abs(val(c) - c.rest) / (Math.abs(c.rest) > 0.5 ? 2 : 1), 0, 1) : 0);
    const state = () => {
      const L = W.pads(), k = [...stp.children].findIndex(e => e.classList.contains('on')); if (!L.length) return OFF;
      if (k !== step) { step = k; if (k === 1) { rest = L.map(g => [W.ids(g).name.toUpperCase(), g.axes.slice()]); at = {}; } }
      const m = /^DETECTED {2}(.*) {2}AXIS (\d+)/.exec(live.textContent), hit = m && { dev: m[1], a: m[2] - 1 };
      if (hit && rest) { const r = rest.find(x => x[0] === hit.dev); hit.rest = r ? r[1][hit.a] : 0; at[k === 2 ? 1 : k] = hit; }
      axes(L, hit);
      const base = wheelNow(), str = at[1], deg = str ? (val(str) - str.rest) * 450 : base ? base.deg : 0;
      return { on: true, deg: Math.round(deg), thr: part(at[3]), brk: part(at[4]), clu: part(at[5]), big: degText(deg), sub: 'Steering', way: k === 1 ? -1 : k === 2 ? 1 : 0, lit: { 3: 2, 4: 1, 5: 0 }[k] };
    };
    // every axis the devices have, as a line with a mark on it
    const axes = (L, hit) => {
      const A = L.flatMap(g => [...g.axes].slice(0, 8).map((v, a) => [W.ids(g).name.toUpperCase(), a, v])).slice(0, 12), key = A.map(x => x[0] + x[1]).join();
      if (key !== rows) { rows = key; ax.innerHTML = A.map(x => `<div><span>Axis ${x[1] + 1}</span><i><u></u></i><b></b></div>`).join(''); }
      [...ax.children].forEach((e, n) => { const x = A[n], v = x[2].toFixed(2); if (e._v !== v) { e._v = v; e.lastChild.textContent = v; e.children[1].firstChild.style.transform = `translateX(${(clamp((x[2] + 1) / 2, 0, 1) * 100).toFixed(1)}%)`; } const on = !!hit && hit.dev === x[0] && hit.a === x[1]; if (e._on !== on) { e._on = on; e.classList.toggle('on', on); } });
    };
    rig(show, { tall: 98, mid: 36, pedals: true, state });
    wrap.replaceWith(top, page('wh-p', show, side));
    const say = () => { if (words(t.textContent).toUpperCase() !== st.wall) wall(t.textContent); }; say(); watch(t, say);
  };
  S.wheelmap = scr => {
    const wrap = $('.menu-wrap', scr.el), [c1, c2] = $$('.opts', wrap), cap = $('.wm-cap', wrap), side = h('div', 'side'), desk = h('div', 'desk sheet maps'), done = $('.btn', c2);
    heads(c1); heads(c2); desk.appendChild(c1); desk.appendChild(c2); cap.classList.add('sheet');
    const top = h('div', 'rigs up'); let now = null;
    // (on its screen: what is held down on it now, else what the row in focus is set to)
    rig(top, { tall: 100, mid: 42, state: () => { const s = wheelNow(); if (!s) return OFF; const W = F1.Wheel, gp = W.find(W.pads()).gp, k = gp.buttons.findIndex(b => b.pressed || b.value > 0.5), b = now && $('.wm-b', now.el), nm = now && $('.on', now.el); s.deg = 0; s.big = k >= 0 ? String(k + 1) : b ? low(words(b.textContent)) : ''; s.sub = k >= 0 ? 'Button' : nm ? words(nm.textContent) : ''; return s; } });
    const p = page('mapd', desk, side); p.appendChild(top); wrap.replaceWith(bar(scr, 'Wheel', 'Buttons'), p); side.appendChild(cap); side.appendChild(acts(done));
    scr.nav = 'spatial';
    scr.items.forEach(it => { it.onFocus = () => { now = it; }; });
    asWords(cap, t => low(t).replace(/\besc\b/, 'Esc').replace(/\bbackspace\b/, 'Backspace').replace(/\s+/g, ' '));
  };

  // ---- how do you like to race: three answers down the desk, or two side by side
  const three = (scr, big) => {
    const W = $('.wk-body', scr.el), desk = h('div', 'desk picks ' + (big ? 'two' : 'three')), q = $('.pg-t', W);
    scr.items.forEach(it => { if (!it.el.classList.contains('card')) return; const e = it.el; e.classList.add('sheet'); const ul = $('ul', e); if (ul) $$('li', ul).forEach(li => { li.innerHTML = icon('check') + `<span>${li.innerHTML}</span>`; }); desk.appendChild(e); });
    const skip = $('.wl-skip', W); if (skip) { skip.firstChild.data = 'Skip'; desk.appendChild(skip); }
    if (q && !big) desk.insertBefore(q, desk.firstChild);
    W.replaceWith(page('', desk, h('div', 'side')));
    scr.items.forEach(it => { it.onFocus = () => wall($('h3', it.el) ? $('h3', it.el).textContent : 'Welcome'); });
    scr.pickable = false;
  };
  S.welcome = scr => { scr.el.insertBefore((() => { const t = h('div', 'top'); t.appendChild(wordmark('')); return t; })(), scr.el.firstChild); three(scr); scr.nav = 'v'; footKeys(scr.el, 'up'); };
  S.mode = scr => {
    const p = $$('.card p', scr.el)[1]; // (the simulation's words, as short as the arcade's)
    if (p) p.textContent = 'Suspension and ground-effect aero, tyres that heat and wear, the 2026 hybrid power unit, fuel, soft-body damage and pit strategy.';
    three(scr, true);
  };
  S.title = scr => {
    const w = $('.stage', scr.el), p = $('.press', w); p.innerHTML = `<span>${low(p.textContent)}</span>${icon('go')}`;
    $('.brand', w).className = 'brand';
  };
  S.profile = (scr, c) => {
    const wrap = $('.menu-wrap', scr.el), N = $$('.pf-stats > div', wrap).map(e => [$('b', e).textContent, $('span', e).textContent]), tbl = $('.pf-tbl', wrap), tro = $('.pf-tro', wrap), back = $('.btn', wrap);
    const card = h('div', 'rate sheet pf-n', `<div class="r2"><b>${N[0][0]}</b><span>${N[0][1]}</span></div><div class="r3">${N.slice(1).map(x => `<div><b>${x[0]}</b><span>${x[1]}</span></div>`).join('')}</div>`), left = h('div', 'pf-l');
    left.appendChild(card); left.appendChild(acts(back)); tbl.classList.add('sheet'); tro.classList.add('sheet');
    $$('tr', tbl).forEach(r => { const x = r.children; if (r.querySelector('td')) { x[0].textContent = short(x[0].textContent); [...x].forEach(d => { if (d.textContent === '-' || d.textContent === '0') { d.className = 'no'; } }); } else [...x].forEach(d => { d.textContent = low(d.textContent); }); });
    $$(':scope > div', tro).forEach(d => d.insertAdjacentHTML('afterbegin', icon(d.classList.contains('got') ? 'trophy' : 'lock')));
    wrap.replaceWith(bar(scr, 'Home', 'Profile'), page('three-up', left, tbl, tro), prompts([['up', 'Scroll'], ['Esc', 'Back']]));
  };

  // ---- the circuit, painted on the floor
  S.track = (scr, c) => {
    const el = scr.el, info = $('.trk-info', el), ALL = T().DEFS.concat(T().REAL || []);
    info.classList.add('sheet'); const show = c.compact && plan($('.trk-map', el));
    scr.items.forEach((it, k) => {
      const d = ALL[k], e = it.el, nm = $('.tl-nm', e), sb = $('.tl-sub', e), b = h('div', 'bar'), was = it.onFocus; e.classList.add('pic');
      nm.textContent = d ? short(d.name) : 'New circuit'; sb.textContent = d ? d.country : 'From any seed'; b.appendChild(nm); b.appendChild(sb); e.appendChild(b);
      const f = $('.flg', e); if (d && f) { nm.prepend(f); } if (!d) { $('canvas', e).style.display = 'none'; e.insertBefore(h('div', 'more', icon('plus')), b); }
      const t1 = $('.tl-top', e); if (t1) t1.remove();
      it.onFocus = () => { st.lap = d ? d.id : null; was(); draw(); if (show) show(st.lap); };
    });
    footKeys(el);
  };
  parts.trackinfo = (w, { name }) => {
    const n = $('.trk-name', w); if (n) n.textContent = short(name);
    const dd = T().DEFS.concat(T().REAL || []).find(x => x.name === name);
    $$('.trk-meta span', w).forEach(s => { const t = s.textContent; if (dd && t === dd.country.toUpperCase()) { s.textContent = dd.country; return; } if (/[A-Z]{3}/.test(t) && !s.classList.contains('flg')) s.textContent = t.split(' ').map((x, k) => (/^(OF|A|ANY|IN)$/.test(x) ? x.toLowerCase() : low(x))).join(' ').replace(/^(\S+) (Generator|Circuit)/, (m, a, b) => a + ' ' + b.toLowerCase()); });
    $$('.trk-stats b small', w).forEach(s => { s.textContent = s.textContent.toLowerCase(); });
  };
  // the generator: what it is made from down the left, the circuit on the floor, its numbers under it
  S.gen = (scr, c) => {
    const el = scr.el, W = $('.wk-body', el), rail = $('.gx-rail', W), stage = $('.gx-stage', W), hd = $('.gx-head', W), desk = h('div', 'desk sheet gen-d'), nm = $('h2', stage), map = $('.gx-map', stage), side = h('div', 'side gen-s');
    desk.appendChild(hd); desk.appendChild(rail); stage.classList.add('sheet'); const rec = $('.gx-recent', stage); if (rec) side.appendChild(rec); side.appendChild(stage);
    const styles = h('div', 'gx-styles'); $$('.gx-style', rail).forEach(e => styles.appendChild(e)); rail.insertBefore(styles, rail.firstChild);
    $$('.li', rail).forEach(e => { const k = { NEW: 'dice', KEEP: 'save', GO: 'go', AI: 'person', SET: 'settings', AUTO: 'undo' }[words($('.flag', e).textContent)]; $('.flag', e).innerHTML = icon(k || 'go'); });
    $('.gx-seed .ar-l', rail).innerHTML = icon('left'); $('.gx-seed .ar-r', rail).innerHTML = icon('right');
    if (F1.GenMenu) genPlaces(desk, rail);
    W.replaceWith(page(F1.GenMenu ? 'gen-p gen-n' : 'gen-p', desk, side));
    // (what stands on the floor follows the screen's own work: a circuit once it is ready, none while it is made)
    const say = () => { const busy = map.classList.contains('busy') || !F1.Game.flow.track || !/^gen/.test(F1.Game.flow.track); const id = busy ? null : F1.Game.flow.track; if (st.lap !== id) { st.lap = id; draw(); if (show) show(id); } }, show = c.compact && plan(map);
    const mo = new MutationObserver(say); mo.observe(map, { attributes: true }); mo.observe(nm, { childList: true, characterData: true, subtree: true }); st.end = () => mo.disconnect();
    asWords($('.gen-ai span', stage), t => low(t.replace(/\s+/g, ' ')).replace(/\bai\b/i, 'AI')); asWords($('.country', stage), t => t.split(/\s+\/\s+/).map(x => PLACE[x] || low(x)).join(', '));
    st.lap = null; requestAnimationFrame(say); if (map.classList.contains('busy')) el.classList.add('is-busy');
  };
  // The places a circuit can be made in (js/genmenu.js): tiles as on the circuit page, the two night cities large.
  const PLACE = {}, proper = t => t.replace(/(^|\s)[a-z]/g, x => x.toUpperCase());
  function genPlaces(desk, rail) {
    const L = F1.GenMenu.places(), li = $$('.li', rail), end = h('div', 'gx-end');
    L.forEach(p => { PLACE[p.name.toUpperCase()] = proper(p.name); });
    $$('.gx-style', rail).forEach((e, k) => {
      const p = k ? L[k - 1] : null, bar = h('div', 'bar'), b = $('b', e), sm = $('small', e), was = $('canvas', e), night = !!p && p.hour != null && p.hour >= 20;
      b.textContent = proper(b.textContent); if (was) was.classList.add('not');
      e.classList.add(!p ? 'any' : night ? 'night' : 'spot');
      if (!p) { e.appendChild(h('span', 'ic-any', icon('dice'))); bar.append(b, sm); } else {
        const own = h('canvas', 'mine'); own._lap = { id: 'place-' + p.id, paint: (g, w, hh) => (night ? cityPic : groundPic)(g, w, hh, p) }; e.appendChild(own); if (seen) seen.observe(own); else requestAnimationFrame(() => lapNow(own));
        if (night) sm.textContent = 'Night race'; else sm.remove();
        bar.appendChild(b); if (night) bar.appendChild(sm);
      }
      bar.appendChild(h('i', 'at-it')); e.appendChild(bar);
    });
    const st0 = $('.gx-styles', rail); if (st0 && !st0.children.length) st0.remove();
    $$('.gx-lock', rail).forEach(b => { b.innerHTML = icon('lock') + icon('unlock'); });
    const id = $('.gx-id input', rail); if (id) id.placeholder = 'Type or paste one';
    // (two short ones to a row; training and the race stand below the list, which can scroll without them)
    li.forEach(e => { const n = $('.nm', e).textContent; if (/^(New|Save|Rename|Back|All) /.test(n)) e.classList.add('half'); });
    li.slice(-2).forEach(e => end.appendChild(e)); desk.appendChild(end);
  }
  // An open place: its ground under the hall's light, and one lap of such a map as thin as on the circuit page
  function groundPic(g, W, H, p) {
    const B = p.back || {}, R = F1.U.rng(p.id.length * 97 + p.id.charCodeAt(0)), WATER = '#2c5f80', lap = p.art ? outline({ id: p.id, pts: p.art }) : null, u = H / 66;
    let a = 1e9, b = 1e9, c1 = -1e9, d = -1e9; if (lap) for (let i = 0; i < lap.N; i++) { a = Math.min(a, lap.x[i]); b = Math.min(b, lap.y[i]); c1 = Math.max(c1, lap.x[i]); d = Math.max(d, lap.y[i]); }
    const pad = 8 * u, k = Math.min((W - pad * 2) / (c1 - a), (H - pad * 2) / (d - b)), ox = (W - (c1 - a) * k) / 2 - a * k, oy = (H - (d - b) * k) / 2 - b * k;
    const way = () => { g.beginPath(); for (let i = 0; i < lap.N; i++) g[i ? 'lineTo' : 'moveTo'](ox + lap.x[i] * k, oy + lap.y[i] * k); g.closePath(); };
    const many = (n, f) => { for (let i = 0; i < n * W / 200; i++) f(R() * W, R() * H * (B.water === 'side' ? 0.74 : 1), R()); };
    g.lineJoin = 'round'; g.fillStyle = B.water === 'round' ? WATER : B.ground || '#444'; g.fillRect(0, 0, W, H);
    if (B.water === 'round' && lap) { way(); g.fillStyle = g.strokeStyle = B.ground; g.lineWidth = 15 * u; g.stroke(); g.fill(); }
    if (/trees|forest/.test(B.rest)) many(B.rest === 'forest' ? 170 : 46, (x, y, r) => { g.fillStyle = r < 0.5 ? 'rgba(8, 20, 10, .5)' : 'rgba(150, 190, 110, .16)'; g.beginPath(); g.arc(x, y, (1.4 + r * 1.8) * u, 0, 6.3); g.fill(); });
    if (B.rest === 'houses') many(80, (x, y, r) => { g.fillStyle = r < 0.35 ? 'rgba(20, 14, 10, .4)' : `rgba(255, 232, 200, ${0.1 + r * 0.16})`; g.fillRect(Math.round(x / (7 * u)) * 7 * u, Math.round(y / (7 * u)) * 7 * u, (3 + r * 3) * u, 5 * u); });
    if (B.rest === 'peaks') many(13, (x, y, r) => { const q = (9 + r * 9) * u; g.fillStyle = 'rgba(255, 255, 255, .16)'; g.beginPath(); g.moveTo(x - q, y + q * 0.7); g.lineTo(x, y - q * 0.6); g.lineTo(x, y + q * 0.7); g.fill(); g.fillStyle = 'rgba(6, 10, 16, .3)'; g.beginPath(); g.moveTo(x + q, y + q * 0.7); g.lineTo(x, y - q * 0.6); g.lineTo(x, y + q * 0.7); g.fill(); });
    if (B.rest === 'runways') for (const q of [[-0.05, 0.98, 1.05, 0.12], [0.24, -0.1, 0.72, 1.1]]) { const X = q.map((v, i) => v * (i % 2 ? H : W)); g.setLineDash([]); g.strokeStyle = 'rgba(196, 200, 200, .34)'; g.lineWidth = 9 * u; g.beginPath(); g.moveTo(X[0], X[1]); g.lineTo(X[2], X[3]); g.stroke(); g.setLineDash([6 * u, 5 * u]); g.strokeStyle = 'rgba(255, 255, 255, .5)'; g.lineWidth = u; g.stroke(); g.setLineDash([]); }
    if (!B.rest && !B.water) { g.strokeStyle = 'rgba(255, 236, 200, .16)'; g.lineWidth = 1.4 * u; for (let y = 4 * u; y < H; y += 9 * u) { g.beginPath(); for (let x = 0; x <= W; x += 5) g.lineTo(x, y + Math.sin(x / (17 * u) + y) * 2.6 * u); g.stroke(); } }
    if (B.water === 'side') { g.fillStyle = WATER; g.beginPath(); g.moveTo(0, H); for (let x = 0; x <= W; x += 4) g.lineTo(x, H * 0.8 + Math.sin(x / (26 * u)) * 3 * u); g.lineTo(W, H); g.fill(); }
    const v = g.createRadialGradient(W / 2, H * 0.45, 0, W / 2, H * 0.45, W * 0.62); v.addColorStop(0, 'rgba(13, 18, 36, .18)'); v.addColorStop(1, 'rgba(13, 18, 36, .74)'); g.fillStyle = v; g.fillRect(0, 0, W, H);
    if (lap) { way(); g.strokeStyle = 'rgba(8, 12, 24, .6)'; g.lineWidth = 5 * u; g.stroke(); g.strokeStyle = '#fff'; g.lineWidth = 2.1 * u; g.stroke(); }
  }
  // A night city, from the road that leads into it: lit towers, and the traces of the cars. The boulevard runs
  // straight at its hotels; the marina has its towers and the wheel twice, the second time in the water.
  function cityPic(g, W, H, p) {
    const bay = p.id === 'bay', R = F1.U.rng(bay ? 41 : 23), u = H / 118, hz = H * (bay ? 0.63 : 0.6), LIT = bay ? ['#ffe9c2', '#bfe8ff', '#fff', '#7fd4ff'] : ['#ffd58a', '#ffb35c', '#fff0d0', '#ff9bd2'], SIGN = bay ? ['#39d0ff', '#ff6fb0', '#7dffcf', '#ffd36b'] : ['#ff3d8b', '#ffc23d', '#3fd9ff', '#ff6a3d', '#b86bff'];
    const fade = (x0, y0, x1, y1, L) => { const q = g.createLinearGradient(x0, y0, x1, y1); L.forEach((x, i) => q.addColorStop(i / (L.length - 1), x)); return q; }, glow = (x, y, r, col) => { const q = g.createRadialGradient(x, y, 0, x, y, r); q.addColorStop(0, col); q.addColorStop(1, 'rgba(0, 0, 0, 0)'); g.fillStyle = q; g.fillRect(x - r, y - r, r * 2, r * 2); };
    g.fillStyle = fade(0, 0, 0, hz, bay ? ['#050a1a', '#0b2342', '#2f7391'] : ['#0d0719', '#35143f', '#b4503f']); g.fillRect(0, 0, W, hz + 1);
    g.globalCompositeOperation = 'lighter'; glow(W * 0.5, hz, W * 0.42, bay ? 'rgba(60, 150, 180, .5)' : 'rgba(255, 130, 60, .55)'); g.globalCompositeOperation = 'source-over';
    const lights = [];
    const tower = (x, w, t, near) => {
      const y = hz - t, q = near ? 3.4 * u : 2.5 * u; g.fillStyle = near ? (bay ? '#0a1428' : '#170b1f') : bay ? '#143252' : '#43203f'; g.fillRect(x, y, w, t);
      for (let yy = y + 3 * u; yy < hz - 2 * u; yy += q * 1.25) for (let xx = x + 2 * u; xx < x + w - 2.4 * u; xx += q) if (R() < (near ? 0.62 : 0.4)) { g.globalAlpha = (near ? 0.55 : 0.3) + R() * 0.45; g.fillStyle = LIT[Math.floor(R() * LIT.length)]; g.fillRect(xx, yy, q * 0.62, q * 0.6); }
      g.globalAlpha = 1; if (!near) return;
      const col = SIGN[Math.floor(R() * SIGN.length)]; lights.push([x + w / 2, w, t, col]);
      g.save(); g.shadowColor = col; g.shadowBlur = 9 * u; g.fillStyle = col; if (R() < 0.6) g.fillRect(x, y - 1.4 * u, w, 2 * u); else { g.fillRect(x, y, 1.8 * u, t * 0.8); g.fillRect(x + w - 1.8 * u, y, 1.8 * u, t * 0.8); } g.restore();
    };
    for (let x = -4 * u; x < W; ) { const w = (12 + R() * 16) * u; tower(x, w, (18 + R() * 30) * u, false); x += w + 1.5 * u; }
    if (bay) for (let x = 6 * u; x < W * 0.66; ) { const w = (13 + R() * 13) * u; tower(x, w, (26 + R() * 40) * u, true); x += w + (3 + R() * 9) * u; }
    else for (const sd of [-1, 1]) for (let i = 0; i < 5; i++) { const w = (44 - i * 7) * u, x = W / 2 + sd * (W * 0.5 - i * W * 0.092) - w / 2; tower(x, w, (62 - i * 10 + R() * 9) * u, true); }
    if (bay) {
      const x = W * 0.82, r = 27 * u, y = hz - r - 5 * u; g.save(); g.strokeStyle = '#9fe6ff'; g.shadowColor = '#39d0ff'; g.shadowBlur = 8 * u; g.lineWidth = 1.7 * u; g.beginPath(); g.arc(x, y, r, 0, 6.3); g.stroke(); g.lineWidth = 0.6 * u; g.globalAlpha = 0.6; for (let i = 0; i < 14; i++) { g.beginPath(); g.moveTo(x, y); g.lineTo(x + Math.cos(i * 0.449) * r, y + Math.sin(i * 0.449) * r); g.stroke(); } g.globalAlpha = 1; g.lineWidth = 1.6 * u; g.beginPath(); g.moveTo(x - 11 * u, hz); g.lineTo(x, y); g.lineTo(x + 11 * u, hz); g.stroke(); g.fillStyle = '#fff'; for (let i = 0; i < 20; i++) { g.beginPath(); g.arc(x + Math.cos(i * 0.314) * r, y + Math.sin(i * 0.314) * r, 1.3 * u, 0, 6.3); g.fill(); } g.restore(); lights.push([x, r * 1.5, r * 1.6, '#39d0ff']);
      // the water, and everything again in it
      g.fillStyle = fade(0, hz, 0, H, ['#0e3350', '#050d1c']); g.fillRect(0, hz, W, H - hz); g.globalCompositeOperation = 'lighter';
      lights.forEach(([lx, w, t, col]) => { for (let y = hz + 2 * u; y < Math.min(H, hz + t); y += 2.6 * u) { g.globalAlpha = 0.5 * (1 - (y - hz) / t); g.fillStyle = R() < 0.5 ? col : LIT[Math.floor(R() * LIT.length)]; const l = w * (0.35 + R() * 0.6); g.fillRect(lx - l / 2 + (R() - 0.5) * 5 * u, y, l, 1.1 * u); } }); g.globalAlpha = 1;
      g.globalCompositeOperation = 'source-over'; g.fillStyle = '#ffe2a8'; for (let x1 = 3 * u; x1 < W; x1 += 9 * u) { g.beginPath(); g.arc(x1, hz, 1.2 * u, 0, 6.3); g.fill(); }
      // the road along the quay
      const quay = o => { g.beginPath(); g.moveTo(-10 * u, H + (6 - o) * u); g.bezierCurveTo(W * 0.3, H - (6 + o) * u, W * 0.6, H - (5 + o * 0.8) * u, W + 10 * u, H - (26 + o * 0.4) * u); };
      g.lineCap = 'round'; quay(4); g.strokeStyle = '#0a0f1c'; g.lineWidth = 21 * u; g.stroke(); traces([[0, '#fff3da'], [3.4, '#ffffff'], [9, '#ff4a3a'], [12, '#ff2d2d']], quay);
    } else {
      const X = W / 2, road = [[X - 3 * u, hz], [X + 3 * u, hz], [W * 1.12, H], [-W * 0.12, H]]; g.fillStyle = '#150d1c'; g.fillRect(0, hz, W, H - hz);
      g.globalCompositeOperation = 'lighter'; lights.forEach(([lx, w, t, col]) => { g.globalAlpha = 0.3; glow(lx, hz + 8 * u, w * 0.95, col); }); g.globalAlpha = 1; g.globalCompositeOperation = 'source-over';
      g.fillStyle = fade(0, hz, 0, H, ['#3a2430', '#1a141f']); g.beginPath(); road.forEach((q, i) => g[i ? 'lineTo' : 'moveTo'](q[0], q[1])); g.fill();
      const lane = o => { g.beginPath(); g.moveTo(X + o * 0.9 * u, hz); g.lineTo(X + o * W * 0.205, H); };
      g.strokeStyle = 'rgba(255, 255, 255, .55)'; g.lineWidth = 1.2 * u; g.setLineDash([5 * u, 6 * u]); [-2, -1, 1, 2].forEach(o => { lane(o); g.stroke(); }); g.setLineDash([]); g.strokeStyle = '#ffc23d'; g.lineWidth = 1.8 * u; lane(0); g.stroke();
      traces([[-2.7, '#fff3da'], [-2.3, '#ffe2a8'], [-1.65, '#ffffff'], [-1.35, '#fff3da'], [-0.6, '#fff3da'], [0.6, '#ff3a30'], [1.35, '#ff2d2d'], [1.65, '#ff5a3a'], [2.3, '#ff2d2d'], [2.7, '#ff5a3a']], lane);
      // palms at both kerbs
      for (const sd of [-1, 1]) [[0.2, 20], [0.33, 32], [0.47, 50]].forEach(([o, t]) => { const x = X + sd * o * W, y0 = hz + (o * 1.02) * (H - hz) * 0.62, y1 = y0 - t * u; g.strokeStyle = '#07040c'; g.lineWidth = t * 0.055 * u; g.beginPath(); g.moveTo(x, y0); g.quadraticCurveTo(x + sd * 1.5 * u, (y0 + y1) / 2, x, y1); g.stroke(); g.lineWidth = t * 0.05 * u; for (let i = 0; i < 9; i++) { const a = -0.35 - i * 0.305, l = t * 0.34 * u; g.beginPath(); g.moveTo(x, y1); g.quadraticCurveTo(x + Math.cos(a) * l * 0.7, y1 + Math.sin(a) * l * 0.9, x + Math.cos(a) * l, y1 + Math.sin(a) * l * 0.35 + l * 0.18); g.stroke(); } });
    }
    function traces(L, way) { g.save(); g.globalCompositeOperation = 'lighter'; g.lineCap = 'round'; L.forEach(([o, col]) => { way(o); g.strokeStyle = col; g.globalAlpha = 0.2; g.lineWidth = 4.6 * u; g.stroke(); g.globalAlpha = 0.9; g.lineWidth = 1.3 * u; g.stroke(); }); g.restore(); }
    g.fillStyle = fade(0, 0, 0, H, ['rgba(13, 18, 36, .12)', 'rgba(13, 18, 36, 0)', 'rgba(13, 18, 36, .3)']); g.fillRect(0, 0, W, H);
  }
  S.genSaved = (scr, c) => {
    const el = scr.el, W = $('.wk-body', el), hd = $('.gx-head', W), grid = $('.gx-grid', W), act = $('.gx-act', W), desk = h('div', 'desk sheet gen-d saved'), side = h('div', 'side');
    desk.appendChild(hd); desk.appendChild(grid); W.replaceWith(page('gen-p', desk, side));
    if (act) { side.appendChild(act); $$('.m-btn', act).forEach(b => { b.className = b.className.replace('m-btn', 'btn'); b.innerHTML = `<span class="keep">${b.textContent}</span>`; }); }
    let L = []; try { L = JSON.parse(localStorage.getItem('slip_maps') || '[]').filter(m => m && m.id && Array.isArray(m.pts)); } catch (e) { /* none */ }
    scr.items.forEach((it, k) => { if (!it.el.classList.contains('gx-card')) return; it.el.classList.add('pic'); const b = h('div', 'bar'), own = h('canvas', 'mine'); if (L[k]) { own._lap = { id: L[k].id, tr: outline(L[k]), w: 0.5 }; if (seen) seen.observe(own); } $('canvas', it.el).classList.add('not'); $('canvas', it.el).after(own); [...it.el.children].forEach(x => { if (x.tagName !== 'CANVAS') b.appendChild(x); }); it.el.appendChild(b);
      $$('small', b).forEach(s => { s.textContent = words(s.textContent).split(' / ').map(low).join(', ').replace(/\bai\b/i, 'AI').replace(/ km\b/i, ' km'); });
      it.onFocus = () => { st.lap = L[k] ? outline(L[k]) : null; draw(); }; });
    scr.cols = c.compact ? 1 : 3; scr.pickable = false; const go1 = $('.gx-empty .flag', el); if (go1) go1.innerHTML = icon('plus');
  };
  // (a saved circuit is kept as 96 points: enough to paint it)
  function outline(m0) {
    const m = Array.isArray(m0.pts[0]) ? Object.assign({}, m0, { pts: m0.pts.flat() }) : m0, n = m.pts.length / 2, N = n * 4, t = { id: m.id, N, x: [], y: [], nx: [], ny: [], tx: [], ty: [], ds: 1, drs: [], apexes: [] };
    const P = (i, o) => m.pts[((i + n) % n) * 2 + o], cr = (a, b, c1, d, u) => 0.5 * (2 * b + (c1 - a) * u + (2 * a - 5 * b + 4 * c1 - d) * u * u + (3 * b - a - 3 * c1 + d) * u * u * u);
    for (let i = 0; i < N; i++) { const k = Math.floor(i / 4), u = (i % 4) / 4; for (const [A, o] of [[t.x, 0], [t.y, 1]]) A.push(cr(P(k - 1, o), P(k, o), P(k + 1, o), P(k + 2, o), u)); }
    for (let i = 0; i < N; i++) { const a = (i + N - 1) % N, b = (i + 1) % N, dx = t.x[b] - t.x[a], dy = t.y[b] - t.y[a], l = Math.hypot(dx, dy) || 1; t.tx.push(dx / l); t.ty.push(dy / l); t.nx.push(-dy / l); t.ny.push(dx / l); }
    return t;
  }

  // ---- loading: the circuit is painted on the floor as it loads
  S.loading = (scr, c) => {
    const el = scr.el, o = c.opts, q = s => $(s, el), t = o.team; if (t) setTeam(t);
    q('.ld-3d').className = 'ld-off'; q('.ld-fade').remove(); q('.ld-num').remove();
    st.lap = o.tr || (o.def && F1.Premade && F1.Premade[o.def.id]) || null; st.p = 0;
    const km = q('.ld-km'); if (!st.lap && o.def) { const mo = new MutationObserver(() => { mo.disconnect(); try { st.lap = F1.Race.getTrack(o.def.id); draw(); } catch (e) { /* the numbers alone */ } }); mo.observe(km, { childList: true, characterData: true, subtree: true }); }
    q('.ld-track').textContent = short(o.def.name);
    const ses = $$('.ld-session span', el).map(e => words(e.textContent).split(' / ').map(x => low(x).replace(/\bq(\d)\b/, 'Q$1').replace('prix', 'Prix')).join(', ')), ct = q('.ld-country');
    q('.ld-session').remove(); ct.innerHTML = `${flag(o.def)}<span>${ses.join(', ')}</span>`;
    const card = q('.ld-left'), stats = q('.ld-stats'); card.classList.add('sheet');
    $$('span', stats).forEach(e => { e.textContent = e.textContent === 'KM' ? 'Kilometres' : low(e.textContent); });
    $$('b', stats).forEach(e => { if (e.textContent.trim().startsWith('--')) e.textContent = 'None yet'; });
    const dr = q('.ld-driver'), D1 = o.driver; dr.removeAttribute('style'); dr.innerHTML = `<i class="chip"></i><span><b>${esc(D1[0])} ${esc(D1[1])}</b><small>${esc(o.team.name)}, number ${D1[3]}</small></span>`;
    q('.ld-tip .lbl').remove();
    el.insertBefore((() => { const x = h('div', 'top'); x.appendChild(wordmark('')); return x; })(), el.firstChild);
  };

  // ---- the end of a session: the hall again, with the player's place on the wall; a quote panel, and its answers in a cross
  const MARKS = ['<svg class="qm" viewBox="0 0 40 28" aria-hidden="true"><path d="M2 26V14C2 7 6 3 13 2v6c-3 1-5 3-5 6h6v12zM22 26V14c0-7 4-11 11-12v6c-3 1-5 3-5 6h6v12z" fill="currentColor"/></svg>', '<svg class="qm end" viewBox="0 0 40 28" aria-hidden="true"><path d="M38 2v12c0 7-4 11-11 12v-6c3-1 5-3 5-6h-6V2zM18 2v12c0 7-4 11-11 12v-6c3-1 5-3 5-6H6V2z" fill="currentColor"/></svg>'];
  // what is known (a line in large type, the rest of it under that, and a word of advice), and what the team itself says
  const facts = L => (L && L.length ? `<ul>${L.map(x => `<li>${x}</li>`).join('')}</ul>` : '');
  const told = (text, L, tip) => h('div', 'say sheet', `<h3>${text}</h3>${facts(L)}${tip ? `<p>${tip}</p>` : ''}`);
  const quote = text => MARKS[0] + text + MARKS[1];
  const said = (text, L) => h('div', 'say sheet', `<blockquote>${quote(text)}</blockquote>${facts(L)}`);
  function cross(scr, L) {
    const w = h('div', 'cross n' + L.length), at = { 1: ['l'], 2: ['l', 'r'], 3: ['u', 'l', 'r'], 4: ['u', 'l', 'r', 'd'] }[L.length] || [];
    L.forEach((e, k) => { e.classList.add('ans', 'a-' + (at[k] || 'l')); w.appendChild(e); });
    // (each arrow is an answer's place, so it goes straight there)
    const go1 = { ArrowUp: 'u', KeyW: 'u', ArrowLeft: 'l', KeyA: 'l', ArrowRight: 'r', KeyD: 'r', ArrowDown: 'd', KeyS: 'd' }, was = scr.onKey;
    scr.onKey = c => { const k = at.indexOf(go1[c]), t = scr._long; if (t && /^(Arrow(Up|Down)|Key[WS])$/.test(c) && t.scrollHeight > t.clientHeight + 4 && was) return was(c); if (go1[c]) { if (k >= 0) F1.UI.setFocus(scr.items.findIndex(i => i.el === L[k])); return true; } return was ? was(c) : false; };
    return w;
  }
  // a table of the game's, in our type: its heads as words, the driver's name whole
  function table(tbl, o) {
    const t = $('table', tbl), n = $$('tr', t).length; tbl.classList.add('sheet'); tbl.style.setProperty('--n', n);
    $$('th', t).forEach(x => { x.textContent = ({ POS: '', DRIVER: 'Driver', TEAM: 'Team', TIME: 'Time', 'BEST LAP': 'Best lap', STOPS: 'Stops', GRID: 'Grid', PTS: 'Points', GAP: 'Gap', WINS: 'Wins', PODIUMS: 'Podiums', POLES: 'Poles' })[words(x.textContent)] || ''; });
    $$('tr', t).forEach(r => { const c = r.children[1]; if (!c || c.tagName !== 'TD') { const l = $('.cutline td, td[colspan]', r); if (l) l.textContent = low(l.textContent); return; }
      const nm = c.lastChild; if (nm && nm.nodeType === 3) nm.data = nm.data.split(' ').map(w => (w === w.toUpperCase() ? w.split('-').map(low).join('-') : w)).join(' ');
      $$('td', r).forEach(d => { if (/^(DNF|NO TIME|FASTEST|POLE)$/.test(d.textContent.trim())) d.textContent = ({ DNF: 'Did not finish', 'NO TIME': 'No time', FASTEST: 'Fastest', POLE: 'Pole' })[d.textContent.trim()]; else if (d.textContent.trim() === '-') d.classList.add('no'); }); });
    return tbl;
  }
  const answers = (scr, LBL) => scr.items.map(it => { const s = $('span', it.el), t = words(s.textContent); const x = LBL && LBL(t); if (x) s.classList.add('keep'); s.textContent = x || t; s.dataset.label = ''; return it.el; });
  const lead = (scr, title, sub, list, q, a) => { const wrap = $('.menu-wrap', scr.el), side = h('div', 'side'); if (q) side.appendChild(q); side.appendChild(a); const p = page('flip', side, list);
    const t = bar(scr, null, title, sub ? `<span>${sub}</span>` : ''); wrap.replaceWith(t, p, prompts([['all', 'Select'], ['Enter', 'Confirm']])); if (st.own) scr.el.insertBefore(st.own, scr.el.firstChild); };
  S.results = (scr, c) => {
    const el = scr.el, race = c.opts.race, res = race.result, me = F1.Game.spectate ? null : race.player, tbl = table($('.res-scroll', el)), db = $('.debrief', el), k = me ? res.indexOf(me) : -1;
    const F0 = db ? $$('.db-l span', db).map(e => e.innerHTML) : [], tip = db && $('.db-tip', db) ? $('.db-tip', db).textContent.replace(/^Tip: /, '') : '', tro = db ? $$('.db-tro', db).map(e => `${icon('trophy')}<b>${esc(e.childNodes[1].textContent)}</b> ${$('span', e).textContent}`) : [];
    if (db && $('.db-pb', db)) F0.push('<b>Best result at this circuit</b>');
    const cap = t => t.charAt(0).toUpperCase() + t.slice(1), w = res[0], q = me ? told(F0[0], F0.slice(1).concat(tro), tip ? esc(cap(tip)) : '') : told(`<b>${esc(w.driver.first)} ${esc(w.driver.last)}</b> wins for ${esc(w.team.name)}`, []);
    const ch = F1.Game.flow && F1.Game.flow.kind === 'champ' && F1.Game.champ;
    if (!me) setTeam(w.team);
    st.wall = me ? (me.finished ? 'P' + (k + 1) : 'OUT') : w.driver.last.toUpperCase();
    lead(scr, 'Race result', `${flagOf(race.track.id)}${esc(short(race.track.name))}${ch ? `, round ${ch.round + 1} of ${T().DEFS.length}` : ''}`, tbl, q, cross(scr, answers(scr))); scr._long = tbl;
  };
  const flagOf = id => { const d = T().byId(id); return d ? flag(d) : ''; };
  S.standings = (scr, c) => {
    const el = scr.el, ch = F1.Game.champ, tbl = table($('.res-scroll', el)), D1 = $$('.debrief', el), done = !!$('.summary.champ', el), L = Object.values(ch.table).sort((a, b) => b.pts - a.pts || b.wins - a.wins), k = L.findIndex(r => r.player), me = L[k], w = L[0];
    const db = D1.find(d => $('.db-tip', d)), tro = D1.map(d => $('.db-tro', d)).filter(Boolean).map(e => `${icon('trophy')}<b>World Champion</b> ${$('span', e).textContent}`);
    const q = done ? told(`<b>${esc(w.name)}</b> is World Champion with ${esc(w.team)}, on ${w.pts} points`, tro) : db ? said(esc($('.db-tip', db).textContent), $$('.db-l span', db).map(e => e.innerHTML)) : k === 0 ? told(`You lead the championship with <b>${me.pts}</b> points`) : me ? told(`<b>${w.pts - me.pts}</b> points to the lead`) : null;
    st.wall = me ? 'P' + (k + 1) : '';
    lead(scr, done ? 'Final standings' : 'Standings', `${ch.career ? (c.compact ? 'Season ' : 'Career, season ') + ch.career.season : 'Championship'}, ${c.compact ? 'round ' + (ch.round + 1) : `after round ${ch.round + 1} of ${T().DEFS.length}`}`, tbl, q, cross(scr, answers(scr, t => (/^NEXT ROUND/.test(t) ? 'Next: ' + short(T().DEFS[ch.round + 1].name) : '')))); scr._long = tbl;
  };
  S.quali = (scr, c) => {
    const el = scr.el, o = c.opts, tbl = table($('.res-scroll', el)), me = o.rows.find(r => r.me), cut = o.cut, ld = o.rows[0], out = me && me.out;
    const gap = me && me.t != null && me !== ld ? (me.t - ld.t).toFixed(3) : '';
    const q = !me ? null : me.t == null ? told('No time set') : told(me === ld ? 'Fastest of all' : `<b>${gap}</b> s to the fastest lap`, [`Your lap <b>${F1.U.fmtTime(me.t)}</b>`].concat(cut != null ? [out ? '<b>Eliminated</b>' : '<b>Through</b> to the next session'] : []));
    st.wall = me ? 'P' + me.pos : o.name || '';
    const SAY = t => (/^QUIT/.test(t) ? low(t) : t.split(' ').map((x, i) => (/^(Q\d|P\d+)$/.test(x) ? x : i ? x.toLowerCase() : low(x))).join(' '));
    lead(scr, o.practice ? 'Practice' : `Qualifying ${o.name}`, `${o.round ? `Round ${o.round} of ${T().DEFS.length}, ` : ''}${esc(short(o.track))}`, tbl, q, cross(scr, answers(scr, SAY))); scr._long = tbl;
  };
  S.ttend = (scr, c) => {
    const el = scr.el, N = $$('.pf-stats > div', el).map(e => [$('b', e).textContent, $('span', e).textContent]), tip = $('.db-tip', el), tr = c.opts.race.track;
    const card = h('div', 'sheet tt-n', `<canvas data-lap="${tr.id}" data-w=".9"></canvas><dl>${N.map(x => `<div><dt>${x[1]}</dt><dd>${/^-/.test(x[0]) ? 'No time' : x[0]}</dd></div>`).join('')}</dl>`);
    st.wall = c.opts.race.player.bestLap ? F1.U.fmtTime(c.opts.race.player.bestLap) : 'NO TIME';
    lead(scr, 'Time trial', `${flagOf(tr.id)}${esc(short(tr.name))}`, card, tip ? told(esc(tip.textContent).replace(/(\d) s\b/g, '$1\u00a0s')) : null, cross(scr, answers(scr))); lapsIn(el); $('.page', el).classList.add('tt-p');
  };
  S.offers = (scr, c) => {
    const el = scr.el, G1 = F1.Game, ch = G1.champ, ks = G1.careerOffers(), TM = D().TEAMS, now = G1.flow.team, row = h('div', 'bids'), q = h('div', 'say sheet', '<blockquote></blockquote>'), bq = $('blockquote', q);
    row.style.setProperty('--n', ks.length);
    scr.items.forEach((it, k) => {
      const t = TM[ks[k]], up = t.rating - TM[now].rating, e = it.el = h('div', 'bid pic', `<div class="bar"><b>${esc(t.name)}</b><span>${ks[k] === now ? 'Your team now' : 'New team'}</span></div><div class="nums"><div><b class="no">${t.rating}</b><span>Car rating${up ? `<br>${up > 0 ? '+' + up : up} on your car now` : ''}</span></div><div><b>P${G1.careerTarget(ks[k])}</b><span>Expected each round</span></div><div><b>${esc(t.engine)}</b><span>Power unit</span></div></div>`);
      row.appendChild(e);
      it.onFocus = () => { bq.innerHTML = quote(`We expect <b>P${G1.careerTarget(ks[k])}</b> each round.`); st.wall = first(t).toUpperCase(); setTeam(t); draw(); };
    });
    $('.wk-body', el).replaceWith(bar(scr, null, 'Contract offers', `<span>Season ${ch.career.season + 1}</span><span>Reputation ${ch.career.rep}</span>`), page('offer', q, row));
    scr.pickable = false; footKeys(el);
  };
  S.pause = (scr, c) => {
    const el = scr.el, wrap = $('.menu-wrap', el), info = $('.pause-info', el), race = c.opts.race, tabs = h('div', 'tabs ptabs'), top = h('div', 'top');
    scr.items.forEach(it => { const e = it.el; e.className = 'mi tab'; e.innerHTML = `<span data-label>${low(e.textContent)}</span>`; tabs.appendChild(e); });
    top.appendChild(tabs); wrap.replaceWith(top);
    const R1 = $$('.sm-r', info).map(e => [$('span', e).textContent, words($('b', e).textContent)]), who = $('.sm-t', info).textContent, P = R1.find(r => r[0] === 'Position'), dash = v => (/^-/.test(v) ? 'No time' : v);
    const card = h('div', 'sheet p-card', `<div class="p-h"><h2>${esc(short(race.track.name))}</h2><p>${/^WATCHING/.test(who) ? 'Watching ' + esc(low(words(who).slice(9))) : 'Paused'}</p></div><canvas data-lap="${race.track.id}" data-w=".7"></canvas>${P ? `<div class="p-p"><b>${P[1]}</b><span>Position</span></div>` : ''}<dl>${R1.filter(r => r !== P).map(r => `<div><dt>${r[0]}</dt><dd>${esc(dash(r[1]).replace(/^([A-Z]+) /, (m, a) => low(a) + ', '))}${r[0] === 'Tyres' && r[1].endsWith('%') ? ' worn' : ''}</dd></div>`).join('')}</dl>`);
    info.replaceWith(card); el.appendChild(prompts([['side', 'Select'], ['Enter', 'Confirm'], ['Esc', 'Resume']])); scr.nav = 'h'; lapsIn(el);
  };

  // ================= the HUD =================
  const HS = () => F1.HUD.set;
  let e = null, rows = [], R = 1, gr = null, gt = null, box = null, model = null, lastRev = '';
  const HUD = {
    build(b, m) {
      box = b; model = m; lastRev = '';
      const cells = n => '<i></i>'.repeat(n);
      b.innerHTML = `
        <div class="h-spot l"></div><div class="h-spot r"></div>
        <div class="h-l hp"><div class="h-pos"><span class="p"><b data-k="pos"></b><small data-k="of"></small></span><span class="lap"><small>Lap</small><b data-k="lap"></b></span></div><div class="h-tw"></div></div>
        <div class="h-r hp"><div class="h-cur"><b data-k="cur"></b><span data-k="delta"></span></div><div class="h-sec">${cells(3)}</div><div class="h-lt"><div><span data-k="lastl">Last</span><b data-k="last"></b></div><div><span>Best</span><b data-k="best"></b></div></div><div class="h-more" data-k="more"></div></div>
        <div class="h-c"><div class="h-flag" data-k="flag"><i></i><b data-k="flagt"></b><span data-k="flags"></span></div><div class="h-lamps hp">${cells(5)}</div><div class="h-msgs"></div><div class="h-big" data-k="big"></div></div>
        <div class="h-d"><div class="h-tell"><i data-k="man">Manual</i><i data-k="dmg">${icon('warning')}<span data-k="dmgt"></span></i><i data-k="win">${icon('tyre')}<span data-k="wint"></span></i><i data-k="box">Box</i><i data-k="lim">Limiter</i><i data-k="xm">Aero X</i><i data-k="ot">Overtake</i></div>
          <div class="h-bar hp"><canvas class="h-rev"></canvas><div class="h-gear" data-k="gear"></div><div class="h-spd"><b data-k="speed"></b><span><em data-k="unit"></em><em data-k="rpm"></em></span></div><div class="h-ped"><i><u data-k="thr"></u></i><i><u data-k="brk"></u></i></div>
            <div class="h-bat" data-k="bat"><div class="l"><span data-k="batl"></span><b data-k="soc"></b></div><div class="m"><i data-k="fill"></i></div><small data-k="batn"></small></div>
            <div class="h-tyr"><canvas></canvas><div><b data-k="comp"></b><span data-k="wear"></span><span data-k="hurt"></span></div></div></div></div>
        <div class="h-map hp"><canvas></canvas></div>
        <div class="h-pit hp"><h3>Pit stop</h3><p data-k="adv"></p><div class="ty"></div><p class="hint" data-k="pith"></p></div>
        <div class="h-hint hp"></div>
        <div class="h-mouse hp"><div><i class="dz"></i><i class="o"></i><i class="r"></i></div><span data-k="mm"></span></div>`;
      const q = s => $(s, b);
      e = { tw: q('.h-tw'), sec: $$('.h-sec i', b), lamps: q('.h-lamps'), lamp: $$('.h-lamps i', b), msgs: q('.h-msgs'), pit: q('.h-pit'), pitRow: q('.h-pit .ty'), hint: q('.h-hint'), mouse: q('.h-mouse'), dz: q('.h-mouse .dz'), mo: q('.h-mouse .o'), mr: q('.h-mouse .r'), sl: q('.h-spot.l'), sr: q('.h-spot.r'), map: q('.h-map canvas'), rev: q('.h-rev'), tyr: q('.h-tyr canvas') };
      for (const x of $$('[data-k]', b)) e[x.dataset.k] = x;
      size(); addEventListener('resize', size);
    },
    setup(m) {
      const S1 = HS();
      e.tw.textContent = '';
      rows = Array.from({ length: m.tt ? 0 : m.cars }, () => { const r = h('div', 'tw', '<b></b><i></i><u></u><span></span><em></em>'); e.tw.appendChild(r); return { el: r, c: r.children, key: '' }; });
      S1.on(box, 'full', false); S1.on(box, 'busy', false); S1.on(box, 'told', false);   // (the writer remembers what it set last: told, before the class is written over)
      box.className = (m.sim ? 'sim' : 'arc') + (m.tt ? ' tt' : '') + (m.touch ? ' touch' : '');
      S1.text(e.of, '/' + m.cars); S1.text(e.unit, m.units.toLowerCase());
      e.msgs.textContent = ''; S1.on(e.big, 'show', false);
      e.hint.innerHTML = m.hints.map(([k, t]) => `<span class="k">${k.split(' ').map(x => (x === '/' ? '' : `<span class="key">${esc(x)}</span>`)).join(' ')}</span><span>${low(t)}</span>`).join('');
      S1.on(e.man, 'show', m.manual); size();
    },
    update(m) {
      const { text, on, style, cls } = HS(), U = F1.U;
      text(e.speed, m.speed); text(e.gear, m.gear); text(e.pos, m.pos);
      text(e.lap, m.tt ? m.lap : m.lap + '/' + m.laps);
      text(e.cur, U.fmtTime(m.time.cur));
      text(e.last, m.time.last ? U.fmtTime(m.time.last) : 'No time'); text(e.best, m.time.best ? U.fmtTime(m.time.best) : 'No time');
      text(e.delta, m.time.delta == null ? '' : U.fmtGap(m.time.delta)); if (m.time.delta != null) cls(e.delta, m.time.delta > 0 ? 'up' : 'down');
      on(e.cur.parentNode, 'long', m.time.cur >= 600 || Math.abs(m.time.delta || 0) >= 100);
      for (let k = 0; k < 3; k++) cls(e.sec[k], m.sectors[k] || '');
      on(e.lamps, 'on', m.lights.show); if (m.lights.show) for (let k = 0; k < 5; k++) on(e.lamp[k], 'on', k < m.lights.on);
      style(e.sl, 'opacity', m.spot.l.toFixed(2)); style(e.sr, 'opacity', m.spot.r.toFixed(2));
      on(e.ot, 'show', !!m.overtake); on(e.ot, 'go', m.overtakeOn); text(e.ot, m.overtakeOn ? 'Overtake on' : 'Overtake');
      on(e.xm, 'show', m.xmode); on(e.xm, 'on', m.xmode); on(e.lim, 'show', m.limiter); on(e.lim, 'on', m.limiter); on(e.box, 'show', m.boxing); on(e.box, 'on', m.boxing);
      on(e.hint, 'on', m.hintsOn && !m.touch);
      if (m.fast) {
        revs(m);
        style(e.thr, 'transform', `scaleY(${m.thr.toFixed(2)})`); style(e.brk, 'transform', `scaleY(${m.brk.toFixed(2)})`);
        if (m.soc != null) { style(e.fill, 'transform', `scaleX(${m.soc.toFixed(3)})`); text(e.soc, Math.round(m.soc * 100) + '%'); on(e.bat, 'dep', m.deploying); on(e.bat, 'harv', m.harvesting); on(e.bat, 'low', m.soc < 0.15 && !m.deploying && !m.harvesting); }
      }
      if (m.slow) {
        const hk = doc.documentElement.style.getPropertyValue('--hud-k'); if (hk !== e.hk) { e.hk = hk; size(); }   // (the player's HUD size, changed from the pause menu)
        text(e.rpm, Math.round(m.rpm / 100) * 100 + ' rpm');
        on(e.bat, 'none', m.soc == null); text(e.batl, 'Battery'); text(e.batn, m.harvLimit ? 'Harvest limit reached' : (['Balanced', 'Hotlap', 'Charge'][m.ersMode] || 'Balanced') + (m.deploying ? ', giving power' : m.harvesting && m.ersMode !== 2 ? ', charging' : ''));
        cls(e.flag, 'h-flag' + (m.flag.kind ? ' on ' + m.flag.kind : '')); { const f = m.flag.text.split(/\s{2,}/); text(e.flagt, f[0]); text(e.flags, f[1] || ''); }
        on(e.win, 'show', m.pitOpen && m.sim); if (m.pitOpen) text(e.wint, 'Pit window: ' + low(F1.Car.COMPOUNDS[m.pitTyre].name));
        F1.HUD.set.html(e.more, [m.penalty ? `<span class="bad">+${m.penalty} s penalty</span>` : '', m.warnings ? `<span>${m.warnings} ${m.warnings > 1 ? 'warnings' : 'warning'}</span>` : '', m.sim ? `<span>${m.fuel.toFixed(1)} kg fuel</span>` : ''].join(''));
        const d = m.damage; on(e.dmg, 'show', d.any); on(e.dmg, 'bad', d.any); if (d.any) text(e.dmgt, low(d.list[0]));
        if (m.sim) { tyres(m); const t = m.tyre; text(e.comp, low(t.name)); cls(e.comp, 'c-' + t.id); text(e.wear, `${Math.round(t.wear * 100)}% worn`); text(e.hurt, t.note ? low(t.note) : `${Math.round(t.temp)} \u00b0C`); on(e.hurt, 'bad', !!t.note); }
      }
      if (m.tower.fresh) tower(m);
      if (m.touch && m.slow) busy();
    },
    message(o) { const sub = String(o.sub || '').split(' > ').join(' TO ').split('  /  ').join(', '), d = h('div', 'h-msg ' + o.kind, `<b>${o.text}</b>${sub ? `<small>${sub}</small>` : ''}`); e.msgs.appendChild(d); while (e.msgs.children.length > 3) e.msgs.firstChild.remove(); busy(); setTimeout(() => { d.remove(); if (e) busy(); }, o.dur * 1000); },
    big(text) { const b = e.big; HS().text(b, text); b.classList.remove('show'); void b.offsetWidth; b.classList.add('show'); clearTimeout(b._t); busy(); b._t = setTimeout(() => { b.classList.remove('show'); if (e) busy(); }, 1400); },
    map(m, d) {
      const px = Math.round(20 * R * 10), k = Math.max(1, R);
      if (e.mapK !== k) { e.mapK = k; e.look = { ...Skin.draw('minimap', {}) }; for (const n in e.look) if (typeof e.look[n] === 'number') e.look[n] *= k; }
      d(e.map, px, e.look);
    },
    pit(o) {
      e.pit.classList.toggle('on', !!o); box.classList.toggle('pitting', !!o); if (!o) return;
      const S1 = HS(); S1.html(e.adv, o.advice); S1.text(e.pith, o.hint);
      S1.html(e.pitRow, o.tyres.map(c => `<div data-c="${c}" class="c-${c}${c === o.sel ? ' sel' : ''}"><i></i><u>${low(F1.Car.COMPOUNDS[c].name)}</u></div>`).join(''));
    },
    mouse(o) { const { on, style, text } = HS(); on(e.mouse, 'on', !!o); if (!o) return; style(e.dz, 'width', o.dead * 100 + '%'); style(e.mr, 'left', (50 + o.raw * 50).toFixed(1) + '%'); style(e.mo, 'left', (o.out < 0 ? 50 + o.out * 50 : 50).toFixed(1) + '%'); style(e.mo, 'width', (Math.abs(o.out) * 50).toFixed(1) + '%'); text(e.mm, o.locked ? 'Mouse steering' : 'Mouse steering, cursor mode'); },
    remove() { removeEventListener('resize', size); e = null; rows = []; },
  };
  const REVW = 520;
  // a phone has one place for the small map, a message and the lamps: the map waits. (A class: :has() here would be looked at again at every figure written)
  let hintEl = null;
  function busy() { if (!box.classList.contains('touch')) return; if (!hintEl || !hintEl.isConnected) hintEl = $('#hint'); const told = !!(e.msgs.firstChild || e.lamps.classList.contains('on') || e.big.classList.contains('show') || hintEl && hintEl.classList.contains('on')); HS().on(box, 'told', told); HS().on(box, 'busy', told || e.flag.classList.contains('on')); }   // (a flag can stay for laps: it hides the map, never the pit and damage chips)
  function size() {
    if (!e) return;
    R = rem() / 10; lastRev = '';
    // (the whole field, down to the map's edge and no further)
    if (model && model.cars) box.style.setProperty('--rh', clamp((innerHeight / R / 10 / (parseFloat(getComputedStyle(doc.documentElement).getPropertyValue('--hud-k')) || 1) - 38.6) / model.cars, 1.9, 2.8).toFixed(2) + 'rem');
    const C = F1.HUD.canvas, W = (e.rev.parentNode.offsetWidth || 800 * R);
    gr = C(e.rev, W, 14 * R); gr.w = W; gt = C(e.tyr, 96 * R, 92 * R); const M = model && model.touch ? (innerHeight > innerWidth ? 100 : 150) : 200; C(e.map, M * R, M * R);
  }
  // the order: everyone when asked for or in the first moments of a lap, else the cars either side of the player
  function tower(m) {
    const { style, cls, on } = HS(), t = m.tower, full = !t.short && !m.touch, n = m.touch ? 1 : 2;
    const mid = clamp(t.me, n, Math.max(n, t.n - 1 - n));
    on(box, 'full', full);
    for (let k = 0; k < t.n; k++) {
      const r = rows[k], c = t.rows[k]; if (!r) break;
      style(r.el, 'display', full || Math.abs(k - mid) <= n ? '' : 'none');
      if (r.key === c.key) continue; r.key = c.key;
      r.c[0].textContent = c.pos; r.c[1].style.background = c.color; r.c[2].textContent = c.code; r.c[3].textContent = c.gap === 'LEADER' ? 'Leader' : c.gap === 'PIT' ? 'In pit' : c.gap; r.c[4].textContent = m.sim ? c.tyre : ''; r.c[4].className = 'c-' + c.tyre;
      cls(r.el, 'tw' + (c.me ? ' me' : '') + (c.fastest ? ' fl' : '') + (c.pit ? ' pit' : '') + (c.out ? ' out' : ''));
    }
  }
  // the revs along the strip's top edge: fifteen lamps, the way the wheel's own go out from the left
  function revs(m) {
    const k = (m.blink ? 'b' : '') + m.lit + m.shift; if (k === lastRev) return; lastRev = k;
    const w = gr.w, hh = 14 * R, gap = 4 * R, s = (w + gap) / 15;
    gr.clearRect(0, 0, w, hh);
    for (let i = 0; i < 15; i++) { gr.fillStyle = m.shift ? (m.blink ? '#5fb2ff' : '#1b3352') : i >= m.lit ? 'rgba(201,214,242,.18)' : i < 5 ? '#2fd17a' : i < 10 ? '#ff4a3d' : '#5fb2ff'; gr.fillRect(i * s, 0, s - gap, hh); }
  }
  const HEAT = ['#3d8bff', '#46c8dc', '#2fd17a', '#ffbe1e', '#ff3c30'];
  // the four tyres and the wings from above: heat is the colour, wear empties them, what is broken is red
  function tyres(m) {
    const g = gt, k = R, P = m.damage.parts;
    g.clearRect(0, 0, 96 * k, 92 * k);
    const part = (a, x, y, w, hh) => { const v = P[a] || 0; g.fillStyle = v > 0.08 ? (v > 0.5 ? '#ff4a3d' : '#ffbe1e') : 'rgba(201,214,242,.34)'; g.fillRect(x * k, y * k, w * k, hh * k); };
    part('fwL', 16, 0, 31, 6); part('fwR', 49, 0, 31, 6); part('nose', 44, 6, 8, 16); part('podL', 34, 34, 9, 30); part('podR', 53, 34, 9, 30); part('floor', 45, 24, 6, 50); part('rw', 24, 86, 48, 6);
    m.tyre.wheels.forEach((w, n) => {
      const x = n % 2 ? 68 : 8, y = n < 2 ? 12 : 50, tw = 20, th = 32, v = clamp(1 - w.wear, 0, 1);
      g.fillStyle = 'rgba(201,214,242,.18)'; g.fillRect(x * k, y * k, tw * k, th * k);
      if (w.off) { g.strokeStyle = '#ff4a3d'; g.lineWidth = 2 * k; g.strokeRect((x + 1) * k, (y + 1) * k, (tw - 2) * k, (th - 2) * k); return; }
      g.fillStyle = HEAT[w.state + 2]; g.fillRect(x * k, (y + th * (1 - v)) * k, tw * k, th * v * k);
      if (w.puncture) { g.fillStyle = '#ff4a3d'; g.fillRect(x * k, y * k, tw * k, th * k); g.strokeStyle = '#fff'; g.lineWidth = 2 * k; g.beginPath(); g.moveTo(x * k, y * k); g.lineTo((x + tw) * k, (y + th) * k); g.stroke(); }
    });
  }

  const def = {
    id: 'studio', name: 'Studio', _: { hall, stand, lens, paintOf, FRONT, PAINT, WALL, st, lapLines },
    mount() { vars(null); }, unmount() { const r = doc.documentElement.style; r.removeProperty('--pa'); r.removeProperty('--pb'); },
    bg, showroom, parts, screens: S, hud: HUD,
    draw: {
      trackmap: { edge: null, s1: '#fff', s2: '#97a2b9', s3: '#5fb2ff', mono: '#fff', overtake: '#2fd17a', num: '#b9c2d5', font: '600 14px "Exo 2", sans-serif' },
      minimap: { pad: 12, edge: null, line: '#dfe5f0', lineW: 4, start: '#ff5c4f', startL: 14, me: '#fff', meEdge: '#0d1220', meR: 7, meW: 3, carR: 4.5, carEdge: '#0d1220', carW: 1.5 },
    },
  };
  Skin.register(def);
})(typeof window !== 'undefined' ? window : globalThis);
