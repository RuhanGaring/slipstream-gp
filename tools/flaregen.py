"""Lens flare tables from real lens prescriptions (js/r3-post.js FLARE block, between the markers).

A ghost is light reflected twice inside the lens: off surface j back toward the front, then off
surface i < j forward again to the sensor. Every pair of reflecting surfaces makes one (Hullin et
al. 2011, "Physically-Based Real-Time Lens Flare Rendering"; Lee and Eisemann 2013, "Practical
Real-Time Lens-Flare Rendering"). Each ghost is traced here once, offline, by real (meridional)
ray tracing near the axis, to get its linear behaviour:
  sensor height  y = C h + D t      (h: height at the front element, t: the light's angle)
  stop height    a = E h + F t      (at each pass through the iris)
so on the screen, with the sun at s (the main image's height for t, 1 = half the frame):
  the front element's clear disc lands centred at  D/Dm s,          radius |C| Rf / |Dm|
  the iris (a polygon) lands centred at          (D - C F/E)/Dm s,  scale  (C/E) Rs / |Dm|
(Dm: the main image's dy/dt, -f), each divided by tan(half the vertical field) at run time. The
ghost is where both overlap: the clipped, lens-shaped ghosts of real photos. Its brightness:
irradiance = sun irradiance x R_i R_j / C^2 (the beam's light spread over its image; clipping
changes the shape, not the irradiance). R comes from a single-layer MgF2 coating, a quarter wave
at a design wavelength that differs per surface (thin-film reflectance at normal incidence), so
ghosts take the coatings' residual colours. Glass dispersion from an assumed Abbe number gives
each colour its own ghost size (colour fringes on the edges).

Prescriptions: the pbrt lens files (github.com/mmp/pbrt-v3-scenes, lenses/), from published patents:
wide.22mm (Nakamura), dgauss.50mm (Tronnier, US 2,673,491), telephoto.250mm.
usage: python tools/flaregen.py [--write]     (prints the table; --write puts it in js/r3-post.js)
"""
import math, sys, json, pathlib, random

DATA = pathlib.Path(__file__).resolve().parent / 'data' / 'lenses'
LENSES = {
    # name: (prescription file, iris blades, blade rounding 0..1, f-number in use)
    # onboard cameras: a wide lens behind the camera housing's clear cover (F1's T-cam has one,
    # with a roll of tear-off film in front of the lens; raceteq.com/articles/2025/10/f1-t-cam).
    # The cover is modelled as an uncoated polycarbonate plate, 3 mm, 10 mm in front of the lens
    # (its size and place are not published: an assumption). A lens this small likely has a
    # fixed round aperture, no iris blades (not published either): no star.
    'wide': ('wide.22mm.dat', 0, 1.0, 5.6, 'window'),
    'mid': ('dgauss.50mm.dat', 7, 0.25, 8, None),        # chase cameras
    'tele': ('telephoto.250mm.dat', 9, 0.45, 8, None),   # broadcast cameras
}
WL = (0.62, 0.53, 0.465)  # red, green, blue (micrometres)
NGHOST = 14


FLAT = 1e7  # a flat surface's radius


def parse(fn, window=None):
    S = []
    if window:  # a flat uncoated plate in front of the lens: (radius, thickness, index, half aperture)
        S.append({'r': FLAT, 't': 3.0, 'n': 1.585, 'ap': 15.0, 'stop': False, 'bare': True})
        S.append({'r': FLAT, 't': 10.0, 'n': 1.0, 'ap': 15.0, 'stop': False, 'bare': True})
    for line in (DATA / fn).read_text().splitlines():
        line = line.strip()
        if not line or line.startswith('#'): continue
        r, t, n, ap = (float(x) for x in line.split())
        S.append({'r': r, 't': t, 'n': n if n > 0 else 1.0, 'ap': ap / 2, 'stop': r == 0 and n == 0, 'bare': False})
    z = 0.0
    for s in S:
        s['z'] = z; z += s['t']
    return S


def nlam(nd, lam):
    """Index at a wavelength from n_d and an assumed Abbe number (Cauchy fit)."""
    if nd <= 1.0001: return 1.0
    V = 55.0 if nd < 1.6 else 40.0
    B = (nd - 1) / V / (1 / 0.4861 ** 2 - 1 / 0.6563 ** 2)
    A = nd - B / 0.5876 ** 2
    return A + B / lam ** 2


