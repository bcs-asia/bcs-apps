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
 *   KombiIF statusRangeTankStatus (BCS NAV reads its range): fluidLevelFuelTank, whole litres, 255: none; asked again
 *   every 10 s, as a car may not repeat it. The car sends no tank size: a setting
 *   its mileageKilometre and range, km; statusBordcomputerAverage consumptionAverage1BC1 x 0.1 in the car's own unit (BCS NAV's trip page)
 *   ResetLogic3 / ResetLogic bcDataAll (Cockpit+'s signals.js): the car's trip records; the one "since factory" (LONGTERM, 5) has its average
 *   x 0.1 and its distance x 0.1. statusBordcomputerTravelData wayPassed: this trip's km
 *   EnvironmentalInformation ExteriorTemperature x 0.5 - 40 C; the car's clock: KombiIF statusShowTimeDate, else AutoTime current: local date and
 *   time, kept as what it is ahead of the head unit's own clock (all three as Cockpit+ reads them)
 *   DoorsWindowsRoofMirrors CentralLockingSystemAndPanelStatus: each door's switch
 *   KombiIF statusKombiSelection: changes with each press of the BC button; where a car never sends it, the stalk's
 *   bit 0x40 (Light IndicatorSteeringColumn, a tap)
 */

const { run } = require('./welcome');
const FUEL_POLL_MS = 10000;
const G = 9.80665, TAP_MS = 1200, STALE_MS = 3000;
// the speed: standing still a car may not repeat it (it is read again every 2 s); moving it comes many times a second
const SPEED_STALE_MOVING = 3500, SPEED_STALE = 6000;
const isNum = (x) => typeof x === 'number' && isFinite(x);
/* how old a value from at is; from after now: the car set the clock back, so its age is not known: too old */
const aged = (at, t) => (at > t + 1000 ? Infinity : t - at);

const speedOf = (r) => isNum(r) && r >= 0 && r < 65535 && r * 0.015625 < 400 ? r * 0.015625 : null;
const rpmOf = (r) => isNum(r) && r >= 0 && r < 65535 && r * 0.25 < 12000 ? r * 0.25 : null;
const torqueOf = (r) => isNum(r) && r >= 0 && r < 4095 ? r * 0.5 - 1023.5 : null;
const tempOf = (r) => isNum(r) && r > 0 && r < 255 && r - 48 <= 200 ? r - 48 : null;
const litresOf = (r) => isNum(r) && r >= 0 && r < 255 ? r : null;
const gOf = (r) => { if (!isNum(r) || r < 0 || r >= 65535) return null; const g = (r * 0.002 - 65) / G; return Math.abs(g) < 4 ? g : null; };
/* a tyre's temperature, - 40, in the unit the car is set to (BCS NAV's right.js, as on the car) */
const tyreOf = (r, f) => { if (!isNum(r) || r <= 0 || r >= 255) return null; const v = r - 40; return v > (f ? 250 : 150) ? null : f ? (v - 32) / 1.8 : v; };
const kmOf = (r, top) => isNum(r) && r >= 0 && r < top ? r : null;
/* the on-board computer's average: [text, unit, its part of the bar]; its unit as a number or a name (as BCS NAV's right.js) */
function consumptionOf(raw, unit) {
    if (!isNum(raw) || raw <= 0 || raw >= 4095) return null;
    const u = String(unit === undefined || unit === null ? '' : unit).toUpperCase(), v = raw * 0.1;
    if (unit === 7 || /UNGUELTIG|UNBEFUELLT|INVALID/.test(u)) return null;
    const mpg = unit === 2 || unit === 3 || /MPG/.test(u), kml = unit === 4 || /KM_*S?_*L/.test(u);
    return [v.toFixed(1), mpg ? 'mpg' : kml ? 'km/L' : 'L/100 km', Math.round(Math.min(1, v / (mpg ? 60 : 20)) * 1000) / 1000];
}
const outsideOf = (r) => isNum(r) && r >= 0 && r < 255 ? r * 0.5 - 40 : null;
/* ms the car's local date and time are ahead of now; null: not a time */
function clockOf(y, mo, d, h, mi, s, now) {
    if (![y, mo, d, h, mi].every(isNum) || y < 2020 || y > 2099 || mo < 1 || mo > 12 || d < 1 || d > 31 || h < 0 || h > 23 || mi < 0 || mi > 59) return null;
    const off = Date.UTC(y, mo - 1, d, h, mi, isNum(s) && s >= 0 && s < 60 ? s : 0) - now, q = Math.round(off / 900000) * 900000;
    return Math.abs(off - q) < 75000 ? q : off;        // (a time zone, a quarter of an hour at the finest: then to the second)
}
/* the record "since factory" of the car's trip data: { use, km } or null */
function factoryOf(v) {
    const list = v && (Array.isArray(v.bcData3) ? v.bcData3 : Array.isArray(v.bcData) ? v.bcData : null);
    const e = list && list.find((q) => q && (q.resetOption === 5 || q.resetOption === '5' || q.resetOption === 'LONGTERM'));
    if (!e) return null;
    const u = v.bcUnits || {}, unit = u.averageConsumptionCombustion !== undefined ? u.averageConsumptionCombustion : u.consumption, mi = u.tachoDigital === 2 || u.tachoDigital === 'MILES';
    const raw = e.consumptionCombustionAverageDigit !== undefined ? e.consumptionCombustionAverageDigit : e.consumptionAverage;
    const use = consumptionOf(raw, unit === 'DEFAULT' ? 0 : unit), km = kmOf(e.counterDistance, 4294967280);
    return use || km !== null ? { use: use, km: km === null ? null : km * 0.1 * (mi ? 1.609344 : 1) } : null;
}
/* the doors: each one's switch is 1 or ..._OFFEN when it is open (as the public Ambient config reads it); bonnet and boot by any name of theirs that says
 * so in words. [driver's, passenger's, behind the driver, behind the passenger, bonnet, boot], or null */
const DOORS = ['statusDoorSwitchDRD', 'statusDoorSwitchPSD', 'statusDoorSwitchDRDR', 'statusDoorSwitchPSDR'];
const LIDS = [/hood|bonnet|engine_?(compartment|lid)|motorhaube|frontklappe|front_?(panel|lid)/i, /trunk|tail_?gate|boot|luggage|heckklappe|rear_?(panel|lid)/i];
function doorsOf(v) {
    if (!v || typeof v !== 'object') return null;
    const word = (x) => /(^|_)(OFFEN|OPEN)$/.test(String(x)), known = DOORS.some((k) => v[k] !== undefined), lid = (re) => (Object.keys(v).some((k) => re.test(k) && !/window|lock|fenster/i.test(k) && word(v[k])) ? 1 : 0);
    return known ? DOORS.map((k) => (v[k] === 1 || word(v[k]) ? 1 : 0)).concat(LIDS.map(lid)) : null;
}
/* the belts and who sits, from CDS2 statusBeltContacts2 and statusSeatOccupancy (found on the owner's car, 2026-12-25; how their values read is not seen yet). So only words that
 * leave no doubt count, for a seat the member's name says; numbers and all else: not known, an outline. [driver's, passenger's, behind the driver, behind the passenger] */
const NO_WORD = /UNGUELTIG|INVALID|UNBEFUELLT|UNKNOWN|UNBEKANNT|NOT_AVAIL|NICHT_VERF|INIT|FEHLER|ERROR|FAULT|DEFE[KC]T|RESERVE/;
const beltWord = (v) => { const s = String(v).toUpperCase(); return NO_WORD.test(s) ? null : /NICHT|NOT_|UNBUCKL|UNFAST|UNLOCK|OFFEN|OPEN|LOOSE/.test(s) ? 0 : /GESTECKT|GESCHLOSSEN|CLOSED|BUCKLED|FASTENED|LOCKED|ANGELEGT/.test(s) ? 1 : null; };
const seatWord = (v) => { const s = String(v).toUpperCase(); return NO_WORD.test(s) ? null : /NICHT|NOT_|UNBELEGT|UNOCC|FREI|FREE|EMPTY|LEER/.test(s) ? 0 : /BELEGT|OCCUPIED/.test(s) ? 1 : null; };
function seatOf(name, lhd) {
    if (/cent(er|re)|middle|mitte|row3|third|3rd/i.test(name)) return -1;
    const rear = /rear|hinten|second|row2|(DR|PS)D?R(?![a-z])|(DR|PS)D?RH?$|[RH][LR]H?$/.test(name) || /rear|row2/i.test(name), left = /left|links/i.test(name) || /[FRHV]LH?$/.test(name), right = /right|rechts/i.test(name) || /[FRHV]RH?$/.test(name) && !/(DR|PS)D?R$/.test(name);
    const pas = /passenger|beifahrer/i.test(name) || /PS/.test(name), drv = /driver|fahrer/i.test(name) && !pas || /DR(?![a-z])/.test(name) && !pas;
    if (pas === drv && left === right) return -1;
    return (rear ? 2 : 0) + (pas !== drv ? (pas ? 1 : 0) : left === lhd ? 0 : 1);
}
function seatsOf(v, word, lhd) {
    const out = [null, null, null, null], walk = (x, name) => { if (x && typeof x === 'object') { Object.keys(x).forEach((k) => walk(x[k], k)); return; } const i = seatOf(name, lhd), w = word(x); if (i >= 0 && w !== null) out[i] = w; };
    if (v && typeof v === 'object') walk(v, '');
    return out;
}
/* for car.js: 1 fastened (green), 2 open where somebody sits, or the driver's (red), 0 nobody there, -1 not known; null: nothing known of any */
function beltsOf(belts, seats, lhd) {
    const b = seatsOf(belts, beltWord, lhd), o = seatsOf(seats, seatWord, lhd), r = b.map((v, i) => (v === 1 ? 1 : v === 0 ? (o[i] === 1 || i === 0 ? 2 : o[i] === 0 ? 0 : -1) : -1));
    return r.some((v) => v >= 0) ? r : null;
}
/* the driving mode's name as short as the cluster's four tiles take it (numbers: BMW's own coding data, as BCS NAV's right.js) */
const MODE_NAMES = ['', 'SPORT', 'SPORT PLUS', 'SPORT IND', 'COMFORT', 'COMFORT PLUS', 'COMFORT IND', 'ECO PRO', 'ECO PRO PLUS', 'ECO PRO IND', 'ADAPTIVE'];
function modeNameOf(raw) {
    const n = isNum(raw) ? raw : /^\s*\d+\s*$/.test(raw) ? Number(raw) : null;
    if (n !== null) return MODE_NAMES[n] || '';
    const s = typeof raw === 'string' ? raw.toUpperCase() : '', base = /SPORT/.test(s) ? 'SPORT' : /COMFORT/.test(s) ? 'COMFORT' : /ECO/.test(s) ? 'ECO PRO' : /ADAPTIVE/.test(s) ? 'ADAPTIVE' : '';
    return !base || base === 'ADAPTIVE' ? base : base + (/PLUS|EXPERT/.test(s) ? ' PLUS' : /INDIVIDUAL/.test(s) ? ' IND' : '');
}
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
    far: (km, u) => km === null ? null : Math.round(u === 'mph' ? km / 1.609344 : km),
    way: (km, u, fine) => km === null ? null : (u === 'mph' ? km / 1.609344 : km).toFixed(fine ? 1 : 0),
    temp: (c, u) => c === null ? null : Math.round(u === 'f' ? c * 9 / 5 + 32 : c),
    // kW from Nm and rpm, then: metric PS, mechanical hp
    power: (kw, u) => kw === null ? null : Math.round(u === 'kw' ? kw : u === 'hp' ? kw * 1.341022 : kw * 1.359622),
};
const UNIT_TEXT = { kmh: 'km/h', mph: 'mph', c: '\u00b0C', f: '\u00b0F', ps: 'PS', hp: 'hp', kw: 'kW' };

