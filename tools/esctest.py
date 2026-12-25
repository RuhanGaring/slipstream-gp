"""Names from outside through every page of the game, in every theme and HUD style: is each shown as the text it is?
Circuits (saved, imported, received in a room), players, open races, messages, results, saved seasons, the importer.
A headless browser without a graphics card; each writer of markup is watched (tools/esctest_page.js).

  python tools/esctest.py                        everything
  python tools/esctest.py --skins neon --only pause,results,hud:names,net:lobby
"""
import argparse, asyncio, pathlib, sys, time
sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent)); mine = sys.argv[1:]; sys.argv = sys.argv[:1]
import skinshot as SS
BAD = '<img src=x onerror=__hit()>&<b>'
ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
ap.add_argument('--skins', default='streak,neon,tag,silver,studio,bare,none'); ap.add_argument('--only'); ap.add_argument('-v', action='store_true')
PLAIN = ('title', 'welcome', 'mode', 'theme', 'settings', 'gfxadv', 'controls', 'keys', 'wheel', 'team', 'driver', 'gen-any', 'gen-build', 'gen-empty', 'main-options')  # (no name from outside on them)
HUDS = ['race', 'later', 'full', 'messages', 'pit', 'spotter', 'timetrial', 'names']
LOCAL = """(() => { const N = 200, x = [], y = []; for (let k = 0; k < N; k++) { x.push(Math.round(900 * Math.cos(k / N * 6.2832))); y.push(Math.round(500 * Math.sin(k / N * 6.2832))); }
  window.__BAD = %r; if (!localStorage.getItem('slip_ac')) localStorage.setItem('slip_ac', JSON.stringify([{ v: 1, bytes: 1e8, hasScenery: true, tris: 1e6, def: { id: 'ac-test-1', name: 'Mod ' + __BAD, country: 'Land ' + __BAD, flag: __BAD, style: 'park', look: 'kestrel', laps: 50, real: true, imported: true, seed: 7, startAt: 0.5, blurb: 'About ' + __BAD }, lite: { L: 4400, x, y, sectors: [1400, 2900], drs: [], apexes: [{ i: 20, k: 0.01 }] } }])); })();""" % BAD


async def main(a):
    from playwright.async_api import async_playwright
    real = pathlib.Path.read_bytes
    def pages(p):
        b = real(p)
        if p.name != 'skinshot_page.js': return b
        net = real(p.with_name('netshot_page.js')).replace(b"'Ruhan', 'Maximilian Von D', 'Ana'", b"'Ruhan', 'Eve ' + G.__BAD, 'Ana ' + G.__BAD")
        b = b.replace(b"'kestrel'", b'F1.Tracks.list()[3].id').replace(b'TK.DEFS[0]', b'F1.Tracks.list()[3]')
        return b + b'\n' + net + b'\n' + real(p.with_name('esctest_page.js'))
    pathlib.Path.read_bytes = pages
    port, bad, t0 = SS.serve(None), [], time.time()
    async with async_playwright() as pw:
        br = await pw.chromium.launch(args=['--disable-gpu', '--hide-scrollbars'])
        for skin in a.skins.split(','):
            shown = {}
            for part in ('menus', 'net', 'hud'):
                cx = await br.new_context(viewport={'width': 1366, 'height': 768}, service_workers='block'); pg = await cx.new_page(); pg.set_default_timeout(90000); errs = []
                pg.on('pageerror', lambda e: errs.append(f'{e} {(e.stack or "")[:200]}'))
                await pg.add_init_script(SS.INIT + LOCAL); await pg.goto(f'http://127.0.0.1:{port}/index.html?ui={skin}' + ('&hud=bare' if skin == 'bare' else ''), wait_until='load'); on = await pg.evaluate('__T.boot()')
                n = await pg.evaluate('__T.poison()')
                if part == 'net': await pg.evaluate('__T.boot2()'); names = ['net:' + x for x in await pg.evaluate('Object.keys(__T.nets)')]
                elif part == 'menus': names = [x for x in await pg.evaluate('Object.keys(__T.screens)') if not x.startswith(PLAIN)]
                else: names = ['hud:' + x for x in HUDS] + ['viewer:1']
                if a.only: names = [x for x in names if any(x == o or o.endswith('*') and x.startswith(o[:-1]) for o in a.only.split(','))]
                for x in names:
                    try: shown[x] = await pg.evaluate('n => __T.names(n)', x)
                    except Exception as e: errs.append(f'{x}: {str(e)[:260]}')
                    if a.v: print(f'  {skin} {x}: {shown.get(x)}  {time.time() - t0:.0f} s', flush=True)
                got = await pg.evaluate('__T.found()'); bad += [f'{skin}: {g}' for g in got]; bad += [f'{skin} {part} stopped at {e}' for e in dict.fromkeys(errs) if 'WebGL' not in e and 'network error' not in e]
                for g in got + errs: print(f'  {skin} {part}: {g}', flush=True) if a.v else None
                await cx.close()
            none = [k for k, v in shown.items() if not v]
            print(f'{skin} ({on[0]}, HUD {on[1]}): {len(shown)} pages, {n} circuits renamed, names on show {sum(shown.values())} times, {time.time() - t0:.0f} s; without any: {", ".join(none) or "no page"}', flush=True)
        await br.close()
    for b in dict.fromkeys(bad): print('FAIL', b)
    print(f'{len(dict.fromkeys(bad))} FAILED' if bad else 'ok   every name is shown as text'); return bool(bad)


if __name__ == '__main__':
    SS.aside(); sys.exit(asyncio.run(main(ap.parse_args(mine))))
