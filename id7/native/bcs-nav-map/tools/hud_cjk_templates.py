#!/usr/bin/env python3
# SPDX-License-Identifier: GPL-3.0-or-later
# Copyright (C) 2026 BCS Automotive Solutions
"""BCS NAV 1.8.6: glyph templates for Waze's card in Chinese: the distance's units and, in the arrival box, the minutes'
first character and the units. Only characters that come apart as one glyph each (hud_banner.cpp split_line). Rendered
from Noto Sans CJK SC Bold (Adobe / Google, SIL Open Font License 1.1). The labels are code points in hex.
    usage: hud_cjk_templates.py OUT_DIR NotoSansCJK-Bold.ttc"""
import os, sys
from PIL import Image, ImageDraw, ImageFont

out, path = sys.argv[1:3]
SC = 2   # the face in the .ttc
name = lambda s: "".join("u%04x" % ord(c) for c in s)

def save(file, parts, font, gap):
    boxes = [font.getbbox(c) for c in parts]
    asc, desc = font.getmetrics()
    im = Image.new("L", (sum(b[2] - b[0] for b in boxes) + gap * (len(parts) - 1) + 24, asc + desc + 8), 0)
    d, x = ImageDraw.Draw(im), 12
    for c, b in zip(parts, boxes):
        d.text((x - b[0], 4), c, font=font, fill=255)
        x += b[2] - b[0] + gap
    im = im.crop((0, max(0, im.getbbox()[1] - 8), im.width, min(im.height, im.getbbox()[3] + 8)))
    with open(os.path.join(out, file), "wb") as f:
        f.write(b"P5\n%d %d\n255\n" % im.size + im.tobytes())

big, small = ImageFont.truetype(path, 42, index=SC), ImageFont.truetype(path, 34, index=SC)
UNITS = "\u7c73\u516c\u91cc\u5c3a\u5343"   # metre (mi), gong-li and qian-mi (km), gong-chi (m, Taiwan)
save("dist-%s-1.pgm" % name(UNITS), UNITS, big, 8)
for c in "\u5206" + UNITS:                              # (fen: minutes)
    save("str-%s-1.pgm" % name(c), "H" + c, small, 14)
