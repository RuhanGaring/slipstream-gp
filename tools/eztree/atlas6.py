# The tree atlas, sixth version (2026-12-18, owner: "the trees arent realistic enough, i want quality
# like on real AAA games"). Not leaf DISCS any more but FRONDS: each cell is one leafy branch end
# (a twig with side shoots and real scanned leaves along them, stem end at the bottom of the cell,
# tip at the top), the card a SpeedTree / Forza tree is built from. The bake (gen2.mjs) lays these
# cards along the branches, bent under their own weight, so a crown reads as clumps of leafy twigs
# with sky between them instead of a noisy green ball.
# Layout (2048 square, canvas rows top-down; uv v = 1 - row / 2048):
#   rows 0..1024    four broadleaf fronds, 512 x 1024 each: oak, beech, ash, lime
#   rows 1024..2048 spruce spray (x 0..512), pine shoot (512..1024), then four bark strips 256 x 1024:
#                   oak (1024), plane (1280), pine (1536), beech (1792)
# (bark stays in u > 0.5, v < 0.5, which js/r3-eztree.js exempts from the edge-on card dissolve)
# Sources (all CC0): ambientCG LeafSet016 (oak), LeafSet024 (beech), LeafSet022 (ash leaflets),
# LeafSet023 (lime), Bark001, Bark009, Bark004; Poly Haven fir_tree_01 and pine_tree_01 twigs;
# EZ-Tree's own pine bark photo (MIT). Records in out/SOURCES2.txt.
# The leaf cutting, painting and compositing helpers are atlas5.py's (executed from it, up to its
# "one cell" section), so the leaf normals, thickness and premultiplied painting are unchanged.
# Run from E:/f1/tools/eztree:  python atlas6.py [fast]
import sys, os, math, random, time
_src = open('atlas5.py', encoding='utf-8').read().split('# ---------------------------------------------------------------- one cell')[0]
exec(compile(_src, 'atlas5_helpers', 'exec'))
T0 = time.time()
D2 = 'src_dl2/'
PROG = {'done': 0, 'total': 1, 'last': 0}
def progress(force=False):
    t = time.time()
    if not force and t - PROG['last'] < 3: return
    PROG['last'] = t; d, n = PROG['done'], PROG['total']; el = t - T0
    eta = el / max(1, d) * max(0, n - d) if d else 0
    print(f'  [{d}/{n} shoots] {100 * min(d, n) / n:5.1f}%  elapsed {el:5.1f}s  eta {eta:5.1f}s', flush=True)
TAG = os.environ.get('TAG', '6')

# ---------------------------------------------------------------- sources
def rot_set(cpath, apath, npath, out_dir, k):
    """Leaves photographed sideways: turned so the stem points down (atlas5's cutter expects that)."""
    os.makedirs(out_dir, exist_ok=True)
    res = []
    for p, mode in ((cpath, 'RGB'), (apath, 'L'), (npath, 'RGB')):
        q = os.path.join(out_dir, os.path.basename(p).replace('.jpg', f'_r{k}.png'))
        if not os.path.exists(q):
            a = np.asarray(Image.open(p).convert(mode))
            a = np.rot90(a, k).copy()
            if mode == 'RGB' and 'Normal' in p:
                # a turned normal map: its x and y turn with it (GL: x right, y up). One quarter turn
                # counter-clockwise maps (x, y) to (-y, x)
                f = a.astype(np.float32) / 255 * 2 - 1
                for _ in range(k % 4): f = np.dstack([-f[..., 1], f[..., 0], f[..., 2]])
                a = np.clip((f * 0.5 + 0.5) * 255 + 0.5, 0, 255).astype(np.uint8)
            Image.fromarray(a).save(q)
        res.append(q)
    return res

