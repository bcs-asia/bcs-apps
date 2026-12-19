/*
 * BCS NAV 1.8.0: full size's right side, three pages (1.8.6; four before) the BC button steps through (the app's right.js has the values
 * and the page; the cluster's own right side is off while our full-size map is on the panel):
 *
 *   media    the album picture over the dial's whole inside (1.8.2), title, artist, the time played and the length, a progress line
 *   power    1.8.6: power and engine speed as two bars leaning right, oil and water temperature beside them (gauges.js)
 *   tyres    the four pressures and temperatures round a car
 *
 * Light: a page's layers are made the first time it shows and hidden after; a text is sent when it changes; a gauge's
 * rows between its old and new reading; the album picture's 400x368 once a track. Titles in scripts the atlas lacks (Chinese, Korean, Tamil's neighbours...)
 * are one small picture drawn once a track by bcs-nav-guide from the turn card's font packs.
 */
'use strict';

const { Text } = require('./vendor/cluster_render_text.js');

const Z = 26;
const WHITE = [0.97, 0.96, 0.98, 1], GREY = [0.66, 0.66, 0.69, 1], RED = [1, 0.27, 0.3, 1];
const L = require('./layout.js');
const G = require('./gauges.js');
const ART = 372;               // the album picture's side as the app sends it, px, RGB (media_tracker.js COVER_SIDE)
const TITLE = { w: 360, h: 56 };   // bcs-nav-guide --title's picture, its text in TEXT_W
const TEXT_W = 330;            // the title's and artist's room
const PIC = 1.6;               // the guide's title picture stretched: its title and artist as big as the atlas's
const RPM_MAX = 8000;
// 1.8.2: the album picture fills the dial's inside, cut along the same curve as the full-size map (layout.js
// ringAlpha), fading into the map on its left; the words at its bottom, which darkens
const COVER = { x: 1216, y: 88, w: 556, h: 512, iw: 400, ih: 368 };
const FADE = [1218, 1300], FOOT = [560, 590], DARK = [390, 470];
const MX = 1290;
const ICON = 56;
const G_SHADE = { x: 1090, y: 130, w: 700, h: 470 };   // the power page's own dark patch
const SHADE = { x: 1130, y: 180, w: 560, h: 350 };   // the dark patch behind the other pages
const P = {
    title: { x: MX, y: 440, w: TEXT_W, h: 39 }, artist: { x: MX, y: 480, w: TEXT_W, h: 32 },
    titlePic: { x: MX, y: 436, w: Math.round(TITLE.w * PIC), h: Math.round(TITLE.h * PIC) },
    track: { x: MX, y: 519, w: 300, h: 5 },
    pos: { x: MX, y: 528, w: 140, h: 34 }, dur: { x: MX + 300 - 140, y: 528, w: 140, h: 34 },
    hp: { x: 1174, y: 448, w: 110, h: 29 }, hpUnit: { x: 1174, y: 456, w: 60, h: 21 },
    rpm: { x: 1344, y: 448, w: 130, h: 29 }, rpmUnit: { x: 1344, y: 456, w: 70, h: 21 },
    oil: { x: 1510, y: 451, w: 80, h: 24 }, oilDeg: { x: 1510, y: 449, w: 30, h: 27 },
    water: { x: 1610, y: 451, w: 80, h: 24 }, waterDeg: { x: 1610, y: 449, w: 30, h: 27 },
    car: { x: 1384, y: 296, w: 72, h: 156 },
};

