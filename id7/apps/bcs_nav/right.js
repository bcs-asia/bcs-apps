// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 BCS Automotive Solutions
/*
 * BCS NAV 1.8.0: full size's right side (drawn by bcs-nav-d's rightside.js): three pages (1.8.6) the BC button steps through.
 *
 *   media   what plays: title, artist, time, album picture (media_tracker.js; BCS TUBE's: tube_now.js, 1.8.3)
 *   power   the power the crankshaft's torque makes at the engine's speed, that speed, oil and water temperature (1.8.6)
 *   gforce  1.8.16: the force on the driver and the most of it since the start
 *   trip    1.8.16: average consumption, range, total mileage
 *   gear    1.8.20: the gear: P R N, D1-D8, S1-S8 (sport program), M1-M8 (manual)
 *   empty   1.8.16: nothing
 *   tyres   pressures (in the unit the car is set to) and temperatures
 *
 * The signals and their decoding are Cockpit+'s (Hyperionism/idrive7-cockpit-plus, signals.js), read on real cars:
 *   CDS statusEngineSpeed2: x 0.25 rpm; statusEngineTemperature: - 48 C
 *   (1.5.0-1.7.0 showed the oil without it: 138 for 90); FES statusActualValueTorque2: x 0.5 - 1023.5 Nm;
 *   VehicleInformation statusGearboxDrive / DataPowerTrain2: selector and gear; MDrive dataDisplayGearbox: the S / M program;
 *   TPMS: pressure x 0.1 in the car's unit, temperature - 40.
 * The BC button: the cluster's selection (KombiIF statusActivationInstrumentPackBC) changes with each press; where it
 * is never seen, the stalk's bit 0x40 (a tap). A press counts only while our full-size map is up: else the button is
 * the cluster's own page alone. This only listens: nothing here is ever sent to the car.
 */
'use strict';

const { MediaTracker } = require('./media_tracker');
const { TubeNow } = require('./tube_now');

const PAGES = ['media', 'power', 'tyres', 'gforce', 'trip', 'gear', 'empty'];
const SETTLE_MS = 2500;       // 1.8.16: our map just up: the cluster's selection changes by itself then
const TAP_MS = 1200;
const STALE_MS = 3000;         // torque and engine speed: the car sends them many times a second
const RPM_MAX = 8000;
// 1.8.4: the power page's numbers stay at the highest reading, then go down slowly (Hold); 1.8.9: and a white line with
// them, while the red bar is the reading itself (pf / rf the bar, ph / rh the line)
const HOLD_MS = 1000, FALL_MS = 4000;   // FALL_MS: from a bar's full end to its start
const STEADY_MS = 300;
// a bar's full scale: the first step over what the car has shown (kept), so any engine fills it sensibly

const isNum = (x) => typeof x === 'number' && isFinite(x);

