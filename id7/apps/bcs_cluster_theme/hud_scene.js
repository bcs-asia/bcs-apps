// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 BCS Automotive Solutions
'use strict';
/*
 * BCS Cluster on the head-up display (hud_designs.js), through bcs-nav-render's hud target. On its own connection: the
 * cluster and the HUD go on and off, load and fail apart from each other.
 *
 * It never takes the HUD from BMW: the renderer asks for the slot only while it is free (hud_take_over_stock 0) and gives way to BMW's
 * lists and pop-ups. BCS NAV beside it (since 1.6.6, BCS NAV 1.8.33): its turn card and arrival time, small, in the bottom right corner
 * under the gauges (corner()); a card with lanes or a long road needs the coolant's place too, which goes meanwhile (beside()). The phone's
 * map there waits under the gauges (exclusive). An older BCS NAV knows no small card: main.js hides this then, as before.
 * The dead man's value is the cluster's (scene.js): with nobody to start it again, the display fades ours out by itself.
 */
const EventEmitter = require('events');
const { ClusterRender } = require('./cluster_render_client');
const { fonts, layOut, linesOf, HOLD_MS, GONE_MS, SIZES } = require('./scene');
const T = require('./themes');
const S = require('./shaders');
const H = require('./hud_designs');
const { Glide } = require('./glide');

const Z = 8;                                   // over BCS NAV's map, under BCS TUBE's picture (10) and BCS NAV's turn card (20)
const PULSE_MS = 1500, INTRO_MS = 600, OUTRO_MS = 300;
const WHITE = [0.97, 0.98, 1, 1], DIM = [0.72, 0.78, 0.84, 1];
const SIZE = { min: 60, max: 100, step: 10, def: 100 }, MOVE = { min: -100, max: 0, step: 10, def: 0 };
const TOP = { min: 40, max: 220, step: 10, def: H.SEEN.top };
const r3 = (v) => Math.round(v * 1000) / 1000;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

/* the design's 800x480 to the HUD's own pixels: { k, x(v), y(v) }. The design's area is made to fit between top (where the
 * windscreen starts to show) and the line over BMW's speed, on which it stands; size: a part of that; move: up, as far as it fits */
function fitHud(targets, size, move, top, area) {
    const m = /(?:^|,)hud:(\d+)x(\d+)/.exec(String(targets || '')), w = m ? Number(m[1]) : 800, h = m ? Number(m[2]) : 480;
    const a = area || H.AREA, foot = H.SEEN.foot, t = top === undefined ? TOP.def : top, s = Math.min(w / 800, h / 480), ox = (w - 800 * s) / 2;
    const z = Math.min(1, (foot - t) / (foot - a.y)) * size / 100, dy = Math.min(0, Math.max(move, t - (foot - (foot - a.y) * z)));
    return { w: w, h: h, k: s * z, x: (v) => ox + ((v - 400) * z + 400) * s, y: (v) => ((v - foot) * z + foot + dy) * s };
}

const cr_ = (cr, ref, g, atlas) => { cr.uniform(ref, 'u_g', g, { type: 'vec4' }); cr.bind(ref, 'u_atlas', atlas); };

class HudScene extends EventEmitter {
    /* o: theme (a design's id), redline, shift, size (60-100 %), move (px up), top (where the windscreen starts to show),
     * frame (the measuring frame in place of the design), socket, log */
    constructor(o) {
        super();
        this.o = o;
        this.log = o.log || { info() {}, warn() {} };
        this.id = H.D[o.theme] ? o.theme : T.ORDER[0];
        this.max = T.revMax(o.redline);
        this.state = 'off'; this.want = false; this.d = null; this.why = '';
        this.timers = new Set();
        this._open();
    }

