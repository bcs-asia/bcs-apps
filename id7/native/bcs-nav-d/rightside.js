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
const ART = 112;               // the album picture's side, px (right.js sends it so)
const TITLE = { w: 360, h: 56 };   // bcs-nav-guide --title's picture, its text in TEXT_W
const TEXT_W = 232;
const BAR = { w: 170, h: 20, slant: 9 };
const X0 = 1227, X1 = 1548;    // the column: the mirror of the speed's
const SHADE = { x: 1150, y: 236, w: 500, h: 280 };
const P = {
    art: { x: X0, y: 318, w: ART, h: ART },
    title: { x: 1354, y: 320, w: TEXT_W, h: 28 }, artist: { x: 1354, y: 352, w: TEXT_W, h: 24 },
    titlePic: { x: 1354, y: 320, w: TITLE.w, h: TITLE.h },
    track: { x: 1354, y: 392, w: TEXT_W, h: 4 },
    pos: { x: 1354, y: 404, w: 110, h: 24 }, dur: { x: 1354 + TEXT_W - 110, y: 404, w: 110, h: 24 },
    bar1: { x: 1249, y: 330, w: BAR.w, h: BAR.h }, bar2: { x: X0, y: 386, w: BAR.w, h: BAR.h },
    num1: { x: 1432, y: 326, w: 130, h: 28 }, num2: { x: 1410, y: 382, w: 130, h: 28 },
    unit1: { x: 1432, y: 328, w: 70, h: 26 }, unit2: { x: 1410, y: 384, w: 70, h: 26 },
    rows: [308, 356, 404],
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
    const px = Buffer.alloc(ART * ART * 4), cov = (d) => Math.max(0, Math.min(1, 0.5 - d));
    const box = (x, y, x0, y0, x1, y1) => Math.max(x0 - x, x - x1, y0 - y, y - y1);
    for (let y = 0; y < ART; y++)
        for (let x = 0; x < ART; x++) {
            const X = x + 0.5, Y = y + 0.5, i = (y * ART + x) * 4;
            const a = Math.max(cov(Math.hypot((X - 43) / 1.25, Y - 76) - 8), cov(Math.hypot((X - 69) / 1.25, Y - 70) - 8),
                cov(box(X, Y, 49, 36, 53, 76)), cov(box(X, Y, 75, 30, 79, 70)), cov(box(X, Y + (X - 49) * 6 / 26, 49, 36, 79, 45)));
            px[i] = Math.round(38 + 132 * a); px[i + 1] = Math.round(38 + 132 * a); px[i + 2] = Math.round(42 + 134 * a); px[i + 3] = 235;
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
    /* fonts(): { text, digits, textRef, digitsRef } or null; o.titlePicture(title, artist, cb(rgba | null)) */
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

    text(r, color, align, n, digits) {
        const F = this.fonts();
        return new Text(this.cr, digits ? F.digits : F.text, digits ? F.digitsRef : F.textRef,
            { target: 'panel', klass: 'overlay', z: Z, x: r.x, y: r.y, w: r.w, h: r.h, align: align || 'left', color: color, maxGlyphs: n || 12, visible: 0 });
    }

    make(page) {
        const solid = (c) => Buffer.from(c);
        if (page === 'media') return {
            art: this.image(P.art, ART, ART, null), note: this.image(P.art, ART, ART, notePixels()), title: this.text(P.title, WHITE, 'left', 40), artist: this.text(P.artist, GREY, 'left', 40),
            titlePic: this.image(P.titlePic, TITLE.w, TITLE.h, null), track: this.image(P.track, 1, 1, solid([150, 152, 160, 130])),
            fill: this.image(P.track, 1, 1, solid([236, 30, 46, 255]), 'nearest', Z + 1), pos: this.text(P.pos, WHITE, 'left', 8), dur: this.text(P.dur, GREY, 'right', 8),
        };
        if (page === 'power') { this.bar = [-1, -1]; return {
            bar1: this.image(P.bar1, BAR.w, BAR.h, null), bar2: this.image(P.bar2, BAR.w, BAR.h, null),
            num1: this.text(P.num1, WHITE, 'left', 4, true), num2: this.text(P.num2, WHITE, 'left', 4, true),
            unit1: this.text(P.unit1, WHITE, 'left', 6), unit2: this.text(P.unit2, WHITE, 'left', 6),
        }; }
        if (page === 'temps') {
            const L = {};
            P.rows.forEach((y, i) => { L['l' + i] = this.text({ x: X0, y: y + 5, w: 200, h: 26 }, GREY, 'left', 16); L['v' + i] = this.text({ x: X1 - 130, y: y, w: 130, h: 36 }, WHITE, 'right', 8); });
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
            else if (this.o.titlePicture) this.o.titlePicture(title, r.artist, TEXT_W, (px) => {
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
            const w = Math.max(1, Math.round(TEXT_W * Math.min(1, r.pos / r.dur)));
            if (w !== this.fillW) { this.fillW = w; this.cr.set(L.fill, { w: w }); }
        }
        [L.track, L.fill, L.pos, L.dur].forEach((x) => this.show(x, timed));
    }

    power(L, r, F) {
        [[L.bar1, L.num1, L.unit1, r.tq, r.tf, r.tu, P.num1, P.unit1], [L.bar2, L.num2, L.unit2, r.hp, r.pf, 'hp', P.num2, P.unit2]].forEach((q, i) => {
            const step = barStep(q[4]);
            if (this.bar[i] !== step) { this.bar[i] = step; this.cr.pixels(q[0], null, barPixels(step * 2 / BAR.w)); }
            const s = q[3] === null ? '' : String(Math.round(q[3]));
            q[1].set(s); q[2].set(s ? q[5] : '-- ' + q[5]);
            const x = Math.round(q[7].x + (s ? F.digits.measure(s, q[6].h).width + 8 : 0));
            if (this['_ux' + i] !== x) { this['_ux' + i] = x; this.cr.set(q[2].ref, { x: x }); }
            [q[0], q[1], q[2]].forEach((l) => this.show(l, true));
        });
    }

    temps(L, r) {
        P.rows.forEach((y, i) => {
            const row = r.rows[i];
            if (row) { L['l' + i].set(row[0]); L['v' + i].set(row[1] || '--'); }
            this.show(L['l' + i], !!row); this.show(L['v' + i], !!row);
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

module.exports = { RightSide, clean, notePixels, barPixels, barStep, carPixels, clock, fit, ART, TITLE, TEXT_W, BAR, P, SHADE };
