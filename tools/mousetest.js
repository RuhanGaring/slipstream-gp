// Mouse steering against a browser that refuses the lock, gives it late or not at all: the wheel must never jump.
//   node tools/mousetest.js      (a second; run it after a change to js/mousesteer.js)
const heard = {}, listen = (name, fn) => { (heard[name] = heard[name] || []).push(fn); };
const tell = (name, e = {}) => (heard[name] || []).forEach(fn => fn(e));
globalThis.window = Object.assign(globalThis, { addEventListener: listen, innerWidth: 1000 });
globalThis.document = {
  pointerLockElement: null,
  addEventListener: listen,
  exitPointerLock() {
    this.pointerLockElement = null;
    tell('pointerlockchange');
  },
};
const F1 = require('./load')(['util.js']);
F1.HUD = { mouse() {}, message() {} };
F1.Audio = { ui: { tick() {} } };
require('../js/mousesteer.js');

const DT = 1 / 60, RIGHT = 2;
const settled = () => new Promise(done => setImmediate(done));
const refusal = name => Object.assign(new Error(name), { name });

// answer: what the browser says to a request, 'yes' or the name of the error; it may depend on the options
function start(answer) {
  for (const name of Object.keys(heard)) heard[name].length = 0;
  document.pointerLockElement = null;
  const Game = { state: 'race', paused: false, settings: { mSens: 1, mDead: 0, mCurve: 'linear', mCentre: 0, mSmooth: 0, mInvert: false } };
  const canvas = {
    answer,
    asked: [],
    async requestPointerLock(options) {
      this.asked.push(options);
      const says = typeof this.answer === 'function' ? this.answer(options) : this.answer;
      await null;
      if (says !== 'yes') throw refusal(says);
      document.pointerLockElement = this;
      tell('pointerlockchange');
    },
  };
  const mouse = new F1.MouseSteer(Game, canvas, () => {
    Game.paused = true;
    mouse.unlock();
  });
  return { Game, canvas, mouse };
}

const drive = (mouse, seconds) => {
  let at = 0;
  for (let t = 0; t < seconds; t += DT) at = mouse.steer(DT);
  return at;
};
const same = (a, b) => Math.abs(a - b) < 1e-9;

const tests = {
  async 'asks for the movement as the mouse sends it'() {
    const { canvas } = start('yes');
    tell('mousedown', { button: RIGHT });
    await settled();
    return canvas.asked.length === 1 && canvas.asked[0]?.unadjustedMovement === true;
  },
  async 'a browser that does not know that still locks the mouse'() {
    const { mouse } = start(options => (options ? 'NotSupportedError' : 'yes'));
    tell('mousedown', { button: RIGHT });
    await settled();
    return mouse.locked;
  },
  async 'refused after Esc: the wheel stays where it is, and the next key locks the mouse'() {
    const { Game, canvas, mouse } = start('yes');
    tell('mousedown', { button: RIGHT });
    await settled();
    canvas.answer = 'SecurityError';
    document.exitPointerLock();
    const paused = Game.paused;
    Game.paused = false;
    mouse.resume();
    await settled();
    tell('mousemove', { movementX: 40, clientX: 900 });
    const before = drive(mouse, 1);
    canvas.answer = 'yes';
    tell('keydown');
    await settled();
    return paused && before > 0.1 && before < 0.2 && mouse.locked && same(drive(mouse, DT), before);
  },
  async 'a lock that comes when the menu is open is given back, and the race is not paused twice'() {
    const { Game, mouse } = start('yes');
    tell('mousedown', { button: RIGHT });
    Game.paused = true;
    await settled();
    return !mouse.locked && !document.pointerLockElement && !mouse.quiet;
  },
  async 'after a rewind the wheel is straight, whatever the mouse did meanwhile'() {
    const { Game, mouse } = start('yes');
    tell('mousedown', { button: RIGHT });
    await settled();
    tell('mousemove', { movementX: 100, clientX: 600 });
    const turned = drive(mouse, 1);
    Game.state = 'rewind';
    tell('mousemove', { movementX: 100, clientX: 700 });
    const calledOff = mouse.v;
    mouse.centre();
    Game.state = 'race';
    return turned > 0 && same(calledOff, turned) && same(drive(mouse, 1), 0);
  },
  async 'a browser that never locks: the cursor steers after a while'() {
    const { mouse } = start('SecurityError');
    tell('mousedown', { button: RIGHT });
    await settled();
    tell('mousemove', { movementX: 0, clientX: 700 });
    return same(drive(mouse, 1), 0) && same(drive(mouse, 4), 0.5);
  },
};

(async () => {
  let bad = 0;
  for (const [name, test] of Object.entries(tests)) {
    const good = await test();
    if (!good) bad++;
    console.log(good ? 'ok ' : 'BAD', name);
  }
  console.log(bad ? 'NOT OK' : 'ALL OK');
  process.exit(bad ? 1 : 0);
})();
