// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 BCS Automotive Solutions
'use strict';
/*
 * BCS Cluster's M Road theme: the layout of BCS's locked picture (M Road handoff, master-1920x720.png), written in the picture's own 1920x720
 * pixels; since 1.12.2 it stands on the panel at 84 % (GROUPS), clear of the hood and of BMW's parking brake lamp. Nothing of the picture itself is in here. The rails' edges are curves fitted to it (EDGE, 0.2 px off on
 * average), the colours are measured on it, the numerals are BCS's own (tools/make_mroad_font.py).
 *
 * Made as M Sport is (msport.js): all that stands still is ONE ready-made picture (art_mroad.js, baked from BAKED by tools/mroad_bake.py), a
 * byte a pixel and 2 x 256 colours, shown by one short shader (ART_FS). Live: the two rails' fill, the revs' marks, the gauges' level, the
 * numbers, and between the rails BCS NAV's phone map (scene.js _host), dark towards its edges (MASK).
 *
 * What the picture shows and this theme does NOT draw, because it is BMW's to say: the headlamp sign, the cruise control's sign, its set speed
 * and mark, SET, the speed limit sign and the mark over it, DSC OFF, MDM and the "---". They exist only in the PC's test picture
 * (tools/cluster_preview/mroad_fixture.js). The four blue tiles stay, empty.
 *
 * Never covered, as M Sport: BMW's belt and airbag lamps (LAMPS), its gear window (GEAR), its speed limit sign (SIGN, a setting). So on the car,
 * and only there: the glow under the rails is open at both, the range stands ASIDE px further left, the map ends above BMW's sign.
 * A value the car does not give is "--" or not there, never made up.
 */
const zlib = require('zlib');
const MS = require('./msport');
const CARS = require('./car');
/* The picture's pixels to the panel's (1.12.2, after the owner's photo of the car, 2026-12-25: the hood covered the head's figures, BMW's parking brake lamp, x 1840 to
 * 1908 and y 203 to 272, stood on the 6). All at K, its foot where it was. Left and right half each keep the place of their feet, beside BMW's
 * speed limit sign; what stands between them is K round the middle, or as wide as the room between the two. [kx, x at 0, ky, y at 0] */
const K = 0.84, FOOT = 627, TOP = FOOT * (1 - K);
const GROUPS = {
    L: [K, 500 * (1 - K), K, TOP], R: [K, 1420 * (1 - K), K, TOP], C: [K, 960 * (1 - K), K, TOP],
    head: [1.094, 684.5 - 719.6 * 1.094, K, TOP], base: [1, -12.8, K, TOP], panels: [0.945, 48.4, K, TOP], none: [1, 0, 1, 0],
};
const OF = [[/^(dash|spd_unit|speed|unit|fuel|railL|s\d+)$/, 'L'], [/^(tach|marks|gear|oil|o_all|ou|railR|n\d+)$/, 'R'], [/^(pips|n_text|[xgml]_.*)$/, 'C'], [/^shift$/, 'head'], [/^base$/, 'base'], [/^facets$/, 'panels']];
const groupOf = (name) => { const q = name === 'm_art' ? ['', 'panels'] : OF.find((o) => o[0].test(name)); return GROUPS[q ? q[1] : 'none']; };
const FIT = { k: 1, x: 0, y: 0 }, SOFT = 0.72;                 // (SOFT: the picture's edges are 1.4 px soft)
const scaleOf = (name) => groupOf(name)[2];
const TY = require('./tyres');
const FONTS = ['mrnum', 'mstext', 'text'];
const SIGN = MS.SIGN, LAMPS = MS.LAMPS, GEAR = MS.GEAR, LINE = MS.LINE;
const ASIDE = 56;                                              // the range's unit stands on BMW's lamps in the picture
/* x = a + b (y - y0) + c sqrt((y - y0)^2 + r^2): left rail: outer line, dark band, inner line; right rail, mirrored */
const EDGE = {
    lo: [156.268, 0.0613, 0.6037, 290.468, 11.177], loi: [173.330, 0.0479, 0.5919, 294.804, 9.573], lbl: [197.095, 0.0566, 0.5975, 298.021, 10.517],
    lbr: [245.972, 0.0448, 0.5749, 316.533, 14.280], lil: [250.917, 0.0526, 0.5816, 316.932, 12.442], lir: [257.816, 0.0533, 0.5797, 316.766, 9.890],
    ro: [1865.057, -0.0358, -0.5547, 278.739, 10.153], roi: [1848.916, -0.0356, -0.5524, 284.385, 8.390], rbr: [1827.895, -0.0298, -0.5557, 287.889, 10.220],
    rbl: [1781.139, -0.0383, -0.5415, 308.022, 12.983], rir: [1776.410, -0.0379, -0.5387, 308.431, 13.369], ril: [1769.227, -0.0328, -0.5315, 307.790, 11.055],
};
/* the scales: the figures' middle, from 0 up; the left one's figures are as far apart as the picture's, so it is no even scale */
const LEFT = { y: [607.2, 545.4, 483.2, 420.4, 355.2, 289.2, 227.5, 163.0, 98.7], x: [347.8, 307.3, 265.0, 223.2, 179.8, 148.4, 171.1, 207.1, 241.4], mph: [0, 20, 40, 60, 80, 100, 120, 160, 200], kmh: [0, 30, 60, 90, 120, 150, 180, 220, 260] };
const RIGHT = { y0: 592.4, h: 499, tick: [592.4, 529.5, 466, 403.5, 342.3, 279.3, 219, 158.6, 94.4], y: [592.7, 529.3, 466.3, 404.6, 342.4, 278.6, 217.8, 155.8, 91.8], x: [1700.2, 1747.2, 1774.5, 1810.3, 1842.3, 1874.5, 1854.6, 1819.3, 1790.8] };
const SPAN = LEFT.y[0] - LEFT.y[8];
const FUEL = { x: 355, y: 400, w: 155, h: 205, bar: [366.9, 412, 0.638, 19.4], top: 408.2, foot: 598 }, OIL = { x: 1548, y: 388, w: 146, h: 206, bar: [1660.9, 400, -0.5915, 18.2], top: 395.6, foot: 587.6 };
const MAP = { x: 434, y: 152, w: 1136, h: 460 }, MAP0 = { x: 420, y: 60, w: 1180, h: 550 };       // (on the panel; and in the picture, for its MASK)
/* the ready-made picture's layers: down to BMW's lamps, then the three pieces between them */
const SHEET = { art: { x: 104, y: 104, w: 1712, h: 544 }, foot1: { x: 364, y: 648, w: 140, h: 40 }, foot2: { x: 764, y: 648, w: 612, h: 64 }, foot3: { x: 1464, y: 648, w: 224, h: 40 } };
const r3 = (v) => Math.round(v * 1000) / 1000;
/* a layer on whole pixels of the panel; u: its rect back in the picture's, so nothing shifts */
function fit(r, g) {
    g = g || GROUPS.none;
    const x = Math.round(g[1] + r.x * g[0]), y = Math.round(g[3] + r.y * g[2]), w = Math.round(g[1] + (r.x + r.w) * g[0]) - x, h = Math.round(g[3] + (r.y + r.h) * g[2]) - y;
    return { x: x, y: y, w: w, h: h, u: [r3((x - g[1]) / g[0]), r3((y - g[3]) / g[2]), r3(w / g[0]), r3(h / g[2])] };
}
const toMap = (v, a) => MAP0[a] + (v - MAP[a]) * (a === 'x' ? MAP0.w / MAP.w : MAP0.h / MAP.h);
const place = (name, r) => (name === 'mask' ? Object.assign({ u: [toMap(r.x, 'x'), toMap(r.y, 'y'), r.w * MAP0.w / MAP.w, r.h * MAP0.h / MAP.h].map(r3) }, r) : fit(r, groupOf(name)));
/* where the phone's map goes: BMW's speed limit sign stays free under it */
const left = (o) => (o.sign ? Object.assign({}, MAP, { h: Math.floor(SIGN.y - SIGN.r) - 1 - MAP.y }) : MAP);

