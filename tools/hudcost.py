"""What the HUD costs in a real race: the same stretch of the same race, on the GPU, with the HUD of a commit, of this
folder, of a skin, and with none.

usage: python tools/hudcost.py [--base REV] [--rev REV] [--skins id,id] [--presets high,low] [--rounds 2] [--track kestrel] [--gpu Intel] [--out FILE]

The race is made repeatable: a seeded Math.random, the race on the page's own thread and every frame 1/60 s of race, however
long it took to draw (no vsync, no cap). So each page drives the same metres with the same cars around it; the
player's place and distance at the end are printed, and must agree. The race is cut into blocks, and the looks take turns
from block to block: own look, each skin, no HUD at all, own look ... Pages of the two builds run by turns too.
Needs a GPU place (bash E:/f1/env/slotb.sh take NAME MINUTES). One page at a time, on purpose.
"""
import sys, json, time, argparse, pathlib, statistics
sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
import skinshot
from playwright.sync_api import sync_playwright
ap = argparse.ArgumentParser(); A = ap.add_argument
A('--base', default='8737cf5'); A('--rev'); A('--skins', default='studio'); A('--presets', default='high,low'); A('--rounds', type=int, default=2)
A('--track', default='kestrel'); A('--turns', type=int, default=5); A('--frames', type=int, default=200); A('--size', default='1920x1080'); A('--dry', action='store_true', help='no graphics at all: only whether the two builds drive the same race'); A('--gpu', help='part of the name of the graphics card, where there are two'); A('--out', default='E:/f1/env/look/skins/hudcost.json')
a = ap.parse_args()
W, H = map(int, a.size.split('x')); SK = [s for s in a.skins.split(',') if s]
ARGS = ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required', '--disable-gpu-vsync', '--disable-frame-rate-limit', '--enable-precise-memory-info']


def adapter(name):
    """The argument that puts the browser on the graphics card with this in its name (DXGI's list of adapters)."""
    import ctypes as C
    class GUID(C.Structure): _fields_ = [('a', C.c_ulong), ('b', C.c_ushort), ('c', C.c_ushort), ('d', C.c_ubyte * 8)]
    class LUID(C.Structure): _fields_ = [('lo', C.c_ulong), ('hi', C.c_long)]
    class DESC(C.Structure): _fields_ = [('desc', C.c_wchar * 128), ('ids', C.c_uint * 4), ('vm', C.c_size_t), ('sm', C.c_size_t), ('sh', C.c_size_t), ('luid', LUID), ('fl', C.c_uint)]
    g = GUID(0x770aae78, 0xf26f, 0x4dba, (C.c_ubyte * 8)(0xa8, 0x29, 0x25, 0x3c, 0x83, 0xd1, 0xb3, 0x87)); f = C.c_void_p()
    C.windll.dxgi.CreateDXGIFactory1(C.byref(g), C.byref(f))
    call = lambda p, i, *t: C.WINFUNCTYPE(C.HRESULT, C.c_void_p, *t)(C.cast(C.cast(p, C.POINTER(C.c_void_p))[0], C.POINTER(C.c_void_p))[i])
    for i in range(16):
        x = C.c_void_p()
        try:
            if call(f, 12, C.c_uint, C.POINTER(C.c_void_p))(f, i, C.byref(x)): break
        except OSError: break
        d = DESC(); call(x, 10, C.POINTER(DESC))(x, C.byref(d))
        if name.lower() in d.desc.lower(): return f'--use-adapter-luid={d.luid.hi},{d.luid.lo}'
    raise SystemExit(f'no graphics card with {name} in its name')


