"""Does a HUD look the same whatever theme the menus have? First the rules, asked of the page itself in every state of
the HUD: which rules of a menu theme's stylesheet match something inside it, which of its own selectors do not begin at
one of its four elements, which of its values come from outside. Clean rules mean no theme can touch it; the pictures
make sure: with --rev every state at four sizes over its own theme against how it was in that commit, and four states at
two sizes over each of the other themes (--all: every state and size there too), compared pixel by pixel.

  python tools/hudmix.py tag                          the HUD tag over all five themes
  python tools/hudmix.py tag --rev a0bc324            ... against how it was in that commit
  python tools/hudmix.py tag --with neon --only hud:race,hud:pit --sizes desktop
  python tools/hudmix.py tag --rules                  only the rules (half a minute)

No graphics card is used. Pictures: E:/f1/env/look/huds/<hud>/<theme>/
"""
import argparse, asyncio, pathlib, sys, types
sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
import skinshot as K

# the states that between them show every part of a HUD: instruments and tower, pit panel, messages, the flashback and touch controls
FEW = 'hud:race,hud:pit,hud:messages,hud:flashback'
THEMES = ['streak', 'neon', 'tag', 'silver', 'studio']
RULES = r"""
async ([skins, HUD]) => {
  const S = F1.Skin, bad = [], say = (k, t) => bad.push(k + ': ' + t), OWN = ['#hud-skin', '#hint', '#fb', '#touch'];
  // every rule of a sheet, those in @media and @layer too, each with its selectors one by one
  const parts = t => { const L = []; let d = 0, at = 0; for (let k = 0; k < t.length; k++) { const c = t[k]; if (c === '(' || c === '[') d++; else if (c === ')' || c === ']') d--; else if (c === ',' && !d) { L.push(t.slice(at, k)); at = k + 1; } } L.push(t.slice(at)); return L.map(x => x.trim()); };
  const walk = (R, f) => { for (const r of R) { if (r.selectorText) f(r); if (r.cssRules && !/^@keyframes/.test(r.cssText)) walk(r.cssRules, f); } };
  const load = href => new Promise((res, no) => { const l = document.createElement('link'); l.rel = 'stylesheet'; l.media = 'not all'; l.href = href; l.onload = () => res(l); l.onerror = no; document.head.appendChild(l); });
  // the HUD's own sheet
  const mine = [...document.querySelectorAll('link[data-look=hud]')].pop().sheet, used = new Set(), set = new Set();
  walk(mine.cssRules, r => {
    for (const s of parts(r.selectorText)) if (!new RegExp('^(?:(?:html|body|:root)[^ ]* +)*(?:' + OWN.join('|') + ')(?![\\w-])').test(s) && !/^:is\((?:\s*#(?:hud-skin|hint|fb|touch)\s*,?)+\)/.test(s.replace(/^(?:(?:html|body|:root)[^ ]* +)*/, ''))) say('begins outside the HUD', s.slice(0, 120));
    for (const m of r.cssText.matchAll(/var\((--[\w-]+)/g)) used.add(m[1]);
    for (const p of r.style) if (p.startsWith('--')) set.add(p);
    if (/[\d.]rem\b/.test(r.cssText)) say('rem', r.cssText.slice(0, 120));
  });
  const js = await (await fetch('js/huds/' + HUD + '.js')).text(), GAME = new Set(['--hud-k', '--safe-l', '--safe-r', '--safe-t', '--safe-b']);
  for (const v of used) if (!set.has(v) && !js.includes(v) && !GAME.has(v)) say('a value from outside', v);
  if (/js\/skins|css\/skins|Skin\.(?:icon|loop|draw)\b/.test(js)) say('reads the menus', (/js\/skins|css\/skins|Skin\.(?:icon|loop|draw)\b/.exec(js))[0]);
  // the menus' sheets, against everything the HUD has on the page now
  const E = OWN.flatMap(s => { const e = document.querySelector(s); return e ? [e, ...e.querySelectorAll('*')] : []; });
  for (const k of skins) {
    const l = (window.__sheets = window.__sheets || {})[k] || (window.__sheets[k] = await load('css/skins/' + k + '.css')); // (never applied: its rules can be read all the same)
    const hit = new Map();
    walk(l.sheet.cssRules, r => { for (const s of parts(r.selectorText)) { const t = s.replace(/::?(?:before|after|placeholder|marker|-webkit-[\w-]+)\b(\([^)]*\))?/g, '') || '*'; if (/^(?::root|html|body)[^ >+~]*$/.test(t)) continue; let e; try { e = E.find(x => x.matches(t)); } catch (q) { continue; } if (e) hit.set(s, e.id ? '#' + e.id : '.' + (e.getAttribute('class') || e.tagName.toLowerCase())); } });
    for (const [s, e] of hit) say('css/skins/' + k + '.css reaches the HUD', `${s.slice(0, 100)}   (${String(e).slice(0, 40)})`);
  }
  return bad;
}"""


