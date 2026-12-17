#!/usr/bin/env python3
"""BCS NAV: the font of full size's speed, gear, driving mode and on-board computer line (bcs-nav-d vitals.js),
rendered from Inter Display SemiBold (Inter, Rasmus Andersson, SIL Open Font License 1.1) into vitals_font.json:
its line height, its distance-field range and, per character, its bitmap (R8, base64), offset and advance, for
cluster_render_text.js's Font.

1.5.0: a signed distance field (sdf 8), so one atlas stays sharp from the 26 px labels to the 80 px speed (a
coverage atlas scaled down 3x by the renderer's bilinear sampling went ragged), and the full alphabet with the
on-board computer's characters (. : / ° Ø %).

    python3 tools/make_vitals_font.py /usr/share/fonts/opentype/inter/InterDisplay-SemiBold.otf vitals_font.json
"""
import base64, json, sys
import numpy as np
from PIL import Image, ImageDraw, ImageFont
from scipy.ndimage import distance_transform_edt

CHARS = ('0123456789 ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz'
         './:-,%\u00b0\u00d8')
SIZE = 64
LINE = 67      # 96 at 92 px in 1.4.0: the same proportions
SDF = 8        # atlas pixels each side of the edge
PAD = SDF

def field(mask, rng):
    inside = distance_transform_edt(mask)
    outside = distance_transform_edt(~mask)
    d = np.where(mask, inside - 0.5, -(outside - 0.5))
    return np.clip(np.round(127.5 + d * 127.5 / rng), 0, 255).astype(np.uint8)

def main(font_path, out):
    f = ImageFont.truetype(font_path, SIZE)
    asc, desc = f.getmetrics()
    top0 = asc - round(70 * SIZE / 92)   # the digits' top at about 3 px in the line
    glyphs = []
    for c in CHARS:
        adv = round(f.getlength(c))
        if c == ' ':
            glyphs.append({'code': 32, 'w': 0, 'h': 0, 'left': 0, 'top': 0, 'advance': adv, 'px': ''})
            continue
        l, t, r, b = f.getbbox(c)
        w, h = max(1, r - l) + 2 * PAD, max(1, b - t) + 2 * PAD
        # drawn 4x and reduced: the mask's edge to a quarter pixel before the field
        big = Image.new('L', (w * 4, h * 4), 0)
        ImageDraw.Draw(big).text(((PAD - l) * 4, (PAD - t) * 4), c, font=ImageFont.truetype(font_path, SIZE * 4), fill=255)
        hi = np.array(big) >= 128
        d4 = field(hi, SDF * 4).astype(np.float32)   # 4x pixels: the range 4x too
        px = d4.reshape(h, 4, w, 4).mean(axis=(1, 3))
        px = np.clip(np.round(px), 0, 255).astype(np.uint8)
        glyphs.append({'code': ord(c), 'w': w, 'h': h, 'left': l - PAD, 'top': t - top0 - PAD, 'advance': adv,
                       'px': base64.b64encode(px.tobytes()).decode()})
    json.dump({'line': LINE, 'sdf': SDF, 'source': 'Inter Display SemiBold (OFL 1.1)', 'glyphs': glyphs},
              open(out, 'w'), separators=(',', ':'))

if __name__ == '__main__':
    main(sys.argv[1], sys.argv[2])