/* a car from above: its outline, windows and four wheels */
function carPixels() {
    const W = P.car.w, H = P.car.h, k = W / 48, w = 48, h = 104, px = Buffer.alloc(W * H * 4);
    const rr = (x, y, cx, cy, hw, hh, r) => {
        const dx = Math.abs(x - cx) - hw + r, dy = Math.abs(y - cy) - hh + r;
        return Math.hypot(Math.max(dx, 0), Math.max(dy, 0)) + Math.min(Math.max(dx, dy), 0) - r;
    };
    const cov = (d) => Math.max(0, Math.min(1, 0.5 - d * k));
    for (let y = 0; y < H; y++)
        for (let x = 0; x < W; x++) {
            const X = (x + 0.5) / k, Y = (y + 0.5) / k, i = (y * W + x) * 4;
            const body = rr(X, Y, w / 2, h / 2, 17, 49, 13);
            let a = cov(Math.abs(body) - 1.2), fill = cov(body) * 0.22;
            a = Math.max(a, cov(rr(X, Y, w / 2, 37, 12, 7, 5)) * 0.75, cov(rr(X, Y, w / 2, 80, 11, 5, 4)) * 0.75);
            [[4, 22], [w - 4, 22], [4, h - 22], [w - 4, h - 22]].forEach((q) => { a = Math.max(a, cov(rr(X, Y, q[0], q[1], 3, 10, 2))); });
            px[i] = 205; px[i + 1] = 206; px[i + 2] = 212;
            px[i + 3] = Math.round(255 * Math.max(a, fill));
        }
    return px;
}

/* how much of the picture shows at COVER's own pixel (x, y): the dial's curve, the fade into the map, the foot */
let coverMask = null;
function maskOf() {
    if (coverMask) return coverMask;
    const { iw, ih } = COVER, ss = (a, b, v) => { const t = Math.max(0, Math.min(1, (v - a) / (b - a))); return t * t * (3 - 2 * t); };
    coverMask = Buffer.alloc(iw * ih);
    for (let y = 0; y < ih; y++)
        for (let x = 0; x < iw; x++) {
            const px = COVER.x + (x + 0.5) * COVER.w / iw, py = COVER.y + (y + 0.5) * COVER.h / ih;
            // (the map's own: EDGES.tight, no inset; 6 px inside it, so the dial's numbers stay clear)
            coverMask[y * iw + x] = Math.round(255 * L.ringAlpha(px, py, L.EDGES.tight, 6 - 64, false) * ss(FADE[0], FADE[1], px) * (1 - ss(FOOT[0], FOOT[1], py)));
        }
    return coverMask;
}
/* COVER's picture from art (ART x ART RGB; null: a note on dark grey, half see-through), once a track */
function coverPixels(art) {
    const { iw, ih } = COVER, m = maskOf(), px = Buffer.alloc(iw * ih * 4), k = ART / iw, off = (ART - ih * k) / 2;
    const cov = (d) => Math.max(0, Math.min(1, 0.5 - d));
    const box = (x, y, x0, y0, x1, y1) => Math.max(x0 - x, x - x1, y0 - y, y - y1);
    for (let y = 0; y < ih; y++) {
        const py = COVER.y + (y + 0.5) * COVER.h / ih, t = Math.max(0, Math.min(1, (py - DARK[0]) / (DARK[1] - DARK[0]))), lit = 0.94 - 0.70 * t * t * (3 - 2 * t);
        const sy = Math.max(0, Math.min(ART - 1.001, off + (y + 0.5) * k - 0.5)), iy = sy | 0, fy = sy - iy;
        for (let x = 0; x < iw; x++) {
            const a = m[y * iw + x], i = (y * iw + x) * 4;
            if (!a) continue;
            if (art) {
                const sx = Math.max(0, Math.min(ART - 1.001, (x + 0.5) * k - 0.5)), ix = sx | 0, fx = sx - ix, o = (iy * ART + ix) * 3, q = o + ART * 3;
                for (let c = 0; c < 3; c++)
                    px[i + c] = ((art[o + c] * (1 - fx) + art[o + 3 + c] * fx) * (1 - fy) + (art[q + c] * (1 - fx) + art[q + 3 + c] * fx) * fy) * lit + 0.5;
                px[i + 3] = a;
            } else {
                const X = (x - 142) / 1.15, Y = (y - 72) / 1.15;   // the note in a 112 px square round the picture's middle
                const n = Math.max(cov(Math.hypot((X - 43) / 1.25, Y - 76) - 8), cov(Math.hypot((X - 69) / 1.25, Y - 70) - 8),
                    cov(box(X, Y, 49, 36, 53, 76)), cov(box(X, Y, 75, 30, 79, 70)), cov(box(X, Y + (X - 49) * 6 / 26, 49, 36, 79, 45)));
                px[i] = (30 + 140 * n) * lit; px[i + 1] = (30 + 140 * n) * lit; px[i + 2] = (36 + 140 * n) * lit;
                px[i + 3] = a * (0.62 + 0.38 * n);
            }
        }
    }
    return px;
}

