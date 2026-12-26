// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 BCS Automotive Solutions
'use strict';
/*
 * BCS Cluster's POCKET RACER 1989 (1.16.0): the owner's locked picture (tools/pocket_racer/master.png, 2048x768): a 1989 handheld's green LCD, a rear-view car on a mountain road.
 * Written in that picture's own pixels; SCREEN puts them on the panel. Since 1.31.0 (the owner's order) it is the WHOLE panel: road, hills and the bar at the foot from edge to edge, 2048 to 1920,
 * and over BMW's own line at the foot; only BMW's belt and airbag lamps and its gear window stay open. The gauges stand above the hills, each group (rev, left, right, num) at its own size, clear of
 * the hood. Nothing between two pixels (art_pocket.js and fonts_pocket.js are baked at just this size by tools/pocket_racer/bake.py and drawn 1 to 1, sampled "nearest").
 *
 *   still      ONE ready-made picture (art): the frames, the road without the car, the bar at the foot
 *   scenery    view: clouds, hills, the trees and flags beside the road (1.24.0: they move too; standing, they are the picture's)
 *   the car's  revs, speed, fuel, range, gear, mode, clock, trip, outside temperature: from data.js, "--" where the car does not say. BC button: what stands in the left frame
 *   the drive  Ride, below: the scenery, the road, the car, the smoke
 *
 * The road is not a film: it is the picture's own road, each pixel of it fetched from further ahead, along lines to the point where the road's lines meet. So posts, rails,
 * grass and lane marks come towards the driver in the picture's own perspective, and phase 0 is the picture itself. How fast follows the speed read (Ride.step).
 *
 * Its scenery moves unless switched off on the Theme page (model.js racer_motion). The scenery also stops
 * at once for anything urgent (alert()) and while BMW shows something of its own on the panel.
 * The brake lights: u_brake, from data.js now().brake. Since 1.34.0 it is measured from the speed (data.js Braking); where that cannot tell, they stay as the picture has them.
 */
const zlib = require('zlib');
const S = require('./shaders'), MS = require('./msport');
const FILES = { art: () => require('./art_pocket'), fonts: () => require('./fonts_pocket') };
const f1 = (v) => { const s = String(Math.round(v * 10000) / 10000); return /[.]/.test(s) ? s : s + '.0'; };

/* the screen on the panel: x, y of its corner, z: a pixel of the picture. rev, left, right, num: where a group of gauges stands (from the screen's corner) and its size: read by bake.py too. (for the comparison on a PC tools/pocket_racer/shots.js brings the picture's own 1920x720 with it) */
const SCREEN = { x: 0, y: 0, z: 0.9375, pitch: 4, free: true, rev: { x: 211, y: 90, z: 0.73125 }, left: { x: 65, y: 57, z: 0.80 }, right: { x: 220, y: 57, z: 0.80 }, num: { x: 128, y: 69, z: 0.78 } };
/* a group of a screen; without one (the comparison with the picture): as the picture has it */
const group = (q, g) => (g && q[g]) || { x: 0, y: 0, z: q.z };
const FIT = { k: 1, x: 0, y: 0 }, SOFT = 1, FONTS = ['pkbig', 'pkgear', 'pkfoot', 'pkbar', 'pkrev', 'pkrange', 'pkunit', 'pkslim'];
const place = (name, r) => ({ x: r.x, y: r.y, w: r.w, h: r.h, u: [r.x, r.y, r.w, r.h] });
const PAGES = ['empty', 'trip', 'power', 'temps', 'tyres', 'g'];       // (the left frame; no map or album: they are not one green)

/* a font of the picture is not a distance field: its pixels are full or empty, drawn at their own size */
function fontsOf(d) {
    const { Font } = require('./cluster_render_text'), out = {};
    Object.keys(d).forEach((k) => {
        let made = null;
        Object.defineProperty(out, k, { enumerable: true, get: () => {
            if (made) return made;
            const q = d[k], px = zlib.inflateSync(Buffer.from(q.px, 'base64')); let at = 0;
            return (made = new Font(q.line, q.glyphs.map((g) => { const n = g[1] * g[2], o = { code: g[0], w: g[1], h: g[2], left: g[3], top: g[4], advance: g[5], pixels: px.slice(at, at + n) }; at += n; return o; }), null, q.sdf));
        } });
    });
    return out;
}
let own = null;
const fonts = (s) => (s && s.o.bench ? (s.benchFonts || (s.benchFonts = fontsOf(s.o.bench.fonts))) : own || (own = fontsOf(FILES.fonts())));

/* ---------- the shaders ---------- */
const DARK = [9 / 255, 47 / 255, 11 / 255], LIME = [199 / 255, 244 / 255, 57 / 255];
const v3 = (c) => 'vec3(' + c.map(f1).join(', ') + ')';
/* a: a pixel of the screen, from its corner. lcd: the display's own grid; on_: the screen comes on and goes cell by cell */
const HEAD = (q, g) => S.HEAD + `const vec3 DARK = ${v3(DARK)}, LIME = ${v3(LIME)};
const float Z = ${f1(group(q, g).z)};
float line_(float v) { return sat(1.0 - abs(mod(v, ${f1(q.pitch)}) - 0.5)); }
float lcd(vec2 a, float dark) { return 1.0 - mix(0.065, 0.17, dark) * max(line_(a.x), line_(a.y)); }        // (deeper in the darker greens, as the picture's)
float hash(vec2 c) { return fract(sin(dot(mod(c, 512.0), vec2(12.9898, 78.233))) * 43758.5453); }
float on_(vec2 a) { return u_rev >= 0.999 ? 1.0 : step(hash(floor(a / ${f1(q.pitch * 2)})) + 0.001, u_rev * 1.05); }
#define SCREEN_PX vec2 a = u_rect.xy + v_uv * u_rect.zw - vec2(${f1(q.x)}, ${f1(q.y)}), m = ${g ? `(a - vec2(${f1(group(q, g).x)}, ${f1(group(q, g).y)}))` : 'a'} / Z;
`;
/* the baked sheet: a byte a pixel, one of six greens; 255: nothing there */
const SHEET = (A) => `uniform sampler2D u_tex;
uniform sampler2D u_pal;
float shade(vec2 a) { return floor(texture2D(u_tex, a / vec2(${f1(A.w)}, ${f1(A.h)})).r * 255.0 + 0.5); }
vec3 green(float i) { return texture2D(u_pal, vec2((i + 0.5) / 8.0, 0.5)).rgb; }
`;
/* BMW's belt and airbag lamps and its gear window: never painted over, not even while an animation plays */
const box_ = (x0, x1, y) => `step(${f1(x0)}, w.x) * step(w.x, ${f1(x1)}) * step(${f1(y)}, w.y)`;
const OPEN = (q) => `float open_(vec2 w) { return ${q.free ? `1.0 - max(${box_(MS.LAMPS.x0, MS.LAMPS.x1, MS.LAMPS.y)}, ${box_(MS.GEAR.x0, MS.GEAR.x1, MS.GEAR.y)})` : '1.0'}; }
`;
/* a black notch at the right edge, and at the left alike: there BMW draws its parking brake lamp over ours, on a black box that stays when the lamp is out (x 1840 to 1908, y 203 to 272) */
const NOTCH = (q) => `float notch(vec2 w) { ${q.free ? 'vec2 n = vec2(1832.0 - abs(w.x - 960.0) - 960.0, abs(w.y - 237.5) - 44.0); n.y += n.x > -8.0 ? 8.0 : 0.0; return max(n.x, n.y);' : 'return 99.0;'} }
`;
/* BMW's speed limit sign shows through, where that is chosen */
const SIGN = (q) => OPEN(q) + `uniform float u_sign;
float sign_(vec2 w) { return open_(w) * (u_sign > 0.5 ? step(${f1(MS.SIGN.r)}, length(w - vec2(${f1(MS.SIGN.x)}, ${f1(MS.SIGN.y)}))) : 1.0); }
`;
const ART = (q, A) => HEAD(q) + SHEET(A) + SIGN(q) + NOTCH(q) + `void main() {
    SCREEN_PX
    float i = shade(a); if (i > 5.5) { gl_FragColor = vec4(0.0); return; }        // (the scenery's place)
    float n = notch(a + vec2(${f1(q.x)}, ${f1(q.y)})); vec3 c = n < 0.0 ? vec3(0.0) : n < 5.0 ? DARK : green(i) * lcd(a, i > 4.5 ? 0.0 : i > 3.5 ? 0.4 : 1.0);
    out4(c, on_(a) * sign_(a + vec2(${f1(q.x)}, ${f1(q.y)})));
}`;

