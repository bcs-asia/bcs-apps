#!/usr/bin/env python3
"""BCS NAV: the two small fonts of full size's readouts (bcs-nav-d vitals.js), as signed distance fields, into
vitals_font.json (one atlas each, for cluster_render_text.js's Font):

  text    the units and the on-board computer line: Roboto Medium (Christian Robertson, Apache License 2.0), the
          openly licensed face nearest in proportion to the cluster's lettering.
  digits  the speed's digits 0-9: drawn here by BCS (DIGITS below), squared with small round corners and heavy strokes
          to suit the M cluster's dials. Not taken from any font of BMW's. 1.8.20: the gears' letters P R N D S M too
          (letter() below); --digits makes these two alone again and leaves the text's as it is.

    python3 tools/make_vitals_font.py Roboto-Medium.ttf vitals_font.json
    python3 tools/make_vitals_font.py --digits vitals_font.json
"""
import base64, json, sys
import numpy as np
from PIL import Image, ImageDraw, ImageFont
from scipy.ndimage import distance_transform_edt

CHARS = ('0123456789 ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz'
         './:-,%\u00b0\u00d8\'"&()!?+#*_;@[]=$')
SIZE, LINE, SDF, K = 48, 50, 8, 4   # K: the masks are drawn K times as big and reduced
PAD = SDF

def field(mask, w, h):
    inside, outside = distance_transform_edt(mask), distance_transform_edt(~mask)
    d = np.where(mask, inside - 0.5, -(outside - 0.5))
    f = np.clip(127.5 + d * 127.5 / (SDF * K), 0, 255).astype(np.float32)
    return np.clip(np.round(f.reshape(h, K, w, K).mean(axis=(1, 3))), 0, 255).astype(np.uint8)

def glyph(c, mask, w, h, left, top, adv):
    return {'code': ord(c), 'w': w, 'h': h, 'left': left, 'top': top, 'advance': adv,
            'px': base64.b64encode(field(mask, w, h).tobytes()).decode()}

def text_font(path):
    f, big = ImageFont.truetype(path, SIZE), ImageFont.truetype(path, SIZE * K)
    top0 = f.getbbox('0')[1] - 3   # the digits' top 3 px down the line
    out = []
    for c in CHARS:
        adv = round(f.getlength(c))
        if c == ' ':
            out.append({'code': 32, 'w': 0, 'h': 0, 'left': 0, 'top': 0, 'advance': adv, 'px': ''})
            continue
        l, t, r, b = f.getbbox(c)
        w, h = r - l + 2 * PAD, b - t + 2 * PAD
        im = Image.new('L', (w * K, h * K), 0)
        ImageDraw.Draw(im).text(((PAD - l) * K, (PAD - t) * K), c, font=big, fill=255)
        out.append(glyph(c, np.array(im) >= 128, w, h, l - PAD, t - top0 - PAD, adv))
    return {'line': LINE, 'sdf': SDF, 'source': 'Roboto Medium (Apache 2.0)', 'glyphs': out}

# the digits, in units: W wide, H high, the strokes V (upright) and B (level) thick, the corners R round
W, H, V, B, R = 46, 48, 13, 10, 7
M0, M1 = (H - B) // 2, (H + B) // 2   # the middle bar
def bar(x0, y0, x1, y1): return ('bar', x0, y0, x1, y1)
TOP, MID, BOT = bar(0, 0, W, B), bar(0, M0, W, M1), bar(0, H - B, W, H)
LT, LB, RT, RB = bar(0, 0, V, M1), bar(0, M0, V, H), bar(W - V, 0, W, M1), bar(W - V, M0, W, H)
DIGITS = {   # parts, the corners rounded (tl tr br bl of the whole)
    '0': ([TOP, BOT, bar(0, 0, V, H), bar(W - V, 0, W, H)], 'abcd'),
    '1': ([bar(9, 0, 27, B), bar(27 - V, 0, 27, H)], ''),
    '2': ([TOP, RT, MID, LB, BOT], 'be'),
    '3': ([TOP, bar(12, M0, W, M1), BOT, bar(W - V, 0, W, H)], 'bc'),
    '4': ([LT, MID, bar(W - V, 0, W, H)], 'd4'),
    '5': ([TOP, LT, MID, RB, BOT], 'cf'),
    '6': ([TOP, bar(0, 0, V, H), MID, RB, BOT], 'acdf'),
    '7': ([TOP, ('poly', (W - V - 2, B), (W, 0), (W, B + 3), (27, H), (12, H))], 'b'),
    '8': ([TOP, MID, BOT, bar(0, 0, V, H), bar(W - V, 0, W, H)], 'abcd'),
    '9': ([TOP, LT, MID, BOT, bar(W - V, 0, W, H)], 'abcg'),
}

