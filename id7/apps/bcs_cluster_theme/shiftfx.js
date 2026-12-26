// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 BCS Automotive Solutions
'use strict';
/* The shift point of the themes that had none (1.36.0, the owner's request; M SPORT and M ROAD keep theirs, shaders.js SHIFT). Each in its own manner, all alike to scene.js: a layer "shift" that is
 * empty under u_from (745 of 1000 of the shift point), fills with the revs up to u_to, and from there on flashes with u_flash (scene.js _shift). Nothing is drawn, nothing sent, under u_from.
 * No pictures: a few lines and blocks, worked out where they stand.
 *   ID7 M            both its rails light up from the foot, in M's colours; past the point they glow red and a white shine runs up them (id7_m.js SHINE, it needs the rails' own curves)
 *   PINK RACER ANYA  the frame's head line fills from both sides, with lights under it, lime to pink; past the point hot pink and white
 *   BLACK UNIT 01    lights round both dials, amber to red; past the point the robot's eyes turn red (its own shader, u_shift) and embers burst up
 *   POCKET RACER     three arrows, one after the other; past the point SHIFT under them, and the revs' blocks blink too */
const S = require('./shaders');
const f1 = (v) => { const s = String(Math.round(v * 10000) / 10000); return /[.]/.test(s) ? s : s + '.0'; };
const HEAD = S.HEAD + `uniform float u_rpm;
uniform float u_from;
uniform float u_to;
uniform float u_flash;
void main() {
    if (u_rpm < u_from) { gl_FragColor = vec4(0.0); return; }
    vec2 p = u_rect.xy + v_uv * u_rect.zw; float full = step(u_to, u_rpm), lvl = sat((u_rpm - u_from) / max(u_to - u_from, 0.001)), up = smoothstep(0.6, 0.9, u_rev);
`;
/* two rows of n leaning lights, from their outer ends in. l, r: [outer end, inner end]; y: [middle, half height]; lean; hue: i -> k */
const ROWS = (q) => `    float y = p.y - ${f1(q.y[0])}, x = p.x + ${f1(q.lean)} * y, w = ${f1(q.l[1] - q.l[0])}, t = (x < ${f1((q.l[1] + q.r[1]) / 2)} ? x - ${f1(q.l[0])} : ${f1(q.r[0])} - x) / w, i = floor(t * ${f1(q.n)});
    float in_ = max(abs(y) - ${f1(q.y[1])}, max(-t, t - 1.0) * w * 0.86), gap = (0.5 - abs(fract(t * ${f1(q.n)}) - 0.5)) * w / ${f1(q.n)}, cell = max(in_, (${f1(q.gap)} - gap) * 0.86);
    vec3 k; ${q.hue}
    float lit = step(i + 0.5, lvl * ${f1(q.n)}), on = mix(lit, u_flash, full); k = mix(k, ${q.hot}, full);
    vec3 c = mix(${q.dark}, k, on) * (1.0 + 0.12 * (1.0 - abs(y) / ${f1(q.y[1])})); float a = max(aa(cell) * mix(0.55, 1.0, on), on * ${f1(q.glow)} * exp(-max(cell, 0.0) / ${f1(q.far)}));
`;
const LINE = { x: 400, y: 86, w: 1114, h: 68 };
const LINE_FS = HEAD + ROWS({ l: [470, 720], r: [1444, 1194], y: [133, 6.6], lean: 0.7, n: 8, gap: 2.4, glow: 0.45, far: 7, dark: 'vec3(0.36, 0.05, 0.21)', hot: 'mix(vec3(1.0, 0.10, 0.52), vec3(1.0, 0.86, 0.95), 0.45 * u_flash)',
    hue: 'k = i < 3.5 ? vec3(0.72, 0.94, 0.12) : i < 5.5 ? vec3(1.0, 0.42, 0.78) : vec3(1.0, 0.12, 0.50);' }) + `    // the frame's own head line, lit from the sides to the middle
    float ax = abs(p.x - 957.0), d = abs(p.y - 114.0 + 10.0 * sat((ax - 211.0) / 23.0)) - 1.6, head = 530.0 * (1.0 - lvl), some = mix(smoothstep(-30.0, 10.0, ax - head), u_flash, full) * sat((548.0 - ax) / 60.0);
    float line = some * max(aa(d), 0.55 * exp(-max(d, 0.0) / mix(5.0, 9.0, full))); vec3 h = mix(vec3(1.0, 0.45, 0.80), vec3(1.0, 0.90, 0.97), aa(d));
    float n = max(a, line); out4(mix(c, h, line / max(a + line, 0.001)), n * up);
}`;

