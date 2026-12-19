// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 BCS Automotive Solutions
'use strict';
/*
 * BCS Cluster's pictures, as fragment shaders the cluster's own graphics chip draws: no picture files to send. Every
 * one ends in out4(): premultiplied, times u_live (the dead man's value, scene.js) and the start animation's u_rev.
 */
const HEAD = `precision highp float;
varying vec2 v_uv;
uniform vec4 u_rect;
uniform float u_live;
uniform float u_rev;
float sat(float v) { return clamp(v, 0.0, 1.0); }
float aa(float d) { return sat(0.5 - d); }
float box(vec2 p, vec2 c, vec2 h) { vec2 q = abs(p - c) - h; return max(q.x, q.y); }
float skew(vec2 p, vec2 c, vec2 h, float k) { p.x += (p.y - c.y) * k; return box(p, c, h); }
void out4(vec3 c, float a) { a *= u_live; gl_FragColor = vec4(c * a, a); }
`;

/* the ground, drawn once into a canvas: the dark, a light behind the middle, the two side fields */
const GROUND = HEAD + `uniform vec3 u_bg;
uniform vec3 u_glow;
uniform vec3 u_accent;
uniform vec4 u_left;
uniform vec4 u_right;
vec3 ground(vec2 p) { vec2 g = (p - vec2(960.0, 350.0)) / vec2(820.0, 380.0); return mix(u_bg, u_glow, 0.85 * exp(-2.2 * dot(g, g))); }
const vec3 LIFT = vec3(0.016, 0.020, 0.026);
float field(vec2 p, vec4 r, float s) {
    vec2 c = r.xy + r.zw * 0.5, q = p - c;
    q.x *= s;
    float d = max(box(p, c, r.zw * 0.5), (q.x + q.y - (r.z * 0.5 + r.w * 0.5 - 48.0)) * 0.7071);
    return d;
}
void main() {
    vec2 p = u_rect.xy + v_uv * u_rect.zw;
    vec3 c = ground(p);
    float l = field(p, u_left + vec4(-18.0, -8.0, 36.0, 20.0), 1.0), r = field(p, u_right + vec4(-18.0, -8.0, 36.0, 20.0), -1.0), d = min(l, r);
    c += LIFT * sat(0.5 - d / 1.5);
    float edge = sat(1.0 - abs(d + 1.5) / 1.8);
    float fadeIn = l < r ? sat((p.x - u_left.x) / 560.0) : sat((u_right.x + u_right.z - p.x) / 560.0);
    c = mix(c, u_accent, edge * (0.06 + 0.34 * fadeIn));
    float a = 1.0 - smoothstep(0.0, 22.0, p.y - 612.0);
    gl_FragColor = vec4(c * a, a);
}`;

/* the ground on the cluster: opens from the middle with a thin light at its edge (u_rev 0 to 1) */
const OPEN = HEAD + `uniform sampler2D u_tex;
uniform vec3 u_accent;
void main() {
    vec4 t = texture2D(u_tex, v_uv);
    float x = abs(v_uv.x - 0.5) * 2.0, e = u_rev * 1.16;
    float m = smoothstep(e, e - 0.14, x) * step(0.001, u_rev);
    float light = exp(-abs(x - e + 0.05) * 46.0) * sat((1.0 - u_rev) * 5.0) * step(0.001, u_rev);
    gl_FragColor = (vec4(t.rgb * m + u_accent * light * 0.8 * t.a, t.a * max(m, light * 0.8))) * u_live;
}`;

