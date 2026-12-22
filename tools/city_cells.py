"""The town's facade cells (js/r3-city.js): one texture-array layer per bay by one floor, drawn here from code.
Nothing photographed: every layer is composed of parts with a real depth in metres (frames, shutters, sills,
mouldings, louvres), and its normal and occlusion come from that depth. Proportions measured from photographs of
Monaco's streets (study only, none shipped).

Each layer has two maps:
  c  rgb colour (sRGB), a the render (1: takes the building's own wall colour, 0: painted as it is;
     on the balustrade layers a is what the pattern covers, 0 where one sees through)
  d  r, g the tangent normal, b occlusion, a the surface: 0 clear glass (a room behind it), 0.25 glass with a
     curtain or blind close behind it, 0.5 matt, 1 matt in the building's accent colour (shutters, awnings)
usage: python tools/city_cells.py OUT_DIR [size] [layer | layer,layer]     then tools/city_ktx.py packs OUT_DIR into assets/ktx
"""
import sys, json, pathlib
import numpy as np
from PIL import Image
from scipy.ndimage import gaussian_filter, zoom

OUT = pathlib.Path(sys.argv[1]); OUT.mkdir(parents=True, exist_ok=True)
SIZE = int(sys.argv[2]) if len(sys.argv) > 2 else 256
S = 1024

def lin(h):
    if isinstance(h, str): h = [int(h[i:i + 2], 16) / 255 for i in (1, 3, 5)]
    return np.array([(v / 12.92 if v <= 0.04045 else ((v + 0.055) / 1.055) ** 2.4) for v in h], np.float32)
def enc(a): return np.where(a <= 0.0031308, a * 12.92, 1.055 * np.maximum(a, 1e-6) ** (1 / 2.4) - 0.055)

def noise(rng, cells, octs=4, ax=1, ay=1):
    """tileable value noise, 0..1"""
    out = np.zeros((S, S), np.float32); amp = 1; tot = 0
    for o in range(octs):
        nx, ny = max(1, int(cells * ax)), max(1, int(cells * ay))
        g = rng.random((ny, nx)).astype(np.float32)
        g = np.pad(g, 2, mode='wrap')
        yy = (np.arange(S) + .5) / S * ny + 1.5; xx = (np.arange(S) + .5) / S * nx + 1.5
        iy, ix = yy.astype(int), xx.astype(int); fy, fx = yy - iy, xx - ix
        fy = (fy * fy * (3 - 2 * fy))[:, None]; fx = (fx * fx * (3 - 2 * fx))[None]
        a, b, c, d = g[np.ix_(iy, ix)], g[np.ix_(iy, ix + 1)], g[np.ix_(iy + 1, ix)], g[np.ix_(iy + 1, ix + 1)]
        out += amp * ((a * (1 - fx) + b * fx) * (1 - fy) + (c * (1 - fx) + d * fx) * fy); tot += amp
        amp *= 0.5; cells *= 2
        if cells * max(ax, ay) > S / 2: break
    return out / tot

