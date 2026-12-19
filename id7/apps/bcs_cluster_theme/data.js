// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 BCS Automotive Solutions
'use strict';
/*
 * BCS Cluster: what the car says, for the cluster. Only listens: nothing here is ever sent to the car, and BMW's own
 * BC button keeps doing what it does.
 *
 * Names and decoding as on real cars in BCS NAV (right.js, 1.4.0's vitals.js) and Cockpit+ (signals.js):
 *   Vehicle2 statusCarSpeed2                       x 0.015625 km/h
 *   CDS statusEngineSpeed2                         x 0.25 rpm;  statusEngineTemperature  - 48 C
 *   CDS2 status{Longitudinal,Lateral}Acceleration  x 0.002 - 65 m/s2
 *   FES statusActualValueTorque2                   x 0.5 - 1023.5 Nm;  statusFESVehicleDynamicSwitchHMI: the mode
 *   VehicleInformation statusGearboxDrive / DataPowerTrain2, MDrive dataDisplayGearbox: the gear
 *   BasicDataSet valueTemperatureTransmissionOil   - 48 C
 *   KombiIF statusKombiSelection: changes with each press of the BC button; where a car never sends it, the stalk's
 *   bit 0x40 (Light IndicatorSteeringColumn, a tap)
 */

const G = 9.80665, TAP_MS = 1200, STALE_MS = 3000;
// the speed: standing still a car may not repeat it (it is read again every 2 s); moving it comes many times a second
const SPEED_STALE_MOVING = 3500, SPEED_STALE = 6000;
const isNum = (x) => typeof x === 'number' && isFinite(x);

const speedOf = (r) => isNum(r) && r >= 0 && r < 65535 && r * 0.015625 < 400 ? r * 0.015625 : null;
const rpmOf = (r) => isNum(r) && r >= 0 && r < 65535 && r * 0.25 < 12000 ? r * 0.25 : null;
const torqueOf = (r) => isNum(r) && r >= 0 && r < 4095 ? r * 0.5 - 1023.5 : null;
const tempOf = (r) => isNum(r) && r > 0 && r < 255 && r - 48 <= 200 ? r - 48 : null;
const gOf = (r) => { if (!isNum(r) || r < 0 || r >= 65535) return null; const g = (r * 0.002 - 65) / G; return Math.abs(g) < 4 ? g : null; };
/* km/h as BMW's cluster shows it (never under the real speed): BCS NAV's, measured beside BMW's own */
const dashSpeed = (k) => !isNum(k) || k < 0 || k >= 400 ? null : k < 0.8 ? 0 : Math.round(k * 1.025 + 1.5);

const GEARS = { G1: 1, G2: 2, G3: 3, G4: 4, G5: 5, G6: 6, G7: 7, G8: 8, G9: 9, G10: 10, R: -1, N_OR_P: 0 };
const STAGES = { P: 'P', R: 'R', N: 'N', D: 'D', 1: 'P', 2: 'R', 3: 'N', 4: 'D' };
const PROGRAMS = { S_MINUS_PROGRAMM: 'S', M_MINUS_PROGRAMM: 'M', 1: 'S', 2: 'M' };
const gearOf = (x) => typeof x === 'number' ? (x >= 3 && x <= 12 ? x - 2 : x === 1 ? -1 : x === 2 ? 0 : undefined) : GEARS[x];
const stageOf = (x) => STAGES[x];
function selectionOf(x) {
    let n = typeof x === 'number' ? x : { N: 1, R: 2, P: 3, NP: 4 }[x];
    if (n === undefined && /^_\d$/.test(String(x))) n = 4 + Number(String(x).slice(1));
    if (n === 1) return { stage: 'N', gear: 0 };
    if (n === 2) return { stage: 'R', gear: -1 };
    if (n === 3) return { stage: 'P', gear: 0 };
    if (n === 4) return { gear: 0 };
    if (n >= 5 && n <= 13) return { stage: 'D', gear: n - 4 };
    return undefined;
}
/* P, R, N; D and the gear it is in: D3, S4, M2 */
function gearText(stage, gear, program) {
    if (stage === 'P' || stage === 'R' || stage === 'N') return stage;
    if (stage !== 'D' && stage !== undefined) return '';
    const g = gear > 0 ? String(gear) : '';
    if ((program === 'M' || program === 'S') && g) return program + g;
    return stage === 'D' ? 'D' + g : '';
}
function driveModeOf(raw) {
    let v = raw;
    if (typeof v === 'string' && /^\d+$/.test(v.trim())) v = Number(v.trim());
    if (typeof v === 'number') return v >= 1 && v <= 3 ? 'sport' : v >= 7 && v <= 9 ? 'eco' : (v >= 4 && v <= 6) || v === 10 ? 'comfort' : null;
    if (typeof v !== 'string') return null;
    const u = v.trim().toUpperCase();
    return u.indexOf('SPORT') === 0 ? 'sport' : u.indexOf('ECO') === 0 ? 'eco' : u.indexOf('COMFORT') === 0 || u.indexOf('ADAPTIVE') === 0 ? 'comfort' : null;
}

