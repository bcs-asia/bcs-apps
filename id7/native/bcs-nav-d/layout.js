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
const MAP = { w: 1088, h: 480 };   // the KOMBI's map slot (target 'map')
/* BCS NAV 1.3.0, from Cockpit+ (Hyperionism/idrive7-cockpit-plus, overlay_renderer.js _fullviewHostRect): the phone's
 * cluster stream is 1632x720 (bcs-nav-map's tex_size; its safe area 560x500+536+110 in the middle); full size hosts
 * it on the panel at FULLVIEW, the rows above and below the dials' contour cut off at the source (no upload or shading
 * for them), drawn through the renderer's KOMBI4 dial mask (mask_mode 1) so the cluster's own dials show round it. */
const STREAM = { w: 1632, h: 720 };
const FULLVIEW = { x: 144, y: 76, w: 1632, h: 540 };
/* 1.3.1: the part in the hosted target's own pixels (the renderer's 'map' target, 1088x480 on the KOMBI; its
 * texture may be 1632x720, but a host's src is the target's), as Cockpit+'s _fullviewHostRect: rows 76-616 of 720.
 * 1.3.0 sent the stream's 1632x540 and the renderer refused it (outside the 1088x480 target). */
function fullviewPart(targets) {
    const m = /(?:^|,)map:(\d+)x(\d+)/.exec(String(targets || ''));
    const w = m ? Number(m[1]) : MAP.w, h = m ? Number(m[2]) : MAP.h;
    const y = Math.max(0, Math.min(h - 32, Math.floor(h * 76 / 720) & ~1));
    return { src_x: 0, src_y: y, src_w: w, src_h: Math.max(32, Math.min(h - y, Math.floor(h * 540 / 720) & ~1)) };
}
const FULLVIEW_PART = fullviewPart('');
/* 1.8.16: ACC: as full size, but the part round the phone's position arrow alone, in the left dial: the renderer's mask 4
 * (the dials' contour, faded out before the middle). Sized 1:1 with full size; the arrow (the stream's middle) at x 546,
 * the speed and driving mode left of it (vitals.js), the card over the road ahead's top, the arrival line at the foot. */
const ACCVIEW = { x: 146, y: 76, w: 600, h: 540 };
function accPart(targets) {
    const p = fullviewPart(targets), k = p.src_w / 1088, w = Math.round(400 * k / 4) * 4;
    return { src_x: Math.round(280 * k / 4) * 4, src_y: p.src_y, src_w: w, src_h: p.src_h };
}
const ACC_MID = 500;
function accCard(cardH) { const k = 1.15, w = even(CARD.w * k); return { x: even(ACC_MID - w / 2), y: 196, w: w, h: even((cardH || CARD.h) * k), compact: false }; }
function accEta() { const k = 0.95, w = even(CARD.w * k); return { x: even(ACC_MID - w / 2), y: 566, w: w, h: even(CARD.etaH * k) }; }
/* the mask's fade at the edges (Cockpit+'s tight / normal / wide); 1.3.0's default tight: 1.2's 52 px looked dark
 * over the dials on the car */
const EDGES = { tight: 36, normal: 52, wide: 84 };
// the middle of the panel, between the speedometer (left) and the rev counter / media dial (right); the map's own
// slot is 1088 wide at x 416, so full size keeps the same width and takes the height
// 1.0.3: inside the meter (M5, 1.0.2 on the car): clear of both dials' arcs at the top, and above the bottom bar
// (time, road, drive mode), which 1.0.2's 416,40 1088x640 covered; its edges fade into the meter (vignette)
const FULL = { x: 440, y: 70, w: 1040, h: 560 };
/*
 * Full size (1.2.0): the map over the middle of the cluster between the two dials, its edges fading into BMW's
 * dials along the KOMBI4 shape Cockpit+ (Hyperionism/idrive7-cockpit-plus, GPL-3.0, native/fullview-patch.js, its
 * "mask mode 1": checked on cars) fits there. The map is hosted on the panel in RING_RECT; an effect layer over it
 * erases ("destination out") by one minus that shape's alpha, so the cluster's own dials show outside it. The
 * shape: panel pixels, symmetric about x 960; half its width 808 px at y 360 narrowing above and below (Cockpit+'s
 * polynomials), its top 86 px (112 at the sides), its bottom 606; feathered RING_FEATHER px (their default 52).
 * 1.1.0's own polygon (measured from photos) and its window over the digital speed are gone: on the car the
 * window showed as a black box (the cluster draws nothing there in map view) and the polygon reached into the
 * speedometer.
 */
