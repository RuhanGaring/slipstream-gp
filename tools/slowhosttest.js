// A host whose race thread is too slow for the race, or stands still for a moment (js/net.js HostSpeed, docs/multiplayer.md):
// how far apart the two races really are by the steps driven, not by what the pages say, whether everybody is told, and how
// evenly the guest's race runs from picture to picture.
//   node tools/slowhosttest.js        (CASE=0.97: only the cases with that in their name; V=1: the guest's speed second by second)
const { say } = require('./nettest'), { REAL, time, Machine, Pair, pages, seeded } = require('./netpages');
const GREEN = 7600; // ms: the lights go out
const QUICK = 1.7; // ms a step on a computer that is quick enough
const LINKS = [['ping 40', 20, 3], ['ping 200, jitter 20', 100, 20]]; // [name, ms one way, jitter]
const PICTURES = [60, 25]; // a second

// ms a step at s after the lights: a computer that manages this share of real time between two moments
const slowed = (from, to, share) => s => (s >= from && s < to ? REAL / share : QUICK);
// the same with a good and a bad second in turn
const swinging = (from, to, good, bad) => s => (s >= from && s < to ? (s % 2 >= 1 ? bad : good) : QUICK);

// who: whose thread (0 the host's). cost: ms a step. stops: standstills [s, ms]. slow: from, to (s). picture: ms his pictures take then
// The limits, s: the races apart at any time (most) and from 8 s after the slowness began (then); how long the guest's race may
// stand (stand); what may be lost for good (lose). line: everybody is told. even: from 10 s after the beginning on, how far the
// guest's speed over a second may be from its mean (per cent). jerk: cm the way from picture to picture may change by; a race that
// crawls stops at once when the guest has to wait, which counts here too. full: how soon after the slowness his race is back at full speed.
// A thread that only stood still is no slow computer: he owes all of it, up to 4 s, and nobody's race may stand for it.
// known: limits this case misses, and by how much today; only a worse figure fails
const USUAL = { who: 0, stops: [], cost: () => QUICK, stand: 0, lose: 0.05, line: false, jerk: 2 };
const CASES = [
  { what: 'at 0.4 of time for 20 s', cost: slowed(20, 40, 0.4), slow: [20, 40], most: 1.6, then: 0.9, lose: 15, line: true, even: 6 },
  {
    what: 'at 0.4 of time for 20 s from the lights on', cost: slowed(0, 20, 0.4), slow: [0, 20], most: 1.6, then: 0.9, lose: 15, line: true,
    even: 6
  },
  {
    what: 'at 0.4 of time for 20 s, and a picture takes him 0.2 s', cost: slowed(20, 40, 0.4), picture: 200, slow: [20, 40], most: 1.9,
    then: 1.2, lose: 16, line: true, even: 8,
    known: { most: 2.5, then: 1.55, stand: 3.1, jerk: 23 } },
  { what: 'at 0.6 of time for 20 s', cost: slowed(20, 40, 0.6), slow: [20, 40], most: 1.6, then: 0.6, lose: 10, line: true, even: 5 },
  { what: 'at 0.9 of time for a minute', cost: slowed(10, 70, 0.9), slow: [10, 70], most: 0.8, then: 0.6, lose: 14, line: true, even: 6 },
  { what: 'at 0.97 of time for a minute', cost: slowed(10, 70, 0.97), slow: [10, 70], most: 0.8, then: 0.6, lose: 5, even: 6 },
  {
    what: 'good and at 0.5 of time in turn, a second each, for a minute', cost: swinging(10, 70, QUICK, REAL / 0.5), slow: [10, 70],
    most: 0.8, then: 0.8, even: 2
  },
  {
    what: 'just good enough and at 0.5 of time in turn, a second each, for a minute', cost: swinging(10, 70, REAL / 1.02, REAL / 0.5),
    slow: [10, 70], most: 1.6, then: 0.7, lose: 22, line: true, even: 10
  },
  {
    what: 'at 0.4 of time for 20 s, and it stands for 1.5 s in between', cost: slowed(20, 40, 0.4), stops: [[30, 1500]], slow: [20, 40],
    most: 1.9, then: 1.9, stand: 3, lose: 17, line: true, jerk: 3
  },
  { what: 'stands still for 2.8 s', stops: [[20, 2800]], slow: [20, 23], most: 2.9, stand: 0.1, jerk: 3 },
  {
    what: 'stands still for 2.8 s three times, 10 s between', stops: [[20, 2800], [33, 2800], [46, 2800]], slow: [20, 49], most: 2.9,
    then: 2.9, stand: 0.1, jerk: 3
  },
  { what: 'stands still for 3 s', stops: [[20, 3000]], slow: [20, 23], most: 3.1, stand: 0.1, full: 2.5, jerk: 3 },
  {
    what: 'stands still for 3 s five times, 1 s between', stops: [20, 24, 28, 32, 36].map(s => [s, 3000]), slow: [20, 39], most: 5, then: 5,
    stand: 1, lose: 6, full: 2.5, jerk: 5
  },
  {
    what: 'at 0.6 of time for 10 s, and stands still for 3 s at the end', cost: slowed(20, 30, 0.6), stops: [[30, 3000]], slow: [20, 33],
    most: 2.3, then: 2.3, stand: 3, lose: 9, line: true, full: 2.5, jerk: 3
  },
  { what: 'stands still for 0.9 s', stops: [[20, 900]], slow: [20, 21], most: 1.2, jerk: 3 },
  { what: 'quick all the time', slow: [20, 40], most: 0.2, then: 0.2, even: 1 },
  { what: 'at 0.4 of time for 20 s', who: 1, cost: slowed(20, 40, 0.4), slow: [20, 40] },
  { what: 'at 0.97 of time for a minute', who: 1, cost: slowed(10, 70, 0.97), slow: [10, 70] },
].map(c => ({ ...USUAL, ...c }));

