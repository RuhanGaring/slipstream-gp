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
  const RUN = { u: 0.9, floor: -0.60, wall: 0.50, k: 1 };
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
    const key = [w, h, o.view.pos, o.view.at, o.view.fov, o.view.shift, o.level, o.lu].join();
    let lm = lights.get(key);
    if (!lm) { if (lights.size > 5) lights.delete(lights.keys().next().value); lights.set(key, lm = lightMap(L, { lu: o.lu == null ? 1.5 : o.lu, level: o.level })); }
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
  // One camera for nearly every screen, so the hall stands still while the desk in front of it changes
  function sceneOf(name, w, hh) {
    const p = phone(), up = hh > w;
    const s = { view: p ? (up ? camera(w, hh, 0.52, 0.94, 0.40) : camera(w, hh, 0.70, 0.52, 0.74)) : camera(w, hh, 0.633, 0.575, name === 'team' ? 0.755 : 0.72), level: 1, car: true, sign: 'team' };
    if (name === 'title') { s.view = up ? camera(w, hh, 0.5, 0.96, 0.60) : camera(w, hh, 0.56, 0.60, 0.80); s.sign = 'game'; }
    if (/^(settings|gfxadv|controls|keys|wheel|wheelmap|wheelcal|profile|gen|genSaved|setup|carsetup|results|standings|quali)$/.test(name)) s.level = 0.72;
    if (name === 'track') { s.car = false; s.sign = null; s.lap = true; }
    if (name === 'driver') s.sign = 'number';
    return s;
  }
  const st = { cv: null, g: null, kind: null, screen: '', team: null, was: null, t: 1, at: 0, driver: 0, img: new Map(), raf: 0, live: false, lap: null };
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
  const lastName = t => t.drivers[st.driver || 0];
  function signs(s, L, team) {
    const w = L.w, hh = L.h, out = [];
    const put = (text, x0, x1, base, high, o) => {
      const a = L.hit(x0 * w, base * hh), b = L.hit(x1 * w, base * hh), c = L.hit(x0 * w, (base - high) * hh);
      out.push(Object.assign({ text, u: a[1], y: a[2], size: (c[2] - a[2]) / 0.7, wide: b[1] - a[1] }, o));
    };
    const up = hh > w;
    if (s.sign === 'game') put('SLIPSTREAM', up ? 0.05 : 0.05, up ? 0.95 : 0.955, up ? 0.30 : 0.42, 0.30, { color: '#97a2bd', weight: 800 });
    else if (s.sign === 'number' && team) put(String(lastName(team)[3]), up ? 0.2 : 0.40, 0.9, up ? 0.22 : 0.395, up ? 0.12 : 0.27, { color: '#8e99b4', weight: 700 });
    else if (s.sign === 'team' && !team) put('SLIPSTREAM', up ? 0.05 : 0.325, up ? 0.95 : 0.93, up ? 0.20 : 0.36, up ? 0.1 : 0.2, {});
    else if (s.sign === 'team' && team) put(first(team).toUpperCase(), up ? 0.05 : 0.325, up ? 0.95 : 0.93, up ? 0.20 : 0.385, up ? 0.1 : 0.235, {});
    return out;
  }
  function paintHall(g, w, hh, team, o) {
    const s = sceneOf(st.screen, w, hh), L0 = lens(s.view, w, hh);
    return { s, L: hall(g, w, hh, Object.assign({ view: s.view, paint: paintOf(team), from: st.was && paintOf(st.was), t: st.t, sign: signs(s, L0, team), level: s.level, extra: s.lap && st.lap ? st.lap : null, run: s.lap ? null : undefined }, o)) };
  }
  function draw() {
    if (!st.raf) st.raf = requestAnimationFrame(now => { st.raf = 0; frame(now); });
  }
  function frame(now) {
    if (st.t < 1) st.t = Skin.still() ? 1 : clamp((now - st.at) / 350, 0, 1);
    if (st.kind === 'show') { if (F1.R3Show) F1.R3Show.repaint(); } else if (st.cv && (st.kind === 'menu' || st.kind === 'load')) {
      const d = Math.min(1.5, G.devicePixelRatio || 1), w = Math.round(innerWidth * d), hh = Math.round(innerHeight * d), g = st.g;
      if (st.cv.width !== w || st.cv.height !== hh) { st.cv.width = w; st.cv.height = hh; }
      const load = st.kind === 'load';
      const { s, L } = paintHall(g, w, hh, st.team, load ? { t: 1, from: null, parts: runs(st.p || 0), sign: [], level: 1 } : null);
      if (s.car && !load) {
        const a = photo(st.team), b = st.was && st.t < 1 ? photo(st.was) : null, k = smooth(0.25, 0.8, st.t);
        if (b && b.ok) stand(g, L, s.view, b, 1 - k);
        if (a.ok) stand(g, L, s.view, a, b ? k : 1);
      }
    }
    if (st.t < 1) draw(); else st.was = null;
  }
  // loading: the three run one after another with what is loaded
  const runs = p => [clamp(p * 1.5, 0, 1), clamp(p * 1.5 - 0.25, 0, 1), clamp(p * 1.5 - 0.5, 0, 1)];
  function setTeam(t) {
    if (t === st.team) return;
    vars(t);
    if (st.team !== undefined && st.kind) { st.was = st.team; if (!st.was) st.was = null; st.from = true; st.t = 0; st.at = performance.now(); }
    st.team = t; draw();
  }
  const bg = {
    mount(host) { st.cv = h('canvas'); st.g = st.cv.getContext('2d', { willReadFrequently: false }); host.appendChild(st.cv); addEventListener('resize', again); if (doc.fonts) doc.fonts.load('800 20px "Exo 2"').then(draw); },
    unmount() { removeEventListener('resize', again); cancelAnimationFrame(st.raf); st.raf = 0; st.cv = st.g = null; st.kind = null; lights.clear(); },
    screen(name) { st.screen = name; if (F1.Game && F1.Game.flow) { st.driver = F1.Game.flow.driver || 0; setTeam(teamFor(name)); } draw(); },
    set(kind) { st.kind = kind; st.p = 0; if (st.cv) st.cv.style.display = kind === 'show' ? 'none' : ''; if (!kind && st.cv) setTimeout(() => { if (!st.kind && st.cv) { st.cv.width = st.cv.height = 1; lights.clear(); } }, 400); draw(); },
    progress(p) { st.p = p; draw(); },
  };
  const again = () => { draw(); };
  // the live car (team and driver select): the same camera, and the hall as its wall
  function showroom(name) {
    if (name !== 'team' && name !== 'driver') return null;
    const v = sceneOf(name, innerWidth, innerHeight).view;
    return { pos: v.pos, at: v.at, fov: v.fov, shift: v.shift, ang: 0, spin: 0, glow: 0, ring: 0, exp: 1.15, vignette: 0, mirror: 0.2, shade: 1, paint: (g, w, hh, team, driver) => {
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
    const [x0, y0, w, hh] = box, W = o.w, pad = W * 2.2, k = Math.min((w - pad * 2) / (c - a), (hh - pad * 2) / (d - b));
    const ox = x0 + (w - (c - a) * k) / 2 - a * k, oy = y0 + (hh - (d - b) * k) / 2 - b * k;
    const at = (i, off) => [ox + tr.x[i] * k + tr.nx[i] * off, oy + tr.y[i] * k + tr.ny[i] * off], C = o.colors || paintOf(st.team).concat(WHITE);
    // (a line pushed sideways knots itself in a hairpin. So: broad strokes along the lap, cut to the inside or the
    // outside of it, and what lies between the stripes taken out again. For this the canvas must be empty here)
    const path = new Path2D(); P.forEach((i, j) => { const q = at(i, 0); j ? path.lineTo(q[0], q[1]) : path.moveTo(q[0], q[1]); }); path.closePath();
    const out = new Path2D(); out.rect(x0 - 9, y0 - 9, w + 18, hh + 18); out.addPath(path);
    const side = (clip, L) => {
      g.save(); g.clip(clip, 'evenodd'); g.lineJoin = 'round';
      for (const [r, col] of L) { g.globalCompositeOperation = col ? 'source-over' : 'destination-out'; g.strokeStyle = col || '#000'; g.lineWidth = r * 2 * W; g.stroke(path); }
      g.restore();
    };
    side(out, [[1.2, C[0]], [0.16, null]]); side(path, [[1.9, C[2]], [1.46, null], [1.2, C[1]], [0.16, null]]);
    // the line
    const s = at(0, 0); g.save(); g.translate(s[0], s[1]); g.rotate(Math.atan2(tr.ty[0], tr.tx[0])); g.fillStyle = '#fff'; g.fillRect(-W * 0.45, -W * 2.4, W * 0.9, W * 4.8); g.restore();
    return { k, at, P };
  }
  // drawn when it comes on the screen, and again when its size or the paint changes
  const seen = typeof IntersectionObserver !== 'undefined' ? new IntersectionObserver(L => { for (const e of L) if (e.isIntersecting) lapNow(e.target); }) : null;
  function lapNow(cv) {
    const o = cv._lap, r = [cv.clientWidth, cv.clientHeight]; if (!o || !r[0] || !r[1]) return;
    const key = r.join() + paintOf(st.team).join() + o.id; if (cv._key === key) return; cv._key = key;
    const d = Math.min(2, G.devicePixelRatio || 1); cv.width = r[0] * d; cv.height = r[1] * d;
    const g = cv.getContext('2d'); g.setTransform(d, 0, 0, d, 0, 0);
    try { lapLines(g, peek(o.id), [0, 0, r[0], r[1]], { w: (o.w || 0.4) * rem() }); } catch (e) { /* no map of this one */ }
  }
  function lap(cv, id, w) { cv._lap = { id, w }; if (seen) seen.observe(cv); else requestAnimationFrame(() => lapNow(cv)); return cv; }
  const lapsIn = el => $$('canvas[data-lap]', el).forEach(c => lap(c, c.dataset.lap, +c.dataset.w || 0.35));

  // ================= the screens =================
  const S = {};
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
    const say = it => { const e = it.el; return { title: $('.t-title', e) ? $('.t-title', e).textContent : '', text: $('.t-text', e) ? $('.t-text', e).textContent : '' }; };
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
    const old = $('.rate', el); if (old) old.remove();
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
        <div class="h-c"><div class="h-flag" data-k="flag"><i></i><b data-k="flagt"></b></div><div class="h-lamps hp">${cells(5)}</div><div class="h-msgs"></div><div class="h-big" data-k="big"></div></div>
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
        text(e.rpm, Math.round(m.rpm / 100) * 100 + ' rpm');
        on(e.bat, 'none', m.soc == null); text(e.batl, 'Battery'); text(e.batn, m.harvLimit ? 'Harvest limit reached' : (['Balanced', 'Hotlap', 'Charge'][m.ersMode] || 'Balanced') + (m.deploying ? ', giving power' : m.harvesting ? ', charging' : ''));
        cls(e.flag, 'h-flag' + (m.flag.kind ? ' on ' + m.flag.kind : '')); text(e.flagt, m.flag.text.replace(/  /, '   '));
        on(e.win, 'show', m.pitOpen && m.sim); if (m.pitOpen) text(e.wint, 'Pit window: ' + low(F1.Car.COMPOUNDS[m.pitTyre].name));
        F1.HUD.set.html(e.more, [m.penalty ? `<span class="bad">+${m.penalty} s penalty</span>` : '', m.warnings ? `<span>${m.warnings} ${m.warnings > 1 ? 'warnings' : 'warning'}</span>` : '', m.sim ? `<span>${m.fuel.toFixed(1)} kg fuel</span>` : ''].join(''));
        const d = m.damage; on(e.dmg, 'show', d.any && !m.touch); on(e.dmg, 'bad', d.any); if (d.any) text(e.dmgt, low(d.list[0]));
        if (m.sim) { tyres(m); const t = m.tyre; text(e.comp, low(t.name)); cls(e.comp, 'c-' + t.id); text(e.wear, `${Math.round(t.wear * 100)}% worn`); text(e.hurt, t.note ? low(t.note) : `${Math.round(t.temp)} \u00b0C`); on(e.hurt, 'bad', !!t.note); }
      }
      if (m.tower.fresh) tower(m);
    },
    message(o) { const d = h('div', 'h-msg ' + o.kind, `<b>${o.text}</b>${o.sub ? `<small>${o.sub}</small>` : ''}`); e.msgs.appendChild(d); while (e.msgs.children.length > 3) e.msgs.firstChild.remove(); setTimeout(() => d.remove(), o.dur * 1000); },
    big(text) { const b = e.big; HS().text(b, text); b.classList.remove('show'); void b.offsetWidth; b.classList.add('show'); clearTimeout(b._t); b._t = setTimeout(() => b.classList.remove('show'), 1400); },
    map(m, d) { d(e.map, Math.round(20 * R * 10), Skin.draw('minimap', {})); },
    pit(o) {
      e.pit.classList.toggle('on', !!o); if (!o) return;
      const S1 = HS(); S1.html(e.adv, o.advice); S1.text(e.pith, o.hint);
      S1.html(e.pitRow, o.tyres.map(c => `<div data-c="${c}" class="c-${c}${c === o.sel ? ' sel' : ''}"><i></i><u>${low(F1.Car.COMPOUNDS[c].name)}</u></div>`).join(''));
    },
    mouse(o) { const { on, style, text } = HS(); on(e.mouse, 'on', !!o); if (!o) return; style(e.dz, 'width', o.dead * 100 + '%'); style(e.mr, 'left', (50 + o.raw * 50).toFixed(1) + '%'); style(e.mo, 'left', (o.out < 0 ? 50 + o.out * 50 : 50).toFixed(1) + '%'); style(e.mo, 'width', (Math.abs(o.out) * 50).toFixed(1) + '%'); text(e.mm, o.locked ? 'Mouse steering' : 'Mouse steering, cursor mode'); },
    remove() { removeEventListener('resize', size); e = null; rows = []; },
  };
  const REVW = 520;
  function size() {
    if (!e) return;
    R = rem() / 10; lastRev = '';
    const C = F1.HUD.canvas, W = (e.rev.parentNode.offsetWidth || 800 * R);
    gr = C(e.rev, W, 14 * R); gr.w = W; gt = C(e.tyr, 96 * R, 92 * R); C(e.map, 200 * R, 200 * R);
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
