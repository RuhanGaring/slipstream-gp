"""Atlas touch-ups. The pine bark strip (x 1536..1792, lower half) toned from red-brown to grey-brown: under the game's
evening light its saturated red read as pink streaks on the conifers' trunks and limbs.
Usage: python barkfix.py IN_TAG OUT_TAG"""
import sys, numpy as np
from PIL import Image
a, b = sys.argv[1], sys.argv[2]
im = np.array(Image.open(f'out/eztrees{a}_atlas.png')).astype(np.float32)
s = im[1024:, 1536:1792, :3]
l = (s * [0.2126, 0.7152, 0.0722]).sum(-1, keepdims=True)
g = l + (s - l) * 0.35                       # (a third of its colour left)
g = g * [1.04, 1.0, 0.94]                    # (a little warm, not red)
g *= 58 / max(1, (g * [0.2126, 0.7152, 0.0722]).sum(-1).mean())
im[1024:, 1536:1792, :3] = g
# (the broadleaf fronds a shade darker: in the game at noon they read lighter and yellower than the
# live set and the Monza photos; the conifer sprays a touch)
im[:1024, :, :3] *= 0.86
im[1024:, :1024, :3] *= 0.95
out = Image.fromarray(np.clip(im + 0.5, 0, 255).astype(np.uint8), 'RGBA')
out.save(f'out/eztrees{b}_atlas.png'); out.save(f'out/eztrees{b}.webp', quality=88, method=6)
print('pine strip mean', g.reshape(-1, 3).mean(0).round(1))