    _open() {
        this.built = false; this.slot = '';
        this._set('connecting');
        const cr = new ClusterRender('bcs_cluster_hud', this.o.socket), mine = (fn) => (...a) => { if (this.cr === cr) fn(...a); };
        this.cr = cr;
        cr.on('ready', mine(() => {
            if (!cr.values || !/(?:^|,)hud:/.test(String(cr.targets || ''))) { this._set('none'); return; }
            if (!this.built) this._build();
        }));
        // gone, or the F Series HUD found (another size): all made again
        cr.on('disconnected', mine(() => { if (this.built) { this._clear(); cr.close(); this.after(500, () => this._open()); } }));
        cr.on('target', mine((t, state, holder, reason) => {
            if (t !== 'hud') return;
            if (state !== this.slot) this.log.info('hud ' + state + (reason ? ' (' + reason + ')' : ''));
            this.slot = state;
            this._step();
        }));
        cr.on('layer', mine((ref, state, reason) => { if (state === 'error') this.log.warn('hud layer ' + ref + ': ' + reason); }));
        cr.on('refused', mine((op, ref, reason) => { this.refusals = (this.refusals || 0) + 1; if (this.refusals < 20) this.log.warn('hud: refused ' + op + ': ' + reason); }));
        cr.on('quarantine', mine((why) => { this.why = why; if (why) this._set('quarantine'); }));
        cr.connect();
    }
    _set(s) { if (s === this.state) return; this.state = s; this.emit('state', s); }
    after(ms, fn) { const t = setTimeout(() => { this.timers.delete(t); try { fn(); } catch (e) { this.log.warn('hud: ' + (e && e.stack || e)); } }, ms); this.timers.add(t); }
    _clear() { this.timers.forEach((t) => clearTimeout(t)); this.timers.clear(); clearInterval(this.pulser); this.pulser = null; if (this.glide) this.glide.stop(); }
    close() { this._clear(); const cr = this.cr; this.cr = null; if (cr) cr.close(); this.state = 'off'; this.removeAllListeners(); }

    _build() {
        const cr = this.cr, d = H.D[this.id], c = d, F = fonts(), whole = this.o.frame ? { x: 0, y: 0, w: 800, h: 480 } : null, at = whole ? fitHud(cr.targets, 100, 0, 0, whole) : fitHud(cr.targets, this.o.size || SIZE.def, this.o.move || 0, this.o.top, d.area), hot = d.hot || T.rgb(T.HOT), n = this.max / 1000, red = r3(this.o.redline / this.max);
        const lights = d.lights, ink = d.ink || WHITE, dim = d.dim || DIM;
        this.at = at;
        this.built = true; this.said = {}; this.L = {}; this.refusals = 0; this.shifting = false; this.tall = false;
        const val = (v) => ({ ref: cr.value({ target: 'hud', type: 'float', v: v }), anim: 0 });
        this.V = { live: val(1), rev: val(0), rpm: val(0) };
        this.glide = new Glide(cr);
        const link = (ref, names) => names.forEach((k) => cr.link(ref, 'u_' + k, this.V[k].ref));
        const atlas = {};
        ['label', c.num].concat(d.nameFont ? [d.nameFont] : [], d.value || [], d.gearNum || []).filter((k, i, l) => l.indexOf(k) === i).forEach((k) => { atlas[k] = cr.asset({ target: 'hud', format: 'r8', w: F[k].w, h: F[k].h, sampling: 'bilinear' }); cr.pixels(atlas[k], null, F[k].pixels); });
        const fx = (name, r, z, fs, u, links) => {
            const x = Math.round(at.x(r.x)), y = Math.round(at.y(r.y)), w = Math.max(1, Math.round(at.x(r.x + r.w)) - x), h = Math.max(1, Math.round(at.y(r.y + r.h)) - y);
            const ref = cr.effect({ target: 'hud', klass: 'overlay', z: Z + z, x: x, y: y, w: w, h: h, fs: fs, blend: 'premultiplied', visible: 0 });
            cr.uniform(ref, 'u_rect', [r.x, r.y, r.w, r.h]);
            Object.keys(u).forEach((k) => cr.uniform(ref, k, [].concat(u[k])));
            link(ref, ['live', 'rev'].concat(links || []));
            this.L[name] = { ref: ref };
            return ref;
        };
        if (this.o.frame) { this.frame_(fx, atlas, F, at); this._set('ready'); this._step(); return; }
        this.main = fx('gauge', d.area || H.AREA, 0, d.fs, { u_px: 1 / at.k, u_red: red, u_n: n, u_shift: 0, u_side: 1, u_t: [-1, -1, 0.82, 0.83], u_mood: lights[0], u_mood2: lights[1], u_hot: hot }, ['rpm']);
        cr.set(this.main, { exclusive: 1 });
        const text = (name, font, q, w, color, count, u) => {
            const f = F[font], size = q[2], r = { x: q[0] - w / 2, y: q[1] - size / 2, w: w, h: size };
            const ref = fx(name, r, 1, S.LABEL(count, false), Object.assign({ u_size: [f.w, f.h], u_s: size / f.lineHeight, u_k: 2 * f.sdf * size / f.lineHeight * at.k, u_at: 0.3, u_color: color, u_page: 1 }, u));
            cr.bind(ref, 'u_atlas', atlas[font]);
            Object.assign(this.L[name], { font: f, w: w, size: size, n: count });
        };
        // what never changes: the figures, the names, each kind in one layer
        const still = (name, font, size, color, items) => {
            // (the cluster's own shaders for writing, not one more for each length: scene.js FIRST)
            const f = F[font], l = linesOf(f, size, items), n = SIZES.find((x) => x * 4 >= l.g.length), ref = fx(name, l.r, 1, S.LABEL(n, false), { u_size: [f.w, f.h], u_s: size / f.lineHeight, u_k: 2 * f.sdf * size / f.lineHeight * at.k, u_at: 0.2, u_color: color, u_page: 1 });
            cr.uniform(ref, 'u_g', l.g.concat(new Array(n * 4 - l.g.length).fill(0)), { type: 'vec4' });
            cr.bind(ref, 'u_atlas', atlas[font]);
        };
        if (d.fig) {
            const items = []; for (let i = 0; i <= n; i++) { const p = d.fig[1](i / n); items.push([p[0], p[1], String(i)]); }
            const cut = items.filter((q, i) => i * 1000 < this.o.redline), past = items.filter((q, i) => i * 1000 >= this.o.redline);
            still('figures', c.num, d.fig[0], ink, cut); if (past.length) still('figuresHot', c.num, d.fig[0], hot.concat(1), past);
        }
        const below = (q) => [q[0], q[1] + d.label];
        const names = d.names || ['OIL', 'COOLANT'];
        still('names', d.nameFont || 'label', d.small || 17, dim, [below(d.oil).concat(names[0])].concat(d.still || []));
        still('nameCool', d.nameFont || 'label', d.small || 17, dim, [below(d.cool).concat(names[1])]);
        text('gear', c.gearNum || c.num, d.gear, 260, ink, 4);
        text('rev', d.value || 'label', d.rev, 140, ink, 4);
        text('oil', d.value || 'label', d.oil, 130, ink, 12); text('cool', d.value || 'label', d.cool, 130, ink, 12);
        this._set('ready');
        this._step();
    }

