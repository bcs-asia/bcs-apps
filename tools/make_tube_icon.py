# BCS TUBE app icon: a 140x140 red tile in the BCS Store icon's shape (glowing rim, diagonal sheen) with a
# glowing white play. python3 tools/make_tube_icon.py <out dir> [bcs_store.png for a compare.png]
# -> bcs_tube.png (id7/id8 apps/bcs_youtube/icon.png) and bcs_tube512.png (inside id8 icon.svg)
import sys
import numpy as np, cv2
from PIL import Image, ImageDraw, ImageFilter
S = 4; N = 140 * S
x0, y0, x1, y1, R = 3, 4, 136, 135, 34
# tile mask (supersampled) and distance to its edge, in px at 140
mk = Image.new('L', (N, N), 0)
ImageDraw.Draw(mk).rounded_rectangle([x0 * S, y0 * S, x1 * S - 1, y1 * S - 1], R * S, fill=255)
m = np.array(mk)
dist = cv2.distanceTransform((m > 127).astype(np.uint8), cv2.DIST_L2, 5) / S
yy, xx = np.mgrid[0:N, 0:N] / S
# body: deep red, lighter at the top, darker low
t = np.clip((yy - y0) / (y1 - y0), 0, 1)
top, mid, low = np.array([100, 8, 14.]), np.array([42, 3, 7.]), np.array([20, 1, 4.])
body = np.where(t[..., None] < 0.45, top + (mid - top) * (t / 0.45)[..., None], mid + (low - mid) * ((t - 0.45) / 0.55)[..., None])
# two soft diagonal sheens (bottom-left to top-right), as the store tile's
u = (xx + yy) / np.sqrt(2)
for c, w, k in ((112, 9, 30), (150, 14, 16), (78, 5, 14)):
    body += k * np.exp(-((u - c) / w) ** 2)[..., None] * np.array([1, 0.15, 0.2])
# rim: thin bright line plus an inner glow, stronger along the top
rim = np.exp(-np.maximum(dist - 1.2, 0) / 0.9)[..., None] * np.array([255, 95, 95.])
inner = (np.exp(-dist / 4.0) * (0.55 + 0.45 * np.clip(1 - (yy - y0) / 50, 0, 1)))[..., None] * np.array([230, 30, 40.])
col = np.clip(body + inner * 0.8 + rim, 0, 255)
img = np.dstack([col, m]).astype(np.uint8)
tile = Image.fromarray(img, 'RGBA')
# outer glow just outside the rim
og = Image.new('RGBA', (N, N), (255, 40, 50, 0)); og.putalpha(mk.filter(ImageFilter.GaussianBlur(3 * S)).point(lambda v: int(v * 0.55)))
out = Image.new('RGBA', (N, N), (0, 0, 0, 0)); out.alpha_composite(og); out.alpha_composite(tile)
tile = out.resize((140, 140), Image.LANCZOS)

# glowing white play, centred
def play(d, cx, cy, r, fill):
    pts = [(cx - r * 0.42, cy - r * 0.6), (cx - r * 0.42, cy + r * 0.6), (cx + r * 0.62, cy)]
    pts = [(x * S, y * S) for x, y in pts]
    k = r * 0.09 * S
    cxs, cys = sum(p[0] for p in pts) / 3, sum(p[1] for p in pts) / 3
    f = 1 - 2 * k / (r * 1.04 * S)
    ins = [(cxs + (p[0] - cxs) * f, cys + (p[1] - cys) * f) for p in pts]
    d.polygon(ins, fill=fill); d.line(ins + [ins[0]], fill=fill, width=int(2 * k), joint='curve')
    for p in ins: d.ellipse([p[0] - k, p[1] - k, p[0] + k, p[1] + k], fill=fill)
L = Image.new('RGBA', (N, N), (0, 0, 0, 0)); play(ImageDraw.Draw(L), 73.5, 69.5, 46, (250, 250, 252, 255))
L = L.resize((140, 140), Image.LANCZOS)
def glow(L, rad, col, k):
    a = L.split()[3].filter(ImageFilter.GaussianBlur(rad)).point(lambda v: min(255, int(v * k)))
    g = Image.new('RGBA', L.size, col); g.putalpha(a); return g
tile.alpha_composite(glow(L, 7, (255, 255, 255, 255), 0.85))
tile.alpha_composite(glow(L, 2.2, (255, 255, 255, 255), 1.1))
tile.alpha_composite(L)
out_dir = sys.argv[1] if len(sys.argv) > 1 else '.'
tile.save(out_dir + '/bcs_tube.png')
tile.resize((512, 512), Image.LANCZOS).save(out_dir + '/bcs_tube512.png')

# optional: a side-by-side with the BCS Store icon (argv[2]) as compare.png
if len(sys.argv) > 2:
    from PIL import ImageFont
    base = Image.open(sys.argv[2]).convert('RGBA')
    bg = Image.new('RGBA', (300 * 2 + 20, 320), (22, 30, 60, 255))
    for i, im in enumerate((base, tile)):
        bg.alpha_composite(im.resize((280, 280), Image.LANCZOS), (20 + i * 300, 20))
    bg.save(out_dir + '/compare.png')
