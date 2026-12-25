"""When a texture's packed copy (js/bc7.js) takes the place of the plain one, the plain one leaves the video memory at once,
with the real three.js, in a browser without a graphics card; nothing breaks when the context is lost meanwhile.
usage: python tools/swaptest.py [ROOT]"""
import sys, tempfile, pathlib, threading, functools, hashlib, http.server, socketserver
from playwright.sync_api import sync_playwright
ROOT = pathlib.Path(sys.argv[1] if len(sys.argv) > 1 else pathlib.Path(__file__).resolve().parent.parent); bad = 0
PAGE = b'<!doctype html><script src="/js/vendor/three.min.js"></script><script src="/js/bc7.js"></script>'
RUN = """async ([files, lose]) => { const P = WebGL2RenderingContext.prototype, live = new Set(), mk = P.createTexture, rm = P.deleteTexture;
  P.createTexture = function () { const t = mk.call(this); live.add(t); return t; }; P.deleteTexture = function (t) { live.delete(t); return rm.call(this, t); };
  const R = new THREE.WebGLRenderer(), S = new THREE.Scene(), K = new THREE.PerspectiveCamera(), gl = R.getContext(), px = new Uint8Array(4); K.position.z = 2; R.setSize(64, 64); const T = [], M = new THREE.MeshBasicMaterial({ transparent: true });
  S.add(new THREE.Mesh(new THREE.PlaneGeometry(2, 2), M)); const show = t => { M.map = t; M.needsUpdate = true; R.render(S, K); gl.readPixels(32, 32, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); return [...px]; };
  for (const f of files) { const b = await (await fetch('/' + f)).blob(), t = new THREE.Texture(await createImageBitmap(b, { imageOrientation: 'none', premultiplyAlpha: 'none', colorSpaceConversion: 'none' })); t.flipY = false; t.colorSpace = THREE.SRGBColorSpace; t.needsUpdate = true; T.push([t, f, b]); }
  const was = T.map(x => show(x[0])), before = live.size; if (lose) gl.getExtension('WEBGL_lose_context').loseContext();
  for (const [t, f, b] of T) await F1.BC7.upgrade(t, f, b, true); while (F1.BC7.stats.swapped + F1.BC7.stats.failed < T.length) await new Promise(r => setTimeout(r, 50));
  const now = T.map(x => show(x[0])); return { before, after: live.size, packed: T.filter(x => x[0].isCompressedTexture).length, failed: F1.BC7.stats.failed, error: lose ? 0 : gl.getError(), off: Math.max(...was.map((p, i) => Math.max(...p.map((v, k) => Math.abs(v - now[i][k]))))) }; }"""
class Q(http.server.SimpleHTTPRequestHandler):
    extensions_map = {**http.server.SimpleHTTPRequestHandler.extensions_map, '.webp': 'image/webp', '.js': 'text/javascript'}
    def log_message(self, *a): pass
    def do_GET(self):
        if self.path != '/swaptest': return super().do_GET()
        self.send_response(200); self.send_header('content-type', 'text/html'); self.end_headers(); self.wfile.write(PAGE)
srv = socketserver.ThreadingTCPServer(('127.0.0.1', 0), functools.partial(Q, directory=str(ROOT))); srv.daemon_threads = True; threading.Thread(target=srv.serve_forever, daemon=True).start()
def check(ok, what):
    global bad; bad += not ok; print('ok  ' if ok else 'FAIL', what, flush=True)
FILES = [p.relative_to(ROOT).as_posix() for n in (64, 128, 256) for p in sorted((ROOT / 'js/assets/cars/tex').glob(f'*_{n}.webp'))[:2]]
print('js/bc7.js', hashlib.sha1((ROOT / 'js/bc7.js').read_bytes()).hexdigest()[:12])
with sync_playwright() as p:
    for lose in (False, True):
        with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as D:
            C = p.chromium.launch_persistent_context(D, channel='chromium', headless=True, timeout=3600000, args=['--use-angle=swiftshader', '--enable-unsafe-swiftshader']); C.set_default_timeout(3600000); C.set_default_navigation_timeout(3600000); g = C.pages[0]; errs = []; g.on('pageerror', lambda e: errs.append(str(e)[:200]))
            g.goto(f'http://127.0.0.1:{srv.server_address[1]}/swaptest'); r = g.evaluate(RUN, [FILES, lose])
            if lose: check(r['packed'] == len(FILES) and not r['failed'] and not errs, f'a context lost while packing breaks nothing: {r} {errs}')
            else: check(r['packed'] == len(FILES) and r['after'] == r['before'] and not r['error'] and r['off'] <= 12 and not errs, f'{len(FILES)} textures packed, the plain ones let go, the picture stays: {r} {errs}')
            C.close()
print('all good' if not bad else f'{bad} FAILED'); sys.exit(bad > 0)
