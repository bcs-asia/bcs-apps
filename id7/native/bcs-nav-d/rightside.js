/*
 * BCS NAV 1.8.0: full size's right side, four pages the BC button steps through (the app's right.js has the values
 * and the page; the cluster's own right side is off while our full-size map is on the panel):
 *
 *   media    the album picture, title, artist, the time played and the length, a progress line
 *   power    torque and power as two slanted bars with squared digits
 *   temps    oil, coolant and transmission temperature
 *   tyres    the four pressures and temperatures round a car
 *
 * Light: a page's layers are made the first time it shows and hidden after; a text is sent when it changes; a bar's
 * 170x20 picture when its end moves 2 px. Titles in scripts the atlas lacks (Chinese, Korean, Tamil's neighbours...)
 * are one small picture drawn once a track by bcs-nav-guide from the turn card's font packs.
 */
'use strict';

const { Text } = require('./vendor/cluster_render_text.js');

const Z = 26;
const WHITE = [0.97, 0.96, 0.98, 1], GREY = [0.66, 0.66, 0.69, 1], RED = [1, 0.27, 0.3, 1];
const ART = 280;               // the album picture's side, px (media_tracker.js COVER_SIDE; 1.8.2: 2.5 times 1.8.0's 112)
const NOTE = 140;              // the note tile's own side, stretched to ART
const TITLE = { w: 360, h: 56 };   // bcs-nav-guide --title's picture, its text in TEXT_W
const TEXT_W = 340;            // the title's and artist's room
const PIC = 1.6;               // the guide's title picture stretched: its title and artist as big as the atlas's
const BAR = { w: 170, h: 20, slant: 9 };
const X0 = 1227;               // the column: the mirror of the speed's
const MX = 1240, MY = 166;     // media: the picture, the words under it; right of the turn card (to x 1212), under the dial's 5
const TX = 1342;               // temperatures: the names and values, their symbols left of them
const ICON = 56;
// the dark patch behind each page
const SHADES = { media: { x: 1150, y: 425, w: 500, h: 175 }, temps: { x: 1180, y: 205, w: 440, h: 320 } };
const SHADE = { x: 1150, y: 236, w: 520, h: 280 };
const P = {
    art: { x: MX, y: MY, w: ART, h: ART },
    title: { x: MX, y: MY + 285, w: TEXT_W, h: 39 }, artist: { x: MX, y: MY + 325, w: TEXT_W, h: 32 },
    titlePic: { x: MX, y: MY + 281, w: Math.round(TITLE.w * PIC), h: Math.round(TITLE.h * PIC) },
    track: { x: MX, y: MY + 363, w: ART, h: 5 },
    pos: { x: MX, y: MY + 371, w: 140, h: 34 }, dur: { x: MX + ART - 140, y: MY + 371, w: 140, h: 34 },
    bar1: { x: 1249, y: 330, w: BAR.w, h: BAR.h }, bar2: { x: X0, y: 386, w: BAR.w, h: BAR.h },
    num1: { x: 1432, y: 323, w: 150, h: 34 }, num2: { x: 1410, y: 379, w: 150, h: 34 },
    unit1: { x: 1432, y: 329, w: 84, h: 28 }, unit2: { x: 1410, y: 385, w: 84, h: 28 },
    rows: [244, 326, 408],
    car: { x: 1364, y: 322, w: 48, h: 104 },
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
    const { w, h } = P.car, px = Buffer.alloc(w * h * 4);
    const rr = (x, y, cx, cy, hw, hh, r) => {
        const dx = Math.abs(x - cx) - hw + r, dy = Math.abs(y - cy) - hh + r;
        return Math.hypot(Math.max(dx, 0), Math.max(dy, 0)) + Math.min(Math.max(dx, dy), 0) - r;
    };
    const cov = (d) => Math.max(0, Math.min(1, 0.5 - d));
    for (let y = 0; y < h; y++)
        for (let x = 0; x < w; x++) {
            const X = x + 0.5, Y = y + 0.5, i = (y * w + x) * 4;
            const body = rr(X, Y, w / 2, h / 2, 17, 49, 13);
            let a = cov(Math.abs(body) - 1.2), fill = cov(body) * 0.22;
            a = Math.max(a, cov(rr(X, Y, w / 2, 37, 12, 7, 5)) * 0.75, cov(rr(X, Y, w / 2, 80, 11, 5, 4)) * 0.75);
            [[4, 22], [w - 4, 22], [4, h - 22], [w - 4, h - 22]].forEach((q) => { a = Math.max(a, cov(rr(X, Y, q[0], q[1], 3, 10, 2))); });
            px[i] = 205; px[i + 1] = 206; px[i + 2] = 212;
            px[i + 3] = Math.round(255 * Math.max(a, fill));
        }
    return px;
}

