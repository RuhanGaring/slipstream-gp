"""Grass, modelled and rendered: the ground's sward tile and the tuft atlas of the 3D grass (js/r3-grass.js).
usage: "C:/Program Files/Blender Foundation/Blender 4.5/blender.exe" -b --factory-startup -P tools/grass_sward.py -- OUT_DIR ground|tufts [SIZE]

Self-made (no photos or scans): every blade is a small curved strip, tens of thousands to the square metre, grown with
the habits of a mown verge: upright leaves cut off at mowing height, a mat of older ones lying between them, clover in
places, soil below. Cycles (CPU) lights it with an even white sky, so the picture holds the leaves' colour and the dark
between them but no sun. Written as float EXRs, put together by tools/grass_pack.py:
  comb   the colour, lit by the even sky (every blade green; js/r3-shaders.js turns blades to straw by their rank)
  data   r a blade's rank (0 dries first, 1 last), g height along the blade, b height above the soil (/ 0.08 m)
  nrm    the surface normal
"""
import bpy, sys, os, numpy as np
A = sys.argv[sys.argv.index('--') + 1:]
OUT, WHAT = A[0], A[1]; SIZE = int(A[2]) if len(A) > 2 else 2048
R = np.random.default_rng(20261222)

def lattice(T, n, seed):
    """periodic smooth noise over T metres with n cells a side, mean 0.5 (uniform-ish)"""
    r = np.random.default_rng(seed); g = r.random((n, n))
    def f(x, y):
        u, v = (x / T * n) % n, (y / T * n) % n; i, j = np.floor(u).astype(int), np.floor(v).astype(int); a, b = u - i, v - j
        a, b = a * a * (3 - 2 * a), b * b * (3 - 2 * b); i1, j1 = (i + 1) % n, (j + 1) % n; i %= n; j %= n
        return (g[j, i] * (1 - a) + g[j, i1] * a) * (1 - b) + (g[j1, i] * (1 - a) + g[j1, i1] * a) * b
    return f

SEG = 5
def blades(x, y, az, L, w, th0, bend, twist, cut, z0=0.0):
    """centre lines curving over from th0 (from upright) by bend along their length; clipped at the height cut"""
    n = len(x); t = np.linspace(0, 1, SEG + 1)
    th = th0[:, None] + bend[:, None] * t[None, :]
    ds = (L / SEG)[:, None]
    mid = (th[:, 1:] + th[:, :-1]) / 2
    H = np.concatenate([np.zeros((n, 1)), np.cumsum(np.sin(mid) * ds, 1)], 1); Z = np.concatenate([np.zeros((n, 1)), np.cumsum(np.cos(mid) * ds, 1)], 1) + np.asarray(z0).reshape(-1, 1)
    # mown: a blade that would stand over the cut is brought down to it, its tip left blunt
    top = Z.max(1); s = np.minimum(1, cut / np.maximum(top, 1e-6)); isc = s < 0.999
    trunc = np.where(isc, s, 1.0)[:, None]
    H, Z = H * trunc, Z * trunc
    prof = np.where(isc[:, None], 0.75 + 0.25 * np.sin(np.pi * np.clip(t * 0.9 + 0.1, 0, 1))[None, :], np.maximum(0.05, np.power(1 - np.power(t, 2.2), 0.8))[None, :] * (0.7 + 0.3 * np.minimum(1, t * 4))[None, :])
    W = w[:, None] * prof / 2
    ca, sa = np.cos(az)[:, None], np.sin(az)[:, None]
    cx, cy = x[:, None] + ca * H, y[:, None] + sa * H
    tw = twist[:, None] * t[None, :]
    # across the blade: level, turned by the twist toward the blade's own normal
    ax, ay, az_ = -sa * np.cos(tw), ca * np.cos(tw), np.sin(tw)
    P = np.empty((n, SEG + 1, 2, 3), np.float32)
    for s_, q in ((-1, 0), (1, 1)):
        P[:, :, q, 0] = cx + s_ * W * ax; P[:, :, q, 1] = cy + s_ * W * ay; P[:, :, q, 2] = Z + s_ * W * az_
    return P, np.broadcast_to(t, (n, SEG + 1))

