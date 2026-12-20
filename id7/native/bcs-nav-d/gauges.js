/*
 * BCS NAV 1.8.6: the power page's gauges: hp and engine speed as two red bars leaning right, each with its scale; oil
 * and water temperature as two thin white ones beside them. BCS's own drawing.
 *
 * 1.8.9: drawn by the cluster's own renderer (a small shader a gauge). A gauge's words are one picture of one byte a pixel,
 * sent once (and for another hp scale).
 * 1.8.14: moved from here, a place up to 60 times a second while something moves (Glide, step()). 1.8.9 to 1.8.13 left the
 * moving to the renderer's real-time animations: those play by the cluster's clock against a start stamped by the head
 * unit's, and a cluster whose clock is ahead shows their end at once (its PROTOCOL.md "Playing a file's animations"):
 * the white line dropped, the bars went in steps.
 * 1.8.10: the scale's number the reading has reached is white and half as big again, growing and shrinking with the
 * reading; the readout under a bar is the white line's, counted by the shader, so it changes with every picture.
 * 1.8.11: u_v and u_m are the renderer's own names (its matrices), so the car refused the gauges: u_val and u_high.
 * 1.8.21: the speed's bar at the left (SPEED): the right ones turned round (leaning left) and a sixth bigger, no readout of its
 * own (vitals.js writes it); and the bars' colour follows the driving mode (Tone): orange, sport red, eco blue.
 * The bar is the reading; the white line is the highest one, which stays and then goes down to it (right.js Hold).
 */
'use strict';

const SL = 0.5, K = 1 / Math.hypot(1, SL);   // px to the right for each px up; a level distance to one across the bar
const cov = (d) => Math.max(0, Math.min(1, d + 0.5));

/* one byte a pixel: how much of it the words cover */
class Mask {
    constructor(w, h) { this.w = w; this.h = h; this.px = Buffer.alloc(w * h); }

    over(x, y, a) {
        if (a <= 0 || x < 0 || y < 0 || x >= this.w || y >= this.h) return;
        const i = y * this.w + x, b = this.px[i] / 255;
        this.px[i] = Math.round(255 * (a + b * (1 - a)));
    }

    /* a line of text from a distance-field font (vitals.js loadFonts), h px high; align: -1 left, 0 middle, 1 right */
    text(font, s, x, y, h, align) {
        const k = h / font.lineHeight;
        let pen = x - font.measure(s, h).width * (align + 1) / 2;
        for (const ch of s) {
            const g = font.glyphs.get(ch.codePointAt(0));
            if (!g) continue;
            if (g.w && g.h) {
                const ox = pen + g.left * k, oy = y + g.top * k, at = (u, v) => u < 0 || v < 0 || u >= g.w || v >= g.h ? 0 : font.pixels[(g.y + v) * font.w + g.x + u];
                for (let py = Math.floor(oy); py < oy + g.h * k; py++)
                    for (let px = Math.floor(ox); px < ox + g.w * k; px++) {
                        const u = (px + 0.5 - ox) / k - 0.5, v = (py + 0.5 - oy) / k - 0.5, iu = Math.floor(u), iv = Math.floor(v), fu = u - iu, fv = v - iv;
                        const d = (at(iu, iv) * (1 - fu) + at(iu + 1, iv) * fu) * (1 - fv) + (at(iu, iv + 1) * (1 - fu) + at(iu + 1, iv + 1) * fu) * fv;
                        this.over(px, py, cov((d - 127.5) / 127.5 * font.sdf * k));
                    }
            }
            pen += g.advance * k;
        }
    }
}

/* the places, panel pixels: a gauge's foot (its left end) and height; left, top, foot: its picture's room left of the
 * foot, above and under the bar; w: its width. 1.8.9: hp and engine speed 40 px lower, their middle the dial's;
 * 1.8.10: their readouts are in the picture too (the foot); 1.8.13: in the middle under the bar, clear of the scale's 0 */
