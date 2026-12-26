// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 BCS Automotive Solutions
'use strict';
/*
 * BCS Cluster's theme "anya" (1.16.0), after the owner's master picture (ANYA handoff, 2026-12-26): rails of pink glass between glowing lines, a dark glass bar at the foot,
 * and the owner's own character in the middle with a faint second portrait behind the speed. The picture is a drawing in perspective, 1672 x 941 with the
 * cockpit round it: here its places are carried over into 1920 x 720 (x * 1.115 + 27.8, y * 0.936 - 110.4) and all is drawn anew by these shaders, nothing cut out of it.
 * No name stands anywhere on the display, neither the character's nor the app's: the owner's word. The marks on her clothes and headphones are part of the artwork.
 *
 * The figure is the owner's locked picture (animation package, 2026-12-26), whole and uncut, its colours never changed: character.js "still". Since 1.22.0 (the owner's comments) it moves by a net:
 * a breath of 6 pixels through the whole upper body alike, the hair swaying, the head turning by a degree at most. Her eyes and mouth stay as drawn: there is no approved eyelid layer. Apart from her: the owner's three pieces of light (headset, sweep, spark), as strong
 * as the owner's controller says (anya_controller.js). She moves standing and driving (1.31.0, the owner's order), and when the revs
 * fall pink sparkles light up in the whole background (AURA). For a warning, no gear or no speed scene.js _gate() takes her off at once, without an animation, and the gauges stand alone.
 * The gauges are never smoothed by an animation. Nothing is run up (STEADY) but once: both rails in the start in P, the owner's order; the figures say what the car says then too.
 *
 * Other than the picture, on purpose: MDM is BMW's to say, its chip has the driving mode; the pink band beside BMW's sign and lamps leaves them free. On the panel it stands at
 * 84 %, clear of the hood and of BMW's lamps. Pages of the BC button: M ROAD's own.
 */
const zlib = require('zlib');
const MS = require('./msport'), MR = require('./mroad'), PT = require('./parts'), CH = require('./character'), CARS = require('./car'), CT = require('./anya_controller');
const SIGN = MS.SIGN, LAMPS = MS.LAMPS, GEAR = MS.GEAR, LINE = MS.LINE, f1 = MR.f1;
const K = 0.84, CAR = PT.CAR, ONE = [1, 0, 1, 0], FACET = 256, SLANT = 0.24;
const OF = [[/^(frameL|dash|spd_unit|speed|unit|fuel|f_all|figs|ghost|b_nums|b_units|b_pump)$/, 'L'], [/^(frameR|tach|marks|gear|box|box_t|oil|o_all|ou|rev_unit|n\d+|b_temp|b_deg)$/, 'R'], [/^(frameC|b_mode)$/, 'C'], [/^(aura|sparks|sweep|outline)$/, 'E']];
let whole = false;             // the PC's test picture (o.bench): 1920 x 720 as designed, 1 to 1
const groupOf = (name) => { const q = OF.find((o) => o[0].test(name)); return q ? (whole ? ONE : CAR[q[1]]) : null; };
const place = (name, r) => { if (name === 'pips') { const q = MR.place(name, r); q.y -= 26; return q; } const g = groupOf(name); return g ? MR.fit(r, g) : name === 'mask' || name === 'art' ? MR.fit(r) : MR.place(name, r); };
const scaleOf = (name) => { const g = groupOf(name); return g ? g[2] : MR.scaleOf(name); };
const FIT = { k: 1, x: 0, y: 0 }, SOFT = 0.8, FONTS = ['mrnum', 'mstext', 'text'];
const SHEET = { art: { x: 96, y: 100, w: 1728, h: 552 } };
/* BCS NAV's phone map (1.31.0, the owner's word: the full map, as BCS NAV's full size): the whole glass between the rails, under the gauges, over BMW's speed limit sign.
 * It is the phone's full width, 1088 pixels, in its own proportions: cut above and below, not at the sides */
const left = (o) => ({ x: 236, y: 112, w: 1464, h: (o.sign ? Math.floor(MS.SIGN.y - MS.SIGN.r) - 1 : 614) - 112 });
function mapPart(targets, r) {
    const m = /(?:^|,)map:(\d+)x(\d+)/.exec(String(targets || '')), W = m ? Number(m[1]) : 1088, H = m ? Number(m[2]) : 480, h = Math.min(H, Math.round(W * r.h / r.w / 4) * 4);
    return { src_x: 0, src_y: Math.round((H - h) * 0.6 / 2) * 2, src_w: W, src_h: h };
}
const LEFT = { y0: 554, h: 410, kmh: [0, 30, 60, 90, 120, 150, 210, 270, 330], mph: [0, 20, 40, 60, 80, 100, 140, 170, 200], x: [215, 171, 135, 108, 80, 84, 113, 141, 177], y: [554, 503, 451, 400, 349, 297, 243, 191, 144] };
const RIGHT = { y0: 557, h: 422, x: [1721, 1746, 1769, 1805, 1837, 1853, 1829, 1791, 1748] };
const JOIN = [601, 1341];       // where the left and the right part of the frames meet the middle one: on the car the middle is a little wider (parts.js CAR)
/* the figure's canvas in the picture: tools/character/anya/design.json says the same; the frame's lower line, which she stands behind */
const FOOT = 625, r3 = (v) => Math.round(v * 1000) / 1000;

