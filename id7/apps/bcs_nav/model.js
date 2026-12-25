// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 BCS Automotive Solutions
'use strict';
/* BCS NAV's choices and the words on its page, as pure functions (tools/test_nav.js checks them). */

const CHOICES = {
    // 1.1.0: each display its own: the phone's map, BCS TUBE's picture (parked only) or nothing
    cluster: [['map', 'Phone map'], ['video', 'BCS TUBE'], ['off', 'Off']],
    hud: [['map', 'Phone map'], ['video', 'BCS TUBE'], ['off', 'Off']],
    size: [['normal', 'Standard'], ['full', 'Full'], ['acc', 'ACC']],   // 1.8.16: acc: the map in the left dial, BMW's assistance view free in the middle
    // 1.8.16: full size's and ACC's right side (right.js PAGES), also stepped by the BC button
    right_page: [['media', 'Media'], ['power', 'Power'], ['tyres', 'Tyres'], ['gforce', 'G-force'], ['trip', 'Consumption'], ['gear', 'Gear'], ['empty', 'Empty']],
    card: [['top', 'On'], ['off', 'Off']],   // 1.0.2: always at the top (1.0.1's 'bottom' reads as 'top')
    // 1.8.21: the speed gauge's top, in its unit; the unit of the speed on the cluster
    spd_max: [120, 160, 180, 200, 220, 240, 280, 300, 330, 360, 400].map((n) => [n, String(n)]),
    spd_unit: [['km/h', 'km/h'], ['mph', 'mph']],
    // 1.8.8: the top of the power page's hp bar; auto: the next hundred over the most this car has made, 400 at least
    // 1.8.39: CarPlay's cluster map (kept by bcs-nav-map, not here); auto: with the car's own day and night
    map_colours: [['night', 'Dark'], ['auto', 'Auto'], ['day', 'Light']],
    hp_max: [[0, 'Auto']].concat([300, 400, 500, 600, 700, 800, 900, 1000, 1200].map((n) => [n, n + ' hp'])),
};
const DEFAULTS = { cluster: 'map', hud: 'off', size: 'normal', card: 'top', hud_card: true, hud_pct: 85, hud_x: 0, hud_y: 0, ring_inset: 0, sides: false, edge: 'wide', hp_max: 0, spd_max: 330, spd_unit: 'km/h', vitals: true };
const SPD_TOP = { 'km/h': 330, mph: 200 };   // the gauge's top as the unit is chosen
const RING = { step: 6, max: 60 };   // full size's fit to the meter rings: px a press, +-
// the HUD's size (30..85 % in steps of 5; 1.8.8: the biggest is the standard, also for a kept 0, the standard until then) and place (from the centre, 10 px a press, +-400):
// the same numbers BCS NAV Map keeps for its HUD map, so the map, BCS TUBE's picture and the turn card agree
const HUD = { min: 30, max: 85, step: 5, standard: 85, move: 10, moveMax: 400 };
const AGREED = 1;   // the disclaimer's version: a new wording asks again

const DISCLAIMER = 'BCS NAV puts your phone\'s navigation map, the next turn and the arrival time on the instrument ' +
    'cluster and the head-up display, and BCS TUBE\'s picture there while the car is parked (never while driving). ' +
    'Keep your eyes on the road and follow the law where you drive. You use BCS NAV at your own risk: BCS ' +
    'Automotive Solutions is not responsible for any misuse, accident, fine or damage. BCS NAV is unofficial and ' +
    'not affiliated with BMW, Apple, Google or Waze.';

