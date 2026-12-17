"""Leaf normal map: the leaves' rims flattened. atlas5's normals bevel every leaf's edge hard, and in the
game that bevel shades as a dark outline round each leaf (cut paper). Usage: python soft_n.py IN_TAG OUT_TAG"""
import sys, numpy as np
from PIL import Image, ImageFilter
a, b = sys.argv[1], sys.argv[2]
n = np.array(Image.open(f'out/eztrees{a}_n.png')).astype(np.float32)
al = Image.open(f'out/eztrees{a}_atlas.png').split()[3]
m = Image.fromarray(((np.array(al) > 128) * 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(3))
w = np.array(m).astype(np.float32) / 255
w = np.clip((w - 0.5) / 0.45, 0, 1); w = w * w * (3 - 2 * w)
k = 0.3 + 0.7 * w
leaf = np.ones(k.shape, bool); leaf[1024:, 1024:] = False      # (the bark strips keep theirs)
xy = (n[..., :2] - 128) / 127
xy[leaf] *= k[leaf][:, None]
# (and every bevel held under a 25 degree turn: the rims between overlapping leaves outlined them too)
mag = np.sqrt((xy ** 2).sum(-1, keepdims=True)); xy = np.where(leaf[..., None], xy * np.minimum(1, 0.42 / np.maximum(mag, 1e-6)), xy)
z = np.sqrt(np.clip(1 - (xy ** 2).sum(-1), 0, 1))
n[..., :2] = xy * 127 + 128; n[..., 2] = np.where(leaf, z * 127 + 128, n[..., 2])
# (the leaf thickness, alpha: it fell to about half at every leaf's rim, so a leaf lit through from behind,
# as the track sees most of a crown's underside, glowed in its middle with a dark ring round it. Rims now
# let the light through as the blade does)
A = np.array(al).astype(np.float32) / 255
n[..., 3] = np.where(leaf & (A > 0.25), np.maximum(n[..., 3], 158), n[..., 3])
im = Image.fromarray(np.clip(n + 0.5, 0, 255).astype(np.uint8), 'RGBA')
im.save(f'out/eztrees{b}_n.png'); im.save(f'out/eztrees{b}_n.webp', quality=95, method=6)
print('wrote', f'out/eztrees{b}_n.webp')
