// Flashback: take a race back a few seconds after a mistake and drive it again.
// A race is a graph of plain objects, arrays, maps and typed arrays, so a snapshot is simple:
// walk everything that can change and keep a flat copy of each object beside the object itself.
// Copies hold references to the original objects, not to copies of them, so putting a snapshot
// back writes every object in place: the graph keeps its identity (race.order still holds the
// cars the renderer knows, a brain's rival is still the car it was) and cycles need no care.
// Tables that never change in a race (the track, plans, specs) are left out and stay shared.
// Random generators are closures and are not rewound, so the race plays out differently the
// second time, which is the point. DOM-free, so tools/fbtest.js runs it in Node.
(function (G) {
  'use strict';
  const F1 = G.F1;

  // Keys never walked. Their value is still copied, as a reference: these objects are shared
  // constants, big derived tables, or recording state that has its own way back.
  const SHARED = new Set(['track', 'cfg', 'diff', 'rng', 'spec', 'team', 'driver', 'compound', 'prof', 'style', 'profFor',
    'rec', 'ghost', 'ghostRec', 'assistProf', 'cornerMarks', 'fb', 'player', 'aiMemSeed', 'thinkPool', '_carSet', 'insideSgn', 'bk10']);
  const DROP = new Set(['fx', 'events']); // the frame's effect and event buffers: emptied on the way back

  const isTyped = ArrayBuffer.isView;
  function isPlain(o) { const p = Object.getPrototypeOf(o); return p === Object.prototype || p === null; }

  // last: object -> its copy in the snapshot before (a ring's): one that has not changed since is the same copy
  // again. Most of a race does not change in a quarter of a second, and 120 whole copies of it, each kept 30
  // seconds, were most of what the browser's memory clean-up had to go through, a dropped frame or
  // four at a time.
  //
  // A plain object's copy is a record: its keys (k) in the object's own order, whether each key's value
  // may be walked into (e: not shared, not dropped), the values (v) with each number kept apart in a
  // block of numbers (n, the value slot then holds NUM), and which slots hold objects to walk (w). The
  // keys and e arrays are shared with the copy before while the object keeps the same keys. Numbers in
  // a block of numbers stay numbers: held in an ordinary list each was a small object of its own.
  // (A copy built key by key as an ordinary object walked the same hidden-class tree the live cars use,
  // and with a car's 150 fields went to a dictionary part way through every time; that churn kept
  // retiring the live cars' classes and the browser threw away the optimised code of the whole frame
  // every few seconds, a stutter. A record is one small shape, always the same.)
  //
  // A ring keeps a Pool: every copy counts the snapshots holding it, and a snapshot leaving the ring
  // gives the copies no other snapshot holds back to the pool, for the next snapshots to fill again.
  // Four snapshots a second, each new copies of everything that moved (twenty cars and their parts),
  // were most of the race's garbage after the renderer's.
  const NUM = { num: 1 };
  function Pool() {
    this.gen = 0;
    this.stamp = new WeakMap(); // object -> the snapshot that last walked it (seen this time?)
    this.rc = new WeakMap(); // copy -> how many snapshots hold it
    this.ep = new WeakMap(); // copy -> how many times it was filled again (a soft body's memo holds a copy as it was)
    this.typed = new Map(); this.arrN = []; this.arrO = []; this.lists = [];
    this.rec = new WeakMap(); // key list -> records of that shape no snapshot holds
  }
  Pool.prototype.ref = function (c) { this.rc.set(c, (this.rc.get(c) || 0) + 1); };
  Pool.prototype.unref = function (c) {
    const n = (this.rc.get(c) || 0) - 1;
    this.rc.set(c, n > 0 ? n : 0);
    if (n > 0) return;
    if (isTyped(c)) {
      let m = this.typed.get(c.constructor); if (!m) this.typed.set(c.constructor, m = new Map());
      let a = m.get(c.length); if (!a) m.set(c.length, a = []);
      a.push(c);
    } else if (Array.isArray(c)) (c.length && typeof c[0] === 'number' ? this.arrN : this.arrO).push(c);
    else if (c.k) { let a = this.rec.get(c.k); if (!a) this.rec.set(c.k, a = []); a.push(c); }
  };
  // a copy no snapshot holds (one a newer snapshot took up again since stays out)
  Pool.prototype.free = function (stack) {
    while (stack.length) { const c = stack.pop(); if (this.rc.get(c) === 0) { this.ep.set(c, (this.ep.get(c) || 0) + 1); return c; } }
    return null;
  };
  Pool.prototype.freeTyped = function (o) {
    const m = this.typed.get(o.constructor), a = m && m.get(o.length);
    return a ? this.free(a) : null;
  };
  Pool.prototype.release = function (snap) {
    const L = snap.list;
    for (let i = 1; i < L.length; i += 2) this.unref(L[i]);
    L.length = 0;
    this.lists.push(L);
  };

  // (map and set copies compared and filled through forEach, by these, with no closure made each time)
  const FL = { a: null, i: 0, ok: true };
  function cmpMap(v, k) { if (FL.ok && (FL.a[FL.i] !== k || FL.a[FL.i + 1] !== v)) FL.ok = false; FL.i += 2; }
  function cmpSet(v) { if (FL.ok && FL.a[FL.i] !== v) FL.ok = false; FL.i++; }
  function fillMap(v, k) { FL.a[FL.i++] = k; FL.a[FL.i++] = v; }
  function fillSet(v) { FL.a[FL.i++] = v; }

  // (typed arrays compared by a function of their own type each: one function for every type read its
  // elements generically, and each number read so was a small object of its own)
  const CMP = new Map();
  function sameTyped(a, b) {
    let f = CMP.get(a.constructor);
    if (!f) CMP.set(a.constructor, f = new Function('a', 'b', 'for (let i = 0, n = a.length; i < n; i++) { const x = a[i], y = b[i]; if (x !== y && (x === x || y === y)) return false; } return true;'));
    return a.length === b.length && f(a, b);
  }

  // leave: a list of the race's own that is not worth keeping (a ring's, below)
  function take(race, memo, last, pool, leave) {
    const gen = pool ? ++pool.gen : 0, stamp = pool ? pool.stamp : null, seen = pool ? null : new Set();
    const list = pool && pool.lists.length ? pool.lists.pop() : [];
    let ln = 0;
    const same = (a, b) => { if (a.length !== b.length) return false; for (let i = 0; i < a.length; i++) if (a[i] !== b[i] && (a[i] === a[i] || b[i] === b[i])) return false; return true; };
    const hold = (o, copy) => { list[ln++] = o; list[ln++] = copy; if (pool) pool.ref(copy); };
    const keep = (o, copy) => { if (last) last.set(o, copy); hold(o, copy); };
    const walk = o => {
      if (o === null || typeof o !== 'object') return;
      if (stamp) { if (stamp.get(o) === gen) return; stamp.set(o, gen); } else { if (seen.has(o)) return; seen.add(o); }
      if (isTyped(o)) {
        // a resting soft body keeps its arrays from the last snapshot: only a crash changes them
        const m = memo && memo.get(o);
        if (m && m.owner.awake === 0 && m.owner.ver === m.ver && (!pool || pool.ep.get(m.copy) === m.ep)) { hold(o, m.copy); return; }
        const was = last && last.get(o);
        let copy;
        if (was && was.constructor === o.constructor && sameTyped(was, o)) copy = was;
        else { copy = pool ? pool.freeTyped(o) : null; if (copy) copy.set(o); else copy = o.slice(); }
        keep(o, copy);
        if (memo && walk.owner) {
          const ep = pool ? pool.ep.get(copy) : 0;
          if (m) { m.owner = walk.owner; m.ver = walk.owner.ver; m.copy = copy; m.ep = ep; }
          else memo.set(o, { owner: walk.owner, ver: walk.owner.ver, copy, ep });
        }
        return;
      }
      if (Array.isArray(o)) {
        const was = last && last.get(o);
        let copy;
        if (was && Array.isArray(was) && same(was, o)) copy = was;
        else {
          copy = pool ? pool.free(o.length && typeof o[0] === 'number' ? pool.arrN : pool.arrO) : null;
          if (copy) { copy.length = o.length; for (let k = 0; k < o.length; k++) copy[k] = o[k]; } else copy = o.slice();
        }
        keep(o, copy);
        for (let k = 0; k < copy.length; k++) { const v = copy[k]; if (v !== null && typeof v === 'object') walk(v); }
        return;
      }
      if (o instanceof Map || o instanceof Set) {
        // (a flat list: key, value, key, value... for a map; the one before again when nothing changed.
        // Gone through with forEach: iterating a map handed out a new [key, value] pair and a result
        // object for every entry, and twenty-odd maps of a hundred entries change every snapshot)
        const isMap = o instanceof Map, was = last && last.get(o), n = isMap ? o.size * 2 : o.size;
        let copy = null;
        if (was && Array.isArray(was) && was.length === n) { FL.a = was; FL.i = 0; FL.ok = true; o.forEach(isMap ? cmpMap : cmpSet); if (FL.ok) copy = was; }
        if (!copy) {
          copy = pool ? (pool.free(pool.arrO) || pool.free(pool.arrN)) : null;
          if (!copy) copy = [];
          FL.a = copy; FL.i = 0; o.forEach(isMap ? fillMap : fillSet); copy.length = n;
        }
        FL.a = null;
        keep(o, copy);
        for (let k = 0; k < copy.length; k++) walk(copy[k]);
        return;
      }
      if (!isPlain(o)) return; // anything else is treated as a constant
      const prev = last && last.get(o);
      let copy = null;
      if (prev && prev.k) { // (as it was? then the same copy does)
        const K = prev.k, V = prev.v, N = prev.n, L = K.length;
        let i = 0;
        for (const k in o) {
          if (i === L || K[i] !== k) { i = -1; break; }
          const v = o[k];
          if (typeof v === 'number') { if (V[i] !== NUM) { i = -1; break; } const p = N[i]; if (v !== p && (v === v || p === p)) { i = -1; break; } }
          else if (V[i] !== v) { i = -1; break; }
          i++;
        }
        if (i === L) copy = prev;
      }
      if (!copy) copy = record(o, prev && prev.k ? prev : null, pool);
      const soft = typeof o.ver === 'number' && typeof o.awake === 'number';
      const was = walk.owner;
      if (soft) walk.owner = o;
      { const V = copy.v, W = copy.w; for (let j = 0; j < W.length; j++) walk(V[W[j]]); }
      if (soft) walk.owner = was;
      keep(o, copy);
    };
    for (const k in race) {
      const v = race[k];
      if (v !== null && typeof v === 'object' && !SHARED.has(k) && !DROP.has(k) && k !== leave) walk(v);
    }
    list.length = ln;
    const top = Object.create(null);
    for (const k in race) if (typeof race[k] !== 'object' || race[k] === null || !DROP.has(k)) top[k] = race[k];
    return { t: race.time, list, top };
  }
  // a plain object's copy (see above), in a record from the pool when there is one
  function record(o, prev, pool) {
    let K = prev ? prev.k : null, E = prev ? prev.e : null, sameK = !!K, L = 0;
    for (const k in o) { if (sameK && (L >= K.length || K[L] !== k)) sameK = false; L++; }
    if (sameK && L !== K.length) sameK = false;
    if (!sameK) { K = new Array(L); E = new Array(L); let j = 0; for (const k in o) { K[j] = k; E[j] = !SHARED.has(k) && !DROP.has(k); j++; } }
    // (a record of the same keys from the pool: its lists are the right size already)
    const ra = pool ? pool.rec.get(K) : null;
    let r = ra ? pool.free(ra) : null;
    if (!r) r = { k: null, e: null, v: [], n: new Float64Array(Math.max(16, L)), w: [] };
    const V = r.v, W = r.w;
    let N = r.n;
    if (N.length < L) N = r.n = new Float64Array(Math.max(L, N.length * 2));
    let j = 0, wn = 0;
    for (const k in o) {
      const v = o[k];
      if (typeof v === 'number') { V[j] = NUM; N[j] = v; }
      else { V[j] = v; if (v !== null && typeof v === 'object' && E[j]) W[wn++] = j; }
      j++;
    }
    V.length = L; W.length = wn;
    r.k = K; r.e = E;
    return r;
  }

  function put(race, snap) {
    const L = snap.list;
    for (let i = 0; i < L.length; i += 2) {
      const o = L[i], c = L[i + 1];
      if (isTyped(o)) o.set(c);
      else if (Array.isArray(o)) { o.length = c.length; for (let k = 0; k < c.length; k++) o[k] = c[k]; }
      else if (o instanceof Map) { o.clear(); for (let k = 0; k < c.length; k += 2) o.set(c[k], c[k + 1]); }
      else if (o instanceof Set) { o.clear(); for (let k = 0; k < c.length; k++) o.add(c[k]); }
      else {
        const K = c.k, V = c.v, N = c.n;
        for (const k in o) if (K.indexOf(k) < 0) delete o[k]; // (fields that appeared after the snapshot)
        for (let j = 0; j < K.length; j++) o[K[j]] = V[j] === NUM ? N[j] : V[j];
      }
    }
    for (const k in race) if (!(k in snap.top) && !DROP.has(k) && !SHARED.has(k)) delete race[k];
    for (const k in snap.top) if (!SHARED.has(k)) race[k] = snap.top[k];
    race.fx.length = 0; race.events.length = 0;
    // (crash structures solved on worker threads: the copies here are back to the snapshot, so the
    // workers are sent them whole again, js/softworker.js)
    if (F1.SoftAsync) F1.SoftAsync.restored();
    if (F1.AI && F1.AI.forget) F1.AI.forget(race);
  }

  // the ring of snapshots a race keeps: `span` seconds at one every `step` seconds
  function Ring(race, o = {}) {
    this.race = race;
    this.step = o.step || 0.25;
    this.span = o.span || 30;
    this.leave = o.leave || null;
    this.snaps = [];
    this.next = 0;
    this.memo = new WeakMap();
    this.last = new WeakMap();
    this.pool = new Pool();
  }
  Ring.prototype.capture = function () {
    const r = this.race;
    if (r.time < this.next) return false;
    this.next = r.time + this.step;
    this.snaps.push(take(r, this.memo, this.last, this.pool, this.leave));
    const old = r.time - this.span;
    while (this.snaps.length > 2 && this.snaps[1].t < old) this.pool.release(this.snaps.shift());
    return true;
  };
  Ring.prototype.oldest = function () { return this.snaps.length ? this.snaps[0].t : Infinity; };
  // the newest snapshot at or before time t, and everything after it forgotten
  Ring.prototype.rollback = function (t) {
    let k = this.snaps.length - 1;
    while (k > 0 && this.snaps[k].t > t) k--;
    const s = this.snaps[k];
    if (!s) return null;
    put(this.race, s);
    for (let j = this.snaps.length - 1; j > k; j--) this.pool.release(this.snaps[j]);
    this.snaps.length = k + 1;
    this.next = s.t + this.step;
    return s;
  };

  F1.Flashback = { Ring, take, put };
})(typeof window !== 'undefined' ? window : globalThis);
