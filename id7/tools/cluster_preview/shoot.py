#!/usr/bin/env python3
"""Draws record.js's logs to PNGs in Chrome (preview.html): python3 shoot.py <dir> [chrome]; also the start animation's frames."""
import base64, glob, json, os, sys
from playwright.sync_api import sync_playwright
d = sys.argv[1]
chrome = sys.argv[2] if len(sys.argv) > 2 else '/usr/bin/google-chrome'
with sync_playwright() as p:
    b = p.chromium.launch(executable_path=chrome, args=['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--no-sandbox'])
    pg = b.new_page(viewport={'width': 1920, 'height': 720})
    for f in sorted(glob.glob(os.path.join(d, '*.json'))):
        j = json.load(open(f)); name = os.path.basename(f)[:-5]
        pg.goto('file://' + os.path.join(os.path.dirname(os.path.abspath(__file__)), 'preview.html'))
        pg.evaluate('l => { LOG = l; }', j['log'])
        shots = [('', j['marks']['shown'])]
        if name in ('sport-nav', 'apex-g'):
            shots += [('-intro%04d' % t, j['marks']['intro'] + t) for t in (0, 200, 400, 600, 800, 1000, 1200)]
        for tag, t in shots:
            r = pg.evaluate('([t]) => { window.wide = []; const r = draw(t, [0,0,0]); r.png = document.getElementById("c").toDataURL("image/png"); return r; }', [t])
            open(os.path.join(d, name + tag + '.png'), 'wb').write(base64.b64decode(r['png'].split(',')[1]))
            if not tag or r['errs']: print(name + tag, 'layers', r['n'], 'wide', r['wide'], 'gl', r['gl'], *r['errs'][:2])
    b.close()
