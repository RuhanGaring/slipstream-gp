"""Reads a performance log saved from the game (F7 panel, "Perf log": slipstream-perf-*.json.gz) and
says what held the frames back, situation by situation.

usage: python tools/perflog.py FILE [--all]

Sections:
  machine      build, graphics chip, processor threads, memory, browser, screen, battery
  situations   stretches with the same state, circuit, camera, quality and picture size: their frame
               time (median, 95th and 99th percentile), the main thread's buckets, draws, and a verdict
  spikes       how many, what caused them (the game's own buckets, shaders compiled, the browser's
               pauses), the worst ones and what was happening
  slow frames  the browser's own reports of frames over 60 ms: which scripts ran in them
  memory       the JS heap over time: how fast it grows between collections (the garbage the game
               makes) and how often the browser collects it
  changes      quality steps, picture size, the tab hidden or losing focus, charging, errors
"""
import sys, json, gzip, statistics as S
from collections import defaultdict, Counter

path = sys.argv[1]
ALL = '--all' in sys.argv
raw = open(path, 'rb').read()
if raw[:2] == b'\x1f\x8b':
    raw = gzip.decompress(raw)
L = json.loads(raw)
F = L['fields']; nf = len(F); fr = L['frames']
rows = [fr[i:i + nf] for i in range(0, len(fr), nf)]
col = {k: i for i, k in enumerate(F)}
sec = L.get('seconds') or []; ev = L.get('events') or []


def pct(v, p):
    if not v: return 0
    v = sorted(v); return v[min(len(v) - 1, int(p * len(v)))]


def hdr(t): print('\n== ' + t + ' ' + '=' * max(0, 70 - len(t)))


# ---- machine ----
hdr('machine')
ua = L.get('ua', ''); chrome = next((p for p in ua.split() if p.startswith(('Chrome/', 'Edg/', 'Firefox/'))), ua[:40])
print(f"build {L.get('build')}  saved {L.get('saved')}  recorded {L.get('uptime')} s since the page loaded")
print(f"chip {L.get('chip')}  threads {L.get('cores')}  memory {L.get('memGB')} GB  {chrome}")
print(f"screen {L.get('screen')}  dpr {L.get('dpr')}  F8 readout {'on' if L.get('readout') else 'off'}  caps {L.get('caps')}")
now = L.get('now') or {}
if 'bat' in now: print(f"battery {now.get('bat')}%  {'charging' if now.get('chg') else 'ON BATTERY (laptops slow the GPU and processor down)'}")
g = L.get('gfx') or {}
print('graphics', {k: g.get(k) for k in ('preset', 'scale', 'shadows', 'post', 'taa', 'ssao', 'liveRefl', 'fpsCap') if k in g})

# ---- situations ----
hdr('situations')
KEY = ('state', 'track', 'cam', 'preset', 'scale', 'paused', 'hidden')


def skey(s): return tuple(str(s.get(k)) for k in KEY)


segs = []
for s in sec:
    k = skey(s)
    if segs and segs[-1]['k'] == k: segs[-1]['t1'] = s['t']; segs[-1]['n'].append(s)
    else: segs.append({'k': k, 't0': s['t'] - 1, 't1': s['t'], 'n': [s]})