/* 1.8.2: the symbols cars use for these (ISO 2575), drawn here: an oil can with its drop; a thermometer in water;
 * a gear wheel with a thermometer. White, ICON px square */
const seg = (x, y, a, b, c, d, r) => { const t = Math.max(0, Math.min(1, ((x - a) * (c - a) + (y - b) * (d - b)) / ((c - a) * (c - a) + (d - b) * (d - b) || 1))); return Math.hypot(x - a - t * (c - a), y - b - t * (d - b)) - r; };
const path = (x, y, p, r) => { let m = 99; for (let i = 0; i + 3 < p.length; i += 2) m = Math.min(m, seg(x, y, p[i], p[i + 1], p[i + 2], p[i + 3], r)); return m; };
const thermo = (x, y, cx, top, bulb, r) => Math.min(seg(x, y, cx, top, cx, bulb, r), Math.hypot(x - cx, y - bulb) - r * 2.1);
const wave = (x, y, x0, x1, y0) => x < x0 || x > x1 ? 99 : Math.abs(y - y0 - 2.6 * Math.sin((x - x0) * Math.PI / 7)) * 0.75 - 1.9;
const ICONS = {
    oil: (x, y) => Math.min(
        path(x, y, [13, 26, 36, 26, 51, 18, 38, 41, 14, 41, 13, 26], 2.1),          // the can and its spout
        path(x, y, [13, 29, 5, 25, 4, 19, 9, 18, 14, 24], 1.9),                     // the handle
        path(x, y, [24, 25, 24, 19], 2), path(x, y, [18, 18, 30, 18], 2),           // the cap
        Math.hypot(x - 51, y - 33) - 3.4, path(x, y, [51, 27, 51, 32], 1.3)),                   // the drop
    coolant: (x, y) => Math.min(thermo(x, y, 28, 7, 32, 3),
        path(x, y, [33, 8, 40, 8], 1.7), path(x, y, [33, 15, 40, 15], 1.7), path(x, y, [33, 22, 40, 22], 1.7),
        wave(x, y, 4, 18, 36), wave(x, y, 38, 52, 36), wave(x, y, 7, 49, 47)),
};
/* the symbol's share at (x, y) of ICON, drawn k as big */
function iconAt(kind, x, y, k) { return Math.max(0, Math.min(1, 0.5 - ICONS[kind](x, y) * k)); }

/* a 32x16 dark patch, darkest in the middle (stretched bilinear) */
function shade(dark) {
    const px = Buffer.alloc(32 * 16 * 4);
    for (let y = 0; y < 16; y++)
        for (let x = 0; x < 32; x++) px[(y * 32 + x) * 4 + 3] = Math.round(dark * (1 - Math.min(1, Math.pow((x + 0.5) / 16 - 1, 2) + Math.pow((y + 0.5) / 8 - 1, 2))));
    return px;
}

function clock(sec) {
    const s = Math.max(0, Math.floor(sec)), h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60, two = (n) => (n < 10 ? '0' : '') + n;
    return h ? h + ':' + two(m) + ':' + two(s % 60) : m + ':' + two(s % 60);
}

/* text cut to w px with "..." */
function fit(font, text, h, w) {
    if (font.measure(text, h).width <= w) return text;
    const c = Array.from(text);
    while (c.length && font.measure(c.join('').replace(/\s+$/, '') + '...', h).width > w) c.pop();
    return c.join('').replace(/\s+$/, '') + '...';
}