const HEAD = MR.HEAD, P = 'vec2 p = u_rect.xy + v_uv * u_rect.zw;\n';
/* how far p is inside a rail's edge: its corner, its lean over and under it, how round */
const EDGE = `float ch(vec2 p, vec2 a, vec2 k, float r) { float t = p.y - a.y; return (p.x - a.x - (t < 0.0 ? k.x : k.y) * sqrt(t * t + r * r)) * 0.845; }
float lo(vec2 p) { return ch(p, vec2(121.0, 337.0), vec2(0.642, 0.605), 11.0); }
float li(vec2 p) { return ch(p, vec2(229.0, 355.0), vec2(0.750, 0.578), 11.0); }
float ro(vec2 p) { return -ch(p, vec2(1818.0, 313.0), vec2(-0.706, -0.610), 11.0); }
float ri(vec2 p) { return -ch(p, vec2(1709.0, 350.0), vec2(-0.823, -0.557), 11.0); }
/* a slanted piece: y from t to b, x from a to c where y is t, leaning k */
float slab(vec2 p, float a, float c, float t, float b, float k) { float x = p.x - k * (p.y - t); return max(max(a - x, x - c) * 0.86, max(t - p.y, p.y - b)); }
const vec3 PINK = vec3(1.0, 0.190, 0.620), HOT = vec3(1.0, 0.090, 0.560), PALE = vec3(1.0, 0.760, 0.905), LIME = vec3(0.700, 0.930, 0.080);
`;
/* BAKED: everything that stands still, one shader for the three parts, so that a line goes through from one to the next */
const FRAME = (side) => HEAD + EDGE + PT.PUMP + `
/* a line of light: white in its middle, pink round it, a wide faint glow; w: half its width, m: how bright */
void neon(inout vec3 c, float d, float w, float m) {
    float o = max(d - w, 0.0); c += PINK * m * (0.62 * exp(-o / 3.6) + 0.30 * exp(-o / 12.0) + 0.11 * exp(-o / 40.0));
    ov(c, mix(PINK, PALE, sat(0.35 + 0.65 * m)), aa(d - w) * sat(0.25 + m));
}
/* a flare on a line */
void flare(inout vec3 c, vec2 q, float w, float m) { float x = abs(q.x) / w, y = abs(q.y); c += m * (PINK * 0.85 * exp(-x * 2.4 - y / 9.0) + vec3(1.0, 0.82, 0.93) * exp(-x * 5.0 - y / 2.4) + PINK * 0.22 * exp(-length(vec2(x * 1.2, y / 40.0)) * 2.2)); }
/* a piece of the M between two heights: its left and right edge at the head, then at the foot */
float leg(vec2 q, vec4 k) { float t = q.y / 30.0; return max(max(mix(k.x, k.z, t) - q.x, q.x - mix(k.y, k.w, t)) * 0.84, max(-q.y, q.y - 30.0)); }
float path3(vec2 p, vec2 a, vec2 b, vec2 c_) { return min(seg(p, a, b), seg(p, b, c_)); }
void main() {
    ${P}    float y = p.y, l = step(p.x, 960.0), o = l > 0.5 ? lo(p) : ro(p), i = l > 0.5 ? li(p) : ri(p), ax = abs(p.x - 960.0);
    float foot = mix(598.0, 626.0, sat((375.0 - ax) / 40.0) * step(ax, 400.0)), in_ = min(min(o, y - 119.0), 598.0 - y); if (ax < 372.0) in_ = min(y - 119.0 + min((372.0 - ax) * 0.6, 14.0), foot - y);
    vec3 c = vec3(0.0);
    // the ground between the rails: dark, a breath of pink from the rails and from the foot, slanted panes over it
    float inside = aa(-in_);
    c += inside * (vec3(0.026, 0.008, 0.021) + vec3(0.150, 0.014, 0.085) * exp(-max(i, 0.0) / 90.0) * step(0.0, i) + vec3(0.200, 0.016, 0.110) * exp(-(foot - y) / 60.0) * step(y, foot));
    float s = p.x + 0.58 * (y - 360.0) * (l > 0.5 ? 1.0 : -1.0); c += inside * step(0.0, i) * vec3(0.080, 0.010, 0.048) * (smoothstep(470.0, 471.5, s) * smoothstep(560.0, 520.0, s) + smoothstep(1452.0, 1450.5, s) * smoothstep(1372.0, 1410.0, s)) * sat((y - 119.0) / 90.0);
    // the rails: smoked pink glass, lighter at the head, in tiles, an edge of light at both sides, a reflection across
    float band = max(max(-o, i), max(119.0 - y, y - 598.0)), t = sat((y - 119.0) / 479.0);
    vec3 g = mix(mix(vec3(0.330, 0.165, 0.265), vec3(0.205, 0.070, 0.150), sat(t * 1.8)), vec3(0.150, 0.030, 0.095), sat(t * 1.8 - 0.8));
    float q = y + 0.30 * (l > 0.5 ? p.x : 1920.0 - p.x), tile = floor((y - 119.0) / 26.6);
    g *= 0.90 + 0.16 * fract(sin(tile * 12.99) * 437.5) + 0.10 * sat(1.0 - (o / 60.0));
    g += vec3(0.95, 0.20, 0.58) * 0.62 * exp(-pow((q - (l > 0.5 ? 262.0 : 246.0)) / 17.0, 2.0)) + vec3(0.36, 0.10, 0.23) * exp(-pow((q - 330.0) / 30.0, 2.0)) + vec3(0.30, 0.16, 0.24) * exp(-pow((q - 205.0) / 8.0, 2.0));
    g += vec3(0.70, 0.24, 0.48) * (0.55 * exp(-max(o, 0.0) / 5.0) + 0.45 * exp(-max(-i, 0.0) / 4.0));
    g *= 1.0 - 0.42 * aa(abs(fract((y - 119.0) / 26.6 + 0.5) - 0.5) * 26.6 - 0.7);
    ov(c, g, aa(band));
    // the scale's marks at the left
    float m = min(min(abs(y - 161.0), abs(y - 209.0)), min(abs(y - 258.0), abs(y - 312.0))); ov(c, vec3(0.74, 0.30, 0.52), l * aa(max(m - 1.0, max(-4.0 - o, o - 13.0) - 0.0)) * 0.8);
    // the lines
    float up = 1.0 - 0.45 * sat((y - 330.0) / 60.0) * sat((430.0 - y) / 60.0);
    neon(c, max(abs(o), max(119.0 - y, y - 598.0)), 2.3, up);
    neon(c, max(abs(i), max(136.0 - y, y - 586.0)), 0.9, 0.42);
    float head = l > 0.5 ? path3(p, vec2(264.0, 119.0), vec2(588.0, 119.0), vec2(612.0, 105.0)) : path3(p, vec2(1682.0, 119.0), vec2(1338.0, 119.0), vec2(1314.0, 105.0));
    neon(c, head, 1.9, mix(0.55, 1.0, sat((ax - 380.0) / 120.0)));
    float in2 = l > 0.5 ? path3(p, vec2(394.0, 136.0), vec2(404.0, 131.0), vec2(596.0, 131.0)) : path3(p, vec2(1529.0, 136.0), vec2(1519.0, 131.0), vec2(1330.0, 131.0)); neon(c, in2, 0.8, 0.34 * sat((ax - 360.0) / 130.0));
    float low = l > 0.5 ? min(seg(p, vec2(280.0, 598.0), vec2(574.0, 598.0)), path3(p, vec2(574.0, 598.0), vec2(613.0, 626.0), vec2(960.0, 626.0))) : min(seg(p, vec2(1643.0, 598.0), vec2(1332.0, 598.0)), path3(p, vec2(1332.0, 598.0), vec2(1290.0, 626.0), vec2(960.0, 626.0)));
    neon(c, low, 2.0, 0.92);
    // the outer glass over it all, and its flares
    float top = l > 0.5 ? min(path3(p, vec2(98.0, 94.0), vec2(182.0, 58.0), vec2(345.0, 45.0)), path3(p, vec2(345.0, 45.0), vec2(735.0, 45.0), vec2(757.0, 57.0))) : min(path3(p, vec2(1822.0, 94.0), vec2(1738.0, 58.0), vec2(1575.0, 45.0)), path3(p, vec2(1575.0, 45.0), vec2(1185.0, 45.0), vec2(1163.0, 57.0)));
    top = min(top, seg(p, vec2(757.0, 57.0), vec2(1163.0, 57.0)) + 0.4); neon(c, top, 1.3, 0.55 * sat((ax - 40.0) / 160.0 + 0.45) * (1.0 - 0.5 * sat((ax - 760.0) / 100.0)));
    c += vec3(0.130, 0.012, 0.072) * exp(-abs(y - 78.0) / 22.0) * sat((830.0 - ax) / 200.0) * step(y, 118.0) * step(45.0, y);
    flare(c, p - vec2(362.0, 45.0), 210.0, 1.0); flare(c, p - vec2(1548.0, 45.0), 230.0, 1.0); flare(c, p - vec2(960.0, 57.0), 150.0, 0.55);
    flare(c, p - vec2(300.0, 119.0), 120.0, 0.6); flare(c, p - vec2(1650.0, 119.0), 120.0, 0.6); flare(c, p - vec2(500.0, 598.0), 150.0, 0.75); flare(c, p - vec2(1430.0, 598.0), 170.0, 0.85);
    vec2 r = l > 0.5 ? p - vec2(121.0, 337.0) : p - vec2(1818.0, 313.0); flare(c, vec2(r.y, r.x) , 80.0, 0.0); c += PINK * 0.55 * exp(-length(r / vec2(9.0, 30.0))) + PALE * 0.65 * exp(-length(r / vec2(5.0, 13.0)) * 1.6);
    // the cut pieces at the head, left: two lime, one pink
    float z = min(slab(p, 640.0, 668.0, 105.0, 129.0, -0.72), slab(p, 676.0, 704.0, 105.0, 129.0, -0.72)); c += LIME * 0.18 * exp(-max(z, 0.0) / 5.0); ov(c, LIME * (0.80 + 0.20 * sat((129.0 - y) / 24.0)), aa(z));
    z = slab(p, 724.0, 772.0, 105.0, 129.0, -0.72); c += PINK * 0.24 * exp(-max(z, 0.0) / 6.0); ov(c, vec3(0.93, 0.20, 0.58), aa(z));
    // dots and slanted bars behind the gear
    vec2 d0 = vec2(1492.0, 188.0), cell = floor(p / 9.0) * 9.0 + 4.5; float dn = sat(1.05 - length((cell - d0) / vec2(94.0, 66.0))) * step(0.0, i - 14.0); ov(c, vec3(0.72, 0.06, 0.36) * (0.35 + 0.65 * dn), aa((length(fract(p / 9.0) - 0.5) - 0.56 * dn) * 9.0) * step(0.08, dn));
    z = min(slab(p, 1500.0, 1522.0, 232.0, 296.0, -0.80), slab(p, 1534.0, 1548.0, 232.0, 296.0, -0.80)); ov(c, vec3(0.330, 0.040, 0.185), aa(z) * step(0.0, i - 8.0) * 0.8);
    // thin lines beside the speed and the gear
    float h = l > 0.5 ? max(abs(y - 366.0) - 0.7, max(-i - 0.0, p.x - 566.0)) : min(max(abs(y - 300.0) - 0.7, max(-i, 1404.0 - p.x)), max(abs(y - 427.0) - 0.7, max(-i, 1404.0 - p.x))); ov(c, vec3(0.560, 0.075, 0.320), aa(h) * 0.85);
    // the signs: petrol, oil
    ov(c, vec3(0.94), aa(pump((p - vec2(411.0, 533.0)) / 0.80) * 0.80));
    vec2 e = (p - vec2(1424.0, 484.0)) / 0.86; float can = min(min(seg(e, vec2(9.0, 10.0), vec2(11.0, 21.0)), seg(e, vec2(11.0, 21.0), vec2(34.0, 21.0))), min(seg(e, vec2(34.0, 21.0), vec2(43.0, 9.0)), seg(e, vec2(43.0, 9.0), vec2(49.0, 9.0))));
    can = min(can, min(min(seg(e, vec2(9.0, 10.0), vec2(22.0, 11.0)), seg(e, vec2(22.0, 11.0), vec2(30.0, 15.0))), seg(e, vec2(30.0, 15.0), vec2(43.0, 9.0)))); can = min(can, min(min(seg(e, vec2(9.0, 11.0), vec2(2.0, 11.0)), seg(e, vec2(2.0, 11.0), vec2(4.0, 5.0))), min(seg(e, vec2(4.0, 5.0), vec2(9.0, 7.0)), min(seg(e, vec2(20.0, 3.0), vec2(20.0, 10.0)), seg(e, vec2(49.0, 15.0), vec2(49.5, 19.0))))));
    ov(c, vec3(0.94), aa((can - 1.2) * 0.86));
    // the bar at the foot: dark glass, light in its lower edge
    float bx = 900.0 - 0.0 * y, fo = max(max(ax - mix(876.0, 901.0, sat((y - 618.0) / 41.0)) , (ax - 901.0 + max(y - 659.0, 0.0) * 1.36) * 0.6), max(618.0 - y, y - 686.0));
    fo = max(fo, max(mix(633.0, 616.0, sat((ax - 676.0) / 20.0)) - y, -1000.0)); if (ax < 376.0) fo = max(fo, 634.0 - y);
    ov(c, vec3(0.030, 0.008, 0.022) + vec3(0.260, 0.020, 0.145) * exp(-(686.0 - y) / 15.0) + vec3(0.050, 0.012, 0.035) * step(y, 655.0), aa(fo));
    vec2 f = vec2(ax, y); float bar = min(path3(f, vec2(0.0, 685.0), vec2(864.0, 685.0), vec2(901.0, 660.0)), seg(f, vec2(901.0, 660.0), vec2(878.0, 620.0)));
    neon(c, bar, 1.9, mix(0.95, 0.55, sat((ax - 700.0) / 200.0))); neon(c, path3(f, vec2(868.0, 617.0), vec2(695.0, 617.0), vec2(676.0, 633.0)), 0.8, 0.32); neon(c, seg(f, vec2(676.0, 633.0), vec2(392.0, 633.0)), 0.8, 0.30);
    neon(c, seg(p, vec2(718.0, 684.0), vec2(764.0, 634.0)), 1.4, 0.75); neon(c, seg(p, vec2(1368.0, 684.0), vec2(1412.0, 636.0)), 1.0, 0.45);
    flare(c, p - vec2(960.0, 685.0), 330.0, 0.95); flare(c, p - vec2(300.0, 685.0), 170.0, 0.8); flare(c, p - vec2(1610.0, 685.0), 190.0, 0.8); flare(c, p - vec2(1412.0, 636.0), 40.0, 0.5);
    // the driving mode's chip
    z = slab(p, 955.0, 1147.0, 641.0, 673.0, -0.62); c += PINK * 0.30 * exp(-max(z, 0.0) / 7.0); ov(c, mix(vec3(0.93, 0.30, 0.64), vec3(0.62, 0.05, 0.36), sat((y - 641.0) / 32.0)), aa(z)); ov(c, vec3(1.0, 0.62, 0.84), aa(abs(z + 0.8) - 0.6));
    // the M and its stripes
    vec2 v = (p - vec2(822.0, 641.5)) * vec2(1.0, 1.0); z = leg(v, vec4(21.8, 35.0, 0.0, 15.2)); ov(c, vec3(0.05, 0.56, 1.0), aa(z)); ov(c, vec3(0.12, 0.20, 0.80), aa(leg(v, vec4(35.0, 45.7, 15.2, 23.8)))); ov(c, vec3(1.0, 0.06, 0.24), aa(leg(v, vec4(45.7, 59.7, 23.8, 39.1))));
    z = min(min(leg(v, vec4(61.4, 76.2, 39.6, 54.0)), leg(v, vec4(61.4, 76.2, 61.4, 72.1))), min(leg(v, vec4(80.4, 95.2, 61.4, 72.1)), leg(v, vec4(80.4, 95.2, 79.2, 92.4)))); ov(c, vec3(0.985), aa(z));
    gl_FragColor = vec4(min(c, vec3(1.0)), 1.0);
}`.replace('float bx = 900.0 - 0.0 * y, fo', 'float fo');
const BAKED = {
    frameC: { r: { x: JOIN[0], y: 34, w: JOIN[1] - JOIN[0], h: 664 }, fs: FRAME('C'), max: true },
    frameL: { r: { x: 18, y: 34, w: JOIN[0] - 18, h: 664 }, fs: FRAME('L'), max: true },
    frameR: { r: { x: JOIN[1], y: 34, w: 1902 - JOIN[1], h: 664 }, fs: FRAME('R'), max: true },
};

