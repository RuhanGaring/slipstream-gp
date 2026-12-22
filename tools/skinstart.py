"""How the game starts with a skin saved: which files it asks for, the same with no network, a skin changed in the game,
and what stands when a file of the skin is missing. On a stamped copy of this folder, so nothing here is changed.

usage: python tools/skinstart.py [SKIN] [OTHER SKIN]     (about three minutes, no GPU)
"""
import asyncio, http.server, io, json, os, pathlib, re, shutil, subprocess, sys, tempfile, threading
from urllib.parse import urlsplit, unquote
from playwright.async_api import async_playwright
from PIL import Image, ImageChops
ROOT = pathlib.Path(__file__).resolve().parent.parent
A, B = (sys.argv[1:] + ['studio', 'tag'][len(sys.argv) - 1:])[:2]
S = dict(log=[], down=False, bad={})
TMP = pathlib.Path(tempfile.mkdtemp(prefix='skinstart_', dir=os.environ.get('SKINSTART_TMP') or ROOT.parent)); R = TMP / 'game'


def copy():
    # (the models and the 3D's textures stay out: the test has no 3D, and the offline copy is quicker without them)
    shutil.copytree(ROOT / 'js', R / 'js', ignore=lambda d, n: ['assets'] if pathlib.Path(d) == ROOT / 'js' else [])
    for d in ('css', 'assets/fonts', 'assets/ui'): shutil.copytree(ROOT / d, R / d)
    (R / 'tools').mkdir()
    for f in ('index.html', 'sw.js', 'tools/stamp.py'): shutil.copy(ROOT / f, R / f)
    print(subprocess.run([sys.executable, 'tools/stamp.py'], cwd=R, capture_output=True, text=True, check=True).stdout.strip())


class H(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a): pass
    def do_GET(self):
        p = unquote(urlsplit(self.path).path).lstrip('/') or 'index.html'
        if S['down']: self.connection.close(); return
        S['log'].append(p); b = S['bad'].get(p); f = R / p
        body = b if isinstance(b, bytes) else None if b == 404 or not f.is_file() else f.read_bytes()
        self.send_response(404 if body is None else 200)
        self.send_header('content-type', self.guess_type(p)); self.send_header('content-length', str(len(body or b''))); self.send_header('cache-control', 'max-age=0'); self.end_headers()
        try: self.wfile.write(body or b'')
        except OSError: pass


class Srv(http.server.ThreadingHTTPServer):
    daemon_threads = True; request_queue_size = 128
    def handle_error(self, *a): pass


INIT = "{ const g = HTMLCanvasElement.prototype.getContext; HTMLCanvasElement.prototype.getContext = function (k, ...a) { return /webgl/.test(k) ? null : g.call(this, k, ...a); }; }"
STATE = """() => ({ id: F1.Skin.id, wanted: F1.Skin.wanted, saved: localStorage.slip_ui || null, attr: document.documentElement.dataset.ui || null,
  own: [...document.querySelectorAll('link[data-look=own]')].filter(l => !l.disabled && l.sheet).length, sheets: [...document.querySelectorAll('link[data-look=skin]')].map(l => l.getAttribute('href').split('?')[0]) })"""
CACHED = "async () => (await (await caches.open('sgp-assets-v1')).keys()).map(r => new URL(r.url).pathname.slice(1))"


def mine(L):
    """The skins' own files in a list, the photographs as a number."""
    L = sorted({p for p in L if re.search(r'/skins/|assets/ui/|fonts/ui/', p)})
    return ', '.join(p.split('/', 1)[1] for p in L if '/cars/' not in p) + f' and {sum("/cars/" in p for p in L)} photographs' if L else 'none'


def same(a, b):
    d = ImageChops.difference(Image.open(io.BytesIO(a)).convert('RGB'), Image.open(io.BytesIO(b)).convert('RGB'))
    return max(e[1] for e in d.getextrema()) <= 8