/* 1.8.1: the tile where a track has no album picture: a note on dark grey */
function notePixels() {
    const px = Buffer.alloc(NOTE * NOTE * 4), k = NOTE / 112, cov = (d) => Math.max(0, Math.min(1, 0.5 - d * k));
    const box = (x, y, x0, y0, x1, y1) => Math.max(x0 - x, x - x1, y0 - y, y - y1);
    for (let y = 0; y < NOTE; y++)
        for (let x = 0; x < NOTE; x++) {
            const X = (x + 0.5) / k, Y = (y + 0.5) / k, i = (y * NOTE + x) * 4;
            const a = Math.max(cov(Math.hypot((X - 43) / 1.25, Y - 76) - 8), cov(Math.hypot((X - 69) / 1.25, Y - 70) - 8),
                cov(box(X, Y, 49, 36, 53, 76)), cov(box(X, Y, 75, 30, 79, 70)), cov(box(X, Y + (X - 49) * 6 / 26, 49, 36, 79, 45)));
            px[i] = Math.round(38 + 132 * a); px[i + 1] = Math.round(38 + 132 * a); px[i + 2] = Math.round(42 + 134 * a); px[i + 3] = 235;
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
        this.artDrawn = '';
        this.titleKey = '';
        this.titlePic = '';    // the key whose picture is up
        this.page = '';
    }

    /* the album picture: { id, w, px (base64 RGBA) } */
    takeArt(m) {
        const px = m && typeof m.px === 'string' ? Buffer.from(m.px, 'base64') : null;
        this.art = px && m.w === ART && px.length === ART * ART * 4 && str(m.id, 40) ? { id: str(m.id, 40), px: px } : null;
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
            art: this.image(P.art, ART, ART, null), note: this.image(P.art, NOTE, NOTE, notePixels(), 'bilinear'), title: this.text(P.title, WHITE, 'left', 40), artist: this.text(P.artist, GREY, 'left', 40),
            titlePic: this.image(P.titlePic, TITLE.w, TITLE.h, null, 'bilinear'), track: this.image(P.track, 1, 1, solid([150, 152, 160, 130])),
            fill: this.image(P.track, 1, 1, solid([236, 30, 46, 255]), 'nearest', Z + 1), pos: this.text(P.pos, WHITE, 'left', 8), dur: this.text(P.dur, GREY, 'right', 8),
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
                L['i' + i] = this.image({ x: TX - ICON - 18, y: y + 8, w: ICON, h: ICON }, ICON, ICON, iconPixels(['oil', 'coolant', 'gearbox'][i]));
                L['l' + i] = this.text({ x: TX, y: y, w: 230, h: 26 }, WHITE, 'left', 16, 'bold');
                L['v' + i] = this.text({ x: TX, y: y + 27, w: 150, h: 44 }, WHITE, 'left', 4, 'digits');
                L['u' + i] = this.text({ x: TX, y: y + 34, w: 70, h: 34 }, WHITE, 'left', 8, 'bold');
            });
            return L;
        }
        const L = { car: this.image(P.car, P.car.w, P.car.h, carPixels()), unit: this.text({ x: 1328, y: 290, w: 120, h: 24 }, GREY, 'center', 4) };
        [[X0, 'right', 324], [1422, 'left', 324], [X0, 'right', 378], [1422, 'left', 378]].forEach((q, i) => {
            L['p' + i] = this.text({ x: q[0], y: q[2], w: 126, h: 34 }, WHITE, q[1], 6);
            L['c' + i] = this.text({ x: q[0], y: q[2] + 30, w: 126, h: 22 }, GREY, q[1], 8);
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
        const have = this.art && this.art.id === r.art;
        if (have && this.artDrawn !== r.art) { this.cr.pixels(L.art, null, this.art.px); this.artDrawn = r.art; }
        this.show(L.art, !!have);
        this.show(L.note, !have);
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
            const x = Math.round(q[7].x + (s ? F.digits.measure(s, q[6].h).width + 8 : 0));
            if (this['_ux' + i] !== x) { this['_ux' + i] = x; this.cr.set(q[2].ref, { x: x }); }
            [q[0], q[1], q[2]].forEach((l) => this.show(l, true));
        });
    }

    temps(L, r, F) {
        P.rows.forEach((y, i) => {
            const row = r.rows[i], m = row && /^(\d+)(.*)$/.exec(row[1]);   // (below 0 or not known: all in the unit's place)
            if (row) {
                L['l' + i].set(row[0]); L['v' + i].set(m ? m[1] : ''); L['u' + i].set(m ? m[2] : row[1] || '--');
                const x = Math.round(TX + (m ? F.digits.measure(m[1], 44).width + 4 : 0));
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

module.exports = { SHADES, iconPixels, ICON, NOTE, RightSide, clean, notePixels, barPixels, barStep, carPixels, clock, fit, ART, TITLE, TEXT_W, BAR, P, SHADE };