const f1 = (v) => { const s = String(Math.round(v * 10000) / 10000); return /[.]/.test(s) ? s : s + '.0'; };
const v3 = (c) => 'vec3(' + c.map((v) => f1(v / 255)).join(', ') + ')';
/* colours along v, straight between the ones measured: [[at, [r, g, b]], ...] */
const ramp = (v, k) => k.slice(1).reduce((s, q, i) => 'mix(' + s + ', ' + v3(q[1]) + ', sat((' + v + ' - ' + f1(k[i][0]) + ') / ' + f1(q[0] - k[i][0]) + '))', v3(k[0][1]));
const at = (n) => { const e = EDGE[n]; return 'ed(p, vec3(' + e.slice(0, 3).map(f1).join(', ') + '), vec2(' + e.slice(3).map(f1).join(', ') + '))'; };
const HEAD = `precision highp float;
varying vec2 v_uv;
uniform vec4 u_rect;
uniform float u_live;
uniform float u_rev;
float sat(float v) { return clamp(v, 0.0, 1.0); }
float aa(float d) { return sat(0.5 - d * 0.7); }
void ov(inout vec3 c, vec3 k, float a) { c = mix(c, k, sat(a)); }
/* how far p is right of an edge */
float ed(vec2 p, vec3 k, vec2 v) { float t = p.y - v.x, q = sqrt(t * t + v.y * v.y), s = k.y + k.z * t / q; return (p.x - k.x - k.y * t - k.z * q) / sqrt(1.0 + s * s); }
float seg(vec2 p, vec2 a, vec2 b) { p -= a; b -= a; return length(p - b * sat(dot(p, b) / dot(b, b))); }
/* both, and either, their corner round by r */
float both(float a, float b, float r) { return min(-r, max(a, b)) + length(max(vec2(r + a, r + b), 0.0)); }
float either(float a, float b, float r) { return max(r, min(a, b)) - length(max(vec2(r - a, r - b), 0.0)); }
void out4(vec3 c, float a) { a *= u_live; gl_FragColor = vec4(c * a, a); }
`;
const P = 'vec2 p = u_rect.xy + v_uv * u_rect.zw;\n';
/* the fill's colours: t 0 at the white mark, 1 at the scale's foot; o: how far from the rail's outer edge, i: from its inner one */
const LIT = `vec3 litL(float t, float o, float i) {
    vec3 k = ${ramp('t', [[0.03, [195, 250, 254]], [0.12, [188, 247, 254]], [0.16, [181, 245, 254]], [0.25, [170, 242, 254]], [0.33, [150, 236, 253]], [0.42, [130, 229, 254]], [0.50, [100, 216, 254]], [0.59, [72, 206, 254]], [0.67, [40, 195, 254]], [0.76, [20, 186, 253]], [0.84, [6, 180, 254]], [0.93, [2, 171, 253]], [1, [0, 165, 254]]])};
    vec3 s = ${ramp('t', [[0.03, [146, 246, 252]], [0.08, [151, 243, 251]], [0.12, [108, 232, 248]], [0.16, [80, 217, 254]], [0.25, [29, 197, 254]], [0.33, [5, 191, 254]], [0.42, [5, 185, 254]], [0.50, [4, 170, 254]], [0.59, [1, 160, 254]], [0.67, [0, 147, 254]], [0.76, [1, 138, 253]], [0.84, [1, 134, 254]], [0.93, [0, 129, 254]], [1, [0, 126, 254]]])};
    vec3 r = ${ramp('t', [[0.1, [100, 243, 252]], [0.25, [120, 242, 250]], [0.42, [95, 233, 251]], [0.5, [50, 230, 252]], [0.59, [6, 224, 252]], [0.67, [2, 217, 251]], [0.76, [3, 203, 252]], [0.84, [2, 192, 252]], [0.93, [3, 182, 250]], [1, [3, 170, 248]]])};
    k = mix(s, k, sat((o - 17.0) * 0.7 + 0.5)); k += vec3(0.03, 0.03, 0.0) * sat(i - 1.0) * sat(4.0 - i);
    return mix(r, k, sat((o - 4.6) * 0.7 + 0.5));
}
vec3 litR(float t, float o, float i) {
    vec3 k = ${ramp('t', [[0.15, [253, 5, 32]], [0.27, [254, 4, 31]], [0.51, [254, 5, 28]], [0.63, [254, 4, 23]], [0.74, [249, 2, 19]], [0.86, [237, 2, 15]], [0.97, [221, 2, 11]], [1.05, [214, 2, 8]]])};
    vec3 s = ${ramp('t', [[0.03, [249, 7, 21]], [0.08, [244, 6, 16]], [0.15, [235, 5, 14]], [0.27, [222, 4, 11]], [0.39, [211, 3, 7]], [0.63, [200, 2, 7]], [0.74, [192, 2, 5]], [0.86, [186, 1, 3]], [0.97, [175, 1, 3]]])};
    k = mix(s, k, sat((o - 15.6) * 0.7 + 0.5));
    return mix(mix(vec3(0.99, 0.035, 0.14), vec3(0.96, 0.008, 0.01), sat((t - 0.3) * 1.7)), k, sat((o - 5.0) * 0.7 + 0.5));
}
`;

/* the shadow the speed (with its unit) and the gear stand in, 1 to 0, soft: over the panels, the map and the album. Up to 1.10.0 a black box */
const shadeIn = (g) => {        // (in the pixels of what draws it: g, that layer's own [kx, x at 0, ky, y at 0])
    const e = (o, x, y, rx, ry) => `1.0 - smoothstep(0.30, 1.0, length((p - vec2(${f1((o[1] + x * o[0] - g[1]) / g[0])}, ${f1((o[3] + y * o[2] - g[3]) / g[2])})) / vec2(${f1(rx * o[0] / g[0])}, ${f1(ry * o[2] / g[2])})))`;
    return `float shade(vec2 p) {
    return max(${e(GROUPS.L, 490, 330, 225, 122)}, ${e(GROUPS.R, 1598, 309, 132, 104)});
}
`;
};
const SHADE = shadeIn(GROUPS.none), SHADE_P = shadeIn(GROUPS.panels), SHADE_M = shadeIn([MAP.w / MAP0.w, MAP.x - MAP0.x * MAP.w / MAP0.w, MAP.h / MAP0.h, MAP.y - MAP0.y * MAP.h / MAP0.h]);
/* BAKED. The left rail with nothing on it: the outer line with the rail over the map, the scale's marks, the dark band, the inner line, the lit
 * foot and the light round all of it */
const ticks = (ys, x0, x1, name, k, h) => ys.map((y) => `max(abs(p.y - ${f1(y)}) - ${f1(h)}, max(${f1(x0)} - ${name}, ${name} - ${f1(x1)}))`).reduce((a, b) => 'min(' + a + ', ' + b + ')');
const RAIL_L = HEAD + LIT + `void main() {
    ${P}    vec3 c = vec3(0.004, 0.010, 0.026); float y = p.y, lo = ${at('lo')}, loi = ${at('loi')}, lbl = ${at('lbl')}, lbr = ${at('lbr')}, lil = ${at('lil')}, lir = ${at('lir')};
    float head = max(max(56.2 - y, y - 61.7), max(-lo, p.x - 719.6 - (y - 57.5) * 0.62));
    float outer = max(max(-lo, loi), max(56.2 - y, y - 606.5));
    float fil = min(min(seg(p, vec2(383.4, 74.0), vec2(387.0, 69.6)), seg(p, vec2(387.0, 69.6), vec2(391.6, 66.0))), min(seg(p, vec2(391.6, 66.0), vec2(397.0, 63.2)), seg(p, vec2(397.0, 63.2), vec2(408.0, 60.6)))) - 2.6;
    float inner = min(max(max(-lil, lir), max(74.0 - y, y - 606.5)), fil);
    float foot = max(either(lir, 618.8 - y, 15.0), both(-lo, y - 627.6 + (p.x - 500.0) * 0.0133, 14.0));
    foot = max(foot, max(604.0 - y, p.x - 575.4 + 0.45 * (y - 618.5)));
    float d = min(min(head, outer), min(inner, foot)), out_ = max(step(lo, 0.0), max(step(y, 56.0), step(620.0, y)));
    c = c * (1.0 - out_) * step(lir, 0.0) + vec3(0.0, 0.085, 0.50) * exp(-max(d, 0.0) / 4.4) * mix(0.50, 1.0, out_);
    ov(c, vec3(0.0, 0.032, 0.225), aa(max(max(-lbr, lil), max(64.0 - y, y - 606.5))));
    vec3 k = ${ramp('y', [[64, [1, 55, 136]], [75, [0, 60, 139]], [85, [0, 62, 145]], [110, [1, 68, 154]], [175, [1, 69, 160]], [265, [0, 68, 157]], [315, [1, 63, 148]], [345, [0, 56, 133]], [356, [0, 55, 126]], [600, [0, 48, 112]]])};
    ov(c, k, aa(max(max(-lbl, lbr), max(64.2 - y, y - 606.5))));
    float tk = ${ticks([99, 163, 227.2, 289.2, 353, 419, 482, 544], 4.2, 14.6, 'loi', 0, 2.35)};
    ov(c, mix(vec3(0.02, 0.63, 0.97), vec3(0.015, 0.50, 0.88), sat((y - 230.0) / 60.0)), aa(tk));
    ov(c, vec3(0.012, 0.785, 0.975), aa(inner));
    ov(c, ${ramp('y', [[60, [2, 218, 253]], [240, [1, 222, 253]], [268, [4, 226, 253]], [285, [30, 238, 253]], [298, [108, 247, 253]], [315, [140, 248, 250]], [330, [168, 250, 251]], [345, [182, 247, 251]]])}, aa(outer));
    ov(c, vec3(0.008, 0.835, 0.99), aa(head));
    // (the darker strip and the bright rim go round the corner and end there)
    float to = mix(17.0, 3.6, smoothstep(378.0, 424.0, p.x)), low = y - 627.6 + (p.x - 500.0) * 0.0133;
    vec3 f = mix(litL(1.0, 30.0, 9.0), litL(1.0, 10.0, 9.0), aa(-both(-lo, low, 26.0) - to)); f = mix(f, litL(1.0, 0.0, 9.0), aa(-both(-lo, low, 14.0) - 4.6));
    ov(c, f, aa(foot));
    gl_FragColor = vec4(c, 1.0);
}`;
/* BAKED. The right rail, the same in red */
const RAIL_R = HEAD + LIT + `void main() {
    ${P}    vec3 c = vec3(0.004, 0.004, 0.010); float y = p.y, ro = -${at('ro')}, roi = -${at('roi')}, rbr = -${at('rbr')}, rbl = ${at('rbl')}, rir = ${at('rir')}, ril = ${at('ril')};
    float head = max(max(54.2 - y, y - 60.7), max(-ro, 1298.2 - (y - 58.5) * 0.62 - p.x));
    float outer = max(max(-ro, roi), max(54.2 - y, y - 591.5));
    float fil = min(min(seg(p, vec2(1655.6, 74.0), vec2(1651.4, 68.6)), seg(p, vec2(1651.4, 68.6), vec2(1647.0, 65.0))), min(seg(p, vec2(1647.0, 65.0), vec2(1641.6, 62.2)), seg(p, vec2(1641.6, 62.2), vec2(1630.0, 59.4)))) - 2.8;
    float inner = min(max(max(-ril, rir), max(74.0 - y, y - 591.5)), fil);
    float foot = max(either(-ril, 616.0 - y, 15.0), both(-ro, y - 625.4, 14.0));
    foot = max(foot, max(589.0 - y, 1498.2 + 0.7 * (y - 619.0) - p.x));
    float d = min(min(head, outer), min(inner, foot)), out_ = max(step(ro, 0.0), max(step(y, 54.0), step(618.0, y)));
    c = c * (1.0 - out_) * step(0.0, ril) + vec3(0.075, 0.004, 0.006) * exp(-max(d, 0.0) / 4.6);
    ov(c, vec3(0.060, 0.0, 0.012), aa(max(max(-rir, rbl), max(61.5 - y, y - 591.5))));
    ov(c, ${ramp('y', [[64, [76, 5, 18]], [85, [81, 7, 20]], [140, [84, 9, 21]], [285, [84, 9, 21]], [330, [82, 8, 20]], [402, [82, 8, 20]], [590, [76, 6, 18]]])}, aa(max(max(-rbl, -rbr), max(61.6 - y, y - 591.5))));
    ov(c, vec3(0.975, 0.010, 0.022), aa(inner));
    ov(c, vec3(0.984, 0.010, 0.010), aa(outer));
    ov(c, mix(vec3(0.985, 0.012, 0.068), vec3(0.980, 0.008, 0.025), sat((p.x - 1500.0) / 230.0)), aa(head));
    float on = sat((p.x - 1604.0) / 40.0), to = mix(3.6, 15.6, smoothstep(1614.0, 1656.0, p.x));
    vec3 f = mix(litR(1.03, 30.0, 9.0), vec3(0.885, 0.004, 0.010), sat((1590.0 - p.x) / 50.0));
    f = mix(f, litR(1.0, 10.0, 9.0), aa(-both(-ro, y - 625.4, 26.0) - to) * on); f = mix(f, litR(1.0, 0.0, 9.0), aa(-both(-ro, y - 625.4, 14.0) - 4.6) * on);
    ov(c, f, aa(foot));
    gl_FragColor = vec4(c, 1.0);
}`;
/* BAKED. Between the two feet, under the map */
const BASE = HEAD + `void main() {
    ${P}    p.y -= 1.1 * sat((800.0 - p.x) / 150.0); float d = max(max(615.7 - p.y, p.y - 623.2), max(580.8 - 0.5 * (p.y - 618.5) - p.x, p.x - 1494.4 - 0.62 * (p.y - 618.5)));
    vec3 c = mix(vec3(0.355, 0.588, 0.80), vec3(0.500, 0.700, 0.910), sat((p.x - 580.0) / 180.0)) * (1.0 + 0.075 * cos((p.y - 617.4) * 1.571));
    out4(c, aa(d));
}`;
/* BAKED. The light under the rails, blue at the left, red at the right, and four empty tiles */
const GLOW = `vec3 glow(vec2 p) {
    float x = (p.x - ${f1(GROUPS.L[1])}) / ${f1(K)}, u = p.y - 638.4, e = aa(max(-u, 386.6 - 0.585 * (p.y - 642.0) - x));
    float a = mix(mix(1.0, 0.95, sat((x - 400.0) / 110.0)), mix(0.885, 0.36, sat((x - 640.0) / 210.0)), sat((x - 520.0) / 90.0)) * sat((900.0 - x) / 60.0);
    float h = mix(mix(43.0, 34.5, sat((x - 380.0) / 130.0)), 12.0, sat((x - 520.0) / 200.0));
    vec3 c = vec3(0.004, 0.43, 1.03) * a * pow(sat(1.0 - u / h), 1.55) * e;
    x = (p.x - ${f1(GROUPS.R[1])}) / ${f1(K)}; float v = p.y - 635.8, f = aa(max(-v, x - 1670.6 - 0.53 * (p.y - 640.0)));
    float b = sat((x - 1270.0) / 60.0) * mix(0.42, 0.78, sat((x - 1340.0) / 150.0)), g = mix(9.0, 40.0, sqrt(sat((x - 1290.0) / 340.0)));
    return c + vec3(1.0, 0.010 + 0.0 * x, 0.055) * b * pow(sat(1.0 - v / g), 1.35) * f;
}
`;
const UNDER = HEAD + GLOW + `void main() {
    ${P}    vec3 c = glow(p); float y = p.y - 674.4;
    float d = max(abs(y) - 33.2, max(882.9 - 0.592 * y - p.x, p.x - 1270.6 + 0.592 * y));
    float cut = min(min(abs(p.x - 984.4 - 0.60 * y), abs(p.x - 1086.8 + 0.592 * y)), abs(p.x - 1191.6 + 0.592 * y)) * 0.86 - 1.9;
    vec3 k = ${ramp('p.y', [[641, [1, 50, 112]], [645, [0, 44, 105]], [655, [1, 45, 107]], [660, [1, 49, 115]], [670, [0, 60, 141]], [680, [0, 71, 163]], [690, [0, 81, 187]], [700, [0, 90, 203]], [704, [0, 93, 208]], [706, [0, 101, 222]]])};
    ov(c, k * mix(0.86, 1.0, sat((p.x - 890.0) / 110.0)), aa(max(d, -cut)));
    out4(c, 1.0);
}`;

