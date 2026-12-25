// The rules a host can set (js/netset.js): what a set becomes, and short races with them on several machines over the made up
// network of tools/nettest.js. Every machine must have the same print of its race (js/netprint.js) and the same result.
//   node tools/settest.js [name ...]            (no name: clean, words, each)
//   node tools/settest.js random [from] [to]    (random sets by number, 0 to 299: a set that fails can be run again alone)
//   node tools/settest.js pairs [from] [to]     (few sets in which every two values that go together meet once. LIST=1: only lists them)
const fs = require('fs'), path = require('path'), vm = require('vm'), { F1, World, TRACK, table } = require('./nettest'), U = F1.U, S = JSON.stringify;
for (const f of ['netrules', 'netset', 'netprint', 'netsame']) vm.runInThisContext(fs.readFileSync(path.join(__dirname, '../js', f + '.js'), 'utf8'), { filename: f + '.js' });
const NS = F1.NetSet, P = F1.NetPrint, R = NS.RULES; let failed = 0; const say = (ok, name, text) => { if (!ok) failed++; console.log((ok ? 'ok   ' : 'FAIL ') + name.padEnd(12) + text); };
const src = fs.readFileSync(path.join(__dirname, '../js/netplay.js'), 'utf8'), one = (r, a) => a[Math.floor(r() * a.length)];
// (a kind's own rules in the race, the same lines js/netplay.js has)
const raceRules = (() => { const a = src.search(/^ {2}(const|function) rules\b/m), b = src.indexOf('\n', a); if (a < 0) throw new Error('js/netplay.js has no rules() any more'); return new Function('F1', src.slice(a, b) + '\nreturn rules;')(F1); })();
// any set at all, by the values there are
const any = r => { const s = {}; for (const k of NS.KEYS) if (r() < 0.7) s[k] = one(r, NS.SETS[k]); return s; };

