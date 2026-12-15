"""Swap in the road asphalt maps fitted to the real-circuit measurements (2026-12-15).
usage: python tools/asphalt_real.py PATH_TO_ktx.exe ALBEDO.png NORMAL.png ARM.png

The three maps come from E:/f1/real/study/asphalt/propose.py, which reshapes our own CC0 asphalt
photo (its grain per octave, its brightness spread, its colour cast, the normal map's tilt) to the
median of nine circuits' measured road textures; no pixel of those textures is in them.
Writes assets/asphalt.jpg (2048) and its JPEG fallback in js/assets/photos_core.js, encodes only
assets/ktx/asphalt.ktx2 (UASTC, as tools/ktx_prep.py does for the road) and sets its size in
js/assets/ktx_index.js; the normal and ARM maps go into js/assets/core.js at 512 (4 mm a texel over
the 2.12 m tile, the scale the normal's tilt was fitted at), as tools/asphalt_maps.py does.
"""
import sys, io, re, json, base64, pathlib, subprocess, tempfile
from PIL import Image
KTX, ALB, NRM, ARMF = sys.argv[1:5]
ROOT = pathlib.Path(__file__).resolve().parent.parent
JS = ROOT / 'js' / 'assets'; HEAD = 'Object.assign(A, '

def bundle(p):
    s = p.read_text(encoding='utf-8'); a = s.index(HEAD) + len(HEAD); b = s.rindex('); })')
    return s, a, b, json.loads(s[a:b])

alb = Image.open(ALB).convert('RGB')
assert alb.size == (2048, 2048), alb.size
alb.save(ROOT / 'assets' / 'asphalt.jpg', quality=90, optimize=True)
jpg = (ROOT / 'assets' / 'asphalt.jpg').read_bytes()
p = JS / 'photos_core.js'; s, a, b, d = bundle(p)
assert 'asphalt' in d
d['asphalt'] = 'data:image/jpeg;base64,' + base64.b64encode(jpg).decode()
p.write_text(s[:a] + json.dumps(d, separators=(', ', ': ')) + s[b:], encoding='utf-8')
print('asphalt.jpg', len(jpg) // 1024, 'KB')

with tempfile.TemporaryDirectory() as td:
    src = pathlib.Path(td) / 'asphalt.png'; alb.transpose(Image.FLIP_TOP_BOTTOM).save(src)
    dst = ROOT / 'assets' / 'ktx' / 'asphalt.ktx2'
    args = ['--format', 'R8G8B8_SRGB', '--assign-tf', 'srgb', '--encode', 'uastc', '--uastc-quality', '2', '--uastc-rdo', '--uastc-rdo-l', '1', '--zstd', '20']
    r = subprocess.run([KTX, 'create', '--generate-mipmap', '--threads', '4'] + args + [str(src), str(dst)], capture_output=True, text=True)
    if r.returncode: raise SystemExit(r.stderr or r.stdout)
    print('asphalt.ktx2', dst.stat().st_size // 1024, 'KB')
p = JS / 'ktx_index.js'; s = p.read_text(encoding='utf-8')
s2 = re.sub(r'"asphalt":\{"f":"assets/ktx/asphalt\.ktx2","w":\d+', '"asphalt":{"f":"assets/ktx/asphalt.ktx2","w":2048', s)
assert s2 != s or '"w":2048' in s; p.write_text(s2, encoding='utf-8')

p = JS / 'core.js'; s, a, b, d = bundle(p)
for key, f in (('asphalt_n', NRM), ('asphalt_arm', ARMF)):
    im = Image.open(f).convert('RGB').resize((512, 512), Image.LANCZOS)
    o = io.BytesIO(); im.save(o, 'PNG', optimize=True)
    d[key] = 'data:image/png;base64,' + base64.b64encode(o.getvalue()).decode(); print(key, len(o.getvalue()) // 1024, 'KB')
p.write_text(s[:a] + json.dumps(d, separators=(', ', ': ')) + s[b:], encoding='utf-8')