const sinceGreen = ms => (ms - GREEN) / 1000; // s

// what the guest sees of it all
class Watcher {
  constructor(c) {
    this.c = c;
    this.most = this.then = this.end = this.fastest = this.jerk = this.back = this.stood = this.lined = this.full = 0;
    this.last = null;
    this.second = [];
    this.speeds = [];
    this.trace = [];
  }
  // apart: s between the two races; at: where the guest's race stands (steps); pictureMs: until its next picture
  see(s, apart, at, pictureMs, line) {
    const [from, to] = this.c.slow;
    this.most = Math.max(this.most, apart);
    if (s > from + 8 && s < to) this.then = Math.max(this.then, apart);
    if (s > to + 12) this.end = Math.max(this.end, apart);
    if (line) this.lined += pictureMs / 1000;
    if (this.last) this.step(s, at, time.ms - this.last.t);
    if (s > to && this.speed < 0.97) this.full = s - to;
    this.last = { t: time.ms, at, speed: this.speed };
    this.overSecond(s, at, apart);
  }
  // from one picture to the next. The change of speed as cm at 80 m/s and 60 pictures a second
  step(s, at, ms) {
    this.speed = (at - this.last.at) / ms / 0.24;
    this.back = Math.max(this.back, this.last.at - at);
    if (this.last.speed != null && s > 1)
      this.jerk = Math.max(this.jerk, Math.abs(this.speed - this.last.speed) * 8000 / 60 * Math.min(1, 16.67 / ms));
    if (this.speed < 0.05) this.stood += ms / 1000;
  }
  overSecond(s, at, apart) {
    const W = this.second, [from, to] = this.c.slow;
    W.push([time.ms, at]);
    while (W[0][0] < time.ms - 1000) W.shift();
    if (time.ms - W[0][0] <= 900 || s <= 1) return;
    const speed = (at - W[0][1]) / (time.ms - W[0][0]) / 0.24 * 100;
    this.fastest = Math.max(this.fastest, speed - 100);
    if (s > from + 10 && s < to) this.speeds.push(speed);
    if (Math.floor(s) > this.trace.length) this.trace.push(`${s.toFixed(0)}: ${speed.toFixed(0)}% ${apart.toFixed(2)}`);
  }
  mean() { return this.speeds.reduce((a, b) => a + b, 0) / (this.speeds.length || 1); }
  uneven() {
    const mean = this.mean();
    return Math.max(0, ...this.speeds.map(x => Math.abs(x - mean)));
  }
}

