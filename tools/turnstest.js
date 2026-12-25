// A load that comes and goes (another program, a full computer; js/net.js WheelTurns): how often the AI takes the wheel, how long the
// player is without it, and what the picture does while the player has it. Steps cost much for a moment and little for the next, for
// 30 s, then the load is gone; or the race's thread stands still once.
//   node tools/turnstest.js
const { F1, say } = require('./nettest'), { time, Machine, Pair, pages } = require('./netpages');
// ms: the lights go out
const GREEN = 7600;
// ms; s
const END = GREEN + 60000, LOAD = 30;
// ms a step
const QUICK = 1.8;
const LOADS = { // slow, quick: ms a step, and for how long (s, from and to). still: the thread stands still for so long (s)
  'heavy, short': { slow: 8, slowFor: [0.3, 1.2], quick: 1.6, quickFor: [0.3, 1.2] },
  'heavy, long': { slow: 9, slowFor: [1, 3], quick: 1.6, quickFor: [1, 3] },
  'light': { slow: 5, slowFor: [0.5, 2], quick: QUICK, quickFor: [0.5, 2] },
  'halts': { slow: 160, slowFor: [0.02, 0.05], quick: QUICK, quickFor: [1, 5] },
  // (KNOWN, the last limit: such a guest owes more than the 4 s it may, and its clock is set once)
  'nearly always': { slow: 7, slowFor: [1, 3], quick: 2.2, quickFor: [0.3, 0.8], jump: 1200 },
  'the thread stands still for 3 s, once': { still: 3 },
  'for 6 s, once': { still: 6, jump: 1200 },
};
const between = (rnd, [from, to]) => from + rnd() * (to - from);

// ms a step at s after the lights
function costs(load, rnd) {
  if (load.still) return () => QUICK;
  const slow = [];
  for (let s = 0; s < LOAD;) {
    const from = s;
    s += between(rnd, load.slowFor);
    slow.push([from, s]);
    s += between(rnd, load.quickFor);
  }
  return s => (slow.some(([from, to]) => s >= from && s < to) ? load.slow : load.quick);
}
// (a load begins and ends in the middle of a request)
class Loaded extends Machine {
  takes(n) {
    let ms = 0;
    for (let k = 0; k < n; k++) ms += this.cost(time.ms + ms);
    return ms;
  }
}

// what the player on the busy computer goes through
class Player {
  constructor() {
    this.takes = this.away = this.longest = this.fastest = this.jump = this.level = this.owed = 0;
    this.shortest = this.slowest = Infinity;
    this.ai = false;
    this.tookT = 0;
    this.gaveT = null;
    this.half = [];
  }
  see(A, ms) {
    const t = time.ms, ai = A.race.catching;
    if (ai && !this.ai) {
      this.takes++;
      this.tookT = t;
      if (this.gaveT != null) this.shortest = Math.min(this.shortest, t - this.gaveT);
    }
    if (!ai && this.ai) this.gaveT = t;
    this.ai = ai;
    if (ai) {
      this.away += ms;
      this.longest = Math.max(this.longest, t - this.tookT);
    }
    if (A.acc > 0.1) this.level = t - GREEN;
    this.owed = Math.max(this.owed, A.acc);
    this.picture(ai, t, A.done);
  }
  // the speed of the picture over half a second in which the player had the wheel all along
  picture(ai, t, steps) {
    const H = this.half;
    if (ai) {
      H.length = 0;
      return;
    }
    H.push([t, steps]);
    while (H.length > 1 && H[1][0] <= t - 500) H.shift();
    if (t - H[0][0] <= 480) return;
    const speed = (steps - H[0][1]) / (t - H[0][0]) / 0.24;
    this.fastest = Math.max(this.fastest, speed);
    this.slowest = Math.min(this.slowest, speed);
  }
}

function drive(load, who, seed, Nets) {
  const rnd = F1.U.rng(seed * 77 + who), cost = costs(load, rnd), stops = load.still ? [[GREEN + 5000, load.still * 1000]] : [];
  time.ms = 0;
  const [host, guest] = Nets.map((Net, i) =>
    (i === who ? new Loaded(Net, i, ms => (ms < GREEN ? QUICK : cost((ms - GREEN) / 1000)), stops) : new Machine(Net, i, () => QUICK)));
  const pair = new Pair(host, guest, () => 30), busy = who ? guest : host, seen = new Player();
  let clock = null;
  // (the lights do not wait here: tools/lightstest.js)
  host.race.fit = guest.race.fit = true;
  while (time.ms < END) {
    pair.step(() => 14 + rnd() * 5, (A, at, ms) => {
      A.race.race.green = A.next > GREEN;
      if (time.ms < GREEN) return;
      if (A === busy) seen.see(A, ms);
      if (A !== guest) return;
      const off = A.race.pos() - time.ms * 0.24;
      if (clock != null) seen.jump = Math.max(seen.jump, Math.abs(off - clock)); // (against the time gone by, steps)
      clock = off;
    });
  }
  host.session.over = guest.session.over = true;
  return seen;
}

const Nets = pages(2);
let failed = false;
for (const [what, load] of Object.entries(LOADS)) for (const who of [0, 1]) {
  const all = [1, 2, 3, 4, 5].map(seed => drive(load, who, seed, Nets)), most = k => Math.max(...all.map(p => p[k])),
    least = k => Math.min(...all.map(p => p[k]));
  const longest = load.still ? load.still * 2.7 : 4.5, jump = load.jump || 8, s = ms => (ms / 1000).toFixed(1);
  const ok = most('takes') <= 4 && most('longest') <= longest * 1000 && least('shortest') >= 10000 && most('jump') < jump;
  if (!ok) failed = true;
  const between = least('shortest') === Infinity ? 'all the time after it' : `at least ${s(least('shortest'))} s between (10)`;
  say(ok, 'turns', `${what}, the ${who ? 'guest' : 'host'}: the AI took the wheel ${all.map(p => p.takes).join(', ')} times (4), `
    + `had it ${all.map(p => s(p.away)).join(', ')} s, at most ${s(most('longest'))} s at a time (${longest.toFixed(1)}), `
    + `the player had it ${between}; with the player at the wheel the picture ran at ${least('slowest').toFixed(2)} to `
    + `${most('fastest').toFixed(2)} of its speed; owed at most ${most('owed').toFixed(1)} s, level ${s(most('level'))} s after `
    + `the lights; the guest's clock ${most('jump').toFixed(1)} steps at once (${jump})`);
}
process.exit(failed ? 1 : 0);
