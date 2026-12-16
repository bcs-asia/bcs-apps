// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 BCS Automotive Solutions
'use strict';
/*
 * Where BCS NAV draws, as pure functions (no sockets, no files), so the tests can check every case.
 *
 * iDrive 7's instrument cluster (bcs-nav-render README, "Targets"):
 *   map    1088x480   the central map slot, under the gauges (BCS NAV Map draws the phone's map here)
 *   panel  1920x720   the whole cluster, over the gauges
 *   hud    800x480    the head-up display (480x240 on the F Series HUD: the hello says which)
 *
 * Normal size: the map stays in its own slot (BCS NAV Map draws it there, with its own turn card).
 * Full size (1.1.0): the map hosted on the panel over the inside of both meter rings (RING_RECT, PROTOCOL.md
 * "Hosting from layers"), an effect erasing it outside the rings (RING), our own turn card and ETA on top. Note: the cluster itself takes its media widget off screen whenever the panel is
 * shown (seen on cars by the renderer's author); that is the cluster's own rule, not ours.
 */

const even = (n) => Math.round(n / 2) * 2;
const clampInt = (v, lo, hi, d) => (Number.isFinite(Number(v)) ? Math.max(lo, Math.min(hi, Math.round(Number(v)))) : d);

const PANEL = { w: 1920, h: 720 };
const MAP = { w: 1088, h: 480 };
// the middle of the panel, between the speedometer (left) and the rev counter / media dial (right); the map's own
// slot is 1088 wide at x 416, so full size keeps the same width and takes the height
// 1.0.3: inside the meter (M5, 1.0.2 on the car): clear of both dials' arcs at the top, and above the bottom bar
// (time, road, drive mode), which 1.0.2's 416,40 1088x640 covered; its edges fade into the meter (vignette)
const FULL = { x: 440, y: 70, w: 1040, h: 560 };
/*
 * 1.1.0, full size inside the meter rings (the M cluster's layout, measured from photos of an M5 F90's cluster, BCS
 * NAV 1.0.2 and 1.0.4 on it): the map fills the inside of both rings and the middle between them; the rings with
 * their numbers and needles, the digital speed, the speed limit, the rev counter's number and the bottom bar stay
 * BMW's. The map is drawn on the panel over all of it, then an effect layer erases (alpha 0, "destination out") what
 * lies outside RING and inside WINDOWS, so the cluster's own drawing shows there: the way Cockpit+ (Hyperionism/
 * idrive7-cockpit-plus, GPL-3.0) keeps the KOMBI4 dials, with our own shape. RING runs clockwise, panel pixels.
 */
const RING = [
    [430, 150], [470, 135], [760, 122], [960, 100], [1160, 122], [1450, 135], [1515, 168], [1645, 222],
    [1715, 330], [1678, 445], [1605, 535], [1430, 548], [1420, 602], [640, 605], [630, 535], [345, 535],
    [282, 460], [258, 347], [335, 240],
];
const RING_MAX = 24;   // the shader's array (RING padded with its first point)
const WINDOWS = [[495, 308, 180, 88]];   // x, y, w, h: the digital speed in the left ring
const RING_FEATHER = 14;   // px of soft edge, inside the ring line
/* The rect the ring's map is drawn in: RING's bounds, even. */
const RING_RECT = (function () {
    const xs = RING.map((p) => p[0]), ys = RING.map((p) => p[1]);
    const x = Math.min.apply(null, xs) & ~1, y = Math.min.apply(null, ys) & ~1;
    return { x: x, y: y, w: even(Math.max.apply(null, xs) - x), h: even(Math.max.apply(null, ys) - y) };
})();
/* The erasing effect's fragment shader: alpha 1 (erase) outside RING (signed distance, feathered) and inside a
 * window; drawn with "destination out" blending (zero, one minus source alpha). */
