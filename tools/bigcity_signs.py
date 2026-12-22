"""The big cities' signs (js/r3-bigcity.js signMat): one 2048 atlas of lettering, screens, lamps and planting cut-outs, all
drawn here. Every name is invented (or the game's own sponsors').   usage: python tools/bigcity_signs.py OUT.png [bay]
Rectangles, from the top left: letters 20 of 512x128 at y 0; screens 8 of 512x256 at y 640; blades 8 of 128x512 at y 1152; tall
screens 4 of 256x512 at x 1024; sponsors 8 of 256x128 at y 1664; shrubs 2 of 256x256 at x 1024; plain light 32 of 64x64 at x 1536;
lines of light 4 of 2048x32 at y 1920. Alpha: under a half is the glow round a letter, shown at night only.
With bay: the same places filled for the tropical city, with no word of the boulevard's casinos in them (and the desert's
sheet has no word of the water: no quay, tide, harbour or marina)."""
import sys, math, random
import numpy as np
from PIL import Image, ImageDraw, ImageFont, ImageFilter
A = Image.new('RGBA', (2048, 2048), (0, 0, 0, 0)); F = 'C:/Windows/Fonts/'; rnd = random.Random(7); K = 2; BAY = len(sys.argv) > 2 and sys.argv[2] == 'bay'
def font(f, s): return ImageFont.truetype(F + f, int(s))
def fit(t, f, w, h):
    s = 20
    while True:
        b = font(f, s + 4).getbbox(t)
        if b[2] - b[0] > w or b[3] - b[1] > h: return font(f, s)
        s += 4
def text(im, t, f, box, col, stroke=0, sc=None):
    x0, y0, x1, y1 = box; ft = fit(t, f, x1 - x0, y1 - y0); b = ft.getbbox(t); ImageDraw.Draw(im).text(((x0 + x1 - b[0] - b[2]) / 2, (y0 + y1 - b[1] - b[3]) / 2), t, col, ft, stroke_width=stroke, stroke_fill=sc)
def put(im, x, y, w, h): A.paste(im.resize((w, h), Image.LANCZOS), (x, y))
def glow(im, col, r, k):
    """a letter and the light it throws on the wall behind it"""
    a = im.split()[3]; g = a.filter(ImageFilter.GaussianBlur(r)); g = np.asarray(g, np.float32) / 255 * k; a0 = np.asarray(a, np.float32) / 255; c = np.asarray(im.convert('RGB'), np.float32); q = np.array(col, np.float32)
    al = np.maximum(a0, np.minimum(g, .42)); out = c * a0[..., None] + q * (1 - a0[..., None]); return Image.fromarray(np.dstack([out, al * 255]).clip(0, 255).astype(np.uint8), 'RGBA')
W, C, AM, R, P, G, B, V = (255, 246, 232), (120, 226, 255), (255, 176, 62), (255, 62, 48), (255, 92, 176), (120, 255, 170), (84, 140, 255), (176, 120, 255)
LET = [('COPPER MESA', 'ROCKEB.TTF', AM), ('Sandglass', 'BRUSHSCI.TTF', W), ('LUCKY COMET', 'impact.ttf', R), ('GRAND HALCYON', 'georgiab.ttf', W), ('SILVER DRAW', 'TCCEB.TTF', C), ('KODIAK LODGE', 'ROCKB.TTF', AM), ('MERIDIAN BANK', 'segoeuib.ttf', W),
       ('Orchid Court', 'georgiab.ttf', P), ('REDSTONE TRUST', 'GOTHICB.TTF', C), ('VANTA', 'ariblk.ttf', W), ('PEPPERFIN', 'ariblk.ttf', G), ('Neon Fern', 'BRUSHSCI.TTF', G), ('SUNSET PLAZA', 'segoeuib.ttf', B), ('zipple', 'GOTHICB.TTF', P),
       ('MOONSTONE MALL', 'TCCEB.TTF', W), ('AUREX', 'AGENCYB.TTF', G), ('PALISADE 88', 'bahnschrift.ttf', AM), ('CANYON MART', 'ariblk.ttf', R), ('SOLENNE', 'GOTHICB.TTF', W), ('The Ember Room', 'georgiab.ttf', (255, 120, 40))]
