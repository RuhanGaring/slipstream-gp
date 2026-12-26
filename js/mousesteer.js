// Mouse steering. Right click in a race toggles it. With pointer lock the mouse turns a virtual
// wheel (relative movement); without it the cursor's distance from the screen
// centre is the steering position. Deadzone, curve, smoothing, self-centring and
// sensitivity come from Settings.
(function (G) {
  'use strict';
  const F1 = G.F1, U = F1.U, HUD = F1.HUD, Audio = F1.Audio;

  const CURVES = { linear: 1, progressive: 1.6, aggressive: 2.3 };
  const PER_PX = 0.0025; // (of the full lock, with the mouse locked)
  const FULL_AT = 0.4; // (without the lock: full lock at this share of the screen's width off its centre)

  class MouseSteer {
    // canvas: what the mouse is locked to; pause: stops the race when the player leaves the lock
    constructor(Game, canvas, pause) {
      this.game = Game;
      this.canvas = canvas;
      this.pause = pause;
      this.on = false;
      this.v = 0;
      this.raw = 0;
      this.out = 0;
      this.x = null;
      this.locked = false;
      this.quiet = false; // (the game itself gives the lock back)
      this.forHud = { locked: false, raw: 0, out: 0, dead: 0 };
      this.listen();
    }

    get driving() {
      return this.game.state === 'race' && !this.game.paused;
    }

    listen() {
      window.addEventListener('contextmenu', e => e.preventDefault());
      window.addEventListener('mousedown', e => {
        if (e.button === 2 && this.driving) this.set(!this.on);
      });
      window.addEventListener('mousemove', e => this.moved(e));
      document.addEventListener('pointerlockchange', () => this.lockChanged());
    }

    moved(e) {
      if (!this.on) return;
      const st = this.game.settings;
      if (this.locked) this.v = U.clamp(this.v + e.movementX * PER_PX * st.mSens * (st.mInvert ? -1 : 1), -1, 1);
      else this.x = e.clientX;
    }

    lockChanged() {
      this.locked = document.pointerLockElement === this.canvas;
      if (!this.locked && this.on && !this.quiet && this.driving) this.pause();
      this.quiet = false;
    }

    lock() {
      const refused = () => { this.locked = false; };
      try {
        const asked = this.canvas.requestPointerLock();
        if (asked && asked.catch) asked.catch(refused);
      } catch (err) {
        refused();
      }
    }

    unlock() {
      if (!document.pointerLockElement) return;
      this.quiet = true;
      document.exitPointerLock();
    }

    // the race goes on after a menu
    resume() {
      if (!this.on) return;
      this.v = 0;
      this.lock();
    }

    set(on, silent) {
      this.on = on;
      this.v = this.out = this.raw = 0;
      this.x = null;
      if (on) this.lock();
      else this.unlock();
      HUD.mouse(on ? this.bar() : null);
      if (silent) return;
      if (on) HUD.message('MOUSE STEERING ON', 'blue', 'RIGHT CLICK TO TURN OFF', 1.6);
      else HUD.message('MOUSE STEERING OFF', '', '', 1.6);
      Audio.ui.tick();
    }

    off() {
      if (this.on) this.set(false, true);
    }

    // where the mouse has the steering, before the player's curve
    position(dt) {
      const st = this.game.settings;
      if (this.locked) {
        // self-centring pulls the virtual wheel back when the mouse is still
        if (st.mCentre > 0) this.v *= Math.exp(-st.mCentre * dt);
        return this.v;
      }
      const width = window.innerWidth;
      return U.clamp((this.x - width / 2) / (width * FULL_AT) * st.mSens * (st.mInvert ? -1 : 1), -1, 1);
    }

    steer(dt) {
      if (!this.locked && this.x == null) return 0;
      const st = this.game.settings, raw = this.raw = this.position(dt), far = Math.abs(raw);
      const past = far <= st.mDead ? 0 : (far - st.mDead) / (1 - st.mDead);
      const want = Math.pow(past, CURVES[st.mCurve] || 1) * Math.sign(raw);
      this.out = st.mSmooth > 0 ? U.expDamp(this.out, want, 1 / st.mSmooth, dt) : want;
      return this.out;
    }

    // what the HUD's bar shows
    bar() {
      const { forHud } = this;
      forHud.locked = this.locked;
      forHud.raw = this.raw;
      forHud.out = this.out;
      forHud.dead = this.game.settings.mDead;
      return forHud;
    }
  }

  F1.MouseSteer = MouseSteer;
})(typeof window !== 'undefined' ? window : globalThis);