INIT = r"""(() => {
  localStorage.setItem('slip_seen', 'true');
  const S = window.__hc = { fixed: false, t: 0, frame: 0, times: [], hud: 0, seed(n) { s = n >>> 0; } };
  let s = 1; Math.random = () => { s = (s + 0x6D2B79F5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  // the game's frame function gets a clock of its own: 1/60 s a frame
  const raf = window.requestAnimationFrame.bind(window);
  window.requestAnimationFrame = f => f.name === 'frame' ? raf(function tick(now) {
    if (!S.fixed) { S.t = now; return f(now); }
    if (S.hold && __game.Game.state === 'race') return raf(tick); // (loaded: it stands on the grid until GO)
    S.t += 1000 / 60; S.frame++; const n = performance.now(); S.times.push(n); f(S.t);
    if (S.stop && S.frame >= S.stop) { S.stop = 0; S.done(); }
  }) : raf(f);
})()"""
START = r"""([t, P]) => {
  const G = __game.Game; G.settings.autoQ = false;
  Object.assign(G.settings.gfx, G.GFX_PRESETS[P], { preset: P, drs: false, fpsCap: 0, simWorker: false }); G.settings.camera = 'chase'; G.applySettings();
  F1.ThinkPool = null; // (drivers thinking on threads of their own answer when they like)
  // (the field and its drivers: drawn from the same numbers, however long the loading took)
  const make = F1.Race.create; F1.Race.create = c => { __hc.seed(7); return make(Object.assign({}, c, { seed: 7 })); };
  __hc.fixed = __hc.hold = true;
  __game.quick({ flow: { track: t, mode: 'sim' }, race: { laps: 30, difficulty: 4, field: 20, grid: 10 } });
  setInterval(() => { try { F1.LearnJob && F1.LearnJob.cancel(); } catch (e) {} }, 200);
}"""
# from the first frame of the race: the same numbers for everyone
GO = r"""() => { const G = __game.Game, S = __hc; G.race.autoPlayer = true; S.seed(11); S.hold = false; S.frame = 0;
  // the HUD's own script time, whichever build: update and the minimap, the outermost call only
  let deep = 0;
  const time = (o, k) => { const f = o && o[k]; if (!f) return; o[k] = function (...x) { if (S.off) return; if (deep) return f.apply(this, x); deep = 1; const t = performance.now(); try { return f.apply(this, x); } finally { deep = 0; S.hud += performance.now() - t; } }; };
  const R = F1.R3 && F1.R3.renderer; if (R) { const rd = R.render; R.render = function (...x) { if (!S.skip) return rd.apply(this, x); }; } else F1.Render.drawWorld = F1.Render.drawUpperDecor = F1.Render.drawBarriers = () => {};
  time(F1.HUD, 'update'); time(F1.HUD, 'map'); time(F1.Render, 'drawMini'); }"""
RUN = r"""n => new Promise(r => { const S = __hc; S.times = []; S.hud = 0; S.done = () => { const T = S.times, d = []; for (let i = 1; i < T.length; i++) d.push(T[i] - T[i - 1]); d.sort((a, b) => a - b); const p = __game.Game.race.player;
  r({ n, hud: S.hud / n, mean: d.reduce((x, y) => x + y, 0) / d.length, p50: d[d.length >> 1], p95: d[Math.floor(d.length * .95)], at: [p.pos, Math.round(p.dist * 10) / 10] }); }; S.stop = S.frame + n; })"""
LOOK = r"""async k => { const S = __hc; S.off = k === 'off'; document.getElementById('hud').style.display = S.off ? 'none' : ''; if (F1.Skin && k !== 'off') await F1.Skin.use(k.startsWith('own') ? null : k); return F1.Skin ? F1.Skin.id : null; }"""
KEYS = ['RecalcStyleDuration', 'LayoutDuration', 'TaskDuration', 'ScriptDuration', 'RecalcStyleCount', 'LayoutCount']


