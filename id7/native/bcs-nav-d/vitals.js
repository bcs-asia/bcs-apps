/*
 * BCS NAV: full size's speed (left); the right side is rightside.js (1.8.0: media, power, temperatures, tyres). The cluster stops drawing its own there while
 * our full-size map is on the panel (slot 0x203: it takes the stock widget, slot 0x200, off; windows through the map
 * showed black on the car, 1.1.0 and 1.2.1), so they are drawn here, over the map, as the cluster draws them.
 * The values come from the app (Vehicle2's speed; right.js there: the right side's page), every 2 s at least.
 *
 * 1.6.0: drawn after BMW's own, measured from the car's photo (2026-12-17, where BMW's speed showed under 1.5.0's):
 * the speed in squared digits 54 px high, its small grey unit on the same base line, the thin line under them in two
 * parts. The gear is the cluster's own, in its bottom bar. 1.8.13: the driving mode under the line. Only over a map that is live on the panel
 * (clusterd.js vitalsWanted): with the map off, or in normal size, nothing of ours is on the panel.
 *
 * 1.8.21: with the power page at the right, the left is a gauge too: the speed's bar, the right ones' mirror image and a little
 * bigger, beside it the speed, the gear and the driving mode (GAUGE); its top and unit from the app. Not in ACC (the map is there).
 *
 * Light: two small atlases sent once, two text layers (a change sends its few characters), a line, two shades.
 */
'use strict';

const fs = require('fs');
const path = require('path');
const { Font, Text } = require('./vendor/cluster_render_text.js');
const Right = require('./rightside.js');
const G = require('./gauges.js');

const FRESH_MS = 5000;
const Z = 26;   // over the full-size map and its card (20)
// panel pixels
const PLACES = {
    left: { back: { x: 290, y: 270, w: 470, h: 230 }, line: { x: 372, y: 409, w: 321, h: 4 },
        speed: { x: 330, y: 342, w: 213, h: 56 }, unit: { x: 558, y: 372, w: 110, h: 26 },
        mode: { x: 372, y: 424, w: 321, h: 28 } },   // 1.8.13: the driving mode, in the middle under the line
    // 1.8.16: ACC: smaller, left of the map's position arrow, clear of the road ahead
    acc: { back: { x: 180, y: 420, w: 330, h: 150 }, line: { x: 262, y: 512, w: 200, h: 4 },
        speed: { x: 222, y: 460, w: 150, h: 44 }, unit: { x: 382, y: 483, w: 90, h: 21 },
        mode: { x: 252, y: 521, w: 220, h: 22 } },
};
// 1.8.21: the gauge page's left: a column left of the bar, its middle at x 365
const GAUGE = { dark: { x: 190, y: 130, w: 590, h: 470 }, speed: { x: 260, y: 334, w: 210, h: 62 }, unit: { x: 290, y: 398, w: 150, h: 24 },
    line: { x: 265, y: 430, w: 200, h: 4 }, gear: { x: 265, y: 444, w: 200, h: 48 }, mode: { x: 205, y: 506, w: 320, h: 26 } };
const WHITE = [0.97, 0.96, 0.98, 1], GREY = [0.66, 0.66, 0.69, 1];
const MODE = { S: [1, 0.36, 0.3, 1], E: [0.45, 0.75, 1, 1] };   // sport, eco; the others white
const LINE = [205, 198, 204, 255];
const LINE_GAP = [237, 245];   // the line's break, px from its outer end
const BOLD = ' ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789-.\u00b0hpNmlbft';
const SHADE_R = 190;   // 1.8.2: the right side's, darker: the map's own names showed through the words
const SHADE = 130;   // the shade's darkest, of 255: the map shows through, the text reads in daylight

