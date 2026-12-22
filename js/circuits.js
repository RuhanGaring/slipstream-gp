// The circuits written by hand (2026-12-23), each on the brief a circuit designer could have been given: the
// site, how it came to be, the corners it is known by and why they are the shape they are. The data format is
// described in js/circuitkit.js, which builds them; names, countries and blurbs stay in js/tracks.js DEFS (kit: 1).
(function simModule(G) {
  'use strict';
  (G.F1simMods = G.F1simMods || []).push(simModule);
  const F1 = G.F1;
  const C = F1.Circuits = {};

  // KESTREL PARK, England. A bomber station of 1942 on a clay plateau: three runways crossing in a triangle, a
  // perimeter road round them, hangars and the control tower on the north side. A car club raced round the
  // perimeter road from 1949, which is why the fast corners are long and open and follow no plan but the
  // station's. In 1961 the lap was turned back along the main runway: its concrete is the long straight. The frying
  // pan of a bomber's dispersal gave Dispersal its double apex. The slow loop in the south (Barrack, Bomb Dump) was
  // added in 1987 to slow the cars by the houses; the old perimeter road it left still lies outside it.
  // Known for: Hangar, flat for the brave, past the old T2 hangars; Threshold, where the road opens on to a runway
  // 24 m wide and any line will do; Dispersal, two apexes round a circle of concrete; Windsock, the last fast kink.
  // Passing: Threshold, Dispersal at the end of the runway, Tower. Ground: flat, 9 m from the brook to the tower.
  C.kestrel = {
    style: 'park', width: 14, seed: 251, start: 330,
    v: [
      [430, -520, [[170, 2], [125, 3], [210, 2]], 'Hangar', { run: ['grass', 26, 8] }],
      [690, -300, [[95, 1], [62, 2]], 'Beacon', { run: ['gravel', 30, 6] }],
      [700, -92, [[30, 3], [52, 2]], 'Threshold', { run: ['tarmac', 36, 8] }],
      [-430, 105, [[58, 3], [92, 2], [40, 2]], 'Dispersal', { run: ['gravel', 38, 7] }],
      [-330, 400, [[120, 1]], 'Barrack', {}],
      [270, 470, [[26, 3], [38, 2]], 'Bomb Dump', { join: 1 }],
      [300, 560, 30, null, {}],
      [-180, 640, 240, null, {}],
      [-640, 520, [[130, 2], [175, 2]], 'Nissen', {}],
      [-800, 130, [[330, 1]], 'Windsock', {}],
      [-790, -230, [[120, 1], [80, 1]], 'Brook', {}],
      [-600, -430, [[45, 2], [80, 3]], 'Tower', {}],
    ],
    z: [[0, 9], ['Hangar', 8], ['Threshold', 5], ['Dispersal', 3], ['Bomb Dump', 1], ['Nissen', 0], ['Windsock', 3], ['Tower', 8]],
    w: [[0, 15], ['Threshold<-60', 14], ['Threshold>+40', 20], ['Dispersal<-120', 20], ['Dispersal>', 13], ['Nissen', 12], ['Brook', 12], ['Tower>', 14]],
    pit: { side: 1, entry: -300, exit: 260, offset: 24, lane: 9 },
  };
})(typeof window !== 'undefined' ? window : globalThis);
