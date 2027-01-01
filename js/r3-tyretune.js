// Shader tuning panel. F7 shows or hides it, behind a password (LOCK below). Tabs: Cars (each team's body shading, on top of the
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
  // ---- the lock ----
  // Only the password's scrambled form is in the game (PBKDF2 over a random salt, then SHA-256): it cannot be turned back.
  // A new one: node tools/f7key.js. Until it is given, values kept in this browser do nothing, but for the wheel's feel.
  // A browser that has it keeps the key in between, not the password. This computer's own copy of the game is not locked.
  const LOCK = { salt: 'LQY2wIqm0I9GFQTNley3qg==', iter: 1000000, is: 'gBU8aBR/7CgibNsBT3JqVJPavMBsdw1V6/KPJsOXZxU=' };
  const LKEY = 'slip_f7key', b64 = b => btoa(String.fromCharCode(...new Uint8Array(b))), unb64 = t => Uint8Array.from(atob(t), c => c.charCodeAt(0));
  let open = /^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname) || location.protocol === 'file:', ask = null;
  const fits = async key => b64(await crypto.subtle.digest('SHA-256', key)) === LOCK.is;
  const keyOf = async pw => crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: unb64(LOCK.salt), iterations: LOCK.iter },
    await crypto.subtle.importKey('raw', new TextEncoder().encode(pw.normalize('NFC')), 'PBKDF2', false, ['deriveBits']), 256);
  function unlocked() { open = true; restore(); applyPhys(); }
  function askKey() {
    if (ask) { ask.remove(); ask = null; return; }
    ask = document.createElement('form'); ask.id = 'ttlock';
    ask.style.cssText = 'position:fixed;z-index:100000;left:50%;top:50%;transform:translate(-50%,-50%);width:min(320px,calc(100vw - 32px));box-sizing:border-box;padding:18px;background:#15191e;color:#e8ecf0;border:1px solid #323a44;border-radius:8px;box-shadow:0 12px 40px #000a;font:14px/1.45 system-ui,sans-serif;pointer-events:auto';
    const F = 'box-sizing:border-box;font:inherit;font-size:16px;min-height:44px;border-radius:6px;padding:0 12px;';
    ask.innerHTML = '<label for="ttlockpw" style="display:block;font-weight:600;margin-bottom:10px">Tuning panel password</label>'
      + `<input id="ttlockpw" type="password" autocomplete="off" spellcheck="false" style="${F}width:100%;background:#0d1014;color:inherit;border:1px solid #4a5563">`
      + '<label style="display:flex;gap:8px;align-items:center;min-height:44px"><input type="checkbox" checked style="width:18px;height:18px"> Stay unlocked on this device</label>'
      + '<div role="status" style="min-height:1.45em;color:#ff9c8f"></div>'
      + `<div style="display:flex;gap:8px;margin-top:8px"><button type="submit" style="${F}flex:1;background:#2f6fed;color:#fff;border:0">Unlock</button><button type="button" style="${F}flex:1;background:#2a313a;color:inherit;border:0">Close</button></div>`;
    const [pw, keep] = ask.querySelectorAll('input'), [go, no] = ask.querySelectorAll('button'), say = ask.querySelector('[role=status]'), me = ask;
    // (typing here must not drive the car)
    for (const ev of ['keydown', 'keyup', 'keypress']) me.addEventListener(ev, e => { if (e.code === 'Escape' && ev === 'keydown') askKey(); if (e.code !== 'F7') e.stopPropagation(); });
    no.onclick = askKey;
    me.onsubmit = async e => {
      e.preventDefault(); if (go.disabled || !pw.value) return;
      if (!G.crypto || !crypto.subtle) { say.textContent = 'This browser can only check it on the https address.'; return; }
      go.disabled = true; say.style.color = '#9aa7b4'; say.textContent = 'Checking...';
      let key = null; try { key = await keyOf(pw.value); if (!(await fits(key))) key = null; } catch (err) { key = null; }
      if (ask !== me) return;
      go.disabled = false; pw.value = '';
      if (!key) { say.style.color = '#ff9c8f'; say.textContent = 'Wrong password.'; pw.focus(); return; }
      try { if (keep.checked) localStorage.setItem(LKEY, b64(key)); else localStorage.removeItem(LKEY); } catch (err) {}
      askKey(); unlocked(); toggle();
    };
    // (nobody can type and drive: a race of one's own waits in the pause menu. One with others goes on)
    const g = G.__game && G.__game.Game; if (g && g.state === 'race' && !g.paused && !g.spectate && !g.net) g.pause();
    document.body.appendChild(me); pw.focus();
  }
  const T = () => F1.R3Tyre;
  // The scene's own values (not the tyres'): the ambient (shade) light every lit surface takes, a
  // multiplier on the sky and bounce light, and a lift added by a share of the surface's colour.
  const SC_SCHEMA = [
    // the sun's colour (js/render3d.js sunPhys): the solar spectrum through the air at the sun's height
    { group: 'Sun colour', key: 'sunPhys', label: 'Physical colour (share; 0: the photograph)', type: 'f', min: 0, max: 1, step: 0.01, def: 1, sun: true },
    { group: 'Sun colour', key: 'sunWB', label: 'Camera white balance (K)', type: 'f', min: 4000, max: 7500, step: 50, def: 5200, sun: true },
    { group: 'Sun colour', key: 'sunHaze', label: 'Haze (aerosol depth)', type: 'f', min: 0, max: 0.4, step: 0.005, def: 0.03, sun: true },
    { group: 'Sun colour', key: 'sunAlpha', label: 'Haze grain (Angstrom exponent)', type: 'f', min: 0, max: 2.5, step: 0.05, def: 1.3, sun: true },
    { group: 'Sun colour', key: 'sunSat', label: 'Colour strength', type: 'f', min: 0, max: 1.5, step: 0.01, def: 1, sun: true },
    { group: 'Sun colour', key: 'sunHalo', label: 'Glow of the clear sky round the sun (x)', type: 'f', min: 0, max: 10, step: 0.1, def: 3 },
    { group: 'Sun colour', key: 'gold', label: 'Golden air round sunset (sky low down and haze, x)', type: 'f', min: 0, max: 1.1, step: 0.05, def: 1, sun: true },
    { group: 'Sun colour', key: 'ocWB', label: 'Camera balance under cloud (share of a clear probe sky\'s blue taken out)', type: 'f', min: 0, max: 1, step: 0.01, def: 0.12 },
    { group: 'Sun colour', key: 'sunAdapt', label: 'Camera balances a low sun (share of its colour taken out below 25 degrees)', type: 'f', min: 0, max: 1, step: 0.01, def: 0.25, sun: true },
    // the sun's glare: the light shafts from it, the bloom round every bright thing, the halo in the sky
    { group: 'Sun glare', key: 'glareShaft', label: 'Sun rays (light shafts, x)', type: 'f', min: 0, max: 2, step: 0.01, def: 0.6 },
    { group: 'Sun glare', key: 'glareBloom', label: 'Bloom (glow round bright light, x)', type: 'f', min: 0, max: 2, step: 0.01, def: 0.8 },
    // motion blur (js/r3-post.js motionMat): the camera's shutter, and the longest streak
    { group: 'Sun glare', key: 'mbShutter', label: 'Motion blur: shutter angle (degrees; 0 off, 180 film, 360 longest)', type: 'f', min: 0, max: 360, step: 5, def: 180 },
    { group: 'Sun glare', key: 'mbMax', label: 'Motion blur: longest streak (share of the picture)', type: 'f', min: 0, max: 0.15, step: 0.005, def: 0.06 },
    { group: 'Sun glare', key: 'glareSky', label: 'Halo round the sun in the sky (x)', type: 'f', min: 0, max: 2, step: 0.01, def: 0.6 },
    { group: 'Sun colour', key: 'sunFloodFrom', label: 'Floodlights take over below (deg)', type: 'f', min: 0, max: 14, step: 0.5, def: 4, sun: true },
    // night (js/render3d.js applyTod), on the panel's Night tab: every value works live; the hour can be
    // pinned at dusk, night or midnight there to look at it (night mode)
    { group: 'Night: exposure', key: 'calNight', label: 'Floodlit track: brightness the camera sets (x)', type: 'f', min: 0.2, max: 3, step: 0.01, def: 1, sun: true },
    { group: 'Night: exposure', key: 'nightLv', label: 'Light meter: its aim at night (x of the day)', type: 'f', min: 0.05, max: 1.5, step: 0.01, def: 1, sun: true },
    { group: 'Night: exposure', key: 'nightAeMin', label: 'Auto exposure: least it opens up under floodlights (x)', type: 'f', min: 0.3, max: 6, step: 0.05, def: 1.3, sun: true },
    { group: 'Night: exposure', key: 'nightAeMax', label: 'Auto exposure: most it opens up (x)', type: 'f', min: 0.5, max: 6, step: 0.05, def: 1.35, sun: true },
    { group: 'Night: floodlights', key: 'calFlood', label: 'Floodlights on the track (x of 2000 lux, a town 3000)', type: 'f', min: 0, max: 5, step: 0.01, def: 1, sun: true },
    { group: 'Night: floodlights', key: 'duskFlood', label: 'Floodlights in twilight: share of their night strength', type: 'f', min: 0, max: 1, step: 0.01, def: 0.02, sun: true },
    { group: 'Night: floodlights', key: 'nightKey', label: 'Overhead share (direct light from above; the rest is fill)', type: 'f', min: 0, max: 1, step: 0.01, def: 0, sun: true },
    { group: 'Night: floodlights', key: 'nightKeyEl', label: 'Overhead light height (deg)', type: 'f', min: 20, max: 90, step: 1, def: 85, sun: true },
    { group: 'Night: floodlights', key: 'nightBounce', label: 'Even fill (bounced light; the rest comes from the towers themselves)', type: 'f', min: 0, max: 1, step: 0.01, def: 0.2, sun: true },
    { group: 'Night: floodlights', key: 'nightTowerFill', label: 'Light from each tower (x)', type: 'f', min: 0, max: 4, step: 0.01, def: 1, sun: true },
    { group: 'Night: floodlights', key: 'nightFill', label: 'Fill from many towers (x)', type: 'f', min: 0, max: 4, step: 0.01, def: 1, sun: true },
    { group: 'Night: floodlights', key: 'nightShadow', label: 'Full shadow maps from the overhead light (1 on: slower)', type: 'f', min: 0, max: 1, step: 1, def: 0, sun: true },
    { group: 'Night: floodlights', key: 'nightStands', label: 'Grandstands\u2019 own lamps: light on the seats (x of the track\u2019s)', type: 'f', min: 0, max: 3, step: 0.01, def: 0.17, sun: true },
    { group: 'Night: floodlights', key: 'nightRooms', label: 'Lit rooms in the stands and the pit building (x)', type: 'f', min: 0, max: 4, step: 0.01, def: 1, sun: true },
    { group: 'Night: towers', key: 'nightTowers', label: 'The towers as lights of their own: share of the floodlights\u2019 direct light (0 off)', type: 'f', min: 0, max: 1, step: 0.01, def: 0.8, sun: true },
    { group: 'Night: towers', key: 'nightTowerBoost', label: 'Tower lights: brightness (x)', type: 'f', min: 0, max: 4, step: 0.01, def: 1, sun: true },
    { group: 'Night: towers', key: 'nightTowerCone', label: 'Tower lights: reach round the camera (m)', type: 'f', min: 15, max: 120, step: 1, def: 35, sun: true },
    { group: 'Night: towers', key: 'nightTowerSoft', label: 'Tower lights: cone edge softness', type: 'f', min: 0, max: 1, step: 0.01, def: 0.5, sun: true },
    { group: 'Night: towers', key: 'nightTowerShadow', label: 'Tower shadows: softness (texels)', type: 'f', min: 0, max: 8, step: 0.1, def: 1.5, sun: true },
    { group: 'Night: towers', key: 'nightTowerMap', label: 'Tower shadows: sharpness (map size, 512 to 2048)', type: 'f', min: 512, max: 2048, step: 512, def: 1024, sun: true },
    { group: 'Night: floodlights', key: 'nightCarShadow', label: 'Cars: their shadows from the lamps (strength)', type: 'f', min: 0, max: 1, step: 0.01, def: 1, sun: true },
    { group: 'Night: floodlights', key: 'nightMastShadow', label: 'Cars: sharp shadows from the two nearest masts (0 off)', type: 'f', min: 0, max: 1, step: 1, def: 1, sun: true },
    { group: 'Night: floodlights', key: 'nightSoft', label: 'Shadow softness when on (x)', type: 'f', min: 0, max: 4, step: 0.01, def: 1, sun: true },
    { group: 'Night: floodlights', key: 'nightReflLamps', label: 'Floodlights reflected in the cars’ paint (x)', type: 'f', min: 0, max: 2, step: 0.01, def: 0.45, sun: true },
    { group: 'Night: floodlights', key: 'nightLamps', label: 'The lamps themselves: brightness (x)', type: 'f', min: 0, max: 4, step: 0.01, def: 1, sun: true },
    { group: 'Night: floodlights', key: 'nightFar', label: 'Distant lamps and beacons (x)', type: 'f', min: 0, max: 4, step: 0.01, def: 1, sun: true },
    { group: 'Night: sky', key: 'nightSky', label: 'Night sky glow (x)', type: 'f', min: 0, max: 1.5, step: 0.01, def: 0.2, sun: true },
    { group: 'Night: sky', key: 'nightGlow', label: 'Floodlit glow in the night sky (light pollution)', type: 'f', min: 0, max: 0.5, step: 0.001, def: 0.04, sun: true },
    { group: 'Night: sky', key: 'nightStars', label: 'Stars (x)', type: 'f', min: 0, max: 3, step: 0.01, def: 1, sun: true },
    { group: 'Night: sky', key: 'nightHorizon', label: 'Floodlit glow on the horizon (x)', type: 'f', min: 0, max: 6, step: 0.01, def: 0.6, sun: true },
    { group: 'Night: sky', key: 'nightHaze', label: 'Floodlit haze in the air (x)', type: 'f', min: 0, max: 4, step: 0.01, def: 1, sun: true },
    { group: 'Night: surfaces', key: 'nightGrass', label: 'Grass under floodlights: darker by (share)', type: 'f', min: 0, max: 1, step: 0.01, def: 0.45, sun: true },
    { group: 'Night: surfaces', key: 'nightTree', label: 'Tree leaves at night: darker by (share)', type: 'f', min: 0, max: 1, step: 0.01, def: 0, sun: true },
    { group: 'Night: surfaces', key: 'nightTreeGrey', label: 'Tree leaves at night: greyer by (share)', type: 'f', min: 0, max: 1, step: 0.01, def: 0, sun: true },
    { group: 'Night: surfaces', key: 'nightGrassGrey', label: 'Grass under floodlights: greyer by (share; below 0 deeper green)', type: 'f', min: -1, max: 1, step: 0.01, def: -0.1, sun: true },
    { group: 'Night: surfaces', key: 'nightGravel', label: 'Gravel under floodlights: darker by (share)', type: 'f', min: 0, max: 1, step: 0.01, def: 0.2, sun: true },
    { group: 'Night: surfaces', key: 'nightBoards', label: 'Advertising boards glow (x)', type: 'f', min: 0, max: 4, step: 0.01, def: 1, sun: true },
    { group: 'Night: surfaces', key: 'nightSpill', label: 'Big cities: light of signs, shops and street lamps on the ground (x)', type: 'f', min: 0, max: 4, step: 0.01, def: 1, sun: true },
    { group: 'Night: picture', key: 'nightSat', label: 'Colour saturation lift', type: 'f', min: 0, max: 1, step: 0.01, def: 0, sun: true },
    { group: 'Night: picture', key: 'nightBloom', label: 'Bloom (x of the daytime value)', type: 'f', min: 0, max: 1.5, step: 0.01, def: 1.5, sun: true },
    { group: 'Night: picture', key: 'nightAO', label: 'Ambient occlusion (x of the daytime value)', type: 'f', min: 0, max: 1.5, step: 0.01, def: 0.55, sun: true },
    { group: 'Night: picture', key: 'nightContact', label: 'Contact shadow under the cars lighter by', type: 'f', min: 0, max: 0.5, step: 0.005, def: 0, sun: true },
    { group: 'Night: picture', key: 'nightSmoke', label: 'Smoke and dust brightness (x)', type: 'f', min: 0, max: 3, step: 0.01, def: 1, sun: true },
    // the tunnel's reflections, as multipliers of the level they stand at now (1 = as it is): the car's paint and the tyres, by day
    // and by night (the two blend with the time of day). The tyres' value is their own brightness, whatever the car's is.
    { group: 'Tunnel reflections (x current)', key: 'tunCarDay', label: 'Car, by day', type: 'f', min: 0, max: 4, step: 0.01, def: 0.73 },
    { group: 'Tunnel reflections (x current)', key: 'tunWheelDay', label: 'Wheels, by day', type: 'f', min: 0, max: 4, step: 0.01, def: 1.93 },
    { group: 'Tunnel reflections (x current)', key: 'tunCarNight', label: 'Car, at night', type: 'f', min: 0, max: 4, step: 0.01, def: 0.67 },
    { group: 'Tunnel reflections (x current)', key: 'tunWheelNight', label: 'Wheels, at night', type: 'f', min: 0, max: 4, step: 0.01, def: 1 },
    // (0.75, was 0.53, 2026-12-21: a roof's shadow on Varenna's road at 15:00 clear read 6.0 times darker than the sunlit road;
    // a 40 degree sun and a clear sky give about 4.5 (64 klx sun, 18 klx sky on the level), EA's F1 25 at Monza 3.5 to 5.
    // 0.75 measures 4.5)
    // (2026-12-21: the light itself comes from one table of real light levels, js/render3d.js LUX: sun, sky, cloud, rain
    // and floodlights in lux, the same for every circuit. These are trims on it, 1 as measured)
    { group: 'Scene lighting', key: 'calSun', label: 'Sunlight (x of the light table)', type: 'f', min: 0, max: 3, step: 0.01, def: 1 },
    { group: 'Scene lighting', key: 'calSky', label: 'Sky light (x of the light table)', type: 'f', min: 0, max: 3, step: 0.01, def: 1 },
    { group: 'Scene lighting', key: 'ambT', label: 'Ambient (shade) light (x; the exposure does not follow it)', type: 'f', min: 0, max: 4, step: 0.01, def: 1 },
    // (the clear sky's light against the sun's, js/render3d.js skyBalance: the light taken off the clear sky goes to the sun, the level ground's total kept.
    // 0.7, 2026-12-21: Lucerne 13:00 street shade 0.23 of the sunlit road at 1, 0.12 at 0.6, F1 25's tree shade at Albert Park 0.17;
    // Varenna's car shadow 0.095 of the road at 1 against F1 25's 0.036. Sunlit asphalt also loses the sky's blue: blue/red 0.95 to 0.80, F1 25 0.77)
    { group: 'Scene lighting', key: 'carSky', label: 'Cars mirror the sky in view (1; 0 the raw light probe)', type: 'f', min: 0, max: 1, step: 1, def: 1 },
    { group: 'Scene lighting', key: 'ambAdd', label: 'Ambient lift (x colour)', type: 'f', min: 0, max: 1, step: 0.005, def: 0, u: 'uAmbAdd' },
    // the shade light's colour (js/render3d.js ambTint): what lies in shadow is lit by the sky, so it takes
    // the sky's colour (blue at noon, warm at dusk, grey under cloud); its brightness stays the Ambient value's
    // (0.2, was 2, 2026-12-21: the tint saturates fast (0.3 and up all read about the same); at 2 the road in open shade read
    // linear b/Y 1.64, b/r 2.08, g/r 1.27, EA's F1 25 at Albert Park 1.37, 1.59, 1.16; 0.2 gives 1.44, 1.67, 1.15)
    { group: 'Shade colour (sky tint)', key: 'ambSky', label: 'Sky colour in the shade (0 neutral, 1 the sky\u2019s own)', type: 'f', min: 0, max: 2, step: 0.01, def: 0.2 },
    { group: 'Shade colour (sky tint)', key: 'ambSkySat', label: 'Strength of the sky\u2019s colour (1 as measured, 0 grey)', type: 'f', min: 0, max: 3, step: 0.01, def: 3 },
    { group: 'Shade colour (sky tint)', key: 'skyHaze', label: 'Sky haze veil (0 the photo as shot)', type: 'f', min: 0, max: 0.9, step: 0.01, def: 0.25},
    // (the photo sky's sun side held back, in the photo itself at load: js/render3d.js hazeSky. Relative to the clear sky's
    // own median brightness; EA's F1 25 keeps the sky toward the sun 1.3 to 1.7 times the sky away from it, ours was 2.4)
    { group: 'Shade colour (sky tint)', key: 'skyHiKnee', label: 'Bright clouds: held back from (x the sky\u2019s median, 0 off)', type: 'f', min: 0, max: 4, step: 0.05, def: 1.2},
    { group: 'Shade colour (sky tint)', key: 'skyHiMax', label: 'Bright clouds: brightest (x the sky\u2019s median)', type: 'f', min: 1, max: 6, step: 0.05, def: 2.2},
    // (1.1, was 1.2, 2026-12-21: the grade's saturation (satAll 2) doubles the shade's cast. With the clear sky's fill
    // brought down (skyFill) Lucerne's street shade read blue/red 1.65 against sunlit asphalt 0.77; 1.1 gives 1.29,
    // F1 25's tree shade at Albert Park 0.98 against 0.75. The car's own shadow stays bluer, as F1 25's does)
    { group: 'Shade colour (sky tint)', key: 'ambSkyCap', label: 'Bluest the shade can go (blue channel of the light; 1.1 gives F1 25\u2019s street shade on screen)', type: 'f', min: 1, max: 6, step: 0.01, def: 1.1 },
    { group: 'Shade colour (sky tint)', key: 'ambHue', label: 'Clear sky\u2019s hue in the shade (240 blue, 180 cyan)', type: 'f', min: 180, max: 240, step: 1, def: 226 },
    {
      group: 'Shade colour (sky tint)', key: 'ambSkyOwn', type: 'f', min: 0, max: 1, step: 0.01, def: 0.5,
      label: 'The sky\u2019s own blue on top, as in the cockpit (0 none, 1 all of it)',
    },
    { group: 'Shade colour (sky tint)', key: 'ambTint', label: 'Your own tint on top (shadowed parts only)', type: 'c', def: '#ffffff' },
    { group: 'Shade colour (sky tint)', key: 'ambNight', label: 'Sky tint kept at night (share; the floodlights\u2019 fill is not the sky\u2019s)', type: 'f', min: 0, max: 1, step: 0.01, def: 0 },
    // the darks: what shades a car and the road round it
    { group: 'Shade and darks', key: 'carShadeAmt', label: 'Shadow under the car (strength)', type: 'f', min: 0, max: 1, step: 0.01, def: 1, post: 'a' },
    { group: 'Shade and darks', key: 'carShadeFloor', label: 'Shadow under the car (lightest it gets to black)', type: 'f', min: 0, max: 0.6, step: 0.005, def: 0.03, post: 'f' },
    { group: 'Shade and darks', key: 'carSelf', label: 'Car self-shade (its own sky cover)', type: 'f', min: 0, max: 1, step: 0.01, def: 0.15, u: 'uCarSelfK' },
    { group: 'Shade and darks', key: 'carDeep', label: 'Under-car shade (diffuser, floor and ducts take no light from the ground in the car\u2019s shadow; 0 off)', type: 'f', min: 0, max: 1, step: 0.01, def: 0.9, u: 'uCarDeep' },
    { group: 'Shade and darks', key: 'carAmbSat', label: 'Car in shade: sky colour kept (0 neutral grey, 1 the sky\'s blue)', type: 'f', min: 0, max: 1, step: 0.01, def: 0.15, u: 'uCarAmb', c: 0 },
    { group: 'Shade and darks', key: 'carFill', label: 'Car in shade: light it gets (x)', type: 'f', min: 0.2, max: 5, step: 0.05, def: 1, u: 'uCarAmb', c: 1 },
    { group: 'Shade and darks', key: 'carAO', label: 'Car ground occlusion (darkening low on the car)', type: 'f', min: 0, max: 1.5, step: 0.01, def: 0.4, u: 'uCarAOK' },
    // auto exposure: the picture's brightness measured and eased toward a target, no part left too dark or bright
    { group: 'Auto exposure', key: 'autoExp', label: 'Strength (0 off)', type: 'f', min: 0, max: 1, step: 0.01, def: 0.59, q: 'autoExp' },
    { group: 'Auto exposure', key: 'aeKey', label: 'Target brightness', type: 'f', min: 0.05, max: 0.6, step: 0.005, def: 0.2, q: 'aeKey' },
    { group: 'Auto exposure', key: 'aeMin', label: 'Darkest it may go (x)', type: 'f', min: 0.2, max: 1, step: 0.01, def: 0.6, q: 'aeMin' },
    { group: 'Auto exposure', key: 'aeMax', label: 'Brightest it may go (x)', type: 'f', min: 1, max: 5, step: 0.01, def: 3.2, q: 'aeMax' },
    { group: 'Auto exposure', key: 'aeSpeed', label: 'Adapt speed', type: 'f', min: 0.1, max: 6, step: 0.05, def: 1.2, q: 'aeSpeed' },
    { group: 'Auto exposure', key: 'aeCenter', label: 'Weight to the middle of the picture', type: 'f', min: 0, max: 1, step: 0.01, def: 0.6, q: 'aeCenter' },
    { group: 'Auto exposure', key: 'aeSky', label: 'Weight to the top of the picture (the sky)', type: 'f', min: 0, max: 1, step: 0.01, def: 0.35, q: 'aeSky' },
    { group: 'Auto exposure', key: 'aeNear', label: 'Leave out what is nearer than (m, 0 = measure the car too; twice that when following a car)', type: 'f', min: 0, max: 8, step: 0.1, def: 4, q: 'aeNear' },
    { group: 'Auto exposure', key: 'aeSkyKey', label: 'Keep the sky no brighter than (0 = off)', type: 'f', min: 0, max: 4, step: 0.05, def: 0.8, q: 'aeSkyKey' },
    { group: 'Auto exposure', key: 'aeSun', label: 'Close down with the sun in the picture (0 off)', type: 'f', min: 0, max: 1, step: 0.01, def: 1, q: 'aeSun' },
    { group: 'Shade and darks', key: 'blackLift', label: 'Shadow lift (the darkest values come up)', type: 'f', min: 0, max: 0.12, step: 0.001, def: 0.03, post: 'bl' },
    // the road (js/r3-shaders.js asphaltWear, js/render3d.js roadTune): its photo's tile and relief, and
    // how the shader lifts and wears it in; the Road tab
    { group: 'Road: texture', key: 'roadTile', label: 'Grain size: the photo’s tile (m; smaller is finer)', type: 'f', min: 0.3, max: 4, step: 0.01, def: 2.12 },
    { group: 'Road: texture', key: 'roadNormal', label: 'Relief of the stones (x)', type: 'f', min: 0, max: 3, step: 0.01, def: 1 },
    { group: 'Road: texture', key: 'roadGrain', label: 'Grain contrast: light and dark stones (x)', type: 'f', min: 0, max: 3, step: 0.01, def: 0.51, u: 'uRdGrain' },
    { group: 'Road: shading', key: 'roadGain', label: 'Brightness (the photo’s lift)', type: 'f', min: 0.5, max: 12, step: 0.05, def: 2.1, u: 'uRdGain' },
    { group: 'Road: shading', key: 'roadVary', label: 'Each circuit’s own asphalt, darker or paler (x; 0 all alike)', type: 'f', min: 0, max: 2, step: 0.01, def: 1 },
    { group: 'Road: shading', key: 'roadSat', label: 'Colour left in the photo (0 grey)', type: 'f', min: 0, max: 1.5, step: 0.01, def: 1, u: 'uRdSat' },
    { group: 'Road: shading', key: 'roadTint', label: 'Tint', type: 'c', def: '#ffffff', u: 'uRdTint' },
    { group: 'Road: shading', key: 'roadRough', label: 'Roughness (x)', type: 'f', min: 0.2, max: 2, step: 0.01, def: 0.81, u: 'uRdRough' },
    { group: 'Road: wear', key: 'roadRub', label: 'Rubber on the racing line (x)', type: 'f', min: 0, max: 3, step: 0.01, def: 0.33, u: 'uRdRub' },
    { group: 'Road: wear', key: 'roadMarb', label: 'Marbles off the line (x)', type: 'f', min: 0, max: 3, step: 0.01, def: 1, u: 'uRdMarb' },
    { group: 'Road: wear', key: 'roadPatch', label: 'Repair patches (x)', type: 'f', min: 0, max: 2, step: 0.01, def: 1, u: 'uRdPatch' },
    { group: 'Road: wear', key: 'roadSeal', label: 'Tar seal round the patches (x)', type: 'f', min: 0, max: 2, step: 0.01, def: 1, u: 'uRdSeal' },
    { group: 'Road: rain', key: 'wetDark', label: 'Wet road: darkening (x of the old)', type: 'f', min: 0, max: 2.5, step: 0.01, def: 2.2 },
    { group: 'Road: rain', key: 'wetSky', label: 'Wet road: strength of the sky reflected in it (x)', type: 'f', min: 0, max: 1.5, step: 0.01, def: 0.4 },
    { group: 'Road: rain', key: 'wetSkyBlur', label: 'Wet road: least blur of the sky in it (0 sharp, 0.9 the dry road)', type: 'f', min: 0, max: 0.95, step: 0.01, def: 0.3 },
    { group: 'Road: rain', key: 'wetBlur', label: 'Wet road reflections: blur and distortion (x; 0 a mirror)', type: 'f', min: 0, max: 3, step: 0.01, def: 2.6 },
    { group: 'Road: rain', key: 'wetRefl', label: 'Wet road reflections: strength (x)', type: 'f', min: 0, max: 3, step: 0.01, def: 1.1 },
    { group: 'Road: rain', key: 'rainStreak', label: 'Falling rain streaks: strength (x)', type: 'f', min: 0, max: 3, step: 0.01, def: 1 },
    { group: 'Road: rain', key: 'sprayLit', label: 'Spray off the tyres: brightness (x of the light on it)', type: 'f', min: 0.5, max: 1.5, step: 0.01, def: 0.7 },
    { group: 'Road: wear', key: 'roadMarks', label: 'Tyre marks: braking, corners, wheelspin (x)', type: 'f', min: 0, max: 3, step: 0.01, def: 1.05, u: 'uRdMarks' },
    { group: 'Road: wear', key: 'roadEdge', label: 'Dust along the edges (x)', type: 'f', min: 0, max: 3, step: 0.01, def: 1, u: 'uRdEdge' },
    { group: 'Road: wear', key: 'roadLane', label: 'Paving lanes and their joints (x)', type: 'f', min: 0, max: 3, step: 0.01, def: 1, u: 'uRdLane' },
    { group: 'Road: wear', key: 'roadDrift', label: 'Slow drift of tone along the road (x)', type: 'f', min: 0, max: 4, step: 0.01, def: 1, u: 'uRdDrift' },
    { group: 'Road: wear', key: 'roadTrax', label: 'Thin tyre tracks along the lap, over the whole road (x)', type: 'f', min: 0, max: 4, step: 0.01, def: 1, u: 'uRdTrax' },
    { group: 'Road: wear', key: 'roadMottle', label: 'Mottle: faint unevenness of the asphalt (x)', type: 'f', min: 0, max: 4, step: 0.01, def: 0.5, u: 'uRdMottle' },
    { group: 'Road: wear', key: 'roadStreak', label: 'Long bands of tone along the lap, and blotches a few metres across (x)', type: 'f', min: 0, max: 3, step: 0.01, def: 1, u: 'uRdStreak' },
    // the camera (js/r3-post.js): lens distortion, sensor noise, halation, glare and flare (keys cam*: kept out of the saved-values check)
    { group: 'Picture: lens', key: 'camDist', label: 'Distortion (1 = the real lens)', type: 'f', min: 0, max: 3, step: 0.05, def: 0, q: 'camDist' },
    { group: 'Picture: lens', key: 'camTca', label: 'Colour fringing (1 = the real lens)', type: 'f', min: 0, max: 10, step: 0.1, def: 0, q: 'camTca' },
    { group: 'Picture: lens', key: 'camGrad', label: 'Onboard graduated ND (stops at the top)', type: 'f', min: 0, max: 3, step: 0.1, def: 0, q: 'camGrad' },
    { group: 'Picture: lens', key: 'camVig', label: 'Vignetting left after correction', type: 'f', min: 0, max: 1, step: 0.01, def: 1, q: 'camVig' },
    { group: 'Picture: onboard camera', key: 'onboardK', label: 'Broadcast camera: strength (0 = none)',
      type: 'f', min: 0, max: 1.5, step: 0.05, def: 1, q: 'onboardK' },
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
    { group: 'Picture: glare and flare', key: 'camGhost', label: 'Sun: lens ghosts (1 = real coatings)', type: 'f', min: 0, max: 5, step: 0.05, def: 0.5, q: 'camGhost' },
    { group: 'Picture: glare and flare', key: 'camVeil', label: 'Sun: veil over the picture', type: 'f', min: 0, max: 0.2, step: 0.001, def: 0.01, q: 'camVeil' },
    { group: 'Picture: glare and flare', key: 'camCore', label: 'Sun: blown core and glow', type: 'f', min: 0, max: 2, step: 0.01, def: 0.35, q: 'camCore' },
    { group: 'Picture: glare and flare', key: 'camDirt', label: 'Sun: dirt on the lens', type: 'f', min: 0, max: 0.1, step: 0.001, def: 0.006, q: 'camDirt' },
    { group: 'Picture: glare and flare', key: 'camSunRatio', label: 'Sun: brightness against the sky', type: 'f', min: 1000, max: 100000, step: 1000, def: 20000, q: 'camSunRatio' },
    { group: 'Picture', key: 'contrast', label: 'Contrast', type: 'f', min: 0.7, max: 1.6, step: 0.01, def: 1.03, post: 'ct' },
    { group: 'Picture', key: 'toe', label: 'Shadow truth (1 the real ratio of shade to sun, 0 the film curve that crushes it)', type: 'f', min: 0, max: 1, step: 0.01, def: 1, post: 'ct' },
    { group: 'Picture', key: 'lookWarm', label: 'Sunlight warmth (sunlit parts only; shade keeps the sky blue)', type: 'f', min: -1, max: 2, step: 0.01, def: 0, post: 'lk' },
    { group: 'Picture', key: 'lookHi', label: 'Highlights toward white (0 off)', type: 'f', min: 0, max: 1.5, step: 0.01, def: 1, post: 'lk' },
    { group: 'Picture', key: 'hazeLv', label: 'Distance haze (x the circuit\'s own)', type: 'f', min: 0, max: 8, step: 0.05, def: 2.6 },
    { group: 'Picture', key: 'hazeOc', label: 'Distance haze: more under cloud (x per full cover)', type: 'f', min: 0, max: 5, step: 0.05, def: 1.6 },
    { group: 'Picture', key: 'hazeNear', label: 'Distance haze: metres to half its depth (0 from the first metre)', type: 'f', min: 0, max: 3000, step: 10, def: 1500 },
    { group: 'Picture', key: 'hazeRain', label: 'Distance haze: rain mist (x per full rain)', type: 'f', min: 0, max: 6, step: 0.05, def: 0.6 },
    { group: 'Picture', key: 'hazeCool', label: 'Distance haze colour: toward a clear sky\'s blue-grey (share)', type: 'f', min: 0, max: 1, step: 0.01, def: 0.5 },
    { group: 'Road: shading', key: 'roadGlare', label: 'Glare off the road into the sun: ceiling (lower rolls it off sooner)', type: 'f', min: 0.05, max: 100, step: 0.05, def: 0.3 },
    { group: 'Picture', key: 'skyClear', label: 'Clear sky shown at (x of the mean of the light it gives)', type: 'f', min: 0.5, max: 4, step: 0.05, def: 2, sun: true },
    { group: 'Picture', key: 'skyLv', label: 'Sky backdrop level, any weather (x)', type: 'f', min: 0.1, max: 2, step: 0.01, def: 1 },
    { group: 'Picture', key: 'lookSky', label: 'Sky saturation (1 as rendered)', type: 'f', min: 0, max: 1.5, step: 0.01, def: 1, post: 'lk' },
    { group: 'Picture', key: 'pivot', label: 'Contrast pivot (what stays put)', type: 'f', min: 0.05, max: 0.8, step: 0.01, def: 0.31, post: 'pv' },
    // luminance-saturation curve: colour fades as brightness falls (and a little at the very top)
    { group: 'Lum-sat curve', key: 'lsDark', label: 'Saturation lost at black', type: 'f', min: 0, max: 1, step: 0.01, def: 0.42, post: 'ls' },
    { group: 'Lum-sat curve', key: 'lsKnee', label: 'Full colour from (brightness)', type: 'f', min: 0.05, max: 0.9, step: 0.01, def: 0.43, post: 'ls' },
    { group: 'Lum-sat curve', key: 'lsHigh', label: 'Saturation lost at white', type: 'f', min: 0, max: 1, step: 0.01, def: 0.15, post: 'ls' },
    { group: 'Lum-sat curve', key: 'lsHiStart', label: 'Highlight roll-off starts at', type: 'f', min: 0.4, max: 0.99, step: 0.01, def: 0.8, post: 'ls' },
    { group: 'Shade and darks', key: 'ckAlb', label: 'Cockpit interior brightness',
      type: 'f', min: 0.005, max: 0.2, step: 0.001, def: 0.05, u: 'uCkAlb' },
    { group: 'Shade and darks', key: 'ckShown', label: 'Cockpit: shade as an onboard camera shows it (x)',
      type: 'f', min: 1, max: 12, step: 0.1, def: 5, u: 'uCkShown' },
    { group: 'Shade and darks', key: 'ckVeil', label: 'Cockpit: haze of the camera\u2019s glass over the shade',
      type: 'f', min: 0, max: 0.04, step: 0.001, def: 0, u: 'uCkVeil' },
    { group: 'Shade and darks', key: 'ckBounce', label: 'Cockpit: light from sunlit suit, gloves and paint (x)',
      type: 'f', min: 0, max: 3, step: 0.01, def: 1, u: 'uCkBounce' },
    { group: 'Shade and darks', key: 'ssao', label: 'Screen-space occlusion (corners, crevices)', type: 'f', min: 0, max: 1.5, step: 0.01, def: 0.6, post: 'ao' },
    // the grass (ground and blades alike, js/r3-shaders.js LAWN): its colour, then the patterns that vary it.
    // (defaults: a less saturated, slightly warm green; the old one read as a painted lawn)
    { group: 'Grass colour', key: 'gHue', label: 'Hue turn (- yellower, + bluer)', type: 'f', min: -40, max: 40, step: 0.5, def: -2.5, u: 'uGHue', c: 0 },
    { group: 'Grass colour', key: 'gSat', label: 'Saturation', type: 'f', min: 0, max: 2, step: 0.01, def: 0.43, u: 'uGHue', c: 1 },
    // (2026-12-20: 1.01 and 0.88 to 2.2 and 0.4. Measured against F1 25 at Albert Park in sun and F1 26 at Spa under
    // overcast, each against our circuits in the same weather: the turf's on-screen albedo was 0.031 against the photo's
    // 0.092 and real turf's 0.08 to 0.10, so overcast grass came out at 0.03 to 0.05 of the sky's brightness where F1 26
    // shows 0.13 to 0.25, and sunlit grass at 0.076 where F1 25 shows 0.10 to 0.23. Brighter, the low-light
    // desaturation let go and it read yellow-lime: 0.4 brings it to F1's rgb/Y of about 0.84, 1.10, 0.45.)
    { group: 'Grass colour', key: 'gBright', label: 'Brightness', type: 'f', min: 0.3, max: 3, step: 0.01, def: 2.3, u: 'uGHue', c: 2 },
    { group: 'Grass colour', key: 'gWarm', label: 'Warmth (dry, sun-bleached)', type: 'f', min: -1, max: 1.5, step: 0.01, def: 0.42, u: 'uGHue', c: 3 },
    { group: 'Tree colour', key: 'tHue', label: 'Hue turn (- yellower, + bluer)', type: 'f', min: -40, max: 40, step: 0.5, def: 29, u: 'uTHue', c: 0 },
    // (tSat 0.4 to 0.7 and tBright 2 to 1.2, 2026-12-21: 2 was set before the leaves' sky light was fixed the same day
    // (js/r3-eztree.js uLf2.x), and after it the crowns measured 2 to 3 times F1 25's at Monza and Albert Park on clear
    // afternoons (crown middle linear Y 0.03 to 0.07 against 0.011 to 0.036, sunlit tops 0.06 to 0.12 against 0.03 to
    // 0.07), and greyer (b/g 0.55 against 0.45). Now 0.017 to 0.029 and 0.025 to 0.068 at Varenna 15:00.)
    { group: 'Tree colour', key: 'tSat', label: 'Saturation', type: 'f', min: 0, max: 2, step: 0.01, def: 0.45, u: 'uTHue', c: 1 },
    { group: 'Tree colour', key: 'tBright', label: 'Brightness', type: 'f', min: 0.3, max: 2, step: 0.01, def: 1.6, u: 'uTHue', c: 2 },
    { group: 'Tree colour', key: 'tWarm', label: 'Warmth (olive, sun-dried)', type: 'f', min: -1, max: 1.5, step: 0.01, def: 0.2, u: 'uTHue', c: 3 },
    { group: 'Grass colour', key: 'gTint', label: 'Tint (multiplies)', type: 'c', def: '#ffffff', u: 'uGTint' },
    { group: 'Grass colour', key: 'gHot', label: 'Darker looking into the sun, lighter with it behind (0 flat)', type: 'f', min: 0, max: 0.9, step: 0.01, def: 0.9, u: 'uGrassHot' },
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
    { group: 'Physics: Differential & rotation', key: 'physDiffPower', label: 'On-throttle diff lock (%; higher = exit drive)', type: 'f', min: 0, max: 80, step: 1, def: 8, phys: true },
    { group: 'Physics: Differential & rotation', key: 'physDiffPre', label: 'Diff preload (Nm)', type: 'f', min: 0, max: 200, step: 5, def: 45, phys: true },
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
    'g:FFBK.trail': 'The pneumatic trail with no slip at 5 kN load: how far behind the contact patch centre the tyre\u2019s side force acts. A brush tyre gives a third of the patch\u2019s half-length; the patch grows with the square root of the load. Longer = heavier steering and more self-centring. This is the main force you feel through a force feedback wheel.',
    'g:FFBK.slide': 'The combined slip (as a share of the tyre\u2019s peak) at which the pneumatic trail has fully gone. Between zero and this it shrinks as a brush tyre\u2019s does, (1 - u)^3 / (1 - u + u^2 / 3): the aligning torque peaks at about a third of it and is nearly gone by three quarters. 1 = gone at the grip limit, so the wheel goes light just before the front lets go; higher keeps the weight on longer.',
    'g:FFBK.tneg': 'The pneumatic trail once the front slides past the slide point, as a share of the trail with no slip (reached half a peak further on). Below 0 the sliding contact patch pulls the wheel inward, as a real tyre does past the limit, so a sliding front feels light.',
    'g:FFBK.mech': 'Mechanical trail from the caster: the side force times this arm always centres the wheel, sliding or not. It is the weight that stays when the front slides, so F1 uprights keep it short (12 mm here). More gives a heavier wheel that warns less of understeer.',
    'g:FFBK.scrub': 'Distance from the kingpin axis to the contact patch centre at the ground. Braking and drive forces act through it: uneven grip left to right tugs the wheel under braking or over bumps.',
    'g:FFBK.jack': 'Weight jacking from kingpin inclination and caster: turning lifts the car, so its weight pushes the wheel back to centre, even when parked. Mainly felt at low speed and on full lock.',
    'g:FFBK.ratio': 'Steering ratio override (steering wheel angle per road wheel angle) for the steering torque. 0 = the car\u2019s real ratio: your wheel\u2019s rotation (Settings > Wheel) over the car\u2019s lock, 7.9:1 at 360 degrees and 22.9 degrees of lock, so the torque matches the wheel you turn. A higher ratio divides the tyres\u2019 twisting torque more: lighter.',
    'g:FFBK.assist': 'Hydraulic power steering: the share of the steering effort it takes off at low force (hairpins, small corrections). It saturates at the boost below, so fast corners keep their weight. 0 = an unassisted rack. Affects only the force feedback, not the car\u2019s handling.',
    'g:FFBK.boost': 'Hydraulic power steering: the most torque (N m at the steering wheel) the pump and ram can take off the driver. Below it the assist takes its share; above it every extra newton metre reaches your hands. Lower = fast corners much heavier; higher = light everywhere.',
    'g:AIDS.absRear': 'ABS: the rear tyres are held to this multiple of the level\u2019s share, because a locked rear spins the car where a locked front only runs wide. 1 treats them the same as the fronts; the old ABS held them to 0.78, which left much of their braking unused.',
    'g:AIDS.absBand': 'ABS: how far below the target slip (as a share of the target) the brake pressure starts to ease, before the tyre gets there. Wider is smoother and gives up a little braking; narrower brakes closer to the limit.',
    'g:AIDS.absFloor': 'ABS: the least brake pressure it keeps however much a wheel slips, as a share of what the pedal asks.',
    'g:AIDS.absDrop': 'ABS: how fast the pressure is released when a wheel passes its target slip (share per second). Faster catches a lock sooner.',
    'g:AIDS.absBack': 'ABS: how fast the pressure comes back once the wheel has spun up again (share per second).',
    'g:AIDS.absWet': 'ABS on a wet track: the pressure comes back at this multiple of its dry rate, and the target counts the cornering slip too (combined slip), since a wet tyre has little grip to spare.',
    'g:AIDS.tcFloor': 'Traction control: the least engine torque it ever leaves, as a share of what the pedal asks. Never zero: a dead throttle out of a slide is worse than a little drive.',
    'g:AIDS.tcCut': 'Traction control: how fast the torque is cut while the rears slip past the level\u2019s share or the car steps out (share per second).',
    'g:AIDS.tcBack': 'Traction control: how fast the torque comes back once the rears are under the limit (share per second).',
    'g:AIDS.tcWet': 'Traction control on a wet track: the torque comes back at this multiple of its dry rate, so it does not light the rears up again.',
    'g:AIDS.tcWetK': 'Traction control: how much tighter the allowed rear slip gets on a flooded track (share, scaled by the water up to fully wet).',
    'g:AIDS.tcBeta6': 'Traction control: the body slip angle (degrees, with the car yawing against it: the rear stepping out) at which TC level 6 starts trimming the power, whatever the wheels are doing.',
    'g:AIDS.tcBetaStep': 'Traction control: how much smaller that body slip gets for each level above 6 (and larger below), so higher levels catch a slide earlier.',
    'g:SAS.kfKeys': 'Steering assist on keys: full A or D turns each front wheel to where its contact patch is already travelling plus this share of the tyre\u2019s peak slip angle at its load. 1 = exactly at the peak (most grip, most scrub); 0.95 keeps the fronts just under it, so a held key never washes wide. It works only on your steering, never on the car.',
    'g:SAS.kfPad': 'The same limit for a stick, the mouse and touch at full input. An analogue input can be held part way, so it may go to the peak itself (1).',
    'g:SAS.kfStab': 'The same limit with the arcade stability assist on: a little under the peak, so the car is easy to drive.',
    'g:SAS.yawK': 'Yaw-rate guard: the assist lets the car yaw toward the steering at up to this multiple of the most a car can turn steadily (lateral grip over speed). Past it, the steering is wound back so the car does not over-rotate. Higher lets the car rotate more freely on entry.',
    'g:SAS.yawCut': 'Yaw-rate guard: how much steering is taken off for each unit of yaw rate past the guard, as a multiple of the steering angle that excess rate is worth (excess x wheelbase / speed). Higher catches over-rotation harder.',
    'g:SAS.self': 'Self-steer with the input centred: the front wheels turn toward where the rear axle is going, so they only push against the car\u2019s rotation, as a driver catching a slide does. It fades out as you steer. 0 = the wheels simply centre.',
    'g:SAS.selfDamp': 'Self-steer: extra steering against the yaw rate, as a share of the yaw rate times the wheelbase over the speed. It calms the car after a corner or a slide when you let go.',
    'g:SAS.selfMax': 'Self-steer: the most angle (degrees at the road wheel) the self-steer may use, however big the slide.',
    'g:SAS.catch0': 'Slide catch, keys (and every input with arcade stability): when the rear tyres slide past this multiple of their peak slip while the steering is still into the corner, a held key starts handing the steering over to the self-steer, which countersteers.',
    'g:SAS.catch1': 'Slide catch: the rear slip (multiple of its peak) at which the key has fully handed over to the self-steer. Once the rear grips again the key steers again.',
    'g:SAS.stabSelf': 'Arcade stability: the share of the self-steer kept even at full input, so the car straightens itself out of a slide whatever the player does.',
    'g:SIN.rise': 'Keyboard steering: how many seconds a held A or D key takes to wind the input from centre to full, at the reference speed (between the slow and fast speeds below). The ramp is followed by a short smoother, so the input follows an S-curve: a quick tap only nudges the car, a held key rolls smoothly onto the steering assist\u2019s grip limit. Longer is calmer at speed but slower into hairpins.',
    'g:SIN.ret': 'Keyboard steering: seconds for the input to go from full back to centre when you let go of the key (or when you press the opposite key, before it starts winding the other way). Shorter straightens the car sooner after a corner.',
    'g:SIN.tau': 'Keyboard steering: the time constant (seconds) of the smoother after the linear ramp. It rounds both ends of the ramp into an S-curve. 0 = a pure linear ramp; more makes taps gentler and holds slower to arrive.',
    'g:SIN.slowK': 'Keyboard steering: how much quicker the key winds on in slow corners (at or below the slow speed), as a multiple of the rate. A hairpin needs far more lock than a fast corner, so drivers turn in faster there.',
    'g:SIN.fastK': 'Keyboard steering: the rate multiple at and above the high speed. Below 1 makes small corrections at 250 km/h gentle, so a tap does not jolt the car sideways.',
    'g:SIN.slowV': 'Keyboard steering: the speed (km/h) up to which the slow-corner rate applies. Between this and the high speed the rate blends smoothly from one to the other.',
    'g:SIN.fastV': 'Keyboard steering: the speed (km/h) from which the high-speed rate applies.',
    'g:SIN.padTau': 'Gamepad: the time constant (seconds) of the smoother on the stick, before the steering assist. A stick flicked across reaches the car as a quick roll instead of a step. The Stick smoothing setting scales it (OFF, LOW, STANDARD, HIGH).',
    'g:SIN.rot': 'The steering wheel rotation (degrees lock to lock) that keys, pads, mouse and touch stand for. With the car\u2019s lock it sets the steering ratio used for their rack speed limit (360 degrees and a 22.9 degree lock give 7.9:1). A real wheel uses its own rotation setting instead.',
    'g:SIN.rimRate': 'The fastest the rack may move for keys, pads, mouse and touch, given as how fast a driver\u2019s hands could turn the steering wheel (degrees per second), divided by the steering ratio. 900 is a quick driver. A real wheel and the AI are never limited by it.',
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
    'g:SHIFT_T': 'Time for a gear change, during which no drive reaches the wheels. A real seamless-shift F1 box cuts drive for about 15 to 20 milliseconds.',
    'g:E2.deployFull': 'Pedal position at which the MGU-K deploys its full power. Deployment rises with the pedal from the start point to here, so lower gives the full electric push earlier in the pedal travel.',
    'g:E2.k1A': 'The 2026 rules (C5.2.8) cap the MGU-K\u2019s battery power used to drive the car by the speed: 1800 - 5 x speed (km/h) kW below the knee. With the MGU-K\u2019s own 350 kW limit that means full power up to 290 km/h, 300 kW at 300 and 100 kW at 340. This is the 1800: raise it to keep full electric power to a higher speed.',
    'g:E2.k1B': 'How fast the rules\u2019 power cap falls with speed below the knee (5 kW less for every km/h). Smaller keeps more electric power at the top of the straights.',
    'g:E2.kKnee': 'Speed (340 km/h in the rules) where the cap switches to its steeper second line, which takes it to nothing by the cut-off speed.',
    'g:E2.k2A': 'The rules\u2019 second line past the knee: 6900 - 20 x speed (km/h) kW, 100 kW at 340 and nothing at 345.',
    'g:E2.k2B': 'How fast the second line falls with speed (20 kW less per km/h).',
    'g:E2.topV': 'Speed from which the MGU-K may not drive the car at all without Overtake (345 km/h in the 2026 rules).',
    'g:E2.otA': 'With Overtake on, the rules\u2019 cap is 7100 - 20 x speed (km/h) kW: full 350 kW to 337.5 km/h and nothing from 355. This is the 7100.',
    'g:E2.otB': 'How fast the Overtake cap falls with speed (20 kW less per km/h).',
    'g:E2.otTopV': 'With Overtake on: speed from which the MGU-K gives nothing (355 km/h in the rules).',
    'g:E2.ktMax': 'The rules\u2019 limit on the MGU-K\u2019s torque, measured at the crankshaft (500 Nm, C5.2.11), both deploying and harvesting. Below about 6500 rpm it holds the MGU-K under its 350 kW, so out of a hairpin in a low gear, or harvesting in a high gear at low revs, the electric part gives less.',
    'g:E2.kConv': 'The share of the battery\u2019s power that reaches the shaft when deploying (the rules use a fixed 0.97 to convert electrical and mechanical power). Lower costs drive for the same battery drain.',
    'g:E2.ssV': 'The rules (C5.2.12) let the MGU-K drive the car from a standing start only once it reaches 50 km/h: the launch is on the combustion engine alone. 0 lets it deploy from rest.',
    'g:E2.plV': 'The power-limited rules (how fast the power unit may take electric power away while you are flat out) apply only above this speed (210 km/h).',
    'g:E2.plFlat': 'Pedal travel the power unit counts as flat out for the power-limited rules. Below it the deployment may be cut at once.',
    'g:E2.plStep': 'When the power unit starts cutting deployment while you are flat out (to save charge, or an AI energy plan), the first drop may be at most this much (150 kW in the rules), held for the time below.',
    'g:E2.plHold': 'How long the first step of a cut is held before the power may fall further (1 s in the rules).',
    'g:E2.plRate': 'After the first step a cut may fall no faster than this (100 kW per second in the rules), so the electric power fades over a few seconds instead of switching off, and the car keeps spending charge while it fades.',
    'g:E2.plRateL': 'The slower rate the rules set at circuits where more than 3.5 km of the lap is run at full power (50 kW per second).',
    'g:E2.plFree': 'Once a cut has brought the electric power under this (100 kW), it may drop the rest at once.',
    's:kGear:0': 'The team\u2019s traction map: how much of the MGU-K\u2019s power it deploys in 1st gear. Not a rule, but the rears cannot use 750 kW in 1st, so teams map it down (about a third). Higher gives more shove out of hairpins and more wheelspin.',
    's:kGear:1': 'Traction map, 2nd gear: share of the MGU-K\u2019s power deployed (about two thirds).',
    's:kGear:2': 'Traction map, 3rd gear (about nine tenths).',
    's:kGear:3': 'Traction map, 4th gear (full).',
    's:kGear:4': 'Traction map, 5th gear (full).',
    's:kGear:5': 'Traction map, 6th gear (full).',
    's:kGear:6': 'Traction map, 7th gear (full).',
    's:kGear:7': 'Traction map, 8th gear (full).',
    's:iceGear:0': 'The engine\u2019s own torque map, 1st gear: share of the combustion engine\u2019s torque the pedal can ask for. Teams cap the low gears so slow exits are not a wheelspin fight. Lower gives a gentler pull out of hairpins.',
    's:iceGear:1': 'Engine torque map, 2nd gear (80 per cent).',
    's:iceGear:2': 'Engine torque map, 3rd gear (90 per cent).',
    's:iceGear:3': 'Engine torque map, 4th gear (full).',
    's:iceGear:4': 'Engine torque map, 5th gear (full).',
    's:iceGear:5': 'Engine torque map, 6th gear (full).',
    's:iceGear:6': 'Engine torque map, 7th gear (full).',
    's:iceGear:7': 'Engine torque map, 8th gear (full).',
    'g:E2.otFloor': 'With Overtake mode on, the charge the battery may be drained down to before deployment stops.',
    'g:E2.otBand': 'With Overtake mode on, the charge range above that floor over which deployment fades in.',
    'g:E2.sclipP': 'Super-clipping: with the battery below the energy mode’s clip level, the MGU-K harvests this much at full throttle at speed, costing top speed to recover charge. 350 kW since the FIA\u2019s Miami 2026 changes (250 before).',
    'g:E2.sclipV': 'Super-clipping happens only above this speed.',
    'g:E2.eclipP': 'End-of-straight clipping: near the end of a straight, where a joule of deployment buys little lap time, the MGU-K harvests up to this much with the pedal still flat (350 kW since the Miami 2026 changes). It only starts once the deployment has been cut away.',
    'g:E2.clipRamp': 'How fast super-clipping builds up once it starts (kW per second): 500 takes it to the full 350 kW in 0.7 s, so the rear axle goes from being driven to being braked by the MGU-K smoothly instead of in one jolt.',
    'g:E2.resK': 'Before clipping or part-throttle charging use the lap\u2019s recharge allowance, the power unit keeps back what the braking zones still to come this lap will recover (this share of the circuit\u2019s estimate). Braking recovers that energy for free; clipping costs speed. 0 lets clipping use it all, so the later braking zones may find the allowance spent.',
    'g:E2.eclipThr': 'End-of-straight clipping only with the pedal pressed past this.',
    'g:E2.eclipSoc': 'End-of-straight clipping only with the battery under this charge.',
    'g:E2.partThr': 'Part-throttle charging: below this pedal position (and with the battery under the mode’s part level), the engine runs harder than the pedal asks and the MGU-K stores the difference. The wheels still get exactly what the pedal asks.',
    'g:E2.partV': 'Part-throttle charging only above this speed.',
    'g:E2.liftV': 'Lift-off harvesting starts at this speed and reaches its full strength at twice this speed.',
    'g:E2.liftSide': 'Lift-off harvesting is eased off as the rear tyres use their grip sideways, so the regen drag does not spin the car mid-corner. Smaller keeps full harvest closer to the rears’ limit.',
    'g:E2.regenT': 'The most braking torque the MGU-K may put on the rear axle while harvesting. Limits charging at low speed and in low gears.',
    'g:E2.ebT': 'Earlier physics only: engine braking off the throttle, as torque at the rear axle. More slows the car on a lift and loads the rears on entry.',
    'g:E2.ebC0': 'Engine braking (the engine\u2019s own friction and pumping with the throttle shut) at the crankshaft: this part is there at any rpm. The gear multiplies it at the wheels, so it drags hardest in the low gears, as a real car does.',
    'g:E2.ebC1': 'Engine braking that grows with engine speed, newtons-metres per 1000 rpm at the crankshaft. With the base this gives about 25 Nm at 4000 rpm and 60 at 15000: about 450 Nm at the rear axle in 2nd, 230 in 8th. More makes lift-offs and downshifts load the rears harder.',
    'g:E2.iceUp': 'How long the engine takes to answer the pedal going down (milliseconds, the time to get most of the way). In 2026 the turbo has no electric motor to spin it up, so the engine lags a little; the MGU-K cannot cover the lag at full pedal, it is already at the rules\u2019 limit. 0 answers at once.',
    'g:E2.iceDn': 'How long the engine takes to drop its torque when the pedal comes up (milliseconds). 0 drops it at once.',
    'g:E2.fuelFull': 'Fuel the engine burns at full power (kilograms an hour; races are run in simulation mode with fuel on). The 2026 rules let 3000 MJ of fuel energy an hour into the engine, about 70 kg/h; burn follows the engine\u2019s power, so lifting, coasting and super-clipping save fuel and part-throttle charging costs some. Lighter cars are quicker, so this sets how much the fuel load matters through a race.',
    'g:E2.fuelIdle': 'Fuel burnt with the engine making no power, at idle or on the overrun (kilograms an hour).',
    'g:E2.drive': 'Share of engine and MGU-K power that reaches the rear axle through the gearbox and differential (the rest is friction loss).',
    's:battery': 'The battery energy the car can use between empty and full (MJ). A bigger store lets you deploy for longer before clipping.',
    's:kMax': 'The MGU-K\u2019s power both deploying and harvesting (kW; 350 in 2026). Higher gives more electric shove and faster recharging under braking.',
    'g:SOC0': 'The battery\u2019s charge when a car is made at the start of a session. Takes effect for the next race or restart.',
    'g:HARVEST_LAP': 'The most energy a car may recover in a lap, for circuits without their own limit (the FIA sets it per circuit and session from the rules\u2019 8.5 MJ: some 7 to 9 in a race, less in qualifying).',
    'g:HARVEST_OT': 'Extra energy that may be recovered on a lap where Overtake mode was used.',
    'g:DEPLOY_MIN': 'Pedal position where electric deployment starts. Below it only the combustion engine drives.',
    'g:ETA': 'How much of the harvested energy reaches the battery (machine and inverter losses).',
    'g:LIFT_GRIP': 'The most braking the regeneration may put on the rear axle when you lift, as a share of the rear tyres\u2019 grip. Higher recharges faster on a lift but can unsettle the rear.',
    's:brakeMig': 'Earlier model: how far the bias moves forward as speed falls (per cent). The overhauled model uses the pedal migration above instead.',
    'g:BRAKE_TO_TYRE': 'How much brake disc heat soaks into the tyre. Higher heats the tyres more in heavy braking zones.',
    's:lowAbs': 'With ABS on: how much braking slip the front tyres give up in slow corners so they keep steering. Higher steers better while braking, but stops slower.',
    's:brkCoolF': 'How open the front brake ducts are, 1 the normal opening. Carbon brakes bite fully only from about 400 to 950 C: more opening keeps the fronts cooler on a heavy-braking circuit, less warms them where the stops are few. Watch the disc temperatures over a lap after changing it.',
    's:brkCoolR': 'How much air the rear brake ducts take, as a share of the fronts\u2019. In 2026 the MGU-K does nearly all the rear braking (up to 350 kW), so the rear discs get little heat and would sit cold and grab weakly with open ducts; teams run them nearly shut. Higher cools the rears, lower warms them.',
    's:brkCapF': 'How much heat a front disc soaks up per degree (joules per kelvin). Higher heats and cools the disc more slowly, so it swings less in temperature through a stop.',
    's:brkCapR': 'How much heat a rear disc soaks up per degree (joules per kelvin). The rear disc is smaller than the front, so it is lower.',
    's:brkRadF': 'The area of a front disc that sheds heat by glowing (square metres). Radiation grows with the fourth power of temperature, so it is what holds a disc back from going much past 1000 C under hard use, and it keeps cooling a disc even with the ducts shut.',
    's:brkRadR': 'The area of a rear disc that sheds heat by glowing (square metres). With the rear ducts nearly shut, this sets much of how warm the rears sit.',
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
    'g:COMPLY': 'Steering compliance: how far each front wheel\u2019s own side force turns it back toward straight ahead, in degrees per kN. The rack, column and uprights all give a little. It is a real source of understeer that grows with load: about 0.25 degrees a wheel at 3 g with the default 0.05 (LibreCorsa\u2019s 2026 car). 0 = a perfectly rigid rack.',
    's:lowV0': 'Below this speed the slow-corner aids (ABS steering, steering speed) are fully on.',
    's:lowV1': 'Above this speed the slow-corner aids are gone.',
    's:turnV1': 'The extra slow-corner front bite fades out by this speed.',
    's:lowTurnThr': 'How much of the extra slow-corner front bite the throttle takes away (applying power in a slow corner gives it back to the rear).',
    's:lowGrip': 'Extra grip on every wheel in slow corners, an aid with no physical cause. 0 is the pure model.',
    's:kappaPk': 'Slip ratio of peak braking and traction force (how much faster or slower than the road the tyre turns). Higher needs more slip for the peak, so locks and wheelspin come later but softer.',
    's:pkQA': 'How much the peak slip angle grows with load. Higher means the loaded outside tyre wants more steering and a light inside tyre lets go sooner.',
    'g:PK_QK': 'How much the peak slip ratio grows with load (braking and traction).',
    'g:PK_FZ': 'The tyre load at which the peak slips are what their own sliders say; above it they grow, below they shrink.',
    's:relaxF': 'Distance the front tyre rolls before its cornering force catches up with a new slip angle, at the peak of its grip and at the reference load. At small slip the lag is longer (see Lag at small slip) and it grows with load. Longer feels lazier on turn-in and in quick changes; shorter is crisper.',
    's:relaxR': 'Relaxation length of the rear tyre at its peak. Longer delays the rear\u2019s response, which can feel like a slow-building slide.',
    'g:RELAX_SMALL': 'How much longer the tyre\u2019s lag is at small slip than at its peak, as a multiple. A tyre barely cornering has its whole contact patch gripping and must roll further before its side force builds; once it nears the limit and starts to slide the force follows almost at once. Higher gives a softer, more progressive turn-in on small inputs while slides are still caught crisply; 1 makes the lag the same at every slip.',
    'g:RELAX_FZ': 'The tyre load (newtons) at which the relaxation lengths above apply. A lighter tyre has a shorter contact patch and responds sooner; a heavier one lags more.',
    'g:RELAX_PTY2': 'Where the lag stops growing with load, as a multiple of the load above (Pacejka\u2019s PTY2). Lower saturates early, so heavily loaded tyres in fast corners lag no more than at medium load; higher lets the lag keep growing with downforce.',
    'g:RELAX_V0': 'A speed added to the wheel\u2019s own when working out how fast the slip angle catches up, so a tyre at walking pace still responds. Higher makes slow-speed steering sharper; it matters little above 50 km/h.',
    'g:MF2.C': 'Shape of the tyre\u2019s force curve past its peak (Pacejka C). Lower keeps more force when sliding, so slides are gentler; higher makes the tyre drop off sharply once it goes past the limit.',
    'g:MF2.E': 'Curvature of the tyre force curve near its peak (Pacejka E). Lower gives a rounder, more progressive knee; higher gives a sharper peak.',
    'g:SLIDE_K': 'Rubber grips less the faster it slides over the road. Past the tyre\u2019s peak, its grip is divided by 1 plus this (per thousand) times the sliding speed beyond the peak\u2019s own, in m/s. At 2.5 a slow drift at 60 km/h keeps almost all its grip, while a front locked at 250 km/h keeps about 0.75 of its peak instead of 0.87: high-speed slides and locks are harder to save, slow ones stay catchable. 0 makes grip depend on slip alone.',
    's:camThrF': 'Sideways force from the front tyres\u2019 camber (the lean of the wheel), per radian, as a share of the load at small slip. It is part of the tyre\u2019s slip curve, not added on top: it shares the tyre\u2019s grip, so a wheel leaning into the corner reaches its peak at a smaller slip angle but no higher. More sharpens the first part of turn-in.',
    'g:CAM_V0': 'The camber thrust builds up over the first metres per second of rolling, so a parked car\u2019s leaning wheels do not push against each other. Only matters when pulling away.',
    's:camThrR': 'Camber thrust of the rear tyres.',
    's:pColdF': 'Front tyre pressure at 25 \u00b0C (psi, gauge). The setup screen shows it on the 70 \u00b0C blanket, about 5 psi higher. As the tyre heats the air inside expands by the gas law on absolute pressure (gauge plus the atmosphere\u2019s 14.7 psi), about 0.11 psi per degree: some 9 psi from cold to a 104 \u00b0C running core. Grip is best near the optimum hot pressure; an under-inflated tyre also flexes and heats more.',
    's:pColdR': 'Rear tyre pressure at 25 \u00b0C (psi, gauge); it rises about 0.11 psi per degree as the tyre heats.',
    's:pOptF': 'The hot front pressure that gives the most grip. Each psi away from it costs grip as the square (2 psi off costs about 1.2 per cent, at most 10). Running above it gives a smaller, crowned contact patch that wears the middle of the tread; below it a squirmy tyre that wears the shoulders.',
    's:pOptR': 'The hot rear pressure that gives the most grip.',
    'g:P_ATM': 'The atmosphere\u2019s own pressure, added to the gauge pressure for the gas law: the air in a tyre expands in proportion to its absolute pressure. 14.7 psi at sea level; a high-altitude circuit such as Mexico City (about 11.3) makes the pressures rise a little less with heat.',
    's:camberF': 'Front static camber (degrees; negative = wheel tops lean in). More negative gives grip in corners and heats the inside of the tread, at the cost of braking grip.',
    's:camberR': 'Rear static camber. More negative gives cornering grip; less gives traction and braking.',
    's:camberGain': 'How much the camber changes as the body rolls. Higher keeps the outside tyre more upright in corners.',
    's:toeF': 'Front static toe (degrees, positive = toe-out). Toe-out sharpens turn-in; it also scrubs and heats the tyres.',
    's:toeR': 'Rear static toe (positive = toe-in). Toe-in stabilises the rear; it costs a little speed and heats the tyres.',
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
    'g:TREAD_SPREAD': 'How widely the contact pressure spreads across the tread\u2019s three strips (inner shoulder, middle, outer shoulder) about its centre. Higher shares heat, grip and wear more evenly whatever the camber; lower piles them onto the strip the camber and cornering force lean on, so that strip overheats and reaches the wear cliff sooner.',
    'g:TREAD_CROWN': 'Running a tyre above its optimum hot pressure bulges the middle of the tread: the middle strip\u2019s share of the contact pressure grows by this share per psi over (and shrinks below). An over-inflated tyre heats and wears its middle; an under-inflated one its shoulders.',
    'g:TREAD_COND': 'How fast heat passes sideways between neighbouring tread strips, per second per degree of difference. Higher evens out the inner, middle and outer temperatures; lower lets a hard-worked shoulder run much hotter than the rest.',
    'g:WEAR_K': 'Tread worn per joule of sliding work (in billionths of the tread, medium compound, before the compound\u2019s, setup\u2019s and temperature\u2019s factors). The wear rate of every tyre scales with it.',
    'g:WEAR_T': 'How much faster rubber wears per degree hotter than the compound\u2019s window, as Veith\u2019s tread wear tests show (about 2 per cent). Each strip wears by its own temperature, so an overheated shoulder or a cooked tyre wears out sooner, and a cool one lasts.',
    'g:FLAT_LOCK': 'A wheel counts as locked (and starts wearing a flat spot) while it turns slower than this share of the road speed. Lower means only a fully stopped wheel flat-spots; higher lets a heavy brake slip do it too.',
    'g:FLAT_V': 'No flat spot is worn below this road speed (metres per second): a wheel locked while crawling slides too slowly to scrub a patch.',
    'g:FLAT_FULL': 'How much deeper one patch of tread must be worn than the rest of the tyre for a full flat spot. A locked wheel wears one patch at about 16 times the tyre\u2019s mean rate. Lower makes a short lock-up leave a worse flat spot (about half severity now for 0.6 s locked from 250 km/h).',
    'g:FLAT_GRIP': 'Grip a tyre loses with a full flat spot: the glazed, overheated patch grips less. Stays until the tyres are changed.',
    'g:FLAT_FZ': 'Once a wheel turn, the flat patch comes round and the tyre\u2019s load drops, then returns. This is the size of that load ripple at full severity, felt in the tyre\u2019s grip (the suspension is not shaken).',
    'g:FLAT_VIB': 'Steering shake from a front flat spot at full severity, in newton metres at each kingpin, once per wheel turn (about 30 times a second at 200 km/h). Only felt through force feedback; also given to the rest of the game as the car\u2019s ffbVib.',
    'g:AQ_V': 'The speed at which each compound\u2019s clearing depth (its aq row) is measured. Slower, the tread has more time and clears more; faster, less.',
    'g:AQ_EXP': 'How fast the depth a tyre clears falls with speed: 0 none, 1 in inverse proportion. About 0.7: a tyre\u2019s hydroplaning speed rises only with the root of its pressure, and the grooves pump harder at speed.',
    'g:AQ_ON': 'A tyre starts to ride up on the water once it stands this share of the depth the tread can clear at that speed.',
    'g:AQ_W': 'How much deeper again the water must be for full aquaplaning: the fade from first slither to the tyre floating.',
    'g:AQ_LOSS': 'Grip a fully aquaplaning tyre loses. Never all of it: the tyre\u2019s back edge still touches.',
    'g:AQ_TREAD': 'A worn-out intermediate or full wet clears this much less water, its grooves shallower.',
    'g:WET_COOL': 'Water on the track cools the tread: its cooling to the air is this many times greater again on a fully wet track. Slicks in the wet go cold and lose grip; rain tyres are made for it.',
    'g:WET_DRYHEAT': 'An intermediate or full wet on a drying track overheats as its soft tread blocks squirm: this much more heat from sliding when fully dry, fading out by a damp track.',
    'g:RUBBER_PASS': 'How much grip-building rubber each car leaves on a stretch of the racing line as it passes, laid by the metre whatever the speed. The line starts every session green and is fully rubbered in after a few laps of a full field; more makes it come in sooner. Nothing goes down on a wet track.',
    'g:RUBBER_WASH': 'Rain washes the rubber off the line: in a full downpour the line goes most of the way back to green in this many minutes, in lighter rain more slowly. After the rain the grip has to build up again.',
    'g:DIRT_PICK': 'Driving on grass coats the tyres in dirt: fully coated after this many metres on grass (gravel coats twice as fast). A dirty tyre grips less until it is scrubbed clean on the road.',
    'g:DIRT_SHED': 'How quickly dirt scrubs off on the road: it falls by about two thirds every this many metres, so the tyres are clean again after about three times this (some 350 m by default). That is for gravel dust: dry grass comes off sooner (about 250 m), mud later (about 500 m), and a sliding or spinning tyre cleans itself up to three times faster. Coming back on after an off, the first corner is the slippery one.',
    'g:DIRT_LOSS': 'Grip a tyre fully coated in gravel dust loses, until it is scrubbed off.',
    'g:DIRT_GRASS': 'Grip a tyre fully coated in dry grass loses, until it is scrubbed off. Each wheel has its own: two wheels on the grass, and only those two grip less.',
    'g:DIRT_MUD': 'Grip a tyre fully coated in wet grass or mud loses, until it is scrubbed off.',
    'g:MARB_PICK': 'Marbles are the crumbs of rubber that gather off the racing line, mostly in and just after corners, more as the race goes on. Driving through them covers a tyre by about two thirds every this many metres where they lie thickest, faster on a hot tyre.',
    'g:MARB_SHED': 'How quickly the marbles come off again on clean road: about two thirds every this many metres (some 400 m to clean by default), faster on a hot, locked, spinning or sliding tyre.',
    'g:MARB_LOSS': 'Grip a tyre fully covered in marbles loses, until they are scrubbed off. Each wheel has its own.',
    'g:COOK_OVER': 'A tyre held hotter than its window\u2019s centre by more than this starts to cook: the rubber ages and loses grip for good. Counted as degrees over this line times the seconds held there.',
    'g:COOK_K': 'Grip lost for good per root of 1000 degree-seconds cooked (so the first overheating costs the most). It stays until the tyres are changed: a reason to manage temperatures over a stint.',
    'g:COOK_MAX': 'The most grip a tyre can lose to overheating history, however long it was cooked.',
    'g:WEAR_T_LO': 'The least share of the wear rate a cold tread strip keeps, however far under its window it runs.',
    'g:GRAIN_LOSS': 'Grip lost by a fully grained tyre. Graining comes from sliding on a cold tyre and clears in a couple of laps once warm.',
    'g:GRAIN_COLD': 'How far under its window the tyre must be for sliding to grain it.',
    'g:BLISTER_LOSS': 'Grip lost by a fully blistered tyre. Blisters come from overheating the core and do not clear.',
    'g:BLISTER_HOT': 'How far over its window the core must be to start blistering.',
    's:mu': 'Earlier tyre model: base grip. On the classic car the steering assist\u2019s yaw guard also uses it to estimate how much the car can turn; the current car uses its fitted grip curves instead.',
    's:muLoadK': 'Earlier model: load sensitivity (grip lost per extra load).',
    's:Fz0': 'Earlier model: the load the load sensitivity is measured from.',
    's:muX': 'Earlier model: braking and traction grip relative to cornering grip.',
    's:muRear': 'Earlier model: rear grip relative to the front. Also used for the lift-off regen cap.',
    's:alphaPk': 'Earlier model: peak slip angle. The steering assist reads each tyre\u2019s own peak at its load, and uses this only before the first step.',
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
  const AI_TIPS = {
    'DRIVERS.you': 'The main one. It turns everything in this group up or down together: at 0 the AI drivers treat you like '
      + 'each other, at 2 they do twice as much for you.',
    'DRIVERS.youRoom': 'The space they leave beside your car on top of what they leave each other, where the road is wide enough.',
    'DRIVERS.youGap': 'How much further behind you they stay than behind each other. At 200 km/h a tenth of a second is 5.6 m.',
    'DRIVERS.youClose': 'An AI driver partly beside you, with your nose in front, lifts and drops back when you are closer than '
      + 'this and the room above, or about to be. Measured from the middle of your car to the middle of theirs: the cars are 2 m wide.',
    'DRIVERS.youEase': 'How much slower than you they go while they back out. Higher: the place beside you is free sooner, and '
      + 'they lose more time.',
    'DRIVERS.youLate': 'How much they avoid braking later than usual to get past you into a corner. At 0 they dive at you as '
      + 'readily as at each other.',
    'DRIVERS.others': 'How much they fear touching any car. Higher: fewer risky passes, on you and on each other.',
    'DRIVERS.room': 'More space kept beside every car they are level with, where the road is wide enough.',
    'DRIVERS.gap': 'The gap they keep behind the car ahead. Higher: fewer hits from behind, and fewer passes.',
    'AI.cautionT': 'A driver who hits somebody takes fewer risks for this long afterwards.',
    'DRIVERS.attack': 'What gaining a place is worth to them. Higher: they try more passes and take more risk for them.',
    'DRIVERS.dive': 'How ready they are to brake later than usual to get past into a corner. Applies to every car.',
    'DRIVERS.defend': 'How soon they cover the inside when somebody is about to pass. They still move only once per straight.',
    'DRIVERS.pace': 'How fast they take the corners; their lap times follow it. Above 100 they slide and make mistakes.',
    'DRIVERS.slips': 'How often they get a corner wrong: braking too late, running wide, a slide on the throttle. It takes a '
      + 'cause, such as a car close behind, worn tyres or rain. Good drivers make few, so the normal number is small.',
    'DRIVERS.form': 'How much quicker or slower each driver is from one lap to the next.',
    'AI.reactMin': 'How soon the quickest of them moves when the lights go out. The others take up to an eighth of a second '
      + 'more, and more still on an easier difficulty.',
    'AI.lap1K': 'How fast they take the corners at the start of the race, in the crowd.',
    'AI.lap1T': 'How long after the start they stay that careful.',
    'DRIVERS.wall': 'How much further from the edge of the road, and so from the walls, they drive. It costs them lap time.',
    'AI.wetMargin': 'How much slower than the grip allows they drive on a wet road. Higher: fewer slides in the rain.',
    'AI.yellowZK': 'How much they slow down where a yellow flag is waved.',
  };
  function physTip(k) {
    if (AI_TIPS[k.slice(2)]) return AI_TIPS[k.slice(2)];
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
      top: 'In this energy mode: the lowest speed at which the car may clip at the end of a straight (0: never).',
      dv: 'In this energy mode: the management deploys only where a joule buys more than this much lap time (seconds per MJ). A joule deployed at speed v adds speed that lasts until the next braking zone d metres on, worth about d / (mass x v\u00b3): a lot out of a slow corner onto a long straight, little at the top of a straight. Higher cuts the deployment earlier before braking zones and saves charge; 0 deploys everywhere.',
      cv: 'In this energy mode: where a joule buys less than this (seconds per MJ), at the end of a straight, the car super-clips once the deployment has been cut. Higher clips longer and earlier, recharging more and losing more top speed.' })[m[2]] || '';
    if ((m = /^g:CMP\.(\w)\.(\w+)$/.exec(k))) return ({
      mu: 'This compound\u2019s grip, as a multiplier. Softer compounds grip more and wear faster.',
      wear: 'This compound\u2019s wear rate, as a multiplier.',
      topt: 'The centre of this compound\u2019s temperature window (\u00b0C): the core temperature of best grip. A circuit can shift it a step.',
      warm: 'How quickly this compound comes up to temperature: below its window every heating and cooling rate is multiplied by this, so a low number warms slowly but still settles where the others would.',
      wl: 'Grip this compound loses as the track gets wet, in proportion to the water. Slicks lose a lot; rain tyres little.',
      wq: 'Extra grip lost with the square of the water film on the surface (standing water deep enough to lift the tyre is the aquaplaning row below).',
      aq: 'How deep the water can stand (mm) before this tyre starts to aquaplane at the clearing speed (300 km/h). Pirelli\u2019s full wet moves about 85 litres a second and the intermediate 30 at that speed, which clears about 3.4 and 1.2 mm; a slick has only the asphalt\u2019s texture, about half a millimetre. Less at higher speed and on a worn rain tyre.' })[m[2]] || '';
    if ((m = /^g:SURF\.(\d)\.(\w+)$/.exec(k))) return ({
      mu: 'Grip of this surface, as a multiplier of the tyre\u2019s grip.',
      roll: 'Rolling resistance on this surface, as a share of the wheel\u2019s load: how hard the surface drags the car back.',
      dig: 'Ploughing: how hard this surface pushes back on a wheel sliding sideways, as a share of the load. Pulls a sliding car straight rather than letting it spin.' })[m[2]] || '';
    if ((m = /^g:AIDS\.absShare\.(\d+)$/.exec(k))) return 'ABS level ' + m[1] + ' (Settings > Race aids): the braking slip each tyre may reach, as a share of its own peak braking slip at its load, before the brake pressure is eased. The same level means the same on every car, compound and load. Above 1 lets the tyre pass its peak (a little more bite, flat-spot risk); below 1 stops short of it. Level 7 was the old ABS ON (0.92).';
    if ((m = /^g:AIDS\.tcShare\.(\d+)$/.exec(k))) return 'Traction control level ' + m[1] + ': the rear tyres\u2019 combined slip (wheelspin and sideways slide together) allowed before the engine torque is trimmed, as a share of their own peak. Above 1 allows wheelspin and slides; below 1 trims early. Level 6 was the old TC MEDIUM (1.0), level 8 TC FULL (0.85).';
    if ((m = /^g:BRAKE2_E\.(\d)$/.exec(k))) return 'Carbon brake bite at this disc temperature, as a share of full. Cold carbon brakes bite less; overheated ones fade. Points in between are blended.';
    if ((m = /^g:BRAKE_E\.(\d)$/.exec(k))) return 'Earlier model: brake bite at this disc temperature.';
    return '';
  }
  for (const d of SC_SCHEMA) if (d.phys) d.tip = physTip(d.key);
  // (the steering column's physics, js/car.js FFBK, shows on the Force feedback tab, in plain words)
  const FFB_PHYS = {
    'g:FFBK.trail': 'Weight from the front tyres\u2019 grip (pneumatic trail, mm)',
    'g:FFBK.slide': 'Goes light as grip runs out: at this share of peak slip (lower warns sooner)',
    'g:FFBK.tneg': 'Weight left once the front slides (share; below 0 it pulls in)',
    'g:FFBK.mech': 'Weight that stays when sliding (caster trail, mm)',
    'g:FFBK.scrub': 'Tug under braking and power, uneven grip left to right (scrub radius, mm)',
    'g:FFBK.jack': 'Centring at low speed and full lock (kingpin and caster, mm)',
    'g:FFBK.ratio': 'Steering ratio (0: from your wheel\u2019s rotation over the car\u2019s lock)',
    'g:FFBK.assist': 'Power steering: help in slow corners (share of the effort)',
    'g:FFBK.boost': 'Power steering: most help it gives (Nm at the rim; fast corners stay heavy)',
  };
  if (F1.Car && F1.Car.TUNE) for (const t of F1.Car.TUNE) {
    const ff = FFB_PHYS[t.key];
    SC_SCHEMA.push({ group: ff ? 'FFB: steering weight (the car\u2019s physics)' : t.group, key: t.id, label: ff || t.label, type: 'f', min: t.min, max: t.max, step: t.step, def: t.def, phys: true, pk: t.key, tip: physTip(t.key) });
  }
  // Force feedback: the wheel's own settings (js/wheel.js profile: the same values as Settings > Wheel, kept with the
  // wheel, not in tyre-shader.json), for the wheel connected now. Switches show as 0 or 1.
  const WD = (F1.Wheel && F1.Wheel.DEFAULTS) || {};
  const wdef = (k, d) => (WD[k] == null ? d : typeof WD[k] === 'boolean' ? (WD[k] ? 1 : 0) : WD[k]);
  const WP_SCHEMA = [
    { group: 'FFB: overall', key: 'ffbK', label: 'Overall strength (%; past 100 the peaks are rounded off, not clipped)', min: 0, max: 150, step: 1, def: wdef('ffbK', 70), tip: 'Everything the wheel plays, steering force and effects. Watch the meter above: if it sits in the red, lower this or raise the full-force torque.' },
    { group: 'FFB: overall', key: 'ffbFull', label: 'Steering torque that plays at full force (Nm at the rim)', min: 6, max: 60, step: 1, def: wdef('ffbFull', 22), tip: 'The car\u2019s steering torque that uses all of your wheel\u2019s force. Lower for a weak wheel (more weight in every corner), higher for a strong direct drive (more headroom before the peaks round off).' },
    { group: 'FFB: overall', key: 'ffbMin', label: 'Minimum force (%; 0 for direct drive)', min: 0, max: 20, step: 1, def: wdef('ffbMin', 0), tip: 'Lifts small forces over the dead zone of a belt or gear driven wheel, so the centre is not vague. Direct drive wheels need none.' },
    { group: 'FFB: overall', key: 'ffbSmooth', label: 'Smoothing (ms; 0 the most detail)', min: 0, max: 50, step: 1, def: wdef('ffbSmooth', 0), tip: 'Filters the force. A few ms takes the grain off a noisy or notchy wheel; more makes it feel rubbery.' },
    { group: 'FFB: overall', key: 'ffbInv', label: 'Invert (1 if the wheel pushes the wrong way)', min: 0, max: 1, step: 1, def: wdef('ffbInv', 0), bool: true, tip: 'Use Test direction above: it pulls right first. If it pulls left first, set this to 1.' },
    { group: 'FFB: steering weight', key: 'ffbTrack', label: 'Steering force from the tyres (%; 50 = as calculated)', min: 0, max: 100, step: 1, def: wdef('ffbTrack', 50), tip: 'The weight of the steering itself: the front tyres pulling back to centre, going light as they slide. The physics below shape it.' },
    { group: 'FFB: wheel feel', key: 'ffbDamp', label: 'Damper (%; resists fast wheel movement, more with speed)', min: 0, max: 100, step: 1, def: wdef('ffbDamp', 20), tip: 'Calms the wheel on the straights and stops it oscillating when you let go. Too much feels like stirring syrup.' },
    { group: 'FFB: wheel feel', key: 'ffbLock', label: 'Soft lock at full steering (1 on)', min: 0, max: 1, step: 1, def: wdef('ffbLock', 1), bool: true, tip: 'A stop where the car\u2019s steering reaches full lock, so the wheel cannot turn past it.' },
    { group: 'FFB: road and effects', key: 'ffbKerb', label: 'Kerbs (%)', min: 0, max: 100, step: 1, def: wdef('ffbKerb', 50), tip: 'Kerb strikes through the front tyres, stronger the harder they are hit.' },
    { group: 'FFB: road and effects', key: 'ffbOff', label: 'Grass and gravel (%)', min: 0, max: 100, step: 1, def: wdef('ffbOff', 50), tip: 'Rumble off the track, more with speed.' },
    { group: 'FFB: road and effects', key: 'ffbSlip', label: 'Slides and lock-ups (vibration, %)', min: 0, max: 100, step: 1, def: wdef('ffbSlip', 50), tip: 'A buzz when the fronts go past their grip or lock, or the rears spin up.' },
    { group: 'FFB: road and effects', key: 'ffbAbs', label: 'ABS buzz (%)', min: 0, max: 100, step: 1, def: wdef('ffbAbs', 30), tip: 'A buzz while the ABS works (only with ABS on).' },
  ];
  for (const d of WP_SCHEMA) d.type = 'f';
  const wProf = () => { const W = F1.Wheel; if (!W || !W.find) return null; try { const dv = W.find(W.pads()); return dv ? dv.prof : null; } catch (e) { return null; } };
  const WP_SCRATCH = {}; // (no wheel connected: the values shown and changed are not kept)
  const WP = { SCHEMA: WP_SCHEMA, values: {}, set(o) {
    const p = wProf() || WP_SCRATCH;
    for (const d of WP_SCHEMA) if (o && o[d.key] != null) p[d.key] = d.bool ? +o[d.key] >= 0.5 : +o[d.key];
    if (p !== WP_SCRATCH && F1.Game && F1.Game.saveSettings) F1.Game.saveSettings();
    if (p !== WP_SCRATCH && o && (o.ffbLock != null) && F1.Wheel && F1.Wheel.FFB && F1.Wheel.FFB.dev && p.rot && p.hw) F1.Wheel.setRange(Math.min(p.rot, p.hw));
  } };
  for (const d of WP_SCHEMA) Object.defineProperty(WP.values, d.key, { enumerable: true, get() { const p = wProf() || WP_SCRATCH, v = p[d.key] != null ? p[d.key] : d.def; return d.bool ? (v ? 1 : 0) : +v; } });
  // Saturation, one setting for every circuit: the whole picture, and the grass on top. (Each circuit had a
  // factor of its own, fitted to its frames before the trees, the grass and the light were redone. A circuit cut
  // to 0.65 lost its reds and blues while its many greens stayed, so the whole picture leaned green, 2026-12-22.)
  // Read each frame by js/render3d.js satOf, grassSatOf.
  {
    const row = (group, key, label, def, max) => SC_SCHEMA.push({ group, key, label, type: 'f', min: 0, max: max || 2, step: 0.01, def });
    row('Saturation', 'satAll', 'Whole picture (x)', 1.67);
    row('Saturation', 'satTod', 'Night boost (0 off)', 1, 5);
    row('Saturation', 'satGAll', 'Grass (x)', 0.85);
  }
  // The car bodies' shading (js/r3-car.js bodyTune): for all cars, then each team's own on top
  // (multipliers multiply, the + values add). Everything but the tyres, rims, brake discs and mirrors' glass.
  // (the defaults for all cars are matched to F1 25 in clear daylight, 2026-12-29. Against the sunlit road, white paint is
  // 3.5 to 4.3 times as bright there and red 0.2 to 0.35; with the sun at full ours were 6.6 and 0.9. The colour
  // brightness of 1.5 on top is the owner's, the same day)
  const BODY = [
    ['spec', 'Sun highlight (specular, x)', 0, 2, 1], ['env', 'Sky reflection (x)', 0, 2, 0.85],
    ['cc', 'Clear coat amount (x)', 0, 2, 1], ['ccr', 'Clear coat roughness (+)', -0.2, 0.6, 0],
    ['rough', 'Roughness (+)', -0.4, 0.6, 0], ['metal', 'Metalness (+)', -0.5, 1, -0.5],
    ['bright', 'Colour brightness (x)', 0.3, 2, 1.5], ['sat', 'Colour saturation (x)', 0, 2, 1],
    ['sun', 'Sunlit light (x)', 0, 2, 0.6], ['shade', 'Shade light (x)', 0, 3, 1],
  ];
  const TEAMS = ((F1.Data && F1.Data.TEAMS) || []).filter(t => t.car);
  // (each team's own starting values: sf26's red texture is a little purer than the paint F1 25 shows; w17's black halo is
  // painted, not bare carbon, and under the whole sky it looked like grey plastic)
  const TEAM_BODY = { ferro: { sat: 0.8 }, meridian: { env: 0.34 } };
  {
    const rows = [];
    for (const [p, label, min, max, def] of BODY) rows.push({ group: 'Car body: all cars', key: 'bd__' + p, label, type: 'f', min, max, step: 0.005, def, bd: '', p });
    for (const t of TEAMS) for (const [p, label, min, max] of BODY) {
      const add = /^(ccr|rough|metal)$/.test(p);
      const td = TEAM_BODY[t.id] && TEAM_BODY[t.id][p];
      rows.push({ group: 'Car body: ' + t.name + ' (' + t.car + ')', key: 'bd_' + t.id + '_' + p, label, type: 'f', min, max, step: 0.005, def: td != null ? td : add ? 0 : 1, bd: t.id, p });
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
      if (P) { P.setCarShade(this.values.carShadeAmt, this.values.carShadeFloor); if (P.setBlackLift) P.setBlackLift(this.values.blackLift); if (P.setToe) P.setToe(this.values.toe); if (P.setContrast) P.setContrast(this.values.contrast, this.values.pivot); if (P.setLumSat) P.setLumSat(this.values.lsDark, this.values.lsKnee, this.values.lsHigh, this.values.lsHiStart); if (P.setLook) P.setLook(this.values.lookWarm, this.values.lookHi, this.values.lookSky); if (P.Q) P.Q.aoK = this.values.ssao * aoSet(); }
      applyBody();
      if (o && SC_SCHEMA.some(d => d.phys && o[d.key] != null)) applyPhys();
      if (o && SC_SCHEMA.some(d => d.sun && o[d.key] != null) && F1.R3 && F1.R3.refreshSun) F1.R3.refreshSun(); } };
  // (a file saved before version 3 holds levels that made up for each circuit's own light: with the light table they
  // would count twice, so these take today's values and everything else loads as saved)
  const fromOld = o => { const sc = Object.assign({}, o.scene); if (!(o.version >= 3)) for (const k of ['skyLv', 'carFill', 'duskFlood', 'nightLv', 'nightAeMax', 'nightBloom', 'nightLamps', 'sprayLit', 'ocWB', 'nightSat', 'sunAdapt']) delete sc[k]; return sc; };
  const baseOf = () => JSON.stringify([T().DEFAULTS, Object.fromEntries(Object.entries(SC.DEFAULTS).filter(([k]) => !/^(tun(Car|Wheel)|sat|gDead|gDSize|bd_|sun|glare|phys|px_|cam|ambSky|ambTint|ambNight|ambHue|look)/.test(k)))]);
  const store = () => { try { localStorage.setItem(KEY, JSON.stringify({ base: baseOf(), values: T().values, scene: SC.values })); } catch (e) {} };
  // the values kept from last time, unless the defaults have changed since; how the wheel feels in the hands is a player's
  // own and stays in any case
  function restore() {
    if (!T()) return;
    try {
      const o = JSON.parse(localStorage.getItem(KEY) || 'null');
      if (o && o.values) {
        // (a tunnel value still at an earlier default was never touched: it takes the new default; the diff rows'
        // defaults show the 2026 car's own clutch pack since 2026-12-13, 8 per cent and 45 Nm; the shade's sky colour 2 and its
        // strength 3 since 2026-12-18; one saturation for every circuit and neutral sunlight since 2026-12-22; the cars' paint
        // matched to F1 25 since 2026-12-29)
        const OLD = { tunCarDay: 0.53, physDiffPower: 18, physDiffPre: 0, ambSky: 0.6, ambSkySat: 1, satAll: 2, satGAll: 1, lookWarm: 0.5, sunWB: 5500,
          bd__spec: 2, bd__env: 0.38, bd__rough: -0.4, bd__bright: 1, bd__sun: 1, bd_ferro_bright: 1.5, bd_ferro_sat: 0.55, bd_meridian_spec: 2 };
        const sc = Object.assign({}, o.scene);
        for (const k in OLD) if (sc[k] === OLD[k]) delete sc[k];
        if (open && o.base === baseOf()) {
          T().set(o.values);
          SC.set(sc);
        } else SC.set(Object.fromEntries(SC_SCHEMA.filter(d => sc[d.key] != null && tabOf(SC, d) === 'ffb').map(d => [d.key, sc[d.key]])));
      }
    } catch (e) {}
  }

  // ---- the panel ----
  // Tabs by subject; on Cars a chip per team (and one for all cars) picks whose body values show.
  // A search box finds a value in any tab. The header drags the panel; the minus folds it to its
  // title. Where it stands, its tab and its team stay in this browser.
  const UIKEY = 'slip_tyretune_ui';
  const ui = (() => { try { return Object.assign({ tab: 'cars', scope: '', tyPage: 'rubber', physScope: 'player', x: null, y: null, min: false }, JSON.parse(localStorage.getItem(UIKEY) || '{}')); } catch (e) { return { tab: 'cars', scope: '', tyPage: 'rubber', physScope: 'player', x: null, y: null, min: false }; } })();
  const uiStore = () => { try { localStorage.setItem(UIKEY, JSON.stringify(ui)); } catch (e) {} };
  const TABS = [['cars', 'Cars'], ['physics', 'Physics'], ['ai', 'AI drivers'], ['ffb', 'Force feedback'], ['tyres', 'Tyres'], ['sun', 'Sun'], ['night', 'Night'], ['light', 'Light'], ['road', 'Road'], ['picture', 'Picture'], ['grass', 'Grass']];
  if (!TABS.some(([id]) => id === ui.tab)) ui.tab = 'cars'; // (a tab kept from before that is gone now)
  const tabOf = (A, d) => (A === WP || /^FFB/.test(d.group) ? 'ffb' : A !== SC ? 'tyres' : /^AI drivers/.test(d.group) ? 'ai' : d.phys ? 'physics' : d.bd != null || /^Tunnel/.test(d.group) ? 'cars' : /^Sun/.test(d.group) ? 'sun' : /^Night/.test(d.group) ? 'night' : /^Road/.test(d.group) ? 'road' : /^Grass/.test(d.group) ? 'grass'
    : /^(Saturation|Picture|Lum-sat)/.test(d.group) ? 'picture' : 'light');

  // The Tyres tab, by what you see on the tyre: a page each (the chips), with its preview, where it sits across the
  // tread, how it looks, and what it does to the grip (the physics' own values, shown here as well as on Physics).
  // Each page: id, name, preview pins, a line of help, sections of [title, keys]; 'key|Label' renames a value here.
  // A key the game does not have is skipped, and a tyre value listed nowhere shows under More.
  const TYPAGES = [
    ['rubber', 'Rubber', ['__tyWear'], 'The bare rubber: its colour, shine and how it takes the light.', [
      ['Colour', ['treadNew', 'treadWorn', 'side', 'dust|Sidewall dust, colour added', 'dustNew']],
      ['Shine: tread', ['rough', 'spec', 'envSpec', 'graze', 'sheenK', 'sheenPow']],
      ['Shine: sidewall', ['sideRough', 'specSide', 'envSide', 'roughDust']],
      ['Light on the rubber', ['skyK', 'bounce', 'gndAlb', 'shadeK', 'fillSat']],
      ['Shade and contact', ['foot', 'ao', 'self']],
      ['Wet', ['wetDark', 'wetRough', 'wetFull']]]],
    ['wear', 'Wear', ['__tyWear'], 'The scuffed area that spreads as the tyre is used.', [
      ['Where on the tread', ['wearInner|Inner edge', 'wearOuter|Outer edge', 'wearSoft|Border softness', 'wearSpread|Evenness (0 follows how the tyre is worked, 1 even)', 'wearPatch', 'kWearPatch']],
      ['How much, how soon', ['scrub|Strength', 'scrubK|Shows sooner (higher: sooner)']],
      ['Look', ['wearRough|Rougher by', 'wearSpec', 'wearEnv', 'wearTint', 'scrubCol']],
      ['Torn texture', ['wearBump|Relief', 'kWearTex|Fineness (per turn)', 'wearTexStretch', 'wearTexRough']],
      ['Blotches', ['wearRoughVar', 'kWearRough', 'wearRoughFrom', 'wearRoughVar2', 'kWearRough2', 'wearRoughFrom2', 'wearRoughFade']],
      ['Wear rate (physics)', ['g:WEAR_K|Wear rate (medium tyre)', 'g:WEAR_T|Extra wear per degree too hot (%)', 'g:WEAR_T_LO|Least wear when cold (share of normal)', 's:wearF', 's:wearR']]]],
    ['grain', 'Graining', ['__tyGrain'], 'Rubber torn into small rolls when a cold tyre slides. It clears once the tyre is warm.', [
      ['Where on the tread', ['grainInner|Inner edge', 'grainOuter|Outer edge', 'grainSoft|Border softness', 'grainWhere']],
      ['Look', ['grainDepth', 'grainBump', 'grainRough']],
      ['Grip and build-up (physics)', ['g:GRAIN_LOSS|Grip lost when fully grained (share)', 'g:GRAIN_COLD|Starts this far under the ideal heat (\u00b0C)']]]],
    ['blister', 'Blisters', ['__tyBlister'], 'Craters where an overheated tread boils and bursts. They stay until a tyre change.', [
      ['Where on the tread', ['blisterFollow|Follows the hardest-worked part (0 own band, 1 follows)', 'blisterInner|Inner edge', 'blisterOuter|Outer edge', 'blisterSoft|Border softness']],
      ['Look', ['blisterDark', 'blisterBump', 'blisterRough']],
      ['Grip and build-up (physics)', ['g:BLISTER_LOSS|Grip lost when fully blistered (share)', 'g:BLISTER_HOT|Starts this far over the ideal heat (\u00b0C)', 'g:COOK_K|Lasting grip loss from overheating: how fast', 'g:COOK_MAX|Lasting grip loss from overheating: at most (%)', 'g:COOK_OVER|Overheating counts from this far over (\u00b0C)']]]],
    ['marb', 'Marbles', ['__tyMarb'], 'Slabs of loose rubber picked up off the racing line, stuck to the hot tread.', [
      ['Where on the tread', ['marbFollow|Follows the hardest-worked part (0 own band, 1 follows)', 'marbInner|Inner edge', 'marbOuter|Outer edge', 'marbSoft|Border raggedness', 'marbCover|Share of the band covered']],
      ['Look', ['marbSize|Size of the slabs (x)', 'marbBump|Relief', 'marbDark|Cracks: darkness', 'marbRough|Slab tops: smoother by', 'marbChips|Stone chips']],
      ['Grip and build-up (physics)', ['g:MARB_LOSS|Grip lost when covered (%)', 'g:MARB_PICK|Distance to pick up (m, two thirds covered)', 'g:MARB_SHED|Distance to clean off (m, two thirds gone)']]]],
    ['flat', 'Flat spots', ['__tyFlat'], 'The patch a locked wheel grinds flat.', [
      ['Look', ['flatDark', 'flatRough', 'flatSize', 'flatBump']],
      ['Grip and shake (physics)', ['g:FLAT_GRIP', 'g:FLAT_FZ', 'g:FLAT_VIB', 'g:FLAT_FULL', 'g:FLAT_LOCK', 'g:FLAT_V']]]],
    ['dirt', 'Dirt', ['__tyDust', '__tyTurf'], 'Gravel dust, grass and mud, picked up off the track and shed on the road.', [
      ['Look', ['dirtCover', 'dirtBump', 'dustCol|Gravel dust, colour', 'turfCol|Grass, colour', 'mudCol|Mud, colour']],
      ['Grip and cleaning (physics)', ['g:DIRT_LOSS|Grip lost: gravel dust (%)', 'g:DIRT_GRASS|Grip lost: dry grass (%)', 'g:DIRT_MUD|Grip lost: wet grass or mud (%)', 'g:DIRT_PICK|Distance to get fully dirty (m of grass)', 'g:DIRT_SHED|Distance to clean off (m, two thirds gone)']]]],
    ['marks', 'Markings', ['__tyWear'], 'The painted bands and letters, and what the mould leaves on a new tyre.', [
      ['Paint and lettering', ['paint', 'paintRough', 'paintDust', 'label', 'emboss', 'embossRough', 'artLo', 'artHi']],
      ['Rings at the crease', ['ringN', 'ringFirst', 'ringGap', 'ringWidth', 'ringDepth', 'ringCol', 'ringShade', 'ringRough', 'creaseSoft']],
      ['Centre seam', ['seamOn', 'seamWidth', 'seamBump', 'seamTone', 'seamRough', 'seamFadeFrom', 'seamFadeTo']],
      ['Pinholes', ['holeShare', 'holeSize', 'holeDark']]]],
    ['more', 'More', ['__tyWear'], 'Older effects over the whole stint, most of them off by default, and anything not on another page.', []],
  ];
  const PINS = { __tyWear: 'Wear (0 new, 1 spent)', __tyGrain: 'Graining', __tyBlister: 'Blisters', __tyFlat: 'Flat spot', __tyMarb: 'Marbles', __tyDust: 'Gravel dust', __tyTurf: 'Grass (mud in the wet)' };
  // the map of the tread: what sits where, inner shoulder to outer, drawn from the values and dragged by its edges
  const TYBANDS = [['wear', 'Wear', '#9aa4b0', 'wearInner', 'wearOuter', 'wearSoft', null], ['grain', 'Graining', '#d9a441', 'grainInner', 'grainOuter', 'grainSoft', null],
    ['blister', 'Blisters', '#e5604d', 'blisterInner', 'blisterOuter', 'blisterSoft', 'blisterFollow'], ['marb', 'Marbles', '#5aa9ff', 'marbInner', 'marbOuter', 'marbSoft', 'marbFollow']];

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
  #tytune .tt-pv .tt-row { grid-template-columns: minmax(0,1fr) 112px 58px 16px; }
  #tytune .tt-map { padding: 4px 12px 8px; border-bottom: 1px solid #1e232b; }
  #tytune .tt-map .tt-ends { display: flex; justify-content: space-between; color: var(--mut); font-size: 10px; margin-left: 62px; }
  #tytune .tt-band { display: grid; grid-template-columns: 56px 1fr; gap: 6px; align-items: center; height: 17px; cursor: pointer; }
  #tytune .tt-band b { font-weight: 400; color: var(--mut); font-size: 11px; }
  #tytune .tt-band.tt-act b { color: var(--tx); font-weight: 600; }
  #tytune .tt-band u { position: relative; display: block; height: 11px; background: #0b0d10; border: 1px solid #333b45; border-radius: 3px; overflow: hidden; text-decoration: none; cursor: ew-resize; touch-action: none; }
  #tytune .tt-band u::after { content: ''; position: absolute; left: 50%; top: 0; bottom: 0; width: 1px; background: #4a5461; }
  #tytune .tt-band:not(.tt-act) u { opacity: 0.55; }`;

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
    const file = () => JSON.stringify({ kind: 'slipstream-shader-tuning', version: 3, saved: new Date().toISOString(), values: T().values, scene: SC.values }, null, 2);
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
      f.text().then(t => { const o = JSON.parse(t); T().set(o.values || o); if (o.scene) SC.set(fromOld(o)); store(); refresh(); say('Loaded ' + f.name + '.'); }).catch(() => say('That file could not be read.'));
      pick.value = '';
    };
    head.appendChild(pick);
    btn('Load file', () => pick.click());
    btn('Copy', () => { navigator.clipboard.writeText(file()).then(() => say('Copied the values.'), () => say('Copy was blocked; use Save file.')); });
    const resetB = btn('Reset tab', () => { resetWhere(r => r.tab === ui.tab && (ui.tab !== 'cars' || r.d.bd == null || r.d.bd === ui.scope) && (ui.tab !== 'tyres' || r.sec.page === ui.tyPage)); say((ui.tab === 'tyres' ? 'This page' : 'This tab') + ' is back to its defaults' + (ui.tab === 'cars' ? ' (' + scopeName(ui.scope) + ').' : ui.tab === 'tyres' ? ' (' + TYPAGES.find(p => p[0] === ui.tyPage)[1] + ').' : '.')); }, '', 'On Cars: the team shown; on Tyres: the page shown');
    // (the performance flight recorder, js/perf.js: the last ten minutes of frames, what the game was
    // doing each second, and every spike and its cause, as one file for tools/perflog.py)
    btn('Perf log', () => { if (F1.Perf && F1.Perf.logDownload) F1.Perf.logDownload(say); else say('The recorder is not loaded.'); }, null, 'Save the last ten minutes of performance (frame times, causes of spikes, what the game was doing) as a file');
    btn('Lock', () => { try { localStorage.removeItem(LKEY); } catch (e) {} open = false; toggleOff(); T().set(T().DEFAULTS); SC.set(SC.DEFAULTS); restore(); applyPhys(); }, null, 'Ask for the password again on this device; your values stay saved behind it');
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

    // Tyres: a chip per page, the page's preview (not saved), and the map of the tread
    const tyChips = el('div', 'tt-chips'), tyChipEl = {}, tyPv = el('div', 'tt-pv'), tyHint = el('div', null, ''), tyMap = el('div', 'tt-map'), pinRow = {}, bandEl = {};
    let drawBands = () => {};
    {
      const go = id => { ui.tyPage = id; uiStore(); view(); };
      for (const [id, name] of TYPAGES) { const b = el('button', 'tt-chip', null); b.textContent = name; b.style.paddingLeft = '8px'; b.onclick = () => go(id); tyChips.appendChild(b); tyChipEl[id] = b; }
      tyHint.style.cssText = 'color:#8a939e;margin-bottom:4px'; tyPv.appendChild(tyHint);
      // a slider per thing on the tyre, each with "live": the physics' own value
      for (const key in PINS) {
        const row = el('div', 'tt-row', '<label>Show: ' + PINS[key] + '</label><input type="range" min="0" max="1" step="0.01"><label style="display:flex;gap:3px;align-items:center;overflow:visible"><input type="checkbox">live</label><span></span>');
        const [rg, cb] = row.querySelectorAll('input');
        const sync = () => { G[key] = cb.checked ? null : +rg.value; rg.style.setProperty('--p', (+rg.value * 100) + '%'); };
        cb.checked = G[key] == null; rg.value = G[key] != null ? G[key] : 0; sync();
        rg.oninput = () => { cb.checked = false; sync(); }; cb.onchange = sync;
        row.live = () => { cb.checked = true; sync(); };
        tyPv.appendChild(row); pinRow[key] = row;
      }
      const cr = el('div', 'tt-bar'); cr.style.marginTop = '6px';
      const lab = el('span', null, 'Compound:'); lab.style.cssText = 'color:#aeb6bf;align-self:center;margin-right:2px'; cr.appendChild(lab);
      for (const [id, name] of [['S', 'Soft'], ['M', 'Medium'], ['H', 'Hard']]) {
        const b = el('button', null, null); b.textContent = name;
        b.onclick = () => { for (const m of (F1.R3 && F1.R3.carModels ? F1.R3.carModels.values() : [])) { const u = m.userData.body && m.userData.body.userData; if (u && u.tyComp) u.tyComp.value.copy(T().compColor(id)); } say(name + ' markings on every car (until a pit stop changes them).'); };
        cr.appendChild(b);
      }
      const all = el('button', null, 'All live'); all.title = 'Every preview off: the tyres show what the race has done to them'; all.style.marginLeft = 'auto';
      all.onclick = () => { for (const k in pinRow) pinRow[k].live(); }; cr.appendChild(all);
      tyPv.append(cr);
      const V = () => T().values, DF = T().DEFAULTS, has = B => DF[B[3]] != null && DF[B[4]] != null, X = v => (v + 1) * 50;
      tyMap.appendChild(el('div', 'tt-ends', '<span>inner shoulder</span><span>middle</span><span>outer shoulder</span>'));
      for (const B of TYBANDS.filter(has)) {
        const d = el('div', 'tt-band', '<b>' + B[1] + '</b><u></u>'), u = d.querySelector('u');
        d.title = 'Drag an edge of the bar to move it, or its middle to move the whole band'; bandEl[B[0]] = { d, u, B };
        d.querySelector('b').onclick = () => go(B[0]);
        u.addEventListener('pointerdown', e => {
          if (ui.tyPage !== B[0]) go(B[0]);
          const bx = u.getBoundingClientRect(), at = ev => Math.max(-1, Math.min(1, (ev.clientX - bx.left) / bx.width * 2 - 1)), x0 = at(e), i0 = +V()[B[3]], o0 = +V()[B[4]];
          const mid = x0 > i0 + 0.15 && x0 < o0 - 0.15, inner = !mid && Math.abs(x0 - i0) <= Math.abs(x0 - o0), R2 = v => Math.round(v * 100) / 100;
          const mv = ev => {
            const x = at(ev), o = {};
            if (mid) { const k = Math.max(-1 - i0, Math.min(1 - o0, x - x0)); o[B[3]] = R2(i0 + k); o[B[4]] = R2(o0 + k); }
            else if (inner) o[B[3]] = R2(Math.min(x, o0)); else o[B[4]] = R2(Math.max(x, i0));
            T().set(o); store(); for (const r of rows) if (o[r.d.key] != null) r.show(); counts();
          };
          const up = () => { removeEventListener('pointermove', mv); removeEventListener('pointerup', up); };
          addEventListener('pointermove', mv); addEventListener('pointerup', up); if (!mid) mv(e); e.preventDefault();
        });
        tyMap.appendChild(d);
      }
      drawBands = () => {
        for (const id in bandEl) {
          const { u, B } = bandEl[id], v = V(), i = +v[B[3]], o = +v[B[4]], sf = DF[B[5]] != null ? +v[B[5]] : 0.1, f = B[6] && DF[B[6]] != null ? +v[B[6]] : 0, c = B[2];
          const band = 'linear-gradient(90deg, transparent ' + X(i - sf) + '%, ' + c + ' ' + X(i) + '%, ' + c + ' ' + X(o) + '%, transparent ' + X(o + sf) + '%)';
          u.style.backgroundImage = f > 0.5 ? 'repeating-linear-gradient(115deg, ' + c + ' 0 3px, transparent 3px 8px)' : band;
          u.title = f > 0.5 ? 'Follows the part of the tread worked hardest' : '';
        }
      };
      pane.tyres.append(tyChips, tyPv, tyMap);
    }

    pane.ai.appendChild(el('div', 'tt-note', 'Works at once, in the race you are in. Multiplayer races always use the normal values.'));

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
    // Force feedback tab header: the wheel and its connection, a live meter of the force played (red when the peaks
    // are rounded off), Connect and Test direction. The rows below: the wheel's own settings (kept with the wheel,
    // as in Settings > Wheel), then the steering weight's physics (the car's, saved with the rest).
    {
      const pv = el('div', 'tt-pv'), st = el('div', null, ''), bar = el('div', 'tt-bar');
      st.style.cssText = 'color:#8a939e';
      const mtr = el('div', null, '<i></i><b></b>'); mtr.style.cssText = 'position:relative;height:12px;margin:8px 0 2px;background:#232a33;border:1px solid #3a434e;border-radius:4px;overflow:hidden';
      const [mi, mb] = mtr.querySelectorAll('i,b');
      mi.style.cssText = 'position:absolute;top:0;bottom:0;left:50%;width:1px;background:#8a939e';
      mb.style.cssText = 'position:absolute;top:1px;bottom:1px;left:50%;width:0;background:#3d8bff;border-radius:2px';
      const cap = el('div', null, ''); cap.style.cssText = 'color:#8a939e;font-size:11px';
      const bC = el('button', null, 'Connect force feedback'), bT = el('button', null, 'Test direction (pulls right first)');
      bC.onclick = async () => { const W = F1.Wheel; if (!W || !W.hidOK || !W.hidOK()) { say('Force feedback needs Chrome or Edge on a computer'); return; } bC.textContent = 'Choose the wheel in the browser prompt'; const ok = await W.connect(); const p = wProf(); if (ok && p && p.rot && p.hw) W.setRange(Math.min(p.rot, p.hw)); bC.textContent = 'Connect force feedback'; tick(); };
      bT.onclick = () => { const p = wProf(); if (!F1.FFB || !p || !F1.FFB.testDirection(p)) say('Connect the force feedback first'); };
      bar.append(bC, bT);
      const note = el('div', null, 'Wheel values are kept with the wheel (the same as Settings > Wheel). In a race, drive and watch the meter: aim for the strongest corners just touching the right end. MOZA and other direct drive bases: turn the centring spring off in the wheel\u2019s own software.');
      note.style.cssText = 'color:#8a939e;margin-top:6px';
      pv.append(st, mtr, cap, bar, note); pane.ffb.appendChild(pv);
      let peak = 0;
      const tick = () => {
        if (!panel || !panel.isConnected || panel.style.display === 'none' || ui.tab !== 'ffb') return;
        const W = F1.Wheel, FS = F1.FFB && F1.FFB.S, dv = W && W.find ? (() => { try { return W.find(W.pads()); } catch (e) { return null; } })() : null;
        st.textContent = (dv ? 'Wheel: ' + dv.name : 'No wheel found (turn it or press a pedal so the browser reports it); values changed now are not kept') + '  \u2022  ' + (F1.FFB ? F1.FFB.status().toLowerCase() : 'force feedback unavailable');
        const out = FS ? +FS.out || 0 : 0; peak = Math.max(Math.abs(out), peak * 0.97);
        const w = Math.min(50, Math.abs(out) * 50);
        mb.style.left = (out >= 0 ? 50 : 50 - w) + '%'; mb.style.width = w + '%'; mb.style.background = FS && FS.clip ? '#e5484d' : '#3d8bff';
        cap.textContent = 'Force now ' + Math.round(out * 100) + '%  \u2022  recent peak ' + Math.round(peak * 100) + '%' + (FS && FS.clip ? '  \u2022  ROUNDING OFF: lower the strength or raise the full-force torque' : '');
      };
      setInterval(tick, 100);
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
    const secOf = new Map(), twins = new Map();
    // (the tyres' values in the order of their pages; a physics value named there shows on both tabs)
    const byKey = new Map(T().SCHEMA.map(x => [x.key, [T(), x]])); for (const x of SC_SCHEMA) if (x.pk) byKey.set(x.pk, [SC, x]);
    const placed = new Set(), tyRows = [];
    for (const [page, , , , ss] of TYPAGES) for (const [title, keys] of ss) for (const k of keys) {
      const [key, name] = k.split('|'), f = byKey.get(key); if (!f) continue;
      placed.add(f[1]); tyRows.push([f[0], f[1], { page, title, name }]);
    }
    for (const x of T().SCHEMA) if (!placed.has(x)) tyRows.push([T(), x, { page: 'more', title: x.group }]);
    for (const [A, d, at] of WP_SCHEMA.map(x => [WP, x]).concat(SC_SCHEMA.map(x => [SC, x]), tyRows)) {
      const tab = at ? 'tyres' : tabOf(A, d), skey = at ? 'tyres|' + at.page + '|' + at.title : tab + '|' + (d.bd != null ? 'body' : d.group) + '|' + (d.bd != null ? d.bd : '');
      let sec = secOf.get(skey);
      if (!sec) {
        const name = d.group.replace(/^AI drivers: ./, m => m.slice(-1).toUpperCase()); // (the tab says whose they are)
        const det = el('details', null, `<summary>${at ? at.title : d.bd != null ? 'Body shading' : name}<em></em></summary><div class="tt-rows"></div>`); det.open = at ? true : !/^Physics\+/.test(d.group); // (the full physics list starts folded)
        sec = { det, rows: det.querySelector('.tt-rows'), cnt: det.querySelector('em'), tab, bd: d.bd, page: at && at.page, items: [] };
        secOf.set(skey, sec); secs.push(sec); pane[tab].appendChild(det);
      }
      const row = el('div', 'tt-row' + (d.type === 'c' ? ' tt-c' : ''));
      const lab = el('label', null, null); lab.textContent = at && at.name || d.label; lab.title = (d.tip ? d.label + '\n\n' + d.tip + '\n\n' : d.label + '  ') + '[' + d.key + ']  default ' + d.def + ' (double-click to reset)'; if (d.tip) row.title = lab.title;
      const rs = el('span', 'tt-rs', '&#8634;'); rs.title = 'Back to ' + d.def;
      const r = { A, d, tab, row, sec, twin: !!(at && A === SC), text: (d.label + ' ' + d.group + ' ' + d.key + (at ? ' ' + at.title + ' ' + (at.name || '') : '')).toLowerCase() };
      if (!twins.has(d)) twins.set(d, []); twins.get(d).push(r);
      const put = v => { A.set({ [d.key]: v }); store(); for (const x of twins.get(d)) x.show(); counts(); };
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
      const tc = {}, sc = new Map(), bc = {}, pc = {};
      for (const r of rows) if (r.isChg()) { tc[r.tab] = (tc[r.tab] || 0) + 1; sc.set(r.sec, (sc.get(r.sec) || 0) + 1); if (r.d.bd != null) bc[r.d.bd] = 1; if (r.sec.page) pc[r.sec.page] = 1; }
      for (const [id] of TABS) tabEl[id].querySelector('i').textContent = tc[id] ? '●' + tc[id] : '';
      for (const s of secs) s.cnt.textContent = sc.get(s) ? sc.get(s) + ' changed' : '';
      for (const id in chipEl) chipEl[id].classList.toggle('tt-chg', !!bc[id]);
      for (const id in tyChipEl) tyChipEl[id].classList.toggle('tt-chg', !!pc[id]);
      drawBands();
    }
    // what shows: the tab (on Cars, the team picked), or every match of the search
    function view() {
      const q = search.value.trim().toLowerCase();
      for (const [id] of TABS) tabEl[id].classList.toggle('tt-act', !q && ui.tab === id);
      for (const id in chipEl) chipEl[id].classList.toggle('tt-act', ui.scope === id);
      scopeRow.querySelector('span').textContent = ui.scope ? scopeName(ui.scope) + ': on top of All cars' : 'All cars: every team';
      let any = false;
      for (const [id] of TABS) pane[id].style.display = q || ui.tab === id ? '' : 'none';
      chips.style.display = scopeRow.style.display = tyChips.style.display = q ? 'none' : '';
      { const pg = TYPAGES.find(p => p[0] === ui.tyPage) || TYPAGES[0]; ui.tyPage = pg[0];
        for (const id in tyChipEl) tyChipEl[id].classList.toggle('tt-act', id === pg[0]);
        for (const k in pinRow) pinRow[k].style.display = pg[2].includes(k) ? '' : 'none';
        for (const id in bandEl) bandEl[id].d.classList.toggle('tt-act', id === pg[0]);
        tyHint.textContent = pg[3]; resetB.textContent = ui.tab === 'tyres' ? 'Reset page' : 'Reset tab'; tyMap.style.display = !q && bandEl[pg[0]] ? '' : 'none'; }
      for (const p of [pane.tyres, pane.sun, pane.night, pane.physics]) p.querySelector('.tt-pv').style.display = q ? 'none' : '';
      for (const s of secs) {
        let n = 0;
        for (const r of s.items) { const ok = !q || (!r.twin && r.text.includes(q)); r.row.style.display = ok ? '' : 'none'; n += ok; }
        const on = q ? n > 0 : s.page ? s.page === ui.tyPage : s.bd == null || s.bd === ui.scope;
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
  function toggleOff() { if (panel) panel.style.display = 'none'; }
  function toggle() {
    if (!T()) return;
    if (!open) { askKey(); return; }
    if (!panel) build(); else panel.style.display = panel.style.display === 'none' ? '' : 'none';
    refresh();
  }

  G.addEventListener('keydown', e => { if (e.code === 'F7' && !e.repeat) { e.preventDefault(); toggle(); } });
  // (the post stack's occlusion strength is also set from the game's own Occlusion strength setting
  // each time the quality is applied: the panel's value is applied after that, so it stands)
  // (Settings > Occlusion strength is a share of the panel's: its default, 85 per cent, is the panel's own value)
  let aoSetK = 1; const aoSet = q => (aoSetK = q && q.aoK != null ? q.aoK / 0.85 : aoSetK);
  { const P = F1.R3Post; if (P && P.setQuality) { const sq = P.setQuality; P.setQuality = function (q) { const r = sq.apply(this, arguments); if (P.Q) P.Q.aoK = SC.values.ssao * aoSet(q); return r; }; } }
  SC.set(SC.DEFAULTS); // (defaults applied: the post stack's and the shade's values live outside this file)
  restore();
  applyPhys();
  if (!open) (async () => { try { const k = localStorage.getItem(LKEY); if (k && await fits(unb64(k))) unlocked(); } catch (e) {} })();
  F1.TyreTune = { toggle, restore, applyBody, applyPhys, sc: SC.values, set: o => SC.set(o) }; // (set: as the F7 panel does, for scripts and tests)
})(window);