class Cell:
    """a face w metres wide and h tall; x from the left, y up from the floor"""
    def __init__(s, name, w, h, seed, wall=1.0):
        s.n, s.w, s.h = name, w, h; s.r = np.random.default_rng(seed)
        s.c = np.full((S, S, 3), 0.8, np.float32); s.a = np.full((S, S), wall, np.float32)
        s.m = np.full((S, S), 0.5, np.float32); s.z = np.zeros((S, S), np.float32); s.ao = np.ones((S, S), np.float32)
        g = noise(s.r, 48, 4); f = noise(s.r, 5, 4)
        s.c *= (0.93 + 0.1 * f + 0.06 * (g - .5))[..., None]; s.z += (g - .5) * 0.0025
        s.Y = (1 - (np.arange(S) + .5) / S)[:, None] * h * np.ones((1, S)); s.X = ((np.arange(S) + .5) / S)[None] * w * np.ones((S, 1))
    def box(s, x0, y0, x1, y1): 
        return (slice(max(0, int(round((1 - y1 / s.h) * S))), min(S, max(0, int(round((1 - y0 / s.h) * S))))), slice(max(0, int(round(x0 / s.w * S))), min(S, max(0, int(round(x1 / s.w * S))))))
    def rect(s, x0, y0, x1, y1, col=None, z=None, m=None, a=None, add=0):
        b = s.box(x0, y0, x1, y1)
        if col is not None:
            s.c[b] = lin(col) if isinstance(col, str) else col
            s.a[b] = 0 if a is None else a
        elif a is not None: s.a[b] = a
        if z is not None: s.z[b] = z
        if add: s.z[b] += add
        if m is not None: s.m[b] = m
        elif col is not None: s.m[b] = 0.5
        return b
    def mask(s, M, col=None, z=None, m=None, a=0):
        if col is not None: s.c[M] = lin(col) if isinstance(col, str) else col; s.a[M] = a; s.m[M] = 0.5
        if z is not None: s.z[M] = z
        if m is not None: s.m[M] = m
    def streak(s, x0, x1, y, L, k=0.25, n=9):
        """rain dirt running down from a ledge"""
        for _ in range(n):
            x = s.r.uniform(x0, x1); w = s.r.uniform(.01, .06); l = L * s.r.uniform(.3, 1); kk = k * s.r.uniform(.3, 1)
            t = np.clip((y - s.Y) / l, 0, 1); M = (s.Y < y) * np.exp(-((s.X - x) / w) ** 2) * (1 - t) ** 1.5 * kk * s.a
            s.c *= (1 - M)[..., None]
    # ---- parts ----
    def glass(s, x0, y0, x1, y1, z, cur=0, blind=0, ccol='#d9d4c8'):
        """a pane: clear, with cur of it curtained from the sides, or blind of it from the top"""
        b = s.rect(x0, y0, x1, y1, '#2b3238', z, 0.0)
        if cur:
            w = (x1 - x0) * cur; left = s.r.random() < .5
            cx0, cx1 = (x0, x0 + w) if left else (x1 - w, x1)
            b = s.box(cx0, y0, cx1, y1); X = s.X[b]
            f = .5 + .5 * np.sin(X * 2 * np.pi / .085 + 1.5 * np.sin(X * 9)); s.c[b] = lin(ccol) * (.45 + .4 * f)[..., None]; s.m[b] = 0.25
        if blind:
            b = s.box(x0, y1 - (y1 - y0) * blind, x1, y1); Y = s.Y[b]
            f = np.abs(((Y / .05) % 1) - .5) * 2; s.c[b] = lin('#cfcac0') * (.5 + .4 * f)[..., None]; s.m[b] = 0.25
    def window(s, x0, y0, x1, y1, z=-.18, fr='#e9e6de', leaves=2, bars=0, f=.07, shut=0, **k):
        """a framed window in its reveal; shut: how far a roller shutter is down"""
        s.rect(x0, y0, x1, y1, fr, z + .03, a=0)
        lw = (x1 - x0) / leaves
        for i in range(leaves):
            a0, a1 = x0 + i * lw + f * (.9 if i == 0 else .6), x0 + (i + 1) * lw - f * (.9 if i == leaves - 1 else .6)
            kk = dict(k); 
            if 'cur' in kk: kk['cur'] = kk['cur'] * (1 if (i % 2) == 0 else .4)
            s.glass(a0, y0 + f, a1, y1 - f, z, **kk)
            for j in range(bars):
                y = y0 + (y1 - y0) * (j + 1) / (bars + 1); s.rect(a0, y - .015, a1, y + .015, fr, z + .02)
        if shut: s.roller(x0, y1 - (y1 - y0) * shut, x1, y1, z + .05)
    def roller(s, x0, y0, x1, y1, z, col='#d6d1c4'):
        b = s.box(x0, y0, x1, y1); Y = s.Y[b]; t = (Y / .055) % 1
        s.c[b] = lin(col) * (.8 + .2 * t)[..., None] * (1 - .12 * (t < .14))[..., None]; s.z[b] = z + .008 * np.sin(np.pi * t); s.a[b] = 0; s.m[b] = .5
        s.rect(x0, y0, x1, y0 + .05, '#b9b4a8', z + .012)
    def shutter(s, x0, y0, x1, y1, z=.04, ajar=0, m=1.0, col='#cfcfcf'):
        """a louvred leaf"""
        s.rect(x0, y0, x1, y1, col, z, m); f = .06; mid = (y0 + y1) / 2
        for a, b in ((y0 + f, mid - f / 2), (mid + f / 2, y1 - f)):
            q = s.box(x0 + f, a, x1 - f, b); Y = s.Y[q]; t = (Y / .048) % 1
            s.z[q] = z - .022 + .022 * t; s.c[q] = lin(col) * (.38 + .62 * t)[..., None] ; s.m[q] = m
    def sill(s, x0, x1, y, d=.08, h=.06, col=None):
        s.rect(x0, y - h, x1, y, None, d); b = s.box(x0, y - h, x1, y); s.c[b] = .84; s.a[b] = 1 if col is None else 0; s.streak(x0, x1, y - h, .8, .22)
    def frame(s, x0, y0, x1, y1, w=.16, d=.05, tone=1.12):
        """a rendered surround, its colour a little paler than the wall"""
        for q in ((x0 - w, y0, x0, y1 + w), (x1, y0, x1 + w, y1 + w), (x0, y1, x1, y1 + w)):
            b = s.box(*q); s.z[b] = d; s.c[b] = np.minimum(.8 * tone, 1); s.a[b] = 1; s.m[b] = .5
        for q in ((x0 - w * .35, y0, x0, y1 + w * .35), (x1, y0, x1 + w * .35, y1 + w * .35), (x0, y1, x1, y1 + w * .35)): s.z[s.box(*q)] = d * .4
    def band(s, y0, y1, d, tone=1.05):
        b = s.box(0, y0, s.w, y1); s.z[b] = d; s.c[b] = .8 * tone; s.a[b] = 1; s.m[b] = .5
    def text(s, t, x0, x1, y0, y1, col, font='georgiab.ttf', z=None, left=False):
        """lettering as wide as it falls, fitted between x0 and x1"""
        from PIL import ImageDraw, ImageFont
        px = lambda v: v / s.w * S; py = lambda v: v / s.h * S; f = ImageFont.truetype(font, 200); q = f.getbbox(t); im = Image.new('L', (q[2] - q[0] + 8, q[3] - q[1] + 8)); ImageDraw.Draw(im).text((4 - q[0], 4 - q[1]), t, 255, f)
        h = y1 - y0; w = h * im.size[0] / im.size[1]; k = min(1, (x1 - x0) / w); w *= k; h *= k; x = x0 if left else (x0 + x1 - w) / 2; y = (y0 + y1 + h) / 2
        im = np.asarray(im.resize((max(1, int(px(w))), max(1, int(py(h)))), Image.LANCZOS), np.float32) / 255; i, j = int((1 - y / s.h) * S), int(px(x)); b = (slice(i, i + im.shape[0]), slice(j, j + im.shape[1]))
        s.c[b] = s.c[b] * (1 - im[..., None]) + lin(col) * im[..., None]; s.a[b] *= 1 - im; s.m[b] = np.where(im > .4, .5, s.m[b])
        if z is not None: s.z[b] = np.where(im > .4, z, s.z[b])
    def goods(s, x0, x1, y0, y1, kind, shade=.42):
        """what stands in a shop window, dimmed by the glass before it"""
        r = s.r; P = {'bread': ['#b98a4e', '#c99a5e', '#9a6a38', '#d8b27a'], 'books': ['#8a2f2c', '#39424c', '#d3c6a6', '#5b6b52', '#e0ddd4', '#a8792f'], 'bottles': ['#2f3a28', '#5a2a22', '#a8a06a', '#c9c3b4'], 'boxes': ['#e6e3da', '#cfd8d2', '#9fb6a8', '#d9c9a8', '#8fa3b5'], 'flowers': ['#b0485a', '#d8a24a', '#e6dcd0', '#7a4a7a', '#c86a4a']}[kind]
        rows = 3 if kind != 'flowers' else 2; H = (y1 - y0) / rows
        for j in range(rows):
            y = y0 + j * H; s.rect(x0, y - .02, x1, y + .015, lin('#8a7a62') * shade, None, .25); x = x0 + .03
            while x < x1 - .1:
                c = lin(P[r.integers(len(P))]) * shade * r.uniform(.7, 1.2)
                if kind == 'books': w = r.uniform(.03, .07); h = H * r.uniform(.5, .8)
                elif kind == 'bottles': w = .07; h = H * r.uniform(.6, .8)
                elif kind == 'bread': w = r.uniform(.12, .25); h = H * r.uniform(.2, .45)
                elif kind == 'boxes': w = r.uniform(.08, .2); h = H * r.uniform(.3, .75)
                else: w = r.uniform(.15, .3); h = H * .8
                if kind == 'flowers':
                    s.rect(x + w * .3, y, x + w * .7, y + h * .4, lin('#5a5f5a') * shade, None, .25); X, Y = s.X, s.Y
                    for _ in range(26):
                        fx, fy = x + w * r.uniform(.05, .95), y + h * r.uniform(.4, 1); s.mask((X - fx) ** 2 + (Y - fy) ** 2 < r.uniform(.012, .03) ** 2, (c if r.random() < .45 else lin('#4d5f35') * shade * r.uniform(.6, 1.2)), None, .25)
                else:
                    s.rect(x, y + .015, min(x + w, x1), y + h, c, None, .25)
                    if kind == 'bottles': s.rect(x, y + h * .68, x + w * .3, y + h, lin('#20262a'), None, .1); s.rect(x + w * .7, y + h * .68, x + w, y + h, lin('#20262a'), None, .1); s.rect(x + .005, y + h * .2, x + w - .005, y + h * .45, lin('#d9d4c4') * shade, None, .25)
                x += w + r.uniform(.005, .06)
    def figure(s, x, y, h, col, shade=.45):
        """a dressed dummy"""
        X, Y = (s.X - x) / h, (s.Y - y) / h; body = (Y > .45) & (Y < .82) & (np.abs(X) < .085 + .05 * np.abs(Y - .62)) | (Y > .12) & (Y <= .45) & (np.abs(X) < .15 - .12 * (Y - .12)); s.mask(body, lin(col) * shade, None, .25)
        s.mask((X ** 2 / .8 + (Y - .92) ** 2 < .055 ** 2) | (np.abs(X) < .025) & (Y > .8) & (Y < .9) | (np.abs(np.abs(X) - .05) < .018) & (Y < .12) & (Y > 0), lin('#cbbfae') * shade, None, .25)
    def ac(s, x, y):
        s.rect(x, y, x + .82, y + .58, '#cfcdc6', .3); X, Y = s.X, s.Y
        r = np.hypot(X - x - .3, Y - y - .29); M = r < .24; s.mask(M, '#4a4b4c', .27); s.mask(M & ((r / .035) % 1 < .35), '#b5b4ae', .3)
        s.streak(x, x + .8, y, .7, .3, 5)
    def pipe(s, x, r=.05, col='#a9a294'):
        M = np.abs(s.X - x) < r; s.z[M] = np.sqrt(np.maximum(r * r - (s.X[M] - x) ** 2, 0)) + .06; s.c[M] = lin(col); s.a[M] = .5; s.m[M] = .5
        for y in (.4, s.h - .7): s.rect(x - r * 1.5, y, x + r * 1.5, y + .05, '#8d877b', .13)
    def pot(s, x, y, h=.7, col='#7c4b36', g='#33422a'):
        s.rect(x - .16, y, x + .16, y + .28, col, .25); 
        for _ in range(110):
            px, py = x + s.r.normal(0, .15), y + .28 + abs(s.r.normal(h * .4, h * .25)); rr = s.r.uniform(.015, .05)
            M = ((s.X - px) ** 2 + (s.Y - py) ** 2 / 1.8) < rr * rr; s.mask(M, lin(g) * s.r.uniform(.6, 1.7), .22 + s.r.random() * .08)
    # ---- out ----
    def save(s, i, cover=False):
        z = s.z; px = s.w / S; py = s.h / S
        zb = gaussian_filter(z, 1.2, mode=('nearest', 'wrap')); gx = np.gradient(zb, axis=1) / px; gy = -np.gradient(zb, axis=0) / py
        gx, gy = np.clip(gx, -1.6, 1.6), np.clip(gy, -1.6, 1.6)
        L = np.sqrt(gx * gx + gy * gy + 1); nx, ny = -gx / L, -gy / L
        occ = np.ones_like(z)
        for r, k in ((.05, 4.0), (.16, 2.4), (.4, 1.1)):
            d = gaussian_filter(z, (r / py, r / px), mode=('nearest', 'wrap')) - z; occ *= 1 / (1 + k * np.maximum(d, 0) * (1 / max(r, .08)) * .5)
        occ *= s.ao
        n = S // SIZE
        def down(a): return a.reshape(SIZE, n, SIZE, n, -1).mean((1, 3))
        c = down(np.clip(s.c, 0, 1)); a = down(s.a)
        C = np.dstack([enc(c), a]); D = np.dstack([down(nx) * .5 + .5, down(ny) * .5 + .5, down(occ), down(s.m)])
        for nme, A in (('c', C), ('d', D)): Image.fromarray((np.clip(A, 0, 1) * 255 + .5).astype(np.uint8), 'RGBA').save(OUT / f'{i:02d}_{nme}.png')

