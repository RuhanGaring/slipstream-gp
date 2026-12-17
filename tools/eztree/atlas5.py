# The tree atlas, fifth version (2026-12-17, lead after an in-game test of atlas4 at Monza): atlas4.py
# with (1) no cast-shadow pass and back layers at most 18% darker (the shadows read as a dark net
# around every leaf; the game's lighting supplies crown depth), (2) leaves 1.3x atlas4's for oak and
# ash, 1.2x for the fir sprays, fewer branchlets, ash leaflets broader and denser so it is as solid as
# oak at 64 and 16 px, (3) about 30% of front-layer leaves 10-15% brighter and a little yellower (sunlit
# faces). Writes out/eztrees5.webp, out/eztrees5_atlas.png, out/eztrees5_n.png, out/eztrees5_n.webp.
# Below, atlas4's own notes, still true apart from the points above.
# The tree atlas, fourth version (2026-12-17, lead: "leaves read as cut paper, crowns chunky"):
# same layout as atlas3.py (oak cell at (0,0), ash at (1024,0), pine at (0,1024), each 1024; oak bark
# x 1024..1536 y 1024..2048, pine bark x 1536..2048 y 1024..2048; rows top-down as PIL saves them),
# so the bake's uvs stay valid. What changed:
#  - real CC0 scans instead of EZ-Tree's sprig photos: ambientCG LeafSet016 (lobed oak leaves),
#    LeafSet014 (serrated ovate leaves, narrowed into ash leaflets), Poly Haven fir_tree_01 twig
#    sprays (needles), ambientCG Bark001 (oak) and Bark014 (pine). Sources in out/atlas4_SOURCES.txt.
#  - each cell is built from procedural branchlets (twig, side shoots, rosettes of single leaves; ash
#    as pinnate compound leaves; fir as sprays along an axis), about 2.8x as many as atlas3's sprigs,
#    with leaves about half atlas3's size, so a crown reads as a fine leaf mass at 20 to 60 m.
#  - painted back to front at 2x then box-filtered down, premultiplied throughout (no grey halos),
#    back layers up to ~33% darker and a little bluer, +-6% per-branchlet hue/brightness jitter,
#    and a soft contact shadow under each branchlet so the gaps between lit leaves read darker.
#  - the cell's mean leaf colour is matched to atlas3's (per channel) so the game's tuning still fits.
#  - also writes out/eztrees4_n.png: RGB = tangent-space leaf normal (OpenGL convention, +Y toward
#    the image top, flat 128,128,255 where no leaf), A = thickness/translucency weight (blade ~200,
#    veins/stems ~90, bark 0), painted with the same transforms (normal XY turned with each leaf).
# Run from E:/f1/tools/eztree:  python atlas4.py
import numpy as np, math, random, time, os, sys
import cv2
from PIL import Image
from scipy import ndimage

D = 'src_dl/'
FAST = 'fast' in sys.argv[1:]
ONLY = [a for a in sys.argv[1:] if a in ('oak', 'ash', 'pine')]
W = 2048; S = 1024; SS = 1 if FAST else 2; C = S * SS          # final cell size, supersample, canvas size
T0 = time.time()

# ---------------------------------------------------------------- source leaves
def _f(p, mode):
    return np.asarray(Image.open(p).convert(mode)).astype(np.float32) / 255

class Leaf:
    pass

