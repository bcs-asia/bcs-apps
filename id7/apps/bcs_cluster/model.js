// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 BCS Automotive Solutions
'use strict';
/* BCS CLUSTER's choices and the words on its page, as pure functions (tools/test_cluster.js checks them). */

const CHOICES = {
    source: [['map', 'Phone map'], ['video', 'BCS TUBE'], ['off', 'Off']],
    show: [['cluster', 'Cluster'], ['hud', 'HUD'], ['both', 'Both']],
    size: [['normal', 'Normal'], ['full', 'Full']],
    card: [['top', 'Top'], ['bottom', 'Below'], ['off', 'Off']],
};
const DEFAULTS = { source: 'map', show: 'cluster', size: 'normal', card: 'top', hud_card: true };
const AGREED = 1;   // the disclaimer's version: a new wording asks again

const DISCLAIMER = 'BCS CLUSTER puts your phone\'s navigation map, the next turn and the arrival time on the instrument ' +
    'cluster and the head-up display, and BCS TUBE\'s picture there while the car is parked (never while driving). ' +
    'Keep your eyes on the road and follow the law where you drive. You use BCS CLUSTER at your own risk: BCS ' +
    'Automotive Solutions is not responsible for any misuse, accident, fine or damage. BCS CLUSTER is unofficial and ' +
    'not affiliated with BMW, Apple, Google or Waze.';

/* the settings as kept, every value one of its choices */
function clean(get) {
    const pick = (k) => { const v = get(k); return CHOICES[k].some((c) => c[0] === v) ? v : DEFAULTS[k]; };
    const hc = get('hud_card');
    return { source: pick('source'), show: pick('show'), size: pick('size'), card: pick('card'), hud_card: typeof hc === 'boolean' ? hc : DEFAULTS.hud_card };
}

/* the next choice (the bar's buttons, where the page's own buttons can't be tapped) */
function next(key, cur) {
    const l = CHOICES[key], i = l.findIndex((c) => c[0] === cur);
    return l[(i + 1) % l.length][0];
}

/* where Maps on cluster shows the phone's map: nowhere while locked, not agreed or Off; else where asked (the
 * picture of BCS TUBE goes over it, so the map stays the fallback while the car moves) */
function wocShow(s, blocked) { return blocked || s.source === 'off' ? 'off' : s.show; }

/* the chip at the top right: [text, colour] */
function headline(m) {
    if (m.locked) return ['Locked by BCS', '#ffb020'];
    if (!m.agreed) return ['Not set up', '#ffb020'];
    if (!m.service) return ['Service not running', '#ff5a4f'];
    if (m.s.source === 'off') return ['Off', '#8a8a8a'];
    if (m.s.source === 'video') {
        const v = m.service.video;
        if (v === 'showing') return ['BCS TUBE on ' + where(m.s.show), '#39d353'];
        if (v === 'parked') return ['Video: parked only', '#ffb020'];
        return ['Play a video in BCS TUBE', '#ffb020'];
    }
    const map = m.map || '';
    if (/^Showing/.test(map)) return ['Map on ' + where(m.s.show) + (m.s.size === 'full' && m.s.show !== 'hud' ? ', full' : ''), '#39d353'];
    if (/Waiting/.test(map)) return [map.replace(/^Waiting for the /, 'Waiting for ').replace(/^./, (c) => c.toUpperCase()), '#ffb020'];
    return ['Map: ' + (map || 'connecting'), '#ffb020'];
}

function where(show) { return show === 'both' ? 'cluster + HUD' : show === 'hud' ? 'HUD' : 'cluster'; }

/* the line about BCS TUBE's picture */
function videoLine(svc) {
    if (!svc || svc.settings.source !== 'video') return '';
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
    if (!g) return 'Turn card: no route at the moment';
    return 'Next: ' + [g.distance, g.road].filter(Boolean).join(' · ') + (g.arrival ? '   Arrival ' + g.arrival + (g.remaining ? ' (' + g.remaining + ')' : '') : '');
}

module.exports = { CHOICES, DEFAULTS, AGREED, DISCLAIMER, clean, next, wocShow, headline, videoLine, guideLine, where };