def digit_font():
    out = []
    for c, (parts, rounded) in DIGITS.items():
        gw = 27 if c == '1' else W
        w, h = gw + 2 * PAD, H + 2 * PAD
        im = Image.new('L', (w * K, h * K), 0)
        d = ImageDraw.Draw(im)
        at = lambda x, y: ((x + PAD) * K, (y + PAD) * K)
        for p in parts:
            if p[0] == 'bar':
                x0, y0 = at(p[1], p[2]); x1, y1 = at(p[3], p[4])
                d.rectangle([x0, y0, x1 - 1, y1 - 1], fill=255)
            else:
                d.polygon([at(*q) for q in p[1:]], fill=255)
        # round the outer corners: cut the corner's square, put the quarter disc back
        corner = {'a': (0, 0, 1, 1), 'b': (W, 0, -1, 1), 'c': (W, H, -1, -1), 'd': (0, H, 1, -1),
                  '4': (0, M1, 1, -1), 'e': (0, M0, 1, 1), 'f': (W, M0, -1, 1), 'g': (0, M1, 1, -1)}
        names = [n for n in rounded if not (c == '4' and n == 'd')]
        for n in names:
            x, y, sx, sy = corner[n]
            if n == 'e': continue
            if n == 'f' and c not in '56': continue
            ax, ay = at(x, y); r = R * K
            xs, ys = sorted((ax, ax + sx * r)), sorted((ay, ay + sy * r))
            d.rectangle([xs[0], ys[0], xs[1] - 1, ys[1] - 1], fill=0)
            cx, cy = ax + sx * r, ay + sy * r
            q = Image.new('L', im.size, 0)
            ImageDraw.Draw(q).ellipse([cx - r, cy - r, cx + r - 1, cy + r - 1], fill=255)
            box = (xs[0], ys[0], xs[1], ys[1])
            im.paste(q.crop(box), box)
            d = ImageDraw.Draw(im)
        out.append(glyph(c, np.array(im) >= 128, w, h, (W - gw) // 2 - PAD, 1 - PAD, W + 5))   # one width: no jumping
    out += [letter(c) for c in 'PRNDSM']
    return {'line': LINE, 'sdf': SDF, 'source': 'BCS digits (GPL-3.0-or-later)', 'glyphs': out}

def letter(c):
    gw = 58 if c == 'M' else W
    w, h = gw + 2 * PAD, H + 2 * PAD
    im = Image.new('L', (w * K, h * K), 0)
    d = ImageDraw.Draw(im)
    # a box x0 y0 x1 y1, its corners (tl tr br bl) round by r
    def box(x0, y0, x1, y1, r=0, corners=(0, 0, 0, 0), fill=255):
        d.rounded_rectangle([(x0 + PAD) * K, (y0 + PAD) * K, (x1 + PAD) * K - 1, (y1 + PAD) * K - 1], r * K, fill, corners=tuple(map(bool, corners)))
    def poly(*pts): d.polygon([((x + PAD) * K, (y + PAD) * K) for x, y in pts], fill=255)
    right = (0, 1, 1, 0)
    if c == 'D':
        box(0, 0, W, H, 15, right); box(V, B, W - V, H - B, 6, right, 0)
    elif c in 'PR':
        low = 30
        box(0, 0, W, low, 9, right); box(V, B, W - V, low - B, 3, right, 0)
        box(0, 0, V, H)
        if c == 'R': poly((17, low - 1), (33, low - 1), (W + 1, H), (W - 15, H))
    elif c == 'N':
        poly((0, 0), (15, 0), (W, H), (W - 15, H))
        box(0, 0, 12, H); box(W - 12, 0, W, H)
    elif c == 'M':
        poly((0, 0), (14, 0), (36, 34), (22, 34)); poly((gw, 0), (gw - 14, 0), (22, 34), (36, 34))
        box(0, 0, 12, H); box(gw - 12, 0, gw, H)
    elif c == 'S':   # rounder than the 5
        box(0, 0, W, M1, 10, (1, 1, 0, 1)); box(V, B, W, M0, 4, (1, 0, 0, 1), 0)
        box(0, M0, W, H, 10, (0, 1, 1, 1)); box(0, M1, W - V, H - B, 4, (0, 1, 1, 0), 0)
        box(0, M0, 10, M1, 0, fill=0); box(0, 14, V, M0); box(0, M0 - 10, W / 2, M1, 10, (0, 0, 0, 1)); box(V, B, W, M0, 4, (1, 0, 0, 1), 0)
    return glyph(c, np.array(im) >= 128, w, h, -PAD, 1 - PAD, gw + 5)

if __name__ == '__main__':
    text = json.load(open(sys.argv[2]))['text'] if sys.argv[1] == '--digits' else text_font(sys.argv[1])
    json.dump({'text': text, 'digits': digit_font()}, open(sys.argv[2], 'w'), separators=(',', ':'))
