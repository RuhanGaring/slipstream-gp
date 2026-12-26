// The pictures of an imported track are unpacked right (js/acpics.js): blocks of every way of packing, made up from a fixed
// row of numbers. The sums are those of the reader that was held against another program's pixel by pixel on 2026-12-26.
//   node tools/picstest.js
'use strict';
require('../js/acpics.js');
require('../js/accore.js');
const AC = globalThis.F1AC, SIDE = 32;
let bad = 0;
function ok(what, good, more) {
  if (!good) bad++;
  console.log(`${good ? 'ok  ' : 'FAIL'} ${what}${good || !more ? '' : ': ' + more}`);
}
function numbers(n) {
  let seed = 20261226;
  return Uint8Array.from({ length: n }, () => {
    seed = Math.imul(seed ^ seed >>> 15, 0x2c1b3c6d) + 0x297a2d39 | 0;
    return seed >>> 24;
  });
}
const sumOf = px => px.reduce((h, v) => Math.imul(h ^ v, 16777619) >>> 0, 2166136261).toString(16);
// a dds file of one level: number, the newer head's way of packing
function dds(number, w, h, data) {
  const b = new Uint8Array(148 + data.length), v = new DataView(b.buffer);
  b.set([0x44, 0x44, 0x53, 0x20]);
  [[12, h], [16, w], [28, 1], [80, 4], [128, number]].forEach(([at, n]) => v.setUint32(at, n, true));
  b.set([0x44, 0x58, 0x31, 0x30], 84);
  b.set(data, 148);
  return b;
}

const SUMS = {
  DXT1: '2d28970d', DXT3: '4333eca1', DXT5: '9bfe8f12', BC4: 'a2760864', BC5: 'ab9d5a20', 'BC7 way 0': 'ef6c64f8',
  'BC7 way 1': '650f3f44', 'BC7 way 2': '34f0fd59', 'BC7 way 3': 'f1e2192', 'BC7 way 4': 'bc00699e',
  'BC7 way 5': 'c49281c6', 'BC7 way 6': '3008e4b2', 'BC7 way 7': 'e240ba24', 'BC6 way 0': '35e4994c',
  'BC6 way 1': 'f28b37ed', 'BC6 way 2': '7f162988', 'BC6 way 6': 'ca5b4892', 'BC6 way 10': '3a03cacd',
  'BC6 way 14': 'dc49e8d4', 'BC6 way 18': '819fb1a', 'BC6 way 22': '28bc6c39', 'BC6 way 26': 'd536efcb',
  'BC6 way 30': 'da8fba5e', 'BC6 way 3': '8eca733c', 'BC6 way 7': '9136c4cf', 'BC6 way 11': '8cef812e',
  'BC6 way 15': 'fb2a8583',
};
const WAYS6 = [0, 1, 2, 6, 10, 14, 18, 22, 26, 30, 3, 7, 11, 15];
const kinds = ['DXT1', 'DXT3', 'DXT5', 'BC4', 'BC5'].map(fmt => [fmt, fmt, b => b]);
// (the lowest bits of a block's first byte say which way it is written)
for (let way = 0; way < 8; way++) kinds.push(['BC7 way ' + way, 'BC7', b => b & ~((2 << way) - 1) | 1 << way]);
for (const way of WAYS6) kinds.push(['BC6 way ' + way, 'BC6', b => b & ~(way < 2 ? 3 : 31) | way]);
for (const [name, fmt, first] of kinds) {
  const size = AC.levelSize(SIDE, SIDE, fmt), b = numbers(size), step = size / (SIDE * SIDE / 16);
  for (let k = 0; k < size; k += step) b[k] = first(b[k]);
  const sum = sumOf(AC.pixelsOf(b, 0, SIDE, SIDE, fmt));
  ok(name, sum === SUMS[name], sum);
}

(async () => {
  const large = await AC.texture(dds(98, 256, 256, numbers(256 * 256)), 128);
  ok('a BC7 picture too large, with no smaller copies, is kept', large && large.w === 128 && large.levels.length === 6);
  const odd = await AC.texture(dds(71, 30, 18, numbers(8 * 5 * 8)), 128);
  ok('sides that are not whole blocks are made so', odd && odd.w === 32 && odd.h === 20);
  ok('an unknown way of packing is told, not guessed', await AC.texture(dds(96, 64, 64, numbers(4096)), 128) === null);
  console.log(bad ? bad + ' failed' : 'all right');
  process.exitCode = bad ? 1 : 0;
})();
