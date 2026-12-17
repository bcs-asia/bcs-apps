/*
 * BCS NAV 1.4.0: the car's speed, gear and driving mode, for full size (the cluster takes its own side displays off
 * while our full-size map is on: bcs-nav-d draws these where the cluster has them, clusterd.js "vitals").
 *
 * The signals and their decoding are Cockpit+'s (Hyperionism/idrive7-cockpit-plus, apps/id7_cockpit_plus/signals.js:
 * gearOf, stageOf, programOf, selectionOf, driveModeOf; the same owner's), read through the kit's ctx.signals.watch:
 *   de.bmw.infrastructure.VehicleInformation statusGearboxDrive (stage, gear, program), DataPowerTrain2 (selection)
 *   de.bmw.infotainment.misc.MDrive dataDisplayGearbox (S / M program)
 *   de.bmw.infotainment.drivingexcitement.FES statusFESVehicleDynamicSwitchHMI (COMFORT / SPORT / ECO PRO)
 * The speed is the parked check's (kit/parked.js, Vehicle2 statusCarSpeed2).
 *
 *   const v = Vitals.watch(ctx, log, () => parked.speed());
 *   v.now()   // { kmh: 52 | null, gear: 'D' | 'M3' | 'S4' | 'P' | 'R' | 'N' | '', mode: 'COMFORT' | 'SPORT' | 'ECO PRO' | '' }
 */
'use strict';

const GEARS = { G1: 1, G2: 2, G3: 3, G4: 4, G5: 5, G6: 6, G7: 7, G8: 8, G9: 9, G10: 10, R: -1, N_OR_P: 0 };
const STAGES = { P: 'P', R: 'R', N: 'N', D: 'D', 1: 'P', 2: 'R', 3: 'N', 4: 'D' };
const PROGRAMS = { S_MINUS_PROGRAMM: 'S', M_MINUS_PROGRAMM: 'M', 1: 'S', 2: 'M' };

function gearOf(x) {
    if (typeof x === 'number') {
        if (x >= 3 && x <= 12) return x - 2;
        if (x === 1) return -1;
        if (x === 2) return 0;
        return undefined;
    }
    return GEARS[x];
}

function stageOf(x) { return STAGES[x]; }

function programOf(o) {
    const keys = Object.keys(o || {});
    for (let i = 0; i < keys.length; i++) {
        const k = keys[i];
        if (k === 'statusActualGearDrive' || /StageDrive/.test(k) || !/select|lever|position|program|mode|range|manual|sport|tip/i.test(k)) continue;
        const v = o[k];
        if (v === true || v === 1) {
            if (/manual|tip/i.test(k)) return 'M';
            if (/sport/i.test(k)) return 'S';
            continue;
        }
        const x = String(v).toUpperCase();
        if (/NOT|INACTIVE|INVALID|SIGNAL|UNKNOWN|OFF|NO_/.test(x)) continue;
        if (/MANU|TIPP|^M$|^M_|_M$|^M\d/.test(x)) return 'M';
        if (/SPORT|^S$|_S$|^DS$/.test(x)) return 'S';
    }
    return undefined;
}

function selectionOf(x) {
    let n = typeof x === 'number' ? x : { N: 1, R: 2, P: 3, NP: 4 }[x];
    if (n === undefined && /^_\d$/.test(String(x))) n = 4 + Number(String(x).slice(1));
    if (n === 1) return { stage: 'N', gear: 0 };
    if (n === 2) return { stage: 'R', gear: -1 };
    if (n === 3) return { stage: 'P', gear: 0 };
    if (n === 4) return { stage: undefined, gear: 0 };
    if (n >= 5 && n <= 13) return { stage: 'D', gear: n - 4 };
    return undefined;
}

function driveModeOf(raw) {
    let v = raw;
    if (typeof v === 'string' && /^\d+$/.test(v.trim())) v = Number(v.trim());
    if (typeof v === 'number') {
        if (v >= 1 && v <= 3) return 'sport';
        if (v >= 7 && v <= 9) return 'eco';
        if ((v >= 4 && v <= 6) || v === 10) return 'comfort';
        return null;
    }
    if (typeof v !== 'string') return null;
    const u = v.trim().toUpperCase();
    if (u.indexOf('SPORT') === 0) return 'sport';
    if (u.indexOf('ECO') === 0) return 'eco';
    if (u.indexOf('COMFORT') === 0 || u.indexOf('ADAPTIVE') === 0) return 'comfort';
    return null;
}

/* What the cluster shows for the gear: P, R, N; D in automatic; M3 / S4 with the manual or sport program and a gear */
function gearText(stage, gear, program) {
    if (stage === 'P' || stage === 'R' || stage === 'N') return stage;
    if (stage !== 'D' && stage !== undefined) return '';
    if ((program === 'M' || program === 'S') && gear > 0) return program + gear;
    return stage === 'D' ? 'D' : '';
}

const MODES = { comfort: 'COMFORT', sport: 'SPORT', eco: 'ECO PRO' };

function watch(ctx, log, speed) {
    const live = { stage: undefined, gear: undefined, program: undefined, mdrive: undefined, mode: null };
    const sig = ctx && ctx.signals;
    const w = (iface, handlers) => {
        if (!sig || typeof sig.watch !== 'function') return;
        try {
            const p = sig.watch(iface, '1', handlers, log);
            if (p && typeof p.then === 'function') p.then((s) => log && log.info('vitals: ' + iface.split('.').pop() + ' ' + (s && s.error ? 'error: ' + s.error : 'subscribed'))).catch(() => {});
        } catch (e) { if (log) log.info('vitals: ' + iface + ': ' + (e.message || e)); }
    };
    w('de.bmw.infrastructure.VehicleInformation', {
        statusGearboxDrive: (v) => {
            if (!v || typeof v !== 'object') return;
            const st = stageOf(v.statusActualStageDrive), gr = gearOf(v.statusActualGearDrive), pg = programOf(v);
            if (st !== undefined) live.stage = st;
            if (gr !== undefined) live.gear = gr;
            if (pg !== undefined) live.program = pg;
        },
        DataPowerTrain2: (v) => {
            const sel = selectionOf(v && v.statusGearSelectionDrive);
            if (!sel) return;
            if (sel.stage !== undefined) live.stage = sel.stage;
            if (sel.gear !== undefined) live.gear = sel.gear;
        },
    });
    w('de.bmw.infotainment.misc.MDrive', {
        dataDisplayGearbox: (v) => { if (v && typeof v === 'object') live.mdrive = PROGRAMS[v.displayProgramGearbox] || undefined; },
    });
    w('de.bmw.infotainment.drivingexcitement.FES', {
        statusFESVehicleDynamicSwitchHMI: (v) => { const m = driveModeOf(v && v.actualValueModeDrivingExperience); if (m) live.mode = m; },
    });
    return {
        now() {
            const k = speed();
            return {
                kmh: typeof k === 'number' && isFinite(k) && k >= 0 && k < 400 ? Math.round(k) : null,
                gear: gearText(live.stage, live.gear, live.program || live.mdrive),
                mode: MODES[live.mode] || '',
            };
        },
    };
}

module.exports = { watch, gearOf, stageOf, programOf, selectionOf, driveModeOf, gearText };
