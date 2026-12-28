// BC7 (BPTC) texture compression for the car textures, done on the player's own machine.
//
// Why: the nine car models carry about fifty 2048 x 2048 colour textures. Uploaded as plain RGBA
// they take about 1.07 GB of video memory, which on a 6 GB laptop GPU (with Windows, the browser
// and other apps holding 1 GB or more) runs the card out of memory mid-race, and the driver then
// pages textures in and out: the 0.3 to 2 s "render" freezes. BC7 is a quarter of the size
// (8 bits a pixel) and near-lossless, and every desktop GPU decodes it in hardware.
//
// How: the downloaded files stay the same small WebP. The first time a texture is seen, worker
// threads decode it, build its mipmaps (in linear light for colour maps) and encode every level;
// the result goes into IndexedDB, so every later load takes the compressed copy straight away,
// without even decoding the WebP. Until a texture's copy is ready the game uses the plain one.
// A texture that takes too long to pack comes with the game ready packed (shipped, tools/packtex.py).
//
// The encoder: BC7 mode 6 (one subset, RGBA endpoints of 7 bits plus a shared low bit each, 16
// levels between them), endpoints from the block's principal axis, then two rounds of
// least-squares refitting with the best low bits. Mode 6 alone keeps smooth paint and gradients
// at about 45 dB; sharp three-colour corners (thin lettering) are where it is weakest.
//
// encodeBC7 and buildMips are plain functions without closures over this file, so the worker
// is made from their source text (it works from file:// too, as the other workers do).
(function (G) {
  'use strict';

  // ---- the encoder (also run inside the workers: no outside references) ----
  function encodeBC7(src, w, h, out, outOff) {
    const W = [0, 4, 9, 13, 17, 21, 26, 30, 34, 38, 43, 47, 51, 55, 60, 64];
    const bw = (w + 3) >> 2, bh = (h + 3) >> 2;
    const px = new Float32Array(64), q = new Int32Array(8), idx = new Uint8Array(16), best = new Uint8Array(16);
    const e = new Float32Array(8), pal = new Float32Array(64);
    let o = outOff || 0;
    // quantize endpoint pair a (4) / b (4) floats to 7 bits + p-bit each, best of the four p choices
    // given the current indices; returns the squared error, leaves endpoints in q, indices in idx
    function fit(a0, a1, a2, a3, b0, b1, b2, b3) {
      let bestErr = 1e30;
      for (let pa = 0; pa < 2; pa++) for (let pb = 0; pb < 2; pb++) {
        const qa0 = Math.max(0, Math.min(127, Math.round((a0 - pa) / 2))), qa1 = Math.max(0, Math.min(127, Math.round((a1 - pa) / 2))),
          qa2 = Math.max(0, Math.min(127, Math.round((a2 - pa) / 2))), qa3 = Math.max(0, Math.min(127, Math.round((a3 - pa) / 2)));
        const qb0 = Math.max(0, Math.min(127, Math.round((b0 - pb) / 2))), qb1 = Math.max(0, Math.min(127, Math.round((b1 - pb) / 2))),
          qb2 = Math.max(0, Math.min(127, Math.round((b2 - pb) / 2))), qb3 = Math.max(0, Math.min(127, Math.round((b3 - pb) / 2)));
        const A0 = qa0 * 2 + pa, A1 = qa1 * 2 + pa, A2 = qa2 * 2 + pa, A3 = qa3 * 2 + pa, B0 = qb0 * 2 + pb, B1 = qb1 * 2 + pb, B2 = qb2 * 2 + pb, B3 = qb3 * 2 + pb;
        for (let k = 0; k < 16; k++) { const wk = W[k], wa = 64 - wk;
          pal[k * 4] = (wa * A0 + wk * B0 + 32) >> 6; pal[k * 4 + 1] = (wa * A1 + wk * B1 + 32) >> 6; pal[k * 4 + 2] = (wa * A2 + wk * B2 + 32) >> 6; pal[k * 4 + 3] = (wa * A3 + wk * B3 + 32) >> 6; }
        // indices: project on the endpoint line for a first guess, then check the neighbours
        const d0 = B0 - A0, d1 = B1 - A1, d2 = B2 - A2, d3 = B3 - A3, dd = d0 * d0 + d1 * d1 + d2 * d2 + d3 * d3;
        let err = 0;
        for (let i = 0; i < 16; i++) {
          const p0 = px[i * 4], p1 = px[i * 4 + 1], p2 = px[i * 4 + 2], p3 = px[i * 4 + 3];
          let t = dd > 0 ? ((p0 - A0) * d0 + (p1 - A1) * d1 + (p2 - A2) * d2 + (p3 - A3) * d3) / dd : 0;
          let g = Math.round(Math.max(0, Math.min(1, t)) * 15); let lo = Math.max(0, g - 1), hi = Math.min(15, g + 1), bk = g, be = 1e30;
          for (let k = lo; k <= hi; k++) { const x0 = p0 - pal[k * 4], x1 = p1 - pal[k * 4 + 1], x2 = p2 - pal[k * 4 + 2], x3 = p3 - pal[k * 4 + 3]; const ee = x0 * x0 + x1 * x1 + x2 * x2 + x3 * x3; if (ee < be) { be = ee; bk = k; } }
          best[i] = bk; err += be;
          if (err >= bestErr) break;
        }
        if (err < bestErr) { bestErr = err; q[0] = qa0; q[1] = qa1; q[2] = qa2; q[3] = qa3; q[4] = qb0; q[5] = qb1; q[6] = qb2; q[7] = qb3; q.pa = pa; q.pb = pb; idx.set(best); }
      }
      return bestErr;
    }
    // ---- the other modes (1, 5, 7), for the blocks mode 6 does badly ----
    const P2 = [0xCCCC, 0x8888, 0xEEEE, 0xECC8, 0xC880, 0xFEEC, 0xFEC8, 0xEC80, 0xC800, 0xFFEC, 0xFE80, 0xE800, 0xFFE8, 0xFF00, 0xFFF0, 0xF000,
      0xF710, 0x008E, 0x7100, 0x08CE, 0x008C, 0x7310, 0x3100, 0x8CCE, 0x088C, 0x3110, 0x6666, 0x366C, 0x17E8, 0x0FF0, 0x718E, 0x399C,
      0xAAAA, 0xF0F0, 0x5A5A, 0x33CC, 0x3C3C, 0x55AA, 0x9696, 0xA55A, 0x73CE, 0x13C8, 0x324C, 0x3BDC, 0x6996, 0xC33C, 0x9966, 0x0660,
      0x0272, 0x04E4, 0x4E40, 0x2720, 0xC936, 0x936C, 0x39C6, 0x639C, 0x9336, 0x9CC6, 0x817E, 0xE718, 0xCCF0, 0x0FCC, 0x7744, 0xEE22];
    const A2 = [15, 15, 15, 15, 15, 15, 15, 15, 15, 15, 15, 15, 15, 15, 15, 15, 15, 2, 8, 2, 2, 8, 8, 15, 2, 8, 2, 2, 8, 8, 2, 2,
      15, 15, 6, 8, 2, 8, 15, 15, 2, 8, 2, 2, 2, 15, 15, 6, 6, 2, 6, 8, 15, 15, 2, 2, 15, 15, 15, 15, 15, 2, 2, 15];
    const W2 = [0, 21, 43, 64], W3 = [0, 9, 18, 27, 37, 46, 55, 64];
    // n-bit endpoint value (p-bit included as its lowest bit when p >= 0) nearest to t, and what it expands to
    const qv = (t, nb, p) => {
      const top = (1 << nb) - 1; let u = Math.round(t * top / 255), best = 0, be = 1e9;
      for (let d = -2; d <= 2; d++) { const c = Math.max(0, Math.min(top, u + d)); if (p >= 0 && (c & 1) !== p) continue; const x = (c << (8 - nb)) | (c >> (2 * nb - 8)); const e = Math.abs(x - t); if (e < be) { be = e; best = c; } }
      return best;
    };
    const ex = (c, nb) => (c << (8 - nb)) | (c >> (2 * nb - 8));
    // fit one subset: pixels list, nch channels (3 or 4: alpha fixed at 255 when 3), nb bits per endpoint
    // value (incl. p-bit), pmode 0 none / 1 shared / 2 unique; returns { err, u: [8], ix: [] }
    function fitSet(list, nch, nb, pmode, Wt, chan0) {
      const n = list.length; if (!n) return { err: 0, u: [0, 0, 0, 0, 0, 0, 0, 0], ix: [], p: [0, 0] };
      const c0 = chan0 || 0, cN = c0 + nch;
      const m = [0, 0, 0, 0];
      for (const i of list) for (let c = c0; c < cN; c++) m[c] += px[i * 4 + c];
      for (let c = c0; c < cN; c++) m[c] /= n;
      const C = [[0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0]];
      for (const i of list) for (let a = c0; a < cN; a++) for (let b = c0; b < cN; b++) C[a][b] += (px[i * 4 + a] - m[a]) * (px[i * 4 + b] - m[b]);
      let v = [0.5, 0.6, 0.5, 0.3];
      for (let it = 0; it < 6; it++) { const nv = [0, 0, 0, 0]; for (let a = c0; a < cN; a++) for (let b = c0; b < cN; b++) nv[a] += C[a][b] * v[b]; const L = Math.hypot(nv[0], nv[1], nv[2], nv[3]); if (L < 1e-9) break; v = nv.map(x => x / L); }
      let tmin = 1e9, tmax = -1e9; for (const i of list) { let t = 0; for (let c = c0; c < cN; c++) t += (px[i * 4 + c] - m[c]) * v[c]; tmin = Math.min(tmin, t); tmax = Math.max(tmax, t); }
      let ea = [0, 0, 0, 0], eb = [0, 0, 0, 0]; for (let c = c0; c < cN; c++) { ea[c] = m[c] + v[c] * tmin; eb[c] = m[c] + v[c] * tmax; }
      let best = null;
      const tryEnds = (ea, eb) => {
        const ps = pmode === 0 ? [[-1, -1]] : pmode === 1 ? [[0, 0], [1, 1]] : [[0, 0], [0, 1], [1, 0], [1, 1]];
        for (const [pa, pb] of ps) {
          const ua = [0, 0, 0, 0], ub = [0, 0, 0, 0], xa = [0, 0, 0, 0], xb = [0, 0, 0, 0];
          for (let c = c0; c < cN; c++) { ua[c] = qv(Math.max(0, Math.min(255, ea[c])), nb, pa); ub[c] = qv(Math.max(0, Math.min(255, eb[c])), nb, pb); xa[c] = ex(ua[c], nb); xb[c] = ex(ub[c], nb); }
          let err = 0; const ix = [];
          for (const i of list) { let bk = 0, be = 1e18;
            for (let k = 0; k < Wt.length; k++) { const wk = Wt[k]; let e2 = 0; for (let c = c0; c < cN; c++) { const d = px[i * 4 + c] - (((64 - wk) * xa[c] + wk * xb[c] + 32) >> 6); e2 += d * d; } if (e2 < be) { be = e2; bk = k; } }
            ix.push(bk); err += be; if (best && err >= best.err) break; }
          if (!best || err < best.err) best = { err, ua, ub, ix, p: [pa, pb] };
        }
      };
      tryEnds(ea, eb);
      // one least-squares refit
      if (best && best.ix.length === n && best.err > 0) {
        let aa = 0, ab = 0, bb = 0; const ax = [0, 0, 0, 0], bx = [0, 0, 0, 0];
        list.forEach((i, j) => { const t = Wt[best.ix[j]] / 64, s = 1 - t; aa += s * s; ab += s * t; bb += t * t; for (let c = c0; c < cN; c++) { ax[c] += s * px[i * 4 + c]; bx[c] += t * px[i * 4 + c]; } });
        const det = aa * bb - ab * ab;
        if (Math.abs(det) > 1e-9) { const na = [0, 0, 0, 0], nbv = [0, 0, 0, 0]; for (let c = c0; c < cN; c++) { na[c] = (ax[c] * bb - bx[c] * ab) / det; nbv[c] = (bx[c] * aa - ax[c] * ab) / det; } tryEnds(na, nbv); }
      }
      return best;
    }
    // bit writer
    function packer() { const words = [0, 0, 0, 0]; let pos = 0;
      return { w(v, n) { while (n > 0) { const wi = pos >> 5, sh = pos & 31, take = Math.min(n, 32 - sh); words[wi] = (words[wi] | ((v & ((1 << take) - 1)) << sh)) >>> 0; v >>>= take; n -= take; pos += take; } },
        bytes() { const b = new Uint8Array(16); for (let k = 0; k < 4; k++) { const v = words[k]; b[k * 4] = v & 255; b[k * 4 + 1] = (v >>> 8) & 255; b[k * 4 + 2] = (v >>> 16) & 255; b[k * 4 + 3] = v >>> 24; } return b; } }; }
    // anchor rule: the index at each subset's anchor must have its top bit clear (flip that subset)
    function anchorFix(r, ibits) { const top = 1 << (ibits - 1), mx = (1 << ibits) - 1;
      if (r.ix.length && (r.ix[r.anchorJ] & top)) { const t = r.ua; r.ua = r.ub; r.ub = t; const tp = r.p[0]; r.p[0] = r.p[1]; r.p[1] = tp; r.ix = r.ix.map(x => mx - x); } }
    function altBlock(px0, err6) {
      let opaque = true; for (let i = 0; i < 16; i++) if (px[i * 4 + 3] !== 255) { opaque = false; break; }
      let bestErr = err6, bestBytes = null;
      // partitions ranked by how well each half sits on a line (cheap: residual after the mean only)
      const rank = [];
      for (let pi = 0; pi < 64; pi++) { const msk = P2[pi]; let e = 0;
        for (let s2 = 0; s2 < 2; s2++) { const mm = [0, 0, 0, 0]; let n = 0; for (let i = 0; i < 16; i++) if (((msk >> i) & 1) === s2) { n++; for (let c = 0; c < 4; c++) mm[c] += px[i * 4 + c]; }
          if (!n) continue; for (let c = 0; c < 4; c++) mm[c] /= n;
          for (let i = 0; i < 16; i++) if (((msk >> i) & 1) === s2) { let d = 0; for (let c = 0; c < 4; c++) d += (px[i * 4 + c] - mm[c]) ** 2; e += d; } }
        rank.push([e, pi]); }
      rank.sort((a, b) => a[0] - b[0]);
      for (const [, pi] of rank.slice(0, 12)) {
        const msk = P2[pi], L0 = [], L1 = [];
        for (let i = 0; i < 16; i++) (((msk >> i) & 1) ? L1 : L0).push(i);
        const anchor1 = A2[pi];
        // mode 1 (opaque only): RGB 6 bits + shared p per subset, 3-bit indices
        // mode 7: RGBA 5 bits + unique p, 2-bit indices
        for (const mode of opaque ? [1, 7] : [7]) {
          const nb = mode === 1 ? 7 : 6, pm = mode === 1 ? 1 : 2, Wt = mode === 1 ? W3 : W2, ib = mode === 1 ? 3 : 2, nch = mode === 1 ? 3 : 4;
          const r0 = fitSet(L0, nch, nb, pm, Wt), r1 = fitSet(L1, nch, nb, pm, Wt);
          if (!r0 || !r1) continue;
          let e = r0.err + r1.err; if (mode === 1) { /* alpha is 255 */ }
          if (e >= bestErr) continue;
          r0.anchorJ = 0; r1.anchorJ = L1.indexOf(anchor1);
          anchorFix(r0, ib); anchorFix(r1, ib);
          const ix = new Array(16); L0.forEach((i, j) => { ix[i] = r0.ix[j]; }); L1.forEach((i, j) => { ix[i] = r1.ix[j]; });
          const pk = packer();
          const sh = nb - 1; // stored bits without the p-bit
          if (mode === 1) { pk.w(2, 2); pk.w(pi, 6); for (let c = 0; c < 3; c++) { pk.w(r0.ua[c] >> 1, 6); pk.w(r0.ub[c] >> 1, 6); pk.w(r1.ua[c] >> 1, 6); pk.w(r1.ub[c] >> 1, 6); } pk.w(r0.ua[0] & 1, 1); pk.w(r1.ua[0] & 1, 1); }
          else { pk.w(128, 8); pk.w(pi, 6); for (let c = 0; c < 4; c++) { pk.w(r0.ua[c] >> 1, 5); pk.w(r0.ub[c] >> 1, 5); pk.w(r1.ua[c] >> 1, 5); pk.w(r1.ub[c] >> 1, 5); } pk.w(r0.ua[0] & 1, 1); pk.w(r0.ub[0] & 1, 1); pk.w(r1.ua[0] & 1, 1); pk.w(r1.ub[0] & 1, 1); }
          void sh;
          for (let i = 0; i < 16; i++) pk.w(ix[i], (i === 0 || i === anchor1) ? ib - 1 : ib);
          bestErr = e; bestBytes = pk.bytes();
        }
      }
      // mode 5: RGB 7 bits and alpha 8 bits with their own 2-bit indices (alpha unlike the colour)
      if (!opaque) {
        const all = [...Array(16).keys()];
        const rc = fitSet(all, 3, 7, 0, W2, 0), ra = fitSet(all, 1, 8, 0, W2, 3);
        if (rc && ra && rc.err + ra.err < bestErr) {
          rc.anchorJ = 0; ra.anchorJ = 0; anchorFix(rc, 2); anchorFix(ra, 2);
          const pk = packer(); pk.w(32, 6); pk.w(0, 2);
          for (let c = 0; c < 3; c++) { pk.w(rc.ua[c], 7); pk.w(rc.ub[c], 7); }
          pk.w(ra.ua[3], 8); pk.w(ra.ub[3], 8);
          for (let i = 0; i < 16; i++) pk.w(rc.ix[i], i === 0 ? 1 : 2);
          for (let i = 0; i < 16; i++) pk.w(ra.ix[i], i === 0 ? 1 : 2);
          bestErr = rc.err + ra.err; bestBytes = pk.bytes();
        }
      }
      return bestBytes;
    }
    for (let by = 0; by < bh; by++) for (let bx = 0; bx < bw; bx++) {
      // gather (edge blocks repeat the last row and column)
      let m0 = 0, m1 = 0, m2 = 0, m3 = 0;
      for (let y = 0; y < 4; y++) for (let x = 0; x < 4; x++) {
        const sx = Math.min(w - 1, bx * 4 + x), sy = Math.min(h - 1, by * 4 + y), s = (sy * w + sx) * 4, d = (y * 4 + x) * 4;
        px[d] = src[s]; px[d + 1] = src[s + 1]; px[d + 2] = src[s + 2]; px[d + 3] = src[s + 3];
        m0 += src[s]; m1 += src[s + 1]; m2 += src[s + 2]; m3 += src[s + 3];
      }
      // colour under fully transparent pixels is never seen (only a filtered edge picks a little of
      // it up): give them the block's visible colour, so the block is one colour with a cut-out
      if (m3 < 16 * 255) {
        let sa = 0, r0 = 0, g0 = 0, b0 = 0, nz = 0;
        for (let i = 0; i < 16; i++) { const a = px[i * 4 + 3]; if (a) { sa += a; r0 += px[i * 4] * a; g0 += px[i * 4 + 1] * a; b0 += px[i * 4 + 2] * a; } else nz++; }
        if (nz && sa) { r0 /= sa; g0 /= sa; b0 /= sa; m0 = m1 = m2 = 0;
          for (let i = 0; i < 16; i++) { if (!px[i * 4 + 3]) { px[i * 4] = r0; px[i * 4 + 1] = g0; px[i * 4 + 2] = b0; } m0 += px[i * 4]; m1 += px[i * 4 + 1]; m2 += px[i * 4 + 2]; } }
      }
      m0 /= 16; m1 /= 16; m2 /= 16; m3 /= 16;
      // principal axis by power iteration on the covariance
      let c00 = 0, c01 = 0, c02 = 0, c03 = 0, c11 = 0, c12 = 0, c13 = 0, c22 = 0, c23 = 0, c33 = 0;
      for (let i = 0; i < 16; i++) { const a = px[i * 4] - m0, b = px[i * 4 + 1] - m1, c = px[i * 4 + 2] - m2, d = px[i * 4 + 3] - m3;
        c00 += a * a; c01 += a * b; c02 += a * c; c03 += a * d; c11 += b * b; c12 += b * c; c13 += b * d; c22 += c * c; c23 += c * d; c33 += d * d; }
      let v0 = 0.6, v1 = 0.7, v2 = 0.4, v3 = 0.1;
      for (let it = 0; it < 6; it++) {
        const n0 = c00 * v0 + c01 * v1 + c02 * v2 + c03 * v3, n1 = c01 * v0 + c11 * v1 + c12 * v2 + c13 * v3, n2 = c02 * v0 + c12 * v1 + c22 * v2 + c23 * v3, n3 = c03 * v0 + c13 * v1 + c23 * v2 + c33 * v3;
        const L = Math.sqrt(n0 * n0 + n1 * n1 + n2 * n2 + n3 * n3); if (L < 1e-9) break; v0 = n0 / L; v1 = n1 / L; v2 = n2 / L; v3 = n3 / L;
      }
      let tmin = 1e30, tmax = -1e30;
      for (let i = 0; i < 16; i++) { const t = (px[i * 4] - m0) * v0 + (px[i * 4 + 1] - m1) * v1 + (px[i * 4 + 2] - m2) * v2 + (px[i * 4 + 3] - m3) * v3; if (t < tmin) tmin = t; if (t > tmax) tmax = t; }
      e[0] = m0 + v0 * tmin; e[1] = m1 + v1 * tmin; e[2] = m2 + v2 * tmin; e[3] = m3 + v3 * tmin;
      e[4] = m0 + v0 * tmax; e[5] = m1 + v1 * tmax; e[6] = m2 + v2 * tmax; e[7] = m3 + v3 * tmax;
      q.pa = 0; q.pb = 0;
      let err = fit(e[0], e[1], e[2], e[3], e[4], e[5], e[6], e[7]);
      // refit: least squares endpoints for the chosen indices, keep it if better
      for (let r = 0; r < 2 && err > 0; r++) {
        let aa = 0, ab = 0, bb = 0; const ax = [0, 0, 0, 0], bx2 = [0, 0, 0, 0];
        for (let i = 0; i < 16; i++) { const t = W[idx[i]] / 64, s = 1 - t; aa += s * s; ab += s * t; bb += t * t;
          for (let c = 0; c < 4; c++) { ax[c] += s * px[i * 4 + c]; bx2[c] += t * px[i * 4 + c]; } }
        const det = aa * bb - ab * ab; if (Math.abs(det) < 1e-9) break;
        const n = [], f = [];
        for (let c = 0; c < 4; c++) { n[c] = Math.max(0, Math.min(255, (ax[c] * bb - bx2[c] * ab) / det)); f[c] = Math.max(0, Math.min(255, (bx2[c] * aa - ax[c] * ab) / det)); }
        const keepQ = q.slice(), keepI = idx.slice(), kp = [q.pa, q.pb];
        const e2 = fit(n[0], n[1], n[2], n[3], f[0], f[1], f[2], f[3]);
        if (e2 < err) err = e2; else { q.set(keepQ); idx.set(keepI); q.pa = kp[0]; q.pb = kp[1]; break; }
      }
      // blocks mode 6 cannot hold (two colours and a third, a logo's edge over paint, alpha that
      // does not follow the colour): try the two-region modes 1 and 7 and the split-alpha mode 5
      if (err > 16 * 18) {
        const alt = altBlock(px, err);
        if (alt) { for (let k = 0; k < 16; k++) out[o++] = alt[k]; continue; }
      }
      // the anchor index (pixel 0) must have its top bit clear: swap the ends if not
      let pa = q.pa, pb = q.pb;
      if (idx[0] & 8) { for (let c = 0; c < 4; c++) { const t = q[c]; q[c] = q[c + 4]; q[c + 4] = t; } const t = pa; pa = pb; pb = t; for (let i = 0; i < 16; i++) idx[i] = 15 - idx[i]; }
      // pack: mode 6 = bit 6 set; then R0 R1 G0 G1 B0 B1 A0 A1 (7 bits each), P0, P1, indices
      const words = [0, 0, 0, 0]; let pos = 0;
      const w32 = (v, n) => { while (n > 0) { const wi = pos >> 5, sh = pos & 31, take = Math.min(n, 32 - sh); words[wi] = (words[wi] | ((v & ((1 << take) - 1)) << sh)) >>> 0; v >>>= take; n -= take; pos += take; } };
      w32(64, 7);
      w32(q[0], 7); w32(q[4], 7); w32(q[1], 7); w32(q[5], 7); w32(q[2], 7); w32(q[6], 7); w32(q[3], 7); w32(q[7], 7);
      w32(pa, 1); w32(pb, 1);
      w32(idx[0], 3); for (let i = 1; i < 16; i++) w32(idx[i], 4);
      for (let k = 0; k < 4; k++) { const v = words[k]; out[o++] = v & 255; out[o++] = (v >>> 8) & 255; out[o++] = (v >>> 16) & 255; out[o++] = v >>> 24; }
    }
    return o;
  }

  // the next mip level (box filter; colour maps averaged in linear light)
  function halve(src, w, h, srgb) {
    const nw = Math.max(1, w >> 1), nh = Math.max(1, h >> 1), out = new Uint8Array(nw * nh * 4);
    let L = halve.L, E = halve.E;
    if (!L) { L = halve.L = new Float32Array(256); for (let i = 0; i < 256; i++) { const s = i / 255; L[i] = s <= 0.04045 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4); }
      E = halve.E = new Uint8Array(4097); for (let i = 0; i <= 4096; i++) { const l = i / 4096; const s = l <= 0.0031308 ? l * 12.92 : 1.055 * Math.pow(l, 1 / 2.4) - 0.055; E[i] = Math.max(0, Math.min(255, Math.round(s * 255))); } }
    for (let y = 0; y < nh; y++) for (let x = 0; x < nw; x++) {
      const x0 = Math.min(w - 1, x * 2), x1 = Math.min(w - 1, x * 2 + 1), y0 = Math.min(h - 1, y * 2), y1 = Math.min(h - 1, y * 2 + 1);
      const a = (y0 * w + x0) * 4, b = (y0 * w + x1) * 4, c = (y1 * w + x0) * 4, d = (y1 * w + x1) * 4, o = (y * nw + x) * 4;
      for (let k = 0; k < 3; k++) {
        if (srgb) out[o + k] = E[Math.round((L[src[a + k]] + L[src[b + k]] + L[src[c + k]] + L[src[d + k]]) * 1024)];
        else out[o + k] = (src[a + k] + src[b + k] + src[c + k] + src[d + k] + 2) >> 2;
      }
      out[o + 3] = (src[a + 3] + src[b + 3] + src[c + 3] + src[d + 3] + 2) >> 2;
    }
    return out;
  }

  // every level of a texture, encoded: [{ w, h, data }]
  function encodeAll(rgba, w, h, srgb) {
    const levels = [];
    let cur = rgba, cw = w, ch = h;
    for (;;) {
      const data = new Uint8Array(((cw + 3) >> 2) * ((ch + 3) >> 2) * 16);
      encodeBC7(cur, cw, ch, data, 0);
      levels.push({ w: cw, h: ch, data });
      if (cw === 1 && ch === 1) break;
      cur = halve(cur, cw, ch, srgb); cw = Math.max(1, cw >> 1); ch = Math.max(1, ch >> 1);
    }
    return levels;
  }

  const api = { encodeBC7, halve, encodeAll, VERSION: 2 };
  if (typeof module !== 'undefined' && module.exports) { module.exports = api; return; }
  G.F1 = G.F1 || {};

  // ---- in the browser: support check, the cache, the worker pool, the swap ----
  let sup;
  function supported() {
    if (sup !== undefined) return sup;
    sup = false;
    try {
      if (G.__noBC7 || /[?&]nobc7\b/.test(location.search)) return sup;
      const c = document.createElement('canvas'), gl = c.getContext('webgl2');
      sup = !!(gl && gl.getExtension('EXT_texture_compression_bptc'));
      const lose = gl && gl.getExtension('WEBGL_lose_context'); if (lose) lose.loseContext();
    } catch (e) { sup = false; }
    return sup;
  }
  const DB = 'slip_bc7', STORE = 'tex';
  let dbp;
  function db() {
    if (!dbp) dbp = new Promise(res => {
      let q; try { q = indexedDB.open(DB, 1); } catch (e) { res(null); return; }
      q.onupgradeneeded = () => q.result.createObjectStore(STORE);
      q.onsuccess = () => res(q.result); q.onerror = () => res(null); q.onblocked = () => res(null);
    });
    return dbp;
  }
  // A copy is kept under its file's name and content (the manifest's hash). Under the name alone, players who had raced
  // before the cars were repainted on 2026-12-19 went on seeing the old paint: its files had kept their names.
  const pathOf = file => (file.includes('/') ? file : 'js/assets/cars/tex/' + file);
  async function keyOf(file) {
    const hash = G.F1.Offline && G.F1.Offline.hash ? await G.F1.Offline.hash(pathOf(file)) : '';
    return file + '|bc7v' + api.VERSION + (hash && '|' + hash);
  }
  async function cached(file) {
    const d = await db(); if (!d) return null;
    const key = await keyOf(file);
    return new Promise(res => { try { const r = d.transaction(STORE, 'readonly').objectStore(STORE).get(key); r.onsuccess = () => res(r.result || null); r.onerror = () => res(null); } catch (e) { res(null); } });
  }
  async function store(file, val) {
    const d = await db(); if (!d) return;
    const key = await keyOf(file);
    try {
      const s = d.transaction(STORE, 'readwrite').objectStore(STORE);
      s.delete(IDBKeyRange.bound(file + '|', file + '|\uffff')); // (the copies of its earlier contents)
      s.put(val, key);
    } catch (e) { /* not kept: made again at the next start */ }
  }
  // the workers: decode the WebP (WebCodecs ImageDecoder: exact, unpremultiplied; else a canvas),
  // build the mips, encode
  const SRC = [encodeBC7, halve, encodeAll].map(f => f.toString()).join('\n') + `
    async function pixels(blob) {
      if (self.ImageDecoder) {
        try {
          const dec = new ImageDecoder({ data: await blob.arrayBuffer(), type: blob.type || 'image/webp', colorSpaceConversion: 'none', premultiplyAlpha: 'none' });
          const { image } = await dec.decode(); const w = image.displayWidth, h = image.displayHeight;
          const buf = new Uint8Array(w * h * 4); await image.copyTo(buf, { format: 'RGBA' }); image.close(); dec.close();
          if (image.format === 'RGBA' || image.format === 'RGBX' || true) return { buf, w, h };
        } catch (e) {}
      }
      const bmp = await createImageBitmap(blob, { premultiplyAlpha: 'none', colorSpaceConversion: 'none' });
      const c = new OffscreenCanvas(bmp.width, bmp.height), x = c.getContext('2d', { colorSpace: 'srgb' });
      x.drawImage(bmp, 0, 0); const d = x.getImageData(0, 0, bmp.width, bmp.height);
      return { buf: new Uint8Array(d.data.buffer), w: bmp.width, h: bmp.height };
    }
    onmessage = async e => {
      const { id, blob, srgb } = e.data;
      try {
        const { buf, w, h } = await pixels(blob);
        const lv = encodeAll(buf, w, h, srgb);
        postMessage({ id, w, h, levels: lv.map(l => ({ w: l.w, h: l.h, data: l.data.buffer })) }, lv.map(l => l.data.buffer));
      } catch (err) { postMessage({ id, error: String(err) }); }
    };`;
  const pool = [], waiting = [], jobs = new Map();
  let nextId = 1, url;
  function hire() {
    if (!url) url = URL.createObjectURL(new Blob([SRC], { type: 'text/javascript' }));
    const w = new Worker(url); w.busy = false;
    w.onmessage = e => { const j = jobs.get(e.data.id); jobs.delete(e.data.id); w.busy = false; pump(); if (j) (e.data.error ? j.rej(new Error(e.data.error)) : j.res(e.data)); };
    w.onerror = () => { w.busy = false; pump(); };
    pool.push(w); return w;
  }
  // (the game itself keeps the main thread, the sim worker and the AI's look-ahead workers: the
  // encoder takes what is left, at least one thread. In a race, and while the menu is used with the next race made behind
  // it, a quarter of the cores: with twelve of sixteen busy here on a first visit that took 89 s instead of 67, and the menu
  // stood still for up to a second at a time)
  const CORES = navigator.hardwareConcurrency || 4;
  const MAXW = Math.max(1, Math.min(12, CORES - 4)), FEW = Math.max(1, Math.min(MAXW, CORES >> 2));
  const allowed = () => (G.F1.Startup && G.F1.Startup.spare() ? MAXW : FEW);
  function pump() {
    while (waiting.length) {
      let w = pool.find(x => !x.busy);
      if (!w && pool.length < MAXW) w = hire();
      if (!w || jobs.size >= allowed()) return;
      const j = waiting.shift(); w.busy = true; jobs.set(j.id, j);
      w.postMessage({ id: j.id, blob: j.blob, srgb: j.srgb });
    }
    // idle workers go once the queue is empty
    if (!jobs.size) { for (const w of pool) w.terminate(); pool.length = 0; }
  }
  function encode(blob, srgb) {
    return new Promise((res, rej) => { waiting.push({ id: nextId++, blob, srgb, res, rej }); pump(); });
  }
  // a three texture made into (or turned into) the compressed copy, in place: every material that
  // holds it takes the new copy, and the old upload is freed with its source
  function apply(t, val, file) {
    const T = G.THREE;
    // the plain upload goes at once: three.js forgets it together with its source, and it would hold its video memory
    // until the browser happens to collect garbage
    if (t.version > 0) t.dispose();
    const mips = val.levels.map(l => ({ data: new Uint8Array(l.data), width: l.w, height: l.h }));
    t.source = new T.Source({ width: val.w, height: val.h });
    t.mipmaps = mips;
    if (file) hold(t, file, mips);
    t.isCompressedTexture = true;
    t.format = T.RGBA_BPTC_Format;
    t.type = T.UnsignedByteType;
    t.generateMipmaps = false;
    t.minFilter = T.LinearMipmapLinearFilter;
    t.flipY = false;
    t.unpackAlignment = 4;
    // The mip list itself always stays (an empty list throws in three.js, "reading 'width'", seen
    // once in four night races); its bytes go after the upload and come back on demand (hold).
    t.needsUpdate = true;
    t.userData.bc7 = true;
    return t;
  }
  // ---- the bytes after upload ----
  // Once a texture is on the GPU its bytes in memory are only a spare copy: about 300 MB over the
  // nine cars. They are let go after the upload and read back from IndexedDB when three.js needs to
  // upload again: the texture marked for update (filtering changed: js/render3d.js applyAniso), or
  // disposed (a car no longer raced: js/render3d.js freeCar) and shown again later.
  // How a second upload waits for the bytes: while they are away the image says it is incomplete,
  // so three.js skips the upload and keeps the GPU copy it has. needsUpdate is held back until
  // the bytes are home (so three never sees a bump it cannot serve), and a dispose starts the read
  // at once, long before the car can be raced again. If the browser has emptied the cache, the
  // texture is encoded again from its WebP (seconds; the GPU copy meanwhile stays as it was).
  const ENT = new Map(); // file -> { levels, src, texes, waiting, dropped, pending }
  const NU = () => Object.getOwnPropertyDescriptor(G.THREE.Texture.prototype, 'needsUpdate').set;
  const api2 = { free: true, dropped: 0, restored: 0, reencoded: 0 };
  function hold(t, file, levels) {
    let e = ENT.get(file);
    if (!e || e.levels !== levels) { e = { file, levels, src: t.source, texes: new Set(), waiting: new Set(), dropped: false, pending: null }; ENT.set(file, e); }
    hook(t, e);
  }
  function hook(t, e) {
    if (e.texes.has(t)) return;
    e.texes.add(t);
    t.userData.bc7File = e.file;
    t.onUpdate = () => afterUpload(e, t);
    Object.defineProperty(t, 'needsUpdate', { configurable: true, set(v) { if (!v) return; if (e.dropped) want(e, t); else NU().call(t, true); } });
    t.addEventListener('dispose', () => { if (e.dropped) want(e, null); });
    // a copy (texture.clone) shares the levels: it is followed the same way, and fetches the bytes
    // if they are away when it is made
    t.clone = function () { const c = G.THREE.Texture.prototype.clone.call(this); hook(c, e); if (e.dropped) want(e, c); return c; };
  }
  function afterUpload(e, t) {
    if (!api2.free || e.dropped) return;
    // every texture on these bytes must be uploaded first (a copy made but not drawn yet keeps them);
    // the one uploading now is marked done by three.js just after this call
    const R = G.F1.R3 && G.F1.R3.renderer; if (!R) return;
    for (const x of e.texes) { if (x === t) continue; const p = R.properties.get(x); if (x.version > 0 && p.__version !== x.version) return; }
    for (const l of e.levels) l.data = null;
    e.src.data.complete = false;
    e.dropped = true; api2.dropped++;
  }
  function want(e, t) {
    if (t) e.waiting.add(t);
    if (e.pending) return;
    e.pending = (SHIP.has(e.file) ? unpacked(SHIP.get(e.file)) : cached(e.file).then(c => c || again(e.file))).then(c => {
      e.pending = null;
      if (!c || c.levels.length !== e.levels.length) { console.warn('BC7: no bytes for', e.file); return; }
      c.levels.forEach((l, i) => { e.levels[i].data = new Uint8Array(l.data); });
      delete e.src.data.complete;
      e.dropped = false; api2.restored++;
      const set = NU(); for (const x of e.waiting) set.call(x, true); e.waiting.clear();
    }).catch(err => { e.pending = null; console.warn('BC7 restore', e.file, err); });
  }
  // the cache was emptied: encode again from the WebP
  async function again(file) {
    // (a car's picture from the cars' folder; the trees' two are named with their whole path. A map of normals is not a colour)
    const b = /^assets\//.test(file) ? new Blob([await G.F1.Offline.get(file)], { type: 'image/webp' }) : G.F1.CarModels && G.F1.CarModels.texBlob && await G.F1.CarModels.texBlob(file);
    if (!b) return null;
    const val = await encode(b, !/^assets\/.*_n\.webp$/.test(file)); api2.reencoded++;
    store(file, { w: val.w, h: val.h, levels: val.levels });
    return val;
  }
  // ---- textures that come ready packed (tools/packtex.py) ----
  // The very bytes the encoder would make, from a file of the game: nothing is kept in IndexedDB,
  // and a second upload reads the file again.
  const SHIP = new Map(); // file -> the path of its packed copy
  const ships = () => supported() && typeof DecompressionStream === 'function' && /^https?:$/.test(location.protocol) && !!(G.F1.Offline && G.F1.Offline.get);
  async function unpacked(path) {
    const b = await G.F1.Offline.get(path), two = new Uint8Array(await b.slice(0, 2).arrayBuffer());
    // (a server may have unpacked it already)
    const a = new Uint8Array(await (two[0] === 0x1f && two[1] === 0x8b ? new Response(b.stream().pipeThrough(new DecompressionStream('gzip'))) : b).arrayBuffer());
    const [ver, w, h] = new Uint16Array(a.buffer, 0, 3), n = (a.length - 6) / 16, levels = [];
    if (ver !== api.VERSION) throw new Error(path + ': packed by another version');
    // (in the file the first bytes of all blocks stand together, then all second ones: it packs smaller)
    const out = new Uint8Array(n * 16); for (let k = 0, i = 6; k < 16; k++) for (let j = k; j < out.length; j += 16) out[j] = a[i++];
    for (let x = w, y = h, at = 0; ; x = Math.max(1, x >> 1), y = Math.max(1, y >> 1)) { const s = ((x + 3) >> 2) * ((y + 3) >> 2) * 16; levels.push({ w: x, h: y, data: out.slice(at, at + s).buffer }); at += s; if (x === 1 && y === 1) { if (at !== out.length) throw new Error(path + ': wrong size'); break; } }
    return { w, h, levels };
  }
  async function shipped(t, file, path) { const val = await unpacked(path); SHIP.set(file, path); stats.shipped++; return apply(t, val, file); }
  // stats for F8 and the tools
  const stats = { shipped: 0, cached: 0, encoded: 0, swapped: 0, failed: 0, ms: 0 };
  // ask for the compressed copy of a car texture: the cached one at once (true), else queue the
  // encoding and swap it in when done (false)
  async function upgrade(t, file, blob, srgb) {
    if (!supported() || !t) return false;
    const c = await cached(file);
    if (c) { apply(t, c, file); stats.cached++; return true; }
    const t0 = performance.now();
    encode(blob, srgb).then(val => {
      stats.encoded++; stats.ms += performance.now() - t0;
      store(file, { w: val.w, h: val.h, levels: val.levels });
      apply(t, val, file); stats.swapped++;
    }).catch(e => { stats.failed++; console.warn('BC7', file, e); });
    return false;
  }
  G.F1.BC7 = Object.assign(G.F1.BC7 || {}, api, { supported, cached, upgrade, apply, ships, shipped, stats, mem: api2, pending: () => waiting.length + jobs.size });
})(typeof window !== 'undefined' ? window : globalThis);