LAY = []   # (name, fn)
def layer(group):
    def d(f): LAY.append((group, f)); return f
    return d
WH = '#e6e3da'; GREY = '#8d9090'; BR = '#4b3a2e'; DK = '#2e3032'

# ---- A: the wall behind a deep balcony, 3.6 by 3.0 m: sliding doors, blinds and shutters at every height ----
def slider(i, seed, fr, **k):
    def f():
        s = Cell('A', 3.6, 3.0, seed); s.window(.35, .06, 3.25, 2.45, z=-.12, fr=fr, leaves=k.pop('leaves', 2), f=.06, **k); s.rect(.3, 2.45, 3.3, 2.62, None, .03); s.rect(.35, 0, 3.25, .06, '#a8a49b', -.02)
        return s
    return f
layer('A')(slider(0, 1, WH, cur=.55)); layer('A')(slider(1, 2, WH, cur=.3, shut=.35)); layer('A')(slider(2, 3, WH, shut=1.0))
@layer('A')
def _():
    s = Cell('A', 3.6, 3.0, 4); s.window(.25, .06, 1.75, 2.4, z=-.12, fr=WH, leaves=2, f=.06, cur=.4); s.window(2.25, .95, 3.2, 2.4, z=-.12, fr=WH, leaves=1, shut=.55); s.sill(2.2, 3.25, .95); s.ac(2.35, .12); return s
