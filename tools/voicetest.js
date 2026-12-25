// The engine voice (js/audio-engine-worklet.js) works its filters' settings out once a block of 128
// samples. This drives it beside a voice that works them out at every sample, as it did before, with
// the same driving and the same dice, and wants every sample the same, bit for bit.
//   node tools/voicetest.js
'use strict';
const fs = require('fs'), path = require('path');
const src = fs.readFileSync(path.join(__dirname, '../js/audio-engine-worklet.js'), 'utf8');

function voiceClass(sampleRate) {
  let Voice = null;
  new Function('sampleRate', 'currentTime', 'AudioWorkletProcessor', 'registerProcessor', src)(
    sampleRate, 0, class { constructor() { this.port = {}; } }, (n, c) => { Voice = c; });
  return Voice;
}
// the old formula, at every sample
function bySample(Voice, sampleRate) {
  return class extends Voice {
    bpSet(k, f, q) { return [f, q]; }
    bp(st, x, [f, q]) {
      const w = 6.283185307 * Math.min(f, sampleRate * 0.45) / sampleRate, al = Math.sin(w) / (2 * q), cw = Math.cos(w), a0 = 1 + al;
      const y = (al * x - al * st[1] + 2 * cw * st[2] - (1 - al) * st[3]) / a0;
      st[1] = st[0]; st[0] = x; st[3] = st[2]; st[2] = y;
      return y;
    }
  };
}
// 20 s: standing, up through the gears, flat out, lift, down through the gears, a corner, coasting
function driving(t) {
  const u = t - 1, g = Math.floor(u / 0.8) + 1, f = (u / 0.8) % 1;
  if (t < 1) return { rpm: 4000, thr: 0, gear: 1, speed: 0 };
  if (g <= 8) return { rpm: 8600 + 3300 * f, thr: 1, gear: g, speed: 9 * g + 9 * f, kers: 1 };
  if (t < 10) return { rpm: 11700, thr: 1, gear: 8, speed: 90, kers: 1 };
  if (t < 10.5) return { rpm: 11200, thr: 0, gear: 8, speed: 88 };
  if (t < 12.5) return { rpm: 11600 - 2600 * ((t * 2.5) % 1), thr: 0, gear: 8 - Math.floor((t - 10.5) * 2.5), speed: 85 - 22 * (t - 10.5), harv: 1 };
  if (t < 16) return { rpm: 7600 + 500 * (t - 12.5), thr: 0.45, gear: 3, speed: 42, dop: 0.9 };
  return { rpm: 9000 - 1200 * (t - 16), thr: 0, gear: 3, speed: 40 - 9 * (t - 16) };
}
let bad = 0;
for (const sr of [44100, 48000, 96000]) {
  const Voice = voiceClass(sr), Old = bySample(Voice, sr);
  for (const [what, o] of [['own car', { cheap: 0, view: 1 }], ['another car', { cheap: 1, view: 1 }], ['own car from outside', { cheap: 0, view: 0 }]]) {
    const pair = [Voice, Old].map(C => { const v = new C({ processorOptions: o }); v.seed = 12345; return v; }), out = [0, 1].map(() => new Float32Array(128));
    let gear = 1, shift = 0, most = 0, loud = 0;
    for (let k = 0; k * 128 < 20 * sr; k++) {
      const d = driving(k * 128 / sr), m = Object.assign({ kers: 0, harv: 0, dop: 1 }, d);
      if (d.gear !== gear) { shift++; m.shiftDir = d.gear > gear ? 1 : -1; gear = d.gear; }
      m.shift = shift;
      pair.forEach((v, i) => { v.port.onmessage({ data: m }); v.process([], [[out[i]]]); });
      for (let i = 0; i < 128; i++) { const e = Math.abs(out[0][i] - out[1][i]); if (!(e <= most)) most = e; loud = Math.max(loud, Math.abs(out[0][i])); }
    }
    const ok = most === 0 && loud > 0.05 && loud < 1;
    if (!ok) bad++;
    console.log((ok ? 'ok   ' : 'FAIL ') + what + ' at ' + sr + ' Hz: largest difference ' + most + ', loudest sample ' + loud.toFixed(3));
  }
}
console.log(bad ? bad + ' failed' : 'all the same');
process.exit(bad ? 1 : 0);
