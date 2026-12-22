"""The facade cells of the two big night cities (js/r3-bigcity.js): one texture-array layer per bay by one floor, drawn from
code with the parts of tools/city_cells.py (its Cell: frames, panes, ledges with a depth in metres; normal and occlusion come
from that depth). Nothing photographed.
  c  rgb colour (sRGB), a the wall (1: takes the building's own colour, 0: painted as it is; on the rails: what they cover)
  d  r, g the tangent normal, b occlusion, a the surface: 0 clear (a room behind it), 0.25 glass with a curtain, a blind or a
     spandrel's back close behind it, 0.5 matt, 1 matt in the building's accent colour
usage: python tools/bigcity_cells.py OUT_DIR [size] [layer | layer,layer]      then tools/bigcity_ktx.py packs it"""
import sys, json, pathlib
import numpy as np
from PIL import Image
sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
import city_cells as cc
from city_cells import Cell, lin, enc, noise, S, OUT, SIZE
LAY = []
def layer(g):
    def d(f): LAY.append((g, f)); return f
    return d
DK, AL, WH, GR = '#26292c', '#a9adb0', '#dcdad3', '#6f7478'
SPAN = lin('#39434a')

def pane(s, x0, y0, x1, y1, z=-.05, blind=0, cur=0, ccol='#d9d4c8'): s.glass(x0, y0, x1, y1, z, blind=blind, cur=cur, ccol=ccol)
def spandrel(s, x0, y0, x1, y1, z=-.05, k=1.0):
    b = s.rect(x0, y0, x1, y1, SPAN * k, z, .25); s.c[b] *= (.92 + .16 * (s.Y[b] - y0) / max(y1 - y0, .01))[..., None]
def cap(s, x0, y0, x1, y1, z=.05, col=None, a=1):
    b = s.rect(x0, y0, x1, y1, col, z, .5); s.a[b] = a if col is None else 0
    if col is None: s.c[b] = .78
def grime(s, y, L=.7, k=.14): s.streak(0, s.w, y, L, k, 12)

# ---- G0: unitised curtain wall, 3.0 by 3.9 m: two panes a bay, a glazed spandrel in front of the slab ----
def cw(seed, blinds, half=False):
    def f():
        s = Cell('G0', 3.0, 3.9, seed); s.z[:] = -.05
        for i in range(2):
            x0, x1 = i * 1.5, (i + 1) * 1.5
            spandrel(s, x0, 0, x1, .75); spandrel(s, x0, 3.35, x1, 3.9); pane(s, x0, .75, x1, 3.35, blind=blinds[i])
        for x in (0, 1.5, 3.0): cap(s, x - .03, 0, x + .03, 3.9, .07)
        for y in (.75, 3.35): cap(s, 0, y - .025, 3.0, y + .025, .02)
        if half: cap(s, 0, 1.55, 3.0, 1.59, .015)
        return s
    return f
layer('G0')(cw(1, (0, 0))); layer('G0')(cw(2, (.35, 0))); layer('G0')(cw(3, (0, .62), True)); layer('G0')(cw(4, (.18, .22)))
# ---- G1: panes the whole floor high, butt joints, a shadow gap at the slab, 3.0 by 3.9 ----
def full(seed, blinds):
    def f():
        s = Cell('G1', 3.0, 3.9, seed); s.z[:] = -.02
        for i in range(2): pane(s, i * 1.5, .28, (i + 1) * 1.5, 3.9, -.02, blind=blinds[i])
        spandrel(s, 0, 0, 3, .28, -.02, .8)
        for x in (0, 1.5, 3.0): s.rect(x - .012, 0, x + .012, 3.9, DK, -.035)
        s.rect(0, .27, 3, .3, DK, -.035); return s
    return f
layer('G1')(full(11, (0, 0))); layer('G1')(full(12, (.3, .3))); layer('G1')(full(13, (0, .7)))
# ---- G2: ribbon windows between metal or concrete spandrels, 3.6 by 3.6 ----
def ribbon(seed, blinds, conc=False):
    def f():
        s = Cell('G2', 3.6, 3.6, seed); s.z[:] = .1
        s.rect(0, 1.0, 3.6, 2.7, DK, -.12)
        for i in range(3): pane(s, .03 + i * 1.2, 1.05, i * 1.2 + 1.17, 2.65, -.15, blind=blinds[i])
        if conc:
            for x in (0, 1.8, 3.6): s.z[s.box(x - .012, 0, x + .012, 1.0)] = .07; s.z[s.box(x - .012, 2.7, x + .012, 3.6)] = .07
        else:
            for x in (0, 1.2, 2.4, 3.6):
                for q in ((0, 1.0), (2.7, 3.6)): b = s.box(x - .01, q[0], x + .01, q[1]); s.z[b] = .06; s.c[b] *= .6
        cap(s, 0, .96, 3.6, 1.02, .16); cap(s, 0, 2.68, 3.6, 2.76, .14); grime(s, .96, .8, .2 if conc else .1); return s
    return f
