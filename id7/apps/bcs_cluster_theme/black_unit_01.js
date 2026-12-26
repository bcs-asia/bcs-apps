// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 BCS Automotive Solutions
'use strict';
/*
 * BCS Cluster's BLACK UNIT 01 theme (1.16.0), after the owner's master.png (a reference only: never in the app) and his three clean plates for 900, 4000 and 7500 rpm.
 *
 * The art is ONE mesh over the panel. Every point of its grid knows where it stands on each of the three plates (tools/black_unit: joints.json, register.py, bake.py), so
 * between two poses the armour MOVES, and both plates are bent to the same outline: so one goes over into the other without a second face. Since 1.17.0 how far that is
 * follows from the pose itself, in the shader (PART): one number, u_pose, moves the points and the pictures. The revs alone drive it (Motion, below); it is slower than the car on
 * purpose. The needle, the figures and the speed do not go through it: they are as quick as in every other theme.
 *
 * The dials (centres 226 and 1694, 325, radius 222) and the strip from y 650 are the owner's measures, 1 to 1 on the 1920x720 panel. The dial's metal and face are a baked
 * picture, its scale is live: even, to the top speed set for the car (o.speed_top) and to the redline as set. Against the master: its speed scale was uneven, its red arc
 * stood still (here it is the speed), "x1000" stood under the raw figure (here at the scale).
 *
 * In layers since 1.33.0 (the owner's word): behind, two sheets of the plates' own smoke drift for themselves (SMOKE); before them he alone, cut out (tools/black_unit/layers.py), and
 * he rises out of it with the revs (RISE); embers go up, more with the revs, in a burst while he changes (SPARK, FIRE). "Moving art" off: the one plate, still, as before.
 *
 * BMW's: belt and airbag lamps, gear window, speed limit sign stay free (msport.js COVER), so the strip is in three pieces and the master's marks at x 593 are left out. The
 * arrows light only from d.turn, the car's own lamps [left, right]; no signal of them is known yet (data.js), so they are not there. A value not given is "--" or not there.
 */
const fs = require('fs'), path = require('path'), zlib = require('zlib');
const S = require('./shaders'), MS = require('./msport'), MR = require('./mroad'), SF = require('./shiftfx'), PT = require('./parts'), CARS = require('./car');
const SIGN = MS.SIGN, LAMPS = MS.LAMPS, GEAR = MS.GEAR, LINE = MS.LINE, f1 = MR.f1;
const BRAKE = { x0: 1840, x1: 1908, y0: 203, y1: 272 };        // where BMW draws its parking brake lamp, over ours, on a black box that stays when the lamp is out (the owner's photo, 2026-12-26)
const L = [310, 325], R = [1610, 325], RADIUS = 222, STRIP = 650, ART_H = 648, DIAL = 452;        // (DIAL: what of its 456 pixels the panel's edge leaves)
const FIT = { k: 1, x: 0, y: 0 }, SOFT = 1, FONTS = ['bunum', 'mrnum', 'mstext', 'text'], FONT = { bunum: { line: 88, cap: 66 } };
const MINE = /^(art|smoke|spark|dial[LR]|scale[LR]|fig[LR]|tach|speed|unit|rev|rev_unit|x1000|clock|marks|turn|foot[LMR]|b_.*|title|shift|shiftL)$/;
const place = (name, r) => (MINE.test(name) ? Object.assign({ u: [r.x, r.y, r.w, r.h] }, r) : MR.place(name, r));
const scaleOf = (name) => (MINE.test(name) ? 1 : MR.scaleOf(name));
/* where BCS NAV's phone map goes: between the dials, over BMW's speed limit sign */
const left = (o) => ({ x: 464, y: 92, w: 992, h: (o.sign ? Math.floor(SIGN.y - SIGN.r) - 1 : 632) - 92 });

/* ---------- the speed's scale: even, to the top of this car's: [top, a figure each] ---------- */
const TOPS = { 260: { 'km/h': [260, 20], mph: [160, 20] }, 300: { 'km/h': [300, 30], mph: [180, 20] }, 330: { 'km/h': [330, 30], mph: [220, 20] } };
const topOf = (speedTop, unit) => (TOPS[speedTop] || TOPS[330])[unit === 'mph' ? 'mph' : 'km/h'];
const speedPart = (v, unit, speedTop) => (v === null || v === undefined || isNaN(v) ? 0 : Math.round(Math.max(0, Math.min(1, v / topOf(speedTop, unit)[0])) * 10000) / 10000);
/* a figure's middle on a dial, t 0 to 1 over 270 degrees */
const at = (c, t, r) => { const a = (-135 + 270 * t) * Math.PI / 180; return [c[0] + r * Math.sin(a), c[1] - r * Math.cos(a)]; };

/* ---------- the revs to the pose (pure, tested without a car) ---------- */
/* 0: the plate of 900 rpm (head down), 1: of 4000 (head up, the chest lit), 2: of 7500 (full power). Idle to 970 still; from there he
 * rises at once (1.33.0, the owner's word: to be seen between 1000 and 2000), up at 2600, held to 3600, braced, full power from 6600 */
const POSE = [[970, 0], [1420, 0.34], [1560, 0.72], [2000, 0.88], [2600, 1], [3600, 1], [4700, 1.34], [4900, 1.72], [6600, 2]];       // (steep where one plate goes over into the next, PART: nobody drives long at half of two capes)
const RISE = 34;        // how much lower he stands at idle, in the smoke, than on the plates
function poseAt(rpm) {
    if (!(rpm > POSE[0][0])) return 0;
    for (let i = 1; i < POSE.length; i++) if (rpm < POSE[i][0]) { const a = POSE[i - 1], b = POSE[i]; return a[1] + (b[1] - a[1]) * (rpm - a[0]) / (b[0] - a[0]); }
    return 2;
}
/* the owner's numbers (2026-12-26). soft: the revs' filter, ms; band: they must turn round by twice this before the art does (so it stands still however they tremble);
 * second: the pose's own filter, ms; up, down: poses a second at most. All by the time that has passed, so the same at 30, 60 or 120 pictures a second */