print('loading sources', flush=True)
LS = lambda d, s, m: f'{d}{s}/{s}_2K-JPG_{m}.jpg'
oak = load_set(LS(D, 'LeafSet016', 'Color'), LS(D, 'LeafSet016', 'Opacity'), LS(D, 'LeafSet016', 'NormalGL'), keep_leaf, 'leaf')
beech = load_set(LS(D, 'LeafSet024', 'Color'), LS(D, 'LeafSet024', 'Opacity'), LS(D, 'LeafSet024', 'NormalGL'), keep_leaf, 'leaf')
ashl = load_set(LS(D, 'LeafSet022', 'Color'), LS(D, 'LeafSet022', 'Opacity'), LS(D, 'LeafSet022', 'NormalGL'), keep_leaf, 'leaf')
lr = rot_set(LS(D2, 'LeafSet023', 'Color'), LS(D2, 'LeafSet023', 'Opacity'), LS(D2, 'LeafSet023', 'NormalGL'), 'scratch/rot', 1)
lime = load_set(lr[0], lr[1], lr[2], keep_leaf, 'leaf')
FT = f'{D}ph_fir_tree_01/fir_tree_01_twig_'
fir = load_set(FT + 'diff_2k.png', FT + 'alpha_2k.png', FT + 'nor_gl_2k.png', keep_fir, 'needle', min_area=0.0008)
def keep_pine(c, a, box, shp):
    # pine_tree_01's twig atlas: two needle shoots (top left, and right of the middle); the rest is cones and bark
    x0, y0, x1, y1 = box; H, Wd = shp
    A = x1 < 0.25 * Wd and y1 < 0.5 * H
    B = x0 > 0.6 * Wd and x1 < 0.97 * Wd and y0 > 0.3 * H and y1 < 0.55 * H
    return A or B
PT = f'{D}ph_pine_tree_01/pine_tree_01_twig_'
pine = load_set(PT + 'diff_2k.png', PT + 'alpha_2k.png', PT + 'nor_gl_2k.png', keep_pine, 'needle', min_area=0.002)
print(f'  leaves: oak {len(oak)}, beech {len(beech)}, ash {len(ashl)}, lime {len(lime)}, fir sprays {len(fir)}, pine shoots {len(pine)}  ({time.time() - T0:.1f}s)', flush=True)
# the pine shoot photographed lying right (B): turn its anchor so the stem end is where it joins the twig
for lf in pine:
    pass

# target leaf colours (alpha-weighted cell means, 0..255): atlas5's, the game's tree tuning was made on
# them, with each species its own shade (beech lighter and yellower, lime light yellow-green, ash bluer)
TGT = {'oak': (71, 104, 44), 'beech': (76, 108, 42), 'ash': (60, 95, 42), 'lime': (80, 112, 40),
       'spruce': (50, 76, 34), 'pine': (66, 86, 36)}
for s, k in ((oak, 'oak'), (beech, 'beech'), (ashl, 'ash'), (lime, 'lime'), (fir, 'spruce'), (pine, 'pine')):
    grade(s, np.clip(np.asarray(TGT[k]) / 255 / 0.84, 0, 1))

# ---------------------------------------------------------------- frond painting
class Cell:
    def __init__(self, w, h):
        self.w, self.h = w * SS, h * SS
        self.P = np.zeros((self.h, self.w, 4), np.float32); self.N = np.zeros((self.h, self.w, 4), np.float32)

def paint_group(cv, twigs, ops, sh, tcol):
    """One shoot (twig + its leaves) on its own layer, composited over the cell."""
    xs = [p[0] for pts, _ in twigs for p in pts] + [o[1] for o in ops]
    ys = [p[1] for pts, _ in twigs for p in pts] + [o[2] for o in ops]
    reach = max([o[4] for o in ops] + [8]) * 1.6
    x0, y0 = max(0, int(min(xs) - reach)), max(0, int(min(ys) - reach))
    x1, y1 = min(cv.w, int(max(xs) + reach)), min(cv.h, int(max(ys) + reach))
    if x1 <= x0 or y1 <= y0: return
    ly = Layer(x0, y0, x1, y1)
    for pts, wd in twigs: draw_twig(ly, pts, wd, tcol, sh[:3])
    for lf, px, py, la, ll, fl, asp, shd, tl in ops: draw_leaf(ly, lf, px, py, la, ll, fl, asp, shd, tl)
    over(cv.P[y0:y1, x0:x1], cv.N[y0:y1, x0:x1], ly.P, ly.N)