/* the rev counter; u_rpm, u_red, u_shift: fractions of its scale. KIND: themes.js */
const TACH = (kind) => HEAD + `uniform float u_rpm;
uniform float u_red;
uniform float u_n;
uniform vec3 u_low;
uniform vec3 u_high;
uniform vec3 u_hot;
vec3 tone(float t) { return t >= u_red ? u_hot : mix(u_low, u_high, smoothstep(0.25, u_red, t)); }
vec3 rest(float t) { return t >= u_red ? u_hot * 0.24 : vec3(0.085, 0.105, 0.130); }
void main() {
    vec2 p = v_uv * u_rect.zw;
    float now = u_rpm * smoothstep(0.35, 1.0, u_rev), on = smoothstep(0.30, 0.75, u_rev);
` + [
    // wings: 26 slanted blades a side from the outside in, rising and growing towards the middle
    `    float d = abs(p.x - u_rect.z * 0.5), s = 22.0;
    float f = (706.0 - d) / s, i = floor(f), t = (i + 0.5) / 27.0;
    float u = 1.0 - t, top = 8.0 + 62.0 * u * u, h = 16.0 + 46.0 * t * t;
    float x = (fract(f) - 0.5) * s;
    float k = (p.y - top) / h;
    x += (k - 0.5) * 7.0;
    float a = aa(max(abs(x) - 7.6, abs(p.y - top - h * 0.5) - h * 0.5));
    a *= step(0.0, i) * step(i, 26.0);
    float lit = step(t, now) * step(0.004, now);
    vec3 c = mix(rest(t), tone(t) * (1.0 - 0.28 * k), lit);
    float line = aa(abs(p.y - top - h - 7.0) - 1.0) * step(0.0, f) * step(f, 27.0);
    c = mix(c, t >= u_red ? u_hot : u_low, line * (1.0 - a));
    out4(c, max(a, line * 0.75) * on);
`,
    // ring: 270 degrees from the lower left, a bright end
    `    vec2 q = p - u_rect.zw * 0.5;
    float r = length(q), ang = atan(q.y, q.x) * 57.29578 - 135.0;
    ang = ang < 0.0 ? ang + 360.0 : ang;
    float t = ang / 270.0, in270 = step(t, 1.0), arc = ang * 0.0174533 * r;
    float ring = aa(abs(r - 248.0) - 12.0) * in270;
    float len = 4.712389 * r, e = abs(t - now) * len;
    float lit = step(t, now);
    vec3 c = mix(rest(t), tone(t), lit);
    c = mix(c, vec3(1.0), sat(1.0 - e / 5.0) * step(0.004, now));
    float n = t * u_n, tick = abs(n - floor(n + 0.5)) / u_n * len;
    float major = aa(tick - 1.6) * aa(abs(r - 224.0) - 7.0) * step(t, 1.004);
    float m2 = t * u_n * 2.0, tick2 = abs(m2 - floor(m2 + 0.5)) / (u_n * 2.0) * len;
    float minor = aa(tick2 - 0.9) * aa(abs(r - 227.0) - 4.0) * step(t, 1.004) * 0.6;
    float halo = exp(-abs(r - 248.0) * 0.10) * 0.22 * lit * in270;
    float mk = max(major, minor);
    c = mix(c, t >= u_red - 0.002 ? u_hot : vec3(0.75, 0.80, 0.86), mk * (1.0 - ring));
    float a = max(ring, mk);
    out4(mix(tone(t), c, sat(a * 4.0)), max(a, halo) * on);
`,
    // bar: 72 slanted blocks
    `    float s = u_rect.z / 72.0, f = (p.x + (p.y - u_rect.w * 0.5) * 0.28) / s, i = floor(f), t = (i + 0.5) / 72.0;
    float x = (fract(f) - 0.5) * s;
    float a = aa(max(abs(x) - 9.4, abs(p.y - u_rect.w * 0.5) - 25.0)) * step(0.0, i) * step(i, 71.0);
    float lit = step(t, now) * step(0.004, now);
    out4(mix(rest(t), tone(t) * (1.06 - 0.34 * v_uv.y), lit), a * on);
`,
    // ramp: 64 blades, each higher than the last
    `    float s = u_rect.z / 64.0, f = (p.x + (p.y - u_rect.w) * 0.25) / s, i = floor(f), t = (i + 0.5) / 64.0;
    float x = (fract(f) - 0.5) * s, h = 12.0 + 56.0 * pow(t, 1.5);
    float a = aa(max(abs(x) - 10.4, u_rect.w - h - p.y)) * step(0.0, i) * step(i, 63.0);
    float lit = step(t, now) * step(0.004, now);
    vec3 c = t >= u_red ? u_hot : t >= u_red - 0.14 ? u_high : u_low;
    out4(mix(rest(t), c, lit), a * on);
`][kind] + '}';

