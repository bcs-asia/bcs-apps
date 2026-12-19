// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 BCS Automotive Solutions
'use strict';
/*
 * BCS Cluster on the instrument cluster: one theme, drawn through bcs-nav-render (PROTOCOL.md) on its panel target.
 *
 * Everything is made and loaded before anything is seen:
 *   preparing   fonts, shaders and layers made hidden; the cluster loads the scene without showing it ("preload")
 *   ready       loaded; nothing of ours on the cluster
 *   arming      the layers on, but clear (u_rev 0): BMW's own cluster is still what is seen, until every layer says shown
 *   intro       only now the start animation, played by the cluster itself: nothing is sent while it runs
 *   shown
 *   closing     the same backwards, then hidden, still loaded for the next time
 *
 * BMW's own cluster comes back by itself when something goes wrong:
 *   - the speed not read any more: hide(true), at once (main.js);
 *   - this app gone: the renderer drops its layers with the connection;
 *   - this app stuck: the dead man's value. u_live and every text are animations that end at 0 after HOLD_MS, started
 *     again every PULSE_MS: with nobody to start them, the cluster itself fades ours out.
 * The ground is "exclusive": what other apps draw on the panel (BCS NAV's full size) waits under it and comes back.
 */
const EventEmitter = require('events');
const { ClusterRender } = require('./cluster_render_client');
const { Font, Text } = require('./cluster_render_text');
const zlib = require('zlib');
const T = require('./themes');
const S = require('./shaders');

const Z = 40;                                  // over BCS NAV's full size (its highest is 27)
const HOLD_MS = 4500, GONE_MS = 4900, PULSE_MS = 1500;
const INTRO_MS = 1500, OUTRO_MS = 450, PAGE_OUT = 130, PAGE_IN = 240;
const RPM_MS = 90;
const ARM_LATE_MS = 5000;                      // the panel is up but a layer still is not: start without it
const MAP_IN_MS = 950, MAP_MOVE_MS = 450;        // when the phone's map is asked into our left side; how long its place stays covered
const PAGES = ['nav', 'media', 'g'];
const PAGE_NAME = { nav: 'BCS NAV', media: 'MUSIC', g: 'G-FORCE' };
const WHITE = [0.97, 0.98, 1, 1];
const ART = 372, CARD = { w: 360, h: 56, maxH: 160 }, TITLE = { w: 360, h: 56 };
const GROUND = { w: 1920, h: 648, cw: 1280, ch: 432 };
const L = T.LEFT, R = T.RIGHT;
const GM = { x: L.x + 4, y: L.y + 14, w: 376, h: 376 };
const ROWS = ['OIL', 'COOLANT', 'GEARBOX', 'POWER'], ROW_H = R.h / 4;
const MAP = { w: 1088, h: 480 };

const r3 = (v) => Math.round(v * 1000) / 1000;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

let fontsMade = null;
function fonts() {
    if (fontsMade) return fontsMade;
    const D = require('./fonts_data'), out = {};
    Object.keys(D).forEach((k) => {
        const d = D[k], px = zlib.inflateSync(Buffer.from(d.px, 'base64'));
        let at = 0;
        out[k] = new Font(d.line, d.glyphs.map((g) => { const n = g[1] * g[2], o = { code: g[0], w: g[1], h: g[2], left: g[3], top: g[4], advance: g[5], pixels: px.slice(at, at + n) }; at += n; return o; }), null, d.sdf);
    });
    return (fontsMade = out);
}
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
/* the map's part that fills a rect: its full height, round its middle, where the phone keeps the car's arrow */
function mapPart(r, targets) {
    const m = /(?:^|,)map:(\d+)x(\d+)/.exec(String(targets || '')), W = m ? Number(m[1]) : MAP.w, H = m ? Number(m[2]) : MAP.h;
    const w = Math.min(W, Math.max(64, Math.floor(H * r.w / r.h / 4) * 4));
    return { src_x: Math.round((W - w) / 4) * 2, src_y: 0, src_w: w, src_h: H };
}

