"""The tree atlas, eighth version (2026-12-22, owner: "I want full AAA level trees").
What was wrong with atlas6: every leaf lay flat in the picture plane, 13 cm wide and more, painted over its
neighbours in one flat shade, so a card read as one metre-wide leaf with a scalloped edge. Here every cell is a
small branch GROWN IN THREE DIMENSIONS (axis, side shoots all round it, second shoots, leaves on both), its leaves
real scanned ones 6 to 11 cm long, each turned in space (so most are seen at a slant, thin and wide ones side by
side, as on a tree) and then projected flat. Out come:
  colour + coverage    out/t8_c.png    (sRGB; the light is NOT in it: albedo only)
  leaf normal x, y; occlusion; blade thickness    out/t8_n.png   (R, G; B; A)
The occlusion is the branch's own: leaves behind and under others get less sky. Cells fill their squares, so a
card wastes little of its area, and out/t8_hull.json holds each cell's outline (left and right edge per row), to
which the generator cuts the cards.
Layout 2048 x 2560, rows top-down (v = row / 2560, no flip anywhere):
  y 0     oakA oakB beechA beechB      512 square each
  y 512   ashA limeA limeB hornA
  y 1024  spruceA (0, 512 x 1024)  spruceB (512,1024, 512)  pine (512,1536, 512)
          bark strips 256 x 1024 from x 1024: oak, plane, pine, beech (atlas6's, retoned)
  y 2048  date palm, lying on their side (stem end left, 1024 x 256 each): palmA, palmB; dead frond, trunk
          (all four drawn here: leaflets as thin folded blades, the trunk as rows of cut leaf bases)
Sources, all CC0: ambientCG LeafSet016 (oak) 024 (beech) 022 (ash) 023 (lime) 014 (hornbeam), Bark001/009/004;
Poly Haven fir_tree_01, pine_tree_01; pine bark as SOURCES2.txt.
Run in E:/f1/tools/eztree: python atlas8.py [cell names]"""
import sys, math, json, os, time, random
import numpy as np, cv2
from PIL import Image
_src = open('atlas5.py', encoding='utf-8').read().split('# ---------------------------------------------------------------- one cell')[0]
_argv = sys.argv; sys.argv = ['x']; exec(compile(_src, 'atlas5_helpers', 'exec')); sys.argv = _argv
_s6 = open('atlas6.py', encoding='utf-8').read(); exec(compile(_s6[_s6.index('def rot_set'):_s6.index("print('loading sources'")], 'atlas6_helpers', 'exec'))
T0 = time.time(); D2 = 'src_dl2/'; SSA = 2; AT = 2048; AH = 2560
LS = lambda d, s, m: f'{d}{s}/{s}_2K-JPG_{m}.jpg'
def leafset(d, s): return load_set(LS(d, s, 'Color'), LS(d, s, 'Opacity'), LS(d, s, 'NormalGL'), keep_leaf, 'leaf')
def keep_pine(c, a, box, shp):
    x0, y0, x1, y1 = box; H, Wd = shp
    return (x1 < 0.25 * Wd and y1 < 0.5 * H) or (x0 > 0.6 * Wd and x1 < 0.97 * Wd and y0 > 0.3 * H and y1 < 0.55 * H)
SRC = {}
def source(k):
    if k not in SRC:
        if k == 'oak': SRC[k] = leafset(D, 'LeafSet016')
        elif k == 'beech': SRC[k] = leafset(D, 'LeafSet024')
        elif k == 'ash': SRC[k] = leafset(D, 'LeafSet022')
        elif k == 'horn': SRC[k] = leafset(D, 'LeafSet014')
        elif k == 'lime':
            lr = rot_set(LS(D2, 'LeafSet023', 'Color'), LS(D2, 'LeafSet023', 'Opacity'), LS(D2, 'LeafSet023', 'NormalGL'), 'scratch/rot', 1); SRC[k] = load_set(*lr, keep_leaf, 'leaf')
        elif k == 'fir': F = f'{D}ph_fir_tree_01/fir_tree_01_twig_'; SRC[k] = load_set(F + 'diff_2k.png', F + 'alpha_2k.png', F + 'nor_gl_2k.png', keep_fir, 'needle', min_area=0.0008)
        elif k == 'pine': F = f'{D}ph_pine_tree_01/pine_tree_01_twig_'; SRC[k] = load_set(F + 'diff_2k.png', F + 'alpha_2k.png', F + 'nor_gl_2k.png', keep_pine, 'needle', min_area=0.002)
        for lf in SRC[k]:  # (premultiplied kept; the leaf's own mean out, so every cell is graded by its target alone)
            pass
    return SRC[k]

V = lambda *a: np.array(a, np.float64)
unit = lambda v: v / (np.linalg.norm(v) + 1e-9)
def rot(v, ax, a):
    ax = unit(ax); return v * math.cos(a) + np.cross(ax, v) * math.sin(a) + ax * (ax @ v) * (1 - math.cos(a))

