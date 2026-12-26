// The looks of what a multiplayer room does between and beside its races (js/netplay.js has the workings, css/netplay.css
// the styles). F1.NetPlayUI: the lobby's vote, messages, standings and last race, drawn with js/netui.js's own parts (K);
// and NP.view: what lies over the race's picture, the messages and the watcher's bar.
(function (G) {
  'use strict';
  const F1 = G.F1, U = F1.U, Net = F1.Net, NP = F1.NetPlay, Chat = F1.NetChat, Skin = F1.Skin;
  if (!NP || !Net) return;
  const now = () => performance.now(), time = t => (t > 0 ? U.fmtTime(t) : 'No time'), many = (n, one, more) => `${n} ${n === 1 ? one : more || one + 's'}`;

  // ---------- the vote ----------
  // Four circuits in the circuit's place. Everybody's number stands on the one they are for, and drives over when they change
  function vote(K, s, R) {
    const { E, it, map, chip } = K, V = R.vote, who = new Map(s.list().map(q => [q.id, q])), top = Math.max(1, ...V.of.map(o => o.by.length)), left = Math.ceil(V.ms / 1000);
    return E('section', 'mp-what mp-vote', { key: 'vote' },
      E('div', 'mp-vh', { key: 'vh' }, E('h2', '', 'Vote for the next circuit'), E('b', 'mp-left' + (left <= 5 ? ' last' : ''), { 'data-left': 1, 'aria-label': 'Seconds left' }, String(left))),
      V.of.map((o, k) => it(E('div', 'mp-v' + (V.mine === k ? ' on' : '') + (o.by.length === top ? ' first' : ''), { key: 'v' + k, 'aria-pressed': V.mine === k, vars: { '--n': o.by.length / Math.max(1, who.size) } }, map(o.id, 'small'),
        E('div', 'mp-vt', E('b', '', o.name), E('small', '', k ? '' : 'Same again')), E('div', 'mp-chips', o.by.map(id => who.get(id)).filter(Boolean).map(q => chip(q, 'c' + q.id)))), 'v' + k, () => NP.vote(s, k))),
      E('div', 'mp-row', { key: 'vr' }, s.host ? [K.btn('again', 'Rematch now', () => NP.overrule(s, 'again')), K.btn('pickown', 'Choose another', () => { K.V.at = 'circuits'; K.draw(); })] : K.p('mp-small', 'Your vote also makes you ready.')));
  }

  // ---------- messages ----------
  const LOBBY = [0, 1, 2, 3, 6, 7], LINES = 30; // the quick messages a lobby has a use for; lines of the talk on show
  const agoOf = t => { const m = Math.floor((now() - t) / 60000); return m < 1 ? 'Now' : m + ' min'; };
  function talk(K, s) {
    return part(K, 'mp-talk', 'talk', spoken(K, s), K.muted(s) ? silenced(K) : phrases(K, s), listeners(K, s));
  }
  const part = (K, cls, key, ...kids) => K.E('div', cls, { key }, ...kids);
  // what has been said, the newest last
  function spoken(K, s) {
    const { E, team } = K, L = NP.saidLog(s).slice(-LINES), who = new Map(s.list().map(q => [q.id, q]));
    const line = m => {
      const q = who.get(m.id);
      return E('div', 'mp-m' + (m.id === s.me ? ' me' : '') + (m.text ? ' own' : ''), { key: 'm' + m.t, vars: q ? team(q.team) : {} },
        E('b', '', q ? q.name : 'Somebody'), E('span', '', NP.wordsOf(m)), E('small', '', agoOf(m.t)));
    };
    return E('div', 'mp-log', { key: 'log', role: 'log' }, L.length ? L.map(line) : E('p', 'mp-lead', { key: 'none' }, 'Nobody has said anything yet.'));
  }
  const silenced = K => part(K, 'mp-phr', 'phr', K.E('h3', '', 'Say something'), K.E('p', '', 'Your messages are off in open races at the moment. The page Open races says why.'));
  function phrases(K, s) {
    const { E, it, V } = K, slow = now() - (V.wait || -9e9) < 2400;
    const quick = k => it(E('div', 'mp-ph', { key: 'say' + k }, E('b', '', NP.SAY[k])), 'say' + k, () => {
      if (NP.say(s, k)) return;
      V.wait = now();
      K.draw();
      setTimeout(K.draw, 2500);
    });
    return part(K, 'mp-phr', 'phr', E('h3', '', 'Say something'), Chat && ownWords(K, s), LOBBY.map(quick),
      slow && E('p', 'mp-small mp-err', { key: 'slow', role: 'status' }, Chat ? Chat.WHY.wait : 'Wait a moment.'));
  }
  // The box for one's own words, and why the last line was not sent (V.line: what is in the box, V.unsent: the reason)
  function ownWords(K, s) {
    const { E, V } = K, off = Chat.shut(s);
    if (off) return E('p', 'mp-small', { key: 'own' }, Chat.WHY[off]);
    const send = (text, box) => {
      const why = Chat.send(s, text);
      V.unsent = why && why !== 'empty' ? Chat.WHY[why] : '';
      if (!why) V.line = '';
      if (!why && box) box.value = '';
      if (why === 'empty' && box) box.blur();
      K.draw();
    };
    const box = K.field('line', 'In your own words', V.line || '', { max: Chat.MAX, input: v => { V.line = v; }, enter: send });
    return part(K, 'mp-own', 'own', box, K.btn('sendline', 'Send', () => send(V.line || '')), V.unsent && E('p', 'mp-small mp-err', { key: 'unsent', role: 'status' }, V.unsent));
  }
  function listeners(K, s) {
    const { E, it, team } = K, others = s.list().filter(q => q.id !== s.me);
    const row = q => {
      const off = NP.muted(s, q.id);
      return it(E('div', 'mp-mu' + (off ? ' off' : ''), { vars: team(q.team), 'aria-pressed': off }, E('i'), E('b', '', q.name), E('span', '', off ? 'Muted' : 'On')), 'mu' + q.id, () => {
        NP.mute(s, q.id);
        K.draw();
      });
    };
    return part(K, 'mp-mutes', 'mutes', E('h3', '', 'Who you hear'), others.map(row));
  }

  // ---------- the standings ----------
  // places gained or lost since the last round: a word for the ear, an arrow for the eye
  const moved = (K, n) => K.E('span', 'mp-mv' + (n > 0 ? ' up' : n < 0 ? ' dn' : ''), { 'aria-label': n > 0 ? many(n, 'place') + ' gained' : n < 0 ? many(-n, 'place') + ' lost' : 'Same place' }, n ? [K.icon(n > 0 ? 'up' : 'down'), String(Math.abs(n))] : '');
  const rowOf = (K, s, r, k, cells, cls) => K.E('div', 'mp-tr' + (r.id === s.me ? ' me' : '') + (r.man ? ' man' : '') + (cls || ''), { key: 'r' + r.id + r.name, role: 'row', vars: Object.assign(K.team(r.team), { '--k': k, '--from': r.was ? r.was - 1 - k : 0 }) }, cells);
  function table(K, s, R) {
    const { E, car, team } = K, C = R.champ, T = F1.Data.TEAMS, my = C.rows.findIndex(r => r.id === s.me), lead = C.rows[0], NX = Array.from({ length: C.of }, (_, k) => C.rounds[k]);
    const rounds = E('ol', 'mp-rounds', { key: 'rounds' }, NX.map((r, k) => E('li', r ? 'done' : k === C.done ? 'next' : '', { key: 'rd' + k }, E('b', '', String(k + 1)), C.of <= 6 && E('span', '', r ? r.track : k === C.done ? (s.track ? s.track.name : 'Next') : 'To come'), C.of <= 6 && r && E('small', '', r.winner), C.of <= 6 && !r && k === C.done && E('small', '', 'Next race'))));
    if (!C.rows.length) return E('div', 'mp-table', { key: 'table' }, E('h2', 'mp-say', `${C.of} races, one champion`), rounds, E('dl', 'mp-pts', NPOINTS().map((p, k) => E('div', '', E('dt', '', String(k + 1)), E('dd', '', String(p))))), E('p', 'mp-small', 'Points for the first ten in every race. The AI drivers score as well.'));
    // (two against the AI: the teams' table is the one that counts)
    const teams = R.mode === 'coop' && C.teams && C.teams.length ? C.teams : null, mt = teams ? teams.findIndex(t => t.man) : -1;
    const tt = teams && E('div', 'mp-tb teams', { key: 'tt', role: 'table' }, E('div', 'mp-tr mp-th', { key: 'th', role: 'row' }, E('span', '', 'Pos'), E('span'), E('span'), E('span', '', 'Team'), E('span', 'n', 'Points')), teams.map((t, k) => E('div', 'mp-tr' + (t.man ? ' me man' : ''), { key: 't' + t.team, role: 'row', vars: team(t.team) }, E('span', 'pos', String(k + 1)), E('span'), E('i'), E('b', '', T[t.team].name), E('strong', 'n', String(t.pts)))));
    const line = teams ? (C.over ? (mt === 0 ? 'Your team is the champion' : `${T[teams[0].team].name} is the champion`) : mt === 0 ? `Your team leads by ${teams[0].pts - (teams[1] ? teams[1].pts : 0)}` : `Your team is ${nth(mt + 1)}, ${teams[0].pts - teams[mt].pts} behind`) : C.over ? (my === 0 ? 'You are the champion' : `${lead.name} is the champion`) : my === 0 ? `You lead by ${lead.pts - (C.rows[1] ? C.rows[1].pts : 0)}` : my > 0 ? `You are ${nth(my + 1)}, ${lead.pts - C.rows[my].pts} behind ${lead.name}` : `${lead.name} leads`;
    const rows = E('div', 'mp-tb', { key: 'tb', role: 'table' }, E('div', 'mp-tr mp-th', { key: 'th', role: 'row' }, E('span', '', 'Pos'), E('span'), E('span'), E('span', '', 'Driver'), E('span', 'tm', 'Team'), E('span', 'n', 'Wins'), E('span', 'n', 'Last'), E('span', 'n', 'Points')),
      C.rows.map((r, k) => (C.over && (k < 3 || k > 9 && !r.man) ? null : rowOf(K, s, r, k, [E('span', 'pos', String(k + 1)), C.done > 1 && r.was ? moved(K, r.was - k - 1) : E('span'), E('i'), E('b', '', r.name), E('span', 'tm', T[r.team].name), E('span', 'n', String(r.wins)), E('span', 'n', r.add ? '+' + r.add : '0'), E('strong', 'n', String(r.pts))]))));
    const pod = C.over && E('div', 'mp-pod', { key: 'pod' }, [1, 0, 2].map(k => { const r = C.rows[k]; return r && E('div', 'mp-p p' + (k + 1) + (r.id === s.me ? ' me' : ''), { key: 'pod' + k, vars: team(r.team) }, E('b', '', r.name), E('small', '', `${T[r.team].name}, ${many(r.pts, 'point')}`), car(r.team, k ? 'side' : 'front34'), E('em', '', String(k + 1))); }));
    return E('div', 'mp-table' + (C.over ? ' over' : ''), { key: 'table' }, E('h2', 'mp-say', line, !C.over && C.of > 6 && E('small', '', `Race ${C.done + 1} of ${C.of} is next` + (s.track ? `: ${s.track.name}` : ''))), score(K, C.sides, 'so far'), tt ? [rounds, tt] : [pod || rounds, rows],
      s.host && C.live && K.btn('endch', now() - (K.V.sureEnd || -9e9) < 3000 ? 'Press again, the points are lost' : 'End the championship', () => { if (now() - (K.V.sureEnd || -9e9) < 3000) { K.V.sureEnd = 0; NP.endChamp(s); return; } K.V.sureEnd = now(); K.draw(); setTimeout(K.draw, 3050); }));
  }
  const NPOINTS = () => F1.Data.POINTS.slice(0, 10), nth = n => n + (n % 100 > 10 && n % 100 < 14 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] || 'th');

  // two sides' points against each other
  const score = (K, S, w) => S && K.E('div', 'mp-score', { key: 'score', vars: { '--w': S[0] / Math.max(1, S[0] + S[1]) } }, K.E('b', S[0] >= S[1] ? 'on' : '', String(S[0])), K.E('span', '', 'Team A'), K.E('small', '', 'Points ' + w), K.E('span', '', 'Team B'), K.E('b', S[1] >= S[0] ? 'on' : '', String(S[1])), K.E('i'));

  // ---------- the last race ----------
  function result(K, s, R) {
    const { E, team } = K, A = R.after, T = F1.Data.TEAMS, me = A.rows.find(r => r.id === s.me), rec = r => { const w = r.man && r.id !== s.me && NP.wins(r.name); return w ? `${w[0]} to ${w[1]}` : ''; }, any = A.rows.some(rec); // (your wins and theirs, from every race together)
    const gap = (r, k) => (r.out ? 'Out' : !k ? (A.mode === 'attack' || A.cut ? '' : many(A.laps, 'lap')) : r.down ? '+' + many(r.down, 'lap') : A.cut ? '' : '+' + r.gap.toFixed(3));
    const line = A.cut === 2 ? 'The last race does not count' : me ? (me.out ? 'You did not finish' : me.place === 1 ? 'You won' : `You came ${nth(me.place)}`) : `${A.rows[0].name} won`;
    const aw = (k, w, v) => w && E('div', 'mp-aw' + (w.id === s.me ? ' me' : ''), { key: k, vars: team((A.rows.find(r => r.name === w.name) || A.rows[0]).team) }, E('i'), E('small', '', k), E('b', '', w.name), E('span', '', v));
    return E('div', 'mp-res', { key: 'res' }, E('h2', 'mp-say', line, E('small', '', A.track)), A.cut ? E('p', 'mp-cut', { key: 'cut' }, 'The race was cut short because the host was gone. ' + (A.cut === 1 ? 'It counts as it stood.' : 'Too little of it was driven to count.')) : null, score(K, A.sides, 'in this race'),
      A.cut !== 2 && E('div', 'mp-aws', { key: 'aws' }, A.pole && aw('Pole position', { name: A.pole }, ''), aw('Fastest lap', A.fast, A.fast && time(A.fast.time)), aw('Most places gained', A.gain, A.gain && many(A.gain.n, 'place')), aw('Cleanest driver', A.clean, A.clean && (A.clean.n ? many(A.clean.n, 'contact or warning', 'contacts and warnings') : 'No contact'))),
      E('div', 'mp-tb', { key: 'tb', role: 'table' }, E('div', 'mp-tr mp-th', { key: 'th', role: 'row' }, E('span', '', 'Pos'), E('span'), E('span'), E('span', '', 'Driver'), A.sides ? E('span', 'tm', 'Side') : any ? E('span', 'tm', 'You and them') : E('span', 'tm', 'Team'), E('span', 'n', 'Best lap'), E('span', 'n', 'Gap'), E('span', 'n', 'Points')),
        A.rows.map((r, k) => rowOf(K, s, r, k, [E('span', 'pos', r.out ? '' : String(k + 1)), r.out ? E('span') : moved(K, r.grid - k - 1), E('i'), E('b', '', r.name), E('span', 'tm', A.sides ? (r.side < 0 ? '' : r.side ? 'Team B' : 'Team A') : any ? rec(r) : T[r.team].name), E('span', 'n' + (A.fast && A.fast.name === r.name ? ' best' : ''), r.best ? time(r.best) : ''), E('span', 'n', gap(r, k)), E('strong', 'n', String(r.pts))], r.out ? ' out' : ''))), K.report(s));
  }
  F1.NetPlayUI = { vote, talk, table, result };

  // ---------- over the race's picture ----------
  let lay = null;
  const e = (t, c, x) => { const n = document.createElement(t); if (c) n.className = c; if (x != null) n.textContent = x; return n; };
  // (the race keeps the keyboard: a press here never takes the focus)
  const press = (b, f) => { b.type = 'button'; b.tabIndex = -1; b.addEventListener('pointerdown', ev => { ev.preventDefault(); ev.stopPropagation(); f(); }); return b; };
  function make(ses) {
    const L = lay = { el: e('div'), feed: e('div', 'np-feed'), list: e('div', 'np-says'), bar: e('div', 'np-bar'), wait: e('div', 'np-wait'), quali: e('div', 'np-q'), grid: e('div', 'np-grid'), was: '', wasW: '', wasQ: '', wasG: '', atQ: 0 }, open = () => NP.onkey(ses, 'KeyB'); L.el.id = 'np-race'; L.el.dataset.ui = Skin.id || '';
    NP.SAY.forEach((t, k) => { const b = press(e('button'), () => NP.choose(ses, k)); b.append(e('i', '', k + 1), e('span', '', t)); L.list.appendChild(b); });
    for (const [t, c, ic] of [['Previous car', 'ArrowLeft', 'left'], ['Next car', 'ArrowRight', 'right'], ['Camera', 'KeyC', 'camera']]) { const b = press(e('button'), () => F1.Viewer.key(c)); b.innerHTML = Skin.icon(ic); b.setAttribute('aria-label', t); b.append(e('span', '', t)); L.bar.appendChild(b); }
    L.bar.appendChild(press(e('button', 'np-bm', 'Message'), open)); L.btn = press(e('button', 'np-msg'), open); L.btn.setAttribute('aria-label', 'Message'); L.btn.append(e('span', '', 'Message'), e('span', 'sh', 'MSG')); L.feed.setAttribute('role', 'log'); box(ses, L); L.el.append(L.quali, L.grid, L.wait, L.feed, L.chat, L.list, L.bar, L.btn); document.body.appendChild(L.el); L.tick = setInterval(() => { dress(ses, L); aside(); place(L); }, 200); return L;
  }
  // ---------- one's own words, over the race ----------
  // Lines come in under the order of the cars (L.lines) and go by themselves. The box to write in (L.ask) has the keyboard
  // while it is open and only then: the car keeps to the pedals held down before, to a wheel or a gamepad
  const STAY = 9000, MOST = 4; // ms a line stands, and lines at once
  function box(ses, L) {
    L.asking = false;
    L.chat = e('div', 'np-chat');
    L.lines = e('div', 'np-lines');
    L.lines.setAttribute('role', 'log');
    L.ask = e('div', 'np-ask');
    L.chat.append(L.lines, L.ask);
    if (!Chat) return;
    const own = tap(e('button', 'np-own'), () => NP.write(ses));
    own.append(e('i', '', F1.Game.usingPad || F1.Game.mobile && F1.Game.mobile() ? '' : F1.Game.keyName('chat')), e('span', '', 'Write'));
    L.list.appendChild(own);
    const input = L.input = e('input');
    Object.assign(input, { type: 'text', maxLength: Chat.MAX, autocomplete: 'off', placeholder: 'Your message', enterKeyHint: 'send' });
    input.setAttribute('aria-label', 'Your message');
    input.addEventListener('keydown', ev => {
      ev.stopPropagation(); // (the race's own keys; a key let go is still told, or a pedal would stay down)
      if (ev.key === 'Enter' || ev.key === 'Escape') ev.preventDefault();
      if (ev.key === 'Enter') send(ses, L);
      if (ev.key === 'Escape') shut(ses, L);
    });
    input.addEventListener('input', () => {
      if (!L.note.textContent) return;
      L.note.textContent = '';
      place(L);
    });
    input.addEventListener('blur', () => shut(ses, L));
    L.note = e('p');
    L.note.setAttribute('role', 'status');
    L.ask.append(input, tap(e('button', '', 'Send'), () => send(ses, L)), L.note);
  }
  // (a phone opens its keyboard for a finished tap only, not for the touch that begins it)
  function tap(b, f) {
    b.type = 'button';
    b.tabIndex = -1;
    b.addEventListener('pointerdown', ev => {
      ev.preventDefault(); // (the box keeps the keyboard)
      ev.stopPropagation();
    });
    b.addEventListener('click', f);
    return b;
  }
  function write(ses, byKey) {
    const L = lay || make(ses), off = Chat ? Chat.shut(ses) : 'own';
    if (off) {
      if (Chat && F1.Game.spectate) feed(Chat.WHY[off]);
      else if (Chat && F1.HUD) F1.HUD.message('CHAT IS OFF', '', { own: 'SETTINGS, DISPLAY', off: 'IN OPEN RACES, AT THE MOMENT', muted: 'IN OPEN RACES, AT THE MOMENT' }[off], 2);
      return;
    }
    L.asking = true;
    L.boxFor = 0;
    dress(ses, L);
    place(L);
    // (the key that has opened it would be typed into it)
    if (byKey) setTimeout(() => L.input.focus(), 0);
    else L.input.focus();
  }
  function shut(ses, L) {
    if (!L.asking) return;
    L.asking = false;
    L.note.textContent = '';
    L.input.blur();
    dress(ses, L);
    place(L);
  }
  function send(ses, L) {
    const why = Chat.send(ses, L.input.value);
    if (why && why !== 'empty') {
      L.note.textContent = Chat.WHY[why];
      place(L);
      return;
    }
    L.input.value = '';
    shut(ses, L);
  }
  function stand(place, n, ms) {
    place.appendChild(n);
    while (place.children.length > MOST) place.firstChild.remove();
    setTimeout(() => n.remove(), ms);
  }
  function chatter(name, words) {
    const L = lay || Net.session && make(Net.session), n = e('div');
    if (!L) return;
    n.append(e('b', '', name), e('span', '', words));
    stand(L.lines, n, STAY);
    place(L);
  }
  // Where the talk stands: in the column of the order, in the first free stretch under it that takes the box, or on a phone
  // the newest line. Without one, beside the order at its lower end. What does not fit is the oldest
  const setPx = (n, q) => { for (const k in q) n.style[k] = Math.round(q[k]) + 'px'; };
  function place(L) {
    const at = (L.lines.firstChild || L.asking) && F1.HUD && F1.HUD.place();
    if (!at) return;
    const phone = document.body.classList.contains('mobile'), gap = phone ? 4 : 8, lines = [...L.lines.children];
    if (phone && L.asking && L.boxFor !== innerWidth) placeBox(L, at, gap);
    setPx(L.chat, { width: at.width });
    for (const n of lines) n.hidden = false;
    const between = parseFloat(getComputedStyle(L.lines).rowGap), high = lines.map(n => n.offsetHeight + between);
    const box = L.asking && !phone ? L.ask.offsetHeight : 0, least = box || high[high.length - 1] || 0;
    const taken = phone && L.asking ? [L.ask.getBoundingClientRect()] : [], takes = ([from, to]) => to - from - 2 * gap >= least;
    const side = at.side + gap, under = F1.HUD.room(at.left, at.width, at.bottom, taken).find(takes);
    const [from, to] = under || F1.HUD.room(side, at.width, at.top, taken).reverse().find(takes) || [at.top, at.bottom];
    let used = box;
    for (let k = lines.length - 1; k >= 0; k--) {
      if (used + high[k] > to - from - 2 * gap) {
        for (const n of lines.slice(0, k + 1)) n.hidden = true;
        break;
      }
      used += high[k];
    }
    setPx(L.chat, under ? { left: at.left, top: from + gap } : { left: side, top: Math.min(at.bottom, to - gap) - used });
  }
  // On a phone the box stays in the upper half, clear of the keyboard: beside the order, from the row of the button that has
  // opened it down to where nothing else stands; where that is too short, from edge to edge under the order; and without
  // room there, under the button. Found once as it opens (boxFor): it does not jump while somebody writes
  const SHORT = 180; // px
  function placeBox(L, at, gap) {
    L.boxFor = innerWidth;
    const b = L.btn.getBoundingClientRect(), side = at.top < b.bottom ? at.side + gap : gap, short = b.right - side < SHORT;
    const left = short ? gap : side, width = short ? innerWidth - 2 * gap : b.right - side, from = short ? at.bottom : b.top - gap;
    const high = L.input.offsetHeight + gap, fits = ([y, to]) => to - y >= high && y + high < innerHeight / 2;
    const free = F1.HUD.room(left, width, from).find(fits);
    setPx(L.ask, { left, top: (free ? free[0] : b.bottom) + gap, width });
  }
  function feed(t) { if (lay) stand(lay.feed, e('div', '', t), 6000); }

  // which part of all this is on show. The game's state changes without any news of the room and without a picture of the
  // race (qualifying ends, the next race loads, the results come), so a slow clock of its own asks too
  function dress(ses, L) {
    const g = F1.Game, q = NP.of(ses), load = g.state === 'loading', live = g.state === 'race' && !g.paused, s = [load, live, !!q.open, q.pick, !!g.spectate, !!(g.mobile && g.mobile()), !!L.grid.firstChild, live && Skin.hud || Skin.id, L.asking].join(); if (s === L.was) return; L.was = s;
    if (!live && L.asking) { shut(ses, L); return; }
    // (over a race it looks like the race's display, which is chosen apart from the menus; over the loading page like the menus)
    L.el.dataset.ui = live && Skin.hud || Skin.id || '';
    L.el.className = (load ? 'load' : live ? 'show' : '') + (q.open ? ' open' : '') + (L.asking ? ' asking' : '') + (g.spectate ? ' watch' : '') + (L.grid.firstChild ? ' gridded' : ''); document.body.classList.toggle('np-loads', load); document.body.classList.toggle('np-grids', !!L.grid.firstChild); document.body.classList.toggle('np-open', live && (!!q.open || L.asking)); [...L.list.children].forEach((b, k) => b.classList.toggle('on', k === q.pick)); if (Chat) L.list.lastChild.hidden = !!Chat.shut(ses);
  }
  // whom the race waits for, over the loading screen and the empty grid: one line for each player until all are there
  // (loaded: the host tells it. Where nobody has told, there is no list)
  function waiting(ses, L) {
    const P = ses.state === 'loading' && !ses.over ? ses.list().filter(p => p.loaded != null && (!ses.host || p.racing)) : [], s = P.map(p => [p.id, !!p.loaded, p.name].join()).join('|'); if (s === L.wasW) return; L.wasW = s; L.wait.textContent = ''; if (P.length < 2) return;
    L.wait.append(e('h3', '', 'Players on the grid'));
    for (const p of P) { const r = e('div', p.loaded ? 'ok' : ''), t = Skin.team(p.team); r.style.setProperty('--tc', t.main); r.append(e('i'), e('b', '', p.name), e('span', '', p.loaded ? 'Ready' : 'Loading')); L.wait.appendChild(r); }
  }
  // qualifying: the place, the own best, the way to the first place and what is left, four times a second at most
  const SAY = { out: 'Out lap', lap: 'Timed lap', in: 'In lap', done: 'Finished', gone: 'Not here' }, clock = s => { s = Math.max(0, Math.ceil(s)); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); };
  const MID = '#hud-skin :is(.b-mid, .hm, .hd-tc, .h-top, .h-c, .h-mid), #msgs';
  // (there is not always room for both: the line of advice steps aside as long as a message reaches it, and where
  // the strip has moved it down, as long as it lies on anything of the display)
  function aside() {
    const h = document.getElementById('hint'); if (!h) return; let hit = false;
    if (h.classList.contains('on')) {
      const a = h.getBoundingClientRect(); for (const n of document.querySelectorAll(+h.dataset.np ? '#hud-skin' : MID)) for (const x of n.querySelectorAll('*')) { if (hit || x.childElementCount || !x.textContent.trim() && x.tagName !== 'CANVAS' || x.checkVisibility && !x.checkVisibility({ opacityProperty: true, visibilityProperty: true })) continue; const b = x.getBoundingClientRect(); hit = b.bottom > a.top && b.top < a.bottom && b.right > a.left && b.left < a.right; }
    }
    const v = hit ? 'hidden' : ''; if (h.style.visibility !== v) h.style.visibility = v;
  }
  // (the display's middle column, flags, lights and messages, begins under the strip, in every style; js/huds has the columns.
  // On a phone held upright the strip takes the column's own place, below the order and the times, and the line of advice
  // moves down with the column where it stands close under it; Streak's stands on the dashboard and stays there)
  function under(D) {
    const up = !!D && document.body.classList.contains('mobile') && innerHeight > innerWidth, C = [...document.querySelectorAll(MID)].filter(n => n.getClientRects().length), of = n => parseFloat(n.dataset.np) || 0, own = n => n.getBoundingClientRect().top - of(n), at = up && C.length ? Math.min(...C.map(own)) : up ? 290 : 0;
    if (D) { const t = up ? Math.round(at) + 'px' : ''; if (D.style.top !== t) D.style.top = t; }
    const b = D ? D.getBoundingClientRect().bottom : 0, move = (n, y) => { if (Math.abs(y - of(n)) > 1 || !y && of(n)) { n.dataset.np = y; n.style.translate = y ? `0 ${y}px` : ''; } };
    for (const n of C) move(n, b > 0 ? Math.max(0, Math.ceil(b + 8 - own(n))) : 0);
    const h = document.getElementById('hint'); if (h && h.getClientRects().length) { const d = own(h) - at; move(h, up && b > 0 && Skin.hud !== 'streak' && d > -10 && d < 70 ? Math.ceil(b + 8 - at) : 0); }
  }
  function session(ses, L) {
    const t = now(); if (t - L.atQ < 250) return; L.atQ = t; under(L.quali); const Q = NP.quali && NP.quali(ses), m = Q && Q.rows && Q.rows[Q.me], pole = Q && Q.rows && Q.rows[0] && Q.rows[0].best;
    const cells = !m ? [] : [[m.best > 0 ? 'P' + (Q.me + 1) : '-', `of ${Q.rows.length}`], [time(m.best), 'Your best'], [!(m.best > 0) || !(pole > 0) ? '-' : Q.me ? '+' + (m.best - pole).toFixed(3) : 'Fastest', 'To first place'], m.state === 'done' && Q.waiting > 0 ? [many(Q.waiting, 'driver', 'drivers'), 'Still driving'] : Q.left != null ? [clock(Q.left), 'Time left'] : [SAY[m.state] || '', 'One lap']];
    const s = JSON.stringify(cells); if (s === L.wasQ) return; L.wasQ = s; const D = L.quali; D.classList.toggle('low', !!(Q && Q.left != null && Q.left < 30));
    if (D.children.length !== cells.length) { D.textContent = ''; for (let k = 0; k < cells.length; k++) { const c = e('div'); c.append(e('b'), e('small')); D.appendChild(c); } }
    cells.forEach((c, k) => [...D.children[k].children].forEach((n, j) => { if (n.textContent !== c[j]) n.textContent = c[j]; }));
  }
  // the grid that qualifying made, in two staggered rows as the cars stand, until the lights begin
  let gridT = 0;
  function gridded(ses, G) {
    if (!G) { clearInterval(gridT); if (lay) { lay.grid.textContent = lay.wasG = ''; dress(ses, lay); } return; }
    // (js/netplay.js calls twice a second: the rows are made anew only when they have changed)
    const L = lay || make(ses), D = L.grid, sig = JSON.stringify([G.rows, G.me]), end = now() + (G.left == null ? 6 : G.left) * 1000; if (sig === L.wasG && Math.abs(end - L.end) < 1500) return; L.wasG = sig; L.end = end; clearInterval(gridT); const h = e('header'), left = e('b'); D.textContent = '';
    const tick = () => { const n = Math.max(0, Math.ceil((end - now()) / 1000)), t = n ? `Lights in ${n}` : 'Lights'; if (left.textContent !== t) left.textContent = t; if (!n) clearInterval(gridT); }; h.append(e('h2', '', 'Starting grid'), left); tick(); gridT = setInterval(tick, 250);
    const O = e('ol'); G.rows.forEach((r, k) => { const li = e('li', (r.id != null && r.id === G.me ? 'me' : '') + (r.id != null ? ' man' : '')), t = Skin.team(r.team), nm = e('b', '', r.name); li.style.setProperty('--tc', t.main); li.style.setProperty('--k', k); li.append(e('em', '', String(k + 1)), e('i'), nm, e('span', '', time(r.best))); if (r.id != null) li.setAttribute('aria-label', `${k + 1}, ${r.name}, player`); O.appendChild(li); });
    D.append(h, O); dress(ses, L);
  }
  // (while the card is up there are no frames of a race to draw with: the session's news do it)
  Net.on(() => { const s = Net.session, g = F1.Game; if (!s || s.over) { if (lay && !(g && g.net)) NP.view.unlay(); return; } if (s.state === 'loading' && g && (g.state === 'loading' || g.state === 'race')) { const L = lay || make(s); waiting(s, L); dress(s, L); } else if (lay) waiting(s, lay); });
  function paint(ses) {
    if (NP.of(ses).open && ses.pub && F1.NetMod && F1.NetMod.muted()) { NP.of(ses).open = 0; if (F1.HUD && !F1.Game.spectate) F1.HUD.message('MESSAGES OFF', '', 'IN OPEN RACES, AT THE MOMENT', 2); }
    const q = NP.of(ses), g = F1.Game, mob = !!(g.mobile && g.mobile()); if (!lay) { if (!q.open && !g.spectate && !mob && !(NP.quali && NP.quali(ses))) return; make(ses); }
    if (lay.wasQ && lay.wasQ !== '[]' || NP.quali) session(ses, lay);
    if (lay.wasW) waiting(ses, lay); dress(ses, lay);
  }
  NP.show({
    paint, grid: gridded, unlay() { clearInterval(gridT); if (lay) { clearInterval(lay.tick); under(null); lay.el.remove(); const h = document.getElementById('hint'); if (h) h.style.visibility = ''; } lay = null; document.body.classList.remove('np-loads', 'np-grids', 'np-open'); },
    feed, chatter, write,
    // a message over its driver's name: x the middle, y the tag's upper edge
    tag(ctx, t, x, y) { const w = Math.ceil(ctx.measureText(t).width) + 16; ctx.globalAlpha = 1; ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.moveTo(x - w / 2, y - 25); ctx.lineTo(x + w / 2, y - 25); ctx.lineTo(x + w / 2, y - 6); ctx.lineTo(x + 5, y - 6); ctx.lineTo(x, y - 1); ctx.lineTo(x - 5, y - 6); ctx.lineTo(x - w / 2, y - 6); ctx.fill(); ctx.fillStyle = '#14161b'; ctx.fillText(t, x, y - 15); },
  });
})(typeof window !== 'undefined' ? window : globalThis);
