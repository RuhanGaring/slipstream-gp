// The keyboard mapping (Controls > Keyboard). Every action keeps a default key that the game's own
// code reads; a key the player has moved is translated to that default as it arrives, during
// a race only (menus always use the keys they show). The arrow keys stay as extra driving keys.
(function (G) {
  'use strict';
  const F1 = G.F1;

  // [action, its name in the settings, its default key]
  const ACTIONS = [
    ['thr', 'Accelerate', 'KeyW'],
    ['brk', 'Brake and reverse', 'KeyS'],
    ['left', 'Steer left', 'KeyA'],
    ['right', 'Steer right', 'KeyD'],
    ['drs', 'Overtake mode', 'Space'],
    ['pit', 'Pit strategy', 'KeyP'],
    ['flash', 'Flashback', 'Backspace'],
    ['reset', 'Reset car', 'KeyR'],
    ['cam', 'Camera', 'KeyC'],
    ['up', 'Shift up', 'KeyE'],
    ['down', 'Shift down', 'KeyQ'],
    ['ers', 'Energy mode', 'KeyX'],
    ['msg', 'Quick message (multiplayer)', 'KeyB'],
    ['chat', 'Write a message (multiplayer)', 'Enter']
  ];
  const MESSAGE_KEYS = ['KeyB', 'KeyN', 'KeyV', 'KeyJ', 'KeyL'];
  const KEY_LABEL = {
    Space: 'SPACE', Backspace: 'BACKSPACE', Enter: 'ENTER', Tab: 'TAB',
    ArrowUp: '&#8593;', ArrowDown: '&#8595;', ArrowLeft: '&#8592;', ArrowRight: '&#8594;',
    ShiftLeft: 'L SHIFT', ShiftRight: 'R SHIFT', ControlLeft: 'L CTRL', ControlRight: 'R CTRL'
  };
  // the gamepad's button for each action
  const PAD_LABEL = {
    thr: 'RT', brk: 'LT', left: 'LS', right: 'LS', drs: 'A', pit: 'Y', flash: 'VIEW', reset: 'X', cam: 'B', up: 'RB', down: 'LB',
    ers: 'D-UP', msg: 'D-LEFT'
  };

  const defaults = () => Object.fromEntries(ACTIONS.map(([id, , key]) => [id, key]));
  const label = code => KEY_LABEL[code] || code.replace(/^Key|^Digit/, '').replace(/^Numpad/, 'NUM ').toUpperCase();

  class KeyMap {
    // read: the player's keys out of the save, over the defaults it is given; write: keeps them
    constructor(read, write) {
      this.write = write;
      this.binds = read(defaults());
      this.placeMessageKeys();
      this.build();
    }

    // (the two keys for messages came later than the others: whoever has their default on something else gets the next free one)
    placeMessageKeys() {
      const { binds } = this;
      for (const own of ['msg', 'chat']) {
        const taken = ACTIONS.filter(([id]) => id !== own).map(([id]) => binds[id]);
        if (taken.includes(binds[own])) binds[own] = MESSAGE_KEYS.find(key => !taken.includes(key)) || binds[own];
      }
    }

    // from the key pressed to the default key it stands for (Enter without the chat on it still picks in the lists)
    build() {
      const moved = ACTIONS.filter(([id, , key]) => this.binds[id] !== key);
      this.remap = new Map(moved.map(([, , key]) => [key, key === 'Enter' ? 'NumpadEnter' : 'None']));
      for (const [id, , key] of moved) this.remap.set(this.binds[id], key);
    }

    translate(code) {
      return this.remap.get(code) || code;
    }

    name(id) {
      return label(this.binds[id] || '');
    }

    // moving an action onto a key another action holds swaps the two
    bind(id, code) {
      const { binds } = this, other = ACTIONS.find(a => a[0] !== id && binds[a[0]] === code);
      if (other) binds[other[0]] = binds[id];
      binds[id] = code;
      this.write(binds);
      this.build();
    }

    reset() {
      Object.assign(this.binds, defaults());
      this.write(this.binds);
      this.build();
    }
  }

  Object.assign(KeyMap, { ACTIONS, PAD_LABEL });
  F1.KeyMap = KeyMap;
})(typeof window !== 'undefined' ? window : globalThis);
