// The pictures in an imported track's files (js/accore.js) as plain pixels: red, green, blue and alpha, a byte each.
// Mod makers pack their pictures in blocks of four by four pixels, in one of several ways (DXT1 to DXT5, BC4 to BC7). A
// graphics card reads most of them as they are, but a picture that is too large, or has no smaller copies in its file, has
// to be unpacked first. Runs in the import's worker, and in the page, where js/r3-ac.js measures how light a road is.
(function acPics(G) {
  'use strict';
  const AC = G.F1AC = G.F1AC || {};
  AC.picsSrc = acPics;

  // ---------- the head of a dds file ----------
  // bytes a block
  const BLOCK = { DXT1: 8, DXT3: 16, DXT5: 16, BC4: 8, BC5: 16, BC6: 16, BC7: 16 };
  // the way of packing by its four letters, and by its number in the newer kind of head
  const BY_LETTERS = {
    DXT1: 'DXT1', DXT2: 'DXT3', DXT3: 'DXT3', DXT4: 'DXT5', DXT5: 'DXT5',
    ATI1: 'BC4', BC4U: 'BC4', ATI2: 'BC5', BC5U: 'BC5',
  };
  const BY_NUMBER = {
    71: 'DXT1', 72: 'DXT1', 74: 'DXT3', 75: 'DXT3', 77: 'DXT5', 78: 'DXT5',
    80: 'BC4', 83: 'BC5', 95: 'BC6', 98: 'BC7', 99: 'BC7',
  };
  // pictures that are not packed: bits a pixel, and which of them are red, green, blue and alpha
  const RGBA = [32, [0xff, 0xff00, 0xff0000, 0xff000000]];
  const BGRA = [32, [0xff0000, 0xff00, 0xff, 0xff000000]];
  const BGRX = [32, [0xff0000, 0xff00, 0xff, 0]];
  const PLAIN = {
    24: [32, [0x3ff, 0xffc00, 0x3ff00000, 0xc0000000]],
    28: RGBA, 29: RGBA, 87: BGRA, 91: BGRA, 88: BGRX, 93: BGRX,
    49: [16, [0xff, 0xff00, 0, 0]],
    61: [8, [0xff, 0, 0, 0]],
    65: [8, [0, 0, 0, 0xff]],
    85: [16, [0xf800, 0x7e0, 0x1f, 0]],
    86: [16, [0x7c00, 0x3e0, 0x1f, 0x8000]],
    115: [16, [0xf00, 0xf0, 0xf, 0xf000]],
  };
  const HALVES = { letters: 113, number: 10 }; // (a half float for each channel)

  function ddsHead(b) {
    if (b.length < 128 || String.fromCharCode(b[0], b[1], b[2], b[3]) !== 'DDS ') return null;
    const v = new DataView(b.buffer, b.byteOffset, b.byteLength), at = k => v.getUint32(k, true);
    const head = { w: at(16), h: at(12), mips: Math.max(1, at(28)), off: 128, fmt: null, halves: false, bits: 0, mask: null };
    if (!(at(80) & 4)) {
      head.bits = at(88);
      head.mask = [at(92), at(96), at(100), at(104)];
      return head;
    }
    const letters = String.fromCharCode(b[84], b[85], b[86], b[87]);
    if (letters === 'DX10' && b.length >= 148) {
      const number = at(128);
      head.off = 148;
      head.fmt = BY_NUMBER[number] || null;
      head.halves = number === HALVES.number;
      if (PLAIN[number]) [head.bits, head.mask] = PLAIN[number];
    } else {
      head.fmt = BY_LETTERS[letters] || null;
      head.halves = at(84) === HALVES.letters;
    }
    return head;
  }
  const levelSize = (w, h, fmt) => Math.max(1, (w + 3) >> 2) * Math.max(1, (h + 3) >> 2) * BLOCK[fmt];

  // ---------- the older blocks ----------
  // read(b, off, px) fills px with the 16 pixels of the block at off; here every block of a level is read and laid in its place
  function eachBlock(b, off, w, h, bytes, read) {
    const out = new Uint8ClampedArray(w * h * 4), px = new Uint8ClampedArray(64);
    for (let by = 0; by < h; by += 4) {
      for (let bx = 0; bx < w; bx += 4, off += bytes) {
        read(b, off, px);
        const wide = Math.min(4, w - bx) * 4;
        for (let y = 0; y < 4 && by + y < h; y++) {
          const to = ((by + y) * w + bx) * 4;
          for (let k = 0; k < wide; k++) out[to + k] = px[y * 16 + k];
        }
      }
    }
    return out;
  }

  // One channel in eight bytes: two ends, and for each pixel three bits that say which of eight values between them it has.
  const steps = new Uint8Array(8);
  function channel(b, off, px, c) {
    const p = b[off], q = b[off + 1], n = p > q ? 7 : 5;
    steps[0] = p;
    steps[1] = q;
    for (let k = 1; k < n; k++) steps[k + 1] = ((n - k) * p + k * q) / n;
    if (n === 5) {
      steps[6] = 0;
      steps[7] = 255;
    }
    for (let k = 0; k < 16; k++) {
      const bit = k * 3, from = off + 2 + (bit >> 3), next = (bit & 7) > 5 ? b[from + 1] << 8 : 0;
      px[k * 4 + c] = steps[(b[from] | next) >> (bit & 7) & 7];
    }
  }

  // The colours of DXT1, 3 and 5: two ends of 16 bits, and two bits a pixel. (black: DXT1's second way, whose fourth colour is clear)
  const four = new Uint8Array(16);
  function colours(b, off, px, black) {
    const ends = [b[off] | b[off + 1] << 8, b[off + 2] | b[off + 3] << 8], clear = black && ends[0] <= ends[1];
    ends.forEach((v, k) => {
      four[k * 4] = (v >> 11 & 31) * 255 / 31;
      four[k * 4 + 1] = (v >> 5 & 63) * 255 / 63;
      four[k * 4 + 2] = (v & 31) * 255 / 31;
    });
    for (let c = 0; c < 3; c++) {
      const p = four[c], q = four[4 + c];
      four[8 + c] = clear ? (p + q) / 2 : (2 * p + q) / 3;
      four[12 + c] = clear ? 0 : (p + 2 * q) / 3;
    }
    for (let k = 0; k < 16; k++) {
      const s = b[off + 4 + (k >> 2)] >> (k & 3) * 2 & 3;
      for (let c = 0; c < 3; c++) px[k * 4 + c] = four[s * 4 + c];
      px[k * 4 + 3] = clear && s === 3 ? 0 : 255;
    }
  }

  const READ = {
    DXT1: (b, off, px) => colours(b, off, px, true),
    DXT3(b, off, px) {
      colours(b, off + 8, px, false);
      for (let k = 0; k < 16; k++) px[k * 4 + 3] = (b[off + (k >> 1)] >> (k & 1) * 4 & 15) * 17;
    },
    DXT5(b, off, px) {
      colours(b, off + 8, px, false);
      channel(b, off, px, 3);
    },
    // (one channel, shown as grey)
    BC4(b, off, px) {
      channel(b, off, px, 0);
      for (let k = 0; k < 64; k += 4) {
        px[k + 1] = px[k + 2] = px[k];
        px[k + 3] = 255;
      }
    },
    // (red and green)
    BC5(b, off, px) {
      channel(b, off, px, 0);
      channel(b, off + 8, px, 1);
      for (let k = 0; k < 64; k += 4) {
        px[k + 2] = 0;
        px[k + 3] = 255;
      }
    },
  };

  // ---------- BC6 and BC7 ----------
  // The pixels of a block fall into one to three groups by one of 64 fixed patterns, and the colours of a group lie on the
  // line between its two ends. Each block says for itself in which of several ways its 128 bits are used.
  const hexes = (text, n) => text.match(new RegExp(`.{${n}}`, 'g')).map(v => parseInt(v, 16));
  // the patterns for two groups, a bit a pixel, and for three, two bits a pixel
  const TWO = hexes('cccc8888eeeeecc8c880feecfec8ec80c800ffecfe80e800ffe8ff00fff0f000f710008e710008ce008c731031008cce'
    + '088c31106666366c17e80ff0718e399caaaaf0f05a5a33cc3c3c55aa9696a55a73ce13c8324c3bdc6996c33c99660660'
    + '027204e44e402720c936936c39c6639c93369cc6817ee718ccf00fcc7744ee22', 4);
  const THREE = hexes('aa6850506a5a50405a5a42005450a0a8a5a50000a0a050505555a0a05a5a5050aa550000aa555500aaaa550090909090'
    + '94949494a4a4a4a4a9a594502a0a4250a59450400a425054a5a5a50055a0a0a0a8a854546a6a4040a4a450001a1a0500'
    + '0050a4a4aaa590901469691469691400a08585a0aa82141450a4a4506a5a0200a9a580005090a0a8a8a0905024242424'
    + '00aa5500249249242449922450a50a50500aa550aaaa444466660000a5a0a5a050a050a06928692844aaaa4466666600'
    + 'aa44444454a854a89580958096969600a85454a880959580aa14141496960000aaaa1414a05050a0a0a5a5a096000000'
    + '40804080a9a8a9a8aaaaaa442a4a5254', 8);
  // the pixel of the second and of the third group whose place is written a bit short (as the block's first pixel's is)
  const SHORT_TWO = hexes('fffffffffffffffff282288f28228822ff6828ff28222ff66268ff22fffff22f', 1);
  const SHORT_THREE = [
    hexes('33ff83ff88666533338f336a588685ff8f356a8ff3f5ffff3f55585a5a8dfc33', 1),
    hexes('f883ff38fffffff8f8f3f8f83f6affa8f3faa89a6f8f3668f3ffffffffff3ff8', 1),
  ];
  // how far along the line each place is, in sixty-fourths, for places of two, three and four bits
  const MIX = {
    2: [0, 21, 43, 64],
    3: [0, 9, 18, 27, 37, 46, 55, 64],
    4: [0, 4, 9, 13, 17, 21, 26, 30, 34, 38, 43, 47, 51, 55, 60, 64],
  };
  const mix = (p, q, m) => (p * (64 - m) + q * m + 32) >> 6;
  const groupOf = (groups, pattern, k) => {
    if (groups === 1) return 0;
    return groups === 2 ? TWO[pattern] >> k & 1 : THREE[pattern] >>> 2 * k & 3;
  };
  const isShort = (groups, pattern, k) => k === 0 || (groups === 2 && k === SHORT_TWO[pattern])
    || (groups === 3 && (k === SHORT_THREE[0][pattern] || k === SHORT_THREE[1][pattern]));

  // the bits of a block, from its lowest on
  const bitsOf = { b: null, from: 0, at: 0 };
  function open(b, off) {
    bitsOf.b = b;
    bitsOf.from = off;
    bitsOf.at = 0;
  }
  function bits(n) {
    const o = bitsOf.from + (bitsOf.at >> 3), v = (bitsOf.b[o] | bitsOf.b[o + 1] << 8) >> (bitsOf.at & 7);
    bitsOf.at += n;
    return v & (1 << n) - 1;
  }

  // BC7's eight ways: groups; the bits of the pattern, of the channel that changes place with alpha, of the choice between two
  // sets of places; of a colour and of alpha in an end; a lowest bit for each end, or for each group; the bits of the two sets
  const WAYS7 = [
    { groups: 3, pattern: 4, swap: 0, pick: 0, colour: 4, alpha: 0, low: 1, shared: 0, first: 3, second: 0 },
    { groups: 2, pattern: 6, swap: 0, pick: 0, colour: 6, alpha: 0, low: 0, shared: 1, first: 3, second: 0 },
    { groups: 3, pattern: 6, swap: 0, pick: 0, colour: 5, alpha: 0, low: 0, shared: 0, first: 2, second: 0 },
    { groups: 2, pattern: 6, swap: 0, pick: 0, colour: 7, alpha: 0, low: 1, shared: 0, first: 2, second: 0 },
    { groups: 1, pattern: 0, swap: 2, pick: 1, colour: 5, alpha: 6, low: 0, shared: 0, first: 2, second: 3 },
    { groups: 1, pattern: 0, swap: 2, pick: 0, colour: 7, alpha: 8, low: 0, shared: 0, first: 2, second: 2 },
    { groups: 1, pattern: 0, swap: 0, pick: 0, colour: 7, alpha: 7, low: 1, shared: 0, first: 4, second: 0 },
    { groups: 2, pattern: 6, swap: 0, pick: 0, colour: 5, alpha: 5, low: 1, shared: 0, first: 2, second: 0 },
  ];
  const ends7 = new Int32Array(24), first7 = new Uint8Array(16), second7 = new Uint8Array(16);
  // the ends of every group, each channel spread over a whole byte
  function readEnds7(way) {
    const count = way.groups * 2, more = way.low | way.shared, size = c => (c < 3 ? way.colour : way.alpha);
    for (let c = 0; c < 4; c++) for (let e = 0; e < count; e++) ends7[e * 4 + c] = size(c) ? bits(size(c)) : 255;
    let low = 0;
    for (let e = 0; e < count; e++) {
      if (way.low || (way.shared && !(e & 1))) low = bits(1);
      for (let c = 0; c < 4; c++) {
        if (!size(c)) continue;
        const n = size(c) + more, v = (more ? ends7[e * 4 + c] << 1 | low : ends7[e * 4 + c]) << 8 - n;
        ends7[e * 4 + c] = v | v >> n;
      }
    }
  }
  READ.BC7 = (b, off, px) => {
    const n = WAYS7.findIndex((_, k) => b[off] >> k & 1), way = WAYS7[n];
    if (!way) {
      px.fill(0);
      return;
    }
    open(b, off);
    bits(n + 1);
    const pattern = bits(way.pattern), swap = bits(way.swap), pick = bits(way.pick);
    readEnds7(way);
    for (let k = 0; k < 16; k++) first7[k] = MIX[way.first][bits(isShort(way.groups, pattern, k) ? way.first - 1 : way.first)];
    if (way.second) for (let k = 0; k < 16; k++) second7[k] = MIX[way.second][bits(k ? way.second : way.second - 1)];
    const other = way.second ? second7 : first7, forColour = pick ? other : first7, forAlpha = pick ? first7 : other;
    for (let k = 0; k < 16; k++) {
      const e = groupOf(way.groups, pattern, k) * 8;
      for (let c = 0; c < 4; c++) px[k * 4 + c] = mix(ends7[e + c], ends7[e + 4 + c], c < 3 ? forColour[k] : forAlpha[k]);
      if (!swap) continue;
      const alpha = px[k * 4 + 3];
      px[k * 4 + 3] = px[k * 4 + swap - 1];
      px[k * 4 + swap - 1] = alpha;
    }
  };

  // BC6 holds half floats, for light brighter than white too, in one or two groups. Its fourteen ways differ in where the bits
  // of the ends lie: r, g, b with the end's number, then ":5" its five lowest bits, ".4" bit 4 alone, "~10-15" those bits
  // written backwards. (size: the bits of the first end; steps: those of the others in r, g and b; whole: the others are ends
  // themselves and not steps away from the first)
  const WAYS6 = {
    0: {
      size: 10, steps: [5, 5, 5],
      at: 'g2.4 b2.4 b3.4 r0:10 g0:10 b0:10 r1:5 g3.4 g2:4 g1:5 b3.0 g3:4 b1:5 b3.1 b2:4 r2:5 b3.2 r3:5 b3.3',
    },
    1: {
      size: 7, steps: [6, 6, 6],
      at: 'g2.5 g3.4 g3.5 r0:7 b3.0 b3.1 b2.4 g0:7 b2.5 b3.2 g2.4 b0:7 b3.3 b3.5 b3.4 r1:6 g2:4 g1:6 g3:4 b1:6 b2:4 r2:6 r3:6',
    },
    2: {
      size: 11, steps: [5, 4, 4],
      at: 'r0:10 g0:10 b0:10 r1:5 r0.10 g2:4 g1:4 g0.10 b3.0 g3:4 b1:4 b0.10 b3.1 b2:4 r2:5 b3.2 r3:5 b3.3',
    },
    6: {
      size: 11, steps: [4, 5, 4],
      at: 'r0:10 g0:10 b0:10 r1:4 r0.10 g3.4 g2:4 g1:5 g0.10 g3:4 b1:4 b0.10 b3.1 b2:4 r2:4 b3.0 b3.2 r3:4 g2.4 b3.3',
    },
    10: {
      size: 11, steps: [4, 4, 5],
      at: 'r0:10 g0:10 b0:10 r1:4 r0.10 b2.4 g2:4 g1:4 g0.10 b3.0 g3:4 b1:5 b0.10 b2:4 r2:4 b3.1 b3.2 r3:4 b3.4 b3.3',
    },
    14: { size: 9, steps: [5, 5, 5], at: 'r0:9 b2.4 g0:9 g2.4 b0:9 b3.4 r1:5 g3.4 g2:4 g1:5 b3.0 g3:4 b1:5 b3.1 b2:4 r2:5 b3.2 r3:5 b3.3' },
    18: { size: 8, steps: [6, 5, 5], at: 'r0:8 g3.4 b2.4 g0:8 b3.2 g2.4 b0:8 b3.3 b3.4 r1:6 g2:4 g1:5 b3.0 g3:4 b1:5 b3.1 b2:4 r2:6 r3:6' },
    22: {
      size: 8, steps: [5, 6, 5],
      at: 'r0:8 b3.0 b2.4 g0:8 g2.5 g2.4 b0:8 g3.5 b3.4 r1:5 g3.4 g2:4 g1:6 g3:4 b1:5 b3.1 b2:4 r2:5 b3.2 r3:5 b3.3',
    },
    26: {
      size: 8, steps: [5, 5, 6],
      at: 'r0:8 b3.1 b2.4 g0:8 b2.5 g2.4 b0:8 b3.5 b3.4 r1:5 g3.4 g2:4 g1:5 b3.0 g3:4 b1:6 b2:4 r2:5 b3.2 r3:5 b3.3',
    },
    30: {
      size: 6, steps: [6, 6, 6], whole: true,
      at: 'r0:6 g3.4 b3.0 b3.1 b2.4 g0:6 g2.5 b2.5 b3.2 g2.4 b0:6 g3.5 b3.3 b3.5 b3.4 r1:6 g2:4 g1:6 g3:4 b1:6 b2:4 r2:6 r3:6',
    },
    3: { size: 10, steps: [10, 10, 10], whole: true, at: 'r0:10 g0:10 b0:10 r1:10 g1:10 b1:10' },
    7: { size: 11, steps: [9, 9, 9], at: 'r0:10 g0:10 b0:10 r1:9 r0.10 g1:9 g0.10 b1:9 b0.10' },
    11: { size: 12, steps: [8, 8, 8], at: 'r0:10 g0:10 b0:10 r1:8 r0~10-11 g1:8 g0~10-11 b1:8 b0~10-11' },
    15: { size: 16, steps: [4, 4, 4], at: 'r0:10 g0:10 b0:10 r1:4 r0~10-15 g1:4 g0~10-15 b1:4 b0~10-15' },
  };
  // a way's bits in the order they come, each as [place among the twelve values of the ends, bit]
  function inOrder(text) {
    const out = [];
    for (const word of text.split(' ')) {
      const [, c, end, how, a, z] = /^([rgb])(\d)([:.~])(\d+)(?:-(\d+))?$/.exec(word), place = +end * 3 + 'rgb'.indexOf(c);
      if (how === '.') out.push([place, +a]);
      else if (how === ':') for (let k = 0; k < +a; k++) out.push([place, k]);
      else for (let k = +z; k >= +a; k--) out.push([place, k]);
    }
    return out;
  }
  for (const way of Object.values(WAYS6)) way.order = inOrder(way.at);

  // a half float as a byte: nought and below black, one and above white
  function halfByte(v) {
    const e = v >> 10 & 31, m = v & 1023;
    if (v & 0x8000) return 0;
    if (e > 14) return 255;
    return (e ? (1024 + m) * 2 ** (e - 25) : m * 2 ** -24) * 255;
  }
  // an end's bits spread over the whole range
  function spread(v, n) {
    if (n >= 15 || !v) return v;
    return v === (1 << n) - 1 ? 0xffff : ((v << 16) + 0x8000) >>> n;
  }
  const ends6 = new Int32Array(12);
  READ.BC6 = (b, off, px) => {
    open(b, off);
    let n = bits(2);
    if (n > 1) n |= bits(3) << 2;
    const way = WAYS6[n], groups = n < 2 || (n & 3) === 2 ? 2 : 1;
    px.fill(255);
    if (!way) {
      for (let k = 0; k < 64; k++) if ((k & 3) < 3) px[k] = 0;
      return;
    }
    ends6.fill(0);
    for (const [place, bit] of way.order) ends6[place] |= bits(1) << bit;
    const pattern = groups === 2 ? bits(5) : 0, size = groups === 2 ? 3 : 4;
    if (!way.whole) {
      for (let e = 3; e < 12; e++) {
        const up = 32 - way.steps[e % 3], step = ends6[e] << up >> up;
        ends6[e] = (step + ends6[e % 3]) & (1 << way.size) - 1;
      }
    }
    for (let e = 0; e < 12; e++) ends6[e] = spread(ends6[e], way.size);
    for (let k = 0; k < 16; k++) {
      const m = MIX[size][bits(isShort(groups, pattern, k) ? size - 1 : size)], e = groupOf(groups, pattern, k) * 6;
      for (let c = 0; c < 3; c++) px[k * 4 + c] = halfByte(mix(ends6[e + c], ends6[e + 3 + c], m) * 31 >> 6);
    }
  };

  // ---------- what the others ask for ----------
  // the plain pixels of the level of w by h that begins at off
  const pixelsOf = (b, off, w, h, fmt) => eachBlock(b, off, w, h, BLOCK[fmt], READ[fmt]);

  // the plain pixels of a file that is not packed, by its head; null where it is cut short or of a kind not known here
  function plainPixels(b, head) {
    const n = head.w * head.h, out = new Uint8ClampedArray(n * 4);
    if (head.halves) {
      if (head.off + n * 8 > b.length) return null;
      for (let k = 0, p = head.off; k < n * 4; k++, p += 2) out[k] = halfByte(b[p] | b[p + 1] << 8);
      return out;
    }
    const bytes = head.bits >> 3;
    if (bytes < 1 || bytes > 4 || head.off + n * bytes > b.length) return null;
    const part = head.mask.map(m => {
      if (!m) return null;
      const shift = 31 - Math.clz32(m & -m);
      return { shift, most: m >>> shift };
    });
    for (let k = 0, p = head.off; k < n; k++, p += bytes) {
      let v = 0;
      for (let q = 0; q < bytes; q++) v |= b[p + q] << 8 * q;
      // (a missing colour is the red one's grey, a missing alpha solid)
      for (let c = 0; c < 4; c++) {
        const one = part[c];
        if (one) out[k * 4 + c] = (v >>> one.shift & one.most) * 255 / one.most;
        else if (c === 3) out[k * 4 + c] = 255;
        else out[k * 4 + c] = part[0] ? out[k * 4] : 0;
      }
    }
    return out;
  }
  Object.assign(AC, { ddsHead, levelSize, pixelsOf, plainPixels });
})(typeof self !== 'undefined' ? self : globalThis);