def seg_ang(pts, i):
    i = max(1, min(len(pts) - 2, i))
    return math.atan2(pts[i + 1][1] - pts[i - 1][1], pts[i + 1][0] - pts[i - 1][0])

def broad_frond(rnd, leaves, w, h, P):
    """A leafy branch end. P: leaf length (final px), shoots, spread, leaf habit ('alt' leaves along
    the shoots, 'rosette' crowded at the tips as oak, 'pinnate' compound leaves as ash)."""
    W, H = w * SS, h * SS; L = P['leaf'] * SS
    base = (W / 2 + rnd.uniform(-0.04, 0.04) * W, H - 4 * SS)
    main, aend = path(base[0], base[1], -math.pi / 2 + rnd.uniform(-0.12, 0.12), H * rnd.uniform(0.84, 0.9), rnd.uniform(-0.35, 0.35), 12)
    groups = []
    # (each group: depth 0 back .. 1 front, twigs, leaf ops)
    groups.append([rnd.uniform(0.0, 0.3), [(main, 3.2 * SS)], []])
    ns = P['shoots'] + rnd.randint(-1, 1)
    side = rnd.choice((-1, 1))
    for i in range(ns):
        t = 0.14 + 0.74 * (i + rnd.uniform(0.1, 0.9)) / ns
        j = int(round(t * (len(main) - 1))); q = main[j]; a0 = seg_ang(main, j)
        side = -side
        sa = a0 + side * math.radians(rnd.uniform(*P['angle']) * (1.0 - 0.35 * t))
        # (a shoot as long as the cell's half width lets it be, shorter toward the frond's tip)
        ln = W * rnd.uniform(0.38, 0.46) * (1.0 - 0.4 * t) * P.get('reach', 1.0)
        sp, se = path(q[0], q[1], sa, ln, side * rnd.uniform(-0.15, 0.45) * -1, 6)
        g = [rnd.random(), [(sp, 1.8 * SS)], []]
        sh = shade_for(rnd, g[0])
        if P['habit'] == 'pinnate':
            # compound leaves: a rachis with opposite leaflet pairs and a terminal one, off the shoot
            for k in range(rnd.randint(3, 4)):
                tt = 0.3 + 0.65 * k / 3
                jj = int(round(tt * (len(sp) - 1))); qq = sp[jj]; aa = seg_ang(sp, jj) + rnd.choice((-1, 1)) * math.radians(rnd.uniform(10, 40))
                rach, re = path(qq[0], qq[1], aa, L * rnd.uniform(3.2, 4.0), rnd.uniform(-0.4, 0.4), 8)
                g[1].append((rach, 1.0 * SS))
                npair = rnd.randint(4, 5)
                for p in range(npair):
                    t2 = 0.18 + 0.74 * p / max(1, npair - 1); i2 = min(len(rach) - 2, int(round(t2 * (len(rach) - 1)))); q2 = rach[i2]; s2 = seg_ang(rach, i2)
                    for sd in (-1, 1):
                        g[2].append((rnd.choice(leaves), q2[0], q2[1], s2 + sd * math.radians(rnd.uniform(50, 75)), L * rnd.uniform(0.85, 1.1), sd, 0.85, leafjit(rnd, sh), tiltv(rnd)))
                g[2].append((rnd.choice(leaves), rach[-1][0], rach[-1][1], re + rnd.uniform(-0.2, 0.2), L * rnd.uniform(0.95, 1.15), 1, 0.85, leafjit(rnd, sh), tiltv(rnd)))
        else:
            def along(sp, se, ln, tipn):
                n = max(3, int(ln / (L * P['spacing'])))
                for k in range(n):
                    tt = 0.15 + 0.82 * (k + rnd.uniform(0, 0.6)) / n
                    jj = min(len(sp) - 2, int(round(tt * (len(sp) - 1)))); qq = sp[jj]; aa = seg_ang(sp, jj)
                    for sd in ((1 if k % 2 else -1),) if rnd.random() > P.get('pair', 0.3) else (-1, 1):
                        g[2].append((rnd.choice(leaves), qq[0], qq[1], aa + sd * math.radians(rnd.uniform(*P['lang'])), L * rnd.uniform(0.75, 1.05) * (1.0 - 0.15 * tt), rnd.choice((-1, 1)), P.get('aspect', 1.0), leafjit(rnd, sh), tiltv(rnd)))
                # the shoot's tip: a rosette (oak) or the last two or three leaves
                for k in range(tipn):
                    g[2].append((rnd.choice(leaves), sp[-1][0], sp[-1][1], se + math.radians(rnd.uniform(-70, 70)), L * rnd.uniform(0.8, 1.1), rnd.choice((-1, 1)), P.get('aspect', 1.0), leafjit(rnd, sh), tiltv(rnd)))
            tipn = lambda: rnd.randint(4, 6) if P['habit'] == 'rosette' else rnd.randint(2, 3)
            along(sp, se, ln, tipn())
            # sub-shoots off the shoot, so the frond fills out to a leafy fan, not a fishbone
            for m in range(P.get('sub', 2)):
                tt = rnd.uniform(0.3, 0.75); jj = min(len(sp) - 2, int(round(tt * (len(sp) - 1)))); qq = sp[jj]
                sd = 1 if m % 2 else -1
                l2 = ln * rnd.uniform(0.38, 0.55)
                s2, e2 = path(qq[0], qq[1], seg_ang(sp, jj) + sd * math.radians(rnd.uniform(30, 55)), l2, rnd.uniform(-0.3, 0.3), 4)
                g[1].append((s2, 1.2 * SS)); along(s2, e2, l2, tipn())
        g.append(sh); groups.append(g)
    # leaves on the main axis between the shoots and its terminal bunch
    sh = shade_for(rnd, 0.6); g = [0.6, [], [], sh]
    if P['habit'] != 'pinnate':
        for k in range(int(len(main) * 0.8)):
            tt = 0.3 + 0.7 * k / (len(main) * 0.8); jj = min(len(main) - 2, int(round(tt * (len(main) - 1)))); qq = main[jj]
            g[2].append((rnd.choice(leaves), qq[0], qq[1], seg_ang(main, jj) + rnd.choice((-1, 1)) * math.radians(rnd.uniform(*P['lang'])), L * rnd.uniform(0.7, 0.95), rnd.choice((-1, 1)), P.get('aspect', 1.0), leafjit(rnd, sh), tiltv(rnd)))
    for k in range(rnd.randint(3, 5) if P['habit'] != 'pinnate' else 0):
        g[2].append((rnd.choice(leaves), main[-1][0], main[-1][1], aend + math.radians(rnd.uniform(-50, 50)), L * rnd.uniform(0.85, 1.1), rnd.choice((-1, 1)), P.get('aspect', 1.0), leafjit(rnd, sh), tiltv(rnd)))
    if P['habit'] == 'pinnate':
        rach, re = path(main[-1][0], main[-1][1], aend, L * 3.5, rnd.uniform(-0.3, 0.3), 8); g[1].append((rach, 1.0 * SS))
        for p in range(5):
            t2 = 0.18 + 0.74 * p / 4; i2 = min(len(rach) - 2, int(round(t2 * (len(rach) - 1)))); q2 = rach[i2]; s2 = seg_ang(rach, i2)
            for sd in (-1, 1): g[2].append((rnd.choice(leaves), q2[0], q2[1], s2 + sd * math.radians(rnd.uniform(50, 75)), L * rnd.uniform(0.85, 1.1), sd, 0.85, leafjit(rnd, sh), tiltv(rnd)))
    groups.append(g)
    for g in groups:
        if len(g) == 3: g.append(shade_for(rnd, g[0]))
    return groups, P['twig']

