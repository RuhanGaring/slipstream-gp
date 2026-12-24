// Multiplayer: rules of a race that are not those of every race (docs/multiplayer.md). Runs where the race runs, beside
// js/netsim.js, and only when the session's settings ask for one of them (cfg.net.rules, the same on every machine):
//  help: more engine power for a player who is behind the other players
// Nothing of this file is used in a race without a session.
(function simModule(G) {
  'use strict';
  (G.F1simMods = G.F1simMods || []).push(simModule);
  const F1 = G.F1, U = F1.U, NS = F1.NetSim;
  if (!NS) return;
  const DT = 1 / NS.HZ;
  const P = {
    helpMax: 0.06, helpFrom: 25, helpFull: 300, // share of engine power at most; m to the next player ahead where it begins and where it is all there
    helpTau: 2,                                 // s, how slowly it comes and goes
  };

  class Rules {
    constructor(net, r) {
      this.net = net; this.race = net.race; this.help = !!r.help; this.k = 0; // (k: the help the own car has now)
      const pre = net.pre; net.pre = () => { pre.call(net); this.pre(); };
    }
    pre() { if (this.help) this.aid(); }
    // Every machine works this out for its own player's car alone. For people only, and only behind other people: the
    // leader of the players gets none, neither does an AI driver, nor a car that the AI drives while a menu is open
    aid() {
      const net = this.net, race = this.race, c = race.player; if (!c || !net.mine(c) || !net.humans.includes(c)) return;
      let gap = 1e9; for (const o of net.humans) if (o !== c && !o.retired && !o.finished) { const d = o.dist - c.dist; if (d > 0 && d < gap) gap = d; }
      const on = race.green && gap < 1e9 && !c.finished && !c.retired && !c.inPit && !net.auto && !(race.sc && race.sc.state !== 'none');
      const want = on ? P.helpMax * U.clamp((gap - P.helpFrom) / (P.helpFull - P.helpFrom), 0, 1) : 0, sp = c.spec;
      // (whoever else sets the power has set it for a car without help: only what was put on here is taken off again)
      if (sp.power !== this.set) this.base = sp.power;
      this.k += (want - this.k) * Math.min(1, DT / P.helpTau); if (!want && this.k < 1e-5) this.k = 0;
      this.set = sp.power = this.base * (1 + this.k);
    }
  }
  const attach = NS.attach;
  NS.attach = (race, cfg) => { const net = attach(race, cfg); if (cfg.rules && typeof cfg.rules === 'object') net.rules = new Rules(net, cfg.rules); return net; };
  F1.NetRules = { P, Rules };
})(typeof window !== 'undefined' ? window : globalThis);