class Cell:
    def __init__(s, w, h, m):  # w, h final px; m: metres the width stands for
        s.w, s.h = w * SSA, h * SSA; s.ppm = s.w / m
        s.P = np.zeros((s.h, s.w, 4), np.float32); s.N = np.zeros((s.h, s.w, 4), np.float32); s.O = np.ones((s.h, s.w), np.float32); s.items = []
    # metres (x right, y up from the bottom middle, z to the viewer) to pixels
    def px(s, p): return s.w / 2 + p[0] * s.ppm, s.h - 3 * SSA - p[1] * s.ppm
    def leaf(s, lf, p, axis, nrm, L, shade): s.items.append((p[2], 0, lf, p, axis, nrm, L, shade))
    def twig(s, a, b, r0, r1, col): s.items.append(((a[2] + b[2]) / 2 - 0.004, 1, a, b, r0, r1, col))
    def paint(s):
        zs = [i[0] for i in s.items]; z0, z1 = min(zs), max(zs)
        for it in sorted(s.items, key=lambda i: i[0]):
            dep = (it[0] - z0) / max(1e-6, z1 - z0)
            if it[1]: s._twig(*it[2:], dep)
            else: s._leaf(*it[2:], dep)
    def _over(s, x0, y0, sp, sn, dep, sh=True):
        x1, y1 = x0 + sp.shape[1], y0 + sp.shape[0]; cx0, cy0, cx1, cy1 = max(0, x0), max(0, y0), min(s.w, x1), min(s.h, y1)
        if cx1 <= cx0 or cy1 <= cy0: return
        sp = sp[cy0 - y0:cy1 - y0, cx0 - x0:cx1 - x0]; sn = sn[cy0 - y0:cy1 - y0, cx0 - x0:cx1 - x0]; a = sp[..., 3:4]
        # the shade this leaf throws on what lies behind it: soft, a little below it (sky from above)
        if sh:
            k = max(3, int(0.045 * s.ppm)); pad = 2 * k
            m = np.zeros((cy1 - cy0 + 2 * pad, cx1 - cx0 + 2 * pad), np.float32); oy = int(0.4 * k); m[pad + oy:pad + oy + cy1 - cy0, pad:pad + cx1 - cx0] = a[..., 0]
            m = cv2.GaussianBlur(m, (0, 0), k * 0.75)
            X0, Y0, X1, Y1 = max(0, cx0 - pad), max(0, cy0 - pad), min(s.w, cx1 + pad), min(s.h, cy1 + pad)
            s.O[Y0:Y1, X0:X1] *= 1 - 0.30 * m[Y0 - cy0 + pad:Y1 - cy0 + pad, X0 - cx0 + pad:X1 - cx0 + pad]
        P, N, O = s.P[cy0:cy1, cx0:cx1], s.N[cy0:cy1, cx0:cx1], s.O[cy0:cy1, cx0:cx1]
        P *= 1 - a; P += sp; N *= 1 - a; N += sn; O *= 1 - a[..., 0]; O += a[..., 0] * (0.72 + 0.28 * dep)
    def _leaf(s, lf, p, axis, nrm, L, shade, dep):
        n = unit(nrm); a = unit(axis - n * (axis @ n)); sd = np.cross(a, n)   # (u right when seen from the front: side = axis x normal)
        k = L * s.ppm / lf.len                                                  # px per source px
        lv = 0
        while lv + 1 < len(lf.pyr) and lf.pyr[lv + 1][0] >= k * 1.0: lv += 1
        ls, sp, sn = lf.pyr[lv]; q = k / ls
        # source (sx, sy) -> image: anchor + side * (sx - ax) - axis2d * (sy - ay); image y down
        X0, Y0 = s.px(p); M = np.array([[sd[0] * q, -a[0] * q, 0], [-sd[1] * q, a[1] * q, 0]], np.float64)
        ax, ay = lf.ax * ls, lf.ay * ls
        M[:, 2] = [X0 - M[0, 0] * ax - M[0, 1] * ay, Y0 - M[1, 0] * ax - M[1, 1] * ay]
        h, w = sp.shape[:2]; c = M @ np.array([[0, w, w, 0], [0, 0, h, h], [1, 1, 1, 1]])
        x0, y0, x1, y1 = int(c[0].min()) - 1, int(c[1].min()) - 1, int(c[0].max()) + 2, int(c[1].max()) + 2
        if x1 - x0 < 2 or y1 - y0 < 2 or x1 - x0 > 3000 or y1 - y0 > 3000: return
        M[:, 2] -= [x0, y0]
        dp = cv2.warpAffine(sp, M, (x1 - x0, y1 - y0), flags=cv2.INTER_AREA if q < 1 else cv2.INTER_LINEAR, borderMode=cv2.BORDER_CONSTANT)
        dn = cv2.warpAffine(sn, M, (x1 - x0, y1 - y0), flags=cv2.INTER_LINEAR, borderMode=cv2.BORDER_CONSTANT)
        A = dp[..., 3:4]; back = n[2] < 0
        R = np.stack([sd, a, n], 0).astype(np.float32); nn = dn[..., :3] @ R
        if back: nn = -nn * np.float32(1)
        dp = np.dstack([dp[..., :3] * np.asarray(shade, np.float32), A]); s._over(x0, y0, dp, np.dstack([nn, dn[..., 3]]), dep)
    def _twig(s, a, b, r0, r1, col, dep):
        A, B = s.px(a), s.px(b); w0, w1 = max(0.8, r0 * s.ppm), max(0.7, r1 * s.ppm); m = int(max(w0, w1)) + 3
        x0, y0, x1, y1 = int(min(A[0], B[0])) - m, int(min(A[1], B[1])) - m, int(max(A[0], B[0])) + m, int(max(A[1], B[1])) + m
        yy, xx = np.mgrid[y0:y1, x0:x1].astype(np.float32); d = np.array([B[0] - A[0], B[1] - A[1]]); L2 = max(1e-6, d @ d)
        t = np.clip(((xx - A[0]) * d[0] + (yy - A[1]) * d[1]) / L2, 0, 1); ex, ey = xx - A[0] - t * d[0], yy - A[1] - t * d[1]; r = np.hypot(ex, ey); W = w0 + (w1 - w0) * t
        al = np.clip(W - r + 0.5, 0, 1); q = np.clip(r / np.maximum(W, 1e-3), 0, 1); nz = np.sqrt(1 - q * q * 0.9); rr = np.maximum(r, 1e-3)
        s._over(x0, y0, np.dstack([al * c for c in col] + [al]), np.dstack([ex / rr * q * al, -ey / rr * q * al, nz * al, al * 0.05]), dep, False)

