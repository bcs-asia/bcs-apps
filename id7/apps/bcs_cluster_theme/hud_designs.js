// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 BCS Automotive Solutions
'use strict';
/*
 * The head-up display's designs: the revs, the gear, the oil's and the coolant's temperature. APEX is M SPORT's, M ROAD's its own. A HUD shows
 * light only: black is clear glass, so there is no ground, just lines.
 *
 * Laid out on 800x480, the standard HUD's scene; hud_scene.js scales it (the F Series HUD: 480x240). What the windscreen
 * shows was measured on BCS's own car (bcs-nav-d layout.js): x 120 to 682, y to about 375, and BMW's speed with the line
 * over it from y 328 down. Everything here stands over that line: BMW's own speed stays, and none is drawn twice.
 */
/* the strip of it the windscreen really shows over BMW's speed. Its top is reckoned from the strip's width and a HUD's shape, not
 * measured: the app's "Top edge", with its measuring frame, sets it for a car */
const SEEN = { top: 140, foot: 326 };
const AREA = { x: 120, y: 34, w: 560, h: 292 };

const HEAD = `precision highp float;
varying vec2 v_uv;
uniform vec4 u_rect;
uniform float u_live;
uniform float u_rev;
uniform float u_px;
uniform float u_rpm;
uniform float u_red;
uniform float u_n;
uniform float u_shift;
uniform float u_side;
uniform vec4 u_t;
uniform vec3 u_mood;
uniform vec3 u_mood2;
uniform vec3 u_hot;
const vec3 W = vec3(0.92, 0.96, 1.0);
vec4 o = vec4(0.0);
float sat(float v) { return clamp(v, 0.0, 1.0); }
float aa(float d) { return sat(0.5 - d / u_px); }
float ln(float d, float w) { return aa(abs(d) - w * 0.5); }
float an(vec2 q) { return atan(q.x, -q.y); }
void put(vec3 k, float a) { a = sat(a); o = vec4(k * a, a) + o * (1.0 - a); }
/* light round a line: d from it */
void glow(vec3 k, float d, float w, float a) { put(k, exp(-max(d, 0.0) / w) * a); }
float tk(float t, float n, float len, float hw) { return aa(abs(fract(t * n + 0.5) - 0.5) / n * len - hw) * step(-0.004, t) * step(t, 1.004); }
vec3 heat(float t) { return t >= u_red ? u_hot : mix(u_mood, u_mood2, sat(t / u_red)); }
float hexd(vec2 q) { q = abs(q); return max(q.x * 0.8660 + q.y * 0.5, q.y); }
/* side: the oil left (0), the coolant right (1); its value and where it turns hot */
float val(float s) { return s < 0.5 ? u_t.x : u_t.y; }
float hotAt(float s) { return s < 0.5 ? u_t.z : u_t.w; }
vec3 tint(float s) { return val(s) >= hotAt(s) ? u_hot : u_mood; }
`;
const END = `
void main() {
    vec2 p = u_rect.xy + v_uv * u_rect.zw;
    hud(p);
    gl_FragColor = o * (u_live * smoothstep(0.0, 0.5, u_rev));
}`;
const FX = {}, AT = {};

/* ---- APEX (M Sport's): blades in a low arch that grow to the redline, ten shift lamps, slim leaning bars. Drawn for the strip
 * the windscreen shows (y 140 to 326), so it stands there in full size ---- */
