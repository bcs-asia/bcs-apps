// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 BCS Automotive Solutions
'use strict';
/*
 * BCS Cluster's pictures, as fragment shaders the cluster's own graphics chip draws: no picture files to send. Every
 * one ends in out4(): premultiplied, times u_live (the dead man's value, scene.js) and the start animation's u_rev.
 */
/* u_mvp, u_mv, u_m, u_v, u_p and u_normal are the renderer's own names (PROTOCOL.md "Shaders": mat4). A shader with one of them as anything else does not
 * compile on the car, and all it draws is missing there: up to 1.10.0 the fuel's and oil's level, the bars, the time played and the pages' dots
 * (their value was called u_v). tools/cluster_preview/fake_render.js refuses them as the car does. */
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

/* One line of writing, n glyphs at most, from a font's distance field. Not the renderer's own text layers: those cannot
 * follow u_live, so in 1.0.0 each number had an animation of its own, over a colour that is clear without it, and while
 * driving the numbers went out whenever one was made again. Here a number is as steady as the dials: its glyphs are one
 * uniform, sent whole. u_g, a glyph: its left and top in the layer, then x * 256 + w and y * 256 + h in the atlas.
 * figure: one of the rev counter's. Where the revs are (u_own: its place, how near counts), it turns white and grows.
 * near: M Road's instead: white for a third of the way to the next one, and never bigger. */