/* a rail's light up to the value, a bright mark there: the glass lit from inside, whiter at the mark. u_side 0: the speed, 1: the revs, with the zone past the redline.
 * Past the shift point all of it hotter: steady, it does not flash */
const FILL = HEAD + EDGE + `uniform float u_rpm;
uniform float u_side;
uniform float u_shift;
uniform float u_red;
void main() {
    ${P}    float l = step(u_side, 0.5), y0 = mix(${f1(RIGHT.y0)}, ${f1(LEFT.y0)}, l), H = mix(${f1(RIGHT.h)}, ${f1(LEFT.h)}, l), at = y0 - H * u_rpm, y = p.y, on = smoothstep(0.55, 0.95, u_rev);
    float o = l > 0.5 ? lo(p) : ro(p), i = l > 0.5 ? li(p) : ri(p), band = max(max(-o + 2.0, i + 1.5), max(121.0 - y, y - 596.0)), t = sat((y - at) / max(596.0 - at, 60.0));
    vec3 k = mix(mix(vec3(1.0, 0.560, 0.830), vec3(1.0, 0.200, 0.640), sat(t * 2.2)), mix(vec3(0.930, 0.070, 0.500), vec3(0.560, 0.030, 0.310), sat(t * 1.8 - 0.8)), sat(t * 2.2 - 0.9)); k = mix(k, vec3(1.0, 0.200, 0.560), 0.65 * u_shift);
    k += vec3(0.42, 0.26, 0.34) * exp(-max(o, 0.0) / 5.0) + vec3(0.34, 0.20, 0.28) * exp(-max(-i, 0.0) / 4.0) + 0.16 * exp(-pow((y + 0.30 * (l > 0.5 ? p.x : 1920.0 - p.x) - 560.0) / 14.0, 2.0));
    k *= 1.0 - 0.30 * aa(abs(fract((y - 119.0) / 26.6 + 0.5) - 0.5) * 26.6 - 0.7);
    vec3 c = min(k, vec3(1.0)); float al = aa(max(band, at - y)) * step(0.0004, u_rpm);
    float red = y0 - H * u_red, z = aa(max(band, y - red)) * (1.0 - al) * step(0.5, u_side) * 0.26; c = mix(c, vec3(0.850, 0.050, 0.240), z / max(z + al, 0.001)); al = max(al, z);
    // the mark: over the rail and a little past it, with its flare
    float x = max(-o - 9.0, i - 12.0), m = max(abs(y - at) - 2.6, x); z = aa(m); c = mix(c, vec3(1.0, 0.975, 0.99), z); al = max(al, z);
    z = 0.75 * exp(-max(abs(y - at) - 2.6, 0.0) / 6.0) * exp(-max(x, 0.0) / 14.0) * (1.0 - z); c = mix(c, vec3(1.0, 0.52, 0.80), z * 0.8); al = max(al, z); out4(c, al * on);
}`;
/* the revs' marks: blocks of light in the rail's outer edge, yellow for the last 500 before the redline, red from it on: as the redline is set */
const MARKS = HEAD + EDGE + `uniform float u_n;
uniform float u_red;
void main() {
    ${P}    float H = ${f1(RIGHT.h)}, t = (${f1(RIGHT.y0)} - p.y) / H, o = ro(p), e = abs(fract(t * u_n + 0.5) - 0.5) / u_n * H, half_ = 1.3 - abs(fract(t * u_n * 2.0 + 0.5) - 0.5) / (u_n * 2.0) * H, x = max(5.0 - o, o - 23.0);
    vec3 c = vec3(0.86, 0.36, 0.60); float a = aa(max(e - 1.0, max(-13.0 - o, o + 4.0))) * step(0.02, t) * step(t, 1.01);
    float d = max(max(x, half_), max((u_red - t) * H + 0.6, (t - 1.02) * H)), z = aa(d); c = mix(c, mix(vec3(1.0, 0.110, 0.060), vec3(1.0, 0.36, 0.20), sat((o - 14.0) / 9.0)), z); a = max(a, z); float w = 0.5 * exp(-max(d, 0.0) / 5.0) * (1.0 - a) * step(u_red - 0.02, t); c = mix(c, vec3(1.0, 0.05, 0.12), step(a, 0.0)); a = max(a, w);
    d = max(max(x, half_), max((t - u_red) * H + 0.6, (u_red - 0.5 / u_n - t) * H)); z = aa(d); c = mix(c, mix(vec3(1.0, 0.780, 0.030), vec3(1.0, 0.92, 0.35), sat((o - 14.0) / 9.0)), z); a = max(a, z); out4(c, a * smoothstep(0.75, 0.95, u_rev));
}`;
/* a small gauge: six pieces of glass, lit up to the level. u_a: x at its head, how it leans, its width; u_y: head and foot. Under 0: not known, none lit */
const LEVEL = HEAD + `uniform float u_fill;
uniform vec3 u_a;
uniform vec2 u_y;
void main() {
    ${P}    float H = u_y.y - u_y.x, t = (u_y.y - p.y) / H, x = p.x - u_a.x - u_a.y * (p.y - u_y.x), i = floor(t * 6.0), top = max(ceil(u_fill * 6.0 - 0.01) - 1.0, 0.0);
    float d = max(max(u_y.x - p.y, p.y - u_y.y), max(-x, x - u_a.z) * 0.86), g = 1.0 - abs(fract(t * 6.0 + 0.5) - 0.5) * H / 6.0;
    vec3 c = mix(vec3(0.25, 0.20, 0.24), vec3(0.52, 0.47, 0.51), t); if (u_fill >= 0.0 && t <= u_fill) c = i == top ? vec3(1.0, 0.330, 0.690) : vec3(0.985, 0.900, 0.950);
    c += 0.22 * sat(1.0 - x / 5.0); out4(min(c, vec3(1.0)), aa(max(d, g)) * smoothstep(0.7, 0.9, u_rev));
}`;
const BOX = HEAD + `void main() {
    ${P}    float x = p.x + 0.30 * (p.y - 368.0) - 1621.0; vec2 q = abs(vec2(x * 0.96, p.y - 368.0)) - vec2(28.0, 17.0) + 3.0; float d = abs(length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - 3.0) - 1.3, a = aa(d);
    out4(vec3(1.0, 0.30, 0.68), max(a, 0.35 * exp(-max(d, 0.0) / 4.0)) * smoothstep(0.7, 0.9, u_rev));
}`;
/* round the map: it ends at the glass's own slanted edges and goes darker towards them, where speed, gear, fuel and oil stand on it */
const MASK = HEAD + EDGE + `uniform float u_none;
uniform float u_foot;
void main() {
    ${P}    float e = min(li(p), ri(p));
    float v = smoothstep(4.0, 26.0, e) * mix(0.30, 1.0, smoothstep(150.0, 400.0, e)) * smoothstep(118.0, 142.0, p.y) * smoothstep(u_foot + 2.0, u_foot - 34.0, p.y);
    out4(vec3(0.0), max(1.0 - v, u_none) * smoothstep(0.0, 0.3, u_rev));
}`;
/* the pieces of light and her reflection: art_anya_light.js, a byte a pixel. u_pulse: breath, glow, energy (anya_controller.js) */
const TEX = `uniform sampler2D u_tex;
uniform vec4 u_src;
uniform vec4 u_src2;
`;
/* behind her: soft pink, as strong as the glow */
/* and in the same layer, over the whole background, while the revs fall (1.31.0): pink sparkles. u_ease: anya_controller.js. Two nets of small four-pointed stars, each with its own
 * moment, drifting up a little; no picture is read, and nothing is worked out while there are none */
