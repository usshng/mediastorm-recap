"""El cohete de 粉丝问答 recorriendo la línea temporal, en 3D (Blender 5.x, EEVEE).
Uso:
  Blender -b --factory-startup --python scripts/rocket_blender.py -- <carpeta> [inicio fin | f1,f2,...] [fps]
Lee video/blender/events.json (lo prepara el paso de datos) y escribe PNG 1920x1080.
Nada se anima con fotogramas clave: cada fotograma se coloca a mano y se renderiza."""
import bpy, bmesh, json, math, os, random, sys
from mathutils import Vector

argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
OUT = argv[0] if argv else '/tmp/rocket'
FPS = int(argv[2]) if len(argv) > 2 else 60
SECONDS = 17.0
TOTAL = int(FPS * SECONDS)
if len(argv) > 1 and ',' in argv[1]:
    FRAMES = [int(v) for v in argv[1].split(',')]
elif len(argv) > 1 and '-' in argv[1]:
    a, b = argv[1].split('-')
    FRAMES = list(range(int(a), int(b) + 1))
else:
    FRAMES = list(range(TOTAL))

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DATA = json.load(open(os.path.join(ROOT, 'video/blender/events.json'), encoding='utf-8'))
FONT_CJK = bpy.data.fonts.load('/System/Library/Fonts/Supplemental/Arial Unicode.ttf')
try:
    FONT_NUM = bpy.data.fonts.load('/System/Library/Fonts/Supplemental/Arial Black.ttf')
except Exception:
    FONT_NUM = FONT_CJK

U = 4.0                      # unidades por año
Y0 = DATA['start']
NOW = DATA['now']
X = lambda year: (year - Y0) * U
X_END = X(NOW)
SEG = 0.95                   # segundos por año
T_GO = 0.9                   # encendido antes de salir
NODES = [float(y) for y in range(Y0, int(NOW) + 1)] + [NOW]
T_ARRIVE = T_GO + SEG * (len(NODES) - 1)

random.seed(7)
for o in list(bpy.data.objects):
    bpy.data.objects.remove(o, do_unlink=True)
scene = bpy.context.scene
col = scene.collection


def lin(h):
    """#rrggbb sRGB -> lineal RGBA."""
    c = [int(h[i:i + 2], 16) / 255 for i in (1, 3, 5)]
    return tuple(v / 12.92 if v <= 0.04045 else ((v + 0.055) / 1.055) ** 2.4 for v in c) + (1.0,)


def mat(name, color, rough=0.5, metal=0.0, emit=None, strength=0.0, coat=0.0, alpha=1.0):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    b = m.node_tree.nodes['Principled BSDF']
    b.inputs['Base Color'].default_value = lin(color)
    b.inputs['Roughness'].default_value = rough
    b.inputs['Metallic'].default_value = metal
    b.inputs['Coat Weight'].default_value = coat
    b.inputs['Alpha'].default_value = alpha
    if emit:
        b.inputs['Emission Color'].default_value = lin(emit)
        b.inputs['Emission Strength'].default_value = strength
    return m


def add(name, mesh, material=None, parent=None, smooth=False):
    o = bpy.data.objects.new(name, mesh)
    col.objects.link(o)
    if material:
        mesh.materials.append(material)
    if smooth:
        for p in mesh.polygons:
            p.use_smooth = True
    if parent:
        o.parent = parent
    return o


def empty(name, parent=None):
    o = bpy.data.objects.new(name, None)
    col.objects.link(o)
    if parent:
        o.parent = parent
    return o


def lathe(name, profile, material, parent=None, seg=64, split=True):
    """Sólido de revolución alrededor del eje X. profile: [(x, radio)]."""
    bm = bmesh.new()
    rings = []
    for x, r in profile:
        rings.append([bm.verts.new((x, r * math.cos(2 * math.pi * k / seg), r * math.sin(2 * math.pi * k / seg))) for k in range(seg)])
    for a, b in zip(rings, rings[1:]):
        for k in range(seg):
            bm.faces.new((a[k], a[(k + 1) % seg], b[(k + 1) % seg], b[k]))
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-5)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    o = add(name, me, material, parent, smooth=True)
    if split:
        mod = o.modifiers.new('aristas', 'EDGE_SPLIT')
        mod.split_angle = math.radians(35)
    return o