/* The road's lines meet at VL (left) and VR (right). n: the how-manieth post or lane mark a place is, C / (d + k): fitted to the picture's own, 4 px at most beside them.
 * One place further ahead: n + u_road.x. u_road: the posts' and the lane marks' part of a step, the car's place beside its own and how far it bobs, in the screen's pixels */
const VL = [922.1, 571.5], VR = [1096.0, 569.5], POST = { L: [4466.7, 235], R: [4610, 219] }, LANE = [771.1, 73], ROAD = { y0: 574, y1: 703 };
const ROAD_FS = (q, A) => HEAD(q) + SHEET(A) + SIGN(q) + `uniform vec4 u_road;
float ahead(float d, float c, float k, float f) { return 1.0 / (1.0 / (d + k) + f / c) - k; }
void main() {
    SCREEN_PX
    float right = step(1009.0, m.x);
    vec2 v = mix(vec2(${VL.map(f1)}), vec2(${VR.map(f1)}), right), r = m - v;
    float d = r.x * (right * 2.0 - 1.0), t = r.y / max(d, 1.0), s = 1.0;
    // the rails, the posts and the grass beside the road; the lane's marks
    if (d > 250.0 && t > 0.062 && t < 0.236) s = ahead(d, mix(${f1(POST.L[0])}, ${f1(POST.R[0])}, right), mix(${f1(POST.L[1])}, ${f1(POST.R[1])}, right), u_road.x) / d;
    else if (r.y > 32.0 && (d < 0.0 || t >= 0.236)) {
        s = ahead(r.y, ${f1(LANE[0])}, ${f1(LANE[1])}, u_road.y) / r.y;
        float u = r.y / 132.0; m.x += u_road.z / Z * 1.3 * u * (1.0 - u);        // (a bend: the marks between here and the hills)
    }
    vec2 z = s < 1.0 || u_road.z != 0.0 ? (v + (m - v) * s) * Z : a;
    float i = shade(z); if (i > 5.5) i = shade(a);
    if (i > 5.5) { gl_FragColor = vec4(0.0); return; }
    out4(green(i) * lcd(a, i > 4.5 ? 0.0 : i > 3.5 ? 0.4 : 1.0), on_(a) * sign_(a + vec2(${f1(q.x)}, ${f1(q.y)})));
}`;

/* The scenery, where the standing picture leaves it room. The hills and clouds are one plain layer (VIEW_FS). The trees and flags are ONE mesh (woods()): flat pieces the vertex shader puts where they
 * are, a single look at the sheet for a pixel. NEVER worked out tree by tree in a fragment shader: 1.24.0 did, and that one shader was too much for the car's cluster, which restarted (the KOMBI's
 * renderer restarts when one pass of its takes 1.2 s; native/bcs-nav-render/README.md "Shader pacing"). tools/cluster_preview/shader_cost.js and its test keep it so.
 * u_far: how many posts were passed (of LAP), how far the hills and the clouds stand beside their place, in the screen's pixels; all 0: the picture itself.
 * A tree is a piece of the picture (its columns), at the how-manieth post it stands there. It comes nearer as that post does, straight away from where the rail begins, and is
 * its own pixels up to half as large again; past that, and when it comes round again from afar, one of the two tall trees, in its size: so none ever turns to blocks. A flag: always itself (1).
 * The right side has six more, a number each: their posts. They stand where the picture has its bend far ahead, so they come up only past it (LATE): not in the picture.
 * d: from the point where the rail begins to its middle. h: its height */
const LAP = 12, FROM = 3.5, TALL = [{ x: 78, d: 844.1, h: 194, w: 74 }, { x: 214, d: 708.1, h: 126, w: 48 }];
const TREES = [
    [[0, 147, 194], [147, 167, 30], [167, 264, 126], [264, 317, 62], [317, 378, 80], [378, 421, 60], [421, 498, 34], [498, 549, 74], [549, 606, 52], [606, 648, 34], [648, 734, 70, 1], [734, 804, 46], [804, 833, 38], [833, 862, 30]],
    [[1346, 1418, 68, 1], [1418, 1464, 22], [1464, 1505, 50], [1505, 1545, 58], [1545, 1620, 32], [1620, 1677, 66], [1677, 1774, 118], [1774, 1821, 62], [1821, 1862, 62], [1862, 1938, 98], [1938, 2048, 200],
        10.45, 11.2, 12.2, 13.0, 13.9, 14.8],
];
const LATE = 10.4, TALLEST = 0.2, RAIL = 0.056, VIEW = { y0: 414, y1: 634 };
const VIEW_FS = (q, A) => { const L = A.at.hills, C = A.at.clouds, row = (r) => f1(r[0] - r[1]), w = f1(A.W);
    return HEAD(q) + SHEET(A) + SIGN(q) + `uniform vec4 u_far;
void main() {
    SCREEN_PX
    if (shade(a) < 5.5) { gl_FragColor = vec4(0.0); return; }
    float i = 4.0;
    if (a.y < ${f1(L[1] + L[2])}) {
        float x = abs(a.x + u_far.y); x = x > ${w} ? 2.0 * ${w} - x : x;        // (past the picture's end: mirrored)
        i = shade(vec2(x, a.y + ${row(L)}));
        if (i > 5.5) i = a.y < ${f1(C[1] + C[2])} ? min(shade(vec2(mod(a.x + u_far.z, ${w}), a.y + ${row(C)})), 5.0) : 5.0;
    }
    out4(green(i) * lcd(a, i > 4.5 ? 0.0 : i > 3.5 ? 0.4 : 1.0), on_(a) * sign_(a + vec2(${f1(q.x)}, ${f1(q.y)})));
}`; };

