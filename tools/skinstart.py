"""How the game starts and changes its look, with a real service worker and offline copy: what a first visit downloads,
a theme picked and downloaded on a slow line, the same with no network, HUDs changed with no network, a site updated
meanwhile, and what stands when a file is missing. On a stamped copy of this folder, so nothing here is changed.

usage: python tools/skinstart.py [THEME] [ANOTHER]     (about two minutes, no GPU)
"""
import asyncio, http.server, io, json, os, pathlib, re, shutil, subprocess, sys, tempfile, threading, time
from urllib.parse import urlsplit, unquote
from playwright.async_api import async_playwright
from PIL import Image, ImageChops
ROOT = pathlib.Path(__file__).resolve().parent.parent
B, C = (sys.argv[1:] + ['studio', 'tag'][len(sys.argv) - 1:])[:2]; A = 'streak'; AH = 'orbit'   # (A: the default theme, AH: its HUD)
S = dict(log=[], down=False, bad={}, slow=None)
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
        try:
            b = body or b''
            if S['slow'] and re.search(S['slow'], p):   # (a slow line for these: about 400 KB a second each)
                for k in range(0, len(b), 20000): self.wfile.write(b[k:k + 20000]); time.sleep(.05)
            else: self.wfile.write(b)
        except OSError: pass


class Srv(http.server.ThreadingHTTPServer):
    daemon_threads = True; request_queue_size = 128
    def handle_error(self, *a): pass


INIT = "{ const g = HTMLCanvasElement.prototype.getContext; HTMLCanvasElement.prototype.getContext = function (k, ...a) { return /webgl/.test(k) ? null : g.call(this, k, ...a); }; }"
STATE = """() => ({ id: F1.Skin.id, hud: F1.Skin.hud, wanted: F1.Skin.wanted, saved: localStorage.slip_ui || null, savedHud: localStorage.slip_hud || null, attr: document.documentElement.dataset.ui || null, view: F1.HUD.view.build ? true : false,
  own: [...document.querySelectorAll('link[data-look=own]')].filter(l => !l.disabled && l.sheet).length, sheets: [...document.querySelectorAll('link[data-look=skin],link[data-look=hud]')].map(l => l.getAttribute('href').split('?')[0].replace(/^css.|.css$/g, '')).join(' '), box: !!document.getElementById('hud-skin') })"""
CACHED = "async () => (await (await caches.open('sgp-assets-v1')).keys()).map(r => new URL(r.url).pathname.slice(1))"
PICK = """k => { const L = []; return F1.Skin.fetchAnd(k, p => L.push(p)).then(r => ({ r, n: L.length, up: L.every((x, i) => !i || x >= L[i - 1]), end: L[L.length - 1] })); }"""
HUDS = ['orbit', 'streak', 'neon', 'tag', 'silver', 'studio']


def themes(L):
    """The themes whose own files (not their HUDs') are in a list, and the HUDs that are whole in it."""
    t = {m[1] for p in L if (m := re.match(r'(?:js|css)/skins/(\w+)\.', p) or re.match(r'assets/ui/(\w+)/', p))} - {'core', 'cars', 'themes', 'huds'}
    return sorted(t), [k for k in HUDS if f'js/huds/{k}.js' in L and f'css/huds/{k}.css' in L]


def same(a, b):
    d = ImageChops.difference(Image.open(io.BytesIO(a)).convert('RGB'), Image.open(io.BytesIO(b)).convert('RGB'))
    return max(e[1] for e in d.getextrema()) <= 8