tcol = col['t']
for sg in segs:
    fs = [r for r in rows if sg['t0'] <= r[tcol] < sg['t1'] + 0.001]
    dur = sg['t1'] - sg['t0']
    if len(fs) < 30 and not ALL: continue
    s0 = sg['n'][-1]
    ft = [r[col['frame']] for r in fs if r[col['frame']] > 0]
    if not ft: continue
    med = S.median(ft); p95 = pct(ft, 0.95); p99 = pct(ft, 0.99)
    m = {k: S.median([r[col[k]] for r in fs]) for k in ('cpu', 'sim', 'game', 'scene', 'shadow', 'main', 'post', 'calls', 'shCalls')}
    gp = [r[col['gpu']] for r in fs if r[col['gpu']] >= 0]
    gpu = S.median(gp) if gp else None
    idle = max(0, med - m['cpu'])
    cars = s0.get('cars')
    print(f"\n{sg['t0']:7.0f}-{sg['t1']:.0f} s ({dur:.0f} s)  {s0.get('state')}{' PAUSED' if s0.get('paused') else ''}{' TAB HIDDEN' if s0.get('hidden') else ''}  "
          f"{s0.get('track') or ''}  cam {s0.get('cam')}  {s0.get('preset')} scale {s0.get('scale')}  picture {s0.get('pic')}  cars n/m/f/off {cars}  field {s0.get('field')}  night {s0.get('night', 0)}  wet {s0.get('wet')}")
    print(f"   frame {med:.1f} ms ({1000 / med:.0f} fps)  p95 {p95:.1f}  p99 {p99:.1f}   cpu {m['cpu']:.1f}  idle {idle:.1f}" + (f"  gpu {gpu:.1f}" if gpu else '  gpu (only with F8 on)'))
    print('   main thread: ' + '  '.join(f"{k} {m[k]:.1f}" for k in ('sim', 'game', 'scene', 'shadow', 'main', 'post')) + f"   draws {m['calls']:.0f} (shadow {m['shCalls']:.0f})")
    top = max(('sim', 'game', 'scene', 'shadow', 'main', 'post'), key=lambda k: m[k])
    if gpu and gpu > m['cpu'] * 0.9 and gpu > 14: v = f'GPU-BOUND ({gpu:.1f} ms)'
    elif m['cpu'] > 14: v = f"CPU-BOUND: main thread {m['cpu']:.1f} ms, most in {top} ({m[top]:.1f} ms)"
    elif med > 18 and idle > 6: v = f"WAITING: own work {m['cpu']:.1f} ms of {med:.1f}: the GPU queue, the browser, another tab or program, or the screen's refresh"
    elif med <= 18: v = 'smooth'
    else: v = 'slow, spread over everything'
    print('   verdict: ' + v)
    # the garbage made here: how fast the heap grows between the browser's collections
    hs = [(r[tcol], r[col['heap']]) for r in fs if r[col['heap']] > 0]
    if len(hs) > 120:
        rates, gc, t0, h0, prev = [], 0, hs[0][0], hs[0][1], hs[0][1]
        for t, h in hs[1:]:
            if h < prev - 2:
                gc += 1
                if t - t0 > 0.5: rates.append((prev - h0) / (t - t0))
                t0, h0 = t, h
            prev = h
        if rates: print(f"   garbage: {S.median(rates):.1f} MB/s, {gc} collections in {dur:.0f} s (one every {dur / max(1, gc):.1f} s)")
        elif gc == 0: print(f"   garbage: no collection in {dur:.0f} s (heap {hs[0][1]:.0f} to {hs[-1][1]:.0f} MB)")

# ---- spikes ----
hdr('spikes')
sp = [e for e in ev if e['k'] == 'spike']
print(f"{len(sp)} spikes (frames over twice the median and 25 ms)")
cause = Counter()
for e in sp:
    w = e['why'].split(',')[0]
    for a, b in (('browser pause', 'browser pause (garbage collection, the GPU waiting, or the tab)'), ('shader', 'shaders compiled'), ('long task', 'long task')):
        if a in w: w = b; break
    else:
        w = w.split(' +')[0] if ' +' in w else w
    cause[w] += 1
for k, n in cause.most_common(): print(f"  {n:4d}  {k}")


def at(t):
    best = None
    for s in sec:
        if s['t'] <= t + 1: best = s
    return best or {}


for e in sorted(sp, key=lambda e: -e['d'])[:10]:
    s = at(e['t'])
    print(f"  {e['t']:8.1f} s  {e['d']:6.1f} ms (median {e.get('med')})  {e['why'][:90]}   [{s.get('state')} {s.get('track') or ''} {s.get('cam')}]")

# ---- slow frames ----
hdr('slow frames (the browser\'s reports, over 60 ms)')
sf = [e for e in ev if e['k'] == 'slowframe']
lt = [e for e in ev if e['k'] == 'longtask']
print(f"{len(sf)} slow frames, {len(lt)} long tasks")
if sf:
    unacc = sum(e['unacc'] for e in sf); tot = sum(e['d'] for e in sf)
    print(f"  in them: scripts {sum(sum(x[0] for x in e['sc']) for e in sf)} ms  render {sum(e['render'] for e in sf)} ms  style/layout {sum(e['style'] for e in sf)} ms  "
          f"no script at all {unacc} ms ({100 * unacc / max(1, tot):.0f}%: the browser's own work, garbage collection or the GPU)")
    by = defaultdict(lambda: [0, 0])
    for e in sf:
        for d, f, inv, lay in e['sc']: by[f][0] += d; by[f][1] += 1
    for f, (d, n) in sorted(by.items(), key=lambda x: -x[1][0])[:8]: print(f"  {d:6d} ms in {n:3d} frames  {f}")

