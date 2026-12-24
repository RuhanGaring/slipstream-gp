// Multiplayer, what a room does beyond one race (docs/multiplayer.md): the vote for the next circuit, a rematch, and
// watching for whoever comes in while a race is on. Loaded with js/net.js when Multiplayer is opened, never before.
// Its messages are one kind of their own ('play', Net.plug in js/net.js): the host keeps the state of the room (ses.play)
// and tells it to all, a guest asks. What comes in is checked item by item against the two tables below, then judged
// where it is used. Names and circuits from outside go on the page with textContent only (js/netui.js).
(function (G) {
  'use strict';
  const F1 = G.F1, U = F1.U, Net = F1.Net, NS = F1.NetSim;
  if (!Net || !Net.plug) return;
  const { is, fits } = NS, now = () => performance.now(), OPT = f => is.or(is.nil, f);
  const P = {
    vote: 25,     // s, the vote for the next circuit
    voteBack: 12, // s it still lasts for whoever comes back from the race late
    voteMax: 70,  // s, never longer than this in all
    stay: 60,     // s on the race's results before the lobby comes by itself
    near: 60,     // steps: a watcher this close to the host's race has caught up with it
  };

  // ---------- what the messages look like ----------
  const TRACK = is.text(120, /^[\w.@:+-]{1,120}$/), NAME = is.text(200), N = is.int(0, 1e6), PLAYER = is.int(0, 99);
  const FROM_GUEST = {
    vote: is.row(is.any, N, is.int(0, 3)), // for choice k of vote n
    here: is.row(is.any, is.int(0, 255)),  // a watcher has caught up with race rn
  };
  const FROM_HOST = {
    // the room as it stands. on: a race is on; vote: number, choices, ms left, votes for each; told: how the last vote ended
    room: is.row(is.any, is.obj({ on: is.bit, vote: OPT(is.obj({ n: N, of: is.list(1, 4, is.row(TRACK, NAME)), ms: is.num(0, 2e5), got: is.list(1, 4, is.int(0, 99)) })), told: OPT(is.row(is.one('vote', 'host', 'again'), NAME)) })),
  };

  // ---------- a room's state ----------
  // (made when a session is first seen, on the host's machine and on a guest's)
  const fresh = () => ({ n: 0, on: 0, vote: null, told: null, again: false, auto: new Set(), R: null, at: 0 });
  const of = ses => ses.play || (ses.play = fresh());
  const clean = (t, n = 40) => NS.cleanName(t, n) || 'Circuit';
  function view(ses) {
    const q = of(ses), V = q.vote;
    return { on: ses.state === 'lobby' ? 0 : 1, vote: V ? { n: V.n, of: V.of, ms: Math.max(0, Math.round(V.end - now())), got: count(V) } : null, told: q.told };
  }
  const count = V => V.of.map((_, k) => [...V.got.values()].filter(v => v === k).length);
  // to everybody, five times a second at most
  function push(ses) {
    const q = of(ses); if (!ses.host || q.wait || ses.over) return; const left = 200 - (now() - q.at);
    if (left > 0) { q.wait = setTimeout(() => { q.wait = 0; push(ses); }, left); return; }
    q.at = now(); const m = ['room', view(ses)]; ses.tellAll('play', m); redraw(ses);
  }

  // ---------- the vote ----------
  // the same circuit again, and three others that everybody has: the game's own
  function choices(ses) {
    const T = F1.Tracks, L = (T.list ? T.list() : T.DEFS).filter(d => !d.imported && d.id !== ses.track.id && !(T.missing && T.missing(d.id))), out = [[ses.track.id, ses.track.name]];
    while (out.length < 4 && L.length) { const d = L.splice(Math.floor(Math.random() * L.length), 1)[0]; out.push([d.id, clean(d.name)]); }
    return out;
  }
  function open(ses) {
    const q = of(ses); q.told = null; q.vote = null;
    if (ses.host && ses.track && ses.players.size > 1) q.vote = { n: ++q.n, of: choices(ses), track: ses.track.n, t0: now(), end: now() + P.vote * 1000, got: new Map(), away: 0 };
    push(ses);
  }
  // a vote counts for whoever is in the room, and may be changed until the end
  function cast(ses, id, n, k) {
    const q = of(ses), V = q.vote; if (!V || V.n !== n || k >= V.of.length || !ses.players.has(id)) return;
    V.got.set(id, k); push(ses);
  }
  // most votes win; between equals the lot decides; nobody voted: the same again. Whoever voted counts as ready
  function decide(ses) {
    const q = of(ses), V = q.vote; if (!V) return; const c = count(V), top = Math.max(...c), best = top ? V.of.filter((_, k) => c[k] === top) : [V.of[0]], w = best[Math.floor(Math.random() * best.length)];
    q.auto = new Set(V.got.keys()); q.vote = null; q.told = ['vote', w[1]];
    if (w[0] !== ses.track.id) ses.pick(w[0]);
    push(ses);
  }
  // the host does not wait for the vote: the same circuit once more, or one of their own choice
  function overrule(ses, how) { const q = of(ses), V = q.vote; if (!V && how !== 'again') return; q.auto = new Set(V && how === 'again' ? V.got.keys() : []); q.vote = null; q.told = [how, ses.track.name]; push(ses); }

  // ---------- whoever comes in while a race is on ----------
  // As soon as their circuit is ready they get the race's own start message with watch in it, build the same race without a
  // car of their own and run it at full speed to where the host's stands. Only then are they sent anything of the race.
  function watchers(ses) {
    const R = ses.race, on = R && R.t0 && R.race && !R.race.done && !R.race.chequered;
    for (const p of ses.players.values()) {
      if (!p.d) continue;
      if (p.watching && p.watching === ses.rn && !p.away) { p.watching = 0; p.racing = false; if (R) R.mail({ drop: p.id }); continue; } // (back in the lobby: the race has forgotten them)
      if (p.watching && R && p.loaded && !p.sent) { p.sent = true; p.d.event(['go', ses.rn]); }
      if (!on || p.racing || p.away || p.watched === ses.rn || p.trk !== 'ok' || (p.prep | 0) < 100) continue;
      p.watching = p.watched = ses.rn; p.away = true; p.loaded = p.sent = false; p.d.event(['start', Object.assign({}, R.o, { watch: 1 })]); ses.tell();
    }
  }
  function here(ses, p, rn) { if (!ses.race || rn !== ses.rn || p.watching !== rn || p.racing) return; p.racing = true; ses.race.mail({ join: p.id }); }

  // ---------- one race of the session, on this machine ----------
  function frame(ses, q) {
    const R = q.R, race = R.race; if (!race || R.over) return;
    if (R.o.watch && !q.here) {
      // (what happened long ago is no news: no lights, no messages)
      race.events.length = 0;
      if (R.err != null && Math.abs(R.err) < P.near && R.steps > 0) { q.here = true; ses.toHost('play', ['here', R.o.rn]); if (F1.Hints) F1.Hints.busy(null); } else if (F1.Hints && !q.busy) { q.busy = true; F1.Hints.busy('Catching up with the race'); }
    }
  }
  function start(ses, o) {
    const q = of(ses), R = q.R = ses.race; q.here = q.busy = false; q.told = null; q.vote = null; q.auto.clear(); q.res = 0; push(ses);
    if (o.watch) R.wheel = () => {}; // (nobody's car to hand to the AI)
    const asked = R.asked; R.asked = function (n) { asked.call(R, n); frame(ses, q); };
  }
  function back(ses) {
    const q = of(ses), R = q.R, done = R && R.race && R.race.done; q.R = null; if (F1.Hints && q.busy && !q.here) F1.Hints.busy(null);
    if (!ses.host) return;
    // (still loading to watch a race that is over by now)
    for (const p of ses.players.values()) if (p.d && p.watching && !p.racing) { p.d.event(['late', ses.rn]); p.watching = 0; }
    ses.state = 'lobby';
    if (q.again) { q.again = false; overrule(ses, 'again'); } else if (done) open(ses); else push(ses);
  }

  // ---------- four times a second while there is a session ----------
  let timer = 0;
  function tick() {
    const ses = Net.session; if (!ses) { clearInterval(timer); timer = 0; return; }
    const q = of(ses), g = F1.Game, t = now();
    // (the results stay a minute, a replay as long as one likes; the others are waiting in the lobby)
    if (g && g.state === 'results' && g.net && g.net === ses.race && !g.net.go) { q.res += t - (q.resT || t); const left = Math.ceil(P.stay - q.res / 1000); if (left <= 0) g.net.lobby(); else NP.ui.leaving(left); }
    q.resT = t;
    if (!ses.host) return;
    const V = q.vote, L = ses.list();
    if (V && ses.state === 'lobby') {
      const away = L.filter(p => p.away).length; if (away < V.away) V.end = Math.min(V.t0 + P.voteMax * 1000, Math.max(V.end, t + P.voteBack * 1000)); if (away !== V.away) { V.away = away; push(ses); }
      if (L.length < 2) { q.vote = null; push(ses); } else if (!ses.track || ses.track.n !== V.track) overrule(ses, 'host'); else if (t > V.end || !away && L.every(p => V.got.has(p.id))) decide(ses);
    }
    // (a vote is a yes to the race: ready as soon as the circuit is)
    if (q.auto.size && !q.vote && ses.state === 'lobby') { let n = 0; for (const id of [...q.auto]) { const p = ses.players.get(id); if (!p || !p.d) { q.auto.delete(id); continue; } if (p.trk === 'ok' && !p.away) { p.ready = true; q.auto.delete(id); n++; } } if (n) ses.tell(); }
    watchers(ses);
  }

  // ---------- messages ----------
  function take(ses, m, p) {
    const q = of(ses);
    if (ses.host) {
      if (m[0] === 'vote') cast(ses, p.id, m[1], m[2]); else if (m[0] === 'here') here(ses, p, m[1]);
      return;
    }
    if (m[0] === 'room') {
      const r = m[1], V = r.vote, was = q.vote; q.on = r.on; q.told = r.told ? [r.told[0], clean(r.told[1])] : null;
      q.vote = V && V.got.length === V.of.length ? { n: V.n, of: V.of.map(o => [o[0], clean(o[1])]), end: now() + V.ms, sum: V.got.slice(), mine: was && was.n === V.n ? was.mine : null } : null;
      redraw(ses);
    }
  }
  Net.plug('play', {
    guest: m => fits(FROM_GUEST, m), host: m => fits(FROM_HOST, m), take, start, back,
    enter(ses, p) { ses.tellOne(p.id, 'play', ['room', view(ses)]); push(ses); },
    lost(ses, p) { const q = of(ses); q.auto.delete(p.id); if (q.vote) q.vote.got.delete(p.id); push(ses); },
    end(ses) { const q = of(ses); clearTimeout(q.wait); q.wait = 0; q.vote = null; if (F1.Hints && q.busy && !q.here) F1.Hints.busy(null); },
  });
  Net.late = !!NS.WATCH; // (a room stays open while a race is on, js/net.js opened, once js/netsim.js can run a race for somebody who only watches)
  Net.on(ses => { if (ses && !ses.over && !timer) timer = setInterval(tick, 250); });

  // ---------- the lobby's part of it (js/netui.js draws the rest) ----------
  const redraw = ses => { if (ses === Net.session) Net.changed(); };
  const sum = V => V.sum || count(V), left = V => Math.max(0, Math.ceil((V.end - now()) / 1000));
  const ui = {
    // what of the room's state the left panel shows, to tell whether it must be drawn anew
    sig: ses => { const q = of(ses), V = q.vote; return [q.on, q.told, V && [V.n, sum(V), ui.mine(ses)]]; },
    mine: ses => { const V = of(ses).vote; return !V ? null : ses.host ? (V.got.has(0) ? V.got.get(0) : null) : V.mine; },
    // c: { Z, left, s, h, para, sub, row, thumb, X } as js/netui.js has them
    top(c) {
      const { Z, s, h, para } = c, q = of(s), V = q.vote, to = c.left;
      if (!s.host && q.on) { para(to, 'A race is on. You watch it as soon as the circuit is ready here, and you drive in the next one.', 'nx-t nx-wait'); return; }
      if (q.told) para(to, { vote: `The vote went to ${q.told[1]}.`, host: `The host has chosen ${q.told[1]}.`, again: `A rematch on ${q.told[1]}.` }[q.told[0]], 'nx-t');
      if (!V) return;
      const box = h('div', 'np-vote'), t = h('h2', 'nx-h2 np-h', '<span></span><b class="np-left"></b>'); t.firstChild.textContent = 'Vote for the next circuit'; t.lastChild.textContent = left(V) + ' s'; box.appendChild(t);
      para(box, s.host ? 'You can also choose a circuit yourself below. That ends the vote.' : 'Your vote also says that you are ready. The host can still choose another circuit.');
      const grid = h('div', 'np-of'), mine = ui.mine(s), n = sum(V); box.appendChild(grid); to.appendChild(box);
      V.of.forEach((o, k) => {
        const e = c.row(Z, grid, 'v' + k, k ? o[1] : 'Same again', (k ? '' : o[1] + '. ') + (n[k] ? n[k] + (n[k] === 1 ? ' vote' : ' votes') : 'No votes yet'), () => { if (s.host) cast(s, 0, V.n, k); else { V.mine = k; s.toHost('play', ['vote', V.n, k]); redraw(s); } }, { cls: 'np-v' + (mine === k ? ' on' : '') });
        e.setAttribute('aria-pressed', mine === k); const m = F1.Premade && F1.Premade[o[0]], cv = h('canvas'); e.prepend(cv); if (m) requestAnimationFrame(() => { if (cv.isConnected) try { c.X.drawTrackMap(cv, m, { mono: true, w: 2.4, pad: 7, bare: true }); } catch (x) { /* no picture */ } });
      });
      if (s.host) c.row(Z, box, 'again', 'Rematch', 'The same circuit and rules, without waiting for the vote', () => overrule(s, 'again'));
      if (!ui.t) ui.t = setInterval(() => { const e = document.querySelector('.np-left'), w = Net.session && of(Net.session).vote; if (!e || !w) { clearInterval(ui.t); ui.t = 0; return; } const x = left(w) + ' s'; if (e.textContent !== x) e.textContent = x; }, 200);
    },
    // (on the results: how long until the lobby comes by itself)
    leaving(sec) { for (const e of document.querySelectorAll('#scr-results .res-actions *')) if (!e.firstElementChild && /^BACK TO THE LOBBY/.test(e.textContent)) { const t = `BACK TO THE LOBBY (${sec})`; if (e.textContent !== t) e.textContent = t; return; } },
  };
  // from the results: back to the lobby and the same race again
  const rematch = ses => { of(ses).again = true; if (F1.Game.net) F1.Game.net.lobby(); };
  const NP = F1.NetPlay = { P, of, cast, open, decide, overrule, rematch, tick, ui, FROM_GUEST, FROM_HOST };
  void U;
})(typeof window !== 'undefined' ? window : globalThis);