layer('A')(slider(4, 5, GREY, leaves=3, cur=.35)); layer('A')(slider(5, 6, WH, shut=.7, cur=.2))
@layer('A')
def _():
    s = Cell('A', 3.6, 3.0, 7); s.window(.3, .06, 2.6, 2.45, z=-.12, fr=WH, leaves=2, f=.06, blind=.4); s.pot(3.05, .02, 1.1); s.rect(2.86, 1.95, 3.0, 2.15, '#d8d2c2', .12); return s
@layer('A')
def _():
    s = Cell('A', 3.6, 3.0, 8); s.window(.5, .06, 3.3, 2.45, z=-.12, fr=WH, leaves=2, f=.06, cur=.8)
    for x in (.9, 1.75): s.rect(x, .42, x + .5, .47, '#dcdad2', .5); s.rect(x, .47, x + .04, .95, '#dcdad2', .5); s.rect(x + .02, .02, x + .06, .42, '#bdbbb3', .5); s.rect(x + .44, .02, x + .48, .42, '#bdbbb3', .5)
    s.pot(.22, .02, .7); return s

# ---- B: a side or back wall, 3.2 by 3.0 m: mostly blank ----
@layer('B0')
def _(): s = Cell('B', 3.2, 3.0, 11); return s
@layer('B0')
def _(): s = Cell('B', 3.2, 3.0, 12); s.streak(.2, 3, 3.0, 2.6, .12, 8); return s
@layer('B1')
def _(): s = Cell('B', 3.2, 3.0, 13); s.window(1.25, 1.35, 1.95, 2.3, leaves=1, z=-.16); s.sill(1.2, 2.0, 1.35, .05); return s
@layer('B1')
def _(): s = Cell('B', 3.2, 3.0, 14); s.window(1.25, 1.35, 1.95, 2.3, leaves=1, z=-.16, shut=.6); s.sill(1.2, 2.0, 1.35, .05); s.ac(1.2, .45); return s
def side(seed, kind):
    def f():
        s = Cell('B', 3.2, 3.0, seed); x0, x1, y0, y1 = 1.05, 2.15, .95, 2.4
        s.window(x0, y0, x1, y1, z=-.18, leaves=2, cur=.4 if kind != 2 else .7); s.sill(x0 - .08, x1 + .08, y0)
        if kind == 0:
            for a, b in ((x0 + .01, (x0 + x1) / 2 - .01), ((x0 + x1) / 2 + .01, x1 - .01)): s.shutter(a, y0 + .02, b, y1, -.05)
        if kind == 1:
            for a, b in ((x0 - .56, x0 - .03), (x1 + .03, x1 + .56)): s.shutter(a, y0 + .02, b, y1, .05)
        if kind == 2: s.shutter(x0 + .01, y0 + .02, (x0 + x1) / 2 - .01, y1, -.05); s.shutter(x1 + .03, y0 + .02, x1 + .56, y1, .05)
        if kind == 3: s.roller(x0, y0 + .5, x1, y1, -.12)
        return s
    return f
for i, k in enumerate((0, 1, 2, 3)): layer('B2')(side(21 + i, k))

# ---- C: Belle Epoque, 3.2 by 3.5 m: a tall french window in a moulded surround ----
def belle(seed, kind, head):
    def f():
        s = Cell('C', 3.2, 3.5, seed); x0, x1, y0, y1 = 1.02, 2.18, .1, 2.65
        s.band(0, .1, .06); s.window(x0, y0, x1, y1, z=-.24, leaves=2, bars=2, f=.08, cur=.6 if kind != 3 else .3)
        s.frame(x0, y0, x1, y1, .17, .06)
        if head == 0:   # a cornice on two brackets
            s.rect(x0 - .3, y1 + .3, x1 + .3, y1 + .4, None, .2); s.rect(x0 - .24, y1 + .22, x1 + .24, y1 + .3, None, .12); s.streak(x0 - .3, x0 - .1, y1 + .3, 1.2, .3, 4); s.streak(x1 + .1, x1 + .3, y1 + .3, 1.2, .3, 4)
            for x in (x0 - .2, x1 + .08): s.rect(x, y1 - .05, x + .12, y1 + .22, None, .1)
        if head == 1:   # a garland over the lintel
            X, Y = s.X - 1.6, s.Y - (y1 + .44); q = X / .56; d = np.abs(Y + .15 * (1 - q * q)) / np.sqrt(1 + (.54 * q) ** 2); r = .055 - .022 * np.abs(q); M = (np.abs(q) < 1) & (d < r)
            s.z[M] = .045 + np.sqrt(np.maximum(r * r - d * d, 0))[M] * (.8 + .35 * np.sin(q * 46) * np.sign(Y + .15 * (1 - q * q)))[M]
            for sg in (-1, 1): s.rect(1.6 + sg * .56 - .035, y1 + .2, 1.6 + sg * .56 + .035, y1 + .5, None, .07)
            s.rect(1.5, y1 - .02, 1.7, y1 + .3, None, .12); s.rect(x0 - .26, y1 + .56, x1 + .26, y1 + .64, None, .16); s.streak(x0 - .3, x1 + .3, y1 + .56, .8, .2, 7)
        if head == 2:   # a round head
            X, Y = s.X - 1.6, s.Y - y1; r = np.hypot(X, Y * 1.5); M = (r < .58) & (Y > 0); s.mask(M, WH, -.2); s.mask(M & (r < .5), '#2b3238', -.24, 0.0); s.mask(M & (np.abs(X) < .02), WH, -.2)
            M = (r >= .58) & (r < .76) & (Y > 0); s.z[M] = .07; s.c[M] = .88; s.a[M] = 1; s.m[M] = .5; s.rect(1.52, y1 + .36, 1.68, y1 + .58, None, .12)
        mid = (x0 + x1) / 2
        if kind == 0:
            for a, b in ((x0 + .01, mid - .01), (mid + .01, x1 - .01)): s.shutter(a, y0, b, y1, -.07)
        if kind in (1, 3):
            for a, b in ((x0 - .74, x0 - .18), (x1 + .18, x1 + .74)): s.shutter(a, y0, b, y1, .1)
        if kind == 2: s.shutter(x0 + .01, y0, mid - .01, y1, -.07); s.shutter(x1 + .18, y0, x1 + .74, y1, .1)
        return s
    return f
