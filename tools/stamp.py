"""Cache-busting: give every script and stylesheet link in index.html a ?v= version so a
browser fetches the new files after each deploy (GitHub Pages lets browsers keep files for
10 minutes, some keep them longer). Run before committing a change to anything index.html loads.
usage: python tools/stamp.py"""
import re, time, pathlib
p = pathlib.Path(__file__).resolve().parent.parent / 'index.html'
s = p.read_text(encoding='utf-8')
v = time.strftime('%Y%m%d%H%M')
s, n1 = re.subn(r'(<script src="(?:js|vendor)/[^"?]+)(\?v=\w+)?"', lambda m: f'{m.group(1)}?v={v}"', s)
s, n2 = re.subn(r'(<link[^>]*href="(?:css|assets)/[^"?]+\.css)(\?v=\w+)?"', lambda m: f'{m.group(1)}?v={v}"', s)
p.write_text(s, encoding='utf-8')
print(f'stamped {n1} scripts and {n2} stylesheets with v={v}')

# The offline manifest (js/offline.js): every file the game loads, with its size and a hash of
# its content, so a browser downloads each file once and again only when it changes.
import hashlib, json
root = p.parent
files = [p]
for d in ('css', 'js', 'assets'):
    files += sorted(f for f in (root / d).rglob('*') if f.is_file())
skip = {root / 'assets' / 'manifest.json'}
# (the files of the interface's skins carry the skins that use them, u: a player downloads only their own skin's, js/offline.js)
skins = {f.stem: f.read_text(encoding='utf-8') + ((root / 'css' / 'skins' / f'{f.stem}.css').read_text(encoding='utf-8') if (root / 'css' / 'skins' / f'{f.stem}.css').exists() else '') for f in sorted((root / 'js' / 'skins').glob('*.js'))}
def used_by(rel):
    m = re.match(r'(?:js|css)/skins/([\w-]+)\.|assets/ui/([\w-]+)/', rel)
    if m: k = m[1] or m[2]; return k if k in skins else '*'
    if rel.startswith('assets/fonts/ui/'): return ' '.join(k for k, s in skins.items() if rel.rsplit('/', 1)[1] in s) or None
    return ''
out = []
for f in files:
    if f in skip or f.suffix in ('.md', '.py', '.map') or f.name.startswith('.'):
        continue
    # (the pictures straight in assets/ are what tools/assets_*.py packs; the game loads the packed copies, never these)
    if f.parent == root / 'assets' and f.suffix in ('.jpg', '.png'):
        continue
    rel = f.relative_to(root).as_posix(); u = used_by(rel)
    if u is None: continue # (a font no skin names, or its licence)
    b = f.read_bytes()
    out.append({'p': rel, 's': len(b), 'h': hashlib.sha1(b).hexdigest()[:12], **({'u': u} if u else {})})
(root / 'assets' / 'manifest.json').write_text(json.dumps({'v': v, 'files': out}, separators=(',', ':')), encoding='utf-8')
print(f'manifest: {len(out)} files, {sum(f["s"] for f in out) / 1048576:.1f} MB')
