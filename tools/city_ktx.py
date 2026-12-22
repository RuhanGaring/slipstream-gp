"""Packs the facade cells (tools/city_cells.py) into the two texture arrays the game reads and lists them in
js/assets/ktx_index.js.   usage: python tools/city_ktx.py CELL_DIR PATH_TO_ktx.exe [colour size] [data size]
  assets/ktx/city_cells_c.ktx2  colour and mask   ETC1S, sRGB
  assets/ktx/city_cells_d.ktx2  normal, occlusion, surface   UASTC + Zstandard, linear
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
pack('c', CS, ['--encode', 'basis-lz', '--clevel', '3', '--qlevel', '220'], 'srgb')
pack('d', DS, ['--encode', 'uastc', '--uastc-quality', '3', '--uastc-rdo', '--uastc-rdo-l', '0.6', '--zstd', '19'], 'linear')
ix = ROOT / 'js' / 'assets' / 'ktx_index.js'; s = ix.read_text(encoding='utf-8')
s = re.sub(r'"city_cells_[cd]":\{[^}]*\},?', '', s).replace(',};', '};')
# (last in the list: the loader tries the first of the smallest files on its own before the rest)
s = s.replace('}; G.F1.AssetsKFallback', ',' + ','.join('"city_cells_%s":{"f":"assets/ktx/city_cells_%s.ktx2","w":%d,"srgb":%s,"array":%d}' % (k, k, z, b, n) for k, z, b in (('c', CS, 'true'), ('d', DS, 'false'))) + '}; G.F1.AssetsKFallback', 1)
ix.write_text(s, encoding='utf-8', newline='\r\n')