const MOVE = { soft: 110, band: 60, second: 80, up: 2.6, down: 1.7, over: 1.25 };      // (soft 170, second 95, up 1.8, down 1.55 before 1.33.0). over: while one plate goes over into the next, so that it is a movement, no switch
class Motion {
    constructor() { this.reset(); }
    reset() { this.f = null; this.x = 0; this.held = 0; this.pose = 0; this.t = null; this.rest = true; }
    /* rpm as read; null (not given any more): back to idle. From wherever it stands: nothing starts again */
    aim(rpm) { this.x = rpm > 0 ? rpm : 0; if (this.f === null) { this.f = this.x; this.held = this.x; } this.rest = false; }
    /* on to t, ms; true: at rest */
    step(t) {
        const all = this.t === null ? 16 : Math.max(0, Math.min(100, t - this.t)); this.t = t; if (this.f === null) return (this.rest = true);
        // (in small steps: the change from plate to plate, where he is slower, begins and ends at the same place at every picture rate)
        let to = this.pose; const n = Math.max(1, Math.ceil(all / 4.2)), dt = all / n;
        for (let i = 0; i < n; i++) {
            this.f += (this.x - this.f) * (1 - Math.exp(-dt / MOVE.soft)); if (Math.abs(this.x - this.f) < 2) this.f = this.x;
            this.held = Math.max(this.f - MOVE.band, Math.min(this.f + MOVE.band, this.held));
            to = poseAt(this.held); const d = to - this.pose; if (Math.abs(d) < 0.0008) { this.pose = to; continue; }
            const w = this.pose % 1, slow = w > 0.28 && w < 0.76; this.pose += Math.max(-(slow ? MOVE.over : MOVE.down) * dt / 1000, Math.min((slow ? MOVE.over : MOVE.up) * dt / 1000, d * (1 - Math.exp(-dt / MOVE.second))));
        }
        return (this.rest = this.pose === to && this.f === this.x);
    }
}
/* a gear up, sure: the car says a higher forward gear while it moves, and the revs have fallen for it. True once for each */
const SHIFT = { fall: 250, within: 700, look: 700 };
class Upshift {
    constructor() { this.gear = null; this.due = null; this.seen = []; }
    step(gear, rpm, moving, t) {
        const m = /^[DSM](\d+)$/.exec(String(gear || '')), g = m ? Number(m[1]) : null;
        if (typeof rpm === 'number') { this.seen.push([t, rpm]); while (this.seen[0][0] < t - SHIFT.look) this.seen.shift(); } else this.seen = [];
        if (g === null || !moving) { this.gear = g; this.due = null; return false; }
        if (this.gear !== null && g > this.gear) this.due = { t: t, top: this.seen.reduce((a, q) => Math.max(a, q[1]), 0) }; else if (g < this.gear) this.due = null;
        this.gear = g;
        if (this.due && t - this.due.t > SHIFT.within) this.due = null;
        if (!this.due || typeof rpm !== 'number' || rpm > this.due.top - SHIFT.fall) return false;
        this.due = null; return true;
    }
}

