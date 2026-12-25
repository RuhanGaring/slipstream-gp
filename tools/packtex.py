"""A texture that takes a browser too long to pack comes with the game ready packed: the very bytes js/bc7.js would make,
as assets/NAME.bc7z beside assets/NAME.webp. Run again after every new bake of the picture.
usage: python tools/packtex.py assets/trees3_n.webp linear|srgb      (some ten minutes, two processes)
The pixels are read by the browser, as the game reads them: another reader differs in the last bits."""
import sys, base64, gzip, subprocess, tempfile, pathlib, threading, functools, http.server, socketserver
import numpy as np
from playwright.sync_api import sync_playwright
ROOT = pathlib.Path(__file__).resolve().parent.parent
PIXELS = """async ([fn, f]) => { const w = new Worker(URL.createObjectURL(new Blob([fn + ' onmessage = async e => { const r = await pixels(e.data); postMessage(r, [r.buf.buffer]); }'])));
  const b = await (await fetch('/' + f)).blob(); window.R = await new Promise(ok => { w.onmessage = e => ok(e.data); w.postMessage(b); }); return [R.w, R.h]; }"""
PART = "([o, s]) => { const u = R.buf.subarray(o, o + s); let t = ''; for (let k = 0; k < u.length; k += 32768) t += String.fromCharCode(...u.subarray(k, k + 32768)); return btoa(t); }"
# (strips of 32 rows, every second one: what the other process does stays 0)
PACK = """const fs = require('fs'), [ROOT, RAW, W, H, S, P, OUT] = process.argv.slice(1), B = require(ROOT + '/js/bc7.js'), parts = [];
let cur = new Uint8Array(fs.readFileSync(RAW)), w = +W, h = +H;
for (;;) { const bw = (w + 3) >> 2, bh = (h + 3) >> 2, d = new Uint8Array(bw * bh * 16);
  for (let r = 0; r < bh; r += 8) if ((r / 8) % 2 === +P) { const a = r * 4, b = Math.min(h, a + 32); B.encodeBC7(cur.subarray(a * w * 4, b * w * 4), w, b - a, d, r * bw * 16); }
  parts.push(Buffer.from(d)); if (w === 1 && h === 1) break; cur = B.halve(cur, w, h, S === 'srgb'); w = Math.max(1, w >> 1); h = Math.max(1, h >> 1); }
fs.writeFileSync(OUT, Buffer.concat(parts));"""

def pixels(f):
    class Q(http.server.SimpleHTTPRequestHandler):
        extensions_map = {**http.server.SimpleHTTPRequestHandler.extensions_map, '.webp': 'image/webp'} # (as the game's server says: the reader goes by it)
        def log_message(self, *a): pass
    srv = socketserver.ThreadingTCPServer(('127.0.0.1', 0), functools.partial(Q, directory=str(ROOT))); srv.daemon_threads = True
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    src = (ROOT / 'js/bc7.js').read_text(encoding='utf-8'); fn = src[src.index('async function pixels(blob)'):src.index('// the share of the time')]
    with sync_playwright() as p:
        b = p.chromium.launch(channel='chromium', headless=True, args=['--disable-gpu']); pg = b.new_page(); pg.goto(f'http://127.0.0.1:{srv.server_address[1]}/js/bc7.js')
        w, h = pg.evaluate(PIXELS, [fn, f]); st = 3 << 20; raw = b''.join(base64.b64decode(pg.evaluate(PART, [o, st])) for o in range(0, w * h * 4, st)); b.close()
    assert len(raw) == w * h * 4
    return raw, w, h

def wrap(blocks, w, h, ver=2):
    # the first bytes of all blocks together, then all second ones: that packs smaller
    return gzip.compress(np.array([ver, w, h], '<u2').tobytes() + np.frombuffer(blocks, np.uint8).reshape(-1, 16).T.tobytes(), 9, mtime=0)

if __name__ == '__main__':
    f, kind = sys.argv[1:3]; raw, w, h = pixels(f)
    with tempfile.TemporaryDirectory() as t:
        t = pathlib.Path(t); (t / 'raw').write_bytes(raw)
        J = [subprocess.Popen(['node', '-e', PACK, str(ROOT), str(t / 'raw'), str(w), str(h), kind, str(p), str(t / f'o{p}')]) for p in (0, 1)]
        assert all(j.wait() == 0 for j in J)
        a = np.fromfile(t / 'o0', np.uint8) | np.fromfile(t / 'o1', np.uint8)
    out = (ROOT / f).with_suffix('.bc7z'); out.write_bytes(wrap(a.tobytes(), w, h)); print(out, w, h, len(a), 'bytes, gzipped', out.stat().st_size, '; the picture', (ROOT / f).stat().st_size)