layer('G2')(ribbon(21, (0, .3, 0))); layer('G2')(ribbon(22, (.6, 0, .25), True)); layer('G2')(ribbon(23, (0, 0, .8), True))
# ---- G3: stone or metal fins with tall panes between them, 3.0 by 3.6 ----
def fins(seed, bl):
    def f():
        s = Cell('G3', 3.0, 3.6, seed); s.z[:] = .16
        for i in range(2):
            a, b = i * 1.5 + .3, i * 1.5 + 1.2; s.rect(a, 0, b, 3.6, DK, -.12); spandrel(s, a + .04, 0, b - .04, .7, -.15, .9); pane(s, a + .04, .74, b - .04, 3.5, -.16, blind=bl[i])
            s.rect(a, .69, b, .75, DK, -.1)
        for x in (.15, 1.35, 1.65, 2.85): s.z[s.box(x - .008, 0, x + .008, 3.6)] = .13
        s.z[s.box(0, 1.79, 3, 1.81)] -= .03; grime(s, 3.6, 2, .08); return s
    return f
layer('G3')(fins(31, (0, .3))); layer('G3')(fins(32, (.55, 0))); layer('G3')(fins(33, (0, 0)))
# ---- P: precast concrete with one deep window a bay, 3.6 by 3.3 ----
def punch(seed, kind):
    def f():
        s = Cell('P', 3.6, 3.3, seed); s.z[:] = .12; x0, x1, y0, y1 = .55, 3.05, .85, 2.7
        s.z[s.box(x0 - .12, y0 - .12, x1 + .12, y1 + .12)] = .02; b = s.box(x0 - .12, y0 - .12, x1 + .12, y0); s.c[b] *= 1.06
        s.window(x0, y0, x1, y1, z=-.16, fr=DK if kind != 2 else AL, leaves=2 if kind != 1 else 3, f=.045, cur=(.5, .0, .3, .8)[kind], blind=(0, .4, 0, 0)[kind])
        for y in (0, 3.3): s.z[s.box(0, y - .012, 3.6, y + .012)] = .08
        for x in (0, 3.6): s.z[s.box(x - .012, 0, x + .012, 3.3)] = .08
        s.streak(x0 - .1, x1 + .1, y0 - .12, .7, .22, 8); return s
    return f
for i in range(4): layer('P')(punch(41 + i, i))
# ---- H: a hotel's room bay, 4.0 by 3.0: a wide window, the grille of its cooler under it, curtains in every state ----
def hotel(seed, cur, blind=0):
    def f():
        s = Cell('H', 4.0, 3.0, seed); s.z[:] = .06; s.rect(.28, .3, 3.72, 2.72, DK, -.04)
        for i in range(3): pane(s, .33 + i * 1.13, .78, 1.41 + i * 1.13, 2.67, -.09, cur=cur[i], blind=blind, ccol='#e2dccb')
        q = s.box(.33, .35, 3.67, .72); t = (s.Y[q] / .045) % 1; s.c[q] = lin('#7d8082') * (.55 + .45 * t)[..., None]; s.z[q] = -.06 + .02 * t; s.a[q] = 0; s.m[q] = .5
        for y in (0, 3.0): s.z[s.box(0, y - .012, 4, y + .012)] = .03
        s.streak(.3, 3.7, .3, .3, .2, 8); return s
    return f