const BARS = { y0: 236, y1: 472, th: 44, hp: 1228, rpm: 1346, left: 46, top: 28, foot: 66, w: 286 };
const TEMPS = { y0: 312, y1: 432, th: 11, oil: 1522, water: 1622, left: 46, top: 10, foot: 10, w: 124, lo: 50, hi: 150, hot: 0.85 };
// 1.8.21: the speed's: foot: its right end; left: its picture's room right of that; labels up to three digits
const SPEED = { y0: 218, y1: 490, th: 52, foot: 692, left: 12, top: 28, bottom: 16, w: 312, flip: true };
SPEED.x = SPEED.foot + SPEED.left - SPEED.w;
const highOf = (o) => o.y1 - o.y0 + o.top + (o.bottom || o.foot);

/* the words of a bar, one picture: ten digits for the readout (h NUM.h), the scale's numbers as big as they get (BIG
 * high, ROW a row), the title. The shader takes each from its place and makes the numbers smaller */
const NUM = { h: 25, w: 26, cw: 28, ch: 30, y: 504 }, BIG = 27, SMALL = 18, CELL = { w: 64, h: 36 }, ROW = 5, TITLE_H = 24;
const SHEET = { w: 320, h: NUM.ch + 3 * CELL.h + TITLE_H };
const WIDE = { w: 90, row: 4 }, WIDE_SHEET = { w: 360, h: SHEET.h };   // the speed's: cells for three digits, four a row
/* the speed's scale, right-aligned in its cells (they stand left of the bar); its title */
function speedMask(F, title, n, label) {
    const p = new Mask(WIDE_SHEET.w, WIDE_SHEET.h);
    for (let i = 0; i <= n; i++) p.text(F.digits, label(i), (i % WIDE.row + 1) * WIDE.w - 2, NUM.ch + Math.floor(i / WIDE.row) * CELL.h + (CELL.h - BIG) / 2, BIG, 1);
    p.text(F.text, title, WIDE_SHEET.w / 2, NUM.ch + 3 * CELL.h + 2, 20, 0);
    return p.px;
}
/* its steps: twenties, thirties or forties, at most 11 */
function speedSteps(max) { const by = [20, 30, 40].find((s) => max % s === 0 && max / s <= 11) || max / 10; return { n: Math.round(max / by), label: (i) => String(Math.round(i * by)) }; }
function barMask(F, title, n, label) {
    const p = new Mask(SHEET.w, SHEET.h);
    for (let i = 0; i < 10; i++) p.text(F.digits, String(i), i * NUM.cw + NUM.cw / 2, 2, NUM.h, 0);
    for (let i = 0; i <= n; i++) p.text(F.digits, label(i), (i % ROW) * CELL.w + 2, NUM.ch + Math.floor(i / ROW) * CELL.h + (CELL.h - BIG) / 2, BIG, -1);
    p.text(F.text, title, SHEET.w / 2, NUM.ch + 3 * CELL.h + 2, 20, 0);
    return p.px;
}

/* a temperature's: three numbers and its symbol */
function tempMask(F, icon) {
    const o = TEMPS, p = new Mask(o.w, highOf(o)), y0 = o.top, y1 = o.top + o.y1 - o.y0;
    [[o.hi, 0], [(o.hi + o.lo) / 2, 0.5], [o.lo, 1]].forEach((q) => {
        const y = y0 + (y1 - y0) * q[1];
        p.text(F.digits, String(q[0]), o.left + (y1 - y) * SL - 8, y - 7, 14, 1);
    });
    const s = 30, ix = o.left - 30, iy = y1 - 49;
    for (let y = 0; y < s; y++) for (let x = 0; x < s; x++) p.over(ix + x, iy + y, icon(x, y, s));
    return p.px;
}

/* ---------- the shaders: u_at the reading and the white line (each 0-1; u_val a temperature), u_n the scale's steps, u_num the readout: the
 * scale's top, its smallest step, its middle (px), 1 shown; premultiplied ---------- */
