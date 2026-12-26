// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 BCS Automotive Solutions
'use strict';
/* BCS Cluster's settings and when the cluster is ours, as pure functions (tested without a car). */
const T = require('./themes');

const AGREED = 1;
const HUD = { size: { min: 60, max: 100, step: 10 }, move: { min: -100, max: 0, step: 10 }, top: { min: 40, max: 220, step: 10, def: 140 } };
const REDLINE = { min: 4000, max: 9000, step: 250 };
const TANK = { min: 35, max: 100, step: 1, def: 68 };       // litres: a 5 Series' petrol tank; the car does not say its own
/* nothing of ours: BMW's own cluster */
const BMW = 'bmw';
/* on: put on the cluster and its HUD, off until "Use this theme" is pressed once; hud: the HUD too, with it until chosen apart; theme: the one, parked and driving, in every driving
 * mode (1.30.0; before, one for each); racer_motion: POCKET RACER 1989's road, car and smoke move; start_anim: the M start animation and the shutdown animation; welcome: at waking, before the speed is read (welcome() below) */
const DEFAULTS = { start_anim: true, welcome: true, on: false, hud: false, theme: T.ORDER[0], hud_size: 100, hud_y: 0, hud_top: 140, bottom: T.BOTTOM.def, page_nav: true, page_media: true, page_g: true, page_trip: true, page_power: true, page_temps: true, page_tyres: true, page_empty: true, sign: true, line: true, lhd: false,
    lang: 'auto', speed: 'auto', temp: 'auto', power: 'ps', speed_top: '330', art_motion: true, redline: 7000, tank: 68, g_flip: false, racer_motion: true };
/* 1.30.0: POCKET RACER 1989's road moves by itself: set once to its new value, then the owner's own choice (main.js) */
const SET = 1300;
const CHOICES = {
    lang: [['auto', 'Car'], ['en', 'English'], ['zh', 'Chinese']],
    speed: [['auto', 'Car'], ['kmh', 'km/h'], ['mph', 'mph']],
    temp: [['auto', 'Car'], ['c', '\u00b0C'], ['f', '\u00b0F']],
    speed_top: [['260', '260'], ['300', '300'], ['330', '330']],
    power: [['ps', 'PS'], ['hp', 'hp'], ['kw', 'kW']],
};
const DISCLAIMER = 'BCS Cluster draws its own gauges over BMW\'s instrument cluster and on the head-up display. BMW\'s warning lamps stay visible, except those at the foot (belts, airbag) while the start or shutdown animation plays, parked. ' +
    'While it is on, BMW\'s own speedometer, driver-assistance displays and speed limits behind it are covered. It is not a BMW product and not a certified instrument: ' +
    'try it parked first, keep to the speed limit, and turn it off if anything looks wrong. You use it at your own risk.';

function clean(get) {
    const o = {};
    Object.keys(DEFAULTS).forEach((k) => {
        const v = get(k), d = DEFAULTS[k];
        o[k] = typeof d === 'boolean' ? (typeof v === 'boolean' ? v : d) : d;
        if (CHOICES[k] && CHOICES[k].some((c) => c[0] === v)) o[k] = v;
    });
    // (up to 1.29.0 a theme for each driving mode: COMFORT's goes on, else the first that is one of ours; a theme that is gone: M SPORT)
    const was = ['theme', 'theme_comfort', 'theme_sport', 'theme_eco'].map(get).find((v) => T.ORDER.indexOf(v) >= 0);
    if (was) o.theme = was;
    if (typeof get('hud') !== 'boolean') o.hud = o.on;
    const hs = Number(get('hud_size')), hy = Number(get('hud_y'));
    if (hs >= HUD.size.min && hs <= HUD.size.max) o.hud_size = Math.round(hs / HUD.size.step) * HUD.size.step;
    if (get('hud_y') !== undefined && hy >= HUD.move.min && hy <= HUD.move.max) o.hud_y = Math.round(hy / HUD.move.step) * HUD.move.step;
    const ht = Number(get('hud_top'));
    if (ht >= HUD.top.min && ht <= HUD.top.max) o.hud_top = Math.round(ht / HUD.top.step) * HUD.top.step;
    const b = Number(get('bottom'));
    if (b >= T.BOTTOM.min && b <= T.BOTTOM.max) o.bottom = Math.round(b / T.BOTTOM.step) * T.BOTTOM.step;
    const tk = Number(get('tank'));
    if (tk >= TANK.min && tk <= TANK.max) o.tank = Math.round(tk);
    const r = Number(get('redline'));
    if (r >= REDLINE.min && r <= REDLINE.max) o.redline = Math.round(r / REDLINE.step) * REDLINE.step;
    return o;
}
const step = (r, v, dir) => Math.max(r.min, Math.min(r.max, v + dir * r.step));
const pagesOf = (s) => ['nav', 'media', 'g', 'power', 'temps', 'tyres', 'empty'].filter((p) => s['page_' + p]);
/* the left side's pages, the values since factory first */
const pagesFor = (s) => (s.page_trip ? ['trip'] : []).concat(pagesOf(s));
const shiftAt = (red) => red - 300;
const redlineStep = (r, dir) => Math.max(REDLINE.min, Math.min(REDLINE.max, r + dir * REDLINE.step));

