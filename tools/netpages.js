// Pages of js/net.js in one process, each with a race, on a made up clock: for what a page does with time while the race's thread
// is slow (tools/slowhosttest.js). The threads drive nothing, they only count steps and take their time.
const { F1, page } = require('./nettest'), U = F1.U;
const REAL = 1000 / 240; // ms a step: all there is
const time = { ms: 0 }; // what performance.now() says
let screen = null; // of the machine that is at work

// what one player is told
class Screen {
  constructor() {
    this.messages = [];
    this.line = null;
    this.changes = 0;
  }
  message(...texts) { this.messages.push({ at: time.ms, text: texts.filter(t => typeof t === 'string').join(', ') }); }
  busy(text) {
    this.message(text || 'line gone');
    this.line = text;
    this.changes++;
  }
}

// one player's page with its race. index: 0 the host. cost: ms a step at that time (ms); stops: standstills of the thread [when, ms]
class Machine {
  constructor(Net, index, cost, stops = []) {
    this.index = index;
    this.cost = cost;
    this.stops = stops.slice();
    this.screen = new Screen();
    this.session = Net.guest({ name: 'P' + index, team: index, driver: 0 });
    this.session.me = index || 1;
    this.session.launch({
      rn: 1, cars: [[0, 0], [1, 0]], who: { 0: 0, 1: 1 }, names: {}, grid: [0, 1], hold: 1, seed: 1, track: 'kestrel', set: this.session.set
    });
    this.race = this.session.race;
    // what the page told its race
    this.mail = [];
    this.link = { usable: true, dead: false, ms: 0, sent: 0, have: 0, net: m => this.mail.push(m) };
    Object.assign(this.race, { host: index === 0, link: this.link, t0: 1, last: 0 });
    this.race.race = { green: false, phase: 'lights', player: {}, net: { auto: false, wheel() {}, mail() {} } };
    // s of the race still to be asked for, as in js/game.js
    this.acc = 0;
    // when it draws its next picture
    this.next = 1 + index * 7;
    // steps driven, and asked for since
    this.done = 0;
    this.out = 0;
    // the request: when it began and ends, and what it takes
    this.from = 0;
    this.free = 0;
    this.ms = 0;
    // its page draws without a pause: an answer waits until the next picture
    this.drawing = false;
  }
  steps() { return Math.min(this.race.most(), Math.floor(this.acc * 240 + 1e-9)); }
  ask(n) {
    let stop = 0;
    while (this.stops.length && this.stops[0][0] <= time.ms) stop += this.stops.shift()[1];
    this.ms = this.takes(n) + stop;
    this.from = time.ms + stop;
    this.free = time.ms + this.ms;
    this.out = n;
    this.link.sent += n;
  }
  // ms for n steps, begun now
  takes(n) { return n * this.cost(time.ms); }
  answered() {
    this.done += this.out;
    this.out = 0;
    this.link.have = this.link.sent;
    this.link.ms = this.ms;
  }
  // the steps driven by now: those of the request come one after the other, after the standstill
  driven() { return this.done + Math.floor(this.out * U.clamp((time.ms - this.from) / Math.max(1e-6, this.free - this.from), 0, 1)); }
  request(n) {
    if (n) this.ask(n);
    this.acc -= n / 240;
    this.race.asked(n);
  }
  // the next steps as soon as the thread is done (js/game.js netMore)
  waits() { return !this.drawing && this.out > 0 && this.race.owing() && this.acc * 240 >= 1; }
  more() {
    screen = this.screen;
    this.answered();
    this.request(this.steps());
  }
  // a picture; gives where its race stands now (steps)
  picture() {
    screen = this.screen;
    this.acc += this.race.due(this.acc);
    const at = this.race.steps + this.acc * 240, free = time.ms >= this.free;
    if (free && this.out) this.answered();
    this.request(free ? this.steps() : 0);
    return at;
  }
}

// host and guest side by side, with what they send each other on the way for oneWay() ms. The guest asks for the time four times a second
class Pair {
  constructor(host, guest, oneWay) {
    this.host = host;
    this.guest = guest;
    this.oneWay = oneWay;
    this.post = [];
    this.asked = 0;
  }
  send(to, what) {
    this.post.push({ at: time.ms + this.oneWay(), to, what });
    this.post.sort((a, b) => a.at - b.at);
  }
  deliver(until) {
    while (this.post.length && this.post[0].at <= until) {
      const { at, to, what } = this.post.shift();
      time.ms = at;
      screen = to.screen;
      what();
    }
  }
  askTime() {
    const t = this.asked = time.ms;
    this.send(this.host, () => {
      const [, , pos, speed, told] = this.host.race.clockAnswer(t);
      this.send(this.guest, () => {
        this.guest.session.pong(t, pos, speed);
        this.guest.race.tellSlow(told === 1);
      });
    });
  }
  // one step on: pictureMs(machine) between two pictures; seen(machine, where its race stands, ms until its next picture) after each
  step(pictureMs, seen) {
    const { host, guest } = this, A = host.next <= guest.next ? host : guest;
    if (host.waits() && host.free < A.next) {
      this.deliver(host.free);
      time.ms = host.free;
      host.more();
      return;
    }
    this.deliver(A.next);
    time.ms = A.next;
    const ms = pictureMs(A);
    A.next += ms;
    seen(A, A.picture(), ms);
    if (A === guest && time.ms - this.asked > 240) this.askTime();
  }
}

// n pages of their own, on the made up clock and with what they need of the game around them
function pages(n) {
  const first = page(), all = [first];
  for (let i = 1; i < n; i++) {
    F1.Net = null;
    all.push(page());
  }
  F1.Net = first;
  Object.defineProperty(performance, 'now', { value: () => time.ms, configurable: true, writable: true });
  F1.SimWorker = { Link: {} };
  F1.HUD = { message: (...a) => screen.message(...a) };
  F1.Hints = { busy: text => screen.busy(text) };
  F1.Game = { state: 'menu', mobile: () => false, netBeat() {}, launchStop() {}, quitToMenu() {}, launchNet() {} };
  return all;
}
function seeded() {
  let seed = 7;
  return () => (seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296;
}

module.exports = { REAL, time, Machine, Pair, pages, seeded };
