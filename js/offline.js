// Offline play: every file the game needs (listed with its size and content hash in
// assets/manifest.json, written by tools/stamp.py) is downloaded once into the browser's
// Cache Storage. A service worker (sw.js) then answers every request for those files from the
// cache, so after the first visit the game starts and runs with no network at all, on any device.
// On later visits only files whose hash changed are fetched again; if any of the page's own
// code changed, the page reloads once to run the new version.
//
// The download does not hold the game up: only changed code is fetched before the menu (the
// reload needs it); everything else comes in the background once the menu is up, two files at a
// time, and stands aside while a race loads (hold). Files the page asks for meanwhile (get) are
// fetched once, for the page and the cache together; and the scripts the page has just run are
// taken from the browser's own cache (their hash checked) instead of being downloaded again.
(function (G) {
  'use strict';
  const F1 = G.F1 = G.F1 || {};
  const CACHE = 'sgp-assets-v1';
  const ok = typeof caches !== 'undefined' && location.protocol !== 'file:';
  let cacheP = null;
  const cache = () => cacheP || (cacheP = caches.open(CACHE));
  const abs = p => new URL(p, document.baseURI).href;
  // the build index.html stamped on this page's scripts
  const ver = (() => { const s = document.currentScript, m = s && /[?&]v=(\w+)/.exec(s.src); return m ? m[1] : ''; })();
  // the game's code, which must be current before the page can run it: the rest are its assets
  const isCode = p => /\.(html|js|css)$/.test(p) && !p.startsWith('js/assets/');
  // files a module will not load in this browser (an asset's other copy), registered by it
  const unusedBy = [];
  // the files of the interface's themes (js/skins.js) name their themes in the manifest (u); every other file, the HUDs
  // among them, is for everybody. Of the themes only the default and those the player has picked are wanted.
  // The circuits no list offers any more (o, js/defaults.js): the eleven old ones while a saved championship or career
  // still runs over them ('old'), the real ones never (they load when one is asked for by its id).
  const wanted = f => (!f.o || (f.o === 'old' && !!F1.Tracks && !!F1.Tracks.oldWanted && F1.Tracks.oldWanted())) && (!f.u || (!!F1.Skin && f.u.split(' ').some(F1.Skin.keeps))) && !unusedBy.some(fn => fn(f.p));

  function registerWorker() {
    if (!('serviceWorker' in navigator) || !G.isSecureContext) return;
    navigator.serviceWorker.register('sw.js').catch(() => {});
  }

  async function fetchManifest() {
    try {
      const r = await fetch('assets/manifest.json?t=' + Date.now(), { cache: 'no-store' });
      if (r.ok) { const m = await r.json(); (await cache()).put(abs('assets/manifest.json'), new Response(JSON.stringify(m), { headers: { 'content-type': 'application/json' } })); return m; }
    } catch (e) { /* offline */ }
    const hit = await (await cache()).match(abs('assets/manifest.json'));
    return hit ? hit.json() : null;
  }
  // once per page, with a path index
  let manP = null;
  const manifest = () => manP || (manP = fetchManifest().catch(() => null).then(m => m && Object.assign(m, { byPath: new Map(m.files.map(f => [f.p, f])) })));

  const hex = buf => Array.from(new Uint8Array(buf), b => b.toString(16).padStart(2, '0')).join('');
  const sha = async b => hex(await crypto.subtle.digest('SHA-1', await b.arrayBuffer())).slice(0, 12);
  async function read(url, init, onBytes) {
    const r = await fetch(url, init);
    if (!r.ok) throw new Error(url + ': ' + r.status);
    const type = r.headers.get('content-type') || '';
    if (!r.body || !r.body.getReader) { const b = await r.blob(); onBytes(b.size); return b; }
    const rd = r.body.getReader(), parts = [];
    for (;;) {
      const { done, value } = await rd.read();
      if (done) break;
      parts.push(value); onBytes(value.length);
    }
    return new Blob(parts, { type });
  }

  // Download one file into the cache, reporting bytes as they arrive; resolves to its Blob. A file of
  // this page's own build is asked for under the page's own ?v=, as its scripts were: those the page
  // has just run come out of the browser's cache with no network at all. Its hash is checked (that
  // copy could be another build's), and when it is not the manifest's, the file is fetched afresh.
  async function fetchInto(c, f, v, onBytes) {
    let blob = null, got = 0;
    if (v && v === ver && G.crypto && crypto.subtle) {
      try {
        blob = await read(f.p + '?v=' + v, { cache: 'force-cache' }, n => { got += n; onBytes(n); });
        if (blob.size !== f.s || (await sha(blob)) !== f.h) blob = null;
      } catch (e) { blob = null; }
      if (!blob) onBytes(-got);
    }
    if (!blob) blob = await read(f.p + '?h=' + f.h, { cache: 'no-store' }, onBytes);
    await c.put(abs(f.p), new Response(blob, { headers: { 'content-type': blob.type, 'x-h': f.h } }));
    return blob;
  }
  // the same file asked for twice at once (the page and the background download) is fetched once
  const inflight = new Map();
  function once(c, f, v, onBytes) {
    const k = f.p + '|' + f.h;
    let p = inflight.get(k);
    if (!p) { p = fetchInto(c, f, v, onBytes).finally(() => inflight.delete(k)); inflight.set(k, p); }
    return p;
  }
  const current = async (c, f) => { const hit = await c.match(abs(f.p)); return hit && hit.headers.get('x-h') === f.h ? hit : null; };

  // the background download waits while a race is loading (hold(true) .. hold(false))
  let held = null, release = null;
  function hold(on) {
    if (on && !held) held = new Promise(r => { release = r; });
    else if (!on && held) { release(); held = null; }
  }

  const st = { done: 0, total: 0, left: 0, running: false, finished: false };

  // Fetch a list of files into the cache, n at a time (the background download waits while a race
  // loads, waitHold). onBytes(n) as bytes arrive, onFile() as each file is done. Resolves to the
  // number of files that failed.
  async function fetchAll(c, v, list, n, onBytes, onFile, waitHold) {
    let failed = 0;
    const worker = async () => {
      for (let f; (f = list.shift());) {
        if (waitHold) while (held) await held;
        let got = 0, mine = false;
        try {
          if (!(await current(c, f))) { // (the page may have fetched it meanwhile)
            await once(c, f, v, b => { mine = true; got += b; onBytes(b); });
            if (!mine) onBytes(f.s);
          } else onBytes(f.s);
        } catch (e) { failed++; onBytes(-got); }
        onFile();
      }
    };
    await Promise.all(Array.from({ length: n }, worker));
    return failed;
  }

  // Bring the cache up to date. Resolves once the page may go on: { cached, codeChanged, rest }.
  // When the game's code changed, the new code is fetched first (onProgress(doneBytes, totalBytes,
  // filesLeft) meanwhile) and codeChanged is true: the page should reload to run it. rest(onProgress)
  // downloads everything else, in the background, and resolves when the cache is complete.
  async function sync(onProgress) {
    if (!ok) return { cached: false };
    registerWorker();
    const m = await manifest();
    if (!m) return { cached: false };
    const c = await cache();
    // where the GPU-compressed textures will be used (js/r3-textures.js), their JPEG copies are
    // not stored (should the compressed path fail after all, those load from the network); the
    // same for any other asset whose other copy is the one used here (unused)
    const skipK = F1.AssetsK && typeof WebAssembly === 'object' && typeof Worker === 'function' ? new Set(F1.AssetsKFallback || []) : null;
    const files = m.files.filter(f => !(skipK && skipK.has(f.p)) && wanted(f));
    const stale = [];
    await Promise.all(files.map(async f => {
      const hit = await c.match(abs(f.p));
      if (hit && hit.headers.get('x-h') !== f.h) stale.push(f);
    }));
    // changed code first, and nothing else: the page reloads to run it
    let codeChanged = false;
    if (stale.some(f => isCode(f.p))) {
      const code = [];
      for (const f of files) if (isCode(f.p) && !(await current(c, f))) code.push(f);
      const total = code.reduce((s, f) => s + f.s, 0);
      let done = 0, left = code.length;
      const report = () => { if (onProgress) onProgress(done, total, left); };
      report();
      codeChanged = !(await fetchAll(c, m.v, code, 4, b => { done += b; report(); }, () => { left--; report(); }, false));
    }
    // an older copy of a file is never served beside this build's others meanwhile: until the
    // download is complete, the service worker sends those requests to the network
    for (const f of stale) if (!(await current(c, f))) await c.delete(abs(f.p));
    const rest = async cb => {
      if (st.running || st.finished) return { failed: 0, total: st.total };
      st.running = true;
      const todo = [];
      st.total = files.reduce((s, f) => s + f.s, 0); st.done = 0;
      await Promise.all(files.map(async f => { if (await current(c, f)) st.done += f.s; else todo.push(f); }));
      todo.sort((a, b) => b.s - a.s); // biggest first
      st.left = todo.length;
      const report = () => { if (cb) cb(st.done, st.total, st.left); };
      report();
      const failed = await fetchAll(c, m.v, todo, 2, b => { st.done += b; report(); }, () => { st.left--; report(); }, true);
      // The build the whole cache now matches, for the service worker: it answers a versioned
      // request (?v=) from the cache only when this is that version. Written only once every
      // file is current; until then (a first visit after an update, or a download that failed
      // part way) requests go to the network, so an old copy of one file can never run beside
      // new copies of the others. (A friend's browser did that: an old trackgen.js with this
      // build's trackgen2-fixed.js, and Mont-Aurele would not build.)
      if (!failed && m.v) await c.put(abs('assets/build.txt'), new Response(String(m.v), { headers: { 'content-type': 'text/plain' } }));
      // drop files the game no longer uses
      const keep = new Set(files.concat(m.files.filter(f => f.u && wanted(f))).map(f => abs(f.p)).concat([abs('assets/manifest.json'), abs('assets/build.txt')]));
      for (const req of await c.keys()) if (!keep.has(req.url)) c.delete(req);
      st.running = false; st.finished = !failed;
      return { failed, total: st.total };
    };
    return { cached: true, codeChanged, rest };
  }

  // A theme of the interface: how many bytes of it are still to come, { left }; with onP (0 to 1) it is downloaded,
  // and the answer is { failed }: 'net' (no connection), 'old' (the site has a newer build than this page, whose files
  // do not go with this page's: the next start brings them), or null
  async function theme(k, onP) {
    const m = ok ? await manifest() : null;
    if (!m) return { left: 0, failed: null };
    const c = await cache(), todo = [], L = m.files.filter(f => f.u && f.u.split(' ').includes(k));
    let done = 0, total = 0;
    await Promise.all(L.map(async f => { total += f.s; if (await current(c, f)) done += f.s; else todo.push(f); }));
    if (!onP) return { left: total - done };
    if (!todo.length) return { failed: null };
    try {
      const r = await fetch('assets/manifest.json?t=' + Date.now(), { cache: 'no-store' });
      if (r.ok && (await r.json()).v !== m.v) return { failed: 'old' };
    } catch (e) { return { failed: 'net' }; }
    onP(done / total);
    return { failed: (await fetchAll(c, m.v, todo, 4, b => { done += b; onP(Math.min(1, done / total)); }, () => {}, false)) ? 'net' : null };
  }

  // A game file's current bytes as a Blob: from the cache when it holds this build's copy,
  // otherwise fetched (once, and stored for offline play as well).
  async function get(p) {
    if (ok) {
      const m = await manifest();
      const f = m && m.byPath.get(p);
      if (f) {
        try {
          const c = await cache(), hit = await current(c, f);
          if (hit) return await hit.blob();
          return await once(c, f, m.v, () => {});
        } catch (e) { /* the plain request below */ }
      }
    }
    const r = await fetch(p + (ver ? '?v=' + ver : ''));
    if (!r.ok) throw new Error(p + ': ' + r.status);
    return r.blob();
  }

  // the hash of a game file's content in this build ('' when the manifest cannot be had)
  async function hash(p) {
    const m = await manifest(), f = m && m.byPath.get(p);
    return f ? f.h : '';
  }

  F1.Offline = {
    sync, get, hold, theme, hash,
    buffer: p => get(p).then(b => b.arrayBuffer()),
    blob: get,
    // a module's files that this browser will never load (fn(path) true): not downloaded
    unused: fn => { unusedBy.push(fn); },
    // how far the offline copy is: { done, total } bytes, finished once the game runs offline
    status: () => ({ done: st.done, total: st.total, left: st.left, finished: st.finished }),
  };
})(typeof window !== 'undefined' ? window : globalThis);