const bottomStep = (b, dir) => Math.max(T.BOTTOM.min, Math.min(T.BOTTOM.max, b + dir * T.BOTTOM.step));

/* a theme for standing only comes back when the car has not rolled for so long: no flicker while it creeps */
const STOOD_MS = 2000;
/* the start animation is due: the gear is waited for so long */
const KNOW_MS = 6000;
/* The car just woke, or the head unit just started, and the speed is not said yet: is it certain all the same that it stands parked? Only when the gear is P, the engine
 * does not run, it is less than WELCOME_MS ago, and one of these is so:
 *   - the car itself said P since then (1.13.0): in P its wheels are locked. The last speed read, if any, was 0
 *   - the head unit slept (a car that drives does not let it), left with the speed 0 in P
 * Any of it gone: BMW's own back this instant.
 * c: { sinceWake (the head unit's own sleep), sinceUp (that, this app's, or its start), said (P heard since sinceUp), slow (the last speed read was 0; null: none), gear, rpm (null: none) } */
const WELCOME_MS = 60000;
function welcome(s, c) {
    const slept = c.sinceWake < WELCOME_MS && c.slow === true, heard = c.said === true && c.sinceUp < WELCOME_MS && c.slow !== false;
    return !!s.welcome && (slept || heard) && c.gear === 'P' && !(c.rpm > 0);
}
/* so many wakes in a row that never got to the gauges (the app or the display gone in between): the welcome turns itself off */
const WELCOME_TRIES = 3;

/* When the cluster is ours: { show, now, why }. welcome: see above, in place of the speed. now: BMW's own back this instant, no animation.
 * still: the speed is read and is 0.
 * first: the M start animation is due and the gear not known yet: nothing before it is. off: BMW's cluster shuts down or is dark (main.js)
 * c: { s, agreed, locked (true, or why: license.js), fresh (the speed is read), moving, still, gear } */
function decide(c) {
    if (c.locked) return { show: false, now: true, why: typeof c.locked === 'string' ? c.locked : 'Locked by BCS' };
    if (!c.agreed) return { show: false, now: true, why: 'Not set up' };
    if (!c.s.on) return { show: false, now: false, why: 'Off' };
    if (c.off) return { show: false, now: false, why: 'BMW\'s cluster is closed' };
    if (!pagesOf(c.s).length) return { show: false, now: false, why: 'No left page chosen' };
    if (!c.fresh && !c.welcome) return { show: false, now: true, why: 'Waiting for the car\'s speed' };
    if (c.first === true) return { show: false, now: false, why: 'Reading the car' };
    const t = T.THEMES[c.s.theme];
    if (c.broken) return { show: false, now: true, why: t.name + ' cannot be drawn: ' + c.broken };
    // a theme for standing only: in P, the wheels still (not even rolling), both read; anything else: BMW's own this instant
    if (t.parked && !(c.gear === 'P' && (c.still === true || (!c.fresh && c.welcome === true)) && !c.moving)) return { show: false, now: true, why: t.name + ': only standing in P' };
    return { show: true, now: false, why: '' };
}

/* The head-up display: with the cluster, on and off in the same moment, and a switch to leave it out (hud). It gives way only to a BCS NAV
 * that cannot draw its card beside our gauges (c.nav: from before 1.8.33). */
function decideHud(c) {
    if (!c.s.hud) return { show: false, now: false, why: 'Off' };
    const d = decide(Object.assign({}, c, { s: Object.assign({}, c.s, { page_nav: true }) }));
    return d.show && c.nav ? { show: false, now: false, why: 'Update BCS NAV: its turn card is in the way' } : d;
}
function hudLine(dec, st) {
    if (!dec.show) return dec.why;
    if (!st || !st.renderer) return 'Cluster renderer not running';
    return { shown: 'On the HUD', none: 'No HUD in this car', quarantine: 'Paused until the next start', arming: st.slot === 'parked' || st.slot === 'waiting' ? 'BMW is showing something' : 'Loading' }[st.state] || 'Loading';
}

/* the chip at the top right: [text, colour] */
function headline(dec, st) {
    const G = '#39d353', A = '#ffb020', X = '#8a8a8a', E = '#ff5a4f';
    if (!dec.show) return [dec.why, dec.why === 'Off' ? X : A];
    if (!st || !st.renderer) return st && st.state === 'quarantine' ? ['Paused until the next start', E] : ['Cluster renderer not running', E];
    if (st.state === 'old') return ['Update BCS NAV Render', E];
    if (st.state === 'shown') return ['On the cluster', G];
    if (st.state === 'start' || st.state === 'intro') return ['Starting', G];
    if (st.state === 'arming') return [st.panel === 'parked' || st.panel === 'waiting' ? 'BMW is showing something' : 'Loading', A];
    return ['Loading', A];
}

module.exports = { welcome, WELCOME_MS, WELCOME_TRIES, BMW, AGREED, SET, KNOW_MS, HUD, TANK, step, decideHud, hudLine, REDLINE, DEFAULTS, CHOICES, DISCLAIMER, STOOD_MS, clean, pagesOf, pagesFor, shiftAt, redlineStep, bottomStep, decide, headline };