def shoot(cv, rnd, p, d, L, r, col, segs=6, wob=0.12, up=0.04):
    pts = [p]; d = unit(d)
    for i in range(segs):
        d = unit(d + V(rnd.gauss(0, wob), rnd.gauss(0, wob) + up, rnd.gauss(0, wob))); q = pts[-1] + d * L / segs
        cv.twig(pts[-1], q, r * (1 - 0.75 * i / segs), r * (1 - 0.75 * (i + 1) / segs), col); pts.append(q)
    return pts
def along(pts, t):
    f = min(len(pts) - 1.001, max(0, t * (len(pts) - 1))); i = int(f); return pts[i] + (pts[i + 1] - pts[i]) * (f - i), unit(pts[i + 1] - pts[i])
def around(rnd, d, ang, az=None):
    e = unit(np.cross(d, V(0.3, 0.1, 1))); return unit(rot(rot(d, e, ang), d, az if az is not None else rnd.uniform(0, 2 * math.pi)))
def tone(rnd, base=1.0):
    k = base * rnd.uniform(0.76, 1.2); y = rnd.gauss(0, 0.05)
    if rnd.random() < 0.07: y += 0.22; k *= 1.12   # (a few young or turning leaves, yellower)
    return (k * (1 + y), k, k * (1 - 0.8 * y))

def broad(cv, rnd, leaves, P):
    """A leafy branch end. The side shoots stand all round the axis; each carries second shoots, and its leaves face the
    light: out of the crown (to the viewer) and up, spread about its own shoot's side of the branch."""
    H = cv.h / cv.ppm; W = cv.w / cv.ppm; L = P['leaf']; col = P['twig']
    main = shoot(cv, rnd, V(0, 0, 0), V(rnd.uniform(-0.06, 0.06), 1, 0), H * 0.79, 0.0075, col, 9, 0.055)
    env = lambda q: min(1.0, max(0.0, 1.0 - (abs(q[0]) / (W * 0.49)) ** 4 - max(0, (q[1] - H * 0.55) / (H * 0.44)) ** 3 * (0.6 + 1.6 * (abs(q[0]) / (W * 0.5)) ** 2)))
    def leafat(q, tw, puff, kd=1.0):
        if P['habit'] == 'pinnate':
            ax = unit(tw * 0.5 + around(rnd, tw, rnd.uniform(0.6, 1.1)) + V(0, -0.15, 0)); n = unit(V(0, 0.3, 0.9) + puff * 0.7 + V(*[rnd.gauss(0, 0.35) for _ in range(3)])); n = unit(n - ax * (n @ ax)); sd = np.cross(ax, n)
            RL = L * rnd.uniform(2.6, 3.4); np_ = rnd.randint(4, 5); prev = q; sh = tone(rnd, kd)
            for i in range(np_ + 1):
                t = (i + 1) / (np_ + 1); c = q + ax * RL * t + V(0, -0.10 * RL * t * t, 0); cv.twig(prev, c, 0.0016, 0.0012, col); prev = c
                if i == np_: ds = [ax]
                else: ds = [unit(ax * 0.55 + sd), unit(ax * 0.55 - sd)]
                for dd in ds: cv.leaf(rnd.choice(leaves), c, unit(dd + V(0, -0.15, 0)), unit(n + V(*[rnd.gauss(0, 0.28) for _ in range(3)])), L * rnd.uniform(0.8, 1.1), tuple(s * rnd.uniform(0.92, 1.08) for s in sh))
            return
        ax = unit(tw * rnd.uniform(0.3, 0.9) + around(rnd, tw, rnd.uniform(0.7, 1.3)) + V(0, -P.get('hang', 0.2), 0))
        n = unit(V(0, 0.35, 0.75) + puff * 0.75 + V(*[rnd.gauss(0, 0.5) for _ in range(3)]))
        if n[2] < -0.2: n = -n
        if abs(n[2]) < 0.18: n[2] = 0.25
        cv.leaf(rnd.choice(leaves), q, ax, n, L * rnd.uniform(0.65, 1.12), tone(rnd, kd))
    ns = P['shoots']; az = rnd.uniform(0, 6.28)
    for i in range(ns):
        t = 0.03 + 0.93 * (i + rnd.uniform(0.2, 0.8)) / ns; q, d = along(main, t); az += 2.4 + rnd.uniform(-0.4, 0.4)
        a = math.radians(rnd.uniform(*P['ang']) * (1 - 0.3 * t)); sd = around(rnd, d, a, az); sd = unit(sd * V(1.45, 1, 0.8) + V(0, -0.35 * (1 - t) ** 2, 0))
        room = W * 0.5 / max(0.25, abs(sd[0])); ln = min(room, W * P['reach'] * rnd.uniform(0.75, 1.1) * (1.08 - 0.5 * t))
        s1 = shoot(cv, rnd, q, sd, ln, 0.0038, col, 6, 0.12, 0.05); puff = unit(s1[-1] - main[4] * V(0, 1, 0) + V(0, 0.15, 0))
        kd = rnd.uniform(0.88, 1.1)
        n2 = P['sub']
        lines = [(s1, 0.12, ln)]
        for k in range(n2):
            q2, d2 = along(s1, 0.2 + 0.7 * (k + rnd.random()) / n2); l2 = ln * rnd.uniform(0.3, 0.5)
            lines.append((shoot(cv, rnd, q2, unit(around(rnd, d2, math.radians(rnd.uniform(35, 60)))), l2, 0.0022, col, 4, 0.12, 0.05), 0.1, l2))
        for pts, st, l in lines:
            n = max(2, int(l / (L * P['space'])))
            for k in range(n):
                q3, d3 = along(pts, st + (1 - st) * (k + rnd.random()) / n); pf = unit(puff + 0.6 * unit(q3 - along(s1, 0.5)[0] + V(0, 0.02, 0)))
                if env(q3) > rnd.random() * 0.8: leafat(q3, d3, pf, kd)
            for k in range(P['tip']):
                if env(pts[-1]) > rnd.random() * 0.6: leafat(pts[-1], unit(pts[-1] - pts[-2]), unit(puff + V(0, 0.4, 0.2)), kd * 1.05)
    for k in range(int(ns * 1.5)):
        q, d = along(main, rnd.uniform(0.3, 1)); leafat(q, d, V(0, 0.4, 0.4))
    for k in range(P['tip'] + 3): leafat(main[-1], unit(main[-1] - main[-2]), V(0, 0.6, 0.3), 1.05)

