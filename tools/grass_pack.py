"""Packs what tools/grass_sward.py rendered into the game's textures.
usage: python tools/grass_pack.py BAKE_DIR PATH_TO_ktx.exe [ground] [tufts]
  assets/ktx/grass.ktx2      2048, the sward from above, even light, the mean colour of the photo it replaces (so the F7 grass
                             colours keep their meaning)
  assets/ktx/grass_arm.ktx2  1024, the rank of each blade: 0 dries to straw first, 1 last (grey, one value)
  assets/ktx/grass_n.ktx2    1024, relief: the tufts' slopes and part of the blades' own
  assets/ktx/grass_tuft.ktx2 2048 x 512, eight tufts from the side: r brightness, g rank, b height along the blade, a coverage
                             (every mip keeps the first one's coverage, so far tufts do not thin out)
and the JPEG / PNG copies in js/assets/photos_core.js for a browser without KTX2, and js/assets/ktx_index.js."""
import sys, json, re, io, base64, subprocess, tempfile, pathlib, numpy as np
from PIL import Image
from scipy.ndimage import gaussian_filter, distance_transform_edt
B, KTX = pathlib.Path(sys.argv[1]), sys.argv[2]; WHAT = sys.argv[3:] or ['ground', 'tufts']
ROOT = pathlib.Path(__file__).resolve().parent.parent; OUT = ROOT / 'assets' / 'ktx'; JS = ROOT / 'js' / 'assets'
LW = np.array([0.2126, 0.7152, 0.0722]); OLD = np.array([0.05712, 0.10775, 0.01910])  # (linear mean of the photo before, ambientCG Grass001)
enc = lambda a: np.where(a <= 0.0031308, a * 12.92, 1.055 * np.power(np.maximum(a, 1e-9), 1 / 2.4) - 0.055)
u8 = lambda a: np.clip(np.round(a * 255), 0, 255).astype(np.uint8)
half = lambda a: (a[0::2, 0::2] + a[1::2, 0::2] + a[0::2, 1::2] + a[1::2, 1::2]) / 4
load = lambda n: np.load(B / f'{n}.npy').astype(np.float64)   # rows from the bottom up (v)
tmp = pathlib.Path(tempfile.mkdtemp()); fall = {}; index = {}
TF = {'srgb': ['--format', 'R8G8B8_SRGB', '--assign-tf', 'srgb'], 'lin': ['--format', 'R8G8B8_UNORM', '--assign-tf', 'linear'], 'rgba': ['--format', 'R8G8B8A8_UNORM', '--assign-tf', 'linear']}
def ktx(key, ims, tf, e):
    fs = []
    for k, im in enumerate(ims): f = tmp / f'{key}{k}.png'; im.save(f); fs.append(str(f))
    mip = ['--levels', str(len(ims))] if len(ims) > 1 else ['--generate-mipmap']
    r = subprocess.run([KTX, 'create'] + mip + TF[tf] + e + fs + [str(OUT / f'{key}.ktx2')], capture_output=True, text=True)
    if r.returncode: raise SystemExit(key + ': ' + (r.stderr or r.stdout)[-600:])
    index[key] = {'f': f'assets/ktx/{key}.ktx2', 'w': ims[0].width, 'srgb': tf == 'srgb'}; print(key, ims[0].size, (OUT / f'{key}.ktx2').stat().st_size // 1024, 'KB', flush=True)
def uri(im, kind, **k): b = io.BytesIO(); im.save(b, kind, **k); return f'data:image/{kind.lower()};base64,' + base64.b64encode(b.getvalue()).decode()
img = lambda a: Image.fromarray(u8(a))   # (a compressed texture's first row is v = 0: rows from the bottom up, as rendered)
flip = lambda im: im.transpose(Image.FLIP_TOP_BOTTOM)   # (an ordinary picture is turned over when it is uploaded)

if 'ground' in WHAT:
    c, d, n = load('ground_comb')[..., :3], load('ground_dat')[..., :3], load('ground_nrm')[..., :3]; S = c.shape[0]; m = S / 3.2
    l = c @ LW
    # nothing broader than half a metre, or the 3.2 m tile shows as a pattern across a field
    # (each colour by itself, so patches of one species do not repeat either: js/r3-shaders.js lawnTint grows those)
    for k in range(3): c[..., k] *= (c[..., k].mean() / gaussian_filter(c[..., k], 0.13 * m, mode='wrap')) ** 0.85
    c *= OLD / c.mean((0, 1)); l = c @ LW; print('ground luminance', l.mean(), 'contrast', l.std() / l.mean(), 'at 1 cm', half(half(half(l)))[:, :].std() / l.mean())
    c = np.minimum(c, 0.6)
    ktx('grass', [img(enc(c))], 'srgb', ['--encode', 'basis-lz', '--clevel', '4', '--qlevel', '235'])
    rank = np.clip(half(d[..., 0]), 0, 1); rank = rank - 0.9 * gaussian_filter(rank, 0.03 * m / 2, mode='wrap'); # (mixed blade by blade: tufts drying as one drew a pattern of patches)
    o = np.argsort(np.argsort(rank.ravel())).reshape(rank.shape) / rank.size
    ktx('grass_arm', [img(np.repeat(o[..., None], 3, 2))], 'lin', ['--encode', 'basis-lz', '--clevel', '4', '--qlevel', '200'])
    h = gaussian_filter(d[..., 2] * 0.08, 0.006 * m, mode='wrap')   # metres
    gx, gy = (np.roll(h, -2, 1) - np.roll(h, 2, 1)) * m / 4, (np.roll(h, -2, 0) - np.roll(h, 2, 0)) * m / 4
    n = n * np.sign(n[..., 2:3] + 1e-9); q = np.stack([-gx * 0.8 + n[..., 0] * 0.45, -gy * 0.8 + n[..., 1] * 0.45, np.ones_like(gx)], 2); q /= np.linalg.norm(q, axis=2, keepdims=True)
    q = half(q); q /= np.linalg.norm(q, axis=2, keepdims=True); q -= [q[..., 0].mean(), q[..., 1].mean(), 0]; print('normal tilt', np.degrees(np.arccos(np.clip(q[..., 2], -1, 1))).mean())
    ktx('grass_n', [img(q * 0.5 + 0.5)], 'lin', ['--encode', 'uastc', '--uastc-quality', '2', '--uastc-rdo', '--uastc-rdo-l', '4', '--zstd', '20'])
    sm = lambda a: flip(img(a)).resize((1024, 1024), Image.LANCZOS)
    fall['grass'] = uri(sm(enc(c)), 'JPEG', quality=82); fall['grass_arm'] = uri(sm(np.repeat(o[..., None], 3, 2)).resize((512, 512)), 'JPEG', quality=80); fall['grass_n'] = uri(sm(q * 0.5 + 0.5).resize((512, 512)), 'JPEG', quality=85)

if 'tufts' in WHAT:
    c, d = load('tufts_comb'), load('tufts_dat'); a = np.clip(c[..., 3], 0, 1); W = c.shape[1] // 2
    un = lambda v: v / np.maximum(a, 1e-3)[..., None]; l = un(c[..., :3]) @ LW; dat = np.clip(un(d[..., :3]), 0, 1)
    mean = (l * a).sum() / a.sum(); l = l / mean; print('tufts coverage', a.mean(), 'brightness spread', np.percentile(l[a > 0.9], [2, 25, 50, 75, 98]))
    v = np.stack([np.clip(l, 0, 2.5) / 2.5, dat[..., 0], dat[..., 1]], 2)
    # clear texels take the nearest blade's values (no dark fringe)
    i = distance_transform_edt(a < 0.5, return_distances=False, return_indices=True); v = v[i[0], i[1]]
    cat = lambda z: np.concatenate([z[:, W:], z[:, :W]], 0)   # bottom row of cells 4-7, top row 0-3
    v, a = cat(v), cat(a); ims = []; pv = v * a[..., None]; T = 0.45; CH_, CW_ = a.shape[0] // 2, a.shape[1] // 4
    cov0 = [[(a[r * CH_:(r + 1) * CH_, k * CW_:(k + 1) * CW_] > T).mean() for k in range(4)] for r in range(2)]
    pa, val = a.copy(), v.copy()
    while True:
        A_ = pa.copy(); hh, ww = pa.shape[0] // 2, pa.shape[1] // 4
        if ims and hh >= 1:
            for r in range(2):
                for k in range(4):
                    s = (slice(r * hh, (r + 1) * hh), slice(k * ww, (k + 1) * ww)); lo, hi = 0.2, 8
                    for _ in range(24):
                        md = (lo + hi) / 2
                        if (np.clip(pa[s] * md, 0, 1) > T).mean() < cov0[r][k]: lo = md
                        else: hi = md
                    A_[s] = np.clip(pa[s] * hi, 0, 1)
        ims.append(img(np.dstack([val, A_])))
        if pa.shape[0] == 4: break
        p2 = half(val * pa[..., None]); a2 = half(pa); val = np.where(a2[..., None] > 1e-3, p2 / np.maximum(a2, 1e-3)[..., None], half(val)); pa = a2
    ktx('grass_tuft', ims, 'rgba', ['--encode', 'uastc', '--uastc-quality', '2', '--uastc-rdo', '--uastc-rdo-l', '2', '--zstd', '20'])
    fall['grass_tuft'] = uri(flip(ims[0]).resize((1024, 256), Image.LANCZOS), 'PNG', optimize=True)

p = JS / 'photos_core.js'; s = p.read_text(encoding='utf-8')
for k, v in fall.items():
    pat = re.compile(r'"%s": "data:image/[^"]*"' % k)
    s = pat.sub(lambda _: f'"{k}": "{v}"', s) if pat.search(s) else s.replace('Object.assign(A, {', 'Object.assign(A, {' + f'"{k}": "{v}", ', 1)
p.write_text(s, encoding='utf-8'); print('photos_core.js', p.stat().st_size // 1024, 'KB')
p = JS / 'ktx_index.js'; s = p.read_text(encoding='utf-8'); a, b = s.index('AssetsK = ') + 10, s.index('; G.F1.AssetsKFallback'); ix = json.loads(s[a:b]); ix.update(index)
p.write_text(s[:a] + json.dumps(dict(sorted(ix.items())), separators=(',', ':')) + s[b:], encoding='utf-8')