def surf_hit(s, y0, z0, dy, dz):
    """Ray (z0, y0) + t (dz, dy), unit dir, against surface s; returns t and the unit normal (z, y)."""
    if s['r'] == 0 or abs(s['r']) >= FLAT:
        t = (s['z'] - z0) / dz
        return t, (-1.0 if dz > 0 else 1.0, 0.0)
    R = s['r']; cz = s['z'] + R
    oz, oy = z0 - cz, y0
    b = oz * dz + oy * dy; c = oz * oz + oy * oy - R * R
    disc = b * b - c
    if disc < 0: return None, None
    sq = math.sqrt(disc)
    # the hit near the surface's vertex
    cands = [t for t in (-b - sq, -b + sq) if t > 1e-9]
    best = None
    for t in cands:
        z = z0 + t * dz
        if abs(z - s['z']) < abs(R) * 0.5 + 1e-6:
            best = t if best is None or t < best else best
    if best is None: return None, None
    hz, hy = z0 + best * dz - cz, y0 + best * dy
    L = math.hypot(hz, hy)
    nz, ny = hz / L, hy / L
    if nz * dz + ny * dy > 0: nz, ny = -nz, -ny   # facing the ray
    return best, (nz, ny)


def refract(dz, dy, nz, ny, n1, n2):
    c = -(dz * nz + dy * ny); eta = n1 / n2
    k = 1 - eta * eta * (1 - c * c)
    if k < 0: return None
    a = eta * c - math.sqrt(k)
    return eta * dz + a * nz, eta * dy + a * ny


def trace(S, lam, h, th, path, sensor_z=None, stop_log=None):
    """Trace from the front at height h (at the first vertex plane), angle th; path = list of
    (surface index, 'T' or 'R'). Returns (z, y, dz, dy) after the path."""
    z, y = S[0]['z'] - 1.0, h - math.tan(th) * 1.0
    L = math.hypot(1, math.tan(th)); dz, dy = 1 / L, math.tan(th) / L
    med = 1.0
    for k, (i, op) in enumerate(path):
        s = S[i]
        t, n = surf_hit(s, y, z, dy, dz)
        if t is None: return None
        z += t * dz; y += t * dy
        if s['stop']:
            if stop_log is not None: stop_log.append(y)
            continue
        if op == 'R':
            d = dz * n[0] + dy * n[1]
            dz, dy = dz - 2 * d * n[0], dy - 2 * d * n[1]
            continue
        # which medium is on the far side depends on the direction of travel
        if dz > 0: n1, n2 = med, nlam(s['n'], lam)
        else: n1, n2 = med, nlam(S[i - 1]['n'], lam) if i > 0 else 1.0
        r = refract(dz, dy, n[0], n[1], n1, n2)
        if r is None: return None
        dz, dy = r; med = n2
    if sensor_z is not None:
        t = (sensor_z - z) / dz; z += t * dz; y += t * dy
    return z, y, dz, dy


def main_path(S):
    return [(i, 'T') for i in range(len(S))]


def ghost_path(S, i, j):
    p = [(k, 'T') for k in range(j)] + [(j, 'R')]
    p += [(k, 'T') for k in range(j - 1, i, -1)] + [(i, 'R')]
    p += [(k, 'T') for k in range(i + 1, len(S))]
    return p


def coat_R(n_glass, lam, lam0):
    """Reflectance at normal incidence of glass with a quarter-wave MgF2 layer for lam0."""
    n0, nc, ns = 1.0, 1.38, n_glass
    r1 = (n0 - nc) / (n0 + nc); r2 = (nc - ns) / (nc + ns)
    # phase 4 pi nc d / lam with d = lam0 / (4 nc)
    cd = math.cos(math.pi * lam0 / lam)
    return (r1 * r1 + r2 * r2 + 2 * r1 * r2 * cd) / (1 + r1 * r1 * r2 * r2 + 2 * r1 * r2 * cd)


