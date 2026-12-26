// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 BCS Automotive Solutions
'use strict';
/*
 * BCS Cluster's M Sport theme: the layout of BCS's locked picture master-1920x720.png, drawn by shaders. Nothing of the picture
 * itself is in here: the outlines are lines measured on it, the blues are polynomials fitted to it. Written in the picture's
 * pixels, 1920x720; FIT puts them on the panel (since 1.6.5 a little bigger than the picture and lower).
 *
 * Since 1.6.5 all that stands still is ONE ready-made picture (art_msport.js, baked from BAKED below by tools/msport_bake.py), shown
 * by one shader (ART_FS) in two layers, `art` and its lower strip `foot`: a byte a pixel and 2 x 256 colours. In 1.6.3 and 1.6.4 the
 * ribbon, the beam, the emblem, the car and both gauges were layers of a second shader, and the car drew none of them, while ART_FS
 * with the same picture did show. Why that one failed is not known; it is gone.
 * Live: the revs' fill, the ribbon's marks, the gauges' level, the numbers, the album.
 *
 * The M emblem (EMBLEM) is the owner's file, mark_msport.js: BMW's trade mark, for the private DEV build only.
 *
 * SIGN: BMW's speed limit sign, left open in the ground (measured on two frames of the owner's video of 2026-12-24; Cockpit+'s box
 * for it agrees within 2 px).
 * MAP (1.13.0, the owner's approved mockup): on the map's page the phone's map fills the whole blue shape (SHAPE); P and the speed stand in a soft shadow.
 * LINE: the picture's bottom line, the clock, the range and the outside temperature. BMW's own writing under it is covered in pieces,
 * the left and the right one only while we have the value that stands there. Never covered: BMW's belt and airbag lamps (LAMPS) and
 * GEAR, the window of its gear: what is drawn there is cut off by the cluster, and makes it put a black box over the gauges
 * (Cockpit+, shared/visible.js). The car's picture stands right of the lamps, as near to the belt lamp as they allow.
 * A value the car does not give is shown as "--", never made up.
 */
const zlib = require('zlib');
const CARS = require('./car');
const ART = { x: 85, y: 80, w: 1160, h: 460 }, RIB = { x: 916, y: 82, w: 664, h: 502 };
const TRIM = { x: 728, y: 544, w: 612, h: 114 }, OIL = { x: 1474, y: 380, w: 170, h: 188 }, FUEL = { x: 1634, y: 380, w: 170, h: 188 };
const PLATE = { x: 700, y: 231, w: 450, h: 132 };
const CELLS = 96, CAR = { cx: 834, cy: 682, k: 0.936 };     // (the picture's cells moved right, its car left: beside BMW's belt lamp; the car in the panel's own pixels: car.js)
const HAIR = { x: 1245, y: 262, w: 560, h: 9 };
const EMBLEM = { x: 152, y: 544, w: 88, h: 45 };
/* the picture's pixels to the panel's: as far as the hood (Cockpit+'s HOOD) and BMW's lamps allow. A layer stands on whole pixels; u: its
 * rect back in the picture's, so nothing shifts */
const FIT = { k: 1.04, x: -38, y: 16 }, PANEL_FOOT = { down: 9, fade: 5 }, SIGN = { x: 536, y: 618.5, r: 43 }, RIM = 3;
/* BMW's belt and airbag lamps (LAMPS): nothing of ours on them, no layer and no cover. Measured on the owner's photo of 1.13.1 (2026-12-25): the belt lamp x 587 to 625,
 * y 662 to 716; over it BMW's line, y 647 to 653, up to x 690, and right of them its small car with the open door, x 727 to 765, y 646 to 686: both covered since 1.13.2.
 * The airbag lamp was not lit in it. 1.12.x covered from x 642 on and half of that lamp was seen: so it stands about x 642, and MID is well clear of it. Not proven */
const MID = 700;
const LINE = { y: 648, left: [0, 504], mid: [MID, 1378], right: [1464, 1920], range: 29, temp: 23 }, GEAR = { x0: 1377, x1: 1463, y: 653 }, LAMPS = { x0: 505, x1: MID, y: 656 };
/* the ready-made picture's two layers, in the panel's pixels */
const SHEET = { art: { x: 40, y: 96, w: 1800, h: 552 }, foot: { x: 764, y: 648, w: 576, h: 64 } };
function fit(r) {
    const x = Math.round(r.x * FIT.k + FIT.x), y = Math.round(r.y * FIT.k + FIT.y), w = Math.round((r.x + r.w) * FIT.k + FIT.x) - x, h = Math.round((r.y + r.h) * FIT.k + FIT.y) - y;
    return { x: x, y: y, w: w, h: h, u: [(x - FIT.x) / FIT.k, (y - FIT.y) / FIT.k, w / FIT.k, h / FIT.k].map((v) => Math.round(v * 1000) / 1000) };
}
/* where a layer goes: the ground is the whole panel, the emblem keeps its file's own pixels */
function place(name, r) {
    if (name === 'ground') return Object.assign({ u: [r.x, r.y, r.w, r.h] }, r);
    if (SHEET[name]) return Object.assign({ u: [(r.x - FIT.x) / FIT.k, (r.y - FIT.y) / FIT.k, r.w / FIT.k, r.h / FIT.k].map((v) => Math.round(v * 1000) / 1000) }, r);
    const q = fit(r);
    return name === 'mark' ? { x: Math.round(q.x + (q.w - r.w) / 2), y: Math.round(q.y + (q.h - r.h) / 2), w: r.w, h: r.h, u: [r.x, r.y, r.w, r.h] } : q;
}
const HEX = { x: 86, y: 125, w: 740, h: 414 };            // the left panel's box: the album
/* the whole blue shape, its corners clockwise in the panel's pixels, and its box: the phone's map */
const SHAPE = [[52, 357], [165, 147], [1138, 147], [1254, 347], [1131, 556], [1100, 574], [183, 574]], MAP = { x: 52, y: 147, w: 1202, h: 427 };
/* the part of the phone's picture there. It keeps its arrow in the middle of its width (1088 of the hosted target's pixels) and its lower end at about row 370 of 480:
 * enlarged 1.2 x the arrow stands at x 600, y 500, clear of P and with the street name it writes under it */
function mapPart(targets) {
    const m = /(?:^|,)map:(\d+)x(\d+)/.exec(String(targets || '')), k = m ? Number(m[1]) / 1088 : 1, q = m ? Number(m[2]) / 480 : 1, e = (v) => Math.round(v / 2) * 2;
    return { src_x: e(88 * k), src_y: e(72 * q), src_w: e(1000 * k), src_h: e(354 * q) };
}
/* the rev scale: a fraction f of it stands at y0 - f * h */
const SCALE = { y0: 563.5, h: 447.5 };
const PINK = [0.975, 0.668, 0.682], WHITE = [0.98, 0.985, 1];

const f1 = (v) => { const s = String(Math.round(v * 1000) / 1000); return /[.]/.test(s) ? s : s + '.0'; };
const HEAD = `precision highp float;
varying vec2 v_uv;
uniform vec4 u_rect;
uniform float u_live;
uniform float u_rev;
float sat(float v) { return clamp(v, 0.0, 1.0); }
float aa(float d) { return sat(0.5 - d); }
void ov(inout vec3 c, vec3 k, float a) { c = mix(c, k, sat(a)); }
/* how far p is past a leaning line x = x0 + k (y - 332), to its right (R) or left (L) */
#define R(x0, k) ((p.x - (x0) - (k) * (p.y - 332.0)) / sqrt(1.0 + (k) * (k)))
#define L(x0, k) (-R(x0, k))
float seg(vec2 p, vec2 a, vec2 b) { p -= a; b -= a; return length(p - b * sat(dot(p, b) / dot(b, b))); }
void out4(vec3 c, float a) { a *= u_live; gl_FragColor = vec4(c * a, a); }
`;
const P = 'vec2 p = u_rect.xy + v_uv * u_rect.zw;\n';
const SLOT = 'float slot(vec2 p) { return max(max(max(L(83.07, -0.5432), L(87.60, 0.6088)), R(710.85, -0.5612)), max(125.8 - p.y, p.y - 537.6)); }\n';

/* how much of BMW's own is covered at p, in the panel's pixels: down to u_bottom, below it only the pieces of its writing for which we have the value (u_line); never its belt
 * and airbag lamps, its gear window and, where left open (u_sign), its speed limit sign. For the ground, and for the shutdown animation over it (stop.js) */
