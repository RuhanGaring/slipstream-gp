// How closely the AI holds the racing line when it has no reason to leave it. Sampled at 10 Hz
// (call sample() every 24 steps of 1/240 s) for every AI car that is racing on its own line:
// not attacking or sitting in a tow, not defending, not letting a faster car by, not going
// round a stopped car, not alongside another car, not off the grid (first 8 s), not in or
// heading for the pits, not in an incident. What is left is a car driving its line, alone or
// in a train behind others, as a real F1 car would. Straights and corners (line curvature
// over 1/300 m) are kept apart. Per car: the mean and 95th percentile of |d - line.off|;
// the summary averages those over the field.
//   const D = require('./linedev').create(race); ... D.sample(); ... D.summary()
const BIN = 0.02, NB = 500; // histogram up to 10 m, 2 cm steps
function create(race) {
  const tr = race.track, per = new Map();
  const free = c => {
    const b = c.brain;
    if (!b || c.finished || c.retired || c.inPit || c.incident || b.pit) return false;
    if (b.mode !== 'race' || b.yield || b.hazard || b.alongside || b.mergeLat != null) return false;
    return true;
  };
  function sample() {
    if (!race.green || race.time - race.startTime < 8) return;
    for (const c of race.cars) {
      if (!free(c)) continue;
      const i = c.loc.i, e = Math.abs(c.loc.d - tr.line.off[i]);
      const kind = Math.abs(tr.line.kap[i]) > 1 / 300 ? 1 : 0;
      let h = per.get(c);
      if (!h) per.set(c, (h = [new Uint32Array(NB), new Uint32Array(NB), [0, 0], [0, 0]]));
      h[kind][Math.min(NB - 1, Math.floor(e / BIN))]++;
      h[2 + kind][0] += e; h[2 + kind][1]++;
    }
  }
  const p95 = H => { let n = 0; for (const x of H) n += x; let a = 0; for (let k = 0; k < NB; k++) { a += H[k]; if (a >= 0.95 * n) return (k + 0.5) * BIN; } return NB * BIN; };
  // { str: {mean, p95}, cor: {mean, p95}, samples }: field averages of each car's own figures
  function summary() {
    const o = { str: { mean: 0, p95: 0, n: 0 }, cor: { mean: 0, p95: 0, n: 0 }, samples: 0 };
    for (const h of per.values()) {
      for (const [kind, key] of [[0, 'str'], [1, 'cor']]) {
        const [sum, n] = h[2 + kind];
        if (n < 20) continue;
        o[key].mean += sum / n; o[key].p95 += p95(h[kind]); o[key].n++;
        o.samples += n;
      }
    }
    for (const key of ['str', 'cor']) { const q = o[key]; if (q.n) { q.mean /= q.n; q.p95 /= q.n; } else q.mean = q.p95 = NaN; }
    return { strMean: o.str.mean, strP95: o.str.p95, corMean: o.cor.mean, corP95: o.cor.p95, lineSamples: o.samples };
  }
  return { sample, summary };
}
module.exports = { create };
