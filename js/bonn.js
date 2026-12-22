// The Bonn racing line network: RacelineNet from HumanoidsBonn/f1-optimization (University of Bonn),
// a network trained on real Formula 1 laps that draws a racing line from a circuit's curvature and
// width. Its weights (assets/bonn, float16) come from telemetry its authors provide for research use;
// the owner chose on 2026-12-06 to ship it, as the start of the AI learning on generated open
// circuits (park, mountain, modern), where in tests the learned lap came out 1.7 s faster and the
// races cleaner. Town circuits keep the usual start: from the network's line the AI hit twice the
// walls there.
//
// A lap is drawn ten points (20 m) at a time, each step reading the last 200 m of its own line and
// the next 600 m of road. The road half of every step does not depend on the line, so it is worked
// out first for all steps at once on several workers; the line half then runs step by step on one.
// Anything that goes wrong (no workers, the weights do not load, a step fails, it takes too long)
// gives null, and the learning starts from its usual line.
(function (G) {
  'use strict';
  const F1 = G.F1 = G.F1 || {};
  const HIST = 100, FUT = 300, TGT = 10, C = 64;
  const BASE = 'assets/bonn/';

  // ---------- the network (runs in the workers) ----------
  function core(self) {
    const HIST = 100, FUT = 300, TGT = 10, C = 64, K = 5, DIL = [1, 2, 4, 8], HEADS = 4;
    let net = null, geo = null;
    function build(W) {
      const bn = p => { const w = W[p + '.weight'], b = W[p + '.bias'], m = W[p + '.running_mean'], v = W[p + '.running_var'], s = new Float32Array(w.length), t = new Float32Array(w.length);
        for (let i = 0; i < w.length; i++) { s[i] = w[i] / Math.sqrt(v[i] + 1e-5); t[i] = b[i] - m[i] * s[i]; } return { s, t }; };
      const tcn = pre => W[pre + '.0.conv1.weight'] ? DIL.map((d, i) => ({ d, c1w: W[`${pre}.${i}.conv1.weight`], c1b: W[`${pre}.${i}.conv1.bias`], bn1: bn(`${pre}.${i}.bn1`),
        c2w: W[`${pre}.${i}.conv2.weight`], c2b: W[`${pre}.${i}.conv2.bias`], bn2: bn(`${pre}.${i}.bn2`), rw: W[`${pre}.${i}.res.weight`] || null, rb: W[`${pre}.${i}.res.bias`] || null })) : null;
      return { W, hist: tcn('hist_conv'), fut: tcn('fut_conv'), f0: W['fuse_conv.0.weight'] ? { w: W['fuse_conv.0.weight'], b: W['fuse_conv.0.bias'], bn: bn('fuse_conv.1') } : null, f1: W['fuse_conv.3.weight'] ? { w: W['fuse_conv.3.weight'], b: W['fuse_conv.3.bias'], bn: bn('fuse_conv.4') } : null };
    }
    function conv(x, cin, L, w, b, cout, k, d) {
      const y = new Float32Array(cout * L), half = k >> 1;
      for (let o = 0; o < cout; o++) {
        const yo = o * L; y.fill(b[o], yo, yo + L);
        for (let i = 0; i < cin; i++) {
          const xi = i * L, wo = (o * cin + i) * k;
          for (let j = 0; j < k; j++) {
            const wv = w[wo + j], sh = (j - half) * d, t0 = Math.max(0, -sh), t1 = Math.min(L, L - sh);
            for (let t = t0; t < t1; t++) y[yo + t] += wv * x[xi + t + sh];
          }
        }
      }
      return y;
    }
    const bnAct = (y, L, bn, relu) => { for (let o = 0; o < bn.s.length; o++) { const s = bn.s[o], t = bn.t[o], a = o * L; for (let i = a; i < a + L; i++) { const v = y[i] * s + t; y[i] = relu && v < 0 ? 0 : v; } } return y; };
    function runTcn(blocks, x, cin, L) {
      for (const B of blocks) {
        let h = bnAct(conv(x, cin, L, B.c1w, B.c1b, C, K, B.d), L, B.bn1, true);
        h = bnAct(conv(h, C, L, B.c2w, B.c2b, C, K, B.d), L, B.bn2, false);
        const r = B.rw ? conv(x, cin, L, B.rw, B.rb, C, 1, 1) : x;
        for (let i = 0; i < h.length; i++) { const v = h[i] + r[i]; h[i] = v < 0 ? 0 : v; }
        x = h; cin = C;
      }
      return x;
    }
    const n = () => geo.length / 3;
    // the road ahead of step st, encoded and pooled to the history's length: C x HIST
    function futOf(st) {
      const N = n(), xf = new Float32Array(3 * FUT);
      for (let t = 0; t < FUT; t++) { const i = (st + HIST + t) % N; for (let c = 0; c < 3; c++) xf[c * FUT + t] = geo[i * 3 + c]; }
      const fr = runTcn(net.fut, xf, 3, FUT), f = new Float32Array(C * HIST);
      for (let c = 0; c < C; c++) for (let i = 0; i < HIST; i++) f[c * HIST + i] = (fr[c * FUT + 3 * i] + fr[c * FUT + 3 * i + 1] + fr[c * FUT + 3 * i + 2]) / 3;
      return f;
    }
    // one step: the line so far (d) and the pooled road ahead (f) give the next TGT offsets
    function step(st, d, f) {
      const N = n(), W = net.W, xp = new Float32Array(4 * HIST);
      for (let t = 0; t < HIST; t++) { const i = (st + t) % N; xp[t] = geo[i * 3]; xp[HIST + t] = d[i]; xp[2 * HIST + t] = geo[i * 3 + 1]; xp[3 * HIST + t] = geo[i * 3 + 2]; }
      const h = runTcn(net.hist, xp, 4, HIST);
      const cat = new Float32Array(2 * C * HIST); cat.set(h, 0); cat.set(f, C * HIST);
      let xc = bnAct(conv(cat, 2 * C, HIST, net.f0.w, net.f0.b, C, 1, 1), HIST, net.f0.bn, true);
      xc = bnAct(conv(xc, C, HIST, net.f1.w, net.f1.b, C, K, 1), HIST, net.f1.bn, true);
      const S = 2 * HIST, seq = new Float32Array(S * C), sh = W.seg_hist, sf = W.seg_fut;
      for (let t = 0; t < HIST; t++) for (let c = 0; c < C; c++) { seq[t * C + c] = h[c * HIST + t] + sh[c]; seq[(HIST + t) * C + c] = f[c * HIST + t] + sf[c]; }
      const ipw = W['temporal_attn.in_proj_weight'], ipb = W['temporal_attn.in_proj_bias'], qkv = new Float32Array(S * 3 * C);
      for (let t = 0; t < S; t++) for (let o = 0; o < 3 * C; o++) { let s = ipb[o]; const wo = o * C, so = t * C; for (let c = 0; c < C; c++) s += ipw[wo + c] * seq[so + c]; qkv[t * 3 * C + o] = s; }
      const dh = C / HEADS, sc = 1 / Math.sqrt(dh), att = new Float32Array(S * C), row = new Float32Array(S);
      for (let hd = 0; hd < HEADS; hd++) for (let i = 0; i < S; i++) {
        let mx = -1e30; const qo = i * 3 * C + hd * dh;
        for (let j = 0; j < S; j++) { let s = 0; const ko = j * 3 * C + C + hd * dh; for (let e = 0; e < dh; e++) s += qkv[qo + e] * qkv[ko + e]; s *= sc; row[j] = s; if (s > mx) mx = s; }
        let z = 0; for (let j = 0; j < S; j++) { row[j] = Math.exp(row[j] - mx); z += row[j]; }
        for (let e = 0; e < dh; e++) { let s = 0; const vo = 2 * C + hd * dh + e; for (let j = 0; j < S; j++) s += row[j] * qkv[j * 3 * C + vo]; att[i * C + hd * dh + e] = s / z; }
      }
      const opw = W['temporal_attn.out_proj.weight'], opb = W['temporal_attn.out_proj.bias'], lw = W['temporal_ln.weight'], lb = W['temporal_ln.bias'];
      const xa = new Float32Array(C * S), tmp = new Float32Array(C);
      for (let t = 0; t < S; t++) {
        let mu = 0;
        for (let o = 0; o < C; o++) { let s = opb[o]; for (let c = 0; c < C; c++) s += opw[o * C + c] * att[t * C + c]; tmp[o] = seq[t * C + o] + s; mu += tmp[o]; }
        mu /= C; let v = 0; for (let o = 0; o < C; o++) v += (tmp[o] - mu) ** 2; v = 1 / Math.sqrt(v / C + 1e-5);
        for (let o = 0; o < C; o++) xa[o * S + t] = (tmp[o] - mu) * v * lw[o] + lb[o];
      }
      const inp = new Float32Array(C * HIST + C * S + 3 * TGT); inp.set(xc, 0); inp.set(xa, C * HIST);
      for (let t = 0; t < TGT; t++) { const i = (st + HIST + t) % N; for (let c = 0; c < 3; c++) inp[C * HIST + C * S + t * 3 + c] = geo[i * 3 + c]; }
      const m0 = W['mlp.0.weight'], b0 = W['mlp.0.bias'], m2 = W['mlp.2.weight'], b2 = W['mlp.2.bias'], NI = inp.length, H = b0.length, hid = new Float32Array(H);
      for (let o = 0; o < H; o++) { let s = b0[o]; const wo = o * NI; for (let i = 0; i < NI; i++) s += m0[wo + i] * inp[i]; hid[o] = s > 0 ? s : 0; }
      for (let o = 0; o < TGT; o++) { let s = b2[o]; for (let i = 0; i < H; i++) s += m2[o * H + i] * hid[i]; d[(st + HIST + o) % N] = s; }
    }
    self.onmessage = e => {
      const m = e.data;
      try {
        if (m.cmd === 'init') { net = build(m.W); geo = m.geo; self.postMessage({ ok: true }); }
        else if (m.cmd === 'fut') { const out = new Float32Array(m.steps.length * C * HIST); m.steps.forEach((st, k) => out.set(futOf(st), k * C * HIST)); self.postMessage({ ok: true, f: out }, [out.buffer]); }
        else if (m.cmd === 'roll') {
          const N = n(), d = new Float32Array(N), steps = Math.ceil(N / TGT);
          for (let k = 0; k < steps; k++) { step(k * TGT, d, m.f.subarray(k * C * HIST, (k + 1) * C * HIST)); if (k % 25 === 24) self.postMessage({ progress: (k + 1) / steps }); }
          self.postMessage({ ok: true, d }, [d.buffer]);
        }
      } catch (err) { self.postMessage({ ok: false, err: String((err && err.message) || err) }); }
    };
  }

  // ---------- weights ----------
  let weights = null;
  function f16table() { const t = new Float32Array(65536); for (let h = 0; h < 65536; h++) { const s = h & 0x8000 ? -1 : 1, e = (h >> 10) & 31, f = h & 1023; t[h] = s * (e === 0 ? f * 2 ** -24 : e === 31 ? (f ? NaN : Infinity) : (1 + f / 1024) * 2 ** (e - 15)); } return t; }
  function loadWeights() {
    if (!weights) weights = Promise.all([fetch(BASE + 'bonn.json').then(r => { if (!r.ok) throw new Error('bonn.json ' + r.status); return r.json(); }),
      fetch(BASE + 'bonn.f16').then(r => { if (!r.ok) throw new Error('bonn.f16 ' + r.status); return r.arrayBuffer(); })])
      .then(([idx, buf]) => {
        const h = new Uint16Array(buf), T = f16table(), W = {};
        for (const k in idx) { const n = idx[k].shape.reduce((a, b) => a * b, 1), a = new Float32Array(n), at = idx[k].at; for (let i = 0; i < n; i++) a[i] = T[h[at + i]]; W[k] = a; }
        return W;
      })
      .catch(err => { weights = null; throw err; });
    return weights;
  }

  // ---------- the road as the network reads it ----------
  // per point 2 m apart: curvature (left positive), minus the room on the left, the room on the
  // right (each plus the 1 m margin the network was trained with)
  function features(tr) {
    const n = tr.N, x = tr.x, y = tr.y, geo = new Float32Array(n * 3), psi = new Float64Array(n), seg = new Float64Array(n);
    for (let i = 0; i < n; i++) { const a = (i - 1 + n) % n, b = (i + 1) % n; psi[i] = Math.atan2(y[b] - y[a], x[b] - x[a]); seg[i] = Math.hypot(x[b] - x[i], y[b] - y[i]); }
    for (let i = 0; i < n; i++) {
      const a = (i - 1 + n) % n, b = (i + 1) % n; let dp = psi[b] - psi[a];
      while (dp > Math.PI) dp -= 2 * Math.PI; while (dp < -Math.PI) dp += 2 * Math.PI;
      geo[i * 3] = dp / (seg[i] + seg[a]); geo[i * 3 + 1] = -(tr.hwA[i] + 1); geo[i * 3 + 2] = tr.hwA[i] + 1;
    }
    return geo;
  }

  // which circuits start their learning from the network's line: the open ones, all of one family (js/trackopen.js:
  // the same widths and corners, whatever the country round them). Never a town, see above.
  const eligible = id => /^gen2-(park|mountain|modern|classic|airfield|dunes|forest|lakeside)-/.test(id || '');
  const KEY = 'slip_linestart';
  const mode = () => { try { return (G.localStorage && G.localStorage.getItem(KEY)) === 'standard' ? 'standard' : 'bonn'; } catch (e) { return 'bonn'; } };
  const setMode = m => { try { G.localStorage.setItem(KEY, m === 'standard' ? 'standard' : 'bonn'); } catch (e) { /* not kept */ } };
  const use = id => eligible(id) && mode() === 'bonn' && typeof Worker !== 'undefined' && !!G.Blob && !!G.URL && typeof fetch !== 'undefined';

  let url = null;
  // the network's line for a circuit: offsets from the centreline (left positive, as tr.nx) per
  // sample, or null. opts: { timeout ms, cancelled(), progress(p 0..1) }
  function line(tr, opts = {}) {
    const workers = [], t0 = Date.now();
    const done = () => { workers.forEach(w => { try { w.terminate(); } catch (e) { /* gone */ } }); };
    const ask = (w, msg, onProg) => new Promise((res, rej) => {
      w.onmessage = e => { const m = e.data; if (m.progress != null) { if (onProg) onProg(m.progress); return; } if (m.ok) res(m); else rej(new Error(m.err)); };
      w.onerror = e => rej(new Error(e.message || 'worker error'));
      w.postMessage(msg);
    });
    const job = (async () => {
      if (tr.ds < 1.9 || tr.ds > 2.1) throw new Error('samples not 2 m apart');
      const W = await loadWeights();
      if (opts.cancelled && opts.cancelled()) return null;
      if (!url) url = URL.createObjectURL(new Blob(['(' + core.toString() + ')(self);'], { type: 'text/javascript' }));
      const geo = features(tr), N = tr.N, steps = Math.ceil(N / TGT);
      const P = Math.max(1, Math.min(8, ((G.navigator && G.navigator.hardwareConcurrency) || 4) - 1));
      const futW = {}; for (const k in W) if (k.startsWith('fut_conv.')) futW[k] = W[k];
      for (let i = 0; i < P; i++) workers.push(new Worker(url));
      // the road ahead of every step, shared out among the workers (the first also gets every weight
      // for the line half)
      await Promise.all(workers.map((w, i) => ask(w, { cmd: 'init', W: i === 0 ? W : futW, geo })));
      const all = new Float32Array(steps * C * HIST), per = Math.ceil(steps / P);
      let got = 0;
      await Promise.all(workers.map((w, i) => {
        const list = []; for (let k = i * per; k < Math.min(steps, (i + 1) * per); k++) list.push(k * TGT);
        if (!list.length) return null;
        return ask(w, { cmd: 'fut', steps: list }).then(m => { all.set(m.f, i * per * C * HIST); got += list.length; if (opts.progress) opts.progress(0.6 * got / steps); });
      }));
      if (opts.cancelled && opts.cancelled()) return null;
      const m = await ask(workers[0], { cmd: 'roll', f: all }, p => { if (opts.progress) opts.progress(0.6 + 0.4 * p); });
      const off = new Float64Array(N); for (let i = 0; i < N; i++) off[i] = -m.d[i]; // (the network's offsets are to the right)
      for (let i = 0; i < N; i++) if (!Number.isFinite(off[i])) throw new Error('not a number at ' + i);
      F1.Bonn.last = { id: tr.id, ms: Date.now() - t0, threads: P };
      return off;
    })();
    const limit = new Promise(res => setTimeout(() => res('timeout'), opts.timeout || 90000));
    // (a circuit nobody waits for any more: its workers stop at once, or every map rolled past in the generator
    // would keep the processor busy for the next one)
    let watch = 0;
    const left = new Promise(res => { if (opts.cancelled) watch = setInterval(() => { if (opts.cancelled()) res(null); }, 100); });
    return Promise.race([job, limit, left]).finally(() => clearInterval(watch)).then(r => {
      done();
      if (r === 'timeout') { console.warn('Bonn line: too slow, the usual start is used'); return null; }
      return r;
    }, err => { done(); console.warn('Bonn line failed, the usual start is used:', err && err.message || err); return null; });
  }
  // the start for the line search (offsets every STRIDE_LINE samples), or null
  function start(id, opts) {
    const tr = F1.Race && F1.Race.getTrack(id), st = (F1.LearnCore && F1.LearnCore.STRIDE_LINE) || 2;
    if (!tr) return Promise.resolve(null);
    return line(tr, opts).then(off => off ? Array.from({ length: Math.ceil(tr.N / st) }, (_, k) => off[k * st]) : null);
  }

  F1.Bonn = { eligible, use, mode, setMode, line, start, features, last: null };
})(typeof window !== 'undefined' ? window : globalThis);