const str = (x, n) => typeof x === 'string' ? x.slice(0, n) : '';
const num = (x, lo, hi) => typeof x === 'number' && isFinite(x) ? Math.max(lo, Math.min(hi, x)) : null;

/* what the app sent, checked: null when it is no page */
function clean(r) {
    if (!r || typeof r !== 'object') return null;
    if (r.page === 'media') return { page: 'media', title: str(r.title, 120), artist: str(r.artist, 120), pos: num(r.pos, 0, 359999), dur: num(r.dur, 0, 359999), art: str(r.art, 40) };
    if (r.page === 'power') return { page: 'power', hp: num(r.hp, 0, 9999), pf: num(r.pf, 0, 1), pm: num(r.pm, 100, 1600) || 600,
        rpm: num(r.rpm, 0, 12000), rf: num(r.rf, 0, 1), oil: num(r.oil, -60, 250), water: num(r.water, -60, 250) };
    if (r.page === 'tyres') return { page: 'tyres', unit: str(r.unit, 4), t: [0, 1, 2, 3].map((i) => { const x = (r.t || [])[i] || []; return [str(x[0], 6), str(x[1], 8), x[2] === true]; }) };
    return null;
}

class RightSide {
    /* fonts(): { text, digits, bold, textRef, digitsRef, boldRef } or null; o.titlePicture(title, artist, cb(rgba | null)) */
    constructor(cr, fonts, o) {
        this.cr = cr;
        this.fonts = fonts;
        this.o = o || {};
        this.pages = {};       // page -> its layers
        this.vis = new Map();  // ref -> shown
        this.color = new Map();
        this.gauge = {};       // the power page's pictures, and the row each reading's end is on
        this.cut = {};
        this.art = null;       // { id, px }
        this.artDrawn = null;   // the id whose picture is up ('' the note), null: none yet
        this.titleKey = '';
        this.titlePic = '';    // the key whose picture is up
        this.page = '';
    }

    /* the album picture: { id, w, px (base64 RGB) } */
    takeArt(m) {
        const px = m && typeof m.px === 'string' ? Buffer.from(m.px, 'base64') : null;
        this.art = px && m.w === ART && px.length === ART * ART * 3 && str(m.id, 40) ? { id: str(m.id, 40), px: px } : null;
    }

    show(x, on) {
        const ref = x && typeof x === 'object' ? x.ref : x;
        if (!ref || this.vis.get(ref) === on) return;
        this.vis.set(ref, on);
        this.cr.set(ref, { visible: on ? 1 : 0 });
    }

    tint(t, c) {
        if (this.color.get(t.ref) === c) return;
        this.color.set(t.ref, c);
        t.color(c);
    }

    image(r, iw, ih, px, sampling, z) {
        const ref = this.cr.image({ target: 'panel', klass: 'overlay', z: z || Z, x: r.x, y: r.y, w: r.w, h: r.h, iw: iw, ih: ih, sampling: sampling || 'nearest', visible: 0 });
        if (ref && px) this.cr.pixels(ref, null, px);
        return ref;
    }

    /* font: 'digits' (squared), 'bold' (capitals and units) or the text's */
    text(r, color, align, n, font) {
        const F = this.fonts(), f = font || 'text';
        return new Text(this.cr, F[f], F[f + 'Ref'],
            { target: 'panel', klass: 'overlay', z: Z, x: r.x, y: r.y, w: r.w, h: r.h, align: align || 'left', color: color, maxGlyphs: n || 12, visible: 0 });
    }

