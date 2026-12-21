"""Planos en perspectiva de la web: cada captura va en una pantalla flotante y la cámara la mira
desde un ángulo distinto (Blender 5.x, EEVEE).
Uso:  Blender -b --factory-startup --python scripts/promo_screens_blender.py -- <fotogramas> <salida> [plano…] [--test]"""
import bpy, math, os, sys
from mathutils import Vector

argv = sys.argv[sys.argv.index('--') + 1:]
SRC, OUT = argv[0], argv[1]
TEST = '--test' in argv
only = [a for a in argv[2:] if not a.startswith('--')]
PAPER = (0.9, 0.87, 0.81, 1)
# nombre, escena, primer fotograma, nº de fotogramas, (azimut, elevación, distancia) inicial y final, desplazamiento de la mirada
SHOTS = [
    ('a-logo',   '03-logo',     9, 81, (-30, 12, 30), (-18,  8, 26), (0, 0)),
    ('b-mapa',   '04-mapa',     9, 72, ( 32, -6, 29), ( 20, -2, 26), (0, 0)),
    ('c-qa',     '05-qa',       0, 78, (-12, -26, 30), (-6, -12, 26), (0, 0.6)),
    ('d-gear',   '06-gear',    15, 75, ( 18, 32, 31), ( 10, 20, 27), (0, -0.4)),
    ('e-family', '07-family', 180, 90, (-26,  8, 27), ( 26,  6, 27), (0, 0)),
]

for o in list(bpy.data.objects): bpy.data.objects.remove(o)
sc = bpy.context.scene
sc.render.engine = 'BLENDER_EEVEE'
sc.render.resolution_x, sc.render.resolution_y = 1920, 1080
sc.render.image_settings.file_format = 'JPEG'; sc.render.image_settings.quality = 93
sc.view_settings.view_transform = 'Standard'
try: sc.eevee.taa_render_samples = 24
except Exception: pass
world = bpy.data.worlds.new('w'); sc.world = world; world.use_nodes = True
world.node_tree.nodes['Background'].inputs[0].default_value = PAPER

def plane(name, w, h, y, mat):
    m = bpy.data.meshes.new(name)
    m.from_pydata([(-w/2, y, -h/2), (w/2, y, -h/2), (w/2, y, h/2), (-w/2, y, h/2)], [], [(0, 1, 2, 3)])
    m.uv_layers.new()
    for k, c in enumerate([(0, 0), (1, 0), (1, 1), (0, 1)]): m.uv_layers[0].data[k].uv = c
    o = bpy.data.objects.new(name, m); sc.collection.objects.link(o); m.materials.append(mat); return o

# la pantalla emite su imagen tal cual, sin que la luz de la escena le cambie el color
scr = bpy.data.materials.new('screen'); scr.use_nodes = True
nt = scr.node_tree; nt.nodes.clear()
tex = nt.nodes.new('ShaderNodeTexImage'); em = nt.nodes.new('ShaderNodeEmission'); out = nt.nodes.new('ShaderNodeOutputMaterial')
nt.links.new(tex.outputs['Color'], em.inputs['Color']); nt.links.new(em.outputs[0], out.inputs['Surface'])
def flat(name, col, rough=0.5):
    m = bpy.data.materials.new(name); m.use_nodes = True
    b = m.node_tree.nodes['Principled BSDF']; b.inputs['Base Color'].default_value = col; b.inputs['Roughness'].default_value = rough
    return m
plane('screen', 16, 9, 0, scr)
plane('bezel', 16.5, 9.5, 0.03, flat('bezel', (0.03, 0.03, 0.03, 1)))
for i in range(1, 8): plane('edge', 16.5, 9.5, 0.03 + i * 0.035, bpy.data.materials['bezel'])
plane('wall', 400, 400, 3.2, flat('paper', PAPER, 0.95))

def light(loc, energy, size):
    d = bpy.data.lights.new('l', 'AREA'); d.energy = energy; d.size = size
    o = bpy.data.objects.new('l', d); sc.collection.objects.link(o); o.location = loc
    o.rotation_euler = (Vector((0, 2, 0)) - Vector(loc)).to_track_quat('-Z', 'Y').to_euler()
light((-9, -16, 12), 2000, 10)
light((14, -14, -2), 500, 12)
cam_d = bpy.data.cameras.new('cam'); cam_d.lens = 50
cam = bpy.data.objects.new('cam', cam_d); sc.collection.objects.link(cam); sc.camera = cam
ease = lambda t: t * t * (3 - 2 * t)

for name, scene, first, n, c0, c1, off in SHOTS:
    if only and name not in only: continue
    os.makedirs(os.path.join(OUT, name), exist_ok=True)
    for f in ([n // 2] if TEST else range(n)):
        u = ease(f / (n - 1))
        az, el, dist = (math.radians(c0[0] + (c1[0] - c0[0]) * u), math.radians(c0[1] + (c1[1] - c0[1]) * u), c0[2] + (c1[2] - c0[2]) * u)
        look = Vector((off[0], 0, off[1]))
        pos = look + Vector((math.sin(az) * math.cos(el) * dist, -math.cos(az) * math.cos(el) * dist, math.sin(el) * dist))
        cam.location = pos
        cam.rotation_euler = (look - pos).to_track_quat('-Z', 'Y').to_euler()
        img = bpy.data.images.load(os.path.join(SRC, scene, f'{first + f:05d}.jpg'))
        tex.image = img
        sc.render.filepath = os.path.join(OUT, name, f'{f:05d}.jpg')
        bpy.ops.render.render(write_still=True)
        bpy.data.images.remove(img)