const COVER = `uniform float u_bottom;
uniform float u_sign;
uniform vec3 u_line;
float span(float x, float a, float b) { return step(a, x) * step(x, b); }
float cover(vec2 p, float up, float sign) {
    float a = sat((u_bottom + ${f1(PANEL_FOOT.fade)} - p.y) / ${f1(PANEL_FOOT.fade)}) * up;
    vec3 on = u_line * vec3(span(p.x, ${LINE.left.map(f1)}), span(p.x, ${LINE.mid.map(f1)}), span(p.x, ${LINE.right.map(f1)}));
    a = max(a, max(on.x, max(on.y, on.z)) * step(${f1(LINE.y)}, p.y) * up);
    a *= 1.0 - span(p.x, ${f1(LAMPS.x0)}, ${f1(LAMPS.x1)}) * step(${f1(LAMPS.y)}, p.y);
    a *= 1.0 - span(p.x, ${f1(GEAR.x0)}, ${f1(GEAR.x1)}) * step(${f1(GEAR.y)}, p.y);
    return a * mix(1.0, sat(length(p - vec2(${f1(SIGN.x)}, ${f1(SIGN.y)})) - ${f1(SIGN.r)} + 0.5), sign);
}
/* the sign's lower edge reaches ${f1(SIGN.y + SIGN.r - LAMPS.y)} px into the lamps' opening: closed with the sign while an animation plays or the black after it stands (1.30.0; it showed there alone),
 * never while the gauges are up: that strip is the lamps' */
float rim(vec2 p) { return step(abs(p.x - ${f1(SIGN.x)}), ${f1(SIGN.r)}) * step(${f1(LAMPS.y - 2)}, p.y) * step(p.y, ${f1(SIGN.y + SIGN.r + RIM)}); }
`;
/* for the start and shutdown animations, which cover the panel to its foot: 0 in BMW's gear window (a pixel of ours there is cut off and brings the cluster's black safety box),
 * 1 outside; gearDim: into black round it (BLACK UNIT 01's start); above: 1 above the black strip they leave at the foot (the owner, 2026-12-26), in which BMW's letter stands alone, 0 in it */
const STRIP = GEAR.y - 10;
const WINDOW = `float gearFar(vec2 p) { return length(max(vec2(max(${f1(GEAR.x0)} - p.x, p.x - ${f1(GEAR.x1)}), ${f1(GEAR.y)} - p.y), 0.0)); }
float gearFree(vec2 p) { return step(0.5, gearFar(p)); }
float gearDim(vec2 p) { return smoothstep(1.0, 40.0, gearFar(p)); }
float above(vec2 p) { return aa(p.y - ${f1(STRIP)}); }
`;
/* the ground: black over BMW's (closed under the M start animation too) */
const GROUND = HEAD + `uniform float u_start;
` + COVER + `void main() {
    ${P}    float up = smoothstep(0.0, 0.12, max(u_rev, sat(u_start * 8.0)));
    out4(vec3(0.0), max(cover(p, up, u_sign * smoothstep(0.6, 1.0, u_rev)), rim(p) * up * (1.0 - smoothstep(0.6, 1.0, u_rev))));
}`;
/* BAKED. A hair line at the right, behind the ribbon */
const HAIR_FS = HEAD + `void main() {
    ${P}    out4(vec3(0.27), aa(abs(p.y - 266.5) - 0.5) * sat((1804.0 - p.x) / 400.0));
}`;

/* the four blue facets, their hair lines and the upper cyan mark */
const FACETS = HEAD + `float edge(float e) { return aa(abs(e + 1.1) - 0.9); }
vec4 left(vec2 p, float u, float v) {
    float e0 = L(83.07, -0.5432), e1 = L(87.60, 0.6088), e2 = R(710.85, -0.5612), e3 = 125.8 - p.y, e4 = p.y - 537.6;
    float d = max(max(max(max(e0, e1), e2), e3), e4);
    vec3 c = vec3(0.0014, 0.1309, 0.315)
        + vec3(0.0031, 0.1169, 0.2535) * u
        + vec3(0.0012, 0.0116, 0.0254) * v
        + vec3(0.0022, 0.1002, 0.2167) * u * u
        + vec3(0.0008, 0.0618, 0.1402) * u * v
        + vec3(-0.0041, 0.2168, 0.4808) * v * v
        + vec3(-0.0004, 0.0445, 0.1003) * u * u * v
        + vec3(-0.0024, -0.0303, -0.0789) * u * v * v
        + vec3(-0.0009, -0.0062, 0.0008) * v * v * v
        + vec3(0.0061, -0.0484, -0.0962) * v * v * v * v;
    c *= aa(d);
    float in_ = step(-2.6, d);
    c += (vec3(0.0048, 0.431, 0.7071) + vec3(0.0029, 0.4767, 0.8073) * u) * edge(e0) * in_;
    c += (vec3(-0.0166, -0.0145, 0.0176) + vec3(-0.0202, -0.0281, 0.0025) * u) * edge(e1) * in_;
    c += (vec3(0.0348, 0.0884, 0.0957) + vec3(-0.0327, -0.0845, -0.1368) * u) * edge(e2) * in_;
    c += (vec3(0.1234, 0.2225, 0.2162) + vec3(0.0207, 0.0125, 0.0249) * u) * edge(e3) * in_;
    c += (vec3(0.0262, 0.2047, 0.2633) + vec3(0.0014, -0.0088, -0.0336) * u) * edge(e4) * in_;
    return vec4(c, d);
}
vec4 top(vec2 p, float u, float v) {
    float e0 = L(717.1, -0.556), e1 = R(1255.07, 0.6016), e2 = R(1087.5, -0.575), e3 = 125.8 - p.y, e4 = p.y - 230.6;
    float d = max(max(max(max(e0, e1), e2), e3), e4);
    vec3 c = vec3(2.2792, 2.6686, 2.0526)
        + vec3(0.1144, 0.224, 0.0737) * u
        + vec3(13.2501, 14.453, 9.7314) * v
        + vec3(-0.0584, -0.0985, 0.0709) * u * u
        + vec3(0.3439, 0.7707, 0.6112) * u * v
        + vec3(28.4941, 31.7211, 23.0209) * v * v
        + vec3(-0.1963, -0.4186, -0.1637) * u * u * v
        + vec3(0.0743, 0.2043, 0.2841) * u * v * v
        + vec3(26.7272, 29.7514, 22.4444) * v * v * v
        + vec3(9.2767, 10.2948, 8.0132) * v * v * v * v;
    c *= aa(d);
    float in_ = step(-2.6, d);
    c += (vec3(-0.0211, -0.1689, -0.3527) + vec3(0.1551, -0.4201, -1.0108) * u) * edge(e0) * in_;
    c += (vec3(-0.1102, -0.1915, -0.2429) + vec3(0.1288, 0.1914, 0.2144) * u) * edge(e1) * in_;
    c += (vec3(0.3842, -0.4548, -0.7389) + vec3(-0.3652, 0.8455, 1.2613) * u) * edge(e2) * in_;
    c += (vec3(0.1476, 0.1886, 0.0917) + vec3(0.0393, 0.0329, 0.0277) * u) * edge(e3) * in_;
    c += (vec3(0.1556, 0.3089, 0.3845) + vec3(-0.0327, 0.0013, 0.0019) * u) * edge(e4) * in_;
    return vec4(c, d);
}
vec4 bot(vec2 p, float u, float v) {
    float e0 = L(715.4, -0.565), e1 = R(1083.3, -0.607), e2 = 362.6 - p.y, e3 = p.y - 538.0;
    float d = max(max(max(e0, e1), e2), e3);
    vec3 c = vec3(0.0094, 0.1658, 0.418)
        + vec3(0.0113, 0.1513, 0.2955) * u
        + vec3(-0.0944, -0.2174, -0.6096) * v
        + vec3(-0.0127, -0.1811, -0.3902) * u * u
        + vec3(-0.0303, -0.0855, 0.033) * u * v
        + vec3(0.3185, 0.7951, 1.9381) * v * v
        + vec3(0.0186, -0.0661, -0.2082) * u * u * v
        + vec3(0.0182, 0.1781, 0.2298) * u * v * v
        + vec3(-0.4257, -0.6056, -1.331) * v * v * v
        + vec3(0.1982, 0.1755, 0.2944) * v * v * v * v;
    c *= aa(d);
    float in_ = step(-2.6, d);
    c += (vec3(0.0043, -0.1636, -0.3692) + vec3(0.0047, -0.4893, -1.2935) * u) * edge(e0) * in_;
    c += (vec3(-0.0112, -0.0193, -0.1574) + vec3(0.0417, 0.1806, 0.5057) * u) * edge(e1) * in_;
    c += (vec3(0.0852, 0.2259, 0.3299) + vec3(0.005, 0.0363, 0.0611) * u) * edge(e2) * in_;
    c += (vec3(0.0282, 0.1534, 0.1819) + vec3(0.076, 0.0104, -0.1248) * u) * edge(e3) * in_;
    return vec4(c, d);
}
vec4 side(vec2 p, float u, float v) {
    float e0 = L(1090.2, -0.605), e1 = R(1252.02, 0.5746), e2 = R(1233.82, -0.6098), e3 = p.y - 537.7;
    float d = max(max(max(e0, e1), e2), e3);
    vec2 q = vec2(e2, e3) + 17.0;                      // its lower right corner is round
    d = max(d, length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - 17.0);
    vec3 c = vec3(0.2315, 1.324, 1.9292)
        + vec3(-0.549, -2.5233, -3.1518) * u
        + vec3(-0.4629, -2.0359, -2.2717) * v
        + vec3(0.3256, 1.4095, 1.6824) * u * u
        + vec3(0.9085, 3.9457, 4.0775) * u * v
        + vec3(0.2161, 0.9465, 1.2342) * v * v
        + vec3(-0.4295, -1.8792, -1.7464) * u * u * v
        + vec3(-0.2355, -0.7844, -0.775) * u * v * v
        + vec3(-0.0059, 0.0735, 0.1849) * v * v * v
        + vec3(-0.0103, -0.1055, -0.2195) * v * v * v * v;
    c *= aa(d);
    float in_ = step(-2.6, d);
    c += (vec3(0.0121, -0.0505, -0.2332) + vec3(0.0039, -0.1347, -0.1683) * u) * edge(e0) * in_;
    c += (vec3(0.0396, -0.1061, -0.2818) + vec3(-0.0427, 0.1091, 0.2899) * u) * edge(e1) * in_;
    c += (vec3(0.0059, 0.3536, 0.0416) + vec3(0.0446, -0.2416, 0.1515) * u) * edge(e2) * in_;
    c += (vec3(0.0126, 0.0679, 0.0375) + vec3(0.0624, 0.1162, 0.1607) * u) * edge(e3) * in_;
    return vec4(c, d);
}
void main() {
    ${P}    float u = (p.x - 660.0) / 600.0, v = (p.y - 332.0) / 210.0;
    vec4 a = left(p, u, v), b = top(p, u, v), c = bot(p, u, v), d = side(p, u, v);
    vec3 k = vec3(0.0, 0.003, 0.014) * step(727.0 - 0.565 * (p.y - 300.0), p.x) * step(p.x, 1109.0 - 0.6 * (p.y - 300.0)) * step(231.0, p.y) * step(p.y, 362.0) + max(a.rgb, 0.0) * step(a.w, 0.6) + max(b.rgb, 0.0) * step(b.w, 0.6) + max(c.rgb, 0.0) * step(c.w, 0.6) + max(d.rgb, 0.0) * step(d.w, 0.6);
    float in_ = aa(min(min(a.w, b.w), min(c.w, d.w)));
    float h = min(min(min(seg(p, vec2(661.8, 128.0), vec2(431.0, 536.0)), seg(p, vec2(586.0, 266.5), vec2(746.0, 266.5))), min(seg(p, vec2(586.0, 266.5), vec2(667.0, 406.0)), seg(p, vec2(679.5, 400.5), vec2(735.0, 497.0)))),
        min(min(seg(p, vec2(814.5, 363.0), vec2(712.7, 536.0)), seg(p, vec2(1101.0, 128.0), vec2(1240.0, 368.0))), min(seg(p, vec2(1179.5, 266.5), vec2(1246.0, 266.5)), min(seg(p, vec2(1039.0, 502.0), vec2(1128.0, 502.0)), seg(p, vec2(1039.0, 502.0), vec2(1015.0, 541.0))))));
    k += mix(vec3(0.09), vec3(0.13, 0.25, 0.30), in_) * sat(1.15 - h);
    float m = min(seg(p, vec2(668.6, 114.5), vec2(684.0, 88.0)), min(seg(p, vec2(684.0, 88.0), vec2(688.0, 85.2)), seg(p, vec2(688.0, 85.2), vec2(755.5, 85.2)))) - 1.9;
    m = max(m, p.y - 115.4);
    ov(k, mix(vec3(0.16, 0.72, 0.90), vec3(0.36, 0.91, 1.0), sat(1.0 - (p.y - 84.0) / 30.0)), aa(m));
    gl_FragColor = vec4(k, 1.0);
}`;

