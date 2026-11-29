# python bake.py preview|export   (serves this folder, runs bake.html in GPU Chromium)
import sys, json, base64, gzip, struct, functools, threading, http.server, socketserver
from playwright.sync_api import sync_playwright
from specs import SPECS
class Q(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a): pass
    def end_headers(self): self.send_header('Cache-Control', 'no-store'); super().end_headers()
Q.extensions_map['.js'] = 'text/javascript'
srv = socketserver.ThreadingTCPServer(('127.0.0.1', 0), functools.partial(Q, directory='E:/f1/tools/eztree')); port = srv.server_address[1]
threading.Thread(target=srv.serve_forever, daemon=True).start()
mode = sys.argv[1] if len(sys.argv) > 1 else 'preview'
with sync_playwright() as p:
    b = p.chromium.launch(headless=True, args=['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'])
    pg = b.new_page(viewport={'width': 1600, 'height': 900}); pg.on('pageerror', lambda e: print('ERR', e)); pg.on('console', lambda m: print('C', m.text[:300]) if m.type == 'error' else None)
    pg.goto(f'http://127.0.0.1:{port}/bake.html'); pg.wait_for_function('window.ready', timeout=60000)
    if mode == 'preview':
        for tag, sel, md in [('broad', [s for s in SPECS if s['kind'] == 'broad'], 'full'), ('fir', [s for s in SPECS if s['kind'] == 'fir'], 'full'), ('broadmid', [s for s in SPECS if s['kind'] == 'broad'], 'mid'), ('broadfar', [s for s in SPECS if s['kind'] == 'broad'], 'far'), ('firmid', [s for s in SPECS if s['kind'] == 'fir'], 'mid'), ('close', [s for s in SPECS if s['kind'] == 'broad'][:1], 'close')]:
            d = pg.evaluate('([s, m]) => preview(s, m)', [sel, md]); open(f'E:/f1/tools/eztree/out/prev_{tag}.jpg', 'wb').write(base64.b64decode(d.split(',')[1]))
    out = pg.evaluate('s => bake(s)', SPECS)
    for r in out: print(r['name'], r['kind'], 'verts', r['nv'], 'tris', r['tris'], 'mid', r['midTris'], 'far', r['farTris'], 'aspect', round(r['aspect'], 2))
    if mode == 'export':
        # compact: positions float32; normals int8 and uvs uint16 (normalised); occlusion colour and
        # wind weight uint8 (normalised); indices uint16 (every model is under 65536 vertices)
        import numpy as np
        head, blobs, off = [], [], 0
        def put(e, k, arr):
            nonlocal_off[0]
            raw = arr.tobytes(); pad = (4 - len(raw) % 4) % 4; raw += b'\0' * pad
            e[k] = [off_[0], arr.size]; blobs.append(raw); off_[0] += len(raw)
        off_ = [0]; nonlocal_off = [0]
        for r in out:
            f = lambda k: np.frombuffer(base64.b64decode(r[k]), np.float32)
            g = lambda k: np.frombuffer(base64.b64decode(r[k]), np.uint32)
            e = {'name': r['name'], 'kind': r['kind'], 'nv': r['nv'], 'aspect': r['aspect']}
            assert r['nv'] < 65536
            put(e, 'p', f('p').astype(np.float32))
            put(e, 'n', np.clip(np.round(f('n') * 127), -127, 127).astype(np.int8))
            put(e, 'u', np.clip(np.round(f('u') * 65535), 0, 65535).astype(np.uint16))
            put(e, 'c', np.clip(np.round(f('c') * 255), 0, 255).astype(np.uint8))
            put(e, 'w', np.clip(np.round(f('w') / 1.5 * 255), 0, 255).astype(np.uint8))
            for k in ['i', 'mid', 'far']: put(e, k, g(k).astype(np.uint16))
            head.append(e)
        hj = json.dumps(head).encode(); pad = (4 - (len(hj) + 4) % 4) % 4; hj += b' ' * pad
        data = struct.pack('<I', len(hj)) + hj + b''.join(blobs)
        open('E:/f1/tools/eztree/out/eztrees.bin', 'wb').write(gzip.compress(data, 9))
        print('bin', len(data) // 1024, 'KB raw,', len(gzip.compress(data, 9)) // 1024, 'KB gz')
    b.close()
