/*
 * BCS NAV 1.5.0: the on-board computer page the cluster shows (the BC button on the turn signal lever), for full
 * size's right side: the cluster hides its own while our full-size map is on, so bcs-nav-d draws the same page
 * under the driving mode and gear (vitals.js there), and it follows the BC button as the cluster's does.
 *
 * The signals and their decoding are Cockpit+'s (Hyperionism/idrive7-cockpit-plus, apps/id7_cockpit_plus:
 * signals.js KombiIF, bcToL100's units; media_tracker.js feedKombiSelection, feedStalk; the same owner's):
 *   de.bmw.infotainment.KombiIF statusKombiSelection: statusActivationInstrumentPackBC changes when the BC page
 *     changes (statusActivationInstrumentPackContent also changes with the cluster's pop-ups: not used);
 *   de.bmw.body.Light IndicatorSteeringColumn: bit 0x40 is the BC button (a tap: up within 1.2 s), only while
 *     the cluster's selection has never been seen;
 *   KombiIF statusRangeTankStatus (range), statusBordcomputerAverage (average consumption and speed, their units),
 *   statusBordcomputerTravelData (trip distance and time); CDS statusEngineTemperature (oil).
 *
 * Which page: the cluster's selection is a number for each page, not the page's name. Each new number is the next
 * page (the BC button steps through them in the cluster's order, PAGES); a number seen before is the page it was;
 * what was learned is kept (settings 'bc_map'), so it stays in step after a restart. Where the car's list differs
 * (pages turned off in iDrive), the app's arrows (main.js "On-board computer") set the page now shown, and what was
 * learned starts again from it.
 *
 *   const bc = Bc.watch(ctx, log, settings);
 *   bc.now()      // { label: 'RANGE', value: '412 km' } | null
 *   bc.page()     // 'range'; bc.step(+1 | -1): the user's correction
 */
'use strict';

const PAGES = [
    { id: 'range', label: 'RANGE' },
    { id: 'cons', label: '\u00d8 CONSUMPTION' },
    { id: 'speed', label: '\u00d8 SPEED' },
    { id: 'trip', label: 'TRIP' },
    { id: 'time', label: 'TRIP TIME' },
    { id: 'date', label: 'DATE' },
    { id: 'oil', label: 'OIL' },
];
const NAMES = { range: 'Range', cons: 'Average consumption', speed: 'Average speed', trip: 'Trip distance', time: 'Trip time', date: 'Date', oil: 'Oil temperature' };
const MAX_LEARNED = 32;
const TAP_MS = 1200;

function num(x, max) { return typeof x === 'number' && isFinite(x) && x >= 0 && x < max ? x : null; }

/* the consumption's unit (Cockpit+'s bcToL100: 1 l/100km, 2 mpg UK, 3 mpg US, 4 km/l, 7 invalid; or the enum's name) */
function consUnit(u) {
    if (u === 7) return null;
    if (u === 2 || u === 3) return 'mpg';
    if (u === 4) return 'km/l';
    const s = String(u === undefined || u === null ? '' : u).toUpperCase();
    if (/UNGUELTIG|UNBEFUELLT|INVALID/.test(s)) return null;
    if (/MPG/.test(s)) return 'mpg';
    if (/KM_?_?S_?_?L/.test(s)) return 'km/l';
    return 'l/100km';
}

function speedUnit(u) { return /MPH/i.test(String(u || '')) || u === 2 ? 'mph' : 'km/h'; }

function two(n) { return (n < 10 ? '0' : '') + n; }

/* the page's line: { label, value }; '--' where the car has not said */
function line(id, live, now) {
    const p = PAGES.find((x) => x.id === id) || PAGES[0];
    let value = null;
    if (id === 'range' && live.range !== null) value = Math.round(live.range) + ' km';
    if (id === 'cons' && live.cons !== null && live.consUnit) value = live.cons.toFixed(1) + ' ' + live.consUnit;
    if (id === 'speed' && live.speedAvg !== null) value = Math.round(live.speedAvg) + ' ' + live.speedUnit;
    if (id === 'trip' && live.trip !== null) value = Math.round(live.trip) + ' km';
    if (id === 'time' && live.tripMin !== null) value = Math.floor(live.tripMin / 60) + ':' + two(live.tripMin % 60) + ' h';
    if (id === 'date') { const d = new Date(now); value = two(d.getDate()) + '.' + two(d.getMonth() + 1) + '.' + d.getFullYear(); }
    if (id === 'oil' && live.oil !== null) value = Math.round(live.oil) + '\u00b0C';
    return { label: p.label, value: value || '--' };
}

/* the page from the cluster's selection numbers: learned in the cluster's order, kept; the user's correction */
class Follow {
    constructor(saved) {
        this.map = {};   // selection number -> page index
        this.idx = 0;
        this.sel = null;
        try {
            const o = typeof saved === 'string' && saved ? JSON.parse(saved) : null;
            if (o && o.map && typeof o.map === 'object') Object.keys(o.map).forEach((k) => { const i = o.map[k]; if (Number.isInteger(i) && i >= 0 && i < PAGES.length) this.map[k] = i; });
            if (o && Number.isInteger(o.idx) && o.idx >= 0 && o.idx < PAGES.length) this.idx = o.idx;
        } catch (e) { /* a bad save: start again */ }
    }