/* The woods. A piece's corner: position: its place beside its foot, for each pixel the foot is away from where the rail begins (outwards, down), and its post; normal: the side (-1, 1), what it is
 * (OWN: a tree as the picture has it, FLAG, FOOT: the hedge at a flag's foot, TALL, NEW: one of the six), 1: only once it has come round, 0: only before; color: where it stands in the picture.
 * Every piece is there twice, first come round, then not: so the nearer is always drawn over the further. One not to be seen has no size */
const OWN = 0, FLAG = 1, FOOT = 2, TALL_ = 3, NEW = 4;
function woods(q, A) {
    const p = [], n = [], u = [], c = [], ix = [], all = [], T = A.at.trees, uv = (x, y) => [x * q.z / A.w, (y * q.z + T[0] - T[1]) / A.h];
    TREES.forEach((l, right) => l.forEach((t, i) => {
        const v = right ? VR : VL, P = right ? POST.R : POST.L, k = TALL[i % 2], one = (post, kind, d, r, pic) => all.push({ post: post, kind: kind, d: d, r: r, pic: pic, side: right ? 1 : -1 });
        // (outwards from its foot: r; the same in the picture: pic. The tall trees are the left side's: outwards is to the left)
        const tall = (post, kind, d, h) => { const r = [-k.w, -k.h - 4, k.w, 16], f = VL[1] + k.d * RAIL; one(post, kind, d, r.map((x) => x * h / k.h / d), [k.x + k.w, Math.max(VIEW.y0 + 1, f + r[1]), k.x - k.w, f + r[3]]); if (f + r[1] < VIEW.y0 + 1) all[all.length - 1].r[1] = (VIEW.y0 + 1 - f) * h / k.h / d; };
        if (typeof t === 'number') { tall(t, NEW, 1, 0.17); return; }
        const a = right ? t[0] - v[0] : v[0] - t[1], b = right ? t[1] - v[0] : v[0] - t[0], d = (a + b) / 2, post = P[0] / (d + P[1]), f = v[1] + d * RAIL, X = (o) => v[0] + (right ? o : -o);
        const own = (kind, x0, y0, x1, y1) => { y0 = Math.max(VIEW.y0 + 1, y0); y1 = Math.min(VIEW.y1 - 1, y1); one(post, kind, d, [(x0 - d) / d, (y0 - f) / d, (x1 - d) / d, (y1 - f) / d], [X(x0), y0, X(x1), y1]); }, top = f - t[2] - 18;
        if (t[3]) { const m = right ? 1357 : 669, e = right ? [m - 6 - v[0], m + 6 - v[0]] : [v[0] - m - 6, v[0] - m + 6]; own(FLAG, a, top, b, 558); own(FLAG, e[0], 558, e[1], 634); own(FOOT, a, 558, e[0], 634); own(FOOT, e[1], 558, b, 634); } else { own(OWN, a, top, b, 634); tall(post, TALL_, d, Math.min(t[2], TALLEST * d)); }
    }));
    all.sort((a, b) => b.post - a.post);
    [1, 0].forEach((round) => all.forEach((o) => {
        if (round && (o.kind === OWN || o.kind === FOOT)) return;        // (from afar these are never themselves)
        const at = p.length / 3; [[0, 1], [2, 1], [0, 3], [2, 3]].forEach((w) => { p.push(o.r[w[0]], o.r[w[1]], o.post - FROM); n.push(o.side, o.kind, round); u.push.apply(u, uv(o.pic[w[0]], o.pic[w[1]])); c.push(o.d, 0, 0, 1); });
        ix.push(at, at + 2, at + 1, at + 1, at + 2, at + 3);
    }));
    return { positions: p, normals: n, texcoords: u, colors: c, indices: ix };
}
const WOODS_VS = (q, r) => `precision highp float;
attribute vec3 a_position;
attribute vec3 a_normal;
attribute vec2 a_texcoord;
attribute vec4 a_color;
uniform mat4 u_mvp;
uniform vec4 u_far;
varying vec2 v_t;
varying vec2 v_a;
varying float v_k;
void main() {
    float right = step(0.0, a_normal.x), kind = a_normal.y, away = a_position.z - u_far.x + 0.0001, round_ = away < 0.0 ? 1.0 : 0.0;
    float n = away + round_ * ${f1(LAP)} + ${f1(FROM)} - 0.0001, d = mix(${f1(POST.L[0])}, ${f1(POST.R[0])}, right) / n - mix(${f1(POST.L[1])}, ${f1(POST.R[1])}, right), s = d / a_color.x, own = s > 0.999 && s < 1.5 ? 1.0 : 0.0, k = 1.0;
    if (kind < 0.5) k = own;
    else if (kind < 1.5) k = 1.0 - 0.12 * clamp(s - 1.0, 0.0, 2.0);
    else if (kind < 2.5) k = step(s, 1.2);
    else if (kind < 3.5) k = 1.0 - own;
    else k = clamp((${f1(LATE)} - n) / 0.8 + 0.05, 0.0, 1.0);
    if (abs(round_ - a_normal.z) > 0.5) k = 0.0;
    vec2 v = mix(vec2(${VL.map(f1)}), vec2(${VR.map(f1)}), right), m = v + vec2(d * a_normal.x, d * ${f1(RAIL)}) + vec2(a_position.x * a_normal.x, a_position.y) * d * k;
    v_a = m * ${f1(q.z)}; v_t = a_texcoord; v_k = kind > 2.5 && d < 330.0 ? 1.0 : 0.0;
    gl_Position = u_mvp * vec4(v_a.x + ${f1(q.x - r.x - r.w / 2)}, ${f1(r.y + r.h / 2 - q.y)} - v_a.y, 0.0, 1.0);
}`;
const WOODS_FS = (q, A) => HEAD(q).replace('varying vec2 v_uv;\nuniform vec4 u_rect;\n', '') + SHEET(A) + SIGN(q) + `varying vec2 v_t;
varying vec2 v_a;
varying float v_k;
void main() {
    float i = floor(texture2D(u_tex, v_t).r * 255.0 + 0.5);
    if (i > 5.5 || shade(v_a) < 5.5) { gl_FragColor = vec4(0.0); return; }
    i = max(i, v_k);        // (far away: a shade lighter)
    out4(green(i) * lcd(v_a, i > 4.5 ? 0.0 : i > 3.5 ? 0.4 : 1.0), on_(v_a) * sign_(v_a + vec2(${f1(q.x)}, ${f1(q.y)})));
}`;
/* the car. Its lamps: two rows of panes; u_brake 1: all of them full, and light on the dark round them */
const CAR = { x: 868, y: 500, dx: 52, dy: 6 }, PANES = [[42, 97, 98, 118], [202, 97, 260, 118]];
const CAR_FS = (q, A) => { const c = A.at.car, p = PANES.map((r) => r.map((v) => f1(v * q.z))); return HEAD(q) + SHEET(A) + `uniform vec4 u_road;
uniform float u_brake;
float pane(vec2 c, vec4 r) { vec2 o = max(r.xy - c, c - r.zw); return max(o.x, o.y); }
void main() {
    SCREEN_PX
    vec2 c = a - vec2(${f1(Math.round(CAR.x * q.z))}, ${f1(Math.round(CAR.y * q.z))}) - u_road.zw;
    if (c.x < 0.0 || c.y < 0.0 || c.x >= ${f1(c[2])} || c.y >= ${f1(c[3])}) { gl_FragColor = vec4(0.0); return; }
    float i = shade(c + vec2(${f1(c[0])}, ${f1(c[1])}));
    if (i > 5.5) { gl_FragColor = vec4(0.0); return; }
    if (u_brake > 0.5) {
        float n = min(pane(c, vec4(${p[0].join(', ')})), pane(c, vec4(${p[1].join(', ')})));
        vec2 k = floor(a / ${f1(q.pitch)});
        if (n < 0.0) i = 5.0; else if (n < ${f1(9 * q.z)} && i < 1.5 && mod(k.x + k.y, 2.0) < 0.5) i = 4.0;
    }
    out4(green(i) * lcd(a, i < 4.0 ? 1.0 : 0.0), on_(a));
}`; };