const RING_FS = [
    'precision highp float;',
    'varying vec2 v_uv;',
    'uniform vec2 u_org;',
    'uniform vec2 u_size;',
    'uniform float u_feather;',
    'uniform float u_inset;',
    'uniform vec2 u_poly[' + RING_MAX + '];',
    'uniform vec4 u_win[4];',
    'void main() {',
    '    vec2 p = u_org + v_uv * u_size;',
    '    float d = 1e9;',
    '    float sgn = 1.0;',
    '    for (int i = 1; i < ' + RING_MAX + '; i++) {',
    '        vec2 a = u_poly[i - 1];',
    '        vec2 b = u_poly[i];',
    '        vec2 e = b - a;',
    '        vec2 w = p - a;',
    '        float ee = max(dot(e, e), 1e-6);',
    '        vec2 q = w - e * clamp(dot(w, e) / ee, 0.0, 1.0);',
    '        d = min(d, dot(q, q));',
    '        bool c1 = p.y >= a.y, c2 = p.y < b.y, c3 = e.x * w.y > e.y * w.x;',
    '        if ((c1 && c2 && c3) || (!c1 && !c2 && !c3)) sgn = -sgn;',
    '    }',
    '    float sd = sgn * sqrt(d) + u_inset;',   // < 0 inside the ring
    '    float keep = 1.0 - smoothstep(-u_feather, 0.0, sd);',
    '    for (int k = 0; k < 4; k++) {',
    '        vec4 r = u_win[k];',
    '        if (r.z > 0.0) {',
    '            vec2 dd = max(r.xy - p, p - (r.xy + r.zw));',
    '            float wd = max(dd.x, dd.y);',   // < 0 inside the window
    '            keep *= smoothstep(-4.0, 4.0, wd);',
    '        }',
    '    }',
    '    gl_FragColor = vec4(0.0, 0.0, 0.0, 1.0 - keep);',
    '}',
].join('\n');
/* The uniforms for RING_FS over a rect. */
function ringUniforms(rect, inset) {
    const poly = [];
    for (let i = 0; i < RING_MAX; i++) {
        const pt = i < RING.length ? RING[i] : RING[0];
        poly.push(pt[0], pt[1]);
    }
    const win = [];
    for (let k = 0; k < 4; k++) win.push.apply(win, WINDOWS[k] || [0, 0, 0, 0]);
    return {
        u_org: [rect.x, rect.y], u_size: [rect.w, rect.h], u_feather: [RING_FEATHER], u_inset: [clampInt(inset, -60, 60, 0)],
        u_poly: { type: 'vec2', v: poly }, u_win: { type: 'vec4', v: win },
    };
}
/* Inside RING (pure: for the tests and the mockups), with the windows cut out. */
function inRing(x, y) {
    let inside = false;
    for (let i = 0, j = RING.length - 1; i < RING.length; j = i++) {
        const a = RING[i], b = RING[j];
        if ((a[1] > y) !== (b[1] > y) && x < (b[0] - a[0]) * (y - a[1]) / (b[1] - a[1]) + a[0]) inside = !inside;
    }
    if (!inside) return false;
    return !WINDOWS.some((w) => x >= w[0] && x < w[0] + w[2] && y >= w[1] && y < w[1] + w[3]);
}
// the vignette over the full-size map: its edges fade to the meter's black over FADE px, corners rounded RADIUS
const VIGNETTE = { scale: 4, fade: 44, radius: 56, rgb: [6, 6, 8] };

/* The vignette's picture for a rect: (w/scale) x (h/scale) RGBA, drawn scaled up (bilinear). Clear in the middle,
 * the meter's black at the edges, smooth (smoothstep) between. */