const AURA = { x: 100, y: 60, w: 1720, h: 566 };
const AURA_FS = HEAD + `uniform vec3 u_pulse;
uniform float u_page;
uniform float u_time;
uniform float u_ease;
float rnd(vec2 i) { return fract(sin(dot(i, vec2(12.9898, 78.233))) * 43758.5453); }
float star(vec2 q, float size, float seed) {
    vec2 z = q / size, i = mod(floor(z), 251.0), f = fract(z); float r = rnd(i + seed), w = rnd(i + seed + 41.0), s = 0.5 + 0.5 * sin(u_time * (2.4 + 2.2 * w) + 6.283 * r), l = smoothstep(1.02 - 0.72 * u_ease, 1.10 - 0.72 * u_ease, w) * (0.25 + 0.75 * s * s);
    vec2 c = abs(f - vec2(0.25 + 0.5 * rnd(i + seed + 7.0), 0.25 + 0.5 * rnd(i + seed + 3.0))) * size;
    return l * (1.3 * exp(-(c.x * 0.17 + c.y * 0.85)) + 1.3 * exp(-(c.y * 0.17 + c.x * 0.85)) + 0.9 * exp(-dot(c, c) / 40.0) + 0.35 * exp(-dot(c, c) / 220.0));
}
void main() {
    if (u_page <= 0.0) { gl_FragColor = vec4(0.0); return; }
    ${P}    vec2 q = p - vec2(980.0, 330.0); float g = u_pulse.y, m = 0.0, w = 0.0;
    if (abs(p.x - 960.0) < 400.0) { m = 0.62 * g * g * exp(-length(q / vec2(1.35, 1.0)) / (120.0 + 130.0 * g)) + 0.42 * g * exp(-(626.0 - p.y) / (46.0 + 60.0 * g)); m *= smoothstep(400.0, 250.0, abs(p.x - 960.0)) * smoothstep(60.0, 150.0, p.y); }
    m = min(m, 1.0);
    if (u_ease >= 0.01) {
        q = vec2(p.x, p.y + u_time * 14.0); float a = star(q, 78.0, 0.0) + 0.8 * star(q + vec2(31.0, u_time * 9.0), 47.0, 90.0);
        w = sat(1.4 * a - 0.8); a = sat(a) * smoothstep(62.0, 110.0, p.y) * smoothstep(622.0, 570.0, p.y) * smoothstep(100.0, 190.0, p.x) * smoothstep(1820.0, 1730.0, p.x) * sat(u_ease * 2.5); m = a + m * (1.0 - a);
    }
    out4(mix(vec3(1.0, 0.110, 0.580), vec3(1.0, 0.880, 0.960), w), m * u_page);
}`;
/* the owner's spark, rising behind her: more of them and brighter with the energy, never faster, so nothing jumps */
const SPARKS = { x: 590, y: 70, w: 760, h: 550 };
const SPARKS_FS = HEAD + TEX + `uniform float u_time;
uniform vec3 u_pulse;
uniform float u_page;
float rnd(vec2 i) { return fract(sin(dot(i, vec2(12.9898, 78.233))) * 43758.5453); }
void main() {
    float e = u_pulse.z; if (u_page <= 0.0 || e < 0.01) { gl_FragColor = vec4(0.0); return; }
    ${P}    vec2 z = vec2(p.x + 9.0 * sin(p.y * 0.017 + u_time * 0.7), p.y + u_time * 46.0) / 84.0, i = mod(floor(z), 289.0), f = fract(z); float r = rnd(i), s = 0.16 + 0.20 * rnd(i + 5.0);
    vec2 c = vec2(0.2 + 0.6 * rnd(i + 7.0), 0.2 + 0.6 * rnd(i + 3.0)), v = (f - c) / s + 0.5; if (v.x < 0.0 || v.y < 0.0 || v.x > 1.0 || v.y > 1.0) { gl_FragColor = vec4(0.0); return; }
    float a = texture2D(u_tex, u_src.xy + v * u_src.zw).r, w = texture2D(u_tex, u_src2.xy + v * u_src2.zw).r, on = smoothstep(r - 0.10, r + 0.10, e * 0.95) * smoothstep(0.0, 0.12, p.y / 550.0 - 0.13) * smoothstep(620.0, 540.0, p.y) * smoothstep(380.0, 300.0, abs(p.x - 970.0));
    out4(mix(vec3(1.0, 0.125, 0.60), vec3(1.0), w), a * on * e * u_page);
}`;
/* the owner's sweep of light over the glass: once at the start, then a faint one every twelve seconds. Behind her and under the figures */
const SWEEP = { x: 100, y: 119, w: 1720, h: 480 };
const SWEEP_FS = HEAD + EDGE + TEX + `uniform float u_time;
uniform float u_start;
uniform vec3 u_pulse;
uniform float u_page;
void main() {
    float t = u_start > 0.0 ? (u_start - 1.62) / 0.76 : mod(u_time, 12.0) * 0.40, k = u_start > 0.0 ? 1.0 : 0.30 * u_pulse.y; if (u_page <= 0.0 || t <= 0.0 || t >= 1.0) { gl_FragColor = vec4(0.0); return; }
    ${P}    vec2 v = vec2((p.x - mix(-700.0, 1960.0, t * t * (3.0 - 2.0 * t))) / 900.0, (p.y - 110.0) / 500.0); float l = step(p.x, 960.0), in_ = aa(-(l > 0.5 ? lo(p) : ro(p)));
    float a = v.x < 0.0 || v.x > 1.0 ? 0.0 : texture2D(u_tex, u_src.xy + v * u_src.zw).r, w = v.x < 0.0 || v.x > 1.0 ? 0.0 : texture2D(u_tex, u_src2.xy + v * u_src2.zw).r;
    out4(mix(vec3(1.0, 0.24, 0.64), vec3(1.0, 0.80, 0.92), w * 0.7), a * in_ * k * 0.42 * u_page * sat(t * 12.0) * sat((1.0 - t) * 12.0));
}`;
/* her whole face behind the speed (1.22.0), on every page of the BC button; a little fainter beside a page's figures, and away where the phone's map is */
const GHOST = { x: 288, y: 121, w: 420, h: 245 };
const GHOST_FS = HEAD + EDGE + TEX + `uniform float u_page;
uniform float u_none;
uniform vec2 u_at;
void main() {
    ${P}    float g = texture2D(u_tex, u_src.xy + v_uv * u_src.zw).r, a = sat(li(p) * 0.05) * sat((365.0 - p.y) * 0.5) * smoothstep(704.0, 646.0, p.x) * smoothstep(289.0, 345.0, p.x) * smoothstep(120.0, 146.0, p.y);
    vec3 c = mix(vec3(0.250, 0.030, 0.150), mix(vec3(0.720, 0.200, 0.440), vec3(0.960, 0.640, 0.800), g), g); out4(c * g, a * mix(0.62, u_at.x, u_page) * mix(1.0, u_none, u_at.y) * smoothstep(0.5, 1.0, u_rev) * sat(g * 6.0));
}`;

