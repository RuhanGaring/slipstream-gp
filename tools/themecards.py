"""The pictures on the cards of the themes page (js/ui.js, S.themes): assets/ui/themes/ui-<id>.webp, each theme's home page, and
hud-<id>.webp, the part of the race picture each HUD's instruments stand in. 768 x 432.

usage: python tools/themecards.py [ID ...]     (from the pictures of tools/skinshot.py; --home DIR: home pages taken with a graphics card,
DIR/<id>.jpg or .png)"""
import argparse, pathlib
from PIL import Image
ROOT = pathlib.Path(__file__).resolve().parent.parent
ap = argparse.ArgumentParser(); ap.add_argument('id', nargs='*'); ap.add_argument('--home'); ap.add_argument('--shots', default='E:/f1/env/look/skins'); a = ap.parse_args()
# where the instruments are: the crop's left and top edge as shares of the picture (it is 0.6 of it wide)
AT = {'streak': (.2, .4), 'neon': (.2, .4), 'orbit': (.2, .4)}
HUD_ONLY = ['orbit']  # no menus of its own
out = ROOT / 'assets/ui/themes'; out.mkdir(parents=True, exist_ok=True)
for k in a.id or ['streak', 'neon', 'tag', 'silver', 'studio'] + HUD_ONLY:
    themed = k not in HUD_ONLY
    home = next((f for f in (pathlib.Path(a.home) / f'{k}{x}' for x in ('.png', '.jpg')) if f.exists()), None) if a.home else None
    if themed: im = Image.open(home or f'{a.shots}/{k}/desktop_main-home.png').convert('RGB'); im.resize((768, 432), Image.LANCZOS).save(out / f'ui-{k}.webp', quality=80, method=6)
    im = Image.open(f'{a.shots}/{k}/desktop_hud-later.png').convert('RGB'); w, h = im.size; x, y = AT.get(k, (.4, .4))
    im.crop((round(w * x), round(h * y), round(w * (x + .6)), round(h * (y + .6)))).resize((768, 432), Image.LANCZOS).save(out / f'hud-{k}.webp', quality=80, method=6)
    print(k, *(f'{(out / f"{t}-{k}.webp").stat().st_size // 1024} KB' for t in (('ui', 'hud') if themed else ('hud',))))
