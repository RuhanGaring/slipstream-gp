// Mouse steering. Right click in a race toggles it. The mouse is locked and turns a virtual wheel
// (relative movement). In a browser that never gives the lock, the cursor's distance from the screen
// centre is the steering position. Deadzone, curve, smoothing, self-centring and
// sensitivity come from Settings.
(function (G) {
  'use strict';
  const F1 = G.F1, U = F1.U, HUD = F1.HUD, Audio = F1.Audio;

  const CURVES = { linear: 1, progressive: 1.6, aggressive: 2.3 };
  const PER_COUNT = 0.0034; // (of the full lock, for one step of the mouse)
  const FULL_AT = 0.4; // (without the lock: full lock at this share of the screen's width off its centre)
  // The movement as the mouse sends it. Otherwise it comes from the hidden cursor, which Windows speeds up
  // and the browser keeps putting back in the middle: a report of that move turned the wheel by itself.
  const AS_SENT = { unadjustedMovement: true };
  const NO_LOCK_AFTER = 4; // (seconds of driving; Chrome refuses the lock for a good second after Esc)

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
      this.unlockedFor = 0; // (seconds of driving)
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
        else this.lockAgain();
      });
      window.addEventListener('keydown', () => this.lockAgain());
      window.addEventListener('mousemove', e => this.moved(e));
      document.addEventListener('pointerlockchange', () => this.lockChanged());
    }

    moved(e) {
      if (!this.on || !this.driving) return;
      this.v = U.clamp(this.v + e.movementX * PER_COUNT * this.gain, -1, 1);
      this.x = e.clientX;
    }

    get gain() {
      const st = this.game.settings;
      return st.mInvert ? -st.mSens : st.mSens;
    }

    // the browser gives no lock: the cursor's place steers
    get byCursor() {
      return !this.locked && this.unlockedFor > NO_LOCK_AFTER;
    }

    lockChanged() {
      this.locked = document.pointerLockElement === this.canvas;
      this.unlockedFor = 0;
      if (this.locked && !(this.on && this.driving)) this.unlock(); // (given too late, over a menu)
      else if (!this.locked && this.on && !this.quiet && this.driving) this.pause();
      if (!this.locked) this.quiet = false;
    }

    async lock() {
      const { canvas } = this;
      try {
        await canvas.requestPointerLock(AS_SENT).catch(err => {
          if (err.name !== 'NotSupportedError') throw err;
          return canvas.requestPointerLock();
        });
      } catch (err) {
        // (refused: the mouse still steers, and lockAgain asks once more)
      }
    }

    // The browser refused the lock: ask at the next key or click, which it wants to see first
    lockAgain() {
      if (this.on && this.driving && !this.locked) this.lock();
    }

    unlock() {
      if (!document.pointerLockElement) return;
      this.quiet = true;
      document.exitPointerLock();
    }

    // the wheel straight again, wherever the mouse is
    centre() {
      this.v = this.out = this.raw = 0;
      this.x = null;
      this.unlockedFor = 0;
    }

    // the race goes on after a menu
    resume() {
      if (!this.on) return;
      this.centre();
      this.lock();
    }

    set(on, silent) {
      this.on = on;
      this.centre();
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
      if (!this.locked) this.unlockedFor += dt;
      if (this.byCursor && this.x != null) {
        const width = window.innerWidth;
        return U.clamp((this.x - width / 2) / (width * FULL_AT) * this.gain, -1, 1);
      }
      // self-centring pulls the virtual wheel back when the mouse is still
      const { mCentre } = this.game.settings;
      if (mCentre > 0) this.v *= Math.exp(-mCentre * dt);
      return this.v;
    }

    steer(dt) {
      const st = this.game.settings, raw = this.raw = this.position(dt), far = Math.abs(raw);
      const past = far <= st.mDead ? 0 : (far - st.mDead) / (1 - st.mDead);
      const want = Math.pow(past, CURVES[st.mCurve] || 1) * Math.sign(raw);
      this.out = st.mSmooth > 0 ? U.expDamp(this.out, want, 1 / st.mSmooth, dt) : want;
      return this.out;
    }

    // what the HUD's bar shows
    bar() {
      const { forHud } = this;
      forHud.locked = !this.byCursor;
      forHud.raw = this.raw;
      forHud.out = this.out;
      forHud.dead = this.game.settings.mDead;
      return forHud;
    }
  }

  F1.MouseSteer = MouseSteer;
})(typeof window !== 'undefined' ? window : globalThis);
