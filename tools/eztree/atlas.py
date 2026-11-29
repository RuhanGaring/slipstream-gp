# One 2048x2048 atlas for the game's trees: oak leaves (top left), ash leaves (top right), pine
# (bottom left), oak bark and pine bark (bottom right, 512 x 1024 each). Transparent pixels take the
# colour of the leaves beside them (no dark fringe when filtered). From EZ-Tree's assets (MIT; bark
# CC0 from Poly Haven and texturecan).
import numpy as np
from PIL import Image, ImageFilter
A = 'node_modules/@dgreenheck/ez-tree/src/lib/assets/'
W = 2048
out = np.zeros((W, W, 4), np.float32)
def leaf(name, x, y):
    im = np.asarray(Image.open(A + f'leaves/{name}_color.png').convert('RGBA').resize((1024, 1024), Image.LANCZOS)).astype(np.float32)
    out[y:y + 1024, x:x + 1024] = im
def bark(name, x):
    im = Image.open(A + f'bark/{name}_color_1k.jpg').convert('RGB').resize((512, 1024), Image.LANCZOS)
    a = np.asarray(im).astype(np.float32); out[1024:, x:x + 512, :3] = a; out[1024:, x:x + 512, 3] = 255
leaf('oak', 0, 0); leaf('ash', 1024, 0); leaf('pine', 0, 1024); bark('oak', 1024); bark('pine', 1536)
# bleed colour into the clear texels, 8 passes of a growing neighbourhood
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
Image.fromarray(np.clip(out, 0, 255).astype(np.uint8), 'RGBA').save('out/eztrees.webp', quality=88, method=6)
Image.fromarray(np.clip(out, 0, 255).astype(np.uint8), 'RGBA').save('out/eztrees_atlas.png')
import os; print('webp', os.path.getsize('out/eztrees.webp') // 1024, 'KB')
