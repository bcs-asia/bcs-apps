// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 BCS Automotive Solutions
'use strict';
/* BCS Cluster's settings and when the cluster is ours, as pure functions (tested without a car). */
const T = require('./themes');

const AGREED = 1;
const REDLINE = { min: 4000, max: 9000, step: 250 };
const DEFAULTS = { on: true, driving: false, comfort: true, sport: true, eco: true, theme: 'sport', page_nav: true, page_media: true, page_g: true,
    speed: 'auto', temp: 'auto', power: 'ps', redline: 7000, g_flip: false };
const CHOICES = {
    speed: [['auto', 'Car'], ['kmh', 'km/h'], ['mph', 'mph']],
    temp: [['auto', 'Car'], ['c', '\u00b0C'], ['f', '\u00b0F']],
    power: [['ps', 'PS'], ['hp', 'hp'], ['kw', 'kW']],
};
const DISCLAIMER = 'BCS Cluster draws its own gauges over BMW\'s instrument cluster. BMW\'s warning lamps and the bottom bar stay visible. ' +
    'While it is on, BMW\'s own speedometer, driver-assistance displays and speed limits behind it are covered. It is not a BMW product and not a certified instrument: ' +
    'try it parked first, keep to the speed limit, and turn it off if anything looks wrong. You use it at your own risk.';

function clean(get) {
    const o = {};
    Object.keys(DEFAULTS).forEach((k) => {
        const v = get(k), d = DEFAULTS[k];
        o[k] = typeof d === 'boolean' ? (typeof v === 'boolean' ? v : d) : d;
        if (CHOICES[k] && CHOICES[k].some((c) => c[0] === v)) o[k] = v;
    });
    if (T.ORDER.indexOf(get('theme')) >= 0) o.theme = get('theme');
    const r = Number(get('redline'));
    if (r >= REDLINE.min && r <= REDLINE.max) o.redline = Math.round(r / REDLINE.step) * REDLINE.step;
    return o;
}
const pagesOf = (s) => ['nav', 'media', 'g'].filter((p) => s['page_' + p]);
const shiftAt = (red) => red - 300;
const redlineStep = (r, dir) => Math.max(REDLINE.min, Math.min(REDLINE.max, r + dir * REDLINE.step));

/* Standing: in P, or still for STILL_MS (a traffic light is not parking). */
const STILL_MS = 10000;
/* When the cluster is ours: { show, now, why }. now: BMW's own back this instant, no animation.
 * c: { s, agreed, locked, fresh (the speed is read), moving, stillMs, gear, mode } */
function decide(c) {
    if (c.locked) return { show: false, now: true, why: 'Locked by BCS' };
    if (!c.agreed) return { show: false, now: true, why: 'Not set up' };
    if (!c.s.on) return { show: false, now: false, why: 'Off' };
    if (!pagesOf(c.s).length) return { show: false, now: false, why: 'No left page chosen' };
    if (!c.fresh) return { show: false, now: true, why: 'Waiting for the car\'s speed' };
    if (!c.s.driving && (c.moving || !(c.gear === 'P' || c.stillMs >= STILL_MS))) return { show: false, now: false, why: 'Parked only' };
    if (c.mode && !c.s[c.mode]) return { show: false, now: false, why: 'Off in ' + { comfort: 'COMFORT', sport: 'SPORT', eco: 'ECO PRO' }[c.mode] };
    return { show: true, now: false, why: '' };
}

/* the chip at the top right: [text, colour] */
function headline(dec, st) {
    const G = '#39d353', A = '#ffb020', X = '#8a8a8a', E = '#ff5a4f';
    if (!dec.show) return [dec.why, dec.why === 'Off' ? X : A];
    if (!st || !st.renderer) return st && st.state === 'quarantine' ? ['Paused until the next start', E] : ['Cluster renderer not running', E];
    if (st.state === 'old') return ['Update BCS NAV Render', E];
    if (st.state === 'shown') return ['On the cluster', G];
    if (st.state === 'intro') return ['Starting', G];
    if (st.state === 'arming') return [st.panel === 'parked' || st.panel === 'waiting' ? 'BMW is showing something' : 'Loading', A];
    return ['Loading', A];
}

module.exports = { AGREED, REDLINE, DEFAULTS, CHOICES, DISCLAIMER, STILL_MS, clean, pagesOf, shiftAt, redlineStep, decide, headline };
