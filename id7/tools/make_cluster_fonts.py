#!/usr/bin/env python3
"""BCS Cluster: its three fonts as signed distance fields, into apps/bcs_cluster_theme/fonts_data.js (deflated, base64):

  num    the gear and the big numbers: Chakra Petch Bold (SIL Open Font License 1.1); the digits all as wide
  label  capitals, units and the small numbers: Chakra Petch SemiBold (SIL OFL 1.1)
  text   titles and artists: Inter Medium (SIL OFL 1.1)

None of them is BMW's. Needs fonttools, pillow, numpy, scipy and the npm packages @fontsource/chakra-petch and
@fontsource/inter unpacked:
    python3 tools/make_cluster_fonts.py <chakra files/> <inter files/>
"""
import base64, io, json, os, sys, zlib
import numpy as np
from fontTools.ttLib import TTFont
from PIL import Image, ImageDraw, ImageFont
from scipy.ndimage import distance_transform_edt

K = 4


def load(path):
    f = TTFont(path)
    f.flavor = None
    b = io.BytesIO()
    f.save(b)
    return b.getvalue(), set(f.getBestCmap())


def field(mask, w, h, sdf):
    i, o = distance_transform_edt(mask), distance_transform_edt(~mask)
    d = np.where(mask, i - 0.5, -(o - 0.5))
    f = np.clip(127.5 + d * 127.5 / (sdf * K), 0, 255).astype(np.float32)
    return np.clip(np.round(f.reshape(h, K, w, K).mean(axis=(1, 3))), 0, 255).astype(np.uint8)


def bake(files, chars, size, line, sdf, tabular):
    faces = [(ImageFont.truetype(io.BytesIO(b), size), ImageFont.truetype(io.BytesIO(b), size * K), cm) for b, cm in map(load, files)]
    cap = faces[0][0].getbbox('0')
    top0 = cap[1] - (line - (cap[3] - cap[1])) // 2   # the digits in the middle of the line
    glyphs, px = [], b''
    wide = max(round(faces[0][0].getlength(c)) for c in '0123456789')
    for c in chars:
        face = next((f for f in faces if ord(c) in f[2]), None)
        if not face:
            continue
        f, big, _ = face
        adv = round(f.getlength(c))
        if c in ' \u00a0':
            glyphs.append([ord(c), 0, 0, 0, 0, adv])
            continue
        l, t, r, b = f.getbbox(c)
        w, h = r - l + 2 * sdf, b - t + 2 * sdf
        im = Image.new('L', (w * K, h * K), 0)
        ImageDraw.Draw(im).text(((sdf - l) * K, (sdf - t) * K), c, font=big, fill=255)
        shift = 0
        if tabular and c.isdigit() and c != '1':
            shift, adv = (wide - adv) // 2, wide
        glyphs.append([ord(c), w, h, l - sdf + shift, t - top0 - sdf, adv])
        px += field(np.array(im) >= 128, w, h, sdf).tobytes()
    return {'line': line, 'sdf': sdf, 'glyphs': glyphs, 'px': base64.b64encode(zlib.compress(px, 9)).decode()}


def main():
    ch, it = sys.argv[1:3]
    cf = lambda w: [os.path.join(ch, 'chakra-petch-%s-%d-normal.woff' % (s, w)) for s in ('latin', 'latin-ext')]
    inter = [os.path.join(it, 'inter-%s-500-normal.woff' % s) for s in ('latin', 'latin-ext', 'vietnamese', 'cyrillic')]
    asc = ''.join(map(chr, range(32, 127)))
    wide = asc + ''.join(map(chr, range(0xa0, 0x180))) + ''.join(map(chr, range(0x1ea0, 0x1efa))) + 'ƠơƯư' + ''.join(map(chr, range(0x400, 0x460))) + '‘’“”–—…•'
    out = {
        'num': bake(cf(700)[:1], '0123456789PRNDMS-. ', 112, 96, 10, True),
        'label': bake(cf(600), asc + '\u00b0\u00b7', 40, 40, 6, True),
        'text': bake(inter, wide, 36, 44, 5, False),
    }
    dst = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'apps', 'bcs_cluster_theme', 'fonts_data.js')
    with open(dst, 'w') as f:
        f.write("'use strict';\n// made by tools/make_cluster_fonts.py: Chakra Petch and Inter, SIL Open Font License 1.1 (NOTICE)\n")
        f.write('module.exports = ' + json.dumps(out, separators=(',', ':')) + ';\n')
    for k, v in out.items():
        print(k, len(v['glyphs']), 'glyphs', len(v['px']) // 1024, 'KB')


main()
