// The screen that picks a saved race to watch (the file: js/savedrace.js). Laid out as the import screen is: css/import.css.
(function (G) {
  'use strict';
  const F1 = G.F1;

  // the browser's own file window for one file. It opens on a click or a key, not on a gamepad's button: false then
  const GAMEPAD_FILES = 'Use the mouse or the Enter key here: the browser does not open its file window for a gamepad.';
  function pickFile(accept, take) {
    if (navigator.userActivation && !navigator.userActivation.isActive) return false;
    const i = document.createElement('input');
    i.type = 'file';
    i.accept = accept;
    i.addEventListener('change', () => { if (i.files[0]) take(i.files[0]); });
    i.click();
    return true;
  }

  // kit: the menu's own makers of an element and of the prompts at the foot, and its way to another screen (js/ui.js).
  // why: the reason the last file could not be played, where there is one
  function screen({ h, foot, go }, { why } = {}) {
    const el = h('div', 'wk acx-page'), body = h('div', 'acx stage'), left = h('div', 'acx-l'), items = [];
    const words = (cls, text) => {
      const p = h('p', cls);
      p.textContent = text;
      left.appendChild(p);
      return p;
    };
    left.appendChild(h('h1', 'pg-t', 'Watch a saved race'));
    words('acx-t', 'Choose a race file. To make one, choose Save race data on the pause screen or after a race: '
      + 'the file goes to your downloads.');
    words('acx-t', 'It plays in the replay viewer, with every camera. A race on an imported track needs that track on this '
      + 'computer. Damage to the cars is not in the file.');
    const word = words('acx-w', '');
    word.hidden = true;
    const say = text => {
      word.textContent = text;
      word.hidden = false;
    };
    if (why) say(why);
    let busy = false;
    const watch = file => {
      if (busy || !file) return;
      busy = true;
      say('Reading the file');
      F1.Game.watchFile(file).catch(e => {
        busy = false;
        say(e.message);
      });
    };
    const row = (name, sub, fn) => {
      const e = h('div', 'acx-b', `<b data-label>${name}</b><small>${sub}</small>`);
      left.appendChild(e);
      items.push({ el: e, activate: fn });
    };
    row('Choose a race file', 'Or drop it on this page', () => { if (!pickFile('.json,application/json', watch)) say(GAMEPAD_FILES); });
    row('Back to the menu', '', () => go('main'));
    body.appendChild(left);
    el.appendChild(body);
    el.appendChild(foot([['&#8593;&#8595;', 'Select'], ['ENTER', 'Confirm'], ['ESC', 'Back']]));
    const over = on => el.classList.toggle('acx-over', on);
    el.addEventListener('dragover', ev => {
      ev.preventDefault();
      over(true);
    });
    el.addEventListener('dragleave', ev => { if (!ev.relatedTarget) over(false); });
    el.addEventListener('drop', ev => {
      ev.preventDefault();
      over(false);
      watch(ev.dataTransfer.files[0]);
    });
    return { el, items, nav: 'v', focus: 0, pickable: false, back: () => go('main') };
  }

  F1.SavedUI = { screen, GAMEPAD_FILES };
})(typeof window !== 'undefined' ? window : globalThis);