def main():
    ports = {'base': skinshot.serve(a.base, False), 'new': skinshot.serve(a.rev, False)}
    plan = [(p, b) for p in a.presets.split(',') for r in range(a.rounds) for b in (('base', 'new') if r % 2 == 0 else ('new', 'base'))]
    # (a block is the same metres of the race in both builds: the old HUD in a skin's place is that skin's measure)
    looks = {'base': ['own'] + ['own ' + k for k in SK] + ['off'], 'new': ['own'] + SK + ['off']}
    out, t0 = [], time.time()
    with sync_playwright() as pw:
        b = pw.chromium.launch(headless=True, args=ARGS + ([adapter(a.gpu)] if a.gpu else []))
        for k, (preset, build) in enumerate(plan):
            cx = b.new_context(viewport={'width': W, 'height': H}, service_workers='block'); pg = cx.new_page(); errs = []
            pg.on('pageerror', lambda e: errs.append(str(e)[:200])); pg.set_default_timeout(400000)
            pg.add_init_script(INIT); a.dry and pg.add_init_script(skinshot.INIT.split('let s = 12345')[0] + '})();'); pg.goto(f'http://127.0.0.1:{ports[build]}/index.html?ui=none')
            pg.wait_for_function('window.__game && window.__game.ready'); pg.evaluate(START, [a.track, preset])
            pg.wait_for_function("() => { const G = __game.Game; return G.state === 'race' && G.race; }")
            pg.evaluate(GO); cd = cx.new_cdp_session(pg); cd.send('Performance.enable', {'timeDomain': 'threadTicks'})   # (the main thread's own time: what other programs take from it does not count)
            pg.evaluate('() => { __hc.skip = true; }'); pg.evaluate(RUN, 900); pg.evaluate('() => { __hc.skip = false; }')   # (the lights and the start, not drawn)
            pg.evaluate(RUN, 90)    # (everything's first time)
            if a.dry: print(build, [pg.evaluate(RUN, 150)['at'] for _ in range(4)], errs[:3], flush=True); cx.close(); continue
            for turn in range(a.turns):
                for i, look in enumerate(looks[build]):
                    pg.evaluate(LOOK, look); pg.evaluate(RUN, 20)
                    m0 = {m['name']: m['value'] for m in cd.send('Performance.getMetrics')['metrics']}
                    r = pg.evaluate(RUN, a.frames)
                    m1 = {m['name']: m['value'] for m in cd.send('Performance.getMetrics')['metrics']}
                    for q in KEYS: r[q] = (m1[q] - m0[q]) / a.frames * (1000 if 'Duration' in q else 1)
                    out.append(dict(preset=preset, build=build, look=look, turn=turn, slot=i, page=k, **r))
            if not k: print(pg.evaluate("() => { const g = document.createElement('canvas').getContext('webgl2'), e = g.getExtension('WEBGL_debug_renderer_info'); return g.getParameter(e.UNMASKED_RENDERER_WEBGL); }"))
            print(f'{k + 1}/{len(plan)} {preset} {build}: at the end place {r["at"][0]}, {r["at"][1]} m; {time.time() - t0:.0f} s', errs[:3] or '', flush=True)
            cx.close(); pathlib.Path(a.out).write_text(json.dumps(out))
        b.close()
    if out: show(out)


def show(out):
    """Medians over the blocks, each look of this build beside the old HUD on the same metres; `HUD` is script, style and
    layout together, `whole` the main thread's whole work, both in its own time. `frame` is by the clock, and `over none`
    against the blocks of the same page and turn without a HUD: on a busy machine these two say little."""
    med = statistics.median; hud = lambda o: o['hud'] + o['RecalcStyleDuration'] + o['LayoutDuration']
    print(f'{"ms a frame":24}{"script":>8}{"style":>8}{"layout":>8}{"HUD":>8}{"whole":>9}{"frame":>8}{"over none":>11}')
    for preset in dict.fromkeys(o['preset'] for o in out):
        for look in dict.fromkeys(o['look'] for o in out if o['build'] == 'new'):
            for build in ('base', 'new'):
                R = [o for o in out if o['preset'] == preset and o['build'] == build and o['look'] in ((look, 'own ' + look) if build == 'base' else (look,))]
                if not R: continue
                none = {(o['page'], o['turn']): o for o in out if o['look'] == 'off'}
                name = f'{preset} {"old HUD" if build == "base" and look != "off" else "no HUD" if look == "off" else "this build" if look == "own" else look}{", " + build if look == "off" else ""}'
                print(f'{name:24}{med(o["hud"] for o in R):8.3f}{med(o["RecalcStyleDuration"] for o in R):8.3f}{med(o["LayoutDuration"] for o in R):8.3f}{med(map(hud, R)):8.3f}{med(o["TaskDuration"] for o in R):9.2f}{med(o["mean"] for o in R):8.2f}{med(o["mean"] - none[o["page"], o["turn"]]["mean"] for o in R):11.2f}')


if __name__ == '__main__': main()
