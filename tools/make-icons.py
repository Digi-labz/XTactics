"""Draws the XTactics launcher icons + splash screens into android/app/src/main/res (run from the project root).
Needs Python + Pillow. Re-run after changing the colors/shape."""
from PIL import Image, ImageDraw, ImageFont
import os, sys
BG = (11, 17, 24, 255); ACC = (143, 209, 79, 255); AMB = (245, 158, 11, 255)
OUT = sys.argv[1] if len(sys.argv) > 1 else 'android/app/src/main/res'

def glyph(size, scale=1.0):
    S = size * 4
    im = Image.new('RGBA', (S, S), (0, 0, 0, 0)); d = ImageDraw.Draw(im)
    c = S / 2; R = S * 0.30 * scale; w = max(2, int(S * 0.035 * scale))
    d.ellipse([c - R, c - R, c + R, c + R], outline=ACC, width=w)
    for dx, dy in ((0, -1), (0, 1), (-1, 0), (1, 0)):
        d.line([c + dx * (R - S * .04 * scale), c + dy * (R - S * .04 * scale), c + dx * (R + S * .10 * scale), c + dy * (R + S * .10 * scale)], fill=ACC, width=w)
    a = S * 0.15 * scale; xw = int(S * 0.075 * scale)
    d.line([c - a, c - a, c + a, c + a], fill=ACC, width=xw); d.line([c - a, c + a, c + a, c - a], fill=ACC, width=xw)
    r = S * 0.025 * scale
    d.ellipse([c - r, c - r, c + r, c + r], fill=AMB)
    return im.resize((size, size), Image.LANCZOS)

def masked(base, s, shape):
    m = Image.new('L', (s * 4, s * 4), 0); dm = ImageDraw.Draw(m)
    (dm.ellipse if shape == 'round' else lambda b, fill: dm.rounded_rectangle(b, radius=s * 0.9, fill=fill))([0, 0, s * 4 - 1, s * 4 - 1], fill=255)
    out = Image.new('RGBA', (s, s), (0, 0, 0, 0)); out.paste(base, (0, 0), m.resize((s, s), Image.LANCZOS)); return out

for k, s in {'mdpi': 48, 'hdpi': 72, 'xhdpi': 96, 'xxhdpi': 144, 'xxxhdpi': 192}.items():
    os.makedirs(f'{OUT}/mipmap-{k}', exist_ok=True)
    base = Image.new('RGBA', (s, s), BG); base.alpha_composite(glyph(s, 0.98))
    masked(base, s, 'square').save(f'{OUT}/mipmap-{k}/ic_launcher.png')
    masked(base, s, 'round').save(f'{OUT}/mipmap-{k}/ic_launcher_round.png')
for k, s in {'mdpi': 108, 'hdpi': 162, 'xhdpi': 216, 'xxhdpi': 324, 'xxxhdpi': 432}.items():
    glyph(s, 0.72).save(f'{OUT}/mipmap-{k}/ic_launcher_foreground.png')   # inside the adaptive-icon safe zone
splash = {'drawable': (480, 320), 'drawable-land-hdpi': (800, 480), 'drawable-land-mdpi': (480, 320), 'drawable-land-xhdpi': (1280, 720),
          'drawable-land-xxhdpi': (1600, 960), 'drawable-land-xxxhdpi': (1920, 1280), 'drawable-port-hdpi': (480, 800),
          'drawable-port-mdpi': (320, 480), 'drawable-port-xhdpi': (720, 1280), 'drawable-port-xxhdpi': (960, 1600), 'drawable-port-xxxhdpi': (1280, 1920)}
for k, (w, h) in splash.items():
    os.makedirs(f'{OUT}/{k}', exist_ok=True)
    m = min(w, h); im = Image.new('RGBA', (w, h), BG); g = glyph(int(m * 0.42), 1.2)
    im.alpha_composite(g, ((w - g.width) // 2, (h - g.height) // 2 - int(m * .04)))
    d = ImageDraw.Draw(im)
    try: f = ImageFont.truetype('DejaVuSansMono-Bold.ttf', int(m * .06))
    except Exception:
        try: f = ImageFont.truetype('consolab.ttf', int(m * .06))
        except Exception: f = ImageFont.load_default()
    d.text(((w - d.textlength('XTACTICS', font=f)) / 2, (h + g.height) / 2 - int(m * .02)), 'XTACTICS', font=f, fill=ACC)
    im.convert('RGB').save(f'{OUT}/{k}/splash.png')
os.makedirs(f'{OUT}/values', exist_ok=True)
open(f'{OUT}/values/ic_launcher_background.xml', 'w').write('<?xml version="1.0" encoding="utf-8"?>\n<resources>\n    <color name="ic_launcher_background">#0B1118</color>\n</resources>\n')
print('icons written to', OUT)