FX.msport = `vec3 ramp(float t) { vec3 k = mix(vec3(0.10, 0.42, 1.0), vec3(0.30, 0.80, 1.0), sat(t / 0.38)); k = mix(k, vec3(0.96, 0.98, 1.0), sat((t - 0.38) / 0.22)); return mix(k, vec3(1.0, 0.20, 0.24), sat((t - 0.62) / max(u_red - 0.62, 0.05))); }
void hud(vec2 p) {
    vec2 q = p - vec2(400.0, 920.0);
    float r = length(q);
    // (each part only where it stands: most of the layer is clear glass)
    if (r > 712.0) {
    float a = an(q), A = 0.362, len = 2.0 * A * 754.0, t = (a + (r - 754.0) * 0.0006 + A) / (2.0 * A), n = u_n * 5.0, i = floor(t * n), at = (i + 0.5) / n;
    float h = 8.0 + 23.0 * pow(sat(at), 1.5), cut = (abs(fract(t * n) - 0.5) - 0.5) / n * len + 1.8, rd = max(754.0 - r, r - 754.0 - h), d = max(rd, cut), in_ = step(0.0, t) * step(t, 1.0);
    float some = step(0.003, u_rpm), on = sat((u_rpm - i / n) * n) * some, past = step(u_red, at), v = sat((r - 754.0) / h);
    vec3 k = mix(ramp(at), u_hot, past);
    put(mix(vec3(0.30, 0.40, 0.54), u_hot * 0.55, past), aa(d) * in_ * mix(0.34, 0.62, past));
    glow(ramp(min(sat(t), u_rpm)), length(max(vec2(rd, max((t - u_rpm) * len, -t * len)), 0.0)), 6.0, 0.36 * some);
    put(mix(k * (0.72 + 0.42 * v), vec3(1.0), 0.85 * exp(-abs(u_rpm - at) * 30.0)), aa(d) * on * in_);
    // the rail under them, brightest where the revs are
    float w = (a + A) / (2.0 * A), by = exp(-abs(w - u_rpm) * 16.0);
    put(mix(vec3(0.55, 0.66, 0.80), W, by), aa(abs(r - 749.0) - 0.8) * step(0.0, w) * step(w, 1.0) * (0.42 + 0.58 * by));
    glow(vec3(0.7, 0.85, 1.0), length(vec2((w - u_rpm) * len, r - 749.0)), 5.0, 0.5 * some);
    }
    if (abs(p.y - 208.0) < 13.0) {
    // the shift lamps, from both sides in: blue, amber, red; all red past the shift point
    float x = abs(p.x - 400.0), j = floor(x / 22.0), lx = x - (j + 0.5) * 22.0, ld = max(abs(lx + (p.x < 400.0 ? -1.0 : 1.0) * (p.y - 208.0) * 0.45) - 7.4, abs(p.y - 208.0) - 3.2);
    if (j < 5.0) {
        float lit = max(u_shift, step(mix(u_red * 0.71, u_red - 0.045, (4.0 - j) / 4.0), u_rpm));
        vec3 c = mix(j > 3.5 ? vec3(0.25, 0.75, 1.0) : j > 1.5 ? vec3(1.0, 0.72, 0.20) : u_hot, u_hot, u_shift);
        put(vec3(0.34, 0.44, 0.58), aa(ld) * 0.42); glow(c, ld, 1.6, 0.35 * lit); put(mix(c, vec3(1.0), 0.28 * (1.0 - u_shift)), aa(ld) * lit);
    }
    }
    // oil and coolant (u_side 0: the coolant's place is BCS NAV's turn card's)
    if (p.y > 280.0) {
    float s = step(400.0, p.x), X = (s > 0.5 ? 800.0 - p.x : p.x) - (308.0 - p.y) * 0.5, y = abs(p.y - 308.0) - 2.4, there = max(u_side, 1.0 - s), bd = max(max(130.0 - X, X - 246.0), y), ve = max(val(s), 0.0);
    put(vec3(0.34, 0.44, 0.58), aa(bd) * 0.45 * there);
    glow(tint(s), length(max(vec2(max(130.0 - X, X - 130.0 - 116.0 * ve), y), 0.0)), 4.0, 0.30 * there * step(0.0, val(s)));
    put(tint(s), there * aa(bd) * step((X - 130.0) / 116.0, ve) * step(0.0, val(s)));
    }
}`;
/* corner: [right of the gear, under the scale's last figure]: BCS NAV's turn card goes that far when it needs the coolant's place */
AT.msport = { name: 'APEX', corner: [494, 252], area: { x: 118, y: 140, w: 564, h: 186 }, num: 'msnum', lights: [[0.38, 0.83, 1], [0.10, 0.44, 1]],
    gear: [400, 262, 101], rev: [382, 316, 17], oil: [184, 288, 27], cool: [616, 288, 27], value: 'msnum', label: -24, small: 16, names: ['Oil', 'Coolant'], nameFont: 'mstext',
    still: [[432, 316.5, 'rpm']], fig: [18, (f) => { const a = -0.362 + 0.724 * f; return [400 + Math.sin(a) * 731, 920 - Math.cos(a) * 731]; }] };