/* a 32x16 RGBA vignette, black, darkest in the middle and gone at the edges (stretched bilinear) */
function vignette(dark) {
    const W = 32, H = 16, px = Buffer.alloc(W * H * 4);
    for (let y = 0; y < H; y++)
        for (let x = 0; x < W; x++) {
            const dx = (x + 0.5) / W * 2 - 1, dy = (y + 0.5) / H * 2 - 1;
            const r = Math.min(1, Math.sqrt(dx * dx + dy * dy));
            px[(y * W + x) * 4 + 3] = Math.round((dark || SHADE) * (1 - r * r) * (dark ? 1 : 1 - r * r));
        }
    return { w: W, h: H, px: px };
}

/* the line's pixels, one to one: its break and its soft top and bottom rows */
function linePixels(w, h) {
    const px = Buffer.alloc(w * h * 4);
    for (let y = 0; y < h; y++)
        for (let x = 0; x < w; x++) {
            const i = (y * w + x) * 4;
            if (x >= LINE_GAP[0] && x < LINE_GAP[1]) continue;
            px[i] = LINE[0]; px[i + 1] = LINE[1]; px[i + 2] = LINE[2];
            px[i + 3] = y === 0 || y === h - 1 ? 130 : 255;
        }
    return px;
}

function loadFonts(file) {
    const d = JSON.parse(fs.readFileSync(file || path.join(__dirname, 'vitals_font.json'), 'utf8'));
    const font = (f) => new Font(f.line, f.glyphs.map((g) => ({ code: g.code, w: g.w, h: g.h, left: g.left, top: g.top, advance: g.advance,
        pixels: Buffer.from(g.px || '', 'base64') })), null, f.sdf || 0);
    // 1.8.2: bold capitals and units: the text's own distance fields, their edge moved out 1.2 px (of 48)
    const grow = (px) => { const b = Buffer.from(px || '', 'base64'); for (let i = 0; i < b.length; i++) b[i] = b[i] ? Math.min(255, b[i] + 19) : 0; return b.toString('base64'); };
    const bold = d.text.glyphs.filter((g) => BOLD.indexOf(String.fromCharCode(g.code)) >= 0).map((g) => Object.assign({}, g, { advance: g.advance + (g.w ? 2 : 0), px: grow(g.px) }));
    // 1.8.8: the squared digits' point and minus (the tyre page): a square and a bar, as distance fields like the rest
    const box = (code, hw, hh, cy, advance) => {
        const m = 8, w = Math.ceil(hw * 2) + m * 2, h = Math.ceil(hh * 2) + m * 2, px = Buffer.alloc(w * h);
        for (let y = 0; y < h; y++)
            for (let x = 0; x < w; x++) {
                const dx = Math.abs(x + 0.5 - w / 2) - hw, dy = Math.abs(y + 0.5 - h / 2) - hh, d = Math.hypot(Math.max(dx, 0), Math.max(dy, 0)) + Math.min(Math.max(dx, dy), 0);
                px[y * w + x] = Math.max(0, Math.min(255, Math.round(127.5 - d / d1 * 127.5)));
            }
        return { code: code, w: w, h: h, left: Math.round((advance - w) / 2), top: Math.round(cy - h / 2), advance: advance, px: px.toString('base64') };
    }, d1 = d.digits.sdf || 1;
    if (!d.digits.glyphs.some((g) => g.code === 46)) d.digits.glyphs.push(box(46, 4.5, 4.5, 45, 19), box(45, 10, 4, 25, 32));
    return { text: font(d.text), digits: font(d.digits), bold: font(Object.assign({}, d.text, { glyphs: bold })) };
}