def spruce(cv, rnd, sprays, P):
    """A spruce branch from above its face: side twigs in a flat feather, each a row of needle sprays, their ends drooping."""
    H = cv.h / cv.ppm; W = cv.w / cv.ppm; col = P['twig']
    main = shoot(cv, rnd, V(0, 0, 0), V(rnd.uniform(-0.05, 0.05), 1, 0), H * 0.9, 0.009, col, 12, 0.04, 0.0); n = P['n']; sg = 1
    for i in range(n):
        t = 0.03 + 0.95 * i / (n - 1); sg = -sg; q, d = along(main, t)
        w = W * 0.47 * min(1, 0.55 + 2.2 * t) * (1 - 0.72 * t ** 1.7) * rnd.uniform(0.75, 1.08); a = math.radians(rnd.uniform(44, 62) * (1 - 0.25 * t)); z = rnd.uniform(-0.5, 0.35)
        dd = unit(V(sg * math.sin(a), math.cos(a), z)); ln = w / max(0.35, abs(dd[0])); s1 = shoot(cv, rnd, q, dd, ln, 0.0035, col, 5, 0.06, -0.02); kd = rnd.uniform(0.8, 1.12)
        m = max(2, int(ln / 0.075))
        for k in range(m):
            tt = 0.02 + 0.93 * (k + rnd.random() * 0.6) / m; q2, d2 = along(s1, tt); s2 = 1 if k % 2 else -1
            ax = unit(rot(d2, V(0, 0, 1), s2 * rnd.uniform(0.45, 0.95)) + V(0, 0, rnd.uniform(-0.5, 0.5))); nn = unit(V(rnd.gauss(0, 0.35), rnd.gauss(0.1, 0.35), 1) + 0.4 * V(dd[0], 0, z))
            cv.leaf(rnd.choice(sprays), q2, ax, nn, rnd.uniform(0.15, 0.24) * (1.05 - 0.35 * tt), tone(rnd, kd))
        cv.leaf(rnd.choice(sprays), s1[-2], unit(s1[-1] - s1[-2]), unit(V(rnd.gauss(0, 0.2), 0.1, 1)), 0.22, tone(rnd, kd * 1.08))
    for k in range(5): q, d = along(main, 0.75 + 0.05 * k); cv.leaf(rnd.choice(sprays), q, unit(d + V(rnd.gauss(0, 0.3), 0, rnd.gauss(0, 0.3))), V(rnd.gauss(0, 0.2), 0, 1), 0.24, tone(rnd))