/* the settings as kept, every value one of its choices */
function clean(get) {
    const pick = (k) => { const v = k === 'card' && get(k) === 'bottom' ? 'top' : get(k); return CHOICES[k].some((c) => c[0] === v) ? v : DEFAULTS[k]; };
    const hc = get('hud_card');
    const int = (k, lo, hi) => { const v = get(k); return Number.isInteger(v) ? Math.max(lo, Math.min(hi, v)) : DEFAULTS[k]; };
    const pct = get('hud_pct');
    // 1.0.x kept one source and where it showed: read as each display's
    let cluster = pick('cluster'), hud = pick('hud');
    if (get('cluster') === undefined && get('hud') === undefined && (get('source') !== undefined || get('show') !== undefined)) {
        const src = ['map', 'video', 'off'].indexOf(get('source')) >= 0 ? get('source') : 'map';
        const show = ['cluster', 'hud', 'both'].indexOf(get('show')) >= 0 ? get('show') : 'cluster';
        cluster = show === 'hud' ? 'off' : src;
        hud = show === 'cluster' ? 'off' : src;
    }
    return { cluster: cluster, hud: hud, size: pick('size'), card: pick('card'), hud_card: typeof hc === 'boolean' ? hc : DEFAULTS.hud_card,
        ring_inset: int('ring_inset', -RING.max, RING.max),
        sides: false,
        edge: 'wide',   // 1.8.3: the one edge (it was a choice)
        hp_max: pick('hp_max'), spd_max: pick('spd_max'), spd_unit: pick('spd_unit'),
        vitals: true,   // 1.6.0: no switch any more
        hud_pct: Number.isInteger(pct) && pct >= HUD.min && pct <= HUD.max ? pct : HUD.standard,
        hud_x: int('hud_x', -HUD.moveMax, HUD.moveMax), hud_y: int('hud_y', -HUD.moveMax, HUD.moveMax) };
}

/* 1.8.2: the car's real speed as BMW's dial and HUD show it, a little above; 1.4.0-1.8.1 showed the real speed, so
 * always less than the HUD. 1.8.8: 2 km/h less than Cockpit+'s curve (2.5 % and 1.5 km/h), which read 2 above the HUD at
 * every speed on BCS's car. Still worked out: the dial's own number isn't known to be readable (bcs-nav-d's log) */
function dashSpeed(kmh, unit) {
    if (typeof kmh !== 'number' || !isFinite(kmh) || kmh < 0 || kmh >= 400) return null;
    return kmh < 0.8 ? 0 : Math.max(1, Math.round((kmh * 1.025 - 0.5) / (unit === 'mph' ? 1.609344 : 1)));
}

/* the HUD's size one step smaller (dir -1) or bigger (+1) */
function hudPctStep(pct, dir) {
    const cur = pct || HUD.standard;
    const base = dir < 0 ? Math.ceil(cur / HUD.step) * HUD.step - HUD.step : Math.floor(cur / HUD.step) * HUD.step + HUD.step;
    return Math.max(HUD.min, Math.min(HUD.max, base));
}
/* the HUD's place moved one press: dir is left / right / up / down */
function hudMove(x, y, dir) {
    const d = { left: [-1, 0], right: [1, 0], up: [0, -1], down: [0, 1] }[dir] || [0, 0];
    const c = (v) => Math.max(-HUD.moveMax, Math.min(HUD.moveMax, v));
    return [c(x + d[0] * HUD.move), c(y + d[1] * HUD.move)];
}
function hudSizeText(pct) { return !pct || pct >= HUD.standard ? 'Full' : pct + ' %'; }
function hudPosText(x, y) {
    if (!x && !y) return 'Centre';
    const h = x > 0 ? x + ' px right' : x < 0 ? -x + ' px left' : '';
    const v = y > 0 ? y + ' px down' : y < 0 ? -y + ' px up' : '';
    return h && v ? h + ', ' + v : h || v;
}

/* the next choice (the bar's buttons, where the page's own buttons can't be tapped) */
function next(key, cur) {
    const l = CHOICES[key], i = l.findIndex((c) => c[0] === cur);
    return l[(i + 1) % l.length][0];
}

/* where BCS NAV Map shows the phone's map: nowhere while locked, not agreed or Off; else where asked (the
 * picture of BCS TUBE goes over it, so the map stays the fallback while the car moves) */
/* where BCS NAV Map shows the phone's map: on each display set to the map */
function wocShow(s, blocked) {
    if (blocked) return 'off';
    const c = s.cluster === 'map', h = s.hud === 'map';
    return c && h ? 'both' : c ? 'cluster' : h ? 'hud' : 'off';
}
/* anything of ours on: a display not off */
function anyOn(s) { return s.cluster !== 'off' || s.hud !== 'off'; }
/* the map on some display (the turn card's switches matter then) */
function anyMap(s) { return s.cluster === 'map' || s.hud === 'map'; }
function anyVideo(s) { return s.cluster === 'video' || s.hud === 'video'; }

