// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 BCS Automotive Solutions
/*
 * BCS NAV 1.8.0: full size's right side (drawn by bcs-nav-d's rightside.js): four pages the BC button steps through.
 *
 *   media   what plays: title, artist, time, album picture (media_tracker.js; BCS TUBE's: tube_now.js, 1.8.3)
 *   power   crankshaft torque, and the power it makes at the engine's speed
 *   temps   oil, coolant, transmission
 *   tyres   pressures (in the unit the car is set to) and temperatures
 *
 * The signals and their decoding are Cockpit+'s (Hyperionism/idrive7-cockpit-plus, signals.js), read on real cars:
 *   CDS statusEngineSpeed2: x 0.25 rpm; statusEngineTemperature, BasicDataSet valueTemperatureTransmissionOil: - 48 C
 *   (1.5.0-1.7.0 showed the oil without it: 138 for 90); FES statusActualValueTorque2: x 0.5 - 1023.5 Nm;
 *   TPMS: pressure x 0.1 in the car's unit, temperature - 40.
 * The BC button: the cluster's selection (KombiIF statusActivationInstrumentPackBC) changes with each press; where it
 * is never seen, the stalk's bit 0x40 (a tap). A press counts only while our full-size map is up: else the button is
 * the cluster's own page alone. This only listens: nothing here is ever sent to the car.
 */
'use strict';

const { MediaTracker } = require('./media_tracker');
const { TubeNow } = require('./tube_now');

const PAGES = ['media', 'power', 'temps', 'tyres'];
const TAP_MS = 1200;
const STALE_MS = 3000;         // torque and engine speed: the car sends them many times a second
const NM_LBFT = 0.737562;
// 1.8.4: the power page's numbers and bars stay at the highest reading, then go down slowly (Hold)
const HOLD_MS = 1000, FALL_MS = 4000;   // FALL_MS: from a bar's full end to its start
const STEADY_MS = 300;
// a bar's full scale: the first step over what the car has shown (kept), so any engine fills it sensibly
const NM_STEPS = [300, 450, 600, 800, 1000, 1300], HP_STEPS = [200, 350, 500, 650, 850, 1100];

const isNum = (x) => typeof x === 'number' && isFinite(x);

function rpmOf(raw) { return isNum(raw) && raw >= 0 && raw < 65535 && raw * 0.25 < 12000 ? raw * 0.25 : null; }
function torqueOf(raw) { return isNum(raw) && raw >= 0 && raw < 4095 ? raw * 0.5 - 1023.5 : null; }
function tempOf(raw) { return isNum(raw) && raw > 0 && raw < 255 && raw - 48 <= 200 ? raw - 48 : null; }
/* metric Nm and rpm to mechanical hp; nothing below 0 (overrun) */
function hpOf(nm, rpm) { return nm === null || rpm === null ? null : Math.max(0, nm * rpm / 7120.9); }
function scaleOf(steps, peak) { return steps.find((s) => peak <= s) || steps[steps.length - 1]; }

/* 1.8.4: a reading as it is shown. Up: at once. Down: the highest stays for HOLD_MS, then goes down evenly (full: the
 * bar's whole scale, in FALL_MS) until it meets the reading. A reading over the shown one, standing or on its way down,
 * takes it up again and starts a new hold. */
class Hold {
    constructor() { this.clear(); }

    clear() { this.v = null; this.at = 0; this.highAt = 0; this.falling = false; this.metAt = 0; }

    feed(v, full, t) {
        if (v === null) { this.clear(); return null; }
        const dt = Math.max(0, t - this.at);
        this.at = t;
        if (this.v === null || v > this.v || (v === this.v && !this.falling)) { this.v = v; this.highAt = t; this.falling = false; this.metAt = 0; return v; }
        // (the part of this step after the hold's end alone counts)
        const down = Math.min(dt, t - this.highAt - HOLD_MS);
        if (down <= 0) return this.v;
        this.falling = true;
        this.v = Math.max(v, this.v - full * down / FALL_MS);
        // met: it goes down with the reading; a new hold only once the reading stands still, or rises
        if (this.v > v) this.metAt = 0;
        else if (!this.metAt || this.metV !== v) { this.metAt = t; this.metV = v; }
        else if (t - this.metAt >= STEADY_MS) { this.falling = false; this.highAt = t; this.metAt = 0; }
        return this.v;
    }
}

