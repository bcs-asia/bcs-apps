/*
 * BCS NAV 1.8.0: full size's right side, three pages (1.8.6; four before) the BC button steps through (the app's right.js has the values
 * and the page; the cluster's own right side is off while our full-size map is on the panel):
 *
 *   media    the album picture over the dial's whole inside (1.8.2), title, artist, the time played and the length, a progress line
 *   power    1.8.6: power and engine speed as two bars leaning right, oil and water temperature beside them (gauges.js)
 *   gforce, trip, empty   1.8.16: the force on the driver (gauges.js); average consumption, range, total mileage; nothing
 *   gear     1.8.20: the gear (P R N D4 S4 M4): the speed's digits and its line turned round, no word (1.8.23)
 *   tyres    the four pressures and temperatures round a car (car.js), its tyres green, orange or red (1.8.8)
 *
 * Light: a page's layers are made the first time it shows and hidden after; a text is sent when it changes; a gauge's
 * reading as one short message, moved by the renderer (1.8.9); the album picture's 400x368 once a track. Titles in scripts the atlas lacks (Chinese, Korean, Tamil's neighbours...)
 * are one small picture drawn once a track by bcs-nav-guide from the turn card's font packs.
 */
'use strict';

const { Text } = require('./vendor/cluster_render_text.js');

const Z = 26;
const WHITE = [0.97, 0.96, 0.98, 1], GREY = [0.66, 0.66, 0.69, 1], SOFT = [0.88, 0.88, 0.9, 1], RED = [1, 0.27, 0.3, 1], ORANGE = [1, 0.62, 0.16, 1];
const L = require('./layout.js');
const G = require('./gauges.js');
const Car = require('./car.js');
const ART = 372;               // the album picture's side as the app sends it, px, RGB (media_tracker.js COVER_SIDE)
const TITLE = { w: 360, h: 56 };   // bcs-nav-guide --title's picture, its text in TEXT_W
const TEXT_W = 330;            // the title's and artist's room
const PIC = 1.6;               // the guide's title picture stretched: its title and artist as big as the atlas's
const RPM_MAX = 8000;
const UNIT = { y: 536, w: 80, h: 21 };   // 1.8.13: the bars' units, under their readouts, in the middle under the bar
// 1.8.2: the album picture fills the dial's inside, cut along the same curve as the full-size map (layout.js
// ringAlpha), fading into the map on its left; the words at its bottom, which darkens
const COVER = { x: 1216, y: 88, w: 556, h: 512, iw: 400, ih: 368 };
// 1.8.41: how much of the picture is seen, the map showing through the rest (1.8.34: 0.7, and 0.92 behind the words: on
// the car it looked solid); ART_FOOT: behind the words, as little more as keeps them readable over a light map
const ART_SEEN = 0.4, ART_FOOT = 0.55;
const FADE = [1218, 1300], FOOT = [560, 590], DARK = [390, 470];
const MX = 1290;
const ICON = 56;
const G_SHADE = { x: 1090, y: 130, w: 700, h: 470 };   // the power page's own dark patch
const SHADE = { x: 1130, y: 180, w: 560, h: 350 };   // the dark patch behind the other pages
const TY = { p: 36, t: 22, deg: 22 };   // the tyre page's heights: pressure, temperature, its degree sign
const P = {
    title: { x: MX, y: 440, w: TEXT_W, h: 39 }, artist: { x: MX, y: 480, w: TEXT_W, h: 32 },
    titlePic: { x: MX, y: 436, w: Math.round(TITLE.w * PIC), h: Math.round(TITLE.h * PIC) },
    track: { x: MX, y: 519, w: 300, h: 5 },
    pos: { x: MX, y: 528, w: 140, h: 34 }, dur: { x: MX + 300 - 140, y: 528, w: 140, h: 34 },
    hpUnit: { x: G.BARS.hp + G.BARS.th / 2 - UNIT.w / 2, y: UNIT.y, w: UNIT.w, h: UNIT.h },
    rpmUnit: { x: G.BARS.rpm + G.BARS.th / 2 - UNIT.w / 2, y: UNIT.y, w: UNIT.w, h: UNIT.h },
    oil: { x: 1510, y: 451, w: 80, h: 24 }, oilDeg: { x: 1510, y: 449, w: 30, h: 27 },
    water: { x: 1610, y: 451, w: 80, h: 24 }, waterDeg: { x: 1610, y: 449, w: 30, h: 27 },
    car: { x: 1374, y: 270, w: Car.W, h: Car.H },
};