layer('H')(hotel(51, (1, 0, 1))); layer('H')(hotel(52, (1, 1, 1))); layer('H')(hotel(53, (0, 0, .3))); layer('H')(hotel(54, (.6, 0, 0)))
# ---- K: the wall behind a deep balcony, 4.0 by 3.0: sliding doors, a lamp, chairs, planting ----
def deck(seed, kind):
    def f():
        s = Cell('K', 4.0, 3.0, seed); s.window(.3, .04, 3.1 if kind else 3.7, 2.6, z=-.1, fr=DK, leaves=2 + (kind == 0), f=.05, cur=(.5, .9, .3)[kind])
        if kind: s.rect(3.35, .02, 3.8, 2.2, '#5d4c3c', -.06); s.rect(3.2, 2.0, 3.28, 2.25, '#e6dcc4', .1)
        for x in ((.6, 2.4), (1.2,), (2.0,))[kind]: s.rect(x, .4, x + .6, .46, '#c9c5ba', .5); s.rect(x, .46, x + .05, .95, '#c9c5ba', .5); s.rect(x + .05, .02, x + .09, .4, GR, .5); s.rect(x + .5, .02, x + .54, .4, GR, .5)
        if kind == 2: s.pot(3.5, .02, 1.2, '#8b8880', '#3c4f2a')
        return s
    return f
for i in range(3): layer('K')(deck(61 + i, i))
# ---- F: a block of flats in the tropics, 3.4 by 3.0: windows with hoods, coolers on their ledge ----
def flat(seed, kind):
    def f():
        s = Cell('F', 3.4, 3.0, seed); s.z[:] = .05
        if kind < 2:
            s.window(.4, .95, 3.0, 2.5, z=-.12, fr=AL, leaves=4 if kind else 3, f=.04, cur=(.5, .3)[kind]); cap(s, .25, 2.55, 3.15, 2.66, .4); s.streak(.4, 3.0, .95, .8, .25, 8)
        else:
            s.window(.35, .95, 1.75, 2.5, z=-.12, fr=AL, leaves=2, f=.04, cur=.6); s.rect(2.1, .2, 3.15, 2.6, None, -.35); s.c[s.box(2.1, .2, 3.15, 2.6)] *= .6; s.ac(2.2, .3); s.ac(2.2, 1.35); cap(s, .2, 2.55, 1.9, 2.66, .4)
        s.z[s.box(0, 0, 3.4, .02)] = .02; return s
    return f
for i in range(3): layer('F')(flat(71 + i, i))
# ---- B: blank walls: cast concrete with its form joints and ties; metal cassettes; big stone slabs ----
@layer('B0')
def _():
    s = Cell('B', 3.6, 3.0, 81); s.c *= (.86 + .24 * noise(s.r, 4, 5))[..., None]
    for x in (0, 1.8, 3.6): s.z[s.box(x - .01, 0, x + .01, 3)] = -.03
    for y in (0, 1.5, 3.0): s.z[s.box(0, y - .01, 3.6, y + .01)] = -.03
    for x in (.45, 1.35, 2.25, 3.15):
        for y in (.4, 1.1, 1.9, 2.6): s.z[np.hypot(s.X - x, s.Y - y) < .025] = -.04; s.c[np.hypot(s.X - x, s.Y - y) < .025] *= .6
    grime(s, 3.0, 2.6, .1); return s
@layer('B1')
def _():
    s = Cell('B', 3.6, 3.0, 82); s.c[:] = .8 * (.96 + .05 * noise(s.r, 3, 3))[..., None]
    for i in range(3):
        for j in range(3): t = s.r.uniform(.94, 1.05); s.c[s.box(i * 1.2, j, i * 1.2 + 1.2, j + 1)] *= t
    for x in (0, 1.2, 2.4, 3.6): b = s.box(x - .012, 0, x + .012, 3); s.z[b] = -.05; s.c[b] = .25
    for y in (0, 1, 2, 3): b = s.box(0, y - .012, 3.6, y + .012); s.z[b] = -.05; s.c[b] = .25
    return s
@layer('B2')
def _():
    s = Cell('B', 3.6, 3.0, 83); n = noise(s.r, 14, 5); s.c[:] = .8 * (.84 + .3 * n)[..., None]
    for j in range(4):
        o = .45 * (j % 2)
        for i in range(-1, 4): q = s.box(i * .9 + o, j * .75, i * .9 + o + .9, j * .75 + .75); s.c[q] *= s.r.uniform(.9, 1.08); s.z[s.box(i * .9 + o - .006, j * .75, i * .9 + o + .006, j * .75 + .75)] = -.02
        s.z[s.box(0, j * .75 - .006, 3.6, j * .75 + .006)] = -.02
    return s