    /* a ruler on the glass: a line every 20 px with its number, the one set as the top edge in green. The smallest number that is
     * seen whole is this car's top edge */
    frame_(fx, atlas, F, at) {
        const f = F.label, size = 17, items = [], top = this.o.top === undefined ? TOP.def : this.o.top;
        for (let y = 40; y <= 320; y += 20) items.push([y % 40 ? 560 : 240, y, String(y)]);
        fx('ruler', { x: 120, y: 24, w: 562, h: 306 }, 0, H.FRAME, { u_px: 1 / at.k, u_top: top });
        const l = linesOf(f, size, items), ref = fx('rulerText', l.r, 1, S.LABEL(l.g.length / 4, false), { u_size: [f.w, f.h], u_s: size / f.lineHeight, u_k: 2 * f.sdf * size / f.lineHeight * at.k, u_at: 0.2, u_color: WHITE, u_page: 1 });
        cr_(this.cr, ref, l.g, atlas.label);
    }

    /* moved from here (glide.js); the dead man's alone by the display itself */
    _play(v, keys, interp) {
        if (v !== this.V.live) { this.glide.play(v, keys, interp); return; }
        v.anim = this.cr.animate(v.ref, { property: 'value', anim: v.anim, keys: keys, interp: 'linear' });
    }
    _rest(v, x) { this.glide.rest(v, x); }
    _pulse() { this._play(this.V.live, '0:1 ' + HOLD_MS + ':1 ' + GONE_MS + ':0'); }
    _visible(on) { this.on = on; Object.keys(this.L).forEach((k) => this._vis(k)); }
    _vis(k) { this.cr.set(this.L[k].ref, { visible: this.on && !(this.tall && (k === 'cool' || k === 'nameCool')) ? 1 : 0 }); }

    /* the coolant's place to BCS NAV's card, or back */
    beside(tall) {
        tall = !!tall;
        if (!this.built || this.o.frame || tall === this.tall) return;
        this.tall = tall;
        this.cr.uniform(this.main, 'u_side', [tall ? 0 : 1]);
        ['cool', 'nameCool'].forEach((k) => this._vis(k));
    }
    /* for BCS NAV: where its card may go up to while the coolant's place is free, in the HUD's pixels; null: we are not there */
    corner() {
        const c = H.D[this.id].corner;
        return this.built && this.at && c && !this.o.frame && (this.state === 'arming' || this.state === 'shown') ? { x: Math.round(this.at.x(c[0])), y: Math.round(this.at.y(c[1])) } : null;
    }
    /* on the display, clear, its shaders made ready: the start may play */
    ready() { return this.state === 'shown' || (this.state === 'arming' && this.slot === 'shown'); }
    /* the start waits for the cluster's, so both play together */
    hold(on) { if (this.held === on) return; this.held = on; if (!on) this._step(); }