// 1.8.16: the G-force page's words; the consumption page's three rows (label, value with its unit)
const GW = { now: { x: 1276, y: 452, w: 194, h: 44 }, g: { x: 1480, y: 469, w: 40, h: 28 }, max: { x: 1302, y: 504, w: 220, h: 24 } };
// (w: room for a mileage of seven digits; 1.8.16's 260 px cut the sixth)
const ROWS = { x: 1296, w: 340, y: [214, 318, 422], label: 23, value: 46, unit: 26, names: ['Average consumption', 'Range', 'Total mileage'] };

// 1.8.20: the gear page: vitals.js's speed (its PLACES.left), mirrored about the panel's middle
const GEAR = { back: { x: 1160, y: 270, w: 470, h: 230 }, line: { x: 1227, y: 409, w: 321, h: 4 }, gear: { x: 1227, y: 342, w: 321, h: 56 } };
/* the speed's line turned round: w x h RGBA, its break near its outer (right) end */
function gearLine(w, h) {
    const px = Buffer.alloc(w * h * 4);
    for (let y = 0; y < h; y++)
        for (let x = 0; x < w; x++) {
            if (w - 1 - x >= 237 && w - 1 - x < 245) continue;
            px.set([205, 198, 204, y === 0 || y === h - 1 ? 130 : 255], (y * w + x) * 4);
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
        const py = COVER.y + (y + 0.5) * COVER.h / ih, t = Math.max(0, Math.min(1, (py - DARK[0]) / (DARK[1] - DARK[0]))), dark = t * t * (3 - 2 * t), lit = 1 - 0.80 * dark, seen = ART_SEEN + (ART_FOOT - ART_SEEN) * dark;   // (behind the words more: they read over any map)
        const sy = Math.max(0, Math.min(ART - 1.001, off + (y + 0.5) * k - 0.5)), iy = sy | 0, fy = sy - iy;
        for (let x = 0; x < iw; x++) {
            const a = m[y * iw + x], i = (y * iw + x) * 4;
            if (!a) continue;
            if (art) {
                const sx = Math.max(0, Math.min(ART - 1.001, (x + 0.5) * k - 0.5)), ix = sx | 0, fx = sx - ix, o = (iy * ART + ix) * 3, q = o + ART * 3;
                for (let c = 0; c < 3; c++)
                    px[i + c] = ((art[o + c] * (1 - fx) + art[o + 3 + c] * fx) * (1 - fy) + (art[q + c] * (1 - fx) + art[q + 3 + c] * fx) * fy) * lit + 0.5;
                px[i + 3] = a * seen + 0.5;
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
const GEAR_RE = /^([PRN]|[DSM](10|[1-9])?)$/;
function clean(r) {
    if (!r || typeof r !== 'object') return null;
    if (r.page === 'media') return { page: 'media', title: str(r.title, 120), artist: str(r.artist, 120), pos: num(r.pos, 0, 359999), dur: num(r.dur, 0, 359999), art: str(r.art, 40) };
    if (r.page === 'power') return { page: 'power', hp: num(r.hp, 0, 9999), pf: num(r.pf, 0, 1) || 0, ph: num(r.ph, 0, 1) || 0, pm: num(r.pm, 100, 1600) || 600,
        rpm: num(r.rpm, 0, 12000), rf: num(r.rf, 0, 1) || 0, rh: num(r.rh, 0, 1) || 0, oil: num(r.oil, -60, 250), water: num(r.water, -60, 250) };
    if (r.page === 'tyres') return { page: 'tyres', unit: str(r.unit, 4), t: [0, 1, 2, 3].map((i) => { const x = (r.t || [])[i] || []; return [str(x[0], 6), str(x[1], 8), x[2] === true ? 3 : [1, 2, 3].indexOf(x[2]) >= 0 ? x[2] : 0]; }) };
    if (r.page === 'gforce') return { page: 'gforce', x: num(r.x, -3, 3), y: num(r.y, -3, 3), g: num(r.g, 0, 5), max: num(r.max, 0, 5) || 0 };
    if (r.page === 'trip') return { page: 'trip', rows: [0, 1, 2].map((i) => { const q = (r.rows || [])[i] || []; return [/^\d{0,7}(\.\d)?$/.test(q[0]) ? q[0] : '', str(q[1], 10)]; }) };
    if (r.page === 'gear') return { page: 'gear', gear: GEAR_RE.test(r.gear) ? r.gear : '' };
    if (r.page === 'empty') return { page: 'empty' };
    return null;
}

const PAGES = ['power', 'tyres', 'media', 'gforce', 'trip', 'gear'];
const CYCLE = ['media', 'power', 'tyres', 'gforce', 'trip', 'gear', 'empty'];   // the BC button's order (the app's right.js)

class RightSide {
    /* fonts(): { text, digits, bold, textRef, digitsRef, boldRef } or null; o.titlePicture(title, artist, cb(rgba | null)) */
    constructor(cr, fonts, o) {
        this.cr = cr;
        this.fonts = fonts;
        this.o = o || {};
        this.pages = {};       // page -> its layers
        this.vis = new Map();  // ref -> shown
        this.color = new Map();
        this.left = new Map(); // ref -> where move() put it
        this.tone = new G.Tone(cr);   // 1.8.21: the bars' colour
        this.gauge = null;     // the power page's four, as they move (gauges.js)
        this.art = null;       // { id, px }
        this.artDrawn = null;   // the id whose picture is up ('' the note), null: none yet
        this.titleKey = '';
        this.titlePic = '';    // the key whose picture is up
        this.page = '';
        this.lean = false;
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

    /* a word that follows a number: its left edge. 1.8.20: kept by the layer, gone with it (free()): until 1.8.19 kept by
     * name, so a page made again (1.8.18 on) was taken to have its units in place, and they stood on the numbers */
    move(t, x) {
        if (this.left.get(t.ref) === x) return;
        this.left.set(t.ref, x);
        this.cr.set(t.ref, { x: x });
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
art: this.image(COVER, COVER.iw, COVER.ih, null, 'bilinear', Z - 1), title: this.text(P.title, WHITE, 'left', 40), artist: this.text(P.artist, SOFT, 'left', 40),
            titlePic: this.image(P.titlePic, TITLE.w, TITLE.h, null, 'bilinear'), track: this.image(P.track, 1, 1, solid([150, 152, 160, 130])),
            fill: this.image(P.track, 1, 1, solid([236, 30, 46, 255]), 'nearest', Z + 1), pos: this.text(P.pos, WHITE, 'left', 8), dur: this.text(P.dur, WHITE, 'right', 8),
        };
        if (page === 'power') {
            this.masks = [];
            const F = this.fonts(), B = G.BARS, T = G.TEMPS;
            const icon = (kind) => (x, y, n) => iconAt(kind, (x + 0.5) * ICON / n, (y + 0.5) * ICON / n, n / ICON);
            const gauge = (o, x, fs, words, sheet) => {
                const w = o.w, h = G.highOf(o), size = sheet || { w: w, h: h }, mask = this.cr.asset({ target: 'panel', format: 'r8', w: size.w, h: size.h, sampling: sheet ? 'bilinear' : 'nearest' });
                const ref = this.cr.effect({ target: 'panel', klass: 'overlay', z: Z, x: x - o.left, y: o.y0 - o.top, w: w, h: h, fs: fs, blend: 'premultiplied', visible: 0 });
                this.cr.pixels(mask, null, words);
                this.cr.bind(ref, 'u_mask', mask);
                (this.masks = this.masks || []).push(mask);   // 1.8.18: dropped with the page
                return { ref: ref, mask: mask };
            };
            const q = G.hpSteps(this.hpMax = r.pm);
            const hp = gauge(B, B.hp, G.BAR_FS, G.barMask(F, 'hp x 100', q.n, q.label), G.SHEET), rpm = gauge(B, B.rpm, G.BAR_FS, G.barMask(F, '1/min x 1000', RPM_MAX / 1000, String), G.SHEET);
            const oil = gauge(T, T.oil, G.TEMP_FS, G.tempMask(F, icon('oil'))), water = gauge(T, T.water, G.TEMP_FS, G.tempMask(F, icon('coolant')));
            this.cr.uniform(hp.ref, 'u_n', [q.n]); this.cr.uniform(rpm.ref, 'u_n', [RPM_MAX / 1000]);
            this.gauge = { hp: new G.Bar(this.cr, hp.ref), rpm: new G.Bar(this.cr, rpm.ref), oil: new G.Needle(this.cr, oil.ref, 'u_val'), water: new G.Needle(this.cr, water.ref, 'u_val') };
            this.hpMask = hp.mask;
            this.tone.add(hp.ref); this.tone.add(rpm.ref);
            this.num = {};
            return {
                dark: this.image(G_SHADE, 32, 16, shade(237), 'bilinear', Z - 1),
                hp: hp.ref, rpm: rpm.ref, oil: oil.ref, water: water.ref,
                uHp: this.text(P.hpUnit, GREY, 'center', 6),
                uRpm: this.text(P.rpmUnit, GREY, 'center', 6),
                nOil: this.text(P.oil, WHITE, 'left', 3, 'digits'), dOil: this.text(P.oilDeg, WHITE, 'left', 2),
                nWater: this.text(P.water, WHITE, 'left', 3, 'digits'), dWater: this.text(P.waterDeg, WHITE, 'left', 2),
            };
        }
        if (page === 'empty') return {};
        if (page === 'gforce') {
            const o = G.GF, side = 2 * (o.r + o.pad), ref = this.cr.effect({ target: 'panel', klass: 'overlay', z: Z, x: o.cx - side / 2, y: o.cy - side / 2, w: side, h: side, fs: G.G_FS, blend: 'premultiplied', visible: 0 });
            this.dot = new G.Dot(this.cr, ref);
            this.cr.uniform(ref, 'u_at', [0, 0]); this.cr.uniform(ref, 'u_max', [0]);
            const L = { dark: this.image(G_SHADE, 32, 16, shade(200), 'bilinear', Z - 1), dial: ref, now: this.text(GW.now, WHITE, 'right', 5, 'digits'), g: this.text(GW.g, GREY, 'left', 2), max: this.text(GW.max, GREY, 'center', 12) };
            [1, 2, 3].forEach((i) => { const t = L['r' + i] = this.text({ x: o.cx + 5, y: o.cy - Math.round(o.r * i / 3) + 2, w: 40, h: 17 }, GREY, 'left', 4); t.set((o.max * i / 3).toFixed(1)); });
            L.g.set('g');
            return L;
        }
        if (page === 'trip') {
            const L = { dark: this.image(G_SHADE, 32, 16, shade(210), 'bilinear', Z - 1) }, red = Buffer.from([236, 30, 46, 255]);
            ROWS.y.forEach((y, i) => {
                L['b' + i] = this.image({ x: ROWS.x - 18, y: y + 2, w: 4, h: 74 }, 1, 1, red);
                L['n' + i] = this.text({ x: ROWS.x, y: y, w: 300, h: ROWS.label }, GREY, 'left', 24); L['n' + i].set(ROWS.names[i]);
                L['v' + i] = this.text({ x: ROWS.x, y: y + 29, w: ROWS.w, h: ROWS.value }, WHITE, 'left', 9, 'digits');
                L['u' + i] = this.text({ x: ROWS.x, y: y + 47, w: 140, h: ROWS.unit }, GREY, 'left', 10);
            });
            return L;
        }
        if (page === 'gear') return {
            dark: this.image(GEAR.back, 32, 16, shade(190), 'bilinear', Z - 1), line: this.image(GEAR.line, GEAR.line.w, GEAR.line.h, gearLine(GEAR.line.w, GEAR.line.h)),
            gear: this.text(GEAR.gear, WHITE, 'center', 3, 'digits'),
        };
        // 1.8.8: the numbers in the power page's squared digits, each pair at its tyre
        this.levels = '';
        const F = this.fonts(), dark = this.image(SHADE, 32, 16, shade(150), 'bilinear', Z - 1);
        const L = { dark: dark, car: this.image(P.car, Car.W, Car.H, null), unit: this.text({ x: 1350, y: 238, w: 140, h: 26 }, GREY, 'center', 4) };
        this.degW = Math.ceil(F.text.measure('\u00b0C', TY.deg).width) + 2;
        for (let i = 0; i < 4; i++) {
            const left = i % 2 === 0, x = left ? P.car.x - 10 - 120 : P.car.x + P.car.w + 10, y = P.car.y + Car.WHEELS[i >> 1] * Car.K - 33, al = left ? 'right' : 'left';
            L['p' + i] = this.text({ x: x, y: y, w: 120, h: TY.p }, WHITE, al, 5, 'digits');
            L['c' + i] = this.text({ x: left ? x - this.degW : x, y: y + 44, w: 120, h: TY.t }, WHITE, al, 4, 'digits');
            L['d' + i] = this.text({ x: left ? x + 120 - this.degW : x, y: y + 44 + TY.t - TY.deg + 1, w: 50, h: TY.deg }, WHITE, 'left', 3);
        }
        return L;
    }

    /* 1.8.14: the page made, hidden, before it shows: its words and pictures are on the cluster by then. 1.8.18: only the
     * page the driver has (1.8.19: and the next, ahead()): all five at once were 67 layers with the speed and the cards, past
     * bcs-nav-render's 64 a client, and the ETA strip and the HUD's arrival line, made last, were refused */
    prepare(page) { if (PAGES.indexOf(page) >= 0 && !this.pages[page]) this.pages[page] = this.make(page, { pm: this.hpMax || 400 }); }

    /* 1.8.18: a page left goes from the cluster (its layers and pictures), so one page's layers are kept at a time */
    free(page) {
        const L = this.pages[page];
        if (!L) return;
        delete this.pages[page];
        Object.keys(L).forEach((k) => {
            const x = L[k];
            if (x && typeof x === 'object' && typeof x.drop === 'function') x.drop();
            else if (x) this.cr.drop(x);
            const ref = x && typeof x === 'object' ? x.ref : x;
            this.vis.delete(ref); this.color.delete(ref); this.left.delete(ref);
        });
        if (page === 'power') { this.tone.drop(L.hp); this.tone.drop(L.rpm); (this.masks || []).forEach((m) => this.cr.drop(m)); this.masks = null; this.gauge = null; this.hpMask = 0; this.num = {}; }
        if (page === 'gforce') this.dot = null;
        if (page === 'tyres') this.levels = '';
        if (page === 'media') { this.artDrawn = null; this.titleKey = ''; this.titlePic = ''; this.fillW = 0; }
    }

    /* the gauges where they are now; true: still moving */
    frame(now) {
        if (this.page === 'gforce') return !!this.dot && this.dot.step(now);
        if (this.page !== 'power' || !this.gauge) return false;
        return ['hp', 'rpm', 'oil', 'water'].map((k) => this.gauge[k].step(now)).some((x) => x);
    }

    /* the page drawn; null: all hidden */
    draw(r, now) {
        const page = r ? r.page : '';
        if (page !== this.page && this.pages[this.page]) Object.keys(this.pages[this.page]).forEach((k) => this.show(this.pages[this.page][k], false));
        this.page = page;
        if (!r) return;
        const L = this.pages[page] || (this.pages[page] = this.make(page, r));
        this[page](L, r, this.fonts(), now);
        this.ahead(page);
    }

    /* 1.8.19: the page the BC button brings next made ahead too (1.8.18 made it only when chosen: it came slowly), and
     * every other dropped: two pages' layers at most, well under bcs-nav-render's 64 a client with the cards and ETA */
    ahead(page) {
        const i = CYCLE.indexOf(page);
        if (i < 0) return;
        let next = CYCLE[(i + 1) % CYCLE.length];
        if (next === 'empty') next = CYCLE[(i + 2) % CYCLE.length];
        Object.keys(this.pages).forEach((p) => { if (p !== page && p !== next) this.free(p); });
        if (this.lean) this.free(next); else this.prepare(next);   // 1.8.32: little room in the renderer: only the page that shows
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

    /* 1.8.6: hp and engine speed, oil and water (gauges.js); 1.8.9: the red bar the reading, the white line and the
     * number the highest */
    power(L, r, F, now) {
        if (this.hpMax !== r.pm) {
            const q = G.hpSteps(r.pm);
            this.gauge.hp.scale(this.hpMax / r.pm, now);
            this.hpMax = r.pm;
            this.cr.pixels(this.hpMask, null, G.barMask(F, 'hp x 100', q.n, q.label));
            this.cr.uniform(L.hp, 'u_n', [q.n]);
        }
        const T = G.TEMPS, deg = (v) => v === null ? 0 : Math.max(0, Math.min(1, (v - T.lo) / (T.hi - T.lo)));
        this.gauge.hp.show(r.pf, r.ph, now); this.gauge.rpm.show(r.rf, r.rh, now);
        this.gauge.oil.to(deg(r.oil), 600, now); this.gauge.water.to(deg(r.water), 600, now);
        this.frame(now);
        // the readouts are the shader's own; here their scale, and whether there is a reading at all
        [['hp', 'uHp', r.hp, 'hp', r.pm, 1], ['rpm', 'uRpm', r.rpm, 'rpm', RPM_MAX, 10]].forEach((q) => {
            const on = q[2] !== null, num = [q[4], q[5], G.BARS.left + G.BARS.th / 2, on ? 1 : 0], key = num.join();
            if (this.num[q[0]] !== key) { this.num[q[0]] = key; this.cr.uniform(L[q[0]], 'u_num', num); }
            L[q[1]].set(on ? q[3] : '-- ' + q[3]);
        });
        [['nOil', 'dOil', r.oil, P.oil], ['nWater', 'dWater', r.water, P.water]].forEach((q) => {
            const t = q[2] === null ? '' : String(Math.round(q[2])), x = Math.round(q[3].x + F.digits.measure(t, q[3].h).width);
            L[q[0]].set(t); L[q[1]].set(t ? '\u00b0' : '--');
            this.move(L[q[1]], x);
        });
        Object.keys(L).forEach((k) => this.show(L[k], true));
    }

    empty() { /* 1.8.16: the map alone (ACC: BMW's dial alone) */ }

    /* 1.8.16: what pushes the driver: braking up, pulling away down, a left bend right */
    gforce(L, r, F, now) {
        const known = r.x !== null && r.y !== null, k = G.GF.max, out = known ? Math.max(1, Math.hypot(r.x, r.y) / k) : 1;   // (past the outer ring: on it)
        this.dot.show(known ? r.x / k / out : 0, known ? r.y / k / out : 0, Math.round(r.max / k * 1000) / 1000, now);
        L.now.set(r.g === null ? '--' : r.g.toFixed(2));
        L.max.set('max ' + r.max.toFixed(2) + ' g');
        this.frame(now);
        Object.keys(L).forEach((q) => this.show(L[q], true));
    }

    /* 1.8.16: the average consumption, the range, the car's total mileage */
    trip(L, r, F) {
        r.rows.forEach((q, i) => {
            const t = q[0] || '--', x = Math.round(ROWS.x + F.digits.measure(t, ROWS.value).width + 12);
            L['v' + i].set(t); L['u' + i].set(q[0] ? q[1] : '');
            this.move(L['u' + i], x);
        });
        Object.keys(L).forEach((q) => this.show(L[q], true));
    }

    /* 1.8.20: the gear over the line */
    gear(L, r) {
        L.gear.set(r.gear || '--');
        Object.keys(L).forEach((q) => this.show(L[q], true));
    }

    tyres(L, r, F) {
        const levels = r.t.map((t) => t[2]).join('');
        if (this.levels !== levels && this.cr.pixels(L.car, null, Car.carPixels(r.t.map((t) => t[2])))) this.levels = levels;
        this.show(L.dark, true); this.show(L.car, true);
        L.unit.set(r.unit); this.show(L.unit, !!r.unit);
        r.t.forEach((t, i) => {
            L['p' + i].set(t[0]); this.tint(L['p' + i], t[2] === 3 ? RED : t[2] === 2 ? ORANGE : WHITE); this.show(L['p' + i], true);
            const n = /^(-?\d+)(.*)$/.exec(t[1]) || ['', '', ''], x = P.car.x + P.car.w + 10 + (n[1] ? F.digits.measure(n[1], TY.t).width + 2 : 0);
            L['c' + i].set(n[1]); L['d' + i].set(n[2]);
            if (i % 2) this.move(L['d' + i], Math.round(x));
            this.show(L['c' + i], !!n[1]); this.show(L['d' + i], !!n[1]);
        });
    }
}

module.exports = { ART_SEEN, ART_FOOT, GEAR_RE, shade, GEAR, gearLine, GW, ROWS, iconAt, ICON, COVER, coverPixels, RightSide, clean, clock, fit, ART, TITLE, TEXT_W, P, SHADE, G_SHADE, RPM_MAX };
