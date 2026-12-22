"""Pictures of every menu screen and every state of the HUD, for one look of the interface (js/skins.js), at four
screen sizes, with a report of what is wrong on them: text cut off, text on text, contrast, drawn-with-letters icons.

  python tools/skinshot.py                      the game's own look
  python tools/skinshot.py --skin tag           a skin
  python tools/skinshot.py --skin tag --only team,hud:race --sizes desktop
  python tools/skinshot.py --rev HEAD~3 --out D            the code of another commit (its js, css and index.html)
  python tools/skinshot.py --compare A B        differences between two folders of pictures

No graphics card is used: the pages run without WebGL (so no 3D car or circuit behind the menus; a clean frame of a
race stands behind the HUD). Pages run side by side, --jobs at a time (default: 6).
Pictures and report.txt / report.json go to --out (default: E:/f1/env/look/skins/<skin>).
"""
import argparse, asyncio, http.server, io, json, os, pathlib, re, subprocess, tarfile, threading, time
from urllib.parse import urlsplit, unquote

ROOT = pathlib.Path(__file__).resolve().parent.parent
BACK = pathlib.Path(os.environ.get('SKIN_BACKDROPS', 'E:/f1/env/look/hud'))
SIZES = {  # width, height, device pixel ratio, touch
    'desktop':   (1920, 1080, 1, False),
    'laptop':    (1366, 768, 1, False),
    'landscape': (844, 390, 2, True),
    'portrait':  (390, 844, 2, True),
}
INIT = """
(() => { const g = HTMLCanvasElement.prototype.getContext;
  HTMLCanvasElement.prototype.getContext = function (k, ...a) { return /webgl/.test(k) ? null : g.call(this, k, ...a); };
  let s = 12345; Math.random = () => ((s = (s * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
  const D = Date, T0 = D.UTC(2026, 11, 23, 12); window.Date = class extends D { constructor(...a) { if (a.length) super(...a); else super(T0); } static now() { return T0; } };
  const raf = window.requestAnimationFrame; window.requestAnimationFrame = f => (window.__hold && f.name === 'frame' ? 0 : raf.call(window, f));
})();"""


def serve(rev):
    """The game from this folder (or its code from a commit), with the page side of the test put in before game.js."""
    kept = {}
    if rev:
        t = subprocess.run(['git', '-C', str(ROOT), 'archive', rev, 'js', 'css', 'index.html'], capture_output=True, check=True).stdout
        with tarfile.open(fileobj=io.BytesIO(t)) as z: kept = {m.name: z.extractfile(m).read() for m in z if m.isfile()}
    class H(http.server.SimpleHTTPRequestHandler):
        protocol_version = 'HTTP/1.1'
        def log_message(self, *a): pass
        def do_GET(self):
            path = unquote(urlsplit(self.path).path).lstrip('/') or 'index.html'
            if path.startswith('__back/'): f = BACK / pathlib.Path(path).name; b = f.read_bytes() if f.exists() else None
            elif path == '__page.js': b = (ROOT / 'tools' / 'skinshot_page.js').read_bytes()
            elif rev and re.match(r'(js|css)/|index\.html$', path): b = kept.get(path)
            else:
                f = (ROOT / path).resolve()
                b = f.read_bytes() if ROOT in f.parents and f.is_file() else None
            if b is None: self.send_response(404); self.send_header('content-length', '0'); self.end_headers(); return
            if path == 'index.html': b = re.sub(rb'(<script src="js/game\.js)', rb'<script src="__page.js"></script>\n\1', b)
            self.send_response(200)
            self.send_header('content-type', self.guess_type(path)); self.send_header('content-length', str(len(b)))
            self.send_header('cache-control', 'max-age=600'); self.end_headers()
            try: self.wfile.write(b)
            except OSError: pass
    class Srv(http.server.ThreadingHTTPServer):
        daemon_threads = True; request_queue_size = 128
        def handle_error(self, *a): pass # (a page closed while its files were still on the way)
    s = Srv(('127.0.0.1', 0), H)
    threading.Thread(target=s.serve_forever, daemon=True).start()
    return s.server_address[1]


