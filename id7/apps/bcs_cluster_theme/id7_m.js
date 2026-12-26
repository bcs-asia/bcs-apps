// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 BCS Automotive Solutions
'use strict';
/*
 * BCS Cluster's ID7 M theme (1.21.0), after the owner's picture ID7-M-Master.png, 1983 x 793 (a reference only: nothing of it is in here or in the app). Everything is written in
 * the picture's own pixels; FIT puts it on the panel at one scale: since 1.31.0 1 to 1, as wide as the panel allows (720 / 793 before), its foot on BMW's own line. The rails' edges are curves fitted to it (EDGE: 0.3 px off on
 * average), the outlines are lines measured on it, the writing stands where its ink stands.
 *
 * Three kinds of things, kept apart:
 *   BAKED   what never moves: ONE ready-made picture (art_id7_m.js, by tools/mroad_bake.py id7_m), as the M themes have it
 *   live    the rails' marks and red zone (they follow the redline as set), both rails' needle (one value, the engine's revs, for both), the two small gauges, the coolant's bar,
 *           every figure and word, and the shelf with the open door
 *   BMW's   headlamp, parking brake, belt and airbag lamps, warnings and check control are not drawn here at all. The cluster draws them; their places at the foot are
 *           open as in M SPORT (GROUND). In the picture they are only in the PC's test (tools/cluster_preview/id7m_fixture.js)
 *
 * A value the car does not give is "--" or not there, its gauge dark. No signal of the turbo's pressure is known, nor of the average speed: the first is "--", in the second's
 * place stands the average consumption, which the car does give.
 * The words: English or Chinese (WORDS), by the car's own language or as set.
 */
const zlib = require('zlib');
const S = require('./shaders'), MS = require('./msport'), SF = require('./shiftfx');
const SIGN = MS.SIGN, LAMPS = MS.LAMPS, GEAR = MS.GEAR, LINE = MS.LINE;
const W = 1983, H = 793, K = 1, FIT = { k: K, x: (1920 - W * K) / 2, y: 2 }, SOFT = 0.9, FOOT = 22;       // (FOOT: the line at the foot, so much lower still: where BMW's own stood)
let whole = false;             // the PC's test picture (o.bench): 1983 x 793, pixel for pixel
const r3 = (v) => Math.round(v * 1000) / 1000, f1 = (v) => { const s = String(Math.round(v * 10000) / 10000); return /[.]/.test(s) ? s : s + '.0'; };
const kx = () => (whole ? { k: 1, x: 0, y: 0 } : FIT);
/* a layer on whole pixels of the panel; u: its rect back in the picture's, so nothing shifts */
function place(name, r) {
    if (name === 'ground') return Object.assign({ u: [r.x, r.y, r.w, r.h] }, r);
    if (name === 'art') return Object.assign({ u: [(r.x - FIT.x) / K, (r.y - FIT.y) / K, r.w / K, r.h / K].map(r3) }, r);
    const q = Object.assign({}, kx()); if (!whole && /^b_/.test(name)) q.y += FOOT; const x = Math.floor(r.x * q.k + q.x + 0.01), y = Math.floor(r.y * q.k + q.y + 0.01), w = Math.ceil((r.x + r.w) * q.k + q.x - 0.01) - x, h = Math.ceil((r.y + r.h) * q.k + q.y - 0.01) - y;
    return { x: x, y: y, w: w, h: h, u: [(x - q.x) / q.k, (y - q.y) / q.k, w / q.k, h / q.k].map(r3) };
}
const scaleOf = () => kx().k;
const panel = (r) => { const x = Math.round(r.x * K + FIT.x), y = Math.round(r.y * K + FIT.y); return { x: x, y: y, w: Math.round((r.x + r.w) * K + FIT.x) - x, h: Math.round((r.y + r.h) * K + FIT.y) - y }; };
const SHEET = { art: { x: 138, y: 90, w: 1654, h: 482 } };
/* the right side's box, where the BC button's pages are; the phone's map in it */
const POD = { x: 1452, y: 142, w: 344, h: 416 }, left = () => panel(POD);

/* ---------- the rails ---------- */
/* x = a + b t + c sqrt(t^2 + r^2) + d t^2 / 1000 + e t^3 / 100000, t = y - y0. The left rail; the right one is its mirror about AXIS / 2 */
const EDGE = {
    oL: [510.6701, -0.1741, 0.5661, 319.207, 57.788, 0.2829, -0.0152], oR: [516.381, -0.1699, 0.587, 320.5864, 56.8149, 0.1542, -0.0061],
    thin: [520.671, -0.1809, 0.6496, 320.1625, 59.0724, -0.1337, 0.0469], inn: [593.8545, -0.1146, 0.4432, 325.8806, 52.6482, 0.1732, -0.0412],
};
const AXIS = 1983.4;
const edge = (n, y) => { const e = EDGE[n], t = y - e[3]; return e[0] + e[1] * t + e[2] * Math.sqrt(t * t + e[4] * e[4]) + e[5] * t * t / 1e3 + e[6] * t * t * t / 1e5; };
/* the scale: 0 at the foot, 1 at the head. It is not even in the picture; where it ends at 8 every mark stands within a pixel of the picture's */
const Y = [584.354, -376.391, -326.825, 180.065, 207.664, -147.036], yAt = (t) => Y.reduceRight((a, c) => a * t + c, 0);
/* where the needle's middle says a value, back to the value (the PC's test picture) */
const atY = (y) => { let a = 0, b = 1; for (let i = 0; i < 40; i++) { const m = (a + b) / 2; if (yAt(m) > y) a = m; else b = m; } return (a + b) / 2; };
const MARKS = [584.8, 532.4, 474.4, 410.4, 345, 283.2, 225.8, 171, 122];                              // (the marks themselves, 0 to 8)
const along = (k, v) => { const i = Math.max(0, Math.min(k.length - 2, Math.floor(v))); return k[i] + (k[i + 1] - k[i]) * (v - i); };
const LONG = [11, 25, 33, 24, 21], SHORT = [10, 17, 17, 12.5];                                        // how far the marks of 0 2 4 6 8, and of 1 3 5 7, stand out
const ZONE = 550;                                                                                    // yellow so many rpm before the redline
const FIG = { y: [582.5, 471.7, 343.7, 222.1, 119.0], L: [715.9, 683.4, 661.2, 692.4, 738.2], R: [1267.8, 1301.5, 1324.0, 1293.9, 1246.1] };

const HEAD = `precision highp float;
varying vec2 v_uv;
uniform vec4 u_rect;
uniform float u_live;
uniform float u_rev;
float sat(float v) { return clamp(v, 0.0, 1.0); }
float aa(float d) { return sat(0.5 - d * 0.88); }
void ov(inout vec3 c, inout float a, vec3 k, float m) { m = sat(m); c = mix(c, k * m, 1.0) * 1.0 + c * (1.0 - m) - c * 0.0; a = m + a * (1.0 - m); }
float seg(vec2 p, vec2 a, vec2 b) { p -= a; b -= a; return length(p - b * sat(dot(p, b) / dot(b, b))); }
float hp(vec2 p, vec2 a, vec2 b) { vec2 e = normalize(b - a); return dot(p - a, vec2(e.y, -e.x)); }
/* how far right of a rail's edge */
float ed(vec2 p, vec4 k, vec3 q) { float t = p.y - k.w, s = sqrt(t * t + q.x * q.x), x = k.x + k.y * t + k.z * s + (q.y + q.z * t * 0.01) * t * t * 0.001, m = k.y + k.z * t / s + 0.002 * q.y * t; return (p.x - x) / sqrt(1.0 + m * m); }
void out4(vec3 c, float a) { gl_FragColor = vec4(c, a) * u_live; }
`.replace('c = mix(c, k * m, 1.0) * 1.0 + c * (1.0 - m) - c * 0.0;', 'c = k * m + c * (1.0 - m);');      // (c is premultiplied all through)
const P = 'vec2 p = u_rect.xy + v_uv * u_rect.zw; vec3 c = vec3(0.0); float a = 0.0;\n';
const at = (n) => { const e = EDGE[n]; return 'ed(p, vec4(' + e.slice(0, 4).map(f1).join(', ') + '), vec3(' + e.slice(4).map(f1).join(', ') + '))'; };
const FLIP = `if (u_side > 0.5) p.x = ${f1(AXIS)} - p.x;\n`;
const vec = (q) => 'vec2(' + f1(q[0]) + ', ' + f1(q[1]) + ')';
const min = (l) => (l.length === 1 ? l[0] : 'min(' + min(l.slice(0, l.length >> 1)) + ', ' + min(l.slice(l.length >> 1)) + ')');
const line = (q) => min(q.slice(1).map((b, i) => `seg(p, ${vec(q[i])}, ${vec(b)})`));
/* a smooth curve through points, as short lines */
function curve(q, n) {
    const o = [], g = (i) => q[Math.max(0, Math.min(q.length - 1, i))];
    for (let i = 0; i < q.length - 1; i++) for (let j = 0; j < (n || 4); j++) { const t = j / (n || 4), a = g(i - 1), b = g(i), c = g(i + 1), d = g(i + 2); o.push([0, 1].map((k) => 0.5 * (2 * b[k] + (c[k] - a[k]) * t + (2 * a[k] - 5 * b[k] + 4 * c[k] - d[k]) * t * t + (3 * b[k] - a[k] - 3 * c[k] + d[k]) * t * t * t))); }
    return o.concat([q[q.length - 1]]);
}
/* a shape by its corners, clockwise */
const poly = (q) => q.map((c, i) => `hp(p, ${vec(c)}, ${vec(q[(i + 1) % q.length])})`).reduce((a, b) => 'max(' + a + ', ' + b + ')');
const put = (k, d) => `ov(c, a, ${k}, aa(${d}));\n`;
const grey = (v) => 'vec3(' + f1(v) + ')';
/* brightness along y: [[y, v], ...] */
const ramp = (v, k) => k.slice(1).reduce((s, q, i) => `mix(${s}, ${f1(q[1])}, sat((${v} - ${f1(k[i][0])}) / ${f1(q[0] - k[i][0])}))`, f1(k[0][1]));

