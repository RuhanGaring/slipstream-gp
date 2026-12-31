// Loads the game's DOM-free modules into Node for headless tests.
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const CORE = ['util.js', 'tracks.js', 'car.js', 'damage.js', 'softbody.js', 'raceline.js', 'ai.js', 'race.js'];
module.exports = function load(files = CORE) {
  files = files.flatMap(f => (f === 'ai.js' ? module.exports.aiFiles(path.join(__dirname, '..')) : [f]));
  // generated circuits ride along with the track module everywhere
  // (GEN2=1: the live generator as well, js/trackgen2.js, for runs on freshly generated gen2-* circuits)
  if (files.includes('tracks.js') && !files.includes('trackgen.js')) files = files.flatMap(f => (f === 'tracks.js' ? [f, 'trackgen.js'].concat(process.env.GEN2 ? ['trackgen2.js'] : [], ['trackgen2-fixed.js']) : [f]));
  // real circuits: the builder (each circuit's data is read when the circuit is first built, below)
  if (files.includes('tracks.js') && !files.includes('realtracks.js')) files = files.flatMap(f => (f === 'tracks.js' ? [f, 'realtracks.js', 'circuitkit.js', 'surround.js', 'surround-plan.js', 'circuits.js'].concat(process.env.GEN2 ? ['trackgen3.js', 'trackcity.js', 'trackharbour.js', 'trackopen.js', 'default-routes.js', 'defaults.js'] : []) : [f]));
  // (the default circuits, js/defaults.js, are generated ones: with the live generator, and with them what the AI learned of them)
  if (process.env.GEN2 && files.includes('limits.js') && !files.includes('default-lines.js')) files = files.flatMap(f => (f === 'limits.js' ? [f, 'default-lines.js'] : [f]));
  // (the second frozen generator, for the open premade circuits, wherever the first one goes)
  if (files.includes('trackgen2-fixed.js') && !files.includes('trackgen2-fixed2.js')) files = files.flatMap(f => (f === 'trackgen2-fixed.js' ? [f, 'trackgen2-fixed2.js'] : [f]));
  // (the stewards ride along with the race: js/race.js calls them)
  if (files.includes('race.js') && !files.includes('stewards.js')) files = files.flatMap(f => (f === 'race.js' ? ['stewards.js', f] : [f]));
  // the other classes of car ride along with the car (js/car-classes.js)
  if (files.includes('car.js') && !files.includes('car-classes.js')) {
    files = files.flatMap(f => (f === 'car.js' ? [f, 'car-classes.js'] : f));
  }
  // the measured braking and acceleration table rides along with the racing line (js/ggv.js)
  if (files.includes('raceline.js') && !files.includes('ggv.js')) files = files.flatMap(f => (f === 'raceline.js' ? ['ggv.js', f] : [f]));
  // (js/util.js yields through a MessageChannel when one exists; in Node its open port keeps the process
  // alive for ever after a test ends, so the rigs never exited. Hidden while loading: plain timers instead)
  const MC = globalThis.MessageChannel; globalThis.MessageChannel = undefined;
  for (const f of files) {
    const p = path.join(__dirname, '..', 'js', f);
    if (!fs.existsSync(p)) continue;
    vm.runInThisContext(fs.readFileSync(p, 'utf8'), { filename: p });
  }
  globalThis.MessageChannel = MC;
  // (a real circuit's data, js/real/<id>.js, 1 to 2 MB each: read when the circuit is first built, as the page
  // loads it when it is raced, so a tool that never builds one does not read them all)
  const RT = globalThis.F1 && globalThis.F1.RealTracks;
  // (with the real land round it, js/real/<id>_dem.js, where the circuit has it)
  if (RT) RT.loadSync = id => { for (const f of [id + '.js', id + '_dem.js']) { const p = path.join(__dirname, '..', 'js', 'real', f); if (fs.existsSync(p)) vm.runInThisContext(fs.readFileSync(p, 'utf8'), { filename: p }); } };
  // driving-technique overrides for tuning runs (tools/drivetune.js), workers included
  if (process.env.AIP && globalThis.F1 && globalThis.F1.AI) Object.assign(globalThis.F1.AI.P, JSON.parse(process.env.AIP));
  return globalThis.F1;
};

// The drivers are several files, js/ai-*.js and js/ai.js last. The page names them and their order; nobody else has to.
module.exports.aiFiles = root => {
  const page = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  return [...page.matchAll(/src="js\/(ai(?:-\w+)?\.js)/g)].map(match => match[1]);
};