/* the ready-made picture on the cluster. It opens to both sides from the gear with an edge of light, in a few plain sums: 1.6.4's sweep took
 * three exponentials and two curves a pixel. Its two sets of 256 colours stand side by side: the facets' (row of BLUE), all else's.
 * Where the phone's map is up (u_none 0, u_nav 1) the whole blue shape is clear: a thin blue edge, and a soft shadow for P and the speed */
const BLUE = 'step(p.y, 541.5) * step(p.x, p.y < 121.0 ? 800.0 : 1255.0 - 0.6086 * (p.y - 332.0))';
const SHAPE_D = 'float shape(vec2 w) { return ' + SHAPE.map((c, i) => { const n = SHAPE[(i + 1) % SHAPE.length], x = n[0] - c[0], y = n[1] - c[1], l = Math.hypot(x, y); return `dot(w - vec2(${f1(c[0])}, ${f1(c[1])}), vec2(${(y / l).toFixed(6)}, ${(-x / l).toFixed(6)}))`; }).reduce((a, b) => 'max(' + a + ', ' + b + ')') + '; }\n';
const ART_FS = HEAD + SHAPE_D + `uniform sampler2D u_tex;
uniform sampler2D u_pal;
uniform vec4 u_src;
uniform float u_none;
uniform float u_nav;
uniform float u_sign;
void main() {
    ${P}    float i = texture2D(u_tex, u_src.xy + v_uv * u_src.zw).r * 255.0 + 256.0 * (1.0 - ${BLUE});
    vec3 t = texture2D(u_pal, vec2((i + 0.5) / 512.0, 0.5)).rgb;
    vec2 w = p * ${f1(FIT.k)} + vec2(${f1(FIT.x)}, ${f1(FIT.y)}), z = w - vec2(${f1(SIGN.x)}, ${f1(SIGN.y)});
    float a = 1.0;
    if (u_nav > 0.5) {
        float d = shape(w), map = (1.0 - u_none) * aa(d), edge = aa(abs(d + 1.6) - 1.2), rim = 0.80 * smoothstep(-30.0, 0.0, d) * (1.0 - edge);
        float dark = 0.93 * (1.0 - smoothstep(0.30, 1.0, length((w - vec2(1012.0, 385.0)) / vec2(235.0, 185.0)))), m = max(edge, 1.0 - (1.0 - rim) * (1.0 - dark));
        vec3 k = mix(vec3(0.02, 0.16, 0.52) * rim * (1.0 - dark) / max(m, 0.004), vec3(0.09, 0.47, 1.0), edge);
        t *= 1.0 - (1.0 - u_none) * step(0.0, d) * step(d, 5.0);         // (nothing of the panels' own edge round it)
        a = mix(1.0, m, map); t = mix(t, k * m, map) / max(a, 0.004);
    }
    if (u_sign > 0.5 && dot(z, z) < ${f1(SIGN.r * SIGN.r)}) a = 0.0;
    if (u_rev < 0.999) {
        float s = abs(p.x + 0.58 * (p.y - 332.0) - 960.0) * 0.00111, e = u_rev * 1.25 - s;
        t *= sat(e * 10.0) + 2.0 * sat(1.0 - abs(e - 0.05) * 16.0) * (1.0 - u_rev); a *= sat(u_rev * 8.0);
    }
    out4(t, a);
}`;

/* BAKED. The ribbon with nothing on it: the dark red band, the red edge, the lines at its head and foot */
const RIBBON = HEAD + `void main() {
    ${P}    vec3 c = vec3(0.0);
    float y = p.y;
    float hl = R(1269.4, -0.6075), band = max(max(-hl, R(1371.2, -0.6125)), max(90.5 - y, y - 568.0));
    vec3 k = mix(vec3(0.535, 0.0, 0.062), vec3(0.60, 0.0, 0.073), sat(1.0 - abs(y - 250.0) / 150.0));
    k = mix(k, vec3(0.46, 0.0, 0.056), sat((y - 330.0) / 150.0)); k = mix(k, vec3(0.74, 0.0, 0.055), sat((y - 494.0) / 22.0));
    ov(c, k, aa(band));
    // the red edge
    float red = max(max(L(1408.6, -0.613), R(1427.4, -0.613)), max(84.0 - y, y - 568.0));
    ov(c, vec3(0.978, 0.014, 0.142), aa(red));
    // the bright line along the band's left, round into the lines at the head and the foot
    float cut = max(97.0 - y, y - 555.0), l1 = max(abs(hl) - 2.6, cut), l0 = max(abs(hl) - 0.9, cut);
    float foot = max(max(571.0 - y, y - 580.6), max(L(774.6, 0.60), p.x - 1270.0));
    vec2 q = vec2(R(1427.4, -0.613), y - 580.6) + 14.0; float sk = length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - 14.0;   // the foot's round corner
    float base = max(sk, max(564.6 - y, L(1267.5, -0.6075)));
    ov(c, vec3(0.978, 0.008, 0.092), aa(max(foot, sk)) + aa(base));
    float bend = max(abs(length(p - vec2(1110.0, 549.5)) - 22.0), max(556.0 - y, 1110.0 - p.x));
    float line = max(abs(y - 572.6) - 1.3, max(p.x - 1110.0, L(774.6, 0.60)));
    ov(c, vec3(0.985, 0.60, 0.63), aa(line) * (0.25 + 0.75 * sat((p.x - 930.0) / 160.0)) + aa(bend - 2.2) * step(p.x, 1132.0));
    ov(c, vec3(0.99, 0.13, 0.20), aa(l1)); ov(c, vec3(0.99, 0.68, 0.72), aa(l0));
    float head = max(max(84.0 - y, y - 90.2), max(L(1156.0, -0.60), R(1427.4, -0.613)));
    ov(c, vec3(0.97, 0.06, 0.15), aa(head)); ov(c, vec3(1.0, 0.60, 0.64), aa(max(head, abs(y - 87.0) - 1.0)));
    float bent = max(abs(length(p - vec2(1402.0, 98.0)) - 9.0) - 2.0, max(y - 98.5, 1403.0 - p.x));
    ov(c, vec3(0.97, 0.20, 0.28), aa(bent));
    float a = max(max(max(aa(band), aa(red)), max(aa(l1), aa(head))), max(max(aa(foot), aa(base)), max(aa(bend - 2.2), aa(bent))));
    float lane = max(max(-hl, R(1427.4, -0.613)), max(84.0 - y, y - 571.0));
    gl_FragColor = vec4(c, max(aa(lane), sat(max(c.r, a) * 1.0)));
}`;
/* the ribbon's ticks and, inside its edge, the shift point's marking: yellow for the last 500 rpm before the redline, red from there to the scale's end;
 * as the scale and the redline are set */
