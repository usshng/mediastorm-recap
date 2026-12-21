"""Recorta la cabeza de cada foto del equipo (máscara de scripts/segment.swift) como pegatina con contorno.
Uso: python3 team_heads.py <carpeta fotos> ; escribe assets/team-N.png y assets/team.json"""
import json, os, sys
from PIL import Image, ImageDraw, ImageFilter, ImageChops, ImageEnhance
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC = sys.argv[1]
FACES = {  # caja de la cara y contorno de mandíbula, salida de segment.swift
 11: ((144,115,189,189), "299,171 302,191 302,211 299,230 295,250 288,269 278,286 266,302 249,311 221,309 195,301 170,287 149,270 134,246 127,219 124,192 123,164"),
 12: ((52,126,184,184), "242,207 234,227 225,247 213,266 197,281 178,291 157,298 135,301 113,296 98,283 88,266 80,248 76,228 76,208 78,189 84,169 92,151"),
 13: ((86,79,128,128), "228,120 226,137 222,155 216,172 205,186 190,196 174,203 156,208 138,207 127,199 121,187 115,173 111,160 108,146 107,132 109,117 114,104"),
 14: ((82,142,259,259), "327,224 323,250 317,277 309,303 297,327 278,347 256,363 231,374 203,377 176,369 153,353 132,334 117,310 108,283 105,255 104,227 105,199"),
 17: ((135,179,212,212), "328,242 325,265 320,287 312,308 302,328 287,346 270,360 250,373 228,376 205,368 187,354 170,337 158,316 152,293 151,269 151,245 154,222"),
 16: ((65,209,327,327), "378,303 374,341 368,379 358,416 341,450 317,480 287,505 254,524 215,529 179,517 150,493 125,463 106,430 96,393 92,355 92,317 94,280"),
}
INK = (17, 17, 16)
meta = []
for n, (k, (box, cont)) in enumerate(FACES.items()):
    im = Image.open(f'{SRC}/{k}.png').convert('RGB')
    mask = Image.open(f'{ROOT}/video/work/seg/{k}-mask.png').convert('L').resize(im.size, Image.LANCZOS)
    pts = sorted([tuple(map(int, p.split(','))) for p in cont.split()])
    fh = box[3]
    chin = max(pts, key=lambda p: p[1])
    m = fh * 0.03
    # se conserva lo que queda por encima de la mandíbula; a los lados, el pelo hasta la barbilla
    keep = Image.new('L', im.size, 0)
    d = ImageDraw.Draw(keep)
    side = chin[1] - fh * 0.04
    poly = [(0, 0), (0, side), (pts[0][0] - m, side)] + [(x, y + m) for x, y in pts] + [(pts[-1][0] + m, side), (im.width, side), (im.width, 0)]
    d.polygon(poly, fill=255)
    keep = keep.filter(ImageFilter.MaxFilter(21)).filter(ImageFilter.MinFilter(21))  # cierra rendijas junto a la mandíbula
    alpha = ImageChops.multiply(mask.point(lambda v: 255 if v > 110 else 0), keep).filter(ImageFilter.GaussianBlur(1.2)).point(lambda v: max(0, min(255, (v - 96) * 4)))
    bb = alpha.getbbox()
    ring = max(2, round(fh * 1.5 / 46))  # contorno de tinta, a juego con el de los cuerpos
    white = ring * 2  # borde blanco de pegatina, y fuera el de tinta
    pad = ring + white + 3
    W, H = bb[2] - bb[0] + pad * 2, bb[3] - bb[1] + pad * 2
    a = Image.new('L', (W, H), 0); a.paste(alpha.crop(bb), (pad, pad))
    rgb = Image.new('RGB', (W, H), INK); rgb.paste(ImageEnhance.Color(im).enhance(1.12).crop(bb), (pad, pad))
    def grow(px):
        return a.filter(ImageFilter.MaxFilter(px * 2 + 1)).filter(ImageFilter.GaussianBlur(0.8))
    out = Image.new('RGBA', (W, H), INK + (0,)); out.putalpha(grow(white + ring))
    out.paste(Image.new('RGB', (W, H), (255, 255, 255)), (0, 0), grow(white))
    out.paste(rgb, (0, 0), a)
    sc = 150 / fh  # normaliza: cara de 150 px de alto
    out = out.resize((round(W * sc), round(H * sc)), Image.LANCZOS)
    out.save(f'{ROOT}/assets/team-{n + 1}.png')
    meta.append({'w': out.width, 'h': out.height, 'cx': round((chin[0] - bb[0] + pad) * sc), 'cy': round((chin[1] - bb[1] + pad) * sc), 'face': 150})
json.dump(meta, open(f'{ROOT}/assets/team.json', 'w'))
sheet = Image.new('RGB', (sum(Image.open(f'{ROOT}/assets/team-{i+1}.png').width for i in range(6)) + 70, 420), (243, 240, 233))
x = 10
for i in range(6):
    h = Image.open(f'{ROOT}/assets/team-{i+1}.png'); sheet.paste(h, (x, 10), h); x += h.width + 10
sheet.save(f'{ROOT}/video/work/heads_sheet.png')
