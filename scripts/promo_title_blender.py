"""Cabecera 3D del vídeo de presentación: el ojo y el rótulo como piezas con grosor (Blender 5.x, EEVEE).
Uso:  Blender -b --factory-startup --python scripts/promo_title_blender.py -- <carpeta> [f1,f2,… | inicio-fin]
Cada fotograma se coloca a mano y se renderiza; 30 fps, 4 s."""
import bpy, math, os, sys
from mathutils import Vector

argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
OUT = argv[0]
FPS, SECONDS = 30, 5.0
TOTAL = int(FPS * SECONDS)
if len(argv) > 1 and ',' in argv[1]: FRAMES = [int(v) for v in argv[1].split(',')]
elif len(argv) > 1: a, b = argv[1].split('-'); FRAMES = list(range(int(a), int(b) + 1))
else: FRAMES = list(range(TOTAL))
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PAPER = (0.9, 0.87, 0.81, 1)

for o in list(bpy.data.objects): bpy.data.objects.remove(o)
sc = bpy.context.scene
sc.render.engine = 'BLENDER_EEVEE'
sc.render.resolution_x, sc.render.resolution_y = 1920, 1080
sc.render.image_settings.file_format = 'JPEG'
sc.render.image_settings.quality = 94
sc.view_settings.view_transform = 'Standard'
try: sc.eevee.taa_render_samples = 24
except Exception: pass
world = bpy.data.worlds.new('w'); sc.world = world; world.use_nodes = True
world.node_tree.nodes['Background'].inputs[0].default_value = PAPER
world.node_tree.nodes['Background'].inputs[1].default_value = 0.75

def image_mat(name, path, tint=None):
    """Material recortado por el alfa de la imagen; con tint, la silueta va de un solo color (el canto)."""
    m = bpy.data.materials.new(name); m.use_nodes = True
    nt = m.node_tree; b = nt.nodes['Principled BSDF']
    tex = nt.nodes.new('ShaderNodeTexImage'); tex.image = bpy.data.images.load(path, check_existing=True)
    tex.extension = 'CLIP'
    cut = nt.nodes.new('ShaderNodeMath'); cut.operation = 'GREATER_THAN'; cut.inputs[1].default_value = 0.5
    nt.links.new(tex.outputs['Alpha'], cut.inputs[0]); nt.links.new(cut.outputs[0], b.inputs['Alpha'])
    if tint: b.inputs['Base Color'].default_value = tint
    else: nt.links.new(tex.outputs['Color'], b.inputs['Base Color'])
    b.inputs['Roughness'].default_value = 0.42
    try: m.surface_render_method = 'DITHERED'
    except Exception: m.blend_method = 'CLIP'
    return m

def slab(name, path, w, h, depth, layers=28):
    """Una imagen con grosor: capas apiladas; la de delante lleva el color, las demás hacen de canto."""
    root = bpy.data.objects.new(name, None); sc.collection.objects.link(root)
    face, edge = image_mat(name + '-f', path), image_mat(name + '-e', path, (0.045, 0.045, 0.045, 1))
    for i in range(layers):
        mesh = bpy.data.meshes.new(name)
        mesh.from_pydata([(-w/2, 0, -h/2), (w/2, 0, -h/2), (w/2, 0, h/2), (-w/2, 0, h/2)], [], [(0, 1, 2, 3)])
        mesh.uv_layers.new(); uv = mesh.uv_layers[0].data
        for k, c in enumerate([(0, 0), (1, 0), (1, 1), (0, 1)]): uv[k].uv = c
        o = bpy.data.objects.new(name, mesh); sc.collection.objects.link(o)
        o.parent = root; o.location.y = depth * i / (layers - 1)
        mesh.materials.append(face if i == 0 else edge)
    return root

eye = slab('eye', os.path.join(ROOT, 'assets/mask.png'), 2.6, 2.6, 0.34)
word = slab('word', os.path.join(ROOT, 'assets/wordmark.png'), 6.2, 6.2 * 480 / 1717, 0.22)

# «recap», texto 3D de verdad
font = bpy.data.fonts.load('/System/Library/Fonts/Supplemental/Arial Rounded Bold.ttf')
cu = bpy.data.curves.new('recap', 'FONT'); cu.body = 'recap'; cu.font = font
cu.extrude = 0.09; cu.bevel_depth = 0.012; cu.shear = 0.18; cu.size = 1.25; cu.align_x = 'LEFT'
recap = bpy.data.objects.new('recap', cu); sc.collection.objects.link(recap)
recap.rotation_euler = (math.radians(90), 0, 0)
ink = bpy.data.materials.new('ink'); ink.use_nodes = True
ink.node_tree.nodes['Principled BSDF'].inputs['Base Color'].default_value = (0.045, 0.045, 0.045, 1)
ink.node_tree.nodes['Principled BSDF'].inputs['Roughness'].default_value = 0.4
cu.materials.append(ink)

