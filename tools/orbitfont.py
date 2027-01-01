"""The lettering of the Orbit HUD, drawn here from lines: wide, round at the corners, every figure of one width.

  python tools/orbitfont.py            writes assets/fonts/ui/orbit-400.woff2 and orbit-700.woff2

A glyph is a width and its strokes. A stroke is a list of points from 0 to 1 over the letter's box, each with how far its
corner is rounded (1 all the way, 0 sharp); 'o' closes it; a single point is a dot. Capitals, figures and signs only: the HUD writes in capitals, and
any other letter comes from the font named after it in css/huds/orbit.css.
"""
import pathlib

from fontTools.fontBuilder import FontBuilder
from fontTools.pens.ttGlyphPen import TTGlyphPen
from shapely.geometry import LineString, Polygon, box
from shapely.geometry.polygon import orient
from shapely.ops import unary_union

OUT = pathlib.Path(__file__).resolve().parent.parent / 'assets/fonts/ui'
EM, CAP, ROUND, SOFT, SIDE = 1000, 700, 135, 14, 44
WEIGHTS = {400: 88, 700: 138}  # stroke widths
FIGURE, WIDE, MIDDLE = 620, 645, 580
ARC = 10  # points to a rounded corner

R, S = 1, 0.25
BOX = [(0, 0, R), (0, 1, R), (1, 1, R), (1, 0, R), 'o']
GLYPHS = {
    '0': (FIGURE, [BOX]),
    '1': (FIGURE, [[(.2, .8, 0), (.62, 1, S), (.62, 0, 0)]]),
    '2': (FIGURE, [[(0, 1, 0), (1, 1, R), (1, .52, R), (0, .52, R), (0, 0, S), (1, 0, 0)]]),
    '3': (FIGURE, [[(0, 1, 0), (1, 1, R), (1, 0, R), (0, 0, 0)], [(.18, .52, 0), (1, .52, 0)]]),
    '4': (FIGURE, [[(1, .26, 0), (0, .26, S), (.68, 1, S), (.8, 1, S), (.8, 0, 0)]]),
    '5': (FIGURE, [[(1, 1, 0), (0, 1, S), (0, .56, S), (1, .56, R), (1, 0, R), (0, 0, 0)]]),
    '6': (FIGURE, [[(.94, 1, 0), (0, 1, R), (0, 0, R), (1, 0, R), (1, .56, R), (0, .56, 0)]]),
    '7': (FIGURE, [[(0, 1, 0), (1, 1, R), (.4, 0, 0)]]),
    '8': (FIGURE, [[(0, 0, R), (0, .52, R), (1, .52, R), (1, 0, R), 'o'], [(.05, .52, R), (.05, 1, R), (.95, 1, R), (.95, .52, R), 'o']]),
    '9': (FIGURE, [[(.06, 0, 0), (1, 0, R), (1, 1, R), (0, 1, R), (0, .44, R), (1, .44, 0)]]),
    'A': (WIDE, [[(0, 0, 0), (0, 1, R), (1, 1, R), (1, 0, 0)], [(0, .36, 0), (1, .36, 0)]]),
    'B': (WIDE, [[(0, 0, S), (0, 1, S), (.96, 1, R), (.96, .52, R), (1, .52, R), (1, 0, R), 'o'], [(0, .52, 0), (.9, .52, 0)]]),
    'C': (MIDDLE, [[(1, 1, 0), (0, 1, R), (0, 0, R), (1, 0, 0)]]),
    'D': (WIDE, [[(0, 0, S), (0, 1, S), (1, 1, R), (1, 0, R), 'o']]),
    'E': (MIDDLE, [[(1, 1, 0), (0, 1, R), (0, 0, R), (1, 0, 0)], [(0, .5, 0), (.92, .5, 0)]]),
    'F': (MIDDLE, [[(1, 1, 0), (0, 1, R), (0, 0, 0)], [(0, .47, 0), (.92, .47, 0)]]),
    'G': (WIDE, [[(.95, 1, 0), (0, 1, R), (0, 0, R), (1, 0, R), (1, .48, S), (.5, .48, 0)]]),
    'H': (WIDE, [[(0, 0, 0), (0, 1, 0)], [(1, 0, 0), (1, 1, 0)], [(0, .5, 0), (1, .5, 0)]]),
    'I': (0, [[(.5, 0, 0), (.5, 1, 0)]]),
    'J': (MIDDLE, [[(1, 1, 0), (1, 0, R), (0, 0, R), (0, .25, 0)]]),
    'K': (WIDE, [[(0, 0, 0), (0, 1, 0)], [(1, 1, 0), (.42, .5, S), (1, 0, 0)], [(0, .5, 0), (.46, .5, 0)]]),
    'L': (MIDDLE, [[(0, 1, 0), (0, 0, R), (1, 0, 0)]]),
    'M': (780, [[(0, 0, 0), (0, 1, .5), (.1, 1, .5), (.5, .3, S), (.9, 1, .5), (1, 1, .5), (1, 0, 0)]]),
    'N': (WIDE, [[(0, 0, 0), (0, 1, .5), (.16, 1, .5), (.84, 0, .5), (1, 0, .5), (1, 1, 0)]]),
    'O': (WIDE, [BOX]),
    'P': (WIDE, [[(0, 0, 0), (0, 1, S), (1, 1, R), (1, .38, R), (0, .38, 0)]]),
    'Q': (WIDE, [BOX, [(.62, .3, 0), (1.04, -.04, 0)]]),
    'R': (WIDE, [[(0, 0, 0), (0, 1, S), (1, 1, R), (1, .4, R), (0, .4, 0)], [(.52, .4, 0), (1, 0, 0)]]),
    'S': (WIDE, [[(.95, 1, 0), (0, 1, R), (0, .5, R), (1, .5, R), (1, 0, R), (.05, 0, 0)]]),
    'T': (MIDDLE, [[(0, 1, 0), (1, 1, 0)], [(.5, 1, 0), (.5, 0, 0)]]),
    'U': (WIDE, [[(0, 1, 0), (0, 0, R), (1, 0, R), (1, 1, 0)]]),
    'V': (WIDE, [[(0, 1, 0), (.5, 0, .6), (1, 1, 0)]]),
    'W': (860, [[(0, 1, 0), (.2, 0, .5), (.5, .8, S), (.8, 0, .5), (1, 1, 0)]]),
    'X': (WIDE, [[(0, 1, 0), (1, 0, 0)], [(0, 0, 0), (1, 1, 0)]]),
    'Y': (WIDE, [[(0, 1, 0), (.5, .42, S), (1, 1, 0)], [(.5, .44, 0), (.5, 0, 0)]]),
    'Z': (WIDE, [[(0, 1, 0), (1, 1, .6), (0, 0, .6), (1, 0, 0)]]),
    '+': (430, [[(-.15, .46, 0), (1.15, .46, 0)], [(.5, .79, 0), (.5, .13, 0)]]),
    '-': (380, [[(-.15, .46, 0), (1.15, .46, 0)]]),
    '/': (360, [[(0, -.05, 0), (1, 1.05, 0)]]),
    '(': (210, [[(1, 1.1, 0), (0, .9, R), (0, .1, R), (1, -.1, 0)]]),
    ')': (210, [[(0, 1.1, 0), (1, .9, R), (1, .1, R), (0, -.1, 0)]]),
    '%': (800, [[(0, .56, R), (0, 1, R), (.36, 1, R), (.36, .56, R), 'o'], [(.64, 0, R), (.64, .44, R), (1, .44, R), (1, 0, R), 'o'],
                [(.24, 0, 0), (.76, 1, 0)]]),
    '°': (270, [[(0, .68, R), (0, 1, R), (1, 1, R), (1, .68, R), 'o']]),
    "'": (0, [[(.5, .72, 0), (.5, 1, 0)]]),
    '!': (0, [[(.5, .36, 0), (.5, 1, 0)], [(.5, 0)]]),
    '.': (0, [[(.5, 0)]]),
    ',': (0, [[(.5, .06, 0), (.5, -.14, 0)]]),
    ':': (0, [[(.5, .16)], [(.5, .76)]]),
}
THIN = {'%': .74, '°': .7, '/': .8, '+': .8, '-': .8}  # signs with less room inside take a finer stroke
NAMES = {' ': 'space', '.': 'period', ',': 'comma', ':': 'colon', '+': 'plus', '-': 'hyphen', '/': 'slash', '%': 'percent',
         '(': 'parenleft', ')': 'parenright', '°': 'degree', "'": 'quotesingle', '!': 'exclam'}


