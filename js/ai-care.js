// Care around a person's car. The drivers see what each of them has decided (js/ai-ways.js), and two of them side by side
// both make room. A person does neither: he brakes when he likes and moves across without a word. So near him a driver
// reckons with worse, keeps more room, and backs out of a place beside him that he may not see is taken.
// How much of each there is: DRIVERS in js/ai-tune.js, on the F7 panel.
(function simModule(G) {
  'use strict';
  (G.F1simMods = G.F1simMods || []).push(simModule);
  const F1 = G.F1;
  const { P, DRIVERS } = F1.AITune;
  const { isPerson, latV } = F1.AIRoad;
  const { hazard } = F1.AILook;

  const NOSE = 1; // m his nose has to be ahead for the place to be his
  const TAIL = 2.5; // m behind his gearbox from which backing out begins
  const SOON = 0.5; // s ahead that the two cars' way across the road is followed

  const careFor = (race, o) => (isPerson(race, o) ? DRIVERS.you : 0);
  const moreRoom = (race, o) => careFor(race, o) * DRIVERS.youRoom; // (m)
  const moreGap = (race, o) => careFor(race, o) * DRIVERS.youGap; // (s)

  // In behind him and too near his side, now or in a moment: ease off until there is room again. Whoever has his nose in
  // front stays in it, and one that is moving clear goes on.
  function backOut(race, car, vt) {
    if (race.autoPlayer || !DRIVERS.you) return vt;
    const b = car.brain, tr = race.track, len = car.spec.len;
    for (let k = 0; k < b.near.length; k++) {
      const o = b.near[k], ahead = b.nds[k], care = careFor(race, o);
      if (!care || ahead < NOSE || ahead > len + TAIL || o.inPit || hazard(b, o)) continue;
      const across = o.loc.d - car.loc.d;
      const closing = (latV(tr, car) - latV(tr, o)) * Math.sign(across);
      const turned = P.sepYaw * Math.abs(Math.sin(car.h - o.h)) / 2;
      const room = Math.abs(across) - closing * SOON;
      if (room < DRIVERS.youClose + moreRoom(race, o) + turned) vt = Math.min(vt, o.speed - DRIVERS.youEase * care);
    }
    return vt;
  }

  F1.AICare = { careFor, moreRoom, moreGap, backOut };
})(typeof window !== 'undefined' ? window : globalThis);