function vignette(w, h) {
    const k = VIGNETTE.scale, iw = Math.max(8, Math.round(w / k)), ih = Math.max(8, Math.round(h / k));
    const px = Buffer.alloc(iw * ih * 4), f = VIGNETTE.fade / k, r = VIGNETTE.radius / k;
    for (let y = 0; y < ih; y++) {
        for (let x = 0; x < iw; x++) {
            const fx = x + 0.5, fy = y + 0.5;
            // distance inside the rounded rect, inset by nothing
            const cx = Math.min(Math.max(fx, r), iw - r), cy = Math.min(Math.max(fy, r), ih - r);
            const inCorner = (fx < r || fx > iw - r) && (fy < r || fy > ih - r);
            const d = inCorner ? r - Math.hypot(fx - cx, fy - cy) : Math.min(fx, iw - fx, fy, ih - fy);
            const t = Math.max(0, Math.min(1, d / f)), a = 1 - t * t * (3 - 2 * t);
            const i = (y * iw + x) * 4;
            px[i] = VIGNETTE.rgb[0]; px[i + 1] = VIGNETTE.rgb[1]; px[i + 2] = VIGNETTE.rgb[2];
            px[i + 3] = Math.round(255 * Math.max(0, Math.min(1, a)));
        }
    }
    return { w: iw, h: ih, px: px };
}
const CARD = { w: 360, h: 56, compactH: 34, etaH: 30 };   // the card and the ETA strip (bcs-nav-map turn_card.h)

const SOURCES = ['map', 'video', 'off'];   // 1.1.0: each display has its own: the cluster's, the HUD's
const SIZES = ['normal', 'full'];
const CARDS = ['top', 'bottom', 'off'];
const DEFAULTS = { cluster: 'map', hud: 'off', size: 'normal', card: 'top', hud_card: true, hud_pct: 0, hud_x: 0, hud_y: 0, ring_inset: 0 };
// the HUD's size and place, as BCS NAV Map keeps its HUD map (waze_cluster_control.js): 0 = standard (the whole HUD
// for video), else 30..85 % of the HUD's width; moved from the centre by up to 400 px
const HUD_PCT = { min: 30, max: 85 }, HUD_MOVE_MAX = 400;
const HUD_TOP = 0.21;   // the HUD card's top, as a share of the HUD's height (800x480: y 100)


/* The settings as kept: every key known, every value one of its choices (anything else: the default). */
function clean(s) {
    const o = s && typeof s === 'object' ? s : {};
    // 1.0.x kept one source and where it showed (show: cluster / hud / both): the same, per display
    let cl = o.cluster, hu = o.hud;
    if (cl === undefined && hu === undefined && (o.source !== undefined || o.show !== undefined)) {
        const src = SOURCES.indexOf(o.source) >= 0 ? o.source : 'map', show = ['cluster', 'hud', 'both'].indexOf(o.show) >= 0 ? o.show : 'cluster';
        cl = show === 'hud' ? 'off' : src;
        hu = show === 'cluster' ? 'off' : src;
    }
    return {
        cluster: SOURCES.indexOf(cl) >= 0 ? cl : DEFAULTS.cluster,
        hud: SOURCES.indexOf(hu) >= 0 ? hu : DEFAULTS.hud,
        size: SIZES.indexOf(o.size) >= 0 ? o.size : DEFAULTS.size,
        card: CARDS.indexOf(o.card) >= 0 ? o.card : DEFAULTS.card,
        hud_card: typeof o.hud_card === 'boolean' ? o.hud_card : DEFAULTS.hud_card,
        hud_pct: Number(o.hud_pct) === 0 || o.hud_pct === undefined ? 0 : clampInt(o.hud_pct, HUD_PCT.min, HUD_PCT.max, 0),
        hud_x: clampInt(o.hud_x, -HUD_MOVE_MAX, HUD_MOVE_MAX, 0),
        hud_y: clampInt(o.hud_y, -HUD_MOVE_MAX, HUD_MOVE_MAX, 0),
        ring_inset: clampInt(o.ring_inset, -60, 60, 0),
    };
}

/* The full-size rect, from layout.json's "full" where it is sane (inside the panel, at least 320x240), else FULL. */
function fullRect(conf) {
    const f = conf && conf.full;
    if (!f) return Object.assign({}, RING_RECT);   // 1.1.0: inside the rings
    const r = {
        x: even(clampInt(f.x, 0, PANEL.w - 320, FULL.x)), y: even(clampInt(f.y, 0, PANEL.h - 240, FULL.y)),
        w: even(clampInt(f.w, 320, PANEL.w, FULL.w)), h: even(clampInt(f.h, 240, PANEL.h, FULL.h)),
    };
    if (r.x + r.w > PANEL.w) r.w = even(PANEL.w - r.x);
    if (r.y + r.h > PANEL.h) r.h = even(PANEL.h - r.y);
    return r;
}