/* BAKED. A rail's dark band with the thin line at both its edges, and the glow at its very foot */
const BAND = HEAD + `uniform float u_side;
void main() {
    ${P}    ${FLIP}    float dT = ${at('thin')}, dI = ${at('inn')}, y = p.y;
    float w = mix(sat(1.0 - abs(dT) / 30.0), sat(1.0 - abs(dI) / 26.0), step(-dI, dT)), low = sat((y - 130.0) / 130.0) * sat((600.0 - y) / 90.0);
    ov(c, a, vec3((0.030 + 0.026 * low + 0.040 * w * low) * sat((y - 124.0) / 30.0)), aa(max(max(-dT, dI), max(127.0 - y, y - 588.0))));
    ov(c, a, vec3(${ramp('y', [[187, 0.36], [220, 0.52], [258, 0.70], [300, 0.86], [370, 0.88], [395, 0.74], [440, 0.64], [470, 0.55], [560, 0.75]])}) , aa(max(abs(dT) - 0.85, max(130.0 - y, y - 583.0))));
    ov(c, a, vec3(${ramp('y', [[127, 0.22], [160, 0.36], [205, 0.62], [250, 0.88], [300, 1], [390, 0.97], [430, 0.82], [452, 0.62], [500, 0.42], [545, 0.30], [588, 0.12], [598, 0.05]])}), aa(max(abs(dI) - 1.0, max(127.0 - y, y - 598.0))));
    ov(c, a, vec3(0.40, 0.0, 0.0) * sat(1.0 - (p.x - 652.0) / 42.0) + vec3(0.03), aa(max(max(-dT - 1.0, dI), max(588.6 - y, y - 596.0))));
    ov(c, a, vec3(0.40, 0.33, 0.33) * sat((697.0 - p.x) / 40.0), aa(max(abs(y - 597.8) - 0.9, max(655.0 - p.x, p.x - 697.0))));
    out4(c, a);
}`;
/* the outer white line with its marks cut into it, and the red zone. u_t: two marks each, [y, how far it stands out] */
const RAIL = HEAD + `uniform float u_side;
uniform vec4 u_t[6];
uniform float u_red;
uniform float u_yel;
uniform float u_shift;
void main() {
    ${P}    ${FLIP}    float dL = ${at('oL')}, dR = ${at('oR')}, y = p.y, ty = -1000.0, len = 0.0, near = 1000.0;
    for (int i = 0; i < 6; i++) { vec4 q = u_t[i]; float e = abs(y - q.x), g = abs(y - q.z); if (e < near) { near = e; ty = q.x; len = q.y; } if (g < near) { near = g; ty = q.z; len = q.w; } }
    // the zone: yellow for the last 550 rpm, red from the redline on
    float z = max(max(-dR + 5.2, dR - 10.9), max(127.4 - y, y - u_yel)); vec3 k = mix(vec3(0.985, 0.725, 0.0), mix(vec3(0.955, 0.0, 0.035), vec3(1.0, 0.25, 0.20), u_shift), aa(y - u_red)); ov(c, a, vec3(0.0), aa(max(z - 3.0, 0.6 - dR)));  ov(c, a, k, aa(z));
    // the white line, drawn out at the head and round at the foot
    float body = max(max(-dL, dR), max(120.5 - y, y - 586.0));
    vec3 white = vec3(mix(mix(0.56, 1.0, sat((dL - 1.2) / 3.4)), 1.0, sat((y - 175.0) / 60.0)) * mix(1.0, mix(0.70, 1.0, sat(dL / 3.0)), sat((y - 480.0) / 80.0)) * mix(0.62, 1.0, sat((y - 119.0) / 26.0)));
    ov(c, a, white, aa(body));
    if (y < 125.0) { float d = min(min(seg(p, vec2(679.5, 119.0), vec2(686.0, 112.0)), seg(p, vec2(686.0, 112.0), vec2(693.0, 107.2))), min(seg(p, vec2(693.0, 107.2), vec2(702.0, 104.0)), seg(p, vec2(702.0, 104.0), vec2(719.0, 100.8)))); ov(c, a, vec3(mix(0.62, 0.14, sat((p.x - 680.0) / 38.0))), aa(d - mix(2.7, 0.5, sat((p.x - 680.0) / 36.0)))); }
    if (y > 583.0) { float d = min(seg(p, vec2(636.8, 585.0), vec2(641.0, 591.4)), min(seg(p, vec2(641.0, 591.4), vec2(646.8, 596.6)), seg(p, vec2(646.8, 596.6), vec2(655.6, 598.6)))); ov(c, a, vec3(0.90, 0.88, 0.88) * mix(1.0, 0.62, sat((p.x - 636.0) / 20.0)), aa(d - mix(3.0, 1.0, sat((p.x - 637.0) / 18.0)))); }
    // the nearest mark: a pointed loop out of the line, slit from outside, dark round it
    float u = dR * 1.0 + 0.0, v = y - ty; if (abs(v) < 12.0) {
        float cs = 1.0; { float t = ty - ${f1(EDGE.oR[3])}, m = ${f1(EDGE.oR[1])} + ${f1(EDGE.oR[2])} * t / sqrt(t * t + ${f1(EDGE.oR[4] * EDGE.oR[4])}); cs = sqrt(1.0 + m * m); u = dR * cs + m * v; }
        float hh = mix(4.5, 2.1, sat((u + 2.0) / len)), e = sat((u - len + 3.5) / 3.5), out_ = max(abs(v) - hh * sqrt(1.0 - e * e * 0.96), u - len), in_ = step(-1.0, dL);
        float slit = max(abs(v) - mix(1.7, 0.35, sat((u + 9.0) / (0.60 * len + 9.0))), u - 0.60 * len);
        ov(c, a, vec3(0.0), aa(max(max(out_ - 2.8, 0.8 - dR), (130.0 - ty) - 1000.0 * step(125.0, ty) - 1000.0 * step(ty, y))));
        ov(c, a, vec3(mix(0.80, 1.0, sat((y - 122.0) / 40.0))), aa(max(out_, -3.0 - u)) * in_);
        ov(c, a, vec3(0.0), aa(max(slit, -dL - 3.0)));
    }
    float e = u_rev * 1.25 - (590.0 - y) / 480.0; out4(c * sat(e * 9.0), a * sat(e * 9.0));
}`;
const RAIL_AT = { L: { x: 534, y: 96, w: 190, h: 506 }, R: { x: 1258, y: 96, w: 192, h: 506 } };
/* the revs on a rail: the red bar, the pale box down to 0 and the red grid that fades upwards. Both rails follow the one value */
const NEEDLE = HEAD + `uniform float u_side;
uniform float u_rpm;
uniform float u_shift;
void main() {
    if (u_rpm < 0.012) { gl_FragColor = vec4(0.0); return; }
    ${P}    ${FLIP}    float t = u_rpm, at_ = ${Y.slice(1).reduceRight((s, c) => '(' + f1(c) + ' + t * ' + s + ')', '0.0').replace(/^/, f1(Y[0]) + ' + t * ')}, y = p.y;
    if (y < at_ - 84.0 || y > 590.0) { gl_FragColor = vec4(0.0); return; }
    float dT = ${at('thin')}, dI = ${at('inn')}, in_ = max(-dT, dI), wide = sat(dT / max(dT - dI, 1.0)), top = at_ - 6.4 + 2.6 * wide, low = at_ + 4.7;
    // the grid, brightest at the outer line and just over the bar
    float f = sat((y - at_ + 72.0) / 64.0), g = f * sat(1.25 - 1.15 * wide), up = max(in_, y - top);
    ov(c, a, vec3(0.62, 0.02, 0.03), aa(up) * (0.10 * f + 0.34 * f * g) * mix(1.0, 1.5, u_shift));
    vec2 q = vec2(p.x - 612.4, y - 484.2) / 4.22, w = abs(fract(q + 0.5) - 0.5) * 4.22, n = floor(q + 0.5), b = mod(n, 2.0);
    ov(c, a, mix(vec3(0.78, 0.03, 0.05), vec3(1.0, 0.24, 0.20), g * u_shift), aa(up) * sat(1.75 - length(w)) * mix(0.26, 1.0, (1.0 - b.x) * 0.5 + (1.0 - b.y) * 0.5) * sat(g * 1.35 - 0.10));
    ov(c, a, vec3(0.85, 0.30, 0.30), aa(max(abs(dT) - 0.9, y - top)) * f * 0.75); ov(c, a, vec3(0.60, 0.22, 0.24), aa(max(abs(dI) - 0.9, y - top)) * f * 0.55);
    // the box
    float box = max(in_, max(low + 1.7 - y, y - 587.6));
    ov(c, a, vec3(0.0), aa(max(max(-dT - 1.0, dI - 1.0), max(low - y, y - low - 2.0))));
    ov(c, a, vec3(0.155, 0.155, 0.160), aa(box)); ov(c, a, vec3(0.55), aa(max(box, min(abs(dT - 5.0) - 0.6, abs(dI + 5.0) - 0.6))) * 0.75);
    ov(c, a, mix(vec3(0.94), vec3(1.0, 0.80, 0.80), aa(y - low - 4.0)), aa(max(box, -box - 2.1)));
    // the bar
    ov(c, a, mix(vec3(0.985, 0.015, 0.045), vec3(1.0, 0.20, 0.17), u_shift), aa(max(in_, max(top - y, y - low))));
    float s = smoothstep(0.55, 0.85, u_rev); out4(c * s, a * s);
}`;
/* the shift point (1.36.0, the owner's word: "the 2 gauges in the middle will glow and shine"): each rail lights up from its foot to the needle, the brighter the nearer, light blue, blue, red, arrows running up inside it, its
 * two edges as neon and light round it; from the shift point on (u_to) all of it red, beating with u_flash, and a white shine runs up it again and again (u_shine, shift()). Over the needle's box, under the marks and figures */
const SHINE = HEAD + `uniform float u_side;
uniform float u_rpm;
uniform float u_from;
uniform float u_to;
uniform float u_flash;
uniform float u_shine;
void main() {
    if (u_rpm < u_from) { gl_FragColor = vec4(0.0); return; }
    ${P}    ${FLIP}    float dT = ${at('thin')}, dI = ${at('inn')}, y = p.y, in_ = max(max(-dT, dI), max(122.0 - y, y - 589.0)); if (in_ > 60.0) { gl_FragColor = vec4(0.0); return; }
    float full = step(u_to, u_rpm), lvl = sat((u_rpm - u_from) / max(u_to - u_from, 0.001)), h = sat((589.0 - y) / 467.0), wide = sat(dT / max(dT - dI, 1.0));
    float t = u_rpm, at_ = ${Y.slice(1).reduceRight((s, c) => '(' + f1(c) + ' + t * ' + s + ')', '0.0').replace(/^/, f1(Y[0]) + ' + t * ')}, lit = mix(smoothstep(-5.0, 3.0, y - at_) * smoothstep(0.0, 0.22, lvl) * mix(0.55, 1.0, lvl), 1.0, full), beat = mix(1.0, mix(0.50, 1.0, u_flash), full), run = full * exp(-pow((h - (u_shine * 1.5 - 0.25)) / 0.085, 2.0)), tip = (1.0 - full) * exp(-abs(y - at_) / 13.0) * lvl;
    vec3 k = mix(mix(vec3(0.24, 0.70, 1.0), vec3(0.06, 0.26, 1.0), sat(h * 2.4)), vec3(1.0, 0.04, 0.10), smoothstep(0.42, 0.80, h)); k = mix(k, vec3(1.0, 0.03, 0.05), full);
    // the arrows inside: up in the middle, moving with the revs and with the shine
    float v = fract((y + 30.0 * (0.5 - abs(wide - 0.5)) + 300.0 * lvl + 90.0 * u_shine) / 30.0), bar = smoothstep(0.10, 0.20, v) * smoothstep(0.62, 0.50, v), body = aa(in_);
    float e = min(abs(dT - 1.0), abs(dI + 1.0)) + max(0.0, max(122.0 - y, y - 589.0)), neon = exp(-max(e - 1.4, 0.0) / 3.2), out_ = (1.0 - body) * exp(-max(in_, 0.0) / mix(9.0, 15.0, full)) * sat((60.0 - in_) / 20.0);
    float glow = body * (0.20 + 0.48 * bar + 0.30 * neon) + (1.0 - body) * out_ * mix(0.42, 0.72, full); c = k * glow * beat * lit; a = body * (0.20 + 0.45 * bar) * lit * beat + (1.0 - body) * 0.2 * out_ * lit;
    c += mix(k, vec3(1.0), 0.72) * neon * (0.55 * body + 0.35 * out_) * beat * lit;                       // (the neon edges)
    c += (vec3(1.0, 0.86, 0.80) * (0.55 * body + 0.45 * neon * body) + vec3(1.0, 0.30, 0.22) * out_ * 0.8) * run + mix(k, vec3(1.0), 0.6) * (0.7 * body + 0.35 * out_) * tip;
    c = min(c, vec3(1.0)); vec2 m = min(v_uv, 1.0 - v_uv) * u_rect.zw; float up = smoothstep(0.6, 0.9, u_rev) * smoothstep(0.0, 34.0, min(m.x, m.y)); out4(c * up, max(a, 0.0) * up);
}`;
const SHINE_AT = { L: { x: 480, y: 60, w: 312, h: 582 }, R: { x: 1191, y: 60, w: 313, h: 582 } }, SHINE_MS = 480;
const NEEDLE_AT = { L: { x: 552, y: 100, w: 172, h: 492 }, R: { x: 1258, y: 100, w: 174, h: 492 } };