/* ---- M ROAD's (approved with 1.7.0, on the car since 1.8.0). The cluster's two rails as one: the revs from blue to red
 * between angular lines, a white mark where they are, the gear under them, slim leaning bars. No speed: BMW's own stands under the line ---- */
FX.mroad = `float side(vec2 q, float x, float s) { return (abs(q.x - 400.0) - x - s * (q.y - 162.0)) / sqrt(1.0 + s * s); }
vec3 rail(float x) { return mix(vec3(0.02, 0.72, 1.0), vec3(1.0, 0.03, 0.05), smoothstep(395.0, 405.0, x)); }
void hud(vec2 p) {
    if (p.y < 222.0) {
    // the angular line over and beside the revs, blue left, red right
    float s = side(p, 226.0, 0.613), top = max(abs(p.y - 151.0) - 1.7, s - 1.7), leg = max(abs(s) - 1.7, max(151.0 - p.y, p.y - 214.0)), d = min(top, leg);
    glow(rail(p.x), d, 5.0, 0.34); put(rail(p.x), aa(d));
    // the revs
    float half_ = 216.0 + 0.613 * (p.y - 162.0), t = (p.x - 400.0 + half_) / (2.0 * half_), len = 2.0 * half_, bar = max(max(161.0 - p.y, p.y - 187.0), max(-t, t - 1.0) * len);
    vec3 k = t < 0.5 ? mix(vec3(0.0, 0.45, 1.0), vec3(0.45, 0.88, 1.0), sat(t * 2.0)) : mix(vec3(1.0, 0.30, 0.34), vec3(1.0, 0.0, 0.05), sat(t * 2.0 - 1.0)), dim = t < 0.5 ? vec3(0.0, 0.22, 0.55) : vec3(0.42, 0.03, 0.08);
    float on = step(0.003, u_rpm), gap = 1.0 - tk(t, u_n, len, 1.3) * step(0.02, t) * step(t, 0.98);
    put(dim, aa(bar) * 0.55 * gap);
    put(mix(k, vec3(1.0, 0.85, 0.85), 0.55 * u_shift), aa(max(bar, (t - u_rpm) * len + 5.0)) * gap * on);
    put(vec3(1.0, 0.95, 0.1), aa(max(max(188.6 - p.y, p.y - 192.0), max(u_red - 0.5 / u_n - t, t - u_red) * len))); put(u_hot, aa(max(max(188.6 - p.y, p.y - 192.0), max(u_red - t, t - 1.0) * len)));
    float m = max(abs(t - u_rpm) * len - 2.6, max(158.0 - p.y, p.y - 190.0));
    glow(vec3(0.8, 0.9, 1.0), m, 4.0, 0.4 * on); put(vec3(1.0), aa(m) * on);
    }
    // oil and coolant (u_side 0: the coolant's place is BCS NAV's turn card's)
    if (p.y > 280.0) {
    float s = step(400.0, p.x), X = (s > 0.5 ? 800.0 - p.x : p.x) + (308.0 - p.y) * 0.613, y = abs(p.y - 308.0) - 3.4, there = max(u_side, 1.0 - s), bd = max(max(130.0 - X, X - 246.0), y), ve = max(val(s), 0.0);
    vec3 c = val(s) >= hotAt(s) ? u_hot : s < 0.5 ? vec3(0.05, 0.62, 1.0) : vec3(0.72, 0.86, 1.0);
    put(c * 0.45, aa(bd) * 0.5 * there); put(c, there * aa(max(bd, X - 130.0 - 116.0 * ve)) * step(0.0, val(s)));
    }
}`;
AT.mroad = { name: 'M ROAD', corner: [494, 252], area: { x: 118, y: 140, w: 564, h: 186 }, num: 'mrnum', lights: [[0.05, 0.62, 1], [0.0, 0.45, 1]],
    gear: [400, 262, 101], rev: [382, 316, 17], oil: [184, 288, 25], cool: [616, 288, 25], value: 'msnum', label: -24, small: 16, names: ['Oil', 'Coolant'], nameFont: 'mstext',
    still: [[432, 316.5, 'rpm']], fig: [17, (f) => [400 - 231 + 462 * f, 203]] };

