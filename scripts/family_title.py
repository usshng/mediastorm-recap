"""Rótulo 飓风家族: 飓风 sale del propio logo y 家族 se construye sobre una gótica muy negra
(Hiragino W7), inclinada y con las esquinas redondeadas como las del rótulo.
Escribe assets/family-word.png (solo 家族, tinta sobre transparente, a la altura del logo)."""
import math, os
from PIL import Image, ImageDraw, ImageFont, ImageFilter
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
FONT = '/System/Library/Fonts/ヒラギノ角ゴシック W7.ttc'
H, SS = 480, 3
TOP, BOT = 52, 402          # altura que ocupan 飓风 en el rótulo
SKEW = math.tan(math.radians(5))

def word(text='家族', track=0.02):
    size = 400 * SS
    f = ImageFont.truetype(FONT, size)
    im = Image.new('L', (int(size * (len(text) + 0.6)), int(size * 1.5)), 0)
    d = ImageDraw.Draw(im)
    x = size * 0.2
    for ch in text:
        d.text((x, size * 0.1), ch, font=f, fill=255)
        x += size * (1 + track)
    im = im.crop(im.getbbox())
    # a la altura exacta de 飓风, algo más estrecha: el logo es condensado
    h = (BOT - TOP) * SS
    im = im.resize((int(im.width * h / im.height * 0.93), h), Image.LANCZOS)
    pad = 40 * SS
    c = Image.new('L', (im.width + pad * 2, H * SS), 0)
    c.paste(im, (pad, TOP * SS))
    # inclinación del rótulo
    c = c.transform(c.size, Image.AFFINE, (1, SKEW, -SKEW * H * SS / 2, 0, 1, 0), Image.BICUBIC)
    # esquinas romas: desenfocar y volver a umbralizar redondea vértices y uniones
    r = 2.2 * SS
    c = c.filter(ImageFilter.GaussianBlur(r)).point(lambda v: 255 if v > 122 else 0).filter(ImageFilter.GaussianBlur(SS * 0.6))
    c = c.resize((c.width // SS, H), Image.LANCZOS)
    bb = c.getbbox()
    return c.crop((bb[0], 0, bb[2], H))

if __name__ == '__main__':
    a = word()
    out = Image.new('RGBA', a.size, (17, 17, 16, 0)); out.putalpha(a)
    out.save(os.path.join(ROOT, 'assets/family-word.png'))
    wm = Image.open(os.path.join(ROOT, 'assets/wordmark.png')).convert('RGBA').crop((899, 0, 1717, 480))
    prev = Image.new('RGB', (wm.width + a.width + 60, H), (243, 240, 233))
    prev.paste(wm, (0, 0), wm); prev.paste(out, (wm.width + 28, 0), out)
    prev.save(os.path.join(ROOT, 'video/work/title_preview.png'))
    print(a.size)