def pine(cv, rnd, sprays, P):
    H = cv.h / cv.ppm; W = cv.w / cv.ppm; col = P['twig']
    main = shoot(cv, rnd, V(0, 0, 0), V(rnd.uniform(-0.1, 0.1), 1, 0), H * 0.74, 0.01, col, 8, 0.08); tips = [(main[-1], unit(main[-1] - main[-2]))]; az = 0
    for i in range(P['n']):
        t = 0.12 + 0.82 * i / P['n']; q, d = along(main, t); az += 2.4; dd = unit(around(rnd, d, math.radians(rnd.uniform(40, 65)), az) * V(1.3, 1, 0.7)); ln = min(W * 0.40 / max(0.3, abs(dd[0])), W * 0.42 * rnd.uniform(0.7, 1.05))
        s1 = shoot(cv, rnd, q, dd, ln, 0.006, col, 5, 0.08, 0.1); tips.append((s1[-1], unit(s1[-1] - s1[-2])))
        for k in range(2): q2, d2 = along(s1, rnd.uniform(0.3, 0.75)); s2 = shoot(cv, rnd, q2, around(rnd, d2, 0.8), ln * 0.35, 0.004, col, 3, 0.08, 0.1); tips.append((s2[-1], unit(s2[-1] - s2[-2])))
    for p, d in tips:
        kd = rnd.uniform(0.8, 1.15)
        for k in range(rnd.randint(7, 9)):
            ax = around(rnd, d, rnd.uniform(0.1, 1.15)); n = unit(np.cross(ax, V(rnd.gauss(0, 1), rnd.gauss(0, 1), rnd.gauss(0, 1)))); n = n if n[2] > 0 else -n; n = unit(n + V(0, 0, 0.7))
            cv.leaf(rnd.choice(sprays), p - ax * 0.04, ax, n, rnd.uniform(0.13, 0.19), tone(rnd, kd))