# ---- memory ----
hdr('memory (JS heap)')
hp = [(r[tcol], r[col['heap']]) for r in rows if r[col['heap']] > 0]
if len(hp) > 100:
    # a drop of over 2 MB is a collection; what it grew by before that is the garbage made
    drops, grow, t_last = [], 0.0, hp[0][0]
    rates = []
    seg_t0, seg_h0 = hp[0]
    prev = hp[0][1]
    for t, h in hp[1:]:
        if h < prev - 2:
            drops.append((t, prev - h))
            if t - seg_t0 > 0.5: rates.append((prev - seg_h0) / (t - seg_t0))
            seg_t0, seg_h0 = t, h
        prev = h
    span = hp[-1][0] - hp[0][0]
    print(f"heap {min(h for _, h in hp):.0f} to {max(h for _, h in hp):.0f} MB over {span:.0f} s; {len(drops)} collections seen (drops over 2 MB)")
    if rates:
        r = S.median(rates)
        print(f"  garbage made: about {r:.1f} MB/s between collections (median), a collection every {span / max(1, len(drops)):.1f} s, freeing {S.median([d for _, d in drops]):.0f} MB each")
        print('  ' + ('little: collections should be short and rare' if r < 1 else 'a lot: the per-frame code allocates; a perf-trace with allocation sampling finds where'))
    ends = [h for _, h in hp[-600:]]; starts = [h for _, h in hp[:600]]
    if len(hp) > 2000 and S.median(ends) - S.median(starts) > 50: print(f"  the heap's floor rose {S.median(ends) - S.median(starts):.0f} MB over the recording: something is kept (a leak)")
else:
    print('no heap readings (this browser does not report it)')

# ---- changes and errors ----
hdr('changes and errors')
for e in ev:
    if e['k'] in ('change', 'battery', 'error'):
        if e['k'] == 'change' and e['what'] in ('focus',) and not ALL: continue
        print(f"  {e['t']:8.1f} s  {e['k']}: " + json.dumps({k: v for k, v in e.items() if k not in ('k', 't')})[:150])
sh = [e for e in ev if e['k'] == 'shaders']
if sh: print(f"  shaders compiled in {len(sh)} frames ({sum(e['n'] for e in sh)} in all); mid-race ones are stutters: " + ', '.join(f"{e['t']:.0f} s" for e in sh[:12]))

# ---- what the slow race frames line up with ----
hdr('slow race frames: draws and collections')
rf = [r for r in rows if (lambda s: s.get('state') == 'race' and not s.get('paused'))(at(r[tcol]))]
if len(rf) > 300:
    for lo, hi in ((0, 200), (200, 300), (300, 400), (400, 10000)):
        s = [r for r in rf if lo <= r[col['calls']] < hi]
        if s: print(f"  draws {lo}-{hi if hi < 10000 else ''}: {len(s):5d} frames  cpu {S.median([r[col['cpu']] for r in s]):5.1f}  main {S.median([r[col['main']] for r in s]):5.1f}  over 25 ms {100 * sum(r[col['frame']] > 25 for r in s) / len(s):4.0f}%")
    import bisect
    hh = [(r[tcol], r[col['heap']]) for r in rows]
    drops = [hh[i][0] for i in range(1, len(hh)) if hh[i][1] < hh[i - 1][1] - 2]
    def near(t):
        j = bisect.bisect_left(drops, t); return (j < len(drops) and drops[j] - t < 0.3) or (j > 0 and t - drops[j - 1] < 0.3)
    slow = [r for r in rf if r[col['frame']] > 25]
    if drops and slow:
        a = 100 * sum(near(r[tcol]) for r in rf) / len(rf); b = 100 * sum(near(r[tcol]) for r in slow) / len(slow)
        print(f"  near a collection (0.3 s): all race frames {a:.0f}%, slow ones {b:.0f}%  " + ('(collections DO line up with the slow frames)' if b > a + 10 else '(no more than chance: collections are not the cause)'))
