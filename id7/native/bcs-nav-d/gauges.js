/*
 * BCS NAV 1.8.6: the power page's gauges: hp and engine speed as two red bars leaning right, each with its scale; oil
 * and water temperature as two thin white ones beside them. BCS's own drawing.
 *
 * Light: each gauge is drawn twice, once, unlit and lit (its labels too), and kept here. Its picture is the lit one
 * under the reading and the unlit one over it, so a reading that moves sends only the rows between the old and the
 * new (some hundred bytes a row), never the whole picture.
 */
'use strict';

const SL = 0.5, K = 1 / Math.hypot(1, SL);   // px to the right for each px up; a level distance to one across the bar
const LIT = [250, 246, 248], DIM = [236, 96, 108], RED = [230, 36, 50];
const cov = (d) => Math.max(0, Math.min(1, d + 0.5));

class Pic {
    constructor(w, h) { this.w = w; this.h = h; this.px = Buffer.alloc(w * h * 4); }

    over(x, y, c, a) {
        if (a <= 0 || x < 0 || y < 0 || x >= this.w || y >= this.h) return;
        const p = this.px, i = (y * this.w + x) * 4, b = p[i + 3] / 255, o = a + b * (1 - a);
        for (let k = 0; k < 3; k++) p[i + k] = Math.round((c[k] * a + p[i + k] * b * (1 - a)) / o);
        p[i + 3] = Math.round(255 * o);
    }

    /* every pixel: f(x, y) the colour's share, at the pixel's middle */
    fill(c, f, a) {
        for (let y = 0; y < this.h; y++)
            for (let x = 0; x < this.w; x++) this.over(x, y, typeof c === 'function' ? c(y) : c, f(x + 0.5, y + 0.5) * (a === undefined ? 1 : a));
    }

    /* a line of text from a distance-field font (vitals.js loadFonts), h px high; align: -1 left, 0 middle, 1 right */
    text(font, s, x, y, h, c, align) {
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
                        this.over(px, py, c, cov((d - 127.5) / 127.5 * font.sdf * k));
                    }
            }
            pen += g.advance * k;
        }
    }
}

/* the places, panel pixels: a gauge's foot (its left end) and height; pad: its picture's room left of the foot, above
 * and under the bar, its width */
const BARS = { y0: 196, y1: 432, th: 44, hp: 1176, rpm: 1346, left: 6, top: 28, foot: 12, w: 214 };
const TEMPS = { y0: 312, y1: 432, th: 11, oil: 1522, water: 1622, left: 46, top: 10, foot: 10, w: 124, lo: 50, hi: 150, hot: 0.85 };

/* a gauge's two pictures; o: where (BARS / TEMPS), paint(pic, lit, X) */
function pair(o, paint) {
    const h = o.y1 - o.y0 + o.top + o.foot, two = [false, true].map((lit) => {
        const p = new Pic(o.w, h);
        // u: the level distance from the bar's left edge at that height
        paint(p, lit, (x, y) => x - o.left - (o.top + o.y1 - o.y0 - y) * SL, o.top, o.top + o.y1 - o.y0);
        return p.px;
    });
    return { w: o.w, h: h, off: two[0], on: two[1], y0: o.top, y1: o.top + o.y1 - o.y0, left: o.left, th: o.th };
}

