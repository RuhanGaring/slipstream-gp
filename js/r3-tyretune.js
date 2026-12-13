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
  const baseOf = () => JSON.stringify([T().DEFAULTS, Object.fromEntries(Object.entries(SC.DEFAULTS).filter(([k]) => !/^(tun(Car|Wheel)|sat|gDead|gDSize|bd_|sun|glare|phys|cam)/.test(k)))]);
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
        const det = el('details', null, `<summary>${d.bd != null ? 'Body shading' : d.group}<em></em></summary><div class="tt-rows"></div>`); det.open = true;
        sec = { det, rows: det.querySelector('.tt-rows'), cnt: det.querySelector('em'), tab, bd: d.bd, items: [] };
        secOf.set(skey, sec); secs.push(sec); pane[tab].appendChild(det);
      }
      const row = el('div', 'tt-row' + (d.type === 'c' ? ' tt-c' : ''));
      const lab = el('label', null, null); lab.textContent = d.label; lab.title = d.label + '  [' + d.key + ']  default ' + d.def + ' (double-click to reset)';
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
