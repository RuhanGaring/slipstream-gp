// The default circuits: the ones the menus list, the calendars run over and the daily race draws from.
// Each is a finished map of the circuit generator (js/trackgen3.js) under its own id, one for every kind
// of place and for the ways a place can differ: era, length, corners, straights, climb, width, run-off,
// country, and for Harbour City the start, the coast, the shape, the tunnel and the hill. The layout number in the id is
// the generator's at the time, so the circuit never changes when the generator does.
// Here is only what a menu needs to know before a circuit is built: its name, invented like its country, and a line
// about it. Its map and figures are in js/default-maps.js, its racing line and the pace its corners take in
// js/default-lines.js, all written by tools/default_circuits.js.
//
// The eleven circuits before these (Tracks.DEFS, js/tracks.js) and the real ones (Tracks.REAL, js/realtracks.js) are
// in no list any more. A championship or career begun on them still ends on them, and an id kept anywhere still
// builds: their code and data are the old pack (OLD below), loaded only then.
(function simModule(G) {
  const F1 = G.F1, T = F1 && F1.Tracks;
  (G.F1simMods = G.F1simMods || []).push(simModule); // the race and learning workers rebuild the sim from these
  if (!T) return;

  // [id, kind, name, country, flag, look, hour, about]
  const L = [
    ['gen2-park-41-0-12-c2e0h1l1r1s1w1', 'park', 'Wrenfield Park', 'Eldmark', 'ELD', 'kestrel', null, 'A quick lap round an old country estate: a handful of real stops and one fast sweep after another between them.'],
    ['gen2-park-68-0-12-c1e1h0l2r2s2w1', 'park', 'Autodromo di Valdoro', 'Vallora', 'VAL', 'varenna', null, 'Long flat straights through the royal woods and seven hard stops, so the brakes never get a rest.'],
    ['gen2-park-111-4-12-c1e2h2l1r1s0w1', 'park', 'Tsukiyama Gardens', 'Amahara', 'AMA', 'hakone', null, 'A modern lap folded into a hillside garden, all rhythm and almost no straight.'],
    ['gen2-classic-119-0-12-c2e0h1l1r0s1w0', 'classic', 'Blackthorn Heath', 'Eldmark', 'ELD', 'kestrel', null, 'A narrow old airfield lap with grass to the edge of the road and gravel for anyone who runs wide.'],
    ['gen2-classic-157-0-12-c1e1h2l0r1s1w1', 'classic', 'Circuito di Collemara', 'Vallora', 'VAL', 'varenna', null, 'Short, steep and busy: fourteen corners in little more than a minute, up to the vineyard and down again.'],
    ['gen2-airfield-615-0-12-c2e1h0l2r2s2w2', 'airfield', 'Skelford Aerodrome', 'Eldmark', 'ELD', 'kestrel', null, 'Six kilometres of runway and perimeter road, dead flat, very wide and the fastest corners of them all.'],
    ['gen2-airfield-647-0-12-c0e0h1l0r1s1w1', 'airfield', 'Campo Grifone', 'Vallora', 'VAL', 'varenna', null, 'A small wartime airfield with a long run past the hangars into a very slow hairpin.'],
    ['gen2-modern-266-0-12-c0h0l1r2s2w2', 'modern', 'Wadi Mirra', 'Qamara', 'QAM', 'rimal', null, 'Built from nothing on open desert: a kilometre flat out, then slow corners with acres of paved run-off.'],
    ['gen2-modern-322-0-12-c1h2l2r2s1w1', 'modern', 'Copper Butte Raceway', 'Dakona', 'DAK', 'lonestar', null, 'A big modern lap over dry prairie hills, with blind crests and six good places to pass.'],
    ['gen2-lakeside-354-0-12-c1e1h1l1r1s1w1', 'lakeside', 'Lago Sereno', 'Vallora', 'VAL', 'varenna', null, 'Down to the water, along the shore and back up through quick corners that all run into each other.'],
    ['gen2-lakeside-409-1-12-c0e2h2l0r1s1w1', 'lakeside', 'Lake Minazuki', 'Amahara', 'AMA', 'hakone', null, 'A short lap on a steep headland, where the climb from the lake decides who gets past on the straight.'],
    ['gen2-lakeside-413-0-12-c2e0h0l2r1s2w1', 'lakeside', 'Lynmere Water', 'Eldmark', 'ELD', 'kestrel', null, 'Flat and flowing round a wide lake, with long full throttle bends and very few places to slow down.'],
    ['gen2-forest-467-0-12-c1e0h1l1r0s0w0', 'forest', 'Hinoki Woods', 'Amahara', 'AMA', 'hakone', null, 'A narrow road through the woods of a deep valley, climbing and falling all the way, with the mountains always in view.'],
    ['gen2-forest-494-2-12-c2e2h2l2r1s1w1', 'forest', 'Pinar del Cuervo', 'Cordesa', 'COR', 'sierra', null, 'A long fast lap through mountain pines that climbs nearly sixty metres and comes back down in a rush.'],
    ['gen2-mountain-200-0-12-c1e0h2l2r0s1w0', 'mountain', 'Sierra Vendaval', 'Cordesa', 'COR', 'sierra', null, 'An old mountain road, a hundred metres from the lowest corner to the highest, and a frightening way back down.'],
    ['gen2-mountain-247-5-12-c1e1h0l1r1s1w1', 'mountain', 'Kumotani Pass', 'Amahara', 'AMA', 'hakone', null, 'Hairpins up to the clouds, then a kilometre of straight on the valley floor.'],
    ['gen2-dunes-524-2-12-c1e0h2l0r1s0w0', 'dunes', 'Marram Sands', 'Eldmark', 'ELD', 'kestrel', null, 'A narrow ribbon thrown over the sand hills by the sea, short, never level and never straight for long.'],
    ['gen2-dunes-564-2-12-c2e2h1l1r2s1w1', 'dunes', 'Lido Ventara', 'Vallora', 'VAL', 'varenna', null, 'A new circuit behind the beach: wide run-off, fast bends over the dunes and one very slow hairpin.'],
    ['gen2-city-671-0-13-a0c0f1h1t2', 'city', 'Port Aurel', 'Valmarine', 'AUR', 'lucerne', null, 'The old harbour town in full: up the hill, round the hairpin and flat out through the long tunnel to the quay.'],
    ['gen2-city-715-0-13-a2c1f0h0t0', 'city', 'Baie Azelle', 'Valmarine', 'AUR', 'lucerne', null, 'A sweep of streets round an open bay, quicker than it looks and lined with walls all the way.'],
    ['gen2-city-750-0-13-a7c2f2h2t1', 'city', 'Cap Sirenne', 'Valmarine', 'AUR', 'lucerne', null, 'Out along the cape, up a double hairpin above the boats and down again to the harbour.'],
    ['gen2-city-789-0-13-a5c0f3h2t1', 'city', 'Vieux Mole', 'Valmarine', 'AUR', 'lucerne', null, 'The shortest street lap of all, run round the old pier the other way and never still for a second.'],
    ['gen2-boulevard-830-0-11-c0l2s2w2', 'boulevard', 'Mirador Boulevard', 'Nevara', 'NEV', 'rimal', 22, 'Two kilometres flat out between the big hotels at night, and a wall of brake lights at the end of it.'],
    ['gen2-boulevard-863-0-11-c2l0s1w1', 'boulevard', 'Starlight Mile', 'Nevara', 'NEV', 'rimal', 22, 'Neon, fountains and fourteen square corners, with the famous mile as the way home.'],
    ['gen2-bay-903-1-11-c1l1s0w0', 'bay', 'Tanjara Bay', 'Tanjara', 'TAN', 'bahia', 22, 'A narrow night race under the towers of the waterfront: five hard stops, and the walls right beside you.'],
    ['gen2-bay-935-0-11-c2l2s2w1', 'bay', 'Lantern Quays', 'Tanjara', 'TAN', 'bahia', 22, 'The long way round the bay after dark, over the bridges and through eighteen corners without a rest.'],
  ];
  const STYLE = { modern: 'modern', city: 'street', boulevard: 'street', bay: 'street' };
  // the open grass away from the road (red, green, blue and how much of it covers the turf; js/render3d.js uFarLawn), where
  // the look's own is not right for the place: on dry upland it is pale straw, not yellow
  const FAR = { 'Sierra Vendaval': [0.6, 0.51, 0.45, 0.92], 'Pinar del Cuervo': [0.6, 0.51, 0.45, 0.92] };
  const CIRCUITS = L.map(([id, kind, name, country, flag, look, hour, blurb]) => {
    const p = F1.TrackGen3 && F1.TrackGen3.parseId(id), o = p || {};
    return { id, name, country, flag, blurb, kind, style: STYLE[kind] || 'park', look, hour, far: FAR[name] || null, light: true, gen2: { style: kind, seed: o.seed, cand: o.cand, lv: o.lv, opt: o.opt } };
  });
  const of = id => CIRCUITS.find(d => d.id === id) || null;
  const pick = names => names.map(n => CIRCUITS.find(d => d.name === n)).filter(Boolean).map(d => d.id);
  // Two calendars of thirteen rounds, every kind of place in both and no circuit in both: a championship takes the
  // one after the last one's, a career changes over every season.
  const CALS = [
    pick(['Wrenfield Park', 'Wadi Mirra', 'Lago Sereno', 'Port Aurel', 'Pinar del Cuervo', 'Skelford Aerodrome', 'Lantern Quays', 'Kumotani Pass', 'Lido Ventara', 'Cap Sirenne', 'Blackthorn Heath', 'Tsukiyama Gardens', 'Mirador Boulevard']),
    pick(['Copper Butte Raceway', 'Autodromo di Valdoro', 'Marram Sands', 'Baie Azelle', 'Sierra Vendaval', 'Lynmere Water', 'Starlight Mile', 'Circuito di Collemara', 'Hinoki Woods', 'Vieux Mole', 'Campo Grifone', 'Lake Minazuki', 'Tanjara Bay']),
  ];

  T.CIRCUITS = CIRCUITS; T.CALS = CALS;
  // what the menus list: these, and the tracks the player brought in (js/acimport.js)
  T.list = () => CIRCUITS.concat(T.REAL.filter(d => d.imported));
  T.isDefault = id => !!of(id);
  // a circuit's kind of place in words, for a caption
  const KIND = { park: 'Parkland', classic: 'Classic', airfield: 'Airfield', modern: 'Desert', lakeside: 'Lakeside', forest: 'Forest', mountain: 'Mountain', dunes: 'Dunes', city: 'Harbour city', boulevard: 'Boulevard city', bay: 'Marina city' };
  T.kindName = d => (d && KIND[d.kind]) || '';
  // the rounds of a championship or career (a saved one, or the one being raced): its own calendar, kept in
  // the save as ids; one from before the default circuits has none and is run over the eleven it began on
  T.calendar = s => (s && Array.isArray(s.cal) && s.cal.length ? s.cal.map(id => T.byId(id)).filter(Boolean) : T.DEFS);
  // the circuit of the round a save has come to, for a map of it: null between seasons, or where it is not to be had
  T.roundOf = s => { const d = s && !s.offers && T.calendar(s)[s.round]; return d && !(T.missing && T.missing(d.id)) ? d : null; };
  // a circuit once offered and not any more: the same kind of place among those offered now
  const LIKE = { kestrel: 'Skelford Aerodrome', varenna: 'Autodromo di Valdoro', lucerne: 'Port Aurel', hakone: 'Tsukiyama Gardens', rimal: 'Wadi Mirra', ileverte: 'Lynmere Water', bahia: 'Lago Sereno', nordwald: 'Hinoki Woods', sierra: 'Sierra Vendaval', montaurele: 'Baie Azelle', lonestar: 'Copper Butte Raceway' };
  const REALLIKE = { monaco: 'Port Aurel', baku: 'Starlight Mile', jeddah: 'Lantern Quays', bahrain: 'Wadi Mirra', spa: 'Pinar del Cuervo', monza: 'Autodromo di Valdoro', silverstone: 'Skelford Aerodrome', zandvoort: 'Marram Sands' };
  const isOld = id => T.DEFS.some(d => d.id === id) || T.REAL.some(d => d.id === id && !d.imported);
  T.isOld = isOld;
  T.offered = id => { if (!isOld(id)) return id; const n = LIKE[id] || REALLIKE[id], d = n && CIRCUITS.find(c => c.name === n); return (d || CIRCUITS[0]).id; };

  // ---------- the old pack ----------
  // (a worker is given the modules the page has, so it needs none of this)
  if (typeof document === 'undefined') return;
  const OLD = ['js/trackgen2-fixed.js', 'js/trackgen2-fixed2.js', 'js/circuits.js', 'js/lines.js', 'js/limits.js', 'js/premade.js', 'js/real/index.js'];
  T.OLD = OLD;
  // is there a championship or career on this computer that began on the old circuits? (index.html loads them with the
  // page then, and js/offline.js keeps them on the computer)
  T.oldWanted = () => ['slip_champ', 'slip_career'].some(k => { try { const c = JSON.parse(localStorage.getItem(k)); return !!(c && c.table && !c.cal); } catch (e) { return false; } });
  // (nothing to draw or build it with: the old pack was wanted at the start and could not be had)
  T.missing = id => T.DEFS.some(d => d.id === id) && !(F1.Premade && F1.Premade.kestrel && T.oldReady());
  T.oldReady = () => !!(F1.TrackGenFixed && F1.TrackGenFixed2 && F1.Circuits && F1.Lines && F1.Lines.kestrel);
  const going = new Map();
  function pack(key, files) {
    if (going.has(key)) return going.get(key);
    const v = (/\?v=\w+/.exec((document.querySelector('script[src^="js/defaults.js"]') || {}).src || '') || [''])[0];
    const one = src => new Promise((res, rej) => {
      // (each of these files sets its table whole: what is there already is put back into it)
      const had = { Lines: F1.Lines, Limits: F1.Limits, Premade: F1.Premade };
      const s = document.createElement('script'); s.src = src + v;
      s.onload = () => { for (const k in had) if (had[k] && F1[k] !== had[k]) F1[k] = Object.assign(had[k], F1[k]); res(); };
      s.onerror = () => { s.remove(); rej(new Error(src + ' could not be loaded')); };
      document.head.appendChild(s);
    });
    const p = files.reduce((q, f) => q.then(() => one(f)), Promise.resolve()).finally(() => going.delete(key));
    going.set(key, p); return p;
  }
  // what has to be there before a circuit is built or drawn: null for one of today's, else a promise of its part of
  // the old pack (a real one's own survey is js/realtracks.js's to load)
  T.fetchFor = id => {
    if (T.DEFS.some(d => d.id === id)) return T.oldReady() ? null : pack('old', OLD.slice(0, 6));
    if (T.REAL.some(d => d.id === id && !d.imported)) return F1.Premade && F1.Premade[id] ? null : pack('real', OLD.slice(6));
    return null;
  };
})(typeof window !== 'undefined' ? window : globalThis);
