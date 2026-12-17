/*
 * BCS NAV 1.8.0: full size's right side, four pages the BC button steps through (the app's right.js has the values
 * and the page; the cluster's own right side is off while our full-size map is on the panel):
 *
 *   media    the album picture over the dial's whole inside (1.8.2), title, artist, the time played and the length, a progress line
 *   power    torque and power as two slanted bars with squared digits
 *   temps    oil, coolant and transmission temperature
 *   tyres    the four pressures and temperatures round a car
 *
 * Light: a page's layers are made the first time it shows and hidden after; a text is sent when it changes; a bar's
 * 300x28 picture when its end moves 2 px; the album picture's 400x368 once a track. Titles in scripts the atlas lacks (Chinese, Korean, Tamil's neighbours...)
 * are one small picture drawn once a track by bcs-nav-guide from the turn card's font packs.
 */
'use strict';

const { Text } = require('./vendor/cluster_render_text.js');

const Z = 26;
const WHITE = [0.97, 0.96, 0.98, 1], GREY = [0.66, 0.66, 0.69, 1], RED = [1, 0.27, 0.3, 1];
const L = require('./layout.js');
const ART = 372;               // the album picture's side as the app sends it, px, RGB (media_tracker.js COVER_SIDE)
const TITLE = { w: 360, h: 56 };   // bcs-nav-guide --title's picture, its text in TEXT_W
const TEXT_W = 330;            // the title's and artist's room
const PIC = 1.6;               // the guide's title picture stretched: its title and artist as big as the atlas's
const BAR = { w: 300, h: 28, slant: 12 };
const X0 = 1250;
// 1.8.2: the album picture fills the dial's inside, cut along the same curve as the full-size map (layout.js
// ringAlpha), fading into the map on its left; the words at its bottom, which darkens
const COVER = { x: 1216, y: 88, w: 556, h: 512, iw: 400, ih: 368 };
const FADE = [1218, 1300], FOOT = [560, 590], DARK = [390, 470];
const MX = 1290;
const TX = 1346;               // temperatures: the names and values, their symbols left of them
const ICON = 56, ICON_W = 66;
const SHADE = { x: 1130, y: 180, w: 560, h: 350 };   // the dark patch behind the other pages
const P = {
    title: { x: MX, y: 440, w: TEXT_W, h: 39 }, artist: { x: MX, y: 480, w: TEXT_W, h: 32 },
    titlePic: { x: MX, y: 436, w: Math.round(TITLE.w * PIC), h: Math.round(TITLE.h * PIC) },
    track: { x: MX, y: 519, w: 300, h: 5 },
    pos: { x: MX, y: 528, w: 140, h: 34 }, dur: { x: MX + 300 - 140, y: 528, w: 140, h: 34 },
    num1: { x: X0 + 12, y: 226, w: 250, h: 62 }, unit1: { x: X0 + 12, y: 244, w: 130, h: 42 }, bar1: { x: X0, y: 294, w: BAR.w, h: BAR.h },
    num2: { x: X0 + 12, y: 350, w: 250, h: 62 }, unit2: { x: X0 + 12, y: 368, w: 130, h: 42 }, bar2: { x: X0, y: 418, w: BAR.w, h: BAR.h },
    rows: [214, 309, 404],
    car: { x: 1384, y: 296, w: 72, h: 156 },
};