/* ---------- units ---------- */
const UNITS = {
    speed: (kmh, u) => kmh === null ? null : u === 'mph' ? Math.round(kmh / 1.609344) : kmh,
    temp: (c, u) => c === null ? null : Math.round(u === 'f' ? c * 9 / 5 + 32 : c),
    // kW from Nm and rpm, then: metric PS, mechanical hp
    power: (kw, u) => kw === null ? null : Math.round(u === 'kw' ? kw : u === 'hp' ? kw * 1.341022 : kw * 1.359622),
};
const UNIT_TEXT = { kmh: 'km/h', mph: 'mph', c: '\u00b0C', f: '\u00b0F', ps: 'PS', hp: 'hp', kw: 'kW' };

class CarData {
    /* o: onSpeed(), onRpm(), onG(), onBc(why) */
    constructor(o) {
        this.o = o || {};
        this.kmh = null; this.kmhAt = 0;
        this.rpm = null; this.rpmAt = 0;
        this.nm = null; this.nmAt = 0;
        this.gLat = 0; this.gLong = 0; this.gAt = 0; this.peak = 0;
        this.oil = null; this.coolant = null; this.gearbox = null;
        this.stage = undefined; this.gearNo = undefined; this.program = undefined;
        this.mode = null;
        this.carUnits = { speed: 'kmh', temp: 'c' };
        this.sel = null; this.down = false; this.downAt = 0;
    }

    fire(name, a) { if (this.o[name]) this.o[name](a); }

    start(ctx, log) {
        const sig = ctx && ctx.signals;
        const w = (iface, handlers, opts) => {
            if (!sig || typeof sig.watch !== 'function') return;
            try {
                const p = sig.watch(iface, '1', handlers, log, opts);
                if (p && typeof p.then === 'function') p.then((s) => log && log.info('car: ' + iface.split('.').pop() + ' ' + (s && s.error ? 'error: ' + s.error : 'subscribed'))).catch(() => {});
            } catch (e) { if (log) log.info('car: ' + iface + ': ' + (e.message || e)); }
        };
        w('de.bmw.infotainment.vehicle.Vehicle2', { statusCarSpeed2: (v) => this.speed(v && v.speedVehicleCentreOfGravity) }, { pollMs: 2000 });
        w('de.bmw.infotainment.vehicle.CDS', {
            statusEngineSpeed2: (v) => { const r = rpmOf(v && v.actualValueRPMEngineCrankshaft); if (r !== null) { this.rpm = r; this.rpmAt = Date.now(); this.fire('onRpm'); } },
            statusEngineTemperature: (v) => {
                const o = tempOf(v && v.temperatureEngineOilDrive), c = tempOf(v && v.temperatureEngineDrive);
                if (o !== null) this.oil = o;
                if (c !== null) this.coolant = c;
            },
        });
        w('de.bmw.infotainment.vehicle.CDS2', {
            statusLongitudinalAccelerationMassCenter: (v) => this.accel('gLong', v && v.longitudinalAccelerationCentreOfGravity),
            statusLateralAccelerationMassCenter: (v) => this.accel('gLat', v && v.lateralAccelerationCentreOfGravity),
        });
        w('de.bmw.infotainment.drivingexcitement.FES', {
            statusActualValueTorque2: (v) => { const t = torqueOf(v && v.actualValueTorqueCrankshaft); if (t !== null) { this.nm = t; this.nmAt = Date.now(); } },
            statusFESVehicleDynamicSwitchHMI: (v) => { const m = driveModeOf(v && v.actualValueModeDrivingExperience); if (m) this.mode = m; },
        });
        w('de.bmw.infrastructure.VehicleInformation', {
            statusGearboxDrive: (v) => {
                if (!v || typeof v !== 'object') return;
                const st = stageOf(v.statusActualStageDrive), g = gearOf(v.statusActualGearDrive);
                if (st !== undefined) this.stage = st;
                if (g !== undefined) this.gearNo = g;
            },
            DataPowerTrain2: (v) => {
                const s = selectionOf(v && v.statusGearSelectionDrive);
                if (!s) return;
                if (s.stage !== undefined) this.stage = s.stage;
                this.gearNo = s.gear;
            },
        });
        w('de.bmw.infotainment.misc.MDrive', { dataDisplayGearbox: (v) => { if (v && typeof v === 'object') this.program = PROGRAMS[v.displayProgramGearbox]; } });
        w('de.bmw.infrastructure.analytics.BasicDataSet', { basicDataSet: (v) => { const t = tempOf(v && v.valueTemperatureTransmissionOil); if (t !== null) this.gearbox = t; } });
        w('de.bmw.infotainment.vehicle.Vehicle', { statusNewCurrentUnitsStatusExt: (v) => this.units(v) });
        w('de.bmw.infotainment.KombiIF', { statusKombiSelection: (v) => this.selection(v && v.statusActivationInstrumentPackBC) });
        w('de.bmw.body.Light', { IndicatorSteeringColumn: (v) => this.stalk(v && typeof v === 'object' ? v.operationColumnStalks : v) });
    }

