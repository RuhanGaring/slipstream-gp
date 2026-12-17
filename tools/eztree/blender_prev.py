# Blender preview of a gen2.mjs bake (no browser, so no GPU lock): every variant built from
# out/prev<TAG>/<name>.json with the atlas, lit by a sun and a sky, rendered in Eevee.
#   blender -b -P blender_prev.py -- TAG [MODE] [names]
# MODE: line (all trees in a row, 35 m off), close (two trees from 9 m), mid (the mid models), far
# Writes out/prev<TAG>_<MODE>.jpg
import bpy, json, sys, os, math, glob, time
from mathutils import Vector
argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
TAG = argv[0] if argv else '6'; MODE = argv[1] if len(argv) > 1 else 'line'; ONLY = argv[2].split(',') if len(argv) > 2 else []
ROOT = 'E:/f1/tools/eztree/'
T0 = time.time()
bpy.ops.wm.read_factory_settings(use_empty=True)
sc = bpy.context.scene
for eng in ('BLENDER_EEVEE_NEXT', 'BLENDER_EEVEE'):
    try: sc.render.engine = eng; break
    except Exception: pass
sc.render.resolution_x, sc.render.resolution_y = 1600, 900
sc.render.image_settings.file_format = 'JPEG'; sc.render.image_settings.quality = 88
try: sc.eevee.taa_render_samples = 24
except Exception: pass
sc.view_settings.view_transform = 'AgX'
# sky and sun
w = bpy.data.worlds.new('w'); sc.world = w; w.use_nodes = True
nt = w.node_tree; bg = nt.nodes['Background']; sky = nt.nodes.new('ShaderNodeTexSky')
try: sky.sky_type = 'NISHITA'; sky.sun_elevation = math.radians(42); sky.sun_rotation = math.radians(150); sky.sun_disc = False
except Exception: pass
nt.links.new(sky.outputs[0], bg.inputs[0]); bg.inputs[1].default_value = 0.35
sun = bpy.data.lights.new('sun', 'SUN'); sun.energy = 4.0; sun.angle = math.radians(1.5)
so = bpy.data.objects.new('sun', sun); sc.collection.objects.link(so); so.rotation_euler = (math.radians(48), 0, math.radians(150 + 90))
# ground
bpy.ops.mesh.primitive_plane_add(size=600); g = bpy.context.object
gm = bpy.data.materials.new('g'); gm.use_nodes = True; gm.node_tree.nodes['Principled BSDF'].inputs['Base Color'].default_value = (0.09, 0.13, 0.04, 1); gm.node_tree.nodes['Principled BSDF'].inputs['Roughness'].default_value = 1; g.data.materials.append(gm)
# the tree material: atlas x vertex colour, alpha cut at 0.42, a little light through the leaves
img = bpy.data.images.load(ROOT + f'out/eztrees{TAG}_atlas.png'); img.alpha_mode = 'STRAIGHT'
m = bpy.data.materials.new('tree'); m.use_nodes = True
try: m.surface_render_method = 'DITHERED'
except Exception: m.blend_method = 'CLIP'
m.use_backface_culling = False
N = m.node_tree.nodes; L = m.node_tree.links; out = N['Material Output']; pb = N['Principled BSDF']
tx = N.new('ShaderNodeTexImage'); tx.image = img; tx.interpolation = 'Linear'
ca = N.new('ShaderNodeVertexColor'); ca.layer_name = 'Col'
mul = N.new('ShaderNodeMixRGB'); mul.blend_type = 'MULTIPLY'; mul.inputs[0].default_value = 1
L.new(tx.outputs['Color'], mul.inputs[1]); L.new(ca.outputs['Color'], mul.inputs[2]); L.new(mul.outputs[0], pb.inputs['Base Color'])
pb.inputs['Roughness'].default_value = 0.8
tr = N.new('ShaderNodeBsdfTranslucent'); L.new(mul.outputs[0], tr.inputs['Color'])
mx = N.new('ShaderNodeMixShader'); mx.inputs[0].default_value = 0.25; L.new(pb.outputs[0], mx.inputs[1]); L.new(tr.outputs[0], mx.inputs[2])
gt = N.new('ShaderNodeMath'); gt.operation = 'GREATER_THAN'; gt.inputs[1].default_value = 0.42; L.new(tx.outputs['Alpha'], gt.inputs[0])
tp = N.new('ShaderNodeBsdfTransparent'); mx2 = N.new('ShaderNodeMixShader'); L.new(gt.outputs[0], mx2.inputs[0]); L.new(tp.outputs[0], mx2.inputs[1]); L.new(mx.outputs[0], mx2.inputs[2])
L.new(mx2.outputs[0], out.inputs['Surface'])