/* ---- the start (1.22.0, the owner's order), only standing in P: 0.0 streaks of light from both sides   0.7 the glass's lines draw themselves outwards, rings run out as OVERDRIVE's
 * 1.5 she comes out of the pink light   2.5 the gauges open, both rails run up to full and back once (scene.js _intro), figures and gear say what the car says all the time
 * 4.3 standby, the movement begins. BMW's lamps at the foot, its gear window and its sign stay free from the first moment on. No name, no title. Nothing flashes ---- */
const GAUGES = 2.5, END = 3.5, H = 720;
const START_FS = (bench) => HEAD + EDGE + MS.WINDOW + MS.COVER.replace('uniform float u_bottom;', 'uniform float u_bottom;\nuniform float u_start;') + `float on(float a, float b) { return smoothstep(a, b, u_start); }
float hex(vec2 q) { q = abs(q); return max(q.y, q.x * 0.866 + q.y * 0.5); }
float path3(vec2 p, vec2 a, vec2 b, vec2 c_) { return min(seg(p, a, b), seg(p, b, c_)); }
void main() {
    float t = u_start; if (t <= 0.0 || t >= ${f1(END)}) { gl_FragColor = vec4(0.0); return; }
    ${P}    float back = 1.0 - on(2.5, 2.8), out_ = 1.0 - on(2.95, 3.48), free = cover(p, 1.0, u_sign) * gearFree(p); if (free <= 0.0) { gl_FragColor = vec4(0.0); return; }
    // the place in the picture: the car's three parts (CAR)
    vec2 d = ${bench ? 'p' : `vec2(p.x < 585.0 ? (p.x - ${CAR.L[1].toFixed(2)}) / ${CAR.L[0]} : p.x < 1353.6 ? (p.x - ${CAR.C[1].toFixed(2)}) / ${CAR.C[0]} : (p.x - ${CAR.R[1].toFixed(2)}) / ${CAR.R[0]}, (p.y - ${CAR.L[3].toFixed(2)}) / ${CAR.L[2]})`}, q = vec2(p.x - 960.0, d.y - 372.0); vec3 c = vec3(0.0);
    // the streaks
    if (t < 1.3) { float x = 1100.0 * (1.0 - on(0.0, 0.75)); for (int i = 0; i < 7; i++) {
        float f = float(i) - 3.0, e = abs(q.y - f * (46.0 - 40.0 * on(0.5, 1.0))), l = abs(q.x) - x - abs(f) * 60.0 * (1.0 - on(0.4, 0.95)), a = step(0.0, l) * exp(-max(l, 0.0) / 420.0) * on(0.03, 0.12) * (1.0 - on(0.85, 1.25));
        c += (i == 3 ? PALE : PINK) * a * (sat(2.6 - e) + 0.35 * exp(-e / 9.0));
    } }
    // the light she comes out of, and the rings
    c += PINK * on(0.75, 1.5) * (1.0 - on(1.9, 2.7)) * 0.80 * exp(-length(q / vec2(1.25, 1.0)) / (70.0 + 170.0 * on(0.9, 1.9))) + PALE * 0.75 * on(0.75, 1.15) * (1.0 - on(1.2, 1.9)) * exp(-length(q) / 46.0);
    if (t > 0.95 && t < 2.3) { float h = hex(q); for (int i = 0; i < 3; i++) { float u = (t - 0.95 - 0.20 * float(i)) / 0.90; if (u > 0.0 && u < 1.0) { float r = abs(h - 50.0 - 900.0 * u * u); c += PINK * (1.0 - u) * 0.8 * (sat(3.0 + 5.0 * u - r) + 0.35 * exp(-r / 16.0)); } } }
    // the lines, from the middle outwards
    float ax = abs(d.x - 960.0), far = 1000.0 * on(0.65, 1.6), y = d.y;
    if (far > 0.0 && ax < far + 60.0) {
        float l = step(d.x, 960.0), o = l > 0.5 ? lo(d) : ro(d), i = l > 0.5 ? li(d) : ri(d), mx = l > 0.5 ? d.x : 1920.0 - d.x, n = max(min(abs(o), abs(i) + 1.0), max(119.0 - y, y - 598.0));
        n = min(n, path3(vec2(mx, y), vec2(264.0, 119.0), vec2(585.0, 119.0), vec2(609.0, 105.0))); n = min(n, min(seg(vec2(mx, y), vec2(280.0, 598.0), vec2(576.0, 598.0)), path3(vec2(mx, y), vec2(576.0, 598.0), vec2(622.0, 626.0), vec2(961.0, 626.0))));
        n = min(n, min(path3(vec2(mx, y), vec2(98.0, 94.0), vec2(182.0, 58.0), vec2(345.0, 45.0)), path3(vec2(mx, y), vec2(345.0, 45.0), vec2(735.0, 45.0), vec2(757.0, 57.0)))); n = min(n, min(seg(vec2(mx, y), vec2(757.0, 57.0), vec2(961.0, 57.0)), path3(vec2(mx, y), vec2(961.0, 685.0), vec2(56.0, 685.0), vec2(59.0, 660.0))));
        float k = sat((far - ax) / 24.0) * on(0.72, 0.82), w = exp(-abs(far - ax) / 46.0) * (1.0 - on(1.4, 1.62)); c += out_ * k * ((PINK * 0.62 * exp(-max(n - 1.8, 0.0) / 3.6) + PINK * 0.24 * exp(-n / 13.0)) * (0.85 + 1.2 * w) + mix(PINK, PALE, 0.9) * aa(n - 1.9) * 0.9);
    }
    c = min(c, vec3(1.0)) * gearDim(p); float a = max(back, max(c.r, max(c.g, c.b))); out4(c / max(a, 0.004), a * free);
}`;
const START = { GAUGES: GAUGES, END: END, H: H, FS: START_FS(false), FIGURE: [1500, 2400], build: (s, fx) => { fx('start', { x: 0, y: 0, w: 1920, h: H }, 9, START_FS(!!s.o.bench), { u_bottom: (s.o.bottom || 652) + 9, u_sign: s.o.sign ? 1 : 0, u_line: [0, 0, 0] }, ['start']); s.L.start.off = true; } };
/* the light round her as she comes and as she goes: her own outline (art_anya_light.js), over the dark of the start and the shutdown and behind her. One rise, one fall */
const OUTLINE = { x: 539, y: 3, w: 952, h: 622 }, OUTLINE_FS = HEAD + TEX + `uniform float u_start;
uniform float u_end;
void main() {        // (there before the gauges, so not: if (u_rev <= 0.0))
    float k = max(smoothstep(1.3, 1.95, u_start) * (1.0 - smoothstep(2.1, 2.9, u_start)), smoothstep(0.70, 1.45, u_end) * (1.0 - smoothstep(1.60, 2.36, u_end))); if (k <= 0.002) { gl_FragColor = vec4(0.0); return; }
    float g = texture2D(u_tex, u_src.xy + v_uv * u_src.zw).r, e = smoothstep(0.03, 0.80, g); vec2 b = min(v_uv, vec2(1.0 - v_uv.x, 1.0)); e *= sat(b.x * 18.0) * sat(v_uv.y * 12.0) * sat((1.0 - v_uv.y) * 7.0);
    out4(mix(vec3(1.0, 0.070, 0.520), vec3(1.0, 0.300, 0.680), e), (0.35 * e + 0.62 * e * e) * (1.0 - 0.72 * smoothstep(0.70, 0.95, g)) * k);        // (inside her little: she fades in her own colours)
}`;