/* The part of the map (MAP) shown in rect, cut to rect's shape around the map's centre: the phone keeps its car
 * arrow in a narrow strip down the middle, so the sides are what goes. */
function mapPart(rect) {
    const ar = rect.w / rect.h, mar = MAP.w / MAP.h;
    if (ar >= mar) {   // wider than the map: its full width, a band of its height (never under 32 rows)
        const h = Math.max(32, even(MAP.w / ar));
        // 1.1.0: the band low in the map (8 rows above its bottom), as the phone draws the car low: a middle band
        // left the position arrow at the rect's bottom edge, under the cluster's bottom bar
        return { src_x: 0, src_y: even(Math.max(0, MAP.h - h - 8)), src_w: MAP.w, src_h: h };
    }
    const w = Math.max(64, Math.floor(MAP.h * ar / 4) * 4);
    return { src_x: even((MAP.w - w) / 2), src_y: 0, src_w: w, src_h: MAP.h };
}

/* A picture vw x vh fitted inside box, centred, black bars left over (even x and y). */
function fit(vw, vh, box) {
    if (!(vw > 0 && vh > 0)) return Object.assign({}, box);
    const k = Math.min(box.w / vw, box.h / vh);
    const w = even(vw * k), h = even(vh * k);
    return { x: even(box.x + (box.w - w) / 2), y: even(box.y + (box.h - h) / 2), w: w, h: h };
}

/* The HUD's size from the renderer's hello ("map:1088x480,panel:1920x720,hud:800x480"); 800x480 when not said. */
function hudSize(targets) {
    const m = /(?:^|,)hud:(\d+)x(\d+)/.exec(String(targets || ''));
    return m ? { w: Number(m[1]), h: Number(m[2]) } : { w: 800, h: 480 };
}

/* A rect moved by (dx, dy) and kept whole inside the HUD. */
function keepIn(r, hud, dx, dy) {
    const x = Math.max(0, Math.min(hud.w - r.w, r.x + (dx || 0))), y = Math.max(0, Math.min(hud.h - r.h, r.y + (dy || 0)));
    return { x: Math.floor(x / 2) * 2, y: Math.floor(y / 2) * 2, w: r.w, h: r.h };
}

/* The box on the HUD that BCS TUBE's picture fits in: the whole HUD at the standard size, else hud_pct of its width
 * (and height), centred, moved by hud_x / hud_y and kept inside. */
function hudBox(hud, s) {
    const c = clean(s);
    if (!c.hud_pct) return keepIn({ x: 0, y: 0, w: hud.w, h: hud.h }, hud, 0, 0);
    const w = even(hud.w * c.hud_pct / 100), h = even(hud.h * c.hud_pct / 100);
    return keepIn({ x: even((hud.w - w) / 2), y: even((hud.h - h) / 2), w: w, h: h }, hud, c.hud_x, c.hud_y);
}

/* The turn card on the HUD: the top middle, half as big again on the standard 800x480 HUD; moved with the HUD's
 * place (s.hud_x / hud_y), kept inside. */
function hudCard(hud, s) {
    const k = hud.w >= 800 ? 1.5 : 1;
    const w = even(CARD.w * k), h = even(CARD.h * k);
    const c = clean(s);
    // 1.0.3: lower than the HUD's top edge: on the car (M5, 800x480) the strip at y 96 showed and the card at y 6
    // did not, the top of the HUD's picture being outside what it projects
    return keepIn({ x: even((hud.w - w) / 2), y: even(hud.h * HUD_TOP), w: w, h: h }, hud, c.hud_x, c.hud_y);
}