for i, (k, h) in enumerate(((0, 0), (1, 0), (2, 0), (3, 0))): layer('C0')(belle(31 + i, k, h))
for i, (k, h) in enumerate(((0, 1), (1, 1), (2, 1), (3, 2))): layer('C1')(belle(41 + i, k, h))

# ---- D: the ground floor, 4.4 by 4.6 m ----
def shop(seed, kind):
    def f():
        s = Cell('D', 4.4, 4.6, seed, 1.0); r = s.r
        stone = {0: '#cfc7b6', 1: '#5b4a3c', 2: '#b9b1a2', 3: '#d9d4c8', 4: '#3b3d3f', 5: '#c8bca4'}[kind]
        b = s.rect(0, 0, 4.4, 4.0, None, .06); s.c[b] = lin(stone) * (.88 + .24 * noise(r, 6, 5)[b])[..., None]; s.a[b] = 0
        for y in np.arange(.5, 4, .62): s.z[s.box(0, y, 4.4, y + .012)] -= .012
        s.rect(0, 4.0, 4.4, 4.2, None, .16); s.a[s.box(0, 4.0, 4.4, 4.2)] = 1; s.c[s.box(0, 4.0, 4.4, 4.2)] = .85
        s.rect(0, 0, 4.4, .3, lin('#77726a'), .09)
        fr = {0: BR, 1: '#b59a62', 2: DK, 3: DK, 4: '#c9c7c0', 5: DK}[kind]
        if kind in (0, 1, 2):
            s.rect(.35, .3, 4.05, 3.45, fr, -.12)
            s.glass(.45, .55, 2.75, 2.85, -.16); s.glass(2.95, .1, 3.95, 2.85, -.2); s.rect(3.42, .1, 3.48, 2.85, fr, -.17); s.rect(2.75, .1, 2.95, 3.45, fr, -.05)
            sg = {0: '#26392f', 1: '#efe9da', 2: '#7c2f2b'}[kind]; s.rect(.4, 2.95, 4.0, 3.4, sg, -.02)
            s.text(('BOULANGERIE', 'Immobilier', 'Tabac  Presse')[kind], .7, 3.7, 3.05, 3.3, '#d9cfae' if kind != 1 else '#33302a', ('georgiab.ttf', 'georgiai.ttf', 'arialbd.ttf')[kind], .01)
            if kind == 1:
                for i in range(4):
                    for j in range(3): s.rect(.62 + i * .52, .8 + j * .6, 1.0 + i * .52, 1.28 + j * .6, lin('#dcd8cc') * .6, None, .3); s.rect(.65 + i * .52, 1.0 + j * .6, .97 + i * .52, 1.24 + j * .6, lin(['#8aa0ac', '#a89a80', '#7f8f70'][r.integers(3)]) * .5, None, .3)
            else: s.goods(.48, 2.72, .58, 1.75, 'bread' if kind == 0 else 'books')
        if kind == 3:   # a bank: two tall bays between piers
            for x in (.4, 2.4): s.rect(x, .3, x + 1.6, 3.5, DK, -.2); s.glass(x + .08, .38, x + 1.52, 2.6, -.25, blind=.25); s.glass(x + .08, 2.68, x + 1.52, 3.42, -.25)
            s.rect(1.9, 3.6, 3.0, 3.86, '#4c5a66', .1)
        if kind == 4:   # a garage door
            b = s.box(.5, 0, 3.9, 2.9); t = (s.Y[b] / .11) % 1; s.c[b] = lin('#a9a69d') * (.75 + .25 * t)[..., None]; s.z[b] = -.3 + .012 * np.sin(np.pi * t); s.rect(.5, 0, 3.9, .1, '#4a4845', -.28); s.rect(1.7, 3.1, 2.7, 3.35, '#e4e1d8', .1)
        if kind == 5:   # the flats' entrance: a glazed door, an iron grille, planting
            s.rect(1.35, .1, 3.05, 3.1, BR, -.35); s.glass(1.5, .3, 2.15, 2.4, -.4); s.glass(2.25, .3, 2.9, 2.4, -.4); s.glass(1.5, 2.5, 2.9, 3.0, -.4)
            for x in np.arange(1.55, 2.9, .12): s.rect(x, .3, x + .018, 2.4, DK, -.36)
            s.rect(1.1, 3.1, 3.3, 3.26, None, .35); s.pot(.75, .02, 1.3); s.pot(3.65, .02, 1.3); s.rect(3.22, 1.4, 3.42, 1.8, '#a58a52', .1)
        return s
    return f