# (vertical ribbed metal)
@layer('B3')
def _():
    s = Cell('B', 3.6, 3.0, 84); t = (s.X / .3) % 1; s.z[:] = .05 * np.clip(np.minimum(t, 1 - t) * 6 - .6, 0, 1); s.c[:] = .8 * (.95 + .06 * noise(s.r, 5, 3))[..., None]; s.z[s.box(0, 0, 3.6, .02)] = 0; return s
# ---- L: double height lobbies, 6.0 by 6.0 ----
def lobby(seed, kind):
    def f():
        s = Cell('L', 6.0, 6.0, seed); r = s.r; s.z[:] = .1
        if kind == 0:     # all glass on slim steel, revolving door
            s.rect(0, 0, 6, 5.5, DK, -.1)
            for i in range(4):
                for a, b in ((.12, 2.9), (2.98, 5.4)): pane(s, i * 1.5 + .04, a, i * 1.5 + 1.46, b, -.14)
            s.rect(1.9, .02, 4.1, 2.9, '#8d8f90', .0); X = s.X[s.box(2, .1, 4, 2.6)]; pane(s, 2.0, .1, 4.0, 2.6, 0); b = s.box(2, .1, 4, 2.6); s.z[b] = np.sqrt(np.maximum(1 - (X - 3) ** 2, 0)) * .3; s.rect(2.98, .1, 3.02, 2.6, AL, .3)
        elif kind == 1:   # stone piers, bronze framed bays, a pair of doors
            for i in range(2):
                x = i * 3 + .55; s.rect(x, .05, x + 1.9, 5.3, '#6b543a', -.18); pane(s, x + .07, 3.0, x + 1.83, 5.23, -.22)
                if i: pane(s, x + .07, .15, x + .92, 2.9, -.24); pane(s, x + .98, .15, x + 1.83, 2.9, -.24); s.rect(x + .84, 1.0, x + .88, 1.6, '#c9a565', -.18); s.rect(x + 1.02, 1.0, x + 1.06, 1.6, '#c9a565', -.18)
                else: pane(s, x + .07, .5, x + 1.83, 2.9, -.22)
            for y in np.arange(.75, 6, .75): s.z[s.box(0, y - .01, 6, y + .01)] -= .02
        else:             # office entrance: glass wall behind fins, a desk inside
            s.rect(0, 0, 6, 5.6, DK, -.2)
            for i in range(3): pane(s, i * 2 + .05, .1, i * 2 + 1.95, 5.5, -.24)
            s.rect(2.0, 2.6, 4.0, 2.7, AL, -.15); s.rect(2.98, .1, 3.02, 2.6, AL, -.2)
            for x in (0, 2, 4, 6): cap(s, x - .06, 0, x + .06, 5.6, .3)
        b = s.box(0, 5.5, 6, 6); s.z[b] = .22; s.a[b] = 1; s.c[b] = .8; s.m[b] = .5; s.rect(0, 0, 6, .1, '#5e5c58', .1); return s
    return f
for i in range(3): layer('L')(lobby(91 + i, i))
# ---- S: shops and restaurants, 5.0 by 5.0, invented names ----
def shop(seed, word, font, ink, sign, plan, frame, own=0):
    def f():
        s = Cell('S', 5.0, 5.0, seed); r = s.r; s.z[:] = .12; fr = (.8, .8, .8) if own else lin(frame); m = 1.0 if own else .5
        s.rect(.15, 0, 4.85, 4.3, fr, -.04, m)
        if plan == 0:   # glass from the ground, a door at the right
            pane(s, .22, .12, 1.8, 3.2, -.1); pane(s, 1.86, .12, 3.44, 3.2, -.1); pane(s, 3.55, .1, 4.78, 2.6, -.3); pane(s, 3.55, 2.68, 4.78, 3.2, -.1); s.rect(3.66, .9, 3.7, 1.5, AL, -.24)
        elif plan == 1: # folding doors, a menu, planters
            for i in range(6): pane(s, .22 + i * .77, .35, .22 + i * .77 + .7, 3.2, -.12); s.rect(.24 + i * .77, .1, .2 + i * .77 + .7, .33, fr, -.08, m)
            s.pot(.45, .02, .9, '#4b4a48', '#3a4c2b'); s.pot(4.5, .02, .9, '#4b4a48', '#3a4c2b')
        else:           # door in the middle, two windows
            pane(s, .25, .55, 1.85, 3.2, -.1); pane(s, 3.15, .55, 4.75, 3.2, -.1); s.rect(1.9, 0, 3.1, 3.25, fr, -.4, m); pane(s, 1.98, .08, 3.02, 2.5, -.44); pane(s, 1.98, 2.58, 3.02, 3.2, -.44)
        s.rect(.15, 3.3, 4.85, 4.25, sign, .06); s.text(word, .5, 4.5, 3.5, 4.06, ink, font, .1)
        b = s.box(0, 4.3, 5, 4.6); s.z[b] = .3; s.streak(0, 5, 4.3, .6, .12, 6); return s
    return f