/* the smoke: PUFFS slots used round and round. u_s, a slot: where it left the exhaust, when, how much. In the display's own cells; it grows, thins out cell by cell and is gone */
const PUFFS = 8, LIFE = 0.9, EXHAUST = [949, 664], CLOUD = { x: 690, y: 560, w: 330, h: 139 };
const SMOKE_FS = (q) => HEAD(q) + `uniform vec4 u_s[${PUFFS}];
uniform float u_clock;
void main() {
    if (u_rev < 0.999) { gl_FragColor = vec4(0.0); return; }
    SCREEN_PX
    vec2 k = floor(a / ${f1(q.pitch)}), c = (k + 0.5) * ${f1(q.pitch)} / Z; float i = -1.0, grain = mod(k.x * 7.0 + k.y * 3.0, 13.0);
    for (int n = 0; n < ${PUFFS}; n++) {
        vec4 p = u_s[n]; float f = (u_clock - p.z) / ${f1(LIFE)};
        if (f <= 0.0 || f >= 1.0 || p.w <= 0.0) continue;
        vec2 o = c - p.xy - vec2(-178.0 * f, -58.0 * f * f); float h = length(o) / ((9.0 + 34.0 * f) * p.w);
        if (h < 1.0 + 0.1 * sin(k.x + k.y) && grain >= 13.0 * f * f) i = h > 0.80 ? 0.0 : o.y > 5.0 ? 4.0 : 5.0;
    }
    if (i < 0.0) { gl_FragColor = vec4(0.0); return; }
    out4((i < 0.5 ? DARK : i < 4.5 ? vec3(0.557, 0.733, 0.071) : LIME) * lcd(a, 0.0), 1.0);
}`;

/* the revs: 33 blocks, a quarter of a thousand each on the picture's scale to 8; the block the revs are in fills column by column. Those past this car's redline are hatched.
 * Under them the scale's line, with a mark a thousand */
const REV = { x: 64, pitch: 58.26, x2: 1232.5, pitch2: 59.1, from: 20, w: 51.5, y0: 14, y1: 61, n: 33, line: [71.5, 1978.5], at: [75.5, 1974.0], per: 32 };
const REV_FS = (q, A) => { const h = A.at.hatch; return HEAD(q, 'rev') + SHEET(A) + `uniform float u_rpm;
uniform float u_red;
uniform float u_n;
uniform float u_shift;
uniform float u_flash;
void main() {
    SCREEN_PX
    float al = 0.0;
    if (m.y < 63.0) {
        vec3 b = m.x < ${f1(REV.x2 - 4)} ? vec3(${f1(REV.x)}, ${f1(REV.pitch)}, 0.0) : vec3(${f1(REV.x2)}, ${f1(REV.pitch2)}, ${f1(REV.from)});        // (the picture's blocks stand a little wider from the 21st on)
        float j = floor((m.x - b.x) / b.y), i = j + b.z, x = m.x - b.x - j * b.y, y = m.y - ${f1(REV.y0)}, w = ${f1(REV.w)};
        if (i >= 0.0 && i < ${f1(REV.n)} && x >= 0.0 && x < w && y >= 0.0 && y < ${f1(REV.y1 - REV.y0)}) {
            float lvl = u_rpm * ${f1(REV.per)} - i, mid = (b.x + j * b.y + ${f1(REV.w / 2 - REV.at[0])}) / ${f1(REV.at[1] - REV.at[0])};
            float edge = min(min(x, w - x), min(y, ${f1(REV.y1 - REV.y0)} - y));
            al = max(step(edge, 6.0), step(floor(x / 6.5) * 6.5, lvl * w - 0.5) * step(0.001, lvl) * (1.0 - u_shift * step(u_flash, 0.5)));        // (past the shift point they blink)
            if (mid >= u_red && al < 0.5) { vec2 z = vec2(${f1(h[0])}, ${f1(h[1])}) + vec2(x, y) * Z; al = step(shade(z), 1.5); }
        }
    } else {
        float t = (m.x - ${f1(REV.at[0])}) / ${f1(REV.at[1] - REV.at[0])} * u_n, k = abs(fract(t + 0.5) - 0.5) / u_n * ${f1(REV.at[1] - REV.at[0])};
        al = step(${f1(REV.line[0])}, m.x) * step(m.x, ${f1(REV.line[1])}) * max(step(137.7, m.y) * step(m.y, 146.2), step(119.0, m.y) * step(m.y, 140.0) * step(k, 4.5));
    }
    out4(DARK * lcd(a, 1.0), al * on_(a));
}`; };