/* BAKED. The two small gauges, grey, no level: x at y0, how they lean, how wide; the thin line beside them (its lighter side l); the oil's is red at
 * its head and blue at its foot. pic: the sign beside it */
const gauge = (q, thin, l, zones, pic) => HEAD + `void main() {
    ${P}    vec3 c = vec3(0.0); float y = p.y, x = p.x - ${f1(q.bar[0])} - ${f1(q.bar[2])} * (y - ${f1(q.bar[1])}), t = (${f1(q.foot)} - y) / ${f1(q.foot - q.top)}, ends = max(${f1(q.top)} - y, y - ${f1(q.foot)});
    float n = 0.84, bar = max(ends, max(-x, x - ${f1(q.bar[3])}) * n), k = abs(fract(t * 4.0 + 0.5) - 0.5) * ${f1((q.foot - q.top) / 4)} - 0.9;
    bar = max(bar, -k * step(0.1, t) * step(t, 0.9) - 1000.0 * (1.0 - step(0.1, t) * step(t, 0.9)));
    vec3 g = mix(vec3(0.435, 0.550, 0.640), vec3(0.460, 0.565, 0.660), sat(t * 2.0 - 1.0)); g = mix(g, vec3(0.70, 0.83, 0.945), sat((t - 0.13) / 0.09) * step(t, 0.25));
    ov(c, g, aa(bar));
    float z = x - ${f1(thin)}, line = max(ends, max(-z, z - 6.3) * n);
    vec3 h = mix(vec3(0.525, 0.645, 0.755), vec3(0.885, 0.955, 0.985), sat((${l > 0 ? 'z - 2.4' : '3.9 - z'}) * 0.9 + 0.5));
${zones ? `    h = mix(h, vec3(1.0, 0.03, 0.03), step(y, 419.0)); h = mix(h, vec3(0.015, 0.60, 1.0), step(563.0, y)); line = max(line, max(0.9 - abs(y - 419.0), 0.9 - abs(y - 563.0)));\n` : ''}    ov(c, h, aa(line));
    float s = 1000.0;
${pic}
    ov(c, vec3(0.91, 0.965, 0.985), aa(s));
    gl_FragColor = vec4(c, 1.0);
}`;
/* a fuel pump, its foot's middle at the origin of q */
const PUMP = `float pump(vec2 q) {
    vec2 b = abs(q - vec2(0.0, -14.5)) - vec2(7.6, 14.5) + 2.0; float s = length(max(b, 0.0)) + min(max(b.x, b.y), 0.0) - 2.0;
    b = abs(q - vec2(0.0, -21.7)) - vec2(5.0, 3.9); s = max(s, -max(b.x, b.y)); b = abs(q - vec2(0.0, -1.3)) - vec2(9.8, 1.3); s = min(s, max(b.x, b.y));
    float h = min(seg(q, vec2(10.0, -26.6), vec2(14.8, -20.8)), seg(q, vec2(14.8, -20.8), vec2(16.4, -7.0)));
    h = min(h, min(max(abs(length(q - vec2(13.4, -6.6)) - 3.0), -6.6 - q.y), min(seg(q, vec2(10.4, -6.6), vec2(9.9, -15.0)), seg(q, vec2(9.9, -15.0), vec2(7.0, -16.4)))));
    return min(s, h - 1.15);
}
`;
const FUEL_FS = gauge(FUEL, -8.4, 1, false, `    { vec2 q = p - vec2(498.8, 559.8); s = pump(q); s = min(s, max(519.2 - p.x, (p.x - 530.2 + abs(p.y - 542.2) * 1.5) * 0.55)); }`).replace('void main()', PUMP + 'void main()');
const OIL_FS = gauge(OIL, 21.6, -1, true, `    s = min(min(seg(p, vec2(1533.0, 533.6), vec2(1534.2, 544.6)), seg(p, vec2(1534.2, 544.6), vec2(1552.0, 544.6))), min(seg(p, vec2(1552.0, 544.6), vec2(1562.6, 532.0)), seg(p, vec2(1562.6, 532.0), vec2(1564.8, 534.0))));
    s = min(s, min(min(seg(p, vec2(1533.0, 533.6), vec2(1542.0, 533.4)), seg(p, vec2(1542.0, 533.4), vec2(1549.6, 537.6))), min(seg(p, vec2(1549.6, 537.6), vec2(1562.6, 532.0)), seg(p, vec2(1540.0, 529.6), vec2(1546.0, 529.6)))));
    s = min(s, min(min(seg(p, vec2(1533.0, 533.4), vec2(1527.0, 529.4)), seg(p, vec2(1527.0, 529.4), vec2(1524.4, 533.4))), seg(p, vec2(1524.4, 533.4), vec2(1532.6, 538.0)))) - 1.1;
    s = min(s, seg(p, vec2(1549.2, 518.6), vec2(1549.2, 535.0)) - 1.6); s = min(s, min(min(seg(p, vec2(1551.0, 520.8), vec2(1554.2, 520.8)), seg(p, vec2(1551.0, 524.6), vec2(1554.2, 524.6))), seg(p, vec2(1551.0, 528.4), vec2(1554.2, 528.4))) - 0.8);
    s = min(s, seg(p, vec2(1564.0, 538.8), vec2(1566.0, 541.0)) - 1.6);`);