const calm = CT.calm, controller = () => CT.make(), PARKED = ['character', 'ghost', 'sparks', 'aura', 'sweep', 'outline'], STAYS = { is: CT.stays, what: ['character', 'ghost', 'sparks', 'aura', 'sweep'] };        // (STAYS: hers while driving too)

const c3 = (r, g, b) => [r, g, b].map((v) => Math.round(v / 255 * 1000) / 1000);
const WHITE = c3(255, 252, 254), ROSE = c3(255, 128, 196), PALE = c3(250, 226, 240), SKY = c3(255, 62, 164), INK = { sky: SKY, text: WHITE, foot: WHITE, unit: WHITE, temp: WHITE, at: 1745, own: true, card: true };
function speedPart(v, unit) {
    if (v === null || v === undefined) return 0;
    const k = unit === 'mph' ? LEFT.mph : LEFT.kmh, n = k.length - 1; let i = 0; while (i < n - 1 && v > k[i + 1]) i++;
    const f = Math.max(0, Math.min(1, (v - k[i]) / (k[i + 1] - k[i]))); return Math.round((LEFT.y[0] - LEFT.y[i] - (LEFT.y[i + 1] - LEFT.y[i]) * f) / LEFT.h * 10000) / 10000;
}
const revAt = (i, n) => { const f = i / n * 8, a = Math.min(7, Math.floor(f)), q = RIGHT.x; return [q[a] + (q[a + 1] - q[a]) * (f - a), RIGHT.y0 - RIGHT.h * i / n]; };
/* BMW's speed limit sign stands on the range's place: with it the range goes that far left */
const ASIDE = 86, aside = (s) => (!s.o.bench && s.o.sign ? ASIDE : 0), PUMP = (s) => { const g = groupOf('b_pump'); return Math.round(g[1] + (389 - aside(s)) * g[0]); };
function build(s, S, fx, text) {
    const cr = s.cr, red = r3(s.o.redline / s.max), n = s.max / 1000, bench = s.o.bench, sign = !bench && s.o.sign ? 1 : 0; whole = !!bench;
    cr.set(fx('ground', { x: 0, y: 0, w: 1920, h: 720 }, 0, MS.GROUND, { u_bottom: bench ? 720 : (s.o.bottom || 652) + 9, u_sign: sign, u_line: [0, 0, 0] }), s.direct ? { exclusive: 1 } : { exclusive: 1, preload: 1 });
    if (bench) Object.keys(BAKED).forEach((k) => fx(k, BAKED[k].r, 2, PT.LIVE(BAKED[k].fs.replace('    gl_FragColor = vec4(min(c', '    { float e = u_rev * 1.3 - min(abs(p.x - 960.0) / 860.0, 1.0) * 0.45 - 0.55 * sat((690.0 - p.y) / 650.0); c *= u_rev < 0.999 ? sat(e * 8.0) : 1.0; }\n    gl_FragColor = vec4(min(c').replace('gl_FragColor = vec4(min(c, vec3(1.0)), 1.0);', 'c = min(c, vec3(1.0)); gl_FragColor = vec4(c, 1.0);'))));
    else {
        const A = require('./art_anya'), baked = cr.asset({ target: 'panel', format: 'r8', w: A.w, h: A.h, sampling: 'nearest' }), pal = cr.asset({ target: 'panel', w: 512, h: 1, sampling: 'nearest' }), q = A.at.art;
        cr.pixels(pal, null, Buffer.from(A.pal, 'base64')); cr.pixels(baked, null, zlib.inflateSync(Buffer.from(A.px, 'base64')));
        const ref = fx('art', SHEET.art, 2, PT.ART_FS, { u_sign: sign, u_src: [q[0] / A.w, q[1] / A.h, q[2] / A.w, q[3] / A.h] }); cr.bind(ref, 'u_tex', baked); cr.bind(ref, 'u_pal', pal);
    }
    fx('mask', { x: 100, y: 96, w: 1720, h: s.left.y + s.left.h + 1 - 96 }, 1, MASK, { u_foot: Math.round((s.left.y + s.left.h - MR.GROUPS.none[3]) / MR.GROUPS.none[2]) }, ['none'], 'nav');
    try {
        const c = CH.load(s.log, './character_anya');
        if (c) {
            const g = groupOf('aura'), L = require('./art_anya_light'), lit = cr.asset({ target: 'panel', format: 'r8', w: L.w, h: L.h, sampling: 'bilinear' }), src = (k) => { const q = L.at[k]; return [(q[0] + 0.5) / L.w, (q[1] + 0.5) / L.h, (q[2] - 1) / L.w, (q[3] - 1) / L.h]; };
            s.char = new CH.Character(s, c, PT.stand(c, g, c.place, Math.floor(g[3] + FOOT * g[2])), 51, 'empty'); s.later('', lit, () => zlib.inflateSync(Buffer.from(L.px, 'base64')));
            const pulse = (ref) => cr.link(ref, 'u_pulse', s.V.pulse.ref), tex = (ref) => { cr.bind(ref, 'u_tex', lit); return ref; };
            pulse(fx('aura', AURA, 1, AURA_FS, {}, ['page'], 'empty', 30)); cr.link(s.L.aura.ref, 'u_ease', s.V.ease.ref); tex(fx('ghost', GHOST, 2, GHOST_FS, { u_src: src('ghost'), u_at: [0.62, 0] }, ['page', 'none'])); tex(fx('outline', OUTLINE, 10, OUTLINE_FS, { u_src: src('outline') }, ['start', 'end'], 'her'));
            pulse(tex(fx('sparks', SPARKS, 1, SPARKS_FS, { u_src: src('spark'), u_src2: src('spark_w') }, ['page'], 'empty', 30))); pulse(tex(fx('sweep', SWEEP, 2, SWEEP_FS, { u_src: src('sweep'), u_src2: src('sweep_w') }, ['page', 'start'], 'empty', 30)));
        }
    } catch (e) { s.char = null; s.log.warn('the character: ' + (e && e.message || e)); }
    fx('fuel', { x: 326, y: 456, w: 104, h: 126 }, 3, LEVEL, { u_fill: -1, u_a: [331, 0.61, 20], u_y: [461, 577] }); fx('oil', { x: 1505, y: 456, w: 104, h: 126 }, 3, LEVEL, { u_fill: -1, u_a: [1580, -0.575, 21], u_y: [461, 577] });
    fx('marks', { x: 1660, y: 116, w: 176, h: 480 }, 4, MARKS, { u_red: red, u_n: n });
    fx('tach', { x: 1500, y: 112, w: 350, h: 492 }, 3, FILL, { u_side: 1, u_shift: 0, u_red: red }, ['rpm']); cr.link(fx('dash', { x: 94, y: 112, w: 350, h: 492 }, 3, FILL, { u_side: 0, u_shift: 0, u_red: 2 }), 'u_rpm', s.V.spd.ref);
    const w = MR.writing(s, text), put = (nm, font, sample, x0, x1, y, cap, al, wd, col, o) => { const sl = o && o.straight ? 0 : SLANT, e = sl * cap / 2; w.put(nm, font, sample, x0 + e, x1 - e, y, cap, al, wd, col, Object.assign({ slant: sl || 0.0001 }, o)); };
    const cap = (v, f) => Math.round(v * MR.FONT[f].line / MR.FONT[f].cap * 100) / 100, many = (o) => Object.assign({ n: 40, wide: 0.92, own: true, slant: SLANT }, o);
    s.speedUnit = s.d ? s.d.speedUnit : 'km/h';
    { const r = [30, 126, 226, 446], parts = {}; LEFT.y.forEach((y, i) => { parts['s' + i] = [(LEFT.x[i] - r[0]) / 0.98, y - r[1], 'center']; }); s.group('figs', 'mrnum', r, PALE.concat(1), parts, many({ at: 0.55, size: cap(20.5, 'mrnum'), wide: 0.98 })); speeds(s); }
    for (let i = 0; i <= n; i++) { const q = revAt(i, n); put('n' + i, 'mrnum', String(i), q[0] - 17, q[0] + 17, q[1], 27, 'center', 70, i / n >= 0.5 ? ROSE : PALE, { text: String(i), n: 4, wide: 1.0, figure: [i / n, 1 / n], near: true, at: 0.3 + 0.5 * i / n }); cr.link(s.L['n' + i].ref, 'u_rpm', s.V.rpm.ref); }
    put('spd_unit', 'mstext', 'km/h', 280, 348, 97, 18.5, 'center', 110, ROSE, { n: 12, at: 0.8 }); put('rev_unit', 'mstext', '1/min x 1000', 1487, 1657, 95.5, 18.5, 'center', 210, ROSE, { n: 12, at: 0.8, text: '1/min x 1000' });
    put('speed', 'mrnum', '76', 366, 548, 413, 66, 'right', 300, WHITE, { n: 12, at: 0.35 }); put('unit', 'mstext', 'km/h', 466, 530, 463, 18.5, 'right', 100, WHITE, { n: 12, at: 0.45 }); put('gear', 'mrnum', '6', 1441, 1572, 362, 86, 'center', 260, WHITE, { n: 12, at: 0.35 });
    fx('box', { x: 1580, y: 342, w: 82, h: 52 }, 5, BOX); put('box_t', 'mrnum', 'M', 1602, 1640, 368, 20.5, 'center', 60, SKY, { n: 12, at: 0.7 });
    s.group('f_all', 'mrnum', [430, 502, 80, 74], WHITE.concat(1), { f1: [32 / 0.86, 21, 'center'], f0: [20 / 0.86, 58, 'center'] }, many({ at: 0.7, size: cap(17, 'mrnum'), wide: 0.86 })); s._say('f1', '1/2'); s._say('f0', '0');
    s.group('o_all', 'mrnum', [1440, 462, 90, 116], WHITE.concat(1), { o2: [84 / 0.86, 19, 'right'], o1: [80 / 0.86, 59, 'right'], o0: [56 / 0.86, 98, 'right'] }, many({ at: 0.7, size: cap(17, 'mrnum'), wide: 0.86 })); put('ou', 'mstext', '\u00b0C', 1531, 1553, 481, 15.5, 'center', 46, WHITE, { n: 12, at: 0.7 });
    // the bar at the foot
    const as = aside(s); fx('b_pump', { x: 389 - as, y: 634, w: 50, h: 38 }, 3, MR.SIGN_FS, { u_kind: 1, u_page: 1 });
    s.group('b_nums', 'mrnum', [140, 638, 400, 38], WHITE.concat(1), { b_clock: [(8 - as * 0.0) / 0.92, 19, 'left'], b_range: [(392 - as) / 0.92, 19, 'right'] }, many({ at: 0.6, size: cap(23.5, 'mrnum') }));
    s.group('b_units', 'mstext', [218, 638, 390, 42], WHITE.concat(1), { b_half: [22, 21, 'left'], b_far: [324 - as, 21, 'left'] }, many({ at: 0.6, size: cap(19, 'mstext'), wide: 1 }));
    put('b_mode', 'mstext', 'SPORT+', 993, 1089, 657, 17.5, 'center', 230, WHITE, { n: 12, at: 0.6, bold: 0.06 }); if (!bench) CARS.build(s, fx, { cx: 818, cy: 681, k: 0.70 });
    put('b_temp', 'mrnum', '+28.5', 1636, 1745, 657, 23.5, 'right', 170, WHITE, { n: 12, at: 0.6 }); put('b_deg', 'mstext', '\u00b0C', 1755, 1781, 657, 18, 'left', 44, WHITE, { n: 12, at: 0.6 });
    MR.pages(s, S, fx, text, w, INK);
}
function speeds(s) { (s.speedUnit === 'mph' ? LEFT.mph : LEFT.kmh).forEach((v, i) => s._say('s' + i, v)); }
function draw(s, d) {
    if (d.speedUnit !== s.speedUnit) { s.speedUnit = d.speedUnit; speeds(s); }
    s._say('speed', d.speed === null ? '--' : d.speed); s._say('unit', d.speedUnit); s._say('spd_unit', d.speedUnit);
    const g = String(d.gear || '-'), m = /^([MS])(\d)$/.exec(g); s._say('gear', m ? m[2] : g); s._say('box_t', m ? m[1] : ''); s._want('box', !!m); s._want('box_t', !!m);
    const f = d.tempUnit === '\u00b0F', t = f ? [160, 210, 260] : [70, 100, 130], o = d.oilC === null || d.oilC === undefined ? null : f ? d.oilC * 9 / 5 + 32 : d.oilC;
    s._uni('oil', 'u_fill', o === null ? -1 : PT.part(o, t[0] - (t[2] - t[0]) / 4, t[2] + (t[2] - t[0]) / 4)); s._uni('fuel', 'u_fill', PT.part(d.fuel, 0, 1)); t.forEach((c, i) => s._say('o' + i, c)); s._say('ou', d.tempUnit);
    s._uni('ghost', 'u_at', [s.page === 'empty' ? 0.94 : 0.62, s.page === 'nav' ? 1 : 0]);
    MR.drawFoot(s, d); s._uni('start', 'u_line', [0, 0, 0]); MR.drawPages(s, d);
}
module.exports = { START, AFTER: { gone: [3.4, 3.5], slow: 1.8 }, STEADY: true, HER: ['character', 'outline'], calm, controller, PARKED, STAYS, FADES: true, ALBUM_AT: MR.CARD_AT, PUMP, build, draw, fit: MR.fit, place, left, mapPart, speedPart, revAt, inkOf: MR.inkOf, FIT, K, CAR, groupOf, scaleOf, SOFT, FONTS, FONT: MR.FONT, BAKED, SHEET, FACET, LEFT, RIGHT, SIGN, LINE, GEAR, LAMPS, HEAD, FOOT };