const f1 = (n) => Number(n).toFixed(4);
const rgb = (c) => 'vec3(' + c.map((v) => f1(v / 255)).join(',') + ')';
const head = (o) => [
    'precision highp float;',
    'varying vec2 v_uv;',
    'uniform sampler2D u_mask;',
    'const float SL = ' + f1(SL) + ', K = ' + f1(K) + ', LEFT = ' + f1(o.left) + ', TH = ' + f1(o.th) + ';',
    'const float Y0 = ' + f1(o.top) + ', Y1 = ' + f1(o.top + o.y1 - o.y0) + ', H = ' + f1(o.y1 - o.y0) + ';',
    'float cv(float d) { return clamp(d + 0.5, 0.0, 1.0); }',
    'vec4 ov(vec4 b, vec3 c, float a) { return vec4(c * a, a) + b * (1.0 - a); }',
];
/* a bar's: o its place, S its words' picture, C their cells {w, row}. p: the picture's own pixel; g: the bar's, for a flipped one
 * turned round, so one drawing serves both */
const barFs = (o, S, C) => head(o).concat([
    'uniform vec3 u_c0;',
    'uniform vec3 u_c1;',
    'uniform vec3 u_c2;',
    'uniform vec2 u_at;',
    'uniform float u_n;',
    'uniform vec4 u_num;',
    'float sheet(vec2 at) { return texture2D(u_mask, at / vec2(' + f1(S.w) + ', ' + f1(S.h) + ')).r; }',
    'float in2(vec2 a, vec2 size) { vec2 q = step(vec2(0.0), a) * step(a, size); return q.x * q.y; }',
    'void main() {',
    '    vec2 p = v_uv * vec2(' + f1(o.w) + ', ' + f1(highOf(o)) + '), g = ' + (o.flip ? 'vec2(' + f1(o.w) + ' - p.x, p.y)' : 'p') + ';',
    '    vec3 ink = mix(u_c1, u_c2, 0.5), pale = mix(ink, vec3(1.0), 0.3);',
    '    float v = clamp(u_at.x, 0.0, 1.0), m = clamp(max(u_at.x, u_at.y), 0.0, 1.0);',
    '    float U = g.x - LEFT - (Y1 - p.y) * SL, cut = Y1 - H * v, lit = cv(p.y - cut), t = (p.y - Y0) / H;',
    '    float inside = min(cv(min(U, TH - U) * K), cv(min(p.y - Y0, Y1 - p.y)));',
    '    vec4 c = ov(vec4(0.0), mix(u_c0, mix(u_c1, u_c2, t), lit), inside * mix(0.82, 1.0, lit));',
    '    float tall = cv(min(p.y - Y0 + 1.0, Y1 - p.y)), xt = LEFT + H * SL;',
    '    float edge = max(max(cv(1.0 - abs(U) * K), cv(3.2 - abs(U - TH - 1.0) * K)) * tall,',
    '        cv(1.0 - abs(p.y - Y0)) * cv(min(g.x - xt + 18.0, xt + TH + 4.0 - g.x)));',
    '    c = ov(c, ink, edge);',
    // the step this row is nearest to: its mark in the bar, lit once the reading reaches it
    '    float i = floor(clamp((Y1 - p.y) / H, 0.0, 1.0) * u_n + 0.5), ty = Y1 - H * i / u_n, tx = LEFT + (Y1 - ty) * SL;',
    '    float on = cv(ty - cut + 1.0), inner = step(0.5, i) * step(i, u_n - 0.5);',
    '    c = ov(c, mix(ink, ' + rgb([250, 246, 248]) + ', on), 0.95 * inner * cv(1.5 - abs(p.y - ty)) * cv(min(g.x - tx - TH + 13.0, tx + TH - 1.0 - g.x)));',
    // the numbers of this step and its two neighbours (a big one reaches over its row): how big, from the reading
    '    for (int k = -1; k <= 1; k++) {',
    '        float j = i + float(k), x = v * u_n;',
    '        if (j < -0.5 || j > u_n + 0.5) continue;',
    '        float w = smoothstep(j - 0.45, j - 0.03, x) * (1.0 - smoothstep(j + 0.55, j + 0.97, x));',
    '        float jy = Y1 - H * j / u_n, jx = LEFT + (Y1 - jy) * SL + TH + 14.0;',
    '        vec2 q = (p - vec2(' + (o.flip ? f1(o.w) + ' - jx' : 'jx') + ', jy)) / mix(' + f1(SMALL / BIG) + ', 1.0, w) + vec2(' + f1(o.flip ? C.w - 2 : 2) + ', ' + f1(CELL.h / 2) + ');',
    '        float r = floor(j / ' + f1(C.row) + ' + 0.01), in1 = in2(q, vec2(' + f1(C.w) + ', ' + f1(CELL.h) + '));',
    '        float a = sheet(vec2((j - r * ' + f1(C.row) + ') * ' + f1(C.w) + ', ' + f1(NUM.ch) + ' + r * ' + f1(CELL.h) + ') + clamp(q, vec2(0.5), vec2(' + f1(C.w - 0.5) + ', ' + f1(CELL.h - 0.5) + ')));',
    '        c = ov(c, mix(pale, vec3(1.0), w), a * in1);',
    '    }',
    '    vec2 tq = p - vec2(' + (o.flip ? f1(o.w) + ' - (xt + TH * 0.5 + 6.0)' : 'xt + TH * 0.5 + 6.0') + ' - ' + f1(S.w / 2) + ', Y0 - 29.0);',
    '    c = ov(c, pale, sheet(vec2(0.0, ' + f1(NUM.ch + 3 * CELL.h) + ') + tq) * in2(tq, vec2(' + f1(S.w) + ', ' + f1(TITLE_H - 1) + ')));',
]).concat(o.flip ? [] : [
    // the readout: the white line's value, its digits from the right, as many as it has, round the middle
    '    float val = floor(m * u_num.x / u_num.y + 0.5) * u_num.y, n = val < 9.5 ? 1.0 : val < 99.5 ? 2.0 : val < 999.5 ? 3.0 : 4.0;',
    '    vec2 nq = vec2(u_num.z + n * ' + f1(NUM.w / 2) + ' - p.x, p.y - ' + f1(NUM.y - BARS.y0 + BARS.top - 2) + ');',
    '    if (nq.x > 0.0 && nq.x < n * ' + f1(NUM.w) + ' && nq.y > 0.0 && nq.y < ' + f1(NUM.ch) + ') {',
    '        float k = floor(nq.x / ' + f1(NUM.w) + '), ten = k < 0.5 ? 1.0 : k < 1.5 ? 10.0 : k < 2.5 ? 100.0 : 1000.0;',
    '        float d = floor(val / ten + 0.001);',
    '        d = floor(d - 10.0 * floor(d / 10.0 + 0.001) + 0.5);',
    '        c = ov(c, ' + rgb([250, 246, 248]) + ', u_num.w * sheet(vec2(d * ' + f1(NUM.cw) + ' + ' + f1((NUM.cw - NUM.w) / 2) + ' + (k + 1.0) * ' + f1(NUM.w) + ' - nq.x, nq.y)));',
    '    }',
]).concat([
    '    float my = Y1 - H * m, mx = LEFT + (Y1 - my) * SL;',
    '    c = ov(c, ' + rgb([250, 246, 248]) + ', cv(2.0 - abs(p.y - my)) * cv(min(g.x - mx + 1.0, mx + TH + 2.0 - g.x)));',
    '    gl_FragColor = c;',
    '}',
]).join('\n');
const BAR_FS = barFs(BARS, SHEET, { w: CELL.w, row: ROW }), SPEED_FS = barFs(SPEED, WIDE_SHEET, WIDE);
const TEMP_FS = head(TEMPS).concat([
    'uniform float u_val;',
    'void main() {',
    '    vec2 p = v_uv * vec2(' + f1(TEMPS.w) + ', ' + f1(highOf(TEMPS)) + ');',
    '    float U = p.x - LEFT - (Y1 - p.y) * SL, lit = cv(p.y - Y1 + H * clamp(u_val, 0.0, 1.0)), hot = 1.0 - cv(p.y - Y1 + H * ' + f1(TEMPS.hot) + ');',
    '    float tall = cv(min(p.y - Y0, Y1 - p.y)), inside = min(cv(min(U, TH - U) * K), tall);',
    '    vec4 c = ov(vec4(0.0), mix(mix(' + rgb([84, 86, 92]) + ', ' + rgb([225, 36, 50]) + ', hot), mix(' + rgb([248, 248, 250]) + ', ' + rgb([255, 70, 80]) + ', hot), lit), inside * mix(0.9, 1.0, lit));',
    '    c = ov(c, ' + rgb([248, 248, 250]) + ', 0.95 * cv(1.0 - abs(U - TH - 4.0) * K) * tall);',
    '    c = ov(c, vec3(0.0), 0.85 * cv(1.0 - abs(p.y - (Y0 + Y1) * 0.5)) * inside);',
    '    c = ov(c, ' + rgb([250, 246, 248]) + ', texture2D(u_mask, v_uv).r);',
    '    gl_FragColor = c;',
    '}',
]).join('\n');

