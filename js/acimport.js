// Tracks the player brings in from their own Assetto Corsa folder (js/accore.js reads them, in a worker).
// They are saved in this browser's own storage and nowhere else: nothing is sent anywhere, and another
// computer or browser does not have them. A small list of them (localStorage) puts them among the real
// circuits as the page opens; a track's survey and scenery are read when it is raced.
//   ac/<id>/survey.bin  a line of JSON and the two tables js/realtracks.js builds the circuit from
//   ac/<id>/mesh.bin    its driving meshes, what the cars stand on and run into (js/acmesh.js)
//   ac/<id>/scene.json, geo.bin, tex.bin  its own scenery (js/r3-ac.js)
//   ac/<id>/edge.bin    where its white lines are, for track limits (js/acedge.js)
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
    // the survey into its file: a line of JSON and the two tables
    async function surveyTo(w, D) {
      const near = v => Math.round(v * 1000) / 1000, head = Object.assign({}, D, { mesh: undefined, clsA: undefined, hA: undefined, x: Array.from(D.x, near), y: Array.from(D.y, near), z: Array.from(D.z, near), barr: D.barr.map(b => Array.from(b, near)), pit: D.pit && Object.assign({}, D.pit, { near: Array.from(D.pit.near), spots: D.pit.spots.map(s => s.map(near)) }, Object.fromEntries(['off', 'wi', 'wo', 'x', 'y', 'z', 'b', 'wl', 'wr'].map(k => [k, Array.from(D.pit[k], near)]))) });
      const j = new TextEncoder().encode(JSON.stringify(head)), pad = -(8 + j.length) & 3, n = new Uint32Array([j.length + pad, D.clsA.length]);
      w.write(new Uint8Array(n.buffer)); w.write(j); w.write(new Uint8Array(pad).fill(32)); w.write(new Uint8Array(D.hA.buffer)); w.write(D.clsA); return w.close();
    }
    // the track's edge lines, found in the scenery already saved in dir, and saved beside it
    async function lines(dir, D) {
      const file = async name => (await dir.getFileHandle(name)).getFile(), part = f => async (o, n) => new Uint8Array(await f.slice(o, o + n).arrayBuffer());
      let S = null; try { S = JSON.parse(await (await file('scene.json')).text()); } catch (x) { /* kept without its scenery: by the survey alone */ }
      let r = null; if (S) try { r = await AC.findEdges(S, part(await file('geo.bin')), part(await file('tex.bin')), D); } catch (x) { console.warn('edge lines', x); }
      if (!r) r = await AC.findEdges(null, null, null, D);
      return { bytes: 0, edge: r.e, r };
    }
    async function keep(dir, D, r) {
      let w = null, bytes = 0; const u8 = a => new Uint8Array(a.buffer, a.byteOffset, a.byteLength);
      try { w = await writer(dir, 'edge.bin'); w.write(u8(new Uint32Array([AC.EDGE, D.N, (D.info && D.info.rev) || 1]))); for (const a of [...r.e, ...r.how]) w.write(u8(a)); bytes = w.close(); } catch (x) { if (w) w.drop(); console.warn('edge lines not saved', x); } // (no room, or another tab has it: found again next time)
      return bytes;
    }
    // The lap laid down the middle of its own white lines, and those found: what was imported before this was done (astray: its
    // middle off the road beside a wide run-off) and what the survey took for road by its surface alone (middleOf) surveyed again.
    // D carries its driving meshes. Gives the survey to keep, its lines, and whether it is another than D
    async function settle(dir, D) {
      let moved = false, bytes = 0; const again = m => { const E = AC.resurvey(D, m); if (E.info.found < 0.98 || !E.line) return false; D = Object.assign({}, D, E); return moved = true; };
      if (AC.astray(D)) try { again(null); } catch (x) { console.warn('survey', x); }
      let L = await lines(dir, D);
      const m = D.line && D.mesh && D.mesh.i.length ? AC.middleOf(D, L.r) : null;
      if (m) try { if (again(m)) L = await lines(dir, D); } catch (x) { console.warn('survey', x); }
      // (and checked all round, js/accheck.js: what is wrong with it put right, and written down with it)
      const c = AC.check(D, L.r); if (c.fatal) { const x = new Error(c.fatal); x.code = 'badlap'; throw x; }
      D.info = Object.assign({}, D.info, { check: c }); L.bytes = await keep(dir, D, L.r) || L.bytes;
      return { D, L, moved: moved || !!(D.open || D.fill || D.flat || c.grid) };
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
          // (into a folder of its own: the same track's earlier copy stays until this one is ready, and is still there when this one is stopped)
          const base = await root(), dn = id + '.' + m.tag, dir = await base.getDirectoryHandle(dn, { create: true });
          try {
            const file = async (name, o) => { const w = await writer(dir, name); open.push(w); return w; };
            // (again: the map's own line leaves its road, and another way round was found: read once more by that one)
            let T, Q, r, other; for (;;) {
              T = m.scenery ? await file('tex.bin') : null; Q = m.scenery ? await file('geo.bin') : null;
              r = await AC.convert(t, l, m.scenery ? { tex: async b => T.write(b), geo: async b => Q.write(b) } : null, (p, s) => tell('say', { p, s }), other);
              if (!r.again || other) break;
              other = r.again; if (T) { T.drop(); Q.drop(); } tell('say', { p: 0.02, s: 'Finding the way along the road' });
            }
            let bytes = 0;
            if (T) { bytes += T.close() + Q.close(); const j = new TextEncoder().encode(JSON.stringify(r.scene)), w = await file('scene.json'); w.write(j); bytes += w.close(); }
            { const M = r.mesh, w = await file('mesh.bin'), u8 = a => new Uint8Array(a.buffer, a.byteOffset, a.byteLength); w.write(u8(new Uint32Array([M.p.length, M.i.length, M.w.length]))); for (const a of [M.p, M.i, M.w, M.s]) w.write(u8(a)); bytes += w.close(); }
            // (a track whose lines cannot be read still races, to its road's usual width)
            tell('say', { p: 0.99, s: 'Finding the white lines' });
            let D = r.survey; try { const q = await settle(dir, Object.assign({}, D, { mesh: r.mesh })); D = q.D; bytes += q.L.bytes; } catch (x) { if (x.code === 'badlap') throw x; console.warn('edge lines', x); }
            bytes += await surveyTo(await file('survey.bin'), D);
            tell('done', { id, dir: dn, bytes, info: D.info, tris: r.scene ? r.scene.tris : 0, scenery: !!r.scene });
          } catch (x) { for (const w of open) w.drop(); try { await base.removeEntry(dn, { recursive: true }); } catch (y) { /* nothing written */ } throw x; }
        } else if (m.k === 'mend') {
          // (a track of an earlier version: its lap's middle put right, js/accore.js resurvey, in a file beside the first, and its lines found)
          const dir = await (await root()).getDirectoryHandle(m.id), q = await settle(dir, m.D);
          if (q.moved) { const w = await writer(dir, 'survey2.bin'); try { await surveyTo(w, q.D); } catch (x) { w.drop(); console.warn('survey', x); } }
          tell('mended', { D: q.moved ? Object.assign(q.D, { mesh: undefined }) : null, info: q.D.info, edge: q.L.edge, slack: AC.slack(q.L.r.how) });
        }
      } catch (x) {
        const full = x && x.name === 'QuotaExceededError', mem = x instanceof RangeError;
        tell('trouble', { code: x.code && typeof x.code === 'string' ? x.code : full ? 'full' : mem ? 'memory' : 'unknown', msg: full ? 'There is not enough storage left in this browser for the track.' : mem ? 'This track is too large for the memory the browser has.' : x instanceof AC.Trouble ? x.message : 'The track could not be read (' + (x && x.message || x) + ').' });
      }
    };`;
  function job() {
    const url = URL.createObjectURL(new Blob(['(' + G.F1AC.picsSrc.toString() + ')(self);\n(' + G.F1AC.main.toString() + ')(self);\n(' + G.F1AC.edgeSrc.toString() + ')(self);\n(' + G.F1.ACMesh.src.toString() + ')(self);\n(' + G.F1AC.checkSrc.toString() + ')(self);\n' + MAIN], { type: 'text/javascript' }));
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
  // (each import has a folder of its own, its entry's dir; before 2026-12-23 it was the circuit's id. fresh: the ones being checked, not listed yet)
  const fresh = {}, home = e => e.dir || e.def.id, dirName = id => fresh[id] || (entry(id) ? home(entry(id)) : id); let busy = null;
  async function dirOf(id) { return (await (await navigator.storage.getDirectory()).getDirectoryHandle('ac')).getDirectoryHandle(dirName(id)); }
  const wipe = async name => { try { await (await (await navigator.storage.getDirectory()).getDirectoryHandle('ac')).removeEntry(name, { recursive: true }); } catch (e) { /* not there */ } };
  const fileOf = async (id, name) => (await (await dirOf(id)).getFileHandle(name)).getFile();
  // what an import cut short has left behind (stopped, or the page closed): any folder no list knows
  async function tidy() {
    try {
      const dir = await (await navigator.storage.getDirectory()).getDirectoryHandle('ac'), known = new Set(list.map(home));
      try { for (const e of JSON.parse(localStorage.getItem(KEY)) || []) known.add(home(e)); } catch (e) { /* no list */ } // (another tab's too)
      const old = []; for await (const name of dir.keys()) if (!known.has(name) && !(busy && name.endsWith('.' + busy))) old.push(name);
      for (const n of old) await dir.removeEntry(n, { recursive: true }).catch(() => {}); // (one being written in another tab is locked, and stays)
    } catch (e) { /* nothing there yet */ }
  }
  // raw: its meshes as they were read, before what the check found wrong with them is put right (js/accheck.js)
  async function survey(id, raw) {
    const whole = async f => { const b = await (await fileOf(id, f)).arrayBuffer(), [n, cells] = new Uint32Array(b, 0, 2); if (b.byteLength !== 8 + n + cells * 3) throw new Error('cut short'); return [b, n, cells]; };
    const [b, n, cells] = await whole('survey2.bin').catch(() => whole('survey.bin')); // (survey2: surveyed again, see mend)
    const D = JSON.parse(new TextDecoder().decode(new Uint8Array(b, 8, n)));
    D.hA = new Int16Array(b.slice(8 + n, 8 + n + cells * 2)); D.clsA = new Uint8Array(b.slice(8 + n + cells * 2, 8 + n + cells * 3));
    // (a track brought in before 2026-12-23 has no meshes: it is driven on its tables, as it was, until it is imported again)
    try {
      const m = await (await fileOf(id, 'mesh.bin')).arrayBuffer(), [np, ni, nw] = new Uint32Array(m, 0, 3); let o = 12;
      const take = (T, n) => { const a = new T(m, o, n); o += a.byteLength; return a; };
      D.mesh = { p: take(Float32Array, np), i: take(Uint32Array, ni), w: take(Float32Array, nw), s: take(Uint8Array, ni / 3) };
    } catch (e) { /* none */ }
    return raw ? D : G.F1AC.mended(D);
  }
  // its white lines, if they were found from this same centreline: they are measured from it, so a survey of another revision
  // (info.rev) has them found again
  async function savedLines(id, D) {
    try {
      const b = await (await fileOf(id, 'edge.bin')).arrayBuffer(), [v, n, rev] = new Uint32Array(b, 0, 3);
      if (v === G.F1AC.EDGE && n === D.N && rev === ((D.info && D.info.rev) || 1)) { D.edge = [new Float32Array(b.slice(12, 12 + 4 * n)), new Float32Array(b.slice(12 + 4 * n, 12 + 8 * n))]; D.slack = G.F1AC.slack([new Uint8Array(b, 12 + 8 * n, n), new Uint8Array(b, 12 + 9 * n, n)]); }
    } catch (e) { /* not found yet: mend */ }
  }
  // A track brought in by an earlier version of the game, put right when it is first loaded: its lap's middle where that had left the
  // road, and its white lines. Some seconds, once, and waited for, as the race is judged by them; past half a minute the race
  // goes on without, and the next one has them. Gives the survey to use.
  async function mend(id, D) {
    if (blocked()) return D;
    const J = job(), o = Object.assign({}, D);
    const got = J.ask({ k: 'mend', id: dirName(id), D: o }).then(m => {
      if (F1.RealData[id]) { F1.RealTracks.lines(id, m.edge, m.slack); return D; } // (too late for this race)
      if (m.D) { D = Object.assign(m.D, { mesh: D.mesh }); unlearn(id); }
      D.info = m.info; D.edge = m.edge; D.slack = m.slack; return G.F1AC.mended(D);
    }).catch(e => { console.warn('edge lines', e); return D; }).finally(J.stop);
    return Promise.race([got, new Promise(r => setTimeout(r, 30000, D))]);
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
    let D; try { D = await survey(id); } catch (e) {
      await remove(id, true);
      const x = new Error('The browser has cleared this imported track. Import it again to race on it.'); x.code = 'gone'; throw x;
    }
    await savedLines(id, D);
    if (!D.edge) { const R = await survey(id, true).catch(() => D); D = await mend(id, R); }
    if (D.flat) delete D.mesh;
    const e = entry(id); if (e && !e.trial) { e.trial = await prove(id, D, e.def) || { ok: null }; save(); } // (null: no car could be sent)
    if (e && e.trial) as(D, e.trial);
    RD[id] = D;
  }
  // The last of the checks: an AI car drives one lap of it (js/learnjob.js trial). Where it cannot get round, it is tried without
  // what may be at fault: on the lap's tables instead of the mod's meshes (flat), to the road's usual width instead of the white
  // lines found (plain), and both; the first way that serves is kept, else the one with the fewest places of trouble. Gives the
  // lap, { ok, at, flat, plain }; null where no car could be sent. (The data goes in and out of the builder's reach for it:
  // building levels the copy it is given.)
  function as(D, t) { if (t.flat) delete D.mesh; if (t.plain) { delete D.edge; delete D.slack; } return D; }
  async function prove(id, D, def, say) {
    const LJ = F1.LearnJob; if (!LJ || !LJ.trial || !def) return null;
    const had = F1.Tracks.REAL.some(d => d.id === id); if (!had) F1.Tracks.REAL.push(def);
    const run = async way => {
      const C = as(Object.assign({}, D, { hA: D.hA && D.hA.slice(), clsA: D.clsA && D.clsA.slice() }), way); if (C.mesh) C.mesh = Object.assign({}, D.mesh);
      F1.RealData[id] = C; F1.Race.forgetTrack(id);
      try { return await LJ.trial(id); } catch (e) { console.warn('test lap', e); return null; } finally { delete F1.RealData[id]; F1.Race.forgetTrack(id); }
    };
    try {
      if (say) say(0.995, 'An AI driver tries it out');
      let best = null; const bad = r => r.at.length + 3 * r.rec + (r.t < 400 ? 0 : 100);
      for (const way of [{}, { flat: true }, { plain: true }, { flat: true, plain: true }]) {
        if ((way.flat && !D.mesh) || (way.plain && !D.edge)) continue;
        const r = await run(way); if (!r) continue;
        Object.assign(r, way); if (!best || bad(r) < bad(best)) best = r;
        if (r.ok) return r;
      }
      return best;
    } finally { if (!had) { const R = F1.Tracks.REAL, k = R.findIndex(d => d.id === id); if (k >= 0) R.splice(k, 1); } }
  }
  // what the drivers learned of a circuit (js/learnjob.js): gone with it, and when it is brought in anew, its road measured again
  function unlearn(id) {
    if (F1.Lines) delete F1.Lines[id];
    if (F1.Limits) delete F1.Limits[id];
    for (let i = localStorage.length - 1; i >= 0; i--) { const q = localStorage.key(i); if (q && /^slipstream\.(learn|line)/.test(q) && (q + '.').includes('.' + id + '.')) localStorage.removeItem(q); }
  }
  async function remove(id, gone) {
    const name = dirName(id), k = list.findIndex(e => e.def.id === id); if (k >= 0) list.splice(k, 1);
    save();
    const R = F1.Tracks.REAL, r = R.findIndex(d => d.id === id); if (r >= 0) R.splice(r, 1);
    if (F1.Premade) delete F1.Premade[id];
    delete F1.RealData[id];
    F1.Race.forgetTrack(id);
    if (F1.Game && F1.Game.flow && F1.Game.flow.track === id) F1.Game.flow.track = F1.Tracks.CIRCUITS[0].id;
    if (F1.R3 && F1.R3.uncache) F1.R3.uncache(id);
    if (F1.R3AC) F1.R3AC.drop(id);
    unlearn(id);
    if (!gone) await wipe(name);
  }

  // ---------- bringing one in ----------
  // src: a zip File, or [{ path, file }] of a folder. Returns { tracks, take(t, l, opts, say), stop() }.
  async function open(src) {
    const no = blocked(); if (no) throw new Error(no);
    await tidy();
    const J = job();
    let r; try { r = await J.ask(Array.isArray(src) ? { k: 'open', folder: src } : { k: 'open', zip: src }); } catch (e) { J.stop(); throw e; }
    let left = false; // (cancelled)
    return {
      tracks: r.tracks, stop() { left = true; J.stop(); setTimeout(tidy, 5000); }, // (its files stay locked for a moment)
      async take(t, l, opts, say) {
        const lay = r.tracks[t].layouts[l], sc = !opts || opts.scenery !== false, tag = Date.now().toString(36); let d = null, ok = false;
        busy = tag;
        try {
          // (kept, not cleared when the disk runs low, where the browser grants it)
          if (navigator.storage.persist) navigator.storage.persist().catch(() => {});
          const est = navigator.storage.estimate ? await navigator.storage.estimate() : null, need = sc ? Math.min(700e6, lay.size * 0.7) + 10e6 : 10e6;
          if (est && est.quota && est.quota - est.usage < need) { const x = new Error('There is not enough storage left in this browser: this track needs about ' + Math.round(need / 1e6) + ' MB.'); x.code = 'full'; throw x; }
          d = await J.ask({ k: 'convert', t, l, tag, scenery: sc }, say); const old = entry(d.id); fresh[d.id] = d.dir;
          const def = defOf(d.id, lay, d);
          if (say) say(0.99, 'Checking the circuit');
          // (built once here: a survey the builder cannot use must not reach the list)
          F1.RealData[d.id] = await survey(d.id); F1.Race.forgetTrack(d.id);
          let tr; try { tr = F1.Tracks.build(def); } catch (e) { console.warn('imported circuit', e); throw new Error('The track was read, but the game could not build a circuit from it.'); }
          delete F1.RealData[d.id]; F1.Race.forgetTrack(d.id); // (read afresh for the race: building it has levelled this copy)
          const S = await survey(d.id); await savedLines(d.id, S); const trial = await prove(d.id, S, def, say);
          if (left) { const x = new Error('Stopped.'); x.code = 'stopped'; throw x; }
          const e = { v: VER, dir: d.dir, def, lite: liteOf(tr), at: Date.now(), bytes: d.bytes, tris: Math.round(d.tris), hasScenery: d.scenery, look: old && old.look, info: d.info, trial };
          const k = list.findIndex(q => q.def.id === d.id); if (k >= 0) list.splice(k, 1);
          list.push(e);
          if (!save()) { list.pop(); if (old) list.splice(k, 0, old); throw new Error('The browser would not save the track’s entry. Its storage may be full.'); }
          ok = true; delete fresh[d.id]; unlearn(d.id); enlist(e);
          if (F1.R3 && F1.R3.uncache) F1.R3.uncache(d.id);
          if (F1.R3AC) F1.R3AC.drop(d.id);
          if (old && home(old) !== d.dir) await wipe(home(old));
          return e;
        } finally {
          J.stop(); if (busy === tag) busy = null;
          // (not kept: its data out of the builder's reach, and its files gone; an earlier copy is untouched)
          if (d && !ok) { delete fresh[d.id]; delete F1.RealData[d.id]; F1.Race.forgetTrack(d.id); await wipe(d.dir); }
        }
      },
    };
  }

  // Can this computer draw the track with its own scenery at all?
  let s3tc = null;
  function canOriginal(id) {
    const e = entry(id);
    if (!e || !e.hasScenery) return false;
    if (s3tc == null) { try { const c = document.createElement('canvas').getContext('webgl2'); s3tc = !!(c && c.getExtension('WEBGL_compressed_texture_s3tc') && c.getExtension('WEBGL_compressed_texture_s3tc_srgb')); const x = c && c.getExtension('WEBGL_lose_context'); if (x) x.loseContext(); } catch (x) { s3tc = false; } }
    return s3tc;
  }
  // The scenery a track is raced in: 'original', its own, or 'slipstream', the game's trees, stands and barriers. The player's
  // choice (e.look) counts on every preset. Without one the graphics settings say (imported, js/gfx-detail.js): the game's on
  // the light presets, which are made for weak computers.
  function look(id) {
    if (!canOriginal(id)) return 'slipstream';
    const chosen = entry(id).look, g = F1.Game && F1.Game.settings && F1.Game.settings.gfx;
    return chosen || (g && g.imported === 'light' ? 'slipstream' : 'original');
  }
  // (the built circuit is not touched here: js/render3d.js trackStale has it built again for the next race)
  function setLook(id, name) {
    const e = entry(id);
    if (!e || e.look === name) return;
    e.look = name;
    save();
  }
  // what the checks found, for the player to read
  function checked(e) {
    const c = e.info && e.info.check, t = e.trial, fixed = [], n = (k, one, many) => { if (k) fixed.push(k === 1 ? 'one ' + one : k + ' ' + many); }, out = [];
    if (c) { n(c.gates, 'wall across the road', 'walls across the road'); n(c.holes, 'hole in it', 'holes in it'); n(c.ledges, 'step in it', 'steps in it'); n(c.grid, 'blocked grid place', 'blocked grid places'); }
    const w = e.info && e.info.way;
    if (w && w[0] !== 'pit') out.push(`Its own driving line left the road for ${w[1]} m, so the game ${w[0] === 'road' ? 'worked out the way along the road there' : 'follows another line from the same files'}.`);
    else if (e.info && e.info.found < 0.98) out.push(e.info.lost ? 'Its driving line leaves the road in places, and no better one was found. Expect walls you cannot see there.' : 'Its driving line leaves the road, so you can meet walls you cannot see. Import it again and the game puts this right.');
    if (fixed.length && !(c.flat || (t && t.flat))) out.push('Put right on it: ' + fixed.join(', ') + '.');
    if (e.info && (e.info.scenery || 1) < G.F1AC.SCENERY && canOriginal(e.def.id)) {
      out.push('Its scenery was brought in by an older version of the game. Import it again for the corrected one.');
    }
    const unread = (e.info && e.info.unread) || 0;
    if (unread) {
      const which = unread === 1 ? 'One of its pictures is' : unread + ' of its pictures are';
      out.push(which + ' in a form the game cannot read. What they cover is drawn in one plain colour.');
    }
    if (t && t.ok) out.push(`An AI driver has tried it out and got round without trouble, in ${Math.floor(t.t / 60)}:${(t.t % 60).toFixed(1).padStart(4, '0')}.`);
    else if (t && t.ok === false) out.push(t.t < 400 && t.at.length ? `An AI driver had trouble on it, at ${t.at.slice(0, 4).map(m => (m / 1000).toFixed(1)).join(', ')} km into the lap. It can be raced, but expect mistakes there.` : 'An AI driver could not get round it. You can drive it, but a race against others will not go well.');
    return out;
  }
  function rename(id, name) { const e = entry(id), n = String(name).replace(/[<>&"]/g, '').replace(/\s+/g, ' ').trim().slice(0, 40); if (!e || !n) return; e.def.name = n; save(); if (F1.Race.renameTrack) F1.Race.renameTrack(id, n); }

  // (until 2026-12-26 only the game's scenery was kept as a choice, as own)
  for (const e of list) {
    if (e.own) e.look = 'slipstream';
    delete e.own;
    enlist(e);
  }
  // A fingerprint of the track as it is raced: its files as they are stored (the survey with its centre line, widths, pit lane
  // and grid, the driving meshes, the white lines), how it is driven after the checks, and the importer's own version. Two
  // players may race on it together when theirs are the same (js/net.js). Its scenery is not in it: that changes nothing.
  async function print(id) {
    await F1.RealTracks.load(id); // (put right and checked first, if it has not been: the files are then as they stay)
    const e = entry(id); if (!e) throw new Error('not there');
    const T = e.trial || {}, d = e.def, parts = [new TextEncoder().encode(JSON.stringify([VER, G.F1AC.EDGE, !!T.flat, !!T.plain, d.width || 0, d.pit || null]))];
    for (const names of [['survey2.bin', 'survey.bin'], ['mesh.bin'], ['edge.bin']]) {
      let b = null; for (const n of names) if (!b) b = await fileOf(id, n).then(f => f.arrayBuffer(), () => null);
      parts.push(new Uint32Array([b ? b.byteLength : 0])); if (b) parts.push(new Uint8Array(b));
    }
    return F1.Net.Check.sha(parts);
  }
  F1.ACImport = { print, list: () => list.slice(), entry, open, load, remove, readScenery, canOriginal, look, setLook, rename, checked, blocked };
})(typeof window !== 'undefined' ? window : globalThis);