class Vitals {
    constructor(cr, log, o) {
        this.cr = cr;
        this.onShow = o && o.onShow;
        this.first = '';      // 1.8.34: the page made ahead before any values came (the last drive's)
        this.log = log || (() => {});
        this.fonts = null;
        this.refs = null;     // the fonts' refs on cr
        this.right = new Right.RightSide(cr, () => Object.assign({}, this.fonts, this.refs), o);
        this.layers = null;   // made on the first show
        this.shown = false;
        this.v = null;
        this.at = 0;
        this.madeAt = 0;
        this.loaded = false;  // asked for the panel kept loaded (preload)
        this.holdAt = 0;      // the map held back since, while our own pictures go (others_fps)
        this.timer = null;
        this.lean = false;    // 1.8.32: little room in the renderer: only what shows is kept there
        this.smooth = null;   // how evenly the gauges' pictures went (note)
    }

    /* a value from the app: { kmh (in the unit), unit, max (the gauge's top), gear, mode, right: rightside.js's page | null } */
    take(m, now) {
        const mode = typeof m.mode === 'string' && /^[A-Z ]{1,24}$/.test(m.mode) ? m.mode : '';
        const unit = m.unit === 'mph' ? 'mph' : 'km/h', max = Number.isInteger(m.max) && m.max >= 100 && m.max <= 400 ? m.max : unit === 'mph' ? 200 : 330;
        this.v = { unit: unit, max: max, gear: Right.GEAR_RE.test(m.gear) ? m.gear : '', kmh: typeof m.kmh === 'number' && m.kmh >= 0 && m.kmh < 400 ? Math.round(m.kmh) : null, mode: mode, right: Right.clean(m.right) };
        this.at = now;
    }

    fresh(now) { return !!this.v && now - this.at <= FRESH_MS; }

    /* 1.8.14: full size chosen: everything made and sent ahead, hidden, the panel's scene kept loaded by the cluster but not
     * shown (bcs-nav-render's preload), so the sides stand with the map's first picture. Until 1.8.13 it was made once the
     * map showed, and its 700 KB waited behind the map's own pictures. Not chosen: the scene let go. */
    prepare(on, now) {
        if (on && !this.layers && !this.make()) return;
        if (!this.layers) return;
        if (on) { if (!this.madeAt) this.madeAt = now; if (!this.lean || (this.v && this.v.right)) this.right.prepare(this.v && this.v.right ? this.v.right.page : this.first || 'power'); if (this.right.pages.power) this.gaugeMake(); }
        if (this.cr.preload && this.loaded !== on) { this.loaded = on; this.cr.set(this.layers.lineL, { preload: on ? 1 : 0 }); }
    }

    /* the gauges moved, up to 60 times a second, while one moves and shows */
    pump() {
        if (this.timer) return;
        this.timer = setTimeout(() => {
            this.timer = null;
            const now = Date.now();
            this.note(now);
            if (this.shown && this.together(() => this.frame(now))) this.pump(); else if (this.smooth) this.smooth.last = 0;
        }, 16);
        if (this.timer.unref) this.timer.unref();
    }

    /* every gauge where it is now; true: one still moves */
    frame(now) {
        const a = this.right.frame(now), b = !!this.gauge && this.gaugeOn && this.gauge.bar.step(now), c = this.right.tone.step(now);
        return a || b || c;
    }

    /* 1.8.21: the speed's gauge, hidden, with the power page (made ahead as that is); kept after: five layers */
    gaugeMake() {
        if (this.gauge || !this.layers) return;
        const o = G.SPEED, S = G.WIDE_SHEET, F = this.fonts, R = this.refs, cr = this.cr;
        const mask = cr.asset({ target: 'panel', format: 'r8', w: S.w, h: S.h, sampling: 'bilinear' });
        const ref = cr.effect({ target: 'panel', klass: 'overlay', z: Z, x: o.x, y: o.y0 - o.top, w: o.w, h: o.y1 - o.y0 + o.top + o.bottom, fs: G.SPEED_FS, blend: 'premultiplied', visible: 0 });
        cr.bind(ref, 'u_mask', mask);
        const text = (r, f, color, n) => new Text(cr, F[f], R[f + 'Ref'], { target: 'panel', klass: 'overlay', z: Z, x: r.x, y: r.y, w: r.w, h: r.h, align: 'center', color: color, maxGlyphs: n, visible: 0 });
        const dark = cr.image({ target: 'panel', klass: 'overlay', z: Z - 1, x: GAUGE.dark.x, y: GAUGE.dark.y, w: GAUGE.dark.w, h: GAUGE.dark.h, iw: 32, ih: 16, sampling: 'bilinear', visible: 0 });
        cr.pixels(dark, null, Right.shade(225));
        Object.assign(this.layers, { gDark: dark, gBar: ref, gSpeed: text(GAUGE.speed, 'digits', WHITE, 4), gUnit: text(GAUGE.unit, 'text', GREY, 4), gGear: text(GAUGE.gear, 'digits', WHITE, 3) });
        this.gauge = { bar: new G.Bar(cr, ref), mask: mask, max: 0 };
        this.right.tone.add(ref);
        cr.uniform(ref, 'u_at', [0, 0]);
        this.gaugeScale(this.v ? this.v.max : 330);
    }

