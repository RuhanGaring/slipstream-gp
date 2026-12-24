// The time trial ghost beside the very lap it was made from, frame by frame as the game draws both: it must stay where the
// car is. Before 2026-12-24 it was drawn at the last step's time while the cars are drawn between two steps, from points
// taken up to a step late and joined by straight lines, and it jerked to and fro beside a car as fast as itself.
// usage: node tools/ghosttest.js [track]        some seconds
const F1 = require('./load')(['util.js', 'tracks.js', 'car.js', 'damage.js', 'softbody.js', 'raceline.js', 'lines.js', 'limits.js', 'data.js', 'ai.js', 'race.js']);
const id = process.argv[2] || 'monza', R = F1.Race, U = F1.U, DT = 1 / 240; let bad = 0;
globalThis.localStorage = globalThis.localStorage || { getItem: () => null, setItem() {} };
const race = R.create({ track: id, mode: 'tt', laps: 99, difficulty: 0, team: 3, driver: 0, field: 1, grid: 1, seed: 1, assists: { damage: 'off', abs: true, tc: 1, autoGear: true, steerAssist: 1 } });
race.autoPlayer = true; const c = race.player; let rec = null, lap = null;
for (let k = 0; k < 240 * 400 && !lap; k++) {
  const g0 = race.ghostRec, had = race.ghost; R.step(race, DT);
  if (race.ghost !== had) { lap = rec; break; }
  if (race.ghostRec !== g0 || !rec) rec = race.ghostRec ? { t0: race.ghostRec.t0, p: [], old: [] } : null;
  if (rec) { rec.p.push([race.time, c.x, c.y, c.h]); if (rec.old.length / 3 <= Math.floor((race.time - rec.t0) * 20)) rec.old.push(+c.x.toFixed(2), +c.y.toFixed(2), +c.h.toFixed(3)); }
}
if (!lap) { console.log('no lap driven'); process.exit(1); }
const was = (a, t) => { const k = Math.floor(t * 20), n = a.length / 3; if (k >= n - 1 || k < 0) return null; const f = t * 20 - k, i = k * 3, j = i + 3; return { x: a[i] + (a[j] - a[i]) * f, y: a[i + 1] + (a[j + 1] - a[i + 1]) * f, h: a[i + 2] + U.wrapAngle(a[j + 2] - a[i + 2]) * f }; };
const show = (name, hz, at, lim, far = 0.12) => {
  let T = DT * 2, seed = 7, off = 0, jerk = 0, side = 0, turn = 0, last = null, end = 0;
  while (T < (lap.p.length - 2) * DT) {
    const k = Math.floor(T / DT), a = T / DT - k, p = lap.p[k], q = lap.p[k + 1], x = p[1] + (q[1] - p[1]) * a, y = p[2] + (q[2] - p[2]) * a, h = p[3] + U.wrapAngle(q[3] - p[3]) * a;
    const g = at(q[0] - lap.p[0][0], (a - 1) * DT); end = T;
    if (g) { const dx = g.x - x, dy = g.y - y, u = dx * Math.cos(h) + dy * Math.sin(h), v = dy * Math.cos(h) - dx * Math.sin(h); off = Math.max(off, Math.abs(u)); side = Math.max(side, Math.abs(v)); turn = Math.max(turn, Math.abs(U.wrapAngle(g.h - h))); if (last != null) jerk = Math.max(jerk, Math.abs(u - last)); last = u; }
    seed = seed * 16807 % 2147483647; T += (1 + (seed / 2147483647 - 0.5) * 0.06) / hz; // (frames are never quite even)
  }
  const ok = !lim || (jerk < lim && off < far && side < 0.12); if (!ok) bad++;
  console.log((lim ? ok ? 'ok   ' : 'FAIL ' : '     ') + name.padEnd(22), hz + ' Hz', 'jumps between frames up to', (jerk * 100).toFixed(1), 'cm, off along', (off * 100).toFixed(1), 'cm, across', (side * 100).toFixed(1), 'cm, heading', (turn * 57.3).toFixed(2), 'deg');
};
console.log(id, 'lap', race.ghost.t.toFixed(3), 's,', race.ghost.pts.length / 3, 'points');
for (const hz of [60, 75, 144]) {
  show('before', hz, t => was(lap.old, t));
  show('new', hz, (t, ahead) => R.ghostAt(race.ghost, t + ahead), 0.03);
  const old = { t: 1, pts: lap.old }; show('new, an older ghost', hz, (t, ahead) => R.ghostAt(old, t + ahead), 0.12, 0.45); // (its points were up to a step late: that much behind, but evenly)
}
const L = race.track, g = R.ghostAt(race.ghost, race.ghost.t - 0.001), d = g ? F1.Tracks.locate(L, g.x, g.y).s : NaN, m = Math.min(d, L.L - d); if (!(m < 1.5)) bad++;
console.log(m < 1.5 ? 'ok   ' : 'FAIL ', 'at the end of its lap', m.toFixed(2), 'm from the line'); process.exitCode = bad ? 1 : 0;
