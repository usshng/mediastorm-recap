"""Animación del logo «影视飓风 recap» para usar en vídeo.
Uso: python3 scripts/logo_video.py <carpeta de fotogramas>
Escribe PNG con transparencia (1920x1080, 60 fps); ffmpeg los une después."""
import math, os, re, sys
from PIL import Image, ImageDraw, ImageChops, ImageFilter

W, H, FPS, SECONDS = 1920, 1080, 60, 5
RED = (225, 0, 26, 255)
INK = (17, 17, 16, 255)
root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
out = sys.argv[1]
os.makedirs(out, exist_ok=True)

icon = Image.open(os.path.join(root, 'assets/mask.png')).convert('RGBA')
word = Image.open(os.path.join(root, 'assets/wordmark.png')).convert('RGBA')

# Medidas de la cabecera de la web (icono 42, rótulo 42 de alto, recap 31.5), ampliadas.
S = 4.3
ICON = round(42 * S)
WORD_H = round(42 * S)
WORD_W = round(WORD_H * word.width / word.height)
RECAP_H = 31.5 * S
U = RECAP_H / 166          # píxeles por unidad del viewBox de «recap»
RECAP_W = 470 * U
GAP1, GAP2 = 13 * S, 7 * S
TOTAL = ICON + GAP1 + WORD_W + GAP2 + RECAP_W
X0 = (W - TOTAL) / 2
CY = H / 2
word_s = word.resize((WORD_W, WORD_H), Image.LANCZOS)

# El rayo rojo del rótulo se separa por color para animarlo aparte.
_r, _g, _b, _a = word_s.split()
_red = ImageChops.subtract(_r, _g).point(lambda v: min(255, v * 3))
BOLT_A = ImageChops.multiply(_a, _red)
INK_A = ImageChops.multiply(_a, ImageChops.invert(_red))
BOLT_RED = (222, 50, 66)
HOT = (255, 105, 115)
def tint(alpha, color):
    im = Image.new('RGBA', alpha.size, color + (255,))
    im.putalpha(alpha)
    return im
mix = lambda a, b, k: tuple(round(a[i] + (b[i] - a[i]) * k) for i in range(3))
word_ink = tint(INK_A, INK[:3])
PAD = 90
_g0 = Image.new('L', (WORD_W + 2 * PAD, WORD_H + 2 * PAD), 0)
_g0.paste(BOLT_A, (PAD, PAD))
GLOW_A = _g0.filter(ImageFilter.GaussianBlur(26)).point(lambda v: min(255, int(v * 2.2)))

PATHS = [
    ('M12 100V22q0-10 10-10h30', INK),
    ('M144 40V22q0-10-10-10H94q-10 0-10 10v56q0 10 10 10h50', INK),
    ('M240 12h-50q-10 0-10 10v56q0 10 10 10h50', INK),
    ('M276 12h50q10 0 10 10v78M336 50h-50q-10 0-10 10v18q0 10 10 10h50', INK),
    ('M372 150V12h50q10 0 10 10v56q0 10-10 10h-50', INK),
]
SKEW = math.tan(math.radians(-5))

def polylines(d):
    """Convierte el trazado SVG (M V H h v q) en listas de puntos."""
    subs, cur, x, y = [], None, 0, 0
    for cmd, args in re.findall(r'([MVHhvq])([^MVHhvq]*)', d):
        n = [float(v) for v in re.findall(r'-?\d+\.?\d*', args)]
        if cmd == 'M':
            x, y = n; cur = [(x, y)]; subs.append(cur)
        elif cmd == 'V': y = n[0]; cur.append((x, y))
        elif cmd == 'H': x = n[0]; cur.append((x, y))
        elif cmd == 'h': x += n[0]; cur.append((x, y))
        elif cmd == 'v': y += n[0]; cur.append((x, y))
        elif cmd == 'q':
            for i in range(0, len(n), 4):
                cx, cy, ex, ey = x + n[i], y + n[i + 1], x + n[i + 2], y + n[i + 3]
                for k in range(1, 9):
                    t = k / 8
                    cur.append(((1 - t) ** 2 * x + 2 * (1 - t) * t * cx + t * t * ex,
                                (1 - t) ** 2 * y + 2 * (1 - t) * t * cy + t * t * ey))
                x, y = ex, ey
    return subs

SS = 3  # sobremuestreo de «recap»
def to_px(p):
    x, y = p
    return ((x + SKEW * y + 16) * U * SS, (y + 2) * U * SS)

STROKES = [([[to_px(p) for p in sub] for sub in polylines(d)], color) for d, color in PATHS]

def cut(points, frac_len):
    """Devuelve el tramo inicial de la polilínea con la longitud pedida."""
    res, left = [points[0]], frac_len
    for a, b in zip(points, points[1:]):
        seg = math.dist(a, b)
        if seg <= left:
            res.append(b); left -= seg
        else:
            t = left / seg if seg else 0
            res.append((a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t)); break
    return res

