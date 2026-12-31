// Teams, drivers and liveries. All fictional.
(function simModule(G) {
  'use strict';
  (G.F1simMods = G.F1simMods || []).push(simModule); // the learning workers rebuild the sim from these
  const F1 = G.F1;

  // perf: power and downforce multipliers on the base car. rating is for the menu.
  // car: the 3D car the team races (assets/cars, js/carmodels.js); hue turns its colours (degrees)
  // for a team running another team's car in its own livery. base/accent/third follow the car's livery.
  const TEAMS = [
    { id: 'vanta', f125: 'lotus', name: 'Vanta Racing', short: 'VAN', base: '#121417', accent: '#f4f1e8', third: '#d8b45a', car: 'mac26', power: 1.0, aero: 1.0, rating: 96,
      engine: 'Vanta V6', drivers: [['Lukas', 'Brandt', 'BRA', 1, 0.995], ['Mateo', 'Ruiz', 'RUI', 17, 0.985]] },
    { id: 'ferro', f125: 'ferrari', name: 'Ferro Corsa', short: 'FER', base: '#c8102e', accent: '#f6f6f6', third: '#111111', car: 'sf26', power: 1.0, aero: 0.99, rating: 94,
      engine: 'Ferro 066', drivers: [['Enzo', 'Marchetti', 'MAR', 16, 0.99], ['Theo', 'Laurent', 'LAU', 55, 0.982]] },
    { id: 'meridian', f125: 'mercedes', name: 'Meridian GP', short: 'MER', base: '#0e8f86', accent: '#c9d3d6', third: '#0a2a2c', car: 'w17', power: 0.995, aero: 0.99, rating: 92,
      engine: 'Meridian EQ', drivers: [['James', 'Whitlock', 'WHI', 44, 0.988], ['Aiden', 'Shaw', 'SHA', 63, 0.98]] },
    { id: 'halcyon', f125: 'mclaren', name: 'Halcyon Motorsport', short: 'HAL', base: '#ff8000', accent: '#14161a', third: '#e9eef8', car: 'mcl40', power: 0.99, aero: 0.985, rating: 89,
      engine: 'Meridian EQ', drivers: [['Oskar', 'Lindqvist', 'LIN', 4, 0.984], ['Rafael', 'Costa', 'COS', 81, 0.975]] },
    { id: 'norrland', f125: 'force_india', name: 'Norrland Racing', short: 'NOR', base: '#0f4d33', accent: '#e8e2c9', third: '#b49149', car: 'amr26', power: 0.99, aero: 0.975, rating: 86,
      engine: 'Vanta V6', drivers: [['Felix', 'Hart', 'HAR', 14, 0.98], ['Kenji', 'Mori', 'MOR', 22, 0.972]] },
    { id: 'solenne', f125: 'williams', name: 'Solenne F1 Team', short: 'SOL', base: '#0b2a6e', accent: '#3fb7ff', third: '#ffffff', car: 'fw48', power: 0.985, aero: 0.975, rating: 84,
      engine: 'Ferro 066', drivers: [['Pierre', 'Gasquet', 'GAS', 10, 0.976], ['Noah', 'Bennett', 'BEN', 31, 0.97]] },
    { id: 'kodiak', f125: 'redbull', name: 'Kodiak Racing', short: 'KOD', base: '#1a2f8f', accent: '#e21d2a', third: '#f2c230', car: 'rb22', power: 0.985, aero: 0.97, rating: 82,
      engine: 'Halcyon H1', drivers: [['Liam', 'Doherty', 'DOH', 3, 0.975], ['Yuki', 'Tanabe', 'TAN', 12, 0.966]] },
    { id: 'tessera', f125: 'toro_rosso', name: 'Tessera', short: 'TES', base: '#3b1d70', accent: '#d86bff', third: '#ffffff', car: 'fw48', hue: 55, power: 0.98, aero: 0.97, rating: 80,
      engine: 'Halcyon H1', drivers: [['Viktor', 'Sokolov', 'SOK', 27, 0.97], ['Marco', 'Bellini', 'BEL', 2, 0.962]] },
    { id: 'brightwater', f125: 'haas', name: 'Brightwater', short: 'BRI', base: '#eef2f7', accent: '#14161a', third: '#d0021b', car: 'vf26', power: 0.98, aero: 0.96, rating: 77,
      engine: 'Ferro 066', drivers: [['Sam', 'Okafor', 'OKA', 23, 0.966], ['Hugo', 'Duval', 'DUV', 7, 0.958]] },
    { id: 'aurex', f125: 'sauber', name: 'Aurex Racing', short: 'AUR', base: '#b9bdc4', accent: '#ff3d1f', third: '#121212', car: 'r26', power: 0.975, aero: 0.955, rating: 74,
      engine: 'Vanta V6', drivers: [['Daniel', 'Weber', 'WEB', 20, 0.962], ['Lucas', 'Moreau', 'MRU', 8, 0.954]] },
    // (last in the list, whatever its rating: a race of twenty cars has the ten teams above it, as it always had)
    { id: 'mistral', f125: 'lotus', name: 'Mistral GP', short: 'MIS', base: '#0b62d6', accent: '#ff86c8', third: '#ffffff', car: 'mis26',
      power: 0.98, aero: 0.96, rating: 76, engine: 'Meridian EQ',
      drivers: [['Julien', 'Fabre', 'FAB', 9, 0.968], ['Tomas', 'Ibarra', 'IBA', 43, 0.957]] },
  ];

  // Each team's own car, from the F1 25 handling files of the real team its car model comes from
  // (E:/F1 MOD 26/.../cars/teams/<folder>/wep/*.vtf.xml; f125 above names the folder; Cadillac's
  // MAC-26 has no file and takes Alpine's, the one left over, as Tessera takes the Racing Bulls').
  // The files share everything else; they differ in the car's mass and, for five teams, a
  // stronger-working wing (+2 to 3 per cent on its downforce slope).
  // massF125: the file's mass (kg). The files spread it over 68 kg, a mod's balancing that would cost
  // the heaviest two seconds a lap; 2026 cars run within a dozen kg of the 768 kg minimum, so the
  // game keeps the order and the ratios and puts the spread in that range (Car mass, PHYS_SPREAD).
  // wing: the downforce that wing is worth on the whole car (about a tenth of the total: 1 per cent).
  const F125 = {
    mercedes: { massF125: 760, wing: 1.01 }, ferrari: { massF125: 767, wing: 1 }, mclaren: { massF125: 769, wing: 1.01 },
    lotus: { massF125: 795, wing: 1.01 }, haas: { massF125: 801, wing: 1 }, redbull: { massF125: 801, wing: 1.01 },
    sauber: { massF125: 802, wing: 1 }, toro_rosso: { massF125: 809, wing: 1 }, williams: { massF125: 814, wing: 1.01 },
    force_india: { massF125: 828, wing: 1 },
  };
  const PHYS_MIN = 768, PHYS_SPREAD = 12 / 68; // kg at the minimum, and kg of game mass per kg of file mass
  function teamPhys(team) {
    const f = F125[team && team.f125] || F125.ferrari;
    return { mass: PHYS_MIN + (f.massF125 - 760) * PHYS_SPREAD, wing: f.wing };
  }

  // pace = fraction of the grip the AI learned each circuit allows (js/limits.js)
  const DIFFICULTY = [
    // (power: an engine ladder under Expert's, so a circuit taken flat out, where corner pace
    // counts for nothing, still sets the levels apart: at Varenna Rookie to Expert lapped within
    // 0.4 per cent of each other)
    { id: 'rookie', name: 'ROOKIE', pace: 0.62, aggr: 0.25, power: 0.93 },
    { id: 'amateur', name: 'AMATEUR', pace: 0.68, aggr: 0.45, power: 0.95 },
    { id: 'pro', name: 'PRO', pace: 0.74, aggr: 0.7, power: 0.965 },
    // (from Expert up the AI already corners as fast as it can drive the car: a higher pace barely
    // shows on the clock. Engine sets the top two apart, so each step up is a faster field on every
    // circuit: Expert a touch under the player's car, Legend 5 per cent over it)
    { id: 'expert', name: 'EXPERT', pace: 0.82, aggr: 0.85, power: 0.98 },
    { id: 'legend', name: 'LEGEND', pace: 1.0, aggr: 1.0, power: 1.05 },
    // the gentle end, for a first race. Added after Legend so saves and tools keep their numbers;
    // ORDER is the order players see. power: cornering speed alone cannot open a real gap, a
    // field this relaxed also holds back on the straights. Spaced so each step down is a few
    // seconds a lap (Hakone arcade, median best: 76.4, 71.8, then Rookie 68.4)
    { id: 'beginner', name: 'BEGINNER', pace: 0.54, aggr: 0.1, power: 0.72 },
    { id: 'novice', name: 'NOVICE', pace: 0.58, aggr: 0.18, power: 0.86 },
  ];
  const ORDER = [5, 6, 0, 1, 2, 3, 4];

  const POINTS = [25, 18, 15, 12, 10, 8, 6, 4, 2, 1];

  // What race setup offers and what a room offers too: the values and the words, once (js/ui.js SETUP, js/netset.js).
  // say and of may ask what is being set up: { sim, tt }
  const TOD_WORD = { 5.5: 'DAWN', 7: 'MORNING', 9: 'MORNING', 12: 'MIDDAY', 15: 'AFTERNOON', 17.5: 'SUNSET', 18.5: 'DUSK', 19.5: 'NIGHT', 21: 'NIGHT', 23: 'NIGHT', 0: 'MIDNIGHT' };
  const hhmm = v => String(Math.floor(v)).padStart(2, '0') + ':' + String(Math.round((v % 1) * 60)).padStart(2, '0');
  // The weather: the sky (the circuit's own, sunny, or cloudy at a cover) and, in simulation races, rain at a strength
  // or a changeable day. (Where it cannot rain, rain is cloud: wxCfg in js/game.js)
  const wxKinds = x => (x.sim && !x.tt ? ['dry', 'sunny', 'cloudy', 'rain', 'mixed'] : ['dry', 'sunny', 'cloudy']);
  const OPTIONS = {
    weather: { name: 'Weather', say: x => 'Circuit sky is the usual sky of the circuit. ' + (wxKinds(x).includes('rain') ? 'On a changeable day rain comes or goes during the race' : 'Rain is for simulation races only'), of: wxKinds, text: v => ({ dry: 'CIRCUIT SKY', sunny: 'SUNNY', cloudy: 'CLOUDY', rain: 'RAIN', mixed: 'CHANGEABLE' })[v] },
    cloudLv: { name: 'Cloud cover', say: 'How much of the sky is cloud', of: [0.25, 0.5, 0.75, 1], text: v => ({ 0.25: 'LIGHT', 0.5: 'HALF', 0.75: 'MOSTLY CLOUDY', 1: 'OVERCAST' })[v] },
    rainLv: { name: 'Rain intensity', say: 'How hard it rains', of: [0.2, 0.4, 0.6, 0.8, 1], text: v => ({ 0.2: 'DRIZZLE', 0.4: 'LIGHT', 0.6: 'MODERATE', 0.8: 'HEAVY', 1: 'STORM' })[v] },
    // (the hour the race starts at)
    tod: { name: 'Time of day', say: 'When the session starts. At dusk and at night the floodlights are on', of: ['track', 5.5, 7, 9, 12, 15, 17.5, 18.5, 19.5, 21, 23, 0], text: v => (v === 'track' ? 'CIRCUIT DEFAULT' : hhmm(v) + (TOD_WORD[v] ? '  ' + TOD_WORD[v] : '')) },
    safetyCar: { name: 'Safety car', say: 'On: it can come out, for example after a crash. Always: it comes out in every race of 3 laps or more', of: ['on', 'off', 'always'], text: v => v.toUpperCase() },
    mandatory: { name: 'Mandatory pit stop', say: 'Every car must use two different tyres. Not in a wet race', of: [true, false], text: v => (v ? 'ON' : 'OFF') },
    collisions: { name: 'Collision penalties', say: 'Time penalties for causing a collision, for you and the AI drivers alike. Normal: a clear mistake that cost the other driver something. Strict: light contact and the first lap count in full', of: ['off', 'normal', 'strict'], text: v => v.toUpperCase() },
    damage: { name: 'Damage', say: x => 'Full: parts break off, tyres puncture, the engine and the gearbox can fail' + (x.sim ? '. Front wing only: nothing else breaks' : ''), of: x => (x.sim ? ['full', 'limited', 'off'] : ['off', 'full']), text: v => ({ full: 'FULL', limited: 'FRONT WING ONLY', off: 'OFF' })[v] },
    crash: { name: 'Crash physics', say: 'How the car crumples. Original: in a few large pieces. Soft-body: every part bends and folds by itself', of: ['std', 'beam'], text: v => ({ std: 'ORIGINAL', beam: 'SOFT-BODY' })[v] },
  };

  F1.Data = { TEAMS, DIFFICULTY, ORDER, POINTS, F125, teamPhys, OPTIONS };
})(typeof window !== 'undefined' ? window : globalThis);
