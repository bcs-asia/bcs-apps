// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 BCS Automotive Solutions
'use strict';
/*
 * BCS Cluster on the instrument cluster: its theme, drawn through bcs-nav-render (PROTOCOL.md) on its panel target.
 *
 * Everything is made and loaded before anything is seen:
 *   preparing   fonts, shaders and layers made hidden; the cluster loads the scene without showing it ("preload")
 *   ready       loaded; nothing of ours on the cluster
 *               (wanted already when it is made, as after START: both are left out. The renderer asks the display for something once a second
 *               at most, so loading first and showing then cost a second; now it is loaded and shown with one request)
 *   arming      the layers on, but clear (u_rev 0): BMW's own cluster is still what is seen, until every layer says shown
 *   start       the M start animation (start.js), once after the car wakes, only standing in P: o.start says when
 *   intro       only now the gauges' own start, moved from here (glide.js)
 *   shown
 *   closing     the same backwards, then hidden, still loaded for the next time; or the theme's shutdown animation (stop.js, _shut), when stopped or
 *               switched off standing
 *
 * BMW's own cluster comes back by itself when something goes wrong:
 *   - the speed not read any more: hide(true), at once (main.js);
 *   - this app gone: the renderer drops its layers with the connection;
 *   - this app stuck: the dead man's value. u_live, which every layer follows, is an animation that ends at 0 after
 *     HOLD_MS, started again every PULSE_MS: with nobody to start it, the cluster itself fades ours out.
 * What moves (the start, the revs, the G-force, a page changing) is set from here, 60 times a second at most: glide.js says why.
 * The ground is "exclusive": what other apps draw on the panel (BCS NAV's full size) waits under it and comes back.
 */
const EventEmitter = require('events');
const { ClusterRender } = require('./cluster_render_client');
const { Font } = require('./cluster_render_text');
const zlib = require('zlib');
const T = require('./themes');
const S = require('./shaders');
/* how each theme is drawn: { build, draw, place, left(o) or HEX, FIT, FONTS } (themes.js ORDER); read when it is first shown */
const SKIN = { msport: () => require('./msport'), mroad: () => require('./mroad'), black_unit_01: () => require('./black_unit_01'), pocket_racer: () => require('./pocket'), anya: () => require('./anya'), id7_m: () => require('./id7_m') };
const { Glide } = require('./glide');
const START = require('./start'), STOP = require('./stop');

const Z = 40;                                  // over BCS NAV's full size (its highest is 27)
const HOLD_MS = 4500, GONE_MS = 4900, PULSE_MS = 1500;
const INTRO_MS = 1000, OPEN_MS = 520, INTRO_MOVING_MS = 450, OUTRO_MS = 300,   // the start animation parked, and short while driving (BMW's speed is covered)
    SETTLE_MS = 300, PAGE_OUT = 130, PAGE_IN = 240, ART_OUT = 160, ART_IN = 420;
const COLD_MS = 550;                           // the first time on a connection: the cluster still makes our shaders ready then, and showed nothing of the start
const FULL_TRIES = 3, FULL_MS = 1200;          // the renderer's memory full (BCS NAV's gauges still in it): made again so often, so long after; its layers all used: once
const BUILT_MS = 140;                          // what the renderer refuses is known by then
const HUD_LATE_MS = 700;                       // the HUD gets its shaders ready in the same moment (o.hudReady), waited for no longer than this
const START_LATE_MS = 6000;                    // the same before a start animation: it plays only when everything of ours is ready
const ARM_LATE_MS = 3000;                      // the panel is up but a layer still is not: start without it
const MAP_IN = 0.75, MAP_MOVE_MS = 450;        // when the phone's map is asked into our left side; how long its place stays covered
const PAGES = ['nav', 'media', 'g'];               // (and those of model.js pagesFor)
const PAGE_NAME = { nav: 'BCS NAV', media: 'MUSIC', g: 'G-FORCE', trip: 'TRIP COMPUTER', power: 'POWER', temps: 'TEMPERATURES', tyres: 'TYRES', empty: 'EMPTY' };
const WARM_MS = 700;                           // the shutdown animation's shader is made ready so long after the theme shows
const REST_MS = 1500, REST_EACH_MS = 150, WAITS = ['media', 'nav', 'tyres'];      // the pictures of the pages that are not up: from when on, how far apart
const FLASH_MS = 90;                           // the shift lights past the shift point: so long on, so long off
const WHITE = [0.97, 0.98, 1, 1];
const ART = { w: 512, h: 286, y: 113 }, CARD = { w: 360, h: 56, maxH: 160, etaH: 30 }, TITLE = { w: 360, h: 56 };
const SIZES = [4, 12, 40];                     // glyphs a line of writing holds: a shader each
/* The renderer lets the cluster make 16 new shaders at once, then one every 125 ms (its watchdog: bcs-nav-render.conf shader_burst). Up to 1.6.5
 * the first page and the HUD had 22, and the start waited most of a second for the last of them. So: no more than FIRST for both */
const FIRST = 16;
const MAP = { w: 1088, h: 480 };

const r3 = (v) => Math.round(v * 1000) / 1000;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

/* a font is unpacked the first time it is asked for: the album page alone needs the third */
const FONTS = {}, FONT_FILE = { msnum: './fonts_msport', mstext: './fonts_msport', mrnum: './fonts_mroad', label: './fonts_data', text: './fonts_data', bunum: './fonts_black', pkgear: './fonts_pocket', pkfoot: './fonts_pocket', idbig: './fonts_id7m', idnum: './fonts_id7m', idtext: './fonts_id7m' };
function fontOf(d) {
    const px = zlib.inflateSync(Buffer.from(d.px, 'base64'));
    let at = 0;
    return new Font(d.line, d.glyphs.map((g) => { const n = g[1] * g[2], o = { code: g[0], w: g[1], h: g[2], left: g[3], top: g[4], advance: g[5], pixels: px.slice(at, at + n) }; at += n; return o; }), null, d.sdf);
}
Object.keys(FONT_FILE).forEach((k) => {
    let made = null;
    Object.defineProperty(FONTS, k, { enumerable: true, get: () => made || (made = fontOf(require(FONT_FILE[k])[k])) });
});
const fonts = () => FONTS;
/* text cut to w px with "..." */
function fit(font, text, h, w) {
    if (font.measure(text, h).width <= w) return text;
    const c = Array.from(text);
    while (c.length && font.measure(c.join('').replace(/\s+$/, '') + '...', h).width > w) c.pop();
    return c.join('').replace(/\s+$/, '') + '...';
}
function clock(sec) {
    const s = Math.max(0, Math.floor(sec)), h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60, two = (n) => (n < 10 ? '0' : '') + n;
    return h ? h + ':' + two(m) + ':' + two(s % 60) : m + ':' + two(s % 60);
}
/* text laid out for shaders.js LABEL: [left, top, x * 256 + w, y * 256 + h] a glyph, n of them; those past n are left out; down: px lower;
 * fine: glyphs between two pixels too, and so far to the right (M Road, whose writing stands where its picture has it) */