    /* its top: another scale, its words drawn again */
    gaugeScale(max) {
        if (this.gauge.max === max) return;
        const q = G.speedSteps(max), ref = this.layers.gBar;
        this.gauge.max = max;
        this.cr.pixels(this.gauge.mask, null, G.speedMask(this.fonts, 'Speed', q.n, q.label));
        this.cr.uniform(ref, 'u_n', [q.n]);
        this.gauge.bar = new G.Bar(this.cr, ref);   // (at the new place at once)
    }

    gaugeDraw(v, now) {
        this.gaugeScale(v.max);
        const at = Math.max(0, Math.min(1, (v.kmh || 0) / v.max));
        this.gauge.bar.show(at, at, now);
        this.layers.gSpeed.set(v.kmh === null ? '--' : String(v.kmh));
        this.layers.gUnit.set(v.unit);
        this.layers.gGear.set(v.gear || '--');
    }

    /* 1.8.17: what fn sends goes as one: the gauges of one picture reach the cluster together, in one update, not one each */
    together(fn) {
        const s = this.cr.sock, on = s && s.cork && s.uncork;
        if (on) s.cork();
        try { return fn(); } finally { if (on) s.uncork(); }
    }

    /* 1.8.17: into the log (Send logs), at most once a minute and only where a picture came late: how many, how late */
    note(now) {
        const q = this.smooth || (this.smooth = { at: now, last: 0, n: 0, late: 0, worst: 0 }), gap = q.last ? now - q.last : 0;
        q.last = now; q.n++;
        if (gap > 50) { q.late++; q.worst = Math.max(q.worst, gap); }
        if (now - q.at < 60000) return;
        if (q.late) this.log('gauges: ' + q.n + ' pictures, ' + q.late + ' late, the latest by ' + q.worst + ' ms');
        this.smooth = { at: now, last: now, n: 0, late: 0, worst: 0 };
    }