def recap_layer(progress, bar=None):
    """progress: avance 0..1 de cada trazo; bar: (x final, color) de la barra roja."""
    im = Image.new('RGBA', (math.ceil(RECAP_W * SS), math.ceil(RECAP_H * SS)), (0, 0, 0, 0))
    dr = ImageDraw.Draw(im)
    for (subs, color), p in zip(STROKES, progress):
        if p <= 0: continue
        total = sum(math.dist(a, b) for s in subs for a, b in zip(s, s[1:]))
        left = total * p
        for s in subs:
            ln = sum(math.dist(a, b) for a, b in zip(s, s[1:]))
            pts = cut(s, min(ln, left)); left -= ln
            if len(pts) > 1:
                dr.line(pts, fill=color, width=round(20 * U * SS), joint='curve')
            if left <= 0: break
    if bar:
        dr.line([to_px((94, 50)), to_px((bar[0], 50))], fill=bar[1] + (255,), width=round(20 * U * SS))
    return im.resize((round(RECAP_W), round(RECAP_H)), Image.LANCZOS)

clamp = lambda v: max(0.0, min(1.0, v))
out_cubic = lambda t: 1 - (1 - clamp(t)) ** 3
out_quint = lambda t: 1 - (1 - clamp(t)) ** 5
in_out = lambda t: (lambda u: u * u * u * (u * (u * 6 - 15) + 10))(clamp(t))
def out_back(t, c=1.6):
    t = clamp(t)
    return 1 + (c + 1) * (t - 1) ** 3 + c * (t - 1) ** 2

def fade(im, a):
    if a >= 1: return im
    r, g, b, al = im.split()
    return Image.merge('RGBA', (r, g, b, al.point(lambda v: int(v * a))))

for f in range(FPS * SECONDS):
    t = f / FPS
    frame = Image.new('RGBA', (W, H), (0, 0, 0, 0))

    # 1) El icono entra girando como un ciclón, en el centro (0 a 1 s)
    spin = out_quint(t / 1.05)
    grow = out_back(t / 0.85)
    # 2) Se desplaza a su sitio y encoge (0.95 a 1.6 s)
    move = in_out((t - 0.95) / 0.65)
    big = 1.9
    scale = max(0.001, grow * (big + (1 - big) * move))
    size = max(2, round(ICON * scale))
    ix = W / 2 + (X0 + ICON / 2 - W / 2) * move
    ic = icon.resize((size, size), Image.LANCZOS).rotate((1 - spin) * 720, resample=Image.BICUBIC)
    frame.alpha_composite(fade(ic, clamp(t / 0.2)), (round(ix - size / 2), round(CY - size / 2)))

    # 3) El rótulo sale de detrás del icono, de izquierda a derecha (1.45 a 2.15 s)
    rev = out_cubic((t - 1.45) / 0.7)
    if rev > 0:
        wx = X0 + ICON + GAP1
        shift = (1 - rev) * -60
        w = max(1, round(WORD_W * rev))
        piece = word_ink.crop((0, 0, w, WORD_H))
        frame.alpha_composite(fade(piece, clamp(rev * 2.5)), (round(wx + shift), round(CY - WORD_H / 2)))

    # 4) «recap» se escribe trazo a trazo (2 a 2.85 s)
    prog = [out_cubic((t - 2.0 - i * 0.11) / 0.42) for i in range(5)]
    # 6) La barra roja de la «e» sale disparada justo tras el rayo (2.95 s)
    bt2, bar = t - 2.95, None
    if bt2 >= 0:
        bar = (94 + 60 * out_back(bt2 / 0.2, 2.2), mix(HOT, RED[:3], clamp(bt2 / 0.15)))
    if prog[0] > 0:
        rx = X0 + ICON + GAP1 + WORD_W + GAP2
        ry = CY - WORD_H / 2 + 16 * S
        frame.alpha_composite(recap_layer(prog, bar), (round(rx), round(ry)))

    # 5) El rayo cae de arriba abajo, parpadea y deja un resplandor (2.85 s)
    bt = t - 2.85
    if bt >= 0:
        wx, wy = round(X0 + ICON + GAP1), round(CY - WORD_H / 2)
        glow = 0.85 * (1 - clamp(bt / 0.7)) ** 2
        if glow > 0.01:
            frame.alpha_composite(fade(tint(GLOW_A, (255, 60, 80)), glow), (wx - PAD, wy - PAD))
        h = max(1, round(WORD_H * clamp(bt / 0.08)))
        flick = 0.3 if 0.12 <= bt < 0.16 else 1
        bolt = tint(BOLT_A, mix(HOT, BOLT_RED, clamp((bt - 0.04) / 0.18))).crop((0, 0, WORD_W, h))
        frame.alpha_composite(fade(bolt, flick), (wx, wy))

    frame.save(os.path.join(out, f'f{f:04d}.png'), compress_level=1)
print('ok', FPS * SECONDS)