const MARKS = HEAD + `uniform float u_n;
uniform float u_red;
void main() {
    ${P}    float y = p.y, t = (${f1(SCALE.y0)} - y) / ${f1(SCALE.h)}, r = R(1404.0, -0.6135);
    if (r > 3.0 || L(1379.5, -0.6135) > 1.0) { gl_FragColor = vec4(0.0); return; }
    float near = abs(fract(t * u_n + 0.5) - 0.5) / u_n * ${f1(SCALE.h)}, i = floor(t * u_n + 0.5);
    float tick = aa(max(near - 2.0, max(r, L(1379.5, -0.6135)))) * step(0.5, i) * step(i, u_n);
    float zone = max(max(r + 0.6, -r - 7.4), 4.6 - near), at = (t - u_red) * ${f1(SCALE.h)};
    float red = aa(max(zone, max(-at, (t - 1.0) * ${f1(SCALE.h)}))), yel = aa(max(zone, max(at, -at - 0.5 / u_n * ${f1(SCALE.h)})));
    vec3 c = mix(mix(vec3(1.0, 0.22, 0.27), vec3(1.0, 0.16, 0.15), red), vec3(1.0, 0.90, 0.10), yel);
    out4(c, max(tick, max(red, yel)) * smoothstep(0.75, 0.9, u_rev));
}`;


/* the album over the whole left facet, its foot dark for the writing; no album: the facet */
const ALBUM = HEAD + SLOT + `uniform sampler2D u_tex;
uniform float u_has;
uniform float u_page;
void main() {
    ${P}    float d = slot(p), y = sat((p.y - 372.0) / 110.0);
    vec3 t = texture2D(u_tex, v_uv).rgb * (0.96 - 0.80 * y * (2.0 - y));
    t = mix(t, vec3(0.20, 0.56, 1.0), aa(abs(d + 1.6) - 1.0) * 0.8);
    out4(t, aa(d + 0.6) * u_has * u_page * smoothstep(0.6, 1.0, u_rev));
}`;

/* the pages temperatures and power, after the owner's photo (2026-12-25): the panel's light blue and red stripe, and four bars under one another. A bar: four slanted
 * quarters, white up to the value with a small tip there, dark after it, a fine line under it; light blue up to u_cold, red from u_hot. u_fill 0 to 1, under 0: not
 * known, all dark. u_at: where the bars begin, the first one's middle, how far apart, how long; u_icon 1: the signs beside them and the units' lines (temperatures) */
const GAUGES = { row: [234, 304, 374, 444], x: 298, len: 282 };
const BARS = HEAD + SLOT + `uniform vec4 u_fill;
uniform vec4 u_c;
uniform vec4 u_cold;
uniform vec4 u_hot;
uniform vec4 u_at;
uniform float u_icon;
uniform float u_page;
float pick(vec4 v, float i) { return i < 0.5 ? v.x : i < 1.5 ? v.y : i < 2.5 ? v.z : v.w; }
float stem(vec2 q) { return min(seg(q, vec2(0.0, -17.0), vec2(0.0, 1.0)) - 3.0, length(q - vec2(0.0, 3.0)) - 4.4); }
/* gearbox, coolant, oil, tyre */
float sign_(vec2 q, float i) {
    float d;
    if (i < 0.5) { float r = length(q), w = 6.2832 / 8.0, a = abs(mod(atan(q.y, q.x) + w * 0.5, w) - w * 0.5) * r; d = min(abs(r - 12.5) - 1.9, max(abs(r - 16.4) - 2.4, a - 3.0)); return min(max(d, 3.0 - length(q - vec2(0.0, clamp(q.y, -20.0, 3.0)))) , stem(q)); }
    if (i < 1.5) { d = min(abs(q.y - 7.0 - 1.4 * sin(q.x * 0.42)), abs(q.y - 13.0 - 1.4 * sin(q.x * 0.42))) - 1.3; return min(max(max(d, abs(q.x) - 19.0), 6.6 - length(q - vec2(0.0, 3.0))), stem(q)); }
    if (i < 2.5) {
        d = min(min(seg(q, vec2(-15.0, -4.0), vec2(-12.0, 11.0)), seg(q, vec2(-12.0, 11.0), vec2(9.0, 11.0))), min(seg(q, vec2(9.0, 11.0), vec2(20.0, -3.0)), seg(q, vec2(-15.0, -4.0), vec2(-6.0, -4.0))));
        d = min(d, min(min(seg(q, vec2(6.0, -1.0), vec2(20.0, -3.0)), seg(q, vec2(-15.0, -3.0), vec2(-21.0, -6.0))), seg(q, vec2(-21.0, -6.0), vec2(-23.0, -1.0)))) - 1.4;
        return min(min(d, length(q - vec2(23.0, 6.0)) - 1.9), stem(q - vec2(0.0, -1.0)));
    }
    vec2 z = (q + vec2(3.0, 0.0)) / vec2(16.0, 12.0), y = (q - vec2(4.0, 6.0)) / vec2(17.0, 12.0); float o = (length(z) - 1.0) * 12.0;
    d = min(abs(o + 1.6) - 1.7, max((length(y) - 1.0) * 12.0, 2.2 - o)); return min(d, stem((q + vec2(3.0, 2.0)) / 0.9) * 0.9);
}
void main() {
    if (u_page <= 0.0) { gl_FragColor = vec4(0.0); return; }
    ${P}    float d = slot(p); if (d > 0.5) { gl_FragColor = vec4(0.0); return; }
    vec3 c = vec3(0.0); float a = 0.0;
    float s = p.x + 0.561 * (p.y - 125.8), t = (p.y - 125.8) / 411.8, in_ = aa(d + 2.4);
#define ON(k, m) { float m_ = sat(m); c = mix(c, k, m_); a = m_ + a * (1.0 - m_); }
    ON(vec3(0.17, 0.52, 1.0), aa(max(466.0 - s, s - 552.0) * 0.872) * in_ * 0.88 * (1.0 - smoothstep(0.42, 0.80, t)))
    ON(vec3(0.93, 0.20, 0.38), aa(max(628.0 - s, s - 706.0) * 0.872) * in_ * 0.94 * (1.0 - smoothstep(0.42, 0.80, t)))
    float i = clamp(floor((p.y - u_at.y) / u_at.z + 0.5), 0.0, 3.0), y = p.y - u_at.y - i * u_at.z, x = p.x - u_at.x + 0.6 * y, f = pick(u_fill, i), h = pick(u_hot, i), w = u_at.w, u = x / w;
    float ends = max(-x, x - w) * 0.857, gap = 1.2 - (0.5 - abs(fract(u * 4.0) - 0.5)) * w * 0.25 * 0.857 - 1000.0 * (1.0 - step(0.1, u) * step(u, 0.9)), v = (f * w - x) * 0.857;
    float hot = step(h, u);
    ON(mix(vec3(0.004, 0.010, 0.045), vec3(0.30, 0.0, 0.05), hot), aa(max(abs(y) - 5.5, ends)) * 0.90)
    ON(mix(vec3(0.97, 0.98, 1.0), vec3(0.98, 0.10, 0.18), hot), aa(max(abs(y - 6.6) - 1.0, ends)))
    vec3 k = mix(mix(vec3(0.985, 0.99, 1.0), vec3(0.62, 0.86, 1.0), step(u, pick(u_cold, i))), vec3(1.0, 0.16, 0.22), max(hot, pick(u_c, i)));
    if (f > 0.0) { ON(k, aa(max(max(max(-5.5 - y, y - 7.6), max(ends, -v)), gap))) ON(k, aa(max(max(-9.5 - y, y), max(max(-v, v - 7.0), -x)))) }
    if (u_icon > 0.5) {
        ON(vec3(0.95, 0.96, 0.98), aa(sign_(p - vec2(234.0, u_at.y + i * u_at.z - 9.0), i)))
        ON(vec3(0.80, 0.87, 1.0), aa(max(abs(y + 1.0) - 0.8, abs(p.x - 606.0) - 19.0)) * 0.8)
    }
    out4(c / max(a, 0.004) * step(0.004, a), a * u_page * smoothstep(0.6, 1.0, u_rev));
}`;

