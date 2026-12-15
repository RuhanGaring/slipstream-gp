// The real circuits (js/realtracks.js), built and checked headless: no NaN in the geometry, the
// widths, walls, pit lane and grid where they should be, the racing line built; then, with RACE=<s>,
// an AI-only race of that many seconds on each.   usage: node tools/realcheck.js [id] [RACE=60]
const F1 = require('./load')(['util.js', 'tracks.js', 'car.js', 'damage.js', 'softbody.js', 'raceline.js', 'lines.js', 'limits.js', 'gripmodel.js', 'gripmodel-data.js', 'data.js', 'ai.js', 'race.js']);
const ids = process.argv[2] && process.argv[2] !== 'all' ? [process.argv[2]] : F1.Tracks.REAL.map(d => d.id);
const raceS = +(process.env.RACE || 0);
const pct = (a, p) => { const s = Array.from(a).sort((x, y) => x - y); return s[Math.min(s.length - 1, Math.floor(p * s.length))]; };
const bad = (name, a) => { for (let i = 0; i < a.length; i++) if (!Number.isFinite(a[i])) return name + '[' + i + ']=' + a[i]; return null; };
let fails = 0;
for (const id of ids) {
  const t0 = Date.now();
  let tr;
  try { tr = F1.Race.getTrack(id); } catch (e) { console.log(id, 'BUILD FAILED', e.stack); fails++; continue; }
  const tB = Date.now() - t0, S = F1.SURF;
  const probs = [];
  for (const [n, a] of [['x', tr.x], ['y', tr.y], ['z', tr.z], ['hwA', tr.hwA], ['barrL', tr.barr[0]], ['barrR', tr.barr[1]], ['runWL', tr.runW[0]], ['runWR', tr.runW[1]], ['bank', tr.bank], ['line.off', tr.line.off]]) { const b = bad(n, a); if (b) probs.push(b); }
  for (let i = 0; i < tr.N; i++) for (let s = 0; s < 2; s++) if (tr.barr[s][i] < tr.hwA[i] + 0.25) { probs.push('wall inside the road at ' + i); i = tr.N; break; }
  for (const g of tr.grid) if (!Number.isFinite(g.s) || !Number.isFinite(g.d) || Math.abs(g.d) > tr.hwA[Math.floor(g.s / tr.ds) % tr.N]) probs.push('grid slot off the road ' + JSON.stringify(g));
  const p = tr.pit;
  for (const k of ['sIn', 'sOut', 'limitIn', 'limitOut', 'len']) if (!Number.isFinite(p[k])) probs.push('pit.' + k + ' ' + p[k]);
  for (const b of p.boxS) { const i = Math.floor(b / tr.ds) % tr.N; if (isNaN(p.off[i])) probs.push('pit box off the lane at s=' + b.toFixed(0)); }
  let pitN = 0; for (let i = 0; i < tr.N; i++) if (!isNaN(p.off[i])) pitN++;
  // the racing line inside the road (and its kerbs)
  let outL = 0; for (let i = 0; i < tr.N; i++) if (Math.abs(tr.line.off[i]) > tr.hwA[i] + tr.kerbW + 0.3) outL++;
  if (outL) probs.push('line off the road at ' + outL + ' samples');
  const kerbs = (tr.kerbL.reduce((a, b) => a + b, 0) + tr.kerbR.reduce((a, b) => a + b, 0)) / (2 * tr.N);
  const runK = {}; for (let s = 0; s < 2; s++) for (let i = 0; i < tr.N; i++) { const k = ['asph', 'kerb', 'tarmac', 'grass', 'gravel', 'pit', 'wall'][tr.runT[s][i]]; runK[k] = (runK[k] || 0) + 1; }
  for (const k in runK) runK[k] = Math.round(runK[k] / (2 * tr.N) * 100) + '%';
  let zr = [1e9, -1e9]; for (const v of tr.z) { zr[0] = Math.min(zr[0], v); zr[1] = Math.max(zr[1], v); }
  // the ground beside the road meets it: groundAt 1 m past the edge against the road's own height
  let gmax = 0; for (let i = 0; i < tr.N; i += 7) for (const sg of [-1, 1]) { const d = sg * (tr.hwA[i] + 1); const g = F1.Tracks.groundAt(tr, tr.x[i] + tr.nx[i] * d, tr.y[i] + tr.ny[i] * d), r = F1.Tracks.surfZ(tr, i, d); gmax = Math.max(gmax, Math.abs(g - r)); }
  console.log(`${id.padEnd(12)} ${tr.real ? 'survey' : 'centre'} N ${tr.N} L ${(tr.L / 1000).toFixed(3)} km, ${tr.apexes.length} corners, ${tr.drs.length} zones, built ${tB} ms`);
  console.log(`  width ${(2 * pct(tr.hwA, 0.1)).toFixed(1)} / ${(2 * pct(tr.hwA, 0.5)).toFixed(1)} / ${(2 * pct(tr.hwA, 0.9)).toFixed(1)} m, kerbs ${(kerbs * 100).toFixed(0)}% of the edges (${tr.kerbW.toFixed(2)} m), walls ${pct(tr.barr[0], 0.5).toFixed(1)}/${pct(tr.barr[1], 0.5).toFixed(1)} m, run-off ${JSON.stringify(runK)}`);
  console.log(`  height ${zr[0].toFixed(1)}..${zr[1].toFixed(1)} m, pit side ${p.side} lane ${pitN * tr.ds | 0} m, boxes ${p.boxS.length}, ground vs road ${gmax.toFixed(2)} m, line ${tr.line.lapTime ? tr.line.lapTime.toFixed(1) + ' s' : 'ok'}`);
  if (probs.length) { fails++; console.log('  PROBLEMS: ' + probs.slice(0, 8).join('; ')); }
  if (raceS) {
    const race = F1.Race.create({ track: id, mode: 'sim', laps: 50, difficulty: 3, team: 0, driver: 0, grid: 10, field: 20, seed: 7, assists: {} });
    race.autoPlayer = true;
    let wall = 0, hits = 0, rec = 0, err = null;
    const r0 = race.recover; race.recover = c => { rec++; r0(c); };
    const T = race.time + raceS + 8;
    try {
      while (race.time < T) {
        F1.Race.step(race, 1 / 240);
        for (const f of race.fx) { if (f.type === 'wall' && f.power > 4) wall++; if (f.type === 'car' && f.power > 3) hits++; }
        race.fx.length = 0;
        for (const c of race.cars) if (!Number.isFinite(c.x) || !Number.isFinite(c.y)) throw new Error('car position NaN ' + c.driver.code);
      }
    } catch (e) { err = e; }
    const lead = race.cars.slice().sort((a, b) => b.lap - a.lap || b.loc.s - a.loc.s)[0];
    const best = Math.min(...race.cars.flatMap(c => c.lapTimes || []).filter(t => t > 0));
    console.log(`  race ${raceS} s: ${err ? 'ERROR ' + err.message : 'ok'}, leader lap ${lead.lap} at ${(lead.loc.s / 1000).toFixed(2)} km, best lap ${Number.isFinite(best) ? best.toFixed(2) + ' s' : '-'}, walls ${wall}, contacts ${hits}, recoveries ${rec}`);
    if (err) fails++;
  }
}
process.exitCode = fails ? 1 : 0;
