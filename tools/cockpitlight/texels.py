"""The cars' pictures in one JSON on the way to trace.js: { name: base64 of SIZE x SIZE sRGB and alpha bytes }.
usage: python texels.py FOLDER SIZE"""
import base64
import json
import pathlib
import sys

from PIL import Image

folder, size = pathlib.Path(sys.argv[1]), int(sys.argv[2])
small = {f.name: Image.open(f).convert('RGBA').resize((size, size), Image.BOX) for f in sorted(folder.glob('*.webp'))}
print(json.dumps({name: base64.b64encode(image.tobytes()).decode() for name, image in small.items()}))