def conifer_frond(rnd, sprays, w, h, P):
    """Spruce: a woody axis with needle sprays set alternately along both sides, longest at the base
    (a feather). Pine: a bare twig with a few long needle shoots, crowded toward its end."""
    W, H = w * SS, h * SS
    base = (W / 2 + rnd.uniform(-0.03, 0.03) * W, H - 4 * SS)
    main, aend = path(base[0], base[1], -math.pi / 2 + rnd.uniform(-0.08, 0.08), H * P.get('len', 0.9), rnd.uniform(-0.25, 0.25), 14)
    groups = [[0.2, [(main, 3.0 * SS)], [], shade_for(rnd, 0.2)]]
    if P['habit'] == 'spruce':
        n = P['n']
        for k in range(n):
            t = 0.06 + 0.9 * k / (n - 1)
            j = min(len(main) - 2, int(round(t * (len(main) - 1)))); q = main[j]; a0 = seg_ang(main, j)
            for sd in (-1, 1):
                if rnd.random() < 0.06: continue
                dep = rnd.random(); sh = shade_for(rnd, dep)
                la = a0 + sd * math.radians(rnd.uniform(45, 68))
                ln = W * rnd.uniform(0.36, 0.46) * (1.0 - 0.55 * t)
                sp, se = path(q[0], q[1], la, ln, sd * rnd.uniform(-0.2, 0.25), 5)
                ops = []
                for kk in range(rnd.randint(4, 5)):
                    tt = 0.1 + 0.8 * kk / 4; jj = min(len(sp) - 2, int(round(tt * (len(sp) - 1)))); qq = sp[jj]
                    ops.append((rnd.choice(sprays), qq[0], qq[1], seg_ang(sp, jj) + rnd.choice((-1, 1)) * math.radians(rnd.uniform(15, 45)), ln * rnd.uniform(0.45, 0.65), rnd.choice((-1, 1)), 1.0, leafjit(rnd, sh), tiltv(rnd, 0.3)))
                ops.append((rnd.choice(sprays), sp[-2][0], sp[-2][1], se, ln * rnd.uniform(0.5, 0.7), 1, 1.0, leafjit(rnd, sh), tiltv(rnd, 0.3)))
                groups.append([dep, [(sp, 1.4 * SS)], ops, sh])
        sh = shade_for(rnd, 0.7)
        groups.append([0.7, [], [(rnd.choice(sprays), main[-3][0], main[-3][1], aend, W * 0.4, 1, 1.0, leafjit(rnd, sh), tiltv(rnd, 0.3))], sh])
    else:
        # pine: side twigs off the upper two thirds, each ending in a brush of needle shoots
        n = P['n']
        tips = [(main[-1], aend, 1.0)]
        for k in range(n):
            t = 0.35 + 0.55 * (k + rnd.uniform(0, 1)) / n
            j = min(len(main) - 2, int(round(t * (len(main) - 1)))); q = main[j]; a0 = seg_ang(main, j); sd = 1 if k % 2 else -1
            sp, se = path(q[0], q[1], a0 + sd * math.radians(rnd.uniform(30, 50)), W * rnd.uniform(0.22, 0.32), sd * -0.2, 4)
            groups.append([rnd.uniform(0, 0.5), [(sp, 1.8 * SS)], [], shade_for(rnd, 0.3)])
            tips.append((sp[-1], se, 0.8))
        for (tx, ty), ta, s in tips:
            dep = rnd.random(); sh = shade_for(rnd, dep); ops = []
            for kk in range(rnd.randint(5, 7)):
                la = ta + math.radians(rnd.uniform(-75, 75)); off = rnd.uniform(0, 0.25) * W * 0.3
                ops.append((rnd.choice(sprays), tx - math.cos(la) * off, ty - math.sin(la) * off, la, W * s * rnd.uniform(0.28, 0.38), rnd.choice((-1, 1)), 1.0, leafjit(rnd, sh), tiltv(rnd, 0.3)))
            groups.append([dep, [], ops, sh])
    return groups, P['twig']