const T = {};
T.clean = () => {
  const bad = [], r = U.rng(5); let n = 0, told = 0;
  const base = NS.clean({}), want = { kind: 'race', mode: 'arcade', laps: 3, field: 10, difficulty: 2, front: 'middle', weather: 'dry', safetyCar: 'off', damage: 'off', collisions: 'normal', tod: 'track', champ: 0, help: 'off', mins: 5, quali: 0, order: 'usual', same: 'off', time: 0, limits: 'normal', wear: 1, aids: 'all' }; for (const k in want) if (base[k] !== want[k]) bad.push(`the default of ${k} is ${base[k]}`);
  if (NS.clean({ mode: 'sim' }).damage !== 'on') bad.push('the default damage in simulation');
  for (const [a, b] of [[18, 18.5], [20, 19.5], [22, 21]]) if (NS.clean({ tod: a }).tod !== b) bad.push('an hour saved as ' + a);
  for (const v of [null, 1, 'x', [], { laps: '3' }, { laps: 4 }, { mode: 'toString' }, JSON.parse('{"__proto__":{"laps":50},"kind":"constructor"}'), { tod: 'constructor' }, { field: NaN }, { todRate: 60 }]) if (S(NS.clean(v)) !== S(base)) bad.push('nonsense gives another set: ' + S(v));
  for (; n < 4000; n++) {
    const a = NS.clean(any(r)), k = one(r, NS.KEYS), v = one(r, NS.SETS[k]), notes = [], b = NS.change(a, { [k]: v }, notes);
    if (S(NS.clean(a)) !== S(a) || S(NS.clean(b)) !== S(b)) bad.push('not the same when cleaned again'); for (const q of NS.KEYS) if (!NS.vals(q, b).includes(b[q])) bad.push(`${q} ${b[q]} does not go with ${S(b)}`);
    // whatever else changed stood at its usual value, or is told
    const ua = NS.usual(a), other = NS.KEYS.filter(q => q !== k && a[q] !== b[q] && a[q] !== ua[q]); told += notes.length; if (other.length > notes.length) bad.push(`${k} to ${v} changed ${other} without a word`); if (notes.some(t => !/^[A-Z].*\.$/.test(t) || /undefined|\u2014/.test(t))) bad.push('a note: ' + notes);
  }
  say(!bad.length, 'clean', bad.length ? [...new Set(bad)].slice(0, 6).join('; ') : `${n} changes to random sets: every set fits together, ${told} sentences for what had to follow; older and false sets load`);
};
T.words = () => {
  const bad = [], r = U.rng(9), seen = new Set(); for (let i = 0; i < 2000; i++) for (const x of NS.rows(NS.clean(any(r)))) { seen.add(x.key); for (const t of [x.name, x.word, ...x.words, x.say || 'x']) if (typeof t !== 'string' || !t || /undefined|null|\[object|\u2014|[A-Z]{4}/.test(t)) bad.push(`${x.key}: ${t}`); if (new Set(x.words).size !== x.words.length) bad.push(x.key + ' has two values with one word'); if (!x.vals.includes(x.value)) bad.push(x.key + ' is not among its values'); }
  for (const k of NS.KEYS) if (!seen.has(k)) bad.push(k + ' is never shown'); say(!bad.length, 'words', bad.length ? [...new Set(bad)].slice(0, 8).join('; ') : `${seen.size} rules, each value with a word of its own; ` + NS.rows(NS.clean({ mode: 'sim', weather: 'rain', laps: 5, damage: 'full', tod: 5.5 })).map(x => x.name + ' ' + x.word).join(', '));
};

// a race with this set on so many machines. Laps are cut to two, a time attack to forty seconds: the rules matter, not the length
function race(set, players, seed) {
  const s = NS.clean(set), n = Math.max(players, Math.min(s.field, s.kind === 'attack' ? players : 20)), all = []; F1.Data.TEAMS.forEach((t, i) => all.push([i, 0], [i, 1])); const cars = all.slice(0, n), who = {}, names = {}, codes = {};
  for (let i = 0; i < players; i++) { who[i] = i; names[i] = 'P' + i; codes[i] = 'PL' + 'ABCDEFGH'[i]; } if (s.kind === 'knockout') s.laps = Math.min(2, n - 1) || 1; else if (s.kind === 'attack') s.laps = 50; else if (s.laps > 2 && !(s.mandatory === 'on' && s.laps === 5)) s.laps = s.safetyCar === 'always' ? 3 : 2;
  const o = { rn: 1, cars, who, names, codes, grid: cars.map((_, i) => (i * 7 + seed) % n).filter((v, i, L) => L.indexOf(v) === i), hold: 1, seed: 1 + seed, track: TRACK, set: s }; for (let i = 0; i < n; i++) if (!o.grid.includes(i)) o.grid.push(i);
  const ru = raceRules(s); if (ru && ru.t) ru.t = 40; if (ru && ru.len) ru.len = 50;
  const w = new World({ players, field: n, net: { D: 40, J: 12, loss: 0.02 }, netSeed: seed + 2, fps: Array(8).fill(60), off: Array(8).fill(0), cfg: (m, c) => { for (const k of Object.keys(c)) delete c[k]; Object.assign(c, F1.NetSame.cfg(o, m, { track: TRACK, assists: { abs: true, tc: 1, absL: 7, tcL: 5, autoGear: true, steerAssist: 1, brakeHelp: 1, steerHelp: 1 } })); if (ru) c.net.rules = ru; if (s.kind === 'attack') c.net.ghost = true; } });
  const p = w.M.map(A => P.of(A.race)), d = p.map(q => P.differs(p[0], q)).filter(Boolean), bad = []; if (d.length) bad.push('prints differ: ' + d);
  w.run(W => W.M.every(A => A.race.done)); const tb = w.M.map(A => table(A.race)); if (w.timeout) bad.push('it does not end'); if (tb.some(t => t !== tb[0])) bad.push('results differ: ' + tb.join(' | ').slice(0, 400)); const no = w.M.reduce((k, A) => k + A.net.bad, 0); if (no) bad.push(no + ' messages refused');
  return { bad, w, s };
}
// what a rule must do in the race, seen on a guest's machine
const DOES = {
  safetyCar: (v, r) => (v === 'off' ? !r.sc || !r.sc.at : v === 'always' ? r.sc && r.sc.at > 0 : true), mandatory: (v, r) => r.mandatory === (v === 'on'), collisions: (v, r) => r.cfg.collisions === v, cloudLv: (v, r) => r.cfg.cloud === v, rainLv: (v, r) => Math.abs(r.wx.key[0][1] - v) < 1e-9,
  tod: (v, r) => (v === 'track' ? true : r.cfg.tod === v), damage: (v, r) => r.cfg.assists.damage === (v === 'full' ? 'full' : v === 'on'), crash: (v, r) => r.cfg.assists.crash === v, difficulty: (v, r) => r.diff.id === F1.Data.DIFFICULTY[v].id, mode: (v, r) => r.sim === (v === 'sim'), same: (v, r) => (new Set(r.cars.map(c => c.spec.mass)).size === 1) === (v === 'on'), limits: (v, r) => (r.cfg.limits || 3) === { normal: 3, strict: 1, off: -1 }[v], wear: (v, r) => r.cars.every(c => c.wearRate === v * 22 / 3),
  time: (v, r) => (v ? r.cars.every(c => c.lapTimes.length === 1) && r.cars[0].fuel > 20 : r.cars[0].lapTimes.length === 2), aids: (v, r) => { const a = r.player.assist; return !!a.brakeHelp === (v === 'all') && !!a.steerHelp === (v === 'all') && !!a.abs === (v !== 'none') && !!a.tc === (v !== 'none') && !!a.autoGear === (v !== 'none') && !!a.steerAssist === (v !== 'none'); },
};
T.each = () => {
  const L = []; for (const k of NS.KEYS) for (const v of NS.SETS[k]) { if (k === 'champ' || k === 'laps' && v > 3 || k === 'mins' && v > 3) continue; const s = Object.assign({ mode: 'sim', laps: 2, field: 4, weather: 'dry' }, k === 'cloudLv' ? { weather: 'cloudy' } : k === 'rainLv' ? { weather: 'rain' } : k === 'mandatory' ? { laps: 5 } : k === 'crash' ? { damage: 'full' } : k === 'safetyCar' ? { laps: 3 } : k === 'mins' ? { kind: 'attack' } : {}, { [k]: v }); L.push([k, v, s]); }
  const [i, n] = (process.env.SHARD || '0/1').split('/').map(Number), bad = []; let done = 0;
  L.forEach(([k, v, s], j) => { if (j % n !== i) return; let x; try { x = race(s, 2, j); } catch (e) { bad.push(`${k} ${v}: ${e.stack.split('\n').slice(0, 3).join(' ')}`); return; } done++; const r = x.w.M[1].race; if (DOES[k] && !DOES[k](v, r)) x.bad.push('it has no effect'); if (x.bad.length) bad.push(`${k} ${v}: ${x.bad.join(', ')}`); });
  say(!bad.length, 'each', bad.length ? bad.join('; ') : `${done} values of ${NS.KEYS.length} rules, each in a race of two machines: the same print and the same result`);
};
// Values to be paired: one for all that are the same to a race cut short, and not those that only a room knows (grid, championship,
// qualifying)
const PAIRED = {
  players: [2, 4, 8], kind: NS.SETS.kind, mode: NS.SETS.mode, laps: [1, 2, 5], time: [0, 10], field: [0, 4, 10, 20],
  difficulty: [5, 0, 2, 4], same: NS.SETS.same, help: NS.SETS.help,
  weather: NS.SETS.weather, cloudLv: [0.25, 1], rainLv: [0.2, 0.6, 1], tod: ['track', 5.5, 12, 0], safetyCar: NS.SETS.safetyCar,
  mandatory: NS.SETS.mandatory, limits: NS.SETS.limits, wear: NS.SETS.wear,
  aids: NS.SETS.aids, collisions: NS.SETS.collisions, damage: NS.SETS.damage, crash: NS.SETS.crash,
};
// a random set of these values and the pairs that count in it: a rule that is not shown changes nothing
function draw(r) {
  const wish = Object.fromEntries(Object.entries(PAIRED).map(([k, v]) => [k, one(r, v)])), set = NS.clean(wish);
  const players = set.kind === 'coop' ? 2 : wish.players,
    met = Object.keys(PAIRED).filter(k => k === 'players' || NS.shows(k, set)).map(k => `${k} ${k === 'players' ? players : set[k]}`),
    pairs = [];
  for (let i = 0; i < met.length; i++) for (let j = 0; j < i; j++) pairs.push(`${met[j]}, ${met[i]}`);
  return {
    set, players, pairs,
    cost: players * Math.max(players, set.kind === 'attack' ? 0 : set.field) * (set.mandatory === 'on' && set.laps === 5 ? 2.5 : 1)
  };
}
// Every pair that is there in many random sets, covered by few of them: always the set with the most new pairs next, a cheap one before a
// dear one
function pairSets() {
  const r = U.rng(77), pool = Array.from({ length: 8000 }, () => draw(r)), left = new Set(pool.flatMap(x => x.pairs)), all = left.size,
    sets = [];
  const worth = x => x.pairs.reduce((n, p) => n + left.has(p), 0) / x.cost ** 0.25;
  while (left.size) {
    let best = null, most = 0;
    for (const x of pool) {
      const gain = worth(x);
      if (gain > most) {
        most = gain;
        best = x;
      }
    }
    best.pairs.forEach(p => left.delete(p));
    sets.push(best);
  }
  return { sets, all };
}
const seconds = t0 => ((Date.now() - t0) / 1000).toFixed(0) + ' s';
// one set in a race, a line of its own when it fails or with V=1. Gives the set as it was raced
function attempt(name, i, set, players) {
  const t0 = Date.now();
  let x;
  try { x = race(set, players, i); } catch (e) { x = { bad: [e.stack.split('\n').slice(0, 3).join(' ')], s: NS.clean(set) }; }
  if (x.bad.length) say(false, name, `set ${i}, ${players} players: ${x.bad.join(', ')}  ${S(x.s)}`);
  else if (process.env.V) {
    const { cars, sc, time } = x.w.M[0].race;
    console.log(`     set ${i}: ${players} players, ${cars.length} cars, ${x.s.kind}, ${time.toFixed(0)} s of race, ${cars.reduce(
      (n, c) => n + (c.pitStops || 0), 0
    )} pit stops, safety car ${sc && sc.fired ? 'came' : 'did not come'}, ${cars.filter(c => c.retired).length} out, in ${seconds(t0)}`);
  }
  return x.s;
}
const range = last => [+process.argv[3] || 0, process.argv[4] == null ? last : Math.min(last, +process.argv[4])];
T.pairs = () => {
  const { sets, all } = pairSets(), [a, b] = range(sets.length - 1);
  if (process.env.LIST) {
    sets.forEach((x, i) => console.log(i, x.players, S(x.set)));
    return;
  }
  for (let i = a; i <= b; i++) attempt('pairs', i, sets[i].set, sets[i].players);
  say(!failed, 'pairs', `sets ${a} to ${b} of ${sets.length}, which hold all ${all} pairs of values: ${failed
    ? failed + ' wrong'
    : 'the same print and result on all machines, no message refused'}`);
};
T.random = () => {
  const [a, b] = range(299), count = {};
  for (let i = a; i <= b; i++) {
    const r = U.rng(1000 + i), s = any(r), players = s.kind === 'coop' ? 2 : 2 + (i % 7);
    if (i % 3) s.field = Math.min(s.field || 10, 10);
    for (const q of NS.rows(attempt('random', i, s, players))) if (q.other) count[q.key] = (count[q.key] || 0) + 1;
  }
  say(!failed, 'random', `${b - a + 1} random sets (${a} to ${b}), 2 to 8 players: ${failed
    ? failed + ' wrong'
    : 'the same print and result on all machines, no message refused'}; not the usual value: ${Object.entries(count).map(
      ([k, v]) => k + ' ' + v
    ).join(', ')}`);
};
const names = ['random', 'pairs'].includes(process.argv[2]) ? [process.argv[2]] : process.argv.slice(2);
for (const k of names.length ? names : ['clean', 'words', 'each']) {
  const t0 = Date.now();
  try { T[k](); } catch (e) { say(false, k, e.stack); }
  console.log(`      (${((Date.now() - t0) / 1000).toFixed(1)} s)`);
}
process.exitCode = failed ? 1 : 0;