for i, a in enumerate((('NOODLE LANE', 'ariblk.ttf', '#f4e6c8', '#7d2420', 1, '#2b2724'), ('Pallowick', 'segoeuib.ttf', '#20262c', '#d9dde0', 0, '#c9cccd'), ('BLUE HERON COFFEE', 'GOTHICB.TTF', '#e8e2d2', '#1f3d4a', 2, '#1f3d4a'),
        ('OUTPOST 9', 'impact.ttf', '#1d1d1c', '#d8a22e', 0, '#2c2c2b'), ('Velvet & Rye', 'georgiab.ttf', '#e2c98e', '#221d1f', 1, '#3b2a26'), ('MINT ELECTRONICS', 'bahnschrift.ttf', '#f0f4f2', '#1f7a66', 0, '#8e9496'), ('SUNDRY STOP 24', 'ariblk.ttf', '#ffffff', '#b8442c', 2, '#d3d1ca'), ('Atelier Noor', 'segoeuil.ttf', '#2a2a2a', '#e7e2d8', 0, '#b49a6a'))): layer('S')(shop(101 + i, *a))
# ---- C: a car park's deck, 5.0 by 3.0: a parapet, the opening over it ----
def park(seed, kind):
    def f():
        s = Cell('C', 5.0, 3.0, seed); s.z[:] = .15; s.rect(0, 1.05, 5, 2.62, '#1b1d1e', -.3, 0.0)
        s.streak(0, 5, 1.05, .9, .3, 16)
        if kind == 0:
            for x in (0, 2.5, 5): s.z[s.box(x - .01, 0, x + .01, 1.05)] = .11
            for y in (1.2, 1.35): s.rect(0, y, 5, y + .02, AL, .0)
        elif kind == 1:   # vertical aluminium blades before the decks
            for x in np.arange(.1, 5, .5): s.rect(x, .2, x + .12, 3.0, AL, .25); s.rect(x + .12, .2, x + .14, 3.0, GR, .1)
        else:             # expanded metal panels, some missing
            for i in range(4):
                if i != 2: b = s.box(i * 1.25 + .04, .3, i * 1.25 + 1.21, 2.75); M = (((s.X[b] / .16) % 1 - .5) ** 2 + ((s.Y[b] / .22) % 1 - .5) ** 2) > .1; c = s.c[b]; c[M] = .74; s.c[b] = c; a = s.a[b]; a[M] = 1; s.a[b] = a; q = s.m[b]; q[M] = .5; s.m[b] = q; z = s.z[b]; z[M] = .25; s.z[b] = z
        s.rect(4.75, 1.05, 5, 2.62, '#8d8b85', -.1) if kind != 1 else None; return s
    return f
for i in range(3): layer('C')(park(111 + i, i))
# ---- D: the back of a building at the ground, 5.0 by 5.0: shutters, an escape door, pipes ----
@layer('D')
def _():
    s = Cell('D', 5, 5, 121); s.c *= (.85 + .2 * noise(s.r, 5, 4))[..., None]; b = s.box(.5, 0, 3.3, 3.6); t = (s.Y[b] / .1) % 1; s.c[b] = lin('#8b8f90') * (.72 + .28 * t)[..., None]; s.a[b] = 0; s.z[b] = -.2 + .012 * np.sin(np.pi * t)
    s.rect(.35, 0, .5, 3.75, '#d8a22e', .05); s.rect(3.3, 0, 3.45, 3.75, '#d8a22e', .05); s.rect(3.75, 0, 4.65, 2.2, '#4d5a5e', -.1); s.rect(3.95, 2.35, 4.45, 2.55, '#e8efe6', .06); s.pipe(4.85, .05, '#8d9090'); grime(s, 5, 3, .16); return s