/* The ETA strip (BCS NAV 1.0.2): at the bottom of the full rect, as big as the card is there. */
function fullEta(rect) {
    // 1.0.4: right under the card at the top, as on the normal map, the bottom kept clear of the position arrow
    const c = fullCard(rect, 'top'), w = c.w, h = even(CARD.etaH * c.w / CARD.w);
    return { x: c.x, y: c.y + c.h + 6, w: w, h: h };
}
/* On the HUD: under the card, as the card moves with the HUD's place. */
function hudEta(hud, s) {
    const c = hudCard(hud, s), k = c.w / CARD.w, h = even(CARD.etaH * k);
    return keepIn({ x: c.x, y: c.y + c.h + 6, w: c.w, h: h }, hud, 0, 0);
}

/* The turn card in full size: top (two lines) or bottom (compact, one line), centred in the full rect. */
function fullCard(rect, where) {
    const k = 1.4, w = even(CARD.w * k);   // 1.0.4: bigger (1.25 before)
    if (where === 'bottom') {
        const h = even(CARD.compactH * k);
        return { x: even(rect.x + (rect.w - w) / 2), y: even(rect.y + rect.h - h - 24), w: w, h: h, compact: true };
    }
    const h = even(CARD.h * k);
    return { x: even(rect.x + (rect.w - w) / 2), y: even(rect.y + 16), w: w, h: h, compact: false };
}

/*
 * What to draw now. in:
 *   s        the settings (clean())
 *   locked   the BCS remote lock (the Store's) is on: nothing at all
 *   parked   the app says the car stands still (a fresh heartbeat): video may show
 *   video    {w, h} while BCS TUBE's picture is coming (frames moving), else null
 *   card     the guidance card {kind, rgba...} while the navigation guides, else null
 *   targets  the renderer's hello targets
 *   conf     layout.json
 * Returns { full: rect|null, host: {rect, part}|null, fullCard: rect|null, hudCard: rect|null,
 *           video: [{target, rect}], wantVideo: bool, why: '' | a reason video is not shown }.
 */
function plan(input) {
    const s = clean(input.s), out = { full: null, host: null, ring: null, fullCard: null, fullEta: null, hudCard: null, hudEta: null, video: [], wantVideo: false, why: '' };
    if (input.locked) return out;
    const rect = fullRect(input.conf);
    const hud = hudSize(input.targets);
    const anyVideo = s.cluster === 'video' || s.hud === 'video';
    // video: BCS TUBE's picture, parked only (the cluster and the HUD are in the driver's view)
    let video = false;
    if (anyVideo) {
        out.wantVideo = !!input.parked;
        if (!input.parked) out.why = 'parked';
        else if (!input.video) out.why = 'novideo';
        else video = true;
    }
    // the cluster
    if (s.cluster === 'video' && video) {
        if (s.size === 'full') { out.full = rect; out.ring = rect; out.video.push({ target: 'panel', rect: fit(input.video.w, input.video.h, rect) }); }
        else out.video.push({ target: 'map', rect: fit(input.video.w, input.video.h, { x: 0, y: 0, w: MAP.w, h: MAP.h }) });
    } else if (s.cluster === 'map' && s.size === 'full') {
        out.full = rect;
        out.ring = rect;   // 1.1.0: the map inside the rings
        out.host = { rect: rect, part: mapPart(rect) };
        if (s.card !== 'off' && input.card) { out.fullCard = fullCard(rect, 'top'); out.fullEta = fullEta(rect); }
    }
    // the HUD: BCS TUBE's picture there, or (map) the card over BCS NAV Map's HUD map / on its own
    if (s.hud === 'video' && video) out.video.push({ target: 'hud', rect: fit(input.video.w, input.video.h, hudBox(hud, s)) });
    else if (s.hud !== 'video' && s.hud_card && input.card && (s.hud === 'map' || s.cluster === 'map')) {
        out.hudCard = hudCard(hud, s);
        out.hudEta = hudEta(hud, s);
    }
    return out;
}

module.exports = { PANEL, MAP, FULL, RING, RING_RECT, RING_FS, WINDOWS, ringUniforms, inRing, VIGNETTE, vignette, CARD, SOURCES, SIZES, CARDS, DEFAULTS, clean, fullRect, mapPart, fit, hudSize, hudBox, hudCard, hudEta, fullCard, fullEta, plan, HUD_PCT, HUD_MOVE_MAX };