/* ---- BLACK UNIT 01's (1.17.0): the upper arc of its dial in light: steel marks, a brass screw at each end, the way run glowing amber into burgundy, the red zone in blocks, the red
 * needle. Under it the strip's leaning seven pieces for oil and coolant. Past the shift point it glows brighter and steady, it does not flash ---- */
FX.black_unit_01 = `void hud(vec2 p) {
    const vec3 ST = vec3(0.86, 0.87, 0.88), CR = vec3(1.0, 0.13, 0.22), AM = vec3(1.0, 0.52, 0.10), BR = vec3(1.0, 0.74, 0.38);
    vec2 q = p - vec2(400.0, 802.0); float R = length(q), r = R - 162.0;
    if (r > 445.0 && p.y < 262.0) {
    float A = 0.387, a = an(q), t = (a + A) / (2.0 * A), len = 2.0 * A * R, in_ = max(-t, t - 1.0) * len, some = step(0.003, u_rpm);
    // the rim, two lines, with a slot between them; the screws at its ends
    float rim = max(min(abs(r - 492.0) - 0.9, abs(r - 484.0) - 0.6), in_ - 3.0); glow(ST, rim, 2.5, 0.16); put(ST * 0.80, aa(rim));
    for (int i = 0; i < 2; i++) { float s = i == 0 ? -1.0 : 1.0; vec2 c = vec2(sin(s * (A + 0.0165)), -cos(A + 0.0165)) * 650.0; float d = length(q - c); put(BR, aa(abs(d - 5.6) - 1.0)); put(BR * 0.8, aa(max(abs(q.x - c.x) * 0.866 + abs(q.y - c.y) * 0.5, abs(q.y - c.y)) - 2.2)); }
    // the way run, and the zone past the redline in blocks of 200 rpm
    float band = max(max(468.0 - r, r - 480.0), in_), run = max(band, (t - u_rpm) * len), cell = (0.5 - abs(fract(t * u_n * 5.0) - 0.5)) / (u_n * 5.0) * len;
    vec3 k = mix(mix(vec3(0.52, 0.06, 0.13), AM, smoothstep(0.35, 1.0, t / max(u_rpm, 0.05))), CR, max(step(u_red, t), u_shift * 0.8));
    put(vec3(0.55, 0.57, 0.60), aa(band) * 0.16); put(vec3(0.75, 0.05, 0.12), aa(max(max(band, (u_red - t) * len), 1.0 - cell)) * 0.62);
    glow(k, run, 5.0, (0.24 + 0.16 * u_shift) * some); put(k, aa(max(run, 0.7 - cell)) * some);
    // the marks: long at a figure, short at 200
    float g = abs(fract(t * u_n + 0.5) - 0.5) / u_n * len, e = abs(fract(t * u_n * 5.0 + 0.5) - 0.5) / (u_n * 5.0) * len;
    put(ST * 0.62, aa(max(max(e - 0.6, in_ - 1.0), max(461.0 - r, r - 467.0)))); put(vec3(0.97, 0.98, 1.0), aa(max(max(g - 1.3, in_ - 1.5), max(457.0 - r, r - 481.0))));
    // the needle's end
    float n = max(abs(t - u_rpm) * len - mix(3.4, 0.9, sat((r - 450.0) / 38.0)), max(450.0 - r, r - 488.0)); glow(CR, n, 3.5, 0.45 * some); put(mix(CR, vec3(1.0, 0.72, 0.72), 0.45), aa(n) * some);
    }
    if (p.y > 280.0) {
    float s = step(400.0, p.x), x = s > 0.5 ? 800.0 - p.x : p.x, X = x - (308.0 - p.y) * 0.55, y = abs(p.y - 308.0) - 3.6, there = max(u_side, 1.0 - s), bd = max(max(130.0 - X, X - 246.0), y), ve = max(val(s), 0.0), w = 116.0 / 7.0, i = floor((X - 130.0) / w), f = (0.5 - abs(fract((X - 130.0) / w) - 0.5)) * w, lit = step((i + 0.5) / 7.0, ve + 0.001) * step(0.0, val(s));
    vec3 c = val(s) >= hotAt(s) ? CR : s < 0.5 ? AM : ST; put(ST, aa(max(bd, 1.0 - f)) * 0.26 * there); glow(c, max(bd, 0.0), 3.0, 0.14 * lit * there); put(c, aa(max(bd, 1.0 - f)) * lit * there);
    }
}`;
AT.black_unit_01 = { name: 'BLACK UNIT 01', shiftInk: false, corner: [494, 252], area: { x: 118, y: 140, w: 564, h: 186 }, num: 'bunum', lights: [[1, 0.52, 0.10], [0.86, 0.87, 0.88]],
    gear: [400, 268, 92], rev: [382, 316, 17], oil: [184, 288, 25], cool: [616, 288, 25], value: 'bunum', label: -24, small: 16, names: ['Oil', 'Coolant'], nameFont: 'mstext',
    still: [[432, 316.5, 'rpm']], fig: [20, (f) => { const a = -0.387 + 0.774 * f; return [400 + Math.sin(a) * 606, 802 - Math.cos(a) * 606]; }] };
