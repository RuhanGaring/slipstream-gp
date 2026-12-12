#!/usr/bin/env python3
"""Bakes the tyre marks a race weekend lays on a circuit, dense, as one tiling texture.

The road shader reads it in racing-line coordinates (columns along the lap, 128 m tiling; rows
across the road, 16 m centred on the racing line), so every mark follows the line through each
corner. Each channel is one kind of mark, and the lap says where each kind shows (js/render3d.js
markZones: braking, cornering and accelerating out of slow corners, from a speed profile):

  R  lock-ups into braking zones: straight, dark, singles and front pairs 1.6 m apart
  G  paths through corners: thin, faint, slowly crossing the line
  B  wheelspin out of slow corners: rear pairs 1.55 m apart, darkest where they start, a slight weave
  A  long faint pairs anywhere

Read from a texture, the number of marks costs nothing: this replaces most of the mesh of marks.
Each channel is drawn on its own process. Writes js/assets/marks.js as F1.Assets.marks (lossless WebP).
Usage: python tools/marks_bake.py
"""
import base64, io, json, pathlib
from concurrent.futures import ProcessPoolExecutor
import numpy as np
from PIL import Image

ROOT = pathlib.Path(__file__).resolve().parent.parent
W, H, TILE, ROAD = 2048, 512, 128.0, 16.0          # 6.25 cm along, 3.1 cm across
DX, DY = TILE / W, ROAD / H
Y = (np.arange(H) + 0.5) * DY - ROAD / 2


def smooth(x):
    x = np.clip(x, 0, 1)
    return x * x * (3 - 2 * x)


def draw(dark, rng, x0, length, d_of, w_of, a_of, grain=True):
    """One tyre's mark: centre d_of(t), width w_of(t), alpha a_of(t), t 0..1 along; wraps the tile."""
    n = max(2, int(length / DX))
    t = np.arange(n) / (n - 1)
    cols = (np.round((x0 + t * length) / DX).astype(int)) % W
    d, w, a = d_of(t), w_of(t), a_of(t)
    if grain:  # rubber is laid unevenly: broken up along the mark
        f1, f2, p1, p2 = rng.uniform(0.6, 2.2), rng.uniform(3, 7), rng.uniform(0, 6.3), rng.uniform(0, 6.3)
        a = a * (0.62 + 0.38 * np.sin(t * length * f1 + p1) * np.sin(t * length * f2 * 0.37 + p2) ** 2 + 0.0)
    # (a tyre comes on and off its edge: narrow at both ends)
    w = w * (0.3 + 0.7 * smooth(np.minimum(t, 1 - t) / 0.12))
    for j in range(n):
        lo = int((d[j] - w[j] / 2 + ROAD / 2) / DY) - 1
        hi = int((d[j] + w[j] / 2 + ROAD / 2) / DY) + 2
        lo, hi = max(lo, 0), min(hi, H)
        if hi <= lo or a[j] <= 0:
            continue
        yy = Y[lo:hi]
        u = np.minimum(np.abs(yy - d[j]) / (w[j] / 2), 1.0)
        prof = 1.0 - u ** 6  # crisp middle, soft rim
        c = cols[j]
        dark[lo:hi, c] = 1.0 - (1.0 - dark[lo:hi, c]) * (1.0 - np.clip(a[j] * prof, 0, 1))


def fade(t, a, b):
    return smooth(t / a) * smooth((1 - t) / b)


def channel(kind):
    rng = np.random.default_rng(1212 + kind)
    dark = np.zeros((H, W), np.float32)
    rn = rng.random
    if kind == 0:  # lock-ups
        for _ in range(170):
            o0, drift, length = rng.normal(0, 1.0), (rn() - 0.5) * 1.1, 6 + rn() * 34
            wd, a0 = 0.17 + rn() * 0.15, 0.12 + rn() * 0.36
            gaps = [-0.8, 0.8] if rn() < 0.4 else [0.0]
            for g in gaps:
                draw(dark, rng, rn() * TILE, length, lambda t, g=g: o0 + g + drift * t * t, lambda t: np.full_like(t, wd),
                     lambda t: a0 * fade(t, 0.14, 0.35))
    elif kind == 1:  # paths through corners
        for _ in range(210):
            o0, cross, length = rng.normal(0, 1.5), (rn() * 2 - 1) * 1.6, 20 + rn() * 80
            A1, f1, ph = rn() * 0.3, 0.3 + rn() * 0.8, rn() * 6.3
            wd, a0 = 0.11 + rn() * 0.1, 0.05 + rn() * 0.16
            gaps = [-0.78, 0.78] if rn() < 0.4 else [0.0]
            for g in gaps:
                draw(dark, rng, rn() * TILE, length,
                     lambda t, g=g: o0 + g + cross * smooth(t) + A1 * np.sin(t * f1 * 6.283 + ph),
                     lambda t: np.full_like(t, wd), lambda t: a0 * fade(t, 0.12, 0.2))
    elif kind == 2:  # wheelspin out of slow corners
        for _ in range(110):
            o0, length = rng.normal(0, 1.2), 10 + rn() * 38
            wav, per, ph = 0.03 + rn() * 0.12, 5 + rn() * 6, rn() * 6.3
            wd, a0 = 0.22 + rn() * 0.16, 0.14 + rn() * 0.3
            for g in (-0.775, 0.775):
                draw(dark, rng, rn() * TILE, length,
                     lambda t, g=g: o0 + g + np.sin(t * length / per * 6.283 + ph) * wav * (1 - t),
                     lambda t: np.full_like(t, wd), lambda t: a0 * smooth(t / 0.1) * (1 - t) ** 1.3)
    else:  # long faint pairs anywhere
        for _ in range(46):
            o0, drift, length = rng.normal(0, 2.4), (rn() - 0.5) * 2.4, 60 + rn() * 68
            A1, f1, ph = rn() * 0.4, 0.4 + rn() * 1.0, rn() * 6.3
            wd, a0 = 0.18 + rn() * 0.12, 0.04 + rn() * 0.08
            for g in (-0.8, 0.8):
                draw(dark, rng, rn() * TILE, length,
                     lambda t, g=g: o0 + g + drift * t + A1 * np.sin(t * f1 * 6.283 + ph),
                     lambda t: np.full_like(t, wd), lambda t: a0 * fade(t, 0.15, 0.2))
    return kind, dark


if __name__ == '__main__':
    out = np.zeros((H, W, 4), np.float32)
    with ProcessPoolExecutor(4) as ex:
        for k, d in ex.map(channel, range(4)):
            out[:, :, k] = d
            print('channel', 'RGBA'[k], 'mean', round(float(d.mean()), 4), 'max', round(float(d.max()), 3))
    im = Image.fromarray((np.clip(out, 0, 1) * 255 + 0.5).astype(np.uint8), 'RGBA')
    b = io.BytesIO(); im.save(b, 'WEBP', lossless=True, method=6)
    print('webp bytes', b.tell())
    uri = 'data:image/webp;base64,' + base64.b64encode(b.getvalue()).decode()
    (ROOT / 'js' / 'assets' / 'marks.js').write_text(
        '// Baked by tools/marks_bake.py: tyre marks in racing-line coordinates, 128 m along the lap by 16 m across.\n'
        '(function (G) { const A = G.F1.Assets = G.F1.Assets || {}; A.marks = ' + json.dumps(uri) + '; })(typeof window !== "undefined" ? window : globalThis);\n')