/* a tyre's pressure, the car's raw: { v, unit } (the units' ranges for a car's tyre do not meet) */
function pressureOf(raw) {
    if (!isNum(raw) || raw <= 0 || raw >= 65532) return null;
    const v = raw * 0.1;
    if (v >= 0.4 && v < 6.6) return { v: v, unit: 'bar' };
    if (v >= 6.6 && v < 65) return { v: v, unit: 'psi' };
    if (v >= 65 && v <= 600) return { v: v, unit: 'kPa' };
    return null;
}
function pressureText(p) { return !p ? '' : p.unit === 'bar' ? p.v.toFixed(1) : String(Math.round(p.v)); }
/* a tyre temperature, in the car's unit */
function tyreTempOf(raw, fahrenheit) {
    if (!isNum(raw) || raw <= 0 || raw >= 255) return '';
    const v = raw - 40;
    return v < -40 || v > (fahrenheit ? 250 : 150) ? '' : Math.round(v) + (fahrenheit ? '\u00b0F' : '\u00b0C');
}

/* RGBA without its alpha: a quarter less to send */
function rgbOf(d) {
    const o = Buffer.allocUnsafe(d.length / 4 * 3);
    for (let i = 0, k = 0; i < d.length; i += 4) { o[k++] = d[i]; o[k++] = d[i + 1]; o[k++] = d[i + 2]; }
    return o;
}

class Right {
    constructor(ctx, log, settings, o) {
        this.log = log;
        this.settings = settings;
        this.active = (o && o.active) || (() => false);
        this.onArt = (o && o.onArt) || (() => {});
        const kept = settings ? settings.get('right_page') : null;
        this.page = PAGES.indexOf(kept) >= 0 ? kept : 'media';
        const peak = (k) => { const v = settings ? settings.get(k) : null; return isNum(v) && v > 0 && v < 3000 ? v : 0; };
        this.peakNm = peak('peak_nm');
        this.peakHp = peak('peak_hp');
        this.nm = null; this.nmAt = 0;
        this.rpm = null; this.rpmAt = 0;
        this.holdNm = new Hold(); this.holdHp = new Hold();
        this.oil = null; this.coolant = null; this.gearbox = null;
        this.tp = {}; this.tt = {}; this.target = {};
        this.fahrenheit = false;
        this.sel = null;
        this.down = false; this.downAt = 0;
        this.media = new MediaTracker({ onMediaChange: () => {} });
        this.tube = new TubeNow(o && o.tubeDir);
        this.tubeOn = false;   // the media page shows BCS TUBE's
        this.artSent = '';
        this.watch(ctx);
        try { this.media.start(ctx, log, { skipStalk: true }); } catch (e) { if (log) log.info('media: ' + (e.message || e)); }
    }

    next(why) {
        this.page = PAGES[(PAGES.indexOf(this.page) + 1) % PAGES.length];
        if (this.log) this.log.info('right side: ' + why + ' -> ' + this.page);
        clearTimeout(this.saveTimer);   // a burst of presses: one write
        this.saveTimer = setTimeout(() => { try { this.settings.set('right_page', this.page); } catch (e) { /* kept for this run */ } }, 2000);
        if (this.saveTimer.unref) this.saveTimer.unref();
    }

    selection(v) {
        const n = v && typeof v === 'object' ? v.statusActivationInstrumentPackBC : null;
        if (!isNum(n) || n < 0 || n >= 2147483647) return;
        const first = this.sel === null, changed = this.sel !== n;
        this.sel = n;
        if (!first && changed && this.active()) this.next('BC selection ' + n);
    }

    stalk(v) {
        if (this.sel !== null) return;
        const raw = v && typeof v === 'object' ? v.operationColumnStalks : v, t = Date.now();
        if (!isNum(raw) || raw < 0 || raw >= 255) return;
        const down = (raw & 0x40) !== 0;
        if (down && !this.down) this.downAt = t;
        if (!down && this.down && t - this.downAt <= TAP_MS && this.active()) this.next('BC button');
        this.down = down;
    }