/* ---- POCKET RACER 1989's: the cluster's 33 blocks as light, one green, square corners; hatched from the redline on; nothing flashes, nothing moves by itself ---- */
FX.pocket_racer = `float sq(vec2 q, vec2 h) { q = abs(q) - h; return max(q.x, q.y); }
void hud(vec2 p) {
    const vec3 GN = vec3(0.78, 0.96, 0.22), LOW = vec3(0.36, 0.52, 0.10);
    if (p.y < 200.0) {
        float w = 536.0 / 33.0, x = p.x - 132.0, i = floor(x / w), at = (i * 58.63 + 14.5) / 1898.5, lvl = u_rpm * 32.0 - i, lx = x - i * w; vec2 q = vec2(lx - 6.6, p.y - 167.0);
        if (i >= 0.0 && i < 33.0) {
            float d = sq(q, vec2(6.6, 13.0)), full = step(lx / 13.2, lvl) * step(0.001, lvl), hatch = step(u_red, at) * step(0.5, fract((q.x + q.y) / 7.0));
            put(LOW, aa(d) * max(step(-2.0, d), hatch)); put(GN, aa(d) * full);
        }
        float t = (p.x - 135.0) / 526.0; put(GN, aa(abs(p.y - 186.5) - 0.9) * step(0.0, t) * step(t, 1.0)); put(GN, aa(max(abs(p.y - 189.0) - 3.0, abs(fract(t * u_n + 0.5) - 0.5) / u_n * 526.0 - 1.2)) * step(-0.01, t) * step(t, 1.01));
    }
    if (p.y > 280.0) {
        float s = step(400.0, p.x), X = s > 0.5 ? 800.0 - p.x : p.x, there = max(u_side, 1.0 - s), i = floor((X - 130.0) / 17.0), ve = max(val(s), 0.0); vec2 q = vec2(X - 130.0 - i * 17.0 - 7.0, p.y - 308.0);
        if (i >= 0.0 && i < 7.0) { float d = sq(q, vec2(7.0, 5.0)); put(LOW, aa(d) * step(-1.8, d) * there); put(GN, aa(d) * there * step(i + 0.5, ve * 7.0) * step(0.0, val(s))); }
    }
}`;
AT.pocket_racer = { name: 'POCKET RACER 1989', shiftInk: false, ink: [0.78, 0.96, 0.22, 1], dim: [0.60, 0.78, 0.16, 1], hot: [0.78, 0.96, 0.22], corner: [494, 252], area: { x: 118, y: 140, w: 564, h: 186 }, num: 'pkfoot', gearNum: 'pkgear', lights: [[0.78, 0.96, 0.22], [0.78, 0.96, 0.22]],
    gear: [400, 252, 80], rev: [376, 316, 15], oil: [184, 288, 20], cool: [616, 288, 20], value: 'pkfoot', label: -21, small: 12, names: ['OIL', 'COOLANT'], nameFont: 'pkfoot',
    still: [[442, 316.5, 'RPM']], fig: [14, (f) => [135 + 526 * f, 202]] };