/* the fuel: the pump, seven pieces; under 0: not known, none full */
const FUEL = { x: 233.7, y0: 243, y1: 294, pitch: 37.4, w: 30.5, n: 7 };
const FUEL_FS = (q, A) => { const p = A.at.pump, g = group(q, 'left'); return HEAD(q, 'left') + SHEET(A) + `uniform float u_fill;
uniform float u_page;
void main() {
    SCREEN_PX
    vec2 z = a - vec2(${f1(g.x + Math.round(78 * g.z))}, ${f1(g.y + Math.round(222 * g.z))}); float al = 0.0;
    if (z.x >= 0.0 && z.y >= 0.0 && z.x < ${f1(p[2])} && z.y < ${f1(p[3])}) al = step(shade(z + vec2(${f1(p[0])}, ${f1(p[1])})), 2.5);
    float i = floor((m.x - ${f1(FUEL.x)}) / ${f1(FUEL.pitch)}), x = m.x - ${f1(FUEL.x)} - i * ${f1(FUEL.pitch)}, y = m.y - ${f1(FUEL.y0)}, h = ${f1(FUEL.y1 - FUEL.y0)}, w = i > 5.5 ? 37.0 : ${f1(FUEL.w)};
    if (i >= 0.0 && i < ${f1(FUEL.n)} && x < w && y >= 0.0 && y < h) al = i < u_fill ? 1.0 : step(min(min(x, w - x), min(y, h - y)), 6.0);
    out4(DARK * lcd(a, 1.0), al * u_page * on_(a));
}`; };

/* its own start: the display wakes, a chequered flag runs across, the gauges stand there. BMW's lamps stay lit */
const GAUGES = 1.35, END = 2.0;
const START_FS = (q, w, h) => HEAD(q) + OPEN(q) + `uniform float u_start;
void main() {
    float t = u_start; if (t <= 0.0 || t >= ${f1(END)}) { gl_FragColor = vec4(0.0); return; }
    SCREEN_PX
    vec2 k = floor(a / ${f1(q.pitch)}); float full = step(0.0, a.x) * step(0.0, a.y) * step(a.x, ${f1(w)}) * step(a.y, ${f1(h)});
    vec3 c = mix(vec3(0.0), LIME, step(hash(floor(k * 0.5)), t / 0.35));
    vec2 f = floor(k / 11.0); float x = k.x * ${f1(q.pitch)} / ${f1(w)}, flag = step(x, (t - 0.40) / 0.45) * step((t - 0.85) / 0.45, x);
    c = mix(c, mix(LIME, DARK, mod(f.x + f.y, 2.0)), flag);
    float gone = step(hash(floor(k * 0.5) + 31.0), (t - 1.45) / 0.45);
    out4(c * lcd(a, 0.0), full * (1.0 - gone) * open_(a + vec2(${f1(q.x)}, ${f1(q.y)})));
}`;
const START = { GAUGES: GAUGES, END: END, build: (s, fx) => { const q = screenOf(s), A = artOf(s); fx('start', { x: q.x, y: q.y, w: A.W, h: A.H }, 9, START_FS(q, A.W, A.H), {}, ['start']); s.L.start.off = true; } };

