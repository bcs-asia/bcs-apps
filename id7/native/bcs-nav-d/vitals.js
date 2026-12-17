/*
 * BCS NAV 1.4.0: full size's speed (left) and driving mode and gear (right), where the cluster draws its own side
 * displays: the cluster takes them off while our full-size map is on the panel (bcs-nav-render README "the panel"),
 * so they are drawn here, over the map, as Cockpit+ draws its own. The values come from the app (vitals.js there:
 * Vehicle2's speed, VehicleInformation's gear, FES's driving mode, Cockpit+'s decoding), every 2 s at least.
 *
 * Light: one font atlas (vitals_font.json: Inter Display SemiBold, 26 glyphs, sent once), four text layers laid
 * out by bcs-nav-render (a speed change sends its 1-3 characters), two backdrops and two lines (1x1 images
 * stretched). Places measured from the car's photos (2026-12-16/17), panel pixels.
 */
'use strict';

const fs = require('fs');
const path = require('path');
const { Font, Text } = require('./vendor/cluster_render_text.js');

const FRESH_MS = 5000;
const Z = 26;   // over the full-size map and its card (20)
const PLACES = {
    left: { back: { x: 300, y: 286, w: 380, h: 120 }, line: { x: 330, y: 392, w: 320, h: 3 },
        speed: { x: 300, y: 300, w: 250, h: 80 }, unit: { x: 558, y: 340, w: 110, h: 34 } },
    right: { back: { x: 1240, y: 286, w: 400, h: 120 }, line: { x: 1270, y: 392, w: 340, h: 3 },
        mode: { x: 1270, y: 340, w: 240, h: 34 }, gear: { x: 1490, y: 300, w: 130, h: 80 } },
};
const WHITE = [1, 1, 1, 1], GREY = [0.78, 0.8, 0.84, 1];

function loadFont(file) {
    const d = JSON.parse(fs.readFileSync(file || path.join(__dirname, 'vitals_font.json'), 'utf8'));
    return new Font(d.line, d.glyphs.map((g) => ({ code: g.code, w: g.w, h: g.h, left: g.left, top: g.top, advance: g.advance,
        pixels: Buffer.from(g.px || '', 'base64') })));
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

    /* a value from the app: { kmh, gear, mode } */
    take(m, now) {
        this.v = { kmh: typeof m.kmh === 'number' && m.kmh >= 0 && m.kmh < 400 ? Math.round(m.kmh) : null,
            gear: typeof m.gear === 'string' ? m.gear.slice(0, 3) : '', mode: typeof m.mode === 'string' ? m.mode.slice(0, 10) : '' };
        this.at = now;
    }

    fresh(now) { return !!this.v && this.v.kmh !== null && now - this.at <= FRESH_MS; }

    make() {
        if (!this.font) this.font = loadFont();
        this.fontRef = this.font.asset(this.cr, 'panel');
        if (!this.fontRef) return false;
        const solid = (r, rgba) => {
            const ref = this.cr.image({ target: 'panel', klass: 'overlay', z: Z - 1, x: r.x, y: r.y, w: r.w, h: r.h, iw: 1, ih: 1, sampling: 'nearest', visible: 0 });
            if (ref) this.cr.pixels(ref, null, Buffer.from(rgba));
            return ref;
        };
        const text = (r, align, color) => new Text(this.cr, this.font, this.fontRef,
            { target: 'panel', klass: 'overlay', z: Z, x: r.x, y: r.y, w: r.w, h: r.h, align: align, color: color, maxGlyphs: 12, visible: 0 });
        const L = PLACES.left, R = PLACES.right;
        this.layers = {
            backL: solid(L.back, [0, 0, 0, 110]), backR: solid(R.back, [0, 0, 0, 110]),
            lineL: solid(L.line, [200, 204, 214, 255]), lineR: solid(R.line, [200, 204, 214, 255]),
            speed: text(L.speed, 'right', WHITE), unit: text(L.unit, 'left', GREY),
            mode: text(R.mode, 'left', GREY), gear: text(R.gear, 'right', WHITE),
        };
        this.layers.unit.set('km/h');
        this.log('vitals: drawn over full size (speed, driving mode, gear)');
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
            const right = !!(v.mode || v.gear);
            this.vis(['backL', 'lineL', 'speed', 'unit'], true);
            this.vis(['backR', 'lineR'], right);
            this.vis(['mode'], !!v.mode);
            this.vis(['gear'], !!v.gear);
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