async def rules(hud, skins):
    from playwright.async_api import async_playwright
    port = K.serve(None); out = {}
    async with async_playwright() as pw:
        b = await pw.chromium.launch(args=['--disable-gpu'])
        async def look(size):
            w, h, d, touch = K.SIZES[size]
            pg = await (await b.new_context(viewport={'width': w, 'height': h}, has_touch=touch, is_mobile=touch, service_workers='block')).new_page()
            await pg.add_init_script(K.INIT); await pg.goto(f'http://127.0.0.1:{port}/index.html?ui=bare&hud={hud}', wait_until='load')
            on = await pg.evaluate('__T.boot()')
            if on[1] != hud: raise SystemExit(f'the page runs the HUD {on[1]}, not {hud}: its script or stylesheet failed')
            for n in await pg.evaluate('Object.keys(__T.huds)'):
                await pg.evaluate('n => __T.hud(n)', n)
                for x in await pg.evaluate(RULES, [skins, hud]): out.setdefault(x, []).append(f'{size} {n}')
        await asyncio.gather(*(look(z) for z in ('desktop', 'portrait', 'landscape')))
        await b.close()
    for x, L in sorted(out.items()): print(f'  {x}   [{L[0]}{f" and {len(L) - 1} more" if len(L) > 1 else ""}]')
    print('rules: ' + (f'{len(out)} to mend' if out else 'clean')); return not out


async def main(a):
    good = await rules(a.id, [s for s in THEMES if (K.ROOT / 'css/skins' / f'{s}.css').exists()])
    if a.rules: return good
    base = pathlib.Path('E:/f1/env/look/huds') / a.id; opt = dict(only=a.only or 'hud:*', sizes=a.sizes, jobs=a.jobs, cost=False, check=False, dom=False, compare=None)
    own = (a.with_ or ','.join(THEMES)).split(',')
    first = base / ('before' if a.rev else a.id)
    # (two themes at a time, each with its own server and browsers)
    gate = asyncio.Semaphore(2); few = {} if a.all or a.only else dict(only=FEW, sizes='desktop,portrait')
    async def shoot(more={}, **k):
        async with gate: await K.main(types.SimpleNamespace(**{**opt, **more}, **k))
    own = [t for t in own if a.rev or t != a.id]
    await asyncio.gather(shoot(skin=a.id, hud=None, rev=a.rev, out=str(first)), *(shoot({} if t == a.id else few, skin=t, hud=a.id, rev=None, out=str(base / t)) for t in own))
    for t in own: print(f'{a.id} over {t}: ', end=''); good = K.compare(first, base / t, FEW if few and t != a.id else None) and good
    print('RESULT', a.id, 'same' if good else 'NOT the same'); return good

if __name__ == '__main__':
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('id'); ap.add_argument('--rev'); ap.add_argument('--with', dest='with_'); ap.add_argument('--only'); ap.add_argument('--sizes', default=','.join(K.SIZES)); ap.add_argument('--jobs', type=int, default=2); ap.add_argument('--rules', action='store_true'); ap.add_argument('--all', action='store_true')
    K.aside()
    sys.exit(0 if asyncio.run(main(ap.parse_args())) else 1)