    /* ms: how long it takes to close, with the cluster's shutdown animation */
    show(on, now, ms) { this.want = on; if (!on && this.state !== 'closing') this.outMs = ms || OUTRO_MS; if (!on && now) this._hide(); else this._step(); }
    _step() {
        if (!this.built || !this.cr) return;
        if (this.state === 'ready' && this.want && this.d) { this._set('arming'); this._draw(); this._visible(true); }
        if (this.state === 'arming') {
            if (!this.want) { this._hide(); return; }
            if (this.slot !== 'shown' || this.held) return;
            this._set('shown');
            const to = this._part(this.d.rpm);
            this._pulse();
            this._play(this.V.rev, '0:0 ' + INTRO_MS + ':1');
            this._play(this.V.rpm, this.d.moving ? '0:' + to + ' 10:' + to : '0:0 200:0 ' + INTRO_MS * 0.7 + ':1 ' + INTRO_MS * 1.4 + ':' + to, 'ease_in_out');
            this.rpmTo = to; this.rpmAt = Date.now() + (this.d.moving ? 20 : INTRO_MS * 1.4);
            this.after(INTRO_MS + 30, () => this._rest(this.V.rev, 1));
            clearInterval(this.pulser);
            this.pulser = setInterval(() => { try { if (this.state === 'shown') this._pulse(); } catch (e) { this.log.warn('hud pulse: ' + e); } }, PULSE_MS);
        } else if (this.state === 'shown' && !this.want) {
            this._set('closing');
            clearInterval(this.pulser); this._pulse();
            this._play(this.V.rev, '0:1 ' + this.outMs + ':0');
            this.after(this.outMs + 40, () => this._hide());
        }
    }
    _hide() {
        if (!this.built || !this.cr || this.state === 'ready') return;
        this._clear();
        this._visible(false);
        this._rest(this.V.rev, 0);
        this._set('ready');
        if (this.want) this.after(300, () => this._step());
    }

    _part(rpm) { return rpm === null || rpm === undefined ? 0 : r3(clamp(rpm / this.max, 0, 1)); }
    rpm(v) {
        if (this.d) this.d.rpm = v;
        const t = Date.now();
        if (this.state !== 'shown' || t < this.rpmAt) return;
        const to = this._part(v), from = this.rpmTo, hot = v !== null && v >= this.o.shift;
        if (this.o.frame) return;
        if (hot !== this.shifting) { this.shifting = hot; this.cr.uniform(this.main, 'u_shift', [hot ? 1 : 0]); this.cr.uniform(this.L.gear.ref, 'u_color', hot && H.D[this.id].shiftInk !== false ? [1, 0.25, 0.16, 1] : H.D[this.id].ink || WHITE); }
        if (Math.abs(to - this.rpmTo) < 0.0015 && !this.glide.moving(this.V.rpm)) return;
        this.glide.chase(this.V.rpm, to, from);
        this.rpmTo = to;
    }
    _say(k, s) {
        s = String(s);
        if (this.said[k] === s) return;
        this.said[k] = s;
        const l = this.L[k];
        this.cr.uniform(l.ref, 'u_g', layOut(l.font, s, l.w, l.size, 'center', l.n, 0), { type: 'vec4' });
    }
    update(d) { this.d = d; if (!this.built) return; if (this.state === 'shown' || this.state === 'arming') this._draw(); this._step(); }
    _draw() {
        if (this.o.frame) return;
        const d = this.d, deg = (v) => v === null || v === undefined ? '--' : v + d.tempUnit, part = (v, a, b) => v === null ? -1 : Math.round(clamp((v - a) / (b - a), 0, 1) * 100) / 100;
        this._say('gear', d.gear || '-'); this._say('rev', d.rpm === null ? '' : Math.round(d.rpm / 50) * 50);
        this._say('oil', deg(d.oil)); this._say('cool', deg(d.coolant));
        const t = [part(d.oilC, 40, 150), part(d.coolantC, 40, 130), 0.82, 0.83], j = t.join();
        if (this.said.t !== j) { this.said.t = j; this.cr.uniform(this.main, 'u_t', t); }
    }
    status() { return { state: this.state, slot: this.slot, why: this.why, renderer: !!(this.cr && this.cr.ready) }; }
}

module.exports = { HudScene, fitHud, SIZE, MOVE, TOP };
