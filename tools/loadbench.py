"""Loading times: the boot to the menu, cold (a new browser profile) and warm (the same profile
again, offline cache and service worker in place), then from starting a race to its first frame.

usage: python tools/loadbench.py OUT.json [TRACK ...]      (default tracks: kestrel montaurele)
  env: GAME_ROOT   another copy of the game to measure (default: this one)
       RUNS        warm runs per track (default 2; the best is reported with all of them)
       MBPS        network speed limit in megabits per second (default: none, localhost speed)
       CPUPROF     1: also a CPU profile of the cold boot and the first race start, summed by
                   function (self time), into OUT.json
       KEEP        a folder for the browser profile (default: a new temporary one, deleted after)
Each run is its own browser, one at a time: two at once would share the GPU and measure each
other. Prints a progress line with the time left as it goes.
"""
import os, sys, json, time, shutil, tempfile, pathlib, functools, threading, http.server, socketserver
from playwright.sync_api import sync_playwright

ROOT = pathlib.Path(os.environ.get('GAME_ROOT') or pathlib.Path(__file__).resolve().parent.parent)
out, tracks = sys.argv[1], sys.argv[2:] or ['kestrel', 'montaurele']
RUNS = int(os.environ.get('RUNS', 2))
MBPS = float(os.environ.get('MBPS', 0))
CPUPROF = os.environ.get('CPUPROF') == '1'
RACE = "{ flow: { track: '%s', mode: 'sim' }, race: { laps: 3, difficulty: 2, field: 20, grid: 10 } }"


class Q(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a): pass
    def end_headers(self):
        # as a static host does: the files may be kept a while (GitHub Pages: 10 minutes)
        self.send_header('Cache-Control', 'max-age=600')
        super().end_headers()


class Server(socketserver.ThreadingTCPServer):
    allow_reuse_address = True
    daemon_threads = True
    request_queue_size = 256  # (the page asks for some hundred files at once: the default 5 refused some)
    def handle_error(self, request, client_address): pass  # (a browser closing a connection early)


srv = Server(('127.0.0.1', int(os.environ.get('PORT', 0))), functools.partial(Q, directory=str(ROOT)))
port = srv.server_address[1]
threading.Thread(target=srv.serve_forever, daemon=True).start()
ARGS = ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required']

T0 = time.time()
total = 1 + len(tracks) * RUNS
done = 0


def progress(what):
    el = time.time() - T0
    eta = el / done * (total - done) if done else 0
    bar = '#' * int(20 * done / total) + '-' * (20 - int(20 * done / total))
    print(f'[{bar}] {100 * done // total:3d}%  {what}  elapsed {el:5.0f}s  left ~{eta:4.0f}s', flush=True)


def summarize(prof, top=40):
    nodes = prof['nodes']
    dt = prof.get('timeDeltas', [])
    by_id = {n['id']: n for n in nodes}
    self_us = {}
    for sid, d in zip(prof.get('samples', []), dt):
        self_us[sid] = self_us.get(sid, 0) + d
    agg = {}
    for nid, us in self_us.items():
        cf = by_id[nid]['callFrame']
        url = cf.get('url', '').split('/')[-1].split('?')[0]
        key = f"{cf.get('functionName') or '(anon)'} {url}:{cf.get('lineNumber', 0) + 1}"
        agg[key] = agg.get(key, 0) + us
    return [[k, round(v / 1000)] for k, v in sorted(agg.items(), key=lambda kv: -kv[1])[:top]]