for i in range(6): layer('D')(shop(51 + i, i))

# ---- E: a rusticated ground floor (Belle Epoque), 3.2 by 4.6 m ----
def rust(seed, kind):
    def f():
        s = Cell('E', 3.2, 4.6, seed); s.z += .08
        for j, y in enumerate(np.arange(.5, 4.1, .4)):
            s.z[s.box(0, y - .02, 3.2, y + .02)] = 0
            for x in np.arange((j % 2) * .4, 3.3, .8): s.z[s.box(x - .015, y, x + .015, y + .4)] = .02
        s.band(4.1, 4.35, .22, 1.08); s.band(4.0, 4.1, .12, 1.08); s.rect(0, 0, 3.2, .45, lin('#8b857a'), .12)
        x0, x1, top = 1.0, 2.2, 2.9; X, Y = s.X - 1.6, s.Y - top; M = (np.abs(X) < .6) & (s.Y < top) & (s.Y > .05) | ((np.hypot(X, Y) < .6) & (Y >= 0))
        if kind == 0: s.mask(M, BR, -.3); s.glass(1.1, .9, 1.55, 2.85, -.34); s.glass(1.65, .9, 2.1, 2.85, -.34); s.mask((np.hypot(X, Y) < .5) & (Y > .06), '#2b3238', -.34, 0.0)
        else:
            s.mask(M, '#31343a', -.3); s.glass(1.08, .5, 2.12, 2.8, -.34, cur=.2); s.mask((np.hypot(X, Y) < .5) & (Y > .06), '#2b3238', -.34, 0.0)
            for x in np.arange(1.05, 2.2, .13): s.rect(x, .1, x + .02, 1.1, DK, -.2)
            s.rect(1.0, 1.08, 2.2, 1.13, DK, -.19)
        return s
    return f
layer('E')(rust(61, 0)); layer('E')(rust(62, 1))

# ---- F: a tower's or an office's wall, 3.6 by 3.0 m ----
@layer('F')
def _(): s = Cell('F', 3.6, 3.0, 71); s.window(.12, .85, 3.48, 2.6, z=-.1, fr=DK, leaves=3, f=.045, blind=.3); s.rect(0, .7, 3.6, .85, None, .08); return s
@layer('F')
def _(): s = Cell('F', 3.6, 3.0, 72); s.window(.12, .85, 3.48, 2.6, z=-.1, fr=DK, leaves=3, f=.045, cur=.3); s.rect(0, .7, 3.6, .85, None, .08); return s

# ---- R: balustrades, 2.4 m by 1.0 m, colour alpha = cover ----
def rail(seed, kind):
    def f():
        s = Cell('R', 2.4, 1.0, seed, 0.0); X, Y = s.X, s.Y; ir = '#26282a'
        def on(M, col, z=.02, m=.5): s.c[M] = lin(col) if isinstance(col, str) else col; s.a[M] = 1; s.z[M] = z; s.m[M] = m
        s.c[:] = lin(ir); 
        if kind == 0:   # plain bars
            on(((X / .12) % 1 < .15), ir); on((Y > .94) | ((Y > .07) & (Y < .1)), ir, .03)
            on(np.abs(((X / 1.2) % 1) - .5) < .018, ir, .03)
        if kind == 1:   # wrought iron: bars, rings and scrolls
            on(((X / .15) % 1 < .12), ir); on((Y > .94) | ((Y > .05) & (Y < .08)) | ((Y > .74) & (Y < .765)), ir, .03)
            u = ((X / .3) % 1 - .5) * .3; r = np.hypot(u, Y - .85); on((r < .085) & (r > .06), ir, .03)
            for sg in (-1, 1): 
                r = np.hypot(u - sg * .055, Y - .42); on((r < .07) & (r > .047), ir, .03)
            r = np.hypot(u, Y - .22); on((r < .1) & (r > .075), ir, .03); r = np.hypot(u, Y - .6); on((r < .05), ir, .04)
        if kind == 2:   # stone balusters
            on((Y > .84), (.8,) * 3, .1); on(Y < .1, (.78,) * 3, .08); u = ((X / .24) % 1 - .5) * .24; yy = np.clip((Y - .1) / .74, 0, 1)
            w = .034 + .05 * np.exp(-((yy - .3) / .2) ** 2) + .03 * (yy > .9) + .03 * (yy < .07); on((np.abs(u) < w) & (Y >= .1) & (Y <= .84), (.78,) * 3, .05)
            q = (np.abs(u) < w); s.z[q & (Y > .1) & (Y < .84)] = np.sqrt(np.maximum(w * w - u * u, 0))[q & (Y > .1) & (Y < .84)]
        if kind == 3:   # glass in a slim rail
            s.a[:] = .3; s.c[:] = lin('#8fa09f'); s.m[:] = .25; on(Y > .95, '#c9ccca', .04); on(np.abs(((X / 1.2) % 1) - .5) < .017, '#b9bcba', .04); on(Y < .05, '#b9bcba', .03)
        if kind == 4:   # smoked glass
            s.a[:] = .72; s.c[:] = lin('#4a3c33'); s.m[:] = .25; on(Y > .95, '#4a4a48', .04); on(np.abs(((X / 1.2) % 1) - .5) < .015, '#4a4a48', .04)
        if kind == 5:   # a rendered parapet with a rail on top
            s.c[:] = .8 * (.93 + .1 * noise(s.r, 6, 4))[..., None]; s.a[:] = (Y < .72); s.c[Y >= .72] = lin('#c4c4be'); on((Y > .95), '#c4c4be', .03); on((np.abs(((X / .8) % 1) - .5) < .016) & (Y > .72), '#c4c4be', .03)
        return s
    return f
for i in range(6): layer('R')(rail(81 + i, i))