    make(page, r) {
        const solid = (c) => Buffer.from(c);
        if (page === 'media') return {
art: this.image(COVER, COVER.iw, COVER.ih, null, 'bilinear', Z - 1), title: this.text(P.title, WHITE, 'left', 40), artist: this.text(P.artist, GREY, 'left', 40),
            titlePic: this.image(P.titlePic, TITLE.w, TITLE.h, null, 'bilinear'), track: this.image(P.track, 1, 1, solid([150, 152, 160, 130])),
            fill: this.image(P.track, 1, 1, solid([236, 30, 46, 255]), 'nearest', Z + 1), pos: this.text(P.pos, WHITE, 'left', 8), dur: this.text(P.dur, WHITE, 'right', 8),
        };
        if (page === 'power') {
            const F = this.fonts(), B = G.BARS, T = G.TEMPS, pic = (o, x, g) => this.image({ x: x - o.left, y: o.y0 - o.top, w: g.w, h: g.h }, g.w, g.h, null);
            const icon = (kind) => (x, y, n) => iconAt(kind, (x + 0.5) * ICON / n, (y + 0.5) * ICON / n, n / ICON);
            const q = G.hpSteps(this.hpMax = r.pm);
            this.gauge = { hp: G.barPair(F, 'hp x 100', q.n, q.label), rpm: G.barPair(F, '1/min x 1000', RPM_MAX / 1000, String), oil: G.tempPair(F, icon('oil')), water: G.tempPair(F, icon('coolant')) };
            this.cut = { hp: null, rpm: null, oil: null, water: null };
            return {
                dark: this.image(G_SHADE, 32, 16, shade(237), 'bilinear', Z - 1),
                hp: pic(B, B.hp, this.gauge.hp), rpm: pic(B, B.rpm, this.gauge.rpm), oil: pic(T, T.oil, this.gauge.oil), water: pic(T, T.water, this.gauge.water),
                nHp: this.text(P.hp, WHITE, 'left', 4, 'digits'), uHp: this.text(P.hpUnit, GREY, 'left', 6),
                nRpm: this.text(P.rpm, WHITE, 'left', 5, 'digits'), uRpm: this.text(P.rpmUnit, GREY, 'left', 6),
                nOil: this.text(P.oil, WHITE, 'left', 3, 'digits'), dOil: this.text(P.oilDeg, WHITE, 'left', 2),
                nWater: this.text(P.water, WHITE, 'left', 3, 'digits'), dWater: this.text(P.waterDeg, WHITE, 'left', 2),
            };
        }
        // 1.8.2: half as big again, the pressures bold
        const L = { car: this.image(P.car, P.car.w, P.car.h, carPixels()), unit: this.text({ x: 1350, y: 252, w: 140, h: 34 }, GREY, 'center', 4) };
        [[1214, 'right', 288], [1466, 'left', 288], [1214, 'right', 376], [1466, 'left', 376]].forEach((q, i) => {
            L['p' + i] = this.text({ x: q[0], y: q[2], w: 160, h: 52 }, WHITE, q[1], 6, 'bold');
            L['c' + i] = this.text({ x: q[0], y: q[2] + 47, w: 160, h: 32 }, WHITE, q[1], 8);
        });
        return L;
    }

    /* the page drawn; null: all hidden */
    draw(r) {
        const page = r ? r.page : '';
        if (page !== this.page && this.pages[this.page]) Object.keys(this.pages[this.page]).forEach((k) => this.show(this.pages[this.page][k], false));
        this.page = page;
        if (!r) return;
        const L = this.pages[page] || (this.pages[page] = this.make(page, r));
        this[page](L, r, this.fonts());
    }

