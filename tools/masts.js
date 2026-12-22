// Where the floodlight towers and the street lamps of the light map stand (js/render3d.js floodBuild), checked by numbers:
//   node tools/masts.js                  the circuits of the game
//   GEN2=1 node tools/masts.js 1-60      the generator's cities of these seeds as well
//   SRC=path/to/render3d.js              another version of the file
// The code that places them is cut out of the file, so it is the one in use. A mast inside the walls of its own stretch, or
// of any other part of the lap, is an error; so is one nearer than 0.15 m to the wall's middle.
const fs = require('fs'), path = require('path');
const F1 = require('./load')(['util.js', 'tracks.js', 'car.js', 'raceline.js', 'data.js', 'ai.js', 'race.js']), { U, Tracks } = F1;
const src = fs.readFileSync(process.env.SRC || path.join(__dirname, '..', 'js', 'render3d.js'), 'utf8').replace(/\r/g, '');
const a = src.indexOf('    const pts = [], step = Math.max(1, Math.round((city'), b = src.indexOf('    const n = pts.length, grp', a);
if (a < 0 || b < 0) throw new Error('the placing code was not found in render3d.js');
F1.R3Tunnel = F1.R3Tunnel || { inside: () => false };
const place = new Function('tr', 'city', 'state', 'U', 'F1', 'Tracks', src.slice(a, b) + 'return pts;');
function check(name, tr) {
  const city = !!(tr.gen2 && tr.gen2.city), pts = place(tr, city, { tvCams: [] }, U, F1, Tracks);
  let bad = 0, own = 1e9, worst = null; const G = [];
  for (const [x, z] of pts) {
    let m = 1e9; // (the least distance outside a wall, over every stretch the mast stands square to)
    for (let j = 0; j < tr.N; j++) {
      const dx = x - tr.x[j], dz = z - tr.y[j]; if (dx * dx + dz * dz > 14400 || Math.abs(dx * tr.tx[j] + dz * tr.ty[j]) > 0.8 * tr.ds) continue;
      const dl = dx * tr.nx[j] + dz * tr.ny[j], w = Math.abs(dl) - tr.barr[dl > 0 ? 1 : 0][j]; if (w < m) m = w;
    }
    G.push(m); if (m < 0.6) { bad++; if (m < own) { own = m; worst = [x.toFixed(0), z.toFixed(0)]; } }
  }
  // the longest stretch without a mast on either side
  const at = pts.map(([, , cx, cz]) => { let k = 0, d = 1e9; for (let i = 0; i < tr.N; i++) { const q = (tr.x[i] - cx) ** 2 + (tr.y[i] - cz) ** 2; if (q < d) { d = q; k = i; } } return k * tr.ds; }).sort((p, q) => p - q);
  let gap = 0; at.forEach((s, i) => { const n = at[(i + 1) % at.length] + (i + 1 === at.length ? tr.L : 0); gap = Math.max(gap, n - s); });
  G.sort((p, q) => p - q);
  console.log(name.padEnd(20), city ? 'city' : 'open', String(pts.length).padStart(4), 'masts', String(bad).padStart(4), 'inside the walls', bad ? 'worst ' + own.toFixed(2) + ' m at ' + worst : '', 'nearest', G.length ? G[0].toFixed(2) : '-', 'median', G.length ? G[G.length >> 1].toFixed(2) : '-', 'longest gap', gap.toFixed(0));
  return [pts.length, bad];
}
let n = 0, bad = 0, laps = 0; const add = r => { n += r[0]; bad += r[1]; if (r[1]) laps++; };
for (const d of Tracks.DEFS) try { add(check(d.id, F1.Race.getTrack(d.id))); } catch (e) { console.log(d.id, 'not built:', e.message); }
for (const s of process.argv.slice(2)) { const [p, q] = s.split('-').map(Number); for (let i = p; i <= (q || p); i++) try { add(check('gen2-city-' + i, F1.TrackGen2.make(i, 'city').tr)); } catch (e) { console.log('city', i, 'not built:', e.message.slice(0, 80)); } }
console.log(n + ' masts, ' + bad + ' inside the walls, on ' + laps + ' circuits');
process.exit(bad ? 1 : 0);
