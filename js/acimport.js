// Tracks the player brings in from their own Assetto Corsa folder (js/accore.js reads them, in a worker).
// They are saved in this browser's own storage and nowhere else: nothing is sent anywhere, and another
// computer or browser does not have them. A small list of them (localStorage) puts them among the real
// circuits as the page opens; a track's survey and scenery are read when it is raced.
//   ac/<id>/survey.bin  a line of JSON and the two tables js/realtracks.js builds the circuit from
//   ac/<id>/mesh.bin    its driving meshes, what the cars stand on and run into (js/acmesh.js)
//   ac/<id>/scene.json, geo.bin, tex.bin  its own scenery (js/r3-ac.js)
(function (G) {
  'use strict';
  const F1 = G.F1, KEY = 'slip_ac', VER = 1;
  const list = (() => { try { const a = JSON.parse(localStorage.getItem(KEY)); return Array.isArray(a) ? a.filter(e => e && e.v === VER && e.def && e.def.id && e.lite) : []; } catch (e) { return []; } })();
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(list)); return true; } catch (e) { return false; } };
  const entry = id => list.find(e => e.def.id === id);

  // ---------- the worker ----------
  const MAIN = `
    const AC = self.F1AC; let tracks = null;
    const tell = (k, o, move) => self.postMessage(Object.assign({ k }, o), move || []);
    const root = async () => (await navigator.storage.getDirectory()).getDirectoryHandle('ac', { create: true });
    // a file being written, a few megabytes at a time
    async function writer(dir, name) {
      const h = await (await dir.getFileHandle(name, { create: true })).createSyncAccessHandle();
      h.truncate(0);
      let at = 0, buf = new Uint8Array(1 << 22), n = 0;
      const put = b => { let p = 0; while (p < b.length) { const w = h.write(b.subarray(p), { at }); if (!(w > 0)) throw new AC.Trouble('full', 'There is not enough storage left in this browser for the track.'); p += w; at += w; } };
      const flush = () => { if (n) put(buf.subarray(0, n)); n = 0; };
      return { write(b) { if (b.length > buf.length - n) flush(); if (b.length >= buf.length) put(b); else { buf.set(b, n); n += b.length; } }, close() { flush(); h.flush(); h.close(); return at; }, drop() { try { h.close(); } catch (e) { /* closed already */ } } };
    }
    self.onmessage = async e => {
      const m = e.data; let open = [];
      try {
        if (m.k === 'open') {
          const files = m.zip ? await AC.zipFiles(m.zip) : AC.folderFiles(m.folder);
          tracks = await AC.findTracks(files);
          tell('tracks', { tracks: tracks.map(t => ({ folder: t.folder, layouts: t.layouts.map(l => ({ id: l.id, name: l.name, ui: l.ui, size: l.size })) })) });
        } else if (m.k === 'convert') {
          const t = tracks[m.t], l = t.layouts[m.l];
          // (the id is the track's own files' names and sizes: brought in again it is the same circuit, with its lap times)
          let hsh = 2166136261; for (const c of JSON.stringify([t.folder, l.id, l.ai.size, l.models.map(f => [f.path.split('/').pop(), f.size])])) hsh = Math.imul(hsh ^ c.charCodeAt(0), 16777619);
          const slug = (t.folder + (l.id ? '-' + l.id : '')).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 32);
          const id = 'ac-' + (slug || 'track') + '-' + (hsh >>> 0).toString(36);
          const base = await root(); try { await base.removeEntry(id, { recursive: true }); } catch (x) { /* new */ }
          const dir = await base.getDirectoryHandle(id, { create: true });
          try {
            const file = async (name, o) => { const w = await writer(dir, name); open.push(w); return w; };
            const T = m.scenery ? await file('tex.bin') : null, Q = m.scenery ? await file('geo.bin') : null;
            const r = await AC.convert(t, l, m.scenery ? { tex: async b => T.write(b), geo: async b => Q.write(b) } : null, (p, s) => tell('say', { p, s }));
            let bytes = 0;
            if (T) { bytes += T.close() + Q.close(); const j = new TextEncoder().encode(JSON.stringify(r.scene)), w = await file('scene.json'); w.write(j); bytes += w.close(); }
            const D = r.survey, near = v => Math.round(v * 1000) / 1000, head = Object.assign({}, D, { clsA: undefined, hA: undefined, x: Array.from(D.x, near), y: Array.from(D.y, near), z: Array.from(D.z, near), barr: D.barr.map(b => Array.from(b, near)), pit: D.pit && Object.assign({}, D.pit, { near: Array.from(D.pit.near), spots: D.pit.spots.map(s => s.map(near)) }, Object.fromEntries(['off', 'wi', 'wo', 'x', 'y', 'z', 'b', 'wl', 'wr'].map(k => [k, Array.from(D.pit[k], near)]))) });
            const j = new TextEncoder().encode(JSON.stringify(head)), pad = -(8 + j.length) & 3, w = await file('survey.bin'), n = new Uint32Array([j.length + pad, D.clsA.length]);
            w.write(new Uint8Array(n.buffer)); w.write(j); w.write(new Uint8Array(pad).fill(32)); w.write(new Uint8Array(D.hA.buffer)); w.write(D.clsA); bytes += w.close();
            { const M = r.mesh, w = await file('mesh.bin'), u8 = a => new Uint8Array(a.buffer, a.byteOffset, a.byteLength); w.write(u8(new Uint32Array([M.p.length, M.i.length, M.w.length]))); for (const a of [M.p, M.i, M.w, M.s]) w.write(u8(a)); bytes += w.close(); }
            tell('done', { id, bytes, info: D.info, tris: r.scene ? r.scene.tris : 0, scenery: !!r.scene });
          } catch (x) { for (const w of open) w.drop(); try { await base.removeEntry(id, { recursive: true }); } catch (y) { /* nothing written */ } throw x; }
        }
      } catch (x) {
        const full = x && x.name === 'QuotaExceededError', mem = x instanceof RangeError;
        tell('trouble', { code: x.code && typeof x.code === 'string' ? x.code : full ? 'full' : mem ? 'memory' : 'unknown', msg: full ? 'There is not enough storage left in this browser for the track.' : mem ? 'This track is too large for the memory the browser has.' : x instanceof AC.Trouble ? x.message : 'The track could not be read (' + (x && x.message || x) + ').' });
      }
    };`;
  function job() {
    const url = URL.createObjectURL(new Blob(['(' + G.F1AC.main.toString() + ')(self);\n' + MAIN], { type: 'text/javascript' }));
    const w = new Worker(url); URL.revokeObjectURL(url);
    let want = null, say = null;
    w.onmessage = e => {
      const m = e.data;
      if (m.k === 'say') { if (say) say(m.p, m.s); return; }
      const q = want; want = null; if (!q) return;
      if (m.k === 'trouble') { const x = new Error(m.msg); x.code = m.code; q.rej(x); } else q.res(m);
    };
    w.onerror = e => { if (e.preventDefault) e.preventDefault(); const q = want; want = null; if (q) q.rej(new Error('The track could not be read (' + (e.message || 'the reader stopped') + ').')); };
    return {
      ask: (msg, fn) => new Promise((res, rej) => { want = { res, rej }; say = fn || null; w.postMessage(msg); }),
      stop: () => { w.terminate(); if (want) { const q = want; want = null; const x = new Error('Stopped.'); x.code = 'stopped'; q.rej(x); } },
    };
  }

  // can this browser do it at all? null, or why not in words
  function blocked() {
    if (typeof Worker === 'undefined' || typeof DecompressionStream === 'undefined' || !G.F1AC) return 'This browser is too old to import tracks.';
    if (!G.isSecureContext || !navigator.storage || !navigator.storage.getDirectory) return 'Importing only works in the online version of the game: this copy has nowhere to save the track.';
    if (typeof FileSystemFileHandle === 'undefined') return 'This browser cannot save imported tracks.';
    if (matchMedia('(pointer: coarse)').matches && !matchMedia('(any-pointer: fine)').matches) return 'Importing tracks needs a computer.';
    return null;
  }

  // ---------- a circuit's card ----------
  const FLAG = { 'united kingdom': 'GB', england: 'GB', 'great britain': 'GB', uk: 'GB', scotland: 'GB', italy: 'IT', monaco: 'MC', japan: 'JP', 'united arab emirates': 'AE', uae: 'AE', canada: 'CA', spain: 'ES', bahrain: 'BH', 'saudi arabia': 'SA', hungary: 'HU', belgium: 'BE', netherlands: 'NL', azerbaijan: 'AZ', brazil: 'BR', germany: 'DE', 'united states': 'US', 'united states of america': 'US', usa: 'US' };
  // the sky and light it borrows from one of the game's own venues: by its country, else by how far north it lies
  const SKY = { bahrain: 'rimal', 'saudi arabia': 'rimal', qatar: 'rimal', 'united arab emirates': 'rimal', uae: 'rimal', spain: 'sierra', portugal: 'sierra', mexico: 'sierra', italy: 'varenna', monaco: 'lucerne', azerbaijan: 'lucerne', singapore: 'lucerne', belgium: 'nordwald', germany: 'nordwald', austria: 'nordwald', japan: 'hakone', brazil: 'bahia', hungary: 'bahia', usa: 'lonestar', 'united states': 'lonestar', 'united states of america': 'lonestar', canada: 'ileverte' };
  function defOf(id, lay, r) {
    const ui = lay.ui || {}, c = (ui.country || '').trim(), k = c.toLowerCase(), tags = ui.tags || [], lat = ui.lat;
    const street = r.info.walls > 0.45 || tags.some(t => /street|city|urban/.test(t));
    const words = s => String(s).replace(/[_]+/g, ' ').replace(/[<>&"]/g, '').replace(/\s+/g, ' ').trim();
    const name = words(lay.name).slice(0, 40) || 'Imported track';
    const look = SKY[k] || (lat != null && isFinite(lat) ? (Math.abs(lat) < 24 ? 'bahia' : Math.abs(lat) < 38 ? 'sierra' : 'kestrel') : 'kestrel');
    const def = { id, name, country: words(c).slice(0, 28) || 'Imported', flag: FLAG[k] || (c ? words(c).slice(0, 2).toUpperCase() : 'AC'), style: street ? 'street' : look === 'rimal' ? 'modern' : 'park', look, laps: 50, real: true, imported: true, seed: 7, startAt: 0.5,
      pit: { side: 1, entry: -300, exit: 200, offset: 20, lane: 11 }, blurb: 'Imported from your own Assetto Corsa files. It is saved on this computer only.' };
    // (a road and its run-off drawn as one surface read as a road twice as wide: no Grand Prix road is wider than 15 m for most of a lap)
    if (r.info.width[1] > 17) def.roadW = 14;
    return def;
  }
  // what the menus draw of it: its outline every 8 m and its numbers (as js/real/index.js for the others)
  function liteOf(tr) {
    const n = Math.floor(tr.N / 4), r1 = v => Math.round(v * 10) / 10, x = [], y = [];
    for (let k = 0; k < n; k++) { x.push(r1(tr.x[k * 4])); y.push(r1(tr.y[k * 4])); }
    return { L: r1(tr.L), x, y, sectors: tr.sectors.map(r1), drs: tr.drs.map(z => ({ act: r1(z.act), end: r1(z.end), det: r1(z.det) })), apexes: tr.apexes.map(a => ({ i: Math.round(a.i / 4) % n, k: +a.k.toFixed(5) })) };
  }
  function showLite(id, t) {
    const N = t.x.length, tx = [], ty = [], nx = [], ny = [];
    for (let i = 0; i < N; i++) { const a = (i - 1 + N) % N, b = (i + 1) % N, dx = t.x[b] - t.x[a], dy = t.y[b] - t.y[a], l = Math.hypot(dx, dy) || 1; tx.push(dx / l); ty.push(dy / l); nx.push(-dy / l); ny.push(dx / l); }
    (F1.Premade = F1.Premade || {})[id] = Object.assign({}, t, { N, ds: t.L / N, tx, ty, nx, ny });
  }
  function enlist(e) {
    const R = F1.Tracks.REAL, k = R.findIndex(d => d.id === e.def.id);
    if (k >= 0) R[k] = e.def; else R.push(e.def);
    showLite(e.def.id, e.lite);
  }

  // ---------- reading back ----------
  async function dirOf(id) { return (await (await navigator.storage.getDirectory()).getDirectoryHandle('ac')).getDirectoryHandle(id); }
  const fileOf = async (id, name) => (await (await dirOf(id)).getFileHandle(name)).getFile();
  // what an import cut short has left behind (stopped, or the page closed): any folder no list knows
  async function tidy() {
    try {
      const dir = await (await navigator.storage.getDirectory()).getDirectoryHandle('ac'), known = new Set(list.map(e => e.def.id));
      try { for (const e of JSON.parse(localStorage.getItem(KEY)) || []) known.add(e.def.id); } catch (e) { /* no list */ } // (another tab's too)
      const old = []; for await (const name of dir.keys()) if (!known.has(name)) old.push(name);
      for (const n of old) await dir.removeEntry(n, { recursive: true }).catch(() => {}); // (one being written in another tab is locked, and stays)
    } catch (e) { /* nothing there yet */ }
  }
  async function survey(id) {
    const b = await (await fileOf(id, 'survey.bin')).arrayBuffer(), [n, cells] = new Uint32Array(b, 0, 2);
    const D = JSON.parse(new TextDecoder().decode(new Uint8Array(b, 8, n)));
    D.hA = new Int16Array(b.slice(8 + n, 8 + n + cells * 2)); D.clsA = new Uint8Array(b.slice(8 + n + cells * 2, 8 + n + cells * 3));
    // (a track brought in before 2026-12-23 has no meshes: it is driven on its tables, as it was, until it is imported again)
    try {
      const m = await (await fileOf(id, 'mesh.bin')).arrayBuffer(), [np, ni, nw] = new Uint32Array(m, 0, 3); let o = 12;
      const take = (T, n) => { const a = new T(m, o, n); o += a.byteLength; return a; };
      D.mesh = { p: take(Float32Array, np), i: take(Uint32Array, ni), w: take(Float32Array, nw), s: take(Uint8Array, ni / 3) };
    } catch (e) { /* none */ }
    return D;
  }
  async function readScenery(id) {
    const [s, geo, tex] = await Promise.all(['scene.json', 'geo.bin', 'tex.bin'].map(n => fileOf(id, n)));
    const r = await Promise.all([s.text(), geo.arrayBuffer(), tex.arrayBuffer()]);
    return { scene: JSON.parse(r[0]), geo: r[1], tex: r[2] };
  }
  // a circuit's survey in for the builder (js/realtracks.js load); a track the browser has since cleared
  // leaves the list, with a word to the player
  async function load(id) {
    const RD = F1.RealData; if (RD[id]) return;
    try { RD[id] = await survey(id); } catch (e) {
      await remove(id, true);
      const x = new Error('The browser has cleared this imported track. Import it again to race on it.'); x.code = 'gone'; throw x;
    }
  }
  // what the drivers learned of a circuit (js/learnjob.js): gone with it, and when it is brought in anew, its road measured again
  function unlearn(id) {
    if (F1.Lines) delete F1.Lines[id];
    if (F1.Limits) delete F1.Limits[id];
    for (let i = localStorage.length - 1; i >= 0; i--) { const q = localStorage.key(i); if (q && /^slipstream\.(learn|line)/.test(q) && (q + '.').includes('.' + id + '.')) localStorage.removeItem(q); }
  }
  async function remove(id, gone) {
    const k = list.findIndex(e => e.def.id === id); if (k >= 0) list.splice(k, 1);
    save();
    const R = F1.Tracks.REAL, r = R.findIndex(d => d.id === id); if (r >= 0) R.splice(r, 1);
    if (F1.Premade) delete F1.Premade[id];
    delete F1.RealData[id];
    F1.Race.forgetTrack(id);
    if (F1.Game && F1.Game.flow && F1.Game.flow.track === id) F1.Game.flow.track = F1.Tracks.DEFS[0].id;
    if (F1.R3 && F1.R3.uncache) F1.R3.uncache(id);
    if (F1.R3AC) F1.R3AC.drop(id);
    unlearn(id);
    if (!gone) try { await (await (await navigator.storage.getDirectory()).getDirectoryHandle('ac')).removeEntry(id, { recursive: true }); } catch (e) { /* not there */ }
  }

  // ---------- bringing one in ----------
  // src: a zip File, or [{ path, file }] of a folder. Returns { tracks, take(t, l, opts, say), stop() }.
  async function open(src) {
    const no = blocked(); if (no) throw new Error(no);
    await tidy();
    const J = job();
    let r; try { r = await J.ask(Array.isArray(src) ? { k: 'open', folder: src } : { k: 'open', zip: src }); } catch (e) { J.stop(); throw e; }
    return {
      tracks: r.tracks, stop: J.stop,
      async take(t, l, opts, say) {
        const lay = r.tracks[t].layouts[l], sc = !opts || opts.scenery !== false;
        try {
          // (kept, not cleared when the disk runs low, where the browser grants it)
          if (navigator.storage.persist) navigator.storage.persist().catch(() => {});
          const est = navigator.storage.estimate ? await navigator.storage.estimate() : null, need = sc ? Math.min(450e6, lay.size * 0.6) + 10e6 : 10e6;
          if (est && est.quota && est.quota - est.usage < need) { const x = new Error('There is not enough storage left in this browser: this track needs about ' + Math.round(need / 1e6) + ' MB.'); x.code = 'full'; throw x; }
          const d = await J.ask({ k: 'convert', t, l, scenery: sc }, say), old = entry(d.id);
          const def = defOf(d.id, lay, d);
          if (say) say(0.99, 'Checking the circuit');
          // (built once here: a survey the builder cannot use must not reach the list)
          F1.RealData[d.id] = await survey(d.id); F1.Race.forgetTrack(d.id);
          let tr; try { tr = F1.Tracks.build(def); } catch (e) { console.warn('imported circuit', e); await remove(d.id); throw new Error('The track was read, but the game could not build a circuit from it.'); }
          delete F1.RealData[d.id]; F1.Race.forgetTrack(d.id); // (read afresh for the race: building it has levelled this copy)
          const e = { v: VER, def, lite: liteOf(tr), at: Date.now(), bytes: d.bytes, tris: Math.round(d.tris), hasScenery: d.scenery, own: old ? !!old.own : false, info: d.info };
          const k = list.findIndex(q => q.def.id === d.id); if (k >= 0) list.splice(k, 1);
          unlearn(d.id); list.push(e); enlist(e);
          if (F1.R3 && F1.R3.uncache) F1.R3.uncache(d.id);
          if (F1.R3AC) F1.R3AC.drop(d.id);
          if (!save()) { await remove(d.id); throw new Error('The browser would not save the track’s entry. Its storage may be full.'); }
          return e;
        } finally { J.stop(); }
      },
    };
  }

  // drawn with its own scenery? Not on the lightest presets, which are made for weak computers: there it
  // gets the game's own trees, stands and barriers, as the other circuits have
  let s3tc = null;
  function scenery(id) {
    const e = entry(id); if (!e || !e.hasScenery || e.own) return false;
    const g = F1.Game && F1.Game.settings && F1.Game.settings.gfx;
    if (g && g.lite) return false;
    if (s3tc == null) { try { const c = document.createElement('canvas').getContext('webgl2'); s3tc = !!(c && c.getExtension('WEBGL_compressed_texture_s3tc') && c.getExtension('WEBGL_compressed_texture_s3tc_srgb')); const x = c && c.getExtension('WEBGL_lose_context'); if (x) x.loseContext(); } catch (x) { s3tc = false; } }
    return s3tc;
  }
  function setOwn(id, own) { const e = entry(id); if (!e || e.own === !!own) return; e.own = !!own; save(); if (F1.R3 && F1.R3.uncache) F1.R3.uncache(id); if (own && F1.R3AC) F1.R3AC.drop(id); }
  function rename(id, name) { const e = entry(id), n = String(name).replace(/[<>&"]/g, '').replace(/\s+/g, ' ').trim().slice(0, 40); if (!e || !n) return; e.def.name = n; save(); if (F1.Race.renameTrack) F1.Race.renameTrack(id, n); }

  for (const e of list) enlist(e);
  F1.ACImport = { list: () => list.slice(), entry, open, load, remove, readScenery, scenery, setOwn, rename, blocked };
})(typeof window !== 'undefined' ? window : globalThis);