    media(L, r, F) {
        const id = this.art && r.art && this.art.id === r.art ? r.art : '';
        if (this.artDrawn !== id) { this.cr.pixels(L.art, null, coverPixels(id ? this.art.px : null)); this.artDrawn = id; }
        this.show(L.art, true);
        const none = !r.title, title = none ? 'No media playing' : r.title;
        const key = title + '\n' + r.artist, plain = Array.from(title + r.artist).every((c) => F.text.glyphs.has(c.codePointAt(0)));
        if (key !== this.titleKey) {
            this.titleKey = key;
            if (plain) { L.title.set(fit(F.text, title, P.title.h, TEXT_W)); L.artist.set(fit(F.text, r.artist, P.artist.h, TEXT_W)); }
            else if (this.o.titlePicture) this.o.titlePicture(title, r.artist, Math.floor(TEXT_W / PIC), (px) => {
                if (this.titleKey !== key || !px || px.length !== TITLE.w * TITLE.h * 4) return;
                this.cr.pixels(L.titlePic, null, px);
                this.titlePic = key;
                if (this.page === 'media') this.show(L.titlePic, true);
            });
        }
        this.show(L.title, plain); this.show(L.artist, plain && !!r.artist);
        this.show(L.titlePic, !plain && this.titlePic === key);
        const timed = !none && r.pos !== null && r.dur > 0;
        if (timed) {
            L.pos.set(clock(Math.min(r.pos, r.dur))); L.dur.set(clock(r.dur));
            const w = Math.max(1, Math.round(P.track.w * Math.min(1, r.pos / r.dur)));
            if (w !== this.fillW) { this.fillW = w; this.cr.set(L.fill, { w: w }); }
        }
        [L.track, L.fill, L.pos, L.dur].forEach((x) => this.show(x, timed));
    }

    /* 1.8.6: hp and engine speed, oil and water (gauges.js): the rows that changed alone are sent */
    power(L, r, F) {
        if (this.hpMax !== r.pm) { const q = G.hpSteps(r.pm); this.hpMax = r.pm; this.gauge.hp = G.barPair(F, 'hp x 100', q.n, q.label); this.cut.hp = null; }
        const T = G.TEMPS, deg = (v) => v === null ? 0 : (v - T.lo) / (T.hi - T.lo);
        [['hp', r.pf, true], ['rpm', r.rf, true], ['oil', deg(r.oil), false], ['water', deg(r.water), false]].forEach((q) => {
            const g = this.gauge[q[0]], cut = G.cutOf(g, q[1]), was = this.cut[q[0]];
            if (was !== cut) {
                const y = G.changed(g, was, cut);
                if (this.cr.pixels(L[q[0]], was === null ? null : [{ x: 0, y: y[0], w: g.w, h: y[1] - y[0] }], G.rows(g, cut, q[2], y[0], y[1]))) this.cut[q[0]] = cut;
            }
        });
        [['nHp', 'uHp', r.hp, 'hp', P.hp], ['nRpm', 'uRpm', r.rpm, 'rpm', P.rpm]].forEach((q) => {
            const t = q[2] === null ? '' : String(Math.round(q[2])), x = Math.round(q[4].x + (t ? F.digits.measure(t, q[4].h).width + 4 : 0));
            L[q[0]].set(t); L[q[1]].set(t ? q[3] : '-- ' + q[3]);
            if (this['_x' + q[1]] !== x) { this['_x' + q[1]] = x; this.cr.set(L[q[1]].ref, { x: x }); }
        });
        [['nOil', 'dOil', r.oil, P.oil], ['nWater', 'dWater', r.water, P.water]].forEach((q) => {
            const t = q[2] === null ? '' : String(Math.round(q[2])), x = Math.round(q[3].x + F.digits.measure(t, q[3].h).width);
            L[q[0]].set(t); L[q[1]].set(t ? '\u00b0' : '--');
            if (this['_x' + q[1]] !== x) { this['_x' + q[1]] = x; this.cr.set(L[q[1]].ref, { x: x }); }
        });
        Object.keys(L).forEach((k) => this.show(L[k], true));
    }

    tyres(L, r) {
        this.show(L.car, true);
        L.unit.set(r.unit); this.show(L.unit, !!r.unit);
        r.t.forEach((t, i) => {
            L['p' + i].set(t[0] || '--'); this.tint(L['p' + i], t[2] ? RED : WHITE); this.show(L['p' + i], true);
            L['c' + i].set(t[1]); this.show(L['c' + i], !!t[1]);
        });
    }
}

module.exports = { iconAt, ICON, COVER, coverPixels, RightSide, clean, carPixels, clock, fit, ART, TITLE, TEXT_W, P, SHADE, G_SHADE, RPM_MAX };