/* One number of a shader, moved by the renderer. Each way is a line of [ms from its start, value]; a new one starts where
 * the last one is by then, so nothing jumps. */
class Glide {
    constructor() { this.way = null; this.t0 = 0; }

    at(now) {
        const w = this.way;
        if (!w) return null;
        const t = Math.max(0, now - this.t0);
        for (let i = 1; i < w.length; i++)
            if (t < w[i][0]) return w[i - 1][1] + (w[i][1] - w[i - 1][1]) * (t - w[i - 1][0]) / (w[i][0] - w[i - 1][0]);
        return w[w.length - 1][1];
    }

    end() { return this.way ? this.way[this.way.length - 1][1] : null; }

    /* to v in ms (the first time: there at once) */
    to(v, ms, now) {
        if (this.way && this.end() === v && !this.falling) return;
        const a = this.at(now);
        this.falling = false;
        this.go([[0, a === null ? v : a], [Math.max(1, Math.round(ms)), v]], now);
    }

    /* down to 0, a whole scale in FALL_MS, from where it is: one way, gathering speed over the first EASE_MS */
    fall(now) {
        const a = this.at(now), way = [[0, a]];
        for (let t = EASE_MS / 4; t <= EASE_MS; t += EASE_MS / 4) {
            const v = a - t * t / (2 * EASE_MS * FALL_MS);
            if (v <= 0) break;
            way.push([t, v]);
        }
        const last = way[way.length - 1];
        way.push([last[0] + Math.max(1, Math.round(last[1] * FALL_MS)), 0]);
        this.falling = true;
        this.go(way, now);
    }