    corner(into, v, name) {
        if (!v || typeof v !== 'object') return;
        ['FL', 'FR', 'RL', 'RR'].forEach((c) => { const x = v[name + c + 'H']; if (isNum(x)) into[c] = x; });
    }

    watch(ctx) {
        const sig = ctx && ctx.signals, log = this.log;
        const w = (iface, handlers, opts) => {
            if (!sig || typeof sig.watch !== 'function') return;
            try {
                const p = sig.watch(iface, '1', handlers, log, opts);
                if (p && typeof p.then === 'function') p.then((s) => log && log.info('right side: ' + iface.split('.').pop() + ' ' + (s && s.error ? 'error: ' + s.error : 'subscribed'))).catch(() => {});
            } catch (e) { if (log) log.info('right side: ' + iface + ': ' + (e.message || e)); }
        };
        w('de.bmw.infotainment.KombiIF', { statusKombiSelection: (v) => this.selection(v) });
        w('de.bmw.body.Light', { IndicatorSteeringColumn: (v) => this.stalk(v) });
        w('de.bmw.infotainment.vehicle.CDS', {
            statusEngineSpeed2: (v) => { const r = rpmOf(v && v.actualValueRPMEngineCrankshaft); if (r !== null) { this.rpm = r; this.rpmAt = Date.now(); this.power(this.rpmAt); } },
            statusEngineTemperature: (v) => {
                const o = tempOf(v && v.temperatureEngineOilDrive), c = tempOf(v && v.temperatureEngineDrive);
                if (o !== null) this.oil = o;
                if (c !== null) this.coolant = c;
            },
        });
        w('de.bmw.infotainment.drivingexcitement.FES', {
            statusActualValueTorque2: (v) => { const t = torqueOf(v && v.actualValueTorqueCrankshaft); if (t !== null) { this.nm = t; this.nmAt = Date.now(); this.power(this.nmAt); } },
        });
        w('de.bmw.infrastructure.analytics.BasicDataSet', {
            basicDataSet: (v) => { const t = tempOf(v && v.valueTemperatureTransmissionOil); if (t !== null) this.gearbox = t; },
        });
        w('de.bmw.infotainment.vehicle.Vehicle', {
            statusNewCurrentUnitsStatusExt: (v) => {
                const u = v && (v.unitOfMeasurementTemperature !== undefined ? v.unitOfMeasurementTemperature : v.temperature);
                if (u !== undefined && u !== null) this.fahrenheit = u === 2 || /FAHRENHEIT|DEG_F|^F$/i.test(String(u));
            },
        });
        w('de.bmw.infotainment.vehicle.TPMS', {
            statusTyrePressure: (v) => this.corner(this.tp, v, 'actualValuePressureTyre'),
            statusTyreTemperature: (v) => this.corner(this.tt, v, 'actualValueTemperatureTyre'),
            statusTargetTyrePressure: (v) => this.corner(this.target, v, 'targetPressureTyre'),
        }, { pollMs: 30000 });   // (a car may not announce these)
    }

    keepPeak(key, v) {
        if (v <= this[key] * 1.02) return;
        const steps = key === 'peakNm' ? NM_STEPS : HP_STEPS, was = scaleOf(steps, this[key]);
        this[key] = v;
        if (scaleOf(steps, v) !== was && this.settings) try { this.settings.set(key === 'peakNm' ? 'peak_nm' : 'peak_hp', Math.round(v)); } catch (e) { /* kept for this run */ }
    }

    /* 1.8.4: torque and power as shown, fed by every reading (a short peak between two pictures counts) and by now() */
    power(t) {
        const nm = this.nm !== null && t - this.nmAt < STALE_MS ? Math.max(0, this.nm) : null;
        const hp = nm !== null && this.rpm !== null && t - this.rpmAt < STALE_MS ? hpOf(nm, this.rpm) : null;
        // (the peaks are followed on every page, so the bars' scale is right when it shows)
        if (nm !== null) this.keepPeak('peakNm', nm);
        if (hp !== null) this.keepPeak('peakHp', hp);
        const fn = scaleOf(NM_STEPS, this.peakNm), fh = scaleOf(HP_STEPS, this.peakHp);
        const a = this.holdNm.feed(nm, fn, t), b = this.holdHp.feed(hp, fh, t);
        return { nm: a, nf: a === null ? 0 : a / fn, hp: b, hf: b === null ? 0 : b / fh };
    }