/* the gear's plate; u_shift 1: past the shift point */
const PLATE = (kind) => HEAD + `uniform float u_shift;
uniform vec3 u_hot;
uniform vec3 u_accent;
uniform vec3 u_low;
void main() {
    vec2 p = v_uv * u_rect.zw, c = u_rect.zw * 0.5, q = abs(p - c);
    float on = smoothstep(0.35, 0.8, u_rev);
` + [
    `    float d = box(p, c, c - 3.0);
    float edge = aa(abs(d + 1.5) - 1.5);
    out4(u_hot, max(edge, 0.9) * aa(d) * u_shift * on);
`,
    // a square with its upper left and lower right corners cut, a BCS-blue foot
    `    vec2 r = p - c;
    float d = max(box(p, c, c - 4.0), (abs(r.x + r.y) - (c.x + c.y - 46.0)) * 0.7071);
    float edge = aa(abs(d + 1.5) - 1.5), foot = aa(abs(p.y - u_rect.w + 8.0) - 3.0) * aa(d);
    vec3 f = mix(vec3(0.030, 0.045, 0.064), u_hot, u_shift);
    vec3 col = mix(f, mix(u_accent, u_hot, u_shift), max(edge * 0.75, foot));
    out4(col, aa(d) * on);
`,
    `    float d = skew(p, c, vec2(c.x - 24.0, c.y - 2.0), 0.17);
    out4(mix(u_low, u_hot, u_shift), aa(d) * on);
`][kind] + '}';

/* four thin bars at the right, a value each (u_v 0-1; under 0: none), a mark where each turns hot (u_mark) */
const BARS = HEAD + `uniform vec4 u_v;
uniform vec4 u_mark;
uniform vec3 u_low;
uniform vec3 u_hot;
void main() {
    vec2 p = v_uv * u_rect.zw;
    float row = u_rect.w / 4.0, f = p.y / row, i = floor(f);
    float v = i < 0.5 ? u_v.x : i < 1.5 ? u_v.y : i < 2.5 ? u_v.z : u_v.w;
    float m = i < 0.5 ? u_mark.x : i < 1.5 ? u_mark.y : i < 2.5 ? u_mark.z : u_mark.w;
    float y = fract(f) * row - 78.0, x = p.x + y * 0.5, w = u_rect.z - 10.0, t = (x - 5.0) / w;
    float a = aa(max(abs(y) - 4.0, max(5.0 - x, x - 5.0 - w)));
    float on = smoothstep(0.55, 1.0, u_rev), lit = step(t, max(v, 0.0) * on);
    vec3 c = mix(vec3(0.11, 0.135, 0.165), v >= m ? u_hot : u_low, lit);
    c = mix(c, u_hot, (1.0 - lit) * step(m, t) * 0.4);
    out4(c, a * on);
}`;

/* G-force: rings at 0.5 and 1 g, the dot (u_g: right, down, in g; full scale 1.25), the peak's ring */
const GMETER = HEAD + `uniform vec3 u_g;
uniform float u_peak;
uniform float u_page;
uniform vec3 u_accent;
uniform vec3 u_hot;
void main() {
    vec2 q = (v_uv - 0.5) * u_rect.zw;
    float R = u_rect.z * 0.5 - 6.0, r = length(q), g1 = R / 1.25;
    float line = max(aa(abs(r - g1) - 1.0) * 0.85, aa(abs(r - g1 * 0.5) - 0.8) * 0.5);
    line = max(line, aa(abs(r - R) - 1.6));
    float cross = max(aa(abs(q.x) - 0.7), aa(abs(q.y) - 0.7)) * aa(r - R) * 0.35;
    vec3 c = vec3(0.50, 0.57, 0.65);
    float a = max(line, cross), disc = aa(r - R) * 0.55;
    c = mix(vec3(0.020, 0.028, 0.040), c, sat(a / max(a, 0.001)) * a);
    a = max(a, disc);
    float pk = aa(abs(r - min(u_peak, 1.25) * g1) - 1.2) * step(0.05, u_peak);
    c = mix(c, u_hot, pk * 0.85); a = max(a, pk * 0.85);
    vec2 at = u_g.xy * g1;
    at *= min(1.0, (R - 14.0) / max(length(at), 0.001));
    float seg = length(q - at * clamp(dot(q, at) / max(dot(at, at), 0.001), 0.0, 1.0));
    float tail = aa(seg - 2.0) * 0.7;
    c = mix(c, u_accent, tail); a = max(a, tail);
    float dd = length(q - at), halo = exp(-dd * 0.09) * 0.5;
    c = mix(c, u_accent, halo); a = max(a, halo * aa(r - R));
    float dot_ = aa(dd - 13.0);
    c = mix(c, mix(vec3(1.0), u_accent, smoothstep(5.0, 9.0, dd)), dot_); a = max(a, dot_);
    out4(c, a * u_page * smoothstep(0.6, 1.0, u_rev));
}`;

