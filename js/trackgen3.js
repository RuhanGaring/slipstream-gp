// The generator's front door (tenth layout, 2026-12-23). A place (js/trackcity.js: the two big cities; js/trackopen.js:
// the open country) registers how it makes one candidate; everything else, seeds, ids, options, names, is here. A style
// nobody has registered goes on to js/trackgen2.js, so every circuit made before rebuilds as it was.
//
// An id says all there is to know: gen2-<place>-<seed>-<candidate>-<layout>[-<options>], the options as one letter and one
// digit each (none: the generator chose them all). The same seed and options give everyone the same map: nothing here
// reads what a player has saved.
//
// Seeds side by side differ by design: what is left to the generator (option() below) is not drawn by dice but dealt out
// along the golden ratio, so a seed and its neighbours never get the same kind of lap, and a run of seeds gets all of them.
// The layout is 10, or the later one a place has gone on to (register: lv); the earlier ids of that place still rebuild as
// they were, its attempt being told which layout is asked for.
(function simModule(G) {
  'use strict';
  (G.F1simMods = G.F1simMods || []).push(simModule);
  const F1 = G.F1;
  const U = F1.U;
  const LV = 10, MAX_TRIES = 400;
  const PRIMES = [2, 3, 5, 7, 11, 13, 17, 19, 23, 29, 31, 37, 41, 43, 47, 53, 59, 61, 67, 71, 73, 79, 83, 89, 97, 101];
  const places = new Map(), defs = new Map(), fresh = new Map();
  const normSeed = seed => Math.max(1, Math.floor(Math.abs(seed)) % 1000000);

  // Candidate k of a seed draws from its own random stream (as js/trackgen2.js): the candidates can be tried in any
  // order on any number of threads.
  function stream(seed, k) {
    const r = U.rng(((Math.imul(seed, 2654435761) ^ Math.imul(k + 7, 0x9e3779b1)) >>> 0) || 1);
    for (let i = 0; i < 8; i++) r();
    return r;
  }
  // What a player may set, as plain data for any screen to draw. Every place lists the options it understands
  // (register: options), a subset of these or its own.
  //   { key: one letter, name, values: [{ id, name }], note }
  // A setting is the index of a value; undefined: the generator's choice.

  // the value of an option for this seed: the player's, or the one dealt to the seed
  function option(place, seed, opt, key) {
    const P = places.get(place), o = P && P.options.find(q => q.key === key);
    if (!o) return 0;
    if (opt && opt[key] != null) return U.clamp(opt[key] | 0, 0, o.values.length - 1);
    // (one step a key letter, the fractional part of a prime's root: with one step for several they moved together)
    let h = 7; for (const c of place + key) h = (h * 31 + c.charCodeAt(0)) % 9973;
    const step = Math.sqrt(PRIMES[(key.charCodeAt(0) - 97 + 26) % 26]) % 1;
    const w = o.values.map(v => (v.weight == null ? 1 : v.weight)), sum = w.reduce((a, b) => a + b, 0);
    let t = ((normSeed(seed) * step + h / 9973) % 1) * sum;
    for (let i = 0; i < w.length; i++) { if (t < w[i]) return i; t -= w[i]; }
    return w.length - 1;
  }
  const codeOf = opt => Object.keys(opt || {}).filter(k => opt[k] != null).sort().map(k => k + (opt[k] | 0).toString(36)).join('');
  function optOf(code) { const o = {}; for (let i = 0; i + 1 < (code || '').length; i += 2) o[code[i]] = parseInt(code[i + 1], 36); return o; }
  const lvOf = place => (places.has(place) && places.get(place).lv) || LV;
  const idOf = (place, seed, cand, opt, lv) => 'gen2-' + place + '-' + seed + '-' + cand + '-' + (lv || lvOf(place)) + (codeOf(opt) ? '-' + codeOf(opt) : '');
  function parseId(id) {
    const m = /^gen2-([a-z]+)-(\d+)-(\d+)-(1\d)(?:-([a-z0-9]+))?$/.exec(id || '');
    // (from: the first layout a place knows; the ones before it are js/trackgen2.js's, as Harbour City's up to 12)
    return m && places.has(m[1]) && +m[4] <= lvOf(m[1]) && +m[4] >= (places.get(m[1]).from || LV) ? { style: m[1], seed: +m[2], cand: +m[3], lv: +m[4], opt: optOf(m[5]) } : null;
  }

  // A place: { attempt(seed, k, opt, r, lv) -> { tr, def, info: { corners, range, gMax }, note } or { fail: 'why' },
  //   options: [...], names: { suf, regions, kind }, title, about }
  // attempt checks its own circuit; what it returns is raced as it is.
  function register(place, P) { places.set(place, Object.assign({ options: [], names: { suf: ['Circuit'], regions: [''], kind: 'Circuit' } }, P)); }
  const has = place => places.has(place);

  function attempt(seed, place, k, opt, lv) {
    const P = places.get(place);
    if (!P) return F1.TrackGen2.attempt(seed, place, k);
    seed = normSeed(seed); lv = lv || lvOf(place);
    let res;
    try { res = P.attempt(seed, k, opt || {}, stream(seed, k), lv); } catch (e) { res = { fail: 'exception: ' + e.message, err: e }; }
    if (res.fail) return { ok: false, why: [res.fail], detail: res.detail, err: res.err };
    Object.assign(res, { seed, style: place, cand: k, lv, opt: opt || {} });
    res.report = res.report || { ok: true, fails: [], info: res.info };
    return { ok: true, res, rep: res.report };
  }
  function make(seed, place, opt = {}) {
    const set = opt.set || {};
    if (!places.has(place)) return F1.TrackGen2.make(seed, place, opt);
    seed = normSeed(seed);
    const reasons = {}, t0 = Date.now();
    for (let k = opt.from || 0; k < (opt.maxTries || MAX_TRIES); k++) {
      const a = attempt(seed, place, k, set);
      if (a.ok) { a.res.tries = k + 1; a.res.reasons = opt.reasons || reasons; a.res.ms = Date.now() - t0; return a.res; }
      for (const w of a.why) reasons[w] = (reasons[w] || 0) + 1;
      if (opt.onReject) opt.onReject(a);
    }
    const e = new Error('no valid circuit for seed ' + seed + ' (' + place + ')');
    e.reasons = reasons;
    throw e;
  }

  // the game's definition of a finished circuit
  function present(res) {
    if (!places.has(res.style) || res.lv < LV) return F1.TrackGen2.present(res);
    const d = res.def, P = places.get(res.style), nm = P.names, seed = res.seed, r = U.rng(seed * 7919 + res.cand * 31 + 3);
    const word = F1.TrackGen._word(r), suf = nm.suf[Math.floor(r() * nm.suf.length)], inf = res.report.info || {}, km = (res.tr.L / 1000).toFixed(2);
    Object.assign(d, {
      id: idOf(res.style, seed, res.cand, res.opt, res.lv), gen: seed, gen2: { style: res.style, seed, cand: res.cand, lv: res.lv, opt: res.opt },
      name: word + ' ' + suf, country: nm.regions[Math.floor(r() * nm.regions.length)], flag: word.slice(0, 2).toUpperCase(),
      blurb: `${res.note || nm.kind}, built from seed ${seed}. ${km} km, ${inf.corners} corners${inf.range > 4 ? `, climbing ${Math.round(inf.range)} m` : ''}.`,
    });
    res.tr.id = d.id; res.tr.name = d.name; res.tr.def = d;
    defs.set(d.id, d);
    return d;
  }
  function rebuild(id) {
    const p = parseId(id);
    if (!p) return null;
    const a = attempt(p.seed, p.style, p.cand, p.opt, p.lv);
    if (!a.ok) throw new Error('circuit ' + id + ' does not rebuild: ' + a.why.join(', '));
    a.res.tries = p.cand + 1;
    present(a.res);
    return a.res;
  }
  function adopt(res) { if (!places.has(res.style) || res.lv < LV) return F1.TrackGen2.adopt(res); const d = present(res); fresh.set(d.id, res.tr); return d; }
  // (the road that was built with it is kept for trackById, which asks next: building it twice cost a second; two at
  // most, so that a list of saved circuits does not hold every road)
  function defById(id) {
    if (defs.has(id)) return defs.get(id);
    if (!parseId(id)) return null;
    const r = rebuild(id); while (fresh.size > 1) fresh.delete(fresh.keys().next().value);
    fresh.set(id, r.tr); return r.def;
  }
  function trackById(id) {
    const t = fresh.get(id);
    if (t) { fresh.delete(id); return t; }
    return rebuild(id).tr;
  }

  F1.TrackGen3 = { LV, MAX_TRIES, register, has, places, option, stream, attempt, make, present, adopt, idOf, parseId, codeOf, optOf, defById, trackById };
})(typeof window !== 'undefined' ? window : globalThis);