function rpmOf(raw) { return isNum(raw) && raw >= 0 && raw < 65535 && raw * 0.25 < 12000 ? raw * 0.25 : null; }
function torqueOf(raw) { return isNum(raw) && raw >= 0 && raw < 4095 ? raw * 0.5 - 1023.5 : null; }
function tempOf(raw) { return isNum(raw) && raw > 0 && raw < 255 && raw - 48 <= 200 ? raw - 48 : null; }
/* metric Nm and rpm to mechanical hp; nothing below 0 (overrun) */
function hpOf(nm, rpm) { return nm === null || rpm === null ? null : Math.max(0, nm * rpm / 7120.9); }
/* 1.8.16: m/s2 to g (Cockpit+'s scale, read on real cars) */
function gOf(raw) { return isNum(raw) && raw >= 0 && raw < 65535 ? Math.max(-3, Math.min(3, (raw * 0.002 - 65) / 9.80665)) : null; }
/* the on-board computer's average in the car's own unit: [number, unit], its unit as a number or a name */
function consumptionOf(raw, unit) {
    if (!isNum(raw) || raw <= 0 || raw >= 4095) return null;
    const u = String(unit === undefined || unit === null ? '' : unit).toUpperCase();
    if (unit === 7 || /UNGUELTIG|UNBEFUELLT|INVALID/.test(u)) return null;
    return [(raw * 0.1).toFixed(1), unit === 2 || unit === 3 || /MPG/.test(u) ? 'mpg' : unit === 4 || /KM_*S?_*L/.test(u) ? 'km/L' : 'L/100 km'];
}
/* 1.8.13: the driving mode as the car numbers it (BMW's own coding data, PfFesMaster: 1 sport ... 10 adaptive), or its name */
const MODES = ['', 'SPORT', 'SPORT PLUS', 'SPORT INDIVIDUAL', 'COMFORT', 'COMFORT PLUS', 'COMFORT INDIVIDUAL', 'ECO PRO', 'ECO PRO PLUS', 'ECO PRO INDIVIDUAL', 'ADAPTIVE'];
function modeOf(raw) {
    const n = isNum(raw) ? raw : /^\s*\d+\s*$/.test(raw) ? Number(raw) : null;
    if (n !== null) return MODES[n] || '';
    const s = typeof raw === 'string' ? raw.toUpperCase() : '', base = /SPORT/.test(s) ? 'SPORT' : /COMFORT/.test(s) ? 'COMFORT' : /ECO/.test(s) ? 'ECO PRO' : /ADAPTIVE/.test(s) ? 'ADAPTIVE' : '';
    return !base || base === 'ADAPTIVE' ? base : base + (/PLUS|EXPERT/.test(s) ? ' PLUS' : /INDIVIDUAL/.test(s) ? ' INDIVIDUAL' : '');
}
/* 1.8.20: the gearbox, the values by name or number (Cockpit+'s signals.js, read on real cars) */
const GEARS = { R: -1, N_OR_P: 0, 1: -1, 2: 0 }, STAGES = { P: 'P', R: 'R', N: 'N', D: 'D', 1: 'P', 2: 'R', 3: 'N', 4: 'D' };
const PROGRAMS = { S_MINUS_PROGRAMM: 'S', M_MINUS_PROGRAMM: 'M', 1: 'S', 2: 'M' };
for (let i = 1; i <= 10; i++) { GEARS['G' + i] = i; GEARS[i + 2] = i; }
/* DataPowerTrain2's selection: [stage or undefined, gear]; null: not known */
function selectionOf(x) {
    const m = /^_([1-9])$/.exec(String(x)), n = m ? 4 + Number(m[1]) : isNum(x) ? x : { N: 1, R: 2, P: 3, NP: 4 }[x];
    return n >= 5 && n <= 13 ? ['D', n - 4] : { 1: ['N', 0], 2: ['R', -1], 3: ['P', 0], 4: [undefined, 0] }[n] || null;
}
/* the S or M program, where the gearbox's own message says it ('' : neither) */
function programOf(v) {
    let p = '';
    Object.keys(v).forEach((k) => {
        if (k === 'statusActualGearDrive' || /StageDrive/.test(k) || !/select|lever|position|program|mode|range|manual|sport|tip/i.test(k)) return;
        const on = v[k] === true || v[k] === 1, x = String(v[k]).toUpperCase();
        if (/NOT|INACTIVE|INVALID|SIGNAL|UNKNOWN|OFF|NO_/.test(x)) return;
        if (on ? /manual|tip/i.test(k) : /MANU|TIPP|^M$|^M_|_M$|^M\d/.test(x)) p = 'M';
        else if (!p && (on ? /sport/i.test(k) : /SPORT|^S$|_S$|^DS$/.test(x))) p = 'S';
    });
    return p;
}
/* as it is shown: 'P', 'R', 'N', 'D4', 'S4', 'M4', 'D' (no gear engaged); '' not known */
function gearText(stage, gear, program) {
    if (stage === 'P' || stage === 'R' || stage === 'N') return stage;
    if (stage !== 'D' && !(gear > 0)) return gear === -1 ? 'R' : '';
    return (program || 'D') + (gear > 0 ? gear : '');
}
/* 1.8.8: the hp bar's top: the next hundred over the peak (320: 400, 800: 900), 400 at least; even hundreds over 1000 */
function hpTop(peak) {
    const t = Math.max(400, Math.min(1400, Math.floor(peak / 100) * 100 + 100));
    return t > 1000 ? Math.ceil(t / 200) * 200 : t;
}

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
/* 1.8.8: a tyre by its pressure p against the car's own target g: 1 fine, 2 low (over 10 % under it), 3 very low (over
 * 20 %), 0 not known. No target from the car: low under 2.0 bar, very low under 1.7 */