async def main():
    copy(); fails = []
    srv = Srv(('127.0.0.1', 0), H); threading.Thread(target=srv.serve_forever, daemon=True).start(); url = f'http://127.0.0.1:{srv.server_address[1]}/index.html'
    def check(what, ok, more=''):
        print(('ok    ' if ok else 'WRONG ') + what, '' if ok and not more else more, flush=True)
        if not ok: fails.append(what)
    async with async_playwright() as pw:
        kw = dict(args=['--disable-gpu', '--hide-scrollbars'], viewport={'width': 1366, 'height': 768})
        async def start(c, whole=False, page='team'):
            pg = await c.new_page(); await pg.add_init_script(INIT); S['log'].clear()
            await pg.goto(url); await pg.wait_for_function('window.__game && window.__game.ready', timeout=120000)
            if whole: await pg.wait_for_function('F1.Offline.status().finished', timeout=120000)
            await pg.evaluate("p => F1.UI.go(p, { back: 'main' })", page); await pg.wait_for_timeout(1500)
            return pg, await pg.evaluate(STATE), await pg.screenshot(animations='disabled')
        c = await pw.chromium.launch_persistent_context(str(TMP / 'profile'), **kw)
        pg, st, on = await start(c, True); t, h = themes(await pg.evaluate(CACHED)); asked = themes(S['log'])[0]
        check(f'first visit: {A} menus and {AH} HUD, and nothing chosen in the storage', st['id'] == A and st['hud'] == AH and st['own'] == 0 and not st['saved'] and not st['savedHud'], st)
        check('first visit: every HUD downloaded, and of the themes only the default', h == HUDS and t == [A] and asked == [A], f'themes {t}, HUDs {h}')
        await pg.close(); S['down'] = True
        pg, st, off = await start(c); check('no network: the same picture', st['id'] == A and same(on, off))
        r = await pg.evaluate(PICK, B); st = await pg.evaluate(STATE); check(f'no network, {B} picked: it says so, and {A} stays', r['r'] == 'net' and st['id'] == A and not st['saved'], r)
        for k in HUDS[1:]:
            good = await pg.evaluate('k => F1.Skin.hudUse(k)', k); st = await pg.evaluate(STATE)
            check(f'no network, HUD {k} picked: it stands over {A}', good and st['hud'] == k and st['id'] == A and st['savedHud'] == k and st['box'], st if not good else '')
        await pg.close(); pg, st, _ = await start(c); check(f'no network, started again: the HUD {HUDS[-1]} still', st['id'] == A and st['hud'] == HUDS[-1], '')
        await pg.evaluate('F1.Skin.hudUse(null)'); st = await pg.evaluate(STATE); check('the HUD as the menus again', st['hud'] == AH and not st['savedHud']); await pg.close(); S['down'] = False
        # picked on the page itself, on a slow line
        S['slow'] = rf'(?:skins|ui)/{B}|fonts/ui'; pg, st, _ = await start(c, page='themes'); seen = []
        await pg.click(f'.th-ui .th-card[data-id={B}]')
        for _ in range(200):
            x = await pg.evaluate("k => { const c = document.querySelector('.th-ui .th-card[data-id=' + k + ']'); return [F1.Skin.id, c.className, c.querySelector('.th-st').textContent]; }", B)
            if 'busy' in x[1] and (not seen or seen[-1] != x[2]): seen.append(x[2])
            if x[0] == B: break
            await pg.wait_for_timeout(60)
        await pg.wait_for_timeout(700); st = await pg.evaluate(STATE); S['slow'] = None
        check(f'{B} picked on the page, slow line: the card counts up, then it stands, its HUD with it', st['id'] == B and st['hud'] == B and st['saved'] == B and len(seen) > 2, f'{seen[:3]} ... {seen[-1:]}, {len(seen)} steps')
        check('and the page is still the themes page, with that card in use', await pg.evaluate("k => F1.UI.UI.cur.id === 'themes' && document.querySelector('.scr.on .th-ui .use').dataset.id === k", B)); await pg.close()
        S['down'] = True; pg, st, _ = await start(c); check(f'then no network: {B} stands', st['id'] == B and st['hud'] == B and st['own'] == 0)
        r = await pg.evaluate(PICK, A); st = await pg.evaluate(STATE); check(f'no network, back to {A}: it stands at once', r['r'] == 'on' and st['id'] == A and not st['saved'], r)
        r = await pg.evaluate(PICK, B); check(f'no network, {B} again: it is kept', r['r'] == 'on' and (await pg.evaluate(STATE))['id'] == B, r); await pg.close(); S['down'] = False
        pg, st, _ = await start(c, True); t, h = themes(await pg.evaluate(CACHED)); check(f'the next start keeps {A} and {B}, and fetches nothing', t == sorted([A, B]) and h == HUDS and not [p for p in S['log'] if '/skins/' in p or '/huds/' in p], t)
        # the site gets a new build while the page is open
        m = json.loads((R / 'assets/manifest.json').read_text()); S['bad'] = {'assets/manifest.json': json.dumps({**m, 'v': '209901010000'}).encode()}
        r = await pg.evaluate(PICK, C); check(f'the site updated meanwhile, {C} picked: it asks for a restart', r['r'] == 'old' and (await pg.evaluate(STATE))['id'] == B, r); S['bad'] = {}; await pg.close(); await c.close()

        # a file missing or broken. (each its own browser; the bad files are of one theme only, so they do not meet)
        own = None; b = await pw.chromium.launch(args=kw['args'])
        async def case(name, bad, ui, hud, want):
            S['bad'] = bad; c = await b.new_context(viewport=kw['viewport'], service_workers='block')
            await c.add_init_script(f"if (!sessionStorage.x) {{ sessionStorage.x = 1; localStorage.setItem('slip_seen', 'true'); {f'localStorage.slip_ui = {json.dumps(ui)};' if ui else ''} {f'localStorage.slip_hud = {json.dumps(hud)};' if hud else ''} }}")
            pg, st, shot = await start(c); S['bad'] = {}
            good = [st['id'], st['hud']] == want and st['saved'] == ui and st['savedHud'] == hud and st['own'] == (0 if want[0] else 3) and st['box'] == bool(want[1])
            check(f'{name}: {want[0] or "the plain look"} with the HUD {want[1] or "of the plain look"}, the choice kept', good, '' if good else st); await c.close(); return shot
        js = f'js/skins/{B}.js'; hj = f'js/huds/{C}.js'; build = lambda k: f"F1.Skin.registerHud({{ id: '{k}', hud: {{ build() {{ null.x; }} }} }})".encode()
        for a in [(f"{B}'s css missing", {f'css/skins/{B}.css': 404}, B, None, [A, AH]), (f"{B}'s js missing, HUD {C} picked", {js: 404}, B, C, [A, C]), (f"{B}'s js with a mistake", {js: b'const x = ;'}, B, None, [A, AH]),
                  ('core.css missing', {'css/skins/core.css': 404}, B, None, [None, None]), (f"HUD {C}'s css missing", {f'css/huds/{C}.css': 404}, B, C, [B, A]), (f"HUD {C} failing to build", {hj: build(C)}, None, C, [A, A]),
                  ('no HUD to be had', {f'js/huds/{k}.js': 404 for k in HUDS}, None, None, [A, None]), ('the plain look asked for', {}, 'none', None, [None, None])]: await case(*a)
        await b.close()
    print(f'{len(fails)} wrong' if fails else 'all as it should be'); return len(fails)


try: code = asyncio.run(main())
finally: shutil.rmtree(TMP, ignore_errors=True)
sys.exit(1 if code else 0)