/* ---------- the drive: what moves, and when ---------- */
/* anything the driver must see first: doors, a belt, heat, BMW showing something on the panel, a speed no longer read */
function alert(d, panel) {
    if (!d || d.fresh === false || d.speed === null || d.speed === undefined) return 'no speed';
    if (panel !== undefined && panel !== 'shown') return 'BMW is showing something';
    if (d.doors && d.doors.some(Boolean)) return 'a door is open';
    if (d.belts && d.belts.some((v) => v === 2) && Number(typeof d.speedNow === 'number' ? d.speedNow : d.speed) > 0) return 'a belt is open';     // (standing, nobody has to wear one)
    if (d.oilC >= 130 || d.coolantC >= 115) return 'temperature';
    if (d.warning) return 'warning';
    return '';
}
const FRAME_MS = 1000 / 30, r4 = (v) => Math.round(v * 10000) / 10000, clamp = (v, a, b) => Math.max(a, Math.min(b, v));
/* posts a second for km/h. Straight up to town speed, then ever less more: at 30 pictures a second a road that passes in half steps would seem to run backwards */
const pace = (kmh) => 12 * kmh / (kmh + 180);
/* standing, the revs drive the road (1.31.1, the owner's order): the km/h they stand for. From above a cold engine's idle; full at the redline */
const REV_FROM = 1300, REV_KMH = 170, revKmh = (rpm, red) => (typeof rpm === 'number' && rpm > REV_FROM ? REV_KMH * Math.min(1, (rpm - REV_FROM) / ((red || 7000) - REV_FROM)) : 0);
const LANE_STEP = 1 / 1.5;                                     // (a lane mark for each post and a half)
class Ride {
    constructor(s) {
        this.s = s; this.timer = null; this.at = 0; this.phase = 0; this.v = 0; this.acc = 0; this.last = null; this.lastAt = 0; this.t = 0; this.slot = 0; this.due = 0; this.shown = false; this.why = ''; this.rolls = false;
        this.puffs = new Array(PUFFS * 4).fill(0); this.vec = [0, 0, 0, 0]; this.far = [0, 0, 0, 0];                // (made once, used again: nothing is made while it runs)
        this.sent = '';
    }
    kmh() { const d = this.s.d; if (!d || d.speed === null || d.speed === undefined) return 0; const v = typeof d.speedNow === 'number' ? d.speedNow : Number(d.speed) || 0; return Math.max(0, d.speedUnit === 'mph' ? v * 1.609344 : v); }
    /* what the road goes by: the car's speed; standing, its revs, which fade out up to 30 km/h as it drives off */
    going() { const v = this.kmh(), d = this.s.d; return v >= 30 || !d ? v : Math.max(v, revKmh(d.rpm, this.s.o.redline) * (1 - v / 30)); }
    allowed() { const s = this.s; return !!s.o.motion && (s.state === 'shown' || s.state === 'intro'); }
    /* called with every value of the car's: starts the clock when there is something to move, never keeps one for nothing */
    poke() {
        const s = this.s;
        if (!this.allowed()) { if (this.timer || this.shown) this.halt(); return; }
        const why = alert(s.d, s.panel); if (why !== this.why) { this.why = why; if (why) s.log.info('scenery stands: ' + why); }
        if (why) { this.halt(); return; }
        if (!this.timer && this.going() > 0) { this.at = Date.now(); this.last = null; this.timer = setInterval(() => { try { this.step(Date.now()); } catch (e) { this.halt(); s.log.warn('ride: ' + (e && e.stack || e)); } }, FRAME_MS); }
    }
    /* now, where it is: the road stands, no smoke */
    halt() { clearInterval(this.timer); this.timer = null; this.v = this.acc = 0; this.last = null; this.vec[2] = this.vec[3] = 0; this.clear(); this.send(); }
    stop() { clearInterval(this.timer); this.timer = null; }
    /* back to the picture's own road, with nothing seen of it */
    rest() { this.stop(); this.phase = this.v = this.acc = 0; this.last = null; this.vec.fill(0); this.far.fill(0); this.clear(); this.send(); }
    clear() { for (let i = 3; i < this.puffs.length; i += 4) this.puffs[i] = 0; this.due = 0; if (this.shown) { this.shown = false; this.s._want('smoke', false); } }
    send() {
        const s = this.s; if (!s.cr || !s.V || !s.V.road) return;
        const v = this.vec, j = v.join(); if (j !== this.sent) { this.sent = j; s.cr.setValue(s.V.road.ref, v.slice()); s.cr.setValue(s.V.far.ref, this.far.slice()); }
        if (this.shown) s.cr.setValue(s.V.clock.ref, r4(this.t));
    }
    /* the pace of the speed itself, from the speed the car says: no pedal is read (none is proven), so the smoke follows what the pedal did */
    pull(kmh, now) {
        if (this.last === null) { this.last = kmh; this.lastAt = now; return; }
        const dt = (now - this.lastAt) / 1000; if (dt < 0.1) return;
        this.acc += ((kmh - this.last) / dt - this.acc) * Math.min(1, dt / 0.35); this.last = kmh; this.lastAt = now;
    }
    step(now) {
        const s = this.s, dt = clamp((now - this.at) / 1000, 0, 0.1), to = this.going(); this.at = now;
        if (!this.allowed() || alert(s.d, s.panel)) { this.halt(); return; }
        // (the smoke: by the speed as soon as it drives, by the revs before; one is not measured against the other)
        const kmh = this.kmh(), rolls = kmh > 0; if (rolls !== this.rolls) { this.rolls = rolls; this.last = null; this.acc = Math.max(0, this.acc); }
        this.pull(rolls ? kmh : to, now); this.v += (to - this.v) * (1 - Math.exp(-dt / 0.22)); this.t += dt; if (this.t > 600) { this.t = 0; this.clear(); }
        if (to <= 0 && this.v < 0.8) { this.halt(); return; }        // (rolled out: it stands where it is, the car back in its place)
        this.phase += pace(this.v) * dt; if (this.phase > 7200) this.phase -= 7200;
        const p = this.phase, go = Math.min(1, this.v / 25), z = s.pkZ, x = 44 * z * go * (0.75 * Math.sin(p * Math.PI / 24) + 0.25 * Math.sin(p * Math.PI / 9));
        const bob = go * (Math.sin(this.t * (9 + this.v * 0.05)) + 0.6 * Math.sin(this.t * 23)) * 1.5 * z;
        this.vec[0] = r4(p % 1) % 1; this.vec[1] = r4(p * LANE_STEP % 1) % 1; this.vec[2] = Math.round(x); this.vec[3] = Math.round(bob);
        // the hills go to the side the car turns away from, as far as it has turned: they stay there when it stops. The clouds: with them, and a little of their own
        const turn = 64 * Math.sin(p * Math.PI / 24) + 22 * Math.sin(p * Math.PI / 9);
        this.far[0] = r4(p % LAP); this.far[1] = Math.round(turn * z); this.far[2] = Math.round((turn * 0.6 + p * 2048 / 1800) * z);
        this.smoke(dt, Math.round(x) / z); this.send();
    }
    /* more and bigger the harder it pulls; a little while it rolls evenly; none while it slows down */
    smoke(dt, x) {
        const pull = clamp(this.acc / 14, 0, 1), slows = this.acc < -2.5;
        this.due -= dt;
        if (!slows && this.v > 1.5 && this.due <= 0) {
            this.due = pull > 0.08 ? 0.26 - 0.14 * pull : 0.55;
            const i = this.slot * 4, q = this.puffs; this.slot = (this.slot + 1) % PUFFS;
            q[i] = Math.round(EXHAUST[0] + x); q[i + 1] = EXHAUST[1]; q[i + 2] = r4(this.t); q[i + 3] = pull > 0.08 ? r4(0.75 + 0.5 * pull) : 0.5;
            this.s.cr.uniform(this.s.L.smoke.ref, 'u_s', q, { type: 'vec4' });
            if (!this.shown) { this.shown = true; this.s._want('smoke', true); }
        }
        if (this.shown && !this.living()) this.clear();
    }
    living() { for (let i = 0; i < this.puffs.length; i += 4) if (this.puffs[i + 3] > 0 && this.t - this.puffs[i + 2] < LIFE) return true; return false; }
}

