// The tyre panel: a set picked for the next pit stop, or before a race for the start. The race waits on the grid until the
// start tyre is picked; the engineer's choice is on the car already, so one key is enough.
// Keys 1 to 5, or left, right and confirm on anything else, or a tap on the tyre.
(function (G) {
  'use strict';
  const F1 = G.F1, { Car, Race, HUD, Audio } = F1;

  const TYRES = Object.keys(Car.COMPOUNDS);
  const DAMP = 0.05; // (of race.wet: wetter than this, the call is about rain tyres)

  // a plan in words: SOFT > HARD  /  BOX LAP 4. done: laps already driven
  function planText(plan, done = 0) {
    if (!plan) return '';
    const names = plan.seq.map(id => Car.COMPOUNDS[id].name);
    if (!plan.stops.length) return `NO STOP  /  ${names[0]}`;
    return `${names.join(' > ')}  /  BOX LAP ${plan.stops.map(lap => lap + done).join(', ')}`;
  }
  const says = text => (text ? `ENGINEER: <b>${text}</b>` : '');

  class TyrePanel {
    // simAct: a command for the race's own thread (js/simworker.js). Game.pitMenu says whether the panel is open
    constructor(Game, simAct) {
      this.game = Game;
      this.simAct = simAct;
      this.grid = false; // (the start tyre is still to be picked)
      this.shown = { title: '', advice: '', hint: '', sel: 'M', tyres: TYRES };
    }

    open(sel, words) {
      this.game.pitMenu = true;
      Object.assign(this.shown, words, { sel });
      HUD.pit(this.shown);
    }

    close() {
      this.game.pitMenu = false;
      HUD.pit(null);
    }

    // ---------- the start ----------
    askStart() { this.grid = true; }
    forget() { this.grid = false; }

    // Whether the race has to wait for the start tyre. The panel comes back by itself after a pause; with the HUD
    // switched off nobody could see it, and the engineer's choice stays on.
    waits() {
      const { race, hudOn, pitMenu } = this.game;
      if (!this.grid) return false;
      if (race.phase !== 'grid') this.forget();
      else if (hudOn && !pitMenu) this.openStart(race.player);
      return this.grid && hudOn;
    }

    openStart(car) {
      const { compound, plan } = car;
      this.open(compound.id, {
        title: 'Starting tyres',
        advice: says(plan ? planText(plan) : compound.name),
        hint: this.howTo(''),
      });
    }

    pickStart(id) {
      const { player } = this.game.race;
      this.forget();
      this.close();
      Race.startOn(player, id);
      this.simAct('startOn', player, id);
      Audio.ui.select();
    }

    // ---------- the pit stop ----------
    // the pit key: the panel, or a stop already called is called off
    pitKey() {
      const { race, pitMenu } = this.game, car = race.player;
      if (this.grid) return;
      if (pitMenu || car.brain.pit) this.callOff(car);
      else if (!car.inPit && !car.finished) this.openPit(race, car);
    }

    openPit(race, car) {
      const toServe = race.mandatory && new Set(car.tyreHist).size < 2 ? '  /  mandatory stop still to serve' : '';
      const plan = planText(race.advice, car.lapTimes.length), pit = this.game.keyName('pit');
      const cancel = this.game.mobile() ? 'PIT again to cancel.' : `${this.game.usingPad ? 'Y' : pit} to cancel.`;
      // (the engineer's call is already chosen; the wet tyres when it rains)
      const call = race.wet > DAMP ? Race.tyreFor(race, car) : car.plan && car.plan.seq && car.plan.seq[1];
      this.open(call || (car.compound.id === 'M' ? 'H' : 'M'), {
        title: 'Pit stop',
        advice: plan && says(plan) + toServe,
        hint: this.howTo(cancel),
      });
    }

    callOff(car) {
      this.close();
      if (!car.brain.pit || car.brain.pit.phase !== 'approach') return;
      car.brain.pit = null;
      this.simAct('set', car, ['brain', 'pit'], null);
      HUD.message('PIT STOP CANCELLED', 'yellow');
    }

    pickPit(id) {
      const { player } = this.game.race, plan = { compound: id }, stop = { phase: 'approach', service: 2.4, served: false };
      player.pitPlan = plan;
      player.brain.pit = stop;
      this.simAct('set', player, ['pitPlan'], plan);
      this.simAct('set', player, ['brain', 'pit'], stop);
      this.close();
      HUD.message('BOX, BOX', 'red', `${Car.COMPOUNDS[id].name} TYRES  /  THIS LAP`);
      Audio.chime(true);
    }

    // ---------- the choice ----------
    howTo(cancel) {
      if (this.game.mobile()) return `Tap a tyre. ${cancel}`.trim();
      return `${this.game.usingPad ? 'D-pad left and right, A to pick.' : 'Keys 1 to 5, or arrows and Enter.'} ${cancel}`.trim();
    }

    pick(id) {
      if (!this.game.pitMenu || !this.game.race) return;
      if (this.grid) this.pickStart(id);
      else this.pickPit(id);
    }

    move(by) {
      const at = TYRES.indexOf(this.shown.sel);
      this.shown.sel = TYRES[(at + by + TYRES.length) % TYRES.length];
      HUD.pit(this.shown);
    }

    // a key while the panel is open
    key(code) {
      const number = /^(?:Digit|Numpad)([1-5])$/.exec(code);
      if (number) this.pick(TYRES[number[1] - 1]);
      else if (code === 'ArrowLeft') this.move(-1);
      else if (code === 'ArrowRight') this.move(1);
      else if (code === 'Enter' || code === 'NumpadEnter') this.pick(this.shown.sel);
    }
  }

  Object.assign(TyrePanel, { TYRES, planText });
  F1.TyrePanel = TyrePanel;
})(typeof window !== 'undefined' ? window : globalThis);
