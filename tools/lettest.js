// A circuit that nothing uses any more must leave the memory: every default circuit is made, let go and looked for.
//   node tools/lettest.js [circuit id ...]      (no id: all the default circuits; about two minutes)
// Run it after a change to a generator's entry in the list of circuits (def in js/trackharbour.js, js/trackcity.js, js/trackopen.js)
// or to that list (js/trackgen3.js). The entries stay for the whole session; one that holds the circuit itself, as a function made
// beside it does, keeps the lap and its town with it, 2 to 8 MB each before anything is built on it.
process.env.GEN2 = '1';
try { require('os').setPriority(10); } catch (e) {} // (below normal: it runs beside the game and other work)
require('v8').setFlagsFromString('--expose-gc');
const collect = require('vm').runInNewContext('gc');
globalThis.window = globalThis; globalThis.self = globalThis;
const F1 = require('./load')(['util.js', 'tracks.js', 'car.js', 'damage.js', 'softbody.js', 'raceline.js', 'lines.js', 'limits.js', 'audio-space.js']), T = F1.Tracks, G3 = F1.TrackGen3;
const ids = process.argv.length > 2 ? process.argv.slice(2) : T.list().map(t => t.id).filter(id => /^gen2-/.test(id)), made = [], failed = [];
const make = id => { made.push([id, new WeakRef(G3.parseId(id) ? G3.trackById(id) : F1.TrackGen2.trackById(id))]); }; // (a function of its own, so that nothing here still holds the circuit)
// (a circuit asked for stays until the job that asked is over: hence the pauses)
const clear = async () => { for (let k = 0; k < 4; k++) { await new Promise(r => setTimeout(r, 30)); collect(); } };
(async () => {
  for (const id of ids) { try { make(id); } catch (e) { failed.push(id); console.log('not made', id, String(e.message).slice(0, 100)); } await clear(); }
  await clear();
  // (a lap that was driven does stay, js/race.js keeps the last few. The sound's map hangs on it, and must not hold the scenery it was
  // read from: that kept every circuit driven whole, 170 MB each)
  const heard = F1.AudioSpace ? await (async () => { const tr = G3.trackById(ids.find(id => G3.parseId(id)) || 'gen2-city-671-0-13-a0c0f1h1t2'), w = (() => { const W = { decor: [], trees: [] }; F1.AudioSpace.build(tr, W); return new WeakRef(W); })(); await clear(); return !!w.deref() || !tr.acoustic; })() : true;
  if (heard) console.log("KEPT the scenery, by the sound's map of its lap");
  const kept = made.filter(m => m[1].deref()).map(m => m[0]);
  for (const id of kept) console.log('KEPT', id);
  console.log(made.length, 'circuits made and let go,', kept.length, 'still in memory');
  const good = made.length > 0 && !kept.length && !failed.length && !heard; console.log(good ? 'ALL OK' : 'NOT OK'); process.exit(good ? 0 : 1);
})();
