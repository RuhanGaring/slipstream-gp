// Touch driving (mobile mode; Settings: AUTO follows a touch screen). Driving controls over the race:
// the left half of the screen is a steering pad (put a thumb down anywhere and slide it
// sideways, the further the harder), the right holds brake and throttle pedals, and small
// buttons along the top pause, change camera and open DRS. Menus already work by tapping.
// Several fingers at once are tracked by pointer id.
(function (G) {
  'use strict';
  const F1 = G.F1, U = F1.U;

  const BUTTONS = '<div class="t-steer"><div class="t-knob"></div></div>'
    + '<div class="t-btn t-pause" data-k="Escape">II</div><div class="t-btn t-cam" data-k="KeyC">CAM</div>'
    + '<div class="t-btn t-drs" data-hold="drs">OVT</div><div class="t-btn t-back" data-k="Backspace">&#8634;</div>'
    + '<div class="t-btn t-pit" data-k="KeyP">PIT</div><div class="t-btn t-gup" data-k="KeyE">+</div>'
    + '<div class="t-btn t-gdn" data-k="KeyQ">&minus;</div>'
    + '<div class="t-pedal t-brk" data-hold="brk">BRAKE</div><div class="t-pedal t-thr" data-hold="thr">GAS</div>';
  const LIT_MS = 150; // (a tapped button stays lit)
  const KNOB_TRAVEL = 70, KNOB_HALF = 34; // (px)
  const SLIDE_WIDTH = 0.11, SLIDE_LEAST = 40; // (full lock: a share of the screen's width, and at least so many px)

  // Tilt steering: hold the phone like a wheel and turn it. Gravity is read in the screen's
  // own plane (devicemotion, rotated by the screen orientation), so the steering angle is the
  // phone's roll whatever way up it is held; the centre is wherever the phone was at the
  // start of the race (or when it is recalibrated by tapping the steering half). Full lock at
  // 35 degrees of roll divided by the sensitivity. iOS asks permission on the first tap.
  const TILT_LOCK = 35;

  class Tilt {
    constructor(settings) {
      this.settings = settings;
      this.a = 0;
      this.zero = null;
      this.ok = false;
      this.asked = false;
      window.addEventListener('devicemotion', e => this.moved(e.accelerationIncludingGravity));
    }

    get on() {
      return this.settings.touchSteer === 'tilt';
    }

    ask() {
      if (this.asked) return;
      this.asked = true;
      const D = window.DeviceMotionEvent;
      if (D && typeof D.requestPermission === 'function') {
        D.requestPermission().then(r => { this.ok = r === 'granted'; }).catch(() => {});
      } else this.ok = true;
    }

    moved(g) {
      if (!g || g.x == null) return;
      this.ok = true;
      const ang = ((screen.orientation && screen.orientation.angle) || window.orientation || 0) * Math.PI / 180;
      // device axes to screen axes
      const sx = g.x * Math.cos(ang) + g.y * Math.sin(ang), sy = -g.x * Math.sin(ang) + g.y * Math.cos(ang);
      this.a = Math.atan2(sx, -sy) * 180 / Math.PI;
      if (this.zero === null) this.zero = this.a;
    }

    // from -1 to 1, null as long as the phone has not said how it is held
    steer() {
      if (!this.ok || this.zero === null) return null;
      const d = ((this.a - this.zero + 540) % 360) - 180;
      return U.clamp(d / (TILT_LOCK / (this.settings.tiltSens || 1)), -1, 1);
    }

    recentre() {
      this.zero = null;
    }
  }

  class Touch {
    // onKey: takes the key a button stands for
    constructor(Game, onKey) {
      this.game = Game;
      this.onKey = onKey;
      this.tilt = new Tilt(Game.settings);
      this.steer = 0;
      this.thr = this.brk = this.drs = false; // (the held buttons, by their data-hold)
      this.sid = null; // (the finger that steers)
      this.x0 = 0;
      this.pads = new Map();
      this.build();
    }

    build() {
      const el = this.el = document.createElement('div');
      el.id = 'touch';
      el.innerHTML = BUTTONS;
      document.body.appendChild(el);
      this.knob = el.querySelector('.t-knob');
      this.zone = el.querySelector('.t-steer');
      el.addEventListener('pointerdown', e => this.down(e));
      el.addEventListener('pointermove', e => this.move(e));
      el.addEventListener('pointerup', e => this.lift(e));
      el.addEventListener('pointercancel', e => this.lift(e));
    }

    turn(steer) {
      this.steer = steer;
      this.knob.style.transform = `translateX(${steer * KNOB_TRAVEL}px)`;
    }

    down(e) {
      const { tilt } = this;
      e.preventDefault();
      F1.Audio.init();
      if (tilt.on) tilt.ask();
      const el = e.target.closest('[data-k],[data-hold],.t-steer');
      if (!el) return;
      if (el.dataset.k) {
        this.tap(el);
        return;
      }
      if (el.setPointerCapture) el.setPointerCapture(e.pointerId);
      if (el.dataset.hold) {
        this[el.dataset.hold] = true;
        this.pads.set(e.pointerId, el);
        el.classList.add('on');
      } else if (tilt.on) tilt.recentre();
      else this.takeSteering(e);
    }

    tap(el) {
      this.onKey(el.dataset.k, false);
      el.classList.add('on');
      setTimeout(() => el.classList.remove('on'), LIT_MS);
    }

    takeSteering(e) {
      this.sid = e.pointerId;
      this.x0 = e.clientX;
      this.turn(0);
      this.knob.style.left = (e.clientX - this.zone.getBoundingClientRect().left - KNOB_HALF) + 'px';
      this.knob.classList.add('on');
    }

    move(e) {
      if (e.pointerId !== this.sid) return;
      const full = Math.max(SLIDE_LEAST, innerWidth * SLIDE_WIDTH / (this.game.settings.tSens || 1));
      this.turn(U.clamp((e.clientX - this.x0) / full, -1, 1));
    }

    lift(e) {
      if (e.pointerId === this.sid) {
        this.sid = null;
        this.turn(0);
        this.knob.classList.remove('on');
      }
      const el = this.pads.get(e.pointerId);
      if (!el) return;
      this[el.dataset.hold] = false;
      el.classList.remove('on');
      this.pads.delete(e.pointerId);
    }

    // the controls that belong to what goes on now
    show() {
      const Game = this.game, race = Game.race, on = Game.mobile() && Game.state === 'race' && !Game.paused && !Game.spectate;
      const { classList } = this.el;
      classList.toggle('show', on);
      classList.toggle('tilt', this.tilt.on);
      // sim races: the pit-strategy button, and shift buttons when the gears are manual
      const sim = !!(on && race && race.sim);
      classList.toggle('sim', sim);
      document.body.classList.toggle('simrace', sim);
      classList.toggle('manual', sim && race.player && race.player.assist && race.player.assist.autoGear === false);
      document.body.classList.toggle('mobile', Game.mobile());
      if (!on) this.letGo();
    }

    letGo() {
      this.thr = this.brk = this.drs = false;
      this.sid = null;
      this.steer = 0;
      this.pads.clear();
      this.tilt.recentre(); // (when the race resumes)
    }
  }

  F1.Touch = Touch;
})(typeof window !== 'undefined' ? window : globalThis);