const WHEELS = ['FL', 'FR', 'RL', 'RR'];
/* a tyre's pressure, the car's raw, as BCS NAV reads it (right.js): { v, unit } (the units' ranges for a car's tyre do not meet) */
function pressureOf(raw) {
    if (!isNum(raw) || raw <= 0 || raw >= 65532) return null;
    const v = raw * 0.1; return v >= 0.4 && v < 6.6 ? { v: v, unit: 'bar' } : v >= 6.6 && v < 65 ? { v: v, unit: 'psi' } : v >= 65 && v <= 600 ? { v: v, unit: 'kPa' } : null;
}
/* more than 10 % under the car's own target; without one: under 2.0 bar */
const tyrePart = (p, g) => p.v / (g && g.unit === p.unit ? g.v : { bar: 2.22, psi: 32.2, kPa: 222 }[p.unit]) + 1e-6, tyreLow = (p, g) => !!p && tyrePart(p, g) < 0.9;
/* as BCS NAV's (right.js): 0 not known, 1 fine, 2 low, 3 very low: over 20 % under the car's own target, without one under 1.7 bar */
const tyreLevel = (p, g) => (!p ? 0 : !tyreLow(p, g) ? 1 : tyrePart(p, g) < (g && g.unit === p.unit ? 0.8 : 0.766) ? 3 : 2);
/* Is the car braking? (1.34.0.) No signal of the pedal or of the lamps is known on these cars, so nothing is said of the pedal: it is measured, from the speed the car says many times a
 * second (0.016 km/h fine): slowing down more than a lifted throttle does. Standing, in any gear, they are lit: in D or R somebody, or the car itself, holds it; in P by the owner's word (1.35.0). The speed or the
 * gear not known: null */