async def main(a):
    from playwright.async_api import async_playwright
    port = serve(a.rev)
    out = pathlib.Path(a.out or f'E:/f1/env/look/skins/{a.skin or "none"}'); out.mkdir(parents=True, exist_ok=True)
    url = f'http://127.0.0.1:{port}/index.html' + (f'?ui={a.skin}' if a.skin else '')
    t0 = time.time(); found, errors = [], []
    async with async_playwright() as pw:
        br = [await pw.chromium.launch(args=['--disable-gpu', '--force-color-profile=srgb', '--font-render-hinting=none', '--hide-scrollbars']) for _ in range(min(3, a.jobs))]
        async def page(size, k):
            w, h, d, touch = SIZES[size]
            cx = await br[k % len(br)].new_context(viewport={'width': w, 'height': h}, device_scale_factor=d, has_touch=touch, is_mobile=touch, service_workers='block')
            pg = await cx.new_page(); pg.set_default_timeout(90000)
            pg.on('pageerror', lambda e: errors.append(f'{size}: {e}'))
            pg.on('console', lambda m: errors.append(f'{size}: {m.text}') if m.type == 'error' and '404' not in m.text else None)
            await pg.add_init_script(INIT)
            await pg.goto(url, wait_until='load')
            try: on = await pg.evaluate('__T.boot()')
            except Exception as e: print('\n'.join(sorted(set(errors)))); raise
            if a.skin and on != a.skin: raise SystemExit(f'the page runs skin {on}, not {a.skin}')
            return pg
        async def work(size, names, k):
            async with gate:
                pg = await page(size, k)
                for n in names:
                    hud = n.startswith('hud:'); nm = n[4:] if hud else n
                    try: await pg.evaluate('([h, n]) => (h ? __T.hud(n) : __T.open(n))', [hud, nm])
                    except Exception as e: errors.append(f'{size} {n}: {str(e)[:300]}'); continue
                    f = out / f'{size}_{n.replace(":", "-")}.png'
                    await pg.screenshot(path=str(f), animations='disabled')
                    if a.check:
                        r = await pg.evaluate('__T.look()')
                        found.append(dict(size=size, name=n, **r))
                await pg.context.close()
        gate = asyncio.Semaphore(a.jobs)
        p0 = await page('laptop', 0)
        menus, huds = await p0.evaluate('[Object.keys(__T.screens), Object.keys(__T.huds)]')
        if a.cost:
            for _ in range(3): print('HUD, ms a frame:', json.dumps({k: round(v, 4) for k, v in (await p0.evaluate('__T.cost()')).items()}))
        await p0.context.close()
        if a.dom:
            pg, L = await page('desktop', 0), []
            for n in menus:
                await pg.evaluate('n => __T.open(n)', n); L.append(f'=== {n}\n' + await pg.evaluate('__T.outline()'))
            (out / 'dom.txt').write_text('\n\n'.join(L), encoding='utf-8'); print(out / 'dom.txt'); a.sizes = a.only = '-'
        names = menus + ['hud:' + x for x in huds]
        if a.only: names = [n for n in names if any(n == o or (o.endswith('*') and n.startswith(o[:-1])) for o in a.only.split(','))]
        if a.cost and not a.only: names = []
        jobs, k = [], 0
        for size in a.sizes.split(','):
            m, u = [n for n in names if not n.startswith('hud:')], [n for n in names if n.startswith('hud:')]
            for part in ([m[0::2], m[1::2]] if len(m) > 8 else [m]) + [u]:
                if part: jobs.append(work(size, part, k)); k += 1
        await asyncio.gather(*jobs)
        for b in br: await b.close()
    for e in sorted(set(errors)): print('ERROR', e)
    print(f'{len(names) * len(a.sizes.split(","))} pictures in {time.time() - t0:.0f} s, in {out}')


def compare(A, B):
    import numpy as np
    from PIL import Image
    A, B = pathlib.Path(A), pathlib.Path(B); same = 0; bad = []
    fa, fb = {f.name for f in A.glob('*.png')}, {f.name for f in B.glob('*.png')}
    for n in sorted(fa & fb):
        x, y = (np.asarray(Image.open(d / n).convert('RGB'), np.int16) for d in (A, B))
        if x.shape != y.shape: bad.append((n, 'size')); continue
        d = np.abs(x - y).max(-1)
        if d.max() == 0: same += 1; continue
        ys, xs = np.nonzero(d); bad.append((n, f'{(d > 0).sum()} pixels differ, most {d.max()}, inside {xs.min()},{ys.min()} to {xs.max()},{ys.max()}'))
    print(f'{same} pictures the same, {len(bad)} not'); [print(' ', *b) for b in bad]
    if fa ^ fb: print('only in one:', sorted(fa ^ fb))


ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
ap.add_argument('--skin'); ap.add_argument('--rev'); ap.add_argument('--out'); ap.add_argument('--only'); ap.add_argument('--sizes', default=','.join(SIZES)); ap.add_argument('--jobs', type=int, default=6)
ap.add_argument('--cost', action='store_true', help='also time the HUD'); ap.add_argument('--no-check', dest='check', action='store_false'); ap.add_argument('--compare', nargs=2)
ap.add_argument('--dom', action='store_true', help='write the outline of every screen\'s elements to OUT/dom.txt, and nothing else')
a = ap.parse_args()
if a.compare: compare(*a.compare)
else: asyncio.run(main(a))