/* the page tyres: the car from above and its four tyres, as BCS NAV's, in the display's own greens and coarse pixels (its picture would be mush at this size); u_low: a low tyre solid dark, the others green */
const TYRES = { x: 290, y: 289, w: 75, h: 165 };
const TYRES_FS = (q) => HEAD(q, 'left') + `uniform vec4 u_low;
uniform float u_page;
void main() {
    SCREEN_PX
    vec2 g = floor(v_uv * vec2(15.0, 33.0)); float x = abs(g.x - 7.0), y = g.y, a_ = 0.0; vec3 k = DARK;
    float cut = y < 2.0 || y > 30.0 ? 3.0 : y < 3.0 || y > 29.0 ? 4.0 : 5.0;
    if (x <= cut && y >= 1.0 && y <= 31.0) { a_ = 1.0; k = x >= cut || y == 1.0 || y == 31.0 ? DARK : (y > 9.5 && y < 13.5 && x < 4.0) || (y > 23.5 && y < 26.5 && x < 4.0) ? DARK : vec3(0.780, 0.957, 0.224); if (x == 4.0 && y > 14.0 && y < 23.0) k = vec3(0.330, 0.520, 0.070); }
    else if (x >= 6.0 && ((y > 4.5 && y < 11.5) || (y > 21.5 && y < 28.5))) { vec2 l = y < 16.0 ? u_low.xy : u_low.zw; a_ = 1.0; k = mix(vec3(0.400, 0.600, 0.070), DARK, g.x < 7.0 ? l.x : l.y); }
    out4(k * lcd(a, 1.0), a_ * u_page * on_(a));
}`;
/* ---------- made by scene.js _build() ---------- */
const screenOf = (s) => (s.o.bench ? s.o.bench.screen : SCREEN), artOf = (s) => (s.o.bench ? s.o.bench.art : FILES.art());
/* what the theme cannot be without: one of these not drawn, and BMW's own cluster comes back (scene.js broken()) */
const NEED = ['ground', 'art', 'view', 'tach', 'speed', 'unit', 'gear'];
function build(s, S_, fx, text) {
    const cr = s.cr, q = screenOf(s), A = artOf(s), bench = !!s.o.bench, sign = !bench && s.o.sign ? 1 : 0, z = q.z, at = (g) => { const o = group(q, g); return { z: o.z, X: (v) => q.x + o.x + Math.round(v * o.z), Y: (v) => q.y + o.y + Math.round(v * o.z) }; }, X = at().X, Y = at().Y;
    const box = (x, y, w, h, g) => { const o = at(g); return { x: o.X(x), y: o.Y(y), w: Math.round(w * o.z), h: Math.round(h * o.z) }; }, ink = DARK.concat(1), lime = LIME.concat(1);
    s.pkZ = z;
    s.V.road = { ref: cr.value({ target: 'panel', type: 'vec4', v: [0, 0, 0, 0] }), anim: 0 }; s.V.far = { ref: cr.value({ target: 'panel', type: 'vec4', v: [0, 0, 0, 0] }), anim: 0 }; s.V.clock = { ref: cr.value({ target: 'panel', type: 'float', v: 0 }), anim: 0 };
    cr.set(fx('ground', { x: 0, y: 0, w: 1920, h: 720 }, 0, MS.GROUND, { u_bottom: bench ? 720 : (s.o.bottom || 652) + 9, u_sign: sign, u_line: bench ? [0, 0, 0] : [1, 1, 1] }), s.direct ? { exclusive: 1 } : { exclusive: 1, preload: 1 });
    const tex = cr.asset({ target: 'panel', format: 'r8', w: A.w, h: A.h, sampling: 'nearest' }), pal = cr.asset({ target: 'panel', w: 8, h: 1, sampling: 'nearest' });
    cr.pixels(pal, null, Buffer.from(A.pal, 'base64')); cr.pixels(tex, null, zlib.inflateSync(Buffer.from(A.px, 'base64')));
    const sheet = (ref) => { cr.bind(ref, 'u_tex', tex); cr.bind(ref, 'u_pal', pal); return ref; }, road = (ref) => { cr.link(ref, 'u_road', s.V.road.ref); return ref; };
    sheet(fx('art', { x: q.x, y: q.y, w: A.W, h: A.H }, 1, ART(q, A), { u_sign: sign }));
    { const y = Y(VIEW.y0); cr.link(sheet(fx('view', { x: q.x, y: y, w: A.W, h: Y(VIEW.y1) - y }, 1, VIEW_FS(q, A), { u_sign: sign })), 'u_far', s.V.far.ref);
        const r = { x: q.x, y: y, w: A.W, h: Y(VIEW.y1) - y }, ref = cr.mesh({ target: 'panel', klass: 'overlay', z: 42, x: r.x, y: r.y, w: r.w, h: r.h, visible: 0, projection: 'ortho', ortho_h: r.h, near: 0.1, far: 10, cz: 5 });
        cr.part(ref, 1, { vs: WOODS_VS(q, r), fs: WOODS_FS(q, A), depth: 0, cull: 'none', blend: 'premultiplied' }); cr.uniform(ref, 'u_sign', [sign], { part: 1 }); cr.geometry(ref, 1, woods(q, A)); cr.bind(ref, 'u_tex', tex, 1); cr.bind(ref, 'u_pal', pal, 1);
        [['u_live', 'live'], ['u_rev', 'rev'], ['u_far', 'far']].forEach((k) => cr.link(ref, k[0], s.V[k[1]].ref, 1)); s.L.woods = { ref: ref, page: '' }; }
    const ry = Y(ROAD.y0); road(sheet(fx('road', { x: q.x, y: ry, w: A.W, h: Y(ROAD.y1) - ry }, 2, ROAD_FS(q, A), { u_sign: sign })));
    { const r = box(CAR.x - CAR.dx, CAR.y - CAR.dy, 304 + 2 * CAR.dx, 200 + 2 * CAR.dy); r.h = Math.min(r.h, Y(ROAD.y1) - r.y); road(sheet(fx('car', r, 3, CAR_FS(q, A), { u_brake: 0 }))); }
    cr.link(fx('smoke', box(CLOUD.x, CLOUD.y, CLOUD.w, CLOUD.h), 4, SMOKE_FS(q), {}), 'u_clock', s.V.clock.ref); cr.uniform(s.L.smoke.ref, 'u_s', new Array(PUFFS * 4).fill(0), { type: 'vec4' }); s.L.smoke.off = true;
    const n = s.max / 1000, red = Math.round(s.o.redline / s.max * 10000) / 10000;
    sheet(fx('tach', box(56, 8, 1944, 140, 'rev'), 3, REV_FS(q, A), { u_red: red, u_n: n, u_shift: 0 }, ['rpm'])); cr.link(s.L.tach.ref, 'u_flash', s.V.flash.ref);
    if (!bench) { const F = require('./shiftfx'); F.add(s, fx, 'shift', F.POCKET, 4, F.POCKET_FS); }
    sheet(fx('fuel', box(70, 216, 442, 146, 'left'), 3, FUEL_FS(q, A), { u_fill: -1 }, ['page'], 'empty'));
    // the writing: each where the picture has it. (x: its left, its middle, or its right end)
    const F = fonts(s), line = (name, font, x, y, w, align, color, g, o) => { const { X, Y, z } = at(g), f = F[font], h = f.lineHeight, gap = Math.round({ pkbig: 19, pkgear: 13, pkfoot: 11, pkbar: 11, pkrange: 6, pkunit: 6, pkslim: 7 }[font] * z), W = Math.round(w * z), x0 = align === 'left' ? X(x) : align === 'right' ? X(x) - W + gap : X(x) - Math.round((W - gap) / 2);
        text(name, font, [x0, Y(y), W, h], color, align, Object.assign({ n: 12, at: 0.45, size: h }, o)); };
    { const f = F.pkrev, parts = {}, { X, Y, z } = at('rev'), r = [X(20), Y(74), Math.round(2000 * z), f.lineHeight]; for (let i = 0; i <= n; i++) parts['n' + i] = [X(REV.at[0] + (REV.at[1] - REV.at[0]) * i / n) - r[0] + Math.round(2 * z), f.lineHeight / 2, 'center'];
        s.group('figs', 'pkrev', r, ink, parts, { n: 12, at: 0.45, size: f.lineHeight }); for (let i = 0; i <= n; i++) s._say('n' + i, i); }
    line('speed', 'pkbig', 1224, 206, 600, 'right', ink, 'num', { n: 4 }); line('unit', 'pkunit', 1262, 324, 200, 'left', ink, 'num', { n: 4 });
    line('range', 'pkrange', 370, 318, 300, 'center', ink, 'left', { page: 'empty' });
    line('p_a', 'pkfoot', 290, 244, 440, 'center', ink, 'left', { page: 'trip power temps g' }); line('p_b', 'pkfoot', 290, 318, 440, 'center', ink, 'left', { page: 'trip power temps g' });
    if (s.pages.indexOf('tyres') >= 0) {
        fx('ty_car', box(TYRES.x - TYRES.w / 2, TYRES.y - TYRES.h / 2, TYRES.w, TYRES.h, 'left'), 3, TYRES_FS(q), { u_low: [0, 0, 0, 0] }, ['page'], 'tyres');
        [0, 1, 2, 3].forEach((i) => line('ty' + i, 'pkfoot', TYRES.x + (i % 2 ? 118 : -118), i > 1 ? 318 : 244, 180, 'center', ink, 'left', { page: 'tyres' }));
    }
    line('gear', 'pkgear', 1799.6, 219, 340, 'center', ink, 'right', { n: 4 }); line('mode', 'pkfoot', 1803, 341, 300, 'center', lime, 'right'); line('mode2', 'pkslim', 1803, 341, 300, 'center', lime, 'right');
    // (at the foot: the trip between BMW's lamps and its gear window; clock and temperature a little in from the edges)
    { const e = bench ? 0 : 60; line('clock', 'pkbar', 49.5 + e, 714, 260, 'left', lime); line('trip', 'pkbar', 1025.5, 714, bench ? 760 : 548, 'center', lime); line('temp', 'pkbar', 2001 - e, 714, 300, 'right', lime); }
    s.ride = new Ride(s);
}

