/*
 * BCS NAV: full size's speed (left) and on-board computer page (right). The cluster stops drawing its own there while
 * our full-size map is on the panel (slot 0x203: it takes the stock widget, slot 0x200, off; windows through the map
 * showed black on the car, 1.1.0 and 1.2.1), so they are drawn here, over the map, as the cluster draws them.
 * The values come from the app (Vehicle2's speed; bc.js there: the page's label and value), every 2 s at least.
 *
 * 1.6.0: drawn after BMW's own, measured from the car's photo (2026-12-17, where BMW's speed showed under 1.5.0's):
 * the speed in squared digits 54 px high, its small grey unit on the same base line, the thin line under them in two
 * parts; the right side its mirror image with the on-board computer page. The driving mode and gear are gone: the
 * cluster keeps its own in the bottom bar, under a full-size map too. Only over a map that is live on the panel
 * (clusterd.js vitalsWanted): with the map off, or in normal size, nothing of ours is on the panel.
 *
 * Light: two small atlases sent once, four text layers (a change sends its few characters), two lines, two shades.
 */
'use strict';

const fs = require('fs');
const path = require('path');
const { Font, Text } = require('./vendor/cluster_render_text.js');

const FRESH_MS = 5000;
const Z = 26;   // over the full-size map and its card (20)
// panel pixels; the right side mirrored about x 960
const PLACES = {
    left: { back: { x: 290, y: 270, w: 470, h: 200 }, line: { x: 372, y: 409, w: 321, h: 4 },
        speed: { x: 330, y: 342, w: 213, h: 56 }, unit: { x: 558, y: 372, w: 110, h: 26 } },
    right: { back: { x: 1160, y: 270, w: 470, h: 200 }, line: { x: 1227, y: 409, w: 321, h: 4 },
        bcLabel: { x: 1262, y: 322, w: 290, h: 26 }, bcValue: { x: 1262, y: 357, w: 290, h: 46 } },
};
const WHITE = [0.97, 0.96, 0.98, 1], GREY = [0.66, 0.66, 0.69, 1];
const LINE = [205, 198, 204, 255];
const LINE_GAP = [237, 245];   // the line's break, px from its outer end
const SHADE = 130;   // the shade's darkest, of 255: the map shows through, the text reads in daylight

/* a 32x16 RGBA vignette, black, darkest in the middle and gone at the edges (stretched bilinear) */
function vignette() {
    const W = 32, H = 16, px = Buffer.alloc(W * H * 4);
    for (let y = 0; y < H; y++)
        for (let x = 0; x < W; x++) {
            const dx = (x + 0.5) / W * 2 - 1, dy = (y + 0.5) / H * 2 - 1;
            const r = Math.min(1, Math.sqrt(dx * dx + dy * dy));
            px[(y * W + x) * 4 + 3] = Math.round(SHADE * (1 - r * r) * (1 - r * r));
        }
    return { w: W, h: H, px: px };
}

/* the line's pixels, one to one: its break and its soft top and bottom rows; mirrored: the right side's */
function linePixels(w, h, mirrored) {
    const px = Buffer.alloc(w * h * 4);
    for (let y = 0; y < h; y++)
        for (let x = 0; x < w; x++) {
            const u = mirrored ? w - 1 - x : x, i = (y * w + x) * 4;
            if (u >= LINE_GAP[0] && u < LINE_GAP[1]) continue;
            px[i] = LINE[0]; px[i + 1] = LINE[1]; px[i + 2] = LINE[2];
            px[i + 3] = y === 0 || y === h - 1 ? 130 : 255;
        }
    return px;
}

function loadFonts(file) {
    const d = JSON.parse(fs.readFileSync(file || path.join(__dirname, 'vitals_font.json'), 'utf8'));
    const font = (f) => new Font(f.line, f.glyphs.map((g) => ({ code: g.code, w: g.w, h: g.h, left: g.left, top: g.top, advance: g.advance,
        pixels: Buffer.from(g.px || '', 'base64') })), null, f.sdf || 0);
    return { text: font(d.text), digits: font(d.digits) };
}

class Vitals {
    constructor(cr, log) {
        this.cr = cr;
        this.log = log || (() => {});
        this.fonts = null;
        this.layers = null;   // made on the first show
        this.shown = false;
        this.v = null;
        this.at = 0;
    }

    /* a value from the app: { kmh, bc: { label, value } | null } */
    take(m, now) {
        const str = (x, n) => typeof x === 'string' ? x.slice(0, n) : '';
        const bc = m.bc && typeof m.bc === 'object' && str(m.bc.value, 24) ? { label: str(m.bc.label, 24), value: str(m.bc.value, 24) } : null;
        this.v = { kmh: typeof m.kmh === 'number' && m.kmh >= 0 && m.kmh < 400 ? Math.round(m.kmh) : null, bc: bc };
        this.at = now;
    }

    fresh(now) { return !!this.v && this.v.kmh !== null && now - this.at <= FRESH_MS; }

    make() {
        if (!this.fonts) this.fonts = loadFonts();
        const F = this.fonts, textRef = F.text.asset(this.cr, 'panel'), digitsRef = F.digits.asset(this.cr, 'panel');
        if (!textRef || !digitsRef) return false;
        const vg = vignette();
        const image = (r, z, iw, ih, sampling, px) => {
            const ref = this.cr.image({ target: 'panel', klass: 'overlay', z: z, x: r.x, y: r.y, w: r.w, h: r.h, iw: iw, ih: ih, sampling: sampling, visible: 0 });
            if (ref) this.cr.pixels(ref, null, px);
            return ref;
        };
        const shade = (r) => image(r, Z - 1, vg.w, vg.h, 'bilinear', vg.px);
        const line = (r, mirrored) => image(r, Z, r.w, r.h, 'nearest', linePixels(r.w, r.h, mirrored));
        const text = (r, font, ref, align, color, n) => new Text(this.cr, font, ref,
            { target: 'panel', klass: 'overlay', z: Z, x: r.x, y: r.y, w: r.w, h: r.h, align: align, color: color, maxGlyphs: n, visible: 0 });
        const P = PLACES.left, R = PLACES.right;
        this.layers = {
            backL: shade(P.back), backR: shade(R.back), lineL: line(P.line, false), lineR: line(R.line, true),
            speed: text(P.speed, F.digits, digitsRef, 'right', WHITE, 4), unit: text(P.unit, F.text, textRef, 'left', GREY, 4),
            bcLabel: text(R.bcLabel, F.text, textRef, 'left', GREY, 24), bcValue: text(R.bcValue, F.text, textRef, 'left', WHITE, 24),
        };
        this.layers.unit.set('km/h');
        this.log('vitals: drawn over full size (speed, on-board computer)');
        return true;
    }

    refOf(l) { return typeof l === 'number' ? l : l && l.ref; }

    /* shown (a live full-size map, values fresh) or not; the values drawn */
    draw(want, now) {
        const on = want && this.fresh(now);
        if (on && !this.layers && !this.make()) return;
        if (!this.layers) return;
        if (on) {
            const v = this.v;
            this.layers.speed.set(String(v.kmh));
            if (v.bc) { this.layers.bcLabel.set(v.bc.label); this.layers.bcValue.set(v.bc.value); }
            this.vis(['backL', 'lineL', 'speed', 'unit'], true);
            this.vis(['backR', 'lineR', 'bcValue'], !!v.bc);
            this.vis(['bcLabel'], !!(v.bc && v.bc.label));
        } else if (this.shown) {
            this.vis(Object.keys(this.layers), false);
        }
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

module.exports = { Vitals, PLACES, loadFonts, linePixels, vignette, FRESH_MS };