    /* another scale: the same reading, k times as far up */
    scale(k, now) { if (this.way) { const v = Math.min(1, this.at(now) * k); this.falling = false; this.go([[0, v], [1, v]], now); } }

    go(way, now) { this.way = way; this.t0 = now; }

    moving(now) { return !!this.way && now - this.t0 < this.way[this.way.length - 1][0]; }
}

/* one value of a shader as it moves: step() sends where it is now, when that can be seen; true: still on its way */
class Needle extends Glide {
    constructor(cr, ref, name) { super(); this.cr = cr; this.ref = ref; this.name = name; this.sent = null; }

    step(now) {
        const v = this.at(now), moving = this.moving(now);
        if (v !== null && v !== this.sent && (!moving || this.sent === null || Math.abs(v - this.sent) >= 0.004)) { this.sent = v; this.cr.uniform(this.ref, this.name, [v]); }
        return moving;
    }
}
const EASE_MS = 300;
const FALL_MS = 4000;   // as the app's right.js, which says when the white line goes down

const SEEN = 0.001;     // a quarter of a pixel: less is not sent

/* 1.8.17: how long a way to the next reading lasts: a quarter longer than the car's readings are apart, so the gauge still
 * moves as the next one comes. Apart: the middle one of the last three gaps. Until 1.8.16 a slow average of them, which the
 * few changes of an idling or cruising engine drew out: the bars then trailed for a second once the engine picked up. */
