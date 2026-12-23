// The plainest theme for the menus: css/skins/core.css with a small working example of every hook. Not a design, and
// not for players: it is what a new theme starts from, and what SKINS.md points at. (?ui=bare; its HUD: js/huds/bare.js)
(function (G) {
  'use strict';
  const Skin = G.F1.Skin; // (F1.U, F1.Data and the game's other parts are not there yet when this file runs: read them when used)

  Skin.register({
    id: 'bare', name: 'Bare',
    // (every screen passes here once it is built and before it shows: js/ui.js, SKINS.md)
    screens: { '*'(scr, ctx) { scr.el.dataset.seen = ctx.id; } },
    bg: { mount(host) { host.appendChild(Skin.h('div', 'b-prog')); } },
    showroom: { team: true, driver: true },
  });
})(window);
