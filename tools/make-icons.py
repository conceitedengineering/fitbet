"""Draws the Fitbet app icons: a loaded barbell, blue plates for yes, red for no.
Run from the repo root: python3 tools/make-icons.py (needs Pillow)."""
from PIL import Image, ImageDraw

GRAPHITE = (34, 37, 42)
CHALK = (233, 236, 239)
BLUE = (36, 89, 224)
RED = (224, 40, 60)

def draw(size, safe=1.0, rounded=False):
    s = 4  # supersample
    W = size * s
    img = Image.new('RGBA', (W, W), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    if rounded:
        d.rounded_rectangle([0, 0, W - 1, W - 1], radius=int(W * 0.22), fill=GRAPHITE)
    else:
        d.rectangle([0, 0, W, W], fill=GRAPHITE)
    c = W / 2
    span = W * 0.74 * safe  # bar length
    bar_h = W * 0.045
    d.rounded_rectangle([c - span / 2, c - bar_h / 2, c + span / 2, c + bar_h / 2], radius=bar_h / 2, fill=CHALK)
    collar_w, collar_h = W * 0.035 * safe, W * 0.13 * safe
    plates = [(0.50, 0.075), (0.40, 0.06)]  # (height, width) as share of W, heaviest inside
    gap = W * 0.012 * safe
    for direction, colour in ((-1, BLUE), (1, RED)):
        x = c + direction * (W * 0.07 * safe)
        cx = sorted([x, x + direction * collar_w])
        d.rectangle([cx[0], c - collar_h / 2, cx[1], c + collar_h / 2], fill=CHALK)
        x += direction * (collar_w + gap)
        for h, w in plates:
            h, w = h * W * safe, w * W * safe
            box = sorted([x, x + direction * w])
            d.rounded_rectangle([box[0], c - h / 2, box[1], c + h / 2], radius=w * 0.28, fill=colour)
            x += direction * (w + gap)
    return img.resize((size, size), Image.LANCZOS)

out = 'web/public/icons'
draw(192).save(f'{out}/icon-192.png')
draw(512).save(f'{out}/icon-512.png')
draw(512, safe=0.78).save(f'{out}/icon-maskable-512.png')
draw(180).convert('RGB').save(f'{out}/apple-touch-icon.png')
draw(64, rounded=True).save(f'{out}/favicon-64.png')
print('icons written')
