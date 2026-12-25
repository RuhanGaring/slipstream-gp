"""The leaf map that comes ready packed (assets/trees3_n.bc7z, js/bc7.js, js/r3-eztree.js) in a real browser: it holds what the packer
would have made; a browser fetches and keeps only the copy it uses; without the packed copy the picture is packed there, as before.
usage: python tools/packtest.py   (no graphics card needed)"""
import sys, json, hashlib, tempfile, pathlib, threading, functools, http.server, socketserver
from playwright.sync_api import sync_playwright
ROOT = pathlib.Path(__file__).resolve().parent.parent; bad = 0
PAGE = b"""<!doctype html><script src="/js/bc7.js"></script><script>
F1.Offline = { get: async p => (await fetch('/' + p)).blob() };
window.THREE = { Source: class { constructor(d) { this.data = d; } }, Texture: class { constructor() { this.userData = {}; } addEventListener() {} dispose() {} } };
Object.defineProperty(THREE.Texture.prototype, 'needsUpdate', { configurable: true, set() {} });
const all = () => new Promise(ok => { const q = indexedDB.open('slip_bc7', 1); q.onupgradeneeded = () => q.result.createObjectStore('tex'); q.onsuccess = () => { const r = q.result.transaction('tex').objectStore('tex').getAllKeys(); r.onsuccess = () => { q.result.close(); ok(r.result); }; }; });
</script>"""
TREES = (ROOT / 'js/r3-eztree.js').read_text(encoding='utf-8'); TREES = TREES[TREES.index("  const FILES = ['assets/trees3"):TREES.index('  let data = null, atlas')]
# the offline store with the real rule of the trees' files, over a small list of files
STORE = b"""<!doctype html><script src="/js/offline.js?v=1"></script><script src="/js/bc7.js"></script><script>
""" + TREES.encode() + b"""
const names = async () => (await (await caches.open('sgp-assets-v1')).keys()).map(r => new URL(r.url).pathname).filter(p => p.includes('trees3')).sort();
</script>"""
THREEJS = b'<!doctype html><script src="/js/vendor/three.min.js"></script><script src="/js/bc7.js"></script><script>F1.Offline = {};</script>'
LIST = json.dumps({'v': '2', 'files': [{'p': p, 's': (ROOT / p).stat().st_size, 'h': hashlib.sha1((ROOT / p).read_bytes()).hexdigest()[:12]} for p in ('assets/trees3.bin', 'assets/trees3_n.webp', 'assets/trees3_n.bc7z')]}).encode()
class Q(http.server.SimpleHTTPRequestHandler):
    extensions_map = {**http.server.SimpleHTTPRequestHandler.extensions_map, '.webp': 'image/webp'} # (as the game's server says: the reader goes by it)
    def log_message(self, *a): pass
    def do_GET(self):
        p = self.path.split('?')[0]; b = PAGE if p == '/packtest' else STORE if p == '/store' else THREEJS if p == '/three' else LIST if p == '/assets/manifest.json' else None
        if b is None: return super().do_GET()
        self.send_response(200); self.send_header('content-type', 'application/json' if b is LIST else 'text/html'); self.end_headers(); self.wfile.write(b)
srv = socketserver.ThreadingTCPServer(('127.0.0.1', 0), functools.partial(Q, directory=str(ROOT))); srv.daemon_threads = True; threading.Thread(target=srv.serve_forever, daemon=True).start()
def check(ok, what):
    global bad; bad += not ok; print('ok  ' if ok else 'FAIL', what, flush=True)