@layer('D')       # louvres of a plant room or a car park's vents
def _():
    s = Cell('D', 5, 5, 122); 
    for i in range(2):
        b = s.box(i * 2.5 + .1, .5, i * 2.5 + 2.4, 4.6); t = (s.Y[b] / .16) % 1; s.c[b] = (.22 + .55 * t)[..., None]; s.z[b] = -.12 + .1 * t
    grime(s, .5, .4, .2); return s
# ---- R: rails, 2.4 by 1.0 m, colour alpha = cover ----
def rail(seed, kind):
    def f():
        s = Cell('R', 2.4, 1.0, seed, 0.0); X, Y = s.X, s.Y
        def on(M, col, z=.02, m=.5): s.c[M] = lin(col) if isinstance(col, str) else col; s.a[M] = 1; s.z[M] = z; s.m[M] = m
        if kind == 0: s.a[:] = .34; s.c[:] = lin('#84979a'); s.m[:] = .25; on(Y > .95, AL, .04); on(np.abs(((X / 1.2) % 1) - .5) < .012, AL, .04); on(Y < .06, AL, .03)
        if kind == 1: s.c[:] = lin(GR); on(((X / .12) % 1 < .17), GR); on((Y > .94) | (Y < .06), GR, .03); on(np.abs(((X / 1.2) % 1) - .5) < .02, GR, .03)
        if kind == 2: s.c[:] = .8 * (.93 + .1 * noise(s.r, 6, 4))[..., None]; s.a[:] = Y < .8; on(Y > .94, AL, .04); on((np.abs(((X / 1.2) % 1) - .5) < .012) & (Y > .8), AL, .03)
        if kind == 3: s.a[:] = .8; s.c[:] = lin('#5e6b6f'); s.m[:] = .25; on(Y > .95, AL, .04); on(np.abs(((X / 1.2) % 1) - .5) < .012, AL, .04)
        return s
    return f
for i in range(4): layer('R')(rail(131 + i, i))
# ---- T: surfaces that tile ----
@layer('T0')      # smooth render or painted concrete, 3 m
def _(): s = Cell('T', 3, 3, 141); return s
@layer('T1')      # a flat roof: membrane, gravel, puddle stains, 6 m
def _():
    s = Cell('T', 6, 6, 142, 0.0); s.c = lin('#8f8c84')[None, None] * (.6 + .6 * noise(s.r, 7, 6))[..., None]
    for x in np.arange(0, 6, 1.5): s.c[np.abs(s.X - x - .02) < .02] *= .7
    return s
@layer('T2')      # leaves, 1.6 m
def _():
    s = Cell('T', 1.6, 1.6, 143, 0.0); s.c[:] = lin('#10180c')
    for _ in range(2200):
        x, y, r, an = s.r.random() * 1.6, s.r.random() * 1.6, s.r.uniform(.025, .06), s.r.random() * 3.14; z = s.r.random(); c = lin('#4a6a2c') * (.3 + .95 * z) * s.r.uniform(.8, 1.2, 3)
        i0, i1, j0, j1 = [int(v / 1.6 * S) for v in (y - r, y + r, x - r, x + r)]; jj, ii = np.meshgrid(np.arange(j0, j1), np.arange(i0, i1)); dx, dy = jj / S * 1.6 - x, ii / S * 1.6 - y; a, b = dx * np.cos(an) + dy * np.sin(an), -dx * np.sin(an) + dy * np.cos(an)
        M = a * a / (r * r) + b * b / (r * r * .16) < 1; ii, jj = ii[M] % S, jj[M] % S; q = s.z[ii, jj] < z * .1; s.z[ii[q], jj[q]] = z * .1; s.c[ii[q], jj[q]] = c
    return s
@layer('T3')      # a canopy's underside, 3 m: metal panels, four small lights (the brightest thing in the layer: the shader lights them)
def _():
    s = Cell('T', 3, 3, 144); s.c[:] = .72
    for q in (0, 1, 2, 3): s.z[s.box(q - .008, 0, q + .008, 3)] = -.03; s.z[s.box(0, q - .008, 3, q + .008)] = -.03
    for x in (.5, 1.5, 2.5):
        for y in (.5, 1.5, 2.5):
            r = np.hypot(s.X - x, s.Y - y); s.mask(r < .13, GR, -.01); s.mask(r < .1, (1.0, 1.0, 1.0), -.02, None)
    return s