/* ---------- the two small gauges ---------- */
const PODS = {
    L: curve([[612, 124.6], [555, 128.4], [500, 133.6], [440, 141], [398, 148], [355, 157.6], [328, 168], [300, 185.6], [270, 209], [236, 241], [205, 273], [185, 298], [172.5, 322], [169, 345], [172.5, 367], [185, 397], [210, 444], [235, 489], [256, 521], [275, 543.6], [295, 557.4], [318, 564.8], [345, 567], [545, 567]]),
    R: curve([[1374, 124.6], [1430, 129], [1480, 134], [1530, 141], [1580, 149.6], [1614, 156.6], [1636, 164], [1662, 177.6], [1690, 196.4], [1720, 220.6], [1750, 249], [1780, 279], [1802, 306], [1814.5, 328], [1818, 345], [1814.5, 368], [1802, 397], [1777, 444], [1752, 489], [1731, 521], [1712, 543.6], [1692, 557.4], [1669, 564.8], [1642, 567], [1440, 567]]),
};
const FUEL = {
    outer: curve([[115.5, 440], [106, 454], [98.6, 468], [95.2, 485], [98, 505], [110, 535], [130, 570], [154, 599.6], [178, 617], [203, 626.6], [225, 628.8], [248, 628.8]]),
    white: curve([[118.6, 445], [106.6, 465], [101.6, 483], [103.6, 501], [112, 525], [122, 544], [132, 558.4]]).concat([[146, 554.4], [134.6, 562.4]], curve([[134.6, 562.4], [150, 583], [165, 599.4], [180, 611], [195, 618.6], [209, 622.6]]).slice(1)),
    level: null,
};
const OIL = {
    outer: curve([[1870, 440], [1880, 454], [1888.6, 468], [1892.2, 485], [1889.6, 505], [1878.6, 535], [1859.6, 568], [1836, 597], [1812, 615], [1789, 624.8], [1770, 627.6], [1750, 627.6]]),
    white: curve([[1882.6, 469.4], [1885.8, 483], [1885, 500], [1877.6, 522], [1868, 542], [1859, 557]]).concat([[1847.4, 555.4], [1855.6, 562.4]], curve([[1855.6, 562.4], [1840, 583], [1826, 599.4], [1814, 609.6], [1800, 617], [1787, 621.6]]).slice(1)),
    level: null,
};
/* the line the fill stands on, the left one's: from full down to empty, and on to where it fades; under half as measured, above it as far from the outline. Its left edge as x = levelX(y) */
const LEVEL_LINE = [[133, 455], [126.4, 465], [121.4, 483], [122.8, 501], [130.6, 525], [140.4, 542], [152, 557.6], [165, 575], [180, 591.6], [195, 601.6], [212, 607], [228, 607.8], [243, 607.4], [262, 602], [288, 593.6]];
FUEL.level = curve(LEVEL_LINE);
/* the right one is the left one's mirror about MIRROR / 2. Everything on them leans alike, LEAN up a pixel to the right. Where 0, 1/4 .. 1 stand on the line, as its points' numbers */
const LEAN = 0.27, MIRROR = 1991, QUARTERS = [48, 33.6, 23, 12, 0];
OIL.level = FUEL.level.map((q) => [MIRROR - q[0], q[1] - 0.6]);
/* x of that line's left edge at a height, in a shader: a curve through its upper points and a hollow one below */
const LVL = 'float lvl(float y) { float t = (y - 486.0) * 0.01; return y < 486.0 ? 121.3 + 104.0 * t * t : y < 557.6 ? 121.3 + (59.4 + 0.5 * t) * t * t : 152.0 + 0.70 * (y - 557.6) + 0.000000187 * pow(y - 557.6, 4.8); }\n';
/* BAKED. A gauge as if it were full: LEVEL (live) darkens it down to its value */
const gauge = (G, side, more) => HEAD + LVL + `void main() {
    ${P}    float X = ${side ? f1(MIRROR) + ' - p.x' : 'p.x'}, y = p.y, w = y + ${f1(LEAN)} * X, d = ${line(G.level)}, o = ${line(G.white)}, in_ = sat((X - lvl(y)) * 0.8) * aa(max(y - 607.0, (y - 607.4 + 0.305 * (X - 243.0)) * 0.95)) * step(456.0, y);
    // a little light inside the outline; the pale fill, brightest at its line, with thin cuts across
    ov(c, a, vec3(0.085) * exp(-o / 13.0), step(0.0, X - ${side ? '104.0 - 0.0045 * (y - 486.0) * (y - 486.0) * step(486.0, y)' : '102.0 - 0.0045 * (y - 486.0) * (y - 486.0) * step(486.0, y)'}) * sat((y - 455.0) / 30.0) * exp(-o / 13.0));
    float v = (1.0 - smoothstep(2.0, 62.0, d)) * mix(1.0, 0.42, sat((X - 172.0) / 60.0)) * sat((280.0 - X) / 64.0) * (0.92 + 0.08 * sin(w * 0.55)), cut = abs(fract((w - 11.0) / 17.0) - 0.5) * 17.0;
    ov(c, a, vec3(0.57, 0.56, 0.57) * mix(1.0, 0.72, aa(cut - 0.4)), in_ * v);
    ${put(grey(0.62), line(G.outer) + ' - 0.95')}    ov(c, a, vec3(mix(1.0, 0.0, sat((X - 214.0) / 78.0))), aa(d - mix(1.5, 0.7, sat((X - 200.0) / 86.0))) * sat((300.0 - X) / 60.0));
    ${put(grey(1), 'o - 1.55')}${more}    out4(c, a);
}`;
const RED = 'vec3(0.985, 0.015, 0.05)', ICE = 'vec3(0.06, 0.66, 1.0)';
const FUEL_MORE = put(grey(1), min([line([[118.8, 444.6], [124.4, 449], [129.6, 449]]), line([[129.6, 449], [121.6, 440.8]]), line([[104, 501], [109, 501]]), line([[180, 611], [182.4, 607.8]])]) + ' - 1.5')
    + `    ov(c, a, vec3(0.72), aa(${line([[129.6, 447.6], [150, 445.6]])} - 1.1) * sat((152.0 - p.x) / 20.0));\n    ov(c, a, vec3(0.55, 0.0, 0.0) * sat((284.0 - p.x) / 44.0) * 0.55, aa(${poly([[244, 613.6], [286, 600.6], [286, 610], [249, 623]])}));\n`
    + put(RED, min([line([[213, 623.6], [239.4, 623.6]]), line([[239.4, 623.6], [243.2, 613.4]]), line([[243.2, 613.4], [247, 622.8]])]) + ' - 1.5') + `    ov(c, a, ${RED} * sat((288.0 - p.x) / 26.0), aa(${line([[243.2, 613.4], [286, 599.6]])} - 1.2));\n`;
const OIL_MORE = put(grey(1), min([line([[1884.6, 500.2], [1879.4, 500.2]]), line([[1814, 609.6], [1811.8, 607]])]) + ' - 1.5')
    + `    ov(c, a, vec3(0.62, 0.0, 0.0) * sat((p.x - 1828.0) / 36.0) * 0.55, aa(${poly([[1828, 439.6], [1859, 439.6], [1856, 446], [1828, 445]])}));\n    ov(c, a, ${RED} * sat((p.x - 1826.0) / 22.0), aa(${line([[1828, 445.4], [1861.6, 449]])} - 1.2));\n`
    + put(RED, min([line([[1861.6, 449], [1866, 443.6]]), line([[1866, 443.6], [1880.6, 465.8]])]) + ' - 1.6') + put(RED, poly([[1861.6, 439.4], [1866.6, 439.4], [1861, 445.6], [1857.6, 445.6]]))
    + put(ICE, min([line([[1783.4, 621.8], [1757.4, 622.8]]), line([[1757.4, 622.8], [1753.6, 612.6]]), line([[1753.6, 612.6], [1749.8, 622.4]])]) + ' - 1.4') + `    ov(c, a, ${ICE} * sat((p.x - 1718.0) / 26.0), aa(${line([[1753.6, 612.6], [1720, 600.2]])} - 1.1));\n`;
/* live: dark above the value, and the red mark on it; u_at: where on the fill's line; its third under 0: not known, all dark */
const LEVEL = HEAD + LVL + `uniform float u_side;
uniform vec3 u_at;
void main() {
    ${P}    if (u_side > 0.5) p.x = ${f1(MIRROR)} - p.x;
    float x = lvl(p.y), w = p.y + ${f1(LEAN)} * p.x, at_ = u_at.z < 0.0 ? 700.0 : u_at.y + ${f1(LEAN)} * u_at.x;
    ov(c, a, vec3(0.0), aa(max(w - at_ - 1.0, max(max(x - 3.6 - p.x, p.x - x - mix(78.0, 125.0, step(560.0, p.y))), max(453.0 - p.y, p.y - 611.0)))));
    if (u_at.z > 0.0) { vec2 q = p - u_at.xy; ov(c, a, ${RED}, aa(${poly([[-9.4, -6.6], [39.6, -16.2], [49, -12.4], [-2.4, 3.6]]).replace(/hp\(p,/g, 'hp(q,')})); }
    float s = smoothstep(0.55, 0.85, u_rev); out4(c * s, a * mix(1.0, s, step(0.0, u_at.z)));
}`;
const levelAt = (part) => {
    if (no(part)) return [0, 0, -1];
    const i = along(QUARTERS, Math.max(0, Math.min(1, part)) * 4), n = Math.min(FUEL.level.length - 2, Math.floor(i)), a = FUEL.level[n], b = FUEL.level[n + 1];
    return [a[0] + (b[0] - a[0]) * (i - n), a[1] + (b[1] - a[1]) * (i - n), 1].map((v) => Math.round(v * 10) / 10);
};
const LEVEL_AT = { L: { x: 100, y: 436, w: 192, h: 178 }, R: { x: 1706, y: 436, w: 186, h: 178 } };

