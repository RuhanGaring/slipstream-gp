// The keyboard: which keys are held, and what a key does. Gamepad (js/pads.js), wheel and touch buttons (js/touch.js) come
// through here too, as the key they stand for.
(function (G) {
  'use strict';
  const F1 = G.F1, HUD = F1.HUD, UIm = F1.UI, Audio = F1.Audio, Car = F1.Car;

  const ARROWS = ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'];
  const PAGE_KEYS = new Set([...ARROWS, 'Space', 'Tab', 'Backspace']); // (they would scroll the page or leave it)
  const REPEATING = new Set([...ARROWS, 'KeyW', 'KeyS', 'KeyA', 'KeyD']); // (held down they go on through a menu)
  const CONFIRM = new Set(['Enter', 'NumpadEnter', 'Backspace', 'Space']); // (ends a flashback)
  // the player's own angle for each camera, held keys for a smooth move, kept between races
  const CAM_KEYS = new Set(['Equal', 'Minus', 'NumpadAdd', 'NumpadSubtract', 'BracketLeft', 'BracketRight']);
  const CAM_TILT = 0.35, CAM_TURN = 0.5, CAM_TILT_MOST = 0.7, CAM_TURN_MOST = 1.2; // (radians a second, and at most)
  const STUCK_S = 1.5;
  const MESSAGE_S = 1.2;

  class Keyboard {
    // map: js/keymap.js. rewind: js/rewind.js. act: what else in the game a key can do (js/game.js)
    constructor(Game, map, rewind, act) {
      this.game = Game;
      this.map = map;
      this.rewind = rewind;
      this.act = act;
      this.keys = new Set();
      // A key held since the drive says nothing to a menu that opens over it: it would move off the item in focus.
      this.heldFromDrive = new Set();
      this.camera = 'chase'; // (the one the camera keys move)
      this.camMoved = false;
      this.raceKeys = this.makeRaceKeys();
      window.addEventListener('keydown', e => this.down(e));
      window.addEventListener('keyup', e => this.up(e));
      window.addEventListener('blur', () => this.away());
    }

    get driving() {
      return this.game.state === 'race' && !this.game.paused;
    }

    held(a, b) {
      return this.keys.has(a) || this.keys.has(b);
    }

    // 1, -1 or 0: which of two opposite pairs of keys is held
    axis(plus, plus2, minus, minus2) {
      return (this.held(plus, plus2) ? 1 : 0) - (this.held(minus, minus2) ? 1 : 0);
    }

    // ---------- the page's events ----------
    down(e) {
      const Game = this.game, { target } = e;
      if (target && target.tagName === 'INPUT' && target.type !== 'range') return; // typing a name or a seed
      if (PAGE_KEYS.has(e.code)) e.preventDefault();
      if (Game.capture) {
        e.preventDefault();
        if (!e.repeat) this.captured(e.code);
        return;
      }
      // (Enter belongs to the item in focus, not also to a button the mouse pressed last)
      const onButton = /^(Enter|NumpadEnter)$/.test(e.code) && target && target.tagName === 'BUTTON';
      if (onButton && UIm.UI.cur && target.closest('#screens')) e.preventDefault();
      this.act.device(false);
      if (this.stillHeld(e) || (e.repeat && !REPEATING.has(e.code))) return;
      const code = this.meaning(e.code);
      this.keys.add(code);
      if (F1.Viewer) F1.Viewer.keyDown(code);
      Audio.init();
      this.press(code);
    }

    up(e) {
      this.keys.delete(e.code);
      this.keys.delete(this.map.translate(e.code));
      if (F1.Viewer) F1.Viewer.keyUp(e.code);
      if (!this.camMoved || !CAM_KEYS.has(e.code)) return;
      this.camMoved = false;
      this.game.saveSettings();
    }

    // the page lost the focus
    away() {
      const Game = this.game;
      this.keys.clear();
      if (!this.driving) return;
      if (Game.net) Game.net.away(true);
      else this.act.pause();
    }

    // the mapping screen waited for this key
    captured(code) {
      const take = this.game.capture;
      this.game.capture = null;
      take(code);
    }

    stillHeld(e) {
      if (this.driving) this.heldFromDrive.add(e.code);
      else if (!e.repeat) this.heldFromDrive.delete(e.code);
      else return this.heldFromDrive.has(e.code);
      return false;
    }

    // (the mapping applies while driving: not in menus, replays or the flashback's own keys)
    meaning(code) {
      const { game, map } = this, flashback = game.state === 'rewind' && code === map.binds.flash;
      return (this.driving && !game.spectate) || flashback ? map.translate(code) : code;
    }

    // ---------- what a key does ----------
    press(code) {
      const Game = this.game;
      if (Game.lost) { // (the notice that the graphics card reset)
        if (code === 'Enter' || code === 'Space') Game.lost();
        return;
      }
      if (code === 'F9') this.act.report();
      else if (code === 'Backslash' && Game.state === 'race' && Game.settings.camAdj) this.resetCamera();
      else if (code === 'KeyM') this.mute();
      else if (Game.state === 'replay') this.viewerKey(code, code === 'Escape' || code === 'Backspace', this.act.exitReplay);
      else if (this.driving) this.driveKey(code);
      else if (Game.state === 'rewind') this.rewindKey(code);
      else if (Game.state !== 'loading' && UIm.UI.cur) UIm.key(code);
    }

    resetCamera() {
      delete this.game.settings.camAdj[this.camera];
      this.game.saveSettings();
    }

    mute() {
      const Game = this.game;
      Game.muted = !Game.muted;
      Audio.setVolumes({ master: Game.muted ? 0 : Game.settings.master });
    }

    // watching: one key leaves, everything else is the viewer's
    viewerKey(code, leaves, leave) {
      if (leaves) leave();
      else F1.Viewer.key(code);
    }

    rewindKey(code) {
      if (code === 'Escape') this.rewind.end(false);
      else if (CONFIRM.has(code)) this.rewind.end(true);
    }

    driveKey(code) {
      const Game = this.game;
      // (a multiplayer race's own keys first: js/netplay.js)
      if (Game.net && Game.net.key && Game.net.key(code)) return;
      // spectating: the viewer has the keys; Esc pauses as in a race
      if (Game.spectate) this.viewerKey(code, code === 'Escape', this.act.pause);
      else if (this.raceKeys.has(code)) this.raceKeys.get(code)(Game.race, Game.race.player);
      else if (Game.pitMenu) Game.tyres.key(code);
    }

    makeRaceKeys() {
      const { act } = this, up = (race, p) => this.shift(race, p, 1), down = (race, p) => this.shift(race, p, -1);
      return new Map([
        ['Escape', act.pause],
        ['KeyP', race => this.pitStrategy(race)],
        ['KeyT', () => HUD.toggleTower()],
        ['Backspace', () => this.rewind.start()],
        ['KeyC', act.nextCamera],
        ['KeyZ', act.nextZoom],
        ['KeyH', () => this.toggleHud()],
        ['KeyR', (race, p) => this.recover(race, p)],
        ['KeyE', up],
        ['ShiftLeft', up],
        ['KeyQ', down],
        ['ControlLeft', down],
        ['KeyX', (race, p) => this.nextEnergyMode(race, p)]
      ]);
    }

    pitStrategy(race) {
      if (!race.sim) this.act.pause();
      else if (race.mode !== 'tt') this.game.tyres.pitKey();
    }

    toggleHud() {
      const Game = this.game;
      Game.hudOn = !Game.hudOn;
      document.getElementById('hud').classList.toggle('off', !Game.hudOn);
    }

    // (a simulation race gives the reset to a car that is stuck; the time it cost is the penalty)
    recover(race, p) {
      const allowed = race.mode !== 'sim' || (p.stuckT || 0) > STUCK_S;
      if (!allowed || !race.green || p.finished || p.inPit || p.retired) return;
      if (!this.act.simAct('recover', p)) race.recover(p);
      p.stuckT = 0;
    }

    shift(race, p, by) {
      if (!race.sim || p.assist.autoGear || !race.green) return;
      if (!this.act.simAct('shift', p, by)) Car.shift(p, by);
    }

    // energy mode: balanced, hotlap (spend it all), charge (harvest for later)
    nextEnergyMode(race, p) {
      if (!race.sim || p.fullBattery || p.finished || p.retired) return;
      const modes = Car.ERS_MODES, mode = ((p.ersMode || 0) + 1) % modes.length;
      p.ersMode = mode;
      this.act.simAct('set', p, ['ersMode'], mode);
      HUD.message('ENERGY  ' + modes[mode].name, '', '', MESSAGE_S);
    }

    // ---------- the camera's angle, each frame ----------
    moveCamera(camera, dt) {
      this.camera = camera;
      if (!this.driving) return;
      const tilt = this.axis('Equal', 'NumpadAdd', 'Minus', 'NumpadSubtract');
      const turn = (this.keys.has('BracketRight') ? 1 : 0) - (this.keys.has('BracketLeft') ? 1 : 0);
      if (!tilt && !turn) return;
      const { settings } = this.game, all = settings.camAdj || (settings.camAdj = {}), at = all[camera] || (all[camera] = { p: 0, y: 0 });
      at.p = Math.max(-CAM_TILT_MOST, Math.min(CAM_TILT_MOST, at.p + tilt * CAM_TILT * dt));
      at.y = Math.max(-CAM_TURN_MOST, Math.min(CAM_TURN_MOST, at.y + turn * CAM_TURN * dt));
      this.camMoved = true;
    }
  }

  F1.Keyboard = Keyboard;
})(typeof window !== 'undefined' ? window : globalThis);