    speed(raw) {
        const k = speedOf(raw);
        if (k === null) return;
        this.kmh = k; this.kmhAt = Date.now();
        this.fire('onSpeed');
    }

    accel(key, raw) {
        const g = gOf(raw);
        if (g === null) return;
        this[key] = g; this.gAt = Date.now();
        const a = Math.hypot(this.gLat, this.gLong);
        if (a > this.peak) this.peak = a;
        this.fire('onG');
    }

    units(v) {
        if (!v || typeof v !== 'object') return;
        const t = v.unitOfMeasurementTemperature !== undefined ? v.unitOfMeasurementTemperature : v.temperature;
        const d = v.unitOfMeasurementDistance !== undefined ? v.unitOfMeasurementDistance : v.distance;
        if (t !== undefined && t !== null) this.carUnits.temp = t === 2 || /FAHRENHEIT|DEG_F|^F$/i.test(String(t)) ? 'f' : 'c';
        if (d !== undefined && d !== null) this.carUnits.speed = d === 2 || /^MI$|MILE|MPH/i.test(String(d)) ? 'mph' : 'kmh';
    }

    /* the BC button, heard only */
    selection(n) {
        if (!isNum(n) || n < 0 || n >= 2147483647) return;
        const changed = this.sel !== null && this.sel !== n;
        this.sel = n;
        if (changed) this.fire('onBc', 'BC selection ' + n);
    }

    stalk(raw) {
        if (this.sel !== null || !isNum(raw) || raw < 0 || raw >= 255) return;
        const down = (raw & 0x40) !== 0, t = Date.now();
        if (down && !this.down) this.downAt = t;
        if (!down && this.down && t - this.downAt <= TAP_MS) this.fire('onBc', 'BC button');
        this.down = down;
    }

    /* the speed is known and fresh: only then is BMW's own covered */
    speedFresh(t) { return this.kmh !== null && t - this.kmhAt <= (this.kmh > 3 ? SPEED_STALE_MOVING : SPEED_STALE); }

    gear() { return gearText(this.stage, this.gearNo, this.program); }

    /* u: { speed, temp: 'auto' or a unit; power } */
    now(u, t) {
        t = t || Date.now();
        const su = u.speed === 'auto' ? this.carUnits.speed : u.speed, tu = u.temp === 'auto' ? this.carUnits.temp : u.temp;
        const rpm = this.rpm !== null && t - this.rpmAt < STALE_MS ? this.rpm : null;
        const nm = this.nm !== null && t - this.nmAt < STALE_MS ? Math.max(0, this.nm) : null;
        const kw = nm === null || rpm === null ? null : nm * rpm / 9549.3;
        return {
            fresh: this.speedFresh(t), moving: this.kmh === null || this.kmh > 3,
            speed: UNITS.speed(dashSpeed(this.kmh), su), speedUnit: UNIT_TEXT[su],
            gear: this.gear(), mode: this.mode, rpm: rpm,
            oilC: this.oil, coolantC: this.coolant, gearboxC: this.gearbox, kw: kw, nm: nm,
            oil: UNITS.temp(this.oil, tu), coolant: UNITS.temp(this.coolant, tu), gearbox: UNITS.temp(this.gearbox, tu), tempUnit: UNIT_TEXT[tu],
            power: UNITS.power(kw, u.power), powerUnit: UNIT_TEXT[u.power],
            gLat: this.gLat, gLong: this.gLong, gOk: this.gAt > 0 && t - this.gAt < 10000, peak: this.peak,
        };
    }
}

module.exports = { CarData, speedOf, rpmOf, torqueOf, tempOf, gOf, dashSpeed, gearOf, stageOf, selectionOf, gearText, driveModeOf, UNITS, UNIT_TEXT, SPEED_STALE_MOVING, SPEED_STALE };