def box(name, size, material, parent=None, loc=(0, 0, 0)):
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1)
    for v in bm.verts:
        v.co = Vector((v.co.x * size[0], v.co.y * size[1], v.co.z * size[2]))
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    o = add(name, me, material, parent)
    o.location = loc
    return o


def text(name, body, size, material, parent=None, loc=(0, 0, 0), font=None, extrude=0.0, bevel=0.0, align='CENTER'):
    cu = bpy.data.curves.new(name, 'FONT')
    cu.body = body
    cu.font = font or FONT_CJK
    cu.size = size
    cu.align_x = align
    cu.extrude = extrude
    cu.bevel_depth = bevel
    cu.bevel_resolution = 2
    o = bpy.data.objects.new(name, cu)
    col.objects.link(o)
    cu.materials.append(material)
    o.rotation_euler = (math.pi / 2, 0, 0)  # de pie, mirando a la cámara (-Y)
    o.visible_shadow = False  # los rótulos no manchan las montañas con su sombra
    o.location = loc
    if parent:
        o.parent = parent
    return o


# ---------- materiales ----------
M_WHITE = mat('esmalte blanco', '#f4f1ea', rough=0.22, coat=1.0)
M_RED = mat('esmalte rojo', '#e1001a', rough=0.25, coat=1.0)
M_BLACK = mat('panel negro', '#0b0b0c', rough=0.18, coat=1.0)
M_METAL = mat('tobera', '#3a3d44', rough=0.3, metal=1.0)
M_LINE = mat('linea', '#ffffff', emit='#fff4ec', strength=9.0)
M_HALO = mat('halo rojo', '#e1001a', emit='#ff2a3c', strength=5.0, alpha=0.35)
M_RAIL = mat('rail', '#1c2c52', emit='#6f88c8', strength=0.35, rough=0.6)
M_TEXT = mat('texto', '#f3f0e9', emit='#f3f0e9', strength=1.6)
M_SOFT = mat('texto tenue', '#9fb0d8', emit='#9fb0d8', strength=0.9)
M_RING = mat('aro rojo', '#e1001a', emit='#e1001a', strength=2.2, rough=0.3)
M_STEM = mat('tallo', '#f3f0e9', emit='#f3f0e9', strength=1.0)
M_PLEA = mat('peticion', '#ff5a66', emit='#ff3b4a', strength=5.0)


# ---------- cohete (morro hacia +X) ----------
rocket = empty('cohete')
tilt = empty('balanceo', rocket)
lathe('cuerpo', [(-0.92, 0.27), (-0.84, 0.335), (-0.5, 0.35), (0.5, 0.35), (0.56, 0.345)], M_WHITE, tilt)
lathe('morro', [(0.56, 0.345), (0.72, 0.33), (0.88, 0.285), (1.02, 0.22), (1.13, 0.145), (1.2, 0.08), (1.235, 0.035), (1.245, 0.0)], M_RED, tilt, split=False)
lathe('aro morro', [(0.5, 0.352), (0.5, 0.366), (0.56, 0.366), (0.56, 0.352)], M_METAL, tilt)
lathe('panel', [(-0.46, 0.351), (-0.46, 0.357), (0.36, 0.357), (0.36, 0.351)], M_BLACK, tilt)
lathe('aro cola', [(-0.86, 0.33), (-0.86, 0.36), (-0.78, 0.36), (-0.78, 0.345)], M_RED, tilt)
lathe('tobera', [(-0.92, 0.2), (-1.0, 0.19), (-1.1, 0.23), (-1.2, 0.3), (-1.2, 0.27), (-1.1, 0.2), (-1.0, 0.16), (-0.92, 0.17)], M_METAL, tilt)

