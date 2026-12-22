"""Draws the streak skin's pictures of light: python make_bg.py (numpy, Pillow). Nothing in them is photographed.

A long exposure: every light is a curve of one family, y = horizon + s * spread(x), so all of them converge on the
vanishing point. A trail's colour and width come from a one-dimensional profile over s, its life from slow noise along x.
  trails.webp  the room: trails, floor and their reflection
  hot.webp     the few hottest lines alone on nothing, which the skin moves
"""
import pathlib, sys
import numpy as np
from PIL import Image

OUT = pathlib.Path(__file__).parent
K = float(sys.argv[1]) if len(sys.argv) > 1 else 1.0          # a smaller scale for a quick look
W, H = int(2400 * K), int(1350 * K)
VX, HY = 0.655, 0.462   # the vanishing point, shares of the picture (behind the car)
rng = np.random.default_rng(25)


def noise1(n, cells, seed):
    r = np.random.default_rng(seed); g = r.random(cells + 3)
    x = np.linspace(0, cells, n); i = x.astype(int); f = x - i; f = f * f * (3 - 2 * f)
    return g[i] * (1 - f) + g[i + 1] * f


def spread(x):
    """How far the family has opened at x (0 to 1 across), as a share of the height."""
    d = np.abs(x - VX) * 16 / 9
    return 0.085 + 0.50 * np.sqrt(d * d + 0.05) ** 1.25 - 0.50 * 0.05 ** 0.625


def lines(n, seed, lo, hi, wmin, wmax, power):
    r = np.random.default_rng(seed)
    s = r.uniform(lo, hi, n); w = np.exp(r.uniform(np.log(wmin), np.log(wmax), n)); a = r.random(n) ** power
    return s, w, a


