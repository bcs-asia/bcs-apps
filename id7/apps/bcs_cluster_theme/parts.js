// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 BCS Automotive Solutions
'use strict';
/* What several of BCS Cluster's themes share: PINK RACER ANYA (anya.js) and BLACK UNIT 01 (black_unit_01.js). Written for a theme that was taken out in 1.23.0. */
const MS = require('./msport'), MR = require('./mroad');
const SIGN = MS.SIGN, f1 = MR.f1, HEAD = MR.HEAD, P = 'vec2 p = u_rect.xy + v_uv * u_rect.zw;\n';
const K = 0.84, TOP = 646 - 690 * K;
/* the 1920x720 picture's left and right half on the panel, what stands between them (from the one's foot to the other's), and all of the panel's own */
const CAR = { L: [K, 500 * (1 - K), K, TOP], R: [K, 1420 * (1 - K), K, TOP], C: [1.039, -39.6, K, TOP], E: [K, 960 * (1 - K), K, TOP] };
const r3 = (v) => Math.round(v * 1000) / 1000;
/* a fuel pump */
const PUMP = `float pump(vec2 q) {
    vec2 b = abs(q - vec2(0.0, -14.5)) - vec2(8.4, 14.5) + 2.0; float s = length(max(b, 0.0)) + min(max(b.x, b.y), 0.0) - 2.0;
    b = abs(q - vec2(0.0, -21.0)) - vec2(5.2, 4.6); s = max(s, -max(b.x, b.y)); b = abs(q - vec2(0.0, -1.3)) - vec2(11.0, 1.4); s = min(s, max(b.x, b.y));
    float h = min(seg(q, vec2(9.0, -28.0), vec2(16.0, -21.0)), min(seg(q, vec2(16.0, -21.0), vec2(16.4, -7.0)), min(seg(q, vec2(16.4, -7.0), vec2(12.4, -5.0)), seg(q, vec2(12.4, -5.0), vec2(11.0, -14.0)))));
    return min(s, h - 1.3);
}
`;
/* the ready-made picture on the cluster: from the foot's middle outwards and up. Its colours: left half, right half */
const ART_FS = HEAD + `uniform sampler2D u_tex;
uniform sampler2D u_pal;
uniform vec4 u_src;
uniform float u_sign;
void main() {
    ${P}    float i = floor(texture2D(u_tex, u_src.xy + v_uv * u_src.zw).r * 255.0 + 0.5) + 256.0 * step(960.0, p.x);
    vec3 t = texture2D(u_pal, vec2((i + 0.5) / 512.0, 0.5)).rgb;
    vec2 w = p - vec2(${f1(SIGN.x)}, ${f1(SIGN.y)});
    if (u_sign > 0.5 && dot(w, w) < ${f1(SIGN.r * SIGN.r)}) t = vec3(0.0);
    if (u_rev < 0.999) { float e = u_rev * 1.3 - min(abs(p.x - 960.0) / 700.0, 1.0) * 0.45 - 0.55 * sat((646.0 - p.y) / 540.0); t *= (sat(e * 8.0) + 1.4 * sat(1.0 - abs(e - 0.05) * 14.0) * (1.0 - u_rev)) * sat(u_rev * 30.0); }
    out4(t / max(max(t.r, max(t.g, t.b)), 0.004), max(t.r, max(t.g, t.b)));
}`;
/* the PC's test picture: the frames as they are baked, by their own shaders */
const LIVE = (fs) => fs.replace('gl_FragColor = vec4(c, 1.0);', 'out4(c / max(max(c.r, max(c.g, c.b)), 0.004), max(c.r, max(c.g, c.b)));');
/* round BCS NAV's phone map: its edges fade into the dark */
const MASK = HEAD + `uniform float u_none;
void main() {
    ${P}    float v = smoothstep(620.0, 780.0, p.x) * smoothstep(1330.0, 1170.0, p.x) * smoothstep(154.0, 190.0, p.y) * smoothstep(${f1(MR.MAP.y + MR.MAP.h + 2)}, ${f1(MR.MAP.y + MR.MAP.h - 40)}, p.y);
    out4(vec3(0.0), max(1.0 - v, u_none) * smoothstep(0.0, 0.3, u_rev));
}`;
/* where a figure stands: its canvas (c, character.js) at area of the picture, with room round it to move; g: the picture's place on the panel, foot: the line it stands behind.
 * view: canvas pixels across and up the rect, and how far its middle is from the canvas's */
const ROOM = { side: 44, top: 40 };
function stand(c, g, a, foot) {
    const X = (v) => g[1] + v * g[0], Y = (v) => g[3] + v * g[2], x0 = X(a[0]), y0 = Y(a[1]), x1 = X(a[0] + a[2]), y1 = Y(a[1] + a[3]);
    const r = { x: Math.round(x0 - ROOM.side), y: Math.max(0, Math.round(y0 - ROOM.top)) }; r.w = Math.round(x1 + ROOM.side) - r.x; r.h = Math.min(foot, Math.round(y1)) - r.y;
    const k = c.canvas[0] / (x1 - x0), ky = c.canvas[1] / (y1 - y0); if (Math.abs(k / ky - 1) > 0.02) throw new Error('place: not the canvas\'s shape');
    r.view = [r.w * k, r.h * k, r3(((x0 + x1) / 2 - r.x - r.w / 2) * k), r3((r.y + r.h / 2 - (y0 + y1) / 2) * k)]; return r;
}
/* a value from a to b as a part of 1, in steps; -1: not known */
const part = (v, a, b) => (v === null || v === undefined || isNaN(v) ? -1 : Math.round(Math.max(0, Math.min(1, (v - a) / (b - a))) * 200) / 200);
module.exports = { CAR, PUMP, ART_FS, LIVE, MASK, stand, part };