/* a gauge's level, white from it down to the next quarter's line under the first quarter. u_fill 0 to 1; under 0, not known: none */
const LEVEL = HEAD + `uniform float u_fill;
uniform vec4 u_bar;
uniform vec2 u_ends;
void main() {
    ${P}    float H = u_ends.y - u_ends.x, t = (u_ends.y - p.y) / H, x = p.x - u_bar.x - u_bar.z * (p.y - u_bar.y), from = u_fill > 0.255 ? 0.25 : 0.0;
    float k = abs(fract(t * 4.0 + 0.5) - 0.5) * H * 0.25 - 0.9, d = max(max((t - u_fill) * H, (from - t) * H + (from > 0.0 ? 1.6 : 0.0)), max(-x, x - u_bar.w) * 0.84);
    out4(vec3(0.985), aa(max(d, -k)) * step(0.0, u_fill) * smoothstep(0.7, 0.9, u_rev));
}`;

/* BAKED. The owner's emblem file, as light blue as the picture's */
const EMBLEM = { x: 119, y: 599, w: 92, h: 40 };
const MARK_FS = HEAD + `uniform sampler2D u_tex;
void main() { float g = texture2D(u_tex, v_uv).r; out4(vec3(0.83, 0.965, 1.0) * sat(g * 1.05), 1.0); }`;

/* BAKED, in the picture's last colours (facet: FACET on), so that they can go where BCS NAV's map is: the blue panels between the rails with the
 * light blue and the red stripe, after the owner's photos (2026-12-25), the photo's places moved onto our rails; whole behind speed and gear, which
 * stand in a soft shadow (SHADE; up to 1.10.0 a black band went through there) */
const X = (x) => 161 + (x - 228) * 1.086, Y = (y) => 57 + (y - 128) * 1.153, xy = (x, y) => 'vec2(' + f1(X(x)) + ', ' + f1(Y(y)) + ')';
/* a panel by its corners, clockwise; rounded where a corner has a third number */
const panel = (q) => {
    const n = q.length, side = (i) => `hp(p, ${xy(q[i][0], q[i][1])}, ${xy(q[(i + 1) % n][0], q[(i + 1) % n][1])})`;
    return q.map((c, i) => (c[2] ? `both(${side((i + n - 1) % n)}, ${side(i)}, ${f1(c[2])})` : side(i))).reduce((a, b) => 'max(' + a + ', ' + b + ')');
};
const hair = (a, b) => `seg(p, ${xy(a[0], a[1])}, ${xy(b[0], b[1])})`;
const CENTRE = [[765, 168, 26], [1498, 168], [1250, 578], [625, 578, 30], [577, 497, 8]];      // the big panel in the middle: the album's place too
const HP = 'float hp(vec2 p, vec2 a, vec2 b) { vec2 e = normalize(b - a); return dot(p - a, vec2(e.y, -e.x)); }\n';
const FACET = 146;
const FACETS = HEAD + SHADE_P + HP + `void main() {
    ${P}    float d = ${panel([[455, 168, 26], [512, 168], [410, 350], [360, 350]])};
    d = min(d, ${panel([[518, 168], [628, 168, 34], [697, 272], [570, 492], [447, 304]])});
    d = min(d, ${panel(CENTRE)});
    d = min(d, ${panel([[1504, 168], [1578, 168, 30], [1625, 262], [1430, 578, 34], [1258, 578]])});
    d = min(d, ${panel([[1628, 266], [1667, 350], [1620, 350, 10], [1600, 310]])});
    float t = sat((p.y - 103.0) / 473.0);
    vec3 c = mix(mix(vec3(0.050, 0.215, 0.500), vec3(0.055, 0.165, 0.385), sat(t * 2.0)), vec3(0.060, 0.185, 0.420), sat(t * 2.0 - 1.0));
    c *= 1.0 - 0.32 * sat(abs(p.x - 960.0) / 640.0 - 0.35);
    float s = p.x + 0.545 * (p.y - 103.0), l = smoothstep(0.0, 0.22, t) * 0.45 + 0.55, end = 1.0 - smoothstep(0.42, 0.80, t);
    ov(c, vec3(0.055, 0.470, 1.0) * l, aa(max(${f1(X(1075))} - s, s - ${f1(X(1152))}) * 0.88) * end);
    ov(c, vec3(0.880, 0.150, 0.270) * l, aa(max(${f1(X(1230))} - s, s - ${f1(X(1307))}) * 0.88) * end);
    float h = min(min(min(${hair([697, 303], [885, 303])}, ${hair([885, 303], [738, 578])}), min(${hair([640, 395], [752, 578])}, ${hair([690, 168], [600, 304])})), min(min(${hair([1090, 165], [1312, 578])}, ${hair([1165, 303], [1420, 303])}), min(${hair([1370, 168], [1450, 310])}, ${hair([1450, 310], [1535, 460])})));
    h = min(h, min(${hair([1030, 543], [1292, 543])}, ${hair([1030, 543], [1010, 578])}));
    ov(c, vec3(0.070, 0.400, 0.950), aa(h - 0.75) * 0.62);
    c *= 1.0 - 0.90 * shade(p);
    out4(c, aa(d));
}`;

const BAKED = {
    facets: { r: { x: 290, y: 96, w: 1450, h: 490 }, fs: FACETS, facet: true },
    railL: { r: { x: 60, y: 44, w: 678, h: 604 }, fs: RAIL_L },
    railR: { r: { x: 1284, y: 40, w: 596, h: 608 }, fs: RAIL_R, text: [['1/min x 1000', 'mstext', 1730.9, 30.1, 25.2, 1.0, [254, 140, 153], 187]] },
    fuel: { r: { x: 344, y: 402, w: 190, h: 200 }, fs: FUEL_FS, max: true, text: [['1', 'mrnum', 415.7, 419.7, 22.4, 0.80], ['1/2', 'mrnum', 508.8, 500.8, 22.4, 0.80, null, 52], ['0', 'mrnum', 534.2, 586.4, 21.8, 0.81]] },
    oil: { r: { x: 1516, y: 390, w: 182, h: 202 }, fs: OIL_FS, max: true },
    under: { r: { x: 364, y: 628, w: 1330, h: 92 }, fs: UNDER, max: true },
    base: { r: { x: 560, y: 608, w: 960, h: 24 }, fs: BASE },
    mark: { r: EMBLEM, fs: MARK_FS, max: true },
};

/* the ready-made picture on the cluster: the rails grow from the foot's middle outwards, up both sides and in along the head, then the panels come
 * (u_nav 1: not over the phone's map; u_none 1: there is none). Its colours: left half, right half */
const ART_FS = HEAD + `uniform sampler2D u_tex;
uniform sampler2D u_pal;
uniform vec4 u_src;
uniform float u_sign;
uniform float u_nav;
uniform float u_none;
uniform float u_gap;
void main() {
    ${P}    float n = floor(texture2D(u_tex, u_src.xy + v_uv * u_src.zw).r * 255.0 + 0.5), i = n + 256.0 * step(960.0, p.x), f = step(${f1(FACET - 0.5)}, n);
    vec3 t = texture2D(u_pal, vec2((i + 0.5) / 512.0, 0.5)).rgb;
    t *= 1.0 - f * u_nav * (1.0 - u_none);
    if (u_gap > 0.5 && p.y > 624.0) {        // (the light goes out softly towards BMW's lamps and gear letter, instead of ending in a black box)
        vec2 a = max(abs(p - vec2(634.0, 684.0)) - vec2(130.0, 36.0), 0.0), b = max(abs(p - vec2(1420.0, 684.0)) - vec2(44.0, 36.0), 0.0);
        t *= mix(1.0, smoothstep(0.0, 62.0, length(a)) * smoothstep(0.0, 62.0, length(b)), smoothstep(624.0, 632.0, p.y));
    }
    vec2 w = p - vec2(${f1(SIGN.x)}, ${f1(SIGN.y)});
    if (u_sign > 0.5 && (dot(w, w) < ${f1(SIGN.r * SIGN.r)} || max(abs(p.x - ${f1(GROUPS.L[1] + 524 * K)}) - 12.0, abs(p.y - ${f1(TOP + 586 * K)}) - 12.0) < 0.0)) t = vec3(0.0);        // (and the fuel's 0, which BMW's sign would cut in half)
    if (u_rev < 0.999) {
        float x = abs(p.x - 960.0), y = sat((${f1(TOP + 618 * K)} - p.y) / ${f1(560 * K)}), foot = min(x / 600.0, 1.0) * 0.28, head = 0.80 + 0.20 * sat((740.0 - x) / 440.0);
        float e = u_rev * 1.25 - mix(mix(foot, 0.28 + 0.52 * y, step(0.02, y)), head, step(0.985, y));
        t *= mix(sat(e * 10.0) + 1.6 * sat(1.0 - abs(e - 0.05) * 16.0) * (1.0 - u_rev), smoothstep(0.62, 0.98, u_rev), f) * sat(u_rev * 30.0);
    }
    out4(t / max(max(t.r, max(t.g, t.b)), 0.004), max(t.r, max(t.g, t.b)));
}`;