def frond_cell(fn, src, w, h, seed, P):
    rnd = random.Random(seed)
    cv = Cell(w, h)
    groups, tcol = fn(rnd, src, w, h, P)
    groups.sort(key=lambda g: g[0])
    # fit: the whole frond scaled about its stem end until every leaf stays inside the cell (a leaf cut
    # square by the cell's edge shows as a straight line in the crown)
    Wc, Hc = w * SS, h * SS; bx, by = groups[0][1][0][0][0] if groups[0][1] else (Wc / 2, Hc)
    ex, ey = 1.0, 1.0
    for dep, twigs, ops, sh in groups:
        for pts, _ in twigs:
            for x, y in pts: ex = max(ex, abs(x - bx) / (Wc / 2 - 8 * SS)); ey = max(ey, (by - y) / (Hc - 12 * SS))
        for o in ops:
            r = o[4] * 0.85
            ex = max(ex, (abs(o[1] - bx) + r) / (Wc / 2 - 8 * SS)); ey = max(ey, (by - o[2] + r) / (Hc - 12 * SS))
    k = 1.0 / max(ex, ey)
    if k < 1.0:
        sx = lambda x: bx + (x - bx) * k; sy = lambda y: by + (y - by) * k
        groups = [[dep, [([(sx(x), sy(y)) for x, y in pts], wd) for pts, wd in twigs], [(o[0], sx(o[1]), sy(o[2]), o[3], o[4] * k) + tuple(o[5:]) for o in ops], sh] for dep, twigs, ops, sh in groups]
    print(f'  fit {k:.2f}', flush=True)
    for dep, twigs, ops, sh in groups:
        paint_group(cv, twigs, ops, sh, tcol)
        PROG['done'] += 1; progress()
    P_ = cv2.resize(cv.P, (w, h), interpolation=cv2.INTER_AREA); N_ = cv2.resize(cv.N, (w, h), interpolation=cv2.INTER_AREA)
    a = P_[..., 3]
    rgb = P_[..., :3] / np.maximum(a, 1e-5)[..., None]
    nv = N_[..., :3]; nv = nv / (np.linalg.norm(nv, axis=-1, keepdims=True) + 1e-6)
    th = N_[..., 3] / np.maximum(a, 1e-5)
    # (a narrow fade at the cell's border only, so no leaf is cut square by its edge)
    yy, xx = np.mgrid[0:h, 0:w]
    e = np.minimum(np.minimum(xx, w - 1 - xx), np.minimum(yy, h - 1 - yy)).astype(np.float32)
    a = a * np.clip(e / 10.0, 0, 1)
    return rgb * 255, a * 255, nv, th * 255