class ClusterScene extends EventEmitter {
    /* o: theme, redline (rpm), shift (rpm), page, pages, socket, log */
    constructor(o) {
        super();
        this.o = o;
        this.log = o.log || { info() {}, warn() {} };
        this.th = T.THEMES[o.theme] || T.THEMES.sport;
        this.pages = o.pages && o.pages.length ? o.pages : PAGES;
        this.page = this.pages.indexOf(o.page) >= 0 ? o.page : this.pages[0];
        this.max = T.revMax(o.redline);
        this.state = 'off';
        this.want = false;
        this.why = '';
        this.d = null;             // the car's values as last given
        this.media = null; this.nav = null;
        this.timers = new Set();
        this._open();
    }

    /* ---------- the connection ---------- */
    _open() {
        this.built = false;
        this.hosted = '';
        this.layerState = new Map();
        this.panel = '';
        this.loaded = false;
        this._set('connecting');
        const cr = new ClusterRender('bcs_cluster_theme', this.o.socket);
        this.cr = cr;
        const mine = (fn) => (...a) => { if (this.cr === cr) fn(...a); };
        cr.on('ready', mine(() => {
            if (!cr.canvases || !cr.values || !cr.texts || !cr.hostLayers) { this._set('old'); return; }
            if (!this.built) this._build();
        }));
        // the renderer gone: all made again, clean, once it is back
        cr.on('disconnected', mine(() => { if (this.built) { this._clear(); cr.close(); this.after(500, () => this._open()); } }));
        cr.on('layer', mine((ref, state, reason) => {
            this.layerState.set(ref, state);
            if (state === 'error') this.log.warn('cluster layer ' + this._nameOf(ref) + ': ' + reason);
            this._step();
        }));
        cr.on('target', mine((t, state, holder, reason) => {
            if (t !== 'panel') return;
            if (state !== this.panel) this.log.info('panel ' + state + (reason ? ' (' + reason + ')' : ''));
            this.panel = state;
            if (state === 'loaded' || state === 'shown') this.loaded = true;
            this._step();
        }));
        cr.on('refused', mine((op, ref, reason) => { this.refusals = (this.refusals || 0) + 1; if (this.refusals < 40) this.log.warn('renderer refused ' + op + ' ' + this._nameOf(ref) + ': ' + reason); }));
        cr.on('quarantine', mine((why) => { this.why = why; if (why) this._set('quarantine'); }));
        cr.on('hosting', mine((t, ev) => { if (t === 'map') { this.hostState = ev.state || ''; } }));
        cr.connect();
    }

    _nameOf(ref) { const k = this.L && Object.keys(this.L).find((n) => this.L[n].ref === ref); return k || String(ref); }

    _set(s) { if (s === this.state) return; this.state = s; this.emit('state', s); }

    after(ms, fn) { const t = setTimeout(() => { this.timers.delete(t); try { fn(); } catch (e) { this.log.warn('cluster: ' + (e && e.stack || e)); } }, ms); this.timers.add(t); return t; }

    _clear() { this.timers.forEach((t) => clearTimeout(t)); this.timers.clear(); clearInterval(this.pulser); this.pulser = null; }

    close() { this._clear(); const cr = this.cr; this.cr = null; if (cr) cr.close(); this.state = 'off'; this.removeAllListeners(); }

