// What the circuit generator offers, as plain data, and what a choice makes. Nothing here draws: the generator
// screen (js/ui.js S.gen) is one screen over it, a redesigned one can be another.
//
//   places()          [{ id, name, about, hour, options, art, back }]: the kinds of place a map can be made in, the
//                     big cities near the top once js/trackcity.js has registered them. art: one lap of such a map,
//                     x, y, x, y ... in 0..999. back: what lies behind it (ground colour, water, a word for the rest)
//   rows(f)           the detailed options of the chosen place as they stand: { key, name, note, values: [names],
//                     value: the one in force (null: a map older than the options), set: the player's own }
//   pick(f, id)       another place ('any': a random one, and a new seed with it)
//   roll(f)           a new seed; whatever the player has set stays
//   seed(f, n)        this seed
//   set(f, key, i)    an option (null: Auto, the seed's own choice again)
//   lock(f, key)      holds the value the seed chose, or lets it go
//   clear(f)          every option back to Auto
//   ready(f)          the id of the map if it has been made before
//   make(f, onTry)    { promise of the definition, stop() }
//   read(text)        an id somebody typed or pasted, or null
//   hold(f, map)      shows exactly this map: { id, style, seed } as saved, or what read() gave
//
// f is the game's flow (F1.Game.flow): genStyle, genSeed, genAny, genSets { place: { key: value } }, genId (a map
// held as it is, until anything about it is changed).
(function (G) {
  'use strict';
  const F1 = G.F1, U = F1.U;
  const T3 = () => F1.TrackGen3;
  // (a lap of a real map from each place)
  const ART = {
    park: [845, 186, 821, 160, 735, 123, 692, 109, 600, 87, 565, 86, 491, 105, 441, 126, 384, 132, 260, 96, 173, 48, 129, 45, 88, 11, 64, 0, 24, 17, 4, 52, 4, 105, 36, 152, 67, 170, 176, 213, 253, 237, 293, 237, 343, 219, 398, 188, 420, 185, 492, 205, 648, 185, 661, 205, 616, 248, 569, 283, 531, 327, 518, 365, 518, 405, 540, 459, 562, 481, 605, 491, 633, 479, 711, 411, 742, 357, 774, 278, 821, 273, 848, 288, 860, 312, 855, 334, 815, 444, 810, 474, 842, 527, 870, 541, 905, 541, 933, 526, 984, 511, 994, 478],
    mountain: [587, 227, 572, 229, 556, 218, 537, 183, 519, 180, 479, 207, 444, 214, 418, 226, 347, 295, 299, 331, 259, 351, 193, 379, 155, 401, 121, 413, 74, 414, 36, 401, 7, 374, 2, 359, 4, 320, 24, 280, 42, 259, 63, 242, 113, 217, 126, 207, 134, 189, 136, 145, 143, 132, 154, 132, 202, 186, 239, 247, 250, 259, 296, 270, 311, 264, 329, 243, 364, 180, 374, 168, 393, 163, 418, 114, 433, 72, 445, 65, 559, 87, 643, 111, 671, 114, 702, 98, 734, 62, 762, 24, 791, 3, 819, 1, 849, 11, 986, 68, 999, 82, 983, 101],
    modern: [817, 573, 783, 581, 763, 536, 773, 494, 753, 439, 741, 391, 725, 373, 706, 371, 494, 371, 450, 377, 407, 400, 380, 421, 300, 494, 265, 513, 241, 518, 202, 515, 171, 493, 148, 455, 114, 413, 79, 378, 59, 318, 10, 257, 3, 210, 40, 129, 61, 90, 106, 20, 138, 0, 163, 22, 201, 108, 221, 141, 257, 174, 325, 204, 373, 213, 401, 205, 431, 172, 482, 160, 528, 178, 561, 179, 590, 153, 624, 93, 637, 79, 706, 72, 723, 91, 724, 138, 792, 187, 797, 214, 769, 271, 791, 286, 945, 253, 983, 257, 999, 280, 992, 298],
    lakeside: [415, 139, 399, 139, 366, 186, 344, 198, 243, 173, 200, 156, 150, 119, 131, 91, 89, 15, 73, 1, 38, 8, 13, 31, 0, 74, 6, 107, 60, 308, 74, 333, 106, 343, 159, 335, 178, 320, 185, 300, 176, 247, 184, 215, 216, 199, 249, 214, 259, 241, 261, 312, 271, 323, 321, 291, 384, 283, 457, 268, 472, 289, 496, 301, 550, 291, 586, 299, 603, 310, 646, 362, 706, 414, 807, 472, 840, 472, 882, 455, 952, 402, 997, 338, 997, 326, 977, 311, 949, 324, 913, 385, 871, 425, 830, 444, 822, 431, 833, 377, 825, 342, 796, 319],
    forest: [100, 6, 43, 6, 27, 25, 0, 143, 3, 190, 56, 345, 74, 376, 112, 394, 230, 424, 250, 426, 310, 405, 393, 412, 434, 424, 555, 475, 622, 490, 669, 489, 779, 476, 800, 482, 897, 533, 923, 529, 943, 505, 973, 426, 993, 355, 997, 271, 988, 230, 960, 174, 910, 120, 865, 106, 820, 117, 727, 155, 642, 184, 595, 182, 545, 154, 529, 163, 523, 204, 492, 253, 452, 278, 321, 332, 249, 349, 213, 345, 162, 318, 137, 291, 130, 240, 154, 165, 177, 123, 210, 99, 255, 101, 309, 159, 364, 174, 469, 164, 488, 157, 489, 134],
    dunes: [31, 1, 7, 8, 1, 39, 12, 50, 174, 143, 183, 160, 158, 242, 161, 263, 179, 270, 266, 244, 357, 213, 407, 193, 503, 147, 552, 156, 610, 143, 668, 141, 770, 172, 787, 204, 775, 245, 758, 266, 710, 287, 663, 280, 572, 234, 493, 223, 467, 228, 437, 257, 411, 304, 414, 341, 432, 392, 461, 412, 482, 408, 733, 351, 759, 354, 797, 373, 924, 357, 948, 346, 965, 326, 995, 246, 996, 209, 977, 183, 983, 114, 971, 104, 796, 36, 777, 38, 742, 71, 722, 75, 692, 49, 693, 22, 679, 7, 658, 7, 555, 35, 497, 39],
    airfield: [754, 551, 724, 562, 650, 541, 616, 539, 504, 550, 471, 543, 429, 513, 397, 501, 354, 499, 335, 489, 292, 430, 273, 396, 236, 314, 228, 276, 219, 190, 188, 139, 147, 116, 117, 118, 34, 163, 17, 161, 1, 142, 3, 121, 64, 60, 111, 21, 149, 3, 184, 0, 217, 9, 279, 47, 322, 96, 337, 136, 334, 196, 322, 237, 340, 260, 367, 222, 477, 173, 539, 153, 619, 136, 647, 142, 663, 162, 670, 191, 655, 221, 623, 243, 606, 277, 595, 341, 613, 373, 641, 383, 717, 398, 757, 384, 929, 241, 960, 225, 992, 235, 990, 269],
    classic: [303, 529, 255, 521, 200, 528, 141, 560, 93, 572, 7, 541, 0, 519, 17, 480, 65, 424, 84, 386, 81, 313, 29, 97, 31, 55, 48, 22, 74, 6, 123, 0, 218, 20, 230, 54, 234, 226, 238, 294, 263, 363, 292, 403, 355, 439, 416, 436, 483, 407, 526, 371, 580, 304, 612, 307, 610, 381, 633, 422, 751, 511, 815, 586, 855, 593, 891, 560, 906, 514, 901, 477, 865, 429, 756, 360, 724, 332, 699, 290, 681, 212, 705, 197, 733, 243, 805, 272, 898, 268, 925, 281, 953, 321, 993, 424, 999, 473, 985, 519, 911, 647, 854, 654],
    city: [1, 970, 0, 977, 30, 997, 43, 994, 72, 951, 86, 945, 123, 969, 136, 968, 147, 952, 119, 925, 121, 917, 157, 870, 158, 856, 146, 846, 148, 824, 323, 635, 341, 620, 393, 638, 406, 635, 445, 580, 452, 561, 445, 523, 431, 490, 435, 419, 444, 402, 447, 366, 458, 359, 509, 365, 561, 345, 564, 331, 544, 284, 556, 274, 591, 231, 598, 208, 604, 161, 607, 90, 604, 74, 581, 6, 573, 0, 521, 3, 500, 20, 456, 21, 449, 32, 480, 248, 460, 272, 363, 306, 328, 325, 318, 337, 243, 434, 212, 480, 136, 615, 105, 684],
  };
  const BACK = {
    boulevard: { ground: '#2a2433', rest: 'towers' }, bay: { ground: '#232c3a', water: 'side', rest: 'towers' }, city: { ground: '#5d5348', water: 'side', rest: 'houses' },
    park: { ground: '#3d5a31', rest: 'trees' }, mountain: { ground: '#4a5240', rest: 'peaks' }, modern: { ground: '#8a7350' }, lakeside: { ground: '#476437', water: 'round' },
    forest: { ground: '#24391f', rest: 'forest' }, dunes: { ground: '#93845b', water: 'side' }, airfield: { ground: '#596842', rest: 'runways' }, classic: { ground: '#56683a', rest: 'trees' },
  };
  // (made by js/trackgen2.js as it always was)
  const TOWN = { title: 'Harbour City', about: 'An old port: narrow streets between the houses, walls on both sides.' };
  const ORDER = ['boulevard', 'bay', 'city', 'park', 'mountain', 'modern', 'lakeside', 'forest', 'dunes', 'airfield', 'classic'];
  const NIGHT = { boulevard: 22, bay: 22 };
  const known = new Map(); // place, seed and what is in force to the map's id, this session
  let running = null;

  const reg = style => (T3() && T3().places.get(style)) || null;
  function place(id) {
    const P = reg(id);
    if (!P && id !== 'city') return null;
    const p = P || TOWN;
    return { id, name: p.title || id, about: p.about || '', hour: p.hour != null ? p.hour : P && NIGHT[id] != null ? NIGHT[id] : null, options: (P && P.options) || [], art: p.art || ART[id] || null, back: p.back || BACK[id] || { ground: '#444' } };
  }
  function places() {
    const all = ORDER.concat(T3() ? [...T3().places.keys()].filter(k => !ORDER.includes(k)) : []);
    return all.map(place).filter(Boolean);
  }
  // the name of a place, for a saved map too, whatever made it
  const label = (style, id) => { if (/^gen-/.test(id || '')) return 'Classic Layout'; const p = place(style); return p ? p.name : ''; };

  const setOf = f => { const S = f.genSets || (f.genSets = {}); return S[f.genStyle] || (S[f.genStyle] = {}); };
  const oldMap = f => !!(f.genId && !(T3() && T3().parseId(f.genId)));
  function inForce(style, seed, set, key) { const P = reg(style); return P.chosen ? P.chosen(seed, set, key) : T3().option(style, seed, set, key); }
  function rows(f) {
    const P = place(f.genStyle), set = setOf(f), old = oldMap(f);
    return P ? P.options.map(o => ({ key: o.key, name: o.name, note: o.note || '', values: o.values.map(v => v.name), value: old ? null : inForce(f.genStyle, f.genSeed, set, o.key), set: set[o.key] != null })) : [];
  }
  // two settings that come to the same lap are the same map
  const keyOf = f => f.genStyle + ':' + f.genSeed + ':' + rows(Object.assign({}, f, { genId: null })).map(r => r.key + r.value).join('');

  const randomSeed = () => F1.TrackGen.randomSeed();
  function roll(f) {
    f.genId = null; f.genSeed = randomSeed();
    if (f.genAny) { const L = places().map(p => p.id); let s = f.genStyle; for (let i = 0; i < 6 && s === f.genStyle; i++) s = L[Math.floor(Math.random() * L.length)]; f.genStyle = s; }
  }
  function pick(f, id) {
    f.genAny = id === 'any';
    if (f.genAny) { roll(f); return; }
    if (f.genStyle !== id) f.genId = null;
    f.genStyle = id;
  }
  // (what a screen needs before the first map: anywhere, any seed)
  function begin(f) {
    if (!f.genSeed) f.genSeed = randomSeed();
    if (!f.genStyle || !place(f.genStyle)) { f.genAny = true; const s = f.genSeed; roll(f); f.genSeed = s; }
  }
  function seed(f, n) { f.genId = null; f.genSeed = U.clamp(Math.floor(n) || 1, 1, 999999); }
  // (a map held as it is lets go only when the lap would change)
  function change(f, fn) {
    const a = oldMap(f) ? '' : keyOf(f); fn(setOf(f));
    if (f.genId && a !== keyOf(f)) f.genId = null;
  }
  const set = (f, key, i) => change(f, S => { if (i == null) delete S[key]; else S[key] = i; });
  const lock = (f, key) => change(f, S => { if (S[key] != null) delete S[key]; else S[key] = inForce(f.genStyle, f.genSeed, S, key); });
  const clear = f => change(f, S => { for (const k in S) delete S[k]; });

  function build(id) {
    const d = F1.Tracks.byId(id);
    if (!d) throw new Error('no circuit for ' + id);
    return d;
  }
  const ready = f => f.genId || known.get(keyOf(f)) || null;
  function make(f, onTry) {
    const id = ready(f), key = keyOf(f);
    if (id) {
      stop();
      // (a map from an earlier visit takes a moment to build: the screen draws first)
      return { stop() {}, promise: F1.Race.hasTrack(id) ? Promise.resolve(id).then(build) : new Promise(r => setTimeout(r, 40)).then(() => build(id)) };
    }
    if (running && running.key === key) { running.tell = onTry; return running; }
    stop();
    const me = running = { key, tell: onTry }, over = () => { if (running === me) running = null; };
    const p = F1.Gen2Pool.make(f.genSeed, f.genStyle, n => { if (me.tell) me.tell(n); }, Object.assign({}, setOf(f)));
    me.stop = () => { p.stop(); over(); };
    me.promise = p.then(res => { over(); const d = (T3() || F1.TrackGen2).adopt(res); known.set(key, d.id); return d; }, e => { over(); throw e; });
    return me;
  }
  // nobody is waiting for the map being made
  function stop() { if (running) running.stop(); }

  function read(text) {
    const m = /gen2-[a-z]+(?:-\d+){1,3}(?:-[a-z][a-z0-9]*)?|gen-\d+/i.exec(String(text || ''));
    if (!m) return null;
    const id = m[0].toLowerCase(), T = T3(), p = T && T.parseId(id);
    if (p) {
      // (only what the place knows, so everybody's copy of the id reads the same)
      const S = {}; for (const o of T.places.get(p.style).options) if (p.opt[o.key] >= 0) S[o.key] = Math.min(p.opt[o.key], o.values.length - 1);
      return { id: T.idOf(p.style, p.seed, p.cand, S), style: p.style, seed: p.seed, set: S };
    }
    if (/^gen-/.test(id)) return { id, style: 'classic', seed: +id.slice(4), set: {} };
    const q = F1.TrackGen2.parseId(id);
    if (q) return { id, style: q.style, seed: q.seed, set: {} };
    // (a place and a seed alone)
    const s = /^gen2-([a-z]+)-(\d+)$/.exec(id);
    return s && place(s[1]) ? { id: null, style: s[1], seed: U.clamp(+s[2], 1, 999999), set: {} } : null;
  }
  function hold(f, m) {
    const p = T3() && T3().parseId(m.id);
    f.genAny = false; f.genStyle = m.style; f.genSeed = m.seed; f.genId = m.id || null;
    (f.genSets || (f.genSets = {}))[m.style] = Object.assign({}, m.set || (p && p.opt));
  }

  // the hour a race on this circuit starts when the player has not chosen one (Race setup, "circuit default"), or null
  function hourOf(id) { const d = F1.Tracks.isDefault(id) && F1.Tracks.byId(id); if (d) return d.hour; const p = T3() && T3().parseId(id), P = p && place(p.style); return P ? P.hour : null; }

  F1.GenMenu = { places, place, label, rows, pick, roll, begin, seed, set, lock, clear, ready, make, stop, read, hold, hourOf };
})(typeof window !== 'undefined' ? window : globalThis);