@layer('T4')      # granite cladding, 3 m, dark or pale by the building's colour
def _():
    s = Cell('T', 3, 3, 145); s.c[:] = .8 * (.8 + .4 * noise(s.r, 40, 4))[..., None]
    for y in (0, 1, 2, 3): s.z[s.box(0, y - .006, 3, y + .006)] = -.02
    for j in range(3):
        for x in (.75 * (j % 2), .75 * (j % 2) + 1.5): s.z[s.box(x - .006, j, x + .006, j + 1)] = -.02; s.c[s.box(x, j, x + 1.5, j + 1)] *= s.r.uniform(.92, 1.06)
    return s
@layer('T5')      # weather, read by every wall at 14 by 20 m
def _():
    s = Cell('T', 3, 3, 146, 0.0); r = s.r; v = .5 * noise(r, 4, 5) + .3 * noise(r, 3, 5, 8, 1) + .2 * noise(r, 9, 4, 6, 1); v = np.clip((v - v.mean()) / v.std() * .22 + .62, 0, 1); s.c = np.repeat(v[..., None], 3, 2); s.m[:] = .5; s.z[:] = 0; return s
@layer('T6')      # a building site's floor edge: raw slab, props, netting, 5 by 3.6
def _():
    s = Cell('T', 5, 3.6, 147); s.rect(0, 0, 5, 3.6, '#15171a', -.4, 0.0); s.rect(0, 3.3, 5, 3.6, '#8f8b82', .1); s.rect(0, 0, 5, .06, '#8f8b82', .1)
    for x in (.0, 4.6): s.rect(x, 0, x + .4, 3.3, '#86827a', -.1)
    for x in (1.1, 2.2, 3.4): s.rect(x, 0, x + .06, 3.3, '#b0622a', -.2)
    b = s.box(0, .06, 5, 1.15); M = ((s.X[b] / .1) % 1 < .3) | ((s.Y[b] / .1) % 1 < .3); c = s.c[b]; c[M] = lin('#c8662c'); s.c[b] = c; m = s.m[b]; m[M] = .5; s.m[b] = m; return s

names = {}
for i, (g, _) in enumerate(LAY): names.setdefault(g, [i, 0]); names[g][1] += 1
if __name__ == '__main__':
    if len(sys.argv) > 3 and sys.argv[3].isdigit(): LAY[int(sys.argv[3])][1]().save(int(sys.argv[3])); sys.exit()
    import subprocess; from concurrent.futures import ThreadPoolExecutor
    pick = [int(v) for v in sys.argv[3].split(',') if v] if len(sys.argv) > 3 else range(len(LAY))
    with ThreadPoolExecutor(3) as ex: list(ex.map(lambda i: subprocess.run([sys.executable, __file__, str(OUT), str(SIZE), str(i)], check=True), pick))
    (OUT / 'index.json').write_text(json.dumps({'size': SIZE, 'count': len(LAY), 'groups': names})); print(len(LAY), names)
    n = len(LAY); cols = 9; rows = -(-n // cols); Z = 256; sh = Image.new('RGB', (cols * Z, rows * Z)); rd = lambda i, k: np.asarray(Image.open(OUT / f'{i:02d}_{k}.png').resize((Z, Z), Image.BOX)).astype(float) / 255
    for i in range(n):
        c, d = rd(i, 'c'), rd(i, 'd'); L = np.array([-.45, .6, .66]); nn = np.dstack([d[..., 0] * 2 - 1, d[..., 1] * 2 - 1]); nz = np.sqrt(np.clip(1 - (nn ** 2).sum(-1), 0, 1))
        k = np.clip(nn[..., 0] * L[0] + nn[..., 1] * L[1] + nz * L[2], 0, 1) * 1.1 + .35 * d[..., 2]; cl = np.where(c[..., :3] <= .04045, c[..., :3] / 12.92, ((c[..., :3] + .055) / 1.055) ** 2.4)
        cl = cl * (1 + (np.array([.6, .56, .5]) / .8 - 1) * c[..., 3:]) if LAY[i][0] != 'R' else cl * c[..., 3:] + .2 * (1 - c[..., 3:]); sh.paste(Image.fromarray((np.clip(enc(cl * k[..., None]), 0, 1) * 255).astype(np.uint8)), (i % cols * Z, i // cols * Z))
    sh.save(OUT / 'sheet.jpg', quality=90)