# aletas: perfil en flecha, extruido
def fin(angle):
    pts = [(-0.3, 0.33), (-0.62, 0.78), (-1.08, 0.86), (-0.96, 0.33)]
    bm = bmesh.new()
    th = 0.035
    front = [bm.verts.new((x, -th, r)) for x, r in pts]
    back = [bm.verts.new((x, th, r)) for x, r in pts]
    bm.faces.new(front)
    bm.faces.new(reversed(back))
    for i in range(4):
        j = (i + 1) % 4
        bm.faces.new((front[i], back[i], back[j], front[j]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    me = bpy.data.meshes.new('aleta')
    bm.to_mesh(me)
    bm.free()
    o = add('aleta', me, M_RED, tilt)
    o.rotation_euler = (angle, 0, 0)
    bev = o.modifiers.new('bisel', 'BEVEL')
    bev.width = 0.018
    bev.segments = 3
for a in (40, 140, 220, 320):
    fin(math.radians(a))

# calcomanía STORM CREW, curvada sobre el panel, de cara a la cámara
def decal():
    img = bpy.data.images.load(os.path.join(ROOT, 'assets/crew.png'))
    w = 0.70
    ang = (w * img.size[1] / img.size[0]) / 0.36 / 2
    bm = bmesh.new()
    uv = bm.loops.layers.uv.new('uv')
    n = 16
    for i in range(n):
        a0, a1 = -ang + 2 * ang * i / n, -ang + 2 * ang * (i + 1) / n
        quad = [(-w / 2, a0), (w / 2, a0), (w / 2, a1), (-w / 2, a1)]
        vs = [bm.verts.new((x - 0.05, -0.3595 * math.cos(a), 0.3595 * math.sin(a))) for x, a in quad]
        f = bm.faces.new(vs)
        for loop, (x, a) in zip(f.loops, quad):
            loop[uv].uv = ((x + w / 2) / w, (a + ang) / (2 * ang))
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-5)
    me = bpy.data.meshes.new('calcomania')
    bm.to_mesh(me)
    bm.free()
    m = bpy.data.materials.new('calcomania')
    m.use_nodes = True
    nt = m.node_tree
    b = nt.nodes['Principled BSDF']
    tex = nt.nodes.new('ShaderNodeTexImage')
    tex.image = img
    b.inputs['Base Color'].default_value = (1, 1, 1, 1)
    b.inputs['Emission Color'].default_value = (1, 1, 1, 1)
    b.inputs['Emission Strength'].default_value = 1.4
    b.inputs['Roughness'].default_value = 0.3
    nt.links.new(tex.outputs['Alpha'], b.inputs['Alpha'])
    add('calcomania', me, m, tilt, smooth=True)
decal()

# llama: gradiente a lo largo del eje, del blanco al rojo transparente
def flame_mat(name, stops, power):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    nt = m.node_tree
    nt.nodes.clear()
    tc = nt.nodes.new('ShaderNodeTexCoord')
    sep = nt.nodes.new('ShaderNodeSeparateXYZ')
    mul = nt.nodes.new('ShaderNodeMath')
    mul.operation = 'MULTIPLY'
    mul.inputs[1].default_value = -1.0
    ramp = nt.nodes.new('ShaderNodeValToRGB')
    ramp.color_ramp.elements[0].position = stops[0][0]
    ramp.color_ramp.elements[0].color = stops[0][1]
    ramp.color_ramp.elements[1].position = stops[-1][0]
    ramp.color_ramp.elements[1].color = stops[-1][1]
    for pos, c in stops[1:-1]:
        e = ramp.color_ramp.elements.new(pos)
        e.color = c
    em = nt.nodes.new('ShaderNodeEmission')
    em.inputs['Strength'].default_value = power
    tr = nt.nodes.new('ShaderNodeBsdfTransparent')
    mix = nt.nodes.new('ShaderNodeMixShader')
    out = nt.nodes.new('ShaderNodeOutputMaterial')
    nt.links.new(tc.outputs['Object'], sep.inputs[0])
    nt.links.new(sep.outputs['X'], mul.inputs[0])
    nt.links.new(mul.outputs[0], ramp.inputs['Fac'])
    nt.links.new(ramp.outputs['Color'], em.inputs['Color'])
    nt.links.new(ramp.outputs['Alpha'], mix.inputs['Fac'])
    nt.links.new(tr.outputs[0], mix.inputs[1])
    nt.links.new(em.outputs[0], mix.inputs[2])
    nt.links.new(mix.outputs[0], out.inputs['Surface'])
    return m

flame = empty('llama', tilt)
flame.location = (-1.16, 0, 0)
C = lambda h, a: lin(h)[:3] + (a,)
lathe('llama fuera', [(0.0, 0.2), (-0.25, 0.27), (-0.7, 0.22), (-1.3, 0.11), (-1.9, 0.0)],
      flame_mat('llama fuera', [(0.0, C('#ffb14a', 0.95)), (0.3, C('#ff5a1f', 0.8)), (0.7, C('#e1001a', 0.35)), (1.0, C('#e1001a', 0.0))], 9.0),
      flame, seg=32, split=False)
lathe('llama dentro', [(0.02, 0.12), (-0.2, 0.15), (-0.6, 0.09), (-1.0, 0.0)],
      flame_mat('llama dentro', [(0.0, C('#ffffff', 1.0)), (0.45, C('#fff0b0', 0.9)), (1.0, C('#ffb14a', 0.0))], 22.0),
      flame, seg=24, split=False)
glow = bpy.data.objects.new('luz llama', bpy.data.lights.new('luz llama', 'POINT'))
col.objects.link(glow)
glow.parent = tilt
glow.location = (-1.7, 0, 0)
glow.data.color = (1.0, 0.45, 0.2)
glow.data.shadow_soft_size = 0.3


# ---------- línea temporal ----------
def tube(name, r, material):
    """Tubo de longitud 1 a lo largo de +X con el origen en su extremo."""
    return lathe(name, [(0, r), (1, r)], material, seg=16, split=False)

rail = tube('rail', 0.022, M_RAIL)
rail.scale.x = X(NOW + 0.3)
line = tube('linea', 0.045, M_LINE)
halo = tube('halo', 0.1, M_HALO)

for year in range(Y0, int(NOW) + 2):
    box('marca', (0.03, 0.03, 0.34), M_SOFT, loc=(X(year), 0, -0.2))
    text('año', str(year), 0.3, M_SOFT, loc=(X(year) + 0.12, 0, -0.62), font=FONT_NUM, align='LEFT')

# Años gigantes detrás de la línea: se encienden cuando pasa el cohete.
BIG = []
for year in range(Y0, int(NOW) + 1):
    m = mat(f'año {year}', '#1a2a52', rough=0.35, metal=0.6, emit='#8fb0ff', strength=0.0)
    span = min(year + 1, NOW + 0.3) - year
    o = text(f'gigante {year}', str(year), 1.5, m, loc=(X(year) + 2.0, 4.5, 0.55), font=FONT_NUM, extrude=0.22)
    BIG.append((year, m.node_tree.nodes['Principled BSDF'].inputs['Emission Strength']))

# Q&A: discos con su portada, sobre un tallo. Hitos: punto en la línea y rótulo debajo.
POPS = []
qa_i = ms_i = 0
for ev in DATA['events']:
    x = X(ev['year'])
    root = empty('evento')
    root.location = (x, 0, 0)
    if ev['qa']:
        h = (1.55, 2.75, 2.15)[qa_i % 3]
        depth = (0.0, 0.5, -0.35)[qa_i % 3]
        qa_i += 1
        bm = bmesh.new()
        uv = bm.loops.layers.uv.new('uv')
        vs = [bm.verts.new((0.5 * math.cos(2 * math.pi * k / 64), 0.5 * math.sin(2 * math.pi * k / 64), 0)) for k in range(64)]
        f = bm.faces.new(vs)
        for loop in f.loops:
            loop[uv].uv = (loop.vert.co.x + 0.5, loop.vert.co.y + 0.5)
        me = bpy.data.meshes.new('disco')
        bm.to_mesh(me)
        bm.free()
        m = bpy.data.materials.new('portada')
        m.use_nodes = True
        nt = m.node_tree
        b = nt.nodes['Principled BSDF']
        tex = nt.nodes.new('ShaderNodeTexImage')
        tex.image = bpy.data.images.load(ev['img'])
        nt.links.new(tex.outputs['Color'], b.inputs['Base Color'])
        nt.links.new(tex.outputs['Color'], b.inputs['Emission Color'])
        b.inputs['Emission Strength'].default_value = 0.85
        b.inputs['Roughness'].default_value = 0.4
        head = empty('cabeza', root)
        head.location = (0, depth, h)
        d = add('disco', me, m, head)
        d.rotation_euler = (math.pi / 2, 0, 0)
        ring = lathe('aro', [(-0.04, 0.5), (-0.04, 0.56), (0.04, 0.56), (0.04, 0.5), (-0.04, 0.5)], M_RING, head, seg=64)
        ring.rotation_euler = (0, 0, math.pi / 2)  # eje del aro hacia la cámara
        stem = box('tallo', (0.022, 0.022, h - 0.56), M_STEM, root, loc=(0, depth / 2, (h - 0.56) / 2))
        stem.rotation_euler = (-math.atan2(depth, h), 0, 0) if depth else (0, 0, 0)
        lathe('nudo', [(-0.09, 0.0), (-0.06, 0.07), (0, 0.09), (0.06, 0.07), (0.09, 0.0)], M_RING, root, seg=24, split=False)
        text('rotulo', ev['label'], 0.3, M_TEXT, head, loc=(0, 0, 0.7), extrude=0.01)
        for o in (d, ring, stem):
            o.visible_shadow = False
        POPS.append((x, root, True))
    else:
        row = ms_i % 3
        ms_i += 1
        z = -1.15 - row * 0.5
        lathe('punto', [(-0.07, 0.0), (-0.05, 0.05), (0, 0.07), (0.05, 0.05), (0.07, 0.0)], M_TEXT, root, seg=24, split=False)
        box('guia', (0.014, 0.014, -z - 0.2), M_SOFT, root, loc=(0, 0, (z + 0.2) / 2 - 0.02))
        lathe('bola', [(-0.06, 0.0), (-0.04, 0.045), (0, 0.06), (0.04, 0.045), (0.06, 0.0)], M_TEXT, root, seg=20, split=False).location = (0, 0, z + 0.1)
        text('hito', ev['label'], 0.27, M_TEXT, root, loc=(0.16, 0, z), align='LEFT', extrude=0.01)
        POPS.append((x, root, False))

plea = text('peticion', 'Tim，Q&A 别停更！', 0.62, M_PLEA, loc=(X_END + 2.6, 0, 0.75), extrude=0.03, align='LEFT')
plea.rotation_euler = (math.pi / 2, 0, 0)


# ---------- Marte: tres cordilleras de pocas caras ----------
def ridge(name, y, depth, base, peak, color, seed, step):
    rnd = random.Random(seed)
    bm = bmesh.new()
    nx, ny = int(150 / step), 5
    grid = []
    for i in range(nx + 1):
        rowv = []
        crest = peak * (0.35 + 0.65 * rnd.random()) * (1.0 if i % 2 else 0.55)
        for j in range(ny + 1):
            f = math.sin(math.pi * j / ny) ** 1.4
            jitter = (rnd.random() - 0.5) * step * 0.6
            rowv.append(bm.verts.new((-45 + i * step + jitter, y + depth * (j / ny - 0.5), base + crest * f * (0.7 + 0.5 * rnd.random()))))
        grid.append(rowv)
    for i in range(nx):
        for j in range(ny):
            a, b, c, d = grid[i][j], grid[i + 1][j], grid[i + 1][j + 1], grid[i][j + 1]
            if (i + j) % 2:
                bm.faces.new((a, b, c)); bm.faces.new((a, c, d))
            else:
                bm.faces.new((a, b, d)); bm.faces.new((b, c, d))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    add(name, me, mat(name, color, rough=0.85))

ridge('sierra lejana', 36, 16, -6.0, 12.0, '#4a1626', 1, 3.6)
ridge('sierra media', 23, 14, -6.0, 8.0, '#a3232a', 2, 2.8)
ridge('sierra cercana', 12, 12, -6.0, 4.6, '#e0452a', 3, 2.2)
ridge('primer plano', -27, 12, -6.5, 3.4, '#5c1622', 4, 2.4)
floor = box('suelo', (300, 160, 0.2), mat('suelo', '#b8321f', rough=0.9), loc=(30, 10, -6.0))

# estrellas
bm = bmesh.new()
for _ in range(900):
    p = Vector((random.uniform(-150, 210), random.uniform(85, 110), random.uniform(-25, 95)))
    s = random.choice((0.05, 0.06, 0.08, 0.1, 0.15))
    vs = [bm.verts.new(p + Vector(d) * s) for d in ((0, 0, 1), (1, 0, 0), (0, 0, -1), (-1, 0, 0))]
    bm.faces.new(vs)
me = bpy.data.meshes.new('estrellas')
bm.to_mesh(me)
bm.free()
add('estrellas', me, mat('estrellas', '#ffffff', emit='#dfe8ff', strength=6.0))


# ---------- mundo, luces, cámara ----------
world = bpy.data.worlds.new('noche')
world.use_nodes = True
scene.world = world
nt = world.node_tree
nt.nodes.clear()
tc = nt.nodes.new('ShaderNodeTexCoord')
sep = nt.nodes.new('ShaderNodeSeparateXYZ')
ramp = nt.nodes.new('ShaderNodeValToRGB')
ramp.color_ramp.elements[0].position = 0.42
ramp.color_ramp.elements[0].color = lin('#182a52')
ramp.color_ramp.elements[1].position = 0.75
ramp.color_ramp.elements[1].color = lin('#050a16')
bg = nt.nodes.new('ShaderNodeBackground')
bg.inputs['Strength'].default_value = 1.0
wout = nt.nodes.new('ShaderNodeOutputWorld')
mapn = nt.nodes.new('ShaderNodeMath')
mapn.operation = 'MULTIPLY_ADD'
mapn.inputs[1].default_value = 0.5
mapn.inputs[2].default_value = 0.5
nt.links.new(tc.outputs['Generated'], sep.inputs[0])
nt.links.new(sep.outputs['Z'], mapn.inputs[0])
nt.links.new(mapn.outputs[0], ramp.inputs['Fac'])
nt.links.new(ramp.outputs['Color'], bg.inputs['Color'])
nt.links.new(bg.outputs[0], wout.inputs['Surface'])

def light(name, kind, energy, color, rot=None, loc=None, size=None, parent=None):
    d = bpy.data.lights.new(name, kind)
    d.energy = energy
    d.color = color
    if size and kind == 'AREA':
        d.size = size
    o = bpy.data.objects.new(name, d)
    col.objects.link(o)
    if rot:
        o.rotation_euler = [math.radians(v) for v in rot]
    if loc:
        o.location = loc
    if parent:
        o.parent = parent
    return o

light('sol', 'SUN', 3.2, (1.0, 0.93, 0.86), rot=(52, 0, -38))
light('contra', 'SUN', 1.6, (0.45, 0.6, 1.0), rot=(-60, 0, 150))
key = light('principal', 'AREA', 260, (1.0, 0.97, 0.94), loc=(1.5, -4.0, 3.0), size=4, parent=rocket)
key.rotation_euler = (math.radians(55), 0, math.radians(18))
rim = light('borde', 'AREA', 220, (0.5, 0.65, 1.0), loc=(-1.0, 3.5, 1.5), size=3, parent=rocket)
rim.rotation_euler = (math.radians(-110), 0, 0)

cam = bpy.data.objects.new('camara', bpy.data.cameras.new('camara'))
col.objects.link(cam)
scene.camera = cam
cam.data.clip_end = 400
cam.data.dof.use_dof = True

r = scene.render
r.engine = 'BLENDER_EEVEE'
r.resolution_x, r.resolution_y, r.resolution_percentage = 1920, 1080, 100
r.image_settings.file_format = 'PNG'
r.image_settings.color_mode = 'RGB'
r.image_settings.compression = 15
r.film_transparent = False
scene.eevee.taa_render_samples = 32
scene.view_settings.view_transform = 'Standard'
try:
    scene.view_settings.look = 'None'
except Exception:
    pass


# ---------- animación ----------
clamp = lambda v, a=0.0, b=1.0: max(a, min(b, v))
smooth = lambda t: (lambda u: u * u * (3 - 2 * u))(clamp(t))
smoother = lambda t: (lambda u: u * u * u * (u * (u * 6 - 15) + 10))(clamp(t))
mix = lambda a, b, k: a + (b - a) * k
vmix = lambda a, b, k: Vector(a).lerp(Vector(b), k)

def rocket_x(t):
    """Avanza año a año: acelera al salir de cada uno y frena un poco al llegar."""
    s = (t - T_GO) / SEG
    if s <= 0:
        return X(NODES[0])
    i = int(s)
    if i >= len(NODES) - 1:
        return X(NODES[-1])
    k = s - i
    g = 0.45 * k + 0.55 * smooth(k)
    return X(mix(NODES[i], NODES[i + 1], g))

def when(x):
    lo, hi = 0.0, T_ARRIVE
    for _ in range(40):
        m = (lo + hi) / 2
        if rocket_x(m) < x:
            lo = m
        else:
            hi = m
    return hi

PASS = [(when(x), root, qa) for x, root, qa in POPS]

def back(t):
    t = clamp(t)
    return 1 + 2.7 * (t - 1) ** 3 + 1.7 * (t - 1) ** 2

def look(o, target):
    o.rotation_euler = (Vector(target) - o.location).to_track_quat('-Z', 'Y').to_euler()

MID = X_END / 2 + 4.5
WIDE_POS = (MID, -66.0, -3.6)
WIDE_AT = (MID, 0.0, 1.0)

def pose(f):
    t = f / FPS
    x = rocket_x(t)
    speed = (rocket_x(t + 0.02) - rocket_x(t - 0.02)) / 0.04
    fly = clamp(speed / 6.0)
    arrived = clamp((t - T_ARRIVE) / 1.0)
    rocket.location = (x, 0, 0.0)
    tilt.location = (0, 0, 0.035 * math.sin(t * 5.1) + 0.02 * math.sin(t * 13.0) * (0.3 + fly))
    tilt.rotation_euler = (math.radians(5 * math.sin(t * 1.7)), math.radians(-1.6 * fly + 1.2 * math.sin(t * 3.3)), 0)

    rnd = random.Random(f * 9973)
    ignite = smooth(t / T_GO)
    power = ignite * (0.55 + 0.75 * fly) * (1 - 0.35 * arrived)
    flame.scale = (max(0.02, power * (0.9 + 0.3 * rnd.random())), 0.6 + 0.5 * ignite + 0.1 * rnd.random(), 0.6 + 0.5 * ignite + 0.1 * rnd.random())
    glow.data.energy = 900 * power * (0.8 + 0.4 * rnd.random())

    tail = max(0.02, x - 1.15)
    line.scale.x = tail
    halo.scale.x = tail

    for year, sock in BIG:
        d = (x - (X(year) + 2.0)) / 2.4
        sock.default_value = 0.1 + 2.6 * math.exp(-d * d)
    for tp, root, qa in PASS:
        s = back((t - tp + 0.08) / (0.55 if qa else 0.4))
        root.scale = (max(s, 1e-4),) * 3 if t >= tp - 0.08 else (1e-4,) * 3
    plea.scale = (max(1e-4, back((t - T_ARRIVE - 1.2) / 0.7)),) * 3 if t > T_ARRIVE + 1.2 else (1e-4,) * 3

    # Cámara: primer plano del encendido -> persecución de cerca -> plano general.
    R = Vector((x, 0, 0))
    close_pos = R + Vector((2.5, -2.9, 0.55))
    close_at = R + Vector((-0.1, 0, 0.05))
    sweep = clamp((t - T_GO) / (T_ARRIVE - T_GO))
    chase_pos = R + Vector((mix(-1.8, 2.2, smooth(sweep)), -8.4 + 0.5 * math.sin(t * 0.7), 1.25))
    chase_at = R + Vector((0.5, 0, 0.95))
    a = smoother((t - 0.5) / 2.3)
    pos = vmix(close_pos, chase_pos, a)
    at = vmix(close_at, chase_at, a)
    lens = mix(48, 36, a)
    fstop = mix(2.2, 3.2, a)
    b = smoother((t - (T_ARRIVE - 0.5)) / 2.8)
    drift = (t - T_ARRIVE) * 0.5 if t > T_ARRIVE else 0.0
    pos = vmix(pos, Vector(WIDE_POS) + Vector((drift, drift * 0.8, 0)), b)
    at = vmix(at, WIDE_AT, b)
    lens = mix(lens, 40, b)
    fstop = mix(fstop, 11, b)
    cam.location = pos
    look(cam, at)
    cam.data.lens = lens
    cam.data.dof.focus_distance = (Vector(at) - pos).length if b > 0.5 else (R - pos).length
    cam.data.dof.aperture_fstop = fstop


os.makedirs(OUT, exist_ok=True)
for f in FRAMES:
    path = os.path.join(OUT, f'f{f:04d}.png')
    if os.path.exists(path) and len(FRAMES) > 20:
        continue
    scene.frame_set(f)
    pose(f)
    r.filepath = path
    bpy.ops.render.render(write_still=True)
print('HECHO', len(FRAMES))