/* ---------- the art ---------- */
const VS = `precision highp float;
attribute vec3 a_position;
attribute vec3 a_normal;
attribute vec2 a_texcoord;
uniform mat4 u_mvp;
uniform float u_pose;
uniform float u_kick;
varying vec2 v_a;
varying vec2 v_b;
varying vec2 v_c;
varying vec2 v_p;
void main() {
    // where the point stands on the three plates: normal, position, texcoord; position.z: how much of the armour it is
    vec2 a = a_normal.xy, b = a_position.xy, c = a_texcoord, p = u_pose < 1.0 ? mix(a, b, u_pose) : mix(b, c, u_pose - 1.0);
    p += vec2(-5.0, 3.0) * u_kick * a_position.z; p.y += ${f1(RISE)} * (1.0 - smoothstep(0.0, 1.0, u_pose)) * a_position.z; v_p = p; v_a = a / vec2(1920.0, 720.0); v_b = b / vec2(1920.0, 720.0); v_c = c / vec2(1920.0, 720.0);
    gl_Position = u_mvp * vec4(p.x - 960.0, ${f1(ART_H / 2)} - p.y, 0.0, 1.0);
}`;
/* the part of the way between two poses in which one plate goes over into the other */
const PART = [0.30, 0.74];
const MAPS = left({ sign: false });
/* what the art and the smoke have in common: the page's dark, BMW's places, the phone's map open. c, a: the colour (already times a) and how solid */
const OPEN = `uniform float u_none;
uniform float u_nav;
uniform float u_dim;
uniform float u_sign;
uniform float u_foot;
void open(vec2 p, inout vec3 c, inout float a) {
    // (a page of the BC button stands on it: darker behind that; the phone's map: open over it)
    float in_ = smoothstep(560.0, 700.0, p.x) * smoothstep(1360.0, 1220.0, p.x) * smoothstep(90.0, 170.0, p.y); c *= 1.0 - 0.80 * u_dim * in_;
    c *= 1.0 - 0.45 * smoothstep(585.0, 648.0, p.y);
    // (the picture goes over into black round BMW's box for the parking brake lamp, and on the left alike: so no box is seen, lamp on or off)
    { vec2 b = max(abs(vec2(abs(p.x - 960.0) - ${f1((BRAKE.x0 + BRAKE.x1) / 2 - 960)}, p.y - ${f1((BRAKE.y0 + BRAKE.y1) / 2)})) - vec2(${f1((BRAKE.x1 - BRAKE.x0) / 2)}, ${f1((BRAKE.y1 - BRAKE.y0) / 2)}), 0.0); c *= smoothstep(6.0, 120.0, length(b)); }
    vec2 m = min(p - vec2(${f1(MAPS.x)}, ${f1(MAPS.y)}), vec2(${f1(MAPS.x + MAPS.w)}, u_foot) - p); float k = 1.0 - u_nav * (1.0 - u_none) * smoothstep(0.0, 26.0, min(m.x, m.y));
    float r = length(p - vec2(${f1(SIGN.x)}, ${f1(SIGN.y)})) - ${f1(SIGN.r)}; c *= mix(1.0, smoothstep(0.0, 26.0, r), u_sign); k *= mix(1.0, clamp(r + 0.5, 0.0, 1.0), u_sign);
    k *= u_live * smoothstep(0.0, 0.2, u_rev); c *= smoothstep(0.1, 0.9, u_rev); c *= k; a *= k;
}
`;
const FS = (moves) => `precision highp float;
${moves ? 'uniform sampler2D u_ta;\nuniform sampler2D u_tc;\nuniform sampler2D u_tm;\nuniform float u_pose;' : ''}
uniform sampler2D u_tb;
uniform float u_shift;
uniform float u_live;
uniform float u_rev;
varying vec2 v_a;
varying vec2 v_b;
varying vec2 v_c;
varying vec2 v_p;
${OPEN}/* from one plate to the next, t the way between their poses (PART). It spreads from the chest's core outwards as a soft front, a little ragged: each spot goes over in a short
 * piece of the way, the cape after the head, so nowhere do two capes lie over each other for long */
float over(float t) {
    float s = smoothstep(${f1(PART[0])}, ${f1(PART[1])}, t), o = length((v_p - vec2(770.0, 430.0)) * vec2(1.0, 1.25)) / 1150.0 + 0.035 * sin(v_p.x * 0.017 + 2.0 * sin(v_p.y * 0.013)) + 0.035 * sin(v_p.y * 0.023 + v_p.x * 0.007);
    return smoothstep(0.0, 1.0, clamp(s * 3.4 - 2.4 * clamp(o, 0.0, 1.0), 0.0, 1.0));
}
void main() {
    if (u_rev <= 0.0) { gl_FragColor = vec4(0.0); return; }
    vec3 c; vec2 p = v_p; float a = 1.0;
    ${moves ? `// the plate of 4000 rpm and, k of it, the one before or after; each with where he is on it (u_tm: the three one under the other)
    float up = step(1.0, u_pose), k = mix(1.0 - over(u_pose), over(u_pose - 1.0), up); vec2 o = mix(v_a, v_c, up);
    float mb = texture2D(u_tm, vec2(v_b.x, (clamp(v_b.y, 0.002, 0.998) + 1.0) / 3.0)).r, mo = texture2D(u_tm, vec2(o.x, (clamp(o.y, 0.002, 0.998) + 2.0 * up) / 3.0)).r;
    a = mix(mb, mo, k); if (a <= 0.004) { gl_FragColor = vec4(0.0); return; }
    c = texture2D(u_tb, v_b).rgb * mb * (1.0 - k); if (k > 0.0) c += (up > 0.5 ? texture2D(u_tc, v_c).rgb : texture2D(u_ta, v_a).rgb) * mo * k;
    { float e = 4.0 * k * (1.0 - k), n = 0.5 + 0.5 * sin(p.x * 0.09 + 3.0 * sin(p.y * 0.05)) * sin(p.y * 0.11 + 2.0 * sin(p.x * 0.043)); c += (vec3(1.0, 0.36, 0.05) * e * (0.20 + 0.55 * n) + vec3(1.0, 0.80, 0.45) * pow(e * n, 6.0) * 0.5) * a; c = min(c, vec3(a)); }        // (the front itself: embers eating through)` : 'c = texture2D(u_tb, v_b).rgb;'}
    { float e = u_shift * smoothstep(0.02, 0.16, min(c.g, c.b) - c.r); c = mix(c, vec3(min(1.0, c.b * 1.35), max(c.r, c.g * c.g * 0.42), c.r * 0.6), e); }        // (the eyes, the only blue there is on him: red past the shift point)
    open(p, c, a); gl_FragColor = vec4(c, a);
}`;
/* ---------- the smoke behind him (1.33.0): two sheets of the plates' own, the far one slow, the near one bigger, quicker and brighter where it is thick. Each is the same picture pushed along by the
 * wind, twice, half a turn apart, and faded over while it is out of sight: it drifts on for ever and never jumps. As the cape blows: to the right */
const P = 'vec2 p = u_rect.xy + v_uv * u_rect.zw;\n';
const SMOKE = { x: 0, y: 0, w: 1920, h: ART_H }, WIND = { far: [11.0, 78, -10], near: [8.0, 150, -26] };       // (seconds a turn, pixels a turn)
const SMOKE_FS = S.HEAD + `uniform sampler2D u_tex;
uniform float u_time;
uniform float u_pose;
${OPEN}vec3 at(vec2 q) { q = abs(q / vec2(1920.0, 720.0)); return texture2D(u_tex, 1.0 - abs(1.0 - mod(q, 2.0))).rgb; }
vec3 drift(vec2 p, vec2 w, float turn) {
    float f = fract(u_time / turn), g = fract(f + 0.5); vec2 v = w * (1.0 + 0.35 * sin(p.y * 0.007 + p.x * 0.002)) + vec2(0.0, 0.16 * w.x * sin(p.x * 0.006 + 1.0));
    float k = abs(1.0 - 2.0 * f); return mix(at(p - v * (f - 0.5)), at(p - v * (g - 0.5) + vec2(310.0, 0.0)), k * k * (3.0 - 2.0 * k));
}
void main() {
    ${P}    vec3 c = drift(p, vec2(${f1(WIND.far[1])}, ${f1(WIND.far[2])}), ${f1(WIND.far[0])}) * 1.02, n = drift(p * vec2(-0.55, 0.62) + vec2(1500.0, 120.0), vec2(${f1(-WIND.near[1] * 0.55)}, ${f1(WIND.near[2] * 0.62)}), ${f1(WIND.near[0])});
    float k = smoothstep(0.20, 0.44, n.g) * 0.62, a = 1.0; c = mix(c * 0.92, n * 1.12, k);
    // (the light of his core on it at full power)
    c += vec3(0.42, 0.17, 0.03) * c.g * 1.6 * smoothstep(0.7, 2.0, u_pose) * exp(-length((p - vec2(820.0, 430.0)) / vec2(1.5, 1.0)) / 260.0);
    open(p, c, a); gl_FragColor = vec4(c, a);
}`;
/* ---------- fire sparks (1.33.0): a few embers always, more with the revs, up and with the wind. While one plate goes over into the next (FIRE, below) they burst up from the foot in front of him and
 * cover it, and the front itself burns (FS). u_fire: 0 to 1 */
const SPARK = { x: 430, y: 24, w: 1060, h: 626 };
const SPARK_FS = S.HEAD + `uniform float u_time;
uniform float u_pose;
uniform float u_fire;
uniform float u_page;
float rnd(vec2 i) { return fract(sin(dot(i, vec2(12.9898, 78.233))) * 43758.5453); }
/* in columns w wide, each at its own pace v up; many: how many of them are lit; big: how big; long_: how drawn out by their speed */
float ember(vec2 p, float w, float seed, float many, float v, float big, float long_) {
    p.x -= 0.35 * (620.0 - p.y); float c = floor(p.x / w), y = p.y + u_time * v * (1.0 + 1.3 * rnd(vec2(c, seed))) + 700.0 * rnd(vec2(c, seed + 1.0)), h = w * 2.1; vec2 i = vec2(c, mod(floor(y / h), 251.0) + seed); float a = rnd(i), b = rnd(i + 17.0), on = smoothstep(a - 0.06, a + 0.06, many);
    if (on <= 0.0 || many <= 0.0) return 0.0; vec2 d = vec2(p.x - (c + 0.3 + 0.4 * b) * w - 6.0 * sin(u_time * 2.1 + 6.283 * a), mod(y, h) - h * 0.5); d.y *= long_; float q = dot(d, d), r = big * (1.0 + 1.5 * b);
    return on * (0.55 + 0.45 * sin(u_time * 5.0 + 20.0 * b)) * (exp(-q / (r * r)) + 0.30 * exp(-q / (r * r * 12.0))) * smoothstep(40.0 + 230.0 * b, 170.0 + 230.0 * b, p.y);
}
void main() {
    if (u_page <= 0.0 || u_rev < 0.9) { gl_FragColor = vec4(0.0); return; }
    ${P}    float much = min(u_pose * 0.6, 1.0), f = u_fire, g = ember(p, 58.0, 5.0, 0.20 + 0.40 * much, 70.0, 1.2, 0.55) + ember(p + vec2(29.0, 0.0), 91.0, 60.0, 0.20 + 0.50 * much, 80.0, 1.5, 0.55);
    if (f > 0.0) g += ember(p, 44.0, 120.0, 0.95 * f, 210.0, 1.6, 0.34) + ember(p + vec2(17.0, 9.0), 71.0, 160.0, 0.95 * f, 250.0, 2.3, 0.32) + 0.9 * ember(p + vec2(40.0, 0.0), 31.0, 200.0, 0.8 * f, 170.0, 1.1, 0.40);
    // (the glow they come out of, low, uneven, over his chest)
    float w = f * f * 0.62 * exp(-(650.0 - p.y) / (90.0 + 60.0 * sin(p.x * 0.013 + u_time * 2.3) * sin(p.x * 0.031 - u_time * 1.7))) * smoothstep(560.0, 160.0, abs(p.x - 900.0));
    float in_ = smoothstep(430.0, 500.0, p.x) * smoothstep(1490.0, 1420.0, p.x) * smoothstep(650.0, 636.0, p.y) * smoothstep(24.0, 50.0, p.y);
    vec3 c = mix(vec3(1.0, 0.42, 0.08), vec3(1.0, 0.86, 0.52), sat(g - 0.55)) * g + vec3(1.0, 0.34, 0.05) * w; c = min(c, vec3(1.0)); float a = max(c.r, max(c.g, c.b)); out4(c / max(a, 0.004), a * in_ * u_page);
}`;
/* when: as the pose is about to cross from one plate into the next, up or down; long enough for both crossings of one full rev; the next only after it (ms) */
const FIRE = { keys: '0:0 140:1 850:1 1900:0', next: 1900 }, crosses = (from, to) => [0.52, 1.52].some((x) => (from < x) !== (to < x));
/* the points: normals and texcoords carry the poses of 900 and 7500 rpm (VS) */
function geometry(M) {
    const p = [], n = [], ix = [], w = M.gx + 1;
    M.body.forEach((v, i) => { p.push(M.p1[2 * i], M.p1[2 * i + 1], v); n.push(M.p0[2 * i], M.p0[2 * i + 1], 0); });
    for (let y = 0; y < M.gy; y++) for (let x = 0; x < M.gx; x++) { const a = y * w + x; ix.push(a, a + w, a + 1, a + 1, a + w, a + w + 1); }
    return { positions: p, normals: n, texcoords: M.p2.slice(), indices: ix };
}
/* one piece of the art's file; the file is not kept in memory */
function piece(M, name) {
    const q = M.at[name], b = Buffer.alloc(q[1]), f = fs.openSync(path.join(__dirname, 'art_black_unit_01.pack'), 'r');
    try { if (fs.readSync(f, b, 0, q[1], q[0]) !== q[1]) throw new Error('art_black_unit_01.pack is cut off'); } finally { fs.closeSync(f); }
    return b;
}
function art(s, fx) {
    const cr = s.cr, M = require('./mesh_black_unit_01'), moves = s.o.motion !== false, tex = (n) => { const q = M.at[n], a = cr.asset({ target: 'panel', format: 'etc2rgb', w: q[2], h: q[3], sampling: 'bilinear' }); cr.pixels(a, null, piece(M, n)); return a; };
    const ref = cr.mesh({ target: 'panel', klass: 'overlay', z: moves ? 42 : 41, x: 0, y: 0, w: 1920, h: ART_H, visible: 0, projection: 'ortho', ortho_h: ART_H, near: 0.1, far: 10, cz: 5 });
    cr.part(ref, 1, { vs: VS, fs: FS(moves), depth: 0, cull: 'none', blend: 'premultiplied' });
    [['u_nav', 0], ['u_dim', 0], ['u_sign', s.o.sign && !s.o.bench ? 1 : 0], ['u_foot', s.left.y + s.left.h]].forEach((q) => cr.uniform(ref, q[0], [q[1]], { part: 1 }));
    cr.geometry(ref, 1, geometry(M));
    (moves ? [['u_ta', 'p900'], ['u_tb', 'p4000'], ['u_tc', 'p7500']] : [['u_tb', 'p4000']]).forEach((q) => cr.bind(ref, q[0], tex(q[1]), 1));
    ['live', 'rev', 'none', 'pose', 'kick'].forEach((n) => cr.link(ref, 'u_' + n, s.V[n].ref, 1));
    if (moves) {
        const q = M.at.mask, mask = cr.asset({ target: 'panel', format: 'r8', w: q[2], h: q[3], sampling: 'bilinear' }); cr.pixels(mask, null, zlib.inflateSync(piece(M, 'mask'))); cr.bind(ref, 'u_tm', mask, 1);
        cr.bind(fx('smoke', SMOKE, 1, SMOKE_FS, { u_nav: 0, u_dim: 0, u_sign: s.o.sign && !s.o.bench ? 1 : 0, u_foot: s.left.y + s.left.h }, ['none', 'pose'], '', 30), 'u_tex', tex('smoke')); fx('spark', SPARK, 3, SPARK_FS, {}, ['pose', 'fire', 'page'], 'empty', 30);
    }
    s._rest(s.V.pose, moves ? 0 : 1); s.L.art = { ref: ref, page: '' }; s.bu = { mo: new Motion(), up: new Upshift(), moves: moves };
    // (moved by glide.js, 60 times a second, in one message with the needle; one function for the scene's whole life, nothing made anew a picture)
    const mo = s.bu.mo; s.bu.drive = (now) => { mo.step(now); return mo.pose; }; s.bu.still = () => mo.rest;
}

/* ---------- the dials ---------- */
const HEAD = S.HEAD + 'void ov(inout vec3 c, inout float a, vec3 k, float m) { m = sat(m); float n = m + a * (1.0 - m); c = mix(c * a, k, m) / max(n, 0.001); a = n; }\nconst vec3 RED = vec3(0.590, 0.040, 0.125), INK = vec3(0.070, 0.070, 0.075);\n';
const PLATE = HEAD + `uniform sampler2D u_tex;
void main() { vec4 t = texture2D(u_tex, (v_uv * ${f1(DIAL)} + ${f1((456 - DIAL) / 2)}) / 456.0); out4(t.rgb, t.a * smoothstep(0.15, 0.5, u_rev)); }`;
/* the marks, u_n figures with u_small small steps between two. u_kind 0, the speed: an arc from 0 to it (u_rpm). 1, the revs: the zone from the redline (u_red) on, brighter from the shift point
 * on, steady: nothing flashes */
const SCALE = HEAD + `uniform float u_rpm;
uniform float u_kind;
uniform float u_n;
uniform float u_small;
uniform float u_red;
uniform float u_shift;
void main() {
    vec2 q = (v_uv - 0.5) * u_rect.zw; float r = length(q); if (r < 172.0 || r > 196.0) { gl_FragColor = vec4(0.0); return; }
    float t = (atan(q.x, -q.y) + 2.35619) / 4.71239, len = 4.71239 * r, in_ = max(-t, t - 1.0) * len; vec3 c = vec3(0.0); float a = 0.0;
    float lo = mix(0.0, u_red, u_kind), hi = mix(u_rpm, 1.0, u_kind), band = max(max(182.0 - r, r - 193.5), max(lo - t, t - hi) * len), some = max(u_kind, step(0.002, u_rpm));
    vec3 k = RED * (0.86 + 0.26 * sat((r - 182.0) / 11.5)); k = mix(k, vec3(0.930, 0.070, 0.150), u_shift * u_kind); ov(c, a, k, aa(band) * some);
    float e = abs(fract(t * u_n * u_small + 0.5) - 0.5) / (u_n * u_small) * len, g = abs(fract(t * u_n + 0.5) - 0.5) / u_n * len, at_ = step(in_, 3.0);
    float on = aa(band) * some; ov(c, a, mix(vec3(0.150), mix(INK, vec3(0.900, 0.700, 0.700), u_kind), on), aa(max(e - 0.65, max(mix(183.5, 182.0, on) - r, r - 193.5))) * at_ * mix(0.85, 1.0 - 0.45 * u_kind, on));
    ov(c, a, INK, aa(max(g - 1.7, max(174.5 - r, r - 194.0))) * at_);
    out4(c, a * smoothstep(0.5, 0.8, u_rev));
}`;
/* the revs' needle: over the scale, under the figures, so that it never covers one */
const NEEDLE = HEAD + `uniform float u_rpm;
uniform float u_shift;
float needle(vec2 q, vec2 d) { float l = dot(q, d); return max(abs(q.x * d.y - q.y * d.x) - mix(6.2, 0.9, sat(l / 170.0)), max(-l, l - 171.0)); }
void main() {
    vec2 q = (v_uv - 0.5) * u_rect.zw; float r = length(q); if (r > 182.0) { gl_FragColor = vec4(0.0); return; }
    float A = (u_rpm - 0.5) * 4.71239; vec2 d = vec2(sin(A), -cos(A)); vec3 c = vec3(0.0); float a = 0.0, n = needle(q, d), side = q.x * d.y - q.y * d.x;
    ov(c, a, vec3(0.03), 0.42 * sat(1.0 - max(min(needle(q - vec2(2.0, 4.0), d), length(q - vec2(2.0, 4.0)) - 15.0), 0.0) / 4.5));
    vec3 k = mix(vec3(0.480, 0.020, 0.085), vec3(0.860, 0.085, 0.200), smoothstep(-1.4, 1.4, side)); k = mix(k, vec3(1.0, 0.120, 0.180), 0.6 * u_shift); ov(c, a, k, aa(n));
    ov(c, a, mix(vec3(0.400, 0.015, 0.070), vec3(0.830, 0.090, 0.195), sat(0.5 - (q.x + q.y) / 26.0)), aa(r - 15.5)); ov(c, a, vec3(0.920, 0.300, 0.380), aa(abs(r - 13.6) - 0.6) * sat(0.4 - (q.x + q.y) / 24.0));
    ov(c, a, vec3(0.040, 0.045, 0.055), aa(r - 8.6)); ov(c, a, mix(vec3(0.080, 0.110, 0.140), vec3(0.330, 0.390, 0.450), sat(0.45 - (q.x + q.y) / 12.0)), aa(r - 6.4));
    out4(c, a * smoothstep(0.5, 0.8, u_rev));
}`;
/* the strip's pieces, u_kind 0 coolant, 1 the middle, 2 fuel; 3: the three small marks beside the clock. u_fill: the seven pieces, under 0 not known */
const FOOT = HEAD + 'float seg(vec2 p, vec2 a, vec2 b) { p -= a; b -= a; return length(p - b * sat(dot(p, b) / dot(b, b))); }\n' + PT.PUMP + `uniform float u_kind;
uniform float u_fill;
uniform float u_mark;
float lean(vec2 p, float x0, float x1, float y0, float y1) { float x = p.x - x0 + 0.55 * (p.y - y1); return max(max(-x, x - (x1 - x0)) * 0.876, max(y0 - p.y, p.y - y1)); }
float three(vec2 p, float x, float y) { return min(lean(p, x, x + 3.6, y - 8.0, y + 8.0), min(lean(p, x + 10.0, x + 13.6, y - 8.0, y + 8.0), lean(p, x + 20.0, x + 23.6, y - 8.0, y + 8.0))); }
void main() {
    ${P}    vec3 c = vec3(0.0); float a = 0.0, up = smoothstep(0.55, 0.9, u_rev); const vec3 W = vec3(0.90, 0.90, 0.89);
    if (u_kind > 2.5) { ov(c, a, vec3(0.0), 0.30 * sat(1.0 - max(three(p - vec2(1.0, 2.0), 1144.0, 31.0), 0.0) / 3.0)); ov(c, a, W, aa(three(p, 1144.0, 31.0))); out4(c, a * up); return; }
    float x0 = u_rect.x, x1 = u_rect.x + u_rect.z, ends = smoothstep(0.0, 40.0, p.x - x0) * smoothstep(0.0, 40.0, x1 - p.x);
    float y = (p.y - ${f1(STRIP)}) / 66.0; c = vec3(0.262, 0.262, 0.268) * (1.0 - 0.38 * y) * (0.94 + 0.06 * sin(p.x * 0.013 + 2.0 * sin(p.x * 0.0047))) * ends; a = 1.0;
    c = mix(c, vec3(0.560, 0.555, 0.550) * ends, aa(abs(p.y - 651.2) - 0.7)); c = mix(c, vec3(0.045), sat(p.y - 713.0));
    if (u_kind > 0.5 && u_kind < 1.5) {
        ov(c, a, W, aa(lean(p, 726.0, 741.0, 662.0, 695.0)) * u_mark); ov(c, a, RED * 0.95, aa(lean(p, 745.5, 762.0, 662.0, 695.0)) * u_mark); ov(c, a, W, aa(three(p, 1284.0, 680.0)));
    } else {
        float s = step(1.0, u_kind), b0 = mix(258.0, 1530.0, s), w = 25.6, x = p.x - b0 + 0.62 * (p.y - 689.0), i = floor(x / w), f = x - i * w;
        float d = max(max(-x, x - 7.0 * w) * 0.85, max(671.0 - p.y, p.y - 689.0)), lit = (i + 0.5) / 7.0 < u_fill + 0.001 ? 1.0 : 0.0; if (u_fill >= 0.0 && i < 0.5) lit = step(0.004, u_fill);
        ov(c, a, vec3(0.690, 0.680, 0.675), aa(d - 1.2)); ov(c, a, mix(vec3(0.560) , RED * (0.62 + 0.42 * sat((689.0 - p.y) / 18.0)), lit), aa(max(d, 0.9 - min(f, w - f) * 0.85)));
        ov(c, a, W * 0.85, aa(max(abs(p.x - mix(137.0, 1510.0, s)) - 0.9, abs(p.y - 679.0) - 17.0)));
        float g;
        if (u_kind > 1.5) g = pump((p - vec2(1482.0, 696.0)) / 1.12) * 1.12;
        else { vec2 o = p - vec2(96.0, 678.0); float v = 2.2 * sin(o.x * 0.42);
            g = min(seg(o, vec2(0.0, -20.0), vec2(0.0, 2.0)) - 2.1, length(o - vec2(0.0, 4.0)) - 5.0); g = min(g, min(seg(o, vec2(3.0, -18.0), vec2(9.0, -18.0)), min(seg(o, vec2(3.0, -11.5), vec2(9.0, -11.5)), seg(o, vec2(3.0, -5.0), vec2(9.0, -5.0)))) - 1.3);
            g = min(g, max(abs(o.y - 7.0 - v) - 1.4, max(abs(o.x) - 21.0, 8.5 - abs(o.x)))); g = min(g, max(abs(o.y - 15.0 - v) - 1.4, abs(o.x) - 21.0)); }
        ov(c, a, W, aa(g));
    }
    out4(c, a * up);
}`;
/* the arrows, as the car's own lamps are: u_on left, right. They have no beat of their own */
const TURN = { x: 818, y: 14, w: 288, h: 36 };
const TURN_FS = HEAD + `uniform vec2 u_on;
void main() {
    ${P}    float l = step(p.x, 962.0); vec2 q = vec2(l > 0.5 ? p.x - 822.0 : 1102.0 - p.x, abs(p.y - 31.0)); float on = l > 0.5 ? u_on.x : u_on.y;
    float d = min(max((q.y - q.x) * 0.707, max(q.x - 15.0, -q.x)), max(q.y - 6.2, max(13.0 - q.x, q.x - 36.0))); vec3 c = mix(vec3(0.330, 0.640, 0.110), vec3(0.500, 0.850, 0.180), sat((37.0 - p.y) / 16.0));
    float a = aa(d); c *= mix(0.0, 1.0, step(0.001, a)); a = max(a, 0.35 * sat(1.0 - max(d, 0.0) / 3.0)); out4(c, a * on * smoothstep(0.6, 0.9, u_rev));
}`;

/* ---------- its own start and shutdown: a crack of amber light in the dark; no emblem ---------- */
const CRACK = 'float crack(vec2 p) { float x = p.x; return p.y - 360.0 - 13.0 * sin(x * 0.019) - 7.0 * sin(x * 0.053 + 1.0) - 3.5 * sin(x * 0.131 + 2.0); }\n';
const START = { GAUGES: 1.5, END: 2.2, H: 720 };
START.FS = S.HEAD + MS.WINDOW + CRACK + `uniform float u_start;
float on(float a, float b) { return smoothstep(a, b, u_start); }
void main() {
    float t = u_start; if (t <= 0.0 || t >= ${f1(START.END)}) { gl_FragColor = vec4(0.0); return; }
    ${P}    float back = on(0.0, 0.10) * (1.0 - on(1.42, 1.50)), x = abs(p.x - 960.0), far = 30.0 + 1000.0 * on(0.15, 1.15), d = abs(crack(p)), w = 1.2 + 2.6 * on(0.5, 1.2);
    float e = sat((far - x) / 160.0) * on(0.08, 0.30) * (1.0 - on(1.45, 2.10)), g = 14.0 + 80.0 * on(0.9, 1.5);
    vec3 c = vec3(1.0, 0.86, 0.58) * sat(w - d) * e + vec3(0.98, 0.44, 0.07) * e * (0.70 * exp(-d / g) + 0.35 * exp(-d / (g * 0.25)));
    c = min(c, vec3(1.0)) * gearDim(p); float a = max(back, max(c.r, max(c.g, c.b))) * gearFree(p); out4(c / max(a, 0.004), a);
}`;
START.build = (s, fx) => { fx('start', { x: 0, y: 0, w: 1920, h: START.H }, 9, START.FS, {}, ['start']); s.L.start.off = true; };
/* for stop.js, between its own HEAD and FOOT: the dark closes on the crack, which draws together and goes out */
const STOP_FS = CRACK + `void main() {
    if (u_end <= 0.0) { gl_FragColor = vec4(0.0); return; }
    vec2 p = u_rect.xy + v_uv * u_rect.zw; vec3 c = vec3(0.0); float q = ss(0.05, 0.95), d = abs(crack(p)), h = mix(430.0, 0.0, q), a = sat((d - h) / 40.0 + 0.0); if (q >= 0.999) a = 1.0;
    float o = 1.0 - ss(1.25, 1.55), w = 1000.0 * (1.0 - ss(1.0, 1.5)) + 1.0, e = sat((w - abs(p.x - 960.0)) / 120.0) * ss(0.35, 0.9) * o;
    ov(c, a, vec3(0.98, 0.44, 0.07), 0.85 * exp(-d / 30.0) * e); ov(c, a, vec3(1.0, 0.86, 0.58), sat(3.2 - d) * e);
`;

/* ---------- made by scene.js _build() ---------- */
const INKC = [0.055, 0.055, 0.060], CREAM = [0.930, 0.925, 0.910], VALUES = ['pose', 'kick', 'fire'];
const INK = { sky: [0.86, 0.17, 0.25], text: CREAM, foot: CREAM, unit: CREAM, temp: CREAM, at: 1655, own: true, card: true };
const TITLE = [['B', 822], ['L', 852], ['A', 881], ['C', 911], ['K', 942], ['U', 992], ['N', 1023], ['I', 1050], ['T', 1077], ['0', 1125], ['1', 1153]];
const TEXT_Y = 680;
const size = (cap) => Math.round(cap * FONT.bunum.line / FONT.bunum.cap * 100) / 100;
function build(s, S_, fx, text) {
    const cr = s.cr, red = Math.round(s.o.redline / s.max * 1000) / 1000, n = s.max / 1000, bench = s.o.bench, M = require('./mesh_black_unit_01');
    cr.set(fx('ground', { x: 0, y: 0, w: 1920, h: 720 }, 0, MS.GROUND, { u_bottom: (s.o.bottom || 652) + 9, u_sign: !bench && s.o.sign ? 1 : 0, u_line: [0, 0, 0] }), s.direct ? { exclusive: 1 } : { exclusive: 1, preload: 1 });
    art(s, fx);
    { const q = M.at.dial, tex = cr.asset({ target: 'panel', format: 'etc2rgba', w: q[2], h: q[3], sampling: 'nearest' }); cr.pixels(tex, null, piece(M, 'dial'));
        [['L', L], ['R', R]].forEach((k) => cr.bind(fx('dial' + k[0], { x: k[1][0] - DIAL / 2, y: k[1][1] - DIAL / 2, w: DIAL, h: DIAL }, 5, PLATE), 'u_tex', tex)); }
    const ring = (c) => ({ x: c[0] - 196, y: c[1] - 196, w: 392, h: 392 });
    cr.link(fx('scaleL', ring(L), 6, SCALE, { u_kind: 0, u_n: 11, u_small: 6, u_red: 2, u_shift: 0 }), 'u_rpm', s.V.spd.ref);
    fx('scaleR', ring(R), 6, SCALE, { u_kind: 1, u_n: n, u_small: 10, u_red: red, u_shift: 0 }, ['rpm']);
    fx('tach', ring(R), 7, NEEDLE, { u_shift: 0 }, ['rpm']);
    if (!bench) [['shift', R], ['shiftL', L]].forEach((q) => SF.add(s, fx, q[0], { x: q[1][0] - SF.DIAL.size / 2, y: q[1][1] - SF.DIAL.size / 2, w: SF.DIAL.size, h: SF.DIAL.size }, 6, SF.DIAL_FS));
    /* cap: how high its figures are; x: left, middle or right; y: the figures' middle */
    const put = (name, x, y, cap, align, w, color, o) => { const z = size(cap), h = Math.ceil(z / 2) * 2 + 2; text(name, 'bunum', [align === 'left' ? x - 12 : align === 'right' ? x - w + 12 : Math.round(x - w / 2), Math.round(y - h / 2), w, h], color.concat(1), align, Object.assign({ n: 12, z: 8, at: 0.6, size: z, slant: 0.19, own: true, fine: align === 'left' ? 12 : align === 'right' ? -12 : 0, down: (h - z) / 2 }, o)); };
    const face = (name, c, parts, cap) => s.group(name, 'bunum', [c[0] - 180, c[1] - 180, 360, 360], INKC.concat(1), parts, { n: 40, z: 6, at: 0.5, size: size(cap), slant: 0.17, own: true, bold: 0.06 });
    { const p = {}; for (let i = 0; i <= 13; i++) p['s' + i] = [180, 180, 'center']; face('figL', L, p, 22); s.speedUnit = ''; }
    { const p = {}; for (let i = 0; i <= n; i++) { const q = at(R, i / n, 154); p['n' + i] = [q[0] - R[0] + 180, q[1] - R[1] + 180, 'center']; } face('figR', R, p, n > 8 ? 26 : 29); for (let i = 0; i <= n; i++) s._say('n' + i, i); }
    put('x1000', R[0], 262, 15.5, 'center', 150, [0.22, 0.22, 0.23], { text: 'x1000' });
    put('speed', L[0], 330, 101, 'center', 300, INKC, { bold: 0.05 }); put('unit', L[0], 411, 23, 'center', 120, INKC, { text: 'km/h' });
    put('rev', R[0], 414, 64, 'center', 250, INKC, { bold: 0.05 }); put('rev_unit', R[0], 471, 22, 'center', 110, INKC, { text: 'rpm' });
    put('clock', 962, 31, 29, 'center', 180, CREAM); fx('marks', { x: 1134, y: 16, w: 52, h: 32 }, 5, FOOT, { u_kind: 3, u_fill: 0, u_mark: 0 }); fx('turn', TURN, 6, TURN_FS, { u_on: [0, 0] }); s.L.turn.off = true;
    // the strip, in the places BMW leaves
    const strip = (k, a) => ({ x: a[0], y: STRIP, w: a[1] - a[0], h: 66 });
    fx('footL', strip('L', LINE.left), 5, FOOT, { u_kind: 0, u_fill: -1, u_mark: 0 }); fx('footM', strip('M', [LINE.mid[0], GEAR.x0]), 5, FOOT, { u_kind: 1, u_fill: -1, u_mark: 1 }); fx('footR', strip('R', LINE.right), 5, FOOT, { u_kind: 2, u_fill: -1, u_mark: 0 });
    put('b_cool', 208, TEXT_Y, 31, 'right', 90, CREAM); put('b_cu', 212, TEXT_Y, 25, 'left', 56, CREAM, { text: '\u00b0C' }); put('b_range', 1800, TEXT_Y, 31, 'right', 110, CREAM); put('b_ru', 1807, TEXT_Y, 25, 'left', 70, CREAM, { text: 'km' });
    { const p = {}; TITLE.forEach((q, i) => { p['t' + i] = [q[1] - 800, 24, 'center']; }); s.group('title', 'bunum', [800, TEXT_Y - 24, 380, 48], CREAM.concat(1), p, { n: 40, z: 8, at: 0.6, size: size(26), slant: 0.19, own: true }); TITLE.forEach((q, i) => s._say('t' + i, q[0])); }
    // while a door is open, or the car says a belt is: the car from above in the title's place (BMW's own lamps stay lit all the same)
    put('b_mode', 1040, TEXT_Y, 26, 'center', 330, CREAM); s.L.b_mode.off = true; CARS.build(s, fx, { cx: 818, cy: 681, k: 0.70 }); s.L.car.off = true;
    MR.pages(s, S_, fx, text, MR.writing(s, text), INK);
}
function scale(s, unit) {
    const q = topOf(s.o.speed_top, unit), n = q[0] / q[1]; s.speedUnit = unit; s._uni('scaleL', 'u_n', n); s._uni('scaleL', 'u_small', q[1] / 5);
    for (let i = 0; i <= 13; i++) { const z = at(L, i / n, 153); if (i <= n) s.G['s' + i].parts['s' + i] = [z[0] - L[0] + 180, z[1] - L[1] + 180, 'center']; s.said['s' + i] = i <= n ? String(i * q[1]) : ''; }
    s._sayAll(s.G.s0);
}
/* the values, from scene.js _draw() */
function draw(s, d) {
    if (d.speedUnit !== s.speedUnit) { scale(s, d.speedUnit); if (s.V.spd && s.state === 'shown') s.speed(d.speed, d.speedNow); }
    const no = (v) => v === null || v === undefined; s._say('speed', no(d.speed) ? '--' : d.speed); s._say('unit', d.speedUnit); s._say('rev', no(d.rpm) ? '--' : Math.round(d.rpm));
    // (no revs any more, which no reading tells: the needle back to 0, the art to idle)
    if (no(d.rpm) && s.state === 'shown' && s.rpmTo !== 0) s.rpm(null);
    if (s.state === 'arming' && s.bu.moves) { s.bu.mo.reset(); s._rest(s.V.pose, 0); }
    shifted(s, d.rpm);
    const on = s.o.line !== false, l = on && !!d.clock && !no(d.coolant), r = on && !no(d.range), open = CARS.draw(s, d), car = !!open || !!(d.belts && d.belts.indexOf(2) >= 0);
    s._say('clock', d.clock || ''); s._want('clock', !!d.clock); s._want('turn', !!d.turn); if (d.turn) s._uni('turn', 'u_on', d.turn.map((v) => (v ? 1 : 0)));
    ['ground', 'end'].forEach((k) => s._uni(k, 'u_line', [l ? 1 : 0, 1, r ? 1 : 0])); ['footL', 'b_cool', 'b_cu'].forEach((k) => s._want(k, l)); ['footR', 'b_range', 'b_ru'].forEach((k) => s._want(k, r));
    s._say('b_cool', no(d.coolant) ? '--' : d.coolant); s._say('b_cu', d.tempUnit); s._uni('footL', 'u_fill', PT.part(d.coolantC, 40, 130)); s._say('b_range', no(d.range) ? '--' : d.range); s._say('b_ru', d.farUnit || 'km'); s._uni('footR', 'u_fill', PT.part(d.fuel, 0, 1));
    s._say('b_mode', open || d.modeName || ''); s._want('b_mode', !!open); s._want('car', car); s._want('title', !car); s._uni('footM', 'u_mark', car ? 0 : 1);
    if (s.L.art) [['u_nav', s.page === 'nav' ? 1 : 0], ['u_dim', s.page === 'empty' ? 0 : 1]].forEach((q) => { const k = 'art.' + q[0]; if (s.said[k] !== q[1]) { s.said[k] = q[1]; s.cr.uniform(s.L.art.ref, q[0], [q[1]], { part: 1 }); if (s.L.smoke) s.cr.uniform(s.L.smoke.ref, q[0], [q[1]]); } });
    MR.drawPages(s, d);
}
function shifted(s, rpm) { const d = s.d; if (s.bu && s.bu.up.step(d.gear, rpm, !!d.moving, Date.now()) && s.bu.moves && s.state === 'shown') s._play(s.V.kick, '0:0 35:1 120:0', 'ease_in_out'); }
/* each reading of the revs, from scene.js rpm(): the figure at once; the art goes its own, slower way */
function rpm(s, v) {
    if (s._up()) s._say('rev', v === null || v === undefined ? '--' : Math.round(v));
    if (!s.bu || !s.d) return; shifted(s, v); if (!s.bu.moves) return;
    s.bu.mo.aim(v); if (s.state === 'shown') { const t = Date.now(); if (crosses(s.bu.mo.pose, poseAt(s.bu.mo.f)) && t - (s.bu.lit || 0) > FIRE.next) { s.bu.lit = t; s._play(s.V.fire, FIRE.keys, 'ease_in_out'); }
        if (!s.glide.moving(s.V.pose)) s.bu.mo.t = null; s.glide.drive(s.V.pose, s.bu.drive, s.bu.still); }
}
/* the scene's own hook for the shift point: the red zone, the robot's eyes, and a burst of embers as it begins */
function shift(s, on) {
    s._uni('scaleR', 'u_shift', on ? 1 : 0); if (s.L.art && s.cr) s.cr.uniform(s.L.art.ref, 'u_shift', [on ? 1 : 0], { part: 1 });
    const t = Date.now(); if (on && s.bu && s.bu.moves && s.state === 'shown' && t - (s.bu.lit || 0) > FIRE.next) { s.bu.lit = t; s._play(s.V.fire, FIRE.keys, 'ease_in_out'); }
}
/* without one of these it is no instrument: BMW's own cluster then (scene.js broken()). The art is not among them */
const NEED = ['dialL', 'dialR', 'scaleL', 'scaleR', 'figL', 'figR', 'tach', 'speed', 'rev'];
const AFTER = { gone: [1.4, 1.5], slow: 1 };
module.exports = { START, NEED, STOP_FS, AFTER, FADES: true, ALBUM_AT: MR.CARD_AT, VALUES, build, draw, rpm, shift, place, left, speedPart, topOf, TOPS, at, scaleOf, FIT, SOFT, FONTS, FONT, SIGN, LINE, GEAR, LAMPS, HEAD, POSE, MOVE, RISE, FIRE, crosses, PART, poseAt, Motion, Upshift, geometry, VS, FS, L, R, RADIUS, STRIP, BRAKE };
