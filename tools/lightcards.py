# (tools/lightcards.py) Light-card baseline for the light rig: render3d lightCards().
# Light cards + frames for every venue in ONE page load: the game loads once, then each venue is
# raced in turn (quit to menu, quick race), so a venue costs only its own build.
# python lc_onepage.py ROOT OUT.jsonl SHOTDIR [venues...]
import sys, os, time, json, threading, functools, http.server, socketserver, pathlib
from playwright.sync_api import sync_playwright
root, outp, shots = sys.argv[1], sys.argv[2], pathlib.Path(sys.argv[3])
ven = sys.argv[4:] or 'kestrel varenna lucerne hakone rimal ileverte sierra bahia nordwald lonestar'.split()
shots.mkdir(parents=True, exist_ok=True)
class Q(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a): pass
srv = socketserver.ThreadingTCPServer(("127.0.0.1", 0), functools.partial(Q, directory=root)); port = srv.server_address[1]
threading.Thread(target=srv.serve_forever, daemon=True).start()
G = '__game.Game'
T0 = time.time()
def bar(n, tot, v):
    el = time.time() - T0; eta = el / n * (tot - n) if n else 0
    print(f"[{'#' * n}{'-' * (tot - n)}] {n}/{tot} {v:9} elapsed {el:5.0f}s ETA {eta:4.0f}s", flush=True)
with sync_playwright() as p, open(outp, 'a') as out:
    b = p.chromium.launch(headless=True, args=["--use-angle=d3d11", "--enable-gpu", "--ignore-gpu-blocklist", "--autoplay-policy=no-user-gesture-required"])
    pg = b.new_page(viewport={"width": 1600, "height": 900})
    pg.goto(f"http://127.0.0.1:{port}/index.html", timeout=180000)
    pg.wait_for_function("window.__game && window.__game.ready", timeout=180000)
    pg.evaluate("localStorage.setItem('slip_seen','true'); setInterval(() => { try { F1.LearnJob && F1.LearnJob.cancel(); } catch (e) {} }, 200)")
    print(f"game loaded in {time.time() - T0:.0f}s", flush=True)
    for n, v in enumerate(ven):
        try:
            pg.evaluate(f"window.__tod = null; window.__wx = null; if ({G}.state === 'race') {G}.quitToMenu();")
            time.sleep(1)
            pg.evaluate(f"__game.quick({{ flow: {{ track: '{v}', mode: 'sim' }}, race: {{ laps: 3, difficulty: 2, field: 8, grid: 4 }} }})")
            # race running and the exposure measured (rigCal for this venue, if the build has the rig)
            pg.wait_for_function(f"{G}.state === 'race' && {G}.race && {G}.race.track && {G}.race.track.id === '{v}'", timeout=180000)
            time.sleep(4)
            rec = lambda m: out.write(json.dumps({"v": v, "m": m, "r": pg.evaluate("F1.R3.lightCards()")}) + "\n")
            rec('day')
            if os.environ.get('RAINONLY'):
                pg.evaluate("window.__wx = { rain: 1, wet: 1 }"); time.sleep(5); rec('rain'); out.flush(); bar(n + 1, len(ven), v); continue
            pg.evaluate(f"{G}.race.autoPlayer = true; {G}.settings.camera = 'chase'")
            time.sleep(20); pg.screenshot(path=str(shots / f"{v}_chase.jpg"), type="jpeg", quality=88)
            pg.evaluate(f"{G}.settings.camera = 'cockpit'"); time.sleep(2); pg.screenshot(path=str(shots / f"{v}_cockpit.jpg"), type="jpeg", quality=88)
            pg.evaluate(f"{G}.settings.camera = 'tv'"); time.sleep(3); pg.screenshot(path=str(shots / f"{v}_tv.jpg"), type="jpeg", quality=88)
            pg.evaluate("window.__tod = 17.5"); time.sleep(3); rec('dusk')
            pg.evaluate("window.__tod = 22"); time.sleep(3); rec('night')
            pg.evaluate("window.__tod = null; window.__wx = { rain: 1, wet: 1 }"); time.sleep(5); rec('rain')
            out.flush()
            cal = pg.evaluate("JSON.stringify(F1.R3.todState().rigCal || null)")
            bar(n + 1, len(ven), v); print("   cal", cal, flush=True)
        except Exception as e:
            print(f"   {v} FAILED: {str(e)[:200]}", flush=True)
    b.close()
