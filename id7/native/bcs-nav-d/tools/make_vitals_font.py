#!/usr/bin/env python3
"""BCS NAV 1.4.0: the font of full size's speed, gear and driving mode (bcs-nav-d vitals.js), rendered from Inter
Display SemiBold (Inter, Rasmus Andersson, SIL Open Font License 1.1) into vitals_font.json: its line height and,
per character, its bitmap (R8, base64), offset and advance, for cluster_render_text.js's Font.

    python3 tools/make_vitals_font.py /usr/share/fonts/opentype/inter/InterDisplay-SemiBold.otf vitals_font.json
"""
import base64, json, sys
from PIL import Image, ImageDraw, ImageFont

CHARS = '0123456789 kmh/PRNDMSCOFTE'
LINE = 96

def main(font_path, out):
    f = ImageFont.truetype(font_path, 92)
    asc, desc = f.getmetrics()
    top0 = asc - 70   # the digits' top at about 4 px in a 96 px line
    glyphs = []
    for c in CHARS:
        adv = round(f.getlength(c))
        if c == ' ':
            glyphs.append({'code': 32, 'w': 0, 'h': 0, 'left': 0, 'top': 0, 'advance': adv, 'px': ''})
            continue
        l, t, r, b = f.getbbox(c)
        w, h = max(1, r - l), max(1, b - t)
        im = Image.new('L', (w, h), 0)
        ImageDraw.Draw(im).text((-l, -t), c, font=f, fill=255)
        glyphs.append({'code': ord(c), 'w': w, 'h': h, 'left': l, 'top': max(0, t - top0), 'advance': adv,
                       'px': base64.b64encode(im.tobytes()).decode()})
    json.dump({'line': LINE, 'source': 'Inter Display SemiBold (OFL 1.1)', 'glyphs': glyphs}, open(out, 'w'), separators=(',', ':'))

if __name__ == '__main__':
    main(sys.argv[1], sys.argv[2])