/* ---- ANYA's: two slanted wings of blades that fill from the left end to the right one, as glass: pale pink edges that glow, hot pink blades, white where the revs are, white shift marks;
 * past the shift point brighter and steady, it does not flash; no figure, nothing that moves by itself, no speed: BMW's own stands under the line ---- */
FX.anya = `void hud(vec2 p) {
    const vec3 PK = vec3(1.0, 0.16, 0.64), PL = vec3(1.0, 0.70, 0.86), LM = vec3(1.0, 0.90, 0.97);
    if (p.y < 226.0) {
    float ax = abs(p.x - 400.0), k = 0.60, s = (ax - 236.0 - k * (p.y - 162.0)) * 0.857, top = max(abs(p.y - 151.0) - 1.6, max(s - 1.6, 40.0 - ax)), leg = max(abs(s) - 1.6, max(151.0 - p.y, p.y - 222.0)), d = min(top, leg);
    vec3 edge = mix(PL, vec3(1.0), u_shift); glow(PK, d, 8.0, 0.55); put(edge, aa(d));
    float half_ = 224.0 + k * (p.y - 162.0), t = (p.x - 400.0 + half_) / (2.0 * half_), len = 2.0 * half_, n = u_n * 4.0, i = floor(t * n), at = (i + 0.5) / n;
    float bar = max(max(160.0 - p.y, p.y - 188.0), max(-t, t - 1.0) * len), bl = max(bar, (abs(fract(t * n) - 0.5) - 0.5) / n * len + 1.6), past = step(u_red, at), on = step(0.003, u_rpm) * step(i / n, u_rpm);
    put(mix(vec3(0.42, 0.16, 0.28), vec3(0.62, 0.02, 0.16), past), aa(bl) * 0.55);
    put(mix(mix(mix(vec3(0.72, 0.10, 0.38), PK, sat(at / u_red * 1.4)), PL, exp(-abs(u_rpm - at) * 26.0) * 0.8), vec3(1.0, 0.10, 0.44), max(past, u_shift)), aa(bl) * on);
    float m = max(abs(t - u_rpm) * len - 2.0, max(157.0 - p.y, p.y - 191.0)); glow(PL, m, 4.0, 0.4 * step(0.003, u_rpm)); put(vec3(1.0), aa(m) * step(0.003, u_rpm));
    // the shift marks between the two wings: from the outside in, lime; all pink past the shift point
    float j = floor(ax / 18.0), lx = ax - (j + 0.5) * 18.0, sg = p.x < 400.0 ? 1.0 : -1.0, ld = max(abs(lx - sg * (p.y - 151.0) * 0.5) - 5.6, abs(p.y - 151.0) - 3.4);
    if (j < 2.0) { float lit = max(u_shift, step(mix(u_red * 0.86, u_red - 0.045, 1.0 - j), u_rpm)); vec3 c = mix(LM, PK, u_shift); put(vec3(0.40, 0.44, 0.34), aa(ld) * 0.4); glow(c, ld, 1.8, 0.35 * lit); put(c, aa(ld) * lit); }
    }
    if (p.y > 280.0) {
    float s = step(400.0, p.x), X = (s > 0.5 ? 800.0 - p.x : p.x) + (308.0 - p.y) * 0.6, y = abs(p.y - 308.0) - 3.2, there = max(u_side, 1.0 - s), bd = max(max(130.0 - X, X - 246.0), y), ve = max(val(s), 0.0), g = 1.0 - aa(abs(fract((X - 130.0) / 29.0 + 0.5) - 0.5) * 29.0 - 1.2) * step(134.0, X) * step(X, 242.0);
    vec3 c = val(s) >= hotAt(s) ? u_hot : s < 0.5 ? PK : PL;
    put(c * 0.45, aa(bd) * 0.5 * there * g); put(c, there * g * aa(max(bd, X - 130.0 - 116.0 * ve)) * step(0.0, val(s)));
    }
}`;
AT.anya = { name: 'PINK RACER ANYA', shiftInk: false, corner: [494, 252], area: { x: 118, y: 140, w: 564, h: 186 }, num: 'mrnum', lights: [[1, 0.16, 0.64], [1, 0.55, 0.82]],
    gear: [400, 262, 101], rev: [382, 316, 17], oil: [184, 288, 25], cool: [616, 288, 25], value: 'msnum', label: -24, small: 16, names: ['Oil', 'Coolant'], nameFont: 'mstext',
    still: [[432, 316.5, 'rpm']], fig: [17, (f) => [400 - 238 + 476 * f, 204]] };

