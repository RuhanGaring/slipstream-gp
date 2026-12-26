// Multiplayer: messages in one's own words (docs/multiplayer.md), beside the quick messages of js/netplay.js, which keeps
// the list of what was said and who is muted. A line goes to the host, and from there to everybody. js/networds.js decides
// what may be said, at the sender, at the host and at every receiver: a changed game at one end gets nothing past the others.
(function (G) {
  'use strict';
  const F1 = G.F1, Net = F1.Net, NP = F1.NetPlay, NS = F1.NetSim, W = F1.NetWords;
  if (!Net || !NP || !W) return;
  const { is, fits } = NS;
  const P = {
    most: 3,      // lines at once
    every: 4,     // s until there is one more
    slack: 1,     // lines more that the others let through: theirs is another clock, and the line was on its way
    same: 20,     // s before the same words may be said again
    tries: 3,     // lines with swearing in them that are refused, before one has to wait
    pause: 60,    // s of that wait
  };
  // what the writer is told, by why it was not sent. '' in place of a reason: it was
  const WHY = {
    empty: 'Write something first.',
    swear: 'Not sent: no swearing, please.',
    pause: 'Too many tries with swearing. You can write again in a minute.',
    link: 'Not sent: no links or addresses.',
    number: 'Not sent: no telephone numbers.',
    script: 'Not sent: the word check only knows the Latin alphabet.',
    same: 'You have just said that.',
    wait: 'Wait a moment: that is a lot of messages.',
    own: 'Chat is switched off in Settings, under Display.',
    off: 'Chat is switched off in open races at the moment.',
    muted: 'Your messages are off in open races at the moment. The page Open races says why.',
  };

  const now = () => performance.now();
  const LINE = is.text(2 * W.MAX); // (an emoji counts as two)
  const FROM_GUEST = { line: is.row(is.any, LINE) };
  const FROM_HOST = {
    line: is.row(is.any, is.int(0, 99), LINE), // (who, what)
    off: is.row(is.any, is.bit),               // the admins have switched it off for open races, or on again
  };
  // buckets: how fast each player speaks; last, lastT: the own last line; tried, until: swearing refused, and the wait for it;
  // off: the host's word on the admins' switch, told: what the host has said of it
  const fresh = () => ({ buckets: new Map(), last: '', lastT: -1e9, tried: 0, until: -1e9, off: 0, told: 0 });
  const of = ses => ses.chat || (ses.chat = fresh());

  function mayNow(ses, id, most) {
    const B = of(ses).buckets, t = now(), b = B.get(id) || B.set(id, { n: most, t }).get(id);
    b.n = Math.min(most, b.n + (t - b.t) / (P.every * 1000));
    b.t = t;
    if (b.n < 1) return false;
    b.n--;
    return true;
  }
  // as it would have left an unchanged game
  const proper = t => W.tidy(t) === t && !W.why(t);

  // ---------- whether there is a chat at all ----------
  const wanted = () => F1.Game.settings.chat !== false;
  const closed = ses => !!ses.pub && (of(ses).off === 1 || !!F1.NetMod && F1.NetMod.news().chat === false);
  // why this player cannot write now, '' when they can
  function shut(ses) {
    if (!wanted()) return 'own';
    if (closed(ses)) return 'off';
    return ses.pub && F1.NetMod && F1.NetMod.muted() ? 'muted' : '';
  }

  // ---------- saying and hearing ----------
  function refused(ses, why) {
    const q = of(ses);
    if (why !== 'swear' || ++q.tried < P.tries) return why;
    q.tried = 0;
    q.until = now() + P.pause * 1000;
    return 'pause';
  }
  // returns '' when it was sent, else the key of WHY
  function send(ses, text) {
    const q = of(ses), line = W.tidy(text), t = now(), no = shut(ses);
    if (no) return no;
    if (t < q.until) return 'pause';
    const why = W.why(line);
    if (why) return refused(ses, why);
    if (line.toLowerCase() === q.last && t - q.lastT < P.same * 1000) return 'same';
    if (!mayNow(ses, ses.me, P.most)) return 'wait';
    q.last = line.toLowerCase();
    q.lastT = t;
    if (ses.host) spread(ses, ses.me, line);
    else {
      ses.toHost('chat', ['line', line]);
      NP.heard(ses, ses.me, { text: line });
    }
    return '';
  }
  function spread(ses, id, line) {
    for (const p of ses.players.values()) if (p.d && p.id !== id) ses.tellOne(p.id, 'chat', ['line', id, line]);
    if (wanted()) NP.heard(ses, id, { text: line });
  }
  function take(ses, m, p) {
    if (m[0] === 'off') {
      of(ses).off = m[1];
      Net.changed();
      return;
    }
    const id = p ? p.id : m[1], line = p ? m[1] : m[2];
    if (id === ses.me || closed(ses) || !mayNow(ses, id, P.most + P.slack) || !proper(line)) return;
    if (p) spread(ses, id, line);
    else if (wanted()) NP.heard(ses, id, { text: line });
  }
  // the host's word on the admins' switch, to everybody (js/netmod.js asks the server)
  function tellOff(ses) {
    const off = closed(ses) ? 1 : 0;
    if (!ses.host || of(ses).told === off) return;
    of(ses).told = off;
    ses.tellAll('chat', ['off', off]);
    Net.changed();
  }

  Net.plug('chat', {
    guest: m => fits(FROM_GUEST, m),
    host: m => fits(FROM_HOST, m),
    take,
    enter(ses, p) { if (closed(ses)) ses.tellOne(p.id, 'chat', ['off', 1]); },
    lost(ses, p) { of(ses).buckets.delete(p.id); },
  });
  if (F1.NetMod) F1.NetMod.on(() => { if (Net.session) tellOff(Net.session); });

  F1.NetChat = { P, WHY, MAX: W.MAX, shut, send };
})(typeof window !== 'undefined' ? window : globalThis);
