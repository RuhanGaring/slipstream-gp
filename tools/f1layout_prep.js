// Layout statistics of real F1 circuits (corners per km, city-block turns, hairpins, straights,
// sweeping curves, how grid-like and how elongated), measured with TrackGen2.layoutStats.
// Writes tools/data/f1_layout.json.
// usage: node tools/f1layout_prep.js GEOJSON   (bacinger/f1-circuits, MIT)
const fs = require('fs'), path = require('path');
const load = require('./load');
const F1 = load(['util.js', 'tracks.js', 'trackgen.js', 'trackgen2.js']);
const geo = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'));
const out = {};
for (const f of geo.features) {
  const c = f.geometry.coordinates, lat0 = c.reduce((s, p) => s + p[1], 0) / c.length, lon0 = c.reduce((s, p) => s + p[0], 0) / c.length;
  const kx = 111320 * Math.cos(lat0 * Math.PI / 180), ky = 110540;
  let xs = c.map(p => (p[0] - lon0) * kx), ys = c.map(p => -(p[1] - lat0) * ky);
  // drop the closing point when the line repeats its start
  if (Math.hypot(xs[0] - xs[xs.length - 1], ys[0] - ys[ys.length - 1]) < 1) { xs = xs.slice(0, -1); ys = ys.slice(0, -1); }
  const st = F1.TrackGen2.layoutStats(xs, ys);
  out[f.properties.id] = Object.assign({ name: f.properties.Name, spacing: Math.round(st.L / xs.length) }, Object.fromEntries(Object.entries(st).map(([k, v]) => [k, Math.round(v * 1000) / 1000])));
  const s = out[f.properties.id];
  console.log(`${f.properties.id.padEnd(8)} ${f.properties.Name.slice(0, 30).padEnd(30)} sp ${String(s.spacing).padStart(3)}  cpk ${s.cpk.toFixed(2)}  sq ${s.square.toFixed(2)}  hp ${s.hairpins}  longest ${Math.round(s.longest)}  long ${s.long}  sweep ${s.sweep.toFixed(2)}  bendy ${s.bendy.toFixed(2)}  grid ${s.grid.toFixed(2)}  aspect ${s.aspect.toFixed(2)}`);
}
fs.writeFileSync(path.join(__dirname, 'data', 'f1_layout.json'), JSON.stringify(out, null, 1));