FR = [
    # name, painter, source, x, y, seed, params (leaf length in final px)
    ('oak', broad_frond, oak, 0, 0, 61, {'leaf': 74, 'shoots': 10, 'angle': (35, 62), 'spacing': 0.42, 'lang': (35, 75), 'habit': 'rosette', 'twig': (0.29, 0.25, 0.2)}),
    ('beech', broad_frond, beech, 512, 0, 62, {'leaf': 66, 'shoots': 13, 'angle': (40, 70), 'spacing': 0.34, 'lang': (40, 70), 'habit': 'alt', 'twig': (0.30, 0.26, 0.21)}),
    ('ash', broad_frond, ashl, 1024, 0, 63, {'leaf': 52, 'shoots': 9, 'angle': (30, 55), 'spacing': 0.5, 'lang': (40, 70), 'habit': 'pinnate', 'twig': (0.30, 0.31, 0.24), 'reach': 0.8}),
    ('lime', broad_frond, lime, 1536, 0, 64, {'leaf': 78, 'shoots': 10, 'angle': (40, 68), 'spacing': 0.4, 'lang': (35, 70), 'habit': 'alt', 'twig': (0.28, 0.24, 0.19)}),
    ('spruce', conifer_frond, fir, 0, 1024, 65, {'n': 17, 'habit': 'spruce', 'twig': (0.27, 0.21, 0.15)}),
    ('pine', conifer_frond, pine, 512, 1024, 66, {'n': 6, 'len': 0.66, 'habit': 'pine', 'twig': (0.33, 0.25, 0.18)}),
]
ONLY6 = [a for a in sys.argv[1:] if a in [f[0] for f in FR]]
if ONLY6: FR = [f for f in FR if f[0] in ONLY6]
PROG['total'] = len(FR) * 20
out = np.zeros((W, W, 4), np.float32)
nrm = np.zeros((W, W, 4), np.float32); nrm[..., 0] = 128; nrm[..., 1] = 128; nrm[..., 2] = 255
for name, fn, src, x, y, seed, P in FR:
    rgb, a, nv, th = frond_cell(fn, src, 512, 1024, seed, P)
    out[y:y + 1024, x:x + 512, :3] = rgb; out[y:y + 1024, x:x + 512, 3] = a
    nrm[y:y + 1024, x:x + 512, :3] = (nv * 0.5 + 0.5) * 255; nrm[y:y + 1024, x:x + 512, 3] = th
    al = a / 255; m = (rgb * al[..., None]).sum((0, 1)) / max(1e-5, al.sum())
    out[y:y + 1024, x:x + 512, :3] *= np.asarray(TGT[name]) / np.maximum(m, 1)
    print(f'  {name}: cover {al.mean():.3f}', flush=True)
