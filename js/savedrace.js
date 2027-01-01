// A race saved as a file (js/replay.js saveRace) watched again: reads the file, and sets the race up that it is
// played on, with the same cars on the same circuit. The playing itself is the replay's (js/replay.js, js/viewer.js).
(function (G) {
  'use strict';
  const F1 = G.F1;

  const MAX_BYTES = 200e6, MAX_CARS = 30, MIN_SECONDS = 2;
  const MODES = ['sim', 'arcade', 'tt'], SKIES = ['dry', 'sunny', 'cloudy', 'rain', 'mixed'], WET = ['rain', 'mixed'];
  const RAIN = 2, IS_RAIN = 0.08; // where the rain is in a race sample (js/replay.js), and from how much on it rains
  const isNum = (v, lo, hi) => typeof v === 'number' && v >= lo && v <= hi;

  // (an error the player reads)
  const no = text => new Error(text);
  const NOT_ONE = 'This is not a race saved by this game. Choose a file whose name begins with slipstream-race.';

  // the numbers of a file: 32-bit floats as base64
  function floats(text, count) {
    if (typeof text !== 'string') throw no(NOT_ONE);
    const raw = atob(text), bytes = new Uint8Array(raw.length);
    for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
    if (bytes.length !== count * 4) throw no('This file is damaged or not complete.');
    const out = new Float32Array(bytes.buffer);
    if (!out.every(Number.isFinite)) throw no('This file is damaged or not complete.');
    return out;
  }

  // where the circuit is not on this computer: what to do about it
  function needsTrack(d) {
    const name = String(d.trackName || d.track).slice(0, 60);
    return no(d.track.startsWith('ac-')
      ? `This race was driven on ${name}, a track that was imported. Import it on this computer first, then choose the file again.`
      : `This race was driven on ${name}, which this version of the game does not have.`);
  }

  // The seats of the saved cars in the field as the game has it now (js/race.js cfg.cast): by the driver, and for one
  // who is not there any more, or a person from a multiplayer race, by the team and then any seat still free.
  function seats(cars) {
    const all = F1.Data.TEAMS.flatMap(team => team.drivers.map(d => ({ code: d[2], team: team.name })));
    const free = new Set(all.keys()), out = cars.map(() => -1);
    const sit = same => cars.forEach((c, i) => {
      if (out[i] >= 0) return;
      const seat = [...free].find(k => same(all[k], c));
      if (seat == null) return;
      out[i] = seat;
      free.delete(seat);
    });
    sit((s, c) => s.code === c.code);
    sit((s, c) => s.team === c.team);
    sit(() => true);
    return out;
  }

  function parse(text) {
    let d;
    try { d = JSON.parse(text); } catch (e) { throw no(NOT_ONE); }
    const { NF, NR, HZ } = F1.Replay;
    const ours = d && d.v === 1 && typeof d.track === 'string' && Array.isArray(d.cars) && MODES.includes(d.mode);
    if (!ours) throw no(NOT_ONE);
    if (d.nf !== NF || d.nr !== NR) throw no('This race was saved by another version of the game, which this one cannot play.');
    const n = d.cars.length, size = F1.Data.TEAMS.length * 2;
    if (!Number.isInteger(d.frames) || d.frames < HZ * MIN_SECONDS) throw no('There is too little in this file to watch.');
    if (!n || n > Math.min(MAX_CARS, size)) throw no('There are more cars in this race than the game has.');
    const A = floats(d.samples, d.frames * n * NF), R = floats(d.race_samples, d.frames * NR);
    if (!F1.Tracks.byId(d.track)) throw needsTrack(d);
    const events = (Array.isArray(d.events) ? d.events : []).filter(e => e && isNum(e.t, 0, 1e6) && /^[a-z]+$/.test(e.type));
    const seatOf = id => (Number.isInteger(id) && id >= 0 && id < n ? id : null);
    return {
      track: d.track, mode: d.mode, laps: isNum(d.laps, 1, 9999) ? d.laps : 1, frames: d.frames, A, R,
      events: events.map(e => ({ t: e.t, type: e.type, car: seatOf(e.car), other: seatOf(e.other), label: String(e.label).slice(0, 80) })),
      cast: seats(d.cars), me: Math.max(0, d.cars.findIndex(c => c.player)), scene: d.scene || null,
    };
  }

  async function read(file) {
    if (file.size > MAX_BYTES) throw no(NOT_ONE);
    return parse(await file.text());
  }

  // The sky, the rain and the hour of the race. Files from before 2027-01-02 do not say: theirs is as the race setup has it
  // now, with rain only if it rained.
  function sceneFor(cfg, s) {
    const { weather, cloud, rainLv, tod } = s.scene || {};
    if (SKIES.includes(weather)) {
      cfg.weather = weather;
      cfg.cloud = isNum(cloud, 0, 1) ? cloud : null;
      if (isNum(rainLv, 0, 1)) cfg.rainLv = rainLv;
      if (tod === 'track' || isNum(tod, 0, 24)) cfg.tod = tod;
      return;
    }
    let most = 0;
    for (let i = RAIN; i < s.R.length; i += F1.Replay.NR) most = Math.max(most, s.R[i]);
    if (most > IS_RAIN) Object.assign(cfg, { weather: 'rain', cloud: null, rainLv: most });
    else if (WET.includes(cfg.weather)) Object.assign(cfg, { weather: 'dry', cloud: null });
  }

  // the settings cfg of a race turned into those of the saved one
  function setUp(cfg, s) {
    const seat = s.cast[s.me];
    Object.assign(cfg, { cast: s.cast, team: seat >> 1, driver: seat & 1, field: s.cast.length, laps: s.laps });
    Object.assign(cfg, { noGhost: true, flying: false });
    sceneFor(cfg, s);
  }

  F1.SavedRace = { read, parse, setUp };
})(typeof window !== 'undefined' ? window : globalThis);