const no = (v) => v === null || v === undefined || v === '';
/* the driving mode, as much of its name as the plate holds */
const MODE = { 'SPORT PLUS': 'SPORT+', 'SPORT IND': 'S-INDIV', 'COMFORT PLUS': 'COMFORT+', 'COMFORT IND': 'C-INDIV', 'ECO PRO PLUS': 'ECO PRO+', 'ECO PRO IND': 'E-INDIV', ADAPTIVE: 'ADAPTIVE' };
const modeText = (d) => { const m = d.modeName || { sport: 'SPORT', comfort: 'COMFORT', eco: 'ECO PRO' }[d.mode] || ''; return MODE[m] || m || '--'; };
/* whole degrees, as the picture shows them */
const tempText = (d) => { if (no(d.outside)) return '--' + (d.tempUnit || ''); const v = Math.round(Number(d.outside)); return (v < 0 ? '-' : '+') + Math.abs(v) + d.tempUnit; };
const whole = (v) => (no(v) ? '--' : String(Math.round(v)));
function pageText(page, d) {
    if (page === 'power') return [whole(d.power) + ' ' + String(d.powerUnit || '').toUpperCase(), whole(d.nm) + ' NM'];
    if (page === 'temps') return ['OIL ' + whole(d.oil) + (d.tempUnit || ''), 'H2O ' + whole(d.coolant) + (d.tempUnit || '')];
    if (page === 'g') return ['LAT ' + (d.gOk ? Math.abs(d.gLat).toFixed(2) : '--'), 'LON ' + (d.gOk ? Math.abs(d.gLong).toFixed(2) : '--')];
    return [d.use ? d.use[0] + ' ' + String(d.use[1]).replace(/ ?km$/, '').toUpperCase() : 'AVG --', whole(d.trip) + ' ' + (d.farUnit || 'km')];
}
/* what stands open, in the trip's place: BMW's own line, which says it, is covered (1.31.0). doors: four doors, bonnet, boot */
const openText = (d) => { const o = d.doors || []; return o[0] || o[1] || o[2] || o[3] ? 'DOOR OPEN' : o[4] ? 'BONNET OPEN' : o[5] ? 'BOOT OPEN' : ''; };
/* the values, from scene.js _draw() */
function draw(s, d) {
    s._say('speed', no(d.speed) ? '--' : d.speed); s._say('unit', d.speedUnit); s._say('gear', d.gear || '-'); { const m = modeText(d), slim = m.length > 5; s._say('mode', slim ? '' : m); s._say('mode2', slim ? m : ''); }
    s._uni('fuel', 'u_fill', no(d.fuel) ? -1 : Math.round(clamp(d.fuel, 0, 1) * FUEL.n)); s._say('range', whole(d.range) + (d.range >= 1000 ? '' : ' ') + (d.farUnit || 'km'));
    if (s.page === 'tyres') { const l = d.tyres || []; s._uni('ty_car', 'u_low', [0, 1, 2, 3].map((i) => (l[i] && l[i][2] ? 1 : 0))); [0, 1, 2, 3].forEach((i) => s._say('ty' + i, (l[i] && l[i][0]) || '--')); }
    else if (s.page !== 'empty') { const t = pageText(s.page, d); s._say('p_a', t[0]); s._say('p_b', t[1]); }
    s._say('clock', d.clock || '--:--'); s._say('trip', openText(d) || (s.page === 'tyres' && (d.tyres || []).some((q) => q && q[2]) ? 'TYRE LOW' : '') || 'TRIP  \u00a0' + (no(d.way) ? '--' : d.way) + ' ' + (d.farUnit || 'km')); s._say('temp', tempText(d));
    brake(s, d.brake);
    s._uni('end', 'u_line', [1, 1, 1]);        // (its shutdown: the bar at the foot goes dark with the rest)
    s.ride.poke();
}
/* the brake lights, in the moment the speed says so (main.js onSpeed) */
function brake(s, on) { s._uni('car', 'u_brake', on === true ? 1 : 0); }
const AFTER = { gone: [1.9, 2.0], slow: 1 };
module.exports = { START, AFTER, PAGES, NEED, build, draw, brake, place, fit: (r) => r, left: () => ({ x: 880, y: 300, w: 160, h: 96 }), FIT, SOFT, FONTS, fonts, SCREEN, SIGN: MS.SIGN, LAMPS: MS.LAMPS, GEAR: MS.GEAR, LINE: MS.LINE, Ride, alert, pace, revKmh, modeText, tempText, pageText, PUFFS, LIFE, LAP, REV, FUEL };