async def main():
    copy(); fails = []
    srv = Srv(('127.0.0.1', 0), H); threading.Thread(target=srv.serve_forever, daemon=True).start(); url = f'http://127.0.0.1:{srv.server_address[1]}/index.html'
    def check(what, ok, more=''):
        print(('ok    ' if ok else 'WRONG ') + what, more, flush=True)
        if not ok: fails.append(what)
    async with async_playwright() as pw:
        kw = dict(args=['--disable-gpu', '--hide-scrollbars'], viewport={'width': 1366, 'height': 768})
        async def start(c, whole=False):
            pg = await c.new_page(); await pg.add_init_script(INIT); S['log'].clear()
            await pg.goto(url); await pg.wait_for_function('window.__game && window.__game.ready', timeout=120000)
            if whole: await pg.wait_for_function('F1.Offline.status().finished', timeout=120000)
            await pg.evaluate("F1.UI.go('team')"); await pg.wait_for_timeout(1500)
            return pg, await pg.evaluate(STATE), await pg.screenshot(animations='disabled')
        c = await pw.chromium.launch_persistent_context(str(TMP / 'profile'), **kw)
        pg, st, own = await start(c, True)
        check('first visit: the own look, and no file of any skin', st['id'] is None and mine(S['log']) == 'none' and mine(await pg.evaluate(CACHED)) == 'none')
        await pg.evaluate(f"localStorage.setItem('slip_ui', '{A}')"); await pg.close()
        pg, st, on = await start(c, True); got = mine(await pg.evaluate(CACHED))
        check(f'{A} saved, plain address: it stands, and only its files are fetched and kept', st['id'] == A and st['own'] == 0 and not re.search(rf'skins/(?!core|{A}\b)', mine(S['log']) + got), got); await pg.close()
        S['down'] = True; pg, st, off = await start(c)
        check('no network: the same picture', st['id'] == A and same(on, off))
        await pg.evaluate(f"F1.Skin.use('{B}')"); check(f'no network, {B} asked for: {A} stays', (await pg.evaluate(STATE))['id'] == A); await pg.close(); S['down'] = False
        pg, st, _ = await start(c); await pg.evaluate(f"async () => {{ await F1.Skin.use('{B}'); await F1.Offline.skin(); }}"); await pg.close()
        S['down'] = True; pg, st, _ = await start(c); check(f'changed to {B} in the game, then no network: {B} stands', st['id'] == B and st['own'] == 0); await pg.close(); S['down'] = False
        pg, st, _ = await start(c, True); got = mine(await pg.evaluate(CACHED)); check(f'the next start drops the files of {A}', A not in got, got); await pg.close(); await c.close()
        js = f'js/skins/{B}.js'
        for name, bad in {'its css missing': {f'css/skins/{B}.css': 404}, 'core.css missing': {'css/skins/core.css': 404}, 'its js missing': {js: 404}, 'its js with a mistake': {js: b'const x = ;'},
                          'its js failing before register': {js: b'null.x;'}, 'its HUD failing to build': {js: f"F1.Skin.register({{ id: '{B}', hud: {{ build() {{ null.x; }} }} }})".encode()}}.items():
            S['bad'] = bad; b = await pw.chromium.launch(args=kw['args']); c = await b.new_context(viewport=kw['viewport'], service_workers='block')
            await c.add_init_script(f"if (!sessionStorage.x) {{ sessionStorage.x = 1; localStorage.setItem('slip_seen', 'true'); localStorage.setItem('slip_ui', '{B}'); }}")
            pg, st, shot = await start(c); S['bad'] = {}
            check(f'{name}: the own look, whole, and {B} still chosen', st['id'] is None and st['attr'] is None and st['own'] == 3 and not st['sheets'] and st['saved'] == B and same(own, shot)); await b.close()
    print(f'{len(fails)} wrong' if fails else 'all as it should be'); return len(fails)


try: code = asyncio.run(main())
finally: shutil.rmtree(TMP, ignore_errors=True)
sys.exit(1 if code else 0)