def blade(col0, col1, seed, n=320, w=15):
    """One palm leaflet: a long folded blade, wide near its foot, drawn to a point."""
    rnd = np.random.default_rng(seed); h = n; yy, xx = np.mgrid[0:h, 0:w].astype(np.float32); t = 1 - yy / (h - 1); x = (xx - (w - 1) / 2) / ((w - 1) / 2)
    prof = np.clip(np.maximum(np.sin(np.clip(t * 0.93 + 0.07, 0, 1) ** 0.55 * math.pi), 0) ** 0.8, 0, 1); a = np.clip((prof - np.abs(x)) * w / 2 + 0.5, 0, 1)
    c = np.asarray(col0, np.float32) * (1 - t[..., None]) + np.asarray(col1, np.float32) * t[..., None]; c = c * (1 + 0.10 * np.sin(x * 9 + rnd.uniform(0, 6)))[..., None] * (1.0 + 0.18 * np.exp(-(x * 5) ** 2))[..., None]
    nx = np.where(x < 0, -0.55, 0.55) * np.clip(np.abs(x) * 4, 0, 1); nn = np.dstack([nx, np.zeros_like(nx), np.sqrt(1 - nx * nx)]); th = np.full_like(a, 0.6)
    lf = Leaf(); prem = np.dstack([c * a[..., None], a]).astype(np.float32); nt = np.dstack([nn * a[..., None], th * a]).astype(np.float32); lf.pyr = []; lf.ax, lf.ay, lf.len, lf.w, lf.h, lf.kind = (w - 1) / 2, h - 1.0, float(h), w, h, 'leaf'; lv = 1.0
    while True:
        lf.pyr.append((lv, prem, nt))
        if min(prem.shape[:2]) < 6: return lf
        prem = cv2.resize(prem, (prem.shape[1] // 2, prem.shape[0] // 2), interpolation=cv2.INTER_AREA); nt = cv2.resize(nt, (nt.shape[1] // 2, nt.shape[0] // 2), interpolation=cv2.INTER_AREA); lv *= 0.5
def palm(cv, rnd, _, P):
    """A date palm's leaf from above: a stout midrib, some ninety leaflets a side in uneven bunches, raked forward, spines at the foot."""
    H = cv.h / cv.ppm; W = cv.w / cv.ppm; dead = P.get('dead'); L = H * 0.97; bl = [blade(*c, k) for k, c in enumerate(P['cols'])]; prev = V(0, 0, 0); n = 30
    bend = lambda t: V(P['bend'] * math.sin(t * 2.6) * W * 0.05, L * t, 0)
    for i in range(1, n + 1): q = bend(i / n); cv.twig(prev, q, 0.020 * (1 - 0.8 * (i - 1) / n), 0.020 * (1 - 0.8 * i / n), P['twig']); prev = q
    N = P['n']
    for sg in (-1, 1):
        for i in range(N):
            t = 0.10 + 0.885 * (i + rnd.uniform(-0.6, 0.6)) / N; q = bend(t); env = min(1, 0.25 + 3.4 * (t - 0.09)) * (1 - 0.62 * max(0, (t - 0.45) / 0.55) ** 1.6); a = math.radians((66 - 38 * t) + rnd.gauss(0, 9 if not dead else 22)); ln = W * 0.62 * env * rnd.uniform(0.78, 1.08) * (rnd.uniform(0.35, 1) if dead else 1)
            z = rnd.gauss(0.25, 0.35); ax = unit(V(sg * math.sin(a), math.cos(a), z)); nn = unit(V(sg * rnd.uniform(-0.7, 0.3), rnd.gauss(0, 0.2), 1)); k = rnd.uniform(0.7, 1.2); y = rnd.gauss(0, 0.05)
            cv.leaf(rnd.choice(bl), q, ax, nn, ln, (k * (1 + y), k, k * (1 - y)))
    for k in range(6): cv.leaf(rnd.choice(bl), bend(0.95 + 0.008 * k), unit(V(rnd.gauss(0, 0.3), 1, 0.1)), V(0, 0, 1), W * 0.26, (1, 1, 1))
def palmbark(w, h):
    """A date palm's trunk, once round (w) and h up it: rows of cut leaf bases, each a rough lozenge with a pale cut face, fibre between."""
    r = np.random.default_rng(5); S = 2; W_, H_ = w * S, h * S; hgt = np.zeros((H_, W_), np.float32); col = np.zeros((H_, W_, 3), np.float32); fib = cv2.GaussianBlur(r.normal(0, 1, (H_, W_)).astype(np.float32), (0, 0), sigmaX=1.2, sigmaY=9); fib /= fib.std(); col[:] = np.array([0.23, 0.17, 0.115]); col *= (1 + 0.16 * fib)[..., None]
    nx, ny = 9, int(round(9 * h / w * 1.15)); dx, dy = W_ / nx, H_ / ny; yy, xx = np.mgrid[0:H_, 0:W_].astype(np.float32)
    for j in range(ny):
        for i in range(nx):
            cx, cy = (i + 0.5 * (j % 2) + r.uniform(-0.08, 0.08)) * dx, (j + 0.5 + r.uniform(-0.1, 0.1)) * dy; ddx = (xx - cx + W_ / 2) % W_ - W_ / 2; ddy = (yy - cy + H_ / 2) % H_ - H_ / 2; u, v = ddx / (dx * 0.52), ddy / (dy * 0.80); m = np.clip((1 - np.abs(u) ** 1.5 - np.abs(v + 0.15) ** 1.5) * 4, 0, 1); f = np.clip((1 - (u / 0.6) ** 2 - ((v + 0.45) / 0.3) ** 2) * 3, 0, 1); k = r.uniform(0.75, 1.2)
            hh = m * (0.75 - 0.5 * v); up = hh > hgt; hgt = np.maximum(hgt, hh); c = np.array([0.33, 0.265, 0.19]) * k * (1 + 0.10 * fib)[..., None] * (0.72 + 0.28 * np.clip(0.5 - v, 0, 1))[..., None]; c = c * (1 - f[..., None]) + np.array([0.47, 0.39, 0.29]) * k * f[..., None]; col = np.where((up & (m > 0.4))[..., None], c, col)
    hgt = cv2.GaussianBlur(hgt, (0, 0), 1.5); gx = cv2.Sobel(hgt, cv2.CV_32F, 1, 0) * 0.9; gy = -cv2.Sobel(hgt, cv2.CV_32F, 0, 1) * 0.9; n = np.dstack([-gx, -gy, np.ones_like(gx)]); n /= np.linalg.norm(n, axis=-1, keepdims=True); ao = np.clip(0.55 + 1.3 * (hgt - cv2.GaussianBlur(hgt, (0, 0), 14)), 0.3, 1)
    f = lambda a: cv2.resize(a.astype(np.float32), (w, h), interpolation=cv2.INTER_AREA); return f(np.clip(col * 1.38, 0, 1)), f(n), f(0.35 + 0.65 * ao)   # (weathered grey-brown, about 0.12 reflectance)
PALM = dict(n=128, bend=1, twig=(0.40, 0.38, 0.22), cols=(((0.30, 0.34, 0.20), (0.35, 0.39, 0.24)), ((0.27, 0.32, 0.20), (0.34, 0.37, 0.23)), ((0.33, 0.36, 0.22), (0.44, 0.42, 0.24))))
DEAD = dict(n=100, bend=-1, dead=1, twig=(0.42, 0.33, 0.21), cols=(((0.44, 0.35, 0.22), (0.50, 0.41, 0.27)), ((0.36, 0.27, 0.17), (0.46, 0.36, 0.23))))
OAK = dict(leaf=0.112, shoots=20, sub=5, ang=(48, 88), reach=0.52, space=0.36, tip=4, habit='alt', twig=(0.20, 0.17, 0.13))
BEE = dict(leaf=0.09, shoots=21, sub=6, ang=(50, 88), reach=0.52, space=0.36, tip=3, habit='alt', twig=(0.19, 0.16, 0.13), hang=0.1)
ASH = dict(leaf=0.088, shoots=17, sub=2, ang=(45, 85), reach=0.44, space=1.35, tip=2, habit='pinnate', twig=(0.22, 0.22, 0.16))
LIM = dict(leaf=0.105, shoots=21, sub=6, ang=(48, 88), reach=0.52, space=0.36, tip=3, habit='alt', twig=(0.19, 0.16, 0.12), hang=0.45)
HOR = dict(leaf=0.088, shoots=22, sub=6, ang=(45, 88), reach=0.52, space=0.36, tip=3, habit='alt', twig=(0.21, 0.18, 0.14))
SPR = dict(n=44, twig=(0.17, 0.12, 0.08)); PIN = dict(n=12, twig=(0.24, 0.16, 0.10))
# name: painter, source, x, y, w, h, metres across, seed, params, target mean colour (sRGB)
CELLS = {
    'oakA': (broad, 'oak', 0, 0, 512, 512, 1.7, 1, OAK, (62, 88, 40)), 'oakB': (broad, 'oak', 512, 0, 512, 512, 1.7, 2, OAK, (66, 92, 42)),
    'beechA': (broad, 'beech', 1024, 0, 512, 512, 1.6, 3, BEE, (64, 93, 40)), 'beechB': (broad, 'beech', 1536, 0, 512, 512, 1.6, 4, BEE, (69, 97, 42)),
    'ashA': (broad, 'ash', 0, 512, 512, 512, 1.7, 5, ASH, (58, 86, 42)), 'limeA': (broad, 'lime', 512, 512, 512, 512, 1.7, 6, LIM, (70, 97, 42)),
    'limeB': (broad, 'lime', 1024, 512, 512, 512, 1.7, 7, LIM, (66, 93, 42)), 'hornA': (broad, 'horn', 1536, 512, 512, 512, 1.5, 8, HOR, (66, 90, 44)),
    'spruceA': (spruce, 'fir', 0, 1024, 512, 1024, 1.15, 9, SPR, (51, 73, 41)), 'spruceB': (spruce, 'fir', 512, 1024, 512, 512, 1.15, 10, dict(SPR, n=26), (55, 78, 42)),
    'palmA': (palm, None, 0, 2048, 256, 1024, 1.0, 12, PALM, (88, 96, 62)), 'palmB': (palm, None, 0, 2304, 256, 1024, 1.0, 13, dict(PALM, bend=-1, n=120), (82, 91, 60)),
    'palmD': (palm, None, 1024, 2048, 256, 1024, 1.0, 14, DEAD, (118, 96, 66)),
    'pine': (pine, 'pine', 512, 1536, 512, 512, 1.15, 11, PIN, (62, 80, 44)),
}
S2L = lambda c: np.where(c <= 0.04045, c / 12.92, ((np.maximum(c, 0) + 0.055) / 1.055) ** 2.4); L2S = lambda c: np.where(c <= 0.0031308, c * 12.92, 1.055 * np.maximum(c, 1e-9) ** (1 / 2.4) - 0.055)

def bleed(rgb, al, its=9):
    known = al > 0.03; rgb = rgb.copy()
    for k in range(its):
        s = 1 << k; acc = np.zeros_like(rgb); n = np.zeros(al.shape, np.float32)
        for dx, dy in ((s, 0), (-s, 0), (0, s), (0, -s)): m = np.roll(known, (dy, dx), (0, 1)); acc += np.roll(rgb, (dy, dx), (0, 1)) * m[..., None]; n += m
        f = (~known) & (n > 0); rgb[f] = acc[f] / n[f][:, None]; known |= f
    return rgb

def bake(name):
    fn, src, x, y, w, h, m, seed, P, tgt = CELLS[name]; rnd = random.Random(seed * 101 + 7); cv = Cell(w, h, m); fn(cv, rnd, source(src) if src else None, P); cv.paint()
    P_ = cv2.resize(cv.P, (w, h), interpolation=cv2.INTER_AREA); N_ = cv2.resize(cv.N, (w, h), interpolation=cv2.INTER_AREA); O_ = cv2.resize(cv.O * cv.P[..., 3], (w, h), interpolation=cv2.INTER_AREA)
    yy, xx = np.mgrid[0:h, 0:w]; e = np.minimum(np.minimum(xx, w - 1 - xx), yy).astype(np.float32); fade = np.clip((e - 1) / 5, 0, 1); a = P_[..., 3] * fade
    d = np.maximum(P_[..., 3], 1e-4)[..., None]; rgb = S2L(np.clip(P_[..., :3] / d, 0, 1)); nv = N_[..., :3]; nv = nv / (np.linalg.norm(nv, axis=-1, keepdims=True) + 1e-5); nv[..., 2] = np.maximum(nv[..., 2], 0.12); nv /= np.linalg.norm(nv, axis=-1, keepdims=True)
    mean = (rgb * a[..., None]).sum((0, 1)) / a.sum(); rgb = rgb * S2L(np.asarray(tgt) / 255) / mean
    ao = np.clip(O_ / d[..., 0], 0, 1); ao = ao / np.percentile(ao[a > 0.5], 92); ao = np.clip(ao, 0.12, 1)
    rgb = bleed(rgb.astype(np.float32), a); q = bleed(np.dstack([nv, ao, N_[..., 3] / d[..., 0]]).astype(np.float32)[..., :], a)
    # the outline: each of 16 rows' left and right leaf edge
    hull = []
    for r in range(16):
        band = a[int(r * h / 16):int((r + 1) * h / 16)].max(0) > 0.25; xs = np.nonzero(band)[0]; hull.append([float(xs[0] / w), float((xs[-1] + 1) / w)] if len(xs) else [0.5, 0.5])
    print(f'  {name}: {len(cv.items)} parts, cover {a.mean():.2f}, ao mean {(ao * a).sum() / a.sum():.2f}, nz {(nv[..., 2] * a).sum() / a.sum():.2f}  {time.time() - T0:.0f}s', flush=True)
    return name, np.clip(L2S(rgb), 0, 1), a, q, hull

if __name__ == '__main__':
    from concurrent.futures import ProcessPoolExecutor
    only = [c for c in sys.argv[1:] if c in CELLS]; names = only or list(CELLS)
    C = np.zeros((AH, AT, 4), np.uint8); N = np.zeros((AH, AT, 4), np.uint8); H = {}
    if only and os.path.exists('out/t8_c.png'): C = np.array(Image.open('out/t8_c.png')); N = np.array(Image.open('out/t8_n.png')); H = json.load(open('out/t8_hull.json'))
    else:
        o = np.array(Image.open('out/eztrees11_atlas.png').convert('RGBA')).astype(np.float32); on = np.array(Image.open('out/eztrees11_n.png' if os.path.exists('out/eztrees11_n.png') else 'out/eztrees10_n.png').convert('RGBA')).astype(np.float32)
        for k, (tgt, sat) in enumerate((((88, 82, 74), 1.0), ((118, 114, 98), 0.8), ((84, 70, 58), 1.0), ((92, 90, 84), 0.8))):
            s = o[1024:, 1024 + 256 * k:1280 + 256 * k, :3] / 255; l = S2L(s); lum = (l * [0.2126, 0.7152, 0.0722]).sum(-1, keepdims=True); l = lum + (l - lum) * sat; l *= S2L(np.asarray(tgt) / 255) / l.mean((0, 1))
            C[1024:2048, 1024 + 256 * k:1280 + 256 * k, :3] = np.clip(L2S(l) * 255 + 0.5, 0, 255); cav = np.clip((lum / cv2.GaussianBlur(lum[..., 0], (0, 0), 12)[..., None]), 0.45, 1.0)
            N[1024:2048, 1024 + 256 * k:1280 + 256 * k, 2] = (cav[..., 0] * 255).astype(np.uint8)
        C[1024:2048, 1024:, 3] = 255; N[1024:2048, 1024:, :2] = on[1024:, 1024:, :2].astype(np.uint8); N[1024:2048, 1024:, 3] = 255  # (never 0: a clear texel's colour, the occlusion in it, is lost on the way through a browser's decoder; the shader knows bark by where it lies)
        # (on its side: up the trunk is +x, round it is y; the normal's x and y turn with it, x' = up, y' = -round)
        pc, pn, pa = palmbark(256, 1024); T = lambda a: np.rot90(a, -1); C[2304:2560, 1024:2048, :3] = np.clip(T(pc) * 255, 0, 255); C[2304:2560, 1024:2048, 3] = 255; tn = T(pn); N[2304:2560, 1024:2048] = np.clip(np.dstack([tn[..., 1] * 127 + 128, -tn[..., 0] * 127 + 128, T(pa) * 255, np.full((256, 1024), 255)]), 0, 255)
    with ProcessPoolExecutor(min(6, len(names))) as ex:
        for name, rgb, a, q, hull in ex.map(bake, names):
            _, _, x, y, w, h = CELLS[name][:6]; lie = name.startswith('palm')
            if lie: a = np.rot90(a, -1); rgb = np.rot90(rgb, -1); q = np.rot90(q, -1).copy(); q[..., 0], q[..., 1] = q[..., 1].copy(), -q[..., 0].copy(); w, h = h, w
            C[y:y + h, x:x + w, :3] = rgb * 255 + 0.5; C[y:y + h, x:x + w, 3] = a * 255 + 0.5
            N[y:y + h, x:x + w] = np.clip(np.dstack([q[..., 0] * 127 + 128, q[..., 1] * 127 + 128, q[..., 3] * 255, q[..., 4] * 255]), 0, 255); H[name] = dict(x=x, y=y, w=CELLS[name][4], h=CELLS[name][5], m=CELLS[name][6], rows=hull, lie=int(lie))
    N[..., 3] = np.maximum(N[..., 3], 24)
    Image.fromarray(C).save('out/t8_c.png'); Image.fromarray(N).save('out/t8_n.png'); json.dump(H, open('out/t8_hull.json', 'w'))
    im = Image.fromarray(C); bg = Image.new('RGBA', im.size, (150, 180, 220, 255)); bg.alpha_composite(im); bg.convert('RGB').save('out/t8_look.jpg', quality=88)
    # a lit look: sun from the upper left on the leaf normals, sky by the occlusion
    n = N.astype(np.float32); nx, ny = (n[..., 0] - 128) / 127, (n[..., 1] - 128) / 127; nz = np.sqrt(np.clip(1 - nx * nx - ny * ny, 0, 1)); s = unit(V(-0.5, 0.7, 0.5)); ndl = np.clip(nx * s[0] + ny * s[1] + nz * s[2], 0, 1); ao = n[..., 2] / 255
    lit = S2L(C[..., :3] / 255.0) * (ndl * ao * 6 + ao * 1.6)[..., None]; a = C[..., 3:4] / 255.0; lit = lit * a + S2L(np.array([0.55, 0.68, 0.85])) * (1 - a); Image.fromarray((np.clip(L2S(lit), 0, 1) * 255).astype(np.uint8)).save('out/t8_lit.jpg', quality=88)
    print(f'done {time.time() - T0:.0f}s')