def corner(before, at, after, share):
    """The points that replace a corner: a curve from one side to the other, never past the middle of either."""
    (ax, ay), (bx, by), (cx, cy) = before, at, after
    long1, long2 = ((ax - bx) ** 2 + (ay - by) ** 2) ** .5, ((cx - bx) ** 2 + (cy - by) ** 2) ** .5
    cut = min(ROUND * share, long1 / 2, long2 / 2)
    if cut < 1:
        return [at]
    p, q = (bx + (ax - bx) * cut / long1, by + (ay - by) * cut / long1), (bx + (cx - bx) * cut / long2, by + (cy - by) * cut / long2)
    near = .5523  # (the two handles of a quarter circle)
    h1, h2 = tuple(p[i] + (at[i] - p[i]) * near for i in (0, 1)), tuple(q[i] + (at[i] - q[i]) * near for i in (0, 1))
    curve = []
    for k in range(ARC + 1):
        t = k / ARC
        curve.append(tuple((1 - t) ** 3 * p[i] + 3 * (1 - t) ** 2 * t * h1[i] + 3 * (1 - t) * t * t * h2[i] + t ** 3 * q[i] for i in (0, 1)))
    return curve


def stroke(points, place, width):
    if len(points) == 1:
        x, y = place(*points[0])
        return LineString([(x, y - width / 2), (x, y + width / 2)]).buffer(width / 2, cap_style='flat')
    closed = points[-1] == 'o'
    points = points[:-1] if closed else points
    spots, n = [place(x, y) for x, y, _ in points], len(points)
    line = []
    for k, (_, _, share) in enumerate(points):
        ends = not closed and k in (0, n - 1)
        line += [spots[k]] if ends else corner(spots[k - 1], spots[k], spots[(k + 1) % n], share)
    if closed:
        ring = Polygon(line)
        return ring.buffer(width / 2).difference(ring.buffer(-width / 2))
    # a slanting end runs on, and is cut level with the line of letters in draw()
    line = [beyond(line[1], line[0], width)] + line[1:-1] + [beyond(line[-2], line[-1], width)]
    return LineString(line).buffer(width / 2, cap_style='flat')


