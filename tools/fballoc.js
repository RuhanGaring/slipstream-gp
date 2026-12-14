// Flashback snapshot garbage: bytes allocated per snapshot as a race takes them (one every 0.25 s of
// racing), and the time each takes. Run with a young generation big enough that no collection
// happens while measuring, so heap growth is what the snapshots allocated:
//   node --expose-gc --max-semi-space-size=1024 tools/fballoc.js [track]
const F1 = require('./load')(['util.js', 'tracks.js', 'car.js', 'damage.js', 'softbody.js', 'raceline.js', 'lines.js', 'limits.js', 'data.js', 'ai.js', 'race.js', 'flashback.js']);
const id = process.argv[2] || 'kestrel', DT = 1 / 240;
const race = F1.Race.create({ track: id, mode: 'sim', laps: 5, difficulty: 2, team: 0, driver: 0, grid: 10, field: 20, seed: 11, assists: { damage: 'full', abs: true, tc: 1, autoGear: true, steerAssist: 1 } });
race.autoPlayer = true;
const step = n => { for (let i = 0; i < n; i++) { F1.Race.step(race, DT); race.fx.length = 0; } };
step(240 * 40);
const ring = new F1.Flashback.Ring(race, { step: 0.25, span: 30 });
// warm up: fill the ring (30 s) so evictions happen as in a race
for (let i = 0; i < 130; i++) { step(60); ring.next = 0; ring.capture(); }
const N = 40, bytes = [], ms = [];
for (let i = 0; i < N; i++) {
  step(60); global.gc();
  const h0 = process.memoryUsage().heapUsed, a = process.hrtime.bigint();
  ring.next = 0; ring.capture();
  ms.push(Number(process.hrtime.bigint() - a) / 1e6);
  bytes.push(process.memoryUsage().heapUsed - h0);
}
const med = a => a.slice().sort((x, y) => x - y)[a.length >> 1];
console.log('snapshot: median ' + (med(bytes) / 1024).toFixed(1) + ' KB allocated, ' + med(ms).toFixed(3) + ' ms; at 4 a second ' + (med(bytes) * 4 / 1e6).toFixed(2) + ' MB/s');