/* a picture with its upper left and lower right corners cut (the album); u_has 0: a note */
const COVER = HEAD + `uniform sampler2D u_tex;
uniform float u_has;
uniform float u_page;
uniform vec3 u_accent;
void main() {
    vec2 p = v_uv * u_rect.zw, c = u_rect.zw * 0.5, r = p - c;
    float d = max(box(p, c, c - 1.0), (abs(r.x + r.y) - (c.x + c.y - 34.0)) * 0.7071);
    vec3 t = texture2D(u_tex, v_uv).rgb;
    float n = min(length((r - vec2(-24.0, 34.0)) / vec2(1.2, 1.0)) - 17.0, length((r - vec2(36.0, 22.0)) / vec2(1.2, 1.0)) - 17.0);
    n = min(n, min(box(r, vec2(-7.0, -8.0), vec2(4.0, 42.0)), box(r, vec2(53.0, -20.0), vec2(4.0, 42.0))));
    n = min(n, box(vec2(r.x, r.y + (r.x - 23.0) * 0.2), vec2(23.0, -50.0), vec2(34.0, 10.0)));
    vec3 none = mix(vec3(0.055, 0.075, 0.100), u_accent * 0.85, aa(n));
    out4(mix(none, t, u_has), aa(d) * u_page * smoothstep(0.6, 1.0, u_rev));
}`;

/* the time played, and the dots of the pages (u_at, u_count) share one shader each */
const LINE = HEAD + `uniform float u_v;
uniform float u_page;
uniform vec3 u_accent;
void main() {
    vec2 p = v_uv * u_rect.zw;
    float y = p.y - u_rect.w * 0.5, a = aa(max(abs(y) - 3.0, max(2.0 - p.x, p.x - u_rect.z + 2.0)));
    float t = p.x / u_rect.z, k = aa(length(vec2(p.x - clamp(u_v, 0.012, 0.988) * u_rect.z, y)) - 6.5);
    out4(mix(mix(vec3(0.20, 0.235, 0.275), u_accent, step(t, u_v)), vec3(1.0), k), max(a, k) * u_page * smoothstep(0.6, 1.0, u_rev));
}`;
const PIPS = HEAD + `uniform float u_at;
uniform float u_count;
uniform vec3 u_accent;
void main() {
    vec2 p = v_uv * u_rect.zw;
    float f = p.x / 40.0, i = floor(f);
    float d = skew(vec2(fract(f) * 40.0, p.y), vec2(20.0, u_rect.w * 0.5), vec2(13.0, 2.5), 0.5);
    out4(mix(vec3(0.24, 0.28, 0.33), u_accent, step(abs(i - u_at), 0.5)), aa(d) * step(i, u_count - 0.5) * smoothstep(0.6, 1.0, u_rev));
}`;

/* round the phone's map: the cut corner and a soft dark edge in the ground's colour; u_none 1: no map, all dark */
const MAPFRAME = HEAD + `uniform float u_none;
uniform float u_page;
uniform vec3 u_bg;
uniform vec3 u_glow;
uniform vec3 u_accent;
vec3 ground(vec2 p) { vec2 g = (p - vec2(960.0, 350.0)) / vec2(820.0, 380.0); return mix(u_bg, u_glow, 0.85 * exp(-2.2 * dot(g, g))); }
const vec3 LIFT = vec3(0.016, 0.020, 0.026);
void main() {
    vec2 p = v_uv * u_rect.zw, c = u_rect.zw * 0.5, r = p - c;
    float d = max(box(p, c, c - 3.0), (r.x + r.y - (c.x + c.y - 46.0)) * 0.7071);
    float outside = sat(0.5 + d), soft = smoothstep(-26.0, 0.0, d) * 0.75, edge = aa(abs(d + 1.2) - 1.2) * 0.55;
    float a = max(max(outside, soft), u_none);
    out4(mix(mix(ground(u_rect.xy + p) + LIFT, vec3(0.03, 0.042, 0.056), u_none * (1.0 - outside)), u_accent, edge), max(a, edge) * smoothstep(0.6, 1.0, u_rev) * max(u_page, 0.0));
}`;

/* a ready-made picture (the turn card, a title the fonts lack) on a dark plate (u_dark) */
const PICTURE = HEAD + `uniform sampler2D u_tex;
uniform float u_dark;
uniform float u_page;
void main() {
    vec4 t = texture2D(u_tex, v_uv);
    float a = t.a + u_dark * (1.0 - t.a);
    out4(t.rgb * t.a / max(a, 0.001), a * u_page * smoothstep(0.6, 1.0, u_rev));
}`;

module.exports = { GROUND, OPEN, TACH, PLATE, BARS, GMETER, COVER, LINE, PIPS, MAPFRAME, PICTURE };
