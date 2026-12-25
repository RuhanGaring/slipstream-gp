// Gamepad and racing wheel, read once a frame: their buttons become keys (js/keyboard.js), their sticks and pedals the
// numbers that js/controls.js steers by.
(function (G) {
  'use strict';
  const F1 = G.F1, HUD = F1.HUD, UIm = F1.UI;

  const DOWN = 0.5; // (a button counts as pressed from here)
  const STICK_FAR = 0.6; // (the left stick as an arrow key)
  const STICK_WAIT_MS = 340, STICK_REPEAT_MS = 120;
  const DEAD_ZONE = 0.08; // (the default)
  const PEDAL_USED = 0.05;
  const RUMBLE_EVERY_MS = 60, RUMBLE_MS = 90, RUMBLE_LEAST = 0.02;
  const HINT_EVERY_MS = 20000;

  // A gamepad's buttons by the browser's standard numbers
  const A = 0, B = 1, X = 2, Y = 3, LB = 4, RB = 5, LT = 6, RT = 7, VIEW = 8, START = 9, UP = 12, DN = 13, LEFT = 14, RIGHT = 15;
  // what they are where, in the order they are looked at
  const ARROWS = [[UP, 'ArrowUp'], [DN, 'ArrowDown'], [LEFT, 'ArrowLeft'], [RIGHT, 'ArrowRight']];
  const WATCH_KEYS = [
    [A, 'Space'], [B, 'Escape'], [LEFT, 'ArrowLeft'], [RIGHT, 'ArrowRight'], [UP, 'ArrowUp'], [DN, 'ArrowDown'], [LB, 'KeyJ'],
    [RB, 'KeyL'], [Y, 'KeyC'], [START, 'Escape']
  ];
  const DRIVE_KEYS = [[RB, 'KeyE'], [LB, 'KeyQ'], [Y, 'KeyP'], [UP, 'KeyX'], [VIEW, 'Backspace'], [X, 'KeyR'], [B, 'KeyC']];
  const PIT_KEYS = [[LEFT, 'ArrowLeft'], [RIGHT, 'ArrowRight'], [A, 'Enter']];
  // (the bumpers turn the menus' tabs; X, Y and View are what the screen says they are: js/ui.js, a screen's pad)
  const MENU_KEYS = [[LB, 'KeyQ'], [RB, 'KeyE'], [X, 'PadX'], [Y, 'PadY'], [VIEW, 'PadView']];

  // and a wheel's, by the names they are mapped to (js/wheel.js)
  const WHEEL_DRIVE_KEYS = [
    ['gearUp', 'KeyE'], ['gearDown', 'KeyQ'], ['pit', 'KeyP'], ['ersMode', 'KeyX'], ['message', 'KeyB']
  ];
  const WHEEL_PICK_KEYS = [['menuLeft', 'ArrowLeft'], ['menuRight', 'ArrowRight'], ['menuOk', 'Enter']];
  const WHEEL_VIEW_KEYS = [['camera', 'KeyC'], ['reset', 'KeyR']];
  const WHEEL_MENU_KEYS = [
    ['menuUp', 'ArrowUp'], ['menuDown', 'ArrowDown'], ['menuLeft', 'ArrowLeft'], ['menuRight', 'ArrowRight'], ['menuOk', 'Enter'],
    ['menuBack', 'Escape']
  ];

  // The F7 panel's password form (js/r3-tyretune.js): a pad or a wheel cannot type, so their way back closes it and
  // nothing reaches what is behind.
  const passwordForm = () => document.getElementById('ttlock');
  const closeForm = form => form.querySelector('button[type=button]').click();

  const anyDown = gp => gp.buttons.some(b => b.value > DOWN);

  // the arrow key a gamepad's left stick stands for
  function stickDir(gp) {
    const x = gp.axes[0] || 0, y = gp.axes[1] || 0;
    if (Math.abs(y) > STICK_FAR) return y < 0 ? 'ArrowUp' : 'ArrowDown';
    if (Math.abs(x) > STICK_FAR) return x < 0 ? 'ArrowLeft' : 'ArrowRight';
    return null;
  }

  class Pads {
    // keyboard: js/keyboard.js. act: { pause, device, shake } (js/game.js; shake: how much the camera shakes, 0 to 1)
    constructor(Game, keyboard, act) {
      this.game = Game;
      this.keyboard = keyboard;
      this.act = act;
      this.before = []; // (the buttons in the last frame)
      this.at = null; // (the gamepad in use, by its index)
      this.known = false; // (there was one already)
      this.stick = { dir: null, t: 0 };
      this.rumbled = 0;
      this.hinted = 0;
      window.addEventListener('gamepaddisconnected', e => this.unplugged(e.gamepad ? e.gamepad.index : -1));
    }

    get driving() {
      return this.keyboard.driving;
    }

    // the pad or wheel being driven with is unplugged: the race waits (a multiplayer race cannot), and the prompts are the keyboard's
    unplugged(index) {
      const Game = this.game, dev = Game.wheelDev;
      const wheel = Game.inputSrc === 'wheel' && dev && dev.gp && dev.gp.index === index, pad = Game.usingPad && this.at === index;
      if (this.at === index) this.forget();
      if (pad) this.act.device(false);
      if ((pad || wheel) && this.driving && !Game.spectate && !Game.net) this.act.pause();
    }

    forget() {
      this.at = null;
      this.before = [];
      this.stick.dir = null;
    }

    // ---------- gamepad (a racing wheel is read separately, in pollWheel) ----------
    poll() {
      const gp = this.find();
      if (!gp) {
        this.forget();
        return null;
      }
      if (gp.index !== this.at) {
        // (one plugged in again wakes with a press that is meant for nothing else)
        this.before = this.known && this.at == null ? gp.buttons.map(b => b.value) : [];
        this.at = gp.index;
        this.known = true;
      }
      const Game = this.game, out = this.read(gp);
      if (this.isUsed(gp, out)) this.act.device(true);
      Game.padBack = !!gp.buttons[VIEW] && gp.buttons[VIEW].value > DOWN;
      const watching = Game.state === 'replay' || (this.driving && Game.spectate), form = passwordForm();
      this.pollStick(gp, watching, form);
      this.pollButtons(gp, watching, form, out);
      this.before = gp.buttons.map(b => b.value);
      return out;
    }

    // Of several gamepads the one in use: the one whose button went down last. Some headsets and drivers show up as a pad too
    find() {
      const { Wheel } = F1, pads = Wheel ? Wheel.pads() : Array.from(navigator.getGamepads ? navigator.getGamepads() : []).filter(Boolean);
      const wheel = this.game.wheelDev = Wheel ? Wheel.find(pads) : null;
      // with a wheel connected, only a real gamepad counts as one (not separate pedals, a shifter or
      // a second interface of the wheel base)
      const all = !wheel ? pads
        : pads.filter(gp => gp !== wheel.gp && gp.mapping === 'standard' && !Wheel.isWheel(gp, Wheel.cfgOf()));
      const was = all.find(gp => gp.index === this.at), pressed = all.find(anyDown);
      if (was && (anyDown(was) || !pressed)) return was;
      return pressed || was || all.find(gp => gp.mapping === 'standard') || all[0];
    }

    // Settings > Gamepad: deadzone, curve (above 1 is gentler round the centre) and sensitivity
    read(gp) {
      const st = this.game.settings, x = gp.axes[0] || 0, dead = st.padDead == null ? DEAD_ZONE : st.padDead;
      const far = Math.abs(x) > dead ? (Math.abs(x) - dead) / (1 - dead) : 0, value = i => (gp.buttons[i] ? gp.buttons[i].value : 0);
      const steer = Math.sign(x) * Math.min(1, Math.pow(far, st.padCurve || 1) * (st.padSens || 1)), thr = value(RT), brk = value(LT);
      return { steer, thr, brk, active: Math.abs(steer) > 0 || thr > PEDAL_USED || brk > PEDAL_USED, drs: false };
    }

    // (in the menus a stick that does not quite come to rest is no sign of use)
    isUsed(gp, out) {
      return anyDown(gp) || (this.driving ? out.active : Math.max(Math.abs(gp.axes[0] || 0), Math.abs(gp.axes[1] || 0)) > STICK_FAR);
    }

    // the left stick moves through menus too, with the usual repeat
    pollStick(gp, watching, form) {
      const { stick, game } = this, dir = stickDir(gp);
      if (this.driving) {
        // (one still held to steer when a menu opens over the drive does not: it has to move first)
        stick.dir = dir;
        stick.t = Infinity;
        return;
      }
      if (form || game.capture || game.state === 'rewind') return;
      const now = performance.now(), moved = dir !== stick.dir;
      if (moved) stick.dir = dir;
      else if (!dir || now <= stick.t || watching) return;
      stick.t = now + (moved ? STICK_WAIT_MS : STICK_REPEAT_MS);
      if (dir && !watching) this.keyboard.press(dir);
    }

    pollButtons(gp, watching, form, out) {
      const { game: Game, keyboard } = this;
      const pressed = i => !!gp.buttons[i] && gp.buttons[i].value > DOWN && !(this.before[i] > DOWN);
      const send = list => {
        for (const [button, key] of list) if (pressed(button)) keyboard.press(key);
      };
      if (form) {
        if (pressed(B) || pressed(START)) closeForm(form);
      } else if (Game.net && Game.net.pad && this.driving && Game.net.pad(pressed, watching)) {
        // js/netplay.js has used it
      } else if (watching) send(WATCH_KEYS);
      else if (this.driving) {
        if (pressed(START)) this.act.pause();
        send(DRIVE_KEYS);
        if (Game.pitMenu) send(PIT_KEYS);
        out.drs = !!gp.buttons[A] && gp.buttons[A].value > DOWN;
        this.rumble(gp);
      } else if (Game.state === 'rewind') {
        if (pressed(A) || pressed(VIEW)) keyboard.press('Enter');
        if (pressed(B)) keyboard.press('Escape');
      } else if (Game.capture) {
        // (Controls > Keyboard waits for a key: a pad has none to give, B or Start calls it off)
        if (pressed(B) || pressed(START)) keyboard.captured('Escape');
      } else {
        send(ARROWS);
        if (pressed(A)) keyboard.press('Enter');
        if (pressed(B) || pressed(START) && Game.paused) keyboard.press('Escape');
        send(MENU_KEYS);
        if (pressed(START) && !Game.paused) keyboard.press('PadStart');
      }
    }

    // Controller feedback from the physics: the low-frequency motor carries kerb strikes,
    // the plank bottoming out and impacts; the high-frequency motor carries tyres locking or
    // spinning past their peak, which is how a pad tells you the grip has gone.
    rumble(gp) {
      const act = gp.vibrationActuator, p = this.game.race && this.game.race.player;
      if (!act || !act.playEffect || !p) return;
      const now = performance.now();
      if (now - this.rumbled < RUMBLE_EVERY_MS) return;
      this.rumbled = now;
      const v = Math.min(1, p.speed / 60), kerb = p.onKerb ? 0.25 + 0.35 * v : 0, rough = p.surfMask & 0b11000 ? 0.3 * v : 0;
      const strong = Math.min(1, Math.max(kerb, (p.bottoming || 0) * 0.8, this.act.shake() * 0.8, rough));
      const slip = Math.max(...p.wheels.map(w => Math.max(w.lock, w.spin)), Math.max(...p.wheels.map(w => w.slide)) * 0.6);
      const weak = Math.min(1, slip * 0.8 + (p.shiftT > 0 ? 0.25 : 0));
      if (strong < RUMBLE_LEAST && weak < RUMBLE_LEAST) return;
      act.playEffect('dual-rumble', { duration: RUMBLE_MS, strongMagnitude: strong, weakMagnitude: weak }).catch(() => {});
    }

    // ---------- racing wheel ----------
    // The steering is the wheel's real angle (through the soft lock and the F1-style
    // settings in js/wheel.js) and goes to the car as a direct front-wheel angle, so the car turns
    // exactly as far as the wheel does, with no speed-dependent limit. The pedals only count once
    // calibrated. Mapped buttons drive the race and the menus.
    pollWheel(dt) {
      const { Wheel } = F1, dev = this.game.wheelDev;
      if (!dev) {
        if (Wheel) Wheel.ffbStop();
        return null;
      }
      const r = Wheel.read(dev), screen = UIm.UI.cur;
      // the wheel's own calibration screens read it themselves
      if (screen && screen.wheelOwn) return r;
      if (this.driving) this.wheelInRace(dev, r, dt);
      else this.wheelInMenu(dev);
      return r;
    }

    sendWheel(dev, list) {
      for (const [button, key] of list) if (F1.Wheel.pressed(dev, button)) this.keyboard.press(key);
    }

    wheelInRace(dev, r, dt) {
      const { Wheel } = F1, { game: Game } = this;
      if (Wheel.pressed(dev, 'pause')) this.act.pause();
      this.sendWheel(dev, WHEEL_DRIVE_KEYS);
      const { net } = Game;
      if (Game.pitMenu || net && (Game.spectate || net.list && net.list())) this.sendWheel(dev, WHEEL_PICK_KEYS);
      this.sendWheel(dev, WHEEL_VIEW_KEYS);
      r.drs = Wheel.held(dev, 'overtake');
      Wheel.ffbUpdate(dev, Game.race && !Game.spectate ? Game.race.player : null, dt, r);
      if (r.pedals || !Game.race || Game.race.time <= 1 || performance.now() - this.hinted <= HINT_EVERY_MS) return;
      this.hinted = performance.now();
      HUD.message('WHEEL DETECTED', 'blue', 'CALIBRATE IT IN SETTINGS > WHEEL TO USE THE PEDALS', 4);
    }

    wheelInMenu(dev) {
      const { Wheel } = F1, form = passwordForm();
      Wheel.ffbStop();
      if (form) {
        if (Wheel.pressed(dev, 'menuBack') || Wheel.pressed(dev, 'pause')) closeForm(form);
        return;
      }
      this.sendWheel(dev, WHEEL_MENU_KEYS);
      if (Wheel.pressed(dev, 'pause') && this.game.paused) this.keyboard.press('Escape');
    }
  }

  F1.Pads = Pads;
})(typeof window !== 'undefined' ? window : globalThis);