function layOut(font, text, w, h, align, n, down, fine) {
    const s = h / font.lineHeight, space = font.glyphs.get(32), out = [], at = fine === undefined ? (v) => Math.floor(v + 0.5) : (v) => Math.round(v * 100) / 100;
    let pen = 0;
    for (const ch of String(text)) {
        const g = font.glyphs.get(ch.codePointAt(0));
        if (g && g.w && g.h && out.length < n * 4) out.push(at(pen + g.left * s), at(g.top * s), g.x * 256 + g.w, g.y * 256 + g.h);
        pen += (g || space || { advance: 0 }).advance * s;
    }
    const shift = (align === 'right' ? at(w - pen) : align === 'center' ? at((w - pen) / 2) : 0) + (fine || 0);
    for (let i = 0; i < out.length; i += 4) { out[i] += shift; out[i + 1] += down || 0; }
    while (out.length < n * 4) out.push(0);
    return out;
}
/* writing that never changes: every line of one size in one layer, drawn into the ground's canvas. items: [x, y (its
 * middle), text, align] in the panel's pixels. Returns { r: its rect, g: its glyphs } */
function linesOf(font, size, items) {
    const g = [], sizes = items.map((q) => Math.ceil(font.measure(q[2], size).width));
    const left = items.map((q, i) => q[0] - (q[3] === 'left' ? 0 : q[3] === 'right' ? sizes[i] : sizes[i] / 2));
    const x0 = Math.floor((Math.min.apply(null, left) - 8) / 5) * 5, y0 = Math.floor((Math.min.apply(null, items.map((q) => q[1])) - size) / 5) * 5;
    const x1 = Math.ceil((Math.max.apply(null, left.map((x, i) => x + sizes[i])) + 8) / 5) * 5, y1 = Math.ceil((Math.max.apply(null, items.map((q) => q[1])) + size) / 5) * 5;
    items.forEach((q, i) => {
        const l = layOut(font, q[2], sizes[i], size, 'left', q[2].length);
        for (let k = 0; k < l.length; k += 4) if (l[k + 2]) g.push(l[k] + Math.round(left[i]) - x0, l[k + 1] + Math.round(q[1] - size / 2) - y0, l[k + 2], l[k + 3]);
    });
    return { r: { x: x0, y: y0, w: x1 - x0, h: y1 - y0 }, g: g };
}
/* the map's part that fills a rect: its full height, round its middle, where the phone keeps the car's arrow */
function mapPart(r, targets) {
    const m = /(?:^|,)map:(\d+)x(\d+)/.exec(String(targets || '')), W = m ? Number(m[1]) : MAP.w, H = m ? Number(m[2]) : MAP.h;
    const w = Math.min(W, Math.max(64, Math.floor(H * r.w / r.h / 4) * 4));
    return { src_x: Math.round((W - w) / 4) * 2, src_y: 0, src_w: w, src_h: H };
}

class ClusterScene extends EventEmitter {
    /* o: start (is the M start animation due? left out: never made), end (the shutdown animation made too), bottom (where the ground ends), theme, redline (rpm), shift (rpm), page, pages, socket, log */
    constructor(o) {
        super();
        this.o = o;
        this.log = o.log || { info() {}, warn() {} };
        this.skin = (SKIN[o.theme] || SKIN[T.ORDER[0]])();
        this.start = this.skin.START || START;       // (a theme's own start animation in place of the M one)
        this.left = this.skin.left ? this.skin.left(o) : this.skin.fit(this.skin.HEX);      // where the phone's map goes
        this.pages = o.pages && o.pages.length ? o.pages : PAGES;
        if (this.skin.PAGES) { const l = this.skin.PAGES.filter((p) => this.pages.indexOf(p) >= 0); this.pages = l.length ? l : this.skin.PAGES.slice(0, 1); }        // (a theme that shows only some of them, in its own order)
        this.page = this.pages.indexOf(o.page) >= 0 ? o.page : this.pages[0];
        this.max = T.revMax(o.redline);
        this.state = 'off';
        this.want = false;
        this.why = '';
        this.fullTries = 0;
        this.d = null;             // the car's values as last given
        this.media = null; this.nav = null;
        Object.assign(this, { ART: ART, CARD: CARD, TITLE: TITLE });
        this.timers = new Set();
        this._open();
    }

    /* ---------- the connection ---------- */
    _open() {
        this.built = false; clearInterval(this.charTimer); this.char = null; if (this.ride) this.ride.stop(); this.ride = null;
        this.artUp = this.artAway = false; this.quietTo = 0; this.rowsFor = this.lvTo = undefined;
        this.pumpFar = false; this.artId = this.picKey = this.cardId = this.etaId = undefined;    // (a new connection has none of the pictures)
        this.hosted = '';
        this.layerState = new Map();
        this.panel = '';
        this.loaded = false;
        this.full = 0;             // how often to try again
        this._set('connecting');
        const cr = new ClusterRender('bcs_cluster_theme', this.o.socket);
        this.cr = cr;
        const mine = (fn) => (...a) => { if (this.cr === cr) fn(...a); };
        cr.on('ready', mine(() => {
            if (!cr.canvases || !cr.values || !cr.hostLayers) { this._set('old'); return; }
            if (!this.built) this._build();
        }));
        // the renderer gone: all made again, clean, once it is back
        cr.on('disconnected', mine(() => { if (this.built) { this._clear(); cr.close(); this.after(500, () => this._open()); } }));
        cr.on('layer', mine((ref, state, reason) => {
            this.layerState.set(ref, state);
            if (state === 'error') { if (this.missing) this.missing[this._nameOf(ref)] = reason; this.log.warn('cluster layer ' + this._nameOf(ref) + ': ' + reason); }
            this._step();
        }));
        cr.on('target', mine((t, state, holder, reason) => {
            if (t !== 'panel') return;
            if (state !== this.panel) this.log.info('panel ' + state + (reason ? ' (' + reason + ')' : ''));
            this.panel = state;
            if (state === 'loaded' || state === 'shown') this.loaded = true;
            if (this.ride) this.ride.poke();
            this._step();
        }));
        cr.on('refused', mine((op, ref, reason) => { if (op === 'layer') this.layerState.set(ref, 'error'); if (/memory is full/.test(String(reason))) this.full = FULL_TRIES; else if (/too many layers/.test(String(reason))) this.full = this.full || 1; if (this.missing && (op === 'layer' || op === 'canvas' || op === 'asset' || op === 'bind' || op === 'part' || op === 'mesh')) this.missing[this._nameOf(ref)] = reason; this.refusals = (this.refusals || 0) + 1; if (this.refusals < 40) this.log.warn('renderer refused ' + op + ' ' + this._nameOf(ref) + ': ' + reason); }));
        cr.on('quarantine', mine((why) => { this.why = why; if (why) this._set('quarantine'); }));
        cr.on('hosting', mine((t, ev) => { if (t === 'map') { this.hostState = ev.state || ''; } }));
        cr.connect();
    }

