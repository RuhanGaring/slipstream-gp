"""Packs the facade cells (tools/city_cells.py) into the two texture arrays the game reads and lists them in
js/assets/ktx_index.js.   usage: python tools/city_ktx.py CELL_DIR PATH_TO_ktx.exe [colour size] [data size]
  assets/ktx/city_cells_c.ktx2  colour and mask   ETC1S, sRGB
  assets/ktx/city_cells_d.ktx2  normal, occlusion, surface   UASTC + Zstandard, linear
  assets/ktx/city_cells_l.ktx2  for the lite presets, 256 pixels: colour with the occlusion, a little of the relief's
                                light and the panes' sheen drawn in; the accent paint as red and blue without green
Rows run bottom up (a compressed texture cannot be flipped at upload), full mip chains."""
import sys, json, re, pathlib, subprocess, tempfile
from PIL import Image
SRC, KTX = pathlib.Path(sys.argv[1]), sys.argv[2]; CS = int(sys.argv[3]) if len(sys.argv) > 3 else 512; DS = int(sys.argv[4]) if len(sys.argv) > 4 else 256
ROOT = pathlib.Path(__file__).resolve().parent.parent; OUT = ROOT / 'assets' / 'ktx'; n = json.loads((SRC / 'index.json').read_text())['count']
def pack(kind, size, args, tf):
    with tempfile.TemporaryDirectory() as t:
        fs = []
        for i in range(n):
            im = Image.open(SRC / f'{i:02d}_{kind}.png').convert('RGBA'); f = im.size[0] // size
            # (each channel by itself: the alpha is a mask, not a transparency to weigh the colour by)
            im = Image.merge('RGBA', [c.reduce(f) if f > 1 else c for c in im.split()]).transpose(Image.FLIP_TOP_BOTTOM); p = pathlib.Path(t) / f'{i:02d}.png'; im.save(p); fs.append(str(p))
        o = OUT / f'city_cells_{kind}.ktx2'
        subprocess.run([KTX, 'create', '--format', 'R8G8B8A8_SRGB' if tf == 'srgb' else 'R8G8B8A8_UNORM', '--assign-tf', tf, '--layers', str(n), '--generate-mipmap', '--mipmap-wrap', 'wrap', *args, *fs, str(o)], check=True)
        print(o.name, size, o.stat().st_size)
def lite():
    import numpy as np
    dec = lambda a: np.where(a <= .04045, a / 12.92, ((a + .055) / 1.055) ** 2.4); enc = lambda a: np.where(a <= .0031308, a * 12.92, 1.055 * np.maximum(a, 1e-6) ** (1 / 2.4) - .055)
    ss = lambda a, b, x: (lambda t: t * t * (3 - 2 * t))(np.clip((x - a) / (b - a), 0, 1))
    for i in range(n):
        c, d = [np.asarray(Image.open(SRC / f'{i:02d}_{k}.png').convert('RGBA'), np.float32) / 255 for k in 'cd']; a = c[..., 3:]; v = dec(c[..., :3])
        up = (d[..., 1:2] * 2 - 1); v = v * (.3 + .7 * d[..., 2:3]) * np.clip(1 + .5 * up, .6, 1.4)
        if not 34 <= i < 40:
            # (a pane mirrors the sky above and the houses opposite below: a soft gradient, faint)
            y = 1 - (np.arange(v.shape[0]) + .5)[:, None, None] / v.shape[0]; g = 1 - ss(.3, .42, d[..., 3:]); sky = np.array([.085, .1, .12]) * (.35 + .9 * ss(.35, .85, y)); v = v * (1 - .35 * g) + sky * g
        w = ss(.62, .95, d[..., 3:]) * (0 if 34 <= i < 40 else 1); L = v.mean(-1, keepdims=True) * 1.3; v[..., 1:2] = np.maximum(v[..., 1:2], np.minimum(v[..., 0:1], v[..., 2:3]))
        o = np.concatenate([enc(np.clip(v * (1 - w) + np.concatenate([L, L * 0, L], -1) * w, 0, 1)), a], -1); Image.fromarray((o * 255 + .5).astype(np.uint8), 'RGBA').save(SRC / f'{i:02d}_l.png')
which = sys.argv[5] if len(sys.argv) > 5 else 'cdl'
if 'l' in which: lite(); pack('l', 256, ['--encode', 'uastc', '--uastc-quality', '3', '--uastc-rdo', '--uastc-rdo-l', '0.8', '--zstd', '19'], 'srgb')
if 'c' in which: pack('c', CS, ['--encode', 'basis-lz', '--clevel', '3', '--qlevel', '220'], 'srgb')
if 'd' in which: pack('d', DS, ['--encode', 'uastc', '--uastc-quality', '3', '--uastc-rdo', '--uastc-rdo-l', '0.6', '--zstd', '19'], 'linear')
ix = ROOT / 'js' / 'assets' / 'ktx_index.js'; s = ix.read_text(encoding='utf-8')
s = re.sub(r'"city_cells_[cdl]":\{[^}]*\},?', '', s).replace(',};', '};')
# (last in the list: the loader tries the first of the smallest files on its own before the rest)
s = s.replace('}; G.F1.AssetsKFallback', ',' + ','.join('"city_cells_%s":{"f":"assets/ktx/city_cells_%s.ktx2","w":%d,"srgb":%s,"array":%d}' % (k, k, z, b, n) for k, z, b in (('c', CS, 'true'), ('d', DS, 'false'), ('l', 256, 'true'))) + '}; G.F1.AssetsKFallback', 1)
ix.write_text(s, encoding='utf-8', newline='\r\n')