/* a dial's: r: the lights' inner and outer radius; size: the layer's */
const DIAL = { r: [207, 215], size: 470 };
const DIAL_FS = HEAD + `    vec2 q = (v_uv - 0.5) * u_rect.zw; float r = length(q); if (r < ${f1(DIAL.r[0] - 16)}) { gl_FragColor = vec4(0.0); return; }
    // the angle from the foot (0) to the head (1), the same on both sides
    float t = (1.0 - acos(clamp(-q.y / r, -1.0, 1.0)) / 2.27) * 12.0, i = floor(t), gap = (0.5 - abs(fract(t) - 0.5)) * 2.27 / 12.0 * r;
    float in_ = max(max(${f1(DIAL.r[0])} - r, r - ${f1(DIAL.r[1])}), -t * 40.0), cell = max(in_, 2.2 - gap), lit = step(i + 0.5, lvl * 12.0), on = mix(lit, u_flash, full);
    vec3 k = mix(vec3(1.0, 0.62, 0.14), vec3(1.0, 0.09, 0.05), smoothstep(5.0, 9.0, i)); k = mix(k, vec3(1.0, 0.05, 0.05), full);
    float a = max(aa(cell) * mix(0.0, 1.0, on), on * step(0.0, t) * mix(0.42, 0.62, full) * exp(-max(in_, 0.0) / mix(4.0, 7.5, full)));
    out4(mix(k, vec3(1.0, 0.85, 0.70), 0.35 * on * aa(cell + 2.0)), a * up);
}`;

/* POCKET RACER: on its own coarse pixels, u columns by v rows of PX; ink: its dark green. The word's rows, bit by bit, S H I F T */
const PX = 5, LETTERS = { S: ['0111', '1000', '1000', '0110', '0001', '0001', '1110'], H: ['1001', '1001', '1001', '1111', '1001', '1001', '1001'], I: ['1', '1', '1', '1', '1', '1', '1'], F: ['1111', '1000', '1000', '1110', '1000', '1000', '1000'], T: ['11111', '00100', '00100', '00100', '00100', '00100', '00100'] };
const WORD = [0, 1, 2, 3, 4, 5, 6].map((r) => 'SHIFT'.split('').map((c) => LETTERS[c][r]).join('0'));
const POCKET = { x: 512, y: 222, w: 26 * PX, h: 28 * PX };
const POCKET_FS = HEAD + `    vec2 g = floor((p - u_rect.xy) / ${f1(PX)}); float u = g.x - 2.0, v = g.y, a = 0.0;
    // the arrows, the lowest first: ^, 13 wide, two thick
    if (v < 17.0) { float n = floor(v / 6.0), z = v - n * 6.0, k = abs(g.x - 12.5), e = z - floor(k * 0.6 + 0.01); a = step(0.0, e) * step(e, 1.0) * step(k, 6.6) * step(2.0 - n, 0.0001 + floor(lvl * 2.999)); a = mix(a, a * step(0.5, u_flash), full); }
    else if (v > 18.0 && v < 28.0) {
        // (past the point: the word, light in a dark box)
        float b = 0.0, z = v - 20.0; ${WORD.map((r, i) => `if (z == ${f1(i)}) b = ${f1(parseInt(r, 2))};`).join(' ')}
        float bit = u >= 0.0 && u < 22.0 ? mod(floor(b / exp2(21.0 - u) + 0.0001), 2.0) : 0.0; a = full * step(0.5, u_flash) * (1.0 - bit);
    }
    vec3 dark = vec3(${[9, 47, 11].map((q) => f1(q / 255)).join(', ')});
    gl_FragColor = vec4(dark * a * up * u_live, a * up * u_live);
}`;

const near = (s) => ({ u_from: Math.round(s.o.shift * 745 / s.max) / 1000, u_to: Math.round(s.o.shift * 1000 / s.max) / 1000 });
/* made by a theme's build(): the layer "shift", with the scene's flash */
function add(s, fx, name, rect, z, fs) { const ref = fx(name, rect, z, fs, near(s), ['rpm']); s.cr.link(ref, 'u_flash', s.V.flash.ref); return ref; }
module.exports = { add, near, LINE, LINE_FS, DIAL, DIAL_FS, POCKET, POCKET_FS, WORD, PX };