files = sorted(glob.glob(ROOT + f'out/prev{TAG}/*.json'))
order = ['oak_large', 'oak_young', 'beech', 'ash', 'lime', 'plane', 'spruce_large', 'spruce_young', 'fir', 'scots_pine']
files.sort(key=lambda f: order.index(os.path.basename(f)[:-5]) if os.path.basename(f)[:-5] in order else 99)
if ONLY: files = [f for f in files if os.path.basename(f)[:-5] in ONLY]
HT = {'oak_large': 17, 'oak_young': 11, 'beech': 19, 'ash': 18, 'lime': 20, 'plane': 22, 'spruce_large': 24, 'spruce_young': 13, 'fir': 20, 'scots_pine': 21}
def build(d, key, x, y=0.0, rot=0.0):
    p = d['p']; nv = len(p) // 3; idx = d[key]
    used = sorted(set(idx)); remap = {v: k for k, v in enumerate(used)}
    verts = [(p[3 * v], -p[3 * v + 2], p[3 * v + 1]) for v in used]   # (y up -> z up)
    faces = [(remap[idx[k]], remap[idx[k + 1]], remap[idx[k + 2]]) for k in range(0, len(idx), 3)]
    me = bpy.data.meshes.new(d['name'] + key); me.from_pydata(verts, [], faces); me.update()
    uv = me.uv_layers.new(name='uv'); u = d['u']
    for poly in me.polygons:
        for li in poly.loop_indices:
            vi = used[me.loops[li].vertex_index]; uv.data[li].uv = (u[2 * vi], u[2 * vi + 1])
    col = me.color_attributes.new('Col', 'FLOAT_COLOR', 'POINT'); c = d['c']
    for k, v in enumerate(used): col.data[k].color = (c[3 * v], c[3 * v + 1], c[3 * v + 2], 1)
    n = d['n']
    try: me.normals_split_custom_set_from_vertices([(n[3 * v], -n[3 * v + 2], n[3 * v + 1]) for v in used])
    except Exception as e: print('normals', e)
    me.materials.append(m)
    ob = bpy.data.objects.new(d['name'], me); sc.collection.objects.link(ob)
    h = HT.get(d['name'], 15); ob.scale = (h, h, h); ob.location = (x, y, 0); ob.rotation_euler = (0, 0, rot)
    return ob, h
cam = bpy.data.cameras.new('c'); co = bpy.data.objects.new('c', cam); sc.collection.objects.link(co); sc.camera = co
def look(frm, to, lens=35):
    co.location = Vector(frm); d = Vector(to) - Vector(frm); co.rotation_euler = d.to_track_quat('-Z', 'Y').to_euler(); cam.lens = lens
key = {'line': 'i', 'close': 'i', 'mid': 'mid', 'far': 'far', 'midline': 'mid', 'grove': 'i', 'grovemid': 'mid'}[MODE]
data = [json.load(open(f)) for f in files]
print(f'loaded {len(data)} in {time.time() - T0:.1f}s', flush=True)
if MODE in ('line', 'mid', 'far', 'midline'):
    xs = 0; obs = []
    for d in data:
        h = HT.get(d['name'], 15); xs += h * 0.36; build(d, key, xs); xs += h * 0.36
    cx = xs / 2; dist = xs * 1.05 + 10
    look((cx, -dist, 4.5), (cx, 0, 9.0), 35)
elif MODE in ('grove', 'grovemid'):
    # a tree line as from the track: two staggered rows, variants mixed, sizes varied, camera at eye height
    import random; R = random.Random(5); k = 0
    for row, y0 in ((0, 0), (1, 9)):
        for i in range(14):
            d = data[R.randrange(len(data))]; ob, h = build(d, key, i * 8.5 + R.uniform(-2, 2) + row * 4, y0 + R.uniform(-2, 2), R.uniform(0, 6.28))
            s = R.uniform(0.7, 1.15); ob.scale = (h * s * R.uniform(0.9, 1.1), h * s * R.uniform(0.9, 1.1), h * s)
    look((55, -38, 1.3), (55, 0, 8), 28)
elif MODE == 'close':
    d0 = data[0]; build(d0, 'i', 0)
    if len(data) > 1: build(data[1], 'i', 12, 6)
    look((-4, -11, 2.2), (2, 0, 7.5), 22)
fn = ROOT + f'out/prev{TAG}_{MODE}' + ('_' + '_'.join(ONLY) if ONLY else '') + '.jpg'
sc.render.filepath = fn; bpy.ops.render.render(write_still=True)
print('wrote', fn, f'{time.time() - T0:.1f}s', flush=True)