/* the revs: a white edge where they are; under it white, pink, then red. A round of ticks stays readable in it.
 * u_shift 1: past the shift point the fill goes to white-hot. All of it from the revs' own value */
const TACH = HEAD + `uniform float u_rpm;
uniform float u_red;
uniform float u_n;
uniform float u_shift;
void main() {
    ${P}    float y = p.y, at = ${f1(SCALE.y0)} - ${f1(SCALE.h)} * u_rpm, hl = R(1267.2, -0.6075), r = R(1427.6, -0.613), t = (${f1(SCALE.y0)} - y) / ${f1(SCALE.h)};
    float in_ = max(-hl, r), d = y - at, on = step(0.004, u_rpm) * step(y, 565.0);
    if (in_ > 1.0 || d < -8.0 || on < 0.5) { gl_FragColor = vec4(0.0); return; }      // (three quarters of the layer: worked out for nothing until 1.6.5)
    vec3 c = vec3(0.0);
    float deep = max(d - 7.0, 0.0);
    vec3 k = mix(vec3(0.972, 0.935, 0.945), vec3(0.98, 0.735, 0.74), sat(deep / 38.0));
    k = mix(k, vec3(0.985, 0.10, 0.17), sat((deep - 38.0) / 95.0));
    k = mix(k, vec3(0.86, 0.0, 0.09), sat((deep - 133.0) / 190.0));
    k = mix(k, vec3(1.0, 0.94, 0.90), u_shift * 0.55 * sat(1.0 - deep / 260.0));
    ov(c, k, aa(max(in_, max(6.2 - d, y - 564.8))));
    // its edges, bright
    float side_ = max(max(6.2 - d, y - 564.8), min(max(-hl, hl - 3.2), max(r, -r - 3.2)));
    ov(c, vec3(1.0, 0.965, 0.97), aa(side_) * (1.0 - 0.75 * sat((deep - 60.0) / 140.0)));
    // the ticks, dark in the light
    float near = abs(fract(t * u_n + 0.5) - 0.5) / u_n * ${f1(SCALE.h)}, i = floor(t * u_n + 0.5);
    float tick = max(max(near - 1.5, max(R(1404.0, -0.6135), L(1379.5, -0.6135))), 9.0 - d);
    ov(c, vec3(0.30, 0.0, 0.03), aa(tick) * step(0.5, i) * 0.85);
    ov(c, vec3(1.0), aa(max(abs(d) - 3.6, in_)));
    float a = aa(max(in_, max(-6.6 - d, y - 564.8))) * on;
    out4(c, a * smoothstep(0.75, 0.9, u_rev));
}`;

/* BAKED. Under the panels: the lower cyan mark, a beam from blue to red, four cells */
const TRIM_FS = HEAD + `float cell(vec2 p, float x, float w) { return max(max(-(p.x - x + 0.588 * (p.y - 655.0)) * 0.862, (p.x - x - w + 0.588 * (p.y - 655.0)) * 0.862), max(598.6 - p.y, p.y - 655.8)); }
void main() {
    ${P}    vec3 c = vec3(0.0); float a = 0.0;
    float m = min(seg(p, vec2(737.0, 548.0), vec2(747.5, 566.0)), seg(p, vec2(766.0, 576.2), vec2(850.0, 576.2)));
    m = min(m, max(abs(length(p - vec2(766.0, 555.0)) - 21.2), max(p.x - 766.0, 566.0 - p.y)));
    a = aa(m - 2.0); c = vec3(0.24, 0.80, 0.97) * a;
    // the beam
    float lx = p.x - 751.5 + 0.60 * (p.y - 590.0), rx = p.x - 1259.0 - 0.60 * (p.y - 590.0), x = (p.x - 752.0) / 508.0, dn = p.y - 592.0;
    float in_ = aa(-lx) * aa(rx) * step(589.5, p.y);
    vec3 b = vec3(0.0, 0.50, 0.95) * sat(1.0 - dn / 33.0) * sat(1.0 - (p.x - 752.0) / 160.0) * sat(1.25 - (p.x - 752.0) / 200.0 * sat(dn / 8.0));
    b += vec3(0.66, 0.04, 0.10) * pow(sat(1.0 - dn / 30.0), 1.5) * smoothstep(960.0, 1170.0, p.x) * (1.0 - 0.35 * sat((p.x - 1200.0) / 60.0));
    b *= mix(1.0, sat((606.5 - p.y) / 8.0), sat((787.0 - p.x) / 14.0));      // (clear of BMW's lamps)
    vec3 h = mix(vec3(0.50, 0.89, 1.0), vec3(0.74, 0.84, 0.97), sat(x * 4.4)); h = mix(h, vec3(0.57, 0.20, 0.31), smoothstep(0.25, 0.39, x)); h = mix(h, vec3(0.92, 0.33, 0.38), smoothstep(0.42, 0.60, x)); h *= 1.0 - 0.28 * smoothstep(0.86, 1.0, x);
    float hot = aa(abs(p.y - 591.8) - 1.2);
    b = mix(b, h, hot);
    // the cells
    float d = min(min(cell(p, ${f1(820.3 + CELLS)}, 91.4), cell(p, ${f1(916.6 + CELLS)}, 90.0)), min(cell(p, ${f1(1012 + CELLS)}, 93.0), cell(p, ${f1(1110 + CELLS)}, 79.6)));
    vec3 q = mix(vec3(0.0, 0.135, 0.335), vec3(0.0, 0.365, 0.845), sat((p.y - 602.0) / 50.0)) + vec3(0.27, 0.02, 0.03) * sat(1.0 - (p.y - 598.0) / 16.0) * smoothstep(1030.0, 1190.0, p.x);
    q = mix(q, vec3(0.07, 0.52, 0.98), aa(abs(p.y - 654.8) - 0.9));
    float cl = aa(d);
    b = mix(b * in_, q, cl);
    c += b; a = max(a, max(max(b.r, max(b.g, b.b)), cl));
    out4(c / max(a, 0.001), sat(a));
}`;

/* BAKED. A small leaning gauge, all lit: x0: its wide bar's left side at y 332. u_zones 1: blue at its foot, red at its head.
 * pic: its sign, drawn here */
const gauge = (x0, pic) => HEAD + `uniform float u_zones;
void main() {
    ${P}    vec3 c = vec3(0.0); float a = 0.0, y = p.y;
    float ends = max(384.6 - y, y - 562.4), t = (562.4 - y) / 177.8, k = abs(fract(t * 4.0 + 0.5) - 0.5) / 4.0 * 177.8 - 1.0;
    float split = step(0.1, t) * step(t, 0.9);
    float wide = max(max(L(${f1(x0)}, -0.607), R(${f1(x0 + 17.6)}, -0.607)), max(ends, -k * split - 1000.0 * (1.0 - split)));
    float thin = max(max(L(${f1(x0 + 20.3)}, -0.607), R(${f1(x0 + 27.6)}, -0.607)), ends);
    vec3 g = mix(vec3(0.665, 0.685, 0.725), vec3(0.625, 0.645, 0.685), t), l = vec3(0.985);
    if (u_zones > 0.5) {
        g = mix(g, vec3(0.27, 0.69, 0.95), smoothstep(554.0, 557.0, y));
        l = mix(l, vec3(0.12, 0.65, 0.97), step(542.0, y)); l = mix(l, vec3(0.98, 0.02, 0.12), step(y, 408.0));
        thin = max(thin, max(1.0 - abs(y - 408.2), 1.0 - abs(y - 542.0)));
    }
    c = g * aa(wide) + l * aa(thin); a = max(aa(wide), aa(thin));
    float s = 1000.0;
${pic}
    float ic = aa(s); c = mix(c, vec3(0.97), ic); a = max(a, ic);
    out4(c / max(a, 0.001), a);
}`;
const BAR = { oil: 1643.9, fuel: 1803.7 };
/* an oil can with a thermometer; a fuel pump: general signs, BCS's own drawing */
const OIL_FS = gauge(BAR.oil, `    s = min(seg(p, vec2(1488.0, 511.0), vec2(1491.0, 521.0)), seg(p, vec2(1491.0, 521.0), vec2(1507.0, 521.0)));
    s = min(s, min(seg(p, vec2(1507.0, 521.0), vec2(1516.0, 511.0)), seg(p, vec2(1516.0, 511.0), vec2(1522.0, 510.0))));
    s = min(s, min(seg(p, vec2(1488.0, 511.0), vec2(1500.0, 514.0)), seg(p, vec2(1500.0, 514.0), vec2(1516.0, 511.0))));
    s = min(s, min(seg(p, vec2(1488.0, 511.0), vec2(1481.0, 508.5)), seg(p, vec2(1493.0, 507.5), vec2(1499.0, 507.5)))) - 0.95;
    s = min(s, min(seg(p, vec2(1503.8, 497.0), vec2(1503.8, 514.0)) - 1.7, length(p - vec2(1521.5, 519.0)) - 1.7));
    s = min(s, min(seg(p, vec2(1508.0, 500.0), vec2(1510.0, 500.0)), seg(p, vec2(1508.0, 505.0), vec2(1510.0, 505.0))) - 0.9);`);
