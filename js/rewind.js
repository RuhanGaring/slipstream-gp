// The flashback as the player sees it. Hold the key: the race runs backwards (the replay recording, shown on the live cars)
// as far as the snapshots go; let go and the race restarts from there, in slow motion for a moment so the
// driver can get hold of it. A tap keeps it rewinding until the key is pressed again. In a time
// trial there is no limit, but it costs the lap (js/race.js trialBack). Qualifying and practice have
// none: there the lap is the point. js/flashback.js has the state.
(function (G) {
  'use strict';
  const F1 = G.F1, U = F1.U, Race = F1.Race, HUD = F1.HUD, Audio = F1.Audio;

  const RATE = 2.2; // (seconds of the race a second)
  const SLOW_S = 1.6, SLOW_FROM = 0.3; // (the slow motion after it, and the race's pace at its start)
  const HOLD_MS = 280; // (shorter is a tap)
  const TAP_WAIT_MS = 300; // (on a phone: not the tap that began it)
  const LEAST_S = 0.8; // (driven, to have something to go back to)
  const SNAPSHOTS = { step: 0.25, span: 30 }; // (s)
  const DEFAULT_COUNT = 5; // (flashbacks a race)

  // what the 3D model shows of a car's damage, to tell if it went back to before a hit
  function hurtSig({ dm, wingDmg }) {
    return dm ? [dm.hits.length, dm.soft ? dm.soft.ver : 0, Object.keys(dm.off).length].join('/') : wingDmg || 0;
  }

  class Rewind {
    // act, all in js/game.js: setState; held() whether the flashback key is down; draw(dt) camera and sound of a frame;
    // wreckEnd; hurt(car) its 3D model has to be made again; wound(race, t, lapChanged) the page's own notes go back too
    constructor(Game, act) {
      this.game = Game;
      this.act = act;
      this.ring = null;
      this.P = null; // (the player of the recording, while it runs)
      this.left = 0;
      this.used = 0;
      this.slowT = 0;
      this.t0 = 0;
      this.held = false;
      this.panel = document.getElementById('fb');
      // on a phone a tap anywhere ends the rewind (not the tap that began it)
      window.addEventListener('pointerdown', () => {
        if (Game.state === 'rewind' && Game.mobile() && performance.now() - this.t0 > TAP_WAIT_MS) this.end(true);
      });
    }

    // for a new race
    setup(race) {
      const Game = this.game, chosen = Game.raceDefaults.flashbacks == null ? DEFAULT_COUNT : Game.raceDefaults.flashbacks;
      const trial = race.mode === 'tt', count = trial || chosen === 'inf' ? Infinity : +chosen;
      const can = F1.Flashback && !race.net && !Game.spectate && !race.practice && race.quali == null && count !== 0;
      // (alone on the road nobody asks who passed a place first: a list that grows for as long as a time trial lasts, up to
      // an hour and more, and made every snapshot bigger)
      this.ring = can ? new F1.Flashback.Ring(race, { ...SNAPSHOTS, leave: trial ? 'firstPass' : null }) : null;
      this.left = count;
      this.used = 0;
      this.slowT = 0;
      this.P = null;
    }

    get can() {
      return !!(this.ring && this.left > 0);
    }

    // whether enough was driven to go back to
    reaches() {
      const { race } = this.game;
      return race.green && !race.player.finished && race.time - this.ring.oldest() >= LEAST_S && this.game.canReplay();
    }

    start() {
      const Game = this.game;
      if (!this.ring || Game.state !== 'race' || Game.paused) return;
      if (this.left <= 0) {
        HUD.message('NO FLASHBACKS LEFT', 'yellow', '', 1.6);
        Audio.chime(false);
        return;
      }
      if (!this.reaches()) return;
      Game.pitMenu = false;
      HUD.pit(null);
      const P = this.P = new F1.Replay.Player(Game.race.rec);
      P.T = P.T1;
      P.locate();
      P.rate = -RATE;
      P.playing = true;
      P.minT = Math.max(this.ring.oldest(), P.T0);
      this.t0 = performance.now();
      this.held = !Game.mobile() && this.act.held();
      this.hint();
      this.act.setState('rewind');
      this.show(true);
      Audio.chime(true);
    }

    show(on) {
      document.body.classList.toggle('rewinding', on);
      this.panel.classList.toggle('on', on);
    }

    hint() {
      const Game = this.game, pad = Game.usingPad, cancel = `<em>${pad ? 'B' : 'ESC'}</em> cancels`;
      const go = this.held ? 'Let go to drive from here.' : `<em>${pad ? 'A' : 'ENTER'}</em> to drive from here.`;
      this.panel.querySelector('small').innerHTML = Game.mobile() ? 'Tap to drive from here' : `${go} ${cancel}`;
    }

    // a frame of it
    tick(dt) {
      const { P, panel } = this;
      P.advance(dt);
      if (P.T <= P.minT) {
        P.T = P.minT;
        P.locate();
        P.playing = false;
      }
      P.apply();
      const back = P.T1 - P.T, span = Math.max(0.01, P.T1 - P.minT);
      panel.querySelector('i').style.transform = `scaleX(${U.clamp(back / span, 0, 1).toFixed(3)})`;
      panel.querySelector('b').textContent = '-' + back.toFixed(1) + ' S';
      this.act.draw(dt);
      if (this.held && !this.act.held()) this.keyLeft();
    }

    keyLeft() {
      if (performance.now() - this.t0 > HOLD_MS) {
        this.end(true);
        return;
      }
      this.held = false;
      this.hint();
    }

    // go: the race goes on from here, otherwise from where it was
    end(go) {
      const { P, act } = this, Game = this.game;
      P.restore();
      this.P = null;
      act.setState('race');
      this.show(false);
      if (go) this.driveFrom(Game.race, P.T);
      else if (Game.wrecked) act.wreckEnd();
    }

    driveFrom(race, t) {
      const { act } = this, p = race.player, trial = race.mode === 'tt', back = () => this.ring.rollback(t);
      const hurt = race.cars.map(hurtSig), lap = p.lap, state = trial ? Race.trialBack(race, back) : back();
      if (!state) return;
      this.game.wrecked = false;
      race.rec.rewind(state.t);
      race.cars.forEach((c, k) => {
        if (hurtSig(c) !== hurt[k]) act.hurt(c);
      });
      act.wound(race, state.t, race.player.lap !== lap);
      this.left--;
      this.used++;
      this.slowT = SLOW_S;
      if (trial && race.player.dist > 0) HUD.message('FLASHBACK', 'yellow', 'LAP INVALIDATED', 2.2);
      else HUD.message('FLASHBACK', 'blue', this.countText(), 1.6);
      if (F1.Hints) F1.Hints.note('flashback');
    }

    countText() {
      if (this.left === Infinity) return '';
      return this.left === 0 ? 'THAT WAS THE LAST ONE' : this.left + ' LEFT';
    }

    // the race's pace while the driver gets hold of the car again
    pace(dt) {
      if (this.slowT <= 0) return 1;
      this.slowT -= dt;
      return U.lerp(1, SLOW_FROM, U.clamp(this.slowT / SLOW_S, 0, 1));
    }
  }

  F1.Rewind = Rewind;
})(typeof window !== 'undefined' ? window : globalThis);
