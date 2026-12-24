# The showroom car pictures get the race picture's strength of colour. python grade.py SRC OUT GAIN SAT
import sys, glob, os, numpy as np
from PIL import Image
from concurrent.futures import ThreadPoolExecutor
SRC, OUT, GAIN, SAT = sys.argv[1], sys.argv[2], float(sys.argv[3]), float(sys.argv[4]); os.makedirs(OUT, exist_ok=True); W = np.array([.2126, .7152, .0722], np.float32)
def one(f):
    a = np.asarray(Image.open(f).convert('RGBA')).astype(np.float32) / 255; c, al = a[..., :3], a[..., 3:]
    lin = np.where(c <= .04045, c / 12.92, ((c + .055) / 1.055) ** 2.4); L = lin @ W
    # light: a curve on the brightness alone: black stays black, the middle rises, white rolls off
    x = L * GAIN; Y = x * (1 + x / 1.45) / (1 + x); Y = np.maximum(Y, L * .98); lin = lin * (Y / np.maximum(L, 1e-5))[..., None]
    # colour: away from grey, less for what is strong already, never past the screen's range at the same brightness
    mx, mn = lin.max(-1), lin.min(-1); s = (mx - mn) / np.maximum(mx, 1e-5); k = 1 + (SAT - 1) * np.clip(s / .12, 0, 1) * (1 - .15 * s)
    d = lin - Y[..., None]; r = np.where(d > 0, (1 - Y[..., None]) / np.maximum(d, 1e-6), Y[..., None] / np.maximum(-d, 1e-6)).min(-1); lin = np.clip(Y[..., None] + d * np.minimum(k, np.maximum(r, 1))[..., None], 0, 1)
    c = np.where(lin <= .0031308, lin * 12.92, 1.055 * lin ** (1 / 2.4) - .055); Image.fromarray((np.concatenate([c, al], -1) * 255 + .5).astype(np.uint8), 'RGBA').save(os.path.join(OUT, os.path.basename(f)), quality=86, method=6, alpha_quality=95)
if __name__ == '__main__':
    with ThreadPoolExecutor(6) as e: list(e.map(one, glob.glob(SRC + '/*.webp')))