class Pace {
    constructor() { this.at = -1e9; this.gaps = []; }

    ms(now) {
        const gap = now - this.at;
        this.at = now;
        if (gap >= 400) this.gaps = []; else this.gaps = this.gaps.concat(gap).slice(-3);
        const g = this.gaps.slice().sort((a, b) => a - b), mid = g.length ? g[(g.length - 1) >> 1] : 48;
        return Math.max(50, Math.min(160, mid * 1.25));
    }
}

/* a bar's two: the reading v, the white line m (0-1), as the app sends them. The line's way down is the bar's own: once it
 * falls nothing the app sends stops it, only a reading over it; where the bar is higher the line is the bar's.
 * 1.8.14: step() sends the two, one short message a picture while something moves (vitals.js pump), nothing at rest. */
class Bar {
    constructor(cr, ref) { this.cr = cr; this.ref = ref; this.v = new Glide(); this.m = new Glide(); this.was = 0; this.pace = new Pace(); this.ms = 60; this.up = null; }

    show(v, m, now) {
        if (this.v.way && this.v.end() === v && this.was === m) return;
        if (this.v.end() !== v) this.ms = this.pace.ms(now);
        const ms = this.ms, top = Math.max(m, v), at = this.m.at(now);
        this.v.to(v, ms, now);
        if (at === null || top > at || top >= this.was && !this.m.falling) this.m.to(top, ms, now);   // with the bar, or standing over it
        else if (!this.m.falling) this.m.fall(now);
        this.was = m;
    }

    /* true: still moving, look again */
    step(now) {
        const v = this.v.at(now), m = v === null ? null : Math.max(v, this.m.at(now)), moving = this.v.moving(now) || (this.m.moving(now) && m > v);
        if (v === null) return false;
        const u = this.up, d = u ? Math.max(Math.abs(u[0] - v), Math.abs(u[1] - m)) : 1;
        if (d >= SEEN || (d > 0 && !moving)) { this.up = [v, m]; this.cr.uniform(this.ref, 'u_at', [v, m]); }
        return moving;
    }

    scale(k, now) { this.v.scale(k, now); this.m.scale(k, now); this.was = Math.min(1, this.was * k); }
}

/* 1.8.21: the bars' colour by the driving mode: the unlit part, the lit one's foot and its top. Another mode: there in FADE_MS,
 * step() as the gauges'; nothing sent at rest */
const TONES = { sport: [[70, 8, 18], [205, 14, 34], [255, 58, 62]], eco: [[6, 24, 66], [14, 82, 205], [72, 164, 255]], comfort: [[70, 14, 6], [214, 36, 8], [255, 78, 24]] };
const FADE_MS = 450;
const toneOf = (mode) => mode[0] === 'S' ? 'sport' : mode[0] === 'E' ? 'eco' : 'comfort';   // (comfort, adaptive, not known: red-orange, 1.8.22; the dials' orange before)
class Tone {
    constructor(cr) { this.cr = cr; this.refs = new Set(); this.name = 'comfort'; this.from = this.now = [].concat.apply([], TONES.comfort); this.goal = this.now; this.t0 = 0; this.still = true; }

    add(ref) { this.refs.add(ref); this.send(ref); }
    drop(ref) { this.refs.delete(ref); }
    send(ref) { [0, 1, 2].forEach((i) => this.cr.uniform(ref, 'u_c' + i, this.now.slice(i * 3, i * 3 + 3).map((v) => Math.round(v / 255 * 1e4) / 1e4))); }

    /* show: a gauge is up (else the new colour at once, for when it is) */
    to(mode, now, show) {
        const name = toneOf(mode || '');
        if (name === this.name) return;
        this.name = name; this.from = this.now; this.goal = [].concat.apply([], TONES[name]); this.still = false;
        this.t0 = show ? now : now - FADE_MS;
        this.step(now);
    }

