// What players may send to moderation, item by item, and what a name is held against. Nothing here touches storage.
export const WHY = ['', 'Ramming', 'Wrong way or blocking', 'Name', 'Message spam', 'Cheating', 'Chat'];
const int = (x, a, b) => Number.isInteger(x) && x >= a && x <= b, num = (x, a, b) => typeof x === 'number' && x >= a && x <= b, r1 = x => Math.round(x * 10) / 10;
// letters, digits and a little more, as js/netsim.js cleanName; nothing that could be markup, a control or a direction mark
export const clean = (t, n = 16) => (typeof t === 'string' ? t.slice(0, 200).normalize('NFC').replace(/[^\p{L}\p{N} ._'’-]/gu, '').replace(/\s+/g, ' ').trim().slice(0, n).trim() : '');
// words a person has written: one line, no control or direction characters
export const words = (t, n) => (typeof t === 'string' ? t.slice(0, 4 * n).normalize('NFC').replace(/[\p{C}\p{Zl}\p{Zp}]+/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, n) : '');

// A name as the eye reads it: no accents, digits and signs as the letters they stand for, no gaps, no letter twice in a row
const LEET = { 0: 'o', 1: 'i', 3: 'e', 4: 'a', 5: 's', 7: 't', 8: 'b', 9: 'g', '@': 'a', $: 's', '!': 'i' };
export const plain = t => String(t).normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().replace(/[0-9@$!]/g, c => LEET[c] || '').replace(/[^\p{L}]/gu, '').replace(/(.)\1+/gu, '$1');
export const blocked = (name, parts) => { const p = plain(name); return parts.find(b => { const q = plain(b); return q.length > 1 && p.includes(q); }) || ''; };

// A game's own record of a race: { b, tr, laps, who, hits, slow, fast, says, chat }. Cars by their number in the race's own list, times
// in seconds of its clock: the same on every machine. Returns a clean copy, or null. ids: handle in the room -> player's id
export function proof(e, ids) {
  if (!e || typeof e !== 'object' || Array.isArray(e)) return null; const list = (a, n) => (a === undefined ? [] : Array.isArray(a) && a.length <= n ? a : null), car = x => int(x, 0, 19), T = x => num(x, -60, 2e4);
  const who = list(e.who, 20), hits = list(e.hits, 40), slow = list(e.slow, 20), fast = list(e.fast, 20), says = list(e.says, 60); if (!who || !hits || !slow || !fast || !says) return null;
  // who: [car, handle or '', name, place, laps done, state 0 racing 1 home 2 out, best lap]
  if (!who.every(w => Array.isArray(w) && w.length === 7 && car(w[0]) && typeof w[1] === 'string' && typeof w[2] === 'string' && int(w[3], 0, 20) && int(w[4], 0, 999) && int(w[5], 0, 2) && num(w[6], 0, 1e4)) || new Set(who.map(w => w[0])).size !== who.length) return null;
  // hits: [time, the car that drove into the other, the other, m/s taken over, lap, its share of the closing speed in %]
  if (!hits.every(h => Array.isArray(h) && h.length === 6 && T(h[0]) && car(h[1]) && car(h[2]) && h[1] !== h[2] && num(h[3], 0, 100) && int(h[4], 0, 999) && int(h[5], 0, 100))) return null;
  // slow: [time, car, seconds, 'w' the wrong way or 's' standing on the road]
  if (!slow.every(s => Array.isArray(s) && s.length === 4 && T(s[0]) && car(s[1]) && num(s[2], 0, 3600) && (s[3] === 'w' || s[3] === 's'))) return null;
  // fast: what no car can do (js/netopen.js fair): [time, car, kind, seen, the most that is possible, lap, how many times]
  if (!fast.every(f => Array.isArray(f) && f.length === 7 && T(f[0]) && car(f[1]) && typeof f[2] === 'string' && /^[acmlxj]$/.test(f[2]) && num(f[3], 0, 1e4) && num(f[4], 0, 1e4) && int(f[5], 0, 999) && int(f[6], 1, 999))) return null;
  // says: [time, handle, number of the message]
  if (!says.every(s => Array.isArray(s) && s.length === 3 && num(s[0], -1e5, 1e5) && typeof s[1] === 'string' && int(s[2], 0, 20))) return null;
  // chat: [time, handle, what they wrote]
  const chat = list(e.chat, 20);
  const written = s => Array.isArray(s) && s.length === 3 && num(s[0], -1e5, 1e5) && typeof s[1] === 'string' && typeof s[2] === 'string';
  if (!chat || !chat.every(written)) return null;
  return {
    b: /^[\w.-]{1,24}$/.test(e.b) ? e.b : '', tr: clean(e.tr, 40), laps: int(e.laps, 0, 999) ? e.laps : 0,
    who: who.map(w => [w[0], ids.get(w[1]) || '', clean(w[2], 24), w[3], w[4], w[5], r1(w[6])]), hits: hits.map(h => [r1(h[0]), h[1], h[2], r1(h[3]), h[4], h[5]]),
    slow: slow.map(s => [r1(s[0]), s[1], r1(s[2]), s[3]]), fast: fast.map(f => [r1(f[0]), f[1], f[2], r1(f[3]), r1(f[4]), f[5], f[6]]), says: says.map(s => [r1(s[0]), ids.get(s[1]) || '', s[2]]).filter(s => s[1]),
    chat: chat.map(s => [r1(s[0]), ids.get(s[1]) || '', words(s[2], 160)]).filter(s => s[1] && s[2]),
  };
}

// Several records of one race laid over one another. P: [{ by, role, data }]. Lines of what happened, each with who has it:
// { t, k: 'hit'|'way'|'stop'|'fast'|'say'|'chat', a, b, v, lap, share, from: [index of the record],
// split: they differ on who drove into whom }
export function overlay(P) {
  const L = [], car = new Map(), who = new Map();
  for (const p of P) for (const w of p.data.who) if (w[1]) { const m = car.get(w[1]) || car.set(w[1], new Map()).get(w[1]); m.set(w[0], (m.get(w[0]) || 0) + 1); }
  for (const p of P) for (const w of p.data.who) if (!who.has(w[0])) who.set(w[0], { car: w[0], id: w[1], name: w[2], place: w[3], laps: w[4], state: w[5], best: w[6] });
  const put = (k, t, near, same, add, make) => { const l = L.find(l => l.k === k && Math.abs(l.t - t) <= near && same(l)); if (l) add(l); else L.push(Object.assign({ k, t }, make())); };
  P.forEach((p, i) => {
    for (const h of p.data.hits) put('hit', h[0], 1.5, l => l.a === h[1] && l.b === h[2] || l.a === h[2] && l.b === h[1], l => { const s = l.a === h[1] ? 1 : -1; l.side += s * (h[5] - 50); l.v = Math.max(l.v, h[3]); if (s < 0 && h[5] > 65) l.split = true; if (!l.from.includes(i)) l.from.push(i); }, () => ({ a: h[1], b: h[2], v: h[3], lap: h[4], side: h[5] - 50, from: [i], split: false }));
    for (const s of p.data.slow) put(s[3] === 'w' ? 'way' : 'stop', s[0], 6, l => l.a === s[1], l => { l.v = Math.max(l.v, s[2]); if (!l.from.includes(i)) l.from.push(i); }, () => ({ a: s[1], v: s[2], from: [i] }));
    // (one line for each car and kind, however far apart: every record has only its worst case. Older records have none)
    for (const f of p.data.fast || []) put('fast', f[0], Infinity, l => l.a === f[1] && l.w === f[2], l => { l.times = Math.max(l.times, f[6]); if (!l.from.includes(i)) l.from.push(i); }, () => ({ a: f[1], w: f[2], v: f[3], most: f[4], lap: f[5], times: f[6], from: [i] }));
    for (const s of p.data.says) put('say', s[0], 3, l => l.id === s[1] && l.n === s[2] && !l.from.includes(i), l => l.from.push(i), () => ({ id: s[1], n: s[2], from: [i] }));
    // (the same words of the same player are one line: in the lobby each computer's own clock gives the time. Older records
    // have none)
    for (const [t, id, text] of p.data.chat || []) {
      const more = l => { if (!l.from.includes(i)) l.from.push(i); };
      put('chat', t, Infinity, l => l.id === id && l.text === text, more, () => ({ id, text, from: [i] }));
    }
  });
  for (const l of L) if (l.k === 'hit') { if (l.side < 0) { [l.a, l.b] = [l.b, l.a]; l.side = -l.side; } l.share = 50 + Math.round(l.side / l.from.length); delete l.side; }
  return { lines: L.sort((x, y) => x.t - y.t), who, carOf: id => { const m = car.get(id); return m ? [...m].sort((a, b) => b[1] - a[1])[0][0] : -1; } };
}
export const HARD = 2.5; // m/s: a push worth speaking of

// Do the others' records bear out what is said of this player? 'yes', 'no', or '' when that cannot be told
// (a name or what was written: somebody has to read it. Cheating: never 'no', since most of it leaves no trace.
// Of a guest's car only the host has such lines, so a host's own report is never borne out)
export function agree(P, by, about, why) {
  const O = overlay(P), c = O.carOf(about), own = P.findIndex(p => p.by === by), rest = P.map((p, i) => i).filter(i => P[i].by !== by && P[i].by !== about);
  const of = why === 1 ? l => l.k === 'hit' && l.a === c && l.share >= 60 && l.v >= HARD : why === 2 ? l => l.a === c && (l.k === 'way' && l.v >= 2 || l.k === 'stop' && l.v >= 5) : why === 4 ? l => l.k === 'say' && l.id === about : why === 5 ? l => l.k === 'fast' && l.a === c : null;
  if (!of || !rest.length || c < 0 && why !== 4) return '';
  const got = O.lines.filter(of), sure = got.filter(l => l.from.some(i => rest.includes(i)));
  if (why === 5) return sure.length ? 'yes' : '';
  if (why === 4) return sure.length >= 8 ? 'yes' : 'no';
  return sure.length ? 'yes' : own >= 0 || rest.length > 1 ? 'no' : '';
}