function tyreLevel(p, g) {
    if (!p) return 0;
    const own = !!g && g.unit === p.unit, full = own ? g.v : { bar: 2.22, psi: 32.2, kPa: 222 }[p.unit], k = p.v / full + 1e-6;
    return k < (own ? 0.8 : 0.766) ? 3 : k < 0.9 ? 2 : 1;
}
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
        this.onReading = (o && o.onReading) || (() => {});
        const kept = settings ? settings.get('right_page') : null;   // what the driver chose last (choose())
        this.page = PAGES.indexOf(kept) >= 0 ? kept : kept === 'temps' ? 'power' : 'media';
        const peak = (k) => { const v = settings ? settings.get(k) : null; return isNum(v) && v > 0 && v < 3000 ? v : 0; };
        this.peakHp = peak('peak_hp');
        this.hpMax = 0;        // 1.8.8: the bar's top as chosen in the app; 0: by the peak
        this.nm = null; this.nmAt = 0;
        this.rpm = null; this.rpmAt = 0;
        this.holdRpm = new Hold(); this.holdHp = new Hold();
        this.oil = null; this.coolant = null;
        this.mode = ''; this.modeRaw = null;
        this.stage = ''; this.gear = null; this.program = ''; this.mdrive = ''; this.boxSeen = {};   // 1.8.20
        this.gx = null; this.gy = null; this.gAt = 0; this.gMax = 0;   // 1.8.16
        this.use = null; this.range = null; this.odo = null;
        this.liveSince = 0;
        this.rate = { at: 0, n: 0, nm: 0 };   // 1.8.13: how often the car sends, into the log once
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
        this.choose(PAGES[(PAGES.indexOf(this.page) + 1) % PAGES.length], why);
    }

    /* the driver's own choice (a press of the BC button, the app's "Right side"): kept, and shown again the next time */
    choose(page, why) {
        if (PAGES.indexOf(page) < 0) return;
        this.page = page;
        if (this.log) this.log.info('right side: ' + why + ' -> ' + page);
        clearTimeout(this.saveTimer);   // a burst of presses: one write
        this.saveTimer = setTimeout(() => { try { this.settings.set('right_page', this.page); } catch (e) { /* kept for this run */ } }, 400);
    }

    selection(v) {
        const n = v && typeof v === 'object' ? v.statusActivationInstrumentPackBC : null;
        if (!isNum(n) || n < 0 || n >= 2147483647) return;
        const first = this.sel === null, changed = this.sel !== n;
        this.sel = n;
        if (first || !changed || !this.active()) return;
        // 1.8.16: the cluster takes its own right side off as our map comes up: not the driver's press
        if (!this.liveSince || Date.now() - this.liveSince < SETTLE_MS) { if (this.log) this.log.info('right side: BC selection ' + n + ' as the map came up: not a press'); return; }
        this.next('BC selection ' + n);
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

    /* 1.8.16: what the driver feels: the car's acceleration turned round (ahead + and left + from the car) */
    force(k, g, sign) {
        if (g === null) return;
        this[k] = g * sign; this.gAt = Date.now();
        if (this.gx !== null && this.gy !== null) this.gMax = Math.max(this.gMax, Math.hypot(this.gx, this.gy));
        if (this.page === 'gforce' && this.active()) this.onReading();
    }

    /* 1.8.20: the gearbox said something: shown at once (the gear page; 1.8.21: the power page's left gauge). what: its raw form, into the log at each new one (40 at most) */
    gearbox(what) {
        if (this.log && !this.boxSeen[what] && Object.keys(this.boxSeen).length < 40) { this.boxSeen[what] = 1; this.log.info('gearbox: ' + what.slice(0, 300) + ' -> ' + (this.gearNow() || 'not known')); }
        if ((this.page === 'gear' || this.page === 'power') && this.active()) this.onReading();
    }

    gearNow() { return gearText(this.stage, this.gear, this.mdrive || this.program); }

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
        w('de.bmw.infotainment.KombiIF', {
            statusKombiSelection: (v) => this.selection(v),
            statusRangeTankStatus: (v) => {
                if (v && isNum(v.range) && v.range >= 0 && v.range < 4095) this.range = v.range;
                if (v && isNum(v.mileageKilometre) && v.mileageKilometre >= 0 && v.mileageKilometre < 16777215) this.odo = v.mileageKilometre;
            },
            statusBordcomputerAverage: (v) => {
                if (!v || typeof v !== 'object') return;
                const u = v.statusUnitOfMeasurementConsumptionBC;
                this.use = consumptionOf(v.consumptionAverage1BC1, u) || consumptionOf(v.consumptionAverage2BC2, u) || this.use;
            },
        });
        // 1.8.20: the gear: listened to only (these have no getter: the first value comes with the car's next message)
        w('de.bmw.infrastructure.VehicleInformation', {
            statusGearboxDrive: (v) => {
                if (!v || typeof v !== 'object') return;
                const st = STAGES[v.statusActualStageDrive], g = GEARS[v.statusActualGearDrive];
                if (st) this.stage = st;
                if (g !== undefined) this.gear = g;
                this.program = programOf(v);
                this.gearbox('drive ' + JSON.stringify(v));
            },
            DataPowerTrain2: (v) => {
                const q = selectionOf(v && v.statusGearSelectionDrive);
                if (!q) return;
                if (q[0]) this.stage = q[0];
                this.gear = q[1];
                this.gearbox('selection ' + v.statusGearSelectionDrive);
            },
        });
        w('de.bmw.infotainment.misc.MDrive', {
            dataDisplayGearbox: (v) => {
                if (!v || typeof v !== 'object') return;
                this.mdrive = PROGRAMS[v.displayProgramGearbox] || '';
                this.gearbox('program ' + v.displayProgramGearbox);
            },
        });
        w('de.bmw.infotainment.vehicle.CDS2', {
            statusLongitudinalAccelerationMassCenter: (v) => this.force('gy', gOf(v && v.longitudinalAccelerationCentreOfGravity), -1),
            statusLateralAccelerationMassCenter: (v) => this.force('gx', gOf(v && v.lateralAccelerationCentreOfGravity), 1),
        });
        w('de.bmw.body.Light', { IndicatorSteeringColumn: (v) => this.stalk(v) });
        w('de.bmw.infotainment.vehicle.CDS', {
            statusEngineSpeed2: (v) => { const r = rpmOf(v && v.actualValueRPMEngineCrankshaft); if (r !== null) { this.rpm = r; this.rpmAt = Date.now(); this.count('n'); this.power(this.rpmAt); this.fresh(); } },
            statusEngineTemperature: (v) => {
                const o = tempOf(v && v.temperatureEngineOilDrive), c = tempOf(v && v.temperatureEngineDrive);
                if (o !== null) this.oil = o;
                if (c !== null) this.coolant = c;
            },
        });
        w('de.bmw.infotainment.drivingexcitement.FES', {
            statusFESVehicleDynamicSwitchHMI: (v) => {
                const raw = v && v.actualValueModeDrivingExperience;
                if (raw === undefined || raw === null || raw === this.modeRaw) return;
                this.modeRaw = raw; this.mode = modeOf(raw);
                if (log) log.info('driving mode ' + raw + ' -> ' + (this.mode || 'not known'));
                this.onReading();
            },
            statusActualValueTorque2: (v) => { const t = torqueOf(v && v.actualValueTorqueCrankshaft); if (t !== null) { this.nm = t; this.nmAt = Date.now(); this.count('nm'); this.power(this.nmAt); this.fresh(); } },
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

    /* the car's readings a second, counted over 20 s, once a start */
    count(k) {
        const c = this.rate, t = Date.now();
        if (!c) return;
        if (!c.at) c.at = t;
        c[k]++;
        if (t - c.at < 20000) return;
        if (this.log) this.log.info('the car sends engine speed ' + (c.n * 1000 / (t - c.at)).toFixed(1) + ' and torque ' + (c.nm * 1000 / (t - c.at)).toFixed(1) + ' times a second');
        this.rate = null;
    }

    keepPeak(v) {
        if (v <= this.peakHp * 1.02) return;
        const was = hpTop(this.peakHp);
        this.peakHp = v;
        if (hpTop(v) !== was && this.settings) try { this.settings.set('peak_hp', Math.round(v)); } catch (e) { /* kept for this run */ }
    }

    /* 1.8.4: power and (1.8.6) engine speed, the reading and the highest (Hold), fed by every reading (a short peak between two pictures counts) and
     * by now() */
    power(t) {
        const rpm = this.rpm !== null && t - this.rpmAt < STALE_MS ? this.rpm : null;
        const hp = rpm !== null && this.nm !== null && t - this.nmAt < STALE_MS ? hpOf(Math.max(0, this.nm), rpm) : null;
        if (hp !== null) this.keepPeak(hp);   // (on every page, so the bar's scale is right when it shows)
        const max = this.hpMax || hpTop(this.peakHp), a = this.holdHp.feed(hp, max, t), b = this.holdRpm.feed(rpm, RPM_MAX, t);
        return { hp: a, hf: (hp || 0) / max, hh: (a || 0) / max, max: max, rpm: b, rf: (rpm || 0) / RPM_MAX, rh: (b || 0) / RPM_MAX };
    }

    /* a new reading for a power page that shows: main.js sends it at once */
    fresh() { if (this.page === 'power' && this.active()) this.onReading(); }

    /* the power page is up and a white line is on its way down: main.js sends its number 20 times a second */
    falling() { return this.page === 'power' && (this.holdRpm.falling || this.holdHp.falling) && this.active(); }

    /* the page for bcs-nav-d */
    now(t) {
        t = t || Date.now();
        const on = this.active();
        if (!on) this.liveSince = 0; else if (!this.liveSince) this.liveSince = t;
        const want = on && this.page === 'media';
        this.want = want;
        const car = want ? this.media.snapshot(t, false) : null;
        if (want) this.tube.poll();
        const tube = want ? this.tube.page(car.active && car.playing) : null;
        this.tubeOn = !!tube;
        // (the car's cover is decoded only where it shows)
        if ((want && !tube) !== this.wantCar) { this.wantCar = want && !tube; this.media.setWantCover(this.wantCar); }
        if (this.wantCar) this.media.tick(t);   // 1.8.27: a song change or picture the car's messages missed
        const w = this.power(t), part = (f) => Math.round(Math.min(1, f) * 4000) / 4000;   // (the readouts are counted from these: 2 rpm)
        if (this.page === 'power') return { page: 'power', hp: w.hp === null ? null : Math.round(w.hp), pf: part(w.hf), ph: part(w.hh), pm: w.max,
            rpm: w.rpm === null ? null : Math.round(w.rpm / 20) * 20, rf: part(w.rf), rh: part(w.rh), oil: this.oil, water: this.coolant };
        if (this.page === 'gforce') {
            const known = this.gx !== null && this.gy !== null && t - this.gAt < STALE_MS, two = (x) => Math.round(x * 100) / 100;
            return { page: 'gforce', x: known ? two(this.gx) : null, y: known ? two(this.gy) : null, g: known ? two(Math.hypot(this.gx, this.gy)) : null, max: two(this.gMax) };
        }
        if (this.page === 'trip') {
            const mi = !!this.use && this.use[1] === 'mpg', far = (km) => km === null ? ['', ''] : [String(Math.round(mi ? km / 1.609344 : km)), mi ? 'mi' : 'km'];   // (the car sends km)
            return { page: 'trip', rows: [this.use || ['', ''], far(this.range), far(this.odo)] };
        }
        if (this.page === 'gear') return { page: 'gear', gear: this.gearNow() };
        if (this.page === 'empty') return { page: 'empty' };
        if (this.page === 'tyres') {
            const all = ['FL', 'FR', 'RL', 'RR'], ps = all.map((c) => pressureOf(this.tp[c])), unit = (ps.find((p) => p) || {}).unit || '';
            return { page: 'tyres', unit: unit, t: all.map((c, i) => {
                const p = ps[i], g = pressureOf(this.target[c]);
                return [pressureText(p), tyreTempOf(this.tt[c], this.fahrenheit), tyreLevel(p, g)];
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

module.exports = { selectionOf, programOf, gearText, gOf, consumptionOf, SETTLE_MS, Right, Hold, HOLD_MS, FALL_MS, PAGES, rpmOf, torqueOf, tempOf, modeOf, hpOf, hpTop, pressureOf, pressureText, tyreLevel, tyreTempOf, RPM_MAX };