/* a slanted bar: red outline, dark red inside, bright red up to frac (0-1) with a white mark at its end */
function barPixels(frac) {
    const { w, h, slant } = BAR, px = Buffer.alloc(w * h * 4), f = Math.max(0, Math.min(1, frac || 0));
    const len = w - slant - 2, end = 3 + f * (len - 8);
    const cov = (d) => Math.max(0, Math.min(1, d + 0.5));
    for (let y = 0; y < h; y++) {
        const x0 = 1 + slant * (h - 1 - y) / (h - 1);   // the top further right
        for (let x = 0; x < w; x++) {
            const u = x - x0, inX = Math.min(u, len - u), a = cov(inX);
            if (a <= 0) continue;
            const edge = Math.max(cov(1.5 - inX), y < 2 || y >= h - 3 ? 1 : 0);
            let c = [104, 16, 30], al = 0.8;
            if (u < end) { const k = 1 - 0.35 * (y / h); c = [Math.round(236 * k), Math.round(30 * k), Math.round(46 * k)]; al = 1; }
            const i = (y * w + x) * 4;
            const mix = (p, q) => Math.round(p * (1 - edge) + q * edge);
            c = [mix(c[0], 226), mix(c[1], 30), mix(c[2], 46)]; al = Math.max(al, edge);
            if (y >= 2 && y < h - 3 && u >= end && u < end + 4) { c = [250, 246, 248]; al = 1; }
            px[i] = c[0]; px[i + 1] = c[1]; px[i + 2] = c[2]; px[i + 3] = Math.round(255 * a * al);
        }
    }
    return px;
}
function barStep(frac) { return Math.round(Math.max(0, Math.min(1, frac || 0)) * (BAR.w / 2)); }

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
function iconPixels(kind) {
    const px = Buffer.alloc(ICON * ICON * 4);
    const seg = (x, y, a, b, c, d, r) => { const t = Math.max(0, Math.min(1, ((x - a) * (c - a) + (y - b) * (d - b)) / ((c - a) * (c - a) + (d - b) * (d - b) || 1))); return Math.hypot(x - a - t * (c - a), y - b - t * (d - b)) - r; };
    const path = (x, y, p, r) => { let m = 99; for (let i = 0; i + 3 < p.length; i += 2) m = Math.min(m, seg(x, y, p[i], p[i + 1], p[i + 2], p[i + 3], r)); return m; };
    const thermo = (x, y, cx, top, bulb, r) => Math.min(seg(x, y, cx, top, cx, bulb, r), Math.hypot(x - cx, y - bulb) - r * 2.1);
    const wave = (x, y, x0, x1, y0) => x < x0 || x > x1 ? 99 : Math.abs(y - y0 - 2.6 * Math.sin((x - x0) * Math.PI / 7)) * 0.75 - 1.9;
    const shapes = {
        oil: (x, y) => Math.min(
            path(x, y, [13, 26, 36, 26, 51, 18, 38, 41, 14, 41, 13, 26], 2.1),          // the can and its spout
            path(x, y, [13, 29, 5, 25, 4, 19, 9, 18, 14, 24], 1.9),                     // the handle
            path(x, y, [24, 25, 24, 19], 2), path(x, y, [18, 18, 30, 18], 2),           // the cap
            Math.hypot(x - 51, y - 33) - 3.4, path(x, y, [51, 27, 51, 32], 1.3)),                   // the drop
        coolant: (x, y) => Math.min(thermo(x, y, 28, 7, 32, 3),
            path(x, y, [33, 8, 40, 8], 1.7), path(x, y, [33, 15, 40, 15], 1.7), path(x, y, [33, 22, 40, 22], 1.7),
            wave(x, y, 4, 18, 36), wave(x, y, 38, 52, 36), wave(x, y, 7, 49, 47)),
        gearbox: (x, y) => {
            const dx = x - 28, dy = y - 28, r = Math.hypot(dx, dy), q = Math.PI / 4, a = Math.atan2(dy, dx) + q / 2, t = Math.abs(a - Math.floor(a / q) * q - q / 2) * r;
            return Math.min(Math.abs(r - 18.5) - 2.3, Math.max(t - 3.6, 18 - r, r - 26), thermo(x, y, 28, 18, 34, 2.3));
        },
    };
    for (let y = 0; y < ICON; y++)
        for (let x = 0; x < ICON; x++) {
            const i = (y * ICON + x) * 4;
            px[i] = px[i + 1] = px[i + 2] = 248;
            px[i + 3] = Math.round(255 * Math.max(0, Math.min(1, 0.5 - shapes[kind](x + 0.5, y + 0.5))));
        }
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
    if (r.page === 'power') return { page: 'power', tq: num(r.tq, 0, 9999), tu: str(r.tu, 6), tf: num(r.tf, 0, 1), hp: num(r.hp, 0, 9999), pf: num(r.pf, 0, 1) };
    if (r.page === 'temps') return { page: 'temps', rows: (Array.isArray(r.rows) ? r.rows : []).slice(0, 3).map((x) => [str(x && x[0], 16), str(x && x[1], 8)]) };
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
        this.bar = [-1, -1];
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

    make(page) {
        const solid = (c) => Buffer.from(c);
        if (page === 'media') return {
art: this.image(COVER, COVER.iw, COVER.ih, null, 'bilinear', Z - 1), title: this.text(P.title, WHITE, 'left', 40), artist: this.text(P.artist, GREY, 'left', 40),
            titlePic: this.image(P.titlePic, TITLE.w, TITLE.h, null, 'bilinear'), track: this.image(P.track, 1, 1, solid([150, 152, 160, 130])),
            fill: this.image(P.track, 1, 1, solid([236, 30, 46, 255]), 'nearest', Z + 1), pos: this.text(P.pos, WHITE, 'left', 8), dur: this.text(P.dur, WHITE, 'right', 8),
        };
        if (page === 'power') { this.bar = [-1, -1]; return {
            bar1: this.image(P.bar1, BAR.w, BAR.h, null), bar2: this.image(P.bar2, BAR.w, BAR.h, null),
            num1: this.text(P.num1, WHITE, 'left', 4, 'digits'), num2: this.text(P.num2, WHITE, 'left', 4, 'digits'),
            unit1: this.text(P.unit1, WHITE, 'left', 8, 'bold'), unit2: this.text(P.unit2, WHITE, 'left', 8, 'bold'),
        }; }
        if (page === 'temps') {
            const L = {};
            // 1.8.2: the power page's bold squared digits, the symbol and the name of each
            P.rows.forEach((y, i) => {
                L['i' + i] = this.image({ x: TX - ICON_W - 20, y: y + 12, w: ICON_W, h: ICON_W }, ICON, ICON, iconPixels(['oil', 'coolant', 'gearbox'][i]), 'bilinear');
                L['l' + i] = this.text({ x: TX, y: y, w: 260, h: 30 }, WHITE, 'left', 16, 'bold');
                L['v' + i] = this.text({ x: TX, y: y + 31, w: 180, h: 52 }, WHITE, 'left', 4, 'digits');
                L['u' + i] = this.text({ x: TX, y: y + 39, w: 90, h: 40 }, WHITE, 'left', 8, 'bold');
            });
            return L;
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
        const L = this.pages[page] || (this.pages[page] = this.make(page));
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

    power(L, r, F) {
        // 1.8.2: the power above, the torque under it
        [[L.bar1, L.num1, L.unit1, r.hp, r.pf, 'hp', P.num1, P.unit1], [L.bar2, L.num2, L.unit2, r.tq, r.tf, r.tu, P.num2, P.unit2]].forEach((q, i) => {
            const step = barStep(q[4]);
            if (this.bar[i] !== step) { this.bar[i] = step; this.cr.pixels(q[0], null, barPixels(step * 2 / BAR.w)); }
            const s = q[3] === null ? '' : String(Math.round(q[3]));
            q[1].set(s); q[2].set(s ? q[5] : '-- ' + q[5]);
            const x = Math.round(q[7].x + (s ? F.digits.measure(s, q[6].h).width + 12 : 0));
            if (this['_ux' + i] !== x) { this['_ux' + i] = x; this.cr.set(q[2].ref, { x: x }); }
            [q[0], q[1], q[2]].forEach((l) => this.show(l, true));
        });
    }

    temps(L, r, F) {
        P.rows.forEach((y, i) => {
            const row = r.rows[i], m = row && /^(\d+)(.*)$/.exec(row[1]);   // (below 0 or not known: all in the unit's place)
            if (row) {
                L['l' + i].set(row[0]); L['v' + i].set(m ? m[1] : ''); L['u' + i].set(m ? m[2] : row[1] || '--');
                const x = Math.round(TX + (m ? F.digits.measure(m[1], 52).width + 4 : 0));
                if (this['_tx' + i] !== x) { this['_tx' + i] = x; this.cr.set(L['u' + i].ref, { x: x }); }
            }
            ['i', 'l', 'v', 'u'].forEach((k) => this.show(L[k + i], !!row));
        });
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

module.exports = { iconPixels, ICON, COVER, coverPixels, RightSide, clean, barPixels, barStep, carPixels, clock, fit, ART, TITLE, TEXT_W, BAR, P, SHADE };