/* over the phone's map: clear in the middle, black towards the rails, the speed and the gauges, as the picture's. u_none 1: no map */
const MASK = HEAD + SHADE_M + `uniform float u_none;
uniform float u_foot;
void main() {
    ${P}    float y = p.y, l = smoothstep(0.0, 212.6, p.x - 470.6 + 89.0 * sat((170.0 - y) / 100.0)), r = smoothstep(0.0, 234.2, 1572.6 + 38.0 * sat((220.6 - y) / 130.0) - p.x);
    float v = sqrt(l * r) * smoothstep(57.2, 100.1, y) * smoothstep(0.0, 47.3, u_foot - y);
    v *= 1.0 - 0.92 * shade(p);
    out4(vec3(0.0), max(1.0 - v, u_none) * smoothstep(0.0, 0.3, u_rev));
}`;

/* a rail's fill, up to the white mark where the value is (u_rpm: the speed or the revs, 0 to 1). u_side 0: left, 1: right */
const FILL = HEAD + LIT + `uniform float u_rpm;
uniform float u_side;
uniform float u_shift;
void main() {
    ${P}    float o, i, at, y0;
    if (u_side < 0.5) { o = ${at('lo')}; i = -${at('lir')}; y0 = ${f1(LEFT.y[0])}; at = y0 - ${f1(SPAN)} * u_rpm; }
    else { o = -${at('ro')}; i = ${at('ril')}; y0 = ${f1(RIGHT.y0)}; at = y0 - ${f1(RIGHT.h)} * u_rpm; }
    float d = p.y - at, in_ = -min(o, i);
    if (d < -9.0 || in_ > 1.0 || (u_side > 0.5 && u_rpm < 0.004)) { gl_FragColor = vec4(0.0); return; }
    float t = sat((d - 6.0) / max(y0 - at - 6.0, 60.0));
    vec3 c = u_side < 0.5 ? litL(t, o, i) : mix(litR(t, o, i), vec3(1.0, 0.75, 0.72), u_shift * 0.5 * sat(1.0 - d / 260.0));
    c *= aa(7.3 - d);
    ov(c, vec3(0.972), aa(abs(d) - 4.05));
    out4(c, aa(in_) * aa(-8.2 - d) * aa(p.y - max(y0, at + 7.6)) * smoothstep(0.7, 0.9, u_rev));
}`;

/* the revs' marks: one a thousand; yellow for the last 500 rpm before the redline, red from it on: as the redline is set */
const MARKS = HEAD + `uniform float u_n;
uniform vec4 u_y[3];
uniform float u_red;
void main() {
    ${P}    float y = p.y, t = (${f1(RIGHT.y0)} - y) / ${f1(RIGHT.h)}, r = -${at('roi')};
    float near = 1000.0, i = 0.0;
    for (int j = 0; j < 12; j++) { vec4 q = u_y[j / 4]; int m = j - (j / 4) * 4; float e = abs(y - (m == 0 ? q.x : m == 1 ? q.y : m == 2 ? q.z : q.w)); if (e < near) { near = e; i = float(j); } }
    float late = step(u_red - 0.5 / u_n, i / u_n);
    float tick = max(near - 2.0, max(3.2 - r, r - mix(12.6, 14.2, late))), zone = max(3.2 - r, r - 9.4);
    vec3 c = mix(vec3(0.90, 0.004, 0.012), vec3(0.72, 0.22, 0.02), late * step(i, u_n - 0.5)); float a = aa(tick) * step(0.5, i) * step(i, u_n);
    float H = ${f1(RIGHT.h)}, red = max(zone, max((u_red - t) * H + 1.2, (t - 1.0) * H + 4.6)), yel = max(zone, max((t - u_red) * H + 1.2, (u_red - 0.5 / u_n - t) * H - 1.0));
    float gap = aa(near - 3.2) * late * step(i, u_n - 0.5);
    float z = aa(red) * (1.0 - gap); c = mix(c, vec3(0.97, 0.03, 0.05), z); a = max(a, z);
    z = aa(yel) * (1.0 - gap); c = mix(c, vec3(0.98, 0.95, 0.02), z); a = max(a, z);
    out4(c, a * smoothstep(0.75, 0.9, u_rev));
}`;

/* the album on its page: in the big middle panel only and solid (1.12.2, the owner's word; 1.11.0 had it over the whole width, 70 % clear), the picture's
 * middle, never stretched, darker at its foot for the writing. u_art: it fades in and out */
const ALBUM_AT = { x: Math.floor(X(577)), y: Math.floor(Y(168)), w: Math.ceil(X(1498)) - Math.floor(X(577)), h: Math.ceil(Y(578)) - Math.floor(Y(168)) };
/* the other themes' (1.31.0, the owner's word): a plain card where their other pages stand, not M ROAD's slanted panel */
const CARD_AT = { x: 690, y: 146, w: 540, h: 344 };
const CARD_D = `(length(max(abs(p - vec2(${f1(CARD_AT.x + CARD_AT.w / 2)}, ${f1(CARD_AT.y + CARD_AT.h / 2)})) - vec2(${f1(CARD_AT.w / 2 - 16)}, ${f1(CARD_AT.h / 2 - 16)}), 0.0)) - 16.0)`;
const ALBUM = (art, card) => HEAD + (card ? '' : HP) + `uniform sampler2D u_tex;
uniform float u_has;
uniform float u_page;
uniform float u_art;
void main() {
    float k = u_has * u_page * u_art; if (k <= 0.0) { gl_FragColor = vec4(0.0); return; }
    ${P}    float d = ${card ? CARD_D : panel(CENTRE)}; if (d > 2.0) { gl_FragColor = vec4(0.0); return; }
    vec3 c = texture2D(u_tex, vec2(v_uv.x, 0.48 + (v_uv.y - 0.5) * ${f1((card ? CARD_AT.h / CARD_AT.w : ALBUM_AT.h * GROUPS.panels[2] / (ALBUM_AT.w * GROUPS.panels[0])) * art.w / art.h)})).rgb;
    out4(c * (1.0 - 0.78 * smoothstep(0.42, 0.74, v_uv.y)), aa(d) * k * smoothstep(0.6, 1.0, u_rev));
}`;
/* the pages power and temperatures: a slanted gauge a row (u_row: their middles in the layer), each value u_lv 0 to 1, under 0: not known, empty. u_mark: the
 * highest of this drive, a red marker; u_cold, u_hot: the line under it blue up to there, red from there. White on grey, as the fuel's and the oil's */
const BAR = { x: 750, y: 140, w: 520, h: 345, in: 28, len: 452 };
const GAUGES = HEAD + `uniform vec3 u_lv;
uniform vec3 u_row;
uniform vec3 u_mark;
uniform vec3 u_cold;
uniform vec3 u_hot;
uniform float u_half;
uniform float u_page;
void main() {
    if (u_page <= 0.0) { gl_FragColor = vec4(0.0); return; }
    vec2 p = v_uv * u_rect.zw; vec3 q = abs(p.y - u_row);
    vec4 r = q.x < q.y && q.x < q.z ? vec4(u_row.x, u_lv.x, u_mark.x, u_cold.x) : q.y < q.z ? vec4(u_row.y, u_lv.y, u_mark.y, u_cold.y) : vec4(u_row.z, u_lv.z, u_mark.z, u_cold.z);
    float hot = q.x < q.y && q.x < q.z ? u_hot.x : q.y < q.z ? u_hot.y : u_hot.z;
    // a soft dark ground under all of it, so that the stripes behind do not take the writing's place
    vec2 g = abs(p - u_rect.zw * 0.5) - u_rect.zw * 0.5 + 46.0; float a = 0.72 * smoothstep(46.0, 0.0, length(max(g, 0.0)));
    vec3 c = vec3(0.004, 0.018, 0.060);
    float y = p.y - r.x, x = p.x - ${f1(BAR.in)} + 0.577 * y, t = x / ${f1(BAR.len)}, ends = max(-x, x - ${f1(BAR.len)}) * 0.866;
    if (abs(y) < u_half + 16.0) {
        // as the fuel's and the oil's (gauge(), LEVEL): four grey quarters, white up to the value, the thin line beside them
        float bar = max(max(abs(y) - u_half, ends), 1.1 - (0.5 - abs(fract(t * 4.0) - 0.5)) * ${f1(BAR.len / 4)} * 0.866 - 1000.0 * (1.0 - step(0.1, t) * step(t, 0.9)));
        vec3 z = mix(vec3(0.525, 0.645, 0.755), vec3(0.885, 0.955, 0.985), sat((u_half + 7.6 - y) * 0.9 + 0.5));
        z = mix(mix(z, vec3(0.015, 0.60, 1.0), step(t, r.w)), vec3(1.0, 0.03, 0.03), step(hot, t));
        vec3 b = mix(mix(vec3(0.435, 0.550, 0.640), vec3(0.460, 0.565, 0.660), t), vec3(0.985), aa((t - r.y) * ${f1(BAR.len)} * 0.866) * step(0.0, r.y));
        float m = aa(bar); c = mix(c, b, m); a = max(a, m);
        m = aa(max(abs(y - u_half - 7.0) - 2.6, ends)); c = mix(c, z, m); a = max(a, m);
        m = aa(max(abs(x - r.z * ${f1(BAR.len)}) * 0.866 - 2.4, abs(y) - u_half - 7.0)) * step(0.0, r.z); c = mix(c, vec3(1.0, 0.03, 0.03), m); a = max(a, m);
    }
    out4(c, a * u_page * smoothstep(0.6, 1.0, u_rev));
}`;
/* the range: an arrow to a fuel pump; on the page "trip" (u_kind 0) the distance's arrow */
const SIGN_FS = HEAD + PUMP + `uniform float u_kind;
uniform float u_page;
void main() {
    vec2 z = v_uv * u_rect.zw; float s;
    if (u_kind < 0.5) { vec2 q = abs(z - vec2(24.8, 17.2)); s = min(max(q.y - 1.5, q.x - 14.0), max((q.x + q.y * 1.25 - 21.0) * 0.625, 11.0 - q.x)); }
    else { s = pump((z - vec2(25.7, 34.2)) / 1.12) * 1.12; vec2 q = vec2(z.x, abs(z.y - 21.0)); s = min(s, min(max(max(2.0 - q.x, q.x - 10.0), q.y - 2.9), max(9.2 - q.x, (q.x - 17.6 + q.y * 1.36) * 0.59))); }
    out4(vec3(0.91, 0.965, 0.985), aa(s) * u_page * smoothstep(0.6, 1.0, u_rev));
}`;