    make() {
        if (!this.fonts) this.fonts = loadFonts();
        const F = this.fonts, textRef = F.text.asset(this.cr, 'panel'), digitsRef = F.digits.asset(this.cr, 'panel'), boldRef = F.bold.asset(this.cr, 'panel');
        if (!textRef || !digitsRef || !boldRef) return false;
        this.refs = { textRef: textRef, digitsRef: digitsRef, boldRef: boldRef };
        const vg = vignette(), vr = vignette(SHADE_R);
        const image = (r, z, iw, ih, sampling, px) => {
            const ref = this.cr.image({ target: 'panel', klass: 'overlay', z: z, x: r.x, y: r.y, w: r.w, h: r.h, iw: iw, ih: ih, sampling: sampling, visible: 0 });
            if (ref) this.cr.pixels(ref, null, px);
            return ref;
        };
        const shade = (r, v) => image(r, Z - 1, v.w, v.h, 'bilinear', v.px);
        const line = (r) => image(r, Z, r.w, r.h, 'nearest', linePixels(r.w, r.h));
        const text = (r, font, ref, align, color, n) => new Text(this.cr, font, ref,
            { target: 'panel', klass: 'overlay', z: Z, x: r.x, y: r.y, w: r.w, h: r.h, align: align, color: color, maxGlyphs: n, visible: 0 });
        const P = PLACES.left;
        this.maker = {      // 1.8.32: not on every page: with little room made only for the page that has them (keep())
            backL: () => shade(P.back, vg), backR: () => shade(Right.SHADE, vr),
            speed: () => text(P.speed, F.digits, digitsRef, 'right', WHITE, 4), unit: () => text(P.unit, F.text, textRef, 'left', GREY, 4),
        };
        this.layers = {};
        if (!this.lean) Object.keys(this.maker).forEach((k) => { this.layers[k] = this.maker[k](); });
        this.layers.lineL = line(P.line);
        this.layers.mode = text(P.mode, F.bold, boldRef, 'center', WHITE, 24);
        if (this.acc) this.placeAll();
        this.log('vitals: drawn over full size (speed, the right side)');
        return true;
    }

    /* 1.8.32: these layers there for this page: made if they are not; not of this page: with little room dropped */
    keep(names, on) {
        names.forEach((n) => {
            if (on && !this.layers[n]) { this.layers[n] = this.maker[n](); if (this.acc) this.placeAll(); }
            else if (!on && this.lean) this.dropLayer(n);
        });
    }

    dropLayer(n) {
        const l = this.layers[n];
        if (l && typeof l.drop === 'function') l.drop(); else if (l) this.cr.drop(l);
        delete this.layers[n]; delete this['_v' + n];
    }

    gaugeDrop() {
        if (!this.gauge) return;
        this.right.tone.drop(this.layers.gBar);
        ['gDark', 'gBar', 'gSpeed', 'gUnit', 'gGear'].forEach((n) => this.dropLayer(n));
        this.cr.drop(this.gauge.mask);
        this.gauge = null;
    }

    setLean(on) { this.lean = this.right.lean = on; }

    /* refused for want of room: true when they are all of the page made ahead: that one is let go, what shows is whole */
    spare(refs) {
        const right = this.right, next = Object.keys(right.pages).filter((p) => p !== right.page);
        if (!this.shown || !right.page || !next.length) return false;
        const of = new Set((right.page !== 'power' && right.masks) || []);
        next.forEach((p) => Object.keys(right.pages[p]).forEach((k) => of.add(this.refOf(right.pages[p][k]))));
        if (!this.gaugeOn && this.gauge) { of.add(this.gauge.mask); ['gDark', 'gBar', 'gSpeed', 'gUnit', 'gGear'].forEach((n) => of.add(this.refOf(this.layers[n]))); }
        if (!refs.every((r) => of.has(r))) return false;
        next.forEach((p) => right.free(p));
        if (!this.gaugeOn) this.gaugeDrop();
        this.setLean(true);
        this.log('vitals: no room for the next page ahead: made when it is chosen');
        return true;
    }

    /* the left side's places: ACC's, or full size's */
    place(acc) {
        if (!!acc === !!this.acc) return;
        this.acc = !!acc;
        if (this.layers) this.placeAll();
    }

    placeAll() {
        const P = this.acc ? PLACES.acc : PLACES.left, at = this.gaugeOn ? { lineL: GAUGE.line, mode: GAUGE.mode } : { backL: P.back, lineL: P.line, speed: P.speed, unit: P.unit, mode: P.mode };
        Object.keys(at).filter((k) => this.refOf(this.layers[k])).forEach((k) => this.cr.set(this.refOf(this.layers[k]), { x: at[k].x, y: at[k].y, w: at[k].w, h: at[k].h }));
    }