# ---- T: surfaces that tile ----
@layer('T0')      # plain render, 3 m
def _(): s = Cell('T', 3.0, 3.0, 91); return s
@layer('T1')      # canal tiles: 2.4 m across by 2.4 m of slope
def _():
    s = Cell('T', 2.4, 2.4, 92, 0.0); X, Y = s.X, s.Y; col = np.floor(X / .2).astype(int); row = np.floor(Y / .3).astype(int); u = (X / .2) % 1 - .5; v = (Y / .3) % 1
    s.z = .05 * np.cos(np.pi * u) * 1.0 + .02 * (1 - v); q = s.r.random((13, 13)); t = q[row % 8, col % 12]; q2 = s.r.random((13, 13))[row % 8, col % 12]
    s.c = lin('#a5745a')[None, None] * (.62 + .6 * t)[..., None]; g = q2 > .8; s.c[g] = s.c[g] * [.85, .95, 1.0]; s.c *= (.75 + .45 * noise(s.r, 7, 4))[..., None]; s.c *= np.where((v < .09) | (np.abs(u) > .44), .45, 1)[..., None]; return s
@layer('T2')      # a flat roof: grey membrane and gravel, 6 m
def _():
    s = Cell('T', 6, 6, 93, 0.0); s.c = lin('#9d998f')[None, None] * (.7 + .5 * noise(s.r, 9, 6))[..., None]
    for x in np.arange(0, 6, 1): s.c[np.abs(s.X - x - .02) < .015] *= .7
    return s
@layer('T3')      # leaves, for hedges and creepers, 1.6 m
def _():
    s = Cell('T', 1.6, 1.6, 94, 0.0); s.c[:] = lin('#141a10')
    for _ in range(2600):
        x, y, r, an = s.r.random() * 1.6, s.r.random() * 1.6, s.r.uniform(.02, .045), s.r.random() * 3.14; z = s.r.random(); cc = lin('#4d5f35') * (.35 + .9 * z) * s.r.uniform(.8, 1.2, 3)
        i0, i1, j0, j1 = [int(v / 1.6 * S) for v in (y - r, y + r, x - r, x + r)]; jj, ii = np.meshgrid(np.arange(j0, j1), np.arange(i0, i1)); dx, dy = jj / S * 1.6 - x, ii / S * 1.6 - y; a, b = dx * np.cos(an) + dy * np.sin(an), -dx * np.sin(an) + dy * np.cos(an)
        M = a * a / (r * r) + b * b / (r * r * .25) < 1; ii, jj = ii[M] % S, jj[M] % S; q = s.z[ii, jj] < z * .08; s.z[ii[q], jj[q]] = z * .08; s.c[ii[q], jj[q]] = cc
    return s
@layer('T4')      # awning cloth, 1.2 m: plain
def _(): s = Cell('T', 1.2, 1.2, 95, 0.0); s.c *= (.9 + .15 * noise(s.r, 5, 3))[..., None]; s.m[:] = 1.0; return s
@layer('T5')      # awning cloth: wide stripes, the pale ones left white
def _():
    s = Cell('T', 1.2, 1.2, 96, 0.0); s.c *= (.9 + .15 * noise(s.r, 5, 3))[..., None]; M = (s.X / .3) % 1 < .5; s.m[M] = 1.0; s.c[~M] = lin('#dcd7ca'); return s
@layer('T6')      # a dry-stone or concrete retaining wall, 3 m
def _():
    s = Cell('T', 3, 3, 97, 0.0); r = s.r; y = 0; s.c[:] = lin('#57524a')
    while y < 3 - .05:
        h = min(r.uniform(.18, .34), 3 - y); h = 3 - y if 3 - y - h < .12 else h; x = -r.random() * .4
        while x < 3: w = r.uniform(.22, .6); b = s.rect(max(x, 0) + .012, y + .012, min(x + w, 3) - .012, y + h - .012, lin(['#a59d8d', '#98907f', '#b1a898', '#8d8779'][r.integers(4)]) * r.uniform(.8, 1.1), r.uniform(.03, .07)); x += w
        y += h
    s.c *= (.72 + .5 * noise(r, 10, 5))[..., None]; s.z += .02 * noise(r, 24, 4); return s

@layer('T7')      # weather: broad patches and streaks, read by every wall at 12 by 16 m (only its red is used)
def _():
    s = Cell('T', 3, 3, 98, 0.0); r = s.r; a = noise(r, 4, 5); b = noise(r, 3, 5, 8, 1); c = noise(r, 9, 4, 6, 1); v = .5 * a + .3 * b + .2 * c; v = np.clip((v - v.mean()) / v.std() * .22 + .62, 0, 1); s.c = np.repeat(v[..., None], 3, 2); s.m[:] = .5; s.z[:] = 0; return s

