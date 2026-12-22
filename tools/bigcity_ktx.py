"""Packs the big cities' cells and signs for the game and lists them in js/assets/ktx_index.js and assets/manifest.json.
usage: python tools/bigcity_ktx.py CELL_DIR SIGNS.png PATH_TO_ktx.exe [which: cdlsbt]
  bigcity_c  colour and mask, 512, ETC1S      bigcity_d  normal, occlusion, surface, 256, UASTC + Zstandard
  bigcity_l  the lite presets' one array, 256: colour with the occlusion and a little of the relief drawn in
  bigcity_signs  the sign atlas, 2048, ETC1S with alpha      bigcity_signs_bay  the bay's own (b: SIGNS_bay.png beside SIGNS.png)
  bigcity_street_dry  the colour sheet of the kit's street pieces with the desert city's words (t: street_dry.png beside SIGNS.png)
THREADS in the environment: how many threads the packer takes, 3 without it."""
import os, sys, json, re, pathlib, subprocess, tempfile, hashlib
import numpy as np
from PIL import Image
SRC, SIG, KTX = pathlib.Path(sys.argv[1]), sys.argv[2], sys.argv[3]; which = sys.argv[4] if len(sys.argv) > 4 else 'cdlsbt'
ROOT = pathlib.Path(__file__).resolve().parent.parent; OUT = ROOT / 'assets' / 'ktx'; ix = json.loads((SRC / 'index.json').read_text()); n = ix['count']; RAIL = range(ix['groups']['R'][0], sum(ix['groups']['R'])); SOFF = ix['groups']['T3'][0]
SIZE = {'c': 512, 'd': 256, 'l': 256, 'signs': 2048, 'signs_bay': 2048, 'street_dry': 1024}
def ktx(fs, o, args, tf, layers=0, ch='R8G8B8A8', wrap=None): subprocess.run([KTX, 'create', '--format', ch + ('_SRGB' if tf == 'srgb' else '_UNORM'), '--assign-tf', tf, *(['--layers', str(layers)] if layers else []), '--generate-mipmap', '--mipmap-wrap', wrap or ('wrap' if layers else 'clamp'), '--threads', os.environ.get('THREADS', '3'), *args, *fs, str(o)], check=True); print(o.name, o.stat().st_size, flush=True)
def pack(kind, args, tf):
    with tempfile.TemporaryDirectory() as t:
        fs = []
        for i in range(n):
            im = Image.open(SRC / f'{i:02d}_{kind}.png').convert('RGBA'); f = im.size[0] // SIZE[kind]
            im = Image.merge('RGBA', [c.reduce(f) if f > 1 else c for c in im.split()]).transpose(Image.FLIP_TOP_BOTTOM); p = pathlib.Path(t) / f'{i:02d}.png'; im.save(p); fs.append(str(p))
        ktx(fs, OUT / f'bigcity_{kind}.ktx2', args, tf, n)
def lite():
    dec = lambda a: np.where(a <= .04045, a / 12.92, ((a + .055) / 1.055) ** 2.4); enc = lambda a: np.where(a <= .0031308, a * 12.92, 1.055 * np.maximum(a, 1e-6) ** (1 / 2.4) - .055)
    for i in range(n):
        c, d = [np.asarray(Image.open(SRC / f'{i:02d}_{k}.png').convert('RGBA'), np.float32) / 255 for k in 'cd']; a = c[..., 3:]; v = dec(c[..., :3])
        if i != SOFF: v = v * (.3 + .7 * d[..., 2:3]) * np.clip(1 + .5 * (d[..., 1:2] * 2 - 1), .6, 1.4)
        if i not in RAIL:   # (glass and only glass is bluish: the lite shader knows a pane by it)
            g = np.clip((.4 - d[..., 3:]) / .1, 0, 1); L = v.mean(-1, keepdims=True); v = v * (1 - g) + g * np.concatenate([L * .82, L * .95, L * .95 + .03], -1); k = np.maximum(v[..., 2:3] - v[..., 0:1], 0) * (1 - g); v[..., 2:3] -= k * (1 - a)
        Image.fromarray((np.concatenate([enc(np.clip(v, 0, 1)), a], -1) * 255 + .5).astype(np.uint8), 'RGBA').save(SRC / f'{i:02d}_l.png')
U = lambda l: ['--encode', 'uastc', '--uastc-quality', '2', '--uastc-rdo', '--uastc-rdo-l', l, '--zstd', '19']
if 'l' in which: lite(); pack('l', U('1.0'), 'srgb')
if 'c' in which: pack('c', ['--encode', 'basis-lz', '--clevel', '2', '--qlevel', '220'], 'srgb')
if 'd' in which: pack('d', U('0.8'), 'linear')
for w, src, o in (('s', SIG, 'signs'), ('b', SIG.replace('.png', '_bay.png'), 'signs_bay')):
    if w not in which: continue
    with tempfile.TemporaryDirectory() as t: p = t + '/s.png'; Image.open(src).convert('RGBA').transpose(Image.FLIP_TOP_BOTTOM).save(p); ktx([p], OUT / f'bigcity_{o}.ktx2', ['--encode', 'basis-lz', '--clevel', '2', '--qlevel', '235'], 'srgb')
if 't' in which:   # (as the kit's own sheets are packed)
    with tempfile.TemporaryDirectory() as t: p = t + '/s.png'; Image.open(pathlib.Path(SIG).parent / 'street_dry.png').convert('RGB').transpose(Image.FLIP_TOP_BOTTOM).save(p); ktx([p], OUT / 'bigcity_street_dry.ktx2', ['--encode', 'basis-lz', '--clevel', '4', '--qlevel', '230'], 'srgb', 0, 'R8G8B8')
p = ROOT / 'js' / 'assets' / 'ktx_index.js'; s = p.read_bytes().decode('utf-8'); s = re.sub(r',?"bigcity_\w+":\{[^}]*\}', '', s)
add = ','.join('"bigcity_%s":{"f":"assets/ktx/bigcity_%s.ktx2","w":%d,"srgb":%s%s}' % (k, k, SIZE[k], b, ',"array":%d' % n if len(k) == 1 else '') for k, b in (('c', 'true'), ('d', 'false'), ('l', 'true'), ('signs', 'true'), ('signs_bay', 'true'), ('street_dry', 'true')))
assert s.count('}; G.F1.AssetsKFallback') == 1; s = s.replace('}; G.F1.AssetsKFallback', ',' + add + '}; G.F1.AssetsKFallback'); p.write_bytes(s.encode('utf-8'))
mp = ROOT / 'assets' / 'manifest.json'; raw = mp.read_text(encoding='utf-8'); man = json.loads(raw); by = {f['p']: f for f in man['files']}
for rel in ['js/r3-bigcity.js', 'js/assets/ktx_index.js'] + ['assets/ktx/bigcity_%s.ktx2' % k for k in ('c', 'd', 'l', 'signs', 'signs_bay', 'street_dry')]:
    if (ROOT / rel).exists(): b = (ROOT / rel).read_bytes(); by[rel] = {'p': rel, 's': len(b), 'h': hashlib.sha1(b).hexdigest()[:12]}
man['files'] = sorted(by.values(), key=lambda f: f['p']); mp.write_text(json.dumps(man, separators=(',', ':')) + ('\n' if raw.endswith('\n') else ''), encoding='utf-8', newline='')