const FUEL_FS = gauge(BAR.fuel, `    { vec2 q = abs(p - vec2(1662.3, 511.5)) - vec2(7.6, 13.0); s = max(q.x, q.y); q = abs(p - vec2(1662.3, 503.6)) - vec2(5.2, 3.8); s = max(s, -max(q.x, q.y)); }
    { vec2 q = abs(p - vec2(1662.3, 525.4)) - vec2(9.4, 1.2); s = min(s, max(q.x, q.y)); }
    { float h = min(seg(p, vec2(1672.6, 499.0), vec2(1679.0, 505.0)), seg(p, vec2(1679.0, 505.0), vec2(1679.4, 519.0)));
      h = min(h, min(max(abs(length(p - vec2(1676.6, 519.0)) - 2.8), 519.0 - p.y), min(seg(p, vec2(1673.8, 519.0), vec2(1673.8, 511.0)), seg(p, vec2(1673.8, 511.0), vec2(1670.0, 510.0))))); s = min(s, h - 1.0); }`);

/* behind the gear past the shift point */
const PLATE_FS = HEAD + `uniform float u_shift;
void main() {
    if (u_shift < 0.5) { gl_FragColor = vec4(0.0); return; }
    ${P}    float d = max(max(L(722.0, -0.565), R(1083.0, -0.605)), max(235.0 - p.y, p.y - 359.0));
    out4(mix(vec3(0.86, 0.02, 0.11), vec3(1.0, 0.45, 0.45), aa(abs(d + 2.0) - 1.3)), aa(d) * 0.92 * smoothstep(0.5, 0.8, u_rev));
}`;

/* on the page "trip": 0 the distance's arrow, 1 a fuel pump with its arrow (the range), 2 the consumption's bar; 3 a gauge's level over the ready-made picture's: what is above it
 * goes dark (u_fill 0 to 1; under 0, not known: all of it). One shader for all four: the first page's and the HUD's are to be 16 at most */
const SIGN_FS = HEAD + `uniform float u_kind;
uniform float u_fill;
uniform float u_x;
uniform float u_page;
void main() {
    vec2 z = v_uv * u_rect.zw; float s;
    if (u_kind > 2.5) { vec2 p = u_rect.xy + z; out4(vec3(0.0), 0.74 * step(u_x - 3.0 - 0.607 * (p.y - 332.0), p.x) * step(p.y, 562.4 - 177.8 * u_fill) * step(0.9, u_rev)); return; }
    if (u_kind > 1.5) {
        float x = z.x + (z.y - u_rect.w) * 0.6, w = u_rect.z - 8.0, d = max(max(max(-x, x - w), max(0.5 - z.y, z.y - u_rect.w + 0.5)), 1.6 - abs(x - w * u_fill));
        out4(mix(vec3(0.985), vec3(0.62, 0.66, 0.74), aa(u_rect.w * 0.58 - z.y)), aa(d) * u_page * smoothstep(0.6, 1.0, u_rev)); return;
    }
    if (u_kind < 0.5) { vec2 q = abs(z - vec2(24.8, 15.2)); s = min(max(q.y - 1.5, q.x - 14.0), max((q.x + q.y * 1.25 - 21.0) * 0.625, 11.0 - q.x)); }
    else {
        vec2 q = abs(z - vec2(25.0, 15.0)) - vec2(7.2, 12.0); s = max(q.x, q.y); q = abs(z - vec2(25.0, 8.6)) - vec2(4.8, 3.4); s = max(s, -max(q.x, q.y));
        q = abs(z - vec2(25.0, 27.8)) - vec2(9.0, 1.2); s = min(s, max(q.x, q.y));
        float h = min(seg(z, vec2(34.6, 4.6), vec2(40.4, 10.0)), seg(z, vec2(40.4, 10.0), vec2(40.8, 22.4)));
        h = min(h, min(max(abs(length(z - vec2(38.2, 22.4)) - 2.6), 22.4 - z.y), min(seg(z, vec2(35.6, 22.4), vec2(35.6, 15.0)), seg(z, vec2(35.6, 15.0), vec2(32.4, 14.0))))); s = min(s, h - 1.0);
        s = min(s, min(max(abs(z.y - 15.0) - 1.4, abs(z.x - 5.5) - 4.5), max((z.x + abs(z.y - 15.0) * 1.2 - 15.4) * 0.64, 9.0 - z.x)));
    }
    out4(vec3(0.98), aa(s) * u_page * smoothstep(0.6, 1.0, u_rev));
}`;

/* BAKED. The emblem's file as it is, a grey picture on black */
const MARK_FS = HEAD + `uniform sampler2D u_tex;
void main() { out4(vec3(texture2D(u_tex, v_uv).r), 1.0); }`;

/* what tools/msport_bake.py draws into art_msport.js: a part's rect in the picture, its shader, its uniforms; writing: [text, right
 * edge, the capitals' middle, their height, how much wider] */
const BAKED = {
    facets: { r: ART, fs: FACETS },
    hair: { r: HAIR, fs: HAIR_FS },
    ribbon: { r: RIB, fs: RIBBON },
    trim: { r: TRIM, fs: TRIM_FS },
    oil: { r: OIL, fs: OIL_FS, u: { u_zones: 1 } },
    fuel: { r: FUEL, fs: FUEL_FS, u: { u_zones: 0 }, text: [['1', 1753, 394, 20, 1.02], ['1/2', 1704, 472, 20, 0.88], ['0', 1663, 550, 20, 1.02]] },
    mark: { r: EMBLEM, fs: MARK_FS },
};

const TY = require('./tyres');
const FONT = { msnum: { line: 96, cap: 70 }, mstext: { line: 44, cap: 26.2 } };
const deg = (c, unit) => unit === '\u00b0F' ? Math.round(c * 9 / 5 + 32) : c;
const part = (v, a, b) => v === null || v === undefined ? -1 : Math.round(Math.max(0, Math.min(1, (v - a) / (b - a))) * 200) / 200;