    step(now) {
        if (this.still) return false;
        const t = Math.max(0, Math.min(1, (now - this.t0) / FADE_MS)), k = t * t * (3 - 2 * t);
        this.now = this.goal.map((v, i) => this.from[i] + (v - this.from[i]) * k);
        this.still = t >= 1;
        this.refs.forEach((r) => this.send(r));
        return !this.still;
    }
}

/* 1.8.16: the G-force page: rings at each third of max g, a cross, the dot (u_at: to the right and up, 1 at the outer
 * ring), a red ring at the most so far (u_max) */
const GF = { cx: 1412, cy: 312, r: 120, pad: 16, max: 1.2 };
const G_FS = [
    'precision highp float;',
    'varying vec2 v_uv;',
    'uniform vec2 u_at;',
    'uniform float u_max;',
    'const float R = ' + f1(GF.r) + ', S = ' + f1(2 * (GF.r + GF.pad)) + ';',
    'float cv(float d) { return clamp(d + 0.5, 0.0, 1.0); }',
    'vec4 ov(vec4 b, vec3 c, float a) { return vec4(c * a, a) + b * (1.0 - a); }',
    'void main() {',
    '    vec2 p = (v_uv - 0.5) * S;',
    '    float d = length(p);',
    '    vec4 c = ov(vec4(0.0), vec3(0.03, 0.03, 0.04), 0.55 * cv(R - d));',
    '    float ring = max(cv(0.6 - abs(d - R / 3.0)), cv(0.6 - abs(d - R * 2.0 / 3.0)));',
    '    float cross = cv(0.5 - min(abs(p.x), abs(p.y))) * cv(R - d);',
    '    c = ov(c, vec3(0.62, 0.63, 0.67), 0.55 * max(ring, cross));',
    '    c = ov(c, vec3(0.97, 0.96, 0.98), cv(1.2 - abs(d - R)));',
    '    c = ov(c, ' + rgb([236, 30, 46]) + ', step(0.02, u_max) * cv(1.4 - abs(d - R * min(u_max, 1.0))));',
    '    vec2 at = vec2(u_at.x, -u_at.y) * R;',
    '    c = ov(c, ' + rgb([236, 30, 46]) + ', cv(11.0 - length(p - at)));',
    '    c = ov(c, vec3(1.0), cv(4.5 - length(p - at)));',
    '    gl_FragColor = c;',
    '}',
].join('\n');

class Dot {
    constructor(cr, ref) { this.cr = cr; this.ref = ref; this.x = new Glide(); this.y = new Glide(); this.up = null; this.max = -1; this.pace = new Pace(); }

    show(x, y, max, now) {
        if (this.x.end() !== x || this.y.end() !== y) {
            const ms = this.pace.ms(now);
            this.x.to(x, ms, now); this.y.to(y, ms, now);
        }
        if (max !== this.max) { this.max = max; this.cr.uniform(this.ref, 'u_max', [max]); }
    }

    step(now) {
        const x = this.x.at(now), y = this.y.at(now), moving = this.x.moving(now) || this.y.moving(now), u = this.up;
        if (x === null) return false;
        const d = u ? Math.max(Math.abs(u[0] - x), Math.abs(u[1] - y)) : 1;
        if (d >= 0.002 || (d > 0 && !moving)) { this.up = [x, y]; this.cr.uniform(this.ref, 'u_at', [x, y]); }
        return moving;
    }
}

/* the hp scale's labels, hundreds: at most 10 steps */
function hpSteps(max) { const n = Math.max(1, Math.round(max / 100)), by = n > 10 ? 2 : 1; return { n: Math.round(n / by), label: (i) => String(i * by) }; }

module.exports = { SPEED, SPEED_FS, WIDE_SHEET, speedMask, speedSteps, Tone, TONES, toneOf, FADE_MS, BARS, TEMPS, SL, FALL_MS, BAR_FS, TEMP_FS, highOf, SHEET, NUM, barMask, tempMask, Glide, Needle, Pace, Bar, GF, G_FS, Dot, hpSteps };
