// A pool of Web Workers for the circuit generator (js/trackgen3.js, which passes the older styles on
// to js/trackgen2.js). Every candidate of a seed has
// its own random stream, so the pool tries them in parallel, a round of one per worker at a time,
// and the circuit is the lowest-numbered candidate that passes: the same one a single thread
// finds. The workers are blob workers built from the sim modules already on the page (the
// F1simMods list), so the pool also works from file://; without workers it falls back to the
// page's own thread.
(function (G) {
  'use strict';
  const F1 = G.F1;
  let pool = null, seq = 0, broken = false;
  const waiting = new Map();

  function start() {
    if (pool) return pool;
    pool = [];
    try {
      const mods = (G.F1simMods || []).map(fn => '(' + fn.toString() + ')(self);').join('\n');
      const body = mods + `
        self.onmessage = e => {
          const m = e.data, T = self.F1.TrackGen3 || self.F1.TrackGen2;
          if (m.kind === 'attempt') {
            const a = T.attempt(m.seed, m.style, m.k, m.set);
            postMessage({ id: m.id, ok: a.ok, why: a.why || [] });
          } else if (m.kind === 'make') {
            // a whole seed, for batch tests: a summary only (functions cannot cross threads)
            const out = { id: m.id, seed: m.seed, style: m.style };
            try {
              const res = T.make(m.seed, m.style, { set: m.set }), rep = T.has && T.has(m.style) ? res.report : self.F1.TrackGen2.verify(res);
              Object.assign(out, { ok: rep.ok, tries: res.tries, ms: res.ms, fails: rep.fails, reasons: res.reasons });
            } catch (err) { Object.assign(out, { ok: false, fails: [err.message], reasons: err.reasons || {} }); }
            postMessage(out);
          }
        };`;
      const url = URL.createObjectURL(new Blob([body], { type: 'text/javascript' }));
      const n = Math.max(1, Math.min(8, (navigator.hardwareConcurrency || 4) - 1));   // (one process: a town each costs memory)
      for (let i = 0; i < n; i++) {
        const w = new Worker(url);
        w.onmessage = e => { const f = waiting.get(e.data.id); if (f) { waiting.delete(e.data.id); f(e.data); } };
        // a worker that cannot run the generator (a script error) sends the pool back to the page
        w.onerror = err => {
          console.warn('gen2pool: worker failed, generating on the page', err.message || err);
          broken = true;
          for (const [id, f] of waiting) { waiting.delete(id); f({ id, broken: true, ok: false, why: [] }); }
        };
        pool.push(w);
      }
    } catch (e) { console.warn('gen2pool: no workers, generating on the page', e); pool = []; }
    return pool;
  }
  const ask = (w, msg) => new Promise(res => { const id = ++seq; waiting.set(id, res); w.postMessage(Object.assign({ id }, msg)); });

  // The circuit for a seed, built in parallel; resolves to the same result as TrackGen3.make (set: the
  // options the player has set, js/trackgen3.js). The promise has stop(): nobody waits for it any more.
  // Candidates are handed out in order to whichever worker is free; once one passes, nothing
  // above it is started, and the answer is ready when every candidate below it has failed. A candidate
  // that everything waits for and that has been out for long (its worker still busy with a circuit nobody
  // wants any more, or kept from the processor) is tried by a free worker as well: the first answer counts.
  function make(seed, style, onProgress, set) {
    const T = F1.TrackGen3 || F1.TrackGen2, P = start();
    style = F1.TrackGen2.styleOf(seed, style);
    const MAX = (T.has && T.has(style) ? T : F1.TrackGen2).MAX_TRIES;
    if (!P.length || broken) return Object.assign(Promise.resolve().then(() => T.make(seed, style, { set })), { stop() {} });
    const t0 = performance.now(), reasons = {}, failed = new Set();
    const out = new Map(), SLOW = 2500; // candidate: when it was last handed out
    let next = 0, best = Infinity, settled = false;
    return Object.assign(new Promise((resolve, reject) => {
      const finish = () => {
        if (settled) return;
        for (let k = 0; k < best; k++) if (!failed.has(k)) return; // a lower one may still pass
        settled = true;
        if (best === Infinity) { const e = new Error('no valid circuit for seed ' + seed + ' (' + style + ')'); e.reasons = reasons; reject(e); return; }
        // rebuild the winner here (its result holds functions that cannot cross threads)
        const res = T.make(seed, style, { set, from: best, maxTries: best + 1, reasons });
        res.ms = Math.round(performance.now() - t0); res.threads = P.length;
        resolve(res);
      };
      const feed = w => {
        if (settled) return;
        let k = -1;
        if (next < MAX && next <= best) k = next++;
        else {
          finish(); if (settled) return;
          const now = performance.now(); let late = false;
          for (const [q, t] of out) if (q < best) { late = true; if (now - t > SLOW && (k < 0 || q < k)) k = q; }
          if (k < 0) { if (late) setTimeout(() => feed(w), 300); return; }
        }
        out.set(k, performance.now());
        ask(w, { kind: 'attempt', seed, style, k, set }).then(o => {
          if (o.broken) { if (!settled) { settled = true; try { resolve(T.make(seed, style, { set })); } catch (e) { reject(e); } } return; }
          if (!out.delete(k)) return feed(w); // (answered already by another worker)
          if (o.ok) best = Math.min(best, k);
          else { failed.add(k); if (k < best) for (const why of o.why) reasons[why] = (reasons[why] || 0) + 1; }
          if (onProgress) onProgress(failed.size + (best < Infinity ? 1 : 0));
          feed(w);
        });
      };
      P.forEach(feed);
    }), { stop() { settled = true; } });
  }
  // many seeds at once, one per worker at a time; onEach gets every summary as it arrives
  function batch(jobs, onEach) {
    const P = start();
    if (!P.length || broken) return Promise.reject(new Error('no workers'));
    let next = 0;
    const run = w => (next < jobs.length ? ask(w, Object.assign({ kind: 'make' }, jobs[next++])).then(o => { onEach(o); return run(w); }) : Promise.resolve());
    return Promise.all(P.map(run));
  }

  // A premade town circuit, built on a worker of its own: on the page it held the loading screen
  // still for seconds (the loading map stopped). Its functions cannot cross threads, so the worker
  // leaves them out and names them, and the page makes them again from the circuit's own numbers
  // (js/trackgen2-fixed.js rehydrate): the same circuit the page would have built. Anything else (a
  // circuit built in a moment, no workers, a worker that fails) is built on the page as before.
  let trackUrl = null;
  const trackJobs = new Map();
  const TRACK_MAIN = `
    self.onmessage = e => {
      const m = e.data, F1 = self.F1;
      try {
        F1.Lines = F1.Lines || {};
        if (m.line) { F1.Lines.stride = m.stride; F1.Lines[m.id] = m.line; }
        if (m.roadOnly) F1.roadOnly = true;
        const tr = F1.Raceline.prepare(F1.Tracks.build(F1.Tracks.byId(m.id) || F1.Tracks.list()[0]));
        const fns = [], seen = new Set();
        (function strip(v, p) {
          if (!v || typeof v !== 'object' || seen.has(v) || ArrayBuffer.isView(v)) return;
          seen.add(v);
          for (const k of Object.keys(v)) { if (typeof v[k] === 'function') { fns.push(p + '.' + k); delete v[k]; } else strip(v[k], p + '.' + k); }
        })(tr, 'tr');
        postMessage({ ok: true, tr, fns });
      } catch (err) { postMessage({ ok: false, err: String((err && err.message) || err) }); }
    };`;
  function track(id) {
    const Race = F1.Race, TF = F1.TrackGenFixed, def = F1.Tracks.byId(id);
    const here = () => Race.getTrack(id);
    if (Race.hasTrack(id)) return Promise.resolve(here());
    // (only the town premades come back from a worker: the open ones, def.fixed.v 2, build here)
    if (!def || !def.fixed || def.fixed.v || !TF || !TF.rehydrate || broken || typeof Worker === 'undefined' || !G.Blob || !G.URL) return Promise.resolve().then(here);
    if (trackJobs.has(id)) return trackJobs.get(id);
    const job = new Promise(resolve => {
      let w;
      try {
        if (!trackUrl) trackUrl = URL.createObjectURL(new Blob([(G.F1simMods || []).map(fn => '(' + fn.toString() + ')(self);').join('\n') + TRACK_MAIN], { type: 'text/javascript' }));
        w = new Worker(trackUrl);
      } catch (e) { resolve(null); return; }
      const done = v => { try { w.terminate(); } catch (e) { /* gone */ } resolve(v); };
      w.onmessage = e => done(e.data);
      w.onerror = err => { console.warn('track worker failed, building on the page', err.message || err); done(null); };
      w.postMessage({ id, line: (F1.Lines && F1.Lines[id]) || null, stride: F1.Lines && F1.Lines.stride, roadOnly: !!F1.roadOnly });
    }).then(m => {
      trackJobs.delete(id);
      if (Race.hasTrack(id)) return here(); // (built on the page meanwhile)
      if (!m || !m.ok) { if (m) console.warn('track worker:', m.err); return here(); }
      const want = TF.REHYDRATED.slice().sort().join(), got = m.fns.slice().sort().join();
      if (want !== got || !TF.rehydrate(m.tr)) { console.warn('track worker: functions it could not make again', got); return here(); }
      return Race.adoptTrack(id, m.tr);
    });
    trackJobs.set(id, job);
    return job;
  }

  F1.Gen2Pool = { make, batch, start, track, threads: () => start().length };
})(typeof window !== 'undefined' ? window : globalThis);