/* ---------- signs ---------- */
const PUMP = (x, y) => `{ vec2 o = p - ${vec([x, y])}; vec2 q = abs(o - vec2(6.6, 12.2)) - vec2(5.7, 11.0); float b = length(max(q, 0.0)) + min(max(q.x, q.y), 0.0);
        ov(c, a, vec3(0.82, 0.81, 0.82), aa(max(b, 11.6 - o.y))); ov(c, a, vec3(1.0), aa(abs(b) - 0.95)); ov(c, a, vec3(1.0), aa(max(abs(o.y - 24.2) - 1.1, abs(o.x - 6.6) - 8.3)));
        ov(c, a, vec3(0.96), aa(${line([[14.6, 2.6], [17.6, 5.4], [18.8, 8.6], [18.6, 13.4], [20.4, 17.4], [20.6, 20.4], [19.2, 22.2], [17.4, 21.6], [16.4, 19.2], [16, 15], [14.8, 12.9], [12.6, 12.4]]).replace(/seg\(p,/g, 'seg(o,')} - 0.95)); }\n`;
const wave = (x0, x1, y) => { const o = []; for (let x = x0; x <= x1 + 0.01; x += (x1 - x0) / 20) o.push([x, y - 1.3 * Math.sin((x - 255) / 9.2 * 2 * Math.PI)]); return line(o); };
const THERMO = put(grey(1), min([line([[272.8, 236.6], [272.8, 256]]) + ' - 1.9', `length(p - vec2(272.8, 259.4)) - 4.0`, line([[274, 241.4], [279.8, 241.4]]) + ' - 1.1', line([[274, 246.4], [279.8, 246.4]]) + ' - 1.1', line([[274, 251.4], [279.8, 251.4]]) + ' - 1.1', wave(256.4, 266.4, 260.6) + ' - 1.15', wave(279.4, 291, 260.6) + ' - 1.15', wave(257, 290, 267) + ' - 1.15']));
const TURBO = `{ vec2 o = p - vec2(277.6, 372.8); float r = length(o); ov(c, a, vec3(1.0), aa(min(r - 15.4, min(max(max(-o.x, o.x - 18.0), max(-15.4 - o.y, o.y + 4.8 + max(o.x - 14.0, 0.0) * 0.0)), max(max(-17.2 - o.x, o.x), max(4.6 - o.y, o.y - 15.0)) + 0.0))));
        ov(c, a, vec3(0.0), aa(max(max(-14.8 - o.x, o.x + 9.0), max(7.6 - o.y + 0.0 * o.x, abs(o.y - 10.0) - 2.6)) + 0.4)); ov(c, a, vec3(0.0), aa(r - 12.4)); ov(c, a, vec3(1.0), aa(r - 10.9));
        float g = atan(o.y, o.x) / 6.28318 * 9.0 + 0.25; ov(c, a, vec3(0.0), aa(max(abs(fract(g) - 0.5) * 6.28318 * r / 9.0 - 1.15, max(4.2 - r, r - 10.9)))); }\n`;
const CAN = put(grey(1), min([line([[1857.6, 591], [1853.4, 589.4]]), line([[1853.4, 589.4], [1852.6, 594]]), line([[1852.6, 594], [1860.6, 597]]), line([[1857.6, 591], [1860.6, 592.4]]), line([[1860.6, 592.4], [1860.6, 602]]), line([[1860.6, 602], [1878.8, 602]]), line([[1878.8, 602], [1888.6, 591.6]]), line([[1860.6, 592.8], [1872, 592.8]]), line([[1872, 592.8], [1874.8, 595]]), line([[1874.8, 595], [1886, 590.4]]), line([[1886, 590.4], [1890.6, 590.8]]), line([[1890.6, 590.8], [1892.4, 592.6]]), line([[1869.2, 588], [1869.2, 592]]), line([[1866, 587.6], [1872.6, 587.6]])]) + ' - 1.0') + put(grey(1), line([[1891.2, 597], [1891.2, 599]]) + ' - 1.6');

/* BAKED. The coolant's and the boost's bar with nothing on them; the lines round the two sides */
const bar = (y0, y1, x0, x1) => { const s = 0.86; return poly([[x0, y0], [x1, y0], [x1 + s * (y1 - y0), y1], [x0 + s * (y1 - y0), y1]]); };
const side = (pts, x) => `ov(c, a, vec3(0.185) * sat((${x}) / 70.0), aa(${line(pts)} - 1.05));\n`;
const pod = (pts, x, more) => HEAD + `void main() {\n    ${P}    ${side(pts, x)}${more}    out4(c, a);\n}`;
const BARS = `    { float k = 0.42 + 0.14 * sat(1.0 - abs(p.y - 295.0) / 3.0); ` + put('vec3(k)', bar(292.2, 299, 260, 355.6)) + put('vec3(k)', bar(292.2, 299, 359, 415.8)) + put('vec3(0.96, 0.03, 0.06)', bar(292.2, 299, 417.6, 455)) + put('vec3(0.34)', line([[362.6, 300], [366, 303.6]]) + ' - 0.7')
    + '    k = 0.44 + 0.16 * sat(1.0 - abs(p.y - 414.0) / 3.0); ' + put('vec3(k)', bar(411, 417.6, 263, 358.4)) + put('vec3(k)', bar(411, 417.6, 362, 457.4)) + put('vec3(0.40)', min([line([[271, 420.4], [272.6, 420.4]]), line([[368.6, 420.2], [370, 420.2]])]) + ' - 0.7') + ' }\n';
/* BAKED. The line under the gear, its tips leaning */
const DIVIDER = HEAD + `void main() {
    ${P}    if (p.x > 998.2) p.x = 1996.4 - p.x; p.x -= p.x < 826.6 ? 0.9 : 0.0;
    ${put(grey(0.96), 'max(abs(p.y - 409.2) - 1.0, 827.8 + (p.y - 408.2) * 0.6 - p.x)')}    ${put(grey(1), poly([[774.4, 404.6], [816.6, 404.6], [825, 410.8], [781, 410.8]]))}
    ${put(grey(0.95), poly([[768.4, 404.6], [771.2, 404.6], [777.8, 410.8], [774.6, 410.8]]))}    ${put(grey(0.90), poly([[762.8, 404.6], [765, 404.6], [772.4, 410.8], [769.8, 410.8]]))}    out4(c, a);
}`;
/* BAKED. The owner's emblem (mark_start.js: his own file's letter), three stripes and the metal letter, nothing beside it */
const EMBLEM = { x: 960, y: 101, w: 96, h: 38 };
const EMBLEM_FS = HEAD + `uniform sampler2D u_tex;
void main() {
    ${P}    vec2 e = (p - vec2(1001.0, 106.2)) / vec2(28.7, 27.7); float y = e.y, s = e.x + 0.548 * (e.y - 1.0) + 0.02, hi = exp(-pow((y - 0.33) * 4.6, 2.0));
    float d = (0.5 - texture2D(u_tex, (vec2((p.x - 1001.8) / 33.9, e.y) + 0.15) / vec2(1.726, 1.2945)).r) * 0.24 * 28.4;
    float in_ = max(-y, y - 1.0) * 27.7;
    vec3 blue = mix(vec3(0.05, 0.40, 0.68), vec3(0.52, 0.82, 1.0), hi), navy = mix(vec3(0.03, 0.13, 0.36), vec3(0.50, 0.62, 0.84), hi * 0.95), red = mix(vec3(0.93, 0.13, 0.16), vec3(0.97, 0.70, 0.72), hi);
    blue = mix(blue, vec3(0.42, 0.74, 0.97), exp(-pow((y - 0.55) * 4.0, 2.0)) * 0.55); navy = mix(navy, vec3(0.08, 0.22, 0.50), exp(-pow((y - 0.75) * 4.0, 2.0)) * 0.6);
    float q = s * 28.7 * 0.877;
    ov(c, a, blue, aa(max(in_, max(-29.6 - q, q + 19.8)))); ov(c, a, navy, aa(max(in_, max(-19.8 - q, q + 10.2)))); ov(c, a, red, aa(max(in_, max(-10.2 - q, q + 0.6))));
    vec3 k = mix(vec3(0.47, 0.45, 0.45), vec3(1.0), hi); k = mix(k, vec3(0.84, 0.82, 0.82), exp(-pow((y - 0.62) * 5.0, 2.0)) * 0.85); ov(c, a, k, aa(d));
    out4(c, a);
}`;
const SIGNS = HEAD + `void main() {
    ${P}    ${put(grey(1), poly([[125, 582.6], [132, 588.2], [125, 593.8]]))}    ${PUMP(98.6, 574.4)}    out4(c, a);
}`, CAN_FS = HEAD + `void main() {\n    ${P}    ${CAN}    out4(c, a);\n}`;
const BAKED = {
    podL: { r: { x: 162, y: 118, w: 456, h: 456 }, fs: pod(PODS.L, '610.0 - p.x', THERMO + '    ' + TURBO + BARS) },
    podR: { r: { x: 1368, y: 118, w: 456, h: 456 }, fs: pod(PODS.R, 'p.x - 1376.0', '') },
    bandL: { r: { x: 552, y: 120, w: 184, h: 482 }, fs: BAND, u: { u_side: 0 } },
    bandR: { r: { x: 1246, y: 120, w: 186, h: 482 }, fs: BAND, u: { u_side: 1 } },
    fuel_: { r: { x: 88, y: 436, w: 206, h: 200 }, fs: gauge(FUEL, 0, FUEL_MORE) },
    oil_: { r: { x: 1704, y: 436, w: 194, h: 200 }, fs: gauge(OIL, 1, OIL_MORE) },
    divider: { r: { x: 756, y: 400, w: 486, h: 16 }, fs: DIVIDER },
    signs: { r: { x: 92, y: 568, w: 46, h: 38 }, fs: SIGNS }, can: { r: { x: 1846, y: 582, w: 52, h: 26 }, fs: CAN_FS },
    emblem: { r: EMBLEM, fs: EMBLEM_FS, tex: 'letter' },
};
/* the owner's emblem's letter, for whoever draws BAKED */
const TEX = { letter: () => { const M = require('./mark_start'); return { w: M.w, h: M.h, px: zlib.inflateSync(Buffer.from(M.px, 'base64')) }; } };
const FACET = 256;
SHEET.art = (() => { const l = Object.keys(BAKED).map((k) => panel(BAKED[k].r)), x = Math.min.apply(null, l.map((r) => r.x)) - 2, y = Math.min.apply(null, l.map((r) => r.y)) - 2; return { x: x, y: y, w: Math.ceil((Math.max.apply(null, l.map((r) => r.x + r.w)) + 2 - x) / 4) * 4, h: Math.ceil((Math.max.apply(null, l.map((r) => r.y + r.h)) + 2 - y) / 4) * 4 }; })();
const ART_FS = HEAD + `uniform sampler2D u_tex;
uniform sampler2D u_pal;
uniform vec4 u_src;
void main() {
    float n = floor(texture2D(u_tex, u_src.xy + v_uv * u_src.zw).r * 255.0 + 0.5) + 256.0 * step(960.0, ${f1(SHEET.art.x)} + v_uv.x * ${f1(SHEET.art.w)}); vec3 t = texture2D(u_pal, vec2((n + 0.5) / 512.0, 0.5)).rgb;
    if (u_rev < 0.999) { vec2 p = u_rect.xy + v_uv * u_rect.zw; float x = abs(p.x - 991.0), e = u_rev * 1.25 - (590.0 - p.y) / 480.0; t *= x < 455.0 ? sat(e * 9.0) : smoothstep(0.45, 0.95, u_rev); }
    out4(t, max(t.r, max(t.g, t.b)));
}`;