/* ---- ID7 M's (1.21.0): the head of its rails lying down: a white line with the marks pointing out of it, the way run pale behind the red mark, the red grid before it, the yellow and red
 * zone; slim leaning bars for oil and coolant. Past the shift point brighter and steady, it does not flash ---- */
FX.id7_m = `void hud(vec2 p) {
    const vec3 W1 = vec3(0.97, 0.98, 1.0), CR = vec3(1.0, 0.08, 0.10), YE = vec3(1.0, 0.74, 0.05);
    vec2 q = p - vec2(400.0, 802.0); float R = length(q), r = R - 162.0;
    if (r > 440.0 && p.y < 262.0) {
    float A = 0.387, a = an(q), t = (a + A) / (2.0 * A), len = 2.0 * A * R, in_ = max(-t, t - 1.0) * len, some = step(0.003, u_rpm);
    // the outer line, slit at every mark, and the marks: a loop pointing inwards
    float g = abs(fract(t * u_n + 0.5) - 0.5) / u_n * len, two = step(0.5, abs(mod(floor(t * u_n + 0.5), 2.0) - 0.0)), reach = mix(465.0, 472.0, two);
    float rim = max(max(484.0 - r, r - 490.0), in_ - 2.0), tick = max(g - mix(1.2, 3.4, sat((r - reach) / 20.0)), max(reach - r, max(r - 487.0, in_ - 3.0)));
    glow(W1, rim, 2.5, 0.14); put(W1, aa(max(rim, 1.0 - g))); put(W1, aa(max(tick, 0.7 - g - 2.0 * step(r, reach + 6.0))));
    // the zone, the band and the way run
    float zone = max(max(476.5 - r, r - 481.0), in_), band = max(max(452.0 - r, r - 474.0), in_), run = max(band, (t - u_rpm) * len);
    put(YE, aa(max(zone, max((u_red - 0.0688 - t) * len, (t - u_red) * len))) * 0.95); put(CR, aa(max(zone, (u_red - t) * len)) * mix(0.85, 1.0, u_shift));
    put(vec3(0.60, 0.62, 0.66), aa(abs(r - 451.0) - 0.7) * step(in_, 0.0) * 0.8); put(vec3(0.62, 0.64, 0.68), aa(run) * 0.42 * some);
    float f = sat(1.0 - (t - u_rpm) * len / 60.0) * step(u_rpm, t); vec2 z = vec2(t * len, r) / 5.0, w = abs(fract(z) - 0.5) * 5.0; put(CR, aa(band) * f * (0.16 + 0.75 * sat(1.9 - length(w))) * some);
    float n = max(band, abs(t - u_rpm) * len - 4.2); glow(CR, n, 4.0, (0.40 + 0.20 * u_shift) * some); put(mix(CR, vec3(1.0, 0.45, 0.40), u_shift), aa(n) * some);
    }
    if (p.y > 280.0) {
    float s = step(400.0, p.x), x = s > 0.5 ? 800.0 - p.x : p.x, X = x - (308.0 - p.y) * 0.55, y = abs(p.y - 308.0) - 2.8, there = max(u_side, 1.0 - s), bd = max(max(130.0 - X, X - 246.0), y), ve = max(val(s), 0.0);
    vec3 c = val(s) >= hotAt(s) ? CR : W1; put(vec3(0.55, 0.57, 0.62), aa(bd) * 0.42 * there); glow(c, max(bd, X - 130.0 - 116.0 * ve), 3.0, 0.16 * there * step(0.0, val(s))); put(c, there * aa(max(bd, X - 130.0 - 116.0 * ve)) * step(0.0, val(s)));
    }
}`;
AT.id7_m = Object.assign({}, AT.black_unit_01, { name: 'ID7 M', num: 'idbig', value: 'idnum', lights: [[1, 1, 1], [1, 0.08, 0.10]], gear: [400, 262, 84], fig: [19, (f) => { const a = -0.387 + 0.774 * f; return [400 + Math.sin(a) * 598, 802 - Math.cos(a) * 598]; }] });