def load_set(cpath, apath, npath, keep, kind, max_side=1100, min_area=0.004):
    """Cut a scanned set into single leaves (connected opacity components). keep(comp) filters.
    Each leaf: premultiplied colour+alpha pyramid, premultiplied normal+thickness pyramid,
    anchor (stem end) and length in source pixels, tip pointing to -y (up)."""
    col = _f(cpath, 'RGB'); al = _f(apath, 'L'); nrm = _f(npath, 'RGB') * 2 - 1
    if al.shape != col.shape[:2]:
        al = cv2.resize(al, (col.shape[1], col.shape[0]), interpolation=cv2.INTER_AREA)
    if nrm.shape[:2] != col.shape[:2]:
        nrm = cv2.resize(nrm, (col.shape[1], col.shape[0]), interpolation=cv2.INTER_AREA)
    al = np.clip((al - 0.12) / 0.76, 0, 1)                       # (jpeg-safe edge, still crisp)
    lab, n = ndimage.label(al > 0.5)
    areas = ndimage.sum(np.ones_like(al), lab, range(1, n + 1))
    objs = ndimage.find_objects(lab)
    out = []
    for i, sl in enumerate(objs):
        if areas[i] < min_area * al.size: continue
        y0, y1 = max(0, sl[0].start - 6), min(al.shape[0], sl[0].stop + 6)
        x0, x1 = max(0, sl[1].start - 6), min(al.shape[1], sl[1].stop + 6)
        m = ndimage.binary_dilation(lab[y0:y1, x0:x1] == i + 1, iterations=3)
        a = al[y0:y1, x0:x1] * m
        c = col[y0:y1, x0:x1]
        if not keep(c, a, (x0, y0, x1, y1), al.shape): continue
        nn = nrm[y0:y1, x0:x1].copy()
        h, w = a.shape
        rows = np.nonzero(a.max(1) > 0.5)[0]; ytop, ybot = rows[0], rows[-1]
        xs = np.nonzero(a[ybot - 2:ybot + 1].max(0) > 0.3)[0]
        ax, ay = float(xs.mean()), float(ybot)
        L = (0.2126 * c[..., 0] + 0.7152 * c[..., 1] + 0.0722 * c[..., 2])
        if kind == 'leaf':
            # veins: the midrib and side veins are lighter than the blade around them
            hp = L - cv2.GaussianBlur(L, (0, 0), max(2.0, 0.008 * (ybot - ytop)))
            vein = np.clip(hp / 0.05, 0, 1)
            stem = np.clip((ay - np.arange(h)[:, None] - 0.07 * (ybot - ytop)) * -1, 0, 1)  # petiole tip rows
            vein = np.maximum(vein, stem * (a > 0.5))
            thick = (200 - 110 * vein) / 255
            # a gentle fold along the midrib: each half of the blade faces a little outwards
            half = max(4.0, 0.5 * (np.ptp(np.nonzero(a.max(0) > 0.5)[0]) + 1))
            fx = np.clip((np.arange(w)[None, :] - ax) / half, -1, 1)
            nn[..., 0] += 0.28 * fx
        else:
            # needles ~170, twig bark (brown: red over green) ~90
            brown = np.clip((c[..., 0] - c[..., 1] + 0.02) / 0.06, 0, 1)
            thick = (170 - 80 * brown) / 255
        nn /= np.linalg.norm(nn, axis=-1, keepdims=True) + 1e-6
        prem = np.dstack([c * a[..., None], a])
        nt = np.dstack([nn * a[..., None], thick * a])
        # cap the base resolution (leaves end up 25 to 80 px on the 2x canvas)
        sc = min(1.0, max_side / max(h, w))
        lf = Leaf(); lf.pyr = []; lf.ax, lf.ay = ax * sc, ay * sc; lf.len = (ybot - ytop) * sc
        lf.w = w * sc; lf.h = h * sc; lf.kind = kind
        if sc < 1:
            prem = cv2.resize(prem, (int(w * sc), int(h * sc)), interpolation=cv2.INTER_AREA)
            nt = cv2.resize(nt, (int(w * sc), int(h * sc)), interpolation=cv2.INTER_AREA)
        lv = 1.0
        while True:
            lf.pyr.append((lv, prem, nt))
            if min(prem.shape[:2]) < 24: break
            prem = cv2.resize(prem, (prem.shape[1] // 2, prem.shape[0] // 2), interpolation=cv2.INTER_AREA)
            nt = cv2.resize(nt, (nt.shape[1] // 2, nt.shape[0] // 2), interpolation=cv2.INTER_AREA)
            lv *= 0.5
        lf.mean = (c * a[..., None]).sum((0, 1)) / a.sum()
        lf.wt = a.sum()
        out.append(lf)
    return out

def keep_leaf(c, a, box, shp):
    return True
def keep_fir(c, a, box, shp):
    # the fir twig atlas also holds a bark strip (left) and bare stems (bottom): keep green sprays only
    x0, y0, x1, y1 = box; H, Wd = shp
    m = a > 0.5
    g = (c[..., 1][m].mean() - c[..., 0][m].mean())
    return x0 > 0.18 * Wd and y1 < 0.82 * H and g > 0.02

def grade(leaves, target):
    """Per-channel gain so the set's alpha-weighted mean lands on target (0..1 RGB)."""
    m = sum(l.mean * l.wt for l in leaves) / sum(l.wt for l in leaves)
    g = np.asarray(target, np.float32) / m
    for l in leaves:
        l.pyr = [(lv, np.dstack([p[..., :3] * g, p[..., 3:]]), n) for lv, p, n in l.pyr]
    return m, g

# ---------------------------------------------------------------- canvas and painting
class Canvas:
    def __init__(self):
        self.P = np.zeros((C, C, 4), np.float32)     # premultiplied rgb, alpha
        self.N = np.zeros((C, C, 4), np.float32)     # premultiplied normal xyz, thickness

class Layer:
    """A branchlet painted on its own small buffer, then shadowed onto and composited over the cell."""
    def __init__(self, x0, y0, x1, y1):
        self.x0, self.y0 = x0, y0
        self.P = np.zeros((y1 - y0, x1 - x0, 4), np.float32)
        self.N = np.zeros((y1 - y0, x1 - x0, 4), np.float32)

def over(dP, dN, sP, sN):
    k = 1 - sP[..., 3:4]
    dP *= k; dP += sP; dN *= k; dN += sN

def draw_leaf(ly, lf, px, py, ang, length, flip=1, aspect=1.0, shade=(1, 1, 1), tilt=(0, 0)):
    """Paint leaf lf with its stem end at canvas (px,py), tip pointing along ang (radians, canvas
    coords, y down), tip-to-stem length in canvas px."""
    s = length / lf.len
    lv, prem, nt = lf.pyr[0]
    for lvl in lf.pyr:                                             # smallest level still >= the target
        if lvl[0] >= s: lv, prem, nt = lvl
    f = s / lv
    phi = ang + math.pi / 2
    cs, sn = math.cos(phi), math.sin(phi)
    R = np.array([[cs, -sn], [sn, cs]], np.float32)
    Mlin = R @ np.diag([flip * aspect, 1.0]).astype(np.float32) * f
    a0 = np.array([lf.ax * lv, lf.ay * lv], np.float32)
    h, w = prem.shape[:2]
    corners = np.array([[0, 0], [w, 0], [0, h], [w, h]], np.float32) - a0
    tc = corners @ Mlin.T + np.array([px, py], np.float32)
    lx0 = max(0, int(math.floor(tc[:, 0].min())) - ly.x0 - 1); ly0 = max(0, int(math.floor(tc[:, 1].min())) - ly.y0 - 1)
    lx1 = min(ly.P.shape[1], int(math.ceil(tc[:, 0].max())) - ly.x0 + 2); ly1 = min(ly.P.shape[0], int(math.ceil(tc[:, 1].max())) - ly.y0 + 2)
    if lx1 <= lx0 or ly1 <= ly0: return
    t = np.array([px - ly.x0 - lx0, py - ly.y0 - ly0], np.float32) - Mlin @ a0
    M = np.hstack([Mlin, t[:, None]])
    size = (lx1 - lx0, ly1 - ly0)
    wp = cv2.warpAffine(prem, M, size, flags=cv2.INTER_LINEAR, borderMode=cv2.BORDER_CONSTANT)
    wn = cv2.warpAffine(nt, M, size, flags=cv2.INTER_LINEAR, borderMode=cv2.BORDER_CONSTANT)
    wp[..., 0] *= shade[0]; wp[..., 1] *= shade[1]; wp[..., 2] *= shade[2]
    # turn the normal's XY with the leaf: GL normal (x right, y up) -> canvas (x right, y down) -> back
    Rn = R @ np.diag([flip, 1.0]).astype(np.float32)
    nx, ny = wn[..., 0].copy(), -wn[..., 1]
    wn[..., 0] = Rn[0, 0] * nx + Rn[0, 1] * ny
    wn[..., 1] = -(Rn[1, 0] * nx + Rn[1, 1] * ny)
    wn[..., 0] += tilt[0] * wp[..., 3]; wn[..., 1] += tilt[1] * wp[..., 3]
    over(ly.P[ly0:ly1, lx0:lx1], ly.N[ly0:ly1, lx0:lx1], wp, wn)

def draw_twig(ly, pts, width, col, shade=(1, 1, 1)):
    """Anti-aliased tapered polyline (canvas coords) into the layer."""
    pts = np.asarray(pts, np.float32) - np.array([ly.x0, ly.y0], np.float32)
    m = np.zeros(ly.P.shape[:2], np.uint8)
    n = len(pts) - 1
    for i in range(n):
        wd = max(1, int(round(width * (1 - 0.55 * i / max(1, n)))))
        p0 = tuple(int(round(v * 16)) for v in pts[i]); p1 = tuple(int(round(v * 16)) for v in pts[i + 1])
        cv2.line(m, p0, p1, 255, wd, cv2.LINE_AA, 4)
    a = (m.astype(np.float32) / 255)[..., None] * 0.95
    sp = np.dstack([a * np.asarray(col, np.float32) * np.asarray(shade, np.float32), a])
    sn = np.dstack([a * 0, a * 0, a, a * (90 / 255)])
    over(ly.P, ly.N, sp, sn)

def path(x, y, ang, length, bend, n=6):
    pts = [(x, y)]
    for i in range(n):
        ang += bend / n
        x += math.cos(ang) * length / n; y += math.sin(ang) * length / n
        pts.append((x, y))
    return pts, ang

def composite(cv, ly, shadow=0.0):
    """Contact shadow of the layer on what is behind it, then the layer over it."""
    x0, y0 = ly.x0, ly.y0; h, w = ly.P.shape[:2]
    a = ly.P[..., 3]
    dP = cv.P[y0:y0 + h, x0:x0 + w]; dN = cv.N[y0:y0 + h, x0:x0 + w]
    if shadow > 0:                                                 # (atlas5: off, read as a dark net)
        sh = cv2.GaussianBlur(a, (0, 0), 3.0 * SS)
        sh = np.roll(sh, (int(2 * SS), int(1 * SS)), (0, 1))
        dP[..., :3] *= (1 - shadow * sh)[..., None]
    over(dP, dN, ly.P, ly.N)

# ---------------------------------------------------------------- branchlet builders
def shade_for(rnd, depth):
    k = 1 - 0.18 * (1 - depth)                                     # back at most 18% darker
    j = 1 + rnd.uniform(-0.06, 0.06)                               # per-branchlet brightness
    hr, hb = 1 + rnd.uniform(-0.06, 0.06), 1 + rnd.uniform(-0.05, 0.05)   # per-branchlet hue
    return (k * j * hr * (1 - 0.04 * (1 - depth)), k * j, k * j * hb * (1 + 0.07 * (1 - depth)), depth)

def leafjit(rnd, sh):
    j = 1 + rnd.uniform(-0.04, 0.04)
    if sh[3] > 0.5 and rnd.random() < 0.3:                         # a sunlit face: 10-15% brighter,
        b = rnd.uniform(1.10, 1.15)                                # a little yellower
        return (sh[0] * j * b * 1.04, sh[1] * j * b, sh[2] * j * b * 0.9)
    return (sh[0] * j, sh[1] * j, sh[2] * j)

def tiltv(rnd, mx=0.42):
    a = rnd.uniform(0, 2 * math.pi); r = mx * math.sqrt(rnd.random())
    return (math.cos(a) * r, math.sin(a) * r)

def oak_branchlet(rnd, leaves, bx, by, ang, depth, L):
    """Main twig with 3-5 side shoots, each ending in a rosette of 4-6 lobed leaves (oak leaves
    crowd at shoot tips), plus a terminal rosette."""
    sh = shade_for(rnd, depth); ops = []
    main, aend = path(bx, by, ang, L * rnd.uniform(2.0, 2.8), rnd.uniform(-0.5, 0.5))
    twigs = [(main, 1.7 * SS)]
    tips = [(main[-1], aend, rnd.randint(6, 8))]
    for k in range(rnd.randint(7, 9)):
        i = rnd.randint(1, len(main) - 2); p = main[i]
        sa = ang + (1 if k % 2 else -1) * math.radians(rnd.uniform(30, 75))
        sp, se = path(p[0], p[1], sa, L * rnd.uniform(0.5, 1.1), rnd.uniform(-0.4, 0.4), 4)
        twigs.append((sp, 1.2 * SS)); tips.append((sp[-1], se, rnd.randint(5, 7)))
    for (tx, ty), ta, n in tips:
        for j in range(n):
            la = ta + math.radians(rnd.uniform(-85, 85))
            off = rnd.uniform(0, 0.4) * L
            ops.append((rnd.choice(leaves), tx - math.cos(la) * off, ty - math.sin(la) * off, la,
                        L * rnd.uniform(0.72, 1.1), rnd.choice((-1, 1)), 1.0, leafjit(rnd, sh), tiltv(rnd)))
    for k in range(rnd.randint(3, 5)):                             # odd leaves along the twig
        p = main[rnd.randint(1, len(main) - 2)]
        la = ang + (1 if rnd.random() < 0.5 else -1) * math.radians(rnd.uniform(40, 70))
        ops.append((rnd.choice(leaves), p[0], p[1], la, L * rnd.uniform(0.6, 0.85), rnd.choice((-1, 1)),
                    1.0, leafjit(rnd, sh), tiltv(rnd)))
    rnd.shuffle(ops)
    return twigs, ops, sh, (0.29, 0.25, 0.2)

def ash_branchlet(rnd, leaves, bx, by, ang, depth, l):
    """Short twig ending in 3-5 pinnate compound leaves: a rachis with 4-5 opposite pairs of
    narrow serrated leaflets and a terminal one."""
    sh = shade_for(rnd, depth); ops = []
    main, aend = path(bx, by, ang, l * rnd.uniform(1.5, 2.5), rnd.uniform(-0.3, 0.3), 4)
    twigs = [(main, 1.6 * SS)]
    nleaf = rnd.randint(10, 12)
    for k in range(nleaf):
        ra = aend + math.radians(-130 + 260 * (k + rnd.uniform(0.2, 0.8)) / nleaf)
        rl = l * rnd.uniform(3.8, 4.8)
        rach, re = path(main[-1][0], main[-1][1], ra, rl, rnd.uniform(-0.5, 0.5), 8)
        twigs.append((rach, 1.0 * SS))
        npair = rnd.randint(5, 6)
        for p in range(npair):
            t = 0.16 + 0.76 * p / max(1, npair - 1)
            i = min(len(rach) - 1, int(round(t * (len(rach) - 1))))
            q = rach[i]; seg = math.atan2(rach[min(i + 1, len(rach) - 1)][1] - rach[i - 1][1],
                                          rach[min(i + 1, len(rach) - 1)][0] - rach[i - 1][0])
            ll = l * rnd.uniform(0.85, 1.1) * (0.85 + 0.15 * t)
            for side in (-1, 1):
                la = seg + side * math.radians(rnd.uniform(55, 78))
                ops.append((rnd.choice(leaves), q[0], q[1], la, ll, side, 0.8, leafjit(rnd, sh), tiltv(rnd)))
        ops.append((rnd.choice(leaves), rach[-1][0], rach[-1][1], re + rnd.uniform(-0.2, 0.2),
                    l * rnd.uniform(0.95, 1.15), 1, 0.8, leafjit(rnd, sh), tiltv(rnd)))
    return twigs, ops, sh, (0.30, 0.31, 0.24)

def fir_branchlet(rnd, sprays, bx, by, ang, depth, P):
    """A fir branch end: woody axis with needle sprays set alternately along it and one at the tip."""
    sh = shade_for(rnd, depth); ops = []
    ax, aend = path(bx, by, ang, P * rnd.uniform(2.0, 2.8), rnd.uniform(-0.35, 0.35), 8)
    twigs = [(ax, 1.6 * SS)]
    n = rnd.randint(18, 24)
    for k in range(n):
        t = 0.05 + 0.85 * k / max(1, n - 1)
        i = min(len(ax) - 2, int(round(t * (len(ax) - 1))))
        q = ax[i]; seg = math.atan2(ax[i + 1][1] - q[1], ax[i + 1][0] - q[0])
        side = 1 if k % 2 else -1
        la = seg + side * math.radians(rnd.uniform(30, 70))
        ops.append((rnd.choice(sprays), q[0], q[1], la, P * rnd.uniform(0.55, 0.95) * (1.1 - 0.3 * t),
                    rnd.choice((-1, 1)), 1.0, leafjit(rnd, sh), tiltv(rnd, 0.3)))
    ops.append((rnd.choice(sprays), ax[-2][0], ax[-2][1], aend, P * rnd.uniform(0.9, 1.2), 1, 1.0,
                leafjit(rnd, sh), tiltv(rnd, 0.3)))
    return twigs, ops, sh, (0.27, 0.21, 0.15)

# ---------------------------------------------------------------- one cell
PROG = {'done': 0, 'total': 1, 'last': 0}
def progress(force=False):
    t = time.time()
    if not force and t - PROG['last'] < 3: return
    PROG['last'] = t; d, n = PROG['done'], PROG['total']; el = t - T0
    eta = el / max(1, d) * (n - d) if d else 0
    print(f'  [{d}/{n} branchlets] {100 * d / n:5.1f}%  elapsed {el:5.1f}s  eta {eta:5.1f}s', flush=True)

def cluster(builder, src, n, seed, spread, unit, reach, off):
    rnd = random.Random(seed)
    cv = Canvas()
    items = []
    depths = [(k + rnd.random()) / n for k in range(n)]; rnd.shuffle(depths)   # 0: back, 1: front
    # an irregular rim: the crown's radius wobbles with angle (three random harmonics), so the cell's
    # silhouette is leaves, not a circle
    harm = [(h, rnd.uniform(0.04, 0.08), rnd.uniform(0, 2 * math.pi)) for h in (2, 3, 5)]
    rim = lambda t: spread * (1 + sum(am * math.cos(h * t + ph) for h, am, ph in harm))
    # Poisson-disc (dart throwing, shrinking the spacing when it gets stuck): blue-noise cover of the
    # disc with no spiral, ring or radial structure (atlas3's shared radial layout read as a pinwheel)
    pts = []; dmin = 0.9 * spread * math.sqrt(math.pi / n); tries = 0
    while len(pts) < n:
        x, y = rnd.uniform(-1, 1) * spread * 1.25, rnd.uniform(-1, 1) * spread * 1.25
        if math.hypot(x, y) > rim(math.atan2(y, x)): continue
        tries += 1
        if all((x - px) ** 2 + (y - py) ** 2 >= dmin * dmin for px, py in pts):
            pts.append((x, y)); tries = 0
        elif tries > 400: dmin *= 0.96; tries = 0
    for k, (x, y) in enumerate(pts):
        depth = depths[k]
        cx, cy = C / 2 + x * C, C / 2 + y * C
        # each branchlet's own direction, NOT its angle about the centre: mostly hanging (down is +y,
        # the card's stem end), a little outward at the rim, plenty of random
        r = math.hypot(x, y) / spread; ra = rnd.uniform(0, 2 * math.pi)
        dx = 0.4 * (x / max(1e-6, math.hypot(x, y))) * r + math.cos(ra) * 0.85
        dy = 0.75 + 0.4 * (y / max(1e-6, math.hypot(x, y))) * r + math.sin(ra) * 0.85
        ang = math.atan2(dy, dx)
        # the sampled point is the branchlet's leaf mass, its stem starts a little behind it
        bx, by = cx - math.cos(ang) * off * unit * SS, cy - math.sin(ang) * off * unit * SS
        items.append((depth, bx, by, ang, rnd.random()))
    items.sort(key=lambda t: t[0])
    for depth, bx, by, ang, s2 in items:
        br = random.Random(seed * 7919 + int(s2 * 1e9))
        twigs, ops, sh, tcol = builder(br, src, bx, by, ang, depth, unit * SS)
        pad = int(reach * unit * SS)
        x0, y0 = max(0, int(bx) - pad), max(0, int(by) - pad)
        x1, y1 = min(C, int(bx) + pad), min(C, int(by) + pad)
        ly = Layer(x0, y0, x1, y1)
        for pts, wd in twigs: draw_twig(ly, pts, wd, tcol, sh[:3])
        for lf, px, py, la, ll, fl, asp, shd, tl in ops:
            draw_leaf(ly, lf, px, py, la, ll, fl, asp, shd, tl)
        composite(cv, ly)
        PROG['done'] += 1; progress()
    # down to the cell's size: box filter on premultiplied values (crisp, no dark fringe)
    P = cv2.resize(cv.P, (S, S), interpolation=cv2.INTER_AREA)
    N = cv2.resize(cv.N, (S, S), interpolation=cv2.INTER_AREA)
    a = P[..., 3]
    rgb = P[..., :3] / np.maximum(a, 1e-5)[..., None]
    nv = N[..., :3]; nv = nv / (np.linalg.norm(nv, axis=-1, keepdims=True) + 1e-6)
    th = N[..., 3] / np.maximum(a, 1e-5)
    # (a narrow round fade only at the very border, so no leaf is cut by the cell's square edge; the
    #  crown's own rim is leaf silhouettes, inside it)
    yy, xx = np.mgrid[0:S, 0:S]; rr = np.hypot(xx - S / 2, yy - S / 2) / (S / 2)
    a = a * np.clip((1.0 - rr) / 0.06, 0, 1)
    return rgb * 255, a * 255, nv, th * 255

# ---------------------------------------------------------------- build
print('loading sources', flush=True)
LS = lambda s, m: f'{D}{s}/{s}_2K-JPG_{m}.jpg'
oak = load_set(LS('LeafSet016', 'Color'), LS('LeafSet016', 'Opacity'), LS('LeafSet016', 'NormalGL'), keep_leaf, 'leaf')
ash = load_set(LS('LeafSet014', 'Color'), LS('LeafSet014', 'Opacity'), LS('LeafSet014', 'NormalGL'), keep_leaf, 'leaf')
FT = f'{D}ph_fir_tree_01/fir_tree_01_twig_'
fir = load_set(FT + 'diff_2k.png', FT + 'alpha_2k.png', FT + 'nor_gl_2k.png', keep_fir, 'needle', min_area=0.0008)
print(f'  leaves: oak {len(oak)}, ash {len(ash)}, fir sprays {len(fir)}  ({time.time() - T0:.1f}s)', flush=True)

# atlas3, for the colour reference and the coverage comparison
A3 = np.asarray(Image.open('out/eztrees3_atlas.png')).astype(np.float32)
yy, xx = np.mgrid[0:S, 0:S]; RR = np.hypot(xx - S / 2 + 0.5, yy - S / 2 + 0.5) / (S / 2); IN = RR < 0.8
def stats(cell):
    al = cell[..., 3] / 255; w = al * IN
    return al[IN].mean(), (cell[..., :3] * w[..., None]).sum((0, 1)) / w.sum()
CELLS = {'oak': (0, 0), 'ash': (1024, 0), 'pine': (0, 1024)}
ref = {k: stats(A3[y:y + S, x:x + S]) for k, (x, y) in CELLS.items()}

# pre-grade each set near atlas3's cell mean (the shading averages about 0.85), fine-matched after
grade(oak, np.clip(ref['oak'][1] / 255 / 0.84, 0, 1))
grade(ash, np.clip(ref['ash'][1] / 255 / 0.84, 0, 1))
grade(fir, np.clip(ref['pine'][1] / 255 / 0.84, 0, 1))

# (sizes in final cell px: oak leaf ~30 (atlas3 ~60), ash leaflet ~15 (atlas3 ~25), fir spray ~68 with
#  needles ~7 (atlas3 ~12); atlas5: 66/74/56 branchlets at 1.3x/1.3x/1.2x atlas4's leaf size; atlas4 had 108/100/78 vs atlas3's 28/30/20 sprigs: smaller leaves need a
#  few more than 3x to keep atlas3's cover, which the summary at the end checks)
JOBS = [('oak', oak_branchlet, oak, 66, 11, 0.35, 39, 5.0, 1.6),
        ('ash', ash_branchlet, ash, 74, 22, 0.35, 19.5, 9.0, 2.0),
        ('pine', fir_branchlet, fir, 56, 33, 0.34, 82, 4.0, 1.3)]
if ONLY: JOBS = [j for j in JOBS if j[0] in ONLY]
PROG['total'] = sum(j[3] for j in JOBS)
out = np.zeros((W, W, 4), np.float32)
nrm = np.zeros((W, W, 4), np.float32); nrm[..., 0] = 128; nrm[..., 1] = 128; nrm[..., 2] = 255
for name, fn, src, n, seed, spread, unit, reach, off in JOBS:
    rgb, a, nv, th = cluster(fn, src, n, seed, spread, unit, reach, off)
    x, y = CELLS[name]
    out[y:y + S, x:x + S, :3] = rgb; out[y:y + S, x:x + S, 3] = a
    nrm[y:y + S, x:x + S, :3] = (nv * 0.5 + 0.5) * 255; nrm[y:y + S, x:x + S, 3] = th
    # fine colour match to atlas3's cell mean
    cov, m = stats(out[y:y + S, x:x + S])
    out[y:y + S, x:x + S, :3] *= (ref[name][1] / m)
progress(True)

# ---------------------------------------------------------------- bark strips (512 x 1024, seamless)
def bark(cpath, npath, x, sx):
    im = Image.open(cpath).convert('RGB').resize((512, 1024), Image.LANCZOS)
    a = np.asarray(im).astype(np.float32)
    # keep atlas3's strip brightness (the game's bark tuning), the new photo's hue and detail
    l3 = A3[1024:, x:x + 512, :3].mean(); a *= l3 / a.mean()
    out[1024:, x:x + 512, :3] = a; out[1024:, x:x + 512, 3] = 255
    nb = Image.open(npath).convert('RGB').resize((512, 1024), Image.LANCZOS)
    nb = np.asarray(nb).astype(np.float32) / 255 * 2 - 1
    nb[..., 0] *= sx; nb[..., 1] *= 1.0                            # (x squeezed harder than y by the resize)
    nb /= np.linalg.norm(nb, axis=-1, keepdims=True) + 1e-6
    nrm[1024:, x:x + 512, :3] = (nb * 0.5 + 0.5) * 255; nrm[1024:, x:x + 512, 3] = 0
# oak: ambientCG Bark001, 1024 x 2048, same aspect as the strip. pine: EZ-Tree's own photo as in atlas3
# (Bark014 was tried: at strip scale its fine plates blur into flat brown, EZ-Tree's reads better)
EZ = 'node_modules/@dgreenheck/ez-tree/src/lib/assets/bark/'
bark(f'{D}Bark001/Bark001_2K-JPG_Color.jpg', f'{D}Bark001/Bark001_2K-JPG_NormalGL.jpg', 1024, 1.0)
bark(EZ + 'pine_color_1k.jpg', EZ + 'pine_normal_1k.jpg', 1536, 2.0)   # (1024 square: x squeezed 2x more)

# ---------------------------------------------------------------- bleed colour into clear texels
rgb, al = out[..., :3].copy(), out[..., 3].copy()
known = al > 8
for k in range(8):
    acc = np.zeros_like(rgb); n = np.zeros(al.shape, np.float32); s = 1 << k
    for dx, dy in ((s, 0), (-s, 0), (0, s), (0, -s)):
        m = np.roll(known, (dy, dx), (0, 1)); c = np.roll(rgb, (dy, dx), (0, 1))
        acc += c * m[..., None]; n += m
    fill = (~known) & (n > 0)
    rgb[fill] = acc[fill] / n[fill][:, None]; known = known | fill
out[..., :3] = rgb
# (the detail map: normals and thickness bled a few texels only, flat beyond)
nr = nrm.copy(); known = al > 8
for s in (1, 2):
    acc = np.zeros_like(nr); n = np.zeros(al.shape, np.float32)
    for dx, dy in ((s, 0), (-s, 0), (0, s), (0, -s)):
        m = np.roll(known, (dy, dx), (0, 1)); c = np.roll(nr, (dy, dx), (0, 1))
        acc += c * m[..., None]; n += m
    fill = (~known) & (n > 0)
    nr[fill] = acc[fill] / n[fill][:, None]; known = known | fill
nr[~known] = (128, 128, 255, 0)

im = Image.fromarray(np.clip(out + 0.5, 0, 255).astype(np.uint8), 'RGBA')
OUT = 'scratch/fast5_' if FAST else 'out/'                        # (tuning runs never touch out/)
im.save(OUT + 'eztrees5.webp', quality=88, method=6); im.save(OUT + 'eztrees5_atlas.png')
nim = Image.fromarray(np.clip(nr + 0.5, 0, 255).astype(np.uint8), 'RGBA')
nim.save(OUT + 'eztrees5_n.png'); nim.save(OUT + 'eztrees5_n.webp', lossless=True, quality=100, method=6)
print('webp', os.path.getsize(OUT + 'eztrees5.webp') // 1024, 'KB, normal webp', os.path.getsize(OUT + 'eztrees5_n.webp') // 1024, 'KB')

A4 = np.asarray(Image.open(OUT + 'eztrees5_atlas.png')).astype(np.float32)
print('cell   mean alpha r<0.8 (atlas3 -> atlas5)   mean leaf RGB atlas3 -> atlas5 (alpha-weighted, r<0.8)')
for k, (x, y) in CELLS.items():
    c4 = stats(A4[y:y + S, x:x + S]); c3 = ref[k]
    d = np.abs(c4[1] - c3[1]) / c3[1] * 100
    print(f'{k:5s}  {c3[0]:.3f} -> {c4[0]:.3f} {"OK" if c4[0] >= c3[0] else "LOW"}     '
          f'{np.round(c3[1], 1)} -> {np.round(c4[1], 1)}  (max diff {d.max():.1f}%)')
print(f'done in {time.time() - T0:.1f}s')
