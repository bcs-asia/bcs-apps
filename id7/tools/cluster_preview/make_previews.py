#!/usr/bin/env python3
"""The theme pictures on the app's Themes page (apps/bcs_cluster_theme/previews.js), from shoot.py's drawings:
    node record.js /tmp/pv && python3 shoot.py /tmp/pv && python3 make_previews.py /tmp/pv"""
import base64, json, os, sys, zlib
from PIL import Image
W, H = 384, 144
out = {'w': W, 'h': H}
for th, f in (('sport', 'sport-media'), ('apex', 'apex-g'), ('linear', 'linear-media'), ('track', 'track-g-shift')):
    im = Image.open(os.path.join(sys.argv[1], f + '.png')).convert('RGB').resize((W, H), Image.LANCZOS)
    out[th] = base64.b64encode(zlib.compress(im.tobytes(), 9)).decode()
dst = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..', 'apps', 'bcs_cluster_theme', 'previews.js')
with open(dst, 'w') as o:
    o.write("'use strict';\n// made by tools/cluster_preview/make_previews.py\nmodule.exports = " + json.dumps(out) + ';\n')
print(os.path.getsize(dst) // 1024, 'KB')