if BAY:
    for i, q in {0: ('HARBOUR ONE', 'segoeuib.ttf', W), 1: ('Frangipani', 'BRUSHSCI.TTF', P), 2: ('STRAITLINE', 'segoeuib.ttf', R), 4: ('PACIFIC LEDGER', 'GOTHICB.TTF', W), 5: ('KODIAK COFFEE', 'ROCKB.TTF', AM), 8: ('TIDEWATER TRUST', 'GOTHICB.TTF', C), 12: ('BRIGHTWATER', 'segoeuib.ttf', B), 17: ('QUAYSIDE MART', 'ariblk.ttf', R), 14: ('MOONSTONE POINT', 'TCCEB.TTF', W), 16: ('MARINA 88', 'bahnschrift.ttf', C), 19: ('Lantern Quay', 'georgiab.ttf', (255, 120, 40))}.items(): LET[i] = q
for i, (t, f, c) in enumerate(LET):
    im = Image.new('RGBA', (1024, 256), (0, 0, 0, 0)); text(im, t, f, (54, 46, 970, 210), c + (255,))
    # (a face a little brighter in its middle, as a tube or a row of diodes behind a sheet)
    m = np.asarray(im).copy().astype(np.float32); core = np.asarray(im.split()[3].filter(ImageFilter.GaussianBlur(5)), np.float32) / 255; m[..., :3] = m[..., :3] * (.8 + .2 * core[..., None]) + 60 * np.clip(core[..., None] - .8, 0, 1) * 5; im = Image.fromarray(m.clip(0, 255).astype(np.uint8), 'RGBA')
    put(glow(im, c, 22, .62), (i % 4) * 512, i // 4 * 128, 512, 128)
def grad(w, h, a, b, ang=0):
    y, x = np.mgrid[0:h, 0:w].astype(np.float32); t = (x / w * math.sin(ang) + y / h * math.cos(ang)); t = (t - t.min()) / (np.ptp(t) + 1e-6); return Image.fromarray((np.array(a)[None, None] * (1 - t[..., None]) + np.array(b)[None, None] * t[..., None]).astype(np.uint8)).convert('RGBA')
def led(im, p=8):
    """the grid of a screen's modules, faint"""
    a = np.asarray(im).copy().astype(np.float32); h, w = a.shape[:2]; a[::p, :, :3] *= .8; a[:, ::p, :3] *= .8; a[::128, :, :3] *= .7; a[:, ::128, :3] *= .7; return Image.fromarray(a.astype(np.uint8), 'RGBA')
def blobs(im, cols, n, r0, r1, bl):
    l = Image.new('RGBA', im.size, (0, 0, 0, 0)); d = ImageDraw.Draw(l)
    for _ in range(n): r = rnd.uniform(r0, r1); x, y = rnd.uniform(0, im.size[0]), rnd.uniform(0, im.size[1]); d.ellipse((x - r, y - r, x + r, y + r), rnd.choice(cols) + (rnd.randint(90, 230),))
    im.alpha_composite(l.filter(ImageFilter.GaussianBlur(bl)))
def waves(im, cols, n):
    d = ImageDraw.Draw(im); w, h = im.size
    for i in range(n): p = rnd.uniform(0, 6); y0 = h * (i + 1) / (n + 1); d.polygon([(x, y0 + math.sin(x / w * 5 + p) * h * .12 + math.sin(x / w * 11 + p) * h * .04) for x in range(0, w + 8, 8)] + [(w, h), (0, h)], cols[i % len(cols)] + (255,))
def car(im, x, y, s, c):
    d = ImageDraw.Draw(im); q = lambda *p: d.polygon([(x + a * s, y + b * s) for a, b in p], c + (255,)); q((-1, 0), (-.95, -.12), (-.35, -.16), (-.1, -.34), (.1, -.34), (.2, -.2), (.95, -.08), (1.15, -.02), (1.15, .02), (-1, .04)); q((-1.1, -.34), (-.9, -.34), (-.88, -.02), (-1.0, -.02))
    for a in (-.68, .68): d.ellipse((x + (a - .2) * s, y - .2 * s, x + (a + .2) * s, y + .2 * s), (14, 14, 16, 255)); d.ellipse((x + (a - .1) * s, y - .1 * s, x + (a + .1) * s, y + .1 * s), (120, 124, 130, 255))
def screen(i):
    im = grad(1024, 512, *[((20, 10, 60), (230, 40, 120)), ((8, 16, 40), (20, 90, 190)), ((250, 120, 30), (150, 10, 60)), ((6, 40, 52), (30, 190, 170)), ((12, 12, 16), (60, 62, 74)), ((40, 6, 60), (20, 120, 220)), ((200, 20, 28), (90, 0, 20)), ((60, 26, 6), (240, 170, 50))][i], ang=.6 + i)
    if BAY and i == 0: im = grad(1024, 512, (6, 14, 40), (20, 120, 170), .4); blobs(im, [(120, 230, 255), (255, 210, 140), (160, 255, 220)], 40, 8, 46, 6); waves(im, [(10, 60, 100), (6, 40, 74), (4, 24, 50)], 3); text(im, 'MARINA LIGHTS', 'segoeuib.ttf', (50, 60, 974, 230), W); text(im, 'every evening on the bay', 'segoeui.ttf', (220, 250, 804, 310), (214, 240, 255)); return led(im)
    if BAY and i == 6: im = grad(1024, 512, (14, 60, 120), (6, 24, 56), .2); d = ImageDraw.Draw(im); text(im, 'NEXT FERRY', 'segoeuib.ttf', (60, 40, 964, 190), W); d.rounded_rectangle((90, 220, 934, 450), 24, (4, 10, 18, 255)); text(im, 'PIER 3   21:40', 'bahnschrift.ttf', (130, 260, 894, 410), (255, 210, 90)); return led(im)
    if i == 0: blobs(im, [(255, 120, 200), (120, 80, 255), (255, 200, 120)], 26, 20, 110, 10); text(im, 'MIDNIGHT', 'impact.ttf', (60, 60, 960, 270), W); text(im, 'CARNIVAL', 'impact.ttf', (60, 270, 960, 440), (255, 220, 90)); text(im, 'nightly at the Copper Mesa', 'segoeuib.ttf', (240, 448, 780, 492), W)
    if i == 1: car(im, 560, 380, 300, (240, 244, 250)); text(im, 'NIGHT GRAND PRIX', 'ariblk.ttf', (50, 50, 970, 190), W); text(im, 'SLIPSTREAM', 'segoeuiz.ttf', (50, 200, 520, 270), C); [ImageDraw.Draw(im).line((0, 420 + j * 14, 1024, 420 + j * 14), (120, 200, 255, 255), 3) for j in range(4)]
    if i == 2:
        d = ImageDraw.Draw(im); [d.rounded_rectangle((680 + j * 100, 90 + j * 20, 760 + j * 100, 460 + j * 20), 26, c) for j, c in enumerate(((250, 80, 150, 255), (255, 230, 90, 255), (80, 220, 190, 255)))]; text(im, 'zipple', 'GOTHICB.TTF', (40, 90, 640, 330), W); text(im, 'sour cherry soda', 'segoeuib.ttf', (60, 350, 600, 420), (255, 230, 200))
    if i == 3: waves(im, [(20, 120, 130), (16, 86, 110), (10, 56, 84)] if BAY else [(196, 110, 62), (150, 70, 48), (96, 40, 38)], 3); text(im, 'TIDEWATER TRUST' if BAY else 'REDSTONE TRUST', 'GOTHICB.TTF', (60, 60, 960, 190), W); text(im, 'steady since the first tide' if BAY else 'as steady as the mesa', 'segoeui.ttf', (240, 210, 780, 260), (210, 245, 245))
    if i == 4: d = ImageDraw.Draw(im); d.rounded_rectangle((640, 40, 860, 490), 30, (12, 12, 14, 255), (190, 194, 204, 255), 8); im.alpha_composite(grad(196, 420, (255, 110, 60), (90, 40, 200), .8), (652, 56)); text(im, 'VANTA', 'ariblk.ttf', (50, 130, 560, 290), W); text(im, 'one more look', 'segoeuil.ttf', (60, 310, 550, 380), (200, 206, 216))
    if i == 5: waves(im, [(90, 30, 170), (180, 40, 160), (255, 90, 120), (255, 170, 90)], 4); blobs(im, [(255, 255, 255)], 60, 2, 5, 1)
    if i == 6: text(im, 'LUCKY COMET', 'impact.ttf', (60, 40, 964, 200), (255, 214, 80)); d = ImageDraw.Draw(im); d.rectangle((90, 230, 934, 440), (10, 4, 6, 255)); text(im, '8 412 650', 'bahnschrift.ttf', (130, 260, 894, 410), (255, 90, 40))
    if i == 7: d = ImageDraw.Draw(im); [d.pieslice((180 - 900, 256 - 900, 180 + 900, 256 + 900), a, a + 9, (255, 214, 120, 255)) for a in range(0, 360, 18)]; text(im, 'KODIAK', 'ROCKEB.TTF', (120, 130, 910, 330), (60, 20, 6)); text(im, 'ROASTED COFFEE', 'segoeuib.ttf', (200, 350, 830, 420), (60, 20, 6))
    return led(im)
for i in range(8): put(screen(i), (i % 4) * 512, 640 + i // 4 * 256, 512, 256)
BLADE = (('HOTEL', 'segoeuib.ttf', W, (14, 40, 84)), ('LOTUS', 'georgiab.ttf', (255, 200, 225), (74, 16, 52)), ('MARKET', 'ariblk.ttf', W, (20, 104, 74)), ('SATAY', 'ROCKEB.TTF', (255, 226, 160), (150, 44, 16)), ('TEA', 'georgiab.ttf', (226, 246, 220), (22, 62, 40)), ('ORCHID', 'georgiab.ttf', (255, 190, 230), (52, 16, 58)), ('NOODLE', 'ariblk.ttf', (255, 236, 200), (170, 36, 20)), ('CLINIC', 'segoeuib.ttf', (40, 120, 90), (226, 240, 234))) if BAY else (('HOTEL', 'impact.ttf', W, (120, 14, 20)), ('CASINO', 'ROCKEB.TTF', (255, 220, 100), (70, 8, 60)), ('COMET', 'ariblk.ttf', AM, (16, 18, 60)), ('BUFFET', 'TCCEB.TTF', W, (16, 90, 80)), ('BAR', 'impact.ttf', P, (20, 14, 26)), ('ORCHID', 'georgiab.ttf', (255, 190, 230), (52, 16, 58)), ('NOODLE', 'ariblk.ttf', (255, 236, 200), (170, 36, 20)), ('MOTEL', 'ROCKEB.TTF', (120, 235, 255), (22, 30, 44)))
for i, (t, f, c, bg) in enumerate(BLADE):
    im = grad(256, 1024, bg, tuple(int(v * .55) for v in bg)); d = ImageDraw.Draw(im); h = 940 / len(t)
    for k, ch in enumerate(t): text(im, ch, f, (52, 46 + k * h + 8, 204, 46 + (k + 1) * h - 8), c + (255,))
    if BAY: d.rectangle((7, 7, 248, 1016), outline=c + (255,), width=5)
    else:
     for y in range(16, 1024, 32): d.ellipse((8, y - 7, 22, y + 7), (255, 226, 160, 255)); d.ellipse((234, y - 7, 248, y + 7), (255, 226, 160, 255))
    put(im, i * 128, 1152, 128, 512)
for i in range(4):
    im = grad(512, 1024, *[((250, 190, 170), (160, 40, 90)), ((14, 20, 40), (40, 110, 200)), ((250, 200, 60), (230, 80, 30)), ((10, 60, 60), (150, 240, 190))][i], ang=.3); d = ImageDraw.Draw(im)
    if i == 0: d.ellipse((150, 200, 362, 470), (70, 20, 40, 255)); d.polygon([(90, 1024), (180, 470), (330, 470), (430, 1024)], (40, 10, 30, 255)); text(im, 'Atelier Noor', 'georgiab.ttf', (50, 60, 462, 150), W)
    if i == 1: [d.line((0, 900 - j * 40, 512, 500 - j * 60), (90, 200, 255, 255), 6) for j in range(8)]; car(im, 250, 760, 190, (250, 80, 50)); text(im, 'RACE', 'impact.ttf', (50, 70, 462, 250), W); text(im, 'WEEK', 'impact.ttf', (50, 260, 462, 440), W)
    if i == 2: d.rounded_rectangle((170, 330, 342, 900), 40, (190, 30, 40, 255)); d.rectangle((170, 520, 342, 700), (255, 240, 220, 255)); text(im, 'PEPPERFIN', 'ariblk.ttf', (178, 570, 334, 650), (190, 30, 40)); text(im, 'COLD', 'ariblk.ttf', (50, 80, 462, 270), (120, 20, 20))
    if i == 3: waves(im, [(20, 130, 110), (10, 90, 90), (6, 50, 60)], 3); text(im, 'Neon Fern', 'BRUSHSCI.TTF', (40, 90, 472, 260), W); text(im, 'roof garden open late', 'segoeuib.ttf', (60, 280, 452, 330), W)
    put(led(im), 1024 + i * 256, 1152, 256, 512)
for i, (t, bg, fg) in enumerate((('SLIPSTREAM', (11, 31, 58), W), ('VANTA', (18, 20, 23), (216, 180, 90)), ('FERRO CORSA', (200, 16, 46), W), ('MERIDIAN', (14, 143, 134), W), ('HALCYON', (22, 34, 74), (255, 122, 26)), ('GRAND PRIX', (244, 244, 244), (200, 16, 46)), ('KODIAK', (26, 47, 143), (242, 194, 48)), ('AUREX', (29, 92, 55), (244, 241, 230)))):
    im = Image.new('RGBA', (512, 256), bg + (255,)); text(im, t, 'segoeuiz.ttf', (30, 60, 482, 196), fg); put(im, (i % 4) * 256, 1664 + i // 4 * 128, 256, 128)
for i in range(2):
    im = Image.new('RGBA', (512, 512), (40, 56, 24, 0)); d = ImageDraw.Draw(im)
    for _ in range(420 if i == 0 else 90):
        s = rnd.uniform(.35, 1.1); c = (int(78 * s), int(112 * s), int(44 * s), 255)
        if i == 0: g = rnd.uniform(-1.2, 1.2); L = rnd.uniform(60, 460) ; x, y = 256 + math.sin(g) * L * .55, 505 - math.cos(g) * L; r = rnd.uniform(10, 24); t = rnd.uniform(0, 3.1); d.polygon([(x + math.cos(t) * r, y + math.sin(t) * r), (x - math.sin(t) * r * .35, y + math.cos(t) * r * .35), (x - math.cos(t) * r, y - math.sin(t) * r), (x + math.sin(t) * r * .35, y - math.cos(t) * r * .35)], c)
        else:   # long arching blades
            g = rnd.uniform(-1.3, 1.3); L = rnd.uniform(200, 480); q = [(256 + math.sin(g * (1 + .5 * t)) * L * t * .75, 508 - math.cos(g * (1 + .5 * t)) * L * t) for t in [j / 9 for j in range(10)]]; [d.line((q[j], q[j + 1]), c, max(2, int(13 * (1 - j / 10)))) for j in range(9)]
    put(im, 1024 + i * 256, 1664, 256, 256)
SW = [(255, 214, 160), (226, 240, 255), (255, 160, 40), (255, 40, 30), (40, 255, 110), (50, 90, 255), (60, 230, 255), (255, 50, 190), (150, 70, 255), (255, 200, 90), (255, 130, 190), (255, 110, 20), (68, 72, 77), (77, 64, 48), (4, 4, 5), (235, 235, 230)]
for i in range(32):
    im = Image.new('RGBA', (64, 64), (SW[i] if i < 16 else (6, 6, 7)) + (255,)); d = ImageDraw.Draw(im)
    if i in (16, 17, 18): d.ellipse((6, 6, 58, 58), ((255, 48, 34), (50, 32, 8), (6, 44, 22))[i - 16])
    if i == 19: d.ellipse((26, 8, 38, 20), (255, 60, 40)); d.rectangle((24, 22, 40, 42), (255, 60, 40)); d.rectangle((25, 42, 31, 58), (255, 60, 40)); d.rectangle((33, 42, 39, 58), (255, 60, 40))
    A.paste(im, (1536 + (i % 8) * 64, 1664 + i // 8 * 64))
def strip(i, f):
    y, x = np.mgrid[0:32, 0:2048].astype(np.float32); A.paste(Image.fromarray(np.dstack([f(x, y), np.full((32, 2048), 255)]).clip(0, 255).astype(np.uint8), 'RGBA'), (0, 1920 + i * 32))
bulb = lambda x, y: np.exp(-(((x % 32) - 16) ** 2 + (y - 16) ** 2) / 60)[..., None]
strip(0, lambda x, y: bulb(x, y) * np.array([330, 270, 190]) + np.array([46, 26, 10])); g = lambda y, c, w: np.exp(-((y - c) / w) ** 2)[..., None]
strip(1, lambda x, y: g(y, 9, 4) * np.array([330, 90, 220]) + g(y, 23, 4) * np.array([90, 270, 330]) + 6); strip(2, lambda x, y: g(y, 16, 9) * np.array([270, 268, 262]) + 8); strip(3, lambda x, y: (((x % 128) < 84)[..., None]) * g(y, 16, 9) * np.array([330, 200, 60]) + 8)
A.save(sys.argv[1]); Image.alpha_composite(Image.new('RGBA', A.size, (34, 36, 42, 255)), A).convert('RGB').resize((1024, 1024), Image.LANCZOS).save(sys.argv[1].replace('.png', '_sheet.jpg'), quality=90)
