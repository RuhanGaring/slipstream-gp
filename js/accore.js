// Reads an Assetto Corsa track the player picks from their own computer and turns it into a circuit
// this game can race on. Runs in a worker of its own (js/acimport.js makes it from this function's
// text, so it also works where a worker cannot load script files), and in Node for the test tools.
//
// In:  the track's files (a zip, or an unpacked folder), read as streams: a track's model files can be
//      over a gigabyte, so no file is ever held whole.
// Out: the survey js/realtracks.js builds a circuit from (centreline at 2 m, the surface and the height
//      of the ground across it, walls, pit lane, grid), and the track's own scenery (meshes merged per
//      material and 260 m cell, textures as S3TC blocks with their mip levels), for js/r3-ac.js.
// Nothing leaves the player's computer: the files are read here and saved in the browser's own storage.
(function acCore(G) {
  'use strict';
  const AC = G.F1AC = G.F1AC || {};
  AC.main = acCore;

  // a problem the player can be told about in words, with a code the page can act on
  class Trouble extends Error { constructor(code, msg) { super(msg); this.code = code; } }
  AC.Trouble = Trouble;
  const later = () => new Promise(r => setTimeout(r, 0));
  const text = u8 => new TextDecoder('utf-8').decode(u8).replace(/^\uFEFF/, '');

  // ---------- the files ----------
  // Either way in, the rest sees a list of { path, size, open() }, open() giving a stream of bytes.
  async function bytesOf(blob, a, b) { return new Uint8Array(await blob.slice(a, b).arrayBuffer()); }

  // A zip's own list of its files (the central directory at its end), zip64 included.
  async function zipFiles(blob) {
    const tailAt = Math.max(0, blob.size - 65557 - 20), tail = await bytesOf(blob, tailAt, blob.size);
    const tv = new DataView(tail.buffer);
    let e = -1;
    for (let i = tail.length - 22; i >= 0; i--) if (tv.getUint32(i, true) === 0x06054b50) { e = i; break; }
    if (e < 0) {
      const head = await bytesOf(blob, 0, 8), h4 = String.fromCharCode(...head.subarray(0, 4));
      if (h4 === 'Rar!' || (head[0] === 0x37 && head[1] === 0x7a)) throw new Trouble('archive', 'This is a RAR or 7z file. Unpack it first, then choose the unpacked folder.');
      throw new Trouble('notzip', 'This file is not a ZIP, or it is damaged.');
    }
    let count = tv.getUint16(e + 10, true), size = tv.getUint32(e + 12, true), at = tv.getUint32(e + 16, true);
    if (count === 0xffff || size === 0xffffffff || at === 0xffffffff) {
      const l = e - 20;
      if (l < 0 || tv.getUint32(l, true) !== 0x07064b50) throw new Trouble('notzip', 'This ZIP is damaged: its list of files cannot be read.');
      const z = new DataView((await bytesOf(blob, Number(tv.getBigUint64(l + 8, true)), Number(tv.getBigUint64(l + 8, true)) + 56)).buffer);
      if (z.getUint32(0, true) !== 0x06064b50) throw new Trouble('notzip', 'This ZIP is damaged: its list of files cannot be read.');
      count = Number(z.getBigUint64(32, true)); size = Number(z.getBigUint64(40, true)); at = Number(z.getBigUint64(48, true));
    }
    const cd = await bytesOf(blob, at, at + size), dv = new DataView(cd.buffer), out = [];
    let p = 0;
    for (let k = 0; k < count && p + 46 <= cd.length; k++) {
      if (dv.getUint32(p, true) !== 0x02014b50) break;
      const flags = dv.getUint16(p + 8, true), method = dv.getUint16(p + 10, true);
      let csize = dv.getUint32(p + 20, true), usize = dv.getUint32(p + 24, true), off = dv.getUint32(p + 42, true);
      const nl = dv.getUint16(p + 28, true), xl = dv.getUint16(p + 30, true), cl = dv.getUint16(p + 32, true);
      const path = text(cd.subarray(p + 46, p + 46 + nl)).replace(/\\/g, '/');
      // (zip64: the fields too large for 32 bits follow in the extra record 1, in this order)
      for (let q = p + 46 + nl, end = q + xl; q + 4 <= end;) {
        const id = dv.getUint16(q, true), len = dv.getUint16(q + 2, true);
        if (id === 1) {
          let r = q + 4;
          if (usize === 0xffffffff) { usize = Number(dv.getBigUint64(r, true)); r += 8; }
          if (csize === 0xffffffff) { csize = Number(dv.getBigUint64(r, true)); r += 8; }
          if (off === 0xffffffff) off = Number(dv.getBigUint64(r, true));
        }
        q += 4 + len;
      }
      p += 46 + nl + xl + cl;
      if (path.endsWith('/')) continue;
      out.push({ path, size: usize, locked: !!(flags & 1), method, open: () => zipOpen(blob, { path, method, csize, off, locked: !!(flags & 1) }) });
    }
    return out;
  }
  async function zipOpen(blob, f) {
    if (f.locked) throw new Trouble('password', 'This ZIP is locked with a password.');
    const h = new DataView((await bytesOf(blob, f.off, f.off + 30)).buffer);
    if (h.getUint32(0, true) !== 0x04034b50) throw new Trouble('notzip', 'This ZIP is damaged: ' + f.path + ' cannot be read.');
    const at = f.off + 30 + h.getUint16(26, true) + h.getUint16(28, true), part = blob.slice(at, at + f.csize).stream();
    if (f.method === 0) return part;
    if (f.method === 8) return part.pipeThrough(new DecompressionStream('deflate-raw'));
    throw new Trouble('method', 'This ZIP is packed in a way browsers cannot read. Unpack it first, then choose the unpacked folder.');
  }
  AC.zipFiles = zipFiles;
  // an unpacked folder: [{ path, file }] from the folder picker
  AC.folderFiles = list => list.map(({ path, file }) => ({ path: path.replace(/\\/g, '/'), size: file.size, open: async () => file.stream() }));

  async function readAll(f) {
    const r = (await f.open()).getReader(), parts = [];
    let n = 0;
    for (;;) { const { done, value } = await r.read(); if (done) break; parts.push(value); n += value.length; }
    const out = new Uint8Array(n); n = 0;
    for (const p of parts) { out.set(p, n); n += p.length; }
    return out;
  }

  // ---------- which tracks and layouts are in there ----------
  // An AC track is a folder with its models (.kn5) and, per layout, a list of them (models_<layout>.ini),
  // an AI line (<layout>/ai/fast_lane.ai), the surfaces (<layout>/data/surfaces.ini) and a card
  // (ui/<layout>/ui_track.json).
  async function findTracks(files) {
    const by = new Map(), low = s => s.toLowerCase();
    for (const f of files) by.set(low(f.path), f);
    const dirOf = p => p.slice(0, Math.max(0, p.lastIndexOf('/') + 1)), kn = new Map(), cars = new Set();
    for (const f of files) {
      const p = low(f.path);
      if (/(^|\/)collider\.kn5$/.test(p)) cars.add(dirOf(p));
      if (p.endsWith('.kn5')) { const d = dirOf(p); if (!kn.has(d)) kn.set(d, []); kn.get(d).push(f); }
    }
    const out = [];
    for (const [root, models] of kn) {
      if (cars.has(root) || /(^|\/)cars\//.test(root)) continue;
      const inside = files.filter(f => low(f.path).startsWith(root)), rel = f => low(f.path).slice(root.length);
      const folder = files.find(f => low(f.path).startsWith(root)).path.slice(0, root.length).split('/').filter(Boolean).pop() || 'track';
      const lays = new Map();
      for (const f of inside) {
        const m = rel(f).match(/^(?:([^/]+)\/)?(ai|offline_ai)\/fast_lane\.ai$/);
        if (!m) continue;
        const lay = m[1] || '';
        if (!lays.has(lay) || m[2] === 'ai') lays.set(lay, { ai: f, aiDir: root + (m[1] ? m[1] + '/' : '') + m[2] + '/' });
      }
      // (every line its maker left beside the one Assetto Corsa reads: older ones, those of its offline races. See better)
      const beside = (lay, kind, not) => inside.filter(f => { const m = rel(f).match(/^(?:([^/]+)\/)?(?:ai|offline_ai)\/(fast_lane|pit_lane)[^/]*\.ai$/); return m && (m[1] || '') === lay && m[2] === kind && f !== not; })
        .sort((a, b) => a.path.split('/').pop().length - b.path.split('/').pop().length);
      const track = { root, folder, layouts: [], models: models.length };
      for (const [lay, L] of lays) {
        const get = p => by.get(root + p);
        const ini = (lay && get('models_' + lay + '.ini')) || get('models.ini');
        let list = [];
        if (ini) for (const line of text(await readAll(ini)).split(/\r?\n/)) { const m = line.match(/^\s*file\s*=\s*([^;]+)/i); if (m) { const f = get(low(m[1].trim()).replace(/\\/g, '/')); if (f && !list.includes(f)) list.push(f); } }
        if (!list.length) { const own = get(low(folder) + '.kn5'); list = own ? [own] : models.slice(); }
        const card = (lay && get('ui/' + lay + '/ui_track.json')) || (!lay && get('ui/ui_track.json')) || null;
        const ui = card ? readCard(text(await readAll(card))) : {};
        track.layouts.push({ id: lay, name: ui.name || (lay ? folder + ' ' + lay : folder), ui, ai: L.ai, pit: by.get(L.aiDir + 'pit_lane.ai') || null,
          lines: beside(lay, 'fast_lane', L.ai), pits: beside(lay, 'pit_lane', by.get(L.aiDir + 'pit_lane.ai')),
          surfaces: (lay && get(lay + '/data/surfaces.ini')) || get('data/surfaces.ini') || null, models: list, size: list.reduce((a, f) => a + f.size, 0) });
      }
      if (track.layouts.length || models.length) out.push(track);
    }
    const good = out.filter(t => t.layouts.length);
    if (good.length) return good;
    if (files.some(f => /\.(rar|7z)$/i.test(f.path))) throw new Trouble('inner', 'There is a RAR or 7z file inside. Unpack that first, then choose the unpacked folder.');
    if (out.length) throw new Trouble('noline', 'This track has no AI driving line (fast_lane.ai), so the game cannot tell where the lap goes.');
    if (cars.size) throw new Trouble('car', 'This looks like a car, not a track.');
    if (files.some(f => /(^|\/)(extension|skins)\//i.test(f.path))) throw new Trouble('addon', 'This is an add-on for a track (skins or lighting), without the track itself. Choose the track it belongs to.');
    throw new Trouble('notrack', 'No Assetto Corsa track was found in there.');
  }
  // (the cards are often not valid JSON, line breaks inside their texts mostly: read field by field)
  function readCard(s) {
    const str = k => { const m = s.match(new RegExp('"' + k + '"\\s*:\\s*"((?:[^"\\\\]|\\\\.)*)"')); return m ? m[1].replace(/\\n|\s+/g, ' ').replace(/\\(.)/g, '$1').trim() : ''; };
    const tags = (s.match(/"tags"\s*:\s*\[([\s\S]*?)\]/) || [, ''])[1].match(/"([^"]*)"/g) || [];
    const geo = (s.match(/"geotags"\s*:\s*\[([\s\S]*?)\]/) || [, ''])[1].match(/-?\d+(?:\.\d+)?/g) || [];
    return { name: str('name'), country: str('country'), city: str('city'), tags: tags.map(t => t.slice(1, -1).toLowerCase()), lat: geo.length ? +geo[0] : null };
  }
  AC.findTracks = findTracks;

  // ---------- a stream read piece by piece ----------
  class Reader {
    constructor(stream, onBytes) { this.r = stream.getReader(); this.b = new Uint8Array(1 << 22); this.v = new DataView(this.b.buffer); this.p = 0; this.e = 0; this.rest = null; this.done = false; this.on = onBytes; }
    async next() {
      if (this.rest) { const c = this.rest; this.rest = null; return c; }
      if (this.done) return null;
      const { done, value } = await this.r.read();
      if (done) { this.done = true; return null; }
      if (this.on) this.on(value.length);
      return value;
    }
    // n bytes in one piece at p
    async need(n) {
      if (this.e - this.p >= n) return;
      const have = this.e - this.p;
      if (n > this.b.length) { const nb = new Uint8Array(Math.max(n, this.b.length * 2)); nb.set(this.b.subarray(this.p, this.e)); this.b = nb; this.v = new DataView(nb.buffer); } else this.b.copyWithin(0, this.p, this.e);
      this.p = 0; this.e = have;
      while (this.e < n) {
        const c = await this.next();
        if (!c) throw new Trouble('short', 'A model file ends too early. It is damaged, or locked by its maker.');
        const room = this.b.length - this.e, k = Math.min(room, c.length);
        this.b.set(k === c.length ? c : c.subarray(0, k), this.e); this.e += k;
        if (k < c.length) this.rest = c.subarray(k);
      }
    }
    async skip(n) {
      const k = Math.min(n, this.e - this.p); this.p += k; n -= k;
      while (n > 0) {
        const c = await this.next();
        if (!c) throw new Trouble('short', 'A model file ends too early. It is damaged, or locked by its maker.');
        if (c.length > n) { this.rest = c.subarray(n); n = 0; } else n -= c.length;
      }
    }
    async copy(n) { await this.need(n); const o = this.b.slice(this.p, this.p + n); this.p += n; return o; }
    async i32() { await this.need(4); const v = this.v.getInt32(this.p, true); this.p += 4; return v; }
    async f32() { await this.need(4); const v = this.v.getFloat32(this.p, true); this.p += 4; return v; }
    async u8() { await this.need(1); return this.b[this.p++]; }
    async str() { const n = await this.i32(); if (n < 0 || n > 65536) throw new Trouble('locked', 'This track’s model file is locked by its maker, so the game cannot read it.'); return text(await this.copy(n)); }
    stop() { try { this.r.cancel(); } catch (e) { /* already ended */ } }
  }

  // ---------- a model file (.kn5) ----------
  // on.texture(name, bytes) with on.want(name) asked first; on.materials(list); on.mesh(mesh); on.dummy(name, matrix)
  const mul = (a, b) => { // row vectors: a then b
    const o = new Float64Array(16);
    for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) o[i * 4 + j] = a[i * 4] * b[j] + a[i * 4 + 1] * b[4 + j] + a[i * 4 + 2] * b[8 + j] + a[i * 4 + 3] * b[12 + j];
    return o;
  };
  async function readKn5(stream, on) {
    const r = new Reader(stream, on.bytes);
    await r.need(10);
    if (String.fromCharCode(...r.b.subarray(r.p, r.p + 6)) !== 'sc6969') { r.stop(); throw new Trouble('locked', 'This track’s model file is locked by its maker, so the game cannot read it.'); }
    r.p += 6;
    const ver = await r.i32();
    if (ver > 5) await r.i32();
    const nt = await r.i32();
    if (nt < 0 || nt > 20000) throw new Trouble('locked', 'This track’s model file is locked by its maker, so the game cannot read it.');
    for (let k = 0; k < nt; k++) {
      await r.i32();
      const name = await r.str(), size = await r.i32();
      if (size > 0 && on.want && on.want(name, size)) await on.texture(name, await r.copy(size)); else await r.skip(size);
    }
    const nm = await r.i32(), mats = [];
    for (let k = 0; k < nm; k++) {
      const name = await r.str(), shader = await r.str(), blend = await r.u8(), alphaTest = await r.u8();
      await r.i32();
      const props = {}, tex = {};
      for (let n = await r.i32(); n > 0; n--) { const pn = await r.str(); props[pn] = await r.f32(); await r.skip(36); }
      for (let n = await r.i32(); n > 0; n--) { const sn = await r.str(); await r.i32(); tex[sn] = await r.str(); }
      mats.push({ name, shader, blend, alphaTest, props, tex });
    }
    await on.materials(mats);
    const node = async M0 => {
      const cls = await r.i32(), name = await r.str(), kids = await r.i32(), active = await r.u8();
      let M = M0;
      if (cls === 1) {
        await r.need(64);
        const m = new Float64Array(16); for (let k = 0; k < 16; k++) m[k] = r.v.getFloat32(r.p + k * 4, true);
        r.p += 64; M = mul(m, M0);
        on.dummy(name, M);
      } else if (cls === 2) {
        const cast = await r.u8(), vis = await r.u8(), transp = await r.u8(), nv = await r.i32();
        const v = new Float32Array((await r.copy(nv * 44)).buffer), ni = await r.i32(), ix = new Uint16Array((await r.copy(ni * 2)).buffer);
        const mat = await r.i32(); await r.i32();
        const lodIn = await r.f32(), lodOut = await r.f32(); await r.skip(16);
        const rend = await r.u8();
        await on.mesh({ name, active, cast, vis, transp, nv, v, ix, mat, lodIn, lodOut, rend, M });
      } else if (cls === 3) { // (an animated mesh, a flag or a tree in the wind: passed over)
        await r.skip(3);
        for (let n = await r.i32(); n > 0; n--) { await r.str(); await r.skip(64); }
        const nv = await r.i32(); await r.skip(nv * 76);
        const ni = await r.i32(); await r.skip(ni * 2 + 16);
      } else throw new Trouble('locked', 'This track’s model file is locked by its maker, or in a form the game does not know.');
      for (let k = 0; k < kids; k++) await node(M);
    };
    await node(Float64Array.of(1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1));
    r.stop();
  }
  AC.readKn5 = readKn5;

  // ---------- the AI's line (fast_lane.ai, pit_lane.ai) ----------
  function readLine(u8) {
    const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength), n = u8.length >= 16 ? dv.getInt32(4, true) : 0;
    if (n < 10 || 16 + n * 20 > u8.length) return null;
    const x = new Float64Array(n), y = new Float64Array(n), z = new Float64Array(n);
    for (let k = 0; k < n; k++) { const p = 16 + k * 20; x[k] = dv.getFloat32(p, true); z[k] = dv.getFloat32(p + 4, true); y[k] = dv.getFloat32(p + 8, true); }
    for (let k = 0; k < n; k++) if (!isFinite(x[k] + y[k] + z[k])) return null;
    return { n, x, y, z };
  }
  AC.readLine = readLine;

  // ---------- the surfaces (surfaces.ini) ----------
  // The game's own codes: asphalt 0, kerb 1, tarmac run-off 2, grass 3, gravel 4, pit 5, wall 6.
  function readSurfaces(s) {
    const out = new Map(); let cur = null;
    const all = [];
    for (let line of (s || '').split(/\r?\n/)) {
      line = line.split(';')[0].trim();
      if (line[0] === '[') { cur = {}; all.push(cur); continue; }
      const q = line.indexOf('='); if (q > 0 && cur) cur[line.slice(0, q).trim().toUpperCase()] = line.slice(q + 1).trim();
    }
    for (const p of all) {
      if (!p.KEY) continue;
      const K = p.KEY.toUpperCase(), fr = parseFloat(p.FRICTION) || 1, ok = (p.IS_VALID_TRACK || '1') === '1';
      out.set(K, K.includes('WALL') ? 6 : /KERB|[CK]URB/.test(K) ? 1 : K.includes('PIT') ? 5 : K.includes('GRASS') ? 3 : /SAND|GRAVEL/.test(K) ? 4 : ok && K.includes('PAINT') ? 2
        : /^(ROAD|ASPHALT|TARMAC|TRACK)$/.test(K) || (ok && fr >= 0.97 && !/CONCRETE|GRILL/.test(K)) || (ok && K.includes('GRILL')) ? 0 : fr >= 0.93 ? 2 : fr >= 0.85 ? 3 : 4);
    }
    for (const [k, c] of [['WALL', 6], ['ROAD', 0], ['KERB', 1], ['GRASS', 3], ['SAND', 4]]) if (!out.has(k)) out.set(k, c);
    // (AC's own rule: digits first, then the longest key the name goes on with. Makers also write the digits
    // into the key itself, 1PIT, or a dash before it, 1_KERB: those are the same surface)
    const bare = s => s.replace(/^[\d_\-. ]+/, ''), keys = [...out.keys()].map(k => [bare(k) || k, out.get(k)]).sort((a, b) => b[0].length - a[0].length);
    return name => {
      if (!/^\d/.test(name)) return -1;
      const nm = bare(name.toUpperCase()), k = nm && keys.find(q => nm.startsWith(q[0]));
      return k ? k[1] : -1;
    };
  }
  AC.readSurfaces = readSurfaces;

  // ---------- loops of numbers ----------
  // (round the lap, or with open the ends held)
  function gauss(a, sig, open) {
    const n = a.length, R = Math.min(n - 1, Math.ceil(sig * 4)), w = []; let ws = 0;
    for (let k = -R; k <= R; k++) { const v = Math.exp(-0.5 * (k / sig) ** 2); w.push(v); ws += v; }
    const o = new Float64Array(n);
    for (let i = 0; i < n; i++) { let s = 0; for (let k = -R; k <= R; k++) s += a[open ? Math.max(0, Math.min(n - 1, i + k)) : (i + k + n) % n] * w[k + R]; o[i] = s / ws; }
    return o;
  }
  function median(a, r) {
    const n = a.length, o = new Float64Array(n), w = new Float64Array(2 * r + 1);
    for (let i = 0; i < n; i++) { for (let k = -r; k <= r; k++) w[k + r] = a[(i + k + n) % n]; w.sort(); o[i] = w[r]; }
    return o;
  }
  // a closed (or open) line of points at an even spacing near ds
  function even(P, ds, open) {
    const n = P.x.length, m0 = open ? n - 1 : n, cum = new Float64Array(m0 + 1);
    for (let i = 0; i < m0; i++) { const j = (i + 1) % n; cum[i + 1] = cum[i] + Math.hypot(P.x[j] - P.x[i], P.y[j] - P.y[i]); }
    const L = cum[m0], m = Math.max(3, Math.round(L / ds)), o = { x: new Float64Array(m), y: new Float64Array(m), z: new Float64Array(m), L };
    for (let k = 0, i = 0; k < m; k++) {
      const s = open ? k * L / (m - 1) : k * L / m;
      while (i < m0 - 1 && cum[i + 1] < s) i++;
      const j = (i + 1) % n, t = (s - cum[i]) / Math.max(1e-9, cum[i + 1] - cum[i]);
      for (const c of ['x', 'y', 'z']) o[c][k] = P[c][i] + (P[c][j] - P[c][i]) * t;
    }
    return o;
  }
  function normals(C) {
    const n = C.x.length, tx = new Float64Array(n), ty = new Float64Array(n);
    for (let i = 0; i < n; i++) { const a = (i - 1 + n) % n, b = (i + 1) % n, dx = C.x[b] - C.x[a], dy = C.y[b] - C.y[a], l = Math.hypot(dx, dy) || 1; tx[i] = dx / l; ty[i] = dy / l; }
    return { tx, ty }; // (the normal, to the driver's right, is (-ty, tx))
  }
  // the points of a line by place, for the nearest one to a spot
  function near(P, cell) {
    const m = new Map(), key = (i, j) => i * 100003 + j;
    for (let k = 0; k < P.x.length; k++) { const q = key(Math.floor(P.x[k] / cell), Math.floor(P.y[k] / cell)); let a = m.get(q); if (!a) m.set(q, a = []); a.push(k); }
    // fn(index, distance squared) for every point within reach
    const each = (x, y, reach, fn) => {
      const i0 = Math.floor((x - reach) / cell), i1 = Math.floor((x + reach) / cell), j0 = Math.floor((y - reach) / cell), j1 = Math.floor((y + reach) / cell), r2 = reach * reach;
      for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) { const a = m.get(key(i, j)); if (a) for (const k of a) { const d = (P.x[k] - x) ** 2 + (P.y[k] - y) ** 2; if (d <= r2) fn(k, d); } }
    };
    const one = (x, y, reach) => { let b = -1, bd = Infinity; each(x, y, reach, (k, d) => { if (d < bd) { bd = d; b = k; } }); return b < 0 ? null : { k: b, d: Math.sqrt(bd) }; };
    return { each, one };
  }
  Object.assign(AC, { gauss, median, even, normals, near });

  // ---------- the lap from the AI's line ----------
  // Game coordinates: x = AC X, y = AC Z, height = AC Y. (AC's Z turned over would mirror the circuit:
  // left-handers became right-handers, and every sign read backwards.)
  function guideOf(line) {
    let n = line.n;
    const seg = k => Math.hypot(line.x[k] - line.x[k - 1], line.y[k] - line.y[k - 1]);
    let len = 0; for (let k = 1; k < n; k++) len += seg(k);
    const d0 = k => Math.hypot(line.x[k] - line.x[0], line.y[k] - line.y[0]);
    // (a recorded line often runs on past its own start: the lap ends where it comes back to it)
    let s = 0, end = n - 1, best = d0(n - 1);
    for (let k = 1; k < n; k++) { s += seg(k); if (s > len * 0.8 && d0(k) < best) { best = d0(k); end = k; } }
    if (best > 80) throw new Trouble('open', 'This is not a closed lap: it starts and ends in different places. The game needs a full circuit.');
    n = best < 1 ? end : end + 1;
    const cut = a => a.slice(0, n), G0 = even({ x: cut(line.x), y: cut(line.y), z: cut(line.z) }, 2);
    if (G0.L < 700) throw new Trouble('small', 'This track is too short for a race.');
    if (G0.L > 12000) throw new Trouble('long', 'This track is longer than 12 km, which the game does not support yet.');
    return { x: gauss(G0.x, 3), y: gauss(G0.y, 3), z: gauss(G0.z, 3), L: G0.L, line: G0 }; // (line: as it is driven)
  }
  AC.guideOf = guideOf;

  // ---------- the ground along the lap, seen from above ----------
  // Surface and height on a 0.25 m grid, held only in 16 m tiles within reach of the lap and the pit
  // lane (a whole circuit's grid would be some 400 MB). Where two parts of the lap pass over or under
  // each other a tile keeps two layers, one for each road's height.
  const CELL = 0.25, TN = 64, TM = TN * CELL, BLK = 8;
  const RANK = [3, 3, 2, 1, 1, 3, 0];
  function makeGround(guide, pit, reach) {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const P of [guide, pit]) if (P) for (let k = 0; k < P.x.length; k++) { x0 = Math.min(x0, P.x[k]); x1 = Math.max(x1, P.x[k]); y0 = Math.min(y0, P.y[k]); y1 = Math.max(y1, P.y[k]); }
    x0 -= reach + 20; y0 -= reach + 20; x1 += reach + 20; y1 += reach + 20;
    const W = Math.ceil((x1 - x0) / TM), H = Math.ceil((y1 - y0) / TM), at = new Int32Array(W * H).fill(-1), tiles = [];
    const mark = (P, R) => {
      for (let k = 0; k < P.x.length; k += 3) for (let j = Math.max(0, Math.floor((P.y[k] - R - y0) / TM)); j <= Math.min(H - 1, Math.floor((P.y[k] + R - y0) / TM)); j++)
        for (let i = Math.max(0, Math.floor((P.x[k] - R - x0) / TM)); i <= Math.min(W - 1, Math.floor((P.x[k] + R - x0) / TM)); i++) if (at[j * W + i] < 0) { at[j * W + i] = tiles.length; tiles.push({ i, j, z: null, z2: null, c: null, h: null, c2: null, h2: null }); }
    };
    mark(guide, reach); if (pit) mark(pit, 15);
    // the road's height each spot belongs to (what lies more than 4 m from it is a bridge, a roof, a crown)
    const all = pit ? { x: Float64Array.of(...guide.x, ...pit.x), y: Float64Array.of(...guide.y, ...pit.y), z: Float64Array.of(...guide.z, ...pit.z) } : guide;
    const ng = guide.x.length, hash = near(all, 20), hg = near(guide, 20), far = Math.round(150 / 2);
    for (const t of tiles) {
      const n = TN / BLK; t.z = new Float32Array(n * n);
      for (let b = 0; b < n; b++) for (let a = 0; a < n; a++) {
        const px = x0 + t.i * TM + (a + 0.5) * BLK * CELL, py = y0 + t.j * TM + (b + 0.5) * BLK * CELL, q = hash.one(px, py, reach + 30);
        t.z[b * n + a] = q ? all.z[q.k] : NaN;
        if (!q || q.k >= ng) continue;
        let o = -1, od = Infinity;
        hg.each(px, py, 50, (k, d) => { let s = Math.abs(k - q.k); s = Math.min(s, ng - s); if (s > far && Math.abs(guide.z[k] - guide.z[q.k]) > 3.5 && d < od) { od = d; o = k; } });
        if (o >= 0) { if (!t.z2) t.z2 = new Float32Array(n * n).fill(NaN); t.z2[b * n + a] = guide.z[o]; }
      }
      t.c = new Uint8Array(TN * TN).fill(15); t.h = new Float32Array(TN * TN).fill(NaN); t.v = new Float32Array(TN * TN).fill(NaN);
      if (t.z2) { t.c2 = new Uint8Array(TN * TN).fill(15); t.h2 = new Float32Array(TN * TN).fill(NaN); t.v2 = new Float32Array(TN * TN).fill(NaN); }
    }
    // (a cell: the surface in the low four bits, 15 none; a wall's foot in the fifth, over whatever is there)
    const put = (C, Hh, q, c, z) => {
      const cur = C[q] & 15, rn = RANK[c], rc = cur === 15 ? 0 : RANK[cur];
      if (cur === 15 || rn > rc || (rn === rc && z > Hh[q])) { C[q] = (C[q] & 16) | c; Hh[q] = z; }
    };
    // (the highest that is no more than 0.3 m over the line there, which itself runs a little over the road: no rail's top, no roof)
    const seen = (V, q, z, z0) => { if (z < z0 + 0.3 && z > z0 - 2.5 && !(V[q] >= z)) V[q] = z; };
    const n = TN / BLK, blk = q => (q >> 3 & 7) + (q >> 9) * n; // (q: a cell's index in its tile)
    // one triangle of a driving surface, filled (c -1: of ground that is only drawn, its height kept beside: a driving
    // surface has holes, a kerb's end or a whole pit lane, where the drawn road goes on and a car must stand on it)
    function fill(c, ax, ay, az, bx, by, bz, cx, cy, cz) {
      const d = (by - cy) * (ax - cx) + (cx - bx) * (ay - cy);
      if (Math.abs(d) < 1e-9) return;
      const gx0 = Math.floor((Math.min(ax, bx, cx) - x0) / CELL), gx1 = Math.floor((Math.max(ax, bx, cx) - x0) / CELL), gy0 = Math.floor((Math.min(ay, by, cy) - y0) / CELL), gy1 = Math.floor((Math.max(ay, by, cy) - y0) / CELL);
      const k1x = (by - cy) / d, k1y = (cx - bx) / d, k2x = (cy - ay) / d, k2y = (ax - cx) / d;
      for (let tj = Math.max(0, gy0 >> 6); tj <= Math.min(H - 1, gy1 >> 6); tj++) for (let ti = Math.max(0, gx0 >> 6); ti <= Math.min(W - 1, gx1 >> 6); ti++) {
        const id = at[tj * W + ti]; if (id < 0) continue;
        const t = tiles[id], ox = ti << 6, oy = tj << 6;
        for (let gy = Math.max(gy0, oy); gy <= Math.min(gy1, oy + 63); gy++) for (let gx = Math.max(gx0, ox); gx <= Math.min(gx1, ox + 63); gx++) {
          const px = x0 + (gx + 0.5) * CELL - cx, py = y0 + (gy + 0.5) * CELL - cy, w1 = k1x * px + k1y * py, w2 = k2x * px + k2y * py, w3 = 1 - w1 - w2;
          if (w1 < -1e-6 || w2 < -1e-6 || w3 < -1e-6) continue;
          const z = w1 * az + w2 * bz + w3 * cz, q = (gy - oy) * TN + gx - ox, b = blk(q);
          if (c < 0) { seen(t.v, q, z, t.z[b]); if (t.z2) seen(t.v2, q, z, t.z2[b]); continue; }
          if (Math.abs(z - t.z[b]) < 4) put(t.c, t.h, q, c, z);
          if (t.z2 && Math.abs(z - t.z2[b]) < 4) put(t.c2, t.h2, q, c, z);
        }
      }
    }
    // (a wall from lo to hi: it stands there if the road's height is between them, give or take: a house's wall may go down 15 m)
    const there = (z, lo, hi) => lo < z + 3 && hi > z - 1.5;
    function mark1(gx, gy, lo, hi) {
      const ti = gx >> 6, tj = gy >> 6; if (ti < 0 || tj < 0 || ti >= W || tj >= H) return;
      const id = at[tj * W + ti]; if (id < 0) return;
      const t = tiles[id], q = (gy & 63) * TN + (gx & 63), b = blk(q);
      if (there(t.z[b], lo, hi)) t.c[q] |= 16;
      if (t.z2 && there(t.z2[b], lo, hi)) t.c2[q] |= 16;
    }
    // (the edges of the walls' own triangles, by 8 m squares: the cells find a wall, these say to the millimetre where it is)
    const edges = new Map(), ED = [], EC = 8, ek = (x, y) => Math.floor((x - x0) / EC) + Math.floor((y - y0) / EC) * 65536;
    // the nearest of a wall's edges at a station of the lap: (px, py) the middle of the road, (tx, ty) its direction, sg
    // the side (1 the driver's right), d where the cells found it, half: metres of the lap either way it stands for
    function edge(px, py, z, tx, ty, sg, d, half) {
      const nx = -ty * sg, ny = tx * sg; let best = Infinity; const wx = px + nx * d, wy = py + ny * d;
      for (let gy = -1; gy <= 1; gy++) for (let gx = -1; gx <= 1; gx++) {
        const l = edges.get(ek(wx + gx * EC, wy + gy * EC)); if (!l) continue;
        for (const e of l) {
          if (!there(z, ED[e + 4], ED[e + 5])) continue;
          const ax = ED[e] - px, ay = ED[e + 1] - py, bx = ED[e + 2] - px, by = ED[e + 3] - py;
          const sa = ax * tx + ay * ty, sb = bx * tx + by * ty, la = ax * nx + ay * ny, lb = bx * nx + by * ny;
          if (Math.max(sa, sb) < -half || Math.min(sa, sb) > half) continue;
          const D = sb - sa, at0 = s => Math.abs(D) < 1e-6 ? Math.min(la, lb) : la + (lb - la) * Math.max(0, Math.min(1, (s - sa) / D));
          for (const v of [at0(-half), at0(half)]) if (Math.abs(v - d) <= 0.6 && v < best) best = v;
        }
      }
      return best < Infinity ? best : d;
    }
    // the foot of a wall: along an edge of one of its triangles, which reaches from lo to hi
    function foot(ax, ay, bx, by, lo, hi) {
      const l = Math.hypot(bx - ax, by - ay), m = Math.max(1, Math.ceil(l / (CELL * 0.5)));
      if (l > 400) return;
      const e = ED.length; let last = -1, kept = false;
      for (let k = 0, n = Math.max(1, Math.ceil(l / (EC / 2))); k <= n; k++) {
        const x = ax + (bx - ax) * k / n, y = ay + (by - ay) * k / n, ti = Math.floor((x - x0) / TM), tj = Math.floor((y - y0) / TM);
        if (ti < 0 || tj < 0 || ti >= W || tj >= H || at[tj * W + ti] < 0) continue;
        const key = ek(x, y); if (key === last) continue; last = key;
        if (!kept) { ED.push(ax, ay, bx, by, lo, hi); kept = true; }
        const g = edges.get(key); if (g) g.push(e); else edges.set(key, [e]);
      }
      let px = NaN, py = NaN;
      for (let k = 0; k <= m; k++) {
        const gx = Math.floor((ax + (bx - ax) * k / m - x0) / CELL), gy = Math.floor((ay + (by - ay) * k / m - y0) / CELL);
        // (a step to a cell cornerwise marks the one beside it too: no gap a look across the wall slips through)
        if (gx !== px && gy !== py && k) mark1(gx, py, lo, hi);
        mark1(gx, gy, lo, hi); px = gx; py = gy;
      }
    }
    // what is at a spot, on the road at height z: the surface (6 a wall, 255 nothing), its height in R.h
    // (v: the drawn ground's height where no driving surface is)
    const R = { h: NaN, v: NaN };
    function look(px, py, z) {
      const gx = Math.floor((px - x0) / CELL), gy = Math.floor((py - y0) / CELL), ti = gx >> 6, tj = gy >> 6;
      R.h = R.v = NaN;
      if (ti < 0 || tj < 0 || ti >= W || tj >= H) return 255;
      const id = at[tj * W + ti]; if (id < 0) return 255;
      const t = tiles[id], q = (gy & 63) * TN + (gx & 63), b = blk(q), two = t.z2 && Math.abs(t.z2[b] - z) < Math.abs(t.z[b] - z);
      const c = (two ? t.c2 : t.c)[q]; R.h = (two ? t.h2 : t.h)[q]; if (!(R.h === R.h)) R.v = (two ? t.v2 : t.v)[q];
      return c & 16 ? 6 : c === 15 ? 255 : c;
    }
    // is any of a box over ground that is kept?
    function hits(ax, ay, bx, by) {
      for (let j = Math.max(0, Math.floor((ay - y0) / TM)); j <= Math.min(H - 1, Math.floor((by - y0) / TM)); j++) for (let i = Math.max(0, Math.floor((ax - x0) / TM)); i <= Math.min(W - 1, Math.floor((bx - x0) / TM)); i++) if (at[j * W + i] >= 0) return true;
      return false;
    }
    return { fill, foot, look, hits, edge, R, tiles: tiles.length };
  }
  AC.makeGround = makeGround;

  // a mesh's points in the world, x y z(height) each, and their box
  function worldOf(m) {
    const M = m.M, v = m.v, n = m.nv, P = new Float64Array(n * 3), b = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity];
    for (let k = 0, q = 0, o = 0; k < n; k++, q += 11, o += 3) {
      const a = v[q], h = v[q + 1], c = v[q + 2], X = a * M[0] + h * M[4] + c * M[8] + M[12], Y = a * M[1] + h * M[5] + c * M[9] + M[13], Z = a * M[2] + h * M[6] + c * M[10] + M[14];
      P[o] = X; P[o + 1] = Z; P[o + 2] = Y;
      if (X < b[0]) b[0] = X; if (X > b[3]) b[3] = X; if (Z < b[1]) b[1] = Z; if (Z > b[4]) b[4] = Z; if (Y < b[2]) b[2] = Y; if (Y > b[5]) b[5] = Y;
    }
    return { P, b };
  }
  AC.worldOf = worldOf;

  // Barriers are often only drawn, not part of the driving surfaces: known by their names, as makers
  // name them, and only by their upright faces (a wall's top or a painted strip is no wall).
  const WALLS = /armco|guard[-_ ]?rail|(^|[^a-z])grail|barrier|barriera|jersey|tec[-_ ]?pro|ty(re|er)[-_ ]?wall|tire[-_ ]?wall|pit[-_ ]?wall|conc(rete)?[-_ ]?(wall|block|barrier)|sponsor[-_ ]?(wall|rail|tecpro|ty)|railclone|debris[-_ ]?fence/i;
  function addToGround(gr, surf, m, W) {
    const c = surf(m.name), wall = c === 6 || (c < 0 && m.vis && m.rend && WALLS.test(m.name));
    const P = W.P, ix = m.ix;
    if (c < 0 && !wall) { // (drawn only: its level faces)
      if (m.vis && m.rend) for (let k = 0; k + 2 < ix.length; k += 3) {
        const a = ix[k] * 3, b = ix[k + 1] * 3, d = ix[k + 2] * 3, ux = P[b] - P[a], uy = P[b + 1] - P[a + 1], uz = P[b + 2] - P[a + 2], vx = P[d] - P[a], vy = P[d + 1] - P[a + 1], vz = P[d + 2] - P[a + 2];
        const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
        if (nz * nz > 0.64 * (nx * nx + ny * ny + nz * nz)) gr.fill(-1, P[a], P[a + 1], P[a + 2], P[b], P[b + 1], P[b + 2], P[d], P[d + 1], P[d + 2]);
      }
      return false;
    }
    for (let k = 0; k + 2 < ix.length; k += 3) {
      const a = ix[k] * 3, b = ix[k + 1] * 3, d = ix[k + 2] * 3;
      if (!wall) { gr.fill(c, P[a], P[a + 1], P[a + 2], P[b], P[b + 1], P[b + 2], P[d], P[d + 1], P[d + 2]); continue; }
      const ux = P[b] - P[a], uy = P[b + 1] - P[a + 1], uz = P[b + 2] - P[a + 2], vx = P[d] - P[a], vy = P[d + 1] - P[a + 1], vz = P[d + 2] - P[a + 2];
      const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
      if (Math.abs(nz) > 0.6 * Math.hypot(nx, ny, nz)) continue;
      const lo = Math.min(P[a + 2], P[b + 2], P[d + 2]), hi = Math.max(P[a + 2], P[b + 2], P[d + 2]);
      gr.foot(P[a], P[a + 1], P[b], P[b + 1], lo, hi); gr.foot(P[b], P[b + 1], P[d], P[d + 1], lo, hi); gr.foot(P[d], P[d + 1], P[a], P[a + 1], lo, hi);
    }
    return true;
  }
  AC.addToGround = addToGround;

  // ---------- the survey ----------
  const LAT = 40, STEP = 0.5;
  // guide: the AI's lap; pit: its pit lane; gr: the ground; dummies: the track's marked places by name
  // The pit lane's line kept a car's width and its cut across a bend off the walls (one drawn by hand may run along a
  // wall's very end, as at the way out of Monaco's), or in the middle of a gap too narrow for that
  function offWalls(pit, w, H, E8, key, gr) {
    const n = pit.x.length, OFF = 1.9, B = 8, h = new Float64Array(n);
    for (let k = 0; k < n; k++) { const c = gr.look(pit.x[k], pit.y[k], pit.z[k]); h[k] = c === 255 || Math.abs(gr.R.h - pit.z[k]) > 2 ? pit.z[k] : gr.R.h; }
    for (let pass = 0; pass < 6; pass++) {
      const need = new Float64Array(n), tx = new Float64Array(n), ty = new Float64Array(n); let any = false;
      for (let k = 0; k < n; k++) {
        const a = Math.max(0, k - 2), b = Math.min(n - 1, k + 2), dx = pit.x[b] - pit.x[a], dy = pit.y[b] - pit.y[a], l = Math.hypot(dx, dy) || 1, X = pit.x[k], Y = pit.y[k];
        tx[k] = dx / l; ty[k] = dy / l;
        let left = Infinity, right = Infinity;
        for (let gx = -1; gx <= 1; gx++) for (let gy = -1; gy <= 1; gy++) for (const o of H.get(key(X + gx * E8 / 2, Y + gy * E8 / 2)) || []) {
          const ex = w[o + 2] - w[o], ey = w[o + 3] - w[o + 1], f = Math.max(0, Math.min(1, ((X - w[o]) * ex + (Y - w[o + 1]) * ey) / (ex * ex + ey * ey || 1)));
          const px = w[o] + ex * f - X, py = w[o + 1] + ey * f - Y, d = Math.hypot(px, py); if (d > OFF * 2) continue;
          if (w[o + 4] + (w[o + 6] - w[o + 4]) * f > h[k] + 0.6 || w[o + 5] + (w[o + 7] - w[o + 5]) * f < h[k] + 0.3) continue;
          if (-px * ty[k] + py * tx[k] > 0) { if (d < right) right = d; } else if (d < left) left = d;
        }
        const e = left + right < OFF * 2 ? (right - left) / 2 : right < OFF ? right - OFF : left < OFF ? OFF - left : 0;
        if (Math.abs(e) > 0.03) { need[k] = e; any = true; }
      }
      if (!any) break;
      const mv = new Float64Array(n);
      for (let k = 0; k < n; k++) if (need[k]) for (let q = -B; q <= B; q++) { const j = k + q, v = need[k] * 0.5 * (1 + Math.cos(Math.PI * q / (B + 1))); if (j >= 0 && j < n && Math.abs(v) > Math.abs(mv[j])) mv[j] = v; }
      for (let k = 0; k < n; k++) { pit.x[k] -= ty[k] * mv[k]; pit.y[k] += tx[k] * mv[k]; }
    }
  }
  // Where far more is paved than the road's usual width (a run-off, an old layout's end, a lane beside it), which part of it is
  // the road? The road's middle is followed into such a stretch from the sure places at both its ends: from one station to the
  // next it keeps to whichever of its two edges goes on as it did, and the map's own line stays on it. (The middle of all that
  // is paved lay up to 24 m off Jeddah's road, and the lap folded over itself between two bends.)
  // rs: the paved ground's edges at each station, cen its middle, w its width, g where the map's line runs; cen and w are set
  function onRoad(rs, cen, w, g) {
    const n = cen.length, ws = Float64Array.from(w).sort(), top = ws[n >> 1] * 1.3 + 1, wide = i => rs[i] && w[i] > top;
    let s0 = 0; while (s0 < n && (wide(s0) || !rs[s0])) s0++;
    if (s0 === n) return;
    for (let q = 1; q < n; q++) {
      const a = (s0 + q - 1) % n; if (!wide((a + 1) % n)) continue;
      let m = 1; while (wide((a + 1 + m) % n)) m++;
      const b = (a + 1 + m) % n, W = k => w[a] + (w[b] - w[a]) * k / (m + 1);
      const walk = (from, dir) => {
        const o = []; let c = cen[from], k0 = dir > 0 ? 0 : m + 1;
        for (let k = k0 + dir; k > 0 && k <= m; k += dir) {
          const i = (a + k) % n, h = W(k) / 2, l = rs[i][0] + h, r = rs[i][1] - h, was = c;
          const near1 = Math.abs(l - was) < Math.abs(r - was) ? l : r;
          c = Math.abs(near1 - was) < 0.8 ? near1 : was;
          const room = Math.max(0.5, h - 0.8); c = Math.max(g[i] - room, Math.min(g[i] + room, c)); o[k] = c;
        }
        return o;
      };
      const f = walk(a, 1), e = walk(b, -1);
      for (let k = 1; k <= m; k++) { const i = (a + k) % n, t = k / (m + 1); cen[i] = f[k] * (1 - t) + e[k] * t; w[i] = W(k); }
      q += m;
    }
  }
  // body: the driving meshes (makePhys), whose walls are what a car runs into: the tables' own are held to them
  // given: the lap's middle where it is known already, by its white lines (resurvey)
  function survey(guide, pit, gr, dummies, body, given) {
    // the centreline: across from the AI's line to the asphalt's edges, their middle, smoothed; three times over
    // (paved ground beside the road is no road: see onRoad)
    // (smoothed, and what the smoothing took off smoothed and given back: a hairpin of 10 m, else drawn 3 m inside itself,
    // over its own inner wall, keeps to the middle of its road)
    const firm = a => { const g = gauss(a, 4), r = gauss(a.map((v, i) => v - g[i]), 4); return g.map((v, i) => v + r[i]); };
    let C = even(given ? { x: firm(given.x), y: firm(given.y), z: gauss(given.z, 4) } : guide, 2), wid = null, found = 0; const own = near(guide, 20);
    const nl0 = 321, lat = k => -40 + k * 0.25, row = new Uint8Array(nl0);
    // the road at a station: from where to where across, null where there is none within 12 m
    const roadAt = (C, tx, ty, i) => {
      for (let k = 0; k < nl0; k++) { const c = gr.look(C.x[i] - ty[i] * lat(k), C.y[i] + tx[i] * lat(k), C.z[i]); row[k] = c === 0 ? 1 : c === 6 ? 2 : 0; }
      let j = -1; for (let q = 0; q <= 160 && j < 0; q++) if (row[160 - q] === 1) j = 160 - q; else if (row[160 + q] === 1) j = 160 + q;
      if (j < 0 || Math.abs(j - 160) > 48) return null;
      const run = (from, dir) => { // (seams and decals of up to a metre do not end the road; a wall does, however thin)
        let a = from, gap = 0;
        for (;;) {
          const b = a + dir; if (b < 0 || b >= nl0) return a;
          if (row[b] === 1) { a = b; gap = 0; continue; }
          if (row[b] === 2) return a;
          let on = false; for (let q = 2; q <= 5 && !on; q++) { const c = a + dir * q; if (c >= 0 && c < nl0 && row[c] === 2) break; if (c >= 0 && c < nl0 && row[c] === 1) on = true; }
          if (!on || ++gap > 4) return a;
          a = b;
        }
      };
      return [lat(run(j, -1)), lat(run(j, 1))];
    };
    for (let it = 0; it < (given ? 1 : 3); it++) {
      const n = C.x.length, { tx, ty } = normals(C), cen = new Float64Array(n), w = new Float64Array(n), rs = [], g = new Float64Array(n);
      found = 0;
      for (let i = 0; i < n; i++) {
        const q = own.one(C.x[i], C.y[i], 60); g[i] = q ? -(guide.x[q.k] - C.x[i]) * ty[i] + (guide.y[q.k] - C.y[i]) * tx[i] : 0;
        const r = roadAt(C, tx, ty, i); rs.push(r); if (!r) { cen[i] = 0; w[i] = 12; continue; }
        found++; cen[i] = (r[0] + r[1]) / 2; w[i] = r[1] - r[0] + 0.25;
      }
      onRoad(rs, cen, w, g);
      const cs = gauss(median(cen, 4), 6); wid = median(w, 4); if (given) break;
      const X = new Float64Array(n), Y = new Float64Array(n);
      for (let i = 0; i < n; i++) { X[i] = C.x[i] - ty[i] * cs[i]; Y[i] = C.y[i] + tx[i] * cs[i]; }
      C = even({ x: firm(X), y: firm(Y), z: gauss(C.z, 4) }, 2);
    }
    if (found < C.x.length * 0.7) throw new Trouble('noroad', 'The road surface could not be found along the lap. The track is built in a way the game does not know.');
    // the start line: the timing line's middle, else the first grid slot, else where the AI's line begins
    const D = n => dummies.get(n);
    let sx = C.x[0], sy = C.y[0];
    if (D('AC_TIME_0_L') && D('AC_TIME_0_R')) { sx = (D('AC_TIME_0_L').x + D('AC_TIME_0_R').x) / 2; sy = (D('AC_TIME_0_L').y + D('AC_TIME_0_R').y) / 2; } else if (D('AC_START_0')) { sx = D('AC_START_0').x; sy = D('AC_START_0').y; }
    const N = C.x.length, L = C.L;
    let i0 = 0, bd = Infinity; for (let i = 0; i < N; i++) { const d = (C.x[i] - sx) ** 2 + (C.y[i] - sy) ** 2; if (d < bd) { bd = d; i0 = i; } }
    const roll = a => { const o = new Float64Array(N); for (let i = 0; i < N; i++) o[i] = a[(i + i0) % N]; return o; };
    C = { x: roll(C.x), y: roll(C.y), z: roll(C.z), L };
    const { tx, ty } = normals(C), nl = Math.round(2 * LAT / STEP) + 1, mid = (nl - 1) / 2;
    // the tables across the track, and the road's own height
    const cls = new Uint8Array(N * nl), hh = new Float32Array(N * nl), zc = new Float64Array(N), shown = [];
    for (let i = 0; i < N; i++) {
      for (let k = 0; k < nl; k++) { const d = (k - mid) * STEP; cls[i * nl + k] = gr.look(C.x[i] - ty[i] * d, C.y[i] + tx[i] * d, C.z[i]); hh[i * nl + k] = gr.R.h; if (isFinite(gr.R.v)) shown.push(i * nl + k, gr.R.v); }
    }
    // (holes in the driving surface, filled from the drawn ground; what stands on it, a trolley or a cone, is no
    // ground: a height more than 8 cm over the usual one within 8 m along and 1 m across gives way to that)
    if (shown.length) {
      const V = new Float32Array(N * nl).fill(NaN), out = [], l = []; for (let q = 0; q < shown.length; q += 2) V[shown[q]] = shown[q + 1];
      for (let q = 0; q < shown.length; q += 2) {
        const i = Math.floor(shown[q] / nl), k = shown[q] - i * nl; l.length = 0;
        for (let a = -4; a <= 4; a++) for (let b = -2; b <= 2; b++) { const kk = k + b, r = (i + a + N) % N * nl + kk; if (kk < 0 || kk >= nl) continue; const v = isFinite(hh[r]) ? hh[r] : V[r]; if (isFinite(v)) l.push(v); }
        l.sort((a, b) => a - b); const m = l[l.length >> 1]; out.push(shown[q + 1] > m + 0.08 ? m : shown[q + 1]);
      }
      for (let q = 0; q < out.length; q++) hh[shown[q * 2]] = out[q];
    }
    for (let i = 0; i < N; i++) zc[i] = isFinite(hh[i * nl + mid]) ? hh[i * nl + mid] : NaN;
    // (a hole in the surface: the height either side of it, along the lap for the middle, across for the rest)
    if (!zc.some(isFinite)) throw new Trouble('noroad', 'The road surface could not be found along the lap. The track is built in a way the game does not know.');
    for (let i = 0; i < N; i++) if (!isFinite(zc[i])) {
      let a = 1, b = 1; while (!isFinite(zc[(i - a + N) % N])) a++; while (!isFinite(zc[(i + b) % N]) || (i + b) % N === i) b++;
      zc[i] = (zc[(i - a + N) % N] * b + zc[(i + b) % N] * a) / (a + b);
    }
    const z = gauss(zc, 1.5), hrel = new Int16Array(N * nl);
    for (let i = 0; i < N; i++) {
      const o = i * nl; let last = -1;
      for (let k = 0; k <= nl; k++) {
        if (k < nl && !isFinite(hh[o + k])) continue;
        const A = last < 0 ? (k < nl ? hh[o + k] : zc[i]) : hh[o + last], B = k < nl ? hh[o + k] : A;
        for (let q = last + 1; q < Math.min(k, nl); q++) hh[o + q] = last < 0 ? B : A + (B - A) * (q - last) / (k - last);
        last = k;
      }
      for (let k = 0; k < nl; k++) hrel[o + k] = Math.max(-32000, Math.min(32000, Math.round((hh[o + k] - z[i]) * 1000)));
    }
    // the walls: the first wall out from the middle, either side, looked for in steps of half a cell (a rail is one
    // cell of 0.25 m thick, and the tables' own 0.5 m steps passed over every second one)
    const ws = Float64Array.from(wid).sort(), hw = ws[ws.length >> 1] / 2, barr = [new Float64Array(N), new Float64Array(N)];
    // (never inside the road: what is found there and nowhere either side is a sign's foot or a seam, not a wall)
    const ext = [new Float64Array(N), new Float64Array(N)];
    for (let i = 0; i < N; i++) { const r = roadAt(C, tx, ty, i); ext[0][i] = r ? -r[0] : hw; ext[1][i] = r ? r[1] : hw; }
    const edge = ext.map(a => median(a, 2));
    for (let i = 0; i < N; i++) for (let side = 0; side < 2; side++) {
      let d = LAT; for (let q = 3; q < LAT; q += 0.125) { const e = side ? q : -q; if (gr.look(C.x[i] - ty[i] * e, C.y[i] + tx[i] * e, C.z[i]) === 6) { d = q; cls[i * nl + mid + Math.round(e / STEP)] = 6; break; } }
      // (then to the wall's own triangles there, the nearest over this station's metre either way)
      if (d < LAT) d = gr.edge(C.x[i], C.y[i], C.z[i], tx[i], ty[i], side ? 1 : -1, d, L / N / 2);
      barr[side][i] = Math.max(d, edge[side][i]);
    }
    if (found / N < 0.98) body = null; // (a line that leaves its road: see convert)
    // (and never further out than a face a car would hit: the end of a wall that stands into the road counts)
    const H = new Map(), E8 = 8, key = (x, y) => Math.floor(x / E8) * 100003 + Math.floor(y / E8);
    if (body) {
      const w = body.w;
      for (let o = 0; o < w.length; o += 8) {
        const m = Math.max(1, Math.ceil(Math.hypot(w[o + 2] - w[o], w[o + 3] - w[o + 1]) / 4)); let last = null;
        for (let k = 0; k <= m; k++) { const q = key(w[o] + (w[o + 2] - w[o]) * k / m, w[o + 1] + (w[o + 3] - w[o + 1]) * k / m); if (q === last) continue; last = q; const l = H.get(q); if (l) l.push(o); else H.set(q, [o]); }
      }
      const half = L / N / 2, R = Math.ceil(LAT / E8), seen = new Uint32Array(w.length / 8);
      for (let i = 0; i < N; i++) {
        const best = [Infinity, Infinity];
        for (let gx = -R; gx <= R; gx++) for (let gy = -R; gy <= R; gy++) {
          // (only the squares the line across the road goes through)
          if (Math.abs(gx * E8 * tx[i] + gy * E8 * ty[i]) > E8 * 1.5) continue;
          const l = H.get(key(C.x[i] + gx * E8, C.y[i] + gy * E8)); if (l) for (const o of l) {
          const ax = w[o] - C.x[i], ay = w[o + 1] - C.y[i], bx = w[o + 2] - C.x[i], by = w[o + 3] - C.y[i], sa = ax * tx[i] + ay * ty[i], sb = bx * tx[i] + by * ty[i];
          if (Math.max(sa, sb) < -half || Math.min(sa, sb) > half || seen[o >> 3] === i + 1) continue; seen[o >> 3] = i + 1;
          const da = -ax * ty[i] + ay * tx[i], db = -bx * ty[i] + by * tx[i];
          for (const s of [-half, 0, half]) {
            const f = Math.abs(sb - sa) < 1e-6 ? 0 : Math.max(0, Math.min(1, (s - sa) / (sb - sa))), d = da + (db - da) * f, k = Math.round(d / STEP) + mid; if (k < 0 || k >= nl) continue;
            const h = z[i] + hrel[i * nl + k] / 1000, foot = w[o + 4] + (w[o + 6] - w[o + 4]) * f, top = w[o + 5] + (w[o + 7] - w[o + 5]) * f;
            if (foot > h + 0.6 || top < h + 0.3) continue;
            const sd = d > 0 ? 1 : 0; if (Math.abs(d) < best[sd]) best[sd] = Math.abs(d);
          }
        } }
        for (let sd = 0; sd < 2; sd++) if (best[sd] < barr[sd][i]) barr[sd][i] = Math.max(0.8, best[sd]);
      }
    }
    // places on the lap: metres from the line, and metres to the driver's right
    const hash = near(C, 20);
    const proj = p => { const q = hash.one(p.x, p.y, 120); if (!q) return null; const i = q.k, dx = p.x - C.x[i], dy = p.y - C.y[i]; return [(((i * L / N + dx * tx[i] + dy * ty[i]) % L) + L) % L, -dx * ty[i] + dy * tx[i]]; };
    const list = pre => [...dummies.keys()].filter(k => k.startsWith(pre) && /^\d+$/.test(k.slice(pre.length))).sort((a, b) => a.slice(pre.length) - b.slice(pre.length)).map(k => proj(dummies.get(k))).filter(Boolean);
    const pits = list('AC_PIT_').sort((a, b) => a[0] - b[0]), grid = list('AC_START_');
    // the pit lane, as its distance from the middle of the road at every sample
    let pt = null;
    if (pit && body) offWalls(pit, body.w, H, E8, key, gr);
    if (pit) {
      const hp = near(pit, 20), off = new Float64Array(N), nr = new Uint8Array(N), on = [];
      for (let i = 0; i < N; i++) {
        const q = hp.one(C.x[i], C.y[i], 45); if (!q) continue;
        nr[i] = 1; off[i] = -(pit.x[q.k] - C.x[i]) * ty[i] + (pit.y[q.k] - C.y[i]) * tx[i]; on.push(off[i]);
      }
      if (on.length > 40) {
        // (its side: the boxes', or where the lane runs clear of the road)
        const vote = (pits.length ? pits.map(p => p[1]) : on.filter(v => Math.abs(v) > hw + 2)).sort((a, b) => a - b);
        const sd = vote.length && vote[vote.length >> 1] < 0 ? -1 : 1, wi = new Float64Array(N), wo = new Float64Array(N);
        // (the walls either side of the lane, straight across from the lap: metres from the lane's line, 0 where there is none within 14 m)
        for (let i = 0; i < N; i++) if (nr[i] && off[i] * sd > 0) for (const [w, dir] of [[wi, -1], [wo, 1]]) for (let q = 0.75; q < 14; q += 0.125) {
          const o = off[i] * sd + dir * q; if (o < 1) break;
          if (gr.look(C.x[i] - ty[i] * o * sd, C.y[i] + tx[i] * o * sd, C.z[i]) === 6) { w[i] = q; break; }
        }
        // (the lane itself, and the marked pit spots: where each is, and by which of the lane's points)
        const hs = near(pit, 20), spots = [...dummies.keys()].filter(k => /^AC_PIT_\d+$/.test(k)).map(k => { const p = dummies.get(k), q = hs.one(p.x, p.y, 25); return q && [p.x, p.y, q.k]; }).filter(Boolean);
        // (and the ground along it, with its tilt to the right: where the lane is far from the lap the tables above do not reach)
        const pn = pit.x.length, pz = new Float64Array(pn), pb = new Float64Array(pn), wl = new Float64Array(pn), wr = new Float64Array(pn);
        for (let k = 0; k < pn; k++) {
          const a = Math.max(0, k - 2), b = Math.min(pn - 1, k + 2), dx = pit.x[b] - pit.x[a], dy = pit.y[b] - pit.y[a], l = Math.hypot(dx, dy) || 1;
          // (the line may be drawn well above the ground, nearer to a second level's: looked for lower down too)
          let zk = pit.z[k]; const at = e => { const c = gr.look(pit.x[k] - dy / l * e, pit.y[k] + dx / l * e, zk); return c === 255 ? gr.R.v : gr.R.h; };
          for (const dz of [0, -0.6, -1.2, 0.6]) { zk = pit.z[k] + dz; if (Math.abs(at(0) - pit.z[k]) < 1.6) break; }
          const h = at(0), r = at(1.5), q = at(-1.5);
          // (and its walls, straight across from the lane itself: metres to its left and right, 0 where there is none within 14 m)
          for (const [w, sg] of [[wl, -1], [wr, 1]]) for (let e = 0.75; e < 14; e += 0.125) if (gr.look(pit.x[k] - dy / l * e * sg, pit.y[k] + dx / l * e * sg, zk) === 6) { w[k] = e; break; }
          pz[k] = isFinite(h) && Math.abs(h - pit.z[k]) < 2 ? h : NaN; pb[k] = isFinite(r) && isFinite(q) && Math.abs(r - q) < 0.5 ? (r - q) / 3 : 0;
        }
        // (no ground found, nor any drawn: as far under the drawn line as it is along the rest)
        // (a thing standing in the lane is no ground: over the usual height within 8 m by more than 8 cm, it is that height)
        { const p0 = pz.slice(); for (let k = 0; k < pn; k++) { const l = []; for (let a = Math.max(0, k - 8); a <= Math.min(pn - 1, k + 8); a++) if (isFinite(p0[a])) l.push(p0[a]); l.sort((a, b) => a - b); const m = l[l.length >> 1]; if (p0[k] > m + 0.08) { pz[k] = m; pb[k] = 0; } } }
        const under = Array.from(pz, (v, k) => pit.z[k] - v).filter(isFinite).sort((a, b) => a - b), mid = under.length ? under[under.length >> 1] : 0;
        for (let k = 0; k < pn; k++) if (!isFinite(pz[k])) pz[k] = pit.z[k] - mid;
        pt = { off, near: nr, side: sd, wi, wo, x: pit.x, y: pit.y, z: gauss(pz, 2, true), b: gauss(pb, 3, true), wl, wr, spots };
      }
    }
    // the map's own racing line, as metres to the right of the road's middle at every second station: where the
    // line crosses straight across the road there. It is what the AI drives (js/learnjob.js), if it is a line
    // on this road: null when a tenth of it or more lies off the asphalt and its kerbs
    let line = null;
    if (guide.line) {
      const Q = guide.line, m = Q.x.length, hq = near(Q, 20), o = new Float64Array(N).fill(NaN); let on = 0;
      for (let i = 0; i < N; i++) {
        let b = Infinity;
        hq.each(C.x[i], C.y[i], 45, k => {
          const j = (k + 1) % m, ax = Q.x[k] - C.x[i], ay = Q.y[k] - C.y[i], bx = Q.x[j] - C.x[i], by = Q.y[j] - C.y[i], sa = ax * tx[i] + ay * ty[i], sb = bx * tx[i] + by * ty[i];
          if (!(sa <= 0 && sb > 0)) return; // (across it, and the way the lap goes)
          const f = sa / (sa - sb), d = -(ax + (bx - ax) * f) * ty[i] + (ay + (by - ay) * f) * tx[i]; if (Math.abs(d) < Math.abs(b)) b = d;
        });
        if (b < Infinity) { o[i] = b; if (b < edge[1][i] + 1.5 && b > -edge[0][i] - 1.5) on++; }
      }
      if (on > N * 0.9) {
        for (let i = 0; i < N; i++) if (!isFinite(o[i])) { let a = 1, b = 1; while (!isFinite(o[(i - a + N) % N])) a++; while (!isFinite(o[(i + b) % N])) b++; o[i] = (o[(i - a + N) % N] * b + o[(i + b) % N] * a) / (a + b); }
        // (the recording's own jitter taken out, and what that took off a tight bend given back)
        const g = gauss(o, 2.5), r = gauss(o.map((v, i) => v - g[i]), 2.5); line = [];
        for (let i = 0; i < N; i += 2) line.push(+(g[i] + r[i]).toFixed(2));
      }
    }
    // how it reads: width at the narrow, usual and wide places, and what share of the lap has walls close by
    let close = 0; for (let i = 0; i < N; i++) for (const b of barr) if (b[i] < hw + 5) close++;
    const at = q => ws[Math.min(ws.length - 1, Math.floor(ws.length * q))];
    return { N, L, hw, x: C.x, y: C.y, z, lat0: -LAT, latStep: STEP, nl, clsA: cls, hA: hrel, barr, pits, grid, pit: pt, line,
      info: { width: [at(0.1), at(0.5), at(0.9)], found: found / N, walls: close / (2 * N), rev: given ? 3 : 2 } };
  }
  AC.survey = survey;

  // A track surveyed before onRoad was (info.rev 2), as it is stored: does its middle leave the road, by where the map's line is?
  AC.astray = D => {
    if ((D.info && D.info.rev >= 2) || !D.line || !D.mesh) return false;
    let k = 0; for (const v of D.line) if (Math.abs(v) > D.hw + 1.5) k++; return k >= 4;
  };
  // The road's middle by its edge lines (js/acedge.js findEdges), metres right of the surveyed one at each station: null where
  // the two agree, or where too little of the lap has lines to go by. Between lines it is drawn straight.
  AC.middleOf = (D, r) => {
    const N = D.N, m = new Float64Array(N), ok = new Uint8Array(N); let n = 0, off = 0;
    for (let i = 0; i < N; i++) if (r.how[0][i] && r.how[1][i] && r.how[0][i] < 3 && r.how[1][i] < 3) { ok[i] = 1; n++; m[i] = (r.e[1][i] - r.e[0][i]) / 2; if (Math.abs(m[i]) > 0.75) off++; }
    if (n < N * 0.5 || off < N * 0.015) return null;
    let first = 0; while (!ok[first]) first++;
    for (let q = first, a = first; q <= first + N; q++) if (ok[q % N]) { for (let k = a + 1; k < q; k++) m[k % N] = m[a % N] + (m[q % N] - m[a % N]) * (k - a) / (q - a); a = q; }
    return gauss(median(m, 5), 3);
  };
  // Then it is surveyed again, from its driving meshes, with its old tables for what those do not hold (ground that is only drawn).
  // m: how far its middle is to move (middleOf), or none to have it looked for again
  AC.resurvey = (D, m) => {
    const N = D.N, { tx, ty } = normals(D), M = D.mesh, ds = D.L / N, mid = (D.nl - 1) / 2, X = [], Y = [], Z = [];
    for (let k = 0; k < D.line.length; k++) {
      const i = k * 2 % N, x = D.x[i] - ty[i] * D.line[k], y = D.y[i] + tx[i] * D.line[k], m = X.length;
      if (m && (x - X[m - 1]) * tx[i] + (y - Y[m - 1]) * ty[i] < 0.5) continue; // (where the old lap folded over itself)
      X.push(x); Y.push(y); Z.push(D.z[i]);
    }
    const G = even({ x: Float64Array.from(X), y: Float64Array.from(Y), z: Float64Array.from(Z) }, 2), guide = { x: gauss(G.x, 3), y: gauss(G.y, 3), z: gauss(G.z, 3), L: G.L, line: G };
    const pit = D.pit ? { x: Float64Array.from(D.pit.x), y: Float64Array.from(D.pit.y), z: Float64Array.from(D.pit.z) } : null, gr = makeGround(guide, pit, 58), p = M.p, w = M.w;
    for (let k = 0; k < M.s.length; k++) { const a = M.i[k * 3] * 3, b = M.i[k * 3 + 1] * 3, c = M.i[k * 3 + 2] * 3; gr.fill(M.s[k], p[a], p[a + 1], p[a + 2], p[b], p[b + 1], p[b + 2], p[c], p[c + 1], p[c + 2]); }
    for (let o = 0; o < w.length; o += 8) gr.foot(w[o], w[o + 1], w[o + 2], w[o + 3], Math.min(w[o + 4], w[o + 6]), Math.max(w[o + 5], w[o + 7]));
    const old = near(D, 20), mesh = gr.look, R = gr.R;
    gr.look = (x, y, z) => {
      const c = mesh(x, y, z); if (c !== 255) return c;
      const q = old.one(x, y, 42); if (!q) return 255;
      const i = q.k, d = -(x - D.x[i]) * ty[i] + (y - D.y[i]) * tx[i], k = Math.round(d / D.latStep) + mid; if (k < 0 || k >= D.nl) return 255;
      const s = D.clsA[i * D.nl + k], h = D.z[i] + D.hA[i * D.nl + k] / 1000;
      if (s === 6) return 6; if (!(R.v === R.v)) R.v = h; return 255;
    };
    const marks = new Map(), put = (n, [s, d]) => { const i = Math.floor(s / ds) % N, a = s - i * ds; marks.set(n, { x: D.x[i] + tx[i] * a - ty[i] * d, y: D.y[i] + ty[i] * a + tx[i] * d }); };
    D.pits.forEach((v, k) => put('AC_PIT_' + k, v)); D.grid.forEach((v, k) => put('AC_START_' + k, v)); put('AC_TIME_0_L', [0, -1]); put('AC_TIME_0_R', [0, 1]);
    let given = null;
    if (m) {
      const x = [], y = [], z = [];
      for (let i = 0; i < N; i++) {
        const px = D.x[i] - ty[i] * m[i], py = D.y[i] + tx[i] * m[i], k = x.length;
        if (k && (px - x[k - 1]) * tx[i] + (py - y[k - 1]) * ty[i] < 0.4) continue; // (round the inside of a bend its stations close up)
        x.push(px); y.push(py); z.push(D.z[i]);
      }
      given = even({ x: Float64Array.from(x), y: Float64Array.from(y), z: Float64Array.from(z) }, 2);
    }
    return survey(guide, pit, gr, marks, { w }, given);
  };

  // ---------- the driving meshes themselves ----------
  // What js/acmesh.js drives on: every triangle of the driving surfaces near the lap and the lane, as it is,
  // and the walls' faces seen from above (a wall's many triangles that stand on one line become one).
  function makePhys(gr) {
    const P = [], I = [], S = [], walls = new Map(); let np = 0, solid = true;
    const MM = v => Math.round(v * 100); // (walls' ends to the centimetre)
    function face(ax, ay, az, bx, by, bz, cx, cy, cz) {
      // (an upright triangle from above is a line: from the corner furthest one way to the furthest the other)
      const V = [[ax, ay, az], [bx, by, bz], [cx, cy, cz]]; let a = 0, b = 1, l = -1;
      for (const [q, r] of [[0, 1], [1, 2], [2, 0]]) { const d = (V[q][0] - V[r][0]) ** 2 + (V[q][1] - V[r][1]) ** 2; if (d > l) { l = d; a = q; b = r; } }
      if (l < 2.5e-5 || (!solid && Math.max(az, bz, cz) - Math.min(az, bz, cz) < 0.25)) return; // (nor is a kerb's or a road's own edge)
      const m = V[3 - a - b]; let A = V[a], B = V[b];
      if (A[0] > B[0] || (A[0] === B[0] && A[1] > B[1])) { const t = A; A = B; B = t; }
      const f = Math.max(0, Math.min(1, ((m[0] - A[0]) * (B[0] - A[0]) + (m[1] - A[1]) * (B[1] - A[1])) / l));
      // (foot and top at either end: the third corner over an end belongs to it; one in between lifts or lowers the line)
      let a0 = A[2], a1 = A[2], b0 = B[2], b1 = B[2];
      if (f < 0.02) { a0 = Math.min(a0, m[2]); a1 = Math.max(a1, m[2]); } else if (f > 0.98) { b0 = Math.min(b0, m[2]); b1 = Math.max(b1, m[2]); } else {
        const on = A[2] + (B[2] - A[2]) * f, up = m[2] - on; if (up > 0) { a1 += up; b1 += up; } else { a0 += up; b0 += up; }
      }
      const key = MM(A[0]) + ',' + MM(A[1]) + ',' + MM(B[0]) + ',' + MM(B[1]), w = walls.get(key);
      if (!w) { walls.set(key, [A[0], A[1], B[0], B[1], a0, a1, b0, b1]); return; }
      if (a0 > w[5] + 0.5 || a1 < w[4] - 0.5) { walls.set(key + ',' + MM(a0), [A[0], A[1], B[0], B[1], a0, a1, b0, b1]); return; } // (one above another, a gap between)
      w[4] = Math.min(w[4], a0); w[5] = Math.max(w[5], a1); w[6] = Math.min(w[6], b0); w[7] = Math.max(w[7], b1);
    }
    return {
      add(m, W, c) {
        const p = W.P, ix = m.ix, own = new Map(); solid = c === 6;
        const pt = k => { let q = own.get(k); if (q == null) { q = np++; own.set(k, q); P.push(p[k * 3], p[k * 3 + 1], p[k * 3 + 2]); } return q; };
        for (let k = 0; k + 2 < ix.length; k += 3) {
          const a = ix[k] * 3, b = ix[k + 1] * 3, d = ix[k + 2] * 3;
          if (!gr.hits(Math.min(p[a], p[b], p[d]), Math.min(p[a + 1], p[b + 1], p[d + 1]), Math.max(p[a], p[b], p[d]), Math.max(p[a + 1], p[b + 1], p[d + 1]))) continue;
          const ux = p[b] - p[a], uy = p[b + 1] - p[a + 1], uz = p[b + 2] - p[a + 2], vx = p[d] - p[a], vy = p[d + 1] - p[a + 1], vz = p[d + 2] - p[a + 2];
          const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = Math.abs(ux * vy - uy * vx), l = Math.hypot(nx, ny, nz); if (l < 1e-9) continue;
          if (nz > 0.5 * l) { if (c !== 6) { I.push(pt(ix[k]), pt(ix[k + 1]), pt(ix[k + 2])); S.push(c); } } else face(p[a], p[a + 1], p[a + 2], p[b], p[b + 1], p[b + 2], p[d], p[d + 1], p[d + 2]);
        }
      },
      done() {
        const w = new Float32Array(walls.size * 8); let o = 0; for (const v of walls.values()) { w.set(v, o); o += 8; }
        return { p: Float32Array.from(P), i: Uint32Array.from(I), s: Uint8Array.from(S), w };
      },
    };
  }

  // ---------- textures: S3TC blocks with their mip levels ----------
  // A graphics card reads these blocks as they are, at an eighth to a quarter of the memory of a plain
  // picture. Most tracks carry them already; the rest (png, jpg, plain dds) are packed here. js/acpics.js reads the files.
  // half the size: the mean of four pixels, colour weighted by how solid each is (a leaf's dark
  // surround must not creep into its edge)
  function half(px, w, h) {
    const W = Math.max(1, w >> 1), H = Math.max(1, h >> 1), o = new Uint8ClampedArray(W * H * 4);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      let r = 0, g = 0, b = 0, a = 0, r1 = 0, g1 = 0, b1 = 0;
      for (let k = 0; k < 4; k++) { const q = (Math.min(h - 1, y * 2 + (k >> 1)) * w + Math.min(w - 1, x * 2 + (k & 1))) * 4, al = px[q + 3]; r += px[q] * al; g += px[q + 1] * al; b += px[q + 2] * al; a += al; r1 += px[q]; g1 += px[q + 1]; b1 += px[q + 2]; }
      const q = (y * W + x) * 4;
      if (a) { o[q] = r / a; o[q + 1] = g / a; o[q + 2] = b / a; } else { o[q] = r1 / 4; o[q + 1] = g1 / 4; o[q + 2] = b1 / 4; }
      o[q + 3] = a / 4;
    }
    return { px: o, w: W, h: H };
  }
  // pixels into DXT1 (solid) or DXT5 (see-through) blocks: each block's colours along the line between
  // its two ends
  function pack(px, w, h, alpha) {
    const bs = alpha ? 16 : 8, out = new Uint8Array(AC.levelSize(w, h, alpha ? 'DXT5' : 'DXT1')), t = new Int32Array(64);
    let o = 0;
    for (let by = 0; by < h; by += 4) for (let bx = 0; bx < w; bx += 4, o += bs) {
      let lr = 255, lg = 255, lb = 255, hr = 0, hg = 0, hb = 0, la = 255, ha = 0, mr = 0, mg = 0, mb = 0;
      for (let k = 0; k < 16; k++) {
        const q = (Math.min(h - 1, by + (k >> 2)) * w + Math.min(w - 1, bx + (k & 3))) * 4, r = px[q], g = px[q + 1], b = px[q + 2], a = px[q + 3];
        t[k * 4] = r; t[k * 4 + 1] = g; t[k * 4 + 2] = b; t[k * 4 + 3] = a; mr += r; mg += g; mb += b;
        if (r < lr) lr = r; if (r > hr) hr = r; if (g < lg) lg = g; if (g > hg) hg = g; if (b < lb) lb = b; if (b > hb) hb = b; if (a < la) la = a; if (a > ha) ha = a;
      }
      // (which corners of the block's colour box the line joins: by how red and blue go with green)
      mr /= 16; mg /= 16; mb /= 16;
      let rg = 0, bg = 0; for (let k = 0; k < 16; k++) { const g = t[k * 4 + 1] - mg; rg += (t[k * 4] - mr) * g; bg += (t[k * 4 + 2] - mb) * g; }
      const ir = (hr - lr) >> 4, ig = (hg - lg) >> 4, ib = (hb - lb) >> 4;
      lr += ir; hr -= ir; lg += ig; hg -= ig; lb += ib; hb -= ib;
      if (rg < 0) { const s = lr; lr = hr; hr = s; } if (bg < 0) { const s = lb; lb = hb; hb = s; }
      const p5 = (r, g, b) => (Math.round(r * 31 / 255) << 11) | (Math.round(g * 63 / 255) << 5) | Math.round(b * 31 / 255);
      let c0 = p5(hr, hg, hb), c1 = p5(lr, lg, lb), c = alpha ? o + 8 : o;
      if (c0 < c1) { const s = c0; c0 = c1; c1 = s; }
      out[c] = c0; out[c + 1] = c0 >> 8; out[c + 2] = c1; out[c + 3] = c1 >> 8;
      if (c0 !== c1) {
        const R0 = (c0 >> 11 & 31) * 255 / 31, G0 = (c0 >> 5 & 63) * 255 / 63, B0 = (c0 & 31) * 255 / 31, dr = (c1 >> 11 & 31) * 255 / 31 - R0, dg = (c1 >> 5 & 63) * 255 / 63 - G0, db = (c1 & 31) * 255 / 31 - B0, dd = 3 / (dr * dr + dg * dg + db * db);
        for (let k = 0; k < 16; k++) {
          const s = Math.max(0, Math.min(3, Math.round(((t[k * 4] - R0) * dr + (t[k * 4 + 1] - G0) * dg + (t[k * 4 + 2] - B0) * db) * dd)));
          out[c + 4 + (k >> 2)] |= (s === 0 ? 0 : s === 3 ? 1 : s + 1) << ((k & 3) * 2);
        }
      }
      if (alpha) {
        out[o] = ha; out[o + 1] = la;
        if (ha > la) for (let k = 0; k < 16; k++) {
          const s = Math.max(0, Math.min(7, Math.round((ha - t[k * 4 + 3]) * 7 / (ha - la)))), v = s === 0 ? 0 : s === 7 ? 1 : s + 1, bit = k * 3, q = o + 2 + (bit >> 3);
          out[q] |= v << (bit & 7); if ((bit & 7) > 5) out[q + 1] |= v >> (8 - (bit & 7));
        }
      }
    }
    return out;
  }
  // a picture (png, jpg and what else the browser knows) as pixels, no larger than cap a side
  async function picture(b, cap) {
    if (typeof createImageBitmap === 'undefined') return null;
    let im; try { im = await createImageBitmap(new Blob([b])); } catch (e) { return null; }
    const k = Math.min(1, cap / Math.max(im.width, im.height)), w = Math.max(4, Math.round(im.width * k / 4) * 4), h = Math.max(4, Math.round(im.height * k / 4) * 4);
    const g = new OffscreenCanvas(w, h).getContext('2d', { willReadFrequently: true });
    g.imageSmoothingQuality = 'high'; g.drawImage(im, 0, 0, w, h); im.close();
    return { px: g.getImageData(0, 0, w, h).data, w, h };
  }
  // sides that are whole blocks of four, by the nearest pixel
  function wholeBlocks(I) {
    const w = Math.max(4, Math.round(I.w / 4) * 4), h = Math.max(4, Math.round(I.h / 4) * 4);
    const from = new Uint32Array(I.px.buffer, I.px.byteOffset, I.w * I.h), to = new Uint32Array(w * h);
    for (let y = 0; y < h; y++) {
      const row = Math.floor((y + 0.5) * I.h / h) * I.w;
      for (let x = 0; x < w; x++) to[y * w + x] = from[row + Math.floor((x + 0.5) * I.w / w)];
    }
    return { px: new Uint8ClampedArray(to.buffer), w, h };
  }
  const DRAWN = /^(DXT\d|BC7)$/; // (the blocks the game's materials take as they are, js/r3-ac.js)
  // the levels a dds file holds, the largest first: { w, h, p, n }, n bytes from p on
  function levelsIn(b, D) {
    const out = [];
    let p = D.off, w = D.w, h = D.h;
    for (let m = 0; m < D.mips; m++) {
      const n = AC.levelSize(w, h, D.fmt);
      if (p + n > b.length) break;
      out.push({ w, h, p, n });
      if (w === 1 && h === 1) break;
      p += n;
      w = Math.max(1, w >> 1);
      h = Math.max(1, h >> 1);
    }
    return out;
  }
  // those of them that can be drawn as they are, or null: none too large, and the smaller ones there, down to 4 pixels
  function asTheyAre(D, all, cap) {
    if ((D.w | D.h) & 3 || !DRAWN.test(D.fmt)) return null;
    const keep = all.filter(l => Math.max(l.w, l.h) <= cap);
    if (!keep.length || (keep.length < 3 && Math.max(keep[0].w, keep[0].h) > 8)) return null;
    const whole4 = keep.filter(l => l.w >= 4 && l.h >= 4);
    while (whole4.length && (whole4[0].w | whole4[0].h) & 3) whole4.shift();
    return whole4.length ? whole4 : keep.slice(0, 1);
  }
  // a texture file into { fmt, w, h, levels: [bytes] }, or null where it cannot be read
  async function texture(b, cap) {
    const D = AC.ddsHead(b), all = D && D.fmt ? levelsIn(b, D) : [], use = asTheyAre(D || {}, all, cap);
    if (use) return { fmt: D.fmt, w: use[0].w, h: use[0].h, levels: use.map(l => b.slice(l.p, l.p + l.n)) };
    let I = null;
    if (!D) I = await picture(b, cap);
    else {
      const px = all.length ? AC.pixelsOf(b, all[0].p, D.w, D.h, D.fmt) : D.halves || D.bits ? AC.plainPixels(b, D) : null;
      if (px) I = { px, w: D.w, h: D.h };
    }
    if (!I) return null;
    while (Math.max(I.w, I.h) > cap) I = half(I.px, I.w, I.h);
    if ((I.w | I.h) & 3) I = wholeBlocks(I);
    let alpha = false;
    for (let k = 3; k < I.px.length && !alpha; k += 4) alpha = I.px[k] < 250;
    const levels = [], w = I.w, h = I.h;
    for (;;) {
      levels.push(pack(I.px, I.w, I.h, alpha));
      if (I.w <= 4 || I.h <= 4) break;
      I = half(I.px, I.w, I.h);
    }
    return { fmt: alpha ? 'DXT5' : 'DXT1', w, h, levels };
  }
  Object.assign(AC, { pack, half, texture });

  // ---------- the scenery ----------
  const GRID = 260, REACH = 1400;
  // (a picture's largest side in pixels, and what all of a track's may take in video memory together: where they would take
  // more, the largest are halved first)
  const SIDE = 2048, ALL_PICTURES = 350e6;
  // halves the largest of the pictures until they take no more than most bytes together
  function within(texs, most) {
    const all = [...texs.values()].filter(Boolean), size = t => t.levels[0].length;
    let held = all.reduce((n, t) => n + t.levels.reduce((m, l) => m + l.length, 0), 0);
    while (held > most) {
      const can = all.filter(t => t.levels.length > 1 && !((t.w | t.h) & 7));
      if (!can.length) return;
      const big = can.reduce((a, t) => (size(t) > size(a) ? t : a));
      held -= big.levels.shift().length;
      big.w >>= 1;
      big.h >>= 1;
    }
  }
  const NOT = /^(AC_|groove|skidmarks)|_SHADOW$|sky[-_ ]?(dome|box|sphere)|^sky$/i;
  const SLOTS = ['txDiffuse', 'txMask', 'txDetail', 'txDetailR', 'txDetailG', 'txDetailB', 'txDetailA'];
  // A map holds some things several times over, each version drawn between two distances (a stack of tyres at Monza: up to
  // 20 m, 20 to 30, 30 to 600). Those are marked, so that they are drawn in turn and never one in the other. The last one of
  // such things may be made of another material, so they are found by their place and the distance where one follows the other
  function markTurns(groups) {
    const later = groups.filter(g => g.from > 0);
    for (const g of groups) {
      g.turn = g.from > 0 || later.some(l => l.i === g.i && l.j === g.j && l.lod > g.lod && l.from > g.lod * 0.6 && l.from < g.lod * 1.6);
    }
  }
  // What a drawn material lies on, by the track's own driving surfaces: square metres over [paved, kerb, grass, gravel]. A
  // material's name says it only where its maker cared to (js/r3-ac.js groundOf)
  const LIES = [0, 1, 0, 2, 3, 0]; // (by the surface's code, readSurfaces)
  function groundUnder(mats, groups, gr) {
    for (const m of mats) m.on = [0, 0, 0, 0];
    for (const g of groups.values()) {
      if (g.from) continue; // (a stand-in for far away)
      for (const { pos, ix } of g.parts) {
        for (let t = 0; t < ix.length; t += 3) {
          const a = ix[t] * 3, b = ix[t + 1] * 3, c = ix[t + 2] * 3;
          const area = Math.abs((pos[b] - pos[a]) * (pos[c + 2] - pos[a + 2]) - (pos[c] - pos[a]) * (pos[b + 2] - pos[a + 2])) / 2;
          if (area < 0.01) continue;
          const h = (pos[a + 1] + pos[b + 1] + pos[c + 1]) / 3, s = gr.look((pos[a] + pos[b] + pos[c]) / 3, (pos[a + 2] + pos[b + 2] + pos[c + 2]) / 3, h);
          if (s < LIES.length && Math.abs(gr.R.h - h) < 0.3) mats[g.mid].on[LIES[s]] += area;
        }
      }
    }
    for (const m of mats) m.on = m.on.map(Math.round);
  }
  // Fewer and larger pieces to draw: first the pieces of a cell together however far each is drawn, then small ones of one
  // material over three cells by three (a draw costs the same however small). What is drawn in turn stays apart
  function joinGroups(groups) {
    markTurns([...groups.values()]);
    const join = (all, key, g) => {
      const j = all.get(key);
      if (!j) { all.set(key, Object.assign({}, g, { parts: g.parts.slice() })); return; }
      j.parts.push(...g.parts); j.nv += g.nv; j.ni += g.ni; j.cast |= g.cast; j.lod = Math.max(j.lod, g.lod);
    };
    const cells = new Map(), joined = new Map();
    for (const [key, g] of groups) join(cells, g.turn ? key : [g.mid, g.i, g.j].join(':'), g);
    for (const [key, g] of cells) {
      join(joined, g.turn || g.ni >= 9000 ? key : [g.mid, 's', Math.floor(g.i / 3), Math.floor(g.j / 3)].join(':'), g);
    }
    return joined;
  }
  // a mesh's points as they are kept, 32 bytes each: place, facing and picture place
  function pointsOf(m, P) {
    const v = m.v, M = m.M, n = m.nv, pos = new Float32Array(n * 3), nrm = new Int8Array(n * 4), uv = new Float32Array(n * 2);
    for (let k = 0; k < n; k++) {
      pos[k * 3] = P[k * 3]; pos[k * 3 + 1] = P[k * 3 + 2]; pos[k * 3 + 2] = P[k * 3 + 1];
      const a = v[k * 11 + 3], h = v[k * 11 + 4], c = v[k * 11 + 5], x = a * M[0] + h * M[4] + c * M[8], y = a * M[1] + h * M[5] + c * M[9], z = a * M[2] + h * M[6] + c * M[10], l = 127 / (Math.hypot(x, y, z) || 1);
      nrm[k * 4] = Math.round(x * l); nrm[k * 4 + 1] = Math.round(y * l); nrm[k * 4 + 2] = Math.round(z * l);
      uv[k * 2] = v[k * 11 + 6]; uv[k * 2 + 1] = v[k * 11 + 7];
    }
    return { pos, nrm, uv, ix: m.ix, n };
  }
  // How the scenery is brought in. 2: every packed picture read, things drawn by their distances, materials by what they lie on
  const SCENERY = 2;
  AC.SCENERY = SCENERY;
  function makeScene(guide, sink) {
    const mats = [], bySig = new Map(), groups = new Map(), texs = new Map(), aside = new Map(), lap = near(guide, 200);
    let fileMats = [], lost = [], tris = 0;
    const unread = new Set(); // (pictures of things that are drawn which could not be read)
    const S = {
      want: (name, size) => !texs.has(name) && size < 200e6,
      async texture(name, bytes) {
        // (maps of bumps and gloss are not drawn here, but some makers mix a ground's pictures by one: kept small and aside
        // until the materials, which come after the pictures, say so)
        if (/(_nm|_nrm|_norm|normal|_bump|_spec)[^/]*\.\w+$/i.test(name)) { aside.set(name, await texture(bytes, 512)); return; }
        texs.set(name, await texture(bytes, SIDE));
        within(texs, ALL_PICTURES);
      },
      materials(list) {
        for (const m of list) for (const s of SLOTS) if (aside.has(m.tex[s])) texs.set(m.tex[s], aside.get(m.tex[s]));
        aside.clear();
        lost = list.map(m => (texs.get(m.tex.txDiffuse) === null ? m.tex.txDiffuse : null));
        fileMats = list.map(m => {
          const tex = {}; for (const s of SLOTS) if (m.tex[s] && texs.get(m.tex[s])) tex[s] = m.tex[s];
          const props = {}; for (const k of ['ksDiffuse', 'ksAmbient', 'ksSpecular', 'ksSpecularEXP', 'ksEmissive', 'ksAlphaRef', 'multR', 'multG', 'multB', 'multA', 'detailUVMultiplier']) if (m.props[k] != null) props[k] = +m.props[k].toFixed(3);
          const sig = JSON.stringify([m.shader, tex, m.blend, m.alphaTest, props]);
          if (!bySig.has(sig)) { bySig.set(sig, mats.length); mats.push({ name: m.name, shader: m.shader, blend: m.blend, alphaTest: m.alphaTest, props, tex }); }
          return bySig.get(sig);
        });
      },
      mesh(m, W) {
        if (!m.vis || !m.rend || !m.active || !m.nv || NOT.test(m.name)) return;
        const mid = fileMats[m.mat]; if (mid == null) return;
        const b = W.b, cx = (b[0] + b[3]) / 2, cy = (b[1] + b[4]) / 2, r = Math.hypot(b[3] - b[0], b[4] - b[1]) / 2;
        const q = lap.one(cx, cy, REACH + Math.min(r, 6000)); if (!q || q.d - r > REACH) return;
        if (lost[m.mat]) unread.add(lost[m.mat]);
        const i = Math.floor(cx / GRID), j = Math.floor(cy / GRID), from = Math.max(0, m.lodIn), lod = m.lodOut > 0 ? m.lodOut : 1e9;
        const key = [mid, i, j, from, lod].join(':');
        let g = groups.get(key);
        if (!g) groups.set(key, g = { mid, i, j, from, lod, parts: [], nv: 0, ni: 0, cast: 0 });
        g.parts.push(pointsOf(m, W.P)); g.nv += m.nv; g.ni += m.ix.length; g.cast |= m.cast;
        tris += m.ix.length / 3;
      },
      // everything written out: textures first, then the groups
      async write(gr, progress) {
        const used = new Set(); for (const m of mats) for (const s in m.tex) used.add(m.tex[s]);
        const tex = {}; let to = 0, k = 0;
        for (const name of used) {
          const t = texs.get(name), lv = [];
          for (const l of t.levels) { await sink.tex(l); lv.push([to, l.length]); to += l.length; }
          tex[name] = { fmt: t.fmt, w: t.w, h: t.h, lv }; texs.set(name, null);
          if (progress && !(++k & 15)) progress(0.4 * k / used.size);
        }
        groundUnder(mats, groups, gr);
        const joined = joinGroups(groups);
        groups.clear();
        const out = []; let off = 0, done = 0;
        const put = async u8 => { await sink.geo(u8); off += u8.length; const pad = -off & 3; if (pad) { await sink.geo(new Uint8Array(pad)); off += pad; } };
        for (const g of [...joined.values()].sort((a, b) => a.mid - b.mid)) {
          const big = g.nv > 65535, pos = new Float32Array(g.nv * 3), nrm = new Int8Array(g.nv * 4), uv = new Float32Array(g.nv * 2), ix = big ? new Uint32Array(g.ni) : new Uint16Array(g.ni), lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9];
          let v = 0, i = 0;
          for (const p of g.parts) { pos.set(p.pos, v * 3); nrm.set(p.nrm, v * 4); uv.set(p.uv, v * 2); for (let q = 0; q < p.ix.length; q++) ix[i + q] = p.ix[q] + v; v += p.n; i += p.ix.length; }
          g.parts = null;
          for (let q = 0; q < pos.length; q++) { const a = q % 3; if (pos[q] < lo[a]) lo[a] = pos[q]; if (pos[q] > hi[a]) hi[a] = pos[q]; }
          const one = { m: g.mid, nv: g.nv, ni: g.ni, i32: big ? 1 : 0, off, lo: lo.map(q => +q.toFixed(2)), hi: hi.map(q => +q.toFixed(2)), lod: g.lod, cast: g.cast };
          // (all versions of a thing are measured from the middle of their cell, so that one ends where the next begins)
          if (g.turn) Object.assign(one, { from: g.from, at: [(g.i + 0.5) * GRID, (g.j + 0.5) * GRID], r: GRID * Math.SQRT1_2 });
          out.push(one);
          for (const a of [pos, nrm, uv, ix]) await put(new Uint8Array(a.buffer));
          if (progress && !(++done & 15)) progress(0.4 + 0.6 * done / joined.size);
        }
        return { v: 1, mats, tex, groups: out, tris, geo: off, texBytes: to, unread: unread.size };
      },
    };
    return S;
  }
  AC.makeScene = makeScene;

  // ---------- is the lap on the road? ----------
  // Everything else is measured from the AI's line, so a line that leaves its road takes the lap with it: a 2019 Monaco's
  // fast_lane.ai, half edited, runs straight over the harbour, and a car that kept to the road met the lap's edge there, an
  // unseen wall. The finished lines lay beside it in the same map. So the line is held against the driving surface: where it is
  // off it the best of the map's other lines is taken, and where they all are, the way along the road itself.
  function makeRoad() {
    const PAVED = [1, 1, 1, 0, 0, 1, 0], T = [], F = [], SQ = 8, at = new Map(), key = (i, j) => i * 100003 + j;
    function add(m, W, c) {
      const P = W.P, ix = m.ix; if (c !== 6 && !PAVED[c]) return;
      for (let k = 0; k + 2 < ix.length; k += 3) {
        const a = ix[k] * 3, b = ix[k + 1] * 3, d = ix[k + 2] * 3;
        if (c === 6) { // (a wall: the edges it stands on, seen from above)
          const ux = P[b] - P[a], uy = P[b + 1] - P[a + 1], uz = P[b + 2] - P[a + 2], vx = P[d] - P[a], vy = P[d + 1] - P[a + 1], vz = P[d + 2] - P[a + 2], nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
          if (Math.abs(nz) > 0.6 * Math.hypot(nx, ny, nz)) continue;
          const lo = Math.min(P[a + 2], P[b + 2], P[d + 2]), hi = Math.max(P[a + 2], P[b + 2], P[d + 2]);
          for (const [p, q] of [[a, b], [b, d], [d, a]]) F.push(P[p], P[p + 1], P[q], P[q + 1], lo, hi);
          continue;
        }
        const o = T.length, x0 = Math.min(P[a], P[b], P[d]), x1 = Math.max(P[a], P[b], P[d]), y0 = Math.min(P[a + 1], P[b + 1], P[d + 1]), y1 = Math.max(P[a + 1], P[b + 1], P[d + 1]);
        if ((x1 - x0) * (y1 - y0) > 1e6) continue; // (a plane under the whole map is no road)
        T.push(P[a], P[a + 1], P[a + 2], P[b], P[b + 1], P[b + 2], P[d], P[d + 1], P[d + 2], c);
        for (let i = Math.floor(x0 / SQ); i <= Math.floor(x1 / SQ); i++) for (let j = Math.floor(y0 / SQ); j <= Math.floor(y1 / SQ); j++) { const q = key(i, j), l = at.get(q); if (l) l.push(o); else at.set(q, [o]); }
      }
    }
    // the paved surface at a spot at about the height z, -1 none
    function on(x, y, z) {
      const l = at.get(key(Math.floor(x / SQ), Math.floor(y / SQ))); let best = -1; if (!l) return -1;
      for (const o of l) {
        const ax = T[o], ay = T[o + 1], bx = T[o + 3], by = T[o + 4], cx = T[o + 6], cy = T[o + 7], d = (by - cy) * (ax - cx) + (cx - bx) * (ay - cy); if (Math.abs(d) < 1e-9) continue;
        const u = ((by - cy) * (x - cx) + (cx - bx) * (y - cy)) / d, v = ((cy - ay) * (x - cx) + (ax - cx) * (y - cy)) / d, w = 1 - u - v;
        if (u < -1e-6 || v < -1e-6 || w < -1e-6 || Math.abs(u * T[o + 2] + v * T[o + 5] + w * T[o + 8] - z) > 4) continue;
        const c = T[o + 9]; if (best < 0 || c < best) best = c;
      }
      return best;
    }
    // where a line is off the road (nothing paved within 1.5 m of it): [from, to] by its points, the short ones left out: a
    // driving surface has seams and holes. all: their metres together, long: the longest
    function off(P, open) {
      const n = P.x.length, o = new Uint8Array(n), out = [], st = P.L / (open ? n - 1 : n); let all = 0, long = 0, s0 = 0;
      for (let i = 0; i < n; i++) { let is = false; for (const [dx, dy] of [[0, 0], [1.5, 0], [-1.5, 0], [0, 1.5], [0, -1.5]]) if (on(P.x[i] + dx, P.y[i] + dy, P.z[i]) >= 0) { is = true; break; } o[i] = is ? 0 : 1; }
      if (!open) { while (s0 < n && o[s0]) s0++; if (s0 === n) return { all: P.L, long: P.L, out: [] }; }
      for (let q = 0; q < n; q++) {
        if (!o[(s0 + q) % n]) continue;
        let m = 1; while (q + m < n && o[(s0 + q + m) % n]) m++;
        if (m * st >= 8) { out.push([(s0 + q) % n, m]); all += m * st; long = Math.max(long, m * st); }
        q += m;
      }
      return { all, long, out };
    }
    // The way along the road from one spot to another: the shortest over what is paved, round the walls, kept to the middle
    // (1 m squares; far: how long it may be). Null where there is none
    function way(ax, ay, bx, by, zlo, zhi, far) {
      const R = 160, x0 = Math.floor(Math.min(ax, bx) - R), y0 = Math.floor(Math.min(ay, by) - R), W = Math.ceil(Math.max(ax, bx) + R) - x0, H = Math.ceil(Math.max(ay, by) + R) - y0;
      if (W * H > 4e6) return null;
      const c = new Uint8Array(W * H), wall = new Uint8Array(W * H), z = (zlo + zhi) / 2, dz = (zhi - zlo) / 2 + 6;
      for (let o = 0; o < T.length; o += 10) {
        const X = [T[o], T[o + 3], T[o + 6]], Y = [T[o + 1], T[o + 4], T[o + 7]], h = (T[o + 2] + T[o + 5] + T[o + 8]) / 3; if (Math.abs(h - z) > dz) continue;
        const i0 = Math.max(0, Math.floor(Math.min(...X) - x0)), i1 = Math.min(W - 1, Math.floor(Math.max(...X) - x0)), j0 = Math.max(0, Math.floor(Math.min(...Y) - y0)), j1 = Math.min(H - 1, Math.floor(Math.max(...Y) - y0));
        if (i0 > i1 || j0 > j1) continue;
        const d = (Y[1] - Y[2]) * (X[0] - X[2]) + (X[2] - X[1]) * (Y[0] - Y[2]); if (Math.abs(d) < 1e-9) continue;
        const v = T[o + 9] === 5 ? 1 : T[o + 9] === 2 ? 2 : 3;
        for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
          const px = x0 + i + 0.5 - X[2], py = y0 + j + 0.5 - Y[2], u = ((Y[1] - Y[2]) * px + (X[2] - X[1]) * py) / d, w = ((Y[2] - Y[0]) * px + (X[0] - X[2]) * py) / d;
          if (u > -1e-6 && w > -1e-6 && u + w < 1 + 1e-6 && c[j * W + i] < v) c[j * W + i] = v;
        }
      }
      for (let o = 0; o < F.length; o += 6) {
        if (F[o + 4] > zhi + 3 || F[o + 5] < zlo - 1) continue;
        const l = Math.hypot(F[o + 2] - F[o], F[o + 3] - F[o + 1]), m = Math.max(1, Math.ceil(l * 2)); if (l > 400) continue;
        for (let k = 0; k <= m; k++) { const i = Math.floor(F[o] + (F[o + 2] - F[o]) * k / m - x0), j = Math.floor(F[o + 1] + (F[o + 3] - F[o + 1]) * k / m - y0); if (i >= 0 && j >= 0 && i < W && j < H) wall[j * W + i] = 1; }
      }
      // how far each square is from the road's edge or a wall, in squares, to 6
      const edge = new Uint8Array(W * H); let ring = []; const N4 = [1, -1, W, -W];
      for (let j = 1; j < H - 1; j++) for (let i = 1; i < W - 1; i++) { const q = j * W + i; if (!c[q] || wall[q]) continue; let e = false; for (const d of N4) if (!c[q + d] || wall[q + d]) e = true; if (e) { edge[q] = 1; ring.push(q); } }
      for (let k = 2; k <= 6; k++) { const nx = []; for (const q of ring) for (const d of N4) if (c[q + d] && !wall[q + d] && !edge[q + d]) { edge[q + d] = k; nx.push(q + d); } ring = nx; }
      for (let j = 1; j < H - 1; j++) for (let i = 1; i < W - 1; i++) { const q = j * W + i; if (c[q] && !wall[q] && !edge[q]) edge[q] = 6; }
      // (well within the road, not on the strip of it that shows behind a wall)
      const spot = (x, y) => at1(x, y, 3) >= 0 ? at1(x, y, 3) : at1(x, y, 1), at1 = (x, y, lo) => { let b = -1, bd = 1e9; const i0 = Math.floor(x - x0), j0 = Math.floor(y - y0); for (let j = -8; j <= 8; j++) for (let i = -8; i <= 8; i++) { const a = i0 + i, e = j0 + j; if (a < 1 || e < 1 || a >= W - 1 || e >= H - 1) continue; const q = e * W + a; if (edge[q] < lo) continue; const d = i * i + j * j; if (d < bd) { bd = d; b = q; } } return b; };
      const from = spot(ax, ay), to = spot(bx, by); if (from < 0 || to < 0) return null;
      const cost = new Float64Array(W * H).fill(Infinity), prev = new Int32Array(W * H).fill(-1), hq = [from], hc = [0]; cost[from] = 0;
      const push = (q, v) => { let i = hq.length; hq.push(q); hc.push(v); while (i) { const p = (i - 1) >> 1; if (hc[p] <= v) break; hq[i] = hq[p]; hc[i] = hc[p]; i = p; } hq[i] = q; hc[i] = v; };
      const pop = () => { const r = [hq[0], hc[0]], q = hq.pop(), v = hc.pop(), n = hq.length; if (n) { let i = 0; for (;;) { let k = 2 * i + 1; if (k >= n) break; if (k + 1 < n && hc[k + 1] < hc[k]) k++; if (hc[k] >= v) break; hq[i] = hq[k]; hc[i] = hc[k]; i = k; } hq[i] = q; hc[i] = v; } return r; };
      const N8 = [[1, 1], [-1, 1], [W, 1], [-W, 1], [W + 1, 1.4142], [W - 1, 1.4142], [1 - W, 1.4142], [-1 - W, 1.4142]];
      while (hq.length) {
        const [q, v] = pop(); if (v > cost[q]) continue; if (q === to) break;
        for (const [d, l] of N8) { const r = q + d; if (!edge[r]) continue; const w = v + l * (c[r] === 3 ? 1 : c[r] === 2 ? 3 : 8) * (1 + 2.5 / edge[r]); if (w < cost[r]) { cost[r] = w; prev[r] = q; push(r, w); } }
      }
      if (to !== from && prev[to] < 0) return null;
      const px = [], py = []; for (let q = to; q >= 0; q = prev[q]) { px.push(x0 + q % W + 0.5); py.push(y0 + Math.floor(q / W) + 0.5); if (q === from) break; }
      px.reverse(); py.reverse();
      let len = 0; for (let k = 1; k < px.length; k++) len += Math.hypot(px[k] - px[k - 1], py[k] - py[k - 1]);
      return len > far ? null : { x: px, y: py, len };
    }
    // a line brought back onto the road where it was off it by 24 m or more; null where the road does not go on
    function mend(P) {
      const n = P.x.length, st = P.L / n, back = Math.ceil(24 / st); let S = off(P).out.filter(s => s[1] * st >= 24); if (!S.length) return null;
      const skip = new Uint8Array(n), put = new Map();
      for (const [a, m] of S) {
        const i = (a - back + n) % n, j = (a + m + back) % n, k = m + 2 * back; if (k > n / 2) return null;
        let lo = Infinity, hi = -Infinity; for (let q = 0; q <= k; q++) { const h = P.z[(i + q) % n]; lo = Math.min(lo, h); hi = Math.max(hi, h); }
        const r = way(P.x[i], P.y[i], P.x[j], P.y[j], lo, hi, k * st * 2.5 + 60); if (!r) return null;
        // (steps between squares smoothed out, its ends left where the line is; its height along the way)
        const x = gauss(r.x, 5, true), y = gauss(r.y, 5, true), e = x.length;
        for (let q = 1; q <= k; q++) skip[(i + q) % n] = 1;
        put.set(i, Array.from(x, (v, q) => [v, y[q], P.z[i] + (P.z[j] - P.z[i]) * q / Math.max(1, e - 1)]).filter((v, q) => q % 2 === 0));
      }
      let s0 = 0; while (skip[s0]) s0++;
      const o = { x: [], y: [], z: [] }, one = (x, y, z) => { o.x.push(x); o.y.push(y); o.z.push(z); };
      for (let q = 0; q < n; q++) { const i = (s0 + q) % n; if (skip[i]) continue; one(P.x[i], P.y[i], P.z[i]); const w = put.get(i); if (w) for (const v of w) one(...v); }
      return { n: o.x.length, x: Float64Array.from(o.x), y: Float64Array.from(o.y), z: Float64Array.from(o.z) };
    }
    return { add, on, off, mend };
  }
  // The line to go by instead of the one the map was read with: { line, pit, how }, or null where that one keeps to its road (every
  // map that is right stays as it was)
  async function better(lay, guide, pit, road) {
    const read = async f => { try { return readLine(await readAll(f)); } catch (e) { return null; } }, bad = o => o.all > 0.02 * guide.L || o.long >= 24;
    const was = road.off(guide); let line = null, best = was, how = 'other', P = null;
    if (bad(was)) {
      const pts = near(guide, 20);
      for (const f of lay.lines || []) {
        const l = await read(f); let g = null; if (l) try { g = guideOf(l); } catch (e) { /* no lap */ } if (!g || g.L < 0.8 * guide.L || g.L > 1.25 * guide.L) continue;
        // (the same lap, the same way round)
        let same = 0, all = 0; const n = g.x.length, m = guide.x.length;
        for (let i = 0; i < n; i += 5) { const q = pts.one(g.x[i], g.y[i], 30); all++; if (!q) continue; const a = (i + 1) % n, b = (q.k + 1) % m; if ((g.x[a] - g.x[i]) * (guide.x[b] - guide.x[q.k]) + (g.y[a] - g.y[i]) * (guide.y[b] - guide.y[q.k]) > 0) same++; }
        if (same < 0.7 * all) continue;
        const o = road.off(g); if (o.all < best.all * 0.5 && (!line || o.all < best.all)) { best = o; line = l; }
      }
      if (bad(best)) {
        let g = guide; if (line) g = guideOf(line);
        const l = road.mend(g); let h = null; if (l) try { h = road.off(guideOf(l)); } catch (e) { /* no lap */ }
        if (h && h.all < best.all * 0.5) { line = l; best = h; how = 'road'; }
      }
    }
    // (the pit lane's line the same way, by the others the map has)
    if (pit) {
      const o = road.off(pit, true); let b = o;
      if (o.long >= 24) for (const f of lay.pits || []) { const l = await read(f); if (!l || l.n <= 10) continue; const e = even(l, 1, true), w = road.off(e, true); if (e.L > 0.6 * pit.L && e.L < 1.6 * pit.L && w.all < b.all * 0.5) { b = w; P = l; } }
    }
    return line || P ? { line, pit: P, how: line ? how : 'pit', was: Math.round(was.all), now: Math.round(best.all) } : null;
  }
  AC.makeRoad = makeRoad; AC.better = better;

  // ---------- the whole conversion ----------
  // track, lay: from findTracks; sink: where the scenery's bytes go ({ tex(bytes), geo(bytes) }), null to
  // leave the scenery out; say(share, words); other: the line to go by instead of the map's own (better). Gives { again: that line }
  // where the map's own turns out to leave its road: to be called once more with it, and with the sink emptied
  async function convert(track, lay, sink, say, other) {
    const line = (other && other.line) || readLine(await readAll(lay.ai));
    if (!line) throw new Trouble('badline', 'This track’s AI driving line cannot be read.');
    const guide = guideOf(line), pl = other && other.pit ? other.pit : lay.pit ? readLine(await readAll(lay.pit)) : null; let road = other ? null : makeRoad();
    const pit = pl && pl.n > 10 ? even(pl, 1, true) : null;
    const surf = readSurfaces(lay.surfaces ? text(await readAll(lay.surfaces)) : ''), gr = makeGround(guide, pit, 58), dummies = new Map(), body = makePhys(gr);
    const scene = sink ? makeScene(guide, sink) : null, total = Math.max(1, lay.size);
    let got = 0, told = 0, phys = 0;
    for (const f of lay.models) {
      await readKn5(await f.open(), {
        bytes: n => { got += n; const s = got / total; if (s - told > 0.01) { told = s; say(0.02 + 0.78 * Math.min(1, s), 'Reading the track'); } },
        want: scene ? scene.want : null, texture: scene ? scene.texture : null,
        materials: list => { if (scene) scene.materials(list); },
        dummy: (name, M) => { const k = name.toUpperCase(); if (/^AC_(START|PIT|TIME)_/.test(k) && !dummies.has(k)) dummies.set(k, { x: M[12], y: M[14], z: M[13] }); },
        mesh: m => {
          if (!m.nv || !m.ix.length) return;
          const W = worldOf(m);
          if (road) { const c = surf(m.name); if (c >= 0) road.add(m, W, c); }
          if (gr.hits(W.b[0], W.b[1], W.b[3], W.b[4])) { if (addToGround(gr, surf, m, W)) phys++; const c = surf(m.name); if (c >= 0) body.add(m, W, c); }
          if (scene) scene.mesh(m, W);
        },
      });
      await later();
    }
    if (road) { const o = await better(lay, guide, pit, road); if (o) return { again: o }; road = null; }
    if (!phys) throw new Trouble('noroad', 'No driving surface was found near the lap. The track is built in a way the game does not know.');
    say(0.82, 'Measuring the road');
    await later();
    let M = body.done(); const D = survey(guide, pit, gr, dummies, M);
    // (a map whose AI line leaves its road, an old Monaco's runs over the harbour: there is no road under the lap to drive
    // on there, so it is driven on the lap's tables alone, which carry on across)
    if (D.info.found < 0.98) { M = null; D.line = null; D.info.lost = 1; } // (lost: looked for a better way, and none was found)
    if (other) D.info.way = [other.how, other.was, other.now]; // (what was wrong with the map's own line, in metres off the road, before and after)
    let S = null;
    if (scene) { say(0.86, 'Saving the scenery'); S = await scene.write(gr, p => say(0.86 + 0.13 * p, 'Saving the scenery')); }
    if (S) D.info.scenery = SCENERY;
    if (S && S.unread) D.info.unread = S.unread;
    return { survey: D, scene: S, mesh: M || { p: new Float32Array(0), i: new Uint32Array(0), w: new Float32Array(0), s: new Uint8Array(0) } };
  }
  AC.convert = convert;
  AC.readAll = readAll;
})(typeof self !== 'undefined' ? self : globalThis);