const FONT = { mrnum: { line: 96, cap: 70 }, mstext: { line: 44, cap: 26.2 } };
const c3 = (r, g, b) => [r, g, b].map((v) => Math.round(v / 255 * 1000) / 1000);
const WHITE = c3(250, 251, 252), PALE = c3(230, 248, 252), BLUE = c3(88, 179, 244), RED = c3(250, 148, 156), SKY = c3(112, 207, 253);
const part = (v, a, b) => (v === null || v === undefined || isNaN(v) ? -1 : Math.round(Math.max(0, Math.min(1, (v - a) / (b - a))) * 200) / 200);
/* where a speed stands on the left rail, 0 to 1 */
function speedPart(v, unit) {
    if (v === null || v === undefined) return 0;
    const k = unit === 'mph' ? LEFT.mph : LEFT.kmh, n = k.length - 1; let i = 0;
    while (i < n - 1 && v > k[i + 1]) i++;
    const f = Math.max(0, Math.min(1, (v - k[i]) / (k[i + 1] - k[i])));
    return Math.round((LEFT.y[0] - LEFT.y[i] - (LEFT.y[i + 1] - LEFT.y[i]) * f) / SPAN * 10000) / 10000;
}
/* a figure of the revs' scale, i of n: [its left edge, its middle]; as the picture has it where the scale ends at 8 */
function revAt(i, n) {
    const f = i / n * 8, a = Math.min(7, Math.floor(f)), m = (k) => k[a] + (k[a + 1] - k[a]) * (f - a);
    return [m(RIGHT.x), m(RIGHT.y)];
}
/* a line's ink from its pen's start: { l, r }, and where the pen ends */
function inkOf(f, text, size) {
    const k = size / f.lineHeight; let pen = 0, l = 1e9, r = 0;
    for (const ch of text) { const g = f.glyphs.get(ch.codePointAt(0)); if (g.w) { l = Math.min(l, pen + (g.left + f.sdf) * k); r = Math.max(r, pen + (g.left + g.w - f.sdf) * k); } pen += g.advance * k; }
    const thin = f.sdf < 10 ? 0.5 * k : 0;                // (mstext's glyphs are kept in whole pixels round their ink)
    return { l: l + thin, r: r - thin, pen: pen };
}
function tickAt(i, n) { const f = i / n * 8, a = Math.min(7, Math.floor(f)); return RIGHT.tick[a] + (RIGHT.tick[a + 1] - RIGHT.tick[a]) * (f - a); }

/* what BCS's other theme made this way (anya.js) shares with this one: writing(), the bottom line, the pages of the BC button. ink: their colours; at.temp: where
 * the temperature outside ends */
const INK = { sky: SKY, text: WHITE, foot: c3(240, 247, 249), unit: c3(213, 246, 254), temp: c3(205, 233, 249), at: 1882.3 };
function writing(s, text) {
    /* writing by its ink, as measured on the picture: a sample's left and right end there, the capitals' middle and height. What stands there later is
     * as wide a letter and ends (align) where the sample does. wide: given, the sample's other end is not used */
    const put = (name, font, sample, x0, x1, y, cap, align, w, color, o) => {
        const F = FONT[font], f = s.fontOf(font), size = Math.round(cap * F.line / F.cap * 100) / 100, k = inkOf(f, sample, size), wide = (o && o.wide) || r3((x1 - x0) / (k.r - k.l)), h = Math.ceil(size / 2) * 2, e = 3 + (o && o.slant ? Math.ceil(cap * o.slant / 2) + 2 : 0);
        const X = Math.floor(align === 'left' ? x0 - e : align === 'right' ? x1 - w + e : (x0 + x1 - w) / 2), Y = Math.round(y - h / 2);
        const fine = align === 'left' ? (x0 - X) / wide - k.l : align === 'right' ? (x1 - X - w) / wide + k.pen - k.r : ((x0 + x1) / 2 - X - w / 2) / wide + k.pen / 2 - (k.l + k.r) / 2;
        text(name, font, [X, Y, w, h], color.concat(1), align, Object.assign({ size: size, fine: Math.round(fine * 100) / 100, down: Math.round((y - Y - size / 2) * 100) / 100 }, o, { wide: wide }));
    };
    /* the same without a sample: x left, middle or right by align */
    const free = (name, font, x, y, cap, wide, w, align, color, o) => {
        const F = FONT[font], size = Math.round(cap * F.line / F.cap * 100) / 100, h = Math.ceil(size / 2) * 2;
        text(name, font, [Math.round(align === 'left' ? x : align === 'right' ? x - w : x - w / 2), Math.round(y - h / 2), w, h], color.concat(1), align, Object.assign({ size: size, wide: wide }, o));
    };
    return { put: put, free: free };
}
function foot(s, fx, w, ink) {
    const bench = s.o.bench && !ink.own, put = w.put, free = w.free;
    // the bottom line
    const aside = bench ? 0 : ASIDE;
    fx('b_pump', { x: 349 - aside, y: 676, w: 50, h: 38 }, 3, SIGN_FS, { u_kind: 1, u_page: 1 });
    {   // (the clock and the range in one layer, as the two units under it: the renderer has 64 an app)
        const size = Math.round(29.6 * FONT.mrnum.line / FONT.mrnum.cap * 100) / 100, f = s.fontOf('mrnum'), a = inkOf(f, '6:17', size), b = inkOf(f, '200', size), r = [106, 672, 392, 44], wide = r3(((207.8 - 115.2) / (a.r - a.l) + (498.8 - 411.7) / (b.r - b.l)) / 2);
        s.group('b_nums', 'mrnum', r, ink.foot.concat(1), { b_clock: [(115.2 - r[0]) / wide - a.l, 693.6 - r[1], 'left'], b_range: [(498.8 - aside - r[0]) / wide + b.pen - b.r, 693 - r[1], 'right'] }, { n: 12, at: 0.6, size: size, wide: wide });
    }
    {   // (the clock's half of the day and the range's unit in one layer: each where the picture has it)
        const size = Math.round(24.1 * FONT.mstext.line / FONT.mstext.cap * 100) / 100, f = s.fontOf('mstext'), a = inkOf(f, 'pm', size), b = inkOf(f, 'mi', size), r = [222, 676, 280, 40], wide = r3(((270.7 - 228.6) / (a.r - a.l) + (542.9 - 511.7) / (b.r - b.l)) / 2);
        s.group('b_units', 'mstext', r, ink.unit.concat(1), { b_half: [(228.6 - r[0]) / wide - a.l, 695.3 - r[1], 'left'], b_far: [(511.7 - aside - r[0]) / wide - b.l, 695 - r[1], 'left'] }, { n: 12, at: 0.6, size: size, wide: wide });
    }
    if (!bench) {
        free('b_mode', 'mstext', 1076, 675, 24, 1.05, 330, 'center', ink.text, { n: 12, at: 0.6 });       // the driving mode on the four tiles; while something is open, that
        CARS.build(s, fx, { cx: 818, cy: 681, k: 0.70 });
    }
    put('b_temp', 'mrnum', '+5', ink.at - 45.7, ink.at, 690.3, 30.9, 'right', 190, ink.temp, { n: 12, at: 0.6 });
    free('b_deg', 'mstext', ink.at + 3.7, 683, 15, 0.9, 24, 'left', ink.temp, { n: 4, at: 0.6 });      // (not in the picture, whose +5 has no unit)
}
function pages(s, S, fx, text, w, ink) {
    const cr = s.cr, free = w.free;
    // between the rails, the pages of the BC button. The map, its turn card and arrival time at its head, where the picture has no writing
    fx('pips', { x: 960 - 20 * s.pages.length, y: 588, w: 40 * s.pages.length, h: 20 }, 3, S.STRIPS, { u_kind: 1, u_page: 1, u_at: 0, u_count: s.pages.length, u_accent: ink.sky });
    const hot = [0.98, 0.25, 0.32], dim = [0.86, 0.91, 0.98];
    s.cardAsset = cr.asset({ target: 'panel', w: s.CARD.w, h: s.CARD.h, sampling: 'bilinear' });
    s.later('nav', s.cardAsset, () => Buffer.alloc(s.CARD.w * s.CARD.h * 4));
    cr.bind(fx('n_card', { x: 780, y: 170, w: s.CARD.w, h: s.CARD.h }, 4, S.PICTURE, { u_dark: 0.62 }, ['page'], 'nav'), 'u_tex', s.cardAsset);
    s.etaAsset = cr.asset({ target: 'panel', w: s.CARD.w, h: s.CARD.etaH, sampling: 'bilinear' });
    s.later('nav', s.etaAsset, () => Buffer.alloc(s.CARD.w * s.CARD.etaH * 4));
    cr.bind(fx('n_eta', { x: 780, y: 226, w: s.CARD.w, h: s.CARD.etaH }, 4, S.PICTURE, { u_dark: 0.62 }, ['page'], 'nav'), 'u_tex', s.etaAsset);
    s.group('n_text', 'mstext', [740, 296, 440, 80], WHITE.concat(1), { n_msg: [220, 22, 'center'], n_sub: [220, 58, 'center'] }, { page: 'nav', n: 40, size: 27 });
    if (s.pages.indexOf('trip') >= 0) {
        const o = (k) => ({ page: 'trip', n: k });
        const cap = (v) => Math.round(v * FONT.mstext.line / FONT.mstext.cap * 100) / 100;
        s.group('x_names', 'mstext', [690, 150, 460, 305], dim.concat(1), { x_head: [270, 20, 'center'], x_dl: [10, 223, 'left'], x_tl: [10, 283, 'left'] }, Object.assign({ size: cap(22) }, o(40)));
        free('x_use', 'mrnum', 950, 270, 46, 1.0, 330, 'right', WHITE, o(12));
        s.group('x_vals', 'mstext', [780, 250, 400, 210], c3(236, 246, 255).concat(1), { x_unit: [190, 27, 'left'], x_trip: [0, 123, 'left'], x_total: [0, 183, 'left'] }, Object.assign({ size: cap(26) }, o(40)));
        s._say('x_dl', 'Trip'); s._say('x_tl', 'Total');
    }
    s.artAsset = cr.asset({ target: 'panel', w: s.ART.w, h: s.ART.h, sampling: 'bilinear' });
    s.later('media', s.artAsset, () => Buffer.alloc(s.ART.w * s.ART.h * 4));
    cr.bind(fx('m_art', ink.card ? CARD_AT : ALBUM_AT, 3, ALBUM(s.ART, ink.card), { u_has: 0 }, ['page', 'art'], 'media'), 'u_tex', s.artAsset);
    const mw = ink.card ? 492 : 512, mx = 960 - mw / 2, my = ink.card ? -62 : 0; s.titleFit = [32, mw - 4, 24, mw - 4];
    text('m_title', 'text', [mx, 418 + my, mw, 40], WHITE.concat(1), 'center', { page: 'media', n: 60, size: 32 });
    text('m_artist', 'text', [mx, 458 + my, mw, 30], [0.80, 0.86, 0.95, 1], 'center', { page: 'media', n: 60, size: 24 });
    s.titleAsset = cr.asset({ target: 'panel', w: s.TITLE.w, h: s.TITLE.h, sampling: 'bilinear' });
    s.later('media', s.titleAsset, () => Buffer.alloc(s.TITLE.w * s.TITLE.h * 4));
    cr.bind(fx('m_pic', { x: 780, y: 420 + my, w: s.TITLE.w, h: s.TITLE.h }, 4, S.PICTURE, { u_dark: 0 }, ['page'], 'media'), 'u_tex', s.titleAsset);
    fx('m_line', { x: mx, y: 506 + my, w: mw, h: 14 }, 4, S.STRIPS, { u_kind: 0, u_fill: [0, 0, 0, 0], u_accent: ink.sky }, ['page'], 'media');
    const mr = (v) => Math.round(v * FONT.mrnum.line / FONT.mrnum.cap * 100) / 100;
    s.group('m_times', 'mrnum', [mx, 524 + my + (ink.card ? 0 : 6), mw, 24], WHITE.concat(1), { m_pos: [0, 12, 'left'], m_dur: [mw / 0.9, 12, 'right'] }, { page: 'media', n: 40, size: mr(17), wide: 0.9 });
    fx('g_meter', { x: 716, y: 190, w: 268, h: 268 }, 3, S.GMETER, { u_peak: 0, u_accent: ink.sky, u_hot: hot }, ['g', 'page'], 'g');
    cr.link(fx('l_bars', BAR, 3, GAUGES, { u_row: LIST.power.row, u_mark: [-1, -1, -1], u_cold: [0, 0, 0], u_hot: [1, 1, 1], u_half: LIST.power.half }, ['page'], 'power temps'), 'u_lv', s.V.lv.ref);
    text('g_names', 'mstext', ROWS.names, dim.concat(1), 'left', { page: 'g power temps', n: 40, size: ROWS.size });
    s.group('g_vals', 'mrnum', ROWS.vals, WHITE.concat(1), { g_now: [0, 0, 'left'], g_lat: [0, 0, 'left'], g_long: [0, 0, 'left'], g_peak: [0, 0, 'left'] }, { page: 'g power temps', n: 40, size: mr(22), wide: 0.9 });
    if (s.pages.indexOf('tyres') >= 0) TY.build(s, fx, { x: 960, y: 372, k: 1.22, num: ['mrnum', 70 / 96], txt: ['mstext', 26.2 / 44], ink: WHITE, unit: true, lend: { p: 'm_times', s: 'n_text', car: 'm_pic', tex: s.titleAsset } });
}