const BRAKE = { on: 1.15, off: 0.55, soft: 0.22, stale: 700 };         // m/s2 of slowing down, from and to; the filter, s; ms without a new speed: it is not slowing any more
class Braking {
    constructor() { this.last = null; this.at = 0; this.slow = 0; this.lit = false; }
    speed(kmh, t) {
        if (this.last === null || t - this.at > 2 * BRAKE.stale || t < this.at) { this.last = kmh; this.at = t; this.slow = 0; this.lit = false; return; }
        const dt = (t - this.at) / 1000; if (dt < 0.05) return;
        this.slow += ((this.last - kmh) / 3.6 / dt - this.slow) * (1 - Math.exp(-dt / BRAKE.soft)); this.last = kmh; this.at = t;
        this.lit = this.slow > (this.lit ? BRAKE.off : BRAKE.on);
    }
    now(stage, fresh, t) {
        if (!fresh || this.last === null) return null;
        if (this.last < 0.8) return stage ? true : null;
        return this.lit && t - this.at < BRAKE.stale;
    }
}
class CarData {
    /* o: onSpeed(), onRpm(), onG(), onBc(why), onHeard(name, value): each signal as it comes (the wake log) */
    constructor(o) {
        this.o = o || {};
        this.kmh = null; this.kmhAt = 0; this.braking = new Braking();
        this.rpm = null; this.rpmAt = 0;
        this.nm = null; this.nmAt = 0;
        this.gLat = 0; this.gLong = 0; this.gAt = 0; this.peak = 0; this.kwPeak = 0; this.nmPeak = 0;
        this.oil = null; this.coolant = null; this.gearbox = null; this.litres = null; this.range = null; this.odo = null; this.use = null; this.outside = null; this.ahead = null; this.kombiClock = false; this.way = null; this.factory = null; this.rl3 = false;
        this.gearAt = null;        // when the gear was last heard, by the clock that nobody sets (welcome.js run)
        this.stage = undefined; this.gearNo = undefined; this.program = undefined;
        this.mode = null; this.modeName = ''; this.doors = null; this.doorsRaw = null; this.beltsRaw = null; this.seatsRaw = null; this.tyres = {}; this.press = {}; this.target = {};
        this.carUnits = { speed: 'kmh', temp: 'c' };
        this.sel = null; this.down = false; this.downAt = 0;
    }

