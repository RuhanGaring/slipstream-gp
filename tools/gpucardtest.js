// Which graphics chip is told from its name, and who gets the notice about an idle card (js/gpucard.js).
//   node tools/gpucardtest.js
'use strict';
const store = new Map();
globalThis.localStorage = { getItem: k => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, v) };
globalThis.F1 = {};
let renderer = '';
const GL = { getExtension: () => ({ loseContext() {} }), getParameter: () => renderer };
globalThis.document = {
  createElement: () => ({ getContext: () => (renderer ? GL : null) }),
};
const CHROME = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/159.0';
const FIREFOX = 'Mozilla/5.0 (Windows NT 10.0; rv:150.0) Firefox/150.0';
const MAC = 'Mozilla/5.0 (Macintosh; Intel Mac OS X) Chrome/159.0', PHONE = 'Mozilla/5.0 (Linux; Android 16) Chrome/159.0 Mobile';

let failed = 0;
function check(name, got, want) {
  const good = got === want;
  if (!good) failed++;
  console.log(good ? 'ok ' : 'BAD', name, good ? '' : `${got}, not ${want}`);
}
const d3d = (maker, name) => `ANGLE (${maker}, ${name} (0x00002520) Direct3D11 vs_5_0 ps_5_0, D3D11)`;
// a page newly opened on this chip
function notice(name, agent = CHROME) {
  renderer = name;
  delete require.cache[require.resolve('../js/gpucard.js')];
  require('../js/gpucard.js');
  return globalThis.F1.GpuCard.notice(agent);
}

const INTEL = d3d('Intel', 'Intel(R) UHD Graphics'), RTX = d3d('NVIDIA', 'NVIDIA GeForce RTX 3060 Laptop GPU');
const KINDS = [
  [RTX, 'card'], [d3d('AMD', 'AMD Radeon RX 6600M'), 'card'], [d3d('Intel', 'Intel(R) Arc(TM) A770 Graphics'), 'card'],
  [INTEL, 'builtin'], [d3d('Intel', 'Intel(R) Iris(R) Xe Graphics'), 'builtin'], [d3d('Intel', 'Intel(R) Arc(TM) 140V GPU'), 'builtin'],
  [d3d('AMD', 'AMD Radeon(TM) Graphics'), 'builtin'], [d3d('AMD', 'AMD Radeon 780M Graphics'), 'builtin'],
  ['ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero) (0x0000C0DE)), SwiftShader driver)', 'software'],
  ['ANGLE (Apple, ANGLE Metal Renderer: Apple M3, Unspecified Version)', 'unknown'], ['Adreno (TM) 740', 'unknown'],
];
notice(INTEL);
const { kindOf, shortName } = globalThis.F1.GpuCard;
for (const [name, kind] of KINDS) check(shortName(name), kindOf(name), kind);
check('the short name', shortName(INTEL), 'Intel UHD Graphics');

check('built-in, Windows: asks', notice(INTEL).title, 'Do you have a graphics card?');
check('  and leads into Windows', notice(INTEL).windows, true);
const flags = scheme => `${scheme}://flags/#force-high-performance-gpu`;
const ADDRESS = [
  ['Chrome', CHROME, flags('chrome')], ['Edge', CHROME + ' Edg/160.0', flags('edge')], ['Opera', CHROME + ' OPR/140.0', flags('opera')],
  ['Brave', CHROME + ' Brave/', flags('brave')], ['Vivaldi', CHROME + ' Vivaldi/8.0', flags('vivaldi')], ['Firefox', FIREFOX, undefined],
  ['your browser', 'Something/1.0 (Windows NT 10.0)', undefined],
];
for (const [name, agent, address] of ADDRESS) {
  const { copy, steps } = notice(INTEL, agent);
  check(`${name}: its own address`, copy, address);
  check('  that first, Windows last', steps.findIndex(step => step.includes(`choose ${name} in the list`)), address ? 2 : 0);
}
check('acceleration off, Edge', notice('', CHROME + ' Edg/160.0').copy, 'edge://settings/system/manageSystem');
check('acceleration off, Firefox: by searching', notice('', FIREFOX).steps[0].includes('search for'), true);
check('built-in, a Mac: nothing', notice(INTEL, MAC), null);
check('a phone: nothing', notice('Adreno (TM) 740', PHONE), null);
check('no 3D at all: acceleration is off', notice('').title, 'Graphics acceleration is off');
check('drawn by the processor: the same', notice(KINDS[8][0], MAC).title, 'Graphics acceleration is off');
check('the card in use: nothing', notice(RTX), null);
check('then built-in: certain', notice(INTEL).title, 'Your fast graphics card is not in use');
check('  and names the card', notice(INTEL).text.includes('NVIDIA GeForce RTX 3060 Laptop GPU'), true);
store.set('slip_card_quiet', '1');
check('not again: nothing', notice(INTEL), null);
console.log(failed ? 'NOT OK' : 'ALL OK');
process.exit(failed ? 1 : 0);