const D = {};
Object.keys(AT).forEach((k) => { D[k] = Object.assign({ fs: HEAD + FX[k] + END }, AT[k]); });

/* the measuring frame (hud_scene.js frame_) */
const FRAME = `precision highp float;
varying vec2 v_uv;
uniform vec4 u_rect;
uniform float u_live;
uniform float u_rev;
uniform float u_px;
uniform float u_top;
void main() {
    vec2 p = u_rect.xy + v_uv * u_rect.zw;
    float i = floor(p.y / 20.0 + 0.5) * 20.0, side = mod(i, 40.0) < 10.0 ? 240.0 : 560.0, set = step(abs(i - u_top), 0.5);
    float set2 = clamp(0.5 - (abs(p.y - u_top) - 1.6) / u_px, 0.0, 1.0);
    float a = clamp(0.5 - (abs(p.y - i) - 0.7) / u_px, 0.0, 1.0) * step(26.0, abs(p.x - side)) * 0.55 * step(40.0, i);
    a = max(a, clamp(0.5 - (min(p.x - u_rect.x, u_rect.x + u_rect.z - p.x) - 1.5) / u_px, 0.0, 1.0) * 0.8);
    vec3 c = mix(vec3(0.75, 0.85, 1.0), vec3(0.25, 1.0, 0.45), max(set2, set));
    a = max(a, set2 * step(26.0, abs(p.x - side)));
    a *= u_live * smoothstep(0.0, 0.5, u_rev);
    gl_FragColor = vec4(c * a, a);
}`;
module.exports = { D, AREA, SEEN, FRAME };
