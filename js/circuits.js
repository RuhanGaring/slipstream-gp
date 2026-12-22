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
      [310, -414, [[150, 2], [112, 3], [200, 2]], 'Hangar', { run: ['grass', 26, 8] }],
      [492, -262, [[210, 1]], null, {}],
      [688, -222, [[90, 2], [56, 3]], 'Beacon', { run: ['gravel', 30, 6], bank: 4 }],
      [664, -58, [[33, 3], [60, 2]], 'Threshold', { run: ['tarmac', 30, 8] }],
      [-447, 111, [[60, 3], [130, 2], [50, 3]], 'Dispersal', { join: 1, run: ['gravel', 34, 7], bank: 1.5 }],
      [-413, 250, 60, null, {}],
      [-129, 344, [[28, 3], [50, 2]], 'Pillbox', {}],
      [-214, 486, [[52, 2], [90, 3]], 'Barrack', { run: ['gravel', 24, 6] }],
      [165, 490, [[120, 1]], null, {}],
      [284, 380, [[80, 2], [52, 2]], 'Blast Pens', { run: ['gravel', 22, 6] }],
      [500, 448, [[24, 3], [44, 3]], 'Bomb Dump', { join: 1, run: ['gravel', 26, 6], bank: -1 }],
      [497, 552, 30, null, {}],
      [86, 640, [[380, 1]], null, {}],
      [-385, 640, [[165, 2], [118, 3], [170, 1]], 'Long Acre', { run: ['gravel', 32, 6], bank: 4 }],
      [-602, 289, [[300, 1]], 'Windsock', {}],
      [-668, 60, [[170, 2], [260, 1]], 'Brook', {}],
      [-748, -128, [[62, 2], [34, 3], [90, 2]], 'Fuel Dump', { run: ['gravel', 26, 6] }],
      [-560, -252, [[210, 1]], null, {}],
      [-508, -386, [[70, 2], [44, 2], [120, 2]], 'Tower', { run: ['tarmac', 22, 6] }],
    ],
    z: [[0, 9], ['Hangar', 7.5], ['Beacon', 10.5], ['Threshold', 6.5], ['Threshold>+420', 2.5], ['Dispersal', 5], ['Pillbox', 6.5], ['Barrack>', 3], ['Blast Pens', 4.5], ['Bomb Dump', 1.5], ['Long Acre<-150', 0], ['Long Acre', 2.5], ['Windsock', 5.5], ['Brook', 2], ['Fuel Dump', 5.5], ['Tower', 9]],
    // (the spoil of the runways that were broken up lies in banks round the lap, and the crowd stands on them)
    land: { mounds: [['Hangar>+30', 'Beacon<+30', 'L', 4.2, 11, 32], ['Threshold>+75', 'Threshold>+330', 'L', 4.6, 12, 36], ['Dispersal<-330', 'Dispersal<-90', 'R', 4, 12, 32], ['Pillbox<-160', 'Pillbox<-30', 'L', 3.4, 9, 26], ['Barrack>+30', 'Blast Pens<-40', 'L', 3, 9, 26], ['Bomb Dump>+80', 'Long Acre<-420', 'L', 3.8, 11, 30], ['Windsock<', 'Brook<-20', 'L', 4, 10, 32], ['Tower>+70', 'Tower>+190', 'L', 3.4, 11, 28]] },
    w: [[0, 15], ['Threshold<-60', 14], ['Threshold>+40', 20], ['Dispersal<-120', 20], ['Dispersal>', 13], ['Long Acre', 12], ['Brook', 12], ['Tower>', 14]],
    runs: [['Threshold>+70', 'Dispersal<-150', 'LR', 'tarmac', 9, 5]], // (the runway's own width, either side of the lap)
    pit: { side: -1, entry: -300, exit: 255, offset: 24, lane: 9 },
    plan: {
      // the lane from the village past the gate; the gate drive to the paddock among the hangars; the perimeter road as
      // it ran before 1961, down the east side, with the bombers' dispersal pans still hanging off it
      roads: [
        { kind: 'public', w: 7, pts: [[-2700, -130], [-2100, -160], [-1600, -270], [-1250, -470], [-1010, -590], [-700, -655], [-300, -640], [120, -655], [470, -640], [800, -545], [1010, -390], [1230, -330], [1650, -300], [2100, -380], [2700, -360]] },
        { kind: 'service', w: 7, pts: [[-120, -648], [-122, -606], [-140, -560], [-150, -520]] },
        { kind: 'service', w: 6, pts: [[-420, -522], [-300, -512], [-150, -520], [40, -532], [200, -528], [330, -515]] },
        { kind: 'service', w: 5, pts: [[790, -548], [806, -480], [800, -390], [770, -330]] },
        { kind: 'service', w: 5, pts: [[-1010, -590], [-930, -470], [-880, -330], [-860, -200]] },
        { kind: 'service', w: 4.5, pts: [[-330, -330], [-120, -300], [160, -318], [400, -300]] },
        { kind: 'old', w: 12, pts: [[735, -190], [752, -40], [770, 130], [742, 300], [655, 445], [560, 520]] },
        { kind: 'old', w: 9, pts: [[760, 40], [800, 34], [834, 14], [866, 30], [870, 66], [840, 84], [806, 70], [800, 34]] },
        { kind: 'old', w: 9, pts: [[768, 200], [806, 214], [838, 200], [872, 216], [872, 252], [840, 268], [810, 250], [806, 214]] },
        { kind: 'old', w: 9, pts: [[690, 395], [724, 428], [756, 430], [780, 456], [764, 488], [730, 486], [716, 456], [724, 428]] },
        { kind: 'old', w: 9, pts: [[-700, 420], [-742, 446], [-776, 440], [-802, 464], [-790, 498], [-756, 500], [-738, 474], [-742, 446]] },
      ],
      runways: [[[905, -95], [-930, 184]], [[-430, -335], [370, 664]], [[440, -250], [60, 726]]],
      stands: [
        { at: -70, len: 230, side: 'R' }, { at: 'Hangar', len: 120, side: 'L', back: 4, kind: 'open', rows: 8 }, { at: 'Beacon', len: 64, side: 'L', kind: 'open', rows: 6 }, { at: 'Threshold', len: 110, side: 'L', kind: 'roof', rows: 12 },
        { at: 'Dispersal<+20', len: 140, side: 'R', kind: 'roof', rows: 10 }, { at: 'Barrack', len: 64, side: 'R', kind: 'open', rows: 6 }, { at: 'Bomb Dump', len: 110, side: 'L', kind: 'open', rows: 12 }, { at: 'Long Acre-40', len: 72, side: 'L', kind: 'open', rows: 8 }, { at: 'Tower', len: 96, side: 'L', kind: 'canopy', rows: 8 },
      ],
      lots: [
        { at: [796, -446], w: 150, h: 84, a: 26 }, { at: [900, -270], w: 90, h: 170, a: 6 }, { at: [-868, -432], w: 90, h: 150, a: 30 }, { at: [-560, -585], w: 150, h: 60, a: -4 },
        { at: [152, -588], w: 130, h: 46, a: -1 }, { at: [-120, 745], w: 210, h: 70, a: 0 },
      ],
      // (red and white where the crowd sits, the station's blue at its own buildings, yellow and black at the two big stops)
      paint: [['Hangar<-40', 'Hangar>+30', 'L', ['#24407e', '#24407e']], ['Beacon<-30', 'Beacon>+20', 'L', ['#b8202c', '#e8e6df']], ['Dispersal<-60', 'Dispersal>+40', 'R', ['#e3b416', '#1b1c1f']], ['Barrack<', 'Barrack>+30', 'R', ['#dcdad2', '#dcdad2']], ['Long Acre<-30', 'Long Acre>+60', 'L', ['#a3242b', '#a3242b']], ['Fuel Dump<-20', 'Fuel Dump>+30', 'L', ['#e3b416', '#1b1c1f']], ['Tower<-30', 'Tower>+40', 'L', ['#24407e', '#e8e6df']]],
      names: 1, spans: [{ at: 'Brook<-150', kind: 'foot', ad: 0 }, { at: 'Threshold>+330', kind: 'arch', ad: 5 }],
      marks: { hangar: { at: ['Hangar<-70', 400, -62], a: -14 }, hangar1: { at: [-330, -566], a: 0 }, hamlet: { at: [330, -800], a: -4 }, wheel: { at: [-770, 60], a: 60 } },
      woods: [
        { poly: [[-1130, 40], [-930, 10], [-800, 215], [-690, 225], [-672, 300], [-760, 400], [-900, 400], [-1010, 470], [-1180, 420]] },
        { poly: [[985, -190], [1090, -205], [1130, -110], [1040, -70], [975, -100]] }, { poly: [[930, 60], [1060, -40], [1190, 60], [1160, 330], [1010, 470], [930, 330]] },
        { poly: [[-790, 560], [-700, 540], [-650, 640], [-610, 740], [-430, 745], [-420, 800], [-620, 900], [-860, 820]] }, { poly: [[250, 740], [470, 690], [640, 640], [720, 760], [520, 880], [280, 860]] },
        { poly: [[-820, -760], [-620, -740], [-560, -860], [-800, -900]] }, { poly: [[-300, -250], [-180, -262], [-160, -190], [-270, -170]], r: 5 },
        { poly: [[560, -190], [630, -190], [632, -110], [548, -92]], r: 5 }, { poly: [[-560, 190], [-500, 180], [-490, 300], [-548, 330]], r: 5 }, { poly: [[330, 480], [420, 500], [400, 545], [300, 552]], r: 5 },
      ],
      rows: [
        { pts: [[-1200, -490], [-1000, -606], [-700, -670], [-300, -655]], gap: 12 }, { pts: [[520, -650], [810, -560], [1020, -404], [1200, -345]], gap: 13 },
        { pts: [[-1200, -80], [-1040, -60], [-900, -10]], gap: 8, r: 5 }, { pts: [[-560, 40], [-470, -20], [-420, -120], [-330, -180]], gap: 9, r: 5 }, // (the brook)
        { pts: [[786, -340], [812, -210], [832, -50], [836, 70]], gap: 11, r: 6.5 }, { pts: [[905, 20], [915, 210], [890, 420], [800, 560]], gap: 12, r: 6 }, { pts: [[-520, 20], [-570, 110], [-600, 200]], gap: 9, r: 5 }, // (the old field boundary's oaks, what stands behind Beacon from the car)
        { pts: [[-440, 780], [-100, 800], [250, 780]], gap: 7, r: 3.2 }, { pts: [[-176, -640], [-178, -560]], gap: 10, r: 5 }, { pts: [[-66, -640], [-70, -560]], gap: 10, r: 5 },
      ],
      blocks: [
        { at: [-1080, -640], w: 13, h: 9, a: 28 }, { at: [-1050, -680], w: 30, h: 14, a: 28, kind: 'barn', hgt: 6 }, { at: [-1100, -690], w: 22, h: 12, a: -62, kind: 'barn', hgt: 5.5 },
        { at: [-98, -628], w: 9, h: 5, a: 0, kind: 'shed', hgt: 3.2 }, { at: [40, -566], w: 46, h: 13, a: -1, kind: 'office', hgt: 7 }, { at: [250, -575], w: 30, h: 11, a: 4, kind: 'office', hgt: 6.5 },
        // what a driver steers by: the beacon mast over the second corner, the water tower past the runway's end, the old
        // aircraft on its pan at Dispersal, the farm at Long Acre, the fuel tanks, the watch office at the last corner
        { at: ['Beacon<-70', 215, -16], w: 5, h: 5, kind: 'beacon', hgt: 26 }, { at: ['Threshold<-70', 215, 34], w: 9, h: 9, kind: 'water', hgt: 24 },
        { at: ['Dispersal<-70', 66, -62], w: 30, h: 22, a: 28, kind: 'plane' },
        { at: ['Pillbox<-70', 62, 29], w: 8, h: 8, a: 0, kind: 'pillbox' }, { at: ['Pillbox<-70', 178, -28], w: 24, h: 8, a: 20, kind: 'nissen' },
        { at: ['Long Acre<-70', 330, -30], w: 20, h: 8, kind: 'silo', hgt: 12 }, { at: ['Long Acre<-70', 335, 4], w: 34, h: 16, a: 8, kind: 'barn', hgt: 6.5 }, { at: ['Long Acre<-70', 372, 36], w: 14, h: 9, a: -10 },
        { at: ['Windsock<-60', 190, -26], w: 6, h: 6, kind: 'windsock' }, { at: ['Fuel Dump<-70', 200, 6], w: 44, h: 18, kind: 'tank' }, { at: ['Tower<-70', 196, 0], w: 16, h: 14, kind: 'watch' },
        // (race week behind the barriers: the camera trucks and the club's tents on the old concrete past the runway's end, the
        // marshals' and fire crews' post by the southern runway, the caterers behind Long Acre)
        { at: ['Threshold<-70', 262, -46], w: 52, h: 15, a: 8, kind: 'rigs', hgt: 4 }, { at: ['Threshold<-70', 300, -14], w: 40, h: 9, a: 4, kind: 'marquee', hgt: 5 }, { at: ['Beacon<-70', 262, 22], w: 40, h: 9, a: -12, kind: 'marquee', hgt: 5 }, { at: ['Beacon<-70', 292, -40], w: 46, h: 15, a: 6, kind: 'rigs', hgt: 4 },
        { at: ['Dispersal<-70', 250, 40], w: 46, h: 15, a: -6, kind: 'rigs', hgt: 4 }, { at: ['Dispersal<-70', 268, -6], w: 20, h: 9, a: 3, kind: 'shed', hgt: 3.4 }, { at: ['Long Acre<-70', 270, -44], w: 36, h: 9, a: 5, kind: 'marquee', hgt: 5 },
        // (the station's barrack huts, in rows inside the corner named after them)
        { at: [-95, 408], w: 26, h: 8, a: 8, kind: 'nissen' }, { at: [-60, 413], w: 26, h: 8, a: 8, kind: 'nissen' }, { at: [-92, 426], w: 26, h: 8, a: 8, kind: 'nissen' }, { at: [-57, 431], w: 26, h: 8, a: 8, kind: 'nissen' }, { at: [-22, 437], w: 26, h: 8, a: 8, kind: 'nissen' },
      ],
      // the farms round the old camp, and hay cut on the grass between the runways
      clear: [{ poly: [[-470, -628], [440, -628], [560, -520], [470, -440], [-560, -440], [-640, -520]] }],
      farm: { a: 8, size: 5.5, kinds: { wheat: 3, green: 3, barley: 2.5, plough: 1.5, hay: 2 }, margin: 1300, wide: 1, hedge: 0.6 },
      fields: [
        { poly: [[-120, -240], [330, -215], [300, -62], [-80, -48]], kind: 'hay' }, { poly: [[20, 100], [240, 72], [205, 250], [125, 260]], kind: 'hay' }, { poly: [[410, 95], [680, 70], [690, 280], [380, 320]], kind: 'hay' },
      ],
      scatter: 16, rim: 0, belt: 0.22,
    },
  };

  // SIERRA ALTA, Spain. A side valley under a mountain pass. Cars and motorcycles raced up the pass road from 1954; when
  // the new road was cut round the hill in 1971 the old one was closed into a lap: the climb is still the pass road,
  // three traverses with a hairpin at each end, and the way down was built new along a dry stream bed.
  // Known for: Las Revueltas, the two hairpins of the old road one above the other, the lower in full view of the upper;
  // Cumbre, where the road goes over the top against the sky; Antena, a left that opens and opens as the road drops away nine per
  // cent, and Barranco at the bottom of it, a kink no one lifts for in the dry; Olivar, tightening under the terraces.
  // Passing: Molino after the start straight, Revuelta Baja, Olivar. Climb 60 m, the lap runs against the clock.
  C.sierra = {
    style: 'mountain', width: 12, seed: 202, start: 330,
    v: [
      [612, 372, [[46, 2], [30, 3]], 'Molino', { run: ['gravel', 28, 6], bank: 3 }],
      [650, 232, [[34, 3], [66, 2]], 'Las Eras', { run: ['gravel', 18, 6] }],
      [452, 222, [[230, 1], [170, 1]], null, { run: ['grass', 9, 4] }],
      [250, 118, [[260, 1]], null, { run: ['grass', 9, 4] }],
      [38, 82, [[17, 3], [23, 2]], 'Revuelta Baja', { join: 1, run: ['gravel', 14, 5], bank: 5 }],
      [54, 34, 17, null, {}],
      [262, 22, [[340, 1], [240, 1]], null, { run: ['grass', 9, 4] }],
      [566, -88, [[24, 2], [17, 3]], 'Revuelta Alta', { join: 1, run: ['gravel', 14, 5], bank: 5 }],
      [552, -142, 17, null, {}],
      [372, -156, [[150, 2], [230, 2]], null, { run: ['grass', 9, 4] }],
      [176, -232, [[82, 2], [130, 1]], null, { run: ['grass', 9, 4] }],
      [22, -316, [[105, 2], [66, 2]], 'Cumbre', { run: ['gravel', 16, 6] }],
      [-168, -300, [[230, 1]], 'Collado', { run: ['grass', 9, 4] }],
      [-430, -316, [[42, 2], [92, 3], [190, 2]], 'Antena', { run: ['gravel', 24, 6], bank: 3 }],
      [-500, -10, [[230, 1]], 'Barranco', { run: ['grass', 12, 5] }],
      [-742, 190, [[72, 2], [34, 4]], 'Olivar', { run: ['gravel', 28, 6], bank: 3 }],
      [-560, 300, [[30, 2], [56, 2]], 'Ermita', { run: ['gravel', 18, 6] }],
      [-612, 470, [[64, 1], [36, 3]], 'Puente', { run: ['tarmac', 18, 6] }],
      [-330, 456, [[120, 2], [180, 1]], 'La Vega', { run: ['gravel', 18, 6] }],
      [-196, 392, [[150, 1], [210, 1]], null, { run: ['grass', 9, 4] }],
    ],
    z: [[0, 3], ['Molino', 2.5], ['Las Eras>', 9], ['Revuelta Baja<-60', 25], ['Revuelta Baja', 26.5], ['Revuelta Baja>+70', 29], ['Revuelta Alta<-110', 45.5], ['Revuelta Alta', 47.5], ['Revuelta Alta>+130', 49.5], ['Cumbre', 61.5], ['Collado', 62], ['Antena<-110', 60.5], ['Antena', 55.5], ['Barranco', 32], ['Olivar', 17], ['Ermita', 10], ['Puente', 4]],
    w: [[0, 14], ['Molino<', 14], ['Las Eras', 12], ['Revuelta Baja', 13], ['Revuelta Alta', 13], ['Collado', 11.5], ['Antena', 13], ['Barranco', 12], ['Olivar<-40', 12], ['Olivar', 13], ['Ermita', 11.5], ['Puente>', 14]],
    land: { spots: [[300, -640, 116], [-250, -700, 118], [-820, -460, 84], [900, -350, 104], [860, 120, 34], [0, 640, -8], [-900, 640, -9], [900, 640, -5], [-150, 60, 22], [-300, 250, 7]], rim: 40, rough: 3, wave: 260, cut: 0.9, fill: 0.62 },
    pit: { side: 1, entry: -330, exit: 235, offset: 23, lane: 9 },
    plan: {
      // the valley road from the village; the new pass road of 1971 round the shoulder of the hill, which the old one, now
      // closed, still climbs to meet from the top of the lap; the drive to the paddock on the only flat ground there is
      roads: [
        { kind: 'public', w: 7, pts: [[-1350, 480], [-1130, 560], [-880, 590], [-560, 565], [-260, 560], [60, 530], [380, 520], [640, 540], [800, 480], [870, 340], [860, 150], [800, -20], [805, -190], [720, -340], [540, -430], [330, -455], [150, -520], [0, -620], [-140, -700], [-300, -860]] },
        { kind: 'old', w: 6.5, pts: [[-200, -350], [-215, -420], [-190, -490], [-120, -540], [-60, -590]] },
        { kind: 'old', w: 6.5, pts: [[690, 520], [688, 470], [676, 436]] },
        { kind: 'service', w: 6, pts: [[150, 526], [146, 495], [160, 468], [260, 462], [400, 456]] }, { kind: 'service', w: 6, pts: [[146, 480], [60, 470], [-20, 456]] },
        { kind: 'service', w: 4.5, pts: [[-880, 590], [-870, 480], [-858, 340], [-862, 200], [-820, 80], [-700, -40], [-610, -170], [-560, -330]] },
        { kind: 'service', w: 4, pts: [[-120, 330], [-60, 250], [-90, 160], [-70, 80]] },
      ],
      stands: [
        { at: -60, len: 220, side: 'L' }, { at: 'Molino', len: 72, side: 'R', kind: 'open', rows: 10 }, { at: 'Revuelta Baja', len: 80, side: 'L', kind: 'open', rows: 12 }, { at: 'Revuelta Alta', len: 56, side: 'R', kind: 'open', rows: 6 }, { at: 'Olivar', len: 96, side: 'R', kind: 'canopy', rows: 8 }, { at: 'Puente', len: 72, side: 'R', kind: 'roof', rows: 8 },
      ],
      lots: [{ at: [270, 610], w: 230, h: 90, a: 0 }, { at: [-90, 610], w: 170, h: 60, a: -5 }, { at: [560, 480], w: 110, h: 50, a: 2 }, { at: [-980, 480], w: 90, h: 120, a: 12 }],
      paint: [['Molino<-30', 'Molino>+20', 'R', ['#b8202c', '#e8e6df']], ['Revuelta Baja<-30', 'Revuelta Baja>+20', 'L', ['#e3b416', '#1b1c1f']], ['Revuelta Alta<-30', 'Revuelta Alta>+20', 'R', ['#dcdad2', '#dcdad2']], ['Cumbre<-20', 'Cumbre>+20', 'R', ['#24407e', '#24407e']], ['Antena<-20', 'Antena>+30', 'R', ['#b8202c', '#e8e6df']], ['Olivar<-30', 'Olivar>+40', 'R', ['#2f6b45', '#2f6b45']], ['Puente<-30', 'Puente>+30', 'R', ['#a3242b', '#a3242b']]],
      names: 1, spans: [{ at: 'Las Eras>+90', kind: 'foot', ad: 0 }, { at: 'Puente>+190', kind: 'arch', ad: 3 }],
      marks: { mast: { at: ['Antena<-70', 260, 30] }, hamlet: { at: [-1080, 330], a: 12 } },
      blocks: [
        // the three windmills over the first corner, one alone on the ridge; the threshing floors; the road mender's house
        // at the lower hairpin; the watch tower over the pass; the farm among the olives; the chapel; the bridge keeper's
        { at: ['Molino<-70', 215, -8], w: 8, h: 8, kind: 'windmill' }, { at: ['Molino<-70', 262, 34], w: 8, h: 8, kind: 'windmill' }, { at: ['Molino<-70', 236, 78], w: 8, h: 8, kind: 'windmill' },
        { at: ['Las Eras<-60', 150, 12], w: 20, h: 26, kind: 'era' }, { at: ['Las Eras<-60', 176, -26], w: 20, h: 26, kind: 'era' }, { at: ['Las Eras<-60', 205, 20], w: 18, h: 9, kind: 'ruin', hgt: 4.5 },
        { at: ['Revuelta Baja<-70', 170, -6], w: 16, h: 9, kind: 'house', hgt: 6.4 }, { at: ['Revuelta Baja<-70', 174, 20], w: 12, h: 8, kind: 'barn', hgt: 4.6 },
        { at: ['Revuelta Alta<-70', 190, 10], w: 22, h: 12, kind: 'ruin', hgt: 6 }, { at: ['Cumbre<-70', 235, 6], w: 9, h: 9, kind: 'tower', hgt: 15 },
        { at: ['Antena<-70', 236, 44], w: 9, h: 5, kind: 'shed', hgt: 3 }, { at: ['Barranco<-60', 300, -40], w: 16, h: 9, kind: 'ruin', hgt: 5 },
        { at: ['Olivar<-70', 235, 12], w: 26, h: 12, kind: 'house', hgt: 7 }, { at: ['Olivar<-70', 246, -18], w: 22, h: 10, kind: 'barn', hgt: 5.5 },
        { at: ['Ermita<-60', 160, 6], w: 15, h: 9, kind: 'chapel', hgt: 7 }, { at: ['Puente<-60', 178, 4], w: 15, h: 9, kind: 'house', hgt: 6 }, { at: ['La Vega<-70', 250, 34], w: 30, h: 18, kind: 'tank' },
        { at: [120, 545], w: 9, h: 5, a: 0, kind: 'shed', hgt: 3.2 }, { at: [330, 478], w: 40, h: 12, a: -1, kind: 'office', hgt: 7 },
      ],
      woods: [
        // (the oak wood of the pass, down to the lap on one side and to the road on the other)
        { poly: [[-660, -470], [-620, -650], [-420, -705], [-190, -650], [-60, -610], [110, -530], [300, -450], [470, -425], [640, -360], [730, -265], [560, -245], [420, -265], [250, -350], [90, -395], [-130, -395], [-250, -415], [-340, -395], [-450, -370], [-520, -320], [-560, -200], [-760, -185], [-830, -310], [-740, -420]], gap: 9.5 }, { poly: [[640, -195], [745, -245], [795, -120], [806, 0], [690, 38], [640, -20]] },
        { poly: [[-330, -205], [-170, -215], [-40, -200], [70, -140], [20, -70], [-60, -44], [-200, -28], [-300, -50], [-385, -110]] },
        // (the olive groves begin where the oaks end)
        { poly: [[-420, -70], [-300, -42], [-200, -20], [-60, -36], [-50, 60], [-140, 180], [-250, 250], [-340, 330], [-480, 300], [-600, 210], [-440, 70]], grid: 4, gap: 9.5, r: 2.9 }, { poly: [[-1160, -60], [-900, -120], [-760, -30], [-880, 120], [-900, 260], [-1120, 230]], grid: 24, gap: 9.5, r: 2.9 },
        { poly: [[40, 210], [240, 200], [430, 280], [420, 330], [60, 330]], grid: 78, gap: 9.5, r: 2.9 }, { poly: [[694, 44], [808, 6], [838, 200], [828, 300], [730, 320]], grid: 10, gap: 9.5, r: 2.9 }, { poly: [[830, -90], [1000, -130], [1180, -80], [1200, 300], [1000, 350], [872, 300], [866, 120]], grid: 40, gap: 9.5, r: 2.9 },
      ],
      // olives in their rows, one direction to each owner's plot, the terraces they stand on, and small dry fields on the valley floor
      far: [0.5, 0.44, 0.23, 0.45],
      farm: { a: -4, size: 2.8, kinds: { wheat: 4, straw: 4, vine: 1.5, fallow: 3, hay: 2, plough: 0.7, '-': 1.6 }, margin: 900, wide: 1, hedge: 0.12, slope: 0.09 },
      fields: [
        { poly: [[-250, 330], [-140, 335], [-130, 250], [-260, 240]], kind: 'plough' },
      ],
      dry: [
        { pts: [[-410, -20], [-340, -30], [-280, -10]] }, { pts: [[-430, 30], [-350, 24], [-262, 40]] }, { pts: [[-450, 84], [-350, 78], [-256, 92]] }, { pts: [[-500, 134], [-380, 132], [-262, 146]] }, { pts: [[-560, 188], [-400, 190], [-276, 200]] }, { pts: [[-560, 236], [-420, 246], [-300, 250]] },
        { pts: [[-880, -60], [-900, 60], [-896, 180]] }, { pts: [[-950, -80], [-970, 60], [-960, 200]] }, { pts: [[-1030, -60], [-1050, 80], [-1030, 210]] }, { pts: [[120, 200], [240, 215], [330, 250], [420, 300]] }, { pts: [[80, 250], [220, 270], [340, 300]] }, { pts: [[260, 60], [330, 40], [420, 10], [500, -10]], h: 1.4 },
        { pts: [[-212, -350], [-228, -420], [-200, -497], [-126, -548]], h: 0.8 }, { pts: [[700, 60], [760, 120], [790, 230]] }, { pts: [[720, 40], [840, 30]] },
      ],
      rows: [{ pts: [[-1130, 575], [-880, 604], [-560, 580], [-260, 575]], gap: 14, r: 4.5 }, { pts: [[-820, 640], [-560, 640], [-540, 900]], gap: 11, r: 4 }],
      scatter: 110, rim: 0, belt: 0.1,
    },
  };

  // QASR AL RIMAL, Arabian Gulf. Named for the mud-brick fort on its rock that stands in the middle of it, the reason the
  // ground was free. Drawn in one winter, 2003, for television and for night: straight lines set out by surveyors on a
  // gravel plain, a big stop at the end of each, asphalt where other places have grass. The one part that is not drawn
  // with a ruler is the middle, where the road has to go round the rock and through the palms at its foot.
  // The inner road that cuts the lap in two is the club circuit; school cars use it all week.
  // Known for: Al Bab, the great square of asphalt at the end of the straight; Wadi, downhill into a hairpin on the dry
  // river's bank; Al Qasr, the long right round the fort that never stops tightening; Sabkha, the kink on the salt flat.
  // Passing: Al Bab, Wadi, Qafila. Ground: 14 m from the wadi to the foot of the fort.
  C.rimal = {
    style: 'modern', width: 15, seed: 234, start: 420,
    v: [
      [760, -250, [[24, 2], [48, 3]], 'Al Bab', { run: ['tarmac', 44, 10] }],
      [672, -110, [[70, 2], [110, 1]], null, { run: ['tarmac', 20, 8] }],
      [830, 40, [[95, 2], [150, 2]], 'Nakheel', { run: ['tarmac', 26, 8] }],
      [1120, 640, [[20, 3], [26, 2]], 'Wadi', { join: 1, run: ['tarmac', 40, 10], bank: 2 }],
      [1070, 668, 20, null, {}],
      [840, 420, [[72, 2], [100, 2]], 'Burj', { run: ['tarmac', 24, 8] }],
      [622, 436, [[46, 2], [70, 2]], null, { run: ['tarmac', 24, 8] }],
      [470, 700, [[138, 2], [96, 2], [58, 3]], 'Al Qasr', { join: 1, run: ['tarmac', 34, 8], bank: 2 }],
      [205, 590, [[54, 1]], null, {}],
      [262, 318, [[24, 3], [40, 2]], 'Souq', { run: ['tarmac', 26, 8] }],
      [-10, 300, [[92, 2], [66, 2], [120, 1]], 'Diwan', { run: ['tarmac', 24, 8] }],
      [-128, 508, [[58, 2], [120, 2]], null, { run: ['tarmac', 26, 8] }],
      [-420, 520, [[320, 1]], null, { run: ['tarmac', 14, 8] }],
      [-800, 610, [[26, 2], [46, 3]], 'Qafila', { run: ['tarmac', 42, 10] }],
      [-812, 330, [[230, 1]], 'Sabkha', { run: ['tarmac', 22, 8] }],
      [-690, 118, [[84, 2], [64, 2], [130, 2]], 'Al Rimal', { run: ['tarmac', 32, 8] }],
    ],
    z: [[0, 6], ['Al Bab', 8], ['Nakheel', 7], ['Wadi', -4], ['Burj', 3], ['Al Qasr<', 8], ['Al Qasr', 10], ['Souq', 7], ['Diwan', 5], ['Qafila', 1], ['Sabkha', 1], ['Al Rimal', 4]],
    w: [[0, 16], ['Al Bab<', 17], ['Nakheel', 15], ['Wadi', 16], ['Burj', 14], ['Souq', 14], ['Qafila', 16], ['Al Rimal>', 16]],
    // (what was dug out of the run-off areas was thrown up behind them)
    land: { mounds: [['Al Bab>+75', 'Nakheel<-30', 'L', 4.4, 12, 34], ['Nakheel>+40', 'Nakheel>+270', 'L', 4, 12, 34], ['Wadi<-330', 'Wadi<-80', 'L', 4.6, 12, 36], ['Burj>+20', 'Al Qasr<-110', 'R', 3.6, 11, 28], ['Diwan<-20', 'Diwan>+130', 'L', 4, 11, 30], ['Qafila<-360', 'Qafila<-80', 'L', 4.6, 12, 36], ['Qafila>+75', 'Sabkha', 'L', 3.8, 12, 32], ['Al Rimal<-180', 'Al Rimal<-10', 'L', 4.2, 12, 34]], spots: [[330, 470, 22], [1330, 760, -12], [1250, 200, 2], [-1100, 200, 0], [-1000, 900, 6], [300, -700, 8], [1100, -600, 12], [200, 1050, 4]], rim: 10, rough: 1.6, wave: 340 },
    pit: { side: 1, entry: -360, exit: 300, offset: 27, lane: 10 },
    plan: {
      // the airport highway, its roundabout and the car parks in a grid; over the lap by a bridge to the paddock; the two
      // inner roads that make the club circuit; the old caravan track from the fort's gate to the wells
      roads: [
        { kind: 'public', w: 8, pts: [[-2800, 60], [-2200, -50], [-1600, -160], [-1100, -240], [-500, -370], [100, -520], [700, -680], [1500, -880], [2200, -1050], [2800, -1200]] }, { kind: 'public', w: 8, pts: [[-2796, 38], [-2196, -72], [-1596, -182], [-1104, -262], [-505, -392], [95, -542], [695, -702], [1496, -902], [2196, -1072], [2796, -1222]] },
        { kind: 'public', w: 7, pts: [[-330, -412], [-318, -360], [-306, -310]] }, { kind: 'public', w: 7, pts: [[-306, -310], [-284, -300], [-272, -278], [-284, -256], [-306, -246], [-328, -256], [-340, -278], [-328, -300], [-306, -310]] },
        { kind: 'service', w: 7, pts: [[-306, -246], [-300, -190], [-286, -130]] }, { kind: 'service', w: 7, pts: [[-272, -278], [-120, -300], [80, -350], [300, -404], [520, -458]] },
        { kind: 'service', w: 7, pts: [[-232, 118], [-190, 130], [-60, 92], [80, 58], [240, 40], [420, -4]] }, { kind: 'service', w: 6, pts: [[240, 40], [270, 110], [360, 130], [470, 105]] },
        { kind: 'old', w: 12, pts: [[884, 196], [770, 236], [600, 232], [450, 250], [330, 292]] }, { kind: 'old', w: 12, pts: [[6, 296], [-70, 210], [-190, 172], [-330, 160], [-440, 120], [-500, 100]] },
        { kind: 'service', w: 5, pts: [[1180, 700], [1240, 560], [1200, 380], [1090, 190], [1000, 20], [900, -160], [860, -240]] }, { kind: 'service', w: 5, pts: [[352, 440], [346, 390], [380, 330], [440, 270]] },
      ],
      stands: [
        { at: -110, len: 340, side: 'L' }, { at: 'Al Bab', len: 130, side: 'L', kind: 'roof', rows: 14 }, { at: 'Wadi', len: 110, side: 'L', kind: 'canopy', rows: 10 }, { at: 'Al Qasr', len: 120, side: 'L', kind: 'open', rows: 8 }, { at: 'Souq', len: 64, side: 'R', kind: 'canopy', rows: 6 }, { at: 'Qafila', len: 110, side: 'L', kind: 'open', rows: 10 },
      ],
      lots: [
        { at: [-120, -390], w: 230, h: 96, a: -14 }, { at: [150, -455], w: 230, h: 96, a: -14 }, { at: [420, -520], w: 230, h: 96, a: -14 }, { at: [-60, -250], w: 190, h: 70, a: -14 }, { at: [170, -308], w: 190, h: 70, a: -14 }, { at: [130, 100], w: 120, h: 50, a: -14 },
      ],
      paint: [['Al Bab<-30', 'Al Bab>+40', 'L', ['#b8202c', '#e8e6df']], ['Wadi<-40', 'Wadi>+40', 'L', ['#e3b416', '#1b1c1f']], ['Burj<-20', 'Burj>+30', 'R', ['#24407e', '#24407e']], ['Al Qasr<', 'Al Qasr>+30', 'L', ['#b98a4a', '#b98a4a']], ['Souq<-30', 'Souq>+20', 'R', ['#dcdad2', '#dcdad2']], ['Qafila<-40', 'Qafila>+40', 'L', ['#b8202c', '#e8e6df']]],
      names: 1, spans: [{ at: 'Al Rimal>+400', kind: 'road', ad: 1 }, { at: 'Diwan>+330', kind: 'arch', ad: 4 }, { at: 'Nakheel>+260', kind: 'foot', ad: 2 }],
      marks: { hotel: { at: [330, 170], a: -14 }, sakhir: { at: ['Al Bab<-70', 236, -4], a: -14 } },
      blocks: [
        { at: [345, 490], w: 54, h: 46, a: 12, kind: 'fort', hgt: 10 },
        { at: ['Nakheel<-70', 185, -62], w: 18, h: 12, kind: 'barjeel', hgt: 6 }, { at: ['Wadi<-70', 210, -10], w: 9, h: 9, kind: 'water', hgt: 26 }, { at: ['Burj<-70', 200, 8], w: 6, h: 6, kind: 'beacon', hgt: 34 },
        { at: ['Souq<-70', 175, 12], w: 20, h: 12, kind: 'barjeel', hgt: 7 }, { at: ['Souq<-70', 182, -14], w: 16, h: 11, kind: 'barjeel', hgt: 5 }, { at: ['Souq<-70', 200, 34], w: 18, h: 11, kind: 'barjeel', hgt: 6 }, { at: ['Souq<-70', 212, 8], w: 16, h: 12, kind: 'barjeel', hgt: 8 },
        { at: ['Diwan<-70', 185, 4], w: 40, h: 16, kind: 'office', hgt: 11 }, { at: ['Qafila<-70', 210, 4], w: 60, h: 10, kind: 'tent' }, { at: ['Qafila<-70', 240, -34], w: 32, h: 10, kind: 'tent' }, { at: ['Sabkha<-70', 330, -20], w: 44, h: 18, kind: 'tank' },
        { at: ['Al Rimal<-70', 220, -10], w: 20, h: 12, kind: 'barjeel', hgt: 7 }, { at: ['Al Rimal<-70', 232, 18], w: 16, h: 12, kind: 'barjeel', hgt: 6 },
        { at: ['Al Bab<-70', 268, -26], w: 52, h: 15, a: 6, kind: 'rigs', hgt: 4 }, { at: ['Al Bab<-70', 300, 14], w: 44, h: 9, a: 6, kind: 'marquee', hgt: 5 }, { at: ['Nakheel<-70', 270, -74], w: 46, h: 15, a: -5, kind: 'rigs', hgt: 4 }, { at: ['Wadi<-70', 296, 30], w: 46, h: 15, a: 4, kind: 'rigs', hgt: 4 },
        { at: ['Diwan<-70', 262, -30], w: 40, h: 9, a: 4, kind: 'marquee', hgt: 5 }, { at: ['Burj<-70', 236, 40], w: 40, h: 9, a: 0, kind: 'marquee', hgt: 5 },
        { at: [-816, -142], w: 330, h: 150, a: 10, kind: 'solar' }, { at: [-306, -200], w: 10, h: 6, a: 0, kind: 'shed', hgt: 3.4 }, { at: [330, -350], w: 60, h: 16, a: -14, kind: 'office', hgt: 9 },
      ],
      // the date gardens at the rock's foot, planted square, and the young ones the circuit put in at Nakheel
      woods: [
        { poly: [[520, 300], [640, 282], [790, 290], [800, 370], [620, 385], [560, 400], [500, 370]], grid: 6, gap: 10, r: 5 }, { poly: [[900, -60], [1010, 0], [1110, 160], [1040, 170], [940, 40]], grid: 32, gap: 11, r: 5 }, { poly: [[420, 280], [500, 280], [470, 350], [410, 350]], grid: 6, gap: 10, r: 5 },
      ],
      rows: [{ pts: [[-250, -310], [300, -440], [560, -505]], gap: 13, r: 4.5 }, { pts: [[-286, -230], [-278, -140]], gap: 11, r: 4.5 }, { pts: [[-150, 150], [60, 90]], gap: 13, r: 4.5 }, { pts: [[1010, -330], [1000, -200], [1030, -80]], gap: 14, r: 4.5 }, { pts: [[-960, 720], [-985, 560], [-980, 380]], gap: 14, r: 4.5 }],
      fields: [
        { poly: [[-1330, 180], [-900, 150], [-880, 480], [-1290, 560]], kind: 'salt' }, { poly: [[1200, 330], [1260, 320], [1290, 620], [1210, 640]], kind: 'wadi' }, { poly: [[1210, 640], [1290, 620], [1200, 900], [1130, 860]], kind: 'wadi' }, { poly: [[1130, 860], [1200, 900], [960, 1150], [900, 1090]], kind: 'wadi' }, { poly: [[1200, 330], [1260, 320], [1330, 60], [1280, 40]], kind: 'wadi' },
      ],
      scatter: 9, rim: 0, belt: 0,
    },
  };

  // AUTODROMO DI VARENNA, Italy. The walled hunting park of a summer palace above the lake. Its avenues were cut in 1784
  // and all run to the Rondo, the round clearing where the hunt gathered. The automobile club leased the park in 1924
  // and was forbidden to fell an avenue, so the straights are the avenues and the corners are where the road changes from
  // one to the next. At Muraglia the first lap ran straight on along the park wall; the chicane by the gate was cut in
  // front of it in 1973, and the old straight still lies beside it, fenced off.
  // Known for: Cancello, 340 km/h down to 80 between the gate lodges; Muraglia, flat out for a quarter of a circle along
  // the park wall; Lago, tightening downhill to the water; Rondo, down one avenue, round the hunters' circle and out by
  // another; Querce, fast between oaks older than the palace.
  // Passing: Cancello, Ghiacciaia, Villa. Ground: 12 m down from the palace to the lake.
  C.varenna = {
    style: 'park', width: 13, seed: 232, start: 560,
    v: [
      [-600, 604, [[17, 2], [26, 2]], 'Cancello', { run: ['gravel', 30, 6] }],
      [-642, 520, [[22, 2], [38, 2]], null, { run: ['gravel', 18, 6] }],
      [-1010, 420, [[250, 2], [180, 2]], 'Muraglia', { run: ['gravel', 34, 6], bank: 3 }],
      [-850, -270, [[34, 2], [58, 2]], 'Ghiacciaia', { run: ['gravel', 32, 6] }],
      [-590, -262, [[120, 2], [84, 2]], null, { run: ['grass', 20, 6] }],
      [-520, -560, [[150, 2], [78, 3], [120, 1]], 'Lago', { run: ['gravel', 28, 6], bank: 2 }],
      [-230, -498, [[230, 1]], null, { run: ['grass', 12, 6] }],
      [-20, -540, [[92, 2], [56, 2]], 'Bosco', { run: ['grass', 22, 6] }],
      [-26, 66, [[76, 2], [70, 2]], 'Rondò', { join: 1, run: ['gravel', 26, 6], bank: 2 }],
      [130, 62, [[74, 2], [104, 1], [150, 1]], null, { run: ['grass', 26, 6] }],
      [480, -320, [[62, 2], [44, 2], [80, 2]], 'Scuderie', { run: ['gravel', 28, 6] }],
      [930, 90, [[92, 2], [130, 1]], 'Querce', { run: ['gravel', 24, 6] }],
      [1136, 120, [[76, 2], [116, 2]], null, { run: ['gravel', 28, 6], bank: 3 }],
      [1110, 510, [[50, 3], [90, 3]], 'Villa', { run: ['gravel', 38, 6], bank: 3 }],
    ],
    z: [[0, 11], ['Cancello', 10], ['Muraglia', 8.5], ['Ghiacciaia', 5], ['Lago', 1], ['Bosco', 4], ['Rondò', 10], ['Scuderie', 7.5], ['Querce', 11.5], ['Villa', 13.5]],
    w: [[0, 14], ['Cancello', 12], ['Muraglia', 13], ['Lago', 12], ['Rondò', 13], ['Rondò>-20', 15.4], ['Rondò>+110', 15], ['Rondò>+300', 13], ['Scuderie', 12], ['Querce', 12.5], ['Querce>+215', 15.2], ['Querce>+300', 15], ['Villa', 14]],
    land: { mounds: [['Cancello>+90', 'Muraglia<-20', 'L', 3.4, 10, 28], ['Ghiacciaia<-300', 'Ghiacciaia<-60', 'L', 3.6, 10, 28], ['Lago>+30', 'Bosco<-60', 'L', 3.6, 10, 28], ['Scuderie>+60', 'Scuderie>+230', 'L', 3.8, 10, 30], ['Querce<', 'Querce>+60', 'L', 3.4, 10, 28], ['Villa>+85', 'Villa>+260', 'L', 4, 10, 30]], spots: [[-700, -900, -11], [-500, -1100, -12], [-950, -1000, -10], [-120, -860, 3], [-1250, -760, 4], [600, -700, 9], [1500, 300, 18], [900, 900, 17], [-200, 900, 12], [-1400, 300, 9], [200, 100, 10]], rim: 14, rough: 1.6, wave: 320 },
    pit: { side: 1, entry: -300, exit: 280, offset: 24, lane: 9 },
    plan: {
      // the state road outside the wall; the drive from the gate under its limes to the paddock; the avenues that the lap
      // does not use, still there as gravel rides, all of them pointing at the Rondo; the lap's first straight, unused since 1973
      roads: [
        { kind: 'public', w: 7, pts: [[-2700, 830], [-2050, 810], [-1500, 760], [-1100, 745], [-600, 740], [0, 715], [600, 680], [1150, 650], [1330, 560], [1370, 300], [1360, -100], [1300, -500], [1330, -900], [1450, -1400], [1420, -2000]] },
        { kind: 'service', w: 7, pts: [[-60, 717], [-64, 660], [-70, 612]] }, { kind: 'service', w: 6, pts: [[-260, 520], [-100, 500], [80, 490], [260, 486]] }, { kind: 'service', w: 6, pts: [[60, 490], [58, 420], [60, 330], [62, 180]] },
        // (the bridge over the straight, the only way into the park for a lorry on a race day)
        { kind: 'service', w: 6.5, pts: [[377, 692], [378, 672], [377, 650]] }, { kind: 'service', w: 6.5, pts: [[371, 452], [350, 436], [310, 446], [260, 486]] },
        { kind: 'service', w: 5, pts: [[-30, -30], [-240, -80], [-480, -150], [-560, -200]] }, { kind: 'service', w: 5, pts: [[62, -90], [70, -250], [90, -430], [110, -700]] }, { kind: 'service', w: 5, pts: [[140, 40], [400, 130], [700, 230], [1040, 330]] }, { kind: 'service', w: 5, pts: [[-10, 90], [-260, 220], [-560, 370]] },
        { kind: 'old', w: 11, pts: [[-690, 607], [-800, 600], [-930, 560], [-1040, 480], [-1090, 380]] },
        { kind: 'service', w: 5, pts: [[62, -90], [100, -80], [122, -44], [118, -4], [92, 22], [54, 24], [24, 4], [14, -34], [28, -72], [62, -90]] },
      ],
      stands: [
        { at: -70, len: 260, side: 'L' }, { at: 'Cancello', len: 100, side: 'L', kind: 'roof', rows: 12 }, { at: 'Ghiacciaia', len: 72, side: 'L', kind: 'open', rows: 6 }, { at: 'Lago', len: 64, side: 'L', kind: 'open', rows: 8 }, { at: 'Rondò', len: 88, side: 'R', kind: 'open', rows: 10 }, { at: 'Scuderie', len: 72, side: 'L', kind: 'canopy', rows: 8 }, { at: 'Villa', len: 130, side: 'L', kind: 'roof', rows: 10 },
      ],
      lots: [{ at: [160, 760], w: 250, h: 80, a: -3 }, { at: [-330, 790], w: 220, h: 74, a: -1 }, { at: [900, 740], w: 170, h: 90, a: -4 }, { at: [330, 380], w: 140, h: 60, a: -3 }],
      paint: [['Cancello<-40', 'Cancello>+40', 'L', ['#b8202c', '#e8e6df']], ['Muraglia<', 'Muraglia>', 'L', ['#2f6b45', '#2f6b45']], ['Lago<-30', 'Lago>+30', 'L', ['#3d7fa6', '#e8e6df']], ['Rondò<', 'Rondò>', 'R', ['#dcdad2', '#dcdad2']], ['Scuderie<-30', 'Scuderie>+30', 'L', ['#a3242b', '#a3242b']], ['Villa<-40', 'Villa>+50', 'L', ['#b8202c', '#e8e6df']]],
      names: 1, spans: [{ at: 'Villa>+650', kind: 'road', ad: 1 }, { at: 'Muraglia>+220', kind: 'arch', ad: 2 }, { at: 'Scuderie>+260', kind: 'foot', ad: 3 }],
      marks: { castle: { at: [1270, -40], a: 90 }, hamlet: { at: [-1330, 560], a: 20 } },
      blocks: [
        // the gate lodges in the chicane's mouth, the ice house, the boat house on the lake, the hunters' temple in the
        // middle of the Rondo, the stables, the palace's garden front behind the last corner
        { at: ['Cancello<-70', 210, -10], w: 12, h: 9, kind: 'house', hgt: 6.5 }, { at: ['Cancello<-70', 210, 14], w: 12, h: 9, kind: 'house', hgt: 6.5 },
        { at: ['Ghiacciaia<-70', 190, 4], w: 11, h: 11, kind: 'tower', hgt: 9 }, { at: ['Lago<-70', 226, -26], w: 20, h: 10, kind: 'house', hgt: 5.5 }, { at: ['Bosco<-70', 190, -6], w: 16, h: 9, kind: 'chapel', hgt: 7 },
        { at: [68, -34], w: 13, h: 13, a: 0, kind: 'temple', hgt: 8 }, { at: ['Scuderie<-70', 210, -10], w: 58, h: 13, kind: 'house', hgt: 8 }, { at: ['Scuderie<-70', 228, 36], w: 34, h: 12, kind: 'barn', hgt: 6 },
        { at: ['Villa<-70', 240, 0], w: 96, h: 18, kind: 'palace', hgt: 15 }, { at: ['Muraglia<-70', 330, -20], w: 18, h: 10, kind: 'house', hgt: 6 }, { at: [-78, 706], w: 10, h: 6, a: 0, kind: 'house', hgt: 5 },
      ],
      // the park's woods, cut through by the rides; poplars along the water
      woods: [
        { poly: [[-820, 330], [-560, 390], [-280, 250], [-80, 130], [-110, 30], [-260, -30], [-520, -110], [-740, -170], [-830, 60]] }, { poly: [[-80, -120], [-240, -110], [-480, -190], [-510, -260], [-440, -450], [-240, -410], [-90, -440]] },
        { poly: [[40, -470], [40, -150], [20, -120], [40, -330]] }, { poly: [[120, -140], [130, -420], [160, -600], [330, -560], [390, -400], [360, -260], [190, -90]] }, { poly: [[180, 20], [330, -130], [470, -250], [620, -110], [820, 100], [860, 180], [700, 190], [400, 90]] },
        { poly: [[100, 90], [390, 160], [690, 260], [1000, 350], [960, 440], [500, 460], [440, 330], [250, 320], [110, 350]] }, { poly: [[-90, 170], [20, 120], [30, 430], [-300, 460], [-520, 470], [-540, 400], [-280, 280]] },
        { poly: [[-1090, 300], [-1030, 160], [-960, -160], [-930, -330], [-1120, -300], [-1230, 0], [-1190, 260]] }, { poly: [[-860, -380], [-640, -380], [-600, -480], [-660, -560], [-880, -520]] }, { poly: [[560, -330], [700, -200], [900, -20], [1000, 20], [1150, 30], [1180, -200], [960, -420], [700, -480]] },
        { poly: [[-200, -560], [-60, -620], [60, -640], [70, -800], [-220, -800]] }, { poly: [[1190, 200], [1270, 210], [1280, 420], [1200, 400]] },
      ],
      rows: [
        { pts: [[-72, 664], [-76, 620]], gap: 10, r: 6 }, { pts: [[-48, 664], [-52, 620]], gap: 10, r: 6 }, { pts: [[52, 480], [50, 200]], gap: 11, r: 6.5 }, { pts: [[70, 480], [72, 200]], gap: 11, r: 6.5 }, { pts: [[54, -100], [62, -250], [100, -690]], gap: 11, r: 6.5 }, { pts: [[72, -100], [80, -250], [120, -690]], gap: 11, r: 6.5 },
        { pts: [[-60, -46], [-240, -90], [-540, -180]], gap: 11, r: 6.5 }, { pts: [[-60, -28], [-240, -70], [-540, -158]], gap: 11, r: 6.5 }, { pts: [[170, 40], [400, 120], [1040, 318]], gap: 11, r: 6.5 }, { pts: [[165, 60], [400, 140], [1036, 340]], gap: 11, r: 6.5 },
        { pts: [[-1050, 720], [-560, 716], [-140, 700]], gap: 9, r: 5 }, { pts: [[20, 696], [600, 660], [1100, 634]], gap: 9, r: 5 }, { pts: [[-700, -640], [-420, -690], [-250, -660]], gap: 9, r: 5 },
      ],
      dry: [{ pts: [[-1200, 700], [-600, 700], [0, 684], [600, 648], [1130, 622], [1290, 540], [1325, 300], [1318, -100], [1250, -480]], h: 2.6 }, { pts: [[-1200, 700], [-1290, 420], [-1300, 0], [-1210, -420], [-1000, -640]], h: 2.6 }],
      water: [{ poly: [[-1000, -680], [-760, -690], [-560, -740], [-300, -720], [-200, -860], [-260, -1250], [-950, -1300], [-1300, -950]], z: -2.2 }],
      farm: { a: -3, size: 4.5, kinds: { wheat: 3, green: 3, hay: 2, barley: 2, plough: 1.5 }, margin: 1250, wide: 1, hedge: 0.4 },
      clear: [{ poly: [[-1180, 690], [-600, 690], [0, 674], [600, 638], [1120, 612], [1280, 530], [1310, 300], [1300, -100], [1230, -480], [960, -640], [200, -820], [-200, -820], [-1000, -640], [-1200, -420], [-1290, 0], [-1280, 420]], only: 'fields' }],
      scatter: 40, rim: 0, belt: 0.3,
    },
  };

  // HAKONE RIDGE, Japan. On the outer slope of an old crater. A maker of motorcycles from the town below bought the hill in
  // 1960 to try his machines on, and his engineers drew what they wanted to measure: a string of bends uphill for the
  // steering, a fast blind one for the nerve, a hairpin for the gearbox and the brakes. The tea terraces and the shrine's
  // wood were not for sale; the road goes round both.
  // Known for: Tsuzura, five bends up the terraces that must be driven backwards from the last; Fujimi, a fast left over
  // the crest with the mountain straight ahead; Kama, the sickle, slower than it looks; Torii, past the red gate.
  // Passing: Ichi, Kama, Saigo. Climb 44 m.
  C.hakone = {
    style: 'mountain', width: 12, seed: 41, start: 430,
    v: [
      [640, 330, [[130, 2], [74, 3]], 'Ichi', { run: ['gravel', 30, 6], bank: 3 }],
      [712, 122, [[150, 1], [120, 1]], 'Tsuzura', { run: ['gravel', 16, 5] }],
      [866, 22, [[116, 2], [92, 1]], null, { run: ['gravel', 16, 5] }],
      [864, -128, [[104, 1], [130, 1]], null, { run: ['gravel', 16, 5] }],
      [1010, -262, [[88, 2], [56, 3]], null, { run: ['gravel', 22, 6], bank: 2 }],
      [880, -470, [[120, 1]], 'Sugi', { run: ['gravel', 14, 5] }],
      [660, -640, [[230, 2], [170, 2]], 'Fujimi', { run: ['gravel', 28, 6], bank: 3 }],
      [-90, -640, [[22, 2], [15, 4]], 'Kama', { join: 1, run: ['gravel', 26, 6], bank: 4 }],
      [-62, -584, 15, null, {}],
      [310, -470, [[62, 2], [42, 2], [80, 2]], 'Onsen', { run: ['gravel', 20, 6] }],
      [262, -210, [[110, 1], [70, 2]], 'Torii', { run: ['gravel', 18, 6] }],
      [20, -110, [[130, 1]], null, { run: ['grass', 10, 4] }],
      [-260, -160, [[90, 1]], null, { run: ['grass', 10, 4] }],
      [-560, -40, [[64, 2], [110, 3]], 'Chaya', { run: ['gravel', 24, 6], bank: 2 }],
      [-640, 210, [[150, 1]], null, { run: ['grass', 10, 4] }],
      [-590, 400, [[58, 3], [36, 2], [90, 2]], 'Saigo', { run: ['gravel', 30, 6] }],
    ],
    z: [[0, 6], ['Ichi', 3], ['Tsuzura', 8], ['Sugi', 36], ['Fujimi', 46], ['Fujimi>+260', 44], ['Kama', 38], ['Onsen', 28], ['Torii', 20], ['Chaya', 14], ['Saigo', 8]],
    w: [[0, 14], ['Ichi>', 12], ['Sugi', 11.5], ['Kama', 13], ['Torii', 11.5], ['Saigo', 13], ['Saigo>', 14]],
    land: { spots: [[400, -1000, 96], [-300, -1050, 88], [1250, -700, 60], [1300, 100, -6], [600, 800, -26], [-300, 850, -24], [-1050, 100, 2], [-900, -600, 40], [120, 130, 9]], rim: 30, rough: 3, wave: 300, cut: 0.9, fill: 0.62 },
    pit: { side: -1, entry: -330, exit: 250, offset: 23, lane: 9 },
    plan: {
      // the toll road up the mountain, round the site and over the ridge; a bridge over the start to the paddock; the
      // engineers' skid circle and brake strip of 1960, both in use still on weekdays; the steps to the shrine
      roads: [
        { kind: 'public', w: 7, pts: [[-1350, 760], [-900, 660], [-500, 620], [-100, 560], [300, 520], [700, 500], [960, 400], [1120, 220], [1130, 0], [1210, -240], [1130, -500], [930, -720], [600, -800], [250, -770], [-60, -790], [-380, -740], [-680, -560], [-860, -300], [-1100, -200]] },
        { kind: 'service', w: 6, pts: [[-392, 604], [-396, 540], [-392, 500]] }, { kind: 'service', w: 6, pts: [[-380, 292], [-330, 270], [-180, 278], [20, 262], [240, 250], [330, 262]] },
        { kind: 'old', w: 13, pts: [[-470, 160], [-300, 120], [-90, 70], [60, 34]] }, { kind: 'old', w: 9, pts: [[-380, 70], [-352, 40], [-352, 4], [-380, -22], [-416, -22], [-444, 4], [-444, 40], [-416, 68], [-380, 70]] }, { kind: 'service', w: 5, pts: [[-330, 270], [-360, 200], [-380, 140]] },
        { kind: 'service', w: 4, pts: [[250, 250], [240, 120], [180, 20], [200, -40]] }, { kind: 'service', w: 4, pts: [[470, 240], [520, 120], [640, 40], [700, -60], [690, -200]] }, { kind: 'service', w: 4.5, pts: [[-680, -560], [-420, -560], [-260, -600]] },
      ],
      stands: [
        { at: -60, len: 250, side: 'R' }, { at: 'Ichi', len: 88, side: 'R', kind: 'roof', rows: 10 }, { at: 'Tsuzura>+190', len: 72, side: 'R', kind: 'open', rows: 8 }, { at: 'Kama', len: 96, side: 'R', kind: 'open', rows: 12 }, { at: 'Onsen', len: 56, side: 'L', kind: 'open', rows: 6 }, { at: 'Chaya', len: 56, side: 'R', kind: 'canopy', rows: 6 }, { at: 'Saigo', len: 110, side: 'R', kind: 'roof', rows: 12 },
      ],
      lots: [{ at: [60, 620], w: 230, h: 70, a: -5 }, { at: [420, 580], w: 210, h: 64, a: -2 }, { at: [-620, 700], w: 160, h: 80, a: 6 }, { at: [184, 206], w: 92, h: 42, a: -3 }],
      paint: [['Ichi<-20', 'Ichi>+30', 'R', ['#b8202c', '#e8e6df']], ['Tsuzura>+120', 'Tsuzura>+190', 'R', ['#dcdad2', '#dcdad2']], ['Fujimi<-20', 'Fujimi>+40', 'R', ['#24407e', '#24407e']], ['Kama<-40', 'Kama>+30', 'R', ['#e3b416', '#1b1c1f']], ['Torii<-20', 'Torii>+30', 'L', ['#b8371f', '#b8371f']], ['Saigo<-30', 'Saigo>+50', 'R', ['#b8202c', '#e8e6df']]],
      names: 1, spans: [{ at: 'Saigo>+190', kind: 'road', ad: 1 }, { at: 'Fujimi>+240', kind: 'foot', ad: 3 }],
      marks: { wheel: { at: [-560, -330], a: 30 } },
      blocks: [
        { at: ['Ichi<-70', 240, -6], w: 44, h: 14, kind: 'office', hgt: 12 }, { at: ['Tsuzura<-60', 170, -40], w: 16, h: 9, kind: 'minka' }, { at: ['Tsuzura>+150', 150, 55], w: 14, h: 9, kind: 'minka' }, { at: ['Sugi<-70', 205, 34], w: 5, h: 5, kind: 'beacon', hgt: 30 },
        { at: ['Fujimi<-70', 300, 20], w: 11, h: 11, kind: 'pagoda', hgt: 23 }, { at: ['Kama<-70', 190, -10], w: 30, h: 12, kind: 'minka', hgt: 6.4 }, { at: ['Kama<-70', 196, -42], w: 22, h: 11, kind: 'minka', hgt: 6 }, { at: ['Kama<-70', 214, 20], w: 18, h: 10, kind: 'minka', hgt: 4 },
        { at: ['Onsen<-70', 190, 0], w: 26, h: 12, kind: 'minka', hgt: 6 }, { at: ['Onsen<-70', 196, -34], w: 14, h: 9, kind: 'minka' }, { at: ['Torii<-70', 183, 4], w: 10, h: 3, kind: 'torii', hgt: 13 }, { at: ['Torii<-70', 214, 6], w: 14, h: 11, kind: 'minka', hgt: 4.6 },
        { at: ['Chaya<-70', 190, 0], w: 20, h: 10, kind: 'minka' }, { at: ['Chaya<-70', 205, 26], w: 12, h: 8, kind: 'minka' }, { at: ['Saigo<-70', 200, 0], w: 5, h: 5, kind: 'torii', hgt: 9 }, { at: ['Saigo<-70', 216, -30], w: 36, h: 14, kind: 'office', hgt: 8 },
        { at: [-150, 236], w: 60, h: 18, a: -5, kind: 'barn', hgt: 7 }, { at: [286, 204], w: 40, h: 14, a: -3, kind: 'office', hgt: 9 }, { at: [40, -260], w: 14, h: 10, a: 30, kind: 'minka', hgt: 4.4 }, { at: [70, -210], w: 7, h: 3, a: 30, kind: 'torii', hgt: 7 },
      ],
      woods: [
        { poly: [[-120, -480], [60, -500], [210, -400], [210, -260], [100, -180], [-60, -210], [-190, -260], [-220, -400]], gap: 7 }, { poly: [[960, -420], [1080, -300], [1060, -130], [960, -90], [940, 40], [1080, 60], [1090, -100], [1150, -240], [1080, -480], [900, -660], [820, -600]], gap: 7 },
        { poly: [[560, -560], [780, -470], [860, -300], [760, -210], [560, -260], [420, -380], [430, -540]], gap: 7 }, { poly: [[-560, -480], [-200, -520], [-300, -300], [-420, -210], [-620, -180], [-740, -300]], gap: 7 }, { poly: [[-760, -80], [-680, -60], [-740, 220], [-700, 420], [-820, 480], [-900, 200]], gap: 7 },
        { poly: [[780, 300], [900, 260], [1040, 160], [1040, 260], [900, 400], [760, 440]], gap: 7 }, { poly: [[-460, 440], [-120, 430], [-140, 520], [-460, 580]], gap: 8 }, { poly: [[500, -720], [560, -760], [200, -740], [-60, -760], [-60, -720], [220, -700]], gap: 7 },
      ],
      rows: [{ pts: [[-90, 545], [300, 505], [690, 484]], gap: 12, r: 5 }],
      fields: [{ poly: [[330, 230], [570, 240], [715, 30], [430, -30]], u: [0.3, 0.62], v: [0.35, 0.7], kinds: ['tea', 'tea', 'tea', 'tea', 'tea', '-', 'tea', 'tea', 'tea'] }, { poly: [[440, -60], [760, 0], [760, -160], [470, -200]], u: [0.45], v: [0.5], kinds: ['tea', 'tea', 'tea', 'tea'] }],
      far: [0.4, 0.44, 0.2, 0.4],
      farm: { a: 6, size: 1.5, kinds: { rice: 4, tea: 2, '-': 5 }, margin: 480, hedge: 0.04, slope: 0.04 },
      dry: [{ pts: [[430, -34], [600, 0], [768, 36]], h: 1.3 }, { pts: [[395, 60], [560, 100], [700, 122]], h: 1.3 }, { pts: [[362, 146], [520, 170], [660, 190]], h: 1.3 }],
      scatter: 60, rim: 0, belt: 0.25,
    },
  };

  // NORDWALD RING, Germany. A valley of firs in the Mittelgebirge. The district cut the road in 1926 to give work to men who
  // had none: 14 km, from the ridge down to the mill and back. In 1974 a doctor's car could no longer be everywhere at
  // once, and the ring was closed below the quarry; the rest of the old road is still there under the needles.
  // Known for: Hohe Tanne, a fast right on the way down with firs at the elbow; Wolfsschlucht, where the valley shuts and
  // the bend shuts with it; Steinbruch, round the inside of the old quarry; Schanze, a hairpin on the ridge.
  // Passing: Wolfsschlucht, Schanze, Steinbruch for the brave. Fall 62 m, and all of it back.
  C.nordwald = {
    style: 'mountain', width: 11.5, seed: 255, start: 250,
    v: [
      [-660, -330, [[190, 1], [120, 2]], 'Sägewerk', { run: ['gravel', 20, 6], bank: 2 }],
      [-990, -262, [[260, 2]], 'Hohe Tanne', { run: ['gravel', 14, 5] }],
      [-1290, -372, [[170, 1], [120, 2]], 'Forsthaus', { run: ['gravel', 18, 5], bank: 2 }],
      [-1720, -250, [[104, 3], [48, 3]], 'Wolfsschlucht', { run: ['gravel', 26, 6] }],
      [-1650, 20, [[96, 1], [52, 2]], 'Mühlengrund', { run: ['gravel', 14, 5] }],
      [-1830, 196, [[36, 2]], null, { run: ['gravel', 14, 5] }],
      [-1730, 420, [[76, 2], [30, 3], [60, 2]], 'Steinbruch', { run: ['gravel', 18, 5], bank: 3 }],
      [-1440, 268, [[54, 2]], null, { run: ['gravel', 12, 5] }],
      [-1290, 372, [[62, 2], [90, 1]], 'Kapelle', { run: ['gravel', 16, 5] }],
      [-880, 318, [[210, 1]], 'Köhlerplatz', { run: ['grass', 10, 4] }],
      [-600, 160, [[84, 2], [62, 2]], 'Teufelskanzel', { run: ['gravel', 18, 5] }],
      [-270, 232, [[150, 1]], null, { run: ['grass', 10, 4] }],
      [190, 150, [[44, 2], [23, 4]], 'Schanze', { join: 1, run: ['gravel', 26, 6], bank: 3 }],
      [150, 78, 23, null, {}],
    ],
    z: [[0, 66], ['Sägewerk', 63], ['Hohe Tanne', 50], ['Forsthaus', 36], ['Wolfsschlucht', 21], ['Mühlengrund', 9], ['Steinbruch', 6], ['Kapelle', 16], ['Köhlerplatz', 32], ['Teufelskanzel', 46], ['Schanze<-60', 62], ['Schanze', 64]],
    w: [[0, 13.5], ['Sägewerk>', 11.5], ['Mühlengrund', 11], ['Steinbruch', 12], ['Kapelle', 11], ['Schanze', 13], ['Schanze>', 13.5]],
    land: { spots: [[-300, -700, 104], [-1000, -760, 86], [-1700, -560, 70], [-2150, -100, 48], [-2150, 420, 30], [-1800, 720, 44], [-1000, 640, 74], [-400, 560, 92], [300, 420, 98], [520, -100, 88], [-900, 60, 26], [-1200, -40, 14], [-300, -40, 52]], rim: 34, rough: 3, wave: 280, cut: 0.9, fill: 0.62 },
    pit: { side: 1, entry: -270, exit: 240, offset: 22, lane: 8.5 },
    plan: {
      // the district road up the valley, over the ridge past the paddock and down to the village; the old ring, closed in
      // 1974, that leaves at the quarry and comes home at the charcoal burners' clearing; two forest tracks and the mill lane
      roads: [
        { kind: 'public', w: 6.5, pts: [[-2400, -560], [-2100, -470], [-1850, -440], [-1500, -510], [-1150, -480], [-820, -500], [-520, -440], [-300, -330], [-90, -210], [120, -110], [330, 0], [480, 160], [560, 400], [700, 620]] },
        { kind: 'old', w: 8, pts: [[-1790, 440], [-1880, 520], [-1960, 640], [-1890, 760], [-1720, 780], [-1560, 700], [-1420, 690], [-1290, 760], [-1130, 740], [-1040, 620], [-1010, 500], [-960, 370]] },
        { kind: 'service', w: 6, pts: [[-300, -330], [-310, -270], [-280, -230]] }, { kind: 'service', w: 6, pts: [[-420, -300], [-250, -215], [-80, -130]] }, { kind: 'service', w: 4, pts: [[-1850, -440], [-1900, -200], [-1880, 60], [-1910, 240], [-1850, 470]] },
        { kind: 'service', w: 4, pts: [[-1520, 30], [-1380, -60], [-1150, -80], [-900, -90], [-640, 0], [-420, 90], [-160, 60]] }, { kind: 'service', w: 4, pts: [[-1150, -80], [-1120, -200], [-1160, -290]] }, { kind: 'service', w: 4, pts: [[-900, -90], [-860, 100], [-880, 270]] },
        { kind: 'service', w: 4, pts: [[-600, 210], [-560, 330], [-420, 400], [-200, 380], [60, 300], [300, 240], [430, 130]] },
      ],
      stands: [
        { at: -50, len: 170, side: 'L' }, { at: 'Sägewerk', len: 56, side: 'R' }, { at: 'Wolfsschlucht', len: 88, side: 'R' }, { at: 'Steinbruch', len: 104, side: 'R' }, { at: 'Kapelle', len: 48, side: 'R' }, { at: 'Schanze', len: 112, side: 'R' },
      ],
      lots: [{ at: [-10, -240], w: 150, h: 60, a: 30 }, { at: [250, -120], w: 160, h: 56, a: 28 }, { at: [-1950, -560], w: 120, h: 56, a: 18 }, { at: [-560, -520], w: 130, h: 50, a: 16 }],
      paint: [['Sägewerk<-20', 'Sägewerk>+30', 'R', ['#b8202c', '#e8e6df']], ['Forsthaus<-20', 'Forsthaus>+20', 'R', ['#2f6b45', '#2f6b45']], ['Wolfsschlucht<-30', 'Wolfsschlucht>+40', 'R', ['#e3b416', '#1b1c1f']], ['Steinbruch<-30', 'Steinbruch>+30', 'R', ['#dcdad2', '#dcdad2']], ['Schanze<-30', 'Schanze>+40', 'R', ['#24407e', '#e8e6df']]],
      names: 1, spans: [{ at: 'Schanze>+330', kind: 'foot', ad: 0 }, { at: 'Hohe Tanne>+90', kind: 'road', ad: 2 }, { at: 'Köhlerplatz>+110', kind: 'foot', ad: 1 }],
      marks: { castle: { at: [-1080, -720], a: 20 }, hamlet: { at: [640, 330], a: 60 } },
      blocks: [
        // the sawmill and its log yard; the forester's house; the mill in the bottom; the quarry's crusher; the chapel; the
        // burners' huts; the look-out tower on the Devil's Pulpit; the ski jump over the hairpin, which gave it its name
        { at: ['Sägewerk<-70', 260, -34], w: 40, h: 16, kind: 'barn', hgt: 7 }, { at: ['Sägewerk<-70', 190, 62], w: 24, h: 12, kind: 'shed', hgt: 5 }, { at: ['Hohe Tanne<-60', 230, -16], w: 12, h: 9, kind: 'house', hgt: 5 }, { at: ['Forsthaus<-70', 220, 14], w: 16, h: 11, kind: 'house', hgt: 6 }, { at: ['Forsthaus<-70', 236, -16], w: 14, h: 9, kind: 'barn', hgt: 4.5 },
        { at: ['Wolfsschlucht<-70', 200, 0], w: 9, h: 9, kind: 'tower', hgt: 15 }, { at: ['Mühlengrund<-70', 180, 8], w: 20, h: 12, kind: 'house', hgt: 8 }, { at: ['Mühlengrund<-70', 196, -26], w: 16, h: 9, kind: 'barn', hgt: 5 }, { at: ['Steinbruch<-70', 210, 0], w: 34, h: 14, kind: 'barn', hgt: 11 }, { at: ['Steinbruch<-70', 214, -40], w: 21, h: 8, kind: 'silo', hgt: 13 },
        { at: ['Kapelle<-70', 175, 6], w: 14, h: 8, kind: 'chapel', hgt: 6 }, { at: ['Köhlerplatz<-70', 210, 34], w: 10, h: 7, kind: 'shed', hgt: 3 }, { at: ['Köhlerplatz<-70', 224, 52], w: 9, h: 7, kind: 'shed', hgt: 3 }, { at: ['Teufelskanzel<-70', 200, 0], w: 8, h: 8, kind: 'beacon', hgt: 30 },
        { at: ['Schanze<-90', 260, -10], w: 14, h: 60, kind: 'skijump', hgt: 36 }, { at: [-190, -305], w: 44, h: 14, a: 29, kind: 'office', hgt: 9 }, { at: [-420, -340], w: 30, h: 12, a: 29, kind: 'barn', hgt: 6 },
      ],
      woods: [
        // firs to both sides of the road, close; open meadow in the valley bottom, on the paddock's ridge and round the mill
        { poly: [[-640, -270], [-420, -150], [-150, -20], [60, 90], [-250, 180], [-560, 130], [-800, 60], [-760, -120], [-1000, -200], [-880, -230]], gap: 10 }, { poly: [[-1000, -330], [-1250, -430], [-1220, -480], [-820, -480], [-560, -420], [-700, -380], [-860, -350]], gap: 9 },
        { poly: [[-1280, -330], [-1040, -230], [-940, -110], [-1140, -100], [-1380, -80], [-1520, 10], [-1600, -40], [-1660, -190], [-1480, -270]], gap: 10 }, { poly: [[-1380, -420], [-1700, -330], [-1780, -200], [-1860, -200], [-1850, -420], [-1500, -490]], gap: 9 },
        { poly: [[-1750, -120], [-1700, 60], [-1880, 180], [-1890, 40], [-1900, -160]], gap: 9 }, { poly: [[-1560, 80], [-1380, -20], [-1120, -50], [-1080, 130], [-1240, 290], [-1420, 200], [-1600, 260], [-1640, 150]], gap: 10 },
        { poly: [[-1900, 260], [-1800, 460], [-1920, 560], [-2060, 420], [-2040, 200]], gap: 10 }, { poly: [[-1640, 480], [-1430, 360], [-1310, 430], [-1040, 410], [-1060, 520], [-1160, 680], [-1300, 690], [-1420, 620], [-1580, 640]], gap: 10 }, { poly: [[-930, 390], [-740, 330], [-600, 250], [-470, 400], [-640, 560], [-900, 580]], gap: 10 },
        { poly: [[-1000, 260], [-850, 250], [-640, 120], [-880, 80], [-1040, 60]], gap: 10 }, { poly: [[-420, 280], [-240, 290], [120, 220], [260, 180], [360, 260], [100, 360], [-200, 450], [-400, 440]], gap: 9 }, { poly: [[220, 130], [250, 30], [390, 60], [440, 200], [330, 230]], gap: 9 }, { poly: [[170, 10], [20, -70], [60, -110], [260, -20]], gap: 9 },
      ],
      dry: [{ pts: [[-1760, 330], [-1810, 380], [-1790, 440]], h: 2.4 }],
      clear: [{ poly: [[-1010, 300], [-900, 420], [-990, 470], [-1050, 400]] }, { poly: [[-1090, 430], [-1040, 480], [-1120, 560]] }],
      farm: { a: 24, size: 2.6, kinds: { hay: 4, green: 2, '-': 3 }, margin: 560, hedge: 0.03, slope: 0.09 },
      scatter: 70, rim: 0, belt: 0.55, wild: 120,
    },
  };

  // LONE STAR MOTOR COURSE, Texas. A square mile of grazing land between the railroad, the section road and a creek, bought
  // from one ranch in 2009. Everything straight follows the surveyors' lines of 1870; everything that bends follows the
  // creek or was pushed up by bulldozers out of the stock ponds. The ranch's windmill and the cotton gin were kept.
  // Known for: Depot, so wide at the entry that five cars try it; Creek, three bends flat out behind the pecan trees;
  // Derrick, a mile of straight into a hairpin; Corral, the bowl of stands where the whole infield can be seen.
  // Passing: Depot, Derrick, Corral, Grandview.
  C.lonestar = {
    style: 'modern', width: 15, seed: 215, start: 470,
    v: [
      [700, 420, [[64, 2], [30, 3], [90, 2]], 'Depot', { run: ['tarmac', 46, 8], bank: 3 }],
      [548, 120, [[210, 1]], 'Creek', { run: ['tarmac', 20, 7] }],
      [640, -110, [[150, 1], [190, 1]], null, { run: ['gravel', 22, 7] }],
      [560, -350, [[130, 2], [160, 1]], null, { run: ['gravel', 24, 7] }],
      [700, -640, [[110, 2], [46, 3]], 'Pecan', { run: ['gravel', 34, 7], bank: 2 }],
      [-580, -600, [[34, 2], [24, 3]], 'Derrick', { run: ['tarmac', 50, 8], bank: 3 }],
      [-330, -330, [[80, 2], [120, 1]], 'Windmill', { run: ['gravel', 22, 6] }],
      [-262, -80, [[46, 2], [32, 2], [54, 2]], 'Corral', { run: ['tarmac', 30, 7], bank: 2 }],
      [-520, -40, [[28, 2]], null, { run: ['tarmac', 16, 6] }],
      [-500, 140, [[36, 2], [70, 1]], 'Gin', { run: ['tarmac', 22, 7] }],
      [-800, 184, [[70, 3], [88, 2]], 'Grandview', { join: 1, run: ['gravel', 34, 7], bank: 4 }],
      [-780, 384, [[112, 2], [170, 2]], null, {}],
    ],
    z: [[0, 4], ['Depot<-220', 4.5], ['Depot', 11], ['Creek', 5], ['Creek>+240', 1], ['Pecan', 8], ['Pecan>+500', 5], ['Derrick<-260', 2], ['Derrick', 7], ['Windmill', 12], ['Corral', 5], ['Gin', 2], ['Grandview', 6]],
    w: [[0, 16], ['Depot<', 18], ['Depot>', 14], ['Pecan>', 14.5], ['Derrick<', 17], ['Derrick>', 14], ['Gin', 13.5], ['Grandview>', 16]],
    // (the levee along the creek, and the banks the earth movers left behind the long corners)
    land: { mounds: [['Creek>+20', 'Pecan<-260', 'R', 4.2, 12, 34], ['Pecan>+80', 'Pecan>+420', 'R', 4, 12, 34], ['Derrick<-420', 'Derrick<-100', 'R', 4.4, 12, 34], ['Windmill>+20', 'Windmill>+130', 'L', 3.6, 10, 28], ['Grandview>+90', 'Grandview>+260', 'R', 3.8, 11, 30]], spots: [[950, 0, -3], [900, -400, -4], [0, -1000, 6], [-900, -700, 7], [-1150, 200, 6], [0, 800, 2], [150, -200, 5], [1300, 500, 0], [290, -85, -3], [940, -60, -5], [900, 250, -4]], rim: 6, rough: 0.8, wave: 420, cut: 0.6, fill: 0.5 },
    pit: { side: -1, entry: -330, exit: 300, offset: 25, lane: 11 },
    plan: {
      // the section roads on the surveyors' lines, the railroad south of the stands, the paddock's own streets, the levee
      // road along the creek
      roads: [
        { kind: 'public', w: 9, pts: [[-2600, 565], [-1500, 560], [-600, 556], [200, 552], [1000, 548], [1700, 545], [2600, 541]] }, { kind: 'rail', w: 4.4, pts: [[-2600, 647], [-1500, 640], [-600, 634], [200, 630], [1000, 626], [1700, 622], [2600, 616]] }, { kind: 'public', w: 8, pts: [[-1015, 2100], [-1010, 1100], [-1006, 560], [-1000, 0], [-995, -720], [-990, -1200], [-980, -2100]] }, { kind: 'public', w: 8, pts: [[-2600, -718], [-1400, -735], [-990, -738], [0, -752], [900, -765], [1500, -772], [2600, -788]] },
        { kind: 'service', w: 8, pts: [[120, 552], [120, 500], [118, 460]] }, { kind: 'service', w: 8, pts: [[-1000, 60], [-880, 60], [-640, 40], [-590, -20]] }, { kind: 'service', w: 8, pts: [[-330, 330], [0, 320], [330, 322], [480, 330]] }, { kind: 'service', w: 8, pts: [[-330, 330], [-330, 250], [0, 240], [330, 244], [330, 322]] }, { kind: 'service', w: 7, pts: [[0, 240], [10, 60], [40, -200], [40, -450], [36, -590]] }, { kind: 'service', w: 6, pts: [[-600, 556], [-560, 470], [-560, 430]] },
        { kind: 'service', w: 5, pts: [[790, 540], [800, 340], [730, 120], [780, -100], [730, -340], [820, -600], [800, -760]] }, { kind: 'old', w: 6, pts: [[250, 60], [420, 20], [480, -140], [400, -300], [240, -330], [130, -220], [150, -30], [250, 60]] },
      ],
      stands: [
        { at: -40, len: 330, side: 'R' }, { at: 'Depot', len: 130, side: 'R', kind: 'roof', rows: 14 }, { at: 'Pecan', len: 80, side: 'R', kind: 'open', rows: 8 }, { at: 'Derrick', len: 120, side: 'R', kind: 'open', rows: 12 }, { at: 'Corral', len: 110, side: 'L', kind: 'open', rows: 6 }, { at: 'Gin', len: 72, side: 'L', kind: 'canopy', rows: 8 }, { at: 'Grandview', len: 150, side: 'R', kind: 'roof', rows: 10 },
      ],
      lots: [{ at: [-300, 500], w: 360, h: 70, a: 0 }, { at: [420, 498], w: 260, h: 70, a: 0 }, { at: [-925, 350], w: 96, h: 236, a: 0 }, { at: [-700, -690], w: 300, h: 74, a: -1 }, { at: [262, 284], w: 120, h: 62, a: 0 }, { at: [-100, 700], w: 520, h: 90, a: 0 }],
      paint: [['Depot<-30', 'Depot>+40', 'R', ['#b8202c', '#e8e6df']], ['Creek<-10', 'Creek>', 'L', ['#24407e', '#24407e']], ['Pecan<-30', 'Pecan>+30', 'R', ['#c8762c', '#c8762c']], ['Derrick<-40', 'Derrick>+30', 'R', ['#e3b416', '#1b1c1f']], ['Corral<-30', 'Corral>+20', 'L', ['#dcdad2', '#dcdad2']], ['Grandview<-20', 'Grandview>+40', 'R', ['#b8202c', '#24407e']]],
      names: 1, spans: [{ at: 'Grandview>+260', kind: 'arch', ad: 0 }, { at: 'Pecan>+590', kind: 'road', ad: 2 }, { at: 'Gin>+70', kind: 'foot', ad: 1 }],
      marks: { tower: { at: [60, -60], a: 0 } },
      blocks: [
        { at: ['Depot<-70', 330, 10], w: 40, h: 12, kind: 'barn', hgt: 7 }, { at: ['Depot<-70', 300, -46], w: 8, h: 8, kind: 'water', hgt: 24 }, { at: ['Creek<-60', 330, 30], w: 20, h: 12, kind: 'barn', hgt: 6 }, { at: ['Pecan<-70', 300, -30], w: 28, h: 8, kind: 'silo', hgt: 15 }, { at: ['Pecan<-70', 310, 20], w: 22, h: 12, kind: 'barn', hgt: 6 },
        { at: ['Derrick<-90', 260, 12], w: 26, h: 9, kind: 'derrick', hgt: 32 }, { at: ['Windmill<-70', 190, -28], w: 6, h: 6, kind: 'windpump', hgt: 15 }, { at: ['Windmill<-70', 230, -70], w: 24, h: 13, kind: 'barn', hgt: 6 }, { at: ['Gin<-70', 260, 30], w: 44, h: 18, kind: 'barn', hgt: 9 }, { at: ['Gin<-70', 262, -24], w: 21, h: 8, kind: 'silo', hgt: 12 }, { at: ['Grandview<-80', 290, -10], w: 36, h: 14, kind: 'office', hgt: 11 },
        { at: [872, 486], w: 52, h: 15, a: 90, kind: 'rigs', hgt: 4 }, { at: ['Pecan<-70', 262, 44], w: 40, h: 9, a: -6, kind: 'marquee', hgt: 5 }, { at: ['Derrick<-90', 300, -44], w: 52, h: 15, a: 4, kind: 'rigs', hgt: 4 }, { at: ['Corral<-70', 250, -40], w: 46, h: 15, a: 6, kind: 'rigs', hgt: 4 },
        { at: [-190, 290], w: 90, h: 24, a: 0, kind: 'office', hgt: 11 }, { at: [220, 205], w: 60, h: 22, a: 0, kind: 'barn', hgt: 8 }, { at: [400, 270], w: 30, h: 16, a: 0, kind: 'office', hgt: 7 }, { at: [-1100, -560], w: 18, h: 11, a: 0, kind: 'house', hgt: 5 }, { at: [-1130, -590], w: 26, h: 13, a: 90, kind: 'barn', hgt: 7 }, { at: [1150, 470], w: 16, h: 10, a: 0, kind: 'house', hgt: 5 }, { at: [1190, 440], w: 24, h: 12, a: 0, kind: 'barn', hgt: 6 }, { at: [1100, 440], w: 6, h: 6, a: 0, kind: 'windpump', hgt: 13 },
      ],
      // pecans and cottonwoods along the creek, a shelter belt on the section line, three oaks left in the paddock
      woods: [
        { poly: [[800, 330], [900, 420], [980, 200], [930, 20], [980, -120], [920, -340], [1010, -560], [960, -700], [860, -640], [850, -360], [820, -180], [830, -40], [780, 120]], gap: 10, r: 7 }, { poly: [[440, 230], [480, 60], [560, -30], [480, -160], [440, -280], [400, -160], [430, -20], [380, 120]], gap: 13, r: 7 }, { poly: [[-250, -540], [-90, -560], [-60, -440], [-200, -420]], gap: 12, r: 7 }, { poly: [[-900, -300], [-760, -340], [-700, -120], [-860, -60]], gap: 12, r: 6 },
      ],
      rows: [{ pts: [[-960, -700], [-960, -120]], gap: 10, r: 5 }, { pts: [[-960, 120], [-960, 520]], gap: 12, r: 5 }, { pts: [[-320, 226], [320, 220]], gap: 16, r: 5.5 }, { pts: [[-560, 590], [700, 584]], gap: 17, r: 5 }],
      water: [{ poly: [[210, -120], [300, -160], [370, -120], [360, -40], [280, -10], [215, -50]], z: 0.6 }],
      farm: { a: 0, size: 14, kinds: { cotton: 4, wheat: 2, plough: 2, hay: 2, scrub: 2, '-': 1.4 }, margin: 1500, wide: 1, hedge: 0.06 },
      scatter: 14, rim: 0, belt: 0.08,
    },
  };
})(typeof window !== 'undefined' ? window : globalThis);