with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as D, sync_playwright() as p:
    C = p.chromium.launch_persistent_context(D, channel='chromium', headless=True, timeout=3600000, args=['--use-angle=swiftshader', '--enable-unsafe-swiftshader']); C.set_default_timeout(3600000); C.set_default_navigation_timeout(3600000)
    def page():
        g = C.new_page(); g.set_default_timeout(1200000); g.goto(f'http://127.0.0.1:{srv.server_address[1]}/packtest'); return g
    g = page(); check(g.evaluate('F1.BC7.supported()'), 'this browser takes BC7 textures'); g.close()
    # the pictures that come ready packed: 16 rows of blocks over the largest level, and every row of the level of 64
    for f, srgb in (('assets/trees3_n.webp', False),):
        g = page(); z = f.replace('.webp', '.bc7z'); r = g.evaluate("""async ([f, z, srgb]) => { const B = F1.BC7, t = new THREE.Texture(); await B.shipped(t, f, z); const b = await (await fetch('/' + f)).blob(), d = new ImageDecoder({ data: await b.arrayBuffer(), type: 'image/webp', colorSpaceConversion: 'none', premultiplyAlpha: 'none' }), { image } = await d.decode();
          let w = image.displayWidth, h = image.displayHeight, u = new Uint8Array(w * h * 4), rows = 0, wrong = 0; await image.copyTo(u, { format: 'RGBA' });
          for (const l of t.mipmaps) { if (l.width !== w || l.height !== h) return 'level sizes'; const step = w > 64 ? (l === t.mipmaps[0] ? h / 16 : h) : 4;
            for (let y = 0; y < h; y += step) { const n = ((w + 3) >> 2) * 16, o = new Uint8Array(n), at = (y >> 2) * n; B.encodeBC7(u.subarray(y * w * 4, Math.min(h, y + 4) * w * 4), w, Math.min(4, h - y), o, 0); rows++; if (o.some((v, k) => v !== l.data[at + k])) wrong++; }
            if (w > 1 || h > 1) u = B.halve(u, w, h, srgb); w = Math.max(1, w >> 1); h = Math.max(1, h >> 1); }
          return { rows, wrong, kept: (await all()).filter(k => k.startsWith(f)).length }; }""", [f, z, srgb])
        check(isinstance(r, dict) and r['wrong'] == 0 and r['kept'] == 0, f'{z} holds what the packer makes of the picture: {r}'); g.close()
    # where the ready packed leaf map cannot be used, the picture is packed here; its bytes are let go after the upload, and with the store
    # emptied meanwhile they are made again as a map of normals (a small picture stands in for it under its name)
    small = (ROOT / sorted((ROOT / 'js/assets/cars/tex').glob('*_128.webp'))[0].relative_to(ROOT)).read_bytes(); N = 'assets/trees3_n.webp'
    g = C.new_page(); g.route('**/' + N, lambda r: r.fulfill(body=small, content_type='image/webp')); g.goto(f'http://127.0.0.1:{srv.server_address[1]}/three'); r = g.evaluate("""async f => { delete window.DecompressionStream; const B = F1.BC7, asked = []; F1.Offline.get = async p => { asked.push(p); return (await fetch('/' + p)).blob(); };
      const till = async (k, c) => { const e = performance.now() + 1500000; while (!c()) { if (performance.now() > e) throw new Error('waited in vain: ' + k); await new Promise(r => setTimeout(r, 50)); } };
      const sum = async L => { let s = ''; for (const l of L) s += [...new Uint8Array(await crypto.subtle.digest('SHA-1', l.data))].join('.'); return s; };
      const R = new THREE.WebGLRenderer(), S = new THREE.Scene(), K = new THREE.PerspectiveCamera(), gl = R.getContext(); F1.R3 = { renderer: R }; K.position.z = 2; R.setSize(64, 64); const b = await (await fetch('/' + f)).blob(), t = new THREE.Texture(await createImageBitmap(b)); t.needsUpdate = true;
      S.add(new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.MeshBasicMaterial({ map: t }))); const px = () => { const p = new Uint8Array(4); R.render(S, K); gl.readPixels(32, 32, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, p); return [...p].join(); };
      const ships = B.ships(); px(); await B.upgrade(t, f, b, false); await till('packed', () => B.stats.swapped); const one = await sum(t.mipmaps), was = px(); px(); await till('bytes let go', () => B.mem.dropped); const gone = t.mipmaps.every(l => !l.data);
      await new Promise(r => setTimeout(r, 1500)); await new Promise((ok, no) => { const q = indexedDB.open('slip_bc7', 1); q.onsuccess = () => { const x = q.result.transaction('tex', 'readwrite'); x.objectStore('tex').clear(); x.oncomplete = () => { q.result.close(); ok(); }; x.onerror = no; }; }); const empty = !await B.cached(f);
      let two = null; const plain = t.version; t.needsUpdate = true; await till('made again', () => B.mem.restored); two = await sum(t.mipmaps); const now = px();
      const d = new ImageDecoder({ data: await b.arrayBuffer(), type: 'image/webp', colorSpaceConversion: 'none', premultiplyAlpha: 'none' }), { image } = await d.decode(), u = new Uint8Array(image.displayWidth * image.displayHeight * 4); await image.copyTo(u, { format: 'RGBA' });
      const as = async c => await sum(B.encodeAll(u, image.displayWidth, image.displayHeight, c)); return { ships, gone, empty, asked, reencoded: B.mem.reencoded, same: one === two, normals: two === await as(false), colour: two === await as(true), was, now, error: gl.getError() }; }""", N)
    check(not r['ships'] and r['gone'] and r['empty'] and r['asked'] == [N] and r['reencoded'] == 1 and r['same'] and r['normals'] and not r['colour'] and r['was'] == r['now'] and not r['error'], f'the leaf map without its ready packed copy, let go and the store emptied, is made again as it was: {r}'); g.close()
    # the offline store: one copy of the leaf map, the one this browser uses; a browser that had the other keeps no both
    URL = f'http://127.0.0.1:{srv.server_address[1]}/store'; RUN = 'async () => { const r = await F1.Offline.sync(); const e = await r.rest(); return [e.failed, await names()]; }'
    for q, want in (('?nobc7', 'webp'), ('', 'bc7z'), ('?nobc7', 'webp')):
        g = C.new_page(); g.goto(URL + q); r = g.evaluate(RUN); check(r == [0, ['/assets/trees3.bin', '/assets/trees3_n.' + want]], f"offline store {'without' if q else 'with'} BC7: {r}")
        other = g.evaluate("p => F1.Offline.get(p).then(b => b.size)", 'assets/trees3_n.' + ('webp' if want == 'bc7z' else 'bc7z')); check(other > 1e6, 'the other copy can still be fetched from the site'); g.close()
    C.close()
print('all good' if not bad else f'{bad} FAILED'); sys.exit(bad > 0)