    /* 1.8.31: BCS CLUSTER draws the gauges (clusterd.js quiet()): ours not hidden but gone, with their fonts and pictures. All
     * apps share 16 MB in bcs-nav-render; full, it refuses the other app's (seen on the car: its rev ribbon was missing) */
    free() {
        if (this.timer) { clearTimeout(this.timer); this.timer = null; }
        if (!this.layers) return;
        const right = this.right;
        Object.keys(right.pages).forEach((p) => right.free(p));
        this.gaugeDrop();
        Object.keys(this.layers).forEach((k) => this.dropLayer(k));
        [this.refs.textRef, this.refs.digitsRef, this.refs.boldRef].forEach((r) => this.cr.drop(r));
        right.page = '';
        this.layers = null; this.gauge = null; this.gaugeOn = false; this.refs = null;
        this.shown = false; this.madeAt = 0; this.loaded = false; this.holdAt = 0; this.modeShown = ''; this.smooth = null;
        this.log('vitals: gone from the renderer');
    }

    refOf(l) { return typeof l === 'number' ? l : l && l.ref; }

    /* shown (a live full-size map, values fresh) or not; the values drawn */
    draw(want, now) {
        const on = want && this.fresh(now);
        if (on && !this.layers && !this.make()) return;
        if (!this.layers) return;
        if (on) {
            const v = this.v;
            const page = v.right ? v.right.page : '', gauge = page === 'power' && !this.acc;
            this.keep(['backL', 'speed', 'unit'], !gauge); this.keep(['backR'], page === 'tyres');
            if (gauge) this.gaugeMake(); else if (this.lean) this.gaugeDrop();
            if (gauge !== !!this.gaugeOn) { this.gaugeOn = gauge; this.placeAll(); }
            if (gauge) this.gaugeDraw(v, now);
            this.right.tone.to(v.mode, now, page === 'power' && this.shown);
            if (this.layers.unit) this.layers.unit.set(v.unit);
            if (this.layers.speed) this.layers.speed.set(v.kmh === null ? '--' : String(v.kmh));   // (no speed from the car yet: the rest shows all the same)
            this.vis(['lineL'], true);
            this.vis(['backL', 'speed', 'unit'], !gauge);
            if (this.gauge) this.vis(['gDark', 'gBar', 'gSpeed', 'gUnit', 'gGear'], gauge);
            if (v.mode && this.modeShown !== v.mode) { this.modeShown = v.mode; this.layers.mode.set(v.mode); this.layers.mode.color(MODE[v.mode[0]] || WHITE); }
            this.vis(['mode'], !!v.mode);
            this.vis(['backR'], page === 'tyres');   // (the others darken themselves)
            this.together(() => this.right.draw(v.right, now));
            if (this.right.pages.power && (gauge || !this.lean)) this.gaugeMake();   // (the next page: made ahead with it)
            if (this.frame(now)) this.pump();
            // made only now (the map was there first): the map at 15 a second for 2 s, so ours are not kept waiting
            if (!this.madeAt) this.madeAt = now;
            if (!this.shown && now - this.madeAt < 3000 && this.cr.othersFps) { this.holdAt = now; this.cr.set(this.layers.lineL, { others_fps: 15 }); }
            else if (this.holdAt && now - this.holdAt >= 2000) { this.holdAt = 0; this.cr.set(this.layers.lineL, { others_fps: 0 }); }
        } else if (this.shown) {
            this.vis(Object.keys(this.layers), false);
            this.right.draw(null);
        }
        if (on && !this.shown && this.onShow) this.onShow();
        this.shown = on;
    }

    vis(names, on) {
        names.forEach((n) => {
            const ref = this.refOf(this.layers[n]);
            if (!ref) return;
            const key = n + ':' + on;
            if (this['_v' + n] === key) return;
            this['_v' + n] = key;
            this.cr.set(ref, { visible: on ? 1 : 0 });
        });
    }
}

module.exports = { GAUGE, Vitals, PLACES, loadFonts, linePixels, vignette, FRESH_MS };