/* made by scene.js _build(): s the scene, fx and text its makers */
function build(s, S, fx, text) {
    const cr = s.cr, red = Math.round(s.o.redline / s.max * 1000) / 1000, n = s.max / 1000;
    cr.set(fx('ground', { x: 0, y: 0, w: 1920, h: 720 }, 0, GROUND, { u_bottom: (s.o.bottom || 652) + PANEL_FOOT.down, u_sign: s.o.sign ? 1 : 0, u_line: [0, 0, 0] }), s.direct ? { exclusive: 1 } : { exclusive: 1, preload: 1 });
    // the ready-made picture
    const A = require('./art_msport'), baked = cr.asset({ target: 'panel', format: 'r8', w: A.w, h: A.h, sampling: 'nearest' }), pal = cr.asset({ target: 'panel', w: 512, h: 1, sampling: 'nearest' });
    cr.pixels(pal, null, Buffer.from(A.pal, 'base64'));
    cr.pixels(baked, null, zlib.inflateSync(Buffer.from(A.px, 'base64')));
    ['art', 'foot'].forEach((k) => {
        const q = A.at[k], ref = fx(k, SHEET[k], 1, ART_FS, { u_nav: 0, u_sign: s.o.sign ? 1 : 0, u_src: [q[0] / A.w, q[1] / A.h, q[2] / A.w, q[3] / A.h] }, ['none']);
        cr.bind(ref, 'u_tex', baked); cr.bind(ref, 'u_pal', pal);
    });
    fx('oil', OIL, 2, SIGN_FS, { u_kind: 3, u_fill: -1, u_x: BAR.oil });
    fx('fuel', FUEL, 2, SIGN_FS, { u_kind: 3, u_fill: -1, u_x: BAR.fuel });
    fx('marks', RIB, 1, MARKS, { u_red: red, u_n: n });
    fx('tach', RIB, 2, TACH, { u_red: red, u_n: n, u_shift: 0 }, ['rpm']);
    // the shift lights at the head (shaders.js SHIFT)
    cr.link(fx('shift', { x: 306, y: 76, w: 1000, h: 43 }, 4, S.SHIFT, { u_from: Math.round(s.o.shift * 745 / s.max) / 1000, u_to: Math.round(s.o.shift * 1000 / s.max) / 1000, u_l: [325, 652], u_r: [1287, 960], u_y: [98, 8.7] }, ['rpm']), 'u_flash', s.V.flash.ref);
    fx('plate', PLATE, 2, PLATE_FS, { u_shift: 0 });
    /* writing by its capitals: x (left, middle or right by align), the capitals' middle, their height, how much wider */
    const put = (name, font, x, y, cap, wide, w, align, color, o) => {
        const F = FONT[font], size = Math.round(cap * F.line / F.cap * 100) / 100, left = align === 'left' ? x : align === 'right' ? x - w : x - w / 2, h = Math.ceil(size / 2) * 2;
        text(name, font, [Math.round(left), Math.round(y - h / 2), w, h], color.concat(1), align, Object.assign({ size: size, wide: wide }, o));
    };
    for (let i = 0; i <= n; i++) put('n' + i, 'msnum', 1322 + 281.5 * i / n, 566 - 449.5 * i / n, 25.5, 1.32, 84, 'center', PINK, { n: 2, figure: [Math.round(i / n * 1000) / 1000, Math.round(240 / s.max * 1000) / 1000], grow: 0.26, at: 0.3 + 0.5 * i / n, text: String(i) });
    put('tach_unit', 'mstext', 1478, 65, 22, 1.0, 200, 'center', WHITE, { n: 12, at: 0.8, text: '1/min x 1000' });
    put('gear', 'msnum', 1066, 297.5, 95.5, 1.23, 330, 'right', WHITE, { n: 3, at: 0.35 });
    put('speed', 'msnum', 1025, 421, 46.5, 1.34, 330, 'right', WHITE, { n: 3, at: 0.35 });
    put('unit', 'mstext', 1041, 434, 22, 0.94, 90, 'left', WHITE, { n: 6, at: 0.45 });
    put('o2', 'msnum', 1590, 394, 20, 1.0, 90, 'right', WHITE, { n: 4, at: 0.7 });
    put('o1', 'msnum', 1545.5, 472, 20, 0.95, 90, 'right', WHITE, { n: 4, at: 0.7 });
    put('o0', 'msnum', 1498.5, 550, 20, 1.0, 90, 'right', WHITE, { n: 4, at: 0.7 });
    put('ou', 'mstext', 1529, 435, 22, 0.96, 60, 'left', WHITE, { n: 3, at: 0.7 });
    // the left panel: its title and the pages
    put('head', 'mstext', 227, 156, 26, 1.095, 400, 'left', WHITE, { n: 24, at: 0.6, paged: true });
    fx('pips', { x: 230, y: 497, w: 40 * s.pages.length, h: 20 }, 2, S.STRIPS, { u_kind: 1, u_page: 1, u_at: 0, u_count: s.pages.length, u_accent: [0.24, 0.80, 0.97] });
    const hot = [0.98, 0.25, 0.32], cyan = [0.24, 0.80, 0.97], dim = [0.68, 0.77, 0.90];
    // the bottom line, as the mockup's: left of the numbers' ends nothing moves when they change
    const aside = LINE.range;                          // (clear of BMW's belt lamp)
    put('b_clock', 'msnum', 113.5, 631.5, 28, 0.935, 130, 'left', WHITE, { n: 12, at: 0.6 });
    fx('b_pump', { x: 348 - aside, y: 616.5, w: 50, h: 30 }, 2, SIGN_FS, { u_kind: 1, u_page: 1 });
    put('b_range', 'msnum', 489.5 - aside, 631.5, 28.5, 0.931, 130, 'right', WHITE, { n: 4, at: 0.6 });
    put('b_km', 'mstext', 501.5 - aside, 634.5, 23.5, 0.909, 48, 'left', WHITE, { n: 4, at: 0.6 });
    put('b_temp', 'msnum', 1820 - LINE.temp, 633.5, 27.5, 0.874, 170, 'right', WHITE, { n: 12, at: 0.6 });
    put('b_mode', 'mstext', 1115, 628, 24, 1.05, 330, 'center', WHITE, { n: 12, at: 0.6 });                       // the driving mode on the four cells; while something is open, that
    CARS.build(s, fx, CAR);
    put('b_deg', 'mstext', 1830 - LINE.temp, 636, 22, 0.86, 50, 'left', WHITE, { n: 4, at: 0.6 });
    // the pages, those that matter most first: should the renderer run out of layers (96 for all apps), the last ones go without
    // the trip computer: the average consumption with its bar, the car's mileage, the range
    if (s.pages.indexOf('trip') >= 0) {
        const o = (n) => ({ page: 'trip', n: n });
        put('x_use', 'mstext', 199, 270.5, 26, 1.14, 90, 'left', WHITE, o(4));
        fx('x_bar', { x: 274, y: 268, w: 302, h: 15 }, 2, SIGN_FS, { u_kind: 2, u_fill: 0 }, ['page'], 'trip');
        put('x_unit', 'mstext', 606, 269.5, 22, 0.95, 130, 'left', WHITE, o(12));
        const sign = (name, x, y, kind) => fx(name, { x: x, y: y, w: 50, h: 30 }, 2, SIGN_FS, { u_kind: kind }, ['page'], 'trip');
        sign('x_ar', 454, 490, 0);
        // (the three of its last line in one layer: the renderer has 64 an app)
        s.group('x_line', 'mstext', [226, 484, 460, 36], WHITE.concat(1), { x_tl: [4.5 / 0.9, 18.5, 'left'], x_total: [81 / 0.9, 18.5, 'left'], x_trip: [286 / 0.9, 18.5, 'left'] }, { page: 'trip', n: 40, size: Math.round(24.5 * FONT.mstext.line / FONT.mstext.cap * 100) / 100, wide: 0.9 });
        s._say('x_tl', 'Total');
    }
    // BCS NAV's map, behind the whole blue shape: its turn card and arrival time at the map's top left
    s.cardAsset = cr.asset({ target: 'panel', w: s.CARD.w, h: s.CARD.h, sampling: 'bilinear' });
    s.later('nav', s.cardAsset, () => Buffer.alloc(s.CARD.w * s.CARD.h * 4));
    cr.bind(fx('n_card', { x: 219, y: 148, w: 365, h: 58 }, 3, S.PICTURE, { u_dark: 0.62 }, ['page'], 'nav'), 'u_tex', s.cardAsset);
    s.etaAsset = cr.asset({ target: 'panel', w: s.CARD.w, h: s.CARD.etaH, sampling: 'bilinear' });
    s.later('nav', s.etaAsset, () => Buffer.alloc(s.CARD.w * s.CARD.etaH * 4));
    cr.bind(fx('n_eta', { x: 219, y: 210, w: 365, h: 31 }, 3, S.PICTURE, { u_dark: 0.62 }, ['page'], 'nav'), 'u_tex', s.etaAsset);
    s.group('n_text', 'mstext', [200, 298, 440, 80], WHITE.concat(1), { n_msg: [220, 20, 'center'], n_sub: [220, 58, 'center'] }, { page: 'nav', n: 40, size: 27 });       // (one layer, as M ROAD's)
    // the music: the album over the whole facet, title, artist and time on its dark foot (as BCS NAV's page)
    s.artAsset = cr.asset({ target: 'panel', w: s.ART.w, h: s.ART.h, sampling: 'bilinear' });
    s.later('media', s.artAsset, () => Buffer.alloc(s.ART.w * s.ART.h * 4));
    cr.bind(fx('m_art', HEX, 2, ALBUM, { u_has: 0 }, ['page'], 'media'), 'u_tex', s.artAsset);
    s.titleFit = [32, 372, 24, 372];
    text('m_title', 'text', [222, 424, 380, 40], WHITE.concat(1), 'left', { page: 'media', n: 60, size: 32 });
    text('m_artist', 'text', [222, 459, 380, 30], [0.80, 0.86, 0.95, 1], 'left', { page: 'media', n: 60, size: 24 });
    s.titleAsset = cr.asset({ target: 'panel', w: s.TITLE.w, h: s.TITLE.h, sampling: 'bilinear' });
    s.later('media', s.titleAsset, () => Buffer.alloc(s.TITLE.w * s.TITLE.h * 4));
    cr.bind(fx('m_pic', { x: 222, y: 424, w: 372, h: 58 }, 3, S.PICTURE, { u_dark: 0 }, ['page'], 'media'), 'u_tex', s.titleAsset);
    fx('m_line', { x: 222, y: 490, w: 372, h: 14 }, 3, S.STRIPS, { u_kind: 0, u_fill: [0, 0, 0, 0], u_accent: cyan }, ['page'], 'media');
    s.group('m_times', 'msnum', [222, 503, 372, 28], WHITE.concat(1), { m_pos: [0, 14, 'left'], m_dur: [372 / 1.05, 14, 'right'] }, { page: 'media', n: 40, size: Math.round(16 * FONT.msnum.line / FONT.msnum.cap * 100) / 100, wide: 1.05 });       // (one layer: the renderer has 64 an app)
    // the G-force
    fx('g_meter', { x: 196, y: 204, w: 268, h: 268 }, 2, S.GMETER, { u_peak: 0, u_accent: cyan, u_hot: hot }, ['g', 'page'], 'g');
    fx('l_bars', HEX, 2, BARS, { u_fill: [-1, -1, -1, -1], u_c: [0, 0, 0, 0], u_cold: [0, 0, 0, 0], u_hot: [2, 2, 2, 2], u_at: POWER_AT, u_icon: 0 }, ['page'], 'power temps');
    if (s.pages.indexOf('temps') >= 0) {     // the scales' figures and units, a layer each
        const parts = {}, units = {}, cap = (v, f) => Math.round(v * FONT[f].line / FONT[f].cap * 100) / 100, W = 1.12;
        GAUGES.row.forEach((y, i) => { const m = y - 21 - 190; parts['t' + i + 'a'] = [6 / W, m, 'left']; parts['t' + i + 'b'] = [(GAUGES.len / 2 + 8) / W, m, 'center']; parts['t' + i + 'c'] = [(GAUGES.len + 2) / W, m, 'right']; units['u' + i] = [17, m + 2, 'center']; });
        s.group('t_nums', 'msnum', [GAUGES.x - 4, 190, 292, 260], WHITE.concat(1), parts, { page: 'temps', n: 40, size: cap(18, 'msnum'), wide: W });
        s.group('t_units', 'mstext', [590, 190, 34, 260], [0.86, 0.92, 1, 0.85], units, { page: 'temps', n: 12, size: cap(15, 'mstext') });
    }
    const at = [226, 292, 358, 424], T = s.L.unit.font, size = 15 * FONT.mstext.line / FONT.mstext.cap, names = s._lines(T, size, ['Total', 'Side', 'Ahead', 'Peak'].map((t, i) => [498, at[i], t, 'left']));
    text('g_names', 'mstext', [names.r.x, names.r.y, 230, names.r.h], dim.concat(1), 'left', { page: 'g power', n: 40, size: Math.round(size * 100) / 100 });
    // (three of the four values in one layer: the renderer has 64 an app; the highest has a colour of its own)
    s.group('g_vals', 'msnum', [498, at[0], 130, 184], WHITE.concat(1), { g_now: [0, 26, 'left'], g_lat: [0, 92, 'left'], g_long: [0, 158, 'left'] }, { page: 'g power', n: 40, size: Math.round(21 * FONT.msnum.line / FONT.msnum.cap * 100) / 100, wide: 1.05 });
    put('g_peak', 'msnum', 498, at[3] + 26, 21, 1.05, 130, 'left', WHITE, { page: 'g power', n: 12 });
    if (s.pages.indexOf('tyres') >= 0) TY.build(s, fx, { x: 392, y: 372, k: 1.18, num: ['msnum', 70 / 96], txt: ['mstext', 26.2 / 44], ink: WHITE });
}

