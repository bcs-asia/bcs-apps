// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 BCS Automotive Solutions
'use strict';
/*
 * The shutdown animation of both M themes (1.13.0), as the owner approved it in tools/cluster_preview/mockups_1.13.0/shutdown.html: the same times and shapes, in the
 * panel's pixels, by one shader a theme and one layer over all the others. Its seconds are u_end, moved from scene.js (_shut); at END the theme is hidden under it.
 *   M SPORT   0.0 the small gauges and the bottom line go out   0.18 two slanted shutters close, light blue and red   0.88 three stripes   0.98 they fold to a line
 *             1.3 the line goes out
 *   M ROAD    0.0 the panels go dark from the middle   0.2 the light runs down both rails   0.84 and in along the foot   1.12 three stripes, which fade
 * Since 1.13.4 it covers the whole panel while it plays, but BMW's gear window (msport.js WINDOW), its foot a black strip (STRIP). From END on, in the black that follows, only what the ground covers
 * (COVER): BMW's belt and airbag lamps are free again; its speed limit sign stays covered until the theme is gone.
 * While the theme shows, the layer is there with SMALL size, clear: so its shader is made ready long before it is needed, and costs nothing.
 */
const S = require('./shaders');
const END = 1.6, ENDS = { anya: 2.4 }, SMALL = { x: 956, y: 340, w: 4, h: 4 }, FULL = { x: 0, y: 0, w: 1920, h: 720 };
const HEAD = () => S.HEAD + require('./msport').COVER + require('./msport').WINDOW + `uniform float u_end;
float ss(float a, float b) { return smoothstep(a, b, u_end); }
/* p between a and b, both edges soft; and a light round it, so wide (the mockup's blur) */
float bar(float v, float a, float b) { return sat(v - a + 0.5) * sat(b - v + 0.5); }
float halo(float d, float w) { d = max(d, 0.0) / w; return 0.5 * exp(-1.44 * d - 1.07 * d * d); }
void ov(inout vec3 c, inout float a, vec3 k, float m) { m = sat(m); c = mix(c, k, m); a = m + a * (1.0 - m); }
const vec3 SKY = vec3(0.345, 0.722, 0.961), NAVY = vec3(0.122, 0.310, 0.816), RED = vec3(0.910, 0.090, 0.173);
`;
/* c premultiplied from here on */
const FOOT = `    float open = u_end < ${(END - 0.005).toFixed(3)} ? gearFree(p) : max(cover(p, 1.0, 0.0), rim(p)); a = max(a, (1.0 - above(p)) * ss(0.0, 0.3)); a *= open; c *= open * above(p);
    out4(c / max(a, 0.004), a);
}`;
const FS = {
    msport: () => HEAD() + `/* a slanted stripe from a to b at y 323, h up and down */
void stripe(inout vec3 c, inout float al, vec3 k, float s, float y, float a, float b, float h, float m) {
    float d = max(max(a - s, s - b) * 0.866, y - h);
    ov(c, al, k, max(sat(0.5 - d), halo(d, 40.0)) * m);
}
void main() {
    if (u_end <= 0.0) { gl_FragColor = vec4(0.0); return; }
    vec2 p = u_rect.xy + v_uv * u_rect.zw;
    vec3 c = vec3(0.0);
    float gone = max(max(step(580.0, p.y) * max(step(p.x, 915.0), step(1362.0, p.x)), step(632.0, p.y) * step(915.0, p.x) * step(p.x, 1335.0)) * ss(0.0, 0.3),
        step(1470.0, p.x) * step(400.0, p.y) * step(p.y, 585.0) * ss(0.05, 0.35)), a = gone;
    float q = ss(0.18, 0.88), fold = ss(0.98, 1.26), s = p.x + 0.577 * (p.y - 323.0), y = abs(p.y - 323.0), h = mix(323.0, 2.5, fold), x0 = mix(-260.0, 840.0, q), x1 = mix(2180.0, 960.0, q);
    a = max(a, max(sat(x0 - s + 0.5), sat(s - x1 + 0.5))); if (q >= 0.999) a = 1.0;
    if (fold < 1.0 && y < h + 90.0) {
        float w = 30.0 + 10.0 * q, m = sat(q * 8.0);
        stripe(c, a, SKY, s, y, x0 - w + q * w, x0 + q * w, h, m);
        stripe(c, a, NAVY, s, y, 880.0, 920.0, h, sat((q - 0.9) * 10.0) * step(0.9, q));
        stripe(c, a, RED, s, y, x1 - q * w, x1 + w - q * w, h, m);
    }
    float e = sat((fold - 0.55) / 0.45), hw = (60.0 + 420.0 * e) * (1.0 - ss(1.3, 1.55));
    if (e > 0.0 && hw > 1.0) {
        float v = (p.x - 900.0 + hw) / (2.0 * hw), i = sat(v / 0.3) * sat((1.0 - v) / 0.3);
        vec3 k = v < 0.5 ? mix(SKY, vec3(1.0), sat((v - 0.3) / 0.2)) : mix(vec3(1.0), RED, sat((v - 0.5) / 0.2));
        ov(c, a, vec3(0.624, 0.816, 1.0), 0.27 * halo(y - 3.0, 36.0) * i * e); ov(c, a, k, sat(3.5 - y) * i * e);
    }
` + FOOT,
    mroad: () => HEAD() + `float hp(vec2 p, vec2 a, vec2 b) { vec2 e = normalize(b - a); return dot(p - a, vec2(e.y, -e.x)); }
/* a rail's edge and its width at y: x and w at three heights */
vec2 rail(float y, vec3 a, vec3 b, vec3 c) { return y < b.y ? mix(a.xz, b.xz, sat((y - a.y) / (b.y - a.y))) : mix(b.xz, c.xz, sat((y - b.y) / (c.y - b.y))); }
/* a piece of light, twice as bright as one blur, as in the mockup */
void light(inout vec3 c, inout float al, vec3 k, vec3 g, vec2 p, vec2 lo, vec2 hi, float w, float m) {
    float d = length(max(max(lo - p, p - hi), 0.0)), n = 0.31 * halo(d, w);
    ov(c, al, g, n * (2.0 - n) * m); ov(c, al, k, sat(1.0 - d) * m);
}
void main() {
    if (u_end <= 0.0) { gl_FragColor = vec4(0.0); return; }
    vec2 p = u_rect.xy + v_uv * u_rect.zw;
    vec3 c = vec3(0.0);
    float in_ = max(max(max(hp(p, vec2(405.0, 160.0), vec2(1610.0, 160.0)), hp(p, vec2(1610.0, 160.0), vec2(1705.0, 365.0))), max(hp(p, vec2(1705.0, 365.0), vec2(1575.0, 612.0)), hp(p, vec2(1575.0, 612.0), vec2(458.0, 612.0)))),
        max(hp(p, vec2(458.0, 612.0), vec2(306.0, 365.0)), hp(p, vec2(306.0, 365.0), vec2(405.0, 160.0))));
    float g = ss(0.0, 0.38), a = sat(0.5 - in_) * (g >= 0.999 ? 1.0 : sat((g * 1.35 - length(p - vec2(960.0, 390.0)) / 900.0) / 0.3) * step(0.001, g));
    a = max(a, max(step(640.0, p.y), step(585.0, p.y) * step(p.x, 340.0)) * ss(0.0, 0.3));
    float d = ss(0.2, 0.86), y = 95.0 + 530.0 * d;
    if (d > 0.0) a = max(a, sat((y - p.y) / 46.0));
    if (y > 146.0 && d < 0.97) {
        vec2 l = rail(y, vec3(318.0, 148.0, 86.0), vec3(217.0, 345.0, 82.0), vec3(392.0, 625.0, 70.0)), r = rail(y, vec3(1697.0, 146.0, 86.0), vec3(1789.0, 338.0, 82.0), vec3(1642.0, 622.0, 70.0));
        light(c, a, vec3(0.902, 0.984, 1.0), vec3(0.310, 0.847, 1.0), p, vec2(l.x, y - 5.0), vec2(l.x + l.y + 30.0, y + 4.0), 46.0, 1.0);
        light(c, a, vec3(1.0, 0.914, 0.902), vec3(1.0, 0.165, 0.165), p, vec2(r.x - r.y - 30.0, y - 5.0), vec2(r.x, y + 4.0), 46.0, 1.0);
    }
    if (d >= 0.97) {
        a = 1.0;
        float q = ss(0.84, 1.18), n = 1.0 - ss(1.12, 1.22), x0 = mix(392.0, 955.0, q), x1 = mix(1642.0, 965.0, q);
        if (n > 0.0) {
            float wl = 0.7 * min(300.0, 1000.0 - x0), wr = 0.7 * min(300.0, x1 - 920.0), v = (p.x - x0 + wl) / (wl + 30.0), u = (x1 + wr - p.x) / (wr + 30.0), f = p.y - 620.5;
            c = mix(c, vec3(0.435, 0.624, 0.792), bar(p.x, x0, x1) * sat(3.0 - abs(f)));
            float ml = step(p.x, x0 + 12.0) * sat(v / 0.8), mr = step(x1 - 12.0, p.x) * sat(u / 0.8);
            c = mix(c, vec3(0.310, 0.847, 1.0), 0.33 * halo(length(vec2(max(p.x - x0 - 12.0, 0.0), max(abs(f) - 3.5, 0.0))), 34.0) * sat(v / 0.8) * n); c = mix(c, mix(SKY, vec3(1.0), sat((v - 0.8) / 0.2)), ml * sat(4.0 - abs(f)) * n);
            c = mix(c, vec3(1.0, 0.165, 0.165), 0.33 * halo(length(vec2(max(x1 - 12.0 - p.x, 0.0), max(abs(f) - 3.5, 0.0))), 34.0) * sat(u / 0.8) * n); c = mix(c, mix(RED, vec3(1.0), sat((u - 0.8) / 0.2)), mr * sat(4.0 - abs(f)) * n);
        }
        float s = ss(1.12, 1.26) * (1.0 - ss(1.38, 1.58));
        if (s > 0.0) {
            float h = 120.0 * ss(1.12, 1.30), k = p.x + 0.577 * (p.y - 620.0) - 960.0, up = max(p.y - 620.0, 620.0 - h - p.y);
            for (int i = 0; i < 3; i++) {
                float o = -54.0 + 40.0 * float(i), e = max(max(o - k, k - o - 28.0) * 0.866, up);
                vec3 z = i == 0 ? SKY : i == 1 ? NAVY : RED;
                c = mix(c, z, max(sat(0.5 - e), halo(e, 30.0)) * s);
            }
        }
    }
` + FOOT,
};
FS.black_unit_01 = () => HEAD() + require('./black_unit_01').STOP_FS + FOOT;
/* POCKET RACER 1989: the display fades cell by cell to its dark green, what is left folds to one line, and that goes out */
FS.pocket_racer = () => HEAD() + `float hash(vec2 c) { return fract(sin(dot(mod(c, 512.0), vec2(12.9898, 78.233))) * 43758.5453); }
void main() {
    if (u_end <= 0.0) { gl_FragColor = vec4(0.0); return; }
    vec2 p = u_rect.xy + v_uv * u_rect.zw, k = floor(p / 4.0);
    const vec3 DK = vec3(0.035, 0.184, 0.043), LM = vec3(0.780, 0.957, 0.224); float h = hash(floor(k * 0.5));
    float a = step(h, ss(0.0, 0.55) * 1.02), fold = ss(0.60, 1.05), half_ = mix(360.0, 4.0, fold), wide = 960.0 * (1.0 - ss(1.15, 1.45));
    if (fold > 0.0) a = 1.0;
    float band = step(abs(p.y - 360.0), half_) * step(abs(p.x - 960.0), wide); vec3 c = mix(DK, LM, step(0.999, fold)) * band * a;
` + FOOT;
/* ID7 M: the rails run empty from the head down, both sides close to the middle, one line is left, which goes out */
FS.id7_m = () => HEAD() + require('./id7_m').STOP_FS + FOOT;
/* ANYA (1.22.0, the owner's order): 0.0 the gauges fade into the dark, she stays, over this layer   0.7 the pink light round her (anya.js OUTLINE)   1.55 both fade together. BMW's lamps at the foot, its gear window and its sign are free all the
 * time, not only at the end */