progress(True)

# ---------------------------------------------------------------- bark strips (256 x 1024)
def bark(cpath, npath, x, lum, crop=0.5):
    im = Image.open(cpath).convert('RGB'); w0, h0 = im.size
    im = im.crop((0, 0, int(w0 * crop), h0)).resize((256, 1024), Image.LANCZOS)
    a = np.asarray(im).astype(np.float32); a *= lum / a.mean()
    out[1024:, x:x + 256, :3] = a; out[1024:, x:x + 256, 3] = 255
    nb = Image.open(npath).convert('RGB'); nb = nb.crop((0, 0, int(nb.size[0] * crop), nb.size[1])).resize((256, 1024), Image.LANCZOS)
    nb = np.asarray(nb).astype(np.float32) / 255 * 2 - 1
    nb /= np.linalg.norm(nb, axis=-1, keepdims=True) + 1e-6
    nrm[1024:, x:x + 256, :3] = (nb * 0.5 + 0.5) * 255; nrm[1024:, x:x + 256, 3] = 0
EZ = 'node_modules/@dgreenheck/ez-tree/src/lib/assets/bark/'
bark(f'{D}Bark001/Bark001_2K-JPG_Color.jpg', f'{D}Bark001/Bark001_2K-JPG_NormalGL.jpg', 1024, 81)   # oak: grey, deeply fissured
bark(f'{D2}Bark009/Bark009_2K-JPG_Color.jpg', f'{D2}Bark009/Bark009_2K-JPG_NormalGL.jpg', 1280, 120) # plane / birch: pale, patchy
bark(EZ + 'pine_color_1k.jpg', EZ + 'pine_normal_1k.jpg', 1536, 80, 0.25)                            # pine: red-brown plates
bark(f'{D2}Bark004/Bark004_2K-JPG_Color.jpg', f'{D2}Bark004/Bark004_2K-JPG_NormalGL.jpg', 1792, 98)  # beech / ash: smooth grey

# ---------------------------------------------------------------- bleed colour into clear texels (atlas5's)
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
nr = nrm.copy(); known = al > 8
for s in (1, 2):
    acc = np.zeros_like(nr); n = np.zeros(al.shape, np.float32)
    for dx, dy in ((s, 0), (-s, 0), (0, s), (0, -s)):
        m = np.roll(known, (dy, dx), (0, 1)); c = np.roll(nr, (dy, dx), (0, 1))
        acc += c * m[..., None]; n += m
    fill = (~known) & (n > 0)
    nr[fill] = acc[fill] / n[fill][:, None]; known = known | fill
nr[~known] = (128, 128, 255, 0)

OUT = 'scratch/fast6_' if FAST else 'out/'
im = Image.fromarray(np.clip(out + 0.5, 0, 255).astype(np.uint8), 'RGBA')
im.save(OUT + f'eztrees{TAG}.webp', quality=88, method=6); im.save(OUT + f'eztrees{TAG}_atlas.png')
nim = Image.fromarray(np.clip(nr + 0.5, 0, 255).astype(np.uint8), 'RGBA')
nim.save(OUT + f'eztrees{TAG}_n.png'); nim.save(OUT + f'eztrees{TAG}_n.webp', quality=95, method=6)
# a look sheet on sky blue
bg = Image.new('RGBA', im.size, (150, 180, 220, 255)); bg.alpha_composite(im); bg.convert('RGB').resize((1024, 1024)).save(OUT + f'eztrees{TAG}_look.jpg', quality=85)
print('webp', os.path.getsize(OUT + f'eztrees{TAG}.webp') // 1024, 'KB, normal webp', os.path.getsize(OUT + f'eztrees{TAG}_n.webp') // 1024, 'KB')
print(f'done in {time.time() - T0:.1f}s')