    /* ---------- everything made, hidden ---------- */
    _build() {
        const cr = this.cr, th = this.th, c = (k) => T.rgb(th[k]), F = fonts();
        this.L = {};               // name -> { ref, page, text, color, delay }
        this.built = true;
        this.builtAt = Date.now();
        this.said = {};            // what was last sent, by name
        const fr = {};
        Object.keys(F).forEach((k) => { fr[k] = F[k].asset(cr, 'panel'); });
        const val = (v, type) => ({ ref: cr.value({ target: 'panel', type: type || 'float', v: v }), anim: 0 });
        this.V = { live: val(1), rev: val(0), rpm: val(0), page: val(1), g: val([0, 0, 0], 'vec3'), none: val(1) };
        const V = this.V;
        const link = (ref, names) => names.forEach((n) => cr.link(ref, n === 'none' ? 'u_none' : 'u_' + n, V[n].ref));
        const fx = (name, r, z, fs, uniforms, links, page) => {
            const ref = cr.effect({ target: 'panel', klass: 'overlay', z: Z + z, x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.w), h: Math.round(r.h), fs: fs, blend: 'premultiplied', visible: 0 });
            cr.uniform(ref, 'u_rect', [r.x, r.y, r.w, r.h]);
            Object.keys(uniforms || {}).forEach((k) => cr.uniform(ref, k, [].concat(uniforms[k])));
            link(ref, ['live', 'rev'].concat(links || []));
            this.L[name] = { ref: ref, page: page || '' };
            return ref;
        };
        const text = (name, font, r, color, align, o) => {
            o = o || {};
            const t = new Text(cr, F[font], fr[font], { target: 'panel', klass: 'overlay', z: Z + 6, x: Math.round(r[0]), y: Math.round(r[1]), w: Math.round(r[2]), h: Math.round(r[3]),
                align: align || 'left', color: [0, 0, 0, 0], maxGlyphs: o.n || 12, visible: 0 });
            this.L[name] = { ref: t.ref, t: t, font: F[font], r: r, color: color, delay: o.delay || 620, page: o.page || '', anim: 0 };
            if (o.text) { t.set(o.text); this.L[name].fixed = true; }
        };
        // the ground: drawn once into a canvas, then one picture a frame
        const cv = cr.canvas({ target: 'panel', w: GROUND.cw, h: GROUND.ch, once: 1, sampling: 'bilinear' });
        const g = cr.effect({ target: 'panel', canvas: cv, x: 0, y: 0, w: GROUND.cw, h: GROUND.ch, fs: S.GROUND, blend: 'none' });
        cr.uniform(g, 'u_rect', [0, 0, GROUND.w, GROUND.h]);
        cr.uniform(g, 'u_bg', c('bg')); cr.uniform(g, 'u_glow', c('glow')); cr.uniform(g, 'u_accent', c('accent'));
        cr.uniform(g, 'u_left', [L.x, L.y, L.w, L.h]); cr.uniform(g, 'u_right', [R.x, R.y, R.w, R.h]);
        const open = fx('ground', { x: 0, y: 0, w: GROUND.w, h: GROUND.h }, 0, S.OPEN, { u_accent: c('accent') });
        cr.bind(open, 'u_tex', cv);
        cr.set(open, { exclusive: 1, preload: 1 });
        // the rev counter, its figures, the plate
        const red = this.o.redline / this.max;
        fx('tach', th.rect, 2, S.TACH(th.tach), { u_red: red, u_n: this.max / 1000, u_low: c('low'), u_high: c('high'), u_hot: c('hot') }, ['rpm']);
        if (th.numbers) for (let i = 0; i <= this.max / 1000; i++) {
            const at = th.numbers(i * 1000 / this.max);
            text('n' + i, 'label', [clamp(at[0] - 24, 72, 1800), at[1] - 14, 48, 28], (i * 1000 >= this.o.redline ? c('hot') : [0.72, 0.77, 0.83]).concat(1), 'center', { n: 2, delay: 560 + i * 25, text: String(i) });
        }
        fx('plate', th.plateRect, 3, S.PLATE(th.plate), { u_shift: 0, u_hot: c('hot'), u_accent: c('accent'), u_low: c('low') });
        const gearColor = th.plate === 2 ? T.rgb('#0a0b0d').concat(1) : WHITE;
        this.gearColor = gearColor;
        text('gear', 'num', th.gear, gearColor, 'center', { n: 3, delay: 380 });
        text('speed', 'num', th.speed, WHITE, th.speed[4], { n: 3, delay: 300 });
        const dim = c('dim').concat(1);
        text('unit', 'label', th.unit, dim, th.unit[4], { n: 6, delay: 420 });
        text('rev', 'label', th.rev, WHITE, th.rev[4], { n: 8, delay: 640 });
        // the right side
        text('mode', 'label', [R.x + 120, 120, R.w - 120, 34], c('accent').concat(1), 'right', { n: 10, delay: 700 });
        text('car', 'label', [R.x, 120, 200, 34], WHITE, 'left', { n: 8, delay: 700, text: 'CAR' });
        ROWS.forEach((n, i) => {
            const y = R.y + i * ROW_H;
            text('l' + i, 'label', [R.x + 34, y + 30, 220, 30], dim, 'left', { n: 10, delay: 720 + i * 60, text: n });
            text('v' + i, 'label', [R.x + 250, y + 14, R.w - 250, 52], WHITE, 'right', { n: 10, delay: 740 + i * 60 });
        });
        fx('bars', { x: R.x + 12, y: R.y, w: R.w - 12, h: R.h }, 2, S.BARS, { u_v: [-1, -1, -1, -1], u_mark: [0.82, 0.83, 0.82, 2], u_low: c('low'), u_hot: c('hot') });
        // the left side: its name, the pages' marks, the three pages
        text('head', 'label', [L.x, 120, 300, 34], WHITE, 'left', { n: 10, delay: 700 });
        fx('pips', { x: L.x + L.w - 40 * this.pages.length, y: 128, w: 40 * this.pages.length, h: 20 }, 2, S.PIPS, { u_at: 0, u_count: this.pages.length, u_accent: c('accent') });
        this._pageG(fx, text, c, dim);
        this._pageMedia(fx, text, c, dim);
        this._pageNav(fx, text, c, dim);
        this._set('preparing');
        // where the cluster cannot load ahead (no 'loaded'), go on once the pictures had time to go over
        this.after(3000, () => { this.loaded = true; this._step(); });
        this._step();
    }

    _pageG(fx, text, c, dim) {
        fx('g_meter', GM, 2, S.GMETER, { u_peak: 0, u_accent: c('accent'), u_hot: c('hot') }, ['g', 'page'], 'g');
        [['g_now', 'TOTAL'], ['g_lat', 'SIDE'], ['g_long', 'AHEAD'], ['g_peak', 'PEAK']].forEach((q, i) => {
            const y = GM.y + 2 + i * 94, x = GM.x + GM.w + 18, w = L.x + L.w - x - 12;
            text(q[0] + 'l', 'label', [x, y, w, 26], dim, 'right', { page: 'g', n: 8, text: q[1] });
            text(q[0], 'label', [x, y + 26, w, 50], q[0] === 'g_peak' ? c('hot').concat(1) : WHITE, 'right', { page: 'g', n: 8 });
        });
    }

    _pageMedia(fx, text, c, dim) {
        const cr = this.cr, art = { x: L.x + 14, y: L.y + 10, w: 256, h: 256 }, tx = art.x + art.w + 30;
        this.artAsset = cr.asset({ target: 'panel', w: ART, h: ART, sampling: 'bilinear' });
        cr.pixels(this.artAsset, null, Buffer.alloc(ART * ART * 4, 24));
        fx('m_art', art, 2, S.COVER, { u_has: 0, u_accent: c('accent') }, ['page'], 'media');
        cr.bind(this.L.m_art.ref, 'u_tex', this.artAsset);
        text('m_pos', 'label', [tx, art.y + 74, L.x + L.w - tx, 76], WHITE, 'left', { page: 'media', n: 8 });
        text('m_dur', 'label', [tx, art.y + 150, L.x + L.w - tx, 36], dim, 'left', { page: 'media', n: 10 });
        text('m_title', 'text', [L.x + 16, L.y + 282, L.w - 40, 44], WHITE, 'left', { page: 'media', n: 60 });
        text('m_artist', 'text', [L.x + 16, L.y + 326, L.w - 40, 34], dim, 'left', { page: 'media', n: 60 });
        this.titleAsset = cr.asset({ target: 'panel', w: TITLE.w, h: TITLE.h, sampling: 'bilinear' });
        cr.pixels(this.titleAsset, null, Buffer.alloc(TITLE.w * TITLE.h * 4));
        fx('m_pic', { x: L.x + 16, y: L.y + 276, w: 518, h: 80 }, 3, S.PICTURE, { u_dark: 0 }, ['page'], 'media');
        cr.bind(this.L.m_pic.ref, 'u_tex', this.titleAsset);
        fx('m_line', { x: L.x + 16, y: L.y + 372, w: L.w - 60, h: 16 }, 2, S.LINE, { u_v: 0, u_accent: c('accent') }, ['page'], 'media');
    }

    _pageNav(fx, text, c, dim) {
        const cr = this.cr;
        fx('n_frame', L, 1, S.MAPFRAME, { u_bg: c('bg'), u_glow: c('glow'), u_accent: c('accent') }, ['none', 'page'], 'nav');
        this.cardAsset = cr.asset({ target: 'panel', w: CARD.w, h: CARD.h, sampling: 'bilinear' });
        cr.pixels(this.cardAsset, null, Buffer.alloc(CARD.w * CARD.h * 4));
        fx('n_card', { x: L.x + 66, y: L.y + 8, w: 432, h: 68 }, 3, S.PICTURE, { u_dark: 0.62 }, ['page'], 'nav');
        cr.bind(this.L.n_card.ref, 'u_tex', this.cardAsset);
        text('n_msg', 'label', [L.x + 20, L.y + 170, L.w - 40, 36], WHITE, 'center', { page: 'nav', n: 40 });
        text('n_sub', 'text', [L.x + 20, L.y + 212, L.w - 40, 30], dim, 'center', { page: 'nav', n: 60 });
    }

    /* ---------- on and off ---------- */
    /* asked for or not; now: no animation (the speed is gone, the lock) */
    show(on, now) {
        this.want = on;
        if (!on && now) { this._hideNow(); return; }
        this._step();
    }

    _step() {
        if (!this.built || !this.cr) return;
        switch (this.state) {
        case 'preparing':
            if (this.loaded && Date.now() - this.builtAt > 300) this._set('ready');
            else { if (!this.stepSoon) { this.stepSoon = true; this.after(320, () => { this.stepSoon = false; this._step(); }); } return; }
            // falls through
        case 'ready':
            if (!this.want || !this.d) return;
            this._set('arming');
            this.armedAt = 0;
            this.V.rev.now = 0;
            this._draw(true);
            this._visible(true);
            // falls through
        case 'arming': {
            if (!this.want) { this._hideNow(); return; }
            if (this.panel !== 'shown') return;
            if (!this.armedAt) { this.armedAt = Date.now(); this.after(ARM_LATE_MS + 50, () => this._step()); }
            const late = this._list().filter((k) => this.layerState.get(this.L[k].ref) !== 'shown' && !this._blank(k));
            if (late.length && Date.now() - this.armedAt < ARM_LATE_MS) return;
            if (late.length) this.log.warn('started without: ' + late.join(', '));
            this._intro();
            return;
        }
        case 'shown':
            if (!this.want) this._outro();
            return;
        default:
        }
    }

    /* the layers of the page that is up, by name */
    _list() { return Object.keys(this.L).filter((k) => this._on(k)); }
    _on(k) { const l = this.L[k]; return (!l.page || l.page === this.page) && !l.off; }
    /* a text with nothing in it: the renderer never says shown for it */
    _blank(k) { const l = this.L[k]; return !!l.t && !l.fixed && !this.said[k]; }
    _visible(on) { Object.keys(this.L).forEach((k) => this._vis(k, on && this._on(k))); }
    _vis(k, on) { const l = this.L[k]; if (l.vis === on) return; l.vis = on; this.cr.set(l.ref, { visible: on ? 1 : 0 }); }
    /* one layer of a page there or not (no title, no turn) */
    _want(k, on) { const l = this.L[k]; if (!l.off === on) return; l.off = !on; if (this._up()) { this._vis(k, this._on(k)); if (on && l.t) this._fade(k, 0, PAGE_IN); } }
    _up() { return this.state === 'arming' || this.state === 'intro' || this.state === 'shown'; }

    _play(v, keys, interp) {
        v.anim = this.cr.animate(v.ref, { property: 'value', anim: v.anim, keys: keys, interp: interp && this.cr.curves ? interp : 'linear' });
    }
    _ink(l, k) { return l.color.map((x) => r3(x * l.color[3] * k)).join(','); }
    /* a text from clear to its colour after delay ms, over ms; then the dead man's hold */
    _fade(k, delay, ms) {
        const l = this.L[k], c = this._ink(l, 1), z = '0,0,0,0';
        const keys = (delay > 0 ? '0:' + z + ' ' : '') + delay + ':' + z + ' ' + (delay + ms) + ':' + c + ' ' + (delay + ms + HOLD_MS) + ':' + c + ' ' + (delay + ms + GONE_MS) + ':' + z;
        l.anim = this.cr.animate(l.ref, { property: 'uniform', name: 'u_color', anim: l.anim, keys: keys });
        l.busy = Date.now() + delay + ms;
    }
    _hold(k) {
        const l = this.L[k], c = this._ink(l, 1);
        if (l.busy > Date.now()) return;
        l.anim = this.cr.animate(l.ref, { property: 'uniform', name: 'u_color', anim: l.anim, keys: '0:' + c + ' ' + HOLD_MS + ':' + c + ' ' + GONE_MS + ':0,0,0,0' });
    }
    _out(k, ms) {
        const l = this.L[k];
        l.anim = this.cr.animate(l.ref, { property: 'uniform', name: 'u_color', anim: l.anim, keys: '0:' + this._ink(l, 1) + ' ' + ms + ':0,0,0,0' });
        l.busy = Date.now() + ms + 50;
    }
    _pulse() {
        this._play(this.V.live, '0:1 ' + HOLD_MS + ':1 ' + GONE_MS + ':0');
        this._list().forEach((k) => { if (this.L[k].t) this._hold(k); });
    }

    _intro() {
        this._set('intro');
        const d = this.d, to = this._rpmPart(d.rpm);
        this._play(this.V.live, '0:1 ' + (INTRO_MS + HOLD_MS) + ':1 ' + (INTRO_MS + GONE_MS) + ':0');
        this._play(this.V.rev, '0:0 1300:1', 'ease_out');
        // standing: the rev counter runs up and back once; moving: straight to the engine's speed
        this._play(this.V.rpm, d.moving ? '0:0 500:0 1200:' + to : '0:0 420:0 980:1 ' + INTRO_MS + ':' + to, 'ease_in_out');
        this.rpmTo = to; this.rpmFrom = to; this.rpmAt = Date.now() + INTRO_MS;
        this._play(this.V.page, '0:1 10:1');
        this._list().forEach((k) => { if (this.L[k].t) this._fade(k, this.L[k].delay, 320); });
        this.emit('intro');
        // the phone's map moves in only where the ground already covers: until then it stays where it was
        this.mapLive = undefined;
        this._play(this.V.none, '0:1 10:1');
        this.after(MAP_IN_MS, () => { this._host(); this._mapCover(); });
        this.after(INTRO_MS, () => {
            this._set('shown');
            this._draw(false);
            this._pulse();
            clearInterval(this.pulser);
            this.pulser = setInterval(() => { try { if (this.state === 'shown') this._pulse(); } catch (e) { this.log.warn('pulse: ' + e); } }, PULSE_MS);
            this._step();
        });
    }

    _outro() {
        this._set('closing');
        clearInterval(this.pulser);
        this._play(this.V.rev, '0:1 ' + OUTRO_MS + ':0', 'ease_in');
        this._list().forEach((k) => { if (this.L[k].t) this._out(k, Math.round(OUTRO_MS * 0.5)); });
        this.after(OUTRO_MS + 60, () => this._hideNow());
    }

    /* off this instant, still loaded */
    _hideNow() {
        if (!this.built || !this.cr) return;
        if (this.state === 'ready' || this.state === 'preparing') return;
        this._clear();
        this.paging = false; this.stepSoon = false;
        this._visible(false);
        this._unhost();
        this._play(this.V.rev, '0:0 10:0');
        this._set('ready');
        // (wanted again meanwhile: a moment for the cluster to take ours off first)
        if (this.want) this.after(400, () => this._step());
    }

    /* the start animation again, from the app */
    replay() { if (this.state === 'shown') { this._outro(); return true; } return false; }

    /* ---------- the left side ---------- */
    next() {
        if (this.state !== 'shown' || this.pages.length < 2) return false;
        this.page_(this.pages[(this.pages.indexOf(this.paging || this.page) + 1) % this.pages.length]);
        return true;
    }

    page_(p) {
        if (this.paging) { this.paging = p; return; }   // (a burst of presses: the last one counts)
        if (p === this.page) return;
        this.paging = p;
        this._play(this.V.page, '0:1 ' + PAGE_OUT + ':0');
        ['head'].concat(this._list().filter((k) => this.L[k].page)).forEach((k) => { if (this.L[k].t) this._out(k, PAGE_OUT); });
        this.after(PAGE_OUT + 20, () => {
            this.page = this.paging;
            this.paging = false;
            this.emit('page', this.page);
            this._draw(true);
            this._visible(true);
            this._host();
            if (this.page === 'nav') this._mapCover();
            this._play(this.V.page, '0:0 40:0 ' + PAGE_IN + ':1');
            ['head'].concat(this._list().filter((k) => this.L[k].page)).forEach((k) => { if (this.L[k].t) this._fade(k, 40, PAGE_IN); });
        });
    }

    /* the phone's map (bcs-nav-map's) in our left side, or nowhere while another page is up */
    _host() {
        const want = !this._up() ? '' : this.page === 'nav' ? 'shown' : 'hide';
        if (want === this.hosted) return;
        if (!want) { this._unhost(); return; }
        const r = { target: 'map', x: L.x, y: L.y, w: L.w, h: L.h };
        Object.assign(r, mapPart(L, this.cr.targets));
        if (want === 'hide') {
            if (!this.cr.hostHide) { this._unhost(); return; }
            r.shown = false; r.hide = true;
        }
        this.cr.host('panel', r);
        this.hosted = want;
    }
    _unhost() { if (this.hosted) { this.cr.unhost('map'); this.hosted = ''; this.hostState = ''; } }

    /* ---------- the values ---------- */
    _say(k, s) { s = String(s); if (this.said[k] === s) return; this.said[k] = s; this.L[k].t.set(s); }
    _uni(k, name, v) { const key = k + '.' + name, j = JSON.stringify(v); if (this.said[key] === j) return; this.said[key] = j; this.cr.uniform(this.L[k].ref, name, [].concat(v)); }
    _rpmPart(rpm) { return rpm === null || rpm === undefined ? 0 : r3(clamp(rpm / this.max, 0, 1)); }

    /* the speed alone, the moment the car sends it */
    speed(text) { if (!this.built) return; if (this.d) this.d.speed = text; if (this._up()) this._say('speed', text === null ? '--' : text); }

    rpm(v) {
        if (this.d) this.d.rpm = v;
        if (this.state !== 'shown') return;
        const t = Date.now(), k = clamp((t - this.rpmAt) / RPM_MS, 0, 1), at = r3(this.rpmFrom + (this.rpmTo - this.rpmFrom) * k), to = this._rpmPart(v);
        this._shift(v !== null && v >= this.o.shift);
        if (Math.abs(to - this.rpmTo) < 0.0015) return;
        this._play(this.V.rpm, '0:' + at + ' ' + RPM_MS + ':' + to);
        this.rpmFrom = at; this.rpmTo = to; this.rpmAt = t;
    }
    _shift(on) {
        if (this.shifting === on) return;
        this.shifting = on;
        this.cr.uniform(this.L.plate.ref, 'u_shift', [on ? 1 : 0]);
        if (this.th.plate === 2) { this.L.gear.color = on ? WHITE : this.gearColor; this.L.gear.busy = 0; this._hold('gear'); }
    }

    g(right, down) {
        if (this.page !== 'g' || this.state !== 'shown') return;
        const a = this.gAt || [0, 0], b = [r3(right), r3(down)];
        if (Math.abs(a[0] - b[0]) < 0.004 && Math.abs(a[1] - b[1]) < 0.004) return;
        this._play(this.V.g, '0:' + a.join(',') + ',0 100:' + b.join(',') + ',0');
        this.gAt = b;
    }

    /* d: data.js now(); media: { title, artist, pos, dur, art: {id, px RGBA ART x ART} | null, picture: RGBA | null, plain };
     * nav: { live, msg, sub, card: RGBA | null, cardId } */
    update(d, media, nav) {
        this.d = d; this.media = media || this.media; this.nav = nav || this.nav;
        if (!this.built) return;
        if (this._up() && !this.paging) this._draw(false);
        this._step();
    }

    _draw() {
        const d = this.d;
        if (!d) return;
        const say = (k, s) => this._say(k, s);
        say('speed', d.speed === null ? '--' : d.speed); say('unit', d.speedUnit); say('gear', d.gear || '-');
        say('rev', d.rpm === null ? '' : this.th.tach === 0 ? (Math.round(d.rpm / 100) / 10).toFixed(1) : String(Math.round(d.rpm / 50) * 50));
        say('mode', { sport: 'SPORT', comfort: 'COMFORT', eco: 'ECO PRO' }[d.mode] || '');
        const deg = (v) => v === null ? '--' : v + d.tempUnit;
        say('v0', deg(d.oil)); say('v1', deg(d.coolant)); say('v2', deg(d.gearbox)); say('v3', d.power === null ? '--' : d.power + ' ' + d.powerUnit);
        const part = (v, a, b) => v === null ? -1 : Math.round(clamp((v - a) / (b - a), 0, 1) * 100) / 100;
        if (d.kw !== null && d.kw > (this.kwMax || 300)) this.kwMax = d.kw;
        this._uni('bars', 'u_v', [part(d.oilC, 40, 150), part(d.coolantC, 40, 130), part(d.gearboxC, 40, 140), part(d.kw, 0, this.kwMax || 300)]);
        say('head', PAGE_NAME[this.page]);
        this._uni('pips', 'u_at', this.pages.indexOf(this.page));
        if (this.page === 'g') this._drawG(d); else if (this.page === 'media') this._drawMedia(); else this._drawNav();
    }

    _drawG(d) {
        const n = (v) => Math.abs(v).toFixed(2);
        this._say('g_now', d.gOk ? n(Math.hypot(d.gLat, d.gLong)) : '--'); this._say('g_lat', d.gOk ? n(d.gLat) : '--');
        this._say('g_long', d.gOk ? n(d.gLong) : '--'); this._say('g_peak', d.peak ? d.peak.toFixed(2) : '--');
        this._uni('g_meter', 'u_peak', Math.round(d.peak * 100) / 100);
    }

    _drawMedia() {
        const m = this.media || {}, F = fonts();
        const art = m.art && m.art.px && m.art.px.length === ART * ART * 4 ? m.art : null;
        if (art && art.id !== this.artId) { this.artId = art.id; this.cr.pixels(this.artAsset, null, art.px); }
        this._uni('m_art', 'u_has', art ? 1 : 0);
        const title = m.title || 'Nothing playing', key = title + '\n' + (m.artist || '');
        const pic = m.title && m.plain === false && m.picture ? m.picture : null;
        if (pic && this.picKey !== key) { this.picKey = key; this.cr.pixels(this.titleAsset, null, pic); }
        this._want('m_pic', !!pic);
        this._want('m_title', !pic); this._want('m_artist', !pic);
        if (!pic) { this._say('m_title', fit(F.text, title, 44, L.w - 44)); this._say('m_artist', fit(F.text, m.artist || '', 34, L.w - 44)); }
        const timed = !!m.title && typeof m.pos === 'number';
        const long = m.dur > 0;
        this._say('m_pos', timed ? clock(long ? Math.min(m.pos, m.dur) : m.pos) : ''); this._say('m_dur', timed && long ? '/ ' + clock(m.dur) : '');
        this._want('m_line', timed && long);
        if (timed && long) this._uni('m_line', 'u_v', Math.round(clamp(m.pos / m.dur, 0, 1) * 400) / 400);
    }

    _drawNav() {
        const n = this.nav || {};
        const live = !!n.live;
        if (this.mapLive !== live && this.hosted === 'shown') { this.mapLive = live; this._mapCover(); }
        this._say('n_msg', live ? '' : n.msg || 'NO MAP'); this._say('n_sub', live ? '' : n.sub || '');
        const card = live && n.card ? n.card : null;
        if (card && n.cardId !== this.cardId) { this.cardId = n.cardId; this.cr.pixels(this.cardAsset, null, card); }
        this._want('n_card', !!card);
    }

    /* dark over the map's place, then clear once the map has had time to move in */
    _mapCover() {
        const live = !!(this.nav && this.nav.live);
        this.mapLive = live;
        this._play(this.V.none, live ? '0:1 ' + MAP_MOVE_MS + ':1 ' + (MAP_MOVE_MS + 300) + ':0' : '0:1 10:1');
    }

    /* for the app's page */
    status() { return { state: this.state, panel: this.panel, page: this.page, host: this.hostState || '', why: this.why, renderer: !!(this.cr && this.cr.ready) }; }
}

module.exports = { ClusterScene, PAGES, PAGE_NAME, fonts, fit, clock, mapPart, HOLD_MS, GONE_MS, INTRO_MS, OUTRO_MS, ART, CARD, TITLE };