FS.anya = (s) => HEAD() + `void main() {
    if (u_end <= 0.0) { gl_FragColor = vec4(0.0); return; }
    vec2 p = u_rect.xy + v_uv * u_rect.zw; float a = ss(0.0, 1.0);
    ${s && s.o.bench ? '' : 'float open = cover(p, 1.0, u_sign) * gearFree(p); a *= open;'}
    out4(vec3(0.0), a);
}`;
const endOf = (theme) => ENDS[theme] || END;
/* from when on nothing of the gauges is seen any more, seconds */
const COVERS = { msport: 0.88, mroad: 0.86, black_unit_01: 0.95, pocket_racer: 0.62, id7_m: 1.0, anya: 1.0 }, coverOf = (theme) => COVERS[theme] || END;
/* its layer, made by scene.js _build(); not there until the theme has stood for a moment (scene.js _ready) */
function build(s, fx, theme) {
    fx('end', SMALL, 9, FS[theme](s), { u_bottom: (s.o.bottom || 652) + 9, u_sign: s.o.sign ? 1 : 0, u_line: [0, 0, 0] }, ['end']);
    s.L.end.off = true;
}
/* over the whole panel, or small again */
function size(s, full) { const q = full ? FULL : SMALL; s.cr.uniform(s.L.end.ref, 'u_rect', [q.x, q.y, q.w, q.h]); s.cr.set(s.L.end.ref, { x: q.x, y: q.y, w: q.w, h: q.h }); }
module.exports = { build, size, FS, END, endOf, coverOf, SMALL, FULL };
