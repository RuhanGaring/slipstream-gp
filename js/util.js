// Shared math helpers. Every game module hangs off the global F1 namespace so the
// same files run in the browser (classic scripts, works from file://) and in Node
// for the headless race tests in tools/.
(function simModule(G) {
  'use strict';
  (G.F1simMods = G.F1simMods || []).push(simModule); // the learning workers rebuild the sim from these
  const F1 = G.F1 = G.F1 || {};

  const U = F1.U = {};
  U.clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
  U.lerp = (a, b, t) => a + (b - a) * t;
  U.smooth = t => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));
  U.sign = v => (v < 0 ? -1 : 1);
  U.wrapAngle = a => {
    while (a > Math.PI) a -= 2 * Math.PI;
    while (a < -Math.PI) a += 2 * Math.PI;
    return a;
  };
  // Move v toward target by at most rate*dt.
  U.approach = (v, target, rate) => {
    if (v < target) return Math.min(target, v + rate);
    return Math.max(target, v - rate);
  };
  U.expDamp = (v, target, k, dt) => target + (v - target) * Math.exp(-k * dt);

  // a point in a closed outline Q of [x, y]
  U.inside = (Q, x, y) => {
    let c = false;
    for (let i = 0, j = Q.length - 1; i < Q.length; j = i++) {
      const a = Q[i], b = Q[j];
      if ((a[1] > y) !== (b[1] > y) && x < (b[0] - a[0]) * (y - a[1]) / (b[1] - a[1]) + a[0]) c = !c;
    }
    return c;
  };
  // text that goes into HTML
  U.esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

  // Deterministic PRNG so track decoration and AI personalities repeat.
  U.rng = seed => {
    let s = seed >>> 0 || 1;
    const r = () => {
      s ^= s << 13; s >>>= 0;
      s ^= s >>> 17;
      s ^= s << 5; s >>>= 0;
      return s / 4294967296;
    };
    // (its state, so a look-ahead can try the future and put the dice back as they were)
    r.get = () => s; r.set = v => { s = v; };
    return r;
  };

  U.fmtTime = (t, withMinutes = true) => {
    if (t == null || !isFinite(t)) return '--:--.---';
    const neg = t < 0; t = Math.abs(t);
    const m = Math.floor(t / 60);
    const s = t - m * 60;
    const ss = s.toFixed(3).padStart(6, '0');
    const out = withMinutes || m > 0 ? `${m}:${ss}` : s.toFixed(3);
    return neg ? '-' + out : out;
  };
  U.fmtGap = t => {
    if (t == null || !isFinite(t)) return '';
    return (t >= 0 ? '+' : '-') + Math.abs(t).toFixed(3);
  };

  U.kmh = ms => ms * 3.6;

  // A timer the browser does not slow down in a hidden tab. There (minimised, or another tab in
  // front) it runs page timers at most once a second, and after five minutes once a minute, so a
  // loading screen that waits on timers between its steps all but stopped. Hidden, the time is kept
  // by a tiny worker (workers are not slowed) and its reply runs the callback; visible, setTimeout.
  {
    let w = null, n = 0;
    const cb = new Map(), hidden = () => typeof document !== 'undefined' && document.hidden;
    const fail = () => { w = false; for (const f of cb.values()) setTimeout(f, 0); cb.clear(); };
    const make = () => {
      try {
        w = new Worker(URL.createObjectURL(new Blob(['onmessage = e => setTimeout(() => postMessage(e.data[0]), e.data[1]);'], { type: 'text/javascript' })));
        w.onmessage = e => { const f = cb.get(e.data); cb.delete(e.data); if (f) f(); };
        w.onerror = fail;
      } catch (e) { w = false; }
      return w;
    };
    // A yield with no delay goes through a MessageChannel: nested setTimeout(0) (a loop that yields
    // from inside the last yield) is held 4 ms each time by the browser, which added up to half again
    // on the loading's sliced work. A message has no such floor and still lets the browser draw
    // between tasks (the way React's scheduler yields).
    const mq = [], mc = typeof MessageChannel !== 'undefined' ? new MessageChannel() : null;
    if (mc) mc.port1.onmessage = () => { const f = mq.shift(); if (f) f(); };
    U.later = (fn, ms) => {
      if (!ms && mc && !hidden()) { mq.push(fn); mc.port2.postMessage(0); return -1e9 - mq.length; } // (a true id: callers test it)
      if (!hidden() || typeof Worker === 'undefined' || !(w === null ? make() : w)) return setTimeout(fn, ms || 0);
      cb.set(++n, fn); w.postMessage([n, ms || 0]); return -n;
    };
    U.wait = ms => new Promise(r => U.later(r, ms));
    G.__later = U.later; // (three's compileAsync polls with it: js/vendor/three.min.js)
  }

  // text into the clipboard; whether it got there. (where the browser refuses the newer way: by selecting it in a field)
  U.copyText = async text => {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch (e) { /* refused, or not there: the older way */ }
    const field = document.createElement('input');
    field.value = text;
    field.style.cssText = 'position:fixed;opacity:0';
    document.body.appendChild(field);
    field.select();
    let copied = false;
    try { copied = document.execCommand('copy'); } catch (e) { /* neither way */ }
    field.remove();
    return copied;
  };

  // a named span of the loading on the browser's performance timeline (tools/loadbench.py reads them)
  U.measure = (name, start, end) => {
    try { performance.measure(name, { start, end: end == null ? performance.now() : end }); } catch (e) { /* no User Timing here */ }
  };
})(typeof window !== 'undefined' ? window : globalThis);