/* slant: 'glyph' or 'line', about the middle of which; u_slant: how far to the right a pixel up, and how much bolder */
const LABEL = (n, figure, grow, near, slant) => HEAD + `uniform sampler2D u_atlas;
${figure ? 'uniform float u_rpm;\nuniform vec2 u_own;' : ''}
uniform vec2 u_size;
uniform float u_s;
uniform float u_k;
uniform float u_at;
uniform float u_page;
uniform vec4 u_color;
uniform vec4 u_g[${n}];${n === 40 ? '\nuniform vec4 u_warn;' : ''}
${slant ? 'uniform vec2 u_slant;' : ''}
void main() {
    if (u_rev <= 0.0) { gl_FragColor = vec4(0.0); return; }
    vec2 p = v_uv * u_rect.zw, uv = vec2(-1.0);
    float near = ${near ? '1.0 - smoothstep(0.30, 0.45, abs(u_rpm - u_own.x) / u_own.y)' : figure ? 'smoothstep(u_own.y, 0.0, abs(u_rpm - u_own.x))' : '0.0'}, grow = 1.0${near ? '' : ' + ' + (grow || 0.45) + ' * near'};
    ${figure ? 'p = (p - u_rect.zw * 0.5) / grow + u_rect.zw * 0.5;' : ''}
    ${slant === 'line' ? 'p.x += (p.y - u_rect.w * 0.5) * u_slant.x;' : ''}
    float best = 0.0;        // (the soft margins of two glyphs overlap: each side goes to the nearer one)
    for (int i = 0; i < ${n}; i++) {
        vec4 g = u_g[i];
        vec2 o = floor(g.zw / 256.0), b = g.zw - o * 256.0, q = (p - g.xy) / u_s;${slant === 'glyph' ? ' q.x += (q.y - b.y * 0.5) * u_slant.x;' : ''}
        float in_ = min(q.x, b.x - q.x);
        if (in_ > best && q.y >= 0.0 && q.y < b.y) { best = in_; uv = o + q; }
    }
    float s = texture2D(u_atlas, max(uv, vec2(0.0)) / u_size).r * step(0.0, uv.x);
    vec3 ink = u_color.rgb;${n === 40 ? '        // (tyres.js: each quarter of the layer a tyre\'s: 2 low, orange, 3 very low, red)\n    { vec2 h = step(vec2(0.5), v_uv); float w = mix(mix(u_warn.x, u_warn.y, h.x), mix(u_warn.z, u_warn.w, h.x), h.y); ink = mix(ink, w > 2.5 ? vec3(1.0, 0.188, 0.204) : vec3(1.0, 0.588, 0.094), step(1.5, w)); }' : ''}
    out4(mix(ink, vec3(1.0), near), u_color.a * sat((s - ${slant ? '(0.5 + u_slant.y)' : '0.5'}) * u_k * grow + 0.5) * u_page * smoothstep(u_at, u_at + 0.16, u_rev));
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

/* Strips, one shader for three (the renderer lets 16 new ones to the cluster at once). u_kind 0: the time played (u_fill.x); 1: the pages' dots (u_at of
 * u_count); 2: four bars under one another, a value each (u_fill, 0 to 1; under 0: not known), red where u_c is 1 */
const STRIPS = HEAD + `uniform float u_kind;
uniform vec4 u_fill;
uniform vec4 u_c;
uniform float u_at;
uniform float u_count;
uniform float u_page;
uniform vec3 u_accent;
void main() {
    vec2 p = v_uv * u_rect.zw;
    vec3 c; float a;
    if (u_kind < 0.5) {
        float y = p.y - u_rect.w * 0.5, t = p.x / u_rect.z, k = aa(length(vec2(p.x - clamp(u_fill.x, 0.012, 0.988) * u_rect.z, y)) - 6.5);
        a = max(aa(max(abs(y) - 3.0, max(2.0 - p.x, p.x - u_rect.z + 2.0))), k);
        c = mix(mix(vec3(0.20, 0.235, 0.275), u_accent, step(t, u_fill.x)), vec3(1.0), k);
    } else if (u_kind < 1.5) {
        float f = p.x / 40.0, i = floor(f), d = skew(vec2(fract(f) * 40.0, p.y), vec2(20.0, u_rect.w * 0.5), vec2(13.0, 2.5), 0.5);
        c = mix(vec3(0.36, 0.46, 0.52), u_accent, step(abs(i - u_at), 0.5));
        a = aa(d) * step(i, u_count - 0.5);
    } else {
        float h = u_rect.w * 0.25, i = floor(p.y / h), y = p.y - (i + 0.5) * h, x = p.x + 0.6 * y - 6.0, w = u_rect.z - 12.0;
        float v = i < 0.5 ? u_fill.x : i < 1.5 ? u_fill.y : i < 2.5 ? u_fill.z : u_fill.w, r = i < 0.5 ? u_c.x : i < 1.5 ? u_c.y : i < 2.5 ? u_c.z : u_c.w;
        float on = step(x, w * v);
        c = mix(vec3(0.20, 0.26, 0.34), mix(u_accent, vec3(0.98, 0.20, 0.24), r), on);
        a = aa(max(abs(y) - 7.0, max(-x, x - w) * 0.86)) * mix(0.75, 1.0, on);
    }
    out4(c, a * u_page * smoothstep(0.6, 1.0, u_rev));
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

/* the shift lights, two lines of eight at the head: there from u_from on, filled yellow from their outer ends in, the inner two red; past u_to all of
 * them red, flashing (u_flash, scene.js _shift). u_l, u_r: the left and the right line, from its outer end to its inner one; u_y: middle, half height */
const SHIFT = HEAD + `uniform float u_rpm;
uniform float u_from;
uniform float u_to;
uniform float u_flash;
uniform vec2 u_l;
uniform vec2 u_r;
uniform vec2 u_y;
void main() {
    vec2 p = u_rect.xy + v_uv * u_rect.zw;
    if (u_rpm < u_from) { gl_FragColor = vec4(0.0); return; }
    float y = p.y - u_y.x, x = p.x + 0.6 * y, mid = (u_l.y + u_r.y) * 0.5, w = u_l.y - u_l.x, t = (x < mid ? x - u_l.x : u_r.x - x) / w, i = floor(t * 8.0);
    float in_ = max(abs(y) - u_y.y, max(-t, t - 1.0) * w * 0.86), gap = (0.5 - abs(fract(t * 8.0) - 0.5)) * w / 8.0;
    float cell = max(in_, (1.3 - gap) * 0.86), full = step(u_to, u_rpm), lvl = (u_rpm - u_from) / max(u_to - u_from, 0.001) * 8.0;
    vec3 k = i > 5.5 ? vec3(1.0, 0.10, 0.10) : vec3(1.0, 0.80, 0.08), c = mix(vec3(0.42, 0.45, 0.50), k, step(i, lvl));
    c = mix(c, vec3(1.0, 0.03, 0.05), full);
    float a = mix(aa(cell), aa(in_) * u_flash, full), glow = full * u_flash * 0.55 * exp(-max(in_, 0.0) / 5.0);
    c *= 1.0 + 0.12 * (1.0 - abs(y) / u_y.y);
    out4(c, max(a, glow) * smoothstep(0.6, 0.9, u_rev));
}`;

module.exports = { HEAD, SHIFT, LABEL, GMETER, STRIPS, PICTURE };