# ---- S: eight more shops, 4.4 by 4.6 m: the front's joinery in the building's accent colour on half of them ----
def shop2(seed, word, font, goods, own, plan, stone, sign, ink):
    def f():
        s = Cell('S', 4.4, 4.6, seed, 1.0); r = s.r; b = s.box(0, 0, 4.4, 4.0)
        if stone: s.rect(0, 0, 4.4, 4.0, None, .06); s.c[b] = lin(stone) * (.88 + .24 * noise(r, 6, 5)[b])[..., None]; s.a[b] = 0
        s.rect(0, 4.0, 4.4, 4.2, None, .16); q = s.box(0, 4.0, 4.4, 4.2); s.a[q] = 1; s.c[q] = .85; s.rect(0, 0, 4.4, .3, lin('#77726a'), .09); s.streak(0, 4.4, 4.0, .8, .25, 8)
        fr = (.8, .8, .8) if own else lin('#3a3c3d'); m = 1.0 if own else .5; J = lambda *q, z: s.rect(*q, fr, z, m)
        if plan == 0:     # door in the middle, a window each side, a stall riser
            J(.3, .3, 4.1, 3.5, z=-.1); 
            for x in (.42, 2.88): s.glass(x, .75, x + 1.12, 2.8, -.16); s.rect(x + .08, .4, x + 1.04, .66, fr, -.12, m)
            s.glass(1.78, .2, 2.62, 2.2, -.42); s.glass(1.78, 2.3, 2.62, 2.8, -.42); gx = ((.44, 1.52), (2.9, 3.98)); gy = .78
        elif plan == 1:   # all glass between two piers, a double door at the right
            J(.2, .12, 4.2, 3.5, z=-.14); s.glass(.28, .2, 1.45, 2.85, -.2); s.glass(1.51, .2, 2.68, 2.85, -.2); s.glass(2.8, .14, 3.42, 2.85, -.26); s.glass(3.48, .14, 4.12, 2.85, -.26); gx = ((.32, 1.42), (1.54, 2.65)); gy = .3
        else:             # a cafe: folding doors, menus, a lamp each side
            J(.3, .1, 4.1, 3.5, z=-.1)
            for i in range(5): s.glass(.4 + i * .73, .45, 1.03 + i * .73, 2.8, -.17); s.rect(.42 + i * .73, .16, 1.01 + i * .73, .4, fr, -.12, m)
            gx = (); s.rect(.06, 1.2, .24, 1.7, '#d9d4c4', .1); 
            for x in (.12, 4.2): s.rect(x, 2.6, x + .1, 2.85, '#2b2b2a', .16)
        s.rect(.3, 2.9, 4.1, 3.5, sign or fr, -.02, None if sign else m); s.rect(.3, 3.5, 4.1, 3.58, fr, .1, m); s.rect(.3, 2.86, 4.1, 2.9, fr, .02, m)
        s.text(word, .6, 3.8, 3.03, 3.37, ink, font, 0)
        for g0, g1 in gx:
            if goods == 'dress': s.figure((g0 + g1) / 2 - .25, gy, 1.65, ['#7a3a3a', '#38485a', '#b9a78a'][r.integers(3)]); s.figure((g0 + g1) / 2 + .27, gy, 1.7, ['#d8d2c4', '#5a5f4a', '#2c2e30'][r.integers(3)])
            elif goods: s.goods(g0, g1, gy, gy + 1.35, goods)
        if word == 'Pharmacie': s.rect(3.72, 3.6, 3.92, 3.98, '#2f7d4a', .3); s.rect(3.63, 3.69, 4.01, 3.89, '#2f7d4a', .3)
        return s
    return f
for i, a in enumerate((('Pharmacie', 'arialbd.ttf', 'boxes', 0, 1, '#cbc4b4', '#e8e5dc', '#2f6a45'), ('Fleuriste', 'georgiai.ttf', 'flowers', 1, 0, None, None, '#e9e2cc'), ('Librairie', 'georgiab.ttf', 'books', 1, 0, '#c2b8a3', None, '#e2d3a0'), ('Café Bar', 'georgiab.ttf', None, 1, 2, None, '#33291f', '#dcc690'),
    ('MODE', 'arial.ttf', 'dress', 0, 1, '#d5cfc2', '#dedad0', '#2b2b2b'), ('Cave à vins', 'georgiai.ttf', 'bottles', 1, 0, '#9d9486', None, '#e3d8b8'), ('Restaurant', 'georgia.ttf', None, 0, 2, '#d8cfbc', '#5a2a28', '#e6dbc0'), ('Coiffure', 'arial.ttf', 'boxes', 1, 1, None, '#2f3133', '#dcd9d0'))): layer('S')(shop2(101 + i, *a))

names = {}
if __name__ == '__main__':
    for i, (g, _) in enumerate(LAY): names.setdefault(g, [i, 0]); names[g][1] += 1
    def run(i): LAY[i][1]().save(i)
    from concurrent.futures import ThreadPoolExecutor; import subprocess
    if len(sys.argv) > 3 and sys.argv[3].isdigit():
        run(int(sys.argv[3])); sys.exit()
    pick = [int(v) for v in sys.argv[3].split(',')] if len(sys.argv) > 3 and ',' in sys.argv[3] else range(len(LAY))
    with ThreadPoolExecutor(8) as ex: list(ex.map(lambda i: subprocess.run([sys.executable, __file__, str(OUT), str(SIZE), str(i)], check=True), pick))
    (OUT / 'index.json').write_text(json.dumps({'size': SIZE, 'count': len(LAY), 'groups': names}))
    print(len(LAY), names)
    n = len(LAY); cols = 8; rows = -(-n // cols)
    sh = Image.new('RGB', (cols * SIZE, rows * SIZE * 1)); sd = Image.new('RGB', sh.size)
    for i in range(n):
        c = np.asarray(Image.open(OUT / f'{i:02d}_c.png')).astype(float) / 255; d = np.asarray(Image.open(OUT / f'{i:02d}_d.png')).astype(float) / 255
        L = np.array([-.45, .6, .66]); nn = np.dstack([d[..., 0] * 2 - 1, d[..., 1] * 2 - 1]); nz = np.sqrt(np.clip(1 - (nn ** 2).sum(-1), 0, 1)); sh1 = np.clip(nn[..., 0] * L[0] + nn[..., 1] * L[1] + nz * L[2], 0, 1) * 1.1 + .35 * d[..., 2]
        cl = np.where(c[..., :3] <= .04045, c[..., :3] / 12.92, ((c[..., :3] + .055) / 1.055) ** 2.4); wall = np.array([.62, .54, .42]) / .8; acc = np.array([.28, .36, .26]) / .6
        cl = cl * (1 + (wall - 1) * c[..., 3:]) if LAY[i][0] != 'R' else cl * c[..., 3:] + .25 * (1 - c[..., 3:])
        cl = cl * (1 + (acc - 1) * np.clip((d[..., 3:] - .6) / .4, 0, 1)); im = Image.fromarray((np.clip(enc(cl * sh1[..., None]), 0, 1) * 255).astype(np.uint8))
        sh.paste(im, (i % cols * SIZE, i // cols * SIZE))
    sh.save(OUT / 'sheet.jpg', quality=90)