// a race of host and guest, picture by picture, until 25 s after the slowness
function drive(c, [, oneWay, jitter], pictures, Nets) {
  const rnd = seeded(), way = () => oneWay + Math.abs(rnd() + rnd() + rnd() - 1.5) * jitter;
  const machine = i => (i === c.who
    ? new Machine(Nets[i], i, ms => c.cost(sinceGreen(ms)), c.stops.map(([s, ms]) => [GREEN + s * 1000, ms]))
    : new Machine(Nets[i], i, () => QUICK));
  const host = machine(0), guest = machine(1), pair = new Pair(host, guest, way), seen = new Watcher(c);
  host.race.fit = guest.race.fit = true; // (the lights do not wait here: tools/lightstest.js)
  let start = null, off = 0; // the host's race against time (steps)
  while (sinceGreen(time.ms) < c.slow[1] + 25) {
    host.drawing = !!c.picture && sinceGreen(time.ms) >= c.slow[0] && sinceGreen(time.ms) < c.slow[1];
    pair.step(A => (A.drawing ? c.picture : 1000 / pictures) * (0.85 + rnd() * 0.3), (A, at, ms) => {
      A.race.race.green = A.next > GREEN;
      if (time.ms < GREEN) return;
      if (A === guest) {
        seen.see(sinceGreen(time.ms), Math.abs(guest.driven() - host.driven()) / 240, at, ms, guest.screen.line);
        return;
      }
      if (start == null) start = at - time.ms * 0.24;
      off = Math.max(off, Math.abs(at - time.ms * 0.24 - start));
    });
  }
  host.session.over = guest.session.over = true;
  return { host, guest, seen, off, lost: time.ms / 1000 - host.race.pos() / 240 };
}

const WRONG = 'WRONG: ', KNOWN = 'KNOWN MISS: ';
const check = (ok, text) => ({ mark: ok ? '' : WRONG, text });
const miss = (ok, value, known) => (ok ? '' : value <= known ? KNOWN : WRONG);
const under = (what, value, limit, unit, known) =>
  ({ mark: miss(value < limit, value, known), text: `${what} ${value.toFixed(2)} ${unit} (under ${limit})` });
const upTo = (what, value, limit, unit, known) =>
  ({ mark: miss(value <= limit, value, known), text: `${what} ${value.toFixed(2)} ${unit} (${limit} at most)` });
function verdict(c, { host, guest, seen, off, lost }) {
  const G = guest.screen, H = host.screen, waiting = G.messages.filter(m => /WAITING/.test(m.text)).map(m => sinceGreen(m.at));
  // (a guest's computer is slow: nothing may change for the others)
  if (c.who) return [
    under('the host\'s race against time', off, 1, 'steps off'),
    check(!H.messages.length && !G.changes, `nothing said about a slow host, ${G.messages.length} messages on the guest's own screen`)
  ];
  const gap = Math.min(99, ...waiting.slice(1).map((s, i) => s - waiting[i])), changes = c.line ? 2 : 0, known = c.known || {};
  return [
    under('the races apart', seen.most, c.most, 's', known.most),
    c.then && under('from 8 s on', seen.then, c.then, 's', known.then),
    under('from 12 s after it', seen.end, 0.2, 's'),
    under('the guest\'s race from picture to picture at 80 m/s', seen.jerk, c.jerk, 'cm', known.jerk),
    upTo('backwards', seen.back, 0, 'steps'),
    upTo('stood', seen.stood, c.stand, 's', known.stand),
    under('faster than time by', seen.fastest, 6, '%'),
    c.full && under('back at full speed after', seen.full, c.full, 's'),
    c.even && under(`at ${seen.mean().toFixed(1)} % of time from 10 s on, a second off that by`, seen.uneven(), c.even, '%'),
    under('lost for good', lost, c.lose, 's'),
    check(
      G.changes === changes && H.changes === changes && !G.line && !H.line,
      `the line up for ${seen.lined.toFixed(1)} s, ${G.changes} changes (${changes})`
    ),
    check(
      gap > 2.2 && (seen.stood < 0.7 || waiting.length > 0),
      `WAITING FOR THE HOST ${waiting.length} times` + (waiting.length > 1 ? `, ${gap.toFixed(1)} s between` : '')
    ),
  ].filter(Boolean);
}

const told = screen => screen.messages.map(m => `${sinceGreen(m.at).toFixed(1)} ${m.text}`).join('; ');
function run() {
  const Nets = pages(2);
  let failed = false, misses = 0;
  for (const link of LINKS) for (const c of CASES) for (const pictures of PICTURES) {
    if (process.env.CASE && !c.what.includes(process.env.CASE)) continue;
    time.ms = 0;
    const o = drive(c, link, pictures, Nets), checks = verdict(c, o), ok = checks.every(x => x.mark !== WRONG);
    if (!ok) failed = true;
    if (checks.some(x => x.mark === KNOWN)) misses++;
    say(ok, 'slow host', `${link[0]}, ${pictures} pictures a second, the ${c.who ? 'guest' : 'host'}'s thread ${c.what}: ${checks.map(
      x => x.mark + x.text
    ).join(', ')}`);
    if (process.env.V)
      console.log(`      host ${told(o.host.screen)}\n      guest ${told(o.guest.screen)}\n      ${o.seen.trace.join('  ')}`);
  }
  if (misses) console.log(`     ${misses} of these cases miss a limit as they are known to`);
  process.exit(failed ? 1 : 0);
}
run();
