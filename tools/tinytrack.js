// A made-up Assetto Corsa track in memory, for tests of imported circuits without anybody's files: a rounded loop of 1.5 km,
// 12 m of road over a gentle hill, raised kerbs, grass, a rail on the left; no pit lane. Read, measured and turned into the
// game's own data by the importer itself (js/accore.js). require('./tinytrack')(F1AC) gives { survey, mesh }, a promise.
'use strict';
const L1 = 400, R = 111.41, H = Math.PI * R, T = 2 * L1 + 2 * H;
function at(s) {
  s = ((s % T) + T) % T; let x, y, a;
  if (s < L1) { x = s; y = -R; a = 0; } else if (s < L1 + H) { a = (s - L1) / R; x = L1 + R * Math.sin(a); y = -R * Math.cos(a); }
  else if (s < 2 * L1 + H) { x = 2 * L1 + H - s; y = R; a = Math.PI; } else { const t = (s - 2 * L1 - H) / R; x = -R * Math.sin(t); y = R * Math.cos(t); a = Math.PI + t; }
  return { x, y, a, z: 10 + 3 * Math.sin(s / T * 2 * Math.PI) };
}
// the point d metres to the right of the lap's middle, h above it, as the file has it: x, height, y
const off = (s, d, h) => { const p = at(s); return [p.x - Math.sin(p.a) * d, p.z + h, p.y + Math.cos(p.a) * d]; };

// the model file (kn5, version 6): one material, the strips along the lap, the start places and the timing line
function kn5() {
  const buf = [], i32 = v => { const b = Buffer.alloc(4); b.writeInt32LE(v); buf.push(b); }, u8 = (...a) => buf.push(Buffer.from(a));
  const f32 = (...a) => { const b = Buffer.alloc(4 * a.length); a.forEach((v, i) => b.writeFloatLE(v, i * 4)); buf.push(b); }, str = s => { const b = Buffer.from(s); i32(b.length); buf.push(b); };
  const node = (name, kids, p) => { i32(1); str(name); i32(kids); u8(1); f32(1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, ...(p || [0, 0, 0]), 1); };
  const strip = ([name, d0, d1, h0, h1]) => {
    const n = Math.round(T / 4), v = [], ix = [];
    for (let k = 0; k <= n; k++) {
      for (const [d, h] of [[d0, h0], [d1, h1]]) v.push(...off(k * T / n, d, h), 0, 1, 0, d / 4, k, 0, 0, 0);
      if (k < n) ix.push(k * 2, k * 2 + 2, k * 2 + 1, k * 2 + 1, k * 2 + 2, k * 2 + 3);
    }
    i32(2); str(name); i32(0); u8(1, 1, 1, 0); i32(v.length / 11); f32(...v); i32(ix.length);
    const b = Buffer.alloc(ix.length * 2); ix.forEach((q, i) => b.writeUInt16LE(q, i * 2)); buf.push(b);
    i32(0); i32(0); f32(0, 0, 0, 0, 0, 0); u8(1);
  };
  const strips = [['1ROAD', -6, 6, 0, 0], ['1KERB_l', -7, -6, 0.05, 0], ['1KERB_r', 6, 7, 0, 0.05], ['1GRASS_l', -15, -7, 0.3, 0], ['1GRASS_r', 7, 15, 0, 0.3], ['armco_left', -12, -12.01, 0, 1.1]];
  const marks = [0, 1, 2, 3].map(k => ['AC_START_' + k, 60 - k * 8, k & 1 ? 3 : -3]).concat([['AC_TIME_0_L', 70, -7], ['AC_TIME_0_R', 70, 7]]);
  buf.push(Buffer.from('sc6969')); i32(6); i32(0); i32(0);
  i32(1); str('all'); str('ksPerPixel'); u8(0, 0); i32(0); i32(1); str('ksDiffuse'); f32(0.3); buf.push(Buffer.alloc(36)); i32(0);
  node('root', strips.length + marks.length); strips.forEach(strip); for (const [n, s, d] of marks) node(n, 0, off(s, d, 0));
  return Buffer.concat(buf);
}
// the AI's line (version 7), weaving 3 m either side of the middle
function line() {
  const n = 800, b = Buffer.alloc(16 + n * 20); b.writeInt32LE(7, 0); b.writeInt32LE(n, 4);
  for (let k = 0; k < n; k++) { [...off(k * T / n, 3 * Math.sin(k / 40), 0), k * T / n].forEach((v, q) => b.writeFloatLE(v, 16 + k * 20 + q * 4)); b.writeInt32LE(k, 32 + k * 20); }
  return b;
}
// the smallest zip that holds them (stored, not packed)
function zip(files) {
  const a = [], cd = []; let at = 0;
  const crc = d => { let c = ~0; for (const x of d) { c ^= x; for (let k = 0; k < 8; k++) c = c & 1 ? (c >>> 1) ^ 0xedb88320 : c >>> 1; } return ~c >>> 0; };
  for (const [name, d] of files) {
    const nb = Buffer.from(name), h = Buffer.alloc(30), c = Buffer.alloc(46), sum = crc(d);
    h.writeUInt32LE(0x04034b50, 0); h.writeUInt32LE(sum, 14); h.writeUInt32LE(d.length, 18); h.writeUInt32LE(d.length, 22); h.writeUInt16LE(nb.length, 26);
    c.writeUInt32LE(0x02014b50, 0); c.writeUInt32LE(sum, 16); c.writeUInt32LE(d.length, 20); c.writeUInt32LE(d.length, 24); c.writeUInt16LE(nb.length, 28); c.writeUInt32LE(at, 42);
    a.push(h, nb, d); cd.push(c, nb); at += 30 + nb.length + d.length;
  }
  const dir = Buffer.concat(cd), e = Buffer.alloc(22); e.writeUInt32LE(0x06054b50, 0); e.writeUInt16LE(files.length, 8); e.writeUInt16LE(files.length, 10); e.writeUInt32LE(dir.length, 12); e.writeUInt32LE(at, 16);
  return new Blob([...a, dir, e]);
}

module.exports = async AC => {
  const P = 'mod/content/tracks/tiny/';
  const T0 = await AC.findTracks(await AC.zipFiles(zip([[P + 'tiny.kn5', kn5()], [P + 'ai/fast_lane.ai', line()],
    [P + 'data/surfaces.ini', Buffer.from('[SURFACE_0]\nKEY=GRASS\nFRICTION=0.6\nIS_VALID_TRACK=0\n')], [P + 'ui/ui_track.json', Buffer.from('{ "name": "Tiny Loop", "country": "Italy" }')]])));
  return AC.convert(T0[0], T0[0].layouts[0], null, () => {});
};
