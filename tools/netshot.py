"""Pictures of the multiplayer screens (js/netui.js) in every theme and size, with stand-in rooms: no connection, no
graphics card, seconds a set. The tests on the pictures (text cut off, text on text, contrast) are tools/skinshot.py's.

  python tools/netshot.py --skins streak --only lobby --sizes desktop --out DIR
  python tools/netshot.py                         everything
  python tools/netshot.py --sheet DIR/x.jpg ...   the pictures of this run on one sheet as well
"""
import argparse, asyncio, json, os, pathlib, sys, time
sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
import skinshot as SS
SS.SIZES.update({'hd': (1280, 720, 1, False), 'wqhd': (2560, 1440, 1, False), 'small': (667, 375, 2, True), 'low': (780, 330, 2, True), 'mid': (740, 360, 2, True)})
SKINS = ['streak', 'neon', 'tag', 'silver', 'studio']
ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
ap.add_argument('--skins', default=','.join(SKINS)); ap.add_argument('--sizes', default='desktop'); ap.add_argument('--only'); ap.add_argument('--out', default='E:/f1/env/mpui/shots')
ap.add_argument('--no-check', dest='check', action='store_false'); ap.add_argument('--sheet'); ap.add_argument('--cols', type=int, default=2); ap.add_argument('--js', help='run in the page after the screen is up'); ap.add_argument('--focus', type=int); ap.add_argument('--reduced', action='store_true')


async def main(a):
    from playwright.async_api import async_playwright
    # (the page side: both files, one after the other)
    import http.server
    real = pathlib.Path.read_bytes
    def both(p): b = real(p); return b.replace(b"'kestrel'", b"F1.Tracks.list()[3].id").replace(b'TK.DEFS[0]', b'F1.Tracks.list()[3]').replace(b'round: 3, total: TK.DEFS.length, mode', b'net: true, mode') + b'\n' + real(p.with_name('netshot_page.js')) if p.name == 'skinshot_page.js' else b
    pathlib.Path.read_bytes = both
    port = SS.serve(None); out = pathlib.Path(a.out); out.mkdir(parents=True, exist_ok=True); files, found, errs, t0 = [], [], [], time.time()
    async with async_playwright() as pw:
        br = await pw.chromium.launch(args=['--disable-gpu', '--force-color-profile=srgb', '--font-render-hinting=none', '--hide-scrollbars'])
        for skin in a.skins.split(','):
            for size in a.sizes.split(','):
                w, h, d, touch = SS.SIZES[size]
                cx = await br.new_context(viewport={'width': w, 'height': h}, device_scale_factor=d, has_touch=touch, is_mobile=touch, service_workers='block', reduced_motion='reduce' if a.reduced else 'no-preference')
                pg = await cx.new_page(); pg.set_default_timeout(90000)
                pg.on('pageerror', lambda e, s=size, k=skin: (errs.append(f'{k} {s}: {e}'), print('PAGE ERROR', e, (e.stack or '')[:400], flush=True)))
                pg.on('console', lambda m, s=size, k=skin: errs.append(f'{k} {s}: {m.text}') if m.type == 'error' and '404' not in m.text and 'WebGL' not in m.text else None)
                await pg.add_init_script(SS.INIT.replace("const raf", "const pn = performance.now.bind(performance); void pn; const raf"))
                await pg.goto(f'http://127.0.0.1:{port}/index.html?ui={skin}', wait_until='load'); await pg.evaluate('__T.boot()'); await pg.evaluate('__T.boot2()')
                names = await pg.evaluate('Object.keys(__T.nets)')
                if a.only: names = [n for n in names if any(n == o or o.endswith('*') and n.startswith(o[:-1]) for o in a.only.split(','))]
                for n in names:
                    try: await pg.evaluate('n => __T.net(n)', n)
                    except Exception as e: errs.append(f'{skin} {size} {n}: {str(e)[:140]}'); continue
                    if a.focus is not None: await pg.evaluate('k => F1.UI.setFocus(k, true)', a.focus); await pg.wait_for_timeout(250)
                    if a.js: print(n, await pg.evaluate(a.js)); await pg.wait_for_timeout(350)
                    f = out / f'{skin}_{size}_{n}.png'
                    try: await pg.screenshot(path=str(f), animations='disabled', timeout=20000); files.append(f)
                    except Exception as e: errs.append(f'{skin} {size} {n}: no picture, {str(e)[:120]}'); continue
                    print(n, f'{time.time() - t0:.0f} s', flush=True)
                    if a.check and await pg.evaluate('!!F1.UI.UI.cur'):
                        r = await pg.evaluate('__T.look(false)')
                        await pg.evaluate('__T.bare(true)')
                        try: png = await pg.screenshot(animations='disabled', timeout=20000)
                        except Exception: errs.append(f'{skin} {size} {n}: contrast not measured'); await pg.evaluate('__T.bare(false)'); continue
                        await pg.evaluate('__T.bare(false)')
                        r['bad'] += await asyncio.to_thread(SS.contrast, r['texts'], png, d); found.append((f'{skin}/{size}', n, r['bad']))
                await cx.close()
        await br.close()
    if a.check: SS.report(found, sorted(set(errs)), out)
    for e in sorted(set(errs)): print('ERROR', e)
    print(f'{len(files)} pictures in {time.time() - t0:.0f} s, in {out}')
    if a.sheet:
        from PIL import Image
        P = [Image.open(f).convert('RGB') for f in files]; W = 1920 // a.cols; hs = max(int(p.height * W / p.width) for p in P); im = Image.new('RGB', (W * a.cols, hs * -(-len(P) // a.cols)), '#777')
        for k, p in enumerate(P): im.paste(p.resize((W - 6, int(p.height * (W - 6) / p.width)), Image.LANCZOS), (k % a.cols * W, k // a.cols * hs))
        im.save(a.sheet, quality=90); print(a.sheet)


if __name__ == '__main__':
    SS.aside(); asyncio.run(main(ap.parse_args()))