/* made by scene.js _build(): s the scene, fx and text its makers. s.o.bench: the PC's test picture (never set by the app): all in the picture's
 * places, nothing left open for BMW's lamps, and what is BMW's drawn by the test's own code */
function build(s, S, fx, text) {
    const cr = s.cr, red = r3(s.o.redline / s.max), n = s.max / 1000, bench = s.o.bench, sign = !bench && s.o.sign ? 1 : 0;
    cr.set(fx('ground', { x: 0, y: 0, w: 1920, h: 720 }, 0, MS.GROUND, { u_bottom: bench ? 720 : (s.o.bottom || 652) + 9, u_sign: sign, u_line: [0, 0, 0] }), s.direct ? { exclusive: 1 } : { exclusive: 1, preload: 1 });
    const A = require('./art_mroad'), baked = cr.asset({ target: 'panel', format: 'r8', w: A.w, h: A.h, sampling: 'nearest' }), pal = cr.asset({ target: 'panel', w: 512, h: 1, sampling: 'nearest' });
    cr.pixels(pal, null, Buffer.from(A.pal, 'base64'));
    cr.pixels(baked, null, zlib.inflateSync(Buffer.from(A.px, 'base64')));
    Object.keys(SHEET).forEach((k) => {
        const q = A.at[k], ref = fx(k, SHEET[k], 2, ART_FS, { u_sign: sign, u_nav: 0, u_gap: bench ? 0 : 1, u_src: [q[0] / A.w, q[1] / A.h, q[2] / A.w, q[3] / A.h] }, ['none']);
        cr.bind(ref, 'u_tex', baked); cr.bind(ref, 'u_pal', pal);
    });
    const map = left(s.o);
    fx('mask', { x: map.x - 4, y: map.y - 4, w: map.w + 8, h: map.h + 8 }, 1, MASK, { u_foot: r3(toMap(map.y + map.h, 'y') + (map.h === MAP.h ? 24.7 : 2)) }, ['none'], 'nav');
    [['oil', OIL], ['fuel', FUEL]].forEach((q) => fx(q[0], q[1], 3, LEVEL, { u_fill: -1, u_bar: q[1].bar, u_ends: [q[1].top, q[1].foot] }));
    const marks = fx('marks', { x: 1690, y: 86, w: 170, h: 510 }, 2, MARKS, { u_red: red, u_n: n }), ys = []; for (let i = 0; i < 12; i++) ys.push(i <= n ? r3(tickAt(i, n)) : -1000);
    cr.uniform(marks, 'u_y', ys, { type: 'vec4' });
    fx('tach', { x: 1586, y: 78, w: 284, h: 536 }, 3, FILL, { u_side: 1, u_shift: 0 }, ['rpm']);
    // the shift lights at the head (shaders.js SHIFT)
    cr.link(fx('shift', { x: 726, y: 44, w: 568, h: 28 }, 4, S.SHIFT, { u_from: Math.round(s.o.shift * 745 / s.max) / 1000, u_to: Math.round(s.o.shift * 1000 / s.max) / 1000, u_l: [738, 938], u_r: [1282, 1082], u_y: [58, 7.6] }, ['rpm']), 'u_flash', s.V.flash.ref);
    const spd = (ref) => cr.link(ref, 'u_rpm', s.V.spd.ref);
    spd(fx('dash', { x: 152, y: 84, w: 300, h: 538 }, 3, FILL, { u_side: 0, u_shift: 0 }));
    const w = writing(s, text), put = w.put, free = w.free;
    // the scales' figures: the one the mark is at turns white
    const kmh = s.d && s.d.speedUnit === 'mph' ? LEFT.mph : LEFT.kmh, own = (v, w) => ({ n: 4, figure: [Math.round(v * 10000) / 10000, w], near: true, at: 0.3 + 0.5 * v });
    s.speedUnit = s.d ? s.d.speedUnit : 'km/h';
    kmh.forEach((v, i) => { const o = own((LEFT.y[0] - LEFT.y[i]) / SPAN, 0.125); put('s' + i, 'mrnum', String(v), 0, LEFT.x[i], LEFT.y[i], 25, 'right', 110, BLUE, Object.assign({ text: String(v), wide: 1.042 }, o)); spd(s.L['s' + i].ref); });
    for (let i = 0; i <= n; i++) { const q = revAt(i, n); put('n' + i, 'mrnum', String(i), q[0], 0, q[1], 27.6, 'left', 46, RED, Object.assign({ text: String(i), wide: 0.963 }, own(i / n, 1 / n))); cr.link(s.L['n' + i].ref, 'u_rpm', s.V.rpm.ref); }
    put('spd_unit', 'mstext', 'mph', 312.2, 374.2, 31.4, 23.4, 'center', 90, c3(52, 197, 253), { n: 12, at: 0.8 });
    put('speed', 'mrnum', '76', 405.6, 579.5, 316.1, 65.8, 'right', 330, WHITE, { n: 4, at: 0.35 });
    put('unit', 'mstext', 'mph', 519.5, 581.5, 373.3, 23.4, 'right', 90, SKY, { n: 12, at: 0.45 });
    put('gear', 'mrnum', '6', 1561, 1635.5, 308.2, 62, 'center', 230, WHITE, { n: 4, at: 0.35 });
    {   // (the oil's three figures in one layer, each where the picture has it)
        const size = Math.round(21.3 * FONT.mrnum.line / FONT.mrnum.cap * 100) / 100, f = s.fontOf('mrnum'), S3 = [['o2', '300', 1637.4, 405.9, 1572.8], ['o1', '210', 1589.7, 491.9, 1535.5], ['o0', '120', 1541.6, 575.5, 1485.4]], r = [1470, 390, 172, 202], parts = {};
        const wide = r3(S3.reduce((a, q) => { const k = inkOf(f, q[1], size); return a + (q[2] - q[4]) / (k.r - k.l) / 3; }, 0));
        S3.forEach((q) => { const k = inkOf(f, q[1], size); parts[q[0]] = [(q[2] - r[0]) / wide + k.pen - k.r, q[3] - r[1], 'right']; });
        s.group('o_all', 'mrnum', r, PALE.concat(1), parts, { n: 12, at: 0.7, size: size, wide: wide });
    }
    put('ou', 'mstext', '\u00b0F', 1584.8, 1611.4, 449.4, 23.2, 'center', 60, PALE, { n: 4, at: 0.7 });
    foot(s, fx, w, INK); pages(s, S, fx, text, w, INK);
    if (bench) bench(s, S, fx, put);
}