    _nameOf(ref) { const k = this.L && Object.keys(this.L).find((n) => this.L[n].ref === ref); return k || String(ref); }

    _set(s) { if (s === this.state) return; this.state = s; this.emit('state', s); }

    after(ms, fn) { const t = setTimeout(() => { this.timers.delete(t); try { fn(); } catch (e) { this.log.warn('cluster: ' + (e && e.stack || e)); } }, ms); this.timers.add(t); return t; }

    _clear() { this.timers.forEach((t) => clearTimeout(t)); this.timers.clear(); clearInterval(this.pulser); this.pulser = null; clearInterval(this.flasher); this.flasher = null; if (this.glide) this.glide.stop(); if (this.ride) this.ride.stop(); }

    close() { this._clear(); clearInterval(this.charTimer); const cr = this.cr; this.cr = null; if (cr) cr.close(); this.state = 'off'; this.removeAllListeners(); }

    /* ---------- everything made, hidden ---------- */
    _build() {
        const cr = this.cr, F = this.skin.fonts ? this.skin.fonts(this) : fonts();
        this.L = {};               // name -> { ref, page }, a line of writing: font, r, align, n too
        this.built = true;
        this.builtAt = Date.now();
        this.said = {};            // what was last sent, by name
        this.shifting = false;
        this.waiting = [];         // pictures a page needs, sent when it is first up: [page, asset, make]
        this.missing = {};         // what the renderer would not draw, and why
        const fr = {};
        (this.skin.FONTS || ['msnum', 'mstext', 'text']).forEach((k) => {
            fr[k] = cr.asset({ target: 'panel', format: 'r8', w: F[k].w, h: F[k].h, sampling: 'bilinear' });
            // (the big font is for the music's title alone)
            if (k === 'text') this.later('media', fr[k], () => F[k].pixels); else cr.pixels(fr[k], null, F[k].pixels);
        });
        const val = (v, type) => ({ ref: cr.value({ target: 'panel', type: type || 'float', v: v }), anim: 0 });
        this.V = { live: val(1), rev: val(0), rpm: val(0), page: val(1), g: val([0, 0, 0], 'vec3'), none: val(1), flash: val(1), start: val(0), end: val(0), art: val(0), lv: val([0, 0, 0], 'vec3') };
        if (this.skin.speedPart) this.V.spd = val(0);         // (a theme with the speed on a scale)
        (this.skin.VALUES || []).forEach((k) => { this.V[k] = val(0); });        // (what a theme moves by itself)
        if (this.skin.calm) { this.V.chr = val(0); this.V.pulse = val([0, 0, 0], 'vec3'); this.V.move = val([0, 0, 0], 'vec3'); this.V.ease = val(0); this.V.jump = val([0, 0, 0, 0], 'vec4'); }        // (a figure there before the gauges, only while it is certain that the car stands in P: breath, glow, energy; how she moves)
        const V = this.V;
        this.glide = new Glide(cr);
        const link = (ref, names) => names.forEach((n) => cr.link(ref, n === 'none' ? 'u_none' : 'u_' + n, V[n].ref));
        // (M Sport is drawn in its picture's pixels and stands a little smaller on the panel)
        const place = this.skin.place;
        const fx = (name, r, z, fs, uniforms, links, page, fps) => {
            // (nothing of the gauges shows before their own start: they cost nothing under the M start animation)
            if (name !== 'ground' && name !== 'start' && name !== 'end' && fs.indexOf('if (u_rev <= 0.0)') < 0) fs = fs.replace(/void main\(\) *\{/, 'void main() {\n    if (u_rev <= 0.0) { gl_FragColor = vec4(0.0); return; }');
            const q = name === 'start' || name === 'end' || name === 'car' || /^ty_/.test(name) ? Object.assign({ u: [r.x, r.y, r.w, r.h] }, r) : place(name, r);        // (start.js, stop.js, car.js and tyres.js are drawn in the panel's own)
            const ref = cr.effect({ target: 'panel', klass: 'overlay', z: Z + z, x: q.x, y: q.y, w: q.w, h: q.h, fs: fs, blend: 'premultiplied', visible: 0, time_fps: fps });
            cr.uniform(ref, 'u_rect', q.u);
            Object.keys(uniforms || {}).forEach((k) => cr.uniform(ref, k, [].concat(uniforms[k])));
            link(ref, ['live', 'rev'].concat(links || []));
            this.L[name] = { ref: ref, page: page || '', at: [q.x, q.y, q.w, q.h], rect: q.u };
            return ref;
        };
        const text = (name, font, r, color, align, o) => {
            o = o || {};
            const f = F[font], size = o.size || Math.round(r[3]), n = SIZES.find((x) => x >= (o.n || 12)) || SIZES[SIZES.length - 1];
            const ref = fx(name, { x: Math.round(r[0]), y: Math.round(r[1]), w: Math.round(r[2]), h: Math.round(r[3]) }, o.z || 6, S.LABEL(n, !!o.figure, o.grow, o.near, o.slant ? (o.own ? 'glyph' : 'line') : ''),
                { u_size: [f.w, f.h], u_s: size / f.lineHeight, u_k: 2 * f.sdf * size / f.lineHeight * (/^ty_/.test(name) ? 1 : this.skin.scaleOf ? this.skin.scaleOf(name) : this.skin.FIT.k) * (this.skin.SOFT || 1), u_at: o.at === undefined ? 0.7 : o.at, u_color: color },
                (o.page || o.paged ? ['page'] : []).concat(o.figure && !o.near ? ['rpm'] : []), o.page);
            // wide: the writing that much wider than its font (the shader's own pixels, the layer keeps its place)
            if (o.wide) { r = [r[0], r[1], r[2] / o.wide, r[3]]; cr.uniform(ref, 'u_rect', [r[0], r[1], r3(r[2]), r[3]]); }
            this.L[name].geo = { at: this.L[name].at, rect: o.wide ? [r[0], r[1], r3(r[2]), r[3]] : this.L[name].rect, k: 2 * f.sdf * size / f.lineHeight * (/^ty_/.test(name) ? 1 : this.skin.scaleOf ? this.skin.scaleOf(name) : this.skin.FIT.k) * (this.skin.SOFT || 1), color: color };
            if (o.slant) cr.uniform(ref, 'u_slant', [r3(o.slant / (o.wide || 1)), -(o.bold || 0)]);
            if (o.figure) cr.uniform(ref, 'u_own', o.figure);
            if (n === 40) cr.uniform(ref, 'u_warn', [0, 0, 0, 0]);
            if (!o.page && !o.paged) cr.uniform(ref, 'u_page', [1]);
            cr.bind(ref, 'u_atlas', fr[font]);
            Object.assign(this.L[name], { font: f, r: r, size: size, align: align || 'left', n: n, fine: o.fine, down: o.down });
            this._say(name, o.text || '');
        };
        /* several lines of one font, size and colour in one layer (the renderer has 64 an app): parts: name -> [x, y (its middle), align] in the
         * layer's own pixels, x counted before it is made wider; said one by one as if each had its own */
        this.G = {};
        this.group = (name, font, r, color, parts, o) => {
            text(name, font, r, color, 'left', o);
            const g = { layer: name, parts: parts };
            Object.keys(parts).forEach((k) => { this.G[k] = g; });
        };
        this.direct = this.want && !!this.d;
        this.skin.build(this, S, fx, text);
        cr.link(this.L.ground.ref, 'u_start', V.start.ref);
        if (this.char) this._alive();
        if (this.o.start) this.start.build(this, fx, this.skin.AFTER.gone);
        if (this.o.end) STOP.build(this, fx, this.o.theme in STOP.FS ? this.o.theme : T.ORDER[0]);
        this._preparing();
    }
    /* a picture only one page needs. Up to 1.35.0 all of them went over before anything was seen: half of a theme's pictures (1.5 of 3 MB: the album, its writing, the map's cards), for pages that may never
     * be opened. Since 1.36.0 only the page's that is up; the others one by one once the theme has stood for REST_MS (_rest_), or as their page is asked for (page_) */
    later(page, ref, make) { this.waiting.push([page, ref, make]); }
    _sendFor(page, one) {
        if (!this.waiting || !this.waiting.length) return;
        const mine = (q) => WAITS.indexOf(q[0]) < 0 || q[0] === page || (q[0] === 'media' && page === 'nav');       // (the map's words may be in the album's font: ID7 M)
        const now = one ? this.waiting.slice(0, 1) : this.waiting.filter(mine);
        this.waiting = this.waiting.filter((q) => now.indexOf(q) < 0);
        now.forEach((q) => this.cr.pixels(q[1], null, q[2]()));
    }
    _others() { this.after(REST_EACH_MS, () => { if (this.state !== 'shown' || !this.waiting.length) return; if (!this.paging && Date.now() > (this.quietTo || 0)) this._sendFor('', true); this._others(); }); }
    _preparing() {
        this._set('preparing');
        this._sendFor(this.page);
        this._ahead();
        if (this.direct) { this._arm(); return; }
        // where the cluster cannot load ahead (no 'loaded'), go on once the pictures had time to go over
        this.after(3000, () => { this.loaded = true; this._step(); });
        this._step();
    }

    /* ---------- on and off ---------- */
    /* asked for or not; now: no animation (the speed is gone, the lock); end: off with the shutdown animation (stopped, or BMW's cluster shuts down); dark: black for so
     * long after it, so that BMW's own closing is not seen */
    show(on, now, end, dark) {
        if (on && !this.want) this.fullTries = 0;
        this.want = on; this.ends = !on && !!end; if (this.state !== 'closing') this.dark = dark || 0;
        if (!on && now) { this._hideNow(); return; }
        this._step();
    }

    _step() {
        if (!this.built || !this.cr) return;
        switch (this.state) {
        case 'preparing':
            if (this.loaded && Date.now() - this.builtAt > BUILT_MS) this._set('ready');
            else { if (!this.stepSoon) { this.stepSoon = true; this.after(BUILT_MS + 10, () => { this.stepSoon = false; this._step(); }); } return; }
            // falls through
        case 'ready':
            if (!this.want || !this.d) return;
            // parts refused for want of memory: once BCS NAV has let go of its gauges (feeds.js NavLink) there is room
            if (this._again()) return;
            this._arm(true);
            // falls through
        case 'arming':
            if (!this.want) { this._hideNow(); return; }
            if (this._again()) return;
            if (this.panel !== 'shown') { this.armedAt = 0; this.settleAt = 0; return; }
            // Everything is ready before the start plays (1.31.0). Up to 1.30.0 it began after 1.3 s and the gauges were made ready under it: each new shader stands the whole
            // cluster still for about 0.2 s, seen in the owner's film as four stops in its first second. Now BMW's own cluster stays a moment longer instead
            const opens = !!this.L.start && !this.L.start.off && this._calm(), most = opens ? START_LATE_MS : ARM_LATE_MS;
            if (!this.armedAt) { this.armedAt = Date.now(); this.after(most + 50, () => this._step()); }
            // (one the renderer will not draw is not waited for)
            const late = this._list().filter((k) => ['shown', 'error'].indexOf(this.layerState.get(this.L[k].ref)) < 0);
            if (late.length && Date.now() - this.armedAt < most) return;
            if (late.length && !this.settleAt) { late.forEach((k) => { this.missing[k] = this.missing[k] || 'late'; }); this.log.warn('started without: ' + late.join(', ')); }
            // both displays are drawn by one renderer: the HUD's shaders are made ready now, not in the middle of our start
            if (this.o.hudReady && !this.o.hudReady() && Date.now() - this.armedAt < (opens ? START_LATE_MS : HUD_LATE_MS)) { this.after(40, () => this._step()); return; }
            // (a moment more, all on but clear: the cluster's first pictures with ours in them are slow, and took the
            // start of the animation with them)
            if (!this.d.moving) {
                if (!this.settleAt) { this.settleAt = Date.now(); this.settle = this.warm ? SETTLE_MS : COLD_MS; this.after(this.settle + 10, () => this._step()); }
                if (Date.now() - this.settleAt < this.settle) return;
            }
            this.warm = true;
            this._begin();
            return;
        case 'start':
            if (!this.want) this._hideNow(); else if (!this._calm()) this._skip();
            return;
        // (off in the middle of the opening: closes from where it is, not after it)
        case 'intro':
        case 'shown':
            if (!this.want) { if (!this._shut()) this._outro(); }
            return;
        // (the car moves: BMW's speedometer at once)
        case 'closing':
            if (this.shutting && this.d && (this.d.moving || (this.black && this.want) || (this.skin.calm && !!this.d.gear && this.d.gear !== 'P'))) this._hideNow();
            return;
        default:
        }
    }

    /* all on, but clear */
    _arm(stepping) {
        this._set('arming');
        this.armedAt = 0; this.settleAt = 0;
        this._want('start', !!this.o.start && this._calm() && this.o.start());
        if (this.L.end && !this.d.moving) this._ready();        // (the shutdown's shader too, so that it never has to be made while something moves)
        this._gate();
        this._draw();
        this._visible(true);
        if (this.direct) { this.direct = false; this.cr.set(this.L.ground.ref, { preload: 1 }); }        // (kept loaded for the next time)
        if (!stepping) this._step();
    }
    /* parts refused for want of memory: all made again a little later, true */
    _again() {
        if (this.fullTries >= this.full) return false;
        this.fullTries++;
        this.log.info('the renderer\'s memory is full: made again (' + this.fullTries + ')');
        const cr = this.cr; this._clear(); this.cr = null; this.built = false; this._set('connecting'); cr.close();
        this.after(FULL_MS, () => this._open());
        return true;
    }

    /* the layers of the page that is up, by name */
    _list() { return Object.keys(this.L).filter((k) => this._on(k)); }
    _on(k) { const l = this.L[k] || this.L[this.G[k].layer]; return (!l.page || l.page === this.page || (l.page.indexOf(' ') > 0 && l.page.split(' ').indexOf(this.page) >= 0)) && !l.off; }
    _visible(on) { Object.keys(this.L).forEach((k) => this._vis(k, on && this._on(k))); }
    _vis(k, on) { const l = this.L[k]; if (l.vis === on) return; l.vis = on; this.cr.set(l.ref, { visible: on ? 1 : 0 }); }
    /* one layer of a page there or not (no title, no turn) */
    _want(k, on) { const l = this.L[k]; if (!l || !l.off === on) return; l.off = !on; if (this._up()) this._vis(k, this._on(k)); }
    _up() { return this.state === 'arming' || this.state === 'start' || this.state === 'intro' || this.state === 'shown'; }

    /* moved from here (glide.js); the dead man's alone by the cluster itself */
    _play(v, keys, interp) {
        if (v !== this.V.live) { this.glide.play(v, keys, interp); return; }
        v.anim = this.cr.animate(v.ref, { property: 'value', anim: v.anim, keys: keys, interp: 'linear' });
    }
    /* a value for good */
    _rest(v, x) { this.glide.rest(v, x); }
    _pulse() { this._play(this.V.live, '0:1 ' + HOLD_MS + ':1 ' + GONE_MS + ':0'); }

    /* while nothing of ours is seen: the album that plays, so its picture (half a megabyte) does not go over during the start */
    _ahead() { if (this.built && this.d && this.page === 'media') this._drawMedia(); }

    /* the M start animation first where it is due (its layer is on, clear, since _arm); it covers the gauges, so only standing in P (main.js
     * waits for the gear to be known). Moving, another gear or the BC button: the gauges at once */
    _calm() { const d = this.d; return !!d && !d.moving && d.gear === 'P' && (!this.skin.calm || this.skin.calm(d)); }
    /* a theme with a figure for standing in P (skin.calm; skin.STAYS: what of it stays while driving, and when): the moment that is not certain any more, the figure and all that is hers (skin.PARKED) is gone, without an
     * animation: the gauges alone. The page stays the driver's */
    _gate() { const calm = this.skin.calm; if (!calm || !this.d || this.shutting) return; const ok = calm(this.d), S = this.skin.STAYS, on = !ok && !!S && S.is(this.d); this.skin.PARKED.forEach((k) => this._want(k, ok || (on && S.what.indexOf(k) >= 0))); }       // (BMW's cluster shuts down: the speed goes first; _step looks after P)
    _begin() {
        if (!this.L.start || this.L.start.off || !this._calm()) { this._want('start', false); this._intro(); return; }
        this._set('start');
        this._beat('start');
        this._play(this.V.start, '0:0 ' + this.start.END * 1000 + ':' + this.start.END, 'linear');
        if (this.V.chr) {       // (she comes before the gauges, on every page; where the page is not hers she goes as it opens)
            const q = this.start.FIGURE, hers = this._on('character'); this._play(this.V.chr, '0:0 ' + q[0] + ':0 ' + q[1] + ':1' + (hers ? '' : ' ' + (this.start.GAUGES * 1000 + 40) + ':1 ' + (this.start.GAUGES * 1000 + 420) + ':0'), 'linear'); this._her(true);
        }
        this.after(this.start.GAUGES * 1000, () => this._intro(this.skin.AFTER.slow));
    }
    /* the figure and the light round her for the start and the shutdown, whatever page is up; never where _gate() has taken her off */
    _her(on) { (this.skin.HER || []).forEach((k) => { const l = this.L[k]; if (l) this._vis(k, on ? !l.off : this._on(k)); }); }
    _skip() {
        this._clear(); this._her(false);
        this._rest(this.V.start, this.start.END);           // (draws nothing any more, the ground stays closed)
        this._intro();
    }
    _over() { if (this.V.start.sent && this.V.start.sent !== '0') this._rest(this.V.start, 0); this._want('start', false); }
    /* the dead man's value, started again and again while the state is st */
    _beat(st) {
        this._pulse();
        clearInterval(this.pulser);
        this.pulser = setInterval(() => { try { if (this.state === st) this._pulse(); } catch (e) { this.log.warn('pulse: ' + e); } }, PULSE_MS);
    }

    /* slow: so many times as long, after the M start animation */
    _intro(slow) {
        if (this.V.chr && this.state !== 'start') this._play(this.V.chr, '0:0 ' + OPEN_MS + ':1', 'linear'); else if (this.V.chr && (!slow || this._on('character'))) this._rest(this.V.chr, 1);
        this._set('intro');
        const d = this.d, steady = d.moving || (this.skin.STEADY && !slow), to = this._rpmPart(d.rpm), k = slow || 1, ms = d.moving ? INTRO_MOVING_MS : Math.round(INTRO_MS * k), at_ = (t) => Math.round(t * k), run = '0:0 ' + at_(180) + ':0 ' + at_(600) + ':1 ' + at_(640) + ':1 ' + (ms - 40) + ':';
        this._play(this.V.live, '0:1 ' + (ms + HOLD_MS) + ':1 ' + (ms + GONE_MS) + ':0');
        if (d.moving) {
            this._play(this.V.rev, '0:0 ' + (ms - 100) + ':1', 'linear');
            this._play(this.V.rpm, '0:' + to + ' 10:' + to);
        } else {
            // standing: it opens from the middle, and the rev counter runs up and back once
            this._play(this.V.rev, '0:0 ' + at_(OPEN_MS) + ':1', 'linear');
            if (steady) this._play(this.V.rpm, '0:' + to + ' 10:' + to); else this._play(this.V.rpm, run + to, 'ease_in_out');       // (STEADY: only what the car says, nothing run up but in the start animation)
        }
        if (this.V.spd) {
            const at = this._spdPart();
            if (steady) this._play(this.V.spd, '0:' + at + ' 10:' + at); else this._play(this.V.spd, run + at, 'ease_in_out');
        }
        this.emit('intro');
        // the phone's map moves in only where the ground already covers: until then it stays where it was
        this.mapLive = undefined;
        this._play(this.V.none, '0:1 10:1');
        // (standing: after the gauges have opened, so that its first pictures do not go over in the middle of their movement)
        this.after(d.moving ? Math.round(ms * MAP_IN) + 60 : ms + 60, () => { this._host(); this._mapCover(); });
        this.after(ms, () => {
            this._set('shown');
            this._rest(this.V.rev, 1);
            this.rpmTo = to;
            this.rpm(this.d.rpm);
            if (this.V.spd) { this.spdTo = this._spdPart(); this._rest(this.V.spd, this.spdTo); }
            this._draw();
            this._over(); if (this.V.chr) { this._her(false); this._rest(this.V.chr, 1); }
            this._beat('shown');
            this.after(WARM_MS, () => { if (this.state === 'shown') this._ready(); });
            this.after(REST_MS, () => this._others());
            this._step();
        });
    }

    /* again: the start animation follows at once, the M one before it, the panel stays ours (replay) */
    _outro(again) {
        const from = this.V.rev.is ? this.V.rev.is[0] : 1;
        if (this.state === 'intro') { this._clear(); this._over(); this._pulse(); }
        this._set('closing');
        clearInterval(this.pulser);
        if (again && this.L.start && this._calm()) { this.L.start.off = false; this._vis('start', true); }
        this._play(this.V.rev, '0:' + r3(from) + ' ' + OUTRO_MS + ':0', 'ease_in');
        if (this.V.chr) this._play(this.V.chr, '0:' + r3(from) + ' ' + OUTRO_MS + ':0', 'ease_in');
        this.after(OUTRO_MS + 60, () => { if (again && this.want && this.d && !this.d.moving) this._begin(); else this._hideNow(); });
    }

    /* the shutdown animation, over everything; false: not now (moving, not wanted, not made ready yet), so the short way off */
    _shut() {
        if (!this.ends || this.state !== 'shown' || !this.L.end || this.L.end.off || this.layerState.get(this.L.end.ref) !== 'shown' || !this.d || this.d.moving || (this.skin.calm && this.d.gear !== 'P')) return false;
        this.shutting = true; const END = STOP.endOf(this.o.theme);
        this._set('closing');
        this._beat('closing');
        STOP.size(this, true);
        this._play(this.V.end, '0:0.001 ' + END * 1000 + ':' + END, 'linear');
        if (this.V.chr && this.L.character) { const is = this._on('character') ? 1 : 0; this._her(true); this._play(this.V.chr, (is ? '0:1' : '0:0 100:0 900:1') + ' 1550:1 2350:0', 'linear'); }       // (she stays until the gauges are gone)
        // (once the dark is closed over them, the gauges are off: the rest of the animation is all the cluster has to draw)
        this.after(STOP.coverOf(this.o.theme) * 1000 + 60, () => { if (!this.shutting) return; const stays = ['ground', 'end'].concat(this.V.chr ? this.skin.HER || [] : []); Object.keys(this.L).forEach((k) => { if (stays.indexOf(k) < 0) this._vis(k, false); }); });
        this.after(END * 1000 + 20, () => { if (!this.dark || this.want) { this._hideNow(); return; } this.black = true; this._rest(this.V.end, END); this.after(this.dark, () => this._hideNow()); });
        return true;
    }
    /* its layer there, small and clear, once the theme has stood for a moment */
    _ready() { this._want('end', true); }

    /* off this instant, still loaded */
    _hideNow() {
        if (!this.built || !this.cr) return;
        if (this.state === 'ready' || this.state === 'preparing') return;
        this._clear();
        this.paging = false; this.stepSoon = false;
        this._visible(false);
        this._unhost();
        this._rest(this.V.rev, 0); if (this.V.chr) this._rest(this.V.chr, 0); this._over(); this._artOff(); if (this.ride) this.ride.rest();
        if (this.L.end) { if (this.shutting) { this._rest(this.V.end, 0); STOP.size(this, false); } this.L.end.off = true; }
        this.shutting = this.black = false;
        this._set('ready');
        // (wanted again meanwhile: a moment for the cluster to take ours off first)
        if (this.want) this.after(400, () => this._step());
    }

    /* the start animation again, from the app */
    replay() { if (this.state === 'shown') { this._outro(true); return true; } return false; }

    /* ---------- the left side ---------- */
    next() {
        if (this.state === 'start') { this._skip(); return true; }
        if (this.state !== 'shown' || this.pages.length < 2) return false;
        this.page_(this.pages[(this.pages.indexOf(this.paging || this.page) + 1) % this.pages.length]);
        return true;
    }

    page_(p) {
        if (this.paging) { this.paging = p; this._sendFor(p); return; }   // (a burst of presses: the last one counts)
        if (p === this.page) return;
        this.paging = p; this._sendFor(p);
        this.quietTo = Date.now() + PAGE_OUT + 60 + PAGE_IN;         // (no big picture goes over while a page moves)
        this._play(this.V.page, '0:1 ' + PAGE_OUT + ':0');
        this.after(PAGE_OUT + 20, () => {
            this.page = this.paging;
            this.paging = false;
            this.emit('page', this.page);
            if (this.page !== 'media') this._artOff();
            this._draw();
            this._visible(true);
            if (this.page === 'nav') { this._play(this.V.none, '0:1 10:1'); this.after(PAGE_IN - 20, () => { this._host(); if (this.page === 'nav') this._mapCover(); }); } else this._host();
            this._play(this.V.page, '0:0 40:0 ' + PAGE_IN + ':1');
        });
    }

    /* the phone's map (bcs-nav-map's) in our left side, or nowhere while another page is up */
    _host() {
        const want = !this._up() ? '' : this.page === 'nav' ? 'shown' : 'hide';
        if (want === this.hosted) return;
        if (!want) { this._unhost(); return; }
        const at = this.left, r = { target: 'map', x: at.x, y: at.y, w: at.w, h: at.h };
        Object.assign(r, this.skin.mapPart ? this.skin.mapPart(this.cr.targets, at) : mapPart(at, this.cr.targets));
        if (want === 'hide') {
            if (!this.cr.hostHide) { this._unhost(); return; }
            r.shown = false; r.hide = true;
        }
        this.cr.host('panel', r);
        this.hosted = want;
    }
    _unhost() { if (this.hosted) { this.cr.unhost('map'); this.hosted = ''; this.hostState = ''; } }

    fontOf(name) { return fonts()[name]; }
    _lines(font, size, items) { return linesOf(font, size, items); }

    /* ---------- the values ---------- */
    _say(k, s) {
        s = String(s);
        const g = this.G[k];
        if ((!this.L[k] && !g) || this.said[k] === s) return;
        this.said[k] = s;
        if (g) { this._sayAll(g); return; }
        const l = this.L[k];
        this.cr.uniform(l.ref, 'u_g', l.fine === undefined ? layOut(l.font, s, Math.round(l.r[2]), l.size, l.align, l.n, Math.round((l.r[3] - l.size) / 2)) : layOut(l.font, s, l.r[2], l.size, l.align, l.n, l.down, l.fine), { type: 'vec4' });
    }
    _sayAll(g) {
        const l = this.L[g.layer], out = [];
        Object.keys(g.parts).forEach((k) => {
            const p = g.parts[k], t = this.said[k] || '', w = l.font.measure(t, l.size).width, x = p[0] - (p[2] === 'right' ? w : p[2] === 'center' ? w / 2 : 0);
            const q = layOut(l.font, t, 0, l.size, 'left', t.length, p[1] - l.size / 2, x);
            for (let i = 0; i < q.length; i += 4) if (q[i + 2]) out.push(q[i], q[i + 1], q[i + 2], q[i + 3]);
        });
        this.cr.uniform(l.ref, 'u_g', out.slice(0, l.n * 4).concat(new Array(Math.max(0, l.n * 4 - out.length)).fill(0)), { type: 'vec4' });
    }
    _uni(k, name, v) { if (!this.L[k]) return; const key = k + '.' + name, j = JSON.stringify(v); if (this.said[key] === j) return; this.said[key] = j; this.cr.uniform(this.L[k].ref, name, [].concat(v)); }
    _rpmPart(rpm) { return rpm === null || rpm === undefined ? 0 : r3(clamp(rpm / this.max, 0, 1)); }

    /* the speed alone, the moment the car sends it */
    /* num: the same not rounded, for a theme with a scale of it */
    speed(text, num, brake) {
        if (!this.built) return;
        if (this.d) { this.d.speed = text; this.d.speedNow = num; if (this.skin.calm) { if (num > 0) this.d.still = false; this._gate(); if (this.state === 'start') this._step(); } }
        if (this._up()) this._say('speed', text === null ? '--' : text);
        if (this.ride) this.ride.poke();
        if (this.skin.brake && brake !== undefined) this.skin.brake(this, brake);
        if (!this.V.spd || this.state !== 'shown') return;
        const to = this._spdPart(), from = this.spdTo;
        if (Math.abs(to - from) < 0.0008 && !this.glide.moving(this.V.spd)) return;
        this.glide.chase(this.V.spd, to, from);
        this.spdTo = to;
    }
    _spdPart() { const d = this.d; return this.skin.speedPart(typeof d.speedNow === 'number' ? d.speedNow : d.speed, d.speedUnit, this.o.speed_top); }

    rpm(v) {
        if (this.d) this.d.rpm = v;
        if (this.ride) this.ride.poke();
        if (this.skin.rpm && this.built) this.skin.rpm(this, v);        // (a theme with the revs in figures, or that follows them its own way)
        if (this.state !== 'shown') return;
        const to = this._rpmPart(v), from = this.rpmTo;
        this._shift(v !== null && v >= this.o.shift);
        // (a car standing still repeats much the same: nothing to send)
        if (Math.abs(to - this.rpmTo) < 0.0015 && !this.glide.moving(this.V.rpm)) return;
        this.glide.chase(this.V.rpm, to, from);
        this.rpmTo = to;
    }
    /* a figure's breath and light (character.js): the theme's own controller, 30 times a second, and only while the figure is seen: one message */
    _alive() {
        const C = require('./character'), c = this.skin.controller(); let was = Date.now(), sent = '', eased = 0, jumped = '0,0,0,0'; const jump = (v) => { const j = v.join(); if (j !== jumped && this.cr) { jumped = j; this.cr.setValue(this.V.jump.ref, v.slice()); } };
        this.charTimer = setInterval(() => { const l = this.L && this.L.character, t = Date.now(), dt = (t - was) / 1000; was = t; if (!this.cr || !this.d || !l || !l.vis || this.black || ['start', 'intro', 'shown', 'closing'].indexOf(this.state) < 0) { c.off(); sent = ''; jump([0, 0, 0, 0]); if (eased && this.cr) { eased = 0; this.cr.setValue(this.V.ease.ref, 0); } return; } const at = (v) => (v.is ? Number(v.is[0]) || 0 : 0); const q = c.next(this.d, this.o.redline, dt, this.state === 'start' || this.state === 'intro' ? at(this.V.start) : 0, this.shutting), j = q.pulse + ';' + q.move + ';' + q.ease + ';' + q.jump; if (j === sent) return; sent = j; jump(q.jump || [0, 0, 0, 0]); if (q.ease !== eased) { eased = q.ease; this.cr.setValue(this.V.ease.ref, q.ease || 0); } this.cr.setValue(this.V.pulse.ref, q.pulse); this.cr.setValue(this.V.move.ref, q.move); }, 1000 / C.FPS);
    }
    _shift(on) {
        if (this.shifting === on) return;
        this.shifting = on;
        clearInterval(this.flasher); this.flasher = null;
        let lit = 1; this._rest(this.V.flash, 1);
        if (on && this.L.shift) this.flasher = setInterval(() => { lit = 1 - lit; try { if (this.state === 'shown') this._rest(this.V.flash, lit ? 1 : 0.06); } catch (e) { this.log.warn('flash: ' + e); } }, FLASH_MS);
        if (this.L.plate) this.cr.uniform(this.L.plate.ref, 'u_shift', [on ? 1 : 0]);
        if (this.skin.shift) this.skin.shift(this, on);
        this.cr.uniform(this.L.tach.ref, 'u_shift', [on ? 1 : 0]);
    }

    g(right, down) {
        if (this.page !== 'g' || this.state !== 'shown') return;
        const a = this.gAt || [0, 0], b = [r3(right), r3(down)];
        if (Math.abs(a[0] - b[0]) < 0.004 && Math.abs(a[1] - b[1]) < 0.004) return;
        this._play(this.V.g, '0:' + a.join(',') + ',0 100:' + b.join(',') + ',0');
        this.gAt = b;
    }

    /* d: data.js now(); media: { title, artist, pos, dur, art: {id, px RGBA ART.w x ART.h} | null, picture: RGBA | null, plain };
     * nav: { live, msg, sub, card: RGBA | null, cardId } */
    update(d, media, nav) {
        this.d = d; this.media = media || this.media; this.nav = nav || this.nav;
        if (!this.built) return;
        this._gate();
        if (this._up() && !this.paging) this._draw(); else if (!this._up()) this._ahead();
        this._step();
    }

    _draw() {
        const d = this.d;
        if (!d) return;
        this.skin.draw(this, d);
    }

    /* the names of a page of four rows: one layer for them all, at: { x, y: the rows' middles } */
    names(at, list) {
        const key = list.join();
        if (this.said.g_names === key) return;
        this.said.g_names = key;
        const l = this.L.g_names, q = linesOf(l.font, l.size, list.map((t, i) => [at.x, at.y[i], t, 'left'])), g = q.g;
        for (let i = 0; i < g.length; i += 4) { g[i] += q.r.x - l.r[0]; g[i + 1] += q.r.y - l.r[1]; }
        this.cr.uniform(l.ref, 'u_g', g.slice(0, l.n * 4).concat(new Array(Math.max(0, l.n * 4 - g.length)).fill(0)), { type: 'vec4' });
    }
    /* the pages of four rows: power and torque with the highest of this drive, or the temperatures. peak, ink: the last row's colours */
    _drawList(d, at, ink) {
        const u = ' (' + d.tempUnit + ')', no = (v) => v === null || v === undefined, n = (v) => (no(v) ? '--' : String(Math.round(v))), p = (v, a, b) => (no(v) ? -1 : Math.round(clamp((v - a) / (b - a), 0, 1) * 100) / 100);
        let names, says, v, c = [0, 0, 0, 0];
        if (this.page === 'power') {
            const top = (x) => Math.max(400, Math.ceil((x || 0) / 100) * 100), a = top(d.powerPeak), b = top(d.nmPeak);
            names = ['Power (' + d.powerUnit + ')', 'Torque (Nm)', 'Peak power', 'Peak torque']; says = [d.power, d.nm, d.powerPeak, d.nmPeak].map(n); v = [p(d.power, 0, a), p(d.nm, 0, b), p(d.powerPeak, 0, a), p(d.nmPeak, 0, b)]; c = [0, 0, 1, 1];
        } else {
            const o = no(d.outside) ? null : Number(d.outside), oC = o === null ? null : /F/.test(d.tempUnit) ? (o - 32) / 1.8 : o;
            names = ['Oil', 'Coolant', 'Gearbox', 'Outside'].map((t) => t + u); says = [n(d.oil), n(d.coolant), n(d.gearbox), no(d.outside) ? '--' : d.outside]; v = [p(d.oilC, 40, 150), p(d.coolantC, 40, 130), p(d.gearboxC, 40, 130), p(oC, -20, 50)]; c = [d.oilC >= 130, d.coolantC >= 115, d.gearboxC >= 115, 0].map(Number);
        }
        this.names(at, names); ['g_now', 'g_lat', 'g_long', 'g_peak'].forEach((k, i) => this._say(k, says[i]));
        this._uni('g_peak', 'u_color', ink.concat(1)); this._uni('l_bars', 'u_fill', v); this._uni('l_bars', 'u_c', c);
    }

    _drawG(d) {
        const n = (v) => Math.abs(v).toFixed(2);
        this._say('g_now', d.gOk ? n(Math.hypot(d.gLat, d.gLong)) : '--'); this._say('g_lat', d.gOk ? n(d.gLat) : '--');
        this._say('g_long', d.gOk ? n(d.gLong) : '--'); this._say('g_peak', d.peak ? d.peak.toFixed(2) : '--');
        this._uni('g_meter', 'u_peak', Math.round(d.peak * 100) / 100);
    }

    _drawMedia() {
        const m = this.media || {}, F = fonts();
        const art = m.art && m.art.px && m.art.px.length === ART.w * ART.h * 4 ? m.art : null;
        const busy = this.state === 'intro' || this.state === 'start' || this.state === 'closing' || (this._up() && Date.now() < (this.quietTo || 0)), fades = !!this.skin.FADES && this.state === 'shown';
        if (busy) { /* (a new one waits for the start, or the page, to have moved in: the next tick brings it) */ } else if (art && art.id !== this.artId) {
            if (fades && this.artUp) { if (!this.artAway) { this.artAway = true; this._play(this.V.art, '0:1 ' + ART_OUT + ':0'); this.after(ART_OUT + 20, () => { this._artOff(); if (this.page === 'media' && !this.paging) this._drawMedia(); }); } }
            else { this.artId = art.id; this.cr.pixels(this.artAsset, null, art.px); }
        }
        if (fades && !busy && art && art.id === this.artId && !this.artUp) { this.artUp = true; this._play(this.V.art, '0:0 60:0 ' + ART_IN + ':1', 'ease_in_out'); }
        if (!art && this.artUp && !this.artAway) this._artOff();
        this._uni('m_art', 'u_has', art && art.id === this.artId ? 1 : 0);
        const title = m.title || 'Nothing playing', key = title + '\n' + (m.artist || '');
        const pic = m.title && m.plain === false && m.picture ? m.picture : null;
        if (pic && this.picKey !== key) { this.picKey = key; this.cr.pixels(this.titleAsset, null, pic); }
        this._want('m_pic', !!pic);
        this._want('m_title', !pic); this._want('m_artist', !pic);
        if (!pic) { const z = this.titleFit; this._say('m_title', fit(F.text, title, z[0], z[1])); this._say('m_artist', fit(F.text, m.artist || '', z[2], z[3])); }
        const timed = !!m.title && typeof m.pos === 'number';
        const long = m.dur > 0;
        this._say('m_pos', timed ? clock(long ? Math.min(m.pos, m.dur) : m.pos) : ''); this._say('m_dur', timed && long ? clock(m.dur) : '');
        this._want('m_line', timed && long);
        if (timed && long) this._uni('m_line', 'u_fill', [Math.round(clamp(m.pos / m.dur, 0, 1) * 400) / 400, 0, 0, 0]);
    }

    /* the album that fades (a theme's FADES): not there */
    _artOff() { this.artUp = this.artAway = false; this._rest(this.V.art, 0); }

    _drawNav() {
        const n = this.nav || {};
        const live = !!n.live;
        if (this.mapLive !== live && this.hosted === 'shown') { this.mapLive = live; this._mapCover(); }
        this._say('n_msg', live ? '' : n.msg || 'NO MAP'); this._say('n_sub', live ? '' : n.sub || '');
        const card = live && n.card ? n.card : null;
        if (card && n.cardId !== this.cardId) { this.cardId = n.cardId; this.cr.pixels(this.cardAsset, null, card); }
        this._want('n_card', !!card);
        if (!this.L.n_eta) return;
        const eta = live && n.eta ? n.eta : null;       // the arrival time's line, as BCS NAV draws it
        if (eta && n.cardId !== this.etaId) { this.etaId = n.cardId; this.cr.pixels(this.etaAsset, null, eta); }
        this._want('n_eta', !!eta);
    }

    /* dark over the map's place, then clear once the map has had time to move in */
    _mapCover() {
        const live = !!(this.nav && this.nav.live);
        this.mapLive = live;
        this._play(this.V.none, live ? '0:1 ' + MAP_MOVE_MS + ':1 ' + (MAP_MOVE_MS + 300) + ':0' : '0:1 10:1');
    }

    /* what a theme cannot be without (its NEED) and the renderer would not draw: BMW's own cluster then (main.js) */
    broken() { if (this.fullTries < this.full) return []; return (this.skin.NEED || []).filter((k) => this.missing && this.missing[k] && this.missing[k] !== 'late'); }

    /* for the app's page */
    status() { return { state: this.state, panel: this.panel, page: this.page, host: this.hostState || '', why: this.why, missing: Object.keys(this.missing || {}).map((k) => k + ' (' + this.missing[k] + ')'), parts: this.built ? Object.keys(this.L).length : 0, renderer: !!(this.cr && this.cr.ready) }; }
}

/* a theme's code and fonts read before it is wanted (main.js lookAt) */
function warm(id) { if (!SKIN[id]) return; const k = SKIN[id](); (k.FONTS || ['msnum', 'mstext']).forEach((n) => { if (n !== 'text') FONTS[n]; }); if (k.fonts) k.fonts({ o: {} }); (PICTURES[id] || []).forEach((n) => require(n)); }
const PICTURES = { msport: ['./art_msport'], mroad: ['./art_mroad'], id7_m: ['./art_id7_m'], black_unit_01: ['./mesh_black_unit_01'], pocket_racer: ['./art_pocket'], anya: ['./art_anya', './art_anya_light', './character_anya'] };

module.exports = { SIZES, FIRST, ClusterScene, warm, PAGES, PAGE_NAME, fonts, fit, clock, mapPart, layOut, linesOf, fontOf, HOLD_MS, GONE_MS, INTRO_MS, INTRO_MOVING_MS, SETTLE_MS, OUTRO_MS, ART, CARD, TITLE };
