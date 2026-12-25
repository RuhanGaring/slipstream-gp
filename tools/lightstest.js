// The lights wait for slow computers (docs/multiplayer.md): they go on at the same step everywhere, however late the host's word
// comes, and the host gives it once every computer has kept up with the race for a second.
//   node tools/lightstest.js
const { World, say } = require('./nettest'), { time, Machine, Pair, pages } = require('./netpages');
let failed = false;
const check = (ok, text) => {
  if (!ok) failed = true;
  say(ok, 'lights', text);
};

const GRID = 481; // the first step at which the lights may begin in any race
const LEAD = 97; // the word names a step so far ahead
const SEQUENCE = 5 * 241 + 265; // steps from there to green: five lights, and the wait of this race
const WORDS = [ // told: the host's step when it hears that all keep up. late: s the word is under way to the third machine
  { what: 'told before they were due', told: 60 },
  { what: 'told after 3 s', told: 720 },
  { what: 'ping 300, 10 % lost', told: 720, net: { D: 150, J: 40, loss: 0.1 } },
  { what: 'the word 1 s late', told: 720, late: 1 },
  { what: '4 s late', told: 720, late: 4 },
  { what: '9 s late, when all have gone', told: 720, late: 9 },
];
// whole races: three machines, and somebody who comes to watch later
function word({ what, told, late = 0, net = { D: 20, J: 3, loss: 0 } }) {
  const w = new World({ players: 3, field: 6, net, netSeed: 5, lights: true, cfg: (m, c) => { c.net.wait = 1; } });
  const begun = [], green = [], greenStep = A => Math.round(A.race.startTime * 240);
  if (late) delay(w, 2, late);
  w.after = A => {
    if (A.m === 0 && A.step === told) A.net.mail({ lit: 1 });
    if (begun[A.m] == null && A.race.events.some(e => e.type === 'light')) begun[A.m] = A.step;
    if (A.race.green && green[A.m] == null) green[A.m] = greenStep(A);
  };
  w.run(W => W.t > 20 + late);
  if (!late) {
    const watcher = w.watcher(3);
    w.M[0].net.mail({ join: 3 });
    w.run(W => W.t > 22);
    green[3] = watcher.race.green ? greenStep(watcher) : null;
  }
  const first = Math.max(GRID, told + LEAD), refused = w.M.reduce((n, A) => n + A.net.bad, 0);
  const same = green.length === (late ? 3 : 4) && green.every(g => g === green[0]), due = Math.abs(green[0] - first - SEQUENCE) <= 6;
  check(
    same && due && !refused && begun[0] - 240 >= first - 2,
    `${what}: the first light ${(begun[0] / 240).toFixed(2)} s after the race's time began, all away at step ${green.join(', ')}${late
      ? ''
      : ' (the last came to watch later)'}; refused ${refused}`
  );
  w.close();
}
// the word is s longer under way to that machine, and all that follows it as well
function delay(w, machine, s) {
  const send = w.send.bind(w);
  w.send = (from, to, kind, data) => {
    send(from, to, kind, data);
    if (to !== machine || kind !== 'e' || data[0] !== 'lit') return;
    const last = w.q[w.q.length - 1];
    last.at += s;
    w.ord[`${from}>${to}`] = last.at;
  };
}

const quick = () => 1.5, slowAt = () => 5, slowFor8 = ms => (ms < 8000 ? 7 : 1.7); // ms a step
const COMPUTERS = [ // from, to: s after the race's time began, when the word has to come. leaves: s, the guest goes
  { what: 'both quick', cost: [quick, quick], from: 0.9, to: 1.6 },
  { what: 'the guest 7 ms a step for 8 s', cost: [quick, slowFor8], from: 9, to: 14 },
  { what: 'the host 7 ms a step for 8 s', cost: [slowFor8, quick], from: 9, to: 14 },
  { what: 'the guest always at 5 ms', cost: [quick, slowAt], from: 19.9, to: 20.3 },
  { what: 'the guest slow, and gone after 5 s', cost: [quick, slowAt], from: 4.9, to: 5.2, leaves: 5 },
  { what: 'the guest\'s window not to be seen', cost: [quick, slowAt], from: 0.9, to: 1.6, hidden: true },
];
const MINE = 'YOUR COMPUTER IS STILL BUSY', THEIRS = 'ANOTHER PLAYER\u2019S COMPUTER IS STILL BUSY';
// two pages: when does the host give the word?
function computers(c, Nets) {
  time.ms = 0;
  const [host, guest] = Nets.map((Net, i) => new Machine(Net, i, c.cost[i])), pair = new Pair(host, guest, () => 30), S = host.session;
  const seat = id => ({ id, racing: true, watching: 0, fit: false }), players = [seat(0), seat(1)];
  S.host = true;
  S.rn = 1;
  S.players.clear();
  players.forEach(p => S.players.set(p.id, p));
  guest.session.link = { event: m => { if (m[0] === 'fit') pair.send(host, () => {
    players[1].fit = true;
    S.lights();
  }); } };
  for (const A of [host, guest]) A.race.race.phase = 'grid';
  let word = null;
  while (time.ms < 26000 && word == null) {
    if (c.leaves && time.ms > c.leaves * 1000) {
      S.players.delete(1);
      guest.next = Infinity;
    }
    document.hidden = !!c.hidden && guest.next < host.next;
    pair.step(() => 16.7, A => { if (A === host) S.lights(); });
    if (host.mail.some(m => m.lit)) word = time.ms / 1000;
  }
  document.hidden = false;
  host.session.over = guest.session.over = true;
  const read = A => [...new Set(A.screen.messages.filter(m => /LIGHTS/.test(m.text)).map(m => m.text.split(', ').pop()))].join(' and ');
  const due = c.leaves ? null : c.to > 5.5 ? [host, guest].map((A, i) => (c.cost[i] === quick ? THEIRS : MINE)) : ['', ''];
  const said = !due || (read(host) === due[0] && read(guest) === due[1]);
  const given = word == null ? 'NEVER' : word.toFixed(2) + ' s';
  check(word >= c.from && word <= c.to && said, `${c.what}: the host gives the word ${given} after the race's time began `
    + `(${c.from} to ${c.to}), the host reads "${read(host)}", the guest "${read(guest)}"`);
}

WORDS.forEach(word);
const Nets = pages(2);
COMPUTERS.forEach(c => computers(c, Nets));
process.exit(failed ? 1 : 0);