/* the ground is M SPORT's (1.30.0, the owner: BMW's cluster showed its edges at the foot, which was open from y 646 down): only BMW's belt and airbag lamps, its gear window and its sign are open */
const GROUND = MS.GROUND;
/* the ground's twin for the PC's test picture, which is larger than the panel */
const BLACK = HEAD + 'uniform float u_start;\nvoid main() { out4(vec3(0.0), 1.0); }';

/* live: the coolant's and the boost's level (0 to 1, under 0: not known); from HOT on red */
const HOT = 0.81;
const FILL = HEAD + `uniform vec2 u_fill;
void main() {
    ${P}    float low = step(350.0, p.y), v = mix(u_fill.x, u_fill.y, low), y0 = mix(291.0, 409.8, low), y1 = mix(304.4, 419.8, low), x0 = mix(259.0, 262.6, low), X = p.x - 0.815 * (p.y - y0), e = x0 + 196.0 * v;
    float d = max(max(x0 - X, X - e) * 0.775, max(y0 - p.y, p.y - y1)), t = (X - x0) / 62.0; vec3 k = mix(vec3(0.40, 0.39, 0.39), vec3(0.86, 0.84, 0.85), sat(t)); k = mix(k, vec3(0.96, 0.05, 0.07), step(${f1(HOT)}, v) * (1.0 - low));
    ov(c, a, vec3(0.0), aa(d - 2.4) * step(0.004, v)); ov(c, a, k, aa(d) * step(0.004, v));
    float s = smoothstep(0.6, 1.0, u_rev); out4(c * s, a * s);
}`;
/* live signs, one shader: u_kind 0 the range's pump with its arrow, 1 the three bars beside the gear, 2 the pages' line, 3 the trip's two signs (u_mark 1: the average speed's dial, 0: the consumption's
 * drop) */
const SIGN_FS = HEAD + `uniform float u_kind;
uniform float u_mark;
uniform float u_page;
uniform vec2 u_at;
void main() {
    ${P}    p -= u_at; float show = u_page;
    if (u_kind < 0.5) { ${put(grey(0.96), min([poly([[222.4, 658.2], [228.6, 658.2], [228.6, 664.2], [222.4, 664.2]]), poly([[228, 654.6], [234.8, 661.2], [228, 667.8]])]))} ${PUMP(236.4, 646.2)} }
    else if (u_kind < 1.5) {
        float x = max(p.x - 1106.6, 0.0), d = min(max(347.0 + 0.72 * x - p.y, p.y - 357.6 - 0.50 * x), min(max(363.6 + 0.40 * x - p.y, p.y - 372.6 - 0.28 * x), max(377.6 + 0.24 * x - p.y, p.y - 385.6))); d = max(d * 0.9, max(1080.2 - p.x, p.x - 1124.2));
        ov(c, a, vec3(0.865, 0.845, 0.858), aa(d));
    } else if (u_kind < 2.5) {
        float x = p.x + 0.9 * (p.y - 293.6), d = max(abs(p.y - 293.6) - 1.65, min(max(1460.4 - p.x, x - 1532.6), min(max(1535.0 - x, x - 1733.0), min(max(1735.6 - x, x - 1774.6), max(1776.8 - x, x - 1779.8)))));
        ov(c, a, vec3(mix(mix(0.62, 0.70, sat((p.x - 1460.0) / 270.0)), 0.90, step(1734.0, x))) * mix(0.82, 1.0, sat(1.4 - abs(p.y - 293.6))), aa(d));
    } else {
        float s = ${min([line([[1541, 408.6], [1549, 408.6]]) + ' - 1.7', poly([[1539.4, 408.6], [1545.6, 403.8], [1545.6, 413.4]]), line([[1552.4, 408.6], [1561, 408.6]]) + ' - 1.7', poly([[1560.4, 403.2], [1567, 408.6], [1560.4, 414]])])}; ov(c, a, vec3(0.92), aa(s)); ov(c, a, vec3(0.80), aa(max(abs(p.x - 1571.0) - 0.75, abs(p.y - 409.2) - 7.0)));
        vec2 o = p - vec2(1556.2, 455.0); float r = length(o), g = max(abs(r - 15.4) - 0.95, o.y - 0.70 * abs(o.x) - 1.5 + 0.0); g = max(abs(r - 15.4) - 0.95, o.y - 11.6);
        g = min(g, min(seg(o, vec2(-5.4, -8.8), vec2(0.0, 0.4)) - 0.8, max(abs(o.x) + abs(o.y - 0.9) - 3.0, -10.0))); g = min(g, min(min(seg(o, vec2(-10.4, 11.4), vec2(-8.4, 9.4)), seg(o, vec2(10.4, 11.4), vec2(8.4, 9.4))), min(seg(o, vec2(-15.0, -0.4), vec2(-12.0, -0.4)), seg(o, vec2(15.0, -0.4), vec2(12.0, -0.4)))) - 0.9);
        float h = min(length(o - vec2(0.0, 4.4)) - 7.4, max(abs(o.x) - (o.y + 11.6) * 0.50, max(o.y - 2.0, -11.6 - o.y))); h = max(h, -(length(o - vec2(0.0, 4.4)) - 5.4) - 100.0 * step(o.y, 0.0));
        ov(c, a, vec3(0.94), aa(mix(h, g, u_mark)));
    }
    show *= smoothstep(0.6, 1.0, u_rev); out4(c * show, a * show);
}`;
/* the shelf with what is open, there only while something is: the car from above, the open doors stand out; u_door front right, front left, rear right, rear left; u_lid bonnet, boot */
const SHELF_AT = { x: 746, y: 540, w: 508, h: 128 };
const SHELF = HEAD + `uniform vec4 u_door;
uniform vec2 u_lid;
float rb(vec2 q, vec2 h, float r) { q = abs(q) - h + r; return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r; }
void main() {
    ${P}    float x = abs(p.x - 1000.4), o = max(x - 196.0, 0.0), top = 590.0 + 0.0070 * o * o, fade = sat((252.0 - x) / 34.0);
    float n = (p.y - top) / sqrt(1.0 + pow(0.0140 * o, 2.0));
    { float g = pow(sat(1.0 - n / 76.0), 1.35) * (1.0 - smoothstep(150.0, 258.0, x)) * step(0.0, n); ov(c, a, vec3(0.115), g); }
    ov(c, a, vec3(mix(1.0, 0.50, sat((o - 8.0) / 40.0))), aa(abs(n) - mix(1.9, 0.7, sat(o / 52.0))) * fade);
    // the car
    vec2 q = p - vec2(799.6, 638.4), m = vec2(abs(q.x), q.y); if (m.x < 26.0 && abs(q.y) < 28.0) {
        float body = rb(q, vec2(10.6 - 0.5 * sat(abs(q.y) / 18.0 - 0.6), 22.6), 5.5);
        ov(c, a, vec3(0.90, 0.88, 0.89), aa(body)); ov(c, a, vec3(0.03), aa(max(max(abs(q.y + 6.8 - 1.4 * m.x * m.x / 60.0) - 3.8, m.x - 9.0 + 0.30 * (q.y + 6.8)), -1.0 + 0.0)));
        ov(c, a, vec3(0.03), aa(max(abs(q.y - 15.2) - 2.7, m.x - 7.4 + 0.2 * (15.2 - q.y)))); ov(c, a, vec3(0.05), aa(max(abs(m.x - 8.6) - 0.9, abs(q.y - 3.8) - 6.4)));
        ov(c, a, vec3(0.985, 0.06, 0.10), aa(rb(q + vec2(0.0, 16.6), vec2(7.6, 4.0), 2.0)) * u_lid.x); ov(c, a, vec3(0.985, 0.06, 0.10), aa(rb(q - vec2(0.0, 19.8), vec2(7.4, 2.2), 1.4)) * u_lid.y);
        float r = step(0.0, q.x), f = mix(u_door.y, u_door.x, r), b = mix(u_door.w, u_door.z, r);
        float lf = max(seg(m, vec2(13.4, -7.2), vec2(19.4, -3.4)) - 1.5, 0.0 - 100.0), lb = seg(m, vec2(13.4, 4.6), vec2(19.4, 8.4)) - 1.5; lf = min(lf, max(max(12.0 - m.x, m.x - 20.4), max(-6.0 + (m.x - 12.0) * 0.5 - m.y, m.y + 3.6 - (m.x - 12.0) * 0.5)));
        ov(c, a, vec3(0.96), aa(lf) * f); ov(c, a, vec3(0.96), aa(lb) * b);
    }
    // the sign: something to look at
    vec2 t = p - vec2(1219.4, 565.0); if (abs(t.x) < 22.0 && abs(t.y) < 22.0) {
        float d = max(abs(t.x) * 0.866 - (t.y + 18.6) * 0.5, t.y - 12.6), e = abs(d + 1.2) - 1.25; e = max(e, length(t - vec2(0.0, 1.4)) - 20.9);
        ov(c, a, vec3(1.0), aa(e)); ov(c, a, vec3(1.0), aa(min(seg(t, vec2(0.0, -6.0), vec2(0.0, 2.2)) - 1.55, length(t - vec2(0.0, 7.2)) - 1.9)));
    }
    float s = smoothstep(0.6, 1.0, u_rev); out4(c * s, a * s);
}`;
/* over the phone's map: dark towards the side's outline; u_none 1: no map */
const MASK = HEAD + `uniform float u_none;
void main() {
    ${P}    float y = p.y, r = y < 345.0 ? mix(1818.0, 1628.0, pow(sat((345.0 - y) / 186.0), 1.35)) : mix(1818.0, 1690.0, pow(sat((y - 345.0) / 212.0), 1.45));
    float l = 1983.4 - ed(vec2(0.0, y), vec4(${EDGE.oL.slice(0, 4).map(f1).join(', ')}), vec3(${EDGE.oL.slice(4).map(f1).join(', ')})) * 0.0 - 542.0 + 0.0 * y;
    float v = smoothstep(0.0, 46.0, r - 6.0 - p.x) * smoothstep(0.0, 34.0, p.x - ${f1(POD.x + 2)} - 0.0 * l) * smoothstep(0.0, 30.0, y - ${f1(POD.y + 4)}) * smoothstep(0.0, 34.0, ${f1(POD.y + POD.h - 4)} - y);
    float m = max(1.0 - v, u_none) * smoothstep(0.0, 0.3, u_rev); out4(vec3(0.0), m);
}`;
/* the album, its corners cut as the side is */
const ALBUM = { x: 1462, y: 232, w: 270, h: 151 };
const ALBUM_FS = HEAD + `uniform sampler2D u_tex;
uniform float u_page;
uniform float u_has;
uniform float u_art;
void main() {
    ${P}    float d = max(max(${f1(ALBUM.x)} - p.x, p.x - ${f1(ALBUM.x + ALBUM.w)}), max(${f1(ALBUM.y)} - p.y, p.y - ${f1(ALBUM.y + ALBUM.h)})), k = aa(d) * u_page * u_has * u_art * smoothstep(0.6, 1.0, u_rev);
    out4(texture2D(u_tex, v_uv).rgb * k, k);
}`;