def run(profile, track, cpu=False):
    """one browser: boot to the menu, then (when track) a race start. Returns the numbers."""
    res = {}
    with sync_playwright() as p:
        ctx = p.chromium.launch_persistent_context(profile, headless=True, args=ARGS, viewport={'width': 1600, 'height': 900})
        pg = ctx.new_page()
        errs = []
        pg.on('console', lambda m: errs.append(f'{m.type}: {m.text}') if m.type == 'error' else None)
        pg.on('pageerror', lambda e: errs.append(f'pageerror: {e}'))
        pg.on('requestfailed', lambda q: errs.append(f'requestfailed: {q.url} {q.failure}'))
        cdp = ctx.new_cdp_session(pg)
        if MBPS:
            cdp.send('Network.enable')
            bps = MBPS * 1e6 / 8
            cdp.send('Network.emulateNetworkConditions', {'offline': False, 'latency': 20, 'downloadThroughput': bps, 'uploadThroughput': bps})
        if cpu:
            cdp.send('Profiler.enable')
            cdp.send('Profiler.setSamplingInterval', {'interval': 500})
            cdp.send('Profiler.start')
        pg.goto(f'http://127.0.0.1:{port}/index.html', timeout=600000)
        pg.wait_for_function('window.__game && window.__game.ready', timeout=900000, polling=50)
        res['ready'] = pg.evaluate('(__bootLog.find(e => e[0] === "frame 3") || [0, performance.now()])[1]')
        res['bootLog'] = pg.evaluate('__bootLog')
        # (a run where the 3D renderer did not come up measured the 2D fallback: not a result)
        if not pg.evaluate('!!(F1.R3 && F1.R3.renderer)'):
            raise RuntimeError('no 3D renderer in this run: ' + '; '.join(errs[:4]))
        res['marks'] = pg.evaluate('performance.getEntriesByType("measure").map(m => [m.name, Math.round(m.startTime), Math.round(m.duration)])')
        res['bytes'] = pg.evaluate('performance.getEntriesByType("resource").reduce((s, r) => s + (r.transferSize || 0), 0)')
        res['decoded'] = pg.evaluate('performance.getEntriesByType("resource").reduce((s, r) => s + (r.decodedBodySize || 0), 0)')
        if cpu:
            res['cpuBoot'] = summarize(cdp.send('Profiler.stop')['profile'])
            cdp.send('Profiler.start')
        # the boot's shaders may still be building behind the menu (__game.compiling): the menu is
        # usable meanwhile, and a race started then waits for them. Measured to their end, so the
        # race start below is the race's own work
        pg.wait_for_function('!(window.__game.compiling && window.__game.compiling())', timeout=900000, polling=50)
        res['idle'] = round(pg.evaluate('performance.now()'))
        # the menu's backdrop circuit: a race there reuses its world and shaders
        res['attract'] = pg.evaluate('__game.Game.race && __game.Game.race.track.id')
        if track:
            # a moment on the menu first, as a player would spend
            time.sleep(1.5)
            res['marks'] =pg.evaluate('performance.getEntriesByType("measure").map(m => [m.name, Math.round(m.startTime), Math.round(m.duration)])')
            pg.evaluate('window.__raceT0 = performance.now(); __game.quick(%s)' % (RACE % track))
            pg.wait_for_function("__game.Game.state === 'race'", timeout=900000, polling=50)
            res['race'] = round(pg.evaluate('performance.now() - __raceT0'))
            res['raceMarks'] = pg.evaluate('performance.getEntriesByType("measure").filter(m => m.startTime >= __raceT0).map(m => [m.name, Math.round(m.startTime - __raceT0), Math.round(m.duration)])')
            if cpu:
                res['cpuRace'] = summarize(cdp.send('Profiler.stop')['profile'])
            # the race runs: a few seconds of it, and its frame rate
            time.sleep(6)
            res['fps'] = round(pg.evaluate('__game.perf.fps'), 1)
            res['raceTime'] = round(pg.evaluate('__game.Game.race.time'), 1)
        res['errors'] = errs[:20]
        ctx.close()
    return res


keep = os.environ.get('KEEP')
prof = keep or tempfile.mkdtemp(prefix='sgp-load-')
if keep and os.path.isdir(keep):
    shutil.rmtree(keep)
result = {'root': str(ROOT), 'mbps': MBPS, 'cold': None, 'warm': {}}
try:
    progress('cold boot')
    result['cold'] = run(prof, tracks[0], CPUPROF)
    done += 1
    c = result['cold']
    print(f"  cold: menu {c['ready']} ms, race {tracks[0]} {c.get('race')} ms (menu circuit {c.get('attract')}), {c['bytes'] / 1048576:.1f} MB over the wire, errors {len(c['errors'])}", flush=True)
    for t in tracks:
        result['warm'][t] = []
        for k in range(RUNS):
            progress(f'warm {t} {k + 1}/{RUNS}')
            r = run(prof, t)
            done += 1
            result['warm'][t].append(r)
            print(f"  warm {t}: menu {r['ready']} ms, race {r['race']} ms (menu circuit {r.get('attract')}), {r['bytes'] / 1048576:.1f} MB, fps {r['fps']}, errors {len(r['errors'])}", flush=True)
    progress('done')
finally:
    if not keep:
        shutil.rmtree(prof, ignore_errors=True)
    srv.shutdown()
pathlib.Path(out).write_text(json.dumps(result, indent=1))
print('wrote', out)
