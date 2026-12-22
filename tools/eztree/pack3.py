"""Pack a bake into the game: python pack3.py [BIN TAG] [ROOT]. Writes trees3.bin, trees3_c.webp, trees3_n.webp"""
import sys, shutil, os
from PIL import Image
tag = sys.argv[1] if len(sys.argv) > 1 else '20'; root = sys.argv[2] if len(sys.argv) > 2 else 'E:/f1/wt-treesA'
A = root + '/assets/'
shutil.copyfile(f'E:/f1/tools/eztree/out/trees{tag}.bin', A + 'trees3.bin')
Image.open('E:/f1/tools/eztree/out/t8_c.png').save(A + 'trees3_c.webp', quality=86, alpha_quality=90, method=6, exact=True)
Image.open('E:/f1/tools/eztree/out/t8_n.png').save(A + 'trees3_n.webp', quality=84, alpha_quality=60, method=6, exact=True)
print({f: os.path.getsize(A + f) // 1024 for f in ('trees3.bin', 'trees3_c.webp', 'trees3_n.webp')}, 'KB')