/* ---------- the words ---------- */
const WORDS = {
    en: { total: 'Total', since: 'Values since', factory: 'factory', trip: 'trip start', individual: 'personal reset', door: 'Door open', bonnet: 'Bonnet open', boot: 'Boot open', g: ['G-force', 'Total', 'Side', 'Ahead', 'Peak'], power: ['Power', 'Power', 'Torque', 'Peak power', 'Peak torque'], temps: ['Temperature', 'Oil', 'Coolant', 'Gearbox', 'Outside'], tyres: ['Tyres', 'FL', 'FR', 'RL', 'RR'] },
    zh: { total: '总计', since: '数值始于', factory: '出厂', trip: '本次行程', individual: '个性化设置', door: '车门未关闭', bonnet: '发动机舱盖未关闭', boot: '行李箱未关闭', g: ['加速度', '合计', '横向', '纵向', '最大'], power: ['动力', '功率', '扭矩', '最大功率', '最大扭矩'], temps: ['温度', '机油', '冷却液', '变速箱', '车外'], tyres: ['TPMS', 'FL', 'FR', 'RL', 'RR'] },
};
/* the car's language as it says it ("zh_CN", "en_GB"), or the owner's choice */
const wordsOf = (lang) => WORDS[/^zh/i.test(String(lang || '')) ? 'zh' : 'en'];

