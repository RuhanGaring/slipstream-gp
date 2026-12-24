// Multiplayer's screens: host or join, the invitation, the lobby (js/net.js has the connections, css/net.css the look).
// One screen, 'net', whose two panels are redrawn as the session changes. Whatever another player has sent goes on the
// page with textContent only.
(function (G) {
  'use strict';
  const F1 = G.F1, U = F1.U, Net = F1.Net, NP = F1.NetPlay;
  if (!Net) return;
  const get = (k, d) => { try { const v = JSON.parse(localStorage.getItem(k)); return v == null ? d : v; } catch (e) { return d; } }, put = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* private window */ } };
  const me = Object.assign({ name: '', team: 0, driver: 0, set: null, track: '' }, get('slip_net', {}));
  const keep = () => put('slip_net', me);
  // where the player is on this screen: '' the choice, 'join', 'answer', 'invite', 'circuits', and else the lobby
  const V = { at: '', err: '', code: '', offer: null, link: '', copied: '', text: '', room: '' };
  const WHY = {
    host: 'The host has left, so the race is over.', broke: 'The game had an error, so your race ended. Reload the page before the next one.', lost: 'The connection to the host was lost.', failed: 'No connection could be made. Ask the host for a new link and try once more. If it fails again, a router or firewall in between does not allow direct connections.',
    version: 'The host has a different version of the game. Both of you reload the page, then use a new link.', full: 'That race is full.', racing: 'That race has already started. Ask the host for a link when they are back in the lobby.', kick: 'The host has removed you from the race.', noroom: 'There is no room with that code. Check the code, or ask the host whether the lobby is still open.', noserver: 'The room server cannot be reached. Ask the host for a link instead.', flood: 'The connection was closed.', bad: 'The connection was closed.', left: '',
  };
  const ERR = {
    none: 'There is no code in that text. Copy the whole message and try again.', cut: 'That code is not complete. Copy all of it and try again.', version: 'That code was made by a different version of the game. Both of you reload the page, then start with a new link.', used: 'That code has been used already or has run out. Make a new link for this player.',
    room: 'A room code has six letters and digits. The letters I and O and the digits 0 and 1 are never in it.',
    ownHost: 'That is your own invitation. Paste the code your friend sends back.', ownGuest: 'That is an answer, not an invitation. Paste the link or the code the host sent you.',
  };
  const NAMES = {
    mode: ['Handling', { arcade: 'Arcade', sim: 'Simulation' }], laps: ['Laps', null], field: ['Cars on the grid', null], difficulty: ['AI drivers', null], front: ['Players start', { front: 'At the front', middle: 'In the middle', back: 'At the back' }],
    damage: ['Damage', { full: 'Full', on: 'Reduced', off: 'Off' }], weather: ['Weather', { dry: 'Circuit\u2019s own', sunny: 'Sunny', cloudy: 'Cloudy', rain: 'Rain', mixed: 'Changing' }], tod: ['Time of day', { track: 'Circuit\u2019s own' }], safetyCar: ['Safety car', { off: 'Off', on: 'On' }], champ: ['Championship', null],
  };
  const SHOWN = ['mode', 'laps', 'field', 'difficulty', 'front', 'damage', 'weather', 'tod', 'safetyCar', 'champ'];
  const word = (k, v) => (k === 'difficulty' ? cap(F1.Data.DIFFICULTY[v].name) : NAMES[k][1] && NAMES[k][1][v] || (k === 'tod' ? String(v).padStart(2, '0') + ':00' : k === 'champ' ? (v ? v + ' races' : 'Off') : String(v)));
  const cap = s => s.charAt(0) + s.slice(1).toLowerCase();
  const allowed = (k, set) => (NP && NP.ui.fixed(Net.session, k) ? [set[k]] : Net.SETS[k]).filter(v => !(k === 'weather' && set.mode === 'arcade' && (v === 'rain' || v === 'mixed')));
  // every circuit that can be raced here: the game's, the player's imports, and saved generated ones
  function circuits() {
    const T = F1.Tracks, L = (T.list ? T.list() : T.DEFS.concat(T.REAL || [])).map(d => ({ id: d.id, name: d.name, kind: d.imported ? 'Imported' : '' })), have = new Set(L.map(d => d.id));
    for (const m of get('slip_maps', [])) if (m && typeof m.id === 'string' && !have.has(m.id)) L.push({ id: m.id, name: String(m.name || m.id), kind: 'Your own' });
    return L;
  }
  const lastTrack = () => { const L = circuits(), l = F1.Game.lastRun && F1.Game.lastRun(); return (L.find(c => c.id === me.track) || L.find(c => l && c.id === l.track) || L[0]).id; };

  const screen = X => () => {
    const { h, UI } = X, el = h('div', 'wk'), body = h('div', 'nx stage'), left = h('div', 'nx-l'), right = h('div', 'nx-r');
    body.append(left, right); el.append(body, X.foot([['&#8593;&#8595;&#8592;&#8594;', 'select'], ['ENTER', 'confirm'], ['ESC', 'back'], '|', ['M', 'mute']]));
    let zones = [[], []], sig = ['', ''], armed = 0, scr = null, took = '', tookT = 0, view = null;
    const S = () => Net.session, live = () => UI.cur && UI.cur.el === el;

    // ----- parts -----
    const para = (to, text, cls) => { const p = h('p', cls || 'nx-t'); p.textContent = text; to.appendChild(p); return p; };
    const head = (to, text, tag) => { const t = h('h1', 'pg-t nx-h1'); t.textContent = text; if (tag) { const b = h('span', 'nx-beta'); b.textContent = tag; t.appendChild(b); } to.appendChild(t); };
    const sub = (to, text) => { const t = h('h2', 'nx-h2'); t.textContent = text; to.appendChild(t); };
    function row(Z, to, id, name, small, fn, more) {
      const e = h('div', 'nx-b' + (more && more.cls ? ' ' + more.cls : ''), '<b></b><small></small>'); e.firstChild.textContent = name; e.lastChild.textContent = small || '';
      to.appendChild(e); Z.push(Object.assign({ id, el: e, activate: fn }, more && more.keys)); return e;
    }
    // a setting: its name, its value, an arrow either side
    function opt(Z, to, id, name, value, move) {
      const e = h('div', 'nx-o', '<span class="nx-on"></span><span class="nx-ov"><i class="ar-l">&#9664;</i><b></b><i class="ar-r">&#9654;</i></span>'); e.firstChild.textContent = name; e.querySelector('b').textContent = value;
      to.appendChild(e); Z.push({ id, el: e, left: () => move(-1), right: () => move(1), activate: ev => move(ev && ev.target.closest && ev.target.closest('.ar-l') ? -1 : 1) }); return e;
    }
    function field(Z, to, id, label, value, o) {
      const e = h('label', 'nx-f', '<span></span><input type="text" autocomplete="off" autocapitalize="off" spellcheck="false">'), i = e.lastChild; e.firstChild.textContent = label; i.value = value; i.maxLength = o.max; if (o.hint) i.placeholder = o.hint;
      i.addEventListener('input', () => o.input && o.input(i.value, i)); i.addEventListener('change', () => o.done && o.done(i.value, i));
      i.addEventListener('keydown', ev => { if (ev.key === 'Enter' || ev.key === 'Escape') { i.blur(); ev.preventDefault(); } });
      i.addEventListener('blur', () => setTimeout(() => { if (live()) draw(); }, 0));
      to.appendChild(e); Z.push({ id, el: e, activate: () => { i.focus(); i.select(); } }); return i;
    }
    async function copy(text, tag) {
      let ok = false; try { await navigator.clipboard.writeText(text); ok = true; } catch (e) { const i = document.createElement('input'); i.value = text; i.style.cssText = 'position:fixed;opacity:0'; document.body.appendChild(i); i.select(); try { ok = document.execCommand('copy'); } catch (x) { /* neither way */ } i.remove(); }
      V.copied = ok ? tag : ''; if (!ok) V.err = 'The browser did not allow copying. Select the text and copy it by hand.'; draw(true);
    }
    // (the browser may ask whether the page may read what was copied; Ctrl V anywhere on the page always works)
    const paste = async then => { let t = ''; try { t = await navigator.clipboard.readText(); } catch (e) { V.err = 'The browser did not allow reading what you copied. Click into the box and press Ctrl and V.'; draw(true); return; } then(t); };
    const go = at => { V.at = at; V.err = ''; V.copied = ''; draw(true); };

    // ----- what the player does -----
    const rooms = () => !!Net.CFG.cloud;
    const myself = () => ({ name: me.name, team: me.team, driver: me.driver, set: me.set });
    const host = () => { const s = Net.host(myself()); V.at = ''; V.err = ''; s.pick(lastTrack()); if (rooms()) s.openRoom(Net.cloudWire); draw(true); };
    async function invite() { V.offer = null; go('invite'); const s = S(); try { const q = await s.invite(); if (S() === s) { V.offer = q; draw(true); } } catch (e) { if (S() === s) { V.err = 'The browser could not make a link: ' + (e.message || e); draw(true); } } }
    async function take(text) {
      const s = S(); if (!s || !text.trim() || text === took && now() - tookT < 4000) return; took = text; tookT = now(); // (a box tells of a paste twice)
      const e = await s.take(text); V.err = e ? ERR[e === 'own' ? 'ownHost' : e] || ERR.cut : ''; if (!e) V.at = 'joining'; draw(true);
    }
    async function join(text) {
      if (S()) return;
      const c = Net.Codes.read(text); if (c.err || c.kind !== 0 || !c.same) { V.err = c.err ? ERR[c.err] : c.kind !== 0 ? ERR.ownGuest : ERR.version; V.link = ''; draw(true); return; }
      V.err = ''; V.link = ''; V.code = ''; V.at = 'answer'; const s = Net.guest(myself()); draw(true);
      const a = await s.answer(text); if (S() !== s) return;
      if (a.err) { s.end('left'); V.at = 'join'; V.err = ERR[a.err === 'own' ? 'ownGuest' : a.err] || ERR.cut; draw(true); return; }
      V.code = a.code; copy(a.code, 'code');
    }
    // into a room by its code
    const enter = text => {
      if (S()) return; const c = Net.roomOf(text); if (!c) { V.err = ERR.room; draw(true); return; }
      V.err = ''; V.link = ''; V.room = c; V.at = 'join'; Net.guest(myself()).enterRoom(c, Net.cloudWire); draw(true);
    };
    const quit = () => { const s = S(); if (s) s.leave(); V.at = ''; V.offer = null; V.code = ''; draw(true); };
    // leaving a lobby with people in it takes two presses
    const leave = () => { const s = S(); if (s && s.players.size > 1 && now() - armed > 3000) { armed = now(); draw(true); setTimeout(() => { if (live()) draw(true); }, 3050); return; } armed = 0; quit(); };
    const now = () => performance.now();
    const mine = o => { Object.assign(me, o); keep(); const s = S(); if (s && s.state === 'lobby') s.mine(o); else draw(true); };
    // the next free car that way
    const car = d => {
      const T = F1.Data.TEAMS, n = T.length * 2, s = S(), used = new Set(s ? s.list().filter(p => p.id !== s.me).map(p => p.team * 2 + p.driver) : []);
      const own = s && s.state !== 'joining' && s.list().find(p => p.id === s.me) || me; let k = own.team * 2 + own.driver; do k = (k + d + n) % n; while (used.has(k)); mine({ team: k >> 1, driver: k & 1 });
    };

    // ----- the left panel: what to do now -----
    function drawLeft(Z) {
      const s = S(), no = Net.can();
      const warn = V.err || (!s && WHY[Net.last]) || '';
      const wbox = to => { if (warn) para(to, warn, 'nx-w'); };
      if (no) { head(left, 'Multiplayer', 'Beta'); para(left, no); row(Z, left, 'main', 'Back to the menu', '', () => X.go('main')); return; }
      if (!s && V.at !== 'join') {
        head(left, 'Multiplayer', 'Beta'); wbox(left);
        para(left, 'A private race with up to seven friends. One of you hosts, the others join with a ' + (rooms() ? 'room code' : 'link') + ', and AI drivers fill the grid.');
        if (NP) { const c = NP.again(); if (c && rooms()) row(Z, left, 'again', 'Join the same room again', `Room code ${c}`, () => enter(c)); NP.ui.home({ Z, left, row, resume: () => { V.at = ''; V.err = ''; const s = NP.resume(myself()); if (s) { if (!s.track) s.pick(lastTrack()); if (rooms()) s.openRoom(Net.cloudWire); } draw(true); } }); }
        row(Z, left, 'host', 'Host a race', 'You choose the circuit and the rules, and invite the others', host);
        row(Z, left, 'join', 'Join a race', rooms() ? 'With the room code or a link from the host' : 'With a link or a code from the host', () => { Net.last = ''; go('join'); });
        para(left, 'Players connect directly to each other, so everyone in the race can see each other\u2019s internet address. Only play with people you know. To find your own address, the browser asks a server of Cloudflare and one of Google when you invite or join, so those two companies see it as well.' + (rooms() ? ' Room codes go through a small server of this game at Cloudflare. The race does not.' : ''), 'nx-t nx-s');
        para(left, 'Known limits: some routers do not allow direct connections. If the host leaves, the race ends. The menu does not stop the race, and there are no rewinds.', 'nx-t nx-s');
        return;
      }
      if (!s) {
        head(left, 'Join a race', 'Beta'); wbox(left);
        if (V.room && V.asked) { para(left, 'You have opened the link of a room.'); const c = h('div', 'nx-room'); c.textContent = V.room; left.appendChild(c); row(Z, left, 'go', 'Join', 'Nothing is connected until you press this', () => enter(V.room)); } else if (rooms()) {
          para(left, 'Type the room code the host has told you. A link from the host works here as well.');
          const i = field(Z, left, 'code', 'Room code or link', V.room, { max: 5000, hint: 'Six letters and digits', input: v => { V.room = v; if (Net.Codes.read(v).err !== 'none') { V.room = ''; join(v); } } }); i.classList.add('nx-big'); i.addEventListener('keydown', ev => { if (ev.key === 'Enter' && i.value.trim()) enter(i.value); });
          row(Z, left, 'go', 'Join', 'Nothing is connected until you press this', () => enter(V.room)); row(Z, left, 'paste', 'Paste and join', 'Takes what you copied', () => paste(t => (Net.Codes.read(t).err === 'none' ? enter(t) : join(t))));
        } else if (V.link) { para(left, 'You have opened an invitation. Joining connects you directly to the host, and you can see each other\u2019s internet address.'); row(Z, left, 'go', 'Join', 'Nothing is connected until you press this', () => join(V.link)); } else {
          para(left, 'Open the link the host sent you, or paste it here. The code in it is enough.');
          field(Z, left, 'code', 'Link or code from the host', '', { max: 5000, hint: 'Paste it here', input: v => { if (v.length > 40) join(v); }, done: v => { if (v.trim()) join(v); } });
          row(Z, left, 'paste', 'Paste and join', 'Takes what you copied', () => paste(join));
        }
        para(left, 'Players connect directly to each other, so you and the host will see each other\u2019s internet address. When you join, the browser asks a server of Cloudflare and one of Google for your own, so they see it too.' + (rooms() ? ' Room codes go through a small server of this game at Cloudflare. The race does not.' : ''), 'nx-t nx-s');
        row(Z, left, 'back', 'Back', '', () => { V.link = V.room = ''; V.asked = 0; go(''); }); return;
      }
      if (!s.host && s.state === 'joining' && s.code) {
        head(left, 'Joining the room', 'Beta'); const c = h('div', 'nx-room'); c.textContent = s.code; left.appendChild(c); para(left, 'Asking the host. This takes a few seconds.', 'nx-t nx-wait'); row(Z, left, 'stop', 'Cancel', '', () => { quit(); go('join'); }); return;
      }
      if (!s.host && s.state === 'joining') {
        head(left, 'Send this back', 'Beta'); wbox(left);
        if (!V.code) { para(left, 'Making your answer. This takes a few seconds.'); row(Z, left, 'stop', 'Cancel', '', quit); return; }
        para(left, 'Send this code to the host, the same way they sent you the link. You are in as soon as they paste it.');
        const c = h('div', 'nx-code'); c.textContent = V.code; left.appendChild(c);
        row(Z, left, 'copy', V.copied === 'code' ? 'Copied' : 'Copy the code', V.copied === 'code' ? 'Now paste it into your chat with the host' : '', () => copy(V.code, 'code'));
        para(left, 'Waiting for the host. Keep this page open.', 'nx-t nx-wait'); row(Z, left, 'stop', 'Cancel', '', quit); return;
      }
      if (s.host && (V.at === 'invite' || V.at === 'joining')) {
        head(left, 'Invite a player', 'Beta'); wbox(left);
        if (V.at === 'joining') { para(left, 'Connecting to your friend. This takes a few seconds.', 'nx-t nx-wait'); row(Z, left, 'lob', 'Back to the lobby', '', () => go('')); return; }
        if (!V.offer) { para(left, 'Making a link. This takes a few seconds.', 'nx-t nx-wait'); row(Z, left, 'lob', 'Back to the lobby', '', () => go('')); return; }
        sub(left, '1. Send this link to one friend'); const link = Net.linkOf(V.offer.code), c = h('div', 'nx-code'); c.textContent = link; left.appendChild(c);
        row(Z, left, 'copy', V.copied === 'link' ? 'Copied' : 'Copy the link', V.copied === 'link' ? 'Now paste it into your chat. It works once, for one player' : 'It works once, for one player', () => copy(link, 'link'));
        sub(left, '2. Paste the code they send back');
        field(Z, left, 'ans', 'Your friend\u2019s answer', '', { max: 5000, hint: 'Paste it here', input: v => { if (v.length > 40) take(v); }, done: v => take(v) });
        row(Z, left, 'paste', 'Paste the answer', 'Takes what you copied', () => paste(take)); row(Z, left, 'lob', 'Back to the lobby', 'The link stays good while you host', () => go('')); return;
      }
      if (s.host && V.at === 'circuits') {
        head(left, 'Choose the circuit', 'Beta'); const L = circuits(), box = h('div', 'nx-list'); left.appendChild(box);
        for (const c of L) row(Z, box, 'c-' + c.id, c.name, c.kind, () => { me.track = c.id; keep(); s.pick(c.id); go(''); }, { cls: 'nx-c' + (s.track && s.track.id === c.id ? ' on' : '') });
        return;
      }
      // the lobby
      const T = s.track, why = s.host ? s.wait() : ''; head(left, s.host ? 'Your lobby' : 'Lobby', 'Beta'); wbox(left);
      if (NP) NP.ui.top({ Z, left, s, h, para, sub, row, opt, thumb, X });
      const say = { track: 'Choose a circuit first.', away: 'Waiting for everybody to come back from the last race.', checking: 'Checking that everybody has the same circuit.', circuit: 'Not everybody has this circuit. The list on the right says who.', alone: 'Invite at least one player.', far: 'The other players are too far away to race with you.', loading: s.host && s.list()[0].prep < 100 ? `Loading the circuit here, ${s.list()[0].prep} %.` : 'A player is still loading the circuit. The list says who.', ready: 'Waiting until everybody is ready.' };
      if (s.host) {
        row(Z, left, 'start', 'Start the race', why ? say[why] : 'Everybody is ready', () => { if (!s.wait()) s.start(); else F1.Audio.ui.back(); }, { cls: 'nx-go' + (why ? ' off' : '') });
        const R = rooms() && s.cloud, up = R && R.state === 'open';
        if (up) {
          const b = h('div', 'nx-inv'), c = h('div', 'nx-room'), q = h('div'); para(b, 'Room code. Tell it to your friends.', 'nx-t'); c.textContent = R.code; b.append(c, q); left.appendChild(b); const link = Net.roomLink(R.code);
          row(Z, q, 'copyc', V.copied === 'room' ? 'Copied' : 'Copy the code', '', () => copy(R.code, 'room')); row(Z, q, 'copyl', V.copied === 'rlink' ? 'Copied' : 'Copy a link', '', () => copy(link, 'rlink'));
        } else if (R) para(left, R.state === 'opening' ? 'Getting a room code. This takes a moment.' : R.state === 'down' ? 'The connection to the room server is gone, so the room code does not work right now. It comes back by itself. Until then, invite with a link.' : 'The room server cannot be reached, so there is no room code. Invite your friends with a link instead.', R.state === 'opening' ? 'nx-t nx-wait' : 'nx-w');
        row(Z, left, 'inv', up ? 'Invite with a link and an answer code' : 'Invite a player', s.players.size >= Net.CFG.MAX ? 'The lobby is full' : up ? 'If the room code does not work for a friend' : 'Makes a link for one friend', () => { if (s.players.size < Net.CFG.MAX) invite(); });
        const c = row(Z, left, 'trk', T ? T.name : 'Choose a circuit', T && !T.print ? 'Getting it ready' : 'Circuit. Press to change', () => go('circuits'), { cls: 'nx-trk' }); thumb(c, T && T.print ? T.id : null);
        const g = h('div', 'nx-set'); left.appendChild(g);
        for (const k of SHOWN) opt(Z, g, 's-' + k, NAMES[k][0], word(k, s.set[k]), d => { const A = allowed(k, s.set), v = A[(A.indexOf(s.set[k]) + d + A.length) % A.length]; s.setup({ [k]: v }); me.set = s.set; keep(); });
      } else {
        const st = s.trk, has = { ok: 'You have this circuit', busy: 'Checking your copy of the circuit', none: T && T.kind === 'import' ? 'This is a track the host has imported, and you do not have it. Import the same mod file (Race, Circuits, Import), then come back with a new link.' : 'This circuit cannot be built here. Ask the host for another one.', diff: T && T.kind === 'import' ? 'Your copy of this track is different from the host\u2019s. Both of you delete it and import the same mod file again.' : 'This circuit comes out differently in your browser. Use the same browser as the host, or ask for another circuit.' }[st];
        const c = h('div', 'nx-b nx-trk nx-still', '<b></b><small></small>'); c.firstChild.textContent = T ? T.name : 'The host is choosing a circuit'; c.lastChild.textContent = T ? has : ''; left.appendChild(c); thumb(c, T && st === 'ok' ? s.local : null);
        row(Z, left, 'ready', s.my.ready ? 'You are ready' : 'I am ready', s.my.ready ? 'Press again if you are not. The host starts the race' : st === 'ok' ? 'The race can start when everybody is' : 'You can be ready once the circuit is checked', () => { if (s.trk === 'ok') s.mine({ ready: !s.my.ready }); else F1.Audio.ui.back(); }, { cls: 'nx-go' + (s.my.ready ? ' yes' : st === 'ok' ? '' : ' off') });
        const g = h('div', 'nx-set nx-see'); left.appendChild(g); for (const k of SHOWN) { const e = h('div', 'nx-o', '<span class="nx-on"></span><b></b>'); e.firstChild.textContent = NAMES[k][0]; e.lastChild.textContent = word(k, s.set[k]); g.appendChild(e); }
      }
      if (NP) NP.ui.foot({ Z, left, s, row });
      const sure = now() - armed < 3000; row(Z, left, 'leave', sure ? 'Press again to leave' : s.host ? 'Close the lobby' : 'Leave the lobby', s.host && s.players.size > 1 ? 'Everybody goes back to the menu' : '', leave);
    }
    function thumb(e, id) { const c = h('canvas'); e.prepend(c); if (id) requestAnimationFrame(() => { if (c.isConnected) try { X.drawTrackMap(c, X.peek(id), { mono: true, w: 2.6, pad: 8, bare: true }); } catch (x) { /* no picture */ } }); }

    // ----- the right panel: you, and the players -----
    function drawRight(Z) {
      const s = S(), T = F1.Data.TEAMS; if (Net.can()) { right.style.display = 'none'; return; }
      const inside = s && s.state !== 'joining';
      if (inside) {
        sub(right, `Players, ${s.players.size} of ${Net.CFG.MAX}`); const box = h('div', 'nx-p'); right.appendChild(box);
        for (const p of s.list()) {
          const t = T[p.team], d = t.drivers[p.driver], e = h('div', 'nx-pl' + (p.id === s.me ? ' me' : ''), '<i></i><b></b><small></small><em></em>'); e.style.setProperty('--tc', X.tcol(t));
          e.children[1].textContent = p.name; e.children[2].textContent = `${t.name}, number ${d[3]}${p.id && p.rtt ? `, ${Math.round(p.rtt)} ms` : ''}`; if (NP) NP.ui.line({ Z, e, s, p, h });
          const st = p.away ? 'In the race' : p.trk === 'busy' ? 'Checking circuit' : p.trk === 'none' ? 'Does not have it' : p.trk === 'diff' ? 'Has a different version' : p.prep < 100 ? `Loading ${p.prep} %` : p.id === 0 ? 'Host' : p.ready ? 'Ready' : 'Not ready';
          e.children[3].textContent = st; e.classList.add(p.away || p.trk === 'busy' || p.trk === 'ok' && p.prep < 100 ? 'wait' : p.trk !== 'ok' ? 'bad' : p.ready || p.id === 0 ? 'ok' : 'wait');
          if (s.host && p.id) { const b = h('div', 'nx-x'); b.textContent = 'Remove'; e.appendChild(b); let one = 0; Z.push({ id: 'x' + p.id, el: b, activate: () => { if (now() - one > 3000) { one = now(); b.textContent = 'Press again'; setTimeout(() => { if (b.isConnected) b.textContent = 'Remove'; }, 3000); } else s.kick(p.id); } }); }
          box.appendChild(e);
        }
        if (s.said) para(right, s.said === 'failed' ? WHY.failed.replace('Ask the host for', 'Make') : s.said + '.', 'nx-t nx-s');
        if (NP) NP.ui.talk({ Z, right, s, h, sub, row, para });
        if (NP) NP.ui.list({ s, h, sub, para, right, X });
      }
      sub(right, inside ? 'Your car' : 'You');
      field(Z, right, 'name', 'Name', me.name, { max: 16, hint: 'Player', done: v => mine({ name: F1.NetSim.cleanName(v) }) });
      const own = inside && s.list().find(p => p.id === s.me) || me, t = T[own.team], d = t.drivers[own.driver]; opt(Z, right, 'car', 'Car', `${t.name}, number ${d[3]}`, car);
      const pic = h('div', 'nx-car'); if (F1.Skin && F1.Skin.car) { const im = new Image(); im.alt = ''; im.onerror = () => im.remove(); im.src = F1.Skin.car(t.id, 'side'); pic.appendChild(im); } right.appendChild(pic);
    }

    // ----- drawing: a panel is made anew when what it shows has changed, but not under a box somebody types in -----
    function draw(force) {
      if (!live()) return;
      const s = S(), was = UI.items[UI.focus], wasId = was && was.id, L = s && [s.host, s.state, s.track, s.trk, s.set, s.my, s.note, s.code, s.cloud && [s.cloud.state, s.cloud.code], s.wait && s.host && s.wait(), s.host && s.list()[0].prep, s.players.size, NP && NP.ui.sig(s)];
      if (s && s.host && V.at === 'invite' && V.offer && !s.invites.has(V.offer.id)) { V.at = ''; V.offer = null; } if (s && s.host && V.at === 'joining' && ![...s.invites.values()].some(q => q.state === 'joining')) V.at = '';
      if (s && !s.host && s.state === 'lobby' && V.at === 'answer') V.at = '';
      if (!s && (V.at === 'invite' || V.at === 'circuits' || V.at === 'answer' || V.at === 'joining')) V.at = '';
      const now2 = [JSON.stringify([L, V, now() - armed < 3000, Net.last]), JSON.stringify([s && s.list().map(p => [p.id, p.name, p.team, p.driver, p.ready, p.trk, p.away, p.prep, Math.round((p.rtt || 0) / 10)]), s && s.said, me, s && s.state, s && NP && NP.ui.side(s)])];
      [left, right].forEach((box, k) => {
        if (now2[k] === sig[k] && !(force && k === 0)) return; const f = document.activeElement; if (f && f.tagName === 'INPUT' && box.contains(f) && !(force && k === 0)) return;
        sig[k] = now2[k]; const top = box.scrollTop; box.textContent = ''; zones[k] = []; (k ? drawRight : drawLeft)(zones[k]); box.scrollTop = top;
        for (const it of zones[k]) { it.el.addEventListener('mouseenter', () => { const i = UI.items.indexOf(it); if (live() && i >= 0 && i !== UI.focus && !document.body.classList.contains('compact')) X.setFocus(i); }); it.el.addEventListener('click', ev => { const i = UI.items.indexOf(it); if (!live() || i < 0) return; if (ev.target.tagName === 'INPUT') { X.setFocus(i, true); return; } X.setFocus(i, true); F1.Audio.ui.select(); it.activate(ev); }); }
      });
      UI.items = [...zones[0], ...zones[1]]; let at = UI.items.findIndex(it => it.id === wasId); if (at < 0) at = 0;
      const v = V.at + (s ? s.state : ''), fresh = v !== view; view = v; if (fresh) at = Math.max(0, UI.items.findIndex(it => it.id !== 'lob' && it.id !== 'stop'));
      X.setFocus(at, true); if (fresh) left.scrollTop = 0;
    }
    const off = Net.on(() => { if (live()) draw(); else if (!el.isConnected && scr) off(); });
    // a code pasted anywhere on the page is taken where one is waited for
    const onpaste = ev => { if (!el.isConnected) { removeEventListener('paste', onpaste); return; } if (!live() || ev.target.tagName === 'INPUT') return; const t = (ev.clipboardData && ev.clipboardData.getData('text')) || ''; if (!t) return; const s = S(); if (s && s.host && (V.at === 'invite' || Net.Codes.read(t).kind === 1)) take(t); else if (!s && rooms() && Net.roomOf(t)) enter(t); else if (!s) { V.at = 'join'; join(t); } };
    addEventListener('paste', onpaste);
    const linked = Net.fromLink(); if (linked) { V.link = linked; V.at = 'join'; V.err = ''; const c = Net.Codes.read(linked); if (c.err || !c.same || c.kind !== 0) { V.link = ''; V.err = c.err ? ERR[c.err] : c.kind !== 0 ? ERR.ownGuest : ERR.version; } }
    const asked = Net.fromRoom(); if (asked && !S()) { V.link = ''; V.at = 'join'; V.room = asked; V.asked = rooms() ? 1 : 0; V.err = rooms() ? '' : 'Room codes do not work in this version of the game. Ask the host for a link instead.'; }
    const back = () => { const s = S(); if (!s) { if (V.at) { V.link = V.room = ''; V.asked = 0; go(''); } else { Net.last = ''; X.go('main'); } } else if (s.host && V.at) go(''); else leave(); };
    setTimeout(() => draw(true), 0);
    scr = { el, items: [], nav: 'spatial', pickable: false, back };
    return scr;
  };

  F1.NetUI = {
    screen,
    pauseMenu: sure => { const N = F1.Game.net, host = N && N.host; if (N && N.o.watch) return [['WATCH ON', () => F1.Game.resume()], ['BACK TO THE LOBBY', () => N.lobby()], ['LEAVE', sure(() => N.leave())]]; return [['RESUME', () => F1.Game.resume()], [host ? 'END THE RACE FOR ALL' : 'LEAVE THE RACE', sure(() => F1.Game.net && F1.Game.net.leave())]]; },
    resultMenu: sure => { const s = Net.session; return s && !s.over ? [...(s.host && NP && s.players.size > 1 ? [['REMATCH', () => NP.rematch(s)]] : []), ['BACK TO THE LOBBY', () => F1.Game.net && F1.Game.net.lobby()], ['LEAVE', sure(() => F1.Game.net && F1.Game.net.leave())]] : [['MAIN MENU', () => F1.Game.net && F1.Game.net.leave()]]; },
  };
})(typeof window !== 'undefined' ? window : globalThis);
