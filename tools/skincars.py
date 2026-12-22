"""Photographs of every team's car for the menus: assets/ui/cars/<team>_<angle>.webp, see-through ground.

Taken by the game's own showroom (js/r3-showroom.js photo) in a running studio page (the studio's control
port as the first argument), drawn at twice the size and brought down, so edges are clean.

  python tools/skincars.py 8842 [--sheet out.jpg] [--teams vanta,ferro] [--angles side,front34]
"""
import argparse, base64, json, pathlib, urllib.request
import numpy as np
from PIL import Image

ROOT = pathlib.Path(__file__).resolve().parent.parent
OUT = ROOT / 'assets' / 'ui' / 'cars'
# The car stands at the origin with its nose along +x when ang is 0. Pictures are trimmed to the car and its shade,
# the same frame for every team, so cars line up when one picture replaces another.
#   side: nose to the right, long lens. front34 / rear34: the two poster views. front: head on. top: from above.
ANGLES = {
    'side':    dict(pos=[0.42, 1.05, 24], at=[0.42, 0.44, 0], fov=4.3, ang=0.0, w=1500, h=400, q=80),
    'front34': dict(pos=[6.9, 1.75, 7.6], at=[0.3, 0.38, 0.1], fov=18.6, ang=0.0, w=1640, h=760, q=78),
    'rear34':  dict(pos=[-7.2, 2.3, 7.4], at=[0.0, 0.40, 0.1], fov=17.6, ang=0.0, w=1240, h=600, q=76),
    'front':   dict(pos=[19, 1.25, 0], at=[0, 0.50, 0], fov=6.0, ang=0.0, w=960, h=440, q=78),
}

def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('port', type=int)
    ap.add_argument('--sheet'); ap.add_argument('--teams'); ap.add_argument('--angles'); ap.add_argument('--dry', action='store_true')
    a = ap.parse_args()
    def ev(js):
        b = json.dumps({'op': 'eval', 'js': js}).encode()
        r = json.loads(urllib.request.urlopen(urllib.request.Request(f'http://127.0.0.1:{a.port}/', b), timeout=300).read())
        if 'value' not in r: raise SystemExit(str(r)[:600])
        return r['value']
    teams = json.loads(ev('JSON.stringify(F1.Data.TEAMS.map(t => t.id))'))
    names = a.angles.split(',') if a.angles else list(ANGLES)
    OUT.mkdir(parents=True, exist_ok=True)
    pics, total = {}, 0
    for n in names:
        v = ANGLES[n]
        shots = {}
        for k, t in enumerate(teams):
            if a.teams and t not in a.teams.split(','): continue
            view = json.dumps({x: v[x] for x in ('pos', 'at', 'fov', 'ang')})
            b64 = ev(f"""(async () => {{ const T = F1.Data.TEAMS[{k}], W = {v['w'] * 2}, H = {v['h'] * 2};
              F1.R3Show.photo(T, 0, {view}, 64, 32); await new Promise(r => setTimeout(r, 120)); // (its shaders and pictures first)
              const px = F1.R3Show.photo(T, 0, {view}, W, H), c = new OffscreenCanvas(W, H);
              c.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(px.buffer), W, H), 0, 0);
              const b = new Uint8Array(await (await c.convertToBlob({{ type: 'image/png' }})).arrayBuffer());
              let s = ''; for (let i = 0; i < b.length; i += 32768) s += String.fromCharCode.apply(null, b.subarray(i, i + 32768)); return btoa(s); }})()""")
            import io
            im = Image.open(io.BytesIO(base64.b64decode(b64))).convert('RGBA')
            # (brought down with its colour weighted by its cover, so no dark rim)
            p = np.asarray(im, np.float32); p[..., :3] *= p[..., 3:] / 255
            ch = [Image.fromarray(p[..., i]).resize((v['w'], v['h']), Image.LANCZOS) for i in range(4)]
            q = np.stack([np.asarray(c) for c in ch], -1); al = np.clip(q[..., 3:], 0, 255)
            q[..., :3] = np.where(al > 0.5, q[..., :3] * 255 / np.maximum(al, 0.5), 0); q[..., 3:] = np.maximum(al - 4, 0) * 255 / 251 # (the shade's last faint edge goes, so no frame shows on a light page)
            shots[t] = Image.fromarray(np.clip(q + 0.5, 0, 255).astype(np.uint8), 'RGBA')
        # one frame for all: what every team's picture needs, plus a margin
        box = None
        for im in shots.values():
            m = im.getchannel('A').point(lambda x: 255 if x > 0 else 0).getbbox()
            box = m if box is None else (min(box[0], m[0]), min(box[1], m[1]), max(box[2], m[2]), max(box[3], m[3]))
        clip = [box[0] == 0, box[1] == 0, box[2] == v['w'], box[3] == v['h']]
        box = (max(0, box[0] - 8), max(0, box[1] - 8), min(v['w'], box[2] + 8), min(v['h'], box[3] + 8))
        size = 0
        for t, im in shots.items():
            im = im.crop(box); pics[t, n] = im
            if not a.dry:
                f = OUT / f'{t}_{n}.webp'; im.save(f, 'WEBP', quality=v['q'], alpha_quality=80, method=6); size += f.stat().st_size
        total += size
        print(n, 'frame', box[2] - box[0], 'x', box[3] - box[1], 'touches edge' if any(clip) else '', round(size / 1024), 'KB', flush=True)
    print('total', round(total / 1024), 'KB')
    if a.sheet:
        ts = [t for t in teams if any((t, n) in pics for n in names)]
        W = 2000; cw = W // len(names); rows = []
        for i, t in enumerate(ts):
            row = Image.new('RGB', (W, 260), (225, 226, 228) if i % 2 else (26, 28, 34))
            for j, n in enumerate(names):
                im = pics[t, n]; k = min((cw - 16) / im.width, 244 / im.height); im = im.resize((int(im.width * k), int(im.height * k)), Image.LANCZOS)
                row.paste(im, (j * cw + (cw - im.width) // 2, (260 - im.height) // 2), im)
            rows.append(row)
        s = Image.new('RGB', (W, 260 * len(rows)))
        for i, r in enumerate(rows): s.paste(r, (0, 260 * i))
        s.save(a.sheet, quality=90)

main()