/* ---------- made by scene.js _build() ---------- */
const TY = require('./tyres');
const FONT = { idbig: { line: 96, cap: 70 } }, FONTS = ['idbig', 'idnum', 'idtext', 'text'];
const WHITE = [1, 1, 1], PALE = [0.90, 0.89, 0.90], DIM = [0.80, 0.79, 0.80], ASH = [0.62, 0.61, 0.62];
/* where a glyph's ink begins and ends in its place in the font's picture: left, right, top, bottom, to a part of a pixel */
const BOX = new Map();
function boxOf(f, g) {
    if (BOX.has(g)) return BOX.get(g);
    const cols = new Array(g.w).fill(0), rows = new Array(g.h).fill(0), end = (v) => { let i = 0; while (i < v.length && v[i] < 128) i++; return i === 0 ? 0 : i + 0.5 - (v[i] - 127.5) / Math.max(1, v[i] - v[i - 1]); };
    for (let y = 0; y < g.h; y++) for (let x = 0; x < g.w; x++) { const v = f.pixels[(g.y + y) * f.w + g.x + x]; if (v > cols[x]) cols[x] = v; if (v > rows[y]) rows[y] = v; }
    const q = [end(cols), g.w - end(cols.slice().reverse()), end(rows), g.h - end(rows.slice().reverse())]; BOX.set(g, q); return q;
}
/* a line's ink from its pen's start, at a size: left, right, top, bottom, and where the pen ends */
function inkOf(f, text, size) {
    const k = size / f.lineHeight; let pen = 0, l = 1e9, r = 0, t = 1e9, b = 0;
    for (const ch of text) { const g = f.glyphs.get(ch.codePointAt(0)); if (!g) throw new Error('no glyph: ' + ch); if (g.w) { const q = boxOf(f, g); l = Math.min(l, pen + (g.left + q[0]) * k); r = Math.max(r, pen + (g.left + q[1]) * k); t = Math.min(t, (g.top + q[2]) * k); b = Math.max(b, (g.top + q[3]) * k); } pen += g.advance * k; }
    return { l: l, r: r, t: t, b: b, pen: pen };
}
/* writing by its ink on the picture: a sample and its ink's box there -> [size, how much wider] */
function sized(f, q) { const a = inkOf(f, q[0], 100), size = 100 * (q[4] - q[3]) / (a.b - a.t), b = inkOf(f, q[0], size); return [size, (q[2] - q[1]) / (b.r - b.l)]; }
function writer(s, text) {
    /* parts: name -> [sample, its ink's left, right, top, bottom on the picture, align]; all of one size: the parts' mean. r: the layer's rect */
    return (name, font, r, color, parts, o) => {
        const f = s.fontOf(font), names = Object.keys(parts), z = names.filter((k) => parts[k][2] !== null).map((k) => sized(f, parts[k])), n = z.length;
        const size = Math.round(z.reduce((a, q) => a + q[0], 0) / n * 100) / 100, wide = (o && o.wide) || r3(z.reduce((a, q) => a + q[1], 0) / n), at_ = {};
        names.forEach((k) => {
            const q = parts[k], k_ = inkOf(f, q[0], size), al = q[5] || 'left', y = (q[3] + q[4]) / 2 - (k_.t + k_.b) / 2 + size / 2 - r[1];
            const x = al === 'left' ? (q[1] - r[0]) / wide - k_.l : al === 'right' ? (q[2] - r[0]) / wide + k_.pen - k_.r : ((q[1] + q[2]) / 2 - r[0]) / wide + k_.pen / 2 - (k_.l + k_.r) / 2;
            at_[k] = [x, y, al];
        });
        s.group(name, font, r, color.concat(1), at_, Object.assign({ n: 12, at: 0.6, slant: 0.0001, own: true, bold: font === 'idbig' ? (size > 60 ? -0.014 : -0.062) : font === 'idnum' ? -0.03 : -0.012 }, o, { size: size, wide: wide }));
        return { size: size, wide: wide, font: f };
    };
}
function build(s, S_, fx, text) {
    const cr = s.cr, bench = !!s.o.bench, n = s.max / 1000, sign = !bench && s.o.sign ? 1 : 0; whole = bench;
    const w = writer(s, text), words = s.words = wordsOf(s.o.lang);
    cr.set(bench ? fx('ground', { x: 0, y: 0, w: W, h: H }, 0, BLACK) : fx('ground', { x: 0, y: 0, w: 1920, h: 720 }, 0, GROUND, { u_bottom: (s.o.bottom || 652) + 9, u_sign: sign, u_line: [0, 0, 0] }), s.direct ? { exclusive: 1 } : { exclusive: 1, preload: 1 });
    if (bench) {
        Object.keys(BAKED).forEach((k) => { const b = BAKED[k], ref = fx('still_' + k, b.r, 2, b.fs, b.u); if (b.tex) { const t = TEX[b.tex](), a = cr.asset({ target: 'panel', format: 'r8', w: t.w, h: t.h, sampling: 'bilinear' }); cr.pixels(a, null, t.px); cr.bind(ref, 'u_tex', a); } });
    } else {
        const A = require('./art_id7_m'), baked = cr.asset({ target: 'panel', format: 'r8', w: A.w, h: A.h, sampling: 'nearest' }), pal = cr.asset({ target: 'panel', w: 512, h: 1, sampling: 'nearest' });
        cr.pixels(pal, null, Buffer.from(A.pal, 'base64')); cr.pixels(baked, null, zlib.inflateSync(Buffer.from(A.px, 'base64')));
        const q = A.at.art, ref = fx('art', SHEET.art, 2, ART_FS, { u_src: [q[0] / A.w, q[1] / A.h, q[2] / A.w, q[3] / A.h] }); cr.bind(ref, 'u_tex', baked); cr.bind(ref, 'u_pal', pal);
    }
    // the rails: the scale's marks and the zone as the redline is set; the revs, one value for both
    const marks = []; for (let i = 0; i < 12; i++) { const v = i / n * 8; marks.push(i <= n ? r3(along(MARKS, v)) : -1000, i <= n ? r3(i % 2 ? along(SHORT, Math.max(0, (v - 1) / 2)) : along(LONG, v / 2)) : 0); }
    const zone = [s.o.redline, s.o.redline - ZONE].map((v) => r3(along(MARKS, v / s.max * 8)));
    ['L', 'R'].forEach((k, i) => {
        cr.uniform(fx('rail' + k, RAIL_AT[k], 5, RAIL, { u_side: i, u_red: zone[0], u_yel: zone[1], u_shift: 0 }), 'u_t', marks, { type: 'vec4' });
        fx(i ? 'tachR' : 'tach', NEEDLE_AT[k], 4, NEEDLE, { u_side: i, u_shift: 0 }, ['rpm']);
        if (!bench) { const nm = i ? 'shiftR' : 'shift'; SF.add(s, fx, nm, SHINE_AT[k], 4, SHINE); s._uni(nm, 'u_side', i); cr.link(s.L[nm].ref, 'u_shine', s.V.shine.ref); }
        const parts = {}, box = (x, y) => ['8', x - 17.2, x + 17.2, y - 14.2, y + 14.2, 'center'];
        for (let v = 0; v <= n; v += 2) { const f = v / n * 4; parts['n' + k + v] = box(along(FIG[k], f), along(FIG.y, f)); }
        w('num' + k, 'idbig', i ? { L: 0, R: [1216, 96, 140, 512] }.R : [626, 96, 142, 512], WHITE, parts, { at: 0.55 });
        for (let v = 0; v <= n; v += 2) s._say('n' + k + v, v);
    });
    fx('fuel', LEVEL_AT.L, 4, LEVEL, { u_side: 0, u_at: [0, 0, -1] }); fx('oil', LEVEL_AT.R, 4, LEVEL, { u_side: 1, u_at: [0, 0, -1] });
    w('f_all', 'idbig', [136, 440, 128, 164], WHITE, { f2: ['1', 144.4, 157.9, 449.2, 471.2], f1: ['1/2', 163.6, 213.8, 521.4, 543, 'right'], f0: ['0', 231.8, 254.5, 573.7, 595.7, 'right'] }, { at: 0.7 }); s._say('f2', '1'); s._say('f1', '1/2'); s._say('f0', '0');
    w('o_all', 'idbig', [1712, 448, 152, 158], WHITE, { o2: ['150', 1797.3, 1854.8, 459.5, 481.3, 'right'], o1: ['100', 1776.4, 1835.5, 521.7, 543.7, 'right'], o0: ['50', 1733.5, 1776.8, 573.4, 595.3, 'right'] }, { at: 0.7 });
    w('ou_', 'idtext', [1860, 552, 44, 40], WHITE, { ou: ['\u00b0C', 1869.2, 1896.4, 560.6, 583, 'left'] }, { n: 4, at: 0.7 });
    // the middle
    const g = w('gear_', 'idbig', [800, 290, 400, 104], WHITE, { gear: ['P', 943.1, 1057, 297.5, 386.7, 'center'] }, { n: 4, at: 0.4 }); s.gearW = (t) => { const k = inkOf(g.font, t, g.size); return (k.r - k.l) * g.wide; };
    fx('bars', { x: 1076, y: 342, w: 52, h: 48 }, 5, SIGN_FS, { u_kind: 1, u_mark: 0, u_page: 1, u_at: [0, 0] });
    w('speed_', 'idbig', [872, 434, 250, 76], WHITE, { speed: ['0', 965.5, 1037.5, 442.3, 502, 'center'] }, { n: 4, at: 0.4 });
    w('unit_', 'idtext', [1112, 436, 84, 38], DIM, { unit: ['km/h', 1125.5, 1184.4, 443.6, 465.5, 'left'] }, { n: 12, at: 0.5 });
    w('rpm_unit', 'idtext', [1360, 564, 170, 40], ASH, { ru: ['1/min x1000', 1368.7, 1519.6, 572.6, 595.4, 'left'] }, { at: 0.8 }); s._say('ru', '1/min x1000');
    // the left side: coolant, boost
    fx('levels', { x: 254, y: 286, w: 222, h: 138 }, 5, FILL, { u_fill: [-1, -1] });
    w('l_nums', 'idnum', [236, 304, 266, 154], WHITE, { c0: ['70', 242.4, 270.3, 310.6, 330.6, 'center'], c1: ['100', 347.2, 387.7, 311.2, 331.6, 'center'], c2: ['130', 452.7, 493.7, 312.5, 332.8, 'center'], q0: ['0.0', 246.2, 280.6, 430.4, 450.7], q1: ['0.5', 354.4, 388.7, 430.4, 450.7], q2: ['1.0', 462.6, 495.5, 430.4, 450.8] }, { n: 40, at: 0.7 });
    ['0.0', '0.5', '1.0'].forEach((t, i) => s._say('q' + i, t));
    w('l_units', 'idtext', [360, 238, 110, 162], PALE, { cu: ['\u00b0C', 425.2, 457.6, 246.4, 272.9, 'right'], bu: ['bar', 414.7, 462.8, 365.3, 391.9, 'right'] }, { n: 12, at: 0.7 });
    // the foot. (On the car, with BMW's speed limit sign let through: clock and range a little further left, clear of it)
    const by = sign ? [-42, -58] : [0, 0]; s.pumpBy = by[0];
    w('b_nums', 'idnum', [170, 636, 366, 46], WHITE, { b_range: ['260', 269.6 + by[0], 336 + by[0], 644.1, 675.8, 'right'], b_clock: ['13:39', 425 + by[1], 524.5 + by[1], 642.6, 674.7, 'left'] }, { n: 12, at: 0.6 });
    w('b_far_', 'idtext', [296, 642, 92, 40], PALE, { b_far: ['km', 343.2 + by[0], 382.2 + by[0], 650.9, 674.5, 'left'] }, { n: 4, at: 0.6 });
    fx('b_pump', { x: 170, y: 642, w: 96, h: 34 }, 5, SIGN_FS, { u_kind: 0, u_mark: 0, u_page: 1, u_at: [by[0], 0] });
    w('b_temp_', 'idnum', [1497, 636, 133, 46], WHITE, { b_temp: ['+37.5', 1524.8, 1625.8, 643.4, 675.7, 'right'] }, { n: 12, at: 0.6 });
    w('b_deg_', 'idtext', [1628, 642, 44, 40], PALE, { b_deg: ['\u00b0C', 1633.6, 1663.3, 651.3, 675.7, 'left'] }, { n: 4, at: 0.6 });
    // what is open
    fx('shelf', SHELF_AT, 5, SHELF, { u_door: [0, 0, 0, 0], u_lid: [0, 0] }); s.L.shelf.off = true;
    { const q = words === WORDS.zh ? ['车门未关闭', 928.6, 1094, 616.6, 648.5, 'center'] : ['Door open', 936, 1086, 620, 644, 'center']; w('shelf_t', 'idtext', [838, 608, 346, 48], WHITE, { b_mode: q }, Object.assign({ bold: words === WORDS.zh ? 0 : 0.03, n: 12, z: 7 }, words === WORDS.zh ? {} : { wide: 1 })); s.L.shelf_t.off = true; }
    pages(s, S_, fx, text, w);
}
const ROW = [[322.8], [365], [407], [450]].map((q) => q[0]);
/* the right side, page by page */
function pages(s, S_, fx, text, w) {
    const cr = s.cr, words = s.words, zh = words === WORDS.zh, LIST = 'trip g power temps tyres', cap = 13;
    fx('x_line', { x: 1456, y: 288, w: 328, h: 12 }, 5, SIGN_FS, { u_kind: 2, u_mark: 0, u_at: [0, 0] }, ['page'], LIST);
    { const row = (y) => (zh ? ['数值始于', 1536.6, null, y - 13, y + 13] : ['Values since', 1536.6, null, y - 9.8, y + 9.8]), parts = { x_tl: zh ? ['总计', 1462.6, 1519.3, 248.6, 275.9] : ['Total', 1462.6, 1509, 252.4, 272.6], x_since: zh ? ['数值始于', 1536.6, 1648.5, 309.8, 335.8] : ['Values since', 1536.6, 1650, 313, 333.2] };
        ROW.forEach((y, i) => { parts['r' + i] = row(y); }); ROW.forEach((y, i) => { parts['r' + i][1] = 1490; parts['r' + i][0] = zh ? '数值' : 'Values'; });
        s.xLab = w('x_lab', 'idtext', [1456, 240, 330, 236], [0.97, 0.97, 0.97], parts, Object.assign({ page: LIST, n: 40, bold: zh ? -0.035 : 0 }, zh ? {} : { wide: 0.94 })); }
    w('x_big', 'idtext', [1530, 336, 230, 46], WHITE, { x_what: zh ? ['个性化设置', 1536.5, 1704.5, 343.5, 374.5] : ['personal reset', 1536.5, 1688, 346, 372] }, Object.assign({ page: 'trip', n: 40, bold: zh ? -0.01 : 0.03 }, zh ? {} : { wide: 0.96 }));
    { const parts = { x_total: ['97751', 1528.9, 1613.3, 248.8, 275.2], x_trip: ['1932.1', 1601.5, 1691.5, 393, 419.6], x_avg: ['42.8', 1599.6, 1661.9, 439.3, 466] };
        ['g_now', 'g_lat', 'g_long', 'g_peak'].forEach((k, i) => { parts[k] = ['42.8', 1600, 1738, ROW[i] - 13.3, ROW[i] + 13.3, 'right']; });
        s.xNum = w('x_vals', 'idnum', [1522, 240, 250, 236], WHITE, Object.assign(parts, ['g_now', 'g_lat', 'g_long', 'g_peak'].reduce((o, k) => { o[k] = parts[k].slice(0, 1).concat([1738 - 62.3, 1738], parts[k].slice(3)); return o; }, {})), { page: LIST, n: 40 }); s.xRight = s.G.g_now.parts.g_now[0]; s.rowsAt = undefined; }
    s.xUnit = w('x_units', 'idtext', [1540, 242, 240, 234], PALE, { x_u0: ['km', 1623.5, 1660.2, 251.2, 274.7], x_u1: ['km', 1702.3, 1739.3, 395.8, 419.4], x_u2: ['km/h', 1670.5, 1732.6, 441.9, 465.5] }, { page: LIST, n: 40 });
    fx('x_ic', { x: 1534, y: 400, w: 42, h: 72 }, 5, SIGN_FS, { u_kind: 3, u_mark: 1, u_at: [0, 0] }, ['page'], 'trip');
    fx('g_meter', { x: 1460, y: 316, w: 136, h: 136 }, 5, S_.GMETER, { u_peak: 0, u_accent: [0.93, 0.93, 0.95], u_hot: [0.985, 0.05, 0.10] }, ['g', 'page'], 'g');
    if (s.pages.indexOf('tyres') >= 0) TY.build(s, fx, { x: 1592, y: 426, k: 1, num: ['idnum', 70 / 96], txt: ['idtext', 26.2 / 44], ink: WHITE, o: { slant: 0.0001, own: true } });
    // BCS NAV's phone map in the side, its turn card and arrival time at the head
    fx('mask', { x: POD.x - 4, y: POD.y - 4, w: POD.w + 8, h: POD.h + 8 }, 1, MASK, {}, ['none'], 'nav');
    s.cardAsset = cr.asset({ target: 'panel', w: s.CARD.w, h: s.CARD.h, sampling: 'bilinear' }); s.later('nav', s.cardAsset, () => Buffer.alloc(s.CARD.w * s.CARD.h * 4));
    cr.bind(fx('n_card', { x: 1470, y: 196, w: 206, h: 32 }, 6, S_.PICTURE, { u_dark: 0.62 }, ['page'], 'nav'), 'u_tex', s.cardAsset);
    s.etaAsset = cr.asset({ target: 'panel', w: s.CARD.w, h: s.CARD.etaH, sampling: 'bilinear' }); s.later('nav', s.etaAsset, () => Buffer.alloc(s.CARD.w * s.CARD.etaH * 4));
    cr.bind(fx('n_eta', { x: 1470, y: 230, w: 206, h: 17 }, 6, S_.PICTURE, { u_dark: 0.62 }, ['page'], 'nav'), 'u_tex', s.etaAsset);
    s.group('n_text', 'text', [1456, 318, 330, 60], [0.92, 0.92, 0.93, 1], { n_msg: [165, 18, 'center'], n_sub: [165, 44, 'center'] }, { page: 'nav', n: 60, size: 17 });
    // the album that plays, title and time under it
    s.artAsset = cr.asset({ target: 'panel', w: s.ART.w, h: s.ART.h, sampling: 'bilinear' }); s.later('media', s.artAsset, () => Buffer.alloc(s.ART.w * s.ART.h * 4));
    cr.bind(fx('m_art', ALBUM, 5, ALBUM_FS, { u_has: 0 }, ['page', 'art'], 'media'), 'u_tex', s.artAsset);
    s.titleFit = [24, 270, 19, 270];
    text('m_title', 'text', [ALBUM.x, 392, 272, 30], WHITE.concat(1), 'left', { page: 'media', n: 40, size: 24 }); text('m_artist', 'text', [ALBUM.x, 420, 272, 26], [0.76, 0.76, 0.78, 1], 'left', { page: 'media', n: 40, size: 19 });
    s.titleAsset = cr.asset({ target: 'panel', w: s.TITLE.w, h: s.TITLE.h, sampling: 'bilinear' }); s.later('media', s.titleAsset, () => Buffer.alloc(s.TITLE.w * s.TITLE.h * 4));
    cr.bind(fx('m_pic', { x: ALBUM.x, y: 392, w: 270, h: 42 }, 6, S_.PICTURE, { u_dark: 0 }, ['page'], 'media'), 'u_tex', s.titleAsset);
    fx('m_line', { x: ALBUM.x, y: 450, w: 270, h: 14 }, 6, S_.STRIPS, { u_kind: 0, u_fill: [0, 0, 0, 0], u_accent: [0.985, 0.05, 0.10] }, ['page'], 'media');
    w('m_times', 'idnum', [ALBUM.x - 4, 466, 280, 26], PALE, { m_pos: ['0:05', ALBUM.x, ALBUM.x + 32, 470, 470 + cap, 'left'], m_dur: ['3:45', ALBUM.x + 238, ALBUM.x + 270, 470, 470 + cap, 'right'] }, { page: 'media', n: 12 });
}