/* 1.2.1: a 20 px fade (Cockpit+'s 52 ran dark over the dials' numbers, the cluster black behind it) and the shape
 * taken in RING_BASE_INSET px all round, clear of the numbers (measured on the car's photos 2026-12-16); the app's
 * smaller / bigger keys move it from there (ring_inset). */
const RING_FEATHER = 20;
const RING_BASE_INSET = 64;
const RING_RECT = { x: 152, y: 86, w: 1616, h: 520 };
/* 1.2.1: windows where the cluster draws its own side displays (the left: the digital speed; the right: the info the
 * BC button pages: media, range, consumption), measured from the car's photos (2026-12-16), so those show through
 * the map ("sides": on by default). x, y, w, h on the panel; each rounded and feathered WIN_FEATHER px. */
const WINDOWS = [];   // 1.3.0: none (they showed black on the car: the cluster draws nothing under a full-size picture)
const WIN_FEATHER = 14;
const RING = [];   // 1.1.0's polygon: none now (kept for the exports)
/* Cockpit+'s mask alpha at panel pixel (x, y) (feather f, the shape grown by -inset px): 1 the map, 0 the dials.
 * The same as RING_FS (for the tests and the mockups); without Cockpit+'s day boost (it reads the map's colour,
 * which an effect layer cannot). */
function ringAlpha(x, y, f, inset, sides) {
    f = Math.min(160, Math.max(12, f || RING_FEATHER));
    inset = (inset || 0) + RING_BASE_INSET;
    const smin = (a, b, k) => { const h = Math.min(1, Math.max(0, 0.5 + 0.5 * (b - a) / k)); return b + (a - b) * h - k * h * (1 - h); };
    const ss = (e0, e1, v) => { const t = Math.min(1, Math.max(0, (v - e0) / (e1 - e0))); return t * t * (3 - 2 * t); };
    const ax = Math.abs(x - 960);
    let halfW, inv;
    if (y <= 360) {
        const u = Math.min(1.4, Math.max(0, (360 - y) / 237));
        halfW = 808 + u * (-42.11 + u * (-230.84 + u * (172.68 - 157.64 * u)));
        inv = Math.min(1, Math.max(0.25, 0.9935 + u * (-0.4654 - 0.1617 * u)));
    } else {
        const v = Math.min(1.4, Math.max(0, (y - 360) / 239));
        halfW = 808 + v * (-30.44 + v * (-144.06 + 18.44 * v));
        inv = Math.min(1, Math.max(0.6, 1.0045 + v * (-0.3488 + 0.0061 * v)));
    }
    const sdSide = (ax - halfW + inset) * inv;
    const tTop = Math.min(1.4, ax / 560), sdTop = 86 + 26 * tTop * tTop - y + inset;
    const tBot = Math.min(1, ax / 560), sdBot = y - (606 - 8 * tBot * tBot) + inset;
    const fTop = Math.min(92, Math.max(12, f * 0.85)), fBot = Math.min(64, Math.max(12, f * 0.85));
    let nd = -smin(-(sdSide / f), -(sdTop / fTop), 0.45);
    nd = -smin(-nd, -(sdBot / fBot), 0.45);
    let keep = 1 - ss(-1, 0, nd);
    if (sides !== false)
        WINDOWS.forEach((w) => {
            const hx = w[2] / 2, hy = w[3] / 2, qx = Math.abs(x - (w[0] + hx)) - hx + 18, qy = Math.abs(y - (w[1] + hy)) - hy + 18;
            const d = Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - 18;   // rounded box, r 18
            keep *= ss(-WIN_FEATHER, 0, d);
        });
    return keep;
}
/* The erasing effect's fragment shader: alpha one minus ringAlpha; drawn with "destination out" blending (zero,
 * one minus source alpha). */