function barPair(F, title, n, label) {
    return pair(BARS, (p, lit, U, y0, y1) => {
        const th = BARS.th, inside = (x, y) => Math.min(cov((Math.min(U(x, y), th - U(x, y))) * K), cov(Math.min(y - y0, y1 - y)));
        if (lit) p.fill((y) => { const t = (y - y0) / (y1 - y0); return [205 + 50 * t, 14 + 44 * t, 34 + 28 * t]; }, inside);
        else p.fill([70, 8, 18], inside, 0.82);
        const tall = (y) => cov(Math.min(y - y0 + 1, y1 - y));
        p.fill(RED, (x, y) => cov(1 - Math.abs(U(x, y)) * K) * tall(y));                    // its left edge, thin
        p.fill(RED, (x, y) => cov(3.2 - Math.abs(U(x, y) - th - 1) * K) * tall(y));         // its right edge, strong
        const xt = BARS.left + (y1 - y0) * SL;
        p.fill(RED, (x, y) => cov(1 - Math.abs(y - y0)) * cov(Math.min(x - xt + 18, xt + th + 4 - x)));   // the line on top
        for (let i = 0; i <= n; i++) {
            const y = y1 - (y1 - y0) * i / n, x = BARS.left + (y1 - y) * SL;
            if (i && i < n) p.fill(lit ? LIT : [235, 50, 62], (a, b) => cov(1.5 - Math.abs(b - y)) * cov(Math.min(a - x - th + 13, x + th - 1 - a)), 0.95);
            p.text(F.digits, label(i), x + th + 14, y - 9, 18, lit ? LIT : DIM, -1);
        }
        p.text(F.text, title, xt + th / 2 + 6, y0 - 27, 20, DIM, 0);
    });
}

function tempPair(F, icon) {
    const T = TEMPS, g = pair(T, (p, lit, U, y0, y1) => {
        const th = T.th, yh = y1 - (y1 - y0) * T.hot;
        const inside = (x, y) => Math.min(cov(Math.min(U(x, y), th - U(x, y)) * K), cov(Math.min(y - y0, y1 - y)));
        p.fill((y) => lit ? (y < yh ? [255, 70, 80] : [248, 248, 250]) : y < yh ? [225, 36, 50] : [84, 86, 92], inside, lit ? 1 : 0.9);
        p.fill([248, 248, 250], (x, y) => cov(1 - Math.abs(U(x, y) - th - 4) * K) * cov(Math.min(y - y0, y1 - y)), 0.95);
        const ym = (y0 + y1) / 2;
        p.fill([0, 0, 0], (x, y) => cov(1 - Math.abs(y - ym)) * inside(x, y), 0.85);
        [[T.hi, 0], [(T.hi + T.lo) / 2, 0.5], [T.lo, 1]].forEach((q) => {
            const y = y0 + (y1 - y0) * q[1];
            p.text(F.digits, String(q[0]), T.left + (y1 - y) * SL - 8, y - 7, 14, LIT, 1);
        });
        const s = 30, ix = T.left - 30, iy = y1 - 49;
        for (let y = 0; y < s; y++) for (let x = 0; x < s; x++) p.over(ix + x, iy + y, LIT, icon(x, y, s));
    });
    return g;
}

/* the row a reading's end is on; frac 0-1 */
function cutOf(g, frac) { return g.y1 - Math.round((g.y1 - g.y0) * Math.max(0, Math.min(1, frac || 0))); }

/* rows a to b (b not in) of g's picture, the reading's end at row cut; mark: a white line across the bar there */
function rows(g, cut, mark, a, b) {
    const s = g.w * 4, out = Buffer.allocUnsafe((b - a) * s);
    for (let y = a; y < b; y++) {
        (y >= cut ? g.on : g.off).copy(out, (y - a) * s, y * s, (y + 1) * s);
        if (!mark || y < cut - 2 || y >= cut + 2) continue;
        const x0 = g.left + (g.y1 - cut) * SL;
        for (let x = Math.floor(x0) - 1; x <= x0 + g.th + 1; x++) {
            const i = (y - a) * s + x * 4;
            out[i] = 250; out[i + 1] = 246; out[i + 2] = 248; out[i + 3] = 255;
        }
    }
    return out;
}

/* the rows that change when the end goes from row was (null: nothing drawn yet) to cut: [a, b) */
function changed(g, was, cut) { return was === null ? [0, g.h] : [Math.max(0, Math.min(was, cut) - 2), Math.min(g.h, Math.max(was, cut) + 2)]; }

/* the hp scale's labels, hundreds: at most 8 steps */
function hpSteps(max) { const n = Math.max(1, Math.round(max / 100)), by = n > 8 ? 2 : 1; return { n: Math.round(n / by), label: (i) => String(i * by) }; }

module.exports = { BARS, TEMPS, SL, barPair, tempPair, cutOf, rows, changed, hpSteps };