# suelo de papel que recoge la sombra
mesh = bpy.data.meshes.new('floor'); S = 60
mesh.from_pydata([(-S, -S, 0), (S, -S, 0), (S, S, 0), (-S, S, 0)], [], [(0, 1, 2, 3)])
floor = bpy.data.objects.new('floor', mesh); sc.collection.objects.link(floor); floor.location.z = -1.5
fm = bpy.data.materials.new('paper'); fm.use_nodes = True
fm.node_tree.nodes['Principled BSDF'].inputs['Base Color'].default_value = PAPER
fm.node_tree.nodes['Principled BSDF'].inputs['Roughness'].default_value = 0.9
mesh.materials.append(fm)

def light(kind, loc, energy, size=None, color=(1, 1, 1)):
    d = bpy.data.lights.new(kind, kind); d.energy = energy; d.color = color
    if size: d.size = size
    o = bpy.data.objects.new(kind, d); sc.collection.objects.link(o); o.location = loc
    o.rotation_euler = (Vector((0, 0, 0)) - Vector(loc)).to_track_quat('-Z', 'Y').to_euler()
    return o
light('AREA', (-5, -8, 7), 520, 8)
light('AREA', (7, -6, 3), 160, 6)
red = light('AREA', (0, -3, 0.5), 0, 3, (1, 0.05, 0.1))

cam_d = bpy.data.cameras.new('cam'); cam_d.lens = 62
cam = bpy.data.objects.new('cam', cam_d); sc.collection.objects.link(cam); sc.camera = cam

clamp = lambda v: max(0.0, min(1.0, v))
def back(t):  # sale con un pequeño rebote
    t = clamp(t) - 1; s = 1.9
    return t * t * ((s + 1) * t + s) + 1
ease = lambda t: 1 - (1 - clamp(t)) ** 3

os.makedirs(OUT, exist_ok=True)
for f in FRAMES:
    t = f / FPS
    # el ojo llega girando sobre sí mismo y se planta; luego se aparta para dejar sitio al rótulo
    e = back(t / 1.1)
    side = ease((t - 1.0) / 0.8)
    eye.location = (-4.35 * side, 0, 0.0)
    eye.rotation_euler = (0, math.radians(200) * (1 - ease(t / 1.2)), math.radians(-250) * (1 - e))
    s = 0.2 + 0.8 * e
    s *= 1 - 0.2 * side
    eye.scale = (s, s, s)
    w = back((t - 1.15) / 0.75)
    word.location = (0.55 - 3.2 * (1 - w), 0.6 * (1 - w), 0.02)
    word.scale = (max(w, 0.001),) * 3
    r = back((t - 2.35) / 0.6)
    recap.location = (3.9, 0, -0.5 - 2.5 * (1 - r))
    recap.scale = (max(r, 0.001),) * 3
    # cuatro planos, con corte seco entre ellos
    if t < 1.1:      # 1. primer plano del ojo, de frente y algo bajo
        u = t / 1.1
        pos, look, lens = Vector((1.3 - 0.7 * u, -6.8 - 1.6 * u, -0.6 + 0.3 * u)), Vector((0, 0, 0)), 50
    elif t < 2.3:    # 2. contrapicado lateral: se ve el grosor mientras entra el rótulo
        u = (t - 1.1) / 1.2
        pos, look, lens = Vector((-11.5 + 1.2 * u, -6.0 - 1.2 * u, -1.05 + 0.2 * u)), Vector((-0.6, 0, 0.05)), 45
    elif t < 3.4:    # 3. picado que viaja sobre las letras mientras sube «recap»
        u = (t - 2.3) / 1.1
        x = -2.5 + 6.5 * u
        pos, look, lens = Vector((x, -5.2, 5.6)), Vector((x + 0.6, 0, -0.25)), 40
    else:            # 4. plano general de frente, acercándose despacio
        u = ease((t - 3.4) / 1.6)
        az = math.radians(8 - 12 * u); dist = 26 - 2.8 * u
        look = Vector((1.05, 0, -0.15))
        pos, lens = look + Vector((math.sin(az) * dist, -math.cos(az) * dist, 1.0 - 0.4 * u)), 62
    cam_d.lens = lens
    cam.location = pos
    cam.rotation_euler = (look - pos).to_track_quat('-Z', 'Y').to_euler()
    # destello rojo al plantarse el rótulo
    red.data.energy = 420 * max(0, 1 - abs(t - 2.75) / 0.35)
    sc.render.filepath = os.path.join(OUT, f'{f:05d}.jpg')
    bpy.ops.render.render(write_still=True)