/* ---------- the values, from scene.js _draw() ---------- */
const deg = (c, unit) => (unit === '\u00b0F' ? Math.round(c * 9 / 5 + 32) : c), no = (v) => v === null || v === undefined || (typeof v === 'number' && isNaN(v));
const part = (v, a, b) => (no(v) ? -1 : r3(Math.max(0, Math.min(1, (v - a) / (b - a)))));
function draw(s, d) {
    const L = s.words;
    // (no revs any more, which no reading tells: both needles gone at once, neither left where they were nor run down over revs the car never said)
    if (no(d.rpm) && s.state === 'shown' && (s.rpmTo !== 0 || !s.V.rpm.is || s.V.rpm.is[0] !== 0)) { s.rpm(null); s._rest(s.V.rpm, 0); }
    s._say('speed', no(d.speed) ? '--' : d.speed); s._say('unit', d.speedUnit); s._say('gear', d.gear || '-');
    // (the bars stay beside the gear, however wide it is: they say nothing the car has not said, they are part of the gear's sign)
    { const by = Math.round(s.gearW(d.gear || '-') / 2 - s.gearW('P') / 2); if (s.barsBy !== by || s.barsFor !== s.L.bars.ref) { s.barsBy = by; s.barsFor = s.L.bars.ref; const q = place('bars', { x: 1076 + by, y: 342, w: 52, h: 48 }); s.cr.set(s.L.bars.ref, { x: q.x, w: q.w }); s._uni('bars', 'u_rect', q.u); s._uni('bars', 'u_at', [by, 0]); } }
    s._want('bars', !!d.gear);
    s._uni('fuel', 'u_at', levelAt(d.fuel)); s._uni('oil', 'u_at', levelAt(no(d.oilC) ? null : (d.oilC - 50) / 100));
    [50, 100, 150].forEach((c, i) => s._say('o' + i, deg(c, d.tempUnit))); s._say('ou', no(d.oilC) ? '--' : d.tempUnit);
    [70, 100, 130].forEach((c, i) => s._say('c' + i, deg(c, d.tempUnit))); s._say('cu', no(d.coolantC) ? '--' : d.tempUnit); s._say('bu', no(d.boost) ? '--' : 'bar');
    s._uni('levels', 'u_fill', [part(d.coolantC, 70, 130), part(d.boost, 0, 1)]);
    const on = s.o.line !== false, l = on && !!d.clock && !no(d.range), r = on && !!d.outside;
    ['ground', 'end'].forEach((k) => s._uni(k, 'u_line', [l ? 1 : 0, 1, r ? 1 : 0]));
    if (l) { s._say('b_clock', d.clock); s._say('b_range', d.range); s._say('b_far', d.farUnit || 'km'); const by = s.pumpBy - (String(d.range).length > 3 ? 22 : 0); s._uni('b_pump', 'u_at', [by, 0]); }
    if (r) { s._say('b_temp', d.outside); s._say('b_deg', d.tempUnit); }
    ['b_nums', 'b_far_', 'b_pump'].forEach((k) => s._want(k, l)); ['b_temp_', 'b_deg_'].forEach((k) => s._want(k, r));
    { const o = d.doors || [0, 0, 0, 0, 0, 0], open = o.some((v) => v); s._uni('shelf', 'u_door', o.slice(0, 4)); s._uni('shelf', 'u_lid', [o[4] || 0, o[5] || 0]); if (open) s._say('b_mode', o[0] || o[1] || o[2] || o[3] ? L.door : o[4] ? L.bonnet : L.boot); s._want('shelf', open); s._want('shelf_t', open); }
    if (s.page === 'media') { s._drawMedia(); return; }
    if (s.page === 'nav') { s._drawNav(); return; }
    if (s.page !== 'trip' && !L[s.page]) return;
    const say = (o) => ['x_tl', 'x_since', 'r0', 'r1', 'r2', 'r3', 'x_total', 'x_trip', 'x_avg', 'g_now', 'g_lat', 'g_long', 'g_peak', 'x_u0', 'x_u1', 'x_u2'].forEach((k) => s._say(k, no(o[k]) ? '' : o[k]));
    if (s.page === 'trip') {
        const far = d.farUnit || 'km', avg = !no(d.avgSpeed), use = !avg && d.use ? d.use : null;
        say({ x_tl: L.total, x_since: L.since, x_total: no(d.odo) ? '--' : d.odo, x_trip: d.trip || '--', x_avg: avg ? d.avgSpeed : use ? use[0] : '--', x_u0: far, x_u1: far, x_u2: avg ? d.speedUnit : use ? use[1].replace('L/100 km', 'l/100') : '' });
        s._say('x_what', d.since === 'individual' ? L.individual : d.factory ? L.factory : L.trip); s._uni('x_ic', 'u_mark', avg ? 1 : 0);
        // the units follow their figures
        const f = s.xNum, u = s.xUnit, end = (k, x0) => x0 + (inkOf(f.font, String(s.said[k]) || '-', f.size).r - inkOf(f.font, String(s.said[k]) || '-', f.size).l) * f.wide, to = (k, x) => { const g = s.G[k], ink = inkOf(u.font, s.said[k] || 'k', u.size), at_ = r3((x - 1540) / u.wide - ink.l); if (g.parts[k][0] !== at_) { g.parts[k][0] = at_; s._sayAll(g); } };
        to('x_u0', end('x_total', 1528.9) + 10.2); to('x_u1', end('x_trip', 1601.5) + 10.8); to('x_u2', end('x_avg', 1599.6) + 8.6);
        return;
    }
    const q = L[s.page], v = (x) => (no(x) ? '--' : String(typeof x === 'number' ? Math.round(x) : x)), G = s.page === 'g', tyres = s.page === 'tyres', row = (i) => (tyres ? '' : q[i + 1]), num = (x) => (d.gOk ? Math.abs(x).toFixed(2) : '--');
    const vals = G ? [num(Math.hypot(d.gLat, d.gLong)), num(d.gLat), num(d.gLong), d.peak ? d.peak.toFixed(2) : '--'] : s.page === 'power' ? [d.power, d.nm, d.powerPeak, d.nmPeak].map(v) : tyres ? ['', '', '', ''] : [v(d.oil), v(d.coolant), v(d.gearbox), no(d.outside) ? '--' : d.outside];
    s._uni('g_meter', 'u_peak', Math.round((d.peak || 0) * 100) / 100);
    // (beside the G-force's dial the names stand further right, their figures too)
    if (s.rowsAt !== G) {
        s.rowsAt = G; const n = s.xLab, f = s.xNum;
        ['r0', 'r1', 'r2', 'r3'].forEach((k) => { s.G[k].parts[k][0] = r3(((G ? 1605 : 1490) - 1456) / n.wide); }); ['g_now', 'g_lat', 'g_long', 'g_peak'].forEach((k) => { s.G[k].parts[k][0] = r3(s.xRight + (G ? 18 : 0) / f.wide); }); s._sayAll(s.G.r0); s._sayAll(s.G.g_now);
    }
    say({ x_tl: q[0] + (s.page === 'temps' ? ' ' + d.tempUnit : s.page === 'power' ? ' ' + d.powerUnit + ' / Nm' : tyres && d.tyreUnit ? ' ' + d.tyreUnit : ''), g_now: vals[0], g_lat: vals[1], g_long: vals[2], g_peak: vals[3] , r0: row(0), r1: row(1), r2: row(2), r3: row(3) });
    if (tyres) TY.draw(s, d);
}
/* the shift point: the zone and both needles brighter, the rails glow, and the shine runs up them again and again. (scene.js does the left needle itself) */
function shift(s, on) {
    ['tachR', 'railL', 'railR'].forEach((k) => s._uni(k, 'u_shift', on ? 1 : 0)); clearInterval(s.shiner); s.timers.delete(s.shiner); s.shiner = null; if (!on || !s.V.shine) return;
    const run = () => { if (s.state === 'shown') s._play(s.V.shine, '0:0 ' + (SHINE_MS - 40) + ':1', 'linear'); }; run(); s.shiner = setInterval(run, SHINE_MS); s.timers.add(s.shiner);
}
/* for stop.js, between its own HEAD and FOOT: dark comes down both rails behind a white and red edge, in from the sides to the middle; the line under the gear is left, draws together and goes out */
const STOP_FS = `void main() {
    if (u_end <= 0.0) { gl_FragColor = vec4(0.0); return; }
    vec2 p = u_rect.xy + v_uv * u_rect.zw; float q = ss(0.05, 0.70), x = abs(p.x - 960.0), side = mix(1000.0, 0.0, ss(0.45, 1.0)), y = mix(60.0, 630.0, q), rail = sat((x - 214.0) / 20.0) * sat((470.0 - x) / 20.0); vec3 c = vec3(0.0);
    float a = max(sat(x - side + 0.5), rail * sat(y - p.y)); if (u_end > 1.0) a = 1.0;
    float e = rail * (1.0 - ss(0.66, 0.80)) * ss(0.02, 0.10); ov(c, a, vec3(0.985, 0.015, 0.05), max(sat(4.0 - abs(p.y - y)), halo(abs(p.y - y) - 4.0, 26.0)) * e); ov(c, a, vec3(1.0), sat(1.6 - abs(p.y - y - 5.0)) * e);
    float w = 214.0 * (1.0 - ss(1.12, 1.48)), d = abs(p.y - ${f1(408.6 * K + FIT.y)}), o = sat((w - x) / 40.0) * ss(0.55, 0.95) * (1.0 - ss(1.40, 1.56));
    ov(c, a, vec3(1.0), (sat(2.0 - d) + 0.30 * halo(d - 2.0, 20.0)) * o);
`;
/* without one of these it does not stand in for BMW's cluster: BMW's own back (scene.js broken()) */
const NEED = ['ground', 'art', 'railL', 'railR', 'tach', 'tachR', 'numL', 'numR', 'speed_', 'unit_', 'gear_'];
const AFTER = { gone: [7.40, 7.70], slow: 1 };
/* the M start animation, black instead of blue (start.js) */
const START = require('./start').DARK;
module.exports = { START, AFTER, NEED, VALUES: ['shine'], SHINE, SHINE_MS, STOP_FS, FADES: true, build, draw, shift, place, left, scaleOf, FIT, SOFT, FONTS, FONT, BAKED, TEX, SHEET, FACET, HEAD, WORDS, wordsOf, POD, EDGE, AXIS, edge, yAt, atY, levelAt, inkOf, SIGN, LINE, GEAR, LAMPS, FOOT, W, H, ALBUM, part };
