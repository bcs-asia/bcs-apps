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
 * Full size: BCS NAV draws a black backdrop on the panel between the two dials (FULL) and hosts the map there
 * (bcs-nav-render PROTOCOL.md "Hosting from layers"), with our own turn card on top. The dials stay: only the
 * middle of the panel is drawn. Note: the cluster itself takes its media widget off screen whenever the panel is
 * shown (seen on cars by the renderer's author); that is the cluster's own rule, not ours.
 */

const PANEL = { w: 1920, h: 720 };
const MAP = { w: 1088, h: 480 };
// the middle of the panel, between the speedometer (left) and the rev counter / media dial (right); the map's own
// slot is 1088 wide at x 416, so full size keeps the same width and takes the height
// 1.0.3: inside the meter (M5, 1.0.2 on the car): clear of both dials' arcs at the top, and above the bottom bar
// (time, road, drive mode), which 1.0.2's 416,40 1088x640 covered; its edges fade into the meter (vignette)
const FULL = { x: 440, y: 70, w: 1040, h: 560 };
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

const SOURCES = ['map', 'video', 'off'];
const SHOWS = ['cluster', 'hud', 'both'];
const SIZES = ['normal', 'full'];
const CARDS = ['top', 'bottom', 'off'];
const DEFAULTS = { source: 'map', show: 'cluster', size: 'normal', card: 'top', hud_card: true, hud_pct: 0, hud_x: 0, hud_y: 0 };
// the HUD's size and place, as BCS NAV Map keeps its HUD map (waze_cluster_control.js): 0 = standard (the whole HUD
// for video), else 30..85 % of the HUD's width; moved from the centre by up to 400 px
const HUD_PCT = { min: 30, max: 85 }, HUD_MOVE_MAX = 400;
const HUD_TOP = 0.21;   // the HUD card's top, as a share of the HUD's height (800x480: y 100)

const even = (n) => Math.round(n / 2) * 2;
const clampInt = (v, lo, hi, d) => (Number.isFinite(Number(v)) ? Math.max(lo, Math.min(hi, Math.round(Number(v)))) : d);

/* The settings as kept: every key known, every value one of its choices (anything else: the default). */
function clean(s) {
    const o = s && typeof s === 'object' ? s : {};
    return {
        source: SOURCES.indexOf(o.source) >= 0 ? o.source : DEFAULTS.source,
        show: SHOWS.indexOf(o.show) >= 0 ? o.show : DEFAULTS.show,
        size: SIZES.indexOf(o.size) >= 0 ? o.size : DEFAULTS.size,
        card: CARDS.indexOf(o.card) >= 0 ? o.card : DEFAULTS.card,
        hud_card: typeof o.hud_card === 'boolean' ? o.hud_card : DEFAULTS.hud_card,
        hud_pct: Number(o.hud_pct) === 0 || o.hud_pct === undefined ? 0 : clampInt(o.hud_pct, HUD_PCT.min, HUD_PCT.max, 0),
        hud_x: clampInt(o.hud_x, -HUD_MOVE_MAX, HUD_MOVE_MAX, 0),
        hud_y: clampInt(o.hud_y, -HUD_MOVE_MAX, HUD_MOVE_MAX, 0),
    };
}

/* The full-size rect, from layout.json's "full" where it is sane (inside the panel, at least 320x240), else FULL. */
function fullRect(conf) {
    const f = conf && conf.full;
    if (!f) return Object.assign({}, FULL);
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
        return { src_x: 0, src_y: even((MAP.h - h) / 2), src_w: MAP.w, src_h: h };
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
    const s = clean(input.s), out = { full: null, host: null, fullCard: null, fullEta: null, hudCard: null, hudEta: null, video: [], wantVideo: false, why: '' };
    if (input.locked || s.source === 'off') return out;
    const onCluster = s.show === 'cluster' || s.show === 'both', onHud = s.show === 'hud' || s.show === 'both';
    const rect = fullRect(input.conf);
    const hud = hudSize(input.targets);
    // video: BCS TUBE's picture, parked only (the cluster and the HUD are in the driver's view)
    let video = false;
    if (s.source === 'video') {
        out.wantVideo = !!input.parked;
        if (!input.parked) out.why = 'parked';
        else if (!input.video) out.why = 'novideo';
        else video = true;
    }
    if (video) {
        if (onCluster) {
            if (s.size === 'full') { out.full = rect; out.video.push({ target: 'panel', rect: fit(input.video.w, input.video.h, rect) }); }
            else out.video.push({ target: 'map', rect: fit(input.video.w, input.video.h, { x: 0, y: 0, w: MAP.w, h: MAP.h }) });
        }
        if (onHud) out.video.push({ target: 'hud', rect: fit(input.video.w, input.video.h, hudBox(hud, s)) });
        return out;   // no map, no card over the video
    }
    // the phone's map (also while video waits: the map stays the fallback)
    if (onCluster && s.size === 'full') {
        out.full = rect;
        out.host = { rect: rect, part: mapPart(rect) };
        // BCS NAV 1.0.2: the card always at the top, the ETA strip at the bottom
        if (s.card !== 'off' && input.card) { out.fullCard = fullCard(rect, 'top'); out.fullEta = fullEta(rect); }
    }
    // the HUD card follows its own switch, wherever the map is (the map on the cluster, the card on the HUD is fine)
    if (s.hud_card && input.card) { out.hudCard = hudCard(hud, s); out.hudEta = hudEta(hud, s); }
    return out;
}

module.exports = { PANEL, MAP, FULL, VIGNETTE, vignette, CARD, SOURCES, SHOWS, SIZES, CARDS, DEFAULTS, clean, fullRect, mapPart, fit, hudSize, hudBox, hudCard, hudEta, fullCard, fullEta, plan, HUD_PCT, HUD_MOVE_MAX };
