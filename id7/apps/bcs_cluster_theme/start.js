// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 BCS Automotive Solutions
'use strict';
/*
 * The M start animation of the M themes (blue) and of ID7 M (DARK: black), after the owner's video (2026-12-25), drawn by one shader of BCS's own: no film, no pictures but the
 * emblem's letter (mark_start.js). Its seconds are u_start, moved from scene.js; at 0 and from END on it draws nothing.
 *   0.0  three stripes sweep in and open until all is blue        1.7  the emblem's shapes, huge, blue on blue, drifting; two flashes
 *   4.8  slanted cuts close it to black                           5.5  a thin line draws a frame
 *   6.0  the emblem in a blue glow, its stripes in colour         7.7  GAUGES: the theme's own start; the emblem fades before anything stands in its place (u_gone)
 * Since 1.13.4 (the owner, 2026-12-25) it covers the whole panel (H), BMW's belt and airbag lamps at the foot too: only standing in P, and they are free again as it ends or is
 * broken off. The picture ends above a black strip at the foot (msport.js STRIP). Not BMW's gear window in it (WINDOW); and the lamps the cluster draws over this panel, the parking brake's, stay lit over it.
 */
const S = require('./shaders');
const GAUGES = 7.7, END = 8.7, H = 720;
const look = (o) => S.HEAD + require('./msport').WINDOW + `uniform float u_start;
uniform vec2 u_gone;
uniform sampler2D u_tex;
float on(float a, float b) { return smoothstep(a, b, u_start); }
float band(float s, float a, float b) { return aa(max(a - s, s - b) * 0.92); }
/* the letter, how far outside it in its heights */
float letter(vec2 e) { return (0.5 - texture2D(u_tex, (e + 0.15) / vec2(1.726, 1.2945)).r) * 0.24; }
void main() {
    float t = u_start;
    if (t <= 0.0 || t >= ${END}) { gl_FragColor = vec4(0.0); return; }
    vec2 p = u_rect.xy + v_uv * u_rect.zw;
    float foot = above(p);
    if (t < 5.5) p.y += 24.0;      // (the big M in the middle of what is left above the strip; the small emblem is there already)
    float s = p.x + 0.416 * (p.y - 360.0), back = on(0.0, 0.10) * (1.0 - on(7.62, 7.70));
    vec3 c = vec3(0.0);
    vec3 sky = vec3(0.36, 0.68, 0.95), blue = vec3(0.035, 0.085, 0.47), red = vec3(0.86, 0.09, 0.11);
    if (t < 5.5) {
        // all blue, darker to the edges
        vec2 v = (p - vec2(960.0, 335.0)) / vec2(1250.0, 580.0);
        ${o.deep}
        if (t < 1.4) {
            float g = on(0.05, 0.50), w = on(0.40, 1.25); w *= w;
            float e1 = 760.0 - 70.0 * g - 1700.0 * w, e2 = 760.0 + 210.0 * on(0.12, 0.55) + 2000.0 * w, e0 = e1 - 340.0 * g - 700.0 * w, e3 = e2 + 270.0 * on(0.20, 0.60) + 700.0 * w;
            float shade = 0.72 + 0.42 * (1.0 - p.y / 720.0);
            c = sky * shade * band(s, e0, e1) + ${o.middle} * step(e1, s) * step(s, e2) + red * shade * band(s, e2, e3) * step(e2, s);
            c *= aa(p.y - 735.0 * on(0.0, 0.38));
        } else c = deep;
        if (t > 1.5) {
            // the far stripes and the emblem's shapes slide in from the left, then drift; the nearer the faster
            float in_ = 1.0 - on(1.55, 2.30), far = s + (t - 2.3) * 16.0 + in_ * 1500.0, go = on(1.55, 1.9);
            c += ${o.far} * go * (band(far, 60.0, 560.0) + 0.8 * band(far, 1480.0, 1960.0) + 0.6 * band(far, 250.0, 400.0));
            vec2 e = (p - vec2(790.0 - (t - 2.3) * 26.0 - in_ * 900.0, 80.0)) / 530.0;
            float k = (e.x + 0.416 * e.y - 0.416) / 0.3485, m = aa(letter(e) * 530.0), i = floor(k), f = fract(k);
            float st = step(-3.0, k) * step(k, 0.0) * step(0.0, e.y) * step(e.y, 1.0) * sat(min(f, 1.0 - f) * 184.7 - 6.0);
            c += ${o.shapes} * go * (m * (0.75 + 0.35 * e.y) + st * (i > -1.5 ? 0.35 : 0.7));
            // the flashes: over the stripes, then the letter; and a glint as they come
            float a = t - 4.18, b = exp(-abs(t - 4.52) * (t < 4.52 ? 30.0 : 13.0));
            c += ${o.sweep} * st * step(0.0, a) * exp(-pow((k + 3.0 - a * 11.0) * 1.3, 2.0));
            c = mix(c, vec3(0.96, 0.98, 1.0), m * b * step(4.35, t));
            c += vec3(0.75, 0.85, 1.0) * band(s, 1010.0 + (t - 1.6) * 260.0, 1015.0 + (t - 1.6) * 260.0) * on(1.55, 1.65) * (1.0 - on(1.85, 2.15));
        }
        if (t > 4.8) { float q = on(4.80, 5.45); c *= band(s, mix(-500.0, 430.0, q), mix(1040.0, 430.0, q)) + band(s, mix(1040.0, 1540.0, q), mix(2500.0, 1540.0, q)); }
    } else {
        // the line: along the head from the left, down, and back along the foot
        if (t < 6.4) {
            float x0 = 1120.0 * on(5.80, 6.05), x1 = 1120.0 * on(5.50, 5.82), x2 = 1120.0 * (1.0 - on(5.92, 6.12));
            float l = max(aa(max(abs(p.y - 250.0) - 0.8, max(x0 - p.x, p.x - x1))), max(aa(max(abs(p.x - 1120.0) - 0.8, max(250.0 - p.y, p.y - mix(250.0, 380.0, on(5.80, 5.92))))), aa(max(abs(p.y - 380.0) - 0.8, max(x2 - p.x, p.x - 1120.0)))) * step(5.80, t));
            c += vec3(0.80, 0.86, 1.0) * l * (1.0 - on(6.10, 6.38));
        }
        if (t > 5.95 && abs(p.x - 960.0) < 420.0 && abs(p.y - 315.0) < 270.0) {
            vec2 e = (p - vec2(935.0, 250.0)) / 130.0;
            float k = (e.x + 0.416 * e.y - 0.416) / 0.3485, sd = letter(e) * 130.0, i = floor(k), f = fract(k), gone = 1.0 - on(u_gone.x, u_gone.y);
            float r = length((p - vec2(975.0, 315.0)) / vec2(300.0, 215.0)), glow = sat(1.0 - r); glow *= glow * (3.0 - 2.0 * glow);
            c += ${o.glow} * glow * on(6.10, 6.30) * (1.0 - 0.60 * exp(-pow((t - 6.42) * 11.0, 2.0))) * (1.0 - on(6.95, 7.40));
            // fine slanted lines where the stripes will be
            float near = abs(fract(k + 0.5) - 0.5) * 45.3 * 0.92, hair = aa(near - 0.7) * step(-3.3, k) * step(k, -0.7) * smoothstep(-1.4, -0.4, e.y) * smoothstep(1.9, 0.9, e.y);
            c = max(c, ${o.hair} * hair * on(5.95, 6.12) * (1.0 - on(6.55, 6.95)));
            // the stripes, light blue, dark blue, red: each a little lower and later than the one before
            if (k > -3.0 && k < 0.0) {
                float j = i + 3.0, y = e.y - 0.26 * j, a = smoothstep(-0.55, -0.10, y) * smoothstep(1.08, 0.62, y) * on(6.25 + 0.13 * j, 6.60 + 0.13 * j);
                vec3 q = j < 0.5 ? sky : j < 1.5 ? vec3(0.06, 0.22, 0.72) : red;
                c = mix(c, q * (0.80 + 0.35 * f), a * sat(min(f, 1.0 - f) * 41.0 + 0.2));
            }
            // the letter: white, then its outline alone
            float fill = aa(sd) * on(6.02, 6.12) * (1.0 - on(6.85, 7.25)), line = aa(abs(sd + 1.9) - 1.7) * on(6.70, 7.05);
            c = mix(c, vec3(0.93, 0.95, 1.0), fill); c = mix(c, mix(vec3(0.96, 0.97, 1.0), vec3(0.60, 0.65, 0.75), sat(e.y)), line);
            c *= gone;
        }
    }
    c = min(c, vec3(1.0)) * foot;
    p = u_rect.xy + v_uv * u_rect.zw;
    float a = max(back, max(c.r, max(c.g, c.b))) * gearFree(p);
    out4(c / max(a, 0.004), a);
}`;
/* the M themes' own: all blue */
const BLUE = {
    deep: 'vec3 deep = blue * (1.12 - 0.75 * dot(v, v));', middle: 'deep',
    far: 'vec3(0.045, 0.11, 0.28)', shapes: 'vec3(0.07, 0.20, 0.36)', sweep: 'vec3(0.90, 0.95, 1.0)', glow: 'vec3(0.09, 0.17, 0.80)', hair: 'vec3(0.62, 0.70, 0.95)'
};
/* ID7 M's (the owner, 2026-12-26: "a black version instead of blue"): the same film on black lacquer, graphite shapes, a silver glow. Blue is only in the M's own three colours:
 * its dark blue goes out beside the light blue as the black opens, and the flash over the huge stripes lights each in its own colour */