/* the chip at the top right: [text, colour] */
function headline(m) {
    if (m.locked) return ['Locked by BCS', '#ffb020'];
    if (!m.agreed) return ['Not set up', '#ffb020'];
    if (!m.service) return ['Service not running', '#ff5a4f'];
    if (!anyOn(m.s)) return ['Off', '#8a8a8a'];
    if (anyVideo(m.s) && !anyMap(m.s)) {
        const v = m.service.video;
        if (v === 'showing') return ['BCS TUBE on ' + where(m.s.cluster === 'video' ? (m.s.hud === 'video' ? 'both' : 'cluster') : 'hud'), '#39d353'];
        if (v === 'parked') return ['Video: parked only', '#ffb020'];
        return ['Play a video in BCS TUBE', '#ffb020'];
    }
    const map = m.map || '';
    const ws = wocShow(m.s, false);
    if (/^Showing/.test(map)) return ['Map on ' + where(ws) + (m.s.size !== 'normal' && m.s.cluster === 'map' ? (m.s.size === 'acc' ? ', ACC' : ', full') : ''), '#39d353'];
    if (/^Error/.test(map)) return ['Map error', '#ff5a4f'];
    if (/Waiting/.test(map)) return [map.replace(/^Waiting for the /, 'Waiting for ').replace(/^./, (c) => c.toUpperCase()), '#ffb020'];
    return ['Map: ' + (map || 'connecting'), '#ffb020'];
}

/* what to do about the cluster map's error, from its reason ('' : nothing to say) */
function mapAdvice(reason, renderUp) {
    const r = String(reason || '');
    if (/not reachable/.test(r) || renderUp === false) return 'The cluster renderer is not running: restart the head unit; if it stays, Send logs to BCS.';
    if (/no target/.test(r)) return 'The cluster has not offered its map slot: set Instrument cluster › Central display area to Map view.';
    if (r) return 'Send logs to BCS so we can see why.';
    return '';
}

/* where the turn card's directions come from (BCS NAV Map's status "guidance"): [text, warn] or null */
function directionsLine(g) {
    if (!g || typeof g !== 'object') return null;
    if (!g.started) return ['Directions: not reading the car\'s navigation' + (g.error ? ' (' + g.error + ')' : ''), true];
    const phone = g.hook ? 'phone ' + (g.hook_msgs || 0) : 'phone hook off';
    const car = g.box ? 'car ' + (g.box_msgs || 0) : 'car route box not offered';
    const guiding = g.guiding === 1 ? 'guiding' : g.guiding === 0 ? 'not guiding' : 'guiding ?';
    const src = g.on_hook ? 'from the phone' : g.card && g.card !== 'none' ? 'from the car' : 'none yet';
    return ['Directions: ' + src + ' · ' + [phone, car, guiding].join(' · '), g.guiding === 1 && (!g.card || g.card === 'none')];
}

function where(show) { return show === 'both' ? 'cluster + HUD' : show === 'hud' ? 'HUD' : 'cluster'; }

/* the line about BCS TUBE's picture */
function videoLine(svc) {
    if (!svc || !svc.settings || (svc.settings.cluster !== 'video' && svc.settings.hud !== 'video')) return '';
    switch (svc.video) {
    case 'showing': return 'BCS TUBE\'s picture is on. It goes when the car moves; the map comes back.';
    case 'parked': return 'BCS TUBE\'s picture shows only while the car is parked. The map shows meanwhile.';
    case 'novideo': return 'Play a video in BCS TUBE: its picture shows here while parked (the sound stays in BCS TUBE).';
    default: return 'Waiting for BCS TUBE\'s picture...';
    }
}

/* the turn card's line (what the guide reads now) */
function guideLine(svc) {
    if (!svc) return '';
    const g = svc.guide;
    if (!svc.guide_running) return 'Turn card: waiting for the navigation reader';
    if (!g) return 'Turn card: no route at the moment (it shows once a route starts)';
    const eta = [g.arrival ? 'ETA ' + g.arrival : '', g.remaining, g.dist_left].filter(Boolean).join(' · ');
    return 'Next: ' + [g.distance, g.road].filter(Boolean).join(' · ') + (eta ? '   ' + eta : '');
}

module.exports = { SPD_TOP, dashSpeed, CHOICES, DEFAULTS, AGREED, DISCLAIMER, HUD, clean, next, wocShow, headline, videoLine, guideLine, where, hudPctStep, hudMove, hudSizeText, hudPosText, mapAdvice, directionsLine, anyOn, anyMap, anyVideo, RING };