def to_mesh(name, P, t, col, rank):
    n = P.shape[0]; V = P.reshape(-1, 3); m = bpy.data.meshes.new(name)
    q = np.arange(n * SEG, dtype=np.int64); b = (q // SEG) * (SEG + 1) * 2 + (q % SEG) * 2
    F = np.stack([b, b + 1, b + 3, b + 2], 1).astype(np.int32)
    m.vertices.add(len(V)); m.vertices.foreach_set('co', V.ravel())
    m.loops.add(F.size); m.loops.foreach_set('vertex_index', F.ravel())
    m.polygons.add(len(F)); m.polygons.foreach_set('loop_start', np.arange(0, F.size, 4, dtype=np.int32)); m.polygons.foreach_set('loop_total', np.full(len(F), 4, np.int32))
    m.update()
    vn = (SEG + 1) * 2
    c = np.ones((len(V), 4), np.float32); c[:, :3] = np.repeat(col, vn, 0)
    m.attributes.new('col', 'FLOAT_COLOR', 'POINT').data.foreach_set('color', c.ravel())
    d = np.ones((len(V), 4), np.float32); d[:, 0] = np.repeat(rank, vn); d[:, 1] = np.repeat(t.reshape(-1), 2); d[:, 2] = V[:, 2] / 0.08
    m.attributes.new('dat', 'FLOAT_COLOR', 'POINT').data.foreach_set('color', d.ravel())
    m.polygons.foreach_set('use_smooth', np.ones(len(F), bool))
    o = bpy.data.objects.new(name, m); bpy.context.scene.collection.objects.link(o); return o

def discs(x, y, z, r, az, tilt, col, rank, name):
    """clover leaflets: small flat ovals"""
    k = 8; n = len(x); a = np.linspace(0, 2 * np.pi, k, endpoint=False)
    lx = np.cos(a)[None] * r[:, None]; ly = np.sin(a)[None] * r[:, None] * 0.85; lz = -np.abs(ly) * 0.25 + lx * np.sin(tilt)[:, None]
    ca, sa = np.cos(az)[:, None], np.sin(az)[:, None]
    V = np.stack([x[:, None] + ca * lx - sa * ly, y[:, None] + sa * lx + ca * ly, z[:, None] + lz], 2).reshape(-1, 3).astype(np.float32)
    m = bpy.data.meshes.new(name); m.vertices.add(len(V)); m.vertices.foreach_set('co', V.ravel())
    m.loops.add(n * k); m.loops.foreach_set('vertex_index', np.arange(n * k, dtype=np.int32)); m.polygons.add(n)
    m.polygons.foreach_set('loop_start', np.arange(0, n * k, k, dtype=np.int32)); m.polygons.foreach_set('loop_total', np.full(n, k, np.int32)); m.update()
    c = np.ones((len(V), 4), np.float32); c[:, :3] = np.repeat(col, k, 0); m.attributes.new('col', 'FLOAT_COLOR', 'POINT').data.foreach_set('color', c.ravel())
    d = np.ones((len(V), 4), np.float32); d[:, 0] = np.repeat(rank, k); d[:, 1] = 0.7; d[:, 2] = V[:, 2] / 0.08; m.attributes.new('dat', 'FLOAT_COLOR', 'POINT').data.foreach_set('color', d.ravel())
    o = bpy.data.objects.new(name, m); bpy.context.scene.collection.objects.link(o); return o

def material(soil=False):
    m = bpy.data.materials.new('soil' if soil else 'leaf'); m.use_nodes = True; nt = m.node_tree; nt.nodes.clear(); N = nt.nodes.new; L = nt.links.new
    out = N('ShaderNodeOutputMaterial'); dat = N('ShaderNodeOutputAOV'); dat.aov_name = 'dat'; nr = N('ShaderNodeOutputAOV'); nr.aov_name = 'nrm'
    geo = N('ShaderNodeNewGeometry'); L(geo.outputs['Normal'], nr.inputs['Color'])
    if soil:
        d = N('ShaderNodeBsdfDiffuse'); ns = N('ShaderNodeTexNoise'); ns.inputs['Scale'].default_value = 160; mx = N('ShaderNodeMix'); mx.data_type = 'RGBA'
        mx.inputs[6].default_value = (0.05, 0.037, 0.024, 1); mx.inputs[7].default_value = (0.13, 0.10, 0.068, 1); L(ns.outputs['Fac'], mx.inputs['Factor']); L(mx.outputs[2], d.inputs['Color']); L(d.outputs[0], out.inputs['Surface'])
        c = N('ShaderNodeCombineColor'); c.inputs[0].default_value = 0.15; L(c.outputs[0], dat.inputs['Color'])
    else:
        a = N('ShaderNodeAttribute'); a.attribute_name = 'col'; b = N('ShaderNodeAttribute'); b.attribute_name = 'dat'; L(b.outputs['Color'], dat.inputs['Color'])
        d = N('ShaderNodeBsdfDiffuse'); tr = N('ShaderNodeBsdfTranslucent'); mx = N('ShaderNodeMixShader'); mx.inputs[0].default_value = 0.35
        L(a.outputs['Color'], d.inputs['Color']); L(a.outputs['Color'], tr.inputs['Color']); L(d.outputs[0], mx.inputs[1]); L(tr.outputs[0], mx.inputs[2]); L(mx.outputs[0], out.inputs['Surface'])
    return m

def setup(w, h, spp):
    s = bpy.context.scene; s.render.engine = 'CYCLES'; s.cycles.device = 'CPU'; s.cycles.samples = spp; s.cycles.use_denoising = False; s.cycles.use_adaptive_sampling = False
    s.cycles.max_bounces = 5; s.cycles.diffuse_bounces = 4; s.cycles.transmission_bounces = 4; s.cycles.pixel_filter_type = 'BLACKMAN_HARRIS'; s.cycles.filter_width = 1.1
    s.render.resolution_x, s.render.resolution_y, s.render.resolution_percentage = w, h, 100; s.render.film_transparent = True
    s.view_settings.view_transform = 'Raw'; s.render.image_settings.file_format = 'OPEN_EXR'
    wd = bpy.data.worlds.new('w'); s.world = wd; wd.use_nodes = True; bg = wd.node_tree.nodes['Background']; bg.inputs[0].default_value = (1, 1, 1, 1); bg.inputs[1].default_value = 1
    vl = s.view_layers[0]
    for nme in ('dat', 'nrm'): vl.aovs.add().name = nme
    s.use_nodes = True; nt = s.node_tree; nt.nodes.clear(); rl = nt.nodes.new('CompositorNodeRLayers')
    fo = nt.nodes.new('CompositorNodeOutputFile'); fo.base_path = OUT; fo.format.file_format = 'OPEN_EXR'; fo.format.color_depth = '16'; fo.format.color_mode = 'RGBA'; fo.file_slots.clear()
    for nme, sock in (('comb', 'Image'), ('dat', 'dat'), ('nrm', 'nrm')): fo.file_slots.new(WHAT + '_' + nme + '_'); nt.links.new(rl.outputs[sock], fo.inputs[-1])
    return s

for o in list(bpy.data.objects): bpy.data.objects.remove(o)
GREEN = np.array([0.075, 0.150, 0.030])
def leafcol(n, vig, spec):
    """vig 0..1 how vigorous (deep green) a blade is, spec 0..1 the species (fine blue-green fescue .. pale yellow-green meadow grass)"""
    pale, deep, blue = np.array([0.150, 0.215, 0.052]), np.array([0.050, 0.112, 0.024]), np.array([0.058, 0.118, 0.046])
    c = pale[None] * (1 - vig[:, None]) + deep[None] * vig[:, None]; b = np.clip((0.35 - spec) / 0.2, 0, 1)[:, None]; c = c * (1 - 0.6 * b) + blue[None] * 0.6 * b
    return (c * np.exp(R.normal(0, 0.16, n))[:, None] * np.exp(R.normal(0, 0.05, (n, 3)))).astype(np.float32)

if WHAT == 'ground':
    T = 3.2; s = setup(SIZE, SIZE, 48)
    f3, f8, f20, f45, fh, fh2 = lattice(T, 9, 1), lattice(T, 22, 2), lattice(T, 48, 3), lattice(T, 110, 4), lattice(T, 26, 5), lattice(T, 64, 6)
    fa, fa2, fc, fc2 = lattice(T, 12, 7), lattice(T, 40, 8), lattice(T, 10, 9), lattice(T, 44, 10)
    N = 620000; x, y = R.random(N) * T, R.random(N) * T
    # tillers: blades gathered at shoots a centimetre or two apart, the shoots in tufts of 5 to 15 cm
    M = N // 7; sx, sy = R.random(M) * T, R.random(M) * T; dens = f20(sx, sy) * 0.5 + f45(sx, sy) * 0.5; keep = R.random(M) < 0.35 + 1.1 * dens; sx, sy = sx[keep], sy[keep]
    j = R.integers(0, len(sx), N); x, y = sx[j] + R.normal(0, 0.006, N), sy[j] + R.normal(0, 0.006, N); saz = R.random(len(sx)) * 6.283
    tuft = f20(x, y) * 0.55 + f45(x, y) * 0.45; tuft = np.clip((tuft - 0.5) * 1.9 + 0.5, 0, 1); hi = np.clip((fh(x, y) * 0.5 + fh2(x, y) * 0.5 - 0.5) * 1.9 + 0.5, 0, 1)
    lying = R.random(N) < 0.50 - 0.22 * hi
    lay = 6.283 * (fa(x, y) * 1.2 + fa2(x, y) * 0.5)
    az = np.where(R.random(N) < 0.45, lay + R.normal(0, 0.7, N), saz[j] + R.random(N) * 6.283)
    L = np.where(lying, R.uniform(0.025, 0.075, N), R.uniform(0.03, 0.075, N) * (0.7 + 0.6 * hi)); fine = f8(x, y)
    w = R.uniform(0.0017, 0.0038, N) * (0.75 + 0.5 * fine)
    th0 = np.where(lying, R.uniform(1.15, 1.5, N), np.abs(R.normal(0.25, 0.22, N))); bend = np.where(lying, R.normal(0.05, 0.12, N), R.uniform(0.3, 1.5, N))
    cut = 0.026 + 0.022 * hi + R.normal(0, 0.0025, N); z0 = np.where(lying, R.uniform(0.001, 0.012, N) * (0.6 + hi), 0)
    vig = np.clip(0.15 + 0.7 * tuft + R.normal(0, 0.2, N) - 0.15 * lying, 0, 1); spec = np.clip((f8(x, y) * 0.6 + f3(x, y) * 0.4 - 0.5) * 1.6 + 0.5 + R.normal(0, 0.08, N), 0, 1)
    col = leafcol(N, vig, spec)
    # which blades dry first: the old ones lying in the mat, then tuft by tuft
    raw = np.where(lying, 0.0, 0.34) + 0.75 * (0.6 * tuft + 0.4 * f8(x, y)) + R.normal(0, 0.17, N)
    rank = np.argsort(np.argsort(raw)) / N
    P, t = blades(x, y, az, L, w, th0, bend, R.normal(0, 0.5, N), np.maximum(cut, 0.012), z0)
    # tileable: what reaches over an edge is grown again on the far side
    Ps, ts, cs, rs = [P], [t], [col], [rank]
    for dx in (-T, 0, T):
        for dy in (-T, 0, T):
            if dx == 0 and dy == 0: continue
            k = (x + dx > -0.08) & (x + dx < T + 0.08) & (y + dy > -0.08) & (y + dy < T + 0.08)
            Q = P[k].copy(); Q[..., 0] += dx; Q[..., 1] += dy; Ps.append(Q); ts.append(t[k]); cs.append(col[k]); rs.append(rank[k])
    lm, sm = material(), material(True)
    o = to_mesh('sward', np.concatenate(Ps), np.concatenate(ts), np.concatenate(cs), np.concatenate(rs)); o.data.materials.append(lm)
    # clover: trefoils in loose colonies of 10 to 30 cm
    nc = 26000; cx, cy = R.random(nc) * T, R.random(nc) * T; kc = (fc(cx, cy) * 0.6 + fc2(cx, cy) * 0.4) > 0.66; cx, cy = cx[kc], cy[kc]; nc = len(cx)
    ca = R.random(nc) * 6.283; cr = R.uniform(0.0035, 0.007, nc); cz = R.uniform(0.018, 0.034, nc); cc = np.exp(R.normal(0, 0.14, nc))[:, None] * np.array([0.062, 0.135, 0.036])
    X, Y, Z, RR, AZ, C = [], [], [], [], [], []
    for q in range(3): X.append(cx + np.cos(ca + q * 2.094) * cr); Y.append(cy + np.sin(ca + q * 2.094) * cr); Z.append(cz); RR.append(cr * 0.95); AZ.append(ca + q * 2.094); C.append(cc)
    X, Y, Z, RR, AZ, C = map(np.concatenate, (X, Y, Z, RR, AZ, C)); G = []
    for dx in (-T, 0, T):
        for dy in (-T, 0, T):
            k = (X + dx > -0.02) & (X + dx < T + 0.02) & (Y + dy > -0.02) & (Y + dy < T + 0.02); G.append((X[k] + dx, Y[k] + dy, Z[k], RR[k], AZ[k], C[k]))
    g = [np.concatenate(v) for v in zip(*G)]; d = discs(*g[:5], R.normal(0, 0.35, len(g[0])), g[5].astype(np.float32), np.clip(R.normal(0.9, 0.06, len(g[0])), 0, 1), 'clover'); d.data.materials.append(lm)
    bpy.ops.mesh.primitive_plane_add(size=T * 1.2, location=(T / 2, T / 2, 0)); bpy.context.object.data.materials.append(sm)
    cam = bpy.data.objects.new('c', bpy.data.cameras.new('c')); s.collection.objects.link(cam); cam.data.type = 'ORTHO'; cam.data.ortho_scale = T; cam.location = (T / 2, T / 2, 2); s.camera = cam
else:
    # the tuft atlas, seen from the side: eight cells of 0.16 x 0.08 m side by side (packed 4 x 2 after), rooted on the cell's floor, sown thinner toward the
    # cell's sides so nothing is cut off. 0-4 the mown sward (4 fine, matted), 5 thin and worn, 6 the long uncut tuft by a post, 7 clover among it
    CW, CH = 0.16, 0.08; s = setup(SIZE * 2, SIZE // 8, 200); lm = material(); allP = []
    for c in range(8):
        ox, oz = c * CW, 0.0
        n = [170, 190, 150, 180, 230, 60, 120, 110][c]
        x = np.clip(R.normal(0.5, 0.21, n * 3), 0, 1); x = x[(x > 0.1) & (x < 0.9)][:n]; n = len(x); x = x * CW; y = R.uniform(-0.012, 0.012, n)
        lng = c == 6; side = np.where(R.random(n) < 0.5 + 0.9 * (x / CW - 0.5), 0.0, np.pi); az = side + R.normal(0, 0.75, n)
        lying = R.random(n) < (0.12 if lng else 0.3)
        L = R.uniform(0.035, 0.085, n) * (1.15 if lng else 0.8 if c in (4, 5) else 1); w = R.uniform(0.0013, 0.0030, n) * (0.55 if c == 4 else 1)
        th0 = np.where(lying, R.uniform(0.7, 1.2, n), np.abs(R.normal(0.18, 0.2, n))); bend = np.where(lying, R.uniform(0.1, 0.6, n), R.uniform(0.2, 1.3, n) * (0.8 if lng else 1))
        cut = np.full(n, 0.077) if lng else np.clip(R.normal(0.043, 0.007, n), 0.02, 0.062) * (0.8 if c in (4, 5) else 1)
        # keep the arch inside the cell
        reach = np.abs(np.cos(az)) * L * 0.8; room = np.where(np.cos(az) > 0, CW * 0.97 - x, x - CW * 0.03); L = L * np.clip(room / np.maximum(reach, 1e-4), 0.35, 1)
        col = leafcol(n, np.clip(R.normal(0.5, 0.25, n), 0, 1), np.clip(R.normal(0.2 if c == 4 else 0.6, 0.15, n), 0, 1))
        raw = np.where(lying, 0, 0.35) + R.random(n); rank = np.argsort(np.argsort(raw)) / n
        P, t = blades(x, y, az, L, w, th0, bend, R.normal(0, 0.9, n), cut)
        P[..., 0] += ox; P[..., 2] += oz + 0.0004
        o = to_mesh(f'tuft{c}', P, t, col, rank); o.data.materials.append(lm)
        if c == 7:
            m = 42; a = R.random(m) * 6.283; q = np.repeat(np.arange(m), 3); th = a[q] + np.tile([0, 2.094, 4.189], m); r = R.uniform(0.004, 0.0065, m)[q]; X = np.clip(R.normal(0.5, 0.2, m), 0.12, 0.88)[q] * CW; Z = R.uniform(0.016, 0.042, m)[q]; Y = R.uniform(-0.018, 0.01, m)[q]
            d = discs(X + np.cos(th) * r + ox, Y + np.sin(th) * r, Z + oz, r * 0.95, th, R.normal(-0.5, 0.5, m * 3), (np.exp(R.normal(0, 0.14, m))[q][:, None] * np.array([0.062, 0.135, 0.036])).astype(np.float32), np.full(m * 3, 0.93), 'cl'); d.data.materials.append(lm)
        # its neighbours in the sward shade it from below and behind: a dark floor, out of the camera's sight
        bpy.ops.mesh.primitive_plane_add(size=1, location=(ox + CW / 2, 0, oz)); pl = bpy.context.object; pl.scale = (CW, 0.2, 1); pl.data.materials.append(material(True)); pl.visible_camera = False
    cam = bpy.data.objects.new('c', bpy.data.cameras.new('c')); s.collection.objects.link(cam); cam.data.type = 'ORTHO'; cam.data.ortho_scale = CW * 8; cam.location = (CW * 4, -1, CH / 2); cam.rotation_euler = (np.pi / 2, 0, 0); s.camera = cam
print('built', flush=True)
bpy.ops.render.render(write_still=False)
for f in sorted(os.listdir(OUT)):
    if f.startswith(WHAT + '_') and f.endswith('.exr'):
        im = bpy.data.images.load(os.path.join(OUT, f)); im.colorspace_settings.name = 'Non-Color'; a = np.empty(len(im.pixels), np.float32); im.pixels.foreach_get(a)
        np.save(os.path.join(OUT, f.rsplit('_', 1)[0] + '.npy'), a.reshape(im.size[1], im.size[0], -1).astype(np.float16)); bpy.data.images.remove(im); os.remove(os.path.join(OUT, f))
print('done', flush=True)