    save() { return JSON.stringify({ map: this.map, idx: this.idx }); }

    /* the cluster's selection number: true when the page changed */
    select(n) {
        const k = String(n), was = this.idx, first = this.sel === null;
        if (this.sel === k) return false;
        this.sel = k;
        if (this.map[k] !== undefined) this.idx = this.map[k];
        else {
            if (!first) this.idx = (this.idx + 1) % PAGES.length;   // a new number: the next page
            const keys = Object.keys(this.map);
            if (keys.length >= MAX_LEARNED) delete this.map[keys[0]];
            this.map[k] = this.idx;
        }
        return this.idx !== was;
    }

    /* a BC button tap where the cluster's selection is not seen */
    tap() { this.idx = (this.idx + 1) % PAGES.length; return true; }

    /* the user's correction: this page is the one the cluster shows now; what was learned starts again from it */
    step(d) {
        this.idx = (this.idx + d + PAGES.length) % PAGES.length;
        this.map = {};
        if (this.sel !== null) this.map[this.sel] = this.idx;
    }

    page() { return PAGES[this.idx].id; }
}

function watch(ctx, log, settings) {
    const live = { range: null, cons: null, consUnit: 'l/100km', speedAvg: null, speedUnit: 'km/h', trip: null, tripMin: null, oil: null, at: 0 };
    const f = new Follow(settings && settings.get('bc_map'));
    let selSeen = false, btnDown = false, downAt = 0, savedAt = 0, saved = f.save();
    const save = () => {
        const j = f.save();
        if (j === saved || !settings) return;
        saved = j;
        const t = Date.now();
        if (t - savedAt < 2000) { setTimeout(save, 2000); return; }   // a burst of presses: one write
        savedAt = t;
        try { settings.set('bc_map', j); } catch (e) { /* kept for this run */ }
    };
    const sig = ctx && ctx.signals;
    const w = (iface, handlers) => {
        if (!sig || typeof sig.watch !== 'function') return;
        try {
            const p = sig.watch(iface, '1', handlers, log);
            if (p && typeof p.then === 'function') p.then((s) => log && log.info('bc: ' + iface.split('.').pop() + ' ' + (s && s.error ? 'error: ' + s.error : 'subscribed'))).catch(() => {});
        } catch (e) { if (log) log.info('bc: ' + iface + ': ' + (e.message || e)); }
    };
    w('de.bmw.infotainment.KombiIF', {
        statusKombiSelection: (v) => {
            const n = v && typeof v === 'object' ? num(v.statusActivationInstrumentPackBC, 2147483647) : null;
            if (n === null) return;
            if (!selSeen && log) log.info('bc: the cluster\'s selection ' + n);
            selSeen = true;
            if (f.select(n)) { if (log) log.info('bc: selection ' + n + ' -> ' + f.page()); save(); }
        },
        statusRangeTankStatus: (v) => { const r = v && num(v.range, 4095); if (r !== null && r !== undefined) live.range = r; },
        statusBordcomputerAverage: (v) => {
            if (!v || typeof v !== 'object') return;
            const c = num(v.consumptionAverage1BC1, 4095) || num(v.consumptionAverage2BC2, 4095);
            if (c) { live.cons = c * 0.1; live.consUnit = consUnit(v.statusUnitOfMeasurementConsumptionBC); }
            const s = num(v.speedAverage1BC1, 4095);
            if (s !== null) { live.speedAvg = s * 0.1; live.speedUnit = speedUnit(v.statusUnitOfMeasurementSpeedBC); }
        },
        statusBordcomputerTravelData: (v) => {
            if (!v || typeof v !== 'object') return;
            const km = num(v.wayPassed, 65535);
            if (km !== null) live.trip = km;
            const h = num(v.rideDurationHours, 4095), m = num(v.rideDurationMinutes, 60);
            if (h !== null && m !== null) live.tripMin = h * 60 + m;
        },
    });
    w('de.bmw.infotainment.vehicle.CDS', {
        statusEngineTemperature: (v) => {
            const t = v && v.temperatureEngineOilDrive;
            if (typeof t === 'number' && isFinite(t) && t > -40 && t < 200) live.oil = t;
        },
    });
    w('de.bmw.body.Light', {
        IndicatorSteeringColumn: (v) => {
            if (selSeen) return;
            const raw = v && typeof v === 'object' ? v.operationColumnStalks : v;
            if (typeof raw !== 'number' || raw < 0 || raw >= 255) return;
            const down = (raw & 0x40) !== 0, t = Date.now();
            if (down && !btnDown) { btnDown = true; downAt = t; }
            else if (!down && btnDown) {
                btnDown = false;
                if (t - downAt <= TAP_MS) { f.tap(); if (log) log.info('bc: button -> ' + f.page()); save(); }
            }
        },
    });
    return {
        now() { return line(f.page(), live, Date.now()); },
        page() { return f.page(); },
        name() { return NAMES[f.page()]; },
        selection() { return f.sel; },
        step(d) { f.step(d); if (log) log.info('bc: set to ' + f.page() + ' at selection ' + f.sel); save(); },
    };
}

module.exports = { watch, Follow, line, consUnit, PAGES, NAMES };