const RING_FS = [
    'precision highp float;',
    'varying vec2 v_uv;',
    'uniform vec2 u_org;',
    'uniform vec2 u_size;',
    'uniform float u_feather;',
    'uniform float u_inset;',
    'uniform vec4 u_win[2];',
    'uniform float u_sides;',
    'float smin_m(float a, float b, float k) {',
    '    float h = clamp(0.5 + 0.5 * (b - a) / k, 0.0, 1.0);',
    '    return mix(b, a, h) - k * h * (1.0 - h);',
    '}',
    'void main() {',
    '    vec2 p = u_org + v_uv * u_size;',
    '    float f = clamp(u_feather, 12.0, 160.0);',
    '    float ax = abs(p.x - 960.0);',
    '    float halfW;',
    '    float inv;',
    '    if (p.y <= 360.0) {',
    '        float u = clamp((360.0 - p.y) * (1.0 / 237.0), 0.0, 1.4);',
    '        halfW = 808.0 + u * (-42.11 + u * (-230.84 + u * (172.68 - 157.64 * u)));',
    '        inv = clamp(0.9935 + u * (-0.4654 - 0.1617 * u), 0.25, 1.0);',
    '    } else {',
    '        float v = clamp((p.y - 360.0) * (1.0 / 239.0), 0.0, 1.4);',
    '        halfW = 808.0 + v * (-30.44 + v * (-144.06 + 18.44 * v));',
    '        inv = clamp(1.0045 + v * (-0.3488 + 0.0061 * v), 0.60, 1.0);',
    '    }',
    '    float sdSide = (ax - halfW + u_inset) * inv;',
    '    float tTop = clamp(ax * (1.0 / 560.0), 0.0, 1.4);',
    '    float sdTop = 86.0 + 26.0 * tTop * tTop - p.y + u_inset;',
    '    float tBot = clamp(ax * (1.0 / 560.0), 0.0, 1.0);',
    '    float sdBot = p.y - (606.0 - 8.0 * tBot * tBot) + u_inset;',
    '    float fTop = clamp(f * 0.85, 12.0, 92.0);',
    '    float fBot = clamp(f * 0.85, 12.0, 64.0);',
    '    float nd = -smin_m(-(sdSide / f), -(sdTop / fTop), 0.45);',
    '    nd = -smin_m(-nd, -(sdBot / fBot), 0.45);',
    '    float keep = 1.0 - smoothstep(-1.0, 0.0, nd);',
    '    for (int i = 0; i < 2; i++) {',
    '        vec2 hw = u_win[i].zw * 0.5;',
    '        vec2 q = abs(p - (u_win[i].xy + hw)) - hw + 18.0;',
    '        float d = length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - 18.0;',
    '        keep *= mix(1.0, smoothstep(-' + WIN_FEATHER.toFixed(1) + ', 0.0, d), u_sides);',
    '    }',
    '    gl_FragColor = vec4(0.0, 0.0, 0.0, 1.0 - keep);',
    '}',
].join('\n');
/* The uniforms for RING_FS over a rect; inset: px the shape is shrunk by (negative: grown). */
function ringUniforms(rect, inset, sides) {
    const win = [];
    WINDOWS.forEach((w) => win.push(w[0], w[1], w[2], w[3]));
    while (win.length < 8) win.push(0);   // the shader's u_win[2], unused with u_sides 0
    return { u_org: [rect.x, rect.y], u_size: [rect.w, rect.h], u_feather: [RING_FEATHER],
        u_inset: [clampInt(inset, -60, 60, 0) + RING_BASE_INSET], u_win: { v: win, type: 'vec4' }, u_sides: [sides === false ? 0 : 1] };
}
/* The map shows there (more than half). */
function inRing(x, y, inset, sides) {
    return ringAlpha(x, y, RING_FEATHER, inset, sides) > 0.5;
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
const CARD = { w: 360, h: 56, compactH: 34, etaH: 30, maxH: 200 };   // 1.8.19: 200 (the HUD's card with Waze's lanes)   // the card and the ETA strip (bcs-nav-map turn_card.h)

const SOURCES = ['map', 'video', 'off'];   // 1.1.0: each display has its own: the cluster's, the HUD's
const SIZES = ['normal', 'full', 'acc'];   // acc (1.8.16): the map in the left dial, BMW's own middle (its assistance view) free
const CARDS = ['top', 'bottom', 'off'];
const DEFAULTS = { cluster: 'map', hud: 'off', size: 'normal', card: 'top', hud_card: true, hud_pct: 0, hud_x: 0, hud_y: 0, ring_inset: 0, sides: false, edge: 'wide', vitals: true };
// the HUD's size and place, as BCS NAV Map keeps its HUD map (waze_cluster_control.js): 0 = standard (the whole HUD
// for video), else 30..85 % of the HUD's width; moved from the centre by up to 400 px
const HUD_PCT = { min: 30, max: 85 }, HUD_MOVE_MAX = 400;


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
        sides: false,   // 1.3.0: no side windows (the cluster draws nothing under a full-size map: black boxes on the car)
        edge: 'wide',   // 1.8.3: the one left (it was a choice)
        vitals: true,   // 1.6.0: always (1.4.0's switch is gone)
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

/* The turn card and the arrival line on the HUD (bcs-nav-map's render_hud_card: both against x HUD_CARD_W of their
 * pictures). Where, measured on the car's photos (800x480): the windscreen shows x 120 to 682 (the frame's corners,
 * 2026-12-17, 1.8.2) and y to about 375; BMW's speed and its unit x 215-346, y 329-374, a line over it at y 328.
 *   the turn   its foot at y 326, over that line whatever its width
 *   the time   1.8.3: in the bottom right corner, right of the speed (from x 356), its middle at y 358 (1.8.8; 348 before)
 * 1.8.8: a turn that stays right of the speed stands 10 px lower.
 * Both end at x 670, 12 px inside what shows. hud_pct (57: as big as its pixels; 1.8.8: 85, the biggest, the standard) scales them from that corner (the time never so
 * big that it reaches the speed); hud_x / hud_y move them, never further right or down. ink: how wide the time is. */
const HUD_BOTTOM = 0.679, HUD_RIGHT = 0.8375, HUD_LEFT = 0.15, HUD_FREE = 0.445, HUD_ETA_MID = 0.746, HUD_LOW = 0.7, HUD_FULL = 85, HUD_CARD_W = 300;
const hudScale = (hud, c) => (hud.w >= 800 ? 1 : 0.75) * (c.hud_pct || HUD_FULL) / 57;
const hudUp = (hud, c, y) => Math.max(0, even(y + Math.min(0, c.hud_y)));
function hudCard(hud, s, cardH, ink) {
    const c = clean(s), k = hudScale(hud, c), w = even(CARD.w * k), h = even((cardH || CARD.h) * k);
    const right = hud.w * HUD_RIGHT, seen = (ink || HUD_CARD_W) * k;
    const end = Math.min(right, Math.max(hud.w * HUD_LEFT + seen, right + c.hud_x));
    const foot = end - seen >= hud.w * HUD_FREE ? HUD_LOW : HUD_BOTTOM;
    return { x: even(end - HUD_CARD_W * k), y: hudUp(hud, c, hud.h * foot - h), w: w, h: h, k: k };
}
function hudEta(hud, s, ink) {
    const c = clean(s), right = hud.w * HUD_RIGHT, free = hud.w * HUD_FREE;
    const k = Math.min(hudScale(hud, c), (right - free) / Math.max(1, ink)), h = even(HUD_ETA_H * k);
    const end = Math.min(right, Math.max(free + ink * k, right + c.hud_x));
    return { x: even(end - HUD_CARD_W * k), y: hudUp(hud, c, hud.h * HUD_ETA_MID - h / 2), w: even(CARD.w * k), h: h, k: k };
}
/* 1.8.33: beside BCS CLUSTER's HUD gauges, which stand between y 140 and 326 on 800x480 (smaller HUDs: the whole of it scaled, centred,
 * as BCS CLUSTER does). The room left is right of BMW's speed under them: x 356 to 670, y 330 to 374. There, in one row, the arrival
 * time and right of it the turn. A card too high or wide for it (lanes, a road in several lines, an exit's sign) stands in the corner
 * above the time instead: tall, and BCS CLUSTER takes its coolant away from there. corner: { x, y }, how far left and up that goes, in the
 * HUD's pixels, as BCS CLUSTER says. The HUD's size setting (hud_pct) makes them smaller still, its place does not count here. */
const SMALL = { left: 356, right: 670, foot: 374, k: 0.82, row: 46, gap: 18, mid: 353, tallFoot: 345, tallMid: 360, tallK: 0.95, least: 0.72 };
function hudSmall(hud, s, card, corner) {
    const z = Math.min(hud.w / 800, hud.h / 480), ox = (hud.w - 800 * z) / 2, R = SMALL, X = (v) => ox + v * z;
    const m = Math.min(1, (clean(s).hud_pct || HUD_FULL) / HUD_FULL) * z, turn = card.hudTurn, eta = card.hudEta, out = { tall: false, hudCard: null, hudEta: null };
    // foot: its last row's place; end: the words' right end
    const put = (pic, h, k, end, foot) => ({ x: even(end - HUD_CARD_W * k), y: even(foot - h * k), w: even(CARD.w * k), h: even(h * k), k: k });
    const w = turn ? turn.ink * R.k * m : 0, room = X(R.right) - (turn ? w + R.gap * z : 0) - X(R.left);
    const fits = (px) => Math.min(R.k * m, room / Math.max(1, px));
    out.tall = !!turn && (card.hudH * R.k * m > R.row * z || w > X(R.right) - X(R.left) || (!!eta && fits(eta.ink) < R.least * m));
    if (out.tall) {
        const left = Math.max(X(R.left), corner.x), top = Math.max(0, Math.min(corner.y, (R.tallFoot - 40) * z)), foot = (eta ? R.tallFoot : R.foot) * z;
        out.hudCard = put(turn, card.hudH, Math.min(R.tallK * m, (X(R.right) - left) / Math.max(1, turn.ink), (foot - top) / card.hudH), X(R.right), foot);
    } else if (turn) out.hudCard = put(turn, card.hudH, R.k * m, X(R.right), R.foot * z);
    if (eta) {
        const k = out.tall ? Math.min(R.tallK * m, (X(R.right) - X(R.left)) / Math.max(1, eta.ink)) : fits(eta.ink);
        out.hudEta = put(eta, HUD_ETA_H, k, out.tall || !turn ? X(R.right) : X(R.right) - w - R.gap * z, (out.tall ? R.tallMid : R.mid) * z + HUD_ETA_H * k / 2);
    }
    return out;
}
const HUD_ETA_H = 32;   // its picture's rows: the arrival line's 24 and 4 over and under it

/* 1.8.3: one of them as it is drawn: rows y0 to y1 of the card file's picture, pad rows over and under, in h. dark: over
 * the phone's map a black plate behind the words, as wide as they are and soft at its edge - black is no light on a
 * HUD, so it only takes the map's roads and names away from behind them. { px, ink: their width } */
function hudPicture(rgba, y0, y1, pad, dark) {
    const W = CARD.w, h = y1 - y0 + 2 * pad, px = Buffer.alloc(W * h * 4);
    rgba.copy(px, pad * W * 4, y0 * W * 4, y1 * W * 4);
    let l = W, r = -1, t = h, b = -1;
    for (let y = 0; y < h; y++)
        for (let x = 0; x < W; x++) if (px[(y * W + x) * 4 + 3] > 40) { if (x < l) l = x; if (x > r) r = x; if (y < t) t = y; b = y; }
    if (r < 0) return null;
    if (dark) {
        const PAD = 9, SOFT = 6, RAD = 10;
        const cx = (l + r + 1) / 2, cy = (t + b + 1) / 2, hw = (r - l + 1) / 2 + PAD, hh = (b - t + 1) / 2 + PAD;
        for (let y = 0; y < h; y++)
            for (let x = Math.max(0, l - PAD); x <= Math.min(W - 1, r + PAD); x++) {
                const dx = Math.abs(x + 0.5 - cx) - hw + RAD, dy = Math.abs(y + 0.5 - cy) - hh + RAD;
                const d = RAD - Math.hypot(Math.max(dx, 0), Math.max(dy, 0)) - Math.min(Math.max(dx, dy), 0);   // inside: over 0
                const p = Math.max(0, Math.min(1, d / SOFT)), i = (y * W + x) * 4, a = px[i + 3] / 255, o = a + p * (1 - a);
                if (o <= 0) continue;
                for (let j = 0; j < 3; j++) px[i + j] = Math.round(px[i + j] * a / o);
                px[i + 3] = Math.round(255 * o);
            }
    }
    return { px: px, ink: HUD_CARD_W - l };
}

/* The ETA strip in full size. 1.8.2: at the map's foot, under the phone's own position arrow (its lower end at about
 * y 546 on the car's photo) and above the cluster's bottom bar; 1.0.4-1.8.1 had it under the card, which is higher now. */
const FULL_ETA_Y = 558, MAP_ETA_Y = 410;
function fullEta(rect) {
    const c = fullCard(rect, 'top');
    return { x: c.x, y: FULL_ETA_Y, w: c.w, h: even(CARD.etaH * c.w / CARD.w) };
}
/* The turn card in full size: top (two lines) or bottom (compact, one line), centred in the full rect. */
function fullCard(rect, where, cardH) {
    const k = 1.4, w = even(CARD.w * k);   // 1.0.4: bigger (1.25 before)
    if (where === 'bottom') {
        const h = even(CARD.compactH * k);
        return { x: even(rect.x + (rect.w - w) / 2), y: even(rect.y + rect.h - h - 24), w: w, h: h, compact: true };
    }
    const h = even((cardH || CARD.h) * k);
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
 *   beside   1.8.33: BCS CLUSTER's HUD gauges are up: { x, y } (hudSmall), else null
 *   mapLive  false: the phone sends no map (clusterd.js readMap): full size puts nothing on the panel
 * Returns { full: rect|null, host: {rect, part}|null, fullCard: rect|null, hudCard: rect|null,
 *           video: [{target, rect}], wantVideo: bool, why: '' | a reason video is not shown }.
 */
function plan(input) {
    const s = clean(input.s), out = { full: null, host: null, ring: null, fullCard: null, fullEta: null, mapCard: null, mapEta: null, hudCard: null, hudEta: null, tube: null, video: [], wantVideo: false, why: '', hudTall: false };
    if (input.locked) return out;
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
        if (s.size !== 'normal') {
            // 1.8.3: as the phone's map: the same place through the same dial mask (its own erasing effect painted a
            // black box over the dials on the car, 2026-12-17)
            out.full = Object.assign({}, FULLVIEW);
            out.host = { rect: Object.assign({}, FULLVIEW), part: fullviewPart(input.targets), mask_mode: 1, mask_feather: EDGES[s.edge] };
            out.tube = Object.assign({}, FULLVIEW);
        }
        else out.video.push({ target: 'map', rect: fit(input.video.w, input.video.h, { x: 0, y: 0, w: MAP.w, h: MAP.h }) });   // the slot
    } else if (s.cluster === 'map' && s.size === 'full' && input.mapLive !== false) {
        // 1.6.0: only while the phone's map is live: any layer on the panel makes the cluster take its own right side
        // (the BC button's display, slot 0x200) off, so with no map nothing of ours may be there
        // 1.3.0: Cockpit+'s full view: the 1632x720 stream hosted at FULLVIEW through the renderer's dial mask
        out.full = Object.assign({}, FULLVIEW);
        out.host = { rect: Object.assign({}, FULLVIEW), part: fullviewPart(input.targets), mask_mode: 1, mask_feather: EDGES[s.edge] };
        // 1.3.1: under the cluster's M logo (top middle; the card's top over it on the car): 36 px lower
        const cardBox = { x: 560, y: 86 + 36, w: 800, h: 520 };   // the middle the mask keeps whole
        if (s.card !== 'off' && input.card) { out.fullCard = fullCard(cardBox, 'top', input.card.h); out.fullEta = fullEta(cardBox); }
    }
    else if (s.cluster === 'map' && s.size === 'acc' && input.mapLive !== false) {
        out.full = Object.assign({}, ACCVIEW);
        out.host = { rect: Object.assign({}, ACCVIEW), part: accPart(input.targets), mask_mode: 4, mask_feather: EDGES.normal };
        if (s.card !== 'off' && input.card) { out.fullCard = accCard(input.card.h); out.fullEta = accEta(); }
    }
    // 1.3.1: normal size: BCS NAV Map draws its own card on the map; when only the guide has a turn (the navigation's,
    // read by bcs-nav-guide: full size and the HUD showed it, the normal map did not), it is drawn here, where BCS NAV
    // Map's would be (as big, its top 50 px down the map, under the cluster's M logo), the ETA strip under it
    // 1.3.2: whatever its source (BCS NAV Map's own card did not show on the normal map on the car; it no longer
    // draws one: turn_card_draw 0, its card.json read here)
    if (s.cluster === 'map' && s.size === 'normal' && s.card !== 'off' && input.card) {
        const k = 1.35, w = even(CARD.w * k), h = even((input.card.h || CARD.h) * k);
        out.mapCard = { x: 544 - w / 2, y: 50, w: w, h: h, compact: false };   // centred as BCS NAV Map's (x 364 + 180)
        out.mapEta = { x: out.mapCard.x, y: MAP_ETA_Y, w: w, h: even(CARD.etaH * k) };
    }
    // the HUD: BCS TUBE's picture there, or (map) the card over BCS NAV Map's HUD map / on its own
    if (s.hud === 'video' && video) out.video.push({ target: 'hud', rect: fit(input.video.w, input.video.h, hudBox(hud, s)) });
    else if (s.hud !== 'video' && s.hud_card && input.card && (s.hud === 'map' || s.cluster === 'map')) {
        const c = input.card;
        if (input.beside && (c.hudTurn || c.hudEta)) { const b = hudSmall(hud, s, c, input.beside); out.hudCard = b.hudCard; out.hudEta = b.hudEta; out.hudTall = b.tall; return out; }
        if (c.hudTurn || !c.hudEta) out.hudCard = hudCard(hud, s, c.hudH, c.hudTurn ? c.hudTurn.ink : 0);
        if (c.hudEta) out.hudEta = hudEta(hud, s, c.hudEta.ink);
    }
    return out;
}

module.exports = { PANEL, MAP, STREAM, FULLVIEW, FULLVIEW_PART, fullviewPart, ACCVIEW, accPart, EDGES, FULL, RING, RING_RECT, RING_FS, WINDOWS, ringUniforms, ringAlpha, inRing, VIGNETTE, vignette, CARD, SOURCES, SIZES, CARDS, DEFAULTS, clean, fullRect, mapPart, fit, hudSize, hudBox, hudCard, hudEta, hudSmall, SMALL, hudPicture, HUD_ETA_H, HUD_CARD_W, fullCard, fullEta, plan, HUD_PCT, HUD_MOVE_MAX };