def build():
    y, x = np.mgrid[0:H, 0:W].astype(np.float32)
    x = x / W; y = y / H
    sp = spread(x[0])[None, :]
    s = (y - HY) / sp                       # the family: 0 the horizon, -1 and 1 its outer trails
    s = np.where(s > 0, s / 0.40, s)        # (the lower half opens less: it runs out along the floor, not through it)
    N = 6000; S = np.linspace(-2.6, 2.6, N)
    # ---- the profile over s ----
    env = np.exp(-np.abs(S / 1.02) ** 3.2)                       # where there are lights at all
    broad = np.zeros(N)
    for k, (c, a) in enumerate([(14, 0.5), (34, 0.33), (90, 0.22), (240, 0.12)]): broad += a * noise1(N, c, 40 + k)
    broad = np.clip((broad - 0.46) * 2.4, 0, None) ** 1.5 * env
    fine = np.zeros(N)
    for p, w, a in zip(*lines(210, 7, -1.05, 1.05, 0.0016, 0.012, 3.2)): fine += a * np.exp(-((S - p) / w) ** 2)
    fine *= env
    hotp = [(-0.62, .010, .8), (-0.335, .007, 1.0), (-0.12, .012, 1.0), (-0.055, .006, .7), (0.09, .010, 1.0), (0.30, .008, .75), (0.47, .013, .9), (0.74, .008, .55)]
    hot = np.zeros(N)
    for p, w, a in hotp: hot += a * np.exp(-((S - p) / w) ** 2)
    halo = np.zeros(N)
    for p, w, a in hotp: halo += a * np.exp(-np.abs((S - p) / (w * 5.5)) ** 1.4)
    look = lambda P: np.interp(s, S, P).astype(np.float32)
    B, F, HT, HL = look(broad), look(fine), look(hot), look(halo)
    # ---- life along x: each bundle fades in and out over its own length ----
    def along(cells, seed):
        rows = 48; r = np.random.default_rng(seed); g = r.random((rows, cells + 3))
        xi = np.linspace(0, cells, W); i = xi.astype(int); f = xi - i; f = f * f * (3 - 2 * f)
        tab = g[:, i] * (1 - f) + g[:, i + 1] * f                # rows by W
        v = np.clip((s + 1.3) / 2.6, 0, 0.9999) * (rows - 1); j = v.astype(int); q = v - j; q = q * q * (3 - 2 * q)
        c = np.broadcast_to(np.arange(W), s.shape)
        return tab[j, c] * (1 - q) + tab[j + 1, c] * q
    A1, A2 = along(5, 3), along(11, 4)
    d = np.abs(x - VX) * 16 / 9
    far = 0.30 + 0.70 * np.clip(d / 0.55, 0, 1) ** 0.8           # trails are longest, so brightest, near the camera
    left = 0.62 + 0.38 * np.clip((x - 0.34) / 0.30, 0, 1)        # quieter where the words stand
    # ---- colours (linear light) ----
    deep, rose, core = np.array([.150, .0045, .018]), np.array([.95, .026, .070]), np.array([1.0, .62, .60])
    img = np.zeros((H, W, 3), np.float32)
    img += np.array([.0035, .0012, .0021])
    img += (B * (0.45 + 0.75 * A1) * far * left)[..., None] * deep * 2.0
    img += (F * (0.15 + 1.1 * A2 * A1) * far * left)[..., None] * rose * 0.42
    hk = (0.22 + 1.0 * A2) * (0.25 + 0.75 * np.clip(d / 0.4, 0, 1)) * left
    img += (HL * hk)[..., None] * rose * 0.22
    hotpic = (HT * hk)[..., None]
    img += hotpic * (rose * 0.80 + core * 0.34)
    # the light at the vanishing point itself: far lamps, one on another
    g = np.exp(-(((x - VX) * 16 / 9) ** 2 / 0.085 + (y - HY) ** 2 / 0.0011)); img += g[..., None] * rose * 0.34
    # ---- the floor: from its far edge down, the room mirrored, drawn out and dimmer ----
    FY = 0.640
    img *= (1 - np.clip((y - FY + 0.03) / 0.05, 0, 1) ** 1.2 * 0.985)[..., None]
    src = np.clip((FY - (y - FY) * 1.05), 0, 1); iy = np.clip((src * H).astype(int), 0, H - 1)
    base = img.copy()
    k = int(150 * K); pad = np.pad(base, ((k, k), (0, 0), (0, 0)), 'edge'); cs = np.cumsum(np.concatenate([np.zeros((1, W, 3), np.float64), pad]), 0); soft = ((cs[2 * k + 1:] - cs[:-2 * k - 1]) / (2 * k + 1))[:H].astype(np.float32)
    k = int(30 * K); pad = np.pad(base, ((k, k), (0, 0), (0, 0)), 'edge'); cs = np.cumsum(np.concatenate([np.zeros((1, W, 3), np.float64), pad]), 0); mid = ((cs[2 * k + 1:] - cs[:-2 * k - 1]) / (2 * k + 1))[:H].astype(np.float32)
    c = np.broadcast_to(np.arange(W), iy.shape)
    t = np.clip((y - FY) / (1 - FY), 0, 1)
    refl = (mid[iy, c] * (1 - t)[..., None] + soft[iy, c] * t[..., None]) * (0.46 * (1 - t) ** 0.9 + 0.10)[..., None]
    fl = np.clip((y - FY + 0.02) / 0.05, 0, 1)
    img += refl * fl[..., None]
    # a pool of light where the car stands
    pool = np.exp(-(((x - 0.66) / 0.32) ** 2 + ((y - 0.84) / 0.12) ** 2)); img += (pool * fl)[..., None] * np.array([.024, .011, .015])
    # out of the light at the top and the corners
    img *= (1 - 0.72 * np.clip((0.16 - y) / 0.16, 0, 1) ** 1.2)[..., None]
    v = ((x - .5) * 1.0) ** 2 + ((y - .5) * 1.05) ** 2; img *= (1 - 0.75 * np.clip(v - 0.10, 0, 1) * 1.8)[..., None]
    return img, hotpic, hk, HT


def srgb(c): return np.where(c <= .0031308, c * 12.92, 1.055 * np.clip(c, 1e-9, None) ** (1 / 2.4) - .055)
def tone(c): return 1 - np.exp(-c * 1.25)


if __name__ == '__main__':
    img, hotpic, hk, HT = build()
    a = srgb(tone(img)) * 255 + rng.normal(0, 1.1, (H, W, 1))
    im = Image.fromarray(np.clip(a, 0, 255).astype(np.uint8)).resize((1920, 1080), Image.LANCZOS) if K >= 0.8 else Image.fromarray(np.clip(a, 0, 255).astype(np.uint8))
    im.save(OUT / 'trails.webp', quality=84, method=4)
    al = np.clip(HT * hk * 1.15, 0, 1); y = np.arange(H)[:, None] / H
    al = al * (1 - np.clip((y - .52) / .08, 0, 1)) * (1 - 0.8 * np.clip((0.12 - y) / 0.12, 0, 1))
    rgb = np.zeros((H, W, 4)); rgb[..., 0] = 255; rgb[..., 1] = 70 + 150 * al; rgb[..., 2] = 95 + 130 * al; rgb[..., 3] = al * 255
    Image.fromarray(rgb.astype(np.uint8), 'RGBA').resize((1280, 720), Image.LANCZOS).save(OUT / 'hot.webp', quality=70, alpha_quality=70, method=4)
    for f in ('trails.webp', 'hot.webp'): print(f, (OUT / f).stat().st_size)