    /* the power page is up and a bar is on its way down: main.js sends twice as often, for an even movement */
    falling() { return this.page === 'power' && (this.holdNm.falling || this.holdHp.falling) && this.active(); }

    /* the page for bcs-nav-d; lbft: the torque's unit */
    now(lbft, t) {
        t = t || Date.now();
        const on = this.active();
        const want = on && this.page === 'media';
        this.want = want;
        const car = want ? this.media.snapshot(t, false) : null;
        if (want) this.tube.poll();
        const tube = want ? this.tube.page(car.active && car.playing) : null;
        this.tubeOn = !!tube;
        // (the car's cover is decoded only where it shows)
        if ((want && !tube) !== this.wantCar) { this.wantCar = want && !tube; this.media.setWantCover(this.wantCar); }
        const w = this.power(t), nm = w.nm, hp = w.hp, part = (f) => Math.round(Math.min(1, f) * 200) / 200;
        if (this.page === 'power') return { page: 'power', tu: lbft ? 'lb-ft' : 'Nm',
            tq: nm === null ? null : Math.round(lbft ? nm * NM_LBFT : nm), tf: part(w.nf),
            hp: hp === null ? null : Math.round(hp), pf: part(w.hf) };
        const deg = (x) => x === null ? '--' : Math.round(x) + '\u00b0C';
        if (this.page === 'temps') return { page: 'temps', rows: [['OIL', deg(this.oil)], ['COOLANT', deg(this.coolant)], ['TRANSMISSION', deg(this.gearbox)]] };
        if (this.page === 'tyres') {
            const all = ['FL', 'FR', 'RL', 'RR'], ps = all.map((c) => pressureOf(this.tp[c])), unit = (ps.find((p) => p) || {}).unit || '';
            return { page: 'tyres', unit: unit, t: all.map((c, i) => {
                const p = ps[i], g = pressureOf(this.target[c]);
                return [pressureText(p), tyreTempOf(this.tt[c], this.fahrenheit), !!(p && g && p.unit === g.unit && p.v < g.v * 0.85)];
            }) };
        }
        if (tube) {
            const a = tube.art;
            if (a && a.id !== this.artSent && this.onArt(a)) this.artSent = a.id;
            return { page: 'media', title: tube.title, artist: tube.artist, art: a ? a.id : '', pos: tube.pos, dur: tube.dur };
        }
        const m = car || this.media.snapshot(t, false), cover = m.cover;
        if (want && cover && cover.id !== this.artSent && this.onArt({ id: cover.id, w: cover.w, px: rgbOf(cover.d).toString('base64') })) this.artSent = cover.id;
        return { page: 'media', title: m.active ? m.title : '', artist: m.active ? m.artist : '', art: m.active && cover ? cover.id : '',
            pos: isNum(m.elapsedSec) ? Math.floor(m.elapsedSec) : null, dur: isNum(m.totalSec) && m.totalSec > 0 ? Math.floor(m.totalSec) : null };
    }

    /* 1.8.1: why the media page has no album picture ('' when it has one, or the page is not up) */
    artWhy() {
        const m = this.media;
        if (this.tubeOn) return this.tube.art ? '' : 'BCS TUBE\'s is not here yet' + (this.tube.why ? ' (' + this.tube.why + ')' : '');
        if (!this.want || m.cover || !m.snapshot(Date.now(), false).active) return '';
        return m.coverWhy + (m._hmiSub && m._hmiSub.error ? '; media signal: ' + m._hmiSub.error : '');
    }

    /* bcs-nav-d came back: it has no picture */
    resend() { this.artSent = ''; }
}

module.exports = { Right, Hold, HOLD_MS, FALL_MS, PAGES, rpmOf, torqueOf, tempOf, hpOf, scaleOf, pressureOf, pressureText, tyreTempOf, NM_STEPS, HP_STEPS };
