// Shader tuning panel. F7 shows or hides it. Tabs: Cars (each team's body shading, on top of the
// values for all cars, and the tunnel's reflections), Tyres (every value of js/r3-tyre.js SCHEMA, with
// a wear and compound preview), Light, Picture, Grass and Tracks (the scene's own values). Each value
// has a slider and a number box (colours a picker); changes show at once. Double-click a name, or
// its reset arrow, to put it back to its default; a value off its default is marked, and the tabs,
// sections and team chips count them. A search box finds any value in any tab.
// Save writes tyre-shader.json (all values) to the downloads folder, to be sent back and made the
// defaults; Load reads such a file back in. The values also stay in this browser between visits,
// until the defaults change.
(function (G) {
  'use strict';
  const F1 = G.F1, KEY = 'slip_tyretune';
  let panel = null;
  const T = () => F1.R3Tyre;
  // The scene's own values (not the tyres'): the ambient (shade) light every lit surface takes, a
  // multiplier on the sky and bounce light, and a lift added by a share of the surface's colour.
  const SC_SCHEMA = [
    // the sun's colour (js/render3d.js sunPhys): the solar spectrum through the air at the sun's height
    { group: 'Sun colour', key: 'sunPhys', label: 'Physical colour (share; 0: the photograph)', type: 'f', min: 0, max: 1, step: 0.01, def: 1, sun: true },
    { group: 'Sun colour', key: 'sunWB', label: 'Camera white balance (K)', type: 'f', min: 4000, max: 7500, step: 50, def: 5500, sun: true },
    { group: 'Sun colour', key: 'sunHaze', label: 'Haze (aerosol depth)', type: 'f', min: 0, max: 0.4, step: 0.005, def: 0.03, sun: true },
    { group: 'Sun colour', key: 'sunAlpha', label: 'Haze grain (Angstrom exponent)', type: 'f', min: 0, max: 2.5, step: 0.05, def: 1.3, sun: true },
    { group: 'Sun colour', key: 'sunSat', label: 'Colour strength', type: 'f', min: 0, max: 1.5, step: 0.01, def: 1, sun: true },
    // the sun's glare: the light shafts from it, the bloom round every bright thing, the halo in the sky
    { group: 'Sun glare', key: 'glareShaft', label: 'Sun rays (light shafts, x)', type: 'f', min: 0, max: 2, step: 0.01, def: 0.6 },
    { group: 'Sun glare', key: 'glareBloom', label: 'Bloom (glow round bright light, x)', type: 'f', min: 0, max: 2, step: 0.01, def: 0.8 },
    { group: 'Sun glare', key: 'glareSky', label: 'Halo round the sun in the sky (x)', type: 'f', min: 0, max: 2, step: 0.01, def: 0.6 },
    { group: 'Sun colour', key: 'sunFloodFrom', label: 'Floodlights take over below (deg)', type: 'f', min: 0, max: 14, step: 0.5, def: 4, sun: true },
    // night (js/render3d.js applyTod), on the panel's Night tab: every value works live; the hour can be
    // pinned at dusk, night or midnight there to look at it (night mode)
    { group: 'Night: exposure', key: 'nightLv', label: 'Overall brightness (what the camera exposes for, x)', type: 'f', min: 0.05, max: 1.5, step: 0.01, def: 0.67, sun: true },
    { group: 'Night: exposure', key: 'nightAeMax', label: 'Auto exposure: most it opens up (x)', type: 'f', min: 0.5, max: 6, step: 0.05, def: 2.2, sun: true },
    { group: 'Night: exposure', key: 'nightCity', label: 'Harbour town street lamps (x of circuit floodlights)', type: 'f', min: 0.2, max: 2, step: 0.01, def: 0.84, sun: true },
    { group: 'Night: floodlights', key: 'nightFlood', label: 'Floodlight strength on the circuit (x)', type: 'f', min: 0, max: 4, step: 0.01, def: 2.76, sun: true },
    { group: 'Night: floodlights', key: 'nightKey', label: 'Overhead share (direct light from above; the rest is fill)', type: 'f', min: 0, max: 1, step: 0.01, def: 0.4, sun: true },
    { group: 'Night: floodlights', key: 'nightKeyEl', label: 'Overhead light height (deg)', type: 'f', min: 20, max: 90, step: 1, def: 85, sun: true },
    { group: 'Night: floodlights', key: 'nightBounce', label: 'Even fill (bounced light; the rest comes from the towers themselves)', type: 'f', min: 0, max: 1, step: 0.01, def: 0.2, sun: true },
    { group: 'Night: floodlights', key: 'nightTowerFill', label: 'Light from each tower (x)', type: 'f', min: 0, max: 4, step: 0.01, def: 1, sun: true },
    { group: 'Night: floodlights', key: 'nightFill', label: 'Fill from many towers (x)', type: 'f', min: 0, max: 4, step: 0.01, def: 1, sun: true },
    { group: 'Night: floodlights', key: 'nightShadow', label: 'Full shadow maps from the overhead light (1 on: slower)', type: 'f', min: 0, max: 1, step: 1, def: 0, sun: true },
    { group: 'Night: towers', key: 'nightTowers', label: 'The towers as lights of their own: share of the floodlights\u2019 direct light (0 off)', type: 'f', min: 0, max: 1, step: 0.01, def: 0.8, sun: true },
    { group: 'Night: towers', key: 'nightTowerBoost', label: 'Tower lights: brightness (x)', type: 'f', min: 0, max: 4, step: 0.01, def: 1, sun: true },
    { group: 'Night: towers', key: 'nightTowerCone', label: 'Tower lights: reach round the camera (m)', type: 'f', min: 15, max: 120, step: 1, def: 35, sun: true },
    { group: 'Night: towers', key: 'nightTowerSoft', label: 'Tower lights: cone edge softness', type: 'f', min: 0, max: 1, step: 0.01, def: 0.5, sun: true },
    { group: 'Night: towers', key: 'nightTowerShadow', label: 'Tower shadows: softness (texels)', type: 'f', min: 0, max: 8, step: 0.1, def: 1.5, sun: true },
    { group: 'Night: towers', key: 'nightTowerMap', label: 'Tower shadows: sharpness (map size, 512 to 2048)', type: 'f', min: 512, max: 2048, step: 512, def: 1024, sun: true },
    { group: 'Night: floodlights', key: 'nightCarShadow', label: 'Cars: soft footprint shadows from the two nearest towers (0 off)', type: 'f', min: 0, max: 1, step: 0.01, def: 0.84, sun: true },
    { group: 'Night: floodlights', key: 'nightShadowLen', label: 'Cars: those footprint shadows\u2019 length (x)', type: 'f', min: 0, max: 4, step: 0.01, def: 0, sun: true },
    { group: 'Night: floodlights', key: 'nightSoft', label: 'Shadow softness when on (x)', type: 'f', min: 0, max: 4, step: 0.01, def: 1, sun: true },
    { group: 'Night: floodlights', key: 'nightReflLamps', label: 'Floodlights reflected in the cars’ paint (x)', type: 'f', min: 0, max: 2, step: 0.01, def: 0.45, sun: true },
    { group: 'Night: floodlights', key: 'nightLamps', label: 'The lamps themselves: brightness (x)', type: 'f', min: 0, max: 4, step: 0.01, def: 1, sun: true },
    { group: 'Night: floodlights', key: 'nightFar', label: 'Distant lamps and beacons (x)', type: 'f', min: 0, max: 4, step: 0.01, def: 1, sun: true },
    { group: 'Night: sky', key: 'nightSky', label: 'Night sky glow (x)', type: 'f', min: 0, max: 1.5, step: 0.01, def: 0.1, sun: true },
    { group: 'Night: sky', key: 'nightSkyLv', label: 'Night sky level (share of the dusk sky; 0 black)', type: 'f', min: 0, max: 1, step: 0.01, def: 0.12, sun: true },
    { group: 'Night: sky', key: 'nightCloud', label: 'Clouds at night: darker by (share)', type: 'f', min: 0, max: 1, step: 0.01, def: 0.96, sun: true },
    { group: 'Night: sky', key: 'nightStars', label: 'Stars (x)', type: 'f', min: 0, max: 3, step: 0.01, def: 1, sun: true },
    { group: 'Night: sky', key: 'nightHorizon', label: 'Floodlit glow on the horizon (x)', type: 'f', min: 0, max: 6, step: 0.01, def: 0.3, sun: true },
    { group: 'Night: sky', key: 'nightHaze', label: 'Floodlit haze in the air (x)', type: 'f', min: 0, max: 4, step: 0.01, def: 1, sun: true },
    { group: 'Night: surfaces', key: 'nightGrass', label: 'Grass under floodlights: darker by (share)', type: 'f', min: 0, max: 1, step: 0.01, def: 0.78, sun: true },
    { group: 'Night: surfaces', key: 'nightTree', label: 'Tree leaves at night: darker by (share)', type: 'f', min: 0, max: 1, step: 0.01, def: 0.35, sun: true },
    { group: 'Night: surfaces', key: 'nightTreeGrey', label: 'Tree leaves at night: greyer by (share)', type: 'f', min: 0, max: 1, step: 0.01, def: 0.5, sun: true },
    { group: 'Night: surfaces', key: 'nightGrassGrey', label: 'Grass under floodlights: greyer by (share; below 0 deeper green)', type: 'f', min: -1, max: 1, step: 0.01, def: -0.35, sun: true },
    { group: 'Night: surfaces', key: 'nightGravel', label: 'Gravel under floodlights: darker by (share)', type: 'f', min: 0, max: 1, step: 0.01, def: 0.2, sun: true },
    { group: 'Night: surfaces', key: 'nightBoards', label: 'Advertising boards glow (x)', type: 'f', min: 0, max: 4, step: 0.01, def: 1, sun: true },
    { group: 'Night: surfaces', key: 'nightCockpit', label: 'Cockpit lifted (x)', type: 'f', min: 0, max: 3, step: 0.01, def: 1, sun: true },
    { group: 'Night: picture', key: 'nightSat', label: 'Colour saturation lift', type: 'f', min: 0, max: 1, step: 0.01, def: 0.2, sun: true },
    { group: 'Night: picture', key: 'nightBloom', label: 'Bloom (x of the daytime value)', type: 'f', min: 0, max: 1.5, step: 0.01, def: 0.12, sun: true },
    { group: 'Night: picture', key: 'nightAO', label: 'Ambient occlusion (x of the daytime value)', type: 'f', min: 0, max: 1.5, step: 0.01, def: 0.55, sun: true },
    { group: 'Night: picture', key: 'nightContact', label: 'Contact shadow under the cars lighter by', type: 'f', min: 0, max: 0.5, step: 0.005, def: 0.05, sun: true },
    { group: 'Night: picture', key: 'nightSmoke', label: 'Smoke and dust brightness (x)', type: 'f', min: 0, max: 3, step: 0.01, def: 1, sun: true },
    // the tunnel's reflections, as multipliers of the level they stand at now (1 = as it is): the car's paint and the tyres, by day
    // and by night (the two blend with the time of day). The tyres' value is their own brightness, whatever the car's is.
    { group: 'Tunnel reflections (x current)', key: 'tunCarDay', label: 'Car, by day', type: 'f', min: 0, max: 4, step: 0.01, def: 0.73 },
    { group: 'Tunnel reflections (x current)', key: 'tunWheelDay', label: 'Wheels, by day', type: 'f', min: 0, max: 4, step: 0.01, def: 1.93 },
    { group: 'Tunnel reflections (x current)', key: 'tunCarNight', label: 'Car, at night', type: 'f', min: 0, max: 4, step: 0.01, def: 0.67 },
    { group: 'Tunnel reflections (x current)', key: 'tunWheelNight', label: 'Wheels, at night', type: 'f', min: 0, max: 4, step: 0.01, def: 1 },
    { group: 'Scene lighting', key: 'ambK', label: 'Ambient (shade) light', type: 'f', min: 0, max: 4, step: 0.01, def: 0.53, u: 'uAmbK' },
    { group: 'Scene lighting', key: 'ambAdd', label: 'Ambient lift (x colour)', type: 'f', min: 0, max: 1, step: 0.005, def: 0, u: 'uAmbAdd' },
    // the darks: what shades a car and the road round it
    { group: 'Shade and darks', key: 'carShadeAmt', label: 'Shadow under the car (strength)', type: 'f', min: 0, max: 1, step: 0.01, def: 1, post: 'a' },
    { group: 'Shade and darks', key: 'carShadeFloor', label: 'Shadow under the car (lightest it gets to black)', type: 'f', min: 0, max: 0.6, step: 0.005, def: 0.03, post: 'f' },
    { group: 'Shade and darks', key: 'carSelf', label: 'Car self-shade (its own sky cover)', type: 'f', min: 0, max: 1, step: 0.01, def: 0.7, u: 'uCarSelfK' },
    { group: 'Shade and darks', key: 'carAO', label: 'Car ground occlusion (darkening low on the car)', type: 'f', min: 0, max: 1.5, step: 0.01, def: 0.7, u: 'uCarAOK' },
    // auto exposure: the picture's brightness measured and eased toward a target, no part left too dark or bright
    { group: 'Auto exposure', key: 'autoExp', label: 'Strength (0 off)', type: 'f', min: 0, max: 1, step: 0.01, def: 1, q: 'autoExp' },
    { group: 'Auto exposure', key: 'aeKey', label: 'Target brightness', type: 'f', min: 0.05, max: 0.6, step: 0.005, def: 0.2, q: 'aeKey' },
    { group: 'Auto exposure', key: 'aeMin', label: 'Darkest it may go (x)', type: 'f', min: 0.2, max: 1, step: 0.01, def: 0.6, q: 'aeMin' },
    { group: 'Auto exposure', key: 'aeMax', label: 'Brightest it may go (x)', type: 'f', min: 1, max: 5, step: 0.01, def: 3.2, q: 'aeMax' },
    { group: 'Auto exposure', key: 'aeSpeed', label: 'Adapt speed', type: 'f', min: 0.1, max: 6, step: 0.05, def: 1.2, q: 'aeSpeed' },
    { group: 'Auto exposure', key: 'aeCenter', label: 'Weight to the middle of the picture', type: 'f', min: 0, max: 1, step: 0.01, def: 0.6, q: 'aeCenter' },
    { group: 'Auto exposure', key: 'aeSky', label: 'Weight to the top of the picture (the sky)', type: 'f', min: 0, max: 1, step: 0.01, def: 0.35, q: 'aeSky' },
    { group: 'Auto exposure', key: 'aeSun', label: 'Close down with the sun in the picture (0 off)', type: 'f', min: 0, max: 1, step: 0.01, def: 1, q: 'aeSun' },
    { group: 'Shade and darks', key: 'blackLift', label: 'Shadow lift (the darkest values come up)', type: 'f', min: 0, max: 0.12, step: 0.001, def: 0.03, post: 'bl' },
    // the road (js/r3-shaders.js asphaltWear, js/render3d.js roadTune): its photo's tile and relief, and
    // how the shader lifts and wears it in; the Road tab
    { group: 'Road: texture', key: 'roadTile', label: 'Grain size: the photo’s tile (m; smaller is finer)', type: 'f', min: 0.3, max: 4, step: 0.05, def: 1.65 },
    { group: 'Road: texture', key: 'roadNormal', label: 'Relief of the stones (x)', type: 'f', min: 0, max: 3, step: 0.01, def: 1 },
    { group: 'Road: texture', key: 'roadGrain', label: 'Grain contrast: light and dark stones (x)', type: 'f', min: 0, max: 3, step: 0.01, def: 1.92, u: 'uRdGrain' },
    { group: 'Road: shading', key: 'roadGain', label: 'Brightness (the photo’s lift)', type: 'f', min: 1, max: 12, step: 0.05, def: 5.5, u: 'uRdGain' },
    { group: 'Road: shading', key: 'roadSat', label: 'Colour left in the photo (0 grey)', type: 'f', min: 0, max: 1.5, step: 0.01, def: 0.3, u: 'uRdSat' },
    { group: 'Road: shading', key: 'roadTint', label: 'Tint', type: 'c', def: '#ffffff', u: 'uRdTint' },
    { group: 'Road: shading', key: 'roadRough', label: 'Roughness (x)', type: 'f', min: 0.2, max: 2, step: 0.01, def: 0.81, u: 'uRdRough' },
    { group: 'Road: wear', key: 'roadRub', label: 'Rubber on the racing line (x)', type: 'f', min: 0, max: 3, step: 0.01, def: 1, u: 'uRdRub' },
    { group: 'Road: wear', key: 'roadMarb', label: 'Marbles off the line (x)', type: 'f', min: 0, max: 3, step: 0.01, def: 1, u: 'uRdMarb' },
    { group: 'Road: wear', key: 'roadPatch', label: 'Repair patches (x)', type: 'f', min: 0, max: 2, step: 0.01, def: 1, u: 'uRdPatch' },
    { group: 'Road: wear', key: 'roadSeal', label: 'Tar seal round the patches (x)', type: 'f', min: 0, max: 2, step: 0.01, def: 1, u: 'uRdSeal' },
    { group: 'Road: rain', key: 'wetDark', label: 'Wet road: darkening (x of the old)', type: 'f', min: 0, max: 2.5, step: 0.01, def: 1 },
    { group: 'Road: rain', key: 'wetSky', label: 'Wet road: strength of the sky reflected in it (x)', type: 'f', min: 0, max: 1.5, step: 0.01, def: 0.4 },
    { group: 'Road: rain', key: 'wetSkyBlur', label: 'Wet road: least blur of the sky in it (0 sharp, 0.9 the dry road)', type: 'f', min: 0, max: 0.95, step: 0.01, def: 0.3 },
    { group: 'Road: rain', key: 'wetBlur', label: 'Wet road reflections: blur and distortion (x; 0 a mirror)', type: 'f', min: 0, max: 3, step: 0.01, def: 1.3 },
    { group: 'Road: rain', key: 'wetRefl', label: 'Wet road reflections: strength (x)', type: 'f', min: 0, max: 3, step: 0.01, def: 1.5 },
    { group: 'Road: rain', key: 'rainStreak', label: 'Falling rain streaks: strength (x)', type: 'f', min: 0, max: 3, step: 0.01, def: 1 },
    { group: 'Road: rain', key: 'sprayLit', label: 'Spray off the tyres: brightness (x of the old grey)', type: 'f', min: 0.5, max: 3, step: 0.01, def: 1.25 },
    { group: 'Road: wear', key: 'roadMarks', label: 'Tyre marks: braking, corners, wheelspin (x)', type: 'f', min: 0, max: 3, step: 0.01, def: 1, u: 'uRdMarks' },
    { group: 'Road: wear', key: 'roadEdge', label: 'Dust along the edges (x)', type: 'f', min: 0, max: 3, step: 0.01, def: 1, u: 'uRdEdge' },
    { group: 'Road: wear', key: 'roadLane', label: 'Paving lanes and their joints (x)', type: 'f', min: 0, max: 3, step: 0.01, def: 1, u: 'uRdLane' },
    { group: 'Road: wear', key: 'roadDrift', label: 'Slow drift of tone along the road (x)', type: 'f', min: 0, max: 4, step: 0.01, def: 1, u: 'uRdDrift' },
    // the camera (js/r3-post.js): lens distortion, sensor noise, halation, glare and flare (keys cam*: kept out of the saved-values check)
    { group: 'Picture: lens', key: 'camDist', label: 'Distortion (1 = the real lens)', type: 'f', min: 0, max: 3, step: 0.05, def: 1, q: 'camDist' },
    { group: 'Picture: lens', key: 'camTca', label: 'Colour fringing (1 = the real lens)', type: 'f', min: 0, max: 10, step: 0.1, def: 1, q: 'camTca' },
    { group: 'Picture: lens', key: 'camGrad', label: 'Onboard graduated ND (stops at the top)', type: 'f', min: 0, max: 3, step: 0.1, def: 1, q: 'camGrad' },
    { group: 'Picture: lens', key: 'camVig', label: 'Vignetting left after correction', type: 'f', min: 0, max: 1, step: 0.01, def: 0.4, q: 'camVig' },
    { group: 'Picture: sensor noise', key: 'camNoiseShot', label: 'Shot noise at base ISO', type: 'f', min: 0, max: 0.002, step: 0.00001, def: 0.00002, q: 'camNoiseShot' },
    { group: 'Picture: sensor noise', key: 'camNoiseRead', label: 'Read noise (1 = real cameras)', type: 'f', min: 0, max: 5, step: 0.05, def: 1, q: 'camNoiseRead' },
    { group: 'Picture: sensor noise', key: 'camNoiseWhite', label: 'Sensor clip (scene brightness)', type: 'f', min: 0.5, max: 8, step: 0.1, def: 2, q: 'camNoiseWhite' },
    { group: 'Picture: halation', key: 'camHal', label: 'Strength', type: 'f', min: 0, max: 2, step: 0.01, def: 0.12, q: 'camHal' },
    { group: 'Picture: halation', key: 'camHalR', label: 'Tint: red', type: 'f', min: 0, max: 1, step: 0.01, def: 1, q: 'camHalR' },
    { group: 'Picture: halation', key: 'camHalG', label: 'Tint: green', type: 'f', min: 0, max: 1, step: 0.01, def: 0.32, q: 'camHalG' },
    { group: 'Picture: halation', key: 'camHalB', label: 'Tint: blue', type: 'f', min: 0, max: 1, step: 0.01, def: 0.12, q: 'camHalB' },
    { group: 'Picture: glare and flare', key: 'camStar', label: 'Sun: star spikes', type: 'f', min: 0, max: 6, step: 0.05, def: 1.4, q: 'camStar' },
    { group: 'Picture: glare and flare', key: 'camStarLen', label: 'Sun: spike length', type: 'f', min: 0.05, max: 3, step: 0.01, def: 0.35, q: 'camStarLen' },
    { group: 'Picture: glare and flare', key: 'camStarRot', label: 'Aperture turn (radians)', type: 'f', min: 0, max: 1.05, step: 0.01, def: 0.3, q: 'camStarRot' },
    { group: 'Picture: glare and flare', key: 'camGhost', label: 'Sun: lens ghosts (1 = real coatings)', type: 'f', min: 0, max: 5, step: 0.05, def: 1, q: 'camGhost' },
    { group: 'Picture: glare and flare', key: 'camVeil', label: 'Sun: veil over the picture', type: 'f', min: 0, max: 0.2, step: 0.001, def: 0.01, q: 'camVeil' },
    { group: 'Picture: glare and flare', key: 'camCore', label: 'Sun: blown core and glow', type: 'f', min: 0, max: 2, step: 0.01, def: 0.35, q: 'camCore' },
    { group: 'Picture: glare and flare', key: 'camDirt', label: 'Sun: dirt on the lens', type: 'f', min: 0, max: 0.1, step: 0.001, def: 0.006, q: 'camDirt' },
    { group: 'Picture: glare and flare', key: 'camSunRatio', label: 'Sun: brightness against the sky', type: 'f', min: 1000, max: 100000, step: 1000, def: 20000, q: 'camSunRatio' },
    { group: 'Picture', key: 'contrast', label: 'Contrast', type: 'f', min: 0.7, max: 1.6, step: 0.01, def: 1.03, post: 'ct' },
    { group: 'Picture', key: 'pivot', label: 'Contrast pivot (what stays put)', type: 'f', min: 0.05, max: 0.8, step: 0.01, def: 0.31, post: 'pv' },
    // luminance-saturation curve: colour fades as brightness falls (and a little at the very top)
    { group: 'Lum-sat curve', key: 'lsDark', label: 'Saturation lost at black', type: 'f', min: 0, max: 1, step: 0.01, def: 0.42, post: 'ls' },
    { group: 'Lum-sat curve', key: 'lsKnee', label: 'Full colour from (brightness)', type: 'f', min: 0.05, max: 0.9, step: 0.01, def: 0.43, post: 'ls' },
    { group: 'Lum-sat curve', key: 'lsHigh', label: 'Saturation lost at white', type: 'f', min: 0, max: 1, step: 0.01, def: 0.15, post: 'ls' },
    { group: 'Lum-sat curve', key: 'lsHiStart', label: 'Highlight roll-off starts at', type: 'f', min: 0.4, max: 0.99, step: 0.01, def: 0.8, post: 'ls' },
    { group: 'Shade and darks', key: 'ckAlb', label: 'Cockpit interior brightness', type: 'f', min: 0.005, max: 0.2, step: 0.001, def: 0.014, u: 'uCkAlb' },
    { group: 'Shade and darks', key: 'ckAO', label: 'Cockpit well darkness', type: 'f', min: 0, max: 1, step: 0.01, def: 0.72, u: 'uCkAO' },
    { group: 'Shade and darks', key: 'ssao', label: 'Screen-space occlusion (corners, crevices)', type: 'f', min: 0, max: 1.5, step: 0.01, def: 0.6, post: 'ao' },
    // the grass (ground and blades alike, js/r3-shaders.js LAWN): its colour, then the patterns that vary it.
    // (defaults: a less saturated, slightly warm green; the old one read as a painted lawn)
    { group: 'Grass colour', key: 'gHue', label: 'Hue turn (- yellower, + bluer)', type: 'f', min: -40, max: 40, step: 0.5, def: -4, u: 'uGHue', c: 0 },
    { group: 'Grass colour', key: 'gSat', label: 'Saturation', type: 'f', min: 0, max: 2, step: 0.01, def: 0.43, u: 'uGHue', c: 1 },
    { group: 'Grass colour', key: 'gBright', label: 'Brightness', type: 'f', min: 0.3, max: 2, step: 0.01, def: 0.98, u: 'uGHue', c: 2 },
    { group: 'Grass colour', key: 'gWarm', label: 'Warmth (dry, sun-bleached)', type: 'f', min: -1, max: 1.5, step: 0.01, def: 0.67, u: 'uGHue', c: 3 },
    { group: 'Tree colour', key: 'tHue', label: 'Hue turn (- yellower, + bluer)', type: 'f', min: -40, max: 40, step: 0.5, def: -5, u: 'uTHue', c: 0 },
    { group: 'Tree colour', key: 'tSat', label: 'Saturation', type: 'f', min: 0, max: 2, step: 0.01, def: 0.55, u: 'uTHue', c: 1 },
    { group: 'Tree colour', key: 'tBright', label: 'Brightness', type: 'f', min: 0.3, max: 2, step: 0.01, def: 0.9, u: 'uTHue', c: 2 },
    { group: 'Tree colour', key: 'tWarm', label: 'Warmth (olive, sun-dried)', type: 'f', min: -1, max: 1.5, step: 0.01, def: 0.5, u: 'uTHue', c: 3 },
    { group: 'Grass colour', key: 'gTint', label: 'Tint (multiplies)', type: 'c', def: '#ffffff', u: 'uGTint' },
    { group: 'Grass colour', key: 'gHot', label: 'Darker looking into the sun, lighter with it behind (0 flat)', type: 'f', min: 0, max: 0.9, step: 0.01, def: 0.5, u: 'uGrassHot' },
    { group: 'Grass patterns', key: 'gPoa', label: 'Meadow grass clumps (paler, yellower)', type: 'f', min: 0, max: 3, step: 0.01, def: 1, u: 'uGAlgA', c: 0 },
    { group: 'Grass patterns', key: 'gFescue', label: 'Fescue clumps (finer, blue-green)', type: 'f', min: 0, max: 3, step: 0.01, def: 1.1, u: 'uGAlgA', c: 1 },
    { group: 'Grass patterns', key: 'gClover', label: 'Clover and weed spots', type: 'f', min: 0, max: 3, step: 0.01, def: 1, u: 'uGAlgA', c: 2 },
    { group: 'Grass patterns', key: 'gYellow', label: 'Yellow dry patches', type: 'f', min: 0, max: 1.1, step: 0.01, def: 0.83, u: 'uGAlgA', c: 3 },
    { group: 'Grass patterns', key: 'gDrought', label: 'Drought stress (crests, slopes go straw)', type: 'f', min: 0, max: 3, step: 0.01, def: 3, u: 'uGAlgB', c: 0 },
    { group: 'Grass patterns', key: 'gWear', label: 'Wear beside the track (toward soil)', type: 'f', min: 0, max: 2.2, step: 0.01, def: 1, u: 'uGAlgB', c: 1 },
    { group: 'Grass patterns', key: 'gEdge', label: 'Worn strip at the tarmac edge', type: 'f', min: 0, max: 1.33, step: 0.01, def: 1.33, u: 'uGAlgB', c: 2 },
    { group: 'Grass patterns', key: 'gField', label: 'Field patchwork (big uneven patches)', type: 'f', min: 0, max: 2, step: 0.01, def: 0.53, u: 'uGAlgB', c: 3 },
    { group: 'Grass patterns', key: 'gClump', label: 'Clump size (x)', type: 'f', min: 0.2, max: 5, step: 0.05, def: 0.2, u: 'uGAlgC', c: 0 },
    { group: 'Grass patterns', key: 'gYSize', label: 'Yellow patch size (x)', type: 'f', min: 0.2, max: 5, step: 0.05, def: 0.2, u: 'uGAlgC', c: 1 },
    { group: 'Grass patterns', key: 'gStripes', label: 'Mowing stripes', type: 'f', min: 0, max: 4, step: 0.01, def: 1.07, u: 'uGAlgC', c: 2 },
    { group: 'Grass patterns', key: 'gVar', label: 'All variation (x)', type: 'f', min: 0, max: 2, step: 0.01, def: 1.17, u: 'uGAlgC', c: 3 },
    // dead patches: brown straw where wheels and feet kill the turf (behind exit kerbs, past apexes, round marshal posts) and on the driest ground
    { group: 'Grass patterns', key: 'gDead', label: 'Dead patches (brown straw)', type: 'f', min: 0, max: 2, step: 0.01, def: 1, u: 'uGDead', c: 0 },
    { group: 'Grass patterns', key: 'gDSize', label: 'Dead patch size (x)', type: 'f', min: 0.3, max: 3, step: 0.05, def: 1, u: 'uGDead', c: 1 },
    { group: 'Grass from afar', key: 'gTuft', label: 'Tuft light and dark', type: 'f', min: 0, max: 3, step: 0.01, def: 0, u: 'uGFar', c: 0 },
    { group: 'Grass from afar', key: 'gGust', label: 'Wind gust bands', type: 'f', min: 0, max: 5, step: 0.01, def: 3, u: 'uGFar', c: 1 },
    { group: 'Grass from afar', key: 'gSheen', label: 'Low-sun sheen', type: 'f', min: 0, max: 5, step: 0.01, def: 0, u: 'uGFar', c: 2 },
    { group: 'Grass from afar', key: 'gMoist', label: 'Wet and dry ground swing', type: 'f', min: 0, max: 3, step: 0.01, def: 1.65, u: 'uGFar', c: 3 },
    // car physics (js/car.js applyTune): live deltas/multipliers on top of each car's base spec,
    // synced to both main-thread and SimWorker races. Units are human-readable (deg, % front, kN/m, kN, kg).
    { group: 'Physics: Steering & turn-in', key: 'physLock', label: 'Max steering lock (deg)', type: 'f', min: 15, max: 34, step: 0.5, def: 22.9, phys: true },
    { group: 'Physics: Steering & turn-in', key: 'physSteerRate', label: 'Steering speed (x)', type: 'f', min: 0.5, max: 2.5, step: 0.05, def: 1, phys: true },
    { group: 'Physics: Steering & turn-in', key: 'physSteerLow', label: 'Low-speed steering quickness (x)', type: 'f', min: 1, max: 2.6, step: 0.05, def: 1.75, phys: true },
    { group: 'Physics: Steering & turn-in', key: 'physSteerCap', label: 'Assisted steering bite (peak slip x)', type: 'f', min: 0.6, max: 1.4, step: 0.02, def: 1, phys: true },
    { group: 'Physics: Steering & turn-in', key: 'physLowTurn', label: 'Extra slow-corner front bite (0 = pure)', type: 'f', min: 0, max: 0.35, step: 0.01, def: 0, phys: true },
    { group: 'Physics: Tyre grip & balance', key: 'physGripF', label: 'Front tyre grip (x)', type: 'f', min: 0.75, max: 1.35, step: 0.005, def: 1, phys: true },
    { group: 'Physics: Tyre grip & balance', key: 'physGripR', label: 'Rear tyre grip (x)', type: 'f', min: 0.75, max: 1.35, step: 0.005, def: 1, phys: true },
    { group: 'Physics: Tyre grip & balance', key: 'physSlipF', label: 'Front peak slip angle (deg)', type: 'f', min: 4, max: 10, step: 0.1, def: 6.6, phys: true },
    { group: 'Physics: Tyre grip & balance', key: 'physSlipR', label: 'Rear peak slip angle (deg)', type: 'f', min: 4, max: 10, step: 0.1, def: 5.8, phys: true },
    { group: 'Physics: Tyre grip & balance', key: 'physLoadSens', label: 'Load sensitivity (lower = more outer grip)', type: 'f', min: 0.5, max: 1.5, step: 0.02, def: 1, phys: true },
    { group: 'Physics: Aero & speed balance', key: 'physDownforce', label: 'Total downforce (ClA)', type: 'f', min: 2.5, max: 6.5, step: 0.05, def: 4.53, phys: true },
    { group: 'Physics: Aero & speed balance', key: 'physAeroBal', label: 'Aero balance at speed (% front)', type: 'f', min: 35, max: 55, step: 0.25, def: 44.5, phys: true },
    { group: 'Physics: Aero & speed balance', key: 'physAeroMig', label: 'Low-speed forward aero shift (+% front)', type: 'f', min: -5, max: 12, step: 0.25, def: 4.5, phys: true },
    { group: 'Physics: Aero & speed balance', key: 'physDrag', label: 'Aero drag (CdA)', type: 'f', min: 0.7, max: 1.6, step: 0.02, def: 1.12, phys: true },
    { group: 'Physics: Suspension & roll balance', key: 'physArbF', label: 'Front anti-roll bar (kN/m; softer = turn-in)', type: 'f', min: 10, max: 160, step: 1, def: 70, phys: true },
    { group: 'Physics: Suspension & roll balance', key: 'physArbR', label: 'Rear anti-roll bar (kN/m; stiffer = rotation)', type: 'f', min: 10, max: 160, step: 1, def: 50, phys: true },
    { group: 'Physics: Suspension & roll balance', key: 'physSpringF', label: 'Front spring rate (kN/m)', type: 'f', min: 50, max: 260, step: 2, def: 101.8, phys: true },
    { group: 'Physics: Suspension & roll balance', key: 'physSpringR', label: 'Rear spring rate (kN/m)', type: 'f', min: 40, max: 240, step: 2, def: 66.8, phys: true },
    { group: 'Physics: Suspension & roll balance', key: 'physCgFront', label: 'Weight distribution (% front)', type: 'f', min: 42, max: 50, step: 0.25, def: 46, phys: true },
    { group: 'Physics: Differential & rotation', key: 'physDiffCoast', label: 'Off-throttle diff lock (%; lower = freer entry)', type: 'f', min: 0, max: 80, step: 1, def: 25, phys: true },
    { group: 'Physics: Differential & rotation', key: 'physDiffPower', label: 'On-throttle diff lock (%; higher = exit drive)', type: 'f', min: 0, max: 80, step: 1, def: 18, phys: true },
    { group: 'Physics: Differential & rotation', key: 'physDiffPre', label: 'Diff preload (Nm)', type: 'f', min: 0, max: 200, step: 5, def: 0, phys: true },
    { group: 'Physics: Brakes & power', key: 'physBrakeMax', label: 'Peak brake force (kN)', type: 'f', min: 20, max: 45, step: 0.5, def: 33.6, phys: true },
    { group: 'Physics: Brakes & power', key: 'physBrakeBias', label: 'Brake bias (% front)', type: 'f', min: 50, max: 66, step: 0.25, def: 59, phys: true },
    { group: 'Physics: Brakes & power', key: 'physBrakeMig', label: 'Brake migration (% rear off-pedal)', type: 'f', min: 0, max: 8, step: 0.25, def: 2, phys: true },
    { group: 'Physics: Brakes & power', key: 'physPower', label: 'Engine & ERS power (x)', type: 'f', min: 0.7, max: 1.4, step: 0.01, def: 1, phys: true },
    { group: 'Physics: Brakes & power', key: 'physMass', label: 'Car dry mass (kg)', type: 'f', min: 680, max: 900, step: 2, def: 770, phys: true },
  ];
  // every other value of the physics engine (js/car.js TUNE): the car spec as deltas on each car's own, and the
  // engine's global constants (tyre curve, temperature windows, steering geometry, ERS modes, brakes, compounds,
  // surfaces), all live in the Physics tab under 'Physics+'
  // Hover help for every physics value (the label's tooltip). Keys: the curated rows' own keys, and js/car.js TUNE
  // keys ('s:field', 'g:NAME'); families (gears, power curve points, ERS modes, compounds, surfaces, brake curves,
  // grip coefficients) by pattern in physTip.
  const PHYS_TIPS = {
    'g:FFBK.trail': 'How far behind the contact patch centre the tyre\'s side force acts at 5 kN load (it grows with the square root of load). Longer trail = heavier steering and more self-centring. This is the main force you feel through a force feedback wheel.',
    'g:FFBK.slide': 'Where the pneumatic trail has fully collapsed, as a share of the tyre\'s peak slip. Lower = the wheel goes light earlier, warning of understeer sooner; higher = the weight holds on until the tyre is well past its peak.',
    'g:FFBK.tneg': 'What is left of the pneumatic trail once the front tyres slide (share of the full trail). Slightly negative makes a sliding wheel go light and even pull inward, as a real tyre does past the limit.',
    'g:FFBK.mech': 'Mechanical trail from the caster angle: the side force times this arm always centres the wheel, sliding or not. Adds weight that does not drop off at the limit.',
    'g:FFBK.scrub': 'Distance from the kingpin axis to the contact patch centre at the ground. Braking and drive forces act through it: uneven grip left to right tugs the wheel under braking or over bumps.',
    'g:FFBK.jack': 'Weight jacking from kingpin inclination and caster: turning lifts the car, so its weight pushes the wheel back to centre, even when parked. Mainly felt at low speed and on full lock.',
    'g:FFBK.ratio': 'Steering wheel angle per road wheel angle. A higher ratio divides the front tyres\' twisting torque more before it reaches your hands: lighter but slower steering.',
    'g:FFBK.assist': 'Share of the steering torque the power steering takes off the driver. 0 = unassisted rack (very heavy in an F1 car), 0.72 = a typical F1 setting. Affects only the force feedback, not the car\'s handling.',
    physLock: 'The most the front wheels can turn, in degrees at the road wheel. More lets you take hairpins tighter and catch bigger slides; F1 cars run about 20 to 23. Your wheel or keys reach this at full input.',
    physSteerRate: 'How fast the front wheels follow your input, as a multiplier. Higher feels sharper and twitchier; lower smooths keyboard and pad steering but lags in quick direction changes.',
    physSteerLow: 'Extra steering speed at low speed (hairpins, chicanes), on top of the steering speed. Real racks are the same ratio everywhere, but low-speed corners need far more lock, so this keeps them reachable on keys and pads.',
    physSteerCap: 'How far past the front tyres\u2019 grip peak the steering assist lets you go on keys and pads, as a multiple of the peak slip angle. Above 1 gives more bite and more scrub; below 1 keeps the front just under its limit.',
    physLowTurn: 'Extra front cornering grip in slow corners only, an aid with no physical cause. 0 is the pure model. Raise it if slow corners push wide; it fades out with speed and throttle.',
    physGripF: 'Front tyre grip multiplier (cornering and braking). Raising it adds front bite and moves the balance toward oversteer; lowering it gives understeer.',
    physGripR: 'Rear tyre grip multiplier (cornering and traction). Raising it plants the rear and gives understeer; lowering it makes the rear step out under power and on entry.',
    physSlipF: 'The slip angle at which the front tyres reach their peak cornering force. A larger angle gives a softer, more progressive front that needs more lock; a smaller one is sharper and lets go sooner.',
    physSlipR: 'The rear tyres\u2019 peak slip angle. Larger makes slides slower and easier to catch; smaller makes the rear snap.',
    physLoadSens: 'How much grip per kilo the tyres lose as load rises (load sensitivity). Lower keeps more grip on the loaded outside tyres, so weight transfer costs less; higher punishes stiff bars and heavy cars.',
    physDownforce: 'Total downforce coefficient (lift coefficient x frontal area, m\u00b2). Downforce grows with speed squared: more ClA means more grip in fast corners and harder braking, at the cost of the drag that comes with it in reality (drag is its own slider here).',
    physAeroBal: 'Share of the downforce on the front axle at high speed. More front gives a pointy, oversteering car in fast corners; less front makes fast corners stable with mild understeer (teams run 40 to 45 per cent).',
    physAeroMig: 'How far the aero balance moves forward in slow corners (below about 90 km/h, gone by 187), as a real floor does at the higher ride height there. More helps slow-corner turn-in; negative makes slow corners understeer.',
    physDrag: 'Drag coefficient x frontal area (m\u00b2). Sets top speed and how hard the car slows when you lift: higher drag, lower top speed and quicker deceleration.',
    physArbF: 'Front anti-roll bar stiffness (kN/m at the wheel). Stiffer moves load transfer to the front axle in corners, giving understeer and sharper response; softer gives more front grip mid-corner.',
    physArbR: 'Rear anti-roll bar stiffness. Stiffer transfers more load across the rear, which loses rear grip and gives rotation (oversteer); softer plants the rear.',
    physSpringF: 'Front corner spring rate (kN/m at the wheel). Stiffer holds the front ride height for the floor and sharpens response but rides kerbs worse and transfers load faster.',
    physSpringR: 'Rear corner spring rate. Stiffer gives a firmer rear platform and quicker transitions; softer adds traction over bumps and on exits.',
    physCgFront: 'Share of the car\u2019s weight on the front axle. More front weight adds front grip and stability under braking but gives slow-corner understeer and less traction.',
    physDiffCoast: 'How much the differential locks off the throttle (per cent). Lower lets the rear wheels turn at different speeds on entry for easier rotation; higher stabilises braking and entry but pushes the car straight.',
    physDiffPower: 'How much the differential locks on the throttle. Higher gives better drive out of slow corners but pushes on exit or snaps the rear if you overdo it; lower lets the inside wheel spin.',
    physDiffPre: 'Differential preload (Nm): a lock that is always there, before the power or coast lock adds to it. More makes the car stable but stubborn mid-corner.',
    physBrakeMax: 'Brake force at full pedal (kN, all four wheels). More shortens stops at high speed where downforce gives grip, but locks wheels sooner at low speed.',
    physBrakeBias: 'Share of braking on the front axle. More front is stable but locks the fronts and pushes on entry; more rear helps rotation on entry but locks the rears and can spin the car.',
    physBrakeMig: 'Brake-by-wire migration: how far the bias moves rearward as you come off the pedal (per cent). More helps the car rotate as you trail-brake into the apex.',
    physPower: 'Total power multiplier (engine and MGU-K together). Changes acceleration and top speed.',
    physMass: 'Car mass without fuel (kg). Heavier is slower everywhere: it accelerates, brakes and turns with less g for the same grip, and works the tyres harder.',
    's:fuelMax': 'The fuel tank\u2019s capacity (kg). Sets the most fuel a car can start with; fuel weight adds to the mass and burns off through the race.',
    's:wb': 'Distance between the front and rear axles. Longer is more stable and slower to rotate; shorter turns in quicker and is twitchier. Moves the wheels in the physics live.',
    's:cgH': 'Height of the centre of mass above the road. Higher means more load transfer in braking, acceleration and cornering, so less total grip and more pitch and roll.',
    's:trackF': 'Width between the front tyres\u2019 centres. Wider transfers less load across the front in corners, so more front grip.',
    's:trackR': 'Width between the rear tyres\u2019 centres. Wider gives more rear grip in corners.',
    's:Iz': 'Resistance to rotating in yaw (kg m\u00b2). Lower makes the car change direction and spin faster; higher makes it lazy but easier to catch.',
    's:Iyy': 'Resistance to pitching of the sprung body (kg m\u00b2), the wheels and uprights left out as they are their own masses now. The whole car is about 860 to 1100; the hubs at the axles carry over 400 of that, so the body is about 600. Lower lets the nose dive and squat faster under braking and power, and the body bob quicker over bumps.',
    's:Ixx': 'Resistance to rolling of the sprung body (kg m\u00b2), wheels and uprights left out. An F1 car is low and narrow where its mass is (tub, engine, fuel, driver), so this is small: the reference car\u2019s inertia box gives 75, a parts estimate 70 to 80. Lower makes the body roll settle quicker on turn-in and react quicker to kerbs on one side.',
    's:len': 'The car\u2019s length as the contact checks, gaps and AI spacing see it.',
    's:R': 'The tyre\u2019s rolling radius. Larger means more road speed per wheel turn: effectively taller gearing and less torque at the road.',
    's:IwF': 'Spin inertia of each front wheel with its tyre and brake disc. Higher makes the fronts slower to lock and slower to recover from a lock.',
    's:IwR': 'Spin inertia of each rear wheel. Higher makes wheelspin build and fade slower.',
    's:Ie': 'Inertia of the engine and its gears, felt at the rear wheels through the gear ratio. Higher slows revving, softens downshifts and makes the rear wheels harder to spin up in low gears.',
    's:xModeCl': 'Downforce kept when the wings open on the straights (2026 X-mode, the DRS equivalent), as a share of normal.',
    's:xModeCd': 'Drag kept when the wings open on the straights, as a share of normal. Lower gives more straight-line speed when the mode is active.',
    's:xModeT': 'How long the wing flaps take to move between the cornering and straight-line positions. They open on a straight at full throttle and start closing the moment you brake or lift, so the downforce comes back over this time: longer leaves the car light for the first metres of a braking zone.',
    'g:WAKE.towK': 'How much less drag a car has right behind another, on the wake\u2019s centre line (32 per cent, fading with the gap). This is the slipstream that pulls a following car up on the straights. The tows of several cars ahead multiply, so a train pulls harder; the dirty air is the worst single wake.',
    'g:WAKE.towL': 'How quickly the tow fades with the gap: it falls by a factor e (to 37 per cent) every this many metres. At 39 m a car 10 m back has 25 per cent less drag, 30 m back 15, 60 m back 7.',
    'g:WAKE.dirtK': 'How much downforce a car loses right behind another (18 per cent on the centre line, fading with the gap), the front more than the rear. This is why following closely through fast corners costs grip and pushes the nose wide.',
    'g:WAKE.dirtL': 'How quickly the dirty air clears with the gap: by a factor e every this many metres. At 15 m a car 10 m back loses 9 per cent of its downforce, 20 m back 5.',
    'g:WAKE.w0': 'Half-width of the tow (a bell curve\u2019s spread across the track) right behind the car ahead. Move this far to the side and most of the tow is gone.',
    'g:WAKE.wSpread': 'How much the tow\u2019s width grows per metre behind the car ahead, as a wake spreads. Larger lets a car well back pick up a tow from slightly off line.',
    'g:WAKE.dw0': 'Half-width of the dirty air right behind the car ahead. Wider than the tow (1.5 m against 1.0): the turbulent air spreads further than the low-pressure core.',
    'g:WAKE.dwSpread': 'How much the dirty air widens per metre behind the car ahead.',
    'g:WAKE.range': 'Beyond this gap a car ahead has no effect; the field fades out over the last 20 m before it, so there is no step.',
    'g:ROAD.gd': 'How rough a circuit\u2019s asphalt is, as road engineers measure it (ISO 8608: the height spectrum at 0.1 cycles per metre, in millionths of m\u00b3). 5.7 is smooth, about a third of an ordinary good road (16). It sets the fine bumps at wavelengths from 16 m down to 1 m, the long ones taller as on a real road. Higher makes the car busier over bumps and costs grip through load changes.',
    'g:ROAD.gdStreet': 'The same roughness for street circuits (17: public roads, patched and cambered, as rough as a good ordinary road).',
    'g:ROAD.patch': 'How long the tyre\u2019s footprint on the road is. A tyre cannot feel bumps much shorter than its footprint: it averages over them, so longer smooths the shortest bumps out of the ride.',
    'g:ROAD_ENV': 'How much rolling it takes the tyre to wrap around a sudden step, a kerb\u2019s edge or a ridge: the road the tyre feels follows the true one over this distance. The same at any speed, as a tyre is. Shorter makes kerb strikes sharper, especially at high speed.',
    's:rh0F': 'Front ride height with the car at rest. The floor\u2019s downforce depends on ride height; lower front shifts aero balance forward.',
    's:rh0R': 'Rear ride height at rest. More rake (rear higher than front) moves balance forward and changes how the floor works.',
    's:aeroHF': 'The front ride height the downforce map is measured at (the car\u2019s ClA and aero balance are their values here, with the rear at its own reference). Running lower at the front than this gains downforce; higher loses it.',
    's:aeroHR': 'The rear ride height the downforce map is measured at. 70 mm with the front at 30 is 40 mm of rake, the car\u2019s static rake.',
    's:aeroSF': 'How much total downforce each millimetre lower at the front gains, as a percentage of the total (0.55 from a published 2026 ground-effect map). All of it lands on the front axle, so it also moves the balance forward. Higher makes the car more nervous over bumps and under braking as the nose dips.',
    's:aeroSR': 'How much total downforce each millimetre lower at the rear gains (percent of the total). A ground-effect car\u2019s rear is much less sensitive than its front: about a quarter.',
    's:aeroPkF': 'The front height where the floor makes its most downforce. Below it the gap is too small for the air and the downforce falls away again, smoothly, at the rate it rose: running the nose on the ground costs grip.',
    's:aeroPkR': 'The rear height where the floor makes its most downforce. Below it the diffuser chokes and the rear loses load (a squatting car on a long straight).',
    's:aeroBF': 'How far the aero balance moves forward for each millimetre the front comes down (points of front share). Under braking the nose dives and the car gains front grip: higher makes it more pointy on the way into corners. 0.12 is the old model\u2019s rake figure; a published 2026 map gives about 0.29.',
    's:aeroBR': 'How far the aero balance moves forward for each millimetre the rear goes up (more rake). Under power the rear squats and the balance goes back: higher makes the car steadier on exits and lazier on entry. 0.12 is the old model\u2019s rake figure; a published 2026 map gives about 0.20.',
    's:aeroBMax': 'The most the ride heights can move the aero balance either way, approached smoothly. Keeps extreme pitch (a big kerb strike) from swinging the balance to nonsense.',
    's:aeroLagF': 'How long the air at the front takes to answer a change of front ride height (a first-order lag). Longer smooths bumps and kerbs out of the downforce; shorter makes the car react to every ripple.',
    's:aeroLagR': 'The same lag for the rear and the diffuser. The rear answers a little quicker than the front.',
    's:aeroCdK': 'How much of the floor\u2019s change in downforce shows up as drag, as a share: at 0.25 a floor 10 per cent stronger adds 2.5 per cent drag. Lower ride heights then cost a little top speed.',
    's:lowDown': 'Extra downforce in slow corners only, an aid with no physical cause. 0 is the pure model.',
    'g:MIG_V0': 'Below this speed the slow-corner aero balance shift is fully on.',
    'g:MIG_V1': 'Above this speed the slow-corner aero balance shift is gone, so fast corners use the high-speed balance.',
    's:iceShare': 'Share of the total power from the combustion engine; the rest is the MGU-K (the 2026 cars are about 53 / 47). The combustion part is always there, the electric part depends on the battery.',
    's:rpmPeak': 'The engine speed of peak power (the earlier model only; the overhauled model uses the power curve below).',
    's:rpmLimit': 'The rev limiter. Holding a gear past it cuts power; changing up later needs this higher.',
    's:rpmShift': 'Where the automatic gearbox changes up. Change at or just past peak power for the fastest acceleration.',
    's:rpmIdle': 'The lowest engine speed: idle, and what the clutch holds at a launch.',
    's:rev': 'Overall reverse gear ratio (engine turns per wheel turn).',
    'g:SHIFT_T': 'Time for a gear change, during which no drive reaches the wheels. Real seamless F1 boxes take a few hundredths of a second.',
    'g:E2.deployFull': 'Pedal position at which the MGU-K deploys its full power. Deployment rises with the pedal from the start point to here, so lower gives the full electric push earlier in the pedal travel.',
    'g:E2.topV': 'Speed toward which electric deployment tapers to nothing at the end of a straight (the 2026 rules ramp the MGU-K down at high speed). Higher keeps the electric push to a higher top speed and drains more charge.',
    'g:E2.topW': 'Width of that taper: deployment starts fading this many km/h below the speed above. Wider fades it more gently.',
    'g:E2.otTopV': 'With Overtake mode on: speed toward which deployment tapers (Overtake keeps full power later than normal).',
    'g:E2.otTopW': 'With Overtake mode on: width of that taper.',
    'g:E2.otFloor': 'With Overtake mode on, the charge the battery may be drained down to before deployment stops.',
    'g:E2.otBand': 'With Overtake mode on, the charge range above that floor over which deployment fades in.',
    'g:E2.sclipP': 'Super-clipping: with the battery below the energy mode’s clip level, the MGU-K harvests this much at full throttle at speed, costing top speed to recover charge.',
    'g:E2.sclipV': 'Super-clipping happens only above this speed.',
    'g:E2.eclipP': 'End-of-straight clipping: near top speed, where deployment has tapered away anyway, the MGU-K harvests up to this much with the pedal still flat.',
    'g:E2.eclipRamp': 'End-of-straight clipping reaches its full harvest this many km/h past the energy mode’s clip speed.',
    'g:E2.eclipThr': 'End-of-straight clipping only with the pedal pressed past this.',
    'g:E2.eclipSoc': 'End-of-straight clipping only with the battery under this charge.',
    'g:E2.partThr': 'Part-throttle charging: below this pedal position (and with the battery under the mode’s part level), the engine runs harder than the pedal asks and the MGU-K stores the difference. The wheels still get exactly what the pedal asks.',
    'g:E2.partV': 'Part-throttle charging only above this speed.',
    'g:E2.liftV': 'Lift-off harvesting starts at this speed and reaches its full strength at twice this speed.',
    'g:E2.liftSide': 'Lift-off harvesting is eased off as the rear tyres use their grip sideways, so the regen drag does not spin the car mid-corner. Smaller keeps full harvest closer to the rears’ limit.',
    'g:E2.regenT': 'The most braking torque the MGU-K may put on the rear axle while harvesting. Limits charging at low speed and in low gears.',
    'g:E2.ebT': 'Engine braking off the throttle, as torque at the rear axle. More slows the car on a lift and loads the rears on entry.',
    'g:E2.drive': 'Share of engine and MGU-K power that reaches the rear axle through the gearbox and differential (the rest is friction loss).',
    's:battery': 'The battery energy the car can use between empty and full (MJ). A bigger store lets you deploy for longer before clipping.',
    's:kMax': 'The MGU-K\u2019s power both deploying and harvesting (kW; 350 in 2026). Higher gives more electric shove and faster recharging under braking.',
    'g:SOC0': 'The battery\u2019s charge when a car is made at the start of a session. Takes effect for the next race or restart.',
    'g:HARVEST_LAP': 'The most energy a car may recover in a lap, for circuits without their own limit (the FIA sets it per circuit, 5 to 9 MJ).',
    'g:HARVEST_OT': 'Extra energy that may be recovered on a lap where Overtake mode was used.',
    'g:DEPLOY_MIN': 'Pedal position where electric deployment starts. Below it only the combustion engine drives.',
    'g:ETA': 'How much of the harvested energy reaches the battery (machine and inverter losses).',
    'g:LIFT_GRIP': 'The most braking the regeneration may put on the rear axle when you lift, as a share of the rear tyres\u2019 grip. Higher recharges faster on a lift but can unsettle the rear.',
    's:brakeMig': 'Earlier model: how far the bias moves forward as speed falls (per cent). The overhauled model uses the pedal migration above instead.',
    'g:BRAKE_TO_TYRE': 'How much brake disc heat soaks into the tyre. Higher heats the tyres more in heavy braking zones.',
    's:lowAbs': 'With ABS on: how much braking slip the front tyres give up in slow corners so they keep steering. Higher steers better while braking, but stops slower.',
    's:diffK': 'How strongly the differential resists a speed difference between the rear wheels once it is locking. Higher makes the lock act sooner and harder.',
    's:kHF': 'Front heave spring (kN/m): resists both front wheels rising together (downforce squat) without stiffening roll. Holds the platform for the floor at speed.',
    's:kHR': 'Rear heave spring (kN/m): holds the rear ride height under downforce without touching roll stiffness.',
    's:cF': 'Front damper rate (N s/m). Stiffer controls bounce and pitch quicker but skips over kerbs and bumps; softer keeps the tyre on the road.',
    's:cR': 'Rear damper rate. Stiffer gives a crisper rear in transitions; softer gives traction over bumps.',
    's:rcF': 'Front roll centre height, from the wishbone geometry (the reference car\u2019s points give 49 mm). Higher sends more cornering load transfer through the suspension links (instantly, without roll) and less through the springs and bars, so the front takes its load sooner on turn-in and the body rolls less.',
    's:rcR': 'Rear roll centre height, from the wishbone geometry (the reference car\u2019s points give 116 mm). Same effect at the rear: higher loads the rear through its links at once, shifting the load transfer rearward (looser) and the timing earlier.',
    's:antiDive': 'How much of the braking load transfer the front suspension links carry straight to the front tyres, so the nose dives less (22 per cent, a 2026 car\u2019s figure). More keeps the floor higher and steadier under braking (the downforce holds) and loads the fronts a touch sooner; too much makes the brake pedal feel wooden and hides the car\u2019s pitch from the driver.',
    'g:BODY_TILT': 'The most the body may roll or pitch before it is held, a safety limit for crashes and big kerbs.',
    'g:BUMP': 'How far past its static height a corner travels before the bump stop. Smaller bottoms out sooner on kerbs and under downforce.',
    'g:CASTER': 'Caster angle of the front kingpin axis. Steering with caster leans the outside wheel\u2019s top into the turn (useful negative camber) and adds self-centring.',
    'g:KPI': 'Kingpin inclination. Steering with it leans both front wheels\u2019 tops outward and lifts the car, which matters at large steering angles.',
    'g:TRAIL': 'Mechanical trail of the front axis. Steering jacks the inside front down and the outside up through it, moving load diagonally (inside front, outside rear), which helps slow corners.',
    'g:ACKER': 'Ackermann: how much more the inside front wheel turns than the outside one, as a share of true Ackermann. F1 runs slightly negative (anti), so the loaded outside tyre takes more slip.',
    's:lowV0': 'Below this speed the slow-corner aids (ABS steering, steering speed) are fully on.',
    's:lowV1': 'Above this speed the slow-corner aids are gone.',
    's:turnV1': 'The extra slow-corner front bite fades out by this speed.',
    's:lowTurnThr': 'How much of the extra slow-corner front bite the throttle takes away (applying power in a slow corner gives it back to the rear).',
    's:lowGrip': 'Extra grip on every wheel in slow corners, an aid with no physical cause. 0 is the pure model.',
    's:kappaPk': 'Slip ratio of peak braking and traction force (how much faster or slower than the road the tyre turns). Higher needs more slip for the peak, so locks and wheelspin come later but softer.',
    's:pkQA': 'How much the peak slip angle grows with load. Higher means the loaded outside tyre wants more steering and a light inside tyre lets go sooner.',
    'g:PK_QK': 'How much the peak slip ratio grows with load (braking and traction).',
    'g:PK_FZ': 'The tyre load at which the peak slips are what their own sliders say; above it they grow, below they shrink.',
    's:relaxF': 'Distance the front tyre rolls before its cornering force catches up with a new slip angle. Longer feels lazier on turn-in and in quick changes; shorter is crisper.',
    's:relaxR': 'Relaxation length of the rear tyre. Longer delays the rear\u2019s response, which can feel like a slow-building slide.',
    'g:MF2.C': 'Shape of the tyre\u2019s force curve past its peak (Pacejka C). Lower keeps more force when sliding, so slides are gentler; higher makes the tyre drop off sharply once it goes past the limit.',
    'g:MF2.E': 'Curvature of the tyre force curve near its peak (Pacejka E). Lower gives a rounder, more progressive knee; higher gives a sharper peak.',
    's:camThrF': 'Sideways force from the front tyres\u2019 camber (the lean of the wheel), per radian, as a share of the load. More helps the car turn as negative camber pushes it inward.',
    's:camThrR': 'Camber thrust of the rear tyres.',
    's:pColdF': 'Front cold tyre pressure (psi). Pressures rise as the tyres heat; grip is best near the optimum hot pressure.',
    's:pColdR': 'Rear cold tyre pressure (psi).',
    's:pOptF': 'The hot front pressure that gives the most grip. Running above it gives a smaller contact patch, below it a squirmy tyre.',
    's:pOptR': 'The hot rear pressure that gives the most grip.',
    's:camberF': 'Front static camber (degrees; negative = wheel tops lean in). More negative gives grip in corners and heats the inside of the tread, at the cost of braking grip.',
    's:camberR': 'Rear static camber. More negative gives cornering grip; less gives traction and braking.',
    's:camberGain': 'How much the camber changes as the body rolls. Higher keeps the outside tyre more upright in corners.',
    's:toeF': 'Front static toe (degrees, positive = toe-out). Toe-out sharpens turn-in; it also scrubs and heats the tyres.',
    's:toeR': 'Rear static toe (positive = toe-in). Toe-in stabilises the rear; it costs a little speed and heats the tyres.',
    's:toeGain': 'How much toe affects tyre wear and heat.',
    'g:CAM_OPT_F': 'Earlier model: the front camber that gives the most grip.',
    'g:CAM_OPT_R': 'Earlier model: the rear camber that gives the most grip.',
    'g:TBULK': 'How much the grip follows the tyre\u2019s core temperature rather than its surface. Higher makes grip steadier; lower makes it swing with every slide and straight.',
    'g:TW2_COLD.L': 'How much grip a tyre loses when far below its temperature window. Higher makes cold tyres (out-laps, safety car) much slipperier.',
    'g:TW2_COLD.s2': 'How wide the cold side of the temperature window is. Higher is flatter: a few degrees cold barely matters.',
    'g:TW2_HOT.L': 'How much grip a tyre loses when far above its window (overheating).',
    'g:TW2_HOT.s2': 'How wide the hot side of the window is. Higher is more forgiving of overheating.',
    'g:TW_COLD.L': 'Earlier model: grip lost far under the window.',
    'g:TW_COLD.s2': 'Earlier model: cold side width.',
    'g:TW_HOT.L': 'Earlier model: grip lost far over the window.',
    'g:TW_HOT.s2': 'Earlier model: hot side width.',
    's:heatSlipR': 'Heat the rear tyres take from sliding, as a multiple of the fronts\u2019.',
    's:heatFlexR': 'Heat the rear tyres take from flexing under load, as a multiple of the fronts\u2019.',
    'g:REAR_AERO': 'How much less the rear tyres heat from load that comes from downforce (they are built for it), as a share.',
    's:wearF': 'Front tyre wear rate multiplier.',
    's:wearR': 'Rear tyre wear rate multiplier.',
    'g:TREAD_CAM': 'How much camber moves heat and wear across the tread (inside, middle, outside).',
    'g:TREAD_FY': 'How much cornering force moves heat and wear toward the tread\u2019s outer edge.',
    'g:TREAD_SPREAD': 'How much heat spreads between the tread zones.',
    'g:GRAIN_LOSS': 'Grip lost by a fully grained tyre. Graining comes from sliding on a cold tyre and clears in a couple of laps once warm.',
    'g:GRAIN_COLD': 'How far under its window the tyre must be for sliding to grain it.',
    'g:BLISTER_LOSS': 'Grip lost by a fully blistered tyre. Blisters come from overheating the core and do not clear.',
    'g:BLISTER_HOT': 'How far over its window the core must be to start blistering.',
    's:mu': 'Earlier tyre model: base grip. The steering assist also uses it in both models to estimate how much the car can turn.',
    's:muLoadK': 'Earlier model: load sensitivity (grip lost per extra load).',
    's:Fz0': 'Earlier model: the load the load sensitivity is measured from.',
    's:muX': 'Earlier model: braking and traction grip relative to cornering grip.',
    's:muRear': 'Earlier model: rear grip relative to the front. Also used for the lift-off regen cap.',
    's:alphaPk': 'Earlier model: peak slip angle. Both models\u2019 steering assist use it as a fallback estimate.',
    's:relax': 'Earlier model: relaxation length.',
    'g:CAMBER_THRUST': 'Earlier model: camber thrust.',
    'g:MF_X.C': 'Earlier model: force curve shape C for braking and traction.',
    'g:MF_X.E': 'Earlier model: force curve curvature E for braking and traction.',
    'g:MF_Y.C': 'Earlier model: force curve shape C for cornering.',
    'g:MF_Y.E': 'Earlier model: force curve curvature E for cornering.',
    'g:STUB_DROP': 'With full damage, how far a corner whose wheel came off drops before the upright and floor hit the road.',
    'g:STUB_K': 'Stiffness of that upright-on-road contact.',
    'g:STUB_C': 'Damping of that contact.',
    'g:STUB_MU': 'Friction of the upright and floor scraping the road (carbon and titanium on asphalt).',
    'g:FLAT_KT': 'Stiffness of a punctured tyre\u2019s carcass. Lower sits the corner further down.',
    'g:FLAT_ROLL': 'Rolling resistance of a flat tyre, as a share of its load.',
    's:mHubF': 'Unsprung mass at each front corner (kg): the wheel, tyre, upright, brake and the outer part of the links, everything that moves up and down with the wheel rather than with the body. A heavier hub follows bumps and kerbs less well, so the tyre\u2019s load swings more and the wheel hops off sharp kerbs sooner. The reference 2026 car has 34.7 kg.',
    's:mHubR': 'Unsprung mass at each rear corner (kg). The rears are heavier than the fronts (bigger wheel and tyre, driveshaft end): 40.7 kg on the reference car. More mass means more load variation over bumps and less traction on a rough exit.',
    's:kTF': 'How stiff the front tyre is as a vertical spring (kN/m), at the reference pressure below. An F1 tyre is about as soft as the suspension, so it takes a good part of the squat under downforce (lowering the floor) and soaks up the sharpest bumps. Stiffer tyres hold the ride height better but pass more of the road into the car.',
    's:kTR': 'The rear tyre\u2019s vertical stiffness (kN/m) at its reference pressure. The rear tyre is bigger and a little stiffer than the front.',
    's:pTF': 'The pressure (psi) at which the front tyre has the vertical rate set above. Above it the tyre is stiffer, below it softer, by the gain per psi.',
    's:pTR': 'The pressure (psi) at which the rear tyre has its set vertical rate.',
    's:kTPF': 'How much stiffer the front tyre gets per psi of pressure (kN/m per psi). As the tyres heat up their pressure rises, so a hot car sits about a millimetre higher and rides a little firmer than a cold one.',
    's:kTPR': 'How much stiffer the rear tyre gets per psi of pressure.',
    's:cTF': 'The front tyre\u2019s own vertical damping (N s/m). Rubber absorbs a little energy as it squashes; this is small next to the dampers but calms the wheel\u2019s own bounce (wheel hop) over kerbs.',
    's:cTR': 'The rear tyre\u2019s own vertical damping (N s/m).',
    's:brGapF': 'How far a front wheel moves up from where it sits at rest before its bump rubber touches (24 mm: the reference car\u2019s packer range less its static compression). Corners only: the loaded outside wheel in a fast corner, or a wheel on a kerb, meets it. Smaller stiffens the front sooner in fast corners (more understeer there) and rides kerbs harder.',
    's:brGapR': 'The same for a rear wheel (28 mm). Smaller stiffens the outside rear in fast corners, moving load transfer rearward (looser) and rides kerbs harder.',
    's:brKF': 'Stiffness of a front bump rubber once it is pressed, at the wheel (the reference car\u2019s 86.8 kN/m). It comes in softly and rises with travel (see the two rows below).',
    's:brKR': 'Stiffness of a rear bump rubber once pressed, at the wheel (75.4 kN/m from the reference car).',
    's:pkGapF': 'How far the front axle can come down together (both wheels) before the heave packers touch: the platform. Teams set it so the car lands on it at speed, holding the floor just off the road. At 8 mm the floor stays about 12 mm up at 300 km/h. Larger lets the floor run lower at speed (more downforce, until the plank hits); smaller holds the car higher. It does not act in roll.',
    's:pkGapR': 'The rear axle\u2019s heave packer gap (14 mm). Smaller holds the rear up at speed: more rake, balance forward.',
    's:pkKF': 'Stiffness of the front heave packers, each wheel\u2019s share (the reference car\u2019s 177 kN/m heave stop, halved). It rises with travel, so a big compression meets a much firmer stop.',
    's:pkKR': 'Stiffness of the rear heave packers, each wheel\u2019s share (154 kN/m halved).',
    's:rubSoft': 'Over the first part of their travel the rubbers and packers build up from nothing: the force is k x\u00b2 / (x + this), so touching one is a gentle firming, not a knock. Smaller makes the touch more abrupt.',
    's:rubProg': 'Rubbers and packers get stiffer the more they are squashed: the rate doubles every this many millimetres. Smaller makes them stop the car harder at big compressions (a big dip or a hard landing).',
    's:dRebF': 'Front damper rebound (extending) rate over bump (compressing) rate; the mean of the two stays the low-speed damping above. The reference car\u2019s 1.31: firmer rebound keeps the wheel from springing back off the road and slows the nose rising off the brakes.',
    's:dRebR': 'Rear damper rebound over bump (1.36 from the reference car). Firmer rebound holds the rear down as it unloads on corner entry.',
    's:dHiF': 'Front damping rate past the knee speed, as a share of the slow rate (0.57 from the reference car). Fast wheel movements, kerbs and sharp bumps, meet this softer rate, so they go through to the body less; the slow body movements keep the firm rate. Lower rides kerbs better; 1 makes the damper single-stage.',
    's:dHiR': 'The rear damper\u2019s high-speed share (0.53 from the reference car). Lower helps the rear ride kerbs and bumps on exits.',
    's:dKnee': 'The wheel speed (mm/s) where the dampers change from their slow, firm rate to the fast, softer one: 50 mm/s on the reference car. Body roll and pitch move slower than this, wheel strikes faster.',
    'g:RHO': 'Air density. Downforce and drag scale with it: lower (hot day, altitude, Mexico) gives less of both.',
    'g:GRAV': 'Gravity. Changes the weight of the car and so its mechanical grip.',
  };
  function physTip(k) {
    if (PHYS_TIPS[k]) return PHYS_TIPS[k];
    let m;
    if ((m = /^s:gears:(\d+)$/.exec(k))) return 'Overall ratio of gear ' + (+m[1] + 1) + ' (engine turns per wheel turn, final drive included). Higher is shorter: more acceleration and less speed in that gear; the gaps between gears decide where each change lands on the power curve.';
    if ((m = /^s:pwr:(\d+)$/.exec(k))) return 'A point on the engine\u2019s power curve: the share of peak combustion power at this rpm. Torque is power divided by rpm, so raising points at low rpm gives more low-down torque for slow-corner exits; raising high-rpm points gives more top end. Points in between are blended.';
    if ((m = /^s:mu(Y|X)(F|R):(\d)$/.exec(k))) {
      const what = (m[2] === 'F' ? 'front' : 'rear') + ' tyres\u2019 ' + (m[1] === 'Y' ? 'cornering' : 'braking and traction') + ' grip';
      return ['The ' + what + ' at no load (the curve\u2019s constant). Raises or lowers that grip at every load.', 'How the ' + what + ' changes per kN of load (negative: the load sensitivity that makes weight transfer cost grip). Closer to 0 keeps more grip on heavily loaded tyres in fast corners.', 'How the ' + what + ' bends with the square of the load: shapes the curve at high loads (downforce corners).'][+m[3]];
    }
    if ((m = /^g:ERS\.(\d)\.(\w+)$/.exec(k))) return ({
      floor: 'In this energy mode: the battery charge at which deployment has stopped completely.',
      band: 'In this energy mode: the charge range above the floor over which deployment fades in, so the battery is never emptied abruptly.',
      deploy: 'In this energy mode: the most of the MGU-K\u2019s power that may be deployed.',
      clip: 'In this energy mode: below this charge the car super-clips at speed (harvests at full throttle at the end of a straight).',
      part: 'In this energy mode: below this charge, part throttle (under 90 per cent) recharges instead of deploying, the engine running harder than the pedal asks.',
      lift: 'In this energy mode: how hard the MGU-K harvests when you lift off.',
      top: 'In this energy mode: the speed from which the car clips at the end of a straight (0: never).' })[m[2]] || '';
    if ((m = /^g:CMP\.(\w)\.(\w+)$/.exec(k))) return ({
      mu: 'This compound\u2019s grip, as a multiplier. Softer compounds grip more and wear faster.',
      wear: 'This compound\u2019s wear rate, as a multiplier.',
      topt: 'The centre of this compound\u2019s temperature window (\u00b0C): the core temperature of best grip. A circuit can shift it a step.',
      warm: 'How quickly this compound comes up to temperature.',
      wl: 'Grip this compound loses as the track gets wet, in proportion to the water. Slicks lose a lot; rain tyres little.',
      wq: 'Extra grip lost with the square of the water (aquaplaning in standing water).' })[m[2]] || '';
    if ((m = /^g:SURF\.(\d)\.(\w+)$/.exec(k))) return ({
      mu: 'Grip of this surface, as a multiplier of the tyre\u2019s grip.',
      roll: 'Rolling resistance on this surface, as a share of the wheel\u2019s load: how hard the surface drags the car back.',
      dig: 'Ploughing: how hard this surface pushes back on a wheel sliding sideways, as a share of the load. Pulls a sliding car straight rather than letting it spin.' })[m[2]] || '';
    if ((m = /^g:BRAKE2_E\.(\d)$/.exec(k))) return 'Carbon brake bite at this disc temperature, as a share of full. Cold carbon brakes bite less; overheated ones fade. Points in between are blended.';
    if ((m = /^g:BRAKE_E\.(\d)$/.exec(k))) return 'Earlier model: brake bite at this disc temperature.';
    return '';
  }
  for (const d of SC_SCHEMA) if (d.phys) d.tip = physTip(d.key);
  if (F1.Car && F1.Car.TUNE) for (const t of F1.Car.TUNE) SC_SCHEMA.push({ group: t.group, key: t.id, label: t.label, type: 'f', min: t.min, max: t.max, step: t.step, def: t.def, phys: true, tip: physTip(t.key) });
  // The track's own saturation: a fixed factor per circuit (set from measured frames, nothing is measured
  // while driving), on the whole picture and on the grass, times the boost a low sun brings. The strengths
  // say how much of that applies (0: every circuit as 1). Read each frame by js/render3d.js satOf, grassSatOf.
  {
    const G1 = 'Track saturation (picture)', G2 = 'Track saturation (grass)', row = (group, key, label, def, max) => SC_SCHEMA.push({ group, key, label, type: 'f', min: 0, max: max || 2, step: 0.01, def });
    const PIC = { hakone: 0.67, sierra: 0.77, montaurele: 0.65, varenna: 0.85 }, GR = { hakone: 0.85, varenna: 0.85, sierra: 0.9 }, defs = (F1.Tracks && F1.Tracks.DEFS) || [];
    row(G1, 'satAll', 'Every track (x)', 1.6);
    row(G1, 'satAuto', 'Per-track strength (0 off)', 1);
    row(G1, 'satTod', 'Low sun boost (0 off)', 1, 5);
    for (const d of defs) row(G1, 'satP_' + d.id, d.name, PIC[d.id] || 1);
    row(G1, 'satP_city', 'Generated city circuits', 0.9);
    row(G1, 'satP_gen', 'Other generated circuits', 1);
    row(G2, 'satGAll', 'Every track (x)', 1); // (0.85: a sunlit lawn's lime read as a video game)
    row(G2, 'satGAuto', 'Per-track strength (0 off)', 1);
    for (const d of defs) row(G2, 'satG_' + d.id, d.name, GR[d.id] || 1);
    row(G2, 'satG_gen', 'Generated circuits', 1);
  }
  // The car bodies' shading (js/r3-car.js bodyTune): for all cars, then each team's own on top
  // (multipliers multiply, the + values add). Everything but the tyres, rims and brake discs.
  // (the defaults for all cars: the sun's highlight and the sky's reflection a little under full,
  // the gloss read as a showroom's rather than a race car's in the open)
  const BODY = [
    ['spec', 'Sun highlight (specular, x)', 0, 2, 2], ['env', 'Sky reflection (x)', 0, 2, 0.85],
    ['cc', 'Clear coat amount (x)', 0, 2, 1], ['ccr', 'Clear coat roughness (+)', -0.2, 0.6, 0],
    ['rough', 'Roughness (+)', -0.4, 0.6, -0.4], ['metal', 'Metalness (+)', -0.5, 1, -0.5],
    ['bright', 'Colour brightness (x)', 0.3, 2, 1], ['sat', 'Colour saturation (x)', 0, 2, 1],
    ['sun', 'Sunlit light (x)', 0, 2, 1], ['shade', 'Shade light (x)', 0, 3, 1],
  ];
  const TEAMS = ((F1.Data && F1.Data.TEAMS) || []).filter(t => t.car);
  {
    const rows = [];
    for (const [p, label, min, max, def] of BODY) rows.push({ group: 'Car body: all cars', key: 'bd__' + p, label, type: 'f', min, max, step: 0.005, def, bd: '', p });
    for (const t of TEAMS) for (const [p, label, min, max] of BODY) {
      const add = /^(ccr|rough|metal)$/.test(p);
      rows.push({ group: 'Car body: ' + t.name + ' (' + t.car + ')', key: 'bd_' + t.id + '_' + p, label, type: 'f', min, max, step: 0.005, def: add ? 0 : 1, bd: t.id, p });
    }
    SC_SCHEMA.unshift(...rows);
  }
  function applyBody() {
    const R = F1.R3Car; if (!R || !R.bodyTune) return;
    const by = new Map();
    for (const d of SC_SCHEMA) if (d.bd != null) { if (!by.has(d.bd)) by.set(d.bd, {}); by.get(d.bd)[d.p] = SC.values[d.key]; }
    R.bodyTune(null, by.get('') || {});
    for (const t of TEAMS) if (by.has(t.id)) R.bodyTune(t, by.get(t.id));
  }
  function applyPhys() {
    if (!F1.Car || !F1.Car.applyTuneAll) return;
    const vals = {}, defs = {};
    for (const d of SC_SCHEMA) if (d.phys) { vals[d.key] = SC.values[d.key]; defs[d.key] = d.def; }
    const scope = (typeof ui !== 'undefined' && ui.physScope) || 'player';
    const race = G.__game && G.__game.Game && G.__game.Game.race;
    F1.Car.applyTuneAll(race, vals, defs, scope);
    const lk = F1.SimWorker && F1.SimWorker.Link && F1.SimWorker.Link.last;
    if (lk && !lk.dead && lk.w) { try { lk.w.postMessage({ k: 'physTune', vals, defs, scope }); } catch (e) {} }
  }
  const SC = { SCHEMA: SC_SCHEMA, DEFAULTS: Object.fromEntries(SC_SCHEMA.map(d => [d.key, d.def])), values: Object.fromEntries(SC_SCHEMA.map(d => [d.key, d.def])),
    set(o) { const U = F1.R3S && F1.R3S.U; for (const d of SC_SCHEMA) { if (!o || o[d.key] == null) continue; this.values[d.key] = d.type === 'c' ? String(o[d.key]) : +o[d.key];
        const uu = U && d.u && U[d.u]; if (!uu) continue;
        if (d.type === 'c') uu.value.set(this.values[d.key]); else if (d.c != null) uu.value.setComponent(d.c, this.values[d.key]); else uu.value = this.values[d.key]; }
      const P = F1.R3Post; if (P && P.Q) for (const d of SC_SCHEMA) if (d.q) P.Q[d.q] = this.values[d.key];
      if (P) { P.setCarShade(this.values.carShadeAmt, this.values.carShadeFloor); if (P.setBlackLift) P.setBlackLift(this.values.blackLift); if (P.setContrast) P.setContrast(this.values.contrast, this.values.pivot); if (P.setLumSat) P.setLumSat(this.values.lsDark, this.values.lsKnee, this.values.lsHigh, this.values.lsHiStart); if (P.Q) P.Q.aoK = this.values.ssao; }
      applyBody();
      if (o && SC_SCHEMA.some(d => d.phys && o[d.key] != null)) applyPhys();
      if (o && SC_SCHEMA.some(d => d.sun && o[d.key] != null) && F1.R3 && F1.R3.refreshSun) F1.R3.refreshSun(); } };
  const baseOf = () => JSON.stringify([T().DEFAULTS, Object.fromEntries(Object.entries(SC.DEFAULTS).filter(([k]) => !/^(tun(Car|Wheel)|sat|gDead|gDSize|bd_|sun|glare|phys|px_|cam)/.test(k)))]);
  const store = () => { try { localStorage.setItem(KEY, JSON.stringify({ base: baseOf(), values: T().values, scene: SC.values })); } catch (e) {} };
  // the values kept from last time, unless the defaults have changed since
  function restore() {
    if (!T()) return;
    try {
      const o = JSON.parse(localStorage.getItem(KEY) || 'null');
      if (o && o.base === baseOf() && o.values) {
        // (a tunnel value still at an earlier default was never touched: it takes the new default)
        const OLD = { tunCarDay: 0.53 }, sc = Object.assign({}, o.scene);
        for (const k in OLD) if (sc[k] === OLD[k]) delete sc[k];
        T().set(o.values); SC.set(sc);
      }
    } catch (e) {}
  }

  // ---- the panel ----
  // Tabs by subject; on Cars a chip per team (and one for all cars) picks whose body values show.
  // A search box finds a value in any tab. The header drags the panel; the minus folds it to its
  // title. Where it stands, its tab and its team stay in this browser.
  const UIKEY = 'slip_tyretune_ui';
  const ui = (() => { try { return Object.assign({ tab: 'cars', scope: '', physScope: 'player', x: null, y: null, min: false }, JSON.parse(localStorage.getItem(UIKEY) || '{}')); } catch (e) { return { tab: 'cars', scope: '', physScope: 'player', x: null, y: null, min: false }; } })();
  const uiStore = () => { try { localStorage.setItem(UIKEY, JSON.stringify(ui)); } catch (e) {} };
  const TABS = [['cars', 'Cars'], ['physics', 'Physics'], ['tyres', 'Tyres'], ['sun', 'Sun'], ['night', 'Night'], ['light', 'Light'], ['road', 'Road'], ['picture', 'Picture'], ['grass', 'Grass'], ['tracks', 'Tracks']];
  const tabOf = (A, d) => (A !== SC ? 'tyres' : d.phys ? 'physics' : d.bd != null || /^Tunnel/.test(d.group) ? 'cars' : /^Sun/.test(d.group) ? 'sun' : /^Night/.test(d.group) ? 'night' : /^Road/.test(d.group) ? 'road' : /^Grass/.test(d.group) ? 'grass'
    : /^Track sat/.test(d.group) ? 'tracks' : /^(Picture|Lum-sat)/.test(d.group) ? 'picture' : 'light');

  const CSS = `
  #tytune { --bg: rgba(13,15,19,0.96); --bg2: #161a21; --line: #262c35; --tx: #e6e8eb; --mut: #8a939e; --acc: #3d8bff; --chg: #f0b429;
    position: fixed; top: 10px; right: 10px; width: 472px; max-height: calc(100vh - 20px); display: flex; flex-direction: column; z-index: 99999;
    background: var(--bg); color: var(--tx); font: 12px/1.35 system-ui, "Segoe UI", sans-serif; border: 1px solid var(--line);
    border-radius: 10px; box-shadow: 0 10px 34px rgba(0,0,0,0.55); overflow: hidden; }
  #tytune * { box-sizing: border-box; }
  #tytune .tt-head { background: var(--bg2); border-bottom: 1px solid var(--line); padding: 8px 10px; cursor: move; user-select: none; }
  #tytune .tt-title { display: flex; align-items: center; gap: 8px; }
  #tytune .tt-title b { font-size: 13px; letter-spacing: 0.02em; flex: 1; }
  #tytune .tt-title small { color: var(--mut); }
  #tytune .tt-x { width: 24px; height: 22px; padding: 0; line-height: 1; text-align: center; }
  #tytune .tt-tools { display: flex; gap: 6px; margin-top: 8px; cursor: default; }
  #tytune .tt-tools input { flex: 1; min-width: 0; }
  #tytune .tt-bar { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 6px; cursor: default; }
  #tytune button { background: #232a33; color: var(--tx); border: 1px solid #3a434e; border-radius: 5px; padding: 4px 9px; font: inherit; cursor: pointer; }
  #tytune button:hover { background: #2d3641; }
  #tytune button.tt-main { background: var(--acc); border-color: var(--acc); }
  #tytune button.tt-on { background: #3a434e; border-color: var(--mut); }
  #tytune .tt-msg { color: #7ee787; min-height: 1em; margin-top: 4px; font-size: 11px; }
  #tytune.tt-min .tt-tools, #tytune.tt-min .tt-bar, #tytune.tt-min .tt-msg, #tytune.tt-min .tt-tabs, #tytune.tt-min .tt-body { display: none; }
  #tytune .tt-tabs { display: flex; border-bottom: 1px solid var(--line); background: var(--bg2); }
  #tytune .tt-tab { flex: 1; background: none; border: 0; border-bottom: 2px solid transparent; border-radius: 0; padding: 7px 2px 6px; color: var(--mut); }
  #tytune .tt-tab:hover { background: #1c222a; color: var(--tx); }
  #tytune .tt-tab.tt-act { color: var(--tx); border-bottom-color: var(--acc); }
  #tytune .tt-tab i { font-style: normal; color: var(--chg); font-size: 10px; margin-left: 3px; }
  #tytune .tt-body { overflow: auto; flex: 1; min-height: 0; }
  #tytune .tt-chips { display: flex; flex-wrap: wrap; gap: 5px; padding: 10px 12px 4px; }
  #tytune .tt-chip { display: flex; align-items: center; gap: 5px; padding: 3px 8px 3px 5px; border-radius: 12px; font-size: 11px; }
  #tytune .tt-chip.tt-act { border-color: var(--acc); background: #1b2b45; }
  #tytune .tt-chip s { width: 11px; height: 11px; border-radius: 50%; border: 1px solid rgba(255,255,255,0.35); display: inline-block; text-decoration: none; }
  #tytune .tt-chip.tt-chg::after { content: ''; width: 5px; height: 5px; border-radius: 50%; background: var(--chg); }
  #tytune .tt-scope { display: flex; gap: 6px; align-items: center; padding: 4px 12px 2px; color: var(--mut); }
  #tytune .tt-scope span { flex: 1; }
  #tytune details { border-bottom: 1px solid #1e232b; }
  #tytune summary { padding: 8px 12px; cursor: pointer; font-weight: 600; color: #c9d1d9; user-select: none; list-style: none; display: flex; gap: 6px; }
  #tytune summary::before { content: '\\25B8'; color: var(--mut); }
  #tytune details[open] > summary::before { content: '\\25BE'; }
  #tytune summary em { color: var(--mut); font-style: normal; font-weight: 400; margin-left: auto; }
  #tytune .tt-rows { padding: 0 12px 8px; }
  #tytune .tt-row { display: grid; grid-template-columns: minmax(0,1fr) 112px 58px 16px; gap: 6px; align-items: center; margin: 3px 0; }
  #tytune .tt-row.tt-c { grid-template-columns: minmax(0,1fr) 40px 118px 16px; }
  #tytune .tt-row label { color: #aeb6bf; line-height: 1.2; overflow-wrap: anywhere; cursor: default; }
  #tytune .tt-row.tt-chg label { color: var(--tx); }
  #tytune .tt-row .tt-rs { visibility: hidden; color: var(--chg); cursor: pointer; text-align: center; font-size: 13px; }
  #tytune .tt-row.tt-chg .tt-rs { visibility: visible; }
  #tytune input[type=range] { -webkit-appearance: none; appearance: none; width: 112px; height: 4px; border-radius: 2px; margin: 0;
    background: linear-gradient(90deg, var(--acc) var(--p, 0%), #333b46 var(--p, 0%)); }
  #tytune .tt-chg input[type=range] { background: linear-gradient(90deg, var(--chg) var(--p, 0%), #333b46 var(--p, 0%)); }
  #tytune input[type=range]::-webkit-slider-thumb { -webkit-appearance: none; width: 12px; height: 12px; border-radius: 50%; background: #e6e8eb; border: 0; cursor: pointer; }
  #tytune input[type=number], #tytune input[type=text], #tytune input[type=search] { width: 100%; background: #0b0d10; color: var(--tx); border: 1px solid #333b45; border-radius: 4px; padding: 3px 5px; font: inherit; }
  #tytune input[type=color] { width: 40px; height: 22px; padding: 0; border: 1px solid #333b45; background: none; }
  #tytune .tt-note { color: var(--mut); padding: 8px 12px 12px; }
  #tytune .tt-none { color: var(--mut); padding: 14px 12px; display: none; }
  #tytune .tt-pv { padding: 8px 12px; border-bottom: 1px solid #1e232b; }
  #tytune .tt-pv .tt-row { grid-template-columns: minmax(0,1fr) 112px 58px 16px; }`;

  function build() {
    const st = document.createElement('style'); st.textContent = CSS; document.head.appendChild(st);
    panel = document.createElement('div'); panel.id = 'tytune';
    // (typing in the panel must not drive the car, nor the wheel turn the camera)
    for (const ev of ['keydown', 'keyup', 'keypress']) panel.addEventListener(ev, e => { if (e.code !== 'F7') e.stopPropagation(); });
    panel.addEventListener('wheel', e => e.stopPropagation(), { passive: true });
    const el = (tag, cls, html) => { const e = document.createElement(tag); if (cls) e.className = cls; if (html != null) e.innerHTML = html; return e; };

    // header: title, search, file buttons
    const head = el('div', 'tt-head');
    head.innerHTML = '<div class="tt-title"><b>Shader tuning</b><small>F7</small><button class="tt-x" title="Fold">&#8722;</button><button class="tt-x" title="Close (F7)">&#215;</button></div>'
      + '<div class="tt-tools"><input type="search" placeholder="Search every value..." spellcheck="false"><button class="tt-frz">Freeze</button></div><div class="tt-bar"></div><div class="tt-msg"></div>';
    const [foldB, closeB] = head.querySelectorAll('.tt-x'), search = head.querySelector('input'), frz = head.querySelector('.tt-frz');
    const bar = head.querySelector('.tt-bar'), msg = head.querySelector('.tt-msg');
    const say = t => { msg.textContent = t; clearTimeout(say.t); say.t = setTimeout(() => { msg.textContent = ''; }, 4000); };
    const btn = (label, fn, cls, title) => { const b = el('button', cls, null); b.textContent = label; if (title) b.title = title; b.onclick = fn; bar.appendChild(b); return b; };
    const file = () => JSON.stringify({ kind: 'slipstream-shader-tuning', version: 2, saved: new Date().toISOString(), values: T().values, scene: SC.values }, null, 2);
    btn('Save file', () => {
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([file()], { type: 'application/json' }));
      a.download = 'tyre-shader.json'; document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 2000);
      say('Saved tyre-shader.json to your downloads.');
    }, 'tt-main');
    const pick = document.createElement('input'); pick.type = 'file'; pick.accept = '.json,application/json'; pick.style.display = 'none';
    pick.onchange = () => {
      const f = pick.files && pick.files[0]; if (!f) return;
      f.text().then(t => { const o = JSON.parse(t); T().set(o.values || o); if (o.scene) SC.set(o.scene); store(); refresh(); say('Loaded ' + f.name + '.'); }).catch(() => say('That file could not be read.'));
      pick.value = '';
    };
    head.appendChild(pick);
    btn('Load file', () => pick.click());
    btn('Copy', () => { navigator.clipboard.writeText(file()).then(() => say('Copied the values.'), () => say('Copy was blocked; use Save file.')); });
    btn('Reset tab', () => { resetWhere(r => r.tab === ui.tab && (ui.tab !== 'cars' || r.d.bd == null || r.d.bd === ui.scope)); say('This tab is back to its defaults' + (ui.tab === 'cars' ? ' (' + scopeName(ui.scope) + ').' : '.')); }, '', 'On Cars: the team shown');
    // (the performance flight recorder, js/perf.js: the last ten minutes of frames, what the game was
    // doing each second, and every spike and its cause, as one file for tools/perflog.py)
    btn('Perf log', () => { if (F1.Perf && F1.Perf.logDownload) F1.Perf.logDownload(say); else say('The recorder is not loaded.'); }, null, 'Save the last ten minutes of performance (frame times, causes of spikes, what the game was doing) as a file');
    btn('Reset all', () => { T().set(T().DEFAULTS); SC.set(SC.DEFAULTS); store(); refresh(); say('Everything is back to the defaults.'); });
    panel.appendChild(head);
    foldB.onclick = () => { ui.min = !ui.min; panel.classList.toggle('tt-min', ui.min); foldB.innerHTML = ui.min ? '&#43;' : '&#8722;'; uiStore(); };
    closeB.onclick = () => toggle();
    frz.onclick = () => { const g = G.__game && G.__game.Game; if (!g) return; g.paused = !g.paused; frz.classList.toggle('tt-on', g.paused); };

    // dragging by the header (not its inputs and buttons)
    head.addEventListener('pointerdown', e => {
      if (e.target.closest('button, input')) return;
      const r = panel.getBoundingClientRect(), ox = e.clientX - r.left, oy = e.clientY - r.top;
      const mv = ev => { ui.x = Math.max(0, Math.min(innerWidth - 60, ev.clientX - ox)); ui.y = Math.max(0, Math.min(innerHeight - 30, ev.clientY - oy)); place(); };
      const up = () => { removeEventListener('pointermove', mv); removeEventListener('pointerup', up); uiStore(); };
      addEventListener('pointermove', mv); addEventListener('pointerup', up); e.preventDefault();
    });
    const place = () => { if (ui.x == null) return; panel.style.left = ui.x + 'px'; panel.style.top = ui.y + 'px'; panel.style.right = 'auto'; };
    place(); if (ui.min) { panel.classList.add('tt-min'); foldB.innerHTML = '&#43;'; }

    // tabs
    const tabs = el('div', 'tt-tabs'), body = el('div', 'tt-body'), tabEl = {}, pane = {};
    for (const [id, name] of TABS) {
      const b = el('button', 'tt-tab', name + '<i></i>'); b.onclick = () => { ui.tab = id; uiStore(); search.value = ''; view(); };
      tabs.appendChild(b); tabEl[id] = b;
      pane[id] = el('div', 'tt-pane'); body.appendChild(pane[id]);
    }
    const none = el('div', 'tt-none', 'Nothing matches.'); body.appendChild(none);
    panel.append(tabs, body);

    // Cars: whose body values show
    const scopeName = s => (s ? (TEAMS.find(t => t.id === s) || {}).name || s : 'All cars');
    const chips = el('div', 'tt-chips'), chipEl = {};
    const chip = (id, name, col) => { const b = el('button', 'tt-chip', (col ? '<s style="background:' + col + '"></s>' : '') + name); b.onclick = () => { ui.scope = id; uiStore(); view(); }; chips.appendChild(b); chipEl[id] = b; };
    chip('', 'All cars', 'linear-gradient(135deg,#c8102e,#ff8000 40%,#0e8f86 70%,#1a2f8f)');
    for (const t of TEAMS) chip(t.id, t.short || t.name, t.base);
    const scopeRow = el('div', 'tt-scope', '<span></span>');
    const camB = el('button', '', null); camB.textContent = 'Camera car'; camB.title = 'Show the team of the car the camera follows';
    camB.onclick = () => {
      const g = G.__game && G.__game.Game, R = g && g.race; if (!R) return say('No race running.');
      const V = F1.Viewer && F1.Viewer.V, id = (V && V.on && V.focusId) || (R.player && R.player.id) || (R.cars[0] && R.cars[0].id);
      const c = R.cars.find(x => x.id === id) || R.cars[0], tm = c && (c.team && c.team.id ? c.team.id : c.team);
      if (TEAMS.some(t => t.id === tm)) { ui.scope = tm; uiStore(); view(); }
    };
    scopeRow.appendChild(camB);
    pane.cars.append(chips, scopeRow);

    // Tyres: the preview (not saved)
    {
      const pv = el('div', 'tt-pv');
      // a slider per preview (wear, graining, blisters), each with "live": the physics' own value
      const pvRow = (label, key) => {
        const row = el('div', 'tt-row', '<label>' + label + '</label><input type="range" min="0" max="1" step="0.01"><label style="display:flex;gap:3px;align-items:center;overflow:visible"><input type="checkbox">live</label><span></span>');
        const [rg, cb] = row.querySelectorAll('input');
        const sync = () => { G[key] = cb.checked ? null : +rg.value; rg.style.setProperty('--p', (+rg.value * 100) + '%'); };
        cb.checked = G[key] == null; rg.value = G[key] != null ? G[key] : 0; sync();
        rg.oninput = () => { cb.checked = false; sync(); }; cb.onchange = sync;
        pv.appendChild(row);
      };
      pvRow('Preview wear (0 new, 1 spent)', '__tyWear');
      pvRow('Preview graining', '__tyGrain');
      pvRow('Preview blisters', '__tyBlister');
      const cr = el('div', 'tt-bar'); cr.style.marginTop = '6px';
      const lab = el('span', null, 'Show compound:'); lab.style.cssText = 'color:#aeb6bf;align-self:center;margin-right:2px'; cr.appendChild(lab);
      for (const [id, name] of [['S', 'Soft'], ['M', 'Medium'], ['H', 'Hard']]) {
        const b = el('button', null, null); b.textContent = name;
        b.onclick = () => { for (const m of (F1.R3 && F1.R3.carModels ? F1.R3.carModels.values() : [])) { const u = m.userData.body && m.userData.body.userData; if (u && u.tyComp) u.tyComp.value.copy(T().compColor(id)); } say(name + ' markings on every car (until a pit stop changes them).'); };
        cr.appendChild(b);
      }
      pv.append(cr); pane.tyres.appendChild(pv);
    }

    let syncNight = () => {};
    // Sun: the hour previewed (not saved): the race's clock pinned there, through G.__tod (js/render3d.js
    // todHour), so the light can be looked at from noon to sunset without waiting for it
    {
      const pv = el('div', 'tt-pv');
      const row = el('div', 'tt-row', '<label>Preview hour</label><input type="range" min="0" max="24" step="0.05"><input type="number" step="0.1"><span></span>');
      const [rg, nb] = row.querySelectorAll('input');
      const off = el('button', null, 'Race clock'); off.title = 'Back to the time of day the race has';
      const put = v => { G.__tod = v; rg.value = v; nb.value = +(+v).toFixed(2); rg.style.setProperty('--p', (v / 24 * 100) + '%'); syncNight(); off.classList.toggle('tt-on', false); };
      rg.oninput = () => put(+rg.value); nb.onchange = () => { if (isFinite(+nb.value) && nb.value !== '') put(Math.max(0, Math.min(24, +nb.value))); };
      off.onclick = () => { G.__tod = null; nb.value = ''; off.classList.add('tt-on'); syncNight(); };
      if (G.__tod != null) put(G.__tod); else { rg.value = 12; rg.style.setProperty('--p', '50%'); off.classList.add('tt-on'); }
      const bar2 = el('div', 'tt-bar'); bar2.style.marginTop = '6px'; bar2.append(off);
      const note2 = el('div', null, 'Pins the time of day to look at the light at any hour (not saved).'); note2.style.cssText = 'color:#8a939e;margin-top:6px';
      pv.append(row, bar2, note2); pane.sun.appendChild(pv);
      // the Night tab's night mode: the same pinned hour, at dusk, in the night or at midnight
      const nv = el('div', 'tt-pv'), nbar = el('div', 'tt-bar');
      const NM = [['Dusk 19:30', 19.5], ['Night 21:00', 21], ['Midnight', 0], ['Before dawn 04:30', 4.5]];
      const nbs = NM.map(([t, h]) => { const b = el('button', null, t); b.onclick = () => put(h); nbar.appendChild(b); return [b, h]; });
      const nOff = el('button', null, 'Race clock'); nOff.title = 'Back to the time of day the race has'; nOff.onclick = () => off.onclick(); nbar.appendChild(nOff);
      const nNote = el('div', null, 'Night mode: pins the race to a night hour to set the values below live (not saved). Only in a race on a circuit with its light probe.'); nNote.style.cssText = 'color:#8a939e;margin-top:6px';
      nv.append(nbar, nNote); pane.night.appendChild(nv);
      syncNight = () => { for (const [b, h] of nbs) b.classList.toggle('tt-on', G.__tod === h); nOff.classList.toggle('tt-on', G.__tod == null); };
      syncNight();
    }
    // Physics tab header: scope toggle (player car vs all cars) and quick handling presets
    {
      const pv = el('div', 'tt-pv'), sbar = el('div', 'tt-bar'), pbar = el('div', 'tt-bar');
      pbar.style.marginTop = '6px';
      const bP = el('button', null, 'Player car only'), bA = el('button', null, 'All cars');
      const syncScope = () => { bP.classList.toggle('tt-on', ui.physScope !== 'all'); bA.classList.toggle('tt-on', ui.physScope === 'all'); };
      bP.onclick = () => { ui.physScope = 'player'; uiStore(); syncScope(); applyPhys(); say('Physics applies to player car'); };
      bA.onclick = () => { ui.physScope = 'all'; uiStore(); syncScope(); applyPhys(); say('Physics applies to all cars'); };
      syncScope();
      sbar.append(bP, bA);
      const PRESETS = [
        ['Balanced', {}],
        ['Original', { physArbF: 107.5, physArbR: 13.5, physAeroBal: 44, physAeroMig: 0, physDiffCoast: 45, physLock: 20, physSteerLow: 1.6, physSteerCap: 0.9 }],
        ['Pointy', { physArbF: 56, physArbR: 64, physAeroBal: 45.5, physAeroMig: 6, physDiffCoast: 18, physGripF: 1.02, physSteerCap: 1.08 }],
        ['Sharp slow', { physArbF: 60, physArbR: 60, physAeroMig: 7.5, physDiffCoast: 16, physLock: 25, physSteerLow: 1.95, physLowTurn: 0.08 }],
        ['Planted', { physArbF: 88, physArbR: 34, physAeroBal: 43, physAeroMig: 2.5, physDiffCoast: 35, physGripR: 1.02 }],
      ];
      for (const [name, patch] of PRESETS) {
        const b = el('button', null, name);
        b.onclick = () => {
          const o = {};
          for (const d of SC_SCHEMA) if (d.phys) o[d.key] = patch[d.key] != null ? patch[d.key] : d.def;
          SC.set(o); store(); refresh(); say('Preset: ' + name);
        };
        pbar.appendChild(b);
      }
      const pNote = el('div', null, 'Changes apply live mid-lap (no restart needed). Save exports all tabs including Physics.');
      pNote.style.cssText = 'color:#8a939e;margin-top:6px';
      pv.append(sbar, pbar, pNote); pane.physics.appendChild(pv);
    }
    // the values: a section per group (on Cars, per group and team), a row per value
    const rows = [], secs = [];
    const secOf = new Map();
    for (const [A, d] of SC_SCHEMA.map(x => [SC, x]).concat(T().SCHEMA.map(x => [T(), x]))) {
      const tab = tabOf(A, d), skey = tab + '|' + (d.bd != null ? 'body' : d.group) + '|' + (d.bd != null ? d.bd : '');
      let sec = secOf.get(skey);
      if (!sec) {
        const det = el('details', null, `<summary>${d.bd != null ? 'Body shading' : d.group}<em></em></summary><div class="tt-rows"></div>`); det.open = !/^Physics\+/.test(d.group); // (the full physics list starts folded)
        sec = { det, rows: det.querySelector('.tt-rows'), cnt: det.querySelector('em'), tab, bd: d.bd, items: [] };
        secOf.set(skey, sec); secs.push(sec); pane[tab].appendChild(det);
      }
      const row = el('div', 'tt-row' + (d.type === 'c' ? ' tt-c' : ''));
      const lab = el('label', null, null); lab.textContent = d.label; lab.title = (d.tip ? d.label + '\n\n' + d.tip + '\n\n' : d.label + '  ') + '[' + d.key + ']  default ' + d.def + ' (double-click to reset)'; if (d.tip) row.title = lab.title;
      const rs = el('span', 'tt-rs', '&#8634;'); rs.title = 'Back to ' + d.def;
      const r = { A, d, tab, row, sec, text: (d.label + ' ' + d.group + ' ' + d.key).toLowerCase() };
      const put = v => { A.set({ [d.key]: v }); store(); show(); counts(); };
      const isChg = () => (d.type === 'c' ? String(A.values[d.key]).toLowerCase() !== String(d.def).toLowerCase() : Math.abs(A.values[d.key] - d.def) > 1e-9);
      let show;
      if (d.type === 'c') {
        const col = el('input'); col.type = 'color';
        const hex = el('input'); hex.type = 'text'; hex.spellcheck = false;
        col.oninput = () => put(col.value);
        hex.onchange = () => { const v = hex.value.trim(); if (/^#?[0-9a-f]{6}$/i.test(v)) put(v[0] === '#' ? v : '#' + v); else show(); };
        show = () => { const v = A.values[d.key]; col.value = v; hex.value = v; row.classList.toggle('tt-chg', isChg()); };
        row.append(lab, col, hex, rs);
      } else {
        const rg = el('input'); rg.type = 'range'; rg.min = d.min; rg.max = d.max; rg.step = d.step;
        const nb = el('input'); nb.type = 'number'; nb.step = d.step;
        rg.oninput = () => put(+rg.value);
        nb.onchange = () => { if (nb.value !== '' && isFinite(+nb.value)) put(+nb.value); else show(); };
        show = () => { const v = +A.values[d.key]; rg.value = v; nb.value = +v.toFixed(5); rg.style.setProperty('--p', Math.max(0, Math.min(100, (v - d.min) / (d.max - d.min) * 100)) + '%'); row.classList.toggle('tt-chg', isChg()); };
        row.append(lab, rg, nb, rs);
      }
      lab.ondblclick = rs.onclick = () => put(d.def);
      r.show = show; r.isChg = isChg; show();
      rows.push(r); sec.items.push(r); sec.rows.appendChild(row);
    }
    const note = el('div', 'tt-note', 'Save file, then send tyre-shader.json back to have these made the defaults. The Cars values for a team multiply (x) or add to (+) the values for all cars.');
    body.appendChild(note);

    function resetWhere(f) {
      const o = new Map();
      for (const r of rows) if (f(r)) { if (!o.has(r.A)) o.set(r.A, {}); o.get(r.A)[r.d.key] = r.d.def; }
      for (const [A, v] of o) A.set(v);
      store(); refresh();
    }
    // changed-value counts: per tab, per section, per team chip
    function counts() {
      const tc = {}, sc = new Map(), bc = {};
      for (const r of rows) if (r.isChg()) { tc[r.tab] = (tc[r.tab] || 0) + 1; sc.set(r.sec, (sc.get(r.sec) || 0) + 1); if (r.d.bd != null) bc[r.d.bd] = 1; }
      for (const [id] of TABS) tabEl[id].querySelector('i').textContent = tc[id] ? '●' + tc[id] : '';
      for (const s of secs) s.cnt.textContent = sc.get(s) ? sc.get(s) + ' changed' : '';
      for (const id in chipEl) chipEl[id].classList.toggle('tt-chg', !!bc[id]);
    }
    // what shows: the tab (on Cars, the team picked), or every match of the search
    function view() {
      const q = search.value.trim().toLowerCase();
      for (const [id] of TABS) tabEl[id].classList.toggle('tt-act', !q && ui.tab === id);
      for (const id in chipEl) chipEl[id].classList.toggle('tt-act', ui.scope === id);
      scopeRow.querySelector('span').textContent = ui.scope ? scopeName(ui.scope) + ': on top of All cars' : 'All cars: every team';
      let any = false;
      for (const [id] of TABS) pane[id].style.display = q || ui.tab === id ? '' : 'none';
      chips.style.display = scopeRow.style.display = q ? 'none' : '';
      for (const p of [pane.tyres, pane.sun, pane.night, pane.physics]) p.querySelector('.tt-pv').style.display = q ? 'none' : '';
      for (const s of secs) {
        let n = 0;
        for (const r of s.items) { const ok = !q || r.text.includes(q); r.row.style.display = ok ? '' : 'none'; n += ok; }
        const on = q ? n > 0 : s.bd == null || s.bd === ui.scope;
        s.det.style.display = on ? '' : 'none';
        if (q && on) s.det.open = true;
        if (q && on && s.bd != null) s.det.querySelector('summary').firstChild.textContent = 'Body shading: ' + scopeName(s.bd);
        else if (s.bd != null) s.det.querySelector('summary').firstChild.textContent = 'Body shading';
        any = any || (on && n > 0);
      }
      none.style.display = q && !any ? 'block' : 'none';
      note.style.display = q ? 'none' : '';
    }
    search.addEventListener('input', view);
    panel.refresh = () => { rows.forEach(r => r.show()); counts(); view(); };
    document.body.appendChild(panel);
  }
  function refresh() { if (panel) panel.refresh(); }
  function toggle() {
    if (!T()) return;
    if (!panel) build(); else panel.style.display = panel.style.display === 'none' ? '' : 'none';
    refresh();
  }

  G.addEventListener('keydown', e => { if (e.code === 'F7' && !e.repeat) { e.preventDefault(); toggle(); } });
  // (the post stack's occlusion strength is also set from the game's own Occlusion strength setting
  // each time the quality is applied: the panel's value is applied after that, so it stands)
  { const P = F1.R3Post; if (P && P.setQuality) { const sq = P.setQuality; P.setQuality = function () { const r = sq.apply(this, arguments); if (P.Q) P.Q.aoK = SC.values.ssao; return r; }; } }
  SC.set(SC.DEFAULTS); // (defaults applied: the post stack's and the shade's values live outside this file)
  restore();
  applyPhys();
  F1.TyreTune = { toggle, restore, applyBody, applyPhys, sc: SC.values };
})(window);