def beyond(before, end, width):
    dx, dy = end[0] - before[0], end[1] - before[1]
    if abs(dx) < 1 or abs(dy) < 1:
        return end
    far = width / (dx * dx + dy * dy) ** .5
    return end[0] + dx * far, end[1] + dy * far


def draw(sign, weight):
    """(outline, advance) of one glyph"""
    wide, strokes = GLYPHS[sign]
    width = weight * THIN.get(sign, 1)
    across, up = max(0, wide - width), CAP - width
    place = lambda x, y: (SIDE + width / 2 + (x if wide else 0) * across, width / 2 + y * up)
    shape = unary_union([stroke(s, place, width) for s in strokes])
    if sign.isalnum():
        shape = shape.intersection(box(SIDE, 0, SIDE + max(wide, width), CAP))
    shape = shape.buffer(-SOFT).buffer(SOFT).simplify(.5)  # (no edge is quite sharp)
    return shape, round(max(wide, width) + 2 * SIDE)


def outline(shape):
    pen = TTGlyphPen(None)
    for part in getattr(shape, 'geoms', [shape]):
        part = orient(part, -1)
        for ring in [part.exterior, *part.interiors]:
            points = [(round(x), round(y)) for x, y in ring.coords[:-1]]
            pen.moveTo(points[0])
            for p in points[1:]:
                pen.lineTo(p)
            pen.closePath()
    return pen.glyph()


def build(weight, width):
    empty = TTGlyphPen(None).glyph()
    glyphs, metrics, chars = {'.notdef': empty, 'space': empty}, {'.notdef': (500, 0), 'space': (300, 0)}, {32: 'space'}
    for sign in GLYPHS:
        name = NAMES.get(sign, sign if sign.isalpha() else 'figure' + sign)
        shape, advance = draw(sign, width)
        glyphs[name], metrics[name], chars[ord(sign)] = outline(shape), (advance, round(shape.bounds[0])), name
    font = FontBuilder(EM, isTTF=True)
    font.setupGlyphOrder(list(glyphs))
    font.setupCharacterMap(chars)
    font.setupGlyf(glyphs)
    font.setupHorizontalMetrics(metrics)
    font.setupHorizontalHeader(ascent=950, descent=-250)
    font.setupNameTable({'familyName': 'Slipstream Orbit', 'styleName': 'Bold' if weight > 500 else 'Regular'})
    font.setupOS2(sTypoAscender=950, sTypoDescender=-250, usWinAscent=950, usWinDescent=250, sCapHeight=CAP, usWeightClass=weight)
    font.setupPost()
    font.font.flavor = 'woff2'
    path = OUT / f'orbit-{weight}.woff2'
    font.save(path)
    print(path.name, path.stat().st_size, 'bytes')


if __name__ == '__main__':
    for weight, width in WEIGHTS.items():
        build(weight, width)