const TITLES = { nav: '', media: '', g: 'G-force', trip: 'Trip computer', power: 'Power', temps: '', tyres: 'Tyre pressure', empty: '' }, ROWS = { x: 498, y: [226, 292, 358, 424] }, FACTORY = 'Values since factory';
const POWER_AT = [204, 252, 66, 250];
/* the page temperatures: gearbox (no signal of the car's for the turbo's pressure is known), coolant, oil, the tyres (their middle). Each: its reading, its scale from its first
 * to its last figure, cold up to, hot from; all in Celsius, written in the car's unit */
const TEMPS = [['gearboxC', 50, 130, 0, 115], ['coolantC', 70, 130, 0, 120], ['oilC', 50, 150, 70, 132], ['tyreC', -20, 50, null, null]];
function temps(s, d) {
    const at = (q, v, none) => (v === null ? none : (v - q[1]) / (q[2] - q[1])), r = (v) => Math.round(v * 1000) / 1000;
    TEMPS.forEach((q, i) => { [q[1], (q[1] + q[2]) / 2, q[2]].forEach((v, j) => s._say('t' + i + 'abc'[j], deg(v, d.tempUnit))); s._say('u' + i, d.tempUnit); });
    s._uni('l_bars', 'u_fill', TEMPS.map((q) => part(d[q[0]], q[1], q[2]))); s._uni('l_bars', 'u_cold', TEMPS.map((q) => r(Math.max(0, at(q, q[3], 0))))); s._uni('l_bars', 'u_hot', TEMPS.map((q) => r(at(q, q[4], 2))));
    s._uni('l_bars', 'u_c', [0, 0, 0, 0]); s._uni('l_bars', 'u_at', [GAUGES.x, GAUGES.row[0], GAUGES.row[1] - GAUGES.row[0], GAUGES.len]); s._uni('l_bars', 'u_icon', 1);
}
/* the values, from scene.js _draw(). A value the car does not give is said to be missing, never made up */
function draw(s, d) {
    s._say('speed', d.speed === null ? '--' : d.speed); s._say('unit', d.speedUnit); s._say('gear', d.gear || '-');
    s._uni('oil', 'u_fill', part(d.oilC, 50, 150)); s._uni('fuel', 'u_fill', part(d.fuel, 0, 1));
    [50, 100, 150].forEach((c, i) => s._say('o' + i, deg(c, d.tempUnit))); s._say('ou', d.tempUnit);
    const on = s.o.line !== false, l = on && !!d.clock && d.range !== null && d.range !== undefined, r = on && !!d.outside;
    s._uni('ground', 'u_line', [l ? 1 : 0, 1, r ? 1 : 0]);
    if (l) { s._say('b_clock', d.clock); s._say('b_range', d.range); s._say('b_km', d.farUnit); }
    // four figures: the pump makes room at the left
    { const far = l && String(d.range).length > 3; if (far !== !!s.pumpFar) { s.pumpFar = far; s.cr.set(s.L.b_pump.ref, { x: fit({ x: 348 - LINE.range - (far ? 30 : 0), y: 616.5, w: 50, h: 30 }).x }); } }
    if (r) { s._say('b_temp', d.outside); s._say('b_deg', d.tempUnit); }
    s._uni('end', 'u_line', [l ? 1 : 0, 1, r ? 1 : 0]);
    ['b_clock', 'b_pump', 'b_range', 'b_km'].forEach((k) => s._want(k, l)); ['b_temp', 'b_deg'].forEach((k) => s._want(k, r));
    { const t = CARS.draw(s, d) || d.modeName || ''; s._say('b_mode', t); s._want('b_mode', !!t); }
    s._say('head', s.page === 'trip' && d.factory ? FACTORY : TITLES[s.page] + (s.page === 'tyres' && d.tyreUnit ? ' (' + d.tyreUnit + ')' : ''));
    s._uni('art', 'u_nav', s.page === 'nav' ? 1 : 0);
    s._uni('pips', 'u_at', s.pages.indexOf(s.page)); 
    s._want('pips', s.page === 'g' || s.page === 'power');            // (the temperatures as in the owner's photo; the map and the album fill their place; on 'trip' the distances stand there, as in the picture)
    if (s.page === 'g') { s.names(ROWS, ['Total', 'Side', 'Ahead', 'Peak']); s._uni('g_peak', 'u_color', [0.98, 0.25, 0.32, 1]); s._drawG(d); } else if (s.page === 'temps') temps(s, d); else if (s.page === 'tyres') TY.draw(s, d); else if (s.page === 'power') { s._drawList(d, ROWS, WHITE); s._uni('l_bars', 'u_cold', [0, 0, 0, 0]); s._uni('l_bars', 'u_hot', [2, 2, 2, 2]); s._uni('l_bars', 'u_at', POWER_AT); s._uni('l_bars', 'u_icon', 0); } else if (s.page === 'media') s._drawMedia(); else if (s.page === 'nav') s._drawNav();
    else if (s.page === 'trip') {
        const far = (v) => v === null || v === undefined ? '--' : v + ' ' + d.farUnit;
        s._say('x_use', d.use ? d.use[0] : '--'); s._say('x_unit', d.use ? d.use[1] : ''); s._uni('x_bar', 'u_fill', d.use ? part(d.use[2], 0, 1) : 0);
s._say('x_total', far(d.odo)); s._say('x_trip', d.trip ? d.trip + ' ' + d.farUnit : '--');
    }
}

/* after the M start animation: when its emblem fades (our gear stands in its place) */
const AFTER = { gone: [7.40, 7.70], slow: 1 };
module.exports = { STRIP, TEMPS, AFTER, left: () => MAP, mapPart, MAP, SHAPE, COVER, WINDOW, build, draw, fit, place, FIT, FONT, BAKED, HEX, EMBLEM, SHEET, BLUE, SCALE, SIGN, LINE, GEAR, LAMPS, GROUND, ART_FS };