const BLACK = {
    deep: `float sheen = exp(-pow((s - 760.0 - (t - 1.4) * 70.0) / 520.0, 2.0));
        vec3 deep = vec3(0.030, 0.032, 0.037) * (1.10 - 0.75 * dot(v, v)) + vec3(0.040, 0.042, 0.048) * sheen * (1.05 - 0.75 * p.y / 720.0);`,
    middle: 'mix(deep, vec3(0.06, 0.22, 0.72) * shade, band(s, e1 - 2.0, e1 + 330.0 * g * (1.0 + w)))',
    far: 'vec3(0.050, 0.052, 0.058)', shapes: 'vec3(0.125, 0.130, 0.142)', sweep: '(i < -2.5 ? sky : i < -1.5 ? vec3(0.08, 0.27, 0.86) : red) * 1.12', glow: 'vec3(0.30, 0.31, 0.34)', hair: 'vec3(0.74, 0.76, 0.80)'
};
const FS = look(BLUE), FS_BLACK = look(BLACK);
/* its layer, over all the theme's; gone: when the emblem fades, from and to. Made by scene.js _build(); not seen until _start() */
function build(s, fx, gone, fs) {
    const M = require('./mark_start'), cr = s.cr, tex = cr.asset({ target: 'panel', format: 'r8', w: M.w, h: M.h, sampling: 'bilinear' });
    cr.pixels(tex, null, require('zlib').inflateSync(Buffer.from(M.px, 'base64')));
    cr.bind(fx('start', { x: 0, y: 0, w: 1920, h: H }, 9, fs || FS, { u_gone: gone }, ['start']), 'u_tex', tex);
    s.L.start.off = true;
}
/* the same, black: a theme's START (scene.js) */
const DARK = { GAUGES, END, H, FS: FS_BLACK, build: (s, fx, gone) => build(s, fx, gone, FS_BLACK) };
module.exports = { build, FS, DARK, GAUGES, END, H };
