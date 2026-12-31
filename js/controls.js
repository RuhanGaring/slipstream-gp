// From the player's hands to the car: which device drives, and what it asks of the steering, throttle and brake (c.ctl).
(function (G) {
  'use strict';
  const F1 = G.F1, U = F1.U, HUD = F1.HUD, Car = F1.Car;

  const DRIVING_KEYS = ['KeyA', 'KeyD', 'ArrowLeft', 'ArrowRight', 'KeyW', 'KeyS', 'ArrowUp', 'ArrowDown'];
  // how fast steering and pedals follow, in full travels a second
  const RATE = { tilt: 12, thumb: 10, thumbOff: 7, thr: 6, thrOff: 12, brk: 7, brkOff: 14 };
  const WHEEL_MOVED = 2.5, PEDAL_MOVED = 0.08; // (degrees and a share: from here on the wheel is meant)
  const ARCADE_KEYS = 1.1; // (the keys steer a little quicker there)

  class Controls {
    constructor(Game, { keyboard, mouse, touch }) {
      this.game = Game;
      this.keyboard = keyboard;
      this.keys = keyboard.keys;
      this.mouse = mouse;
      this.touch = touch;
      this.asked = { steer: 0, thr: 0, brk: 0 };
      this.keyRamp = { lin: 0, out: 0, src: '' }; // (js/car.js keySteer)
      this.brakeEase = { share: 1, use: 0 }; // (js/car.js keyEase)
      this.wheelLast = null;
    }

    rest() {
      this.asked.steer = this.asked.thr = this.asked.brk = 0;
    }

    // One step of dt seconds. pad, wh: what js/pads.js read this frame, or null
    apply(p, dt, pad, wh) {
      const { ctl } = p;
      if (!wh) this.wheelLast = null;
      else if (this.wheelDrives(wh, pad)) {
        this.byWheel(p, pad, wh, dt);
        return;
      }
      if (ctl.byWheel) {
        ctl.steerDirect = ctl.wheelSteer = ctl.wheelDeg = null;
        ctl.byWheel = false;
      }
      const mobile = this.game.mobile(), byPad = !!(pad && pad.active), mouseAt = this.mouse.on ? this.mouse.steer(dt) : null;
      const turn = this.keyboard.axis('KeyD', 'ArrowRight', 'KeyA', 'ArrowLeft');
      if (byPad) this.byPad(p, pad, dt);
      else if (mobile && this.tilted()) this.byTouch(this.touch.tilt.steer(), RATE.tilt, dt);
      else if (mobile && this.touched(turn)) this.byTouch(this.touch.steer, this.touch.sid == null ? RATE.thumbOff : RATE.thumb, dt);
      else this.byKeys(p, turn, mouseAt, dt);
      this.give(ctl);
      ctl.drs = this.keys.has('Space') || (pad && pad.drs) || this.touch.drs || false;
      ctl.clutch = 0;
      // analogue steering (mouse, stick, touch, tilt): the driver can hold the front at its limit,
      // so the steering assist lets the tyres reach their peak (see steerLimit in js/car.js)
      ctl.analog = byPad || (turn === 0 && (mouseAt != null || mobile));
    }

    give(ctl) {
      const { asked } = this;
      ctl.steer = asked.steer;
      ctl.throttle = asked.thr;
      ctl.brake = asked.brk;
    }

    // A wheel steers the car directly while it is the device in use. The last device touched
    // drives, as in the F1 games: turning the wheel (a couple of degrees) or pressing a pedal
    // hands control to the wheel; a steering, throttle or brake key, a gamepad stick or mouse
    // steering hands it back to the keyboard. Unplugging the wheel lets go of it too.
    wheelDrives(wh, pad) {
      const Game = this.game, others = DRIVING_KEYS.some(key => this.keys.has(key)) || (pad && pad.active) || this.mouse.on;
      const used = (this.wheelLast != null && Math.abs(wh.deg - this.wheelLast) > WHEEL_MOVED)
        || (wh.pedals && (wh.thr > PEDAL_MOVED || wh.brk > PEDAL_MOVED));
      if (this.wheelLast == null || others) this.wheelLast = wh.deg;
      if (others && Game.inputSrc !== 'keys') {
        Game.inputSrc = 'keys';
        HUD.message('KEYBOARD CONTROL', '', '', 1.2);
      } else if (!others && used && Game.inputSrc !== 'wheel') {
        Game.inputSrc = 'wheel';
        HUD.message('WHEEL CONTROL', 'blue', '', 1.2);
      }
      if (Game.inputSrc !== 'wheel') return false;
      this.wheelLast = wh.deg;
      return true;
    }

    byWheel(p, pad, wh, dt) {
      const { ctl } = p, { asked, keyboard } = this, stick = pad && pad.active ? pad : null;
      ctl.steerDirect = ctl.wheelSteer = wh.steer * p.spec.lockF;
      ctl.wheelDeg = wh.deg;
      ctl.wheelLock = wh.lock;
      ctl.byWheel = true;
      asked.steer = wh.steer;
      asked.thr = Math.max(wh.pedals ? wh.thr : 0, keyboard.held('KeyW', 'ArrowUp') ? 1 : 0, stick ? stick.thr : 0);
      const brk = Math.max(wh.pedals ? wh.brk : 0, stick ? stick.brk : 0);
      asked.brk = Math.max(Car.analogBrake(brk, p), this.brakeKey(p, dt));
      this.give(ctl);
      ctl.drs = this.keys.has('Space') || wh.drs || (pad && pad.drs) || false;
      ctl.clutch = wh.clu || 0;
    }

    // the stick through a short smoother (js/car.js padSteer; Settings > Gamepad > Stick smoothing)
    byPad(p, pad, dt) {
      const { asked } = this, { padSmooth } = this.game.settings;
      asked.steer = Car.padSteer(asked.steer, pad.steer, dt, padSmooth == null ? 1 : padSmooth);
      asked.thr = pad.thr;
      asked.brk = Car.analogBrake(pad.brk, p);
      this.keyRamp.src = 'pad';
    }

    tilted() {
      const { tilt } = this.touch;
      return tilt.on && tilt.steer() !== null;
    }

    // (after the thumb let go, until the steering is back in the middle)
    touched(turn) {
      const { touch } = this;
      return touch.sid != null || touch.thr || touch.brk || (Math.abs(this.asked.steer) > 0.001 && turn === 0 && !this.mouse.on);
    }

    // the steering pad and the tilted phone are analogue: follow them quickly, ease back to centre when let go
    byTouch(steer, rate, dt) {
      const { asked, touch } = this;
      asked.steer = U.approach(asked.steer, steer, rate * dt);
      asked.thr = U.approach(asked.thr, touch.thr ? 1 : 0, (touch.thr ? RATE.thr : RATE.thrOff) * dt);
      asked.brk = U.approach(asked.brk, touch.brk ? 1 : 0, (touch.brk ? RATE.brk : RATE.brkOff) * dt);
    }

    // keys through the S-curve ramp, quicker in slow corners (js/car.js keySteer; Settings > Controls >
    // Key steering speed); it carries on from wherever the mouse, a stick or touch left the steering
    byKeys(p, turn, mouseAt, dt) {
      const { asked, keyRamp } = this, { race, settings } = this.game;
      if (keyRamp.src !== 'keys' || Math.abs(keyRamp.out - asked.steer) > 1e-9) keyRamp.lin = keyRamp.out = asked.steer;
      const speed = (settings.keySpeed || 1) * (race.mode === 'arcade' ? ARCADE_KEYS : 1);
      asked.steer = Car.keySteer(keyRamp, turn, p.speed, dt, speed);
      keyRamp.src = 'keys';
      const thr = this.keyboard.held('KeyW', 'ArrowUp') ? 1 : 0, brk = this.brakeKey(p, dt);
      asked.thr = U.approach(asked.thr, thr, (thr ? RATE.thr : RATE.thrOff) * dt);
      asked.brk = U.approach(asked.brk, brk, (brk >= asked.brk ? RATE.brk : RATE.brkOff) * dt);
      // the mouse steers unless A / D are held
      if (mouseAt == null || turn !== 0) return;
      asked.steer = mouseAt;
      keyRamp.src = 'mouse';
    }

    // The brake key's pedal: full, or with ABS off (and the setting on) let off as the car slows, as a driver does
    // (js/car.js keyBrake, keyEase; Settings > Controls > Brake key)
    brakeKey(p, dt) {
      if (!this.keyboard.held('KeyS', 'ArrowDown')) {
        Object.assign(this.brakeEase, { share: 1, use: 0 });
        return 0;
      }
      const eased = this.game.settings.keyBrake !== 'full' && p.assist && !(p.assist.absL > 0) && Car.keyBrake;
      if (!eased) return 1;
      return Car.keyBrake(p.speed, p) * (Car.kitOf(p.spec).keyEases ? Car.keyEase(this.brakeEase, p, dt) : 1);
    }
  }

  F1.Controls = Controls;
})(typeof window !== 'undefined' ? window : globalThis);
