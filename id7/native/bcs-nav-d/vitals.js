/*
 * BCS NAV 1.4.0: full size's speed (left) and driving mode and gear (right), where the cluster draws its own side
 * displays: the cluster takes them off while our full-size map is on the panel (bcs-nav-render README "the panel"),
 * so they are drawn here, over the map, as Cockpit+ draws its own. The values come from the app (vitals.js there:
 * Vehicle2's speed, VehicleInformation's gear, FES's driving mode, Cockpit+'s decoding), every 2 s at least.
 *
 * 1.5.0: as the cluster draws them: no boxes or lines, a soft shade behind each side (a 32x16 vignette stretched)
 * and a distance-field font sharp at every size; and the right side follows the BC button: the on-board computer
 * line the app sends (bc.js there: { label, value } of the page the cluster shows: range, average consumption,
 * average speed, ...) under the driving mode and gear.
 *
 * Light: one font atlas (vitals_font.json: Inter Display SemiBold, sent once), six text layers laid out by
 * bcs-nav-render (a change sends its few characters), two shades. Places measured from the car's photos
 * (2026-12-16/17), panel pixels.
 */
'use strict';

const fs = require('fs');
const path = require('path');
const { Font, Text } = require('./vendor/cluster_render_text.js');

const FRESH_MS = 5000;
const Z = 26;   // over the full-size map and its card (20)
const PLACES = {
    left: { back: { x: 250, y: 250, w: 480, h: 200 },
        speed: { x: 300, y: 300, w: 250, h: 80 }, unit: { x: 558, y: 340, w: 110, h: 34 } },
    right: { back: { x: 1200, y: 250, w: 500, h: 270 },
        mode: { x: 1270, y: 340, w: 240, h: 34 }, gear: { x: 1490, y: 300, w: 130, h: 80 },
        bcLabel: { x: 1270, y: 404, w: 350, h: 26 }, bcValue: { x: 1270, y: 432, w: 350, h: 48 } },
};
const WHITE = [1, 1, 1, 1], GREY = [0.74, 0.76, 0.8, 1];
const SHADE = 120;   // the shade's darkest, of 255: the map shows through, the text reads in daylight

/* a 32x16 RGBA vignette, black, darkest in the middle and gone at the edges (stretched bilinear) */
function vignette() {
    const W = 32, H = 16, px = Buffer.alloc(W * H * 4);
    for (let y = 0; y < H; y++)
        for (let x = 0; x < W; x++) {
            const dx = (x + 0.5) / W * 2 - 1, dy = (y + 0.5) / H * 2 - 1;
            const r = Math.min(1, Math.sqrt(dx * dx + dy * dy));
            const a = Math.round(SHADE * (1 - r * r) * (1 - r * r));
            px[(y * W + x) * 4 + 3] = a;
        }
    return { w: W, h: H, px: px };
}

function loadFont(file) {
    const d = JSON.parse(fs.readFileSync(file || path.join(__dirname, 'vitals_font.json'), 'utf8'));
    return new Font(d.line, d.glyphs.map((g) => ({ code: g.code, w: g.w, h: g.h, left: g.left, top: g.top, advance: g.advance,
        pixels: Buffer.from(g.px || '', 'base64') })), null, d.sdf || 0);
}

class Vitals {
    constructor(cr, log) {
        this.cr = cr;
        this.log = log || (() => {});
        this.font = null;
        this.fontRef = 0;
        this.layers = null;   // made on the first show
        this.shown = false;
        this.v = null;
        this.at = 0;
    }

    /* a value from the app: { kmh, gear, mode, bc: { label, value } | null } */
    take(m, now) {
        const str = (x, n) => typeof x === 'string' ? x.slice(0, n) : '';
        const bc = m.bc && typeof m.bc === 'object' && str(m.bc.value, 24) ? { label: str(m.bc.label, 24), value: str(m.bc.value, 24) } : null;
        this.v = { kmh: typeof m.kmh === 'number' && m.kmh >= 0 && m.kmh < 400 ? Math.round(m.kmh) : null,
            gear: str(m.gear, 3), mode: str(m.mode, 10), bc: bc };
        this.at = now;
    }

    fresh(now) { return !!this.v && this.v.kmh !== null && now - this.at <= FRESH_MS; }

    make() {
        if (!this.font) this.font = loadFont();
        this.fontRef = this.font.asset(this.cr, 'panel');
        if (!this.fontRef) return false;
        const vg = vignette();
        const shade = (r) => {
            const ref = this.cr.image({ target: 'panel', klass: 'overlay', z: Z - 1, x: r.x, y: r.y, w: r.w, h: r.h, iw: vg.w, ih: vg.h, sampling: 'bilinear', visible: 0 });
            if (ref) this.cr.pixels(ref, null, vg.px);
            return ref;
        };
        const text = (r, align, color, n) => new Text(this.cr, this.font, this.fontRef,
            { target: 'panel', klass: 'overlay', z: Z, x: r.x, y: r.y, w: r.w, h: r.h, align: align, color: color, maxGlyphs: n || 12, visible: 0 });
        const L = PLACES.left, R = PLACES.right;
        this.layers = {
            backL: shade(L.back), backR: shade(R.back),
            speed: text(L.speed, 'right', WHITE), unit: text(L.unit, 'left', GREY),
            mode: text(R.mode, 'left', GREY), gear: text(R.gear, 'right', WHITE),
            bcLabel: text(R.bcLabel, 'left', GREY, 24), bcValue: text(R.bcValue, 'left', WHITE, 24),
        };
        this.layers.unit.set('km/h');
        this.log('vitals: drawn over full size (speed, driving mode, gear, on-board computer)');
        return true;
    }

    refOf(l) { return typeof l === 'number' ? l : l && l.ref; }

    /* shown (full size with the map, the setting on, values fresh) or not; the values drawn */
    draw(want, now) {
        const on = want && this.fresh(now);
        if (on && !this.layers && !this.make()) return;
        if (!this.layers) return;
        if (on) {
            const v = this.v;
            this.layers.speed.set(String(v.kmh));
            if (v.mode) this.layers.mode.set(v.mode);
            if (v.gear) this.layers.gear.set(v.gear);
            if (v.bc) { this.layers.bcLabel.set(v.bc.label); this.layers.bcValue.set(v.bc.value); }
            this.vis(['backL', 'speed', 'unit'], true);
            this.vis(['backR'], !!(v.mode || v.gear || v.bc));
            this.vis(['mode'], !!v.mode);
            this.vis(['gear'], !!v.gear);
            this.vis(['bcLabel'], !!(v.bc && v.bc.label));
            this.vis(['bcValue'], !!v.bc);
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

module.exports = { Vitals, PLACES, loadFont, FRESH_MS };