    fire(name, a) { if (this.o[name]) this.o[name](a); }

    start(ctx, log) {
        const sig = ctx && ctx.signals;
        const w = (iface, handlers, opts, inst) => {
            if (!sig || typeof sig.watch !== 'function') return;
            const heard = {};
            Object.keys(handlers).forEach((k) => { heard[k] = this.o.onHeard ? (v) => { this.o.onHeard(k, v); handlers[k](v); } : handlers[k]; });
            try {
                const p = sig.watch(iface, inst || '1', heard, log, opts);
                if (p && typeof p.then === 'function' && handlers.statusCarSpeed2) p.then((s) => { this.askSpeed = s && s.refresh || null; }).catch(() => {});
                if (p && typeof p.then === 'function') p.then((s) => log && log.info('car: ' + iface.split('.').pop() + ' ' + (s && s.error ? 'error: ' + s.error : 'subscribed'))).catch(() => {});
            } catch (e) { if (log) log.info('car: ' + iface + ': ' + (e.message || e)); }
        };
        w('de.bmw.infotainment.vehicle.Vehicle2', { statusCarSpeed2: (v) => this.speed(v && v.speedVehicleCentreOfGravity) }, { pollMs: 2000 });
        // (the head unit's own power state: only written into the wake log, nothing depends on it)
        w('de.bmw.infotainment.lifecycle.lifecycle.Lifecycle', { powerStateDetailed: () => {} }, undefined, 'Front');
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
            statusFESVehicleDynamicSwitchHMI: (v) => { const m = driveModeOf(v && v.actualValueModeDrivingExperience); if (m) this.mode = m; const n = modeNameOf(v && v.actualValueModeDrivingExperience); if (n) this.modeName = n; },
        });
        w('de.bmw.infrastructure.VehicleInformation', {
            statusGearboxDrive: (v) => {
                if (!v || typeof v !== 'object') return;
                const st = stageOf(v.statusActualStageDrive), g = gearOf(v.statusActualGearDrive);
                if (st !== undefined) this.stage = st;
                if (g !== undefined) this.gearNo = g;
                this.gearAt = run(); this.fire('onGear');
            },
            DataPowerTrain2: (v) => {
                const s = selectionOf(v && v.statusGearSelectionDrive);
                if (!s) return;
                if (s.stage !== undefined) this.stage = s.stage;
                this.gearNo = s.gear;
                this.gearAt = run(); this.fire('onGear');
            },
        });
        w('de.bmw.infotainment.misc.MDrive', { dataDisplayGearbox: (v) => { if (v && typeof v === 'object') this.program = PROGRAMS[v.displayProgramGearbox]; } });
        w('de.bmw.infrastructure.analytics.BasicDataSet', { basicDataSet: (v) => { const t = tempOf(v && v.valueTemperatureTransmissionOil); if (t !== null) this.gearbox = t; } });
        w('de.bmw.infotainment.vehicle.Vehicle', { statusNewCurrentUnitsStatusExt: (v) => this.units(v) });
        w('de.bmw.infotainment.KombiIF', { statusKombiSelection: (v) => this.selection(v && v.statusActivationInstrumentPackBC) });
        w('de.bmw.infotainment.KombiIF', { statusRangeTankStatus: (v) => {
            const l = litresOf(v && v.fluidLevelFuelTank);
            if (l !== this.litres && log) log.info('car: fuel ' + (l === null ? 'not given (' + JSON.stringify(v && v.fluidLevelFuelTank) + ')' : l + ' l'));
            this.litres = l;
            if (!v || typeof v !== 'object') return;
            const far = kmOf(v.range, 4095), odo = kmOf(v.mileageKilometre, 16777215);
            if (far !== null) this.range = far;
            if (odo !== null) this.odo = odo;
        } }, { pollMs: FUEL_POLL_MS });
        w('de.bmw.infotainment.KombiIF', { statusBordcomputerAverage: (v) => {
            if (!v || typeof v !== 'object') return;
            const u = v.statusUnitOfMeasurementConsumptionBC;
            this.use = consumptionOf(v.consumptionAverage1BC1, u) || consumptionOf(v.consumptionAverage2BC2, u) || this.use;
        }, statusBordcomputerTravelData: (v) => { const k = kmOf(v && v.wayPassed, 65535); if (k !== null) this.way = k; } });
        w('de.bmw.infrastructure.EnvironmentalInformation', { ExteriorTemperature: (v) => { const t = outsideOf(v && v.temperatureExterior); if (t !== null) this.outside = t; } });
        w('de.bmw.infotainment.KombiIF', { statusShowTimeDate: (v) => {
            if (!v || v.statusDisplayClockTimeDate === 15) return;
            const a = clockOf(v.displayDateYear, v.displayDateMonth, v.displayDateDay, v.displayHour, v.displayMinute, v.displaySecond, Date.now());
            if (a !== null) { this.ahead = a; this.kombiClock = true; }
        } });
        w('com.harman.infotainment.systeminfrastructure.autotime.autotime.AutoTime', { current: (v) => {
            if (this.kombiClock || !v || !v.date || !v.time) return;
            const a = clockOf(v.date.year, v.date.month, v.date.day, v.time.hour, v.time.minute, v.time.second, Date.now());
            if (a !== null) this.ahead = a;
        } }, undefined, 'Inst1');
        const since = (rl3) => (v) => {
            if (!rl3 && this.rl3) return;
            const f = factoryOf(v);
            if (f && !this.factory && log) log.info('car: values since factory');
            if (f) { this.factory = f; this.rl3 = rl3; }
        };
        w('de.bmw.infotainment.resetlogic.ResetLogic3', { bcDataAll: since(true) });
        w('de.bmw.infotainment.resetlogic.ResetLogic', { bcDataAll: since(false) });
        const cond = (v) => this.fire('onCondition', v);
        w('de.bmw.infrastructure.VehicleCondition', { VehicleCondition: cond, vehicleConditionNoCrc: cond });
        w('de.bmw.infotainment.vehicle.CDS2', { statusBeltContacts2: (v) => this.belt('beltsRaw', v), statusSeatOccupancy: (v) => this.belt('seatsRaw', v) }, { pollMs: 5000 });
        w('de.bmw.infotainment.vehicle.TPMS', ((corner) => ({ statusTyreTemperature: corner(this.tyres, 'actualValueTemperatureTyre'), statusTyrePressure: corner(this.press, 'actualValuePressureTyre'), statusTargetTyrePressure: corner(this.target, 'targetPressureTyre') }))((into, name) => (v) => { if (v && typeof v === 'object') WHEELS.forEach((c) => { const x = v[name + c + 'H']; if (isNum(x)) into[c] = x; }); }), { pollMs: 30000 });
        w('de.bmw.body.DoorsWindowsRoofMirrors', { CentralLockingSystemAndPanelStatus: (v) => {
            this.doorsRaw = v; const was = String(this.doors); this.doors = doorsOf(v);
            if (String(this.doors) !== was) this.fire('onDoors');
        } });
        w('de.bmw.body.Light', { IndicatorSteeringColumn: (v) => this.stalk(v && typeof v === 'object' ? v.operationColumnStalks : v) });
    }

    speed(raw) {
        const k = speedOf(raw);
        if (k === null) return;
        this.kmh = k; this.kmhAt = Date.now(); this.braking.speed(k, this.kmhAt);
        this.fire('onSpeed');
    }

    belt(key, v) { if (JSON.stringify(v) === JSON.stringify(this[key])) return; this[key] = v; this.fire('onBelts'); }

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
    speedFresh(t) { return this.kmh !== null && aged(this.kmhAt, t) <= (this.kmh > 3 ? SPEED_STALE_MOVING : SPEED_STALE); }

    brake(t) { return this.braking.now(this.stage, this.speedFresh(t), t); }

    gear() { return gearText(this.stage, this.gearNo, this.program); }

    /* u: { speed, temp: 'auto' or a unit; power; tank: its litres } */
    now(u, t) {
        t = t || Date.now();
        const su = u.speed === 'auto' ? this.carUnits.speed : u.speed, tu = u.temp === 'auto' ? this.carUnits.temp : u.temp;
        const rpm = this.rpm !== null && aged(this.rpmAt, t) < STALE_MS ? this.rpm : null;
        const nm = this.nm !== null && aged(this.nmAt, t) < STALE_MS ? Math.max(0, this.nm) : null;
        const kw = nm === null || rpm === null ? null : nm * rpm / 9549.3;
        if (kw !== null && kw > this.kwPeak) this.kwPeak = kw;
        if (nm !== null && nm > this.nmPeak) this.nmPeak = nm;
        return {
            still: this.speedFresh(t) && this.kmh < 0.8, speedNow: this.kmh === null ? null : (this.kmh < 0.8 ? 0 : this.kmh * 1.025 + 1.5) / (su === 'mph' ? 1.609344 : 1),
            slow: this.kmh === null ? null : this.kmh < 0.8, fresh: this.speedFresh(t), moving: this.kmh === null || this.kmh > 3,
            speed: UNITS.speed(dashSpeed(this.kmh), su), speedUnit: UNIT_TEXT[su],
            turn: null,        // the arrows as the car's lamps are, [left, right]: no signal of them is known (the stalk's position is not the lamp's), so none is shown
            gear: this.gear(), known: this.stage !== undefined && this.mode !== null, mode: this.mode, modeName: this.modeName, rpm: rpm,
            doors: this.doors && ((x) => (u.lhd ? [x[1], x[0], x[3], x[2]] : [x[0], x[1], x[2], x[3]]).concat(x.slice(4)))(this.doors),
            belts: ((b) => b && (u.lhd ? [b[1], b[0], b[3], b[2]] : b))(beltsOf(this.beltsRaw, this.seatsRaw, !!u.lhd)),
            // the four tyres, front left first: [pressure in the car's unit, temperature in degrees, low?, tyreLevel], each null or '' when the car does not say it
            tyres: WHEELS.map((c) => { const p = pressureOf(this.press[c]), t = tyreOf(this.tyres[c], this.carUnits.temp === 'f'); return [p ? (p.unit === 'bar' ? p.v.toFixed(1) : String(Math.round(p.v))) : null, t === null ? '' : String(Math.round(u.temp === 'f' ? t * 1.8 + 32 : t)) + '\u00b0', tyreLow(p, pressureOf(this.target[c])), tyreLevel(p, pressureOf(this.target[c]))]; }),
            tyreUnit: (WHEELS.map((c) => pressureOf(this.press[c])).filter(Boolean)[0] || {}).unit || '',
            tyreC: ((l) => (l.length ? Math.round(l.reduce((a, b) => a + b, 0) / l.length) : null))(Object.keys(this.tyres).map((c) => tyreOf(this.tyres[c], this.carUnits.temp === 'f')).filter((v) => v !== null)),
            oilC: this.oil, coolantC: this.coolant, gearboxC: this.gearbox, kw: kw, nm: nm,
            oil: UNITS.temp(this.oil, tu), coolant: UNITS.temp(this.coolant, tu), gearbox: UNITS.temp(this.gearbox, tu), tempUnit: UNIT_TEXT[tu],
            nmPeak: this.nmPeak > 0 ? this.nmPeak : null, powerPeak: this.kwPeak > 0 ? UNITS.power(this.kwPeak, u.power) : null,
            power: UNITS.power(kw, u.power), powerUnit: UNIT_TEXT[u.power],
            fuelL: this.litres, fuel: this.litres === null || !(u.tank > 0) ? null : Math.min(1, this.litres / u.tank),
            clock: this.ahead === null ? null : new Date(t + this.ahead).toISOString().slice(11, 16),
            outside: this.outside === null ? null : ((x) => (x < 0 ? '-' : '+') + Math.abs(x).toFixed(tu === 'f' ? 0 : 1))(tu === 'f' ? this.outside * 9 / 5 + 32 : this.outside),
            // as the car keeps them since factory; a car that does not say: the on-board computer's average and this trip
            factory: !!this.factory, use: this.factory ? this.factory.use : this.use, trip: UNITS.way(this.factory ? this.factory.km : this.way, su, !!this.factory),
            // this trip alone, whole km as the car counts it. brake: true, false, or null: not known (Braking; pocket.js)
            way: UNITS.way(this.way, su, false), brake: this.brake(t),
            range: UNITS.far(this.range, su), odo: UNITS.far(this.odo, su), farUnit: su === 'mph' ? 'mi' : 'km',
            gLat: this.gLat, gLong: this.gLong, gOk: this.gAt > 0 && t - this.gAt < 10000, peak: this.peak,
        };
    }
}

module.exports = { CarData, Braking, BRAKE, beltsOf, doorsOf, modeNameOf, clockOf, outsideOf, factoryOf, consumptionOf, litresOf, speedOf, rpmOf, torqueOf, tempOf, gOf, dashSpeed, gearOf, stageOf, selectionOf, gearText, driveModeOf, UNITS, UNIT_TEXT, SPEED_STALE_MOVING, SPEED_STALE };