const cap2 = (v, f) => Math.round(v * FONT[f].line / FONT[f].cap * 100) / 100;
/* the writing of the pages of rows, two layers for all three pages: where they stand (names, vals: [x, y, w, h]), the rows' middles y (the g-force's values
 * 27 px under their names), how high the figures are */
const ROWS = { x: 1040, y: [212, 280, 348, 416], names: [1032, 170, 230, 320], vals: [1040, 170, 170, 320], size: cap2(17.5, 'mstext'), cap: 22 };
/* power, torque, their highest; oil, coolant, gearbox, outside. row: the gauges' middles in their layer (BAR), half: their half height */
const LIST = {
    power: { x: 776, y: [176, 336, 268, 428], names: [768, 150, 230, 320], vals: [1080, 150, 170, 320], cap: 27, row: [82, 242, 2000], half: 17 },
    temps: { x: 776, y: [170, 262, 354, 448], names: [768, 150, 230, 320], vals: [1080, 150, 170, 320], cap: 25, row: [66, 158, 250], half: 12 },
};
/* a page of rows comes up: its writing's places and size. What it says is said anew */
function rows(s, page) {
    if (s.rowsFor === page) return;
    s.rowsFor = page;
    const q = LIST[page] || ROWS, list = !!LIST[page], n = s.L.g_names, v = s.L.g_vals, g = s.G.g_now, size = cap2(q.cap, 'mrnum'), f = v.font;
    n.r = q.names.slice(); { const at = (k, a) => { const z = place(k, { x: a[0], y: a[1], w: a[2], h: a[3] }); return { x: z.x, y: z.y }; }; s.cr.set(n.ref, at('g_names', q.names)); s.cr.set(v.ref, at('g_vals', q.vals)); } v.size = size;
    s._uni('g_vals', 'u_s', size / f.lineHeight); s._uni('g_vals', 'u_k', 2 * f.sdf * size / f.lineHeight * SOFT * K);
    ['g_now', 'g_lat', 'g_long', 'g_peak'].forEach((k, i) => { g.parts[k] = [list ? q.vals[2] / 0.9 - 4 : 0, q.y[i] + (list ? 0 : 27) - q.vals[1], list ? 'right' : 'left']; delete s.said[k]; });
    delete s.said.g_names;
    if (list) { s._uni('l_bars', 'u_row', q.row); s._uni('l_bars', 'u_half', q.half); s.lvTo = undefined; }
}
/* the gauges of the pages power and temperatures. The car says these a few times a second at most: they glide from one value to the next */
function gauges(s, d) {
    const no = (v) => v === null || v === undefined, n = (v) => (no(v) ? '--' : String(Math.round(v))), p = (v, a, b) => (no(v) ? -1 : Math.round(Math.max(0, Math.min(1, (v - a) / (b - a))) * 200) / 200), u = ' (' + d.tempUnit + ')';
    let names, says, v, mark = [-1, -1, -1], cold = [0, 0, 0], hot = [1.1, 1.1, 1.1];
    if (s.page === 'power') {
        const top = (x) => Math.max(400, Math.ceil((x || 0) / 100) * 100), a = top(d.powerPeak), b = top(d.nmPeak);
        names = ['Power (' + d.powerUnit + ')', 'Torque (Nm)', 'Peak', 'Peak']; says = [d.power, d.nm, d.powerPeak, d.nmPeak].map(n); v = [p(d.power, 0, a), p(d.nm, 0, b), -1]; mark = [p(d.powerPeak, 0, a), p(d.nmPeak, 0, b), -1];
    } else {
        names = ['Oil', 'Coolant', 'Gearbox', 'Outside'].map((t) => t + u); says = [n(d.oil), n(d.coolant), n(d.gearbox), no(d.outside) ? '--' : d.outside];
        v = [p(d.oilC, 40, 150), p(d.coolantC, 40, 130), p(d.gearboxC, 40, 130)]; cold = [p(70, 40, 150), p(70, 40, 130), p(70, 40, 130)]; hot = [p(130, 40, 150), p(115, 40, 130), p(115, 40, 130)];
    }
    s.names(LIST[s.page], names); ['g_now', 'g_lat', 'g_long', 'g_peak'].forEach((k, i) => s._say(k, says[i])); s._uni('g_vals', 'u_color', WHITE.concat(1));
    s._uni('l_bars', 'u_mark', mark); s._uni('l_bars', 'u_cold', cold); s._uni('l_bars', 'u_hot', hot);
    const was = s.lvTo; if (was && was.join() === v.join()) return;
    s.lvTo = v;
    if (!was || s.state !== 'shown' || v.some((x, i) => (x < 0) !== (was[i] < 0))) { s._rest(s.V.lv, v); return; }
    s._play(s.V.lv, '0:' + (s.V.lv.is || was).join(',') + ' 200:' + v.join(','), 'linear');
}
function drawFoot(s, d) {
    const on = s.o.line !== false, l = on && !!d.clock && d.range !== null && d.range !== undefined, r = on && !!d.outside;
    s._uni('ground', 'u_line', [l ? 1 : 0, 1, r ? 1 : 0]);
    if (l) { s._say('b_clock', d.clock); s._say('b_half', d.half || ''); s._say('b_range', d.range); s._say('b_far', d.farUnit); }
    { const far = l && String(d.range).length > 3; if (far !== !!s.pumpFar) { s.pumpFar = far; s.cr.set(s.L.b_pump.ref, { x: (s.skin.PUMP ? s.skin.PUMP(s) : 349 - (s.o.bench && !s.skin.START ? 0 : ASIDE)) - (far ? 29 : 0) }); } }
    if (r) { s._say('b_temp', d.outside); s._say('b_deg', d.outsideUnit === undefined ? d.tempUnit : d.outsideUnit); }
    s._uni('end', 'u_line', [l ? 1 : 0, 1, r ? 1 : 0]);
    ['b_nums', 'b_units', 'b_pump'].forEach((k) => s._want(k, l)); ['b_temp', 'b_deg'].forEach((k) => s._want(k, r));
    { const t = CARS.draw(s, d) || d.modeName || ''; s._say('b_mode', t); s._want('b_mode', !!t); }
}
function drawPages(s, d) {
    TY.turn(s);
    s._uni('pips', 'u_at', s.pages.indexOf(s.page)); s._want('pips', s.page !== 'nav' && s.page !== 'empty');
    if (s.page === 'g' || LIST[s.page]) rows(s, s.page);
    if (s.page === 'g') { s.names(ROWS, ['Total', 'Side', 'Ahead', 'Peak']); s._drawG(d); } else if (s.page === 'tyres') TY.draw(s, d); else if (LIST[s.page]) gauges(s, d); else if (s.page === 'media') s._drawMedia(); else if (s.page === 'nav') s._drawNav();
    else if (s.page === 'trip') {
        const far = (v) => (v === null || v === undefined ? '--' : v + ' ' + d.farUnit);
        s._say('x_head', d.factory ? 'Values since factory' : 'Trip computer'); s._say('x_use', d.use ? d.use[0] : '--'); s._say('x_unit', d.use ? d.use[1] : '');
        s._say('x_total', far(d.odo)); s._say('x_trip', d.trip ? d.trip + ' ' + d.farUnit : '--');
    }
}
/* the values, from scene.js _draw() */
function draw(s, d) {
    if (d.speedUnit !== s.speedUnit) { s.speedUnit = d.speedUnit; const k = d.speedUnit === 'mph' ? LEFT.mph : LEFT.kmh; k.forEach((v, i) => s._say('s' + i, v)); }
    s._say('speed', d.speed === null ? '--' : d.speed); s._say('unit', d.speedUnit); s._say('spd_unit', d.speedUnit); s._say('gear', d.gear || '-');
    const f = d.tempUnit === '\u00b0F', t = f ? [120, 210, 300] : [50, 100, 150];
    s._uni('oil', 'u_fill', part(f ? (d.oilC === null || d.oilC === undefined ? null : d.oilC * 9 / 5 + 32) : d.oilC, t[0], t[2])); s._uni('fuel', 'u_fill', part(d.fuel, 0, 1));
    t.forEach((c, i) => s._say('o' + i, c)); s._say('ou', d.tempUnit);
    drawFoot(s, d);
    s._uni('art', 'u_nav', s.page === 'nav' ? 1 : 0);
    drawPages(s, d);
}

/* after the M start animation: the rails grow round its emblem, slower than otherwise; it fades before the panels come */
const AFTER = { gone: [7.95, 8.20], slow: 1.6 };
module.exports = { INK, writing, foot, SIGN_FS, pages, drawFoot, drawPages, AFTER, FADES: true, LIST, ALBUM_AT, CARD_AT, build, draw, fit, place, left, speedPart, revAt, inkOf, FIT, K, GROUPS, groupOf, scaleOf, SOFT, FONTS, FONT, BAKED, SHEET, EMBLEM, MAP, LEFT, RIGHT, FUEL, OIL, SIGN, LINE, GEAR, LAMPS, HEAD, GLOW, EDGE, FACET, at, f1 };