def lens_table(name, txt, blades, round_, fnum, window=None):
    S = parse(txt, window)
    rnd = random.Random(name)
    lam0 = [rnd.uniform(0.48, 0.62) for _ in S]
    # the sensor: where a ray parallel to the axis crosses it (green)
    h0 = 0.01
    zf, yf, dzf, dyf = trace(S, WL[1], h0, 0.0, main_path(S))
    sensor_z = zf - yf * dzf / dyf
    f = -h0 / (dyf / dzf)
    # the stop's real radius is set by the f-number in use: entrance pupil = f / N
    stop = next(k for k, s in enumerate(S) if s['stop'])
    # the entrance pupil's size for the stop's full opening, scaled
    eps = 1e-4
    lg = []
    lg_stop = []
    trace(S, WL[1], eps, 0.0, main_path(S), sensor_z, lg_stop)
    EP_per_stop = eps / lg_stop[0]  # entrance height per stop height
    Rs = (f / fnum / 2) / EP_per_stop
    Rs = min(Rs, S[stop]['ap'])
    Rf = S[0]['ap']

    def lin(path, lam):
        """y = C h + D t and the stop heights' E, F, by finite differences."""
        def at(h, t):
            log = []
            r = trace(S, lam, h, t, path, sensor_z, log)
            return None if r is None else (r[1], log)
        a0, a1, a2 = at(0, 0), at(eps, 0), at(0, eps)
        if not (a0 and a1 and a2): return None
        C = (a1[0] - a0[0]) / eps; D = (a2[0] - a0[0]) / eps
        st = [((a1[1][k] - a0[1][k]) / eps, (a2[1][k] - a0[1][k]) / eps) for k in range(len(a0[1]))]
        return C, D, st

    mm = lin(main_path(S), WL[1])
    Dm = mm[1]
    ghosts = []
    refl = [k for k, s in enumerate(S) if not s['stop']]
    for a in range(len(refl)):
        for b in range(a + 1, len(refl)):
            i, j = refl[a], refl[b]
            path = ghost_path(S, i, j)
            per = [lin(path, lam) for lam in WL]
            if any(p is None for p in per): continue
            C, D, st = per[1]
            if abs(C) < 1e-6 or not st: continue
            # the most restrictive pass through the iris (smallest image on the sensor)
            best = None
            for (E, F) in st:
                if abs(E) < 1e-9: continue
                sc = abs(C / E) * Rs
                if best is None or sc < best[0]: best = (sc, E, F)
            if best is None: continue
            _, E, F = best
            kA = D / Dm; kB = (D - C * F / E) / Dm
            rA = abs(C) * Rf / abs(Dm); rB = (C / E) * Rs / abs(Dm)   # (signed: an inverted iris image)
            # per colour: the size against green (dispersion)
            rs = []
            for k in (0, 2):
                Ck = per[k][0]
                rs.append(abs(Ck / C))
            # reflectances: surface j seen from behind (glass of surface j-1's medium), i from in front
            ni = S[i - 1]['n'] if i > 0 else 1.0; ni = max(ni, S[i]['n'])
            nj = max(S[j - 1]['n'] if j > 0 else 1.0, S[j]['n'])
            cem_i = i > 0 and S[i - 1]['n'] > 1.01 and S[i]['n'] > 1.01
            cem_j = j > 0 and S[j - 1]['n'] > 1.01 and S[j]['n'] > 1.01
            col = []
            for k, lam in enumerate(WL):
                def R(idx, n, cem):
                    if S[idx]['bare']:  # uncoated: plain Fresnel
                        nn = nlam(n, lam); return ((nn - 1) / (nn + 1)) ** 2
                    if cem:  # cemented: two glasses, no coating
                        n1, n2 = S[idx - 1]['n'], S[idx]['n']
                        return ((n1 - n2) / (n1 + n2)) ** 2
                    return coat_R(nlam(n, lam), lam, lam0[idx])
                Rk = R(i, ni, cem_i) * R(j, nj, cem_j)
                Cc = max(abs(per[k][0]), 0.02)
                col.append(Rk / (Cc * Cc))
            ghosts.append({'i': i, 'j': j, 'kA': kA, 'kB': kB, 'rA': rA, 'rB': rB, 'rs': rs, 'col': col})
    # the ghosts that show: bright enough and not filling the whole frame (their light is in the veil)
    for g in ghosts:
        size = min(g['rA'], abs(g['rB']))
        g['w'] = max(g['col']) * min(size, 0.6)
    ghosts = [g for g in ghosts if min(g['rA'], abs(g['rB'])) < 2.5]
    ghosts.sort(key=lambda g: -g['w'])
    ghosts = ghosts[:NGHOST]
    return {'f': round(f, 3), 'fnum': fnum, 'blades': blades, 'round': round_, 'n': len(ghosts),
            # per ghost: [kA, kB, rA, rB], [r, g, b gain], [red size, blue size]
            'g': [[round(g['kA'], 4), round(g['kB'], 4), round(g['rA'], 4), round(g['rB'], 4)] for g in ghosts],
            'c': [[float('%.4g' % c) for c in g['col']] for g in ghosts],
            's': [[round(x, 4) for x in g['rs']] for g in ghosts],
            'pairs': [[g['i'], g['j']] for g in ghosts]}


if __name__ == '__main__':
    out = {k: lens_table(k, *v) for k, v in LENSES.items()}
    for k, v in out.items():
        print(k, 'f', v['f'], 'ghosts', v['n'])
        for g, c, s, p in zip(v['g'], v['c'], v['s'], v['pairs']):
            print('  ', p, g, c, s)
    if '--write' in sys.argv:
        P = pathlib.Path(__file__).resolve().parent.parent / 'js' / 'r3-post.js'
        src = P.read_text(encoding='utf-8')
        a, b = '  // FLARE-BEGIN (tools/flaregen.py)\n', '  // FLARE-END\n'
        i, j = src.index(a) + len(a), src.index(b)
        data = {k: {kk: v[kk] for kk in ('f', 'fnum', 'blades', 'round', 'n', 'g', 'c', 's')} for k, v in out.items()}
        src = src[:i] + '  const FLARE = ' + json.dumps(data, separators=(',', ':')) + ';\n' + src[j:]
        P.write_text(src, encoding='utf-8'); print('written')
